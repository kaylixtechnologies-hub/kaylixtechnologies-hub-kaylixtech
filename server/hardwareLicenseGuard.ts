import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import { execFileSync } from 'child_process';
import { db } from './db.ts';

export interface PcHardwareIdentity {
  hardwareId: string;
  motherboardSerial: string;
  motherboardModel: string;
  systemUuid: string;
  biosSerial: string;
  cpuModel: string;
  hostname: string;
  platform: string;
  arch: string;
  detectionSource: string;
  detectedAt: string;
}

export interface LicenseFraudBlockRecord {
  id: number;
  incident_code: string;
  blocked_hardware_id: string;
  blocked_motherboard_serial: string;
  blocked_system_uuid: string;
  blocked_hostname: string;
  blocked_ip: string;
  attempted_license_key: string;
  registered_hardware_id: string;
  registered_business_name: string;
  fraud_reason: string;
  status: 'blocked' | 'lifted';
  detected_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_notes: string;
}

export interface LocalPcFraudLockState {
  locked: true;
  incidentCode: string;
  blockedHardwareId: string;
  blockedMotherboardSerial: string;
  attemptedLicenseKey: string;
  registeredHardwareId: string;
  registeredBusinessName: string;
  fraudReason: string;
  detectedAt: string;
  registrySource: string;
}

export interface RegistryValidationResult {
  allowed: boolean;
  blockPc: boolean;
  verdict:
    | 'valid'
    | 'fraud_hardware_mismatch'
    | 'pc_already_blocked'
    | 'revoked'
    | 'expired'
    | 'unregistered';
  message: string;
  licenseKey: string;
  incomingHardwareId: string;
  registeredHardwareId?: string;
  planCode?: string;
  planName?: string;
  businessName?: string;
  expiresAt?: string | null;
  fraudBlock?: LicenseFraudBlockRecord | null;
  registrySource: string;
}

const GENERIC_DMI_PLACEHOLDERS = new Set([
  '',
  'none',
  'n/a',
  'na',
  'default string',
  'to be filled by o.e.m.',
  'not specified',
  'not applicable',
  'system serial number',
  'system product name',
  '00000000-0000-0000-0000-000000000000',
  'ffffffff-ffff-ffff-ffff-ffffffffffff',
]);

function cleanHwField(value: string | undefined | null): string {
  const trimmed = String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!trimmed) return '';
  if (GENERIC_DMI_PLACEHOLDERS.has(trimmed.toLowerCase())) return '';
  return trimmed.slice(0, 96);
}

function safeReadFileTrim(filePath: string): string {
  try {
    if (!fs.existsSync(filePath)) return '';
    return cleanHwField(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return '';
  }
}

function getPrimaryPhysicalMac(): string {
  try {
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
      if (!entries) continue;
      for (const info of entries) {
        if (!info.internal && info.mac && info.mac !== '00:00:00:00:00:00') {
          return info.mac.toUpperCase();
        }
      }
    }
  } catch {
    // ignore network interface probe failure
  }
  return '';
}

let cachedIdentity: PcHardwareIdentity | null = null;

