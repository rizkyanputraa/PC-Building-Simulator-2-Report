export const PART_CATEGORIES = [
  'CPU',
  'CPU Cooling',
  'Motherboards',
  'RAM',
  'GPU',
  'SSD',
  'HDD',
  'M.2 Storage',
  'PSU',
  'Case Fans',
  'Cases',
  'Radiators',
  'Pump Reservoir',
  'CPU Blocks',
  'Motherboards Block',
  'RAM Block',
  'Heatsink',
  'GPU Block',
  'CPU Block',
  'Watercooled GPU',
] as const;

export type PartCategory = (typeof PART_CATEGORIES)[number];

export const CUSTOM_CABLE_CATEGORY = 'Kabel Kustom';

export type PartStoreType = 'standard' | 'watercool' | 'custom_cables';
export type CartPurchaseTarget = 'inventory' | 'equipment';

export const STANDARD_PART_CATEGORIES = [
  'CPU',
  'Motherboards',
  'GPU',
  'HDD',
  'PSU',
  'Cases',
  'CPU Cooling',
  'RAM',
  'SSD',
  'M.2 Storage',
  'Case Fans',
] as const;

const STANDARD_PART_CATEGORY_SET = new Set<string>(
  STANDARD_PART_CATEGORIES.map((c) => c.toLowerCase())
);

export const PART_STORE_META: Record<
  PartStoreType,
  { label: string; shortLabel: string; description: string }
> = {
  standard: {
    label: 'Toko Part Standar',
    shortLabel: 'Part Standar',
    description:
      'CPU, Motherboards, GPU, HDD, PSU, Cases, CPU Cooling, RAM, SSD, M.2 Storage, Case Fans',
  },
  watercool: {
    label: 'Toko Part Watercool',
    shortLabel: 'Part Watercool',
    description:
      'Radiators, Pump Reservoir, CPU/GPU/RAM/MB Block, Heatsink, Watercooled GPU',
  },
  custom_cables: {
    label: 'Toko Kabel Kustom',
    shortLabel: 'Kabel Kustom',
    description:
      'Kabel PSU sleeved/kustom (Masuk Akun Peralatan · Tidak masuk Persediaan)',
  },
};

export function getPartStoreType(category: string | null | undefined): PartStoreType {
  const clean = (category || '').trim().toLowerCase();
  if (clean === CUSTOM_CABLE_CATEGORY.toLowerCase()) return 'custom_cables';
  return STANDARD_PART_CATEGORY_SET.has(clean) ? 'standard' : 'watercool';
}

export const DEFAULT_SERVICE_CATEGORIES = [
  'Pembersihan',
  'Perbaikan Part',
  'Upgrade Hardware',
  'Instalasi OS & Driver',
  'Diagnosa & Stress Test',
  'Custom Watercooling',
] as const;

export const SERVICE_ORDER_TASK_PRESETS = [
  'Pasang / Ganti Part',
  'Thermal Paste',
  'Bersihkan Debu / Virus',
  'OC / Stress Test',
  '3DMark Benchmark',
  'Kabel Manajemen',
] as const;

export type TransactionType =
  | 'modal_awal'
  | 'pendapatan_jasa'
  | 'penjualan_rakitan'
  | 'pembelian_pc_bekas'
  | 'penjualan_pc_bekas'
  | 'penjualan_part'
  | 'pembelian_part'
  | 'pemakaian_part'
  | 'pembelian_peralatan'
  | 'penjualan_peralatan'
  | 'biaya_ongkir'
  | 'koreksi_stok'
  | 'koreksi_harga';

export interface TransactionTypeMeta {
  type: TransactionType;
  label: string;
  shortLabel: string;
  journalHint: string;
  creatable: boolean;
}

