import {
  computeBalanceSheet,
  computeIncomeStatement,
  type BalanceSheetReport,
  type ComparativePeriodSnapshot,
  type ComparativeStatementsReport,
  type IncomeStatementReport,
  type PartMovementInfo,
  type TransactionRecord,
} from './accounting.ts';
import {
  DEFAULT_SERVICE_CATEGORIES,
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  SERVICE_ORDER_TASK_PRESETS,
  type TransactionType,
} from './constants.ts';
import {
  getTransactionTypeMetaLocalized,
  localizeComparativePeriodColumn,
  type AppLanguage,
} from './i18n.ts';
import type { WorkshopState } from './seedData.ts';

export const WORKSHOP_BACKUP_VERSION = 1;

export interface WorkshopBackupPayload {
  version: number;
  app: 'PCBS2-Accounting';
  exportedAt: string;
  slotName: string;
  data: WorkshopState;
}

export type ParseWorkshopBackupResult =
  | {
      ok: true;
      state: WorkshopState;
      slotName: string;
      exportedAt?: string;
    }
  | {
      ok: false;
      error: string;
    };

export function sanitizeFileSlug(input: string, fallback = 'bengkel-pc'): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

export function createWorkshopBackupPayload(
  state: WorkshopState,
  slotName: string
): WorkshopBackupPayload {
  const cloned = JSON.parse(JSON.stringify(state)) as WorkshopState;
  return {
    version: WORKSHOP_BACKUP_VERSION,
    app: 'PCBS2-Accounting',
    exportedAt: new Date().toISOString(),
    slotName: slotName.trim() || cloned.settings.shopName || 'Career Utama',
    data: cloned,
  };
}

export function serializeWorkshopBackup(state: WorkshopState, slotName: string): string {
  return JSON.stringify(createWorkshopBackupPayload(state, slotName), null, 2);
}

