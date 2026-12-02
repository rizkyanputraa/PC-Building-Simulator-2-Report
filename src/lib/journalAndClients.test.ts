import assert from 'node:assert/strict';
import test from 'node:test';
import { computeAggregatePartShortfalls } from './accounting.ts';
import {
  buildCustomerDirectory,
  classifyBuildBatchKanbanColumn,
  classifyOrderKanbanColumn,
  filterAndSortCustomers,
  filterAndSortTransactions,
  findMatchingBuildUsageTransactionIds,
  groupBuildBatchesForKanban,
  groupOrdersForKanban,
  paginateList,
  parseCustomerIdentity,
  summarizeFilteredTransactions,
} from './journalAndClients.ts';
import {
  localCancelBuildBatch,
  localFulfillNeedsItem,
  localInstantiateRecipe,
} from './localStore.ts';
import { createDemoWorkshopState } from './seedData.ts';

test('filterAndSortTransactions filters by date range, type, search, and sorts accurately', () => {
  const demo = createDemoWorkshopState('2022-10-11');
  const txs = demo.transactions;

  // Date range check
  const ranged = filterAndSortTransactions(txs, {
    search: '',
    typeFilter: 'ALL',
    dateFrom: '2022-10-11',
    dateTo: '2022-10-11',
    sortBy: 'nominal_desc',
  });
  assert.equal(ranged.length, txs.length);
  for (let i = 1; i < ranged.length; i += 1) {
    assert.ok(ranged[i - 1].nominal >= ranged[i].nominal);
  }

  // Empty range before all dates
  const empty = filterAndSortTransactions(txs, {
    search: '',
    typeFilter: 'ALL',
    dateFrom: '2022-01-01',
    dateTo: '2022-09-30',
  });
  assert.equal(empty.length, 0);

  // Search filter by client build description
  const rakaBuild = filterAndSortTransactions(txs, {
    search: 'Raka',
    typeFilter: 'penjualan_rakitan',
  });
  assert.equal(rakaBuild.length, 1);
  assert.equal(rakaBuild[0].nominal, 1950);

  // Swapped dateFrom > dateTo still matches inclusive range cleanly
  const swapped = filterAndSortTransactions(txs, {
    search: '',
    typeFilter: 'pendapatan_jasa',
    dateFrom: '2022-10-31',
    dateTo: '2022-10-01',
    sortBy: 'nominal_asc',
  });
  assert.equal(swapped.length, 3);
  assert.ok(swapped[0].nominal <= swapped[1].nominal && swapped[1].nominal <= swapped[2].nominal);
});

test('summarizeFilteredTransactions computes inflow, outflow, and net cash flow accurately', () => {
  const demo = createDemoWorkshopState('2022-10-11');
  const summary = summarizeFilteredTransactions(demo.transactions);
  assert.equal(summary.count, demo.transactions.length);
  assert.ok(summary.cashInflow > 0);
  assert.ok(summary.cashOutflow > 0);
  assert.equal(summary.netCashFlow, summary.cashInflow - summary.cashOutflow);
});

test('paginateList clamps page numbers and slices accurately across page sizes', () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  const p1 = paginateList(items, 1, 10);
  assert.equal(p1.page, 1);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.startItem, 1);
  assert.equal(p1.endItem, 10);
  assert.deepEqual(p1.items, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const p3 = paginateList(items, 99, 10);
  assert.equal(p3.page, 3);
  assert.equal(p3.startItem, 21);
  assert.equal(p3.endItem, 23);
  assert.deepEqual(p3.items, [21, 22, 23]);

  const all = paginateList(items, 2, 0);
  assert.equal(all.page, 1);
  assert.equal(all.totalPages, 1);
  assert.equal(all.items.length, 23);
});

