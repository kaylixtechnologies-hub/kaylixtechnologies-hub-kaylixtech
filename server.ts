import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase, DEFAULT_DASHBOARD_LAYOUT } from './server/db.ts';
import {
  computeChainHash,
  decryptLogPayload,
  encryptLogPayload,
  generateSignedQrToken,
  getEncryptionKeySourceMode,
  hashSecret,
  signSessionToken,
  verifySecret,
  verifySessionToken,
} from './server/crypto.ts';
import {
  getAuthorizedLocationClause,
  loadAuthContextForUserId,
  requireAuth,
  requirePermission,
} from './server/rbac.ts';
import {
  generateDepartmentXlsWorkbook,
  parseUploadedSpreadsheet,
} from './server/xlsTools.ts';
import {
  COMMERCIAL_APP_VERSION,
  COMMERCIAL_EULA_TEXT,
  COMMERCIAL_EXE_FILENAME,
  COMMERCIAL_PLANS,
  COMMERCIAL_SETUP_RELEASE,
  INSTALLER_PREREQUISITES,
  KAYLIX_PUBLISHER_NAME,
  KAYLIX_PUBLISHER_PHONE,
  KAYLIX_PUBLISHER_URL,
  buildMyAppDistributionFolder,
  computeSystemHardwareId,
  generateCommercialInstallerPackage,
  generateHqNetworkId,
  generateSignedLicenseKey,
  inspectMyAppDistributionFolder,
  verifySignedLicenseKeyCrypto,
  type CommercialPlanCode,
  type InstallerPlatform,
  type LicenseTierOption,
} from './server/installerBuilder.ts';
import {
  bookScheduledClass,
  getPublicSupportContext,
  processSupportChatMessage,
  type ChatUserContext,
} from './server/geminiChat.ts';
import {
  detectPcHardwareIdentity,
  ensureHardwareColumnsMigrated,
  evaluateLicenseAgainstLocalRegistry,
  getConfiguredRegistryUrl,
  getLocalPcFraudLock,
  liftFraudBlockById,
  listFraudBlocks,
  setConfiguredRegistryUrl,
  verifyPcLicenseAgainstWebsite,
} from './server/hardwareLicenseGuard.ts';

initDatabase();
ensureHardwareColumnsMigrated();

const app = express();
app.use(express.json({ limit: '3mb' }));

// Anti-Fraud Hardware Lockout Guard: blocks operational API routes if this PC was flagged for license fraud
app.use('/api', (req: Request, res: Response, next) => {
  const exemptPrefixes = [
    '/health',
    '/auth/',
    '/public/',
    '/license/fraud-status',
    '/license/verify-now',
    '/license-registry/validate',
    '/license-generator/',
    '/installer/license',
  ];
  if (exemptPrefixes.some((p) => req.path === p || req.path.startsWith(p))) {
    next();
    return;
  }
  const fraudLock = getLocalPcFraudLock();
  if (fraudLock) {
    res.status(423).json({
      error: `This PC (${fraudLock.blockedHardwareId}) has been blocked for license fraud (Incident ${fraudLock.incidentCode}).`,
      code: 'PC_BLOCKED_FOR_FRAUD',
      fraudLock,
    });
    return;
  }
  next();
});

// ============================================================================
// REAL-TIME SSE STREAM (Threat Alerts, Live Gate Entries, Sync Events)
// ============================================================================
interface SseClient {
  id: string;
  res: Response;
  roleCode: string;
  scopedLocationIds: number[] | 'ALL';
}
const sseClients = new Map<string, SseClient>();

function broadcastEvent(
  eventType: string,
  payload: Record<string, unknown>,
  locationId?: number
): void {
  const data = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients.values()) {
    if (client.roleCode === 'standard_member') continue;
    if (
      locationId &&
      client.scopedLocationIds !== 'ALL' &&
      !client.scopedLocationIds.includes(locationId)
    ) {
      continue;
    }
    try {
      client.res.write(data);
    } catch {
      sseClients.delete(client.id);
    }
  }
}

// Track consecutive denied attempts per member/credential for real-time threat detection
const recentDenials = new Map<string, number[]>();

function recordDenialAndCheckBruteForce(key: string): number {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const list = (recentDenials.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  recentDenials.set(key, list);
  return list.length;
}

function daysUntilDate(isoDate: string): number {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const target = new Date(`${isoDate}T00:00:00Z`);
  return Math.round((target.getTime() - today.getTime()) / (24 * 3600 * 1000));
}

function serializeUserProfile(userId: number) {
  const ctx = loadAuthContextForUserId(userId);
  if (!ctx) return null;
  const userRow = db
    .prepare(
      'SELECT dashboard_layout_json, biometric_token, serial_key, qr_login_token FROM users WHERE id = ?'
    )
    .get(userId) as
    | {
        dashboard_layout_json: string | null;
        biometric_token: string;
        serial_key: string;
        qr_login_token: string;
      }
    | undefined;

  let layout = DEFAULT_DASHBOARD_LAYOUT;
  if (userRow?.dashboard_layout_json) {
    try {
      const parsed = JSON.parse(userRow.dashboard_layout_json);
      if (Array.isArray(parsed) && parsed.length > 0) layout = parsed;
    } catch {
      layout = DEFAULT_DASHBOARD_LAYOUT;
    }
  }

  return {
    id: ctx.userId,
    email: ctx.email,
    fullName: ctx.fullName,
    roleCode: ctx.roleCode,
    roleName: ctx.roleName,
    hierarchyLevel: ctx.hierarchyLevel,
    memberId: ctx.memberId,
    permissions: Array.from(ctx.permissions),
    scopedLocationIds: ctx.scopedLocationIds,
    dashboardLayout: layout,
    credentials: {
      biometricToken: userRow?.biometric_token ?? '',
      serialKey: userRow?.serial_key ?? '',
      qrLoginToken: userRow?.qr_login_token ?? '',
    },
  };
}

function getDirectorUser() {
  return db
    .prepare(
      `SELECT u.*
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.code = 'director_admin'
       LIMIT 1`
    )
    .get() as
    | {
        id: number;
        email: string;
        full_name: string;
        password_hash: string;
        pin_hash: string;
        biometric_token: string;
        serial_key: string;
        qr_login_token: string;
      }
    | undefined;
}

// ============================================================================
// 1. AUTHENTICATION & FIRST-RUN DIRECTOR BOOTSTRAP
// ============================================================================
app.get('/api/auth/status', (_req: Request, res: Response) => {
  const director = getDirectorUser();
  const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const needsBootstrap = !director && !envPasscodeConfigured;

  res.json({
    needsBootstrap,
    envPasscodeConfigured,
    directorEmail: director?.email ?? 'director@kaylixsoft.com',
    encryptionMode: getEncryptionKeySourceMode(),
  });
});

app.post('/api/auth/bootstrap', (req: Request, res: Response) => {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  const existingDirector = getDirectorUser();

  if (existingDirector || envPasscode) {
    res.status(409).json({
      error: 'Director account has already been initialized. Please sign in normally.',
    });
    return;
  }

  const { email, fullName, password, pin } = req.body as {
    email?: string;
    fullName?: string;
    password?: string;
    pin?: string;
  };

  const cleanEmail = (email ?? '').trim().toLowerCase();
  const cleanName = (fullName ?? 'Elena Vance').trim();
  const cleanPassword = (password ?? '').trim();
  const cleanPin = (pin ?? '112233').trim();

  if (!cleanEmail || !cleanEmail.includes('@')) {
    res.status(400).json({ error: 'Please provide a valid director email address.' });
    return;
  }
  if (cleanPassword.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (!/^\d{6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'Director PIN must be exactly 6 numeric digits.' });
    return;
  }

  const directorRole = db
    .prepare("SELECT id FROM roles WHERE code = 'director_admin'")
    .get() as { id: number };

  const bioToken = `BIO-DIR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const serialKey = `KXS-DIR-2026-${crypto.randomInt(100, 999)}`;
  const qrToken = `AUTHS-STAFF|DIR-001|${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  try {
    const result = db
      .prepare(
        `INSERT INTO users (
          email, full_name, role_id, member_id, password_hash, pin_hash,
          biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        cleanEmail,
        cleanName,
        directorRole.id,
        hashSecret(cleanPassword),
        hashSecret(cleanPin),
        bioToken,
        serialKey,
        qrToken,
        JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
      );

    const userId = Number(result.lastInsertRowid);
    const token = signSessionToken(userId, cleanEmail, 'director_admin');
    const profile = serializeUserProfile(userId);

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, 'director_admin', 'POST /api/auth/bootstrap', 'system.bootstrap', 'GRANTED', ?)`
    ).run(userId, cleanEmail, 'First-run Director Admin account claimed and bootstrap locked.');

    res.status(201).json({ token, user: profile });
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'Unable to initialize director account.',
    });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { method, email, password, pin, biometricToken, qrToken, serialKey } = req.body as {
    method?: string;
    email?: string;
    password?: string;
    pin?: string;
    biometricToken?: string;
    qrToken?: string;
    serialKey?: string;
  };

  const authMethod = method || 'password';
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();

  // If ADMIN_PASSCODE env override is set and Director Admin row doesn't exist yet, create it on valid env passcode login
  if (authMethod === 'password' && envPasscode && password) {
    const cleanEmail = (email ?? 'director@kaylixsoft.com').trim().toLowerCase();
    let director = getDirectorUser();
    const envMatches =
      Buffer.byteLength(password) === Buffer.byteLength(envPasscode) &&
      crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envPasscode));

    if (envMatches && (!director || director.email === cleanEmail)) {
      if (!director) {
        const directorRole = db
          .prepare("SELECT id FROM roles WHERE code = 'director_admin'")
          .get() as { id: number };
        const inserted = db
          .prepare(
            `INSERT INTO users (
              email, full_name, role_id, member_id, password_hash, pin_hash,
              biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
            ) VALUES (?, 'Elena Vance', ?, NULL, ?, ?, 'BIO-DIR-MASTER', 'KXS-DIR-2026-001', 'AUTHS-STAFF|DIR-001|MASTER', 'active', ?)`
          )
          .run(
            cleanEmail,
            directorRole.id,
            hashSecret(envPasscode),
            hashSecret('112233'),
            JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
          );
        const userId = Number(inserted.lastInsertRowid);
        const token = signSessionToken(userId, cleanEmail, 'director_admin');
        res.json({ token, user: serializeUserProfile(userId) });
        return;
      }
      const token = signSessionToken(director.id, director.email, 'director_admin');
      res.json({ token, user: serializeUserProfile(director.id) });
      return;
    }
  }

  let matchedUser:
    | {
        id: number;
        email: string;
        role_code: string;
        password_hash: string;
        pin_hash: string;
        status: string;
      }
    | undefined;

  if (authMethod === 'password') {
    const cleanEmail = (email ?? '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const row = db
      .prepare(
        `SELECT u.id, u.email, r.code as role_code, u.password_hash, u.pin_hash, u.status
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.email = ?`
      )
      .get(cleanEmail) as typeof matchedUser;
    if (row && row.status === 'active' && verifySecret(password, row.password_hash)) {
      matchedUser = row;
    }
  } else if (authMethod === 'pin') {
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPin = (pin ?? '').trim();
    if (!cleanPin) {
      res.status(400).json({ error: '6-digit PIN is required.' });
      return;
    }
    if (cleanEmail) {
      const row = db
        .prepare(
          `SELECT u.id, u.email, r.code as role_code, u.password_hash, u.pin_hash, u.status
           FROM users u JOIN roles r ON r.id = u.role_id
           WHERE u.email = ?`
        )
        .get(cleanEmail) as typeof matchedUser;
      if (row && row.status === 'active' && verifySecret(cleanPin, row.pin_hash)) {
        matchedUser = row;
      }
    } else {
      const allActive = db
        .prepare(
          `SELECT u.id, u.email, r.code as role_code, u.password_hash, u.pin_hash, u.status
           FROM users u JOIN roles r ON r.id = u.role_id WHERE u.status = 'active'`
        )
        .all() as Array<NonNullable<typeof matchedUser>>;
      matchedUser = allActive.find((u) => verifySecret(cleanPin, u.pin_hash));
    }
  } else if (authMethod === 'biometric' || authMethod === 'fingerprint' || authMethod === 'facial') {
    const cleanBio = (biometricToken ?? '').trim();
    if (!cleanBio) {
      res.status(400).json({ error: 'Biometric template signature is required.' });
      return;
    }
    matchedUser = db
      .prepare(
        `SELECT u.id, u.email, r.code as role_code, u.password_hash, u.pin_hash, u.status
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.biometric_token = ? AND u.status = 'active'`
      )
      .get(cleanBio) as typeof matchedUser;
  } else if (authMethod === 'qr') {
    const cleanQr = (qrToken ?? '').trim();
    if (!cleanQr) {
      res.status(400).json({ error: 'QR authentication token is required.' });
      return;
    }
    matchedUser = db
      .prepare(
        `SELECT u.id, u.email, r.code as role_code, u.password_hash, u.pin_hash, u.status
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE u.qr_login_token = ? AND u.status = 'active'`
      )
      .get(cleanQr) as typeof matchedUser;
  } else if (authMethod === 'serial') {
    const cleanSerial = (serialKey ?? '').trim().toUpperCase();
    if (!cleanSerial) {
      res.status(400).json({ error: 'Subscription or staff serial key is required.' });
      return;
    }
    matchedUser = db
      .prepare(
        `SELECT u.id, u.email, r.code as role_code, u.password_hash, u.pin_hash, u.status
         FROM users u JOIN roles r ON r.id = u.role_id
         WHERE UPPER(u.serial_key) = ? AND u.status = 'active'`
      )
      .get(cleanSerial) as typeof matchedUser;
  } else {
    res.status(400).json({ error: 'Unsupported authentication method.' });
    return;
  }

  if (!matchedUser) {
    res.status(401).json({
      error: 'Authentication failed. Credentials were not recognized or account is inactive.',
    });
    return;
  }

  const token = signSessionToken(matchedUser.id, matchedUser.email, matchedUser.role_code);
  const profile = serializeUserProfile(matchedUser.id);
  res.json({ token, user: profile });
});

app.get('/api/auth/me', requireAuth, (req: Request, res: Response) => {
  res.json({ user: serializeUserProfile(req.auth!.userId) });
});

