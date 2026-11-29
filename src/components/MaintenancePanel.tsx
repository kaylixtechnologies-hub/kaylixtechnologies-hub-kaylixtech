import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Wrench, X, Trash2, Copy, Check, Filter } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EquipmentItem, GymLocation } from '../types';

interface MaintenancePanelProps {
  canWrite: boolean;
  onDataChanged: () => void;
}

const EQUIPMENT_CATEGORIES = [
  'Cardio',
  'Strength',
  'Free Weights & Racks',
  'Access Hardware',
  'Yoga & Pilates Equipment',
  'Dance & Group Studio',
  'Personal Training Gear',
  'Recovery & Sauna',
  'Locker & HVAC',
] as const;

interface InspectionDraft {
  draftId: string;
  assetCode: string;
  equipmentName: string;
  category: string;
  locationId: number;
  conditionStatus: EquipmentItem['condition_status'];
  notes: string;
}

function createEmptyDraft(defaultLocationId: number, defaultCategory = 'Cardio'): InspectionDraft {
  return {
    draftId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    assetCode: '',
    equipmentName: '',
    category: defaultCategory,
    locationId: defaultLocationId,
    conditionStatus: 'operational',
    notes: '',
  };
}

export const MaintenancePanel: React.FC<MaintenancePanelProps> = ({ canWrite, onDataChanged }) => {
  const [items, setItems] = useState<EquipmentItem[]>([]);
  const [locations, setLocations] = useState<GymLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'operational' | 'needs_service' | 'out_of_service'>(
    'all'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<InspectionDraft[]>(() => [createEmptyDraft(1)]);

  async function loadData() {
    setLoading(true);
    try {
      const [eqRes, locRes] = await Promise.all([
        apiRequest<{ items: EquipmentItem[] }>('/api/maintenance'),
        apiRequest<{ locations: GymLocation[] }>('/api/locations'),
      ]);
      setItems(eqRes.items);
      setLocations(locRes.locations);
      if (locRes.locations.length > 0) {
        const defaultLocId = locRes.locations[0].id;
        setDrafts((prev) =>
          prev.map((d) =>
            locRes.locations.some((l) => l.id === d.locationId)
              ? d
              : { ...d, locationId: defaultLocId }
          )
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load equipment logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function updateDraft<K extends keyof InspectionDraft>(
    draftId: string,
    field: K,
    value: InspectionDraft[K]
  ) {
    setDrafts((prev) => prev.map((d) => (d.draftId === draftId ? { ...d, [field]: value } : d)));
  }

  function addInspectionRow() {
    const fallbackLoc = locations[0]?.id ?? 1;
    const lastDraft = drafts[drafts.length - 1];
    setDrafts((prev) => [
      ...prev,
      createEmptyDraft(lastDraft?.locationId ?? fallbackLoc, lastDraft?.category ?? 'Cardio'),
    ]);
  }

  function duplicateInspectionRow(source: InspectionDraft) {
    setDrafts((prev) => [
      ...prev,
      {
        ...source,
        draftId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        assetCode: '',
      },
    ]);
  }

  function removeInspectionRow(draftId: string) {
    setDrafts((prev) => (prev.length > 1 ? prev.filter((d) => d.draftId !== draftId) : prev));
  }

  function handleToggleForm() {
    setError(null);
    setNotice(null);
    setShowAdd((prev) => {
      const next = !prev;
      if (next && drafts.length === 0) {
        setDrafts([createEmptyDraft(locations[0]?.id ?? 1)]);
      }
      return next;
    });
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ count: number }>('/api/maintenance', {
        method: 'POST',
        body: {
          records: drafts.map((d) => ({
            assetCode: d.assetCode.trim() || undefined,
            equipmentName: d.equipmentName.trim(),
            category: d.category,
            locationId: d.locationId,
            conditionStatus: d.conditionStatus,
            notes: d.notes.trim(),
          })),
        },
      });
      const defaultLocId = locations[0]?.id ?? 1;
      setDrafts([createEmptyDraft(defaultLocId)]);
      setShowAdd(false);
      setNotice(
        `Saved ${res.count} daily equipment inspection ${res.count === 1 ? 'record' : 'records'}.`
      );
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save equipment inspection records.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateCondition(id: number, status: EquipmentItem['condition_status']) {
    setError(null);
    try {
      await apiRequest(`/api/maintenance/${id}`, {
        method: 'PATCH',
        body: { conditionStatus: status },
      });
      await loadData();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update condition.');
    }
  }

  const availableCategories = useMemo(() => {
    const merged = new Set<string>(EQUIPMENT_CATEGORIES);
    for (const item of items) {
      if (item.category) merged.add(item.category);
    }
    return Array.from(merged);
  }, [items]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      if (filter !== 'all' && item.condition_status !== filter) continue;
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, [items, filter]);

  const filtered = items.filter((i) => {
    const matchesStatus = filter === 'all' || i.condition_status === filter;
    const matchesCategory = categoryFilter === 'ALL' || i.category === categoryFilter;
    return matchesStatus && matchesCategory;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Daily Equipment Maintenance Logs</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Log one or multiple daily safety inspections with per-item category selection across
            cardio machines, strength racks, studio gear, and biometric turnstiles.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={handleToggleForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {showAdd ? 'Close Inspection Form' : 'Log Daily Inspections'}
          </button>
        )}
      </div>

      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="text-emerald-700 dark:text-emerald-400 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {showAdd && canWrite && (
        <form
          onSubmit={handleCreateBatch}
          className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="font-display text-sm font-semibold">
                Record Multiple Daily Equipment Inspections
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Add as many inspection entries as needed and select the equipment category from the
                dropdown for each record before saving.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {drafts.length} {drafts.length === 1 ? 'record' : 'records'} queued
              </span>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                aria-label="Close form"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.map((draft, index) => (
              <div
                key={draft.draftId}
                className={index === 0 ? 'pb-5 space-y-3.5' : 'py-5 space-y-3.5'}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums">
                    Inspection #{index + 1}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => duplicateInspectionRow(draft)}
                      disabled={drafts.length >= 25}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      Duplicate
                    </button>
                    {drafts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeInspectionRow(draft.draftId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor={`asset-code-${draft.draftId}`}
                      className="block text-xs font-medium mb-1"
                    >
                      Asset Code (optional)
                    </label>
                    <input
                      id={`asset-code-${draft.draftId}`}
                      type="text"
                      value={draft.assetCode}
                      onChange={(e) =>
                        updateDraft(draft.draftId, 'assetCode', e.target.value.toUpperCase())
                      }
                      placeholder="Auto-generated if blank (e.g. EQ-DTN-14)"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`equipment-name-${draft.draftId}`}
                      className="block text-xs font-medium mb-1"
                    >
                      Equipment Name
                    </label>
                    <input
                      id={`equipment-name-${draft.draftId}`}
                      type="text"
                      required
                      value={draft.equipmentName}
                      onChange={(e) =>
                        updateDraft(draft.draftId, 'equipmentName', e.target.value)
                      }
                      placeholder="e.g. StairMaster 10G Gauntlet #03"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`category-${draft.draftId}`}
                      className="block text-xs font-medium mb-1"
                    >
                      Category
                    </label>
                    <select
                      id={`category-${draft.draftId}`}
                      value={draft.category}
                      onChange={(e) => updateDraft(draft.draftId, 'category', e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {EQUIPMENT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`location-${draft.draftId}`}
                      className="block text-xs font-medium mb-1"
                    >
                      Location
                    </label>
                    <select
                      id={`location-${draft.draftId}`}
                      value={draft.locationId}
                      onChange={(e) =>
                        updateDraft(draft.draftId, 'locationId', Number(e.target.value))
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`condition-${draft.draftId}`}
                      className="block text-xs font-medium mb-1"
                    >
                      Condition
                    </label>
                    <select
                      id={`condition-${draft.draftId}`}
                      value={draft.conditionStatus}
                      onChange={(e) =>
                        updateDraft(
                          draft.draftId,
                          'conditionStatus',
                          e.target.value as EquipmentItem['condition_status']
                        )
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="operational">Operational</option>
                      <option value="needs_service">Needs Service</option>
                      <option value="out_of_service">Out of Service</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`notes-${draft.draftId}`}
                      className="block text-xs font-medium mb-1"
                    >
                      Inspection Notes
                    </label>
                    <input
                      id={`notes-${draft.draftId}`}
                      type="text"
                      required
                      value={draft.notes}
                      onChange={(e) => updateDraft(draft.draftId, 'notes', e.target.value)}
                      placeholder="Lubrication, calibration, or sensor check notes"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={addInspectionRow}
              disabled={drafts.length >= 25}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Add Another Inspection Record
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60 whitespace-nowrap"
              >
                {saving
                  ? 'Saving Inspections...'
                  : drafts.length === 1
                    ? 'Save Inspection'
                    : `Save ${drafts.length} Inspections`}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            {(['all', 'operational', 'needs_service', 'out_of_service'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  filter === st
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex items-center">
              <Filter
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="maintenance-category-filter" className="sr-only">
                Filter equipment logs by category
              </label>
              <select
                id="maintenance-category-filter"
                aria-label="Filter equipment logs by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="pl-8 pr-7 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">All Categories</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat} ({categoryCounts[cat] || 0})
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
              {filtered.length} tracked assets
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Asset</th>
                <th className="py-2.5 px-3 font-medium">Category &amp; Club</th>
                <th className="py-2.5 px-3 font-medium">Condition</th>
                <th className="py-2.5 px-3 font-medium">Inspector &amp; Notes</th>
                <th className="py-2.5 px-3 font-medium">Next Due</th>
                {canWrite && <th className="py-2.5 pl-3 text-right font-medium">Update</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Loading maintenance records...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 space-y-2">
                    <div>No equipment inspection records match the active filters.</div>
                    {(filter !== 'all' || categoryFilter !== 'ALL') && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilter('all');
                          setCategoryFilter('ALL');
                        }}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Reset Filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                  >
                    <td className="py-3 pr-3">
                      <div className="font-semibold flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {item.equipment_name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{item.asset_code}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div>{item.category}</div>
                      <div className="text-[11px] text-slate-500">{item.location_name}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold capitalize ${
                          item.condition_status === 'operational'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : item.condition_status === 'needs_service'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {item.condition_status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <div className="text-slate-800 dark:text-slate-200">{item.notes}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Checked by {item.inspector_name} ·{' '}
                        {new Date(item.last_inspected_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      {item.next_due_at}
                    </td>
                    {canWrite && (
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <select
                          aria-label={`Condition for ${item.equipment_name}`}
                          value={item.condition_status}
                          onChange={(e) =>
                            handleUpdateCondition(
                              item.id,
                              e.target.value as EquipmentItem['condition_status']
                            )
                          }
                          className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value="operational">Operational</option>
                          <option value="needs_service">Needs Service</option>
                          <option value="out_of_service">Out of Service</option>
                        </select>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