export function parseWorkshopBackupJson(rawJson: string): ParseWorkshopBackupResult {
  if (!rawJson || !rawJson.trim()) {
    return { ok: false, error: 'File backup kosong.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      ok: false,
      error: 'Format JSON tidak valid. Pastikan file merupakan hasil ekspor backup aplikasi ini.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Struktur file backup tidak dikenali.' };
  }

  const record = parsed as Record<string, unknown>;
  const rawCandidate =
    record.data && typeof record.data === 'object' && !Array.isArray(record.data)
      ? (record.data as Record<string, unknown>)
      : record;

  if (!rawCandidate.settings || typeof rawCandidate.settings !== 'object') {
    return { ok: false, error: 'Data pengaturan bengkel (settings) tidak ditemukan di file backup.' };
  }
  if (!Array.isArray(rawCandidate.parts) || !Array.isArray(rawCandidate.transactions)) {
    return {
      ok: false,
      error: 'Data transaksi atau master komponen tidak lengkap di dalam berkas cadangan.',
    };
  }

  const rawSettings = rawCandidate.settings as Record<string, unknown>;
  const shopName =
    typeof rawSettings.shopName === 'string' && rawSettings.shopName.trim()
      ? rawSettings.shopName.trim()
      : 'Bengkel PC Nusantara';

  const slotName =
    typeof record.slotName === 'string' && record.slotName.trim()
      ? record.slotName.trim()
      : shopName;

  const exportedAt = typeof record.exportedAt === 'string' ? record.exportedAt : undefined;

  const normalized: WorkshopState = {
    settings: {
      shopName,
      currencySymbol:
        typeof rawSettings.currencySymbol === 'string' && rawSettings.currencySymbol.trim()
          ? rawSettings.currencySymbol.trim()
          : '$',
      fastMovingMin: Math.max(1, Number(rawSettings.fastMovingMin) || 5),
      mediumMovingMin: Math.max(1, Number(rawSettings.mediumMovingMin) || 2),
      movementWindowDays: Math.max(1, Number(rawSettings.movementWindowDays) || 30),
      currentDate:
        typeof rawSettings.currentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawSettings.currentDate)
          ? rawSettings.currentDate
          : DEFAULT_START_DATE_ISO,
      serviceCategories:
        Array.isArray(rawSettings.serviceCategories) && rawSettings.serviceCategories.length > 0
          ? rawSettings.serviceCategories.map((c) => String(c)).filter(Boolean)
          : [...DEFAULT_SERVICE_CATEGORIES],
      serviceTaskPresets:
        Array.isArray(rawSettings.serviceTaskPresets) && rawSettings.serviceTaskPresets.length > 0
          ? rawSettings.serviceTaskPresets.map((t) => String(t)).filter(Boolean)
          : [...SERVICE_ORDER_TASK_PRESETS],
      onboardingCompleted:
        typeof rawSettings.onboardingCompleted === 'boolean'
          ? rawSettings.onboardingCompleted
          : true,
    },
    parts: (rawCandidate.parts as WorkshopState['parts']).map((p, idx) => ({
      id: Number(p?.id) || idx + 1,
      name: String(p?.name || `Part #${idx + 1}`),
      category: String(p?.category || PART_CATEGORIES[0]),
      buyPrice: Math.max(0, Math.round(Number(p?.buyPrice) || 0)),
      stock: Math.max(0, Math.round(Number(p?.stock) || 0)),
    })),
    transactions: (rawCandidate.transactions as WorkshopState['transactions']).map((t, idx) => ({
      id: Number(t?.id) || idx + 1,
      date:
        typeof t?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
          ? t.date
          : DEFAULT_START_DATE_ISO,
      type: String(t?.type || 'pendapatan_lain'),
      description: String(t?.description || '-'),
      category: String(t?.category || 'Lainnya'),
      nominal: Math.round(Number(t?.nominal) || 0),
      partId: t?.partId != null ? Number(t.partId) : null,
      partName: t?.partName != null ? String(t.partName) : null,
      partCategory: t?.partCategory != null ? String(t.partCategory) : null,
      qty: t?.qty != null ? Number(t.qty) : null,
      unitPrice: t?.unitPrice != null ? Number(t.unitPrice) : null,
      usageContext: t?.usageContext != null ? String(t.usageContext) : null,
      isPaid: t?.isPaid !== false,
      paidDate: typeof t?.paidDate === 'string' ? t.paidDate : null,
      usedPcId: t?.usedPcId != null ? Number(t.usedPcId) : null,
      orderId: t?.orderId != null ? Number(t.orderId) : null,
      notes: t?.notes != null ? String(t.notes) : null,
    })),
    serviceOrders: Array.isArray(rawCandidate.serviceOrders)
      ? JSON.parse(JSON.stringify(rawCandidate.serviceOrders))
      : [],
    usedPcs: Array.isArray(rawCandidate.usedPcs)
      ? JSON.parse(JSON.stringify(rawCandidate.usedPcs))
      : [],
    needsItems: Array.isArray(rawCandidate.needsItems)
      ? JSON.parse(JSON.stringify(rawCandidate.needsItems))
      : [],
    recipes: Array.isArray(rawCandidate.recipes)
      ? JSON.parse(JSON.stringify(rawCandidate.recipes))
      : [],
    savedCharts: Array.isArray(rawCandidate.savedCharts)
      ? JSON.parse(JSON.stringify(rawCandidate.savedCharts))
      : [],
    cartItems: Array.isArray(rawCandidate.cartItems)
      ? JSON.parse(JSON.stringify(rawCandidate.cartItems))
      : [],
    pendingDeliveries: Array.isArray(rawCandidate.pendingDeliveries)
      ? JSON.parse(JSON.stringify(rawCandidate.pendingDeliveries))
      : [],
    notes: Array.isArray(rawCandidate.notes)
      ? JSON.parse(JSON.stringify(rawCandidate.notes))
      : [],
    shopListings: Array.isArray(rawCandidate.shopListings)
      ? JSON.parse(JSON.stringify(rawCandidate.shopListings))
      : [],
  };

  return {
    ok: true,
    state: normalized,
    slotName,
    exportedAt,
  };
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;
}

