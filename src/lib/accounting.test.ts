import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComparativePeriods,
  buildEquipmentRegister,
  calculateBuildEstimate,
  computeAggregatePartShortfalls,
  computeBalanceSheet,
  computeCartCheckoutSummary,
  computeComparativeStatements,
  computeDailyRecap,
  computeDashboardVisualMetrics,
  computeFinancialRatios,
  computeIncomeStatement,
  computeInventoryTotalsFromParts,
  computeLowStockRestockAlerts,
  computeMovementPurchaseRecommendation,
  computeOrderBudgetStatus,
  computePartMovements,
  computeRevenueProfitability,
  findPartMovement,
  getNeedItemShortfallStatus,
  getOrderDeadlineStatus,
  getOrderWorkReadiness,
  groupNeedsItems,
  normalizePartNeedKey,
  recomputePartStockFromTransactions,
  sortAndFilterNotes,
  sortOrdersByPriority,
  type PartRecord,
  type TransactionRecord,
} from './accounting.ts';
import {
  getSoundVolume,
  isSoundEnabled,
  playSound,
  setSoundEnabled,
  setSoundVolume,
} from './soundEffects.ts';
import {
  filterAndSortPartOptions,
  findPartByName,
  findSimilarParts,
  hasExactPartNameMatch,
} from './partSearch.ts';
import { buildChartSeries } from './chartBuilder.ts';
import {
  CUSTOM_CABLE_CATEGORY,
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  SAME_DAY_SHIPPING_FEE,
  STANDARD_PART_CATEGORIES,
  addDaysISO,
  addWorkingDaysISO,
  formatDateID,
  getPartStoreType,
  isWeekendISO,
  nextWorkingDayISO,
} from './constants.ts';
import { classifyBuildBatchKanbanColumn } from './journalAndClients.ts';
import {
  buildCashFlowAndDeliveryProjection,
  buildPartStockLedger,
} from './stockAndForecast.ts';
import {
  createLocalSaveSlot,
  deleteLocalSaveSlot,
  localAddNeedsItem,
  localAddNote,
  localAddServiceCategory,
  localAddServiceTaskPreset,
  localAddToCart,
  localAdvanceDay,
  localCancelPendingDelivery,
  localCheckoutCart,
  localClearCart,
  localCompleteServiceOrder,
  localCreateServiceOrder,
  localCreateTransaction,
  localDeleteNeedsItem,
  localDeleteNote,
  localDeleteServiceCategory,
  localDeleteServiceTaskPreset,
  localDeleteTransaction,
  localDuplicateBuildBatch,
  localFulfillNeedsItem,
  localInstantiateRecipe,
  localListBuildOnShop,
  localRemoveCartItem,
  localSellShopListing,
  localUpdateCartItem,
  localUpdateNeedsItemMeta,
  localUpdateNote,
  localUpdateServiceOrder,
  localUpdateSettings,
  localUpdateUsedPc,
  localUpsertPart,
  renameLocalSaveSlot,
  resetLocalToFresh,
  switchLocalSaveSlot,
} from './localStore.ts';
import {
  createDemoWorkshopState,
  type NeedsItemRecord,
  type ServiceOrderRecord,
} from './seedData.ts';

test('20 inventory categories are defined cleanly', () => {
  assert.equal(PART_CATEGORIES.length, 20);
  assert.ok(PART_CATEGORIES.includes('CPU'));
  assert.ok(PART_CATEGORIES.includes('Watercooled GPU'));
});

test('Demo seed state is 100% balanced between Neraca and Master Part Inventory', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const bs = computeBalanceSheet(demo.transactions);
  assert.equal(bs.isBalanced, true, 'Neraca Total Aset must equal Total Modal');
  assert.equal(bs.totalAset, bs.totalModal);

  const inv = computeInventoryTotalsFromParts(demo.parts);
  assert.equal(
    bs.persediaanTotal,
    inv.totalValue,
    'Neraca Persediaan must exactly equal Master Part total inventory value'
  );

  // Verify every single part's stock matches transaction history
  for (const part of demo.parts) {
    const derived = recomputePartStockFromTransactions(part.id, part.name, demo.transactions);
    assert.equal(part.stock, derived, `Stock mismatch on ${part.name}`);
  }
});

test('Penjualan Komputer Rakitan langsung menambah Kas dan Pendapatan Dagang (strict cash basis)', () => {
  const base: TransactionRecord[] = [
    {
      id: 1,
      date: '2026-11-01',
      type: 'modal_awal',
      description: 'Modal',
      category: 'Modal',
      nominal: 5000,
      isPaid: true,
    },
    {
      id: 2,
      date: '2026-11-05',
      type: 'penjualan_rakitan',
      description: 'PC Build A',
      category: 'Komputer Rakitan',
      nominal: 2000,
      isPaid: true,
      paidDate: '2026-11-05',
    },
  ];

  // Sebelum tanggal penjualan (2026-11-04): Kas = 5000
  const bsBefore = computeBalanceSheet(base, '2026-11-04');
  assert.equal(bsBefore.kas, 5000);
  assert.equal(bsBefore.isBalanced, true);

  // Saat penjualan tunai (2026-11-05): Kas = 7000, Laba Tahun Berjalan = 2000
  const bsAfter = computeBalanceSheet(base, '2026-11-05');
  assert.equal(bsAfter.kas, 7000);
  assert.equal(bsAfter.labaTahunBerjalan, 2000);
  assert.equal(bsAfter.isBalanced, true);
});

test('Master price revaluation keeps Neraca balanced via Selisih Persediaan', () => {
  // Start with 2 units @ 100 = 200. Then buy 1 unit @ 150 -> revalue 2 existing units by +50 each = +100.
  const txs: TransactionRecord[] = [
    {
      id: 1,
      date: '2026-11-01',
      type: 'modal_awal',
      description: 'Modal',
      category: 'Modal',
      nominal: 1000,
      isPaid: true,
    },
    {
      id: 2,
      date: '2026-11-02',
      type: 'pembelian_part',
      description: 'Beli RAM 2x @ 100',
      category: 'RAM',
      nominal: 200,
      partId: 1,
      partName: 'RAM 16GB',
      partCategory: 'RAM',
      qty: 2,
      unitPrice: 100,
      isPaid: true,
    },
    {
      id: 3,
      date: '2026-11-03',
      type: 'pembelian_part',
      description: 'Beli RAM 1x @ 150',
      category: 'RAM',
      nominal: 150,
      partId: 1,
      partName: 'RAM 16GB',
      partCategory: 'RAM',
      qty: 1,
      unitPrice: 150,
      isPaid: true,
    },
    {
      id: 4,
      date: '2026-11-03',
      type: 'koreksi_harga',
      description: 'Revaluasi stok RAM 16GB (100 -> 150)',
      category: 'RAM',
      nominal: 100,
      partId: 1,
      partName: 'RAM 16GB',
      partCategory: 'RAM',
      qty: 2,
      unitPrice: 50,
      isPaid: true,
    },
  ];

  const bs = computeBalanceSheet(txs);
  const is = computeIncomeStatement(txs);
  assert.equal(bs.kas, 650); // 1000 - 200 - 150
  assert.equal(bs.persediaanTotal, 450); // 3 * 150
  assert.equal(is.selisihPersediaan, -100); // gain of 100 reduces expense
  assert.equal(is.labaBersih, 100);
  assert.equal(bs.totalAset, 1100);
  assert.equal(bs.totalModal, 1100);
  assert.equal(bs.isBalanced, true);
});

test('Independent movement classifies Fast, Medium, Slow Moving with 1-day burst guard, idle decay, and rolling window', () => {
  const parts: PartRecord[] = [
    { id: 1, name: 'Frequent SSD', category: 'SSD', buyPrice: 80, stock: 5 },
    { id: 2, name: 'Medium RAM', category: 'RAM', buyPrice: 50, stock: 4 },
    { id: 3, name: 'Bulk Rare GPU', category: 'GPU', buyPrice: 500, stock: 2 },
    { id: 4, name: 'Dormant Cooler', category: 'CPU Cooling', buyPrice: 40, stock: 3 },
  ];
  const txs: TransactionRecord[] = [
    // Part 1 (Frequent SSD): 5 separate outgoing transactions across 5 dates within last 10 days (8 units total)
    {
      id: 1,
      date: '2026-11-09',
      type: 'pemakaian_part',
      description: 'Servis A',
      category: 'SSD',
      nominal: 80,
      partId: 1,
      partName: 'Frequent SSD',
      partCategory: 'SSD',
      qty: 1,
      unitPrice: 80,
      isPaid: true,
    },
    {
      id: 2,
      date: '2026-11-11',
      type: 'penjualan_part',
      description: 'Jual B',
      category: 'SSD',
      nominal: 200,
      partId: 1,
      partName: 'Frequent SSD',
      partCategory: 'SSD',
      qty: 2,
      unitPrice: 80,
      isPaid: true,
    },
    {
      id: 3,
      date: '2026-11-13',
      type: 'pemakaian_part',
      description: 'Servis C',
      category: 'SSD',
      nominal: 160,
      partId: 1,
      partName: 'Frequent SSD',
      partCategory: 'SSD',
      qty: 2,
      unitPrice: 80,
      isPaid: true,
    },
    {
      id: 4,
      date: '2026-11-16',
      type: 'pemakaian_part',
      description: 'Rakit D',
      category: 'SSD',
      nominal: 80,
      partId: 1,
      partName: 'Frequent SSD',
      partCategory: 'SSD',
      qty: 1,
      unitPrice: 80,
      isPaid: true,
    },
    {
      id: 40,
      date: '2026-11-17',
      type: 'pemakaian_part',
      description: 'Rakit E',
      category: 'SSD',
      nominal: 160,
      partId: 1,
      partName: 'Frequent SSD',
      partCategory: 'SSD',
      qty: 2,
      unitPrice: 80,
      isPaid: true,
    },
    // Part 2 (Medium RAM): 2 outgoing transactions across 2 distinct dates within 14d
    {
      id: 5,
      date: '2026-11-10',
      type: 'pemakaian_part',
      description: 'Use RAM 1',
      category: 'RAM',
      nominal: 50,
      partId: 2,
      partName: 'Medium RAM',
      partCategory: 'RAM',
      qty: 1,
      unitPrice: 50,
      isPaid: true,
    },
    {
      id: 6,
      date: '2026-11-15',
      type: 'penjualan_part',
      description: 'Sell RAM 2',
      category: 'RAM',
      nominal: 70,
      partId: 2,
      partName: 'Medium RAM',
      partCategory: 'RAM',
      qty: 1,
      unitPrice: 50,
      isPaid: true,
    },
    // Part 3 (Bulk Rare GPU): 10 units burst on ONE single day -> MUST NOT become Fast Moving!
    {
      id: 7,
      date: '2026-11-16',
      type: 'penjualan_part',
      description: 'Bulk GPU order',
      category: 'GPU',
      nominal: 6000,
      partId: 3,
      partName: 'Bulk Rare GPU',
      partCategory: 'GPU',
      qty: 10,
      unitPrice: 500,
      isPaid: true,
    },
    // Part 4 (Dormant Cooler): old tx on 2026-09-01 (outside 30d window) -> excluded from active velocity
    {
      id: 8,
      date: '2026-09-01',
      type: 'pemakaian_part',
      description: 'Old Cooler 1',
      category: 'CPU Cooling',
      nominal: 40,
      partId: 4,
      partName: 'Dormant Cooler',
      partCategory: 'CPU Cooling',
      qty: 6,
      unitPrice: 40,
      isPaid: true,
    },
    // Future tx after referenceDate must be ignored
    {
      id: 9,
      date: '2026-12-01',
      type: 'pemakaian_part',
      description: 'Future GPU',
      category: 'GPU',
      nominal: 500,
      partId: 3,
      partName: 'Bulk Rare GPU',
      partCategory: 'GPU',
      qty: 1,
      unitPrice: 500,
      isPaid: true,
    },
  ];

  const mv = computePartMovements(
    parts,
    txs,
    { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    '2026-11-18'
  );

  // Frequent SSD: sustained multi-day usage -> Fast Moving
  assert.equal(mv[0].status, 'Fast Moving');
  assert.equal(mv[0].outCount, 5);
  assert.equal(mv[0].activeDays, 5);
  assert.equal(mv[0].outQty30d, 8);
  assert.equal(mv[0].isNewObservation, false);
  assert.ok(mv[0].relativeScore >= 75);
  assert.equal(mv[0].lastUsedDate, '2026-11-17');

  // Medium RAM: repeated on 2 days -> Medium Moving
  assert.equal(mv[1].status, 'Medium Moving');
  assert.equal(mv[1].activeDays, 2);
  assert.equal(mv[1].isNewObservation, false);

  // Bulk Rare GPU: 10 units on 1 single date -> flagged New Observation & capped at Slow Moving!
  assert.equal(mv[2].status, 'Slow Moving');
  assert.equal(mv[2].isNewObservation, true);
  assert.equal(mv[2].activeDays, 1);
  assert.equal(mv[2].outQty30d, 10);
  assert.ok(mv[2].relativeScore <= 28);

  // Dormant Cooler: outside 30-day rolling window -> Slow Moving with 0 in-window outCount, retains lastUsedDate
  assert.equal(mv[3].status, 'Slow Moving');
  assert.equal(mv[3].outCount, 0);
  assert.equal(mv[3].lastUsedDate, '2026-09-01');

  // Lookup helper matches case-insensitively and returns undefined for brand new parts
  assert.equal(findPartMovement('frequent ssd', mv)?.status, 'Fast Moving');
  assert.equal(findPartMovement('Unknown Brand New Part', mv), undefined);

  // Idle decay test: if Frequent SSD stops moving for 10 days (ref 2026-11-27), it steps down from Fast -> Medium!
  const mvAfter10IdleDays = computePartMovements(
    parts,
    txs,
    { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    '2026-11-27'
  );
  assert.equal(mvAfter10IdleDays[0].status, 'Medium Moving', 'Idle >7 days decays Fast Moving down to Medium');

  // After >14 idle days (ref 2026-12-03), it decays down to Slow Moving
  const mvAfter16IdleDays = computePartMovements(
    parts,
    txs,
    { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    '2026-12-03'
  );
  assert.equal(mvAfter16IdleDays[0].status, 'Slow Moving', 'Idle >14 days decays Medium Moving down to Slow');

  // Independence check: two equally active 1-day parts stay Slow Moving (isNewObservation), NOT Medium/Fast!
  const singleDaySolo = computePartMovements(
    [{ id: 99, name: 'Solo Brand New Part', category: 'RAM', buyPrice: 50, stock: 5 }],
    [
      {
        id: 901,
        date: '2026-11-18',
        type: 'pemakaian_part',
        description: 'Burst 5x day 1',
        category: 'RAM',
        nominal: 250,
        partId: 99,
        qty: 5,
        isPaid: true,
      },
      {
        id: 902,
        date: '2026-11-18',
        type: 'pemakaian_part',
        description: 'Another burst 4x same day 1',
        category: 'RAM',
        nominal: 200,
        partId: 99,
        qty: 4,
        isPaid: true,
      },
    ],
    { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    '2026-11-18'
  );
  assert.equal(singleDaySolo[0].status, 'Slow Moving', 'Only 1 active day must never become Fast Moving even as sole part');
  assert.equal(singleDaySolo[0].isNewObservation, true);

  // Two equally Fast Moving parts BOTH get Fast Moving independently (no forced loser!)
  const twinFastParts: PartRecord[] = [
    { id: 10, name: 'Fast Part A', category: 'RAM', buyPrice: 50, stock: 5 },
    { id: 11, name: 'Fast Part B', category: 'RAM', buyPrice: 50, stock: 5 },
  ];
  const twinTxs: TransactionRecord[] = [
    ...['2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18'].flatMap((dt, idx) => [
      { id: 100 + idx, date: dt, type: 'pemakaian_part' as const, description: 'a', category: 'RAM', nominal: 50, partId: 10, qty: 2, isPaid: true },
      { id: 200 + idx, date: dt, type: 'pemakaian_part' as const, description: 'b', category: 'RAM', nominal: 50, partId: 11, qty: 2, isPaid: true },
    ]),
  ];
  const twinMv = computePartMovements(
    twinFastParts,
    twinTxs,
    { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    '2026-11-18'
  );
  assert.equal(twinMv[0].status, 'Fast Moving');
  assert.equal(twinMv[1].status, 'Fast Moving');

  // Demo seed state check: all d(0) transactions are on 1 date -> tagged Baru Aktif (isNewObservation), zero inflated Fast Moving
  const demo = createDemoWorkshopState();
  const demoMv = computePartMovements(
    demo.parts,
    demo.transactions,
    demo.settings,
    demo.settings.currentDate!
  );
  assert.equal(demoMv.filter((m) => m.status === 'Fast Moving').length, 0);
  assert.ok(demoMv.some((m) => m.isNewObservation === true));
});

test('Needs list purchase supports both needed quantity and manual quantity while keeping Neraca balanced', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const initialBs = computeBalanceSheet(demo.transactions);

  // Add a needs item for 2 units of an existing part
  const targetPart = demo.parts[0];
  const prevStock = targetPart.stock;
  const withNeed = localAddNeedsItem(demo, {
    category: targetPart.category,
    partName: targetPart.name,
    qty: 2,
    buyPrice: targetPart.buyPrice,
  });
  const addedNeed = withNeed.needsItems[0];

  // 1) Buy exact needed qty (buyQty omitted -> defaults to item.qty = 2)
  const afterNeededBuy = localFulfillNeedsItem(
    withNeed,
    addedNeed.id,
    'buy',
    targetPart.buyPrice,
    '2026-11-18',
    'servis'
  );
  const partAfterNeeded = afterNeededBuy.parts.find((p) => p.id === targetPart.id)!;
  assert.equal(partAfterNeeded.stock, prevStock + 2);
  const bsAfterNeeded = computeBalanceSheet(afterNeededBuy.transactions);
  assert.equal(bsAfterNeeded.kas, initialBs.kas - 2 * targetPart.buyPrice);
  assert.equal(bsAfterNeeded.persediaanTotal, initialBs.persediaanTotal + 2 * targetPart.buyPrice);
  assert.equal(bsAfterNeeded.isBalanced, true);

  // 2) Buy manual custom qty (5 units even though need item.qty is 2)
  const afterManualBuy = localFulfillNeedsItem(
    afterNeededBuy,
    addedNeed.id,
    'buy',
    targetPart.buyPrice,
    '2026-11-18',
    'servis',
    5
  );
  const partAfterManual = afterManualBuy.parts.find((p) => p.id === targetPart.id)!;
  assert.equal(partAfterManual.stock, prevStock + 2 + 5);
  const bsAfterManual = computeBalanceSheet(afterManualBuy.transactions);
  const invAfterManual = computeInventoryTotalsFromParts(afterManualBuy.parts);
  assert.equal(bsAfterManual.kas, initialBs.kas - 7 * targetPart.buyPrice);
  assert.equal(bsAfterManual.persediaanTotal, invAfterManual.totalValue);
  assert.equal(bsAfterManual.isBalanced, true);
});

test('Pendapatan Jasa with usedParts deducts stock, records HPP, removes linked needs, and keeps Neraca balanced', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const partInStock = demo.parts.find((p) => p.stock >= 2)!;
  const prevStock = partInStock.stock;

  const withNeed = localAddNeedsItem(demo, {
    category: partInStock.category,
    partName: partInStock.name,
    qty: 1,
    buyPrice: partInStock.buyPrice,
    jobType: 'servis',
    customerLabel: 'Email #999 - Andi',
  });
  const linkedNeedId = withNeed.needsItems[0].id;

  // Trying to use more stock than available must throw without mutating state
  assert.throws(() =>
    localCreateTransaction(withNeed, {
      date: '2026-11-18',
      type: 'pendapatan_jasa',
      description: 'Servis Gagal',
      category: 'Jasa Servis',
      nominal: 300,
      usedParts: [{ partId: partInStock.id, qty: prevStock + 10, usageContext: 'servis' }],
      removeNeedsIds: [linkedNeedId],
    })
  );

  // Valid service transaction with part usage + needs removal
  const afterService = localCreateTransaction(withNeed, {
    date: '2026-11-18',
    type: 'pendapatan_jasa',
    description: 'Servis Lengkap Andi',
    category: 'Jasa Servis',
    nominal: 450,
    usedParts: [{ partId: partInStock.id, qty: 1, usageContext: 'servis' }],
    removeNeedsIds: [linkedNeedId],
  });

  const updatedPart = afterService.parts.find((p) => p.id === partInStock.id)!;
  assert.equal(updatedPart.stock, prevStock - 1);
  assert.equal(
    afterService.needsItems.some((n) => n.id === linkedNeedId),
    false,
    'Linked service needs item should be deleted after service transaction'
  );

  const serviceTx = afterService.transactions.find(
    (t) => t.type === 'pendapatan_jasa' && t.description === 'Servis Lengkap Andi'
  );
  const usageTx = afterService.transactions.find(
    (t) => t.type === 'pemakaian_part' && t.description.includes('Servis Lengkap Andi')
  );
  assert.ok(serviceTx);
  assert.ok(usageTx);
  assert.equal(usageTx.nominal, partInStock.buyPrice);

  const bs = computeBalanceSheet(afterService.transactions);
  const inv = computeInventoryTotalsFromParts(afterService.parts);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.persediaanTotal, inv.totalValue);
});

test('Build recipe instantiation sets customerLabel and Penjualan Rakitan auto-deletes build needs', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const recipe = demo.recipes[0];
  const afterInst = localInstantiateRecipe(demo, recipe.id, 'Order Gaming Andi');
  const buildItems = afterInst.needsItems.filter((n) => n.customerLabel === 'Order Gaming Andi');
  assert.equal(buildItems.length, recipe.items.length);
  assert.ok(buildItems.every((n) => n.jobType === 'rakit'));
  const batchId = buildItems[0].batchId!;
  assert.ok(batchId);

  // Update metadata on one item
  const afterMeta = localUpdateNeedsItemMeta(afterInst, buildItems[0].id, {
    jobType: 'rakit',
    customerLabel: 'Order Gaming Andi',
  });
  assert.equal(
    afterMeta.needsItems.find((n) => n.id === buildItems[0].id)?.customerLabel,
    'Order Gaming Andi'
  );

  // Record manual build sale and auto-delete batch needs
  const afterSale = localCreateTransaction(afterMeta, {
    date: '2026-11-18',
    type: 'penjualan_rakitan',
    description: 'Penjualan Rakitan: Order Gaming Andi',
    category: 'Komputer Rakitan',
    nominal: 2800,
    isPaid: false,
    removeNeedsBatchId: batchId,
  });

  assert.equal(
    afterSale.needsItems.some((n) => n.batchId === batchId),
    false,
    'All build needs items in batch should be deleted automatically on build sale'
  );
  const saleTx = afterSale.transactions.find(
    (t) => t.type === 'penjualan_rakitan' && t.description === 'Penjualan Rakitan: Order Gaming Andi'
  );
  assert.ok(saleTx);
  assert.equal(saleTx.nominal, 2800);
  assert.equal(computeBalanceSheet(afterSale.transactions).isBalanced, true);
});

test('Build recipe estimate & chart builder return accurate values', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const est = calculateBuildEstimate(demo.recipes[0].items, demo.parts, 20);
  assert.ok(est.totalHpp > 0);
  assert.equal(est.suggestedPrice, Math.round(est.totalHpp * 1.2));

  const chart = buildChartSeries(
    demo.savedCharts[0].config,
    demo.transactions,
    demo.parts,
    demo.settings,
    '2026-11-18'
  );
  assert.equal(chart.isEmpty, false);
  assert.equal(chart.datasets.length, 3);
});

