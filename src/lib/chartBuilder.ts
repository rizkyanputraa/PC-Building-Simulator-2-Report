import type { ChartConfigData } from '../db/schema.ts';
import {
  computeBalanceSheet,
  computeIncomeStatement,
  computeInventoryTotalsFromParts,
  computePartMovements,
  type PartRecord,
  type TransactionRecord,
  type WorkshopSettingsRecord,
} from './accounting.ts';
import { PART_CATEGORIES, addDaysISO } from './constants.ts';
import type { AppLanguage } from './i18n.ts';

export interface ChartDataset {
  label: string;
  data: number[];
  backgroundColor: string | string[];
  borderColor: string | string[];
  borderWidth?: number;
  borderDash?: number[];
  fill?: boolean;
  tension?: number;
  stack?: string;
}

export interface BuiltChartResult {
  labels: string[];
  datasets: ChartDataset[];
  isEmpty: boolean;
  startDate: string;
  endDate: string;
}

export interface ChartTemplatePreset {
  id: string;
  title: string;
  description: string;
  config: ChartConfigData;
}

export const SERIES_PALETTE = [
  '#38BDF8', // Sky
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#A855F7', // Purple
  '#F43F5E', // Rose
  '#06B6D4', // Cyan
  '#84CC16', // Lime
  '#EC4899', // Pink
  '#6366F1', // Indigo
  '#FB923C', // Orange
];

export const CHART_TEMPLATES: ChartTemplatePreset[] = [
  {
    id: 'tren-pendapatan',
    title: 'Tren Pendapatan per Jenis',
    description: 'Jasa servis, penjualan rakitan, dan penjualan part.',
    config: {
      source: 'pendapatan',
      chartType: 'stacked_bar',
      period: '30d',
      groupBy: 'weekly',
      splitBy: 'revenue_type',
      comparePrevious: false,
      top10: false,
      showLabels: false,
      primaryColor: '#38BDF8',
    },
  },
  {
    id: 'laba-kotor-vs-bersih',
    title: 'Laba Kotor vs Laba Bersih',
    description: 'Perbandingan tren profitabilitas bengkel per minggu.',
    config: {
      source: 'laba_kotor_vs_bersih',
      chartType: 'line',
      period: '30d',
      groupBy: 'weekly',
      splitBy: 'none',
      comparePrevious: false,
      top10: false,
      showLabels: false,
      primaryColor: '#10B981',
    },
  },
  {
    id: 'komposisi-pendapatan',
    title: 'Komposisi Pendapatan',
    description: 'Proporsi Pendapatan Jasa, Dagang, dan Lain-Lain.',
    config: {
      source: 'pendapatan',
      chartType: 'doughnut',
      period: '30d',
      groupBy: 'monthly',
      splitBy: 'revenue_type',
      comparePrevious: false,
      top10: false,
      showLabels: true,
      primaryColor: '#38BDF8',
    },
  },
  {
    id: 'nilai-persediaan-kategori',
    title: 'Nilai Persediaan per Kategori',
    description: 'Distribusi nilai stok part aktif di gudang.',
    config: {
      source: 'nilai_persediaan',
      chartType: 'horizontal_bar',
      period: '30d',
      groupBy: 'daily',
      splitBy: 'category',
      comparePrevious: false,
      top10: true,
      showLabels: true,
      primaryColor: '#06B6D4',
    },
  },
  {
    id: 'pergerakan-kas',
    title: 'Pergerakan Saldo Kas',
    description: 'Saldo kas kumulatif bengkel sepanjang periode.',
    config: {
      source: 'saldo_kas',
      chartType: 'area',
      period: '30d',
      groupBy: 'daily',
      splitBy: 'none',
      comparePrevious: false,
      top10: false,
      showLabels: false,
      primaryColor: '#38BDF8',
    },
  },
  {
    id: 'top-10-part',
    title: 'Top 10 Part Paling Sering Dipakai',
    description: 'Part dengan kuantitas keluar terbanyak (servis/rakit/jual).',
    config: {
      source: 'pemakaian_part',
      chartType: 'horizontal_bar',
      period: '30d',
      groupBy: 'daily',
      splitBy: 'part',
      comparePrevious: false,
      top10: true,
      showLabels: true,
      primaryColor: '#F59E0B',
    },
  },
  {
    id: 'komposisi-pergerakan',
    title: 'Komposisi Fast / Medium / Slow Moving',
    description: 'Klasifikasi kecepatan pergerakan part 30 hari terakhir.',
    config: {
      source: 'pergerakan_part',
      chartType: 'pie',
      period: '30d',
      groupBy: 'daily',
      splitBy: 'none',
      comparePrevious: false,
      top10: false,
      showLabels: true,
      primaryColor: '#10B981',
    },
  },
];

