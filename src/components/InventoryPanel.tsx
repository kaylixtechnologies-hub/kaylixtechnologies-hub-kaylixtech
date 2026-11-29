import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Package,
  Plus,
  Minus,
  Search,
  Trash2,
  X,
  RefreshCw,
  AlertTriangle,
  BellRing,
  Check,
  SlidersHorizontal,
  Clock,
  CalendarClock,
  PackagePlus,
  History,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDualAmount, type DisplayCurrency } from '../lib/currency';
import { FACILITY_TYPES, type InventoryItem, type InventoryMovement } from '../types';

function toLocalDateTimeInput(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatDateTimeStamp(raw?: string | null): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface InventoryLocationOption {
  id: number;
  code: string;
  name: string;
  city: string;
}

interface InventorySummary {
  totalSkus: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalValueNgn: number;
  totalValueCents: number;
}

interface InventoryPanelProps {
  currency: DisplayCurrency;
  onDataChanged?: () => void;
}

const INVENTORY_CATEGORIES = [
  'Studio Gear',
  'Training Gear',
  'Supplements & Retail',
  'Amenities',
  'Hygiene & Care',
  'Audio & Tech',
  'Access Hardware',
];

export const InventoryPanel: React.FC<InventoryPanelProps> = ({
  currency,
  onDataChanged,
}) => {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [locations, setLocations] = useState<InventoryLocationOption[]>([]);
  const [summary, setSummary] = useState<InventorySummary>({
    totalSkus: 0,
    totalUnits: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    totalValueNgn: 0,
    totalValueCents: 0,
  });
  const [canManageCatalog, setCanManageCatalog] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'healthy'>('all');
  const [facilityFilter, setFacilityFilter] = useState<string>('ALL');
  const [adjustingId, setAdjustingId] = useState<number | null>(null);

  // Low-Stock Notification Threshold state
  const [customThresholdInput, setCustomThresholdInput] = useState<string>('');
  const [editingThresholdId, setEditingThresholdId] = useState<number | null>(null);
  const [editingThresholdValue, setEditingThresholdValue] = useState<string>('');

  // Add Item Form
  const [showAdd, setShowAdd] = useState(false);
  const [sku, setSku] = useState('');
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState(INVENTORY_CATEGORIES[0]);
  const [facilityType, setFacilityType] = useState<string>(FACILITY_TYPES[0]);
  const [locationId, setLocationId] = useState<number>(1);
  const [quantity, setQuantity] = useState('25');
  const [reorderLevel, setReorderLevel] = useState('10');
  const [unit, setUnit] = useState('units');
  const [unitPriceNgn, setUnitPriceNgn] = useState('15000');
  const [unitPriceUsd, setUnitPriceUsd] = useState('11');
  const [supplier, setSupplier] = useState('');
  const [registeredAt, setRegisteredAt] = useState(() => toLocalDateTimeInput());
  const [saving, setSaving] = useState(false);

  // Restock Modal with Date & Time
  const [restockTarget, setRestockTarget] = useState<InventoryItem | null>(null);
  const [restockQty, setRestockQty] = useState('10');
  const [restockAt, setRestockAt] = useState(() => toLocalDateTimeInput());
  const [restockNotes, setRestockNotes] = useState('');
  const [restocking, setRestocking] = useState(false);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        canManageCatalog: boolean;
        items: InventoryItem[];
        locations: InventoryLocationOption[];
        movements?: InventoryMovement[];
        summary: InventorySummary;
      }>('/api/inventory');
      setCanManageCatalog(res.canManageCatalog);
      setItems(res.items);
      setMovements(res.movements ?? []);
      setLocations(res.locations);
      setSummary(res.summary);
      if (res.locations.length > 0) {
        setLocationId((prev) =>
          res.locations.some((l) => l.id === prev) ? prev : res.locations[0].id
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  const parsedCustomThreshold = useMemo(() => {
    const trimmed = customThresholdInput.trim();
    if (trimmed === '') return null;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.round(num);
  }, [customThresholdInput]);

  const getEffectiveThreshold = useCallback(
    (item: InventoryItem) => {
      if (parsedCustomThreshold !== null) {
        return parsedCustomThreshold;
      }
      return item.reorder_level;
    },
    [parsedCustomThreshold]
  );

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const isoRegisteredAt = registeredAt ? new Date(registeredAt).toISOString() : new Date().toISOString();
      await apiRequest('/api/inventory', {
        method: 'POST',
        body: {
          sku: sku || undefined,
          itemName,
          category,
          facilityType,
          locationId,
          quantity: Number(quantity) || 0,
          reorderLevel: Number(reorderLevel) || 10,
          unit,
          unitPriceNgn: Number(unitPriceNgn) || 0,
          unitPriceUsd: Number(unitPriceUsd) || 0,
          supplier,
          registeredAt: isoRegisteredAt,
        },
      });
      const savedName = itemName;
      setSku('');
      setItemName('');
      setSupplier('');
      setQuantity('25');
      setReorderLevel('10');
      setRegisteredAt(toLocalDateTimeInput());
      setShowAdd(false);
      setNotice(
        `Registered "${savedName}" at ${formatDateTimeStamp(isoRegisteredAt)}.`
      );
      await loadInventory();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add inventory item.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAdjustStock(item: InventoryItem, delta: number) {
    setAdjustingId(item.id);
    setError(null);
    try {
      await apiRequest(`/api/inventory/${item.id}/adjust`, {
        method: 'PATCH',
        body: { delta, restockedAt: new Date().toISOString() },
      });
      await loadInventory();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to adjust stock quantity.');
    } finally {
      setAdjustingId(null);
    }
  }

  function openRestockModal(item: InventoryItem) {
    setRestockTarget(item);
    setRestockQty('10');
    setRestockAt(toLocalDateTimeInput());
    setRestockNotes('');
  }

  async function handleConfirmRestock(e: React.FormEvent) {
    e.preventDefault();
    if (!restockTarget) return;
    const qtyToAdd = Math.max(1, Math.min(100000, Math.round(Number(restockQty) || 0)));
    setRestocking(true);
    setError(null);
    try {
      const isoRestockAt = restockAt ? new Date(restockAt).toISOString() : new Date().toISOString();
      await apiRequest(`/api/inventory/${restockTarget.id}/adjust`, {
        method: 'PATCH',
        body: {
          delta: qtyToAdd,
          restockedAt: isoRestockAt,
          notes: restockNotes.trim() || `Restocked +${qtyToAdd} ${restockTarget.unit}`,
        },
      });
      setNotice(
        `Restocked "${restockTarget.item_name}" (+${qtyToAdd} ${restockTarget.unit}) on ${formatDateTimeStamp(isoRestockAt)}.`
      );
      setRestockTarget(null);
      await loadInventory();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record restock.');
    } finally {
      setRestocking(false);
    }
  }

  async function handleSaveItemThreshold(item: InventoryItem) {
    const nextThreshold = Math.max(0, Math.min(10000, Math.round(Number(editingThresholdValue) || 0)));
    setAdjustingId(item.id);
    setError(null);
    try {
      await apiRequest(`/api/inventory/${item.id}/adjust`, {
        method: 'PATCH',
        body: { reorderLevel: nextThreshold },
      });
      setEditingThresholdId(null);
      setNotice(
        `Updated low-stock notification threshold for "${item.item_name}" to ${nextThreshold} ${item.unit}.`
      );
      await loadInventory();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update low-stock threshold.');
    } finally {
      setAdjustingId(null);
    }
  }

  async function handleDeleteItem(item: InventoryItem) {
    setError(null);
    try {
      await apiRequest(`/api/inventory/${item.id}`, { method: 'DELETE' });
      setNotice(`Removed SKU ${item.sku} (${item.item_name}).`);
      await loadInventory();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove inventory item.');
    }
  }

  const reorderNeededItems = useMemo(() => {
    return items.filter((item) => item.quantity <= getEffectiveThreshold(item));
  }, [items, getEffectiveThreshold]);

  const outOfStockItemsCount = useMemo(
    () => reorderNeededItems.filter((item) => item.quantity === 0).length,
    [reorderNeededItems]
  );
  const lowStockItemsCount = reorderNeededItems.length - outOfStockItemsCount;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const effectiveThreshold = getEffectiveThreshold(item);
      const isLow = item.quantity <= effectiveThreshold;
      if (stockFilter === 'low' && !isLow) return false;
      if (stockFilter === 'healthy' && isLow) return false;
      if (facilityFilter !== 'ALL' && item.facility_type !== facilityFilter) return false;
      if (!q) return true;
      return (
        item.item_name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.facility_type.toLowerCase().includes(q) ||
        item.supplier.toLowerCase().includes(q) ||
        item.location_name.toLowerCase().includes(q)
      );
    });
  }, [items, search, stockFilter, facilityFilter, getEffectiveThreshold]);

  const totalValueFormatted = formatDualAmount(
    summary.totalValueNgn,
    summary.totalValueCents,
    currency
  );
  const alertTotal = reorderNeededItems.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Facility Inventory & Retail Stock Control
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track gym supplies, studio mats, supplements, access wristbands, and low-stock reorder
            thresholds across all authorized facilities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadInventory}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Refresh
          </button>
          {canManageCatalog && (
            <button
              type="button"
              onClick={() => {
                setShowAdd((v) => {
                  const next = !v;
                  if (next) setRegisteredAt(toLocalDateTimeInput());
                  return next;
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {showAdd ? 'Close Form' : 'Add Inventory Item'}
            </button>
          )}
        </div>
      </div>

      {/* Red Low-Stock Notification Banner */}
      {!loading && reorderNeededItems.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 dark:border-red-800/80 bg-red-50/90 dark:bg-red-950/40 p-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <BellRing
              className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <div className="text-xs font-semibold text-red-800 dark:text-red-300">
                Low-Stock Reorder Notification: {reorderNeededItems.length}{' '}
                {reorderNeededItems.length === 1 ? 'item requires' : 'items require'} immediate
                restocking
                {parsedCustomThreshold !== null
                  ? ` (Alert Threshold ≤ ${parsedCustomThreshold} units)`
                  : ' (At or below item reorder threshold)'}
              </div>
              <div className="text-xs text-red-700 dark:text-red-300/90 leading-relaxed">
                {reorderNeededItems.slice(0, 5).map((item, idx) => (
                  <span key={item.id}>
                    {idx > 0 ? ' · ' : ''}
                    <span className="font-semibold">{item.item_name}</span>{' '}
                    <span className="font-mono tabular-nums">
                      ({item.quantity}/{getEffectiveThreshold(item)} {item.unit})
                    </span>
                  </span>
                ))}
                {reorderNeededItems.length > 5 && (
                  <span> · +{reorderNeededItems.length - 5} more</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStockFilter(stockFilter === 'low' ? 'all' : 'low')}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-700 hover:bg-red-800 text-white transition-colors whitespace-nowrap"
            >
              {stockFilter === 'low' ? 'Show All Items' : 'View Reorder Items Only'}
            </button>
          </div>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active Catalog SKUs</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {summary.totalSkus}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Across {locations.length} authorized {locations.length === 1 ? 'branch' : 'branches'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Stock on Hand</div>
          <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {summary.totalUnits.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Consumables, gear & retail units
          </div>
        </div>

        <div
          className={`rounded-xl p-4 border transition-colors ${
            alertTotal > 0
              ? 'bg-red-50/70 dark:bg-red-950/30 border-red-300 dark:border-red-800/80'
              : 'bg-white dark:bg-[#0F1623] border-slate-200 dark:border-slate-800'
          }`}
        >
          <div
            className={`text-xs font-medium ${
              alertTotal > 0
                ? 'text-red-700 dark:text-red-300'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Low-Stock Reorder Alerts
          </div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1 ${
              alertTotal > 0
                ? 'text-red-700 dark:text-red-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {alertTotal}
          </div>
          <div
            className={`text-[11px] mt-1 font-mono tabular-nums ${
              alertTotal > 0
                ? 'text-red-700/90 dark:text-red-300/90'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {outOfStockItemsCount} out of stock · {lowStockItemsCount} below threshold
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Inventory Value</div>
          <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {totalValueFormatted.primary}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
            {totalValueFormatted.secondary}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice(null)}
            className="p-0.5 hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline Add Inventory Form */}
      {showAdd && canManageCatalog && (
        <form
          onSubmit={handleCreateItem}
          className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Register New Inventory Item
            </h3>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium mb-1">Item Name</label>
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="e.g. Studio Cork Yoga Block"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">SKU (auto if blank)</label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                placeholder="e.g. INV-YOG-310"
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {INVENTORY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Facility Type</label>
              <select
                value={facilityType}
                onChange={(e) => setFacilityType(e.target.value)}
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
              <label className="block font-medium mb-1">Gym Branch</label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Supplier</label>
              <input
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="e.g. ZenForm Studio Supply"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-medium mb-1">Qty</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Reorder Threshold</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  required
                  value={reorderLevel}
                  onChange={(e) => setReorderLevel(e.target.value)}
                  className="w-full px-2.5 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Unit</label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="units"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium mb-1">Unit Price (₦ NGN)</label>
              <input
                type="number"
                min={0}
                step={100}
                value={unitPriceNgn}
                onChange={(e) => setUnitPriceNgn(e.target.value)}
                className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Unit Price ($ USD)</label>
              <input
                type="number"
                min={0}
                step={0.5}
                value={unitPriceUsd}
                onChange={(e) => setUnitPriceUsd(e.target.value)}
                className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block font-medium mb-1">
                Registration Date &amp; Time
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px] max-w-xs">
                  <CalendarClock
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="datetime-local"
                    required
                    value={registeredAt}
                    onChange={(e) => setRegisteredAt(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setRegisteredAt(toLocalDateTimeInput())}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  Set to Current Date &amp; Time
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Inventory Item'}
            </button>
          </div>
        </form>
      )}

      {/* Inventory Table & Low-Stock Notification Threshold Control */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, SKU, supplier..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 w-56"
              />
            </div>

            <select
              aria-label="Filter inventory by facility type"
              value={facilityFilter}
              onChange={(e) => setFacilityFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="ALL">All Facility Types</option>
              {FACILITY_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {ft}
                </option>
              ))}
            </select>

            {/* Low-Stock Notification Threshold Input */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs">
              <SlidersHorizontal
                className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0"
                aria-hidden="true"
              />
              <label
                htmlFor="low-stock-threshold-input"
                className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
              >
                Low-Stock Threshold:
              </label>
              <input
                id="low-stock-threshold-input"
                type="number"
                min={0}
                max={10000}
                value={customThresholdInput}
                onChange={(e) => setCustomThresholdInput(e.target.value)}
                placeholder="Per-SKU"
                aria-label="Low-stock notification threshold"
                className="w-20 px-2 py-0.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              {customThresholdInput !== '' && (
                <button
                  type="button"
                  onClick={() => setCustomThresholdInput('')}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
            {(
              [
                ['all', 'All Stock'],
                ['low', `Needs Reorder (${reorderNeededItems.length})`],
                ['healthy', 'In Stock'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={stockFilter === val}
                onClick={() => setStockFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  stockFilter === val
                    ? val === 'low'
                      ? 'bg-red-700 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Item & SKU</th>
                <th className="py-2.5 px-3 font-medium">Facility & Category</th>
                <th className="py-2.5 px-3 font-medium">Club Branch</th>
                <th className="py-2.5 px-3 text-right font-medium">Unit Price</th>
                <th className="py-2.5 px-3 text-right font-medium">Stock Level</th>
                <th className="py-2.5 px-3 text-right font-medium">Reorder Threshold</th>
                <th className="py-2.5 px-3 font-medium">Registered / Restocked</th>
                <th className="py-2.5 px-3 font-medium">Standing</th>
                <th className="py-2.5 pl-3 text-right font-medium">Stock Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Loading facility inventory...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No inventory items match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const unitPricing = formatDualAmount(
                    item.unit_price_ngn,
                    item.unit_price_cents,
                    currency
                  );
                  const effectiveThreshold = getEffectiveThreshold(item);
                  const isOut = item.quantity === 0;
                  const needsReorder = item.quantity <= effectiveThreshold;
                  const isEditingThisThreshold = editingThresholdId === item.id;

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        needsReorder
                          ? 'bg-red-50/85 dark:bg-red-950/35 hover:bg-red-100/80 dark:hover:bg-red-950/55'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                      }`}
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          <Package
                            className={`w-3.5 h-3.5 shrink-0 ${
                              needsReorder
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <div>
                            <div
                              className={`font-semibold ${
                                needsReorder
                                  ? 'text-red-800 dark:text-red-300'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {item.item_name}
                            </div>
                            <div
                              className={`text-[11px] font-mono ${
                                needsReorder
                                  ? 'text-red-700/80 dark:text-red-400/80'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {item.sku}
                              {item.supplier ? ` · ${item.supplier}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {item.facility_type}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.category}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {item.location_name}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-900 dark:text-slate-100">
                          {unitPricing.primary}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {unitPricing.secondary}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-bold ${
                            needsReorder
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.quantity} {item.unit}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {isEditingThisThreshold ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min={0}
                              max={10000}
                              value={editingThresholdValue}
                              onChange={(e) => setEditingThresholdValue(e.target.value)}
                              aria-label={`Reorder threshold for ${item.item_name}`}
                              className="w-16 px-1.5 py-0.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              disabled={adjustingId === item.id}
                              onClick={() => handleSaveItemThreshold(item)}
                              aria-label={`Save threshold for ${item.item_name}`}
                              className="p-1 rounded bg-blue-700 text-white hover:bg-blue-800"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingThresholdId(null)}
                              aria-label="Cancel threshold edit"
                              className="p-1 rounded border border-slate-300 dark:border-slate-700 text-slate-500"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingThresholdId(item.id);
                              setEditingThresholdValue(String(item.reorder_level));
                            }}
                            title="Click to edit item low-stock threshold"
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-mono tabular-nums transition-colors ${
                              needsReorder
                                ? 'border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span>
                              ≤ {effectiveThreshold} {item.unit}
                            </span>
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-200">
                          Restocked: {formatDateTimeStamp(item.last_restocked_at)}
                        </div>
                        <div className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                          Reg: {formatDateTimeStamp(item.created_at || item.last_restocked_at)}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {isOut ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-400">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            Out of Stock — Reorder
                          </span>
                        ) : needsReorder ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-400">
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            Reorder Needed
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            In Stock
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={adjustingId === item.id || item.quantity === 0}
                            onClick={() => handleAdjustStock(item, -1)}
                            aria-label={`Remove 1 ${item.item_name}`}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={adjustingId === item.id}
                            onClick={() => handleAdjustStock(item, 1)}
                            aria-label={`Add 1 ${item.item_name}`}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={adjustingId === item.id}
                            onClick={() => openRestockModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-40 whitespace-nowrap"
                          >
                            <PackagePlus className="w-3 h-3" aria-hidden="true" />
                            Restock
                          </button>
                          {canManageCatalog && (
                            <button
                              type="button"
                              aria-label={`Delete ${item.item_name}`}
                              onClick={() => handleDeleteItem(item)}
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 ml-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Inventory Registration & Restocking Audit Log */}
      {movements.length > 0 && (
        <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Registration &amp; Restocking Log
              </h3>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              Latest {movements.length} timestamped stock entries
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Date &amp; Time</th>
                  <th className="py-2 px-3 font-medium">Item &amp; SKU</th>
                  <th className="py-2 px-3 font-medium">Action</th>
                  <th className="py-2 px-3 text-right font-medium">Change</th>
                  <th className="py-2 px-3 text-right font-medium">Balance</th>
                  <th className="py-2 px-3 font-medium">Notes</th>
                  <th className="py-2 pl-3 text-right font-medium">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {movements.slice(0, 12).map((mov) => (
                  <tr key={mov.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                    <td className="py-2 pr-3 font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatDateTimeStamp(mov.recorded_at)}
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {mov.item_name}
                      </span>
                      <span className="text-slate-400 mx-1">·</span>
                      <span className="font-mono text-[11px] text-slate-500">{mov.sku}</span>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap font-medium">
                      {mov.movement_type === 'registration' ? (
                        <span className="text-blue-700 dark:text-blue-400">New Registration</span>
                      ) : mov.movement_type === 'restock' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Restocked</span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400">Deduction</span>
                      )}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        mov.quantity_delta >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {mov.quantity_delta >= 0 ? `+${mov.quantity_delta}` : mov.quantity_delta}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {mov.resulting_quantity}
                    </td>
                    <td className="py-2 px-3 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {mov.notes || '—'}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {mov.performed_by}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Restock with Date & Time Modal */}
      {restockTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Restock ${restockTarget.item_name}`}
        >
          <form
            onSubmit={handleConfirmRestock}
            className="w-full max-w-md bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Restock Inventory Item
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {restockTarget.item_name} ({restockTarget.sku}) · Current:{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {restockTarget.quantity} {restockTarget.unit}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                aria-label="Close restock dialog"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">
                  Quantity to Add ({restockTarget.unit})
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    required
                    value={restockQty}
                    onChange={(e) => setRestockQty(e.target.value)}
                    className="w-28 px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <div className="flex items-center gap-1">
                    {[5, 10, 25, 50].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRestockQty(String(preset))}
                        className="px-2 py-1.5 font-mono text-[11px] rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        +{preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Restock Date &amp; Time</label>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    required
                    value={restockAt}
                    onChange={(e) => setRestockAt(e.target.value)}
                    className="flex-1 px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setRestockAt(toLocalDateTimeInput())}
                    className="px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Now
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-medium mb-1">Delivery / Batch Note (optional)</label>
                <input
                  type="text"
                  value={restockNotes}
                  onChange={(e) => setRestockNotes(e.target.value)}
                  placeholder="e.g. Supplier invoice #INV-8824 delivered"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={restocking}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
              >
                {restocking ? 'Recording Restock...' : 'Confirm Restock'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