test('Pembelian PC Bekas Rusak dengan part rusak masuk Kebutuhan Part, Pasang Part melengkapi kebutuhan, dan Terjual Tunai mencatat Kas + HPP + hapus Kebutuhan Part', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const startBs = computeBalanceSheet(demo.transactions);
  const startIs = computeIncomeStatement(demo.transactions);
  const sparePart = demo.parts.find((p) => p.stock >= 1)!;

  // 1. Buy broken used PC for $400 with 1 broken part -> auto-added to needsItems
  const afterBuy = localCreateTransaction(demo, {
    date: '2026-11-18',
    type: 'pembelian_pc_bekas',
    description: 'Beli PC Bekas Rusak: PC Gaming Rusak PSU',
    category: 'PC Bekas',
    nominal: 400,
    usedPcName: 'PC Gaming Rusak PSU',
    brokenParts: [{ category: sparePart.category, partName: sparePart.name, qty: 1 }],
  });
  const newPc = afterBuy.usedPcs.find((u) => u.name === 'PC Gaming Rusak PSU')!;
  assert.ok(newPc);
  assert.equal(newPc.status, 'pending');
  assert.equal(newPc.purchasePrice, 400);

  const linkedNeed = afterBuy.needsItems.find((n) => n.usedPcId === newPc.id)!;
  assert.ok(linkedNeed, 'Broken part must be auto-added to Kebutuhan Part linked to usedPcId');
  assert.equal(linkedNeed.jobType, 'rekondisi');
  assert.equal(linkedNeed.partName, sparePart.name);
  assert.equal(linkedNeed.status, 'pending');

  const bsAfterBuy = computeBalanceSheet(afterBuy.transactions);
  const isAfterBuy = computeIncomeStatement(afterBuy.transactions);
  assert.equal(bsAfterBuy.kas, startBs.kas - 400);
  assert.equal(bsAfterBuy.persediaanPcBekas, startBs.persediaanPcBekas + 400);
  assert.equal(isAfterBuy.hpp, startIs.hpp, 'Buying broken PC must NOT add to HPP yet');
  assert.equal(bsAfterBuy.isBalanced, true);

  // Guard: installing part while pending must be rejected
  assert.throws(
    () =>
      localCreateTransaction(afterBuy, {
        date: '2026-11-18',
        type: 'pemakaian_part',
        description: '',
        category: sparePart.category,
        nominal: sparePart.buyPrice,
        partId: sparePart.id,
        qty: 1,
        usedPcId: newPc.id,
        needsItemId: linkedNeed.id,
      }),
    /Dalam Perbaikan/i
  );

  // Manual status transition: pending -> in_repair -> ready -> pending -> in_repair
  let afterManualStart = localUpdateUsedPc(afterBuy, newPc.id, { status: 'in_repair' });
  assert.equal(afterManualStart.usedPcs.find((u) => u.id === newPc.id)?.status, 'in_repair');
  const afterManualReady = localUpdateUsedPc(afterManualStart, newPc.id, { status: 'ready' });
  assert.equal(afterManualReady.usedPcs.find((u) => u.id === newPc.id)?.status, 'ready');
  assert.throws(
    () =>
      localCreateTransaction(afterManualReady, {
        date: '2026-11-18',
        type: 'pemakaian_part',
        description: '',
        category: sparePart.category,
        nominal: sparePart.buyPrice,
        partId: sparePart.id,
        qty: 1,
        usedPcId: newPc.id,
        needsItemId: linkedNeed.id,
      }),
    /Dalam Perbaikan/i
  );
  afterManualStart = localUpdateUsedPc(afterManualReady, newPc.id, { status: 'pending' });
  assert.equal(afterManualStart.usedPcs.find((u) => u.id === newPc.id)?.status, 'pending');
  afterManualStart = localUpdateUsedPc(afterManualStart, newPc.id, { status: 'in_repair' });
  assert.equal(afterManualStart.usedPcs.find((u) => u.id === newPc.id)?.status, 'in_repair');

  // 2. Install replacement part from Kebutuhan Part (needsItemId + usedPcId) while in_repair
  const afterRepair = localCreateTransaction(afterManualStart, {
    date: '2026-11-18',
    type: 'pemakaian_part',
    description: '',
    category: sparePart.category,
    nominal: sparePart.buyPrice,
    partId: sparePart.id,
    qty: 1,
    usedPcId: newPc.id,
    needsItemId: linkedNeed.id,
  });
  const pcAfterRepair = afterRepair.usedPcs.find((u) => u.id === newPc.id)!;
  assert.equal(pcAfterRepair.repairPartsCost, sparePart.buyPrice);
  const completedNeed = afterRepair.needsItems.find((n) => n.id === linkedNeed.id)!;
  assert.equal(completedNeed.status, 'completed');
  assert.equal(completedNeed.action, 'use_stock');

  const bsAfterRepair = computeBalanceSheet(afterRepair.transactions);
  const isAfterRepair = computeIncomeStatement(afterRepair.transactions);
  assert.equal(isAfterRepair.hpp, startIs.hpp + sparePart.buyPrice);
  assert.equal(bsAfterRepair.persediaanTotal, computeInventoryTotalsFromParts(afterRepair.parts).totalValue);
  assert.equal(bsAfterRepair.isBalanced, true);

  // 3. Sell refurbished PC -> strictly cash (isPaid: true) & auto-deletes linked needs
  const afterSell = localCreateTransaction(afterRepair, {
    date: '2026-11-18',
    type: 'penjualan_pc_bekas',
    description: 'Penjualan PC Rekondisi: PC Gaming Rusak PSU',
    category: 'PC Bekas Rekondisi',
    nominal: 750,
    usedPcId: newPc.id,
  });
  const pcSold = afterSell.usedPcs.find((u) => u.id === newPc.id)!;
  assert.equal(pcSold.status, 'sold');
  assert.equal(pcSold.salePrice, 750);
  assert.equal(
    afterSell.needsItems.some((n) => n.usedPcId === newPc.id),
    false,
    'Selling used PC must auto-delete its linked Kebutuhan Part items'
  );

  const saleTx = afterSell.transactions.find((t) => t.id === pcSold.saleTxId)!;
  assert.equal(saleTx.isPaid, true, 'Used PC sale must be recorded strictly on cash basis');

  const bsAfterSell = computeBalanceSheet(afterSell.transactions);
  const isAfterSell = computeIncomeStatement(afterSell.transactions);
  assert.equal(bsAfterSell.persediaanPcBekas, startBs.persediaanPcBekas, 'Sold unit leaves Persediaan PC Bekas');
  assert.equal(bsAfterSell.kas, bsAfterRepair.kas + 750, 'Kas increases immediately upon cash sale');
  assert.equal(isAfterSell.pendapatanDagang, startIs.pendapatanDagang + 750);
  assert.equal(
    isAfterSell.hpp,
    startIs.hpp + sparePart.buyPrice + 400,
    'Broken PC purchase price moves to HPP upon sale'
  );
  assert.equal(bsAfterSell.isBalanced, true);

  // Deleting purchase tx while sold must throw
  assert.throws(() => localDeleteTransaction(afterSell, newPc.purchaseTxId!));

  // 4. Deleting sale tx reverts PC status back to ready and restores Persediaan PC Bekas
  const afterRevertSale = localDeleteTransaction(afterSell, pcSold.saleTxId!);
  const pcReverted = afterRevertSale.usedPcs.find((u) => u.id === newPc.id)!;
  assert.equal(pcReverted.status, 'ready');
  assert.equal(pcReverted.saleTxId, null);
  const bsReverted = computeBalanceSheet(afterRevertSale.transactions);
  assert.equal(bsReverted.persediaanPcBekas, startBs.persediaanPcBekas + 400);
  assert.equal(bsReverted.kas, bsAfterRepair.kas);
  assert.equal(bsReverted.isBalanced, true);
});

test('Order Pelanggan lifecycle: add category, create order, link Kebutuhan Part, complete into Pendapatan Jasa + HPP + auto-delete needs, and revert on delete', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const startBs = computeBalanceSheet(demo.transactions);
  const startIs = computeIncomeStatement(demo.transactions);
  const sparePart = demo.parts.find((p) => p.stock >= 2)!;
  const prevStock = sparePart.stock;

  // 1. Add custom service category
  const withCat = localAddServiceCategory(demo, 'Repaste GPU');
  assert.ok(withCat.settings.serviceCategories?.includes('Repaste GPU'));

  // 2. Create a customer service order (saved for follow-up, no revenue yet)
  const withOrder = localCreateServiceOrder(withCat, {
    orderDate: '2026-11-18',
    customerName: 'Dian Kusuma (dian@pcmail.sim)',
    serviceCategory: 'Repaste GPU',
    jobDescription: 'Repaste GPU dan ganti kipas pendingin',
    notes: 'Suhu GPU 92C',
  });
  const createdOrder = withOrder.serviceOrders.find(
    (o) => o.customerName === 'Dian Kusuma (dian@pcmail.sim)'
  )!;
  assert.ok(createdOrder);
  assert.equal(createdOrder.status, 'pending');
  assert.equal(
    computeBalanceSheet(withOrder.transactions).kas,
    startBs.kas,
    'Creating pending order must not change Kas or Pendapatan yet'
  );

  // 3. Same-day start or completion must be blocked (requires 1 working day shipping)
  assert.throws(
    () => localUpdateServiceOrder(withOrder, createdOrder.id, { status: 'in_progress' }),
    /menunggu pengiriman 1 hari kerja/i
  );
  assert.throws(
    () =>
      localCompleteServiceOrder(withOrder, createdOrder.id, {
        date: '2026-11-18',
        serviceFee: 350,
      }),
    /menunggu pengiriman 1 hari kerja/i
  );

  // Advance 1 working day (2026-11-18 -> 2026-11-19), then order is ready to start & complete
  const nextDayOrder = localAdvanceDay(withOrder, 1);
  assert.equal(nextDayOrder.settings.currentDate, '2026-11-19');

  // Follow-up: move to in_progress & link a Kebutuhan Part item to this order
  const inProgress = localUpdateServiceOrder(nextDayOrder, createdOrder.id, {
    status: 'in_progress',
  });
  assert.equal(
    inProgress.serviceOrders.find((o) => o.id === createdOrder.id)?.status,
    'in_progress'
  );

  const withOrderNeed = localAddNeedsItem(inProgress, {
    category: sparePart.category,
    partName: sparePart.name,
    qty: 1,
    buyPrice: sparePart.buyPrice,
    jobType: 'servis',
    orderId: createdOrder.id,
  });
  const linkedNeed = withOrderNeed.needsItems.find((n) => n.orderId === createdOrder.id)!;
  assert.ok(linkedNeed);
  assert.equal(linkedNeed.customerLabel, createdOrder.customerName);

  // 4. Complete the order -> records Pendapatan Jasa, deducts used part into HPP, deletes linked needs
  const beforeCompleteBs = computeBalanceSheet(withOrderNeed.transactions);
  const beforeCompleteIs = computeIncomeStatement(withOrderNeed.transactions);
  const completedState = localCompleteServiceOrder(withOrderNeed, createdOrder.id, {
    date: '2026-11-19',
    serviceFee: 350,
    usedParts: [{ partId: sparePart.id, partName: sparePart.name, qty: 1 }],
  });

  const finishedOrder = completedState.serviceOrders.find((o) => o.id === createdOrder.id)!;
  assert.equal(finishedOrder.status, 'completed');
  assert.equal(finishedOrder.serviceFee, 350);
  assert.ok(finishedOrder.transactionId);
  assert.equal(
    completedState.needsItems.some((n) => n.orderId === createdOrder.id),
    false,
    'Linked Kebutuhan Part items must be automatically deleted when order completes'
  );

  const updatedPart = completedState.parts.find((p) => p.id === sparePart.id)!;
  assert.equal(updatedPart.stock, prevStock - 1);

  const bsDone = computeBalanceSheet(completedState.transactions);
  const isDone = computeIncomeStatement(completedState.transactions);
  assert.equal(bsDone.kas, beforeCompleteBs.kas + 350);
  assert.equal(isDone.pendapatanJasa, beforeCompleteIs.pendapatanJasa + 350);
  assert.equal(isDone.hpp, beforeCompleteIs.hpp + sparePart.buyPrice);
  assert.equal(bsDone.persediaanTotal, computeInventoryTotalsFromParts(completedState.parts).totalValue);
  assert.equal(bsDone.isBalanced, true);

  // 5. Deleting the Pendapatan Jasa transaction reverts the order back to in_progress
  const afterDeleteTx = localDeleteTransaction(completedState, finishedOrder.transactionId!);
  const revertedOrder = afterDeleteTx.serviceOrders.find((o) => o.id === createdOrder.id)!;
  assert.equal(revertedOrder.status, 'in_progress');
  assert.equal(revertedOrder.transactionId, null);
  assert.equal(computeBalanceSheet(afterDeleteTx.transactions).isBalanced, true);
});

