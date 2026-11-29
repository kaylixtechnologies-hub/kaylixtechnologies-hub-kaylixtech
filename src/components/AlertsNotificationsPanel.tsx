import React, { useEffect, useState } from 'react';
import { ShieldAlert, Mail, CheckCircle2, Play, Clock } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ExpirationNotification, SecurityAlert } from '../types';

interface AlertsNotificationsPanelProps {
  canResolveAlerts: boolean;
  canDispatchEmails: boolean;
  onDataChanged: () => void;
}

interface SchedulerStatus {
  enabled: boolean;
  leadDays: number;
  intervalMinutes: number;
  lastRunAt: string | null;
}

export const AlertsNotificationsPanel: React.FC<AlertsNotificationsPanelProps> = ({
  canResolveAlerts,
  canDispatchEmails,
  onDataChanged,
}) => {
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);
  const [notifications, setNotifications] = useState<ExpirationNotification[]>([]);
  const [scheduler, setScheduler] = useState<SchedulerStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningCheck, setRunningCheck] = useState(false);
  const [scanSummary, setScanSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [aRes, nRes] = await Promise.all([
        apiRequest<{ alerts: SecurityAlert[] }>('/api/alerts'),
        canDispatchEmails
          ? apiRequest<{ notifications: ExpirationNotification[]; scheduler?: SchedulerStatus }>(
              '/api/notifications'
            )
          : Promise.resolve({ notifications: [] as ExpirationNotification[], scheduler: undefined }),
      ]);
      setAlerts(aRes.alerts);
      setNotifications(nRes.notifications);
      setScheduler(nRes.scheduler ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load alerts and notifications.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [canDispatchEmails]);

  async function updateAlertStatus(id: number, status: SecurityAlert['status']) {
    try {
      await apiRequest(`/api/alerts/${id}`, { method: 'PATCH', body: { status } });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update alert status.');
    }
  }

  async function runExpirationCheck() {
    setRunningCheck(true);
    setScanSummary(null);
    setError(null);
    try {
      const res = await apiRequest<{
        scannedMembers: number;
        emailsDispatched: number;
        markedOverdue: number;
      }>('/api/notifications/run-expiration-check', { method: 'POST' });
      setScanSummary(
        `Scanned ${res.scannedMembers} members: dispatched ${res.emailsDispatched} automated 3-day expiration reminder email(s) and updated ${res.markedOverdue} overdue account(s).`
      );
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run 3-day expiration check.');
    } finally {
      setRunningCheck(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Real-Time Threat Detection Alerts */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold">Real-Time Threat Detection Alerts</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Automated alerts triggered by overdue biometric attempts, suspended profile facial
              scans, brute-force PIN failures, and ngrok tunnel anomalies.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {alerts.filter((a) => a.status !== 'resolved').length} active
          </span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">Loading alerts...</div>
          ) : alerts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No security threats recorded.
            </div>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <ShieldAlert
                      className={`w-4 h-4 shrink-0 ${
                        alert.severity === 'critical'
                          ? 'text-red-600'
                          : alert.severity === 'high'
                            ? 'text-amber-600'
                            : 'text-blue-600'
                      }`}
                    />
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span
                      className={`font-mono uppercase text-[11px] font-semibold ${
                        alert.severity === 'critical'
                          ? 'text-red-600 dark:text-red-400'
                          : alert.severity === 'high'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {alert.severity}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="text-slate-500">{alert.location_name}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{alert.details}</p>
                  <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {alert.alert_type} · {new Date(alert.created_at).toLocaleString()} · Status:{' '}
                    <span className="capitalize text-slate-600 dark:text-slate-300">
                      {alert.status}
                    </span>
                  </div>
                </div>

                {canResolveAlerts && (
                  <div className="flex items-center gap-2 shrink-0">
                    {alert.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => updateAlertStatus(alert.id, 'acknowledged')}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Acknowledge
                      </button>
                    )}
                    {alert.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => updateAlertStatus(alert.id, 'resolved')}
                        className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-blue-700 text-white hover:opacity-90 whitespace-nowrap"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {/* Automated 3-Day Subscription Expiration Email Engine */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold">
              Automated 3-Day Subscription Expiration Emails
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Evaluates active memberships within 3 days of expiration, dispatches automated
              renewal notices, and locks overdue accounts at all turnstile sensors.
            </p>
            {scheduler && (
              <div className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Auto-scheduler: {scheduler.enabled ? 'Active' : 'Paused'} · Notice window:{' '}
                {scheduler.leadDays}d · Cadence: every {scheduler.intervalMinutes}m
                {scheduler.lastRunAt
                  ? ` · Last run: ${new Date(scheduler.lastRunAt).toLocaleTimeString()}`
                  : ''}
              </div>
            )}
          </div>
          {canDispatchEmails && (
            <button
              type="button"
              onClick={runExpirationCheck}
              disabled={runningCheck}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {runningCheck ? 'Running Scan...' : 'Run 3-Day Expiration Scan'}
            </button>
          )}
        </div>

        {scanSummary && (
          <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {scanSummary}
          </div>
        )}

        {!canDispatchEmails ? (
          <div className="py-6 text-xs text-slate-500 dark:text-slate-400">
            Your current RBAC role does not include the{' '}
            <code className="font-mono">notifications.dispatch</code> permission.
          </div>
        ) : notifications.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No expiration emails queued yet. Click &ldquo;Run 3-Day Expiration Scan&rdquo; to
            evaluate upcoming deadlines.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {notifications.map((n) => (
              <div key={n.id} className="py-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-semibold flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>{n.subject}</span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-emerald-700 dark:text-emerald-400 capitalize">
                    {n.dispatch_status} · {n.days_remaining}d remaining
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {n.body_preview}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 font-mono">
                  <span>To: {n.recipient_email}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {n.member_name} ({n.member_code})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {n.sent_at ? new Date(n.sent_at).toLocaleString() : 'Scheduled'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
