import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Coins,
  MonitorCog,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShoppingBag,
  Store,
  Trash2,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import {
  computeAggregatePartShortfalls,
  getNeedItemShortfallStatus,
} from '../../lib/accounting.ts';
import { DEFAULT_START_DATE_ISO, PART_CATEGORIES } from '../../lib/constants.ts';
import type { NeedsItemRecord, UsedPcRecord, WorkshopState } from '../../lib/seedData.ts';
import {
  canSellShopListingOnDate,
  getEarliestShopSaleDate,
} from '../../lib/shopDisplay.ts';
import { AnimatePresence, motion } from 'motion/react';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import { AnimatedBar, AnimatedNumber, MarqueeText, SegmentedTabs, StaggerCard } from '../MotionPrimitives.tsx';
import { SearchablePartNameSelect } from '../SearchablePartSelect.tsx';
import { getCategoryVisual } from '../../lib/visualTheme.ts';

interface BrokenPartDraft {
  rowId: number;
  category: string;
  partName: string;
  qty: string;
}

interface UsedPcsViewProps {
  state: WorkshopState;
  onCreateTransaction: (input: {
    date: string;
    type: string;
    description: string;
    category: string;
    nominal: number;
    partId?: number | null;
    partName?: string | null;
    partCategory?: string | null;
    qty?: number | null;
    unitPrice?: number | null;
    usageContext?: string | null;
    isPaid?: boolean;
    paidDate?: string | null;
    usedPcId?: number | null;
    usedPcName?: string | null;
    damageNotes?: string | null;
    brokenParts?: Array<{
      category: string;
      partName: string;
      qty: number;
      buyPrice?: number | null;
    }>;
    needsItemId?: number | null;
    notes?: string | null;
  }) => Promise<void>;
  onUpdateUsedPc: (
    usedPcId: number,
    patch: { status?: 'pending' | 'in_repair' | 'ready'; name?: string; damageNotes?: string | null }
  ) => Promise<void>;
  onListUsedPcOnShop: (input: {
    usedPcId: number;
    listingPrice: number;
    listedDate: string;
  }) => Promise<void>;
  onUpdateShopListingPrice: (listingId: number, price: number) => Promise<void>;
  onDeleteShopListing: (listingId: number) => Promise<void>;
  onSellShopListing: (listingId: number, saleDate: string) => Promise<void>;
  onGoToNeeds: () => void;
}

