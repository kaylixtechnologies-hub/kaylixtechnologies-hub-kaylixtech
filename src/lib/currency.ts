export type DisplayCurrency = 'NGN' | 'USD';

export type SubscriptionBillingCycle = 'weekly' | 'monthly' | 'quarterly';

export interface BillingCycleMeta {
  code: SubscriptionBillingCycle;
  label: string;
  shortLabel: string;
  durationDays: number;
  priceMultiplier: number;
  suffix: string;
  savingsNote?: string;
}

export const BILLING_CYCLES: Record<SubscriptionBillingCycle, BillingCycleMeta> = {
  weekly: {
    code: 'weekly',
    label: 'Weekly',
    shortLabel: '7 days',
    durationDays: 7,
    priceMultiplier: 0.3,
    suffix: '/wk',
  },
  monthly: {
    code: 'monthly',
    label: 'Monthly',
    shortLabel: '30 days',
    durationDays: 30,
    priceMultiplier: 1,
    suffix: '/mo',
  },
  quarterly: {
    code: 'quarterly',
    label: 'Quarterly',
    shortLabel: '90 days',
    durationDays: 90,
    priceMultiplier: 2.7,
    suffix: '/qtr',
    savingsNote: 'Save 10%',
  },
};

export function formatNaira(amountNgn: number): string {
  return `₦${Math.round(amountNgn).toLocaleString('en-NG')}`;
}

export function formatUsd(cents: number): string {
  const dollars = cents / 100;
  return `$${dollars % 1 === 0 ? dollars.toFixed(0) : dollars.toFixed(2)}`;
}

export function formatDualAmount(
  amountNgn: number,
  usdCents: number,
  preferred: DisplayCurrency = 'NGN'
): { primary: string; secondary: string; inline: string } {
  const ngn = formatNaira(amountNgn);
  const usd = `${formatUsd(usdCents)} USD`;
  if (preferred === 'USD') {
    return {
      primary: formatUsd(usdCents),
      secondary: `${ngn} NGN`,
      inline: `${usd} / ${ngn}`,
    };
  }
  return {
    primary: ngn,
    secondary: usd,
    inline: `${ngn} / ${usd}`,
  };
}

export function formatPlanPricing(
  amountNgn: number,
  usdCents: number,
  preferred: DisplayCurrency = 'NGN',
  cycle: SubscriptionBillingCycle = 'monthly'
): { primary: string; secondary: string; inline: string; suffix: string; durationDays: number } {
  const cfg = BILLING_CYCLES[cycle] ?? BILLING_CYCLES.monthly;
  const scaledNgn =
    cycle === 'monthly'
      ? amountNgn
      : Math.round((amountNgn * cfg.priceMultiplier) / 500) * 500;
  const scaledCents =
    cycle === 'monthly' ? usdCents : Math.round(usdCents * cfg.priceMultiplier);
  const dual = formatDualAmount(scaledNgn, scaledCents, preferred);
  return {
    ...dual,
    suffix: cfg.suffix,
    durationDays: cfg.durationDays,
  };
}

export function computeDailyRateNgn(monthlyPriceNgn: number): number {
  return Math.max(500, Math.round(monthlyPriceNgn / 30 / 100) * 100);
}

export function computeWeeklyMultiDayPricing(params: {
  monthlyPriceNgn: number;
  monthlyPriceCents: number;
  selectedDaysCount: number;
  weeksCount: number;
  customDailyRateNgn?: number | null;
  ngnPerUsd?: number;
}): {
  dailyRateNgn: number;
  selectedDaysCount: number;
  weeksCount: number;
  totalActiveDays: number;
  calendarSpanDays: number;
  amountNgn: number;
  amountCents: number;
} {
  const safeDays = Math.max(1, Math.min(7, Math.round(params.selectedDaysCount || 1)));
  const safeWeeks = Math.max(1, Math.min(52, Math.round(params.weeksCount || 1)));
  const defaultDaily = computeDailyRateNgn(params.monthlyPriceNgn);
  const dailyRateNgn =
    params.customDailyRateNgn && Number.isFinite(params.customDailyRateNgn) && params.customDailyRateNgn >= 100
      ? Math.round(params.customDailyRateNgn)
      : defaultDaily;
  const totalActiveDays = safeDays * safeWeeks;
  const calendarSpanDays = safeWeeks * 7;
  const amountNgn = dailyRateNgn * totalActiveDays;
  const fx = params.ngnPerUsd && params.ngnPerUsd >= 100 ? params.ngnPerUsd : 1420;
  const amountCents = Math.max(100, Math.round((amountNgn / fx) * 100));
  return {
    dailyRateNgn,
    selectedDaysCount: safeDays,
    weeksCount: safeWeeks,
    totalActiveDays,
    calendarSpanDays,
    amountNgn,
    amountCents,
  };
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

