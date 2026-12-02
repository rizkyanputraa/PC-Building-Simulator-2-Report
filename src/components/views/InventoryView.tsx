import { Fragment, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ClipboardList,
  ClipboardPlus,
  Cpu,
  Download,
  History,
  Layers,
  Package,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import {
  computeInventoryTotalsFromParts,
  computeLowStockRestockAlerts,
  computePartMovements,
  getInTransitShipments,
  type LowStockRestockAlert,
  type MovementStatus,
  type PartMovementInfo,
} from '../../lib/accounting.ts';
import { DEFAULT_START_DATE_ISO, PART_CATEGORIES, type TransactionType } from '../../lib/constants.ts';
import {
  buildInventoryCsv,
  sanitizeFileSlug,
  triggerBlobDownload,
} from '../../lib/exportBackup.ts';
import { getTransactionTypeMetaLocalized } from '../../lib/i18n.ts';
import { buildPartStockLedger } from '../../lib/stockAndForecast.ts';
import type { WorkshopState } from '../../lib/seedData.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedBar,
  AnimatedNumber,
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  MarqueeText,
  QuickCartRestockButton,
  SegmentedTabs,
  SlideOverDrawer,
  StaggerCard,
  SurfaceCard,
  UrgentPulseDot,
  ValueFlashHighlight,
  triggerFlyToCart,
} from '../MotionPrimitives.tsx';

interface InventoryViewProps {
  state: WorkshopState;
  onAdjustStock: (partId: number, newStock: number, reason: string, date: string) => Promise<void>;
  onAddToNeeds: (item: {
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
  }) => Promise<void>;
  onAddToCart: (item: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
  }) => Promise<void>;
  onOpenCart: () => void;
  onMarkShipmentDelivered?: (txId: number) => Promise<void>;
  onGoToNeeds: () => void;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

type SortField = 'name' | 'stock' | 'value' | 'movement';

