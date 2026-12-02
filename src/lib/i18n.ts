import type { NavTab } from '../components/Sidebar.tsx';
import type {
  ComparativePeriodColumn,
  ComparisonGranularity,
  FinancialRatioCategory,
  FinancialRatioItem,
  FinancialRatiosAnalysis,
  MovementPurchaseRecommendation,
  OrderDeadlineStatus,
  RevenueProfitabilityRow,
} from './accounting.ts';
import type { WorkspaceBackgroundPreset } from './backgroundPresets.ts';
import {
  DEFAULT_START_DATE_ISO,
  PART_DELIVERY_META,
  PART_STORE_META,
  TRANSACTION_TYPE_META,
  type PartDeliveryType,
  type PartStoreType,
  type TransactionType,
  type TransactionTypeMeta,
} from './constants.ts';
import type { WorkshopNoteCategory } from './seedData.ts';

export type AppLanguage = 'id' | 'en';

export const LANGUAGE_STORAGE_KEY = 'pcbs2_workspace_language';

export const LANGUAGE_OPTIONS: Array<{
  id: AppLanguage;
  codeLabel: string;
  label: string;
  nativeLabel: string;
  descriptionId: string;
  descriptionEn: string;
}> = [
  {
    id: 'id',
    codeLabel: 'ID',
    label: 'Bahasa Indonesia (Baku)',
    nativeLabel: 'Bahasa Indonesia',
    descriptionId: 'Tata bahasa Indonesia baku dan istilah akuntansi standar nasional.',
    descriptionEn: 'Standard formal Indonesian grammar and financial terminology.',
  },
  {
    id: 'en',
    codeLabel: 'EN',
    label: 'English (Professional)',
    nativeLabel: 'English',
    descriptionId: 'Bahasa Inggris profesional standar bisnis dan akuntansi internasional.',
    descriptionEn: 'Standard professional English for business operations and accounting.',
  },
];

export function isValidLanguage(value: string | null | undefined): value is AppLanguage {
  return value === 'id' || value === 'en';
}

export function loadStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'id';
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isValidLanguage(raw) ? raw : 'id';
  } catch {
    return 'id';
  }
}

export function saveStoredLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // ignore storage quota errors
  }
}

export function tx(lang: AppLanguage, idText: string, enText: string): string {
  return lang === 'en' ? enText : idText;
}

const MONTHS_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const MONTHS_SHORT_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const DAYS_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const DAYS_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatDateLocalized(
  dateISO: string,
  lang: AppLanguage = 'id',
  withDayName = false
): string {
  const clean = (dateISO || DEFAULT_START_DATE_ISO).slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return clean;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (lang === 'en') {
    const baseEn = `${MONTHS_SHORT_EN[m - 1]} ${d}, ${y}`;
    return withDayName ? `${DAYS_SHORT_EN[dt.getUTCDay()]}, ${baseEn}` : baseEn;
  }
  const baseId = `${d} ${MONTHS_SHORT_ID[m - 1]} ${y}`;
  return withDayName ? `${DAYS_SHORT_ID[dt.getUTCDay()]}, ${baseId}` : baseId;
}

export function formatNumberLocalized(value: number, lang: AppLanguage = 'id'): string {
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'id-ID').format(Math.round(value));
}

