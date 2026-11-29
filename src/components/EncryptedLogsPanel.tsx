import React, { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  Unlock,
  ShieldCheck,
  AlertTriangle,
  X,
  RefreshCw,
  Download,
  Search,
  Filter,
  FileJson,
  Fingerprint,
  ScanFace,
  QrCode,
  ScanLine,
  KeyRound,
  Hash,
  Shield,
  CreditCard,
  UserCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api';
import type { EncryptedAccessLog } from '../types';

interface EncryptedLogsPanelProps {
  canDecrypt: boolean;
}

interface AuthMethodMeta {
  code: string;
  label: string;
  factor: string;
  Icon: LucideIcon;
  iconTileClass: string;
  iconClass: string;
  activeButtonClass: string;
}

const AUTH_METHOD_CATALOG: AuthMethodMeta[] = [
  {
    code: 'fingerprint',
    label: 'Fingerprint',
    factor: 'Biometric',
    Icon: Fingerprint,
    iconTileClass:
      'bg-blue-50 dark:bg-blue-950/50 border-blue-200/80 dark:border-blue-900/70',
    iconClass: 'text-blue-700 dark:text-blue-400',
    activeButtonClass:
      'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200',
  },
  {
    code: 'facial_recognition',
    label: 'Face ID',
    factor: 'Biometric',
    Icon: ScanFace,
    iconTileClass:
      'bg-teal-50 dark:bg-teal-950/50 border-teal-200/80 dark:border-teal-900/70',
    iconClass: 'text-teal-700 dark:text-teal-400',
    activeButtonClass:
      'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-900 dark:text-teal-200',
  },
  {
    code: 'qr_mobile',
    label: 'Mobile QR',
    factor: 'QR Token',
    Icon: QrCode,
    iconTileClass:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-900/70',
    iconClass: 'text-emerald-700 dark:text-emerald-400',
    activeButtonClass:
      'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200',
  },
  {
    code: 'qr_entrance',
    label: 'Entrance QR',
    factor: 'QR Scan',
    Icon: ScanLine,
    iconTileClass:
      'bg-sky-50 dark:bg-sky-950/50 border-sky-200/80 dark:border-sky-900/70',
    iconClass: 'text-sky-700 dark:text-sky-400',
    activeButtonClass:
      'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-800 text-sky-900 dark:text-sky-200',
  },
  {
    code: 'serial_code',
    label: 'Serial Code',
    factor: 'Credential',
    Icon: KeyRound,
    iconTileClass:
      'bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/70',
    iconClass: 'text-amber-700 dark:text-amber-400',
    activeButtonClass:
      'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200',
  },
  {
    code: 'pin_code',
    label: 'PIN Code',
    factor: 'Keypad',
    Icon: Hash,
    iconTileClass:
      'bg-violet-50 dark:bg-violet-950/50 border-violet-200/80 dark:border-violet-900/70',
    iconClass: 'text-violet-700 dark:text-violet-400',
    activeButtonClass:
      'bg-violet-50 dark:bg-violet-950/60 border-violet-300 dark:border-violet-800 text-violet-900 dark:text-violet-200',
  },
  {
    code: 'rfid_card',
    label: 'Card Reader',
    factor: 'RFID / NFC',
    Icon: CreditCard,
    iconTileClass:
      'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200/80 dark:border-indigo-900/70',
    iconClass: 'text-indigo-700 dark:text-indigo-400',
    activeButtonClass:
      'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200',
  },
  {
    code: 'member_code',
    label: 'Member Code',
    factor: 'Fallback ID',
    Icon: UserCheck,
    iconTileClass:
      'bg-orange-50 dark:bg-orange-950/50 border-orange-200/80 dark:border-orange-900/70',
    iconClass: 'text-orange-700 dark:text-orange-400',
    activeButtonClass:
      'bg-orange-50 dark:bg-orange-950/60 border-orange-300 dark:border-orange-800 text-orange-900 dark:text-orange-200',
  },
];

const AUTH_METHOD_MAP: Record<string, AuthMethodMeta> = Object.fromEntries(
  AUTH_METHOD_CATALOG.map((item) => [item.code, item])
);

const BIOMETRIC_CODES = new Set(['fingerprint', 'facial_recognition']);
const QR_CODES = new Set(['qr_mobile', 'qr_entrance']);

function matchesAuthMethodFilter(authMethod: string, filterValue: string): boolean {
  if (filterValue === 'ALL') return true;
  if (filterValue === 'BIOMETRIC_ALL') return BIOMETRIC_CODES.has(authMethod);
  if (filterValue === 'QR_ALL') return QR_CODES.has(authMethod);
  return authMethod === filterValue;
}

function getAuthMethodMeta(method: string): AuthMethodMeta {
  const normalized = (method || '').toLowerCase().trim();
  if (AUTH_METHOD_MAP[normalized]) {
    return AUTH_METHOD_MAP[normalized];
  }
  const formatted = normalized
    ? normalized.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
    : 'Unknown';
  return {
    code: normalized || 'unknown',
    label: formatted,
    factor: 'Auth Event',
    Icon: Shield,
    iconTileClass: 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
    iconClass: 'text-slate-600 dark:text-slate-300',
    activeButtonClass:
      'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100',
  };
}

export const EncryptedLogsPanel: React.FC<EncryptedLogsPanelProps> = ({ canDecrypt }) => {
  const [logs, setLogs] = useState<EncryptedAccessLog[]>([]);
  const [encryptionMode, setEncryptionMode] = useState<string>('environment');
  const [loading, setLoading] = useState(true);
  const [filterDecision, setFilterDecision] = useState<'ALL' | 'GRANTED' | 'DENIED'>('ALL');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [chainResult, setChainResult] = useState<{
    valid: boolean;
    checkedCount: number;
    tamperedIds: number[];
    verifiedAt: string;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [selectedLog, setSelectedLog] = useState<EncryptedAccessLog | null>(null);
  const [decryptedPayload, setDecryptedPayload] = useState<Record<string, unknown> | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [decrypting, setDecrypting] = useState(false);

  async function loadLogs() {
    setLoading(true);
    try {
      const res = await apiRequest<{ logs: EncryptedAccessLog[]; encryptionMode: string }>(
        '/api/logs'
      );
      setLogs(res.logs);
      setEncryptionMode(res.encryptionMode);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLogs();
  }, []);

  async function verifyHashChain() {
    setVerifying(true);
    try {
      const res = await apiRequest<{
        valid: boolean;
        checkedCount: number;
        tamperedIds: number[];
        verifiedAt: string;
      }>('/api/logs/verify-chain');
      setChainResult(res);
    } finally {
      setVerifying(false);
    }
  }

  async function handleDecrypt(log: EncryptedAccessLog) {
    setSelectedLog(log);
    setDecryptedPayload(null);
    setDecryptError(null);
    setDecrypting(true);
    try {
      const res = await apiRequest<{ decrypted: Record<string, unknown> }>(
        `/api/logs/${log.id}/decrypt`,
        { method: 'POST' }
      );
      setDecryptedPayload(res.decrypted);
    } catch (err) {
      setDecryptError(err instanceof Error ? err.message : 'Decryption denied.');
    } finally {
      setDecrypting(false);
    }
  }

  const methodCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const log of logs) {
      if (filterDecision !== 'ALL' && log.decision !== filterDecision) continue;
      counts[log.auth_method] = (counts[log.auth_method] || 0) + 1;
    }
    return counts;
  }, [logs, filterDecision]);

  const biometricTotalCount =
    (methodCounts.fingerprint || 0) + (methodCounts.facial_recognition || 0);
  const qrTotalCount = (methodCounts.qr_mobile || 0) + (methodCounts.qr_entrance || 0);

  const filtered = logs.filter((l) => {
    const matchesDec = filterDecision === 'ALL' || l.decision === filterDecision;
    const matchesMethod = matchesAuthMethodFilter(l.auth_method, methodFilter);
    const q = searchQuery.trim().toLowerCase();
    const meta = getAuthMethodMeta(l.auth_method);
    const matchesSearch =
      !q ||
      l.member_name_masked.toLowerCase().includes(q) ||
      l.location_name.toLowerCase().includes(q) ||
      l.gate_label.toLowerCase().includes(q) ||
      l.entry_hash.toLowerCase().includes(q) ||
      meta.label.toLowerCase().includes(q);
    return matchesDec && matchesMethod && matchesSearch;
  });

  const decisionTotalCount = useMemo(
    () =>
      filterDecision === 'ALL'
        ? logs.length
        : logs.filter((l) => l.decision === filterDecision).length,
    [logs, filterDecision]
  );

  async function downloadServerExport(endpoint: string, filename: string) {
    const token = getAuthToken();
    const res = await fetch(endpoint, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedMethodMeta = selectedLog ? getAuthMethodMeta(selectedLog.auth_method) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Encrypted Building Entry & Attendance Audit Logs
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Every turnstile event is encrypted at rest with AES-256-GCM and linked via a
            tamper-evident SHA-256 hash chain ({encryptionMode === 'environment' ? 'env key' : 'session key'}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadServerExport(
                '/api/reports/export/attendance.csv',
                `authshield-attendance-${new Date().toISOString().slice(0, 10)}.csv`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadServerExport(
                '/api/reports/export/encrypted-audit.json',
                `authshield-encrypted-chain-${new Date().toISOString().slice(0, 10)}.json`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" aria-hidden="true" /> Encrypted JSON
          </button>
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Refresh
          </button>
          <button
            type="button"
            onClick={verifyHashChain}
            disabled={verifying}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap disabled:opacity-60"
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            {verifying ? 'Verifying Chain...' : 'Verify SHA-256 Chain'}
          </button>
        </div>
      </div>

      {chainResult && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-center justify-between gap-4 ${
            chainResult.valid
              ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {chainResult.valid ? (
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {chainResult.valid
                ? `Integrity verified: All ${chainResult.checkedCount} encrypted building entry records match their chained SHA-256 hashes with zero tampering.`
                : `Integrity violation detected on log IDs: ${chainResult.tamperedIds.join(', ')}`}
            </span>
          </div>
          <span className="font-mono tabular-nums text-[11px] shrink-0">
            {new Date(chainResult.verifiedAt).toLocaleTimeString()}
          </span>
        </div>
      )}

      <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            {(['ALL', 'GRANTED', 'DENIED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={filterDecision === st}
                onClick={() => setFilterDecision(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterDecision === st
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {st === 'ALL' ? 'All Entries' : st === 'GRANTED' ? 'Granted' : 'Denied'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex items-center">
              <Filter
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="biometric-method-filter" className="sr-only">
                Filter logs by biometric authentication method
              </label>
              <select
                id="biometric-method-filter"
                aria-label="Filter logs by authentication method"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="pl-8 pr-7 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 cursor-pointer"
              >
                <option value="ALL">All Methods ({decisionTotalCount})</option>
                <option value="BIOMETRIC_ALL">
                  All Biometrics — Fingerprint &amp; Face ID ({biometricTotalCount})
                </option>
                <option value="fingerprint">
                  Fingerprint Only ({methodCounts.fingerprint || 0})
                </option>
                <option value="facial_recognition">
                  Facial Recognition Only ({methodCounts.facial_recognition || 0})
                </option>
                <option value="QR_ALL">QR Code Only — All QR ({qrTotalCount})</option>
                <option value="qr_mobile">
                  Mobile QR Pass Only ({methodCounts.qr_mobile || 0})
                </option>
                <option value="qr_entrance">
                  Entrance QR Scan Only ({methodCounts.qr_entrance || 0})
                </option>
                <option value="serial_code">
                  Serial Code Only ({methodCounts.serial_code || 0})
                </option>
                <option value="pin_code">
                  PIN Code Only ({methodCounts.pin_code || 0})
                </option>
              </select>
            </div>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter subject, method, gate..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 w-52 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              />
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
              {filtered.length} records
            </div>
          </div>
        </div>

        {/* Interactive Authentication Method Legend & Quick Filter Bar */}
        <div
          role="group"
          aria-label="Quick filter audit logs by authentication method"
          className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-100 dark:border-slate-800/80"
        >
          <button
            type="button"
            aria-pressed={methodFilter === 'ALL'}
            onClick={() => setMethodFilter('ALL')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              methodFilter === 'ALL'
                ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
            }`}
          >
            <span>All Methods</span>
            <span className="font-mono tabular-nums text-[11px] opacity-75">
              {decisionTotalCount}
            </span>
          </button>

          {AUTH_METHOD_CATALOG.map((method) => {
            const Icon = method.Icon;
            const count = methodCounts[method.code] || 0;
            const isActive =
              methodFilter === method.code ||
              (methodFilter === 'BIOMETRIC_ALL' && BIOMETRIC_CODES.has(method.code)) ||
              (methodFilter === 'QR_ALL' && QR_CODES.has(method.code));
            return (
              <button
                key={method.code}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  setMethodFilter(methodFilter === method.code ? 'ALL' : method.code)
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive
                    ? method.activeButtonClass
                    : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${method.iconClass}`} aria-hidden="true" />
                <span>{method.label}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                  {count}
                </span>
              </button>
            );
          })}

          {methodFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setMethodFilter('ALL')}
              className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              Clear filter
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Timestamp</th>
                <th className="py-2.5 px-3 font-medium">Subject</th>
                <th className="py-2.5 px-3 font-medium">Authentication Method & Gate</th>
                <th className="py-2.5 px-3 font-medium">Decision</th>
                <th className="py-2.5 px-3 font-medium">AES-256-GCM Ciphertext</th>
                <th className="py-2.5 px-3 text-right font-medium">Latency</th>
                <th className="py-2.5 pl-3 text-right font-medium">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading encrypted audit records...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center space-y-2">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      No entry audit events match the active filters.
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFilterDecision('ALL');
                        setMethodFilter('ALL');
                        setSearchQuery('');
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Reset Filters
                    </button>
                  </td>
                </tr>
              ) : (
                filtered.map((log) => {
                  const methodMeta = getAuthMethodMeta(log.auth_method);
                  const MethodIcon = methodMeta.Icon;
                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {log.member_name_masked}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            title={`${methodMeta.label} (${methodMeta.factor})`}
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-md border shrink-0 ${methodMeta.iconTileClass}`}
                          >
                            <MethodIcon
                              className={`w-3.5 h-3.5 ${methodMeta.iconClass}`}
                              aria-hidden="true"
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                {methodMeta.label}
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-slate-300 dark:text-slate-600"
                              >
                                ·
                              </span>
                              <span className={`text-[11px] font-medium ${methodMeta.iconClass}`}>
                                {methodMeta.factor}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                              {log.location_name} · {log.gate_label}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div
                          className={`font-semibold whitespace-nowrap ${
                            log.decision === 'GRANTED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {log.decision}
                        </div>
                        {log.deny_reason && (
                          <div className="text-[11px] text-red-600 dark:text-red-400 max-w-[200px] truncate">
                            {log.deny_reason}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1">
                          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[160px]">{log.ciphertext}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">
                          SHA-256: {log.entry_hash.slice(0, 14)}…
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {log.latency_ms} ms
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDecrypt(log)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                            canDecrypt
                              ? 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-700 dark:text-blue-400'
                              : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Unlock className="w-3 h-3" aria-hidden="true" />
                          Decrypt
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Decryption Inspection Modal */}
      {selectedLog && selectedMethodMeta && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Audit Log #{selectedLog.id} — AES-256-GCM Inspection
                </h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                  IV: {selectedLog.iv} · Tag: {selectedLog.auth_tag.slice(0, 14)}…
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelectedLog(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`inline-flex items-center justify-center w-8 h-8 rounded-md border shrink-0 ${selectedMethodMeta.iconTileClass}`}
                >
                  <selectedMethodMeta.Icon
                    className={`w-4 h-4 ${selectedMethodMeta.iconClass}`}
                    aria-hidden="true"
                  />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {selectedMethodMeta.label}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className={`font-medium ${selectedMethodMeta.iconClass}`}>
                      {selectedMethodMeta.factor}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {selectedLog.location_name} · {selectedLog.gate_label}
                  </div>
                </div>
              </div>
              <div
                className={`text-xs font-semibold whitespace-nowrap ${
                  selectedLog.decision === 'GRANTED'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {selectedLog.decision}
              </div>
            </div>

            {decrypting ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Verifying RBAC logs.decrypt permission and decrypting payload...
              </div>
            ) : decryptError ? (
              <div className="p-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 space-y-1">
                <div className="font-semibold">RBAC Authorization Blocked (403 Forbidden)</div>
                <p>{decryptError}</p>
              </div>
            ) : (
              <pre className="p-4 rounded-lg bg-slate-950 text-emerald-300 font-mono text-xs overflow-x-auto leading-relaxed">
                {JSON.stringify(decryptedPayload, null, 2)}
              </pre>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white hover:bg-slate-800 dark:hover:bg-blue-800 transition-colors"
              >
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

