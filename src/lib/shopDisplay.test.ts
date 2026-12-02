import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBalanceSheet,
  computeDailyRecap,
  computeIncomeStatement,
} from './accounting.ts';
import {
  localAdvanceDay,
  localCreateTransaction,
  localDeleteShopListing,
  localDeleteTransaction,
  localFulfillNeedsItem,
  localInstantiateRecipe,
  localListBuildOnShop,
  localListUsedPcOnShop,
  localSellMultipleShopListings,
  localSellShopListing,
  localUpdateShopListingPrice,
  localUpdateSettings,
  localUpdateUsedPc,
  resetLocalToFresh,
} from './localStore.ts';
import { createDemoWorkshopState } from './seedData.ts';
import {
  canSellShopListingOnDate,
  computeShopDisplaySummary,
  getEarliestShopSaleDate,
  getEligibleShopListingsForDate,
} from './shopDisplay.ts';

test('Strict cash basis: penjualan_rakitan and penjualan_pc_bekas credit Kas immediately without Piutang', () => {
  let state = localUpdateSettings(resetLocalToFresh(), { currentDate: '2022-10-11' });
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'modal_awal',
    description: 'Modal Awal',
    category: 'Modal',
    nominal: 10000,
  });

  const beforeBs = computeBalanceSheet(state.transactions, '2022-10-11');
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'penjualan_rakitan',
    description: 'Jual Rakitan Tunai',
    category: 'Komputer Rakitan',
    nominal: 2500,
  });

  const bsAfter = computeBalanceSheet(state.transactions, '2022-10-11');
  const isAfter = computeIncomeStatement(state.transactions, '2022-10-11', '2022-10-11');
  assert.equal(bsAfter.kas, beforeBs.kas + 2500);
  assert.equal(isAfter.pendapatanDagang, 2500);
  assert.equal(bsAfter.isBalanced, true);
  assert.equal('piutangUsaha' in bsAfter, false);
});

test('Listing Ready To Sell build and UsedPc on Shop Display causes zero revenue/cash impact until sold', () => {
  let state = createDemoWorkshopState('2022-10-11');
  const startBs = computeBalanceSheet(state.transactions);
  const startIs = computeIncomeStatement(state.transactions);

  // 1. Complete a small custom PC build (all parts installed -> Ready To Sell)
  const stockParts = state.parts.filter((p) => p.stock >= 1).slice(0, 2);
  assert.equal(stockParts.length, 2);

  state = localInstantiateRecipe(state, state.recipes[0].id, 'Etalase Gaming A');
  const targetBatchNeeds = state.needsItems.filter((n) => n.customerLabel === 'Etalase Gaming A');
  const keepIds = new Set(targetBatchNeeds.slice(0, 2).map((n) => n.id));
  state = {
    ...state,
    needsItems: state.needsItems.filter(
      (n) => n.customerLabel !== 'Etalase Gaming A' || keepIds.has(n.id)
    ),
  };
  for (const item of state.needsItems.filter((n) => n.customerLabel === 'Etalase Gaming A')) {
    const matched = state.parts.find(
      (p) => p.name.toLowerCase() === item.partName.toLowerCase() && p.stock >= item.qty
    );
    if (matched) {
      state = localFulfillNeedsItem(state, item.id, 'use_stock', undefined, '2022-10-11', 'rakit');
    } else {
      state = {
        ...state,
        needsItems: state.needsItems.map((n) =>
          n.id === item.id ? { ...n, status: 'completed', action: 'use_stock' } : n
        ),
      };
    }
  }

  const readyIds = state.needsItems
    .filter((n) => n.customerLabel === 'Etalase Gaming A')
    .map((n) => n.id);
  const bsBeforeList = computeBalanceSheet(state.transactions);
  const isBeforeList = computeIncomeStatement(state.transactions);

  state = localListBuildOnShop(state, {
    needsIds: readyIds,
    name: 'Etalase Gaming A',
    listingPrice: 2200,
    listedDate: '2022-10-11',
  });

  // Zero cash/revenue entry on listing; build needs moved out of active build list
  assert.equal(computeBalanceSheet(state.transactions).kas, bsBeforeList.kas);
  assert.equal(computeIncomeStatement(state.transactions).pendapatanDagang, isBeforeList.pendapatanDagang);
  assert.equal(computeBalanceSheet(state.transactions).isBalanced, true);
  assert.equal(
    state.needsItems.some((n) => n.customerLabel === 'Etalase Gaming A'),
    false
  );
  const rakitListing = (state.shopListings || []).find((l) => l.name === 'Etalase Gaming A')!;
  assert.ok(rakitListing);
  assert.equal(rakitListing.status, 'listed');
  assert.equal(rakitListing.listingPrice, 2200);

  // 2. Also list a ready UsedPc on Shop Display
  state = localUpdateUsedPc(state, state.usedPcs[0].id, { status: 'ready' });
  const usedPcId = state.usedPcs[0].id;
  state = localListUsedPcOnShop(state, {
    usedPcId,
    listingPrice: 520,
    listedDate: '2022-10-11',
  });

  const updatedPc = state.usedPcs.find((u) => u.id === usedPcId)!;
  assert.equal(updatedPc.status, 'listed');
  assert.equal(computeBalanceSheet(state.transactions).kas, bsBeforeList.kas);
  assert.equal(computeBalanceSheet(state.transactions).isBalanced, true);

  // Price edit works while listed
  state = localUpdateShopListingPrice(state, rakitListing.id, 2400);
  assert.equal(
    (state.shopListings || []).find((l) => l.id === rakitListing.id)?.listingPrice,
    2400
  );

  assert.equal(startBs.kas > 0, true);
  assert.equal(startIs.pendapatanDagang >= 0, true);
});

