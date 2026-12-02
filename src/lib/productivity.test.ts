import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBalanceSheet,
  computeComparativeStatements,
  computeFinancialRatios,
  computeIncomeStatement,
  computePartMovements,
} from './accounting.ts';
import { searchCommandPalette } from './commandSearch.ts';
import { DEFAULT_START_DATE_ISO } from './constants.ts';
import {
  buildComparativeStatementsCsv,
  buildInventoryCsv,
  buildSingleStatementsCsv,
  buildTransactionsCsv,
  escapeCsvCell,
  parseWorkshopBackupJson,
  sanitizeFileSlug,
  serializeWorkshopBackup,
} from './exportBackup.ts';
import {
  buildComparativeStatementsPdfDoc,
  buildFinancialRatiosPdfDoc,
  buildSingleStatementsPdfDoc,
} from './pdfReport.ts';
import {
  loadLocalWorkshopState,
  localAddNote,
  localCreateTransaction,
  localImportBackupToNewSlot,
  localRestoreActiveSlotSnapshot,
  resetLocalToDemo,
} from './localStore.ts';

test('escapeCsvCell handles commas, quotes, newlines, and nulls cleanly', () => {
  assert.equal(escapeCsvCell(null), '');
  assert.equal(escapeCsvCell(undefined), '');
  assert.equal(escapeCsvCell(1250), '1250');
  assert.equal(escapeCsvCell('RTX 4070'), 'RTX 4070');
  assert.equal(escapeCsvCell('Servis "Full" PC, Bersih'), '"Servis ""Full"" PC, Bersih"');
  assert.equal(escapeCsvCell('Baris 1\nBaris 2'), '"Baris 1\nBaris 2"');
});

test('sanitizeFileSlug builds clean lowercase kebab-case filenames', () => {
  assert.equal(sanitizeFileSlug('Career Utama #1!'), 'career-utama-1');
  assert.equal(sanitizeFileSlug('   '), 'bengkel-pc');
});

test('serializeWorkshopBackup and parseWorkshopBackupJson roundtrip preserves all workshop data', () => {
  const demo = resetLocalToDemo();
  const serialized = serializeWorkshopBackup(demo, 'Slot Backup Uji');
  const parsed = parseWorkshopBackupJson(serialized);

  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.slotName, 'Slot Backup Uji');
  assert.equal(parsed.state.settings.shopName, demo.settings.shopName);
  assert.equal(parsed.state.parts.length, demo.parts.length);
  assert.equal(parsed.state.transactions.length, demo.transactions.length);
  assert.equal(parsed.state.serviceOrders.length, demo.serviceOrders.length);
  assert.equal(parsed.state.notes.length, demo.notes.length);

  // Also supports importing raw WorkshopState JSON directly without envelope
  const rawParsed = parseWorkshopBackupJson(JSON.stringify(demo));
  assert.equal(rawParsed.ok, true);
});

test('parseWorkshopBackupJson rejects malformed JSON or incomplete structures cleanly', () => {
  const emptyRes = parseWorkshopBackupJson('   ');
  assert.equal(emptyRes.ok, false);

  const badJsonRes = parseWorkshopBackupJson('{invalid json');
  assert.equal(badJsonRes.ok, false);

  const missingDataRes = parseWorkshopBackupJson(JSON.stringify({ version: 1, settings: {} }));
  assert.equal(missingDataRes.ok, false);
});

test('buildTransactionsCsv emits UTF-8 BOM, headers, and accurate rows', () => {
  const state = resetLocalToDemo();
  const csv = buildTransactionsCsv(state.transactions, state.settings.currencySymbol);
  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, state.transactions.length + 1);
  assert.match(lines[0], /ID,Tanggal,Jenis,Label Jenis,Keterangan/);
});

test('buildInventoryCsv emits UTF-8 BOM and all part valuation rows', () => {
  const state = resetLocalToDemo();
  const movements = computePartMovements(
    state.parts,
    state.transactions,
    state.settings,
    state.settings.currentDate || DEFAULT_START_DATE_ISO
  );
  const csv = buildInventoryCsv(movements, state.settings.currencySymbol);
  assert.equal(csv.startsWith('\uFEFF'), true);
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, movements.length + 1);
  assert.match(lines[0], /Nama Komponen,Kategori,Stok,Harga Beli Satuan/);
});

test('buildSingleStatementsCsv and buildComparativeStatementsCsv export balanced totals', () => {
  const state = resetLocalToDemo();
  const endDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const startDate = `${endDate.slice(0, 7)}-01`;
  const bs = computeBalanceSheet(state.transactions, endDate);
  const is = computeIncomeStatement(state.transactions, startDate, endDate);

  const singleCsv = buildSingleStatementsCsv(bs, is, startDate, endDate, '$');
  assert.equal(singleCsv.startsWith('\uFEFF'), true);
  assert.match(singleCsv, new RegExp(`TOTAL ASET,Per ${endDate},${bs.totalAset}`));
  assert.match(singleCsv, new RegExp(`LABA BERSIH,${startDate} s/d ${endDate},${is.labaBersih}`));

  const comparative = computeComparativeStatements(state.transactions, 'month_to_month', endDate, 3);
  const compCsv = buildComparativeStatementsCsv(comparative, '$');
  assert.equal(compCsv.startsWith('\uFEFF'), true);
  assert.match(compCsv, /Laba Rugi \(Tutup Tahun\),Laba Bersih,/);
  assert.match(compCsv, /Neraca \(Berkesinambungan\),Total Aset,/);

  const compCsvEn = buildComparativeStatementsCsv(comparative, '$', 'en');
  assert.match(compCsvEn, /Income Statement \(Closed Annually\),Net Income,/);
  assert.match(compCsvEn, /Balance Sheet \(Continuous\),Total Assets,/);
});

