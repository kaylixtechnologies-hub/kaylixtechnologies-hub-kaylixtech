import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ScanLine,
  Users,
  Package,
  CalendarDays,
  Wrench,
  Settings,
  Shield,
  ShieldAlert,
  Building2,
  Fingerprint,
  Hash,
  ArrowRight,
  Clock,
  RefreshCw,
  Banknote,
  Coffee,
  HeartPulse,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { UserProfile } from '../types';
import {
  AuthShieldCapabilityBanner,
  AuthShieldMark,
  FacilityCoverageCallout,
} from './BrandIdentity';

interface StaffPortalSummaryResponse {
  todayDate: string;
  primaryFacilityType: string;
  assignedLocations: Array<{
    id: number;
    code: string;
    name: string;
    city: string;
    active_gates: number;
    tunnel_status: string;
  }>;
  metrics: {
    checkInsToday: number;
    lowStockItems: number;
    openAlerts: number;
    expiringMembers: number;
    todayScheduleCount: number;
  };
  todaySchedule: Array<{
    id: number;
    event_type: 'class' | 'shift' | 'peak_hour';
    title: string;
    event_date: string;
    start_time: string;
    end_time: string;
    assigned_person: string;
    zone_label: string;
    status: string;
    location_name: string;
  }>;
}

interface StaffAdminPortalPanelProps {
  user: UserProfile;
  onNavigate: (section: string) => void;
}

