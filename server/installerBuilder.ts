import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import {
  buildPe32PlusSfxSetupExe,
  validatePe32PlusExecutable,
  type Pe32ValidationReport,
} from './pe32Builder.ts';
import { detectPcHardwareIdentity } from './hardwareLicenseGuard.ts';

export type InstallerPlatform =
  | 'windows_exe'
  | 'windows'
  | 'unix'
  | 'inno_script'
  | 'commercial_bundle';
export type LicenseTierOption = 'Basic' | 'Standard' | 'Professional' | 'Enterprise' | 'Trial';
export type CommercialPlanCode = 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR';
export const COMMERCIAL_EXE_FILENAME = 'KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe';
export const COMMERCIAL_SETUP_RELEASE = '3.1.4';

export interface CommercialPlanSpec {
  code: CommercialPlanCode;
  name: string;
  tierLabel: LicenseTierOption;
  pricingSummary: string;
  capacitySummary: string;
  maxBranches: number;
  maxGates: number | 'Unlimited';
  maxMembers: number | 'Unlimited';
}

export interface LicenseRegistrationMeta {
  licenseMode?: 'existing' | 'new_key' | 'trial';
  planCode?: CommercialPlanCode;
  licenseKey?: string;
  businessName?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  hqNetworkId?: string;
}

export interface InstallerBuildOptions {
  platform: InstallerPlatform;
  licenseTier: LicenseTierOption;
  port: number;
  installDir: string;
  organizationName: string;
  includeNgrok: boolean;
  includeKioskShortcut: boolean;
  appVersion: string;
  licenseRegistration?: LicenseRegistrationMeta;
}

export interface PrerequisiteSpec {
  id: string;
  name: string;
  version: string;
  purpose: string;
  windowsSource: string;
  unixSource: string;
  required: boolean;
}

export const COMMERCIAL_APP_VERSION = '3.3.1';
export const KAYLIX_PUBLISHER_NAME = 'Kaylix Technologies';
export const KAYLIX_PUBLISHER_PHONE = '+2348060395329';
export const KAYLIX_PUBLISHER_URL = 'http://kaylixtechnologies.onrender.com';

export const COMMERCIAL_PLANS: CommercialPlanSpec[] = [
  {
    code: 'TRAL',
    name: 'Free Trial (TRAL)',
    tierLabel: 'Trial',
    pricingSummary: '14-Day Full Evaluation · ₦0',
    capacitySummary:
      '1 Turnstile Gate, 2 Staff PCs, 50 Members max, Biometric / RFID Card / QR / PIN Entry.',
    maxBranches: 1,
    maxGates: 1,
    maxMembers: 50,
  },
  {
    code: 'BASC',
    name: 'Basic (BASC)',
    tierLabel: 'Basic',
    pricingSummary: '₦10,000/mo · ₦100k/yr · ₦220k life',
    capacitySummary:
      '2 Turnstile Gates, 3 Staff PCs, 300 Members max, Accounts Portal, Inventory & Director Remote Tunnel.',
    maxBranches: 1,
    maxGates: 2,
    maxMembers: 300,
  },
  {
    code: 'STND',
    name: 'Standard (STND)',
    tierLabel: 'Standard',
    pricingSummary: '₦25,000/mo · ₦250k/yr · ₦450k life',
    capacitySummary:
      '6 Turnstile Gates, 10 Staff Workstations, 1,500 Members max, /staff Recreational Bar & Accessories POS + Cloud Sync.',
    maxBranches: 1,
    maxGates: 6,
    maxMembers: 1500,
  },
  {
    code: 'PROF',
    name: 'Professional (PROF)',
    tierLabel: 'Professional',
    pricingSummary: '₦40,000/mo · ₦400k/yr · ₦750k life',
    capacitySummary:
      '16 Turnstile Gates, Unlimited Staff, Unlimited Members, Up to 4 Branches + ngrok Multi-Site Oversight.',
    maxBranches: 4,
    maxGates: 16,
    maxMembers: 'Unlimited',
  },
  {
    code: 'ENTR',
    name: 'Enterprise (ENTR)',
    tierLabel: 'Enterprise',
    pricingSummary: '₦55,000/mo · ₦550k/yr · ₦1,000,000 life',
    capacitySummary:
      'Unlimited Turnstile Gates & Workstations, Unlimited Members, Up to 10+ Branches + HQ Satellite Sync.',
    maxBranches: 10,
    maxGates: 'Unlimited',
    maxMembers: 'Unlimited',
  },
];

export const COMMERCIAL_EULA_TEXT = `KAYLIX TECHNOLOGIES — COMMERCIAL END-USER LICENSE AGREEMENT (EULA) & LIMITED WARRANTY
Product: KaylixSoft AuthShield Gymnastic Pro v3.3.1
Publisher: Kaylix Technologies (${KAYLIX_PUBLISHER_PHONE} | ${KAYLIX_PUBLISHER_URL})

1. GRANT OF COMMERCIAL LICENSE
Subject to timely license activation and compliance with this Agreement, Kaylix Technologies grants the registered Fitness Facility / Organization ("Licensee") a non-exclusive, non-transferable license to install and operate KaylixSoft AuthShield Gymnastic Pro v3.3.1 on the authorized hardware bound to the System Hardware ID (SYS-HW) up to the gate, member, and branch capacities of the selected plan (TRAL / BASC / STND / PROF / ENTR).

2. 14-DAY FREE TRIAL EVALUATION
Installations activated in Free Trial (TRAL) mode are authorized strictly for 14-day operational evaluation at a single club location. Upon expiry, a valid Commercial License Key (BASC / STND / PROF / ENTR) or HQ Master Network ID is required to continue uninterrupted operation without loss of enrolled members or payment ledgers.

3. BIOMETRIC, ACCESS & FINANCIAL DATA OWNERSHIP
All member records, biometric templates, RFID/NFC card UIDs, AES-256-GCM encrypted access logs, inventory records, and accounts payment ledgers stored in the local SQLite database remain the exclusive property of the Licensee. The installer generates unique local cryptographic keys on each target PC and never transmits private member biometrics or local credentials to unauthorized third parties.

4. MULTI-BRANCH & HQ SATELLITE LICENSING
Professional (up to 4 branches) and Enterprise (up to 10+ branches) plans permit linking satellite fitness centers to a single Director Console using an authorized HQ Master Network ID and TLS 1.3 ngrok remote tunnels.

5. RESTRICTIONS & ANTI-TAMPERING
Licensee may not reverse-engineer, decompile, redistribute unauthorized copies, remove KaylixSoft AuthShield copyright notices, or bypass hardware-bound license validation or AES-256-GCM audit chain verification.

6. AUTOMATED PREREQUISITE INSTALLATION
During installation, this Commercial Setup Wizard automatically detects and downloads required runtime components from official HTTPS vendors (Microsoft Visual C++ 2015–2022 Redistributable x64, Node.js 22 LTS, Chromium/Edge Kiosk Runtime, official npm packages, and optional ngrok v3 agent) strictly to operate the software.

7. LIMITED WARRANTY & LIABILITY
Kaylix Technologies warrants that the software will substantially perform core access control, membership management, scheduling, inventory, and billing functions as documented. Maintenance backups of the local data/ directory remain the operational responsibility of the Licensee. Support and license renewals are provided via ${KAYLIX_PUBLISHER_URL} or ${KAYLIX_PUBLISHER_PHONE}.`;

export function computeSystemHardwareId(): string {
  return detectPcHardwareIdentity().hardwareId;
}

// ============================================================================
// Cryptographic Commercial License Key Generator & Verifier (HMAC-SHA256)
// ============================================================================
function getLicenseSigningSecret(): string {
  const envSecret = process.env.LICENSE_SIGNING_SECRET || process.env.SESSION_SECRET || '';
  if (envSecret.trim().length >= 16) return envSecret.trim();
  // Deterministic local fallback derived from host/app identity (never shipped in client bundle)
  return crypto
    .createHash('sha256')
    .update(`KaylixSoft-AuthShield-Gymnastic-Pro-3.3.1-Issuer|${os.hostname()}`)
    .digest('hex');
}

export function resolveLicenseTenureCode(durationDays: number, isPerpetual: boolean): string {
  if (isPerpetual || durationDays <= 0) return 'LF';
  if (durationDays === 7) return '7D';
  if (durationDays === 14) return '14D';
  if (durationDays === 30) return '1M';
  if (durationDays === 90) return '3M';
  if (durationDays === 180) return '6M';
  if (durationDays === 365) return '1Y';
  if (durationDays === 730) return '2Y';
  if (durationDays === 1095) return '3Y';
  return `${Math.max(1, Math.min(3650, Math.round(durationDays)))}D`;
}

function computeLicenseTag4Chunk(
  planCode: CommercialPlanCode,
  seg1: string,
  seg2: string,
  hardwareId: string
): string {
  const normalizedHw = hardwareId.trim().toUpperCase() || 'UNIVERSAL';
  return crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(`${planCode}|${seg1}|${seg2}|${normalizedHw}|v${COMMERCIAL_APP_VERSION}`)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
}

function computeLicenseTag5Chunk(
  planCode: CommercialPlanCode,
  seg1: string,
  seg2: string,
  tenureCode: string,
  hardwareId: string
): string {
  const normalizedHw = hardwareId.trim().toUpperCase() || 'UNIVERSAL';
  return crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(`${planCode}|${seg1}|${seg2}|${tenureCode}|${normalizedHw}|v${COMMERCIAL_APP_VERSION}`)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
}

export function generateSignedLicenseKey(
  planCode: CommercialPlanCode,
  hardwareId = '',
  durationDays = 365,
  isPerpetual = false
): { licenseKey: string; signatureHash: string; tenureCode: string } {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const randomSeg = (len: number) => {
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  };
  const seg1 = randomSeg(5);
  const seg2 = randomSeg(5);
  const tenureCode = resolveLicenseTenureCode(
    planCode === 'TRAL' && !isPerpetual ? Math.min(durationDays || 14, 14) : durationDays,
    isPerpetual
  );
  const tag = computeLicenseTag5Chunk(planCode, seg1, seg2, tenureCode, hardwareId);
  const licenseKey = `${planCode}-${seg1}-${seg2}-${tenureCode}-${tag}`;
  const signatureHash = crypto
    .createHmac('sha256', getLicenseSigningSecret())
    .update(`${licenseKey}|${hardwareId.trim().toUpperCase() || 'UNIVERSAL'}`)
    .digest('hex');
  return { licenseKey, signatureHash, tenureCode };
}

export function generateHqNetworkId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () => {
    const bytes = crypto.randomBytes(4);
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  };
  return `KXS-HQ-${seg()}-${seg()}`;
}

export function verifySignedLicenseKeyCrypto(
  licenseKey: string,
  hardwareId = ''
): {
  valid: boolean;
  planCode?: CommercialPlanCode;
  tenureCode?: string;
  keyFormat?: '5-chunk' | '4-chunk';
  boundMode?: 'hardware' | 'universal';
} {
  const clean = licenseKey.trim().toUpperCase();

  // Primary 5-chunk format: PLAN-XXXXX-XXXXX-TENURE-CHK4
  const match5 = clean.match(
    /^(TRAL|BASC|STND|PROF|ENTR)-([A-Z0-9]{5})-([A-Z0-9]{5})-([A-Z0-9]{2,5})-([A-F0-9]{4})$/
  );
  if (match5) {
    const planCode = match5[1] as CommercialPlanCode;
    const seg1 = match5[2];
    const seg2 = match5[3];
    const tenureCode = match5[4];
    const providedTag = Buffer.from(match5[5], 'utf8');

    if (hardwareId.trim()) {
      const hwTag = Buffer.from(
        computeLicenseTag5Chunk(planCode, seg1, seg2, tenureCode, hardwareId),
        'utf8'
      );
      if (hwTag.length === providedTag.length && crypto.timingSafeEqual(hwTag, providedTag)) {
        return { valid: true, planCode, tenureCode, keyFormat: '5-chunk', boundMode: 'hardware' };
      }
    }
    const univTag = Buffer.from(
      computeLicenseTag5Chunk(planCode, seg1, seg2, tenureCode, ''),
      'utf8'
    );
    if (univTag.length === providedTag.length && crypto.timingSafeEqual(univTag, providedTag)) {
      return { valid: true, planCode, tenureCode, keyFormat: '5-chunk', boundMode: 'universal' };
    }
    return { valid: false, planCode, tenureCode, keyFormat: '5-chunk' };
  }

  // Backward-compatible legacy 4-chunk format: PLAN-XXXX-XXXX-CHK4
  const match4 = clean.match(/^(TRAL|BASC|STND|PROF|ENTR)-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-F0-9]{4})$/);
  if (!match4) return { valid: false };
  const planCode = match4[1] as CommercialPlanCode;
  const seg1 = match4[2];
  const seg2 = match4[3];
  const providedTag = Buffer.from(match4[4], 'utf8');

  if (hardwareId.trim()) {
    const hwTag = Buffer.from(computeLicenseTag4Chunk(planCode, seg1, seg2, hardwareId), 'utf8');
    if (hwTag.length === providedTag.length && crypto.timingSafeEqual(hwTag, providedTag)) {
      return { valid: true, planCode, keyFormat: '4-chunk', boundMode: 'hardware' };
    }
  }
  const univTag = Buffer.from(computeLicenseTag4Chunk(planCode, seg1, seg2, ''), 'utf8');
  if (univTag.length === providedTag.length && crypto.timingSafeEqual(univTag, providedTag)) {
    return { valid: true, planCode, keyFormat: '4-chunk', boundMode: 'universal' };
  }
  return { valid: false, planCode, keyFormat: '4-chunk' };
}

