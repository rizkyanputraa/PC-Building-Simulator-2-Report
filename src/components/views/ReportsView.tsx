import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart2,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  Download,
  FileDown,
  Info,
  Lock,
  Printer,
  Scale,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  computeBalanceSheet,
  computeComparativeDelta,
  computeComparativeStatements,
  computeFinancialRatios,
  computeIncomeStatement,
  computeRevenueProfitability,
  type ComparativeDeltaMetric,
  type ComparisonGranularity,
  type FinancialRatioCategory,
  type FinancialRatioStatus,
} from '../../lib/accounting.ts';
import {
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  addDaysISO,
} from '../../lib/constants.ts';
import {
  buildComparativeStatementsCsv,
  buildSingleStatementsCsv,
  sanitizeFileSlug,
  triggerBlobDownload,
} from '../../lib/exportBackup.ts';
import {
  getComparisonGranularityLabel,
  getOverallHealthLabel,
  getRatioCategoryLabel,
  localizeComparativePeriodColumn,
  localizeFinancialRatiosAnalysis,
  localizeRevenueProfitabilityRow,
} from '../../lib/i18n.ts';
import {
  buildComparativeStatementsPdfDoc,
  buildFinancialRatiosPdfDoc,
  buildSingleStatementsPdfDoc,
} from '../../lib/pdfReport.ts';
import type { WorkshopState } from '../../lib/seedData.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import { AnimatePresence, motion } from 'motion/react';
import { CashFlowSchedulePanel } from '../CashFlowSchedulePanel.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import {
  AnimatedBar,
  AnimatedNumber,
  IOS_EASE,
  MarqueeText,
  ProgressRingSvg,
  SegmentedTabs,
  StaggerCard,
  SurfaceCard,
  ValueFlashHighlight,
} from '../MotionPrimitives.tsx';

export type ReportsSection = 'statements' | 'comparison' | 'ratios' | 'cashflow';

