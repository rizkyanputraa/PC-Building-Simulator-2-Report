import {
  computeAggregatePartShortfalls,
  computeBalanceSheet,
  getOrderWorkReadiness,
  isEquipmentCartItem,
  type TransactionRecord,
} from './accounting.ts';
import { DEFAULT_START_DATE_ISO, TRANSACTION_TYPE_META } from './constants.ts';
import type {
  NeedsItemRecord,
  PendingDeliveryRecord,
  ServiceOrderRecord,
  WorkshopState,
} from './seedData.ts';

export type StockMutationDirection = 'in' | 'out' | 'adjust';

export interface StockLedgerEntry {
  id: string;
  txId: number | null;
  date: string;
  type: string;
  direction: StockMutationDirection;
  deltaQty: number;
  unitCost: number;
  valueDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  usageContext: string | null;
  notes: string | null;
}

export interface PartStockLedgerReport {
  partId: number;
  partName: string;
  category: string;
  currentStock: number;
  buyPrice: number;
  inventoryValue: number;
  openingStock: number;
  totalInQty: number;
  totalOutQty: number;
  totalAdjustQty: number;
  inTransitQty: number;
  inTransitArrivals: Array<{
    deliveryId: number;
    orderDate: string;
    arrivalDate: string;
    qty: number;
    unitPrice: number;
    customerLabel: string | null;
  }>;
  pendingNeedsQty: number;
  pendingNeedsList: NeedsItemRecord[];
  inCartQty: number;
  entriesChronological: StockLedgerEntry[];
  entriesNewestFirst: StockLedgerEntry[];
}

function normalizePartKey(name: string | null | undefined): string {
  return (name || '').trim().toLowerCase();
}

function transactionMatchesPart(
  tx: TransactionRecord,
  partId: number,
  normalizedName: string
): boolean {
  if (tx.partId != null && tx.partId === partId) return true;
  if (tx.partId != null && tx.partId !== partId) {
    // Still fallback by exact normalized name only if partId wasn't stored consistently
    return normalizePartKey(tx.partName) === normalizedName && normalizedName.length > 0;
  }
  return normalizePartKey(tx.partName) === normalizedName && normalizedName.length > 0;
}

/**
 * Builds a complete chronological Stock Card / Mutation Ledger for a single part.
 */