test('Feature #6: computeRevenueProfitability breaks down lines and reconciles 100% with IncomeStatement', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const income = computeIncomeStatement(demo.transactions);
  const prof = computeRevenueProfitability(demo.transactions);

  assert.equal(prof.totalPendapatan, income.totalPendapatan);
  assert.equal(prof.totalHpp, income.hpp);
  assert.equal(prof.totalLabaKotor, income.labaKotor);

  const customTxs: TransactionRecord[] = [
    {
      id: 1,
      date: '2026-11-10',
      type: 'pendapatan_jasa',
      description: 'Servis GPU',
      category: 'Perbaikan Part',
      nominal: 400,
      isPaid: true,
    },
    {
      id: 2,
      date: '2026-11-10',
      type: 'pemakaian_part',
      description: 'Thermal Pad',
      category: 'Cooling',
      nominal: 100,
      usageContext: 'servis',
      isPaid: true,
    },
    {
      id: 3,
      date: '2026-11-11',
      type: 'penjualan_rakitan',
      description: 'PC Rakit Pro',
      category: 'Komputer Rakitan',
      nominal: 2000,
      isPaid: false,
    },
    {
      id: 4,
      date: '2026-11-11',
      type: 'pemakaian_part',
      description: 'Part Rakit',
      category: 'CPU',
      nominal: 1500,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 5,
      date: '2026-11-12',
      type: 'penjualan_pc_bekas',
      description: 'PC Bekas Office',
      category: 'PC Bekas Rekondisi',
      nominal: 900,
      qty: 1,
      unitPrice: 400,
      isPaid: true,
    },
    {
      id: 6,
      date: '2026-11-12',
      type: 'pemakaian_part',
      description: 'SSD Rekondisi',
      category: 'SSD',
      nominal: 100,
      usageContext: 'rekondisi',
      isPaid: true,
    },
    {
      id: 7,
      date: '2026-11-13',
      type: 'penjualan_part',
      description: 'Jual RAM Eceran',
      category: 'RAM',
      nominal: 250,
      qty: 1,
      unitPrice: 150,
      isPaid: true,
    },
  ];

  const customIncome = computeIncomeStatement(customTxs, '2026-11-10', '2026-11-13');
  const customProf = computeRevenueProfitability(customTxs, '2026-11-10', '2026-11-13');
  assert.equal(customProf.totalPendapatan, customIncome.totalPendapatan);
  assert.equal(customProf.totalHpp, customIncome.hpp);
  assert.equal(customProf.totalLabaKotor, customIncome.labaKotor);

  const servisRow = customProf.rows.find((r) => r.key === 'servis')!;
  assert.equal(servisRow.pendapatan, 400);
  assert.equal(servisRow.hpp, 100);
  assert.equal(servisRow.labaKotor, 300);
  assert.equal(servisRow.marginPercent, 75);

  const rakitanRow = customProf.rows.find((r) => r.key === 'rakitan')!;
  assert.equal(rakitanRow.pendapatan, 2000);
  assert.equal(rakitanRow.hpp, 1500);
  assert.equal(rakitanRow.labaKotor, 500);
  assert.equal(rakitanRow.marginPercent, 25);

  const pcBekasRow = customProf.rows.find((r) => r.key === 'pc_bekas')!;
  assert.equal(pcBekasRow.pendapatan, 900);
  assert.equal(pcBekasRow.hpp, 500);
  assert.equal(pcBekasRow.labaKotor, 400);

  const eceranRow = customProf.rows.find((r) => r.key === 'part_eceran')!;
  assert.equal(eceranRow.pendapatan, 250);
  assert.equal(eceranRow.hpp, 150);
  assert.equal(eceranRow.labaKotor, 100);
  assert.equal(eceranRow.marginPercent, 40);
});

test('Feature #2: getOrderDeadlineStatus, sortOrdersByPriority, and deadline persistence in localStore', () => {
  const ref = '2026-11-18';
  assert.equal(getOrderDeadlineStatus('2026-11-16', 'pending', ref).urgency, 'overdue');
  assert.equal(getOrderDeadlineStatus('2026-11-18', 'in_progress', ref).urgency, 'today');
  assert.equal(getOrderDeadlineStatus('2026-11-20', 'pending', ref).urgency, 'soon');
  assert.equal(getOrderDeadlineStatus('2026-11-25', 'pending', ref).urgency, 'normal');
  assert.equal(getOrderDeadlineStatus(null, 'pending', ref).urgency, 'none');
  assert.equal(getOrderDeadlineStatus('2026-11-10', 'completed', ref).urgency, 'completed');

  const sorted = sortOrdersByPriority([
    { id: 1, orderDate: '2026-11-18', deadlineDate: null, status: 'pending' },
    { id: 2, orderDate: '2026-11-10', deadlineDate: '2026-11-12', status: 'completed' },
    { id: 3, orderDate: '2026-11-18', deadlineDate: '2026-11-20', status: 'pending' },
    { id: 4, orderDate: '2026-11-18', deadlineDate: '2026-11-17', status: 'in_progress' },
  ]);
  assert.deepEqual(
    sorted.map((o) => o.id),
    [4, 3, 1, 2],
    'Overdue active order comes first, then soon deadline, then no deadline, then completed'
  );

  const demo = createDemoWorkshopState(ref);
  const withDeadline = localCreateServiceOrder(demo, {
    orderDate: ref,
    deadlineDate: '2026-11-19',
    customerName: 'Nadia Test',
    serviceCategory: 'Pembersihan',
    jobDescription: 'Cek airflow',
  });
  const created = withDeadline.serviceOrders.find((o) => o.customerName === 'Nadia Test')!;
  assert.equal(created.deadlineDate, '2026-11-19');

  const cleared = localUpdateServiceOrder(withDeadline, created.id, { deadlineDate: null });
  assert.equal(cleared.serviceOrders.find((o) => o.id === created.id)?.deadlineDate, null);
});

test('Feature #5: Multi-slot local store isolates data and blocks deleting the last slot', () => {
  const s1 = createLocalSaveSlot('Hard Mode Run', 'fresh');
  assert.equal(s1.slots?.length, 2);
  const hardId = s1.activeSlotId!;
  assert.equal(s1.transactions.length, 0);

  const renamed = renameLocalSaveSlot(hardId, 'Hard Mode Pro');
  assert.equal(renamed.slots?.find((s) => s.id === hardId)?.name, 'Hard Mode Pro');

  const backToMain = switchLocalSaveSlot(1);
  assert.equal(backToMain.activeSlotId, 1);
  assert.ok(backToMain.transactions.length > 0, 'Main career demo data remains intact');

  const afterDelete = deleteLocalSaveSlot(hardId);
  assert.equal(afterDelete.slots?.length, 1);
  assert.throws(() => deleteLocalSaveSlot(afterDelete.activeSlotId!));
});

test('Simulated date starts on 11 Oktober 2022 (2022-10-11) and advances day-by-day cleanly per slot', () => {
  assert.equal(DEFAULT_START_DATE_ISO, '2022-10-11');
  assert.equal(formatDateID('2022-10-11'), '11 Okt 2022');
  assert.equal(formatDateID('2022-10-11', true), 'Sel, 11 Okt 2022');

  const demo = createDemoWorkshopState();
  assert.equal(demo.settings.currentDate, '2022-10-11');
  assert.equal(demo.transactions[0].date, '2022-10-11');
  for (const tx of demo.transactions) {
    assert.equal(tx.date, '2022-10-11', `Initial transaction ${tx.id} must start on 2022-10-11`);
  }

  // Advance day sequentially and test month rollover
  const day2 = localAdvanceDay(demo, 1);
  assert.equal(day2.settings.currentDate, '2022-10-12');
  const endOfOct = addDaysISO('2022-10-31', 1);
  assert.equal(endOfOct, '2022-11-01');

  // Fresh save slot also starts at 2022-10-11 and tracks its own date independently
  const freshSlot = createLocalSaveSlot('Slot Tanggal Test', 'fresh');
  assert.equal(freshSlot.settings.currentDate, '2022-10-11');
  const advancedFresh = localAdvanceDay(freshSlot, 3);
  assert.equal(advancedFresh.settings.currentDate, '2022-10-14');

  const reloadedMain = switchLocalSaveSlot(1);
  assert.equal(reloadedMain.settings.currentDate, '2022-10-12');

  const reloadedFresh = switchLocalSaveSlot(freshSlot.activeSlotId!);
  assert.equal(reloadedFresh.settings.currentDate, '2022-10-14');

  // Cleanup test slot and verify fresh reset retains 2022-10-11
  const freshReset = resetLocalToFresh();
  assert.equal(freshReset.settings.currentDate, '2022-10-11');
  deleteLocalSaveSlot(freshSlot.activeSlotId!);
});

test('Sabtu & Minggu tutup: working-day calendar skips weekends on advanceDay and Next Day arrival', () => {
  // 2022-10-14 is Friday, 2022-10-15 is Saturday, 2022-10-16 is Sunday, 2022-10-17 is Monday
  assert.equal(isWeekendISO('2022-10-14'), false);
  assert.equal(isWeekendISO('2022-10-15'), true);
  assert.equal(isWeekendISO('2022-10-16'), true);
  assert.equal(isWeekendISO('2022-10-17'), false);
  assert.equal(nextWorkingDayISO('2022-10-15'), '2022-10-17');
  assert.equal(nextWorkingDayISO('2022-10-16'), '2022-10-17');
  assert.equal(addWorkingDaysISO('2022-10-14', 1), '2022-10-17');

  const demo = createDemoWorkshopState('2022-10-14');
  const afterAdvance = localAdvanceDay(demo, 1);
  assert.equal(
    afterAdvance.settings.currentDate,
    '2022-10-17',
    'Advancing 1 working day from Friday 14 Okt must skip Sat/Sun and land on Monday 17 Okt'
  );
});

test('Cart collection accumulates parts without affecting Kas/Stock until checkout, then supports Same Day (+100) and Next Day (0)', () => {
  assert.equal(SAME_DAY_SHIPPING_FEE, 100);
  const startState = createDemoWorkshopState('2022-10-11');
  const startBs = computeBalanceSheet(startState.transactions);
  const partA = startState.parts[0];
  const prevStockA = partA.stock;

  // Add a Kebutuhan Part item linked to cart
  const withNeed = localAddNeedsItem(startState, {
    category: partA.category,
    partName: partA.name,
    qty: 2,
    buyPrice: partA.buyPrice,
    jobType: 'servis',
    customerLabel: 'Order Budi',
  });
  const needId = withNeed.needsItems[0].id;

  // 1) Collect items into cart -> Kas, Stock, Transactions MUST NOT change yet
  let cartState = localAddToCart(withNeed, {
    partId: partA.id,
    partName: partA.name,
    category: partA.category,
    qty: 2,
    unitPrice: partA.buyPrice,
    needsItemId: needId,
    customerLabel: 'Order Budi',
  });
  cartState = localAddToCart(cartState, {
    partName: 'Thermal Paste Grizzly 1g',
    category: 'CPU Cooling',
    qty: 1,
    unitPrice: 15,
  });
  assert.equal(cartState.cartItems.length, 2);

  // Update qty and remove/re-add test
  const secondItemId = cartState.cartItems[1].id;
  cartState = localUpdateCartItem(cartState, secondItemId, { qty: 3 });
  assert.equal(cartState.cartItems.find((c) => c.id === secondItemId)?.qty, 3);
  cartState = localRemoveCartItem(cartState, secondItemId);
  assert.equal(cartState.cartItems.length, 1);
  cartState = localAddToCart(cartState, {
    partName: 'Thermal Paste Grizzly 1g',
    category: 'CPU Cooling',
    qty: 3,
    unitPrice: 15,
  });
  assert.equal(cartState.cartItems.length, 2);
  assert.equal(cartState.transactions.length, withNeed.transactions.length);
  assert.equal(cartState.parts.find((p) => p.id === partA.id)?.stock, prevStockA);
  assert.equal(computeBalanceSheet(cartState.transactions).kas, startBs.kas);

  // 2) Same Day Delivery Checkout -> immediate purchase + 100 ongkir
  const afterSameDay = localCheckoutCart(cartState, 'same_day');
  assert.equal(afterSameDay.cartItems.length, 0);
  assert.equal(afterSameDay.parts.find((p) => p.id === partA.id)?.stock, prevStockA + 2);
  const newPaste = afterSameDay.parts.find((p) => p.name === 'Thermal Paste Grizzly 1g')!;
  assert.equal(newPaste.stock, 3);

  const ongkirTx = afterSameDay.transactions.find((t) => t.type === 'biaya_ongkir');
  assert.ok(ongkirTx, 'Same Day delivery must create a biaya_ongkir transaction');
  assert.equal(ongkirTx.nominal, 100);
  assert.equal(afterSameDay.needsItems.find((n) => n.id === needId)?.action, 'buy');

  const expectedPartsCost = 2 * partA.buyPrice + 3 * 15;
  const bsSameDay = computeBalanceSheet(afterSameDay.transactions);
  assert.equal(bsSameDay.kas, startBs.kas - expectedPartsCost - 100);
  assert.equal(bsSameDay.persediaanTotal, computeInventoryTotalsFromParts(afterSameDay.parts).totalValue);
  assert.equal(bsSameDay.isBalanced, true);

  // 3) Next Day Delivery ordered on Friday 2022-10-14 -> Ongkir 0, arrives Monday 2022-10-17
  const fridayState = localUpdateSettings(afterSameDay, { currentDate: '2022-10-14' });
  const preNextDayBs = computeBalanceSheet(fridayState.transactions);
  const preNextDayTxCount = fridayState.transactions.length;

  let fridayCart = localAddToCart(fridayState, {
    partId: partA.id,
    partName: partA.name,
    category: partA.category,
    qty: 1,
    unitPrice: partA.buyPrice,
  });

  // Weekend checkout must be rejected
  assert.throws(() => localCheckoutCart(fridayCart, 'same_day', '2022-10-15'));

  const inTransitState = localCheckoutCart(fridayCart, 'next_day');
  assert.equal(inTransitState.cartItems.length, 0);
  assert.equal(inTransitState.pendingDeliveries.length, 1);
  const delivery = inTransitState.pendingDeliveries[0];
  assert.equal(delivery.status, 'in_transit');
  assert.equal(delivery.shippingFee, 0);
  assert.equal(delivery.arrivalDate, '2022-10-17');
  assert.equal(inTransitState.transactions.length, preNextDayTxCount, 'No tx before arrival');
  assert.equal(computeBalanceSheet(inTransitState.transactions).kas, preNextDayBs.kas);

  // Cancel test on separate temp copy
  const cancelledCopy = localCancelPendingDelivery(inTransitState, delivery.id);
  assert.equal(cancelledCopy.pendingDeliveries.length, 0);

  // Advance day from Friday 14 Oct -> lands on Monday 17 Oct and auto-settles delivery
  const mondayState = localAdvanceDay(inTransitState, 1);
  assert.equal(mondayState.settings.currentDate, '2022-10-17');
  assert.equal(mondayState.pendingDeliveries[0].status, 'delivered');
  assert.equal(mondayState.parts.find((p) => p.id === partA.id)?.stock, prevStockA + 3);

  const arrivedTx = mondayState.transactions.find((t) =>
    t.description.includes('Pembelian Next Day:')
  );
  assert.ok(arrivedTx);
  assert.equal(arrivedTx.date, '2022-10-17');
  const initialOngkirCount = startState.transactions.filter((t) => t.type === 'biaya_ongkir').length;
  assert.equal(
    afterSameDay.transactions.filter((t) => t.type === 'biaya_ongkir').length,
    initialOngkirCount + 1,
    'Same Day delivery must add exactly 1 biaya_ongkir transaction'
  );
  assert.equal(
    mondayState.transactions.filter((t) => t.type === 'biaya_ongkir').length,
    initialOngkirCount + 1,
    'Next Day delivery must NOT create extra biaya_ongkir transaction'
  );

  const bsMonday = computeBalanceSheet(mondayState.transactions);
  assert.equal(bsMonday.kas, preNextDayBs.kas - partA.buyPrice);
  assert.equal(bsMonday.persediaanTotal, computeInventoryTotalsFromParts(mondayState.parts).totalValue);
  assert.equal(bsMonday.isBalanced, true);

  // Clear cart sanity check
  const cleared = localClearCart(
    localAddToCart(mondayState, {
      partId: partA.id,
      partName: partA.name,
      category: partA.category,
      qty: 1,
      unitPrice: partA.buyPrice,
    })
  );
  assert.equal(cleared.cartItems.length, 0);
});