export function buildTransactionsCsv(
  transactions: TransactionRecord[],
  currencySymbol: string,
  lang: AppLanguage = 'id'
): string {
  const en = lang === 'en';
  const headers = en
    ? [
        'ID',
        'Date',
        'Type',
        'Type Label',
        'Description',
        'Category',
        'Part Name',
        'Qty',
        `Unit Price (${currencySymbol})`,
        `Amount (${currencySymbol})`,
        'Payment Status',
        'Paid Date',
        'Notes',
      ]
    : [
        'ID',
        'Tanggal',
        'Jenis',
        'Label Jenis',
        'Keterangan',
        'Kategori',
        'Nama Komponen',
        'Kuantitas',
        `Harga Satuan (${currencySymbol})`,
        `Nominal (${currencySymbol})`,
        'Status Pembayaran',
        'Tanggal Pelunasan',
        'Catatan',
      ];

  const rows = transactions.map((tx) => {
    const meta = getTransactionTypeMetaLocalized(tx.type as TransactionType, lang);
    const statusLabel = en ? 'Cash / Completed' : 'Tunai / Selesai';

    return [
      tx.id,
      tx.date,
      tx.type,
      meta?.shortLabel || tx.type,
      tx.description,
      tx.category,
      tx.partName || '',
      tx.qty ?? '',
      tx.unitPrice ?? '',
      tx.nominal,
      statusLabel,
      tx.paidDate || '',
      tx.notes || '',
    ];
  });

  return toCsvString(headers, rows);
}

export function buildInventoryCsv(
  rows: PartMovementInfo[],
  currencySymbol: string,
  lang: AppLanguage = 'id'
): string {
  const en = lang === 'en';
  const headers = en
    ? [
        'ID',
        'Part Name',
        'Category',
        'Stock',
        `Unit Cost (${currencySymbol})`,
        `Inventory Value (${currencySymbol})`,
        'Movement Status',
        'Outbound Frequency',
        'Units Issued',
        'Relative Score (%)',
        'Last Issued Date',
      ]
    : [
        'ID',
        'Nama Komponen',
        'Kategori',
        'Stok',
        `Harga Beli Satuan (${currencySymbol})`,
        `Nilai Persediaan (${currencySymbol})`,
        'Status Pergerakan',
        'Frekuensi Keluar',
        'Unit Keluar',
        'Skor Relatif (%)',
        'Terakhir Keluar',
      ];

  const csvRows = rows.map((r) => [
    r.partId,
    r.partName,
    r.category,
    r.stock,
    r.buyPrice,
    r.inventoryValue,
    r.status,
    r.outCount,
    r.outQty30d,
    r.relativeScore,
    r.lastUsedDate || '',
  ]);

  return toCsvString(headers, csvRows);
}