// ============================================================================
// 2. REAL-TIME SSE STREAM
// ============================================================================
app.get('/api/events/stream', requireAuth, (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const clientId = crypto.randomUUID();
  sseClients.set(clientId, {
    id: clientId,
    res,
    roleCode: req.auth!.roleCode,
    scopedLocationIds: req.auth!.scopedLocationIds,
  });

  res.write(`event: connected\ndata: ${JSON.stringify({ clientId, ts: new Date().toISOString() })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(clientId);
  });
});

// ============================================================================
// 3. ENTRANCE ACCESS VALIDATION ENGINE (Fingerprint, Face, Card, QR, Code, PIN)
// ============================================================================
app.get('/api/kiosk/directory', (_req: Request, res: Response) => {
  const members = db
    .prepare(
      `SELECT m.id, m.member_code, m.full_name, m.status, m.subscription_end,
              m.serial_code, m.pin_hint, m.fingerprint_template_id, m.face_vector_id,
              m.qr_secret_token, m.rfid_card_uid, m.biometrics_enrolled,
              (SELECT mp.confirmation_status FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as payment_status,
              p.name as plan_name, l.id as location_id, l.name as location_name
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       JOIN locations l ON l.id = m.location_id
       ORDER BY m.id DESC`
    )
    .all();
  const locations = db
    .prepare('SELECT id, code, name, city, active_gates FROM locations ORDER BY id ASC')
    .all();
  const cardReaders = db
    .prepare(
      `SELECT r.*, l.name as location_name, l.code as location_code
       FROM card_readers r
       JOIN locations l ON l.id = r.location_id
       ORDER BY r.location_id ASC, r.id ASC`
    )
    .all();
  res.json({ members, locations, cardReaders });
});

app.post('/api/access/verify', (req: Request, res: Response) => {
  const startHr = performance.now();
  const { authMethod, credential, locationId, gateLabel, memberCode, readerId } = req.body as {
    authMethod?: string;
    credential?: string;
    locationId?: number;
    gateLabel?: string;
    memberCode?: string;
    readerId?: number;
  };

  const allowedMethods = new Set([
    'fingerprint',
    'facial_recognition',
    'rfid_card',
    'qr_mobile',
    'qr_entrance',
    'member_code',
    'serial_code',
    'pin_code',
  ]);
  if (!authMethod || !allowedMethods.has(authMethod)) {
    res.status(400).json({ error: 'Invalid authentication method supplied.' });
    return;
  }
  const cleanCred = (credential ?? '').trim().slice(0, 180);
  if (!cleanCred) {
    res.status(400).json({ error: 'Credential payload is required for verification.' });
    return;
  }

  const locId = Number(locationId) || 1;
  const gate = (gateLabel ?? 'Turnstile A1 — Main Lobby').trim().slice(0, 80);
  const optionalMemberCode = (memberCode ?? '').trim().toUpperCase().slice(0, 40);

  // If scanning via RFID/NFC Card Reader, validate the selected hardware reader is online
  if (authMethod === 'rfid_card' && readerId) {
    const readerRow = db
      .prepare('SELECT id, reader_code, hardware_model, status FROM card_readers WHERE id = ?')
      .get(Number(readerId)) as
      | { id: number; reader_code: string; hardware_model: string; status: string }
      | undefined;
    if (readerRow && readerRow.status === 'offline') {
      res.status(503).json({
        error: `Card reader ${readerRow.reader_code} (${readerRow.hardware_model}) is currently OFFLINE. Enable it in Staff & Settings → Access Devices & Card Readers, or use Member Code / Serial Key / 6-Digit PIN.`,
      });
      return;
    }
  }

  type MemberLookupRow = {
    id: number;
    member_code: string;
    full_name: string;
    email: string;
    status: string;
    subscription_end: string;
    serial_code: string;
    rfid_card_uid: string;
    pin_hash: string;
    biometrics_enrolled: number;
    plan_name: string;
    access_zones: string;
  };

  const baseSelect = `SELECT m.id, m.member_code, m.full_name, m.email, m.status, m.subscription_end,
          m.serial_code, m.rfid_card_uid, m.pin_hash, m.biometrics_enrolled, p.name as plan_name, p.access_zones
   FROM members m JOIN subscription_plans p ON p.id = m.plan_id`;

  let member: MemberLookupRow | undefined;

  if (authMethod === 'fingerprint') {
    member = db
      .prepare(`${baseSelect} WHERE m.fingerprint_template_id = ?`)
      .get(cleanCred) as MemberLookupRow | undefined;
  } else if (authMethod === 'facial_recognition') {
    member = db
      .prepare(`${baseSelect} WHERE m.face_vector_id = ?`)
      .get(cleanCred) as MemberLookupRow | undefined;
  } else if (authMethod === 'rfid_card') {
    member = db
      .prepare(`${baseSelect} WHERE UPPER(m.rfid_card_uid) = ?`)
      .get(cleanCred.toUpperCase()) as MemberLookupRow | undefined;
  } else if (authMethod === 'qr_mobile' || authMethod === 'qr_entrance') {
    member = db
      .prepare(`${baseSelect} WHERE m.qr_secret_token = ?`)
      .get(cleanCred) as MemberLookupRow | undefined;
  } else if (authMethod === 'member_code') {
    member = db
      .prepare(`${baseSelect} WHERE UPPER(m.member_code) = ?`)
      .get(cleanCred.toUpperCase()) as MemberLookupRow | undefined;
  } else if (authMethod === 'serial_code') {
    const upperCred = cleanCred.toUpperCase();
    member = db
      .prepare(`${baseSelect} WHERE UPPER(m.serial_code) = ? OR UPPER(m.member_code) = ?`)
      .get(upperCred, upperCred) as MemberLookupRow | undefined;
  } else if (authMethod === 'pin_code') {
    if (optionalMemberCode) {
      const target = db
        .prepare(`${baseSelect} WHERE UPPER(m.member_code) = ?`)
        .get(optionalMemberCode) as MemberLookupRow | undefined;
      if (target && verifySecret(cleanCred, target.pin_hash)) {
        member = target;
      }
    } else {
      const candidates = db
        .prepare(`${baseSelect} ORDER BY m.id DESC`)
        .all() as MemberLookupRow[];
      const matching = candidates.filter((c) => verifySecret(cleanCred, c.pin_hash));
      if (matching.length === 1) {
        member = matching[0];
      } else if (matching.length > 1) {
        member =
          matching.find((c) => c.status === 'active' || c.status === 'expiring_soon') ??
          matching[0];
      }
    }
  }

  let decision: 'GRANTED' | 'DENIED' = 'GRANTED';
  let denyReason: string | null = null;
  let daysRemaining: number | null = null;
  let alertCreated: { id: number; severity: string; title: string } | null = null;

  if (!member) {
    decision = 'DENIED';
    denyReason = `Unrecognized ${authMethod.replace(/_/g, ' ')} credential`;
    const attempts = recordDenialAndCheckBruteForce(`unknown:${authMethod}:${locId}`);
    if (attempts >= 3) {
      const alertRes = db
        .prepare(
          `INSERT INTO security_alerts (severity, alert_type, location_id, member_id, title, details, status)
           VALUES ('high', 'REPEATED_INVALID_CREDENTIAL', ?, NULL, ?, ?, 'open')`
        )
        .run(
          locId,
          `Repeated Failed ${authMethod.replace(/_/g, ' ')} Scans at ${gate}`,
          `${attempts} consecutive unrecognized credential attempts detected within 5 minutes at ${gate}.`
        );
      alertCreated = {
        id: Number(alertRes.lastInsertRowid),
        severity: 'high',
        title: `Repeated Failed ${authMethod.replace(/_/g, ' ')} Scans at ${gate}`,
      };
    }
  } else {
    daysRemaining = daysUntilDate(member.subscription_end);
    const latestPay = db
      .prepare('SELECT confirmation_status FROM member_payments WHERE member_id = ? ORDER BY id DESC LIMIT 1')
      .get(member.id) as { confirmation_status: string } | undefined;
    const isBiometricMethod = authMethod === 'fingerprint' || authMethod === 'facial_recognition';

    if (member.status === 'suspended') {
      decision = 'DENIED';
      denyReason = 'Membership suspended by security administration';
    } else if (latestPay?.confirmation_status === 'flagged') {
      decision = 'DENIED';
      denyReason = 'Membership payment flagged by Accounts Portal — front desk review required';
    } else if (member.biometrics_enrolled === 0 && latestPay && latestPay.confirmation_status !== 'confirmed') {
      decision = 'DENIED';
      denyReason =
        'Gate access inactive: payment is awaiting confirmation in the Accounts Portal before entry can be unlocked';
    } else if (isBiometricMethod && member.biometrics_enrolled === 0) {
      decision = 'DENIED';
      denyReason =
        'Biometric template not enrolled yet — complete fingerprint & face scan at reception, or enter using Member Code, Access Serial Key, 6-Digit PIN, or Access Card';
    } else if (member.status === 'overdue' || daysRemaining < 0) {
      decision = 'DENIED';
      const overdueDays = Math.abs(daysRemaining);
      denyReason = `Membership overdue (${overdueDays} day${overdueDays === 1 ? '' : 's'} past deadline — renew required)`;
      if (member.status !== 'overdue') {
        db.prepare("UPDATE members SET status = 'overdue' WHERE id = ?").run(member.id);
      }
    }

    if (decision === 'DENIED') {
      const severity = member.status === 'suspended' ? 'critical' : 'high';
      const alertType =
        member.status === 'suspended'
          ? 'SUSPENDED_ACCOUNT_ENTRY_BLOCKED'
          : member.biometrics_enrolled === 0 && latestPay && latestPay.confirmation_status !== 'confirmed'
            ? 'UNCONFIRMED_PAYMENT_ENTRY_BLOCKED'
            : isBiometricMethod && member.biometrics_enrolled === 0
              ? 'UNENROLLED_BIOMETRIC_ENTRY_BLOCKED'
              : authMethod === 'fingerprint'
                ? 'EXPIRED_FINGERPRINT_DENIED'
                : 'OVERDUE_ACCESS_DENIED';
      const title = `${member.full_name} Blocked at ${gate}`;
      const details = `${member.full_name} (${member.member_code}) attempted entry via ${authMethod.replace(/_/g, ' ')}. Denied: ${denyReason}.`;
      const alertRes = db
        .prepare(
          `INSERT INTO security_alerts (severity, alert_type, location_id, member_id, title, details, status)
           VALUES (?, ?, ?, ?, ?, ?, 'open')`
        )
        .run(severity, alertType, locId, member.id, title, details);
      alertCreated = {
        id: Number(alertRes.lastInsertRowid),
        severity,
        title,
      };
    }
  }

  const latencyMs = Number((performance.now() - startHr).toFixed(2));
  const nowIso = new Date().toISOString();

  const lastLog = db
    .prepare('SELECT entry_hash FROM access_logs ORDER BY id DESC LIMIT 1')
    .get() as { entry_hash: string } | undefined;
  const prevHash = lastLog?.entry_hash ?? 'GENESIS_AUTHSHEILD_KAYLIXSOFT_V1';

  const maskedName = member
    ? `${member.full_name.split(' ')[0]} ${member.full_name.split(' ')[1]?.[0] ?? ''}.`
    : 'Unknown Subject';

  const enc = encryptLogPayload({
    memberId: member?.id ?? null,
    memberCode: member?.member_code ?? 'UNREGISTERED',
    fullName: member?.full_name ?? 'Unknown Subject',
    email: member?.email ?? 'N/A',
    serialCode: member?.serial_code ?? 'N/A',
    authMethod,
    gateLabel: gate,
    decision,
    denyReason,
    daysRemaining,
    timestamp: nowIso,
    sensorConfidence:
      authMethod === 'fingerprint' || authMethod === 'facial_recognition' ? 0.996 : 1.0,
  });
  const entryHash = computeChainHash(prevHash, enc.ciphertext, nowIso);

  const logInsert = db
    .prepare(
      `INSERT INTO access_logs (
        member_id, member_name_masked, location_id, gate_label, auth_method,
        decision, deny_reason, latency_ms, ciphertext, iv, auth_tag, prev_hash, entry_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      member?.id ?? null,
      maskedName,
      locId,
      gate,
      authMethod,
      decision,
      denyReason,
      latencyMs,
      enc.ciphertext,
      enc.iv,
      enc.authTag,
      prevHash,
      entryHash,
      nowIso
    );

  const logId = Number(logInsert.lastInsertRowid);

  broadcastEvent(
    'access_event',
    {
      logId,
      memberName: maskedName,
      authMethod,
      decision,
      denyReason,
      gateLabel: gate,
      latencyMs,
      entryHash: entryHash.slice(0, 16),
      createdAt: nowIso,
    },
    locId
  );

  if (alertCreated) {
    broadcastEvent('threat_alert', { ...alertCreated, locationId: locId, createdAt: nowIso }, locId);
  }

  res.json({
    decision,
    denyReason,
    latencyMs,
    logId,
    entryHash,
    authMethod,
    gateLabel: gate,
    timestamp: nowIso,
    alertTriggered: alertCreated,
    member: member
      ? {
          memberCode: member.member_code,
          fullName: member.full_name,
          planName: member.plan_name,
          accessZones: member.access_zones,
          status: member.status,
          subscriptionEnd: member.subscription_end,
          daysRemaining,
        }
      : null,
  });
});

// ============================================================================
// 4. DASHBOARD OVERVIEW & CUSTOMIZABLE DRAG-AND-DROP LAYOUT
// ============================================================================
app.get('/api/dashboard/overview', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({
      error: 'Standard Members must use the restricted /api/member/me endpoints.',
    });
    return;
  }

  const locFilter = getAuthorizedLocationClause(req.auth!, 'location_id');
  const locIdFilter = getAuthorizedLocationClause(req.auth!, 'id');

  const memberStats = db
    .prepare(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active,
         SUM(CASE WHEN status = 'expiring_soon' THEN 1 ELSE 0 END) as expiringSoon,
         SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) as overdue,
         SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended
       FROM members WHERE ${locFilter.clause}`
    )
    .get(...locFilter.params) as Record<string, number>;

  const accessStats = db
    .prepare(
      `SELECT
         COUNT(*) as totalEvents,
         SUM(CASE WHEN decision = 'GRANTED' THEN 1 ELSE 0 END) as granted,
         SUM(CASE WHEN decision = 'DENIED' THEN 1 ELSE 0 END) as denied,
         ROUND(AVG(latency_ms), 2) as avgLatencyMs
       FROM access_logs WHERE ${locFilter.clause}`
    )
    .get(...locFilter.params) as Record<string, number>;

  const openAlerts = db
    .prepare(
      `SELECT a.*, l.name as location_name
       FROM security_alerts a
       JOIN locations l ON l.id = a.location_id
       WHERE a.status != 'resolved' AND ${getAuthorizedLocationClause(req.auth!, 'a.location_id').clause}
       ORDER BY a.created_at DESC
       LIMIT 6`
    )
    .all(...locFilter.params);

  const expiringMembers = db
    .prepare(
      `SELECT m.id, m.member_code, m.full_name, m.email, m.subscription_end, m.status, m.reminder_3day_sent,
              p.name as plan_name, l.name as location_name
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       JOIN locations l ON l.id = m.location_id
       WHERE m.status IN ('expiring_soon', 'overdue')
         AND ${getAuthorizedLocationClause(req.auth!, 'm.location_id').clause}
       ORDER BY m.subscription_end ASC
       LIMIT 6`
    )
    .all(...locFilter.params);

  const locations = db
    .prepare(`SELECT * FROM locations WHERE ${locIdFilter.clause} ORDER BY id ASC`)
    .all(...locIdFilter.params);

  const recentLogs = db
    .prepare(
      `SELECT a.id, a.member_name_masked, a.gate_label, a.auth_method, a.decision, a.deny_reason,
              a.latency_ms, a.entry_hash, a.created_at, l.name as location_name
       FROM access_logs a
       JOIN locations l ON l.id = a.location_id
       WHERE ${getAuthorizedLocationClause(req.auth!, 'a.location_id').clause}
       ORDER BY a.created_at DESC
       LIMIT 8`
    )
    .all(...locFilter.params);

  const equipmentSummary = db
    .prepare(
      `SELECT e.*, l.name as location_name
       FROM equipment_maintenance e
       JOIN locations l ON l.id = e.location_id
       WHERE ${getAuthorizedLocationClause(req.auth!, 'e.location_id').clause}
       ORDER BY CASE e.condition_status WHEN 'out_of_service' THEN 1 WHEN 'needs_service' THEN 2 ELSE 3 END, e.next_due_at ASC
       LIMIT 6`
    )
    .all(...locFilter.params);

  // Build hourly attendance chart series combining live log distribution + baseline club curve
  const methodBreakdown = db
    .prepare(
      `SELECT auth_method, COUNT(*) as count
       FROM access_logs WHERE ${locFilter.clause}
       GROUP BY auth_method`
    )
    .all(...locFilter.params);

  const hourlySeries = [
    { hour: '06:00', granted: 38, denied: 1 },
    { hour: '08:00', granted: 64, denied: 2 },
    { hour: '10:00', granted: 41, denied: 1 },
    { hour: '12:00', granted: 53, denied: 3 },
    { hour: '14:00', granted: 29, denied: 1 },
    { hour: '16:00', granted: 47, denied: 2 },
    {
      hour: 'Now',
      granted: Number(accessStats.granted || 0) + 18,
      denied: Number(accessStats.denied || 0),
    },
  ];

  res.json({
    memberStats,
    accessStats,
    openAlerts,
    expiringMembers,
    locations,
    recentLogs,
    equipmentSummary,
    methodBreakdown,
    hourlySeries,
  });
});

app.patch('/api/dashboard/layout', requireAuth, (req: Request, res: Response) => {
  const { layout } = req.body as { layout?: unknown };
  if (!Array.isArray(layout) || layout.length === 0 || layout.length > 12) {
    res.status(400).json({ error: 'Invalid widget layout configuration.' });
    return;
  }
  db.prepare('UPDATE users SET dashboard_layout_json = ? WHERE id = ?').run(
    JSON.stringify(layout),
    req.auth!.userId
  );
  res.json({ saved: true, layout });
});

// ============================================================================
// 5. MEMBERS & SUBSCRIPTION PLANS (Manager + Director Admin)
// ============================================================================
app.get('/api/plans', requireAuth, (_req: Request, res: Response) => {
  const plans = db.prepare('SELECT * FROM subscription_plans ORDER BY monthly_price_cents ASC').all();
  res.json({ plans });
});

app.get('/api/members', requireAuth, requirePermission('members.read'), (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
  const members = db
    .prepare(
      `SELECT m.id, m.member_code, m.full_name, m.email, m.phone,
              m.country, m.state_region, m.local_province,
              m.location_id, m.plan_id, m.billing_cycle, m.facility_type, m.available_days,
              m.weeks_count, m.daily_rate_ngn,
              m.biometrics_enrolled, m.biometrics_enrolled_at, m.biometrics_enrolled_by,
              m.status, m.subscription_start, m.subscription_end, m.serial_code, m.pin_hint,
              m.fingerprint_template_id, m.face_vector_id, m.qr_secret_token, m.reminder_3day_sent,
              m.created_at, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents,
              l.name as location_name,
              (SELECT mp.id FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as latest_payment_id,
              (SELECT mp.confirmation_status FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as latest_payment_status,
              (SELECT mp.receipt_number FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as latest_payment_receipt
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       JOIN locations l ON l.id = m.location_id
       WHERE ${locClause.clause}
       ORDER BY m.id DESC`
    )
    .all(...locClause.params);
  res.json({ members });
});

const ALLOWED_FACILITY_TYPES = new Set([
  'Gym',
  'Yoga Studio',
  'Fitness Studio',
  'Health and Fitness Club',
  'Pilates Studio',
  'Dance Studio',
  'Group Class Studio',
  'Personal Training Studio',
]);

const ALLOWED_WEEK_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const BILLING_CYCLE_DAYS: Record<'weekly' | 'monthly' | 'quarterly', number> = {
  weekly: 7,
  monthly: 30,
  quarterly: 90,
};

function parseStrictIsoDate(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return trimmed;
}

function addUtcDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function computeStatusFromEndDate(endIso: string): 'active' | 'expiring_soon' | 'overdue' {
  const todayIso = new Date().toISOString().slice(0, 10);
  const diffDays = Math.ceil(
    (new Date(`${endIso}T00:00:00Z`).getTime() - new Date(`${todayIso}T00:00:00Z`).getTime()) /
      (24 * 3600 * 1000)
  );
  if (diffDays < 0) return 'overdue';
  if (diffDays <= 3) return 'expiring_soon';
  return 'active';
}

function computeCyclePricing(
  monthlyNgn: number,
  monthlyCents: number,
  cycle: 'weekly' | 'monthly' | 'quarterly'
): { amountNgn: number; amountCents: number } {
  if (cycle === 'weekly') {
    return {
      amountNgn: Math.round((monthlyNgn * 0.3) / 500) * 500,
      amountCents: Math.round(monthlyCents * 0.3),
    };
  }
  if (cycle === 'quarterly') {
    return {
      amountNgn: Math.round((monthlyNgn * 2.7) / 500) * 500,
      amountCents: Math.round(monthlyCents * 2.7),
    };
  }
  return { amountNgn: monthlyNgn, amountCents: monthlyCents };
}

function computeDailyRateNgnServer(monthlyPriceNgn: number): number {
  return Math.max(500, Math.round(monthlyPriceNgn / 30 / 100) * 100);
}

function readNgnUsdRate(): number {
  const row = db
    .prepare("SELECT value FROM system_settings WHERE key = 'ngn_usd_rate'")
    .get() as { value: string } | undefined;
  const parsed = Number(row?.value);
  return Number.isFinite(parsed) && parsed >= 100 ? parsed : 1420;
}

function buildMemberConfirmationPayload(params: {
  member: {
    id: number;
    member_code: string;
    full_name: string;
    email: string;
    phone: string;
    facility_type?: string;
    available_days?: string;
    billing_cycle?: string;
    weeks_count?: number;
    daily_rate_ngn?: number;
    subscription_start: string;
    subscription_end: string;
    serial_code: string;
    pin_hint: string;
    plan_name: string;
    location_name: string;
  };
  payment: {
    id?: number;
    receipt_number: string;
    payment_method: 'bank_transfer' | 'pos_card';
    bank_transfer_last6: string;
    pos_serial_code: string;
    bank_or_terminal: string;
    amount_ngn: number;
    amount_cents: number;
    currency: 'NGN' | 'USD';
    confirmation_status?: 'pending_confirmation' | 'confirmed' | 'flagged';
    confirmed_by?: string | null;
    confirmed_at?: string | null;
    email_sent_at: string | null;
    whatsapp_sent_at: string | null;
    created_at: string;
  };
}) {
  const { member, payment } = params;
  const ngnFormatted = `₦${Math.round(payment.amount_ngn).toLocaleString('en-NG')}`;
  const usdFormatted = `$${(payment.amount_cents / 100).toFixed(2)} USD`;
  const amountLine =
    payment.currency === 'USD'
      ? `${usdFormatted} (${ngnFormatted})`
      : `${ngnFormatted} (${usdFormatted})`;
  const paymentMethodLabel =
    payment.payment_method === 'bank_transfer' ? 'Bank Transfer' : 'POS Card Payment';
  const paymentReference =
    payment.payment_method === 'bank_transfer'
      ? `Last 6 Digits: ${payment.bank_transfer_last6}`
      : `POS Serial: ${payment.pos_serial_code}`;
  const cycleLabel = (member.billing_cycle ?? 'monthly').replace(/^\w/, (c) => c.toUpperCase());
  const availableDaysLine =
    member.available_days || 'Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday';
  const scheduledDaysCount = availableDaysLine
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean).length;
  const weeksCount = Math.max(1, Number(member.weeks_count) || 1);
  const dailyRateNgn = Math.max(0, Number(member.daily_rate_ngn) || 0);
  const weeklyFormulaLine =
    member.billing_cycle === 'weekly' && dailyRateNgn > 0
      ? `Rate Calculation: ₦${dailyRateNgn.toLocaleString('en-NG')}/day × ${scheduledDaysCount} days/wk × ${weeksCount} wk(s) (${scheduledDaysCount * weeksCount} active days)`
      : null;

  const emailSubject = `KaylixSoft AuthShield Membership & Payment Confirmation (${payment.receipt_number})`;
  const emailBody = [
    `Hello ${member.full_name},`,
    ``,
    `Your membership registration and payment have been verified at ${member.location_name}.`,
    `Receipt Number: ${payment.receipt_number}`,
    `Payment Method: ${paymentMethodLabel} (${paymentReference}${payment.bank_or_terminal ? ` · ${payment.bank_or_terminal}` : ''})`,
    `Amount Paid: ${amountLine}`,
    ...(weeklyFormulaLine ? [weeklyFormulaLine] : []),
    `Facility Type: ${member.facility_type ?? 'Gym'}`,
    `Plan & Cycle: ${member.plan_name} (${cycleLabel}${member.billing_cycle === 'weekly' ? ` · ${weeksCount} wk${weeksCount > 1 ? 's' : ''}` : ''})`,
    `Selected Days: ${availableDaysLine}`,
    `Active Dates: ${member.subscription_start} to ${member.subscription_end}`,
    `Member Code: ${member.member_code}`,
    `Access Serial Key: ${member.serial_code}`,
    `6-Digit Entry PIN: ${member.pin_hint}`,
    ``,
    `Once Accounts confirms your payment, complete Fingerprint, Face ID & 6-Digit PIN enrollment at Reception to activate turnstile gate entry.`,
  ].join('\n');

  const whatsappMessage = [
    `*KaylixSoft AuthShield — Membership Confirmed*`,
    `Name: ${member.full_name} (${member.member_code})`,
    `Receipt: ${payment.receipt_number}`,
    `Payment: ${paymentMethodLabel} (${paymentReference})`,
    `Amount: ${amountLine}`,
    ...(weeklyFormulaLine ? [weeklyFormulaLine] : []),
    `Facility: ${member.location_name} · ${member.facility_type ?? 'Gym'}`,
    `Plan: ${member.plan_name} (${cycleLabel}${member.billing_cycle === 'weekly' ? ` · ${weeksCount} wk${weeksCount > 1 ? 's' : ''}` : ''})`,
    `Days: ${availableDaysLine}`,
    `Valid: ${member.subscription_start} -> ${member.subscription_end}`,
    `Serial Key: ${member.serial_code} | PIN: ${member.pin_hint}`,
  ].join('\n');

  const cleanDigits = (member.phone ?? '').replace(/\D/g, '');
  const whatsappUrl = cleanDigits
    ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(whatsappMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`;

  return {
    paymentId: payment.id,
    accountsStatus: payment.confirmation_status ?? 'pending_confirmation',
    confirmedBy: payment.confirmed_by ?? null,
    confirmedAt: payment.confirmed_at ?? null,
    weeksCount,
    dailyRateNgn,
    scheduledDaysCount,
    receiptNumber: payment.receipt_number,
    verifiedAt: payment.created_at,
    paymentMethod: payment.payment_method,
    paymentMethodLabel,
    paymentReference,
    bankOrTerminal: payment.bank_or_terminal,
    amountNgn: payment.amount_ngn,
    amountCents: payment.amount_cents,
    currency: payment.currency,
    emailRecipient: member.email,
    emailStatus: payment.email_sent_at ? ('sent' as const) : ('pending' as const),
    emailSentAt: payment.email_sent_at,
    emailSubject,
    emailBody,
    whatsappPhone: member.phone,
    whatsappStatus: payment.whatsapp_sent_at ? ('sent' as const) : ('pending' as const),
    whatsappSentAt: payment.whatsapp_sent_at,
    whatsappMessage,
    whatsappUrl,
  };
}

app.post('/api/members', requireAuth, requirePermission('members.write'), (req: Request, res: Response) => {
  const {
    fullName,
    email,
    phone,
    country,
    stateRegion,
    localProvince,
    locationId,
    planId,
    facilityType,
    availableDays,
    billingCycle,
    weeksCount,
    dailyRateNgn,
    subscriptionStart,
    subscriptionEnd,
    pin,
    paymentMethod,
    bankTransferLast6,
    posSerialCode,
    bankOrTerminal,
    currency,
  } = req.body as {
    fullName?: string;
    email?: string;
    phone?: string;
    country?: string;
    stateRegion?: string;
    localProvince?: string;
    locationId?: number;
    planId?: number;
    facilityType?: string;
    availableDays?: string[] | string;
    billingCycle?: string;
    weeksCount?: number;
    dailyRateNgn?: number;
    subscriptionStart?: string;
    subscriptionEnd?: string;
    pin?: string;
    paymentMethod?: string;
    bankTransferLast6?: string;
    posSerialCode?: string;
    bankOrTerminal?: string;
    currency?: string;
  };

  const cleanName = (fullName ?? '').trim();
  const cleanEmail = (email ?? '').trim().toLowerCase();
  const cleanPhone = (phone ?? '').trim();
  const cleanCountry = (country ?? 'Nigeria').trim().slice(0, 80);
  const cleanState = (stateRegion ?? 'Lagos').trim().slice(0, 80);
  const cleanLocal = (localProvince ?? '').trim().slice(0, 100);
  const cleanPin = (pin ?? String(crypto.randomInt(100000, 999999))).trim();
  const locId = Number(locationId);
  const pId = Number(planId);
  const cleanFacilityType = (facilityType ?? 'Gym').trim();
  if (!ALLOWED_FACILITY_TYPES.has(cleanFacilityType)) {
    res.status(400).json({ error: 'Please select a valid facility type.' });
    return;
  }

  let normalizedDays: string[] = [...ALLOWED_WEEK_DAYS];
  if (Array.isArray(availableDays)) {
    const requested = new Set(availableDays.map((d) => String(d).trim()));
    normalizedDays = ALLOWED_WEEK_DAYS.filter((d) => requested.has(d));
  } else if (typeof availableDays === 'string' && availableDays.trim()) {
    const requested = new Set(
      availableDays
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean)
    );
    normalizedDays = ALLOWED_WEEK_DAYS.filter((d) => requested.has(d));
  }
  if (normalizedDays.length === 0) {
    res.status(400).json({ error: 'Select at least one available day for registration.' });
    return;
  }
  const cleanAvailableDays = normalizedDays.join(', ');

  const rawCycle = (billingCycle ?? 'monthly').trim().toLowerCase();
  if (!['weekly', 'monthly', 'quarterly'].includes(rawCycle)) {
    res.status(400).json({ error: 'Billing cycle must be weekly, monthly, or quarterly.' });
    return;
  }
  const cleanCycle = rawCycle as 'weekly' | 'monthly' | 'quarterly';
  const safeWeeksCount =
    cleanCycle === 'weekly'
      ? Math.max(1, Math.min(52, Math.round(Number(weeksCount) || 1)))
      : cleanCycle === 'monthly'
        ? 4
        : 12;

  if (!cleanName || !cleanEmail.includes('@') || !cleanCountry || !cleanState || !locId || !pId) {
    res.status(400).json({
      error: 'Name, valid email, country, state/region, gym location, and subscription plan are required.',
    });
    return;
  }
  if (!/^\d{6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'Entry PIN must be exactly 6 numeric digits.' });
    return;
  }

  // Mandatory Pre-Creation Payment Verification (Bank Transfer Last 6 Digits OR POS Card Serial Code)
  const cleanPaymentMethod = (paymentMethod ?? '').trim().toLowerCase();
  if (cleanPaymentMethod !== 'bank_transfer' && cleanPaymentMethod !== 'pos_card') {
    res.status(400).json({
      error: 'Payment verification is required before creating a member. Choose Bank Transfer or POS Card.',
    });
    return;
  }
  const cleanBankLast6 = (bankTransferLast6 ?? '').replace(/\D/g, '').trim();
  const cleanPosSerial = (posSerialCode ?? '').trim().toUpperCase();
  const cleanBankOrTerminal = (bankOrTerminal ?? '').trim().slice(0, 80);
  const cleanCurrency: 'NGN' | 'USD' = currency === 'USD' ? 'USD' : 'NGN';

  if (cleanPaymentMethod === 'bank_transfer') {
    if (!/^\d{6}$/.test(cleanBankLast6)) {
      res.status(400).json({
        error: 'Bank Transfer verification requires the exact last 6 numeric digits of the transfer reference.',
      });
      return;
    }
  } else if (!/^[A-Z0-9-]{6,32}$/.test(cleanPosSerial)) {
    res.status(400).json({
      error: 'POS Card verification requires a valid POS receipt serial code (6-32 letters, numbers, or dashes).',
    });
    return;
  }

  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(locId)
  ) {
    res.status(403).json({ error: 'You are not authorized to register members at this location.' });
    return;
  }

  const plan = db
    .prepare('SELECT id, code, name, duration_days, monthly_price_ngn, monthly_price_cents FROM subscription_plans WHERE id = ?')
    .get(pId) as
    | {
        id: number;
        code: string;
        name: string;
        duration_days: number;
        monthly_price_ngn: number;
        monthly_price_cents: number;
      }
    | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const startIso = subscriptionStart ? parseStrictIsoDate(subscriptionStart) : todayIso;
  if (!startIso) {
    res.status(400).json({ error: 'Invalid subscription start date. Use YYYY-MM-DD.' });
    return;
  }
  const defaultDays = cleanCycle === 'weekly' ? safeWeeksCount * 7 : BILLING_CYCLE_DAYS[cleanCycle];
  const endIso = subscriptionEnd
    ? parseStrictIsoDate(subscriptionEnd)
    : addUtcDays(startIso, defaultDays);
  if (!endIso) {
    res.status(400).json({ error: 'Invalid subscription end date. Use YYYY-MM-DD.' });
    return;
  }
  if (endIso <= startIso) {
    res.status(400).json({ error: 'Subscription end date must be after the start date.' });
    return;
  }

  const initialStatus = computeStatusFromEndDate(endIso);
  const randNum = crypto.randomInt(2000, 9999);
  const memberCode = `MEM-${randNum}`;
  const serialCode = `KXS-2026-${randNum}-${plan.code.slice(0, 3)}`;
  const rfidCardUid = `RFID-2026-${randNum}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const firstTag = cleanName.split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'USER';
  const fpId = `FP-PENDING-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${firstTag}`;
  const faceId = `FACE-PENDING-${crypto.randomInt(1000, 9999)}-${firstTag}`;
  const qrToken = generateSignedQrToken(memberCode, serialCode);

  const defaultDailyNgn = computeDailyRateNgnServer(plan.monthly_price_ngn);
  const requestedDaily = Number(dailyRateNgn);
  const effectiveDailyRateNgn =
    Number.isFinite(requestedDaily) && requestedDaily >= 100 && requestedDaily <= 500000
      ? Math.round(requestedDaily)
      : defaultDailyNgn;

  let amountNgn: number;
  let amountCents: number;
  if (cleanCycle === 'weekly') {
    const totalActiveDays = normalizedDays.length * safeWeeksCount;
    const fxRate = readNgnUsdRate();
    amountNgn = effectiveDailyRateNgn * totalActiveDays;
    amountCents = Math.max(100, Math.round((amountNgn / fxRate) * 100));
  } else {
    const cyclePricing = computeCyclePricing(
      plan.monthly_price_ngn,
      plan.monthly_price_cents,
      cleanCycle
    );
    amountNgn = cyclePricing.amountNgn;
    amountCents = cyclePricing.amountCents;
  }

  const receiptNumber = `KXS-RCP-${new Date().getUTCFullYear()}-${crypto.randomInt(100000, 999999)}`;
  const nowIso = new Date().toISOString();

  try {
    const createResult = db.transaction(() => {
      const inserted = db
        .prepare(
          `INSERT INTO members (
            member_code, full_name, email, phone, country, state_region, local_province,
            location_id, plan_id, facility_type, available_days, billing_cycle,
            weeks_count, daily_rate_ngn, biometrics_enrolled, status,
            subscription_start, subscription_end, serial_code, rfid_card_uid, pin_hash, pin_hint,
            fingerprint_template_id, face_vector_id, qr_secret_token, reminder_3day_sent
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          memberCode,
          cleanName,
          cleanEmail,
          cleanPhone || '+234 800 000 0000',
          cleanCountry,
          cleanState,
          cleanLocal || cleanState,
          locId,
          pId,
          cleanFacilityType,
          cleanAvailableDays,
          cleanCycle,
          safeWeeksCount,
          effectiveDailyRateNgn,
          initialStatus,
          startIso,
          endIso,
          serialCode,
          rfidCardUid,
          hashSecret(cleanPin),
          cleanPin,
          fpId,
          faceId,
          qrToken
        );

      const newId = Number(inserted.lastInsertRowid);

      const payInsert = db
        .prepare(
          `INSERT INTO member_payments (
            member_id, receipt_number, payment_method, bank_transfer_last6, pos_serial_code,
            bank_or_terminal, amount_ngn, amount_cents, currency, billing_cycle,
            plan_name, facility_type, verified_by, email_sent_at, whatsapp_sent_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId,
          receiptNumber,
          cleanPaymentMethod,
          cleanPaymentMethod === 'bank_transfer' ? cleanBankLast6 : '',
          cleanPaymentMethod === 'pos_card' ? cleanPosSerial : '',
          cleanBankOrTerminal,
          amountNgn,
          amountCents,
          cleanCurrency,
          cleanCycle,
          plan.name,
          cleanFacilityType,
          req.auth!.email,
          nowIso,
          nowIso,
          nowIso
        );

      const created = db
        .prepare(
          `SELECT m.*, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, l.name as location_name,
                  mp.id as latest_payment_id, mp.confirmation_status as latest_payment_status, mp.receipt_number as latest_payment_receipt
           FROM members m
           JOIN subscription_plans p ON p.id = m.plan_id
           JOIN locations l ON l.id = m.location_id
           LEFT JOIN member_payments mp ON mp.id = ?
           WHERE m.id = ?`
        )
        .get(Number(payInsert.lastInsertRowid), newId) as {
        id: number;
        member_code: string;
        full_name: string;
        email: string;
        phone: string;
        facility_type: string;
        available_days: string;
        billing_cycle: string;
        weeks_count: number;
        daily_rate_ngn: number;
        biometrics_enrolled: number;
        subscription_start: string;
        subscription_end: string;
        serial_code: string;
        pin_hint: string;
        plan_name: string;
        location_name: string;
      };

      const paymentRow = db
        .prepare('SELECT * FROM member_payments WHERE id = ?')
        .get(Number(payInsert.lastInsertRowid)) as {
        id: number;
        member_id: number;
        receipt_number: string;
        payment_method: 'bank_transfer' | 'pos_card';
        bank_transfer_last6: string;
        pos_serial_code: string;
        bank_or_terminal: string;
        amount_ngn: number;
        amount_cents: number;
        currency: 'NGN' | 'USD';
        confirmation_status: 'pending_confirmation' | 'confirmed' | 'flagged';
        confirmed_by: string | null;
        confirmed_at: string | null;
        email_sent_at: string | null;
        whatsapp_sent_at: string | null;
        created_at: string;
      };

      const confirmation = buildMemberConfirmationPayload({
        member: created,
        payment: paymentRow,
      });

      const daysRem = Math.max(0, daysUntilDate(endIso));
      // Log Email & WhatsApp Confirmation Dispatches
      db.prepare(
        `INSERT INTO notification_queue (
          member_id, recipient_email, notification_type, days_remaining,
          subject, body_preview, dispatch_status, scheduled_for, sent_at
        ) VALUES (?, ?, 'confirmation_email', ?, ?, ?, 'sent', ?, ?)`
      ).run(
        newId,
        created.email,
        daysRem,
        confirmation.emailSubject,
        confirmation.emailBody.slice(0, 380),
        nowIso,
        nowIso
      );

      db.prepare(
        `INSERT INTO notification_queue (
          member_id, recipient_email, notification_type, days_remaining,
          subject, body_preview, dispatch_status, scheduled_for, sent_at
        ) VALUES (?, ?, 'confirmation_whatsapp', ?, ?, ?, 'sent', ?, ?)`
      ).run(
        newId,
        created.phone || created.email,
        daysRem,
        `WhatsApp Confirmation (${receiptNumber})`,
        confirmation.whatsappMessage.slice(0, 380),
        nowIso,
        nowIso
      );

      return { member: created, payment: paymentRow, confirmation };
    })();

    broadcastEvent(
      'payment_alert',
      {
        receiptNumber: createResult.payment.receipt_number,
        memberName: createResult.member.full_name,
        paymentMethod: createResult.payment.payment_method,
        amountNgn: createResult.payment.amount_ngn,
        amountCents: createResult.payment.amount_cents,
        reference:
          createResult.payment.payment_method === 'bank_transfer'
            ? `Last 6: ${createResult.payment.bank_transfer_last6}`
            : `POS: ${createResult.payment.pos_serial_code}`,
      },
      locId
    );

    res.status(201).json(createResult);
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'Member with this email already exists.',
    });
  }
});

app.get('/api/members/:id/confirmation', requireAuth, requirePermission('members.read'), (req: Request, res: Response) => {
  const memberId = Number(req.params.id);
  const member = db
    .prepare(
      `SELECT m.*, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, l.name as location_name
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       JOIN locations l ON l.id = m.location_id
       WHERE m.id = ?`
    )
    .get(memberId) as
    | {
        id: number;
        location_id: number;
        member_code: string;
        full_name: string;
        email: string;
        phone: string;
        facility_type: string;
        billing_cycle: string;
        subscription_start: string;
        subscription_end: string;
        serial_code: string;
        pin_hint: string;
        plan_name: string;
        monthly_price_ngn: number;
        monthly_price_cents: number;
        location_name: string;
      }
    | undefined;

  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(member.location_id)
  ) {
    res.status(403).json({ error: 'Location scope violation.' });
    return;
  }

  const latestPayment = db
    .prepare('SELECT * FROM member_payments WHERE member_id = ? ORDER BY id DESC LIMIT 1')
    .get(memberId) as
    | {
        id: number;
        receipt_number: string;
        payment_method: 'bank_transfer' | 'pos_card';
        bank_transfer_last6: string;
        pos_serial_code: string;
        bank_or_terminal: string;
        amount_ngn: number;
        amount_cents: number;
        currency: 'NGN' | 'USD';
        confirmation_status: 'pending_confirmation' | 'confirmed' | 'flagged';
        confirmed_by: string | null;
        confirmed_at: string | null;
        email_sent_at: string | null;
        whatsapp_sent_at: string | null;
        created_at: string;
      }
    | undefined;

  const cycle = (['weekly', 'monthly', 'quarterly'].includes(member.billing_cycle)
    ? member.billing_cycle
    : 'monthly') as 'weekly' | 'monthly' | 'quarterly';
  const fallbackPricing = computeCyclePricing(
    member.monthly_price_ngn,
    member.monthly_price_cents,
    cycle
  );

  const effectivePayment = latestPayment ?? {
    receipt_number: `KXS-RCP-${member.member_code}`,
    payment_method: 'bank_transfer' as const,
    bank_transfer_last6: '000000',
    pos_serial_code: '',
    bank_or_terminal: 'Verified on file',
    amount_ngn: fallbackPricing.amountNgn,
    amount_cents: fallbackPricing.amountCents,
    currency: 'NGN' as const,
    confirmation_status: 'confirmed' as const,
    confirmed_by: null,
    confirmed_at: null,
    email_sent_at: null,
    whatsapp_sent_at: null,
    created_at: new Date().toISOString(),
  };

  res.json({
    member: {
      ...member,
      latest_payment_id: latestPayment?.id ?? null,
      latest_payment_status: latestPayment?.confirmation_status ?? 'confirmed',
      latest_payment_receipt: latestPayment?.receipt_number ?? null,
    },
    payment: latestPayment ?? null,
    confirmation: buildMemberConfirmationPayload({ member, payment: effectivePayment }),
  });
});

app.post(
  '/api/members/:id/enroll-biometrics',
  requireAuth,
  requirePermission('members.write'),
  (req: Request, res: Response) => {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }

    const member = db
      .prepare(
        `SELECT m.*, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, l.name as location_name
         FROM members m
         JOIN subscription_plans p ON p.id = m.plan_id
         JOIN locations l ON l.id = m.location_id
         WHERE m.id = ?`
      )
      .get(memberId) as
      | {
          id: number;
          location_id: number;
          member_code: string;
          full_name: string;
          email: string;
          phone: string;
          facility_type: string;
          available_days: string;
          billing_cycle: string;
          weeks_count: number;
          daily_rate_ngn: number;
          subscription_start: string;
          subscription_end: string;
          serial_code: string;
          pin_hint: string;
          plan_name: string;
          location_name: string;
        }
      | undefined;

    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(member.location_id)
    ) {
      res.status(403).json({ error: 'Forbidden: Member belongs to a branch outside your scope.' });
      return;
    }

    // Gate biometric enrollment & turnstile activation strictly behind Accounts Portal payment confirmation
    const latestPayment = db
      .prepare('SELECT * FROM member_payments WHERE member_id = ? ORDER BY id DESC LIMIT 1')
      .get(memberId) as
      | {
          id: number;
          receipt_number: string;
          payment_method: 'bank_transfer' | 'pos_card';
          bank_transfer_last6: string;
          pos_serial_code: string;
          bank_or_terminal: string;
          amount_ngn: number;
          amount_cents: number;
          currency: 'NGN' | 'USD';
          confirmation_status: 'pending_confirmation' | 'confirmed' | 'flagged';
          confirmed_by: string | null;
          confirmed_at: string | null;
          email_sent_at: string | null;
          whatsapp_sent_at: string | null;
          created_at: string;
        }
      | undefined;

    if (latestPayment && latestPayment.confirmation_status !== 'confirmed') {
      res.status(409).json({
        error:
          latestPayment.confirmation_status === 'flagged'
            ? 'Payment is flagged in the Accounts Portal. Resolve payment review before biometric enrollment.'
            : 'Accounts Portal payment confirmation is required before enrolling biometrics and activating gate entry.',
        accountsStatus: latestPayment.confirmation_status,
        paymentId: latestPayment.id,
      });
      return;
    }

    const {
      fingerprintCaptured,
      fingerprintQuality,
      faceCaptured,
      faceConfidence,
      pin,
      confirmPin,
    } = (req.body ?? {}) as {
      fingerprintCaptured?: boolean;
      fingerprintQuality?: number;
      faceCaptured?: boolean;
      faceConfidence?: number;
      pin?: string;
      confirmPin?: string;
    };

    if (!fingerprintCaptured) {
      res.status(400).json({ error: 'Capture the member fingerprint scan before activating gate entry.' });
      return;
    }
    if (!faceCaptured) {
      res.status(400).json({ error: 'Capture the member facial recognition scan before activating gate entry.' });
      return;
    }
    const cleanPin = (pin ?? '').trim();
    const cleanConfirmPin = (confirmPin ?? '').trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      res.status(400).json({ error: 'Entry PIN must be exactly 6 numeric digits.' });
      return;
    }
    if (cleanConfirmPin && cleanConfirmPin !== cleanPin) {
      res.status(400).json({ error: 'Confirmed 6-digit PIN does not match.' });
      return;
    }

    const fpQuality = Math.max(80, Math.min(100, Number(fingerprintQuality) || 98));
    const faceScore = Math.max(80, Math.min(100, Number(faceConfidence) || 99));
    const firstTag =
      member.full_name.split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'USER';
    const nextFpId = `FP-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${firstTag}`;
    const nextFaceId = `FACE-V4-${crypto.randomInt(1000, 9999)}-${firstTag}`;
    const nowIso = new Date().toISOString();
    const nextStatus = computeStatusFromEndDate(member.subscription_end);

    db.transaction(() => {
      db.prepare(
        `UPDATE members
         SET fingerprint_template_id = ?,
             face_vector_id = ?,
             pin_hash = ?,
             pin_hint = ?,
             pin_customized = 1,
             biometrics_enrolled = 1,
             biometrics_enrolled_at = ?,
             biometrics_enrolled_by = ?,
             status = ?
         WHERE id = ?`
      ).run(
        nextFpId,
        nextFaceId,
        hashSecret(cleanPin),
        cleanPin,
        nowIso,
        req.auth!.fullName,
        nextStatus,
        memberId
      );

      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (?, ?, ?, ?, 'members.write', 'GRANTED', ?)`
      ).run(
        req.auth!.userId,
        req.auth!.email,
        req.auth!.roleCode,
        `POST /api/members/${memberId}/enroll-biometrics`,
        `Enrolled fingerprint (${nextFpId}, ${fpQuality}%), face vector (${nextFaceId}, ${faceScore}%), and 6-digit PIN for ${member.full_name} (${member.member_code}). Gate access activated.`
      );
    })();

    const updatedMember = db
      .prepare(
        `SELECT m.*, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, l.name as location_name,
                (SELECT mp.id FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as latest_payment_id,
                (SELECT mp.confirmation_status FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as latest_payment_status,
                (SELECT mp.receipt_number FROM member_payments mp WHERE mp.member_id = m.id ORDER BY mp.id DESC LIMIT 1) as latest_payment_receipt
         FROM members m
         JOIN subscription_plans p ON p.id = m.plan_id
         JOIN locations l ON l.id = m.location_id
         WHERE m.id = ?`
      )
      .get(memberId) as typeof member & {
        fingerprint_template_id: string;
        face_vector_id: string;
        biometrics_enrolled: number;
        biometrics_enrolled_at: string;
        biometrics_enrolled_by: string;
      };

    broadcastEvent(
      'access_event',
      {
        memberName: updatedMember.full_name,
        decision: 'GRANTED',
        authMethod: 'biometric_enrollment',
      },
      member.location_id
    );

    res.json({
      enrolled: true,
      member: updatedMember,
      confirmation: latestPayment
        ? buildMemberConfirmationPayload({ member: updatedMember, payment: latestPayment })
        : null,
    });
  }
);

app.patch(
  '/api/members/:id/card',
  requireAuth,
  requirePermission('members.write'),
  (req: Request, res: Response) => {
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({ error: 'Invalid member ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, location_id, member_code, full_name FROM members WHERE id = ?')
      .get(memberId) as
      | { id: number; location_id: number; member_code: string; full_name: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(existing.location_id)
    ) {
      res.status(403).json({ error: 'Forbidden: Member belongs to a branch outside your scope.' });
      return;
    }

    const { rfidCardUid } = (req.body ?? {}) as { rfidCardUid?: string };
    const cleanUid = (rfidCardUid ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,40}$/.test(cleanUid)) {
      res.status(400).json({
        error: 'Access Card UID must be 4–40 uppercase letters, digits, or hyphens (e.g. RFID-2026-2684-A1B2).',
      });
      return;
    }
    const duplicate = db
      .prepare('SELECT id, full_name FROM members WHERE UPPER(rfid_card_uid) = ? AND id != ?')
      .get(cleanUid, memberId) as { id: number; full_name: string } | undefined;
    if (duplicate) {
      res.status(409).json({
        error: `Access card UID ${cleanUid} is already assigned to ${duplicate.full_name}.`,
      });
      return;
    }

    db.prepare('UPDATE members SET rfid_card_uid = ? WHERE id = ?').run(cleanUid, memberId);
    res.json({ updated: true, memberId, rfidCardUid: cleanUid });
  }
);

app.post(
  '/api/members/:id/send-confirmation',
  requireAuth,
  requirePermission('members.write'),
  (req: Request, res: Response) => {
    const memberId = Number(req.params.id);
    const { channel } = (req.body ?? {}) as { channel?: string };
    const cleanChannel = (channel ?? 'both').trim().toLowerCase();
    if (!['email', 'whatsapp', 'both'].includes(cleanChannel)) {
      res.status(400).json({ error: 'Channel must be email, whatsapp, or both.' });
      return;
    }

    const member = db
      .prepare(
        `SELECT m.*, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, l.name as location_name
         FROM members m
         JOIN subscription_plans p ON p.id = m.plan_id
         JOIN locations l ON l.id = m.location_id
         WHERE m.id = ?`
      )
      .get(memberId) as
      | {
          id: number;
          location_id: number;
          member_code: string;
          full_name: string;
          email: string;
          phone: string;
          facility_type: string;
          billing_cycle: string;
          subscription_start: string;
          subscription_end: string;
          serial_code: string;
          pin_hint: string;
          plan_name: string;
          monthly_price_ngn: number;
          monthly_price_cents: number;
          location_name: string;
        }
      | undefined;

    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(member.location_id)
    ) {
      res.status(403).json({ error: 'Location scope violation.' });
      return;
    }

    const latestPayment = db
      .prepare('SELECT * FROM member_payments WHERE member_id = ? ORDER BY id DESC LIMIT 1')
      .get(memberId) as
      | {
          id: number;
          receipt_number: string;
          payment_method: 'bank_transfer' | 'pos_card';
          bank_transfer_last6: string;
          pos_serial_code: string;
          bank_or_terminal: string;
          amount_ngn: number;
          amount_cents: number;
          currency: 'NGN' | 'USD';
          email_sent_at: string | null;
          whatsapp_sent_at: string | null;
          created_at: string;
        }
      | undefined;

    const nowIso = new Date().toISOString();
    const cycle = (['weekly', 'monthly', 'quarterly'].includes(member.billing_cycle)
      ? member.billing_cycle
      : 'monthly') as 'weekly' | 'monthly' | 'quarterly';
    const fallbackPricing = computeCyclePricing(
      member.monthly_price_ngn,
      member.monthly_price_cents,
      cycle
    );

    const paymentSnapshot = latestPayment
      ? {
          ...latestPayment,
          email_sent_at:
            cleanChannel === 'email' || cleanChannel === 'both'
              ? nowIso
              : latestPayment.email_sent_at,
          whatsapp_sent_at:
            cleanChannel === 'whatsapp' || cleanChannel === 'both'
              ? nowIso
              : latestPayment.whatsapp_sent_at,
        }
      : {
          receipt_number: `KXS-RCP-${member.member_code}`,
          payment_method: 'bank_transfer' as const,
          bank_transfer_last6: '000000',
          pos_serial_code: '',
          bank_or_terminal: 'Verified on file',
          amount_ngn: fallbackPricing.amountNgn,
          amount_cents: fallbackPricing.amountCents,
          currency: 'NGN' as const,
          email_sent_at: cleanChannel === 'email' || cleanChannel === 'both' ? nowIso : null,
          whatsapp_sent_at: cleanChannel === 'whatsapp' || cleanChannel === 'both' ? nowIso : null,
          created_at: nowIso,
        };

    const confirmation = buildMemberConfirmationPayload({
      member,
      payment: paymentSnapshot,
    });

    const daysRem = Math.max(0, daysUntilDate(member.subscription_end));
    const dispatchedChannels: string[] = [];

    if (cleanChannel === 'email' || cleanChannel === 'both') {
      db.prepare(
        `INSERT INTO notification_queue (
          member_id, recipient_email, notification_type, days_remaining,
          subject, body_preview, dispatch_status, scheduled_for, sent_at
        ) VALUES (?, ?, 'confirmation_email', ?, ?, ?, 'sent', ?, ?)`
      ).run(
        memberId,
        member.email,
        daysRem,
        confirmation.emailSubject,
        confirmation.emailBody.slice(0, 380),
        nowIso,
        nowIso
      );
      if (latestPayment) {
        db.prepare('UPDATE member_payments SET email_sent_at = ? WHERE id = ?').run(
          nowIso,
          latestPayment.id
        );
      }
      dispatchedChannels.push('email');
    }

    if (cleanChannel === 'whatsapp' || cleanChannel === 'both') {
      db.prepare(
        `INSERT INTO notification_queue (
          member_id, recipient_email, notification_type, days_remaining,
          subject, body_preview, dispatch_status, scheduled_for, sent_at
        ) VALUES (?, ?, 'confirmation_whatsapp', ?, ?, ?, 'sent', ?, ?)`
      ).run(
        memberId,
        member.phone || member.email,
        daysRem,
        `WhatsApp Confirmation (${confirmation.receiptNumber})`,
        confirmation.whatsappMessage.slice(0, 380),
        nowIso,
        nowIso
      );
      if (latestPayment) {
        db.prepare('UPDATE member_payments SET whatsapp_sent_at = ? WHERE id = ?').run(
          nowIso,
          latestPayment.id
        );
      }
      dispatchedChannels.push('whatsapp');
    }

    res.json({
      dispatched: true,
      channels: dispatchedChannels,
      sentAt: nowIso,
      confirmation,
    });
  }
);

app.post('/api/members/:id/renew', requireAuth, requirePermission('members.write'), (req: Request, res: Response) => {
  const memberId = Number(req.params.id);
  const member = db
    .prepare(
      `SELECT m.*, p.duration_days
       FROM members m JOIN subscription_plans p ON p.id = m.plan_id
       WHERE m.id = ?`
    )
    .get(memberId) as
    | { id: number; location_id: number; plan_id: number; billing_cycle: string; duration_days: number }
    | undefined;

  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(member.location_id)
  ) {
    res.status(403).json({ error: 'Location scope violation.' });
    return;
  }

  const body = (req.body ?? {}) as {
    billingCycle?: string;
    planId?: number;
    subscriptionStart?: string;
    subscriptionEnd?: string;
  };

  const fallbackCycle = ['weekly', 'monthly', 'quarterly'].includes(member.billing_cycle)
    ? (member.billing_cycle as 'weekly' | 'monthly' | 'quarterly')
    : 'monthly';
  const requestedCycle = body.billingCycle ? body.billingCycle.trim().toLowerCase() : fallbackCycle;
  if (!['weekly', 'monthly', 'quarterly'].includes(requestedCycle)) {
    res.status(400).json({ error: 'Billing cycle must be weekly, monthly, or quarterly.' });
    return;
  }
  const cleanCycle = requestedCycle as 'weekly' | 'monthly' | 'quarterly';

  let nextPlanId = member.plan_id;
  if (body.planId !== undefined) {
    const pId = Number(body.planId);
    const planExists = db
      .prepare('SELECT id FROM subscription_plans WHERE id = ?')
      .get(pId) as { id: number } | undefined;
    if (!planExists) {
      res.status(404).json({ error: 'Selected subscription plan not found.' });
      return;
    }
    nextPlanId = pId;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const startIso = body.subscriptionStart ? parseStrictIsoDate(body.subscriptionStart) : todayIso;
  if (!startIso) {
    res.status(400).json({ error: 'Invalid renewal start date. Use YYYY-MM-DD.' });
    return;
  }
  const endIso = body.subscriptionEnd
    ? parseStrictIsoDate(body.subscriptionEnd)
    : addUtcDays(startIso, BILLING_CYCLE_DAYS[cleanCycle]);
  if (!endIso) {
    res.status(400).json({ error: 'Invalid renewal end date. Use YYYY-MM-DD.' });
    return;
  }
  if (endIso <= startIso) {
    res.status(400).json({ error: 'Subscription end date must be after the start date.' });
    return;
  }

  const nextStatus = computeStatusFromEndDate(endIso);

  db.prepare(
    `UPDATE members
     SET plan_id = ?, billing_cycle = ?, status = ?, subscription_start = ?, subscription_end = ?, reminder_3day_sent = 0
     WHERE id = ?`
  ).run(nextPlanId, cleanCycle, nextStatus, startIso, endIso, memberId);

  res.json({
    renewed: true,
    billingCycle: cleanCycle,
    subscriptionStart: startIso,
    subscriptionEnd: endIso,
    status: nextStatus,
  });
});

app.patch('/api/members/:id/status', requireAuth, requirePermission('members.write'), (req: Request, res: Response) => {
  const memberId = Number(req.params.id);
  const { status } = req.body as { status?: string };
  if (!status || !['active', 'expiring_soon', 'overdue', 'suspended'].includes(status)) {
    res.status(400).json({ error: 'Invalid status value.' });
    return;
  }
  const member = db.prepare('SELECT id, location_id FROM members WHERE id = ?').get(memberId) as
    | { id: number; location_id: number }
    | undefined;
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(member.location_id)
  ) {
    res.status(403).json({ error: 'Location scope violation.' });
    return;
  }

  let newEnd: string | null = null;
  if (status === 'overdue') {
    const d = new Date(Date.now() - 3 * 24 * 3600 * 1000);
    newEnd = d.toISOString().slice(0, 10);
  } else if (status === 'expiring_soon') {
    const d = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    newEnd = d.toISOString().slice(0, 10);
  }

  if (newEnd) {
    db.prepare('UPDATE members SET status = ?, subscription_end = ? WHERE id = ?').run(
      status,
      newEnd,
      memberId
    );
  } else {
    db.prepare('UPDATE members SET status = ? WHERE id = ?').run(status, memberId);
  }

  res.json({ updated: true, status });
});

