import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Layers,
  PackageCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
  Store,
  Wallet,
} from 'lucide-react';
import { computeShopDisplaySummary } from '../lib/shopDisplay.ts';
import {
  buildCashFlowAndDeliveryProjection,
  type CashFlowEventKind,
  type CashFlowTimelineEvent,
  type TimelineHorizon,
} from '../lib/stockAndForecast.ts';
import type { WorkshopState } from '../lib/seedData.ts';
import { computeCashFlowVisualSegments } from '../lib/visualTheme.ts';
import { useLanguage } from './LanguageContext.tsx';
import {
  AnimatedBar,
  AnimatedNumber,
  MarqueeText,
  SegmentedTabs,
  SlideOverDrawer,
  StaggerCard,
  SurfaceCard,
  ValueFlashHighlight,
} from './MotionPrimitives.tsx';
import type { NavTab } from './Sidebar.tsx';

interface CashFlowSchedulePanelProps {
  state: WorkshopState;
  variant: 'dashboard' | 'reports';
  onNavigateTab?: (tab: NavTab) => void;
  onOpenCart?: () => void;
  onOpenFullReportsTab?: () => void;
}

type EventKindFilter = 'all' | 'deliveries' | 'orders' | 'cash';

function mapSourceTabToNavTab(tab: CashFlowTimelineEvent['sourceTab']): NavTab {
  if (tab === 'pesanan') return 'orders';
  return tab;
}