export function formatCurrencyLocalized(
  value: number,
  symbol = '$',
  lang: AppLanguage = 'id'
): string {
  const abs = Math.abs(Math.round(value));
  const formatted = formatNumberLocalized(abs, lang);
  return value < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function getAppDocumentTitle(lang: AppLanguage): string {
  return lang === 'en'
    ? 'PC Building Simulator 2 Financial & Workshop Ledger'
    : 'Sistem Pencatatan Keuangan Bengkel PC Building Simulator 2';
}

export function getNavTabLabel(tab: NavTab, lang: AppLanguage): string {
  const map: Record<NavTab, { id: string; en: string }> = {
    dashboard: { id: 'Dasbor', en: 'Dashboard' },
    orders: { id: 'Pesanan Pelanggan', en: 'Client Orders' },
    pelanggan: { id: 'Direktori Pelanggan', en: 'Client Directory' },
    kebutuhan: { id: 'Kebutuhan Komponen', en: 'Component Needs' },
    catatan: { id: 'Catatan Bengkel', en: 'Workshop Notes' },
    transaksi: { id: 'Jurnal & Transaksi', en: 'Journal & Transactions' },
    laporan: { id: 'Laporan Keuangan', en: 'Financial Statements' },
    grafik: { id: 'Pembuat Grafik', en: 'Chart Builder' },
    persediaan: { id: 'Persediaan Komponen', en: 'Parts Inventory' },
    master_part: { id: 'Master Komponen & Harga', en: 'Parts Catalog & Pricing' },
    resep: { id: 'Perakitan PC & Resep', en: 'PC Builds & Recipes' },
    pc_bekas: { id: 'PC Bekas & Rekondisi', en: 'Used & Refurbished PCs' },
    peralatan: { id: 'Daftar Aset Peralatan', en: 'Workshop Equipment Register' },
    pengaturan: { id: 'Pengaturan', en: 'Settings' },
  };
  return map[tab]?.[lang] ?? tab;
}

export function getSidebarItemLabel(tab: NavTab, lang: AppLanguage): string {
  const map: Record<NavTab, { id: string; en: string }> = {
    dashboard: { id: 'Dasbor', en: 'Dashboard' },
    orders: { id: 'Pesanan Pelanggan', en: 'Client Orders' },
    pelanggan: { id: 'Pelanggan', en: 'Clients' },
    kebutuhan: { id: 'Kebutuhan Komponen', en: 'Component Needs' },
    catatan: { id: 'Catatan', en: 'Notes' },
    transaksi: { id: 'Transaksi', en: 'Transactions' },
    laporan: { id: 'Laporan Keuangan', en: 'Financial Statements' },
    grafik: { id: 'Grafik', en: 'Charts' },
    persediaan: { id: 'Persediaan', en: 'Inventory' },
    master_part: { id: 'Master Komponen', en: 'Parts Catalog' },
    resep: { id: 'Rakit PC', en: 'PC Builds' },
    pc_bekas: { id: 'PC Bekas', en: 'Used PCs' },
    peralatan: { id: 'Peralatan', en: 'Equipment' },
    pengaturan: { id: 'Pengaturan', en: 'Settings' },
  };
  return map[tab]?.[lang] ?? tab;
}

export function getNavGroupLabel(
  group: 'operations' | 'finance' | 'inventory',
  lang: AppLanguage
): string {
  const map = {
    operations: { id: 'Operasional', en: 'Operations' },
    finance: { id: 'Keuangan & Analitik', en: 'Finance & Analytics' },
    inventory: { id: 'Gudang & Perakitan', en: 'Inventory & Builds' },
  };
  return map[group][lang];
}

export function getTransactionTypeMetaLocalized(
  type: TransactionType,
  lang: AppLanguage
): TransactionTypeMeta {
  if (lang === 'id') return TRANSACTION_TYPE_META[type];
  const enMap: Record<TransactionType, { label: string; shortLabel: string; journalHint: string }> = {
    modal_awal: {
      label: 'Opening Capital',
      shortLabel: 'Opening Capital',
      journalHint: 'Cash (+), Owner Equity (+)',
    },
    pendapatan_jasa: {
      label: 'Service Revenue (Repair)',
      shortLabel: 'Service Revenue',
      journalHint: 'Cash (+), Service Revenue (+)',
    },
    penjualan_rakitan: {
      label: 'Custom PC Build Sale',
      shortLabel: 'PC Build Sale',
      journalHint: 'Cash (+), Merchandise Revenue (+)',
    },
    pembelian_pc_bekas: {
      label: 'Damaged Used PC Purchase',
      shortLabel: 'Used PC Purchase',
      journalHint: 'Cash (-), Used PC Inventory (+)',
    },
    penjualan_pc_bekas: {
      label: 'Refurbished Used PC Sale',
      shortLabel: 'Refurbished Sale',
      journalHint: 'Cash (+), Sales Revenue (+), Used PC Inventory (-), COGS (+)',
    },
    penjualan_part: {
      label: 'Component Sale',
      shortLabel: 'Part Sale',
      journalHint: 'Cash (+), Other Revenue (+), Inventory (-), COGS (+)',
    },
    pembelian_part: {
      label: 'Component Purchase',
      shortLabel: 'Part Purchase',
      journalHint: 'Cash (-), Inventory (+)',
    },
    pemakaian_part: {
      label: 'Component Usage',
      shortLabel: 'Part Usage',
      journalHint: 'Inventory (-), COGS (+)',
    },
    pembelian_peralatan: {
      label: 'Equipment Purchase',
      shortLabel: 'Equipment',
      journalHint: 'Cash (-), Equipment Assets (+)',
    },
    penjualan_peralatan: {
      label: 'Equipment Sale / Disposal',
      shortLabel: 'Equip. Sale',
      journalHint: 'Cash (+), Equipment Assets (-), Gain/Loss (+/-)',
    },
    biaya_ongkir: {
      label: 'Shipping Expense',
      shortLabel: 'Shipping',
      journalHint: 'Cash (-), Shipping Expense (+)',
    },
    koreksi_stok: {
      label: 'Inventory Stock Adjustment',
      shortLabel: 'Stock Adj.',
      journalHint: 'Inventory (+/-), Inventory Variance (+/-)',
    },
    koreksi_harga: {
      label: 'Unit Cost Adjustment',
      shortLabel: 'Cost Adj.',
      journalHint: 'Inventory (+/-), Inventory Variance (+/-)',
    },
  };
  const base = TRANSACTION_TYPE_META[type];
  return {
    ...base,
    ...enMap[type],
  };
}

export function getPartStoreMetaLocalized(storeType: PartStoreType, lang: AppLanguage) {
  if (lang === 'id') return PART_STORE_META[storeType];
  if (storeType === 'standard') {
    return {
      label: 'Standard Components Store',
      shortLabel: 'Standard Parts',
      description:
        'CPU, Motherboards, GPU, HDD, PSU, Cases, CPU Cooling, RAM, SSD, M.2 Storage, Case Fans',
    };
  }
  if (storeType === 'custom_cables') {
    return {
      label: 'Custom Cables Store',
      shortLabel: 'Custom Cables',
      description:
        'Custom/sleeved PSU cables (Equipment Asset · Excluded from Resale Inventory)',
    };
  }
  return {
    label: 'Watercooling Components Store',
    shortLabel: 'Watercool Parts',
    description:
      'Radiators, Pump Reservoir, CPU/GPU/RAM/MB Block, Heatsink, Watercooled GPU',
  };
}

export function getPartDeliveryMetaLocalized(deliveryType: PartDeliveryType, lang: AppLanguage) {
  if (lang === 'id') return PART_DELIVERY_META[deliveryType];
  if (deliveryType === 'same_day') {
    return {
      label: 'Same-Day Delivery (+100 Shipping)',
      shortLabel: 'Same Day',
      fee: PART_DELIVERY_META.same_day.fee,
    };
  }
  return {
    label: 'Next-Day Delivery (Free Shipping)',
    shortLabel: 'Next Day',
    fee: 0,
  };
}

export function getBackgroundPresetLocalized(
  id: WorkspaceBackgroundPreset,
  lang: AppLanguage
): { label: string; description: string } {
  const map: Record<WorkspaceBackgroundPreset, { idLabel: string; idDesc: string; enLabel: string; enDesc: string }> = {
    pc_workshop: {
      idLabel: 'Meja Perakitan PC',
      idDesc: 'Foto meja perakitan komputer lengkap dengan motherboard, GPU, dan perangkat servis presisi.',
      enLabel: 'PC Assembly Workbench',
      enDesc: 'Studio PC workbench photography featuring motherboard, GPU shroud, and precision toolkit.',
    },
    motherboard_macro: {
      idLabel: 'Arsitektur Motherboard',
      idDesc: 'Foto makro VRM heatsink, pipa tembaga, soket prosesor, dan jalur sirkuit papan induk.',
      enLabel: 'Motherboard Architecture',
      enDesc: 'Hardware macro of VRM heatsinks, copper heatpipes, CPU socket, and etched PCB traces.',
    },
    watercooled_rig: {
      idLabel: 'Workstation Pendingin Cair',
      idDesc: 'Foto PC workstation aluminium berkaca tempered dengan sistem pendingin cair rigid presisi.',
      enLabel: 'Liquid-Cooled Workstation',
      enDesc: 'Brushed-aluminum workstation PC with tempered glass and rigid custom watercooling.',
    },
    server_datacenter: {
      idLabel: 'Ruang Server & Komputasi',
      idDesc: 'Foto koridor laboratorium komputasi dan rak server baja dengan pencahayaan indikator biru.',
      enLabel: 'Compute & Server Lab',
      enDesc: 'Modern computing laboratory aisle with perforated steel server racks and azure accents.',
    },
    blueprint: {
      idLabel: 'Cetak Biru Bengkel',
      idDesc: 'Kisi teknikal presisi dengan pendar cahaya biru baja yang lembut.',
      enLabel: 'Workshop Blueprint',
      enDesc: 'Precision technical grid with subtle steel-blue ambient illumination.',
    },
    aurora: {
      idLabel: 'Aurora Baja',
      idDesc: 'Gradasi atmosferik halus bernuansa biru baja dan zamrud tanpa garis kisi.',
      enLabel: 'Steel Aurora',
      enDesc: 'Smooth atmospheric gradient in steel blue and emerald without grid lines.',
    },
    circuit: {
      idLabel: 'Jalur PCB Presisi',
      idDesc: 'Motif jalur sirkuit papan induk halus khas bengkel perangkat keras PC.',
      enLabel: 'Subtle PCB Traces',
      enDesc: 'Clean motherboard circuit trace pattern tailored for PC hardware workshops.',
    },
    solid: {
      idLabel: 'Minimalis Polos',
      idDesc: 'Latar belakang solid netral untuk fokus maksimal pada angka keuangan.',
      enLabel: 'Minimal Solid',
      enDesc: 'Neutral solid background engineered for maximum numerical clarity.',
    },
  };
  const item = map[id];
  return lang === 'en'
    ? { label: item.enLabel, description: item.enDesc }
    : { label: item.idLabel, description: item.idDesc };
}

export function getNoteCategoryLabelLocalized(
  category: WorkshopNoteCategory,
  lang: AppLanguage
): string {
  const map: Record<WorkshopNoteCategory, { id: string; en: string }> = {
    umum: { id: 'Umum', en: 'General' },
    servis: { id: 'Servis', en: 'Service' },
    rakit: { id: 'Perakitan', en: 'Assembly' },
    belanja: { id: 'Pengadaan', en: 'Procurement' },
    keuangan: { id: 'Keuangan', en: 'Finance' },
  };
  return map[category]?.[lang] ?? category;
}

export function getComparisonGranularityLabel(
  granularity: ComparisonGranularity,
  lang: AppLanguage
): string {
  const map: Record<ComparisonGranularity, { id: string; en: string }> = {
    day_to_day: { id: 'Harian (Day to Day)', en: 'Day to Day' },
    week_to_week: { id: 'Mingguan (Week to Week)', en: 'Week to Week' },
    month_to_month: { id: 'Bulanan (Month to Month)', en: 'Month to Month' },
    year_to_year: { id: 'Tahunan (Year to Year)', en: 'Year to Year' },
  };
  return map[granularity][lang];
}

export function getRatioCategoryLabel(
  category: FinancialRatioCategory | 'all',
  lang: AppLanguage
): string {
  const map: Record<FinancialRatioCategory | 'all', { id: string; en: string }> = {
    all: { id: 'Semua Rasio', en: 'All Ratios' },
    profitabilitas: { id: 'Profitabilitas', en: 'Profitability' },
    likuiditas: { id: 'Likuiditas & Aset', en: 'Liquidity & Assets' },
    efisiensi: { id: 'Efisiensi Operasional', en: 'Operational Efficiency' },
  };
  return map[category][lang];
}

export function localizeFinancialRatioItem(
  item: FinancialRatioItem,
  lang: AppLanguage
): FinancialRatioItem {
  if (lang === 'id') return item;

  const statusMap = {
    healthy: 'Healthy',
    warning: 'Watchlist',
    critical: 'Action Required',
    neutral: 'No Data',
  };

  const enById: Record<
    string,
    {
      name: string;
      shortName: string;
      formula: string;
      benchmarkText: string;
      insight: string;
      recommendation: string;
    }
  > = {
    gross_profit_margin: {
      name: 'Gross Profit Margin (GPM)',
      shortName: 'Gross Margin',
      formula: '(Gross Profit / Total Revenue) x 100%',
      benchmarkText: 'Target >= 35%',
      insight:
        item.status === 'neutral'
          ? 'No revenue has been recorded during this period.'
          : item.status === 'healthy'
            ? 'Gross margin is strong; component pricing and service rates cover COGS effectively.'
            : item.status === 'warning'
              ? 'Gross margin is slightly compressed; review markup margins or component sourcing costs.'
              : 'Gross margin is critically low; audit selling prices and component usage immediately.',
      recommendation:
        'Review build profit margins and service fees relative to current wholesale component costs.',
    },
    net_profit_margin: {
      name: 'Net Profit Margin (NPM)',
      shortName: 'Net Margin',
      formula: '(Net Income / Total Revenue) x 100%',
      benchmarkText: 'Target >= 20%',
      insight:
        item.status === 'neutral'
          ? 'No revenue has been recorded during this period.'
          : item.status === 'healthy'
            ? 'Operational profitability is healthy after all shipping and variance expenses.'
            : item.status === 'warning'
              ? 'Net profit margin is modest; keep shipping and inventory variance costs disciplined.'
              : 'Net margin is below break-even target; reduce overhead and shipping expenses.',
      recommendation:
        'Consolidate part purchases via Next-Day Free Shipping where deadlines permit to protect net margin.',
    },
    return_on_equity: {
      name: 'Return on Equity (ROE)',
      shortName: 'Return on Equity',
      formula: '(Net Income / Total Equity) x 100%',
      benchmarkText: 'Target >= 15%',
      insight:
        item.status === 'neutral'
          ? 'Add opening capital to measure workshop equity productivity.'
          : item.status === 'healthy'
            ? 'Owner capital is generating strong returns during this period.'
            : item.status === 'warning'
              ? 'Capital return is moderate; accelerate active build and repair order turnover.'
              : 'Capital return remains low relative to total workshop equity.',
      recommendation:
        'Prioritize completing high-margin PC builds and high-value repair jobs to boost equity yield.',
    },
    return_on_assets: {
      name: 'Return on Assets (ROA)',
      shortName: 'Return on Assets',
      formula: '(Net Income / Total Assets) x 100%',
      benchmarkText: 'Target >= 12%',
      insight:
        item.status === 'neutral'
          ? 'No assets recorded yet to measure asset efficiency.'
          : item.status === 'healthy'
            ? 'Workshop assets (cash, equipment, and parts) are deployed productively.'
            : 'A sizable share of assets is not yet converting into net earnings.',
      recommendation:
        'Convert idle stock into shop-displayed PC builds and refurbished units for cash sales.',
    },
    cash_liquidity_ratio: {
      name: 'Cash-to-Current-Assets Ratio',
      shortName: 'Cash Liquidity',
      formula: '(Cash / Current Assets) x 100%',
      benchmarkText: 'Target 25% - 80%',
      insight:
        item.status === 'neutral'
          ? 'No current assets recorded on the Balance Sheet yet.'
          : item.status === 'healthy'
            ? 'Cash liquidity is well balanced for same-day part procurement and emergencies.'
            : item.status === 'warning'
              ? 'Cash buffer requires monitoring; balance liquidity against fast-moving stock.'
              : 'Immediate liquidity risk; prioritize selling displayed PCs and service jobs for cash.',
      recommendation:
        'Maintain at least 25% of current assets in liquid cash to fulfill urgent repair orders smoothly.',
    },
    inventory_turnover: {
      name: 'Inventory Turnover',
      shortName: 'Stock Turnover',
      formula: 'Period COGS / Active Part Inventory Value',
      benchmarkText: 'Target >= 1.2x',
      insight:
        item.status === 'neutral'
          ? 'No valued inventory in warehouse yet to measure stock turnover.'
          : item.status === 'healthy'
            ? 'Inventory moves briskly with efficient capital circulation.'
            : item.status === 'warning'
              ? 'Stock turnover is moderate; avoid overstocking slow-moving parts.'
              : 'Inventory turnover is slow; excess capital is sitting on warehouse shelves.',
      recommendation:
        'Bundle slow-moving parts into custom builds and restock primarily fast/medium-moving parts.',
    },
    opex_ratio: {
      name: 'Operating Expense Ratio',
      shortName: 'OpEx Ratio',
      formula: '(Operating Expenses / Total Revenue) x 100%',
      benchmarkText: 'Target <= 10%',
      insight:
        item.status === 'neutral'
          ? 'No revenue has been recorded during this period to measure operating expenses.'
          : item.status === 'healthy'
            ? 'Shipping and inventory adjustment costs remain tightly controlled.'
            : 'Operating expenses are consuming a noticeable share of revenue.',
      recommendation:
        'Minimize emergency Same-Day shipping fees by planning component orders in advance.',
    },
    service_revenue_mix: {
      name: 'Service Revenue Share',
      shortName: 'Service Mix',
      formula: '(Service Revenue / Total Revenue) x 100%',
      benchmarkText: 'Revenue Mix Info',
      insight:
        item.value === null
          ? 'No revenue has been recorded during this period.'
          : `${item.value}% of revenue comes from repair services and ${Math.round((100 - item.value) * 10) / 10}% from builds, used PCs, and parts.`,
      recommendation:
        'Service jobs generally deliver high margins with low COGS, while custom and refurbished PCs drive top-line volume.',
    },
  };

  const tr = enById[item.id];
  const formattedVal = item.formattedValue.replace(' hari', ' days').replace('×', 'x');
  const serviceMixLabel =
    item.id === 'service_revenue_mix' && item.value !== null
      ? item.value >= 60
        ? 'Service-Led'
        : item.value >= 30
          ? 'Balanced'
          : 'Sales-Led'
      : null;
  return {
    ...item,
    name: tr?.name || item.name,
    shortName: tr?.shortName || item.shortName,
    formula: tr?.formula || item.formula,
    benchmarkText: tr?.benchmarkText || item.benchmarkText,
    insight: tr?.insight || item.insight,
    recommendation: tr?.recommendation || item.recommendation,
    formattedValue: formattedVal,
    statusLabel: serviceMixLabel || statusMap[item.status] || item.statusLabel,
  };
}

export function localizeFinancialRatiosAnalysis(
  analysis: FinancialRatiosAnalysis,
  lang: AppLanguage
): FinancialRatiosAnalysis {
  if (lang === 'id') return analysis;
  const overallMap: Record<
    FinancialRatiosAnalysis['overallStatus'],
    FinancialRatiosAnalysis['overallStatus']
  > = {
    Sehat: 'Sehat',
    'Cukup Baik': 'Cukup Baik',
    'Perlu Evaluasi': 'Perlu Evaluasi',
    'Belum Ada Data': 'Belum Ada Data',
  };
  const localizedRatios = analysis.ratios.map((r) => localizeFinancialRatioItem(r, 'en'));
  const summaryInsights = localizedRatios
    .filter((r) => r.status === 'critical' || r.status === 'warning')
    .slice(0, 3)
    .map((r) => `${r.shortName} (${r.formattedValue}): ${r.insight}`);

  if (summaryInsights.length === 0) {
    summaryInsights.push(
      analysis.income.totalPendapatan > 0
        ? 'All core profitability, liquidity, and inventory efficiency indicators are within target benchmarks.'
        : 'No revenue transactions recorded in this period yet to score operational ratios.'
    );
  }

  return {
    ...analysis,
    overallStatus: overallMap[analysis.overallStatus],
    ratios: localizedRatios,
    summaryInsights,
  };
}

export function getOverallHealthLabel(
  status: FinancialRatiosAnalysis['overallStatus'],
  lang: AppLanguage
): string {
  if (lang === 'id') return status;
  const map: Record<FinancialRatiosAnalysis['overallStatus'], string> = {
    Sehat: 'Healthy',
    'Cukup Baik': 'Satisfactory',
    'Perlu Evaluasi': 'Needs Review',
    'Belum Ada Data': 'No Data Yet',
  };
  return map[status] || status;
}

export function localizeOrderDeadlineLabel(
  deadlineStatus: OrderDeadlineStatus,
  deadlineDate: string | null | undefined,
  lang: AppLanguage
): string {
  if (lang === 'id' || !deadlineDate) return deadlineStatus.label;
  const fmt = formatDateLocalized(deadlineDate, 'en');
  if (deadlineStatus.urgency === 'completed') return `Due ${fmt}`;
  if (deadlineStatus.urgency === 'overdue') {
    const overdueDays = Math.abs(deadlineStatus.daysRemaining ?? 0);
    return `Overdue by ${overdueDays} day${overdueDays === 1 ? '' : 's'} (${fmt})`;
  }
  if (deadlineStatus.urgency === 'today') return `Due Today (${fmt})`;
  if (deadlineStatus.urgency === 'soon' || deadlineStatus.urgency === 'normal') {
    const rem = deadlineStatus.daysRemaining ?? 0;
    return deadlineStatus.urgency === 'soon'
      ? `D-${rem} (${fmt})`
      : `Due ${fmt} (D-${rem})`;
  }
  return deadlineStatus.label;
}

export function localizeRevenueProfitabilityRow(
  row: RevenueProfitabilityRow,
  lang: AppLanguage
): RevenueProfitabilityRow {
  if (lang === 'id') return row;
  const map: Record<RevenueProfitabilityRow['key'], { label: string; subtitle: string }> = {
    servis: {
      label: 'Client Repair Services',
      subtitle: 'Service fee revenue & repair component COGS',
    },
    rakitan: {
      label: 'Custom PC Build Sales',
      subtitle: 'Custom PC build revenue & assembly component COGS',
    },
    pc_bekas: {
      label: 'Refurbished Used PCs',
      subtitle: 'Refurbished sales, unit acquisition cost & replacement part COGS',
    },
    part_eceran: {
      label: 'Retail Component Sales',
      subtitle: 'Direct part sales & component COGS',
    },
    lainnya: {
      label: 'Other Component Usage',
      subtitle: 'Component usage without an assigned job category',
    },
  };
  const item = map[row.key];
  return item ? { ...row, label: item.label, subtitle: item.subtitle } : row;
}

export function localizeComparativePeriodColumn(
  col: ComparativePeriodColumn,
  granularity: ComparisonGranularity,
  lang: AppLanguage
): ComparativePeriodColumn {
  if (lang === 'id') return col;
  if (granularity === 'day_to_day') {
    const daysMatch = col.subLabel.match(/^(\d+) hari lalu$/);
    return {
      ...col,
      label: formatDateLocalized(col.endDate, 'en'),
      subLabel: col.isCurrentPeriod
        ? 'Reference Date'
        : daysMatch
          ? `${daysMatch[1]} day${daysMatch[1] === '1' ? '' : 's'} ago`
          : col.subLabel,
    };
  }
  if (granularity === 'week_to_week') {
    const wkMatch = col.subLabel.match(/^(\d+) minggu lalu$/);
    const startFmt = formatDateLocalized(col.incomeStartDate, 'en');
    const endFmt = formatDateLocalized(col.endDate, 'en');
    const label =
      col.incomeStartDate === col.endDate
        ? endFmt
        : `${startFmt.replace(/, \d{4}$/, '')} – ${endFmt}`;
    return {
      ...col,
      label,
      subLabel: col.fiscalYearBoundaryTrimmed
        ? 'Year-end reset Jan 1'
        : col.isCurrentPeriod
          ? 'Active Week'
          : wkMatch
            ? `${wkMatch[1]} week${wkMatch[1] === '1' ? '' : 's'} ago`
            : col.subLabel,
    };
  }
  if (granularity === 'month_to_month') {
    const [yrStr, moStr] = col.endDate.split('-');
    const mo = Number(moStr) || 1;
    const monthLabel = `${MONTHS_SHORT_EN[mo - 1] || moStr} ${yrStr}`;
    const lastDay = col.endDate.slice(8, 10);
    return {
      ...col,
      label: monthLabel,
      subLabel: col.isCurrentPeriod
        ? `Thru ${formatDateLocalized(col.endDate, 'en')}`
        : `01 – ${lastDay} ${MONTHS_SHORT_EN[mo - 1] || moStr}`,
    };
  }
  return {
    ...col,
    label: `FY ${col.fiscalYear}`,
    subLabel: col.isCurrentPeriod
      ? `YTD thru ${formatDateLocalized(col.endDate, 'en')}`
      : 'Closed Dec 31',
  };
}

export function localizeMovementRecommendation(
  rec: MovementPurchaseRecommendation,
  lang: AppLanguage
): MovementPurchaseRecommendation {
  if (lang === 'id') return rec;
  return {
    ...rec,
    movementLabel:
      rec.movementLabel === 'Part Baru (belum ada riwayat)'
        ? 'New Part (no history yet)'
        : rec.movementLabel === 'Baru Aktif (1 hari · Pantau)'
          ? 'New Active (1-day obs · Monitor)'
          : rec.movementLabel,
    reason: rec.reason
      .replace(
        'Part baru tanpa riwayat keluar · beli 1 unit percobaan (Next Day Gratis)',
        'New part with no issue history · buy 1 trial unit (Free Next Day)'
      )
      .replace(
        'Part baru tanpa riwayat keluar · beli 1 unit percobaan',
        'New part with no issue history · buy 1 trial unit'
      )
      .replace(
        /^Baru aktif 1 hari \((\d+) unit\) · tunggu pengulangan di hari lain agar tidak overstock$/,
        '1-day new burst ($1 units) · wait for repeat demand on another day to prevent overstock'
      )
      .replace(
        /^Target stok siklus 4–5 hari: (\d+) unit \((.+?), laju ([\d.]+)\/hari kerja · (.+?)\)$/,
        '4–5 work-day cycle target: $1 units ($2, rate $3/work day · $4)'
      )
      .replace('Next Day Gratis', 'Free Next Day')
      .replace('Same Day mendesak', 'Urgent Same Day')
      .replace(
        /^Stok gudang \((\d+)\) cukup · saran batch (\d+) unit via Next Day Gratis$/,
        'Warehouse stock ($1) sufficient · suggested batch $2 units via Free Next Day'
      )
      .replace(
        /^Sesuai kekurangan (\d+) unit \(part baru, tanpa (?:stok )?cadangan\)$/,
        'Matches shortfall of $1 units (new part, no safety buffer)'
      )
      .replace(
        'Part baru · beli 1 unit sesuai kebutuhan minimum',
        'New part · buy 1 unit for minimum requirement'
      )
      .replace(
        /^Baru aktif 1 hari · beli pas (\d+) unit tanpa cadangan agar tidak bias$/,
        '1-day observation · buy exact $1 units without buffer to avoid bias'
      )
      .replace(
        'Baru aktif 1 hari · pantau pemakaian berikutnya sebelum stok cadangan',
        '1-day observation · monitor repeat usage before holding safety stock'
      )
      .replace(
        /^(\d+) kurang \+ (\d+) cadangan (.+?) \(laju ([\d.]+)\/hari kerja\)$/,
        '$1 short + $2 $3 buffer (rate $4/work day)'
      )
      .replace(
        /^(\d+) unit cadangan (.+?) \(laju ([\d.]+)\/hari kerja\)$/,
        '$1 units $2 safety buffer (rate $3/work day)'
      ),
  };
}
