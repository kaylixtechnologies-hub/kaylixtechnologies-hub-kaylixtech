import React, { useEffect, useState } from 'react';
import {
  Users,
  CalendarDays,
  Package,
  Fingerprint,
  BarChart3,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  Phone,
  Globe,
  Cpu,
  KeyRound,
  Building2,
  Lock,
  Layers,
  Send,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

export interface PublicCommercialPlan {
  code: 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR';
  name: string;
  tierLabel: string;
  monthlyPriceNgn: number;
  yearlyPriceNgn: number;
  lifetimePriceNgn: number;
  pricingSummary: string;
  capacitySummary: string;
  maxBranches: number;
  maxGates: number | 'Unlimited';
  maxMembers: number | 'Unlimited';
}

interface AuthShieldProductPageProps {
  onNavigateRoute: (path: string) => void;
}

const FALLBACK_PLANS: PublicCommercialPlan[] = [
  {
    code: 'TRAL',
    name: 'Free Trial (TRAL)',
    tierLabel: 'Trial',
    monthlyPriceNgn: 0,
    yearlyPriceNgn: 0,
    lifetimePriceNgn: 0,
    pricingSummary: '14-Day Full Evaluation · ₦0',
    capacitySummary:
      '1 Turnstile Gate, 2 Staff PCs, 50 Members max, Biometric / RFID Card / QR / PIN Entry.',
    maxBranches: 1,
    maxGates: 1,
    maxMembers: 50,
  },
  {
    code: 'BASC',
    name: 'Basic (BASC)',
    tierLabel: 'Basic',
    monthlyPriceNgn: 10000,
    yearlyPriceNgn: 100000,
    lifetimePriceNgn: 220000,
    pricingSummary: '₦10,000/mo · ₦100k/yr · ₦220k life',
    capacitySummary:
      '2 Turnstile Gates, 3 Staff PCs, 300 Members max, Accounts Portal, Inventory & Director Remote Tunnel.',
    maxBranches: 1,
    maxGates: 2,
    maxMembers: 300,
  },
  {
    code: 'STND',
    name: 'Standard (STND)',
    tierLabel: 'Standard',
    monthlyPriceNgn: 25000,
    yearlyPriceNgn: 250000,
    lifetimePriceNgn: 450000,
    pricingSummary: '₦25,000/mo · ₦250k/yr · ₦450k life',
    capacitySummary:
      '6 Turnstile Gates, 10 Staff Workstations, 1,500 Members max, /staff Recreational Bar & Accessories POS + Cloud Sync.',
    maxBranches: 1,
    maxGates: 6,
    maxMembers: 1500,
  },
  {
    code: 'PROF',
    name: 'Professional (PROF)',
    tierLabel: 'Professional',
    monthlyPriceNgn: 40000,
    yearlyPriceNgn: 400000,
    lifetimePriceNgn: 750000,
    pricingSummary: '₦40,000/mo · ₦400k/yr · ₦750k life',
    capacitySummary:
      '16 Turnstile Gates, Unlimited Staff, Unlimited Members, Up to 4 Branches + ngrok Multi-Site Oversight.',
    maxBranches: 4,
    maxGates: 16,
    maxMembers: 'Unlimited',
  },
  {
    code: 'ENTR',
    name: 'Enterprise (ENTR)',
    tierLabel: 'Enterprise',
    monthlyPriceNgn: 55000,
    yearlyPriceNgn: 550000,
    lifetimePriceNgn: 1000000,
    pricingSummary: '₦55,000/mo · ₦550k/yr · ₦1,000,000 life',
    capacitySummary:
      'Unlimited Turnstile Gates & Workstations, Unlimited Members, Up to 10+ Branches + HQ Satellite Sync.',
    maxBranches: 10,
    maxGates: 'Unlimited',
    maxMembers: 'Unlimited',
  },
];

const FACILITY_TYPES = [
  'Gyms',
  'Health and Fitness Clubs',
  'Yoga Studios',
  'Fitness Studios',
  'Pilates Studios',
  'Dance Studios',
  'Group Class Studios',
  'Personal Training Studios',
];

const CORE_MODULES = [
  {
    num: '01',
    title: 'Member Management',
    icon: Users,
    summary:
      'Complete member profiles, attendance timelines, guardian/emergency notes, renewal alerts, and instant gate credential issuance.',
    span: 'lg:col-span-2',
  },
  {
    num: '02',
    title: 'Biometric Access',
    icon: Fingerprint,
    summary:
      'Real-time fingerprint, Face ID, RFID/NFC smart card, QR code, and PIN turnstile verification with encrypted AES-256-GCM access logs.',
    span: 'lg:col-span-1',
  },
  {
    num: '03',
    title: 'Class Scheduling',
    icon: CalendarDays,
    summary:
      'Coordinate yoga, Pilates, dance, HIIT, and personal training sessions across instructors, rooms, and capacity caps.',
    span: 'lg:col-span-1',
  },
  {
    num: '04',
    title: 'Inventory Control',
    icon: Package,
    summary:
      'Track gym equipment, locker assets, recreational bar drinks, and sports supplements with reorder alerts and batch expiry checks.',
    span: 'lg:col-span-1',
  },
  {
    num: '05',
    title: 'Reports & Analytics',
    icon: BarChart3,
    summary:
      'Live branch occupancy, daily revenue reconciliation, peak-hour attendance heatmaps, and Director multi-site KPI dashboards.',
    span: 'lg:col-span-1',
  },
  {
    num: '06',
    title: 'Subscriptions & Payments',
    icon: CreditCard,
    summary:
      'Automated Naira & USD membership billing, instant payment confirmation receipts, 3-day expiry notifications, and Accounts Portal reconciliation.',
    span: 'lg:col-span-2',
  },
];

function formatNaira(amount: number): string {
  if (amount <= 0) return '₦0';
  return `₦${amount.toLocaleString('en-NG')}`;
}

export const AuthShieldProductPage: React.FC<AuthShieldProductPageProps> = ({
  onNavigateRoute,
}) => {
  const [plans, setPlans] = useState<PublicCommercialPlan[]>(FALLBACK_PLANS);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly' | 'lifetime'>('yearly');
  const [selectedPlan, setSelectedPlan] = useState<PublicCommercialPlan['code']>('PROF');
  const [heroImgError, setHeroImgError] = useState(false);

  // Order form state
  const [organizationName, setOrganizationName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [facilityType, setFacilityType] = useState('Gyms');
  const [city, setCity] = useState('Lagos');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<{
    orderCode: string;
    message: string;
    planName: string;
    quotedPriceNgn: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ plans: PublicCommercialPlan[] }>('/api/public/commercial-plans', {
      skipAuth: true,
    })
      .then((res) => {
        if (active && Array.isArray(res.plans) && res.plans.length > 0) {
          setPlans(res.plans);
        }
      })
      .catch(() => {
        // Fallback plans already loaded
      });
    return () => {
      active = false;
    };
  }, []);

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleSelectPlanForOrder(code: PublicCommercialPlan['code']) {
    setSelectedPlan(code);
    scrollToSection('register-order');
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setOrderSuccess(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        orderCode: string;
        message: string;
        planName: string;
        quotedPriceNgn: number;
      }>('/api/public/product-order', {
        method: 'POST',
        skipAuth: true,
        body: {
          productName: 'KaylixSoft AuthShield Gymnastic Pro 3.3.1',
          planCode: selectedPlan,
          billingCycle: selectedPlan === 'TRAL' ? 'trial' : billingCycle,
          organizationName,
          contactName,
          phone,
          email,
          facilityType,
          city,
          notes,
        },
      });
      setOrderSuccess(res);
      setOrganizationName('');
      setContactName('');
      setPhone('');
      setEmail('');
      setNotes('');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to submit deployment order right now.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const activeOrderPlan = plans.find((p) => p.code === selectedPlan) ?? plans[3];

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#0F172A] flex flex-col">
      {/* 3-Zone Top Bar Contract: Single-Line Wordmark | 5 Single-Line Nav Links | 1 Primary CTA */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-6 lg:px-10">
        <div className="max-w-[1280px] mx-auto h-full flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262')}
            className="flex items-center gap-2 shrink-0 whitespace-nowrap text-left"
          >
            <ShieldCheck className="w-6 h-6 text-[#F97316] shrink-0" />
            <span className="font-display font-bold text-lg tracking-tight whitespace-nowrap">
              <span className="text-[#F97316]">KaylixSoft</span>{' '}
              <span className="text-[#0B2A6F]">AuthShield</span>
            </span>
          </button>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
            aria-label="Primary navigation"
          >
            <button
              type="button"
              onClick={() => onNavigateRoute('/software-erp')}
              className="hover:text-[#0B2A6F] transition-colors whitespace-nowrap"
            >
              6-Product Suite
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('modules')}
              className="hover:text-[#0B2A6F] transition-colors whitespace-nowrap"
            >
              Modules
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('plans')}
              className="hover:text-[#0B2A6F] transition-colors whitespace-nowrap"
            >
              Plans &amp; Pricing
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/staff')}
              className="hover:text-[#0B2A6F] transition-colors whitespace-nowrap"
            >
              Staff Generator
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')}
              className="hover:text-[#0B2A6F] transition-colors whitespace-nowrap"
            >
              Admin Portal
            </button>
          </nav>

          <button
            type="button"
            onClick={() => scrollToSection('register-order')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Get AuthShield 3.3.1
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* HERO SECTION — Deep Navy Corporate Band with Asymmetric Split & High-Impact Visual */}
        <section className="bg-[#07142E] text-white border-b border-slate-800">
          <div className="max-w-[1280px] mx-auto px-6 lg:px-10 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="text-xs font-mono uppercase tracking-widest text-orange-400">
                KaylixSoft AuthShield™ Gymnastic Pro 3.3.1 · Manage · Secure · Grow
              </div>

              <h1
                className="font-display font-extrabold tracking-tight text-white leading-[1.08]"
                style={{
                  fontSize: 'clamp(2.25rem, 4vw, 3.6rem)',
                  textWrap: 'balance',
                }}
              >
                The Complete Fitness{' '}
                <span className="text-[#F97316]">Management Solution!</span>
              </h1>

              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
                Built for standard and professional fitness facilities — including Gyms, Health and
                Fitness Clubs, Yoga Studios, Fitness Studios, Pilates Studios, Dance Studios, Group
                Class Studios, and Personal Training Studios.
              </p>

              <div className="text-xs font-medium text-blue-200 tracking-wide">
                Secure. Reliable. Easy to Use. · On-Premise &amp; Cloud Sync · Anti-Fraud Hardware
                Shield
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => scrollToSection('register-order')}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-sm font-bold transition-colors whitespace-nowrap"
                >
                  Get KaylixSoft AuthShield Gymnastic Pro 3.3.1
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="https://wa.me/2348060395329?text=Hello%20Kaylix%20Technologies%2C%20I%20would%20like%20to%20order%20KaylixSoft%20AuthShield%20Gymnastic%20Pro%203.3.1"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Phone className="w-4 h-4" />
                  WhatsApp 08060395329
                </a>
                <button
                  type="button"
                  onClick={() => onNavigateRoute('/')}
                  className="inline-flex items-center gap-1.5 px-4 py-3.5 rounded-lg border border-white/20 hover:bg-white/10 text-sm font-medium text-slate-100 transition-colors whitespace-nowrap"
                >
                  Launch Live Console
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#0F1E3D] shadow-2xl">
                {!heroImgError ? (
                  <img
                    src="/src/assets/images/hero_authshield_fitness_1795964709882.jpg"
                    alt="Fitness facility manager operating KaylixSoft AuthShield Gymnastic Pro 3.3.1 on tablet inside a modern gym"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="w-full h-[300px] sm:h-[380px] object-cover"
                  />
                ) : (
                  <div className="w-full h-[340px] bg-gradient-to-br from-[#0B2A6F] to-[#07142E] flex flex-col items-center justify-center p-8 text-center">
                    <ShieldCheck className="w-16 h-16 text-[#F97316] mb-3" />
                    <div className="font-display text-xl font-bold text-white">
                      KaylixSoft AuthShield™ Gymnastic Pro 3.3.1
                    </div>
                    <div className="text-xs text-blue-200 mt-1">Manage · Secure · Grow</div>
                  </div>
                )}
                <div className="px-5 py-4 bg-[#0B1733] border-t border-white/10 grid grid-cols-3 gap-4 text-left">
                  <div>
                    <div className="font-mono text-base sm:text-lg font-bold tabular-nums text-white">
                      6 Modules
                    </div>
                    <div className="text-[11px] text-slate-400">Unified Operations</div>
                  </div>
                  <div>
                    <div className="font-mono text-base sm:text-lg font-bold tabular-nums text-orange-400">
                      AES-256
                    </div>
                    <div className="text-[11px] text-slate-400">Encrypted Access Logs</div>
                  </div>
                  <div>
                    <div className="font-mono text-base sm:text-lg font-bold tabular-nums text-emerald-400">
                      HWID Lock
                    </div>
                    <div className="text-[11px] text-slate-400">Anti-Fraud Registry</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SUPPORTED FITNESS FACILITIES STRIP — Zero-Pill Typography Band */}
        <section className="bg-slate-50 border-b border-slate-200 py-5 px-6 lg:px-10">
          <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs font-mono uppercase tracking-wider text-[#0B2A6F] font-semibold">
              Built For Every Fitness Discipline
            </div>
            <div className="text-xs sm:text-sm text-slate-700 font-medium">
              {FACILITY_TYPES.join('  ·  ')}
            </div>
          </div>
        </section>

        {/* 6 CORE MODULES — Editorial Asymmetric Bento Grid */}
        <section id="modules" className="py-16 lg:py-20 px-6 lg:px-10 bg-white">
          <div className="max-w-[1280px] mx-auto space-y-10">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono uppercase tracking-widest text-[#F97316] font-semibold">
                6 Integrated Operations Modules · Gymnastic Pro 3.3.1
              </div>
              <h2
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-950"
                style={{ textWrap: 'balance' }}
              >
                Every front desk, turnstile gate, class studio, and revenue stream under one roof.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {CORE_MODULES.map((mod) => {
                const Icon = mod.icon;
                return (
                  <article
                    key={mod.num}
                    className={`${mod.span} rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-[#0B2A6F]/30 transition-colors p-6 flex flex-col justify-between gap-4`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-[#F97316]">{mod.num}.</span>
                      <Icon className="w-5 h-5 text-[#0B2A6F]" />
                    </div>
                    <div className="space-y-2">
                      <h3 className="font-display text-lg font-bold text-slate-950">{mod.title}</h3>
                      <p className="text-sm text-slate-600 leading-relaxed">{mod.summary}</p>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Visual Deployment Gallery — Real Fitness Club Environments */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
              <figure className="rounded-xl overflow-hidden border border-slate-200 bg-white flex flex-col">
                <img
                  src="/src/assets/images/authshield_biometric_gate_1795983126858.jpg"
                  alt="Biometric fingerprint and QR optical speed-gate turnstiles powered by KaylixSoft AuthShield"
                  referrerPolicy="no-referrer"
                  className="w-full h-48 object-cover"
                />
                <figcaption className="p-4 space-y-1">
                  <div className="font-display text-sm font-bold text-slate-950">
                    Biometric &amp; QR Turnstile Speed Gates
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Instant sub-5ms member verification across fingerprint, facial recognition,
                    RFID/NFC cards, and dynamic QR passes.
                  </p>
                </figcaption>
              </figure>

              <figure className="rounded-xl overflow-hidden border border-slate-200 bg-white flex flex-col">
                <img
                  src="/src/assets/images/authshield_control_desk_1795983128588.jpg"
                  alt="Gym front-desk reception running KaylixSoft AuthShield check-in, RFID cards, and subscriptions"
                  referrerPolicy="no-referrer"
                  className="w-full h-48 object-cover"
                />
                <figcaption className="p-4 space-y-1">
                  <div className="font-display text-sm font-bold text-slate-950">
                    Front-Desk Reception, Accounts &amp; /staff POS
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Unified check-in desk, automated subscription renewals, Accounts payment
                    verification, and isolated Recreational Bar &amp; Accessories retail POS.
                  </p>
                </figcaption>
              </figure>

              <figure className="rounded-xl overflow-hidden border border-slate-200 bg-white flex flex-col">
                <img
                  src="/src/assets/images/authshield_studio_classes_1795983130077.jpg"
                  alt="Yoga, Pilates, and group fitness class studio managed with KaylixSoft AuthShield scheduling"
                  referrerPolicy="no-referrer"
                  className="w-full h-48 object-cover"
                />
                <figcaption className="p-4 space-y-1">
                  <div className="font-display text-sm font-bold text-slate-950">
                    Multi-Studio Class &amp; Trainer Scheduling
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Built for Gyms, Health Clubs, Yoga, Pilates, Dance, Group Class &amp; Personal
                    Training Studios with real-time capacity tracking.
                  </p>
                </figcaption>
              </figure>
            </div>

            {/* Hardware Anti-Fraud + Portal Architecture Strip */}
            <div className="rounded-xl overflow-hidden bg-[#0B2A6F] text-white grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-4 relative min-h-[200px] bg-[#071535]">
                <img
                  src="/src/assets/images/authshield_hardware_shield_1795983131434.jpg"
                  alt="Motherboard hardware fingerprint anti-fraud licensing core"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#0B2A6F]/80 hidden lg:block" />
              </div>
              <div className="lg:col-span-8 p-6 sm:p-8 flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase tracking-wider text-orange-300">
                    Motherboard Hardware Binding · 5-Chunk Cryptographic Key Registry
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-bold">
                    Hardware-Locked Commercial Licensing Against Piracy &amp; Unauthorized Cloning
                  </h3>
                  <p className="text-sm text-blue-100/90 leading-relaxed">
                    Every KaylixSoft AuthShield workstation reads its PC motherboard serial and
                    system UUID, comparing active 5-chunk keys against the central Kaylix
                    Technologies License Registry. Unauthorized cloned machines are automatically
                    blocked without interrupting your original licensed club server.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/staff')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-white text-[#0B2A6F] hover:bg-blue-50 text-xs font-bold whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Staff Generator Desk
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-xs font-bold whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Admin Generator &amp; Pricing
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5 COMMERCIAL PLANS & PRICING (Live Editable by Director Admin) */}
        <section id="plans" className="py-16 lg:py-20 px-6 lg:px-10 bg-slate-50 border-y border-slate-200">
          <div className="max-w-[1280px] mx-auto space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-mono uppercase tracking-widest text-[#F97316] font-semibold">
                  Official Turnkey Packages · Nigerian Naira (₦)
                </div>
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-950">
                  5 Commercial Plans &amp; Capacities
                </h2>
                <p className="text-sm text-slate-600">
                  Transparent licensing with full on-site engineering installation, OEM hardware
                  warranty, and 24-hour support from our Lagos and Abuja engineering hubs.
                </p>
              </div>

              <div
                role="group"
                aria-label="Billing cycle"
                className="inline-flex p-1 rounded-lg bg-white border border-slate-200 self-start"
              >
                {(['monthly', 'yearly', 'lifetime'] as const).map((cycle) => (
                  <button
                    key={cycle}
                    type="button"
                    onClick={() => setBillingCycle(cycle)}
                    className={`px-3.5 py-2 rounded-md text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                      billingCycle === cycle
                        ? 'bg-[#0B2A6F] text-white'
                        : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {cycle}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
              {plans.map((plan) => {
                const isFeatured = plan.code === 'PROF';
                const priceValue =
                  plan.code === 'TRAL'
                    ? 0
                    : billingCycle === 'monthly'
                      ? plan.monthlyPriceNgn
                      : billingCycle === 'lifetime'
                        ? plan.lifetimePriceNgn
                        : plan.yearlyPriceNgn;
                const priceUnit =
                  plan.code === 'TRAL'
                    ? '14 days'
                    : billingCycle === 'monthly'
                      ? '/ month'
                      : billingCycle === 'lifetime'
                        ? 'one-time'
                        : '/ year';

                return (
                  <div
                    key={plan.code}
                    className={`rounded-xl p-5 flex flex-col justify-between gap-5 border transition-colors ${
                      isFeatured
                        ? 'bg-[#07142E] text-white border-[#F97316]'
                        : 'bg-white text-slate-900 border-slate-200 hover:border-[#0B2A6F]/40'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span
                          className={
                            isFeatured ? 'text-orange-400 font-bold' : 'text-[#0B2A6F] font-bold'
                          }
                        >
                          {plan.code}
                        </span>
                        <span className={isFeatured ? 'text-blue-200' : 'text-slate-500'}>
                          {isFeatured ? 'Recommended' : plan.tierLabel}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-bold">{plan.name}</h3>

                      <div>
                        <div className="font-mono text-2xl font-extrabold tabular-nums">
                          {formatNaira(priceValue)}
                        </div>
                        <div
                          className={`text-xs font-mono mt-0.5 ${
                            isFeatured ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {priceUnit}
                        </div>
                      </div>

                      <div
                        className={`text-[11px] font-mono pt-2 border-t ${
                          isFeatured
                            ? 'border-white/10 text-blue-200'
                            : 'border-slate-100 text-slate-500'
                        }`}
                      >
                        {plan.pricingSummary}
                      </div>

                      <p
                        className={`text-xs leading-relaxed ${
                          isFeatured ? 'text-slate-200' : 'text-slate-600'
                        }`}
                      >
                        {plan.capacitySummary}
                      </p>

                      <div
                        className={`text-[11px] font-mono space-y-1 pt-2 ${
                          isFeatured ? 'text-slate-300' : 'text-slate-600'
                        }`}
                      >
                        <div>
                          Branches: {plan.maxBranches}
                          {plan.code === 'ENTR' ? '+' : ''}
                        </div>
                        <div>Turnstile Gates: {plan.maxGates}</div>
                        <div>Members: {plan.maxMembers}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSelectPlanForOrder(plan.code)}
                      className={`w-full py-2.5 px-3 rounded-lg text-xs font-bold transition-colors ${
                        isFeatured
                          ? 'bg-[#F97316] hover:bg-orange-600 text-white'
                          : 'bg-slate-900 hover:bg-[#0B2A6F] text-white'
                      }`}
                    >
                      Select {plan.tierLabel} Plan
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* INTERACTIVE REGISTRATION & DEPLOYMENT ORDER SECTION */}
        <section id="register-order" className="py-16 lg:py-20 px-6 lg:px-10 bg-white">
          <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-2">
                <div className="text-xs font-mono uppercase tracking-widest text-[#F97316] font-semibold">
                  2. Register &amp; Order · Turnkey Commissioning
                </div>
                <h2 className="font-display text-3xl font-bold tracking-tight text-slate-950">
                  Initiate Your AuthShield Deployment Order
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Request immediate software license issuance, biometric turnstile hardware pairing,
                  or a customized site survey from our Lagos and Abuja engineering hubs.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3 text-sm">
                <div className="font-semibold text-slate-900">Selected Package Summary</div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600">Commercial Tier</span>
                  <span className="font-mono font-bold text-[#0B2A6F]">{activeOrderPlan.name}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600">Pricing Structure</span>
                  <span className="font-mono text-slate-900">{activeOrderPlan.pricingSummary}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600">Included Support</span>
                  <span className="font-medium text-emerald-700">24-Hour Engineering Desk</span>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#0B2A6F]" />
                  <span className="font-mono">kaylixtechnologies.onrender.com/authshield</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-emerald-600" />
                  <span className="font-mono font-semibold text-slate-900">
                    WhatsApp &amp; Voice: 08060395329 (+2348060395329)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#F97316]" />
                  <span>Windows 10/11 &amp; Linux Server · Hardware-Locked Commercial License</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <form
                onSubmit={handleSubmitOrder}
                className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-5 shadow-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      License Plan *
                    </label>
                    <select
                      value={selectedPlan}
                      onChange={(e) =>
                        setSelectedPlan(e.target.value as PublicCommercialPlan['code'])
                      }
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    >
                      {plans.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.name} — {p.pricingSummary}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Facility Category *
                    </label>
                    <select
                      value={facilityType}
                      onChange={(e) => setFacilityType(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    >
                      {FACILITY_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {ft}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Gym / Studio Organization Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="e.g. Apex Athletic Club Lekki"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Director / Contact Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="e.g. Dr. Chinedu Okafor"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      WhatsApp / Phone *
                    </label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+234 806 039 5329"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Official Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="director@yourgym.com"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      City / Branch Location
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Lagos / Abuja / PH"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Deployment Requirements (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Number of turnstile gates, biometric scanners, branches, or installation dates..."
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0B2A6F]"
                  />
                </div>

                {formError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {formError}
                  </div>
                )}

                {orderSuccess && (
                  <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                    <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Order Confirmed · Reference {orderSuccess.orderCode}
                    </div>
                    <div>{orderSuccess.message}</div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-sm font-bold transition-colors disabled:opacity-60"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? 'Submitting Order...' : 'Submit Registration & Order'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateRoute('/software-erp')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B2A6F] hover:underline"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    View All 6 KaylixSoft ERP Products
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      </main>

      {/* Corporate Footer */}
      <footer className="bg-[#07142E] text-slate-300 border-t border-slate-800 px-6 lg:px-10 py-10">
        <div className="max-w-[1280px] mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1">
            <div className="font-display text-base font-bold text-white">
              Powered by <span className="text-[#F97316]">Kaylix</span> Technologies
            </div>
            <div className="text-xs text-slate-400 font-mono">
              kaylixtechnologies.onrender.com/page-kaylixsoft-authshield-5262 · WhatsApp 08060395329
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs">
            <button
              type="button"
              onClick={() => onNavigateRoute('/software-erp')}
              className="hover:text-white transition-colors"
            >
              6-Product Suite
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/staff')}
              className="hover:text-white transition-colors"
            >
              Staff License Generator
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')}
              className="hover:text-white transition-colors"
            >
              Admin Pricing &amp; Generator
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/')}
              className="inline-flex items-center gap-1 text-orange-400 hover:text-orange-300 font-semibold"
            >
              <Building2 className="w-3.5 h-3.5" />
              AuthShield Console
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
