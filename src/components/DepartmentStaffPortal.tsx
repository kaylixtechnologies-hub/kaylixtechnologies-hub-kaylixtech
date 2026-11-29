import React, { useEffect, useState } from 'react';
import {
  Coffee,
  HeartPulse,
  LogOut,
  Sun,
  Moon,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import type { DisplayCurrency } from '../lib/currency';
import type { RetailDepartment, UserProfile } from '../types';
import { RecreationalPanel } from './RecreationalPanel';
import { AccessoriesHealthPanel } from './AccessoriesHealthPanel';
import { AuthShieldWordmark, PoweredByKaylixFooter } from './BrandIdentity';

interface DepartmentStaffPortalProps {
  user: UserProfile;
  currency: DisplayCurrency;
  onCurrencyChange: (c: DisplayCurrency) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  initialDepartment?: RetailDepartment;
  onDepartmentRouteChange?: (dept: RetailDepartment) => void;
  onExitToAdmin?: () => void;
}

export const DepartmentStaffPortal: React.FC<DepartmentStaffPortalProps> = ({
  user,
  currency,
  onCurrencyChange,
  darkMode,
  onToggleTheme,
  onLogout,
  initialDepartment,
  onDepartmentRouteChange,
  onExitToAdmin,
}) => {
  const isBarOnly = user.roleCode === 'recreational_bar_staff';
  const isHealthOnly = user.roleCode === 'accessories_health_staff';
  const canSwitchDepartments = !isBarOnly && !isHealthOnly;

  const resolvedDefault: RetailDepartment = isBarOnly
    ? 'recreational'
    : isHealthOnly
      ? 'accessories_health'
      : initialDepartment ?? 'recreational';

  const [activeDepartment, setActiveDepartment] = useState<RetailDepartment>(resolvedDefault);

  useEffect(() => {
    if (isBarOnly) {
      setActiveDepartment('recreational');
    } else if (isHealthOnly) {
      setActiveDepartment('accessories_health');
    } else if (initialDepartment) {
      setActiveDepartment(initialDepartment);
    }
  }, [isBarOnly, isHealthOnly, initialDepartment]);

  function handleSelectDepartment(dept: RetailDepartment) {
    if (!canSwitchDepartments) return;
    setActiveDepartment(dept);
    onDepartmentRouteChange?.(dept);
  }

  const routeLabel =
    activeDepartment === 'recreational' ? '/staff/recreational-bar' : '/staff/accessories-health';
  const portalName =
    activeDepartment === 'recreational'
      ? 'Recreational Bar Staff Portal'
      : 'Accessories & Health Staff Portal';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 h-16 bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-5 lg:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <AuthShieldWordmark variant="topbar" />
          <div className="hidden md:flex items-center gap-2 pl-4 border-l border-slate-200 dark:border-slate-800 min-w-0">
            {activeDepartment === 'recreational' ? (
              <Coffee className="w-4 h-4 text-[#F97316] shrink-0" aria-hidden="true" />
            ) : (
              <HeartPulse className="w-4 h-4 text-[#F97316] shrink-0" aria-hidden="true" />
            )}
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {portalName}
            </span>
            <span className="font-mono text-[11px] text-slate-400 hidden xl:inline">
              {routeLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {canSwitchDepartments && (
            <div
              role="tablist"
              aria-label="Department staff portals"
              className="hidden sm:inline-flex items-center gap-1 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeDepartment === 'recreational'}
                onClick={() => handleSelectDepartment('recreational')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  activeDepartment === 'recreational'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Coffee className="w-3.5 h-3.5" aria-hidden="true" />
                Recreational Bar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeDepartment === 'accessories_health'}
                onClick={() => handleSelectDepartment('accessories_health')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  activeDepartment === 'accessories_health'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
                Accessories &amp; Health
              </button>
            </div>
          )}

          {onExitToAdmin && canSwitchDepartments && (
            <button
              type="button"
              onClick={onExitToAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Admin Console
            </button>
          )}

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
            aria-label="Toggle color theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </header>

      {/* Mobile Department Switcher for Managers/Directors */}
      {canSwitchDepartments && (
        <div className="sm:hidden px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => handleSelectDepartment('recreational')}
              className={`py-1.5 rounded-md font-medium ${
                activeDepartment === 'recreational'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Recreational Bar
            </button>
            <button
              type="button"
              onClick={() => handleSelectDepartment('accessories_health')}
              className={`py-1.5 rounded-md font-medium ${
                activeDepartment === 'accessories_health'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Accessories &amp; Health
            </button>
          </div>
        </div>
      )}

      {/* Main Isolated Department Workspace */}
      <main className="flex-1 p-5 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
        {/* Staff Shift Identity Bar */}
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              On Duty: {user.fullName}
            </span>
            <span className="text-slate-500 dark:text-slate-400">{user.roleName}</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {user.email}
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Isolated Portal: <span className="text-slate-900 dark:text-slate-200">{routeLabel}</span>
          </div>
        </div>

        {activeDepartment === 'recreational' ? (
          <RecreationalPanel currency={currency} />
        ) : (
          <AccessoriesHealthPanel currency={currency} />
        )}

        <PoweredByKaylixFooter variant="subtle" />
      </main>
    </div>
  );
};