app.patch(
  '/api/members/:id/credentials',
  requireAuth,
  requirePermission('members.write'),
  (req: Request, res: Response) => {
    const memberId = Number(req.params.id);
    const { pin, reenrollFingerprint, reenrollFace, rotateQr, planId } = req.body as {
      pin?: string;
      reenrollFingerprint?: boolean;
      reenrollFace?: boolean;
      rotateQr?: boolean;
      planId?: number;
    };

    const member = db
      .prepare('SELECT * FROM members WHERE id = ?')
      .get(memberId) as
      | {
          id: number;
          member_code: string;
          full_name: string;
          location_id: number;
          serial_code: string;
          fingerprint_template_id: string;
          face_vector_id: string;
          qr_secret_token: string;
          plan_id: number;
        }
      | undefined;

    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(member.location_id)
    ) {
      res.status(403).json({ error: 'Location scope violation.' });
      return;
    }

    const firstTag =
      member.full_name.split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'USER';
    let nextFp = member.fingerprint_template_id;
    let nextFace = member.face_vector_id;
    let nextSerial = member.serial_code;
    let nextQr = member.qr_secret_token;
    let nextPlanId = member.plan_id;

    if (reenrollFingerprint) {
      nextFp = `FP-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${firstTag}`;
    }
    if (reenrollFace) {
      nextFace = `FACE-V4-${crypto.randomInt(1000, 9999)}-${firstTag}`;
    }
    if (planId && Number(planId) !== member.plan_id) {
      const plan = db
        .prepare('SELECT id, code FROM subscription_plans WHERE id = ?')
        .get(Number(planId)) as { id: number; code: string } | undefined;
      if (plan) nextPlanId = plan.id;
    }
    if (rotateQr) {
      const suffix = crypto.randomInt(1000, 9999);
      nextSerial = `KXS-2026-${suffix}-${member.serial_code.slice(-3)}`;
      nextQr = generateSignedQrToken(member.member_code, nextSerial);
    }

    if (pin !== undefined && pin.trim() !== '') {
      const cleanPin = pin.trim();
      if (!/^\d{6}$/.test(cleanPin)) {
        res.status(400).json({ error: 'PIN must be exactly 6 numeric digits.' });
        return;
      }
      db.prepare(
        `UPDATE members
         SET pin_hash = ?, pin_hint = ?, fingerprint_template_id = ?, face_vector_id = ?,
             serial_code = ?, qr_secret_token = ?, plan_id = ?
         WHERE id = ?`
      ).run(
        hashSecret(cleanPin),
        cleanPin,
        nextFp,
        nextFace,
        nextSerial,
        nextQr,
        nextPlanId,
        memberId
      );
    } else {
      db.prepare(
        `UPDATE members
         SET fingerprint_template_id = ?, face_vector_id = ?, serial_code = ?, qr_secret_token = ?, plan_id = ?
         WHERE id = ?`
      ).run(nextFp, nextFace, nextSerial, nextQr, nextPlanId, memberId);
    }

    const updated = db
      .prepare(
        `SELECT m.*, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, l.name as location_name
         FROM members m
         JOIN subscription_plans p ON p.id = m.plan_id
         JOIN locations l ON l.id = m.location_id
         WHERE m.id = ?`
      )
      .get(memberId);

    res.json({ updated: true, member: updated });
  }
);

app.post(
  '/api/members/:id/provision-portal',
  requireAuth,
  requirePermission('members.write'),
  (req: Request, res: Response) => {
    const memberId = Number(req.params.id);
    const { password } = req.body as { password?: string };
    const cleanPassword = (password ?? '').trim();
    if (cleanPassword.length < 8) {
      res.status(400).json({ error: 'Portal password must be at least 8 characters long.' });
      return;
    }

    const member = db
      .prepare('SELECT * FROM members WHERE id = ?')
      .get(memberId) as
      | {
          id: number;
          full_name: string;
          email: string;
          location_id: number;
          pin_hash: string;
          fingerprint_template_id: string;
          serial_code: string;
          qr_secret_token: string;
        }
      | undefined;

    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(member.location_id)
    ) {
      res.status(403).json({ error: 'Location scope violation.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ? OR member_id = ?')
      .get(member.email, member.id) as { id: number } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE users
         SET password_hash = ?, pin_hash = ?, biometric_token = ?, serial_key = ?, qr_login_token = ?, status = 'active'
         WHERE id = ?`
      ).run(
        hashSecret(cleanPassword),
        member.pin_hash,
        member.fingerprint_template_id,
        member.serial_code,
        member.qr_secret_token,
        existing.id
      );
      res.json({ provisioned: true, email: member.email, updatedExisting: true });
      return;
    }

    const memberRole = db
      .prepare("SELECT id FROM roles WHERE code = 'standard_member'")
      .get() as { id: number };

    db.prepare(
      `INSERT INTO users (
        email, full_name, role_id, member_id, password_hash, pin_hash,
        biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', NULL)`
    ).run(
      member.email,
      member.full_name,
      memberRole.id,
      member.id,
      hashSecret(cleanPassword),
      member.pin_hash,
      member.fingerprint_template_id,
      member.serial_code,
      member.qr_secret_token
    );

    res.status(201).json({ provisioned: true, email: member.email, updatedExisting: false });
  }
);

app.post(
  '/api/members/:id/rotate-credentials',
  requireAuth,
  requirePermission('members.write'),
  (req: Request, res: Response) => {
    const memberId = Number(req.params.id);
    const { newPin } = req.body as { newPin?: string };
    const member = db
      .prepare(
        `SELECT m.id, m.member_code, m.full_name, m.location_id, p.code as plan_code
         FROM members m JOIN subscription_plans p ON p.id = m.plan_id
         WHERE m.id = ?`
      )
      .get(memberId) as
      | { id: number; member_code: string; full_name: string; location_id: number; plan_code: string }
      | undefined;

    if (!member) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(member.location_id)
    ) {
      res.status(403).json({ error: 'Location scope violation.' });
      return;
    }

    const pinToUse =
      newPin && /^\d{6}$/.test(newPin.trim())
        ? newPin.trim()
        : String(crypto.randomInt(100000, 999999));
    const randNum = crypto.randomInt(2000, 9999);
    const firstTag =
      member.full_name
        .split(' ')[0]
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 6) || 'USER';
    const nextSerial = `KXS-2026-${randNum}-${member.plan_code.slice(0, 3)}`;
    const nextQr = generateSignedQrToken(member.member_code, nextSerial);
    const nextFp = `FP-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${firstTag}`;
    const nextFace = `FACE-V4-${crypto.randomInt(1000, 9999)}-${firstTag}`;

    db.prepare(
      `UPDATE members
       SET serial_code = ?, pin_hash = ?, pin_hint = ?, qr_secret_token = ?,
           fingerprint_template_id = ?, face_vector_id = ?
       WHERE id = ?`
    ).run(nextSerial, hashSecret(pinToUse), pinToUse, nextQr, nextFp, nextFace, memberId);

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, ?, 'members.write', 'GRANTED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      `POST /api/members/${memberId}/rotate-credentials`,
      `Rotated signed QR pass, serial code, PIN, and biometric template IDs for ${member.member_code}.`
    );

    res.json({
      rotated: true,
      serialCode: nextSerial,
      qrSecretToken: nextQr,
      fingerprintTemplateId: nextFp,
      faceVectorId: nextFace,
      pinHint: pinToUse,
    });
  }
);

// ============================================================================
// 6. ENCRYPTED BUILDING ENTRY LOGS & CHAIN INTEGRITY VERIFICATION
// ============================================================================
app.get('/api/logs', requireAuth, requirePermission('logs.read_metadata'), (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 'a.location_id');
  const logs = db
    .prepare(
      `SELECT a.id, a.member_id, a.member_name_masked, a.location_id, l.name as location_name,
              a.gate_label, a.auth_method, a.decision, a.deny_reason, a.latency_ms,
              a.ciphertext, a.iv, a.auth_tag, a.prev_hash, a.entry_hash, a.created_at
       FROM access_logs a
       JOIN locations l ON l.id = a.location_id
       WHERE ${locClause.clause}
       ORDER BY a.id DESC
       LIMIT 60`
    )
    .all(...locClause.params);
  res.json({ logs, encryptionMode: getEncryptionKeySourceMode() });
});

app.post('/api/logs/:id/decrypt', requireAuth, requirePermission('logs.decrypt'), (req: Request, res: Response) => {
  const logId = Number(req.params.id);
  const row = db
    .prepare('SELECT id, ciphertext, iv, auth_tag, entry_hash FROM access_logs WHERE id = ?')
    .get(logId) as
    | { id: number; ciphertext: string; iv: string; auth_tag: string; entry_hash: string }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Encrypted log record not found.' });
    return;
  }

  try {
    const plaintext = decryptLogPayload(row.ciphertext, row.iv, row.auth_tag);
    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, ?, 'logs.decrypt', 'GRANTED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      `POST /api/logs/${logId}/decrypt`,
      `Authorized AES-256-GCM decryption of building entry log #${logId}.`
    );
    res.json({ logId: row.id, entryHash: row.entry_hash, decrypted: plaintext });
  } catch {
    res.status(422).json({
      error:
        'Unable to decrypt entry with current key (the log may have been written under an earlier ephemeral key session).',
    });
  }
});

app.get('/api/logs/verify-chain', requireAuth, requirePermission('logs.verify_chain'), (_req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT id, ciphertext, prev_hash, entry_hash, created_at FROM access_logs ORDER BY id ASC')
    .all() as Array<{
    id: number;
    ciphertext: string;
    prev_hash: string;
    entry_hash: string;
    created_at: string;
  }>;

  let expectedPrev = 'GENESIS_AUTHSHEILD_KAYLIXSOFT_V1';
  let tamperedIds: number[] = [];

  for (const row of rows) {
    const recomputed = computeChainHash(row.prev_hash, row.ciphertext, row.created_at);
    if (row.prev_hash !== expectedPrev || recomputed !== row.entry_hash) {
      tamperedIds.push(row.id);
    }
    expectedPrev = row.entry_hash;
  }

  res.json({
    valid: tamperedIds.length === 0,
    checkedCount: rows.length,
    tamperedIds,
    verifiedAt: new Date().toISOString(),
  });
});

// ============================================================================
// 7. DAILY EQUIPMENT MAINTENANCE LOGS
// ============================================================================
app.get('/api/maintenance', requireAuth, requirePermission('maintenance.read'), (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 'e.location_id');
  const items = db
    .prepare(
      `SELECT e.*, l.name as location_name
       FROM equipment_maintenance e
       JOIN locations l ON l.id = e.location_id
       WHERE ${locClause.clause}
       ORDER BY e.id DESC`
    )
    .all(...locClause.params);
  res.json({ items });
});

app.post('/api/maintenance', requireAuth, requirePermission('maintenance.write'), (req: Request, res: Response) => {
  type MaintenanceInput = {
    assetCode?: string;
    equipmentName?: string;
    category?: string;
    locationId?: number;
    conditionStatus?: string;
    nextDueAt?: string;
    notes?: string;
  };

  const body = (req.body ?? {}) as MaintenanceInput & { records?: MaintenanceInput[] };
  const rawRecords: MaintenanceInput[] = Array.isArray(body.records) ? body.records : [body];

  if (rawRecords.length === 0) {
    res.status(400).json({ error: 'At least one equipment inspection record is required.' });
    return;
  }
  if (rawRecords.length > 25) {
    res.status(400).json({ error: 'Maximum of 25 inspection records can be submitted per batch.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const defaultNextDue = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
  const preparedRows: Array<{
    rowNumber: number;
    code: string;
    equipmentName: string;
    category: string;
    locId: number;
    status: string;
    nextDue: string;
    notes: string;
  }> = [];

  const seenCodes = new Set<string>();
  const existingCodeCheck = db.prepare('SELECT 1 FROM equipment_maintenance WHERE asset_code = ?');

  for (let idx = 0; idx < rawRecords.length; idx += 1) {
    const rec = rawRecords[idx] ?? {};
    const rowNumber = idx + 1;
    const locId = Number(rec.locationId);
    const equipmentName = (rec.equipmentName ?? '').trim();
    const category = (rec.category ?? '').trim();

    if (!equipmentName || !category || !locId) {
      res.status(400).json({
        error: `Inspection #${rowNumber}: Equipment name, category, and location are required.`,
      });
      return;
    }

    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(locId)
    ) {
      res.status(403).json({
        error: `Forbidden: You are not authorized to log inspections for branch #${locId} (Inspection #${rowNumber}).`,
      });
      return;
    }

    const status =
      rec.conditionStatus &&
      ['operational', 'needs_service', 'out_of_service'].includes(rec.conditionStatus)
        ? rec.conditionStatus
        : 'operational';

    let code = (rec.assetCode ?? '').trim().toUpperCase();
    if (!code) {
      let attempt = 0;
      do {
        code = `EQ-${crypto.randomInt(1000, 9999)}`;
        attempt += 1;
      } while ((seenCodes.has(code) || existingCodeCheck.get(code)) && attempt < 20);
    }
    if (seenCodes.has(code)) {
      res.status(400).json({
        error: `Duplicate asset code '${code}' in batch (Inspection #${rowNumber}). Please use unique asset codes or leave blank to auto-generate.`,
      });
      return;
    }
    seenCodes.add(code);

    const nextDue = (rec.nextDueAt ?? '').trim() || defaultNextDue;
    const notes = (rec.notes ?? '').trim() || 'Routine daily inspection logged.';

    preparedRows.push({
      rowNumber,
      code,
      equipmentName,
      category,
      locId,
      status,
      nextDue,
      notes,
    });
  }

  try {
    const insertStmt = db.prepare(
      `INSERT INTO equipment_maintenance (
        asset_code, equipment_name, category, location_id, condition_status,
        last_inspected_at, next_due_at, inspector_name, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const selectStmt = db.prepare(
      `SELECT e.*, l.name as location_name FROM equipment_maintenance e
       JOIN locations l ON l.id = e.location_id WHERE e.id = ?`
    );

    const createdItems = db.transaction(() => {
      const results: unknown[] = [];
      for (const row of preparedRows) {
        const inserted = insertStmt.run(
          row.code,
          row.equipmentName,
          row.category,
          row.locId,
          row.status,
          nowIso,
          row.nextDue,
          req.auth!.fullName,
          row.notes
        );
        results.push(selectStmt.get(Number(inserted.lastInsertRowid)));
      }
      return results;
    })();

    res.status(201).json({
      count: createdItems.length,
      items: createdItems,
      item: createdItems[0],
    });
  } catch (err) {
    res.status(409).json({
      error:
        err instanceof Error && err.message.includes('UNIQUE')
          ? 'One of the entered asset codes already exists. Please use a unique asset code or leave blank to auto-generate.'
          : err instanceof Error
            ? err.message
            : 'Unable to save equipment inspection records.',
    });
  }
});

app.patch('/api/maintenance/:id', requireAuth, requirePermission('maintenance.write'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { conditionStatus, notes } = req.body as { conditionStatus?: string; notes?: string };
  if (!conditionStatus || !['operational', 'needs_service', 'out_of_service'].includes(conditionStatus)) {
    res.status(400).json({ error: 'Invalid condition status.' });
    return;
  }
  db.prepare(
    `UPDATE equipment_maintenance
     SET condition_status = ?, last_inspected_at = ?, inspector_name = ?, notes = COALESCE(?, notes)
     WHERE id = ?`
  ).run(conditionStatus, new Date().toISOString(), req.auth!.fullName, notes?.trim() || null, id);
  res.json({ updated: true });
});

// ============================================================================
// 8. THREAT DETECTION ALERTS & 3-DAY AUTOMATED EMAIL NOTIFICATIONS
// ============================================================================
app.get('/api/alerts', requireAuth, requirePermission('alerts.read'), (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 'a.location_id');
  const alerts = db
    .prepare(
      `SELECT a.*, l.name as location_name
       FROM security_alerts a
       JOIN locations l ON l.id = a.location_id
       WHERE ${locClause.clause}
       ORDER BY a.created_at DESC
       LIMIT 50`
    )
    .all(...locClause.params);
  res.json({ alerts });
});

app.patch('/api/alerts/:id', requireAuth, requirePermission('alerts.resolve'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { status } = req.body as { status?: string };
  if (!status || !['open', 'acknowledged', 'resolved'].includes(status)) {
    res.status(400).json({ error: 'Invalid alert status.' });
    return;
  }
  const resolvedAt = status === 'resolved' ? new Date().toISOString() : null;
  db.prepare('UPDATE security_alerts SET status = ?, resolved_at = ? WHERE id = ?').run(
    status,
    resolvedAt,
    id
  );
  res.json({ updated: true, status });
});

let lastAutomatedSweepAt: string | null = null;

function executeExpirationSweep(clause: string, params: number[]) {
  const members = db
    .prepare(
      `SELECT m.id, m.member_code, m.full_name, m.email, m.status, m.subscription_end,
              m.serial_code, m.reminder_3day_sent, p.name as plan_name
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       WHERE m.status != 'suspended' AND ${clause}`
    )
    .all(...params) as Array<{
    id: number;
    member_code: string;
    full_name: string;
    email: string;
    status: string;
    subscription_end: string;
    serial_code: string;
    reminder_3day_sent: number;
    plan_name: string;
  }>;

  let emailsDispatched = 0;
  let markedOverdue = 0;
  const dispatchedList: Array<{ memberName: string; email: string; daysRemaining: number }> = [];

  for (const m of members) {
    const daysLeft = daysUntilDate(m.subscription_end);
    if (daysLeft < 0 && m.status !== 'overdue') {
      db.prepare("UPDATE members SET status = 'overdue' WHERE id = ?").run(m.id);
      markedOverdue++;
    } else if (daysLeft >= 0 && daysLeft <= 3) {
      if (m.status === 'active') {
        db.prepare("UPDATE members SET status = 'expiring_soon' WHERE id = ?").run(m.id);
      }
      if (!m.reminder_3day_sent) {
        const nowIso = new Date().toISOString();
        const subject = `Action Required: Your AuthShield Gym Membership Expires in ${daysLeft} Day${daysLeft === 1 ? '' : 's'}`;
        const bodyPreview = `Hello ${m.full_name}, your ${m.plan_name} subscription (${m.serial_code}) expires on ${m.subscription_end}. Renew before the deadline to prevent turnstile fingerprint, facial recognition, and QR access lockouts.`;

        db.prepare(
          `INSERT INTO notification_queue (
            member_id, recipient_email, notification_type, days_remaining,
            subject, body_preview, dispatch_status, scheduled_for, sent_at
          ) VALUES (?, ?, 'EXPIRATION_3DAY_REMINDER', ?, ?, ?, 'sent', ?, ?)`
        ).run(m.id, m.email, daysLeft, subject, bodyPreview, nowIso, nowIso);

        db.prepare('UPDATE members SET reminder_3day_sent = 1 WHERE id = ?').run(m.id);
        emailsDispatched++;
        dispatchedList.push({ memberName: m.full_name, email: m.email, daysRemaining: daysLeft });
      }
    }
  }

  lastAutomatedSweepAt = new Date().toISOString();
  return {
    scannedMembers: members.length,
    emailsDispatched,
    markedOverdue,
    dispatchedList,
    checkedAt: lastAutomatedSweepAt,
  };
}

app.get('/api/notifications', requireAuth, requirePermission('notifications.dispatch'), (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
  const notifications = db
    .prepare(
      `SELECT n.*, m.full_name as member_name, m.member_code, m.subscription_end, l.name as location_name
       FROM notification_queue n
       JOIN members m ON m.id = n.member_id
       JOIN locations l ON l.id = m.location_id
       WHERE ${locClause.clause}
       ORDER BY n.id DESC
       LIMIT 50`
    )
    .all(...locClause.params);
  res.json({
    notifications,
    scheduler: {
      enabled: true,
      leadDays: 3,
      intervalMinutes: 15,
      lastRunAt: lastAutomatedSweepAt,
    },
  });
});

app.post(
  '/api/notifications/run-expiration-check',
  requireAuth,
  requirePermission('notifications.dispatch'),
  (req: Request, res: Response) => {
    const locClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
    const summary = executeExpirationSweep(locClause.clause, locClause.params);
    res.json(summary);
  }
);

// ============================================================================
// 9. MULTI-LOCATION NGROK MONITORING & CROSS-PLATFORM ENCRYPTED SYNC
// ============================================================================
app.get('/api/locations', requireAuth, (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 'id');
  const locations = db
    .prepare(`SELECT * FROM locations WHERE ${locClause.clause} ORDER BY id ASC`)
    .all(...locClause.params);
  res.json({ locations });
});

function isValidNgrokUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.ngrok.app') ||
      host.endsWith('.ngrok-free.app') ||
      host.endsWith('.ngrok.io')
    );
  } catch {
    return false;
  }
}

app.post('/api/locations', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;
  const { code, name, city, address, ngrokUrl, activeGates } = req.body as {
    code?: string;
    name?: string;
    city?: string;
    address?: string;
    ngrokUrl?: string;
    activeGates?: number;
  };

  const cleanCode = (code ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 20);
  const cleanName = (name ?? '').trim().slice(0, 80);

  if (!cleanCode || !cleanName) {
    res.status(400).json({ error: 'Branch code and branch name are required.' });
    return;
  }
  const slug = cleanCode.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'branch';
  const resolvedNgrokUrl = (ngrokUrl ?? '').trim() || `https://${slug}.authshield.ngrok.app`;
  if (!isValidNgrokUrl(resolvedNgrokUrl)) {
    res.status(400).json({
      error: 'Tunnel URL must be an https:// endpoint ending in .ngrok.app, .ngrok-free.app, or .ngrok.io.',
    });
    return;
  }

  try {
    const inserted = db
      .prepare(
        `INSERT INTO locations (code, name, city, address, ngrok_url, tunnel_status, active_gates, latency_ms, last_heartbeat)
         VALUES (?, ?, ?, ?, ?, 'online', ?, 16, ?)`
      )
      .run(
        cleanCode,
        cleanName,
        (city ?? 'Lagos, Nigeria').trim().slice(0, 80) || 'Lagos, Nigeria',
        (address ?? 'Main Facility').trim().slice(0, 160) || 'Main Facility',
        resolvedNgrokUrl,
        Math.max(1, Math.min(64, Number(activeGates) || 4)),
        new Date().toISOString()
      );
    const newLocId = Number(inserted.lastInsertRowid);
    if (req.auth!.roleCode !== 'director_admin') {
      db.prepare('INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)').run(
        req.auth!.userId,
        newLocId
      );
    }
    const loc = db.prepare('SELECT * FROM locations WHERE id = ?').get(newLocId);
    res.status(201).json({ location: loc });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Location code already exists.' });
  }
});

app.patch(
  '/api/locations/:id/tunnel',
  requireAuth,
  requirePermission('locations.manage_tunnels'),
  (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const { tunnelStatus, ngrokUrl } = req.body as { tunnelStatus?: string; ngrokUrl?: string };
    if (ngrokUrl && !isValidNgrokUrl(ngrokUrl.trim())) {
      res.status(400).json({ error: 'Invalid ngrok.com HTTPS tunnel URL.' });
      return;
    }
    if (tunnelStatus && !['online', 'degraded', 'offline'].includes(tunnelStatus)) {
      res.status(400).json({ error: 'Invalid tunnel status.' });
      return;
    }
    db.prepare(
      `UPDATE locations
       SET tunnel_status = COALESCE(?, tunnel_status),
           ngrok_url = COALESCE(?, ngrok_url),
           latency_ms = CASE WHEN ? = 'online' THEN 15 ELSE latency_ms END,
           last_heartbeat = ?
       WHERE id = ?`
    ).run(
      tunnelStatus || null,
      ngrokUrl?.trim() || null,
      tunnelStatus || null,
      new Date().toISOString(),
      id
    );
    res.json({ updated: true });
  }
);

app.get('/api/sync/devices', requireAuth, (req: Request, res: Response) => {
  const locClause = getAuthorizedLocationClause(req.auth!, 's.location_id');
  const devices = db
    .prepare(
      `SELECT s.*, l.name as location_name
       FROM sync_devices s
       JOIN locations l ON l.id = s.location_id
       WHERE ${locClause.clause}
       ORDER BY s.id ASC`
    )
    .all(...locClause.params);
  res.json({ devices });
});

app.post('/api/sync/trigger', requireAuth, requirePermission('sync.manage'), (_req: Request, res: Response) => {
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE sync_devices SET sync_status = 'synced', last_synced_at = ? WHERE sync_status != 'offline'"
  ).run(now);
  res.json({ synced: true, syncedAt: now });
});

app.post('/api/sync/devices', requireAuth, requirePermission('sync.manage'), (req: Request, res: Response) => {
  const { deviceName, platform, locationId } = req.body as {
    deviceName?: string;
    platform?: string;
    locationId?: number;
  };

  const validPlatforms = new Set(['Windows 11', 'Windows 10', 'macOS', 'Android', 'iOS']);
  if (!deviceName?.trim() || !platform || !validPlatforms.has(platform) || !Number(locationId)) {
    res.status(400).json({ error: 'Device name, supported OS platform, and location are required.' });
    return;
  }

  const prefix = platform.replace(/\s+/g, '').slice(0, 5).toUpperCase();
  const fp = `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const version =
    platform === 'Android' || platform === 'iOS'
      ? 'AuthShield Mobile 4.2.1'
      : platform === 'macOS'
        ? 'AuthShield Studio 4.2.1'
        : 'AuthShield Desktop 4.2.1';

  const inserted = db
    .prepare(
      `INSERT INTO sync_devices (
        device_name, platform, location_id, app_version, encryption_cipher,
        sync_status, last_synced_at, device_fingerprint
      ) VALUES (?, ?, ?, ?, 'AES-256-GCM + TLS 1.3', 'synced', ?, ?)`
    )
    .run(deviceName.trim(), platform, Number(locationId), version, new Date().toISOString(), fp);

  const created = db
    .prepare(
      `SELECT s.*, l.name as location_name FROM sync_devices s
       JOIN locations l ON l.id = s.location_id WHERE s.id = ?`
    )
    .get(Number(inserted.lastInsertRowid));

  res.status(201).json({ device: created });
});

app.patch('/api/sync/devices/:id', requireAuth, requirePermission('sync.manage'), (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { syncStatus } = req.body as { syncStatus?: string };
  if (!syncStatus || !['synced', 'syncing', 'offline'].includes(syncStatus)) {
    res.status(400).json({ error: 'Invalid sync status.' });
    return;
  }
  db.prepare('UPDATE sync_devices SET sync_status = ?, last_synced_at = ? WHERE id = ?').run(
    syncStatus,
    new Date().toISOString(),
    id
  );
  res.json({ updated: true, syncStatus });
});

// ============================================================================
// 10. RBAC TIER 1: ADMINISTRATIVE OVERSIGHT ENDPOINTS (Director Admin Only)
// ============================================================================
app.get('/api/admin/rbac/overview', requireAuth, requirePermission('rbac.manage'), (_req: Request, res: Response) => {
  const roles = db.prepare('SELECT * FROM roles ORDER BY hierarchy_level DESC').all() as Array<{
    id: number;
    code: string;
    name: string;
    description: string;
    hierarchy_level: number;
  }>;
  const permissions = db.prepare('SELECT * FROM permissions ORDER BY scope_tier ASC, code ASC').all();
  const rolePerms = db.prepare('SELECT role_id, permission_id FROM role_permissions').all() as Array<{
    role_id: number;
    permission_id: number;
  }>;

  const users = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.status, u.role_id, u.member_id,
              u.biometric_token, u.serial_key, u.created_at,
              r.code as role_code, r.name as role_name, r.hierarchy_level
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY r.hierarchy_level DESC, u.id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const scopes = db
    .prepare(
      `SELECT uls.user_id, uls.location_id, l.name as location_name, l.code as location_code
       FROM user_location_scopes uls
       JOIN locations l ON l.id = uls.location_id`
    )
    .all() as Array<{ user_id: number; location_id: number; location_name: string; location_code: string }>;

  const usersWithScopes = users.map((u) => ({
    ...u,
    locationScopes: scopes.filter((s) => s.user_id === u.id),
  }));

  const auditLogs = db
    .prepare('SELECT * FROM rbac_audit_logs ORDER BY id DESC LIMIT 30')
    .all();

  const locations = db.prepare('SELECT id, code, name FROM locations ORDER BY id ASC').all();

  res.json({
    roles: roles.map((r) => ({
      ...r,
      permissionIds: rolePerms.filter((rp) => rp.role_id === r.id).map((rp) => rp.permission_id),
    })),
    permissions,
    users: usersWithScopes,
    auditLogs,
    locations,
  });
});

app.put(
  '/api/admin/roles/:roleId/permissions',
  requireAuth,
  requirePermission('rbac.manage'),
  (req: Request, res: Response) => {
    const roleId = Number(req.params.roleId);
    const { permissionIds } = req.body as { permissionIds?: number[] };
    if (!Array.isArray(permissionIds)) {
      res.status(400).json({ error: 'permissionIds must be an array of permission IDs.' });
      return;
    }

    const role = db.prepare('SELECT id, code, name FROM roles WHERE id = ?').get(roleId) as
      | { id: number; code: string; name: string }
      | undefined;
    if (!role) {
      res.status(404).json({ error: 'Role not found.' });
      return;
    }

    // Prevent removing rbac.manage from director_admin so the admin can never lock themselves out
    const rbacManagePerm = db
      .prepare("SELECT id FROM permissions WHERE code = 'rbac.manage'")
      .get() as { id: number };
    const finalIds = new Set(permissionIds.map(Number).filter(Boolean));
    if (role.code === 'director_admin') {
      finalIds.add(rbacManagePerm.id);
    }

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
      const ins = db.prepare('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
      for (const pid of finalIds) {
        ins.run(roleId, pid);
      }
      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (?, ?, ?, ?, 'rbac.manage', 'GRANTED', ?)`
      ).run(
        req.auth!.userId,
        req.auth!.email,
        req.auth!.roleCode,
        `PUT /api/admin/roles/${roleId}/permissions`,
        `Updated permission matrix for role '${role.name}' (${finalIds.size} permissions assigned).`
      );
    });
    tx();

    res.json({ updated: true, roleId, permissionIds: Array.from(finalIds) });
  }
);

app.post('/api/admin/users', requireAuth, requirePermission('rbac.manage'), (req: Request, res: Response) => {
  const { email, fullName, password, pin, roleId, locationIds } = req.body as {
    email?: string;
    fullName?: string;
    password?: string;
    pin?: string;
    roleId?: number;
    locationIds?: number[];
  };

  const cleanEmail = (email ?? '').trim().toLowerCase();
  const cleanName = (fullName ?? '').trim();
  const cleanPassword = (password ?? '').trim();
  const cleanPin = (pin ?? '556677').trim();
  const rId = Number(roleId);

  if (!cleanEmail.includes('@') || !cleanName || cleanPassword.length < 8 || !rId) {
    res.status(400).json({ error: 'Valid email, full name, password (8+ chars), and role are required.' });
    return;
  }
  if (!/^\d{6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'PIN must be exactly 6 numeric digits.' });
    return;
  }

  const bioToken = `BIO-USR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const serialKey = `KXS-USR-2026-${crypto.randomInt(100, 999)}`;
  const qrToken = `AUTHS-STAFF|USR-${crypto.randomInt(100, 999)}|${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  try {
    const inserted = db
      .prepare(
        `INSERT INTO users (
          email, full_name, role_id, member_id, password_hash, pin_hash,
          biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        cleanEmail,
        cleanName,
        rId,
        hashSecret(cleanPassword),
        hashSecret(cleanPin),
        bioToken,
        serialKey,
        qrToken,
        JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
      );

    const newUserId = Number(inserted.lastInsertRowid);
    if (Array.isArray(locationIds) && locationIds.length > 0) {
      const insScope = db.prepare(
        'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
      );
      for (const locId of locationIds) {
        insScope.run(newUserId, Number(locId));
      }
    }

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, 'POST /api/admin/users', 'rbac.manage', 'GRANTED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      `Provisioned new user '${cleanEmail}' with roleId=${rId}.`
    );

    res.status(201).json({ id: newUserId, email: cleanEmail });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'User already exists.' });
  }
});

app.patch(
  '/api/admin/users/:userId/scopes',
  requireAuth,
  requirePermission('rbac.manage'),
  (req: Request, res: Response) => {
    const targetUserId = Number(req.params.userId);
    const { roleId, locationIds } = req.body as { roleId?: number; locationIds?: number[] };

    const tx = db.transaction(() => {
      if (roleId) {
        db.prepare('UPDATE users SET role_id = ? WHERE id = ?').run(Number(roleId), targetUserId);
      }
      if (Array.isArray(locationIds)) {
        db.prepare('DELETE FROM user_location_scopes WHERE user_id = ?').run(targetUserId);
        const ins = db.prepare(
          'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
        );
        for (const lid of locationIds) {
          ins.run(targetUserId, Number(lid));
        }
      }
      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (?, ?, ?, ?, 'rbac.manage', 'GRANTED', ?)`
      ).run(
        req.auth!.userId,
        req.auth!.email,
        req.auth!.roleCode,
        `PATCH /api/admin/users/${targetUserId}/scopes`,
        `Updated RBAC role/location scopes for user #${targetUserId}.`
      );
    });
    tx();

    res.json({ updated: true });
  }
);

// ============================================================================
// 11. RBAC TIER 2: MANAGER-LEVEL MULTI-LOCATION REPORTING ENDPOINTS
// ============================================================================
app.get(
  '/api/reports/multi-location',
  requireAuth,
  requirePermission('reports.multi_location'),
  (req: Request, res: Response) => {
    const locClause = getAuthorizedLocationClause(req.auth!, 'l.id');
    const siteReports = db
      .prepare(
        `SELECT l.id, l.code, l.name, l.city, l.ngrok_url, l.tunnel_status, l.latency_ms,
                (SELECT COUNT(*) FROM members m WHERE m.location_id = l.id AND m.status = 'active') as activeMembers,
                (SELECT COUNT(*) FROM members m WHERE m.location_id = l.id AND m.status = 'overdue') as overdueMembers,
                (SELECT COUNT(*) FROM members m WHERE m.location_id = l.id AND m.status = 'expiring_soon') as expiringSoon,
                (SELECT COUNT(*) FROM access_logs a WHERE a.location_id = l.id AND a.decision = 'GRANTED') as grantedEntries,
                (SELECT COUNT(*) FROM access_logs a WHERE a.location_id = l.id AND a.decision = 'DENIED') as deniedEntries,
                (SELECT COUNT(*) FROM security_alerts s WHERE s.location_id = l.id AND s.status != 'resolved') as openAlerts,
                (SELECT COUNT(*) FROM equipment_maintenance e WHERE e.location_id = l.id AND e.condition_status != 'operational') as maintenanceFlagged
         FROM locations l
         WHERE ${locClause.clause}
         ORDER BY l.id ASC`
      )
      .all(...locClause.params);

    res.json({
      scopeMode: req.auth!.scopedLocationIds === 'ALL' ? 'GLOBAL_DIRECTOR' : 'SCOPED_MANAGER',
      authorizedLocationCount: siteReports.length,
      generatedAt: new Date().toISOString(),
      sites: siteReports,
    });
  }
);

app.get(
  '/api/reports/attendance-summary',
  requireAuth,
  requirePermission('reports.multi_location'),
  (req: Request, res: Response) => {
    const locClause = getAuthorizedLocationClause(req.auth!, 'location_id');
    const byMethod = db
      .prepare(
        `SELECT auth_method as method,
                COUNT(*) as total,
                SUM(CASE WHEN decision = 'GRANTED' THEN 1 ELSE 0 END) as granted,
                SUM(CASE WHEN decision = 'DENIED' THEN 1 ELSE 0 END) as denied,
                ROUND(AVG(latency_ms), 2) as avgLatencyMs
         FROM access_logs
         WHERE ${locClause.clause}
         GROUP BY auth_method
         ORDER BY total DESC`
      )
      .all(...locClause.params);

    res.json({
      scopeMode: req.auth!.scopedLocationIds === 'ALL' ? 'GLOBAL_DIRECTOR' : 'SCOPED_MANAGER',
      byMethod,
      generatedAt: new Date().toISOString(),
    });
  }
);

app.get(
  '/api/reports/expirations',
  requireAuth,
  requirePermission('reports.multi_location'),
  (req: Request, res: Response) => {
    const locClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
    const rows = db
      .prepare(
        `SELECT m.id, m.member_code, m.full_name, m.email, m.status, m.subscription_end,
                m.reminder_3day_sent, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents,
                l.name as location_name
         FROM members m
         JOIN subscription_plans p ON p.id = m.plan_id
         JOIN locations l ON l.id = m.location_id
         WHERE m.status IN ('expiring_soon', 'overdue') AND ${locClause.clause}
         ORDER BY m.subscription_end ASC`
      )
      .all(...locClause.params) as Array<{
      id: number;
      member_code: string;
      full_name: string;
      email: string;
      status: string;
      subscription_end: string;
      reminder_3day_sent: number;
      plan_name: string;
      monthly_price_ngn: number;
      monthly_price_cents: number;
      location_name: string;
    }>;

    const revenueAtRiskNgn = rows.reduce((sum, r) => sum + Number(r.monthly_price_ngn || 0), 0);
    const revenueAtRiskCents = rows.reduce((sum, r) => sum + Number(r.monthly_price_cents || 0), 0);
    res.json({
      scopeMode: req.auth!.scopedLocationIds === 'ALL' ? 'GLOBAL_DIRECTOR' : 'SCOPED_MANAGER',
      atRiskCount: rows.length,
      revenueAtRiskNgn,
      revenueAtRiskCents,
      members: rows.map((r) => ({ ...r, daysRemaining: daysUntilDate(r.subscription_end) })),
      generatedAt: new Date().toISOString(),
    });
  }
);

function sanitizeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

app.get(
  '/api/reports/export/attendance.csv',
  requireAuth,
  requirePermission('reports.multi_location'),
  (req: Request, res: Response) => {
    const locClause = getAuthorizedLocationClause(req.auth!, 'a.location_id');
    const rows = db
      .prepare(
        `SELECT a.id, a.created_at, l.code as location_code, l.name as location_name,
                a.gate_label, a.member_name_masked, a.auth_method, a.decision,
                a.deny_reason, a.latency_ms, a.entry_hash
         FROM access_logs a
         JOIN locations l ON l.id = a.location_id
         WHERE ${locClause.clause}
         ORDER BY a.id DESC`
      )
      .all(...locClause.params) as Array<Record<string, unknown>>;

    const headers = [
      'LogID',
      'TimestampUTC',
      'LocationCode',
      'LocationName',
      'Gate',
      'SubjectMasked',
      'AuthMethod',
      'Decision',
      'DenyReason',
      'LatencyMs',
      'SHA256ChainHash',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.created_at,
          r.location_code,
          r.location_name,
          r.gate_label,
          r.member_name_masked,
          r.auth_method,
          r.decision,
          r.deny_reason ?? '',
          r.latency_ms,
          r.entry_hash,
        ]
          .map(sanitizeCsvCell)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="authshield-attendance-report.csv"');
    res.send(lines.join('\n'));
  }
);