export function buildCommercialReadmeText(opts: InstallerBuildOptions, cmdFilename: string): string {
  const org = sanitizeOrgName(opts.organizationName);
  return `===============================================================================
  KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO v${opts.appVersion} — COMMERCIAL SETUP (MyApp)
  Publisher: ${KAYLIX_PUBLISHER_NAME} (${KAYLIX_PUBLISHER_PHONE})
  Website:   ${KAYLIX_PUBLISHER_URL}
===============================================================================

PACKAGE CONTENTS (MyApp)
------------------------
1. ${cmdFilename}
   Complete Single-File Windows 10/11 Commercial Setup Wizard.
   Includes the 4-step Graphical Setup Interface:
     Step 1: Software Info & License Choice (auto-detects existing license & Hardware ID)
     Step 2: License Agreement & Warranty (Kaylix Technologies EULA)
     Step 3: License Confirmation & Registration (License Key, HQ Network ID, or 14-Day Trial)
     Step 4: Automated Install & Launch

2. AuthShield-Setup-v${opts.appVersion}.iss
   Inno Setup 6 project script to compile a digitally signed .EXE installer wrapper.

3. SHA256SUMS.txt
   Cryptographic integrity checksums for verification prior to deployment.

QUICK INSTALLATION (BLANK WINDOWS 10 / 11 PC)
---------------------------------------------
1. Double-click "${cmdFilename}" (accept the Administrator UAC prompt).
2. Review Software Info & choose your Licensing Mode:
   - Use Existing Installed License (preserves database, members, biometrics & branches)
   - Enter / Activate a New License Key (BASC / STND / PROF / ENTR) or HQ Master Network ID
   - Start 14-Day Free Trial Evaluation
3. Accept the Kaylix Technologies License Agreement & Warranty.
4. Confirm registration details and click "Install & Launch".
5. Missing software is automatically downloaded & installed over HTTPS:
   - Microsoft Visual C++ 2015-2022 Redistributable (x64)
   - Node.js 22 LTS (x64) & npm runtime packages
   - Chromium / Microsoft Edge Kiosk Browser
   - Optional ngrok v3 Remote Monitoring Tunnel Agent

DEFAULT ENDPOINTS AFTER INSTALLATION
------------------------------------
- Organization:      ${org}
- License Tier:      ${opts.licenseTier}
- Admin Console:     http://localhost:${opts.port}
- Staff Portal:      http://localhost:${opts.port}/staff
- Install Folder:    ${sanitizeInstallDir(opts.installDir, 'windows')}
- Setup Log:         %TEMP%\\AuthShield-Setup.log

UNINSTALL / RESET
-----------------
You can uninstall or reset an existing version either from Step 1 of the Setup Wizard
("Uninstall / Reset Existing Version") or from Windows Apps & Features. Member databases
in data\\authshield.db are preserved safely unless explicitly reset.

SUPPORT & LICENSING
-------------------
Kaylix Technologies
Phone / WhatsApp: ${KAYLIX_PUBLISHER_PHONE}
Web Portal:       ${KAYLIX_PUBLISHER_URL}
`;
}

export const INSTALLER_PREREQUISITES: PrerequisiteSpec[] = [
  {
    id: 'vc_redist',
    name: 'Microsoft Visual C++ Redistributable (x64)',
    version: '2015–2022 Latest',
    purpose: 'Native C++ runtime required for SQLite WAL high-speed biometric database engine',
    windowsSource: 'https://aka.ms/vs/17/release/vc_redist.x64.exe',
    unixSource: 'System glibc / libstdc++ (pre-installed or build-essential)',
    required: true,
  },
  {
    id: 'nodejs',
    name: 'Node.js LTS Runtime & npm',
    version: 'v22.14.0 LTS (x64)',
    purpose: 'Application server, AES-256-GCM cryptographic engine, and dependency installer',
    windowsSource: 'winget OpenJS.NodeJS.LTS -> fallback https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi',
    unixSource: 'Homebrew / NodeSource / https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz',
    required: true,
  },
  {
    id: 'npm_runtime',
    name: 'AuthShield Runtime Packages',
    version: 'Express, SQLite, tsx, Vite',
    purpose: 'Downloaded from official npm registry during installation and verified automatically',
    windowsSource: 'https://registry.npmjs.org (npm install --omit=dev)',
    unixSource: 'https://registry.npmjs.org (npm install --omit=dev)',
    required: true,
  },
  {
    id: 'browser_kiosk',
    name: 'Chromium / Microsoft Edge Kiosk Runtime',
    version: 'Latest Stable',
    purpose: 'Full-screen Entrance Terminal kiosk mode for fingerprint, face, QR & card reader gates',
    windowsSource: 'Built-in Edge or https://go.microsoft.com/fwlink/?linkid=2109047',
    unixSource: 'System Chrome / Chromium / Safari',
    required: true,
  },
  {
    id: 'ngrok',
    name: 'ngrok v3 Secure Remote Tunnel Agent',
    version: 'v3 Stable',
    purpose: 'Optional TLS 1.3 multi-site remote monitoring tunnel for Directors & Branch Managers',
    windowsSource: 'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip',
    unixSource: 'https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz',
    required: false,
  },
];

// ============================================================================
// Pure Node.js PKZIP Builder (Zero external binary dependencies)
// ============================================================================
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntryInput {
  relPath: string;
  data: Buffer;
}

function buildZipBuffer(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const normalizedPath = entry.relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(normalizedPath, 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 6 });
    const crc = crc32(uncompressed);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate compression
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5821, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, compressed);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5821, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of Central Directory signature
  eocd.writeUInt16LE(0, 4); // disk num
  eocd.writeUInt16LE(0, 6); // disk start
  eocd.writeUInt16LE(entries.length, 8); // total entries on disk
  eocd.writeUInt16LE(entries.length, 10); // total entries
  eocd.writeUInt32LE(centralDir.length, 12); // size of central dir
  eocd.writeUInt32LE(offset, 16); // offset of central dir
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralDir, eocd]);
}

// ============================================================================
// Safe Allowlisted Project Collector (Strictly excludes secrets & local DB)
// ============================================================================
const ALLOWED_ROOT_FILES = [
  'package.json',
  'server.ts',
  'index.html',
  'vite.config.ts',
  'tsconfig.json',
  'metadata.json',
  '.env.example',
];

const ALLOWED_ROOT_DIRS = ['server', 'src', 'dist', 'public'];
const SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'data',
  'dist-commercial',
  'MyApp',
  'final_app',
  'gen_file',
  '.vite',
]);
const SKIP_FILE_PREFIXES = ['.env.local', '.DS_Store'];

function collectProjectEntries(rootDir: string): { entries: ZipEntryInput[]; totalBytes: number; hasDist: boolean } {
  const entries: ZipEntryInput[] = [];
  let totalBytes = 0;
  const resolvedRoot = path.resolve(rootDir);

  const pushFile = (absPath: string) => {
    const normalized = path.resolve(absPath);
    if (!normalized.startsWith(resolvedRoot + path.sep)) return;
    const stat = fs.lstatSync(normalized);
    if (stat.isSymbolicLink() || !stat.isFile()) return;
    const baseName = path.basename(normalized);
    if (baseName === '.env' || SKIP_FILE_PREFIXES.some((p) => baseName.startsWith(p))) return;
    // Skip temporary uploaded screenshots inside public/assets/aistudio or dist/assets/aistudio to keep commercial package clean
    const rel = path.relative(resolvedRoot, normalized).replace(/\\/g, '/');
    if (rel.startsWith('public/assets/aistudio/') || rel.startsWith('dist/assets/aistudio/')) return;
    const data = fs.readFileSync(normalized);
    entries.push({ relPath: rel, data });
    totalBytes += data.length;
  };

  for (const f of ALLOWED_ROOT_FILES) {
    const abs = path.join(resolvedRoot, f);
    if (fs.existsSync(abs)) pushFile(abs);
  }

  const walk = (dirPath: string) => {
    if (!fs.existsSync(dirPath)) return;
    for (const item of fs.readdirSync(dirPath)) {
      if (SKIP_DIR_NAMES.has(item)) continue;
      const full = path.join(dirPath, item);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile()) {
        pushFile(full);
      }
    }
  };

  for (const dir of ALLOWED_ROOT_DIRS) {
    walk(path.join(resolvedRoot, dir));
  }

  const hasDist = entries.some((e) => e.relPath.startsWith('dist/'));
  return { entries, totalBytes, hasDist };
}

function sanitizeInstallDir(input: string, platform: InstallerPlatform): string {
  const fallback =
    platform === 'unix'
      ? '/opt/kaylixsoft/authshield'
      : 'C:\\Program Files\\KaylixSoft\\AuthShield';
  const cleaned = input.trim().replace(/[^A-Za-z0-9 _:\\/.-]/g, '').slice(0, 120);
  return cleaned || fallback;
}