export const TRANSACTION_TYPE_META: Record<TransactionType, TransactionTypeMeta> = {
  modal_awal: {
    type: 'modal_awal',
    label: 'Modal Awal',
    shortLabel: 'Modal Awal',
    journalHint: 'Kas (+), Modal (+)',
    creatable: true,
  },
  pendapatan_jasa: {
    type: 'pendapatan_jasa',
    label: 'Pendapatan Jasa (Servis)',
    shortLabel: 'Pendapatan Jasa',
    journalHint: 'Kas (+), Pendapatan Jasa (+)',
    creatable: false,
  },
  penjualan_rakitan: {
    type: 'penjualan_rakitan',
    label: 'Penjualan Komputer Rakitan',
    shortLabel: 'Jual Rakitan',
    journalHint: 'Kas (+), Pendapatan Dagang (+)',
    creatable: true,
  },
  pembelian_pc_bekas: {
    type: 'pembelian_pc_bekas',
    label: 'Pembelian PC Bekas Rusak',
    shortLabel: 'Beli PC Bekas',
    journalHint: 'Kas (-), Persediaan PC Bekas (+)',
    creatable: true,
  },
  penjualan_pc_bekas: {
    type: 'penjualan_pc_bekas',
    label: 'Penjualan PC Bekas / Rekondisi',
    shortLabel: 'Jual PC Rekondisi',
    journalHint: 'Kas (+), Pendapatan Dagang (+), Persediaan PC Bekas (-), HPP (+)',
    creatable: true,
  },
  penjualan_part: {
    type: 'penjualan_part',
    label: 'Penjualan Part',
    shortLabel: 'Jual Part',
    journalHint: 'Kas (+), Pendapatan Lain-Lain (+), Persediaan (-), HPP (+)',
    creatable: true,
  },
  pembelian_part: {
    type: 'pembelian_part',
    label: 'Pembelian Part',
    shortLabel: 'Beli Part',
    journalHint: 'Kas (-), Persediaan (+)',
    creatable: true,
  },
  pemakaian_part: {
    type: 'pemakaian_part',
    label: 'Pemakaian Part',
    shortLabel: 'Pakai Part',
    journalHint: 'Persediaan (-), HPP (+)',
    creatable: true,
  },
  pembelian_peralatan: {
    type: 'pembelian_peralatan',
    label: 'Pembelian Peralatan',
    shortLabel: 'Beli Peralatan',
    journalHint: 'Kas (-), Peralatan (+)',
    creatable: true,
  },
  penjualan_peralatan: {
    type: 'penjualan_peralatan',
    label: 'Penjualan / Pelepasan Peralatan',
    shortLabel: 'Jual Peralatan',
    journalHint: 'Kas (+), Peralatan (-), Laba/Rugi Lain (+/-)',
    creatable: false,
  },
  biaya_ongkir: {
    type: 'biaya_ongkir',
    label: 'Biaya Ongkos Kirim',
    shortLabel: 'Biaya Ongkir',
    journalHint: 'Kas (-), Biaya Ongkos Kirim (+)',
    creatable: true,
  },
  koreksi_stok: {
    type: 'koreksi_stok',
    label: 'Koreksi Stok',
    shortLabel: 'Koreksi Stok',
    journalHint: 'Persediaan (+/-), Selisih Persediaan (+/-)',
    creatable: false,
  },
  koreksi_harga: {
    type: 'koreksi_harga',
    label: 'Penyesuaian Harga Beli',
    shortLabel: 'Koreksi Harga',
    journalHint: 'Persediaan (+/-), Selisih Persediaan (+/-)',
    creatable: false,
  },
};

export function formatCurrency(value: number, symbol = '$'): string {
  const abs = Math.abs(Math.round(value));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  return value < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('id-ID').format(Math.round(value));
}

export const DEFAULT_START_DATE_ISO = '2022-10-11';
export const SAME_DAY_SHIPPING_FEE = 100;

export type PartDeliveryType = 'same_day' | 'next_day';

export const PART_DELIVERY_META: Record<
  PartDeliveryType,
  { label: string; shortLabel: string; fee: number }
> = {
  same_day: {
    label: 'Same Day Delivery (+Ongkir 100)',
    shortLabel: 'Same Day',
    fee: SAME_DAY_SHIPPING_FEE,
  },
  next_day: {
    label: 'Next Day Delivery (Gratis Ongkir)',
    shortLabel: 'Next Day',
    fee: 0,
  },
};

export function getTodayISO(): string {
  return DEFAULT_START_DATE_ISO;
}

export function addDaysISO(dateISO: string, deltaDays: number): string {
  const [y, m, d] = (dateISO || DEFAULT_START_DATE_ISO).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return DEFAULT_START_DATE_ISO;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getWeekdayUTC(dateISO: string): number {
  const [y, m, d] = (dateISO || DEFAULT_START_DATE_ISO).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return 2;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekendISO(dateISO: string): boolean {
  const day = getWeekdayUTC(dateISO);
  return day === 0 || day === 6;
}

export function nextWorkingDayISO(dateISO: string): string {
  const clean = (dateISO || DEFAULT_START_DATE_ISO).slice(0, 10);
  const day = getWeekdayUTC(clean);
  if (day === 6) return addDaysISO(clean, 2);
  if (day === 0) return addDaysISO(clean, 1);
  return clean;
}

export function addWorkingDaysISO(dateISO: string, workingDays = 1): string {
  let current = (dateISO || DEFAULT_START_DATE_ISO).slice(0, 10);
  if (workingDays <= 0) return nextWorkingDayISO(current);
  let remaining = Math.round(workingDays);
  while (remaining > 0) {
    current = addDaysISO(current, 1);
    if (!isWeekendISO(current)) {
      remaining -= 1;
    }
  }
  return current;
}

export function nextBusinessDayISO(dateISO: string, workingDays = 1): string {
  return addWorkingDaysISO(dateISO, workingDays);
}

export function getSkippedWeekendDates(fromISO: string, toISO: string): string[] {
  const skipped: string[] = [];
  let cursor = addDaysISO(fromISO, 1);
  let guard = 0;
  while (cursor < toISO && guard < 14) {
    if (isWeekendISO(cursor)) skipped.push(cursor);
    cursor = addDaysISO(cursor, 1);
    guard += 1;
  }
  return skipped;
}

const BULAN_SHORT_ID = [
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

const HARI_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function formatDateID(dateISO: string, withDayName = false): string {
  const clean = (dateISO || DEFAULT_START_DATE_ISO).slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return clean;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const base = `${d} ${BULAN_SHORT_ID[m - 1]} ${y}`;
  if (!withDayName) return base;
  return `${HARI_SHORT_ID[dt.getUTCDay()]}, ${base}`;
}