export function CashFlowSchedulePanel({
  state,
  variant,
  onNavigateTab,
  onOpenCart,
  onOpenFullReportsTab,
}: CashFlowSchedulePanelProps) {
  const { lang, tx, formatDate, formatMoney } = useLanguage();
  const sym = state.settings.currencySymbol;
  const [horizon, setHorizon] = useState<TimelineHorizon>(variant === 'dashboard' ? 14 : 'all');
  const [kindFilter, setKindFilter] = useState<EventKindFilter>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const projection = useMemo(
    () => buildCashFlowAndDeliveryProjection(state, horizon),
    [state, horizon]
  );

  const shopDisplaySummary = useMemo(
    () => computeShopDisplaySummary(state.shopListings, projection.referenceDate),
    [state.shopListings, projection.referenceDate]
  );

  const filteredEvents = useMemo(() => {
    return projection.events.filter((ev) => {
      if (kindFilter === 'all') return true;
      if (kindFilter === 'deliveries') return ev.kind === 'part_delivery';
      if (kindFilter === 'orders') {
        return ev.kind === 'order_arrival' || ev.kind === 'order_deadline';
      }
      return ev.kind === 'cart_pending' || ev.kind === 'needs_shortfall';
    });
  }, [projection.events, kindFilter]);

  const displayedDashboardEvents =
    variant === 'dashboard' ? filteredEvents.slice(0, 5) : filteredEvents;

  const totalOutflowCommitments =
    projection.cartPendingTotal + projection.unorderedNeedsEstimateTotal;

  const cashFlowSegments = useMemo(
    () =>
      computeCashFlowVisualSegments({
        currentCash: projection.currentCash,
        expectedInflows: 0,
        totalOutflows: totalOutflowCommitments,
      }),
    [projection.currentCash, totalOutflowCommitments]
  );

  const runwayMeta =
    projection.runwayStatus === 'deficit'
      ? {
          label: tx('Defisit Terproyeksi', 'Projected Deficit'),
          textClass: 'text-rose-600 dark:text-rose-400',
          borderClass: 'surface-tint-rose border-rose-500/35',
          Icon: AlertTriangle,
        }
      : projection.runwayStatus === 'tight'
        ? {
            label: tx('Ketat — Pantau Kas', 'Tight — Monitor Cash'),
            textClass: 'text-amber-600 dark:text-amber-400',
            borderClass: 'surface-tint-amber border-amber-500/35',
            Icon: Clock,
          }
        : {
            label: tx('Surplus Aman', 'Healthy Surplus'),
            textClass: 'text-emerald-600 dark:text-emerald-400',
            borderClass: 'surface-tint-emerald border-emerald-500/35',
            Icon: CheckCircle2,
          };

  const RunwayIcon = runwayMeta.Icon;

  const getEventVisual = (kind: CashFlowEventKind) => {
    switch (kind) {
      case 'part_delivery':
        return {
          Icon: Truck,
          iconBox: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/20',
          kindLabel: tx('Kiriman Komponen', 'Part Shipment'),
        };
      case 'order_arrival':
        return {
          Icon: PackageCheck,
          iconBox: 'bg-gradient-to-br from-sky-500 to-cyan-600 text-white shadow-sm shadow-sky-500/20',
          kindLabel: tx('Unit PC Tiba', 'PC Arrival'),
        };
      case 'order_deadline':
        return {
          Icon: CalendarClock,
          iconBox: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/20',
          kindLabel: tx('Tenggat Pesanan', 'Order Deadline'),
        };
      case 'cart_pending':
        return {
          Icon: ShoppingCart,
          iconBox: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/20',
          kindLabel: tx('Keranjang', 'Purchase Cart'),
        };
      case 'needs_shortfall':
        return {
          Icon: AlertTriangle,
          iconBox: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white shadow-sm shadow-orange-500/20',
          kindLabel: tx('Kekurangan Stok', 'Stock Shortfall'),
        };
    }
  };

  const formatDaysLabel = (ev: CashFlowTimelineEvent) => {
    if (ev.urgency === 'overdue') {
      const absDays = Math.abs(ev.daysFromToday);
      return {
        text: tx(`Terlewat ${absDays} hari`, `${absDays}d overdue`),
        tone: 'text-rose-600 dark:text-rose-400',
      };
    }
    if (ev.urgency === 'today' || ev.daysFromToday === 0) {
      return {
        text: tx('Hari Ini', 'Today'),
        tone:
          ev.urgency === 'immediate'
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-sky-600 dark:text-sky-400',
      };
    }
    return {
      text: tx(`+${ev.daysFromToday} hari`, `in ${ev.daysFromToday}d`),
      tone: ev.daysFromToday <= 2 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400',
    };
  };

  const handleEventClick = (ev: CashFlowTimelineEvent) => {
    if (ev.kind === 'cart_pending' && onOpenCart) {
      setDrawerOpen(false);
      onOpenCart();
      return;
    }
    if (onNavigateTab) {
      setDrawerOpen(false);
      onNavigateTab(mapSourceTabToNavTab(ev.sourceTab));
    }
  };

  const renderEventRow = (ev: CashFlowTimelineEvent) => {
    const visual = getEventVisual(ev.kind);
    const EventIcon = visual.Icon;
    const timing = formatDaysLabel(ev);
    const title = lang === 'en' ? ev.titleEn : ev.titleId;
    const subtitle = lang === 'en' ? ev.subtitleEn : ev.subtitleId;

    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => handleEventClick(ev)}
        className="w-full text-left py-3 px-3 -mx-1 rounded-xl flex items-center justify-between gap-3.5 hover:bg-slate-50/95 dark:hover:bg-slate-800/55 transition-colors group"
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <span
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${visual.iconBox}`}
          >
            <EventIcon className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <MarqueeText
                as="p"
                className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex-1"
              >
                {title}
              </MarqueeText>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0 mt-0.5">
              <span className="font-num shrink-0">{formatDate(ev.date)}</span>
              <span className="shrink-0">·</span>
              <span className={`font-num font-semibold shrink-0 ${timing.tone}`}>{timing.text}</span>
              <span className="shrink-0">·</span>
              <MarqueeText as="span" className="text-xs text-slate-500 dark:text-slate-400 flex-1">
                {subtitle}
              </MarqueeText>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {ev.cashImpact !== 0 ? (
            <span
              className={`font-num text-sm font-bold ${
                ev.cashImpact > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {ev.cashImpact > 0 ? '+' : '-'}
              {formatMoney(Math.abs(ev.cashImpact), sym)}
            </span>
          ) : ev.qtyCount != null && ev.qtyCount > 0 ? (
            <span className="font-num text-xs sm:text-sm font-semibold text-amber-600 dark:text-amber-400">
              +{ev.qtyCount} {tx('unit', 'units')}
            </span>
          ) : (
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
              {visual.kindLabel}
            </span>
          )}
          {onNavigateTab && (
            <ArrowRight className="h-4 w-4 text-slate-300 dark:text-slate-600 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all" />
          )}
        </div>
      </button>
    );
  };

  return (
    <>
      <SurfaceCard
        role="region"
        ariaLabel={tx(
          'Kalender Pengiriman & Proyeksi Arus Kas',
          'Delivery Schedule & Cash Flow Projection'
        )}
        className="surface-card surface-tint-cyan rounded-2xl p-6 space-y-5"
      >
        {/* Header & Horizon Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800/80 pb-4">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm shadow-cyan-500/25 shrink-0">
              <CalendarDays className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {tx(
                    'Kalender Pengiriman & Proyeksi Arus Kas',
                    'Delivery Schedule & Cash Flow Runway'
                  )}
                </h3>
                <span className={`inline-flex items-center gap-1 text-xs sm:text-sm font-bold ${runwayMeta.textClass}`}>
                  <RunwayIcon className="h-4 w-4 shrink-0" />
                  <span>{runwayMeta.label}</span>
                </span>
              </div>
              <MarqueeText
                as="p"
                className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5"
              >
                {tx(
                  `Proyeksi likuiditas kas tunai dari ${projection.inTransitDeliveriesCount} kiriman komponen, keranjang, kekurangan stok, serta ${shopDisplaySummary.activeCount} unit pajangan toko.`,
                  `Cash liquidity runway across ${projection.inTransitDeliveriesCount} component shipments, cart, net part shortfalls, and ${shopDisplaySummary.activeCount} shop display units.`
                )}
              </MarqueeText>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 max-w-full min-w-0">
            <SegmentedTabs
              layoutId={`cashflow-horizon-${variant}`}
              value={String(horizon)}
              onChange={(val) =>
                setHorizon(val === 'all' ? 'all' : (Number(val) as 7 | 14 | 30))
              }
              options={[
                { id: '7', label: tx('7 Hari', '7D') },
                { id: '14', label: tx('14 Hari', '14D') },
                { id: '30', label: tx('30 Hari', '30D') },
                { id: 'all', label: tx('Semua', 'All') },
              ]}
            />
            {variant === 'dashboard' && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-sky-500/35 bg-sky-500/12 hover:bg-sky-500/18 text-sky-700 dark:text-sky-300 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap"
              >
                <Layers className="h-4 w-4" />
                <span>{tx('Buka Laci Lengkap', 'Open Full Drawer')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Cash Flow Runway KPI Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StaggerCard
            index={0}
            hoverLift={false}
            className="surface-card surface-tint-sky rounded-xl p-4 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">{tx('Kas Saat Ini', 'Current Cash')}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-xs shrink-0">
                <Wallet className="h-4 w-4" />
              </span>
            </div>
            <p className="font-num text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight value={projection.currentCash} resetKey={state.activeSlotId}>
                <AnimatedNumber
                  value={projection.currentCash}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <p className="text-xs font-num text-slate-500 dark:text-slate-400">
              {tx('Per tanggal', 'As of')} {formatDate(projection.referenceDate)}
            </p>
          </StaggerCard>

          <StaggerCard
            index={1}
            hoverLift={false}
            className="surface-card surface-tint-emerald rounded-xl p-4 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">
                {tx('Nilai Etalase Toko', 'Shop Display Value')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs shrink-0">
                <Store className="h-4 w-4" />
              </span>
            </div>
            <p className="font-num text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <ValueFlashHighlight
                value={shopDisplaySummary.activeListingValue}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={shopDisplaySummary.activeListingValue}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <MarqueeText
              as="p"
              className="text-xs font-num text-slate-500 dark:text-slate-400"
            >
              {shopDisplaySummary.activeCount} {tx('unit dipajang', 'units listed')} ·{' '}
              {shopDisplaySummary.readyToSellCount} {tx('siap terjual tunai', 'ready for cash sale')}
              {projection.activeOrdersEstimatedBudgetTotal > 0
                ? ` · +${formatMoney(projection.activeOrdersEstimatedBudgetTotal, sym)} ${tx('potensi pesanan', 'order pipeline')}`
                : ''}
            </MarqueeText>
          </StaggerCard>

          <StaggerCard
            index={2}
            hoverLift={false}
            className="surface-card surface-tint-rose rounded-xl p-4 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">
                {tx('Komitmen Belanja (-)', 'Outflow Needs (-)')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-xs shrink-0">
                <ArrowUpRight className="h-4 w-4" />
              </span>
            </div>
            <p className="font-num text-2xl font-extrabold text-rose-600 dark:text-rose-400">
              <ValueFlashHighlight
                value={totalOutflowCommitments}
                resetKey={state.activeSlotId}
                invertDirection
              >
                <AnimatedNumber
                  value={totalOutflowCommitments}
                  formatter={(v) => (v > 0 ? `-${formatMoney(v, sym)}` : formatMoney(0, sym))}
                />
              </ValueFlashHighlight>
            </p>
            <MarqueeText
              as="p"
              className="text-xs font-num text-slate-500 dark:text-slate-400"
            >
              {tx('Keranjang', 'Cart')} {formatMoney(projection.cartPendingTotal, sym)} ·{' '}
              {tx('Kurang Stok', 'Shortfalls')} {formatMoney(projection.unorderedNeedsEstimateTotal, sym)}
            </MarqueeText>
          </StaggerCard>

          <StaggerCard
            index={3}
            hoverLift={false}
            className={`surface-card rounded-xl p-4 space-y-1.5 ${runwayMeta.borderClass}`}
          >
            <div className="flex items-center justify-between gap-2 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">
                {tx('Proyeksi Kas Bersih', 'Projected Net Cash')}
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xs shrink-0">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <p className={`font-num text-2xl font-extrabold ${runwayMeta.textClass}`}>
              <ValueFlashHighlight
                value={projection.projectedNetCash}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={projection.projectedNetCash}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <MarqueeText
              as="p"
              className="text-xs font-num text-slate-500 dark:text-slate-400"
            >
              {projection.inTransitDeliveriesCount > 0
                ? `${projection.inTransitUnitsTotal} ${tx('unit dalam pengiriman', 'units in transit')} (${formatMoney(projection.inTransitValueTotal, sym)})`
                : tx('Tidak ada pengiriman tertunda', 'No pending shipments in transit')}
            </MarqueeText>
          </StaggerCard>
        </div>

        {/* Visual Cash Flow Proportion & Coverage Visualizer Bar */}
        {cashFlowSegments.totalPool > 0 && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0B111D]/85 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-[13px]">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                {tx(
                  'Visualisasi Kapasitas Kas vs Komitmen Belanja',
                  'Cash Capacity vs Purchase Commitments Visualizer'
                )}
              </span>
              <span className="font-num font-bold text-sky-600 dark:text-sky-400">
                {tx('Rasio Cakupan Kas:', 'Cash Coverage Ratio:')}{' '}
                {cashFlowSegments.coverageRatioPct}%
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800 flex gap-1 p-0.5">
              {cashFlowSegments.cashPct > 0 && (
                <div style={{ width: `${cashFlowSegments.cashPct}%` }} className="h-full overflow-hidden rounded-full">
                  <AnimatedBar
                    percent={100}
                    barClassName="bg-gradient-to-r from-sky-500 to-cyan-400"
                    delay={0}
                  />
                </div>
              )}
              {cashFlowSegments.inflowsPct > 0 && (
                <div style={{ width: `${cashFlowSegments.inflowsPct}%` }} className="h-full overflow-hidden rounded-full">
                  <AnimatedBar
                    percent={100}
                    barClassName="bg-gradient-to-r from-emerald-500 to-teal-400"
                    delay={0.08}
                  />
                </div>
              )}
              {cashFlowSegments.outflowsPct > 0 && (
                <div style={{ width: `${cashFlowSegments.outflowsPct}%` }} className="h-full overflow-hidden rounded-full">
                  <AnimatedBar
                    percent={100}
                    barClassName="bg-gradient-to-r from-rose-500 to-orange-400"
                    delay={0.14}
                  />
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-sky-500" />
                <span>
                  {tx('Kas', 'Cash')} ({cashFlowSegments.cashPct}%)
                </span>
              </span>
              {cashFlowSegments.inflowsPct > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                  <span>
                    {tx('Tagihan Masuk', 'Inflows')} ({cashFlowSegments.inflowsPct}%)
                  </span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
                <span>
                  {tx('Komitmen Belanja', 'Outflows')} ({cashFlowSegments.outflowsPct}%)
                </span>
              </span>
            </div>
          </div>
        )}

        {/* Category Filter & Timeline List */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedTabs
              layoutId={`cashflow-kind-${variant}`}
              value={kindFilter}
              onChange={setKindFilter}
              options={[
                { id: 'all', label: tx('Semua Agenda', 'All Events'), count: projection.events.length },
                {
                  id: 'deliveries',
                  label: tx('Kiriman Stok', 'Shipments'),
                  count: projection.events.filter((e) => e.kind === 'part_delivery').length,
                },
                {
                  id: 'orders',
                  label: tx('Pesanan PC', 'Orders'),
                  count: projection.events.filter(
                    (e) => e.kind === 'order_arrival' || e.kind === 'order_deadline'
                  ).length,
                },
                {
                  id: 'cash',
                  label: tx('Arus Kas', 'Cash Flow'),
                  count: projection.events.filter(
                    (e) => e.kind === 'cart_pending' || e.kind === 'needs_shortfall'
                  ).length,
                },
              ]}
            />
            {variant === 'dashboard' && onOpenFullReportsTab && (
              <button
                type="button"
                onClick={onOpenFullReportsTab}
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                {tx('Lihat di Laporan Keuangan', 'Open in Financial Reports')}
              </button>
            )}
          </div>

          {displayedDashboardEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {tx(
                'Tidak ada jadwal pengiriman, tenggat pesanan, atau komitmen arus kas pada rentang waktu ini.',
                'No shipments, order deadlines, or cash flow commitments within this horizon.'
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200/75 dark:divide-slate-800/75">
              {displayedDashboardEvents.map(renderEventRow)}
            </div>
          )}

          {variant === 'dashboard' && filteredEvents.length > 5 && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 font-num">
                {tx(
                  `Menampilkan 5 dari ${filteredEvents.length} agenda aktif`,
                  `Showing 5 of ${filteredEvents.length} active schedule items`
                )}
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                <span>{tx('Tampilkan Semua di Laci Geser', 'View All in Drawer')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </SurfaceCard>

      {/* Slide-Over Drawer for Full Schedule & Cash Flow Inspection */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={tx(
          'Laci Kalender Pengiriman & Arus Kas',
          'Delivery Schedule & Cash Flow Drawer'
        )}
        subtitle={tx(
          `Acuan ${formatDate(projection.referenceDate, true)} · Proyeksi Kas Bersih ${formatMoney(projection.projectedNetCash, sym)}`,
          `Reference ${formatDate(projection.referenceDate, true)} · Projected Net Cash ${formatMoney(projection.projectedNetCash, sym)}`
        )}
        icon={<CalendarDays className="h-4 w-4" />}
        tone={
          projection.runwayStatus === 'deficit'
            ? 'amber'
            : projection.runwayStatus === 'tight'
              ? 'amber'
              : 'sky'
        }
        widthClass="max-w-2xl"
        closeAriaLabel={tx('Tutup laci arus kas', 'Close cash flow drawer')}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-num">
              {tx(
                `Termasuk potensi anggaran pesanan aktif: +${formatMoney(projection.activeOrdersEstimatedBudgetTotal, sym)}`,
                `Including active order budget pipeline: +${formatMoney(projection.activeOrdersEstimatedBudgetTotal, sym)}`
              )}
            </span>
            {onOpenFullReportsTab && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenFullReportsTab();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold"
              >
                <span>{tx('Buka Tab Laporan Arus Kas', 'Open Reports Cash Flow Tab')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {tx('Kas Sekarang', 'Current Cash')}
            </p>
            <p className="font-num text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {formatMoney(projection.currentCash, sym)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {tx('Etalase Pajangan', 'Shop Display')}
            </p>
            <p className="font-num text-base font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {formatMoney(shopDisplaySummary.activeListingValue, sym)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3 col-span-2 sm:col-span-1">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {tx('Proyeksi Net', 'Net Runway')}
            </p>
            <p className={`font-num text-base font-bold mt-0.5 ${runwayMeta.textClass}`}>
              {formatMoney(projection.projectedNetCash, sym)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            layoutId="cashflow-drawer-horizon"
            value={String(horizon)}
            onChange={(val) =>
              setHorizon(val === 'all' ? 'all' : (Number(val) as 7 | 14 | 30))
            }
            options={[
              { id: '7', label: tx('7 Hari', '7D') },
              { id: '14', label: tx('14 Hari', '14D') },
              { id: '30', label: tx('30 Hari', '30D') },
              { id: 'all', label: tx('Semua', 'All') },
            ]}
          />
          <SegmentedTabs
            layoutId="cashflow-drawer-kind"
            value={kindFilter}
            onChange={setKindFilter}
            options={[
              { id: 'all', label: tx('Semua', 'All') },
              { id: 'deliveries', label: tx('Kiriman', 'Shipments') },
              { id: 'orders', label: tx('Pesanan', 'Orders') },
              { id: 'cash', label: tx('Arus Kas', 'Cash Flow') },
            ]}
          />
        </div>

        {filteredEvents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {tx(
              'Tidak ada item jadwal atau arus kas yang cocok dengan filter ini.',
              'No schedule or cash flow items match this filter.'
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {filteredEvents.map(renderEventRow)}
          </div>
        )}
      </SlideOverDrawer>
    </>
  );
}
