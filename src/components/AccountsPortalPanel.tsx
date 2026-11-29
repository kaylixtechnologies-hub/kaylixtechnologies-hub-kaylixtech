import React, { useEffect, useState } from 'react';
import {
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  AlertTriangle,
  RefreshCw,
  Search,
  Landmark,
  RotateCcw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDualAmount, type DisplayCurrency } from '../lib/currency';
import type { GymBillingDetails, MemberPaymentRecord } from '../types';

interface AccountsPortalPanelProps {
  currency: DisplayCurrency;
  onDataChanged: () => void;
}

interface AccountsSummary {
  totalCount: number;
  pendingCount: number;
  confirmedCount: number;
  flaggedCount: number;
  confirmedRevenueNgn: number;
  confirmedRevenueCents: number;
  pendingRevenueNgn: number;
  pendingRevenueCents: number;
}

export const AccountsPortalPanel: React.FC<AccountsPortalPanelProps> = ({
  currency,
  onDataChanged,
}) => {
  const [payments, setPayments] = useState<MemberPaymentRecord[]>([]);
  const [billingDetails, setBillingDetails] = useState<GymBillingDetails | null>(null);
  const [summary, setSummary] = useState<AccountsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending_confirmation' | 'confirmed' | 'flagged'
  >('all');
  const [search, setSearch] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [workingId, setWorkingId] = useState<number | null>(null);

  async function loadPayments() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        payments: MemberPaymentRecord[];
        billingDetails: GymBillingDetails;
        summary: AccountsSummary;
      }>('/api/accounts/payments');
      setPayments(res.payments);
      setBillingDetails(res.billingDetails);
      setSummary(res.summary);
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const p of res.payments) {
          if (next[p.id] === undefined) {
            next[p.id] = p.accountant_notes ?? '';
          }
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment alerts.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPayments();
  }, []);

  async function handleAction(
    payment: MemberPaymentRecord,
    action: 'confirm' | 'flag' | 'reopen'
  ) {
    setWorkingId(payment.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/accounts/payments/${payment.id}/confirm`, {
        method: 'PATCH',
        body: {
          action,
          notes: noteDrafts[payment.id] ?? '',
        },
      });
      const verb =
        action === 'confirm'
          ? 'Confirmed payment alert'
          : action === 'flag'
            ? 'Flagged payment mismatch'
            : 'Reopened payment alert';
      setNotice(`${verb} for ${payment.member_name ?? 'member'} (${payment.receipt_number}).`);
      await loadPayments();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment alert status.');
    } finally {
      setWorkingId(null);
    }
  }

  const filtered = payments.filter((p) => {
    if (statusFilter !== 'all' && p.confirmation_status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.receipt_number.toLowerCase().includes(q) ||
      (p.member_name ?? '').toLowerCase().includes(q) ||
      (p.member_email ?? '').toLowerCase().includes(q) ||
      p.bank_transfer_last6.toLowerCase().includes(q) ||
      p.pos_serial_code.toLowerCase().includes(q) ||
      (p.location_name ?? '').toLowerCase().includes(q)
    );
  });

  const confirmedRev = formatDualAmount(
    summary?.confirmedRevenueNgn ?? 0,
    summary?.confirmedRevenueCents ?? 0,
    currency
  );
  const pendingRev = formatDualAmount(
    summary?.pendingRevenueNgn ?? 0,
    summary?.pendingRevenueCents ?? 0,
    currency
  );

  const statusTextClass = (st: MemberPaymentRecord['confirmation_status']) => {
    if (st === 'confirmed') return 'text-emerald-700 dark:text-emerald-400';
    if (st === 'flagged') return 'text-red-700 dark:text-red-400';
    return 'text-amber-700 dark:text-amber-400';
  };

  const statusLabel = (st: MemberPaymentRecord['confirmation_status']) => {
    if (st === 'confirmed') return 'Confirmed';
    if (st === 'flagged') return 'Flagged Mismatch';
    return 'Pending Alert';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight flex items-center gap-2">
            <Banknote className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            Accounts Portal — Payment Alert Confirmation
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Verify incoming Bank Transfer last-6 reference digits and POS Card receipt serial codes
            against settlement bank alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={loadPayments}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1623] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Alerts
        </button>
      </section>

      {/* Settlement Bank & Gym Center Info Bar (from Director Portal Config) */}
      {billingDetails && (
        <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Building2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              {billingDetails.organizationName}
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              {billingDetails.gymCenterAddress}
            </div>
            <div className="text-slate-500 dark:text-slate-400 font-mono">
              {billingDetails.gymCenterPhone} · {billingDetails.supportEmail}
            </div>
          </div>
          <div className="space-y-1 md:border-l md:border-slate-200 md:dark:border-slate-800 md:pl-5">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Landmark className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              Settlement Account: {billingDetails.bankName}
            </div>
            <div className="text-slate-600 dark:text-slate-300">
              Account Name: <span className="font-medium">{billingDetails.bankAccountName}</span>
            </div>
            <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
              Acct No: {billingDetails.bankAccountNumber} · Sort: {billingDetails.bankSortCode} ·
              POS ID: {billingDetails.posTerminalId}
            </div>
          </div>
        </section>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Pending Payment Alerts</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
            {summary?.pendingCount ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {pendingRev.primary} awaiting check
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Confirmed Alerts</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {summary?.confirmedCount ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Reconciled & receipted
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Flagged Mismatches</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {summary?.flaggedCount ?? 0}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Requires bank follow-up
          </div>
        </div>
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Confirmed Revenue</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {confirmedRev.primary}
          </div>
          <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {confirmedRev.secondary}
          </div>
        </div>
      </section>

      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Payment Alerts Ledger */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt, member, bank last-6, or POS serial..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
            {(
              [
                ['all', 'All'],
                ['pending_confirmation', 'Pending Alert'],
                ['confirmed', 'Confirmed'],
                ['flagged', 'Flagged'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Receipt & Member</th>
                <th className="py-2.5 px-3 font-medium">Method & Verification Code</th>
                <th className="py-2.5 px-3 font-medium">Amount</th>
                <th className="py-2.5 px-3 font-medium">Alert Status</th>
                <th className="py-2.5 px-3 font-medium">Reconciliation Note</th>
                <th className="py-2.5 pl-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Loading payment alerts...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No payment alerts match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const amt = formatDualAmount(p.amount_ngn, p.amount_cents, currency);
                  const isTransfer = p.payment_method === 'bank_transfer';
                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors align-top"
                    >
                      <td className="py-3 pr-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {p.receipt_number}
                        </div>
                        <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                          {p.member_name} ·{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            {p.member_code}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {p.plan_name} ({p.billing_cycle}) · {p.facility_type} · {p.location_name}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                          {isTransfer ? (
                            <Landmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          ) : (
                            <CreditCard className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          )}
                          <span>{isTransfer ? 'Bank Transfer' : 'POS Card'}</span>
                        </div>
                        <div className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400 mt-0.5 tabular-nums">
                          {isTransfer
                            ? `Last 6 Digits: ${p.bank_transfer_last6}`
                            : `POS Serial: ${p.pos_serial_code}`}
                        </div>
                        {p.bank_or_terminal && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {p.bank_or_terminal}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {amt.primary}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {amt.secondary}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${statusTextClass(p.confirmation_status)}`}>
                          {statusLabel(p.confirmation_status)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Recorded by {p.verified_by}
                        </div>
                        {p.confirmed_by && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            By {p.confirmed_by}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 min-w-[200px]">
                        <input
                          type="text"
                          value={noteDrafts[p.id] ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="Bank SMS alert ref / note..."
                          className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {p.confirmation_status !== 'confirmed' && (
                            <button
                              type="button"
                              disabled={workingId === p.id}
                              onClick={() => handleAction(p, 'confirm')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirm Alert
                            </button>
                          )}
                          {p.confirmation_status !== 'flagged' && (
                            <button
                              type="button"
                              disabled={workingId === p.id}
                              onClick={() => handleAction(p, 'flag')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 whitespace-nowrap"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Flag
                            </button>
                          )}
                          {p.confirmation_status !== 'pending_confirmation' && (
                            <button
                              type="button"
                              disabled={workingId === p.id}
                              onClick={() => handleAction(p, 'reopen')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reopen
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