export function buildSingleStatementsCsv(
  balanceSheet: BalanceSheetReport,
  incomeStatement: IncomeStatementReport,
  startDate: string,
  endDate: string,
  currencySymbol: string,
  lang: AppLanguage = 'id'
): string {
  const en = lang === 'en';
  const headers = en
    ? ['Section', 'Account Line', 'Period', `Value (${currencySymbol})`]
    : ['Bagian', 'Pos / Akun', 'Periode', `Nilai (${currencySymbol})`];

  const asOf = en ? `As of ${endDate}` : `Per ${endDate}`;
  const periodStr = en ? `${startDate} to ${endDate}` : `${startDate} s/d ${endDate}`;

  const rows: Array<Array<string | number>> = en
    ? [
        ['BALANCE SHEET - ASSETS', 'Cash & Cash Equivalents', asOf, balanceSheet.kas],
        ['BALANCE SHEET - ASSETS', 'Workshop Equipment', asOf, balanceSheet.peralatan],
        ['BALANCE SHEET - ASSETS', 'Parts Inventory', asOf, balanceSheet.persediaanTotal],
        ['BALANCE SHEET - ASSETS', 'Inventory in Transit', asOf, balanceSheet.persediaanDalamPerjalanan],
        ['BALANCE SHEET - ASSETS', 'Used PCs Inventory', asOf, balanceSheet.persediaanPcBekas],
        ['BALANCE SHEET - ASSETS', 'TOTAL ASSETS', asOf, balanceSheet.totalAset],
        ['BALANCE SHEET - EQUITY', 'Opening / Paid-In Capital', asOf, balanceSheet.modalAwal],
        ['BALANCE SHEET - EQUITY', 'Prior Retained Earnings', asOf, balanceSheet.labaDitahanTahunLalu],
        ['BALANCE SHEET - EQUITY', 'Current Year Earnings', asOf, balanceSheet.labaTahunBerjalan],
        ['BALANCE SHEET - EQUITY', 'TOTAL EQUITY', asOf, balanceSheet.totalModal],
        ['INCOME STATEMENT - REVENUE', 'Service Revenue', periodStr, incomeStatement.pendapatanJasa],
        ['INCOME STATEMENT - REVENUE', 'Merchandise Revenue', periodStr, incomeStatement.pendapatanDagang],
        ['INCOME STATEMENT - REVENUE', 'Other Revenue', periodStr, incomeStatement.pendapatanLain],
        ['INCOME STATEMENT - REVENUE', 'TOTAL REVENUE', periodStr, incomeStatement.totalPendapatan],
        ['INCOME STATEMENT - COGS', 'Cost of Goods Sold (COGS)', periodStr, incomeStatement.hpp],
        ['INCOME STATEMENT - GROSS PROFIT', 'GROSS PROFIT', periodStr, incomeStatement.labaKotor],
        ['INCOME STATEMENT - EXPENSES', 'Shipping Expense', periodStr, incomeStatement.biayaOngkir],
        ['INCOME STATEMENT - EXPENSES', 'Inventory Variance', periodStr, incomeStatement.selisihPersediaan],
        ['INCOME STATEMENT - EXPENSES', 'TOTAL OPERATING EXPENSES', periodStr, incomeStatement.totalBiayaOperasional],
        ['INCOME STATEMENT - NET INCOME', 'NET INCOME', periodStr, incomeStatement.labaBersih],
      ]
    : [
        ['NERACA - ASET', 'Kas', asOf, balanceSheet.kas],
        ['NERACA - ASET', 'Peralatan Bengkel', asOf, balanceSheet.peralatan],
        ['NERACA - ASET', 'Persediaan Komponen', asOf, balanceSheet.persediaanTotal],
        ['NERACA - ASET', 'Persediaan Dalam Perjalanan', asOf, balanceSheet.persediaanDalamPerjalanan],
        ['NERACA - ASET', 'Persediaan PC Bekas', asOf, balanceSheet.persediaanPcBekas],
        ['NERACA - ASET', 'TOTAL ASET', asOf, balanceSheet.totalAset],
        ['NERACA - EKUITAS', 'Modal Awal / Disetor', asOf, balanceSheet.modalAwal],
        ['NERACA - EKUITAS', 'Laba Ditahan Tahun Lalu', asOf, balanceSheet.labaDitahanTahunLalu],
        ['NERACA - EKUITAS', 'Laba Tahun Berjalan', asOf, balanceSheet.labaTahunBerjalan],
        ['NERACA - EKUITAS', 'TOTAL MODAL & EKUITAS', asOf, balanceSheet.totalModal],
        ['LABA RUGI - PENDAPATAN', 'Pendapatan Jasa', periodStr, incomeStatement.pendapatanJasa],
        ['LABA RUGI - PENDAPATAN', 'Pendapatan Dagang', periodStr, incomeStatement.pendapatanDagang],
        ['LABA RUGI - PENDAPATAN', 'Pendapatan Lain-Lain', periodStr, incomeStatement.pendapatanLain],
        ['LABA RUGI - PENDAPATAN', 'TOTAL PENDAPATAN', periodStr, incomeStatement.totalPendapatan],
        ['LABA RUGI - HPP', 'Harga Pokok Penjualan (HPP)', periodStr, incomeStatement.hpp],
        ['LABA RUGI - LABA KOTOR', 'LABA KOTOR', periodStr, incomeStatement.labaKotor],
        ['LABA RUGI - BEBAN', 'Biaya Ongkos Kirim', periodStr, incomeStatement.biayaOngkir],
        ['LABA RUGI - BEBAN', 'Selisih Persediaan', periodStr, incomeStatement.selisihPersediaan],
        ['LABA RUGI - BEBAN', 'TOTAL BIAYA OPERASIONAL', periodStr, incomeStatement.totalBiayaOperasional],
        ['LABA RUGI - HASIL BERSIH', 'LABA BERSIH', periodStr, incomeStatement.labaBersih],
      ];

  for (const cat of PART_CATEGORIES) {
    const val = balanceSheet.persediaanByCategory[cat] ?? 0;
    if (val !== 0) {
      rows.push([en ? 'PARTS INVENTORY BREAKDOWN' : 'RINCIAN PERSEDIAAN KOMPONEN', cat, asOf, val]);
    }
  }

  return toCsvString(headers, rows);
}