test('Unified cart separates Toko Part Standar vs Toko Part Watercool, charges separate Same Day shipping per store, and previews remaining cash', () => {
  // Verify exact category partitioning across all 20 categories
  assert.equal(STANDARD_PART_CATEGORIES.length, 11);
  for (const stdCat of [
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
  ]) {
    assert.equal(getPartStoreType(stdCat), 'standard', `${stdCat} must belong to Toko Part Standar`);
  }
  for (const wcCat of [
    'Radiators',
    'Pump Reservoir',
    'CPU Blocks',
    'Motherboards Block',
    'RAM Block',
    'Heatsink',
    'GPU Block',
    'CPU Block',
    'Watercooled GPU',
  ]) {
    assert.equal(getPartStoreType(wcCat), 'watercool', `${wcCat} must belong to Toko Part Watercool`);
  }

  const demo = createDemoWorkshopState('2022-10-11');
  const startBs = computeBalanceSheet(demo.transactions);
  const ramPart = demo.parts.find((p) => p.category === 'RAM')!;
  const wcBlockPart = demo.parts.find((p) => p.category === 'GPU Block')!;

  let cartState = localAddToCart(demo, {
    partId: ramPart.id,
    partName: ramPart.name,
    category: ramPart.category,
    qty: 2,
    unitPrice: ramPart.buyPrice,
  });
  cartState = localAddToCart(cartState, {
    partId: wcBlockPart.id,
    partName: wcBlockPart.name,
    category: wcBlockPart.category,
    qty: 1,
    unitPrice: wcBlockPart.buyPrice,
  });

  const partsCost = 2 * ramPart.buyPrice + wcBlockPart.buyPrice;

  // 1) Preview Next Day for both stores -> $0 ongkir
  const previewNextDay = computeCartCheckoutSummary(cartState.cartItems!, 'next_day', startBs.kas);
  assert.equal(previewNextDay.standardItems.length, 1);
  assert.equal(previewNextDay.watercoolItems.length, 1);
  assert.equal(previewNextDay.totalShippingFee, 0);
  assert.equal(previewNextDay.grandTotal, partsCost);
  assert.equal(previewNextDay.remainingCash, startBs.kas - partsCost);
  assert.equal(previewNextDay.isCashSufficient, true);

  // 2) Preview Same Day for both stores -> $100 Standard + $100 Watercool = $200 ongkir
  const previewBothSameDay = computeCartCheckoutSummary(cartState.cartItems!, 'same_day', startBs.kas);
  assert.equal(previewBothSameDay.standardShippingFee, 100);
  assert.equal(previewBothSameDay.watercoolShippingFee, 100);
  assert.equal(previewBothSameDay.totalShippingFee, 200);
  assert.equal(previewBothSameDay.grandTotal, partsCost + 200);
  assert.equal(previewBothSameDay.remainingCash, startBs.kas - partsCost - 200);

  // 3) Preview mixed (Standard Next Day $0, Watercool Same Day $100)
  const previewMixed = computeCartCheckoutSummary(
    cartState.cartItems!,
    { standard: 'next_day', watercool: 'same_day' },
    startBs.kas
  );
  assert.equal(previewMixed.standardShippingFee, 0);
  assert.equal(previewMixed.watercoolShippingFee, 100);
  assert.equal(previewMixed.totalShippingFee, 100);
  assert.equal(previewMixed.remainingCash, startBs.kas - partsCost - 100);

  // Insufficient cash detection
  const lowCashPreview = computeCartCheckoutSummary(cartState.cartItems!, 'same_day', 100);
  assert.equal(lowCashPreview.isCashSufficient, false);
  assert.equal(lowCashPreview.remainingCash, 100 - (partsCost + 200));

  // 4) Checkout both Same Day -> 2 separate biaya_ongkir transactions (100 each) & exact remaining cash
  const afterBothSameDay = localCheckoutCart(cartState, 'same_day');
  assert.equal(afterBothSameDay.cartItems.length, 0);
  const ongkirTxs = afterBothSameDay.transactions.filter(
    (t) =>
      t.type === 'biaya_ongkir' &&
      (t.description.includes('Toko Part Standar') || t.description.includes('Toko Part Watercool'))
  );
  assert.equal(ongkirTxs.length, 2, 'Two active stores on Same Day must record 2 separate ongkir transactions');
  assert.equal(ongkirTxs[0].nominal, 100);
  assert.equal(ongkirTxs[1].nominal, 100);
  const bsBothSameDay = computeBalanceSheet(afterBothSameDay.transactions);
  assert.equal(bsBothSameDay.kas, previewBothSameDay.remainingCash);
  assert.equal(bsBothSameDay.isBalanced, true);

  // 5) Checkout mixed ({ standard: 'next_day', watercool: 'same_day' })
  const afterMixed = localCheckoutCart(cartState, {
    standard: 'next_day',
    watercool: 'same_day',
  });
  assert.equal(afterMixed.cartItems.length, 0);
  assert.equal(afterMixed.pendingDeliveries.length, 1, 'Standard Next Day goes to pendingDeliveries');
  assert.equal(afterMixed.pendingDeliveries[0].items[0].category, ramPart.category);
  assert.equal(
    afterMixed.parts.find((p) => p.id === wcBlockPart.id)?.stock,
    wcBlockPart.stock + 1,
    'Watercool Same Day arrives immediately'
  );
  assert.equal(
    afterMixed.parts.find((p) => p.id === ramPart.id)?.stock,
    ramPart.stock,
    'Standard Next Day waits until next working day'
  );
  const bsMixed = computeBalanceSheet(afterMixed.transactions);
  assert.equal(bsMixed.kas, startBs.kas - wcBlockPart.buyPrice - 100);
  assert.equal(bsMixed.isBalanced, true);
});

test('filterAndSortPartOptions filters by name or category, prioritizes preferredCategory, and checks exact matches', () => {
  const demo = createDemoWorkshopState();
  const byName = filterAndSortPartOptions(demo.parts, 'rtx');
  assert.ok(byName.length >= 1);
  assert.ok(byName.every((p) => p.name.toLowerCase().includes('rtx') || p.category.toLowerCase().includes('rtx')));

  const byCategory = filterAndSortPartOptions(demo.parts, 'gpu block');
  assert.ok(byCategory.some((p) => p.category === 'GPU Block'));

  const prioritized = filterAndSortPartOptions(demo.parts, '', 'RAM');
  assert.equal(prioritized[0].category, 'RAM');

  assert.equal(hasExactPartNameMatch(demo.parts, '  intel core i5-13600k '), true);
  assert.equal(hasExactPartNameMatch(demo.parts, 'Noctua NF-A12x25 Custom'), false);
  assert.equal(findPartByName(demo.parts, 'intel core i5-13600k')?.category, 'CPU');
});

test('computeAggregatePartShortfalls counts total demand across different orders and PC builds against stock', () => {
  const parts: PartRecord[] = [
    { id: 1, name: 'Part A', category: 'GPU', buyPrice: 500, stock: 1 },
    { id: 2, name: 'Part B', category: 'RAM', buyPrice: 100, stock: 2 },
  ];

  // Case 1: Order #1 needs 1x Part A, Order #2 needs 1x Part A, stock = 1 -> shortfall = 1 for BOTH orders
  const order1Need = {
    id: 101,
    category: 'GPU',
    partName: 'Part A',
    qty: 1,
    buyPrice: 500,
    status: 'pending' as const,
    action: 'pending' as const,
    jobType: 'servis' as const,
    orderId: 1,
    customerLabel: 'Pelanggan Order #1',
  };
  const order2Need = {
    id: 102,
    category: 'GPU',
    partName: 'part a ',
    qty: 1,
    buyPrice: 500,
    status: 'pending' as const,
    action: 'pending' as const,
    jobType: 'servis' as const,
    orderId: 2,
    customerLabel: 'Pelanggan Order #2',
  };
  // Part B needed once (qty 1) with stock 2 -> covered completely
  const sufficientNeed = {
    id: 103,
    category: 'RAM',
    partName: 'Part B',
    qty: 1,
    buyPrice: 100,
    status: 'pending' as const,
    action: 'pending' as const,
    jobType: 'servis' as const,
    orderId: 1,
    customerLabel: 'Pelanggan Order #1',
  };

  const mapTwoOrders = computeAggregatePartShortfalls(
    [order1Need, order2Need, sufficientNeed],
    parts
  );
  const partAStatsTwo = mapTwoOrders.get(normalizePartNeedKey('Part A'))!;
  assert.equal(partAStatsTwo.pendingCount, 2);
  assert.equal(partAStatsTwo.totalNeeded, 2);
  assert.equal(partAStatsTwo.stock, 1);
  assert.equal(partAStatsTwo.shortfall, 1);
  assert.equal(partAStatsTwo.hasSharedContention, true);

  const statusOrder1 = getNeedItemShortfallStatus(order1Need, mapTwoOrders, parts);
  const statusOrder2 = getNeedItemShortfallStatus(order2Need, mapTwoOrders, parts);
  assert.equal(statusOrder1.isFullyCovered, false);
  assert.equal(statusOrder1.shortfall, 1);
  assert.equal(statusOrder1.isContestedShortfall, true);
  assert.equal(statusOrder1.isAvailableIndividually, true);

  assert.equal(statusOrder2.isFullyCovered, false);
  assert.equal(statusOrder2.shortfall, 1);
  assert.equal(statusOrder2.isContestedShortfall, true);
  assert.equal(statusOrder2.isAvailableIndividually, true);

  const statusPartB = getNeedItemShortfallStatus(sufficientNeed, mapTwoOrders, parts);
  assert.equal(statusPartB.isFullyCovered, true);
  assert.equal(statusPartB.shortfall, 0);
  assert.equal(statusPartB.isContestedShortfall, false);

  // Case 2: Add a PC build (rakitan) needing 1x Part A -> totalNeeded = 3, stock = 1, shortfall = 2
  const rakitanNeed = {
    id: 104,
    category: 'GPU',
    partName: 'Part A',
    qty: 1,
    buyPrice: 500,
    status: 'pending' as const,
    action: 'pending' as const,
    jobType: 'rakit' as const,
    customerLabel: 'Rakitan PC Sultan',
  };

  const mapWithRakitan = computeAggregatePartShortfalls(
    [order1Need, order2Need, rakitanNeed, sufficientNeed],
    parts
  );
  const partAStatsThree = mapWithRakitan.get(normalizePartNeedKey('Part A'))!;
  assert.equal(partAStatsThree.pendingCount, 3);
  assert.equal(partAStatsThree.totalNeeded, 3);
  assert.equal(partAStatsThree.stock, 1);
  assert.equal(partAStatsThree.shortfall, 2);
  assert.equal(partAStatsThree.hasSharedContention, true);

  for (const item of [order1Need, order2Need, rakitanNeed]) {
    const st = getNeedItemShortfallStatus(item, mapWithRakitan, parts);
    assert.equal(st.shortfall, 2);
    assert.equal(st.totalNeeded, 3);
    assert.equal(st.isFullyCovered, false);
  }

  // Case 3: Completed items do NOT contribute to pending shortfall
  const completedOrder1Need = {
    ...order1Need,
    status: 'completed' as const,
    action: 'use_stock' as const,
  };
  const mapAfterCompleted = computeAggregatePartShortfalls(
    [completedOrder1Need, order2Need],
    [{ id: 1, name: 'Part A', category: 'GPU', buyPrice: 500, stock: 1 }]
  );
  const afterCompleteStats = mapAfterCompleted.get(normalizePartNeedKey('Part A'))!;
  assert.equal(afterCompleteStats.pendingCount, 1);
  assert.equal(afterCompleteStats.totalNeeded, 1);
  assert.equal(afterCompleteStats.shortfall, 0);
  assert.equal(
    getNeedItemShortfallStatus(order2Need, mapAfterCompleted, parts).isFullyCovered,
    true
  );

  // Case 4: Cart and in-transit items compute remainingToOrder while keeping raw shortfall intact
  const mapWithCart = computeAggregatePartShortfalls(
    [order1Need, order2Need, rakitanNeed],
    parts,
    [{ id: 1, partId: 1, partName: 'Part A', category: 'GPU', qty: 1, unitPrice: 500 }],
    [
      {
        id: 1,
        orderDate: '2026-11-18',
        arrivalDate: '2026-11-19',
        deliveryType: 'next_day',
        status: 'in_transit',
        shippingFee: 0,
        items: [{ partId: 1, partName: 'Part A', category: 'GPU', qty: 1, unitPrice: 500 }],
      },
    ]
  );
  const withPipeline = mapWithCart.get(normalizePartNeedKey('Part A'))!;
  assert.equal(withPipeline.shortfall, 2);
  assert.equal(withPipeline.inCartQty, 1);
  assert.equal(withPipeline.inTransitQty, 1);
  assert.equal(withPipeline.remainingToOrder, 0);
});

test('Penjualan Rakitan with usedParts deducts stock, records pemakaian_part (rakit) HPP, deletes build needs, and preserves Neraca balance', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const part1 = demo.parts.find((p) => p.stock >= 2)!;
  const part2 = demo.parts.find((p) => p.id !== part1.id && p.stock >= 1)!;
  const prevStock1 = part1.stock;
  const prevStock2 = part2.stock;

  // Add manual rakit build needs items (status stays 'pending' — no Pakai Stok step)
  const s1 = localAddNeedsItem(demo, {
    category: part1.category,
    partName: part1.name,
    qty: 2,
    buyPrice: part1.buyPrice,
    jobType: 'rakit',
    customerLabel: 'PC Sultan - Bima',
  });
  const s2 = localAddNeedsItem(s1, {
    category: part2.category,
    partName: part2.name,
    qty: 1,
    buyPrice: part2.buyPrice,
    jobType: 'rakit',
    customerLabel: 'PC Sultan - Bima',
  });
  const bimaNeeds = s2.needsItems.filter((n) => n.customerLabel === 'PC Sultan - Bima');
  assert.equal(bimaNeeds.length, 2);

  // Overselling beyond available stock must fail atomically
  assert.throws(() =>
    localCreateTransaction(s2, {
      date: '2026-11-18',
      type: 'penjualan_rakitan',
      description: 'Penjualan Rakitan: PC Sultan - Bima',
      category: 'Komputer Rakitan',
      nominal: 5000,
      isPaid: false,
      usedParts: [{ partId: part1.id, partName: part1.name, qty: prevStock1 + 5, usageContext: 'rakit' }],
      removeNeedsIds: bimaNeeds.map((n) => n.id),
    })
  );

  // Valid sale with usedParts
  const expectedHpp = 2 * part1.buyPrice + part2.buyPrice;
  const afterSale = localCreateTransaction(s2, {
    date: '2026-11-18',
    type: 'penjualan_rakitan',
    description: 'Penjualan Rakitan: PC Sultan - Bima',
    category: 'Komputer Rakitan',
    nominal: 5000,
    isPaid: false,
    usedParts: [
      { partId: part1.id, partName: part1.name, qty: 2, usageContext: 'rakit' },
      { partId: part2.id, partName: part2.name, qty: 1, usageContext: 'rakit' },
    ],
    removeNeedsIds: bimaNeeds.map((n) => n.id),
  });

  assert.equal(afterSale.parts.find((p) => p.id === part1.id)!.stock, prevStock1 - 2);
  assert.equal(afterSale.parts.find((p) => p.id === part2.id)!.stock, prevStock2 - 1);
  assert.equal(
    afterSale.needsItems.some((n) => n.customerLabel === 'PC Sultan - Bima'),
    false
  );

  const usageTxs = afterSale.transactions.filter(
    (t) => t.type === 'pemakaian_part' && t.description.includes('PC Sultan - Bima')
  );
  assert.equal(usageTxs.length, 2);
  assert.ok(usageTxs.every((t) => t.usageContext === 'rakit'));
  assert.equal(
    usageTxs.reduce((sum, t) => sum + t.nominal, 0),
    expectedHpp
  );

  const bs = computeBalanceSheet(afterSale.transactions);
  const inv = computeInventoryTotalsFromParts(afterSale.parts);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.persediaanTotal, inv.totalValue);
});

test('groupNeedsItems groups identical pending parts into one row and shows Beli only when remainingToOrder > 0', () => {
  const parts: PartRecord[] = [
    { id: 1, name: 'NVIDIA RTX 4060 Ti', category: 'GPU', buyPrice: 400, stock: 1 },
    { id: 2, name: 'Kingston NV2 1TB', category: 'SSD', buyPrice: 60, stock: 3 },
    { id: 3, name: 'Corsair RM750e', category: 'PSU', buyPrice: 110, stock: 0 },
  ];

  const needs = [
    {
      id: 1,
      category: 'GPU',
      partName: 'NVIDIA RTX 4060 Ti',
      qty: 1,
      buyPrice: 400,
      status: 'pending' as const,
      action: 'pending' as const,
      jobType: 'servis' as const,
      orderId: 10,
      customerLabel: 'Order Test A',
    },
    {
      id: 2,
      category: 'GPU',
      partName: 'nvidia rtx 4060 ti ',
      qty: 1,
      buyPrice: 400,
      status: 'pending' as const,
      action: 'pending' as const,
      jobType: 'rakit' as const,
      customerLabel: 'PC Gaming B',
    },
    {
      id: 3,
      category: 'SSD',
      partName: 'Kingston NV2 1TB',
      qty: 1,
      buyPrice: 60,
      status: 'pending' as const,
      action: 'pending' as const,
      jobType: 'servis' as const,
      orderId: 11,
      customerLabel: 'Order Cukup',
    },
    {
      id: 4,
      category: 'PSU',
      partName: 'Corsair RM750e',
      qty: 2,
      buyPrice: 110,
      status: 'pending' as const,
      action: 'pending' as const,
      jobType: 'servis' as const,
      orderId: 12,
      customerLabel: 'Order Di Cart',
    },
    {
      id: 5,
      category: 'GPU',
      partName: 'NVIDIA RTX 4060 Ti',
      qty: 1,
      buyPrice: 400,
      status: 'completed' as const,
      action: 'use_stock' as const,
      jobType: 'servis' as const,
      orderId: 9,
      customerLabel: 'Order Selesai',
    },
  ];

  const cart = [
    {
      id: 1,
      partId: 3,
      partName: 'Corsair RM750e',
      category: 'PSU',
      qty: 2,
      unitPrice: 110,
    },
  ];

  const aggMap = computeAggregatePartShortfalls(needs, parts, cart, []);
  const rows = groupNeedsItems(needs, aggMap, parts, []);

  // 4 distinct groups: RTX 4060 Ti (pending), Kingston NV2 (pending), Corsair RM750e (pending), RTX 4060 Ti (completed)
  assert.equal(rows.length, 4);

  const rtxPending = rows.find((r) => r.partKey === 'nvidia rtx 4060 ti' && !r.isCompleted)!;
  assert.equal(rtxPending.items.length, 2, 'Two pending orders for RTX 4060 Ti collapse into 1 grouped row');
  assert.equal(rtxPending.filteredQty, 2);
  assert.equal(rtxPending.shortfall, 1);
  assert.equal(rtxPending.remainingToOrder, 1);
  assert.equal(rtxPending.isContestedShortfall, true);
  assert.equal(rtxPending.shouldShowBuyButton, true);
  assert.equal(rtxPending.actionState, 'buy');

  const ssdRow = rows.find((r) => r.partKey === 'kingston nv2 1tb')!;
  assert.equal(ssdRow.shortfall, 0);
  assert.equal(ssdRow.isFullyCovered, true);
  assert.equal(ssdRow.shouldShowBuyButton, false, 'Sufficient stock must hide Beli button');
  assert.equal(ssdRow.actionState, 'sufficient');

  const psuInCartRow = rows.find((r) => r.partKey === 'corsair rm750e')!;
  assert.equal(psuInCartRow.shortfall, 2);
  assert.equal(psuInCartRow.remainingToOrder, 0);
  assert.equal(psuInCartRow.shouldShowBuyButton, false, 'Shortage already 100% in Cart hides Beli button');
  assert.equal(psuInCartRow.actionState, 'in_cart');

  const rtxCompleted = rows.find((r) => r.partKey === 'nvidia rtx 4060 ti' && r.isCompleted)!;
  assert.equal(rtxCompleted.shouldShowBuyButton, false);
  assert.equal(rtxCompleted.actionState, 'completed');

  // Partial Cart for RTX 4060 Ti when shortfall is 2 (add 1 more RTX demand -> shortfall 2, cart 1 -> remaining 1)
  const extraNeed = {
    ...needs[0],
    id: 6,
    customerLabel: 'Order Test C',
  };
  const needsMore = [...needs, extraNeed];
  const partialCart = [
    ...cart,
    { id: 2, partId: 1, partName: 'NVIDIA RTX 4060 Ti', category: 'GPU', qty: 1, unitPrice: 400 },
  ];
  const aggPartial = computeAggregatePartShortfalls(needsMore, parts, partialCart, []);
  const rowsPartial = groupNeedsItems(needsMore, aggPartial, parts, []);
  const rtxPartial = rowsPartial.find((r) => r.partKey === 'nvidia rtx 4060 ti' && !r.isCompleted)!;
  assert.equal(rtxPartial.items.length, 3);
  assert.equal(rtxPartial.shortfall, 2);
  assert.equal(rtxPartial.inCartQty, 1);
  assert.equal(rtxPartial.remainingToOrder, 1);
  assert.equal(rtxPartial.shouldShowBuyButton, true, 'Partial cart still requires buying remaining shortfall');
  assert.equal(rtxPartial.actionState, 'buy');
});