export function buildPartStockLedger(
  state: WorkshopState,
  partId: number
): PartStockLedgerReport | null {
  const part = state.parts.find((p) => p.id === partId);
  if (!part) return null;

  const normName = normalizePartKey(part.name);

  const matchingTx = [...state.transactions]
    .filter((tx) => {
      if (!transactionMatchesPart(tx, part.id, normName)) return false;
      if (tx.type === 'pembelian_part') {
        return tx.deliveryStatus !== 'in_transit';
      }
      if (tx.type === 'pemakaian_part') return true;
      if (tx.type === 'penjualan_part') {
        return tx.usageContext !== 'jual_manual';
      }
      if (tx.type === 'koreksi_stok') return true;
      return false;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.id - b.id;
    });

  let netTxQty = 0;
  const rawMovements = matchingTx.map((tx) => {
    let deltaQty = 0;
    let direction: StockMutationDirection = 'adjust';
    let valueDelta = 0;
    let unitCost = tx.unitPrice ?? part.buyPrice;

    if (tx.type === 'pembelian_part') {
      const qty = Math.abs(tx.qty ?? 1);
      deltaQty = qty;
      direction = 'in';
      valueDelta = Math.abs(tx.nominal);
      unitCost = qty > 0 ? Math.round(Math.abs(tx.nominal) / qty) : unitCost;
    } else if (tx.type === 'pemakaian_part') {
      const qty = Math.abs(tx.qty ?? 1);
      deltaQty = -qty;
      direction = 'out';
      valueDelta = -Math.abs(tx.nominal);
      unitCost = qty > 0 ? Math.round(Math.abs(tx.nominal) / qty) : unitCost;
    } else if (tx.type === 'penjualan_part') {
      const qty = Math.abs(tx.qty ?? 1);
      deltaQty = -qty;
      direction = 'out';
      const costTotal = qty * (tx.unitPrice ?? part.buyPrice);
      valueDelta = -costTotal;
      unitCost = tx.unitPrice ?? part.buyPrice;
    } else if (tx.type === 'koreksi_stok') {
      const inferredQty =
        tx.qty != null && tx.qty !== 0
          ? tx.qty
          : tx.nominal >= 0
            ? Math.max(1, Math.round(Math.abs(tx.nominal) / Math.max(1, part.buyPrice)))
            : -Math.max(1, Math.round(Math.abs(tx.nominal) / Math.max(1, part.buyPrice)));
      deltaQty = inferredQty;
      direction = 'adjust';
      valueDelta = tx.nominal;
    }

    netTxQty += deltaQty;
    return {
      tx,
      deltaQty,
      direction,
      valueDelta,
      unitCost,
    };
  });

  const openingStock = part.stock - netTxQty;
  let runningBalance = openingStock;

  let totalInQty = 0;
  let totalOutQty = 0;
  let totalAdjustQty = 0;

  const entriesChronological: StockLedgerEntry[] = rawMovements.map((m) => {
    const balanceBefore = runningBalance;
    const balanceAfter = runningBalance + m.deltaQty;
    runningBalance = balanceAfter;

    if (m.direction === 'in') totalInQty += m.deltaQty;
    else if (m.direction === 'out') totalOutQty += Math.abs(m.deltaQty);
    else totalAdjustQty += m.deltaQty;

    return {
      id: `tx-${m.tx.id}`,
      txId: m.tx.id,
      date: m.tx.date,
      type: m.tx.type,
      direction: m.direction,
      deltaQty: m.deltaQty,
      unitCost: m.unitCost,
      valueDelta: m.valueDelta,
      balanceBefore,
      balanceAfter,
      description:
        m.tx.description ||
        TRANSACTION_TYPE_META[m.tx.type as keyof typeof TRANSACTION_TYPE_META]?.label ||
        m.tx.type,
      usageContext: m.tx.usageContext ?? null,
      notes: m.tx.notes ?? null,
    };
  });

  const inTransitArrivals: PartStockLedgerReport['inTransitArrivals'] = [];
  let inTransitQty = 0;
  for (const del of state.pendingDeliveries || []) {
    if (del.status !== 'in_transit') continue;
    for (const item of del.items) {
      if (isEquipmentCartItem(item)) continue;
      const matches =
        (item.partId != null && item.partId === part.id) ||
        normalizePartKey(item.partName) === normName;
      if (!matches) continue;
      inTransitQty += item.qty;
      inTransitArrivals.push({
        deliveryId: del.id,
        orderDate: del.orderDate,
        arrivalDate: del.arrivalDate,
        qty: item.qty,
        unitPrice: item.unitPrice,
        customerLabel: item.customerLabel ?? null,
      });
    }
  }

  // Fallback for legacy in-transit pembelian_part transactions without PendingDeliveryRecord
  if (inTransitArrivals.length === 0) {
    for (const tx of state.transactions) {
      if (
        tx.type === 'pembelian_part' &&
        tx.deliveryStatus === 'in_transit' &&
        transactionMatchesPart(tx, part.id, normName)
      ) {
        const qty = Math.abs(tx.qty ?? 1);
        inTransitQty += qty;
        inTransitArrivals.push({
          deliveryId: tx.id,
          orderDate: tx.date,
          arrivalDate: tx.arrivalDate || tx.date,
          qty,
          unitPrice: tx.unitPrice ?? part.buyPrice,
          customerLabel: null,
        });
      }
    }
  }

  inTransitArrivals.sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate));

  const pendingNeedsList = (state.needsItems || []).filter(
    (n) => n.status === 'pending' && normalizePartKey(n.partName) === normName
  );
  const pendingNeedsQty = pendingNeedsList.reduce((sum, n) => sum + Math.max(0, n.qty), 0);

  const inCartQty = (state.cartItems || [])
    .filter(
      (c) =>
        !isEquipmentCartItem(c) &&
        ((c.partId != null && c.partId === part.id) || normalizePartKey(c.partName) === normName)
    )
    .reduce((sum, c) => sum + Math.max(0, c.qty), 0);

  return {
    partId: part.id,
    partName: part.name,
    category: part.category,
    currentStock: part.stock,
    buyPrice: part.buyPrice,
    inventoryValue: part.stock * part.buyPrice,
    openingStock,
    totalInQty,
    totalOutQty,
    totalAdjustQty,
    inTransitQty,
    inTransitArrivals,
    pendingNeedsQty,
    pendingNeedsList,
    inCartQty,
    entriesChronological,
    entriesNewestFirst: [...entriesChronological].reverse(),
  };
}