export function InventoryView({
  state,
  onAdjustStock,
  onAddToNeeds,
  onAddToCart,
  onOpenCart,
  onGoToNeeds,
  onNotify,
}: InventoryViewProps) {
  const { lang, tx, formatDate, formatMoney, formatNum } = useLanguage();
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const sym = state.settings.currencySymbol;

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [moveFilter, setMoveFilter] = useState<string>('ALL');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'AVAILABLE' | 'EMPTY'>('ALL');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [groupByCategory, setGroupByCategory] = useState(false);

  const [detailPart, setDetailPart] = useState<PartMovementInfo | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'in' | 'out' | 'adjust'>('all');
  const [adjustPart, setAdjustPart] = useState<PartMovementInfo | null>(null);
  const [adjustNewStock, setAdjustNewStock] = useState('0');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustDate, setAdjustDate] = useState(today);
  const [needsAddedMsg, setNeedsAddedMsg] = useState<string | null>(null);
  const [addingCartPartId, setAddingCartPartId] = useState<number | null>(null);
  const [batchAddingCart, setBatchAddingCart] = useState(false);
  const [showAllAlerts, setShowAllAlerts] = useState(false);

  const invTotals = useMemo(() => computeInventoryTotalsFromParts(state.parts), [state.parts]);
  const movementRows = useMemo(
    () => computePartMovements(state.parts, state.transactions, state.settings, today),
    [state.parts, state.transactions, state.settings, today]
  );

  const lowStockAlerts = useMemo(
    () =>
      computeLowStockRestockAlerts({
        parts: state.parts,
        transactions: state.transactions,
        settings: state.settings,
        referenceDate: today,
        cartItems: state.cartItems || [],
        pendingDeliveries: state.pendingDeliveries || [],
        needsItems: state.needsItems || [],
      }),
    [
      state.parts,
      state.transactions,
      state.settings,
      today,
      state.cartItems,
      state.pendingDeliveries,
      state.needsItems,
    ]
  );

  const nextDayBatchAlerts = useMemo(
    () => lowStockAlerts.filter((a) => a.recommendedDelivery === 'next_day'),
    [lowStockAlerts]
  );

  const lowStockAlertByPartId = useMemo(() => {
    const map = new Map<number, LowStockRestockAlert>();
    for (const a of lowStockAlerts) map.set(a.partId, a);
    return map;
  }, [lowStockAlerts]);

  const inTransitShipments = useMemo(
    () => getInTransitShipments(state.transactions),
    [state.transactions]
  );

  const inTransitQtyByPartKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of inTransitShipments) {
      const key = (t.partName || '').trim().toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + Math.abs(t.qty ?? 0));
    }
    return map;
  }, [inTransitShipments]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movementRows
      .filter((r) => {
        if (catFilter !== 'ALL' && r.category !== catFilter) return false;
        if (moveFilter === 'NEW') {
          if (!r.isNewObservation) return false;
        } else if (moveFilter === 'Slow Moving') {
          if (r.status !== 'Slow Moving' || r.isNewObservation) return false;
        } else if (moveFilter !== 'ALL' && r.status !== moveFilter) {
          return false;
        }
        if (stockFilter === 'AVAILABLE' && r.stock <= 0) return false;
        if (stockFilter === 'EMPTY' && r.stock > 0) return false;
        if (q && !r.partName.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'name') cmp = a.partName.localeCompare(b.partName);
        else if (sortField === 'stock') cmp = a.stock - b.stock;
        else if (sortField === 'movement') {
          cmp =
            (a.weightedDailyRate ?? 0) - (b.weightedDailyRate ?? 0) ||
            a.activeDays - b.activeDays ||
            a.outCount - b.outCount;
        } else cmp = a.inventoryValue - b.inventoryValue;
        return sortAsc ? cmp : -cmp;
      });
  }, [movementRows, search, catFilter, moveFilter, stockFilter, sortField, sortAsc]);

  const tableTotals = useMemo(
    () =>
      filteredRows.reduce(
        (acc, r) => ({
          stock: acc.stock + r.stock,
          value: acc.value + r.inventoryValue,
        }),
        { stock: 0, value: 0 }
      ),
    [filteredRows]
  );

  const groupedRows = useMemo(() => {
    const map = new Map<string, PartMovementInfo[]>();
    for (const row of filteredRows) {
      const list = map.get(row.category) || [];
      list.push(row);
      map.set(row.category, list);
    }
    return Array.from(map.entries());
  }, [filteredRows]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v);
    else {
      setSortField(field);
      setSortAsc(field === 'name');
    }
  };

  const openAdjust = (row: PartMovementInfo, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setAdjustPart(row);
    setAdjustNewStock(String(row.stock));
    setAdjustReason('');
    setAdjustDate(today);
  };

  const handleQuickAddNeeds = async (row: PartMovementInfo, e: React.MouseEvent) => {
    e.stopPropagation();
    await onAddToNeeds({
      category: row.category,
      partName: row.partName,
      qty: 1,
      buyPrice: row.buyPrice,
    });
    setNeedsAddedMsg(
      tx(
        `"${row.partName}" ditambahkan ke Daftar Kebutuhan Komponen.`,
        `"${row.partName}" added to Component Needs.`
      )
    );
  };

  const handleQuickRestockToCart = async (
    alert: LowStockRestockAlert,
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    setAddingCartPartId(alert.partId);
    try {
      await onAddToCart({
        partId: alert.partId,
        partName: alert.partName,
        category: alert.category,
        qty: alert.recommendedQty,
        unitPrice: Math.max(1, alert.buyPrice || 1),
      });
    } finally {
      setAddingCartPartId(null);
    }
  };

  const handleBatchNextDayRestock = async () => {
    if (nextDayBatchAlerts.length === 0) return;
    setBatchAddingCart(true);
    try {
      for (const alert of nextDayBatchAlerts) {
        await onAddToCart({
          partId: alert.partId,
          partName: alert.partName,
          category: alert.category,
          qty: alert.recommendedQty,
          unitPrice: Math.max(1, alert.buyPrice || 1),
        });
      }
      onNotify?.(
        tx(
          `${nextDayBatchAlerts.length} komponen Next Day (Gratis Ongkir) dimasukkan ke Keranjang.`,
          `${nextDayBatchAlerts.length} Next-Day (Free Shipping) item(s) added to Cart.`
        )
      );
    } finally {
      setBatchAddingCart(false);
    }
  };

  const submitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustPart || !adjustReason.trim()) return;
    await onAdjustStock(
      adjustPart.partId,
      Math.max(0, Number(adjustNewStock) || 0),
      adjustReason.trim(),
      adjustDate
    );
    setAdjustPart(null);
  };

  const liveDetailPart = useMemo(
    () =>
      detailPart
        ? movementRows.find((r) => r.partId === detailPart.partId) ?? detailPart
        : null,
    [detailPart, movementRows]
  );

  const detailLedger = useMemo(
    () => (liveDetailPart ? buildPartStockLedger(state, liveDetailPart.partId) : null),
    [liveDetailPart, state]
  );

  const filteredLedgerEntries = useMemo(() => {
    if (!detailLedger) return [];
    if (ledgerFilter === 'all') return detailLedger.entriesNewestFirst;
    return detailLedger.entriesNewestFirst.filter((e) => e.direction === ledgerFilter);
  }, [detailLedger, ledgerFilter]);

  const openPartDrawer = (row: PartMovementInfo) => {
    setLedgerFilter('all');
    setDetailPart(row);
  };

  const movementColor = (status: MovementStatus) => {
    if (status === 'Fast Moving') return 'text-emerald-600 dark:text-emerald-400';
    if (status === 'Medium Moving') return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
  };

  const renderRow = (row: PartMovementInfo) => {
    const restockAlert = lowStockAlertByPartId.get(row.partId);
    const catVis = getCategoryVisual(row.category);
    return (
      <motion.tr
        key={row.partId}
        layout="position"
        initial={{ opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.16, ease: IOS_EASE }}
        onClick={() => openPartDrawer(row)}
        className="cursor-pointer hover:bg-sky-500/[0.04] dark:hover:bg-sky-500/[0.06] transition-colors"
      >
        <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-[280px]">
          <div className="flex items-center gap-2.5 min-w-0">
            <MarqueeText className="flex-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {row.partName}
            </MarqueeText>
            <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
              <History className="h-3 w-3" />
              <span className="hidden xl:inline">{tx('Kartu Stok', 'Ledger')}</span>
            </span>
          </div>
        </td>
        <td className="py-3.5 px-4 whitespace-nowrap">
          <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${catVis.badgeClass}`}>
            <span className={`h-2 w-2 rounded-full shrink-0 ${catVis.dotClass}`} />
            <span>{row.category}</span>
          </span>
        </td>
        <td
          className={`py-3 px-4 text-right font-num font-semibold ${
            row.stock === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          <div>{row.stock === 0 ? tx('0 (Habis)', '0 (Empty)') : formatNum(row.stock)}</div>
          {restockAlert && (
            <div
              className={`text-[10px] font-medium ${
                restockAlert.severity === 'critical'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {tx('Target aman', 'Safe target')} {formatNum(restockAlert.targetStock)}
            </div>
          )}
          {(() => {
            const incoming = inTransitQtyByPartKey.get(row.partName.trim().toLowerCase()) ?? 0;
            if (incoming <= 0) return null;
            return (
              <div className="text-[10px] font-medium text-sky-600 dark:text-sky-400">
                +{formatNum(incoming)} {tx('dalam pengiriman', 'in transit')}
              </div>
            );
          })()}
        </td>
        <td className="py-3 px-4 text-right font-num text-slate-600 dark:text-slate-300">
          {formatMoney(row.buyPrice, sym)}
        </td>
        <td className="py-3 px-4 text-right font-num font-semibold text-slate-900 dark:text-slate-100">
          {formatMoney(row.inventoryValue, sym)}
        </td>
        <td className="py-3 px-4 whitespace-nowrap">
          <div className="flex items-center gap-1.5">
            <span
              className={`text-xs font-semibold ${
                row.isNewObservation ? 'text-sky-600 dark:text-sky-400' : movementColor(row.status)
              }`}
            >
              {row.isNewObservation ? tx('Baru Aktif (1 hr)', 'New (1d obs)') : row.status}
            </span>
          </div>
          <div className="text-[11px] font-num text-slate-500 dark:text-slate-400">
            {row.outCount > 0
              ? `${row.activeDays} ${tx('hr aktif', 'active d')} · ${(row.weightedDailyRate ?? 0).toFixed(1)}/${tx('hr', 'd')} (${row.outQty30d} ${tx('unit', 'u')})`
              : tx('Belum ada pemakaian', 'No usage yet')}
          </div>
        </td>
        <td className="py-3 px-4 font-num text-xs text-slate-500 dark:text-slate-400">
          {row.lastUsedDate ? formatDate(row.lastUsedDate) : '-'}
        </td>
        <td className="py-3 px-4 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-1.5">
            {restockAlert && (
              <QuickCartRestockButton
                disabled={addingCartPartId === row.partId}
                onClick={(e) => handleQuickRestockToCart(restockAlert, e)}
                ariaLabel={tx(
                  `Tambah ulang stok ${row.partName} ${restockAlert.recommendedQty} unit ke Keranjang`,
                  `Restock ${row.partName} ${restockAlert.recommendedQty} units to Cart`
                )}
                label={tx(`+ Keranjang (${restockAlert.recommendedQty})`, `+ Cart (${restockAlert.recommendedQty})`)}
                addedLabel={tx('Masuk Keranjang', 'Added')}
                icon={<ShoppingCart className="h-3 w-3" />}
                checkIcon={<Check className="h-3 w-3" />}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/25 disabled:opacity-50 font-num transition-colors"
              />
            )}
            <button
              type="button"
              onClick={(e) => handleQuickAddNeeds(row, e)}
              aria-label={tx(`Tambah ${row.partName} ke Kebutuhan Komponen`, `Add ${row.partName} to Component Needs`)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-sky-500/40 text-sky-600 dark:text-sky-400 text-xs font-medium hover:bg-sky-500/10"
            >
              <ClipboardPlus className="h-3 w-3" />
              <span>{tx('Kebutuhan', 'Needs')}</span>
            </button>
            <button
              type="button"
              onClick={(e) => openAdjust(row, e)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>{tx('Koreksi', 'Adjust')}</span>
            </button>
          </div>
        </td>
      </motion.tr>
    );
  };

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Persediaan Komponen', 'Parts Inventory')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Pantau stok per kategori, nilai persediaan, pergerakan komponen kontinu sepanjang riwayat, serta koreksi stok atau tambah ke kebutuhan pengadaan.',
              'Monitor stock by category, inventory valuation, continuous movement velocity across history, adjust counts, or add parts to procurement needs.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={filteredRows.length === 0}
            onClick={() => {
              const csv = buildInventoryCsv(filteredRows, sym, lang);
              const slug = sanitizeFileSlug(state.settings.shopName);
              const dateTag = state.settings.currentDate || DEFAULT_START_DATE_ISO;
              triggerBlobDownload(
                lang === 'en'
                  ? `parts-inventory-${slug}-${dateTag}.csv`
                  : `persediaan-komponen-${slug}-${dateTag}.csv`,
                csv,
                'text/csv;charset=utf-8;'
              );
              onNotify?.(
                tx(
                  `${filteredRows.length} komponen persediaan berhasil diekspor ke CSV.`,
                  `${filteredRows.length} inventory parts exported to CSV.`
                )
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-45 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
          >
            <Download className="h-4 w-4 text-emerald-500" />
            <span>{tx('Ekspor CSV', 'Export CSV')}</span>
          </button>
          {needsAddedMsg && (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300">
              <span>{needsAddedMsg}</span>
              <button
                type="button"
                onClick={onGoToNeeds}
                className="font-semibold underline whitespace-nowrap"
              >
                {tx('Buka Kebutuhan Komponen', 'Open Component Needs')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Top Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StaggerCard index={0} className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Total Nilai Persediaan', 'Total Inventory Value')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight
                value={invTotals.totalValue}
                resetKey={state.activeSlotId}
                positiveTone="sky"
              >
                <AnimatedNumber value={invTotals.totalValue} formatter={(v) => formatMoney(v, sym)} />
              </ValueFlashHighlight>
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-sm shadow-sky-500/25 flex items-center justify-center shrink-0">
            <Package className="h-5 w-5" />
          </span>
        </StaggerCard>
        <StaggerCard index={1} className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Total Jumlah Unit', 'Total Units On Hand')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight value={invTotals.totalUnits} resetKey={state.activeSlotId}>
                <AnimatedNumber value={invTotals.totalUnits} formatter={(v) => `${formatNum(v)} ${tx('unit', 'units')}`} />
              </ValueFlashHighlight>
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 flex items-center justify-center shrink-0">
            <Layers className="h-5 w-5" />
          </span>
        </StaggerCard>
        <StaggerCard index={2} className="surface-card surface-tint-indigo surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-indigo-700 dark:text-indigo-300">
              {tx('Jumlah Jenis Komponen', 'Total Part SKUs')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight
                value={invTotals.totalTypes}
                resetKey={state.activeSlotId}
                positiveTone="sky"
              >
                <AnimatedNumber value={invTotals.totalTypes} formatter={(v) => `${formatNum(v)} ${tx('jenis', 'types')}`} />
              </ValueFlashHighlight>
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25 flex items-center justify-center shrink-0">
            <Cpu className="h-5 w-5" />
          </span>
        </StaggerCard>
      </div>

      {/* Peringatan Stok Menipis Fast / Medium Moving + 1-Klik Restock */}
      {lowStockAlerts.length > 0 && (
        <section
          aria-label={tx('Peringatan Stok Menipis', 'Low Stock Alerts')}
          className="surface-card surface-tint-amber rounded-2xl border-amber-500/40 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 shrink-0">
                <AlertTriangle className="h-5 w-5" />
                <UrgentPulseDot tone="amber" className="absolute -top-0.5 -right-0.5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {tx(
                    `Peringatan Stok & Saran Restock Next Day (${lowStockAlerts.length} komponen)`,
                    `Stock & Next-Day Restock Alerts (${lowStockAlerts.length} parts)`
                  )}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {tx(
                    'Menggunakan laju harian berbobot waktu & titik pesan ulang Next Day (Gratis Ongkir) agar terhindar dari ongkir Same Day ($100).',
                    'Uses time-weighted daily velocity and Next-Day (Free Shipping) reorder points to minimize Same-Day ($100) fees.'
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {nextDayBatchAlerts.length > 1 && (
                <button
                  type="button"
                  disabled={batchAddingCart}
                  onClick={handleBatchNextDayRestock}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold font-num whitespace-nowrap shadow-sm"
                >
                  <Truck className="h-4 w-4" />
                  <span>
                    {batchAddingCart
                      ? tx('Menambahkan...', 'Adding...')
                      : tx(
                          `+ Semua Next Day (${nextDayBatchAlerts.length})`,
                          `+ All Next Day (${nextDayBatchAlerts.length})`
                        )}
                  </span>
                </button>
              )}
              {(state.cartItems || []).length > 0 && (
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold font-num whitespace-nowrap shadow-sm"
                >
                  <ShoppingCart className="h-4 w-4" />
                  <span>{tx('Buka Keranjang', 'Open Cart')} ({state.cartItems!.length})</span>
                </button>
              )}
              {lowStockAlerts.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllAlerts((v) => !v)}
                  className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300 hover:underline whitespace-nowrap"
                >
                  {showAllAlerts
                    ? tx('Ringkas', 'Collapse')
                    : tx(`Lihat Semua (${lowStockAlerts.length})`, `View All (${lowStockAlerts.length})`)}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {(showAllAlerts ? lowStockAlerts : lowStockAlerts.slice(0, 6)).map((alert) => {
              const catVis = getCategoryVisual(alert.category);
              return (
                <div
                  key={alert.partId}
                  className={`rounded-xl border bg-white/95 dark:bg-[#111827]/95 p-4 flex flex-col justify-between gap-3 shadow-2xs ${
                    alert.severity === 'critical'
                      ? 'border-rose-500/45 surface-tint-rose'
                      : 'border-amber-500/35'
                  }`}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${
                            alert.movementStatus === 'Fast Moving'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : alert.movementStatus === 'Medium Moving'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {alert.severity === 'critical' && <UrgentPulseDot tone="rose" />}
                          <span>
                            {alert.movementStatus === 'Slow Moving' && alert.pendingNeedsQty > 0
                              ? tx('Kebutuhan Order', 'Order Need')
                              : alert.movementStatus}
                          </span>
                        </span>
                        <span className="text-slate-400 shrink-0">·</span>
                        <span className={`h-2 w-2 rounded-full shrink-0 ${catVis.dotClass}`} />
                        <MarqueeText className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                          {alert.category}
                        </MarqueeText>
                      </div>
                      <span className="text-[11px] font-num font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        {tx('Stok', 'Stock')}:{' '}
                        <strong className={alert.currentStock === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-100'}>
                          {alert.currentStock}
                        </strong>
                        /{alert.targetStock}
                      </span>
                    </div>
                    <MarqueeText as="p" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      {alert.partName}
                    </MarqueeText>
                    <p className="text-xs font-num text-slate-600 dark:text-slate-300">
                      {tx('Titik pesan', 'ROP')}: <strong>{alert.reorderPoint}</strong> ·{' '}
                      {tx('Target siklus', 'Cycle target')}: <strong>{alert.targetStock}</strong>
                      {alert.inCartQty > 0 ? ` · +${alert.inCartQty} ${tx('Keranjang', 'Cart')}` : ''}
                      {alert.inTransitQty > 0 ? ` · +${alert.inTransitQty} ${tx('Dikirim', 'Transit')}` : ''}
                    </p>
                    <p className="text-[11px] font-num flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded font-semibold ${
                          alert.recommendedDelivery === 'same_day'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {alert.recommendedDelivery === 'same_day'
                          ? tx('Butuh Same Day', 'Need Same Day')
                          : alert.isWeekendBuffer
                            ? tx('Next Day (Jumat → Senin)', 'Next Day (Fri → Mon)')
                            : tx('Next Day Gratis', 'Free Next Day')}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {alert.daysOfStock !== null
                          ? `${tx('Sisa', 'Runway')} ±${alert.daysOfStock} ${tx('hr kerja', 'work d')}`
                          : tx('Laju', 'Rate') + ` ${alert.weightedDailyRate}/${tx('hr', 'd')}`}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                    <p className="text-xs font-num font-semibold text-slate-600 dark:text-slate-300">
                      {tx('Est.', 'Est.')} {formatMoney(alert.recommendedQty * alert.buyPrice, sym)}
                    </p>
                    <QuickCartRestockButton
                      disabled={addingCartPartId === alert.partId || batchAddingCart}
                      onClick={(e) => handleQuickRestockToCart(alert, e)}
                      label={tx(`+ Keranjang (${alert.recommendedQty})`, `+ Cart (${alert.recommendedQty})`)}
                      addedLabel={tx('Masuk Keranjang', 'Added')}
                      icon={<ShoppingCart className="h-3.5 w-3.5" />}
                      checkIcon={<Check className="h-3.5 w-3.5" />}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-white text-xs font-semibold font-num transition-all shadow-xs whitespace-nowrap"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 20 Category Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200">
            {tx(
              'Ringkasan 20 Kategori (klik kartu untuk menyaring tabel)',
              '20-Category Summary (click card to filter table)'
            )}
          </h3>
          {catFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setCatFilter('ALL')}
              className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline"
            >
              {tx('Tampilkan Semua Kategori', 'Show All Categories')}
            </button>
          )}
        </div>
        <LayoutGroup id="inventory-category-grid">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
            {PART_CATEGORIES.map((cat, idx) => {
              const info = invTotals.byCategory[cat] || { units: 0, value: 0, types: 0 };
              const active = catFilter === cat;
              const catVis = getCategoryVisual(cat);
              const sharePct =
                invTotals.totalValue > 0
                  ? Math.min(100, Math.round((info.value / invTotals.totalValue) * 100))
                  : 0;
              return (
                <motion.button
                  key={cat}
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: Math.min(idx * 0.015, 0.25),
                    ease: IOS_EASE,
                  }}
                  whileHover={{ y: -2, scale: 1.02, transition: IOS_SNAPPY_SPRING }}
                  whileTap={{ scale: 0.97, transition: IOS_SNAPPY_SPRING }}
                  onClick={() => setCatFilter(active ? 'ALL' : cat)}
                  className={`relative text-left rounded-2xl border p-3.5 transition-colors flex flex-col justify-between gap-2.5 overflow-hidden ${
                    active
                      ? 'border-sky-500 bg-sky-500/12 shadow-xs'
                      : 'border-slate-200/90 dark:border-slate-800/90 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="inv-category-active"
                      transition={IOS_SNAPPY_SPRING}
                      className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-sky-500/45 bg-sky-500/5"
                      aria-hidden="true"
                    />
                  )}
                  <div className="relative z-10 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${catVis.dotClass}`} />
                      <MarqueeText as="p" className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100">
                        {cat}
                      </MarqueeText>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="font-num text-xs text-slate-500 dark:text-slate-400">
                        {formatNum(info.units)} {tx('unit', 'units')}
                      </span>
                      <span className="font-num text-xs sm:text-[13px] font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(info.value, sym)}
                      </span>
                    </div>
                  </div>
                  <div className="relative z-10 h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
                    <AnimatedBar
                      percent={info.value > 0 ? Math.max(sharePct, 6) : 0}
                      barClassName={info.value > 0 ? catVis.barClass : 'bg-transparent'}
                    />
                  </div>
                </motion.button>
              );
            })}
          </div>
        </LayoutGroup>
      </div>

      {/* Filter & Sort Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx('Cari nama komponen...', 'Search part name...')}
            aria-label={tx('Cari komponen di persediaan', 'Search parts in inventory')}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] pl-10 pr-3.5 py-2.5 text-sm"
          />
        </div>

        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label={tx('Filter kategori', 'Filter category')}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 text-sm"
        >
          <option value="ALL">{tx('Semua Kategori', 'All Categories')}</option>
          {PART_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={moveFilter}
          onChange={(e) => setMoveFilter(e.target.value)}
          aria-label={tx('Filter status pergerakan', 'Filter movement status')}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 text-sm"
        >
          <option value="ALL">{tx('Semua Pergerakan', 'All Movement Tiers')}</option>
          <option value="Fast Moving">Fast Moving</option>
          <option value="Medium Moving">Medium Moving</option>
          <option value="Slow Moving">Slow Moving</option>
          <option value="NEW">{tx('Baru Aktif (1 hr)', 'New (1d obs)')}</option>
        </select>

        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value as 'ALL' | 'AVAILABLE' | 'EMPTY')}
          aria-label={tx('Filter status stok', 'Filter stock status')}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 text-sm"
        >
          <option value="ALL">{tx('Semua Stok', 'All Stock')}</option>
          <option value="AVAILABLE">{tx('Tersedia', 'In Stock')}</option>
          <option value="EMPTY">{tx('Habis', 'Out of Stock')}</option>
        </select>

        <button
          type="button"
          onClick={() => setGroupByCategory((v) => !v)}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
            groupByCategory
              ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Layers className="h-4 w-4" />
          <span>{tx('Kelompokkan per Kategori', 'Group by Category')}</span>
        </button>
      </div>

      {/* Inventory Table */}
      <SurfaceCard className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/90 dark:bg-[#0B111D]">
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>{tx('Nama Komponen', 'Part Name')}</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-4">{tx('Kategori', 'Category')}</th>
                <th className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('stock')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>{tx('Jumlah Stok', 'Stock Qty')}</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">{tx('Harga Beli', 'Unit Cost')}</th>
                <th className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('value')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>{tx('Nilai Persediaan', 'Inventory Value')}</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('movement')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>{tx('Pergerakan (Kontinu)', 'Movement Velocity')}</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-4">{tx('Terakhir Dipakai', 'Last Issued')}</th>
                <th className="py-3 px-4 text-right">{tx('Aksi', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {tx('Tidak ada komponen yang sesuai dengan filter.', 'No parts match the active filters.')}
                  </td>
                </tr>
              ) : groupByCategory ? (
                groupedRows.map(([cat, rows]) => {
                  const subUnits = rows.reduce((s, r) => s + r.stock, 0);
                  const subVal = rows.reduce((s, r) => s + r.inventoryValue, 0);
                  return (
                    <Fragment key={cat}>
                      <tr className="bg-slate-100/80 dark:bg-[#0B111D] font-semibold text-xs text-slate-700 dark:text-slate-200">
                        <td colSpan={2} className="py-2.5 px-4">
                          {tx('Kategori', 'Category')}: {cat} ({rows.length} {tx('jenis', 'types')})
                        </td>
                        <td className="py-2.5 px-4 text-right font-num">
                          {formatNum(subUnits)}
                        </td>
                        <td className="py-2.5 px-4" />
                        <td className="py-2.5 px-4 text-right font-num text-sky-600 dark:text-sky-400">
                          {formatMoney(subVal, sym)}
                        </td>
                        <td colSpan={3} className="py-2.5 px-4" />
                      </tr>
                      {rows.map(renderRow)}
                    </Fragment>
                  );
                })
              ) : (
                <AnimatePresence initial={false}>
                  {filteredRows.map(renderRow)}
                </AnimatePresence>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50/90 dark:bg-[#0B111D] text-sm font-bold">
                <td colSpan={2} className="py-3 px-4">
                  Total ({filteredRows.length} {tx('jenis komponen', 'part types')})
                </td>
                <td className="py-3 px-4 text-right font-num">
                  {formatNum(tableTotals.stock)}
                </td>
                <td className="py-3 px-4" />
                <td className="py-3 px-4 text-right font-num text-sky-600 dark:text-sky-400">
                  {formatMoney(tableTotals.value, sym)}
                </td>
                <td colSpan={3} className="py-3 px-4" />
              </tr>
            </tfoot>
          </table>
        </div>
      </SurfaceCard>

      {/* Slide-Over Kartu Mutasi & Riwayat Stok (Fitur 2 + Animasi 2) */}
      <SlideOverDrawer
        open={Boolean(liveDetailPart && detailLedger)}
        onClose={() => setDetailPart(null)}
        title={liveDetailPart ? `${tx('Kartu Stok', 'Stock Card')}: ${liveDetailPart.partName}` : ''}
        subtitle={
          liveDetailPart
            ? `${tx('Kategori', 'Category')}: ${liveDetailPart.category} · Status: ${liveDetailPart.status}`
            : undefined
        }
        icon={<History className="h-4 w-4" />}
        tone="sky"
        widthClass="max-w-2xl"
        titleId="part-detail-title"
        closeAriaLabel={tx('Tutup kartu mutasi stok', 'Close stock ledger drawer')}
        headerActions={
          liveDetailPart && detailLedger && detailLedger.entriesChronological.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const headers = [
                  tx('Tanggal', 'Date'),
                  tx('Jenis Mutasi', 'Movement Type'),
                  tx('Keterangan', 'Description'),
                  tx('Arah', 'Direction'),
                  tx('Perubahan Qty', 'Qty Delta'),
                  tx('Saldo Unit', 'Running Balance'),
                  tx('Nilai Mutasi', 'Value Delta'),
                ];
                const rows = detailLedger.entriesChronological.map((entry) => [
                  entry.date,
                  getTransactionTypeMetaLocalized(entry.type as TransactionType, lang)?.shortLabel || entry.type,
                  `"${(entry.description || '').replace(/"/g, '""')}"`,
                  entry.direction === 'in'
                    ? tx('Masuk', 'In')
                    : entry.direction === 'out'
                      ? tx('Keluar', 'Out')
                      : tx('Koreksi', 'Adjust'),
                  String(entry.deltaQty),
                  String(entry.balanceAfter),
                  String(entry.valueDelta),
                ]);
                const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
                const slug = sanitizeFileSlug(liveDetailPart.partName);
                triggerBlobDownload(`kartu-stok-${slug}-${today}.csv`, csv, 'text/csv;charset=utf-8;');
                onNotify?.(
                  tx(
                    `Kartu mutasi stok ${liveDetailPart.partName} diekspor ke CSV.`,
                    `Stock ledger for ${liveDetailPart.partName} exported to CSV.`
                  )
                );
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5 text-emerald-500" />
              <span>CSV</span>
            </button>
          ) : undefined
        }
      >
        {liveDetailPart && detailLedger && (
          <div className="space-y-5">
            {/* Key Stock Metrics with ValueFlashHighlight */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-sky-500/25 surface-tint-sky p-3.5">
                <p className="text-xs font-medium text-sky-700 dark:text-sky-300">
                  {tx('Stok Tersedia', 'On Hand')}
                </p>
                <p
                  className={`font-num mt-1 text-lg sm:text-xl font-extrabold ${
                    detailLedger.currentStock === 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <ValueFlashHighlight
                    value={detailLedger.currentStock}
                    resetKey={liveDetailPart.partId}
                  >
                    {formatNum(detailLedger.currentStock)} {tx('unit', 'units')}
                  </ValueFlashHighlight>
                </p>
              </div>
              <div className="rounded-xl border border-emerald-500/25 surface-tint-emerald p-3.5">
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {tx('Total Masuk / Keluar', 'Total In / Out')}
                </p>
                <p className="font-num mt-1 text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  <span className="text-emerald-600 dark:text-emerald-400">+{formatNum(detailLedger.totalInQty)}</span>
                  <span className="mx-1 text-slate-400">/</span>
                  <span className="text-rose-600 dark:text-rose-400">-{formatNum(detailLedger.totalOutQty)}</span>
                </p>
              </div>
              <div className="rounded-xl border border-indigo-500/25 surface-tint-indigo p-3.5">
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  {tx('Harga Master', 'Master Cost')}
                </p>
                <p className="font-num mt-1 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {formatMoney(liveDetailPart.buyPrice, sym)}
                </p>
              </div>
              <div className="rounded-xl border border-amber-500/25 surface-tint-amber p-3.5">
                <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  {tx('Nilai Persediaan', 'Stock Value')}
                </p>
                <p className="font-num mt-1 text-lg sm:text-xl font-extrabold text-sky-600 dark:text-sky-400">
                  <ValueFlashHighlight
                    value={detailLedger.inventoryValue}
                    resetKey={liveDetailPart.partId}
                    positiveTone="sky"
                  >
                    {formatMoney(detailLedger.inventoryValue, sym)}
                  </ValueFlashHighlight>
                </p>
              </div>
            </div>

            {/* Velocity + In-Transit + Quick Actions */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">
                    {tx('Pergerakan Mandiri: ', 'Independent Movement: ')}
                  </span>
                  <span
                    className={`font-semibold ${
                      liveDetailPart.isNewObservation
                        ? 'text-sky-600 dark:text-sky-400'
                        : movementColor(liveDetailPart.status)
                    }`}
                  >
                    {liveDetailPart.isNewObservation
                      ? tx('Baru Aktif (1 hari · Pantau)', 'New (1-day obs · Monitor)')
                      : liveDetailPart.status}
                  </span>
                </div>
                <div className="font-num text-slate-600 dark:text-slate-300">
                  {liveDetailPart.activeDays} {tx('hari aktif', 'active days')} ·{' '}
                  {(liveDetailPart.weightedDailyRate ?? 0).toFixed(2)} {tx('unit/hari', 'units/day')} ·{' '}
                  {liveDetailPart.outCount}× {tx('keluar', 'issued')}
                </div>
              </div>

              {(detailLedger.inTransitQty > 0 || detailLedger.pendingNeedsQty > 0 || detailLedger.inCartQty > 0) && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70 text-[11px] font-num">
                  {detailLedger.inTransitQty > 0 && (
                    <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-semibold">
                      <Truck className="h-3.5 w-3.5" />
                      +{formatNum(detailLedger.inTransitQty)} {tx('dalam pengiriman', 'in transit')}
                    </span>
                  )}
                  {detailLedger.inCartQty > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                      <ShoppingCart className="h-3.5 w-3.5" />
                      +{formatNum(detailLedger.inCartQty)} {tx('di keranjang', 'in cart')}
                    </span>
                  )}
                  {detailLedger.pendingNeedsQty > 0 && (
                    <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold">
                      <ClipboardList className="h-3.5 w-3.5" />
                      {formatNum(detailLedger.pendingNeedsQty)} {tx('dibutuhkan pesanan', 'needed for jobs')}
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={async (e) => {
                    const sourceEl = e.currentTarget;
                    await onAddToCart({
                      partId: liveDetailPart.partId,
                      partName: liveDetailPart.partName,
                      category: liveDetailPart.category,
                      qty: 1,
                      unitPrice: Math.max(1, liveDetailPart.buyPrice || 1),
                    });
                    triggerFlyToCart(sourceEl);
                    onNotify?.(
                      tx(
                        `1× ${liveDetailPart.partName} ditambahkan ke Keranjang Pembelian.`,
                        `1× ${liveDetailPart.partName} added to Parts Cart.`
                      )
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  <span>{tx('+ 1 Keranjang', '+ 1 Cart')}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onAddToNeeds({
                      category: liveDetailPart.category,
                      partName: liveDetailPart.partName,
                      qty: 1,
                      buyPrice: liveDetailPart.buyPrice,
                    });
                    setNeedsAddedMsg(
                      tx(
                        `"${liveDetailPart.partName}" ditambahkan ke Daftar Kebutuhan Komponen.`,
                        `"${liveDetailPart.partName}" added to Component Needs.`
                      )
                    );
                    setDetailPart(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                >
                  <ClipboardPlus className="h-3.5 w-3.5" />
                  <span>{tx('Tambah ke Kebutuhan', 'Add to Needs')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAdjust(liveDetailPart)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{tx('Koreksi Stok', 'Adjust Stock')}</span>
                </button>
              </div>
            </div>

            {/* Scheduled In-Transit Arrivals */}
            {detailLedger.inTransitArrivals.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5 text-sky-500" />
                  <span>{tx('Jadwal Pengiriman Dalam Perjalanan', 'Upcoming In-Transit Shipments')}</span>
                </h4>
                <div className="space-y-2">
                  {detailLedger.inTransitArrivals.map((arr) => (
                    <div
                      key={`${arr.deliveryId}-${arr.arrivalDate}`}
                      className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 font-num">
                          +{formatNum(arr.qty)} {tx('unit tiba', 'units arriving')} {formatDate(arr.arrivalDate)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {tx('Dipesan', 'Ordered')} {formatDate(arr.orderDate)}
                          {arr.customerLabel ? ` · ${arr.customerLabel}` : ''}
                        </p>
                      </div>
                      <span className="font-num font-bold text-sky-600 dark:text-sky-400 shrink-0">
                        {formatMoney(arr.qty * arr.unitPrice, sym)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Chronological Mutation Ledger (Kartu Mutasi Stok) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {tx('Kartu Mutasi & Saldo Berjalan', 'Stock Mutation Ledger')}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-num">
                    {tx(
                      `Stok awal tercatat: ${formatNum(detailLedger.openingStock)} unit · ${detailLedger.entriesChronological.length} mutasi`,
                      `Opening stock baseline: ${formatNum(detailLedger.openingStock)} units · ${detailLedger.entriesChronological.length} entries`
                    )}
                  </p>
                </div>

                <SegmentedTabs
                  layoutId="part-ledger-filter"
                  value={ledgerFilter}
                  onChange={setLedgerFilter}
                  options={[
                    { id: 'all', label: tx('Semua', 'All'), count: detailLedger.entriesChronological.length },
                    { id: 'in', label: tx('Masuk', 'In') },
                    { id: 'out', label: tx('Keluar', 'Out') },
                    { id: 'adjust', label: tx('Koreksi', 'Adj.') },
                  ]}
                />
              </div>

              {filteredLedgerEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tx(
                    'Belum ada riwayat mutasi untuk filter ini.',
                    'No stock mutation records match this filter.'
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-[#0B111D] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                          <th className="py-2.5 px-3">{tx('Tanggal', 'Date')}</th>
                          <th className="py-2.5 px-3">{tx('Mutasi & Keterangan', 'Movement')}</th>
                          <th className="py-2.5 px-3 text-right">{tx('Qty', 'Qty')}</th>
                          <th className="py-2.5 px-3 text-right">{tx('Saldo', 'Balance')}</th>
                          <th className="py-2.5 px-3 text-right">{tx('Nilai', 'Value')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                        {filteredLedgerEntries.map((entry) => {
                          const meta = getTransactionTypeMetaLocalized(entry.type as TransactionType, lang);
                          const isPositive = entry.deltaQty > 0;
                          return (
                            <tr
                              key={entry.id}
                              className="hover:bg-slate-50/75 dark:hover:bg-slate-800/35 transition-colors"
                            >
                              <td className="py-2.5 px-3 font-num whitespace-nowrap text-slate-600 dark:text-slate-300">
                                {formatDate(entry.date)}
                              </td>
                              <td className="py-2.5 px-3 max-w-[230px]">
                                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                                  {entry.direction === 'in' ? (
                                    <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                  ) : entry.direction === 'out' ? (
                                    <ArrowUpRight className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                                  ) : (
                                    <ArrowLeftRight className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                                  )}
                                  <span className="whitespace-nowrap">{meta?.shortLabel || entry.type}</span>
                                </div>
                                <MarqueeText className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {entry.description}
                                </MarqueeText>
                              </td>
                              <td
                                className={`py-2.5 px-3 text-right font-num font-bold whitespace-nowrap ${
                                  isPositive
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {isPositive ? `+${formatNum(entry.deltaQty)}` : formatNum(entry.deltaQty)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatNum(entry.balanceAfter)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {entry.valueDelta >= 0
                                  ? `+${formatMoney(entry.valueDelta, sym)}`
                                  : formatMoney(entry.valueDelta, sym)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </SlideOverDrawer>

      {/* Koreksi Stok Modal */}
      <Modal
        open={Boolean(adjustPart)}
        onClose={() => setAdjustPart(null)}
        title={
          adjustPart
            ? tx(`Koreksi Stok: ${adjustPart.partName}`, `Adjust Stock: ${adjustPart.partName}`)
            : tx('Koreksi Stok', 'Adjust Stock')
        }
        subtitle={
          adjustPart
            ? tx(
                `Stok tercatat: ${adjustPart.stock} unit · Harga Master: ${formatMoney(adjustPart.buyPrice, sym)}`,
                `Recorded stock: ${adjustPart.stock} units · Master cost: ${formatMoney(adjustPart.buyPrice, sym)}`
              )
            : undefined
        }
        icon={<SlidersHorizontal className="h-4 w-4" />}
        tone="amber"
        size="md"
        titleId="adjust-stock-title"
      >
        {adjustPart && (
          <form onSubmit={submitAdjust} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="adj-new-stock"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Jumlah Stok Sebenarnya', 'Actual Physical Count')}
                </label>
                <input
                  id="adj-new-stock"
                  type="number"
                  min="0"
                  value={adjustNewStock}
                  onChange={(e) => setAdjustNewStock(e.target.value)}
                  required
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="adj-date"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal', 'Date')}
                </label>
                <input
                  id="adj-date"
                  type="date"
                  value={adjustDate}
                  onChange={(e) => setAdjustDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="adj-reason"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Alasan Koreksi (wajib)', 'Adjustment Reason (required)')}
              </label>
              <input
                id="adj-reason"
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                required
                placeholder={tx(
                  'Contoh: Selisih penghitungan stok / unit rusak',
                  'e.g., Physical cycle count variance / damaged unit'
                )}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
              />
            </div>
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              {tx('Selisih nilai (', 'Valuation variance (')}
              <span className="font-num font-semibold">
                {formatMoney(
                  ((Number(adjustNewStock) || 0) - adjustPart.stock) * adjustPart.buyPrice,
                  sym
                )}
              </span>
              {tx(
                ') akan dicatat otomatis ke akun Selisih Persediaan.',
                ') will be recorded automatically to Inventory Variance.'
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustPart(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
              >
                {tx('Simpan Koreksi', 'Save Adjustment')}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