test('Workshop Notes CRUD and sortAndFilterNotes enforce validation, pinning, completion, and filters', () => {
  let state = localUpdateSettings(resetLocalToFresh(), { currentDate: '2026-11-18' });
  assert.equal(state.notes.length, 0);

  // Validation: rejects when both title and content are blank
  assert.throws(
    () =>
      localAddNote(state, {
        date: '2026-11-18',
        title: '   ',
        content: '  ',
      }),
    /wajib diisi/i
  );

  // Auto-title fallback from content + default category fallback to 'umum'
  state = localAddNote(state, {
    date: '2026-11-18',
    title: '',
    content: 'Cek thermal paste stock untuk rakitan besok pagi',
    isPinned: false,
  });
  assert.equal(state.notes.length, 1);
  assert.equal(state.notes[0].category, 'umum');
  assert.ok(state.notes[0].title.startsWith('Cek thermal paste stock'));
  const firstNoteId = state.notes[0].id;

  // Add a pinned keuangan note and an older servis note
  state = localAddNote(state, {
    date: '2026-11-18',
    title: 'Evaluasi Harga Pajangan Etalase',
    content: 'Cek harga jual unit PC Workstation di etalase toko',
    category: 'keuangan',
    isPinned: true,
  });
  state = localAddNote(state, {
    date: '2026-11-17',
    title: 'Servis Laptop Budi',
    content: 'Konfirmasi harga penggantian keyboard',
    category: 'servis',
    isPinned: false,
  });

  // Sorting: active pinned first, then newer active, then done
  const sortedAll = sortAndFilterNotes(state.notes);
  assert.equal(sortedAll.length, 3);
  assert.equal(sortedAll[0].title, 'Evaluasi Harga Pajangan Etalase');
  assert.equal(sortedAll[1].id, firstNoteId);
  assert.equal(sortedAll[2].title, 'Servis Laptop Budi');

  // Search & category filter
  const filteredKeuangan = sortAndFilterNotes(state.notes, {
    category: 'keuangan',
    search: 'workstation',
  });
  assert.equal(filteredKeuangan.length, 1);
  assert.equal(filteredKeuangan[0].title, 'Evaluasi Harga Pajangan Etalase');

  // Mark first note as done -> moves to the bottom of active list
  state = localUpdateNote(state, firstNoteId, { isDone: true, isPinned: true });
  const activeOnly = sortAndFilterNotes(state.notes, { status: 'active' });
  const doneOnly = sortAndFilterNotes(state.notes, { status: 'done' });
  assert.equal(activeOnly.length, 2);
  assert.equal(doneOnly.length, 1);
  assert.equal(doneOnly[0].id, firstNoteId);

  const afterDoneSort = sortAndFilterNotes(state.notes);
  assert.equal(afterDoneSort[2].id, firstNoteId, 'Completed notes sort below active notes even when pinned');

  // Reopen & edit content/category
  state = localUpdateNote(state, firstNoteId, {
    isDone: false,
    title: 'Restock Thermal Paste',
    content: 'Beli Arctic MX-6 4g sebanyak 3 tube',
    category: 'belanja',
  });
  assert.equal(sortAndFilterNotes(state.notes, { status: 'active' }).length, 3);
  const edited = state.notes.find((n) => n.id === firstNoteId)!;
  assert.equal(edited.title, 'Restock Thermal Paste');
  assert.equal(edited.category, 'belanja');

  // Delete note
  state = localDeleteNote(state, firstNoteId);
  assert.equal(state.notes.length, 2);
  assert.equal(state.notes.some((n) => n.id === firstNoteId), false);
});

test('computeDailyRecap captures cash income, inflows/outflows, staggered shop display sales, weekend skips, Next Day deliveries, and urgent priorities', () => {
  // Friday 2022-10-14 -> next business day Monday 2022-10-17 (skips Sat 15 & Sun 16)
  let state = localUpdateSettings(resetLocalToFresh(), { currentDate: '2022-10-14' });

  // Seed modal awal, inventory part, and two shop display PCs listed on 2022-10-14 (only 1 auto-sells next working day)
  state = localCreateTransaction(state, {
    date: '2022-10-12',
    type: 'modal_awal',
    description: 'Modal Awal Bengkel',
    category: 'Modal',
    nominal: 20000,
  });
  state = localCreateTransaction(state, {
    date: '2022-10-12',
    type: 'pembelian_part',
    description: 'Beli SSD Awal',
    category: 'Storage',
    nominal: 500,
    partName: 'Samsung 980 1TB',
    partCategory: 'Storage',
    qty: 5,
    unitPrice: 100,
  });
  state = localCreateTransaction(state, {
    date: '2022-10-12',
    type: 'pembelian_pc_bekas',
    description: 'Beli PC Kantor Bekas',
    category: 'PC Bekas',
    nominal: 800,
    usedPcName: 'PC Kantor Etalase',
  });
  const usedPcId = state.usedPcs[0].id;
  state = localUpdateUsedPc(state, usedPcId, { status: 'ready' });
  state = {
    ...state,
    usedPcs: state.usedPcs.map((u) => (u.id === usedPcId ? { ...u, status: 'listed' } : u)),
    shopListings: [
      {
        id: 1,
        sourceType: 'rekondisi',
        name: 'PC Kantor Etalase',
        partsSummary: 'Unit rekondisi siap pajang',
        costBasis: 800,
        listingPrice: 1500,
        listedDate: '2022-10-14',
        usedPcId,
        status: 'listed',
        saleDate: null,
        saleTxId: null,
      },
    ],
  };

  // Activity on 2022-10-14:
  // 1) Pendapatan jasa ($200 cash)
  state = localCreateTransaction(state, {
    date: '2022-10-14',
    type: 'pendapatan_jasa',
    description: 'Servis Upgrade & Cleaning',
    category: 'Servis',
    nominal: 200,
    isPaid: true,
  });
  // 2) Penjualan rakitan tunai ($3000 cash)
  state = localCreateTransaction(state, {
    date: '2022-10-14',
    type: 'penjualan_rakitan',
    description: 'PC Editing Tunai',
    category: 'Rakitan',
    nominal: 3000,
    isPaid: true,
  });
  // 3) Penjualan part cash ($120)
  state = localCreateTransaction(state, {
    date: '2022-10-14',
    type: 'penjualan_part',
    description: 'Jual SSD 1 unit',
    category: 'Storage',
    nominal: 120,
    partName: 'Samsung 980 1TB',
    partCategory: 'Storage',
    qty: 1,
    unitPrice: 120,
  });
  // 4) Pembelian peralatan ($400) + biaya ongkir ($15)
  state = localCreateTransaction(state, {
    date: '2022-10-14',
    type: 'pembelian_peralatan',
    description: 'Beli Thermal Camera',
    category: 'Peralatan',
    nominal: 400,
  });
  state = localCreateTransaction(state, {
    date: '2022-10-14',
    type: 'biaya_ongkir',
    description: 'Ongkir Same Day',
    category: 'Ongkir',
    nominal: 15,
  });

  // 5) Checkout a Next Day part delivery on 2022-10-14 (arrives Monday 2022-10-17)
  const ssdPart = state.parts.find((p) => p.name === 'Samsung 980 1TB')!;
  state = localAddToCart(state, {
    partId: ssdPart.id,
    partName: ssdPart.name,
    category: ssdPart.category,
    qty: 2,
    unitPrice: 100,
  });
  state = localCheckoutCart(state, { standard: 'next_day', watercool: 'next_day' }, '2022-10-14');

  // 6) Service order due on 2022-10-17 (next working day -> H-0 / today on nextDate)
  state = localCreateServiceOrder(state, {
    orderDate: '2022-10-14',
    deadlineDate: '2022-10-17',
    customerName: 'Pak Hendra',
    serviceCategory: 'Servis',
    jobDescription: 'Ganti PSU',
  });
  const hendraOrder = state.serviceOrders[0];

  // 7) Short part need that causes shortage (needs 10 units, current stock after arrival will be 4 + 2 = 6 -> shortage 4)
  state = localAddNeedsItem(state, {
    category: 'Storage',
    partName: 'Samsung 980 1TB',
    qty: 10,
    buyPrice: 100,
    jobType: 'servis',
    orderId: hendraOrder.id,
    customerLabel: 'Pak Hendra',
  });

  // 8) Active pinned note
  state = localAddNote(state, {
    date: '2022-10-14',
    title: 'Konfirmasi PSU Pak Hendra',
    content: 'Kabari estimasi selesai Senin pagi',
    category: 'servis',
    isPinned: true,
  });

  // Same-day preview before advancing
  const previewRecap = computeDailyRecap(state, state, '2022-10-14', '2022-10-14');
  assert.equal(previewRecap.isTransition, false);
  assert.equal(previewRecap.arrivedDeliveries.length, 0);
  assert.equal(previewRecap.inTransitRemainingCount, 1);
  assert.equal(previewRecap.shopDisplay.activeCount, 1);
  assert.equal(previewRecap.shopDisplay.listedClosedDateCount, 1);

  // Advance day from Friday 2022-10-14 -> Monday 2022-10-17
  const prevState = state;
  const nextState = localAdvanceDay(prevState);
  assert.equal(prevState.settings.currentDate, '2022-10-14');
  assert.equal(nextState.settings.currentDate, '2022-10-17');

  const recap = computeDailyRecap(
    prevState,
    nextState,
    prevState.settings.currentDate,
    nextState.settings.currentDate
  );
  assert.equal(recap.isTransition, true);
  assert.deepEqual(recap.skippedWeekendDates, ['2022-10-15', '2022-10-16']);

  // Income & cash inflows on closedDate (2022-10-14):
  // Cash inflows: Jasa (200) + Rakitan Tunai (3000) + Penjualan Part (120) = 3320
  assert.equal(recap.pendapatanJasa.amount, 200);
  assert.equal(recap.penjualanRakitan.count, 1);
  assert.equal(recap.penjualanRakitan.amount, 3000);
  assert.equal(recap.penjualanPart.amount, 120);
  assert.equal(recap.totalKasMasukClosedDate, 3320);

  // Cash outflows on closedDate: peralatan (400) + ongkir (15) = 415
  assert.equal(recap.pembelianPartClosedDate.amount, 0);
  assert.equal(recap.pembelianPeralatan.amount, 400);
  assert.equal(recap.biayaOngkir.amount, 15);
  assert.equal(recap.totalKasKeluarClosedDate, 415);
  assert.equal(recap.netArusKasClosedDate, 3320 - 415);

  // Arrived Next Day delivery settled during advanceDay
  assert.equal(recap.arrivedDeliveries.length, 1);
  assert.equal(recap.arrivedDeliveriesTotalUnits, 2);
  assert.equal(recap.arrivedDeliveriesTotalCost, 200);
  assert.equal(recap.inTransitRemainingCount, 0);

  // Unsold displayed PC remains listed in Etalase Toko when advancing day (not forced auto-sold)
  assert.equal(recap.shopDisplay.newlySoldItems.length, 0);
  assert.equal(recap.shopDisplay.activeCount, 1);

  // Record displayed PC sold on Monday 2022-10-17 -> Pendapatan Dagang & Kas increase by $1500
  const soldState = localSellShopListing(nextState, 1, { date: '2022-10-17' });
  const recapAfterSale = computeDailyRecap(
    nextState,
    soldState,
    '2022-10-17',
    '2022-10-17'
  );
  assert.equal(recapAfterSale.shopDisplay.activeCount, 0);
  assert.equal(recapAfterSale.penjualanPcBekas.amount, 1500);

  // Urgent deadline evaluated relative to nextDate (2022-10-17)
  assert.equal(recap.urgentOrders.length, 1);
  assert.equal(recap.urgentOrders[0].deadlineStatus.urgency, 'today');

  // Shortfall after arrived stock (stock 6 vs demand 10 -> shortfall 4)
  assert.equal(recap.shortParts.shortPartsCount, 1);
  assert.equal(recap.shortParts.totalShortfallUnits, 4);

  // Active notes & balanced Neraca
  assert.equal(recap.activeNotes.totalActiveCount, 1);
  assert.equal(recap.activeNotes.pinnedCount, 1);
  assert.equal(recap.endingBalance.isBalanced, true);
});

test('Manual penjualan_part (jual_manual) sells non-inventory broken parts without touching Persediaan or HPP', () => {
  const demo = createDemoWorkshopState('2026-11-18');
  const startBs = computeBalanceSheet(demo.transactions);
  const startIs = computeIncomeStatement(demo.transactions);
  const existingPart = demo.parts[0];
  const prevExistingStock = existingPart.stock;

  // 1) Sell a completely new manual part not in Master Part
  const afterNewManualSell = localCreateTransaction(demo, {
    date: '2026-11-18',
    type: 'penjualan_part',
    description: 'Jual Part Bekas/Manual: GTX 1050 Ti Bekas Copotan (1x)',
    category: 'Part Bekas',
    nominal: 45,
    partId: null,
    partName: 'GTX 1050 Ti Bekas Copotan',
    partCategory: 'Part Bekas',
    qty: 1,
    unitPrice: 0,
    usageContext: 'jual_manual',
  });

  assert.equal(
    afterNewManualSell.parts.some((p) => p.name === 'GTX 1050 Ti Bekas Copotan'),
    false,
    'Manual part sale must NOT add the broken part to Master Part / Persediaan'
  );
  const manualTx1 = afterNewManualSell.transactions[0];
  assert.equal(manualTx1.type, 'penjualan_part');
  assert.equal(manualTx1.usageContext, 'jual_manual');
  assert.equal(manualTx1.partId, null);
  assert.equal(manualTx1.unitPrice, 0);

  const bs1 = computeBalanceSheet(afterNewManualSell.transactions);
  const is1 = computeIncomeStatement(afterNewManualSell.transactions);
  assert.equal(bs1.kas, startBs.kas + 45);
  assert.equal(bs1.persediaanTotal, startBs.persediaanTotal);
  assert.equal(is1.pendapatanLain, startIs.pendapatanLain + 45);
  assert.equal(is1.hpp, startIs.hpp);
  assert.equal(bs1.isBalanced, true);

  // 2) Manual sale with same name as an existing Master Part (e.g., customer's broken part) must STILL not deduct warehouse stock
  const afterCollidingManualSell = localCreateTransaction(afterNewManualSell, {
    date: '2026-11-18',
    type: 'penjualan_part',
    description: `Jual Part Bekas/Manual: ${existingPart.name} (2x)`,
    category: existingPart.category,
    nominal: 30,
    partId: null,
    partName: existingPart.name,
    partCategory: existingPart.category,
    qty: 2,
    unitPrice: 0,
    usageContext: 'jual_manual',
  });

  assert.equal(
    afterCollidingManualSell.parts.find((p) => p.id === existingPart.id)?.stock,
    prevExistingStock,
    'Explicit jual_manual must not deduct stock even if name matches an existing Master Part'
  );
  assert.equal(
    recomputePartStockFromTransactions(
      existingPart.id,
      existingPart.name,
      afterCollidingManualSell.transactions
    ),
    prevExistingStock,
    'recomputePartStockFromTransactions must ignore jual_manual transactions'
  );
  const mvBefore = computePartMovements(
    demo.parts,
    demo.transactions,
    demo.settings,
    '2026-11-18'
  );
  const mvAfter = computePartMovements(
    afterCollidingManualSell.parts,
    afterCollidingManualSell.transactions,
    afterCollidingManualSell.settings,
    '2026-11-18'
  );
  assert.equal(
    mvAfter.find((m) => m.partId === existingPart.id)?.outCount,
    mvBefore.find((m) => m.partId === existingPart.id)?.outCount,
    'computePartMovements must ignore jual_manual transactions'
  );

  // 3) Selling from Persediaan stock still deducts stock & records HPP
  if (prevExistingStock >= 1) {
    const afterStockSell = localCreateTransaction(afterCollidingManualSell, {
      date: '2026-11-18',
      type: 'penjualan_part',
      description: `Jual ${existingPart.name} (1x)`,
      category: existingPart.category,
      nominal: existingPart.buyPrice + 25,
      partId: existingPart.id,
      partName: existingPart.name,
      partCategory: existingPart.category,
      qty: 1,
      unitPrice: existingPart.buyPrice,
      usageContext: 'jual',
    });
    assert.equal(
      afterStockSell.parts.find((p) => p.id === existingPart.id)?.stock,
      prevExistingStock - 1
    );
    const bs3 = computeBalanceSheet(afterStockSell.transactions);
    const is3 = computeIncomeStatement(afterStockSell.transactions);
    assert.equal(is3.hpp, startIs.hpp + existingPart.buyPrice);
    assert.equal(bs3.isBalanced, true);
  }
});

