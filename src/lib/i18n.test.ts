import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCurrencyLocalized,
  formatDateLocalized,
  formatNumberLocalized,
  getBackgroundPresetLocalized,
  getComparisonGranularityLabel,
  getNavTabLabel,
  getOverallHealthLabel,
  getRatioCategoryLabel,
  getSidebarItemLabel,
  getTransactionTypeMetaLocalized,
  isValidLanguage,
  localizeComparativePeriodColumn,
  localizeFinancialRatiosAnalysis,
  localizeMovementRecommendation,
  localizeOrderDeadlineLabel,
  localizeRevenueProfitabilityRow,
  tx,
} from './i18n.ts';
import { WORKSPACE_BACKGROUND_PRESETS } from './backgroundPresets.ts';
import {
  buildComparativePeriods,
  computeFinancialRatios,
  computeMovementPurchaseRecommendation,
  getOrderDeadlineStatus,
  type RevenueProfitabilityRow,
} from './accounting.ts';
import { resetLocalToDemo } from './localStore.ts';

test('isValidLanguage validates supported language codes strictly', () => {
  assert.equal(isValidLanguage('id'), true);
  assert.equal(isValidLanguage('en'), true);
  assert.equal(isValidLanguage('fr'), false);
  assert.equal(isValidLanguage(''), false);
  assert.equal(isValidLanguage(null), false);
  assert.equal(isValidLanguage(undefined), false);
});

test('tx returns language-appropriate string', () => {
  assert.equal(tx('id', 'Laporan Keuangan', 'Financial Statements'), 'Laporan Keuangan');
  assert.equal(tx('en', 'Laporan Keuangan', 'Financial Statements'), 'Financial Statements');
});

test('formatDateLocalized formats dates in formal Indonesian and English', () => {
  assert.equal(formatDateLocalized('2025-05-12', 'id'), '12 Mei 2025');
  assert.equal(formatDateLocalized('2025-05-12', 'en'), 'May 12, 2025');
  assert.equal(formatDateLocalized('2025-05-12', 'id', true), 'Sen, 12 Mei 2025');
  assert.equal(formatDateLocalized('2025-05-12', 'en', true), 'Mon, May 12, 2025');
});

test('formatNumberLocalized and formatCurrencyLocalized apply locale separators', () => {
  assert.equal(formatNumberLocalized(12500, 'id'), '12.500');
  assert.equal(formatNumberLocalized(12500, 'en'), '12,500');
  assert.equal(formatCurrencyLocalized(1500, '$', 'id'), '$1.500');
  assert.equal(formatCurrencyLocalized(1500, '$', 'en'), '$1,500');
  assert.equal(formatCurrencyLocalized(-250, '$', 'en'), '-$250');
});

test('navigation and transaction metadata localize cleanly', () => {
  assert.equal(getNavTabLabel('orders', 'id'), 'Pesanan Pelanggan');
  assert.equal(getNavTabLabel('orders', 'en'), 'Client Orders');
  assert.equal(getSidebarItemLabel('kebutuhan', 'id'), 'Kebutuhan Komponen');
  assert.equal(getSidebarItemLabel('kebutuhan', 'en'), 'Component Needs');

  const idMeta = getTransactionTypeMetaLocalized('penjualan_rakitan', 'id');
  const enMeta = getTransactionTypeMetaLocalized('penjualan_rakitan', 'en');
  assert.equal(idMeta.label, 'Penjualan Komputer Rakitan');
  assert.equal(enMeta.label, 'Custom PC Build Sale');
});

test('comparative granularity, periods, and health labels localize consistently', () => {
  assert.equal(getComparisonGranularityLabel('month_to_month', 'id'), 'Bulanan (Month to Month)');
  assert.equal(getComparisonGranularityLabel('month_to_month', 'en'), 'Month to Month');
  assert.equal(getRatioCategoryLabel('likuiditas', 'en'), 'Liquidity & Assets');
  assert.equal(getOverallHealthLabel('Sehat', 'en'), 'Healthy');

  const dayCols = buildComparativePeriods('day_to_day', '2025-01-15', 3);
  const localizedDay = localizeComparativePeriodColumn(dayCols[1], 'day_to_day', 'en');
  assert.equal(localizedDay.subLabel, '1 day ago');

  const yearCols = buildComparativePeriods('year_to_year', '2025-06-10', 3);
  const localizedClosedYear = localizeComparativePeriodColumn(yearCols[0], 'year_to_year', 'en');
  assert.match(localizedClosedYear.label, /^FY 2023$/);
  assert.equal(localizedClosedYear.subLabel, 'Closed Dec 31');
});

test('localizeFinancialRatiosAnalysis preserves status keys while translating English copy', () => {
  const demoState = resetLocalToDemo();
  const raw = computeFinancialRatios({
    transactions: demoState.transactions,
    parts: demoState.parts,
    startDate: '2022-10-01',
    endDate: '2022-10-11',
  });
  const localized = localizeFinancialRatiosAnalysis(raw, 'en');
  assert.equal(localized.overallStatus, raw.overallStatus);
  assert.equal(localized.ratios.length, raw.ratios.length);
  assert.equal(localized.ratios[0]?.name, 'Gross Profit Margin (GPM)');
  assert.ok(localized.summaryInsights.length >= 1);
  assert.ok(!localized.summaryInsights[0].includes('Semua rasio'));
});

test('localizeOrderDeadlineLabel, profitability rows, and movement recommendations localize cleanly', () => {
  const overdueStatus = getOrderDeadlineStatus('2025-01-01', 'pending', '2025-01-04');
  assert.equal(
    localizeOrderDeadlineLabel(overdueStatus, '2025-01-01', 'en'),
    'Overdue by 3 days (Jan 1, 2025)'
  );

  const row: RevenueProfitabilityRow = {
    key: 'servis',
    label: 'Jasa Servis',
    subtitle: 'Pendapatan jasa servis',
    transactionCount: 2,
    pendapatan: 400,
    hpp: 100,
    labaKotor: 300,
    marginPercent: 75,
  };
  const enRow = localizeRevenueProfitabilityRow(row, 'en');
  assert.equal(enRow.label, 'Client Repair Services');

  const rec = computeMovementPurchaseRecommendation({
    movement: undefined,
    currentStock: 0,
    totalNeededQty: 2,
    remainingToOrder: 2,
    mode: 'needs',
  });
  const enRec = localizeMovementRecommendation(rec, 'en');
  assert.equal(enRec.movementLabel, 'New Part (no history yet)');
  assert.match(enRec.reason, /Matches shortfall of 2 units/);
});

test('getBackgroundPresetLocalized translates all photo and pattern themes in ID and EN', () => {
  for (const preset of WORKSPACE_BACKGROUND_PRESETS) {
    const idLoc = getBackgroundPresetLocalized(preset.id, 'id');
    const enLoc = getBackgroundPresetLocalized(preset.id, 'en');
    assert.ok(idLoc.label.length > 0);
    assert.ok(idLoc.description.length > 0);
    assert.ok(enLoc.label.length > 0);
    assert.ok(enLoc.description.length > 0);
    assert.notEqual(idLoc.label, enLoc.label);
  }
});