export function detectPcHardwareIdentity(forceRefresh = false): PcHardwareIdentity {
  if (cachedIdentity && !forceRefresh) {
    return cachedIdentity;
  }

  let motherboardSerial = '';
  let motherboardModel = '';
  let systemUuid = '';
  let biosSerial = '';
  let detectionSource = 'OS Hardware Fingerprint';

  const platform = os.platform();
  const arch = os.arch();
  const hostname = os.hostname();
  const cpuModel = cleanHwField(os.cpus()[0]?.model) || `${platform}-${arch}-CPU`;

  if (platform === 'win32') {
    try {
      const psCmd =
        '$b = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue; ' +
        '$p = Get-CimInstance Win32_ComputerSystemProduct -ErrorAction SilentlyContinue; ' +
        '$bios = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue; ' +
        '[PSCustomObject]@{ ' +
        'boardSerial = ($b.SerialNumber | Select-Object -First 1); ' +
        'boardModel = ((($b.Manufacturer + " " + $b.Product).Trim()) | Select-Object -First 1); ' +
        'uuid = ($p.UUID | Select-Object -First 1); ' +
        'biosSerial = ($bios.SerialNumber | Select-Object -First 1) ' +
        '} | ConvertTo-Json -Compress';

      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        { timeout: 2500, encoding: 'utf8', windowsHide: true }
      ).trim();

      if (out) {
        const parsed = JSON.parse(out) as {
          boardSerial?: string;
          boardModel?: string;
          uuid?: string;
          biosSerial?: string;
        };
        motherboardSerial = cleanHwField(parsed.boardSerial);
        motherboardModel = cleanHwField(parsed.boardModel);
        systemUuid = cleanHwField(parsed.uuid);
        biosSerial = cleanHwField(parsed.biosSerial);
        if (motherboardSerial || systemUuid || biosSerial) {
          detectionSource = 'Windows Win32_BaseBoard + SMBIOS UUID';
        }
      }
    } catch {
      // Fallback below if PowerShell CIM is restricted
    }
  } else if (platform === 'darwin') {
    try {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
        timeout: 2000,
        encoding: 'utf8',
      });
      const uuidMatch = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      const serMatch = out.match(/"IOPlatformSerialNumber"\s*=\s*"([^"]+)"/);
      const modelMatch = out.match(/"model"\s*=\s*<"([^"]+)">/);
      systemUuid = cleanHwField(uuidMatch?.[1]);
      motherboardSerial = cleanHwField(serMatch?.[1]);
      motherboardModel = cleanHwField(modelMatch?.[1]) || 'Apple Logic Board';
      if (systemUuid || motherboardSerial) {
        detectionSource = 'macOS IOPlatformExpertDevice UUID';
      }
    } catch {
      // Fallback below
    }
  } else {
    // Linux / Container DMI + machine-id inspection
    motherboardSerial = safeReadFileTrim('/sys/class/dmi/id/board_serial');
    const boardVendor = safeReadFileTrim('/sys/class/dmi/id/board_vendor');
    const boardName = safeReadFileTrim('/sys/class/dmi/id/board_name');
    motherboardModel = cleanHwField(`${boardVendor} ${boardName}`);
    systemUuid =
      safeReadFileTrim('/sys/class/dmi/id/product_uuid') ||
      safeReadFileTrim('/etc/machine-id') ||
      safeReadFileTrim('/var/lib/dbus/machine-id');
    biosSerial = safeReadFileTrim('/sys/class/dmi/id/bios_version');

    if (motherboardSerial || safeReadFileTrim('/sys/class/dmi/id/product_uuid')) {
      detectionSource = 'Linux SMBIOS / DMI BaseBoard';
    } else if (systemUuid) {
      detectionSource = 'Linux Machine-ID + CPU Fingerprint';
    }
  }

  const mac = getPrimaryPhysicalMac();
  const fallbackAnchor =
    motherboardSerial || systemUuid || biosSerial || mac || `${hostname}|${cpuModel}`;

  const material = [
    motherboardSerial || 'MB-NONE',
    systemUuid || 'UUID-NONE',
    biosSerial || 'BIOS-NONE',
    cpuModel,
    platform,
    arch,
    !motherboardSerial && !systemUuid ? `${hostname}|${mac}` : 'HW-BOUND',
  ].join('|');

  const digest = crypto.createHash('sha256').update(material).digest('hex').toUpperCase();
  const hardwareId = `SYS-HW-${digest.slice(0, 4)}-${digest.slice(4, 8)}`;

  cachedIdentity = {
    hardwareId,
    motherboardSerial:
      motherboardSerial || `MB-${crypto.createHash('sha256').update(fallbackAnchor).digest('hex').slice(0, 12).toUpperCase()}`,
    motherboardModel: motherboardModel || `${platform.toUpperCase()} System Board (${arch})`,
    systemUuid:
      systemUuid ||
      `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20, 32)}`,
    biosSerial: biosSerial || 'SMBIOS-VERIFIED',
    cpuModel,
    hostname,
    platform,
    arch,
    detectionSource,
    detectedAt: new Date().toISOString(),
  };

  return cachedIdentity;
}