test('Master Part rename via localUpsertPart prevents duplicates and propagates across transactions, needs, cart, recipes, and pending deliveries', () => {
  let state = createDemoWorkshopState('2026-11-18');
  const target = state.parts[0];
  const other = state.parts[1];
  const oldName = target.name;
  const renamedName = `${oldName} Rev.2`;

  // Seed a need item, cart item, and next-day pending delivery referencing oldName
  state = localAddNeedsItem(state, {
    category: target.category,
    partName: oldName,
    qty: 1,
    buyPrice: target.buyPrice,
  });
  state = localAddToCart(state, {
    partId: target.id,
    partName: oldName,
    category: target.category,
    qty: 1,
    unitPrice: target.buyPrice,
  });
  // Also add a manual salvage sale with the same oldName to verify it is NOT overwritten
  state = localCreateTransaction(state, {
    date: '2026-11-18',
    type: 'penjualan_part',
    description: `Jual Part Bekas/Manual: ${oldName} (1x)`,
    category: 'Part Bekas',
    nominal: 20,
    partId: null,
    partName: oldName,
    partCategory: 'Part Bekas',
    qty: 1,
    unitPrice: 0,
    usageContext: 'jual_manual',
  });
  const manualTxId = state.transactions[0].id;

  // Reject empty or duplicate name (case-insensitive)
  assert.throws(
    () =>
      localUpsertPart(state, {
        id: target.id,
        name: '   ',
        category: target.category,
        buyPrice: target.buyPrice,
      }),
    /wajib diisi/i
  );
  assert.throws(
    () =>
      localUpsertPart(state, {
        id: target.id,
        name: other.name.toLowerCase(),
        category: target.category,
        buyPrice: target.buyPrice,
      }),
    /sudah digunakan/i
  );

  // Rename + adjust price
  const updated = localUpsertPart(state, {
    id: target.id,
    name: renamedName,
    category: target.category,
    buyPrice: target.buyPrice + 10,
  });

  assert.equal(updated.parts.find((p) => p.id === target.id)?.name, renamedName);
  assert.ok(
    updated.transactions.some((tx) => tx.partId === target.id && tx.partName === renamedName),
    'Linked transactions must reflect renamed Master Part'
  );
  assert.equal(
    updated.transactions.find((tx) => tx.id === manualTxId)?.partName,
    oldName,
    'Unrelated jual_manual transactions must preserve their manual name'
  );
  assert.ok(
    updated.needsItems.some((n) => n.partName === renamedName),
    'Needs items must reflect renamed Master Part'
  );
  assert.ok(
    updated.cartItems.some((c) => c.partId === target.id && c.partName === renamedName),
    'Cart items must reflect renamed Master Part'
  );
  assert.equal(
    recomputePartStockFromTransactions(target.id, renamedName, updated.transactions),
    target.stock
  );
  assert.equal(computeBalanceSheet(updated.transactions).isBalanced, true);
});

test('Order Pelanggan requires 1 working day shipping delay including Friday-to-Monday weekend skip', () => {
  // Tuesday 2022-10-11 -> ready Wednesday 2022-10-12
  const tue = getOrderWorkReadiness('2022-10-11', '2022-10-11');
  assert.equal(tue.earliestWorkDate, '2022-10-12');
  assert.equal(tue.canStartWork, false);
  assert.equal(tue.isWaitingDelivery, true);

  const wed = getOrderWorkReadiness('2022-10-11', '2022-10-12');
  assert.equal(wed.canStartWork, true);
  assert.equal(wed.isWaitingDelivery, false);

  // Friday 2022-10-14 -> skips Sat/Sun -> ready Monday 2022-10-17
  let state = createDemoWorkshopState('2022-10-14');
  state = localCreateServiceOrder(state, {
    orderDate: '2022-10-14',
    customerName: 'Order Jumat Test',
    serviceCategory: 'Perbaikan Part',
    jobDescription: 'Cek GPU',
  });
  const fridayOrder = state.serviceOrders.find((o) => o.customerName === 'Order Jumat Test')!;
  const friCheck = getOrderWorkReadiness(fridayOrder.orderDate, '2022-10-14');
  assert.equal(friCheck.earliestWorkDate, '2022-10-17');
  assert.equal(friCheck.canStartWork, false);

  assert.throws(
    () => localUpdateServiceOrder(state, fridayOrder.id, { status: 'in_progress' }),
    /Sen, 17 Okt 2022/i
  );

  const mondayState = localAdvanceDay(state, 1);
  assert.equal(mondayState.settings.currentDate, '2022-10-17');
  const started = localUpdateServiceOrder(mondayState, fridayOrder.id, { status: 'in_progress' });
  assert.equal(started.serviceOrders.find((o) => o.id === fridayOrder.id)?.status, 'in_progress');
});

test('computeDashboardVisualMetrics returns 7-day trend curves, readiness ratios, and sorted top categories', () => {
  const currentDate = '2026-11-18';
  const state = createDemoWorkshopState(currentDate);
  const metrics = computeDashboardVisualMetrics(state, currentDate);
  const bs = computeBalanceSheet(state.transactions, currentDate);

  assert.equal(metrics.dates7d.length, 7);
  assert.equal(metrics.dates7d[6], currentDate);
  assert.equal(metrics.cashTrend7d.length, 7);
  assert.equal(metrics.inventoryTrend7d.length, 7);
  assert.equal(metrics.netProfitTrend7d.length, 7);

  assert.equal(metrics.cashTrend7d[6], bs.kas);
  assert.equal(metrics.inventoryTrend7d[6], bs.persediaanTotal);

  assert.ok(metrics.partCoveragePct >= 0 && metrics.partCoveragePct <= 100);
  assert.ok(metrics.orderReadinessPct >= 0 && metrics.orderReadinessPct <= 100);
  assert.ok(metrics.topPartCategories.length > 0 && metrics.topPartCategories.length <= 5);
  for (let i = 1; i < metrics.topPartCategories.length; i++) {
    assert.ok(
      metrics.topPartCategories[i - 1].value >= metrics.topPartCategories[i].value,
      'Top categories must be sorted descending by value'
    );
  }
});

test('localDuplicateBuildBatch clones active PC builds cleanly into fresh pending batches', () => {
  let state = createDemoWorkshopState('2026-11-18');
  const recipe = state.recipes[0];
  state = localInstantiateRecipe(state, recipe.id, 'Order Sumber Rakit');

  const sourceItems = state.needsItems.filter((n) => n.customerLabel === 'Order Sumber Rakit');
  assert.ok(sourceItems.length > 0);

  // Mark one item in source batch as completed if stock allows
  const firstCandidate = sourceItems.find((it) => {
    const p = state.parts.find(
      (part) => part.name.trim().toLowerCase() === it.partName.trim().toLowerCase()
    );
    return p && p.stock >= it.qty;
  });
  if (firstCandidate) {
    state = localFulfillNeedsItem(state, firstCandidate.id, 'use_stock', undefined, '2026-11-18', 'rakit');
  }

  const refreshedSource = state.needsItems.filter(
    (n) => n.customerLabel === 'Order Sumber Rakit'
  );
  const duplicated = localDuplicateBuildBatch(state, {
    customerLabel: 'Order Salinan Batch',
    copies: 2,
    sourceItems: refreshedSource.map((it) => ({
      category: it.category,
      partName: it.partName,
      qty: it.qty,
      buyPrice: it.buyPrice,
      recipeId: it.recipeId ?? null,
      recipeName: it.recipeName ?? null,
    })),
  });

  const copy1 = duplicated.needsItems.filter((n) => n.customerLabel === 'Order Salinan Batch #1');
  const copy2 = duplicated.needsItems.filter((n) => n.customerLabel === 'Order Salinan Batch #2');
  assert.equal(copy1.length, refreshedSource.length);
  assert.equal(copy2.length, refreshedSource.length);
  assert.notEqual(copy1[0].batchId, copy2[0].batchId);
  assert.ok(copy1.every((n) => n.status === 'pending' && n.action === 'pending' && n.jobType === 'rakit'));
  assert.ok(copy2.every((n) => n.status === 'pending' && n.action === 'pending' && n.jobType === 'rakit'));

  if (firstCandidate) {
    assert.equal(
      duplicated.needsItems.find((n) => n.id === firstCandidate.id)?.status,
      'completed',
      'Original source item status must stay intact'
    );
  }
  assert.equal(computeBalanceSheet(duplicated.transactions).isBalanced, true);
});

test('Multi-unit penjualan_part accurately records total units, stock, HPP, Daily Recap, and Profitability', () => {
  const date = '2026-11-18';
  let state = createDemoWorkshopState(date);
  const stockPart = state.parts.find((p) => p.stock >= 3)!;
  const startStock = stockPart.stock;
  const startBs = computeBalanceSheet(state.transactions);
  const beforeRecap = computeDailyRecap(state, state, date, date);
  const beforeProf = computeRevenueProfitability(state.transactions, date, date);
  const beforePartRow = beforeProf.rows.find((r) => r.key === 'part_eceran')!;

  // Sell 3 units from stock + 2 manual units in separate lines
  state = localCreateTransaction(state, {
    date,
    type: 'penjualan_part',
    description: `Jual ${stockPart.name} (3x)`,
    category: stockPart.category,
    nominal: (stockPart.buyPrice + 25) * 3,
    partId: stockPart.id,
    partName: stockPart.name,
    partCategory: stockPart.category,
    qty: 3,
    unitPrice: stockPart.buyPrice,
    usageContext: 'jual',
  });
  state = localCreateTransaction(state, {
    date,
    type: 'penjualan_part',
    description: 'Jual Part Bekas/Manual: PSU Copotan (2x)',
    category: 'Part Bekas',
    nominal: 90,
    partId: null,
    partName: 'PSU Copotan',
    partCategory: 'Part Bekas',
    qty: 2,
    unitPrice: 0,
    usageContext: 'jual_manual',
  });

  const soldPartAfter = state.parts.find((p) => p.id === stockPart.id)!;
  assert.equal(soldPartAfter.stock, startStock - 3);

  const recap = computeDailyRecap(state, state, date, date);
  assert.equal(recap.penjualanPart.count, beforeRecap.penjualanPart.count + 2);
  assert.equal(recap.penjualanPart.units, beforeRecap.penjualanPart.units + 5);
  assert.equal(
    recap.penjualanPart.amount,
    beforeRecap.penjualanPart.amount + (stockPart.buyPrice + 25) * 3 + 90
  );
  assert.equal(
    recap.pemakaianPartClosedDate.units,
    beforeRecap.pemakaianPartClosedDate.units + 3
  );

  const prof = computeRevenueProfitability(state.transactions, date, date);
  const partRow = prof.rows.find((r) => r.key === 'part_eceran')!;
  assert.equal(partRow.transactionCount, beforePartRow.transactionCount + 2);
  assert.equal(partRow.unitsCount, (beforePartRow.unitsCount ?? 0) + 5);
  assert.equal(
    partRow.pendapatan,
    beforePartRow.pendapatan + (stockPart.buyPrice + 25) * 3 + 90
  );
  assert.equal(partRow.hpp, beforePartRow.hpp + stockPart.buyPrice * 3);

  const endBs = computeBalanceSheet(state.transactions);
  assert.equal(endBs.kas, startBs.kas + (stockPart.buyPrice + 25) * 3 + 90);
  assert.equal(endBs.isBalanced, true);
});

test('computeMovementPurchaseRecommendation scales order qty by independent daily velocity and guards 1-day new observations', () => {
  const fastMove = computeMovementPurchaseRecommendation({
    movement: {
      partId: 1,
      partName: 'Pasta Thermal',
      category: 'Cooling',
      stock: 1,
      buyPrice: 20,
      inventoryValue: 20,
      outCount: 6,
      activeDays: 4,
      outQty30d: 12,
      weightedDailyRate: 2.0,
      relativeScore: 92,
      windowDays: 30,
      status: 'Fast Moving',
      lastUsedDate: '2026-11-18',
    },
    currentStock: 1,
    totalNeededQty: 2,
    remainingToOrder: 1,
    mode: 'needs',
  });
  const medMove = computeMovementPurchaseRecommendation({
    movement: {
      partId: 2,
      partName: 'RAM 16GB',
      category: 'RAM',
      stock: 1,
      buyPrice: 80,
      inventoryValue: 80,
      outCount: 3,
      activeDays: 3,
      outQty30d: 3,
      weightedDailyRate: 0.6,
      relativeScore: 55,
      windowDays: 30,
      status: 'Medium Moving',
      lastUsedDate: '2026-11-18',
    },
    currentStock: 1,
    totalNeededQty: 2,
    remainingToOrder: 1,
    mode: 'needs',
  });
  const newOneDayBurst = computeMovementPurchaseRecommendation({
    movement: {
      partId: 3,
      partName: 'GPU Burst 1-Day',
      category: 'GPU',
      stock: 0,
      buyPrice: 500,
      inventoryValue: 0,
      outCount: 1,
      activeDays: 1,
      outQty30d: 8,
      weightedDailyRate: 0.8,
      isNewObservation: true,
      relativeScore: 22,
      windowDays: 30,
      status: 'Slow Moving',
      lastUsedDate: '2026-11-18',
    },
    currentStock: 0,
    totalNeededQty: 1,
    remainingToOrder: 1,
    mode: 'needs',
  });
  const brandNew = computeMovementPurchaseRecommendation({
    movement: undefined,
    currentStock: 0,
    totalNeededQty: 2,
    remainingToOrder: 2,
    mode: 'needs',
  });

  // Fast Moving with dailyRate=2.0 -> bufferStock = ceil(2*3) = 6; +1 baseline = 7
  assert.equal(fastMove.bufferStock, 6);
  assert.equal(fastMove.recommendedQty, 7);
  // Medium Moving with dailyRate=0.6 -> bufferStock = max(2, ceil(0.6*1.5)=1, ceil(0.6*2)=2) = 2; +1 = 3
  assert.equal(medMove.bufferStock, 2);
  assert.equal(medMove.recommendedQty, 3);
  // 1-day burst MUST have bufferStock=0 so it buys exact needed qty (1)
  assert.equal(newOneDayBurst.bufferStock, 0);
  assert.equal(newOneDayBurst.recommendedQty, 1);
  assert.equal(brandNew.bufferStock, 0);
  assert.equal(brandNew.recommendedQty, 2);

  // Restock mode scales cycle target (5 work days + safety) without arbitrary caps
  const highVolumeMovement = {
    partId: 4,
    partName: 'Kipas Case 120mm',
    category: 'Cooling',
    stock: 2,
    buyPrice: 15,
    inventoryValue: 30,
    outCount: 5,
    activeDays: 5,
    outQty30d: 25,
    weightedDailyRate: 4.0,
    relativeScore: 98,
    windowDays: 30,
    status: 'Fast Moving' as const,
    lastUsedDate: '2026-11-18',
  };
  const uncappedRestock = computeMovementPurchaseRecommendation({
    movement: highVolumeMovement,
    currentStock: 2,
    mode: 'restock',
  });
  // target = ceil(4*5) + ceil(4*2) = 20 + 8 = 28; minus current stock 2 = 26
  assert.equal(uncappedRestock.recommendedQty, 26);
  assert.equal(uncappedRestock.recommendedDelivery, 'next_day');
});