function sanitizeOrgName(input: string): string {
  return (
    input
      .trim()
      .replace(/[^A-Za-z0-9 &.,'-]/g, '')
      .slice(0, 80) || 'AuthShield Fitness by KaylixSoft'
  );
}

// ============================================================================
// 1. TRUE ONE-FILE WINDOWS COMMERCIAL INSTALLER (.CMD Self-Extracting)
// ============================================================================
function buildWindowsOneFileCmd(opts: InstallerBuildOptions, payloadBase64Wrapped: string): string {
  const safeDir = sanitizeInstallDir(opts.installDir, 'windows');
  const safeOrg = sanitizeOrgName(opts.organizationName);
  const safePort = Math.max(1024, Math.min(65535, Math.round(opts.port || 3000)));
  const includeNgrokFlag = opts.includeNgrok ? '$true' : '$false';
  const includeKioskFlag = opts.includeKioskShortcut ? '$true' : '$false';

  // Hybrid Polyglot Windows Batch + Embedded PowerShell + Embedded Base64 ZIP Archive.
  // Double-clicking this SINGLE file on ANY blank Windows 10/11 PC elevates via UAC,
  // downloads every missing prerequisite (VC++ Redist, Node.js 22 LTS, npm packages,
  // Edge Kiosk browser, optional ngrok v3), extracts the full AuthShield app,
  // hardens .env keys, installs the Windows Service, and registers Add/Remove Programs.
  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    `title KaylixSoft AuthShield v${opts.appVersion} - Commercial One-File Installer`,
    'color 0B',
    'echo ===========================================================================',
    `echo   KaylixSoft AuthShield v${opts.appVersion} - Commercial One-File Setup`,
    `echo   Organization: ${safeOrg}  ^|  Tier: ${opts.licenseTier}`,
    'echo ===========================================================================',
    'echo.',
    'echo Checking Administrator privileges...',
    'net session >nul 2>&1',
    'if %errorlevel% neq 0 (',
    '  echo Requesting Windows Administrator UAC elevation...',
    '  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath \'%~f0\' -Verb RunAs"',
    '  exit /b 0',
    ')',
    'echo Launching AuthShield Commercial Setup Engine...',
    'set "AUTHS_SELF=%~f0"',
    'powershell -NoProfile -ExecutionPolicy Bypass -STA -Command "$c = [System.IO.File]::ReadAllText($env:AUTHS_SELF, [System.Text.Encoding]::UTF8); $m1 = \'###AUTHS_\' + \'PS_START###\'; $m2 = \'###AUTHS_\' + \'PS_END###\'; $i1 = $c.LastIndexOf($m1) + $m1.Length; $i2 = $c.LastIndexOf($m2); $ps = $c.Substring($i1, $i2 - $i1).Trim() + [Environment]::NewLine; $tmp = Join-Path $env:TEMP (\'AuthShield-Installer-\' + [guid]::NewGuid().ToString(\'N\') + \'.ps1\'); [System.IO.File]::WriteAllText($tmp, $ps, [System.Text.UTF8Encoding]::new($true)); try { & $tmp -SelfPath $env:AUTHS_SELF; exit $LASTEXITCODE } finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }"',
    'set "EXIT_CODE=%errorlevel%"',
    'echo.',
    'if %EXIT_CODE% neq 0 (',
    '  echo [ERROR] Installation halted with code %EXIT_CODE%. Check %TEMP%\\AuthShield-Setup.log',
    '  pause',
    '  exit /b %EXIT_CODE%',
    ')',
    'echo Press any key to close this installer window...',
    'pause >nul',
    'exit /b 0',
    '',
    '###AUTHS_PS_START###',
    'param([string]$SelfPath, [string]$SelfExe, [switch]$Silent)',
    '$ErrorActionPreference = "Stop"',
    '[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
    '',
    `$AppVersion       = "${opts.appVersion}"`,
    `$OrganizationName = "${safeOrg}"`,
    `$LicenseTier      = "${opts.licenseTier}"`,
    `$InstallDir       = "${safeDir}"`,
    `$Port             = ${safePort}`,
    `$InstallNgrok     = ${includeNgrokFlag}`,
    `$CreateKioskIcon  = ${includeKioskFlag}`,
    `$PresetLicenseKey = "${(opts.licenseRegistration?.licenseKey ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 48)}"`,
    `$PresetPlanCode   = "${opts.licenseRegistration?.planCode ?? 'PROF'}"`,
    `$PresetPhone      = "${(opts.licenseRegistration?.phone ?? '').replace(/[^0-9+ -]/g, '').slice(0, 32)}"`,
    `$PresetEmail      = "${(opts.licenseRegistration?.email ?? '').replace(/[^A-Za-z0-9@._+-]/g, '').slice(0, 80)}"`,
    '$LogFile          = Join-Path $env:TEMP "AuthShield-Setup.log"',
    '',
    '# Compute Deterministic PC Hardware / Motherboard ID (SYS-HW-XXXX-XXXX)',
    '$MotherboardSerial = "UNKNOWN"',
    '$SystemUuid = "UNKNOWN"',
    'try {',
    '  $board = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1',
    '  $prod  = Get-CimInstance Win32_ComputerSystemProduct -ErrorAction SilentlyContinue | Select-Object -First 1',
    '  $bios  = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue | Select-Object -First 1',
    '  $mbSer = if ($board -and $board.SerialNumber) { $board.SerialNumber.Trim() } else { "" }',
    '  $uuid  = if ($prod -and $prod.UUID) { $prod.UUID.Trim() } else { "" }',
    '  $bSer  = if ($bios -and $bios.SerialNumber) { $bios.SerialNumber.Trim() } else { "" }',
    '  $MotherboardSerial = if ($mbSer) { $mbSer } else { $env:COMPUTERNAME }',
    '  $SystemUuid = if ($uuid) { $uuid } else { "$env:COMPUTERNAME-$env:PROCESSOR_IDENTIFIER" }',
    '  $hwSeed = "$mbSer|$uuid|$bSer|$env:PROCESSOR_IDENTIFIER"',
    '  $sha = [System.Security.Cryptography.SHA256]::Create()',
    '  $h = ([BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($hwSeed))) -replace "-", "")',
    '  $HardwareId = "SYS-HW-" + $h.Substring(0, 4) + "-" + $h.Substring(4, 4)',
    '} catch {',
    '  $HardwareId = "SYS-HW-WIN1-0001"',
    '}',
    '',
    '# Detect Existing Installed License if present',
    '$ExistingLicPath = Join-Path $InstallDir "data\\license.json"',
    '$ExistingLic = $null',
    'if (Test-Path $ExistingLicPath) {',
    '  try { $ExistingLic = Get-Content -Raw -LiteralPath $ExistingLicPath | ConvertFrom-Json } catch {}',
    '}',
    '',
    '$SelectedLicMode = if ($ExistingLic) { "existing" } elseif ($PresetLicenseKey) { "new_key" } else { "trial" }',
    '$FinalLicKey     = if ($ExistingLic) { $ExistingLic.licenseKey } elseif ($PresetLicenseKey) { $PresetLicenseKey } else { "TRAL-" + $HardwareId.Substring(7) + "-14D" }',
    '$FinalPlanCode   = if ($ExistingLic) { $ExistingLic.planCode } else { $PresetPlanCode }',
    '$FinalBizName    = if ($ExistingLic) { $ExistingLic.businessName } else { $OrganizationName }',
    '$FinalPhone      = if ($ExistingLic) { $ExistingLic.phone } else { $PresetPhone }',
    '$FinalEmail      = if ($ExistingLic) { $ExistingLic.email } else { $PresetEmail }',
    '$FinalHqId       = ""',
    '',
    '# ---------------------------------------------------------------------------',
    '# NATIVE 4-STEP COMMERCIAL DESKTOP GUI WIZARD (Windows WPF - Pure ASCII)',
    '# ---------------------------------------------------------------------------',
    'if (-not $Silent) {',
    '  try {',
    '    Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase',
    "    [xml]$xaml = @'",
    '<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"',
    '        Title="Setup - KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO 3.3.1" Height="690" Width="820" WindowStartupLocation="CenterScreen" Background="#F8FAFC" ResizeMode="CanMinimize">',
    '  <Grid>',
    '    <Grid.RowDefinitions>',
    '      <RowDefinition Height="76"/>',
    '      <RowDefinition Height="42"/>',
    '      <RowDefinition Height="*"/>',
    '      <RowDefinition Height="64"/>',
    '    </Grid.RowDefinitions>',
    '    <Border Grid.Row="0" Background="#0E2B6B" BorderBrush="#F97316" BorderThickness="0,0,0,3" Padding="20,12">',
    '      <DockPanel>',
    '        <Border DockPanel.Dock="Right" Background="#F97316" CornerRadius="12" Padding="12,5" VerticalAlignment="Center">',
    '          <TextBlock Text="GYM &amp; FITNESS ACCESS PRO" Foreground="White" FontWeight="Bold" FontSize="11"/>',
    '        </Border>',
    '        <StackPanel VerticalAlignment="Center">',
    '          <TextBlock Text="Setup - KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO 3.3.1" Foreground="White" FontWeight="Bold" FontSize="17"/>',
    '          <TextBlock Text="Commercial System &amp; Web Installer (http://kaylixtechnologies.onrender.com)" Foreground="#CBD5E1" FontSize="11" Margin="0,3,0,0"/>',
    '        </StackPanel>',
    '      </DockPanel>',
    '    </Border>',
    '    <Border Grid.Row="1" Background="White" BorderBrush="#E2E8F0" BorderThickness="0,0,0,1" Padding="18,6">',
    '      <StackPanel Orientation="Horizontal" VerticalAlignment="Center">',
    '        <Border Name="Tab1" Background="#FFF7ED" BorderBrush="#F97316" BorderThickness="1" CornerRadius="4" Padding="10,4" Margin="0,0,8,0"><TextBlock Name="Tab1Txt" Text="1. Software Info &amp; License Choice" FontSize="11" FontWeight="Bold" Foreground="#C2410C"/></Border>',
    '        <Border Name="Tab2" Background="Transparent" BorderBrush="Transparent" BorderThickness="1" CornerRadius="4" Padding="10,4" Margin="0,0,8,0"><TextBlock Name="Tab2Txt" Text="2. License Agreement &amp; Warranty" FontSize="11" Foreground="#475569"/></Border>',
    '        <Border Name="Tab3" Background="Transparent" BorderBrush="Transparent" BorderThickness="1" CornerRadius="4" Padding="10,4" Margin="0,0,8,0"><TextBlock Name="Tab3Txt" Text="3. License Confirmation &amp; Registration" FontSize="11" Foreground="#475569"/></Border>',
    '        <Border Name="Tab4" Background="Transparent" BorderBrush="Transparent" BorderThickness="1" CornerRadius="4" Padding="10,4"><TextBlock Name="Tab4Txt" Text="4. Install &amp; Launch" FontSize="11" Foreground="#475569"/></Border>',
    '      </StackPanel>',
    '    </Border>',
    '    <ScrollViewer Grid.Row="2" VerticalScrollBarVisibility="Auto" Padding="20,14">',
    '      <Grid>',
    '        <StackPanel Name="Step1Panel" Visibility="Visible">',
    '          <Border Background="White" BorderBrush="#CBD5E1" BorderThickness="1" CornerRadius="8" Padding="16,12" Margin="0,0,0,12">',
    '            <StackPanel>',
    '              <TextBlock Text="About KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO 3.3.1" FontWeight="Bold" FontSize="14" Foreground="#0E2B6B"/>',
    '              <TextBlock Text="Publisher: Kaylix Technologies (+2348060395329) | Version: v3.3.1 Commercial | http://kaylixtechnologies.onrender.com" FontSize="11" Foreground="#334155" Margin="0,4,0,6"/>',
    '              <TextBlock TextWrapping="Wrap" FontSize="11.5" Foreground="#334155" Text="Complete offline-first Biometric &amp; Multi-Modal Gym Access Control, Subscription Billing, Accounts Portal, Facility Scheduling, Inventory &amp; Retail POS (/staff), AES-256-GCM Chained Audit Logs &amp; Multi-Site ngrok Remote Monitoring."/>',
    '              <Border Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1" CornerRadius="6" Padding="10,8" Margin="0,8,0,0">',
    '                <StackPanel>',
    '                  <TextBlock Text="5 Available Commercial Plans &amp; Capacities:" FontWeight="Bold" FontSize="11" Foreground="#0F172A" Margin="0,0,0,3"/>',
    '                  <TextBlock FontSize="10.5" Foreground="#334155" Text="1. Free Trial (TRAL): 14-Day Evaluation | 1 Gate, 2 Staff PCs, 50 Members, Biometric/Card/QR/PIN."/>',
    '                  <TextBlock FontSize="10.5" Foreground="#334155" Text="2. Basic (BASC | N10,000/mo | N100k/yr | N220k life): 2 Gates, 3 Staff PCs, 300 Members, Accounts &amp; Inventory."/>',
    '                  <TextBlock FontSize="10.5" Foreground="#334155" Text="3. Standard (STND | N25,000/mo | N250k/yr | N450k life): 6 Gates, 10 Staff PCs, 1,500 Members, /staff Retail POS."/>',
    '                  <TextBlock FontSize="10.5" Foreground="#334155" Text="4. Professional (PROF | N40,000/mo | N400k/yr | N750k life): 16 Gates, Unlimited Members, Up to 4 Branches."/>',
    '                  <TextBlock FontSize="10.5" Foreground="#334155" Text="5. Enterprise (ENTR | N55,000/mo | N550k/yr | N1M life): Unlimited Gates &amp; Members, Up to 10+ Branches."/>',
    '                </StackPanel>',
    '              </Border>',
    '            </StackPanel>',
    '          </Border>',
    '          <Border Background="White" BorderBrush="#1D4ED8" BorderThickness="1.5" CornerRadius="8" Padding="14,12">',
    '            <StackPanel>',
    '              <TextBlock Text="Choose How to License This Installation:" FontWeight="Bold" FontSize="13" Foreground="#0E2B6B" Margin="0,0,0,8"/>',
    '              <RadioButton Name="RbExisting" GroupName="LicMode" Margin="0,0,0,8" FontWeight="SemiBold" Foreground="#065F46" Content="1. Use Existing Installed License (Recommended for Updates / Reinstall)"/>',
    '              <TextBlock Name="ExistingLicDetail" FontSize="11" Foreground="#475569" Margin="20,-4,0,8" TextWrapping="Wrap"/>',
    '              <RadioButton Name="RbNewKey" GroupName="LicMode" Margin="0,0,0,4" FontWeight="SemiBold" Foreground="#9A3412" Content="2. Enter / Activate a New License Key (or HQ Master Network ID)"/>',
    '              <TextBlock FontSize="11" Foreground="#475569" Margin="20,0,0,8" Text="Activate a fresh commercial license (BASC / STND / PROF / ENTR) or link a satellite branch."/>',
    '              <RadioButton Name="RbTrial" GroupName="LicMode" Margin="0,0,0,4" FontWeight="SemiBold" Foreground="#1E3A8A" Content="3. No License Yet - Start 14-Day Free Trial Evaluation"/>',
    '              <TextBlock FontSize="11" Foreground="#475569" Margin="20,0,0,2" Text="Install in evaluation mode and register your Gym Center Name &amp; Phone Number."/>',
    '            </StackPanel>',
    '          </Border>',
    '        </StackPanel>',
    '        <StackPanel Name="Step2Panel" Visibility="Collapsed">',
    '          <TextBlock Text="License Agreement &amp; Limited Warranty" FontWeight="Bold" FontSize="15" Foreground="#0E2B6B" Margin="0,0,0,8"/>',
    '          <TextBox Name="EulaBox" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" Height="340" Padding="12" FontFamily="Consolas" FontSize="11" Background="White" BorderBrush="#CBD5E1"/>',
    '          <CheckBox Name="ChkAcceptEula" Margin="0,12,0,0" FontWeight="SemiBold" Foreground="#0F172A" Content="I have read and accept the Kaylix Technologies Commercial License Agreement &amp; Warranty."/>',
    '        </StackPanel>',
    '        <StackPanel Name="Step3Panel" Visibility="Collapsed">',
    '          <TextBlock Text="License Confirmation &amp; Facility Registration" FontWeight="Bold" FontSize="15" Foreground="#0E2B6B" Margin="0,0,0,10"/>',
    '          <Grid>',
    '            <Grid.ColumnDefinitions><ColumnDefinition Width="*"/><ColumnDefinition Width="16"/><ColumnDefinition Width="*"/></Grid.ColumnDefinitions>',
    '            <StackPanel Grid.Column="0">',
    '              <TextBlock Text="Gym / Fitness Center Name *" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <TextBox Name="TxtBizName" Height="30" Padding="6,4" Margin="0,0,0,10"/>',
    '              <TextBlock Text="Commercial License Key or HQ Network ID" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <TextBox Name="TxtLicKey" Height="30" Padding="6,4" FontFamily="Consolas" Margin="0,0,0,10"/>',
    '              <TextBlock Text="License Plan Tier" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <ComboBox Name="CmbPlan" Height="30" Margin="0,0,0,10">',
    '                <ComboBoxItem Content="PROF - Professional (Up to 4 Branches)" Tag="PROF"/>',
    '                <ComboBoxItem Content="ENTR - Enterprise (Up to 10+ Branches)" Tag="ENTR"/>',
    '                <ComboBoxItem Content="STND - Standard (Single Branch Pro)" Tag="STND"/>',
    '                <ComboBoxItem Content="BASC - Basic (Starter Gym)" Tag="BASC"/>',
    '                <ComboBoxItem Content="TRAL - 14-Day Free Trial" Tag="TRAL"/>',
    '              </ComboBox>',
    '              <TextBlock Text="Target Installation Folder" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <TextBox Name="TxtInstallDir" Height="30" Padding="6,4" FontFamily="Consolas"/>',
    '            </StackPanel>',
    '            <StackPanel Grid.Column="2">',
    '              <TextBlock Text="Director / Manager Phone Number" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <TextBox Name="TxtPhone" Height="30" Padding="6,4" Margin="0,0,0,10"/>',
    '              <TextBlock Text="Admin Email Address" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <TextBox Name="TxtEmail" Height="30" Padding="6,4" Margin="0,0,0,10"/>',
    '              <TextBlock Text="Local Service Port (1024-65535)" FontSize="11" FontWeight="SemiBold" Margin="0,0,0,3"/>',
    '              <TextBox Name="TxtPort" Height="30" Padding="6,4" FontFamily="Consolas" Margin="0,0,0,10"/>',
    '              <CheckBox Name="ChkNgrok" Content="Auto-download ngrok v3 remote monitoring agent if missing" Margin="0,6,0,6"/>',
    '              <CheckBox Name="ChkKiosk" Content="Create Full-Screen Entrance Kiosk &amp; /staff Portal shortcuts"/>',
    '            </StackPanel>',
    '          </Grid>',
    '        </StackPanel>',
    '        <StackPanel Name="Step4Panel" Visibility="Collapsed">',
    '          <TextBlock Text="Ready to Download Prerequisites, Install &amp; Launch AuthShield" FontWeight="Bold" FontSize="15" Foreground="#0E2B6B" Margin="0,0,0,8"/>',
    '          <Border Background="White" BorderBrush="#CBD5E1" BorderThickness="1" CornerRadius="8" Padding="14,12" Margin="0,0,0,12">',
    '            <StackPanel>',
    '              <TextBlock Name="SummaryTxt" TextWrapping="Wrap" FontSize="12" Foreground="#1E293B"/>',
    '              <TextBlock Text="Missing software automatically downloaded over HTTPS during installation:" FontWeight="Bold" FontSize="11.5" Foreground="#0E2B6B" Margin="0,10,0,4"/>',
    '              <TextBlock FontSize="11" Foreground="#334155" Text="* Microsoft Visual C++ Redistributable 2015-2022 (x64)&#x0a;* Node.js 22 LTS (x64) &amp; npm runtime packages&#x0a;* Chromium / Microsoft Edge Kiosk Browser&#x0a;* Optional ngrok v3 Remote Monitoring Agent"/>',
    '            </StackPanel>',
    '          </Border>',
    '          <TextBlock Text="Click Install &amp; Launch Now below to begin automated installation in the live progress window." FontSize="11.5" Foreground="#475569"/>',
    '        </StackPanel>',
    '      </Grid>',
    '    </ScrollViewer>',
    '    <Border Grid.Row="3" Background="White" BorderBrush="#E2E8F0" BorderThickness="0,1,0,0" Padding="18,10">',
    '      <DockPanel>',
    '        <StackPanel DockPanel.Dock="Left" VerticalAlignment="Center">',
    '          <TextBlock Name="HwIdTxt" FontSize="11" FontFamily="Consolas" FontWeight="Bold" Foreground="#9A3412"/>',
    '          <TextBlock Name="FolderTxt" FontSize="10.5" Foreground="#475569"/>',
    '        </StackPanel>',
    '        <StackPanel DockPanel.Dock="Right" Orientation="Horizontal" VerticalAlignment="Center">',
    '          <Button Name="BtnReset" Content="Uninstall / Reset Existing Version" Padding="10,6" Margin="0,0,8,0" Background="#FEF2F2" Foreground="#B91C1C" BorderBrush="#FECACA" FontSize="11" FontWeight="SemiBold"/>',
    '          <Button Name="BtnBack" Content="Back" Padding="12,6" Margin="0,0,8,0" Background="#F1F5F9" Foreground="#0F172A" BorderBrush="#CBD5E1" FontSize="11" Visibility="Collapsed"/>',
    '          <Button Name="BtnNext" Content="Next: License Agreement -&gt;" Padding="14,6" Background="#1D4ED8" Foreground="White" BorderThickness="0" FontSize="11.5" FontWeight="Bold"/>',
    '        </StackPanel>',
    '      </DockPanel>',
    '    </Border>',
    '  </Grid>',
    '</Window>',
    "'@",
    '    $reader = New-Object System.Xml.XmlNodeReader $xaml',
    '    $win = [Windows.Markup.XamlReader]::Load($reader)',
    '    $Step1Panel = $win.FindName("Step1Panel"); $Step2Panel = $win.FindName("Step2Panel"); $Step3Panel = $win.FindName("Step3Panel"); $Step4Panel = $win.FindName("Step4Panel")',
    '    $Tab1 = $win.FindName("Tab1"); $Tab2 = $win.FindName("Tab2"); $Tab3 = $win.FindName("Tab3"); $Tab4 = $win.FindName("Tab4")',
    '    $Tab1Txt = $win.FindName("Tab1Txt"); $Tab2Txt = $win.FindName("Tab2Txt"); $Tab3Txt = $win.FindName("Tab3Txt"); $Tab4Txt = $win.FindName("Tab4Txt")',
    '    $RbExisting = $win.FindName("RbExisting"); $RbNewKey = $win.FindName("RbNewKey"); $RbTrial = $win.FindName("RbTrial")',
    '    $ExistingLicDetail = $win.FindName("ExistingLicDetail"); $EulaBox = $win.FindName("EulaBox"); $ChkAcceptEula = $win.FindName("ChkAcceptEula")',
    '    $TxtBizName = $win.FindName("TxtBizName"); $TxtLicKey = $win.FindName("TxtLicKey"); $CmbPlan = $win.FindName("CmbPlan")',
    '    $TxtInstallDir = $win.FindName("TxtInstallDir"); $TxtPhone = $win.FindName("TxtPhone"); $TxtEmail = $win.FindName("TxtEmail"); $TxtPort = $win.FindName("TxtPort")',
    '    $ChkNgrok = $win.FindName("ChkNgrok"); $ChkKiosk = $win.FindName("ChkKiosk"); $SummaryTxt = $win.FindName("SummaryTxt")',
    '    $HwIdTxt = $win.FindName("HwIdTxt"); $FolderTxt = $win.FindName("FolderTxt")',
    '    $BtnReset = $win.FindName("BtnReset"); $BtnBack = $win.FindName("BtnBack"); $BtnNext = $win.FindName("BtnNext")',
    '    $HwIdTxt.Text = "Detected System Hardware ID: $HardwareId"',
    '    $FolderTxt.Text = "Installation Folder: $InstallDir"',
    '    $TxtBizName.Text = $FinalBizName; $TxtLicKey.Text = $FinalLicKey; $TxtInstallDir.Text = $InstallDir',
    '    $TxtPhone.Text = $FinalPhone; $TxtEmail.Text = $FinalEmail; $TxtPort.Text = "$Port"',
    '    $ChkNgrok.IsChecked = $InstallNgrok; $ChkKiosk.IsChecked = $CreateKioskIcon; $CmbPlan.SelectedIndex = 0',
    '    for ($pi = 0; $pi -lt $CmbPlan.Items.Count; $pi++) { if ($CmbPlan.Items[$pi].Tag -eq $FinalPlanCode) { $CmbPlan.SelectedIndex = $pi; break } }',
    '    if ($ExistingLic) {',
    '      $RbExisting.IsChecked = $true',
    '      $ExistingLicDetail.Text = "[INSTALLED LICENSE DETECTED] Business: $($ExistingLic.businessName) | Plan: $($ExistingLic.planCode) | Key: $($ExistingLic.licenseKey) - Preserves members, biometrics & database."',
    '    } else {',
    '      $RbExisting.IsEnabled = $false',
    '      $ExistingLicDetail.Text = "No prior AuthShield license detected in $InstallDir. Choose option 2 or 3 below."',
    '      if ($PresetLicenseKey) { $RbNewKey.IsChecked = $true } else { $RbTrial.IsChecked = $true }',
    '    }',
    '    $EulaBox.Text = "KAYLIX TECHNOLOGIES COMMERCIAL LICENSE AGREEMENT & WARRANTY (AuthShield Gymnastic Pro v3.3.1)`r`nPublisher: Kaylix Technologies (+2348060395329 | http://kaylixtechnologies.onrender.com)`r`n`r`n1. LICENSE GRANT: Grants Licensee a non-exclusive license bound to Hardware ID $HardwareId within selected plan capacities (TRAL/BASC/STND/PROF/ENTR).`r`n2. 14-DAY FREE TRIAL: Evaluation mode allows full single-branch verification for 14 days prior to key activation.`r`n3. DATA OWNERSHIP: All member profiles, biometric templates, RFID UIDs, AES-256-GCM access logs, inventory, and accounts ledgers remain 100% property of the Licensee.`r`n4. AUTOMATED PREREQUISITES: Installer automatically downloads missing VC++ x64, Node.js 22 LTS, Chromium/Edge Kiosk, npm packages, and optional ngrok v3 over HTTPS.`r`n5. WARRANTY & SUPPORT: Contact Kaylix Technologies via http://kaylixtechnologies.onrender.com or +2348060395329."',
    '    $script:curStep = 1; $script:proceedInstall = $false',
    '    $brushConv = New-Object System.Windows.Media.BrushConverter',
    '    $tabs = @($Tab1, $Tab2, $Tab3, $Tab4); $tabTxts = @($Tab1Txt, $Tab2Txt, $Tab3Txt, $Tab4Txt)',
    '    $updateUI = {',
    '      $Step1Panel.Visibility = if ($script:curStep -eq 1) { "Visible" } else { "Collapsed" }',
    '      $Step2Panel.Visibility = if ($script:curStep -eq 2) { "Visible" } else { "Collapsed" }',
    '      $Step3Panel.Visibility = if ($script:curStep -eq 3) { "Visible" } else { "Collapsed" }',
    '      $Step4Panel.Visibility = if ($script:curStep -eq 4) { "Visible" } else { "Collapsed" }',
    '      for ($ti = 0; $ti -lt 4; $ti++) {',
    '        if (($ti + 1) -eq $script:curStep) {',
    '          $tabs[$ti].Background = $brushConv.ConvertFromString("#FFF7ED")',
    '          $tabs[$ti].BorderBrush = $brushConv.ConvertFromString("#F97316")',
    '          $tabTxts[$ti].Foreground = $brushConv.ConvertFromString("#C2410C")',
    '          $tabTxts[$ti].FontWeight = "Bold"',
    '        } else {',
    '          $tabs[$ti].Background = $brushConv.ConvertFromString("Transparent")',
    '          $tabs[$ti].BorderBrush = $brushConv.ConvertFromString("Transparent")',
    '          $tabTxts[$ti].Foreground = $brushConv.ConvertFromString("#475569")',
    '          $tabTxts[$ti].FontWeight = "Normal"',
    '        }',
    '      }',
    '      $BtnBack.Visibility = if ($script:curStep -gt 1) { "Visible" } else { "Collapsed" }',
    '      if ($script:curStep -eq 1) { $BtnNext.Content = "Next: License Agreement ->" }',
    '      elseif ($script:curStep -eq 2) { $BtnNext.Content = "Next: License Confirmation ->" }',
    '      elseif ($script:curStep -eq 3) { $BtnNext.Content = "Next: Review & Install ->" }',
    '      else {',
    '        $BtnNext.Content = "Install & Launch Now"',
    '        $FolderTxt.Text = "Installation Folder: $($TxtInstallDir.Text.Trim())"',
    '        $SummaryTxt.Text = "Business: $($TxtBizName.Text)`r`nLicense Key: $($TxtLicKey.Text)`r`nHardware ID: $HardwareId`r`nInstall Folder: $($TxtInstallDir.Text)`r`nService Port: $($TxtPort.Text)"',
    '      }',
    '    }',
    '    $BtnReset.Add_Click({',
    '      $ans = [System.Windows.MessageBox]::Show("Stop AuthShield Windows service, remove shortcuts, and clear installed license config (databases in data\\ are kept)?", "Uninstall / Reset Existing Version", "YesNo", "Warning")',
    '      if ($ans -eq "Yes") {',
    '        & schtasks /End /TN "AuthShieldByKaylixSoft" 2>$null | Out-Null',
    '        & schtasks /Delete /TN "AuthShieldByKaylixSoft" /F 2>$null | Out-Null',
    '        if (Test-Path $ExistingLicPath) { Remove-Item -LiteralPath $ExistingLicPath -Force -ErrorAction SilentlyContinue }',
    '        $ExistingLic = $null; $RbExisting.IsEnabled = $false; $RbTrial.IsChecked = $true',
    '        $ExistingLicDetail.Text = "Existing license configuration cleared. Ready for clean installation."',
    '        [System.Windows.MessageBox]::Show("Existing AuthShield service & license reset complete.", "Reset Complete", "OK", "Information") | Out-Null',
    '      }',
    '    })',
    '    $BtnBack.Add_Click({ if ($script:curStep -gt 1) { $script:curStep--; & $updateUI } })',
    '    $BtnNext.Add_Click({',
    '      if ($script:curStep -eq 2 -and -not $ChkAcceptEula.IsChecked) {',
    '        [System.Windows.MessageBox]::Show("Please check the box to accept the License Agreement & Warranty before continuing.", "License Agreement Required", "OK", "Warning") | Out-Null',
    '        return',
    '      }',
    '      if ($script:curStep -eq 3) {',
    '        if ([string]::IsNullOrWhiteSpace($TxtBizName.Text)) {',
    '          [System.Windows.MessageBox]::Show("Please enter your Gym / Fitness Center Name.", "Registration Required", "OK", "Warning") | Out-Null',
    '          return',
    '        }',
    '        $parsedPort = 0',
    '        if (-not [int]::TryParse($TxtPort.Text.Trim(), [ref]$parsedPort) -or $parsedPort -lt 1024 -or $parsedPort -gt 65535) {',
    '          [System.Windows.MessageBox]::Show("Service Port must be a number between 1024 and 65535.", "Invalid Port", "OK", "Warning") | Out-Null',
    '          return',
    '        }',
    '      }',
    '      if ($script:curStep -lt 4) { $script:curStep++; & $updateUI } else { $script:proceedInstall = $true; $win.Close() }',
    '    })',
    '    & $updateUI',
    '    $null = $win.ShowDialog()',
    '    if (-not $script:proceedInstall) { Write-Host "Setup cancelled by user." -ForegroundColor Yellow; exit 0 }',
    '    $OrganizationName = $TxtBizName.Text.Trim()',
    '    $InstallDir       = $TxtInstallDir.Text.Trim()',
    '    $Port             = [int]$TxtPort.Text.Trim()',
    '    $InstallNgrok     = [bool]$ChkNgrok.IsChecked',
    '    $CreateKioskIcon  = [bool]$ChkKiosk.IsChecked',
    '    $SelectedLicMode  = if ($RbExisting.IsChecked) { "existing" } elseif ($RbNewKey.IsChecked) { "new_key" } else { "trial" }',
    '    $FinalLicKey      = if ([string]::IsNullOrWhiteSpace($TxtLicKey.Text)) { "TRAL-" + $HardwareId.Substring(7) + "-14D" } else { $TxtLicKey.Text.Trim().ToUpper() }',
    '    $FinalPlanCode    = if ($CmbPlan.SelectedItem) { $CmbPlan.SelectedItem.Tag } else { "PROF" }',
    '    $FinalBizName     = $OrganizationName',
    '    $FinalPhone       = $TxtPhone.Text.Trim()',
    '    $FinalEmail       = $TxtEmail.Text.Trim()',
    '  } catch {',
    '    Write-Warning ("GUI wizard unavailable, continuing in console mode: " + $_)',
    '  }',
    '}',
    '',
    'try { Start-Transcript -Path $LogFile -Force | Out-Null } catch {}',
    '',
    'function Write-Step([int]$Num, [int]$Total, [string]$Msg) {',
    '  Write-Host ""',
    '  Write-Host ("[{0}/{1}] {2}" -f $Num, $Total, $Msg) -ForegroundColor Cyan',
    '}',
    '',
    'function Refresh-EnvPath {',
    '  $m = [System.Environment]::GetEnvironmentVariable("Path", "Machine")',
    '  $u = [System.Environment]::GetEnvironmentVariable("Path", "User")',
    '  $env:Path = "$m;$u;C:\\Program Files\\nodejs"',
    '}',
    '',
    'function Download-FileSafe([string]$Url, [string]$OutFile, [string]$Label) {',
    '  Write-Host "  -> Downloading $Label from $Url ..." -ForegroundColor Yellow',
    '  $wc = New-Object System.Net.WebClient',
    '  $wc.Headers.Add("User-Agent", "AuthShield-Commercial-Installer/" + $AppVersion)',
    '  $wc.DownloadFile($Url, $OutFile)',
    '  if (-not (Test-Path $OutFile) -or (Get-Item $OutFile).Length -lt 1024) {',
    '    throw "Downloaded file for $Label appears incomplete."',
    '  }',
    '  Write-Host "  -> Downloaded $Label successfully." -ForegroundColor Green',
    '}',
    '',
    'try {',
    '  Write-Host "===========================================================================" -ForegroundColor Cyan',
    '  Write-Host "  KaylixSoft AuthShield v$AppVersion - Automated Commercial Installer" -ForegroundColor White',
    '  Write-Host "  Target: $InstallDir  |  Port: $Port  |  Plan: $FinalPlanCode  |  HW: $HardwareId" -ForegroundColor Gray',
    '  Write-Host "===========================================================================" -ForegroundColor Cyan',
    '',
    '  $TempWork = Join-Path $env:TEMP ("AuthShield-Work-" + [guid]::NewGuid().ToString("N"))',
    '  New-Item -ItemType Directory -Force -Path $TempWork | Out-Null',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 1: Microsoft Visual C++ Redistributable 2015-2022 (x64)',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 1 8 "Checking Microsoft Visual C++ Redistributable 2015-2022 (x64)..."',
    '  $vcKey = "HKLM:\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64"',
    '  $vcInstalled = (Test-Path $vcKey) -and ((Get-ItemProperty $vcKey -ErrorAction SilentlyContinue).Installed -eq 1)',
    '  if ($vcInstalled) {',
    '    Write-Host "  -> Visual C++ x64 runtime already installed." -ForegroundColor Green',
    '  } else {',
    '    $vcInstaller = Join-Path $TempWork "vc_redist.x64.exe"',
    '    Download-FileSafe "https://aka.ms/vs/17/release/vc_redist.x64.exe" $vcInstaller "Microsoft VC++ Redistributable x64"',
    '    Write-Host "  -> Installing Visual C++ Redistributable silently..." -ForegroundColor Yellow',
    '    $p = Start-Process -FilePath $vcInstaller -ArgumentList "/install /quiet /norestart" -Wait -PassThru',
    '    if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010 -and $p.ExitCode -ne 1638) {',
    '      Write-Warning ("VC++ installer returned exit code " + $p.ExitCode + " - continuing setup.")',
    '    } else {',
    '      Write-Host "  -> Visual C++ Redistributable installed." -ForegroundColor Green',
    '    }',
    '  }',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 2: Node.js 22 LTS (x64) Auto-Detection & Download',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 2 8 "Checking Node.js 20+ LTS runtime..."',
    '  Refresh-EnvPath',
    '  $needNode = $true',
    '  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue',
    '  if ($nodeCmd) {',
    '    $verStr = (& node -v).Trim().TrimStart("v")',
    '    $major = [int]($verStr.Split(".")[0])',
    '    if ($major -ge 20) {',
    '      $needNode = $false',
    '      Write-Host "  -> Node.js v$verStr verified." -ForegroundColor Green',
    '    } else {',
    '      Write-Host "  -> Found older Node.js v$verStr - upgrading to Node.js 22 LTS..." -ForegroundColor Yellow',
    '    }',
    '  }',
    '  if ($needNode) {',
    '    $installedViaWinget = $false',
    '    if (Get-Command winget -ErrorAction SilentlyContinue) {',
    '      Write-Host "  -> Attempting silent Node.js 22 LTS install via winget..." -ForegroundColor Yellow',
    '      & winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements',
    '      Refresh-EnvPath',
    '      if (Get-Command node -ErrorAction SilentlyContinue) { $installedViaWinget = $true }',
    '    }',
    '    if (-not $installedViaWinget) {',
    '      $nodeMsi = Join-Path $TempWork "node-v22.14.0-x64.msi"',
    '      Download-FileSafe "https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi" $nodeMsi "Node.js v22.14.0 LTS (x64 MSI)"',
    '      Write-Host "  -> Installing Node.js 22 LTS silently via msiexec..." -ForegroundColor Yellow',
    '      $np = Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$nodeMsi`" /qn /norestart" -Wait -PassThru',
    '      if ($np.ExitCode -ne 0 -and $np.ExitCode -ne 3010) { throw "Node.js MSI failed with exit code $($np.ExitCode)" }',
    '      Refresh-EnvPath',
    '    }',
    '    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {',
    '      throw "Node.js could not be located on PATH after installation."',
    '    }',
    '    Write-Host ("  -> Node.js ready: " + (& node -v)) -ForegroundColor Green',
    '  }',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 3: Chromium / Microsoft Edge Kiosk Browser Verification',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 3 8 "Checking Chromium / Microsoft Edge Kiosk Browser..."',
    '  $edgePaths = @(',
    '    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",',
    '    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",',
    '    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
    '  )',
    '  $browserExe = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1',
    '  if ($browserExe) {',
    '    Write-Host "  -> Kiosk browser verified: $browserExe" -ForegroundColor Green',
    '  } else {',
    '    $edgeSetup = Join-Path $TempWork "MicrosoftEdgeSetup.exe"',
    '    try {',
    '      Download-FileSafe "https://go.microsoft.com/fwlink/?linkid=2109047" $edgeSetup "Microsoft Edge Stable"',
    '      Start-Process -FilePath $edgeSetup -ArgumentList "/silent /install" -Wait',
    '      $browserExe = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1',
    '    } catch {',
    '      Write-Warning "Could not auto-install Edge; default system browser will be used."',
    '    }',
    '  }',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 4: Extract Embedded AuthShield Commercial Application Payload',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 4 8 "Extracting AuthShield v$AppVersion application files to $InstallDir..."',
    '  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null',
    '  New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir "data") | Out-Null',
    '  New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir "bin") | Out-Null',
    '',
    '  $directPayload = Join-Path $PSScriptRoot "payload.zip"',
    '  if (Test-Path $directPayload) {',
    '    $zipPath = $directPayload',
    '  } else {',
    '    $rawSelf = [System.IO.File]::ReadAllText($SelfPath, [System.Text.Encoding]::UTF8)',
    '    $pStart = "###AUTHS_" + "PAYLOAD_ZIP_START###"',
    '    $pEnd   = "###AUTHS_" + "PAYLOAD_ZIP_END###"',
    '    $idx1 = $rawSelf.LastIndexOf($pStart)',
    '    $idx2 = $rawSelf.LastIndexOf($pEnd)',
    '    if ($idx1 -lt 0 -or $idx2 -le $idx1) { throw "Embedded commercial payload marker not found." }',
    '    $b64 = ($rawSelf.Substring($idx1 + $pStart.Length, $idx2 - $idx1 - $pStart.Length)) -replace "\\s+", ""',
    '    $zipPath = Join-Path $TempWork "authshield-payload.zip"',
    '    [System.IO.File]::WriteAllBytes($zipPath, [Convert]::FromBase64String($b64))',
    '  }',
    '',
    '  Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '  $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)',
    '  try {',
    '    foreach ($entry in $zip.Entries) {',
    '      if ([string]::IsNullOrEmpty($entry.Name)) { continue }',
    '      $destPath = Join-Path $InstallDir ($entry.FullName -replace "/", "\\")',
    '      $destParent = Split-Path -Parent $destPath',
    '      if (-not (Test-Path $destParent)) { New-Item -ItemType Directory -Force -Path $destParent | Out-Null }',
    '      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destPath, $true)',
    '    }',
    '  } finally {',
    '    $zip.Dispose()',
    '  }',
    '  Write-Host "  -> Extracted AuthShield application bundle cleanly." -ForegroundColor Green',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 5: Optional ngrok v3 Remote Tunnel Agent Download',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 5 8 "Checking Multi-Site Remote Monitoring Agent (ngrok v3)..."',
    '  $ngrokBin = Join-Path $InstallDir "bin\\ngrok.exe"',
    '  if ($InstallNgrok -and -not (Test-Path $ngrokBin) -and -not (Get-Command ngrok -ErrorAction SilentlyContinue)) {',
    '    try {',
    '      $ngrokZip = Join-Path $TempWork "ngrok-v3.zip"',
    '      Download-FileSafe "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip" $ngrokZip "ngrok v3 Windows x64"',
    '      Expand-Archive -Path $ngrokZip -DestinationPath (Join-Path $InstallDir "bin") -Force',
    '      Write-Host "  -> Installed ngrok v3 to $ngrokBin." -ForegroundColor Green',
    '    } catch {',
    '      Write-Warning "Optional ngrok download skipped: $_"',
    '    }',
    '  } else {',
    '    Write-Host "  -> Remote tunnel agent step complete." -ForegroundColor Green',
    '  }',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 6: Generate Cryptographic AES-256-GCM & Session Keys (.env)',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 6 8 "Provisioning cryptographic keys and NTFS-hardened .env..."',
    '  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)',
    '  $envPath = Join-Path $InstallDir ".env"',
    '  if (-not (Test-Path $envPath)) {',
    '    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()',
    '    $b1 = New-Object byte[] 32; $rng.GetBytes($b1)',
    '    $b2 = New-Object byte[] 32; $rng.GetBytes($b2)',
    '    $logKey  = ([BitConverter]::ToString($b1) -replace "-", "").ToLower()',
    '    $sessKey = ([BitConverter]::ToString($b2) -replace "-", "").ToLower()',
    '    $envLines = @(',
    '      "NODE_ENV=production",',
    '      "PORT=$Port",',
    '      "LICENSE_TIER=$LicenseTier",',
    '      "ORGANIZATION_NAME=$OrganizationName",',
    '      "LOG_ENCRYPTION_KEY=$logKey",',
    '      "SESSION_SECRET=$sessKey"',
    '    )',
    '    [System.IO.File]::WriteAllText($envPath, ($envLines -join "`r`n") + "`r`n", $utf8NoBom)',
    '    try {',
    '      & icacls $envPath /inheritance:r /grant:r "*S-1-5-32-544:(F)" "*S-1-5-18:(F)" | Out-Null',
    '    } catch {}',
    '    Write-Host "  -> Created unique AES-256-GCM and session signing keys in .env." -ForegroundColor Green',
    '  } else {',
    '    Write-Host "  -> Existing .env preserved (upgrade mode)." -ForegroundColor Green',
    '  }',
    '',
    '  # Persist hardware-bound Commercial License Registration (data\\license.json)',
    '  $licFilePath = Join-Path $InstallDir "data\\license.json"',
    '  if ($SelectedLicMode -ne "existing" -or -not (Test-Path $licFilePath)) {',
    '    $licOut = @{',
    '      product = "KaylixSoft AuthShield Gymnastic Pro"',
    '      version = $AppVersion',
    '      hardwareId = $HardwareId',
    '      licenseMode = $SelectedLicMode',
    '      planCode = $FinalPlanCode',
    '      licenseKey = $FinalLicKey',
    '      businessName = $FinalBizName',
    '      phone = $FinalPhone',
    '      email = $FinalEmail',
    '      activatedAt = (Get-Date).ToString("o")',
    '    } | ConvertTo-Json -Depth 3',
    '    [System.IO.File]::WriteAllText($licFilePath, $licOut, $utf8NoBom)',
    '    Write-Host "  -> Saved hardware-bound license registration ($FinalPlanCode / $HardwareId)." -ForegroundColor Green',
    '  } else {',
    '    Write-Host "  -> Preserved existing installed license ($FinalLicKey)." -ForegroundColor Green',
    '  }',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 7: Download & Install npm Runtime Packages + Production Build Check',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 7 8 "Downloading runtime packages from npm registry (Express, SQLite, tsx)..."',
    '  Push-Location $InstallDir',
    '  try {',
    '    & npm install --no-audit --no-fund',
    '    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }',
    '    if (-not (Test-Path (Join-Path $InstallDir "dist\\index.html"))) {',
    '      Write-Host "  -> Compiling production frontend bundle..." -ForegroundColor Yellow',
    '      & npm run build',
    '      if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }',
    '    }',
    '    Write-Host "  -> Runtime dependencies and production client verified." -ForegroundColor Green',
    '  } finally {',
    '    Pop-Location',
    '  }',
    '',
    '  # -------------------------------------------------------------------------',
    '  # STEP 8: Windows Firewall, Auto-Start Service, Shortcuts & Full Uninstaller',
    '  # -------------------------------------------------------------------------',
    '  Write-Step 8 8 "Configuring Windows Firewall, Background Service, Desktop Shortcuts & Full Uninstaller..."',
    '  try {',
    '    New-NetFirewallRule -DisplayName "AuthShield by KaylixSoft (TCP $Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -ErrorAction SilentlyContinue | Out-Null',
    '  } catch {}',
    '',
    '  $runnerBat = Join-Path $InstallDir "start-authshield.bat"',
    '  $runnerLines = @(',
    '    "@echo off",',
    '    "cd /d `"$InstallDir`"",',
    '    "set NODE_ENV=production",',
    '    "set PORT=$Port",',
    '    "call npx --no-install tsx server.ts >> `"$InstallDir\\data\\server.log`" 2>&1"',
    '  )',
    '  [System.IO.File]::WriteAllText($runnerBat, ($runnerLines -join "`r`n") + "`r`n", [System.Text.Encoding]::ASCII)',
    '',
    '  # Dedicated UAC-elevated PowerShell uninstaller that copies itself to %TEMP% so',
    '  # $InstallDir is unlocked, kills running Node/AuthShield processes, cleans shortcuts,',
    '  # removes ALL 64-bit/WOW6432Node/HKCU Uninstall registry keys, and removes files cleanly.',
    '  $uninstallPs1 = Join-Path $InstallDir "uninstall-authshield.ps1"',
    '  $escapedTargetForUninst = $InstallDir.Replace("\\", "\\\\").Replace("`"", "")',
    '  $uninstPsLines = @(',
    '    "param([switch]`$Silent, [switch]`$KeepData, [switch]`$FromTemp, [string]`$TargetDir = `"`", [int]`$TargetPort = 0)",',
    '    "`$ErrorActionPreference = `"SilentlyContinue`"",',
    '    "`$DefaultInstallDir = `"$InstallDir`"",',
    '    "`$DefaultPort = $Port",',
    '    "if ([string]::IsNullOrWhiteSpace(`$TargetDir)) { `$TargetDir = `$DefaultInstallDir }",',
    '    "if (`$TargetPort -le 0) { `$TargetPort = `$DefaultPort }",',
    '    "`$currPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())",',
    '    "if (-not `$currPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {",',
    '    "  `$argList = `"-NoProfile -ExecutionPolicy Bypass -File ```"`$PSCommandPath```" -TargetDir ```"`$TargetDir```" -TargetPort `$TargetPort`"",',
    '    "  if (`$Silent)   { `$argList += `" -Silent`" }",',
    '    "  if (`$KeepData) { `$argList += `" -KeepData`" }",',
    '    "  if (`$FromTemp) { `$argList += `" -FromTemp`" }",',
    '    "  try { `$proc = Start-Process -FilePath `"powershell.exe`" -ArgumentList `$argList -Verb RunAs -PassThru -Wait; exit `$proc.ExitCode } catch { exit 1 }",',
    '    "}",',
    '    "if (-not `$FromTemp) {",',
    '    "  `$tempUninst = Join-Path `$env:TEMP (`"AuthShield-Uninstaller-`" + [guid]::NewGuid().ToString(`"N`") + `".ps1`")",',
    '    "  Copy-Item -LiteralPath `$PSCommandPath -Destination `$tempUninst -Force",',
    '    "  `$relaunchArgs = `"-NoProfile -ExecutionPolicy Bypass -File ```"`$tempUninst```" -FromTemp -TargetDir ```"`$TargetDir```" -TargetPort `$TargetPort`"",',
    '    "  if (`$Silent)   { `$relaunchArgs += `" -Silent`" }",',
    '    "  if (`$KeepData) { `$relaunchArgs += `" -KeepData`" }",',
    '    "  `$p2 = Start-Process -FilePath `"powershell.exe`" -ArgumentList `$relaunchArgs -WorkingDirectory `$env:TEMP -PassThru -Wait",',
    '    "  Remove-Item -LiteralPath `$tempUninst -Force -ErrorAction SilentlyContinue",',
    '    "  exit `$p2.ExitCode",',
    '    "}",',
    '    "Set-Location `$env:TEMP",',
    '    "if (-not `$Silent) {",',
    '    "  try {",',
    '    "    Add-Type -AssemblyName PresentationFramework -ErrorAction SilentlyContinue",',
    '    "    `$confirm = [System.Windows.MessageBox]::Show(`"Uninstall KaylixSoft AuthShield Gymnastic Pro from `$TargetDir?`", `"Uninstall KaylixSoft AuthShield`", `"YesNo`", `"Question`")",',
    '    "    if (`$confirm -ne `"Yes`") { exit 0 }",',
    '    "    `$keepAns = [System.Windows.MessageBox]::Show(`"Keep a backup copy of your SQLite member & accounts database in Public Documents before removing the program folder?`", `"Backup Database?`", `"YesNo`", `"Information`")",',
    '    "    if (`$keepAns -eq `"Yes`") { `$KeepData = `$true }",',
    '    "  } catch {}",',
    '    "}",',
    '    "& schtasks /End /TN `"AuthShieldByKaylixSoft`" 2>`$null | Out-Null",',
    '    "& schtasks /Delete /TN `"AuthShieldByKaylixSoft`" /F 2>`$null | Out-Null",',
    '    "Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { `$_.TaskName -like `"*AuthShield*`" } | ForEach-Object { Stop-ScheduledTask -TaskName `$_.TaskName -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName `$_.TaskName -Confirm:`$false -ErrorAction SilentlyContinue }",',
    '    "Get-Service -ErrorAction SilentlyContinue | Where-Object { `$_.Name -like `"*AuthShield*`" } | ForEach-Object { Stop-Service -Name `$_.Name -Force -ErrorAction SilentlyContinue; & sc.exe delete `$_.Name 2>`$null | Out-Null }",',
    '    "try { `$esc = [regex]::Escape(`$TargetDir); Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { (`$_.CommandLine -and (`$_.CommandLine -match `$esc -or `$_.CommandLine -match `"start-authshield`" -or `$_.CommandLine -match `"AuthShield`")) -and (`$_.ProcessId -ne `$PID) } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force -ErrorAction SilentlyContinue } } catch {}",',
    '    "try { Get-NetTCPConnection -LocalPort `$TargetPort -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { if (`$_ -and `$_ -ne `$PID) { Stop-Process -Id `$_ -Force -ErrorAction SilentlyContinue } } } catch {}",',
    '    "Start-Sleep -Milliseconds 900",',
    '    "Get-NetFirewallRule -ErrorAction SilentlyContinue | Where-Object { `$_.DisplayName -like `"*AuthShield*`" } | Remove-NetFirewallRule -ErrorAction SilentlyContinue",',
    '    "`$scList = @((Join-Path `$env:PUBLIC `"Desktop\\AuthShield Console.lnk`"), (Join-Path `$env:PUBLIC `"Desktop\\AuthShield Entrance Kiosk.lnk`"), (Join-Path `$env:PUBLIC `"Desktop\\AuthShield Staff Portal.lnk`"), (Join-Path `$env:USERPROFILE `"Desktop\\AuthShield Console.lnk`"), (Join-Path `$env:USERPROFILE `"Desktop\\AuthShield Entrance Kiosk.lnk`"), (Join-Path `$env:USERPROFILE `"Desktop\\AuthShield Staff Portal.lnk`"))",',
    '    "foreach (`$sp in `$scList) { if (Test-Path -LiteralPath `$sp) { Remove-Item -LiteralPath `$sp -Force -ErrorAction SilentlyContinue } }",',
    '    "`$smDirs = @((Join-Path `$env:ProgramData `"Microsoft\\Windows\\Start Menu\\Programs\\AuthShield by KaylixSoft`"), (Join-Path `$env:ProgramData `"Microsoft\\Windows\\Start Menu\\Programs\\KaylixSoft AuthShield`"), (Join-Path `$env:APPDATA `"Microsoft\\Windows\\Start Menu\\Programs\\AuthShield by KaylixSoft`"), (Join-Path `$env:APPDATA `"Microsoft\\Windows\\Start Menu\\Programs\\KaylixSoft AuthShield`"))",',
    '    "foreach (`$sm in `$smDirs) { if (Test-Path -LiteralPath `$sm) { Remove-Item -LiteralPath `$sm -Recurse -Force -ErrorAction SilentlyContinue } }",',
    '    "`$regRoots = @(`"HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall`", `"HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall`", `"HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall`")",',
    '    "foreach (`$root in `$regRoots) {",',
    '    "  if (-not (Test-Path `$root)) { continue }",',
    '    "  foreach (`$kk in @(`"AuthShieldByKaylixSoft`", `"KaylixSoft_AuthShield`")) { `$kp = Join-Path `$root `$kk; if (Test-Path `$kp) { Remove-Item -LiteralPath `$kp -Recurse -Force -ErrorAction SilentlyContinue } }",',
    '    "  Get-ChildItem -Path `$root -ErrorAction SilentlyContinue | ForEach-Object { `$pr = Get-ItemProperty -Path `$_.PSPath -ErrorAction SilentlyContinue; if (`$pr -and `$pr.DisplayName -and (`$pr.DisplayName -like `"*AuthShield*`")) { Remove-Item -LiteralPath `$_.PSPath -Recurse -Force -ErrorAction SilentlyContinue } }",',
    '    "}",',
    '    "if (`$KeepData -and (Test-Path -LiteralPath (Join-Path `$TargetDir `"data`"))) {",',
    '    "  `$backupDest = Join-Path `$env:PUBLIC (`"Documents\\KaylixSoft-AuthShield-Backup-`" + (Get-Date -Format `"yyyyMMdd-HHmmss`"))",',
    '    "  New-Item -ItemType Directory -Force -Path `$backupDest | Out-Null",',
    '    "  Copy-Item -Path (Join-Path `$TargetDir `"data\\*`") -Destination `$backupDest -Recurse -Force -ErrorAction SilentlyContinue",',
    '    "}",',
    '    "if (Test-Path -LiteralPath `$TargetDir) {",',
    '    "  `$emptyStage = Join-Path `$env:TEMP (`"AuthShield-Empty-`" + [guid]::NewGuid().ToString(`"N`"))",',
    '    "  New-Item -ItemType Directory -Force -Path `$emptyStage | Out-Null",',
    '    "  & robocopy.exe `$emptyStage `$TargetDir /MIR /NFL /NDL /NJH /NJS /NC /NS /NP 2>`$null | Out-Null",',
    '    "  Remove-Item -LiteralPath `$emptyStage -Recurse -Force -ErrorAction SilentlyContinue",',
    '    "  Remove-Item -LiteralPath `$TargetDir -Recurse -Force -ErrorAction SilentlyContinue",',
    '    "  if (Test-Path -LiteralPath `$TargetDir) { & cmd.exe /c (`"rmdir /s /q ```"`" + `$TargetDir + `"```"`") 2>`$null | Out-Null }",',
    '    "}",',
    '    "`$pdBackupDir = Join-Path `$env:ProgramData `"KaylixSoft\\AuthShield`"",',
    '    "if (Test-Path -LiteralPath `$pdBackupDir) { Remove-Item -LiteralPath `$pdBackupDir -Recurse -Force -ErrorAction SilentlyContinue }",',
    '    "if (-not `$Silent) { try { Add-Type -AssemblyName PresentationFramework -ErrorAction SilentlyContinue; [System.Windows.MessageBox]::Show(`"KaylixSoft AuthShield Gymnastic Pro has been completely uninstalled from this PC.`", `"Uninstall Complete`", `"OK`", `"Information`") | Out-Null } catch {} }",',
    '    "exit 0"',
    '  )',
    '  [System.IO.File]::WriteAllText($uninstallPs1, ($uninstPsLines -join "`r`n") + "`r`n", [System.Text.Encoding]::ASCII)',
    '  $pdUninstDir = Join-Path $env:ProgramData "KaylixSoft\\AuthShield"',
    '  New-Item -ItemType Directory -Force -Path $pdUninstDir | Out-Null',
    '  $pdUninstPs1 = Join-Path $pdUninstDir "uninstall-authshield.ps1"',
    '  Copy-Item -LiteralPath $uninstallPs1 -Destination $pdUninstPs1 -Force -ErrorAction SilentlyContinue',
    '  $psFullExe = Join-Path $env:SystemRoot "System32\\WindowsPowerShell\\v1.0\\powershell.exe"',
    '',
    '  $uninstallBat = Join-Path $InstallDir "uninstall-authshield.bat"',
    '  $uninstLines = @(',
    '    "@echo off",',
    '    "`"$psFullExe`" -NoProfile -ExecutionPolicy Bypass -File `"$pdUninstPs1`" %*"',
    '  )',
    '  [System.IO.File]::WriteAllText($uninstallBat, ($uninstLines -join "`r`n") + "`r`n", [System.Text.Encoding]::ASCII)',
    '',
    '  $action    = New-ScheduledTaskAction -Execute $runnerBat -WorkingDirectory $InstallDir',
    '  $trigger   = New-ScheduledTaskTrigger -AtStartup',
    '  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest',
    '  $settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)',
    '  Register-ScheduledTask -TaskName "AuthShieldByKaylixSoft" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null',
    '  try { Stop-ScheduledTask -TaskName "AuthShieldByKaylixSoft" -ErrorAction SilentlyContinue } catch {}',
    '  try { Start-ScheduledTask -TaskName "AuthShieldByKaylixSoft" } catch {}',
    '',
    '  # Remove any stale/duplicate AuthShield entries before registering so Programs & Features stays clean',
    '  foreach ($staleRoot in @("HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall", "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall")) {',
    '    if (-not (Test-Path $staleRoot)) { continue }',
    '    Get-ChildItem -Path $staleRoot -ErrorAction SilentlyContinue | ForEach-Object {',
    '      $sp = Get-ItemProperty -Path $_.PSPath -ErrorAction SilentlyContinue',
    '      if ($sp -and $sp.DisplayName -and ($sp.DisplayName -like "*AuthShield*")) {',
    '        Remove-Item -LiteralPath $_.PSPath -Recurse -Force -ErrorAction SilentlyContinue',
    '      }',
    '    }',
    '  }',
    '',
    '  # Register in Windows Add/Remove Programs (Apps & Features) with UAC-elevating Uninstaller',
    '  $uninstReg = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AuthShieldByKaylixSoft"',
    '  New-Item -Path $uninstReg -Force | Out-Null',
    '  Set-ItemProperty -Path $uninstReg -Name "DisplayName"          -Value "KaylixSoft AuthShield Gymnastic Pro $AppVersion"',
    '  Set-ItemProperty -Path $uninstReg -Name "DisplayVersion"       -Value $AppVersion',
    '  Set-ItemProperty -Path $uninstReg -Name "Publisher"            -Value "Kaylix Technologies"',
    '  Set-ItemProperty -Path $uninstReg -Name "InstallLocation"      -Value $InstallDir',
    '  Set-ItemProperty -Path $uninstReg -Name "UninstallString"      -Value "`"$psFullExe`" -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File `"$pdUninstPs1`""',
    '  Set-ItemProperty -Path $uninstReg -Name "QuietUninstallString" -Value "`"$psFullExe`" -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File `"$pdUninstPs1`" -Silent"',
    '  Set-ItemProperty -Path $uninstReg -Name "NoModify"             -Value 1 -Type DWord',
    '  Set-ItemProperty -Path $uninstReg -Name "NoRepair"             -Value 1 -Type DWord',
    '',
    '  # Desktop & Start Menu Shortcuts (Valid .lnk targeting browserExe or explorer.exe)',
    '  $wshell = New-Object -ComObject WScript.Shell',
    '  $shortcutTarget = if ($browserExe) { $browserExe } else { Join-Path $env:WINDIR "explorer.exe" }',
    '  $sc1 = $wshell.CreateShortcut("$env:PUBLIC\\Desktop\\AuthShield Console.lnk")',
    '  $sc1.TargetPath = $shortcutTarget',
    '  $sc1.Arguments = "http://localhost:$Port"',
    '  $sc1.Description = "KaylixSoft AuthShield - Admin & Operations Console"',
    '  $sc1.Save()',
    '',
    '  $scStaff = $wshell.CreateShortcut("$env:PUBLIC\\Desktop\\AuthShield Staff Portal.lnk")',
    '  $scStaff.TargetPath = $shortcutTarget',
    '  $scStaff.Arguments = "http://localhost:$Port/staff"',
    '  $scStaff.Description = "KaylixSoft AuthShield - Recreational Bar & Accessories Staff Portal"',
    '  $scStaff.Save()',
    '',
    '  if ($CreateKioskIcon -and $browserExe) {',
    '    $scKiosk = $wshell.CreateShortcut("$env:PUBLIC\\Desktop\\AuthShield Entrance Kiosk.lnk")',
    '    $scKiosk.TargetPath = $browserExe',
    '    $scKiosk.Arguments = "--app=http://localhost:$Port --start-fullscreen"',
    '    $scKiosk.Description = "KaylixSoft AuthShield - Full-Screen Entrance Terminal Kiosk"',
    '    $scKiosk.Save()',
    '  }',
    '',
    '  $startMenuDir = Join-Path $env:ProgramData "Microsoft\\Windows\\Start Menu\\Programs\\KaylixSoft AuthShield"',
    '  New-Item -ItemType Directory -Force -Path $startMenuDir | Out-Null',
    '  $scUninst = $wshell.CreateShortcut((Join-Path $startMenuDir "Uninstall KaylixSoft AuthShield.lnk"))',
    '  $scUninst.TargetPath = $psFullExe',
    '  $scUninst.Arguments = "-WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -File `"$pdUninstPs1`""',
    '  $scUninst.Description = "Uninstall KaylixSoft AuthShield Gymnastic Pro"',
    '  $scUninst.Save()',
    '',
    '  # Wait for live health check',
    '  Write-Host "  -> Waiting for AuthShield server on http://localhost:$Port ..." -ForegroundColor Yellow',
    '  $ready = $false',
    '  for ($i = 0; $i -lt 25; $i++) {',
    '    Start-Sleep -Seconds 1',
    '    try {',
    '      $resp = Invoke-WebRequest -Uri "http://localhost:$Port/api/health" -UseBasicParsing -TimeoutSec 2',
    '      if ($resp.StatusCode -eq 200) { $ready = $true; break }',
    '    } catch {}',
    '  }',
    '',
    '  Remove-Item -LiteralPath $TempWork -Recurse -Force -ErrorAction SilentlyContinue',
    '',
    '  Write-Host ""',
    '  Write-Host "===========================================================================" -ForegroundColor Green',
    '  Write-Host "  INSTALLATION COMPLETE - AuthShield by KaylixSoft v$AppVersion" -ForegroundColor Green',
    '  Write-Host "  Admin Console:  http://localhost:$Port" -ForegroundColor White',
    '  Write-Host "  Staff Portal:   http://localhost:$Port/staff" -ForegroundColor White',
    '  Write-Host "  Install Folder: $InstallDir" -ForegroundColor Gray',
    '  Write-Host "===========================================================================" -ForegroundColor Green',
    '  if ($ready) { Start-Process "http://localhost:$Port" }',
    '  if ($SelfExe -and -not $Silent) {',
    '    try {',
    '      Add-Type -AssemblyName PresentationFramework -ErrorAction SilentlyContinue',
    '      [System.Windows.MessageBox]::Show("KaylixSoft AuthShield Pro installation completed successfully.`r`n`r`nAdmin Console: http://localhost:$Port`r`nStaff Portal: http://localhost:$Port/staff`r`nInstall Folder: $InstallDir", "Installation Complete - KaylixSoft AuthShield Pro", "OK", "Information") | Out-Null',
    '    } catch {}',
    '  }',
    '} catch {',
    '  Write-Host ("FATAL ERROR: " + $_.Exception.Message) -ForegroundColor Red',
    '  if ($SelfExe -and -not $Silent) {',
    '    try {',
    '      Add-Type -AssemblyName PresentationFramework -ErrorAction SilentlyContinue',
    '      [System.Windows.MessageBox]::Show("Setup encountered an error: $($_.Exception.Message)`r`nCheck log: $LogFile", "KaylixSoft AuthShield Setup Error", "OK", "Error") | Out-Null',
    '    } catch {}',
    '  }',
    '  try { Stop-Transcript | Out-Null } catch {}',
    '  exit 1',
    '}',
    'try { Stop-Transcript | Out-Null } catch {}',
    'exit 0',
    '###AUTHS_PS_END###',
    '',
    '###AUTHS_PAYLOAD_ZIP_START###',
    payloadBase64Wrapped,
    '###AUTHS_PAYLOAD_ZIP_END###',
    '',
  ];

  return lines.join('\r\n');
}