export function UsedPcsView({
  state,
  onCreateTransaction,
  onUpdateUsedPc,
  onListUsedPcOnShop,
  onUpdateShopListingPrice,
  onDeleteShopListing,
  onSellShopListing,
  onGoToNeeds,
}: UsedPcsViewProps) {
  const { tx, formatDate, formatMoney } = useLanguage();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;

  const usedPcs = state.usedPcs || [];
  const [buyModalOpen, setBuyModalOpen] = useState(false);

  const [purchaseDate, setPurchaseDate] = useState(today);
  const [unitName, setUnitName] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [damageNotes, setDamageNotes] = useState('');
  const [brokenParts, setBrokenParts] = useState<BrokenPartDraft[]>([
    { rowId: 1, category: PART_CATEGORIES[0], partName: '', qty: '1' },
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Repair part pop-up modal state
  const [repairUnit, setRepairUnit] = useState<UsedPcRecord | null>(null);
  const [selectedNeedId, setSelectedNeedId] = useState<string>('');
  const [repairError, setRepairError] = useState<string | null>(null);
  const [repairBusy, setRepairBusy] = useState(false);

  // Selling unit pop-up modal state
  const [sellingUnit, setSellingUnit] = useState<UsedPcRecord | null>(null);
  const [saleDate, setSaleDate] = useState(today);
  const [salePrice, setSalePrice] = useState('');
  const [saleError, setSaleError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Shop Display listing modal & inline editing state
  const [listingUnit, setListingUnit] = useState<UsedPcRecord | null>(null);
  const [listingPrice, setListingPrice] = useState('');
  const [listingDate, setListingDate] = useState(today);
  const [listingError, setListingError] = useState<string | null>(null);
  const [listingBusy, setListingBusy] = useState(false);
  const [editingListingId, setEditingListingId] = useState<number | null>(null);
  const [editingListingPrice, setEditingListingPrice] = useState('');
  const [shopActionBusyId, setShopActionBusyId] = useState<number | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'in_repair' | 'ready' | 'listed'
  >('all');

  const activeUnits = useMemo(
    () => usedPcs.filter((u) => u.status !== 'sold'),
    [usedPcs]
  );
  const pendingCount = useMemo(
    () => activeUnits.filter((u) => u.status === 'pending').length,
    [activeUnits]
  );
  const inRepairCount = useMemo(
    () => activeUnits.filter((u) => u.status === 'in_repair').length,
    [activeUnits]
  );
  const readyCount = useMemo(
    () => activeUnits.filter((u) => u.status === 'ready').length,
    [activeUnits]
  );
  const listedCount = useMemo(
    () => activeUnits.filter((u) => u.status === 'listed').length,
    [activeUnits]
  );
  const filteredActiveUnits = useMemo(() => {
    if (statusFilter === 'all') return activeUnits;
    return activeUnits.filter((u) => u.status === statusFilter);
  }, [activeUnits, statusFilter]);
  const soldUnits = useMemo(
    () => usedPcs.filter((u) => u.status === 'sold'),
    [usedPcs]
  );

  const totalInventoryValue = activeUnits.reduce((sum, u) => sum + u.purchasePrice, 0);
  const totalSoldRevenue = soldUnits.reduce((sum, u) => sum + (u.salePrice ?? 0), 0);
  const totalSoldHpp = soldUnits.reduce(
    (sum, u) => sum + u.purchasePrice + u.repairPartsCost,
    0
  );

  const findMatchedPart = (partName: string) =>
    state.parts.find((p) => p.name.trim().toLowerCase() === partName.trim().toLowerCase());

  const getNeedsForUnit = (unit: UsedPcRecord): NeedsItemRecord[] =>
    state.needsItems.filter(
      (n) =>
        n.usedPcId === unit.id ||
        (!n.usedPcId &&
          n.jobType === 'rekondisi' &&
          (n.customerLabel || '').trim().toLowerCase() === unit.name.trim().toLowerCase())
    );

  const getSelectableNeedsForUnit = (unit: UsedPcRecord): NeedsItemRecord[] => {
    const unitOwn = getNeedsForUnit(unit).filter((n) => n.status !== 'completed');
    const ownIds = new Set(unitOwn.map((n) => n.id));
    const otherPending = state.needsItems.filter(
      (n) => n.status !== 'completed' && !ownIds.has(n.id)
    );
    return [...unitOwn, ...otherPending];
  };

  const aggregateShortfalls = useMemo(
    () =>
      computeAggregatePartShortfalls(
        state.needsItems,
        state.parts,
        state.cartItems || [],
        state.pendingDeliveries || []
      ),
    [state.needsItems, state.parts, state.cartItems, state.pendingDeliveries]
  );

  const handleBuySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBanner(null);

    const parsedPrice = Math.round(Number(purchasePrice));
    if (!unitName.trim()) {
      setFormError(
        tx('Masukkan nama atau spesifikasi PC bekas.', 'Enter the used PC unit name or specs.')
      );
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError(
        tx('Masukkan harga beli PC bekas yang valid (> 0).', 'Enter a valid purchase price (> 0).')
      );
      return;
    }

    const validBroken = brokenParts
      .filter((bp) => bp.partName.trim() !== '')
      .map((bp) => {
        const matched = findMatchedPart(bp.partName);
        return {
          category: bp.category || matched?.category || 'CPU',
          partName: bp.partName.trim(),
          qty: Math.max(1, Math.floor(Number(bp.qty) || 1)),
          buyPrice: matched?.buyPrice ?? null,
        };
      });

    setSubmitting(true);
    try {
      await onCreateTransaction({
        date: purchaseDate,
        type: 'pembelian_pc_bekas',
        description: `Beli PC Bekas Rusak: ${unitName.trim()}`,
        category: 'PC Bekas',
        nominal: parsedPrice,
        usedPcName: unitName.trim(),
        damageNotes: damageNotes.trim() || null,
        brokenParts: validBroken,
        notes: damageNotes.trim() || null,
        isPaid: true,
      });
      setBanner(
        validBroken.length > 0
          ? tx(
              `Pembelian "${unitName.trim()}" (${formatMoney(parsedPrice, sym)}) dicatat sebagai Persediaan PC Bekas & ${validBroken.length} komponen rusak otomatis dimasukkan ke Kebutuhan Komponen.`,
              `Purchase of "${unitName.trim()}" (${formatMoney(parsedPrice, sym)}) recorded to Used PC Inventory & ${validBroken.length} faulty part(s) queued in Component Needs.`
            )
          : tx(
              `Pembelian "${unitName.trim()}" (${formatMoney(parsedPrice, sym)}) dicatat sebagai Persediaan PC Bekas (belum masuk ke HPP hingga unit terjual).`,
              `Purchase of "${unitName.trim()}" (${formatMoney(parsedPrice, sym)}) recorded to Used PC Inventory (deferred from COGS until sold).`
            )
      );
      setUnitName('');
      setPurchasePrice('');
      setDamageNotes('');
      setBrokenParts([{ rowId: 1, category: PART_CATEGORIES[0], partName: '', qty: '1' }]);
      setBuyModalOpen(false);
    } catch (err: any) {
      setFormError(
        err?.message || tx('Gagal mencatat pembelian PC bekas.', 'Failed to record used PC purchase.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openRepairModal = (unit: UsedPcRecord) => {
    if (unit.status !== 'in_repair') return;
    const selectable = getSelectableNeedsForUnit(unit);
    setRepairUnit(unit);
    setRepairError(null);
    setSelectedNeedId(selectable[0] ? String(selectable[0].id) : '');
  };

  const handleInstallFromNeed = async (unit: UsedPcRecord) => {
    setRepairError(null);
    setBanner(null);
    const need = state.needsItems.find((n) => String(n.id) === selectedNeedId);
    if (!need) {
      setRepairError(
        tx(
          'Pilih item dari Daftar Kebutuhan Komponen terlebih dahulu.',
          'Select an item from Component Needs first.'
        )
      );
      return;
    }
    const matchedPart = findMatchedPart(need.partName);
    if (!matchedPart) {
      setRepairError(
        tx(
          `Komponen "${need.partName}" belum terdaftar di Master Komponen / Persediaan. Lakukan pembelian terlebih dahulu di menu Kebutuhan Komponen.`,
          `Part "${need.partName}" is not in Master Parts / Inventory yet. Purchase it via Component Needs first.`
        )
      );
      return;
    }
    if (matchedPart.stock < need.qty) {
      setRepairError(
        tx(
          `Stok "${matchedPart.name}" tidak mencukupi (tersedia ${matchedPart.stock}, dibutuhkan ${need.qty}).`,
          `Insufficient stock for "${matchedPart.name}" (${matchedPart.stock} available, ${need.qty} required).`
        )
      );
      return;
    }
    setRepairBusy(true);
    try {
      await onCreateTransaction({
        date: today,
        type: 'pemakaian_part',
        description: `Perbaikan ${unit.name} · Pakai ${matchedPart.name} (${need.qty}x)`,
        category: matchedPart.category,
        nominal: need.qty * matchedPart.buyPrice,
        partId: matchedPart.id,
        partName: matchedPart.name,
        partCategory: matchedPart.category,
        qty: need.qty,
        unitPrice: matchedPart.buyPrice,
        usageContext: 'rekondisi',
        usedPcId: unit.id,
        needsItemId: need.id,
        isPaid: true,
      });
      setBanner(
        tx(
          `Komponen "${matchedPart.name}" (${need.qty}×) dari Kebutuhan Komponen dipasang pada "${unit.name}" dan dicatat ke HPP.`,
          `Part "${matchedPart.name}" (${need.qty}×) from Component Needs installed in "${unit.name}" and posted to COGS.`
        )
      );
      setRepairUnit(null);
      setSelectedNeedId('');
    } catch (err: any) {
      setRepairError(
        err?.message || tx('Gagal memasang komponen pengganti.', 'Failed to install replacement part.')
      );
    } finally {
      setRepairBusy(false);
    }
  };

  const openSellModal = (unit: UsedPcRecord) => {
    setSellingUnit(unit);
    setSaleDate(today);
    setSalePrice('');
    setSaleError(null);
  };

  const handleConfirmSell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellingUnit) return;
    setSaleError(null);

    const parsedSale = Math.round(Number(salePrice));
    if (!Number.isFinite(parsedSale) || parsedSale <= 0) {
      setSaleError(
        tx('Masukkan harga jual manual yang valid (> 0).', 'Enter a valid selling price (> 0).')
      );
      return;
    }

    const linkedNeedsCount = getNeedsForUnit(sellingUnit).length;

    setSubmitting(true);
    try {
      await onCreateTransaction({
        date: saleDate,
        type: 'penjualan_pc_bekas',
        description: `Penjualan PC Rekondisi: ${sellingUnit.name}`,
        category: 'PC Bekas Rekondisi',
        nominal: parsedSale,
        qty: 1,
        unitPrice: sellingUnit.purchasePrice,
        usedPcId: sellingUnit.id,
        isPaid: true,
        paidDate: saleDate,
      });
      setBanner(
        tx(
          `PC "${sellingUnit.name}" terjual tunai seharga ${formatMoney(parsedSale, sym)} (Kas & Pendapatan Dagang) · HPP ${formatMoney(sellingUnit.purchasePrice, sym)}${linkedNeedsCount > 0 ? ` · ${linkedNeedsCount} kebutuhan komponen dihapus otomatis.` : '.'}`,
          `Unit "${sellingUnit.name}" sold for ${formatMoney(parsedSale, sym)} cash (Cash & Merchandise Revenue) · COGS ${formatMoney(sellingUnit.purchasePrice, sym)}${linkedNeedsCount > 0 ? ` · ${linkedNeedsCount} linked part requirement(s) cleared.` : '.'}`
        )
      );
      setSellingUnit(null);
    } catch (err: any) {
      setSaleError(
        err?.message || tx('Gagal mencatat penjualan PC bekas.', 'Failed to record used PC sale.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openListModal = (unit: UsedPcRecord) => {
    const totalModal = unit.purchasePrice + unit.repairPartsCost;
    setListingUnit(unit);
    setListingDate(today);
    setListingPrice(totalModal > 0 ? String(Math.round(totalModal * 1.2)) : '');
    setListingError(null);
  };

  const handleConfirmListOnShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listingUnit) return;
    setListingError(null);
    const parsedPrice = Math.round(Number(listingPrice) || 0);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setListingError(
        tx('Masukkan harga jual pajangan yang valid (> 0).', 'Enter a valid listing price (> 0).')
      );
      return;
    }
    setListingBusy(true);
    try {
      await onListUsedPcOnShop({
        usedPcId: listingUnit.id,
        listingPrice: parsedPrice,
        listedDate: listingDate || today,
      });
      setBanner(
        tx(
          `"${listingUnit.name}" dipajang di Etalase Toko seharga ${formatMoney(parsedPrice, sym)}. Pendapatan baru dicatat saat terjual & cash diterima (mulai ${formatDate(getEarliestShopSaleDate(listingDate || today))}).`,
          `"${listingUnit.name}" listed on Shop Display at ${formatMoney(parsedPrice, sym)}. Cash revenue posts when sold (eligible from ${formatDate(getEarliestShopSaleDate(listingDate || today))}).`
        )
      );
      setListingUnit(null);
    } catch (err: any) {
      setListingError(
        err?.message || tx('Gagal memajang unit ke toko.', 'Failed to list used PC on shop display.')
      );
    } finally {
      setListingBusy(false);
    }
  };

  const sellingUnitNeeds = sellingUnit ? getNeedsForUnit(sellingUnit) : [];
  const parsedSellPrice = Math.max(0, Math.round(Number(salePrice) || 0));
  const sellingTotalCost = sellingUnit
    ? sellingUnit.purchasePrice + sellingUnit.repairPartsCost
    : 0;

  const repairSelectableNeeds = repairUnit ? getSelectableNeedsForUnit(repairUnit) : [];
  const activeNeed = repairSelectableNeeds.find((n) => String(n.id) === selectedNeedId);
  const activeNeedPart = activeNeed ? findMatchedPart(activeNeed.partName) : undefined;
  const canInstallNeed = Boolean(
    activeNeed && activeNeedPart && activeNeedPart.stock >= activeNeed.qty
  );

  const inputClass =
    'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500';

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('PC Bekas & Rekondisi', 'Used & Refurbished PCs')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Beli unit rusak, perbaiki dengan komponen dari Kebutuhan Komponen, lalu pajang di Etalase Toko atau jual tunai.',
              'Acquire faulty units, refurbish with parts from Component Needs, then list on Shop Display or record a cash sale.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setPurchaseDate(today);
            setBuyModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/25 transition-all active:scale-95"
        >
          <Plus className="h-4 w-4" />
          <span>{tx('Beli PC Bekas Rusak', 'Buy Faulty Used PC')}</span>
        </button>
      </div>

      {/* Summary KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StaggerCard
          index={0}
          className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400">
              {tx('Unit Aktif (Rekondisi & Siap Jual)', 'Active Units (Repair & Ready)')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <AnimatedNumber value={activeUnits.length} formatter={(v) => `${v} ${tx('unit', 'units')}`} />
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {pendingCount} {tx('menunggu', 'pending')} · {inRepairCount} {tx('perbaikan', 'in repair')} · {readyCount} {tx('siap', 'ready')} · {listedCount} {tx('dipajang', 'listed')}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 flex items-center justify-center shrink-0">
            <MonitorCog className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard
          index={1}
          className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400">
              {tx('Nilai Persediaan PC Bekas', 'Used PC Inventory Value')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-sky-600 dark:text-sky-400">
              <AnimatedNumber value={totalInventoryValue} formatter={(v) => formatMoney(v, sym)} />
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {tx('Belum dicatat ke HPP hingga terjual', 'Deferred from COGS until sold')}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25 flex items-center justify-center shrink-0">
            <Coins className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard
          index={2}
          className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400">
              {tx('PC Rekondisi Terjual', 'Refurbished PCs Sold')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber value={totalSoldRevenue} formatter={(v) => formatMoney(v, sym)} />
            </p>
            <p className="mt-1 text-xs font-num text-slate-500 dark:text-slate-400">
              {soldUnits.length} {tx('unit', 'units')} · {tx('Laba Kotor', 'Gross Profit')}{' '}
              {formatMoney(totalSoldRevenue - totalSoldHpp, sym)}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 flex items-center justify-center shrink-0">
            <TrendingUp className="h-6 w-6" />
          </span>
        </StaggerCard>
      </div>

      {banner && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400">
          {banner}
        </div>
      )}

      {/* Active Used PCs List */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {tx('Unit PC Bekas Aktif', 'Active Used PC Units')} ({activeUnits.length})
          </h3>
          <SegmentedTabs
            layoutId="used-pc-status-tabs"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { id: 'all', label: tx('Semua', 'All'), count: activeUnits.length },
              { id: 'pending', label: tx('Menunggu', 'Pending'), count: pendingCount },
              { id: 'in_repair', label: tx('Dalam Perbaikan', 'In Repair'), count: inRepairCount },
              { id: 'ready', label: tx('Siap Jual', 'Ready'), count: readyCount },
              { id: 'listed', label: tx('Dipajang', 'Listed'), count: listedCount },
            ]}
          />
        </div>

        {filteredActiveUnits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {activeUnits.length === 0
                ? tx('Belum ada unit PC bekas aktif.', 'No active used PC units yet.')
                : tx(
                    'Tidak ada unit PC bekas yang sesuai dengan filter status ini.',
                    'No used PC units match this status filter.'
                  )}
            </p>
            {activeUnits.length === 0 ? (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setPurchaseDate(today);
                  setBuyModalOpen(true);
                }}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{tx('Beli PC Bekas Rusak', 'Buy Faulty Used PC')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span>{tx('Tampilkan Semua', 'Show All')} ({activeUnits.length})</span>
              </button>
            )}
          </div>
        ) : (
          <motion.div layout className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <AnimatePresence mode="popLayout" initial={false}>
              {filteredActiveUnits.map((unit, idx) => {
                const totalModal = unit.purchasePrice + unit.repairPartsCost;
                const isReady = unit.status === 'ready';
                const isListed = unit.status === 'listed';
                const isInRepair = unit.status === 'in_repair';
                const unitListing = isListed
                  ? (state.shopListings || []).find(
                      (l) => l.usedPcId === unit.id && l.status === 'listed'
                    )
                  : undefined;
                const unitNeeds = getNeedsForUnit(unit);
                const installedCount = unitNeeds.filter((n) => n.status === 'completed').length;
                const progressPct =
                  isReady || isListed
                    ? 100
                    : isInRepair
                      ? unitNeeds.length > 0
                        ? Math.max(25, Math.round(25 + (installedCount / unitNeeds.length) * 65))
                        : 40
                      : unitNeeds.length > 0 && installedCount > 0
                        ? Math.max(10, Math.round((installedCount / unitNeeds.length) * 65))
                        : 0;

                const tintClass = isListed
                  ? 'surface-tint-violet'
                  : isReady
                    ? 'surface-tint-emerald'
                    : isInRepair
                      ? 'surface-tint-sky'
                      : 'surface-tint-amber';

                return (
                  <StaggerCard
                    key={unit.id}
                    index={idx}
                    layout
                    className={`surface-card ${tintClass} surface-card-interactive rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4`}
                  >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-3">
                          <span
                            className={`h-10 w-10 rounded-xl bg-gradient-to-br text-white shadow-sm flex items-center justify-center shrink-0 ${
                              isListed
                                ? 'from-violet-500 to-purple-600 shadow-violet-500/20'
                                : isReady
                                  ? 'from-emerald-500 to-teal-600 shadow-emerald-500/20'
                                  : isInRepair
                                    ? 'from-sky-500 to-indigo-600 shadow-sky-500/20'
                                    : 'from-amber-500 to-orange-500 shadow-amber-500/20'
                            }`}
                          >
                            {isListed ? <Store className="h-5 w-5" /> : <MonitorCog className="h-5 w-5" />}
                          </span>
                          <MarqueeText as="h4" className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex-1">
                            {unit.name}
                          </MarqueeText>
                        </div>
                        <p className="mt-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                          {tx('Dibeli', 'Purchased')} {formatDate(unit.purchaseDate)}
                          {unit.damageNotes ? ` · ${tx('Kerusakan', 'Faults')}: ${unit.damageNotes}` : ''}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold shrink-0 whitespace-nowrap ${
                          isListed
                            ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                            : isReady
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : isInRepair
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {isListed ? (
                          <Store className="h-3.5 w-3.5" />
                        ) : isReady ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : isInRepair ? (
                          <Wrench className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        {isListed
                          ? tx('Dipajang di Toko', 'Listed on Shop')
                          : isReady
                            ? tx('Siap Jual', 'Ready to Sell')
                            : isInRepair
                              ? tx('Dalam Perbaikan', 'In Repair')
                              : tx('Menunggu Perbaikan', 'Pending Repair')}
                      </span>
                    </div>

                    {/* Visual Reconditioning Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span>{tx('Progres Rekondisi', 'Refurbishment Progress')}</span>
                        <span className="font-num font-bold text-slate-700 dark:text-slate-200">
                          {isListed
                            ? tx('100% · Dipajang di Toko', '100% · Listed on Shop')
                            : isReady
                              ? tx('100% · Siap Jual', '100% · Ready')
                              : isInRepair
                                ? `${progressPct}% · ${tx('Perbaikan', 'In Repair')}`
                                : `${progressPct}% · ${tx('Menunggu', 'Pending')}`}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800">
                        <AnimatedBar
                          percent={progressPct}
                          barClassName={
                            isListed
                              ? 'bg-gradient-to-r from-violet-500 to-purple-500'
                              : isReady
                                ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                                : isInRepair
                                  ? 'bg-gradient-to-r from-sky-500 to-indigo-500'
                                  : 'bg-gradient-to-r from-amber-500 to-orange-500'
                          }
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/85 dark:bg-[#0B111D]/90 p-3.5 text-xs sm:text-sm">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tx('Harga Beli (Calon HPP)', 'Purchase Cost (Deferred COGS)')}
                        </p>
                        <p className="font-num font-bold text-slate-900 dark:text-slate-100 mt-1">
                          {formatMoney(unit.purchasePrice, sym)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tx('Komponen Pengganti', 'Replacement Parts')}
                        </p>
                        <p className="font-num font-semibold text-slate-700 dark:text-slate-200 mt-1">
                          {formatMoney(unit.repairPartsCost, sym)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tx('Total Modal', 'Total Cost Basis')}
                        </p>
                        <p className="font-num font-bold text-sky-600 dark:text-sky-400 mt-1">
                          {formatMoney(totalModal, sym)}
                        </p>
                      </div>
                    </div>

                    {unitNeeds.length > 0 && (
                      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D]/80 px-3.5 py-3 space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <span className="inline-flex items-center gap-1.5">
                            <ClipboardList className="h-3.5 w-3.5 text-sky-500" />
                            {tx('Kebutuhan Komponen Unit Ini', 'Unit Component Needs')} ({unitNeeds.length})
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {installedCount} {tx('terpasang', 'installed')}
                          </span>
                        </div>
                        <ul className="space-y-1.5 text-xs sm:text-sm">
                          {unitNeeds.map((n) => {
                            const st = getNeedItemShortfallStatus(
                              n,
                              aggregateShortfalls,
                              state.parts
                            );
                            const catVis = getCategoryVisual(n.category);
                            return (
                              <li
                                key={n.id}
                                className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200"
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <span className={`h-2 w-2 rounded-full shrink-0 ${catVis.dotClass}`} />
                                  <MarqueeText className="flex-1 font-medium">
                                    {n.qty}× {n.partName}
                                  </MarqueeText>
                                  <span className={`hidden sm:inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${catVis.badgeClass}`}>
                                    {n.category}
                                  </span>
                                </div>
                                <span
                                  className={`font-num text-[11px] font-semibold shrink-0 ${
                                    n.status === 'completed' || st.isFullyCovered
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {n.status === 'completed'
                                    ? tx('Sudah Dipasang', 'Installed')
                                    : st.isFullyCovered
                                      ? tx(`Menunggu · Stok siap (${st.stock})`, `Pending · Stock ready (${st.stock})`)
                                      : tx(`Menunggu · Kurang ${st.shortfall} (stok ${st.stock})`, `Pending · Short ${st.shortfall} (stock ${st.stock})`)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                    {isListed && unitListing && (
                      <div className="rounded-xl border border-violet-500/30 bg-violet-500/8 px-3.5 py-3 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">
                              {tx('Harga Pajangan Toko:', 'Shop Display Price:')}{' '}
                            </span>
                            <strong className="font-num text-sm text-violet-700 dark:text-violet-300">
                              {formatMoney(unitListing.listingPrice, sym)}
                            </strong>
                          </div>
                          <span className="font-num text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            {canSellShopListingOnDate(unitListing, today)
                              ? tx('Siap terjual tunai', 'Ready for cash sale')
                              : tx(
                                  `Siap terjual mulai ${formatDate(getEarliestShopSaleDate(unitListing.listedDate))}`,
                                  `Eligible from ${formatDate(getEarliestShopSaleDate(unitListing.listedDate))}`
                                )}
                          </span>
                        </div>
                        {editingListingId === unitListing.id && (
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="1"
                              value={editingListingPrice}
                              onChange={(e) => setEditingListingPrice(e.target.value)}
                              aria-label={tx(`Edit harga pajangan ${unit.name}`, `Edit display price ${unit.name}`)}
                              className="font-num flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              disabled={shopActionBusyId === unitListing.id}
                              onClick={async () => {
                                const nextPrice = Math.round(Number(editingListingPrice) || 0);
                                if (nextPrice <= 0) return;
                                setShopActionBusyId(unitListing.id);
                                try {
                                  await onUpdateShopListingPrice(unitListing.id, nextPrice);
                                  setEditingListingId(null);
                                } finally {
                                  setShopActionBusyId(null);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold"
                            >
                              {tx('Simpan', 'Save')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingListingId(null)}
                              className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
                            >
                              {tx('Batal', 'Cancel')}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
                    {isListed && unitListing ? (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={shopActionBusyId === unitListing.id}
                            onClick={() => {
                              setEditingListingId(unitListing.id);
                              setEditingListingPrice(String(unitListing.listingPrice));
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>{tx('Edit Harga', 'Edit Price')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={shopActionBusyId === unitListing.id}
                            onClick={async () => {
                              setShopActionBusyId(unitListing.id);
                              try {
                                await onDeleteShopListing(unitListing.id);
                              } finally {
                                setShopActionBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{tx('Tarik dari Pajangan', 'Withdraw')}</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={!canSellShopListingOnDate(unitListing, today) || shopActionBusyId === unitListing.id}
                          title={
                            canSellShopListingOnDate(unitListing, today)
                              ? tx('Catat terjual tunai & terima kas sekarang', 'Record cash sale now')
                              : tx(
                                  `Baru dapat terjual paling cepat ${formatDate(getEarliestShopSaleDate(unitListing.listedDate), true)}`,
                                  `Eligible for sale starting ${formatDate(getEarliestShopSaleDate(unitListing.listedDate), true)}`
                                )
                          }
                          onClick={async () => {
                            if (!canSellShopListingOnDate(unitListing, today)) return;
                            setShopActionBusyId(unitListing.id);
                            try {
                              await onSellShopListing(unitListing.id, today);
                            } finally {
                              setShopActionBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-sm shadow-emerald-500/20 transition-all whitespace-nowrap"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          <span>{tx('Catat Terjual Tunai', 'Record Cash Sale')}</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          {unit.status === 'pending' ? (
                            <button
                              type="button"
                              onClick={() => onUpdateUsedPc(unit.id, { status: 'in_repair' })}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all active:scale-95 whitespace-nowrap"
                            >
                              <Play className="h-3.5 w-3.5 text-sky-500" />
                              <span>{tx('Mulai Perbaikan', 'Start Repair')}</span>
                            </button>
                          ) : isInRepair ? (
                            <button
                              type="button"
                              onClick={() => onUpdateUsedPc(unit.id, { status: 'pending' })}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                              <span>{tx('Tandai Menunggu', 'Mark Pending')}</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateUsedPc(unit.id, {
                                status: isReady ? 'in_repair' : 'ready',
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            {isReady ? (
                              <RotateCcw className="h-3.5 w-3.5 text-sky-500" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            )}
                            <span>
                              {isReady
                                ? tx('Kembalikan ke Perbaikan', 'Return to Repair')
                                : tx('Tandai Siap Jual', 'Mark Ready')}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={!isInRepair}
                            title={
                              !isInRepair
                                ? tx('Aktif saat unit berstatus Dalam Perbaikan', 'Available when status is In Repair')
                                : undefined
                            }
                            onClick={() => openRepairModal(unit)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors whitespace-nowrap"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            <span>{tx('Pasang Komponen', 'Install Part')}</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {isReady && (
                            <button
                              type="button"
                              onClick={() => openListModal(unit)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white text-xs font-semibold shadow-sm shadow-amber-500/20 transition-all active:scale-95 whitespace-nowrap"
                            >
                              <Store className="h-3.5 w-3.5" />
                              <span>{tx('Pajang di Toko', 'List on Shop')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openSellModal(unit)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold shadow-sm shadow-emerald-500/20 transition-all active:scale-95 whitespace-nowrap"
                          >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            <span>{tx('Jual Tunai', 'Cash Sale')}</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </StaggerCard>
              );
            })}
            </AnimatePresence>
          </motion.div>
        )}
      </section>

      {/* Sold Used PCs History */}
      {soldUnits.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            {tx('Riwayat PC Rekondisi Terjual', 'Sold Refurbished PC History')} ({soldUnits.length})
          </h3>
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/90 dark:bg-[#0B111D]">
                    <th className="py-3 px-4">{tx('Unit PC', 'PC Unit')}</th>
                    <th className="py-3 px-4">{tx('Tanggal Beli', 'Purchase Date')}</th>
                    <th className="py-3 px-4">{tx('Tanggal Jual', 'Sale Date')}</th>
                    <th className="py-3 px-4 text-right">{tx('Harga Beli (HPP)', 'Acquisition Cost')}</th>
                    <th className="py-3 px-4 text-right">{tx('Komponen Perbaikan', 'Repair Parts')}</th>
                    <th className="py-3 px-4 text-right">{tx('Harga Jual (Dagang)', 'Selling Price')}</th>
                    <th className="py-3 px-4 text-right">{tx('Laba Kotor', 'Gross Profit')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
                  {soldUnits.map((unit) => {
                    const grossProfit =
                      (unit.salePrice ?? 0) - unit.purchasePrice - unit.repairPartsCost;
                    return (
                      <tr
                        key={unit.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                          {unit.name}
                        </td>
                        <td className="py-3 px-4 font-num text-xs text-slate-500 dark:text-slate-400">
                          {formatDate(unit.purchaseDate)}
                        </td>
                        <td className="py-3 px-4 font-num text-xs text-slate-500 dark:text-slate-400">
                          {unit.saleDate ? formatDate(unit.saleDate) : '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-num text-rose-500">
                          {formatMoney(unit.purchasePrice, sym)}
                        </td>
                        <td className="py-3 px-4 text-right font-num text-slate-600 dark:text-slate-300">
                          {formatMoney(unit.repairPartsCost, sym)}
                        </td>
                        <td className="py-3 px-4 text-right font-num font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney(unit.salePrice ?? 0, sym)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-num font-bold ${
                            grossProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {formatMoney(grossProfit, sym)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Buy Broken Used PC Pop-Up Window */}
      <Modal
        open={buyModalOpen}
        onClose={() => setBuyModalOpen(false)}
        title={tx('Catat Pembelian PC Bekas Rusak', 'Record Faulty Used PC Purchase')}
        subtitle={tx(
          'Kas (-), Persediaan PC Bekas (+). Komponen rusak otomatis masuk ke Daftar Kebutuhan Komponen.',
          'Cash (-), Used PC Inventory (+). Faulty components automatically queue into Component Needs.'
        )}
        icon={<MonitorCog className="h-4 w-4" />}
        tone="sky"
        size="2xl"
        titleId="buy-usedpc-modal-title"
        closeAriaLabel={tx('Tutup formulir pembelian PC bekas', 'Close used PC purchase dialog')}
        disableBackdropClose={submitting}
      >
        <form onSubmit={handleBuySubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-4">
              <label
                htmlFor="usedpc-date"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Tanggal Beli', 'Purchase Date')}
              </label>
              <input
                id="usedpc-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
                className={inputClass}
              />
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="usedpc-name"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Nama / Spesifikasi Unit PC Bekas', 'Used PC Name / Specs')}
              </label>
              <input
                id="usedpc-name"
                type="text"
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                required
                placeholder={tx(
                  'Contoh: PC Gaming Bekas GTX 1660 (Mati Total)',
                  'e.g., Used Gaming Rig GTX 1660 (No POST)'
                )}
                className={inputClass}
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="usedpc-price"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx(`Harga Beli (${sym})`, `Purchase Price (${sym})`)}
              </label>
              <input
                id="usedpc-price"
                type="number"
                min="1"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                required
                placeholder="350"
                className={`font-num ${inputClass}`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="usedpc-damage"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Catatan Kerusakan', 'Diagnostic / Fault Notes')}
            </label>
            <input
              id="usedpc-damage"
              type="text"
              value={damageNotes}
              onChange={(e) => setDamageNotes(e.target.value)}
              placeholder={tx('Contoh: PSU rusak, RAM bermasalah', 'e.g., Dead PSU, faulty RAM')}
              className={inputClass}
            />
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111D] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {tx(
                  'Komponen yang Rusak (Otomatis masuk ke Kebutuhan Komponen)',
                  'Faulty Components (Auto-added to Component Needs)'
                )}
              </span>
              <button
                type="button"
                onClick={() =>
                  setBrokenParts((prev) => [
                    ...prev,
                    {
                      rowId: (prev[prev.length - 1]?.rowId ?? 0) + 1,
                      category: PART_CATEGORIES[0],
                      partName: '',
                      qty: '1',
                    },
                  ])
                }
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                {tx('+ Tambah Komponen Rusak', '+ Add Faulty Part')}
              </button>
            </div>

            <div className="space-y-2">
              {brokenParts.map((bp, idx) => (
                <div key={bp.rowId} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-4 sm:col-span-3">
                    <select
                      value={bp.category}
                      onChange={(e) =>
                        setBrokenParts((prev) =>
                          prev.map((r) =>
                            r.rowId === bp.rowId ? { ...r, category: e.target.value } : r
                          )
                        )
                      }
                      aria-label={tx(`Kategori komponen rusak baris ${idx + 1}`, `Faulty part category row ${idx + 1}`)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {PART_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-5 sm:col-span-6">
                    <SearchablePartNameSelect
                      id={idx === 0 ? 'usedpc-broken-part-0' : undefined}
                      parts={state.parts}
                      value={bp.partName}
                      preferredCategory={bp.category}
                      allowClear
                      compact
                      onChange={(val, m) => {
                        const matched = m || findMatchedPart(val);
                        setBrokenParts((prev) =>
                          prev.map((r) =>
                            r.rowId === bp.rowId
                              ? {
                                  ...r,
                                  partName: val,
                                  category: matched?.category || r.category,
                                }
                              : r
                          )
                        );
                      }}
                      currencySymbol={sym}
                      placeholder={tx(
                        'Pilih / cari komponen rusak (opsional)...',
                        'Select / search faulty part (optional)...'
                      )}
                      ariaLabel={tx(`Nama komponen rusak baris ${idx + 1}`, `Faulty part name row ${idx + 1}`)}
                    />
                  </div>
                  <div className="col-span-2">
                    <input
                      id={idx === 0 ? 'usedpc-broken-qty-0' : undefined}
                      type="number"
                      min="1"
                      value={bp.qty}
                      onChange={(e) =>
                        setBrokenParts((prev) =>
                          prev.map((r) => (r.rowId === bp.rowId ? { ...r, qty: e.target.value } : r))
                        )
                      }
                      aria-label={tx(`Jumlah komponen rusak baris ${idx + 1}`, `Faulty part qty row ${idx + 1}`)}
                      className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setBrokenParts((prev) =>
                          prev.length > 1
                            ? prev.filter((r) => r.rowId !== bp.rowId)
                            : [{ rowId: bp.rowId, category: PART_CATEGORIES[0], partName: '', qty: '1' }]
                        )
                      }
                      aria-label={tx(`Hapus komponen rusak baris ${idx + 1}`, `Remove faulty part row ${idx + 1}`)}
                      className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-rose-500">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setBuyModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {tx('Batal', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{submitting ? tx('Menyimpan...', 'Saving...') : tx('Beli Unit', 'Purchase Unit')}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Install Repair Part Pop-Up Window */}
      <Modal
        open={Boolean(repairUnit)}
        onClose={() => setRepairUnit(null)}
        title={tx('Pasang Komponen Pengganti', 'Install Replacement Part')}
        subtitle={
          repairUnit
            ? tx(
                `${repairUnit.name} · Ambil dari Daftar Kebutuhan Komponen`,
                `${repairUnit.name} · Pull from Component Needs`
              )
            : undefined
        }
        icon={<Wrench className="h-4 w-4" />}
        tone="amber"
        size="md"
        titleId="repair-usedpc-modal-title"
        closeAriaLabel={tx('Tutup modal pasang komponen', 'Close install part dialog')}
        disableBackdropClose={repairBusy}
      >
        {repairUnit && (
          <div className="space-y-4">
            {repairSelectableNeeds.length === 0 ? (
              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
                <p>
                  {tx(
                    'Belum ada item menunggu di Daftar Kebutuhan Komponen. Tambahkan atau beli komponen yang dibutuhkan di menu Kebutuhan Komponen terlebih dahulu.',
                    'No pending items in Component Needs. Add or purchase required replacement parts there first.'
                  )}
                </p>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => setRepairUnit(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    {tx('Tutup', 'Close')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRepairUnit(null);
                      onGoToNeeds();
                    }}
                    className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                  >
                    {tx('Buka Kebutuhan Komponen', 'Open Component Needs')}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="modal-repair-need-select"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx('Pilih Item dari Kebutuhan Komponen', 'Select Item from Component Needs')}
                  </label>
                  <select
                    id="modal-repair-need-select"
                    value={selectedNeedId}
                    onChange={(e) => setSelectedNeedId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {repairSelectableNeeds.map((n) => {
                      const mp = findMatchedPart(n.partName);
                      const stockLabel = mp
                        ? `${tx('Stok', 'Stock')}: ${mp.stock}`
                        : tx('Belum di Master Komponen', 'Not in Master Parts');
                      const tag =
                        n.usedPcId === repairUnit.id
                          ? tx('[Unit Ini]', '[This Unit]')
                          : n.customerLabel
                            ? `[${n.customerLabel}]`
                            : '';
                      return (
                        <option key={n.id} value={n.id}>
                          {tag ? `${tag} ` : ''}
                          {n.partName} ({n.qty}× · {n.category}) — {stockLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {activeNeed && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3 text-xs font-num">
                    {activeNeedPart ? (
                      activeNeedPart.stock >= activeNeed.qty ? (
                        <p className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {tx(
                            `Stok tersedia: ${activeNeedPart.stock} unit · Tambah HPP: ${formatMoney(activeNeedPart.buyPrice * activeNeed.qty, sym)}`,
                            `In stock: ${activeNeedPart.stock} unit(s) · Adds to COGS: ${formatMoney(activeNeedPart.buyPrice * activeNeed.qty, sym)}`
                          )}
                        </p>
                      ) : (
                        <p className="text-amber-600 dark:text-amber-400 font-semibold">
                          {tx(
                            `Stok kurang (tersedia ${activeNeedPart.stock}, butuh ${activeNeed.qty}). Lakukan pembelian terlebih dahulu di menu Kebutuhan Komponen.`,
                            `Insufficient stock (${activeNeedPart.stock} on hand, ${activeNeed.qty} needed). Purchase via Component Needs first.`
                          )}
                        </p>
                      )
                    ) : (
                      <p className="text-amber-600 dark:text-amber-400 font-semibold">
                        {tx(
                          'Komponen belum tersedia di Persediaan. Lakukan pembelian terlebih dahulu di menu Kebutuhan Komponen.',
                          'Part not yet in Inventory. Purchase via Component Needs first.'
                        )}
                      </p>
                    )}
                  </div>
                )}

                {repairError && <p className="text-xs font-medium text-rose-500">{repairError}</p>}

                <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => setRepairUnit(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    {tx('Batal', 'Cancel')}
                  </button>
                  {!canInstallNeed && (
                    <button
                      type="button"
                      onClick={() => {
                        setRepairUnit(null);
                        onGoToNeeds();
                      }}
                      className="px-3.5 py-2 rounded-lg border border-sky-500/40 text-sky-600 dark:text-sky-400 text-xs font-semibold"
                    >
                      {tx('Buka Kebutuhan Komponen', 'Open Component Needs')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canInstallNeed || repairBusy}
                    onClick={() => handleInstallFromNeed(repairUnit)}
                    className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    {repairBusy
                      ? tx('Memasang...', 'Installing...')
                      : tx('Pasang Komponen', 'Install Part')}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Sell Used PC Pop-Up Window */}
      <Modal
        open={Boolean(sellingUnit)}
        onClose={() => setSellingUnit(null)}
        title={tx('Jual PC Rekondisi', 'Sell Refurbished PC')}
        subtitle={
          sellingUnit
            ? `${sellingUnit.name} · ${tx('Harga Beli', 'Acquisition')}: ${formatMoney(sellingUnit.purchasePrice, sym)}${
                sellingUnit.repairPartsCost > 0
                  ? ` · ${tx('Komponen', 'Parts')}: ${formatMoney(sellingUnit.repairPartsCost, sym)}`
                  : ''
              }`
            : undefined
        }
        icon={<ShoppingBag className="h-4 w-4" />}
        tone="emerald"
        size="md"
        titleId="sell-usedpc-title"
        closeAriaLabel={tx('Tutup modal penjualan PC bekas', 'Close used PC sale dialog')}
        disableBackdropClose={submitting}
      >
        {sellingUnit && (
          <form onSubmit={handleConfirmSell} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="sell-usedpc-date"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Penjualan', 'Sale Date')}
                </label>
                <input
                  id="sell-usedpc-date"
                  type="date"
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="sell-usedpc-price"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx(`Harga Jual Manual (${sym})`, `Selling Price (${sym})`)}
                </label>
                <input
                  id="sell-usedpc-price"
                  type="number"
                  min="1"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  required
                  placeholder={tx('Contoh: 750', 'e.g., 750')}
                  className={`font-num ${inputClass}`}
                />
              </div>
            </div>

            {/* Live Profit Preview */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-3 grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">
                  {tx('Total Modal Unit', 'Total Unit Cost Basis')}
                </p>
                <p className="font-num font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatMoney(sellingTotalCost, sym)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-slate-500 dark:text-slate-400">
                  {tx('Estimasi Laba Kotor', 'Estimated Gross Profit')}
                </p>
                <p
                  className={`font-num font-bold mt-0.5 ${
                    parsedSellPrice - sellingTotalCost >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(parsedSellPrice - sellingTotalCost, sym)}
                </p>
              </div>
            </div>

            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2 space-y-1">
              <p>
                <strong>{tx('Kas (+) & Pendapatan Dagang (+):', 'Cash (+) & Merchandise Revenue (+):')}</strong>{' '}
                {tx(
                  'Pendapatan dagang langsung dicatat ketika cash diterima pada tanggal penjualan ini.',
                  'Merchandise revenue is recognized immediately when cash is received on this sale date.'
                )}
              </p>
              <p>
                {tx(
                  `Harga beli ${formatMoney(sellingUnit.purchasePrice, sym)} dipindahkan dari Persediaan PC Bekas ke HPP.`,
                  `Unit cost ${formatMoney(sellingUnit.purchasePrice, sym)} transfers from Used PC Inventory to COGS.`
                )}
                {sellingUnitNeeds.length > 0 &&
                  tx(
                    ` ${sellingUnitNeeds.length} kebutuhan komponen unit ini akan dihapus secara otomatis.`,
                    ` ${sellingUnitNeeds.length} linked part requirement(s) will be cleared automatically.`
                  )}
              </p>
            </div>

            {saleError && <p className="text-xs text-rose-500">{saleError}</p>}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setSellingUnit(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-60"
              >
                {submitting
                  ? tx('Menyimpan...', 'Saving...')
                  : tx('Catat Penjualan Tunai', 'Record Cash Sale')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* List Ready Used PC on Shop Display Pop-Up */}
      <Modal
        open={Boolean(listingUnit)}
        onClose={() => setListingUnit(null)}
        title={tx('Pajang PC Rekondisi di Toko', 'List Refurbished PC on Shop Display')}
        subtitle={
          listingUnit
            ? `${listingUnit.name} · ${tx('Total Modal', 'Cost Basis')}: ${formatMoney(listingUnit.purchasePrice + listingUnit.repairPartsCost, sym)}`
            : undefined
        }
        icon={<Store className="h-4 w-4" />}
        tone="amber"
        size="md"
        titleId="list-usedpc-shop-title"
        closeAriaLabel={tx('Tutup modal pajang PC bekas', 'Close shop listing dialog')}
        disableBackdropClose={listingBusy}
      >
        {listingUnit && (
          <form onSubmit={handleConfirmListOnShop} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="list-usedpc-date"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Pajang', 'Listing Date')}
                </label>
                <input
                  id="list-usedpc-date"
                  type="date"
                  value={listingDate}
                  onChange={(e) => setListingDate(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="list-usedpc-price"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx(`Harga Jual Etalase (${sym})`, `Display Price (${sym})`)}
                </label>
                <input
                  id="list-usedpc-price"
                  type="number"
                  min="1"
                  value={listingPrice}
                  onChange={(e) => setListingPrice(e.target.value)}
                  required
                  placeholder={tx('Input harga jual...', 'Enter selling price...')}
                  className={`font-num ${inputClass}`}
                />
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3.5 py-3 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Proyeksi Laba Kotor', 'Projected Gross Profit')}
                </span>
                <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                  {formatMoney(
                    Math.max(0, Math.round(Number(listingPrice) || 0)) -
                      (listingUnit.purchasePrice + listingUnit.repairPartsCost),
                    sym
                  )}
                </span>
              </div>
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                {tx(
                  `Pendapatan dagang baru dicatat saat terjual & cash diterima — paling cepat mulai ${formatDate(getEarliestShopSaleDate(listingDate || today), true)}.`,
                  `Cash revenue only records when sold — earliest eligible date is ${formatDate(getEarliestShopSaleDate(listingDate || today), true)}.`
                )}
              </p>
            </div>

            {listingError && <p className="text-xs text-rose-500">{listingError}</p>}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setListingUnit(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={listingBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white text-xs font-semibold disabled:opacity-60"
              >
                <Store className="h-3.5 w-3.5" />
                <span>{listingBusy ? tx('Memajang...', 'Listing...') : tx('Pajang di Toko', 'List on Shop')}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
