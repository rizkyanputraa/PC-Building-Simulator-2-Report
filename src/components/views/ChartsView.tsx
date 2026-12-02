import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  Copy,
  Download,
  Pencil,
  Pin,
  PinOff,
  Save,
  Trash2,
} from 'lucide-react';
import type { ChartConfigData } from '../../db/schema.ts';
import {
  SERIES_PALETTE,
  buildChartSeries,
  getChartTemplatesLocalized,
} from '../../lib/chartBuilder.ts';
import {
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  addDaysISO,
} from '../../lib/constants.ts';
import type { SavedChartRecord, WorkshopState } from '../../lib/seedData.ts';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChartCanvas, exportChartCanvasPng } from '../ChartCanvas.tsx';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import {
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  StaggerCard,
  SurfaceCard,
} from '../MotionPrimitives.tsx';

interface ChartsViewProps {
  state: WorkshopState;
  isDark: boolean;
  onSaveChart: (chart: {
    id?: number;
    title: string;
    config: ChartConfigData;
    isPinned?: boolean;
  }) => Promise<void>;
  onDeleteChart: (chartId: number) => Promise<void>;
  onUpdateChartOrderOrPin: (
    updates: Array<{ id: number; isPinned?: boolean; pinOrder?: number }>
  ) => Promise<void>;
}

const DEFAULT_CONFIG: ChartConfigData = {
  source: 'pendapatan',
  chartType: 'bar',
  period: '30d',
  customStart: addDaysISO(DEFAULT_START_DATE_ISO, -29),
  customEnd: DEFAULT_START_DATE_ISO,
  groupBy: 'weekly',
  splitBy: 'none',
  comparePrevious: false,
  top10: false,
  showLabels: false,
  primaryColor: '#38BDF8',
  inventoryCategoryFilter: 'ALL',
};

