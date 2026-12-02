import {
  computeAggregatePartShortfalls,
  getNeedItemShortfallStatus,
  getOrderWorkReadiness,
  sortOrdersByPriority,
  type PartRecord,
  type TransactionRecord,
} from './accounting.ts';
import type { NeedsItemRecord, ServiceOrderRecord, WorkshopState } from './seedData.ts';

export type TransactionSortBy =
  | 'date_desc'
  | 'date_asc'
  | 'nominal_desc'
  | 'nominal_asc'
  | 'category_asc';

export interface TransactionFilterOptions {
  search: string;
  typeFilter: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: TransactionSortBy;
}

export interface FilteredTransactionsSummary {
  count: number;
  totalNominal: number;
  cashInflow: number;
  cashOutflow: number;
  netCashFlow: number;
}

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startItem: number;
  endItem: number;
}

export type CustomerSortBy = 'revenue_desc' | 'recent_desc' | 'orders_desc' | 'name_asc';

export type CustomerFilterMode = 'all' | 'active_orders' | 'repeat';

export interface CustomerProfileSummary {
  id: string;
  displayName: string;
  contactLabel: string;
  primaryOrderName: string;
  orders: ServiceOrderRecord[];
  transactions: TransactionRecord[];
  pendingNeedsCount: number;
  activeOrdersCount: number;
  completedOrdersCount: number;
  totalOrdersCount: number;
  salesTransactionsCount: number;
  totalRevenue: number;
  partsCostCogs: number;
  netContribution: number;
  lastActivityDate: string;
  serviceCategories: string[];
  isRepeat: boolean;
}

export type OrderKanbanColumnId =
  | 'waiting_delivery'
  | 'ready_to_start'
  | 'in_progress'
  | 'completed';

export interface KanbanGroupedOrders {
  waiting_delivery: ServiceOrderRecord[];
  ready_to_start: ServiceOrderRecord[];
  in_progress: ServiceOrderRecord[];
  completed: ServiceOrderRecord[];
}

export type BuildKanbanColumnId = 'waiting_parts' | 'assembling' | 'ready_to_sell';

export interface BuildBatchKanbanInput {
  items: NeedsItemRecord[];
  doneCount: number;
  allCompleted: boolean;
}

export interface KanbanGroupedBuilds<T extends BuildBatchKanbanInput> {
  waiting_parts: T[];
  assembling: T[];
  ready_to_sell: T[];
}

const INFLOW_TYPES = new Set<string>([
  'pendapatan_jasa',
  'penjualan_rakitan',
  'penjualan_pc_bekas',
  'penjualan_part',
  'penjualan_peralatan',
  'modal_awal',
]);

const OUTFLOW_TYPES = new Set<string>([
  'pembelian_part',
  'pembelian_pc_bekas',
  'pembelian_peralatan',
  'biaya_ongkir',
]);