export function getChartTemplatesLocalized(lang: AppLanguage = 'id'): ChartTemplatePreset[] {
  if (lang === 'id') return CHART_TEMPLATES;
  const enMeta: Record<string, { title: string; description: string }> = {
    'tren-pendapatan': {
      title: 'Revenue Trend by Stream',
      description: 'Service revenue, custom PC build sales, and parts sales.',
    },
    'laba-kotor-vs-bersih': {
      title: 'Gross Profit vs. Net Income',
      description: 'Weekly profitability trend across the workshop.',
    },
    'komposisi-pendapatan': {
      title: 'Revenue Composition',
      description: 'Share of Service, Merchandise, and Other Revenue.',
    },
    'nilai-persediaan-kategori': {
      title: 'Inventory Value by Category',
      description: 'Distribution of active component stock value in warehouse.',
    },
    'pergerakan-kas': {
      title: 'Cash Balance Movement',
      description: 'Cumulative workshop cash balance across the period.',
    },
    'top-10-part': {
      title: 'Top 10 Most Issued Components',
      description: 'Components with highest outbound volume across repairs, builds, and sales.',
    },
    'komposisi-pergerakan': {
      title: 'Fast / Medium / Slow Moving Breakdown',
      description: 'Component movement velocity classification over the last 30 days.',
    },
  };
  return CHART_TEMPLATES.map((tpl) => ({
    ...tpl,
    title: enMeta[tpl.id]?.title ?? tpl.title,
    description: enMeta[tpl.id]?.description ?? tpl.description,
  }));
}

export function resolvePeriodRange(
  config: Pick<ChartConfigData, 'period' | 'customStart' | 'customEnd'>,
  referenceDate: string
): { startDate: string; endDate: string } {
  const endDate =
    config.period === 'custom' && config.customEnd ? config.customEnd : referenceDate;

  let startDate = addDaysISO(endDate, -29);
  if (config.period === '7d') {
    startDate = addDaysISO(endDate, -6);
  } else if (config.period === '30d') {
    startDate = addDaysISO(endDate, -29);
  } else if (config.period === '3m') {
    startDate = addDaysISO(endDate, -89);
  } else if (config.period === 'ytd') {
    startDate = `${endDate.slice(0, 4)}-01-01`;
  } else if (config.period === 'custom' && config.customStart) {
    startDate = config.customStart;
  }

  return startDate <= endDate ? { startDate, endDate } : { startDate: endDate, endDate: startDate };
}

interface TimeBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
}

