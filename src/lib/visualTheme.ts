export type VisualTone =
  | 'sky'
  | 'emerald'
  | 'amber'
  | 'indigo'
  | 'violet'
  | 'rose'
  | 'cyan'
  | 'orange'
  | 'teal'
  | 'fuchsia'
  | 'slate';

export interface CategoryVisualStyle {
  tone: VisualTone;
  badgeClass: string;
  iconBgClass: string;
  dotClass: string;
  barClass: string;
  textClass: string;
  hex: string;
}

const TONE_STYLES: Record<VisualTone, Omit<CategoryVisualStyle, 'tone'>> = {
  sky: {
    badgeClass:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25',
    iconBgClass:
      'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/25',
    dotClass: 'bg-sky-500',
    barClass: 'bg-gradient-to-r from-sky-500 to-cyan-400',
    textClass: 'text-sky-600 dark:text-sky-400',
    hex: '#0ea5e9',
  },
  emerald: {
    badgeClass:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25',
    iconBgClass:
      'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25',
    dotClass: 'bg-emerald-500',
    barClass: 'bg-gradient-to-r from-emerald-500 to-teal-400',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    hex: '#10b981',
  },
  amber: {
    badgeClass:
      'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25',
    iconBgClass:
      'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25',
    dotClass: 'bg-amber-500',
    barClass: 'bg-gradient-to-r from-amber-500 to-orange-400',
    textClass: 'text-amber-600 dark:text-amber-400',
    hex: '#f59e0b',
  },
  indigo: {
    badgeClass:
      'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25',
    iconBgClass:
      'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm shadow-indigo-500/25',
    dotClass: 'bg-indigo-500',
    barClass: 'bg-gradient-to-r from-indigo-500 to-sky-400',
    textClass: 'text-indigo-600 dark:text-indigo-400',
    hex: '#6366f1',
  },
  violet: {
    badgeClass:
      'bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25',
    iconBgClass:
      'bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm shadow-violet-500/25',
    dotClass: 'bg-violet-500',
    barClass: 'bg-gradient-to-r from-violet-500 to-fuchsia-400',
    textClass: 'text-violet-600 dark:text-violet-400',
    hex: '#8b5cf6',
  },
  rose: {
    badgeClass:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25',
    iconBgClass:
      'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/25',
    dotClass: 'bg-rose-500',
    barClass: 'bg-gradient-to-r from-rose-500 to-pink-400',
    textClass: 'text-rose-600 dark:text-rose-400',
    hex: '#f43f5e',
  },
  cyan: {
    badgeClass:
      'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25',
    iconBgClass:
      'bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm shadow-cyan-500/25',
    dotClass: 'bg-cyan-500',
    barClass: 'bg-gradient-to-r from-cyan-500 to-teal-400',
    textClass: 'text-cyan-600 dark:text-cyan-400',
    hex: '#06b6d4',
  },
  orange: {
    badgeClass:
      'bg-orange-500/12 text-orange-700 dark:text-orange-300 border border-orange-500/25',
    iconBgClass:
      'bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-sm shadow-orange-500/25',
    dotClass: 'bg-orange-500',
    barClass: 'bg-gradient-to-r from-orange-500 to-amber-400',
    textClass: 'text-orange-600 dark:text-orange-400',
    hex: '#f97316',
  },
  teal: {
    badgeClass:
      'bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-teal-500/25',
    iconBgClass:
      'bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm shadow-teal-500/25',
    dotClass: 'bg-teal-500',
    barClass: 'bg-gradient-to-r from-teal-500 to-cyan-400',
    textClass: 'text-teal-600 dark:text-teal-400',
    hex: '#14b8a6',
  },
  fuchsia: {
    badgeClass:
      'bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-500/25',
    iconBgClass:
      'bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white shadow-sm shadow-fuchsia-500/25',
    dotClass: 'bg-fuchsia-500',
    barClass: 'bg-gradient-to-r from-fuchsia-500 to-violet-400',
    textClass: 'text-fuchsia-600 dark:text-fuchsia-400',
    hex: '#d946ef',
  },
  slate: {
    badgeClass:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border border-slate-500/25',
    iconBgClass:
      'bg-gradient-to-br from-slate-600 to-slate-700 text-white shadow-sm shadow-slate-500/20',
    dotClass: 'bg-slate-500',
    barClass: 'bg-gradient-to-r from-slate-500 to-slate-400',
    textClass: 'text-slate-600 dark:text-slate-400',
    hex: '#64748b',
  },
};