app.get(
  '/api/reports/export/encrypted-audit.json',
  requireAuth,
  requirePermission('logs.verify_chain'),
  (req: Request, res: Response) => {
    const locClause = getAuthorizedLocationClause(req.auth!, 'a.location_id');
    const entries = db
      .prepare(
        `SELECT a.id, a.location_id, l.code as location_code, a.gate_label, a.auth_method,
                a.decision, a.latency_ms, a.ciphertext, a.iv, a.auth_tag, a.prev_hash, a.entry_hash, a.created_at
         FROM access_logs a
         JOIN locations l ON l.id = a.location_id
         WHERE ${locClause.clause}
         ORDER BY a.id ASC`
      )
      .all(...locClause.params);

    res.json({
      suite: 'KaylixSoft AuthShield',
      exportedAt: new Date().toISOString(),
      exportedBy: req.auth!.email,
      cipherSuite: 'AES-256-GCM + SHA-256 Chained Integrity',
      recordCount: entries.length,
      entries,
    });
  }
);

// ============================================================================
// 12. RBAC TIER 3: RESTRICTED STANDARD MEMBER SELF-SERVICE ENDPOINTS
// ============================================================================
app.get('/api/member/me', requireAuth, requirePermission('member.self_read'), (req: Request, res: Response) => {
  if (!req.auth!.memberId) {
    res.status(404).json({ error: 'No gym member profile linked to this account.' });
    return;
  }

  const profile = db
    .prepare(
      `SELECT m.id, m.member_code, m.full_name, m.email, m.phone,
              m.country, m.state_region, m.local_province, m.status,
              m.subscription_start, m.subscription_end, m.serial_code,
              m.fingerprint_template_id, m.face_vector_id, m.qr_secret_token,
              p.name as plan_name, p.access_zones, p.monthly_price_ngn, p.monthly_price_cents,
              l.id as location_id, l.name as home_location, l.address as location_address
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       JOIN locations l ON l.id = m.location_id
       WHERE m.id = ?`
    )
    .get(req.auth!.memberId) as Record<string, unknown> | undefined;

  if (!profile) {
    res.status(404).json({ error: 'Member record not found.' });
    return;
  }

  const daysRemaining = daysUntilDate(String(profile.subscription_end));
  const attendance = db
    .prepare(
      `SELECT a.id, a.gate_label, a.auth_method, a.decision, a.deny_reason, a.created_at, l.name as location_name
       FROM access_logs a
       JOIN locations l ON l.id = a.location_id
       WHERE a.member_id = ?
       ORDER BY a.created_at DESC
       LIMIT 20`
    )
    .all(req.auth!.memberId);

  res.json({
    member: { ...profile, daysRemaining },
    attendance,
  });
});

app.get('/api/member/me/qr-pass', requireAuth, requirePermission('member.self_qr'), (req: Request, res: Response) => {
  if (!req.auth!.memberId) {
    res.status(404).json({ error: 'No member profile linked.' });
    return;
  }
  const row = db
    .prepare(
      'SELECT member_code, serial_code, qr_secret_token, status, subscription_end FROM members WHERE id = ?'
    )
    .get(req.auth!.memberId);
  if (!row) {
    res.status(404).json({ error: 'Member record not found.' });
    return;
  }
  res.json({ qrPass: row });
});

app.get(
  '/api/member/me/attendance',
  requireAuth,
  requirePermission('member.self_attendance'),
  (req: Request, res: Response) => {
    if (!req.auth!.memberId) {
      res.status(404).json({ error: 'No member profile linked.' });
      return;
    }
    const entries = db
      .prepare(
        `SELECT a.id, a.gate_label, a.auth_method, a.decision, a.deny_reason, a.created_at, l.name as location_name
         FROM access_logs a
         JOIN locations l ON l.id = a.location_id
         WHERE a.member_id = ?
         ORDER BY a.created_at DESC
         LIMIT 50`
      )
      .all(req.auth!.memberId);
    res.json({ memberId: req.auth!.memberId, attendance: entries });
  }
);

app.get(
  '/api/member/me/subscription',
  requireAuth,
  requirePermission('member.self_read'),
  (req: Request, res: Response) => {
    if (!req.auth!.memberId) {
      res.status(404).json({ error: 'No member profile linked.' });
      return;
    }
    const row = db
      .prepare(
        `SELECT m.member_code, m.status, m.subscription_start, m.subscription_end,
                p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents, p.access_zones, p.guest_passes
         FROM members m JOIN subscription_plans p ON p.id = m.plan_id
         WHERE m.id = ?`
      )
      .get(req.auth!.memberId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Member record not found.' });
      return;
    }
    res.json({
      subscription: { ...row, daysRemaining: daysUntilDate(String(row.subscription_end)) },
    });
  }
);

// ============================================================================
// 12B. STAFF MANAGEMENT & FACILITY CONFIGURATION (Director + Scoped Manager)
// ============================================================================
function requireDirectorOrManager(req: Request, res: Response): boolean {
  if (
    req.auth!.roleCode !== 'director_admin' &&
    req.auth!.roleCode !== 'location_manager'
  ) {
    res.status(403).json({
      error: 'Forbidden: Staff and configuration management requires Director Admin or Location Manager role.',
    });
    return false;
  }
  return true;
}

const MANAGER_GRANTABLE_PERMISSIONS = new Set([
  'members.read',
  'members.write',
  'logs.read_metadata',
  'maintenance.read',
  'maintenance.write',
  'alerts.read',
  'notifications.dispatch',
]);

app.get('/api/staff', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const isDirector = req.auth!.roleCode === 'director_admin';
  const locClause = getAuthorizedLocationClause(req.auth!, 'id');
  const authorizedLocations = db
    .prepare(`SELECT id, code, name, city, address, active_gates, tunnel_status FROM locations WHERE ${locClause.clause} ORDER BY id ASC`)
    .all(...locClause.params) as Array<{
    id: number;
    code: string;
    name: string;
    city: string;
    address: string;
    active_gates: number;
    tunnel_status: string;
  }>;

  const allRolesRaw = db
    .prepare("SELECT id, code, name, description, hierarchy_level, is_system FROM roles WHERE code != 'standard_member' ORDER BY hierarchy_level DESC, id ASC")
    .all() as Array<{
    id: number;
    code: string;
    name: string;
    description: string;
    hierarchy_level: number;
    is_system: number;
  }>;

  const rolePermStmt = db.prepare(
    `SELECT p.code
     FROM role_permissions rp
     JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role_id = ?
     ORDER BY p.code ASC`
  );

  const allRoles = allRolesRaw.map((r) => ({
    ...r,
    permissions: (rolePermStmt.all(r.id) as Array<{ code: string }>).map((p) => p.code),
  }));

  const assignableRoles = isDirector
    ? allRoles
    : allRoles.filter((r) => r.hierarchy_level < 50 && r.code !== 'standard_member');

  const allPermissions = db
    .prepare(
      "SELECT id, code, resource, action, scope_tier, description FROM permissions WHERE scope_tier != 'member' ORDER BY scope_tier ASC, code ASC"
    )
    .all() as Array<{
    id: number;
    code: string;
    resource: string;
    action: string;
    scope_tier: string;
    description: string;
  }>;

  const creatablePermissions = isDirector
    ? allPermissions
    : allPermissions.filter((p) => MANAGER_GRANTABLE_PERMISSIONS.has(p.code));

  const rawUsers = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.status, u.role_id, u.biometric_token, u.serial_key, u.created_at,
              r.code as role_code, r.name as role_name, r.hierarchy_level
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE r.code != 'standard_member'
       ORDER BY r.hierarchy_level DESC, u.id ASC`
    )
    .all() as Array<{
    id: number;
    email: string;
    full_name: string;
    status: string;
    role_id: number;
    biometric_token: string;
    serial_key: string;
    created_at: string;
    role_code: string;
    role_name: string;
    hierarchy_level: number;
  }>;

  const scopeStmt = db.prepare(
    `SELECT uls.location_id, l.name as location_name, l.code as location_code
     FROM user_location_scopes uls
     JOIN locations l ON l.id = uls.location_id
     WHERE uls.user_id = ?`
  );

  const authorizedLocIds = new Set(authorizedLocations.map((l) => l.id));
  const staff = rawUsers
    .map((u) => {
      const scopes = scopeStmt.all(u.id) as Array<{
        location_id: number;
        location_name: string;
        location_code: string;
      }>;
      return {
        ...u,
        locationScopes: scopes,
        canEdit:
          isDirector ||
          (u.hierarchy_level < 50 &&
            scopes.some((s) => authorizedLocIds.has(s.location_id))),
      };
    })
    .filter((u) => {
      if (isDirector) return true;
      if (u.id === req.auth!.userId) return true;
      if (u.role_code === 'director_admin') return false;
      return u.locationScopes.some((s) => authorizedLocIds.has(s.location_id));
    });

  res.json({
    isDirector,
    currentUserId: req.auth!.userId,
    staff,
    assignableRoles,
    creatablePermissions,
    locations: authorizedLocations,
  });
});

app.post('/api/staff/roles', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const isDirector = req.auth!.roleCode === 'director_admin';
  const { name, code, description, permissionCodes, hierarchyLevel } = req.body as {
    name?: string;
    code?: string;
    description?: string;
    permissionCodes?: string[];
    hierarchyLevel?: number;
  };

  const cleanName = (name ?? '').trim().slice(0, 60);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Role name must be at least 2 characters.' });
    return;
  }

  const derivedCode = (code ?? cleanName)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);

  if (!/^[a-z][a-z0-9_]{2,40}$/.test(derivedCode)) {
    res.status(400).json({
      error: 'Role code must start with a letter and contain 3-40 lowercase letters, numbers, or underscores.',
    });
    return;
  }
  if (derivedCode === 'standard_member' || derivedCode === 'director_admin') {
    res.status(400).json({ error: 'That role code is reserved by the system.' });
    return;
  }

  const requestedPerms = Array.isArray(permissionCodes)
    ? Array.from(new Set(permissionCodes.map((p) => String(p).trim()).filter(Boolean)))
    : [];

  if (requestedPerms.length === 0) {
    res.status(400).json({ error: 'Select at least one permission for the new staff role.' });
    return;
  }

  if (!isDirector) {
    const disallowed = requestedPerms.filter((p) => !MANAGER_GRANTABLE_PERMISSIONS.has(p));
    if (disallowed.length > 0) {
      res.status(403).json({
        error: `Forbidden: Location Managers cannot grant elevated permission(s): ${disallowed.join(', ')}.`,
      });
      return;
    }
  }

  const validPermRows = db
    .prepare(
      `SELECT id, code FROM permissions WHERE scope_tier != 'member' AND code IN (${requestedPerms
        .map(() => '?')
        .join(',')})`
    )
    .all(...requestedPerms) as Array<{ id: number; code: string }>;

  if (validPermRows.length !== requestedPerms.length) {
    res.status(400).json({ error: 'One or more selected permissions are invalid.' });
    return;
  }

  const cleanDesc =
    (description ?? '').trim().slice(0, 240) ||
    `Custom staff role created by ${req.auth!.roleName}.`;
  const effectiveLevel = isDirector
    ? Math.max(20, Math.min(60, Math.round(Number(hierarchyLevel ?? 30) || 30)))
    : 30;

  try {
    const createdRole = db.transaction(() => {
      const ins = db
        .prepare(
          `INSERT INTO roles (code, name, description, hierarchy_level, is_system)
           VALUES (?, ?, ?, ?, 0)`
        )
        .run(derivedCode, cleanName, cleanDesc, effectiveLevel);

      const newRoleId = Number(ins.lastInsertRowid);
      const insPerm = db.prepare(
        'INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)'
      );
      for (const perm of validPermRows) {
        insPerm.run(newRoleId, perm.id);
      }

      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (?, ?, ?, 'POST /api/staff/roles', 'staff.roles.create', 'GRANTED', ?)`
      ).run(
        req.auth!.userId,
        req.auth!.email,
        req.auth!.roleCode,
        `Created custom staff role '${cleanName}' (${derivedCode}, level=${effectiveLevel}) with ${validPermRows.length} permission(s).`
      );

      return {
        id: newRoleId,
        code: derivedCode,
        name: cleanName,
        description: cleanDesc,
        hierarchy_level: effectiveLevel,
        is_system: 0,
        permissions: validPermRows.map((p) => p.code).sort(),
      };
    })();

    res.status(201).json({ role: createdRole });
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'A role with this code already exists.',
    });
  }
});

app.post('/api/staff', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const { email, fullName, password, pin, roleId, roleCode, locationIds } = req.body as {
    email?: string;
    fullName?: string;
    password?: string;
    pin?: string;
    roleId?: number;
    roleCode?: string;
    locationIds?: number[];
  };

  const cleanEmail = (email ?? '').trim().toLowerCase();
  const cleanName = (fullName ?? '').trim();
  const cleanPassword = (password ?? '').trim();
  const cleanPin = (pin ?? '556677').trim();
  const cleanRoleCode = (roleCode ?? '').trim();
  const rId = Number(roleId);

  if (!cleanEmail.includes('@') || !cleanName || cleanPassword.length < 8 || (!cleanRoleCode && !rId)) {
    res.status(400).json({ error: 'Valid email, full name, password (8+ chars), and role are required.' });
    return;
  }
  if (!/^\d{6}$/.test(cleanPin)) {
    res.status(400).json({ error: 'PIN must be exactly 6 numeric digits.' });
    return;
  }

  const targetRole = (
    cleanRoleCode
      ? db.prepare('SELECT id, code, name, hierarchy_level FROM roles WHERE code = ?').get(cleanRoleCode)
      : db.prepare('SELECT id, code, name, hierarchy_level FROM roles WHERE id = ?').get(rId)
  ) as { id: number; code: string; name: string; hierarchy_level: number } | undefined;

  if (!targetRole || targetRole.code === 'standard_member') {
    res.status(400).json({ error: 'Invalid staff or admin role selected.' });
    return;
  }

  const isDirector = req.auth!.roleCode === 'director_admin';
  if (!isDirector && targetRole.hierarchy_level >= 50) {
    res.status(403).json({
      error: 'Forbidden: Location Managers can only provision Front Desk or custom staff roles below Manager level.',
    });
    return;
  }

  const requestedLocIds = Array.isArray(locationIds)
    ? Array.from(
        new Set(locationIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
      )
    : [];

  if (targetRole.code !== 'director_admin' && requestedLocIds.length === 0) {
    res.status(400).json({
      error: `At least one gym branch must be assigned for the '${targetRole.code}' role.`,
    });
    return;
  }

  if (!isDirector) {
    const allowed = Array.isArray(req.auth!.scopedLocationIds) ? req.auth!.scopedLocationIds : [];
    if (requestedLocIds.some((id) => !allowed.includes(id))) {
      res.status(403).json({
        error: 'Forbidden: Staff must be assigned strictly to your authorized gym locations.',
      });
      return;
    }
  }

  const bioToken = `BIO-STF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const serialKey = `KXS-STF-2026-${crypto.randomInt(100, 999)}`;
  const qrToken = `AUTHS-STAFF|STF-${crypto.randomInt(100, 999)}|${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  try {
    const inserted = db
      .prepare(
        `INSERT INTO users (
          email, full_name, role_id, member_id, password_hash, pin_hash,
          biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        cleanEmail,
        cleanName,
        targetRole.id,
        hashSecret(cleanPassword),
        hashSecret(cleanPin),
        bioToken,
        serialKey,
        qrToken,
        JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
      );

    const newUserId = Number(inserted.lastInsertRowid);
    if (targetRole.code !== 'director_admin' && requestedLocIds.length > 0) {
      const insScope = db.prepare(
        'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
      );
      for (const lid of requestedLocIds) {
        insScope.run(newUserId, lid);
      }
    }

    const grantedPerms = (
      db
        .prepare(
          `SELECT p.code FROM role_permissions rp
           JOIN permissions p ON p.id = rp.permission_id
           WHERE rp.role_id = ?`
        )
        .all(targetRole.id) as Array<{ code: string }>
    ).map((p) => p.code);

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, 'POST /api/staff', 'staff.manage', 'GRANTED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      `Provisioned ${targetRole.name} (${targetRole.code}) '${cleanEmail}'.`
    );

    res.status(201).json({
      id: newUserId,
      email: cleanEmail,
      roleCode: targetRole.code,
      roleName: targetRole.name,
      permissions: grantedPerms,
      locationIds: targetRole.code === 'director_admin' ? 'ALL' : requestedLocIds,
    });
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'An account with this email already exists.',
    });
  }
});

app.patch('/api/staff/:id', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const targetId = Number(req.params.id);
  const { fullName, status, pin, roleId, roleCode, locationIds } = req.body as {
    fullName?: string;
    status?: string;
    pin?: string;
    roleId?: number;
    roleCode?: string;
    locationIds?: number[];
  };

  const target = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.status, u.role_id, r.code as role_code, r.name as role_name, r.hierarchy_level
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`
    )
    .get(targetId) as
    | {
        id: number;
        email: string;
        full_name: string;
        status: string;
        role_id: number;
        role_code: string;
        role_name: string;
        hierarchy_level: number;
      }
    | undefined;

  if (!target || target.role_code === 'standard_member') {
    res.status(404).json({ error: 'Staff or admin account not found.' });
    return;
  }

  const isDirector = req.auth!.roleCode === 'director_admin';
  const wantsRoleChange =
    (roleCode !== undefined && roleCode.trim() !== '' && roleCode.trim() !== target.role_code) ||
    (roleId !== undefined && Number(roleId) > 0 && Number(roleId) !== target.role_id);

  if (!isDirector) {
    if (target.hierarchy_level >= 50) {
      res.status(403).json({
        error: 'Forbidden: Location Managers may only edit subordinate staff accounts.',
      });
      return;
    }
    const existingScopes = (
      db
        .prepare('SELECT location_id FROM user_location_scopes WHERE user_id = ?')
        .all(targetId) as Array<{ location_id: number }>
    ).map((r) => r.location_id);
    const allowed = Array.isArray(req.auth!.scopedLocationIds) ? req.auth!.scopedLocationIds : [];
    if (!existingScopes.some((lid) => allowed.includes(lid))) {
      res.status(403).json({ error: 'Forbidden: Staff member is outside your assigned locations.' });
      return;
    }
    if (Array.isArray(locationIds)) {
      const cleanIds = locationIds.map(Number);
      if (cleanIds.length === 0 || cleanIds.some((lid) => !allowed.includes(lid))) {
        res.status(403).json({ error: 'Forbidden: Assigned locations must remain inside your scope.' });
        return;
      }
    }
  }

  let nextRole: { id: number; code: string; name: string } = {
    id: target.role_id,
    code: target.role_code,
    name: target.role_name,
  };

  if (wantsRoleChange) {
    if (targetId === req.auth!.userId) {
      res.status(400).json({ error: 'Cannot change your own active role.' });
      return;
    }
    const resolved = (
      roleCode
        ? db.prepare('SELECT id, code, name, hierarchy_level FROM roles WHERE code = ?').get(roleCode.trim())
        : db.prepare('SELECT id, code, name, hierarchy_level FROM roles WHERE id = ?').get(Number(roleId))
    ) as { id: number; code: string; name: string; hierarchy_level: number } | undefined;
    if (!resolved || resolved.code === 'standard_member') {
      res.status(400).json({ error: 'Invalid staff or admin role selected.' });
      return;
    }
    if (!isDirector && resolved.hierarchy_level >= 50) {
      res.status(403).json({
        error: 'Forbidden: Location Managers cannot assign Manager or Director roles.',
      });
      return;
    }
    nextRole = resolved;
  }

  if (status && status !== 'active' && status !== 'suspended') {
    res.status(400).json({ error: 'Status must be active or suspended.' });
    return;
  }
  if (targetId === req.auth!.userId && status === 'suspended') {
    res.status(400).json({ error: 'Cannot suspend your own active account.' });
    return;
  }
  if (pin !== undefined && pin !== '' && !/^\d{6}$/.test(pin.trim())) {
    res.status(400).json({ error: 'PIN must be exactly 6 numeric digits.' });
    return;
  }

  const cleanLocIds = Array.isArray(locationIds)
    ? Array.from(
        new Set(locationIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))
      )
    : undefined;

  if (nextRole.code !== 'director_admin' && cleanLocIds !== undefined && cleanLocIds.length === 0) {
    res.status(400).json({
      error: `At least one gym branch must be assigned for the '${nextRole.code}' role.`,
    });
    return;
  }

  const nextName = (fullName ?? target.full_name).trim() || target.full_name;
  const nextStatus = status ?? target.status;

  const tx = db.transaction(() => {
    if (pin && /^\d{6}$/.test(pin.trim())) {
      db.prepare('UPDATE users SET full_name = ?, status = ?, role_id = ?, pin_hash = ? WHERE id = ?').run(
        nextName,
        nextStatus,
        nextRole.id,
        hashSecret(pin.trim()),
        targetId
      );
    } else {
      db.prepare('UPDATE users SET full_name = ?, status = ?, role_id = ? WHERE id = ?').run(
        nextName,
        nextStatus,
        nextRole.id,
        targetId
      );
    }

    if (nextRole.code === 'director_admin') {
      db.prepare('DELETE FROM user_location_scopes WHERE user_id = ?').run(targetId);
    } else if (cleanLocIds !== undefined) {
      db.prepare('DELETE FROM user_location_scopes WHERE user_id = ?').run(targetId);
      const ins = db.prepare(
        'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
      );
      for (const lid of cleanLocIds) {
        ins.run(targetId, lid);
      }
    }

    if (wantsRoleChange) {
      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (?, ?, ?, ?, 'rbac.manage', 'GRANTED', ?)`
      ).run(
        req.auth!.userId,
        req.auth!.email,
        req.auth!.roleCode,
        `PATCH /api/staff/${targetId}`,
        `Reassigned role for '${target.email}' from ${target.role_code} to ${nextRole.code}.`
      );
    }
  });
  tx();

  res.json({ updated: true, id: targetId, roleCode: nextRole.code });
});

app.get('/api/config', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const rows = db
    .prepare('SELECT key, value, updated_at FROM system_settings')
    .all() as Array<{ key: string; value: string; updated_at: string }>;
  const settings: Record<string, string> = {};
  for (const r of rows) {
    settings[r.key] = r.value;
  }

  const plans = db
    .prepare('SELECT * FROM subscription_plans ORDER BY monthly_price_ngn ASC')
    .all();

  const locClause = getAuthorizedLocationClause(req.auth!, 'id');
  const locations = db
    .prepare(`SELECT id, code, name, city, address, active_gates, ngrok_url, tunnel_status FROM locations WHERE ${locClause.clause} ORDER BY id ASC`)
    .all(...locClause.params);

  res.json({
    isDirector: req.auth!.roleCode === 'director_admin',
    settings,
    plans,
    locations,
  });
});

app.patch('/api/config', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const isDirector = req.auth!.roleCode === 'director_admin';
  const directorOnlyKeys = new Set([
    'bank_name',
    'bank_account_name',
    'bank_account_number',
    'bank_sort_code',
    'pos_terminal_id',
    'default_currency',
    'ngn_usd_rate',
    'expiration_reminder_days',
    'strict_overdue_lockout',
  ]);
  const allowedKeys = new Set([
    'organization_name',
    'facility_type',
    'gym_center_address',
    'gym_center_phone',
    'support_email',
    'support_phone',
    ...directorOnlyKeys,
  ]);
  const nonEmptyRequired = new Set(['organization_name', 'facility_type']);

  const updates = (req.body ?? {}) as Record<string, unknown>;
  if (!isDirector) {
    const attemptedDirectorKey = Object.keys(updates).find((k) => directorOnlyKeys.has(k));
    if (attemptedDirectorKey) {
      // Allow Location Managers to save gym contact details; ignore unchanged director-only bank keys safely
      const currentRows = db
        .prepare('SELECT key, value FROM system_settings')
        .all() as Array<{ key: string; value: string }>;
      const currentMap = new Map(currentRows.map((r) => [r.key, r.value]));
      const changedDirectorKey = Object.keys(updates).find(
        (k) => directorOnlyKeys.has(k) && String(updates[k] ?? '').trim() !== (currentMap.get(k) ?? '')
      );
      if (changedDirectorKey) {
        res.status(403).json({
          error: 'Forbidden: Updating settlement bank details or billing rates requires Director Admin.',
        });
        return;
      }
    }
  }

  const upsert = db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );

  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(updates)) {
      if (!allowedKeys.has(k)) continue;
      if (!isDirector && directorOnlyKeys.has(k)) continue;
      const val = String(v ?? '').trim().slice(0, 200);
      if (nonEmptyRequired.has(k) && !val) continue;
      if (k === 'default_currency') {
        if (val !== 'NGN' && val !== 'USD') continue;
        upsert.run(k, val);
        continue;
      }
      if (k === 'expiration_reminder_days') {
        const days = Math.max(1, Math.min(30, Number(val) || 3));
        upsert.run(k, String(days));
        continue;
      }
      if (k === 'ngn_usd_rate') {
        const rate = Math.max(100, Math.min(100000, Number(val) || 1420));
        upsert.run(k, String(rate));
        continue;
      }
      upsert.run(k, val);
    }
  });
  tx();

  const savedRows = db
    .prepare('SELECT key, value FROM system_settings')
    .all() as Array<{ key: string; value: string }>;
  const settings: Record<string, string> = {};
  for (const r of savedRows) settings[r.key] = r.value;

  res.json({ saved: true, settings });
});

// Readable billing & gym center details for staff during member registration & accounts reconciliation
function readGymAndBankDetails() {
  const rows = db
    .prepare(
      `SELECT key, value FROM system_settings WHERE key IN (
        'organization_name', 'facility_type', 'gym_center_address', 'gym_center_phone',
        'support_email', 'support_phone', 'bank_name', 'bank_account_name',
        'bank_account_number', 'bank_sort_code', 'pos_terminal_id', 'default_currency'
      )`
    )
    .all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;
  return {
    organizationName: map.organization_name ?? 'AuthShield Fitness by KaylixSoft',
    facilityType: map.facility_type ?? 'Health and Fitness Club',
    gymCenterAddress: map.gym_center_address ?? '24 Admiralty Way, Lekki Phase 1, Lagos, Nigeria',
    gymCenterPhone: map.gym_center_phone ?? map.support_phone ?? '+234 803 529 5490',
    supportEmail: map.support_email ?? 'support@kaylixsoft.com',
    bankName: map.bank_name ?? 'Guaranty Trust Bank (GTBank)',
    bankAccountName: map.bank_account_name ?? 'KaylixSoft AuthShield Fitness Ltd',
    bankAccountNumber: map.bank_account_number ?? '0128495731',
    bankSortCode: map.bank_sort_code ?? '058-152052',
    posTerminalId: map.pos_terminal_id ?? 'POS-KXS-LAG-01',
    defaultCurrency: map.default_currency === 'USD' ? 'USD' : 'NGN',
  };
}

app.get('/api/billing/bank-details', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({ error: 'Forbidden: Billing desk details are restricted to staff.' });
    return;
  }
  res.json({ details: readGymAndBankDetails() });
});

app.patch('/api/plans/:id', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    res.status(403).json({ error: 'Forbidden: Updating subscription plan rates requires Director Admin.' });
    return;
  }

  const planId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM subscription_plans WHERE id = ?')
    .get(planId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }

  const { name, targetAudience, monthlyPriceNgn, monthlyPriceUsd, durationDays, guestPasses, accessZones } =
    req.body as {
      name?: string;
      targetAudience?: string;
      monthlyPriceNgn?: number;
      monthlyPriceUsd?: number;
      durationDays?: number;
      guestPasses?: number;
      accessZones?: string;
    };

  const nextName = (name ?? String(existing.name)).trim().slice(0, 60);
  const nextAudience = (targetAudience ?? String(existing.target_audience)).trim().slice(0, 140);
  const nextNgn = Math.max(1000, Math.round(Number(monthlyPriceNgn ?? existing.monthly_price_ngn)));
  const nextCents =
    monthlyPriceUsd !== undefined
      ? Math.max(100, Math.round(Number(monthlyPriceUsd) * 100))
      : Number(existing.monthly_price_cents);
  const nextDuration = Math.max(1, Math.min(365, Math.round(Number(durationDays ?? existing.duration_days))));
  const nextGuests = Math.max(0, Math.min(50, Math.round(Number(guestPasses ?? existing.guest_passes))));
  const nextZones = (accessZones ?? String(existing.access_zones)).trim().slice(0, 200);

  db.prepare(
    `UPDATE subscription_plans
     SET name = ?, target_audience = ?, monthly_price_ngn = ?, monthly_price_cents = ?,
         duration_days = ?, guest_passes = ?, access_zones = ?
     WHERE id = ?`
  ).run(nextName, nextAudience, nextNgn, nextCents, nextDuration, nextGuests, nextZones, planId);

  const updated = db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(planId);
  res.json({ updated: true, plan: updated });
});

app.patch('/api/locations/:id', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const locId = Number(req.params.id);
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(locId)
  ) {
    res.status(403).json({ error: 'Forbidden: You are not assigned to configure this gym location.' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM locations WHERE id = ?')
    .get(locId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Gym location not found.' });
    return;
  }

  const { name, city, address, activeGates, tunnelStatus, ngrokUrl } = (req.body ?? {}) as {
    name?: string;
    city?: string;
    address?: string;
    activeGates?: number;
    tunnelStatus?: string;
    ngrokUrl?: string;
  };

  const nextName = (name ?? String(existing.name)).trim().slice(0, 80) || String(existing.name);
  const nextCity = (city ?? String(existing.city)).trim().slice(0, 80) || String(existing.city);
  const nextAddress =
    (address ?? String(existing.address)).trim().slice(0, 160) || String(existing.address);
  const nextGates = Math.max(1, Math.min(64, Math.round(Number(activeGates ?? existing.active_gates))));

  let nextTunnelStatus = String(existing.tunnel_status ?? 'online');
  if (tunnelStatus !== undefined) {
    const cleanStatus = String(tunnelStatus).trim().toLowerCase();
    if (!['online', 'degraded', 'offline'].includes(cleanStatus)) {
      res.status(400).json({ error: 'Gate status must be online, degraded, or offline.' });
      return;
    }
    nextTunnelStatus = cleanStatus;
  }

  let nextNgrokUrl = String(existing.ngrok_url ?? '');
  if (ngrokUrl !== undefined && ngrokUrl.trim()) {
    if (!isValidNgrokUrl(ngrokUrl.trim())) {
      res.status(400).json({
        error: 'Tunnel URL must be an https:// endpoint ending in .ngrok.app, .ngrok-free.app, or .ngrok.io.',
      });
      return;
    }
    nextNgrokUrl = ngrokUrl.trim();
  }

  const nowIso = new Date().toISOString();
  const nextLatency = nextTunnelStatus === 'online' ? 15 : Number(existing.latency_ms ?? 18);

  db.prepare(
    `UPDATE locations
     SET name = ?, city = ?, address = ?, active_gates = ?,
         tunnel_status = ?, ngrok_url = ?, latency_ms = ?, last_heartbeat = ?
     WHERE id = ?`
  ).run(
    nextName,
    nextCity,
    nextAddress,
    nextGates,
    nextTunnelStatus,
    nextNgrokUrl,
    nextLatency,
    nowIso,
    locId
  );

  const updated = db.prepare('SELECT * FROM locations WHERE id = ?').get(locId);
  res.json({ updated: true, location: updated });
});

// ============================================================================
// 12C. BIOMETRIC SENSOR CALIBRATION & DIAGNOSTICS (Director + Scoped Manager)
// ============================================================================
app.get('/api/biometrics/sensors', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const locClause = getAuthorizedLocationClause(req.auth!, 's.location_id');
  const sensors = db
    .prepare(
      `SELECT s.*, l.name as location_name, l.code as location_code
       FROM biometric_sensors s
       JOIN locations l ON l.id = s.location_id
       WHERE ${locClause.clause}
       ORDER BY s.location_id ASC, s.sensor_type ASC`
    )
    .all(...locClause.params);

  res.json({
    isDirector: req.auth!.roleCode === 'director_admin',
    sensors,
  });
});

app.patch('/api/biometrics/sensors/:id/calibrate', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    res.status(403).json({
      error: 'Forbidden: Saving biometric sensor calibration requires Director Admin privileges.',
    });
    return;
  }

  const sensorId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM biometric_sensors WHERE id = ?')
    .get(sensorId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Biometric sensor not found.' });
    return;
  }

  const { sensitivityThreshold, livenessStrictness, antiSpoofEnabled, status } = req.body as {
    sensitivityThreshold?: number;
    livenessStrictness?: string;
    antiSpoofEnabled?: boolean;
    status?: string;
  };

  const nextThreshold = Math.max(
    60,
    Math.min(99, Math.round(Number(sensitivityThreshold ?? existing.sensitivity_threshold)))
  );
  const validStrictness = new Set(['standard', 'high', 'maximum']);
  const nextStrictness = validStrictness.has(String(livenessStrictness ?? ''))
    ? String(livenessStrictness)
    : String(existing.liveness_strictness);
  const nextAntiSpoof =
    antiSpoofEnabled !== undefined ? (antiSpoofEnabled ? 1 : 0) : Number(existing.anti_spoof_enabled);
  const validStatus = new Set(['online', 'needs_calibration', 'offline']);
  const nextStatus = validStatus.has(String(status ?? '')) ? String(status) : 'online';

  const nextFar =
    nextThreshold >= 95
      ? '0.0001%'
      : nextThreshold >= 90
        ? '0.0005%'
        : nextThreshold >= 82
          ? '0.001%'
          : '0.01%';

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE biometric_sensors
     SET sensitivity_threshold = ?, liveness_strictness = ?, anti_spoof_enabled = ?,
         status = ?, false_accept_rate = ?, last_calibrated_at = ?, calibrated_by = ?
     WHERE id = ?`
  ).run(
    nextThreshold,
    nextStrictness,
    nextAntiSpoof,
    nextStatus,
    nextFar,
    nowIso,
    req.auth!.email,
    sensorId
  );

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'rbac.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `PATCH /api/biometrics/sensors/${sensorId}/calibrate`,
    `Calibrated ${existing.sensor_code} (${existing.sensor_type}): threshold=${nextThreshold}%, liveness=${nextStrictness}, antiSpoof=${Boolean(nextAntiSpoof)}.`
  );

  const updated = db
    .prepare(
      `SELECT s.*, l.name as location_name, l.code as location_code
       FROM biometric_sensors s
       JOIN locations l ON l.id = s.location_id
       WHERE s.id = ?`
    )
    .get(sensorId);

  res.json({ calibrated: true, sensor: updated });
});

app.post('/api/biometrics/sensors/:id/test', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const start = performance.now();
  const sensorId = Number(req.params.id);
  const sensor = db
    .prepare(
      `SELECT s.*, l.name as location_name
       FROM biometric_sensors s
       JOIN locations l ON l.id = s.location_id
       WHERE s.id = ?`
    )
    .get(sensorId) as
    | {
        id: number;
        sensor_code: string;
        location_id: number;
        location_name: string;
        sensor_type: 'fingerprint' | 'facial';
        hardware_model: string;
        status: string;
        sensitivity_threshold: number;
        liveness_strictness: string;
        anti_spoof_enabled: number;
        avg_match_ms: number;
      }
    | undefined;

  if (!sensor) {
    res.status(404).json({ error: 'Biometric sensor not found.' });
    return;
  }

  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(sensor.location_id)
  ) {
    res.status(403).json({
      error: 'Forbidden: You are not authorized to test sensors at this gym branch.',
    });
    return;
  }

  if (sensor.status === 'offline') {
    res.json({
      sensorId: sensor.id,
      sensorCode: sensor.sensor_code,
      passed: false,
      confidenceScore: 0,
      thresholdUsed: sensor.sensitivity_threshold,
      latencyMs: Number((performance.now() - start).toFixed(1)),
      signalQuality: 'Offline — No Hardware Handshake',
      livenessResult: 'Skipped (Device Offline)',
      testedAt: new Date().toISOString(),
    });
    return;
  }

  // Verify enrolled templates count at this location to exercise real index lookup
  const enrolledCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM members WHERE location_id = ?')
      .get(sensor.location_id) as { c: number }
  ).c;

  const baseConfidence =
    sensor.status === 'needs_calibration'
      ? Math.max(72, sensor.sensitivity_threshold - 4 + crypto.randomInt(0, 6))
      : Math.min(99, Math.max(sensor.sensitivity_threshold + 1, 91) + crypto.randomInt(0, 6));

  const passed = baseConfidence >= sensor.sensitivity_threshold;
  const dbProbeMs = Number((performance.now() - start).toFixed(1));
  const simulatedHardwareMs =
    (sensor.sensor_type === 'fingerprint' ? 105 : 148) + crypto.randomInt(4, 34);

  db.prepare('UPDATE biometric_sensors SET avg_match_ms = ? WHERE id = ?').run(
    simulatedHardwareMs,
    sensor.id
  );

  res.json({
    sensorId: sensor.id,
    sensorCode: sensor.sensor_code,
    sensorType: sensor.sensor_type,
    passed,
    confidenceScore: baseConfidence,
    thresholdUsed: sensor.sensitivity_threshold,
    latencyMs: simulatedHardwareMs,
    dbLookupMs: dbProbeMs,
    enrolledTemplatesChecked: enrolledCount,
    signalQuality:
      sensor.sensor_type === 'fingerprint'
        ? baseConfidence >= 90
          ? '508 DPI Capacitive Ridge Lock (Optimal)'
          : 'Moderate Ridge Contrast — Recalibration Recommended'
        : baseConfidence >= 90
          ? '128-D IR Depth Mesh Lock (Optimal)'
          : 'Ambient IR Drift — Recalibration Recommended',
    livenessResult: sensor.anti_spoof_enabled
      ? `Anti-Spoof Passed (${sensor.liveness_strictness} strictness)`
      : 'Anti-Spoof Disabled (Warning)',
    testedAt: new Date().toISOString(),
  });
});