export function filterAndSortTransactions(
  transactions: TransactionRecord[],
  options: TransactionFilterOptions
): TransactionRecord[] {
  const q = options.search.trim().toLowerCase();
  const rawFrom = (options.dateFrom || '').trim();
  const rawTo = (options.dateTo || '').trim();
  const hasBothDates = Boolean(rawFrom && rawTo);
  const fromDate = hasBothDates && rawFrom > rawTo ? rawTo : rawFrom;
  const toDate = hasBothDates && rawFrom > rawTo ? rawFrom : rawTo;
  const sortBy = options.sortBy || 'date_desc';

  const filtered = transactions.filter((t) => {
    if (options.typeFilter !== 'ALL' && t.type !== options.typeFilter) return false;
    if (fromDate && t.date < fromDate) return false;
    if (toDate && t.date > toDate) return false;
    if (q) {
      const hay = `${t.description} ${t.category} ${t.partName || ''} ${t.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    switch (sortBy) {
      case 'date_asc':
        return a.date.localeCompare(b.date) || a.id - b.id;
      case 'nominal_desc':
        return b.nominal - a.nominal || b.date.localeCompare(a.date) || b.id - a.id;
      case 'nominal_asc':
        return a.nominal - b.nominal || b.date.localeCompare(a.date) || b.id - a.id;
      case 'category_asc':
        return (
          a.category.localeCompare(b.category) ||
          b.date.localeCompare(a.date) ||
          b.id - a.id
        );
      case 'date_desc':
      default:
        return b.date.localeCompare(a.date) || b.id - a.id;
    }
  });
}

export function summarizeFilteredTransactions(
  transactions: TransactionRecord[]
): FilteredTransactionsSummary {
  let totalNominal = 0;
  let cashInflow = 0;
  let cashOutflow = 0;

  for (const t of transactions) {
    totalNominal += t.nominal;
    if (INFLOW_TYPES.has(t.type)) {
      cashInflow += t.nominal;
    } else if (OUTFLOW_TYPES.has(t.type)) {
      cashOutflow += Math.abs(t.nominal);
    }
  }

  return {
    count: transactions.length,
    totalNominal,
    cashInflow,
    cashOutflow,
    netCashFlow: cashInflow - cashOutflow,
  };
}

export function paginateList<T>(
  items: T[],
  page: number,
  pageSize: number
): PaginatedResult<T> {
  const totalItems = items.length;
  if (pageSize <= 0) {
    return {
      items,
      page: 1,
      pageSize: totalItems,
      totalItems,
      totalPages: 1,
      startItem: totalItems > 0 ? 1 : 0,
      endItem: totalItems,
    };
  }
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const sliced = items.slice(startIdx, startIdx + pageSize);
  return {
    items: sliced,
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    startItem: totalItems > 0 ? startIdx + 1 : 0,
    endItem: startIdx + sliced.length,
  };
}

export interface ParsedCustomerIdentity {
  key: string;
  displayName: string;
  contactLabel: string;
  emailTags: string[];
}

export function parseCustomerIdentity(rawName: string): ParsedCustomerIdentity {
  const trimmed = rawName.trim();
  const parenMatch = trimmed.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const displayName = (parenMatch ? parenMatch[1] : trimmed).trim() || trimmed;
  const contactLabel = parenMatch ? parenMatch[2].trim() : '';
  const emailTags: string[] = [];
  const tagRegex = /Email\s*#\d+/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(trimmed)) !== null) {
    emailTags.push(m[0].replace(/\s+/g, ' ').toLowerCase());
  }
  return {
    key: displayName.toLowerCase().replace(/\s+/g, ' '),
    displayName,
    contactLabel,
    emailTags,
  };
}

function extractCustomerHintFromTransaction(
  t: TransactionRecord
): { name: string; tag?: string } | null {
  const desc = t.description || '';
  const clientTagMatch = desc.match(/\((?:Klien|Client):\s*([^)]+)\)/i);
  if (clientTagMatch?.[1]) {
    return { name: clientTagMatch[1].trim() };
  }

  const emailMatch = desc.match(/(Email\s*#\d+)/i);
  if (emailMatch?.[1]) {
    const cleanTag = emailMatch[1].replace(/\s+/g, ' ').trim();
    return { name: `Pelanggan ${cleanTag}`, tag: cleanTag };
  }

  if (t.type === 'pendapatan_jasa') {
    const svcMatch = desc.match(/^(?:Servis|Service)\s+([^-–]+?)(?:\s*[-–]|$)/i);
    if (svcMatch?.[1]) {
      const candidate = svcMatch[1].trim();
      if (candidate && candidate.toLowerCase() !== 'pc') {
        return { name: candidate };
      }
    }
  }
  return null;
}

export function buildCustomerDirectory(state: WorkshopState): CustomerProfileSummary[] {
  const orders = state.serviceOrders || [];
  const transactions = state.transactions || [];
  const needsItems = state.needsItems || [];

  const buckets = new Map<
    string,
    {
      id: string;
      displayName: string;
      contactLabel: string;
      primaryOrderName: string;
      orders: ServiceOrderRecord[];
      transactions: TransactionRecord[];
      seenTxIds: Set<number>;
      pendingNeedsCount: number;
    }
  >();

  const orderIdToKey = new Map<number, string>();
  const aliasToKey = new Map<string, string>();

  const ensureBucket = (
    key: string,
    displayName: string,
    contactLabel: string,
    primaryOrderName: string
  ) => {
    const existing = buckets.get(key);
    if (existing) {
      if (!existing.contactLabel && contactLabel) {
        existing.contactLabel = contactLabel;
      }
      if (!existing.primaryOrderName && primaryOrderName) {
        existing.primaryOrderName = primaryOrderName;
      }
      return existing;
    }
    const created = {
      id: key,
      displayName,
      contactLabel,
      primaryOrderName,
      orders: [],
      transactions: [],
      seenTxIds: new Set<number>(),
      pendingNeedsCount: 0,
    };
    buckets.set(key, created);
    return created;
  };

  // 1. Index all service orders
  for (const order of orders) {
    const parsed = parseCustomerIdentity(order.customerName);
    if (!parsed.key) continue;
    const bucket = ensureBucket(
      parsed.key,
      parsed.displayName,
      parsed.contactLabel,
      order.customerName.trim()
    );
    bucket.orders.push(order);
    orderIdToKey.set(order.id, parsed.key);
    aliasToKey.set(parsed.key, parsed.key);
    aliasToKey.set(order.customerName.trim().toLowerCase(), parsed.key);
    for (const tag of parsed.emailTags) {
      aliasToKey.set(tag, parsed.key);
    }
  }

  // 2. Link relevant transactions (revenue, client build/used PC sales, or linked part usage)
  const CLIENT_REVENUE_TYPES = new Set<string>([
    'pendapatan_jasa',
    'penjualan_rakitan',
    'penjualan_pc_bekas',
  ]);

  for (const t of transactions) {
    let targetKey: string | undefined;

    if (t.orderId != null && orderIdToKey.has(t.orderId)) {
      targetKey = orderIdToKey.get(t.orderId);
    }

    const hint = extractCustomerHintFromTransaction(t);
    if (!targetKey && hint) {
      const hintParsed = parseCustomerIdentity(hint.name);
      if (hint.tag && aliasToKey.has(hint.tag.toLowerCase())) {
        targetKey = aliasToKey.get(hint.tag.toLowerCase());
      } else if (aliasToKey.has(hintParsed.key)) {
        targetKey = aliasToKey.get(hintParsed.key);
      } else if (CLIENT_REVENUE_TYPES.has(t.type)) {
        const contact = hint.tag || hintParsed.contactLabel || '';
        const bucket = ensureBucket(
          hintParsed.key,
          hintParsed.displayName,
          contact,
          hintParsed.displayName
        );
        targetKey = bucket.id;
        aliasToKey.set(hintParsed.key, targetKey);
        if (hint.tag) {
          aliasToKey.set(hint.tag.toLowerCase(), targetKey);
        }
      }
    }

    if (!targetKey) continue;
    const isClientRelevantTx =
      CLIENT_REVENUE_TYPES.has(t.type) ||
      (t.type === 'pemakaian_part' &&
        (t.orderId != null || t.usageContext === 'servis' || Boolean(hint)));
    if (!isClientRelevantTx) continue;

    const bucket = buckets.get(targetKey);
    if (bucket && !bucket.seenTxIds.has(t.id)) {
      bucket.seenTxIds.add(t.id);
      bucket.transactions.push(t);
    }
  }

  // 3. Link pending component needs to existing clients
  for (const need of needsItems) {
    if (need.status === 'completed') continue;
    let targetKey: string | undefined;
    if (need.orderId != null && orderIdToKey.has(need.orderId)) {
      targetKey = orderIdToKey.get(need.orderId);
    } else if (need.customerLabel) {
      const parsed = parseCustomerIdentity(need.customerLabel);
      targetKey =
        aliasToKey.get(parsed.key) ||
        aliasToKey.get(need.customerLabel.trim().toLowerCase());
    }
    if (targetKey && buckets.has(targetKey)) {
      buckets.get(targetKey)!.pendingNeedsCount += 1;
    }
  }

  // 4. Compute client metrics
  const profiles: CustomerProfileSummary[] = [];
  for (const bucket of buckets.values()) {
    const sortedOrders = [...bucket.orders].sort(
      (a, b) => b.orderDate.localeCompare(a.orderDate) || b.id - a.id
    );
    const sortedTxs = [...bucket.transactions].sort(
      (a, b) => b.date.localeCompare(a.date) || b.id - a.id
    );

    const activeOrdersCount = sortedOrders.filter((o) => o.status !== 'completed').length;
    const completedOrdersCount = sortedOrders.filter((o) => o.status === 'completed').length;
    const linkedTxIdSet = new Set(sortedOrders.map((o) => o.transactionId).filter(Boolean));

    let totalRevenue = 0;
    let partsCostCogs = 0;
    let nonOrderSalesCount = 0;

    for (const t of sortedTxs) {
      if (CLIENT_REVENUE_TYPES.has(t.type)) {
        totalRevenue += t.nominal;
        if (!linkedTxIdSet.has(t.id) && t.orderId == null) {
          nonOrderSalesCount += 1;
        }
      } else if (t.type === 'pemakaian_part') {
        partsCostCogs += t.nominal;
      }
    }

    const dates = [
      ...sortedOrders.map((o) => o.completedDate || o.orderDate),
      ...sortedTxs.map((t) => t.paidDate || t.date),
    ].filter(Boolean);
    const lastActivityDate =
      dates.length > 0 ? dates.sort((a, b) => b.localeCompare(a))[0] : '';

    const categorySet = new Set<string>();
    for (const o of sortedOrders) {
      if (o.serviceCategory) categorySet.add(o.serviceCategory);
    }
    for (const t of sortedTxs) {
      if (CLIENT_REVENUE_TYPES.has(t.type) && t.category) {
        categorySet.add(t.category);
      }
    }

    const totalEngagements = sortedOrders.length + nonOrderSalesCount;
    profiles.push({
      id: bucket.id,
      displayName: bucket.displayName,
      contactLabel: bucket.contactLabel,
      primaryOrderName: bucket.primaryOrderName,
      orders: sortedOrders,
      transactions: sortedTxs,
      pendingNeedsCount: bucket.pendingNeedsCount,
      activeOrdersCount,
      completedOrdersCount,
      totalOrdersCount: sortedOrders.length,
      salesTransactionsCount: nonOrderSalesCount + completedOrdersCount,
      totalRevenue,
      partsCostCogs,
      netContribution: totalRevenue - partsCostCogs,
      lastActivityDate,
      serviceCategories: Array.from(categorySet),
      isRepeat: totalEngagements >= 2,
    });
  }

  return sortCustomerDirectory(profiles, 'revenue_desc');
}

export function filterAndSortCustomers(
  profiles: CustomerProfileSummary[],
  options: {
    search: string;
    filter: CustomerFilterMode;
    sortBy: CustomerSortBy;
  }
): CustomerProfileSummary[] {
  const q = options.search.trim().toLowerCase();
  const filtered = profiles.filter((c) => {
    if (options.filter === 'active_orders' && c.activeOrdersCount === 0) return false;
    if (options.filter === 'repeat' && !c.isRepeat) return false;
    if (q) {
      const hay = `${c.displayName} ${c.contactLabel} ${c.serviceCategories.join(' ')} ${c.orders
        .map((o) => o.jobDescription)
        .join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return sortCustomerDirectory(filtered, options.sortBy);
}

export function sortCustomerDirectory(
  profiles: CustomerProfileSummary[],
  sortBy: CustomerSortBy
): CustomerProfileSummary[] {
  return [...profiles].sort((a, b) => {
    switch (sortBy) {
      case 'recent_desc':
        return (
          b.lastActivityDate.localeCompare(a.lastActivityDate) ||
          b.totalRevenue - a.totalRevenue ||
          a.displayName.localeCompare(b.displayName)
        );
      case 'orders_desc':
        return (
          b.totalOrdersCount - a.totalOrdersCount ||
          b.totalRevenue - a.totalRevenue ||
          a.displayName.localeCompare(b.displayName)
        );
      case 'name_asc':
        return a.displayName.localeCompare(b.displayName);
      case 'revenue_desc':
      default:
        return (
          b.totalRevenue - a.totalRevenue ||
          b.activeOrdersCount - a.activeOrdersCount ||
          a.displayName.localeCompare(b.displayName)
        );
    }
  });
}

export function classifyOrderKanbanColumn(
  order: ServiceOrderRecord,
  referenceDate: string
): OrderKanbanColumnId {
  if (order.status === 'completed') return 'completed';
  if (order.status === 'in_progress') return 'in_progress';
  const readiness = getOrderWorkReadiness(order.orderDate, referenceDate);
  return readiness.isWaitingDelivery ? 'waiting_delivery' : 'ready_to_start';
}

export function groupOrdersForKanban(
  orders: ServiceOrderRecord[],
  referenceDate: string
): KanbanGroupedOrders {
  const sorted = sortOrdersByPriority(orders);
  const grouped: KanbanGroupedOrders = {
    waiting_delivery: [],
    ready_to_start: [],
    in_progress: [],
    completed: [],
  };
  for (const order of sorted) {
    grouped[classifyOrderKanbanColumn(order, referenceDate)].push(order);
  }
  return grouped;
}

export function classifyBuildBatchKanbanColumn(
  batch: BuildBatchKanbanInput,
  aggregateShortfalls: ReturnType<typeof computeAggregatePartShortfalls>,
  parts: PartRecord[]
): BuildKanbanColumnId {
  if (
    batch.allCompleted ||
    (batch.items.length > 0 && batch.items.every((item) => item.status === 'completed'))
  ) {
    return 'ready_to_sell';
  }
  const pendingItems = batch.items.filter((item) => item.status !== 'completed');
  if (pendingItems.length === 0) {
    return 'ready_to_sell';
  }
  const allPartsReadyInStock = pendingItems.every(
    (item) => getNeedItemShortfallStatus(item, aggregateShortfalls, parts).isFullyCovered
  );
  return allPartsReadyInStock ? 'assembling' : 'waiting_parts';
}

export function groupBuildBatchesForKanban<T extends BuildBatchKanbanInput>(
  batches: T[],
  aggregateShortfalls: ReturnType<typeof computeAggregatePartShortfalls>,
  parts: PartRecord[]
): KanbanGroupedBuilds<T> {
  const grouped: KanbanGroupedBuilds<T> = {
    waiting_parts: [],
    assembling: [],
    ready_to_sell: [],
  };
  for (const batch of batches) {
    grouped[classifyBuildBatchKanbanColumn(batch, aggregateShortfalls, parts)].push(batch);
  }
  return grouped;
}

/**
 * Matches completed PC-build NeedsItemRecord entries 1-to-1 against their recorded
 * `pemakaian_part` transactions so cancelling a PC build reverts only its own part usages.
 */
export function findMatchingBuildUsageTransactionIds(
  completedNeeds: NeedsItemRecord[],
  transactions: TransactionRecord[]
): number[] {
  if (completedNeeds.length === 0 || transactions.length === 0) return [];

  const candidateTxs = [...transactions]
    .filter(
      (tx) =>
        tx.type === 'pemakaian_part' &&
        (tx.usageContext === 'rakit' || !tx.usageContext)
    )
    .sort((a, b) => b.id - a.id);

  const matchedTxIds = new Set<number>();
  const remainingNeeds: NeedsItemRecord[] = [];

  // Pass 1: Direct needsItemId match when available
  for (const need of completedNeeds) {
    const directMatch = candidateTxs.find(
      (tx) => !matchedTxIds.has(tx.id) && tx.needsItemId != null && tx.needsItemId === need.id
    );
    if (directMatch) {
      matchedTxIds.add(directMatch.id);
    } else {
      remainingNeeds.push(need);
    }
  }

  // Pass 2: Exact description match generated by fulfillNeedsItem (`[Label] Pemakaian PartName (Qtyx)`)
  const stillUnmatched: NeedsItemRecord[] = [];
  for (const need of remainingNeeds) {
    const labels = Array.from(
      new Set(
        [need.customerLabel, need.recipeName]
          .map((v) => (v || '').trim())
          .filter(Boolean)
      )
    );
    const expectedDescriptions = new Set<string>(
      labels.length > 0
        ? labels.map((l) => `[${l}] pemakaian ${need.partName.trim()} (${need.qty}x)`.toLowerCase())
        : [`pemakaian ${need.partName.trim()} (${need.qty}x)`.toLowerCase()]
    );
    const exactDescMatch = candidateTxs.find(
      (tx) =>
        !matchedTxIds.has(tx.id) &&
        expectedDescriptions.has((tx.description || '').trim().toLowerCase())
    );
    if (exactDescMatch) {
      matchedTxIds.add(exactDescMatch.id);
    } else {
      stillUnmatched.push(need);
    }
  }

  // Pass 3: Legacy/edited fallback matching partName + qty + build label context
  for (const need of stillUnmatched) {
    const cleanPart = need.partName.trim().toLowerCase();
    const labels = [need.customerLabel, need.recipeName]
      .map((v) => (v || '').trim().toLowerCase())
      .filter(Boolean);

    const fallbackMatch = candidateTxs.find((tx) => {
      if (matchedTxIds.has(tx.id)) return false;
      const txPart = (tx.partName || '').trim().toLowerCase();
      if (txPart !== cleanPart) return false;
      if (Math.abs(tx.qty || 0) !== Math.abs(need.qty)) return false;
      if (labels.length > 0) {
        const descLower = (tx.description || '').toLowerCase();
        return labels.some((l) => descLower.includes(l));
      }
      return true;
    });

    if (fallbackMatch) {
      matchedTxIds.add(fallbackMatch.id);
    }
  }

  return Array.from(matchedTxIds);
}
