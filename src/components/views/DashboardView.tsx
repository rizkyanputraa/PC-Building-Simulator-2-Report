import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Boxes,
  CalendarCheck2,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Gauge,
  Inbox,
  ListChecks,
  MonitorCog,
  Pencil,
  PinOff,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { ServiceOrderTask } from '../../db/schema.ts';
import {
  computeBalanceSheet,
  computeDashboardVisualMetrics,
  computeFinancialRatios,
  computeIncomeStatement,
  computeInventoryTotalsFromParts,
  computeLowStockRestockAlerts,
  computeOrderBudgetStatus,
  getOrderDeadlineStatus,
  getOrderWorkReadiness,
  sortOrdersByPriority,
  type LowStockRestockAlert,
} from '../../lib/accounting.ts';
import { buildChartSeries } from '../../lib/chartBuilder.ts';
import {
  DEFAULT_START_DATE_ISO,
  type TransactionType,
} from '../../lib/constants.ts';
import {
  getOverallHealthLabel,
  getTransactionTypeMetaLocalized,
  localizeFinancialRatiosAnalysis,
  localizeOrderDeadlineLabel,
} from '../../lib/i18n.ts';
import {
  canSellShopListingOnDate,
  computeShopDisplaySummary,
  getEarliestShopSaleDate,
} from '../../lib/shopDisplay.ts';
import {
  computeRatioGaugePercent,
  getCategoryVisual,
} from '../../lib/visualTheme.ts';
import { useLanguage } from '../LanguageContext.tsx';
import type { ServiceOrderRecord, WorkshopState } from '../../lib/seedData.ts';
import { motion } from 'motion/react';
import { CashFlowSchedulePanel } from '../CashFlowSchedulePanel.tsx';
import { ChartCanvas, exportChartCanvasPng } from '../ChartCanvas.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedBar,
  AnimatedNumber,
  CashDeltaBadge,
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  MarqueeText,
  ProgressRingSvg,
  QuickCartRestockButton,
  SparklineSvg,
  StaggerCard,
  SurfaceCard,
  UrgentPulseDot,
  ValueFlashHighlight,
} from '../MotionPrimitives.tsx';
import type { NavTab } from '../Sidebar.tsx';

interface DashboardViewProps {
  state: WorkshopState;
  isDark: boolean;
  onNavigate: (tab: NavTab) => void;
  onOpenFinancialRatios?: () => void;
  onOpenCashFlowSchedule?: () => void;
  onOpenInitialCapital: () => void;
  onOpenCreateOrder: () => void;
  onOpenCreateTransaction: () => void;
  onOpenDailyRecap?: () => void;
  onAddToCart: (item: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
  }) => Promise<void>;
  onOpenCart: () => void;
  onUpdateServiceOrder: (
    orderId: number,
    patch: {
      status?: 'pending' | 'in_progress';
      deadlineDate?: string | null;
      maxBudget?: number | null;
      target3dMark?: number | null;
      tasks?: ServiceOrderTask[];
    }
  ) => Promise<void>;
  onUpdateShopListingPrice: (listingId: number, price: number) => Promise<void>;
  onDeleteShopListing: (listingId: number) => Promise<void>;
  onSellShopListing: (listingId: number, saleDate: string) => Promise<void>;
  onSellMultipleShopListings?: (
    items: Array<{ listingId: number; listingPrice?: number }>,
    saleDate: string
  ) => Promise<void>;
  onUpdateChartOrderOrPin: (
    updates: Array<{ id: number; isPinned?: boolean; pinOrder?: number }>
  ) => Promise<void>;
}

