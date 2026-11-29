import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ScanLine,
  Users,
  Lock,
  Wrench,
  Globe,
  ShieldAlert,
  Shield,
  BookOpen,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
  ShieldCheck,
  Settings,
  CalendarDays,
  Package,
  Briefcase,
  Banknote,
  Coffee,
  HeartPulse,
  Store,
  KeyRound,
} from 'lucide-react';
import { apiRequest, getAuthToken, setAuthToken, setUnauthorizedHandler } from './lib/api';
import type { DisplayCurrency } from './lib/currency';
import type { RetailDepartment, RoleCode, UserProfile, WidgetConfig } from './types';
import { LoginScreen } from './components/LoginScreen';
import { EntranceTerminal } from './components/EntranceTerminal';
import { DashboardWidgets, type DashboardOverviewData } from './components/DashboardWidgets';
import { MembersPanel } from './components/MembersPanel';
import { EncryptedLogsPanel } from './components/EncryptedLogsPanel';
import { MaintenancePanel } from './components/MaintenancePanel';
import { MultiSiteSyncPanel } from './components/MultiSiteSyncPanel';
import { AlertsNotificationsPanel } from './components/AlertsNotificationsPanel';
import { RbacPanel } from './components/RbacPanel';
import { MemberPortal } from './components/MemberPortal';
import { DepartmentStaffPortal } from './components/DepartmentStaffPortal';
import { ArchitectureDocsPanel } from './components/ArchitectureDocsPanel';
import { StaffConfigPanel } from './components/StaffConfigPanel';
import { FacilitySchedulingPanel } from './components/FacilitySchedulingPanel';
import { InventoryPanel } from './components/InventoryPanel';
import { StaffAdminPortalPanel } from './components/StaffAdminPortalPanel';
import { AccountsPortalPanel } from './components/AccountsPortalPanel';
import { RecreationalPanel } from './components/RecreationalPanel';
import { AccessoriesHealthPanel } from './components/AccessoriesHealthPanel';
import { LicenseGeneratorWebapp } from './components/LicenseGeneratorWebapp';
import { AuthShieldWordmark, PoweredByKaylixFooter } from './components/BrandIdentity';
import { SupportChatbotWidget } from './components/SupportChatbotWidget';
import { AuthShieldProductPage } from './components/AuthShieldProductPage';
import { KaylixSoftSuiteOverviewPage } from './components/KaylixSoftSuiteOverviewPage';
import {
  HardwareFraudLockScreen,
  type HardwareIdentityInfo,
  type LocalPcFraudLockInfo,
} from './components/HardwareFraudLockScreen';

type NavSection =
  | 'portal'
  | 'accounts'
  | 'dashboard'
  | 'terminal'
  | 'members'
  | 'scheduling'
  | 'inventory'
  | 'recreational'
  | 'accessories_health'
  | 'logs'
  | 'maintenance'
  | 'multisite'
  | 'license_generator'
  | 'alerts'
  | 'staff_config'
  | 'rbac'
  | 'architecture';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ReactNode;
  allowedRoles?: RoleCode[];
  requiredPermission?: string;
}> = [
  {
    id: 'portal',
    label: 'Staff & Admin Portal',
    icon: <Briefcase className="w-4 h-4" />,
  },
  {
    id: 'accounts',
    label: 'Accounts Portal',
    icon: <Banknote className="w-4 h-4" />,
    allowedRoles: ['director_admin', 'location_manager', 'accountant'],
  },
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'terminal', label: 'Entrance Terminal', icon: <ScanLine className="w-4 h-4" /> },
  {
    id: 'members',
    label: 'Members & Plans',
    icon: <Users className="w-4 h-4" />,
    requiredPermission: 'members.read',
  },
  {
    id: 'scheduling',
    label: 'Facility Scheduling',
    icon: <CalendarDays className="w-4 h-4" />,
  },
  {
    id: 'inventory',
    label: 'Inventory',
    icon: <Package className="w-4 h-4" />,
  },
  {
    id: 'recreational',
    label: 'Recreational & Bar',
    icon: <Coffee className="w-4 h-4" />,
  },
  {
    id: 'accessories_health',
    label: 'Accessories & Health',
    icon: <HeartPulse className="w-4 h-4" />,
  },
  {
    id: 'logs',
    label: 'Encrypted Logs',
    icon: <Lock className="w-4 h-4" />,
    requiredPermission: 'logs.read_metadata',
  },
  {
    id: 'maintenance',
    label: 'Equipment Logs',
    icon: <Wrench className="w-4 h-4" />,
    requiredPermission: 'maintenance.read',
  },
  {
    id: 'multisite',
    label: 'Multi-Site & Sync',
    icon: <Globe className="w-4 h-4" />,
    requiredPermission: 'reports.multi_location',
  },
  {
    id: 'license_generator',
    label: 'License Generator',
    icon: <KeyRound className="w-4 h-4" />,
    allowedRoles: ['director_admin', 'location_manager'],
  },
  {
    id: 'alerts',
    label: 'Alerts & Emails',
    icon: <ShieldAlert className="w-4 h-4" />,
    requiredPermission: 'alerts.read',
  },
  {
    id: 'staff_config',
    label: 'Staff & Settings',
    icon: <Settings className="w-4 h-4" />,
    allowedRoles: ['director_admin', 'location_manager'],
  },
  {
    id: 'rbac',
    label: 'RBAC Governance',
    icon: <Shield className="w-4 h-4" />,
    allowedRoles: ['director_admin'],
    requiredPermission: 'rbac.manage',
  },
  {
    id: 'architecture',
    label: 'API & Schema',
    icon: <BookOpen className="w-4 h-4" />,
    allowedRoles: ['director_admin'],
  },
];