// ============================================================================
// 2. TRUE ONE-FILE macOS / LINUX COMMERCIAL INSTALLER (.SH Self-Extracting)
// ============================================================================
function buildUnixOneFileSh(opts: InstallerBuildOptions, payloadBase64Wrapped: string): string {
  const safeDir = sanitizeInstallDir(opts.installDir, 'unix');
  const safeOrg = sanitizeOrgName(opts.organizationName);
  const safePort = Math.max(1024, Math.min(65535, Math.round(opts.port || 3000)));
  const installNgrok = opts.includeNgrok ? '1' : '0';

  const lines = [
    '#!/usr/bin/env bash',
    `# AuthShield by KaylixSoft v${opts.appVersion} — Commercial One-File macOS & Linux Installer`,
    '# Automatically detects & downloads missing Node.js 22 LTS, build tools, npm packages, and ngrok v3.',
    'set -euo pipefail',
    '',
    `APP_VERSION="${opts.appVersion}"`,
    `INSTALL_DIR="\${1:-${safeDir}}"`,
    `PORT="\${PORT:-${safePort}}"`,
    `LICENSE_TIER="\${LICENSE_TIER:-${opts.licenseTier}}"`,
    `ORG_NAME="${safeOrg}"`,
    `INSTALL_NGROK="${installNgrok}"`,
    'SELF_PATH="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"',
    'OS_NAME="$(uname -s)"',
    'ARCH_NAME="$(uname -m)"',
    '',
    'echo "========================================================================="',
    'echo "  AuthShield by KaylixSoft v$APP_VERSION — Commercial One-File Setup"',
    'echo "  OS: $OS_NAME ($ARCH_NAME) | Target: $INSTALL_DIR | Port: $PORT"',
    'echo "========================================================================="',
    '',
    '# 1. Detect & Install Missing System Utilities (curl, unzip, python3/build tools)',
    'echo "[1/6] Checking system utilities and C++ build runtime..."',
    'if [ "$OS_NAME" = "Linux" ]; then',
    '  if command -v apt-get >/dev/null 2>&1; then',
    '    MISSING_PKGS=""',
    '    command -v curl >/dev/null 2>&1 || MISSING_PKGS="$MISSING_PKGS curl"',
    '    command -v unzip >/dev/null 2>&1 || MISSING_PKGS="$MISSING_PKGS unzip"',
    '    command -v openssl >/dev/null 2>&1 || MISSING_PKGS="$MISSING_PKGS openssl"',
    '    command -v python3 >/dev/null 2>&1 || MISSING_PKGS="$MISSING_PKGS python3"',
    '    command -v g++ >/dev/null 2>&1 || MISSING_PKGS="$MISSING_PKGS build-essential"',
    '    if [ -n "$MISSING_PKGS" ]; then',
    '      echo "  -> Installing missing packages:$MISSING_PKGS"',
    '      sudo apt-get update -y && sudo apt-get install -y $MISSING_PKGS',
    '    fi',
    '  elif command -v dnf >/dev/null 2>&1; then',
    '    sudo dnf install -y curl unzip openssl python3 gcc-c++ make >/dev/null 2>&1 || true',
    '  fi',
    'fi',
    '',
    '# 2. Detect or Auto-Download Node.js 22 LTS',
    'echo "[2/6] Checking Node.js 20+ LTS runtime..."',
    'NEED_NODE=1',
    'if command -v node >/dev/null 2>&1; then',
    '  NODE_MAJOR="$(node -v | sed \'s/^v//\' | cut -d. -f1)"',
    '  if [ "$NODE_MAJOR" -ge 20 ]; then',
    '    NEED_NODE=0',
    '    echo "  -> Verified Node.js $(node -v)"',
    '  fi',
    'fi',
    'if [ "$NEED_NODE" -eq 1 ]; then',
    '  echo "  -> Node.js 20+ not found. Downloading Node.js 22 LTS..."',
    '  if [ "$OS_NAME" = "Darwin" ] && command -v brew >/dev/null 2>&1; then',
    '    brew install node@22 && brew link --overwrite node@22',
    '  elif [ "$OS_NAME" = "Linux" ] && command -v apt-get >/dev/null 2>&1; then',
    '    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -',
    '    sudo apt-get install -y nodejs',
    '  else',
    '    TMP_NODE="$(mktemp -d)"',
    '    NODE_ARCH="x64"; [ "$ARCH_NAME" = "aarch64" ] || [ "$ARCH_NAME" = "arm64" ] && NODE_ARCH="arm64"',
    '    NODE_OS="linux"; [ "$OS_NAME" = "Darwin" ] && NODE_OS="darwin"',
    '    curl -fsSL "https://nodejs.org/dist/v22.14.0/node-v22.14.0-${NODE_OS}-${NODE_ARCH}.tar.gz" -o "$TMP_NODE/node.tgz"',
    '    sudo mkdir -p /usr/local/lib/nodejs',
    '    sudo tar -xzf "$TMP_NODE/node.tgz" -C /usr/local/lib/nodejs --strip-components=1',
    '    export PATH="/usr/local/lib/nodejs/bin:$PATH"',
    '    rm -rf "$TMP_NODE"',
    '  fi',
    '  echo "  -> Node.js installed: $(node -v)"',
    'fi',
    '',
    '# 3. Extract Embedded AuthShield Commercial Payload',
    'echo "[3/6] Extracting AuthShield application bundle into $INSTALL_DIR..."',
    'mkdir -p "$INSTALL_DIR/data" "$INSTALL_DIR/bin"',
    'TMP_ZIP="$(mktemp /tmp/authshield-payload.XXXXXX.zip)"',
    'awk \'/^###AUTHS_PAYLOAD_ZIP_START###$/{f=1;next}/^###AUTHS_PAYLOAD_ZIP_END###$/{f=0}f\' "$SELF_PATH" | base64 -d > "$TMP_ZIP" 2>/dev/null || awk \'/^###AUTHS_PAYLOAD_ZIP_START###$/{f=1;next}/^###AUTHS_PAYLOAD_ZIP_END###$/{f=0}f\' "$SELF_PATH" | base64 -D > "$TMP_ZIP"',
    'unzip -o -q "$TMP_ZIP" -d "$INSTALL_DIR"',
    'rm -f "$TMP_ZIP"',
    '',
    '# 4. Optional ngrok v3 Agent Download',
    'if [ "$INSTALL_NGROK" = "1" ] && ! command -v ngrok >/dev/null 2>&1 && [ ! -x "$INSTALL_DIR/bin/ngrok" ]; then',
    '  echo "[4/6] Downloading ngrok v3 remote monitoring tunnel agent..."',
    '  if [ "$OS_NAME" = "Darwin" ]; then',
    '    curl -fsSL "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-darwin-arm64.zip" -o /tmp/ngrok.zip && unzip -o -q /tmp/ngrok.zip -d "$INSTALL_DIR/bin" && rm -f /tmp/ngrok.zip || true',
    '  else',
    '    curl -fsSL "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz" -o /tmp/ngrok.tgz && tar -xzf /tmp/ngrok.tgz -C "$INSTALL_DIR/bin" && rm -f /tmp/ngrok.tgz || true',
    '  fi',
    'else',
    '  echo "[4/6] Remote monitoring agent verified."',
    'fi',
    '',
    '# 5. Generate Cryptographic Keys & Install npm Runtime Packages',
    'echo "[5/6] Generating cryptographic .env keys and downloading npm dependencies..."',
    'if [ ! -f "$INSTALL_DIR/.env" ]; then',
    '  LOG_KEY="$(openssl rand -hex 32)"',
    '  SESS_KEY="$(openssl rand -hex 32)"',
    '  cat > "$INSTALL_DIR/.env" <<EOF',
    'NODE_ENV=production',
    'PORT=$PORT',
    'LICENSE_TIER=$LICENSE_TIER',
    'ORGANIZATION_NAME=$ORG_NAME',
    'LOG_ENCRYPTION_KEY=$LOG_KEY',
    'SESSION_SECRET=$SESS_KEY',
    'EOF',
    '  chmod 600 "$INSTALL_DIR/.env"',
    'fi',
    'cd "$INSTALL_DIR"',
    'npm install --no-audit --no-fund',
    '[ -f "$INSTALL_DIR/dist/index.html" ] || npm run build',
    '',
    '# 6. Create Production Launcher Script',
    'echo "[6/6] Creating launcher script..."',
    'cat > "$INSTALL_DIR/start-authshield.sh" <<EOF',
    '#!/usr/bin/env bash',
    'cd "$INSTALL_DIR"',
    'export NODE_ENV=production',
    'export PORT=$PORT',
    'exec npx --no-install tsx server.ts',
    'EOF',
    'chmod +x "$INSTALL_DIR/start-authshield.sh"',
    '',
    'echo ""',
    'echo "========================================================================="',
    'echo "  AuthShield by KaylixSoft v$APP_VERSION installation complete!"',
    'echo "  Start server:  $INSTALL_DIR/start-authshield.sh"',
    'echo "  Admin Console: http://localhost:$PORT"',
    'echo "  Staff Portal:  http://localhost:$PORT/staff"',
    'echo "========================================================================="',
    'exit 0',
    '',
    '###AUTHS_PAYLOAD_ZIP_START###',
    payloadBase64Wrapped,
    '###AUTHS_PAYLOAD_ZIP_END###',
    '',
  ];

  return lines.join('\n');
}

