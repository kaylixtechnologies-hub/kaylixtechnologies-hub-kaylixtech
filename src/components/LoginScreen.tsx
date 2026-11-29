import React, { useEffect, useState } from 'react';
import {
  Fingerprint,
  KeyRound,
  QrCode,
  ScanFace,
  Hash,
  ShieldCheck,
  ArrowRight,
  Lock,
  ScanLine,
  Sun,
  Moon,
  Briefcase,
  User,
  Coffee,
  HeartPulse,
  Store,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { RetailDepartment, UserProfile } from '../types';
import { AuthShieldWordmark, PoweredByKaylixFooter } from './BrandIdentity';

interface LoginScreenProps {
  onAuthenticated: (user: UserProfile, token: string) => void;
  onOpenKiosk: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  initialPortalMode?: 'staff_admin' | 'dept_staff' | 'member';
  initialDepartmentHint?: RetailDepartment;
  onNavigateRoute?: (path: string) => void;
}

type AuthTab = 'password' | 'pin' | 'biometric' | 'qr' | 'serial';

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onAuthenticated,
  onOpenKiosk,
  darkMode,
  onToggleTheme,
  initialPortalMode = 'staff_admin',
  initialDepartmentHint = 'recreational',
  onNavigateRoute,
}) => {
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [envOverride, setEnvOverride] = useState(false);
  const [directorEmailHint, setDirectorEmailHint] = useState('director@kaylixsoft.com');

  const [portalMode, setPortalMode] = useState<'staff_admin' | 'dept_staff' | 'member'>(
    initialPortalMode
  );
  const [tab, setTab] = useState<AuthTab>('password');
  const [email, setEmail] = useState(
    initialPortalMode === 'dept_staff'
      ? initialDepartmentHint === 'accessories_health'
        ? 'health.staff@kaylixsoft.com'
        : 'bar.staff@kaylixsoft.com'
      : 'director@kaylixsoft.com'
  );
  const [fullName, setFullName] = useState('Elena Vance');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [biometricToken, setBiometricToken] = useState('BIO-MGR-CHEN-01');
  const [qrToken, setQrToken] = useState('AUTHS-STAFF|MGR-002|CHEN');
  const [serialKey, setSerialKey] = useState('KXS-MGR-2026-002');
  const [bioScanning, setBioScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setPortalMode(initialPortalMode);
    if (initialPortalMode === 'dept_staff') {
      setNeedsBootstrap(false);
      setEmail(
        initialDepartmentHint === 'accessories_health'
          ? 'health.staff@kaylixsoft.com'
          : 'bar.staff@kaylixsoft.com'
      );
    }
  }, [initialPortalMode, initialDepartmentHint]);

  useEffect(() => {
    let active = true;
    apiRequest<{
      needsBootstrap: boolean;
      envPasscodeConfigured: boolean;
      directorEmail: string;
    }>('/api/auth/status', { skipAuth: true })
      .then((res) => {
        if (!active) return;
        setNeedsBootstrap(initialPortalMode === 'dept_staff' ? false : res.needsBootstrap);
        setEnvOverride(res.envPasscodeConfigured);
        setDirectorEmailHint(res.directorEmail);
        if (initialPortalMode === 'staff_admin') {
          setEmail(res.directorEmail);
        }
      })
      .catch(() => {
        if (active) setError('Unable to reach AuthShield authentication service.');
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialPortalMode]);

  async function handleBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/bootstrap', {
        method: 'POST',
        skipAuth: true,
        body: { email, fullName, password, pin: pin || '112233' },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize director account.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload: Record<string, string> = { method: tab };
      if (tab === 'password') {
        payload.email = email;
        payload.password = password;
      } else if (tab === 'pin') {
        payload.email = email;
        payload.pin = pin;
      } else if (tab === 'biometric') {
        payload.biometricToken = biometricToken;
      } else if (tab === 'qr') {
        payload.qrToken = qrToken;
      } else if (tab === 'serial') {
        payload.serialKey = serialKey;
      }

      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: payload,
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  function simulateBiometricCapture() {
    setBioScanning(true);
    setError(null);
    setTimeout(() => {
      setBioScanning(false);
    }, 650);
  }

  function switchPortalMode(mode: 'staff_admin' | 'dept_staff' | 'member') {
    setPortalMode(mode);
    setNeedsBootstrap(false);
    setError(null);
    if (mode === 'member') {
      setEmail('clara.vance@example.com');
      setPassword('');
      setPin('');
      onNavigateRoute?.('/');
    } else if (mode === 'dept_staff') {
      setEmail('bar.staff@kaylixsoft.com');
      setPassword('');
      setPin('');
      onNavigateRoute?.('/staff');
    } else {
      setEmail(directorEmailHint);
      setPassword('');
      setPin('');
      onNavigateRoute?.('/');
    }
  }

  function applyRoleQuickFill(
    role: 'manager' | 'staff' | 'accounts' | 'bar_staff' | 'health_staff' | 'member'
  ) {
    setNeedsBootstrap(false);
    setTab('password');
    setError(null);
    if (role === 'manager') {
      setPortalMode('staff_admin');
      setEmail('manager@kaylixsoft.com');
      setPassword('Manager#2026');
      setPin('246810');
      setBiometricToken('BIO-MGR-CHEN-01');
      setQrToken('AUTHS-STAFF|MGR-002|CHEN');
      setSerialKey('KXS-MGR-2026-002');
    } else if (role === 'staff') {
      setPortalMode('staff_admin');
      setEmail('staff@kaylixsoft.com');
      setPassword('Staff#2026');
      setPin('334455');
      setBiometricToken('BIO-STF-KEMI-01');
      setQrToken('AUTHS-STAFF|STF-003|KEMI');
      setSerialKey('KXS-STF-2026-003');
    } else if (role === 'accounts') {
      setPortalMode('staff_admin');
      setEmail('accounts@kaylixsoft.com');
      setPassword('Accounts#2026');
      setPin('667788');
      setBiometricToken('BIO-ACC-BOLA-01');
      setQrToken('AUTHS-STAFF|ACC-004|BOLA');
      setSerialKey('KXS-ACC-2026-004');
    } else if (role === 'bar_staff') {
      setPortalMode('dept_staff');
      setEmail('bar.staff@kaylixsoft.com');
      setPassword('BarStaff#2026');
      setPin('445566');
      setBiometricToken('BIO-BAR-TOLA-01');
      setQrToken('AUTHS-STAFF|BAR-005|TOLA');
      setSerialKey('KXS-BAR-2026-005');
      onNavigateRoute?.('/staff/recreational-bar');
    } else if (role === 'health_staff') {
      setPortalMode('dept_staff');
      setEmail('health.staff@kaylixsoft.com');
      setPassword('HealthStaff#2026');
      setPin('556677');
      setBiometricToken('BIO-HLT-ADA-01');
      setQrToken('AUTHS-STAFF|HLT-006|ADA');
      setSerialKey('KXS-HLT-2026-006');
      onNavigateRoute?.('/staff/accessories-health');
    } else {
      setPortalMode('member');
      setEmail('clara.vance@example.com');
      setPassword('Member#2026');
      setPin('482910');
      setBiometricToken('FP-9A84C2-CLARA');
      setSerialKey('KXS-2026-1041-EXC');
    }
  }

  const tabs: Array<{ id: AuthTab; label: string; icon: React.ReactNode }> = [
    { id: 'password', label: 'Password', icon: <Lock className="w-3.5 h-3.5" /> },
    { id: 'pin', label: 'PIN', icon: <KeyRound className="w-3.5 h-3.5" /> },
    { id: 'biometric', label: 'Biometric', icon: <Fingerprint className="w-3.5 h-3.5" /> },
    { id: 'qr', label: 'QR Pass', icon: <QrCode className="w-3.5 h-3.5" /> },
    { id: 'serial', label: 'Serial', icon: <Hash className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: Brand | Nav Links | Primary Action */}
      <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] px-6 lg:px-10 flex items-center justify-between gap-8">
        <AuthShieldWordmark variant="topbar" />

        <nav
          aria-label="KaylixSoft Public Pages"
          className="hidden xl:flex items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
        >
          <button
            type="button"
            onClick={() => onNavigateRoute?.('/page-kaylixsoft-authshield-5262')}
            className="hover:text-[#0B2A6F] dark:hover:text-orange-400 transition-colors"
          >
            Product Webpage
          </button>
          <button
            type="button"
            onClick={() => onNavigateRoute?.('/software-erp')}
            className="hover:text-[#0B2A6F] dark:hover:text-orange-400 transition-colors"
          >
            6-Product Suite
          </button>
          <button
            type="button"
            onClick={() => onNavigateRoute?.('/page-kaylixsoft-authshield-5262/staff')}
            className="hover:text-[#0B2A6F] dark:hover:text-orange-400 transition-colors"
          >
            Staff Generator
          </button>
          <button
            type="button"
            onClick={() => onNavigateRoute?.('/page-kaylixsoft-authshield-5262/admin')}
            className="hover:text-[#0B2A6F] dark:hover:text-orange-400 transition-colors"
          >
            Admin Generator
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => switchPortalMode(portalMode === 'dept_staff' ? 'staff_admin' : 'dept_staff')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Store className="w-3.5 h-3.5 text-[#F97316]" />
            {portalMode === 'dept_staff' ? 'Main Portal' : '/staff Portal'}
          </button>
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
            onClick={onOpenKiosk}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0A2259] hover:bg-[#0E2F76] text-white transition-colors whitespace-nowrap shrink-0"
          >
            <ScanLine className="w-3.5 h-3.5 text-[#F97316]" />
            Entrance Terminal
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch max-w-[1440px] w-full mx-auto">
        {/* Left Architectural Visual Panel — Gym Center Reception & Turnstile Lobby */}
        <section className="lg:col-span-6 relative overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-900 min-h-[280px] lg:min-h-full flex flex-col justify-between">
          {!imgFailed ? (
            <img
              src="/src/assets/images/gym_security_lobby_1795791002409.jpg"
              alt="Modern fitness center reception office equipped with biometric turnstiles"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/30" />

          <div className="relative z-10 p-8 lg:p-12">
            <p className="text-xs font-medium text-blue-300 tracking-wide">
              KaylixSoft Physical Access &amp; Subscription Suite
            </p>
          </div>

          <div className="relative z-10 px-8 pb-7 pt-4 lg:px-10 lg:pb-8 space-y-4">
            <h1 className="font-display text-3xl lg:text-4xl font-extrabold leading-tight max-w-xl space-y-1">
              <span className="inline-flex flex-wrap items-baseline gap-x-2 tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                <span className="text-[#F97316]">KaylixSoft</span>
                <span>
                  <span className="text-[#3B82F6]">Auth</span>
                  <span className="text-black [-webkit-text-stroke:0.75px_rgba(255,255,255,0.92)]">
                    Shield
                  </span>
                </span>
              </span>
              <span className="block text-white [text-wrap:balance] drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
                Gymnastic Pro 3.3.1
              </span>
            </h1>
            <p className="text-sm text-slate-200 max-w-lg leading-relaxed">
              Built for standard and professional fitness facilities — including Gyms, Health and
              Fitness Clubs, Yoga Studios, Fitness Studios, Pilates Studios, Dance Studios, Group
              Class Studios, and Personal Training Studios — unifying member subscriptions, class
              scheduling, inventory control, and biometric facility access.
            </p>

            <div className="pt-3.5 border-t border-white/15 grid grid-cols-3 gap-6 text-white">
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">&lt; 5 ms</div>
                <div className="text-xs text-slate-300 mt-0.5">Indexed Gate Lookup</div>
              </div>
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">AES-256-GCM</div>
                <div className="text-xs text-slate-300 mt-0.5">Chained Entry Logs</div>
              </div>
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">3-Day Auto</div>
                <div className="text-xs text-slate-300 mt-0.5">Renewal Alerts</div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Unified Authentication Gate */}
        <section className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white dark:bg-[#0B111D]">
          <div className="w-full max-w-md space-y-6">
            {statusLoading ? (
              <div className="space-y-4 animate-pulse">
                <div className="h-7 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-full" />
                <div className="h-11 bg-slate-200 dark:bg-slate-800 rounded w-full" />
                <div className="h-11 bg-slate-200 dark:bg-slate-800 rounded w-full" />
              </div>
            ) : needsBootstrap ? (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    Initialize Director Account
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    Set the primary Director Admin password and 6-digit PIN to claim this
                    AuthShield workspace. This setup locks automatically after completion.
                  </p>
                </div>

                {error && (
                  <div className="p-3.5 text-sm rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300">
                    {error}
                  </div>
                )}

                <form onSubmit={handleBootstrap} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Director Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Director Email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Admin Password (8+ chars)
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        placeholder="Create strong password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        6-Digit Security PIN
                      </label>
                      <input
                        type="password"
                        required
                        pattern="\d{6}"
                        maxLength={6}
                        placeholder="e.g. 112233"
                        value={pin}
                        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Initializing...' : 'Claim Director Console'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Or switch directly to the Staff & Admin Portal or Member Portal:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('manager')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      Location Manager
                    </button>
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('staff')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      Front Desk Staff
                    </button>
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('accounts')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      Accounts Portal
                    </button>
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('bar_staff')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      Recreational Bar (/staff)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('health_staff')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      Accessories &amp; Health (/staff)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('member')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      Member Portal
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Portal Switcher: Admin | /staff Bar & Health | Member */}
                <div
                  role="tablist"
                  aria-label="Portal selection"
                  className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={portalMode === 'staff_admin'}
                    onClick={() => switchPortalMode('staff_admin')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      portalMode === 'staff_admin'
                        ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    Admin Portal
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={portalMode === 'dept_staff'}
                    onClick={() => switchPortalMode('dept_staff')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      portalMode === 'dept_staff'
                        ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Store className="w-3.5 h-3.5" />
                    /staff Portal
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={portalMode === 'member'}
                    onClick={() => switchPortalMode('member')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      portalMode === 'member'
                        ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    Member Portal
                  </button>
                </div>

                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">
                    {portalMode === 'dept_staff'
                      ? 'Department /staff Portal'
                      : portalMode === 'staff_admin'
                        ? 'Staff & Admin Portal'
                        : 'Member Self-Service Portal'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    {portalMode === 'dept_staff'
                      ? 'Dedicated counter sign-in for Recreational Bar Staff (/staff/recreational-bar) and Accessories & Health Staff (/staff/accessories-health) with isolated inventory, POS, and sales reports.'
                      : portalMode === 'staff_admin'
                        ? 'Sign in as Director Admin, Location Manager, or Front Desk Staff using password, PIN, biometric sensor, QR pass, or serial key.'
                        : 'Sign in as a registered member to view your QR gate pass, subscription cycle, and check-in history.'}
                    {envOverride ? ' Server ADMIN_PASSCODE override is active.' : ''}
                  </p>
                </div>

                {/* Segmented Auth Method Selector */}
                <div
                  role="tablist"
                  aria-label="Authentication methods"
                  className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  {tabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={tab === t.id}
                      onClick={() => {
                        setTab(t.id);
                        setError(null);
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2 px-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        tab === t.id
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {t.icon}
                      <span className="hidden sm:inline">{t.label}</span>
                    </button>
                  ))}
                </div>

                {error && (
                  <div className="p-3.5 text-sm rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300">
                    {error}
                  </div>
                )}

                <form onSubmit={handleLogin} className="space-y-4">
                  {tab === 'password' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Work or Member Email
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={directorEmailHint}
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Password
                        </label>
                        <input
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter password"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </>
                  )}

                  {tab === 'pin' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Account Email (optional)
                        </label>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="manager@kaylixsoft.com"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          6-Digit Access PIN
                        </label>
                        <input
                          type="password"
                          required
                          maxLength={6}
                          value={pin}
                          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Enter 6-digit PIN"
                          className="w-full px-3.5 py-2.5 text-base font-mono tracking-[0.3em] tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </>
                  )}

                  {tab === 'biometric' && (
                    <div className="space-y-4">
                      <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-4">
                        <button
                          type="button"
                          onClick={simulateBiometricCapture}
                          className="w-16 h-16 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 flex items-center justify-center hover:border-blue-600 transition-colors shrink-0"
                        >
                          {bioScanning ? (
                            <ScanFace className="w-8 h-8 text-blue-600 animate-pulse" />
                          ) : (
                            <Fingerprint className="w-8 h-8 text-blue-700 dark:text-blue-400" />
                          )}
                        </button>
                        <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {bioScanning
                              ? 'Reading biometric sensor template...'
                              : 'Capacitive Fingerprint / Face ID Ready'}
                          </div>
                          <p>
                            Tap the sensor icon to sample local hardware or enter a registered
                            biometric template token below.
                          </p>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Enrolled Biometric Template ID
                        </label>
                        <input
                          type="text"
                          required
                          value={biometricToken}
                          onChange={(e) => setBiometricToken(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>
                  )}

                  {tab === 'qr' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Signed Mobile QR Pass Payload
                      </label>
                      <input
                        type="text"
                        required
                        value={qrToken}
                        onChange={(e) => setQrToken(e.target.value)}
                        placeholder="AUTHS-STAFF|MGR-002|CHEN"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  )}

                  {tab === 'serial' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Staff or Subscription Serial Code
                      </label>
                      <input
                        type="text"
                        required
                        value={serialKey}
                        onChange={(e) => setSerialKey(e.target.value.toUpperCase())}
                        placeholder="KXS-MGR-2026-002"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Verifying...' : 'Sign In'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>

                {/* Portal Quick-Fill Switcher */}
                <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {portalMode === 'dept_staff'
                        ? 'Select /staff department account'
                        : portalMode === 'staff_admin'
                          ? 'Quick-fill Staff & Admin accounts'
                          : 'Quick-fill Member account'}
                    </span>
                    {!envOverride && portalMode !== 'dept_staff' && (
                      <button
                        type="button"
                        onClick={() => {
                          apiRequest<{ needsBootstrap: boolean }>('/api/auth/status', {
                            skipAuth: true,
                          }).then((r) => setNeedsBootstrap(r.needsBootstrap));
                        }}
                        className="text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        Director Admin Setup
                      </button>
                    )}
                  </div>
                  {portalMode === 'dept_staff' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => applyRoleQuickFill('bar_staff')}
                        className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors space-y-1"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <Coffee className="w-3.5 h-3.5 text-[#F97316]" />
                          Recreational Bar Staff
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          bar.staff@kaylixsoft.com
                        </div>
                        <div className="text-[10px] font-mono text-blue-700 dark:text-blue-400">
                          /staff/recreational-bar
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyRoleQuickFill('health_staff')}
                        className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors space-y-1"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          <HeartPulse className="w-3.5 h-3.5 text-[#F97316]" />
                          Accessories &amp; Health Staff
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          health.staff@kaylixsoft.com
                        </div>
                        <div className="text-[10px] font-mono text-blue-700 dark:text-blue-400">
                          /staff/accessories-health
                        </div>
                      </button>
                    </div>
                  ) : portalMode === 'staff_admin' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => applyRoleQuickFill('manager')}
                        className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Location Manager
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          manager@kaylixsoft.com
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyRoleQuickFill('staff')}
                        className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Front Desk Staff
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          staff@kaylixsoft.com
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyRoleQuickFill('accounts')}
                        className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Accounts Portal
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          accounts@kaylixsoft.com
                        </div>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => applyRoleQuickFill('member')}
                      className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Standard Member
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        clara.vance@example.com
                      </div>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      <PoweredByKaylixFooter variant="navy" />
    </div>
  );
};
