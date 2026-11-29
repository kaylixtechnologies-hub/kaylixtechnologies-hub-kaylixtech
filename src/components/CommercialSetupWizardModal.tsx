import React, { useEffect, useState } from 'react';
import {
  X,
  CheckCircle2,
  Download,
  Package,
  FileCode2,
  ShieldCheck,
  KeyRound,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  FolderArchive,
  ExternalLink,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api';
import { AuthShieldMark, KAYLIX_TECHNOLOGIES_URL } from './BrandIdentity';

interface CommercialPlanSpec {
  code: 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR';
  name: string;
  tierLabel: 'Trial' | 'Basic' | 'Standard' | 'Professional' | 'Enterprise';
  pricingSummary: string;
  capacitySummary: string;
  maxBranches: number;
  maxGates: number | 'Unlimited';
  maxMembers: number | 'Unlimited';
}

interface ActiveLicenseRecord {
  id: number;
  hardware_id: string;
  license_mode: 'existing' | 'new_key' | 'trial';
  plan_code: 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR';
  plan_name: string;
  license_key: string;
  business_name: string;
  contact_name: string;
  phone: string;
  email: string;
  branch_city: string;
  hq_network_id: string;
  install_dir: string;
  service_port: number;
  activated_at: string;
  expires_at: string | null;
}

interface PrerequisiteSpec {
  id: string;
  name: string;
  version: string;
  purpose: string;
  windowsSource: string;
  required: boolean;
}

interface LicenseWizardBootstrap {
  appVersion: string;
  publisherName: string;
  publisherPhone: string;
  publisherUrl: string;
  organizationName: string;
  hardwareId: string;
  hardwareIdentity?: {
    hardwareId: string;
    motherboardSerial: string;
    motherboardModel: string;
    systemUuid: string;
    detectionSource: string;
  };
  defaultInstallDir: string;
  existingLicense: ActiveLicenseRecord | null;
  plans: CommercialPlanSpec[];
  eulaText: string;
  prerequisites: PrerequisiteSpec[];
}

interface CommercialSetupWizardModalProps {
  onClose: () => void;
  onLicenseUpdated?: () => void;
}

type WizardStep = 1 | 2 | 3 | 4;

export const CommercialSetupWizardModal: React.FC<CommercialSetupWizardModalProps> = ({
  onClose,
  onLicenseUpdated,
}) => {
  const [step, setStep] = useState<WizardStep>(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<LicenseWizardBootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Step 1: License Choice
  const [licenseMode, setLicenseMode] = useState<'existing' | 'new_key' | 'trial'>('trial');
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Step 2: EULA
  const [eulaAccepted, setEulaAccepted] = useState(false);

  // Step 3: License Confirmation & Registration
  const [planCode, setPlanCode] = useState<'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR'>('PROF');
  const [licenseKey, setLicenseKey] = useState('');
  const [hqNetworkId, setHqNetworkId] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [installDir, setInstallDir] = useState('C:\\Program Files\\KaylixSoft\\AuthShield');
  const [port, setPort] = useState<number>(3000);
  const [includeNgrok, setIncludeNgrok] = useState(true);
  const [includeKiosk, setIncludeKiosk] = useState(true);
  const [activating, setActivating] = useState(false);
  const [confirmedLicense, setConfirmedLicense] = useState<ActiveLicenseRecord | null>(null);

  // Step 4: Download state
  const [downloading, setDownloading] = useState<
    'windows_exe' | 'commercial_bundle' | 'windows' | 'unix' | 'inno_script' | null
  >(null);
  const [downloadReceipt, setDownloadReceipt] = useState<{
    filename: string;
    sha256: string;
    sizeKb: string;
    filesCount: number;
    pe32Valid?: boolean;
    pe32Checksum?: string | null;
  } | null>(null);

  async function loadBootstrap() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<LicenseWizardBootstrap>('/api/installer/license');
      setData(res);
      setBusinessName(res.existingLicense?.business_name || res.organizationName);
      setContactName(res.existingLicense?.contact_name || '');
      setPhone(res.existingLicense?.phone || '');
      setEmail(res.existingLicense?.email || '');
      setBranchCity(res.existingLicense?.branch_city || '');
      setInstallDir(res.existingLicense?.install_dir || res.defaultInstallDir);
      setPort(res.existingLicense?.service_port || 3000);
      if (res.existingLicense) {
        setLicenseMode('existing');
        setPlanCode(res.existingLicense.plan_code);
        setLicenseKey(res.existingLicense.license_key);
        setHqNetworkId(res.existingLicense.hq_network_id || '');
        setConfirmedLicense(res.existingLicense);
      } else {
        setLicenseMode('new_key');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize Commercial Setup Wizard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBootstrap();
  }, []);

  async function handleResetExistingLicense() {
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/installer/license/reset', { method: 'POST' });
      setConfirmingReset(false);
      setConfirmedLicense(null);
      setLicenseKey('');
      setLicenseMode('trial');
      setNotice(
        'Existing installed license cleared. Member database, biometrics, and accounts records remain preserved.'
      );
      await loadBootstrap();
      onLicenseUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset installed license.');
    } finally {
      setResetting(false);
    }
  }

  function handleGenerateSampleCommercialKey() {
    const hwSuffix = (data?.hardwareId || 'SYS-HW-3310-A847').slice(7, 11);
    const rand = Math.random().toString(16).slice(2, 6).toUpperCase();
    const prefix = planCode === 'TRAL' ? 'PROF' : planCode;
    if (planCode === 'TRAL') setPlanCode('PROF');
    setLicenseKey(`${prefix}-${hwSuffix}-${rand}-331A`);
  }

  async function handleNextFromStep3() {
    setActivating(true);
    setError(null);
    try {
      const res = await apiRequest<{ activated: boolean; license: ActiveLicenseRecord }>(
        '/api/installer/license/activate',
        {
          method: 'POST',
          body: {
            eulaAccepted,
            licenseMode,
            planCode: licenseMode === 'trial' ? 'TRAL' : planCode,
            licenseKey: licenseMode === 'new_key' ? licenseKey : undefined,
            hqNetworkId: licenseMode === 'new_key' ? hqNetworkId : undefined,
            businessName,
            contactName,
            phone,
            email,
            branchCity,
            installDir,
            port,
          },
        }
      );
      setConfirmedLicense(res.license);
      onLicenseUpdated?.();
      setStep(4);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to confirm license registration.';
      setError(
        msg.toLowerCase().includes('fraud') || msg.toLowerCase().includes('mismatch')
          ? `ANTI-FRAUD HARDWARE BLOCK: ${msg}`
          : msg
      );
    } finally {
      setActivating(false);
    }
  }

  function handleAdvanceStep() {
    setError(null);
    if (step === 1) {
      if (licenseMode === 'existing' && !data?.existingLicense) {
        setError('No existing installed license is detected. Choose option 2 or 3.');
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!eulaAccepted) {
        setError('Please accept the Kaylix Technologies License Agreement & Warranty to proceed.');
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      handleNextFromStep3();
    }
  }

  async function handleDownloadPackage(
    platform: 'windows_exe' | 'commercial_bundle' | 'windows' | 'unix' | 'inno_script'
  ) {
    setDownloading(platform);
    setError(null);
    try {
      const token = getAuthToken();
      const activePlan = confirmedLicense?.plan_code || planCode;
      const tierMap: Record<string, 'Trial' | 'Basic' | 'Standard' | 'Professional' | 'Enterprise'> =
        {
          TRAL: 'Trial',
          BASC: 'Basic',
          STND: 'Standard',
          PROF: 'Professional',
          ENTR: 'Enterprise',
        };
      const res = await fetch('/api/installer/download', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          platform,
          licenseTier: tierMap[activePlan] || 'Professional',
          port,
          installDir: platform === 'unix' ? '/opt/kaylixsoft/authshield' : installDir,
          includeNgrok,
          includeKioskShortcut: includeKiosk,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          (errBody as { error?: string }).error || `Download failed (HTTP ${res.status}).`
        );
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const nameMatch = disp.match(/filename="([^"]+)"/i);
      const filename =
        nameMatch?.[1] ||
        (platform === 'windows_exe'
          ? 'KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe'
          : `KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_${data?.appVersion || '3.3.1'}`);
      const sha256 = res.headers.get('X-AuthShield-SHA256') || '';
      const filesCount = Number(res.headers.get('X-AuthShield-Bundled-Files') || '0');
      const pe32Valid = res.headers.get('X-AuthShield-PE32-Valid') === 'true';
      const pe32Checksum = res.headers.get('X-AuthShield-PE32-Checksum');

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);

      setDownloadReceipt({
        filename,
        sha256,
        sizeKb: (blob.size / 1024).toFixed(1),
        filesCount,
        pe32Valid,
        pe32Checksum,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate installer package.');
    } finally {
      setDownloading(null);
    }
  }

  const steps: Array<{ id: WizardStep; label: string }> = [
    { id: 1, label: '1. Software Info & License Choice' },
    { id: 2, label: '2. License Agreement & Warranty' },
    { id: 3, label: '3. License Confirmation & Registration' },
    { id: 4, label: '4. Install & Launch' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Setup — KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO 3.3.1"
    >
      <div className="w-full max-w-4xl bg-[#F8FAFC] dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Commercial Installer Header Bar (Modeled on Kaylix Technologies Commercial Setup) */}
        <div className="bg-gradient-to-r from-[#0B2358] via-[#13357E] to-[#0E2B6B] border-b-[3px] border-[#F97316] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <AuthShieldMark size="md" />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold tracking-tight truncate">
                Setup — KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO {data?.appVersion || '3.3.1'}
              </h2>
              <p className="text-[11px] text-slate-200/90 truncate">
                Commercial System &amp; Web Installer (
                <a
                  href={KAYLIX_TECHNOLOGIES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#FDBA74] hover:underline inline-flex items-center gap-0.5"
                >
                  {KAYLIX_TECHNOLOGIES_URL}
                  <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                </a>
                )
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="px-3 py-1 rounded-full bg-[#F97316] text-white text-[11px] font-bold tracking-wide whitespace-nowrap">
              GYM &amp; FITNESS ACCESS PRO
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close commercial setup wizard"
              className="p-1.5 rounded-lg text-slate-200 hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 4-Step Wizard Navigation Strip */}
        <div className="bg-white dark:bg-[#0F1623] border-b border-slate-200 dark:border-slate-800 px-5 py-2.5 flex flex-wrap items-center gap-2 shrink-0">
          {steps.map((s) => {
            const isActive = step === s.id;
            const isDone = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={s.id > step}
                onClick={() => s.id < step && setStep(s.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-orange-50 dark:bg-orange-950/40 text-[#C2410C] dark:text-[#FB923C] border border-[#F97316]'
                    : isDone
                      ? 'text-emerald-700 dark:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      : 'text-slate-500 dark:text-slate-400 cursor-default'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Main Scrollable Step Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {error && (
            <div className="p-3 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {loading || !data ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Detecting System Hardware ID &amp; installed commercial license...
            </div>
          ) : step === 1 ? (
            /* ============================================================ */
            /* STEP 1: SOFTWARE INFO & LICENSE CHOICE                       */
            /* ============================================================ */
            <div className="space-y-4">
              {/* Brand Showcase Strip */}
              <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3.5 flex items-center justify-center gap-3">
                <AuthShieldMark size="md" />
                <div className="text-center sm:text-left">
                  <div className="font-display text-lg font-extrabold tracking-tight">
                    <span className="text-[#F97316]">KaylixSoft</span>{' '}
                    <span className="text-[#1D4ED8] dark:text-[#60A5FA]">Auth</span>
                    <span className="text-black dark:text-white">Shield</span>{' '}
                    <span className="text-slate-700 dark:text-slate-300 font-bold">
                      Gymnastic Pro {data.appVersion}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Biometric Access · Accounts Portal · Inventory · /staff Retail POS · Multi-Site
                    Sync
                  </div>
                </div>
              </div>

              {/* Detected PC Hardware / Motherboard Anti-Fraud Binding Bar */}
              <div className="bg-slate-900 text-slate-100 border border-slate-700 rounded-xl px-4 py-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#FDBA74] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#F97316]" />
                    Detected PC Hardware &amp; Motherboard Anti-Fraud Identity
                  </span>
                  <span className="font-mono text-[11px] text-emerald-400">
                    {data.hardwareIdentity?.detectionSource || 'Hardware Fingerprint Active'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] text-slate-300">
                  <div>
                    <span className="text-slate-400">HWID: </span>
                    <span className="font-bold text-white">
                      {data.hardwareIdentity?.hardwareId || data.hardwareId}
                    </span>
                  </div>
                  <div className="truncate">
                    <span className="text-slate-400">Board Serial: </span>
                    <span>{data.hardwareIdentity?.motherboardSerial || 'Auto-Detected'}</span>
                  </div>
                  <div className="truncate">
                    <span className="text-slate-400">UUID: </span>
                    <span>{data.hardwareIdentity?.systemUuid || 'Verified'}</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Licenses are compared against the KaylixSoft online registry. Any cloned PC
                  presenting a license registered to another motherboard ID is automatically blocked
                  for fraud.
                </p>
              </div>

              {/* About Software + 5 Commercial Plans */}
              <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#0E2B6B] dark:text-blue-300">
                    About KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO {data.appVersion}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    <span className="font-semibold">Publisher:</span>{' '}
                    <a
                      href={data.publisherUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 dark:text-blue-400 hover:underline font-medium"
                    >
                      {data.publisherName}
                    </a>{' '}
                    ({data.publisherPhone}) ·{' '}
                    <span className="font-semibold">Version:</span> v{data.appVersion} Commercial ·{' '}
                    <span className="font-semibold">Local Domain:</span>{' '}
                    <span className="font-mono">http://authshield.kaylix.local</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    Complete offline-first Gym &amp; Fitness Center Operations Suite for{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      Gyms, Health Clubs, Yoga, Pilates, Dance &amp; Personal Training Studios
                    </strong>{' '}
                    with Capacitive Fingerprint, Facial Scan, RFID/NFC Card Reader, QR &amp; PIN
                    Turnstiles, Accounts Payment Confirmation, Facility Scheduling, Inventory
                    Control, /staff Recreational Bar &amp; Accessories POS, and AES-256-GCM
                    Encrypted Logs.
                  </p>
                </div>

                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    5 Available Commercial Plans &amp; Capacities:
                  </div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-300">
                    {data.plans.map((p, idx) => (
                      <li key={p.code} className="leading-snug">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {idx + 1}. {p.name}
                        </span>{' '}
                        <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                          ({p.pricingSummary})
                        </span>
                        : {p.capacitySummary}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Choose How to License This Installation */}
              <div className="bg-white dark:bg-[#0F1623] border-2 border-[#1D4ED8]/70 dark:border-blue-700 rounded-xl p-4 space-y-2.5">
                <h3 className="font-display text-sm font-bold text-[#0E2B6B] dark:text-blue-300">
                  Choose How to License This Installation:
                </h3>

                {/* Option 1: Existing Installed License */}
                <label
                  className={`block rounded-lg border p-3.5 transition-colors cursor-pointer ${
                    !data.existingLicense
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 opacity-70 cursor-not-allowed'
                      : licenseMode === 'existing'
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="licenseMode"
                      disabled={!data.existingLicense}
                      checked={licenseMode === 'existing'}
                      onChange={() => setLicenseMode('existing')}
                      className="mt-0.5 text-emerald-700 focus:ring-emerald-600"
                    />
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        <span>
                          1. Use Existing Installed License (Recommended for Updates / Reinstall)
                        </span>
                        {data.existingLicense && (
                          <span className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-mono tracking-wide">
                            INSTALLED LICENSE DETECTED
                          </span>
                        )}
                      </div>
                      {data.existingLicense ? (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                          Business: {data.existingLicense.business_name} | Plan:{' '}
                          {data.existingLicense.plan_code} | Key:{' '}
                          {data.existingLicense.license_key} — Preserves your installed license,
                          member database, biometric templates, backups &amp; linked branches.
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-500">
                          No active installed license found on this machine yet. Choose option 2 to
                          activate a key or option 3 for a 14-day free trial.
                        </p>
                      )}
                    </div>
                  </div>
                </label>

                {/* Option 2: New License Key / HQ Master Network ID */}
                <label
                  className={`block rounded-lg border p-3.5 transition-colors cursor-pointer ${
                    licenseMode === 'new_key'
                      ? 'border-[#F97316] bg-orange-50/60 dark:bg-orange-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="licenseMode"
                      checked={licenseMode === 'new_key'}
                      onChange={() => setLicenseMode('new_key')}
                      className="mt-0.5 text-[#F97316] focus:ring-[#F97316]"
                    />
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[#9A3412] dark:text-[#FB923C]">
                        2. Enter / Activate a New License Key (or HQ Master Network ID)
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Activate a fresh commercial license (BASC / STND / PROF / ENTR), upgrade
                        your current plan, or link a satellite gym branch using your HQ Master
                        Network ID.
                      </p>
                    </div>
                  </div>
                </label>

                {/* Option 3: 14-Day Free Trial */}
                <label
                  className={`block rounded-lg border p-3.5 transition-colors cursor-pointer ${
                    licenseMode === 'trial'
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="radio"
                      name="licenseMode"
                      checked={licenseMode === 'trial'}
                      onChange={() => setLicenseMode('trial')}
                      className="mt-0.5 text-blue-700 focus:ring-blue-600"
                    />
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[#1E3A8A] dark:text-blue-300">
                        3. No License Yet — Start 14-Day Free Trial Evaluation
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Install in full evaluation mode and register your Gym Center Name &amp;
                        Phone Number (14-day trial window before commercial key activation).
                      </p>
                    </div>
                  </div>
                </label>
              </div>
            </div>
          ) : step === 2 ? (
            /* ============================================================ */
            /* STEP 2: LICENSE AGREEMENT & WARRANTY                         */
            /* ============================================================ */
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#0E2B6B] dark:text-blue-300">
                  Commercial License Agreement &amp; Limited Warranty
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Please review the Kaylix Technologies End-User License Agreement before confirming
                  your registration and generating or running the installation setup.
                </p>
              </div>

              <pre className="h-72 overflow-y-auto p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                {data.eulaText}
              </pre>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={eulaAccepted}
                  onChange={(e) => setEulaAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  I have read and accept the Kaylix Technologies Commercial License Agreement,
                  Biometric Data Ownership Terms, and Limited Warranty for AuthShield Gymnastic Pro{' '}
                  {data.appVersion}.
                </span>
              </label>
            </div>
          ) : step === 3 ? (
            /* ============================================================ */
            /* STEP 3: LICENSE CONFIRMATION & REGISTRATION                  */
            /* ============================================================ */
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#0E2B6B] dark:text-blue-300">
                    License Confirmation &amp; Gym Center Registration
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Mode:{' '}
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {licenseMode === 'existing'
                        ? 'Preserving Existing Installed License'
                        : licenseMode === 'new_key'
                          ? 'New Commercial License Key / HQ Master Network ID'
                          : '14-Day Free Trial Evaluation'}
                    </span>
                  </p>
                </div>
                {licenseMode === 'new_key' && (
                  <button
                    type="button"
                    onClick={handleGenerateSampleCommercialKey}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-orange-300 dark:border-orange-800 text-[#C2410C] dark:text-[#FB923C] bg-orange-50/70 dark:bg-orange-950/30 hover:bg-orange-100 dark:hover:bg-orange-900/40 whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Generate Hardware-Bound Key
                  </button>
                )}
              </div>

              {licenseMode === 'existing' && data.existingLicense ? (
                <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2 text-xs">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300">
                    Existing Active License Confirmed
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    <div>Business: {data.existingLicense.business_name}</div>
                    <div>Plan: {data.existingLicense.plan_name}</div>
                    <div>License Key: {data.existingLicense.license_key}</div>
                    <div>Hardware ID: {data.existingLicense.hardware_id}</div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">
                      Gym / Fitness Center Business Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Apex Athletic & Wellness Club"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Director / Owner Name</label>
                    <input
                      type="text"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder="e.g. Elena Vance"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Phone / WhatsApp Number</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+234 806 039 5329"
                      className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Official Email Address</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="director@yourgym.com"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  {licenseMode === 'new_key' && (
                    <>
                      <div>
                        <label className="block font-semibold mb-1">Commercial Plan Tier</label>
                        <select
                          value={planCode}
                          onChange={(e) =>
                            setPlanCode(
                              e.target.value as 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR'
                            )
                          }
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {data.plans
                            .filter((p) => p.code !== 'TRAL')
                            .map((p) => (
                              <option key={p.code} value={p.code}>
                                {p.name} — {p.pricingSummary}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          Commercial License Key *
                        </label>
                        <input
                          type="text"
                          value={licenseKey}
                          onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                          placeholder="e.g. PROF-8F4K9-2M7P3-1Y-A7F1"
                          className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          HQ Master Network ID (optional for satellite branches)
                        </label>
                        <input
                          type="text"
                          value={hqNetworkId}
                          onChange={(e) => setHqNetworkId(e.target.value.toUpperCase())}
                          placeholder="e.g. HQ-KAYLIX-MAIN01"
                          className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block font-semibold mb-1">City / Branch Location</label>
                    <input
                      type="text"
                      value={branchCity}
                      onChange={(e) => setBranchCity(e.target.value)}
                      placeholder="e.g. Lagos / Victoria Island"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              {/* Target PC Installation Settings */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="md:col-span-2">
                  <label className="block font-semibold mb-1">Target Installation Folder</label>
                  <input
                    type="text"
                    value={installDir}
                    onChange={(e) => setInstallDir(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Local Service Port</label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value) || 3000)}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <label className="md:col-span-3 inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeNgrok}
                    onChange={(e) => setIncludeNgrok(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    Auto-download ngrok v3 remote monitoring tunnel agent if not installed on target
                    PC
                  </span>
                </label>
                <label className="md:col-span-3 inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeKiosk}
                    onChange={(e) => setIncludeKiosk(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    Create Desktop shortcuts for Admin Console, /staff Portal &amp; Full-Screen
                    Entrance Kiosk
                  </span>
                </label>
              </div>
            </div>
          ) : (
            /* ============================================================ */
            /* STEP 4: INSTALL & LAUNCH (DOWNLOAD COMPLETE SETUP FILES)     */
            /* ============================================================ */
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    License Confirmed — Ready to Download Complete Commercial Setup
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Your commercial registration is saved and pre-configured into the setup file.
                    Running the setup on any blank client PC opens this exact 4-step Windows GUI
                    wizard and automatically downloads all missing software over HTTPS.
                  </p>
                </div>
              </div>

              {confirmedLicense && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <span className="text-slate-500">Registered Facility:</span>{' '}
                    <span className="font-semibold">{confirmedLicense.business_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Commercial Plan:</span>{' '}
                    <span className="font-semibold text-blue-700 dark:text-blue-400">
                      {confirmedLicense.plan_name}
                    </span>
                  </div>
                  <div className="font-mono text-[11px]">
                    <span className="text-slate-500">License Key:</span>{' '}
                    <span className="font-semibold">{confirmedLicense.license_key}</span>
                  </div>
                  <div className="font-mono text-[11px]">
                    <span className="text-slate-500">Hardware ID:</span>{' '}
                    <span className="font-semibold text-[#C2410C] dark:text-[#FB923C]">
                      {confirmedLicense.hardware_id}
                    </span>
                  </div>
                </div>
              )}

              {/* Primary Download Buttons */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={downloading !== null}
                  onClick={() => handleDownloadPackage('windows_exe')}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-bold rounded-lg bg-[#1D4ED8] hover:bg-blue-800 disabled:opacity-60 text-white shadow-xs transition-colors"
                >
                  <Download className="w-4 h-4 text-[#F97316]" />
                  {downloading === 'windows_exe'
                    ? 'Building PE32+ Windows Setup Executable (.exe)...'
                    : 'Download Single-File Windows Setup (KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe)'}
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={downloading !== null}
                    onClick={() => handleDownloadPackage('commercial_bundle')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                  >
                    <FolderArchive className="w-3.5 h-3.5 text-[#F97316]" />
                    {downloading === 'commercial_bundle'
                      ? 'Packaging...'
                      : 'final_app Package (.zip)'}
                  </button>
                  <button
                    type="button"
                    disabled={downloading !== null}
                    onClick={() => handleDownloadPackage('unix')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                  >
                    <Package className="w-3.5 h-3.5" />
                    {downloading === 'unix' ? 'Building...' : 'macOS / Linux Setup (.sh)'}
                  </button>
                  <button
                    type="button"
                    disabled={downloading !== null}
                    onClick={() => handleDownloadPackage('inno_script')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    {downloading === 'inno_script' ? 'Exporting...' : 'Inno Setup 6 .EXE (.iss)'}
                  </button>
                </div>
              </div>

              {downloadReceipt && (
                <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-xs space-y-1">
                  <div className="font-semibold flex flex-wrap justify-between gap-2">
                    <span>Downloaded: {downloadReceipt.filename}</span>
                    <span className="font-mono tabular-nums">
                      {downloadReceipt.sizeKb} KB · {downloadReceipt.filesCount} files
                    </span>
                  </div>
                  <div className="font-mono text-[11px] break-all">
                    SHA-256: {downloadReceipt.sha256}
                    {downloadReceipt.pe32Valid && downloadReceipt.pe32Checksum
                      ? ` · PE32+ Integrity PASSED (${downloadReceipt.pe32Checksum})`
                      : ''}
                  </div>
                </div>
              )}

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-400">
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                  Auto-Downloaded During Target PC Installation (if missing):
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px]">
                  {data.prerequisites.map((pr) => (
                    <li key={pr.id}>
                      • <span className="font-medium">{pr.name}</span> ({pr.version})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>

        {/* Persistent Footer Strip (Modeled on Image 3: Hardware ID, Install Folder, Uninstall/Reset, Nav) */}
        <div className="bg-white dark:bg-[#0F1623] border-t border-slate-200 dark:border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="space-y-0.5 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Detected System Hardware ID:
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 font-mono font-bold text-[#9A3412] dark:text-amber-300">
                {data?.hardwareId || 'SYS-HW-DETECTING'}
              </span>
            </div>
            <div className="text-slate-500 dark:text-slate-400 font-mono truncate max-w-md">
              Installation Folder: {installDir}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {confirmingReset ? (
              <div className="inline-flex items-center gap-1.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg px-2.5 py-1 text-xs">
                <span className="text-red-700 dark:text-red-300 font-medium">Clear license?</span>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleResetExistingLicense}
                  className="px-2 py-0.5 rounded bg-red-700 hover:bg-red-800 text-white font-semibold"
                >
                  {resetting ? 'Resetting...' : 'Yes, Reset'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Uninstall / Reset Existing Version
              </button>
            )}

            {step > 1 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStep) : prev));
                }}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}

            {step < 4 ? (
              <button
                type="button"
                disabled={loading || activating}
                onClick={handleAdvanceStep}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-blue-800 disabled:opacity-60 text-white whitespace-nowrap"
              >
                {activating
                  ? 'Confirming License...'
                  : step === 1
                    ? 'Next: License Agreement'
                    : step === 2
                      ? 'Next: License Confirmation'
                      : 'Confirm & Continue to Install'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-700 text-white whitespace-nowrap"
              >
                Finish Wizard
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