// ============================================================================
// 12C-2. RFID / NFC / MAGSTRIPE CARD READER HARDWARE CONFIGURATION
// ============================================================================
const VALID_CARD_TECH = new Set([
  'RFID_125KHZ',
  'MIFARE_13_56MHZ',
  'NFC_ISO14443A',
  'MAGSTRIPE_ISO7811',
  'DUAL_FREQ_RFID_NFC',
]);
const VALID_CARD_INTERFACES = new Set([
  'USB_HID',
  'WIEGAND_26',
  'WIEGAND_34',
  'RS485_OSDP',
  'TCP_IP_ETHERNET',
  'SERIAL_COM',
]);
const VALID_CARD_UID_FORMATS = new Set(['HEX_MSB', 'HEX_LSB', 'DECIMAL_10', 'WIEGAND_FC_CN']);
const VALID_CARD_ENCRYPTION = new Set(['AES_128_DESFIRE', 'MIFARE_CRYPTO1', 'PLAIN_UID_ONLY']);
const VALID_DEVICE_STATUS = new Set(['online', 'needs_calibration', 'offline']);

app.get('/api/access-devices/card-readers', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const locClause = getAuthorizedLocationClause(req.auth!, 'r.location_id');
  const readers = db
    .prepare(
      `SELECT r.*, l.name as location_name, l.code as location_code
       FROM card_readers r
       JOIN locations l ON l.id = r.location_id
       WHERE ${locClause.clause}
       ORDER BY r.location_id ASC, r.id ASC`
    )
    .all(...locClause.params);

  const locFilter = getAuthorizedLocationClause(req.auth!, 'id');
  const locations = db
    .prepare(`SELECT id, code, name, city FROM locations WHERE ${locFilter.clause} ORDER BY id ASC`)
    .all(...locFilter.params);

  res.json({
    isDirector: req.auth!.roleCode === 'director_admin',
    canConfigure: true,
    readers,
    locations,
  });
});

app.post('/api/access-devices/card-readers', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const {
    locationId,
    gateLabel,
    hardwareModel,
    cardTechnology,
    connectionInterface,
    portOrAddress,
    uidFormat,
    readRangeCm,
    encryptionMode,
    buzzerEnabled,
    ledFeedbackEnabled,
    autoUnlockRelayMs,
    fallbackPinAllowed,
    status,
  } = (req.body ?? {}) as Record<string, unknown>;

  const locId = Number(locationId);
  if (!Number.isInteger(locId) || locId <= 0) {
    res.status(400).json({ error: 'Valid gym branch location is required.' });
    return;
  }
  if (req.auth!.scopedLocationIds !== 'ALL' && !req.auth!.scopedLocationIds.includes(locId)) {
    res.status(403).json({ error: 'Forbidden: You are not authorized to add card readers to this branch.' });
    return;
  }

  const loc = db.prepare('SELECT id, code, name FROM locations WHERE id = ?').get(locId) as
    | { id: number; code: string; name: string }
    | undefined;
  if (!loc) {
    res.status(404).json({ error: 'Gym branch not found.' });
    return;
  }

  const cleanGate = String(gateLabel ?? 'Turnstile A1 — Main Lobby').trim().slice(0, 80);
  const cleanModel = String(hardwareModel ?? 'HID iCLASS SE R40 Multi-Tech').trim().slice(0, 80);
  const cleanTech = String(cardTechnology ?? 'MIFARE_13_56MHZ').trim().toUpperCase();
  const cleanInterface = String(connectionInterface ?? 'WIEGAND_26').trim().toUpperCase();
  const cleanPort = String(portOrAddress ?? 'USB-HID-PORT-01')
    .trim()
    .replace(/[^A-Za-z0-9._:/ -]/g, '')
    .slice(0, 80);
  const cleanUidFmt = String(uidFormat ?? 'HEX_MSB').trim().toUpperCase();
  const cleanEnc = String(encryptionMode ?? 'AES_128_DESFIRE').trim().toUpperCase();
  const cleanStatus = String(status ?? 'online').trim().toLowerCase();

  if (!cleanGate || !cleanModel || !cleanPort) {
    res.status(400).json({ error: 'Gate label, hardware model, and port/IP address are required.' });
    return;
  }
  if (!VALID_CARD_TECH.has(cleanTech)) {
    res.status(400).json({ error: 'Invalid card technology selected.' });
    return;
  }
  if (!VALID_CARD_INTERFACES.has(cleanInterface)) {
    res.status(400).json({ error: 'Invalid reader connection interface selected.' });
    return;
  }
  if (!VALID_CARD_UID_FORMATS.has(cleanUidFmt)) {
    res.status(400).json({ error: 'Invalid card UID format selected.' });
    return;
  }
  if (!VALID_CARD_ENCRYPTION.has(cleanEnc)) {
    res.status(400).json({ error: 'Invalid card encryption mode selected.' });
    return;
  }
  if (!VALID_DEVICE_STATUS.has(cleanStatus)) {
    res.status(400).json({ error: 'Invalid reader status selected.' });
    return;
  }

  const safeRange = Math.max(1, Math.min(30, Math.round(Number(readRangeCm) || 6)));
  const safeRelayMs = Math.max(500, Math.min(15000, Math.round(Number(autoUnlockRelayMs) || 3000)));
  const cleanLocCode = loc.code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  const existingCount = (
    db.prepare('SELECT COUNT(*) as c FROM card_readers WHERE location_id = ?').get(locId) as {
      c: number;
    }
  ).c;
  const readerCode = `CARD-${cleanLocCode}-${String(existingCount + 1).padStart(2, '0')}-${crypto.randomInt(10, 99)}`;
  const nowIso = new Date().toISOString();

  const insert = db
    .prepare(
      `INSERT INTO card_readers (
        reader_code, location_id, gate_label, hardware_model, card_technology,
        connection_interface, port_or_address, uid_format, read_range_cm, encryption_mode,
        buzzer_enabled, led_feedback_enabled, auto_unlock_relay_ms, fallback_pin_allowed,
        status, avg_read_ms, last_configured_at, configured_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      readerCode,
      locId,
      cleanGate,
      cleanModel,
      cleanTech,
      cleanInterface,
      cleanPort,
      cleanUidFmt,
      safeRange,
      cleanEnc,
      buzzerEnabled === false ? 0 : 1,
      ledFeedbackEnabled === false ? 0 : 1,
      safeRelayMs,
      fallbackPinAllowed === false ? 0 : 1,
      cleanStatus,
      40,
      nowIso,
      req.auth!.email
    );

  const created = db
    .prepare(
      `SELECT r.*, l.name as location_name, l.code as location_code
       FROM card_readers r
       JOIN locations l ON l.id = r.location_id
       WHERE r.id = ?`
    )
    .get(Number(insert.lastInsertRowid));

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/access-devices/card-readers', 'locations.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `Added card reader ${readerCode} (${cleanModel}, ${cleanTech}, ${cleanInterface} @ ${cleanPort}) at ${loc.name} (${cleanGate}).`
  );

  res.status(201).json({ created: true, reader: created });
});

app.patch('/api/access-devices/card-readers/:id', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const readerId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM card_readers WHERE id = ?')
    .get(readerId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Card reader not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(Number(existing.location_id))
  ) {
    res.status(403).json({
      error: 'Forbidden: You are not authorized to configure card readers at this gym branch.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const nextGate = String(body.gateLabel ?? existing.gate_label).trim().slice(0, 80) || String(existing.gate_label);
  const nextModel =
    String(body.hardwareModel ?? existing.hardware_model).trim().slice(0, 80) ||
    String(existing.hardware_model);
  const nextTech = VALID_CARD_TECH.has(String(body.cardTechnology ?? '').toUpperCase())
    ? String(body.cardTechnology).toUpperCase()
    : String(existing.card_technology);
  const nextInterface = VALID_CARD_INTERFACES.has(String(body.connectionInterface ?? '').toUpperCase())
    ? String(body.connectionInterface).toUpperCase()
    : String(existing.connection_interface);
  const nextPort =
    String(body.portOrAddress ?? existing.port_or_address)
      .trim()
      .replace(/[^A-Za-z0-9._:/ -]/g, '')
      .slice(0, 80) || String(existing.port_or_address);
  const nextUidFmt = VALID_CARD_UID_FORMATS.has(String(body.uidFormat ?? '').toUpperCase())
    ? String(body.uidFormat).toUpperCase()
    : String(existing.uid_format);
  const nextEnc = VALID_CARD_ENCRYPTION.has(String(body.encryptionMode ?? '').toUpperCase())
    ? String(body.encryptionMode).toUpperCase()
    : String(existing.encryption_mode);
  const nextStatus = VALID_DEVICE_STATUS.has(String(body.status ?? '').toLowerCase())
    ? String(body.status).toLowerCase()
    : String(existing.status);
  const nextRange = Math.max(
    1,
    Math.min(30, Math.round(Number(body.readRangeCm ?? existing.read_range_cm)))
  );
  const nextRelay = Math.max(
    500,
    Math.min(15000, Math.round(Number(body.autoUnlockRelayMs ?? existing.auto_unlock_relay_ms)))
  );
  const nextBuzzer =
    body.buzzerEnabled !== undefined ? (body.buzzerEnabled ? 1 : 0) : Number(existing.buzzer_enabled);
  const nextLed =
    body.ledFeedbackEnabled !== undefined
      ? body.ledFeedbackEnabled
        ? 1
        : 0
      : Number(existing.led_feedback_enabled);
  const nextFallback =
    body.fallbackPinAllowed !== undefined
      ? body.fallbackPinAllowed
        ? 1
        : 0
      : Number(existing.fallback_pin_allowed);
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE card_readers
     SET gate_label = ?, hardware_model = ?, card_technology = ?, connection_interface = ?,
         port_or_address = ?, uid_format = ?, read_range_cm = ?, encryption_mode = ?,
         buzzer_enabled = ?, led_feedback_enabled = ?, auto_unlock_relay_ms = ?,
         fallback_pin_allowed = ?, status = ?, last_configured_at = ?, configured_by = ?
     WHERE id = ?`
  ).run(
    nextGate,
    nextModel,
    nextTech,
    nextInterface,
    nextPort,
    nextUidFmt,
    nextRange,
    nextEnc,
    nextBuzzer,
    nextLed,
    nextRelay,
    nextFallback,
    nextStatus,
    nowIso,
    req.auth!.email,
    readerId
  );

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'locations.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `PATCH /api/access-devices/card-readers/${readerId}`,
    `Updated card reader ${existing.reader_code}: ${nextTech}, ${nextInterface} (${nextPort}), enc=${nextEnc}, relay=${nextRelay}ms, status=${nextStatus}.`
  );

  const updated = db
    .prepare(
      `SELECT r.*, l.name as location_name, l.code as location_code
       FROM card_readers r
       JOIN locations l ON l.id = r.location_id
       WHERE r.id = ?`
    )
    .get(readerId);

  res.json({ updated: true, reader: updated });
});

app.post('/api/access-devices/card-readers/:id/test', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const start = performance.now();
  const readerId = Number(req.params.id);
  const reader = db
    .prepare(
      `SELECT r.*, l.name as location_name
       FROM card_readers r
       JOIN locations l ON l.id = r.location_id
       WHERE r.id = ?`
    )
    .get(readerId) as
    | {
        id: number;
        reader_code: string;
        location_id: number;
        location_name: string;
        hardware_model: string;
        card_technology: string;
        connection_interface: string;
        port_or_address: string;
        uid_format: string;
        read_range_cm: number;
        encryption_mode: string;
        status: string;
        avg_read_ms: number;
      }
    | undefined;

  if (!reader) {
    res.status(404).json({ error: 'Card reader not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(reader.location_id)
  ) {
    res.status(403).json({ error: 'Forbidden: You cannot test card readers outside your assigned branches.' });
    return;
  }

  if (reader.status === 'offline') {
    res.json({
      readerId: reader.id,
      readerCode: reader.reader_code,
      passed: false,
      latencyMs: Number((performance.now() - start).toFixed(1)),
      rfSignalStrength: '0 dBm (Offline)',
      interfaceHandshake: `${reader.connection_interface} @ ${reader.port_or_address} — No response`,
      cardsIndexed: 0,
      testedAt: new Date().toISOString(),
    });
    return;
  }

  const cardsIndexed = (
    db
      .prepare("SELECT COUNT(*) as c FROM members WHERE location_id = ? AND TRIM(rfid_card_uid) != ''")
      .get(reader.location_id) as { c: number }
  ).c;

  const simulatedReadMs = 26 + crypto.randomInt(5, 29);
  db.prepare('UPDATE card_readers SET avg_read_ms = ? WHERE id = ?').run(simulatedReadMs, reader.id);

  res.json({
    readerId: reader.id,
    readerCode: reader.reader_code,
    passed: reader.status === 'online',
    latencyMs: simulatedReadMs,
    rfSignalStrength:
      reader.status === 'online'
        ? `-41 dBm · ${reader.read_range_cm} cm field lock (${reader.card_technology})`
        : `-68 dBm · RF coil recalibration recommended`,
    interfaceHandshake: `${reader.connection_interface} @ ${reader.port_or_address} · ${reader.uid_format} · ${reader.encryption_mode}`,
    cardsIndexed,
    testedAt: new Date().toISOString(),
  });
});

app.delete('/api/access-devices/card-readers/:id', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    res.status(403).json({ error: 'Forbidden: Removing card reader hardware requires Director Admin.' });
    return;
  }
  const readerId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, reader_code, hardware_model FROM card_readers WHERE id = ?')
    .get(readerId) as { id: number; reader_code: string; hardware_model: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Card reader not found.' });
    return;
  }
  db.prepare('DELETE FROM card_readers WHERE id = ?').run(readerId);
  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'rbac.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `DELETE /api/access-devices/card-readers/${readerId}`,
    `Removed card reader ${existing.reader_code} (${existing.hardware_model}).`
  );
  res.json({ deleted: true, id: readerId });
});

// ============================================================================
// 12D. FACILITY SCHEDULING (CLASSES, STAFF SHIFTS & PEAK USAGE HOURS)
// ============================================================================
function isValidTime24(val: unknown): val is string {
  return typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim());
}

app.get('/api/schedule', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({
      error: 'Forbidden: Facility Scheduling is restricted to staff and management.',
    });
    return;
  }

  const locClause = getAuthorizedLocationClause(req.auth!, 's.location_id');
  const locOnlyClause = getAuthorizedLocationClause(req.auth!, 'id');
  const logLocClause = getAuthorizedLocationClause(req.auth!, 'location_id');

  const clauses: string[] = [locClause.clause];
  const params: unknown[] = [...locClause.params];

  const reqLocationId = req.query.locationId ? Number(req.query.locationId) : null;
  if (reqLocationId && Number.isFinite(reqLocationId) && reqLocationId > 0) {
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(reqLocationId)
    ) {
      res.status(403).json({ error: 'Forbidden: Location outside your authorized scope.' });
      return;
    }
    clauses.push('s.location_id = ?');
    params.push(reqLocationId);
  }

  const reqMonth = typeof req.query.month === 'string' ? req.query.month.trim() : '';
  if (reqMonth && /^\d{4}-\d{2}$/.test(reqMonth)) {
    clauses.push("substr(s.event_date, 1, 7) = ?");
    params.push(reqMonth);
  }

  const reqType = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  if (reqType && ['class', 'shift', 'peak_hour'].includes(reqType)) {
    clauses.push('s.event_type = ?');
    params.push(reqType);
  }

  const events = db
    .prepare(
      `SELECT s.*, l.name as location_name, l.code as location_code
       FROM facility_schedules s
       JOIN locations l ON l.id = s.location_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY s.event_date ASC, s.start_time ASC`
    )
    .all(...params) as Array<{
      id: number;
      location_id: number;
      event_type: 'class' | 'shift' | 'peak_hour';
      start_time: string;
      end_time: string;
      booked_count: number;
      capacity: number;
    }>;

  const locations = db
    .prepare(
      `SELECT id, code, name, city FROM locations WHERE ${locOnlyClause.clause} ORDER BY id ASC`
    )
    .all(...locOnlyClause.params);

  // Build hourly facility traffic profile (06:00 - 22:00) combining real turnstile check-ins & peak windows
  const logWhere = reqLocationId
    ? `${logLocClause.clause} AND location_id = ?`
    : logLocClause.clause;
  const logParams = reqLocationId ? [...logLocClause.params, reqLocationId] : logLocClause.params;
  const logHours = db
    .prepare(
      `SELECT CAST(strftime('%H', created_at) AS INTEGER) as hr, COUNT(*) as c
       FROM access_logs
       WHERE decision = 'GRANTED' AND ${logWhere}
       GROUP BY hr`
    )
    .all(...logParams) as Array<{ hr: number; c: number }>;
  const logCountByHour = new Map(logHours.map((r) => [r.hr, r.c]));

  const hourlyTraffic = [];
  for (let h = 6; h <= 22; h++) {
    let scheduledLoad = 0;
    let isPeakWindow = false;
    for (const ev of events) {
      const sh = Number(ev.start_time.slice(0, 2));
      const eh = Number(ev.end_time.slice(0, 2));
      if (h >= sh && h < Math.max(eh, sh + 1)) {
        if (ev.event_type === 'peak_hour') {
          isPeakWindow = true;
          scheduledLoad += Math.max(ev.booked_count || 60, 45);
        } else if (ev.event_type === 'class') {
          scheduledLoad += Math.max(ev.booked_count || 12, 10);
        }
      }
    }
    const loggedCheckIns = logCountByHour.get(h) || 0;
    const hour12 = h === 12 ? '12p' : h > 12 ? `${h - 12}p` : `${h}a`;
    hourlyTraffic.push({
      hour: h,
      label: hour12,
      loggedCheckIns,
      scheduledLoad,
      isPeakWindow,
    });
  }

  const canManage =
    req.auth!.roleCode === 'director_admin' || req.auth!.roleCode === 'location_manager';

  res.json({
    canManage,
    events,
    locations,
    hourlyTraffic,
  });
});

app.post('/api/schedule', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const {
    locationId,
    eventType,
    title,
    eventDate,
    startTime,
    endTime,
    assignedPerson,
    zoneLabel,
    capacity,
    bookedCount,
    notes,
  } = req.body as {
    locationId?: number;
    eventType?: string;
    title?: string;
    eventDate?: string;
    startTime?: string;
    endTime?: string;
    assignedPerson?: string;
    zoneLabel?: string;
    capacity?: number;
    bookedCount?: number;
    notes?: string;
  };

  const locId = Number(locationId);
  const cleanTitle = (title ?? '').trim().slice(0, 120);
  const cleanType = (eventType ?? '').trim().toLowerCase();
  const cleanDate = parseStrictIsoDate(eventDate);
  const cleanStart = typeof startTime === 'string' ? startTime.trim() : '';
  const cleanEnd = typeof endTime === 'string' ? endTime.trim() : '';
  const cleanPerson = (assignedPerson ?? '').trim().slice(0, 120);
  const cleanZone = (zoneLabel ?? 'Main Floor').trim().slice(0, 100) || 'Main Floor';
  const cleanNotes = (notes ?? '').trim().slice(0, 400);
  const cleanCap = Math.max(0, Math.min(2000, Math.round(Number(capacity ?? 0) || 0)));
  const cleanBooked = Math.max(
    0,
    Math.min(cleanCap > 0 ? cleanCap : 2000, Math.round(Number(bookedCount ?? 0) || 0))
  );

  if (!locId || !cleanTitle || !['class', 'shift', 'peak_hour'].includes(cleanType)) {
    res.status(400).json({ error: 'Location, event type (class, shift, peak_hour), and title are required.' });
    return;
  }
  if (!cleanDate) {
    res.status(400).json({ error: 'Valid event date (YYYY-MM-DD) is required.' });
    return;
  }
  if (!isValidTime24(cleanStart) || !isValidTime24(cleanEnd) || cleanEnd <= cleanStart) {
    res.status(400).json({ error: 'Valid start and end times (HH:MM) are required, with end after start.' });
    return;
  }

  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(locId)
  ) {
    res.status(403).json({
      error: 'Forbidden: You are not authorized to schedule events at this gym branch.',
    });
    return;
  }

  const locExists = db.prepare('SELECT id FROM locations WHERE id = ?').get(locId);
  if (!locExists) {
    res.status(404).json({ error: 'Gym location not found.' });
    return;
  }

  const inserted = db
    .prepare(
      `INSERT INTO facility_schedules (
        location_id, event_type, title, event_date, start_time, end_time,
        assigned_person, zone_label, capacity, booked_count, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`
    )
    .run(
      locId,
      cleanType,
      cleanTitle,
      cleanDate,
      cleanStart,
      cleanEnd,
      cleanPerson,
      cleanZone,
      cleanCap,
      cleanBooked,
      cleanNotes,
      req.auth!.email
    );

  const newId = Number(inserted.lastInsertRowid);
  const created = db
    .prepare(
      `SELECT s.*, l.name as location_name, l.code as location_code
       FROM facility_schedules s
       JOIN locations l ON l.id = s.location_id
       WHERE s.id = ?`
    )
    .get(newId);

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/schedule', 'schedule.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `Scheduled ${cleanType} '${cleanTitle}' on ${cleanDate} (${cleanStart}-${cleanEnd}).`
  );

  res.status(201).json({ event: created });
});

app.patch('/api/schedule/:id', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const eventId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM facility_schedules WHERE id = ?')
    .get(eventId) as
    | { id: number; location_id: number; status: string; booked_count: number; capacity: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Scheduled event not found.' });
    return;
  }

  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({
      error: 'Forbidden: Event belongs to a branch outside your scope.',
    });
    return;
  }

  const { status, bookedCount } = req.body as { status?: string; bookedCount?: number };
  let nextStatus = existing.status;
  if (status !== undefined) {
    if (!['scheduled', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      res.status(400).json({ error: 'Invalid schedule status.' });
      return;
    }
    nextStatus = status;
  }

  let nextBooked = existing.booked_count;
  if (bookedCount !== undefined) {
    const num = Math.round(Number(bookedCount));
    if (!Number.isFinite(num) || num < 0) {
      res.status(400).json({ error: 'Invalid booked count.' });
      return;
    }
    nextBooked = existing.capacity > 0 ? Math.min(existing.capacity, num) : num;
  }

  db.prepare('UPDATE facility_schedules SET status = ?, booked_count = ? WHERE id = ?').run(
    nextStatus,
    nextBooked,
    eventId
  );

  const updated = db
    .prepare(
      `SELECT s.*, l.name as location_name, l.code as location_code
       FROM facility_schedules s
       JOIN locations l ON l.id = s.location_id
       WHERE s.id = ?`
    )
    .get(eventId);

  res.json({ updated: true, event: updated });
});

app.delete('/api/schedule/:id', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const eventId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, location_id, title, event_date FROM facility_schedules WHERE id = ?')
    .get(eventId) as { id: number; location_id: number; title: string; event_date: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Scheduled event not found.' });
    return;
  }

  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({
      error: 'Forbidden: Event belongs to a branch outside your scope.',
    });
    return;
  }

  db.prepare('DELETE FROM facility_schedules WHERE id = ?').run(eventId);
  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'schedule.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `DELETE /api/schedule/${eventId}`,
    `Removed scheduled event '${existing.title}' (${existing.event_date}).`
  );

  res.json({ deleted: true });
});

// ============================================================================
// 12E. INVENTORY MANAGEMENT (GYM & STUDIO SUPPLIES, RETAIL, GEAR)
// ============================================================================
app.get('/api/inventory', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({
      error: 'Forbidden: Inventory management is restricted to staff and administrators.',
    });
    return;
  }

  const locClause = getAuthorizedLocationClause(req.auth!, 'i.location_id');
  const locOnlyClause = getAuthorizedLocationClause(req.auth!, 'id');

  const items = db
    .prepare(
      `SELECT i.*, l.name as location_name
       FROM inventory_items i
       JOIN locations l ON l.id = i.location_id
       WHERE ${locClause.clause}
       ORDER BY i.quantity <= i.reorder_level DESC, i.item_name ASC`
    )
    .all(...locClause.params) as Array<{
      id: number;
      quantity: number;
      reorder_level: number;
      unit_price_ngn: number;
      unit_price_cents: number;
    }>;

  const locations = db
    .prepare(
      `SELECT id, code, name, city FROM locations WHERE ${locOnlyClause.clause} ORDER BY id ASC`
    )
    .all(...locOnlyClause.params);

  let totalUnits = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let totalValueNgn = 0;
  let totalValueCents = 0;

  for (const item of items) {
    totalUnits += item.quantity;
    if (item.quantity === 0) outOfStockCount += 1;
    else if (item.quantity <= item.reorder_level) lowStockCount += 1;
    totalValueNgn += item.quantity * item.unit_price_ngn;
    totalValueCents += item.quantity * item.unit_price_cents;
  }

  const canManageCatalog =
    req.auth!.roleCode === 'director_admin' || req.auth!.roleCode === 'location_manager';

  const movClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
  const movements = db
    .prepare(
      `SELECT m.*, l.name as location_name
       FROM inventory_stock_movements m
       JOIN locations l ON l.id = m.location_id
       WHERE ${movClause.clause}
       ORDER BY m.recorded_at DESC, m.id DESC
       LIMIT 40`
    )
    .all(...movClause.params);

  res.json({
    canManageCatalog,
    items,
    locations,
    movements,
    summary: {
      totalSkus: items.length,
      totalUnits,
      lowStockCount,
      outOfStockCount,
      totalValueNgn,
      totalValueCents,
    },
  });
});

function normalizeInventoryDateTime(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = new Date(raw.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

app.post('/api/inventory', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const {
    sku,
    itemName,
    category,
    facilityType,
    locationId,
    quantity,
    reorderLevel,
    unit,
    unitPriceNgn,
    unitPriceUsd,
    supplier,
    registeredAt,
  } = req.body as {
    sku?: string;
    itemName?: string;
    category?: string;
    facilityType?: string;
    locationId?: number;
    quantity?: number;
    reorderLevel?: number;
    unit?: string;
    unitPriceNgn?: number;
    unitPriceUsd?: number;
    supplier?: string;
    registeredAt?: string;
  };

  const cleanName = (itemName ?? '').trim().slice(0, 120);
  const cleanCategory = (category ?? 'Studio Gear').trim().slice(0, 60) || 'Studio Gear';
  const cleanFacility = (facilityType ?? 'Gym').trim();
  const cleanUnit = (unit ?? 'units').trim().slice(0, 30) || 'units';
  const cleanSupplier = (supplier ?? '').trim().slice(0, 120);
  const locId = Number(locationId);
  const cleanQty = Math.max(0, Math.min(100000, Math.round(Number(quantity ?? 0) || 0)));
  const cleanReorder = Math.max(0, Math.min(10000, Math.round(Number(reorderLevel ?? 10) || 10)));
  const cleanNgn = Math.max(0, Math.round(Number(unitPriceNgn ?? 0) || 0));
  const cleanCents = Math.max(0, Math.round((Number(unitPriceUsd ?? 0) || 0) * 100));
  const cleanSku =
    (sku ?? '').trim().toUpperCase().slice(0, 32) ||
    `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const cleanRegisteredAt = normalizeInventoryDateTime(registeredAt);

  if (!cleanName || !locId) {
    res.status(400).json({ error: 'Item name and gym location are required.' });
    return;
  }
  if (!ALLOWED_FACILITY_TYPES.has(cleanFacility)) {
    res.status(400).json({ error: 'Invalid facility type selected.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(locId)
  ) {
    res.status(403).json({
      error: 'Forbidden: You are not authorized to add inventory at this gym branch.',
    });
    return;
  }

  try {
    const inserted = db
      .prepare(
        `INSERT INTO inventory_items (
          sku, item_name, category, facility_type, location_id, quantity, reorder_level,
          unit, unit_price_ngn, unit_price_cents, supplier, created_at, last_restocked_at, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        cleanSku,
        cleanName,
        cleanCategory,
        cleanFacility,
        locId,
        cleanQty,
        cleanReorder,
        cleanUnit,
        cleanNgn,
        cleanCents,
        cleanSupplier,
        cleanRegisteredAt,
        cleanRegisteredAt,
        req.auth!.email
      );

    const newId = Number(inserted.lastInsertRowid);
    db.prepare(
      `INSERT INTO inventory_stock_movements (
        item_id, sku, item_name, location_id, movement_type, quantity_delta,
        resulting_quantity, notes, recorded_at, performed_by
      ) VALUES (?, ?, ?, ?, 'registration', ?, ?, ?, ?, ?)`
    ).run(
      newId,
      cleanSku,
      cleanName,
      locId,
      cleanQty,
      cleanQty,
      cleanSupplier ? `Initial registration (${cleanSupplier})` : 'Initial inventory registration',
      cleanRegisteredAt,
      req.auth!.email
    );

    const created = db
      .prepare(
        `SELECT i.*, l.name as location_name
         FROM inventory_items i
         JOIN locations l ON l.id = i.location_id
         WHERE i.id = ?`
      )
      .get(newId);

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, 'POST /api/inventory', 'inventory.manage', 'GRANTED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      `Added inventory SKU ${cleanSku} (${cleanName}, qty=${cleanQty}, registeredAt=${cleanRegisteredAt}).`
    );

    res.status(201).json({ item: created });
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'An inventory item with this SKU already exists.',
    });
  }
});

app.patch('/api/inventory/:id/adjust', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({ error: 'Forbidden: Stock adjustment requires staff or admin access.' });
    return;
  }

  const itemId = Number(req.params.id);
  const existing = db
    .prepare(
      'SELECT id, location_id, quantity, reorder_level, sku, item_name FROM inventory_items WHERE id = ?'
    )
    .get(itemId) as
    | {
        id: number;
        location_id: number;
        quantity: number;
        reorder_level: number;
        sku: string;
        item_name: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Inventory item not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res
      .status(403)
      .json({ error: 'Forbidden: Inventory item belongs to a branch outside your scope.' });
    return;
  }

  const { delta, quantity, reorderLevel, restockedAt, notes } = req.body as {
    delta?: number;
    quantity?: number;
    reorderLevel?: number;
    restockedAt?: string;
    notes?: string;
  };

  if (delta === undefined && quantity === undefined && reorderLevel === undefined) {
    res
      .status(400)
      .json({ error: 'Provide delta, quantity, or reorderLevel to update inventory item.' });
    return;
  }

  let nextQty = existing.quantity;
  if (quantity !== undefined) {
    const parsed = Math.round(Number(quantity));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
      res.status(400).json({ error: 'Quantity must be between 0 and 100,000.' });
      return;
    }
    nextQty = parsed;
  } else if (delta !== undefined) {
    const parsedDelta = Math.round(Number(delta));
    if (!Number.isFinite(parsedDelta)) {
      res.status(400).json({ error: 'Invalid stock delta.' });
      return;
    }
    nextQty = Math.max(0, Math.min(100000, existing.quantity + parsedDelta));
  }

  let nextReorder = existing.reorder_level;
  if (reorderLevel !== undefined) {
    const parsedReorder = Math.round(Number(reorderLevel));
    if (!Number.isFinite(parsedReorder) || parsedReorder < 0 || parsedReorder > 10000) {
      res.status(400).json({ error: 'Reorder threshold must be between 0 and 10,000.' });
      return;
    }
    nextReorder = parsedReorder;
  }

  const cleanEventAt = normalizeInventoryDateTime(restockedAt);
  const cleanNotes = (notes ?? '').trim().slice(0, 180);
  const qtyDiff = nextQty - existing.quantity;
  const isRestock = qtyDiff > 0;
  if (isRestock) {
    db.prepare(
      `UPDATE inventory_items
       SET quantity = ?, reorder_level = ?, last_restocked_at = ?, updated_by = ?
       WHERE id = ?`
    ).run(nextQty, nextReorder, cleanEventAt, req.auth!.email, itemId);
  } else {
    db.prepare(
      'UPDATE inventory_items SET quantity = ?, reorder_level = ?, updated_by = ? WHERE id = ?'
    ).run(nextQty, nextReorder, req.auth!.email, itemId);
  }

  if (qtyDiff !== 0) {
    db.prepare(
      `INSERT INTO inventory_stock_movements (
        item_id, sku, item_name, location_id, movement_type, quantity_delta,
        resulting_quantity, notes, recorded_at, performed_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      existing.id,
      existing.sku,
      existing.item_name,
      existing.location_id,
      isRestock ? 'restock' : 'deduction',
      qtyDiff,
      nextQty,
      cleanNotes || (isRestock ? `Restocked +${qtyDiff}` : `Stock adjusted ${qtyDiff}`),
      cleanEventAt,
      req.auth!.email
    );
  }

  const updated = db
    .prepare(
      `SELECT i.*, l.name as location_name
       FROM inventory_items i
       JOIN locations l ON l.id = i.location_id
       WHERE i.id = ?`
    )
    .get(itemId);

  res.json({ updated: true, item: updated });
});

app.delete('/api/inventory/:id', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const itemId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, location_id, sku, item_name FROM inventory_items WHERE id = ?')
    .get(itemId) as { id: number; location_id: number; sku: string; item_name: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Inventory item not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({ error: 'Forbidden: Inventory item belongs to a branch outside your scope.' });
    return;
  }

  db.prepare('DELETE FROM inventory_items WHERE id = ?').run(itemId);
  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'inventory.manage', 'GRANTED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `DELETE /api/inventory/${itemId}`,
    `Removed inventory SKU ${existing.sku} (${existing.item_name}).`
  );

  res.json({ deleted: true });
});

// ============================================================================
// 12F. STAFF & ADMIN PORTAL WORKSPACE SUMMARY
// ============================================================================
app.get('/api/staff-portal/summary', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({
      error: 'Forbidden: Staff & Admin Portal is restricted to staff and administrators.',
    });
    return;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const locClause = getAuthorizedLocationClause(req.auth!, 'location_id');
  const locOnlyClause = getAuthorizedLocationClause(req.auth!, 'id');
  const schedLocClause = getAuthorizedLocationClause(req.auth!, 's.location_id');

  const assignedLocations = db
    .prepare(
      `SELECT id, code, name, city, active_gates, tunnel_status
       FROM locations WHERE ${locOnlyClause.clause} ORDER BY id ASC`
    )
    .all(...locOnlyClause.params);

  const checkInsToday = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM access_logs
         WHERE decision = 'GRANTED' AND date(created_at) = ? AND ${locClause.clause}`
      )
      .get(todayIso, ...locClause.params) as { c: number }
  ).c;

  const lowStockItems = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM inventory_items
         WHERE quantity <= reorder_level AND ${locClause.clause}`
      )
      .get(...locClause.params) as { c: number }
  ).c;

  const openAlerts = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM security_alerts
         WHERE status != 'resolved' AND ${locClause.clause}`
      )
      .get(...locClause.params) as { c: number }
  ).c;

  const expiringMembers = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM members
         WHERE status IN ('expiring_soon', 'overdue') AND ${locClause.clause}`
      )
      .get(...locClause.params) as { c: number }
  ).c;

  const todaySchedule = db
    .prepare(
      `SELECT s.id, s.event_type, s.title, s.event_date, s.start_time, s.end_time,
              s.assigned_person, s.zone_label, s.status, l.name as location_name
       FROM facility_schedules s
       JOIN locations l ON l.id = s.location_id
       WHERE s.event_date = ? AND ${schedLocClause.clause}
       ORDER BY s.start_time ASC
       LIMIT 8`
    )
    .all(todayIso, ...schedLocClause.params);

  const facilitySetting = db
    .prepare("SELECT value FROM system_settings WHERE key = 'facility_type'")
    .get() as { value: string } | undefined;

  res.json({
    todayDate: todayIso,
    primaryFacilityType: facilitySetting?.value ?? 'Health and Fitness Club',
    assignedLocations,
    metrics: {
      checkInsToday,
      lowStockItems,
      openAlerts,
      expiringMembers,
      todayScheduleCount: todaySchedule.length,
    },
    todaySchedule,
  });
});

// ============================================================================
// 12G. ACCOUNTS PORTAL — PAYMENT ALERT CONFIRMATION & RECONCILIATION
// ============================================================================
function requireAccountsAccess(req: Request, res: Response): boolean {
  const role = req.auth!.roleCode;
  if (role !== 'director_admin' && role !== 'location_manager' && role !== 'accountant') {
    res.status(403).json({
      error: 'Forbidden: Accounts & Payment Alert Confirmation requires Accounts Officer, Location Manager, or Director Admin role.',
    });
    return false;
  }
  return true;
}

app.get('/api/accounts/payments', requireAuth, (req: Request, res: Response) => {
  if (!requireAccountsAccess(req, res)) return;

  const locClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
  const rows = db
    .prepare(
      `SELECT mp.*,
              m.member_code, m.full_name as member_name, m.email as member_email, m.phone as member_phone,
              m.location_id, l.name as location_name, l.code as location_code
       FROM member_payments mp
       JOIN members m ON m.id = mp.member_id
       JOIN locations l ON l.id = m.location_id
       WHERE ${locClause.clause}
       ORDER BY CASE mp.confirmation_status
                  WHEN 'pending_confirmation' THEN 0
                  WHEN 'flagged' THEN 1
                  ELSE 2
                END,
                mp.created_at DESC`
    )
    .all(...locClause.params) as Array<{
    id: number;
    amount_ngn: number;
    amount_cents: number;
    confirmation_status: 'pending_confirmation' | 'confirmed' | 'flagged';
  }>;

  let pendingCount = 0;
  let confirmedCount = 0;
  let flaggedCount = 0;
  let confirmedRevenueNgn = 0;
  let confirmedRevenueCents = 0;
  let pendingRevenueNgn = 0;
  let pendingRevenueCents = 0;

  for (const r of rows) {
    if (r.confirmation_status === 'confirmed') {
      confirmedCount += 1;
      confirmedRevenueNgn += r.amount_ngn;
      confirmedRevenueCents += r.amount_cents;
    } else if (r.confirmation_status === 'flagged') {
      flaggedCount += 1;
    } else {
      pendingCount += 1;
      pendingRevenueNgn += r.amount_ngn;
      pendingRevenueCents += r.amount_cents;
    }
  }

  res.json({
    payments: rows,
    billingDetails: readGymAndBankDetails(),
    summary: {
      totalCount: rows.length,
      pendingCount,
      confirmedCount,
      flaggedCount,
      confirmedRevenueNgn,
      confirmedRevenueCents,
      pendingRevenueNgn,
      pendingRevenueCents,
    },
  });
});

app.patch('/api/accounts/payments/:id/confirm', requireAuth, (req: Request, res: Response) => {
  if (!requireAccountsAccess(req, res)) return;

  const paymentId = Number(req.params.id);
  const { action, notes } = (req.body ?? {}) as { action?: string; notes?: string };
  const cleanAction = (action ?? 'confirm').trim().toLowerCase();
  if (!['confirm', 'flag', 'reopen'].includes(cleanAction)) {
    res.status(400).json({ error: 'Action must be confirm, flag, or reopen.' });
    return;
  }
  const cleanNotes = (notes ?? '').trim().slice(0, 260);

  const existing = db
    .prepare(
      `SELECT mp.*, m.location_id, m.full_name as member_name, m.email as member_email, m.phone as member_phone, m.subscription_end
       FROM member_payments mp
       JOIN members m ON m.id = mp.member_id
       WHERE mp.id = ?`
    )
    .get(paymentId) as
    | {
        id: number;
        member_id: number;
        receipt_number: string;
        payment_method: 'bank_transfer' | 'pos_card';
        bank_transfer_last6: string;
        pos_serial_code: string;
        amount_ngn: number;
        amount_cents: number;
        location_id: number;
        member_name: string;
        member_email: string;
        member_phone: string;
        subscription_end: string;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Payment alert record not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({
      error: 'Forbidden: Payment alert belongs to a gym branch outside your scope.',
    });
    return;
  }

  const nextStatus =
    cleanAction === 'confirm'
      ? 'confirmed'
      : cleanAction === 'flag'
        ? 'flagged'
        : 'pending_confirmation';
  const nowIso = new Date().toISOString();

  db.transaction(() => {
    db.prepare(
      `UPDATE member_payments
       SET confirmation_status = ?,
           confirmed_by = ?,
           confirmed_at = ?,
           accountant_notes = ?
       WHERE id = ?`
    ).run(
      nextStatus,
      nextStatus === 'pending_confirmation' ? null : req.auth!.email,
      nextStatus === 'pending_confirmation' ? null : nowIso,
      cleanNotes,
      paymentId
    );

    const refLabel =
      existing.payment_method === 'bank_transfer'
        ? `Bank Transfer (Last 6: ${existing.bank_transfer_last6})`
        : `POS Card (Serial: ${existing.pos_serial_code})`;

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, ?, 'accounts.confirm_payment', 'GRANTED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      `PATCH /api/accounts/payments/${paymentId}/confirm`,
      `${nextStatus.toUpperCase()} payment alert ${existing.receipt_number} (${refLabel}) for ${existing.member_name}.${cleanNotes ? ` Note: ${cleanNotes}` : ''}`
    );

    if (nextStatus === 'confirmed') {
      const daysRem = Math.max(0, daysUntilDate(existing.subscription_end));
      db.prepare(
        `INSERT INTO notification_queue (
          member_id, recipient_email, notification_type, days_remaining,
          subject, body_preview, dispatch_status, scheduled_for, sent_at
        ) VALUES (?, ?, 'payment_alert_confirmed', ?, ?, ?, 'sent', ?, ?)`
      ).run(
        existing.member_id,
        existing.member_email,
        daysRem,
        `Payment Alert Confirmed — Receipt ${existing.receipt_number}`,
        `Accounts team confirmed your ${refLabel} payment of ₦${Math.round(existing.amount_ngn).toLocaleString('en-NG')} ($${(existing.amount_cents / 100).toFixed(2)}). Verified by ${req.auth!.email}.`,
        nowIso,
        nowIso
      );
    }
  })();

  const updated = db
    .prepare(
      `SELECT mp.*,
              m.member_code, m.full_name as member_name, m.email as member_email, m.phone as member_phone,
              m.location_id, l.name as location_name, l.code as location_code
       FROM member_payments mp
       JOIN members m ON m.id = mp.member_id
       JOIN locations l ON l.id = m.location_id
       WHERE mp.id = ?`
    )
    .get(paymentId);

  res.json({ updated: true, payment: updated });
});

// ============================================================================
// 12H. RECREATIONAL BAR & GYM ACCESSORIES / HEALTH PHARMACY API
// ============================================================================
function parseRetailDepartment(raw: string): 'recreational' | 'accessories_health' | null {
  if (raw === 'recreational' || raw === 'accessories_health') return raw;
  return null;
}

function canAccessRetailDepartment(
  roleCode: string,
  dept: 'recreational' | 'accessories_health'
): boolean {
  if (roleCode === 'standard_member') return false;
  if (roleCode === 'recreational_bar_staff') return dept === 'recreational';
  if (roleCode === 'accessories_health_staff') return dept === 'accessories_health';
  return true;
}

function canManageRetailCatalog(
  roleCode: string,
  dept: 'recreational' | 'accessories_health'
): boolean {
  if (roleCode === 'director_admin' || roleCode === 'location_manager') return true;
  if (roleCode === 'recreational_bar_staff' && dept === 'recreational') return true;
  if (roleCode === 'accessories_health_staff' && dept === 'accessories_health') return true;
  return false;
}

function csvSafeCell(val: unknown): string {
  const str = String(val ?? '');
  const guarded = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${guarded.replace(/"/g, '""')}"`;
}