test('parseCustomerIdentity and buildCustomerDirectory aggregate clients, revenue, and COGS on cash basis', () => {
  const parsed = parseCustomerIdentity('Rian Pratama (rian.oc@pcmail.gg)');
  assert.equal(parsed.displayName, 'Rian Pratama');
  assert.equal(parsed.contactLabel, 'rian.oc@pcmail.gg');
  assert.equal(parsed.key, 'rian pratama');

  const demo = createDemoWorkshopState('2022-10-11');
  const directory = buildCustomerDirectory(demo);
  assert.ok(directory.length >= 5);

  const raka = directory.find((c) => c.displayName === 'Raka');
  assert.ok(raka, 'Raka should appear from cash custom build transaction');
  assert.equal(raka.totalRevenue, 1950);

  const fajar = directory.find((c) => c.displayName === 'Fajar Hidayat');
  assert.ok(fajar, 'Fajar Hidayat should merge order #3, revenue tx #39, and COGS tx #38');
  assert.equal(fajar.completedOrdersCount, 1);
  assert.equal(fajar.totalRevenue, 460);
  assert.equal(fajar.partsCostCogs, 310);
  assert.equal(fajar.netContribution, 150);

  const rian = directory.find((c) => c.displayName === 'Rian Pratama');
  assert.ok(rian);
  assert.equal(rian.activeOrdersCount, 1);
  assert.equal(rian.pendingNeedsCount, 1);

  const activeOnly = filterAndSortCustomers(directory, {
    search: '',
    filter: 'active_orders',
    sortBy: 'name_asc',
  });
  assert.ok(activeOnly.length >= 2);
  assert.ok(activeOnly.every((c) => c.activeOrdersCount > 0));
});

test('classifyOrderKanbanColumn and groupOrdersForKanban bucket orders by readiness and status', () => {
  const demo = createDemoWorkshopState('2022-10-11');
  // Add a pending order created yesterday (already delivered / ready to work today 2022-10-11)
  const readyOrder = {
    ...demo.serviceOrders[0],
    id: 99,
    orderDate: '2022-10-10',
    status: 'pending' as const,
  };
  const allOrders = [...demo.serviceOrders, readyOrder];

  // Order 1: ordered 2022-10-11, pending -> waiting_delivery
  assert.equal(classifyOrderKanbanColumn(demo.serviceOrders[0], '2022-10-11'), 'waiting_delivery');
  // Order 99: ordered 2022-10-10, pending -> ready_to_start on 2022-10-11
  assert.equal(classifyOrderKanbanColumn(readyOrder, '2022-10-11'), 'ready_to_start');
  // Order 2: in_progress
  assert.equal(classifyOrderKanbanColumn(demo.serviceOrders[1], '2022-10-11'), 'in_progress');
  // Order 3: completed
  assert.equal(classifyOrderKanbanColumn(demo.serviceOrders[2], '2022-10-11'), 'completed');

  const grouped = groupOrdersForKanban(allOrders, '2022-10-11');
  assert.equal(grouped.waiting_delivery.length, 1);
  assert.equal(grouped.ready_to_start.length, 1);
  assert.equal(grouped.in_progress.length, 1);
  assert.equal(grouped.completed.length, 1);
});

test('classifyBuildBatchKanbanColumn and groupBuildBatchesForKanban organize PC builds across 3 stages', () => {
  const demo = createDemoWorkshopState('2022-10-11');
  const inStockPart = demo.parts.find((p) => p.stock >= 2) || demo.parts[0];
  const outOfStockName = 'GPU GeForce RTX 4090 Founders';

  const makeNeed = (
    id: number,
    partName: string,
    category: string,
    qty: number,
    status: 'pending' | 'completed'
  ) => ({
    id,
    slotId: 1,
    partName,
    category,
    qty,
    buyPrice: 100,
    action: 'pending' as const,
    status,
    jobType: 'rakit' as const,
    batchId: `batch-${id}`,
    recipeName: 'Custom Build',
    customerLabel: `Client ${id}`,
    orderId: null,
    usedPcId: null,
    createdAt: '2022-10-11',
  });

  // Incomplete / missing part (even if another part was already installed) -> Awaiting Part (waiting_parts)
  const waitingNeeds = [makeNeed(101, outOfStockName, 'GPU', 1, 'pending')];
  const partialWaitingNeeds = [
    makeNeed(103, inStockPart.name, inStockPart.category, 1, 'completed'),
    makeNeed(104, outOfStockName, 'GPU', 1, 'pending'),
  ];
  // All remaining pending parts complete in stock (ready to install one by one) -> Assembling
  const assemblingNeeds = [makeNeed(102, inStockPart.name, inStockPart.category, 1, 'pending')];
  // All parts installed -> Ready To Sell
  const completedNeeds = [makeNeed(105, inStockPart.name, inStockPart.category, 1, 'completed')];

  const allNeeds = [
    ...waitingNeeds,
    ...partialWaitingNeeds,
    ...assemblingNeeds,
    ...completedNeeds,
  ];
  const shortfalls = computeAggregatePartShortfalls(allNeeds, demo.parts, [], []);

  const bWaiting = { id: 'waiting', items: waitingNeeds, doneCount: 0, allCompleted: false };
  const bPartialWaiting = {
    id: 'partial-waiting',
    items: partialWaitingNeeds,
    doneCount: 1,
    allCompleted: false,
  };
  const bAssembling = {
    id: 'assembling',
    items: assemblingNeeds,
    doneCount: 0,
    allCompleted: false,
  };
  const bCompleted = {
    id: 'completed',
    items: completedNeeds,
    doneCount: 1,
    allCompleted: true,
  };

  assert.equal(classifyBuildBatchKanbanColumn(bWaiting, shortfalls, demo.parts), 'waiting_parts');
  assert.equal(
    classifyBuildBatchKanbanColumn(bPartialWaiting, shortfalls, demo.parts),
    'waiting_parts'
  );
  assert.equal(classifyBuildBatchKanbanColumn(bAssembling, shortfalls, demo.parts), 'assembling');
  assert.equal(classifyBuildBatchKanbanColumn(bCompleted, shortfalls, demo.parts), 'ready_to_sell');

  const grouped = groupBuildBatchesForKanban(
    [bWaiting, bPartialWaiting, bAssembling, bCompleted],
    shortfalls,
    demo.parts
  );
  assert.equal(grouped.waiting_parts.length, 2);
  assert.equal(grouped.assembling.length, 1);
  assert.equal(grouped.ready_to_sell.length, 1);
});