function getIsoWeekKey(dateISO: string): { key: string; start: string; end: string; label: string } {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay() || 7; // 1=Mon .. 7=Sun
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() - (dayOfWeek - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const start = monday.toISOString().slice(0, 10);
  const end = sunday.toISOString().slice(0, 10);
  const label = `${start.slice(8, 10)}/${start.slice(5, 7)}`;
  return { key: start, start, end, label };
}

export function buildTimeBuckets(
  startDate: string,
  endDate: string,
  groupBy: 'daily' | 'weekly' | 'monthly',
  lang: AppLanguage = 'id'
): TimeBucket[] {
  const buckets: TimeBucket[] = [];
  const seen = new Set<string>();
  let cursor = startDate;
  let guard = 0;
  const en = lang === 'en';

  while (cursor <= endDate && guard < 800) {
    guard++;
    if (groupBy === 'daily') {
      const label = `${cursor.slice(8, 10)}/${cursor.slice(5, 7)}`;
      buckets.push({ key: cursor, label, startDate: cursor, endDate: cursor });
      cursor = addDaysISO(cursor, 1);
    } else if (groupBy === 'weekly') {
      const wk = getIsoWeekKey(cursor);
      if (!seen.has(wk.key)) {
        seen.add(wk.key);
        buckets.push({
          key: wk.key,
          label: `${en ? 'Wk' : 'Mgg'} ${wk.label}`,
          startDate: wk.start < startDate ? startDate : wk.start,
          endDate: wk.end > endDate ? endDate : wk.end,
        });
      }
      cursor = addDaysISO(cursor, 1);
    } else {
      const ym = cursor.slice(0, 7);
      if (!seen.has(ym)) {
        seen.add(ym);
        const [yr, mo] = ym.split('-').map(Number);
        const lastDay = new Date(Date.UTC(yr, mo, 0)).toISOString().slice(0, 10);
        const monthNames = en
          ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
          : ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
        buckets.push({
          key: ym,
          label: `${monthNames[mo - 1]} ${yr}`,
          startDate: `${ym}-01` < startDate ? startDate : `${ym}-01`,
          endDate: lastDay > endDate ? endDate : lastDay,
        });
      }
      cursor = addDaysISO(cursor, 1);
    }
  }

  return buckets;
}

function getPreviousPeriodRange(startDate: string, endDate: string) {
  const s = new Date(startDate + 'T00:00:00Z').getTime();
  const e = new Date(endDate + 'T00:00:00Z').getTime();
  const days = Math.max(1, Math.round((e - s) / 86400000) + 1);
  return {
    prevStart: addDaysISO(startDate, -days),
    prevEnd: addDaysISO(startDate, -1),
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildChartSeries(
  config: ChartConfigData,
  transactions: TransactionRecord[],
  parts: PartRecord[],
  settings: Pick<WorkshopSettingsRecord, 'fastMovingMin' | 'mediumMovingMin'> &
    Partial<Pick<WorkshopSettingsRecord, 'movementWindowDays'>>,
  referenceDate: string,
  lang: AppLanguage = 'id'
): BuiltChartResult {
  const en = lang === 'en';
  const { startDate, endDate } = resolvePeriodRange(config, referenceDate);
  const isArea = config.chartType === 'area';
  const isPieLike = config.chartType === 'pie' || config.chartType === 'doughnut';
  const isCategoricalBar =
    config.chartType === 'horizontal_bar' &&
    (config.source === 'nilai_persediaan' ||
      config.source === 'jumlah_stok' ||
      config.source === 'pergerakan_part' ||
      config.source === 'pemakaian_part' ||
      config.splitBy === 'category' ||
      config.splitBy === 'part' ||
      config.splitBy === 'revenue_type');

  // 1. Snapshot / Breakdown sources (Inventory Value, Stock Count, Movement, Part Usage by Part/Category)
  if (config.source === 'pergerakan_part') {
    const movements = computePartMovements(parts, transactions, settings, endDate);
    const counts = {
      'Fast Moving': movements.filter((m) => m.status === 'Fast Moving').length,
      'Medium Moving': movements.filter((m) => m.status === 'Medium Moving').length,
      'Slow Moving': movements.filter((m) => m.status === 'Slow Moving').length,
    };
    const total = counts['Fast Moving'] + counts['Medium Moving'] + counts['Slow Moving'];
    const labels = ['Fast Moving', 'Medium Moving', 'Slow Moving'];
    const data = [counts['Fast Moving'], counts['Medium Moving'], counts['Slow Moving']];
    const colors = ['#10B981', '#F59E0B', '#F43F5E'];
    return {
      labels,
      datasets: [
        {
          label: en ? 'Component SKU Count' : 'Jumlah Jenis Komponen',
          data,
          backgroundColor: isPieLike ? colors : colors.map((c) => hexToRgba(c, 0.8)),
          borderColor: colors,
          borderWidth: 1.5,
        },
      ],
      isEmpty: total === 0,
      startDate,
      endDate,
    };
  }

  if (config.source === 'nilai_persediaan' || config.source === 'jumlah_stok') {
    const isValue = config.source === 'nilai_persediaan';
    if (config.splitBy === 'part') {
      let rows = parts
        .filter((p) =>
          config.inventoryCategoryFilter && config.inventoryCategoryFilter !== 'ALL'
            ? p.category === config.inventoryCategoryFilter
            : true
        )
        .map((p) => ({
          label: p.name,
          value: isValue ? p.stock * p.buyPrice : p.stock,
        }))
        .filter((r) => r.value > 0)
        .sort((a, b) => b.value - a.value);

      if (config.top10) rows = rows.slice(0, 10);
      const colors = rows.map((_, i) => SERIES_PALETTE[i % SERIES_PALETTE.length]);
      return {
        labels: rows.map((r) => r.label),
        datasets: [
          {
            label: isValue
              ? en
                ? 'Inventory Value'
                : 'Nilai Persediaan'
              : en
                ? 'Stock Units'
                : 'Jumlah Stok',
            data: rows.map((r) => r.value),
            backgroundColor: isPieLike ? colors : hexToRgba(config.primaryColor, 0.75),
            borderColor: isPieLike ? colors : config.primaryColor,
            borderWidth: 1.5,
            fill: isArea,
          },
        ],
        isEmpty: rows.length === 0,
        startDate,
        endDate,
      };
    }

    // Default or splitBy === 'category': group by category
    if (config.splitBy === 'category' || isPieLike || isCategoricalBar) {
      const inv = computeInventoryTotalsFromParts(parts);
      let rows = PART_CATEGORIES.map((cat) => ({
        label: cat,
        value: isValue ? inv.byCategory[cat]?.value ?? 0 : inv.byCategory[cat]?.units ?? 0,
      }))
        .filter((r) => r.value > 0)
        .sort((a, b) => b.value - a.value);

      if (config.top10) rows = rows.slice(0, 10);
      const colors = rows.map((_, i) => SERIES_PALETTE[i % SERIES_PALETTE.length]);
      return {
        labels: rows.map((r) => r.label),
        datasets: [
          {
            label: isValue
              ? en
                ? 'Inventory Value'
                : 'Nilai Persediaan'
              : en
                ? 'Stock Units'
                : 'Jumlah Unit Stok',
            data: rows.map((r) => r.value),
            backgroundColor: isPieLike ? colors : hexToRgba(config.primaryColor, 0.78),
            borderColor: isPieLike ? colors : config.primaryColor,
            borderWidth: 1.5,
            fill: isArea,
          },
        ],
        isEmpty: rows.length === 0,
        startDate,
        endDate,
      };
    }

    // Time series of Nilai Persediaan across buckets
    const buckets = buildTimeBuckets(startDate, endDate, config.groupBy, lang);
    const data = buckets.map((b) => computeBalanceSheet(transactions, b.endDate).persediaanTotal);
    const hasData = transactions.some((tx) => tx.date <= endDate);
    return {
      labels: buckets.map((b) => b.label),
      datasets: [
        {
          label: en ? 'Inventory Value' : 'Nilai Persediaan',
          data,
          backgroundColor: isArea ? hexToRgba(config.primaryColor, 0.2) : hexToRgba(config.primaryColor, 0.78),
          borderColor: config.primaryColor,
          borderWidth: 2,
          fill: isArea,
          tension: 0.3,
        },
      ],
      isEmpty: !hasData,
      startDate,
      endDate,
    };
  }

  // 2. Part usage / sales breakdown by part or category
  if (
    config.source === 'pemakaian_part' &&
    (config.splitBy === 'part' || config.splitBy === 'category' || isPieLike || isCategoricalBar)
  ) {
    const periodTxs = transactions.filter(
      (tx) =>
        tx.date >= startDate &&
        tx.date <= endDate &&
        (tx.type === 'pemakaian_part' || tx.type === 'penjualan_part')
    );

    const map = new Map<string, number>();
    for (const tx of periodTxs) {
      const key =
        config.splitBy === 'category'
          ? tx.partCategory || tx.category || (en ? 'Other' : 'Lainnya')
          : tx.partName || tx.description;
      map.set(key, (map.get(key) ?? 0) + Math.abs(tx.qty ?? 1));
    }

    let rows = Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    if (config.top10) rows = rows.slice(0, 10);

    const colors = rows.map((_, i) => SERIES_PALETTE[i % SERIES_PALETTE.length]);
    return {
      labels: rows.map((r) => r.label),
      datasets: [
        {
          label: en ? 'Units Issued' : 'Jumlah Unit Keluar',
          data: rows.map((r) => r.value),
          backgroundColor: isPieLike ? colors : hexToRgba(config.primaryColor, 0.8),
          borderColor: isPieLike ? colors : config.primaryColor,
          borderWidth: 1.5,
        },
      ],
      isEmpty: rows.length === 0,
      startDate,
      endDate,
    };
  }

  // 3. Pie / Doughnut / Categorical for Pendapatan or other period totals
  if (isPieLike) {
    const periodTxs = transactions.filter((tx) => tx.date >= startDate && tx.date <= endDate);
    if (config.source === 'pendapatan') {
      const stmt = computeIncomeStatement(transactions, startDate, endDate);
      const rows = [
        { label: en ? 'Service Revenue' : 'Pendapatan Jasa', value: stmt.pendapatanJasa },
        { label: en ? 'Merchandise Revenue' : 'Pendapatan Dagang', value: stmt.pendapatanDagang },
        { label: en ? 'Other Revenue (Parts)' : 'Pendapatan Lain-Lain (Komponen)', value: stmt.pendapatanLain },
      ].filter((r) => r.value > 0);
      return {
        labels: rows.map((r) => r.label),
        datasets: [
          {
            label: en ? 'Revenue Composition' : 'Komposisi Pendapatan',
            data: rows.map((r) => r.value),
            backgroundColor: ['#38BDF8', '#10B981', '#F59E0B'],
            borderColor: ['#0EA5E9', '#059669', '#D97706'],
            borderWidth: 1.5,
          },
        ],
        isEmpty: rows.length === 0,
        startDate,
        endDate,
      };
    }

    // Generic pie by category for HPP / Ongkir / etc.
    const map = new Map<string, number>();
    for (const tx of periodTxs) {
      if (
        config.source === 'hpp' &&
        (tx.type === 'pemakaian_part' ||
          tx.type === 'penjualan_part' ||
          tx.type === 'penjualan_pc_bekas')
      ) {
        const val =
          tx.type === 'pemakaian_part' ? tx.nominal : (tx.qty ?? 1) * (tx.unitPrice ?? 0);
        const cat =
          tx.type === 'penjualan_pc_bekas'
            ? en
              ? 'Refurbished Used PC'
              : 'PC Bekas Rekondisi'
            : tx.partCategory || tx.category;
        map.set(cat, (map.get(cat) ?? 0) + val);
      } else if (config.source === 'biaya_ongkir' && tx.type === 'biaya_ongkir') {
        map.set(tx.category, (map.get(tx.category) ?? 0) + tx.nominal);
      }
    }
    let rows = Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);
    if (config.top10) rows = rows.slice(0, 10);
    const colors = rows.map((_, i) => SERIES_PALETTE[i % SERIES_PALETTE.length]);
    return {
      labels: rows.map((r) => r.label),
      datasets: [
        {
          label: en ? 'Distribution' : 'Distribusi',
          data: rows.map((r) => r.value),
          backgroundColor: colors,
          borderColor: colors,
          borderWidth: 1.5,
        },
      ],
      isEmpty: rows.length === 0,
      startDate,
      endDate,
    };
  }

  // 4. Time-series sources across buckets
  const buckets = buildTimeBuckets(startDate, endDate, config.groupBy, lang);
  const periodTxs = transactions.filter((tx) => tx.date >= startDate && tx.date <= endDate);

  const hasRelevantTx =
    config.source === 'saldo_kas'
      ? transactions.some((tx) => tx.date <= endDate)
      : periodTxs.length > 0;

  if (!hasRelevantTx) {
    return {
      labels: buckets.map((b) => b.label),
      datasets: [],
      isEmpty: true,
      startDate,
      endDate,
    };
  }

  const labels = buckets.map((b) => b.label);
  const datasets: ChartDataset[] = [];
  const isStacked = config.chartType === 'stacked_bar';

  if (config.source === 'pendapatan' && config.splitBy === 'revenue_type') {
    const jasa = buckets.map(
      (b) => computeIncomeStatement(transactions, b.startDate, b.endDate).pendapatanJasa
    );
    const dagang = buckets.map(
      (b) => computeIncomeStatement(transactions, b.startDate, b.endDate).pendapatanDagang
    );
    const lain = buckets.map(
      (b) => computeIncomeStatement(transactions, b.startDate, b.endDate).pendapatanLain
    );
    datasets.push(
      {
        label: en ? 'Service Revenue' : 'Pendapatan Jasa',
        data: jasa,
        backgroundColor: isArea ? hexToRgba('#38BDF8', 0.25) : '#38BDF8',
        borderColor: '#38BDF8',
        borderWidth: 2,
        fill: isArea,
        tension: 0.3,
        stack: isStacked ? 'rev' : undefined,
      },
      {
        label: en ? 'Merchandise Revenue' : 'Pendapatan Dagang',
        data: dagang,
        backgroundColor: isArea ? hexToRgba('#10B981', 0.25) : '#10B981',
        borderColor: '#10B981',
        borderWidth: 2,
        fill: isArea,
        tension: 0.3,
        stack: isStacked ? 'rev' : undefined,
      },
      {
        label: en ? 'Other Revenue' : 'Pendapatan Lain-Lain',
        data: lain,
        backgroundColor: isArea ? hexToRgba('#F59E0B', 0.25) : '#F59E0B',
        borderColor: '#F59E0B',
        borderWidth: 2,
        fill: isArea,
        tension: 0.3,
        stack: isStacked ? 'rev' : undefined,
      }
    );
  } else if (config.source === 'laba_kotor_vs_bersih') {
    const grossData = buckets.map(
      (b) => computeIncomeStatement(transactions, b.startDate, b.endDate).labaKotor
    );
    const netData = buckets.map(
      (b) => computeIncomeStatement(transactions, b.startDate, b.endDate).labaBersih
    );
    datasets.push(
      {
        label: en ? 'Gross Profit' : 'Laba Kotor',
        data: grossData,
        backgroundColor: isArea ? hexToRgba('#38BDF8', 0.2) : hexToRgba('#38BDF8', 0.78),
        borderColor: '#38BDF8',
        borderWidth: 2,
        fill: isArea,
        tension: 0.3,
      },
      {
        label: en ? 'Net Income' : 'Laba Bersih',
        data: netData,
        backgroundColor: isArea ? hexToRgba('#10B981', 0.2) : hexToRgba('#10B981', 0.78),
        borderColor: '#10B981',
        borderWidth: 2,
        fill: isArea,
        tension: 0.3,
      }
    );
  } else {
    const computeBucketMetric = (txs: TransactionRecord[], bStart: string, bEnd: string): number => {
      const stmt = computeIncomeStatement(txs, bStart, bEnd);
      switch (config.source) {
        case 'pendapatan':
          return stmt.totalPendapatan;
        case 'hpp':
          return stmt.hpp;
        case 'laba_kotor':
          return stmt.labaKotor;
        case 'laba_bersih':
          return stmt.labaBersih;
        case 'biaya_ongkir':
          return stmt.biayaOngkir;
        case 'saldo_kas':
          return computeBalanceSheet(txs, bEnd).kas;
        case 'pemakaian_part':
          return txs
            .filter(
              (tx) =>
                tx.date >= bStart &&
                tx.date <= bEnd &&
                (tx.type === 'pemakaian_part' || tx.type === 'penjualan_part')
            )
            .reduce((acc, tx) => acc + Math.abs(tx.qty ?? 1), 0);
        default:
          return 0;
      }
    };

    const sourceLabels: Record<string, string> = en
      ? {
          pendapatan: 'Total Revenue',
          hpp: 'COGS',
          laba_kotor: 'Gross Profit',
          laba_bersih: 'Net Income',
          biaya_ongkir: 'Shipping Expense',
          saldo_kas: 'Cash Balance',
          pemakaian_part: 'Component Units Issued',
        }
      : {
          pendapatan: 'Total Pendapatan',
          hpp: 'HPP',
          laba_kotor: 'Laba Kotor',
          laba_bersih: 'Laba Bersih',
          biaya_ongkir: 'Biaya Ongkos Kirim',
          saldo_kas: 'Saldo Kas',
          pemakaian_part: 'Unit Komponen Keluar',
        };

    const mainData = buckets.map((b) => computeBucketMetric(transactions, b.startDate, b.endDate));
    const allZero =
      config.source !== 'saldo_kas' &&
      mainData.every((v) => v === 0);

    if (allZero) {
      return {
        labels,
        datasets: [],
        isEmpty: true,
        startDate,
        endDate,
      };
    }

    datasets.push({
      label: sourceLabels[config.source] || config.source,
      data: mainData,
      backgroundColor: isArea
        ? hexToRgba(config.primaryColor, 0.22)
        : hexToRgba(config.primaryColor, 0.8),
      borderColor: config.primaryColor,
      borderWidth: 2,
      fill: isArea,
      tension: 0.3,
    });

    if (config.comparePrevious) {
      const { prevStart, prevEnd } = getPreviousPeriodRange(startDate, endDate);
      const prevBuckets = buildTimeBuckets(prevStart, prevEnd, config.groupBy, lang);
      const prevData = buckets.map((_, idx) => {
        const pb = prevBuckets[idx];
        return pb ? computeBucketMetric(transactions, pb.startDate, pb.endDate) : 0;
      });
      datasets.push({
        label: `${sourceLabels[config.source] || config.source} (${en ? 'Prior Period' : 'Periode Sebelumnya'})`,
        data: prevData,
        backgroundColor: 'rgba(148, 163, 184, 0.28)',
        borderColor: '#94A3B8',
        borderWidth: 2,
        borderDash: [5, 5],
        fill: false,
        tension: 0.3,
      });
    }
  }

  return {
    labels,
    datasets,
    isEmpty: datasets.length === 0,
    startDate,
    endDate,
  };
}