export function buildComparativeStatementsCsv(
  report: ComparativeStatementsReport,
  currencySymbol: string,
  lang: AppLanguage = 'id'
): string {
  const en = lang === 'en';
  const cols: ComparativePeriodSnapshot[] = report.columns.map((c) => ({
    ...c,
    period: localizeComparativePeriodColumn(c.period, report.granularity, lang),
  }));
  const periodHeaders = cols.map(
    (c: ComparativePeriodSnapshot) =>
      `${c.period.label} (${c.period.incomeStartDate} ${en ? 'to' : 's/d'} ${c.period.endDate})`
  );
  const headers = en
    ? ['Statement', 'Account Line', ...periodHeaders, `Latest Variance (${currencySymbol})`]
    : ['Laporan', 'Pos / Akun', ...periodHeaders, `Selisih Terakhir (${currencySymbol})`];

  const getLastDelta = (values: number[]) => {
    if (values.length < 2) return 0;
    return values[values.length - 1] - values[values.length - 2];
  };

  const addRow = (
    sectionName: string,
    label: string,
    values: number[]
  ): Array<string | number> => [
    sectionName,
    label,
    ...values,
    getLastDelta(values),
  ];

  const isSec = en ? 'Income Statement (Closed Annually)' : 'Laba Rugi (Tutup Tahun)';
  const bsSec = en ? 'Balance Sheet (Continuous)' : 'Neraca (Berkesinambungan)';

  const rows: Array<Array<string | number>> = en
    ? [
        addRow(isSec, 'Service Revenue', cols.map((c) => c.incomeStatement.pendapatanJasa)),
        addRow(isSec, 'Merchandise Revenue', cols.map((c) => c.incomeStatement.pendapatanDagang)),
        addRow(isSec, 'Other Revenue', cols.map((c) => c.incomeStatement.pendapatanLain)),
        addRow(isSec, 'Total Revenue', cols.map((c) => c.incomeStatement.totalPendapatan)),
        addRow(isSec, 'Cost of Goods Sold (COGS)', cols.map((c) => c.incomeStatement.hpp)),
        addRow(isSec, 'Gross Profit', cols.map((c) => c.incomeStatement.labaKotor)),
        addRow(isSec, 'Shipping Expense', cols.map((c) => c.incomeStatement.biayaOngkir)),
        addRow(isSec, 'Inventory Variance', cols.map((c) => c.incomeStatement.selisihPersediaan)),
        addRow(isSec, 'Total Operating Expenses', cols.map((c) => c.incomeStatement.totalBiayaOperasional)),
        addRow(isSec, 'Net Income', cols.map((c) => c.incomeStatement.labaBersih)),
        addRow(bsSec, 'Cash', cols.map((c) => c.balanceSheet.kas)),
        addRow(bsSec, 'Workshop Equipment', cols.map((c) => c.balanceSheet.peralatan)),
        addRow(bsSec, 'Parts Inventory', cols.map((c) => c.balanceSheet.persediaanTotal)),
        addRow(bsSec, 'Inventory in Transit', cols.map((c) => c.balanceSheet.persediaanDalamPerjalanan)),
        addRow(bsSec, 'Used PCs Inventory', cols.map((c) => c.balanceSheet.persediaanPcBekas)),
        addRow(bsSec, 'Total Assets', cols.map((c) => c.balanceSheet.totalAset)),
        addRow(bsSec, 'Opening Capital', cols.map((c) => c.balanceSheet.modalAwal)),
        addRow(bsSec, 'Prior Retained Earnings', cols.map((c) => c.balanceSheet.labaDitahanTahunLalu)),
        addRow(bsSec, 'Current Year Earnings', cols.map((c) => c.balanceSheet.labaTahunBerjalan)),
        addRow(bsSec, 'Total Equity', cols.map((c) => c.balanceSheet.totalModal)),
      ]
    : [
        addRow(isSec, 'Pendapatan Jasa', cols.map((c) => c.incomeStatement.pendapatanJasa)),
        addRow(isSec, 'Pendapatan Dagang', cols.map((c) => c.incomeStatement.pendapatanDagang)),
        addRow(isSec, 'Pendapatan Lain-Lain', cols.map((c) => c.incomeStatement.pendapatanLain)),
        addRow(isSec, 'Total Pendapatan', cols.map((c) => c.incomeStatement.totalPendapatan)),
        addRow(isSec, 'Harga Pokok Penjualan (HPP)', cols.map((c) => c.incomeStatement.hpp)),
        addRow(isSec, 'Laba Kotor', cols.map((c) => c.incomeStatement.labaKotor)),
        addRow(isSec, 'Biaya Ongkos Kirim', cols.map((c) => c.incomeStatement.biayaOngkir)),
        addRow(isSec, 'Selisih Persediaan', cols.map((c) => c.incomeStatement.selisihPersediaan)),
        addRow(isSec, 'Total Biaya Operasional', cols.map((c) => c.incomeStatement.totalBiayaOperasional)),
        addRow(isSec, 'Laba Bersih', cols.map((c) => c.incomeStatement.labaBersih)),
        addRow(bsSec, 'Kas', cols.map((c) => c.balanceSheet.kas)),
        addRow(bsSec, 'Peralatan Bengkel', cols.map((c) => c.balanceSheet.peralatan)),
        addRow(bsSec, 'Persediaan Komponen', cols.map((c) => c.balanceSheet.persediaanTotal)),
        addRow(bsSec, 'Persediaan Dalam Perjalanan', cols.map((c) => c.balanceSheet.persediaanDalamPerjalanan)),
        addRow(bsSec, 'Persediaan PC Bekas', cols.map((c) => c.balanceSheet.persediaanPcBekas)),
        addRow(bsSec, 'Total Aset', cols.map((c) => c.balanceSheet.totalAset)),
        addRow(bsSec, 'Modal Awal', cols.map((c) => c.balanceSheet.modalAwal)),
        addRow(bsSec, 'Laba Ditahan Tahun Lalu', cols.map((c) => c.balanceSheet.labaDitahanTahunLalu)),
        addRow(bsSec, 'Laba Tahun Berjalan', cols.map((c) => c.balanceSheet.labaTahunBerjalan)),
        addRow(bsSec, 'Total Modal & Ekuitas', cols.map((c) => c.balanceSheet.totalModal)),
      ];

  return toCsvString(headers, rows);
}

export function triggerBlobDownload(
  filename: string,
  content: string | Blob,
  mimeType: string
): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export { computeBalanceSheet, computeIncomeStatement };
