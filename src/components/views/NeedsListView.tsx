import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardList,
  Cpu,
  PackageCheck,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  computeAggregatePartShortfalls,
  computeBalanceSheet,
  computeMovementPurchaseRecommendation,
  computePartMovements,
  findPartMovement,
  getNeedItemShortfallStatus,
  groupNeedsItems,
  normalizePartNeedKey,
  type GroupedNeedsRow,
  type MovementStatus,
} from '../../lib/accounting.ts';
import {
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  getPartStoreType,
} from '../../lib/constants.ts';
import {
  getPartStoreMetaLocalized,
  localizeMovementRecommendation,
  type AppLanguage,
} from '../../lib/i18n.ts';
import type { NeedsItemRecord, WorkshopState } from '../../lib/seedData.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedNumber,
  IOS_EASE,
  MarqueeText,
  SegmentedTabs,
  StaggerCard,
  SurfaceCard,
  UrgentPulseDot,
  ValidationErrorBanner,
  triggerFlyToCart,
} from '../MotionPrimitives.tsx';
import { SearchablePartNameSelect } from '../SearchablePartSelect.tsx';
import { SimilarPartWarning } from '../SimilarPartWarning.tsx';

interface NeedsListViewProps {
  state: WorkshopState;
  onAddNeedsItem: (item: {
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
    jobType?: 'servis' | 'rakit' | 'rekondisi';
    customerLabel?: string | null;
    orderId?: number | null;
  }) => Promise<void>;
  onUpdateNeedsItemMeta: (
    needsId: number,
    patch: {
      jobType?: 'servis' | 'rakit' | 'rekondisi';
      customerLabel?: string | null;
      orderId?: number | null;
    }
  ) => Promise<void>;
  onAddToCart: (item: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
    needsItemId?: number | null;
    customerLabel?: string | null;
  }) => Promise<void>;
  onOpenCart: () => void;
  onDeleteNeedsItem: (needsId: number) => Promise<void>;
  onGoToRakitPc: () => void;
}

const movementColor = (status: MovementStatus) => {
  if (status === 'Fast Moving') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'Medium Moving') return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
};

const movementHint = (status: MovementStatus, lang: AppLanguage) => {
  if (status === 'Fast Moving') {
    return lang === 'en'
      ? 'High turnover · recommended to maintain safety stock'
      : 'Sering digunakan · layak menambah stok pengaman';
  }
  if (status === 'Medium Moving') {
    return lang === 'en' ? 'Moderate demand' : 'Permintaan tingkat menengah';
  }
  return lang === 'en'
    ? 'Low turnover · procure only as needed'
    : 'Jarang digunakan · lakukan pengadaan secukupnya';
};