function parseStaffRoute(pathname: string): {
  isStaffPath: boolean;
  department: RetailDepartment;
} {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (clean === '/staff/accessories-health' || clean.startsWith('/staff/accessories')) {
    return { isStaffPath: true, department: 'accessories_health' };
  }
  if (clean === '/staff' || clean.startsWith('/staff/')) {
    return { isStaffPath: true, department: 'recreational' };
  }
  return { isStaffPath: false, department: 'recreational' };
}

function parseLicensePortalRoute(pathname: string): {
  isPortal: boolean;
  mode: 'admin' | 'staff';
} {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (
    clean === '/page-kaylixsoft-authshield-5262/staff' ||
    clean === '/authshield/staff' ||
    clean === '/license-generator/staff'
  ) {
    return { isPortal: true, mode: 'staff' };
  }
  if (
    clean === '/page-kaylixsoft-authshield-5262/admin' ||
    clean === '/authshield/admin' ||
    clean === '/license-generator' ||
    clean === '/license-generator/admin' ||
    clean === '/licenses'
  ) {
    return { isPortal: true, mode: 'admin' };
  }
  return { isPortal: false, mode: 'admin' };
}

function isProductWebpageRoute(pathname: string): boolean {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return clean === '/page-kaylixsoft-authshield-5262' || clean === '/authshield';
}

function isSuiteOverviewRoute(pathname: string): boolean {
  const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return clean === '/software-erp' || clean === '/suite' || clean === '/kaylixsoft-suite';
}