export type TimelineHorizon = 7 | 14 | 30 | 'all';

export type CashFlowEventKind =
  | 'part_delivery'
  | 'order_arrival'
  | 'order_deadline'
  | 'cart_pending'
  | 'needs_shortfall';

export interface CashFlowTimelineEvent {
  id: string;
  kind: CashFlowEventKind;
  date: string;
  daysFromToday: number;
  titleId: string;
  titleEn: string;
  subtitleId: string;
  subtitleEn: string;
  cashImpact: number;
  qtyCount?: number;
  urgency: 'overdue' | 'today' | 'upcoming' | 'immediate';
  sourceTab: 'persediaan' | 'pesanan' | 'kebutuhan' | 'transaksi';
  sourceId?: number;
}

export interface CashFlowAndDeliveryProjection {
  referenceDate: string;
  currentCash: number;
  activeOrdersCount: number;
  activeOrdersEstimatedBudgetTotal: number;
  cartItemsCount: number;
  cartPendingTotal: number;
  shortfallNeedsCount: number;
  unorderedNeedsEstimateTotal: number;
  inTransitDeliveriesCount: number;
  inTransitUnitsTotal: number;
  inTransitValueTotal: number;
  projectedNetCash: number;
  projectedWithActiveOrdersCash: number;
  cashDeltaFromCurrent: number;
  runwayStatus: 'surplus' | 'tight' | 'deficit';
  events: CashFlowTimelineEvent[];
}

function diffCalendarDaysUTC(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromMs = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const toMs = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((toMs - fromMs) / 86400000);
}

/**
 * Builds Cash Flow Runway projection and unified Delivery/Order timeline.
 */
