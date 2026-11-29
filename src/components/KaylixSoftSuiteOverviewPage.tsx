import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  ShieldCheck,
  Phone,
  Layers,
  KeyRound,
  Lock,
  Building2,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PublicCommercialPlan } from './AuthShieldProductPage';

interface KaylixSoftSuiteOverviewPageProps {
  onNavigateRoute: (path: string) => void;
}

interface SuiteProductItem {
  slot: number;
  id: string;
  name: string;
  highlightName: string;
  subtitle: string;
  description: string;
  imageUrl: string;
  active: boolean;
  versionLine: string;
  keyFeatures: string[];
  benefits: string[];
  ctaLabel: string;
  targetRoute: string;
}

const DEFAULT_PLANS: PublicCommercialPlan[] = [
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
  'Gym / Health & Fitness Club',
  'Yoga Studio',
  'Fitness Studio',
  'Pilates Studio',
  'Dance Studio',
  'Group Class Studio',
  'Personal Training Studio',
];

export const KaylixSoftSuiteOverviewPage: React.FC<KaylixSoftSuiteOverviewPageProps> = ({
  onNavigateRoute,
}) => {
  const [plans, setPlans] = useState<PublicCommercialPlan[]>(DEFAULT_PLANS);
  const [authShieldFromPrice, setAuthShieldFromPrice] = useState('₦10,000/mo');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [activeInquiryModal, setActiveInquiryModal] = useState<string | null>(null);

  // Inline AuthShield Plans & Registration Modals (replaces Business Suite completely in Slot #5)
  const [showAuthShieldPlans, setShowAuthShieldPlans] = useState(false);
  const [showAuthShieldRegister, setShowAuthShieldRegister] = useState(false);
  const [selectedPlanCode, setSelectedPlanCode] = useState<'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR'>('PROF');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly' | 'lifetime' | 'trial'>('yearly');
  const [organizationName, setOrganizationName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [facilityType, setFacilityType] = useState(FACILITY_TYPES[0]);
  const [city, setCity] = useState('');
  const [notes, setNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderReceipt, setOrderReceipt] = useState<{
    orderCode: string;
    planName: string;
    quotedPriceNgn: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ plans: PublicCommercialPlan[] }>('/api/public/commercial-plans', {
      skipAuth: true,
    })
      .then((res) => {
        if (!active || !res.plans?.length) return;
        setPlans(res.plans);
        const basic = res.plans.find((p) => p.code === 'BASC');
        if (basic && basic.monthlyPriceNgn > 0) {
          setAuthShieldFromPrice(`₦${basic.monthlyPriceNgn.toLocaleString('en-NG')}/mo`);
        }
      })
      .catch(() => {
        // default fallback already set
      });
    return () => {
      active = false;
    };
  }, []);

  function openRegistrationForPlan(code: 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR') {
    setSelectedPlanCode(code);
    if (code === 'TRAL') setBillingCycle('trial');
    else if (billingCycle === 'trial') setBillingCycle('yearly');
    setOrderError(null);
    setOrderReceipt(null);
    setShowAuthShieldPlans(false);
    setShowAuthShieldRegister(true);
  }

  async function handleSubmitAuthShieldRegistration(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingOrder(true);
    setOrderError(null);
    setOrderReceipt(null);
    try {
      const res = await apiRequest<{
        created: boolean;
        orderCode: string;
        planName: string;
        quotedPriceNgn: number;
        message: string;
      }>('/api/public/product-order', {
        method: 'POST',
        skipAuth: true,
        body: {
          productName: 'KaylixSoft AuthShield Gymnastic Pro 3.3.1',
          planCode: selectedPlanCode,
          billingCycle: selectedPlanCode === 'TRAL' ? 'trial' : billingCycle,
          organizationName,
          contactName,
          phone,
          email,
          facilityType,
          city,
          notes,
        },
      });
      setOrderReceipt({
        orderCode: res.orderCode,
        planName: res.planName,
        quotedPriceNgn: res.quotedPriceNgn,
        message: res.message,
      });
      setOrganizationName('');
      setContactName('');
      setPhone('');
      setEmail('');
      setCity('');
      setNotes('');
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Unable to submit registration order.');
    } finally {
      setSubmittingOrder(false);
    }
  }

  const products: SuiteProductItem[] = [
    {
      slot: 1,
      id: 'pos',
      name: 'KaylixSoft',
      highlightName: 'POS',
      subtitle: 'Smart Point of Sale for Modern Business',
      description: 'Fast, secure, and easy-to-use POS system for retail, hospitality, and more.',
      imageUrl: '/src/assets/images/suite_pos_terminal_1795964710767.jpg',
      active: true,
      versionLine: 'v3.4.2 Enterprise · 5 Plans · From ₦8,000/mo',
      keyFeatures: [
        'Fast Checkout & Billing',
        'Multiple Payments',
        'Inventory Integration',
        'Real-Time Reporting',
        'Sales Analytics',
      ],
      benefits: ['Boost Sales', 'Improve Efficiency', 'Grow Your Business'],
      ctaLabel: 'Open KaylixSoft POS',
      targetRoute: '/page-kaylixsoft-authshield-5262',
    },
    {
      slot: 2,
      id: 'mart',
      name: 'KaylixSoft',
      highlightName: 'Mart',
      subtitle: 'Complete Supermarket & Retail Management',
      description: 'Manage your supermarket or retail store efficiently with ease.',
      imageUrl: '/src/assets/images/suite_mart_retail_1795964712191.jpg',
      active: false,
      versionLine: 'Disabled · Unavailable',
      keyFeatures: [
        'Smart Inventory',
        'Barcode Scanning',
        'Sales Management',
        'Customer Loyalty',
        'Reports & Analytics',
      ],
      benefits: ['Reduce Stock Loss', 'Enhance Customer Experience', 'Increase Profit'],
      ctaLabel: 'KaylixSoft Mart (Disabled)',
      targetRoute: '',
    },
    {
      slot: 3,
      id: 'hospitality',
      name: 'KaylixSoft',
      highlightName: 'Hospitality',
      subtitle: 'Hotel & Restaurant Management Solution',
      description: 'Deliver exceptional guest experience with a powerful hospitality solution.',
      imageUrl: '/src/assets/images/suite_hospitality_desk_1795964713544.jpg',
      active: false,
      versionLine: 'Disabled · Unavailable',
      keyFeatures: [
        'Reservation Management',
        'Room Management',
        'Restaurant POS',
        'Guest Profile',
        'Reports & Analytics',
      ],
      benefits: ['Improve Guest Satisfaction', 'Optimize Operations', 'Increase Revenue'],
      ctaLabel: 'KaylixSoft Hospitality (Disabled)',
      targetRoute: '',
    },
    {
      slot: 4,
      id: 'inventory',
      name: 'KaylixSoft',
      highlightName: 'Inventory',
      subtitle: 'Smart Stock & Warehouse Management',
      description: 'Take control of your stock and inventory with real-time visibility.',
      imageUrl: '/src/assets/images/suite_inventory_warehouse_1795964722001.jpg',
      active: false,
      versionLine: 'Disabled · Unavailable',
      keyFeatures: [
        'Stock Tracking',
        'Warehouse Management',
        'Low Stock Alerts',
        'Stock Reports',
        'Multi-Location Support',
      ],
      benefits: ['Reduce Stockouts', 'Minimize Waste', 'Optimize Inventory'],
      ctaLabel: 'KaylixSoft Inventory (Disabled)',
      targetRoute: '',
    },
    // SLOT #5 — KAYLIXSOFT AUTHSHIELD (REPLACES KAYLIXSOFT BUSINESS SUITE)
    {
      slot: 5,
      id: 'authshield',
      name: 'KaylixSoft',
      highlightName: 'AuthShield',
      subtitle: 'Gymnastic Pro 3.3.1 · Complete Fitness Management Solution',
      description:
        'Built for Gyms, Health & Fitness Clubs, Yoga, Pilates, Dance, Group Class & Personal Training Studios.',
      imageUrl: '/src/assets/images/authshield_biometric_gate_1795983126858.jpg',
      active: true,
      versionLine: `v3.3.1 Gymnastic Pro · 5 Plans · From ${authShieldFromPrice}`,
      keyFeatures: [
        'Member Management',
        'Class Scheduling',
        'Inventory Control',
        'Biometric Access',
        'Reports & Analytics',
        'Subscriptions & Payments',
      ],
      benefits: [
        'Manage · Secure · Grow',
        'PC Motherboard Anti-Fraud License Lock',
        'Secure. Reliable. Easy to Use.',
      ],
      ctaLabel: 'Open KaylixSoft AuthShield',
      targetRoute: '/page-kaylixsoft-authshield-5262',
    },
    {
      slot: 6,
      id: 'streamgate',
      name: 'KaylixSoft',
      highlightName: 'StreamGate',
      subtitle: 'Live Streaming & Media Delivery',
      description: 'Stream, broadcast and deliver content with professional quality.',
      imageUrl: '/src/assets/images/suite_streamgate_studio_1795964722622.jpg',
      active: false,
      versionLine: 'Disabled · Unavailable',
      keyFeatures: [
        'Live Streaming',
        'Multi-Platform Distribution',
        'Audience Analytics',
        'Monetization Tools',
        'Media Library',
      ],
      benefits: ['Reach More Viewers', 'Engage Your Audience', 'Monetize Your Content'],
      ctaLabel: 'KaylixSoft StreamGate (Disabled)',
      targetRoute: '',
    },
  ];

  const selectedPlanObj = plans.find((p) => p.code === selectedPlanCode) ?? plans[3];

  return (
    <div className="min-h-screen bg-[#070E24] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 h-16 bg-[#0B1535]/95 backdrop-blur-xs border-b border-white/10 px-6 lg:px-10">
        <div className="max-w-[1320px] mx-auto h-full flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => onNavigateRoute('/software-erp')}
            className="flex items-center gap-2 shrink-0 whitespace-nowrap"
          >
            <Layers className="w-5 h-5 text-[#F97316]" />
            <span className="font-display font-bold text-lg tracking-tight text-white whitespace-nowrap">
              <span className="text-[#F97316]">KaylixSoft</span> Platform
            </span>
          </button>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300"
            aria-label="Suite navigation"
          >
            <button
              type="button"
              onClick={() => onNavigateRoute('/software-erp')}
              className="text-white font-semibold whitespace-nowrap"
            >
              Products
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262')}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              AuthShield Pro
            </button>
            <button
              type="button"
              onClick={() => setShowAuthShieldPlans(true)}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              Pricing
            </button>
            <button
              type="button"
              onClick={() => openRegistrationForPlan('PROF')}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              Registration &amp; Order
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')}
              className="hover:text-white transition-colors whitespace-nowrap"
            >
              Admin Portal
            </button>
          </nav>

          <button
            type="button"
            onClick={() => openRegistrationForPlan('PROF')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
          >
            Register AuthShield
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-6 lg:px-10 py-10 lg:py-14 space-y-10">
        {/* Header Band */}
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-white/10 pb-8">
          <div className="space-y-2.5 max-w-3xl">
            <div className="text-xs font-mono uppercase tracking-widest text-orange-400">
              Unified Corporate Design Architecture · Powered By Kaylix Technologies
            </div>
            <h1
              className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              KaylixSoft Six-Product Suite Visual Overview
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Enterprise software solutions engineered by Kaylix Technologies. Explore active
              commercial releases — <strong className="text-white">KaylixSoft POS</strong> and{' '}
              <strong className="text-orange-400">KaylixSoft AuthShield Gymnastic Pro 3.3.1</strong>{' '}
              (Slot #5) — alongside upcoming ERP verticals.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://wa.me/2348060395329"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5" />
              +2348060395329
            </a>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/staff')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-white/20 hover:bg-white/10 text-xs font-semibold text-white whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5 text-orange-400" />
              Staff Generator
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-white/20 hover:bg-white/10 text-xs font-semibold text-white whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-orange-400" />
              Admin License Desk
            </button>
          </div>
        </section>

        {/* 3x2 SIX-PRODUCT SUITE VISUAL GRID */}
        <section
          aria-label="KaylixSoft Six-Product Suite"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6"
        >
          {products.map((product) => {
            const isAuthShield = product.id === 'authshield';
            return (
              <article
                key={product.id}
                className={`rounded-2xl overflow-hidden border flex flex-col justify-between transition-all ${
                  product.active
                    ? isAuthShield
                      ? 'bg-[#0F1D44] border-[#F97316] shadow-xl shadow-orange-950/20'
                      : 'bg-[#0F1D44] border-blue-400/40 shadow-lg'
                    : 'bg-[#0C142B]/80 border-white/10 opacity-75'
                }`}
              >
                <div>
                  {/* Visual Banner Header */}
                  <div className="relative h-56 overflow-hidden bg-[#09122B]">
                    {!failedImages[product.id] ? (
                      <img
                        src={product.imageUrl}
                        alt={`${product.name} ${product.highlightName} — ${product.subtitle}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [product.id]: true }))
                        }
                        className={`w-full h-full object-cover ${
                          product.active ? '' : 'grayscale opacity-45'
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#0B2A6F]/50">
                        <ShieldCheck className="w-12 h-12 text-slate-400" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#09122B] via-[#09122B]/55 to-transparent" />
                    <div className="absolute top-3 left-4 right-4 flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="text-slate-100 font-semibold">
                        0{product.slot} · {product.name}
                      </span>
                      <span
                        className={
                          product.active
                            ? 'text-orange-300 font-semibold'
                            : 'text-slate-400'
                        }
                      >
                        {product.versionLine}
                      </span>
                    </div>
                    <div className="absolute bottom-3 left-4 right-4">
                      <h2 className="font-display text-2xl font-extrabold tracking-tight text-white">
                        {product.name}{' '}
                        <span className={product.active ? 'text-[#F97316]' : 'text-slate-400'}>
                          {product.highlightName}
                        </span>
                      </h2>
                      <p className="text-xs text-slate-200 font-medium mt-0.5">
                        {product.subtitle}
                      </p>
                    </div>
                  </div>

                  {/* Body Details */}
                  <div className="p-5 space-y-4">
                    <p className="text-xs text-slate-300 leading-relaxed">{product.description}</p>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                        Key Features
                      </div>
                      <div className="text-xs text-slate-200 leading-relaxed">
                        {product.keyFeatures.join('  ·  ')}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-white/10 space-y-1.5">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                        Benefits
                      </div>
                      <ul className="space-y-1">
                        {product.benefits.map((b) => (
                          <li
                            key={b}
                            className="flex items-center gap-2 text-xs text-slate-200"
                          >
                            <Check
                              className={`w-3.5 h-3.5 shrink-0 ${
                                product.active ? 'text-[#F97316]' : 'text-slate-500'
                              }`}
                            />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="px-5 pb-5 pt-3 border-t border-white/10 space-y-3">
                  {product.active ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (isAuthShield) {
                            onNavigateRoute('/page-kaylixsoft-authshield-5262');
                          } else {
                            setActiveInquiryModal(
                              'KaylixSoft POS v3.4.2 Enterprise inquiries are handled directly via WhatsApp +2348060395329 or our Lagos/Abuja engineering desk.'
                            );
                          }
                        }}
                        className="w-full flex items-center justify-between text-xs font-bold text-white hover:text-orange-300 transition-colors"
                      >
                        <span>{product.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4 text-[#F97316]" />
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isAuthShield) {
                              setShowAuthShieldPlans(true);
                            } else {
                              setActiveInquiryModal(
                                'KaylixSoft POS v3.4.2 Enterprise starts from ₦8,000/mo across 5 commercial plans. Message +2348060395329 for POS licensing.'
                              );
                            }
                          }}
                          className="px-3 py-2 rounded-lg bg-[#1D4ED8] hover:bg-blue-600 text-white text-xs font-semibold transition-colors"
                        >
                          1. Plans
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isAuthShield) {
                              openRegistrationForPlan('PROF');
                            } else {
                              setActiveInquiryModal(
                                'Register & Order KaylixSoft POS v3.4.2 Enterprise via WhatsApp +2348060395329.'
                              );
                            }
                          }}
                          className="px-3 py-2 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
                        >
                          2. Register &amp; Order
                        </button>
                        {isAuthShield && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')
                            }
                            className="px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors inline-flex items-center gap-1"
                          >
                            <KeyRound className="w-3 h-3 text-orange-300" />
                            Generator
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-xs font-semibold text-slate-500">{product.ctaLabel}</div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled
                          className="px-3 py-2 rounded-lg bg-slate-800/70 text-slate-500 text-xs font-medium cursor-not-allowed"
                        >
                          1. Plans
                        </button>
                        <button
                          type="button"
                          disabled
                          className="px-3 py-2 rounded-lg bg-slate-800/70 text-slate-500 text-xs font-medium cursor-not-allowed"
                        >
                          2. Register &amp; Order
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </section>

        {activeInquiryModal && (
          <div className="rounded-xl border border-orange-400/40 bg-[#0F1D44] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs sm:text-sm text-slate-100">{activeInquiryModal}</div>
            <div className="flex items-center gap-2">
              <a
                href="https://wa.me/2348060395329"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                Chat on WhatsApp
              </a>
              <button
                type="button"
                onClick={() => setActiveInquiryModal(null)}
                className="px-3 py-2 rounded-lg border border-white/20 text-xs text-slate-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </main>

      {/* MODAL 1: KAYLIXSOFT AUTHSHIELD 5 COMMERCIAL PLANS (LIVE PRICING) */}
      {showAuthShieldPlans && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="KaylixSoft AuthShield 5 Commercial Plans"
        >
          <div className="w-full max-w-4xl bg-[#0B1535] border border-[#F97316]/60 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-6 py-4 bg-[#0B2A6F] border-b border-white/10 flex items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-orange-300">
                  KaylixSoft AuthShield Gymnastic Pro 3.3.1 · Slot #5
                </div>
                <h2 className="font-display text-lg font-bold text-white">
                  5 Available Commercial Plans &amp; Capacities
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAuthShieldPlans(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10"
                aria-label="Close plans modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 max-h-[75vh] overflow-y-auto">
              {plans.map((p, idx) => (
                <div
                  key={p.code}
                  className="rounded-xl border border-white/10 bg-[#0F1D44] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#F97316]">
                        {idx + 1}. {p.code}
                      </span>
                      <span className="font-display font-bold text-sm text-white">{p.name}</span>
                      <span className="font-mono text-xs text-blue-300">({p.pricingSummary})</span>
                    </div>
                    <p className="text-xs text-slate-300">{p.capacitySummary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openRegistrationForPlan(p.code)}
                    className="px-4 py-2 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    Register &amp; Order
                  </button>
                </div>
              ))}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setShowAuthShieldPlans(false);
                    onNavigateRoute('/page-kaylixsoft-authshield-5262');
                  }}
                  className="text-xs font-semibold text-orange-300 hover:underline inline-flex items-center gap-1"
                >
                  View Full AuthShield Product Page
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowAuthShieldPlans(false)}
                  className="px-4 py-2 rounded-lg border border-white/20 text-xs text-slate-200 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: KAYLIXSOFT AUTHSHIELD REGISTRATION & DEPLOYMENT ORDER */}
      {showAuthShieldRegister && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Register and Order KaylixSoft AuthShield"
        >
          <div className="w-full max-w-2xl bg-[#0B1535] border border-[#F97316]/60 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-6 py-4 bg-[#0B2A6F] border-b border-white/10 flex items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-orange-300">
                  KaylixSoft AuthShield Gymnastic Pro 3.3.1 · Turnkey Deployment
                </div>
                <h2 className="font-display text-lg font-bold text-white">
                  Register &amp; Order KaylixSoft AuthShield
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAuthShieldRegister(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10"
                aria-label="Close registration modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 max-h-[80vh] overflow-y-auto space-y-4">
              {orderError && (
                <div className="p-3 rounded-lg border border-red-400/40 bg-red-950/50 text-red-200 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{orderError}</span>
                </div>
              )}

              {orderReceipt ? (
                <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/40 p-5 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5" />
                    AuthShield Registration &amp; Order Confirmed ({orderReceipt.orderCode})
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">{orderReceipt.message}</p>
                  <div className="font-mono text-xs text-emerald-200">
                    Plan: {orderReceipt.planName} · Quoted: ₦
                    {orderReceipt.quotedPriceNgn.toLocaleString('en-NG')}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <a
                      href={`https://wa.me/2348060395329?text=${encodeURIComponent(
                        `Hello Kaylix Technologies, I just registered KaylixSoft AuthShield Order ${orderReceipt.orderCode} (${orderReceipt.planName}).`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Send Order Code on WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowAuthShieldRegister(false)}
                      className="px-4 py-2 rounded-lg border border-white/20 text-xs text-slate-200 hover:bg-white/10"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitAuthShieldRegistration} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        AuthShield Plan Tier *
                      </label>
                      <select
                        value={selectedPlanCode}
                        onChange={(e) => {
                          const code = e.target.value as 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR';
                          setSelectedPlanCode(code);
                          if (code === 'TRAL') setBillingCycle('trial');
                          else if (billingCycle === 'trial') setBillingCycle('yearly');
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white font-mono"
                      >
                        {plans.map((p) => (
                          <option key={p.code} value={p.code}>
                            {p.name} — {p.pricingSummary}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        Billing Tenure *
                      </label>
                      <select
                        value={selectedPlanCode === 'TRAL' ? 'trial' : billingCycle}
                        disabled={selectedPlanCode === 'TRAL'}
                        onChange={(e) =>
                          setBillingCycle(
                            e.target.value as 'monthly' | 'yearly' | 'lifetime' | 'trial'
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                      >
                        {selectedPlanCode === 'TRAL' ? (
                          <option value="trial">14-Day Free Evaluation (₦0)</option>
                        ) : (
                          <>
                            <option value="monthly">
                              Monthly — ₦{selectedPlanObj.monthlyPriceNgn.toLocaleString('en-NG')}
                            </option>
                            <option value="yearly">
                              Yearly — ₦{selectedPlanObj.yearlyPriceNgn.toLocaleString('en-NG')}
                            </option>
                            <option value="lifetime">
                              Lifetime — ₦{selectedPlanObj.lifetimePriceNgn.toLocaleString('en-NG')}
                            </option>
                          </>
                        )}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        Gym / Fitness Center Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={organizationName}
                        onChange={(e) => setOrganizationName(e.target.value)}
                        placeholder="e.g. Apex Athletic & Wellness Club"
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        Fitness Facility Type *
                      </label>
                      <select
                        value={facilityType}
                        onChange={(e) => setFacilityType(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                      >
                        {FACILITY_TYPES.map((ft) => (
                          <option key={ft} value={ft}>
                            {ft}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        Director / Contact Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        Phone / WhatsApp Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+234 806 039 5329"
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        Official Email Address *
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="director@yourclub.com"
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        City / Branch Location
                      </label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g. Victoria Island, Lagos"
                        className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">
                      Turnstile / Hardware Requirements (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Number of gates, fingerprint/RFID terminals, or multi-branch HQ sync requirements..."
                      className="w-full px-3 py-2 rounded-lg border border-white/15 bg-[#09122B] text-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setShowAuthShieldRegister(false)}
                      className="px-4 py-2.5 rounded-lg border border-white/20 text-slate-300 hover:bg-white/10"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingOrder}
                      className="px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white font-bold disabled:opacity-60"
                    >
                      {submittingOrder ? 'Submitting Registration...' : 'Submit AuthShield Registration'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <footer className="border-t border-white/10 bg-[#050B1C] px-6 lg:px-10 py-8">
        <div className="max-w-[1320px] mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div>
            Unified Corporate Design Architecture · Powered By{' '}
            <span className="text-[#F97316] font-semibold">Kaylix Technologies</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262')}
              className="hover:text-white"
            >
              AuthShield Product Page
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/staff')}
              className="hover:text-white"
            >
              Staff Generator
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262/admin')}
              className="hover:text-white"
            >
              Admin Portal
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('/')}
              className="inline-flex items-center gap-1 text-orange-400 hover:text-orange-300 font-semibold"
            >
              <Building2 className="w-3.5 h-3.5" />
              Operations Console
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
