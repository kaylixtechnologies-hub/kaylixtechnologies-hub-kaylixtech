import React, { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  GripVertical,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Maximize2,
  Minimize2,
  RotateCcw,
  Check,
  ShieldAlert,
  Mail,
  Globe,
  Wrench,
  Lock,
} from 'lucide-react';
import type {
  EncryptedAccessLog,
  EquipmentItem,
  GymLocation,
  SecurityAlert,
  WidgetConfig,
} from '../types';

export interface DashboardOverviewData {
  memberStats: {
    total: number;
    active: number;
    expiringSoon: number;
    overdue: number;
    suspended: number;
  };
  accessStats: {
    totalEvents: number;
    granted: number;
    denied: number;
    avgLatencyMs: number;
  };
  openAlerts: SecurityAlert[];
  expiringMembers: Array<{
    id: number;
    member_code: string;
    full_name: string;
    email: string;
    subscription_end: string;
    status: string;
    reminder_3day_sent: number;
    plan_name: string;
    location_name: string;
  }>;
  locations: GymLocation[];
  recentLogs: EncryptedAccessLog[];
  equipmentSummary: EquipmentItem[];
  hourlySeries: Array<{ hour: string; granted: number; denied: number }>;
}

interface DashboardWidgetsProps {
  data: DashboardOverviewData | null;
  loading: boolean;
  layout: WidgetConfig[];
  onSaveLayout: (nextLayout: WidgetConfig[]) => Promise<void>;
  onNavigate: (section: string) => void;
  onRunExpirationCheck: () => Promise<void>;
}

const DEFAULT_LAYOUT: WidgetConfig[] = [
  { id: 'attendance_chart', title: 'Live Attendance & Access Volume', visible: true, span: 2 },
  { id: 'threat_alerts', title: 'Real-Time Threat Detection', visible: true, span: 1 },
  { id: 'expiring_emails', title: '3-Day Expiration Email Queue', visible: true, span: 1 },
  { id: 'multi_site_ngrok', title: 'Multi-Location ngrok Tunnels', visible: true, span: 1 },
  { id: 'equipment_status', title: 'Daily Equipment Maintenance', visible: true, span: 1 },
  { id: 'encrypted_logs', title: 'Recent Encrypted Entry Logs', visible: true, span: 2 },
];

