import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Globe,
  RefreshCw,
  Laptop,
  Smartphone,
  Plus,
  X,
  Lock,
  CheckCircle2,
  Terminal,
  Download,
  HardDriveDownload,
  ShieldCheck,
  FileCode2,
  Package,
  FolderArchive,
  SlidersHorizontal,
  KeyRound,
  FolderCheck,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api';
import { formatDualAmount, type DisplayCurrency } from '../lib/currency';
import type { GymLocation, MultiLocationReportSite, SyncDevice } from '../types';
import { CommercialSetupWizardModal } from './CommercialSetupWizardModal';

interface InstallerPrerequisite {
  id: string;
  name: string;
  version: string;
  purpose: string;
  windowsSource: string;
  unixSource: string;
  required: boolean;
}

interface InstallerPlatformInfo {
  id: 'windows_exe' | 'commercial_bundle' | 'windows' | 'unix' | 'inno_script';
  label: string;
  filename: string;
  defaultInstallDir: string;
  description: string;
}

interface MyAppBuildArtifact {
  name: string;
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

interface Pe32ValidationInfo {
  valid: boolean;
  architecture: string;
  subsystem: string;
  checksumStored: string;
  checksumComputed: string;
  checksumMatch: boolean;
  hasUacManifest: boolean;
  overlayZipValid: boolean;
}

interface InstallerManifest {
  appVersion: string;
  organizationName: string;
  hardwareId?: string;
  activeLicense?: {
    plan_code: string;
    plan_name: string;
    license_key: string;
    business_name: string;
  } | null;
  hasCompiledDist: boolean;
  myAppFolder?: {
    exists: boolean;
    folderPath: string;
    finalAppExists?: boolean;
    builtAt: string | null;
    pe32Validation?: Pe32ValidationInfo | null;
    artifacts: MyAppBuildArtifact[];
  };
  prerequisites: InstallerPrerequisite[];
  platforms: InstallerPlatformInfo[];
}

interface InstallerReceipt {
  filename: string;
  platform: 'windows_exe' | 'commercial_bundle' | 'windows' | 'unix' | 'inno_script';
  sha256: string;
  sizeBytes: number;
  bundledFiles: number;
  pe32Valid?: boolean;
  pe32Checksum?: string | null;
  downloadedAt: string;
}

interface MethodReportRow {
  method: string;
  total: number;
  granted: number;
  denied: number;
  avgLatencyMs: number;
}

interface ExpirationForecast {
  atRiskCount: number;
  revenueAtRiskNgn: number;
  revenueAtRiskCents: number;
  members: Array<{
    id: number;
    full_name: string;
    plan_name: string;
    location_name: string;
    status: string;
    daysRemaining: number;
  }>;
}

interface MultiSiteSyncPanelProps {
  canManageTunnels: boolean;
  canTriggerSync: boolean;
  currency: DisplayCurrency;
  onDataChanged: () => void;
  onOpenLicenseGenerator?: () => void;
}

export const MultiSiteSyncPanel: React.FC<MultiSiteSyncPanelProps> = ({
  canManageTunnels,
  canTriggerSync,
  currency,
  onDataChanged,
  onOpenLicenseGenerator,
}) => {
  const [locations, setLocations] = useState<GymLocation[]>([]);
  const [reportSites, setReportSites] = useState<MultiLocationReportSite[]>([]);
  const [methodSummary, setMethodSummary] = useState<MethodReportRow[]>([]);
  const [expForecast, setExpForecast] = useState<ExpirationForecast | null>(null);
  const [scopeMode, setScopeMode] = useState<string>('GLOBAL_DIRECTOR');
  const [devices, setDevices] = useState<SyncDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [showAddSite, setShowAddSite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Chicago, IL');
  const [address, setAddress] = useState('');
  const [ngrokUrl, setNgrokUrl] = useState('https://kxs-northshore-gate.ngrok.app');
  const [activeGates, setActiveGates] = useState(4);

  const [showAddDevice, setShowAddDevice] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [devicePlatform, setDevicePlatform] = useState<SyncDevice['platform']>('Windows 11');
  const [deviceLocId, setDeviceLocId] = useState<number>(1);
  const [ngrokConfigLoc, setNgrokConfigLoc] = useState<GymLocation | null>(null);

  // Commercial One-File Installer state
  const [installerManifest, setInstallerManifest] = useState<InstallerManifest | null>(null);
  const [showSetupWizard, setShowSetupWizard] = useState(false);
  const [instLicenseTier, setInstLicenseTier] = useState<
    'Trial' | 'Basic' | 'Standard' | 'Professional' | 'Enterprise'
  >('Professional');
  const [instPort, setInstPort] = useState<number>(3000);
  const [instWindowsDir, setInstWindowsDir] = useState<string>(
    'C:\\Program Files\\KaylixSoft\\AuthShield'
  );
  const [instUnixDir, setInstUnixDir] = useState<string>('/opt/kaylixsoft/authshield');
  const [instIncludeNgrok, setInstIncludeNgrok] = useState<boolean>(true);
  const [instIncludeKiosk, setInstIncludeKiosk] = useState<boolean>(true);
  const [downloadingPlatform, setDownloadingPlatform] = useState<
    'windows_exe' | 'commercial_bundle' | 'windows' | 'unix' | 'inno_script' | null
  >(null);
  const [buildingMyApp, setBuildingMyApp] = useState(false);
  const [installerReceipt, setInstallerReceipt] = useState<InstallerReceipt | null>(null);
  const [installerError, setInstallerError] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [locRes, devRes, repRes, methRes, expRes, manifestRes] = await Promise.all([
        apiRequest<{ locations: GymLocation[] }>('/api/locations'),
        apiRequest<{ devices: SyncDevice[] }>('/api/sync/devices'),
        apiRequest<{ scopeMode: string; sites: MultiLocationReportSite[] }>(
          '/api/reports/multi-location'
        ).catch(() => ({ scopeMode: 'RESTRICTED', sites: [] })),
        apiRequest<{ byMethod: MethodReportRow[] }>('/api/reports/attendance-summary').catch(() => ({
          byMethod: [],
        })),
        apiRequest<ExpirationForecast>('/api/reports/expirations').catch(() => null),
        apiRequest<InstallerManifest>('/api/installer/manifest').catch(() => null),
      ]);
      setLocations(locRes.locations);
      setDevices(devRes.devices);
      setReportSites(repRes.sites);
      setScopeMode(repRes.scopeMode);
      setMethodSummary(methRes.byMethod);
      setExpForecast(expRes);
      setInstallerManifest(manifestRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load multi-site telemetry.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleAddLocation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/locations', {
        method: 'POST',
        body: { code, name, city, address, ngrokUrl, activeGates },
      });
      setCode('');
      setName('');
      setAddress('');
      setShowAddSite(false);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add ngrok location.');
    }
  }

  async function toggleTunnelStatus(loc: GymLocation) {
    const nextStatus = loc.tunnel_status === 'online' ? 'degraded' : 'online';
    try {
      await apiRequest(`/api/locations/${loc.id}/tunnel`, {
        method: 'PATCH',
        body: { tunnelStatus: nextStatus },
      });
      await loadAll();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update tunnel.');
    }
  }

  async function handleTriggerSync() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ syncedAt: string }>('/api/sync/trigger', { method: 'POST' });
      setNotice(
        `Encrypted cloud snapshot synced to all Windows 10/11, macOS, Android, and iOS nodes at ${new Date(
          res.syncedAt
        ).toLocaleTimeString()}.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cloud sync requires Director permission.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleEnrollDevice(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/sync/devices', {
        method: 'POST',
        body: { deviceName, platform: devicePlatform, locationId: deviceLocId },
      });
      setDeviceName('');
      setShowAddDevice(false);
      setNotice(`Enrolled encrypted sync node (${devicePlatform}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enroll sync device.');
    }
  }

  async function handleToggleDeviceSync(device: SyncDevice) {
    const nextStatus = device.sync_status === 'offline' ? 'synced' : 'offline';
    try {
      await apiRequest(`/api/sync/devices/${device.id}`, {
        method: 'PATCH',
        body: { syncStatus: nextStatus },
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update device status.');
    }
  }

  async function handleDownloadCommercialInstaller(
    platform: 'windows_exe' | 'commercial_bundle' | 'windows' | 'unix' | 'inno_script'
  ) {
    setDownloadingPlatform(platform);
    setInstallerError(null);
    try {
      const token = getAuthToken();
      const targetInstallDir = platform === 'unix' ? instUnixDir : instWindowsDir;
      const res = await fetch('/api/installer/download', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          platform,
          licenseTier: instLicenseTier,
          port: instPort,
          installDir: targetInstallDir,
          includeNgrok: instIncludeNgrok,
          includeKioskShortcut: instIncludeKiosk,
        }),
      });

      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(
          (errPayload as { error?: string }).error ||
            `Installer generation failed (HTTP ${res.status}).`
        );
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const fallbackExt =
        platform === 'windows_exe'
          ? 'exe'
          : platform === 'commercial_bundle'
            ? 'zip'
            : platform === 'windows'
              ? 'cmd'
              : platform === 'unix'
                ? 'sh'
                : 'iss';
      const filename =
        match?.[1] ||
        (platform === 'windows_exe'
          ? 'KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe'
          : `KAYLIXSOFT_AUTHSHIELD_GYMNASTIC_PRO_${installerManifest?.appVersion || '3.3.1'}.${fallbackExt}`);

      const sha256 = res.headers.get('X-AuthShield-SHA256') || 'computed-server-side';
      const bundledFiles = Number(res.headers.get('X-AuthShield-Bundled-Files') || '0');
      const pe32Valid = res.headers.get('X-AuthShield-PE32-Valid') === 'true';
      const pe32Checksum = res.headers.get('X-AuthShield-PE32-Checksum');

      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);

      setInstallerReceipt({
        filename,
        platform,
        sha256,
        sizeBytes: blob.size,
        bundledFiles,
        pe32Valid,
        pe32Checksum,
        downloadedAt: new Date().toLocaleTimeString(),
      });
    } catch (err) {
      setInstallerError(
        err instanceof Error ? err.message : 'Unable to build commercial one-file setup.'
      );
    } finally {
      setDownloadingPlatform(null);
    }
  }

  async function handleBuildMyAppFolder() {
    setBuildingMyApp(true);
    setInstallerError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        built: boolean;
        result: { folderPath: string; artifacts: MyAppBuildArtifact[]; builtAt: string };
      }>('/api/installer/build-myapp', {
        method: 'POST',
        body: {
          licenseTier: instLicenseTier,
          port: instPort,
          installDir: instWindowsDir,
          includeNgrok: instIncludeNgrok,
          includeKioskShortcut: instIncludeKiosk,
        },
      });
      setNotice(
        `Built PE32+ validated KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe & Readme.txt into /final_app and ${res.result.artifacts.length} commercial artifacts into /${res.result.folderPath}.`
      );
      await loadAll();
    } catch (err) {
      setInstallerError(
        err instanceof Error ? err.message : 'Unable to build commercial setup into MyApp folder.'
      );
    } finally {
      setBuildingMyApp(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Commercial One-File Setup & Distribution Center */}
      {installerManifest && (
        <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <HardDriveDownload className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <h2 className="font-display text-lg font-semibold">
                  Commercial One-File Setup & Distribution
                </h2>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  v{installerManifest.appVersion}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-3xl">
                Build and download a single self-extracting commercial installer for blank client
                PCs. During installation, missing runtimes and tools (Visual C++ Redistributable,
                Node.js 22 LTS, npm packages, Kiosk browser, and optional ngrok v3 agent) are
                detected and downloaded automatically over HTTPS, with fresh local encryption keys
                and clean uninstaller registration.
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <div className="flex flex-wrap items-center justify-end gap-2">
                {onOpenLicenseGenerator && (
                  <button
                    type="button"
                    onClick={onOpenLicenseGenerator}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0A] hover:bg-slate-800 text-white whitespace-nowrap shadow-xs"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#F97316]" />
                    License Generator Webapp
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSetupWizard(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#F97316] hover:bg-orange-600 text-white whitespace-nowrap shadow-xs"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Launch 4-Step Commercial Setup Wizard
                </button>
              </div>
              <div className="text-right text-[11px] font-mono text-slate-500 dark:text-slate-400 space-y-0.5">
                <div>
                  HW ID: {installerManifest.hardwareId || 'SYS-HW-READY'} ·{' '}
                  {installerManifest.activeLicense
                    ? `License: ${installerManifest.activeLicense.plan_code} (${installerManifest.activeLicense.license_key})`
                    : `Org: ${installerManifest.organizationName}`}
                </div>
                <div>
                  Production UI Bundle:{' '}
                  <span
                    className={
                      installerManifest.hasCompiledDist
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-amber-700 dark:text-amber-400 font-semibold'
                    }
                  >
                    {installerManifest.hasCompiledDist
                      ? 'Pre-compiled (dist/ included)'
                      : 'Will build on target PC'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Installer Configuration Parameters */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Commercial License Tier
              </label>
              <select
                value={instLicenseTier}
                onChange={(e) =>
                  setInstLicenseTier(
                    e.target.value as
                      | 'Trial'
                      | 'Basic'
                      | 'Standard'
                      | 'Professional'
                      | 'Enterprise'
                  )
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="Trial">Free Trial (14-Day Evaluation)</option>
                <option value="Basic">Basic (2 Gates · 300 Members)</option>
                <option value="Standard">Standard (6 Gates · 1,500 Members)</option>
                <option value="Professional">Professional (Up to 4 Branches)</option>
                <option value="Enterprise">Enterprise (Up to 10+ Branches)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Local Service Port
              </label>
              <input
                type="number"
                min={1024}
                max={65535}
                value={instPort}
                onChange={(e) => setInstPort(Number(e.target.value) || 3000)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Windows Target Directory
              </label>
              <input
                type="text"
                value={instWindowsDir}
                onChange={(e) => setInstWindowsDir(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                macOS / Linux Directory
              </label>
              <input
                type="text"
                value={instUnixDir}
                onChange={(e) => setInstUnixDir(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={instIncludeNgrok}
                  onChange={(e) => setInstIncludeNgrok(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Auto-download ngrok v3 remote monitoring agent if missing</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={instIncludeKiosk}
                  onChange={(e) => setInstIncludeKiosk(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Create Full-Screen Entrance Kiosk &amp; /staff Portal shortcuts</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPlatform !== null}
                onClick={() => handleDownloadCommercialInstaller('windows_exe')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-blue-800 disabled:opacity-60 text-white whitespace-nowrap shadow-xs"
              >
                <Download className="w-3.5 h-3.5 text-[#F97316]" />
                {downloadingPlatform === 'windows_exe'
                  ? 'Building PE32+ Setup.exe...'
                  : 'KaylixSoft_AuthShieldTM_PRO_3.1.4-Setup.exe'}
              </button>
              <button
                type="button"
                disabled={downloadingPlatform !== null}
                onClick={() => handleDownloadCommercialInstaller('commercial_bundle')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0A0A0A] hover:bg-slate-800 disabled:opacity-60 text-white whitespace-nowrap"
              >
                <FolderArchive className="w-3.5 h-3.5 text-[#F97316]" />
                {downloadingPlatform === 'commercial_bundle'
                  ? 'Packaging final_app ZIP...'
                  : 'final_app Package (.zip)'}
              </button>
              <button
                type="button"
                disabled={buildingMyApp || downloadingPlatform !== null}
                onClick={handleBuildMyAppFolder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white whitespace-nowrap"
              >
                <FolderCheck className="w-3.5 h-3.5" />
                {buildingMyApp ? 'Rebuilding /final_app & /MyApp...' : 'Rebuild /final_app & /MyApp'}
              </button>
              <button
                type="button"
                disabled={downloadingPlatform !== null}
                onClick={() => handleDownloadCommercialInstaller('unix')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Package className="w-3.5 h-3.5" />
                {downloadingPlatform === 'unix'
                  ? 'Packaging...'
                  : 'macOS / Linux (.sh)'}
              </button>
              <button
                type="button"
                disabled={downloadingPlatform !== null}
                onClick={() => handleDownloadCommercialInstaller('inno_script')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                {downloadingPlatform === 'inno_script'
                  ? 'Exporting...'
                  : 'Inno Setup 6 (.iss)'}
              </button>
            </div>
          </div>

          {installerError && (
            <div className="p-3 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
              {installerError}
            </div>
          )}

          {installerReceipt && (
            <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  Commercial Package Ready: {installerReceipt.filename}
                </span>
                <span className="font-mono text-[11px] tabular-nums">
                  {(installerReceipt.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                  {installerReceipt.bundledFiles} embedded files · {installerReceipt.downloadedAt}
                </span>
              </div>
              <div className="font-mono text-[11px] break-all text-emerald-800 dark:text-emerald-300">
                SHA-256: {installerReceipt.sha256}
                {installerReceipt.pe32Valid && installerReceipt.pe32Checksum
                  ? ` · PE32+ Integrity PASSED (Checksum ${installerReceipt.pe32Checksum})`
                  : ''}
              </div>
              <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
                Copy this single file onto any Windows 10/11 client PC and run it. No local `.env`
                secrets, database records, or private `gen_file/` keygen tools are included—the
                installer generates fresh cryptographic keys and downloads all missing software
                automatically.
              </p>
            </div>
          )}

          {/* Built /final_app & /MyApp Folder Artifact Overview */}
          {installerManifest.myAppFolder?.exists && (
            <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-blue-900 dark:text-blue-200 inline-flex items-center gap-1.5">
                  <FolderCheck className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                  Ready in Workspace Folders: <span className="font-mono">/final_app</span> &amp;{' '}
                  <span className="font-mono">/MyApp</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {installerManifest.myAppFolder.artifacts.length} files · Built{' '}
                  {installerManifest.myAppFolder.builtAt
                    ? new Date(installerManifest.myAppFolder.builtAt).toLocaleString()
                    : 'ready'}
                </span>
              </div>
              {installerManifest.myAppFolder.pe32Validation?.valid && (
                <div className="px-2.5 py-1.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-mono text-emerald-800 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    PE32+ Integrity Validated ({installerManifest.myAppFolder.pe32Validation.architecture} ·{' '}
                    {installerManifest.myAppFolder.pe32Validation.subsystem})
                  </span>
                  <span>
                    Checksum {installerManifest.myAppFolder.pe32Validation.checksumStored} · UAC
                    Admin Manifest · SFX ZIP Verified
                  </span>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {installerManifest.myAppFolder.artifacts.map((art) => (
                  <div
                    key={art.name}
                    className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-[11px] font-mono flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {art.relativePath}
                    </span>
                    <span className="text-slate-500 shrink-0">
                      {(art.sizeBytes / 1024).toFixed(1)} KB
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Auto-Downloaded Prerequisites Matrix */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Software & Runtimes Auto-Downloaded If Missing on Target PC
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                CLI Distribution Build: npm run build:installer
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Component</th>
                    <th className="py-2 px-3 font-medium">Target Version</th>
                    <th className="py-2 px-3 font-medium">Official HTTPS Download Source</th>
                    <th className="py-2 pl-3 text-right font-medium">Policy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {installerManifest.prerequisites.map((reqItem) => (
                    <tr key={reqItem.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                      <td className="py-2 pr-3">
                        <div className="font-semibold">{reqItem.name}</div>
                        <div className="text-[11px] text-slate-500">{reqItem.purpose}</div>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                        {reqItem.version}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 break-all">
                        {reqItem.windowsSource}
                      </td>
                      <td className="py-2 pl-3 text-right whitespace-nowrap font-medium">
                        {reqItem.required ? (
                          <span className="text-blue-700 dark:text-blue-400">Auto-Install</span>
                        ) : (
                          <span className="text-slate-500">
                            {instIncludeNgrok ? 'Enabled' : 'Skipped'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Manager Scoped Analytics Row */}
      {(methodSummary.length > 0 || expForecast) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold">
                Authentication Method Utilization ({scopeMode})
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                GET /api/reports/attendance-summary
              </span>
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={methodSummary.map((m) => ({
                    name: m.method.replace('_', ' '),
                    granted: m.granted,
                    denied: m.denied,
                  }))}
                  margin={{ top: 6, right: 8, left: -18, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #334155',
                      backgroundColor: '#0f172a',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="granted" name="Granted" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="denied" name="Denied" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold">
                  Subscription Expiration Risk
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  /api/reports/expirations
                </span>
              </div>
              {(() => {
                const risk = formatDualAmount(
                  expForecast?.revenueAtRiskNgn ?? 0,
                  expForecast?.revenueAtRiskCents ?? 0,
                  currency
                );
                return (
                  <div className="mt-3 space-y-1">
                    <div className="flex items-baseline gap-3">
                      <span className="font-display text-2xl font-bold tabular-nums">
                        {risk.primary}
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        ({risk.secondary})
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      recurring monthly revenue across {expForecast?.atRiskCount ?? 0} at-risk
                      accounts
                    </p>
                  </div>
                );
              })()}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {(expForecast?.members ?? []).slice(0, 3).map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="truncate">
                    <span className="font-medium">{m.full_name}</span>
                    <span className="text-slate-400 mx-1">·</span>
                    <span className="text-slate-500">{m.location_name}</span>
                  </div>
                  <span
                    className={`font-mono tabular-nums shrink-0 ${
                      m.daysRemaining < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {m.daysRemaining < 0
                      ? `${Math.abs(m.daysRemaining)}d overdue`
                      : `${m.daysRemaining}d left`}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Manager & Director Multi-Location Reporting Table */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">
              Multi-Location Remote Monitoring & Reporting (ngrok.com)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Scope Mode:{' '}
              <span className="font-mono text-slate-700 dark:text-slate-300">{scopeMode}</span> ·
              Encrypted HTTPS ngrok tunnels provide real-time director and location-manager
              oversight.
            </p>
          </div>
          {canManageTunnels && (
            <button
              type="button"
              onClick={() => setShowAddSite((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Connect ngrok Site
            </button>
          )}
        </div>

        {error && (
          <div className="p-3 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {showAddSite && canManageTunnels && (
          <form
            onSubmit={handleAddLocation}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Register Remote Gym Location Tunnel</span>
              <button type="button" onClick={() => setShowAddSite(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Site Code (e.g. KXS-NSH)"
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Facility Name"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="url"
                required
                value={ngrokUrl}
                onChange={(e) => setNgrokUrl(e.target.value)}
                placeholder="https://site.ngrok.app"
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street Address"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="number"
                min={1}
                max={24}
                value={activeGates}
                onChange={(e) => setActiveGates(Number(e.target.value))}
                placeholder="Active Gates"
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
              >
                Save Tunnel Endpoint
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Facility</th>
                <th className="py-2.5 px-3 font-medium">ngrok.com Tunnel Endpoint</th>
                <th className="py-2.5 px-3 font-medium">Tunnel Status</th>
                <th className="py-2.5 px-3 text-right font-medium">Members (Act / Overdue)</th>
                <th className="py-2.5 px-3 text-right font-medium">Entries (Grant / Deny)</th>
                <th className="py-2.5 px-3 text-right font-medium">Alerts / Maint.</th>
                {canManageTunnels && <th className="py-2.5 pl-3 text-right font-medium">Control</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading site reports...
                  </td>
                </tr>
              ) : (
                locations.map((loc) => {
                  const rep = reportSites.find((s) => s.id === loc.id);
                  return (
                    <tr
                      key={loc.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="py-3 pr-3">
                        <div className="font-semibold flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          {loc.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {loc.code} · {loc.city}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-blue-700 dark:text-blue-400">
                        <div>{loc.ngrok_url}</div>
                        <div className="text-slate-500">{loc.active_gates} turnstiles · TLS 1.3</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          className={`font-semibold capitalize ${
                            loc.tunnel_status === 'online'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {loc.tunnel_status}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-slate-500">
                          {loc.latency_ms} ms
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {rep?.activeMembers ?? '—'}
                        </span>
                        {' / '}
                        <span className="text-red-700 dark:text-red-400">
                          {rep?.overdueMembers ?? '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span>{rep?.grantedEntries ?? '—'}</span>
                        {' / '}
                        <span className="text-red-700 dark:text-red-400">
                          {rep?.deniedEntries ?? '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {rep ? `${rep.openAlerts} alerts · ${rep.maintenanceFlagged} maint` : '—'}
                      </td>
                      {canManageTunnels && (
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setNgrokConfigLoc(loc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Terminal className="w-3 h-3" /> Config
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleTunnelStatus(loc)}
                              className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {loc.tunnel_status === 'online' ? 'Simulate Lag' : 'Restore'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cross-Platform Encrypted Cloud Sync (Windows 10/11, macOS, Android, iOS) */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              Cross-Platform Encrypted Cloud Sync Nodes
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Native client synchronization across Windows 10/11 turnstile controllers, macOS
              director consoles, and Android/iOS mobile apps using AES-256-GCM + TLS 1.3.
            </p>
          </div>
          {canTriggerSync && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddDevice((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Enroll Node
              </button>
              <button
                type="button"
                onClick={handleTriggerSync}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing Nodes...' : 'Sync Encrypted Cloud'}
              </button>
            </div>
          )}
        </div>

        {showAddDevice && canTriggerSync && (
          <form
            onSubmit={handleEnrollDevice}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] font-medium mb-1">Device Hostname</label>
              <input
                type="text"
                required
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="e.g. Gate-Kiosk-Win11"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">OS Platform</label>
              <select
                value={devicePlatform}
                onChange={(e) => setDevicePlatform(e.target.value as SyncDevice['platform'])}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="Windows 11">Windows 11</option>
                <option value="Windows 10">Windows 10</option>
                <option value="macOS">macOS</option>
                <option value="Android">Android</option>
                <option value="iOS">iOS</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1">Assigned Gym Club</label>
              <select
                value={deviceLocId}
                onChange={(e) => setDeviceLocId(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              Provision Sync Node
            </button>
          </form>
        )}

        {notice && (
          <div className="p-3 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Device & Fingerprint</th>
                <th className="py-2.5 px-3 font-medium">OS Platform</th>
                <th className="py-2.5 px-3 font-medium">Location</th>
                <th className="py-2.5 px-3 font-medium">Cipher Suite</th>
                <th className="py-2.5 px-3 font-medium">Sync State</th>
                <th className="py-2.5 px-3 text-right font-medium">Last Synced</th>
                {canTriggerSync && <th className="py-2.5 pl-3 text-right font-medium">Control</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {devices.map((d) => (
                <tr
                  key={d.id}
                  className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold flex items-center gap-1.5">
                      {d.platform === 'Android' || d.platform === 'iOS' ? (
                        <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <Laptop className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      {d.device_name}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {d.device_fingerprint} · {d.app_version}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-medium whitespace-nowrap">{d.platform}</td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                    {d.location_name}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" /> {d.encryption_cipher}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span
                      className={`font-semibold capitalize ${
                        d.sync_status === 'synced'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : d.sync_status === 'offline'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {d.sync_status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                    {new Date(d.last_synced_at).toLocaleTimeString()}
                  </td>
                  {canTriggerSync && (
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleDeviceSync(d)}
                        className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {d.sync_status === 'offline' ? 'Resume Sync' : 'Pause'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ngrok.yml Secure Remote Tunnel Config Modal */}
      {ngrokConfigLoc && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold">
                  ngrok.com Remote Agent Config — {ngrokConfigLoc.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  TLS 1.3 encrypted remote director monitoring tunnel for {ngrokConfigLoc.code}.
                </p>
              </div>
              <button type="button" onClick={() => setNgrokConfigLoc(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <pre className="p-4 rounded-lg bg-slate-950 text-blue-300 font-mono text-xs overflow-x-auto leading-relaxed">
{`version: "3"
agent:
  authtoken: \${NGROK_AUTHTOKEN}
tunnels:
  authshield_${ngrokConfigLoc.code.toLowerCase()}:
    proto: http
    addr: 3000
    domain: ${ngrokConfigLoc.ngrok_url.replace('https://', '')}
    schemes: [https]
    oauth:
      provider: google
      allow_domains: [kaylixsoft.com]`}
            </pre>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setNgrokConfigLoc(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-700 text-white"
              >
                Close Config
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Commercial 4-Step Setup Wizard Modal */}
      {showSetupWizard && (
        <CommercialSetupWizardModal
          onClose={() => setShowSetupWizard(false)}
          onLicenseUpdated={() => loadAll()}
        />
      )}
    </div>
  );
};