const CATEGORY_TONE_MAP: Record<string, VisualTone> = {
  cpu: 'sky',
  gpu: 'violet',
  'watercooled gpu': 'fuchsia',
  'gpu block': 'fuchsia',
  motherboards: 'indigo',
  'motherboards block': 'indigo',
  ram: 'cyan',
  'ram block': 'cyan',
  ssd: 'emerald',
  'm.2 storage': 'teal',
  hdd: 'slate',
  psu: 'amber',
  cases: 'orange',
  'case fans': 'sky',
  'cpu cooling': 'teal',
  radiators: 'cyan',
  'pump reservoir': 'indigo',
  'cpu blocks': 'violet',
  'cpu block': 'violet',
  heatsink: 'orange',
  'kabel kustom': 'violet',
};

export function getToneStyle(tone: VisualTone): CategoryVisualStyle {
  return { tone, ...TONE_STYLES[tone] };
}

export function getCategoryVisual(category: string | null | undefined): CategoryVisualStyle {
  const key = (category || '').trim().toLowerCase();
  const tone = CATEGORY_TONE_MAP[key] ?? 'sky';
  return getToneStyle(tone);
}

export interface NavTabVisualStyle {
  tone: VisualTone;
  activeBgClass: string;
  activeBarClass: string;
  activeTextClass: string;
  iconTileActiveClass: string;
  iconTileIdleClass: string;
  badgeClass: string;
}

const NAV_TAB_TONE_MAP: Record<string, VisualTone> = {
  dashboard: 'sky',
  orders: 'indigo',
  pelanggan: 'violet',
  kebutuhan: 'amber',
  catatan: 'teal',
  transaksi: 'emerald',
  laporan: 'cyan',
  grafik: 'fuchsia',
  persediaan: 'sky',
  master_part: 'violet',
  resep: 'orange',
  pc_bekas: 'rose',
  peralatan: 'indigo',
  pengaturan: 'slate',
};