test('Withdrawing from Shop Display restores Ready To Sell build and Ready UsedPc cleanly', () => {
  let state = createDemoWorkshopState('2022-10-11');
  const demoListing = (state.shopListings || [])[0];
  assert.equal(demoListing.sourceType, 'rakit');

  // Withdraw rakit listing -> restores completed needs items back to Ready To Sell
  state = localDeleteShopListing(state, demoListing.id);
  assert.equal((state.shopListings || []).some((l) => l.id === demoListing.id), false);
  const restoredNeeds = state.needsItems.filter((n) => n.customerLabel === demoListing.name);
  assert.ok(restoredNeeds.length > 0);
  assert.ok(restoredNeeds.every((n) => n.status === 'completed' && n.jobType === 'rakit'));

  // List & withdraw UsedPc -> restores status back to 'ready'
  const pcId = state.usedPcs[0].id;
  state = localUpdateUsedPc(state, pcId, { status: 'ready' });
  state = localListUsedPcOnShop(state, { usedPcId: pcId, listingPrice: 490 });
  const pcListing = (state.shopListings || []).find((l) => l.usedPcId === pcId)!;
  assert.equal(state.usedPcs.find((u) => u.id === pcId)?.status, 'listed');

  state = localDeleteShopListing(state, pcListing.id);
  assert.equal(state.usedPcs.find((u) => u.id === pcId)?.status, 'ready');
  assert.equal((state.shopListings || []).some((l) => l.usedPcId === pcId), false);
});

test('Same-day sale is blocked and next-working-day calendar respects Friday-to-Monday skip', () => {
  assert.equal(getEarliestShopSaleDate('2022-10-14'), '2022-10-17');
  assert.equal(
    canSellShopListingOnDate({ status: 'listed', listedDate: '2022-10-14' }, '2022-10-14'),
    false
  );
  assert.equal(
    canSellShopListingOnDate({ status: 'listed', listedDate: '2022-10-14' }, '2022-10-16'),
    false
  );
  assert.equal(
    canSellShopListingOnDate({ status: 'listed', listedDate: '2022-10-14' }, '2022-10-17'),
    true
  );

  let state = createDemoWorkshopState('2022-10-14');
  const listing = (state.shopListings || [])[0];
  assert.throws(
    () => localSellShopListing(state, listing.id, { date: '2022-10-14' }),
    /hari kerja berikutnya/i
  );

  // Manual sale on earliest working date (Monday 2022-10-17) succeeds strictly for cash
  state = localUpdateSettings(state, { currentDate: '2022-10-14' });
  const afterManual = localSellShopListing(state, listing.id, { date: '2022-10-17' });
  const sold = (afterManual.shopListings || []).find((l) => l.id === listing.id)!;
  assert.equal(sold.status, 'sold');
  assert.equal(sold.saleDate, '2022-10-17');
  const tx = afterManual.transactions.find((t) => t.id === sold.saleTxId)!;
  assert.equal(tx.isPaid, true);
  assert.equal(tx.paidDate, '2022-10-17');
  assert.equal(computeBalanceSheet(afterManual.transactions).isBalanced, true);
});

