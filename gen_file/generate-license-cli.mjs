#!/usr/bin/env node
/**
 * KaylixSoft AuthShield Pro — Personal Offline License Key Generator CLI
 * PRIVATE PUBLISHER UTILITY (Kaylix Technologies — DO NOT DISTRIBUTE TO CLIENTS)
 *
 * Usage:
 *   node gen_file/generate-license-cli.mjs --plan PROF --business "Apex Gym Lagos" --days 365
 *   node gen_file/generate-license-cli.mjs --plan ENTR --business "Elite Fitness" --hwid SYS-HW-A1B2-C3D4 --perpetual --hq
 *   node gen_file/generate-license-cli.mjs --verify PROF-8X4K-2M9Q-A7F1 [--hwid SYS-HW-A1B2-C3D4]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';

const APP_VERSION = '3.3.1';
const VALID_PLANS = new Set(['TRAL', 'BASC', 'STND', 'PROF', 'ENTR']);

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[k] = true;
      } else {
        args[k] = next;
        i++;
      }
    }
  }
  return args;
}

function getSecret(customSecret) {
  if (customSecret && String(customSecret).trim().length >= 8) return String(customSecret).trim();
  const envSec = process.env.LICENSE_SIGNING_SECRET || process.env.SESSION_SECRET || '';
  if (envSec.trim().length >= 16) return envSec.trim();
  return crypto
    .createHash('sha256')
    .update(`KaylixSoft-AuthShield-Gymnastic-Pro-3.3.1-Issuer|${os.hostname()}`)
    .digest('hex');
}

function randomSeg(len = 4) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function computeTag(planCode, seg1, seg2, hwid, secret) {
  const hw = (hwid || '').trim().toUpperCase() || 'UNIVERSAL';
  return crypto
    .createHmac('sha256', secret)
    .update(`${planCode}|${seg1}|${seg2}|${hw}|v${APP_VERSION}`)
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
}

const args = parseArgs(process.argv);
const secret = getSecret(args.secret);

if (args.verify) {
  const key = String(args.verify).trim().toUpperCase();
  const hwid = String(args.hwid || '').trim().toUpperCase();
  const m = key.match(/^(TRAL|BASC|STND|PROF|ENTR)-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-F0-9]{4})$/);
  if (!m) {
    console.error('INVALID FORMAT: Expected PLAN-XXXX-XXXX-CHK4');
    process.exit(1);
  }
  const [, plan, s1, s2, tag] = m;
  const hwOk = hwid && computeTag(plan, s1, s2, hwid, secret) === tag;
  const univOk = computeTag(plan, s1, s2, '', secret) === tag;
  if (hwOk || univOk) {
    console.log(`VALID (${plan}) — Mode: ${hwOk ? `Hardware-Locked (${hwid})` : 'Universal'}`);
    process.exit(0);
  } else {
    console.error('INVALID SIGNATURE — Secret or Hardware ID mismatch.');
    process.exit(1);
  }
}

const plan = String(args.plan || 'PROF').trim().toUpperCase();
if (!VALID_PLANS.has(plan)) {
  console.error('Invalid --plan. Use TRAL, BASC, STND, PROF, or ENTR.');
  process.exit(1);
}

const businessName = String(args.business || 'KaylixSoft Client Gym').trim();
const hwid = String(args.hwid || '').trim().toUpperCase();
const isPerpetual = plan !== 'TRAL' && Boolean(args.perpetual);
const days = plan === 'TRAL' ? 14 : isPerpetual ? 0 : Math.max(1, Number(args.days || 365));
const includeHq = Boolean(args.hq) || plan === 'PROF' || plan === 'ENTR';

const s1 = randomSeg(4);
const s2 = randomSeg(4);
const tag = computeTag(plan, s1, s2, hwid, secret);
const licenseKey = `${plan}-${s1}-${s2}-${tag}`;
const hqNetworkId = includeHq ? `KXS-HQ-${randomSeg(4)}-${randomSeg(4)}` : '';
const signatureHash = crypto
  .createHmac('sha256', secret)
  .update(`${licenseKey}|${hwid || 'UNIVERSAL'}`)
  .digest('hex');

const issuedAt = new Date().toISOString();
const expiresAt = isPerpetual ? null : new Date(Date.now() + days * 86400000).toISOString();

console.log('===================================================================');
console.log('  KAYLIXSOFT AUTHSHIELD PRO — ISSUED COMMERCIAL LICENSE KEY');
console.log('===================================================================');
console.log(`  Client / Gym   : ${businessName}`);
console.log(`  Plan Tier      : ${plan}`);
console.log(`  License Key    : ${licenseKey}`);
if (hqNetworkId) console.log(`  HQ Network ID  : ${hqNetworkId}`);
console.log(`  Hardware Lock  : ${hwid || 'UNIVERSAL'}`);
console.log(`  Validity       : ${isPerpetual ? 'Lifetime / Perpetual' : `${days} days (Expires ${expiresAt})`}`);
console.log(`  Signature Hash : ${signatureHash.slice(0, 24).toUpperCase()}`);
console.log('===================================================================');

if (args.out) {
  const outPath = String(args.out);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        product: 'KaylixSoft AuthShield Gymnastic Pro',
        version: APP_VERSION,
        publisher: 'Kaylix Technologies',
        publisherUrl: 'http://kaylixtechnologies.onrender.com',
        publisherPhone: '+2348060395329',
        licenseMode: plan === 'TRAL' ? 'trial' : 'new_key',
        planCode: plan,
        licenseKey,
        hqNetworkId: hqNetworkId || undefined,
        hardwareId: hwid || 'UNIVERSAL',
        businessName,
        isPerpetual,
        issuedAt,
        expiresAt,
        signatureHash,
      },
      null,
      2
    ),
    'utf8'
  );
  console.log(`Saved ready-to-deploy license certificate -> ${outPath}`);
}