const NAV_TONE_CLASSES: Record<VisualTone, Omit<NavTabVisualStyle, 'tone'>> = {
  sky: {
    activeBgClass:
      'bg-gradient-to-r from-sky-500/16 via-sky-500/10 to-cyan-500/12 border border-sky-500/30',
    activeBarClass: 'bg-gradient-to-b from-sky-400 to-cyan-500',
    activeTextClass: 'text-sky-700 dark:text-sky-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-sm shadow-sky-500/25',
    iconTileIdleClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 group-hover:bg-sky-500/18',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  indigo: {
    activeBgClass:
      'bg-gradient-to-r from-indigo-500/16 via-indigo-500/10 to-sky-500/12 border border-indigo-500/30',
    activeBarClass: 'bg-gradient-to-b from-indigo-400 to-blue-600',
    activeTextClass: 'text-indigo-700 dark:text-indigo-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-indigo-500 to-blue-600 text-white shadow-sm shadow-indigo-500/25',
    iconTileIdleClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-500/18',
    badgeClass: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  },
  violet: {
    activeBgClass:
      'bg-gradient-to-r from-violet-500/16 via-violet-500/10 to-purple-500/12 border border-violet-500/30',
    activeBarClass: 'bg-gradient-to-b from-violet-400 to-purple-600',
    activeTextClass: 'text-violet-700 dark:text-violet-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm shadow-violet-500/25',
    iconTileIdleClass: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 group-hover:bg-violet-500/18',
    badgeClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  },
  amber: {
    activeBgClass:
      'bg-gradient-to-r from-amber-500/16 via-amber-500/10 to-orange-500/12 border border-amber-500/30',
    activeBarClass: 'bg-gradient-to-b from-amber-400 to-orange-500',
    activeTextClass: 'text-amber-700 dark:text-amber-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25',
    iconTileIdleClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 group-hover:bg-amber-500/18',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  teal: {
    activeBgClass:
      'bg-gradient-to-r from-teal-500/16 via-teal-500/10 to-emerald-500/12 border border-teal-500/30',
    activeBarClass: 'bg-gradient-to-b from-teal-400 to-emerald-500',
    activeTextClass: 'text-teal-700 dark:text-teal-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm shadow-teal-500/25',
    iconTileIdleClass: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 group-hover:bg-teal-500/18',
    badgeClass: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  emerald: {
    activeBgClass:
      'bg-gradient-to-r from-emerald-500/16 via-emerald-500/10 to-teal-500/12 border border-emerald-500/30',
    activeBarClass: 'bg-gradient-to-b from-emerald-400 to-teal-500',
    activeTextClass: 'text-emerald-700 dark:text-emerald-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25',
    iconTileIdleClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 group-hover:bg-emerald-500/18',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  cyan: {
    activeBgClass:
      'bg-gradient-to-r from-cyan-500/16 via-cyan-500/10 to-sky-500/12 border border-cyan-500/30',
    activeBarClass: 'bg-gradient-to-b from-cyan-400 to-sky-500',
    activeTextClass: 'text-cyan-700 dark:text-cyan-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm shadow-cyan-500/25',
    iconTileIdleClass: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 group-hover:bg-cyan-500/18',
    badgeClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  },
  fuchsia: {
    activeBgClass:
      'bg-gradient-to-r from-fuchsia-500/16 via-fuchsia-500/10 to-purple-500/12 border border-fuchsia-500/30',
    activeBarClass: 'bg-gradient-to-b from-fuchsia-400 to-purple-600',
    activeTextClass: 'text-fuchsia-700 dark:text-fuchsia-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white shadow-sm shadow-fuchsia-500/25',
    iconTileIdleClass: 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400 group-hover:bg-fuchsia-500/18',
    badgeClass: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
  },
  orange: {
    activeBgClass:
      'bg-gradient-to-r from-orange-500/16 via-orange-500/10 to-amber-500/12 border border-orange-500/30',
    activeBarClass: 'bg-gradient-to-b from-orange-400 to-rose-500',
    activeTextClass: 'text-orange-700 dark:text-orange-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-sm shadow-orange-500/25',
    iconTileIdleClass: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 group-hover:bg-orange-500/18',
    badgeClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  },
  rose: {
    activeBgClass:
      'bg-gradient-to-r from-rose-500/16 via-rose-500/10 to-pink-500/12 border border-rose-500/30',
    activeBarClass: 'bg-gradient-to-b from-rose-400 to-pink-600',
    activeTextClass: 'text-rose-700 dark:text-rose-300 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/25',
    iconTileIdleClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 group-hover:bg-rose-500/18',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  },
  slate: {
    activeBgClass:
      'bg-gradient-to-r from-slate-500/16 via-slate-500/10 to-slate-400/12 border border-slate-500/30',
    activeBarClass: 'bg-gradient-to-b from-slate-400 to-slate-600',
    activeTextClass: 'text-slate-800 dark:text-slate-200 font-semibold',
    iconTileActiveClass: 'bg-gradient-to-br from-slate-600 to-slate-700 text-white shadow-sm',
    iconTileIdleClass: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 group-hover:bg-slate-500/18',
    badgeClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  },
};

export function getNavTabVisual(tabId: string): NavTabVisualStyle {
  const tone = NAV_TAB_TONE_MAP[tabId] ?? 'sky';
  return { tone, ...NAV_TONE_CLASSES[tone] };
}

export function computeRatioGaugePercent(ratioId: string, rawValue: number | null | undefined): number {
  if (rawValue == null || !Number.isFinite(rawValue)) return 0;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  switch (ratioId) {
    case 'gross_profit_margin':
      // Benchmark target ~50% -> scale 0..70% to 0..100%
      return clamp((rawValue / 70) * 100);
    case 'net_profit_margin':
      // Benchmark target ~25% -> scale 0..45% to 0..100%
      return clamp((rawValue / 45) * 100);
    case 'cash_liquidity_ratio':
      // Benchmark >= 20% liquid cash share of current assets -> scale 0..65%
      return clamp((rawValue / 65) * 100);
    case 'inventory_turnover':
      // Benchmark ~1.5x+ per month -> scale 0..2.5x
      return clamp((rawValue / 2.5) * 100);
    case 'expense_to_revenue_ratio':
      // Lower is better, invert against 50% ceiling
      return clamp(((50 - rawValue) / 50) * 100);
    case 'working_capital_ratio':
      // Percentage of equity/assets
      return clamp(rawValue);
    default:
      return clamp(rawValue);
  }
}

export interface CashFlowVisualSegments {
  totalPool: number;
  cashPct: number;
  inflowsPct: number;
  outflowsPct: number;
  coverageRatioPct: number;
}

export function computeCashFlowVisualSegments(input: {
  currentCash: number;
  expectedInflows: number;
  totalOutflows: number;
}): CashFlowVisualSegments {
  const cash = Math.max(0, Number.isFinite(input.currentCash) ? input.currentCash : 0);
  const inflows = Math.max(0, Number.isFinite(input.expectedInflows) ? input.expectedInflows : 0);
  const outflows = Math.max(0, Number.isFinite(input.totalOutflows) ? input.totalOutflows : 0);
  const totalPool = cash + inflows + outflows;

  if (totalPool <= 0) {
    return {
      totalPool: 0,
      cashPct: 0,
      inflowsPct: 0,
      outflowsPct: 0,
      coverageRatioPct: 100,
    };
  }

  const cashPct = Math.round((cash / totalPool) * 100);
  const inflowsPct = Math.round((inflows / totalPool) * 100);
  const outflowsPct = Math.max(0, 100 - cashPct - inflowsPct);

  const liquiditySupply = cash + inflows;
  const coverageRatioPct =
    outflows <= 0
      ? 100
      : Math.max(0, Math.min(200, Math.round((liquiditySupply / outflows) * 100)));

  return {
    totalPool,
    cashPct,
    inflowsPct,
    outflowsPct,
    coverageRatioPct,
  };
}