export function NeedsListView({
  state,
  onAddNeedsItem,
  onUpdateNeedsItemMeta,
  onAddToCart,
  onOpenCart,
  onDeleteNeedsItem,
  onGoToRakitPc,
}: NeedsListViewProps) {
  const { lang, tx, formatDate, formatMoney } = useLanguage();
  const prefersReduced = useReducedMotion();
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const sym = state.settings.currencySymbol;
  const currentCash = useMemo(
    () => computeBalanceSheet(state.transactions).kas,
    [state.transactions]
  );

  // Add Need Modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [jobType, setJobType] = useState<'servis' | 'rakit' | 'rekondisi'>('servis');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [customerLabel, setCustomerLabel] = useState('');
  const [category, setCategory] = useState<string>(PART_CATEGORIES[0]);
  const [partName, setPartName] = useState('');
  const [qty, setQty] = useState('1');
  const [addingBusy, setAddingBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Filters by keperluan & pelanggan/order
  const [jobFilter, setJobFilter] = useState<'ALL' | 'servis' | 'rakit' | 'rekondisi'>('ALL');
  const [customerFilter, setCustomerFilter] = useState<string>('ALL');

  // Edit customer/order modal state
  const [editingMetaItem, setEditingMetaItem] = useState<NeedsItemRecord | null>(null);
  const [editJobType, setEditJobType] = useState<'servis' | 'rakit' | 'rekondisi'>('servis');
  const [editOrderId, setEditOrderId] = useState<string>('');
  const [editCustomerLabel, setEditCustomerLabel] = useState('');

  // Purchase modal state ("Sesuai Kekurangan" vs "Sesuai Pergerakan" vs "Sesuai Total Kebutuhan" vs "Input Manual")
  const [buyModalItem, setBuyModalItem] = useState<NeedsItemRecord | null>(null);
  const [buyModalGroupQty, setBuyModalGroupQty] = useState<number>(1);
  const [buyQtyMode, setBuyQtyMode] = useState<'shortfall' | 'recommended' | 'needed' | 'manual'>('shortfall');
  const [manualBuyQty, setManualBuyQty] = useState('1');
  const [modalBuyPrice, setModalBuyPrice] = useState('');
  const [buyModalError, setBuyModalError] = useState<string | null>(null);
  const [buyingSubmitting, setBuyingSubmitting] = useState(false);

  // Delete confirmation dialog state
  const [deletingItem, setDeletingItem] = useState<NeedsItemRecord | null>(null);

  const findPart = (name: string) =>
    state.parts.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());

  const partMovements = useMemo(
    () => computePartMovements(state.parts, state.transactions, state.settings, today),
    [state.parts, state.transactions, state.settings, today]
  );

  const customerSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const item of state.needsItems) {
      const label = (item.customerLabel || item.recipeName || '').trim();
      if (label) set.add(label);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [state.needsItems]);

  const filteredNeedsItems = useMemo(() => {
    return state.needsItems.filter((item) => {
      const itemJob =
        item.jobType || (item.recipeName ? 'rakit' : item.usedPcId ? 'rekondisi' : 'servis');
      if (jobFilter !== 'ALL' && itemJob !== jobFilter) return false;
      const label = (item.customerLabel || item.recipeName || '').trim();
      if (customerFilter !== 'ALL' && label !== customerFilter) return false;
      return true;
    });
  }, [state.needsItems, jobFilter, customerFilter]);

  const activeServiceOrders = useMemo(
    () => (state.serviceOrders || []).filter((o) => o.status !== 'completed'),
    [state.serviceOrders]
  );

  const cartItems = state.cartItems || [];
  const inTransitDeliveries = useMemo(
    () => (state.pendingDeliveries || []).filter((d) => d.status === 'in_transit'),
    [state.pendingDeliveries]
  );

  const aggregateShortfalls = useMemo(
    () =>
      computeAggregatePartShortfalls(
        state.needsItems,
        state.parts,
        cartItems,
        state.pendingDeliveries || []
      ),
    [state.needsItems, state.parts, cartItems, state.pendingDeliveries]
  );

  const groupedNeedsRows: GroupedNeedsRow[] = useMemo(
    () =>
      groupNeedsItems(
        filteredNeedsItems,
        aggregateShortfalls,
        state.parts,
        state.pendingDeliveries || []
      ),
    [filteredNeedsItems, aggregateShortfalls, state.parts, state.pendingDeliveries]
  );

  const shortfallSummaryList = useMemo(
    () =>
      Array.from(aggregateShortfalls.values())
        .filter((s) => s.shortfall > 0)
        .sort((a, b) => b.shortfall - a.shortfall || a.partName.localeCompare(b.partName)),
    [aggregateShortfalls]
  );

  const summaryStats = useMemo(() => {
    const pending = state.needsItems.filter((n) => n.status !== 'completed');
    let readyCount = 0;
    let shortfallItemsCount = 0;
    for (const n of pending) {
      const st = getNeedItemShortfallStatus(n, aggregateShortfalls, state.parts);
      if (st.isFullyCovered) {
        readyCount++;
      } else {
        shortfallItemsCount++;
      }
    }
    const totalShortfallUnits = shortfallSummaryList.reduce((sum, s) => sum + s.shortfall, 0);
    return {
      total: state.needsItems.length,
      pendingCount: pending.length,
      readyCount,
      shortfallItemsCount,
      shortPartsCount: shortfallSummaryList.length,
      totalShortfallUnits,
      completedCount: state.needsItems.length - pending.length,
    };
  }, [state.needsItems, state.parts, aggregateShortfalls, shortfallSummaryList]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partName.trim()) {
      setAddError(
        tx(
          'Pilih atau cari nama komponen terlebih dahulu.',
          'Please select or search for a component name first.'
        )
      );
      return;
    }
    setAddError(null);
    setAddingBusy(true);
    try {
      const matched = findPart(partName);
      const linkedOrder =
        jobType === 'servis' && selectedOrderId
          ? (state.serviceOrders || []).find((o) => String(o.id) === selectedOrderId)
          : undefined;
      await onAddNeedsItem({
        category: matched?.category || category,
        partName: partName.trim(),
        qty: Math.max(1, Number(qty) || 1),
        buyPrice: matched?.buyPrice ?? null,
        jobType,
        orderId: linkedOrder ? linkedOrder.id : null,
        customerLabel: linkedOrder ? linkedOrder.customerName : customerLabel.trim() || null,
      });
      setPartName('');
      setQty('1');
      setAddModalOpen(false);
    } finally {
      setAddingBusy(false);
    }
  };

  const handleSelectSuggestion = (name: string) => {
    setPartName(name);
    setAddError(null);
    const matched = findPart(name);
    if (matched) setCategory(matched.category);
  };

  const openBuyModal = (
    item: NeedsItemRecord,
    preferredMode?: 'shortfall' | 'recommended' | 'needed' | 'manual',
    groupTotalQty?: number
  ) => {
    setBuyModalError(null);
    const matched = findPart(item.partName);
    const agg = aggregateShortfalls.get(normalizePartNeedKey(item.partName));
    const remainingToOrder =
      agg?.remainingToOrder ?? Math.max(0, item.qty - (matched?.stock ?? 0));
    const effectiveGroupQty = agg?.totalNeeded ?? groupTotalQty ?? item.qty;
    const initialMode: 'shortfall' | 'recommended' | 'needed' | 'manual' =
      preferredMode || (remainingToOrder > 0 ? 'shortfall' : 'needed');
    const initialPrice =
      item.buyPrice != null
        ? String(item.buyPrice)
        : matched?.buyPrice != null
          ? String(matched.buyPrice)
          : '';

    setBuyModalItem(item);
    setBuyModalGroupQty(effectiveGroupQty);
    setBuyQtyMode(initialMode);
    setManualBuyQty(String(remainingToOrder > 0 ? remainingToOrder : effectiveGroupQty));
    setModalBuyPrice(initialPrice);
  };

  const submitAddToCart = async (
    openCartAfter = false,
    sourceEl?: HTMLElement | null
  ) => {
    if (!buyModalItem) return;
    setBuyModalError(null);

    const modalAgg = aggregateShortfalls.get(normalizePartNeedKey(buyModalItem.partName));
    const remainingQty = modalAgg?.remainingToOrder ?? modalAgg?.shortfall ?? 0;
    const totalNeededQty = modalAgg?.totalNeeded ?? buyModalGroupQty ?? buyModalItem.qty;
    const matchedForRec = findPart(buyModalItem.partName);
    const movementForRec = findPartMovement(
      buyModalItem.partName,
      partMovements,
      matchedForRec?.id
    );
    const rec = computeMovementPurchaseRecommendation({
      movement: movementForRec,
      currentStock: matchedForRec?.stock ?? 0,
      totalNeededQty,
      remainingToOrder: remainingQty,
      mode: 'needs',
    });
    const chosenQty =
      buyQtyMode === 'shortfall' && remainingQty > 0
        ? remainingQty
        : buyQtyMode === 'recommended'
          ? rec.recommendedQty
          : buyQtyMode === 'needed'
            ? totalNeededQty
            : Math.floor(Number(manualBuyQty));
    if (!Number.isFinite(chosenQty) || chosenQty < 1) {
      setBuyModalError(
        tx('Masukkan jumlah pembelian minimal 1 unit.', 'Please enter a purchase quantity of at least 1 unit.')
      );
      return;
    }

    const parsedPrice = Number(modalBuyPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setBuyModalError(
        tx(
          `Masukkan harga beli yang valid (> 0) untuk "${buyModalItem.partName}".`,
          `Please enter a valid purchase price (> 0) for "${buyModalItem.partName}".`
        )
      );
      return;
    }

    const matched = findPart(buyModalItem.partName);
    const combinedLabel =
      modalAgg && modalAgg.sourceLabels.length > 0
        ? modalAgg.sourceLabels.join(', ')
        : buyModalItem.customerLabel || buyModalItem.recipeName || null;

    setBuyingSubmitting(true);
    try {
      await onAddToCart({
        partId: matched?.id ?? null,
        partName: buyModalItem.partName,
        category: buyModalItem.category,
        qty: chosenQty,
        unitPrice: Math.round(parsedPrice),
        needsItemId: buyModalItem.id,
        customerLabel: combinedLabel,
      });
      if (sourceEl) {
        triggerFlyToCart(sourceEl);
      }
      setBuyModalItem(null);
      if (openCartAfter) {
        onOpenCart();
      }
    } catch (err: any) {
      setBuyModalError(
        err?.message ||
          tx('Gagal menambahkan komponen ke keranjang.', 'Failed to add component to cart.')
      );
    } finally {
      setBuyingSubmitting(false);
    }
  };

  const handleConfirmBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    const submitter =
      ((e.nativeEvent as SubmitEvent | undefined)?.submitter as HTMLElement | null) ??
      (e.currentTarget.querySelector('button[type="submit"]') as HTMLElement | null);
    await submitAddToCart(false, submitter);
  };

  const openEditMeta = (item: NeedsItemRecord) => {
    setEditingMetaItem(item);
    setEditJobType(
      item.jobType || (item.recipeName ? 'rakit' : item.usedPcId ? 'rekondisi' : 'servis')
    );
    setEditOrderId(item.orderId ? String(item.orderId) : '');
    setEditCustomerLabel(item.customerLabel || item.recipeName || '');
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMetaItem) return;
    const linkedOrder =
      editJobType === 'servis' && editOrderId
        ? (state.serviceOrders || []).find((o) => String(o.id) === editOrderId)
        : undefined;
    await onUpdateNeedsItemMeta(editingMetaItem.id, {
      jobType: editJobType,
      orderId: linkedOrder ? linkedOrder.id : null,
      customerLabel: linkedOrder ? linkedOrder.customerName : editCustomerLabel.trim() || null,
    });
    setEditingMetaItem(null);
  };

  const activeBuildBatchCount = useMemo(() => {
    const keys = new Set<string>();
    for (const item of state.needsItems) {
      const itemJob = item.jobType || (item.recipeName ? 'rakit' : 'servis');
      if (item.batchId) {
        keys.add(item.batchId);
      } else if (itemJob === 'rakit') {
        const labelKey = (item.customerLabel || 'Rakitan Umum').trim().toLowerCase();
        keys.add(`rakit:${labelKey}`);
      }
    }
    return keys.size;
  }, [state.needsItems]);

  const modalMatchedPart = buyModalItem ? findPart(buyModalItem.partName) : undefined;
  const modalMovement = buyModalItem
    ? findPartMovement(buyModalItem.partName, partMovements, modalMatchedPart?.id)
    : undefined;
  const modalAggregate = buyModalItem
    ? aggregateShortfalls.get(normalizePartNeedKey(buyModalItem.partName))
    : undefined;
  const modalShortfall = modalAggregate?.shortfall ?? 0;
  const modalRemainingToOrder = modalAggregate?.remainingToOrder ?? modalShortfall;
  const modalTotalNeededQty = modalAggregate?.totalNeeded ?? buyModalGroupQty ?? buyModalItem?.qty ?? 1;
  const modalCurrentStock = modalMatchedPart?.stock ?? 0;
  const modalRecRaw = buyModalItem
    ? computeMovementPurchaseRecommendation({
        movement: modalMovement,
        currentStock: modalCurrentStock,
        totalNeededQty: modalTotalNeededQty,
        remainingToOrder: modalRemainingToOrder,
        mode: 'needs',
      })
    : null;
  const modalRec = modalRecRaw ? localizeMovementRecommendation(modalRecRaw, lang) : null;
  const modalChosenQty = buyModalItem
    ? buyQtyMode === 'shortfall' && modalRemainingToOrder > 0
      ? modalRemainingToOrder
      : buyQtyMode === 'recommended' && modalRec
        ? modalRec.recommendedQty
        : buyQtyMode === 'needed'
          ? modalTotalNeededQty
          : Math.max(0, Math.floor(Number(manualBuyQty) || 0))
    : 0;
  const modalParsedPrice = Math.max(0, Number(modalBuyPrice) || 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Daftar Kebutuhan Komponen', 'Component Requirements')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Kelompokkan kebutuhan komponen per pesanan servis, perakitan, atau rekondisi. Kumpulkan pengadaan di Keranjang sebelum memilih pengiriman Hari Berikutnya atau Hari yang Sama.',
              'Group component requirements by client service, custom PC build, or refurbishing. Stage purchases in Cart before selecting Next-Day or Same-Day Delivery.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <ShoppingCart className="h-4 w-4" />
            <span>
              {tx('Buka Keranjang', 'Open Cart')} ({cartItems.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap shrink-0 shadow-sm shadow-sky-500/25"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Tambah Kebutuhan Komponen', 'Add Component Need')}</span>
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {(cartItems.length > 0 || inTransitDeliveries.length > 0) && (
          <motion.div
            key="needs-cart-strip"
            initial={prefersReduced ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: IOS_EASE }}
            className="surface-card surface-tint-sky rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
          >
            <div className="flex flex-wrap items-center gap-4">
              {cartItems.length > 0 && (
                <span className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-100">
                  <ShoppingCart className="h-4 w-4 text-sky-500 shrink-0" />
                  <span>
                    <strong className="font-num">{cartItems.length}</strong>{' '}
                    {tx(
                      'komponen terkumpul di Keranjang (belum dibeli hingga Anda menekan tombol Beli)',
                      'component(s) staged in Cart (not purchased until checkout is confirmed)'
                    )}
                  </span>
                </span>
              )}
              {inTransitDeliveries.length > 0 && (
                <span className="inline-flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
                  <UrgentPulseDot tone="amber" />
                  <Truck className="h-4 w-4 shrink-0" />
                  <span>
                    <strong className="font-num">{inTransitDeliveries.length}</strong>{' '}
                    {tx(
                      'pengiriman Hari Berikutnya sedang dalam perjalanan',
                      'Next-Day shipment(s) currently in transit'
                    )}
                  </span>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenCart}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap shadow-xs"
            >
              {tx('Lihat Keranjang & Pengiriman', 'View Cart & Shipments')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Colorful KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StaggerCard index={0} className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Menunggu Pemenuhan', 'Pending Fulfillment')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              <AnimatedNumber
                value={summaryStats.pendingCount}
                formatter={(n) => `${Math.round(n)} ${tx('item', Math.round(n) === 1 ? 'item' : 'items')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-sm shadow-amber-500/25">
            <ClipboardList className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard index={1} className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Stok Gudang Tersedia', 'Warehouse Stock Ready')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber
                value={summaryStats.readyCount}
                formatter={(n) =>
                  `${Math.round(n)} ${tx('item siap', Math.round(n) === 1 ? 'item ready' : 'items ready')}`
                }
              />
            </p>
            {summaryStats.shortfallItemsCount > 0 && (
              <p className="font-num text-xs text-amber-600 dark:text-amber-400 mt-1">
                {summaryStats.shortfallItemsCount}{' '}
                {tx('kebutuhan masih kekurangan stok', 'requirements still short on stock')}
              </p>
            )}
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/25">
            <PackageCheck className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard index={2} className="surface-card surface-tint-rose surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-rose-700 dark:text-rose-300">
              {tx('Kekurangan Gabungan', 'Combined Shortfall')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-rose-600 dark:text-rose-400">
              <AnimatedNumber
                value={summaryStats.totalShortfallUnits}
                formatter={(n) => `${Math.round(n)} ${tx('unit', Math.round(n) === 1 ? 'unit' : 'units')}`}
              />
            </p>
            <p className="font-num text-xs text-slate-600 dark:text-slate-400 mt-1">
              {summaryStats.shortPartsCount > 0
                ? tx(
                    `${summaryStats.shortPartsCount} jenis komponen (lintas pesanan & rakitan)`,
                    `${summaryStats.shortPartsCount} component types (across orders & builds)`
                  )
                : tx('Seluruh kebutuhan terpenuhi', 'All requirements are covered')}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-rose-500/25">
            <AlertTriangle className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard index={3} className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Sudah Digunakan (HPP)', 'Issued to Jobs (COGS)')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-sky-600 dark:text-sky-400">
              <AnimatedNumber
                value={summaryStats.completedCount}
                formatter={(n) => `${Math.round(n)} ${tx('item', Math.round(n) === 1 ? 'item' : 'items')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-sky-500/25">
            <Check className="h-6 w-6" />
          </span>
        </StaggerCard>
      </div>

      {/* Cross-order & cross-build shortfall aggregation panel */}
      <AnimatePresence initial={false}>
        {shortfallSummaryList.length > 0 && (
          <motion.section
            key="shortfall-aggregation"
            aria-label={tx('Rekapitulasi Kekurangan Komponen Gabungan', 'Combined Component Shortfall Summary')}
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="surface-card surface-tint-amber rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-sm shadow-amber-500/20">
                  <AlertTriangle className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-amber-800 dark:text-amber-300">
                    {tx(
                      `Rekapitulasi Kekurangan Stok Gabungan (${shortfallSummaryList.length} jenis komponen · total kurang `,
                      `Combined Stock Shortfall Summary (${shortfallSummaryList.length} component types · total short `
                    )}
                    <span className="font-num">{summaryStats.totalShortfallUnits}</span>{' '}
                    {tx('unit)', summaryStats.totalShortfallUnits === 1 ? 'unit)' : 'units)')}
                  </h3>
                  <p className="text-xs text-amber-700/90 dark:text-amber-200/80">
                    {tx(
                      'Total kebutuhan dihitung dari seluruh pesanan servis, perakitan PC, dan rekondisi yang menunggu agar stok bersama tidak terhitung ganda.',
                      'Total demand aggregates all pending service orders, custom PC builds, and refurbishments so shared inventory is never double-counted.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <AnimatePresence initial={false}>
                {shortfallSummaryList.map((entry, idx) => {
                  const catVis = getCategoryVisual(entry.category);
                  return (
                    <StaggerCard
                      key={entry.partKey}
                      index={idx}
                      layout
                      hoverScale={1.012}
                      className="rounded-xl border border-amber-500/25 bg-white/95 dark:bg-[#0B111D]/90 px-4 py-3 flex items-center justify-between gap-3 shadow-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <MarqueeText as="p" className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 flex-1">
                            {entry.partName}
                          </MarqueeText>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${catVis.badgeClass}`}>
                            {entry.category}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 font-num mt-1">
                          {tx('Total butuh', 'Total need')} <strong>{entry.totalNeeded}</strong> (
                          {entry.pendingCount} {tx('kebutuhan', 'needs')}) · {tx('Stok', 'Stock')}{' '}
                          <strong>{entry.stock}</strong> ·{' '}
                          <span className="font-bold text-rose-600 dark:text-rose-400">
                            {tx(`Kurang ${entry.shortfall} unit`, `Short ${entry.shortfall} units`)}
                          </span>
                          {entry.inCartQty > 0
                            ? ` · ${tx('Di Keranjang:', 'In Cart:')} ${entry.inCartQty}`
                            : ''}
                          {entry.inTransitQty > 0
                            ? ` · ${tx('Dikirim:', 'In Transit:')} ${entry.inTransitQty}`
                            : ''}
                        </p>
                        <MarqueeText as="p" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {tx('Alokasi:', 'Used by:')} {entry.sourceLabels.join(', ')}
                        </MarqueeText>
                      </div>
                      <span
                        className={`font-num text-xs font-bold whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full ${
                          entry.remainingToOrder > 0
                            ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                            : 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {entry.remainingToOrder > 0
                          ? tx(`Perlu pengadaan ${entry.remainingToOrder}x`, `Order ${entry.remainingToOrder}x`)
                          : entry.inCartQty > 0
                            ? tx('Sudah di Keranjang', 'In Cart')
                            : tx('Dalam Pengiriman', 'In Transit')}
                      </span>
                    </StaggerCard>
                  );
                })}
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Quick link to Rakit PC tab when PC builds exist */}
      {activeBuildBatchCount > 0 && (
        <SurfaceCard hoverScale={1.008} className="surface-card surface-tint-sky rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-10 w-10 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-sky-500/20">
              <Cpu className="h-5 w-5" />
            </span>
            <span className="text-slate-700 dark:text-slate-200">
              {lang === 'en' ? (
                <>
                  There are <strong className="font-num">{activeBuildBatchCount}</strong> active PC build
                  projects — component stock usage &amp; custom build sales are managed in{' '}
                  <strong>PC Builds</strong>.
                </>
              ) : (
                <>
                  Terdapat <strong className="font-num">{activeBuildBatchCount}</strong> proyek perakitan PC aktif — penggunaan stok komponen dan pencatatan penjualan rakitan dikelola pada tab{' '}
                  <strong>Rakit PC</strong>.
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={onGoToRakitPc}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap shrink-0 shadow-xs"
          >
            <span>{tx('Buka Tab Rakit PC', 'Open PC Builds')}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </SurfaceCard>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          layoutId="needs-job-tabs"
          value={jobFilter}
          onChange={setJobFilter}
          options={[
            { id: 'ALL', label: tx('Semua Keperluan', 'All Categories') },
            { id: 'servis', label: tx('Servis Pelanggan', 'Client Service') },
            { id: 'rakit', label: tx('Perakitan PC', 'PC Builds') },
            { id: 'rekondisi', label: tx('Rekondisi PC Bekas', 'Used PC Refurb') },
          ]}
        />

        <div className="flex items-center gap-2">
          <label
            htmlFor="needs-customer-filter"
            className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            {tx('Pelanggan / Pesanan:', 'Client / Order:')}
          </label>
          <select
            id="needs-customer-filter"
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            aria-label={tx('Filter pelanggan atau pesanan', 'Filter by client or order')}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          >
            <option value="ALL">{tx('Semua Pelanggan / Pesanan', 'All Clients / Orders')}</option>
            {customerSuggestions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Needs Table */}
      <SurfaceCard hoverScale={1.003} className="surface-card rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/90 dark:bg-[#0B111D]">
                <th className="py-3 px-3">{tx('Komponen & Kategori', 'Component & Category')}</th>
                <th className="py-3 px-2.5">{tx('Pelanggan / Pesanan', 'Client / Order')}</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">
                  {tx('Butuh / Stok', 'Needed / Stock')}
                </th>
                <th className="py-3 px-2.5 whitespace-nowrap">{tx('Pergerakan', 'Movement')}</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">
                  {tx('Harga Beli', 'Unit Cost')}
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Tindakan', 'Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
              {groupedNeedsRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    <p>
                      {state.needsItems.length === 0
                        ? tx('Daftar kebutuhan komponen masih kosong.', 'Component requirements list is empty.')
                        : tx(
                            'Tidak ada kebutuhan komponen yang sesuai dengan filter pelanggan atau pesanan ini.',
                            'No component requirements match this client or order filter.'
                          )}
                    </p>
                    <button
                      type="button"
                      onClick={() => setAddModalOpen(true)}
                      className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{tx('Tambah Kebutuhan Komponen', 'Add Component Need')}</span>
                    </button>
                  </td>
                </tr>
              ) : (
                <AnimatePresence initial={false}>
                  {groupedNeedsRows.map((group) => {
                    const primaryItem = group.items[0];
                    const movement = findPartMovement(
                      group.partName,
                      partMovements,
                      group.matchedPart?.id
                    );

                      const catVis = getCategoryVisual(group.category);
                      return (
                      <motion.tr
                        key={group.groupKey}
                        layout="position"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: -12 }}
                        transition={{ duration: 0.16, ease: IOS_EASE }}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors align-top"
                      >
                      <td className="py-3.5 px-3.5 max-w-[210px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${catVis.dotClass}`} />
                          <MarqueeText as="p" className="font-semibold text-slate-900 dark:text-slate-100 flex-1">
                            {group.partName}
                          </MarqueeText>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${catVis.badgeClass}`}>
                            {group.category}
                          </span>
                          {(group.items.length > 1 || primaryItem.recipeName) && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {group.items.length > 1
                                ? `${group.items.length} ${tx('pesanan/kebutuhan', 'orders/needs')}`
                                : primaryItem.recipeName
                                  ? `${tx('Resep:', 'Recipe:')} ${primaryItem.recipeName}`
                                  : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 max-w-[230px]">
                        <div className="space-y-1.5">
                          {group.items.map((item) => {
                            const itemJob =
                              item.jobType ||
                              (item.recipeName
                                ? 'rakit'
                                : item.usedPcId
                                  ? 'rekondisi'
                                  : 'servis');
                            const itemLabel = (item.customerLabel || item.recipeName || '').trim();
                            const linkedOrder = item.orderId
                              ? (state.serviceOrders || []).find((o) => o.id === item.orderId)
                              : undefined;
                            const resolvedCustomer =
                              linkedOrder?.customerName ||
                              itemLabel ||
                              tx('Umum (belum ditetapkan)', 'General (unassigned)');

                            return (
                              <div
                                key={item.id}
                                className={`flex items-start justify-between gap-1.5 ${
                                  group.items.length > 1
                                    ? 'pt-1.5 first:pt-0 border-t first:border-t-0 border-slate-200/70 dark:border-slate-800/70'
                                    : ''
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <MarqueeText
                                    as="p"
                                    className={`text-[11px] font-semibold ${
                                      itemJob === 'rakit'
                                        ? 'text-violet-600 dark:text-violet-400'
                                        : itemJob === 'rekondisi'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-sky-600 dark:text-sky-400'
                                    }`}
                                  >
                                    {itemJob === 'rakit'
                                      ? tx('Perakitan Komputer', 'PC Build')
                                      : itemJob === 'rekondisi'
                                        ? tx('Rekondisi PC Bekas', 'Used PC Refurb')
                                        : linkedOrder
                                          ? `${tx('Pesanan', 'Order')} #${linkedOrder.id} · ${linkedOrder.serviceCategory}`
                                          : tx('Servis Pelanggan', 'Client Service')}
                                  </MarqueeText>
                                  <MarqueeText as="p" className="text-xs text-slate-700 dark:text-slate-200">
                                    {resolvedCustomer}
                                    {group.items.length > 1 ? (
                                      <span className="font-num text-[11px] text-slate-500 dark:text-slate-400">
                                        {' '}
                                        ({item.qty}x)
                                      </span>
                                    ) : null}
                                  </MarqueeText>
                                </div>
                                <div className="inline-flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openEditMeta(item)}
                                    aria-label={tx(
                                      `Ubah pelanggan untuk ${item.partName} (${resolvedCustomer})`,
                                      `Edit client assignment for ${item.partName} (${resolvedCustomer})`
                                    )}
                                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingItem(item)}
                                    aria-label={tx(
                                      `Hapus kebutuhan ${item.partName} (${resolvedCustomer})`,
                                      `Delete need ${item.partName} (${resolvedCustomer})`
                                    )}
                                    className="p-1 rounded text-rose-500 hover:bg-rose-500/10"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 text-right whitespace-nowrap">
                        <div>
                          <span className="font-num font-bold text-slate-900 dark:text-slate-100">
                            {group.filteredQty}
                          </span>
                          <span className="text-xs text-slate-400 mx-1">/</span>
                          <span
                            className={`font-num text-xs font-semibold ${
                              group.isFullyCovered
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {group.stock} {tx('stok', 'stock')}
                          </span>
                        </div>
                        {!group.isCompleted && group.totalNeededGlobal > group.filteredQty && (
                          <p className="text-[11px] font-num text-slate-500 dark:text-slate-400 mt-0.5">
                            {tx('Total semua pesanan:', 'All orders total:')} {group.totalNeededGlobal} (
                            {group.pendingCountGlobal} {tx('item', 'items')})
                          </p>
                        )}
                        <div className="text-[11px] font-semibold mt-0.5">
                          {group.isCompleted ? (
                            <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
                              <Check className="h-3 w-3" />
                              {tx('Sudah Digunakan', 'Issued')}
                            </span>
                          ) : group.isFullyCovered ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {tx('Stok Tersedia', 'In Stock')}
                            </span>
                          ) : group.actionState === 'in_cart' ? (
                            <span className="text-sky-600 dark:text-sky-400 font-num">
                              {tx('Di Keranjang', 'In Cart')} ({group.inCartQty}x)
                            </span>
                          ) : group.actionState === 'in_transit' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-num">
                              {tx('Dikirim', 'In Transit')} ({group.inTransitQty}x)
                              {group.earliestArrivalDate
                                ? ` · ${tx('Tiba', 'ETA')} ${formatDate(group.earliestArrivalDate)}`
                                : ''}
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <span
                                title={
                                  group.isContestedShortfall
                                    ? tx(
                                        `Stok terbagi: total kebutuhan ${group.totalNeededGlobal} unit lintas pekerjaan, stok gudang ${group.stock} unit (kurang ${group.shortfall}).`,
                                        `Shared stock shortfall: ${group.totalNeededGlobal} units needed across jobs, ${group.stock} in warehouse (short ${group.shortfall}).`
                                      )
                                    : undefined
                                }
                                className="text-amber-600 dark:text-amber-400 font-num block"
                              >
                                {group.isContestedShortfall
                                  ? tx(
                                      `Stok Kurang (${group.remainingToOrder} · terbagi)`,
                                      `Short (${group.remainingToOrder} · shared)`
                                    )
                                  : tx(`Stok Kurang (${group.remainingToOrder})`, `Short (${group.remainingToOrder})`)}
                              </span>
                              {(group.inCartQty > 0 || group.inTransitQty > 0) && (
                                <span className="block text-[10px] font-num text-sky-600 dark:text-sky-400">
                                  {group.inCartQty > 0
                                    ? `${tx('Di Keranjang:', 'In Cart:')} ${group.inCartQty}x`
                                    : ''}
                                  {group.inCartQty > 0 && group.inTransitQty > 0 ? ' · ' : ''}
                                  {group.inTransitQty > 0
                                    ? `${tx('Dikirim:', 'In Transit:')} ${group.inTransitQty}x`
                                    : ''}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        {movement ? (
                          <div>
                            <p className={`text-xs font-semibold ${movementColor(movement.status)}`}>
                              {movement.isNewObservation
                                ? tx('Baru Aktif (1 hari · Pantau)', 'New (1-day obs)')
                                : movement.status}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-num">
                              {movement.activeDays} {tx('hr aktif', 'active d')} ·{' '}
                              {(movement.weightedDailyRate ?? 0).toFixed(1)}/{tx('hr', 'd')} ({movement.outQty30d}{' '}
                              {tx('unit', 'u')}) ·{' '}
                              {movement.lastUsedDate ? formatDate(movement.lastUsedDate) : tx('Belum ada', 'None')}
                            </p>
                          </div>
                        ) : (
                          <div>
                            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                              {tx('Komponen Baru', 'New Part')}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {tx('Belum ada riwayat', 'No history yet')}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right font-num text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {group.unitPrice != null ? formatMoney(group.unitPrice, sym) : '-'}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {group.isCompleted ? (
                          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                            {tx('Selesai', 'Completed')}
                          </span>
                        ) : group.shouldShowBuyButton ? (
                          <button
                            type="button"
                            onClick={() => openBuyModal(primaryItem, 'shortfall', group.filteredQty)}
                            aria-label={tx(`Beli ${group.partName}`, `Purchase ${group.partName}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <ShoppingCart className="h-3.5 w-3.5" />
                            <span>
                              {tx('Beli', 'Buy')} ({group.remainingToOrder}x)
                            </span>
                          </button>
                        ) : group.actionState === 'in_cart' ? (
                          <button
                            type="button"
                            onClick={onOpenCart}
                            aria-label={tx(`Lihat ${group.partName} di Keranjang`, `View ${group.partName} in Cart`)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <ShoppingCart className="h-3.5 w-3.5" />
                            <span>
                              {tx('Di Keranjang', 'In Cart')} ({group.inCartQty}x)
                            </span>
                          </button>
                        ) : group.actionState === 'in_transit' ? (
                          <button
                            type="button"
                            onClick={onOpenCart}
                            aria-label={tx(`Lihat pengiriman ${group.partName}`, `View shipment for ${group.partName}`)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <Truck className="h-3.5 w-3.5" />
                            <span>{tx('Dikirim', 'In Transit')}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            {tx('Stok Cukup', 'Stock Covered')}
                          </span>
                        )}
                      </td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              )}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      {/* Add Need Pop-Up Window */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title={tx('Tambah Kebutuhan Komponen', 'Add Component Requirement')}
        subtitle={tx(
          'Catat kebutuhan komponen baru dan kaitkan langsung ke pesanan servis, perakitan, atau unit PC bekas.',
          'Record a new component requirement and assign it to a service order, custom build, or used PC.'
        )}
        icon={<ClipboardList className="h-4 w-4" />}
        tone="sky"
        size="lg"
        titleId="add-need-modal-title"
        closeAriaLabel={tx('Tutup jendela tambah kebutuhan komponen', 'Close add component requirement modal')}
        disableBackdropClose={addingBusy}
      >
        <form onSubmit={handleAdd} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="need-job-type"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Keperluan', 'Job Type')}
              </label>
              <select
                id="need-job-type"
                value={jobType}
                onChange={(e) => {
                  const nextJob = e.target.value as 'servis' | 'rakit' | 'rekondisi';
                  setJobType(nextJob);
                  if (nextJob !== 'servis') setSelectedOrderId('');
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="servis">{tx('Servis Pelanggan', 'Client Service')}</option>
                <option value="rakit">{tx('Perakitan Komputer', 'Custom PC Build')}</option>
                <option value="rekondisi">{tx('Rekondisi PC Bekas', 'Used PC Refurbishment')}</option>
              </select>
            </div>

            <div>
              {jobType === 'servis' ? (
                <>
                  <label
                    htmlFor="need-order-select"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx('Pesanan Pelanggan Servis', 'Client Service Order')}
                  </label>
                  <select
                    id="need-order-select"
                    value={selectedOrderId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedOrderId(val);
                      const ord = activeServiceOrders.find((o) => String(o.id) === val);
                      if (ord) setCustomerLabel(ord.customerName);
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="">{tx('-- Manual / Pelanggan Lain --', '-- Manual / Other Client --')}</option>
                    {activeServiceOrders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        {tx('Pesanan', 'Order')} #{ord.id} · {ord.customerName} ({ord.serviceCategory})
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  <label
                    htmlFor="need-customer"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {jobType === 'rekondisi'
                      ? tx('Unit PC Bekas', 'Used PC Unit')
                      : tx('Proyek Perakitan Komputer', 'PC Build Project')}
                  </label>
                  <input
                    id="need-customer"
                    type="text"
                    list="customer-order-suggestions"
                    value={customerLabel}
                    onChange={(e) => setCustomerLabel(e.target.value)}
                    placeholder={
                      jobType === 'rekondisi'
                        ? tx('Contoh: PC Bekas Kantor', 'e.g., Office Used PC')
                        : tx('Contoh: PC Gaming - Raka', 'e.g., Gaming PC - Raka')
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </>
              )}
              <datalist id="customer-order-suggestions">
                {customerSuggestions.map((label) => (
                  <option key={label} value={label} />
                ))}
              </datalist>
            </div>
          </div>

          {jobType === 'servis' && !selectedOrderId && (
            <div>
              <label
                htmlFor="need-customer-manual"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Nama Pelanggan Servis Manual (Opsional)', 'Manual Client Name (Optional)')}
              </label>
              <input
                id="need-customer-manual"
                type="text"
                list="customer-order-suggestions"
                value={customerLabel}
                onChange={(e) => setCustomerLabel(e.target.value)}
                placeholder={tx('Contoh: Email #125 - Budi', 'e.g., Ticket #125 - Alex')}
                aria-label={tx('Pelanggan servis manual', 'Manual service client')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-4">
              <label
                htmlFor="need-cat"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Kategori Komponen', 'Component Category')}
              </label>
              <select
                id="need-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                {PART_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-6">
              <label
                htmlFor="need-name"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Nama Komponen', 'Component Name')}
              </label>
              <SearchablePartNameSelect
                id="need-name"
                parts={state.parts}
                value={partName}
                preferredCategory={category}
                onChange={(val) => handleSelectSuggestion(val)}
                currencySymbol={sym}
                placeholder={tx('Pilih atau cari nama komponen...', 'Select or search component name...')}
                ariaLabel={tx('Nama Komponen', 'Component Name')}
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="need-qty"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Jumlah', 'Qty')}
              </label>
              <input
                id="need-qty"
                type="number"
                min="1"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
                className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <SimilarPartWarning
            parts={state.parts}
            candidateName={partName}
            currencySymbol={sym}
            compact
            onUseExistingPart={(part) => {
              setPartName(part.name);
              setCategory(part.category);
            }}
          />

          <ValidationErrorBanner error={addError} />

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {tx('Batal', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={addingBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {addingBusy ? tx('Menyimpan...', 'Saving...') : tx('Tambah ke Daftar', 'Add to List')}
              </span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Customer / Job Assignment Modal */}
      <Modal
        open={Boolean(editingMetaItem)}
        onClose={() => setEditingMetaItem(null)}
        title={tx('Sesuaikan Pelanggan / Pesanan', 'Update Client / Order Assignment')}
        subtitle={
          editingMetaItem
            ? `${editingMetaItem.partName} (${editingMetaItem.qty} ${tx('unit', editingMetaItem.qty === 1 ? 'unit' : 'units')})`
            : undefined
        }
        icon={<Pencil className="h-4 w-4" />}
        tone="sky"
        size="md"
        titleId="edit-meta-title"
        closeAriaLabel={tx('Tutup modal penyesuaian pelanggan', 'Close client assignment modal')}
      >
        {editingMetaItem && (
          <form onSubmit={handleSaveMeta} className="space-y-3.5">
            <div>
              <label
                htmlFor="edit-meta-job-type"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Keperluan', 'Job Type')}
              </label>
              <select
                id="edit-meta-job-type"
                value={editJobType}
                onChange={(e) => {
                  const nextJob = e.target.value as 'servis' | 'rakit' | 'rekondisi';
                  setEditJobType(nextJob);
                  if (nextJob !== 'servis') setEditOrderId('');
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="servis">{tx('Servis Pelanggan', 'Client Service')}</option>
                <option value="rakit">{tx('Perakitan Komputer', 'Custom PC Build')}</option>
                <option value="rekondisi">{tx('Rekondisi PC Bekas', 'Used PC Refurbishment')}</option>
              </select>
            </div>
            {editJobType === 'servis' && (
              <div>
                <label
                  htmlFor="edit-meta-order"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Pesanan Pelanggan Servis', 'Client Service Order')}
                </label>
                <select
                  id="edit-meta-order"
                  value={editOrderId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditOrderId(val);
                    const ord = (state.serviceOrders || []).find((o) => String(o.id) === val);
                    if (ord) setEditCustomerLabel(ord.customerName);
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">
                    {tx('-- Manual / Tidak terhubung ke pesanan --', '-- Manual / Unlinked --')}
                  </option>
                  {activeServiceOrders.map((ord) => (
                    <option key={ord.id} value={ord.id}>
                      {tx('Pesanan', 'Order')} #{ord.id} · {ord.customerName} ({ord.serviceCategory})
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(!editOrderId || editJobType !== 'servis') && (
              <div>
                <label
                  htmlFor="edit-meta-customer"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {editJobType === 'servis'
                    ? tx('Pelanggan Servis (Manual)', 'Client Service (Manual)')
                    : editJobType === 'rekondisi'
                      ? tx('Unit PC Bekas', 'Used PC Unit')
                      : tx('Proyek Perakitan Komputer', 'PC Build Project')}
                </label>
                <input
                  id="edit-meta-customer"
                  type="text"
                  list="customer-order-suggestions"
                  value={editCustomerLabel}
                  onChange={(e) => setEditCustomerLabel(e.target.value)}
                  placeholder={
                    editJobType === 'servis'
                      ? tx('Contoh: Email #125 - Budi', 'e.g., Ticket #125 - Alex')
                      : editJobType === 'rekondisi'
                        ? tx('Contoh: PC Bekas Kantor', 'e.g., Office Used PC')
                        : tx('Contoh: PC Gaming - Raka', 'e.g., Gaming PC - Raka')
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setEditingMetaItem(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
              >
                {tx('Simpan', 'Save')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Purchase -> Add to Cart Modal */}
      <Modal
        open={Boolean(buyModalItem)}
        onClose={() => setBuyModalItem(null)}
        title={tx('Tambah ke Keranjang Pembelian Komponen', 'Add to Component Purchase Cart')}
        subtitle={tx(
          'Tentukan kuantitas dan harga beli, lalu kumpulkan di Keranjang sebelum memilih pengiriman (Hari Berikutnya / Hari yang Sama).',
          'Specify quantity and unit price, then stage items in Cart before choosing Next-Day or Same-Day Delivery.'
        )}
        icon={<ShoppingCart className="h-4 w-4" />}
        tone="sky"
        size="lg"
        titleId="buy-modal-title"
        closeAriaLabel={tx('Tutup modal pembelian', 'Close purchase modal')}
        disableBackdropClose={buyingSubmitting}
      >
        {buyModalItem && (
          <form onSubmit={handleConfirmBuy} className="space-y-4">
            {/* Part & Movement Summary */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {buyModalItem.partName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {buyModalItem.category}
                    {modalAggregate && modalAggregate.sourceLabels.length > 0
                      ? ` · ${modalAggregate.sourceLabels.join(', ')}`
                      : buyModalItem.customerLabel || buyModalItem.recipeName
                        ? ` · ${buyModalItem.customerLabel || buyModalItem.recipeName}`
                        : ''}
                  </p>
                </div>
                <div className="text-right font-num text-xs space-y-0.5 shrink-0">
                  <p className="text-slate-500 dark:text-slate-400">
                    {tx('Total Kebutuhan', 'Total Needed')} ({modalAggregate?.pendingCount ?? 1}{' '}
                    {tx('pesanan', 'orders')}):{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {modalTotalNeededQty} {tx('unit', 'units')}
                    </span>
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {tx('Stok Gudang:', 'Warehouse Stock:')}{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {modalCurrentStock} {tx('unit', 'units')}
                    </span>
                  </p>
                  {modalRemainingToOrder > 0 && (
                    <p className="text-rose-600 dark:text-rose-400 font-semibold">
                      {tx('Perlu Dibeli:', 'To Order:')} {modalRemainingToOrder} {tx('unit', 'units')}
                    </p>
                  )}
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">
                    {tx('Pergerakan Mandiri (30 Hari):', 'Independent Velocity (30d):')}{' '}
                  </span>
                  {modalMovement ? (
                    <span className={`font-semibold ${movementColor(modalMovement.status)}`}>
                      {modalMovement.isNewObservation
                        ? tx('Baru Aktif (1 hari · Pantau)', 'New (1-day obs)')
                        : modalMovement.status}
                    </span>
                  ) : (
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {tx('Komponen Baru (belum ada riwayat)', 'New Part (no history yet)')}
                    </span>
                  )}
                </div>
                {modalMovement && (
                  <span className="font-num text-slate-500 dark:text-slate-400">
                    {modalMovement.activeDays} {tx('hari aktif', 'active d')} ·{' '}
                    {(modalMovement.weightedDailyRate ?? 0).toFixed(2)} {tx('unit/hr', 'u/d')} (
                    {modalMovement.outQty30d} {tx('unit', 'units')}) · {tx('Terakhir:', 'Last:')}{' '}
                    {modalMovement.lastUsedDate ? formatDate(modalMovement.lastUsedDate) : tx('Belum pernah', 'Never')}
                  </span>
                )}
              </div>
              {modalMovement && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {movementHint(modalMovement.status, lang)}
                  {modalRemainingToOrder > 0
                    ? ` · ${tx('Sisa kekurangan yang perlu dibeli:', 'Remaining shortfall to purchase:')} ${modalRemainingToOrder} ${tx('unit', 'units')}.`
                    : ''}
                </p>
              )}
            </div>

            {/* Quantity Mode Choice */}
            <fieldset className="space-y-2">
              <legend className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {tx('Jumlah Pembelian', 'Purchase Quantity')}
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {modalRemainingToOrder > 0 && (
                  <label
                    htmlFor="buy-mode-shortfall"
                    className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                      buyQtyMode === 'shortfall'
                        ? 'border-sky-500 bg-sky-500/10'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D]'
                    }`}
                  >
                    <input
                      id="buy-mode-shortfall"
                      type="radio"
                      name="buy-qty-mode"
                      checked={buyQtyMode === 'shortfall'}
                      onChange={() => setBuyQtyMode('shortfall')}
                      className="mt-0.5 accent-sky-600"
                    />
                    <div className="text-xs">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {tx('Sesuai Kekurangan', 'Match Shortfall')}
                      </p>
                      <p className="font-num text-amber-600 dark:text-amber-400 font-semibold mt-0.5">
                        {tx('Beli', 'Buy')} {modalRemainingToOrder} {tx('unit', 'units')}
                      </p>
                    </div>
                  </label>
                )}

                {modalRec && (
                  <label
                    htmlFor="buy-mode-recommended"
                    className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                      buyQtyMode === 'recommended'
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D]'
                    }`}
                  >
                    <input
                      id="buy-mode-recommended"
                      type="radio"
                      name="buy-qty-mode"
                      checked={buyQtyMode === 'recommended'}
                      onChange={() => setBuyQtyMode('recommended')}
                      className="mt-0.5 accent-emerald-600"
                    />
                    <div className="text-xs min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {tx('Sesuai Pergerakan', 'Based on Movement')}
                      </p>
                      <p className="font-num text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                        {tx('Beli', 'Buy')} {modalRec.recommendedQty} {tx('unit', 'units')}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {modalRec.reason}
                      </p>
                    </div>
                  </label>
                )}

                <label
                  htmlFor="buy-mode-needed"
                  className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                    buyQtyMode === 'needed'
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D]'
                  }`}
                >
                  <input
                    id="buy-mode-needed"
                    type="radio"
                    name="buy-qty-mode"
                    checked={buyQtyMode === 'needed'}
                    onChange={() => setBuyQtyMode('needed')}
                    className="mt-0.5 accent-sky-600"
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {tx('Sesuai Total Kebutuhan', 'Match Total Need')}
                    </p>
                    <p className="font-num text-slate-500 dark:text-slate-400 mt-0.5">
                      {tx('Beli', 'Buy')} {modalTotalNeededQty} {tx('unit', 'units')}
                    </p>
                  </div>
                </label>

                <label
                  htmlFor="buy-mode-manual"
                  className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                    buyQtyMode === 'manual'
                      ? 'border-sky-500 bg-sky-500/10'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D]'
                  }`}
                >
                  <input
                    id="buy-mode-manual"
                    type="radio"
                    name="buy-qty-mode"
                    checked={buyQtyMode === 'manual'}
                    onChange={() => setBuyQtyMode('manual')}
                    className="mt-0.5 accent-sky-600"
                  />
                  <div className="text-xs">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {tx('Input Manual', 'Custom Quantity')}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {tx('Tentukan jumlah unit secara manual', 'Specify unit quantity manually')}
                    </p>
                  </div>
                </label>
              </div>

              {buyQtyMode === 'manual' && (
                <div className="pt-1">
                  <label
                    htmlFor="buy-manual-qty"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx('Jumlah Unit Dibeli (Manual)', 'Quantity to Purchase (Custom)')}
                  </label>
                  <input
                    id="buy-manual-qty"
                    type="number"
                    min="1"
                    value={manualBuyQty}
                    onChange={(e) => setManualBuyQty(e.target.value)}
                    required
                    className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}
            </fieldset>

            {/* Unit Price */}
            <div>
              <label
                htmlFor="buy-modal-price"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Harga Beli / Unit', 'Unit Purchase Price')} ({sym})
              </label>
              <input
                id="buy-modal-price"
                type="number"
                min="1"
                value={modalBuyPrice}
                onChange={(e) => setModalBuyPrice(e.target.value)}
                required
                placeholder={tx('Masukkan harga beli satuan', 'Enter unit purchase price')}
                className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              {modalMatchedPart &&
                modalMatchedPart.stock > 0 &&
                modalParsedPrice > 0 &&
                Math.round(modalParsedPrice) !== modalMatchedPart.buyPrice && (
                  <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                    {tx(
                      `Harga Master akan diperbarui dari ${formatMoney(modalMatchedPart.buyPrice, sym)} menjadi ${formatMoney(Math.round(modalParsedPrice), sym)} saat checkout (otomatis mencatat koreksi harga pada ${modalMatchedPart.stock} stok tersisa).`,
                      `Master unit cost will update from ${formatMoney(modalMatchedPart.buyPrice, sym)} to ${formatMoney(Math.round(modalParsedPrice), sym)} upon checkout (automatically recording a price variance on ${modalMatchedPart.stock} remaining unit(s)).`
                    )}
                  </p>
                )}
            </div>

            {/* Total & Remaining Cash Preview */}
            {(() => {
              const existingCartTotal = cartItems.reduce(
                (s, it) => s + it.qty * it.unitPrice,
                0
              );
              const itemSubtotal = modalChosenQty * Math.round(modalParsedPrice);
              const estimatedRemainingCash = currentCash - existingCartTotal - itemSubtotal;
              const storeMeta = getPartStoreMetaLocalized(getPartStoreType(buyModalItem.category), lang);
              return (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] px-3.5 py-2.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      {tx('Toko:', 'Store:')}{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {storeMeta.label}
                      </strong>
                    </span>
                    <span className="font-num text-slate-500 dark:text-slate-400">
                      {tx('Stok setelah tiba:', 'Stock upon arrival:')}{' '}
                      <strong className="text-sky-600 dark:text-sky-400">
                        {modalCurrentStock + modalChosenQty} {tx('unit', 'units')}
                      </strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tx('Subtotal Item', 'Item Subtotal')}
                      </p>
                      <p className="font-num font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(itemSubtotal, sym)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tx('Kas Saat Ini', 'Current Cash')}
                      </p>
                      <p className="font-num font-bold text-slate-900 dark:text-slate-100">
                        {formatMoney(currentCash, sym)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {tx('Est. Sisa Kas', 'Est. Cash After')}
                      </p>
                      <p
                        className={`font-num font-bold ${
                          estimatedRemainingCash >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatMoney(estimatedRemainingCash, sym)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {buyModalError && (
              <p className="text-xs font-medium text-rose-500">{buyModalError}</p>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setBuyModalItem(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={buyingSubmitting}
                className="px-4 py-2 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-50 text-sky-700 dark:text-sky-300 text-xs font-semibold"
              >
                {buyingSubmitting
                  ? tx('Memproses...', 'Processing...')
                  : tx('Tambah ke Keranjang', 'Add to Cart')}
              </button>
              <button
                type="button"
                disabled={buyingSubmitting}
                onClick={(e) => submitAddToCart(true, e.currentTarget)}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {buyingSubmitting
                  ? tx('Memproses...', 'Processing...')
                  : tx('Tambah & Buka Keranjang', 'Add & Open Cart')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingItem)}
        title={tx('Hapus Kebutuhan Komponen?', 'Delete Component Need?')}
        message={
          deletingItem
            ? tx(
                `Item "${deletingItem.partName}" (${deletingItem.qty} unit) akan dihapus dari Daftar Kebutuhan Komponen.`,
                `Item "${deletingItem.partName}" (${deletingItem.qty} unit(s)) will be removed from Component Requirements.`
              )
            : ''
        }
        onCancel={() => setDeletingItem(null)}
        onConfirm={async () => {
          if (!deletingItem) return;
          const id = deletingItem.id;
          setDeletingItem(null);
          await onDeleteNeedsItem(id);
        }}
      />
    </div>
  );
}
