import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  Download,
  RefreshCw,
  Search,
  Ban,
  RotateCcw,
  Cpu,
  Building2,
  Sun,
  Moon,
  ArrowLeft,
  LogOut,
  FileSpreadsheet,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Network,
  Users,
  Banknote,
  Globe,
  UserPlus,
  Trash2,
  Save,
  Lock,
  Layers,
  ShoppingBag,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api';
import type { UserProfile } from '../types';
import { AuthShieldWordmark, PoweredByKaylixFooter } from './BrandIdentity';
import type { HardwareIdentityInfo, LocalPcFraudLockInfo } from './HardwareFraudLockScreen';

type CommercialPlanCode = 'TRAL' | 'BASC' | 'STND' | 'PROF' | 'ENTR';

interface PlanSpec {
  code: CommercialPlanCode;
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
  updatedBy?: string;
  updatedAt?: string;
}

interface IssuedLicense {
  id: number;
  license_key: string;
  hq_network_id: string;
  plan_code: CommercialPlanCode;
  plan_name: string;
  duration_days: number;
  is_perpetual: number;
  hardware_id: string;
  business_name: string;
  contact_name: string;
  phone: string;
  email: string;
  branch_city: string;
  max_branches: number;
  max_gates: number;
  max_members: number;
  notes: string;
  signature_hash: string;
  status: 'issued' | 'activated' | 'revoked' | 'expired';
  issued_by: string;
  issued_at: string;
  expires_at: string | null;
  activated_at: string | null;
  activated_hardware_id: string;
}

interface FraudBlockRecord {
  id: number;
  incident_code: string;
  blocked_hardware_id: string;
  blocked_motherboard_serial: string;
  blocked_system_uuid: string;
  blocked_hostname: string;
  blocked_ip: string;
  attempted_license_key: string;
  registered_hardware_id: string;
  registered_business_name: string;
  fraud_reason: string;
  status: 'blocked' | 'lifted';
  detected_at: string;
  resolved_by: string;
  resolved_at: string | null;
  resolution_notes: string;
}

interface AssignedGeneratorStaff {
  id: number;
  user_id: number | null;
  full_name: string;
  email: string;
  staff_code: string;
  role_label: string;
  can_issue: number;
  can_verify: number;
  can_revoke: number;
  can_view_fraud: number;
  max_plan_code: CommercialPlanCode;
  active: number;
  assigned_by: string;
  created_at: string;
}

interface EligibleUserOption {
  id: number;
  full_name: string;
  email: string;
  role_code: string;
  role_name: string;
}

interface ProductOrderInquiry {
  id: number;
  order_code: string;
  product_name: string;
  plan_code: string;
  billing_cycle: string;
  quoted_price_ngn: number;
  organization_name: string;
  contact_name: string;
  phone: string;
  email: string;
  facility_type: string;
  city: string;
  notes: string;
  status: string;
  created_at: string;
}

interface GeneratorAccessPolicy {
  allowed: boolean;
  isAdmin: boolean;
  canIssue: boolean;
  canVerify: boolean;
  canRevoke: boolean;
  canViewFraud: boolean;
  canEditPricing: boolean;
  canAssignStaff: boolean;
  maxPlanCode: CommercialPlanCode;
  staffProfile: AssignedGeneratorStaff | null;
}

interface SummaryPayload {
  appVersion: string;
  publisher: {
    name: string;
    phone: string;
    url: string;
  };
  access?: GeneratorAccessPolicy;
  currentHardwareId: string;
  hardwareIdentity?: HardwareIdentityInfo;
  registryUrl?: string;
  fraudLock?: LocalPcFraudLockInfo | null;
  fraudBlocks?: FraudBlockRecord[];
  assignedStaff?: AssignedGeneratorStaff[];
  eligibleUsers?: EligibleUserOption[];
  recentOrders?: ProductOrderInquiry[];
  plans: PlanSpec[];
  stats: {
    totalIssued: number;
    activatedCount: number;
    readyCount: number;
    proEnterpriseCount: number;
    revokedCount: number;
    expiredCount: number;
    blockedFraudPcsCount?: number;
    assignedStaffCount?: number;
    pendingOrdersCount?: number;
  };
  licenses: IssuedLicense[];
}

interface VerifyResponse {
  verdict:
    | 'valid'
    | 'revoked'
    | 'expired'
    | 'hardware_mismatch'
    | 'signature_valid_unregistered'
    | 'invalid';
  cryptoValid: boolean;
  planCode: CommercialPlanCode | null;
  tenureCode?: string | null;
  keyFormat?: '5-chunk' | '4-chunk' | null;
  boundMode?: 'hardware' | 'universal' | null;
  message: string;
  record: IssuedLicense | null;
}

interface LicenseGeneratorWebappProps {
  standalone?: boolean;
  portalMode?: 'admin' | 'staff';
  user?: UserProfile;
  darkMode?: boolean;
  onToggleTheme?: () => void;
  onExitStandalone?: () => void;
  onLogout?: () => void;
  onNavigateRoute?: (path: string) => void;
}

