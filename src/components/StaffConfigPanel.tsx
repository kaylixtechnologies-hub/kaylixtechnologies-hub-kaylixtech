import React, { useEffect, useState } from 'react';
import {
  UserPlus,
  Settings,
  Building2,
  Check,
  X,
  Save,
  CreditCard,
  ShieldCheck,
  Fingerprint,
  Landmark,
  Plus,
  Power,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatNaira, formatUsd, type DisplayCurrency } from '../lib/currency';
import { FACILITY_TYPES, type RoleCode, type SubscriptionPlan } from '../types';
import { BiometricCalibrationPanel } from './BiometricCalibrationPanel';

interface StaffRow {
  id: number;
  email: string;
  full_name: string;
  status: 'active' | 'suspended';
  role_id: number;
  role_code: string;
  role_name: string;
  hierarchy_level: number;
  biometric_token: string;
  serial_key: string;
  locationScopes: Array<{ location_id: number; location_name: string; location_code: string }>;
  canEdit: boolean;
}

interface AssignableRole {
  id: number;
  code: string;
  name: string;
  description: string;
  hierarchy_level: number;
  is_system?: number;
  permissions: string[];
}

interface CreatablePermission {
  id: number;
  code: string;
  resource: string;
  action: string;
  scope_tier: string;
  description: string;
}

interface BranchConfig {
  id: number;
  code: string;
  name: string;
  city: string;
  address: string;
  active_gates: number;
  ngrok_url?: string;
  tunnel_status: 'online' | 'degraded' | 'offline' | string;
}

interface StaffConfigPanelProps {
  currency: DisplayCurrency;
  userRoleCode: RoleCode;
  onCurrencyChange: (c: DisplayCurrency) => void;
  onDataChanged: () => void;
}