// ============================================================================
// 3. COMMERCIAL INNO SETUP 6 (.ISS -> SIGNED .EXE) COMPILER SCRIPT
// ============================================================================
export function buildInnoSetupScript(opts: InstallerBuildOptions): string {
  const safePort = Math.max(1024, Math.min(65535, Math.round(opts.port || 3000)));
  const safeOrg = sanitizeOrgName(opts.organizationName);
  return `; AuthShield by KaylixSoft v${opts.appVersion} — Commercial Single-File Windows Installer (.EXE)
; Compile on Windows with Inno Setup 6: ISCC.exe installer\\AuthShield-Setup.iss
; Output: dist-commercial\\AuthShield-KaylixSoft-Setup-v${opts.appVersion}.exe

#define MyAppName "AuthShield by KaylixSoft"
#define MyAppVersion "${opts.appVersion}"
#define MyAppPublisher "KaylixSoft Technologies"
#define MyAppOrg "${safeOrg}"
#define MyAppPort "${safePort}"
#define MyLicenseTier "${opts.licenseTier}"

[Setup]
AppId={{8D4F3B2E-9C41-4A8E-B592-4B7A8C1D2E3F}}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\\KaylixSoft\\AuthShield
DefaultGroupName=AuthShield by KaylixSoft
AllowNoIcons=yes
OutputDir=..\\dist-commercial
OutputBaseFilename=AuthShield-KaylixSoft-Setup-v{#MyAppVersion}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create Desktop shortcut to AuthShield Console"; GroupDescription: "Desktop Shortcuts:"
Name: "kioskicon"; Description: "Create Desktop shortcut for Full-Screen Entrance Terminal Kiosk"; GroupDescription: "Desktop Shortcuts:"
Name: "staffportal"; Description: "Create Desktop shortcut for /staff Portal (Recreational Bar & Accessories)"; GroupDescription: "Desktop Shortcuts:"
Name: "ngrokagent"; Description: "Download ngrok v3 agent for multi-site remote monitoring"; GroupDescription: "Optional Components:"
Name: "autostart"; Description: "Run AuthShield Access Control Service automatically on Windows startup"; GroupDescription: "Windows Service:"

[Files]
Source: "..\\dist\\*"; DestDir: "{app}\\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\\server.ts"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\server\\*"; DestDir: "{app}\\server"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\\src\\*"; DestDir: "{app}\\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\\public\\*"; DestDir: "{app}\\public"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "..\\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\tsconfig.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\vite.config.ts"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\index.html"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\\metadata.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "AuthShield-KaylixSoft-Setup.ps1"; DestDir: "{app}\\installer"; Flags: ignoreversion

[Dirs]
Name: "{app}\\data"; Permissions: admins-full system-full
Name: "{app}\\bin"; Permissions: admins-full system-full

[Icons]
Name: "{group}\\AuthShield Console"; Filename: "http://localhost:{#MyAppPort}"
Name: "{group}\\AuthShield Staff Portal"; Filename: "http://localhost:{#MyAppPort}/staff"
Name: "{group}\\Uninstall AuthShield"; Filename: "{uninstallexe}"
Name: "{autodesktop}\\AuthShield Console"; Filename: "http://localhost:{#MyAppPort}"; Tasks: desktopicon
Name: "{autodesktop}\\AuthShield Staff Portal"; Filename: "http://localhost:{#MyAppPort}/staff"; Tasks: staffportal

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\\installer\\AuthShield-KaylixSoft-Setup.ps1"" -InstallDir ""{app}"" -Port {#MyAppPort} -LicenseTier {#MyLicenseTier} -SkipFileCopy"; StatusMsg: "Downloading missing prerequisites (VC++, Node.js 22 LTS, npm packages) & configuring Windows service..."; Flags: waituntilterminated
Filename: "http://localhost:{#MyAppPort}"; Description: "Launch AuthShield by KaylixSoft Console"; Flags: shellexec postinstall skipifsilent

[UninstallRun]
Filename: "schtasks.exe"; Parameters: "/End /TN ""AuthShieldByKaylixSoft"""; Flags: runhidden
Filename: "schtasks.exe"; Parameters: "/Delete /TN ""AuthShieldByKaylixSoft"" /F"; Flags: runhidden
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""Get-CimInstance Win32_Process | Where-Object {{ $_.CommandLine -like '*AuthShield*' }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }}; Get-NetFirewallRule | Where-Object {{ $_.DisplayName -like '*AuthShield*' }} | Remove-NetFirewallRule -ErrorAction SilentlyContinue; foreach ($r in @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall')) {{ Remove-Item (Join-Path $r 'AuthShieldByKaylixSoft') -Recurse -Force -ErrorAction SilentlyContinue }}"""; Flags: runhidden

[UninstallDelete]
Type: filesandordirs; Name: "{app}\\node_modules"
Type: filesandordirs; Name: "{app}\\dist"
Type: filesandordirs; Name: "{app}\\bin"
Type: filesandordirs; Name: "{commonappdata}\\KaylixSoft\\AuthShield"
Type: files; Name: "{autodesktop}\\AuthShield Console.lnk"
Type: files; Name: "{autodesktop}\\AuthShield Entrance Kiosk.lnk"
Type: files; Name: "{autodesktop}\\AuthShield Staff Portal.lnk"
`;
}

