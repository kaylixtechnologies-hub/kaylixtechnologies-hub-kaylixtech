import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

function loadOrCreatePersistedKey(fileName: string): Buffer {
  try {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const keyPath = path.join(dataDir, fileName);
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const fresh = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, fresh.toString('hex'), { mode: 0o600 });
    return fresh;
  } catch {
    return crypto.randomBytes(32);
  }
}

// Derive a deterministic 32-byte AES-256 key from process.env.LOG_ENCRYPTION_KEY,
// or persist a cryptographically secure local key so restarts preserve log decryption and sessions.
const LOG_KEY_SOURCE = process.env.LOG_ENCRYPTION_KEY?.trim() || '';
const AES_KEY: Buffer = LOG_KEY_SOURCE
  ? crypto.createHash('sha256').update(LOG_KEY_SOURCE).digest()
  : loadOrCreatePersistedKey('.log_key');

const SESSION_SECRET: Buffer = process.env.SESSION_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET.trim()).digest()
  : loadOrCreatePersistedKey('.session_secret');

const QR_SIGNING_SECRET: Buffer = process.env.LOG_ENCRYPTION_KEY?.trim()
  ? crypto.createHash('sha256').update(`qr:${process.env.LOG_ENCRYPTION_KEY.trim()}`).digest()
  : crypto.createHash('sha256').update(Buffer.concat([Buffer.from('qr:'), SESSION_SECRET])).digest();

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export function encryptLogPayload(payload: Record<string, unknown>): EncryptedPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv);
  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptLogPayload(
  ciphertextB64: string,
  ivB64: string,
  authTagB64: string
): Record<string, unknown> {
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(authTagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>;
}

export function computeChainHash(
  prevHash: string,
  ciphertext: string,
  timestampIso: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}|${ciphertext}|${timestampIso}`)
    .digest('hex');
}

export interface SessionTokenClaims {
  sub: number;
  email: string;
  role: string;
  exp: number;
  iat: number;
}

export function signSessionToken(userId: number, email: string, role: string): string {
  const now = Math.floor(Date.now() / 1000);
  const claims: SessionTokenClaims = {
    sub: userId,
    email,
    role,
    iat: now,
    exp: now + 60 * 60 * 12, // 12 hours
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');
  return `${headerB64}.${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionTokenClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!claims.exp || claims.exp < now) return null;
    return claims;
  } catch {
    return null;
  }
}

export function generateSignedQrToken(memberCode: string, serialCode: string): string {
  const sig = crypto
    .createHmac('sha256', QR_SIGNING_SECRET)
    .update(`${memberCode}:${serialCode}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `AUTHS|${memberCode}|${serialCode}|${sig}`;
}

export function getEncryptionKeySourceMode(): 'environment' | 'ephemeral_memory' {
  return LOG_KEY_SOURCE ? 'environment' : 'ephemeral_memory';
}