export const DashboardWidgets: React.FC<DashboardWidgetsProps> = ({
  data,
  loading,
  layout,
  onSaveLayout,
  onNavigate,
  onRunExpirationCheck,
}) => {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  async function persistLayout(next: WidgetConfig[]) {
    setSavingLayout(true);
    try {
      await onSaveLayout(next);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSavingLayout(false);
    }
  }

  function handleDrop(targetId: string) {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    const items = [...layout];
    const fromIdx = items.findIndex((w) => w.id === dragId);
    const toIdx = items.findIndex((w) => w.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved);
    setDragId(null);
    setDragOverId(null);
    persistLayout(items);
  }

  function moveWidget(id: string, delta: -1 | 1) {
    const idx = layout.findIndex((w) => w.id === id);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= layout.length) return;
    const items = [...layout];
    const [moved] = items.splice(idx, 1);
    items.splice(targetIdx, 0, moved);
    persistLayout(items);
  }

  function toggleSpan(id: string) {
    const next = layout.map((w) =>
      w.id === id ? { ...w, span: (w.span === 2 ? 1 : 2) as 1 | 2 } : w
    );
    persistLayout(next);
  }

  function toggleVisible(id: string) {
    const next = layout.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w));
    persistLayout(next);
  }

  const visibleWidgets = layout.filter((w) => w.visible);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800 lg:col-span-2" />
          <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  const memberStats = data?.memberStats;
  const accessStats = data?.accessStats;

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Memberships</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold tabular-nums">
              {memberStats?.active ?? 0}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              of {memberStats?.total ?? 0} enrolled
            </span>
          </div>
          <div className="mt-2 text-xs text-amber-700 dark:text-amber-400 tabular-nums">
            {memberStats?.expiringSoon ?? 0} expiring in 3 days · {memberStats?.overdue ?? 0}{' '}
            overdue
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Turnstile Access Validations
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold tabular-nums">
              {accessStats?.totalEvents ?? 0}
            </span>
            <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {accessStats?.granted ?? 0} granted
            </span>
          </div>
          <div className="mt-2 text-xs text-red-700 dark:text-red-400 tabular-nums">
            {accessStats?.denied ?? 0} denied · {accessStats?.avgLatencyMs ?? 0} ms avg lookup
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Open Threat Alerts</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold tabular-nums">
              {data?.openAlerts.length ?? 0}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              Inspect
            </button>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Biometric lockouts & tunnel telemetry
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            ngrok Multi-Site Tunnels
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold tabular-nums">
              {data?.locations.filter((l) => l.tunnel_status === 'online').length ?? 0}/
              {data?.locations.length ?? 0}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('multisite')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              Manage
            </button>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Encrypted remote director oversight
          </div>
        </div>
      </div>

      {/* Layout Customization Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Drag any widget handle to rearrange your workspace. Layout preferences persist per user.
        </div>
        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
              <Check className="w-3.5 h-3.5" /> Layout saved
            </span>
          )}
          <button
            type="button"
            onClick={() => setCustomizeOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Customize Widgets
          </button>
          <button
            type="button"
            disabled={savingLayout}
            onClick={() => persistLayout(DEFAULT_LAYOUT)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Layout
          </button>
        </div>
      </div>

      {customizeOpen && (
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-semibold mb-3">
            Toggle Visible Dashboard Widgets ({visibleWidgets.length} of {layout.length} active)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {layout.map((w) => (
              <label
                key={w.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900"
              >
                <span className="font-medium truncate">{w.title}</span>
                <input
                  type="checkbox"
                  checked={w.visible}
                  onChange={() => toggleVisible(w.id)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Draggable 2-Column Widget Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {visibleWidgets.map((widget, idx) => {
          const isOver = dragOverId === widget.id && dragId !== widget.id;
          return (
            <section
              key={widget.id}
              draggable
              onDragStart={() => setDragId(widget.id)}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverId(widget.id);
              }}
              onDragLeave={() => setDragOverId(null)}
              onDrop={() => handleDrop(widget.id)}
              onDragEnd={() => {
                setDragId(null);
                setDragOverId(null);
              }}
              className={`bg-white dark:bg-[#0F1623] border rounded-xl p-5 flex flex-col transition-all ${
                widget.span === 2 ? 'lg:col-span-2' : 'lg:col-span-1'
              } ${
                isOver
                  ? 'border-blue-600 ring-2 ring-blue-600/20'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              {/* Widget Header with Drag Handle + Reorder + Resize */}
              <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    title="Drag to reorder widget"
                    className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <GripVertical className="w-4 h-4" />
                  </span>
                  <h3 className="font-display text-sm font-semibold truncate">{widget.title}</h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Move widget up"
                    disabled={idx === 0}
                    onClick={() => moveWidget(widget.id, -1)}
                    className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move widget down"
                    disabled={idx === visibleWidgets.length - 1}
                    onClick={() => moveWidget(widget.id, 1)}
                    className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle widget width"
                    onClick={() => toggleSpan(widget.id)}
                    className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    {widget.span === 2 ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* WIDGET 1: Attendance Volume Chart */}
              {widget.id === 'attendance_chart' && (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={data?.hourlySeries ?? []}
                      margin={{ top: 6, right: 12, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                      <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #334155',
                          backgroundColor: '#0f172a',
                          color: '#f8fafc',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="granted"
                        name="Granted Entries"
                        stroke="#1d4ed8"
                        fill="#1d4ed8"
                        fillOpacity={0.14}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="denied"
                        name="Denied Overdue / Blocked"
                        stroke="#dc2626"
                        fill="#dc2626"
                        fillOpacity={0.14}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* WIDGET 2: Real-Time Threat Detection Alerts */}
              {widget.id === 'threat_alerts' && (
                <div className="space-y-3 flex-1">
                  {(data?.openAlerts ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                      No open security threats across authorized locations.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {data!.openAlerts.slice(0, 4).map((alert) => (
                        <div key={alert.id} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                              <ShieldAlert
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  alert.severity === 'critical'
                                    ? 'text-red-600'
                                    : alert.severity === 'high'
                                      ? 'text-amber-600'
                                      : 'text-blue-600'
                                }`}
                              />
                              {alert.title}
                            </span>
                            <span
                              className={`text-[11px] font-mono uppercase shrink-0 ${
                                alert.severity === 'critical'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {alert.severity}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                            {alert.details}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onNavigate('alerts')}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Open Threat Console
                    </button>
                  </div>
                </div>
              )}

              {/* WIDGET 3: 3-Day Automated Expiration Email Queue */}
              {widget.id === 'expiring_emails' && (
                <div className="space-y-3 flex-1">
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(data?.expiringMembers ?? []).slice(0, 4).map((m) => (
                      <div
                        key={m.id}
                        className="py-2.5 first:pt-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {m.full_name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {m.email} · {m.plan_name}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`font-mono tabular-nums text-xs font-medium ${
                              m.status === 'overdue'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {m.subscription_end}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {m.reminder_3day_sent ? '3-day email sent' : 'Pending 3-day email'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={onRunExpirationCheck}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      <Mail className="w-3.5 h-3.5" /> Run 3-Day Check Now
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('alerts')}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      View Queue
                    </button>
                  </div>
                </div>
              )}

              {/* WIDGET 4: Multi-Location ngrok Tunnels */}
              {widget.id === 'multi_site_ngrok' && (
                <div className="space-y-3 flex-1">
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(data?.locations ?? []).map((loc) => (
                      <div
                        key={loc.id}
                        className="py-2.5 first:pt-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{loc.name}</span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {loc.ngrok_url}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`text-xs font-semibold capitalize ${
                              loc.tunnel_status === 'online'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {loc.tunnel_status}
                          </div>
                          <div className="font-mono text-[11px] tabular-nums text-slate-500">
                            {loc.latency_ms} ms · {loc.active_gates} gates
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* WIDGET 5: Daily Equipment Maintenance */}
              {widget.id === 'equipment_status' && (
                <div className="space-y-3 flex-1">
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {(data?.equipmentSummary ?? []).slice(0, 4).map((eq) => (
                      <div
                        key={eq.id}
                        className="py-2.5 first:pt-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold flex items-center gap-1.5">
                            <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{eq.equipment_name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {eq.asset_code} · {eq.location_name}
                          </div>
                        </div>
                        <div
                          className={`text-xs font-medium capitalize shrink-0 ${
                            eq.condition_status === 'operational'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : eq.condition_status === 'needs_service'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {eq.condition_status.replace(/_/g, ' ')}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onNavigate('maintenance')}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Open Maintenance Log
                    </button>
                  </div>
                </div>
              )}

              {/* WIDGET 6: Recent Encrypted Entry Logs */}
              {widget.id === 'encrypted_logs' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">Subject</th>
                        <th className="py-2 px-3 font-medium">Method</th>
                        <th className="py-2 px-3 font-medium">Location & Gate</th>
                        <th className="py-2 px-3 font-medium">Decision</th>
                        <th className="py-2 px-3 font-medium">Audit Protection</th>
                        <th className="py-2 pl-3 text-right font-medium">Latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {(data?.recentLogs ?? []).slice(0, 6).map((log) => (
                        <tr
                          key={log.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                        >
                          <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {log.member_name_masked}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 capitalize whitespace-nowrap">
                            {log.auth_method.replace('_', ' ')}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 truncate max-w-[200px]">
                            {log.location_name} · {log.gate_label}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                log.decision === 'GRANTED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {log.decision}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-500 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              AES-256 Encrypted
                            </span>
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {log.latency_ms} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onNavigate('logs')}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Inspect & Decrypt Audit Logs
                    </button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