export function buildCashFlowAndDeliveryProjection(
  state: WorkshopState,
  horizon: TimelineHorizon = 'all'
): CashFlowAndDeliveryProjection {
  const referenceDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const parts = state.parts || [];
  const transactions = state.transactions || [];
  const pendingDeliveries: PendingDeliveryRecord[] = state.pendingDeliveries || [];
  const serviceOrders: ServiceOrderRecord[] = state.serviceOrders || [];
  const needsItems: NeedsItemRecord[] = state.needsItems || [];
  const cartItems = state.cartItems || [];

  const balanceSheet = computeBalanceSheet(transactions, referenceDate);
  const currentCash = balanceSheet.kas;

  const events: CashFlowTimelineEvent[] = [];

  // 1. In-transit component deliveries
  const activeDeliveries = pendingDeliveries.filter((d) => d.status === 'in_transit');
  let inTransitUnitsTotal = 0;
  let inTransitValueTotal = 0;

  for (const del of activeDeliveries) {
    const qtySum = del.items.reduce((s, it) => s + Math.max(0, it.qty), 0);
    const valSum = del.items.reduce((s, it) => s + Math.max(0, it.qty) * it.unitPrice, 0);
    inTransitUnitsTotal += qtySum;
    inTransitValueTotal += valSum;

    const daysDiff = diffCalendarDaysUTC(referenceDate, del.arrivalDate);
    const previewNames = del.items
      .slice(0, 2)
      .map((it) => `${it.qty}× ${it.partName}`)
      .join(', ');
    const moreCount = del.items.length > 2 ? ` (+${del.items.length - 2})` : '';

    const isAllEquipment =
      del.items.length > 0 && del.items.every((it) => isEquipmentCartItem(it));

    events.push({
      id: `delivery-${del.id}`,
      kind: 'part_delivery',
      date: del.arrivalDate,
      daysFromToday: daysDiff,
      titleId: isAllEquipment
        ? `Pengiriman Peralatan / Kabel #${del.id} Tiba`
        : `Pengiriman Komponen #${del.id} Tiba`,
      titleEn: isAllEquipment
        ? `Equipment / Cable Shipment #${del.id} Arrives`
        : `Component Shipment #${del.id} Arrives`,
      subtitleId: `${qtySum} unit: ${previewNames}${moreCount}`,
      subtitleEn: `${qtySum} units: ${previewNames}${moreCount}`,
      cashImpact: 0,
      qtyCount: qtySum,
      urgency: daysDiff < 0 ? 'overdue' : daysDiff === 0 ? 'today' : 'upcoming',
      sourceTab: isAllEquipment ? 'transaksi' : 'persediaan',
      sourceId: del.id,
    });
  }

  // Fallback for legacy in-transit pembelian_part tx when pendingDeliveries isn't populated
  if (activeDeliveries.length === 0) {
    for (const tx of transactions) {
      if (tx.type === 'pembelian_part' && tx.deliveryStatus === 'in_transit') {
        const arrival = tx.arrivalDate || tx.date;
        const qtySum = Math.abs(tx.qty ?? 1);
        const daysDiff = diffCalendarDaysUTC(referenceDate, arrival);
        inTransitUnitsTotal += qtySum;
        inTransitValueTotal += Math.abs(tx.nominal);

        events.push({
          id: `delivery-tx-${tx.id}`,
          kind: 'part_delivery',
          date: arrival,
          daysFromToday: daysDiff,
          titleId: `Pengiriman ${tx.partName || tx.description}`,
          titleEn: `Shipment ${tx.partName || tx.description}`,
          subtitleId: `${qtySum} unit · Dibeli ${tx.date}`,
          subtitleEn: `${qtySum} units · Ordered ${tx.date}`,
          cashImpact: 0,
          qtyCount: qtySum,
          urgency: daysDiff < 0 ? 'overdue' : daysDiff === 0 ? 'today' : 'upcoming',
          sourceTab: 'persediaan',
          sourceId: tx.id,
        });
      }
    }
  }

  // 2. Active service orders (unit arrival & deadlines)
  const activeOrders = serviceOrders.filter((o) => o.status !== 'completed');
  let activeOrdersEstimatedBudgetTotal = 0;

  for (const order of activeOrders) {
    if (order.maxBudget != null && order.maxBudget > 0) {
      activeOrdersEstimatedBudgetTotal += order.maxBudget;
    }

    const readiness = getOrderWorkReadiness(order.orderDate, referenceDate);
    if (order.status === 'pending' && readiness.isWaitingDelivery) {
      const daysDiff = diffCalendarDaysUTC(referenceDate, readiness.earliestWorkDate);
      events.push({
        id: `order-arrival-${order.id}`,
        kind: 'order_arrival',
        date: readiness.earliestWorkDate,
        daysFromToday: daysDiff,
        titleId: `Unit PC Pelanggan Tiba (#${order.id})`,
        titleEn: `Client PC Arrives (#${order.id})`,
        subtitleId: `${order.customerName} · ${order.serviceCategory}`,
        subtitleEn: `${order.customerName} · ${order.serviceCategory}`,
        cashImpact: 0,
        urgency: daysDiff <= 0 ? 'today' : 'upcoming',
        sourceTab: 'pesanan',
        sourceId: order.id,
      });
    }

    if (order.deadlineDate) {
      const daysDiff = diffCalendarDaysUTC(referenceDate, order.deadlineDate);
      events.push({
        id: `order-deadline-${order.id}`,
        kind: 'order_deadline',
        date: order.deadlineDate,
        daysFromToday: daysDiff,
        titleId: `Tenggat Pesanan #${order.id} (${order.customerName})`,
        titleEn: `Order #${order.id} Deadline (${order.customerName})`,
        subtitleId: order.serviceCategory,
        subtitleEn: order.serviceCategory,
        cashImpact: order.maxBudget != null && order.maxBudget > 0 ? order.maxBudget : 0,
        urgency: daysDiff < 0 ? 'overdue' : daysDiff === 0 ? 'today' : 'upcoming',
        sourceTab: 'pesanan',
        sourceId: order.id,
      });
    }
  }

  // 3. Cart pending checkout
  const cartPendingTotal = cartItems.reduce(
    (sum, item) => sum + Math.max(0, item.qty) * Math.max(0, item.unitPrice),
    0
  );
  if (cartItems.length > 0 && cartPendingTotal > 0) {
    const cartUnits = cartItems.reduce((sum, item) => sum + Math.max(0, item.qty), 0);
    events.push({
      id: 'cart-pending',
      kind: 'cart_pending',
      date: referenceDate,
      daysFromToday: 0,
      titleId: `Keranjang Pembelian (${cartItems.length} item / ${cartUnits} unit)`,
      titleEn: `Parts Cart Pending Checkout (${cartItems.length} items / ${cartUnits} units)`,
      subtitleId: 'Menunggu checkout dari kas bengkel',
      subtitleEn: 'Awaiting checkout from workshop cash',
      cashImpact: -cartPendingTotal,
      qtyCount: cartUnits,
      urgency: 'immediate',
      sourceTab: 'persediaan',
    });
  }

  // 5. Unordered component needs (real shortfall excluding stock, cart, in-transit)
  const shortfalls = computeAggregatePartShortfalls(
    needsItems,
    parts,
    cartItems,
    pendingDeliveries
  );
  const partPriceMap = new Map<string, number>();
  for (const p of parts) {
    partPriceMap.set(normalizePartKey(p.name), p.buyPrice);
  }
  const needCostMap = new Map<string, number>();
  for (const n of needsItems) {
    if (n.status !== 'completed' && n.buyPrice != null && n.buyPrice > 0) {
      needCostMap.set(normalizePartKey(n.partName), n.buyPrice);
    }
  }

  let unorderedNeedsEstimateTotal = 0;
  let shortfallNeedsCount = 0;

  for (const agg of shortfalls.values()) {
    if (agg.remainingToOrder <= 0) continue;

    const unitCost =
      partPriceMap.get(agg.partKey) ?? needCostMap.get(agg.partKey) ?? 0;
    const estCost = agg.remainingToOrder * unitCost;
    unorderedNeedsEstimateTotal += estCost;
    shortfallNeedsCount += 1;

    const sourceSummary = agg.sourceLabels.slice(0, 2).join(', ');
    const moreSources = agg.sourceLabels.length > 2 ? ` (+${agg.sourceLabels.length - 2})` : '';

    events.push({
      id: `need-shortfall-${agg.firstNeedsItemId}`,
      kind: 'needs_shortfall',
      date: referenceDate,
      daysFromToday: 0,
      titleId: `Kekurangan Stok: ${agg.remainingToOrder}× ${agg.partName}`,
      titleEn: `Part Shortfall: ${agg.remainingToOrder}× ${agg.partName}`,
      subtitleId: sourceSummary ? `Untuk ${sourceSummary}${moreSources}` : 'Kebutuhan bengkel',
      subtitleEn: sourceSummary ? `For ${sourceSummary}${moreSources}` : 'Workshop requirement',
      cashImpact: -estCost,
      qtyCount: agg.remainingToOrder,
      urgency: 'immediate',
      sourceTab: 'kebutuhan',
      sourceId: agg.firstNeedsItemId,
    });
  }

  const totalOutflow = cartPendingTotal + unorderedNeedsEstimateTotal;
  const projectedNetCash = currentCash - totalOutflow;
  const projectedWithActiveOrdersCash = projectedNetCash + activeOrdersEstimatedBudgetTotal;
  const cashDeltaFromCurrent = projectedNetCash - currentCash;

  const runwayStatus: CashFlowAndDeliveryProjection['runwayStatus'] =
    projectedNetCash < 0
      ? 'deficit'
      : projectedNetCash < Math.max(500, totalOutflow * 0.35)
        ? 'tight'
        : 'surplus';

  const filteredEvents = events
    .filter((ev) => {
      if (horizon === 'all') return true;
      return ev.daysFromToday <= horizon;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      const priority: Record<CashFlowEventKind, number> = {
        part_delivery: 1,
        order_arrival: 2,
        order_deadline: 3,
        cart_pending: 4,
        needs_shortfall: 5,
      };
      return priority[a.kind] - priority[b.kind];
    });

  return {
    referenceDate,
    currentCash,
    activeOrdersCount: activeOrders.length,
    activeOrdersEstimatedBudgetTotal,
    cartItemsCount: cartItems.length,
    cartPendingTotal,
    shortfallNeedsCount,
    unorderedNeedsEstimateTotal,
    inTransitDeliveriesCount: activeDeliveries.length || events.filter((e) => e.kind === 'part_delivery').length,
    inTransitUnitsTotal,
    inTransitValueTotal,
    projectedNetCash,
    projectedWithActiveOrdersCash,
    cashDeltaFromCurrent,
    runwayStatus,
    events: filteredEvents,
  };
}
