import React from 'react';
import {
  Users,
  CalendarClock,
  Boxes,
  Fingerprint,
  TrendingUp,
  CreditCard,
  Shield,
  CheckCircle2,
} from 'lucide-react';

export const POSTER_ASSET_URL =
  '/assets/aistudio/KaylixSoft_AuthShield_Gymnastics_Pro_Poster_bf9b7278.png';

export const KAYLIX_TECHNOLOGIES_URL = 'http://kaylixtechnologies.onrender.com';

interface AuthShieldMarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Custom vector emblem extracted from the KaylixSoft AuthShield Gymnastic Pro 3.3.1 brand poster:
 * Deep royal navy shield, athletic orange outer bevel & dynamic arc, and white fitness dumbbell core.
 */
export const AuthShieldMark: React.FC<AuthShieldMarkProps> = ({ size = 'md', className = '' }) => {
  const dims = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-12 h-12' : 'w-9 h-9';
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${dims} shrink-0 ${className}`}
    >
      {/* Outer Athletic Orange Shield Frame */}
      <path
        d="M32 3L8 12.5V30.5C8 46.2 18.2 57.6 32 62C45.8 57.6 56 46.2 56 30.5V12.5L32 3Z"
        fill="#F97316"
      />
      {/* Deep Royal Navy Inner Shield */}
      <path
        d="M32 6.8L11.6 15V30.4C11.6 44 20.3 53.8 32 57.8C43.7 53.8 52.4 44 52.4 30.4V15L32 6.8Z"
        fill="#0A2259"
      />
      {/* Subtle Top Shield Facet Highlight */}
      <path
        d="M32 6.8L11.6 15V26.5C20.5 21.8 43.5 21.8 52.4 26.5V15L32 6.8Z"
        fill="#153A8A"
        fillOpacity="0.65"
      />
      {/* Athletic Dumbbell Core Icon */}
      <g fill="#FFFFFF">
        <rect x="23" y="27.5" width="18" height="4.5" rx="2.25" />
        <rect x="17.5" y="22.5" width="4.5" height="14.5" rx="2" />
        <rect x="13.8" y="25" width="3" height="9.5" rx="1.5" fill="#CBD5E1" />
        <rect x="42" y="22.5" width="4.5" height="14.5" rx="2" />
        <rect x="47.2" y="25" width="3" height="9.5" rx="1.5" fill="#CBD5E1" />
      </g>
      {/* Dynamic Sweeping Orange Arc from Poster Emblem */}
      <path
        d="M7.5 36.5C12.5 47.5 34 51.5 56.5 37.5C45 48.5 18 53.5 6.5 41.2C5.4 39.8 6 37.6 7.5 36.5Z"
        fill="#FB923C"
      />
    </svg>
  );
};

interface AuthShieldWordmarkProps {
  variant?: 'topbar' | 'sidebar' | 'hero';
  onDark?: boolean;
}

export const AuthShieldWordmark: React.FC<AuthShieldWordmarkProps> = ({
  variant = 'topbar',
  onDark = false,
}) => {
  if (variant === 'topbar') {
    return (
      <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
        <AuthShieldMark size="sm" />
        <span className="font-display font-extrabold text-base tracking-tight">
          <span className="text-[#F97316]">KaylixSoft</span>{' '}
          <span className={onDark ? 'text-[#60A5FA]' : 'text-[#1D4ED8] dark:text-[#60A5FA]'}>
            Auth
          </span>
          <span
            className={
              onDark
                ? 'text-black [-webkit-text-stroke:0.55px_rgba(255,255,255,0.9)]'
                : 'text-black dark:text-slate-100'
            }
          >
            Shield
          </span>
          <sup className="text-[9px] font-semibold text-slate-400 ml-0.5">TM</sup>
        </span>
      </div>
    );
  }

  if (variant === 'sidebar') {
    return (
      <div className="flex items-center gap-2.5 min-w-0">
        <AuthShieldMark size="md" />
        <div className="min-w-0 leading-tight">
          <div className="text-[10px] font-extrabold tracking-wide text-[#F97316] truncate">
            KaylixSoft
          </div>
          <div className="font-display font-extrabold text-[15px] tracking-tight truncate">
            <span className="text-[#1D4ED8] dark:text-[#60A5FA]">Auth</span>
            <span className="text-black dark:text-slate-100">Shield</span>
            <sup className="text-[8px] font-semibold text-slate-400 ml-0.5">TM</sup>
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] font-semibold whitespace-nowrap">
            <span className="text-slate-600 dark:text-slate-300 italic">Gymnastic Pro</span>
            <span className="font-mono tabular-nums text-[#EA580C] dark:text-[#FB923C] font-bold">
              3.3.1
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Hero stacked brand lockup with Orange, Blue & Black KaylixSoft AuthShield identity
  return (
    <div className="flex items-center gap-4">
      <AuthShieldMark size="lg" />
      <div className="space-y-1">
        {/* KaylixSoft with signature orange swoop over the K */}
        <div className="relative inline-flex items-center">
          <svg
            viewBox="0 0 60 12"
            className="w-11 h-2.5 -mt-3 -mr-7 relative z-10 pointer-events-none"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M2 10C10 2.5 32 1 56 4.5"
              stroke="#F97316"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-display text-sm sm:text-base font-extrabold tracking-tight text-[#F97316]">
            KaylixSoft
          </span>
        </div>

        {/* AuthShield™ */}
        <div className="font-display text-2xl sm:text-3xl font-extrabold leading-none tracking-tight inline-flex items-baseline gap-0.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
          <span className="text-[#3B82F6]">Auth</span>
          <span className="text-black [-webkit-text-stroke:0.7px_rgba(255,255,255,0.92)]">
            Shield
          </span>
          <sup className="text-[11px] font-semibold text-slate-300 ml-0.5">TM</sup>
        </div>

        {/* Gymnastic Pro 3.3.1 split bar */}
        <div className="inline-flex items-center overflow-hidden rounded-md border border-white/15 text-xs sm:text-sm font-bold">
          <span className="px-2.5 py-0.5 bg-[#0A2259] text-white italic tracking-tight">
            Gymnastic Pro
          </span>
          <span className="px-2 py-0.5 bg-[#F97316] text-white font-mono tabular-nums">
            3.3.1
          </span>
        </div>

        {/* Manage • Monitor • Grow */}
        <div className="flex items-center gap-2 pt-0.5 text-[11px] font-semibold italic text-slate-200">
          <span className="w-5 h-px bg-[#F97316]/80" aria-hidden="true" />
          <span>Manage</span>
          <span className="text-[#F97316]" aria-hidden="true">
            ·
          </span>
          <span>Monitor</span>
          <span className="text-[#F97316]" aria-hidden="true">
            ·
          </span>
          <span>Grow</span>
          <span className="w-5 h-px bg-[#F97316]/80" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
};

interface CapabilityTile {
  id: string;
  section: string;
  title: string;
  renderIcon: () => React.ReactNode;
}

const CAPABILITY_TILES: CapabilityTile[] = [
  {
    id: 'members',
    section: 'members',
    title: 'Member Management',
    renderIcon: () => <Users className="w-5 h-5 text-[#F97316]" aria-hidden="true" />,
  },
  {
    id: 'scheduling',
    section: 'scheduling',
    title: 'Class Scheduling',
    renderIcon: () => <CalendarClock className="w-5 h-5 text-[#F97316]" aria-hidden="true" />,
  },
  {
    id: 'inventory',
    section: 'inventory',
    title: 'Inventory Control',
    renderIcon: () => <Boxes className="w-5 h-5 text-[#F97316]" aria-hidden="true" />,
  },
  {
    id: 'biometric',
    section: 'terminal',
    title: 'Biometric Access',
    renderIcon: () => (
      <span className="relative inline-flex items-center justify-center">
        <Shield className="w-5 h-5 text-white" aria-hidden="true" />
        <Fingerprint
          className="w-3 h-3 text-[#F97316] absolute"
          aria-hidden="true"
        />
      </span>
    ),
  },
  {
    id: 'reports',
    section: 'dashboard',
    title: 'Reports & Analytics',
    renderIcon: () => <TrendingUp className="w-5 h-5 text-[#F97316]" aria-hidden="true" />,
  },
  {
    id: 'payments',
    section: 'accounts',
    title: 'Subscriptions & Payments',
    renderIcon: () => (
      <span className="relative inline-flex items-center justify-center">
        <CreditCard className="w-5 h-5 text-white" aria-hidden="true" />
        <CheckCircle2
          className="w-3 h-3 text-[#F97316] fill-[#0A2259] absolute -bottom-0.5 -right-1"
          aria-hidden="true"
        />
      </span>
    ),
  },
];

interface AuthShieldCapabilityBannerProps {
  onSelectModule?: (section: string) => void;
  allowedSections?: Set<string>;
  compact?: boolean;
}

/**
 * 6-tile deep navy & athletic orange capability icon banner extracted from the KaylixSoft poster.
 */
export const AuthShieldCapabilityBanner: React.FC<AuthShieldCapabilityBannerProps> = ({
  onSelectModule,
  allowedSections,
  compact = false,
}) => {
  return (
    <div
      className={`grid grid-cols-2 sm:grid-cols-3 ${
        compact ? 'lg:grid-cols-3 gap-2' : 'lg:grid-cols-6 gap-3'
      }`}
    >
      {CAPABILITY_TILES.map((tile) => {
        const isClickable =
          Boolean(onSelectModule) && (!allowedSections || allowedSections.has(tile.section));

        const baseClasses = `rounded-xl bg-gradient-to-b from-[#0E2F76] to-[#071942] border border-[#1E4499]/80 text-white flex flex-col items-center justify-center text-center ${
          compact ? 'px-2.5 py-2.5 gap-1.5' : 'px-3 py-4 gap-2'
        } ${
          isClickable
            ? 'hover:border-[#F97316] hover:from-[#12398A] hover:to-[#0A2259] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316]'
            : ''
        }`;

        if (isClickable && onSelectModule) {
          return (
            <button
              key={tile.id}
              type="button"
              onClick={() => onSelectModule(tile.section)}
              className={baseClasses}
            >
              <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center">
                {tile.renderIcon()}
              </div>
              <span className="text-[11px] font-semibold leading-tight text-white">
                {tile.title}
              </span>
            </button>
          );
        }

        return (
          <div key={tile.id} className={baseClasses}>
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
              {tile.renderIcon()}
            </div>
            <span className="text-[11px] font-semibold leading-tight text-slate-100">
              {tile.title}
            </span>
          </div>
        );
      })}
    </div>
  );
};

interface FacilityCoverageCalloutProps {
  onDark?: boolean;
}

/**
 * Facility coverage bar extracted from the KaylixSoft poster with location-pin dumbbell emblem.
 */
export const FacilityCoverageCallout: React.FC<FacilityCoverageCalloutProps> = ({
  onDark = false,
}) => {
  return (
    <div
      className={`rounded-xl border px-4 py-3 flex items-start sm:items-center gap-3.5 ${
        onDark
          ? 'bg-[#081A45]/85 border-[#F97316]/50 text-slate-100'
          : 'bg-white dark:bg-[#0F1623] border-[#F97316]/50 dark:border-[#F97316]/40 text-slate-800 dark:text-slate-100'
      }`}
    >
      <div className="shrink-0 mt-0.5 sm:mt-0">
        <svg
          viewBox="0 0 36 44"
          className="w-7 h-9"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M18 2C9.2 2 2 9.2 2 18C2 29.2 18 42 18 42C18 42 34 29.2 34 18C34 9.2 26.8 2 18 2Z"
            fill="#0A2259"
            stroke="#F97316"
            strokeWidth="2"
          />
          <rect x="12" y="16.2" width="12" height="3.2" rx="1.6" fill="#FFFFFF" />
          <rect x="8.8" y="13" width="3" height="9.6" rx="1.2" fill="#FFFFFF" />
          <rect x="24.2" y="13" width="3" height="9.6" rx="1.2" fill="#FFFFFF" />
        </svg>
      </div>
      <div className="w-px self-stretch bg-[#F97316]/60 hidden sm:block" aria-hidden="true" />
      <p className="text-xs leading-relaxed">
        <span
          className={`font-semibold ${
            onDark ? 'text-white' : 'text-[#0A2259] dark:text-white'
          }`}
        >
          Built for standard and professional fitness facilities
        </span>{' '}
        — including Gyms, Health and Fitness Clubs, Yoga Studios, Fitness Studios, Pilates Studios,
        Dance Studios, Group Class Studios, and Personal Training Studios.
      </p>
    </div>
  );
};

interface PoweredByKaylixFooterProps {
  variant?: 'navy' | 'subtle';
}

/**
 * Quiet attribution footer matching the poster's "Powered by Kaylix Technologies" banner.
 */
export const PoweredByKaylixFooter: React.FC<PoweredByKaylixFooterProps> = ({
  variant = 'navy',
}) => {
  if (variant === 'subtle') {
    return (
      <footer className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>
          <span className="font-semibold text-[#F97316]">KaylixSoft</span>{' '}
          <span className="font-semibold text-[#1D4ED8] dark:text-[#60A5FA]">Auth</span>
          <span className="font-semibold text-black dark:text-slate-100">Shield</span> Gymnastic Pro
          3.3.1 · Manage · Monitor · Grow
        </span>
        <span className="font-medium">
          Powered By{' '}
          <a
            href={KAYLIX_TECHNOLOGIES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] rounded-xs"
          >
            <span className="font-bold text-[#F97316]">Kaylix</span>
            <span className="font-semibold text-[#1D4ED8] dark:text-slate-200">Technologies</span>
          </a>
        </span>
      </footer>
    );
  }

  return (
    <footer className="bg-[#081B4B] border-t-2 border-[#F97316] px-6 py-3 text-center">
      <div className="max-w-[1440px] mx-auto flex items-center justify-center gap-4 text-xs font-medium text-slate-200">
        <span className="hidden sm:block h-px w-16 bg-white/25" aria-hidden="true" />
        <span>
          Powered By{' '}
          <a
            href={KAYLIX_TECHNOLOGIES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] rounded-xs"
          >
            <span className="font-bold text-[#F97316]">Kaylix</span>
            <span className="font-semibold text-white">Technologies</span>
          </a>
        </span>
        <span className="hidden sm:block h-px w-16 bg-white/25" aria-hidden="true" />
      </div>
    </footer>
  );
};
