import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoWorkshopState } from './seedData.ts';
import {
  buildCashFlowAndDeliveryProjection,
  buildPartStockLedger,
} from './stockAndForecast';

test('buildPartStockLedger reconstructs running stock balance, excludes in-transit purchases, and lists arrivals', () => {
  const seed = createDemoWorkshopState('2022-10-11');
  const targetPart = seed.parts[0];
  const ledger = buildPartStockLedger(
    {
      ...seed,
      pendingDeliveries: [
        {
          id: 99,
          orderDate: seed.settings.currentDate!,
          arrivalDate: '2022-10-12',
          deliveryType: 'next_day',
          shippingFee: 0,
          status: 'in_transit',
          items: [
            {
              partId: targetPart.id,
              partName: targetPart.name,
              category: targetPart.category,
              qty: 3,
              unitPrice: targetPart.buyPrice,
              needsItemId: null,
              customerLabel: null,
            },
          ],
        },
      ],
      transactions: [
        ...seed.transactions,
        {
          id: 9001,
          date: '2022-10-11',
          type: 'pembelian_part',
          description: 'In-transit test purchase',
          category: targetPart.category,
          nominal: targetPart.buyPrice * 3,
          partId: targetPart.id,
          partName: targetPart.name,
          partCategory: targetPart.category,
          qty: 3,
          unitPrice: targetPart.buyPrice,
          isPaid: true,
          deliveryStatus: 'in_transit',
          arrivalDate: '2022-10-12',
        },
      ],
    },
    targetPart.id
  );

  assert.ok(ledger);
  assert.equal(ledger.partId, targetPart.id);
  assert.equal(ledger.currentStock, targetPart.stock);
  assert.equal(ledger.inTransitQty, 3);
  assert.equal(ledger.inTransitArrivals.length, 1);
  assert.equal(ledger.entriesChronological.some((e) => e.txId === 9001), false);

  if (ledger.entriesChronological.length > 0) {
    const last = ledger.entriesChronological[ledger.entriesChronological.length - 1];
    assert.equal(last.balanceAfter, targetPart.stock);
    assert.equal(ledger.entriesNewestFirst[0].id, last.id);
  }
});

test('buildPartStockLedger returns null for unknown partId and reconciles stock adjustments accurately', () => {
  const seed = createDemoWorkshopState('2022-10-11');
  assert.equal(buildPartStockLedger(seed, 999999), null);

  const part = seed.parts[2];
  const adjustedState = {
    ...seed,
    parts: seed.parts.map((p) => (p.id === part.id ? { ...p, stock: p.stock - 1 } : p)),
    transactions: [
      ...seed.transactions,
      {
        id: 9901,
        date: '2022-10-11',
        type: 'koreksi_stok',
        description: `Koreksi Stok ${part.name} (-1): Uji audit`,
        category: part.category,
        nominal: -part.buyPrice,
        partId: part.id,
        partName: part.name,
        partCategory: part.category,
        qty: -1,
        unitPrice: part.buyPrice,
        isPaid: true,
      },
    ],
  };

  const ledger = buildPartStockLedger(adjustedState, part.id);
  assert.ok(ledger);
  const last = ledger.entriesChronological[ledger.entriesChronological.length - 1];
  assert.equal(last.direction, 'adjust');
  assert.equal(last.deltaQty, -1);
  assert.equal(last.balanceAfter, part.stock - 1);
});

test('buildCashFlowAndDeliveryProjection projects net cash, shortfalls, and sorted timeline events', () => {
  const seed = createDemoWorkshopState('2022-10-11');
  const baseProjection = buildCashFlowAndDeliveryProjection(seed, 'all');

  assert.ok(baseProjection.currentCash > 0);
  assert.equal(
    baseProjection.projectedNetCash,
    baseProjection.currentCash -
      baseProjection.cartPendingTotal -
      baseProjection.unorderedNeedsEstimateTotal
  );
  assert.ok(baseProjection.events.some((e) => e.kind === 'order_arrival' || e.kind === 'order_deadline'));

  const withCartAndShipment = {
    ...seed,
    cartItems: [
      {
        id: 1,
        partId: seed.parts[0].id,
        partName: seed.parts[0].name,
        category: seed.parts[0].category,
        qty: 2,
        unitPrice: 200,
      },
    ],
    pendingDeliveries: [
      {
        id: 77,
        orderDate: '2022-10-11',
        arrivalDate: '2022-10-25',
        deliveryType: 'next_day' as const,
        shippingFee: 0,
        status: 'in_transit' as const,
        items: [
          {
            partId: seed.parts[0].id,
            partName: seed.parts[0].name,
            category: seed.parts[0].category,
            qty: 2,
            unitPrice: 200,
          },
        ],
      },
    ],
  };

  const proj7d = buildCashFlowAndDeliveryProjection(withCartAndShipment, 7);
  const projAll = buildCashFlowAndDeliveryProjection(withCartAndShipment, 'all');

  assert.equal(projAll.cartPendingTotal, 400);
  assert.equal(projAll.inTransitUnitsTotal, 2);
  assert.equal(proj7d.events.some((e) => e.id === 'delivery-77'), false);
  assert.equal(projAll.events.some((e) => e.id === 'delivery-77'), true);
});