export const StaffConfigPanel: React.FC<StaffConfigPanelProps> = ({
  currency,
  userRoleCode,
  onCurrencyChange,
  onDataChanged,
}) => {
  const [activeSubPanel, setActiveSubPanel] = useState<'staff_settings' | 'biometric_calibration'>(
    'staff_settings'
  );
  const [isDirector, setIsDirector] = useState(userRoleCode === 'director_admin');
  const [currentUserId, setCurrentUserId] = useState<number | null>(null);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [creatablePerms, setCreatablePerms] = useState<CreatablePermission[]>([]);
  const [locations, setLocations] = useState<BranchConfig[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add New Gym Branch Form State
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCity, setNewBranchCity] = useState('Lagos, Nigeria');
  const [newBranchAddress, setNewBranchAddress] = useState('');
  const [newBranchGates, setNewBranchGates] = useState(4);
  const [newBranchNgrok, setNewBranchNgrok] = useState('');
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [savedBranchId, setSavedBranchId] = useState<number | null>(null);

  // Add Staff / Admin Form
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('445566');
  const [roleCode, setRoleCode] = useState<string>('');
  const [selectedLocIds, setSelectedLocIds] = useState<number[]>([]);
  const [savingStaff, setSavingStaff] = useState(false);

  // Create Custom Staff Role Form (Director + Manager)
  const [showCreateRole, setShowCreateRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRolePerms, setNewRolePerms] = useState<string[]>(['members.read', 'logs.read_metadata']);
  const [savingRole, setSavingRole] = useState(false);

  // Inline Edit Staff Modal
  const [editingStaff, setEditingStaff] = useState<StaffRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'suspended'>('active');
  const [editRoleCode, setEditRoleCode] = useState<string>('');
  const [editPin, setEditPin] = useState('');
  const [editLocIds, setEditLocIds] = useState<number[]>([]);

  // Saving flags
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPlanId, setSavingPlanId] = useState<number | null>(null);
  const [savingBranchId, setSavingBranchId] = useState<number | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [staffOutcome, cfgOutcome] = await Promise.allSettled([
        apiRequest<{
          isDirector: boolean;
          currentUserId: number;
          staff: StaffRow[];
          assignableRoles: AssignableRole[];
          creatablePermissions: CreatablePermission[];
          locations: BranchConfig[];
        }>('/api/staff'),
        apiRequest<{
          isDirector: boolean;
          settings: Record<string, string>;
          plans: SubscriptionPlan[];
          locations: BranchConfig[];
        }>('/api/config'),
      ]);

      const errs: string[] = [];
      if (staffOutcome.status === 'fulfilled') {
        const staffRes = staffOutcome.value;
        setIsDirector(staffRes.isDirector || userRoleCode === 'director_admin');
        setCurrentUserId(staffRes.currentUserId);
        setStaff(staffRes.staff);
        setRoles(staffRes.assignableRoles);
        setCreatablePerms(staffRes.creatablePermissions ?? []);
        if (staffRes.assignableRoles.length > 0 && !roleCode) {
          const preferred =
            staffRes.assignableRoles.find((r) => r.code === 'location_manager') ??
            staffRes.assignableRoles.find((r) => r.code === 'front_desk_staff') ??
            staffRes.assignableRoles[0];
          setRoleCode(preferred.code);
        }
        if (staffRes.locations.length > 0 && selectedLocIds.length === 0) {
          setSelectedLocIds([staffRes.locations[0].id]);
        }
      } else {
        errs.push(
          staffOutcome.reason instanceof Error
            ? staffOutcome.reason.message
            : 'Unable to load staff accounts.'
        );
      }

      if (cfgOutcome.status === 'fulfilled') {
        const cfgRes = cfgOutcome.value;
        setIsDirector(cfgRes.isDirector || userRoleCode === 'director_admin');
        setLocations(cfgRes.locations);
        setPlans(cfgRes.plans);
        setSettings(cfgRes.settings);
      } else {
        errs.push(
          cfgOutcome.reason instanceof Error
            ? cfgOutcome.reason.message
            : 'Unable to load gym branch & bank configuration.'
        );
      }

      if (errs.length > 0) {
        setError(errs.join(' · '));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setIsDirector(userRoleCode === 'director_admin');
    loadAll();
  }, [userRoleCode]);

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (roleCode !== 'director_admin' && selectedLocIds.length === 0) {
      setError(`Please select at least one gym branch for the '${roleCode}' role.`);
      return;
    }

    setSavingStaff(true);
    try {
      const created = await apiRequest<{
        email: string;
        roleCode: string;
        roleName: string;
        permissions: string[];
      }>('/api/staff', {
        method: 'POST',
        body: {
          fullName,
          email,
          password,
          pin,
          roleCode,
          locationIds: roleCode === 'director_admin' ? [] : selectedLocIds,
        },
      });
      setFullName('');
      setEmail('');
      setPassword('');
      setPin(String(Math.floor(100000 + Math.random() * 900000)));
      setShowAddStaff(false);
      setNotice(
        `Provisioned ${created.roleName} (${created.roleCode}) for ${created.email} with ${created.permissions.length} RBAC permissions enforced.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to provision staff account.');
    } finally {
      setSavingStaff(false);
    }
  }

  function openEditStaff(row: StaffRow) {
    setEditingStaff(row);
    setEditName(row.full_name);
    setEditStatus(row.status);
    setEditRoleCode(row.role_code);
    setEditPin('');
    setEditLocIds(
      row.locationScopes.length > 0
        ? row.locationScopes.map((s) => s.location_id)
        : locations.length > 0
          ? [locations[0].id]
          : []
    );
  }

  async function handleCreateCustomRole(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newRolePerms.length === 0) {
      setError('Select at least one permission for the new staff role.');
      return;
    }
    setSavingRole(true);
    try {
      const res = await apiRequest<{ role: AssignableRole }>('/api/staff/roles', {
        method: 'POST',
        body: {
          name: newRoleName,
          description: newRoleDesc,
          permissionCodes: newRolePerms,
        },
      });
      setNewRoleName('');
      setNewRoleDesc('');
      setNewRolePerms(['members.read', 'logs.read_metadata']);
      setShowCreateRole(false);
      setRoleCode(res.role.code);
      setNotice(
        `Created custom staff role "${res.role.name}" (${res.role.code}) with ${res.role.permissions.length} permission(s). Ready to assign to staff.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create custom staff role.');
    } finally {
      setSavingRole(false);
    }
  }

  async function handleSaveStaffEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    setError(null);
    setNotice(null);

    if (editRoleCode !== 'director_admin' && editLocIds.length === 0) {
      setError(`Please assign at least one gym branch for the '${editRoleCode}' role.`);
      return;
    }

    try {
      await apiRequest(`/api/staff/${editingStaff.id}`, {
        method: 'PATCH',
        body: {
          fullName: editName,
          status: editStatus,
          roleCode: editingStaff.id !== currentUserId ? editRoleCode : undefined,
          pin: editPin || undefined,
          locationIds: editRoleCode === 'director_admin' ? undefined : editLocIds,
        },
      });
      setEditingStaff(null);
      setNotice(`Updated account details and access control for ${editName} (${editRoleCode}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update staff account.');
    }
  }

  async function handleSaveGlobalSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const payload = isDirector
        ? settings
        : {
            organization_name: settings.organization_name,
            facility_type: settings.facility_type,
            gym_center_address: settings.gym_center_address,
            gym_center_phone: settings.gym_center_phone ?? settings.support_phone,
            support_phone: settings.gym_center_phone ?? settings.support_phone,
            support_email: settings.support_email,
          };
      const res = await apiRequest<{ saved: boolean; settings?: Record<string, string> }>(
        '/api/config',
        {
          method: 'PATCH',
          body: payload,
        }
      );
      if (res.settings) {
        setSettings(res.settings);
      }
      if (isDirector && (settings.default_currency === 'NGN' || settings.default_currency === 'USD')) {
        onCurrencyChange(settings.default_currency);
      }
      setNotice('Saved Gym Center profile, contact details, and settlement configuration.');
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save system configuration.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSavePlan(plan: SubscriptionPlan) {
    setSavingPlanId(plan.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/plans/${plan.id}`, {
        method: 'PATCH',
        body: {
          name: plan.name,
          targetAudience: plan.target_audience,
          monthlyPriceNgn: plan.monthly_price_ngn,
          monthlyPriceUsd: plan.monthly_price_cents / 100,
          durationDays: plan.duration_days,
          guestPasses: plan.guest_passes,
          accessZones: plan.access_zones,
        },
      });
      setNotice(`Updated ${plan.name} plan pricing (${formatNaira(plan.monthly_price_ngn)} / ${formatUsd(plan.monthly_price_cents)}).`);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription plan.');
    } finally {
      setSavingPlanId(null);
    }
  }

  async function handleSaveBranch(branch: BranchConfig, overrideStatus?: 'online' | 'degraded' | 'offline') {
    setSavingBranchId(branch.id);
    setError(null);
    setNotice(null);
    const nextStatus = overrideStatus ?? branch.tunnel_status;
    try {
      const res = await apiRequest<{ updated: boolean; location: BranchConfig }>(
        `/api/locations/${branch.id}`,
        {
          method: 'PATCH',
          body: {
            name: branch.name,
            city: branch.city,
            address: branch.address,
            activeGates: branch.active_gates,
            tunnelStatus: nextStatus,
            ngrokUrl: branch.ngrok_url || undefined,
          },
        }
      );
      setLocations((prev) =>
        prev.map((item) => (item.id === branch.id ? { ...item, ...res.location } : item))
      );
      setSavedBranchId(branch.id);
      setTimeout(() => setSavedBranchId((curr) => (curr === branch.id ? null : curr)), 2500);
      setNotice(
        `Saved ${res.location.name} (${res.location.active_gates} gates · ${String(res.location.tunnel_status).toUpperCase()}).`
      );
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update gym branch.');
    } finally {
      setSavingBranchId(null);
    }
  }

  async function handleCreateBranch(e: React.FormEvent) {
    e.preventDefault();
    setCreatingBranch(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ location: BranchConfig }>('/api/locations', {
        method: 'POST',
        body: {
          code: newBranchCode,
          name: newBranchName,
          city: newBranchCity,
          address: newBranchAddress,
          activeGates: newBranchGates,
          ngrokUrl: newBranchNgrok.trim() || undefined,
        },
      });
      setLocations((prev) => [...prev, res.location]);
      setNewBranchCode('');
      setNewBranchName('');
      setNewBranchAddress('');
      setNewBranchGates(4);
      setNewBranchNgrok('');
      setShowAddBranch(false);
      setNotice(`Activated new gym branch "${res.location.name}" (${res.location.code}) with ${res.location.active_gates} active gates.`);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create gym branch.');
    } finally {
      setCreatingBranch(false);
    }
  }

  if (loading) {
    return (
      <div className="py-10 text-center text-xs text-slate-500">
        Loading staff accounts and facility configurations...
      </div>
    );
  }

  const selectedRole = roles.find((r) => r.code === roleCode) ?? roles[0];

  return (
    <div className="space-y-6">
      {/* Sub-Panel Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div
          role="tablist"
          aria-label="Staff and Settings sections"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubPanel === 'staff_settings'}
            onClick={() => setActiveSubPanel('staff_settings')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeSubPanel === 'staff_settings'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Staff & Facility Config
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubPanel === 'biometric_calibration'}
            onClick={() => setActiveSubPanel('biometric_calibration')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeSubPanel === 'biometric_calibration'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Fingerprint className="w-3.5 h-3.5" />
            Access Devices & Card Readers
          </button>
        </div>
      </div>

      {activeSubPanel === 'biometric_calibration' ? (
        <BiometricCalibrationPanel />
      ) : (
        <>
          {notice && (
            <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              {notice}
            </div>
          )}
          {error && (
            <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

      {/* 1. Staff & Admin Accounts */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              {isDirector ? 'Staff, Manager & Admin Accounts' : 'Branch Staff Management'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isDirector
                ? 'Create custom staff roles and onboard Director Admins, Location Managers, Accounts Officers, and Front Desk Staff.'
                : 'Create scoped roles for branch staff and onboard personnel assigned to your authorized gym branches.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateRole((v) => !v);
                setShowAddStaff(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              {showCreateRole ? 'Close Role Form' : 'Create Staff Role'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddStaff((v) => !v);
                setShowCreateRole(false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {showAddStaff
                ? 'Close Form'
                : isDirector
                  ? 'Add Staff / Admin'
                  : 'Add Branch Staff'}
            </button>
          </div>
        </div>

        {showCreateRole && (
          <form
            onSubmit={handleCreateCustomRole}
            className="p-5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div>
              <h3 className="font-display text-sm font-semibold">
                Create Custom Staff Role ({isDirector ? 'Director Scope' : 'Manager Branch Scope'})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Define a dedicated staff role (e.g., Yoga Desk Coordinator, Personal Trainer Lead,
                Evening Receptionist) and select its authorized permissions.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Role Title</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={60}
                  value={newRoleName}
                  onChange={(e) => setNewRoleName(e.target.value)}
                  placeholder="e.g. Yoga Studio Coordinator"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Role Description</label>
                <input
                  type="text"
                  maxLength={240}
                  value={newRoleDesc}
                  onChange={(e) => setNewRoleDesc(e.target.value)}
                  placeholder="Responsibilities and shift duties"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-medium">
                Authorized Permissions ({newRolePerms.length} selected)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {creatablePerms.map((perm) => {
                  const checked = newRolePerms.includes(perm.code);
                  return (
                    <button
                      key={perm.code}
                      type="button"
                      onClick={() =>
                        setNewRolePerms((prev) =>
                          prev.includes(perm.code)
                            ? prev.filter((c) => c !== perm.code)
                            : [...prev, perm.code]
                        )
                      }
                      className={`text-left p-2.5 rounded-lg border text-xs transition-colors ${
                        checked
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div className="font-mono font-semibold text-[11px]">{perm.code}</div>
                      <div className="text-[11px] opacity-80 mt-0.5 line-clamp-1">
                        {perm.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateRole(false)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRole}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
              >
                {savingRole ? 'Creating Role...' : 'Save Staff Role'}
              </button>
            </div>
          </form>
        )}

        {showAddStaff && (
          <form
            onSubmit={handleCreateStaff}
            className="p-5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Tunde Adeyemi"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Work Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tunde.adeyemi@kaylixsoft.com"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label htmlFor="new-staff-role" className="block text-xs font-medium mb-1">
                  Assigned Role
                </label>
                <select
                  id="new-staff-role"
                  value={roleCode}
                  onChange={(e) => setRoleCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {roles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Initial Password (8+ chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">6-Digit Entry PIN</label>
                <input
                  type="text"
                  required
                  pattern="\d{6}"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              {selectedRole?.code !== 'director_admin' && (
                <div>
                  <label className="block text-xs font-medium mb-1">Assigned Gym Branch(es)</label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {locations.map((loc) => {
                      const active = selectedLocIds.includes(loc.id);
                      return (
                        <button
                          key={loc.id}
                          type="button"
                          onClick={() =>
                            setSelectedLocIds((prev) =>
                              prev.includes(loc.id)
                                ? prev.filter((id) => id !== loc.id)
                                : [...prev, loc.id]
                            )
                          }
                          className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                              : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {loc.code}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            {selectedRole && (
              <div className="p-3.5 rounded-lg bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Access Control Preview: {selectedRole.name}{' '}
                    <span className="font-mono text-[11px] font-normal text-slate-500">
                      ({selectedRole.code} · Level {selectedRole.hierarchy_level})
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-blue-700 dark:text-blue-400">
                    {selectedRole.code === 'director_admin'
                      ? 'Global Access (All Branches)'
                      : `Branch Scoped (${selectedLocIds.length} selected)`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedRole.description}
                </p>
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-relaxed">
                  Permissions: {selectedRole.permissions.join(' · ')}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStaff}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
              >
                {savingStaff ? 'Creating...' : 'Save Staff Account'}
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Name & Email</th>
                <th className="py-2.5 px-3 font-medium">Role</th>
                <th className="py-2.5 px-3 font-medium">Assigned Branches</th>
                <th className="py-2.5 px-3 font-medium">Credentials</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {staff.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {row.full_name}
                    </div>
                    <div className="text-[11px] text-slate-500">{row.email}</div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {row.role_name}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{row.role_code}</div>
                  </td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                    {row.role_code === 'director_admin'
                      ? 'All Branches (Global)'
                      : row.locationScopes.map((s) => s.location_name).join(', ') || 'Unassigned'}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                    <div>{row.serial_key}</div>
                    <div>{row.biometric_token}</div>
                  </td>
                  <td className="py-3 px-3 capitalize font-semibold whitespace-nowrap">
                    <span
                      className={
                        row.status === 'active'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="py-3 pl-3 text-right whitespace-nowrap">
                    {row.canEdit ? (
                      <button
                        type="button"
                        onClick={() => openEditStaff(row)}
                        className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Edit Details
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">View only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Gym Branch Details Configuration (Director + Scoped Manager) */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Gym Branch Details & Gate Configuration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Activate turnstile gates, configure branch names, cities, street addresses, ngrok
              tunnels, or add new gym branches.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadAll()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Branches
            </button>
            <button
              type="button"
              onClick={() => setShowAddBranch((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showAddBranch ? 'Cancel New Branch' : 'Add Gym Branch'}
            </button>
          </div>
        </div>

        {/* Add New Gym Branch Form */}
        {showAddBranch && (
          <form
            onSubmit={handleCreateBranch}
            className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/40 dark:bg-blue-950/20 space-y-3 text-xs"
          >
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Activate New Gym Branch & Turnstile Gates
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1">Branch Code *</label>
                <input
                  type="text"
                  required
                  value={newBranchCode}
                  onChange={(e) =>
                    setNewBranchCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20))
                  }
                  placeholder="e.g. LEK-04"
                  className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Branch Name *</label>
                <input
                  type="text"
                  required
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="e.g. Victoria Island Executive Club"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">City / State *</label>
                <input
                  type="text"
                  required
                  value={newBranchCity}
                  onChange={(e) => setNewBranchCity(e.target.value)}
                  placeholder="Lagos, Nigeria"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium mb-1">Street Address *</label>
                <input
                  type="text"
                  required
                  value={newBranchAddress}
                  onChange={(e) => setNewBranchAddress(e.target.value)}
                  placeholder="14 Adeola Odeku Street, Victoria Island, Lagos"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Active Gates</label>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={newBranchGates}
                  onChange={(e) => setNewBranchGates(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium mb-1">
                  ngrok HTTPS Tunnel URL (Optional — auto-assigned if blank)
                </label>
                <input
                  type="url"
                  value={newBranchNgrok}
                  onChange={(e) => setNewBranchNgrok(e.target.value)}
                  placeholder="https://vi-club.authshield.ngrok.app"
                  className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="flex items-end justify-end">
                <button
                  type="submit"
                  disabled={creatingBranch}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium disabled:opacity-50 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  {creatingBranch ? 'Activating Branch...' : 'Create & Activate Branch'}
                </button>
              </div>
            </div>
          </form>
        )}

        {locations.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
            No gym branches loaded for this account yet. Click <strong>Add Gym Branch</strong> or{' '}
            <strong>Refresh Branches</strong> above.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {locations.map((branch) => {
              const isOnline = branch.tunnel_status === 'online';
              const isOffline = branch.tunnel_status === 'offline';
              return (
                <div
                  key={branch.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                        {branch.code}
                      </span>
                      <span
                        className={`text-[11px] font-semibold ${
                          isOnline
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isOffline
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        · {isOnline ? 'Gates Active (Online)' : isOffline ? 'Gates Offline' : 'Degraded / Maintenance'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={savingBranchId === branch.id}
                        onClick={() =>
                          handleSaveBranch(branch, isOnline ? 'offline' : 'online')
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-50 ${
                          isOnline
                            ? 'border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                            : 'border-emerald-600 bg-emerald-700 hover:bg-emerald-800 text-white'
                        }`}
                      >
                        <Power className="w-3 h-3" />
                        {isOnline ? 'Set Offline' : 'Activate Gates'}
                      </button>
                      <button
                        type="button"
                        disabled={savingBranchId === branch.id}
                        onClick={() => handleSaveBranch(branch)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-blue-700 text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                      >
                        {savedBranchId === branch.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Save className="w-3 h-3" />
                        )}
                        {savingBranchId === branch.id
                          ? 'Saving...'
                          : savedBranchId === branch.id
                            ? 'Saved'
                            : 'Save Branch'}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Branch Name</label>
                      <input
                        type="text"
                        value={branch.name}
                        onChange={(e) =>
                          setLocations((prev) =>
                            prev.map((l) => (l.id === branch.id ? { ...l, name: e.target.value } : l))
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">City / State</label>
                      <input
                        type="text"
                        value={branch.city}
                        onChange={(e) =>
                          setLocations((prev) =>
                            prev.map((l) => (l.id === branch.id ? { ...l, city: e.target.value } : l))
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-6">
                        <label className="block text-[11px] text-slate-500 mb-1">Street Address</label>
                        <input
                          type="text"
                          value={branch.address}
                          onChange={(e) =>
                            setLocations((prev) =>
                              prev.map((l) =>
                                l.id === branch.id ? { ...l, address: e.target.value } : l
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 mb-1">Active Gates</label>
                        <input
                          type="number"
                          min={1}
                          max={64}
                          value={branch.active_gates}
                          onChange={(e) =>
                            setLocations((prev) =>
                              prev.map((l) =>
                                l.id === branch.id
                                  ? { ...l, active_gates: Math.max(1, Number(e.target.value) || 1) }
                                  : l
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 mb-1">Gate Mode</label>
                        <select
                          value={branch.tunnel_status}
                          onChange={(e) =>
                            setLocations((prev) =>
                              prev.map((l) =>
                                l.id === branch.id ? { ...l, tunnel_status: e.target.value } : l
                              )
                            )
                          }
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value="online">Online</option>
                          <option value="degraded">Degraded</option>
                          <option value="offline">Offline</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Director Portal: Gym Center Details, Address, Phone & Bank Details */}
      <form
        onSubmit={handleSaveGlobalSettings}
        className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Settings className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Director Portal: Gym Center Details, Address, Phone & Bank Details
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isDirector
                ? 'Configure your Gym Center profile, street address, contact phone, settlement bank account, POS terminal ID, and dual-currency billing policies.'
                : 'Location Managers can update Gym Center contact profile below; Settlement Bank Account & billing policies are managed by Director Admin.'}
            </p>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings
              ? 'Saving...'
              : isDirector
                ? 'Save Gym & Bank Details'
                : 'Save Gym Center Details'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block font-medium mb-1">Gym Center Name</label>
            <input
              type="text"
              value={settings.organization_name ?? ''}
              onChange={(e) =>
                setSettings((s) => ({ ...s, organization_name: e.target.value }))
              }
              placeholder="e.g. AuthShield Fitness by KaylixSoft"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label htmlFor="org-facility-type" className="block font-medium mb-1">
              Primary Facility Type
            </label>
            <select
              id="org-facility-type"
              value={settings.facility_type ?? 'Health and Fitness Club'}
              onChange={(e) => setSettings((s) => ({ ...s, facility_type: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {FACILITY_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {ft}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Gym Center Phone Number</label>
            <input
              type="tel"
              value={settings.gym_center_phone ?? settings.support_phone ?? ''}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  gym_center_phone: e.target.value,
                  support_phone: e.target.value,
                }))
              }
              placeholder="+234 803 529 5490"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-medium mb-1">Gym Center Street Address</label>
            <input
              type="text"
              value={settings.gym_center_address ?? ''}
              onChange={(e) =>
                setSettings((s) => ({ ...s, gym_center_address: e.target.value }))
              }
              placeholder="24 Admiralty Way, Lekki Phase 1, Lagos, Nigeria"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Support & Billing Email Address</label>
            <input
              type="email"
              value={settings.support_email ?? ''}
              onChange={(e) => setSettings((s) => ({ ...s, support_email: e.target.value }))}
              placeholder="support@kaylixsoft.com"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        {/* Settlement Bank Details & POS Terminal */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Landmark className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Settlement Bank Account & POS Terminal Details
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium mb-1">Bank Name</label>
              <input
                type="text"
                disabled={!isDirector}
                value={settings.bank_name ?? ''}
                onChange={(e) => setSettings((s) => ({ ...s, bank_name: e.target.value }))}
                placeholder="e.g. Guaranty Trust Bank (GTBank)"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Bank Account Name</label>
              <input
                type="text"
                disabled={!isDirector}
                value={settings.bank_account_name ?? ''}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, bank_account_name: e.target.value }))
                }
                placeholder="e.g. KaylixSoft AuthShield Fitness Ltd"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Bank Account Number</label>
              <input
                type="text"
                disabled={!isDirector}
                value={settings.bank_account_number ?? ''}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    bank_account_number: e.target.value.replace(/[^\d-]/g, '').slice(0, 24),
                  }))
                }
                placeholder="e.g. 0128495731"
                className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Bank Sort / Routing Code</label>
              <input
                type="text"
                disabled={!isDirector}
                value={settings.bank_sort_code ?? ''}
                onChange={(e) => setSettings((s) => ({ ...s, bank_sort_code: e.target.value }))}
                placeholder="e.g. 058-152052"
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Primary POS Terminal ID</label>
              <input
                type="text"
                disabled={!isDirector}
                value={settings.pos_terminal_id ?? ''}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, pos_terminal_id: e.target.value.toUpperCase() }))
                }
                placeholder="e.g. POS-KXS-LAG-01"
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Default Display Currency</label>
              <select
                disabled={!isDirector}
                value={settings.default_currency ?? currency}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, default_currency: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              >
                <option value="NGN">Nigerian Naira (₦ NGN)</option>
                <option value="USD">US Dollar ($ USD)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Reference Exchange Rate (₦ per $1)</label>
              <input
                type="number"
                min={100}
                disabled={!isDirector}
                value={settings.ngn_usd_rate ?? '1420'}
                onChange={(e) => setSettings((s) => ({ ...s, ngn_usd_rate: e.target.value }))}
                className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Expiration Email Lead Notice (Days)</label>
              <input
                type="number"
                min={1}
                max={30}
                disabled={!isDirector}
                value={settings.expiration_reminder_days ?? '3'}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, expiration_reminder_days: e.target.value }))
                }
                className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
              />
            </div>
          </div>
        </div>
      </form>

      {/* 4. Subscription Plan Pricing Configuration (Director Admin Only) */}
      {isDirector && (
        <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Subscription Plan Rates (Naira ₦ & Dollar $)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure membership pricing in both Nigerian Naira and US Dollars, cycle duration,
              and access zones.
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {plans.map((p) => (
              <div
                key={p.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm">{p.name}</span>
                  <button
                    type="button"
                    disabled={savingPlanId === p.id}
                    onClick={() => handleSavePlan(p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
                  >
                    <Save className="w-3 h-3" />
                    {savingPlanId === p.id ? 'Saving...' : 'Save Plan'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Price (₦ NGN)</label>
                    <input
                      type="number"
                      min={1000}
                      step={500}
                      value={p.monthly_price_ngn}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((item) =>
                            item.id === p.id
                              ? { ...item, monthly_price_ngn: Number(e.target.value) || 0 }
                              : item
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Price ($ USD)</label>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={Number((p.monthly_price_cents / 100).toFixed(2))}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((item) =>
                            item.id === p.id
                              ? {
                                  ...item,
                                  monthly_price_cents: Math.round(
                                    (Number(e.target.value) || 0) * 100
                                  ),
                                }
                              : item
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Cycle (Days)</label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={p.duration_days}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((item) =>
                            item.id === p.id
                              ? { ...item, duration_days: Number(e.target.value) || 30 }
                              : item
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Guest Passes</label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={p.guest_passes}
                      onChange={(e) =>
                        setPlans((prev) =>
                          prev.map((item) =>
                            item.id === p.id
                              ? { ...item, guest_passes: Number(e.target.value) || 0 }
                              : item
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Access Zones</label>
                  <input
                    type="text"
                    value={p.access_zones}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((item) =>
                          item.id === p.id ? { ...item, access_zones: e.target.value } : item
                        )
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Edit Staff Details Modal */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveStaffEdit}
            className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-base font-bold">Edit Staff Details</h3>
                <p className="text-slate-500 mt-0.5">
                  {editingStaff.email} · {editingStaff.role_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block font-medium mb-1">Full Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            {roles.length > 0 && editingStaff.id !== currentUserId && (
              <div>
                <label htmlFor="edit-staff-role" className="block font-medium mb-1">
                  Assigned Role
                </label>
                <select
                  id="edit-staff-role"
                  value={editRoleCode}
                  onChange={(e) => setEditRoleCode(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
                >
                  {roles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Account Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as 'active' | 'suspended')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Reset 6-Digit PIN (Optional)</label>
                <input
                  type="text"
                  maxLength={6}
                  value={editPin}
                  onChange={(e) => setEditPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Leave blank to keep"
                  className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            {editRoleCode !== 'director_admin' && (
              <div>
                <label className="block font-medium mb-1">Assigned Gym Branches</label>
                <div className="flex flex-wrap gap-2 pt-1">
                  {locations.map((loc) => {
                    const active = editLocIds.includes(loc.id);
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() =>
                          setEditLocIds((prev) =>
                            prev.includes(loc.id)
                              ? prev.filter((id) => id !== loc.id)
                              : [...prev, loc.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-md border transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                            : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {loc.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
};