// Extract just the PowerShell 4-step WPF Wizard script for embedding inside the PE32+ .exe
function extractWindowsWizardPs1(opts: InstallerBuildOptions): string {
  const fullCmd = buildWindowsOneFileCmd(opts, '');
  const m1 = '###AUTHS_PS_START###';
  const m2 = '###AUTHS_PS_END###';
  const i1 = fullCmd.indexOf(m1) + m1.length;
  const i2 = fullCmd.indexOf(m2);
  return fullCmd.slice(i1, i2).trim() + '\r\n';
}

// ============================================================================
// Main Commercial Single-File Package Builder
// ============================================================================
export function generateCommercialInstallerPackage(
  rootDir: string,
  options: InstallerBuildOptions
): {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  sha256: string;
  bundledFilesCount: number;
  payloadZipBytes: number;
  hasCompiledDist: boolean;
  pe32Validation?: Pe32ValidationReport;
} {
  if (options.platform === 'inno_script') {
    const content = buildInnoSetupScript(options);
    const buffer = Buffer.from(content, 'utf8');
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return {
      filename: `AuthShield-Setup-v${options.appVersion}.iss`,
      mimeType: 'text/plain; charset=utf-8',
      buffer,
      sha256,
      bundledFilesCount: 1,
      payloadZipBytes: 0,
      hasCompiledDist: fs.existsSync(path.join(rootDir, 'dist', 'index.html')),
    };
  }

  const collected = collectProjectEntries(rootDir);
  const zipBuf = buildZipBuffer(collected.entries);
  const b64 = zipBuf.toString('base64');
  const wrapped = b64.replace(/.{1,120}/g, '$&\n').trim();

  if (options.platform === 'unix') {
    const content = buildUnixOneFileSh(options, wrapped);
    const buffer = Buffer.from(content, 'utf8');
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return {
      filename: `AuthShield-KaylixSoft-Setup-v${options.appVersion}.sh`,
      mimeType: 'application/x-sh; charset=utf-8',
      buffer,
      sha256,
      bundledFilesCount: collected.entries.length,
      payloadZipBytes: zipBuf.length,
      hasCompiledDist: collected.hasDist,
    };
  }

  // Native PE32+ Self-Extracting Windows GUI Setup Executable (.exe)
  const buildNativeExe = () => {
    const wizardPs1 = extractWindowsWizardPs1(options);
    const { buffer, validation } = buildPe32PlusSfxSetupExe(
      [
        { relPath: 'AuthShield-Wizard.ps1', data: Buffer.from(wizardPs1, 'utf8') },
        { relPath: 'payload.zip', data: zipBuf },
      ],
      COMMERCIAL_SETUP_RELEASE
    );
    return { buffer, validation };
  };

  if (options.platform === 'windows_exe') {
    const { buffer, validation } = buildNativeExe();
    return {
      filename: COMMERCIAL_EXE_FILENAME,
      mimeType: 'application/vnd.microsoft.portable-executable',
      buffer,
      sha256: validation.sha256,
      bundledFilesCount: collected.entries.length,
      payloadZipBytes: zipBuf.length,
      hasCompiledDist: collected.hasDist,
      pe32Validation: validation,
    };
  }

  if (options.platform === 'commercial_bundle') {
    const { buffer: exeBuf, validation } = buildNativeExe();
    const readmeText = buildCommercialReadmeText(options, COMMERCIAL_EXE_FILENAME);
    const readmeBuf = Buffer.from(readmeText, 'utf8');

    // Clean final_app distribution archive matching single-file Setup.exe + Readme.txt
    const bundleZip = buildZipBuffer([
      { relPath: `final_app/${COMMERCIAL_EXE_FILENAME}`, data: exeBuf },
      { relPath: 'final_app/Readme.txt', data: readmeBuf },
    ]);
    const bundleSha = crypto.createHash('sha256').update(bundleZip).digest('hex');
    return {
      filename: `KaylixSoft_AuthShieldTM_PRO_${COMMERCIAL_SETUP_RELEASE}_FinalApp.zip`,
      mimeType: 'application/zip',
      buffer: bundleZip,
      sha256: bundleSha,
      bundledFilesCount: collected.entries.length + 2,
      payloadZipBytes: zipBuf.length,
      hasCompiledDist: collected.hasDist,
      pe32Validation: validation,
    };
  }

  const cmdContent = buildWindowsOneFileCmd(options, wrapped.replace(/\n/g, '\r\n'));
  const cmdBuf = Buffer.from(cmdContent, 'utf8');
  const cmdSha256 = crypto.createHash('sha256').update(cmdBuf).digest('hex');
  const cmdFilename = `KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_${options.appVersion}_SETUP.cmd`;

  return {
    filename: cmdFilename,
    mimeType: 'application/octet-stream',
    buffer: cmdBuf,
    sha256: cmdSha256,
    bundledFilesCount: collected.entries.length,
    payloadZipBytes: zipBuf.length,
    hasCompiledDist: collected.hasDist,
  };
}

