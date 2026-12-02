import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  Inbox,
  PackageCheck,
  Pin,
  ShoppingBag,
  StickyNote,
  Store,
  Truck,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';
import { type DailyRecapReport } from '../lib/accounting.ts';
import { getNoteCategoryLabelLocalized } from '../lib/i18n.ts';
import {
  canSellShopListingOnDate,
  getEarliestShopSaleDate,
  type ShopDisplayPcRecord,
} from '../lib/shopDisplay.ts';
import { useLanguage } from './LanguageContext.tsx';
import { Modal } from './Modal.tsx';
import { AnimatedBar, AnimatedNumber, IOS_EASE, MarqueeText, StaggerCard, UrgentPulseDot } from './MotionPrimitives.tsx';
import type { NavTab } from './Sidebar.tsx';

interface DailyRecapModalProps {
  open: boolean;
  onClose: () => void;
  report: DailyRecapReport | null;
  currencySymbol: string;
  shopListings?: ShopDisplayPcRecord[];
  currentCashBalance?: number;
  onSellMultipleShopListings?: (
    items: Array<{ listingId: number; listingPrice?: number }>,
    saleDate: string
  ) => Promise<void>;
  onNavigate: (tab: NavTab) => void;
}

export function DailyRecapModal({
  open,
  onClose,
  report,
  currencySymbol: sym,
  shopListings,
  currentCashBalance,
  onSellMultipleShopListings,
  onNavigate,
}: DailyRecapModalProps) {
  const prefersReduced = useReducedMotion();
  const { lang, tx, formatDate, formatMoney } = useLanguage();
  const [selectedShopIds, setSelectedShopIds] = useState<number[]>([]);
  const [priceDrafts, setPriceDrafts] = useState<Record<number, string>>({});
  const [sellingShopBusy, setSellingShopBusy] = useState(false);
  const [shopSaleError, setShopSaleError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedShopIds([]);
    setPriceDrafts({});
    setShopSaleError(null);
  }, [open, report?.nextDate, report?.closedDate]);

  if (!report) return null;

  const liveCashBalance = currentCashBalance ?? report.endingBalance.kas;
  const activeShopListings = Array.isArray(shopListings)
    ? [...shopListings]
        .filter((s) => s.status === 'listed')
        .sort((a, b) => a.listedDate.localeCompare(b.listedDate) || a.id - b.id)
    : [];
  const activeShopValue = activeShopListings.reduce(
    (sum, item) => sum + Math.max(0, item.listingPrice),
    0
  );
  const soldOnTargetDate = Array.isArray(shopListings)
    ? shopListings.filter(
        (s) =>
          s.status === 'sold' &&
          (s.saleDate === report.nextDate ||
            (report.isTransition && s.saleDate === report.closedDate))
      )
    : report.shopDisplay.newlySoldItems;
  const displayShopCount =
    shopListings !== undefined ? activeShopListings.length : report.shopDisplay.activeCount;
  const displayShopValue =
    shopListings !== undefined ? activeShopValue : report.shopDisplay.activeListingValue;
  const eligibleOnNextDate = activeShopListings.filter((item) =>
    canSellShopListingOnDate(item, report.nextDate)
  );

  const staggerSection = (delay: number) =>
    prefersReduced
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.24, delay, ease: IOS_EASE },
        };

  const formatSigned = (val: number) => {
    if (val > 0) return `+${formatMoney(val, sym)}`;
    if (val < 0) return `-${formatMoney(Math.abs(val), sym)}`;
    return formatMoney(0, sym);
  };

  const handleJump = (tab: NavTab) => {
    onClose();
    onNavigate(tab);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        report.isTransition
          ? tx('Rekap Harian & Pergantian Hari', 'Daily Recap & Day Transition')
          : tx('Rekap Aktivitas Hari Ini', "Today's Activity Recap")
      }
      subtitle={
        report.isTransition
          ? `${tx('Tutup buku', 'Closed')} ${formatDate(report.closedDate, true)} → ${tx('Mulai', 'Opened')} ${formatDate(report.nextDate, true)}${
              report.skippedWeekendDates.length > 0
                ? tx(
                    ' · Sabtu & Minggu bengkel tutup dilewati',
                    ' · Weekend closed days skipped'
                  )
                : ''
            }`
          : `${tx(
              'Ringkasan transaksi, arus kas, dan prioritas per',
              'Summary of transactions, cash flow, and priorities as of'
            )} ${formatDate(report.closedDate, true)}`
      }
      icon={<CalendarCheck2 className="h-4 w-4" />}
      tone="sky"
      size="2xl"
      titleId="daily-recap-modal-title"
      closeAriaLabel={tx('Tutup rekap harian', 'Close daily recap')}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleJump('orders')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <Inbox className="h-3.5 w-3.5 text-sky-500" />
              <span>{tx('Pesanan', 'Orders')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleJump('kebutuhan')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <ClipboardList className="h-3.5 w-3.5 text-amber-500" />
              <span>{tx('Kebutuhan Komponen', 'Component Needs')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleJump('catatan')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <StickyNote className="h-3.5 w-3.5 text-violet-500" />
              <span>{tx('Catatan', 'Notes')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors"
          >
            {report.isTransition
              ? tx('Lanjutkan Hari Baru', 'Continue to New Day')
              : tx('Tutup Rekap', 'Close Recap')}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Top 4 KPI Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StaggerCard index={0} hoverLift={false} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {report.isTransition
                ? tx(
                    `Pendapatan (${formatDate(report.closedDate, false)})`,
                    `Revenue (${formatDate(report.closedDate, false)})`
                  )
                : tx('Pendapatan Hari Ini', "Today's Revenue")}
            </p>
            <p className="font-num mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
              <AnimatedNumber
                value={report.dayIncome.totalPendapatan}
                formatter={(n) => formatMoney(Math.round(n), sym)}
              />
            </p>
            <p
              className={`font-num mt-0.5 text-[11px] font-semibold ${
                report.dayIncome.labaBersih >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {tx('Laba Bersih', 'Net Income')} {formatSigned(report.dayIncome.labaBersih)}
            </p>
          </StaggerCard>

          <StaggerCard index={1} hoverLift={false} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <ArrowDownLeft className="h-3 w-3 text-emerald-500" />
              <span>{tx('Kas Masuk', 'Cash Inflow')}</span>
            </p>
            <p className="font-num mt-1 text-lg font-bold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber
                value={report.totalKasMasukClosedDate}
                formatter={(n) => formatMoney(Math.round(n), sym)}
              />
            </p>
            <p className="font-num mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {report.dayTransactionsCount} {tx('transaksi hari itu', 'transactions recorded')}
            </p>
          </StaggerCard>

          <StaggerCard index={2} hoverLift={false} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <ArrowUpRight className="h-3 w-3 text-rose-500" />
              <span>{tx('Kas Keluar', 'Cash Outflow')}</span>
            </p>
            <p className="font-num mt-1 text-lg font-bold text-rose-600 dark:text-rose-400">
              <AnimatedNumber
                value={report.totalKasKeluarClosedDate}
                formatter={(n) => formatMoney(Math.round(n), sym)}
              />
            </p>
            <p
              className={`font-num mt-0.5 text-[11px] font-semibold ${
                report.netArusKasClosedDate >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {tx('Arus Kas Bersih', 'Net Cash Flow')} {formatSigned(report.netArusKasClosedDate)}
            </p>
          </StaggerCard>

          <StaggerCard index={3} hoverLift={false} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {tx('Saldo Kas Terkini', 'Current Cash Balance')}
            </p>
            <p className="font-num mt-1 text-lg font-bold text-sky-600 dark:text-sky-400">
              <AnimatedNumber
                value={liveCashBalance}
                formatter={(n) => formatMoney(Math.round(n), sym)}
              />
            </p>
            <p className="font-num mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {tx('Persediaan', 'Inventory')} {formatMoney(report.endingBalance.persediaanTotal, sym)}
            </p>
          </StaggerCard>
        </div>

        {/* Visual Cash Flow Comparison */}
        {(() => {
          const maxCashFlow = Math.max(
            report.totalKasMasukClosedDate,
            report.totalKasKeluarClosedDate,
            1
          );
          const inPct = Math.round((report.totalKasMasukClosedDate / maxCashFlow) * 100);
          const outPct = Math.round((report.totalKasKeluarClosedDate / maxCashFlow) * 100);
          return (
            <motion.div {...staggerSection(0.1)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B111D]/80 px-4 py-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>{tx('Perbandingan Arus Kas Harian', 'Daily Cash Flow Comparison')}</span>
                <span className="font-num text-slate-500 dark:text-slate-400">
                  {tx('Bersih', 'Net')} {formatSigned(report.netArusKasClosedDate)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      {tx('Kas Masuk', 'Cash Inflow')}
                    </span>
                    <span className="font-num font-semibold text-slate-800 dark:text-slate-200">
                      {formatMoney(report.totalKasMasukClosedDate, sym)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <AnimatedBar percent={inPct} barClassName="bg-emerald-500" />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                      {tx('Kas Keluar', 'Cash Outflow')}
                    </span>
                    <span className="font-num font-semibold text-slate-800 dark:text-slate-200">
                      {formatMoney(report.totalKasKeluarClosedDate, sym)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <AnimatedBar percent={outPct} barClassName="bg-rose-500" />
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })()}

        {/* Income vs Expenses Breakdown */}
        <motion.div {...staggerSection(0.16)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Revenue & Cash In */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80 pb-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                {tx('Rekap Pemasukan & Penjualan', 'Revenue & Sales Summary')}
              </h4>
              <span className="font-num text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                {formatDate(report.closedDate)}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Pendapatan Jasa Servis', 'Service Revenue')} ({report.pendapatanJasa.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.pendapatanJasa.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Penjualan PC Rakitan (Tunai)', 'Custom PC Sales (Cash)')} ({report.penjualanRakitan.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.penjualanRakitan.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Penjualan PC Bekas (Tunai)', 'Used PC Sales (Cash)')} ({report.penjualanPcBekas.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.penjualanPcBekas.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Penjualan Komponen Eceran', 'Retail Part Sales')} ({report.penjualanPart.units} {tx('unit', 'units')} · {report.penjualanPart.count} {tx('transaksi', 'tx')})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.penjualanPart.amount, sym)}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1 text-xs">
              <div className="flex items-center justify-between font-semibold">
                <span className="text-slate-700 dark:text-slate-200">
                  {tx('Total Pendapatan', 'Total Revenue')}
                </span>
                <span className="font-num text-slate-900 dark:text-slate-100">
                  {formatMoney(report.dayIncome.totalPendapatan, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between font-bold">
                <span className="text-emerald-700 dark:text-emerald-400">
                  {tx('Total Kas Masuk', 'Total Cash Inflow')}
                </span>
                <span className="font-num text-emerald-700 dark:text-emerald-400">
                  {formatMoney(report.totalKasMasukClosedDate, sym)}
                </span>
              </div>
            </div>
          </div>

          {/* Expenses & COGS */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80 pb-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                {tx('Rekap Pengeluaran & HPP', 'Expenses & COGS Summary')}
              </h4>
              <span className="font-num text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                {formatDate(report.closedDate)}
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Pembelian Komponen Stok', 'Stock Part Purchases')} ({report.pembelianPartClosedDate.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.pembelianPartClosedDate.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Pembelian PC Bekas', 'Used PC Purchases')} ({report.pembelianPcBekas.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.pembelianPcBekas.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Pembelian Peralatan', 'Equipment Purchases')} ({report.pembelianPeralatan.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.pembelianPeralatan.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Biaya Ongkos Kirim', 'Shipping Expense')} ({report.biayaOngkir.count})
                </span>
                <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(report.biayaOngkir.amount, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('HPP Komponen & Unit Terjual', 'COGS (Parts & Units Sold)')} ({report.pemakaianPartClosedDate.units} {tx('unit', 'units')})
                </span>
                <span className="font-num font-semibold text-slate-700 dark:text-slate-200">
                  {formatMoney(report.dayIncome.hpp, sym)}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1 text-xs">
              <div className="flex items-center justify-between font-bold">
                <span className="text-rose-700 dark:text-rose-400">
                  {tx('Total Kas Keluar', 'Total Cash Outflow')}
                </span>
                <span className="font-num text-rose-700 dark:text-rose-400">
                  {formatMoney(report.totalKasKeluarClosedDate, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between font-semibold">
                <span className="text-slate-700 dark:text-slate-200">
                  {tx('Laba Kotor Hari Itu', 'Gross Profit')}
                </span>
                <span className="font-num text-slate-900 dark:text-slate-100">
                  {formatMoney(report.dayIncome.labaKotor, sym)}
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Arrived Next Day Deliveries */}
        {(report.arrivedDeliveries.length > 0 || report.inTransitRemainingCount > 0) && (
          <motion.div {...staggerSection(0.2)} className="rounded-xl border border-sky-500/30 bg-sky-500/[0.04] p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-700 dark:text-sky-300">
                <PackageCheck className="h-4 w-4 shrink-0" />
                <span>
                  {report.arrivedDeliveries.length > 0
                    ? `${report.arrivedDeliveries.length} ${tx('Paket Next Day Tiba & Masuk Persediaan', 'Next-Day Deliveries Received into Inventory')}`
                    : tx('Pengiriman Next Day dalam Perjalanan', 'Next-Day Deliveries In Transit')}
                </span>
              </div>
              {report.arrivedDeliveries.length > 0 && (
                <span className="font-num text-xs font-bold text-sky-700 dark:text-sky-300">
                  +{report.arrivedDeliveriesTotalUnits} {tx('unit', 'units')} · {tx('Beban Kas', 'Cash Outflow')}{' '}
                  {formatMoney(report.arrivedDeliveriesTotalCost, sym)}
                </span>
              )}
            </div>

            {report.arrivedDeliveries.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {report.arrivedDeliveries.map((del) => (
                  <li key={del.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {tx('Pesanan', 'Order')} {formatDate(del.orderDate)}:{' '}
                      {del.items.map((it) => `${it.partName} (${it.qty}x)`).join(', ')}
                    </span>
                    <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(del.totalCost, sym)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {report.inTransitRemainingCount > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Truck className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span>
                  {tx('Masih terdapat', 'There are')}{' '}
                  <strong className="font-num">{report.inTransitRemainingCount}</strong>{' '}
                  {tx(
                    'pengiriman Next Day yang dijadwalkan tiba pada hari berikutnya.',
                    'Next-Day deliveries scheduled to arrive next business day.'
                  )}
                </span>
              </p>
            )}
          </motion.div>
        )}

        {/* Shop Display (Etalase) Multi-PC Cash Sale & Active Inventory */}
        {(soldOnTargetDate.length > 0 || displayShopCount > 0) && (
          <motion.div
            {...staggerSection(0.22)}
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <Store className="h-4 w-4 shrink-0" />
                <span>
                  {activeShopListings.length > 0
                    ? tx(
                        `Etalase Toko — Catat Terjual Tunai (${formatDate(report.nextDate)})`,
                        `Shop Display — Record Cash Sales (${formatDate(report.nextDate)})`
                      )
                    : tx(
                        'Penjualan Tunai Pajangan Toko (Etalase)',
                        'Shop Display Cash Sales Recorded'
                      )}
                </span>
              </div>
              <span className="font-num text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tx('Di etalase:', 'On display:')}{' '}
                <strong>{displayShopCount}</strong> unit ({formatMoney(displayShopValue, sym)})
              </span>
            </div>

            {soldOnTargetDate.length > 0 && (
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 rounded-lg border border-emerald-500/20 bg-emerald-500/8 px-3 py-2">
                {soldOnTargetDate.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {item.name} ·{' '}
                      <span className="text-slate-500 dark:text-slate-400">
                        {item.sourceType === 'rakit'
                          ? tx('PC Rakitan', 'Custom Build')
                          : tx('PC Rekondisi', 'Refurbished PC')}{' '}
                        · {tx('Cash diterima', 'Cash received')} {formatDate(item.saleDate || report.nextDate)}
                      </span>
                    </span>
                    <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                      +{formatMoney(item.listingPrice, sym)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {activeShopListings.length > 0 && (
              <div className="space-y-2">
                {eligibleOnNextDate.length > 1 && onSellMultipleShopListings && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 dark:text-slate-300">
                      {tx(
                        'Centang 1 atau lebih PC yang terjual tunai hari ini:',
                        'Select 1 or more PCs sold for cash today:'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedShopIds.length === eligibleOnNextDate.length) {
                          setSelectedShopIds([]);
                        } else {
                          setSelectedShopIds(eligibleOnNextDate.map((it) => it.id));
                        }
                      }}
                      className="font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      {selectedShopIds.length === eligibleOnNextDate.length
                        ? tx('Batal Pilih Semua', 'Deselect All')
                        : tx(
                            `Pilih Semua Siap Terjual (${eligibleOnNextDate.length})`,
                            `Select All Eligible (${eligibleOnNextDate.length})`
                          )}
                    </button>
                  </div>
                )}

                <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0B111D]/80">
                  {activeShopListings.map((item) => {
                    const isEligible = canSellShopListingOnDate(item, report.nextDate);
                    const isChecked = selectedShopIds.includes(item.id);
                    const draftPrice = priceDrafts[item.id] ?? String(item.listingPrice);
                    const earliestSale = getEarliestShopSaleDate(item.listedDate);

                    return (
                      <div
                        key={item.id}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <label
                          className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                            isEligible ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!isEligible || !onSellMultipleShopListings || sellingShopBusy}
                            checked={isChecked}
                            onChange={(e) => {
                              setShopSaleError(null);
                              if (e.target.checked) {
                                setSelectedShopIds((prev) =>
                                  prev.includes(item.id) ? prev : [...prev, item.id]
                                );
                              } else {
                                setSelectedShopIds((prev) => prev.filter((id) => id !== item.id));
                              }
                            }}
                            aria-label={tx(`Pilih ${item.name} terjual tunai`, `Select ${item.name} cash sale`)}
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={item.name}>
                              {item.name}
                            </p>
                            <p className="text-[11px] font-num text-slate-500 dark:text-slate-400 truncate">
                              {item.sourceType === 'rakit'
                                ? tx('PC Rakitan', 'Custom Build')
                                : tx('PC Rekondisi', 'Refurbished PC')}{' '}
                              · {tx('Dipajang', 'Listed')} {formatDate(item.listedDate)} ·{' '}
                              {isEligible ? (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  {tx('Siap terjual tunai', 'Eligible for sale')}
                                </span>
                              ) : (
                                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                  {tx(`Mulai ${formatDate(earliestSale)}`, `From ${formatDate(earliestSale)}`)}
                                </span>
                              )}
                            </p>
                          </div>
                        </label>

                        <div className="flex items-center gap-2 shrink-0">
                          {isEligible && onSellMultipleShopListings ? (
                            <input
                              type="number"
                              min="1"
                              value={draftPrice}
                              disabled={sellingShopBusy}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              aria-label={tx(`Harga jual ${item.name}`, `Sale price ${item.name}`)}
                              className="font-num w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2 py-1 text-right text-xs font-bold text-slate-900 dark:text-slate-100"
                            />
                          ) : (
                            <span className="font-num font-bold text-amber-600 dark:text-amber-400">
                              {formatMoney(item.listingPrice, sym)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {shopSaleError && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {shopSaleError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 flex-1 min-w-[200px]">
                    {tx(
                      'Jika belum terjual, biarkan tidak tercentang agar tetap di etalase hingga terjual di hari esoknya.',
                      'Leave unsold units unchecked so they stay on Shop Display until sold on a future day.'
                    )}
                  </p>
                  {onSellMultipleShopListings && eligibleOnNextDate.length > 0 && (
                    <button
                      type="button"
                      disabled={selectedShopIds.length === 0 || sellingShopBusy}
                      onClick={async () => {
                        const batch = selectedShopIds
                          .map((id) => {
                            const orig = activeShopListings.find((l) => l.id === id);
                            if (!orig) return null;
                            const parsed = Math.round(
                              Number(priceDrafts[id] ?? orig.listingPrice) || 0
                            );
                            if (parsed <= 0) return null;
                            return { listingId: id, listingPrice: parsed };
                          })
                          .filter((x): x is { listingId: number; listingPrice: number } => Boolean(x));
                        if (batch.length === 0) {
                          setShopSaleError(
                            tx(
                              'Masukkan harga jual yang valid (> 0).',
                              'Enter a valid selling price (> 0).'
                            )
                          );
                          return;
                        }
                        setSellingShopBusy(true);
                        setShopSaleError(null);
                        try {
                          await onSellMultipleShopListings(batch, report.nextDate);
                          setSelectedShopIds([]);
                        } catch (err: any) {
                          setShopSaleError(err?.message || 'Gagal mencatat penjualan.');
                        } finally {
                          setSellingShopBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold whitespace-nowrap shadow-xs"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      <span>
                        {sellingShopBusy
                          ? tx('Mencatat...', 'Recording...')
                          : selectedShopIds.length > 0
                            ? tx(
                                `Catat Terjual Tunai (${selectedShopIds.length} unit)`,
                                `Record Cash Sale (${selectedShopIds.length})`
                              )
                            : tx('Catat Terjual Tunai', 'Record Cash Sale')}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* Operational Highlights Grid */}
        <motion.div {...staggerSection(0.24)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Orders & Deadlines */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0 flex-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span className="truncate" title={`${tx('Prioritas Pesanan', 'Priority Orders')} (${formatDate(report.nextDate)})`}>
                  {tx('Prioritas Pesanan', 'Priority Orders')} ({formatDate(report.nextDate)})
                </span>
              </h4>
              <span className="font-num text-[11px] text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                {report.activeOrdersCount} {tx('aktif', 'active')} · {report.completedOrdersClosedDate.length}{' '}
                {tx('selesai', 'completed')}
              </span>
            </div>

            {report.urgentOrders.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>
                  {tx(
                    'Tidak ada pesanan mendesak atau melewati tenggat waktu.',
                    'No urgent or overdue orders.'
                  )}
                </span>
              </p>
            ) : (
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
                {report.urgentOrders.slice(0, 4).map(({ order, deadlineStatus }) => (
                  <li key={order.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200" title={`#${order.id} ${order.customerName}`}>
                      #{order.id} {order.customerName}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-num font-semibold shrink-0 ${
                        deadlineStatus.urgency === 'overdue' || deadlineStatus.urgency === 'today'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {(deadlineStatus.urgency === 'overdue' || deadlineStatus.urgency === 'today') && (
                        <UrgentPulseDot tone="rose" />
                      )}
                      <span>{deadlineStatus.label}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Component Shortfalls */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <ClipboardList className="h-3.5 w-3.5 text-sky-500" />
                  <span>{tx('Kekurangan Komponen', 'Component Shortfalls')}</span>
                </h4>
                <span className="font-num text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0 whitespace-nowrap">
                  {report.shortParts.shortPartsCount} {tx('komponen', 'parts')} ({report.shortParts.totalShortfallUnits}{' '}
                  {tx('unit', 'units')})
                </span>
              </div>
              {report.shortParts.items.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tx('Seluruh kebutuhan komponen tercukupi stok.', 'All component needs are covered by current stock.')}
                </p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {report.shortParts.items.slice(0, 3).map((sp) => (
                    <li key={sp.partKey} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200" title={sp.partName}>
                        {sp.partName}
                      </span>
                      <span className="font-num text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                        {tx('Kurang', 'Short')} {sp.shortfall}x
                        {sp.remainingToOrder < sp.shortfall
                          ? ` (${sp.remainingToOrder} ${tx('perlu dibeli', 'to order')})`
                          : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5 text-emerald-500" />
                <span>
                  {tx('Pajangan Toko (Etalase)', 'Shop Display Inventory')} ({report.shopDisplay.activeCount})
                </span>
              </span>
              <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                {formatMoney(report.shopDisplay.activeListingValue, sym)}
              </span>
            </div>
          </div>
        </motion.div>

        {/* Active Notes Reminder Preview */}
        <motion.div {...staggerSection(0.28)} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <StickyNote className="h-3.5 w-3.5 text-violet-500" />
              <span>
                {tx('Catatan & Pengingat Aktif', 'Active Notes & Reminders')} ({report.activeNotes.totalActiveCount})
              </span>
            </h4>
            <button
              type="button"
              onClick={() => handleJump('catatan')}
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
            >
              {tx('Kelola Catatan', 'Manage Notes')}
            </button>
          </div>

          {report.activeNotes.items.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tx(
                'Belum ada catatan aktif. Tambahkan memo atau pengingat penting di menu Catatan.',
                'No active notes yet. Add a memo or reminder in Workshop Notes.'
              )}
            </p>
          ) : (
            <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
              {report.activeNotes.items.slice(0, 3).map((note) => (
                <li key={note.id} className="py-1.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
                      {note.isPinned && <Pin className="h-3 w-3 text-amber-500 shrink-0" />}
                      <MarqueeText className="flex-1">{note.title}</MarqueeText>
                    </div>
                    {note.content && note.content !== note.title && (
                      <MarqueeText as="p" className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {note.content}
                      </MarqueeText>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                    {getNoteCategoryLabelLocalized(note.category, lang)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      </div>
    </Modal>
  );
}