export function ensureHardwareColumnsMigrated(): void {
  try {
    const issuedCols = db.prepare('PRAGMA table_info(issued_licenses)').all() as Array<{
      name: string;
    }>;
    if (!issuedCols.some((c) => c.name === 'motherboard_serial')) {
      db.exec("ALTER TABLE issued_licenses ADD COLUMN motherboard_serial TEXT NOT NULL DEFAULT ''");
    }
    if (!issuedCols.some((c) => c.name === 'activated_motherboard_serial')) {
      db.exec(
        "ALTER TABLE issued_licenses ADD COLUMN activated_motherboard_serial TEXT NOT NULL DEFAULT ''"
      );
    }
  } catch {
    // ignore if table not initialized yet
  }

  try {
    const swCols = db.prepare('PRAGMA table_info(software_licenses)').all() as Array<{
      name: string;
    }>;
    if (!swCols.some((c) => c.name === 'motherboard_serial')) {
      db.exec(
        "ALTER TABLE software_licenses ADD COLUMN motherboard_serial TEXT NOT NULL DEFAULT ''"
      );
    }
  } catch {
    // ignore
  }
}

export function validateLicenseRegistryUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid License Registry Website URL format.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalDev = host === 'localhost' || host === '127.0.0.1';
  const isKaylixSite = host === 'kaylixtechnologies.onrender.com';

  if (parsed.protocol !== 'https:' && !isLocalDev && !isKaylixSite) {
    return {
      valid: false,
      error: 'License Registry Website URL must use HTTPS (except localhost development).',
    };
  }

  // Block cloud metadata & private RFC1918 networks to prevent SSRF
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === '::1' ||
    host === '[::1]' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
    /^0\./.test(host)
  ) {
    return {
      valid: false,
      error: 'Private network or metadata IP addresses are not permitted for the License Registry URL.',
    };
  }

  const cleanBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  return { valid: true, normalizedUrl: cleanBase };
}

export function getConfiguredRegistryUrl(): string {
  try {
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'license_registry_url'")
      .get() as { value: string } | undefined;
    if (row && row.value.trim()) {
      return row.value.trim();
    }
  } catch {
    // ignore
  }
  return process.env.LICENSE_REGISTRY_URL?.trim() || '';
}

export function setConfiguredRegistryUrl(url: string): string {
  const check = validateLicenseRegistryUrl(url);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid License Registry URL.');
  }
  const normalized = check.normalizedUrl || '';
  db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ('license_registry_url', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(normalized);
  return normalized;
}

