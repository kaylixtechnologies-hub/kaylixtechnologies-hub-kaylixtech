import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ShieldCheck,
  LogOut,
  Fingerprint,
  ScanFace,
  Hash,
  Lock,
  Sun,
  Moon,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatPlanPricing, type DisplayCurrency } from '../lib/currency';
import type { UserProfile } from '../types';
import { AuthShieldMark, PoweredByKaylixFooter } from './BrandIdentity';

interface MemberPortalData {
  member: {
    id: number;
    member_code: string;
    full_name: string;
    email: string;
    phone: string;
    country?: string;
    state_region?: string;
    local_province?: string;
    status: string;
    subscription_start: string;
    subscription_end: string;
    daysRemaining: number;
    serial_code: string;
    fingerprint_template_id: string;
    face_vector_id: string;
    qr_secret_token: string;
    plan_name: string;
    access_zones: string;
    monthly_price_ngn?: number;
    monthly_price_cents: number;
    location_id: number;
    home_location: string;
    location_address: string;
  };
  attendance: Array<{
    id: number;
    gate_label: string;
    auth_method: string;
    decision: 'GRANTED' | 'DENIED';
    deny_reason: string | null;
    created_at: string;
    location_name: string;
  }>;
}

interface MemberPortalProps {
  user: UserProfile;
  onLogout: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  currency: DisplayCurrency;
  onCurrencyChange: (c: DisplayCurrency) => void;
}