export const StaffAdminPortalPanel: React.FC<StaffAdminPortalPanelProps> = ({
  user,
  onNavigate,
}) => {
  const [data, setData] = useState<StaffPortalSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadSummary() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<StaffPortalSummaryResponse>('/api/staff-portal/summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load portal summary.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSummary();
  }, []);

  const isDirector = user.roleCode === 'director_admin';
  const isManager = user.roleCode === 'location_manager';
  const isManagement = isDirector || isManager;

  const quickModules: Array<{
    id: string;
    title: string;
    desc: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    {
      id: 'terminal',
      title: 'Entrance Terminal',
      desc: 'Validate fingerprint, Face ID, QR pass, serial code, or 6-digit PIN at the gate.',
      icon: <ScanLine className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: true,
    },
    {
      id: 'accounts',
      title: 'Accounts Portal (Payment Alerts)',
      desc: 'Confirm incoming Bank Transfer last-6 references and POS Card receipt serial codes.',
      icon: <Banknote className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible:
        user.roleCode === 'director_admin' ||
        user.roleCode === 'location_manager' ||
        user.roleCode === 'accountant',
    },
    {
      id: 'members',
      title: 'Members & Subscriptions',
      desc: 'Verify payment, register customers, choose weekly/monthly/quarterly plans, and send Email/WhatsApp receipts.',
      icon: <Users className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: user.permissions.includes('members.read'),
    },
    {
      id: 'inventory',
      title: 'Facility Inventory',
      desc: 'Track mats, towels, supplements, guest wristbands, and low-stock reorders.',
      icon: <Package className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: true,
    },
    {
      id: 'recreational',
      title: 'Recreational, Drinks & Snacks',
      desc: 'Manage lounge passes, refreshments, shakes, snack stock, POS sales, and sales reports.',
      icon: <Coffee className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: true,
    },
    {
      id: 'accessories_health',
      title: 'Gym Accessories & Health Pharmacy',
      desc: 'Manage training gear, supplements, OTC recovery remedies, batch expiry, dispensing POS, and reports.',
      icon: <HeartPulse className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: true,
    },
    {
      id: 'scheduling',
      title: 'Facility Scheduling',
      desc: 'Inspect and coordinate gym classes, staff shifts, and peak usage hours.',
      icon: <CalendarDays className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: true,
    },
    {
      id: 'maintenance',
      title: 'Equipment Maintenance',
      desc: 'Log daily equipment inspections and flag out-of-service machines.',
      icon: <Wrench className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: user.permissions.includes('maintenance.read'),
    },
    {
      id: 'alerts',
      title: 'Security & Renewal Alerts',
      desc: 'Review real-time threat events and 3-day automated renewal notices.',
      icon: <ShieldAlert className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: user.permissions.includes('alerts.read'),
    },
    {
      id: 'staff_config',
      title: 'Staff, Settings & Biometric Calibration',
      desc: 'Provision staff accounts, configure facility types, and calibrate turnstile sensors.',
      icon: <Settings className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: isManagement,
    },
    {
      id: 'rbac',
      title: 'RBAC Governance & Audit',
      desc: 'Manage director-level roles, permission matrices, and access control audit trails.',
      icon: <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400" />,
      visible: isDirector,
    },
  ].filter((m) => m.visible);

  return (
    <div className="space-y-6">
      {/* Portal Welcome Header */}
      <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <AuthShieldMark size="lg" className="hidden sm:block mt-0.5" />
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#0A2259] dark:text-blue-300">
              {isDirector
                ? 'Executive Administrator Portal'
                : isManager
                  ? 'Branch Management Portal'
                  : 'Front Desk Staff Portal'}{' '}
              <span className="text-[#F97316]" aria-hidden="true">
                ·
              </span>{' '}
              {data?.primaryFacilityType ?? 'Health and Fitness Club'}
            </div>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Welcome back, {user.fullName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {user.email} · {user.roleName} ·{' '}
              {user.scopedLocationIds === 'ALL'
                ? 'All Facilities Authorized'
                : `${user.scopedLocationIds.length} Authorized ${
                    user.scopedLocationIds.length === 1 ? 'Branch' : 'Branches'
                  }`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Sync Portal
          </button>
          <button
            type="button"
            onClick={() => onNavigate('terminal')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#0A2259] hover:bg-[#0E2F76] text-white whitespace-nowrap"
          >
            <ScanLine className="w-3.5 h-3.5 text-[#F97316]" aria-hidden="true" /> Open Gate Terminal
          </button>
        </div>
      </div>

      {/* Extracted Poster 6-Tile Capability Icon Banner (Interactive Quick Launchers) */}
      <div className="space-y-3">
        <AuthShieldCapabilityBanner
          onSelectModule={onNavigate}
          allowedSections={
            new Set([
              'terminal',
              'scheduling',
              'inventory',
              'dashboard',
              ...(user.permissions.includes('members.read') ? ['members'] : []),
              ...(user.roleCode === 'director_admin' ||
              user.roleCode === 'location_manager' ||
              user.roleCode === 'accountant'
                ? ['accounts']
                : []),
            ])
          }
        />
        <FacilityCoverageCallout />
      </div>

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Operational KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('logs')}
          className="text-left bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-blue-500/60 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Verified Check-Ins Today</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {loading ? '—' : data?.metrics.checkInsToday ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            View encrypted entry logs
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('scheduling')}
          className="text-left bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-blue-500/60 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Today’s Schedule Items</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {loading ? '—' : data?.metrics.todayScheduleCount ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Classes, staff shifts & peak hours
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-blue-500/60 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Low-Stock Inventory</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1 ${
              (data?.metrics.lowStockItems ?? 0) > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {loading ? '—' : data?.metrics.lowStockItems ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            SKUs at or below reorder threshold
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('members')}
          className="text-left bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-blue-500/60 transition-colors"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Expiring / Overdue</div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1 ${
              (data?.metrics.expiringMembers ?? 0) > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {loading ? '—' : data?.metrics.expiringMembers ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Members needing renewal follow-up
          </div>
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 space-y-6">
          {/* Role-Scoped Workspace Modules */}
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Authorized Staff & Admin Modules
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {user.permissions.length} active permissions
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {quickModules.map((mod) => (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onNavigate(mod.id)}
                  className="text-left p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30 hover:bg-slate-50 dark:hover:bg-slate-900/70 hover:border-blue-500/50 transition-colors flex flex-col justify-between gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {mod.icon}
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {mod.title}
                      </span>
                    </div>
                    <ArrowRight
                      className="w-3.5 h-3.5 text-slate-400 shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {mod.desc}
                  </p>
                </button>
              ))}
            </div>
          </section>

          {/* Today's Shifts & Classes */}
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Today’s Shifts, Classes & Peak Windows ({data?.todayDate ?? 'Today'})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('scheduling')}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
              >
                Open Full Calendar
              </button>
            </div>

            {!data || data.todaySchedule.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                No classes or shifts scheduled for today across your assigned branches.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.todaySchedule.map((ev) => (
                  <div
                    key={ev.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {ev.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="capitalize">{ev.event_type.replace('_', ' ')}</span> ·{' '}
                        {ev.location_name} · {ev.zone_label}
                        {ev.assigned_person ? ` · ${ev.assigned_person}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                      <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                      {ev.start_time} – {ev.end_time}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Staff Digital Credentials & Authorized Branches */}
        <aside className="xl:col-span-4 space-y-6">
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Staff / Admin Access Pass
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Use your QR token, biometric ID, or serial key for fast portal sign-in.
              </p>
            </div>

            <div className="flex justify-center py-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="p-2.5 bg-white rounded-lg">
                <QRCodeSVG value={user.credentials.qrLoginToken} size={136} />
              </div>
            </div>

            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 inline-flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5" aria-hidden="true" /> Serial Key
                </span>
                <span className="text-slate-900 dark:text-slate-100">
                  {user.credentials.serialKey}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 inline-flex items-center gap-1.5">
                  <Fingerprint className="w-3.5 h-3.5" aria-hidden="true" /> Biometric ID
                </span>
                <span className="text-slate-900 dark:text-slate-100">
                  {user.credentials.biometricToken}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-500">QR Token</span>
                <span className="text-slate-700 dark:text-slate-300 truncate max-w-[170px]">
                  {user.credentials.qrLoginToken}
                </span>
              </div>
            </div>
          </section>

          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Authorized Facilities
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {(data?.assignedLocations ?? []).map((loc) => (
                <div key={loc.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{loc.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {loc.city} · {loc.active_gates} turnstiles
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold capitalize ${
                      loc.tunnel_status === 'online'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {loc.tunnel_status}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