// Lightweight member lookup for Recreational Bar & Accessories/Health POS staff
app.get('/api/retail/members/lookup', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode === 'standard_member') {
    res.status(403).json({ error: 'Forbidden: Staff access required.' });
    return;
  }
  const q = String(req.query.q ?? '').trim();
  const locClause = getAuthorizedLocationClause(req.auth!, 'm.location_id');
  const like = `%${q}%`;
  const rows = db
    .prepare(
      `SELECT m.member_code, m.full_name, m.status, p.name as plan_name, l.name as location_name
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       JOIN locations l ON l.id = m.location_id
       WHERE ${locClause.clause}
         AND (? = '' OR m.full_name LIKE ? OR m.member_code LIKE ?)
       ORDER BY m.full_name ASC
       LIMIT 12`
    )
    .all(...locClause.params, q, like, like);
  res.json({ members: rows });
});

app.get('/api/retail/:department/products', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canAccessRetailDepartment(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: `Forbidden: Your staff account (${req.auth!.roleName}) is not authorized for the ${
        dept === 'recreational' ? 'Recreational Bar' : 'Accessories & Health'
      } portal.`,
    });
    return;
  }

  const locClause = getAuthorizedLocationClause(req.auth!, 'rp.location_id');
  const products = db
    .prepare(
      `SELECT rp.*, l.name as location_name
       FROM retail_products rp
       JOIN locations l ON l.id = rp.location_id
       WHERE rp.department = ? AND ${locClause.clause}
       ORDER BY rp.category ASC, rp.name ASC`
    )
    .all(dept, ...locClause.params) as Array<{
    id: number;
    quantity_on_hand: number;
    reorder_threshold: number;
    unit_price_ngn: number;
    unit_price_cents: number;
    expiry_date: string | null;
  }>;

  const branchClause = getAuthorizedLocationClause(req.auth!, 'id');
  const locations = db
    .prepare(`SELECT id, code, name, city FROM locations WHERE ${branchClause.clause} ORDER BY id ASC`)
    .all(...branchClause.params);

  const todayIso = new Date().toISOString().slice(0, 10);
  const soonIso = new Date(Date.now() + 45 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  let totalUnits = 0;
  let lowStockCount = 0;
  let expiringCount = 0;
  let stockValueNgn = 0;
  let stockValueCents = 0;
  for (const p of products) {
    totalUnits += p.quantity_on_hand;
    if (p.quantity_on_hand <= p.reorder_threshold) lowStockCount += 1;
    if (p.expiry_date && p.expiry_date <= soonIso) expiringCount += 1;
    stockValueNgn += p.quantity_on_hand * p.unit_price_ngn;
    stockValueCents += p.quantity_on_hand * p.unit_price_cents;
  }

  const canManageCatalog = canManageRetailCatalog(req.auth!.roleCode, dept);

  const categories = db
    .prepare(
      `SELECT rc.id, rc.department, rc.name, rc.created_by,
              COUNT(rp.id) as productCount
       FROM retail_categories rc
       LEFT JOIN retail_products rp
         ON rp.department = rc.department AND rp.category = rc.name
       WHERE rc.department = ?
       GROUP BY rc.id
       ORDER BY rc.id ASC`
    )
    .all(dept);

  res.json({
    department: dept,
    todayDate: todayIso,
    canManageCatalog,
    categories,
    products,
    locations,
    summary: {
      totalSkus: products.length,
      totalUnits,
      lowStockCount,
      expiringCount,
      stockValueNgn,
      stockValueCents,
    },
  });
});

// ============================================================================
// STAFF +/- CATEGORIES MANAGEMENT (Per Department)
// ============================================================================
app.get('/api/retail/:department/categories', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canAccessRetailDepartment(req.auth!.roleCode, dept)) {
    res.status(403).json({ error: 'Forbidden: Unauthorized department.' });
    return;
  }
  const categories = db
    .prepare(
      `SELECT rc.id, rc.department, rc.name, rc.created_by,
              COUNT(rp.id) as productCount
       FROM retail_categories rc
       LEFT JOIN retail_products rp
         ON rp.department = rc.department AND rp.category = rc.name
       WHERE rc.department = ?
       GROUP BY rc.id
       ORDER BY rc.id ASC`
    )
    .all(dept);
  res.json({ categories });
});

app.post('/api/retail/:department/categories', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: 'Forbidden: Only authorized department staff or managers can create categories.',
    });
    return;
  }
  const rawName = String((req.body as { name?: string })?.name ?? '').trim();
  if (rawName.length < 2 || rawName.length > 60) {
    res.status(400).json({ error: 'Category name must be between 2 and 60 characters.' });
    return;
  }
  const duplicate = db
    .prepare('SELECT id FROM retail_categories WHERE department = ? AND LOWER(name) = LOWER(?)')
    .get(dept, rawName) as { id: number } | undefined;
  if (duplicate) {
    res.status(409).json({ error: `Category '${rawName}' already exists in this department.` });
    return;
  }

  const ins = db
    .prepare('INSERT INTO retail_categories (department, name, created_by) VALUES (?, ?, ?)')
    .run(dept, rawName, req.auth!.fullName);

  const created = db
    .prepare(
      `SELECT id, department, name, created_by, 0 as productCount
       FROM retail_categories WHERE id = ?`
    )
    .get(Number(ins.lastInsertRowid));
  res.status(201).json({ category: created });
});

app.delete('/api/retail/:department/categories/:id', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: 'Forbidden: Only authorized department staff or managers can remove categories.',
    });
    return;
  }
  const catId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, name FROM retail_categories WHERE id = ? AND department = ?')
    .get(catId, dept) as { id: number; name: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }

  const totalCats = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM retail_categories WHERE department = ?')
      .get(dept) as { cnt: number }
  ).cnt;
  if (totalCats <= 1) {
    res.status(409).json({ error: 'At least one category must remain active in this department.' });
    return;
  }

  const inUseCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM retail_products WHERE department = ? AND category = ?')
      .get(dept, existing.name) as { cnt: number }
  ).cnt;
  if (inUseCount > 0) {
    res.status(409).json({
      error: `Cannot remove '${existing.name}' while ${inUseCount} product(s) are assigned to it. Reassign or remove those items first.`,
    });
    return;
  }

  db.prepare('DELETE FROM retail_categories WHERE id = ? AND department = ?').run(catId, dept);
  res.json({ deletedId: catId, deletedName: existing.name });
});

// ============================================================================
// .XLS TEMPLATE DOWNLOAD & BULK UPLOAD (Drinks, Snacks, Accessories & Health)
// ============================================================================
app.get('/api/retail/bulk-template-all.xls', requireAuth, (req: Request, res: Response) => {
  if (
    req.auth!.roleCode !== 'director_admin' &&
    req.auth!.roleCode !== 'location_manager' &&
    req.auth!.roleCode !== 'recreational_bar_staff' &&
    req.auth!.roleCode !== 'accessories_health_staff'
  ) {
    res.status(403).json({ error: 'Forbidden: Staff authorization required.' });
    return;
  }

  const firstBranch = db
    .prepare('SELECT code FROM locations ORDER BY id ASC LIMIT 1')
    .get() as { code: string } | undefined;
  const recCats = (
    db
      .prepare("SELECT name FROM retail_categories WHERE department = 'recreational' ORDER BY id ASC")
      .all() as Array<{ name: string }>
  ).map((c) => c.name);
  const hltCats = (
    db
      .prepare("SELECT name FROM retail_categories WHERE department = 'accessories_health' ORDER BY id ASC")
      .all() as Array<{ name: string }>
  ).map((c) => c.name);

  const xlsXml = generateDepartmentXlsWorkbook(
    'combined',
    firstBranch?.code || 'DTN-01',
    recCats,
    hltCats
  );
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="authshield-drinks-snacks-accessories-template.xls"'
  );
  res.send(xlsXml);
});

app.get('/api/retail/:department/bulk-template.xls', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({ error: 'Forbidden: Unauthorized department.' });
    return;
  }

  const branchClause = getAuthorizedLocationClause(req.auth!, 'id');
  const firstBranch = db
    .prepare(`SELECT code FROM locations WHERE ${branchClause.clause} ORDER BY id ASC LIMIT 1`)
    .get(...branchClause.params) as { code: string } | undefined;

  const recCats = (
    db
      .prepare("SELECT name FROM retail_categories WHERE department = 'recreational' ORDER BY id ASC")
      .all() as Array<{ name: string }>
  ).map((c) => c.name);
  const hltCats = (
    db
      .prepare("SELECT name FROM retail_categories WHERE department = 'accessories_health' ORDER BY id ASC")
      .all() as Array<{ name: string }>
  ).map((c) => c.name);

  const xlsXml = generateDepartmentXlsWorkbook(
    dept,
    firstBranch?.code || 'DTN-01',
    recCats,
    hltCats
  );
  const fname =
    dept === 'recreational'
      ? 'authshield-drinks-snacks-bulk-template.xls'
      : 'authshield-accessories-health-bulk-template.xls';
  res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  res.send(xlsXml);
});

app.post('/api/retail/:department/bulk-upload', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: 'Forbidden: Only authorized department staff or managers can bulk-upload stock.',
    });
    return;
  }

  const body = (req.body ?? {}) as {
    fileName?: string;
    contentBase64?: string;
    locationId?: number;
    updateExistingBySku?: boolean;
  };

  const fileName = String(body.fileName ?? 'upload.xls').trim().slice(0, 120);
  const contentBase64 = String(body.contentBase64 ?? '').trim();
  const updateExistingBySku = body.updateExistingBySku !== false;

  if (!contentBase64) {
    res.status(400).json({ error: 'No spreadsheet file data received.' });
    return;
  }

  let fileBuffer: Buffer;
  try {
    fileBuffer = Buffer.from(contentBase64, 'base64');
  } catch {
    res.status(400).json({ error: 'Invalid base64 spreadsheet payload.' });
    return;
  }

  const branchClause = getAuthorizedLocationClause(req.auth!, 'id');
  const authorizedBranches = db
    .prepare(`SELECT id, code, name FROM locations WHERE ${branchClause.clause} ORDER BY id ASC`)
    .all(...branchClause.params) as Array<{ id: number; code: string; name: string }>;
  if (authorizedBranches.length === 0) {
    res.status(403).json({ error: 'No authorized branch locations available.' });
    return;
  }

  const requestedLocId = Number(body.locationId);
  const defaultBranch =
    authorizedBranches.find((b) => b.id === requestedLocId) ?? authorizedBranches[0];
  const branchByCode = new Map(authorizedBranches.map((b) => [b.code.toUpperCase(), b.id]));

  const defaultCatRow = db
    .prepare('SELECT name FROM retail_categories WHERE department = ? ORDER BY id ASC LIMIT 1')
    .get(dept) as { name: string } | undefined;
  const fallbackCategory =
    defaultCatRow?.name ?? (dept === 'recreational' ? 'Drinks' : 'Gym Accessories');

  let parsed: ReturnType<typeof parseUploadedSpreadsheet>;
  try {
    parsed = parseUploadedSpreadsheet(fileBuffer, fileName, dept, fallbackCategory);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to parse uploaded spreadsheet.',
    });
    return;
  }

  if (parsed.rows.length === 0) {
    res.status(400).json({ error: 'No valid product rows found in the uploaded file.' });
    return;
  }

  const rateRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'ngn_usd_rate'")
    .get() as { value: string } | undefined;
  const fxRate = Math.max(100, Number(rateRow?.value) || 1420);
  const nowIso = new Date().toISOString();
  const prefix = dept === 'recreational' ? 'REC' : 'HLT';

  const existingCats = new Set(
    (
      db
        .prepare('SELECT name FROM retail_categories WHERE department = ?')
        .all(dept) as Array<{ name: string }>
    ).map((c) => c.name.toLowerCase())
  );

  const insCatStmt = db.prepare(
    'INSERT OR IGNORE INTO retail_categories (department, name, created_by) VALUES (?, ?, ?)'
  );
  const findSkuStmt = db.prepare('SELECT id, department FROM retail_products WHERE sku = ?');
  const insProdStmt = db.prepare(
    `INSERT INTO retail_products (
      department, sku, name, category, sub_type, location_id,
      quantity_on_hand, reorder_threshold, unit_price_ngn, unit_price_cents, unit_cost_ngn,
      batch_number, expiry_date, dosage_or_usage, requires_otc_acknowledgement, updated_at
    ) VALUES (?, ?, ?, ?, 'bulk', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const updProdStmt = db.prepare(
    `UPDATE retail_products
     SET name = ?, category = ?, location_id = ?, quantity_on_hand = ?, reorder_threshold = ?,
         unit_price_ngn = ?, unit_price_cents = ?, unit_cost_ngn = ?, batch_number = ?,
         expiry_date = ?, dosage_or_usage = ?, requires_otc_acknowledgement = ?, updated_at = ?
     WHERE id = ? AND department = ?`
  );

  let insertedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const createdCategories: string[] = [];
  const warnings = [...parsed.warnings];

  const tx = db.transaction(() => {
    for (const row of parsed.rows) {
      const targetLocId = row.branchCode
        ? branchByCode.get(row.branchCode) ?? defaultBranch.id
        : defaultBranch.id;

      // Auto-register any new category found in the uploaded sheet
      const catKey = row.category.toLowerCase();
      if (!existingCats.has(catKey)) {
        insCatStmt.run(dept, row.category, req.auth!.fullName);
        existingCats.add(catKey);
        createdCategories.push(row.category);
      }

      const sku = row.sku || `${prefix}-${crypto.randomInt(10000, 99999)}`;
      const priceCents = Math.max(0, Math.round((row.unitPriceNgn / fxRate) * 100));
      const existingProd = findSkuStmt.get(sku) as { id: number; department: string } | undefined;

      if (existingProd) {
        if (existingProd.department !== dept) {
          skippedCount++;
          warnings.push(
            `Row ${row.rowNumber}: SKU '${sku}' belongs to another department — skipped.`
          );
          continue;
        }
        if (updateExistingBySku) {
          updProdStmt.run(
            row.name,
            row.category,
            targetLocId,
            row.quantityOnHand,
            row.reorderThreshold,
            row.unitPriceNgn,
            priceCents,
            row.unitCostNgn,
            row.batchNumber,
            row.expiryDate,
            row.dosageOrUsage,
            row.requiresOtcAcknowledgement ? 1 : 0,
            nowIso,
            existingProd.id,
            dept
          );
          updatedCount++;
        } else {
          skippedCount++;
          warnings.push(`Row ${row.rowNumber}: SKU '${sku}' already exists — skipped.`);
        }
      } else {
        insProdStmt.run(
          dept,
          sku,
          row.name,
          row.category,
          targetLocId,
          row.quantityOnHand,
          row.reorderThreshold,
          row.unitPriceNgn,
          priceCents,
          row.unitCostNgn,
          row.batchNumber,
          row.expiryDate,
          row.dosageOrUsage,
          row.requiresOtcAcknowledgement ? 1 : 0,
          nowIso
        );
        insertedCount++;
      }
    }
  });

  tx();

  res.status(201).json({
    department: dept,
    fileName,
    insertedCount,
    updatedCount,
    skippedCount,
    createdCategories,
    warnings,
  });
});

app.post('/api/retail/:department/products', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: 'Forbidden: Only department staff, Location Managers, or Director Admins can add catalog items.',
    });
    return;
  }

  const {
    sku,
    name,
    category,
    subType,
    locationId,
    quantityOnHand,
    reorderThreshold,
    unitPriceNgn,
    unitCostNgn,
    batchNumber,
    expiryDate,
    dosageOrUsage,
    requiresOtcAcknowledgement,
  } = (req.body ?? {}) as {
    sku?: string;
    name?: string;
    category?: string;
    subType?: string;
    locationId?: number;
    quantityOnHand?: number;
    reorderThreshold?: number;
    unitPriceNgn?: number;
    unitCostNgn?: number;
    batchNumber?: string;
    expiryDate?: string;
    dosageOrUsage?: string;
    requiresOtcAcknowledgement?: boolean;
  };

  const locId = Number(locationId);
  const cleanName = (name ?? '').trim();
  const cleanCategory = (category ?? '').trim();
  if (!cleanName || !cleanCategory || !locId) {
    res.status(400).json({ error: 'Product name, category, and branch location are required.' });
    return;
  }
  if (req.auth!.scopedLocationIds !== 'ALL' && !req.auth!.scopedLocationIds.includes(locId)) {
    res.status(403).json({ error: 'Forbidden: Branch is outside your authorized scope.' });
    return;
  }

  const qty = Math.max(0, Math.round(Number(quantityOnHand ?? 0)));
  const reorder = Math.max(0, Math.round(Number(reorderThreshold ?? 5)));
  const priceNgn = Math.max(0, Math.round(Number(unitPriceNgn ?? 0)));
  const costNgn = Math.max(0, Math.round(Number(unitCostNgn ?? Math.round(priceNgn * 0.55))));
  const rateRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'ngn_usd_rate'")
    .get() as { value: string } | undefined;
  const fxRate = Math.max(100, Number(rateRow?.value) || 1420);
  const priceCents = Math.max(0, Math.round((priceNgn / fxRate) * 100));

  const prefix = dept === 'recreational' ? 'REC' : 'HLT';
  const cleanSku = (sku?.trim() || `${prefix}-${crypto.randomInt(10000, 99999)}`).toUpperCase();
  const cleanExpiry = expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(expiryDate.trim()) ? expiryDate.trim() : null;

  try {
    const inserted = db
      .prepare(
        `INSERT INTO retail_products (
          department, sku, name, category, sub_type, location_id,
          quantity_on_hand, reorder_threshold, unit_price_ngn, unit_price_cents, unit_cost_ngn,
          batch_number, expiry_date, dosage_or_usage, requires_otc_acknowledgement, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        dept,
        cleanSku,
        cleanName,
        cleanCategory,
        (subType ?? 'general').trim(),
        locId,
        qty,
        reorder,
        priceNgn,
        priceCents,
        costNgn,
        (batchNumber ?? '').trim().toUpperCase(),
        cleanExpiry,
        (dosageOrUsage ?? '').trim().slice(0, 260),
        requiresOtcAcknowledgement ? 1 : 0,
        new Date().toISOString()
      );

    const product = db
      .prepare(
        `SELECT rp.*, l.name as location_name
         FROM retail_products rp
         JOIN locations l ON l.id = rp.location_id
         WHERE rp.id = ?`
      )
      .get(Number(inserted.lastInsertRowid));

    res.status(201).json({ product });
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'A product with that SKU already exists.',
    });
  }
});

app.put('/api/retail/:department/products/:id', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: 'Forbidden: Only department staff, Location Managers, or Director Admins can edit products.',
    });
    return;
  }
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM retail_products WHERE id = ? AND department = ?')
    .get(id, dept) as
    | {
        id: number;
        location_id: number;
        name: string;
        category: string;
        quantity_on_hand: number;
        reorder_threshold: number;
        unit_price_ngn: number;
        unit_cost_ngn: number;
        batch_number: string;
        expiry_date: string | null;
        dosage_or_usage: string;
        requires_otc_acknowledgement: number;
      }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({ error: 'Forbidden: Branch is outside your authorized scope.' });
    return;
  }

  const body = (req.body ?? {}) as {
    name?: string;
    category?: string;
    quantityOnHand?: number;
    reorderThreshold?: number;
    unitPriceNgn?: number;
    unitCostNgn?: number;
    batchNumber?: string;
    expiryDate?: string | null;
    dosageOrUsage?: string;
    requiresOtcAcknowledgement?: boolean;
  };

  const nextName = (body.name ?? existing.name).trim();
  const nextCategory = (body.category ?? existing.category).trim();
  if (!nextName || !nextCategory) {
    res.status(400).json({ error: 'Product name and category are required.' });
    return;
  }
  const nextQty =
    body.quantityOnHand !== undefined
      ? Math.max(0, Math.min(100000, Math.round(Number(body.quantityOnHand))))
      : existing.quantity_on_hand;
  const nextReorder =
    body.reorderThreshold !== undefined
      ? Math.max(0, Math.min(10000, Math.round(Number(body.reorderThreshold))))
      : existing.reorder_threshold;
  const nextPriceNgn =
    body.unitPriceNgn !== undefined
      ? Math.max(0, Math.round(Number(body.unitPriceNgn)))
      : existing.unit_price_ngn;
  const nextCostNgn =
    body.unitCostNgn !== undefined
      ? Math.max(0, Math.round(Number(body.unitCostNgn)))
      : existing.unit_cost_ngn;

  const rateRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'ngn_usd_rate'")
    .get() as { value: string } | undefined;
  const fxRate = Math.max(100, Number(rateRow?.value) || 1420);
  const nextPriceCents = Math.max(0, Math.round((nextPriceNgn / fxRate) * 100));

  const nextBatch =
    body.batchNumber !== undefined ? body.batchNumber.trim().toUpperCase() : existing.batch_number;
  const nextExpiry =
    body.expiryDate === '' || body.expiryDate === null
      ? null
      : body.expiryDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(body.expiryDate.trim())
        ? body.expiryDate.trim()
        : existing.expiry_date;
  const nextDosage =
    body.dosageOrUsage !== undefined
      ? body.dosageOrUsage.trim().slice(0, 260)
      : existing.dosage_or_usage;
  const nextOtc =
    body.requiresOtcAcknowledgement !== undefined
      ? body.requiresOtcAcknowledgement
        ? 1
        : 0
      : existing.requires_otc_acknowledgement;

  db.prepare(
    `UPDATE retail_products
     SET name = ?, category = ?, quantity_on_hand = ?, reorder_threshold = ?,
         unit_price_ngn = ?, unit_price_cents = ?, unit_cost_ngn = ?,
         batch_number = ?, expiry_date = ?, dosage_or_usage = ?,
         requires_otc_acknowledgement = ?, updated_at = ?
     WHERE id = ? AND department = ?`
  ).run(
    nextName,
    nextCategory,
    nextQty,
    nextReorder,
    nextPriceNgn,
    nextPriceCents,
    nextCostNgn,
    nextBatch,
    nextExpiry,
    nextDosage,
    nextOtc,
    new Date().toISOString(),
    id,
    dept
  );

  const updated = db
    .prepare(
      `SELECT rp.*, l.name as location_name
       FROM retail_products rp
       JOIN locations l ON l.id = rp.location_id
       WHERE rp.id = ?`
    )
    .get(id);
  res.json({ product: updated });
});

app.patch('/api/retail/:department/products/:id/adjust', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canAccessRetailDepartment(req.auth!.roleCode, dept)) {
    res.status(403).json({ error: 'Forbidden: Stock adjustment requires authorized department staff access.' });
    return;
  }
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as { delta?: number; reorderThreshold?: number };

  const existing = db
    .prepare(
      'SELECT id, location_id, quantity_on_hand, reorder_threshold FROM retail_products WHERE id = ? AND department = ?'
    )
    .get(id, dept) as
    | { id: number; location_id: number; quantity_on_hand: number; reorder_threshold: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({ error: 'Forbidden: Product belongs to an unauthorized branch.' });
    return;
  }

  let nextQty = existing.quantity_on_hand;
  if (body.delta !== undefined) {
    const delta = Math.round(Number(body.delta));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 5000) {
      res.status(400).json({ error: 'Valid non-zero stock delta required.' });
      return;
    }
    nextQty = Math.max(0, existing.quantity_on_hand + delta);
  }

  let nextReorder = existing.reorder_threshold;
  if (body.reorderThreshold !== undefined) {
    const parsedReorder = Math.round(Number(body.reorderThreshold));
    if (!Number.isFinite(parsedReorder) || parsedReorder < 0 || parsedReorder > 10000) {
      res.status(400).json({ error: 'Reorder threshold must be between 0 and 10,000.' });
      return;
    }
    nextReorder = parsedReorder;
  }

  if (body.delta === undefined && body.reorderThreshold === undefined) {
    res.status(400).json({ error: 'Provide delta or reorderThreshold to update stock.' });
    return;
  }

  db.prepare(
    'UPDATE retail_products SET quantity_on_hand = ?, reorder_threshold = ?, updated_at = ? WHERE id = ?'
  ).run(nextQty, nextReorder, new Date().toISOString(), id);
  const updated = db
    .prepare(
      `SELECT rp.*, l.name as location_name
       FROM retail_products rp
       JOIN locations l ON l.id = rp.location_id
       WHERE rp.id = ?`
    )
    .get(id);
  res.json({ product: updated });
});

app.delete('/api/retail/:department/products/:id', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canManageRetailCatalog(req.auth!.roleCode, dept)) {
    res.status(403).json({
      error: 'Forbidden: Only department staff, Location Managers, or Director Admins can remove catalog items.',
    });
    return;
  }
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, location_id FROM retail_products WHERE id = ? AND department = ?')
    .get(id, dept) as { id: number; location_id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(existing.location_id)
  ) {
    res.status(403).json({ error: 'Forbidden: Branch is outside your authorized scope.' });
    return;
  }
  const hasSales = db
    .prepare('SELECT 1 FROM retail_sale_items WHERE product_id = ? LIMIT 1')
    .get(id);
  if (hasSales) {
    res.status(409).json({
      error: 'Cannot delete a product that already appears in historical sales receipts. Adjust stock to 0 instead.',
    });
    return;
  }
  db.prepare('DELETE FROM retail_products WHERE id = ?').run(id);
  res.json({ deleted: true });
});