export function ChartsView({
  state,
  isDark,
  onSaveChart,
  onDeleteChart,
  onUpdateChartOrderOrPin,
}: ChartsViewProps) {
  const prefersReduced = useReducedMotion();
  const { lang, tx, formatDate } = useLanguage();
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const sym = state.settings.currencySymbol;
  const [config, setConfig] = useState<ChartConfigData>(() => ({
    ...DEFAULT_CONFIG,
    customStart: addDaysISO(today, -29),
    customEnd: today,
  }));
  const [chartTitle, setChartTitle] = useState(() =>
    tx('Grafik Keuangan Bengkel', 'Workshop Financial Chart')
  );
  const [editingChartId, setEditingChartId] = useState<number | undefined>(undefined);
  const [deletingChart, setDeletingChart] = useState<SavedChartRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [pngSaved, setPngSaved] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pngTimerRef = useRef<number | null>(null);

  const chartTemplates = useMemo(() => getChartTemplatesLocalized(lang), [lang]);

  useEffect(() => {
    return () => {
      if (pngTimerRef.current !== null) {
        window.clearTimeout(pngTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setConfig((prev) =>
      prev.period === 'custom'
        ? prev
        : {
            ...prev,
            customStart: addDaysISO(today, -29),
            customEnd: today,
          }
    );
  }, [today]);

  const builtPreview = useMemo(
    () => buildChartSeries(config, state.transactions, state.parts, state.settings, today, lang),
    [config, state.transactions, state.parts, state.settings, today, lang]
  );

  const applyTemplate = (tplId: string) => {
    const tpl = chartTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setEditingChartId(undefined);
    setActiveTemplateId(tplId);
    setChartTitle(tpl.title);
    setConfig({
      ...DEFAULT_CONFIG,
      ...tpl.config,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chartTitle.trim()) return;
    await onSaveChart({
      id: editingChartId,
      title: chartTitle.trim(),
      config,
    });
    setSavedNotice(
      editingChartId
        ? tx(
            `Grafik "${chartTitle.trim()}" berhasil diperbarui.`,
            `Chart "${chartTitle.trim()}" has been updated.`
          )
        : tx(
            `Grafik "${chartTitle.trim()}" berhasil disimpan ke Grafik Saya.`,
            `Chart "${chartTitle.trim()}" saved to My Charts.`
          )
    );
    setEditingChartId(undefined);
    setTimeout(() => setSavedNotice(null), 3500);
  };

  const handleEditSaved = (chart: SavedChartRecord) => {
    setEditingChartId(chart.id);
    setChartTitle(chart.title);
    setConfig({ ...DEFAULT_CONFIG, ...chart.config });
  };

  const handleDuplicate = async (chart: SavedChartRecord) => {
    await onSaveChart({
      title: `${chart.title} (${tx('Salinan', 'Copy')})`,
      config: chart.config,
      isPinned: false,
    });
  };

  const moveChartOrder = async (idx: number, dir: -1 | 1) => {
    const sorted = [...state.savedCharts].sort((a, b) => a.pinOrder - b.pinOrder || a.id - b.id);
    const target = idx + dir;
    if (target < 0 || target >= sorted.length) return;
    const [moved] = sorted.splice(idx, 1);
    sorted.splice(target, 0, moved);
    await onUpdateChartOrderOrPin(sorted.map((c, i) => ({ id: c.id, pinOrder: i + 1 })));
  };

  const sortedSavedCharts = [...state.savedCharts].sort(
    (a, b) => a.pinOrder - b.pinOrder || a.id - b.id
  );

  const sourceLabels: Record<string, string> = useMemo(
    () => ({
      pendapatan: tx('Pendapatan', 'Revenue'),
      hpp: tx('HPP', 'COGS'),
      laba_kotor: tx('Laba Kotor', 'Gross Profit'),
      laba_bersih: tx('Laba Bersih', 'Net Income'),
      laba_kotor_vs_bersih: tx('Laba Kotor vs Bersih', 'Gross Profit vs. Net'),
      biaya_ongkir: tx('Biaya Ongkir', 'Shipping Expense'),
      saldo_kas: tx('Saldo Kas', 'Cash Balance'),
      nilai_persediaan: tx('Nilai Persediaan', 'Inventory Value'),
      jumlah_stok: tx('Jumlah Stok', 'Stock Quantity'),
      pergerakan_part: tx('Pergerakan Komponen', 'Part Movement'),
      pemakaian_part: tx('Pemakaian Komponen', 'Part Usage'),
    }),
    [tx]
  );

  const chartTypeLabels: Record<string, string> = useMemo(
    () => ({
      line: tx('Garis', 'Line'),
      bar: tx('Batang', 'Bar'),
      stacked_bar: tx('Batang Bertumpuk', 'Stacked Bar'),
      horizontal_bar: tx('Batang Horizontal', 'Horizontal Bar'),
      pie: tx('Lingkaran (Pie)', 'Pie'),
      doughnut: tx('Donat', 'Doughnut'),
      area: tx('Area', 'Area'),
    }),
    [tx]
  );

  const periodLabels: Record<string, string> = useMemo(
    () => ({
      '7d': tx('7 Hari', '7 Days'),
      '30d': tx('30 Hari', '30 Days'),
      '3m': tx('3 Bulan', '3 Months'),
      ytd: tx('Tahun Berjalan', 'Year to Date'),
      custom: tx('Kustom', 'Custom'),
    }),
    [tx]
  );

  const fieldClass =
    'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100';

  return (
    <div className="space-y-7">
      <div>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
          {tx('Pembuat Grafik', 'Chart Builder')}
        </h2>
        <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
          {tx(
            'Buat, pratinjau secara langsung, simpan, unduh PNG, atau sematkan grafik transaksi bengkel ke Dasbor.',
            'Build, live-preview, save, export PNGs, or pin workshop financial charts directly to your Dashboard.'
          )}
        </p>
      </div>

      {/* 7 One-Click Templates */}
      <SurfaceCard hoverScale={1.006} className="surface-card surface-tint-violet rounded-2xl p-5 shadow-xs">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white shadow-sm flex items-center justify-center shrink-0">
            <BarChart3 className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              {tx('Templat Siap Pakai (Sekali Klik)', 'Ready-to-Use Templates (One Click)')}
            </h3>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {chartTemplates.map((tpl, idx) => {
            const isActive = activeTemplateId === tpl.id;
            const swatchColor = SERIES_PALETTE[idx % SERIES_PALETTE.length];
            return (
              <motion.button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl.id)}
                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.18,
                  delay: Math.min(idx * 0.025, 0.16),
                  ease: IOS_EASE,
                }}
                whileHover={prefersReduced ? undefined : { y: -2, scale: 1.02 }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                className={`relative inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-sky-500/60 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-[#0B111D] hover:border-sky-500 hover:bg-sky-500/10 text-slate-700 dark:text-slate-200'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="chart-template-active"
                    transition={IOS_SNAPPY_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-sky-500/15 border border-sky-500/50"
                  />
                )}
                <span
                  className="relative z-10 h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: swatchColor }}
                />
                <span className="relative z-10">{tpl.title}</span>
              </motion.button>
            );
          })}
        </div>
      </SurfaceCard>

      {/* Builder Grid: Config Controls + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <SurfaceCard hoverScale={1.005} className="xl:col-span-5 surface-card rounded-2xl p-6 shadow-xs">
          <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label
              htmlFor="cb-title"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Judul Grafik', 'Chart Title')}
            </label>
            <input
              id="cb-title"
              type="text"
              value={chartTitle}
              onChange={(e) => setChartTitle(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cb-source"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('1. Sumber Data', '1. Data Source')}
              </label>
              <select
                id="cb-source"
                value={config.source}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    source: e.target.value as ChartConfigData['source'],
                  }))
                }
                className={fieldClass}
              >
                <option value="pendapatan">{tx('Pendapatan (Jasa, Dagang, Lain-Lain)', 'Revenue (Service, Sales, Other)')}</option>
                <option value="hpp">{tx('Harga Pokok Penjualan (HPP)', 'Cost of Goods Sold (COGS)')}</option>
                <option value="laba_kotor">{tx('Laba Kotor', 'Gross Profit')}</option>
                <option value="laba_bersih">{tx('Laba Bersih', 'Net Income')}</option>
                <option value="laba_kotor_vs_bersih">{tx('Laba Kotor vs Laba Bersih', 'Gross Profit vs. Net Income')}</option>
                <option value="biaya_ongkir">{tx('Biaya Pengiriman', 'Shipping Expense')}</option>
                <option value="saldo_kas">{tx('Saldo Kas', 'Cash Balance')}</option>
                <option value="nilai_persediaan">{tx('Nilai Persediaan', 'Inventory Value')}</option>
                <option value="jumlah_stok">{tx('Jumlah Stok per Komponen/Kategori', 'Stock Qty by Part/Category')}</option>
                <option value="pergerakan_part">{tx('Pergerakan Komponen (Cepat/Menengah/Lambat)', 'Part Movement (Fast/Med/Slow)')}</option>
                <option value="pemakaian_part">{tx('Pemakaian / Penjualan Komponen', 'Component Usage / Sales')}</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="cb-type"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('2. Jenis Grafik', '2. Chart Type')}
              </label>
              <select
                id="cb-type"
                value={config.chartType}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    chartType: e.target.value as ChartConfigData['chartType'],
                  }))
                }
                className={fieldClass}
              >
                <option value="line">{tx('Garis', 'Line')}</option>
                <option value="bar">{tx('Batang', 'Bar')}</option>
                <option value="stacked_bar">{tx('Batang Bertumpuk', 'Stacked Bar')}</option>
                <option value="horizontal_bar">{tx('Batang Horizontal', 'Horizontal Bar')}</option>
                <option value="pie">{tx('Lingkaran (Pie)', 'Pie')}</option>
                <option value="doughnut">{tx('Donat', 'Doughnut')}</option>
                <option value="area">{tx('Area', 'Area')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cb-period"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('3. Periode', '3. Period')}
              </label>
              <select
                id="cb-period"
                value={config.period}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    period: e.target.value as ChartConfigData['period'],
                  }))
                }
                className={fieldClass}
              >
                <option value="7d">{tx('7 Hari Terakhir', 'Last 7 Days')}</option>
                <option value="30d">{tx('30 Hari Terakhir', 'Last 30 Days')}</option>
                <option value="3m">{tx('3 Bulan Terakhir', 'Last 3 Months')}</option>
                <option value="ytd">{tx('Tahun Berjalan (YTD)', 'Year to Date (YTD)')}</option>
                <option value="custom">{tx('Rentang Tanggal Kustom', 'Custom Date Range')}</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="cb-group"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('4. Pengelompokan', '4. Grouping')}
              </label>
              <select
                id="cb-group"
                value={config.groupBy}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    groupBy: e.target.value as ChartConfigData['groupBy'],
                  }))
                }
                className={fieldClass}
              >
                <option value="daily">{tx('Harian', 'Daily')}</option>
                <option value="weekly">{tx('Mingguan', 'Weekly')}</option>
                <option value="monthly">{tx('Bulanan', 'Monthly')}</option>
              </select>
            </div>
          </div>

          {config.period === 'custom' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {tx('Tanggal Mulai', 'Start Date')}
                </label>
                <input
                  type="date"
                  value={config.customStart || addDaysISO(today, -29)}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, customStart: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {tx('Tanggal Akhir', 'End Date')}
                </label>
                <input
                  type="date"
                  value={config.customEnd || today}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, customEnd: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cb-split"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('5. Pemecahan Seri (Opsional)', '5. Series Breakdown (Optional)')}
              </label>
              <select
                id="cb-split"
                value={config.splitBy}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    splitBy: e.target.value as ChartConfigData['splitBy'],
                  }))
                }
                className={fieldClass}
              >
                <option value="none">{tx('Tanpa Pemecahan', 'No Breakdown')}</option>
                <option value="revenue_type">{tx('Per Jenis Pendapatan', 'By Revenue Stream')}</option>
                <option value="category">{tx('Per Kategori Persediaan', 'By Inventory Category')}</option>
                <option value="part">{tx('Per Nama Komponen', 'By Component Name')}</option>
              </select>
            </div>

            {(config.source === 'nilai_persediaan' || config.source === 'jumlah_stok') && (
              <div>
                <label
                  htmlFor="cb-cat-filter"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Filter Kategori Persediaan', 'Inventory Category Filter')}
                </label>
                <select
                  id="cb-cat-filter"
                  value={config.inventoryCategoryFilter || 'ALL'}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, inventoryCategoryFilter: e.target.value }))
                  }
                  className={fieldClass}
                >
                  <option value="ALL">{tx('Semua Kategori', 'All Categories')}</option>
                  {PART_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {tx('6. Opsi Tambahan & Warna', '6. Display Options & Color')}
            </p>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.comparePrevious}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, comparePrevious: e.target.checked }))
                  }
                  className="rounded border-slate-400 text-sky-600"
                />
                <span>{tx('Bandingkan periode sebelumnya', 'Compare previous period')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.top10}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, top10: e.target.checked }))
                  }
                  className="rounded border-slate-400 text-sky-600"
                />
                <span>{tx('Tampilkan 10 teratas', 'Show top 10')}</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.showLabels}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, showLabels: e.target.checked }))
                  }
                  className="rounded border-slate-400 text-sky-600"
                />
                <span>{tx('Tampilkan label nilai', 'Show value labels')}</span>
              </label>
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <span className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300">
                {tx('Warna Utama:', 'Primary Color:')}
              </span>
              {SERIES_PALETTE.slice(0, 6).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, primaryColor: color }))}
                  aria-label={tx(`Pilih warna ${color}`, `Select color ${color}`)}
                  className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${
                    config.primaryColor === color
                      ? 'border-white ring-2 ring-sky-500 scale-110'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <AnimatePresence>
            {savedNotice && (
              <motion.p
                key={savedNotice}
                initial={prefersReduced ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18, ease: IOS_EASE }}
                className="text-xs sm:text-sm font-semibold text-emerald-600 dark:text-emerald-400"
              >
                {savedNotice}
              </motion.p>
            )}
          </AnimatePresence>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-sky-500/25 transition-all active:scale-95"
            >
              <Save className="h-4 w-4" />
              <span>
                {editingChartId
                  ? tx('Perbarui Grafik', 'Update Chart')
                  : tx('Simpan Grafik', 'Save Chart')}
              </span>
            </button>
            {editingChartId && (
              <button
                type="button"
                onClick={() => {
                  setEditingChartId(undefined);
                  setChartTitle(tx('Grafik Baru', 'New Chart'));
                  setConfig(DEFAULT_CONFIG);
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold transition-all active:scale-95"
              >
                {tx('Batal Edit', 'Cancel Edit')}
              </button>
            )}
          </div>
          </form>
        </SurfaceCard>

        {/* Live Preview Panel */}
        <SurfaceCard hoverScale={1.005} className="xl:col-span-7 surface-card surface-tint-sky rounded-2xl p-6 flex flex-col justify-between shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                {tx('Pratinjau', 'Preview')}: {chartTitle || tx('Grafik', 'Chart')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-num">
                {tx('Periode data', 'Data period')}: {formatDate(builtPreview.startDate)}{' '}
                {tx('s.d.', 'to')} {formatDate(builtPreview.endDate)}
              </p>
            </div>
            <motion.button
              type="button"
              disabled={builtPreview.isEmpty}
              whileTap={prefersReduced || builtPreview.isEmpty ? undefined : { scale: 0.94 }}
              onClick={() => {
                exportChartCanvasPng(previewCanvasRef.current, chartTitle || 'chart', isDark);
                setPngSaved(true);
                if (pngTimerRef.current !== null) {
                  window.clearTimeout(pngTimerRef.current);
                }
                pngTimerRef.current = window.setTimeout(() => setPngSaved(false), 1800);
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold disabled:opacity-40 transition-colors ${
                pngSaved
                  ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                  : 'border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                {pngSaved ? (
                  <motion.span
                    key="png-ok"
                    initial={prefersReduced ? false : { opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={prefersReduced ? undefined : { opacity: 0, scale: 0.8 }}
                    transition={IOS_SNAPPY_SPRING}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Check className="h-4 w-4" />
                    <span>{tx('PNG Diunduh!', 'PNG Downloaded!')}</span>
                  </motion.span>
                ) : (
                  <motion.span
                    key="png-idle"
                    initial={prefersReduced ? false : { opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={prefersReduced ? undefined : { opacity: 0, scale: 0.85 }}
                    transition={IOS_SNAPPY_SPRING}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Download className="h-4 w-4" />
                    <span>{tx('Unduh PNG', 'Download PNG')}</span>
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.button>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${config.source}-${config.chartType}-${config.period}-${config.groupBy}-${config.splitBy}-${config.inventoryCategoryFilter ?? 'ALL'}-${lang}`}
              initial={prefersReduced ? false : { opacity: 0, y: 8, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -6, scale: 0.99 }}
              transition={{ duration: 0.2, ease: IOS_EASE }}
            >
              <ChartCanvas
                built={builtPreview}
                chartType={config.chartType}
                source={config.source}
                showLabels={config.showLabels}
                currencySymbol={sym}
                isDark={isDark}
                heightClass="h-96"
                onExposeCanvas={(c) => {
                  previewCanvasRef.current = c;
                }}
              />
            </motion.div>
          </AnimatePresence>
        </SurfaceCard>
      </div>

      {/* Saved Charts List ("Grafik Saya") */}
      <section className="space-y-3.5">
        <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
          {tx('Grafik Saya', 'My Charts')} ({sortedSavedCharts.length})
        </h3>
        {sortedSavedCharts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-sm text-slate-500">
            {tx(
              'Belum ada grafik tersimpan. Gunakan penyusun grafik di atas untuk membuat grafik pertama.',
              'No saved charts yet. Use the builder above to create your first chart.'
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <AnimatePresence initial={false}>
              {sortedSavedCharts.map((chart, idx) => (
                <StaggerCard
                  key={chart.id}
                  index={idx}
                  layout
                  hoverScale={1.015}
                  className={`surface-card rounded-2xl p-5 flex flex-col justify-between gap-3 shadow-xs ${
                    chart.isPinned ? 'surface-tint-sky border-sky-500/35' : ''
                  }`}
                >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: chart.config.primaryColor || '#0ea5e9' }}
                      />
                      <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                        {chart.title}
                      </h4>
                    </div>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-md shrink-0 ${
                        chart.isPinned
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {chart.isPinned
                        ? tx('Disematkan', 'Pinned')
                        : tx('Tersimpan', 'Saved')}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    {sourceLabels[chart.config.source] || chart.config.source} ·{' '}
                    {chartTypeLabels[chart.config.chartType] || chart.config.chartType} ·{' '}
                    {periodLabels[chart.config.period] || chart.config.period}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateChartOrderOrPin([
                          { id: chart.id, isPinned: !chart.isPinned },
                        ])
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold ${
                        chart.isPinned
                          ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                          : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {chart.isPinned ? (
                        <>
                          <PinOff className="h-3 w-3" />
                          <span>{tx('Lepas Sematan', 'Unpin')}</span>
                        </>
                      ) : (
                        <>
                          <Pin className="h-3 w-3" />
                          <span>{tx('Sematkan ke Dasbor', 'Pin to Dashboard')}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => moveChartOrder(idx, -1)}
                      disabled={idx === 0}
                      aria-label={tx(`Naikkan urutan ${chart.title}`, `Move ${chart.title} up`)}
                      className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition-all active:scale-90"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveChartOrder(idx, 1)}
                      disabled={idx === sortedSavedCharts.length - 1}
                      aria-label={tx(`Turunkan urutan ${chart.title}`, `Move ${chart.title} down`)}
                      className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition-all active:scale-90"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleEditSaved(chart)}
                      aria-label={tx(`Ubah grafik ${chart.title}`, `Edit chart ${chart.title}`)}
                      className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all active:scale-90"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(chart)}
                      aria-label={tx(`Gandakan grafik ${chart.title}`, `Duplicate chart ${chart.title}`)}
                      className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all active:scale-90"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingChart(chart)}
                      aria-label={tx(`Hapus grafik ${chart.title}`, `Delete chart ${chart.title}`)}
                      className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 transition-all active:scale-90"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                </StaggerCard>
              ))}
            </AnimatePresence>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deletingChart)}
        title={tx('Hapus Grafik Tersimpan?', 'Delete Saved Chart?')}
        message={
          deletingChart
            ? tx(
                `Grafik "${deletingChart.title}" akan dihapus dari Grafik Saya dan dilepas dari Dasbor.`,
                `Chart "${deletingChart.title}" will be permanently removed from My Charts and unpinned from the Dashboard.`
              )
            : ''
        }
        confirmLabel={tx('Ya, Hapus Grafik', 'Yes, Delete Chart')}
        tone="danger"
        busy={deletingBusy}
        onCancel={() => setDeletingChart(null)}
        onConfirm={async () => {
          if (!deletingChart) return;
          setDeletingBusy(true);
          try {
            await onDeleteChart(deletingChart.id);
            setDeletingChart(null);
          } finally {
            setDeletingBusy(false);
          }
        }}
      />
    </div>
  );
}
