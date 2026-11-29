import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  UserPlus,
  Search,
  QrCode,
  RefreshCw,
  X,
  Fingerprint,
  ScanFace,
  Hash,
  CalendarDays,
  Landmark,
  CreditCard,
  ArrowRight,
  ArrowLeft,
  Mail,
  MessageCircle,
  CheckCircle2,
  Copy,
  Receipt,
  ExternalLink,
  ShieldCheck,
  Lock,
  Minus,
  Plus,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  BILLING_CYCLES,
  addDaysToIsoDate,
  computeDailyRateNgn,
  computeWeeklyMultiDayPricing,
  formatDualAmount,
  formatNaira,
  formatPlanPricing,
  type DisplayCurrency,
  type SubscriptionBillingCycle,
} from '../lib/currency';
import { GEO_COUNTRIES } from '../data/geoLocations';
import { DateCalendarPicker } from './DateCalendarPicker';
import { BiometricEnrollmentStudio } from './BiometricEnrollmentStudio';
import {
  FACILITY_TYPES,
  WEEK_DAYS,
  type GymBillingDetails,
  type GymLocation,
  type MemberConfirmationPayload,
  type MemberRecord,
  type PaymentMethodType,
  type RoleCode,
  type SubscriptionPlan,
  type WeekDay,
} from '../types';

interface MembersPanelProps {
  canWrite: boolean;
  currency: DisplayCurrency;
  userRoleCode: RoleCode;
  onDataChanged: () => void;
}

