import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Minus,
  ShoppingCart,
  BarChart3,
  Package,
  Trash2,
  Search,
  Download,
  Check,
  X,
  AlertTriangle,
  Receipt,
  RefreshCw,
  Pencil,
  Printer,
  Copy,
  UserSearch,
  Users,
  Tags,
  Upload,
  FileSpreadsheet,
} from 'lucide-react';
import { apiRequest, getAuthToken } from '../lib/api';
import { formatNaira, formatUsd, type DisplayCurrency } from '../lib/currency';
import type {
  GymLocation,
  RetailBulkUploadResult,
  RetailCategoryRecord,
  RetailDepartment,
  RetailPaymentMethod,
  RetailProduct,
  RetailSaleRecord,
  RetailSalesReportResponse,
} from '../types';

export interface DepartmentConfig {
  department: RetailDepartment;
  pageTitle: string;
  pageSubtitle: string;
  inventoryTabLabel: string;
  salesTabLabel: string;
  reportTabLabel: string;
  addButtonLabel: string;
  categories: string[];
  defaultCategory: string;
  showHealthFields: boolean;
  emptyInventoryHint: string;
  checkoutButtonLabel: string;
  safetyBanner?: string;
}

interface RetailDepartmentWorkspaceProps {
  config: DepartmentConfig;
  currency: DisplayCurrency;
  onDataChanged?: () => void;
}

interface ProductsResponse {
  department: RetailDepartment;
  todayDate: string;
  canManageCatalog: boolean;
  categories?: RetailCategoryRecord[];
  products: RetailProduct[];
  locations: GymLocation[];
  summary: {
    totalSkus: number;
    totalUnits: number;
    lowStockCount: number;
    expiringCount: number;
    stockValueNgn: number;
    stockValueCents: number;
  };
}

interface MemberLookupItem {
  member_code: string;
  full_name: string;
  status: string;
  plan_name: string;
  location_name: string;
}

interface CartLine {
  product: RetailProduct;
  quantity: number;
}

function formatMoney(ngn: number, cents: number, currency: DisplayCurrency): string {
  return currency === 'NGN' ? formatNaira(ngn) : formatUsd(cents);
}

function paymentMethodLabel(method: RetailPaymentMethod): string {
  if (method === 'bank_transfer') return 'Bank Transfer';
  if (method === 'pos_card') return 'POS Card';
  return 'Cash';
}