test('Poin 1: computeLowStockRestockAlerts triggers Next-Day reorder points, pending order shortfalls, and excludes cart & in-transit', () => {
  const parts: PartRecord[] = [
    { id: 1, name: 'Thermal Paste Pro', category: 'Thermal Paste', buyPrice: 15, stock: 2 },
    { id: 2, name: 'SSD NVMe 1TB', category: 'M.2 Storage', buyPrice: 90, stock: 2 },
    { id: 3, name: 'PSU Gold 750W', category: 'PSU', buyPrice: 120, stock: 0 },
  ];

  // Thermal Paste Pro: 5 active days (2026-11-13..17), 10 units -> dailyRate = 10/5 = 2.0/day -> Fast Moving
  // SSD NVMe 1TB: 3 active days (2026-11-13,15,17), 3 units -> dailyRate = 3/5 = 0.6/day (outCount=3 < 5? Wait activeDays=3 & weightedDailyRate=0.6! Let's make 2 days 2 units so Medium Moving: dailyRate = 0.4/day)
  // PSU Gold 750W: 1 tx on 1 day -> Slow Moving / Baru Aktif
  const transactions: TransactionRecord[] = [
    ...['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17'].map((dt, i) => ({
      id: 100 + i,
      date: dt,
      type: 'penjualan_part' as const,
      category: 'Thermal Paste',
      partName: 'Thermal Paste Pro',
      qty: 2,
      nominal: 40,
      isPaid: true,
      description: 'Jual paste',
    })),
    ...['2026-11-13', '2026-11-16'].map((dt, i) => ({
      id: 200 + i,
      date: dt,
      type: 'penjualan_part' as const,
      category: 'M.2 Storage',
      partName: 'SSD NVMe 1TB',
      qty: 1,
      nominal: 110,
      isPaid: true,
      description: 'Jual SSD',
    })),
    {
      id: 300,
      date: '2026-11-12',
      type: 'penjualan_part',
      category: 'PSU',
      partName: 'PSU Gold 750W',
      qty: 3,
      nominal: 450,
      isPaid: true,
      description: 'Jual PSU',
    },
  ];

  const baseAlerts = computeLowStockRestockAlerts({
    parts,
    transactions,
    settings: { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    referenceDate: '2026-11-18',
    cartItems: [],
    pendingDeliveries: [],
  });

  // Slow Moving PSU (even with stock=0) must NOT trigger speculative alert without pendingNeeds
  assert.equal(baseAlerts.length, 2);
  // Thermal Paste Pro still has stock=2 (>0) -> recommends proactive Next-Day Free Shipping!
  const pasteAlert = baseAlerts.find((a) => a.partName === 'Thermal Paste Pro')!;
  assert.equal(pasteAlert.movementStatus, 'Fast Moving');
  assert.equal(pasteAlert.recommendedDelivery, 'next_day');
  assert.equal(pasteAlert.daysOfStock, 1.0);
  // Fast dailyRate=2.0 -> safety=4, cycle5d target=10+4=14; minus stock 2 = 12
  assert.equal(pasteAlert.targetStock, 14);
  assert.equal(pasteAlert.recommendedQty, 12);

  const ssdAlert = baseAlerts.find((a) => a.partName === 'SSD NVMe 1TB')!;
  assert.equal(ssdAlert.movementStatus, 'Medium Moving');
  assert.equal(ssdAlert.recommendedDelivery, 'next_day');

  // If PSU Gold 750W has an active pending need on 0 stock, it surfaces with recommendedDelivery='same_day'
  const withPendingOrderNeed = computeLowStockRestockAlerts({
    parts,
    transactions,
    settings: { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    referenceDate: '2026-11-18',
    cartItems: [],
    pendingDeliveries: [],
    needsItems: [
      {
        id: 1,
        category: 'PSU',
        partName: 'PSU Gold 750W',
        qty: 1,
        action: 'buy',
        buyPrice: 120,
        status: 'pending',
        customerLabel: 'Pesanan #1',
      },
    ],
  });
  const psuNeedAlert = withPendingOrderNeed.find((a) => a.partName === 'PSU Gold 750W')!;
  assert.ok(psuNeedAlert);
  assert.equal(psuNeedAlert.recommendedDelivery, 'same_day');
  assert.equal(psuNeedAlert.recommendedQty, 1);

  // Adding items to cart and in-transit deliveries reduces recommendedQty and clears alerts once > reorderPoint
  const coveredAlerts = computeLowStockRestockAlerts({
    parts,
    transactions,
    settings: { fastMovingMin: 5, mediumMovingMin: 2, movementWindowDays: 30 },
    referenceDate: '2026-11-18',
    cartItems: [
      {
        id: 1,
        partId: 1,
        partName: 'Thermal Paste Pro',
        category: 'Thermal Paste',
        qty: 3,
        unitPrice: 15,
      },
      {
        id: 2,
        partId: 2,
        partName: 'SSD NVMe 1TB',
        category: 'M.2 Storage',
        qty: 3,
        unitPrice: 90,
      },
    ],
    pendingDeliveries: [
      {
        id: 1,
        orderDate: '2026-11-18',
        arrivalDate: '2026-11-19',
        deliveryType: 'next_day',
        status: 'in_transit',
        shippingFee: 0,
        items: [
          {
            partId: 1,
            partName: 'Thermal Paste Pro',
            category: 'Thermal Paste',
            qty: 2,
            unitPrice: 15,
          },
        ],
      },
    ],
  });

  // SSD stock(2)+cart(3)=5 >= target(4), clears alert. Paste stock(2)+cart(3)+transit(2)=7 > reorderPoint(6), clears too!
  assert.equal(coveredAlerts.length, 0);
});

test('Poin 4: computeOrderBudgetStatus tracks safe, near, over, and none statuses', () => {
  const parts: PartRecord[] = [
    { id: 1, name: 'RTX 4070', category: 'GPU', buyPrice: 550, stock: 1 },
    { id: 2, name: 'RAM 32GB', category: 'RAM', buyPrice: 100, stock: 2 },
  ];

  const baseOrder: ServiceOrderRecord = {
    id: 10,
    customerName: 'Budi',
    serviceCategory: 'Upgrade PC',
    jobDescription: 'Upgrade GPU + RAM',
    orderDate: '2026-11-18',
    status: 'in_progress',
    maxBudget: 1000,
    target3dMark: 15000,
    tasks: [],
  };

  const needs: NeedsItemRecord[] = [
    {
      id: 1,
      orderId: 10,
      partName: 'RTX 4070',
      category: 'GPU',
      qty: 1,
      buyPrice: 550,
      action: 'use_stock',
      status: 'completed',
    },
    {
      id: 2,
      orderId: 10,
      partName: 'RAM 32GB',
      category: 'RAM',
      qty: 1,
      buyPrice: 100,
      action: 'pending',
      status: 'pending',
    },
  ];

  const safeSummary = computeOrderBudgetStatus({ order: baseOrder, linkedNeeds: needs, parts });
  assert.equal(safeSummary.usedCost, 550);
  assert.equal(safeSummary.pendingCost, 100);
  assert.equal(safeSummary.totalEstimatedCost, 650);
  assert.equal(safeSummary.remainingBudget, 350);
  assert.equal(safeSummary.usedPct, 65);
  assert.equal(safeSummary.status, 'safe');

  const nearSummary = computeOrderBudgetStatus({
    order: { ...baseOrder, maxBudget: 700 },
    linkedNeeds: needs,
    parts,
  });
  assert.equal(nearSummary.usedPct, 93);
  assert.equal(nearSummary.status, 'near');

  const overSummary = computeOrderBudgetStatus({
    order: { ...baseOrder, maxBudget: 600 },
    linkedNeeds: needs,
    parts,
  });
  assert.equal(overSummary.remainingBudget, -50);
  assert.equal(overSummary.status, 'over');

  const noneSummary = computeOrderBudgetStatus({
    order: { ...baseOrder, maxBudget: null },
    linkedNeeds: needs,
    parts,
  });
  assert.equal(noneSummary.maxBudget, null);
  assert.equal(noneSummary.status, 'none');
  assert.equal(noneSummary.totalEstimatedCost, 650);
});

test('Poin 4: localCreateServiceOrder and localUpdateServiceOrder persist maxBudget, target3dMark, and tasks', () => {
  const initial = resetLocalToFresh();
  const afterCreate = localCreateServiceOrder(initial, {
    customerName: 'Raka',
    serviceCategory: 'Rakit PC Baru',
    jobDescription: 'Build Gaming + OC',
    orderDate: '2026-11-18',
    deadlineDate: '2026-11-20',
    maxBudget: 1250,
    target3dMark: 18500,
    tasks: [
      { id: 't1', label: 'Pasang / Ganti Part', done: false },
      { id: 't2', label: '3DMark Benchmark', done: true },
      { id: 't3', label: '  ', done: false }, // blank labels filtered out
    ],
  });

  const savedOrder = afterCreate.serviceOrders.find((o) => o.customerName === 'Raka');
  assert.ok(savedOrder);
  assert.equal(savedOrder.maxBudget, 1250);
  assert.equal(savedOrder.target3dMark, 18500);
  assert.equal(savedOrder.tasks?.length, 2);
  assert.equal(savedOrder.tasks?.[0].label, 'Pasang / Ganti Part');
  assert.equal(savedOrder.tasks?.[0].done, false);
  assert.equal(savedOrder.tasks?.[1].done, true);

  const updated = localUpdateServiceOrder(afterCreate, savedOrder.id, {
    maxBudget: 1400,
    target3dMark: null,
    tasks: [
      { id: 't1', label: 'Pasang / Ganti Part', done: true },
      { id: 't2', label: '3DMark Benchmark', done: true },
    ],
  });

  const editedOrder = updated.serviceOrders.find((o) => o.id === savedOrder.id);
  assert.ok(editedOrder);
  assert.equal(editedOrder.maxBudget, 1400);
  assert.equal(editedOrder.target3dMark, null);
  assert.equal(editedOrder.tasks?.every((t) => t.done), true);

  // Deleting a saved checklist item shrinks persisted tasks
  const afterTaskDelete = localUpdateServiceOrder(updated, savedOrder.id, {
    tasks: (editedOrder.tasks || []).filter((t) => t.id !== 't1'),
  });
  const shrunkOrder = afterTaskDelete.serviceOrders.find((o) => o.id === savedOrder.id);
  assert.equal(shrunkOrder?.tasks?.length, 1);
  assert.equal(shrunkOrder?.tasks?.[0].id, 't2');
});

test('Order creation without jobDescription completes cleanly and supports category/checklist preset deletion', () => {
  const initial = resetLocalToFresh();

  // Create order with omitted jobDescription & checklist tasks
  const afterOrder = localCreateServiceOrder(initial, {
    customerName: 'Budi',
    serviceCategory: 'Pembersihan',
    orderDate: '2022-10-11',
    tasks: [
      { id: 'c1', label: 'Thermal Paste', done: true },
      { id: 'c2', label: 'Bersihkan Debu / Virus', done: true },
    ],
  });
  const created = afterOrder.serviceOrders.find((o) => o.customerName === 'Budi');
  assert.ok(created);
  assert.equal(created.jobDescription, '');

  // Advance working day and complete order; transaction description uses checklist tasks cleanly
  const readyState = localAdvanceDay(afterOrder, 1);
  const completedState = localCompleteServiceOrder(readyState, created.id, {
    date: readyState.settings.currentDate!,
    serviceFee: 150,
  });
  const serviceTx = completedState.transactions.find(
    (t) => t.type === 'pendapatan_jasa' && t.orderId === created.id
  );
  assert.ok(serviceTx);
  assert.equal(
    serviceTx.description,
    'Servis Budi - Thermal Paste, Bersihkan Debu / Virus'
  );

  // Category add & delete (case-insensitive) + guard against deleting last category
  let catState = localAddServiceCategory(initial, 'Delid CPU');
  assert.ok(catState.settings.serviceCategories?.includes('Delid CPU'));
  catState = localDeleteServiceCategory(catState, 'delid cpu');
  assert.ok(!catState.settings.serviceCategories?.includes('Delid CPU'));

  const remainingCats = [...(catState.settings.serviceCategories || [])];
  for (let i = 0; i < remainingCats.length - 1; i++) {
    catState = localDeleteServiceCategory(catState, remainingCats[i]);
  }
  assert.equal(catState.settings.serviceCategories?.length, 1);
  assert.throws(
    () => localDeleteServiceCategory(catState, catState.settings.serviceCategories![0]),
    /Minimal harus tersisa 1 kategori/
  );

  // Checklist preset add & delete (including emptying all presets)
  let presetState = localAddServiceTaskPreset(initial, 'Flash BIOS');
  assert.ok(presetState.settings.serviceTaskPresets?.includes('Flash BIOS'));
  presetState = localDeleteServiceTaskPreset(presetState, 'flash bios');
  assert.ok(!presetState.settings.serviceTaskPresets?.includes('Flash BIOS'));

  for (const label of [...(presetState.settings.serviceTaskPresets || [])]) {
    presetState = localDeleteServiceTaskPreset(presetState, label);
  }
  assert.equal(presetState.settings.serviceTaskPresets?.length, 0);
});

test('computeFinancialRatios accurately evaluates profitability, liquidity, and efficiency without NaN/Infinity', () => {
  // Advance 1 working day and record sale of displayed PC #PC-02 for cash alongside build COGS
  const day1 = localAdvanceDay(createDemoWorkshopState('2022-10-11'), 1);
  const demo = localSellShopListing(day1, day1.shopListings![0].id, {
    date: day1.settings.currentDate!,
  });
  const analysis = computeFinancialRatios({
    transactions: demo.transactions,
    parts: demo.parts,
    startDate: '2022-10-01',
    endDate: '2022-10-31',
  });

  assert.equal(analysis.ratios.length, 8);
  for (const ratio of analysis.ratios) {
    assert.ok(
      ratio.value === null || Number.isFinite(ratio.value),
      `Ratio ${ratio.id} must never be NaN or Infinity`
    );
  }

  const gpm = analysis.ratios.find((r) => r.id === 'gross_profit_margin')!;
  const npm = analysis.ratios.find((r) => r.id === 'net_profit_margin')!;
  const cashRatio = analysis.ratios.find((r) => r.id === 'cash_liquidity_ratio')!;
  const turnover = analysis.ratios.find((r) => r.id === 'inventory_turnover')!;

  assert.ok(gpm.value !== null && gpm.value > 0);
  assert.ok(npm.value !== null && npm.value > 0);
  assert.ok(cashRatio.value !== null && cashRatio.value > 0 && cashRatio.value <= 100);
  assert.ok(turnover.value !== null && turnover.value >= 0);
  assert.ok(analysis.healthyCount + analysis.warningCount + analysis.criticalCount > 0);
  assert.ok(analysis.summaryInsights.length > 0);

  // Fresh empty workshop must handle zero denominators gracefully without crashing
  const fresh = resetLocalToFresh();
  const emptyAnalysis = computeFinancialRatios({
    transactions: fresh.transactions,
    parts: fresh.parts,
    startDate: '2022-10-01',
    endDate: '2022-10-31',
  });
  assert.equal(emptyAnalysis.overallStatus, 'Belum Ada Data');
  assert.ok(emptyAnalysis.ratios.every((r) => r.value === null && r.formattedValue === '—'));
});

test('soundEffects helpers expose safe defaults and do not throw in Node runtime', () => {
  assert.equal(typeof isSoundEnabled(), 'boolean');
  assert.ok(getSoundVolume() >= 0.1 && getSoundVolume() <= 1);
  setSoundEnabled(false);
  setSoundVolume(0.5);
  assert.equal(playSound('click'), false);
});

test('Year-end closing resets Laba Rugi every Jan 1 while Neraca continues continuously across years', () => {
  const txs: TransactionRecord[] = [
    {
      id: 1,
      date: '2022-10-11',
      type: 'modal_awal',
      description: 'Modal Awal',
      category: 'Modal',
      nominal: 1000,
      isPaid: true,
    },
    {
      id: 2,
      date: '2022-12-28',
      type: 'pendapatan_jasa',
      description: 'Servis Akhir Tahun 2022',
      category: 'Jasa Servis',
      nominal: 500,
      isPaid: true,
    },
    {
      id: 3,
      date: '2023-03-15',
      type: 'pendapatan_jasa',
      description: 'Servis 2023',
      category: 'Jasa Servis',
      nominal: 800,
      isPaid: true,
    },
    {
      id: 4,
      date: '2023-06-01',
      type: 'biaya_ongkir',
      description: 'Ongkir 2023',
      category: 'Operasional',
      nominal: 200,
      isPaid: true,
    },
    {
      id: 5,
      date: '2024-02-29',
      type: 'pendapatan_jasa',
      description: 'Servis Kabisat 2024',
      category: 'Jasa Servis',
      nominal: 300,
      isPaid: true,
    },
  ];

  // On 2023-01-01 (day after 2022 close): 2023 Income Statement resets to 0, Balance Sheet keeps all 2022 profit in labaDitahanTahunLalu
  const jan1Income = computeIncomeStatement(txs, '2023-01-01', '2023-01-01');
  assert.equal(jan1Income.totalPendapatan, 0);
  assert.equal(jan1Income.labaBersih, 0);

  const jan1Bs = computeBalanceSheet(txs, '2023-01-01');
  assert.equal(jan1Bs.fiscalYear, '2023');
  assert.equal(jan1Bs.kas, 1500);
  assert.equal(jan1Bs.modalAwal, 1000);
  assert.equal(jan1Bs.labaDitahanTahunLalu, 500);
  assert.equal(jan1Bs.labaTahunBerjalan, 0);
  assert.equal(jan1Bs.labaDitahan, 500);
  assert.equal(jan1Bs.totalAset, 1500);
  assert.equal(jan1Bs.totalModal, 1500);
  assert.equal(jan1Bs.isBalanced, true);

  // On 2024-03-10: prior closed years (2022: +500, 2023: +600) total 1100 in labaDitahanTahunLalu, 2024 YTD = 300
  const bs2024 = computeBalanceSheet(txs, '2024-03-10');
  assert.equal(bs2024.fiscalYear, '2024');
  assert.equal(bs2024.labaDitahanTahunLalu, 1100);
  assert.equal(bs2024.labaTahunBerjalan, 300);
  assert.equal(bs2024.labaDitahan, 1400);
  assert.equal(bs2024.totalAset, 2400);
  assert.equal(bs2024.totalModal, 2400);
  assert.equal(bs2024.isBalanced, true);

  // Year-to-Year comparative report across 2022, 2023, 2024
  const yty = computeComparativeStatements(txs, 'year_to_year', '2024-03-10', 3);
  assert.equal(yty.columns.length, 3);
  assert.equal(yty.columns[0].period.label, 'Tahun 2022');
  assert.equal(yty.columns[0].period.isClosedFiscalYear, true);
  assert.equal(yty.columns[0].incomeStatement.labaBersih, 500);
  assert.equal(yty.columns[0].balanceSheet.totalModal, 1500);

  assert.equal(yty.columns[1].period.label, 'Tahun 2023');
  assert.equal(yty.columns[1].period.isClosedFiscalYear, true);
  assert.equal(yty.columns[1].incomeStatement.labaBersih, 600);
  assert.equal(yty.columns[1].balanceSheet.labaDitahanTahunLalu, 500);
  assert.equal(yty.columns[1].balanceSheet.labaTahunBerjalan, 600);
  assert.equal(yty.columns[1].balanceSheet.totalModal, 2100);

  assert.equal(yty.columns[2].period.label, 'Tahun 2024');
  assert.equal(yty.columns[2].period.isCurrentPeriod, true);
  assert.equal(yty.columns[2].incomeStatement.labaBersih, 300);
  assert.equal(yty.columns[2].balanceSheet.labaDitahanTahunLalu, 1100);
  assert.equal(yty.columns[2].balanceSheet.labaTahunBerjalan, 300);
  assert.equal(yty.columns[2].balanceSheet.totalModal, 2400);
  assert.equal(yty.highlights.labaBersih.delta, -300);
  assert.equal(yty.highlights.labaBersih.deltaPercent, -50);

  // Month-to-Month handles leap year Feb 2024 cleanly
  const mtm = computeComparativeStatements(txs, 'month_to_month', '2024-03-10', 4);
  assert.equal(mtm.columns[2].period.label, 'Feb 2024');
  assert.equal(mtm.columns[2].period.endDate, '2024-02-29');
  assert.equal(mtm.columns[2].incomeStatement.labaBersih, 300);
  assert.equal(mtm.columns[3].period.label, 'Mar 2024');
  assert.equal(mtm.columns[3].period.endDate, '2024-03-10');
  assert.equal(mtm.columns[3].balanceSheet.totalAset, 2400);

  // Week-to-Week crossing New Year (2023-01-01 Sunday): Income Statement clamps to 2023-01-01 while Neraca continues
  const wtw = computeComparativeStatements(txs, 'week_to_week', '2023-01-01', 2);
  assert.equal(wtw.columns[1].period.fiscalYearBoundaryTrimmed, true);
  assert.equal(wtw.columns[1].period.incomeStartDate, '2023-01-01');
  assert.equal(wtw.columns[1].incomeStatement.labaBersih, 0, '2022-12-28 revenue stays closed in 2022');
  assert.equal(wtw.columns[0].incomeStatement.labaBersih, 0);
  assert.equal(wtw.columns[1].balanceSheet.totalAset, 1500, 'Neraca carries forward continuously');

  // Day-to-Day consecutive days
  const dtdPeriods = buildComparativePeriods('day_to_day', '2022-12-30', 4);
  assert.deepEqual(
    dtdPeriods.map((p) => p.endDate),
    ['2022-12-27', '2022-12-28', '2022-12-29', '2022-12-30']
  );
  const dtd = computeComparativeStatements(txs, 'day_to_day', '2022-12-29', 3);
  assert.equal(dtd.columns[1].incomeStatement.labaBersih, 500); // 2022-12-28 only
  assert.equal(dtd.columns[2].incomeStatement.labaBersih, 0); // 2022-12-29 daily P&L
  assert.equal(dtd.columns[2].balanceSheet.totalAset, 1500); // Neraca retains cumulative balance
});

test('Revision 1 & 2: Buying standard/watercool parts for own equipment and Kabel Kustom 3rd store settle into Peralatan without modifying Persediaan', () => {
  const startState = createDemoWorkshopState('2022-10-11');
  const startBs = computeBalanceSheet(startState.transactions);
  const gpuPart = startState.parts.find((p) => p.category === 'GPU')!;
  const prevGpuStock = gpuPart.stock;

  // Verify 3rd store classification for Kabel Kustom
  assert.equal(getPartStoreType(CUSTOM_CABLE_CATEGORY), 'custom_cables');
  assert.equal(getPartStoreType('GPU'), 'standard');
  assert.equal(getPartStoreType('Watercooled GPU'), 'watercool');

  // Add a standard part as equipment (own workshop PC) + Kabel Kustom (3rd store) + inventory part
  let state = localAddToCart(startState, {
    partId: gpuPart.id,
    partName: gpuPart.name,
    category: gpuPart.category,
    qty: 1,
    unitPrice: 500,
    purchaseTarget: 'equipment',
  });
  state = localAddToCart(state, {
    partName: 'Custom Sleeved Cable Kit Putih',
    category: CUSTOM_CABLE_CATEGORY,
    qty: 2,
    unitPrice: 75,
    purchaseTarget: 'equipment',
  });

  // Check cart deduplication keeps equipment separate from inventory for the same part
  state = localAddToCart(state, {
    partId: gpuPart.id,
    partName: gpuPart.name,
    category: gpuPart.category,
    qty: 1,
    unitPrice: gpuPart.buyPrice,
    purchaseTarget: 'inventory',
  });
  assert.equal(state.cartItems.length, 3);

  // Summary across all 3 stores (standard inventory + standard equipment + custom_cables equipment)
  const summary = computeCartCheckoutSummary(
    state.cartItems,
    {
      standard: 'next_day',
      watercool: 'next_day',
      custom_cables: 'same_day',
    },
    startBs.kas
  );
  assert.equal(summary.standardItems.length, 2);
  assert.equal(summary.customCableItems.length, 1);
  assert.equal(summary.customCableSubtotal, 150);
  assert.equal(summary.customCableShippingFee, 100);
  assert.equal(summary.customCableTotal, 250);
  assert.equal(summary.equipmentSubtotal, 650); // 500 GPU equipment + 150 cables
  assert.equal(summary.inventorySubtotal, gpuPart.buyPrice);

  // Equipment cart items must NOT appear as inventory coverage in stock ledger or shortfall
  const needForGpu = localAddNeedsItem(state, {
    category: gpuPart.category,
    partName: gpuPart.name,
    qty: prevGpuStock + 1,
    jobType: 'servis',
    customerLabel: 'Test Client',
  });
  const gpuLedgerRow = buildPartStockLedger(needForGpu, gpuPart.id)!;
  assert.equal(
    gpuLedgerRow.inCartQty,
    1,
    'Only the 1 inventory cart item counts toward warehouse inCartQty, not the 1 equipment item'
  );

  // Checkout: standard = next_day, custom_cables = same_day
  const checkedOut = localCheckoutCart(state, {
    standard: 'next_day',
    watercool: 'next_day',
    custom_cables: 'same_day',
  });
  assert.equal(checkedOut.cartItems.length, 0);

  // Immediately after Same Day cable checkout: Kabel Kustom settled to pembelian_peralatan + $100 ongkir
  const bsSameDay = computeBalanceSheet(checkedOut.transactions);
  assert.equal(bsSameDay.isBalanced, true);
  assert.equal(bsSameDay.peralatan, startBs.peralatan + 150, 'Kabel Kustom added to Peralatan immediately on Same Day');
  assert.equal(bsSameDay.persediaanTotal, startBs.persediaanTotal, 'Persediaan unchanged before Next Day arrival');
  assert.equal(
    checkedOut.parts.find((p) => p.id === gpuPart.id)!.stock,
    prevGpuStock,
    'Equipment GPU must not increment stock yet'
  );

  // Next Day projection shows incoming shipment on 2022-10-12
  assert.equal(checkedOut.pendingDeliveries.length, 1);
  const cashProj = buildCashFlowAndDeliveryProjection(checkedOut);
  assert.ok(cashProj.inTransitDeliveriesCount >= 1);

  // Advance 1 day -> settles Next Day items: inventory GPU adds +1 stock, equipment GPU posts to Peralatan without touching stock!
  const afterArrival = localAdvanceDay(checkedOut, 1);
  assert.equal(
    afterArrival.pendingDeliveries.filter((d) => d.status === 'in_transit').length,
    0
  );
  assert.equal(afterArrival.pendingDeliveries[0].status, 'delivered');
  assert.equal(
    afterArrival.parts.find((p) => p.id === gpuPart.id)!.stock,
    prevGpuStock + 1,
    'Only the 1 inventory GPU increments warehouse stock; equipment GPU stays out of Persediaan'
  );

  const bsArrival = computeBalanceSheet(afterArrival.transactions);
  assert.equal(bsArrival.isBalanced, true);
  assert.equal(
    bsArrival.peralatan,
    startBs.peralatan + 150 + 500,
    'Both Kabel Kustom ($150) and equipment GPU ($500) posted to Peralatan'
  );
  assert.equal(
    bsArrival.persediaanTotal,
    computeInventoryTotalsFromParts(afterArrival.parts).totalValue,
    'Neraca Persediaan matches Master Part inventory total 100%'
  );
});

test('Feature 1 & 2: Saved order diagnosis part needs and active PC build Kanban part add/qty/delete sync with needsItems and auto-classify lanes', () => {
  const startState = createDemoWorkshopState('2022-10-11');
  const cpuPart = startState.parts.find((p) => p.category === 'CPU' && p.stock >= 2)!;
  const unstockedName = 'Custom Motherboard Z999 Rare';

  // Feature 1: Add and remove diagnosed part on saved customer order
  const order = startState.serviceOrders[0];
  const afterOrderDiag = localAddNeedsItem(startState, {
    category: cpuPart.category,
    partName: cpuPart.name,
    qty: 1,
    buyPrice: cpuPart.buyPrice,
    jobType: 'servis',
    customerLabel: order.customerName,
    orderId: order.id,
  });
  const addedOrderNeed = afterOrderDiag.needsItems.find(
    (n) => n.orderId === order.id && n.partName === cpuPart.name
  )!;
  assert.ok(addedOrderNeed);
  assert.equal(addedOrderNeed.jobType, 'servis');

  const afterRemoveOrderNeed = localDeleteNeedsItem(afterOrderDiag, addedOrderNeed.id);
  assert.equal(
    afterRemoveOrderNeed.needsItems.some((n) => n.id === addedOrderNeed.id),
    false
  );

  // Feature 2: Instantiate a Rakit PC build, issue all initial stock parts -> Ready To Sell
  const recipe = afterRemoveOrderNeed.recipes[0];
  let buildState = localInstantiateRecipe(afterRemoveOrderNeed, recipe.id, 'Client Build Alpha');
  const batchId = buildState.needsItems.find((n) => n.customerLabel === 'Client Build Alpha')!.batchId!;

  // Issue all stocked initial items
  for (const item of buildState.needsItems.filter((n) => n.batchId === batchId)) {
    const matched = buildState.parts.find(
      (p) => p.name.trim().toLowerCase() === item.partName.trim().toLowerCase()
    );
    if (matched && matched.stock >= item.qty) {
      buildState = localFulfillNeedsItem(buildState, item.id, 'use_stock', undefined, '2022-10-11', 'rakit');
    }
  }

  const batchItems1 = buildState.needsItems.filter((n) => n.batchId === batchId);
  const done1 = batchItems1.filter((n) => n.status === 'completed').length;
  const allIssued = batchItems1.every((n) => n.status === 'completed');
  if (allIssued) {
    const colBeforeAdd = classifyBuildBatchKanbanColumn(
      { items: batchItems1, doneCount: done1, allCompleted: true },
      computeAggregatePartShortfalls(buildState.needsItems, buildState.parts),
      buildState.parts
    );
    assert.equal(colBeforeAdd, 'ready_to_sell');
  }

  // Add an unstocked part to active build -> moves to Awaiting Part automatically
  buildState = localAddNeedsItem(buildState, {
    category: 'Motherboards',
    partName: unstockedName,
    qty: 1,
    batchId,
    recipeId: recipe.id,
    recipeName: recipe.name,
    jobType: 'rakit',
    customerLabel: 'Client Build Alpha',
  });
  const unstockedNeed = buildState.needsItems.find(
    (n) => n.batchId === batchId && n.partName === unstockedName
  )!;
  assert.ok(unstockedNeed);
  const batchItems2 = buildState.needsItems.filter((n) => n.batchId === batchId);
  assert.equal(
    classifyBuildBatchKanbanColumn(
      {
        items: batchItems2,
        doneCount: batchItems2.filter((n) => n.status === 'completed').length,
        allCompleted: false,
      },
      computeAggregatePartShortfalls(buildState.needsItems, buildState.parts),
      buildState.parts
    ),
    'waiting_parts'
  );

  // Delete unstocked part and add stocked CPU -> moves to Assembling, then increase qty beyond stock -> moves back to Awaiting Part
  buildState = localDeleteNeedsItem(buildState, unstockedNeed.id);
  buildState = localAddNeedsItem(buildState, {
    category: cpuPart.category,
    partName: cpuPart.name,
    qty: 1,
    buyPrice: cpuPart.buyPrice,
    batchId,
    recipeId: recipe.id,
    recipeName: recipe.name,
    jobType: 'rakit',
    customerLabel: 'Client Build Alpha',
  });
  const addedCpuNeed = buildState.needsItems.find(
    (n) => n.batchId === batchId && n.partName === cpuPart.name && n.status !== 'completed'
  )!;
  const batchItems3 = buildState.needsItems.filter((n) => n.batchId === batchId);
  assert.equal(
    classifyBuildBatchKanbanColumn(
      {
        items: batchItems3,
        doneCount: batchItems3.filter((n) => n.status === 'completed').length,
        allCompleted: false,
      },
      computeAggregatePartShortfalls(buildState.needsItems, buildState.parts),
      buildState.parts
    ),
    'assembling'
  );

  // Increase qty above available stock -> moves to Awaiting Part
  buildState = localUpdateNeedsItemMeta(buildState, addedCpuNeed.id, { qty: cpuPart.stock + 5 });
  assert.equal(
    buildState.needsItems.find((n) => n.id === addedCpuNeed.id)?.qty,
    cpuPart.stock + 5
  );
  const batchItems4 = buildState.needsItems.filter((n) => n.batchId === batchId);
  assert.equal(
    classifyBuildBatchKanbanColumn(
      {
        items: batchItems4,
        doneCount: batchItems4.filter((n) => n.status === 'completed').length,
        allCompleted: false,
      },
      computeAggregatePartShortfalls(buildState.needsItems, buildState.parts),
      buildState.parts
    ),
    'waiting_parts'
  );
});

test('Perbaikan Sistem 1: findSimilarParts detects spacing/symbol differences, typos, substrings, token overlap, and skips exact matches', () => {
  const catalog: PartRecord[] = [
    { id: 1, name: 'NVIDIA RTX 4060 Ti 8GB', category: 'GPU', buyPrice: 380, stock: 2 },
    { id: 2, name: 'Corsair Vengeance RGB 32GB', category: 'RAM', buyPrice: 120, stock: 3 },
    { id: 3, name: 'Intel Core i5-13600K', category: 'CPU', buyPrice: 290, stock: 1 },
    { id: 4, name: 'Samsung 990 Pro 1TB NVMe', category: 'M.2 Storage', buyPrice: 110, stock: 4 },
  ];

  // 1) Spacing/symbol difference ("NVIDIA RTX 4060Ti 8GB" vs "NVIDIA RTX 4060 Ti 8GB")
  const spacingMatches = findSimilarParts(catalog, 'NVIDIA RTX 4060Ti 8GB');
  assert.ok(spacingMatches.length >= 1);
  assert.equal(spacingMatches[0].part.id, 1);
  assert.equal(spacingMatches[0].matchReason, 'spacing_or_symbol');

  // 2) Typo match ("Corsar Vengence RGB 32GB")
  const typoMatches = findSimilarParts(catalog, 'Corsar Vengence RGB 32GB');
  assert.ok(typoMatches.length >= 1);
  assert.equal(typoMatches[0].part.id, 2);

  // 3) Substring match ("i5-13600K")
  const containsMatches = findSimilarParts(catalog, 'i5-13600K');
  assert.ok(containsMatches.length >= 1);
  assert.equal(containsMatches[0].part.id, 3);
  assert.equal(containsMatches[0].matchReason, 'contains');

  // 4) Token overlap match ("Samsung 990 1TB SSD")
  const tokenMatches = findSimilarParts(catalog, 'Samsung 990 1TB SSD');
  assert.ok(tokenMatches.length >= 1);
  assert.equal(tokenMatches[0].part.id, 4);

  // 5) Exact case-insensitive match returns empty array so exact selection proceeds normally
  assert.deepEqual(findSimilarParts(catalog, 'intel core i5-13600k'), []);

  // 6) excludePartId skips the currently edited part
  assert.deepEqual(
    findSimilarParts(catalog, 'NVIDIA RTX 4060Ti 8GB', { excludePartId: 1 }),
    []
  );
});

test('Fitur 1: Workshop Equipment Register tracks direct/part/cable assets, in-transit equipment, cash disposals, daily recap, and delete guard', () => {
  let state = createDemoWorkshopState('2022-10-11');
  const startBs = computeBalanceSheet(state.transactions);
  const startIs = computeIncomeStatement(state.transactions);
  const startReg = buildEquipmentRegister(state);
  assert.equal(startReg.totalActiveBookValue, startBs.peralatan);

  // 1) Direct equipment purchase: 2x Multimeter Digital @ 150 = 300
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'pembelian_peralatan',
    description: 'Beli Multimeter Digital',
    category: 'Peralatan',
    nominal: 300,
    partName: 'Multimeter Digital Fluke',
    partCategory: 'Peralatan',
    qty: 2,
    unitPrice: 150,
    isPaid: true,
    paidDate: '2022-10-11',
  });
  const multiTx = state.transactions.find(
    (t) => t.type === 'pembelian_peralatan' && t.partName === 'Multimeter Digital Fluke'
  )!;
  assert.ok(multiTx);

  // 2) Next-Day Custom Cables added to cart & checked out -> appears in inTransitAssets before arrival
  state = localAddToCart(state, {
    partName: 'Kabel Sleeved PSU Custom Black',
    category: CUSTOM_CABLE_CATEGORY,
    qty: 1,
    unitPrice: 80,
    purchaseTarget: 'equipment',
  });
  state = localCheckoutCart(state, {
    standard: 'next_day',
    watercool: 'next_day',
    custom_cables: 'next_day',
  });

  const transitReg = buildEquipmentRegister(state);
  assert.equal(transitReg.inTransitAssets.length, 1);
  assert.equal(transitReg.inTransitAssets[0].sourceType, 'custom_cables');
  assert.equal(transitReg.totalInTransitValue, 80);

  // Advance 1 day -> Kabel Kustom settles into active assets
  state = localAdvanceDay(state, 1);
  const afterArrivalReg = buildEquipmentRegister(state);
  assert.equal(afterArrivalReg.inTransitAssets.length, 0);
  const cableAsset = afterArrivalReg.activeAssets.find(
    (a) => a.itemName === 'Kabel Sleeved PSU Custom Black'
  )!;
  assert.ok(cableAsset);
  assert.equal(cableAsset.sourceType, 'custom_cables');

  const bsBeforeDisposal = computeBalanceSheet(state.transactions);
  assert.equal(afterArrivalReg.totalActiveBookValue, bsBeforeDisposal.peralatan);
  assert.equal(bsBeforeDisposal.isBalanced, true);

  // 3) Partial disposal of Multimeter (1 of 2 units @ cost 150) for $200 cash -> $50 gain
  const beforeRecapSnapshot = state;
  state = localCreateTransaction(state, {
    date: '2022-10-12',
    type: 'penjualan_peralatan',
    description: 'Jual 1x Multimeter Digital Fluke',
    category: 'Peralatan',
    nominal: 200,
    partName: 'Multimeter Digital Fluke',
    partCategory: 'Peralatan',
    qty: 1,
    unitPrice: 150,
    usageContext: `equipment_tx:${multiTx.id}`,
    isPaid: true,
    paidDate: '2022-10-12',
  });

  // 4) Full disposal of Custom Cable (cost 80) for $60 cash -> -$20 loss
  state = localCreateTransaction(state, {
    date: '2022-10-12',
    type: 'penjualan_peralatan',
    description: 'Jual Kabel Sleeved PSU Custom Black',
    category: 'Peralatan',
    nominal: 60,
    partName: 'Kabel Sleeved PSU Custom Black',
    partCategory: CUSTOM_CABLE_CATEGORY,
    qty: 1,
    unitPrice: 80,
    usageContext: `equipment_tx:${cableAsset.txId}`,
    isPaid: true,
    paidDate: '2022-10-12',
  });

  const finalBs = computeBalanceSheet(state.transactions);
  const finalIs = computeIncomeStatement(state.transactions);
  const finalReg = buildEquipmentRegister(state);

  assert.equal(finalBs.isBalanced, true, 'Neraca must remain 100% balanced after equipment gain/loss');
  assert.equal(
    finalBs.peralatan,
    finalReg.totalActiveBookValue,
    'BalanceSheet.peralatan must match active Equipment Register book value'
  );
  assert.equal(
    finalBs.peralatan,
    startBs.peralatan + 150,
    'Only 1 remaining Multimeter ($150) added on top of starting equipment'
  );
  assert.equal(
    finalIs.pendapatanLain,
    startIs.pendapatanLain + 50 - 20,
    'Net +30 gain from +50 profit and -20 loss goes to Pendapatan Lain-Lain'
  );
  assert.equal(finalReg.disposals.length, 2);
  assert.equal(finalReg.totalDisposedProceeds, 260);
  assert.equal(finalReg.totalDisposedGainLoss, 30);

  // Multimeter lot still has 1 remaining unit; Cable lot is fully disposed
  const multiRow = finalReg.activeAssets.find((a) => a.txId === multiTx.id)!;
  assert.equal(multiRow.remainingQty, 1);
  assert.equal(multiRow.soldQty, 1);
  assert.equal(
    finalReg.activeAssets.some((a) => a.txId === cableAsset.txId),
    false
  );

  // Daily recap includes cash inflow from penjualan_peralatan (200 + 60 = 260)
  const recap = computeDailyRecap(beforeRecapSnapshot, state, '2022-10-12', '2022-10-12');
  assert.equal(recap.totalKasMasukClosedDate, 260);

  // Over-disposal qty (> remainingQty=1) must throw
  assert.throws(
    () =>
      localCreateTransaction(state, {
        date: '2022-10-12',
        type: 'penjualan_peralatan',
        description: 'Over sell multimeter',
        category: 'Peralatan',
        nominal: 100,
        qty: 2,
        usageContext: `equipment_tx:${multiTx.id}`,
      }),
    /melebihi sisa unit aktif/i
  );

  // Delete guard blocks deleting pembelian_peralatan that has linked penjualan_peralatan
  assert.throws(
    () => localDeleteTransaction(state, multiTx.id),
    /pelepasan|penjualan peralatan/i
  );
});



