import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  BalanceSheetReport,
  ComparativePeriodSnapshot,
  ComparativeStatementsReport,
  ComparisonGranularity,
  FinancialRatiosAnalysis,
  IncomeStatementReport,
} from './accounting.ts';
import { formatCurrency } from './constants.ts';
import {
  formatNumberLocalized,
  getOverallHealthLabel,
  getRatioCategoryLabel,
  localizeComparativePeriodColumn,
  localizeFinancialRatiosAnalysis,
  type AppLanguage,
} from './i18n.ts';

function getGranularityLabel(g: ComparisonGranularity, lang: AppLanguage): string {
  const map: Record<ComparisonGranularity, { id: string; en: string }> = {
    day_to_day: { id: 'Harian (Day to Day)', en: 'Day to Day' },
    week_to_week: { id: 'Mingguan (Week to Week)', en: 'Week to Week' },
    month_to_month: { id: 'Bulanan (Month to Month)', en: 'Month to Month' },
    year_to_year: { id: 'Tahunan (Year to Year)', en: 'Year to Year' },
  };
  return map[g][lang];
}

function fmtMoney(val: number, sym: string, lang: AppLanguage): string {
  if (lang === 'en') {
    const abs = Math.abs(Math.round(val));
    const formatted = formatNumberLocalized(abs, 'en');
    return val < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`;
  }
  return formatCurrency(val, sym);
}

function asciiSafe(text: string): string {
  return text
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('≥', '>=')
    .replaceAll('≤', '<=')
    .replaceAll('×', 'x')
    .replaceAll('→', '->')
    .replaceAll('·', '|');
}

function addPageFooters(doc: jsPDF, shopName: string, lang: AppLanguage) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(asciiSafe(shopName), 14, pageHeight - 8);
    const pageLabel =
      lang === 'en' ? `Page ${i} of ${totalPages}` : `Halaman ${i} dari ${totalPages}`;
    doc.text(pageLabel, pageWidth - 14, pageHeight - 8, {
      align: 'right',
    });
  }
}

function drawDocumentHeader(
  doc: jsPDF,
  opts: { shopName: string; title: string; subtitle: string; badge?: string }
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 26, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(asciiSafe(opts.shopName), 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(148, 163, 184);
  doc.text(asciiSafe(opts.title), 14, 17);

  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(asciiSafe(opts.subtitle), 14, 22);

  if (opts.badge) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(56, 189, 248);
    doc.text(asciiSafe(opts.badge), pageWidth - 14, 13, { align: 'right' });
  }

  return 34;
}

function getNextTableY(doc: jsPDF, fallback: number): number {
  const docWithLast = doc as jsPDF & { lastAutoTable?: { finalY: number } };
  return docWithLast.lastAutoTable ? docWithLast.lastAutoTable.finalY + 9 : fallback;
}

export function buildSingleStatementsPdfDoc(params: {
  shopName: string;
  startDate: string;
  endDate: string;
  balanceSheet: BalanceSheetReport;
  incomeStatement: IncomeStatementReport;
  sym: string;
  lang?: AppLanguage;
}): jsPDF {
  const { shopName, startDate, endDate, balanceSheet, incomeStatement, sym, lang = 'id' } = params;
  const en = lang === 'en';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  let cursorY = drawDocumentHeader(doc, {
    shopName,
    title: en
      ? 'Financial Statements - Balance Sheet & Income Statement'
      : 'Laporan Keuangan - Neraca & Laba Rugi',
    subtitle: en
      ? `Income Statement: ${startDate} to ${endDate} | Balance Sheet as of ${endDate}`
      : `Laba Rugi: ${startDate} s/d ${endDate} | Posisi Neraca per ${endDate}`,
    badge: balanceSheet.isBalanced
      ? en
        ? 'BALANCED'
        : 'NERACA SEIMBANG'
      : en
        ? 'CHECK VARIANCE'
        : 'CEK SELISIH NERACA',
  });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(en ? '1. Income Statement (Profit & Loss)' : '1. Laporan Laba Rugi', 14, cursorY);

  const subtotalLabels = new Set(
    en
      ? ['Total Revenue', 'Gross Profit', 'Total Operating Expenses', 'NET INCOME']
      : ['Total Pendapatan', 'Laba Kotor', 'Total Biaya Operasional', 'LABA BERSIH PERIODE']
  );
  const netLabel = en ? 'NET INCOME' : 'LABA BERSIH PERIODE';

  autoTable(doc, {
    startY: cursorY + 3,
    head: [en ? ['Account Line', 'Category', 'Amount'] : ['Pos Laba Rugi', 'Kategori', 'Nominal']],
    body: en
      ? [
          ['Service Revenue (Repair)', 'Revenue', fmtMoney(incomeStatement.pendapatanJasa, sym, lang)],
          [
            'Merchandise Revenue (Custom & Used PCs)',
            'Revenue',
            fmtMoney(incomeStatement.pendapatanDagang, sym, lang),
          ],
          ['Other Revenue (Parts)', 'Revenue', fmtMoney(incomeStatement.pendapatanLain, sym, lang)],
          ['Total Revenue', 'Subtotal', fmtMoney(incomeStatement.totalPendapatan, sym, lang)],
          ['Cost of Goods Sold (COGS)', 'COGS', `(${fmtMoney(incomeStatement.hpp, sym, lang)})`],
          ['Gross Profit', 'Subtotal', fmtMoney(incomeStatement.labaKotor, sym, lang)],
          ['Parts Shipping Expense', 'Expense', fmtMoney(incomeStatement.biayaOngkir, sym, lang)],
          [
            'Inventory Adjustment Variance',
            'Expense',
            fmtMoney(incomeStatement.selisihPersediaan, sym, lang),
          ],
          [
            'Total Operating Expenses',
            'Subtotal',
            `(${fmtMoney(incomeStatement.totalBiayaOperasional, sym, lang)})`,
          ],
          ['NET INCOME', 'Net Result', fmtMoney(incomeStatement.labaBersih, sym, lang)],
        ]
      : [
          ['Pendapatan Jasa Servis', 'Pendapatan', fmtMoney(incomeStatement.pendapatanJasa, sym, lang)],
          [
            'Pendapatan Penjualan Rakitan & PC Bekas',
            'Pendapatan',
            fmtMoney(incomeStatement.pendapatanDagang, sym, lang),
          ],
          ['Pendapatan Lain-Lain (Part)', 'Pendapatan', fmtMoney(incomeStatement.pendapatanLain, sym, lang)],
          ['Total Pendapatan', 'Subtotal', fmtMoney(incomeStatement.totalPendapatan, sym, lang)],
          ['Harga Pokok Penjualan (HPP)', 'HPP', `(${fmtMoney(incomeStatement.hpp, sym, lang)})`],
          ['Laba Kotor', 'Subtotal', fmtMoney(incomeStatement.labaKotor, sym, lang)],
          ['Biaya Ongkos Kirim Komponen', 'Beban', fmtMoney(incomeStatement.biayaOngkir, sym, lang)],
          [
            'Selisih / Koreksi Persediaan',
            'Beban',
            fmtMoney(incomeStatement.selisihPersediaan, sym, lang),
          ],
          [
            'Total Biaya Operasional',
            'Subtotal',
            `(${fmtMoney(incomeStatement.totalBiayaOperasional, sym, lang)})`,
          ],
          ['LABA BERSIH PERIODE', 'Hasil Akhir', fmtMoney(incomeStatement.labaBersih, sym, lang)],
        ],
    theme: 'grid',
    headStyles: { fillColor: [2, 132, 199], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
    didParseCell(data) {
      const label = String((data.row.raw as unknown[])?.[0] ?? '');
      if (subtotalLabels.has(label)) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = label === netLabel ? [224, 242, 254] : [241, 245, 249];
      }
    },
  });

  cursorY = getNextTableY(doc, 130);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    en ? `2. Balance Sheet (Position as of ${endDate})` : `2. Neraca (Posisi Keuangan per ${endDate})`,
    14,
    cursorY
  );

  const bsTotalLabels = new Set(
    en ? ['TOTAL ASSETS', 'TOTAL EQUITY'] : ['TOTAL ASET', 'TOTAL MODAL & EKUITAS']
  );

  autoTable(doc, {
    startY: cursorY + 3,
    head: [en ? ['Balance Sheet Account', 'Group', 'Balance'] : ['Pos Neraca', 'Kelompok', 'Saldo']],
    body: en
      ? [
          ['Cash & Cash Equivalents', 'Current Assets', fmtMoney(balanceSheet.kas, sym, lang)],
          ['Active Parts Inventory', 'Current Assets', fmtMoney(balanceSheet.persediaanTotal, sym, lang)],
          [
            'Inventory in Transit (Next Day)',
            'Current Assets',
            fmtMoney(balanceSheet.persediaanDalamPerjalanan, sym, lang),
          ],
          ['Used PCs Inventory', 'Current Assets', fmtMoney(balanceSheet.persediaanPcBekas, sym, lang)],
          ['Workshop Equipment', 'Fixed Assets', fmtMoney(balanceSheet.peralatan, sym, lang)],
          ['TOTAL ASSETS', 'Total Assets', fmtMoney(balanceSheet.totalAset, sym, lang)],
          ['Paid-In / Opening Capital', 'Equity', fmtMoney(balanceSheet.modalAwal, sym, lang)],
          ['Prior Retained Earnings', 'Equity', fmtMoney(balanceSheet.labaDitahanTahunLalu, sym, lang)],
          ['Current Year Earnings', 'Equity', fmtMoney(balanceSheet.labaTahunBerjalan, sym, lang)],
          ['TOTAL EQUITY', 'Total Equity', fmtMoney(balanceSheet.totalModal, sym, lang)],
        ]
      : [
          ['Kas & Setara Kas', 'Aset Lancar', fmtMoney(balanceSheet.kas, sym, lang)],
          ['Persediaan Komponen Aktif', 'Aset Lancar', fmtMoney(balanceSheet.persediaanTotal, sym, lang)],
          [
            'Persediaan dalam Perjalanan (Next Day)',
            'Aset Lancar',
            fmtMoney(balanceSheet.persediaanDalamPerjalanan, sym, lang),
          ],
          ['Persediaan PC Bekas', 'Aset Lancar', fmtMoney(balanceSheet.persediaanPcBekas, sym, lang)],
          ['Peralatan & Perlengkapan Bengkel', 'Aset Tetap', fmtMoney(balanceSheet.peralatan, sym, lang)],
          ['TOTAL ASET', 'Jumlah Aktiva', fmtMoney(balanceSheet.totalAset, sym, lang)],
          ['Modal Awal / Disetor', 'Ekuitas', fmtMoney(balanceSheet.modalAwal, sym, lang)],
          [
            'Laba Ditahan Tahun Sebelumnya',
            'Ekuitas',
            fmtMoney(balanceSheet.labaDitahanTahunLalu, sym, lang),
          ],
          ['Laba Tahun Berjalan', 'Ekuitas', fmtMoney(balanceSheet.labaTahunBerjalan, sym, lang)],
          ['TOTAL MODAL & EKUITAS', 'Jumlah Pasiva', fmtMoney(balanceSheet.totalModal, sym, lang)],
        ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
    didParseCell(data) {
      const label = String((data.row.raw as unknown[])?.[0] ?? '');
      if (bsTotalLabels.has(label)) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [224, 242, 254];
      }
    },
  });

  addPageFooters(doc, shopName, lang);
  return doc;
}

export function buildComparativeStatementsPdfDoc(params: {
  shopName: string;
  report: ComparativeStatementsReport;
  sym: string;
  lang?: AppLanguage;
}): jsPDF {
  const { shopName, report, sym, lang = 'id' } = params;
  const en = lang === 'en';
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const cols: ComparativePeriodSnapshot[] = report.columns.map((c) => ({
    ...c,
    period: localizeComparativePeriodColumn(c.period, report.granularity, lang),
  }));

  let cursorY = drawDocumentHeader(doc, {
    shopName,
    title: en
      ? `Comparative Financial Statements - ${getGranularityLabel(report.granularity, 'en')}`
      : `Perbandingan Laporan Keuangan - ${getGranularityLabel(report.granularity, 'id')}`,
    subtitle: en
      ? `Anchor Date: ${report.anchorDate} | Income Statement closes Dec 31; Balance Sheet rolls forward continuously`
      : `Tanggal Acuan: ${report.anchorDate} | Laba Rugi ditutup setiap 31 Des, Neraca berkesinambungan lintas tahun`,
    badge: en ? `${cols.length} PERIODS` : `${cols.length} PERIODE`,
  });

  const periodHeaders = cols.map(
    (c) =>
      `${c.period.label}\n(${c.period.incomeStartDate} ${en ? 'to' : 's/d'} ${c.period.endDate})`
  );
  const deltaHeader =
    cols.length >= 2
      ? `${en ? 'Latest Change' : 'Selisih Terakhir'}\n(${cols[cols.length - 2].period.label} -> ${cols[cols.length - 1].period.label})`
      : en
        ? 'Variance'
        : 'Selisih';

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    en
      ? '1. Comparative Income Statement (Closed Annually)'
      : '1. Perbandingan Laporan Laba Rugi (Ditutup Setiap Ganti Tahun)',
    14,
    cursorY
  );

  const fmtDelta = (curr: number, prev: number) => {
    const d = curr - prev;
    if (d === 0) return '0';
    return `${d > 0 ? '+' : ''}${fmtMoney(d, sym, lang)}`;
  };

  const makeRow = (
    label: string,
    pick: (c: ComparativePeriodSnapshot) => number
  ): string[] => {
    const vals = cols.map((c) => fmtMoney(pick(c), sym, lang));
    const delta =
      cols.length >= 2
        ? fmtDelta(pick(cols[cols.length - 1]), pick(cols[cols.length - 2]))
        : '-';
    return [label, ...vals, delta];
  };

  const isHighlight = new Set(
    en
      ? ['Total Revenue', 'Gross Profit', 'Net Income']
      : ['Total Pendapatan', 'Laba Kotor', 'Laba Bersih']
  );
  const isNetName = en ? 'Net Income' : 'Laba Bersih';

  autoTable(doc, {
    startY: cursorY + 3,
    head: [[en ? 'Income Statement Line' : 'Pos Laba Rugi', ...periodHeaders, deltaHeader]],
    body: en
      ? [
          makeRow('Service Revenue', (c) => c.incomeStatement.pendapatanJasa),
          makeRow('Merchandise Revenue', (c) => c.incomeStatement.pendapatanDagang),
          makeRow('Other Revenue', (c) => c.incomeStatement.pendapatanLain),
          makeRow('Total Revenue', (c) => c.incomeStatement.totalPendapatan),
          makeRow('Cost of Goods Sold (COGS)', (c) => c.incomeStatement.hpp),
          makeRow('Gross Profit', (c) => c.incomeStatement.labaKotor),
          makeRow('Total Operating Expenses', (c) => c.incomeStatement.totalBiayaOperasional),
          makeRow('Net Income', (c) => c.incomeStatement.labaBersih),
        ]
      : [
          makeRow('Pendapatan Jasa', (c) => c.incomeStatement.pendapatanJasa),
          makeRow('Pendapatan Dagang', (c) => c.incomeStatement.pendapatanDagang),
          makeRow('Pendapatan Lain-Lain', (c) => c.incomeStatement.pendapatanLain),
          makeRow('Total Pendapatan', (c) => c.incomeStatement.totalPendapatan),
          makeRow('Harga Pokok Penjualan (HPP)', (c) => c.incomeStatement.hpp),
          makeRow('Laba Kotor', (c) => c.incomeStatement.labaKotor),
          makeRow('Total Biaya Operasional', (c) => c.incomeStatement.totalBiayaOperasional),
          makeRow('Laba Bersih', (c) => c.incomeStatement.labaBersih),
        ],
    theme: 'grid',
    headStyles: { fillColor: [2, 132, 199], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index > 0) {
        data.cell.styles.halign = 'right';
      }
      const label = String((data.row.raw as unknown[])?.[0] ?? '');
      if (isHighlight.has(label)) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = label === isNetName ? [224, 242, 254] : [241, 245, 249];
      }
    },
  });

  cursorY = getNextTableY(doc, 120);
  if (cursorY > 150) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    en
      ? '2. Comparative Balance Sheet (Cumulative / Continuous)'
      : '2. Perbandingan Neraca (Akumulatif / Berkesinambungan)',
    14,
    cursorY
  );

  const bsHighlight = new Set(
    en ? ['TOTAL ASSETS', 'TOTAL EQUITY'] : ['TOTAL ASET', 'TOTAL MODAL & EKUITAS']
  );

  autoTable(doc, {
    startY: cursorY + 3,
    head: [
      [
        en ? 'Balance Sheet Line (Period Ending)' : 'Pos Neraca (Saldo Akhir Periode)',
        ...cols.map((c) => `${c.period.label}\n(${en ? 'as of' : 'per'} ${c.period.endDate})`),
        deltaHeader,
      ],
    ],
    body: en
      ? [
          makeRow('Cash', (c) => c.balanceSheet.kas),
          makeRow('Parts Inventory', (c) => c.balanceSheet.persediaanTotal),
          makeRow('Inventory in Transit', (c) => c.balanceSheet.persediaanDalamPerjalanan),
          makeRow('Used PCs Inventory', (c) => c.balanceSheet.persediaanPcBekas),
          makeRow('Workshop Equipment', (c) => c.balanceSheet.peralatan),
          makeRow('TOTAL ASSETS', (c) => c.balanceSheet.totalAset),
          makeRow('Opening / Paid-In Capital', (c) => c.balanceSheet.modalAwal),
          makeRow('Prior Retained Earnings', (c) => c.balanceSheet.labaDitahanTahunLalu),
          makeRow('Current Year Earnings', (c) => c.balanceSheet.labaTahunBerjalan),
          makeRow('TOTAL EQUITY', (c) => c.balanceSheet.totalModal),
        ]
      : [
          makeRow('Kas', (c) => c.balanceSheet.kas),
          makeRow('Persediaan Komponen', (c) => c.balanceSheet.persediaanTotal),
          makeRow('Persediaan Dalam Perjalanan', (c) => c.balanceSheet.persediaanDalamPerjalanan),
          makeRow('Persediaan PC Bekas', (c) => c.balanceSheet.persediaanPcBekas),
          makeRow('Peralatan Bengkel', (c) => c.balanceSheet.peralatan),
          makeRow('TOTAL ASET', (c) => c.balanceSheet.totalAset),
          makeRow('Modal Awal / Disetor', (c) => c.balanceSheet.modalAwal),
          makeRow('Laba Ditahan Tahun Lalu', (c) => c.balanceSheet.labaDitahanTahunLalu),
          makeRow('Laba Tahun Berjalan', (c) => c.balanceSheet.labaTahunBerjalan),
          makeRow('TOTAL MODAL & EKUITAS', (c) => c.balanceSheet.totalModal),
        ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [30, 41, 59] },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index > 0) {
        data.cell.styles.halign = 'right';
      }
      const label = String((data.row.raw as unknown[])?.[0] ?? '');
      if (bsHighlight.has(label)) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [224, 242, 254];
      }
    },
  });

  addPageFooters(doc, shopName, lang);
  return doc;
}

export function buildFinancialRatiosPdfDoc(params: {
  shopName: string;
  startDate: string;
  endDate: string;
  ratioReport: FinancialRatiosAnalysis;
  lang?: AppLanguage;
}): jsPDF {
  const { shopName, startDate, endDate, ratioReport, lang = 'id' } = params;
  const en = lang === 'en';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const localizedReport = localizeFinancialRatiosAnalysis(ratioReport, lang);

  const firstInsight = localizedReport.summaryInsights[0] || '';
  const overallLabel = getOverallHealthLabel(localizedReport.overallStatus, lang).toUpperCase();
  const cursorY = drawDocumentHeader(doc, {
    shopName,
    title: en
      ? 'Financial Health & Operational Ratio Analysis'
      : 'Analisis Rasio Kesehatan Keuangan Bengkel',
    subtitle: en
      ? `Analysis Period: ${startDate} to ${endDate}${firstInsight ? ` | ${firstInsight}` : ''}`
      : `Periode Analisis: ${startDate} s/d ${endDate}${firstInsight ? ` | ${firstInsight}` : ''}`,
    badge: en
      ? `${overallLabel} (${localizedReport.healthyCount} HEALTHY)`
      : `${overallLabel} (${localizedReport.healthyCount} SEHAT)`,
  });

  autoTable(doc, {
    startY: cursorY,
    head: [
      en
        ? ['Financial Ratio', 'Category', 'Value', 'Status', 'Benchmark', 'Analysis']
        : ['Rasio Keuangan', 'Kategori', 'Nilai', 'Status', 'Standar Acuan', 'Analisis'],
    ],
    body: localizedReport.ratios.map((r) => [
      asciiSafe(r.name),
      asciiSafe(getRatioCategoryLabel(r.category, lang).toUpperCase()),
      asciiSafe(r.formattedValue),
      asciiSafe(r.statusLabel),
      asciiSafe(r.benchmarkText),
      asciiSafe(r.insight),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [2, 132, 199], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    columnStyles: {
      2: { halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 62 },
    },
  });

  addPageFooters(doc, shopName, lang);
  return doc;
}