export const RetailDepartmentWorkspace: React.FC<RetailDepartmentWorkspaceProps> = ({
  config,
  currency,
  onDataChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'inventory' | 'sales' | 'report'>('inventory');
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [productsData, setProductsData] = useState<ProductsResponse | null>(null);
  const [report, setReport] = useState<RetailSalesReportResponse | null>(null);
  const [reportRange, setReportRange] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [reportPaymentFilter, setReportPaymentFilter] = useState<'all' | RetailPaymentMethod>('all');

  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'expiring'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add Product Form State
  const [showAddForm, setShowAddForm] = useState(false);
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<number | null>(null);

  // Bulk .xls Upload State
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [bulkLocationId, setBulkLocationId] = useState(1);
  const [bulkUpdateExisting, setBulkUpdateExisting] = useState(true);
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [uploadingBulk, setUploadingBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState<RetailBulkUploadResult | null>(null);

  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState(config.defaultCategory);
  const [newLocationId, setNewLocationId] = useState(1);
  const [newQty, setNewQty] = useState('20');
  const [newReorder, setNewReorder] = useState('6');
  const [newPriceNgn, setNewPriceNgn] = useState('3500');
  const [newCostNgn, setNewCostNgn] = useState('1900');
  const [newBatch, setNewBatch] = useState('');
  const [newExpiry, setNewExpiry] = useState('');
  const [newDosage, setNewDosage] = useState('');
  const [newRequiresOtc, setNewRequiresOtc] = useState(config.showHealthFields);
  const [savingProduct, setSavingProduct] = useState(false);

  // Inline Reorder Threshold Editor State
  const [editingThresholdId, setEditingThresholdId] = useState<number | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState('');

  // Edit Product Modal State
  const [editingProduct, setEditingProduct] = useState<RetailProduct | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editQty, setEditQty] = useState('0');
  const [editReorder, setEditReorder] = useState('5');
  const [editPriceNgn, setEditPriceNgn] = useState('0');
  const [editCostNgn, setEditCostNgn] = useState('0');
  const [editBatch, setEditBatch] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [editDosage, setEditDosage] = useState('');
  const [editRequiresOtc, setEditRequiresOtc] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // POS / Sales Cart State
  const [cart, setCart] = useState<CartLine[]>([]);
  const [posSearch, setPosSearch] = useState('');
  const [posCategory, setPosCategory] = useState<string>('ALL');
  const [customerName, setCustomerName] = useState('');
  const [memberCode, setMemberCode] = useState('');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberSuggestions, setMemberSuggestions] = useState<MemberLookupItem[]>([]);
  const [memberSearchOpen, setMemberSearchOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<RetailPaymentMethod>('cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [cashTenderedNgn, setCashTenderedNgn] = useState('');
  const [saleNotes, setSaleNotes] = useState('');
  const [otcAcknowledged, setOtcAcknowledged] = useState(false);
  const [submittingSale, setSubmittingSale] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<RetailSaleRecord | null>(null);

  // Printable Receipt Modal State
  const [receiptModal, setReceiptModal] = useState<RetailSaleRecord | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ProductsResponse>(
        `/api/retail/${config.department}/products`
      );
      setProductsData(res);
      if (res.locations.length > 0) {
        setNewLocationId((prev) =>
          res.locations.some((l) => l.id === prev) ? prev : res.locations[0].id
        );
        setBulkLocationId((prev) =>
          res.locations.some((l) => l.id === prev) ? prev : res.locations[0].id
        );
      }
      if (res.categories && res.categories.length > 0) {
        setNewCategory((prev) =>
          res.categories!.some((c) => c.name === prev) ? prev : res.categories![0].name
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load product inventory.');
    } finally {
      setLoading(false);
    }
  }, [config.department]);

  const loadReport = useCallback(
    async (range: 'today' | '7d' | '30d' | 'all', payMethod: 'all' | RetailPaymentMethod) => {
      setReportLoading(true);
      try {
        const res = await apiRequest<RetailSalesReportResponse>(
          `/api/retail/${config.department}/sales-report?range=${range}&paymentMethod=${payMethod}`
        );
        setReport(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load sales report.');
      } finally {
        setReportLoading(false);
      }
    },
    [config.department]
  );

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    loadReport(reportRange, reportPaymentFilter);
  }, [loadReport, reportRange, reportPaymentFilter]);

  // Live Member Lookup for POS
  useEffect(() => {
    const q = memberSearchQuery.trim();
    if (!q || q.length < 2) {
      setMemberSuggestions([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      apiRequest<{ members: MemberLookupItem[] }>(
        `/api/retail/members/lookup?q=${encodeURIComponent(q)}`
      )
        .then((res) => {
          if (active) setMemberSuggestions(res.members ?? []);
        })
        .catch(() => {
          if (active) setMemberSuggestions([]);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [memberSearchQuery]);

  const products = productsData?.products ?? [];
  const locations = productsData?.locations ?? [];
  const categoryRecords = productsData?.categories ?? [];
  const activeCategories = useMemo(() => {
    const names = categoryRecords.length > 0 ? categoryRecords.map((c) => c.name) : config.categories;
    const set = new Set(names);
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [categoryRecords, config.categories, products]);
  const todayDate = productsData?.todayDate ?? new Date().toISOString().slice(0, 10);
  const soonDate = useMemo(
    () => new Date(Date.now() + 45 * 24 * 3600 * 1000).toISOString().slice(0, 10),
    []
  );

  const lowStockItems = useMemo(
    () => products.filter((p) => p.quantity_on_hand <= p.reorder_threshold),
    [products]
  );

  const expiringItems = useMemo(
    () => products.filter((p) => Boolean(p.expiry_date && p.expiry_date <= soonDate)),
    [products, soonDate]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat = categoryFilter === 'ALL' || p.category === categoryFilter;
      const isLow = p.quantity_on_hand <= p.reorder_threshold;
      const isExp = Boolean(p.expiry_date && p.expiry_date <= soonDate);
      const matchStock =
        stockFilter === 'all' ||
        (stockFilter === 'low' && isLow) ||
        (stockFilter === 'expiring' && isExp);
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.dosage_or_usage.toLowerCase().includes(q) ||
        p.batch_number.toLowerCase().includes(q);
      return matchCat && matchStock && matchQ;
    });
  }, [products, categoryFilter, stockFilter, searchQuery, soonDate]);

  const posCatalog = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return products.filter((p) => {
      const matchCat = posCategory === 'ALL' || p.category === posCategory;
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [products, posCategory, posSearch]);

  const cartRequiresOtc = cart.some((line) => line.product.requires_otc_acknowledgement === 1);
  const cartSubtotalNgn = cart.reduce(
    (sum, line) => sum + line.product.unit_price_ngn * line.quantity,
    0
  );
  const cartSubtotalCents = cart.reduce(
    (sum, line) => sum + line.product.unit_price_cents * line.quantity,
    0
  );
  const cartTotalUnits = cart.reduce((sum, line) => sum + line.quantity, 0);

  const parsedTendered = Number(cashTenderedNgn);
  const cashChangeNgn =
    paymentMethod === 'cash' &&
    cashTenderedNgn.trim() !== '' &&
    Number.isFinite(parsedTendered) &&
    cartSubtotalNgn > 0
      ? parsedTendered - cartSubtotalNgn
      : null;

  function addToCart(product: RetailProduct) {
    if (product.quantity_on_hand <= 0) return;
    if (product.expiry_date && product.expiry_date < todayDate) {
      setError(`Safety Block: '${product.name}' expired on ${product.expiry_date} and cannot be sold.`);
      return;
    }
    setError(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        if (existing.quantity >= product.quantity_on_hand) return prev;
        return prev.map((l) =>
          l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  }

  function updateCartQty(productId: number, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.product.id !== productId) return l;
          const next = Math.min(l.product.quantity_on_hand, l.quantity + delta);
          return { ...l, quantity: next };
        })
        .filter((l) => l.quantity > 0)
    );
  }

  function openEditProduct(product: RetailProduct) {
    setEditingProduct(product);
    setEditName(product.name);
    setEditCategory(product.category);
    setEditQty(String(product.quantity_on_hand));
    setEditReorder(String(product.reorder_threshold));
    setEditPriceNgn(String(product.unit_price_ngn));
    setEditCostNgn(String(product.unit_cost_ngn));
    setEditBatch(product.batch_number || '');
    setEditExpiry(product.expiry_date || '');
    setEditDosage(product.dosage_or_usage || '');
    setEditRequiresOtc(product.requires_otc_acknowledgement === 1);
  }

  async function handleSaveEditProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProduct) return;
    setError(null);
    setNotice(null);
    setSavingEdit(true);
    try {
      await apiRequest(`/api/retail/${config.department}/products/${editingProduct.id}`, {
        method: 'PUT',
        body: {
          name: editName.trim(),
          category: editCategory,
          quantityOnHand: Number(editQty),
          reorderThreshold: Number(editReorder),
          unitPriceNgn: Number(editPriceNgn),
          unitCostNgn: Number(editCostNgn),
          batchNumber: editBatch.trim(),
          expiryDate: editExpiry.trim() || null,
          dosageOrUsage: editDosage.trim(),
          requiresOtcAcknowledgement: editRequiresOtc,
        },
      });
      setNotice(`Updated '${editName.trim()}' (${editingProduct.sku}).`);
      setEditingProduct(null);
      await loadProducts();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product changes.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleAddProduct(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSavingProduct(true);
    try {
      await apiRequest(`/api/retail/${config.department}/products`, {
        method: 'POST',
        body: {
          sku: newSku.trim() || undefined,
          name: newName.trim(),
          category: newCategory,
          locationId: newLocationId,
          quantityOnHand: Number(newQty) || 0,
          reorderThreshold: Number(newReorder) || 5,
          unitPriceNgn: Number(newPriceNgn) || 0,
          unitCostNgn: Number(newCostNgn) || 0,
          batchNumber: newBatch.trim() || undefined,
          expiryDate: newExpiry || undefined,
          dosageOrUsage: newDosage.trim() || undefined,
          requiresOtcAcknowledgement: newRequiresOtc,
        },
      });
      const addedName = newName.trim();
      setNewSku('');
      setNewName('');
      setNewBatch('');
      setNewExpiry('');
      setNewDosage('');
      setShowAddForm(false);
      setNotice(`Added '${addedName}' to ${config.pageTitle} catalog.`);
      await loadProducts();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add product.');
    } finally {
      setSavingProduct(false);
    }
  }

  async function handleAdjustStock(product: RetailProduct, delta: number) {
    setError(null);
    try {
      await apiRequest(`/api/retail/${config.department}/products/${product.id}/adjust`, {
        method: 'PATCH',
        body: { delta },
      });
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to adjust stock.');
    }
  }

  async function handleSaveThreshold(product: RetailProduct) {
    const parsed = Math.max(0, Math.min(10000, Math.round(Number(thresholdDraft))));
    if (!Number.isFinite(parsed)) {
      setEditingThresholdId(null);
      return;
    }
    setError(null);
    try {
      await apiRequest(`/api/retail/${config.department}/products/${product.id}/adjust`, {
        method: 'PATCH',
        body: { reorderThreshold: parsed },
      });
      setEditingThresholdId(null);
      setNotice(`Updated reorder alert threshold for '${product.name}' to ${parsed}.`);
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update reorder threshold.');
    }
  }

  async function handleDeleteProduct(product: RetailProduct) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/retail/${config.department}/products/${product.id}`, {
        method: 'DELETE',
      });
      setNotice(`Removed '${product.name}' from catalog.`);
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove product.');
    }
  }

  async function handleCompleteSale(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (cart.length === 0) {
      setError('Add at least one item to the cart before recording a sale.');
      return;
    }
    if (cartRequiresOtc && !otcAcknowledged) {
      setError(
        'Please confirm that OTC dosage & safety usage guidance was reviewed with the customer.'
      );
      return;
    }
    if (paymentMethod === 'cash' && cashChangeNgn !== null && cashChangeNgn < 0) {
      setError(
        `Cash tendered (${formatNaira(parsedTendered)}) is less than the order total (${formatNaira(
          cartSubtotalNgn
        )}).`
      );
      return;
    }
    setSubmittingSale(true);
    try {
      const res = await apiRequest<{ sale: RetailSaleRecord }>(
        `/api/retail/${config.department}/sales`,
        {
          method: 'POST',
          body: {
            locationId: cart[0].product.location_id,
            customerName: customerName.trim() || 'Walk-In Customer',
            memberCode: memberCode.trim() || undefined,
            paymentMethod,
            paymentReference: paymentReference.trim() || undefined,
            notes: saleNotes.trim() || undefined,
            items: cart.map((l) => ({ productId: l.product.id, quantity: l.quantity })),
          },
        }
      );
      setLastReceipt(res.sale);
      setCart([]);
      setCustomerName('');
      setMemberCode('');
      setMemberSearchQuery('');
      setMemberSuggestions([]);
      setPaymentReference('');
      setCashTenderedNgn('');
      setSaleNotes('');
      setOtcAcknowledged(false);
      setNotice(
        `Sale completed (${res.sale.receipt_number}) — ${formatMoney(
          res.sale.subtotal_ngn,
          res.sale.subtotal_cents,
          currency
        )} recorded and stock updated.`
      );
      await Promise.all([loadProducts(), loadReport(reportRange, reportPaymentFilter)]);
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sale.');
    } finally {
      setSubmittingSale(false);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (clean.length < 2) {
      setError('Enter a category name with at least 2 characters.');
      return;
    }
    setError(null);
    setNotice(null);
    setSavingCategory(true);
    try {
      await apiRequest(`/api/retail/${config.department}/categories`, {
        method: 'POST',
        body: { name: clean },
      });
      setNewCategoryName('');
      setNotice(`Category '${clean}' added to ${config.pageTitle}.`);
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create category.');
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleDeleteCategory(cat: RetailCategoryRecord) {
    setError(null);
    setNotice(null);
    setDeletingCategoryId(cat.id);
    try {
      await apiRequest(`/api/retail/${config.department}/categories/${cat.id}`, {
        method: 'DELETE',
      });
      if (categoryFilter === cat.name) setCategoryFilter('ALL');
      if (posCategory === cat.name) setPosCategory('ALL');
      setNotice(`Removed category '${cat.name}'.`);
      await loadProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove category.');
    } finally {
      setDeletingCategoryId(null);
    }
  }

  async function handleDownloadXlsTemplate(combined: boolean) {
    setError(null);
    const token = getAuthToken();
    const url = combined
      ? '/api/retail/bulk-template-all.xls'
      : `/api/retail/${config.department}/bulk-template.xls`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setError('Unable to download .xls template right now.');
      return;
    }
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = combined
      ? 'authshield-drinks-snacks-accessories-template.xls'
      : config.department === 'recreational'
        ? 'authshield-drinks-snacks-bulk-template.xls'
        : 'authshield-accessories-health-bulk-template.xls';
    a.click();
    URL.revokeObjectURL(objUrl);
  }

  async function handleBulkUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!bulkFile) {
      setError('Choose a .xls, .xlsx, or .csv file to upload.');
      return;
    }
    if (bulkFile.size > 2 * 1024 * 1024) {
      setError('Selected file exceeds the 2 MB maximum upload limit.');
      return;
    }
    setError(null);
    setNotice(null);
    setBulkResult(null);
    setUploadingBulk(true);
    try {
      const arrayBuf = await bulkFile.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const contentBase64 = btoa(binary);

      const res = await apiRequest<RetailBulkUploadResult>(
        `/api/retail/${config.department}/bulk-upload`,
        {
          method: 'POST',
          body: {
            fileName: bulkFile.name,
            contentBase64,
            locationId: bulkLocationId,
            updateExistingBySku: bulkUpdateExisting,
          },
        }
      );
      setBulkResult(res);
      setBulkFile(null);
      setNotice(
        `Bulk import complete (${res.fileName}): ${res.insertedCount} added, ${res.updatedCount} updated` +
          (res.createdCategories.length > 0
            ? `, ${res.createdCategories.length} new categories created`
            : '') +
          '.'
      );
      await loadProducts();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk spreadsheet upload failed.');
    } finally {
      setUploadingBulk(false);
    }
  }

  async function handleExportCsv() {
    const token = getAuthToken();
    const res = await fetch(
      `/api/retail/${config.department}/sales-report.csv?range=${reportRange}&paymentMethod=${reportPaymentFilter}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `authshield-${config.department}-sales-${reportRange}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function buildReceiptPlainText(sale: RetailSaleRecord): string {
    const lines = [
      'KAYLIXSOFT AUTHSHIELD GYMNASTIC PRO 3.3.1',
      config.pageTitle.toUpperCase(),
      `Branch: ${sale.location_name}`,
      `Receipt: ${sale.receipt_number}`,
      `Date: ${new Date(sale.created_at).toLocaleString()}`,
      `Cashier: ${sale.sold_by_name}`,
      `Customer: ${sale.customer_name}${sale.member_code ? ` (${sale.member_code})` : ''}`,
      '----------------------------------------',
      ...sale.items.map(
        (i) =>
          `${i.product_name} x${i.quantity}  ${formatMoney(i.line_total_ngn, i.line_total_cents, currency)}`
      ),
      '----------------------------------------',
      `TOTAL: ${formatMoney(sale.subtotal_ngn, sale.subtotal_cents, currency)}`,
      `Payment: ${paymentMethodLabel(sale.payment_method)} (${sale.payment_reference})`,
      ...(sale.notes ? [`Notes: ${sale.notes}`] : []),
      'Thank you for visiting KaylixSoft Fitness!',
    ];
    return lines.join('\n');
  }

  async function handleCopyReceipt(sale: RetailSaleRecord) {
    try {
      await navigator.clipboard.writeText(buildReceiptPlainText(sale));
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2000);
    } catch {
      // Fallback ignored in restricted frames
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header & Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            {config.pageTitle}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{config.pageSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label={`${config.pageTitle} sections`}
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'inventory'}
              onClick={() => setActiveTab('inventory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'inventory'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Package className="w-3.5 h-3.5" aria-hidden="true" />
              {config.inventoryTabLabel}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sales'}
              onClick={() => setActiveTab('sales')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'sales'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
              {config.salesTabLabel}
              {cartTotalUnits > 0 && (
                <span className="font-mono tabular-nums text-[11px] text-blue-700 dark:text-blue-400 font-semibold">
                  ({cartTotalUnits})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'report'}
              onClick={() => setActiveTab('report')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'report'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              {config.reportTabLabel}
            </button>
          </div>
        </div>
      </div>

      {config.safetyBanner && (
        <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
          <span>{config.safetyBanner}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="hover:opacity-75"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active SKUs &amp; Units</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">
            {productsData?.summary.totalUnits ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {productsData?.summary.totalSkus ?? 0} catalog items tracked
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Retail Stock Value</div>
          <div className="font-mono text-2xl font-bold tabular-nums mt-1">
            {formatMoney(
              productsData?.summary.stockValueNgn ?? 0,
              productsData?.summary.stockValueCents ?? 0,
              currency
            )}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Current shelf valuation
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Sales Revenue ({reportRange === 'all' ? 'All Time' : reportRange.toUpperCase()})
          </div>
          <div className="font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {formatMoney(
              report?.summary.totalRevenueNgn ?? 0,
              report?.summary.totalRevenueCents ?? 0,
              currency
            )}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {report?.summary.transactionCount ?? 0} receipts · {report?.summary.totalUnitsSold ?? 0}{' '}
            units sold
          </div>
        </div>

        <div
          className={`bg-white dark:bg-[#0F1623] border rounded-xl p-4 ${
            (productsData?.summary.lowStockCount ?? 0) > 0
              ? 'border-red-300 dark:border-red-900/70'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {config.showHealthFields ? 'Low Stock / Expiry Watch' : 'Low-Stock Alerts'}
          </div>
          <div
            className={`font-mono text-2xl font-bold tabular-nums mt-1 ${
              (productsData?.summary.lowStockCount ?? 0) > 0
                ? 'text-red-700 dark:text-red-400'
                : (productsData?.summary.expiringCount ?? 0) > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {productsData?.summary.lowStockCount ?? 0}
            {config.showHealthFields ? ` / ${productsData?.summary.expiringCount ?? 0}` : ''}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {config.showHealthFields
              ? 'Reorder alerts / expiring within 45d'
              : 'Items at or below reorder threshold'}
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: INVENTORY & STOCK CATALOG                                  */}
      {/* ================================================================= */}
      {activeTab === 'inventory' && (
        <div className="space-y-5">
          {/* Low-Stock Red Reorder Notification Banner */}
          {lowStockItems.length > 0 && (
            <div className="p-4 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50/90 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <div>
                  <div className="font-semibold">
                    Low-Stock Reorder Alert: {lowStockItems.length}{' '}
                    {lowStockItems.length === 1 ? 'item requires' : 'items require'} immediate
                    restocking
                  </div>
                  <div className="text-[11px] text-red-700 dark:text-red-300 mt-0.5">
                    {lowStockItems
                      .slice(0, 4)
                      .map((i) => `${i.name} (${i.quantity_on_hand}/${i.reorder_threshold})`)
                      .join(' · ')}
                    {lowStockItems.length > 4 ? ` · +${lowStockItems.length - 4} more` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStockFilter(stockFilter === 'low' ? 'all' : 'low')}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/50 whitespace-nowrap"
              >
                {stockFilter === 'low' ? 'Show All Items' : 'Filter Needs Reorder'}
              </button>
            </div>
          )}

          {/* Staff +/- Category Manager Panel */}
          {showCategoryManager && productsData?.canManageCatalog && (
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                    <Tags className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                    Manage Department Categories (+ / -)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Create new categories or remove unused categories for {config.pageTitle}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCategoryManager(false)}
                  aria-label="Close category manager"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleAddCategory} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  maxLength={60}
                  placeholder={
                    config.showHealthFields
                      ? 'New category (e.g. Resistance Bands, Vitamins)'
                      : 'New category (e.g. Energy Drinks, Protein Bars)'
                  }
                  className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={savingCategory}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {savingCategory ? 'Adding...' : 'Add Category'}
                </button>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg">
                {categoryRecords.map((cat) => (
                  <div
                    key={cat.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {cat.name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500 tabular-nums">
                        {cat.productCount} {cat.productCount === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={deletingCategoryId === cat.id || cat.productCount > 0}
                      title={
                        cat.productCount > 0
                          ? 'Reassign or delete products in this category before removing it'
                          : `Remove category ${cat.name}`
                      }
                      onClick={() => handleDeleteCategory(cat)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-700 hover:border-red-300 dark:hover:text-red-400 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Minus className="w-3 h-3" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bulk Upload .xls Panel */}
          {showBulkUpload && productsData?.canManageCatalog && (
            <form
              onSubmit={handleBulkUploadSubmit}
              className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                    <FileSpreadsheet
                      className="w-4 h-4 text-emerald-700 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    Bulk Upload Inventory (.xls / .xlsx / .csv)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Download the ready-to-edit .xls Excel template, add drinks, snacks, or
                    accessories, then upload to bulk-import up to 500 items at once.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkUpload(false)}
                  aria-label="Close bulk upload panel"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadXlsTemplate(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 font-medium whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {config.department === 'recreational'
                    ? 'Download Drinks & Snacks .xls Template'
                    : 'Download Accessories & Health .xls Template'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadXlsTemplate(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                  Download Combined Drinks, Snacks &amp; Accessories .xls
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block font-medium mb-1">Spreadsheet File (.xls, .xlsx, .csv)</label>
                  <input
                    type="file"
                    accept=".xls,.xlsx,.csv,.tsv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                    onChange={(e) => setBulkFile(e.target.files?.[0] ?? null)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 file:mr-3 file:py-1 file:px-2.5 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-blue-700 file:text-white hover:file:bg-blue-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Default Branch (if omitted in file)</label>
                  <select
                    value={bulkLocationId}
                    onChange={(e) => setBulkLocationId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkUpdateExisting}
                      onChange={(e) => setBulkUpdateExisting(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    Update existing SKUs
                  </label>
                  <button
                    type="submit"
                    disabled={uploadingBulk || !bulkFile}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium disabled:opacity-50 whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingBulk ? 'Importing...' : 'Import Sheet'}
                  </button>
                </div>
              </div>

              {bulkResult && (
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Import Summary — {bulkResult.fileName}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                    Added: <strong className="text-emerald-700 dark:text-emerald-400">{bulkResult.insertedCount}</strong>{' '}
                    · Updated: <strong className="text-blue-700 dark:text-blue-400">{bulkResult.updatedCount}</strong>{' '}
                    · Skipped: <strong>{bulkResult.skippedCount}</strong>
                    {bulkResult.createdCategories.length > 0 && (
                      <span> · New Categories: {bulkResult.createdCategories.join(', ')}</span>
                    )}
                  </div>
                  {bulkResult.warnings.length > 0 && (
                    <ul className="text-[11px] text-amber-700 dark:text-amber-400 list-disc pl-4 space-y-0.5">
                      {bulkResult.warnings.slice(0, 6).map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </form>
          )}

          {showAddForm && productsData?.canManageCatalog && (
            <form
              onSubmit={handleAddProduct}
              className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-display text-sm font-semibold">{config.addButtonLabel}</h3>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  aria-label="Close form"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={
                      config.showHealthFields
                        ? 'e.g. Electrolyte Cramp Relief Tabs'
                        : 'e.g. Berry Whey Smoothie 500ml'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Category</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {activeCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Branch Location</label>
                  <select
                    value={newLocationId}
                    onChange={(e) => setNewLocationId(Number(e.target.value))}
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
                  <label className="block font-medium mb-1">SKU Code (optional)</label>
                  <input
                    type="text"
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value.toUpperCase())}
                    placeholder="Auto-generated if blank"
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Opening Stock</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={newQty}
                      onChange={(e) => setNewQty(e.target.value)}
                      className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Reorder Level</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={newReorder}
                      onChange={(e) => setNewReorder(e.target.value)}
                      className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">Selling Price (₦)</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={newPriceNgn}
                      onChange={(e) => setNewPriceNgn(e.target.value)}
                      className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Unit Cost (₦)</label>
                    <input
                      type="number"
                      min={0}
                      value={newCostNgn}
                      onChange={(e) => setNewCostNgn(e.target.value)}
                      className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium mb-1">Batch / Lot Number</label>
                  <input
                    type="text"
                    value={newBatch}
                    onChange={(e) => setNewBatch(e.target.value.toUpperCase())}
                    placeholder="e.g. LOT-2026-09"
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Expiry Date (if perishable / OTC)</label>
                  <input
                    type="date"
                    value={newExpiry}
                    onChange={(e) => setNewExpiry(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">
                    {config.showHealthFields ? 'Dosage / Usage Guidance' : 'Serving / Prep Note'}
                  </label>
                  <input
                    type="text"
                    value={newDosage}
                    onChange={(e) => setNewDosage(e.target.value)}
                    placeholder={
                      config.showHealthFields
                        ? 'e.g. Apply thin layer 2x daily or 1 scoop post-workout'
                        : 'e.g. Serve chilled · 25g protein'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>

              {config.showHealthFields && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newRequiresOtc}
                    onChange={(e) => setNewRequiresOtc(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  Require OTC safety &amp; usage acknowledgement at checkout before dispensing
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct}
                  className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium disabled:opacity-50 whitespace-nowrap"
                >
                  {savingProduct ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      categoryFilter === 'ALL'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    All ({products.length})
                  </button>
                  {activeCategories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {/* Stock Status Filter */}
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setStockFilter('all')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      stockFilter === 'all'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    All Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockFilter('low')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      stockFilter === 'low'
                        ? 'bg-red-600 text-white shadow-xs'
                        : lowStockItems.length > 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Needs Reorder ({lowStockItems.length})
                  </button>
                  {(config.showHealthFields || expiringItems.length > 0) && (
                    <button
                      type="button"
                      onClick={() => setStockFilter('expiring')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        stockFilter === 'expiring'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : expiringItems.length > 0
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Expiry Watch ({expiringItems.length})
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search item, SKU, batch..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 w-52"
                  />
                </div>
                {productsData?.canManageCatalog && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCategoryManager((v) => !v);
                        setShowBulkUpload(false);
                        setShowAddForm(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Tags className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                      +/- Categories
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBulkUpload((v) => !v);
                        setShowCategoryManager(false);
                        setShowAddForm(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                      Bulk Upload .xls
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddForm((v) => !v);
                        setShowCategoryManager(false);
                        setShowBulkUpload(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      {config.addButtonLabel}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-medium">Product &amp; SKU</th>
                    <th className="py-2.5 px-3 font-medium">Category &amp; Branch</th>
                    <th className="py-2.5 px-3 font-medium">
                      {config.showHealthFields ? 'Batch / Expiry & Guidance' : 'Batch / Expiry'}
                    </th>
                    <th className="py-2.5 px-3 text-right font-medium">Unit Price</th>
                    <th className="py-2.5 px-3 text-right font-medium">Stock &amp; Min</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Loading catalog...
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        {config.emptyInventoryHint}
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((item) => {
                      const isLow = item.quantity_on_hand <= item.reorder_threshold;
                      const isExpired = Boolean(item.expiry_date && item.expiry_date < todayDate);
                      const isExpiringSoon = Boolean(
                        item.expiry_date && !isExpired && item.expiry_date <= soonDate
                      );
                      const rowHighlight =
                        isLow || isExpired
                          ? 'bg-red-50/70 dark:bg-red-950/20 hover:bg-red-50 dark:hover:bg-red-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-900/40';

                      return (
                        <tr key={item.id} className={`${rowHighlight} transition-colors`}>
                          <td className="py-3 pr-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                              <span>{item.name}</span>
                              {isLow && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-400">
                                  {item.quantity_on_hand === 0 ? 'Out of Stock' : 'Reorder'}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {item.sku}
                              {item.requires_otc_acknowledgement === 1 ? ' · OTC Guidance' : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="text-slate-800 dark:text-slate-200">{item.category}</div>
                            <div className="text-[11px] text-slate-500">{item.location_name}</div>
                          </td>
                          <td className="py-3 px-3 max-w-xs">
                            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {item.batch_number || 'Standard Lot'}
                              {item.expiry_date ? (
                                <span
                                  className={`ml-1.5 font-semibold ${
                                    isExpired
                                      ? 'text-red-700 dark:text-red-400'
                                      : isExpiringSoon
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  · Exp {item.expiry_date}
                                  {isExpired ? ' (EXPIRED)' : isExpiringSoon ? ' (Soon)' : ''}
                                </span>
                              ) : (
                                ' · Non-perishable'
                              )}
                            </div>
                            {item.dosage_or_usage && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[260px]">
                                {item.dosage_or_usage}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                            <div>
                              {formatMoney(item.unit_price_ngn, item.unit_price_cents, currency)}
                            </div>
                            {item.unit_cost_ngn > 0 && (
                              <div className="text-[10px] text-slate-400">
                                Cost {formatNaira(item.unit_cost_ngn)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div
                              className={`font-bold ${
                                isLow
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {item.quantity_on_hand}
                            </div>
                            {editingThresholdId === item.id ? (
                              <div className="inline-flex items-center gap-1 mt-0.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={10000}
                                  value={thresholdDraft}
                                  onChange={(e) => setThresholdDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveThreshold(item);
                                    if (e.key === 'Escape') setEditingThresholdId(null);
                                  }}
                                  aria-label={`Reorder threshold for ${item.name}`}
                                  className="w-14 px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded border border-blue-500 bg-white dark:bg-slate-900 text-right"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveThreshold(item)}
                                  aria-label="Save threshold"
                                  className="p-0.5 text-emerald-700 dark:text-emerald-400 hover:opacity-75"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingThresholdId(null)}
                                  aria-label="Cancel threshold edit"
                                  className="p-0.5 text-slate-400 hover:text-slate-600"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingThresholdId(item.id);
                                  setThresholdDraft(String(item.reorder_threshold));
                                }}
                                title="Click to edit low-stock reorder threshold"
                                className="text-[10px] text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 underline decoration-dotted underline-offset-2"
                              >
                                Min {item.reorder_threshold}
                              </button>
                            )}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleAdjustStock(item, -1)}
                                disabled={item.quantity_on_hand <= 0}
                                aria-label={`Decrease stock for ${item.name}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAdjustStock(item, 1)}
                                aria-label={`Increase stock for ${item.name}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAdjustStock(item, 10)}
                                title={`Quick restock +10 units for ${item.name}`}
                                className="px-1.5 py-1 text-[10px] font-mono font-semibold rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                              >
                                +10
                              </button>
                              <button
                                type="button"
                                disabled={item.quantity_on_hand <= 0 || isExpired}
                                onClick={() => {
                                  addToCart(item);
                                  setActiveTab('sales');
                                }}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40"
                              >
                                Sell
                              </button>
                              {productsData?.canManageCatalog && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditProduct(item)}
                                    aria-label={`Edit ${item.name}`}
                                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-700 hover:border-blue-300 dark:hover:text-blue-400"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteProduct(item)}
                                    aria-label={`Delete ${item.name}`}
                                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 hover:border-red-300"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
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
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: POINT OF SALE & RECEIPT GENERATION                         */}
      {/* ================================================================= */}
      {activeTab === 'sales' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Product Picker */}
          <div className="xl:col-span-7 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-sm font-semibold">Select Items to Sell</h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter POS category"
                  value={posCategory}
                  onChange={(e) => setPosCategory(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  <option value="ALL">All Categories</option>
                  {activeCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={posSearch}
                    onChange={(e) => setPosSearch(e.target.value)}
                    placeholder="Search catalog..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 w-44"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {posCatalog.map((item) => {
                const isExpired = Boolean(item.expiry_date && item.expiry_date < todayDate);
                const outOfStock = item.quantity_on_hand <= 0;
                const isLow = item.quantity_on_hand <= item.reorder_threshold;
                const inCart = cart.find((l) => l.product.id === item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={outOfStock || isExpired}
                    onClick={() => addToCart(item)}
                    className={`text-left p-3.5 rounded-xl border transition-colors disabled:opacity-50 space-y-1.5 ${
                      inCart
                        ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                        : isLow && !outOfStock
                          ? 'border-red-200 dark:border-red-900/60 hover:border-blue-500/70 bg-red-50/30 dark:bg-red-950/10'
                          : 'border-slate-200 dark:border-slate-800 hover:border-blue-500/70 bg-slate-50/40 dark:bg-slate-900/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                        {item.name}
                      </div>
                      <span className="font-mono tabular-nums text-xs font-bold text-blue-700 dark:text-blue-400 shrink-0">
                        {formatMoney(item.unit_price_ngn, item.unit_price_cents, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        {item.category} · {item.location_name}
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          isExpired || outOfStock || isLow ? 'text-red-700 dark:text-red-400 font-semibold' : ''
                        }`}
                      >
                        {isExpired
                          ? 'EXPIRED'
                          : outOfStock
                            ? 'Out of stock'
                            : `${item.quantity_on_hand} left`}
                        {inCart ? ` · In cart: ${inCart.quantity}` : ''}
                      </span>
                    </div>
                    {config.showHealthFields && item.dosage_or_usage && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.dosage_or_usage}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Checkout Cart & Payment */}
          <form
            onSubmit={handleCompleteSale}
            className="xl:col-span-5 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                Order Checkout ({cartTotalUnits} {cartTotalUnits === 1 ? 'unit' : 'units'})
              </h3>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-[11px] text-red-600 dark:text-red-400 hover:underline"
                >
                  Clear Cart
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center text-slate-500 dark:text-slate-400">
                Click any product on the left to add it to the sales receipt.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {cart.map((line) => (
                  <div key={line.product.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {line.product.name}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        {formatMoney(
                          line.product.unit_price_ngn,
                          line.product.unit_price_cents,
                          currency
                        )}{' '}
                        × {line.quantity}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.id, -1)}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-mono tabular-nums font-semibold">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.product.id, 1)}
                        disabled={line.quantity >= line.product.quantity_on_hand}
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm font-bold">
              <span>Total Due</span>
              <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                {formatMoney(cartSubtotalNgn, cartSubtotalCents, currency)}
              </span>
            </div>

            {/* Quick Member Lookup */}
            <div className="relative">
              <label className="block font-medium mb-1">Link Gym Member (optional search)</label>
              <div className="relative">
                <UserSearch
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={memberSearchQuery}
                  onFocus={() => setMemberSearchOpen(true)}
                  onBlur={() => setTimeout(() => setMemberSearchOpen(false), 180)}
                  onChange={(e) => {
                    setMemberSearchQuery(e.target.value);
                    setMemberSearchOpen(true);
                  }}
                  placeholder="Type member name or MEM- code to auto-fill..."
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              {memberSearchOpen && memberSuggestions.length > 0 && (
                <div className="absolute z-20 left-0 right-0 mt-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1623] shadow-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto">
                  {memberSuggestions.map((m) => (
                    <button
                      key={m.member_code}
                      type="button"
                      onMouseDown={() => {
                        setCustomerName(m.full_name);
                        setMemberCode(m.member_code);
                        setMemberSearchQuery('');
                        setMemberSuggestions([]);
                        setMemberSearchOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-900 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {m.full_name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {m.plan_name} · {m.location_name}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-blue-700 dark:text-blue-400 shrink-0">
                        {m.member_code}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Customer Name</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Walk-In Customer or Member"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Member Code (optional)</label>
                <input
                  type="text"
                  value={memberCode}
                  onChange={(e) => setMemberCode(e.target.value.toUpperCase())}
                  placeholder="e.g. MEM-1041"
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium mb-1.5">Payment Method</label>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(['cash', 'bank_transfer', 'pos_card'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(m);
                      setPaymentReference('');
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      paymentMethod === m
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {paymentMethodLabel(m)}
                  </button>
                ))}
              </div>
            </div>

            {paymentMethod === 'cash' && cartSubtotalNgn > 0 && (
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-medium mb-1">Cash Tendered (₦)</label>
                  <input
                    type="number"
                    min={0}
                    value={cashTenderedNgn}
                    onChange={(e) => setCashTenderedNgn(e.target.value)}
                    placeholder={String(cartSubtotalNgn)}
                    className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                  <div className="text-[10px] text-slate-500">Change Due</div>
                  <div
                    className={`font-mono text-sm font-bold tabular-nums ${
                      cashChangeNgn !== null && cashChangeNgn < 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {cashChangeNgn === null
                      ? '—'
                      : cashChangeNgn < 0
                        ? `Short ${formatNaira(Math.abs(cashChangeNgn))}`
                        : formatNaira(cashChangeNgn)}
                  </div>
                </div>
              </div>
            )}

            {paymentMethod === 'bank_transfer' && (
              <div>
                <label className="block font-medium mb-1">
                  Bank Transfer Reference (Last 6 Digits)
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  pattern="\d{6}"
                  value={paymentReference}
                  onChange={(e) =>
                    setPaymentReference(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="e.g. 482910"
                  className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            )}

            {paymentMethod === 'pos_card' && (
              <div>
                <label className="block font-medium mb-1">POS Receipt Serial Code</label>
                <input
                  type="text"
                  required
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value.toUpperCase())}
                  placeholder="e.g. POS-883419"
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            )}

            <div>
              <label className="block font-medium mb-1">Order / Dispensing Notes (optional)</label>
              <input
                type="text"
                value={saleNotes}
                onChange={(e) => setSaleNotes(e.target.value)}
                placeholder="Optional note on order or recovery guidance"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            {cartRequiresOtc && (
              <label className="flex items-start gap-2 p-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 text-[11px] text-amber-900 dark:text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={otcAcknowledged}
                  onChange={(e) => setOtcAcknowledged(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  I confirm that OTC dosage/usage guidance and expiry dates have been verified for
                  the health/recovery product(s) in this order.
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={submittingSale || cart.length === 0}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold disabled:opacity-50 transition-colors"
            >
              {submittingSale ? 'Processing Sale...' : config.checkoutButtonLabel}
            </button>

            {lastReceipt && (
              <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/20 space-y-2">
                <div className="flex items-center justify-between font-semibold text-emerald-800 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" />
                    Receipt {lastReceipt.receipt_number}
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(lastReceipt.subtotal_ngn, lastReceipt.subtotal_cents, currency)}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  {lastReceipt.customer_name} · {paymentMethodLabel(lastReceipt.payment_method)} (
                  {lastReceipt.payment_reference}) · {lastReceipt.items_count} unit(s)
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptModal(lastReceipt)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                >
                  <Printer className="w-3 h-3" />
                  View / Print Receipt
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: SALES REPORT, SHIFT CASH-UP & ANALYTICS                    */}
      {/* ================================================================= */}
      {activeTab === 'report' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'today', label: 'Today' },
                    { id: '7d', label: 'Last 7 Days' },
                    { id: '30d', label: 'Last 30 Days' },
                    { id: 'all', label: 'All Time' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setReportRange(r.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      reportRange === r.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filter report by payment method"
                value={reportPaymentFilter}
                onChange={(e) =>
                  setReportPaymentFilter(e.target.value as 'all' | RetailPaymentMethod)
                }
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="all">All Payment Methods</option>
                <option value="cash">Cash Only</option>
                <option value="bank_transfer">Bank Transfer Only</option>
                <option value="pos_card">POS Card Only</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadReport(reportRange, reportPaymentFilter)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Refresh Report
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export Sales CSV
              </button>
            </div>
          </div>

          {/* Profit & Basket Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Gross Revenue</div>
              <div className="font-mono text-xl font-bold tabular-nums mt-1">
                {formatMoney(
                  report?.summary.totalRevenueNgn ?? 0,
                  report?.summary.totalRevenueCents ?? 0,
                  currency
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                {report?.summary.transactionCount ?? 0} receipts ·{' '}
                {report?.summary.totalUnitsSold ?? 0} units
              </div>
            </div>
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Estimated Gross Profit
              </div>
              <div className="font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                {formatNaira(report?.summary.grossProfitNgn ?? 0)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                Margin: {report?.summary.grossMarginPct ?? 0}%
              </div>
            </div>
            <div className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Average Receipt Value
              </div>
              <div className="font-mono text-xl font-bold tabular-nums mt-1">
                {formatNaira(report?.summary.averageOrderNgn ?? 0)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Mean basket per checkout
              </div>
            </div>
          </div>

          {/* Breakdowns: By Category, By Payment Method & Shift Cashier Reconciliation */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold">Revenue by Category</h3>
              {reportLoading ? (
                <div className="py-6 text-xs text-slate-400 text-center">Loading breakdown...</div>
              ) : !report || report.byCategory.length === 0 ? (
                <div className="py-6 text-xs text-slate-500 text-center">
                  No sales recorded in this date range.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {report.byCategory.map((cat) => (
                    <div key={cat.category} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {cat.category}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          {cat.unitsSold} units sold
                        </div>
                      </div>
                      <div className="font-mono tabular-nums font-semibold">
                        {formatMoney(cat.revenueNgn, cat.revenueCents, currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold">Payment Settlement</h3>
              {reportLoading ? (
                <div className="py-6 text-xs text-slate-400 text-center">Loading breakdown...</div>
              ) : !report || report.byPaymentMethod.length === 0 ? (
                <div className="py-6 text-xs text-slate-500 text-center">
                  No sales recorded in this date range.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {report.byPaymentMethod.map((pm) => (
                    <div
                      key={pm.paymentMethod}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {paymentMethodLabel(pm.paymentMethod)}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          {pm.transactions} transaction(s)
                        </div>
                      </div>
                      <div className="font-mono tabular-nums font-semibold">
                        {formatMoney(pm.revenueNgn, pm.revenueCents, currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Shift Cash-Up by Staff
              </h3>
              {reportLoading ? (
                <div className="py-6 text-xs text-slate-400 text-center">Loading breakdown...</div>
              ) : !report || !report.byStaff || report.byStaff.length === 0 ? (
                <div className="py-6 text-xs text-slate-500 text-center">
                  No cashier shifts recorded in this filter.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {report.byStaff.map((st) => (
                    <div
                      key={st.staffName}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {st.staffName}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">
                          {st.transactions} receipts · {st.unitsSold} units
                        </div>
                      </div>
                      <div className="font-mono tabular-nums font-semibold shrink-0">
                        {formatMoney(st.revenueNgn, st.revenueCents, currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Top-Selling Products */}
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold">Top-Selling Products</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Product</th>
                    <th className="py-2 px-3 font-medium">Category</th>
                    <th className="py-2 px-3 text-right font-medium">Units Sold</th>
                    <th className="py-2 pl-3 text-right font-medium">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {!report || report.topProducts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        No product sales in selected range.
                      </td>
                    </tr>
                  ) : (
                    report.topProducts.map((tp) => (
                      <tr key={tp.sku}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {tp.productName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">{tp.sku}</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {tp.category}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {tp.unitsSold}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold">
                          {formatMoney(tp.revenueNgn, tp.revenueCents, currency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Itemized Sales Ledger */}
          <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold">Itemized Sales Ledger</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-medium">Receipt &amp; Time</th>
                    <th className="py-2.5 px-3 font-medium">Customer &amp; Branch</th>
                    <th className="py-2.5 px-3 font-medium">Items</th>
                    <th className="py-2.5 px-3 font-medium">Payment</th>
                    <th className="py-2.5 px-3 text-right font-medium">Total</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {!report || report.sales.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No sales transactions recorded yet for this period.
                      </td>
                    </tr>
                  ) : (
                    report.sales.map((sale) => (
                      <tr key={sale.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {sale.receipt_number}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {new Date(sale.created_at).toLocaleString()}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {sale.customer_name}
                            {sale.member_code ? ` (${sale.member_code})` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {sale.location_name} · Cashier: {sale.sold_by_name}
                          </div>
                        </td>
                        <td className="py-3 px-3 max-w-xs">
                          <div className="text-slate-800 dark:text-slate-200">
                            {sale.items
                              .map((i) => `${i.product_name} ×${i.quantity}`)
                              .join(', ')}
                          </div>
                          {sale.notes && (
                            <div className="text-[11px] text-slate-500 truncate">{sale.notes}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium">
                            {paymentMethodLabel(sale.payment_method)}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {sale.payment_reference}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                          {formatMoney(sale.subtotal_ngn, sale.subtotal_cents, currency)}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setReceiptModal(sale)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Receipt className="w-3 h-3" />
                            View
                          </button>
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

      {/* ================================================================= */}
      {/* MODAL: EDIT PRODUCT DETAILS                                       */}
      {/* ================================================================= */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${editingProduct.name}`}
        >
          <form
            onSubmit={handleSaveEditProduct}
            className="w-full max-w-xl bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-display text-sm font-semibold">Edit Catalog Item</h3>
                <div className="font-mono text-[11px] text-slate-500">{editingProduct.sku}</div>
              </div>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="Close edit dialog"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium mb-1">Product Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {activeCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Stock on Hand</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value)}
                  className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Low-Stock Reorder Threshold</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editReorder}
                  onChange={(e) => setEditReorder(e.target.value)}
                  className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Selling Price (₦)</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editPriceNgn}
                  onChange={(e) => setEditPriceNgn(e.target.value)}
                  className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Unit Cost (₦)</label>
                <input
                  type="number"
                  min={0}
                  value={editCostNgn}
                  onChange={(e) => setEditCostNgn(e.target.value)}
                  className="w-full px-3 py-2 font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Batch / Lot Number</label>
                <input
                  type="text"
                  value={editBatch}
                  onChange={(e) => setEditBatch(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Expiry Date</label>
                <input
                  type="date"
                  value={editExpiry}
                  onChange={(e) => setEditExpiry(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">
                  {config.showHealthFields ? 'Dosage / Usage Guidance' : 'Serving / Prep Note'}
                </label>
                <input
                  type="text"
                  value={editDosage}
                  onChange={(e) => setEditDosage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            {config.showHealthFields && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editRequiresOtc}
                  onChange={(e) => setEditRequiresOtc(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                Require OTC safety &amp; usage acknowledgement at checkout
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: PRINTABLE / COPYABLE THERMAL RECEIPT                       */}
      {/* ================================================================= */}
      {receiptModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Receipt ${receiptModal.receipt_number}`}
        >
          <div className="w-full max-w-md bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs shadow-xl">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-dashed border-slate-300 dark:border-slate-700">
              <div>
                <div className="font-display text-sm font-extrabold">
                  <span className="text-[#F97316]">KaylixSoft</span>{' '}
                  <span className="text-[#1D4ED8] dark:text-[#60A5FA]">Auth</span>
                  <span className="text-black dark:text-slate-100">Shield</span>
                </div>
                <div className="text-[11px] text-slate-500">{config.pageTitle}</div>
                <div className="text-[11px] text-slate-500">{receiptModal.location_name}</div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                aria-label="Close receipt modal"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
              <div className="flex justify-between">
                <span>Receipt #:</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {receiptModal.receipt_number}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>{new Date(receiptModal.created_at).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span>Customer:</span>
                <span>
                  {receiptModal.customer_name}
                  {receiptModal.member_code ? ` (${receiptModal.member_code})` : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Cashier:</span>
                <span>{receiptModal.sold_by_name}</span>
              </div>
              <div className="flex justify-between">
                <span>Payment:</span>
                <span>
                  {paymentMethodLabel(receiptModal.payment_method)} ·{' '}
                  {receiptModal.payment_reference}
                </span>
              </div>
            </div>

            <div className="border-y border-dashed border-slate-300 dark:border-slate-700 py-3 space-y-2">
              {receiptModal.items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {item.product_name}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {item.quantity} ×{' '}
                      {formatMoney(item.unit_price_ngn, item.unit_price_cents, currency)}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums font-semibold shrink-0">
                    {formatMoney(item.line_total_ngn, item.line_total_cents, currency)}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-sm font-bold">
              <span>TOTAL PAID</span>
              <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                {formatMoney(receiptModal.subtotal_ngn, receiptModal.subtotal_cents, currency)}
              </span>
            </div>

            {receiptModal.notes && (
              <div className="text-[11px] text-slate-500 italic">Note: {receiptModal.notes}</div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleCopyReceipt(receiptModal)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap"
              >
                {copiedReceipt ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedReceipt ? 'Copied' : 'Copy Text'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