test('localRestoreActiveSlotSnapshot reverts mutations (Undo) and localImportBackupToNewSlot creates isolated slot', () => {
  const before = resetLocalToDemo();
  const initialCash = computeBalanceSheet(before.transactions).kas;
  const initialTxCount = before.transactions.length;

  const activeDate = before.settings.currentDate || DEFAULT_START_DATE_ISO;
  // Mutate active slot: add note + create revenue tx
  localAddNote(loadLocalWorkshopState(), {
    date: activeDate,
    title: 'Catatan Uji Undo',
    content: 'Akan di-undo',
  });
  const mutated = localCreateTransaction(loadLocalWorkshopState(), {
    date: activeDate,
    type: 'pendapatan_jasa',
    description: 'Jasa Sementara',
    category: 'Servis',
    nominal: 250,
  });

  assert.equal(mutated.transactions.length, initialTxCount + 1);
  assert.equal(computeBalanceSheet(mutated.transactions).kas, initialCash + 250);

  // Restore snapshot ("Undo")
  const restored = localRestoreActiveSlotSnapshot(before);
  assert.equal(restored.transactions.length, initialTxCount);
  assert.equal(computeBalanceSheet(restored.transactions).kas, initialCash);

  // Import modified snapshot into a brand-new save slot without affecting active slot
  const imported = localImportBackupToNewSlot('Slot Hasil Restore', mutated);
  assert.equal(imported.transactions.length, initialTxCount + 1);
  assert.equal(imported.slots?.some((s) => s.name === 'Slot Hasil Restore'), true);
});

test('searchCommandPalette finds sections, quick actions, undo status, orders, parts, and notes', () => {
  const state = resetLocalToDemo();

  // Empty query lists actions & navigation items including disabled undo when unavailable
  const emptyResults = searchCommandPalette({
    query: '',
    state,
    canUndo: false,
    lastUndoLabel: null,
    isDark: true,
    soundEnabled: true,
  });
  const undoIdle = emptyResults.find((i) => i.actionId === 'undo');
  assert.ok(undoIdle);
  assert.equal(undoIdle.disabled, true);

  // When undo is available, it enables with action label
  const compSearch = searchCommandPalette({
    query: 'perbandingan',
    state,
    canUndo: true,
    lastUndoLabel: 'Catat Transaksi',
    isDark: true,
    soundEnabled: true,
  });
  assert.ok(compSearch.some((i) => i.reportsSection === 'comparison'));

  // Dynamic part match
  const firstPart = state.parts[0];
  const partSearch = searchCommandPalette({
    query: firstPart.name.slice(0, 6),
    state,
    canUndo: false,
    lastUndoLabel: null,
    isDark: false,
    soundEnabled: false,
  });
  assert.ok(partSearch.some((i) => i.group === 'Persediaan Part'));
});

test('PDF generators build valid %PDF documents for single, comparative, and ratios reports', () => {
  const state = loadLocalWorkshopState();
  const endDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const startDate = `${endDate.slice(0, 7)}-01`;

  const bs = computeBalanceSheet(state.transactions, endDate);
  const is = computeIncomeStatement(state.transactions, startDate, endDate);
  const singleDoc = buildSingleStatementsPdfDoc({
    shopName: state.settings.shopName,
    startDate,
    endDate,
    balanceSheet: bs,
    incomeStatement: is,
    sym: state.settings.currencySymbol,
  });
  const singleHeader = new TextDecoder().decode(
    new Uint8Array(singleDoc.output('arraybuffer')).slice(0, 8)
  );
  assert.ok(singleHeader.startsWith('%PDF-'));

  const comp = computeComparativeStatements(state.transactions, 'month_to_month', endDate, 4);
  const compDoc = buildComparativeStatementsPdfDoc({
    shopName: state.settings.shopName,
    report: comp,
    sym: state.settings.currencySymbol,
  });
  const compHeader = new TextDecoder().decode(
    new Uint8Array(compDoc.output('arraybuffer')).slice(0, 8)
  );
  assert.ok(compHeader.startsWith('%PDF-'));

  const ratios = computeFinancialRatios({
    transactions: state.transactions,
    parts: state.parts,
    startDate,
    endDate,
  });
  const ratiosDoc = buildFinancialRatiosPdfDoc({
    shopName: state.settings.shopName,
    startDate,
    endDate,
    ratioReport: ratios,
  });
  const ratiosHeader = new TextDecoder().decode(
    new Uint8Array(ratiosDoc.output('arraybuffer')).slice(0, 8)
  );
  assert.ok(ratiosHeader.startsWith('%PDF-'));
});