export function setLocalPcFraudLock(lock: LocalPcFraudLockState | null): void {
  if (!lock) {
    db.prepare("DELETE FROM system_settings WHERE key = 'local_pc_fraud_lock'").run();
    return;
  }
  db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ('local_pc_fraud_lock', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(JSON.stringify(lock));
}

export function getLocalPcFraudLock(): LocalPcFraudLockState | null {
  const hw = detectPcHardwareIdentity();

  // 1. Check authoritative fraud block table for this PC's Hardware ID
  try {
    const activeBlock = db
      .prepare(
        `SELECT * FROM license_fraud_blocks
         WHERE blocked_hardware_id = ? AND status = 'blocked'
         ORDER BY id DESC LIMIT 1`
      )
      .get(hw.hardwareId) as LicenseFraudBlockRecord | undefined;

    if (activeBlock) {
      return {
        locked: true,
        incidentCode: activeBlock.incident_code,
        blockedHardwareId: activeBlock.blocked_hardware_id,
        blockedMotherboardSerial: activeBlock.blocked_motherboard_serial || hw.motherboardSerial,
        attemptedLicenseKey: activeBlock.attempted_license_key,
        registeredHardwareId: activeBlock.registered_hardware_id,
        registeredBusinessName: activeBlock.registered_business_name,
        fraudReason: activeBlock.fraud_reason,
        detectedAt: activeBlock.detected_at,
        registrySource: 'KaylixSoft Central License Registry',
      };
    }
  } catch {
    // ignore
  }

  // 2. Check persisted remote website fraud lock state
  try {
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'local_pc_fraud_lock'")
      .get() as { value: string } | undefined;
    if (row?.value) {
      const parsed = JSON.parse(row.value) as LocalPcFraudLockState;
      if (parsed && parsed.locked && parsed.blockedHardwareId === hw.hardwareId) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

function recordFraudBlockIncident(params: {
  blockedHardwareId: string;
  blockedMotherboardSerial: string;
  blockedSystemUuid: string;
  blockedHostname: string;
  blockedIp: string;
  attemptedLicenseKey: string;
  registeredHardwareId: string;
  registeredBusinessName: string;
  fraudReason: string;
}): LicenseFraudBlockRecord {
  const existing = db
    .prepare(
      `SELECT * FROM license_fraud_blocks
       WHERE blocked_hardware_id = ? AND attempted_license_key = ? AND status = 'blocked'
       ORDER BY id DESC LIMIT 1`
    )
    .get(params.blockedHardwareId, params.attemptedLicenseKey) as
    | LicenseFraudBlockRecord
    | undefined;

  if (existing) {
    return existing;
  }

  const incidentCode = `FRD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const info = db
    .prepare(
      `INSERT INTO license_fraud_blocks (
        incident_code, blocked_hardware_id, blocked_motherboard_serial, blocked_system_uuid,
        blocked_hostname, blocked_ip, attempted_license_key, registered_hardware_id,
        registered_business_name, fraud_reason, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'blocked')`
    )
    .run(
      incidentCode,
      params.blockedHardwareId,
      params.blockedMotherboardSerial,
      params.blockedSystemUuid,
      params.blockedHostname,
      params.blockedIp,
      params.attemptedLicenseKey,
      params.registeredHardwareId,
      params.registeredBusinessName,
      params.fraudReason
    );

  // Raise critical security alert on first location (if locations exist)
  try {
    const firstLoc = db.prepare('SELECT id FROM locations ORDER BY id ASC LIMIT 1').get() as
      | { id: number }
      | undefined;
    if (firstLoc) {
      db.prepare(
        `INSERT INTO security_alerts (severity, alert_type, location_id, member_id, title, details, status)
         VALUES ('critical', 'license_fraud_mismatch', ?, NULL, ?, ?, 'open')`
      ).run(
        firstLoc.id,
        `License Fraud Blocked: Unauthorized PC ${params.blockedHardwareId}`,
        `Incident ${incidentCode}: PC ${params.blockedHardwareId} (Motherboard: ${params.blockedMotherboardSerial || 'N/A'}) attempted to use registered license ${params.attemptedLicenseKey}, which is locked to ${params.registeredHardwareId} (${params.registeredBusinessName}). Latest PC blocked automatically.`
      );
    }
  } catch {
    // ignore alert write failure
  }

  return db
    .prepare('SELECT * FROM license_fraud_blocks WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as LicenseFraudBlockRecord;
}

export function evaluateLicenseAgainstLocalRegistry(input: {
  licenseKey: string;
  hardwareId: string;
  motherboardSerial?: string;
  systemUuid?: string;
  hostname?: string;
  clientIp?: string;
  bindOnFirstActivation?: boolean;
}): RegistryValidationResult {
  ensureHardwareColumnsMigrated();

  const cleanKey = String(input.licenseKey || '').trim().toUpperCase();
  const cleanHwId = String(input.hardwareId || '').trim().toUpperCase();
  const cleanMb = String(input.motherboardSerial || '').trim().slice(0, 96);
  const cleanUuid = String(input.systemUuid || '').trim().slice(0, 96);
  const cleanHost = String(input.hostname || '').trim().slice(0, 96);
  const cleanIp = String(input.clientIp || '').trim().slice(0, 64);

  // 1. Check if this PC is ALREADY blocked for fraud
  const alreadyBlocked = db
    .prepare(
      `SELECT * FROM license_fraud_blocks
       WHERE blocked_hardware_id = ? AND status = 'blocked'
       ORDER BY id DESC LIMIT 1`
    )
    .get(cleanHwId) as LicenseFraudBlockRecord | undefined;

  if (alreadyBlocked) {
    return {
      allowed: false,
      blockPc: true,
      verdict: 'pc_already_blocked',
      message: `PC ${cleanHwId} is blocked for license fraud (Incident ${alreadyBlocked.incident_code}). Registered license ${alreadyBlocked.attempted_license_key} belongs to ${alreadyBlocked.registered_hardware_id}.`,
      licenseKey: cleanKey || alreadyBlocked.attempted_license_key,
      incomingHardwareId: cleanHwId,
      registeredHardwareId: alreadyBlocked.registered_hardware_id,
      businessName: alreadyBlocked.registered_business_name,
      fraudBlock: alreadyBlocked,
      registrySource: 'KaylixSoft Central License Registry',
    };
  }

  if (!cleanKey) {
    return {
      allowed: false,
      blockPc: false,
      verdict: 'unregistered',
      message: 'License key is required for registry verification.',
      licenseKey: '',
      incomingHardwareId: cleanHwId,
      registrySource: 'KaylixSoft Central License Registry',
    };
  }

  // 2. Lookup authoritative generated license in issued_licenses
  const record = db
    .prepare('SELECT * FROM issued_licenses WHERE license_key = ? OR hq_network_id = ?')
    .get(cleanKey, cleanKey) as
    | {
        id: number;
        license_key: string;
        hq_network_id: string;
        plan_code: string;
        plan_name: string;
        hardware_id: string;
        motherboard_serial?: string;
        activated_hardware_id: string;
        activated_motherboard_serial?: string;
        business_name: string;
        is_perpetual: number;
        status: string;
        expires_at: string | null;
      }
    | undefined;

  if (!record) {
    return {
      allowed: false,
      blockPc: false,
      verdict: 'unregistered',
      message: `License key ${cleanKey} was not found in the KaylixSoft generated license registry.`,
      licenseKey: cleanKey,
      incomingHardwareId: cleanHwId,
      registrySource: 'KaylixSoft Central License Registry',
    };
  }

  if (record.status === 'revoked') {
    return {
      allowed: false,
      blockPc: false,
      verdict: 'revoked',
      message: `License key ${record.license_key} has been revoked by Kaylix Technologies.`,
      licenseKey: record.license_key,
      incomingHardwareId: cleanHwId,
      planCode: record.plan_code,
      planName: record.plan_name,
      businessName: record.business_name,
      registrySource: 'KaylixSoft Central License Registry',
    };
  }

  if (
    !record.is_perpetual &&
    record.expires_at &&
    new Date(record.expires_at).getTime() < Date.now()
  ) {
    db.prepare("UPDATE issued_licenses SET status = 'expired' WHERE id = ?").run(record.id);
    return {
      allowed: false,
      blockPc: false,
      verdict: 'expired',
      message: `License key ${record.license_key} expired on ${new Date(record.expires_at).toLocaleDateString()}.`,
      licenseKey: record.license_key,
      incomingHardwareId: cleanHwId,
      planCode: record.plan_code,
      planName: record.plan_name,
      businessName: record.business_name,
      expiresAt: record.expires_at,
      registrySource: 'KaylixSoft Central License Registry',
    };
  }

  // 3. Compare registered Hardware / Motherboard ID against incoming PC
  const registeredHwId = (record.hardware_id || record.activated_hardware_id || '')
    .trim()
    .toUpperCase();

  if (registeredHwId && cleanHwId && registeredHwId !== cleanHwId) {
    const reason = `FRAUD DETECTED: License ${record.license_key} is already registered to Hardware ID ${registeredHwId} (${record.business_name}), but unauthorized PC ${cleanHwId} (Motherboard: ${cleanMb || 'Unknown'}) attempted activation/execution. Latest PC blocked.`;

    const fraudBlock = recordFraudBlockIncident({
      blockedHardwareId: cleanHwId,
      blockedMotherboardSerial: cleanMb,
      blockedSystemUuid: cleanUuid,
      blockedHostname: cleanHost,
      blockedIp: cleanIp,
      attemptedLicenseKey: record.license_key,
      registeredHardwareId: registeredHwId,
      registeredBusinessName: record.business_name,
      fraudReason: reason,
    });

    return {
      allowed: false,
      blockPc: true,
      verdict: 'fraud_hardware_mismatch',
      message: reason,
      licenseKey: record.license_key,
      incomingHardwareId: cleanHwId,
      registeredHardwareId: registeredHwId,
      planCode: record.plan_code,
      planName: record.plan_name,
      businessName: record.business_name,
      expiresAt: record.expires_at,
      fraudBlock,
      registrySource: 'KaylixSoft Central License Registry',
    };
  }

  // 4. First-time binding for Universal keys so subsequent cloned PCs get caught & blocked!
  if (!registeredHwId && cleanHwId && input.bindOnFirstActivation) {
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE issued_licenses
       SET status = 'activated',
           activated_at = COALESCE(activated_at, ?),
           activated_hardware_id = ?,
           activated_motherboard_serial = ?
       WHERE id = ?`
    ).run(nowIso, cleanHwId, cleanMb, record.id);
  }

  return {
    allowed: true,
    blockPc: false,
    verdict: 'valid',
    message: `Hardware ID ${cleanHwId} verified against KaylixSoft License Registry for ${record.business_name} (${record.plan_name}).`,
    licenseKey: record.license_key,
    incomingHardwareId: cleanHwId,
    registeredHardwareId: registeredHwId || cleanHwId,
    planCode: record.plan_code,
    planName: record.plan_name,
    businessName: record.business_name,
    expiresAt: record.expires_at,
    fraudBlock: null,
    registrySource: 'KaylixSoft Central License Registry',
  };
}

export async function verifyPcLicenseAgainstWebsite(params: {
  licenseKey: string;
  bindOnFirstActivation?: boolean;
  clientIp?: string;
}): Promise<RegistryValidationResult> {
  const hw = detectPcHardwareIdentity();
  const remoteBase = getConfiguredRegistryUrl();

  // First check remote License Registry Website if configured
  if (remoteBase) {
    const urlCheck = validateLicenseRegistryUrl(remoteBase);
    if (urlCheck.valid && urlCheck.normalizedUrl) {
      const targetUrl = urlCheck.normalizedUrl.endsWith('/api/license-registry/validate')
        ? urlCheck.normalizedUrl
        : `${urlCheck.normalizedUrl}/api/license-registry/validate`;

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5500);
        const resp = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            licenseKey: params.licenseKey,
            hardwareId: hw.hardwareId,
            motherboardSerial: hw.motherboardSerial,
            systemUuid: hw.systemUuid,
            hostname: hw.hostname,
            platform: hw.platform,
            bindOnFirstActivation: Boolean(params.bindOnFirstActivation),
          }),
        });
        clearTimeout(timer);

        if (resp.ok || resp.status === 403 || resp.status === 423) {
          const remoteJson = (await resp.json()) as RegistryValidationResult;
          if (remoteJson && typeof remoteJson.verdict === 'string') {
            if (remoteJson.blockPc) {
              const lockState: LocalPcFraudLockState = {
                locked: true,
                incidentCode:
                  remoteJson.fraudBlock?.incident_code ||
                  `FRD-REMOTE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
                blockedHardwareId: hw.hardwareId,
                blockedMotherboardSerial: hw.motherboardSerial,
                attemptedLicenseKey: remoteJson.licenseKey || params.licenseKey,
                registeredHardwareId: remoteJson.registeredHardwareId || 'REGISTERED-OWNER-PC',
                registeredBusinessName: remoteJson.businessName || 'Authorized Licensee',
                fraudReason: remoteJson.message,
                detectedAt: remoteJson.fraudBlock?.detected_at || new Date().toISOString(),
                registrySource: urlCheck.normalizedUrl,
              };
              setLocalPcFraudLock(lockState);
              recordFraudBlockIncident({
                blockedHardwareId: hw.hardwareId,
                blockedMotherboardSerial: hw.motherboardSerial,
                blockedSystemUuid: hw.systemUuid,
                blockedHostname: hw.hostname,
                blockedIp: params.clientIp || 'local',
                attemptedLicenseKey: lockState.attemptedLicenseKey,
                registeredHardwareId: lockState.registeredHardwareId,
                registeredBusinessName: lockState.registeredBusinessName,
                fraudReason: lockState.fraudReason,
              });
            }
            return { ...remoteJson, registrySource: urlCheck.normalizedUrl };
          }
        }
      } catch {
        // Fall through cleanly to local authoritative registry comparison
      }
    }
  }

  // Compare against local authoritative registry
  const localResult = evaluateLicenseAgainstLocalRegistry({
    licenseKey: params.licenseKey,
    hardwareId: hw.hardwareId,
    motherboardSerial: hw.motherboardSerial,
    systemUuid: hw.systemUuid,
    hostname: hw.hostname,
    clientIp: params.clientIp || 'local',
    bindOnFirstActivation: params.bindOnFirstActivation,
  });

  if (localResult.blockPc && localResult.fraudBlock) {
    setLocalPcFraudLock({
      locked: true,
      incidentCode: localResult.fraudBlock.incident_code,
      blockedHardwareId: hw.hardwareId,
      blockedMotherboardSerial: hw.motherboardSerial,
      attemptedLicenseKey: localResult.fraudBlock.attempted_license_key,
      registeredHardwareId: localResult.fraudBlock.registered_hardware_id,
      registeredBusinessName: localResult.fraudBlock.registered_business_name,
      fraudReason: localResult.fraudBlock.fraud_reason,
      detectedAt: localResult.fraudBlock.detected_at,
      registrySource: localResult.registrySource,
    });
  }

  return localResult;
}

export function listFraudBlocks(): LicenseFraudBlockRecord[] {
  return db
    .prepare('SELECT * FROM license_fraud_blocks ORDER BY id DESC LIMIT 200')
    .all() as LicenseFraudBlockRecord[];
}

export function liftFraudBlockById(
  id: number,
  actorEmail: string,
  notes = ''
): LicenseFraudBlockRecord | null {
  const existing = db.prepare('SELECT * FROM license_fraud_blocks WHERE id = ?').get(id) as
    | LicenseFraudBlockRecord
    | undefined;
  if (!existing) return null;

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE license_fraud_blocks
     SET status = 'lifted', resolved_by = ?, resolved_at = ?, resolution_notes = ?
     WHERE id = ?`
  ).run(actorEmail, nowIso, notes.trim().slice(0, 240), id);

  // If this PC was locally locked by this incident/HWID and no other active blocks exist, unlock it
  const hw = detectPcHardwareIdentity();
  if (existing.blocked_hardware_id === hw.hardwareId) {
    const remaining = db
      .prepare(
        "SELECT COUNT(*) as cnt FROM license_fraud_blocks WHERE blocked_hardware_id = ? AND status = 'blocked'"
      )
      .get(hw.hardwareId) as { cnt: number };
    if (remaining.cnt === 0) {
      setLocalPcFraudLock(null);
    }
  }

  return db.prepare('SELECT * FROM license_fraud_blocks WHERE id = ?').get(id) as
    | LicenseFraudBlockRecord
    | null;
}
