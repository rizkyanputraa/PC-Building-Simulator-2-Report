import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Boxes,
  Cable,
  Coins,
  Cpu,
  HardDrive,
  PackageCheck,
  Plus,
  Search,
  Tag,
  TrendingDown,
  TrendingUp,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  buildEquipmentRegister,
  computeBalanceSheet,
  type EquipmentAssetRow,
  type EquipmentAssetSourceType,
} from '../../lib/accounting.ts';
import { DEFAULT_START_DATE_ISO } from '../../lib/constants.ts';
import type { WorkshopState } from '../../lib/seedData.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import type { CreateTransactionInput } from '../CreateTransactionModal.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedNumber,
  MarqueeText,
  SegmentedTabs,
  StaggerCard,
  SurfaceCard,
  ValidationErrorBanner,
} from '../MotionPrimitives.tsx';

interface EquipmentViewProps {
  state: WorkshopState;
  onCreateTransaction: (input: CreateTransactionInput) => Promise<void>;
  onOpenBuyEquipment: () => void;
}

type EquipmentSubTab = 'active' | 'disposals';
type EquipmentSourceFilter = 'ALL' | EquipmentAssetSourceType;

export function EquipmentView({
  state,
  onCreateTransaction,
  onOpenBuyEquipment,
}: EquipmentViewProps) {
  const { tx, formatDate, formatMoney } = useLanguage();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;

  const register = useMemo(
    () =>
      buildEquipmentRegister({
        transactions: state.transactions,
        pendingDeliveries: state.pendingDeliveries,
      }),
    [state.transactions, state.pendingDeliveries]
  );

  const balanceSheet = useMemo(
    () => computeBalanceSheet(state.transactions),
    [state.transactions]
  );

  const [subTab, setSubTab] = useState<EquipmentSubTab>('active');
  const [sourceFilter, setSourceFilter] = useState<EquipmentSourceFilter>('ALL');
  const [search, setSearch] = useState('');

  // Sell / Dispose modal state
  const [disposingAsset, setDisposingAsset] = useState<EquipmentAssetRow | null>(null);
  const [saleDate, setSaleDate] = useState(today);
  const [saleQty, setSaleQty] = useState('1');
  const [salePrice, setSalePrice] = useState('');
  const [saleNotes, setSaleNotes] = useState('');
  const [saleError, setSaleError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredActiveAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return register.activeAssets.filter((row) => {
      if (sourceFilter !== 'ALL' && row.sourceType !== sourceFilter) return false;
      if (!q) return true;
      return (
        row.itemName.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.category.toLowerCase().includes(q) ||
        (row.notes || '').toLowerCase().includes(q)
      );
    });
  }, [register.activeAssets, sourceFilter, search]);

  const filteredDisposals = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return register.disposals;
    return register.disposals.filter(
      (d) =>
        d.itemName.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.notes || '').toLowerCase().includes(q)
    );
  }, [register.disposals, search]);

  const getSourceBadge = (sourceType: EquipmentAssetSourceType) => {
    if (sourceType === 'custom_cables') {
      return {
        label: tx('Kabel Kustom', 'Custom Cables'),
        className:
          'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25',
        Icon: Cable,
      };
    }
    if (sourceType === 'equipment_part') {
      return {
        label: tx('Part PC Sendiri', 'Own-PC Part'),
        className:
          'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25',
        Icon: Cpu,
      };
    }
    return {
      label: tx('Peralatan Umum', 'General Equipment'),
      className:
        'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25',
      Icon: Wrench,
    };
  };

  const openDisposeModal = (asset: EquipmentAssetRow) => {
    setDisposingAsset(asset);
    setSaleDate(today);
    setSaleQty(String(asset.remainingQty));
    setSalePrice(String(asset.remainingBookValue));
    setSaleNotes('');
    setSaleError(null);
  };

  const parsedDisposeQty = disposingAsset
    ? Math.max(0, Math.floor(Number(saleQty) || 0))
    : 0;
  const parsedDisposeProceeds =
    salePrice.trim() === '' ? NaN : Math.round(Number(salePrice));
  const previewBookValueRemoved = disposingAsset
    ? Math.min(disposingAsset.remainingBookValue, parsedDisposeQty * disposingAsset.unitCost)
    : 0;
  const previewGainLoss = Number.isFinite(parsedDisposeProceeds)
    ? parsedDisposeProceeds - previewBookValueRemoved
    : 0;

  const handleConfirmDispose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposingAsset) return;
    setSaleError(null);

    if (!saleDate) {
      setSaleError(tx('Tanggal transaksi wajib diisi.', 'Transaction date is required.'));
      return;
    }
    if (!Number.isInteger(parsedDisposeQty) || parsedDisposeQty <= 0) {
      setSaleError(tx('Jumlah unit harus minimal 1.', 'Quantity must be at least 1.'));
      return;
    }
    if (parsedDisposeQty > disposingAsset.remainingQty) {
      setSaleError(
        tx(
          `Jumlah melebihi sisa unit aktif (${disposingAsset.remainingQty}).`,
          `Quantity exceeds remaining active units (${disposingAsset.remainingQty}).`
        )
      );
      return;
    }
    if (!Number.isFinite(parsedDisposeProceeds) || parsedDisposeProceeds < 0) {
      setSaleError(
        tx(
          'Harga jual / nilai kas diterima tidak boleh negatif (isi 0 jika afkir/penghapusan).',
          'Cash proceeds cannot be negative (enter 0 for write-off / disposal).'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      await onCreateTransaction({
        date: saleDate,
        type: 'penjualan_peralatan',
        description:
          parsedDisposeProceeds > 0
            ? `Jual Peralatan (${parsedDisposeQty}×): ${disposingAsset.itemName}`
            : `Pelepasan / Afkir Peralatan (${parsedDisposeQty}×): ${disposingAsset.itemName}`,
        category: disposingAsset.category,
        nominal: parsedDisposeProceeds,
        partName: disposingAsset.itemName,
        partCategory: disposingAsset.category,
        qty: parsedDisposeQty,
        unitPrice: disposingAsset.unitCost,
        usageContext: `equipment_tx:${disposingAsset.txId}`,
        isPaid: true,
        paidDate: saleDate,
        notes: saleNotes.trim() || null,
      });
      setDisposingAsset(null);
    } catch (err) {
      setSaleError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm shadow-indigo-500/25">
              <HardDrive className="h-5 w-5" />
            </span>
            <span>{tx('Daftar Aset Peralatan', 'Workshop Equipment Register')}</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tx(
              'Pantau aset peralatan bengkel, komponen PC rakitan sendiri, kabel kustom, serta catat penjualan atau pelepasan aset secara tunai.',
              'Track workshop tools, non-stock own-PC components, custom cables, and record cash asset sales or disposals.'
            )}
          </p>
        </div>

        <button
          type="button"
          data-testid="equipment-buy-btn"
          onClick={onOpenBuyEquipment}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition-all active:scale-95 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>{tx('Beli Peralatan', 'Buy Equipment')}</span>
        </button>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StaggerCard
          index={0}
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#111827]/95 p-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tx('Nilai Buku Peralatan Aktif', 'Active Equipment Book Value')}
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/12 text-indigo-600 dark:text-indigo-400">
              <HardDrive className="h-4 w-4" />
            </span>
          </div>
          <p
            data-testid="equipment-total-book-value"
            className="mt-2 font-num text-2xl font-bold text-slate-900 dark:text-slate-100"
          >
            <AnimatedNumber
              value={register.totalActiveBookValue}
              formatter={(v) => formatMoney(v, sym)}
            />
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tx('Neraca akun Peralatan:', 'Balance Sheet Equipment:')}{' '}
            <span className="font-num font-semibold text-indigo-600 dark:text-indigo-400">
              {formatMoney(balanceSheet.peralatan, sym)}
            </span>
          </p>
        </StaggerCard>

        <StaggerCard
          index={1}
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#111827]/95 p-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tx('Total Unit Aset Aktif', 'Total Active Units')}
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/12 text-sky-600 dark:text-sky-400">
              <Boxes className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-num text-2xl font-bold text-slate-900 dark:text-slate-100">
            <AnimatedNumber value={register.totalActiveUnits} />
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tx(
              `Dalam ${register.activeAssets.length} catatan perolehan aktif`,
              `Across ${register.activeAssets.length} active asset lot(s)`
            )}
          </p>
        </StaggerCard>

        <StaggerCard
          index={2}
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#111827]/95 p-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tx('Dalam Pengiriman (Next Day)', 'In Transit (Next Day)')}
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Truck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-num text-2xl font-bold text-slate-900 dark:text-slate-100">
            <AnimatedNumber
              value={register.totalInTransitValue}
              formatter={(v) => formatMoney(v, sym)}
            />
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tx(
              `${register.inTransitAssets.length} item peralatan menunggu tiba`,
              `${register.inTransitAssets.length} equipment item(s) awaiting arrival`
            )}
          </p>
        </StaggerCard>

        <StaggerCard
          index={3}
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#111827]/95 p-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {tx('Total Pelepasan / Penjualan', 'Total Sales / Disposals')}
            </span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Coins className="h-4 w-4" />
            </span>
          </div>
          <p
            data-testid="equipment-disposed-proceeds"
            className="mt-2 font-num text-2xl font-bold text-slate-900 dark:text-slate-100"
          >
            <AnimatedNumber
              value={register.totalDisposedProceeds}
              formatter={(v) => formatMoney(v, sym)}
            />
          </p>
          <p className="mt-1 text-xs flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">
              {tx('Laba/Rugi bersih:', 'Net gain/loss:')}
            </span>
            <span
              className={`font-num font-bold ${
                register.totalDisposedGainLoss > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : register.totalDisposedGainLoss < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {register.totalDisposedGainLoss >= 0 ? '+' : '-'}
              {formatMoney(Math.abs(register.totalDisposedGainLoss), sym)}
            </span>
          </p>
        </StaggerCard>
      </div>

      {/* In-Transit Next-Day Equipment Banner */}
      {register.inTransitAssets.length > 0 && (
        <SurfaceCard className="rounded-2xl border border-amber-500/30 bg-amber-500/8 dark:bg-amber-950/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300">
              <Truck className="h-4 w-4 shrink-0" />
              <span>
                {tx(
                  `Pengiriman Peralatan Next Day Dalam Perjalanan (${register.inTransitAssets.length} item)`,
                  `In-Transit Next-Day Equipment Deliveries (${register.inTransitAssets.length} items)`
                )}
              </span>
            </div>
            <span className="font-num text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300">
              {tx('Total:', 'Total:')} {formatMoney(register.totalInTransitValue, sym)}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {register.inTransitAssets.map((item, idx) => {
              const badge = getSourceBadge(item.sourceType);
              return (
                <div
                  key={`${item.deliveryId}-${idx}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-white/80 dark:bg-[#0D1422]/80 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.partName}
                      </span>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.className}`}>
                        <badge.Icon className="h-3 w-3" />
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {item.category} · {item.qty}× @ {formatMoney(item.unitPrice, sym)} ·{' '}
                      {tx('Tiba', 'ETA')}: <strong className="font-num">{formatDate(item.arrivalDate)}</strong>
                    </p>
                  </div>
                  <span className="font-num text-sm font-bold text-amber-700 dark:text-amber-300 shrink-0">
                    {formatMoney(item.totalCost, sym)}
                  </span>
                </div>
              );
            })}
          </div>
        </SurfaceCard>
      )}

      {/* Sub-tabs + Filter Toolbar */}
      <SurfaceCard className="rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#111827]/95 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <SegmentedTabs
            layoutId="equipment-view-subtab"
            value={subTab}
            onChange={setSubTab}
            options={[
              {
                id: 'active',
                label: tx('Aset Aktif', 'Active Assets'),
                count: register.activeAssets.length,
              },
              {
                id: 'disposals',
                label: tx('Riwayat Pelepasan', 'Disposal History'),
                count: register.disposals.length,
              },
            ]}
          />

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {subTab === 'active' && (
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1422] p-1">
                {(
                  [
                    { id: 'ALL', label: tx('Semua', 'All') },
                    { id: 'direct', label: tx('Umum', 'General') },
                    { id: 'equipment_part', label: tx('Part PC Sendiri', 'Own-PC Part') },
                    { id: 'custom_cables', label: tx('Kabel Kustom', 'Custom Cables') },
                  ] as const
                ).map((pill) => {
                  const active = sourceFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setSourceFilter(pill.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="relative min-w-[220px] sm:min-w-[270px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tx('Cari nama aset atau kategori...', 'Search asset name or category...')}
                aria-label={tx('Cari aset peralatan', 'Search equipment assets')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D] pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Active Assets Table / List */}
        {subTab === 'active' && (
          <div data-testid="equipment-active-list">
            {filteredActiveAssets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-6 py-10 text-center">
                <HardDrive className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {register.activeAssets.length === 0
                    ? tx('Belum ada aset peralatan aktif tercatat.', 'No active workshop equipment recorded yet.')
                    : tx('Tidak ada aset yang sesuai filter pencarian.', 'No equipment assets match your current filter.')}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {tx(
                    'Pembelian peralatan bengkel, komponen PC sendiri, maupun kabel kustom akan otomatis muncul di daftar ini.',
                    'Equipment purchases, own-PC parts, and custom cables will automatically appear here.'
                  )}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500 dark:text-slate-400">
                      <th className="py-3 pr-4">{tx('Nama Aset / Item', 'Asset / Item Name')}</th>
                      <th className="py-3 px-3">{tx('Kategori & Sumber', 'Category & Source')}</th>
                      <th className="py-3 px-3 whitespace-nowrap">{tx('Tgl Perolehan', 'Acquired')}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Unit Aktif', 'Units')}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Harga Satuan', 'Unit Cost')}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Nilai Buku', 'Book Value')}</th>
                      <th className="py-3 pl-3 text-right">{tx('Aksi', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-sm">
                    {filteredActiveAssets.map((asset) => {
                      const sourceBadge = getSourceBadge(asset.sourceType);
                      const catVisual = getCategoryVisual(asset.category);
                      return (
                        <tr
                          key={asset.txId}
                          data-testid={`equipment-asset-row-${asset.txId}`}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                        >
                          <td className="py-3.5 pr-4 max-w-[280px]">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              <MarqueeText>{asset.itemName}</MarqueeText>
                            </div>
                            {asset.description && asset.description !== asset.itemName && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {asset.description}
                              </p>
                            )}
                            {asset.notes && (
                              <p className="mt-0.5 text-xs italic text-slate-500 dark:text-slate-400 truncate">
                                {asset.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${catVisual.badgeClass}`}
                              >
                                <Tag className="h-3 w-3" />
                                {asset.category}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${sourceBadge.className}`}
                              >
                                <sourceBadge.Icon className="h-3 w-3" />
                                {sourceBadge.label}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 font-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatDate(asset.acquiredDate)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-num whitespace-nowrap">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {asset.remainingQty}
                            </span>
                            {asset.soldQty > 0 && (
                              <span className="text-xs text-slate-400">
                                {' '}/ {asset.totalQty}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-right font-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatMoney(asset.unitCost, sym)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-num font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                            {formatMoney(asset.remainingBookValue, sym)}
                          </td>
                          <td className="py-3.5 pl-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              data-testid={`sell-equipment-${asset.txId}`}
                              aria-label={`${tx('Jual / Lepas', 'Sell / Dispose')} ${asset.itemName}`}
                              onClick={() => openDisposeModal(asset)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/12 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 transition-colors active:scale-95"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                              <span>{tx('Jual / Lepas', 'Sell / Dispose')}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Disposal History Table / List */}
        {subTab === 'disposals' && (
          <div data-testid="equipment-disposals-list">
            {filteredDisposals.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-6 py-10 text-center">
                <PackageCheck className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {tx('Belum ada riwayat penjualan atau pelepasan peralatan.', 'No equipment sales or disposals recorded yet.')}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500 dark:text-slate-400">
                      <th className="py-3 pr-4 whitespace-nowrap">{tx('Tanggal', 'Date')}</th>
                      <th className="py-3 px-3">{tx('Nama Aset', 'Asset Name')}</th>
                      <th className="py-3 px-3">{tx('Kategori', 'Category')}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Qty', 'Qty')}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Nilai Buku Dilepas', 'Book Value')}</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">{tx('Kas Diterima', 'Proceeds')}</th>
                      <th className="py-3 pl-3 text-right whitespace-nowrap">{tx('Laba / Rugi', 'Gain / Loss')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-sm">
                    {filteredDisposals.map((d) => {
                      const catVisual = getCategoryVisual(d.category);
                      const isGain = d.gainLoss > 0;
                      const isLoss = d.gainLoss < 0;
                      return (
                        <tr
                          key={d.txId}
                          data-testid={`equipment-disposal-row-${d.txId}`}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                        >
                          <td className="py-3.5 pr-4 font-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatDate(d.saleDate)}
                          </td>
                          <td className="py-3.5 px-3 max-w-[260px]">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {d.itemName}
                            </p>
                            {d.notes && (
                              <p className="text-xs italic text-slate-500 dark:text-slate-400 truncate">
                                {d.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-3">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${catVisual.badgeClass}`}
                            >
                              {d.category}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-right font-num font-semibold text-slate-800 dark:text-slate-200">
                            {d.qty}
                          </td>
                          <td className="py-3.5 px-3 text-right font-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {formatMoney(d.bookValue, sym)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-num font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            +{formatMoney(d.proceeds, sym)}
                          </td>
                          <td className="py-3.5 pl-3 text-right whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-num text-xs font-bold ${
                                isGain
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : isLoss
                                    ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                                    : 'bg-slate-500/12 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {isGain && <TrendingUp className="h-3 w-3" />}
                              {isLoss && <TrendingDown className="h-3 w-3" />}
                              {isGain
                                ? `${tx('Laba', 'Gain')} +${formatMoney(d.gainLoss, sym)}`
                                : isLoss
                                  ? `${tx('Rugi', 'Loss')} -${formatMoney(Math.abs(d.gainLoss), sym)}`
                                  : tx('Impas', 'Break-even')}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </SurfaceCard>

      {/* Jual / Lepas Aset Modal */}
      <Modal
        open={Boolean(disposingAsset)}
        onClose={() => {
          if (!submitting) setDisposingAsset(null);
        }}
        title={tx('Jual / Lepas Aset Peralatan', 'Sell / Dispose Equipment Asset')}
        subtitle={
          disposingAsset
            ? `${disposingAsset.itemName} · ${tx('Tersedia', 'Available')}: ${disposingAsset.remainingQty} unit`
            : undefined
        }
        icon={<Coins className="h-5 w-5" />}
        tone="amber"
        size="md"
      >
        {disposingAsset && (
          <form onSubmit={handleConfirmDispose} className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D1422] p-3.5 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  {tx('Harga Perolehan / Unit', 'Acquisition Cost / Unit')}
                </span>
                <span className="font-num font-bold text-slate-900 dark:text-slate-100">
                  {formatMoney(disposingAsset.unitCost, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  {tx('Sisa Nilai Buku Aset', 'Remaining Book Value')}
                </span>
                <span className="font-num font-bold text-indigo-600 dark:text-indigo-400">
                  {formatMoney(disposingAsset.remainingBookValue, sym)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="equip-sale-date"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Penjualan / Pelepasan', 'Sale / Disposal Date')}
                </label>
                <input
                  id="equip-sale-date"
                  type="date"
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="equip-sale-qty"
                  className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Jumlah Unit Dilepas', 'Quantity to Dispose')}
                </label>
                <input
                  id="equip-sale-qty"
                  type="number"
                  min={1}
                  max={disposingAsset.remainingQty}
                  step={1}
                  value={saleQty}
                  onChange={(e) => {
                    const nextQtyStr = e.target.value;
                    setSaleQty(nextQtyStr);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm font-num text-slate-900 dark:text-slate-100"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="equip-sale-price"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx(
                  `Total Kas Diterima (${sym}) — isi 0 untuk penghapusan/afkir`,
                  `Total Cash Proceeds (${sym}) — enter 0 for write-off`
                )}
              </label>
              <input
                id="equip-sale-price"
                type="number"
                min={0}
                step={1}
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm font-num font-bold text-slate-900 dark:text-slate-100"
                required
              />
            </div>

            <div>
              <label
                htmlFor="equip-sale-notes"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Catatan (Opsional)', 'Notes (Optional)')}
              </label>
              <input
                id="equip-sale-notes"
                type="text"
                value={saleNotes}
                onChange={(e) => setSaleNotes(e.target.value)}
                placeholder={tx('Mis. Dijual ke teknisi partner / upgrade alat', 'e.g. Sold to local tech / tool upgrade')}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Double-Entry Accounting Preview */}
            <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/8 dark:bg-indigo-950/25 p-3.5 space-y-1.5 text-xs">
              <p className="font-bold text-indigo-700 dark:text-indigo-300">
                {tx('Pratinjau Dampak Akuntansi (Tunai)', 'Accounting Impact Preview (Cash Basis)')}
              </p>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Kas Masuk (+)', 'Cash Inflow (+)')}
                </span>
                <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatMoney(Number.isFinite(parsedDisposeProceeds) ? Math.max(0, parsedDisposeProceeds) : 0, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Nilai Buku Peralatan Dilepas (-)', 'Equipment Book Value Removed (-)')}
                </span>
                <span className="font-num font-bold text-slate-800 dark:text-slate-200">
                  -{formatMoney(previewBookValueRemoved, sym)}
                </span>
              </div>
              <div className="pt-1 border-t border-indigo-500/20 flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {tx('Selisih ke Pendapatan Lain-Lain', 'Gain / Loss to Other Income')}
                </span>
                <span
                  className={`font-num font-bold ${
                    previewGainLoss > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : previewGainLoss < 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {previewGainLoss >= 0 ? '+' : '-'}
                  {formatMoney(Math.abs(previewGainLoss), sym)}
                </span>
              </div>
            </div>

            <ValidationErrorBanner error={saleError} />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDisposingAsset(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                data-testid="confirm-equipment-dispose"
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-amber-500/25 disabled:opacity-60 transition-all"
              >
                <Coins className="h-4 w-4" />
                <span>
                  {submitting
                    ? tx('Menyimpan...', 'Saving...')
                    : tx('Catat Penjualan / Pelepasan', 'Record Sale / Disposal')}
                </span>
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