function isIsolatedDepartmentRole(roleCode: RoleCode): boolean {
  return roleCode === 'recreational_bar_staff' || roleCode === 'accessories_health_staff';
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [kioskStandalone, setKioskStandalone] = useState(false);
  const [section, setSection] = useState<NavSection>('portal');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [routePath, setRoutePath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [fraudLock, setFraudLock] = useState<LocalPcFraudLockInfo | null>(null);
  const [hardwareIdentity, setHardwareIdentity] = useState<HardwareIdentityInfo | null>(null);

  const [overview, setOverview] = useState<DashboardOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [layout, setLayout] = useState<WidgetConfig[]>([]);
  const [liveBanner, setLiveBanner] = useState<{
    type: 'threat' | 'entry';
    message: string;
  } | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const navigateRoute = useCallback((nextPath: string) => {
    setRoutePath(nextPath);
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoutePath(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setUser(null);
      setOverview(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const checkFraudStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/license/fraud-status');
      if (!res.ok) return;
      const json = (await res.json()) as {
        hardwareIdentity?: HardwareIdentityInfo;
        fraudLock?: LocalPcFraudLockInfo | null;
      };
      if (json.hardwareIdentity) setHardwareIdentity(json.hardwareIdentity);
      setFraudLock(json.fraudLock?.locked ? json.fraudLock : null);
    } catch {
      // Non-fatal if offline during initial boot
    }
  }, []);

  useEffect(() => {
    checkFraudStatus();
  }, [checkFraudStatus]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  const fetchOverview = useCallback(async () => {
    if (!user || user.roleCode === 'standard_member' || isIsolatedDepartmentRole(user.roleCode)) {
      return;
    }
    setOverviewLoading(true);
    try {
      const res = await apiRequest<DashboardOverviewData>('/api/dashboard/overview');
      setOverview(res);
    } catch {
      // Handled gracefully per view
    } finally {
      setOverviewLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user && user.roleCode !== 'standard_member' && !isIsolatedDepartmentRole(user.roleCode)) {
      setLayout(user.dashboardLayout);
      fetchOverview();
    }
  }, [user, fetchOverview]);

  // Real-Time Server-Sent Events subscription for live threat alerts & gate check-ins
  useEffect(() => {
    if (!user || user.roleCode === 'standard_member' || isIsolatedDepartmentRole(user.roleCode)) {
      return;
    }
    const token = getAuthToken();
    if (!token) return;

    const es = new EventSource(`/api/events/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('threat_alert', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as { title?: string };
        setLiveBanner({
          type: 'threat',
          message: `Real-time security alert: ${parsed.title ?? 'Access violation detected'}`,
        });
        fetchOverview();
      } catch {
        // ignore parse errors
      }
    });
    es.addEventListener('access_event', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          memberName?: string;
          decision?: string;
          authMethod?: string;
        };
        setLiveBanner({
          type: parsed.decision === 'DENIED' ? 'threat' : 'entry',
          message: `${parsed.memberName ?? 'Member'} · ${parsed.decision} via ${(
            parsed.authMethod ?? ''
          ).replace('_', ' ')}`,
        });
        fetchOverview();
      } catch {
        // ignore parse errors
      }
    });
    es.addEventListener('payment_alert', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          receiptNumber?: string;
          memberName?: string;
          reference?: string;
        };
        setLiveBanner({
          type: 'entry',
          message: `New Payment Alert: ${parsed.memberName ?? 'Member'} · ${parsed.receiptNumber ?? ''} (${parsed.reference ?? ''}) — awaiting Accounts confirmation`,
        });
        fetchOverview();
      } catch {
        // ignore parse errors
      }
    });

    return () => {
      es.close();
    };
  }, [user, fetchOverview]);

  function handleAuthenticated(profile: UserProfile, token: string) {
    setAuthToken(token);
    setUser(profile);
    setLayout(profile.dashboardLayout);
    setKioskStandalone(false);
    const licensePortal = parseLicensePortalRoute(routePath);
    if (licensePortal.isPortal) {
      // Keep user on /page-kaylixsoft-authshield-5262/staff or /admin after sign-in
      return;
    }
    if (profile.roleCode === 'recreational_bar_staff') {
      navigateRoute('/staff/recreational-bar');
    } else if (profile.roleCode === 'accessories_health_staff') {
      navigateRoute('/staff/accessories-health');
    } else if (
      (profile.roleCode === 'director_admin' || profile.roleCode === 'location_manager') &&
      parseStaffRoute(routePath).isStaffPath
    ) {
      // Stay in /staff portal if manager/director signed in from /staff
    } else {
      if (parseStaffRoute(routePath).isStaffPath) {
        navigateRoute('/');
      }
      setSection(profile.roleCode === 'accountant' ? 'accounts' : 'portal');
    }
  }

  function handleLogout() {
    const wasDeptStaff = user ? isIsolatedDepartmentRole(user.roleCode) : false;
    setAuthToken(null);
    setUser(null);
    setOverview(null);
    setLiveBanner(null);
    setSection('portal');
    if (wasDeptStaff) {
      navigateRoute('/staff');
    }
  }

  async function handleSaveLayout(nextLayout: WidgetConfig[]) {
    setLayout(nextLayout);
    await apiRequest('/api/dashboard/layout', {
      method: 'PATCH',
      body: { layout: nextLayout },
    });
  }

  async function handleQuickExpirationScan() {
    try {
      const res = await apiRequest<{ emailsDispatched: number; markedOverdue: number }>(
        '/api/notifications/run-expiration-check',
        { method: 'POST' }
      );
      setLiveBanner({
        type: 'entry',
        message: `3-day expiration check complete: ${res.emailsDispatched} email(s) sent, ${res.markedOverdue} marked overdue.`,
      });
      fetchOverview();
    } catch (err) {
      setLiveBanner({
        type: 'threat',
        message: err instanceof Error ? err.message : 'Unable to run expiration check.',
      });
    }
  }

  // Public Corporate Product Webpage: /page-kaylixsoft-authshield-5262 & /authshield
  if (isProductWebpageRoute(routePath)) {
    return (
      <>
        <AuthShieldProductPage onNavigateRoute={navigateRoute} />
        <SupportChatbotWidget user={user} activeView="KaylixSoft AuthShield Product Webpage" />
      </>
    );
  }

  // Public Corporate Six-Product Suite Visual Overview: /software-erp & /suite
  if (isSuiteOverviewRoute(routePath)) {
    return (
      <>
        <KaylixSoftSuiteOverviewPage onNavigateRoute={navigateRoute} />
        <SupportChatbotWidget user={user} activeView="KaylixSoft Six-Product Suite Overview" />
      </>
    );
  }

  const licensePortal = parseLicensePortalRoute(routePath);

  // PC Hardware / Motherboard Anti-Fraud Lockout Screen (blocks unauthorized cloned PCs)
  if (fraudLock?.locked && !licensePortal.isPortal) {
    return (
      <HardwareFraudLockScreen
        fraudLock={fraudLock}
        hardwareIdentity={hardwareIdentity}
        onUnlocked={checkFraudStatus}
        onNavigateAdmin={() => navigateRoute('/page-kaylixsoft-authshield-5262/admin')}
      />
    );
  }

  // Standalone Kiosk Mode from Login Screen
  if (!user && kioskStandalone) {
    return (
      <EntranceTerminal
        standalone
        onBack={() => setKioskStandalone(false)}
      />
    );
  }

  const staffRoute = parseStaffRoute(routePath);

  // Standard Multi-Method Login Screen (also serves sign-in gate for /page-kaylixsoft-authshield-5262/staff & /admin)
  if (!user) {
    return (
      <>
        {licensePortal.isPortal && (
          <div className="bg-[#0B2358] text-white border-b border-[#F97316] px-6 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3">
            <span>
              <strong className="text-[#FDBA74]">
                {licensePortal.mode === 'staff'
                  ? 'KaylixSoft AuthShield — Staff License Generator (/page-kaylixsoft-authshield-5262/staff)'
                  : 'KaylixSoft AuthShield — Admin License Generator (/page-kaylixsoft-authshield-5262/admin)'}
              </strong>{' '}
              — Sign in with your assigned staff or Director Admin credentials to continue.
            </span>
            <button
              type="button"
              onClick={() => navigateRoute('/page-kaylixsoft-authshield-5262')}
              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-medium whitespace-nowrap"
            >
              Back to Product Page
            </button>
          </div>
        )}
        <LoginScreen
          onAuthenticated={handleAuthenticated}
          onOpenKiosk={() => setKioskStandalone(true)}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          initialPortalMode={staffRoute.isStaffPath ? 'dept_staff' : 'staff_admin'}
          initialDepartmentHint={staffRoute.department}
          onNavigateRoute={navigateRoute}
        />
        <SupportChatbotWidget user={null} activeView="Sign-In & Guest Booking" />
      </>
    );
  }

  // Standalone Commercial License Generator Portals:
  // /page-kaylixsoft-authshield-5262/staff, /page-kaylixsoft-authshield-5262/admin, /license-generator
  if (licensePortal.isPortal) {
    return (
      <LicenseGeneratorWebapp
        standalone
        portalMode={licensePortal.mode}
        user={user}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onExitStandalone={() => {
          navigateRoute('/');
          setSection('multisite');
        }}
        onLogout={handleLogout}
        onNavigateRoute={navigateRoute}
      />
    );
  }

  // Dedicated /staff Portal for Recreational Bar Staff, Accessories & Health Staff,
  // or Management browsing /staff directly
  if (
    isIsolatedDepartmentRole(user.roleCode) ||
    (staffRoute.isStaffPath &&
      (user.roleCode === 'director_admin' || user.roleCode === 'location_manager'))
  ) {
    const lockedDept: RetailDepartment =
      user.roleCode === 'recreational_bar_staff'
        ? 'recreational'
        : user.roleCode === 'accessories_health_staff'
          ? 'accessories_health'
          : staffRoute.department;

    return (
      <>
        <DepartmentStaffPortal
          user={user}
          currency={currency}
          onCurrencyChange={setCurrency}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onLogout={handleLogout}
          initialDepartment={lockedDept}
          onDepartmentRouteChange={(dept) =>
            navigateRoute(
              dept === 'recreational' ? '/staff/recreational-bar' : '/staff/accessories-health'
            )
          }
          onExitToAdmin={
            !isIsolatedDepartmentRole(user.roleCode) ? () => navigateRoute('/') : undefined
          }
        />
        <SupportChatbotWidget user={user} activeView="Department Staff Portal" />
      </>
    );
  }

  // Restricted Standard Member Self-Service Portal
  if (user.roleCode === 'standard_member') {
    return (
      <>
        <MemberPortal
          user={user}
          onLogout={handleLogout}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          currency={currency}
          onCurrencyChange={setCurrency}
        />
        <SupportChatbotWidget user={user} activeView="Member Portal" />
      </>
    );
  }

  const perms = new Set(user.permissions);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) =>
      (!item.allowedRoles || item.allowedRoles.includes(user.roleCode)) &&
      (!item.requiredPermission || perms.has(item.requiredPermission))
  );
  const effectiveSection: NavSection = visibleNavItems.some((n) => n.id === section)
    ? section
    : 'portal';
  const currentNav = visibleNavItems.find((n) => n.id === effectiveSection);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
        />
      )}

      {/* Fixed 248px Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[248px] shrink-0 bg-white dark:bg-[#0F1623] border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          <div className="h-[72px] px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <AuthShieldWordmark variant="sidebar" />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-400"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="p-3 space-y-0.5 overflow-y-auto flex-1" aria-label="Primary navigation">
            {visibleNavItems.map((item) => {
              const active = effectiveSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Account Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-3">
            {!avatarFailed ? (
              <img
                src="/src/assets/images/director_bw_portrait_1795793605787.jpg"
                alt={user.fullName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-9 h-9 rounded-full object-cover grayscale border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-blue-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {user.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{user.fullName}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.roleName}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Contextual Breadcrumbs | Primary Action */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 dark:bg-[#0F1623]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-5 lg:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline font-bold">
                <span className="text-[#F97316]">KaylixSoft</span>{' '}
                <span className="text-[#1D4ED8] dark:text-[#60A5FA]">Auth</span>
                <span className="text-black dark:text-slate-100">Shield</span>
              </span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav?.label ?? 'Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Display currency"
              className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-xs font-mono"
            >
              <button
                type="button"
                onClick={() => setCurrency('NGN')}
                className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                  currency === 'NGN'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                ₦ NGN
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                  currency === 'USD'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                $ USD
              </button>
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {(user.roleCode === 'director_admin' || user.roleCode === 'location_manager') && (
              <button
                type="button"
                onClick={() => navigateRoute('/staff/recreational-bar')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Store className="w-3.5 h-3.5 text-[#F97316]" />
                /staff Portal
              </button>
            )}
            <button
              type="button"
              onClick={() => setSection(section === 'terminal' ? 'dashboard' : 'terminal')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <ScanLine className="w-3.5 h-3.5" />
              {section === 'terminal' ? 'Back to Dashboard' : 'Entrance Terminal'}
            </button>
          </div>
        </header>

        {/* Live SSE Alert Banner */}
        {liveBanner && (
          <div
            className={`px-5 lg:px-8 py-2.5 text-xs flex items-center justify-between gap-4 border-b ${
              liveBanner.type === 'threat'
                ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-300'
            }`}
          >
            <span className="font-medium truncate">{liveBanner.message}</span>
            <button
              type="button"
              onClick={() => setLiveBanner(null)}
              className="p-0.5 hover:opacity-75 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Viewport Container */}
        <main className="flex-1 p-5 lg:p-8 max-w-[1440px] w-full mx-auto">
          {effectiveSection === 'portal' && (
            <StaffAdminPortalPanel
              user={user}
              onNavigate={(sec) => setSection(sec as NavSection)}
            />
          )}

          {effectiveSection === 'accounts' &&
            (user.roleCode === 'director_admin' ||
              user.roleCode === 'location_manager' ||
              user.roleCode === 'accountant') && (
              <AccountsPortalPanel currency={currency} onDataChanged={fetchOverview} />
            )}

          {effectiveSection === 'dashboard' && (
            <DashboardWidgets
              data={overview}
              loading={overviewLoading}
              layout={layout}
              onSaveLayout={handleSaveLayout}
              onNavigate={(sec) => setSection(sec as NavSection)}
              onRunExpirationCheck={handleQuickExpirationScan}
            />
          )}

          {effectiveSection === 'terminal' && (
            <EntranceTerminal onVerificationComplete={fetchOverview} />
          )}

          {effectiveSection === 'members' && (
            <MembersPanel
              canWrite={perms.has('members.write')}
              currency={currency}
              userRoleCode={user.roleCode}
              onDataChanged={fetchOverview}
            />
          )}

          {effectiveSection === 'scheduling' && (
            <FacilitySchedulingPanel onDataChanged={fetchOverview} />
          )}

          {effectiveSection === 'inventory' && (
            <InventoryPanel currency={currency} onDataChanged={fetchOverview} />
          )}

          {effectiveSection === 'recreational' && (
            <RecreationalPanel currency={currency} onDataChanged={fetchOverview} />
          )}

          {effectiveSection === 'accessories_health' && (
            <AccessoriesHealthPanel currency={currency} onDataChanged={fetchOverview} />
          )}

          {effectiveSection === 'logs' && (
            <EncryptedLogsPanel canDecrypt={perms.has('logs.decrypt')} />
          )}

          {effectiveSection === 'maintenance' && (
            <MaintenancePanel
              canWrite={perms.has('maintenance.write')}
              onDataChanged={fetchOverview}
            />
          )}

          {effectiveSection === 'multisite' && (
            <MultiSiteSyncPanel
              canManageTunnels={perms.has('locations.manage_tunnels')}
              canTriggerSync={perms.has('sync.manage')}
              currency={currency}
              onDataChanged={fetchOverview}
              onOpenLicenseGenerator={() =>
                navigateRoute(
                  user.roleCode === 'director_admin'
                    ? '/page-kaylixsoft-authshield-5262/admin'
                    : '/page-kaylixsoft-authshield-5262/staff'
                )
              }
            />
          )}

          {effectiveSection === 'license_generator' &&
            (user.roleCode === 'director_admin' || user.roleCode === 'location_manager') && (
              <LicenseGeneratorWebapp
                portalMode={user.roleCode === 'director_admin' ? 'admin' : 'staff'}
                user={user}
                onNavigateRoute={navigateRoute}
              />
            )}

          {effectiveSection === 'alerts' && (
            <AlertsNotificationsPanel
              canResolveAlerts={perms.has('alerts.resolve')}
              canDispatchEmails={perms.has('notifications.dispatch')}
              onDataChanged={fetchOverview}
            />
          )}

          {effectiveSection === 'staff_config' &&
            (user.roleCode === 'director_admin' || user.roleCode === 'location_manager') && (
              <StaffConfigPanel
                currency={currency}
                userRoleCode={user.roleCode}
                onCurrencyChange={setCurrency}
                onDataChanged={fetchOverview}
              />
            )}

          {effectiveSection === 'rbac' && user.roleCode === 'director_admin' && <RbacPanel />}

          {effectiveSection === 'architecture' && user.roleCode === 'director_admin' && (
            <ArchitectureDocsPanel />
          )}

          <PoweredByKaylixFooter variant="subtle" />
        </main>
      </div>
      <SupportChatbotWidget
        user={user}
        activeView={currentNav?.label || 'Admin Console'}
        onBookingCompleted={fetchOverview}
      />
    </div>
  );
}