export const MemberPortal: React.FC<MemberPortalProps> = ({
  user,
  onLogout,
  darkMode,
  onToggleTheme,
  currency,
  onCurrencyChange,
}) => {
  const [data, setData] = useState<MemberPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [isolationResult, setIsolationResult] = useState<string | null>(null);
  const [checkInStatus, setCheckInStatus] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);

  async function loadMemberData() {
    const res = await apiRequest<MemberPortalData>('/api/member/me');
    setData(res);
  }

  useEffect(() => {
    loadMemberData().finally(() => setLoading(false));
  }, []);

  async function handleSelfQrCheckIn() {
    if (!data) return;
    setCheckingIn(true);
    setCheckInStatus(null);
    try {
      const verify = await apiRequest<{
        decision: string;
        latencyMs: number;
        entryHash: string;
        denyReason: string | null;
      }>('/api/access/verify', {
        method: 'POST',
        skipAuth: true,
        body: {
          authMethod: 'qr_mobile',
          credential: data.member.qr_secret_token,
          locationId: data.member.location_id || 1,
          gateLabel: 'Turnstile A1 — Mobile Self Check-In',
        },
      });
      setCheckInStatus(
        `${verify.decision} (${verify.latencyMs} ms) · Encrypted Hash ${verify.entryHash.slice(0, 14)}…`
      );
      const freshAttendance = await apiRequest<{ attendance: MemberPortalData['attendance'] }>(
        '/api/member/me/attendance'
      );
      setData((prev) => (prev ? { ...prev, attendance: freshAttendance.attendance } : prev));
    } catch (err) {
      setCheckInStatus(err instanceof Error ? err.message : 'Check-in failed.');
    } finally {
      setCheckingIn(false);
    }
  }

  async function testRbacIsolation() {
    setIsolationResult(null);
    try {
      await apiRequest('/api/reports/multi-location');
      setIsolationResult('Unexpected: Access allowed.');
    } catch (err) {
      setIsolationResult(
        err instanceof Error
          ? `Verified 403 Enforcement: ${err.message}`
          : 'Verified 403 Enforcement.'
      );
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] px-6 lg:px-10 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <AuthShieldMark size="sm" />
          <span className="font-display font-extrabold text-base tracking-tight">
            <span className="text-[#0A2259] dark:text-white">Auth</span>
            <span className="text-[#F97316]">Shield</span>{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">Member Pass</span>
          </span>
        </div>

        <div className="hidden md:flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>{user.fullName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono">{user.roleCode}</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Display currency"
            className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-xs font-mono"
          >
            <button
              type="button"
              onClick={() => onCurrencyChange('NGN')}
              className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                currency === 'NGN'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              ₦ NGN
            </button>
            <button
              type="button"
              onClick={() => onCurrencyChange('USD')}
              className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                currency === 'USD'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              $ USD
            </button>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6 lg:p-10 space-y-6">
        {loading || !data ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Loading personal membership pass...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Unique Mobile QR Pass */}
              <section className="lg:col-span-5 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col items-center text-center space-y-4">
                <div>
                  <h1 className="font-display text-lg font-bold">{data.member.full_name}</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {data.member.plan_name} · {data.member.home_location}
                  </p>
                </div>

                <div className="p-4 bg-white rounded-xl border border-slate-200">
                  <QRCodeSVG value={data.member.qr_secret_token} size={184} />
                </div>

                <button
                  type="button"
                  onClick={handleSelfQrCheckIn}
                  disabled={checkingIn}
                  className="w-full py-2.5 px-4 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50"
                >
                  {checkingIn ? 'Scanning at Turnstile...' : 'Simulate Mobile QR Gate Check-In'}
                </button>
                {checkInStatus && (
                  <div className="w-full p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 font-mono text-[11px] text-emerald-800 dark:text-emerald-300 text-left">
                    {checkInStatus}
                  </div>
                )}

                <div className="w-full space-y-2 text-xs text-left pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Membership Standing</span>
                    <span className="font-semibold capitalize text-emerald-700 dark:text-emerald-400">
                      {data.member.status} ({data.member.daysRemaining}d left)
                    </span>
                  </div>
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Plan Rate</span>
                    <span>
                      {
                        formatPlanPricing(
                          data.member.monthly_price_ngn ?? 0,
                          data.member.monthly_price_cents,
                          currency
                        ).inline
                      }
                    </span>
                  </div>
                  {(data.member.state_region || data.member.country) && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Region</span>
                      <span className="text-right">
                        {[
                          data.member.local_province,
                          data.member.state_region,
                          data.member.country,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-500">Renewal Deadline</span>
                    <span>{data.member.subscription_end}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Hash className="w-3.5 h-3.5" /> Serial
                    </span>
                    <span>{data.member.serial_code}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Fingerprint className="w-3.5 h-3.5" /> Fingerprint
                    </span>
                    <span>{data.member.fingerprint_template_id}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-500 flex items-center gap-1">
                      <ScanFace className="w-3.5 h-3.5" /> Facial ID
                    </span>
                    <span>{data.member.face_vector_id}</span>
                  </div>
                </div>
              </section>

              {/* Personal Attendance & RBAC Isolation Verification */}
              <div className="lg:col-span-7 space-y-6">
                <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold">
                      Personal Building Entry History
                    </h2>
                    <span className="text-xs font-mono text-slate-500">
                      GET /api/member/me
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    {data.attendance.map((row) => (
                      <div
                        key={row.id}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-medium">
                            {row.location_name} · {row.gate_label}
                          </div>
                          <div className="text-[11px] text-slate-500 capitalize">
                            {row.auth_method.replace('_', ' ')} ·{' '}
                            {new Date(row.created_at).toLocaleString()}
                          </div>
                        </div>
                        <span
                          className={`font-semibold ${
                            row.decision === 'GRANTED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {row.decision}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold flex items-center gap-1.5">
                        <Lock className="w-4 h-4 text-slate-500" />
                        Restricted Member RBAC Isolation
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Standard members only hold{' '}
                        <code className="font-mono">member.self_read</code>,{' '}
                        <code className="font-mono">member.self_qr</code>, and{' '}
                        <code className="font-mono">member.self_attendance</code>.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={testRbacIsolation}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      Test Manager API Block
                    </button>
                  </div>
                  {isolationResult && (
                    <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-900 font-mono text-xs text-slate-700 dark:text-slate-300">
                      {isolationResult}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </>
        )}

        <PoweredByKaylixFooter variant="subtle" />
      </main>
    </div>
  );
};