export const MembersPanel: React.FC<MembersPanelProps> = ({
  canWrite,
  currency,
  userRoleCode,
  onDataChanged,
}) => {
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [locations, setLocations] = useState<GymLocation[]>([]);
  const [billingDetails, setBillingDetails] = useState<GymBillingDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showRegister, setShowRegister] = useState(false);
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);
  const [qrModalMember, setQrModalMember] = useState<MemberRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Registration Form State (Step 1)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState<string>(GEO_COUNTRIES[0].name);
  const [stateRegion, setStateRegion] = useState<string>(
    GEO_COUNTRIES[0].regions.find((r) => r.name === 'Lagos')?.name ??
      GEO_COUNTRIES[0].regions[0].name
  );
  const [localProvince, setLocalProvince] = useState<string>(
    GEO_COUNTRIES[0].regions.find((r) => r.name === 'Lagos')?.locals[0] ??
      GEO_COUNTRIES[0].regions[0].locals[0]
  );
  const [locationId, setLocationId] = useState<number>(1);
  const [facilityType, setFacilityType] = useState<string>(FACILITY_TYPES[0]);
  const [selectedDays, setSelectedDays] = useState<WeekDay[]>([...WEEK_DAYS]);
  const [planId, setPlanId] = useState<number>(2);
  const [previewCycle, setPreviewCycle] = useState<SubscriptionBillingCycle>('monthly');
  const [billingCycle, setBillingCycle] = useState<SubscriptionBillingCycle>('monthly');
  const [weeksCount, setWeeksCount] = useState<number>(1);
  const [customDailyRateNgn, setCustomDailyRateNgn] = useState<number | null>(null);
  const todayIso = new Date().toISOString().slice(0, 10);
  const [subscriptionStart, setSubscriptionStart] = useState<string>(todayIso);
  const [subscriptionEnd, setSubscriptionEnd] = useState<string>(addDaysToIsoDate(todayIso, 30));
  const [regCalendarTarget, setRegCalendarTarget] = useState<'start' | 'end'>('start');
  const [pin, setPin] = useState('548291');
  const [saving, setSaving] = useState(false);

  // Payment Verification State (Step 2)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('bank_transfer');
  const [bankTransferLast6, setBankTransferLast6] = useState('');
  const [posSerialCode, setPosSerialCode] = useState('');
  const [bankOrTerminal, setBankOrTerminal] = useState('');

  // Confirmation & Email / WhatsApp Delivery State (Step 3 + Receipt Modal)
  const [createdMember, setCreatedMember] = useState<MemberRecord | null>(null);
  const [confirmation, setConfirmation] = useState<MemberConfirmationPayload | null>(null);
  const [sendingChannel, setSendingChannel] = useState<'email' | 'whatsapp' | 'both' | null>(null);
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);
  const [copiedConfirmation, setCopiedConfirmation] = useState(false);
  const [receiptModalData, setReceiptModalData] = useState<{
    member: MemberRecord;
    confirmation: MemberConfirmationPayload;
  } | null>(null);
  const [enrollModalData, setEnrollModalData] = useState<{
    member: MemberRecord;
    confirmation: MemberConfirmationPayload | null;
  } | null>(null);

  // Interactive Renewal Calendar Modal State
  const [renewMember, setRenewMember] = useState<MemberRecord | null>(null);
  const [renewPlanId, setRenewPlanId] = useState<number>(1);
  const [renewCycle, setRenewCycle] = useState<SubscriptionBillingCycle>('monthly');
  const [renewStart, setRenewStart] = useState<string>(todayIso);
  const [renewEnd, setRenewEnd] = useState<string>(addDaysToIsoDate(todayIso, 30));
  const [renewCalendarTarget, setRenewCalendarTarget] = useState<'start' | 'end'>('start');
  const [renewing, setRenewing] = useState(false);

  const selectedCountryObj =
    GEO_COUNTRIES.find((c) => c.name === country) ?? GEO_COUNTRIES[0];
  const selectedRegionObj =
    selectedCountryObj.regions.find((r) => r.name === stateRegion) ??
    selectedCountryObj.regions[0];

  function handleCountryChange(nextCountryName: string) {
    setCountry(nextCountryName);
    const nextCountry =
      GEO_COUNTRIES.find((c) => c.name === nextCountryName) ?? GEO_COUNTRIES[0];
    const firstRegion = nextCountry.regions[0];
    setStateRegion(firstRegion?.name ?? '');
    setLocalProvince(firstRegion?.locals[0] ?? '');
  }

  function handleStateChange(nextStateName: string) {
    setStateRegion(nextStateName);
    const nextRegion = selectedCountryObj.regions.find((r) => r.name === nextStateName);
    setLocalProvince(nextRegion?.locals[0] ?? '');
  }

  // Credential & Portal Provisioning Modal State
  const [newPinInput, setNewPinInput] = useState('');
  const [portalPassword, setPortalPassword] = useState('');
  const [modalNotice, setModalNotice] = useState<string | null>(null);
  const [modalWorking, setModalWorking] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [mRes, pRes, lRes, bRes] = await Promise.all([
        apiRequest<{ members: MemberRecord[] }>('/api/members'),
        apiRequest<{ plans: SubscriptionPlan[] }>('/api/plans'),
        apiRequest<{ locations: GymLocation[] }>('/api/locations'),
        apiRequest<{ details: GymBillingDetails }>('/api/billing/bank-details').catch(() => ({
          details: null,
        })),
      ]);
      setMembers(mRes.members);
      setPlans(pRes.plans);
      setLocations(lRes.locations);
      if (bRes.details) setBillingDetails(bRes.details);
      if (lRes.locations.length > 0) {
        setLocationId((prev) =>
          lRes.locations.some((l) => l.id === prev) ? prev : lRes.locations[0].id
        );
      }
      if (pRes.plans.length > 0) {
        setPlanId((prev) => (pRes.plans.some((p) => p.id === prev) ? prev : pRes.plans[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load members.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const activeRegPlan = plans.find((p) => p.id === planId) ?? plans[0] ?? null;
  const activeRegLocationId = locations.some((l) => l.id === locationId)
    ? locationId
    : (locations[0]?.id ?? locationId);
  const activeRegPlanId = activeRegPlan?.id ?? planId;

  const weeklyCalc = activeRegPlan
    ? computeWeeklyMultiDayPricing({
        monthlyPriceNgn: activeRegPlan.monthly_price_ngn,
        monthlyPriceCents: activeRegPlan.monthly_price_cents,
        selectedDaysCount: Math.max(1, selectedDays.length),
        weeksCount,
        customDailyRateNgn,
      })
    : null;

  function handleRegCycleChange(nextCycle: SubscriptionBillingCycle) {
    setBillingCycle(nextCycle);
    const spanDays =
      nextCycle === 'weekly' ? Math.max(1, weeksCount) * 7 : BILLING_CYCLES[nextCycle].durationDays;
    setSubscriptionEnd(addDaysToIsoDate(subscriptionStart, spanDays));
  }

  function handleWeeksCountChange(nextWeeks: number) {
    const clamped = Math.max(1, Math.min(52, Math.round(nextWeeks || 1)));
    setWeeksCount(clamped);
    setBillingCycle('weekly');
    setSubscriptionEnd(addDaysToIsoDate(subscriptionStart, clamped * 7));
  }

  function handleRegDatePick(pickedIso: string) {
    if (regCalendarTarget === 'start') {
      setSubscriptionStart(pickedIso);
      const spanDays =
        billingCycle === 'weekly'
          ? Math.max(1, weeksCount) * 7
          : BILLING_CYCLES[billingCycle].durationDays;
      setSubscriptionEnd(addDaysToIsoDate(pickedIso, spanDays));
    } else {
      if (pickedIso > subscriptionStart) {
        setSubscriptionEnd(pickedIso);
      }
    }
  }

  function toggleAvailableDay(day: WeekDay) {
    setSelectedDays((prev) => {
      const exists = prev.includes(day);
      const next = exists ? prev.filter((d) => d !== day) : [...prev, day];
      return WEEK_DAYS.filter((d) => next.includes(d));
    });
  }

  function resetWizard() {
    setFullName('');
    setEmail('');
    setPhone('');
    setFacilityType(FACILITY_TYPES[0]);
    setSelectedDays([...WEEK_DAYS]);
    const freshToday = new Date().toISOString().slice(0, 10);
    setBillingCycle('monthly');
    setWeeksCount(1);
    setCustomDailyRateNgn(null);
    setSubscriptionStart(freshToday);
    setSubscriptionEnd(addDaysToIsoDate(freshToday, 30));
    setPin(String(Math.floor(100000 + Math.random() * 900000)));
    setPaymentMethod('bank_transfer');
    setBankTransferLast6('');
    setPosSerialCode('');
    setBankOrTerminal('');
    setCreatedMember(null);
    setConfirmation(null);
    setDispatchNotice(null);
    setRegStep(1);
  }

  function handleProceedToPayment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !email.trim().includes('@')) {
      setError('Full name and a valid email address are required before proceeding to payment.');
      return;
    }
    if (selectedDays.length === 0) {
      setError('Please select at least one available day for registration.');
      return;
    }
    if (!/^\d{6}$/.test(pin)) {
      setError('Entry PIN must be exactly 6 numeric digits.');
      return;
    }
    if (subscriptionEnd <= subscriptionStart) {
      setError('Expiration date must be after the start date.');
      return;
    }
    setRegStep(2);
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDispatchNotice(null);

    if (paymentMethod === 'bank_transfer' && !/^\d{6}$/.test(bankTransferLast6.trim())) {
      setError('Enter the exact last 6 digits of the Bank Transfer reference before creating the member.');
      return;
    }
    if (paymentMethod === 'pos_card' && !/^[A-Z0-9-]{6,32}$/i.test(posSerialCode.trim())) {
      setError('Enter a valid POS Card receipt serial code (6-32 alphanumeric characters or dashes).');
      return;
    }

    setSaving(true);
    try {
      const res = await apiRequest<{
        member: MemberRecord;
        confirmation: MemberConfirmationPayload;
      }>('/api/members', {
        method: 'POST',
        body: {
          fullName,
          email,
          phone,
          country,
          stateRegion,
          localProvince,
          locationId: activeRegLocationId,
          facilityType,
          availableDays: selectedDays,
          planId: activeRegPlanId,
          billingCycle,
          weeksCount: billingCycle === 'weekly' ? weeksCount : undefined,
          dailyRateNgn:
            billingCycle === 'weekly' && weeklyCalc ? weeklyCalc.dailyRateNgn : undefined,
          subscriptionStart,
          subscriptionEnd,
          pin,
          paymentMethod,
          bankTransferLast6: paymentMethod === 'bank_transfer' ? bankTransferLast6.trim() : undefined,
          posSerialCode: paymentMethod === 'pos_card' ? posSerialCode.trim().toUpperCase() : undefined,
          bankOrTerminal: bankOrTerminal.trim() || undefined,
          currency,
        },
      });
      setCreatedMember(res.member);
      setConfirmation(res.confirmation);
      setDispatchNotice(
        `Receipt ${res.confirmation.receiptNumber} routed to Accounts Portal. Confirm payment below to unlock fingerprint, facial, and 6-digit PIN enrollment.`
      );
      setRegStep(3);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify payment and create member.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendConfirmation(
    memberId: number,
    channel: 'email' | 'whatsapp' | 'both',
    inModal = false
  ) {
    setSendingChannel(channel);
    setError(null);
    setDispatchNotice(null);
    try {
      const res = await apiRequest<{
        dispatched: boolean;
        channels: string[];
        confirmation: MemberConfirmationPayload;
      }>(`/api/members/${memberId}/send-confirmation`, {
        method: 'POST',
        body: { channel },
      });
      if (inModal && receiptModalData) {
        setReceiptModalData({ ...receiptModalData, confirmation: res.confirmation });
      } else {
        setConfirmation(res.confirmation);
      }
      setDispatchNotice(
        `Confirmation delivered via ${res.channels
          .map((c) => (c === 'whatsapp' ? 'WhatsApp' : 'Email'))
          .join(' & ')}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send confirmation.');
    } finally {
      setSendingChannel(null);
    }
  }

  async function handleOpenReceiptModal(member: MemberRecord) {
    setError(null);
    setDispatchNotice(null);
    try {
      const res = await apiRequest<{
        member: MemberRecord;
        confirmation: MemberConfirmationPayload;
      }>(`/api/members/${member.id}/confirmation`);
      setReceiptModalData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment confirmation.');
    }
  }

  async function handleOpenEnrollModal(member: MemberRecord) {
    setError(null);
    try {
      const res = await apiRequest<{
        member: MemberRecord;
        confirmation: MemberConfirmationPayload;
      }>(`/api/members/${member.id}/confirmation`);
      setEnrollModalData({ member: res.member, confirmation: res.confirmation });
    } catch {
      setEnrollModalData({ member, confirmation: null });
    }
  }

  function handleCopyConfirmation(text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedConfirmation(true);
      setTimeout(() => setCopiedConfirmation(false), 2000);
    });
  }

  function openRenewModal(member: MemberRecord) {
    const cycle: SubscriptionBillingCycle =
      member.billing_cycle === 'weekly' ||
      member.billing_cycle === 'monthly' ||
      member.billing_cycle === 'quarterly'
        ? member.billing_cycle
        : 'monthly';
    const baseStart = new Date().toISOString().slice(0, 10);
    setRenewMember(member);
    setRenewPlanId(member.plan_id);
    setRenewCycle(cycle);
    setRenewStart(baseStart);
    setRenewEnd(addDaysToIsoDate(baseStart, BILLING_CYCLES[cycle].durationDays));
    setRenewCalendarTarget('start');
  }

  function handleRenewCycleChange(nextCycle: SubscriptionBillingCycle) {
    setRenewCycle(nextCycle);
    setRenewEnd(addDaysToIsoDate(renewStart, BILLING_CYCLES[nextCycle].durationDays));
  }

  function handleRenewDatePick(pickedIso: string) {
    if (renewCalendarTarget === 'start') {
      setRenewStart(pickedIso);
      setRenewEnd(addDaysToIsoDate(pickedIso, BILLING_CYCLES[renewCycle].durationDays));
    } else if (pickedIso > renewStart) {
      setRenewEnd(pickedIso);
    }
  }

  async function handleConfirmRenew(e: React.FormEvent) {
    e.preventDefault();
    if (!renewMember) return;
    setError(null);
    setRenewing(true);
    try {
      await apiRequest(`/api/members/${renewMember.id}/renew`, {
        method: 'POST',
        body: {
          planId: renewPlanId,
          billingCycle: renewCycle,
          subscriptionStart: renewStart,
          subscriptionEnd: renewEnd,
        },
      });
      setRenewMember(null);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to renew subscription.');
    } finally {
      setRenewing(false);
    }
  }

  async function handleStatusChange(memberId: number, status: MemberRecord['status']) {
    setError(null);
    try {
      await apiRequest(`/api/members/${memberId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update member status.');
    }
  }

  async function handleCredentialUpdate(
    member: MemberRecord,
    payload: {
      pin?: string;
      reenrollFingerprint?: boolean;
      reenrollFace?: boolean;
      rotateQr?: boolean;
    },
    successMsg: string
  ) {
    setError(null);
    setModalNotice(null);
    setModalWorking(true);
    try {
      const res = await apiRequest<{ updated: boolean; member: MemberRecord }>(
        `/api/members/${member.id}/credentials`,
        { method: 'PATCH', body: payload }
      );
      setQrModalMember(res.member);
      if (payload.pin) setNewPinInput('');
      setModalNotice(successMsg);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update credentials.');
    } finally {
      setModalWorking(false);
    }
  }

  async function handleProvisionPortal(e: React.FormEvent) {
    e.preventDefault();
    if (!qrModalMember) return;
    setError(null);
    setModalNotice(null);
    setModalWorking(true);
    try {
      const res = await apiRequest<{ email: string; updatedExisting: boolean }>(
        `/api/members/${qrModalMember.id}/provision-portal`,
        { method: 'POST', body: { password: portalPassword } }
      );
      setPortalPassword('');
      setModalNotice(
        res.updatedExisting
          ? `Updated Standard Member portal password for ${res.email}.`
          : `Provisioned Standard Member portal account for ${res.email}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to provision member portal.');
    } finally {
      setModalWorking(false);
    }
  }

  const filtered = members.filter((m) => {
    const matchesStatus = statusFilter === 'all' || m.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      m.full_name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q) ||
      m.member_code.toLowerCase().includes(q) ||
      m.serial_code.toLowerCase().includes(q) ||
      (m.country ?? '').toLowerCase().includes(q) ||
      (m.state_region ?? '').toLowerCase().includes(q) ||
      (m.facility_type ?? '').toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const statusColor = (status: MemberRecord['status']) => {
    if (status === 'active') return 'text-emerald-700 dark:text-emerald-400';
    if (status === 'expiring_soon') return 'text-amber-700 dark:text-amber-400';
    return 'text-red-700 dark:text-red-400';
  };

  return (
    <div className="space-y-6">
      {/* Subscription Plans Overview */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">
              Subscription Plans & Access Tiers
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Weekly (7d), Monthly (30d), and Quarterly (90d) billing cycles with biometric
              templates, serial keys, 6-digit PINs, and signed mobile QR passes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Subscription billing cycle"
              className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {(['weekly', 'monthly', 'quarterly'] as SubscriptionBillingCycle[]).map((cycle) => {
                const cfg = BILLING_CYCLES[cycle];
                return (
                  <button
                    key={cycle}
                    type="button"
                    aria-pressed={previewCycle === cycle}
                    onClick={() => {
                      setPreviewCycle(cycle);
                      handleRegCycleChange(cycle);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      previewCycle === cycle
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {cfg.label}
                    {cfg.savingsNote ? ` · ${cfg.savingsNote}` : ''}
                  </button>
                );
              })}
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={() => setShowRegister((v) => !v)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {showRegister ? 'Close Registration' : 'Register Member'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((p) => {
            const pricing = formatPlanPricing(
              p.monthly_price_ngn,
              p.monthly_price_cents,
              currency,
              previewCycle
            );
            return (
              <div
                key={p.id}
                className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {p.target_audience}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-base font-bold">{p.name}</h3>
                    <div className="text-right">
                      <span className="font-mono text-base font-semibold tabular-nums">
                        {pricing.primary}
                        <span className="text-xs font-normal text-slate-500">{pricing.suffix}</span>
                      </span>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {pricing.secondary}
                      </div>
                    </div>
                  </div>
                  <p className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">
                    {p.access_zones}
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>
                    {BILLING_CYCLES[previewCycle].label} · {pricing.durationDays}d
                  </span>
                  <span>{p.guest_passes} guest passes</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 3-Step Registration, Payment Verification & Email/WhatsApp Confirmation Wizard */}
      {showRegister && canWrite && (
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          {/* Wizard Header & Stepper */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold">
                {regStep === 1 && 'Step 1 of 3 — Member Profile, Facility Type & Multi-Week Rate/Day'}
                {regStep === 2 && 'Step 2 of 3 — Payment Verification (Bank Transfer or POS Card)'}
                {regStep === 3 &&
                  'Step 3 of 3 — Accounts Confirmation, Biometric & 6-Digit PIN Enrollment'}
              </h3>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                <span className={regStep === 1 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                  1. Member & Rate/Day
                </span>
                <span aria-hidden="true">→</span>
                <span className={regStep === 2 ? 'font-semibold text-blue-700 dark:text-blue-400' : ''}>
                  2. Bank Transfer / POS Verification
                </span>
                <span aria-hidden="true">→</span>
                <span className={regStep === 3 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>
                  3. Biometric & PIN Activation
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowRegister(false);
                resetWizard();
              }}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* STEP 1: Member Details & Subscription */}
          {regStep === 1 && (
            <form onSubmit={handleProceedToPayment} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Samuel Osei"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="samuel.osei@example.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+234 803 555 0199"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Country</label>
              <select
                value={country}
                onChange={(e) => handleCountryChange(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {GEO_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {selectedCountryObj.regionLabel}
              </label>
              <select
                value={stateRegion}
                onChange={(e) => handleStateChange(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {selectedCountryObj.regions.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {selectedCountryObj.localLabel}
              </label>
              <select
                value={localProvince}
                onChange={(e) => setLocalProvince(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {(selectedRegionObj?.locals ?? []).map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Home Gym Location</label>
              <select
                value={activeRegLocationId}
                onChange={(e) => setLocationId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {locations.length === 0 ? (
                  <option value={activeRegLocationId}>Loading gym locations...</option>
                ) : (
                  locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.city})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="member-facility-type" className="block text-xs font-medium mb-1">
                Facility Type
              </label>
              <select
                id="member-facility-type"
                value={facilityType}
                onChange={(e) => setFacilityType(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {FACILITY_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Subscription Plan</label>
              <select
                value={activeRegPlanId}
                onChange={(e) => {
                  setPlanId(Number(e.target.value));
                  setCustomDailyRateNgn(null);
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {plans.length === 0 ? (
                  <option value={activeRegPlanId}>Loading subscription plans...</option>
                ) : (
                  plans.map((p) => {
                    const pricing =
                      billingCycle === 'weekly'
                        ? formatDualAmount(
                            computeWeeklyMultiDayPricing({
                              monthlyPriceNgn: p.monthly_price_ngn,
                              monthlyPriceCents: p.monthly_price_cents,
                              selectedDaysCount: Math.max(1, selectedDays.length),
                              weeksCount,
                              customDailyRateNgn: p.id === activeRegPlanId ? customDailyRateNgn : null,
                            }).amountNgn,
                            computeWeeklyMultiDayPricing({
                              monthlyPriceNgn: p.monthly_price_ngn,
                              monthlyPriceCents: p.monthly_price_cents,
                              selectedDaysCount: Math.max(1, selectedDays.length),
                              weeksCount,
                              customDailyRateNgn: p.id === activeRegPlanId ? customDailyRateNgn : null,
                            }).amountCents,
                            currency
                          )
                        : formatPlanPricing(
                            p.monthly_price_ngn,
                            p.monthly_price_cents,
                            currency,
                            billingCycle
                          );
                    const dailyNgn = computeDailyRateNgn(p.monthly_price_ngn);
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name} — {pricing.inline} (
                        {billingCycle === 'weekly'
                          ? `${formatNaira(dailyNgn)}/day · ${weeksCount} wk${weeksCount > 1 ? 's' : ''}`
                          : BILLING_CYCLES[billingCycle].label}
                        )
                      </option>
                    );
                  })
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">6-Digit Entry PIN</label>
              <input
                type="text"
                required
                pattern="\d{6}"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          {/* Available Days Selection (Multiple Days) */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Available Training & Access Days (Select Multiple Days)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Choose all days of the week the member is registered to attend ({selectedDays.length}{' '}
                  {selectedDays.length === 1 ? 'day' : 'days'} selected).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedDays([...WEEK_DAYS])}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                >
                  All 7 Days
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedDays(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                >
                  Weekdays (Mon–Fri)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDays(['Monday', 'Wednesday', 'Friday'])}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                >
                  Mon / Wed / Fri
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDays(['Tuesday', 'Thursday', 'Saturday'])}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                >
                  Tue / Thu / Sat
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDays(['Saturday', 'Sunday'])}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                >
                  Weekends (Sat–Sun)
                </button>
              </div>
            </div>

            <div
              role="group"
              aria-label="Select available training days"
              className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"
            >
              {WEEK_DAYS.map((day) => {
                const isSelected = selectedDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleAvailableDay(day)}
                    className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span>{day}</span>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-bold ${
                        isSelected
                          ? 'bg-blue-700 text-white'
                          : 'border border-slate-300 dark:border-slate-700 text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Weekly / Monthly / Quarterly Cycle & Interactive Date Calendar */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
                  Subscription Billing Cycle
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['weekly', 'monthly', 'quarterly'] as SubscriptionBillingCycle[]).map(
                    (cycle) => {
                      const cfg = BILLING_CYCLES[cycle];
                      const cyclePrice =
                        cycle === 'weekly' && weeklyCalc
                          ? formatDualAmount(weeklyCalc.amountNgn, weeklyCalc.amountCents, currency)
                          : activeRegPlan
                            ? formatPlanPricing(
                                activeRegPlan.monthly_price_ngn,
                                activeRegPlan.monthly_price_cents,
                                currency,
                                cycle
                              )
                            : null;
                      return (
                        <button
                          key={cycle}
                          type="button"
                          aria-pressed={billingCycle === cycle}
                          onClick={() => handleRegCycleChange(cycle)}
                          className={`p-2.5 rounded-lg border text-left transition-colors ${
                            billingCycle === cycle
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="text-xs font-semibold">
                            {cycle === 'weekly' ? 'Weekly / Multi-Wk' : cfg.label}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {cycle === 'weekly'
                              ? `${weeksCount} wk${weeksCount > 1 ? 's' : ''} · ${selectedDays.length * weeksCount}d`
                              : `${cfg.shortLabel}${cfg.savingsNote ? ` · ${cfg.savingsNote}` : ''}`}
                          </div>
                          {cyclePrice && (
                            <div className="text-xs font-mono font-semibold tabular-nums mt-1 text-blue-700 dark:text-blue-400">
                              {cyclePrice.primary}
                            </div>
                          )}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Multi-Week × Days-of-Week × Rate/Day Calculator */}
              {billingCycle === 'weekly' && weeklyCalc && activeRegPlan && (
                <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Multi-Week Multiplier & Rate / Day
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pick 1 to 52 weeks multiplied by your {selectedDays.length} selected day(s)/week.
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Decrease weeks"
                        onClick={() => handleWeeksCountChange(weeksCount - 1)}
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={52}
                        aria-label="Number of weeks"
                        value={weeksCount}
                        onChange={(e) => handleWeeksCountChange(Number(e.target.value))}
                        className="w-16 px-2 py-1 text-center font-mono font-semibold tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        aria-label="Increase weeks"
                        onClick={() => handleWeeksCountChange(weeksCount + 1)}
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 ml-1">
                        wk{weeksCount > 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>

                  {/* Quick Multi-Week Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[1, 2, 3, 4, 6, 8, 12].map((wk) => (
                      <button
                        key={wk}
                        type="button"
                        onClick={() => handleWeeksCountChange(wk)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-medium transition-colors whitespace-nowrap ${
                          weeksCount === wk
                            ? 'border-blue-600 bg-blue-700 text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {wk} {wk === 1 ? 'Week' : 'Weeks'}
                      </button>
                    ))}
                  </div>

                  {/* Rate/Day + Live Formula Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label
                          htmlFor="member-daily-rate"
                          className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          Rate / Day (₦ NGN)
                        </label>
                        {customDailyRateNgn !== null && (
                          <button
                            type="button"
                            onClick={() => setCustomDailyRateNgn(null)}
                            className="text-[10px] text-blue-700 dark:text-blue-400 hover:underline"
                          >
                            Reset ({formatNaira(computeDailyRateNgn(activeRegPlan.monthly_price_ngn))})
                          </button>
                        )}
                      </div>
                      <input
                        id="member-daily-rate"
                        type="number"
                        min={100}
                        max={500000}
                        step={100}
                        value={weeklyCalc.dailyRateNgn}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setCustomDailyRateNgn(Number.isFinite(v) && v >= 100 ? v : null);
                        }}
                        className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-center">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {formatNaira(weeklyCalc.dailyRateNgn)}/day × {weeklyCalc.selectedDaysCount}{' '}
                        days/wk × {weeklyCalc.weeksCount} wk{weeklyCalc.weeksCount > 1 ? 's' : ''} (
                        {weeklyCalc.totalActiveDays} active days)
                      </div>
                      <div className="font-mono text-sm font-bold tabular-nums text-blue-700 dark:text-blue-400 mt-0.5">
                        {formatDualAmount(weeklyCalc.amountNgn, weeklyCalc.amountCents, currency).inline}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRegCalendarTarget('start')}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    regCalendarTarget === 'start'
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <CalendarDays className="w-3 h-3" aria-hidden="true" /> Start Date
                  </div>
                  <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {subscriptionStart}
                  </div>
                  <div className="text-[10px] text-blue-700 dark:text-blue-400 mt-0.5">
                    {regCalendarTarget === 'start' ? 'Picking on calendar' : 'Click to pick'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setRegCalendarTarget('end')}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    regCalendarTarget === 'end'
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <CalendarDays className="w-3 h-3" aria-hidden="true" /> Expiration Date
                  </div>
                  <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                    {subscriptionEnd}
                  </div>
                  <div className="text-[10px] text-blue-700 dark:text-blue-400 mt-0.5">
                    {regCalendarTarget === 'end' ? 'Picking on calendar' : 'Click to adjust'}
                  </div>
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Select Start or Expiration Date above, then click any day on the calendar. Automated
                3-day expiration alerts are scheduled relative to the selected end date.
              </p>
            </div>

            <div className="lg:col-span-6">
              <DateCalendarPicker
                label={regCalendarTarget === 'start' ? 'Pick Start Date' : 'Pick Expiration Date'}
                value={regCalendarTarget === 'start' ? subscriptionStart : subscriptionEnd}
                onChange={handleRegDatePick}
                rangeStart={subscriptionStart}
                rangeEnd={subscriptionEnd}
                minDate={
                  regCalendarTarget === 'end'
                    ? addDaysToIsoDate(subscriptionStart, 1)
                    : undefined
                }
                compact
              />
            </div>
          </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowRegister(false);
                    resetWizard();
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
                >
                  Next: Payment Verification
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: Payment Verification (Bank Transfer Last 6 Digits OR POS Card Serial Code) */}
          {regStep === 2 && (() => {
            const selectedPlan = activeRegPlan;
            const selectedLoc = locations.find((l) => l.id === activeRegLocationId);
            const due =
              billingCycle === 'weekly' && weeklyCalc
                ? formatDualAmount(weeklyCalc.amountNgn, weeklyCalc.amountCents, currency)
                : selectedPlan
                  ? formatPlanPricing(
                      selectedPlan.monthly_price_ngn,
                      selectedPlan.monthly_price_cents,
                      currency,
                      billingCycle
                    )
                  : null;

            return (
              <form onSubmit={handleRegister} className="space-y-5">
                {/* Summary Banner */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Customer & Subscription Summary
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {fullName} · <span className="font-normal text-slate-600 dark:text-slate-300">{email}</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">
                      {selectedPlan?.name} (
                      {billingCycle === 'weekly'
                        ? `Weekly × ${weeksCount} wk${weeksCount > 1 ? 's' : ''}`
                        : BILLING_CYCLES[billingCycle].label}
                      ) · {facilityType} · {selectedLoc?.name}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-medium">Available Days ({selectedDays.length}/wk):</span>{' '}
                      {selectedDays.join(', ')}
                    </div>
                    {billingCycle === 'weekly' && weeklyCalc && (
                      <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                        {formatNaira(weeklyCalc.dailyRateNgn)}/day × {weeklyCalc.selectedDaysCount}{' '}
                        days/wk × {weeklyCalc.weeksCount} wk(s) = {weeklyCalc.totalActiveDays} active
                        days
                      </div>
                    )}
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      Dates: {subscriptionStart} → {subscriptionEnd}
                    </div>
                  </div>
                  <div className="lg:border-l lg:border-slate-200 lg:dark:border-slate-800 lg:pl-4 flex flex-col justify-between">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Amount Due</div>
                    {due && (
                      <div className="mt-1">
                        <span className="font-mono text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-400">
                          {due.primary}
                        </span>
                        <span className="ml-2 font-mono text-xs text-slate-500 dark:text-slate-400">
                          ({due.secondary})
                        </span>
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Routed to Accounts Portal for confirmation before Step 3 biometric & 6-digit
                      PIN gate activation.
                    </div>
                  </div>
                </div>

                {/* Payment Method Switcher */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Select Payment Method
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('bank_transfer');
                        setError(null);
                      }}
                      className={`p-4 rounded-xl border text-left transition-colors flex items-start gap-3 ${
                        paymentMethod === 'bank_transfer'
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                      }`}
                    >
                      <Landmark className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Bank Transfer
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Verify payment by entering the last 6 digits of the transfer reference / session ID.
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('pos_card');
                        setError(null);
                      }}
                      className={`p-4 rounded-xl border text-left transition-colors flex items-start gap-3 ${
                        paymentMethod === 'pos_card'
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                      }`}
                    >
                      <CreditCard className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          POS Card Payment
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Verify payment by entering the POS terminal receipt serial code / RRN.
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Settlement Bank Info (from Director Portal) */}
                {billingDetails && (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 text-xs space-y-1">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {paymentMethod === 'bank_transfer'
                        ? `Facility Bank Transfer Details — ${billingDetails.organizationName}`
                        : `Facility POS Terminal Details — ${billingDetails.organizationName}`}
                    </div>
                    {paymentMethod === 'bank_transfer' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-slate-600 dark:text-slate-300">
                        <div>
                          <span className="text-slate-400">Bank:</span>{' '}
                          <span className="font-medium">{billingDetails.bankName}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Account Name:</span>{' '}
                          <span className="font-medium">{billingDetails.bankAccountName}</span>
                        </div>
                        <div className="font-mono tabular-nums">
                          <span className="text-slate-400 font-sans">Account No:</span>{' '}
                          <span className="font-semibold text-blue-700 dark:text-blue-400">
                            {billingDetails.bankAccountNumber}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-slate-600 dark:text-slate-300">
                        <div className="font-mono">
                          <span className="text-slate-400 font-sans">POS Terminal ID:</span>{' '}
                          <span className="font-semibold text-blue-700 dark:text-blue-400">
                            {billingDetails.posTerminalId}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Settlement Bank:</span>{' '}
                          <span className="font-medium">{billingDetails.bankName}</span>
                        </div>
                        <div className="font-mono">
                          <span className="text-slate-400 font-sans">Desk Phone:</span>{' '}
                          {billingDetails.gymCenterPhone}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Verification Inputs */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {paymentMethod === 'bank_transfer' ? (
                    <div>
                      <label htmlFor="bank-transfer-last6" className="block font-medium mb-1">
                        Last 6 Digits of Bank Transfer Reference *
                      </label>
                      <input
                        id="bank-transfer-last6"
                        type="text"
                        required
                        pattern="\d{6}"
                        maxLength={6}
                        value={bankTransferLast6}
                        onChange={(e) =>
                          setBankTransferLast6(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="Enter exact 6 digits e.g. 482910"
                        className="w-full px-3.5 py-2.5 text-sm font-mono tracking-[0.2em] tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="pos-serial-code" className="block font-medium mb-1">
                        POS Card Receipt Serial Code *
                      </label>
                      <input
                        id="pos-serial-code"
                        type="text"
                        required
                        minLength={6}
                        maxLength={32}
                        value={posSerialCode}
                        onChange={(e) =>
                          setPosSerialCode(
                            e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32)
                          )
                        }
                        placeholder="e.g. POS-883419-GTB"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-medium mb-1">
                      {paymentMethod === 'bank_transfer'
                        ? 'Sender Bank / Transfer Note (Optional)'
                        : 'POS Terminal / Card Scheme Note (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={bankOrTerminal}
                      onChange={(e) => setBankOrTerminal(e.target.value)}
                      placeholder={
                        paymentMethod === 'bank_transfer'
                          ? 'e.g. GTBank NIP Instant Transfer'
                          : 'e.g. POS-KXS-LAG-01 · Visa/Mastercard/Verve'
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setRegStep(1);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Member Details
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {saving
                      ? 'Verifying & Issuing Credentials...'
                      : 'Create Member & Issue Credentials'}
                  </button>
                </div>
              </form>
            );
          })()}

          {/* STEP 3: Accounts Confirmation Gate, Interactive Biometric + 6-Digit PIN Enrollment & Delivery */}
          {regStep === 3 && createdMember && confirmation && (
            <div className="space-y-5">
              {dispatchNotice && (
                <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {dispatchNotice}
                </div>
              )}

              {/* Accounts-Gated Biometric (Fingerprint + Face) & 6-Digit PIN Enrollment Capture */}
              <BiometricEnrollmentStudio
                member={createdMember}
                confirmation={confirmation}
                userRoleCode={userRoleCode}
                onStatusRefreshed={(updatedMember, updatedConfirmation) => {
                  setCreatedMember(updatedMember);
                  setConfirmation(updatedConfirmation);
                  loadAll();
                }}
                onEnrolled={(updatedMember, updatedConfirmation) => {
                  setCreatedMember(updatedMember);
                  if (updatedConfirmation) setConfirmation(updatedConfirmation);
                  setDispatchNotice(
                    `Gate entry ACTIVATED for ${updatedMember.full_name}! Fingerprint (${updatedMember.fingerprint_template_id}), Facial Vector (${updatedMember.face_vector_id}), and 6-Digit PIN (${updatedMember.pin_hint}) are live.`
                  );
                  loadAll();
                  onDataChanged();
                }}
              />

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-8 space-y-3 text-xs">
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">Receipt Number</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {confirmation.receiptNumber}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Verified Payment</div>
                      <div className="font-semibold text-blue-700 dark:text-blue-400">
                        {confirmation.paymentMethodLabel} · {confirmation.paymentReference}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Member & Code</div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {createdMember.full_name} ({createdMember.member_code})
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Amount Paid</div>
                      <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatDualAmount(confirmation.amountNgn, confirmation.amountCents, currency).inline}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Email & WhatsApp</div>
                      <div className="text-slate-700 dark:text-slate-300">
                        {createdMember.email} · {createdMember.phone}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Facility & Subscription</div>
                      <div className="text-slate-700 dark:text-slate-300">
                        {createdMember.plan_name} ({createdMember.billing_cycle}
                        {createdMember.billing_cycle === 'weekly' && createdMember.weeks_count
                          ? ` × ${createdMember.weeks_count} wk${createdMember.weeks_count > 1 ? 's' : ''}`
                          : ''}
                        ) · {createdMember.facility_type}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Access Serial Key & 6-Digit PIN</div>
                      <div className="font-mono text-slate-900 dark:text-slate-100">
                        {createdMember.serial_code} · PIN {createdMember.pin_hint}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">RFID / NFC Access Card UID</div>
                      <div className="font-mono text-slate-900 dark:text-slate-100">
                        {createdMember.rfid_card_uid || 'Auto-assigned on card issue'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Active Validity</div>
                      <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {createdMember.subscription_start} → {createdMember.subscription_end}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Registered Available Days</div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {createdMember.available_days || selectedDays.join(', ')}
                      </div>
                    </div>
                    <div className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                      Once Accounts confirms payment, any <strong className="text-slate-700 dark:text-slate-200">one</strong> of Member Code ({createdMember.member_code}), Access Serial Key ({createdMember.serial_code}), 6-Digit Entry PIN ({createdMember.pin_hint}), or RFID Access Card can unlock the Entrance Terminal even if Fingerprint / Facial Scan / Mobile QR is unavailable.
                    </div>
                  </div>

                  {/* Email & WhatsApp Confirmation Delivery Bar */}
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Customer Confirmation Delivery (Email & WhatsApp)
                      </div>
                      <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                        Email: {confirmation.emailStatus} · WhatsApp: {confirmation.whatsappStatus}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={sendingChannel !== null}
                        onClick={() => handleSendConfirmation(createdMember.id, 'email')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                      >
                        <Mail className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                        {sendingChannel === 'email' ? 'Sending...' : 'Send via Email'}
                      </button>
                      <button
                        type="button"
                        disabled={sendingChannel !== null}
                        onClick={() => handleSendConfirmation(createdMember.id, 'whatsapp')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        {sendingChannel === 'whatsapp' ? 'Sending...' : 'Send via WhatsApp'}
                      </button>
                      <button
                        type="button"
                        disabled={sendingChannel !== null}
                        onClick={() => handleSendConfirmation(createdMember.id, 'both')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium whitespace-nowrap"
                      >
                        {sendingChannel === 'both' ? 'Dispatching...' : 'Resend Email + WhatsApp'}
                      </button>
                      <a
                        href={confirmation.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-medium whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyConfirmation(confirmation.emailBody)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedConfirmation ? 'Copied!' : 'Copy Details'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Scannable Signed Mobile QR Pass */}
                <div className="lg:col-span-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col items-center text-center space-y-2.5">
                  <div className="text-xs font-semibold">Signed Mobile QR Pass</div>
                  <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                    <QRCodeSVG value={createdMember.qr_secret_token} size={148} />
                  </div>
                  <div
                    className={`text-[11px] font-semibold flex items-center gap-1 ${
                      createdMember.biometrics_enrolled === 1
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {createdMember.biometrics_enrolled === 1 ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5" /> Turnstile Gate Entry Active
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Pending Biometric Activation
                      </>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 break-all">
                    {createdMember.fingerprint_template_id}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => resetWizard()}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Register Another Member
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowRegister(false);
                    resetWizard();
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Member Directory Data Grid */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, code, or serial..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
            {(['all', 'active', 'expiring_soon', 'overdue', 'suspended'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Member</th>
                <th className="py-2.5 px-3 font-medium">Plan & Club</th>
                <th className="py-2.5 px-3 font-medium">Serial / Biometrics</th>
                <th className="py-2.5 px-3 font-medium">Deadline</th>
                <th className="py-2.5 px-3 font-medium">Standing</th>
                <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Loading member directory...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No members match the selected filter.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => (
                  <tr
                    key={m.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                  >
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {m.full_name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {m.email} · <span className="font-mono">{m.member_code}</span>
                      </div>
                      {(m.state_region || m.country) && (
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          {[m.local_province, m.state_region, m.country].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium flex items-center gap-1.5 whitespace-nowrap">
                        <span>{m.plan_name}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-[11px] font-medium capitalize text-blue-700 dark:text-blue-400">
                          {m.billing_cycle ?? 'monthly'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {m.location_name} · {m.facility_type ?? 'Gym'}
                      </div>
                      {m.available_days && (
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">
                          Days:{' '}
                          {m.available_days
                            .split(',')
                            .map((d) => d.trim().slice(0, 3))
                            .join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      <div>{m.serial_code}</div>
                      <div className="text-slate-400 dark:text-slate-500">
                        {m.fingerprint_template_id}
                      </div>
                      <div
                        className={`font-sans text-[10px] font-semibold mt-0.5 ${
                          m.biometrics_enrolled === 0
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {m.biometrics_enrolled === 0
                          ? m.latest_payment_status === 'confirmed'
                            ? 'Ready for Biometric Scan'
                            : 'Awaiting Accounts + Biometrics'
                          : 'Gate Biometrics Active'}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      <div>{m.subscription_end}</div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">
                        from {m.subscription_start}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`font-semibold capitalize ${statusColor(m.status)}`}>
                        {m.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {canWrite && m.biometrics_enrolled === 0 && (
                          <button
                            type="button"
                            onClick={() => handleOpenEnrollModal(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium whitespace-nowrap"
                          >
                            <Fingerprint className="w-3.5 h-3.5" /> Enroll Biometrics
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setQrModalMember(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium"
                        >
                          <QrCode className="w-3.5 h-3.5" /> Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenReceiptModal(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium"
                        >
                          <Receipt className="w-3.5 h-3.5" /> Receipt
                        </button>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => openRenewModal(m)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-blue-700 dark:text-blue-400"
                            >
                              <RefreshCw className="w-3 h-3" /> Renew
                            </button>
                            <select
                              aria-label={`Change status for ${m.full_name}`}
                              value={m.status}
                              onChange={(e) =>
                                handleStatusChange(m.id, e.target.value as MemberRecord['status'])
                              }
                              className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <option value="active">Active</option>
                              <option value="expiring_soon">Expiring (2d)</option>
                              <option value="overdue">Overdue</option>
                              <option value="suspended">Suspended</option>
                            </select>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Member Mobile App QR Pass Modal */}
      {qrModalMember && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold">
                  AuthShield Mobile Pass — {qrModalMember.full_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {qrModalMember.plan_name} · {qrModalMember.location_name}
                  {qrModalMember.country
                    ? ` · ${qrModalMember.state_region}, ${qrModalMember.country}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalMember(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex justify-center py-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="p-3 bg-white rounded-lg">
                <QRCodeSVG value={qrModalMember.qr_secret_token} size={172} />
              </div>
            </div>

            <div className="space-y-2 text-xs font-mono">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5" /> Serial Code
                </span>
                <span>{qrModalMember.serial_code}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Fingerprint className="w-3.5 h-3.5" /> Fingerprint ID
                </span>
                <span>{qrModalMember.fingerprint_template_id}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <ScanFace className="w-3.5 h-3.5" /> Facial Vector
                </span>
                <span>{qrModalMember.face_vector_id}</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-slate-500">Signed QR Token</span>
                <span className="truncate max-w-[200px]">{qrModalMember.qr_secret_token}</span>
              </div>
            </div>

            {modalNotice && (
              <div className="p-2.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300">
                {modalNotice}
              </div>
            )}

            {canWrite && (
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold">Biometric Re-Enrollment & Key Rotation</div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={modalWorking}
                    onClick={() =>
                      handleCredentialUpdate(
                        qrModalMember,
                        { reenrollFingerprint: true },
                        'Re-enrolled capacitive fingerprint template.'
                      )
                    }
                    className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Re-enroll Finger
                  </button>
                  <button
                    type="button"
                    disabled={modalWorking}
                    onClick={() =>
                      handleCredentialUpdate(
                        qrModalMember,
                        { reenrollFace: true },
                        'Re-enrolled 128-D facial vector.'
                      )
                    }
                    className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Re-enroll Face
                  </button>
                  <button
                    type="button"
                    disabled={modalWorking}
                    onClick={() =>
                      handleCredentialUpdate(
                        qrModalMember,
                        { rotateQr: true },
                        'Rotated serial key and signed mobile QR token.'
                      )
                    }
                    className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Rotate QR
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={`New 6-digit PIN (current ${qrModalMember.pin_hint})`}
                    className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    disabled={modalWorking || newPinInput.length !== 6}
                    onClick={() =>
                      handleCredentialUpdate(
                        qrModalMember,
                        { pin: newPinInput },
                        'Updated 6-digit entry PIN (scrypt hashed).'
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                  >
                    Set PIN
                  </button>
                </div>

                <form onSubmit={handleProvisionPortal} className="flex items-center gap-2 pt-1">
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={portalPassword}
                    onChange={(e) => setPortalPassword(e.target.value)}
                    placeholder="Enable Member Portal password (8+ chars)"
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={modalWorking}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap disabled:opacity-50"
                  >
                    Enable Portal
                  </button>
                </form>
              </div>
            )}

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  setQrModalMember(null);
                  setModalNotice(null);
                  setNewPinInput('');
                  setPortalPassword('');
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
              >
                Close Pass
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Subscription Renewal Modal (Weekly / Monthly / Quarterly + Calendar) */}
      {renewMember && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmRenew}
            className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 my-8"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Renew Subscription — {renewMember.full_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {renewMember.member_code} · Current end date:{' '}
                  <span className="font-mono">{renewMember.subscription_end}</span>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close renewal modal"
                onClick={() => setRenewMember(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Subscription Plan</label>
                  <select
                    value={renewPlanId}
                    onChange={(e) => setRenewPlanId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {plans.map((p) => {
                      const pr = formatPlanPricing(
                        p.monthly_price_ngn,
                        p.monthly_price_cents,
                        currency,
                        renewCycle
                      );
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} — {pr.inline}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <div className="text-xs font-medium mb-1.5">Billing Cycle</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['weekly', 'monthly', 'quarterly'] as SubscriptionBillingCycle[]).map(
                      (cycle) => {
                        const cfg = BILLING_CYCLES[cycle];
                        const pObj = plans.find((p) => p.id === renewPlanId);
                        const pr = pObj
                          ? formatPlanPricing(
                              pObj.monthly_price_ngn,
                              pObj.monthly_price_cents,
                              currency,
                              cycle
                            )
                          : null;
                        return (
                          <button
                            key={cycle}
                            type="button"
                            aria-pressed={renewCycle === cycle}
                            onClick={() => handleRenewCycleChange(cycle)}
                            className={`p-2 rounded-lg border text-left transition-colors ${
                              renewCycle === cycle
                                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                                : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="text-xs font-semibold">{cfg.label}</div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {cfg.shortLabel}
                            </div>
                            {pr && (
                              <div className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-400 mt-0.5">
                                {pr.primary}
                              </div>
                            )}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRenewCalendarTarget('start')}
                    className={`p-2.5 rounded-lg border text-left ${
                      renewCalendarTarget === 'start'
                        ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-[11px] text-slate-500">Start Date</div>
                    <div className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                      {renewStart}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenewCalendarTarget('end')}
                    className={`p-2.5 rounded-lg border text-left ${
                      renewCalendarTarget === 'end'
                        ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-[11px] text-slate-500">Expiration Date</div>
                    <div className="text-xs font-mono font-semibold tabular-nums mt-0.5">
                      {renewEnd}
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <DateCalendarPicker
                  label={
                    renewCalendarTarget === 'start' ? 'Pick Start Date' : 'Pick Expiration Date'
                  }
                  value={renewCalendarTarget === 'start' ? renewStart : renewEnd}
                  onChange={handleRenewDatePick}
                  rangeStart={renewStart}
                  rangeEnd={renewEnd}
                  minDate={
                    renewCalendarTarget === 'end' ? addDaysToIsoDate(renewStart, 1) : undefined
                  }
                  compact
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRenewMember(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={renewing}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
              >
                {renewing ? 'Updating Subscription...' : 'Confirm Renewal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Confirmation & Email / WhatsApp Dispatch Modal */}
      {receiptModalData && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 text-xs my-8">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-base font-bold">
                  Confirmation & Payment Details — {receiptModalData.member.full_name}
                </h3>
                <p className="text-slate-500 mt-0.5 font-mono">
                  {receiptModalData.confirmation.receiptNumber} ·{' '}
                  {receiptModalData.confirmation.paymentMethodLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModalData(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {dispatchNotice && (
              <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300">
                {dispatchNotice}
              </div>
            )}

            <pre className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 max-h-60 overflow-y-auto">
              {receiptModalData.confirmation.emailBody}
            </pre>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {canWrite && (
                <>
                  <button
                    type="button"
                    disabled={sendingChannel !== null}
                    onClick={() =>
                      handleSendConfirmation(receiptModalData.member.id, 'email', true)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                  >
                    <Mail className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    Send Email
                  </button>
                  <button
                    type="button"
                    disabled={sendingChannel !== null}
                    onClick={() =>
                      handleSendConfirmation(receiptModalData.member.id, 'whatsapp', true)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    Send WhatsApp
                  </button>
                  <button
                    type="button"
                    disabled={sendingChannel !== null}
                    onClick={() =>
                      handleSendConfirmation(receiptModalData.member.id, 'both', true)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium whitespace-nowrap"
                  >
                    Send Both
                  </button>
                </>
              )}
              <a
                href={receiptModalData.confirmation.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-medium whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Biometric & 6-Digit PIN Enrollment Modal (launched from Member Directory) */}
      {enrollModalData && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Biometric & 6-Digit PIN Enrollment — {enrollModalData.member.full_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {enrollModalData.member.member_code} · {enrollModalData.member.plan_name} ·{' '}
                  {enrollModalData.member.location_name}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close biometric enrollment modal"
                onClick={() => setEnrollModalData(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <BiometricEnrollmentStudio
              member={enrollModalData.member}
              confirmation={enrollModalData.confirmation}
              userRoleCode={userRoleCode}
              onStatusRefreshed={(updatedMember, updatedConfirmation) => {
                setEnrollModalData({ member: updatedMember, confirmation: updatedConfirmation });
                loadAll();
              }}
              onEnrolled={(updatedMember, updatedConfirmation) => {
                setEnrollModalData({ member: updatedMember, confirmation: updatedConfirmation });
                loadAll();
                onDataChanged();
              }}
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setEnrollModalData(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
