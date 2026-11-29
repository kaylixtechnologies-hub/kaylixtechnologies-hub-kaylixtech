import React, { useEffect, useState } from 'react';
import { Shield, UserPlus, Check, X, Lock, Play } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type { RbacAuditLog, RbacPermission, RbacRole, RbacUserRow } from '../types';

interface RbacOverviewResponse {
  roles: RbacRole[];
  permissions: RbacPermission[];
  users: RbacUserRow[];
  auditLogs: RbacAuditLog[];
  locations: Array<{ id: number; code: string; name: string }>;
}

export const RbacPanel: React.FC = () => {
  const [data, setData] = useState<RbacOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingRoleId, setSavingRoleId] = useState<number | null>(null);
  const [showAddUser, setShowAddUser] = useState(false);

  // New Principal Form
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('334455');
  const [roleId, setRoleId] = useState<number>(2);
  const [selectedLocIds, setSelectedLocIds] = useState<number[]>([1]);

  // Interactive RBAC Endpoint Probe State
  const [probeEndpoint, setProbeEndpoint] = useState('/api/reports/multi-location');
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    status: number;
    latencyMs: number;
    body: unknown;
  } | null>(null);

  async function loadOverview() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<RbacOverviewResponse>('/api/admin/rbac/overview');
      setData(res);
      if (res.roles.length > 1) {
        const mgr = res.roles.find((r) => r.code === 'location_manager');
        if (mgr) setRoleId(mgr.id);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Forbidden: Administrative RBAC oversight requires Director Admin privileges.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function togglePermission(role: RbacRole, permId: number) {
    setSavingRoleId(role.id);
    setNotice(null);
    setError(null);
    const has = role.permissionIds.includes(permId);
    const nextIds = has
      ? role.permissionIds.filter((id) => id !== permId)
      : [...role.permissionIds, permId];
    try {
      await apiRequest(`/api/admin/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: { permissionIds: nextIds },
      });
      setNotice(`Updated permission matrix for ${role.name}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role permissions.');
    } finally {
      setSavingRoleId(null);
    }
  }

  async function toggleUserLocationScope(user: RbacUserRow, locationId: number) {
    const existing = user.locationScopes.map((s) => s.location_id);
    const next = existing.includes(locationId)
      ? existing.filter((id) => id !== locationId)
      : [...existing, locationId];
    try {
      await apiRequest(`/api/admin/users/${user.id}/scopes`, {
        method: 'PATCH',
        body: { locationIds: next },
      });
      setNotice(`Updated site scopes for ${user.full_name}.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update location scope.');
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: { email, fullName, password, pin, roleId, locationIds: selectedLocIds },
      });
      setEmail('');
      setFullName('');
      setPassword('');
      setShowAddUser(false);
      setNotice('Provisioned new RBAC user account.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to provision user.');
    }
  }

  async function runEndpointProbe() {
    setProbeLoading(true);
    const start = performance.now();
    try {
      const body = await apiRequest<unknown>(probeEndpoint);
      setProbeResult({
        status: 200,
        latencyMs: Number((performance.now() - start).toFixed(1)),
        body,
      });
    } catch (err) {
      setProbeResult({
        status: err instanceof ApiError ? err.status : 500,
        latencyMs: Number((performance.now() - start).toFixed(1)),
        body: { error: err instanceof Error ? err.message : 'Request failed' },
      });
    } finally {
      setProbeLoading(false);
      loadOverview();
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-slate-500">
        Loading RBAC roles, permissions, and scope matrix...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-white dark:bg-[#0F1623] border border-red-200 dark:border-red-900/60 rounded-xl p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-red-700 dark:text-red-400">
          <Lock className="w-4 h-4" />
          Administrative Oversight Restricted (403 Forbidden)
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{error}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          This access denial has been recorded in the server-side RBAC audit trail. Sign in as a
          Director Admin to manage role permission matrices and user location scopes.
        </p>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">
            RBAC Policy Governance & Multi-Site Scoping
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Enforce least-privilege permissions across Director Admins, site-scoped Location
            Managers, Front Desk Operators, and restricted Standard Members.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddUser((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
        >
          <UserPlus className="w-3.5 h-3.5" />
          Provision Staff / Manager
        </button>
      </div>

      {notice && (
        <div className="p-3 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4" />
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Provision Principal Form */}
      {showAddUser && (
        <form
          onSubmit={handleCreateUser}
          className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold">Provision New RBAC Principal</h3>
            <button type="button" onClick={() => setShowAddUser(false)}>
              <X className="w-4 h-4 text-slate-400" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@kaylixsoft.com"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <select
              value={roleId}
              onChange={(e) => setRoleId(Number(e.target.value))}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {data.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (Level {r.hierarchy_level})
                </option>
              ))}
            </select>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Initial Password (8+ chars)"
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <input
              type="text"
              required
              pattern="\d{6}"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-Digit PIN"
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {data.locations.map((loc) => (
                <label key={loc.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedLocIds.includes(loc.id)}
                    onChange={() =>
                      setSelectedLocIds((prev) =>
                        prev.includes(loc.id)
                          ? prev.filter((id) => id !== loc.id)
                          : [...prev, loc.id]
                      )
                    }
                  />
                  <span>{loc.code}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddUser(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white"
            >
              Create Principal
            </button>
          </div>
        </form>
      )}

      {/* Role Hierarchy Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {data.roles.map((role) => (
          <div
            key={role.id}
            className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-bold flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                {role.name}
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                L{role.hierarchy_level}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {role.description}
            </p>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono text-slate-500">
              {role.code} · {role.permissionIds.length} permissions
            </div>
          </div>
        ))}
      </div>

      {/* Interactive Permission Matrix */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold">
            Live Role-Permission Enforcement Matrix
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Changes immediately update server-side route guards (<code className="font-mono">requirePermission()</code>) and write an audit entry.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Permission & Tier</th>
                <th className="py-2.5 px-3 font-medium">Description</th>
                {data.roles.map((r) => (
                  <th key={r.id} className="py-2.5 px-3 text-center font-medium whitespace-nowrap">
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.permissions.map((perm) => (
                <tr
                  key={perm.id}
                  className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      {perm.code}
                    </div>
                    <div className="text-[11px] text-slate-500 capitalize">
                      {perm.scope_tier} tier · {perm.resource}:{perm.action}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-sm">
                    {perm.description}
                  </td>
                  {data.roles.map((role) => {
                    const checked = role.permissionIds.includes(perm.id);
                    const locked = role.code === 'director_admin' && perm.code === 'rbac.manage';
                    return (
                      <td key={role.id} className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={locked || savingRoleId === role.id}
                          aria-label={`${role.name} ${perm.code}`}
                          onChange={() => togglePermission(role, perm.id)}
                          className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer disabled:opacity-50"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Principals & Location Scopes */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold">
            RBAC Principals & Multi-Location Scopes
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Director Admins inherit global scope across all clubs. Location Managers are strictly
            restricted to checked sites below.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Principal</th>
                <th className="py-2.5 px-3 font-medium">Assigned Role</th>
                <th className="py-2.5 px-3 font-medium">Biometric / Serial Key</th>
                <th className="py-2.5 pl-3 font-medium">Authorized Gym Locations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {data.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                  <td className="py-3 pr-3">
                    <div className="font-semibold">{u.full_name}</div>
                    <div className="text-[11px] font-mono text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-medium">{u.role_name}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {u.role_code} · L{u.hierarchy_level}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-500">
                    <div>{u.biometric_token}</div>
                    <div>{u.serial_key}</div>
                  </td>
                  <td className="py-3 pl-3">
                    {u.role_code === 'director_admin' ? (
                      <span className="text-xs font-medium text-blue-700 dark:text-blue-400">
                        Global Scope — All Locations
                      </span>
                    ) : u.role_code === 'standard_member' ? (
                      <span className="text-xs text-slate-500">
                        Self-Service Only (Member ID #{u.id})
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-3">
                        {data.locations.map((loc) => {
                          const assigned = u.locationScopes.some(
                            (s) => s.location_id === loc.id
                          );
                          return (
                            <label
                              key={loc.id}
                              className="inline-flex items-center gap-1.5 text-xs cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={assigned}
                                onChange={() => toggleUserLocationScope(u, loc.id)}
                                className="rounded border-slate-300 text-blue-700"
                              />
                              <span>{loc.code}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live RBAC Endpoint Policy Tester */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold">
              Live RBAC Endpoint Authorization Probe
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Execute an authenticated request against any RBAC tier endpoint using your active
              Bearer token to inspect live server enforcement.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select RBAC endpoint to test"
              value={probeEndpoint}
              onChange={(e) => setProbeEndpoint(e.target.value)}
              className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="/api/admin/rbac/overview">Tier 1 · GET /api/admin/rbac/overview</option>
              <option value="/api/reports/multi-location">Tier 2 · GET /api/reports/multi-location</option>
              <option value="/api/reports/attendance-summary">Tier 2 · GET /api/reports/attendance-summary</option>
              <option value="/api/reports/expirations">Tier 2 · GET /api/reports/expirations</option>
              <option value="/api/logs/verify-chain">Tier 2 · GET /api/logs/verify-chain</option>
              <option value="/api/member/me">Tier 3 · GET /api/member/me (Member Only)</option>
            </select>
            <button
              type="button"
              disabled={probeLoading}
              onClick={runEndpointProbe}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {probeLoading ? 'Testing...' : 'Run Probe'}
            </button>
          </div>
        </div>

        {probeResult && (
          <div className="space-y-2">
            <div className="flex items-center gap-3 text-xs font-mono">
              <span
                className={`font-semibold ${
                  probeResult.status < 300
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                HTTP {probeResult.status}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500 tabular-nums">{probeResult.latencyMs} ms</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-500">{probeEndpoint}</span>
            </div>
            <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-200 font-mono text-[11px] max-h-48 overflow-auto leading-relaxed">
              {JSON.stringify(probeResult.body, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* RBAC Audit Trail */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="font-display text-base font-semibold">RBAC Authorization Audit Trail</h3>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          {data.auditLogs.map((log) => (
            <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span
                  className={`font-semibold mr-2 ${
                    log.decision === 'GRANTED'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {log.decision}
                </span>
                <span className="font-mono text-slate-800 dark:text-slate-200">{log.endpoint}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="text-slate-600 dark:text-slate-400">{log.details}</span>
              </div>
              <div className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                {log.actor_email} ({log.actor_role}) · {new Date(log.created_at).toLocaleTimeString()}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