test('Unsold PCs stay listed across working days, and >1 PCs can be sold together next day or later into Pendapatan Dagang', () => {
  // Start on 2022-10-11 with 3 PCs in Etalase Toko
  let state = createDemoWorkshopState('2022-10-11');
  const pc1Id = state.usedPcs[0].id;
  state = localUpdateUsedPc(state, pc1Id, { status: 'ready' });
  state = localListUsedPcOnShop(state, {
    usedPcId: pc1Id,
    listingPrice: 550,
    listedDate: '2022-10-11',
  });

  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'pembelian_pc_bekas',
    description: 'Beli PC Bekas Extra',
    category: 'PC Bekas',
    nominal: 300,
    usedPcName: 'PC Office Backup',
  });
  const pc2Id = state.usedPcs.find((u) => u.name === 'PC Office Backup')!.id;
  state = localUpdateUsedPc(state, pc2Id, { status: 'ready' });
  state = localListUsedPcOnShop(state, {
    usedPcId: pc2Id,
    listingPrice: 600,
    listedDate: '2022-10-11',
  });

  const summaryDay0 = computeShopDisplaySummary(state.shopListings || [], '2022-10-11');
  assert.equal(summaryDay0.activeCount, 3);
  assert.equal(summaryDay0.readyToSellCount, 0);
  assert.equal(getEligibleShopListingsForDate(state.shopListings || [], '2022-10-11').length, 0);

  const bsBefore = computeBalanceSheet(state.transactions);
  const isBefore = computeIncomeStatement(state.transactions, '2022-10-01', '2022-10-31');

  // 1) Advance to 2022-10-12: advancing day must NOT force-sell any PC; all 3 stay on display ready to sell!
  const day1State = localAdvanceDay(state, 1);
  assert.equal(day1State.settings.currentDate, '2022-10-12');
  assert.equal((day1State.shopListings || []).filter((l) => l.status === 'listed').length, 3);
  assert.equal((day1State.shopListings || []).filter((l) => l.status === 'sold').length, 0);
  assert.equal(computeBalanceSheet(day1State.transactions).kas, bsBefore.kas);
  assert.equal(getEligibleShopListingsForDate(day1State.shopListings || [], '2022-10-12').length, 3);

  const recapDay1NoSale = computeDailyRecap(state, day1State, '2022-10-11', '2022-10-12');
  assert.equal(recapDay1NoSale.shopDisplay.newlySoldItems.length, 0);
  assert.equal(recapDay1NoSale.shopDisplay.activeCount, 3);

  // 2) On 2022-10-12, customer buys MORE THAN ONE (>1) displayed PC: Workstation ($2350) AND PC Office Backup ($600 -> bargained to $620).
  //    The 3rd PC (pc1Id) is unsold so it stays in Etalase Toko!
  const demoListing = (day1State.shopListings || []).find((l) => l.name === 'Workstation Creator #PC-02')!;
  const backupListing = (day1State.shopListings || []).find((l) => l.usedPcId === pc2Id)!;

  const afterTwoSoldDay1 = localSellMultipleShopListings(
    day1State,
    [
      { listingId: demoListing.id },
      { listingId: backupListing.id, listingPrice: 620 },
    ],
    '2022-10-12'
  );

  assert.equal((afterTwoSoldDay1.shopListings || []).filter((l) => l.status === 'sold').length, 2);
  const remainingDay1 = (afterTwoSoldDay1.shopListings || []).filter((l) => l.status === 'listed');
  assert.equal(remainingDay1.length, 1);
  assert.equal(remainingDay1[0].usedPcId, pc1Id);
  assert.equal(
    computeBalanceSheet(afterTwoSoldDay1.transactions).kas,
    bsBefore.kas + 2350 + 620
  );
  assert.equal(
    computeIncomeStatement(afterTwoSoldDay1.transactions, '2022-10-01', '2022-10-31').pendapatanDagang,
    isBefore.pendapatanDagang + 2350 + 620
  );
  assert.equal(computeBalanceSheet(afterTwoSoldDay1.transactions).isBalanced, true);

  // 3) Advance to 2022-10-13 -> remaining 1 PC stays listed until finally sold on 2022-10-13
  const day2State = localAdvanceDay(afterTwoSoldDay1, 1);
  assert.equal(day2State.settings.currentDate, '2022-10-13');
  assert.equal((day2State.shopListings || []).filter((l) => l.status === 'listed').length, 1);

  const thirdSoldState = localSellShopListing(day2State, remainingDay1[0].id, {
    date: '2022-10-13',
  });
  assert.equal((thirdSoldState.shopListings || []).filter((l) => l.status === 'sold').length, 3);
  assert.equal((thirdSoldState.shopListings || []).filter((l) => l.status === 'listed').length, 0);
  assert.equal(thirdSoldState.usedPcs.find((u) => u.id === pc1Id)?.status, 'sold');
  assert.equal(
    computeBalanceSheet(thirdSoldState.transactions).kas,
    bsBefore.kas + 2350 + 620 + 550
  );
  assert.equal(computeBalanceSheet(thirdSoldState.transactions).isBalanced, true);

  // Deleting the 3rd sale transaction reverts that unit back to Etalase Toko ('listed')
  const thirdSaleTxId = (thirdSoldState.shopListings || []).find((l) => l.usedPcId === pc1Id)!.saleTxId!;
  const afterDeleteSale = localDeleteTransaction(thirdSoldState, thirdSaleTxId);
  assert.equal(
    (afterDeleteSale.shopListings || []).find((l) => l.usedPcId === pc1Id)?.status,
    'listed'
  );
  assert.equal(afterDeleteSale.usedPcs.find((u) => u.id === pc1Id)?.status, 'listed');
  assert.equal(computeBalanceSheet(afterDeleteSale.transactions).isBalanced, true);
});