interface ReportsViewProps {
  state: WorkshopState;
  activeSection?: ReportsSection;
  onChangeSection?: (section: ReportsSection) => void;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

type PeriodMode = 'harian' | 'mingguan' | 'bulanan' | 'tahunan' | 'kustom';
type RatioFilterCategory = 'all' | FinancialRatioCategory;
type ComparisonFocus = 'all' | 'income' | 'balance';

export function ReportsView({
  state,
  activeSection,
  onChangeSection,
  onNotify,
}: ReportsViewProps) {
  const { lang, tx, formatDate, formatMoney } = useLanguage();
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const sym = state.settings.currencySymbol;
  const [internalSection, setInternalSection] = useState<ReportsSection>('statements');
  const section = activeSection ?? internalSection;
  const setSection = (next: ReportsSection) => {
    setInternalSection(next);
    onChangeSection?.(next);
  };

  const [ratioCategory, setRatioCategory] = useState<RatioFilterCategory>('all');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('bulanan');
  const [customStart, setCustomStart] = useState(addDaysISO(today, -29));
  const [customEnd, setCustomEnd] = useState(today);
  const [showInvBreakdown, setShowInvBreakdown] = useState(true);

  const [granularity, setGranularity] = useState<ComparisonGranularity>('month_to_month');
  const [periodCount, setPeriodCount] = useState<3 | 4>(4);
  const [anchorDate, setAnchorDate] = useState(today);
  const [compFocus, setCompFocus] = useState<ComparisonFocus>('all');

  useEffect(() => {
    setCustomStart(addDaysISO(today, -29));
    setCustomEnd(today);
    setAnchorDate(today);
  }, [today]);

  const { startDate, endDate } = useMemo(() => {
    if (periodMode === 'harian') return { startDate: today, endDate: today };
    if (periodMode === 'mingguan') return { startDate: addDaysISO(today, -6), endDate: today };
    if (periodMode === 'bulanan') return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
    if (periodMode === 'tahunan') return { startDate: `${today.slice(0, 4)}-01-01`, endDate: today };
    return customStart <= customEnd
      ? { startDate: customStart, endDate: customEnd }
      : { startDate: customEnd, endDate: customStart };
  }, [periodMode, customStart, customEnd, today]);

  const balanceSheet = useMemo(
    () => computeBalanceSheet(state.transactions, endDate),
    [state.transactions, endDate]
  );

  const incomeStatement = useMemo(
    () => computeIncomeStatement(state.transactions, startDate, endDate),
    [state.transactions, startDate, endDate]
  );

  const profitability = useMemo(
    () => computeRevenueProfitability(state.transactions, startDate, endDate),
    [state.transactions, startDate, endDate]
  );

  const localizedProfitabilityRows = useMemo(
    () => profitability.rows.map((row) => localizeRevenueProfitabilityRow(row, lang)),
    [profitability.rows, lang]
  );

  const rawComparativeReport = useMemo(
    () =>
      computeComparativeStatements(
        state.transactions,
        granularity,
        anchorDate || today,
        periodCount
      ),
    [state.transactions, granularity, anchorDate, today, periodCount]
  );

  const comparativeReport = useMemo(
    () => ({
      ...rawComparativeReport,
      columns: rawComparativeReport.columns.map((col) => ({
        ...col,
        period: localizeComparativePeriodColumn(col.period, granularity, lang),
      })),
    }),
    [rawComparativeReport, granularity, lang]
  );

  const rawRatioAnalysis = useMemo(
    () =>
      computeFinancialRatios({
        transactions: state.transactions,
        parts: state.parts,
        startDate,
        endDate,
      }),
    [state.transactions, state.parts, startDate, endDate]
  );

  const ratioAnalysis = useMemo(
    () => localizeFinancialRatiosAnalysis(rawRatioAnalysis, lang),
    [rawRatioAnalysis, lang]
  );

  const filteredRatios = useMemo(
    () =>
      ratioCategory === 'all'
        ? ratioAnalysis.ratios
        : ratioAnalysis.ratios.filter((r) => r.category === ratioCategory),
    [ratioAnalysis.ratios, ratioCategory]
  );

  const activeInventoryCats = PART_CATEGORIES.filter(
    (cat) => (balanceSheet.persediaanByCategory[cat] ?? 0) !== 0
  );

  const netMarginPct =
    incomeStatement.totalPendapatan > 0
      ? Math.round((incomeStatement.labaBersih / incomeStatement.totalPendapatan) * 100)
      : 0;

  const granularityText = getComparisonGranularityLabel(granularity, lang);
  const overallHealthText = getOverallHealthLabel(ratioAnalysis.overallStatus, lang);

  const getStatusStyle = (status: FinancialRatioStatus) => {
    if (status === 'healthy') {
      return {
        text: 'text-emerald-700 dark:text-emerald-300',
        badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
        bar: 'bg-gradient-to-r from-emerald-500 to-teal-500',
        cardTint: 'surface-tint-emerald',
        Icon: CheckCircle2,
      };
    }
    if (status === 'warning') {
      return {
        text: 'text-amber-700 dark:text-amber-300',
        badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25',
        bar: 'bg-gradient-to-r from-amber-500 to-orange-500',
        cardTint: 'surface-tint-amber',
        Icon: AlertTriangle,
      };
    }
    if (status === 'critical') {
      return {
        text: 'text-rose-700 dark:text-rose-300',
        badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25',
        bar: 'bg-gradient-to-r from-rose-500 to-pink-500',
        cardTint: 'surface-tint-rose',
        Icon: ShieldAlert,
      };
    }
    return {
      text: 'text-sky-700 dark:text-sky-300',
      badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25',
      bar: 'bg-gradient-to-r from-sky-500 to-indigo-500',
      cardTint: 'surface-tint-sky',
      Icon: Info,
    };
  };

  const renderDeltaBadge = (
    metric: ComparativeDeltaMetric,
    invertExpense = false
  ) => {
    if (metric.delta === 0) {
      return (
        <span className="font-num text-xs text-slate-400 dark:text-slate-500">
          {tx('Tetap (0%)', 'Flat (0%)')}
        </span>
      );
    }
    const isPositive = metric.delta > 0;
    const isFavorable = invertExpense ? !isPositive : isPositive;
    const sign = isPositive ? '+' : '';
    const pctText =
      metric.deltaPercent !== null
        ? ` (${sign}${metric.deltaPercent}%)`
        : tx(' (Baru)', ' (New)');
    return (
      <span
        className={`inline-flex items-center justify-end gap-1 font-num text-xs font-semibold ${
          isFavorable
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-rose-600 dark:text-rose-400'
        }`}
      >
        {isPositive ? (
          <TrendingUp className="h-3 w-3 shrink-0" />
        ) : (
          <TrendingDown className="h-3 w-3 shrink-0" />
        )}
        <span>
          {sign}
          {formatMoney(metric.delta, sym)}
          {pctText}
        </span>
      </span>
    );
  };

  const currentCompCol = comparativeReport.columns[comparativeReport.columns.length - 1];
  const prevCompCol =
    comparativeReport.columns[comparativeReport.columns.length - 2] || currentCompCol;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {section === 'cashflow'
              ? tx('Kalender Pengiriman & Proyeksi Arus Kas', 'Delivery Schedule & Cash Flow')
              : section === 'ratios'
                ? tx('Analisis Rasio Keuangan', 'Financial Ratio Analysis')
                : section === 'comparison'
                  ? tx('Perbandingan Laporan Keuangan', 'Comparative Financial Statements')
                  : tx('Laporan Keuangan', 'Financial Statements')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {section === 'cashflow' ? (
              tx(
                'Pantau proyeksi saldo kas bersih berdasarkan nilai etalase toko, komitmen keranjang, kebutuhan komponen, dan jadwal pengiriman.',
                'Track net cash runway across shop display inventory, purchase cart commitments, net part shortfalls, and delivery schedules.'
              )
            ) : section === 'comparison' ? (
              <>
                {tx(
                  'Bandingkan Laporan Laba Rugi (tutup buku setiap pergantian tahun) & Neraca (saldo berkesinambungan lintas tahun) dalam mode ',
                  'Compare Income Statements (closed annually) & Balance Sheets (continuous cross-year balances) in '
                )}
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {granularityText}
                </span>
                {tx('.', ' mode.')}
              </>
            ) : (
              <>
                {tx('Posisi neraca per ', 'Balance Sheet position as of ')}
                <span className="font-num font-medium">{endDate}</span> ·{' '}
                {tx('Periode analisis ', 'Analysis period ')}
                <span className="font-num font-medium">
                  {startDate} {tx('s/d', 'to')} {endDate}
                </span>
                .
              </>
            )}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            layoutId="reports-section-tabs"
            value={section}
            onChange={setSection}
            options={[
              { id: 'statements', label: tx('Neraca & Laba Rugi', 'Statements') },
              { id: 'comparison', label: tx('Perbandingan Periode', 'Period Comparison') },
              { id: 'ratios', label: tx('Analisis Rasio', 'Ratio Analysis') },
              { id: 'cashflow', label: tx('Jadwal & Arus Kas', 'Cash Flow & Schedule') },
            ]}
          />
          {section !== 'comparison' && section !== 'cashflow' && (
            <>
              <SegmentedTabs
                layoutId="reports-period-tabs"
                value={periodMode}
                onChange={setPeriodMode}
                options={[
                  { id: 'harian', label: tx('Harian', 'Daily') },
                  { id: 'mingguan', label: tx('Mingguan', 'Weekly') },
                  { id: 'bulanan', label: tx('Bulanan', 'Monthly') },
                  { id: 'tahunan', label: tx('Tahunan', 'Annual') },
                  { id: 'kustom', label: tx('Kustom', 'Custom') },
                ]}
              />
              {periodMode === 'kustom' && (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    aria-label={tx('Tanggal mulai kustom', 'Custom start date')}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs"
                  />
                  <span className="text-xs text-slate-400">{tx('s/d', 'to')}</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    aria-label={tx('Tanggal akhir kustom', 'Custom end date')}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs"
                  />
                </div>
              )}
            </>
          )}
          {section !== 'cashflow' && (
            <>
              <button
                type="button"
                onClick={() => {
                  const slug = sanitizeFileSlug(state.settings.shopName);
                  if (section === 'comparison') {
                    const csv = buildComparativeStatementsCsv(comparativeReport, sym, lang);
                    triggerBlobDownload(
                      lang === 'en'
                        ? `comparative-statements-${granularity}-${slug}-${anchorDate || today}.csv`
                        : `laporan-komparatif-${granularity}-${slug}-${anchorDate || today}.csv`,
                      csv,
                      'text/csv;charset=utf-8;'
                    );
                    onNotify?.(
                      lang === 'en'
                        ? `Comparative Financial Statements (${granularityText}) exported to CSV.`
                        : `Perbandingan Laporan Keuangan (${granularityText}) berhasil diekspor ke CSV.`
                    );
                  } else {
                    const csv = buildSingleStatementsCsv(
                      balanceSheet,
                      incomeStatement,
                      startDate,
                      endDate,
                      sym,
                      lang
                    );
                    triggerBlobDownload(
                      lang === 'en'
                        ? `financial-statements-${slug}-${startDate}-to-${endDate}.csv`
                        : `laporan-keuangan-${slug}-${startDate}-sd-${endDate}.csv`,
                      csv,
                      'text/csv;charset=utf-8;'
                    );
                    onNotify?.(
                      tx(
                        'Laporan Neraca dan Laba Rugi berhasil diekspor ke CSV.',
                        'Balance Sheet and Income Statement exported to CSV.'
                      )
                    );
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
              >
                <Download className="h-4 w-4 text-emerald-500" />
                <span>{tx('Ekspor CSV', 'Export CSV')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const slug = sanitizeFileSlug(state.settings.shopName);
                  if (section === 'comparison') {
                    const doc = buildComparativeStatementsPdfDoc({
                      shopName: state.settings.shopName,
                      report: comparativeReport,
                      sym,
                      lang,
                    });
                    triggerBlobDownload(
                      lang === 'en'
                        ? `comparative-statements-${granularity}-${slug}-${anchorDate || today}.pdf`
                        : `laporan-komparatif-${granularity}-${slug}-${anchorDate || today}.pdf`,
                      doc.output('blob'),
                      'application/pdf'
                    );
                    onNotify?.(
                      lang === 'en'
                        ? `Comparative Financial Statements (${granularityText}) downloaded as PDF.`
                        : `Perbandingan Laporan Keuangan (${granularityText}) berhasil diunduh ke PDF.`
                    );
                  } else if (section === 'ratios') {
                    const doc = buildFinancialRatiosPdfDoc({
                      shopName: state.settings.shopName,
                      startDate,
                      endDate,
                      ratioReport: ratioAnalysis,
                      lang,
                    });
                    triggerBlobDownload(
                      lang === 'en'
                        ? `financial-ratios-${slug}-${startDate}-to-${endDate}.pdf`
                        : `rasio-keuangan-${slug}-${startDate}-sd-${endDate}.pdf`,
                      doc.output('blob'),
                      'application/pdf'
                    );
                    onNotify?.(
                      tx(
                        'Analisis Rasio Keuangan berhasil diunduh sebagai PDF.',
                        'Financial Ratio Analysis downloaded as PDF.'
                      )
                    );
                  } else {
                    const doc = buildSingleStatementsPdfDoc({
                      shopName: state.settings.shopName,
                      startDate,
                      endDate,
                      balanceSheet,
                      incomeStatement,
                      sym,
                      lang,
                    });
                    triggerBlobDownload(
                      lang === 'en'
                        ? `financial-statements-${slug}-${startDate}-to-${endDate}.pdf`
                        : `laporan-keuangan-${slug}-${startDate}-sd-${endDate}.pdf`,
                      doc.output('blob'),
                      'application/pdf'
                    );
                    onNotify?.(
                      tx(
                        'Laporan Neraca dan Laba Rugi berhasil diunduh sebagai PDF.',
                        'Balance Sheet and Income Statement downloaded as PDF.'
                      )
                    );
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/25 transition-all active:scale-95"
              >
                <FileDown className="h-4 w-4" />
                <span>{tx('Unduh PDF', 'Download PDF')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const inIframe = (() => {
                    try {
                      return window.self !== window.top;
                    } catch {
                      return true;
                    }
                  })();
                  if (inIframe) {
                    const slug = sanitizeFileSlug(state.settings.shopName);
                    const doc =
                      section === 'comparison'
                        ? buildComparativeStatementsPdfDoc({
                            shopName: state.settings.shopName,
                            report: comparativeReport,
                            sym,
                            lang,
                          })
                        : section === 'ratios'
                          ? buildFinancialRatiosPdfDoc({
                              shopName: state.settings.shopName,
                              startDate,
                              endDate,
                              ratioReport: ratioAnalysis,
                              lang,
                            })
                          : buildSingleStatementsPdfDoc({
                              shopName: state.settings.shopName,
                              startDate,
                              endDate,
                              balanceSheet,
                              incomeStatement,
                              sym,
                              lang,
                            });
                    const fname =
                      section === 'comparison'
                        ? lang === 'en'
                          ? `comparative-statements-${granularity}-${slug}-${anchorDate || today}.pdf`
                          : `laporan-komparatif-${granularity}-${slug}-${anchorDate || today}.pdf`
                        : section === 'ratios'
                          ? lang === 'en'
                            ? `financial-ratios-${slug}-${startDate}-to-${endDate}.pdf`
                            : `rasio-keuangan-${slug}-${startDate}-sd-${endDate}.pdf`
                          : lang === 'en'
                            ? `financial-statements-${slug}-${startDate}-to-${endDate}.pdf`
                            : `laporan-keuangan-${slug}-${startDate}-sd-${endDate}.pdf`;
                    triggerBlobDownload(fname, doc.output('blob'), 'application/pdf');
                    onNotify?.(
                      tx(
                        'Dialog cetak dibatasi pada jendela pratinjau sehingga berkas PDF langsung diunduh agar siap dicetak.',
                        'The system print dialog is restricted in preview frames, so a print-ready PDF was downloaded directly.'
                      ),
                      'info'
                    );
                    return;
                  }
                  window.print();
                }}
                title={tx(
                  'Cetak langsung atau unduh PDF siap cetak secara otomatis',
                  'Print directly or download print-ready PDF automatically'
                )}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
              >
                <Printer className="h-4 w-4" />
                <span>{tx('Cetak', 'Print')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4 Key Financial Highlights (hidden on Cash Flow tab which renders its own Runway KPIs) */}
      {section === 'cashflow' ? null : section === 'comparison' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StaggerCard
            index={0}
            className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5"
          >
            <MarqueeText as="p" className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Pendapatan', 'Revenue')} ({currentCompCol?.period.label})
            </MarqueeText>
            <p className="font-num mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight
                value={comparativeReport.highlights.totalPendapatan.current}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={comparativeReport.highlights.totalPendapatan.current}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <MarqueeText className="text-slate-500 dark:text-slate-400 flex-1">vs {prevCompCol?.period.label}</MarqueeText>
              {renderDeltaBadge(comparativeReport.highlights.totalPendapatan)}
            </div>
          </StaggerCard>

          <StaggerCard
            index={1}
            className={`surface-card ${comparativeReport.highlights.labaBersih.current >= 0 ? 'surface-tint-emerald' : 'surface-tint-rose'} surface-card-interactive rounded-2xl p-5`}
          >
            <MarqueeText as="p" className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Laba Bersih', 'Net Income')} ({currentCompCol?.period.label})
            </MarqueeText>
            <p
              className={`font-num mt-2 text-2xl font-extrabold ${
                comparativeReport.highlights.labaBersih.current >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              <ValueFlashHighlight
                value={comparativeReport.highlights.labaBersih.current}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={comparativeReport.highlights.labaBersih.current}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <MarqueeText className="text-slate-500 dark:text-slate-400 flex-1">vs {prevCompCol?.period.label}</MarqueeText>
              {renderDeltaBadge(comparativeReport.highlights.labaBersih)}
            </div>
          </StaggerCard>

          <StaggerCard
            index={2}
            className="surface-card surface-tint-indigo surface-card-interactive rounded-2xl p-5"
          >
            <MarqueeText as="p" className="text-xs sm:text-sm font-semibold text-indigo-700 dark:text-indigo-300">
              {tx('Total Aset', 'Total Assets')} ({tx('per', 'as of')}{' '}
              {currentCompCol?.period.endDate})
            </MarqueeText>
            <p className="font-num mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight
                value={comparativeReport.highlights.totalAset.current}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={comparativeReport.highlights.totalAset.current}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <MarqueeText className="text-slate-500 dark:text-slate-400 flex-1">vs {prevCompCol?.period.endDate}</MarqueeText>
              {renderDeltaBadge(comparativeReport.highlights.totalAset)}
            </div>
          </StaggerCard>

          <StaggerCard
            index={3}
            className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5"
          >
            <MarqueeText as="p" className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Total Modal & Laba Ditahan', 'Total Equity & Retained Earnings')}
            </MarqueeText>
            <p className="font-num mt-2 text-2xl font-extrabold text-sky-600 dark:text-sky-400">
              <ValueFlashHighlight
                value={comparativeReport.highlights.totalModal.current}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={comparativeReport.highlights.totalModal.current}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                <Scale className="h-3.5 w-3.5" />
                <span>
                  {comparativeReport.columns.every((c) => c.balanceSheet.isBalanced)
                    ? tx('Seimbang', 'Balanced')
                    : tx('Periksa Neraca', 'Check Variance')}
                </span>
              </span>
              {renderDeltaBadge(comparativeReport.highlights.totalModal)}
            </div>
          </StaggerCard>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StaggerCard
            index={0}
            className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5"
          >
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Total Aset', 'Total Assets')}
            </p>
            <p className="font-num mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight value={balanceSheet.totalAset} resetKey={state.activeSlotId}>
                <AnimatedNumber value={balanceSheet.totalAset} formatter={(v) => formatMoney(v, sym)} />
              </ValueFlashHighlight>
            </p>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
              {tx('Kas + Peralatan + Persediaan', 'Cash + Equipment + Stock')}
            </p>
          </StaggerCard>
          <StaggerCard
            index={1}
            className="surface-card surface-tint-indigo surface-card-interactive rounded-2xl p-5"
          >
            <p className="text-xs sm:text-sm font-semibold text-indigo-700 dark:text-indigo-300">
              {tx('Total Modal & Ekuitas', 'Total Equity')}
            </p>
            <p className="font-num mt-2 text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">
              <ValueFlashHighlight value={balanceSheet.totalModal} resetKey={state.activeSlotId}>
                <AnimatedNumber value={balanceSheet.totalModal} formatter={(v) => formatMoney(v, sym)} />
              </ValueFlashHighlight>
            </p>
            <p className="mt-1.5 text-xs inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
              <Scale className="h-3.5 w-3.5" />
              <span>
                {balanceSheet.isBalanced
                  ? tx('Aset = Modal (Seimbang)', 'Assets = Equity (Balanced)')
                  : tx('Selisih Neraca', 'Balance Variance')}
              </span>
            </p>
          </StaggerCard>
          <StaggerCard
            index={2}
            className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5"
          >
            <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Pendapatan Periode', 'Period Revenue')}
            </p>
            <p className="font-num mt-2 text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight value={incomeStatement.totalPendapatan} resetKey={state.activeSlotId}>
                <AnimatedNumber
                  value={incomeStatement.totalPendapatan}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
            <p className="mt-1.5 text-xs font-num text-slate-600 dark:text-slate-400">
              {tx('Laba Kotor', 'Gross Profit')} {formatMoney(incomeStatement.labaKotor, sym)}
            </p>
          </StaggerCard>
          <StaggerCard
            index={3}
            className={`surface-card ${incomeStatement.labaBersih >= 0 ? 'surface-tint-emerald' : 'surface-tint-rose'} surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-3`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                {tx('Laba Bersih Periode', 'Period Net Income')}
              </p>
              <p
                className={`font-num mt-2 text-2xl font-extrabold ${
                  incomeStatement.labaBersih >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                <ValueFlashHighlight value={incomeStatement.labaBersih} resetKey={state.activeSlotId}>
                  <AnimatedNumber
                    value={incomeStatement.labaBersih}
                    formatter={(v) => formatMoney(v, sym)}
                  />
                </ValueFlashHighlight>
              </p>
              <p className="mt-1.5 text-xs font-num text-slate-600 dark:text-slate-400">
                {tx('Margin Bersih', 'Net Margin')}: {netMarginPct}%
              </p>
            </div>
            <ProgressRingSvg
              percent={Math.max(0, netMarginPct)}
              size={54}
              strokeWidth={5.5}
              strokeColor={incomeStatement.labaBersih >= 0 ? '#10b981' : '#f43f5e'}
            />
          </StaggerCard>
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {section === 'cashflow' ? (
          <motion.div
            key="cashflow-section"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="space-y-6"
          >
            <CashFlowSchedulePanel state={state} variant="reports" />
          </motion.div>
        ) : section === 'comparison' ? (
          <motion.div
            key="comparison-section"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="space-y-6"
          >
            {/* Comparison Controls & Year-End Closing Rule Callout */}
            <SurfaceCard className="surface-card rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedTabs
                  layoutId="comparison-granularity-tabs"
                  value={granularity}
                  onChange={setGranularity}
                  options={[
                    { id: 'day_to_day', label: getComparisonGranularityLabel('day_to_day', lang) },
                    { id: 'week_to_week', label: getComparisonGranularityLabel('week_to_week', lang) },
                    { id: 'month_to_month', label: getComparisonGranularityLabel('month_to_month', lang) },
                    { id: 'year_to_year', label: getComparisonGranularityLabel('year_to_year', lang) },
                  ]}
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <SegmentedTabs
                    layoutId="comparison-focus-tabs"
                    value={compFocus}
                    onChange={setCompFocus}
                    options={[
                      { id: 'all', label: tx('Semua', 'All') },
                      { id: 'income', label: tx('Laba Rugi', 'Income Statement') },
                      { id: 'balance', label: tx('Neraca', 'Balance Sheet') },
                    ]}
                  />

                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111D] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPeriodCount(3)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                        periodCount === 3
                          ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {tx('3 Periode', '3 Periods')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPeriodCount(4)}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                        periodCount === 4
                          ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {tx('4 Periode', '4 Periods')}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="comparison-anchor-date"
                      className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
                    >
                      {tx('Acuan:', 'Anchor:')}
                    </label>
                    <input
                      id="comparison-anchor-date"
                      type="date"
                      value={anchorDate}
                      onChange={(e) => setAnchorDate(e.target.value || today)}
                      aria-label={tx('Tanggal acuan perbandingan', 'Comparison anchor date')}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs font-num text-slate-800 dark:text-slate-100"
                    />
                    {anchorDate !== today && (
                      <button
                        type="button"
                        onClick={() => setAnchorDate(today)}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition-colors"
                      >
                        {tx('Hari Ini', 'Today')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-sky-500/20 bg-sky-500/5 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                <CalendarRange className="h-4 w-4 text-sky-500 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong className="text-slate-800 dark:text-slate-100">
                    {tx('Ketentuan Tutup Buku Tahunan:', 'Annual Fiscal Closing Rule:')}
                  </strong>{' '}
                  {lang === 'en' ? (
                    <>
                      Income Statements are compared per period and close automatically every year-end (Dec 31 transferred to{' '}
                      <span className="font-semibold">Prior Retained Earnings</span>, restarting from 0 on Jan 1). Meanwhile, the{' '}
                      <span className="font-semibold">Balance Sheet carries forward continuously</span> across years, preserving all assets, paid-in capital, and cumulative retained earnings.
                    </>
                  ) : (
                    <>
                      Laporan Laba Rugi dibandingkan per periode dan ditutup secara otomatis setiap pergantian tahun (31 Des dipindahkan ke{' '}
                      <span className="font-semibold">Laba Ditahan Tahun Lalu</span>, lalu dimulai kembali dari 0 pada 1 Jan). Sebaliknya,{' '}
                      <span className="font-semibold">Neraca berkesinambungan lintas tahun</span> sehingga seluruh saldo aset, modal, dan akumulasi laba ditahan tetap terjaga.
                    </>
                  )}
                </p>
              </div>
            </SurfaceCard>

            {/* SIDE-BY-SIDE LABA RUGI */}
            {(compFocus === 'all' || compFocus === 'income') && (
              <SurfaceCard
                role="region"
                ariaLabel={tx('Perbandingan Laporan Laba Rugi', 'Comparative Income Statement')}
                className="surface-card rounded-2xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {tx('Perbandingan Laporan Laba Rugi', 'Comparative Income Statement')} ({granularityText})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tx(
                        'Kinerja pendapatan, HPP, beban operasional, dan laba bersih antarperiode · Ditutup setiap 31 Des.',
                        'Revenue, COGS, operating expenses, and net income across periods · Closed every Dec 31.'
                      )}
                    </p>
                  </div>
                  <span className="font-num text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {tx('Acuan', 'Anchor')}: {formatDate(comparativeReport.anchorDate)}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[740px] text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        <th className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-3 pr-4 text-left font-semibold min-w-[210px]">
                          {tx('Pos Laba Rugi', 'Income Statement Line')}
                        </th>
                        {comparativeReport.columns.map(({ period }) => (
                          <th
                            key={period.key}
                            className={`py-3 px-3 text-right font-semibold min-w-[130px] ${
                              period.isCurrentPeriod
                                ? 'text-sky-700 dark:text-sky-300 bg-sky-500/5'
                                : ''
                            }`}
                          >
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="font-num whitespace-nowrap">{period.label}</span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                {period.isClosedFiscalYear && (
                                  <Lock className="h-2.5 w-2.5 text-amber-500" />
                                )}
                                <span>{period.subLabel}</span>
                              </span>
                            </div>
                          </th>
                        ))}
                        <th className="py-3 pl-3 text-right font-semibold min-w-[165px]">
                          <div className="flex flex-col items-end gap-0.5">
                            <span>{tx('Selisih Periode Terakhir', 'Latest Period Variance')}</span>
                            <span className="text-[10px] font-normal text-slate-400 font-num">
                              {prevCompCol?.period.label} → {currentCompCol?.period.label}
                            </span>
                          </div>
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                      <tr className="bg-slate-50/70 dark:bg-[#0B111D]/60">
                        <td
                          colSpan={comparativeReport.columns.length + 2}
                          className="py-2 px-2 text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400"
                        >
                          {tx('Pendapatan', 'Revenue')}
                        </td>
                      </tr>
                      {[
                        {
                          label: tx('Pendapatan Jasa', 'Service Revenue'),
                          getValue: (c: typeof currentCompCol) => c.incomeStatement.pendapatanJasa,
                        },
                        {
                          label: tx('Pendapatan Dagang', 'Merchandise Revenue'),
                          getValue: (c: typeof currentCompCol) => c.incomeStatement.pendapatanDagang,
                        },
                        {
                          label: tx('Pendapatan Lain-Lain', 'Other Revenue'),
                          getValue: (c: typeof currentCompCol) => c.incomeStatement.pendapatanLain,
                        },
                      ].map((row) => {
                        const delta = computeComparativeDelta(
                          row.getValue(currentCompCol),
                          row.getValue(prevCompCol)
                        );
                        return (
                          <tr
                            key={row.label}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                          >
                            <td className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                              {row.label}
                            </td>
                            {comparativeReport.columns.map((col) => (
                              <td
                                key={col.period.key}
                                className={`py-2.5 px-3 text-right font-num font-medium text-slate-900 dark:text-slate-100 ${
                                  col.period.isCurrentPeriod ? 'bg-sky-500/5' : ''
                                }`}
                              >
                                {formatMoney(row.getValue(col), sym)}
                              </td>
                            ))}
                            <td className="py-2.5 pl-3 text-right">{renderDeltaBadge(delta)}</td>
                          </tr>
                        );
                      })}

                      <tr className="font-semibold bg-slate-50/70 dark:bg-[#151e2e]">
                        <td className="sticky left-0 z-10 bg-slate-50 dark:bg-[#151e2e] py-2.5 pr-4 text-slate-900 dark:text-slate-100">
                          {tx('Total Pendapatan', 'Total Revenue')}
                        </td>
                        {comparativeReport.columns.map((col) => (
                          <td
                            key={col.period.key}
                            className={`py-2.5 px-3 text-right font-num text-slate-900 dark:text-slate-100 ${
                              col.period.isCurrentPeriod ? 'bg-sky-500/10' : ''
                            }`}
                          >
                            {formatMoney(col.incomeStatement.totalPendapatan, sym)}
                          </td>
                        ))}
                        <td className="py-2.5 pl-3 text-right">
                          {renderDeltaBadge(
                            computeComparativeDelta(
                              currentCompCol.incomeStatement.totalPendapatan,
                              prevCompCol.incomeStatement.totalPendapatan
                            )
                          )}
                        </td>
                      </tr>

                      <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors">
                        <td className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                          {tx('Harga Pokok Penjualan (HPP)', 'Cost of Goods Sold (COGS)')}
                        </td>
                        {comparativeReport.columns.map((col) => (
                          <td
                            key={col.period.key}
                            className={`py-2.5 px-3 text-right font-num font-medium text-rose-600 dark:text-rose-400 ${
                              col.period.isCurrentPeriod ? 'bg-sky-500/5' : ''
                            }`}
                          >
                            {col.incomeStatement.hpp > 0
                              ? `-${formatMoney(col.incomeStatement.hpp, sym)}`
                              : formatMoney(0, sym)}
                          </td>
                        ))}
                        <td className="py-2.5 pl-3 text-right">
                          {renderDeltaBadge(
                            computeComparativeDelta(
                              currentCompCol.incomeStatement.hpp,
                              prevCompCol.incomeStatement.hpp
                            ),
                            true
                          )}
                        </td>
                      </tr>

                      <tr className="font-bold bg-sky-50 dark:bg-[#101e30]">
                        <td className="sticky left-0 z-10 bg-sky-50 dark:bg-[#101e30] py-2.5 pr-4 text-slate-900 dark:text-slate-100">
                          {tx('Laba Kotor', 'Gross Profit')}
                        </td>
                        {comparativeReport.columns.map((col) => (
                          <td
                            key={col.period.key}
                            className="py-2.5 px-3 text-right font-num text-sky-600 dark:text-sky-400"
                          >
                            {formatMoney(col.incomeStatement.labaKotor, sym)}
                          </td>
                        ))}
                        <td className="py-2.5 pl-3 text-right">
                          {renderDeltaBadge(
                            computeComparativeDelta(
                              currentCompCol.incomeStatement.labaKotor,
                              prevCompCol.incomeStatement.labaKotor
                            )
                          )}
                        </td>
                      </tr>

                      <tr className="bg-slate-50/70 dark:bg-[#0B111D]/60">
                        <td
                          colSpan={comparativeReport.columns.length + 2}
                          className="py-2 px-2 text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400"
                        >
                          {tx('Beban Operasional', 'Operating Expenses')}
                        </td>
                      </tr>
                      {[
                        {
                          label: tx('Biaya Ongkos Kirim', 'Shipping Expense'),
                          getValue: (c: typeof currentCompCol) => c.incomeStatement.biayaOngkir,
                        },
                        {
                          label: tx('Selisih Persediaan', 'Inventory Variance'),
                          getValue: (c: typeof currentCompCol) => c.incomeStatement.selisihPersediaan,
                        },
                        {
                          label: tx('Total Beban Operasional', 'Total Operating Expenses'),
                          getValue: (c: typeof currentCompCol) =>
                            c.incomeStatement.totalBiayaOperasional,
                          bold: true,
                        },
                      ].map((row) => {
                        const delta = computeComparativeDelta(
                          row.getValue(currentCompCol),
                          row.getValue(prevCompCol)
                        );
                        return (
                          <tr
                            key={row.label}
                            className={
                              row.bold
                                ? 'font-semibold bg-slate-50/70 dark:bg-[#151e2e]'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors'
                            }
                          >
                            <td
                              className={`sticky left-0 z-10 py-2.5 pr-4 text-slate-700 dark:text-slate-300 ${
                                row.bold
                                  ? 'bg-slate-50 dark:bg-[#151e2e] text-slate-900 dark:text-slate-100'
                                  : 'bg-white dark:bg-[#111827]'
                              }`}
                            >
                              {row.label}
                            </td>
                            {comparativeReport.columns.map((col) => (
                              <td
                                key={col.period.key}
                                className={`py-2.5 px-3 text-right font-num text-slate-900 dark:text-slate-100 ${
                                  col.period.isCurrentPeriod ? 'bg-sky-500/5' : ''
                                }`}
                              >
                                {formatMoney(row.getValue(col), sym)}
                              </td>
                            ))}
                            <td className="py-2.5 pl-3 text-right">
                              {renderDeltaBadge(delta, true)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>

                    <tfoot>
                      <tr className="border-t-2 border-slate-300 dark:border-slate-700 font-bold text-base">
                        <td className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-3.5 pr-4 text-slate-900 dark:text-slate-100">
                          {tx('Laba Bersih Periode', 'Period Net Income')}
                        </td>
                        {comparativeReport.columns.map((col) => (
                          <td
                            key={col.period.key}
                            className={`py-3.5 px-3 text-right font-num ${
                              col.incomeStatement.labaBersih >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            } ${col.period.isCurrentPeriod ? 'bg-sky-500/10' : ''}`}
                          >
                            {formatMoney(col.incomeStatement.labaBersih, sym)}
                          </td>
                        ))}
                        <td className="py-3.5 pl-3 text-right">
                          {renderDeltaBadge(comparativeReport.highlights.labaBersih)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </SurfaceCard>
            )}

            {/* SIDE-BY-SIDE NERACA (BERKESINAMBUNGAN) */}
            {(compFocus === 'all' || compFocus === 'balance') && (
              <SurfaceCard
                role="region"
                ariaLabel={tx('Perbandingan Neraca', 'Comparative Balance Sheet')}
                className="surface-card rounded-2xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {tx(
                        'Perbandingan Neraca — Saldo Berkesinambungan',
                        'Comparative Balance Sheet — Continuous Balances'
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tx(
                        'Posisi aset, modal awal, dan laba ditahan kumulatif pada setiap akhir periode tanpa pemutihan antartahun.',
                        'Cumulative Assets, Opening Capital, and Retained Earnings as of each period end without annual reset.'
                      )}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {comparativeReport.columns.every((c) => c.balanceSheet.isBalanced)
                        ? tx('Semua Periode Seimbang (Aset = Modal)', 'All Periods Balanced (Assets = Equity)')
                        : tx('Terdapat Selisih Neraca', 'Balance Sheet Variance Detected')}
                    </span>
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[740px] text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                        <th className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-3 pr-4 text-left font-semibold min-w-[210px]">
                          {tx('Pos Neraca', 'Balance Sheet Account')}
                        </th>
                        {comparativeReport.columns.map(({ period }) => (
                          <th
                            key={`bs-${period.key}`}
                            className={`py-3 px-3 text-right font-semibold min-w-[130px] ${
                              period.isCurrentPeriod
                                ? 'text-sky-700 dark:text-sky-300 bg-sky-500/5'
                                : ''
                            }`}
                          >
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="font-num whitespace-nowrap">{period.label}</span>
                              <span className="text-[10px] font-normal text-slate-400 font-num whitespace-nowrap">
                                {tx('per', 'as of')} {period.endDate}
                              </span>
                            </div>
                          </th>
                        ))}
                        <th className="py-3 pl-3 text-right font-semibold min-w-[165px]">
                          <div className="flex flex-col items-end gap-0.5">
                            <span>{tx('Perubahan Saldo', 'Balance Change')}</span>
                            <span className="text-[10px] font-normal text-slate-400 font-num">
                              {prevCompCol?.period.endDate} → {currentCompCol?.period.endDate}
                            </span>
                          </div>
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                      <tr className="bg-slate-50/70 dark:bg-[#0B111D]/60">
                        <td
                          colSpan={comparativeReport.columns.length + 2}
                          className="py-2 px-2 text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400"
                        >
                          {tx('Aset (Kumulatif Berkelanjutan)', 'Assets (Cumulative Continuous)')}
                        </td>
                      </tr>
                      {[
                        {
                          label: tx('Kas', 'Cash'),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.kas,
                        },
                        {
                          label: tx('Peralatan Bengkel', 'Workshop Equipment'),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.peralatan,
                        },
                        {
                          label: tx('Persediaan Komponen', 'Parts Inventory'),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.persediaanTotal,
                        },
                        {
                          label: tx('Persediaan PC Bekas', 'Used PCs Inventory'),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.persediaanPcBekas,
                        },
                        ...(comparativeReport.columns.some(
                          (c) => c.balanceSheet.persediaanDalamPerjalanan !== 0
                        )
                          ? [
                              {
                                label: tx('Persediaan dalam Perjalanan', 'Inventory in Transit'),
                                getValue: (c: typeof currentCompCol) =>
                                  c.balanceSheet.persediaanDalamPerjalanan,
                              },
                            ]
                          : []),
                      ].map((row) => {
                        const delta = computeComparativeDelta(
                          row.getValue(currentCompCol),
                          row.getValue(prevCompCol)
                        );
                        return (
                          <tr
                            key={row.label}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                          >
                            <td className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-2.5 pr-4 text-slate-700 dark:text-slate-300">
                              {row.label}
                            </td>
                            {comparativeReport.columns.map((col) => (
                              <td
                                key={col.period.key}
                                className={`py-2.5 px-3 text-right font-num font-medium text-slate-900 dark:text-slate-100 ${
                                  col.period.isCurrentPeriod ? 'bg-sky-500/5' : ''
                                }`}
                              >
                                {formatMoney(row.getValue(col), sym)}
                              </td>
                            ))}
                            <td className="py-2.5 pl-3 text-right">{renderDeltaBadge(delta)}</td>
                          </tr>
                        );
                      })}

                      <tr className="font-bold bg-slate-50/70 dark:bg-[#151e2e]">
                        <td className="sticky left-0 z-10 bg-slate-50 dark:bg-[#151e2e] py-2.5 pr-4 text-slate-900 dark:text-slate-100">
                          {tx('Total Aset', 'Total Assets')}
                        </td>
                        {comparativeReport.columns.map((col) => (
                          <td
                            key={col.period.key}
                            className={`py-2.5 px-3 text-right font-num text-slate-900 dark:text-slate-100 ${
                              col.period.isCurrentPeriod ? 'bg-sky-500/10' : ''
                            }`}
                          >
                            {formatMoney(col.balanceSheet.totalAset, sym)}
                          </td>
                        ))}
                        <td className="py-2.5 pl-3 text-right">
                          {renderDeltaBadge(comparativeReport.highlights.totalAset)}
                        </td>
                      </tr>

                      <tr className="bg-slate-50/70 dark:bg-[#0B111D]/60">
                        <td
                          colSpan={comparativeReport.columns.length + 2}
                          className="py-2 px-2 text-[11px] font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400"
                        >
                          {tx(
                            'Modal & Laba Ditahan (Berkesinambungan Lintas Tahun)',
                            'Equity & Retained Earnings (Continuous Across Years)'
                          )}
                        </td>
                      </tr>
                      {[
                        {
                          label: tx('Modal Awal / Disetor', 'Opening / Paid-In Capital'),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.modalAwal,
                        },
                        {
                          label: tx(
                            'Laba Ditahan Tahun Sebelumnya (Tutup Buku)',
                            'Prior Retained Earnings (Closed Fiscal Years)'
                          ),
                          getValue: (c: typeof currentCompCol) =>
                            c.balanceSheet.labaDitahanTahunLalu,
                        },
                        {
                          label: tx('Laba Tahun Berjalan (YTD)', 'Current Year Earnings (YTD)'),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.labaTahunBerjalan,
                        },
                        {
                          label: tx(
                            'Total Akumulasi Laba Ditahan',
                            'Total Cumulative Retained Earnings'
                          ),
                          getValue: (c: typeof currentCompCol) => c.balanceSheet.labaDitahan,
                          bold: true,
                        },
                      ].map((row) => {
                        const delta = computeComparativeDelta(
                          row.getValue(currentCompCol),
                          row.getValue(prevCompCol)
                        );
                        return (
                          <tr
                            key={row.label}
                            className={
                              row.bold
                                ? 'font-semibold bg-slate-50/70 dark:bg-[#151e2e]'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors'
                            }
                          >
                            <td
                              className={`sticky left-0 z-10 py-2.5 pr-4 text-slate-700 dark:text-slate-300 ${
                                row.bold
                                  ? 'bg-slate-50 dark:bg-[#151e2e] text-slate-900 dark:text-slate-100'
                                  : 'bg-white dark:bg-[#111827]'
                              }`}
                            >
                              {row.label}
                            </td>
                            {comparativeReport.columns.map((col) => (
                              <td
                                key={col.period.key}
                                className={`py-2.5 px-3 text-right font-num text-slate-900 dark:text-slate-100 ${
                                  col.period.isCurrentPeriod ? 'bg-sky-500/5' : ''
                                }`}
                              >
                                {formatMoney(row.getValue(col), sym)}
                              </td>
                            ))}
                            <td className="py-2.5 pl-3 text-right">{renderDeltaBadge(delta)}</td>
                          </tr>
                        );
                      })}
                    </tbody>

                    <tfoot>
                      <tr className="border-t-2 border-slate-300 dark:border-slate-700 font-bold text-base">
                        <td className="sticky left-0 z-10 bg-white dark:bg-[#111827] py-3.5 pr-4 text-slate-900 dark:text-slate-100">
                          {tx('Total Modal & Ekuitas', 'Total Equity')}
                        </td>
                        {comparativeReport.columns.map((col) => (
                          <td
                            key={col.period.key}
                            className={`py-3.5 px-3 text-right font-num text-sky-600 dark:text-sky-400 ${
                              col.period.isCurrentPeriod ? 'bg-sky-500/10' : ''
                            }`}
                          >
                            {formatMoney(col.balanceSheet.totalModal, sym)}
                          </td>
                        ))}
                        <td className="py-3.5 pl-3 text-right">
                          {renderDeltaBadge(comparativeReport.highlights.totalModal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </SurfaceCard>
            )}
          </motion.div>
        ) : section === 'ratios' ? (
          <motion.div
            key="ratios-section"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="space-y-6"
          >
            {/* Overall Financial Health Summary */}
            <SurfaceCard
              role="region"
              ariaLabel={tx('Ringkasan Kesehatan Rasio Bengkel', 'Workshop Financial Ratio Health Summary')}
              className="surface-card surface-tint-sky rounded-2xl p-6 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800/80 pb-4">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25 shrink-0">
                    <Activity className="h-6 w-6" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                        {tx('Ringkasan Kesehatan Rasio Bengkel', 'Workshop Financial Ratio Health')}
                      </h3>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${
                          ratioAnalysis.overallStatus === 'Sehat'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : ratioAnalysis.overallStatus === 'Cukup Baik'
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : ratioAnalysis.overallStatus === 'Perlu Evaluasi'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {overallHealthText}
                      </span>
                    </div>
                    <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                      {tx(
                        'Evaluasi otomatis profitabilitas, likuiditas kas, dan perputaran stok berdasarkan Neraca & Laba Rugi aktual.',
                        'Automated evaluation of profitability, cash liquidity, and stock turnover derived from actual Balance Sheet & Income Statement entries.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs font-num shrink-0">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {ratioAnalysis.healthyCount} {tx('Sehat', 'Healthy')}
                  </span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                    {ratioAnalysis.warningCount} {tx('Waspada', 'Watchlist')}
                  </span>
                  <span className="font-semibold text-rose-600 dark:text-rose-400">
                    {ratioAnalysis.criticalCount} {tx('Perlu Perhatian', 'Action Required')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {ratioAnalysis.summaryInsights.map((line, i) => (
                  <motion.div
                    key={i}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: i * 0.04, ease: IOS_EASE }}
                    className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D]/80 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <TrendingUp className="h-3.5 w-3.5 text-sky-500 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{line}</span>
                  </motion.div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <SegmentedTabs
                  layoutId="ratio-category-tabs"
                  value={ratioCategory}
                  onChange={setRatioCategory}
                  options={[
                    {
                      id: 'all',
                      label: getRatioCategoryLabel('all', lang),
                      count: ratioAnalysis.ratios.length,
                    },
                    {
                      id: 'profitabilitas',
                      label: getRatioCategoryLabel('profitabilitas', lang),
                      count: ratioAnalysis.ratios.filter((r) => r.category === 'profitabilitas').length,
                    },
                    {
                      id: 'likuiditas',
                      label: getRatioCategoryLabel('likuiditas', lang),
                      count: ratioAnalysis.ratios.filter((r) => r.category === 'likuiditas').length,
                    },
                    {
                      id: 'efisiensi',
                      label: getRatioCategoryLabel('efisiensi', lang),
                      count: ratioAnalysis.ratios.filter((r) => r.category === 'efisiensi').length,
                    },
                  ]}
                />
                <button
                  type="button"
                  onClick={() => setSection('statements')}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                >
                  {tx('Lihat Neraca & Laba Rugi', 'View Balance Sheet & Income Statement')}
                </button>
              </div>
            </SurfaceCard>

            {/* Ratio Cards Grid */}
            <motion.div layout className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              <AnimatePresence mode="popLayout" initial={false}>
                {filteredRatios.map((ratio, idx) => {
                  const st = getStatusStyle(ratio.status);
                  const StatusIcon = st.Icon;
                  const decimalCount = ratio.unit === 'x' ? 2 : 1;
                  return (
                    <StaggerCard
                      key={ratio.id}
                      index={idx}
                      layout
                      className={`surface-card ${st.cardTint} surface-card-interactive rounded-2xl p-5 flex flex-col justify-between gap-4`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              {getRatioCategoryLabel(ratio.category, lang).toUpperCase()}
                            </p>
                            <h4 className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                              {ratio.name}
                            </h4>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${st.badge}`}
                          >
                            <StatusIcon className="h-3.5 w-3.5" />
                            <span>{ratio.statusLabel}</span>
                          </span>
                        </div>

                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-num text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                            {ratio.value === null ? (
                              ratio.formattedValue
                            ) : (
                              <AnimatedNumber
                                value={ratio.value}
                                decimals={decimalCount}
                                formatter={(val) =>
                                  ratio.unit === 'x'
                                    ? `${val.toFixed(2)}${lang === 'en' ? 'x' : '×'}`
                                    : `${val.toFixed(1)}%`
                                }
                              />
                            )}
                          </span>
                          <span className="font-num text-xs font-medium text-slate-500 dark:text-slate-400">
                            {ratio.benchmarkText}
                          </span>
                        </div>

                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                          <AnimatedBar
                            percent={ratio.value === null ? 0 : Math.max(4, ratio.progressPct)}
                            barClassName={st.bar}
                            delay={idx * 0.04}
                          />
                        </div>

                        <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                          {ratio.insight}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {tx('Rumus', 'Formula')}: {ratio.formula}
                        </p>
                        <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                          <span className="font-bold text-sky-600 dark:text-sky-400">
                            {tx('Saran:', 'Recommendation:')}
                          </span>{' '}
                          {ratio.recommendation}
                        </p>
                      </div>
                    </StaggerCard>
                  );
                })}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        ) : (
          <motion.div
            key="statements-section"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: IOS_EASE }}
            className="space-y-6"
          >
            {/* Quick Ratio Preview Callout inside Statements View */}
            <SurfaceCard
              interactive
              className="surface-card surface-tint-indigo surface-card-interactive rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25 shrink-0">
                  <Activity className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {tx('Ringkasan Rasio Keuangan', 'Financial Ratio Summary')}
                    </h3>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                      {overallHealthText}
                    </span>
                  </div>
                  <MarqueeText as="p" className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-num mt-0.5">
                    GPM {ratioAnalysis.ratios.find((r) => r.id === 'gross_profit_margin')?.formattedValue} · NPM{' '}
                    {ratioAnalysis.ratios.find((r) => r.id === 'net_profit_margin')?.formattedValue} ·{' '}
                    {tx('Likuiditas Kas', 'Cash Liquidity')}{' '}
                    {ratioAnalysis.ratios.find((r) => r.id === 'cash_liquidity_ratio')?.formattedValue} ·{' '}
                    {tx('Perputaran Stok', 'Stock Turnover')}{' '}
                    {ratioAnalysis.ratios.find((r) => r.id === 'inventory_turnover')?.formattedValue}
                  </MarqueeText>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSection('ratios')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-sky-500/25 transition-all active:scale-95 whitespace-nowrap shrink-0"
              >
                <span>{tx('Buka Analisis Rasio Keuangan', 'Open Ratio Analysis')}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </SurfaceCard>

            {/* Visual Revenue vs HPP & Operating Expense Comparison */}
            <SurfaceCard className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {tx(
              'Visualisasi Struktur Pendapatan & Beban Periode',
              'Period Revenue & Expense Structure'
            )}
          </h3>
          <span className="font-num text-xs font-medium text-slate-500 dark:text-slate-400">
            {startDate} {tx('s/d', 'to')} {endDate}
          </span>
        </div>
        {(() => {
          const rev = Math.max(0, incomeStatement.totalPendapatan);
          const hpp = Math.max(0, incomeStatement.hpp);
          const beban = Math.max(0, incomeStatement.totalBiayaOperasional);
          const maxScale = Math.max(rev, hpp + beban, 1);
          const revPct = Math.round((rev / maxScale) * 100);
          const hppPct = Math.round((hpp / maxScale) * 100);
          const bebanPct = Math.round((beban / maxScale) * 100);
          return (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="surface-card surface-tint-emerald rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    {tx('Pendapatan', 'Revenue')}
                  </span>
                  <span className="font-num font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(rev, sym)}
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <AnimatedBar percent={rev > 0 ? Math.max(4, revPct) : 0} barClassName="bg-gradient-to-r from-emerald-500 to-teal-500" />
                </div>
              </div>
              <div className="surface-card surface-tint-amber rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    {tx('HPP Terpakai', 'COGS Recognized')}
                  </span>
                  <span className="font-num font-extrabold text-amber-600 dark:text-amber-400">
                    {formatMoney(hpp, sym)}
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <AnimatedBar percent={hpp > 0 ? Math.max(4, hppPct) : 0} barClassName="bg-gradient-to-r from-amber-500 to-orange-500" delay={0.06} />
                </div>
              </div>
              <div className="surface-card surface-tint-rose rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="font-semibold text-rose-700 dark:text-rose-300">
                    {tx('Beban Operasional', 'Operating Expenses')}
                  </span>
                  <span className="font-num font-extrabold text-rose-600 dark:text-rose-400">
                    {formatMoney(beban, sym)}
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <AnimatedBar percent={beban > 0 ? Math.max(4, bebanPct) : 0} barClassName="bg-gradient-to-r from-rose-500 to-pink-500" delay={0.12} />
                </div>
              </div>
            </div>
          );
        })()}
      </SurfaceCard>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* NERACA */}
        <section className="surface-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  {tx('Neraca', 'Balance Sheet')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-num">
                  {tx('Posisi per', 'Position as of')} {endDate}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  balanceSheet.isBalanced
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {balanceSheet.isBalanced
                  ? tx('Seimbang (Aset = Modal)', 'Balanced (Assets = Equity)')
                  : tx('Tidak Seimbang', 'Out of Balance')}
              </span>
            </div>

            <div className="mt-5 space-y-5">
              <div>
                <h4 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  {tx('ASET', 'ASSETS')}
                </h4>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Kas', 'Cash')}
                    </span>
                    <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(balanceSheet.kas, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Peralatan Bengkel', 'Workshop Equipment')}
                    </span>
                    <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(balanceSheet.peralatan, sym)}
                    </span>
                  </div>
                  <div className="py-1">
                    <div className="flex justify-between items-center">
                      <button
                        type="button"
                        onClick={() => setShowInvBreakdown((v) => !v)}
                        className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-sky-500 transition-colors"
                      >
                        <motion.span
                          animate={{ rotate: showInvBreakdown ? 90 : 0 }}
                          transition={{ duration: 0.18, ease: IOS_EASE }}
                          className="inline-flex shrink-0"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </motion.span>
                        <span>
                          {tx(
                            'Persediaan Komponen (Rincian per Kategori)',
                            'Parts Inventory (Category Breakdown)'
                          )}
                        </span>
                      </button>
                      <span className="font-num font-semibold text-sky-600 dark:text-sky-400">
                        {formatMoney(balanceSheet.persediaanTotal, sym)}
                      </span>
                    </div>

                    <AnimatePresence initial={false}>
                      {showInvBreakdown && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.22, ease: IOS_EASE }}
                          className="overflow-hidden"
                        >
                          <div className="mt-2 ml-4 pl-3 space-y-1.5 border-l border-slate-200 dark:border-slate-800">
                            {activeInventoryCats.length === 0 ? (
                              <p className="text-xs text-slate-400">
                                {tx('Tidak ada saldo persediaan.', 'No inventory balance.')}
                              </p>
                            ) : (
                              activeInventoryCats.map((cat) => {
                                const catVis = getCategoryVisual(cat);
                                return (
                                  <div
                                    key={cat}
                                    className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300"
                                  >
                                    <span className="inline-flex items-center gap-2">
                                      <span className={`h-2 w-2 rounded-full shrink-0 ${catVis.dotClass}`} />
                                      <span>{cat}</span>
                                    </span>
                                    <span className="font-num font-medium">
                                      {formatMoney(balanceSheet.persediaanByCategory[cat] ?? 0, sym)}
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx(
                        'Persediaan PC Bekas (Unit Rekondisi)',
                        'Used PCs Inventory (Refurbished Units)'
                      )}
                    </span>
                    <span className="font-num font-semibold text-sky-600 dark:text-sky-400">
                      {formatMoney(balanceSheet.persediaanPcBekas, sym)}
                    </span>
                  </div>
                  {balanceSheet.persediaanDalamPerjalanan > 0 && (
                    <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <span className="text-slate-700 dark:text-slate-300">
                        {tx(
                          'Persediaan dalam Perjalanan (Pengiriman)',
                          'Inventory in Transit (Delivery)'
                        )}
                      </span>
                      <span className="font-num font-semibold text-amber-600 dark:text-amber-400">
                        {formatMoney(balanceSheet.persediaanDalamPerjalanan, sym)}
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold">
                  <span className="text-slate-900 dark:text-slate-100">
                    {tx('Total Aset', 'Total Assets')}
                  </span>
                  <span className="font-num text-slate-900 dark:text-slate-100">
                    {formatMoney(balanceSheet.totalAset, sym)}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  {tx(
                    'MODAL & EKUITAS (BERKESINAMBUNGAN)',
                    'EQUITY & RETAINED EARNINGS (CONTINUOUS)'
                  )}
                </h4>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Modal Awal / Disetor', 'Opening / Paid-In Capital')}
                    </span>
                    <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(balanceSheet.modalAwal, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx(
                        'Laba Ditahan Tahun Sebelumnya (Tutup Buku)',
                        'Prior Retained Earnings (Closed Fiscal Years)'
                      )}
                    </span>
                    <span className="font-num font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(balanceSheet.labaDitahanTahunLalu, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Laba Tahun Berjalan', 'Current Year Earnings')} ({balanceSheet.fiscalYear})
                    </span>
                    <span
                      className={`font-num font-semibold ${
                        balanceSheet.labaTahunBerjalan >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatMoney(balanceSheet.labaTahunBerjalan, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 border-t border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {tx(
                        `Total Akumulasi Laba Ditahan (s/d ${endDate})`,
                        `Total Cumulative Retained Earnings (thru ${endDate})`
                      )}
                    </span>
                    <span className="font-num font-semibold text-slate-700 dark:text-slate-300">
                      {formatMoney(balanceSheet.labaDitahan, sym)}
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between text-sm font-bold">
                  <span className="text-slate-900 dark:text-slate-100">
                    {tx('Total Modal & Ekuitas', 'Total Equity')}
                  </span>
                  <span className="font-num text-slate-900 dark:text-slate-100">
                    {formatMoney(balanceSheet.totalModal, sym)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* LAPORAN LABA RUGI */}
        <section className="surface-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  {tx('Laporan Laba Rugi', 'Income Statement (Profit & Loss)')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-num">
                  {tx('Periode', 'Period')} {startDate} {tx('s/d', 'to')} {endDate}
                  {periodMode === 'tahunan'
                    ? tx(
                        ' · Tutup Buku Tahunan (Reset 1 Jan)',
                        ' · Annual Fiscal Closing (Reset Jan 1)'
                      )
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSection('comparison')}
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
              >
                {tx('Bandingkan Periode', 'Compare Periods')}
              </button>
            </div>

            <div className="mt-5 space-y-5 text-sm">
              <div>
                <h4 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  {tx('PENDAPATAN', 'REVENUE')}
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Pendapatan Jasa Servis', 'Service Revenue')}
                    </span>
                    <span className="font-num font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(incomeStatement.pendapatanJasa, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Pendapatan Penjualan Dagang', 'Merchandise Revenue')}
                    </span>
                    <span className="font-num font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(incomeStatement.pendapatanDagang, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Pendapatan Lain-Lain', 'Other Revenue')}
                    </span>
                    <span className="font-num font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(incomeStatement.pendapatanLain, sym)}
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex justify-between font-semibold">
                  <span>{tx('Total Pendapatan', 'Total Revenue')}</span>
                  <span className="font-num">
                    {formatMoney(incomeStatement.totalPendapatan, sym)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <span className="text-slate-700 dark:text-slate-300">
                    {tx('Harga Pokok Penjualan (HPP)', 'Cost of Goods Sold (COGS)')}
                  </span>
                  <span className="font-num font-medium text-rose-600 dark:text-rose-400">
                    -{formatMoney(incomeStatement.hpp, sym)}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold">
                  <span>{tx('Laba Kotor', 'Gross Profit')}</span>
                  <span className="font-num text-sky-600 dark:text-sky-400">
                    {formatMoney(incomeStatement.labaKotor, sym)}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  {tx('BEBAN OPERASIONAL', 'OPERATING EXPENSES')}
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Biaya Ongkos Kirim', 'Shipping Expense')}
                    </span>
                    <span className="font-num font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(incomeStatement.biayaOngkir, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 px-2 -mx-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tx('Selisih Persediaan', 'Inventory Variance')}{' '}
                      {incomeStatement.selisihPersediaan < 0
                        ? tx('(Keuntungan Revaluasi)', '(Revaluation Gain)')
                        : incomeStatement.selisihPersediaan > 0
                          ? tx('(Rugi/Susut)', '(Shrinkage / Loss)')
                          : ''}
                    </span>
                    <span className="font-num font-medium text-slate-900 dark:text-slate-100">
                      {formatMoney(incomeStatement.selisihPersediaan, sym)}
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex justify-between font-semibold">
                  <span>{tx('Total Beban Operasional', 'Total Operating Expenses')}</span>
                  <span className="font-num">
                    {formatMoney(incomeStatement.totalBiayaOperasional, sym)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t-2 border-slate-300 dark:border-slate-700 flex justify-between items-center text-base font-bold">
            <span className="text-slate-900 dark:text-slate-100">
              {tx('Laba Bersih', 'Net Income')}
            </span>
            <span
              className={`font-num text-xl ${
                incomeStatement.labaBersih >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatMoney(incomeStatement.labaBersih, sym)}
            </span>
          </div>
        </section>
      </div>

      {/* RINGKASAN PROFITABILITAS PER SUMBER PENDAPATAN */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-sky-500/25">
              <BarChart2 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {tx('Profitabilitas per Sumber Pendapatan', 'Profitability by Revenue Line')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-num">
                {tx(
                  `Perbandingan pendapatan, HPP terkait, laba kotor, dan margin kotor periode ${startDate} s/d ${endDate}`,
                  `Comparison of revenue, related COGS, gross profit, and gross margin from ${startDate} to ${endDate}`
                )}
              </p>
            </div>
          </div>
          <span className="font-num text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            {tx('Total Margin Kotor:', 'Total Gross Margin:')}{' '}
            <strong className="text-sky-600 dark:text-sky-400">
              {profitability.totalMarginPercent != null
                ? `${profitability.totalMarginPercent}%`
                : '—'}
            </strong>
          </span>
        </div>

        {/* Summary Strip per Business Line */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {localizedProfitabilityRows.slice(0, 4).map((row, idx) => {
            const sharePct =
              profitability.totalPendapatan > 0
                ? Math.round((row.pendapatan / profitability.totalPendapatan) * 100)
                : 0;
            const lineStyles = [
              { tint: 'surface-tint-sky', bar: 'bg-gradient-to-r from-sky-500 to-cyan-500' },
              { tint: 'surface-tint-emerald', bar: 'bg-gradient-to-r from-emerald-500 to-teal-500' },
              { tint: 'surface-tint-violet', bar: 'bg-gradient-to-r from-violet-500 to-purple-500' },
              { tint: 'surface-tint-amber', bar: 'bg-gradient-to-r from-amber-500 to-orange-500' },
            ][idx % 4];
            return (
              <StaggerCard
                key={row.key}
                index={idx}
                className={`surface-card ${lineStyles.tint} rounded-2xl p-4 space-y-2.5`}
              >
                <div className="flex items-center justify-between gap-2">
                  <MarqueeText as="p" className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 flex-1">
                    {row.label}
                  </MarqueeText>
                  <span className="font-num text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                    {sharePct}% {tx('omzet', 'revenue')}
                  </span>
                </div>
                <p
                  className={`font-num text-xl font-extrabold ${
                    row.labaKotor >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(row.labaKotor, sym)}
                </p>
                <div className="h-2.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <AnimatedBar
                    percent={Math.max(0, Math.min(100, sharePct))}
                    barClassName={lineStyles.bar}
                    delay={idx * 0.05}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 font-num">
                  <span>
                    {tx('Omzet', 'Revenue')} {formatMoney(row.pendapatan, sym)}
                  </span>
                  <span>
                    Margin {row.marginPercent != null ? `${row.marginPercent}%` : '—'}
                  </span>
                </div>
              </StaggerCard>
            );
          })}
        </div>

        {/* Detailed Comparison Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">{tx('Sumber Pendapatan', 'Revenue Line')}</th>
                <th className="py-2.5 px-3 text-right">{tx('Transaksi', 'Transactions')}</th>
                <th className="py-2.5 px-3 text-right">{tx('Pendapatan', 'Revenue')}</th>
                <th className="py-2.5 px-3 text-right">{tx('HPP Terkait', 'Related COGS')}</th>
                <th className="py-2.5 px-3 text-right">{tx('Laba Kotor', 'Gross Profit')}</th>
                <th className="py-2.5 pl-3 text-right">{tx('Margin Kotor', 'Gross Margin')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {localizedProfitabilityRows.map((row) => (
                <tr
                  key={row.key}
                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{row.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{row.subtitle}</p>
                  </td>
                  <td className="py-3 px-3 text-right font-num text-slate-600 dark:text-slate-300">
                    {row.unitsCount != null
                      ? `${row.transactionCount} tx (${row.unitsCount} ${tx('unit', 'units')})`
                      : row.transactionCount}
                  </td>
                  <td className="py-3 px-3 text-right font-num font-medium text-slate-900 dark:text-slate-100">
                    {formatMoney(row.pendapatan, sym)}
                  </td>
                  <td className="py-3 px-3 text-right font-num font-medium text-rose-600 dark:text-rose-400">
                    {row.hpp > 0 ? `-${formatMoney(row.hpp, sym)}` : formatMoney(0, sym)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-num font-bold ${
                      row.labaKotor >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatMoney(row.labaKotor, sym)}
                  </td>
                  <td className="py-3 pl-3 text-right font-num font-semibold text-sky-600 dark:text-sky-400">
                    {row.marginPercent != null ? `${row.marginPercent}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
                <td className="py-3 pr-4">
                  {tx('Total Lini Pendapatan & HPP', 'Total Revenue Lines & COGS')}
                </td>
                <td className="py-3 px-3 text-right font-num">
                  {profitability.rows.reduce((s, r) => s + r.transactionCount, 0)}
                </td>
                <td className="py-3 px-3 text-right font-num">
                  {formatMoney(profitability.totalPendapatan, sym)}
                </td>
                <td className="py-3 px-3 text-right font-num text-rose-600 dark:text-rose-400">
                  {profitability.totalHpp > 0
                    ? `-${formatMoney(profitability.totalHpp, sym)}`
                    : formatMoney(0, sym)}
                </td>
                <td
                  className={`py-3 px-3 text-right font-num ${
                    profitability.totalLabaKotor >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(profitability.totalLabaKotor, sym)}
                </td>
                <td className="py-3 pl-3 text-right font-num text-sky-600 dark:text-sky-400">
                  {profitability.totalMarginPercent != null
                    ? `${profitability.totalMarginPercent}%`
                    : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
