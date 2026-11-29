import React, { useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Database,
  Lock,
  Play,
  RefreshCw,
  Server,
  Shield,
  Wrench,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';

interface HealthProbe {
  status: string;
  suite: string;
  dbEngine: string;
  dbQueryMs: number;
  logCipher: string;
  encryptionKeySource: string;
  counts: Record<string, number>;
  timestamp: string;
}

type SchemaDomain = 'all' | 'users' | 'subscriptions' | 'access_logs' | 'equipment_maintenance';

const SCHEMA_SQL_BLOCKS: Record<
  Exclude<SchemaDomain, 'all'>,
  { label: string; tables: string; sql: string }
> = {
  users: {
    label: 'Users & RBAC',
    tables: 'roles, permissions, role_permissions, users, user_location_scopes',
    sql: `-- 1. USERS & 3-TIER RBAC IDENTITY CORE (SQLite WAL)
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,              -- 'director_admin' | 'location_manager' | 'front_desk' | 'standard_member'
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  hierarchy_level INTEGER NOT NULL,       -- 100 = Director, 70 = Manager, 40 = Staff, 10 = Member
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,              -- e.g. 'logs.decrypt', 'sync.manage', 'maintenance.write'
  resource TEXT NOT NULL,
  action TEXT NOT NULL,
  scope_tier TEXT NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL,
  permission_id INTEGER NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role_id INTEGER NOT NULL,
  member_id INTEGER,                      -- Linked member record for standard_member accounts
  password_hash TEXT NOT NULL,            -- scrypt(password, 16-byte salt, 64B)
  pin_hash TEXT NOT NULL,                 -- scrypt(6-digit PIN, 16-byte salt, 64B)
  biometric_token TEXT NOT NULL UNIQUE,   -- Fingerprint / facial template reference
  serial_key TEXT NOT NULL UNIQUE,        -- Hardware / staff serial credential
  qr_login_token TEXT NOT NULL UNIQUE,    -- Signed HMAC-SHA256 QR token
  status TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'suspended' | 'locked'
  dashboard_layout_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (role_id) REFERENCES roles(id),
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS user_location_scopes (
  user_id INTEGER NOT NULL,
  location_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, location_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);`,
  },
  subscriptions: {
    label: 'Subscriptions',
    tables: 'subscription_plans, members, member_payments, notification_queue',
    sql: `-- 2. SUBSCRIPTIONS, MEMBERS & AUTOMATED 3-DAY EXPIRATION QUEUE
CREATE TABLE IF NOT EXISTS subscription_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  target_audience TEXT NOT NULL,
  monthly_price_ngn INTEGER NOT NULL DEFAULT 45000,
  monthly_price_cents INTEGER NOT NULL,
  duration_days INTEGER NOT NULL,
  access_zones TEXT NOT NULL,             -- JSON/CSV zones allowed
  guest_passes INTEGER NOT NULL DEFAULT 0,
  biometric_enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Nigeria',
  state_region TEXT NOT NULL DEFAULT 'Lagos',
  local_province TEXT NOT NULL DEFAULT 'Ikeja',
  location_id INTEGER NOT NULL,
  plan_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'expiring_soon' | 'overdue' | 'suspended'
  subscription_start TEXT NOT NULL,       -- ISO-8601 UTC timestamp
  subscription_end TEXT NOT NULL,         -- Indexed for <5ms turnstile validity checks
  serial_code TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  pin_hint TEXT NOT NULL,
  pin_customized INTEGER NOT NULL DEFAULT 0,
  fingerprint_template_id TEXT NOT NULL UNIQUE,
  face_vector_id TEXT NOT NULL UNIQUE,
  qr_secret_token TEXT NOT NULL UNIQUE,
  reminder_3day_sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (location_id) REFERENCES locations(id),
  FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
);

CREATE TABLE IF NOT EXISTS member_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  receipt_number TEXT NOT NULL UNIQUE,
  payment_method TEXT NOT NULL CHECK(payment_method IN ('bank_transfer', 'pos_card')),
  bank_transfer_last6 TEXT NOT NULL DEFAULT '',
  pos_serial_code TEXT NOT NULL DEFAULT '',
  bank_or_terminal TEXT NOT NULL DEFAULT '',
  amount_ngn INTEGER NOT NULL DEFAULT 0,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  plan_name TEXT NOT NULL DEFAULT '',
  facility_type TEXT NOT NULL DEFAULT 'Gym',
  verified_by TEXT NOT NULL,
  confirmation_status TEXT NOT NULL DEFAULT 'pending_confirmation',
  confirmed_by TEXT,
  confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  recipient_email TEXT NOT NULL,
  notification_type TEXT NOT NULL,        -- 'expiration_3day' | 'overdue_lockout'
  days_remaining INTEGER NOT NULL,
  subject TEXT NOT NULL,
  body_preview TEXT NOT NULL,
  dispatch_status TEXT NOT NULL DEFAULT 'sent',
  scheduled_for TEXT NOT NULL,
  sent_at TEXT,
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_members_serial ON members(serial_code);
CREATE INDEX IF NOT EXISTS idx_members_fingerprint ON members(fingerprint_template_id);
CREATE INDEX IF NOT EXISTS idx_members_face ON members(face_vector_id);
CREATE INDEX IF NOT EXISTS idx_members_qr ON members(qr_secret_token);
CREATE INDEX IF NOT EXISTS idx_members_status_end ON members(status, subscription_end);
CREATE INDEX IF NOT EXISTS idx_member_payments_member ON member_payments(member_id, created_at DESC);`,
  },
  access_logs: {
    label: 'AccessLogs (Encrypted)',
    tables: 'access_logs, security_alerts, rbac_audit_logs',
    sql: `-- 3. ENCRYPTED ACCESS LOGS (AES-256-GCM + SHA-256 TAMPER-EVIDENT HASH CHAIN)
CREATE TABLE IF NOT EXISTS access_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER,
  member_name_masked TEXT NOT NULL,       -- PII-masked preview (e.g. 'A*** O***')
  location_id INTEGER NOT NULL,
  gate_label TEXT NOT NULL,
  auth_method TEXT NOT NULL,              -- 'fingerprint' | 'face' | 'qr' | 'serial' | 'pin' | 'rfid'
  decision TEXT NOT NULL,                 -- 'granted' | 'denied'
  deny_reason TEXT,
  latency_ms REAL NOT NULL,               -- Gate lookup latency (< 5 ms target)
  ciphertext TEXT NOT NULL,               -- Base64 AES-256-GCM encrypted full JSON payload
  iv TEXT NOT NULL,                       -- Base64 96-bit unique random nonce per row
  auth_tag TEXT NOT NULL,                 -- Base64 128-bit GCM authentication tag
  prev_hash TEXT NOT NULL,                -- SHA-256 entry_hash of row (id - 1) or 'GENESIS'
  entry_hash TEXT NOT NULL,               -- SHA-256(prev_hash || '|' || ciphertext || '|' || created_at)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL,
  FOREIGN KEY (location_id) REFERENCES locations(id)
);

CREATE TABLE IF NOT EXISTS security_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  severity TEXT NOT NULL,                 -- 'low' | 'medium' | 'high' | 'critical'
  alert_type TEXT NOT NULL,
  location_id INTEGER NOT NULL,
  member_id INTEGER,
  title TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',    -- 'open' | 'acknowledged' | 'resolved'
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT,
  FOREIGN KEY (location_id) REFERENCES locations(id),
  FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS rbac_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  required_permission TEXT NOT NULL,
  decision TEXT NOT NULL,                 -- 'allowed' | 'denied'
  details TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_access_logs_created ON access_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_logs_member_created ON access_logs(member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_logs_decision ON access_logs(decision, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_logs_location ON access_logs(location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_status_created ON security_alerts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rbac_audit_created ON rbac_audit_logs(created_at DESC);`,
  },
  equipment_maintenance: {
    label: 'EquipmentMaintenance & Sync',
    tables: 'equipment_maintenance, locations, sync_devices',
    sql: `-- 4. EQUIPMENT MAINTENANCE, MULTI-SITE LOCATIONS & ENCRYPTED REAL-TIME SYNC
CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  ngrok_url TEXT NOT NULL,
  tunnel_status TEXT NOT NULL DEFAULT 'online',
  active_gates INTEGER NOT NULL DEFAULT 4,
  latency_ms INTEGER NOT NULL DEFAULT 18,
  last_heartbeat TEXT NOT NULL DEFAULT (datetime('now')),
  sync_version TEXT NOT NULL DEFAULT 'v2026.11.27-enc'
);

CREATE TABLE IF NOT EXISTS equipment_maintenance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_code TEXT NOT NULL UNIQUE,
  equipment_name TEXT NOT NULL,
  category TEXT NOT NULL,                 -- 'Cardio' | 'Strength' | 'Access Gate' | 'HVAC'
  location_id INTEGER NOT NULL,
  condition_status TEXT NOT NULL DEFAULT 'operational', -- 'operational' | 'needs_service' | 'out_of_service'
  last_inspected_at TEXT NOT NULL,
  next_due_at TEXT NOT NULL,
  inspector_name TEXT NOT NULL,
  notes TEXT NOT NULL,
  FOREIGN KEY (location_id) REFERENCES locations(id)
);

CREATE TABLE IF NOT EXISTS sync_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,                 -- 'Windows 10/11' | 'macOS' | 'Android' | 'iOS'
  location_id INTEGER NOT NULL,
  app_version TEXT NOT NULL,
  encryption_cipher TEXT NOT NULL DEFAULT 'AES-256-GCM + TLS 1.3',
  sync_status TEXT NOT NULL DEFAULT 'synced',
  last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
  device_fingerprint TEXT NOT NULL UNIQUE,
  FOREIGN KEY (location_id) REFERENCES locations(id)
);

CREATE INDEX IF NOT EXISTS idx_equipment_location_status
  ON equipment_maintenance(location_id, condition_status);`,
  },
};

const DATA_MODELS = [
  {
    table: 'Users (users, roles, permissions, user_location_scopes)',
    tier: 'RBAC Identity Core',
    columns:
      'users(id, email UNIQUE, full_name, role_id FK, member_id FK, password_hash scrypt, pin_hash scrypt, biometric_token UNIQUE, serial_key UNIQUE, qr_login_token UNIQUE, status) · roles(code, hierarchy_level) · user_location_scopes(user_id, location_id PK)',
    indexes: 'idx_users_role(role_id), PK(role_id, permission_id), PK(user_id, location_id)',
  },
  {
    table: 'Subscriptions (subscription_plans, members, member_payments)',
    tier: 'Low-Latency Gate Validation',
    columns:
      'subscription_plans(code, name, monthly_price_ngn, duration_days, access_zones) · members(member_code, location_id FK, plan_id FK, status, subscription_start, subscription_end, serial_code, pin_hash, fingerprint_template_id, face_vector_id, qr_secret_token, reminder_3day_sent)',
    indexes:
      'idx_members_fingerprint, idx_members_face, idx_members_qr, idx_members_serial, idx_members_status_end(status, subscription_end)',
  },
  {
    table: 'AccessLogs (access_logs, security_alerts, rbac_audit_logs)',
    tier: 'AES-256-GCM Chained Audit',
    columns:
      'access_logs(id, member_id, member_name_masked, location_id, gate_label, auth_method, decision, deny_reason, latency_ms, ciphertext AES-256-GCM, iv 96-bit, auth_tag 128-bit, prev_hash, entry_hash SHA-256, created_at)',
    indexes:
      'idx_access_logs_created, idx_access_logs_member_created, idx_access_logs_decision, idx_access_logs_location',
  },
  {
    table: 'EquipmentMaintenance (equipment_maintenance)',
    tier: 'Daily Hardware Safety',
    columns:
      'id, asset_code UNIQUE, equipment_name, category, location_id FK, condition_status, last_inspected_at, next_due_at, inspector_name, notes',
    indexes: 'idx_equipment_location_status(location_id, condition_status), UNIQUE(asset_code)',
  },
  {
    table: 'Real-Time Sync (locations, sync_devices, notification_queue)',
    tier: 'Multi-Site ngrok & Encrypted Sync',
    columns:
      'locations(code, ngrok_url, tunnel_status, active_gates, latency_ms, sync_version) · sync_devices(device_name, platform, encryption_cipher, sync_status, device_fingerprint)',
    indexes: 'UNIQUE(locations.code), UNIQUE(sync_devices.device_fingerprint), idx_notifications_member',
  },
];

const API_GROUPS = [
  {
    title: '1. Authentication & Session Endpoints',
    icon: 'shield' as const,
    scope: 'Multi-method auth (Password, PIN, Biometric, QR, Serial) with scrypt hashing & 12h HS256 Bearer tokens',
    endpoints: [
      {
        method: 'GET',
        path: '/api/auth/status',
        perm: 'Public',
        desc: 'Checks whether the Director Admin workspace has been initialized and returns active branding metadata.',
      },
      {
        method: 'POST',
        path: '/api/auth/bootstrap',
        perm: 'Public (One-Time)',
        desc: 'Claims initial Director Admin account with scrypt-hashed password & 6-digit security PIN; locks automatically afterward.',
      },
      {
        method: 'POST',
        path: '/api/auth/login',
        perm: 'Public Auth Gate',
        desc: 'Authenticates staff or members via password, PIN, biometric token, signed QR pass, or serial key; issues HS256 JWT and writes RBAC audit log.',
      },
      {
        method: 'GET',
        path: '/api/auth/me',
        perm: 'Bearer JWT',
        desc: 'Returns the verified principal profile, role hierarchy level, effective permission set, and authorized location IDs.',
      },
    ],
  },
  {
    title: '2. Entry Validation & Encrypted Audit Logging Endpoints',
    icon: 'lock' as const,
    scope: 'Sub-5ms turnstile checks writing AES-256-GCM encrypted, SHA-256 hash-chained AccessLogs on every attempt',
    endpoints: [
      {
        method: 'POST',
        path: '/api/access/verify',
        perm: 'Turnstile Gate Endpoint',
        desc: 'Validates fingerprint, facial vector, signed QR pass, RFID/NFC card, serial code, or PIN against subscription_end; blocks overdue accounts, encrypts payload with AES-256-GCM + 96-bit IV, chains SHA-256 entry_hash, and broadcasts live SSE event.',
      },
      {
        method: 'GET',
        path: '/api/logs',
        perm: 'logs.read_metadata',
        desc: 'Returns location-scoped encrypted AccessLogs metadata (masked names, ciphertext, IV, auth_tag, prev_hash, entry_hash) without exposing raw PII.',
      },
      {
        method: 'POST',
        path: '/api/logs/:id/decrypt',
        perm: 'logs.decrypt (Director)',
        desc: 'Verifies GCM auth tag and decrypts a single AES-256-GCM AccessLogs payload server-side, recording an immutable decryption audit entry.',
      },
      {
        method: 'GET',
        path: '/api/logs/verify-chain',
        perm: 'logs.verify_chain',
        desc: 'Recomputes SHA-256(prev_hash | ciphertext | created_at) sequentially across all AccessLogs to prove zero tampering or row deletion.',
      },
      {
        method: 'GET',
        path: '/api/reports/export/encrypted-audit.json',
        perm: 'logs.verify_chain',
        desc: 'Exports location-scoped AES-256-GCM + SHA-256 chained audit archive signed under KaylixSoft AuthShield.',
      },
    ],
  },
  {
    title: '3. Real-Time Sync, SSE Streams & Multi-Site Tunnel Endpoints',
    icon: 'sync' as const,
    scope: 'Live Server-Sent Events push stream + AES-256-GCM / TLS 1.3 multi-device & multi-branch synchronization',
    endpoints: [
      {
        method: 'GET',
        path: '/api/events/stream',
        perm: 'Bearer JWT (SSE)',
        desc: 'Persistent text/event-stream channel pushing real-time turnstile entries, security threat alerts, sync heartbeats, and maintenance updates.',
      },
      {
        method: 'GET / POST',
        path: '/api/sync/devices',
        perm: 'sync.manage',
        desc: 'Lists and enrolls Windows 10/11, macOS, Android, and iOS sync nodes bound by unique device_fingerprint and AES-256-GCM + TLS 1.3 cipher.',
      },
      {
        method: 'POST',
        path: '/api/sync/trigger',
        perm: 'sync.manage',
        desc: 'Triggers immediate encrypted state delta synchronization across all active nodes and emits sync_completed SSE broadcast.',
      },
      {
        method: 'PATCH',
        path: '/api/sync/devices/:id',
        perm: 'sync.manage',
        desc: 'Updates device sync status (synced / paused / revoked) and records the administrative action in rbac_audit_logs.',
      },
      {
        method: 'GET / POST / PATCH',
        path: '/api/locations & /api/locations/:id/tunnel',
        perm: 'locations.manage_tunnels',
        desc: 'Registers branch locations and validates HTTPS ngrok remote monitoring tunnels with live heartbeat latency.',
      },
    ],
  },
  {
    title: '4. Subscriptions, Equipment Maintenance & RBAC Governance',
    icon: 'wrench' as const,
    scope: 'Role-scoped operations filtered by user_location_scopes (global for Director Admin, assigned sites for Manager)',
    endpoints: [
      {
        method: 'GET / POST / POST',
        path: '/api/plans · /api/members · /api/members/:id/renew',
        perm: 'members.read / members.write',
        desc: 'Manages subscription plans, member biometric/QR/PIN enrollment, renewals, and automated 3-day expiration alerts.',
      },
      {
        method: 'GET / POST / PATCH',
        path: '/api/maintenance & /api/maintenance/:id',
        perm: 'maintenance.read / maintenance.write',
        desc: 'Logs daily EquipmentMaintenance inspections, condition statuses (operational / needs_service / out_of_service), and next service due dates.',
      },
      {
        method: 'GET / POST / PUT',
        path: '/api/admin/rbac/overview · /api/admin/users · /api/admin/roles/:roleId/permissions',
        perm: 'rbac.manage (Director)',
        desc: 'Administers RBAC roles, permission assignments, user provisioning, location scopes, and security audit inspection.',
      },
      {
        method: 'GET',
        path: '/api/member/me · /api/member/me/qr-pass',
        perm: 'member.self_read / self_qr',
        desc: 'Self-service member portal returning strictly owned subscription standing, signed mobile QR pass, and personal attendance.',
      },
    ],
  },
];

export const ArchitectureDocsPanel: React.FC = () => {
  const [health, setHealth] = useState<HealthProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [selectedSchema, setSelectedSchema] = useState<SchemaDomain>('all');
  const [copiedSql, setCopiedSql] = useState(false);
  const [testEndpoint, setTestEndpoint] = useState('/api/logs/verify-chain');
  const [testResult, setTestResult] = useState<{
    status: number;
    latencyMs: number;
    body: unknown;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  const displayedSql =
    selectedSchema === 'all'
      ? Object.values(SCHEMA_SQL_BLOCKS)
          .map((block) => block.sql)
          .join('\n\n')
      : SCHEMA_SQL_BLOCKS[selectedSchema].sql;

  async function copySqlToClipboard() {
    try {
      await navigator.clipboard.writeText(displayedSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setCopiedSql(false);
    }
  }

  async function runHealthProbe() {
    setProbing(true);
    try {
      const res = await apiRequest<HealthProbe>('/api/health', { skipAuth: true });
      setHealth(res);
    } finally {
      setProbing(false);
    }
  }

  async function runEndpointTest() {
    setTesting(true);
    const start = performance.now();
    try {
      const res = await apiRequest<unknown>(testEndpoint);
      setTestResult({
        status: 200,
        latencyMs: Number((performance.now() - start).toFixed(1)),
        body: res,
      });
    } catch (err) {
      const latencyMs = Number((performance.now() - start).toFixed(1));
      if (err instanceof ApiError) {
        setTestResult({
          status: err.status,
          latencyMs,
          body: err.payload ?? { error: err.message },
        });
      } else {
        setTestResult({
          status: 500,
          latencyMs,
          body: { error: err instanceof Error ? err.message : 'Request failed' },
        });
      }
    } finally {
      setTesting(false);
    }
  }

  function renderGroupIcon(icon: 'shield' | 'lock' | 'sync' | 'wrench') {
    switch (icon) {
      case 'shield':
        return <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'lock':
        return <Lock className="w-4 h-4 text-orange-600 dark:text-orange-400" />;
      case 'sync':
        return <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      case 'wrench':
        return <Wrench className="w-4 h-4 text-slate-600 dark:text-slate-400" />;
      default:
        return <Server className="w-4 h-4 text-slate-500" />;
    }
  }

  return (
    <div className="space-y-6">
      {/* Live Backend & Low-Latency Health Probe */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold">
              KaylixSoft AuthShield — Database Schema, Encrypted Audit & REST API Architecture
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Low-latency SQLite WAL relational engine covering Users, Subscriptions, AES-256-GCM
              hash-chained AccessLogs, EquipmentMaintenance, and real-time encrypted sync.
            </p>
          </div>
          <button
            type="button"
            onClick={runHealthProbe}
            disabled={probing}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            {probing ? 'Probing Backend...' : 'Run Live /api/health Probe'}
          </button>
        </div>

        {health && (
          <div className="p-4 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <div className="text-slate-400 text-[11px]">Application Suite</div>
              <div className="mt-1 text-orange-400 font-semibold">{health.suite}</div>
            </div>
            <div>
              <div className="text-slate-400 text-[11px]">Database Engine & Latency</div>
              <div className="mt-1 text-emerald-400 tabular-nums">
                {health.dbEngine} · {health.dbQueryMs} ms
              </div>
            </div>
            <div>
              <div className="text-slate-400 text-[11px]">Audit Encryption Pipeline</div>
              <div className="mt-1 text-blue-300">{health.logCipher}</div>
            </div>
            <div>
              <div className="text-slate-400 text-[11px]">Live Row Counts</div>
              <div className="mt-1 tabular-nums">
                {health.counts.members} members · {health.counts.encryptedLogs} logs ·{' '}
                {health.counts.roles} roles · {health.counts.permissions} perms
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Interactive SQL DDL Schema Explorer */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-base font-semibold">
                SQLite WAL Relational Database Schema (DDL)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Production schema for Users, Subscriptions, AES-256-GCM AccessLogs, and
              EquipmentMaintenance with foreign-key enforcement and covering indexes.
            </p>
          </div>
          <button
            type="button"
            onClick={copySqlToClipboard}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {copiedSql ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                Copied SQL DDL
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy SQL DDL
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: 'All Core Tables' },
              { id: 'users', label: 'Users & RBAC' },
              { id: 'subscriptions', label: 'Subscriptions' },
              { id: 'access_logs', label: 'AccessLogs (AES-256-GCM)' },
              { id: 'equipment_maintenance', label: 'EquipmentMaintenance & Sync' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedSchema(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                selectedSchema === tab.id
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <pre className="p-4 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-96 leading-relaxed">
          {displayedSql}
        </pre>
      </section>

      {/* Optimized Database Schema Summary Table */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h3 className="font-display text-base font-semibold">
            Relational Data Models & Low-Latency Index Matrix
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Entity / Tables</th>
                <th className="py-2.5 px-3 font-medium">Domain Tier</th>
                <th className="py-2.5 px-3 font-medium">Key Schema Columns</th>
                <th className="py-2.5 pl-3 font-medium">Low-Latency Indexes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {DATA_MODELS.map((m) => (
                <tr key={m.table} className="align-top">
                  <td className="py-3 pr-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {m.table}
                  </td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {m.tier}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {m.columns}
                  </td>
                  <td className="py-3 pl-3 font-mono text-[11px] text-blue-700 dark:text-blue-400 leading-relaxed">
                    {m.indexes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live RBAC Endpoint Authorization Tester */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              Live REST Endpoint & RBAC Authorization Tester
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Invoke any endpoint using your active Bearer session to observe real{' '}
              <code className="font-mono">200 OK</code> responses or{' '}
              <code className="font-mono">403 Forbidden</code> RBAC enforcement.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select REST endpoint to test"
              value={testEndpoint}
              onChange={(e) => setTestEndpoint(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="/api/auth/me">[Auth] GET /api/auth/me</option>
              <option value="/api/logs/verify-chain">
                [Encrypted Audit] GET /api/logs/verify-chain
              </option>
              <option value="/api/sync/devices">[Sync] GET /api/sync/devices</option>
              <option value="/api/maintenance">[Equipment] GET /api/maintenance</option>
              <option value="/api/reports/multi-location">
                [Manager] GET /api/reports/multi-location
              </option>
              <option value="/api/admin/rbac/overview">
                [Director] GET /api/admin/rbac/overview
              </option>
              <option value="/api/member/me/qr-pass">
                [Member] GET /api/member/me/qr-pass
              </option>
            </select>
            <button
              type="button"
              onClick={runEndpointTest}
              disabled={testing}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white hover:opacity-90 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {testing ? 'Testing...' : 'Execute Request'}
            </button>
          </div>
        </div>

        {testResult && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span
                className={
                  testResult.status >= 200 && testResult.status < 300
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'text-red-700 dark:text-red-400 font-semibold'
                }
              >
                HTTP {testResult.status}{' '}
                {testResult.status === 200
                  ? 'OK'
                  : testResult.status === 403
                    ? 'Forbidden'
                    : 'Response'}
              </span>
              <span className="text-slate-500 tabular-nums">{testResult.latencyMs} ms</span>
            </div>
            <pre className="p-4 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-60 leading-relaxed">
              {JSON.stringify(testResult.body, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* REST API Specifications by Domain */}
      <div className="space-y-4">
        {API_GROUPS.map((group) => (
          <section
            key={group.title}
            className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div>
              <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                {renderGroupIcon(group.icon)}
                {group.title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{group.scope}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Method</th>
                    <th className="py-2 px-3 font-medium">Endpoint Path</th>
                    <th className="py-2 px-3 font-medium">Auth / Permission</th>
                    <th className="py-2 pl-3 font-medium">Specification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {group.endpoints.map((ep) => (
                    <tr key={ep.path} className="align-top">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                        {ep.method}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {ep.path}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {ep.perm}
                      </td>
                      <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-400">{ep.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