test('Refurbished Used PC sold via Etalase avoids double-counting repairPartsCost in HPP or negative Persediaan PC Bekas', () => {
  let state = localUpdateSettings(resetLocalToFresh(), { currentDate: '2022-10-11' });
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'modal_awal',
    description: 'Modal Awal',
    category: 'Modal',
    nominal: 5000,
  });
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'pembelian_part',
    description: 'Beli PSU',
    category: 'PSU',
    nominal: 105,
    partName: 'Corsair RM750e',
    partCategory: 'PSU',
    qty: 1,
    unitPrice: 105,
  });
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'pembelian_pc_bekas',
    description: 'Beli PC Bekas OptiPlex',
    category: 'PC Bekas',
    nominal: 280,
    usedPcName: 'Dell OptiPlex Bekas',
  });

  const pc = state.usedPcs[0];
  const part = state.parts[0];
  state = localUpdateUsedPc(state, pc.id, { status: 'in_repair' });
  state = localCreateTransaction(state, {
    date: '2022-10-11',
    type: 'pemakaian_part',
    description: 'Pasang PSU pengganti',
    category: part.category,
    nominal: 105,
    partId: part.id,
    partName: part.name,
    partCategory: part.category,
    qty: 1,
    unitPrice: 105,
    usageContext: 'rekondisi',
    usedPcId: pc.id,
  });

  state = localUpdateUsedPc(state, pc.id, { status: 'ready' });
  state = localListUsedPcOnShop(state, {
    usedPcId: pc.id,
    listingPrice: 520,
    listedDate: '2022-10-11',
  });

  const listing = (state.shopListings || [])[0];
  assert.equal(listing.costBasis, 385);

  const afterSale = localSellShopListing(state, listing.id, { date: '2022-10-12' });
  const isReport = computeIncomeStatement(afterSale.transactions);
  const bsReport = computeBalanceSheet(afterSale.transactions);

  assert.equal(isReport.pendapatanDagang, 520);
  assert.equal(isReport.hpp, 385);
  assert.equal(isReport.labaBersih, 135);
  assert.equal(bsReport.persediaanPcBekas, 0);
  assert.equal(bsReport.isBalanced, true);
});