export interface MyAppBuildArtifact {
  name: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

export interface MyAppFolderBuildResult {
  folderPath: string;
  finalAppPath: string;
  builtAt: string;
  hasCompiledDist: boolean;
  bundledProjectFiles: number;
  pe32Validation: Pe32ValidationReport;
  artifacts: MyAppBuildArtifact[];
}

export function buildMyAppDistributionFolder(
  rootDir: string,
  options: Omit<InstallerBuildOptions, 'platform'>
): MyAppFolderBuildResult {
  const myAppDir = path.resolve(rootDir, 'MyApp');
  const finalAppDir = path.resolve(rootDir, 'final_app');
  fs.mkdirSync(myAppDir, { recursive: true });
  fs.mkdirSync(finalAppDir, { recursive: true });

  const exeOpts: InstallerBuildOptions = { ...options, platform: 'windows_exe' };
  const unixOpts: InstallerBuildOptions = {
    ...options,
    platform: 'unix',
    installDir: '/opt/kaylixsoft/authshield',
  };
  const innoOpts: InstallerBuildOptions = { ...options, platform: 'inno_script' };

  const exePkg = generateCommercialInstallerPackage(rootDir, exeOpts);
  const unixPkg = generateCommercialInstallerPackage(rootDir, unixOpts);
  const innoPkg = generateCommercialInstallerPackage(rootDir, innoOpts);
  const readmeText = buildCommercialReadmeText(exeOpts, exePkg.filename);
  const readmeBuf = Buffer.from(readmeText, 'utf8');
  const readmeSha = crypto.createHash('sha256').update(readmeBuf).digest('hex');

  const finalAppZip = buildZipBuffer([
    { relPath: `final_app/${exePkg.filename}`, data: exePkg.buffer },
    { relPath: 'final_app/Readme.txt', data: readmeBuf },
  ]);
  const finalAppZipName = `KaylixSoft_AuthShieldTM_PRO_${COMMERCIAL_SETUP_RELEASE}_FinalApp.zip`;
  const finalAppZipSha = crypto.createHash('sha256').update(finalAppZip).digest('hex');

  const pe32Validation = exePkg.pe32Validation ?? validatePe32PlusExecutable(exePkg.buffer);
  const builtAt = new Date().toISOString();

  // 1. Write clean 2-file client distribution folder: /final_app/
  fs.writeFileSync(path.join(finalAppDir, exePkg.filename), exePkg.buffer);
  fs.writeFileSync(path.join(finalAppDir, 'Readme.txt'), readmeBuf);

  // 2. Write complete commercial suite folder: /MyApp/
  const artifacts: MyAppBuildArtifact[] = [
    {
      name: exePkg.filename,
      relativePath: `MyApp/${exePkg.filename}`,
      sizeBytes: exePkg.buffer.length,
      sha256: exePkg.sha256,
    },
    {
      name: 'Readme.txt',
      relativePath: 'MyApp/Readme.txt',
      sizeBytes: readmeBuf.length,
      sha256: readmeSha,
    },
    {
      name: finalAppZipName,
      relativePath: `MyApp/${finalAppZipName}`,
      sizeBytes: finalAppZip.length,
      sha256: finalAppZipSha,
    },
    {
      name: unixPkg.filename,
      relativePath: `MyApp/${unixPkg.filename}`,
      sizeBytes: unixPkg.buffer.length,
      sha256: unixPkg.sha256,
    },
    {
      name: innoPkg.filename,
      relativePath: `MyApp/${innoPkg.filename}`,
      sizeBytes: innoPkg.buffer.length,
      sha256: innoPkg.sha256,
    },
  ];

  const manifestBuf = Buffer.from(
    JSON.stringify(
      {
        product: 'KaylixSoft AuthShield Pro',
        setupFilename: exePkg.filename,
        setupRelease: COMMERCIAL_SETUP_RELEASE,
        coreVersion: options.appVersion,
        publisher: KAYLIX_PUBLISHER_NAME,
        publisherUrl: KAYLIX_PUBLISHER_URL,
        publisherPhone: KAYLIX_PUBLISHER_PHONE,
        organizationName: sanitizeOrgName(options.organizationName),
        licenseTier: options.licenseTier,
        port: options.port,
        includeNgrok: options.includeNgrok,
        includeKioskShortcut: options.includeKioskShortcut,
        hasCompiledDist: exePkg.hasCompiledDist,
        bundledProjectFiles: exePkg.bundledFilesCount,
        pe32Validation,
        builtAt,
        finalAppFiles: [`final_app/${exePkg.filename}`, 'final_app/Readme.txt'],
        artifacts,
      },
      null,
      2
    ),
    'utf8'
  );
  const manifestSha = crypto.createHash('sha256').update(manifestBuf).digest('hex');

  const checksumsBuf = Buffer.from(
    [
      ...artifacts.map((a) => `${a.sha256}  ${a.name}`),
      `${manifestSha}  MANIFEST.json`,
      '',
    ].join('\n'),
    'utf8'
  );
  const checksumsSha = crypto.createHash('sha256').update(checksumsBuf).digest('hex');

  fs.writeFileSync(path.join(myAppDir, exePkg.filename), exePkg.buffer);
  fs.writeFileSync(path.join(myAppDir, 'Readme.txt'), readmeBuf);
  fs.writeFileSync(path.join(myAppDir, finalAppZipName), finalAppZip);
  fs.writeFileSync(path.join(myAppDir, unixPkg.filename), unixPkg.buffer);
  fs.chmodSync(path.join(myAppDir, unixPkg.filename), 0o755);
  fs.writeFileSync(path.join(myAppDir, innoPkg.filename), innoPkg.buffer);
  fs.writeFileSync(path.join(myAppDir, 'MANIFEST.json'), manifestBuf);
  fs.writeFileSync(path.join(myAppDir, 'SHA256SUMS.txt'), checksumsBuf);

  // Clean up legacy .cmd / old zip names in MyApp if present
  for (const legacy of [
    `KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_${options.appVersion}_SETUP.cmd`,
    `KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_${options.appVersion}_MyApp.zip`,
  ]) {
    const legacyPath = path.join(myAppDir, legacy);
    if (fs.existsSync(legacyPath)) {
      fs.unlinkSync(legacyPath);
    }
  }

  artifacts.push(
    {
      name: 'MANIFEST.json',
      relativePath: 'MyApp/MANIFEST.json',
      sizeBytes: manifestBuf.length,
      sha256: manifestSha,
    },
    {
      name: 'SHA256SUMS.txt',
      relativePath: 'MyApp/SHA256SUMS.txt',
      sizeBytes: checksumsBuf.length,
      sha256: checksumsSha,
    }
  );

  return {
    folderPath: 'MyApp',
    finalAppPath: 'final_app',
    builtAt,
    hasCompiledDist: exePkg.hasCompiledDist,
    bundledProjectFiles: exePkg.bundledFilesCount,
    pe32Validation,
    artifacts,
  };
}

export function inspectMyAppDistributionFolder(rootDir: string): {
  exists: boolean;
  folderPath: string;
  finalAppExists: boolean;
  builtAt: string | null;
  pe32Validation: Pe32ValidationReport | null;
  artifacts: MyAppBuildArtifact[];
} {
  const myAppDir = path.resolve(rootDir, 'MyApp');
  const finalAppExe = path.resolve(rootDir, 'final_app', COMMERCIAL_EXE_FILENAME);
  const manifestPath = path.join(myAppDir, 'MANIFEST.json');
  if (!fs.existsSync(myAppDir) || !fs.existsSync(manifestPath)) {
    return {
      exists: false,
      folderPath: 'MyApp',
      finalAppExists: fs.existsSync(finalAppExe),
      builtAt: null,
      pe32Validation: null,
      artifacts: [],
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      builtAt?: string;
      pe32Validation?: Pe32ValidationReport;
      artifacts?: MyAppBuildArtifact[];
    };
    const artifacts = (parsed.artifacts ?? []).filter((a) =>
      fs.existsSync(path.join(myAppDir, a.name))
    );
    return {
      exists: artifacts.length > 0,
      folderPath: 'MyApp',
      finalAppExists: fs.existsSync(finalAppExe),
      builtAt: parsed.builtAt ?? null,
      pe32Validation: parsed.pe32Validation ?? null,
      artifacts,
    };
  } catch {
    return {
      exists: false,
      folderPath: 'MyApp',
      finalAppExists: fs.existsSync(finalAppExe),
      builtAt: null,
      pe32Validation: null,
      artifacts: [],
    };
  }
}