const DURATION_PRESETS: Array<{ label: string; days: number; perpetual?: boolean }> = [
  { label: '14 Days (Trial)', days: 14 },
  { label: '30 Days (Monthly)', days: 30 },
  { label: '90 Days (Quarterly)', days: 90 },
  { label: '180 Days (6 Months)', days: 180 },
  { label: '365 Days (1 Year)', days: 365 },
  { label: '730 Days (2 Years)', days: 730 },
  { label: 'Perpetual / Lifetime', days: 0, perpetual: true },
];

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return 'Lifetime';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildActivationMessage(lic: IssuedLicense, appVersion: string): string {
  return [
    `KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO v${appVersion} — COMMERCIAL LICENSE CERTIFICATE`,
    `====================================================================`,
    `Client / Gym Name : ${lic.business_name}`,
    lic.contact_name ? `Director / Contact: ${lic.contact_name}` : null,
    lic.branch_city ? `Branch / City     : ${lic.branch_city}` : null,
    `Plan Tier         : ${lic.plan_name}`,
    `License Key       : ${lic.license_key}`,
    lic.hq_network_id ? `HQ Network ID     : ${lic.hq_network_id}` : null,
    `Hardware Binding  : ${lic.hardware_id || 'Universal (Any PC)'}`,
    `Validity          : ${lic.is_perpetual ? 'Lifetime / Perpetual' : `Expires ${formatDateShort(lic.expires_at)} (${lic.duration_days} days)`}`,
    `Issued By         : Kaylix Technologies (+2348060395329 | http://kaylixtechnologies.onrender.com)`,
    `Signature Hash    : ${lic.signature_hash.slice(0, 24).toUpperCase()}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export const LicenseGeneratorWebapp: React.FC<LicenseGeneratorWebappProps> = ({
  standalone = false,
  portalMode = 'admin',
  user,
  darkMode = false,
  onToggleTheme,
  onExitStandalone,
  onLogout,
  onNavigateRoute,
}) => {
  const [data, setData] = useState<SummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'generator' | 'validator' | 'antifraud' | 'pricing' | 'staff' | 'orders'
  >('generator');

  // Generator form state
  const [planCode, setPlanCode] = useState<CommercialPlanCode>('PROF');
  const [durationDays, setDurationDays] = useState<number>(365);
  const [isPerpetual, setIsPerpetual] = useState<boolean>(false);
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [hardwareId, setHardwareId] = useState('');
  const [generateHqNetworkId, setGenerateHqNetworkId] = useState(true);
  const [batchCount, setBatchCount] = useState(1);
  const [notes, setNotes] = useState('');
  const [generating, setGenerating] = useState(false);
  const [latestGenerated, setLatestGenerated] = useState<IssuedLicense[]>([]);

  // Live Verifier state
  const [verifyKey, setVerifyKey] = useState('');
  const [verifyHwId, setVerifyHwId] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyResponse | null>(null);

  // Anti-fraud registry state
  const [registryUrlInput, setRegistryUrlInput] = useState('');
  const [savingRegistryUrl, setSavingRegistryUrl] = useState(false);
  const [liftingBlockId, setLiftingBlockId] = useState<number | null>(null);
  const [simulatingFraud, setSimulatingFraud] = useState(false);

  // Admin Plan Price Editor state
  const [priceDrafts, setPriceDrafts] = useState<
    Record<
      string,
      {
        monthlyPriceNgn: string;
        yearlyPriceNgn: string;
        lifetimePriceNgn: string;
        capacitySummary: string;
        maxBranches: string;
        maxGatesLabel: string;
        maxMembersLabel: string;
      }
    >
  >({});
  const [savingPlanCode, setSavingPlanCode] = useState<string | null>(null);

  // Admin Staff Assignment state
  const [assignMode, setAssignMode] = useState<'existing' | 'new'>('existing');
  const [selectedExistingUserId, setSelectedExistingUserId] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffRoleLabel, setNewStaffRoleLabel] = useState('License Desk Officer');
  const [newStaffMaxPlan, setNewStaffMaxPlan] = useState<CommercialPlanCode>('PROF');
  const [newStaffCanRevoke, setNewStaffCanRevoke] = useState(false);
  const [assigningStaff, setAssigningStaff] = useState(false);

  // Registry filters
  const [searchQuery, setSearchQuery] = useState('');
  const [planFilter, setPlanFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (planFilter !== 'ALL') params.set('planCode', planFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const query = params.toString();
      const res = await apiRequest<SummaryPayload>(
        `/api/license-generator/summary${query ? `?${query}` : ''}`
      );
      setData(res);
      setRegistryUrlInput(res.registryUrl || '');
      const drafts: typeof priceDrafts = {};
      for (const p of res.plans) {
        drafts[p.code] = {
          monthlyPriceNgn: String(p.monthlyPriceNgn ?? 0),
          yearlyPriceNgn: String(p.yearlyPriceNgn ?? 0),
          lifetimePriceNgn: String(p.lifetimePriceNgn ?? 0),
          capacitySummary: p.capacitySummary,
          maxBranches: String(p.maxBranches),
          maxGatesLabel: String(p.maxGates),
          maxMembersLabel: String(p.maxMembers),
        };
      }
      setPriceDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load license generator registry.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, planFilter, statusFilter]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  async function handleSaveRegistryUrl(e: React.FormEvent) {
    e.preventDefault();
    setSavingRegistryUrl(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ saved: boolean; registryUrl: string }>(
        '/api/license-generator/registry-url',
        {
          method: 'PATCH',
          body: { registryUrl: registryUrlInput.trim() },
        }
      );
      setNotice(
        res.registryUrl
          ? `Central License Registry Website saved: ${res.registryUrl}`
          : 'Central License Registry reset to local authoritative server mode.'
      );
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save License Registry URL.');
    } finally {
      setSavingRegistryUrl(false);
    }
  }

  async function handleLiftFraudBlock(blockId: number) {
    setLiftingBlockId(blockId);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/license-generator/fraud-blocks/${blockId}/lift`, {
        method: 'POST',
        body: { notes: 'Verified and lifted by Director Admin via License Portal.' },
      });
      setNotice(`Anti-fraud PC block #${blockId} has been lifted.`);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to lift fraud block.');
    } finally {
      setLiftingBlockId(null);
    }
  }

  async function handleSimulateFraudCheck() {
    const boundKey = data?.licenses.find((l) => l.hardware_id || l.activated_hardware_id);
    if (!boundKey) {
      setError(
        'Issue at least one Hardware-Locked license key first (with a Client PC Hardware ID) to simulate an unauthorized cloned PC.'
      );
      return;
    }
    setSimulatingFraud(true);
    setError(null);
    setNotice(null);
    try {
      const fakeHw = `SYS-HW-CLONE-${Math.floor(1000 + Math.random() * 9000)}`;
      const resp = await fetch('/api/license-registry/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          licenseKey: boundKey.license_key,
          hardwareId: fakeHw,
          motherboardSerial: `MB-CLONE-${Math.floor(10000 + Math.random() * 89999)}`,
          hostname: 'UNAUTHORIZED-CLONE-PC',
        }),
      });
      const json = (await resp.json()) as { message?: string; blockPc?: boolean };
      if (resp.status === 423 && json.blockPc) {
        setNotice(
          `Anti-Fraud Shield Verified (HTTP 423): Unauthorized PC ${fakeHw} was blocked immediately while original PC ${boundKey.hardware_id || boundKey.activated_hardware_id} remains unaffected.`
        );
      } else {
        setNotice(json.message || 'Registry validation completed.');
      }
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fraud simulation failed.');
    } finally {
      setSimulatingFraud(false);
    }
  }

  async function handleSavePlanPrice(code: CommercialPlanCode) {
    const draft = priceDrafts[code];
    if (!draft) return;
    setSavingPlanCode(code);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/license-generator/plans/${code}`, {
        method: 'PATCH',
        body: {
          monthlyPriceNgn: Number(draft.monthlyPriceNgn) || 0,
          yearlyPriceNgn: Number(draft.yearlyPriceNgn) || 0,
          lifetimePriceNgn: Number(draft.lifetimePriceNgn) || 0,
          capacitySummary: draft.capacitySummary,
          maxBranches: Number(draft.maxBranches) || 1,
          maxGatesLabel: draft.maxGatesLabel,
          maxMembersLabel: draft.maxMembersLabel,
        },
      });
      setNotice(
        `Updated ${code} pricing and capacity across /page-kaylixsoft-authshield-5262, Staff Desk, and Setup Wizard.`
      );
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save plan pricing.');
    } finally {
      setSavingPlanCode(null);
    }
  }

  async function handleAssignStaffSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAssigningStaff(true);
    setError(null);
    setNotice(null);
    try {
      const payload =
        assignMode === 'existing'
          ? {
              userId: Number(selectedExistingUserId),
              roleLabel: newStaffRoleLabel,
              maxPlanCode: newStaffMaxPlan,
              canRevoke: newStaffCanRevoke,
            }
          : {
              fullName: newStaffName,
              email: newStaffEmail,
              password: newStaffPassword,
              roleLabel: newStaffRoleLabel,
              maxPlanCode: newStaffMaxPlan,
              canRevoke: newStaffCanRevoke,
            };
      await apiRequest('/api/license-generator/staff', {
        method: 'POST',
        body: payload,
      });
      setNotice('Staff member assigned to /page-kaylixsoft-authshield-5262/staff successfully.');
      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffPassword('');
      setSelectedExistingUserId('');
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign staff member.');
    } finally {
      setAssigningStaff(false);
    }
  }

  async function handleToggleAssignedStaff(st: AssignedGeneratorStaff, patch: Record<string, unknown>) {
    setError(null);
    try {
      await apiRequest(`/api/license-generator/staff/${st.id}`, {
        method: 'PATCH',
        body: patch,
      });
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update staff permissions.');
    }
  }

  async function handleRemoveAssignedStaff(id: number) {
    setError(null);
    try {
      await apiRequest(`/api/license-generator/staff/${id}`, { method: 'DELETE' });
      setNotice('Staff assignment removed from License Generator Desk.');
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove staff assignment.');
    }
  }

  function handleSelectPlan(code: CommercialPlanCode) {
    setPlanCode(code);
    if (code === 'TRAL') {
      setDurationDays(14);
      setIsPerpetual(false);
      setGenerateHqNetworkId(false);
    } else if (code === 'PROF' || code === 'ENTR') {
      if (durationDays === 14) setDurationDays(365);
      setGenerateHqNetworkId(true);
    } else {
      if (durationDays === 14) setDurationDays(365);
      setGenerateHqNetworkId(false);
    }
  }

  function handleSelectDurationPreset(preset: { days: number; perpetual?: boolean }) {
    if (preset.perpetual) {
      setIsPerpetual(true);
      setDurationDays(0);
    } else {
      setIsPerpetual(false);
      setDurationDays(preset.days);
    }
  }

  async function handleCopyText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      setNotice('Copy blocked by browser clipboard permissions. Select the key text directly.');
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        generated: boolean;
        count: number;
        licenses: IssuedLicense[];
      }>('/api/license-generator/generate', {
        method: 'POST',
        body: {
          planCode,
          durationDays,
          isPerpetual,
          businessName,
          contactName,
          phone,
          email,
          branchCity,
          hardwareId,
          generateHqNetworkId,
          batchCount,
          notes,
        },
      });
      setLatestGenerated(res.licenses);
      if (res.licenses[0]) {
        setVerifyKey(res.licenses[0].license_key);
        setVerifyHwId(res.licenses[0].hardware_id || '');
      }
      setNotice(
        `Issued ${res.count} cryptographic HMAC-SHA256 ${planCode} commercial license key${
          res.count > 1 ? 's' : ''
        } for ${businessName}.`
      );
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate license key.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleVerify(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!verifyKey.trim()) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await apiRequest<VerifyResponse>('/api/license-generator/verify', {
        method: 'POST',
        body: {
          licenseKey: verifyKey.trim(),
          hardwareId: verifyHwId.trim(),
        },
      });
      setVerifyResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify license key.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleToggleStatus(lic: IssuedLicense) {
    const nextStatus = lic.status === 'revoked' ? 'issued' : 'revoked';
    setTogglingId(lic.id);
    setError(null);
    try {
      await apiRequest(`/api/license-generator/${lic.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setNotice(
        nextStatus === 'revoked'
          ? `Revoked license key ${lic.license_key}. It is now blocked from activation.`
          : `Reactivated license key ${lic.license_key}.`
      );
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update license status.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDownloadCertificate(lic: IssuedLicense) {
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/license-generator/${lic.id}/certificate`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download license certificate.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AuthShield-License-${lic.license_key}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download license.json.');
    }
  }

  async function handleDownloadOfflineKeygen() {
    setError(null);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/license-generator/standalone-html', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          (errBody as { error?: string }).error || 'Unable to download offline personal keygen.'
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'KaylixSoft_AuthShield_License_Generator.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(
        'Downloaded private offline keygen (gen_file/KaylixSoft_AuthShield_License_Generator.html). Keep this file strictly private for issuing customer keys.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download offline keygen.');
    }
  }

  function handleExportCsv() {
    if (!data?.licenses.length) return;
    const escapeCell = (val: unknown) => {
      const raw = String(val ?? '');
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = [
      'License Key',
      'HQ Network ID',
      'Plan Code',
      'Plan Name',
      'Business Name',
      'Contact Name',
      'Phone',
      'Email',
      'Branch City',
      'Hardware ID',
      'Status',
      'Issued At',
      'Expires At',
      'Issued By',
    ];
    const rows = data.licenses.map((l) => [
      l.license_key,
      l.hq_network_id,
      l.plan_code,
      l.plan_name,
      l.business_name,
      l.contact_name,
      l.phone,
      l.email,
      l.branch_city,
      l.hardware_id || 'UNIVERSAL',
      l.status.toUpperCase(),
      l.issued_at,
      l.is_perpetual ? 'LIFETIME' : l.expires_at || '',
      l.issued_by,
    ]);
    const csv = [header, ...rows].map((r) => r.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KaylixSoft-AuthShield-Issued-Licenses-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const selectedPlanSpec = data?.plans.find((p) => p.code === planCode) ?? null;
  const isEffectiveAdmin = Boolean(data?.access?.isAdmin) && portalMode !== 'staff';

  const content = (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]">
        <div className="bg-[#0B2A6F] border-b-2 border-[#F97316] px-6 py-4 text-white flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[#F97316] shrink-0" />
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight">
                {portalMode === 'staff'
                  ? 'KaylixSoft AuthShield — Staff License Generator Desk'
                  : 'KaylixSoft AuthShield — Admin License Generator & Pricing Portal'}
              </h1>
              <span className="font-mono text-[11px] text-orange-300">
                HMAC-SHA256 · v{data?.appVersion || '3.3.1'} ·{' '}
                {portalMode === 'staff' ? '/staff' : '/admin'}
              </span>
            </div>
            <p className="text-xs text-blue-100/90 max-w-3xl">
              {portalMode === 'staff'
                ? `Assigned Staff Desk (Max Plan Tier: ${data?.access?.maxPlanCode || 'PROF'}). Issue hardware-locked keys, verify signatures, and inspect client deployment orders.`
                : 'Generate cryptographically signed, motherboard-bound license keys, manage 5 commercial plan prices, assign generator staff, and enforce anti-fraud PC blocking.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-right text-[11px] font-mono text-blue-100">
              <div>PC HWID: {data?.currentHardwareId || 'SYS-HW-...'}</div>
              <div className="text-orange-300">
                MB: {data?.hardwareIdentity?.motherboardSerial || 'Detecting...'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadOfflineKeygen}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#F97316] hover:bg-orange-600 text-white whitespace-nowrap shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Offline Keygen (gen_file)
            </button>
            <button
              type="button"
              onClick={loadSummary}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/15"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Workspace Tab Bar */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('generator')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'generator'
                  ? 'bg-[#F97316] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              5-Chunk Key Generator
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('validator')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'validator'
                  ? 'bg-[#0B2A6F] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Key Signature Validator
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('antifraud')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'antifraud'
                  ? 'bg-red-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Anti-Fraud Shield ({data?.stats.blockedFraudPcsCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pricing')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'pricing'
                  ? 'bg-[#F97316] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              {isEffectiveAdmin ? 'Edit 5 Plan Prices' : '5 Commercial Plans'}
            </button>
            {isEffectiveAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('staff')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  activeTab === 'staff'
                    ? 'bg-[#1D4ED8] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Assign Staff ({data?.stats.assignedStaffCount ?? 0})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'orders'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Client Orders ({data?.recentOrders?.length ?? 0})
            </button>
          </div>

          {onNavigateRoute && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <button
                type="button"
                onClick={() =>
                  onNavigateRoute(
                    portalMode === 'staff'
                      ? '/page-kaylixsoft-authshield-5262/admin'
                      : '/page-kaylixsoft-authshield-5262/staff'
                  )
                }
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              >
                Switch to {portalMode === 'staff' ? '/admin' : '/staff'} Portal
              </button>
              <button
                type="button"
                onClick={() => onNavigateRoute('/page-kaylixsoft-authshield-5262')}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              >
                Product Webpage
              </button>
              <button
                type="button"
                onClick={() => onNavigateRoute('/software-erp')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800"
              >
                <Layers className="w-3 h-3" />
                6-Product Suite
              </button>
            </div>
          )}
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Keys Issued
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {data?.stats.totalIssued ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {data?.stats.readyCount ?? 0} ready for activation
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Activated Installations
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {data?.stats.activatedCount ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Verified via Setup Wizard Step 3
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pro &amp; Enterprise Keys
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1D4ED8] dark:text-[#60A5FA]">
              {data?.stats.proEnterpriseCount ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Multi-branch HQ capable</div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Revoked / Expired
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F97316]">
              {(data?.stats.revokedCount ?? 0) + (data?.stats.expiredCount ?? 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {data?.stats.revokedCount ?? 0} revoked · {data?.stats.expiredCount ?? 0} expired
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* DEDICATED TAB: KEY SIGNATURE VALIDATOR (5-Chunk & Legacy Inspector) */}
      {activeTab === 'validator' && (
        <section className="max-w-3xl mx-auto bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5 shadow-xs">
          <div className="space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider font-bold text-emerald-700 dark:text-emerald-400">
              KAYLIXSOFT AUTHSHIELD · CHECKSUM &amp; PREFIX INSPECTOR
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white">
              KaylixSoft AuthShield — License Key Signature Validator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Verify any 5-chunk KaylixSoft AuthShield license key (<code>TRAL</code>,{' '}
              <code>BASC</code>, <code>STND</code>, <code>PROF</code>, <code>ENTR</code>) or legacy
              4-chunk key to inspect its embedded edition, validity duration, turnstile gate quota,
              PC hardware binding, and cryptographic HMAC-SHA256 signature status.
            </p>
          </div>

          <form onSubmit={handleVerify} className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={verifyKey}
                onChange={(e) => setVerifyKey(e.target.value.toUpperCase())}
                placeholder="e.g. PROF-8F4K9-2M7P3-1Y-A7F1 or ENTR-9B41D-5F72A-LF-9E41"
                className="flex-1 px-4 py-3 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <button
                type="submit"
                disabled={verifying || !verifyKey.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-bold rounded-xl bg-[#0B1535] hover:bg-[#132455] disabled:opacity-50 text-white whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                {verifying ? 'Verifying...' : 'Verify Signature'}
              </button>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Client PC Hardware / Motherboard ID (Optional — verifies hardware-locked binding)
              </label>
              <input
                type="text"
                value={verifyHwId}
                onChange={(e) => setVerifyHwId(e.target.value.toUpperCase())}
                placeholder="Leave blank for universal check or enter SYS-HW-XXXX-XXXX"
                className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </form>

          {/* Quick Inspector Keys (Prefers live issued keys, falls back to 5-chunk format samples) */}
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Quick Inspect Keys:
            </div>
            <div className="flex flex-wrap gap-2">
              {(data?.licenses.length
                ? data.licenses.slice(0, 5).map((l) => ({
                    key: l.license_key,
                    hw: l.hardware_id || '',
                  }))
                : [
                    { key: 'TRAL-7C91A-1B01D-14D-3F20', hw: '' },
                    { key: 'BASC-4D12E-2A03F-1Y-8B12', hw: '' },
                    { key: 'STND-8F3A2-9C14B-1Y-7C49', hw: '' },
                    { key: 'PROF-8F4K9-2M7P3-1Y-3B6R', hw: '' },
                    { key: 'ENTR-9B41D-5F72A-LF-9E41', hw: '' },
                  ]
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setVerifyKey(item.key);
                    setVerifyHwId(item.hw);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-[#0B2A6F] text-[11px] font-mono text-slate-700 dark:text-slate-200"
                >
                  {item.key}
                </button>
              ))}
            </div>
          </div>

          {verifyResult && (
            <div
              className={`p-4 rounded-xl border text-xs space-y-2 ${
                verifyResult.verdict === 'valid'
                  ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                  : verifyResult.verdict === 'signature_valid_unregistered'
                    ? 'border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                    : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                <span className="inline-flex items-center gap-1.5 uppercase tracking-wide">
                  {verifyResult.verdict === 'valid' ? (
                    <ShieldCheck className="w-4 h-4" />
                  ) : (
                    <ShieldAlert className="w-4 h-4" />
                  )}
                  Verdict: {verifyResult.verdict.replace(/_/g, ' ')}
                </span>
                <span className="font-mono text-[11px]">
                  {verifyResult.keyFormat ? `${verifyResult.keyFormat.toUpperCase()} · ` : ''}
                  Crypto: {verifyResult.cryptoValid ? 'VALID' : 'FAILED'}
                </span>
              </div>
              <p className="leading-relaxed">{verifyResult.message}</p>
              {(verifyResult.record || verifyResult.planCode) && (
                <div className="pt-2 border-t border-current/15 grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                  <div>Edition: {verifyResult.record?.plan_code || verifyResult.planCode}</div>
                  <div>Tenure: {verifyResult.tenureCode || (verifyResult.record?.is_perpetual ? 'LF' : `${verifyResult.record?.duration_days ?? 365}D`)}</div>
                  <div>
                    Client: {verifyResult.record?.business_name || 'Unregistered / Sample'}
                  </div>
                  <div>
                    Binding: {verifyResult.record?.hardware_id || verifyResult.boundMode || 'Universal'}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: ANTI-FRAUD PC MOTHERBOARD SHIELD & BLOCKED PCS */}
      {activeTab === 'antifraud' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-5 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
              <div className="relative h-36 bg-[#071535]">
                <img
                  src="/src/assets/images/authshield_hardware_shield_1795983131434.jpg"
                  alt="PC Motherboard Hardware Anti-Fraud Shield"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#09122B] via-[#09122B]/40 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4 flex items-center gap-2 text-sm font-bold text-white">
                  <Cpu className="w-4 h-4 text-[#F97316]" />
                  Detected PC Hardware &amp; Motherboard Identity
                </div>
              </div>
              <div className="p-5">
                <div className="space-y-2 text-xs font-mono bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
                  <div>
                    <span className="text-slate-500">Hardware ID: </span>
                    <span className="font-bold text-[#0B2A6F] dark:text-blue-400">
                      {data?.hardwareIdentity?.hardwareId || data?.currentHardwareId}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Motherboard Serial: </span>
                    <span className="text-slate-900 dark:text-slate-100">
                      {data?.hardwareIdentity?.motherboardSerial || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">System UUID: </span>
                    <span className="text-slate-900 dark:text-slate-100 break-all">
                      {data?.hardwareIdentity?.systemUuid || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Board / Host: </span>
                    <span className="text-slate-700 dark:text-slate-300">
                      {data?.hardwareIdentity?.motherboardModel || 'System Board'} ·{' '}
                      {data?.hardwareIdentity?.hostname || 'localhost'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Detection Source: </span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {data?.hardwareIdentity?.detectionSource || 'Hardware Fingerprint'}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="lg:col-span-7 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Globe className="w-4 h-4 text-[#1D4ED8]" />
                  Central License Website Registry Comparison
                </div>
                <button
                  type="button"
                  onClick={handleSimulateFraudCheck}
                  disabled={simulatingFraud}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {simulatingFraud ? 'Testing...' : 'Simulate Unauthorized PC Fraud Test'}
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Installed AuthShield PCs compare their active license + motherboard hardware ID
                against this central website endpoint (<code>/api/license-registry/validate</code>).
                If a registered license is reused on a different motherboard ID, the latest
                offending PC is blocked immediately (HTTP 423) while the original authorized PC
                keeps running.
              </p>
              {isEffectiveAdmin && (
                <form onSubmit={handleSaveRegistryUrl} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={registryUrlInput}
                    onChange={(e) => setRegistryUrlInput(e.target.value)}
                    placeholder="https://kaylixtechnologies.onrender.com (leave blank for local registry)"
                    className="flex-1 min-w-[240px] px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={savingRegistryUrl}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B2A6F] hover:bg-blue-900 text-white text-xs font-semibold disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingRegistryUrl ? 'Saving...' : 'Save Registry URL'}
                  </button>
                </form>
              )}
            </section>
          </div>

          {/* Blocked PCs Registry Table */}
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-red-600" />
                  Blocked Offending PCs (Hardware Mismatch Fraud Incidents)
                </h2>
                <p className="text-xs text-slate-500">
                  Every unauthorized PC blocked for attempting to reuse a registered license key.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Incident</th>
                    <th className="py-2 px-3">Blocked PC HWID &amp; Motherboard</th>
                    <th className="py-2 px-3">Attempted Key</th>
                    <th className="py-2 px-3">Authorized PC HWID</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {!data?.fraudBlocks?.length ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No unauthorized PC fraud blocks recorded. All verified installations match
                        their registered hardware IDs.
                      </td>
                    </tr>
                  ) : (
                    data.fraudBlocks.map((fb) => (
                      <tr key={fb.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 dark:text-white">
                          <div>{fb.incident_code}</div>
                          <div className="text-[10px] text-slate-500">
                            {new Date(fb.detected_at).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          <div className="font-bold text-red-600 dark:text-red-400">
                            {fb.blocked_hardware_id}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            MB: {fb.blocked_motherboard_serial || 'N/A'} · {fb.blocked_hostname}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold">
                          {fb.attempted_license_key}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-emerald-700 dark:text-emerald-400">
                          <div>{fb.registered_hardware_id}</div>
                          <div className="text-[10px] text-slate-500">
                            {fb.registered_business_name}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 uppercase font-bold text-[11px]">
                          <span
                            className={
                              fb.status === 'blocked'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }
                          >
                            {fb.status}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          {fb.status === 'blocked' && isEffectiveAdmin ? (
                            <button
                              type="button"
                              disabled={liftingBlockId === fb.id}
                              onClick={() => handleLiftFraudBlock(fb.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-semibold"
                            >
                              {liftingBlockId === fb.id ? 'Lifting...' : 'Lift Block'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {fb.resolved_by ? `Lifted by ${fb.resolved_by}` : 'Locked'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: 5 COMMERCIAL PLANS & ADMIN PRICE EDITOR */}
      {activeTab === 'pricing' && (
        <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Banknote className="w-4 h-4 text-[#F97316]" />
                5 Available Commercial Plans &amp; Capacities{' '}
                {isEffectiveAdmin ? '(Admin Live Price Editor)' : '(Current Published Rates)'}
              </h2>
              <p className="text-xs text-slate-500">
                {isEffectiveAdmin
                  ? 'Changes saved here immediately update /page-kaylixsoft-authshield-5262, /software-erp, /page-kaylixsoft-authshield-5262/staff, and the Setup Wizard.'
                  : 'Published commercial Naira rates configured by the Director Admin.'}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {(data?.plans ?? []).map((p) => {
              const draft = priceDrafts[p.code];
              return (
                <div
                  key={p.code}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/70 dark:bg-slate-900/40 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#F97316] mr-2">
                        {p.code}
                      </span>
                      <span className="font-display font-bold text-sm text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      <span className="ml-3 text-xs font-mono text-[#1D4ED8] dark:text-blue-400">
                        {p.pricingSummary}
                      </span>
                    </div>
                    {isEffectiveAdmin && (
                      <button
                        type="button"
                        disabled={savingPlanCode === p.code}
                        onClick={() => handleSavePlanPrice(p.code)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0B2A6F] hover:bg-blue-900 text-white text-xs font-semibold disabled:opacity-60"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingPlanCode === p.code ? 'Saving...' : `Save ${p.code} Price`}
                      </button>
                    )}
                  </div>

                  {isEffectiveAdmin && draft ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Monthly (₦)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.monthlyPriceNgn}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], monthlyPriceNgn: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Yearly (₦)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.yearlyPriceNgn}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], yearlyPriceNgn: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Lifetime (₦)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.lifetimePriceNgn}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], lifetimePriceNgn: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Max Branches
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={draft.maxBranches}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], maxBranches: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Turnstile Gates
                        </label>
                        <input
                          type="text"
                          value={draft.maxGatesLabel}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], maxGatesLabel: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Members Limit
                        </label>
                        <input
                          type="text"
                          value={draft.maxMembersLabel}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], maxMembersLabel: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-2 lg:col-span-6">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">
                          Capacity &amp; Feature Description
                        </label>
                        <input
                          type="text"
                          value={draft.capacitySummary}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [p.code]: { ...prev[p.code], capacitySummary: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{p.capacitySummary}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 4: ADMIN — ASSIGN STAFF(S) FOR /page-kaylixsoft-authshield-5262/staff */}
      {activeTab === 'staff' && isEffectiveAdmin && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <section className="xl:col-span-5 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <UserPlus className="w-4 h-4 text-[#F97316]" />
              Assign Staff to /page-kaylixsoft-authshield-5262/staff
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setAssignMode('existing')}
                className={`px-3 py-1.5 rounded-md font-semibold ${
                  assignMode === 'existing'
                    ? 'bg-[#0B2A6F] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Existing Staff User
              </button>
              <button
                type="button"
                onClick={() => setAssignMode('new')}
                className={`px-3 py-1.5 rounded-md font-semibold ${
                  assignMode === 'new'
                    ? 'bg-[#0B2A6F] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Create New Staff Login
              </button>
            </div>

            <form onSubmit={handleAssignStaffSubmit} className="space-y-3 text-xs">
              {assignMode === 'existing' ? (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Select Staff Account *
                  </label>
                  <select
                    required
                    value={selectedExistingUserId}
                    onChange={(e) => setSelectedExistingUserId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Choose an existing staff account...</option>
                    {(data?.eligibleUsers ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.email}) — {u.role_name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Staff Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={newStaffName}
                      onChange={(e) => setNewStaffName(e.target.value)}
                      placeholder="e.g. Samuel Okonkwo"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Staff Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={newStaffEmail}
                      onChange={(e) => setNewStaffEmail(e.target.value)}
                      placeholder="licensing.desk@kaylixsoft.com"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Initial Password (min 6 chars) *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newStaffPassword}
                      onChange={(e) => setNewStaffPassword(e.target.value)}
                      placeholder="Set staff login password"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Desk Title
                  </label>
                  <input
                    type="text"
                    value={newStaffRoleLabel}
                    onChange={(e) => setNewStaffRoleLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Max Plan Tier Allowed
                  </label>
                  <select
                    value={newStaffMaxPlan}
                    onChange={(e) => setNewStaffMaxPlan(e.target.value as CommercialPlanCode)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  >
                    <option value="TRAL">TRAL (Trial only)</option>
                    <option value="BASC">BASC (Up to Basic)</option>
                    <option value="STND">STND (Up to Standard)</option>
                    <option value="PROF">PROF (Up to Professional)</option>
                    <option value="ENTR">ENTR (All 5 Plans)</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={newStaffCanRevoke}
                  onChange={(e) => setNewStaffCanRevoke(e.target.checked)}
                />
                Allow this staff member to Revoke / Reactivate issued keys
              </label>

              <button
                type="submit"
                disabled={assigningStaff}
                className="w-full py-2.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white font-bold transition-colors disabled:opacity-60"
              >
                {assigningStaff ? 'Assigning Staff...' : 'Assign Staff to Generator Portal'}
              </button>
            </form>
          </section>

          <section className="xl:col-span-7 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Assigned Generator Staff Roster
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Staff Member</th>
                    <th className="py-2 px-3">Max Tier</th>
                    <th className="py-2 px-3">Privileges</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 pl-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {(data?.assignedStaff ?? []).map((st) => (
                    <tr key={st.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {st.full_name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {st.email} · {st.staff_code}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-[#F97316]">
                        {st.max_plan_code}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                        {[
                          st.can_issue ? 'Issue' : null,
                          st.can_verify ? 'Verify' : null,
                          st.can_revoke ? 'Revoke' : null,
                          st.can_view_fraud ? 'Fraud View' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </td>
                      <td className="py-2.5 px-3 font-semibold">
                        <button
                          type="button"
                          onClick={() => handleToggleAssignedStaff(st, { active: !st.active })}
                          className={
                            st.active
                              ? 'text-emerald-600 dark:text-emerald-400 underline'
                              : 'text-slate-400 underline'
                          }
                        >
                          {st.active ? 'Active' : 'Suspended'}
                        </button>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveAssignedStaff(st.id)}
                          title="Remove staff assignment"
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: CLIENT DEPLOYMENT ORDERS FROM PRODUCT WEBPAGE */}
      {activeTab === 'orders' && (
        <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-emerald-600" />
            Incoming Client Registration &amp; Deployment Orders
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="py-2 pr-3">Order Ref</th>
                  <th className="py-2 px-3">Organization &amp; Contact</th>
                  <th className="py-2 px-3">Plan &amp; Quote</th>
                  <th className="py-2 px-3">Facility / City</th>
                  <th className="py-2 pl-3 text-right">Quick Fill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {!data?.recentOrders?.length ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No client deployment orders submitted yet from /page-kaylixsoft-authshield-5262.
                    </td>
                  </tr>
                ) : (
                  data.recentOrders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B2A6F] dark:text-blue-400">
                        <div>{ord.order_code}</div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(ord.created_at).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ord.organization_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ord.contact_name} · {ord.phone} · {ord.email}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        <span className="font-bold text-[#F97316]">{ord.plan_code}</span> ·{' '}
                        {ord.billing_cycle}
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          ₦{Number(ord.quoted_price_ngn || 0).toLocaleString('en-NG')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {ord.facility_type} · {ord.city || 'Nigeria'}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setBusinessName(ord.organization_name);
                            setContactName(ord.contact_name);
                            setPhone(ord.phone);
                            setEmail(ord.email);
                            setBranchCity(ord.city);
                            if (
                              ['TRAL', 'BASC', 'STND', 'PROF', 'ENTR'].includes(ord.plan_code)
                            ) {
                              handleSelectPlan(ord.plan_code as CommercialPlanCode);
                            }
                            setActiveTab('generator');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#0B2A6F] hover:bg-blue-900 text-white text-xs font-semibold"
                        >
                          Issue Key
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 1: Main 12-Col Workspace: Generator (7) + Verifier & Latest Certificate (5) */}
      {activeTab === 'generator' && (
      <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: License Generator Form */}
        <section className="xl:col-span-7 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F97316]" />
                Issue New Commercial License Key
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Choose plan tier, validity, and optional client PC Hardware ID from Setup Wizard
                Step 1.
              </p>
            </div>
          </div>

          <form onSubmit={handleGenerate} className="space-y-4">
            {/* Commercial Plan Tier Picker */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                1. Commercial License Plan Tier
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                {(data?.plans ?? []).map((plan) => {
                  const selected = planCode === plan.code;
                  return (
                    <button
                      key={plan.code}
                      type="button"
                      onClick={() => handleSelectPlan(plan.code)}
                      className={`text-left p-2.5 rounded-lg border transition-colors ${
                        selected
                          ? 'border-[#1D4ED8] bg-blue-50/80 dark:bg-blue-950/40 ring-1 ring-[#1D4ED8]'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[#F97316]">
                          {plan.code}
                        </span>
                        <span className="text-[10px] text-slate-500">{plan.maxBranches}B</span>
                      </div>
                      <div className="text-xs font-semibold mt-0.5 truncate">{plan.tierLabel}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {plan.maxGates === 'Unlimited' ? 'Unl. Gates' : `${plan.maxGates} Gates`}
                      </div>
                    </button>
                  );
                })}
              </div>
              {selectedPlanSpec && (
                <div className="mt-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {selectedPlanSpec.capacitySummary}
                  </span>
                  <span className="font-mono text-[#1D4ED8] dark:text-[#60A5FA] font-semibold">
                    {selectedPlanSpec.pricingSummary}
                  </span>
                </div>
              )}
            </div>

            {/* Validity & Batch Row */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  2. License Validity Term
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DURATION_PRESETS.filter((p) => (planCode === 'TRAL' ? p.days === 14 : true)).map(
                    (preset) => {
                      const active = preset.perpetual
                        ? isPerpetual
                        : !isPerpetual && durationDays === preset.days;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => handleSelectDurationPreset(preset)}
                          className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                            active
                              ? 'bg-[#0A0A0A] dark:bg-[#1D4ED8] text-white border-transparent'
                              : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Custom Days
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  disabled={isPerpetual || planCode === 'TRAL'}
                  value={isPerpetual ? 0 : durationDays}
                  onChange={(e) => setDurationDays(Number(e.target.value) || 365)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Batch Qty
                </label>
                <input
                  type="number"
                  min={1}
                  max={25}
                  disabled={Boolean(hardwareId.trim())}
                  value={hardwareId.trim() ? 1 : batchCount}
                  onChange={(e) => setBatchCount(Math.max(1, Math.min(25, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50"
                />
              </div>
            </div>

            {/* Client & Gym Registration Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Gym / Fitness Center Business Name *
                </label>
                <input
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Apex Athletic Club Lagos"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Director / Owner Full Name
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="e.g. Dr. Chinedu Okafor"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Phone / WhatsApp
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+2348060395329"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Client Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="director@clientgym.com"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Branch City / Location
                </label>
                <input
                  type="text"
                  value={branchCity}
                  onChange={(e) => setBranchCity(e.target.value)}
                  placeholder="e.g. Victoria Island, Lagos"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Target PC Hardware ID (Optional Lock)
                  </label>
                  {data?.currentHardwareId && (
                    <button
                      type="button"
                      onClick={() => {
                        setHardwareId(data.currentHardwareId);
                        setBatchCount(1);
                      }}
                      className="text-[11px] font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                    >
                      Use This PC
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={hardwareId}
                  onChange={(e) => setHardwareId(e.target.value.toUpperCase())}
                  placeholder="Leave blank for Universal or enter SYS-HW-XXXX-XXXX"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-1">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateHqNetworkId}
                  onChange={(e) => setGenerateHqNetworkId(e.target.checked)}
                  className="rounded border-slate-300 text-[#1D4ED8] focus:ring-[#1D4ED8]"
                />
                <span className="font-medium">
                  Generate Multi-Branch HQ Master Network ID (KXS-HQ-...)
                </span>
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Internal billing / invoice note (optional)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#F97316]" />
                {hardwareId.trim()
                  ? `Hardware-Locked Key for ${hardwareId.trim()}`
                  : `Universal Key · Generates ${batchCount} signed key${batchCount > 1 ? 's' : ''}`}
              </div>
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#F97316] hover:bg-orange-600 disabled:opacity-60 text-white shadow-xs"
              >
                <KeyRound className="w-4 h-4" />
                {generating
                  ? 'Signing Cryptographic 5-Chunk Key...'
                  : 'Generate Cryptographic 5-Chunk License Key'}
              </button>
            </div>
          </form>
        </section>

        {/* Right: Signed Activation Certificate (Always Visible) + Live Key Verifier */}
        <div className="xl:col-span-5 space-y-6">
          <section className="rounded-2xl border border-slate-800 bg-[#0B1535] text-white p-5 space-y-4 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                SIGNED ACTIVATION CERTIFICATE
              </div>
              <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-950/60 text-emerald-300">
                KAYLIX_MASTER_2026
              </span>
            </div>

            {latestGenerated.length === 0 ? (
              <div className="py-8 px-4 text-center space-y-2 border border-dashed border-white/15 rounded-xl bg-white/[0.02]">
                <KeyRound className="w-6 h-6 text-[#F97316] mx-auto opacity-80" />
                <p className="text-xs text-slate-300 leading-relaxed max-w-xs mx-auto">
                  Fill in the target Gym / Fitness Center details on the left and click{' '}
                  <strong className="text-white">Generate Cryptographic 5-Chunk License Key</strong>{' '}
                  to mint a signed activation code (e.g.{' '}
                  <span className="font-mono text-orange-300">PROF-8F4K9-2M7P3-1Y-A7F1</span>).
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                {latestGenerated.map((lic) => (
                  <div
                    key={lic.id}
                    className="rounded-lg bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{lic.business_name}</span>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-[#60A5FA]">
                        {lic.plan_code}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-slate-950 text-white font-mono text-sm tracking-wider">
                      <span className="select-all truncate">{lic.license_key}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyText(`key-${lic.id}`, lic.license_key)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-white/10 hover:bg-white/20 shrink-0"
                      >
                        {copiedId === `key-${lic.id}` ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>

                    {lic.hq_network_id && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-100 dark:bg-slate-900 text-xs font-mono">
                        <span className="text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                          <Network className="w-3.5 h-3.5 text-[#1D4ED8]" />
                          HQ ID: <strong>{lic.hq_network_id}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(`hq-${lic.id}`, lic.hq_network_id)}
                          className="text-[11px] text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                        >
                          {copiedId === `hq-${lic.id}` ? 'Copied' : 'Copy HQ ID'}
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        HW: <span className="font-mono">{lic.hardware_id || 'Universal'}</span> ·{' '}
                        {lic.is_perpetual
                          ? 'Lifetime'
                          : `Expires ${formatDateShort(lic.expires_at)}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(
                              `cert-${lic.id}`,
                              buildActivationMessage(lic, data?.appVersion || '3.3.1')
                            )
                          }
                          className="text-[#1D4ED8] dark:text-[#60A5FA] font-medium hover:underline"
                        >
                          {copiedId === `cert-${lic.id}` ? 'Copied Certificate' : 'Copy Certificate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadCertificate(lic)}
                          className="inline-flex items-center gap-1 font-medium text-[#EA580C] hover:underline"
                        >
                          <Download className="w-3 h-3" />
                          license.json
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Live Cryptographic Key Verifier */}
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
                Verify &amp; Decode 5-Chunk License Key
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Validate HMAC-SHA256 cryptographic signature, hardware lock, expiry, and revocation
                status before supporting a client installation.
              </p>
            </div>

            <form onSubmit={handleVerify} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  License Key or HQ Master Network ID
                </label>
                <input
                  type="text"
                  value={verifyKey}
                  onChange={(e) => setVerifyKey(e.target.value.toUpperCase())}
                  placeholder="e.g. PROF-8F4K9-2M7P3-1Y-A7F1 or KXS-HQ-..."
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Client PC Hardware ID (Optional)
                </label>
                <input
                  type="text"
                  value={verifyHwId}
                  onChange={(e) => setVerifyHwId(e.target.value.toUpperCase())}
                  placeholder="SYS-HW-XXXX-XXXX"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={verifying || !verifyKey.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1D4ED8] hover:bg-blue-800 disabled:opacity-50 text-white"
              >
                <ShieldCheck className="w-4 h-4" />
                {verifying ? 'Verifying Signature...' : 'Verify Signature & Registry Standing'}
              </button>
            </form>

            {verifyResult && (
              <div
                className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                  verifyResult.verdict === 'valid'
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : verifyResult.verdict === 'signature_valid_unregistered'
                      ? 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                      : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                }`}
              >
                <div className="font-semibold flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 uppercase tracking-wide text-[11px]">
                    {verifyResult.verdict === 'valid' ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <ShieldAlert className="w-4 h-4" />
                    )}
                    Verdict: {verifyResult.verdict.replace(/_/g, ' ')}
                  </span>
                  <span className="font-mono text-[11px]">
                    Crypto: {verifyResult.cryptoValid ? 'VALID' : 'FAILED'}
                  </span>
                </div>
                <p>{verifyResult.message}</p>
                {verifyResult.record && (
                  <div className="pt-1.5 border-t border-current/15 grid grid-cols-2 gap-1 text-[11px] font-mono">
                    <div>Client: {verifyResult.record.business_name}</div>
                    <div>Plan: {verifyResult.record.plan_code}</div>
                    <div>Status: {verifyResult.record.status.toUpperCase()}</div>
                    <div>
                      Expiry:{' '}
                      {verifyResult.record.is_perpetual
                        ? 'Lifetime'
                        : formatDateShort(verifyResult.record.expires_at)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Issued Commercial License Registry Table */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA]" />
              Issued Commercial License Registry
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All generated keys are logged in SQLite and enforced during Setup Wizard activation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search key, gym, email, HWID..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-56"
              />
            </div>
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">All Plans</option>
              <option value="TRAL">TRAL</option>
              <option value="BASC">BASC</option>
              <option value="STND">STND</option>
              <option value="PROF">PROF</option>
              <option value="ENTR">ENTR</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">All Statuses</option>
              <option value="issued">Issued (Ready)</option>
              <option value="activated">Activated</option>
              <option value="revoked">Revoked</option>
              <option value="expired">Expired</option>
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!data?.licenses.length}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">License Key &amp; HQ ID</th>
                <th className="py-2.5 px-3 font-medium">Plan</th>
                <th className="py-2.5 px-3 font-medium">Client / Gym Center</th>
                <th className="py-2.5 px-3 font-medium">Hardware Lock</th>
                <th className="py-2.5 px-3 font-medium">Validity</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {!data?.licenses.length ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    No commercial license keys issued yet. Use the form above to generate your first
                    signed AuthShield license key.
                  </td>
                </tr>
              ) : (
                data.licenses.map((lic) => (
                  <tr key={lic.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                    <td className="py-2.5 pr-3 font-mono">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {lic.license_key}
                      </div>
                      {lic.hq_network_id && (
                        <div className="text-[10px] text-[#1D4ED8] dark:text-[#60A5FA]">
                          HQ: {lic.hq_network_id}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono font-bold text-[#F97316]">{lic.plan_code}</span>
                      <div className="text-[10px] text-slate-500">
                        {lic.max_branches}B · {lic.max_gates >= 9999 ? 'Unl' : lic.max_gates}G
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {lic.business_name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {[lic.contact_name, lic.branch_city, lic.email].filter(Boolean).join(' · ') ||
                          'Direct Issue'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                      {lic.hardware_id ? (
                        <span className="text-slate-800 dark:text-slate-200">{lic.hardware_id}</span>
                      ) : (
                        <span className="text-slate-500">Universal</span>
                      )}
                      {lic.activated_hardware_id && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          Active: {lic.activated_hardware_id}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                      <div>
                        {lic.is_perpetual ? 'Lifetime' : formatDateShort(lic.expires_at)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Issued {formatDateShort(lic.issued_at)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wide ${
                          lic.status === 'activated'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : lic.status === 'revoked'
                              ? 'text-red-600 dark:text-red-400'
                              : lic.status === 'expired'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-[#1D4ED8] dark:text-[#60A5FA]'
                        }`}
                      >
                        {lic.status}
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyText(`row-${lic.id}`, lic.license_key)}
                          title="Copy License Key"
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {copiedId === `row-${lic.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadCertificate(lic)}
                          title="Download license.json"
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[#1D4ED8] dark:text-[#60A5FA]"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={togglingId === lic.id}
                          onClick={() => handleToggleStatus(lic)}
                          title={lic.status === 'revoked' ? 'Reactivate Key' : 'Revoke Key'}
                          className={`p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 ${
                            lic.status === 'revoked' ? 'text-emerald-600' : 'text-red-600'
                          }`}
                        >
                          {lic.status === 'revoked' ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <Ban className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      </div>
      )}
    </div>
  );

  if (!standalone) {
    return content;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] px-5 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <AuthShieldWordmark variant="topbar" />
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
          <span className="hidden sm:inline text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
            {portalMode === 'staff'
              ? 'Staff License Generator (/page-kaylixsoft-authshield-5262/staff)'
              : 'Admin License Generator (/page-kaylixsoft-authshield-5262/admin)'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {user && (
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 mr-1">
              {user.fullName} ({user.roleName})
            </span>
          )}
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          )}
          {onExitStandalone && (
            <button
              type="button"
              onClick={onExitStandalone}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Main Console
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#0A0A0A] hover:bg-slate-800 text-white whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto p-5 lg:p-8">{content}</main>
      <PoweredByKaylixFooter variant="navy" />
    </div>
  );
};