test('localCancelBuildBatch reverses all build part usages, restores stock, and deletes linked transactions', () => {
  let state = createDemoWorkshopState('2022-10-11');
  const initialTxCount = state.transactions.length;

  // Launch recipe 1 for a specific client build
  const recipe = state.recipes[0];
  state = localInstantiateRecipe(state, recipe.id, 'Client Batal Rig');
  const buildNeeds = state.needsItems.filter((n) => n.customerLabel === 'Client Batal Rig');
  assert.ok(buildNeeds.length >= 2);

  // Pick 2 needs that currently have sufficient stock and issue them
  const issuedNeeds = [];
  for (const need of buildNeeds) {
    const part = state.parts.find((p) => p.name.toLowerCase() === need.partName.toLowerCase());
    if (part && part.stock >= need.qty) {
      issuedNeeds.push({ need, stockBefore: part.stock });
      state = localFulfillNeedsItem(state, need.id, 'use_stock', undefined, '2022-10-11', 'rakit');
      if (issuedNeeds.length === 2) break;
    }
  }
  assert.equal(issuedNeeds.length, 2, 'Expected at least 2 stocked parts in demo recipe');

  // Verify stock decreased and 2 pemakaian_part transactions were recorded
  for (const entry of issuedNeeds) {
    const partAfterIssue = state.parts.find(
      (p) => p.name.toLowerCase() === entry.need.partName.toLowerCase()
    )!;
    assert.equal(partAfterIssue.stock, entry.stockBefore - entry.need.qty);
  }
  assert.equal(state.transactions.length, initialTxCount + 2);

  // Also ensure transaction matcher finds exact 2 IDs without touching prior demo service transactions
  const completedBuildNeeds = state.needsItems.filter(
    (n) => n.customerLabel === 'Client Batal Rig' && n.status === 'completed'
  );
  const matchedIds = findMatchingBuildUsageTransactionIds(completedBuildNeeds, state.transactions);
  assert.equal(matchedIds.length, 2);

  // Cancel the entire PC build project
  const targetIds = state.needsItems
    .filter((n) => n.customerLabel === 'Client Batal Rig')
    .map((n) => n.id);
  const cancelled = localCancelBuildBatch(state, targetIds);

  // Build needs removed, transactions deleted, and part stock restored cleanly
  assert.equal(
    cancelled.needsItems.filter((n) => n.customerLabel === 'Client Batal Rig').length,
    0
  );
  assert.equal(cancelled.transactions.length, initialTxCount);
  for (const entry of issuedNeeds) {
    const partAfterCancel = cancelled.parts.find(
      (p) => p.name.toLowerCase() === entry.need.partName.toLowerCase()
    )!;
    assert.equal(partAfterCancel.stock, entry.stockBefore);
  }
});