app.post('/api/retail/:department/sales', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canAccessRetailDepartment(req.auth!.roleCode, dept)) {
    res.status(403).json({ error: 'Forbidden: Authorized department staff access required to record sales.' });
    return;
  }

  const {
    locationId,
    customerName,
    memberCode,
    paymentMethod,
    paymentReference,
    notes,
    items,
  } = (req.body ?? {}) as {
    locationId?: number;
    customerName?: string;
    memberCode?: string;
    paymentMethod?: string;
    paymentReference?: string;
    notes?: string;
    items?: Array<{ productId: number; quantity: number }>;
  };

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Add at least one item to complete the sale.' });
    return;
  }
  if (items.length > 30) {
    res.status(400).json({ error: 'Maximum 30 line items per sales receipt.' });
    return;
  }

  const method: 'cash' | 'bank_transfer' | 'pos_card' =
    paymentMethod === 'bank_transfer' || paymentMethod === 'pos_card' ? paymentMethod : 'cash';
  const cleanRef = (paymentReference ?? '').trim().toUpperCase();

  if (method === 'bank_transfer' && !/^\d{6}$/.test(cleanRef)) {
    res.status(400).json({
      error: 'For Bank Transfer sales, enter the exact last 6 digits of the transfer reference.',
    });
    return;
  }
  if (method === 'pos_card' && !/^[A-Z0-9-]{4,32}$/.test(cleanRef)) {
    res.status(400).json({
      error: 'For POS Card sales, enter the POS receipt serial code (4-32 letters/numbers).',
    });
    return;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  // Merge duplicate productIds in cart
  const qtyByProd = new Map<number, number>();
  for (const line of items) {
    const pid = Number(line.productId);
    const qty = Math.round(Number(line.quantity));
    if (!pid || !Number.isFinite(qty) || qty < 1 || qty > 500) {
      res.status(400).json({ error: 'Each cart line requires a valid product and quantity (1-500).' });
      return;
    }
    qtyByProd.set(pid, (qtyByProd.get(pid) ?? 0) + qty);
  }

  const resolvedLines: Array<{
    productId: number;
    sku: string;
    name: string;
    category: string;
    locationId: number;
    quantity: number;
    unitPriceNgn: number;
    unitPriceCents: number;
    unitCostNgn: number;
    available: number;
  }> = [];

  for (const [pid, qty] of qtyByProd.entries()) {
    const prod = db
      .prepare('SELECT * FROM retail_products WHERE id = ? AND department = ?')
      .get(pid, dept) as
      | {
          id: number;
          sku: string;
          name: string;
          category: string;
          location_id: number;
          quantity_on_hand: number;
          unit_price_ngn: number;
          unit_price_cents: number;
          unit_cost_ngn: number;
          expiry_date: string | null;
        }
      | undefined;
    if (!prod) {
      res.status(404).json({ error: `Product #${pid} not found in this department.` });
      return;
    }
    if (
      req.auth!.scopedLocationIds !== 'ALL' &&
      !req.auth!.scopedLocationIds.includes(prod.location_id)
    ) {
      res.status(403).json({ error: `Forbidden: '${prod.name}' belongs to an unauthorized branch.` });
      return;
    }
    if (prod.expiry_date && prod.expiry_date < todayIso) {
      res.status(400).json({
        error: `Safety Block: '${prod.name}' expired on ${prod.expiry_date} and cannot be sold or dispensed.`,
      });
      return;
    }
    if (prod.quantity_on_hand < qty) {
      res.status(400).json({
        error: `Insufficient stock for '${prod.name}': requested ${qty}, only ${prod.quantity_on_hand} in stock.`,
      });
      return;
    }
    resolvedLines.push({
      productId: prod.id,
      sku: prod.sku,
      name: prod.name,
      category: prod.category,
      locationId: prod.location_id,
      quantity: qty,
      unitPriceNgn: prod.unit_price_ngn,
      unitPriceCents: prod.unit_price_cents,
      unitCostNgn: prod.unit_cost_ngn,
      available: prod.quantity_on_hand,
    });
  }

  const saleLocId = Number(locationId) || resolvedLines[0].locationId;
  if (
    req.auth!.scopedLocationIds !== 'ALL' &&
    !req.auth!.scopedLocationIds.includes(saleLocId)
  ) {
    res.status(403).json({ error: 'Forbidden: Selected branch is outside your authorized scope.' });
    return;
  }

  let subtotalNgn = 0;
  let subtotalCents = 0;
  let totalCostNgn = 0;
  let itemsCount = 0;
  for (const ln of resolvedLines) {
    subtotalNgn += ln.unitPriceNgn * ln.quantity;
    subtotalCents += ln.unitPriceCents * ln.quantity;
    totalCostNgn += ln.unitCostNgn * ln.quantity;
    itemsCount += ln.quantity;
  }

  const rcpPrefix = dept === 'recreational' ? 'KXS-REC' : 'KXS-HLT';
  const receiptNumber = `${rcpPrefix}-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
  const storedRef =
    method === 'bank_transfer'
      ? `TRF-${cleanRef}`
      : method === 'pos_card'
        ? cleanRef
        : cleanRef || 'CASH-COUNTER';

  const createdSale = db.transaction(() => {
    const saleRes = db
      .prepare(
        `INSERT INTO retail_sales (
          receipt_number, department, location_id, customer_name, member_code,
          payment_method, payment_reference, subtotal_ngn, subtotal_cents, total_cost_ngn,
          items_count, sold_by_user_id, sold_by_name, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        receiptNumber,
        dept,
        saleLocId,
        (customerName ?? '').trim() || 'Walk-In Customer',
        (memberCode ?? '').trim().toUpperCase(),
        method,
        storedRef,
        subtotalNgn,
        subtotalCents,
        totalCostNgn,
        itemsCount,
        req.auth!.userId,
        req.auth!.fullName,
        (notes ?? '').trim().slice(0, 260),
        nowIso
      );
    const saleId = Number(saleRes.lastInsertRowid);

    const insLine = db.prepare(
      `INSERT INTO retail_sale_items (
        sale_id, product_id, sku, product_name, category, quantity,
        unit_price_ngn, unit_price_cents, line_total_ngn, line_total_cents, unit_cost_ngn
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const decStock = db.prepare(
      `UPDATE retail_products
       SET quantity_on_hand = quantity_on_hand - ?, updated_at = ?
       WHERE id = ? AND quantity_on_hand >= ?`
    );

    for (const ln of resolvedLines) {
      const upd = decStock.run(ln.quantity, nowIso, ln.productId, ln.quantity);
      if (upd.changes === 0) {
        throw new Error(`Stock changed concurrently for '${ln.name}'. Please retry.`);
      }
      insLine.run(
        saleId,
        ln.productId,
        ln.sku,
        ln.name,
        ln.category,
        ln.quantity,
        ln.unitPriceNgn,
        ln.unitPriceCents,
        ln.unitPriceNgn * ln.quantity,
        ln.unitPriceCents * ln.quantity,
        ln.unitCostNgn
      );
    }

    const saleRow = db
      .prepare(
        `SELECT rs.*, l.name as location_name
         FROM retail_sales rs
         JOIN locations l ON l.id = rs.location_id
         WHERE rs.id = ?`
      )
      .get(saleId) as Record<string, unknown>;
    const saleLines = db
      .prepare('SELECT * FROM retail_sale_items WHERE sale_id = ? ORDER BY id ASC')
      .all(saleId);
    return { ...saleRow, items: saleLines };
  })();

  res.status(201).json({ sale: createdSale });
});

function buildRetailSalesReport(
  req: Request,
  dept: 'recreational' | 'accessories_health',
  rangeParam: string,
  paymentMethodParam = 'all'
) {
  const range: 'today' | '7d' | '30d' | 'all' =
    rangeParam === 'today' || rangeParam === '7d' || rangeParam === '30d' ? rangeParam : 'all';

  let cutoffIso: string | null = null;
  if (range === 'today') {
    cutoffIso = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  } else if (range === '7d') {
    cutoffIso = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  } else if (range === '30d') {
    cutoffIso = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  }

  const methodFilter =
    paymentMethodParam === 'cash' ||
    paymentMethodParam === 'bank_transfer' ||
    paymentMethodParam === 'pos_card'
      ? paymentMethodParam
      : null;

  const locClause = getAuthorizedLocationClause(req.auth!, 'rs.location_id');
  const params: unknown[] = [dept, ...locClause.params];
  const dateFilterSql = cutoffIso ? 'AND rs.created_at >= ?' : '';
  if (cutoffIso) params.push(cutoffIso);
  const methodFilterSql = methodFilter ? 'AND rs.payment_method = ?' : '';
  if (methodFilter) params.push(methodFilter);

  const salesRows = db
    .prepare(
      `SELECT rs.*, l.name as location_name
       FROM retail_sales rs
       JOIN locations l ON l.id = rs.location_id
       WHERE rs.department = ? AND ${locClause.clause} ${dateFilterSql} ${methodFilterSql}
       ORDER BY rs.created_at DESC
       LIMIT 200`
    )
    .all(...params) as Array<{
    id: number;
    receipt_number: string;
    department: 'recreational' | 'accessories_health';
    location_id: number;
    location_name: string;
    customer_name: string;
    member_code: string;
    payment_method: 'cash' | 'bank_transfer' | 'pos_card';
    payment_reference: string;
    subtotal_ngn: number;
    subtotal_cents: number;
    total_cost_ngn: number;
    items_count: number;
    sold_by_name: string;
    notes: string;
    created_at: string;
  }>;

  const saleIds = salesRows.map((s) => s.id);
  const itemsBySaleId = new Map<
    number,
    Array<{
      id: number;
      sale_id: number;
      product_id: number;
      sku: string;
      product_name: string;
      category: string;
      quantity: number;
      unit_price_ngn: number;
      unit_price_cents: number;
      line_total_ngn: number;
      line_total_cents: number;
      unit_cost_ngn: number;
    }>
  >();

  if (saleIds.length > 0) {
    const placeholders = saleIds.map(() => '?').join(',');
    const lineRows = db
      .prepare(`SELECT * FROM retail_sale_items WHERE sale_id IN (${placeholders}) ORDER BY id ASC`)
      .all(...saleIds) as Array<{
      id: number;
      sale_id: number;
      product_id: number;
      sku: string;
      product_name: string;
      category: string;
      quantity: number;
      unit_price_ngn: number;
      unit_price_cents: number;
      line_total_ngn: number;
      line_total_cents: number;
      unit_cost_ngn: number;
    }>;
    for (const ln of lineRows) {
      const arr = itemsBySaleId.get(ln.sale_id) ?? [];
      arr.push(ln);
      itemsBySaleId.set(ln.sale_id, arr);
    }
  }

  let totalRevenueNgn = 0;
  let totalRevenueCents = 0;
  let totalCostNgn = 0;
  let totalUnitsSold = 0;

  const catMap = new Map<
    string,
    { category: string; unitsSold: number; revenueNgn: number; revenueCents: number }
  >();
  const payMap = new Map<
    'cash' | 'bank_transfer' | 'pos_card',
    {
      paymentMethod: 'cash' | 'bank_transfer' | 'pos_card';
      transactions: number;
      revenueNgn: number;
      revenueCents: number;
    }
  >();
  const staffMap = new Map<
    string,
    {
      staffName: string;
      transactions: number;
      unitsSold: number;
      revenueNgn: number;
      revenueCents: number;
    }
  >();
  const topMap = new Map<
    string,
    {
      productName: string;
      sku: string;
      category: string;
      unitsSold: number;
      revenueNgn: number;
      revenueCents: number;
    }
  >();

  const sales = salesRows.map((s) => {
    totalRevenueNgn += s.subtotal_ngn;
    totalRevenueCents += s.subtotal_cents;
    totalCostNgn += s.total_cost_ngn;
    totalUnitsSold += s.items_count;

    const pm = payMap.get(s.payment_method) ?? {
      paymentMethod: s.payment_method,
      transactions: 0,
      revenueNgn: 0,
      revenueCents: 0,
    };
    pm.transactions += 1;
    pm.revenueNgn += s.subtotal_ngn;
    pm.revenueCents += s.subtotal_cents;
    payMap.set(s.payment_method, pm);

    const cashier = s.sold_by_name || 'Staff';
    const st = staffMap.get(cashier) ?? {
      staffName: cashier,
      transactions: 0,
      unitsSold: 0,
      revenueNgn: 0,
      revenueCents: 0,
    };
    st.transactions += 1;
    st.unitsSold += s.items_count;
    st.revenueNgn += s.subtotal_ngn;
    st.revenueCents += s.subtotal_cents;
    staffMap.set(cashier, st);

    const lines = itemsBySaleId.get(s.id) ?? [];
    for (const ln of lines) {
      const cat = catMap.get(ln.category) ?? {
        category: ln.category,
        unitsSold: 0,
        revenueNgn: 0,
        revenueCents: 0,
      };
      cat.unitsSold += ln.quantity;
      cat.revenueNgn += ln.line_total_ngn;
      cat.revenueCents += ln.line_total_cents;
      catMap.set(ln.category, cat);

      const tp = topMap.get(ln.sku) ?? {
        productName: ln.product_name,
        sku: ln.sku,
        category: ln.category,
        unitsSold: 0,
        revenueNgn: 0,
        revenueCents: 0,
      };
      tp.unitsSold += ln.quantity;
      tp.revenueNgn += ln.line_total_ngn;
      tp.revenueCents += ln.line_total_cents;
      topMap.set(ln.sku, tp);
    }

    return { ...s, items: lines };
  });

  const transactionCount = sales.length;
  const grossProfitNgn = totalRevenueNgn - totalCostNgn;
  const grossMarginPct =
    totalRevenueNgn > 0 ? Number(((grossProfitNgn / totalRevenueNgn) * 100).toFixed(1)) : 0;

  return {
    department: dept,
    range,
    summary: {
      totalRevenueNgn,
      totalRevenueCents,
      totalCostNgn,
      grossProfitNgn,
      grossMarginPct,
      transactionCount,
      totalUnitsSold,
      averageOrderNgn: transactionCount > 0 ? Math.round(totalRevenueNgn / transactionCount) : 0,
    },
    byCategory: Array.from(catMap.values()).sort((a, b) => b.revenueNgn - a.revenueNgn),
    byPaymentMethod: Array.from(payMap.values()).sort((a, b) => b.revenueNgn - a.revenueNgn),
    byStaff: Array.from(staffMap.values()).sort((a, b) => b.revenueNgn - a.revenueNgn),
    topProducts: Array.from(topMap.values())
      .sort((a, b) => b.revenueNgn - a.revenueNgn)
      .slice(0, 10),
    sales,
  };
}

app.get('/api/retail/:department/sales-report', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canAccessRetailDepartment(req.auth!.roleCode, dept)) {
    res.status(403).json({ error: 'Forbidden: Sales reports require authorized department staff access.' });
    return;
  }
  const report = buildRetailSalesReport(
    req,
    dept,
    String(req.query.range ?? 'all'),
    String(req.query.paymentMethod ?? 'all')
  );
  res.json(report);
});

app.get('/api/retail/:department/sales-report.csv', requireAuth, (req: Request, res: Response) => {
  const dept = parseRetailDepartment(req.params.department);
  if (!dept) {
    res.status(400).json({ error: 'Invalid retail department.' });
    return;
  }
  if (!canAccessRetailDepartment(req.auth!.roleCode, dept)) {
    res.status(403).json({ error: 'Forbidden: Sales report export requires authorized department staff access.' });
    return;
  }
  const report = buildRetailSalesReport(
    req,
    dept,
    String(req.query.range ?? 'all'),
    String(req.query.paymentMethod ?? 'all')
  );
  const headers = [
    'Receipt Number',
    'Timestamp',
    'Branch',
    'Customer',
    'Member Code',
    'Payment Method',
    'Payment Reference',
    'Items Summary',
    'Units',
    'Total NGN',
    'Total USD',
    'Gross Profit NGN',
    'Sold By',
  ];
  const lines = [headers.map(csvSafeCell).join(',')];
  for (const s of report.sales) {
    const itemsSummary = s.items.map((i) => `${i.product_name} x${i.quantity}`).join('; ');
    lines.push(
      [
        s.receipt_number,
        s.created_at,
        s.location_name,
        s.customer_name,
        s.member_code,
        s.payment_method,
        s.payment_reference,
        itemsSummary,
        s.items_count,
        s.subtotal_ngn,
        (s.subtotal_cents / 100).toFixed(2),
        s.subtotal_ngn - s.total_cost_ngn,
        s.sold_by_name,
      ]
        .map(csvSafeCell)
        .join(',')
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="authshield-${dept}-sales-${report.range}.csv"`
  );
  res.send(lines.join('\n'));
});

// ============================================================================
// 12E. COMMERCIAL ONE-FILE INSTALLER & LICENSE WIZARD (Director + Manager RBAC)
// ============================================================================
const ALLOWED_INSTALLER_PLATFORMS = new Set<InstallerPlatform>([
  'windows_exe',
  'windows',
  'unix',
  'inno_script',
  'commercial_bundle',
]);
const ALLOWED_LICENSE_TIERS = new Set<LicenseTierOption>([
  'Trial',
  'Basic',
  'Standard',
  'Professional',
  'Enterprise',
]);
const ALLOWED_PLAN_CODES = new Set<CommercialPlanCode>(['TRAL', 'BASC', 'STND', 'PROF', 'ENTR']);

function sanitizeCommercialInstallDir(raw: unknown, platform: InstallerPlatform): string | null {
  const defaultDir =
    platform === 'unix'
      ? '/opt/kaylixsoft/authshield'
      : 'C:\\Program Files\\KaylixSoft\\AuthShield';
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultDir;
  }
  const value = String(raw).trim();
  if (value.length < 2 || value.length > 160) return null;
  if (value.includes('..')) return null;
  if (!/^[A-Za-z0-9_:\\/.\- ]+$/.test(value)) return null;
  return value;
}

function getActiveCommercialLicense() {
  return db
    .prepare(
      `SELECT * FROM software_licenses
       WHERE status = 'active'
       ORDER BY id DESC LIMIT 1`
    )
    .get() as
    | {
        id: number;
        hardware_id: string;
        license_mode: 'existing' | 'new_key' | 'trial';
        plan_code: CommercialPlanCode;
        plan_name: string;
        license_key: string;
        business_name: string;
        contact_name: string;
        phone: string;
        email: string;
        branch_city: string;
        hq_network_id: string;
        install_dir: string;
        service_port: number;
        eula_accepted_at: string;
        activated_at: string;
        expires_at: string | null;
        status: string;
      }
    | undefined;
}

app.get('/api/installer/license', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const hardwareIdentity = detectPcHardwareIdentity();
  const hardwareId = hardwareIdentity.hardwareId;
  const orgRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'organization_name'")
    .get() as { value: string } | undefined;
  const orgName = orgRow?.value?.trim() || 'KaylixSoft Fitness Group';
  const existingLicense = getActiveCommercialLicense() ?? null;

  res.json({
    appVersion: COMMERCIAL_APP_VERSION,
    publisherName: KAYLIX_PUBLISHER_NAME,
    publisherPhone: KAYLIX_PUBLISHER_PHONE,
    publisherUrl: KAYLIX_PUBLISHER_URL,
    organizationName: orgName,
    hardwareId,
    hardwareIdentity,
    registryUrl: getConfiguredRegistryUrl(),
    fraudLock: getLocalPcFraudLock(),
    defaultInstallDir: 'C:\\Program Files\\KaylixSoft\\AuthShield',
    existingLicense,
    plans: COMMERCIAL_PLANS,
    eulaText: COMMERCIAL_EULA_TEXT,
    prerequisites: INSTALLER_PREREQUISITES,
  });
});

app.post('/api/installer/license/activate', requireAuth, async (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const body = (req.body ?? {}) as Record<string, unknown>;
  const eulaAccepted = body.eulaAccepted === true;
  if (!eulaAccepted) {
    res.status(400).json({ error: 'You must accept the License Agreement & Warranty first.' });
    return;
  }

  const licenseMode = String(body.licenseMode ?? 'trial') as 'existing' | 'new_key' | 'trial';
  if (!['existing', 'new_key', 'trial'].includes(licenseMode)) {
    res.status(400).json({ error: 'Invalid license mode.' });
    return;
  }

  const hardwareId = computeSystemHardwareId();
  const existing = getActiveCommercialLicense();

  if (licenseMode === 'existing') {
    if (!existing) {
      res.status(400).json({
        error: 'No existing installed license detected. Choose New License Key or 14-Day Free Trial.',
      });
      return;
    }
    res.json({ activated: true, license: existing });
    return;
  }

  const businessName = String(body.businessName ?? '').trim().slice(0, 120);
  const contactName = String(body.contactName ?? '').trim().slice(0, 100);
  const phone = String(body.phone ?? '').trim().slice(0, 32);
  const email = String(body.email ?? '').trim().slice(0, 100);
  const branchCity = String(body.branchCity ?? '').trim().slice(0, 80);
  const hqNetworkId = String(body.hqNetworkId ?? '').trim().toUpperCase().slice(0, 48);

  if (!businessName) {
    res.status(400).json({ error: 'Gym / Fitness Center Business Name is required.' });
    return;
  }

  const parsedPort = Number(body.port ?? 3000);
  if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
    res.status(400).json({ error: 'Service port must be between 1024 and 65535.' });
    return;
  }

  const installDir = sanitizeCommercialInstallDir(body.installDir, 'windows');
  if (!installDir) {
    res.status(400).json({ error: 'Invalid installation directory path.' });
    return;
  }

  let planCode: CommercialPlanCode = 'TRAL';
  let licenseKey = '';
  let expiresAt: string | null = null;
  let matchedIssuedId: number | null = null;
  let resolvedHqNetworkId = hqNetworkId;

  if (licenseMode === 'trial') {
    planCode = 'TRAL';
    licenseKey = `TRAL-${hardwareId.slice(7)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  } else {
    const rawKey = String(body.licenseKey ?? '').trim().toUpperCase();
    const rawPlan = String(body.planCode ?? 'PROF').toUpperCase() as CommercialPlanCode;
    if (!rawKey && !hqNetworkId) {
      res.status(400).json({
        error: 'Enter a Commercial License Key (e.g. PROF-8F4K9-2M7P3-1Y-A7F1) or HQ Master Network ID.',
      });
      return;
    }
    if (rawKey && !/^[A-Z0-9-]{8,48}$/.test(rawKey)) {
      res.status(400).json({
        error: 'License key must be 8–48 uppercase alphanumeric characters and hyphens.',
      });
      return;
    }

    // Verify key against KaylixSoft License Website & local authoritative issued_licenses registry
    const registryCheck = await verifyPcLicenseAgainstWebsite({
      licenseKey: rawKey || hqNetworkId,
      bindOnFirstActivation: true,
      clientIp: req.ip || req.socket.remoteAddress || 'local',
    });

    if (registryCheck.blockPc) {
      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (?, ?, ?, 'POST /api/installer/license/activate', 'installer.distribute', 'DENIED', ?)`
      ).run(
        req.auth!.userId,
        req.auth!.email,
        req.auth!.roleCode,
        JSON.stringify({
          fraudBlocked: true,
          verdict: registryCheck.verdict,
          licenseKey: rawKey || hqNetworkId,
          incomingHardwareId: hardwareId,
          registeredHardwareId: registryCheck.registeredHardwareId,
          incidentCode: registryCheck.fraudBlock?.incident_code,
        })
      );
      res.status(423).json({
        error: registryCheck.message,
        code: 'PC_BLOCKED_FOR_FRAUD',
        fraudLock: getLocalPcFraudLock(),
        registryCheck,
      });
      return;
    }

    if (registryCheck.verdict === 'revoked' || registryCheck.verdict === 'expired') {
      res.status(403).json({ error: registryCheck.message });
      return;
    }

    const issuedRecord = (rawKey
      ? db.prepare('SELECT * FROM issued_licenses WHERE license_key = ?').get(rawKey)
      : db.prepare('SELECT * FROM issued_licenses WHERE hq_network_id = ?').get(hqNetworkId)) as
      | {
          id: number;
          license_key: string;
          hq_network_id: string;
          plan_code: CommercialPlanCode;
          hardware_id: string;
          status: string;
          expires_at: string | null;
        }
      | undefined;

    if (issuedRecord) {
      matchedIssuedId = issuedRecord.id;
      planCode = issuedRecord.plan_code;
      licenseKey = issuedRecord.license_key;
      expiresAt = issuedRecord.expires_at;
      if (!resolvedHqNetworkId && issuedRecord.hq_network_id) {
        resolvedHqNetworkId = issuedRecord.hq_network_id;
      }
    } else {
      const prefixMatch = rawKey.match(/^(TRAL|BASC|STND|PROF|ENTR)-/);
      if (prefixMatch && ALLOWED_PLAN_CODES.has(prefixMatch[1] as CommercialPlanCode)) {
        planCode = prefixMatch[1] as CommercialPlanCode;
      } else if (ALLOWED_PLAN_CODES.has(rawPlan)) {
        planCode = rawPlan;
      } else {
        planCode = 'PROF';
      }
      licenseKey = rawKey || hqNetworkId;
    }
  }

  const planSpec = COMMERCIAL_PLANS.find((p) => p.code === planCode) ?? COMMERCIAL_PLANS[3];
  const nowIso = new Date().toISOString();

  db.prepare("UPDATE software_licenses SET status = 'reset' WHERE status = 'active'").run();
  const inserted = db
    .prepare(
      `INSERT INTO software_licenses (
        hardware_id, license_mode, plan_code, plan_name, license_key,
        business_name, contact_name, phone, email, branch_city, hq_network_id,
        install_dir, service_port, eula_accepted_at, activated_at, expires_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
    )
    .run(
      hardwareId,
      licenseMode,
      planCode,
      planSpec.name,
      licenseKey,
      businessName,
      contactName,
      phone,
      email,
      branchCity,
      resolvedHqNetworkId,
      installDir,
      parsedPort,
      nowIso,
      nowIso,
      expiresAt
    );

  if (matchedIssuedId) {
    db.prepare(
      `UPDATE issued_licenses
       SET status = 'activated', activated_at = ?, activated_hardware_id = ?
       WHERE id = ?`
    ).run(nowIso, hardwareId, matchedIssuedId);
  }

  const saved = db
    .prepare('SELECT * FROM software_licenses WHERE id = ?')
    .get(Number(inserted.lastInsertRowid));

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/installer/license/activate', 'installer.distribute', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    JSON.stringify({ licenseMode, planCode, businessName, hardwareId, matchedIssuedId })
  );

  res.status(201).json({ activated: true, license: saved });
});

app.post('/api/installer/license/reset', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  db.prepare("UPDATE software_licenses SET status = 'reset' WHERE status = 'active'").run();
  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/installer/license/reset', 'installer.distribute', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    'Reset active commercial software license installation state.'
  );

  res.json({ reset: true });
});

app.get('/api/installer/manifest', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const orgRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'organization_name'")
    .get() as { value: string } | undefined;
  const orgName = orgRow?.value?.trim() || 'KaylixSoft Fitness Group';
  const hasCompiledDist = fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));
  const activeLicense = getActiveCommercialLicense() ?? null;

  const myAppFolder = inspectMyAppDistributionFolder(process.cwd());

  res.json({
    appVersion: COMMERCIAL_APP_VERSION,
    organizationName: orgName,
    hardwareId: computeSystemHardwareId(),
    activeLicense,
    hasCompiledDist,
    myAppFolder,
    prerequisites: INSTALLER_PREREQUISITES,
    plans: getLiveCommercialPlans(),
    platforms: [
      {
        id: 'windows_exe',
        label: 'Windows 10 / 11 Native PE32+ Commercial Setup (.exe)',
        filename: COMMERCIAL_EXE_FILENAME,
        defaultInstallDir: 'C:\\Program Files\\KaylixSoft\\AuthShield',
        description:
          'Single native Windows x86-64 PE32+ self-extracting Setup Application with UAC Administrator manifest, latest pre-compiled dist/ production build, interactive 4-step KaylixSoft WPF Setup Wizard, and automatic HTTPS prerequisite downloads.',
      },
      {
        id: 'commercial_bundle',
        label: 'final_app Commercial Setup Distribution Package (.zip)',
        filename: `KaylixSoft_AuthShieldTM_PRO_${COMMERCIAL_SETUP_RELEASE}_FinalApp.zip`,
        defaultInstallDir: 'C:\\Program Files\\KaylixSoft\\AuthShield',
        description:
          `Clean commercial final_app distribution archive containing ${COMMERCIAL_EXE_FILENAME} (PE32+ validated) and accompanying Readme.txt ready for client distribution.`,
      },
      {
        id: 'windows',
        label: 'Windows 10 / 11 Script Launcher Fallback (.cmd)',
        filename: `KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_${COMMERCIAL_APP_VERSION}_SETUP.cmd`,
        defaultInstallDir: 'C:\\Program Files\\KaylixSoft\\AuthShield',
        description:
          'Self-extracting command script launcher with the same 4-step Windows GUI wizard and automatic HTTPS prerequisite downloads.',
      },
      {
        id: 'unix',
        label: 'macOS & Linux Commercial One-File Setup (.sh)',
        filename: `AuthShield-KaylixSoft-Setup-v${COMMERCIAL_APP_VERSION}.sh`,
        defaultInstallDir: '/opt/kaylixsoft/authshield',
        description:
          'Single self-extracting bash installer. Automatically downloads missing system libraries, Node.js 22 LTS (Homebrew/NodeSource/tarball), optional ngrok v3, and npm runtime packages.',
      },
      {
        id: 'inno_script',
        label: 'Inno Setup 6 Signed .EXE Compiler Script (.iss)',
        filename: `AuthShield-Setup-v${COMMERCIAL_APP_VERSION}.iss`,
        defaultInstallDir: 'C:\\Program Files\\KaylixSoft\\AuthShield',
        description:
          'Commercial Inno Setup 6 project script to compile a Windows code-signed .EXE wizard.',
      },
    ],
  });
});

app.post('/api/installer/build-myapp', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawTier = String(body.licenseTier ?? 'Professional') as LicenseTierOption;
  if (!ALLOWED_LICENSE_TIERS.has(rawTier)) {
    res.status(400).json({ error: 'Invalid licenseTier.' });
    return;
  }
  const parsedPort = Number(body.port ?? 3000);
  if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
    res.status(400).json({ error: 'Server port must be between 1024 and 65535.' });
    return;
  }
  const installDir = sanitizeCommercialInstallDir(body.installDir, 'windows');
  if (!installDir) {
    res.status(400).json({ error: 'Invalid Windows installation directory path.' });
    return;
  }

  const includeNgrok = body.includeNgrok !== false;
  const includeKioskShortcut = body.includeKioskShortcut !== false;
  const activeLicense = getActiveCommercialLicense();
  const orgRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'organization_name'")
    .get() as { value: string } | undefined;
  const organizationName =
    activeLicense?.business_name?.trim() ||
    orgRow?.value?.trim() ||
    'KaylixSoft Fitness Group';

  try {
    const result = buildMyAppDistributionFolder(process.cwd(), {
      licenseTier: rawTier,
      port: parsedPort,
      installDir,
      organizationName,
      includeNgrok,
      includeKioskShortcut,
      appVersion: COMMERCIAL_APP_VERSION,
      licenseRegistration: activeLicense
        ? {
            licenseMode: activeLicense.license_mode,
            planCode: activeLicense.plan_code,
            licenseKey: activeLicense.license_key,
            businessName: activeLicense.business_name,
            contactName: activeLicense.contact_name,
            phone: activeLicense.phone,
            email: activeLicense.email,
            hqNetworkId: activeLicense.hq_network_id,
          }
        : undefined,
    });

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, 'POST /api/installer/build-myapp', 'installer.distribute', 'ALLOWED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      JSON.stringify({
        folderPath: result.folderPath,
        artifactCount: result.artifacts.length,
        licenseTier: rawTier,
        port: parsedPort,
      })
    );

    res.status(201).json({ built: true, result });
  } catch (err) {
    console.error('MyApp distribution build failed:', err);
    res.status(500).json({ error: 'Unable to build commercial setup files into MyApp folder.' });
  }
});

app.post('/api/installer/download', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawPlatform = String(body.platform ?? 'commercial_bundle') as InstallerPlatform;
  if (!ALLOWED_INSTALLER_PLATFORMS.has(rawPlatform)) {
    res.status(400).json({
      error:
        'Invalid installer platform. Use windows_exe, commercial_bundle, windows, unix, or inno_script.',
    });
    return;
  }

  const rawTier = String(body.licenseTier ?? 'Professional') as LicenseTierOption;
  if (!ALLOWED_LICENSE_TIERS.has(rawTier)) {
    res.status(400).json({
      error: 'Invalid licenseTier. Use Trial, Basic, Standard, Professional, or Enterprise.',
    });
    return;
  }

  const parsedPort = Number(body.port ?? 3000);
  if (!Number.isInteger(parsedPort) || parsedPort < 1024 || parsedPort > 65535) {
    res.status(400).json({ error: 'Server port must be an integer between 1024 and 65535.' });
    return;
  }

  const installDir = sanitizeCommercialInstallDir(body.installDir, rawPlatform);
  if (!installDir) {
    res.status(400).json({
      error:
        'Invalid install directory path. Use alphanumeric path characters only without parent traversal (..).',
    });
    return;
  }

  const includeNgrok = body.includeNgrok !== false;
  const includeKioskShortcut = body.includeKioskShortcut !== false;

  const activeLicense = getActiveCommercialLicense();
  const orgRow = db
    .prepare("SELECT value FROM system_settings WHERE key = 'organization_name'")
    .get() as { value: string } | undefined;
  const organizationName =
    activeLicense?.business_name?.trim() ||
    orgRow?.value?.trim() ||
    'KaylixSoft Fitness Group';

  try {
    const pkg = generateCommercialInstallerPackage(process.cwd(), {
      platform: rawPlatform,
      licenseTier: rawTier,
      port: parsedPort,
      installDir,
      organizationName,
      includeNgrok,
      includeKioskShortcut,
      appVersion: COMMERCIAL_APP_VERSION,
      licenseRegistration: activeLicense
        ? {
            licenseMode: activeLicense.license_mode,
            planCode: activeLicense.plan_code,
            licenseKey: activeLicense.license_key,
            businessName: activeLicense.business_name,
            contactName: activeLicense.contact_name,
            phone: activeLicense.phone,
            email: activeLicense.email,
            hqNetworkId: activeLicense.hq_network_id,
          }
        : undefined,
    });

    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      'POST /api/installer/download',
      'installer.distribute',
      'ALLOWED',
      JSON.stringify({
        platform: rawPlatform,
        licenseTier: rawTier,
        port: parsedPort,
        includeNgrok,
        includeKioskShortcut,
        filename: pkg.filename,
        sha256: pkg.sha256,
        bundledFilesCount: pkg.bundledFilesCount,
      })
    );

    res.setHeader('Content-Type', pkg.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${pkg.filename}"`);
    res.setHeader('X-AuthShield-SHA256', pkg.sha256);
    res.setHeader('X-AuthShield-Bundled-Files', String(pkg.bundledFilesCount));
    res.setHeader('X-AuthShield-Payload-Bytes', String(pkg.payloadZipBytes));
    res.setHeader('X-AuthShield-Has-Dist', pkg.hasCompiledDist ? 'true' : 'false');
    if (pkg.pe32Validation) {
      res.setHeader('X-AuthShield-PE32-Valid', pkg.pe32Validation.valid ? 'true' : 'false');
      res.setHeader('X-AuthShield-PE32-Checksum', pkg.pe32Validation.checksumStored);
    }
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Disposition, X-AuthShield-SHA256, X-AuthShield-Bundled-Files, X-AuthShield-Payload-Bytes, X-AuthShield-Has-Dist, X-AuthShield-PE32-Valid, X-AuthShield-PE32-Checksum'
    );
    res.send(pkg.buffer);
  } catch (err) {
    console.error('Commercial installer generation failed:', err);
    res.status(500).json({ error: 'Unable to assemble commercial one-file setup package.' });
  }
});

// ============================================================================
// 12J. KAYLIXSOFT LICENSE GENERATOR WEBAPP API (/license-generator)
// ============================================================================
interface IssuedLicenseRow {
  id: number;
  license_key: string;
  hq_network_id: string;
  plan_code: CommercialPlanCode;
  plan_name: string;
  duration_days: number;
  is_perpetual: number;
  hardware_id: string;
  business_name: string;
  contact_name: string;
  phone: string;
  email: string;
  branch_city: string;
  max_branches: number;
  max_gates: number;
  max_members: number;
  notes: string;
  signature_hash: string;
  status: 'issued' | 'activated' | 'revoked' | 'expired';
  issued_by: string;
  issued_at: string;
  expires_at: string | null;
  activated_at: string | null;
  activated_hardware_id: string;
}

interface CommercialPlanPricingRow {
  code: CommercialPlanCode;
  name: string;
  tier_label: string;
  monthly_price_ngn: number;
  yearly_price_ngn: number;
  lifetime_price_ngn: number;
  pricing_summary: string;
  capacity_summary: string;
  max_branches: number;
  max_gates_label: string;
  max_members_label: string;
  sort_order: number;
  updated_by: string;
  updated_at: string;
}

interface LicenseGeneratorStaffRow {
  id: number;
  user_id: number | null;
  full_name: string;
  email: string;
  staff_code: string;
  role_label: string;
  can_issue: number;
  can_verify: number;
  can_revoke: number;
  can_view_fraud: number;
  max_plan_code: CommercialPlanCode;
  active: number;
  assigned_by: string;
  created_at: string;
  updated_at: string;
}

const PLAN_TIER_RANK: Record<CommercialPlanCode, number> = {
  TRAL: 1,
  BASC: 2,
  STND: 3,
  PROF: 4,
  ENTR: 5,
};

function formatCompactNaira(amount: number): string {
  if (amount <= 0) return '₦0';
  if (amount >= 1000000) return `₦${amount.toLocaleString('en-NG')}`;
  if (amount >= 100000 && amount % 1000 === 0) return `₦${Math.round(amount / 1000)}k`;
  return `₦${amount.toLocaleString('en-NG')}`;
}

function buildPricingSummary(code: CommercialPlanCode, monthly: number, yearly: number, lifetime: number): string {
  if (code === 'TRAL' && monthly === 0 && yearly === 0 && lifetime === 0) {
    return '14-Day Full Evaluation · ₦0';
  }
  return `₦${monthly.toLocaleString('en-NG')}/mo · ${formatCompactNaira(yearly)}/yr · ${formatCompactNaira(lifetime)} life`;
}

function getLiveCommercialPlans() {
  const rows = db
    .prepare('SELECT * FROM commercial_plan_pricing ORDER BY sort_order ASC')
    .all() as CommercialPlanPricingRow[];

  if (!rows.length) {
    return COMMERCIAL_PLANS.map((p) => ({
      ...p,
      monthlyPriceNgn: 0,
      yearlyPriceNgn: 0,
      lifetimePriceNgn: 0,
      updatedBy: 'System',
      updatedAt: new Date().toISOString(),
    }));
  }

  return rows.map((r) => ({
    code: r.code,
    name: r.name,
    tierLabel: r.tier_label as 'Trial' | 'Basic' | 'Standard' | 'Professional' | 'Enterprise',
    monthlyPriceNgn: r.monthly_price_ngn,
    yearlyPriceNgn: r.yearly_price_ngn,
    lifetimePriceNgn: r.lifetime_price_ngn,
    pricingSummary: r.pricing_summary,
    capacitySummary: r.capacity_summary,
    maxBranches: r.max_branches,
    maxGates: (r.max_gates_label === 'Unlimited' ? 'Unlimited' : Number(r.max_gates_label) || 1) as
      | number
      | 'Unlimited',
    maxMembers: (r.max_members_label === 'Unlimited'
      ? 'Unlimited'
      : Number(r.max_members_label) || 50) as number | 'Unlimited',
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
  }));
}

function getGeneratorAccessForUser(auth: NonNullable<Request['auth']>): {
  allowed: boolean;
  isAdmin: boolean;
  canIssue: boolean;
  canVerify: boolean;
  canRevoke: boolean;
  canViewFraud: boolean;
  canEditPricing: boolean;
  canAssignStaff: boolean;
  maxPlanCode: CommercialPlanCode;
  staffProfile: LicenseGeneratorStaffRow | null;
} {
  if (auth.roleCode === 'director_admin') {
    return {
      allowed: true,
      isAdmin: true,
      canIssue: true,
      canVerify: true,
      canRevoke: true,
      canViewFraud: true,
      canEditPricing: true,
      canAssignStaff: true,
      maxPlanCode: 'ENTR',
      staffProfile: null,
    };
  }
  const assigned = db
    .prepare(
      `SELECT * FROM license_generator_staff
       WHERE (user_id = ? OR LOWER(email) = LOWER(?)) AND active = 1
       LIMIT 1`
    )
    .get(auth.userId, auth.email) as LicenseGeneratorStaffRow | undefined;

  if (assigned) {
    return {
      allowed: true,
      isAdmin: false,
      canIssue: Boolean(assigned.can_issue),
      canVerify: Boolean(assigned.can_verify),
      canRevoke: Boolean(assigned.can_revoke),
      canViewFraud: Boolean(assigned.can_view_fraud),
      canEditPricing: false,
      canAssignStaff: false,
      maxPlanCode: assigned.max_plan_code,
      staffProfile: assigned,
    };
  }
  if (auth.roleCode === 'location_manager') {
    return {
      allowed: true,
      isAdmin: false,
      canIssue: true,
      canVerify: true,
      canRevoke: true,
      canViewFraud: true,
      canEditPricing: false,
      canAssignStaff: false,
      maxPlanCode: 'ENTR',
      staffProfile: null,
    };
  }
  return {
    allowed: false,
    isAdmin: false,
    canIssue: false,
    canVerify: false,
    canRevoke: false,
    canViewFraud: false,
    canEditPricing: false,
    canAssignStaff: false,
    maxPlanCode: 'TRAL',
    staffProfile: null,
  };
}

// Public Commercial Plans (live DB-backed editable Naira pricing for Product Webpage & Suite)
app.get('/api/public/commercial-plans', (_req: Request, res: Response) => {
  res.json({
    appVersion: COMMERCIAL_APP_VERSION,
    publisher: {
      name: KAYLIX_PUBLISHER_NAME,
      phone: KAYLIX_PUBLISHER_PHONE,
      url: KAYLIX_PUBLISHER_URL,
    },
    plans: getLiveCommercialPlans(),
  });
});