export function DashboardView({
  state,
  isDark,
  onNavigate,
  onOpenFinancialRatios,
  onOpenCashFlowSchedule,
  onOpenInitialCapital,
  onOpenCreateOrder,
  onOpenCreateTransaction,
  onOpenDailyRecap,
  onAddToCart,
  onOpenCart,
  onUpdateServiceOrder,
  onUpdateShopListingPrice,
  onDeleteShopListing,
  onSellShopListing,
  onSellMultipleShopListings,
  onUpdateChartOrderOrPin,
}: DashboardViewProps) {
  const { lang, tx, formatDate, formatMoney, formatNum } = useLanguage();
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const monthStart = `${today.slice(0, 7)}-01`;

  const balanceSheet = computeBalanceSheet(state.transactions);
  const invTotals = computeInventoryTotalsFromParts(state.parts);
  const monthIncome = computeIncomeStatement(state.transactions, monthStart, today);
  const sym = state.settings.currencySymbol;

  const [detailOrder, setDetailOrder] = useState<ServiceOrderRecord | null>(null);
  const [updatingOrderBusy, setUpdatingOrderBusy] = useState(false);
  const [restockBusyId, setRestockBusyId] = useState<number | null>(null);
  const [batchRestockBusy, setBatchRestockBusy] = useState(false);
  const [editingListingId, setEditingListingId] = useState<number | null>(null);
  const [editingPriceInput, setEditingPriceInput] = useState('');
  const [shopBusyId, setShopBusyId] = useState<number | null>(null);
  const [selectedShopIds, setSelectedShopIds] = useState<number[]>([]);
  const [batchSellingShop, setBatchSellingShop] = useState(false);

  const shopSummary = useMemo(
    () => computeShopDisplaySummary(state.shopListings, today),
    [state.shopListings, today]
  );

  const activeOrders = useMemo(
    () => sortOrdersByPriority((state.serviceOrders || []).filter((o) => o.status !== 'completed')),
    [state.serviceOrders]
  );

  const pendingNeedsCount = state.needsItems.filter((n) => n.status !== 'completed').length;
  const activeUsedPcsCount = (state.usedPcs || []).filter((u) => u.status !== 'sold').length;

  const visualMetrics = useMemo(
    () => computeDashboardVisualMetrics(state, today),
    [state, today]
  );

  const monthRatios = useMemo(
    () =>
      localizeFinancialRatiosAnalysis(
        computeFinancialRatios({
          transactions: state.transactions,
          parts: state.parts,
          startDate: monthStart,
          endDate: today,
        }),
        lang
      ),
    [state.transactions, state.parts, monthStart, today, lang]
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

  const handleDashboardRestock = async (alert: LowStockRestockAlert) => {
    setRestockBusyId(alert.partId);
    try {
      await onAddToCart({
        partId: alert.partId,
        partName: alert.partName,
        category: alert.category,
        qty: alert.recommendedQty,
        unitPrice: Math.max(1, alert.buyPrice || 1),
      });
    } finally {
      setRestockBusyId(null);
    }
  };

  const handleBatchNextDayRestock = async () => {
    if (nextDayBatchAlerts.length === 0) return;
    setBatchRestockBusy(true);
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
    } finally {
      setBatchRestockBusy(false);
    }
  };

  // Asset composition proportions for visual asset health bar (strict cash basis)
  const assetComposition = useMemo(() => {
    const kas = Math.max(0, balanceSheet.kas);
    const partInv = Math.max(0, balanceSheet.persediaanTotal);
    const pcBekas = Math.max(0, balanceSheet.persediaanPcBekas);
    const total = kas + partInv + pcBekas;
    const pct = (val: number) => (total > 0 ? Math.round((val / total) * 100) : 0);
    return {
      total,
      segments: [
        {
          id: 'kas',
          label: tx('Saldo Kas', 'Cash Balance'),
          value: kas,
          percent: pct(kas),
          barClass: 'bg-sky-500',
          dotClass: 'bg-sky-500',
        },
        {
          id: 'part',
          label: tx('Persediaan Komponen', 'Part Inventory'),
          value: partInv,
          percent: pct(partInv),
          barClass: 'bg-indigo-500',
          dotClass: 'bg-indigo-500',
        },
        {
          id: 'pc_bekas',
          label: tx('PC Bekas', 'Used PCs'),
          value: pcBekas,
          percent: pct(pcBekas),
          barClass: 'bg-violet-500',
          dotClass: 'bg-violet-500',
        },
      ],
    };
  }, [balanceSheet, lang]);

  const pinnedCharts = [...state.savedCharts]
    .filter((c) => c.isPinned)
    .sort((a, b) => a.pinOrder - b.pinOrder || a.id - b.id);

  const canvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});

  const movePinnedChart = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= pinnedCharts.length) return;
    const reordered = [...pinnedCharts];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    await onUpdateChartOrderOrPin(
      reordered.map((c, i) => ({ id: c.id, pinOrder: i + 1 }))
    );
  };

  const activeDetailOrder = useMemo(
    () =>
      detailOrder
        ? (state.serviceOrders || []).find((o) => o.id === detailOrder.id) || detailOrder
        : null,
    [detailOrder, state.serviceOrders]
  );

  const detailOrderNeeds = useMemo(
    () => (activeDetailOrder ? state.needsItems.filter((n) => n.orderId === activeDetailOrder.id) : []),
    [activeDetailOrder, state.needsItems]
  );

  const detailOrderReadyCount = useMemo(
    () =>
      detailOrderNeeds.filter((n) => {
        if (n.status === 'completed') return true;
        const matched = state.parts.find(
          (p) => p.name.trim().toLowerCase() === n.partName.trim().toLowerCase()
        );
        return Boolean(matched && matched.stock >= n.qty);
      }).length,
    [detailOrderNeeds, state.parts]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Dasbor Bengkel', 'Workshop Dashboard')}
          </h2>
          <p className="mt-1 text-sm sm:text-[15px] text-slate-700 dark:text-slate-300">
            {tx('Posisi per ', 'As of ')}
            <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
              {formatDate(today, true)}
            </span>
            {tx(
              ' · Ringkasan keuangan, aset, pesanan servis, dan grafik.',
              ' · Summary of financials, assets, service orders, and charts.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenDailyRecap && (
            <button
              type="button"
              onClick={onOpenDailyRecap}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-500/35 bg-white/85 dark:bg-indigo-500/12 backdrop-blur-xs hover:bg-indigo-50 dark:hover:bg-indigo-500/20 text-xs sm:text-sm font-semibold text-indigo-700 dark:text-indigo-300 transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <CalendarCheck2 className="h-4 w-4 text-indigo-500" />
              <span>{tx('Rekap Hari Ini', "Today's Recap")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInitialCapital}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-[#111827]/90 backdrop-blur-xs text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Wallet className="h-4 w-4 text-emerald-500" />
            <span>{tx('Input Modal Awal', 'Opening Capital')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenCreateOrder}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-sky-500/40 bg-white/85 dark:bg-sky-500/12 backdrop-blur-xs hover:bg-sky-50 dark:hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Inbox className="h-4 w-4" />
            <span>{tx('Pesanan Servis Baru', 'New Service Order')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenCreateTransaction}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-sky-500/25 transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Catat Transaksi', 'Record Transaction')}</span>
          </button>
        </div>
      </div>

      {/* 4 Key KPI Cards with Animated Counters & 7-Day Sparklines */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StaggerCard
          index={0}
          interactiveSheen
          className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-3.5"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                {tx('Saldo Kas', 'Cash Balance')}
              </p>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-500/25">
                <Wallet className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="font-num text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                <ValueFlashHighlight value={balanceSheet.kas} resetKey={state.activeSlotId}>
                  <AnimatedNumber
                    value={balanceSheet.kas}
                    formatter={(v) => formatMoney(v, sym)}
                  />
                </ValueFlashHighlight>
              </p>
              <CashDeltaBadge
                value={balanceSheet.kas}
                resetKey={state.activeSlotId}
                formatter={(d) => formatMoney(d, sym)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2 pt-1 w-full">
            <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 font-num truncate">
              {tx('Modal ', 'Capital ')}
              {formatMoney(balanceSheet.modalAwal, sym)}
            </p>
            <SparklineSvg
              data={visualMetrics.cashTrend7d}
              strokeColor="#0ea5e9"
              height={28}
              width={210}
              className="w-full h-7"
              ariaLabel={tx('Tren Saldo Kas 7 hari', '7-day cash balance trend')}
            />
          </div>
        </StaggerCard>

        <StaggerCard
          index={1}
          interactiveSheen
          className="surface-card surface-tint-amber surface-card-interactive rounded-2xl overflow-hidden"
        >
          <button
            type="button"
            onClick={() => onNavigate('resep')}
            className="w-full h-full text-left rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2 w-full">
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                  {tx('Etalase Toko', 'Shop Display')}
                </p>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/25">
                  <Store className="h-5 w-5" />
                </div>
              </div>
              <p className="font-num mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-amber-600 dark:text-amber-400">
                <ValueFlashHighlight value={shopSummary.activeListingValue} resetKey={state.activeSlotId}>
                  <AnimatedNumber
                    value={shopSummary.activeListingValue}
                    formatter={(v) => formatMoney(v, sym)}
                  />
                </ValueFlashHighlight>
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1 w-full">
              <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 font-num truncate">
                {shopSummary.activeCount} {tx('unit dipajang', 'units listed')} ·{' '}
                {shopSummary.readyToSellCount} {tx('siap terjual', 'ready for sale')}
              </p>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-num text-slate-500 dark:text-slate-400">
                  <span>{tx('Est. Laba', 'Est. Profit')}</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(shopSummary.activeEstimatedProfit, sym)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                  <AnimatedBar
                    percent={
                      shopSummary.activeCount > 0
                        ? Math.round((shopSummary.readyToSellCount / shopSummary.activeCount) * 100)
                        : 0
                    }
                    barClassName="bg-gradient-to-r from-amber-500 to-orange-400"
                  />
                </div>
              </div>
            </div>
          </button>
        </StaggerCard>

        <StaggerCard
          index={2}
          interactiveSheen
          className="surface-card surface-tint-indigo surface-card-interactive rounded-2xl overflow-hidden"
        >
          <button
            type="button"
            onClick={() => onNavigate('persediaan')}
            className="w-full h-full text-left rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2 w-full">
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                  {tx('Nilai Persediaan', 'Inventory Value')}
                </p>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/25">
                  <Boxes className="h-5 w-5" />
                </div>
              </div>
              <p className="font-num mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-indigo-600 dark:text-indigo-400">
                <ValueFlashHighlight value={invTotals.totalValue} resetKey={state.activeSlotId}>
                  <AnimatedNumber
                    value={invTotals.totalValue}
                    formatter={(v) => formatMoney(v, sym)}
                  />
                </ValueFlashHighlight>
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1 w-full">
              <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 font-num truncate">
                {invTotals.totalUnits} {tx('unit', 'units')} · {invTotals.totalTypes}{' '}
                {tx('komponen', 'parts')}
              </p>
              <SparklineSvg
                data={visualMetrics.inventoryTrend7d}
                strokeColor="#6366f1"
                height={28}
                width={210}
                className="w-full h-7"
                ariaLabel={tx('Tren Nilai Persediaan 7 hari', '7-day inventory value trend')}
              />
            </div>
          </button>
        </StaggerCard>

        <StaggerCard
          index={3}
          interactiveSheen
          className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl overflow-hidden"
        >
          <button
            type="button"
            onClick={() => onNavigate('laporan')}
            className="w-full h-full text-left rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2 w-full">
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                  {tx('Laba Bersih Bulan Ini', 'Monthly Net Income')}
                </p>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-md shadow-emerald-500/25">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </div>
              <p
                className={`font-num mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight ${
                  monthIncome.labaBersih >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                <ValueFlashHighlight value={monthIncome.labaBersih} resetKey={state.activeSlotId}>
                  <AnimatedNumber
                    value={monthIncome.labaBersih}
                    formatter={(v) => formatMoney(v, sym)}
                  />
                </ValueFlashHighlight>
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1 w-full">
              <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 font-num truncate">
                {tx('Omzet ', 'Revenue ')}
                {formatMoney(monthIncome.totalPendapatan, sym)}
              </p>
              <SparklineSvg
                data={visualMetrics.netProfitTrend7d}
                strokeColor={monthIncome.labaBersih >= 0 ? '#10b981' : '#f43f5e'}
                height={28}
                width={210}
                className="w-full h-7"
                ariaLabel={tx('Tren Laba Bersih 7 hari', '7-day net income trend')}
              />
            </div>
          </button>
        </StaggerCard>
      </div>

      {/* Financial Ratios Health Strip */}
      <SurfaceCard
        role="region"
        ariaLabel={tx('Kesehatan Rasio Keuangan Bulan Ini', 'Monthly Financial Health Ratios')}
        className="surface-card surface-tint-sky rounded-2xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25 shrink-0">
              <Activity className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {tx('Rasio Kesehatan Keuangan Bulan Ini', 'Monthly Financial Health Ratios')}
                </h3>
                <span
                  className={`text-xs sm:text-sm font-bold ${
                    monthRatios.overallStatus === 'Sehat'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : monthRatios.overallStatus === 'Cukup Baik'
                        ? 'text-sky-600 dark:text-sky-400'
                        : monthRatios.overallStatus === 'Perlu Evaluasi'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  · {getOverallHealthLabel(monthRatios.overallStatus, lang)}
                </span>
              </div>
              <MarqueeText as="p" className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {monthRatios.summaryInsights[0]}
              </MarqueeText>
            </div>
          </div>
          <button
            type="button"
            onClick={() => (onOpenFinancialRatios ? onOpenFinancialRatios() : onNavigate('laporan'))}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-500/35 bg-sky-500/12 hover:bg-sky-500/18 text-sky-700 dark:text-sky-300 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <span>{tx('Analisis Rasio Lengkap', 'Full Ratio Analysis')}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {['gross_profit_margin', 'net_profit_margin', 'cash_liquidity_ratio', 'inventory_turnover'].map(
            (ratioId, idx) => {
              const r = monthRatios.ratios.find((item) => item.id === ratioId);
              if (!r) return null;
              const gaugePct = computeRatioGaugePercent(r.id, r.value);
              const statusColor =
                r.status === 'healthy'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : r.status === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : r.status === 'critical'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-sky-600 dark:text-sky-400';
              const barClass =
                r.status === 'healthy'
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                  : r.status === 'warning'
                    ? 'bg-gradient-to-r from-amber-500 to-orange-400'
                    : r.status === 'critical'
                      ? 'bg-gradient-to-r from-rose-500 to-pink-500'
                      : 'bg-gradient-to-r from-sky-500 to-indigo-500';
              const tileTint =
                r.status === 'healthy'
                  ? 'surface-tint-emerald'
                  : r.status === 'warning'
                    ? 'surface-tint-amber'
                    : r.status === 'critical'
                      ? 'surface-tint-rose'
                      : 'surface-tint-sky';
              return (
                <div
                  key={r.id}
                  className={`surface-card ${tileTint} rounded-xl p-4 space-y-2.5`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <MarqueeText className="text-xs font-bold text-slate-600 dark:text-slate-300 flex-1">
                      {r.shortName}
                    </MarqueeText>
                    <span className={`text-xs font-bold shrink-0 ${statusColor}`}>
                      {r.statusLabel}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-num text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                      {r.formattedValue}
                    </span>
                    <MarqueeText className="font-num text-xs text-slate-500 dark:text-slate-400 flex-1 text-right">
                      {r.benchmarkText}
                    </MarqueeText>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                    <AnimatedBar
                      percent={Math.max(4, gaugePct)}
                      barClassName={barClass}
                      delay={idx * 0.06}
                    />
                  </div>
                </div>
              );
            }
          )}
        </div>
      </SurfaceCard>

      {/* Visual Asset Composition & Operational Health Gauges */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <StaggerCard
          index={4}
          hoverLift={false}
          className="surface-card surface-tint-indigo lg:col-span-7 rounded-2xl p-6 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {tx('Komposisi Aset Lancar Bengkel', 'Current Asset Composition')}
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  {tx(
                    'Proporsi kas likuid dibandingkan stok komponen dan persediaan PC bekas.',
                    'Proportion of liquid cash relative to component inventory and used PC stock.'
                  )}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  {tx('Total Aset Lancar', 'Total Current Assets')}
                </span>
                <span className="font-num text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  <AnimatedNumber
                    value={assetComposition.total}
                    formatter={(v) => formatMoney(v, sym)}
                  />
                </span>
              </div>
            </div>

            <div className="h-4 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800 flex gap-1 p-0.5">
              {assetComposition.segments.map((seg, segIdx) =>
                seg.value > 0 && assetComposition.total > 0 ? (
                  <motion.div
                    key={seg.id}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.5, delay: segIdx * 0.06, ease: IOS_EASE }}
                    style={{
                      width: `${(seg.value / assetComposition.total) * 100}%`,
                      transformOrigin: 'left center',
                    }}
                    title={`${seg.label}: ${formatMoney(seg.value, sym)} (${seg.percent}%)`}
                    className={`${seg.barClass} h-full rounded-full`}
                  />
                ) : null
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-0.5">
              {assetComposition.segments.map((seg) => (
                <div
                  key={seg.id}
                  className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D]/70 px-3 py-2.5 flex items-center gap-2.5 min-w-0"
                >
                  <span className={`h-3 w-3 rounded-sm shrink-0 ${seg.dotClass}`} />
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-xs text-slate-500 dark:text-slate-400 truncate"
                      title={`${seg.label} (${seg.percent}%)`}
                    >
                      {seg.label} ({seg.percent}%)
                    </p>
                    <p className="font-num text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {formatMoney(seg.value, sym)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Operational Readiness Radial Rings */}
          <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/6 dark:bg-emerald-500/8 p-3 flex items-center gap-3.5 min-w-0">
              <ProgressRingSvg
                percent={visualMetrics.partCoveragePct}
                size={64}
                strokeWidth={6}
                strokeColor={visualMetrics.partCoveragePct >= 80 ? '#10b981' : '#f59e0b'}
              />
              <div className="min-w-0 flex-1">
                <p
                  className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 leading-snug"
                  title={tx('Kesiapan Komponen', 'Parts Readiness')}
                >
                  {tx('Kesiapan Komponen', 'Parts Readiness')}
                </p>
                <p className="text-xs font-num text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {visualMetrics.coveredNeedsCount}/{visualMetrics.totalPendingNeedsCount}{' '}
                  {tx('siap', 'ready')}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-sky-500/20 bg-sky-500/6 dark:bg-sky-500/8 p-3 flex items-center gap-3.5 min-w-0">
              <ProgressRingSvg
                percent={visualMetrics.orderReadinessPct}
                size={64}
                strokeWidth={6}
                strokeColor="#0ea5e9"
              />
              <div className="min-w-0 flex-1">
                <p
                  className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 leading-snug"
                  title={tx('Pesanan Siap Kerja', 'Orders Ready')}
                >
                  {tx('Pesanan Siap Kerja', 'Orders Ready')}
                </p>
                <p className="text-xs font-num text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {visualMetrics.readyOrdersCount}/{visualMetrics.totalActiveOrdersCount}{' '}
                  {tx('unit tiba', 'arrived')}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/6 dark:bg-indigo-500/8 p-3 flex items-center gap-3.5 min-w-0">
              <ProgressRingSvg
                percent={assetComposition.segments[0]?.percent ?? 0}
                size={64}
                strokeWidth={6}
                strokeColor="#6366f1"
              />
              <div className="min-w-0 flex-1">
                <p
                  className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 leading-snug"
                  title={tx('Rasio Kas Likuid', 'Liquid Cash Ratio')}
                >
                  {tx('Rasio Kas Likuid', 'Liquid Cash Ratio')}
                </p>
                <p className="text-xs font-num text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {tx('Dari aset lancar', 'Of current assets')}
                </p>
              </div>
            </div>
          </div>
        </StaggerCard>

        {/* Top Inventory Category Visual Distribution */}
        <StaggerCard
          index={5}
          hoverLift={false}
          className="surface-card surface-tint-violet lg:col-span-5 rounded-2xl p-6 flex flex-col justify-between gap-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Nilai Stok per Kategori Terbesar', 'Top Inventory Value by Category')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {tx(
                  'Distribusi nilai modal komponen aktif di gudang bengkel.',
                  'Distribution of active component capital across workshop shelves.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('persediaan')}
              className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              {tx('Detail Stok', 'Stock Details')}
            </button>
          </div>

          {visualMetrics.topPartCategories.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-sm text-slate-500 dark:text-slate-400">
              {tx('Belum ada stok komponen di gudang.', 'No component stock in inventory yet.')}
            </div>
          ) : (
            <div className="space-y-3.5">
              {visualMetrics.topPartCategories.map((cat, idx) => {
                const catVisual = getCategoryVisual(cat.category);
                return (
                  <div key={cat.category} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${catVisual.dotClass}`} />
                        <MarqueeText className="font-semibold text-slate-800 dark:text-slate-100 flex-1">
                          {cat.category}{' '}
                          <span className="font-normal font-num text-slate-500 dark:text-slate-400">
                            · {cat.units} {tx('unit', 'units')}
                          </span>
                        </MarqueeText>
                      </div>
                      <span className="font-num font-bold text-slate-900 dark:text-slate-100 shrink-0">
                        {formatMoney(cat.value, sym)}{' '}
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          ({cat.sharePct}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <AnimatedBar
                        percent={Math.max(4, cat.sharePct)}
                        barClassName={catVisual.barClass}
                        delay={idx * 0.05}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </StaggerCard>
      </div>

      {/* Quick Workflow Shortcuts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <SurfaceCard interactive className="surface-card surface-tint-sky surface-card-interactive rounded-2xl">
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="group w-full h-full flex items-center justify-between gap-3 rounded-2xl px-4 py-4 text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/20 shrink-0">
                <Inbox className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <MarqueeText as="p" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {tx('Pesanan Pelanggan', 'Client Orders')}
                </MarqueeText>
                <MarqueeText as="p" className="text-xs text-slate-500 dark:text-slate-400 font-num mt-0.5">
                  {activeOrders.length} {tx('perlu tindak lanjut', 'pending action')}
                </MarqueeText>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        </SurfaceCard>

        <SurfaceCard interactive className="surface-card surface-tint-amber surface-card-interactive rounded-2xl">
          <button
            type="button"
            onClick={() => onNavigate('kebutuhan')}
            className="group w-full h-full flex items-center justify-between gap-3 rounded-2xl px-4 py-4 text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/20 shrink-0">
                <ClipboardList className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <MarqueeText as="p" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {tx('Kebutuhan Komponen', 'Component Needs')}
                </MarqueeText>
                <MarqueeText as="p" className="text-xs text-slate-500 dark:text-slate-400 font-num mt-0.5">
                  {pendingNeedsCount} {tx('item menunggu', 'items pending')}
                </MarqueeText>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        </SurfaceCard>

        <SurfaceCard interactive className="surface-card surface-tint-violet surface-card-interactive rounded-2xl">
          <button
            type="button"
            onClick={() => onNavigate('pc_bekas')}
            className="group w-full h-full flex items-center justify-between gap-3 rounded-2xl px-4 py-4 text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm shadow-violet-500/20 shrink-0">
                <MonitorCog className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <MarqueeText as="p" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {tx('PC Bekas & Rekondisi', 'Used & Refurbished PCs')}
                </MarqueeText>
                <MarqueeText as="p" className="text-xs text-slate-500 dark:text-slate-400 font-num mt-0.5">
                  {activeUsedPcsCount} {tx('unit aktif', 'active units')}
                </MarqueeText>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-violet-500 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        </SurfaceCard>

        <SurfaceCard interactive className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl">
          <button
            type="button"
            onClick={() => onNavigate('laporan')}
            className="group w-full h-full flex items-center justify-between gap-3 rounded-2xl px-4 py-4 text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0 flex-1">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/20 shrink-0">
                <Receipt className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <MarqueeText as="p" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {tx('Neraca & Laba Rugi', 'Balance Sheet & P&L')}
                </MarqueeText>
                <MarqueeText as="p" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {balanceSheet.isBalanced
                    ? tx('Posisi seimbang', 'Balanced position')
                    : tx('Periksa selisih', 'Review variance')}
                </MarqueeText>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        </SurfaceCard>
      </div>

      {/* Low-Stock Alerts & 1-Click Restock */}
      {lowStockAlerts.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: IOS_EASE }}
          aria-label={tx('Peringatan Stok Menipis Dasbor', 'Dashboard Low Stock Alerts')}
          className="rounded-2xl border border-amber-500/40 bg-gradient-to-r from-amber-500/10 via-orange-500/6 to-transparent p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 shrink-0">
                <AlertTriangle className="h-5 w-5" />
                <UrgentPulseDot tone="amber" className="absolute -top-0.5 -right-0.5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {tx(
                    `Peringatan Stok & Restock Next Day (${lowStockAlerts.length} komponen)`,
                    `Stock & Next-Day Restock Alerts (${lowStockAlerts.length} parts)`
                  )}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  {tx(
                    'Jadwalkan pembelian Next Day (Gratis Ongkir) sebelum stok menyentuh 0 agar tidak perlu checkout Same Day ($100).',
                    'Schedule Next-Day (Free Shipping) restocks before stock hits 0 to avoid Same-Day fees ($100).'
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {nextDayBatchAlerts.length > 1 && (
                <button
                  type="button"
                  disabled={batchRestockBusy}
                  onClick={handleBatchNextDayRestock}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold font-num transition-all active:scale-95 whitespace-nowrap shadow-xs"
                >
                  <Truck className="h-4 w-4" />
                  <span>
                    {batchRestockBusy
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs sm:text-sm font-semibold font-num transition-all active:scale-95 whitespace-nowrap"
                >
                  <ShoppingCart className="h-4 w-4" />
                  <span>
                    {tx('Buka Keranjang', 'Open Cart')} ({state.cartItems!.length})
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('persediaan')}
                className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                {tx('Kelola di Persediaan', 'Manage in Inventory')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {lowStockAlerts.slice(0, 4).map((alert, idx) => (
              <StaggerCard
                key={alert.partId}
                index={idx}
                className={`surface-card rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                  alert.severity === 'critical'
                    ? 'surface-tint-rose border-rose-500/40'
                    : 'surface-tint-amber border-amber-500/35'
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide ${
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
                    <span className="text-xs font-num font-semibold text-slate-600 dark:text-slate-300">
                      {tx('Stok', 'Stock')} {alert.currentStock}/{alert.targetStock}
                    </span>
                  </div>
                  <MarqueeText as="p" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {alert.partName}
                  </MarqueeText>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-num">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-semibold ${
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
                    {alert.daysOfStock !== null && (
                      <span className="text-slate-500 dark:text-slate-400">
                        · {tx('Sisa', 'Runway')} ±{alert.daysOfStock} {tx('hr', 'd')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-num font-semibold text-slate-600 dark:text-slate-300">
                    {formatMoney(alert.recommendedQty * alert.buyPrice, sym)}
                  </span>
                  <QuickCartRestockButton
                    disabled={restockBusyId === alert.partId || batchRestockBusy}
                    onClick={() => handleDashboardRestock(alert)}
                    label={`+ ${tx('Keranjang', 'Cart')} (${alert.recommendedQty})`}
                    addedLabel={tx('Ditambahkan', 'Added')}
                    icon={<ShoppingCart className="h-3.5 w-3.5" />}
                    checkIcon={<Check className="h-3.5 w-3.5" />}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-white text-xs font-semibold font-num transition-all whitespace-nowrap"
                  />
                </div>
              </StaggerCard>
            ))}
          </div>
        </motion.section>
      )}

      {/* Delivery Schedule & Cash Flow Projection (Fitur 4 + SlideOverDrawer) */}
      <CashFlowSchedulePanel
        state={state}
        variant="dashboard"
        onNavigateTab={onNavigate}
        onOpenCart={onOpenCart}
        onOpenFullReportsTab={onOpenCashFlowSchedule}
      />

      {/* Operational Priorities: Active Orders + Shop Display + Recent Transactions */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Active Service Orders (Clickable -> Pop-Up Quick Detail) */}
        <StaggerCard index={6} hoverLift={false} className="surface-card surface-tint-sky rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-xs shrink-0">
                <Wrench className="h-4 w-4" />
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Pesanan Pelanggan Aktif', 'Active Client Orders')}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {tx('Kelola Pesanan', 'Manage Orders')}
            </button>
          </div>
          {activeOrders.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {tx('Tidak ada pesanan layanan yang tertunda.', 'No pending service orders.')}
              </p>
              <button
                type="button"
                onClick={onOpenCreateOrder}
                className="mt-3 text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                {tx('+ Tambah Pesanan Baru', '+ Create New Order')}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {activeOrders.slice(0, 5).map((order) => {
                const orderNeeds = state.needsItems.filter((n) => n.orderId === order.id);
                const dl = getOrderDeadlineStatus(order.deadlineDate, order.status, today);
                const dlLabel = localizeOrderDeadlineLabel(dl, order.deadlineDate, lang);
                const readiness = getOrderWorkReadiness(order.orderDate, today);
                const isWaitingDelivery =
                  order.status === 'pending' && readiness.isWaitingDelivery;
                const orderTasks = Array.isArray(order.tasks) ? order.tasks : [];
                const doneTasks = orderTasks.filter((t) => t.done).length;
                const budget = computeOrderBudgetStatus({
                  order,
                  linkedNeeds: orderNeeds,
                  parts: state.parts,
                });
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setDetailOrder(order)}
                    className="w-full text-left py-3 px-2 -mx-2 rounded-xl flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate" title={order.customerName}>
                        {order.customerName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {order.serviceCategory} · {order.orderDate}
                        {orderNeeds.length > 0
                          ? ` · ${orderNeeds.length} ${tx('komponen', 'parts')}`
                          : ''}
                        {orderTasks.length > 0
                          ? ` · ${doneTasks}/${orderTasks.length} ${tx('tugas', 'tasks')}`
                          : ''}
                      </p>
                      {(dl.urgency !== 'none' || budget.status === 'over' || order.target3dMark) && (
                        <div className="mt-1 text-xs font-num flex items-center gap-2 min-w-0 overflow-hidden">
                          {dl.urgency !== 'none' && (
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                dl.urgency === 'overdue' || dl.urgency === 'today'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : dl.urgency === 'soon'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {(dl.urgency === 'overdue' || dl.urgency === 'today') && (
                                <UrgentPulseDot tone="rose" />
                              )}
                              <span>{dlLabel}</span>
                            </span>
                          )}
                          {budget.status === 'over' && (
                            <span className="font-semibold text-rose-600 dark:text-rose-400">
                              {tx('Melebihi anggaran!', 'Over budget!')}
                            </span>
                          )}
                          {order.target3dMark ? (
                            <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                              3DMark {formatNum(order.target3dMark)}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                    <span
                      className={`text-xs font-bold whitespace-nowrap shrink-0 px-2 py-0.5 rounded-md ${
                        order.status === 'in_progress'
                          ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                          : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {order.status === 'in_progress'
                        ? tx('Dikerjakan', 'In Progress')
                        : isWaitingDelivery
                          ? tx('Menunggu Pengiriman', 'Awaiting Delivery')
                          : tx('Menunggu', 'Pending')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </StaggerCard>

        {/* Etalase Toko (Shop Display PCs) */}
        <StaggerCard index={7} hoverLift={false} className="surface-card surface-tint-amber rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-xs shrink-0">
                <Store className="h-4 w-4" />
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Etalase Toko (PC Dipajang)', 'Shop Display (Listed PCs)')}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('resep')}
              className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {tx('Kelola Etalase', 'Manage Display')}
            </button>
          </div>
          {shopSummary.activeListings.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {tx(
                  'Belum ada PC yang dipajang di toko saat ini.',
                  'No PC units are currently listed on shop display.'
                )}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('resep')}
                className="mt-3 text-sm font-semibold text-amber-600 dark:text-amber-400 hover:underline"
              >
                {tx('+ Pajang dari Rakit PC', '+ List from PC Builds')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {onSellMultipleShopListings && shopSummary.readyToSellCount > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {tx(
                      `${shopSummary.readyToSellCount} unit siap terjual (bisa >1 sekaligus)`,
                      `${shopSummary.readyToSellCount} eligible units (>1 can sell)`
                    )}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={batchSellingShop}
                      onClick={() => {
                        const eligibleIds = shopSummary.activeListings
                          .filter((it) => canSellShopListingOnDate(it, today))
                          .map((it) => it.id);
                        if (selectedShopIds.length === eligibleIds.length) {
                          setSelectedShopIds([]);
                        } else {
                          setSelectedShopIds(eligibleIds);
                        }
                      }}
                      className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {selectedShopIds.length >= 2 ? tx('Reset', 'Reset') : tx('Pilih Semua', 'Select All')}
                    </button>
                    {selectedShopIds.length > 0 && (
                      <button
                        type="button"
                        disabled={batchSellingShop}
                        onClick={async () => {
                          setBatchSellingShop(true);
                          try {
                            await onSellMultipleShopListings(
                              selectedShopIds.map((listingId) => ({ listingId })),
                              today
                            );
                            setSelectedShopIds([]);
                          } finally {
                            setBatchSellingShop(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap"
                      >
                        <ShoppingBag className="h-3 w-3" />
                        <span>
                          {batchSellingShop
                            ? tx('Mencatat...', 'Recording...')
                            : tx(`Catat Terjual (${selectedShopIds.length})`, `Sell Selected (${selectedShopIds.length})`)}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {shopSummary.activeListings.slice(0, 4).map((item) => {
                const earliestSale = getEarliestShopSaleDate(item.listedDate);
                const canSellToday = canSellShopListingOnDate(item, today);
                const isEditing = editingListingId === item.id;
                const isBusy = shopBusyId === item.id || batchSellingShop;
                const isChecked = selectedShopIds.includes(item.id);
                const margin = item.listingPrice - item.costBasis;
                return (
                  <div key={item.id} className="py-3 space-y-2">
                    <div className="flex items-start justify-between gap-2.5">
                      {onSellMultipleShopListings && shopSummary.readyToSellCount > 1 && (
                        <input
                          type="checkbox"
                          disabled={!canSellToday || isBusy}
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedShopIds((prev) =>
                                prev.includes(item.id) ? prev : [...prev, item.id]
                              );
                            } else {
                              setSelectedShopIds((prev) => prev.filter((id) => id !== item.id));
                            }
                          }}
                          aria-label={tx(`Pilih ${item.name} terjual`, `Select ${item.name}`)}
                          className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                              item.sourceType === 'rakit'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                            }`}
                          >
                            {item.sourceType === 'rakit'
                              ? tx('Rakitan', 'Build')
                              : tx('Rekondisi', 'Refurbished')}
                          </span>
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 min-w-0 flex-1 truncate" title={item.name}>
                            {item.name}
                          </p>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-num mt-0.5">
                          {tx('Dipajang', 'Listed')} {formatDate(item.listedDate)} ·{' '}
                          {canSellToday ? (
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              {tx('Siap terjual tunai', 'Ready for cash sale')}
                            </span>
                          ) : (
                            <span className="font-semibold text-amber-600 dark:text-amber-400">
                              {tx(`Mulai ${formatDate(earliestSale)}`, `From ${formatDate(earliestSale)}`)}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-num text-sm font-bold text-amber-600 dark:text-amber-400 block">
                          {formatMoney(item.listingPrice, sym)}
                        </span>
                        <span className="font-num text-[10px] text-emerald-600 dark:text-emerald-400">
                          +{formatMoney(margin, sym)}
                        </span>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          value={editingPriceInput}
                          onChange={(e) => setEditingPriceInput(e.target.value)}
                          aria-label={tx(`Edit harga pajangan ${item.name}`, `Edit display price ${item.name}`)}
                          className="font-num flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            const nextPrice = Math.round(Number(editingPriceInput) || 0);
                            if (nextPrice <= 0) return;
                            setShopBusyId(item.id);
                            try {
                              await onUpdateShopListingPrice(item.id, nextPrice);
                              setEditingListingId(null);
                            } finally {
                              setShopBusyId(null);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold"
                        >
                          {tx('Simpan', 'Save')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingListingId(null)}
                          className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          {tx('Batal', 'Cancel')}
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingListingId(item.id);
                              setEditingPriceInput(String(item.listingPrice));
                            }}
                            title={tx('Ubah Harga Jual', 'Edit Listing Price')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>{tx('Harga', 'Price')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setShopBusyId(item.id);
                              try {
                                await onDeleteShopListing(item.id);
                              } finally {
                                setShopBusyId(null);
                              }
                            }}
                            title={tx('Tarik dari Pajangan', 'Withdraw from Display')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-500/30 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{tx('Tarik', 'Withdraw')}</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={!canSellToday || isBusy}
                          title={
                            canSellToday
                              ? tx('Catat penjualan tunai & terima kas sekarang', 'Record cash sale & receive cash now')
                              : tx(
                                  `Baru dapat terjual paling cepat ${formatDate(earliestSale, true)}`,
                                  `Eligible for sale starting ${formatDate(earliestSale, true)}`
                                )
                          }
                          onClick={async () => {
                            if (!canSellToday) return;
                            setShopBusyId(item.id);
                            try {
                              await onSellShopListing(item.id, today);
                            } finally {
                              setShopBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-semibold transition-all whitespace-nowrap"
                        >
                          <ShoppingBag className="h-3 w-3" />
                          <span>{tx('Terjual Tunai', 'Cash Sale')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
            </div>
          )}
        </StaggerCard>

        {/* Recent Transactions */}
        <StaggerCard index={8} hoverLift={false} className="surface-card surface-tint-emerald rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs shrink-0">
                <Receipt className="h-4 w-4" />
              </span>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Transaksi Terbaru', 'Recent Transactions')}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transaksi')}
              className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {tx('Buka Jurnal', 'Open Journal')}
            </button>
          </div>
          {state.transactions.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {tx('Belum ada transaksi tercatat.', 'No transactions recorded yet.')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {[...state.transactions]
                .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
                .slice(0, 5)
                .map((row) => {
                  const meta = getTransactionTypeMetaLocalized(row.type as TransactionType, lang);
                  return (
                    <div key={row.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate" title={row.description}>
                          {row.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {row.date} · {meta?.shortLabel || row.type}
                        </p>
                      </div>
                      <span className="font-num text-sm font-bold text-slate-900 dark:text-slate-100 shrink-0">
                        {formatMoney(row.nominal, sym)}
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </StaggerCard>
      </div>

      {/* Pinned Charts Section */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {tx('Grafik Tersemat', 'Pinned Charts')}
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('grafik')}
            className="text-xs sm:text-sm font-semibold text-sky-600 dark:text-sky-400 hover:underline"
          >
            {tx('Kelola di Pembuat Grafik', 'Manage in Chart Builder')}
          </button>
        </div>

        {pinnedCharts.length === 0 ? (
          <SurfaceCard className="surface-card rounded-2xl border-dashed p-10 text-center">
            <p className="text-sm sm:text-base font-medium text-slate-600 dark:text-slate-300">
              {tx('Belum ada grafik yang disematkan ke Dasbor.', 'No charts pinned to Dashboard yet.')}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('grafik')}
              className="mt-4 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-sm font-semibold transition-all active:scale-95"
            >
              {tx('Buat atau Sematkan Grafik', 'Create or Pin Chart')}
            </button>
          </SurfaceCard>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {pinnedCharts.map((chart, idx) => {
              const built = buildChartSeries(
                chart.config,
                state.transactions,
                state.parts,
                state.settings,
                today
              );
              return (
                <StaggerCard
                  key={chart.id}
                  index={idx}
                  hoverLift={false}
                  className="surface-card surface-tint-cyan rounded-2xl p-6"
                >
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="min-w-0 flex-1">
                      <MarqueeText as="h4" className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {chart.title}
                      </MarqueeText>
                      <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-num mt-0.5">
                        {built.startDate} {tx('s/d', 'to')} {built.endDate}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => movePinnedChart(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`${tx('Geser naik grafik', 'Move chart up')} ${chart.title}`}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 disabled:opacity-30 transition-colors"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePinnedChart(idx, 1)}
                        disabled={idx === pinnedCharts.length - 1}
                        aria-label={`${tx('Geser turun grafik', 'Move chart down')} ${chart.title}`}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 disabled:opacity-30 transition-colors"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportChartCanvasPng(
                            canvasRefs.current[chart.id] || null,
                            chart.title,
                            isDark
                          )
                        }
                        aria-label={`${tx('Unduh PNG grafik', 'Download chart PNG')} ${chart.title}`}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateChartOrderOrPin([{ id: chart.id, isPinned: false }])
                        }
                        aria-label={`${tx('Lepas semat grafik', 'Unpin chart')} ${chart.title}`}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
                      >
                        <PinOff className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <ChartCanvas
                    built={built}
                    chartType={chart.config.chartType}
                    source={chart.config.source}
                    showLabels={chart.config.showLabels}
                    currencySymbol={sym}
                    isDark={isDark}
                    heightClass="h-72"
                    onExposeCanvas={(c) => {
                      canvasRefs.current[chart.id] = c;
                    }}
                  />
                </StaggerCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Detail Pop-Up Window for Active Order */}
      <Modal
        open={Boolean(activeDetailOrder)}
        onClose={() => setDetailOrder(null)}
        title={
          activeDetailOrder
            ? `${tx('Detail Pesanan', 'Order Details')} #${activeDetailOrder.id}`
            : tx('Detail Pesanan', 'Order Details')
        }
        subtitle={
          activeDetailOrder
            ? `${activeDetailOrder.customerName} · ${activeDetailOrder.serviceCategory} · ${tx('Masuk', 'Received')} ${activeDetailOrder.orderDate}`
            : undefined
        }
        icon={<Wrench className="h-4 w-4" />}
        tone="sky"
        size="lg"
        titleId="dashboard-order-detail-title"
        closeAriaLabel={tx('Tutup detail pesanan', 'Close order details')}
      >
        {activeDetailOrder && (() => {
          const dl = getOrderDeadlineStatus(
            activeDetailOrder.deadlineDate,
            activeDetailOrder.status,
            today
          );
          const dlLabel = localizeOrderDeadlineLabel(dl, activeDetailOrder.deadlineDate, lang);
          const readiness = getOrderWorkReadiness(activeDetailOrder.orderDate, today);
          const detailWaitingDelivery =
            activeDetailOrder.status === 'pending' && readiness.isWaitingDelivery;
          const detailBudget = computeOrderBudgetStatus({
            order: activeDetailOrder,
            linkedNeeds: detailOrderNeeds,
            parts: state.parts,
          });
          const detailTasks = Array.isArray(activeDetailOrder.tasks)
            ? activeDetailOrder.tasks
            : [];
          const doneDetailTasks = detailTasks.filter((t) => t.done).length;

          return (
            <div className="space-y-4">
              {/* Deadline & Status strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {tx('Status Pengerjaan', 'Work Status')}
                  </p>
                  <p
                    className={`mt-1 text-xs font-bold flex items-center gap-1.5 ${
                      activeDetailOrder.status === 'in_progress'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {activeDetailOrder.status === 'in_progress' ? (
                      <>
                        <Wrench className="h-3.5 w-3.5" />
                        <span>{tx('Sedang Dikerjakan', 'In Progress')}</span>
                      </>
                    ) : detailWaitingDelivery ? (
                      <>
                        <Truck className="h-3.5 w-3.5" />
                        <span>{tx('Menunggu Pengiriman', 'Awaiting Delivery')}</span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" />
                        <span>{tx('Menunggu Tindak Lanjut', 'Pending Action')}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {tx('Batas Waktu', 'Deadline')}
                  </p>
                  <p
                    className={`mt-1 text-xs font-bold font-num flex items-center gap-1.5 ${
                      dl.urgency === 'overdue' || dl.urgency === 'today'
                        ? 'text-rose-600 dark:text-rose-400'
                        : dl.urgency === 'soon'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {dl.urgency === 'overdue' || dl.urgency === 'today' ? (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{dl.urgency === 'none' ? tx('Belum diatur', 'Not set') : dlLabel}</span>
                  </p>
                </div>
              </div>

              {/* Job Description & Notes (rendered when present) */}
              {(activeDetailOrder.jobDescription?.trim() || activeDetailOrder.notes?.trim()) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                  {activeDetailOrder.jobDescription?.trim() && (
                    <>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {tx('Deskripsi Pekerjaan', 'Job Description')}
                      </p>
                      <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                        {activeDetailOrder.jobDescription}
                      </p>
                    </>
                  )}
                  {activeDetailOrder.notes?.trim() && (
                    <p
                      className={`text-xs text-slate-500 dark:text-slate-400 ${
                        activeDetailOrder.jobDescription?.trim() ? 'pt-1' : ''
                      }`}
                    >
                      {tx('Catatan:', 'Notes:')} {activeDetailOrder.notes}
                    </p>
                  )}
                </div>
              )}

              {/* Budget & Target 3DMark */}
              {(detailBudget.maxBudget != null || activeDetailOrder.target3dMark) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {detailBudget.maxBudget != null ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                        <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                        <span>
                          {tx('Anggaran Maksimal:', 'Maximum Budget:')}{' '}
                          <span className="font-num">
                            {formatMoney(detailBudget.maxBudget, sym)}
                          </span>
                        </span>
                      </span>
                    ) : (
                      <span />
                    )}
                    {activeDetailOrder.target3dMark ? (
                      <span className="inline-flex items-center gap-1.5 font-num font-semibold text-indigo-600 dark:text-indigo-400">
                        <Gauge className="h-3.5 w-3.5" />
                        <span>
                          {tx('Target 3DMark:', '3DMark Target:')}{' '}
                          {formatNum(activeDetailOrder.target3dMark)}
                        </span>
                      </span>
                    ) : null}
                  </div>
                  {detailBudget.maxBudget != null && (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <AnimatedBar
                          percent={Math.min(100, detailBudget.usedPct)}
                          barClassName={
                            detailBudget.status === 'over'
                              ? 'bg-rose-500'
                              : detailBudget.status === 'near'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }
                        />
                      </div>
                      <div className="flex items-center justify-between font-num text-[11px]">
                        <span className="text-slate-600 dark:text-slate-300">
                          {tx('Estimasi Komponen:', 'Est. Parts Cost:')}{' '}
                          {formatMoney(detailBudget.totalEstimatedCost, sym)} ({detailBudget.usedPct}
                          %)
                        </span>
                        <span
                          className={`font-semibold ${
                            detailBudget.status === 'over'
                              ? 'text-rose-600 dark:text-rose-400'
                              : detailBudget.status === 'near'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {detailBudget.remainingBudget! < 0
                            ? `${tx('Melebihi anggaran', 'Over budget')} ${formatMoney(Math.abs(detailBudget.remainingBudget!), sym)}!`
                            : `${tx('Sisa', 'Remaining')} ${formatMoney(detailBudget.remainingBudget!, sym)}`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Checklist Tugas PCBS 2 */}
              {detailTasks.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                      <ListChecks className="h-3.5 w-3.5 text-sky-500" />
                      <span>{tx('Daftar Tugas PCBS 2', 'PCBS 2 Task Checklist')}</span>
                    </span>
                    <span className="font-num font-semibold text-sky-600 dark:text-sky-400">
                      {doneDetailTasks}/{detailTasks.length} {tx('selesai', 'done')}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <AnimatedBar
                      percent={Math.round((doneDetailTasks / detailTasks.length) * 100)}
                      barClassName={
                        doneDetailTasks === detailTasks.length ? 'bg-emerald-500' : 'bg-sky-500'
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    {detailTasks.map((task) => (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-2 text-xs rounded-md px-2 py-1 hover:bg-slate-100/80 dark:hover:bg-slate-800/60"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <motion.input
                            type="checkbox"
                            checked={task.done}
                            whileTap={{ scale: 0.82 }}
                            animate={task.done ? { scale: [1, 1.18, 1] } : { scale: 1 }}
                            transition={IOS_SNAPPY_SPRING}
                            onChange={async () => {
                              const updated = detailTasks.map((t) =>
                                t.id === task.id ? { ...t, done: !t.done } : t
                              );
                              await onUpdateServiceOrder(activeDetailOrder.id, { tasks: updated });
                            }}
                            className="accent-sky-600 h-3.5 w-3.5 shrink-0"
                          />
                          <span
                            className={`transition-colors duration-200 ${
                              task.done
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {task.label}
                          </span>
                        </label>
                        {activeDetailOrder.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = detailTasks.filter((t) => t.id !== task.id);
                              await onUpdateServiceOrder(activeDetailOrder.id, { tasks: updated });
                            }}
                            aria-label={`${tx('Hapus tugas', 'Delete task')} ${task.label}`}
                            title={tx('Hapus daftar tugas', 'Delete task')}
                            className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Parts Readiness */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {tx('Kesiapan Kebutuhan Komponen', 'Required Parts Readiness')} (
                    {detailOrderNeeds.length})
                  </span>
                  {detailOrderNeeds.length > 0 && (
                    <span className="font-num font-semibold text-emerald-600 dark:text-emerald-400">
                      {detailOrderReadyCount}/{detailOrderNeeds.length} {tx('siap', 'ready')}
                    </span>
                  )}
                </div>

                {detailOrderNeeds.length > 0 && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <AnimatedBar
                      percent={Math.round((detailOrderReadyCount / detailOrderNeeds.length) * 100)}
                      barClassName="bg-emerald-500"
                    />
                  </div>
                )}

                {detailOrderNeeds.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tx(
                      'Tidak ada komponen khusus yang terhubung ke pesanan ini.',
                      'No dedicated components linked to this order.'
                    )}
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {detailOrderNeeds.map((n) => {
                      const mp = state.parts.find(
                        (p) => p.name.trim().toLowerCase() === n.partName.trim().toLowerCase()
                      );
                      const stock = mp?.stock ?? 0;
                      return (
                        <li key={n.id} className="flex items-center justify-between gap-2">
                          <MarqueeText className="text-slate-700 dark:text-slate-200 flex-1">
                            {n.partName} ({n.qty}x)
                          </MarqueeText>
                          <span
                            className={`font-num text-[11px] font-semibold shrink-0 ${
                              n.status === 'completed'
                                ? 'text-sky-600 dark:text-sky-400'
                                : stock >= n.qty
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {n.status === 'completed'
                              ? tx('Sudah Digunakan', 'Used')
                              : stock >= n.qty
                                ? `${tx('Stok siap', 'In stock')} (${stock})`
                                : `${tx('Perlu beli', 'Need purchase')} (${stock})`}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {detailWaitingDelivery && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                  <Truck className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {tx(
                      'Unit PC dalam pengiriman (1 hari kerja) · Pekerjaan baru dapat dimulai pada',
                      'PC unit is in transit (1 business day) · Work can begin on'
                    )}{' '}
                    <strong className="font-num">
                      {formatDate(readiness.earliestWorkDate, true)}
                    </strong>
                    .
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                <button
                  type="button"
                  disabled={updatingOrderBusy || detailWaitingDelivery}
                  title={
                    detailWaitingDelivery
                      ? `${tx('Menunggu pengiriman 1 hari kerja (tiba', 'Awaiting 1 business day delivery (arrives')} ${formatDate(readiness.earliestWorkDate, true)})`
                      : undefined
                  }
                  onClick={async () => {
                    if (detailWaitingDelivery) return;
                    setUpdatingOrderBusy(true);
                    try {
                      const nextStatus =
                        activeDetailOrder.status === 'pending' ? 'in_progress' : 'pending';
                      await onUpdateServiceOrder(activeDetailOrder.id, { status: nextStatus });
                      setDetailOrder({ ...activeDetailOrder, status: nextStatus });
                    } finally {
                      setUpdatingOrderBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {activeDetailOrder.status === 'pending' ? (
                    <>
                      <Play className="h-3.5 w-3.5 text-sky-500" />
                      <span>{tx('Mulai Kerjakan', 'Start Work')}</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                      <span>{tx('Tandai Menunggu', 'Mark Pending')}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailOrder(null);
                    onNavigate('orders');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                >
                  <span>{tx('Kelola & Selesaikan Pesanan', 'Manage & Complete Order')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