// Public Registration & Deployment Order Submission (from /page-kaylixsoft-authshield-5262 & /software-erp)
app.post('/api/public/product-order', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const organizationName = String(body.organizationName ?? '').trim().slice(0, 140);
  const contactName = String(body.contactName ?? '').trim().slice(0, 100);
  const phone = String(body.phone ?? '').trim().slice(0, 40);
  const email = String(body.email ?? '').trim().slice(0, 120);
  const facilityType = String(body.facilityType ?? 'Gym / Health & Fitness Club').trim().slice(0, 80);
  const city = String(body.city ?? '').trim().slice(0, 80);
  const notes = String(body.notes ?? '').trim().slice(0, 400);
  const productName = String(body.productName ?? 'KaylixSoft AuthShield Gymnastic Pro 3.3.1')
    .trim()
    .slice(0, 120);
  const planCode = String(body.planCode ?? 'PROF').trim().toUpperCase() as CommercialPlanCode;
  const billingCycle = ['monthly', 'yearly', 'lifetime', 'trial'].includes(
    String(body.billingCycle ?? 'yearly').toLowerCase()
  )
    ? String(body.billingCycle ?? 'yearly').toLowerCase()
    : 'yearly';

  if (!organizationName || organizationName.length < 2) {
    return res.status(400).json({ error: 'Please enter your Gym, Studio, or Organization name.' });
  }
  if (!contactName || contactName.length < 2) {
    return res.status(400).json({ error: 'Please enter the Director or Contact person name.' });
  }
  if (!phone || phone.replace(/[^0-9+]/g, '').length < 7) {
    return res.status(400).json({ error: 'Please provide a valid phone or WhatsApp number.' });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const plans = getLiveCommercialPlans();
  const matchedPlan = plans.find((p) => p.code === planCode) ?? plans[3];
  const quotedPriceNgn =
    billingCycle === 'monthly'
      ? matchedPlan.monthlyPriceNgn
      : billingCycle === 'lifetime'
        ? matchedPlan.lifetimePriceNgn
        : billingCycle === 'trial'
          ? 0
          : matchedPlan.yearlyPriceNgn;

  const orderCode = `KXS-ORD-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.floor(
    100 + Math.random() * 900
  )}`;

  db.prepare(
    `INSERT INTO product_order_inquiries (
      order_code, product_name, plan_code, billing_cycle, quoted_price_ngn,
      organization_name, contact_name, phone, email, facility_type, city, notes, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
  ).run(
    orderCode,
    productName,
    matchedPlan.code,
    billingCycle,
    quotedPriceNgn,
    organizationName,
    contactName,
    phone,
    email,
    facilityType,
    city,
    notes
  );

  return res.status(201).json({
    created: true,
    orderCode,
    planCode: matchedPlan.code,
    planName: matchedPlan.name,
    billingCycle,
    quotedPriceNgn,
    message: `Deployment order ${orderCode} received for ${organizationName}. Our Lagos & Abuja engineering desk will contact ${phone} shortly.`,
  });
});

app.get('/api/license-generator/summary', requireAuth, (req: Request, res: Response) => {
  const access = getGeneratorAccessForUser(req.auth!);
  if (!access.allowed) {
    res.status(403).json({
      error:
        'Access denied. Ask the Director Admin to assign your account in /page-kaylixsoft-authshield-5262/admin.',
    });
    return;
  }

  const q = String(req.query.q ?? '').trim().toLowerCase();
  const planFilter = String(req.query.planCode ?? '').trim().toUpperCase();
  const statusFilter = String(req.query.status ?? '').trim().toLowerCase();

  // Auto-mark any expired non-perpetual keys
  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE issued_licenses
     SET status = 'expired'
     WHERE status IN ('issued', 'activated')
       AND is_perpetual = 0
       AND expires_at IS NOT NULL
       AND expires_at < ?`
  ).run(nowIso);

  const allRows = db
    .prepare('SELECT * FROM issued_licenses ORDER BY id DESC LIMIT 500')
    .all() as IssuedLicenseRow[];

  const filtered = allRows.filter((row) => {
    if (planFilter && planFilter !== 'ALL' && row.plan_code !== planFilter) return false;
    if (statusFilter && statusFilter !== 'all' && row.status !== statusFilter) return false;
    if (q) {
      const hay = `${row.license_key} ${row.hq_network_id} ${row.business_name} ${row.contact_name} ${row.email} ${row.phone} ${row.branch_city} ${row.hardware_id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const fraudBlocks = access.canViewFraud ? listFraudBlocks() : [];
  const hardwareIdentity = detectPcHardwareIdentity();
  const assignedStaff = access.isAdmin
    ? (db
        .prepare('SELECT * FROM license_generator_staff ORDER BY active DESC, id ASC')
        .all() as LicenseGeneratorStaffRow[])
    : [];
  const eligibleUsers = access.isAdmin
    ? (db
        .prepare(
          `SELECT u.id, u.full_name, u.email, r.code AS role_code, r.name AS role_name
           FROM users u JOIN roles r ON r.id = u.role_id
           WHERE r.code != 'standard_member' AND u.status = 'active'
           ORDER BY r.hierarchy_level DESC, u.full_name ASC`
        )
        .all() as Array<{
        id: number;
        full_name: string;
        email: string;
        role_code: string;
        role_name: string;
      }>)
    : [];
  const recentOrders = db
    .prepare('SELECT * FROM product_order_inquiries ORDER BY id DESC LIMIT 50')
    .all();

  const stats = {
    totalIssued: allRows.length,
    activatedCount: allRows.filter((r) => r.status === 'activated').length,
    readyCount: allRows.filter((r) => r.status === 'issued').length,
    proEnterpriseCount: allRows.filter((r) => r.plan_code === 'PROF' || r.plan_code === 'ENTR').length,
    revokedCount: allRows.filter((r) => r.status === 'revoked').length,
    expiredCount: allRows.filter((r) => r.status === 'expired').length,
    blockedFraudPcsCount: fraudBlocks.filter((b) => b.status === 'blocked').length,
    assignedStaffCount: assignedStaff.filter((s) => s.active === 1).length,
    pendingOrdersCount: (recentOrders as Array<{ status: string }>).filter((o) => o.status === 'pending').length,
  };

  res.json({
    appVersion: COMMERCIAL_APP_VERSION,
    publisher: {
      name: KAYLIX_PUBLISHER_NAME,
      phone: KAYLIX_PUBLISHER_PHONE,
      url: KAYLIX_PUBLISHER_URL,
    },
    access,
    currentHardwareId: hardwareIdentity.hardwareId,
    hardwareIdentity,
    registryUrl: getConfiguredRegistryUrl(),
    fraudLock: getLocalPcFraudLock(),
    fraudBlocks,
    plans: getLiveCommercialPlans(),
    assignedStaff,
    eligibleUsers,
    recentOrders,
    stats,
    licenses: filtered,
  });
});

app.post('/api/license-generator/generate', requireAuth, (req: Request, res: Response) => {
  const access = getGeneratorAccessForUser(req.auth!);
  if (!access.allowed || !access.canIssue) {
    res.status(403).json({ error: 'Your account is not authorized to issue commercial license keys.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const planCode = String(body.planCode ?? 'PROF').trim().toUpperCase() as CommercialPlanCode;
  if (!ALLOWED_PLAN_CODES.has(planCode)) {
    res.status(400).json({ error: 'Invalid planCode. Use TRAL, BASC, STND, PROF, or ENTR.' });
    return;
  }
  if (!access.isAdmin && PLAN_TIER_RANK[planCode] > PLAN_TIER_RANK[access.maxPlanCode]) {
    res.status(403).json({
      error: `Your staff license desk assignment permits issuing up to ${access.maxPlanCode} plans. Contact the Director Admin for ${planCode} keys.`,
    });
    return;
  }

  const businessName = String(body.businessName ?? '').trim().slice(0, 120);
  if (!businessName) {
    res.status(400).json({ error: 'Gym / Client Business Name is required to issue a license.' });
    return;
  }

  const contactName = String(body.contactName ?? '').trim().slice(0, 100);
  const phone = String(body.phone ?? '').trim().slice(0, 32);
  const email = String(body.email ?? '').trim().slice(0, 100);
  const branchCity = String(body.branchCity ?? '').trim().slice(0, 80);
  const notes = String(body.notes ?? '').trim().slice(0, 300);

  const rawHw = String(body.hardwareId ?? '').trim().toUpperCase().slice(0, 40);
  if (rawHw && !/^[A-Z0-9-]{6,40}$/.test(rawHw)) {
    res.status(400).json({
      error: 'Hardware ID must contain only uppercase letters, numbers, and hyphens (e.g. SYS-HW-A1B2-C3D4).',
    });
    return;
  }

  const isPerpetual = planCode !== 'TRAL' && Boolean(body.isPerpetual);
  const rawDuration = Number(body.durationDays ?? (planCode === 'TRAL' ? 14 : 365));
  const durationDays =
    planCode === 'TRAL'
      ? 14
      : isPerpetual
        ? 0
        : Math.max(1, Math.min(3650, Math.round(Number.isFinite(rawDuration) ? rawDuration : 365)));

  const batchCount = Math.max(1, Math.min(25, Math.round(Number(body.batchCount ?? 1) || 1)));
  if (batchCount > 1 && rawHw) {
    res.status(400).json({
      error: 'Hardware-locked batch generation is limited to 1 key per Hardware ID. Leave Hardware ID blank for multi-key batch generation.',
    });
    return;
  }

  const livePlans = getLiveCommercialPlans();
  const planSpec = livePlans.find((p) => p.code === planCode) ?? livePlans[3];
  const maxBranches = Math.max(
    1,
    Math.min(500, Number(body.maxBranches ?? planSpec.maxBranches) || planSpec.maxBranches)
  );
  const defaultGates = planSpec.maxGates === 'Unlimited' ? 9999 : planSpec.maxGates;
  const defaultMembers = planSpec.maxMembers === 'Unlimited' ? 999999 : planSpec.maxMembers;
  const maxGates = Math.max(1, Math.min(9999, Number(body.maxGates ?? defaultGates) || defaultGates));
  const maxMembers = Math.max(
    10,
    Math.min(999999, Number(body.maxMembers ?? defaultMembers) || defaultMembers)
  );

  const shouldGenerateHq =
    Boolean(body.generateHqNetworkId) || planCode === 'PROF' || planCode === 'ENTR';
  const sharedHqId = shouldGenerateHq ? generateHqNetworkId() : '';

  const nowIso = new Date().toISOString();
  const expiresAt = isPerpetual
    ? null
    : new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

  const insertStmt = db.prepare(
    `INSERT INTO issued_licenses (
      license_key, hq_network_id, plan_code, plan_name, duration_days, is_perpetual,
      hardware_id, business_name, contact_name, phone, email, branch_city,
      max_branches, max_gates, max_members, notes, signature_hash,
      status, issued_by, issued_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`
  );

  const createdIds: number[] = [];
  const runBatch = db.transaction(() => {
    for (let i = 0; i < batchCount; i++) {
      const { licenseKey, signatureHash } = generateSignedLicenseKey(
        planCode,
        rawHw,
        durationDays,
        isPerpetual
      );
      const hqId = shouldGenerateHq ? (batchCount === 1 ? sharedHqId : generateHqNetworkId()) : '';
      const info = insertStmt.run(
        licenseKey,
        hqId,
        planCode,
        planSpec.name,
        durationDays,
        isPerpetual ? 1 : 0,
        rawHw,
        batchCount > 1 ? `${businessName} #${i + 1}` : businessName,
        contactName,
        phone,
        email,
        branchCity,
        maxBranches,
        maxGates,
        maxMembers,
        notes,
        signatureHash,
        req.auth!.email,
        nowIso,
        expiresAt
      );
      createdIds.push(Number(info.lastInsertRowid));
    }
  });
  runBatch();

  const createdRows = db
    .prepare(
      `SELECT * FROM issued_licenses WHERE id IN (${createdIds.map(() => '?').join(',')}) ORDER BY id DESC`
    )
    .all(...createdIds) as IssuedLicenseRow[];

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/license-generator/generate', 'installer.distribute', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    JSON.stringify({
      planCode,
      businessName,
      batchCount,
      hardwareBound: Boolean(rawHw),
      isPerpetual,
      durationDays,
    })
  );

  res.status(201).json({ generated: true, count: createdRows.length, licenses: createdRows });
});

app.post('/api/license-generator/verify', requireAuth, (req: Request, res: Response) => {
  const access = getGeneratorAccessForUser(req.auth!);
  if (!access.allowed || !access.canVerify) {
    res.status(403).json({ error: 'Not authorized to verify license keys.' });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const licenseKey = String(body.licenseKey ?? '').trim().toUpperCase();
  const hardwareId = String(body.hardwareId ?? '').trim().toUpperCase();

  if (!licenseKey) {
    res.status(400).json({ error: 'Enter a license key or HQ Master Network ID to verify.' });
    return;
  }

  const dbRecord = db
    .prepare('SELECT * FROM issued_licenses WHERE license_key = ? OR hq_network_id = ?')
    .get(licenseKey, licenseKey) as IssuedLicenseRow | undefined;

  const cryptoCheck = verifySignedLicenseKeyCrypto(
    dbRecord?.license_key || licenseKey,
    hardwareId || dbRecord?.hardware_id || ''
  );

  if (!dbRecord) {
    res.json({
      verdict: cryptoCheck.valid ? 'signature_valid_unregistered' : 'invalid',
      cryptoValid: cryptoCheck.valid,
      planCode: cryptoCheck.planCode ?? null,
      tenureCode: cryptoCheck.tenureCode ?? null,
      keyFormat: cryptoCheck.keyFormat ?? null,
      boundMode: cryptoCheck.boundMode ?? null,
      message: cryptoCheck.valid
        ? `Cryptographic HMAC-SHA256 (${cryptoCheck.keyFormat || '5-chunk'}) signature matches (${cryptoCheck.planCode}${cryptoCheck.tenureCode ? ` · ${cryptoCheck.tenureCode}` : ''}), but no registry record exists in this server database.`
        : 'Key signature failed cryptographic verification and was not found in the KaylixSoft issued registry. Expected 5-chunk format (e.g. PROF-8F4K9-2M7P3-1Y-A7F1) or legacy 4-chunk key.',
      record: null,
    });
    return;
  }

  if (dbRecord.status === 'revoked') {
    res.json({
      verdict: 'revoked',
      cryptoValid: cryptoCheck.valid,
      planCode: dbRecord.plan_code,
      tenureCode: cryptoCheck.tenureCode ?? null,
      keyFormat: cryptoCheck.keyFormat ?? null,
      message: 'License key was revoked by Kaylix Technologies and is blocked from activation.',
      record: dbRecord,
    });
    return;
  }

  if (
    !dbRecord.is_perpetual &&
    dbRecord.expires_at &&
    new Date(dbRecord.expires_at).getTime() < Date.now()
  ) {
    db.prepare("UPDATE issued_licenses SET status = 'expired' WHERE id = ?").run(dbRecord.id);
    res.json({
      verdict: 'expired',
      cryptoValid: cryptoCheck.valid,
      planCode: dbRecord.plan_code,
      tenureCode: cryptoCheck.tenureCode ?? null,
      keyFormat: cryptoCheck.keyFormat ?? null,
      message: `License key expired on ${new Date(dbRecord.expires_at).toLocaleDateString()}.`,
      record: { ...dbRecord, status: 'expired' },
    });
    return;
  }

  if (dbRecord.hardware_id && hardwareId && dbRecord.hardware_id !== hardwareId) {
    res.json({
      verdict: 'hardware_mismatch',
      cryptoValid: false,
      planCode: dbRecord.plan_code,
      tenureCode: cryptoCheck.tenureCode ?? null,
      keyFormat: cryptoCheck.keyFormat ?? null,
      message: `Hardware mismatch: locked to ${dbRecord.hardware_id}, cannot be used on ${hardwareId}.`,
      record: dbRecord,
    });
    return;
  }

  res.json({
    verdict: 'valid',
    cryptoValid: cryptoCheck.valid,
    planCode: dbRecord.plan_code,
    tenureCode: cryptoCheck.tenureCode ?? null,
    keyFormat: cryptoCheck.keyFormat ?? null,
    boundMode: dbRecord.hardware_id ? 'hardware' : 'universal',
    message: dbRecord.hardware_id
      ? `Authentic HMAC-SHA256 signed ${dbRecord.plan_name} license bound to ${dbRecord.hardware_id}.`
      : `Authentic HMAC-SHA256 signed universal ${dbRecord.plan_name} license ready for activation.`,
    record: dbRecord,
  });
});

app.patch('/api/license-generator/:id/status', requireAuth, (req: Request, res: Response) => {
  const access = getGeneratorAccessForUser(req.auth!);
  if (!access.allowed || !access.canRevoke) {
    res.status(403).json({
      error: 'Only Director Admin or staff granted Revoke privileges can revoke/reactivate keys.',
    });
    return;
  }

  const id = Number(req.params.id);
  const nextStatus = String((req.body as { status?: string })?.status ?? '').trim().toLowerCase();
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid license ID.' });
    return;
  }
  if (nextStatus !== 'revoked' && nextStatus !== 'issued') {
    res.status(400).json({ error: 'Status must be revoked or issued.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM issued_licenses WHERE id = ?').get(id) as
    | IssuedLicenseRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Issued license record not found.' });
    return;
  }

  db.prepare('UPDATE issued_licenses SET status = ? WHERE id = ?').run(nextStatus, id);
  const updated = db.prepare('SELECT * FROM issued_licenses WHERE id = ?').get(id);

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'installer.distribute', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `PATCH /api/license-generator/${id}/status`,
    JSON.stringify({ licenseKey: existing.license_key, nextStatus })
  );

  res.json({ updated: true, license: updated });
});

app.get('/api/license-generator/:id/certificate', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM issued_licenses WHERE id = ?').get(id) as
    | IssuedLicenseRow
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Issued license not found.' });
    return;
  }

  const certificatePayload = {
    product: 'KaylixSoft AuthShield Gymnastic Pro',
    version: COMMERCIAL_APP_VERSION,
    publisher: KAYLIX_PUBLISHER_NAME,
    publisherUrl: KAYLIX_PUBLISHER_URL,
    publisherPhone: KAYLIX_PUBLISHER_PHONE,
    licenseMode: row.plan_code === 'TRAL' ? 'trial' : 'new_key',
    planCode: row.plan_code,
    planName: row.plan_name,
    licenseKey: row.license_key,
    hqNetworkId: row.hq_network_id || undefined,
    hardwareId: row.hardware_id || 'UNIVERSAL',
    businessName: row.business_name,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    branchCity: row.branch_city,
    limits: {
      maxBranches: row.max_branches,
      maxGates: row.max_gates,
      maxMembers: row.max_members,
    },
    isPerpetual: Boolean(row.is_perpetual),
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    signatureHash: row.signature_hash,
  };

  const safeFile = `AuthShield-License-${row.license_key.replace(/[^A-Z0-9-]/g, '')}.json`;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);
  res.send(JSON.stringify(certificatePayload, null, 2));
});

app.get('/api/license-generator/standalone-html', requireAuth, (req: Request, res: Response) => {
  if (!requireDirectorOrManager(req, res)) return;

  const genFilePath = path.resolve(
    process.cwd(),
    'gen_file',
    'KaylixSoft_AuthShield_License_Generator.html'
  );
  if (!fs.existsSync(genFilePath)) {
    res.status(404).json({ error: 'Offline personal license generator file not found in gen_file/.' });
    return;
  }

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'GET /api/license-generator/standalone-html', 'installer.distribute', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    'Downloaded private offline personal license generator HTML from gen_file/'
  );

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="KaylixSoft_AuthShield_License_Generator.html"'
  );
  res.send(fs.readFileSync(genFilePath));
});

// ============================================================================
// 12B. CENTRAL LICENSE REGISTRY & PC MOTHERBOARD ANTI-FRAUD SHIELD API
// ============================================================================

app.post('/api/license-registry/validate', (req: Request, res: Response) => {
  const {
    licenseKey,
    hardwareId,
    motherboardSerial,
    systemUuid,
    hostname,
    bindOnFirstActivation,
    sourceIp,
  } = (req.body || {}) as {
    licenseKey?: string;
    hardwareId?: string;
    motherboardSerial?: string;
    systemUuid?: string;
    hostname?: string;
    bindOnFirstActivation?: boolean;
    sourceIp?: string;
  };

  if (!licenseKey || !String(licenseKey).trim()) {
    return res.status(400).json({ error: 'licenseKey is required for registry verification.' });
  }
  if (!hardwareId || !String(hardwareId).trim()) {
    return res.status(400).json({ error: 'hardwareId (PC motherboard fingerprint) is required.' });
  }

  const clientIp =
    (typeof sourceIp === 'string' && sourceIp.trim()) ||
    (req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : '') ||
    req.socket?.remoteAddress ||
    'unknown';

  const result = evaluateLicenseAgainstLocalRegistry({
    licenseKey: String(licenseKey).trim().toUpperCase(),
    hardwareId: String(hardwareId).trim().toUpperCase(),
    motherboardSerial: String(motherboardSerial || '').trim(),
    systemUuid: String(systemUuid || '').trim(),
    hostname: String(hostname || 'client-pc').trim(),
    clientIp,
    bindOnFirstActivation: Boolean(bindOnFirstActivation),
  });

  if (result.blockPc) {
    try {
      db.prepare(
        `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
         VALUES (NULL, 'registry-shield@kaylixsoft.local', 'system', 'POST /api/license-registry/validate', 'license.verify', 'DENIED', ?)`
      ).run(
        JSON.stringify({
          incidentCode: result.fraudBlock?.incident_code || 'FRD-LOCK',
          blockedHardwareId: String(hardwareId).trim().toUpperCase(),
          attemptedLicenseKey: String(licenseKey).trim().toUpperCase(),
          registeredHardwareId: result.registeredHardwareId || '',
        })
      );
    } catch {
      // ignore auxiliary log errors
    }
    return res.status(423).json(result);
  }

  return res.status(result.allowed ? 200 : 403).json(result);
});

app.get('/api/license/fraud-status', (_req: Request, res: Response) => {
  const hardwareIdentity = detectPcHardwareIdentity();
  const fraudLock = getLocalPcFraudLock();
  const registryUrl = getConfiguredRegistryUrl();
  const activeLicense = getActiveCommercialLicense() ?? null;

  res.json({
    hardwareIdentity,
    registryUrl,
    fraudLock,
    activeLicense,
  });
});

app.post('/api/license/verify-now', async (req: Request, res: Response) => {
  const { licenseKey: requestedKey } = (req.body || {}) as { licenseKey?: string };
  const activeLicense = getActiveCommercialLicense() as { license_key?: string } | undefined;
  const keyToCheck = (requestedKey || activeLicense?.license_key || '').trim().toUpperCase();
  if (!keyToCheck) {
    return res.status(400).json({
      error: 'No active or provided license key found to compare against the license registry.',
    });
  }

  const hardware = detectPcHardwareIdentity();
  const check = await verifyPcLicenseAgainstWebsite({
    licenseKey: keyToCheck,
    bindOnFirstActivation: false,
    clientIp: req.ip || req.socket.remoteAddress || 'local',
  });

  if (check.blockPc) {
    return res.status(423).json({
      code: 'PC_BLOCKED_FOR_FRAUD',
      error: check.message,
      verification: check,
      hardwareIdentity: hardware,
      fraudLock: getLocalPcFraudLock(),
    });
  }

  return res.json({
    ok: check.allowed,
    verification: check,
    hardwareIdentity: hardware,
    fraudLock: getLocalPcFraudLock(),
  });
});

app.get('/api/license-generator/fraud-blocks', requireAuth, (req: Request, res: Response) => {
  const access = getGeneratorAccessForUser(req.auth!);
  if (!access.allowed || !access.canViewFraud) {
    return res.status(403).json({ error: 'Not authorized to inspect anti-fraud PC blocks.' });
  }
  return res.json({
    hardwareIdentity: detectPcHardwareIdentity(),
    registryUrl: getConfiguredRegistryUrl(),
    fraudLock: getLocalPcFraudLock(),
    fraudBlocks: listFraudBlocks(),
  });
});

app.patch('/api/license-generator/registry-url', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    return res.status(403).json({ error: 'Only Director / Admin can update the central License Registry URL.' });
  }
  const { registryUrl } = (req.body || {}) as { registryUrl?: string };
  try {
    const normalized = setConfiguredRegistryUrl(typeof registryUrl === 'string' ? registryUrl : '');
    db.prepare(
      `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
       VALUES (?, ?, ?, 'PATCH /api/license-generator/registry-url', 'installer.distribute', 'ALLOWED', ?)`
    ).run(
      req.auth!.userId,
      req.auth!.email,
      req.auth!.roleCode,
      JSON.stringify({ registryUrl: normalized || '(local registry mode)' })
    );
    return res.json({ saved: true, registryUrl: normalized });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid License Registry URL.',
    });
  }
});

app.post('/api/license-generator/fraud-blocks/:id/lift', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    return res.status(403).json({ error: 'Only Director / Admin can lift an anti-fraud PC block.' });
  }
  const blockId = Number(req.params.id);
  if (!Number.isInteger(blockId) || blockId <= 0) {
    return res.status(400).json({ error: 'Invalid fraud block ID.' });
  }
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : '';
  const record = liftFraudBlockById(blockId, req.auth!.email, notes);
  if (!record) {
    return res.status(404).json({ error: 'Fraud block record not found.' });
  }
  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/license-generator/fraud-blocks/:id/lift', 'installer.distribute', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    JSON.stringify({ blockId, incidentCode: record.incident_code, hardwareId: record.blocked_hardware_id })
  );
  return res.json({
    lifted: true,
    record,
    fraudLock: getLocalPcFraudLock(),
  });
});

// ============================================================================
// 12C. ADMIN COMMERCIAL PLAN PRICING EDITOR & ASSIGNED STAFF MANAGEMENT
// (/page-kaylixsoft-authshield-5262/admin & /page-kaylixsoft-authshield-5262/staff)
// ============================================================================

app.patch('/api/license-generator/plans/:code', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    return res.status(403).json({
      error: 'Only Director Admin can edit commercial license plan prices and capacities.',
    });
  }
  const code = String(req.params.code || '').trim().toUpperCase() as CommercialPlanCode;
  if (!ALLOWED_PLAN_CODES.has(code)) {
    return res.status(400).json({ error: 'Invalid commercial plan code. Use TRAL, BASC, STND, PROF, or ENTR.' });
  }
  const existing = db
    .prepare('SELECT * FROM commercial_plan_pricing WHERE code = ?')
    .get(code) as CommercialPlanPricingRow | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Commercial plan record not found.' });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const monthlyPriceNgn = Math.max(
    0,
    Math.min(50000000, Math.round(Number(body.monthlyPriceNgn ?? existing.monthly_price_ngn) || 0))
  );
  const yearlyPriceNgn = Math.max(
    0,
    Math.min(500000000, Math.round(Number(body.yearlyPriceNgn ?? existing.yearly_price_ngn) || 0))
  );
  const lifetimePriceNgn = Math.max(
    0,
    Math.min(500000000, Math.round(Number(body.lifetimePriceNgn ?? existing.lifetime_price_ngn) || 0))
  );
  const capacitySummary = String(body.capacitySummary ?? existing.capacity_summary).trim().slice(0, 260) || existing.capacity_summary;
  const maxBranches = Math.max(
    1,
    Math.min(500, Math.round(Number(body.maxBranches ?? existing.max_branches) || existing.max_branches))
  );
  const maxGatesLabel = String(body.maxGatesLabel ?? existing.max_gates_label).trim().slice(0, 24) || existing.max_gates_label;
  const maxMembersLabel = String(body.maxMembersLabel ?? existing.max_members_label).trim().slice(0, 24) || existing.max_members_label;
  const pricingSummary =
    typeof body.pricingSummary === 'string' && body.pricingSummary.trim().length > 0
      ? body.pricingSummary.trim().slice(0, 120)
      : buildPricingSummary(code, monthlyPriceNgn, yearlyPriceNgn, lifetimePriceNgn);

  db.prepare(
    `UPDATE commercial_plan_pricing
     SET monthly_price_ngn = ?, yearly_price_ngn = ?, lifetime_price_ngn = ?,
         pricing_summary = ?, capacity_summary = ?, max_branches = ?,
         max_gates_label = ?, max_members_label = ?,
         updated_by = ?, updated_at = datetime('now')
     WHERE code = ?`
  ).run(
    monthlyPriceNgn,
    yearlyPriceNgn,
    lifetimePriceNgn,
    pricingSummary,
    capacitySummary,
    maxBranches,
    maxGatesLabel,
    maxMembersLabel,
    req.auth!.email,
    code
  );

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, ?, 'license.pricing.write', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `PUT /api/license-generator/plans/${code}`,
    `Updated ${code} pricing: ₦${monthlyPriceNgn}/mo · ₦${yearlyPriceNgn}/yr · ₦${lifetimePriceNgn} life`
  );

  return res.json({
    updated: true,
    plans: getLiveCommercialPlans(),
  });
});

app.post('/api/license-generator/staff', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    return res.status(403).json({
      error: 'Only Director Admin can assign staff to the License Generator Staff Portal.',
    });
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const existingUserId = body.userId ? Number(body.userId) : null;
  let fullName = String(body.fullName ?? '').trim().slice(0, 100);
  let email = String(body.email ?? '').trim().toLowerCase().slice(0, 120);
  const password = String(body.password ?? '').trim();
  const roleLabel = String(body.roleLabel ?? 'License Desk Officer').trim().slice(0, 80) || 'License Desk Officer';
  const canIssue = body.canIssue === undefined ? 1 : body.canIssue ? 1 : 0;
  const canVerify = body.canVerify === undefined ? 1 : body.canVerify ? 1 : 0;
  const canRevoke = body.canRevoke ? 1 : 0;
  const canViewFraud = body.canViewFraud === undefined ? 1 : body.canViewFraud ? 1 : 0;
  const rawMaxPlan = String(body.maxPlanCode ?? 'PROF').trim().toUpperCase() as CommercialPlanCode;
  const maxPlanCode: CommercialPlanCode = ALLOWED_PLAN_CODES.has(rawMaxPlan) ? rawMaxPlan : 'PROF';

  let resolvedUserId: number | null = null;

  if (existingUserId && Number.isInteger(existingUserId)) {
    const userRow = db
      .prepare('SELECT id, full_name, email FROM users WHERE id = ?')
      .get(existingUserId) as { id: number; full_name: string; email: string } | undefined;
    if (!userRow) {
      return res.status(404).json({ error: 'Selected user account was not found.' });
    }
    resolvedUserId = userRow.id;
    fullName = fullName || userRow.full_name;
    email = userRow.email.toLowerCase();
  } else {
    if (!fullName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Provide a valid full name and email address to assign staff.' });
    }
    const existingUser = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
      .get(email) as { id: number } | undefined;
    if (existingUser) {
      resolvedUserId = existingUser.id;
    } else {
      if (password.length < 6) {
        return res.status(400).json({
          error: 'When creating a new staff login account, provide an initial password (min 6 characters).',
        });
      }
      const staffRole = db
        .prepare("SELECT id FROM roles WHERE code IN ('front_desk_staff', 'location_manager') ORDER BY hierarchy_level ASC LIMIT 1")
        .get() as { id: number } | undefined;
      if (!staffRole) {
        return res.status(500).json({ error: 'Default staff role not configured.' });
      }
      const suffix = Math.floor(1000 + Math.random() * 9000);
      const createdUser = db
        .prepare(
          `INSERT INTO users (
            email, full_name, role_id, member_id, password_hash, pin_hash,
            biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
          ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', '[]')`
        )
        .run(
          email,
          fullName,
          staffRole.id,
          hashSecret(password),
          hashSecret(String(Math.floor(100000 + Math.random() * 899999))),
          `BIO-GEN-${suffix}`,
          `KXS-GEN-2026-${suffix}`,
          `AUTHS-GEN|${suffix}`
        );
      resolvedUserId = Number(createdUser.lastInsertRowid);
    }
  }

  const already = db
    .prepare('SELECT id FROM license_generator_staff WHERE LOWER(email) = LOWER(?)')
    .get(email) as { id: number } | undefined;

  if (already) {
    db.prepare(
      `UPDATE license_generator_staff
       SET user_id = ?, full_name = ?, role_label = ?, can_issue = ?, can_verify = ?,
           can_revoke = ?, can_view_fraud = ?, max_plan_code = ?, active = 1,
           assigned_by = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      resolvedUserId,
      fullName,
      roleLabel,
      canIssue,
      canVerify,
      canRevoke,
      canViewFraud,
      maxPlanCode,
      req.auth!.email,
      already.id
    );
  } else {
    const staffCode = `GEN-STF-${Math.floor(100 + Math.random() * 900)}`;
    db.prepare(
      `INSERT INTO license_generator_staff (
        user_id, full_name, email, staff_code, role_label, can_issue, can_verify,
        can_revoke, can_view_fraud, max_plan_code, active, assigned_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      resolvedUserId,
      fullName,
      email,
      staffCode,
      roleLabel,
      canIssue,
      canVerify,
      canRevoke,
      canViewFraud,
      maxPlanCode,
      req.auth!.email
    );
  }

  db.prepare(
    `INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
     VALUES (?, ?, ?, 'POST /api/license-generator/staff', 'license.staff.assign', 'ALLOWED', ?)`
  ).run(
    req.auth!.userId,
    req.auth!.email,
    req.auth!.roleCode,
    `Assigned ${fullName} (${email}) to /page-kaylixsoft-authshield-5262/staff (max plan: ${maxPlanCode})`
  );

  const staffList = db
    .prepare('SELECT * FROM license_generator_staff ORDER BY active DESC, id ASC')
    .all();

  return res.status(201).json({ assigned: true, assignedStaff: staffList });
});

app.patch('/api/license-generator/staff/:id', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    return res.status(403).json({ error: 'Only Director Admin can modify staff generator assignments.' });
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid staff assignment ID.' });
  }
  const existing = db
    .prepare('SELECT * FROM license_generator_staff WHERE id = ?')
    .get(id) as LicenseGeneratorStaffRow | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Assigned staff member not found.' });
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const canIssue = body.canIssue === undefined ? existing.can_issue : body.canIssue ? 1 : 0;
  const canVerify = body.canVerify === undefined ? existing.can_verify : body.canVerify ? 1 : 0;
  const canRevoke = body.canRevoke === undefined ? existing.can_revoke : body.canRevoke ? 1 : 0;
  const canViewFraud =
    body.canViewFraud === undefined ? existing.can_view_fraud : body.canViewFraud ? 1 : 0;
  const active = body.active === undefined ? existing.active : body.active ? 1 : 0;
  const roleLabel =
    typeof body.roleLabel === 'string' && body.roleLabel.trim()
      ? body.roleLabel.trim().slice(0, 80)
      : existing.role_label;
  const rawMaxPlan = String(body.maxPlanCode ?? existing.max_plan_code).trim().toUpperCase() as CommercialPlanCode;
  const maxPlanCode = ALLOWED_PLAN_CODES.has(rawMaxPlan) ? rawMaxPlan : existing.max_plan_code;

  db.prepare(
    `UPDATE license_generator_staff
     SET role_label = ?, can_issue = ?, can_verify = ?, can_revoke = ?, can_view_fraud = ?,
         max_plan_code = ?, active = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(roleLabel, canIssue, canVerify, canRevoke, canViewFraud, maxPlanCode, active, id);

  return res.json({
    updated: true,
    assignedStaff: db
      .prepare('SELECT * FROM license_generator_staff ORDER BY active DESC, id ASC')
      .all(),
  });
});

app.delete('/api/license-generator/staff/:id', requireAuth, (req: Request, res: Response) => {
  if (req.auth!.roleCode !== 'director_admin') {
    return res.status(403).json({ error: 'Only Director Admin can remove staff generator assignments.' });
  }
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid staff assignment ID.' });
  }
  db.prepare('DELETE FROM license_generator_staff WHERE id = ?').run(id);
  return res.json({
    removed: true,
    assignedStaff: db
      .prepare('SELECT * FROM license_generator_staff ORDER BY active DESC, id ASC')
      .all(),
  });
});

// ============================================================================
// 13. HEALTH & ARCHITECTURE DIAGNOSTICS PROBE
// ============================================================================
// CONTEXT-AWARE GEMINI SUPPORT & MULTI-STEP BOOKING CHATBOT
// ============================================================================
function resolveOptionalChatUserContext(req: Request, activeView?: string): ChatUserContext {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token) {
    const claims = verifySessionToken(token);
    if (claims) {
      const authCtx = loadAuthContextForUserId(claims.sub);
      if (authCtx) {
        return {
          authenticated: true,
          fullName: authCtx.fullName,
          roleName: authCtx.roleName,
          roleCode: authCtx.roleCode,
          activeView: typeof activeView === 'string' ? activeView.slice(0, 60) : undefined,
        };
      }
    }
  }
  return {
    authenticated: false,
    activeView: typeof activeView === 'string' ? activeView.slice(0, 60) : 'Guest Portal',
  };
}

app.get('/api/chat/context', (_req: Request, res: Response) => {
  try {
    const ctx = getPublicSupportContext();
    res.json({
      appName: 'KaylixSoft AuthShield',
      policyNotice: 'License key and software code generation are strictly disabled.',
      ...ctx,
    });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to load support context.',
    });
  }
});

app.post('/api/chat/message', async (req: Request, res: Response) => {
  try {
    const { sessionId, message, history, activeView } = req.body ?? {};
    const userContext = resolveOptionalChatUserContext(req, activeView);
    const result = await processSupportChatMessage({
      sessionId: typeof sessionId === 'string' ? sessionId : undefined,
      message: typeof message === 'string' ? message : '',
      clientHistory: Array.isArray(history) ? history : undefined,
      userContext,
    });

    if (result.blockedByPolicy) {
      try {
        db.prepare(
          `INSERT INTO rbac_audit_logs
             (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          null,
          userContext.authenticated ? userContext.fullName || 'authenticated_user' : 'guest_visitor',
          userContext.roleCode || 'guest',
          '/api/chat/message',
          'chat.policy_guard',
          'denied',
          `Blocked restricted chatbot request (${result.policyReason || 'policy_violation'})`
        );
      } catch {
        // ignore audit write failure
      }
    }

    res.json(result);
  } catch (err: unknown) {
    const typedErr = err as Error & { statusCode?: number; code?: string };
    const status = typedErr.statusCode || 500;
    res.status(status).json({
      error: typedErr.message || 'Support agent error.',
      code: typedErr.code || 'CHAT_ERROR',
    });
  }
});

app.post('/api/chat/book-class', (req: Request, res: Response) => {
  try {
    const { scheduleId, attendeeName, attendeeEmail, notes } = req.body ?? {};
    const booking = bookScheduledClass({
      scheduleId: Number(scheduleId),
      attendeeName: String(attendeeName || ''),
      attendeeEmail: String(attendeeEmail || ''),
      notes: typeof notes === 'string' ? notes : '',
    });
    res.status(201).json({
      status: 'confirmed',
      booking,
    });
  } catch (err: unknown) {
    const typedErr = err as Error & { statusCode?: number };
    res.status(typedErr.statusCode || 500).json({
      error: typedErr.message || 'Unable to complete class booking.',
    });
  }
});

// ============================================================================
app.get('/api/health', (_req: Request, res: Response) => {
  const start = performance.now();
  const counts = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM members) as members,
        (SELECT COUNT(*) FROM access_logs) as encryptedLogs,
        (SELECT COUNT(*) FROM roles) as roles,
        (SELECT COUNT(*) FROM permissions) as permissions,
        (SELECT COUNT(*) FROM locations) as locations`
    )
    .get() as Record<string, number>;
  const dbQueryMs = Number((performance.now() - start).toFixed(3));

  res.json({
    status: 'operational',
    suite: 'KaylixSoft AuthShield',
    dbEngine: 'SQLite WAL (Low-Latency Indexed)',
    dbQueryMs,
    logCipher: 'AES-256-GCM + SHA-256 Hash Chain',
    encryptionKeySource: getEncryptionKeySourceMode(),
    counts,
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
// ============================================================================
async function runStartupHardwareLicenseCheck() {
  try {
    const activeLic = db
      .prepare(
        `SELECT license_key, business_name, plan_code
         FROM commercial_licenses
         WHERE status = 'active' AND license_key IS NOT NULL AND TRIM(license_key) != ''
         ORDER BY id DESC LIMIT 1`
      )
      .get() as { license_key: string; business_name: string; plan_code: string } | undefined;

    if (!activeLic || activeLic.plan_code === 'TRAL') return;

    await verifyPcLicenseAgainstWebsite({
      licenseKey: activeLic.license_key,
    });
  } catch {
    // Non-fatal if offline during initial boot; cached fraud lock still enforced
  }
}

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');
  const srcImagesDir = path.resolve(process.cwd(), 'src', 'assets', 'images');

  // Ensure /src/assets/images/* assets resolve cleanly in both dev and production builds
  if (fs.existsSync(srcImagesDir)) {
    app.use('/src/assets/images', express.static(srcImagesDir, { maxAge: '7d' }));
  }

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KaylixSoft AuthShield running on http://0.0.0.0:${PORT}`);
    // Run automated 3-day expiration scheduler on boot and every 15 minutes
    try {
      executeExpirationSweep('1=1', []);
    } catch {
      // ignore initial sweep error
    }
    void runStartupHardwareLicenseCheck();
    setInterval(() => {
      try {
        executeExpirationSweep('1=1', []);
      } catch {
        // ignore periodic sweep error
      }
    }, 15 * 60 * 1000);
    setInterval(() => {
      void runStartupHardwareLicenseCheck();
    }, 30 * 60 * 1000);
  });
}

startServer();
