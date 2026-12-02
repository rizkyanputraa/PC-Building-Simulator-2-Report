import {
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  SAME_DAY_SHIPPING_FEE,
  addDaysISO,
  addWorkingDaysISO,
  formatDateID,
  getPartStoreType,
  getSkippedWeekendDates,
  getWeekdayUTC,
  nextBusinessDayISO,
  type CartPurchaseTarget,
  type PartDeliveryType,
  type TransactionType,
} from './constants.ts';
import type {
  CartItemRecord,
  NeedsItemRecord,
  PendingDeliveryItem,
  PendingDeliveryRecord,
  ServiceOrderRecord,
  WorkshopNoteCategory,
  WorkshopNoteRecord,
  WorkshopState,
} from './seedData.ts';

export interface PartRecord {
  id: number;
  name: string;
  category: string;
  buyPrice: number;
  stock: number;
}

export interface TransactionRecord {
  id: number;
  date: string;
  type: TransactionType | string;
  description: string;
  category: string;
  nominal: number;
  partId?: number | null;
  partName?: string | null;
  partCategory?: string | null;
  qty?: number | null;
  unitPrice?: number | null;
  usageContext?: string | null;
  isPaid: boolean;
  paidDate?: string | null;
  usedPcId?: number | null;
  orderId?: number | null;
  needsItemId?: number | null;
  deliveryType?: PartDeliveryType | string | null;
  arrivalDate?: string | null;
  deliveryStatus?: 'delivered' | 'in_transit' | string | null;
  notes?: string | null;
}

export interface WorkshopSettingsRecord {
  shopName: string;
  currencySymbol: string;
  fastMovingMin: number;
  mediumMovingMin: number;
  movementWindowDays?: number;
  currentDate?: string;
  serviceCategories?: string[];
  serviceTaskPresets?: string[];
  onboardingCompleted: boolean;
}

export interface BalanceSheetReport {
  asOfDate?: string;
  fiscalYear: string;
  kas: number;
  peralatan: number;
  persediaanTotal: number;
  persediaanDalamPerjalanan: number;
  persediaanByCategory: Record<string, number>;
  persediaanPcBekas: number;
  totalAset: number;
  modalAwal: number;
  labaDitahanTahunLalu: number;
  labaTahunBerjalan: number;
  labaDitahan: number;
  totalModal: number;
  isBalanced: boolean;
}

export interface IncomeStatementReport {
  startDate?: string;
  endDate?: string;
  pendapatanJasa: number;
  pendapatanDagang: number;
  pendapatanLain: number;
  totalPendapatan: number;
  hpp: number;
  labaKotor: number;
  biayaOngkir: number;
  selisihPersediaan: number; // positive = expense/loss, negative = gain
  totalBiayaOperasional: number;
  labaBersih: number;
}

export type MovementStatus = 'Fast Moving' | 'Medium Moving' | 'Slow Moving';

export interface PartMovementInfo {
  partId: number;
  partName: string;
  category: string;
  stock: number;
  buyPrice: number;
  inventoryValue: number;
  /** Frekuensi berapa kali part keluar dalam jendela pengamatan */
  outCount: number;
  /** Jumlah hari unik di mana part ini keluar dalam jendela pengamatan */
  activeDays: number;
  /** Total unit keluar dalam jendela pengamatan */
  outQty30d: number;
  /** Skor kecepatan pergerakan mandiri (0-100) berdasarkan konsistensi & laju harian berbobot waktu */
  relativeScore: number;
  /** Jendela pengamatan kalender (default 30 hari) */
  windowDays: number;
  status: MovementStatus;
  lastUsedDate: string | null;
  /** True bila part baru aktif di < 2 tanggal berbeda dalam jendela (dicegah agar lonjakan 1 hari tidak langsung jadi Fast Moving) */
  isNewObservation?: boolean;
  /** Laju pemakaian harian berbobot waktu terbaru (unit per hari kerja) */
  weightedDailyRate?: number;
  /** Total unit keluar dalam 7 hari kalender terakhir hingga referenceDate */
  recent7dQty?: number;
  /** Jumlah hari kalender sejak terakhir dipakai hingga referenceDate */
  daysSinceLastUsed?: number | null;
  /** Hari kerja aktif sejak aktivitas pertama dalam jendela hingga referenceDate */
  observedWorkingDays?: number;
}

/**
 * Computes HPP cost impact of a single transaction.
 */
export function getTransactionHpp(tx: TransactionRecord): number {
  if (tx.type === 'pemakaian_part') {
    return tx.nominal;
  }
  if (tx.type === 'penjualan_part') {
    const qty = tx.qty ?? 0;
    const unitCost = tx.unitPrice ?? 0;
    return qty * unitCost;
  }
  if (tx.type === 'penjualan_pc_bekas') {
    const qty = tx.qty ?? 1;
    const unitCost = tx.unitPrice ?? 0;
    return qty * unitCost;
  }
  return 0;
}

/**
 * Computes signed Inventory (Persediaan) value delta of a single transaction.
 */
export function getTransactionInventoryDelta(tx: TransactionRecord): number {
  switch (tx.type) {
    case 'pembelian_part':
      return tx.deliveryStatus === 'in_transit' ? 0 : tx.nominal;
    case 'koreksi_stok':
    case 'koreksi_harga':
      return tx.nominal;
    case 'pemakaian_part':
      return -tx.nominal;
    case 'penjualan_part': {
      const qty = tx.qty ?? 0;
      const unitCost = tx.unitPrice ?? 0;
      return -(qty * unitCost);
    }
    default:
      return 0;
  }
}

/**
 * Computes Income Statement (Laporan Laba Rugi) for transactions within [startDate, endDate].
 */
export function computeIncomeStatement(
  transactions: TransactionRecord[],
  startDate?: string,
  endDate?: string
): IncomeStatementReport {
  const filtered = transactions.filter((tx) => {
    if (startDate && tx.date < startDate) return false;
    if (endDate && tx.date > endDate) return false;
    return true;
  });

  let pendapatanJasa = 0;
  let pendapatanDagang = 0;
  let pendapatanLain = 0;
  let hpp = 0;
  let biayaOngkir = 0;
  let selisihPersediaan = 0;

  for (const tx of filtered) {
    switch (tx.type) {
      case 'pendapatan_jasa':
        pendapatanJasa += tx.nominal;
        break;
      case 'penjualan_rakitan':
        pendapatanDagang += tx.nominal;
        break;
      case 'penjualan_pc_bekas':
        pendapatanDagang += tx.nominal;
        hpp += getTransactionHpp(tx);
        break;
      case 'penjualan_part':
        pendapatanLain += tx.nominal;
        hpp += getTransactionHpp(tx);
        break;
      case 'penjualan_peralatan': {
        const qty = Math.max(1, Math.round(tx.qty ?? 1));
        const unitCost = tx.unitPrice ?? tx.nominal;
        const costBasis = qty * unitCost;
        pendapatanLain += tx.nominal - costBasis;
        break;
      }
      case 'pemakaian_part':
        hpp += tx.nominal;
        break;
      case 'biaya_ongkir':
        biayaOngkir += tx.nominal;
        break;
      case 'koreksi_stok':
      case 'koreksi_harga':
        // Positive nominal increases inventory value (gain -> reduces expense);
        // Negative nominal decreases inventory value (loss -> increases expense).
        selisihPersediaan -= tx.nominal;
        break;
      default:
        break;
    }
  }

  const totalPendapatan = pendapatanJasa + pendapatanDagang + pendapatanLain;
  const labaKotor = totalPendapatan - hpp;
  const totalBiayaOperasional = biayaOngkir + selisihPersediaan;
  const labaBersih = labaKotor - totalBiayaOperasional;

  return {
    startDate,
    endDate,
    pendapatanJasa,
    pendapatanDagang,
    pendapatanLain,
    totalPendapatan,
    hpp,
    labaKotor,
    biayaOngkir,
    selisihPersediaan,
    totalBiayaOperasional,
    labaBersih,
  };
}

/**
 * Computes Balance Sheet (Neraca) as of a specific date (inclusive).
 * Guarantees Total Aset === Total Modal for every valid transaction history.
 */
export function computeBalanceSheet(
  transactions: TransactionRecord[],
  asOfDate?: string
): BalanceSheetReport {
  const relevant = transactions.filter((tx) => {
    if (asOfDate && tx.date > asOfDate) return false;
    return true;
  });

  let kas = 0;
  let peralatan = 0;
  let persediaanDalamPerjalanan = 0;
  let persediaanPcBekas = 0;
  let modalAwal = 0;

  const persediaanByCategory: Record<string, number> = {};
  for (const cat of PART_CATEGORIES) {
    persediaanByCategory[cat] = 0;
  }

  for (const tx of relevant) {
    switch (tx.type) {
      case 'modal_awal':
        kas += tx.nominal;
        modalAwal += tx.nominal;
        break;
      case 'pendapatan_jasa':
        kas += tx.nominal;
        break;
      case 'penjualan_rakitan':
        kas += tx.nominal;
        break;
      case 'pembelian_pc_bekas':
        kas -= tx.nominal;
        persediaanPcBekas += tx.nominal;
        break;
      case 'penjualan_pc_bekas':
        kas += tx.nominal;
        persediaanPcBekas -= getTransactionHpp(tx);
        break;
      case 'penjualan_part': {
        kas += tx.nominal;
        const cat = tx.partCategory || tx.category || 'CPU';
        persediaanByCategory[cat] =
          (persediaanByCategory[cat] ?? 0) + getTransactionInventoryDelta(tx);
        break;
      }
      case 'pembelian_part': {
        kas -= tx.nominal;
        const isDelivered =
          tx.deliveryStatus !== 'in_transit' &&
          (!asOfDate || !tx.arrivalDate || tx.arrivalDate <= asOfDate);
        if (isDelivered) {
          const cat = tx.partCategory || tx.category || 'CPU';
          persediaanByCategory[cat] = (persediaanByCategory[cat] ?? 0) + tx.nominal;
        } else {
          persediaanDalamPerjalanan += tx.nominal;
        }
        break;
      }
      case 'pemakaian_part': {
        const cat = tx.partCategory || tx.category || 'CPU';
        persediaanByCategory[cat] = (persediaanByCategory[cat] ?? 0) - tx.nominal;
        break;
      }
      case 'koreksi_stok':
      case 'koreksi_harga': {
        const cat = tx.partCategory || tx.category || 'CPU';
        persediaanByCategory[cat] = (persediaanByCategory[cat] ?? 0) + tx.nominal;
        break;
      }
      case 'pembelian_peralatan':
        kas -= tx.nominal;
        peralatan += tx.nominal;
        break;
      case 'penjualan_peralatan': {
        const qty = Math.max(1, Math.round(tx.qty ?? 1));
        const unitCost = tx.unitPrice ?? tx.nominal;
        const costBasis = qty * unitCost;
        kas += tx.nominal;
        peralatan -= costBasis;
        break;
      }
      case 'biaya_ongkir':
        kas -= tx.nominal;
        break;
      default:
        break;
    }
  }

  let persediaanTotal = 0;
  for (const val of Object.values(persediaanByCategory)) {
    persediaanTotal += val;
  }

  let latestRelevantDate = '';
  for (const tx of relevant) {
    if (tx.date > latestRelevantDate) {
      latestRelevantDate = tx.date;
    }
  }
  const effectiveDate = asOfDate || latestRelevantDate || DEFAULT_START_DATE_ISO;
  const fiscalYear = effectiveDate.slice(0, 4);
  const fiscalYearStart = `${fiscalYear}-01-01`;
  const prevFiscalYearEnd = addDaysISO(fiscalYearStart, -1);

  const priorYearsIncome =
    Number(fiscalYear) > 1
      ? computeIncomeStatement(transactions, undefined, prevFiscalYearEnd)
      : null;
  const currentYearIncome = computeIncomeStatement(transactions, fiscalYearStart, asOfDate);

  const labaDitahanTahunLalu = priorYearsIncome ? priorYearsIncome.labaBersih : 0;
  const labaTahunBerjalan = currentYearIncome.labaBersih;
  const labaDitahan = labaDitahanTahunLalu + labaTahunBerjalan;

  const totalAset =
    kas +
    peralatan +
    persediaanTotal +
    persediaanDalamPerjalanan +
    persediaanPcBekas;
  const totalModal = modalAwal + labaDitahan;

  return {
    asOfDate,
    fiscalYear,
    kas,
    peralatan,
    persediaanTotal,
    persediaanDalamPerjalanan,
    persediaanByCategory,
    persediaanPcBekas,
    totalAset,
    modalAwal,
    labaDitahanTahunLalu,
    labaTahunBerjalan,
    labaDitahan,
    totalModal,
    isBalanced: totalAset === totalModal,
  };
}

/**
 * Computes current inventory summary directly from Master Part records.
 * This should match BalanceSheet.persediaanTotal when all inventory events are synced.
 */
export function computeInventoryTotalsFromParts(parts: PartRecord[]) {
  let totalValue = 0;
  let totalUnits = 0;
  const byCategory: Record<string, { units: number; value: number; types: number }> = {};

  for (const cat of PART_CATEGORIES) {
    byCategory[cat] = { units: 0, value: 0, types: 0 };
  }

  for (const part of parts) {
    const val = part.stock * part.buyPrice;
    totalValue += val;
    totalUnits += part.stock;
    if (!byCategory[part.category]) {
      byCategory[part.category] = { units: 0, value: 0, types: 0 };
    }
    byCategory[part.category].units += part.stock;
    byCategory[part.category].value += val;
    byCategory[part.category].types += 1;
  }

  return {
    totalValue,
    totalUnits,
    totalTypes: parts.length,
    byCategory,
  };
}

function countCalendarDaysBetween(startISO: string, endISO: string): number {
  const startMs = Date.parse(`${startISO.slice(0, 10)}T00:00:00Z`);
  const endMs = Date.parse(`${endISO.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  return Math.round((endMs - startMs) / 86_400_000);
}

function countWorkingDaysInclusive(startISO: string, endISO: string): number {
  const start = startISO.slice(0, 10);
  const end = endISO.slice(0, 10);
  if (end < start) return 0;
  const totalCalDays = countCalendarDaysBetween(start, end);
  if (totalCalDays > 400) {
    // Fast approximation for huge spans
    return Math.max(1, Math.round(((totalCalDays + 1) * 5) / 7));
  }
  let working = 0;
  for (let i = 0; i <= totalCalDays; i += 1) {
    const day = getWeekdayUTC(addDaysISO(start, i));
    if (day !== 0 && day !== 6) working += 1;
  }
  return working;
}

/**
 * Computes independent per-part movement velocity (Fast / Medium / Slow Moving)
 * over a rolling window (`movementWindowDays`, default 30 calendar days) with:
 * 1) No cross-part percentile comparison (each part is judged strictly on its own demand),
 * 2) Multi-day consistency guard (`activeDays < 2` is flagged `isNewObservation` and capped below Fast Moving),
 * 3) Recency-weighted daily consumption rate (65% last 7 days + 35% earlier window) and idle decay.
 */
export function computePartMovements(
  parts: PartRecord[],
  transactions: TransactionRecord[],
  _settings: Pick<WorkshopSettingsRecord, 'fastMovingMin' | 'mediumMovingMin'> &
    Partial<Pick<WorkshopSettingsRecord, 'movementWindowDays'>>,
  referenceDate: string
): PartMovementInfo[] {
  const refDate = (referenceDate || DEFAULT_START_DATE_ISO).slice(0, 10);
  const windowDays =
    typeof _settings.movementWindowDays === 'number' && _settings.movementWindowDays > 0
      ? Math.min(365, Math.max(7, Math.round(_settings.movementWindowDays)))
      : 30;
  const windowStartDate = addDaysISO(refDate, -(windowDays - 1));
  const recent7dStartDate = addDaysISO(refDate, -6);

  const fastMin = Math.max(2, Math.round(_settings.fastMovingMin || 5));
  const medMin = Math.max(2, Math.round(_settings.mediumMovingMin || 2));

  const partIdByName = new Map<string, number>();
  for (const part of parts) {
    partIdByName.set(part.name.trim().toLowerCase(), part.id);
  }

  const outCountByPartId = new Map<number, number>();
  const outQtyByPartId = new Map<number, number>();
  const recent7dQtyByPartId = new Map<number, number>();
  const activeDatesByPartId = new Map<number, Set<string>>();
  const lastDateByPartId = new Map<number, string>();
  const firstActivityInWindowByPartId = new Map<number, string>();

  for (const tx of transactions) {
    const txDate = (tx.date || '').slice(0, 10);
    if (!txDate || txDate > refDate) continue;

    const resolvedId =
      tx.partId != null && parts.some((p) => p.id === tx.partId)
        ? tx.partId
        : tx.partName
          ? partIdByName.get(tx.partName.trim().toLowerCase())
          : undefined;
    if (resolvedId == null) continue;

    // Track earliest in-window interaction (including restock purchases) for maturity span
    if (
      txDate >= windowStartDate &&
      (tx.type === 'pembelian_part' ||
        tx.type === 'pemakaian_part' ||
        (tx.type === 'penjualan_part' && tx.usageContext !== 'jual_manual'))
    ) {
      const prevFirst = firstActivityInWindowByPartId.get(resolvedId);
      if (!prevFirst || txDate < prevFirst) {
        firstActivityInWindowByPartId.set(resolvedId, txDate);
      }
    }

    if (tx.type !== 'pemakaian_part' && tx.type !== 'penjualan_part') continue;
    if (tx.type === 'penjualan_part' && tx.usageContext === 'jual_manual') continue;
    const qty = Math.abs(tx.qty ?? 0);
    if (qty <= 0) continue;

    const prevLast = lastDateByPartId.get(resolvedId);
    if (!prevLast || txDate > prevLast) {
      lastDateByPartId.set(resolvedId, txDate);
    }

    if (txDate < windowStartDate) continue;

    outCountByPartId.set(resolvedId, (outCountByPartId.get(resolvedId) ?? 0) + 1);
    outQtyByPartId.set(resolvedId, (outQtyByPartId.get(resolvedId) ?? 0) + qty);
    if (txDate >= recent7dStartDate) {
      recent7dQtyByPartId.set(resolvedId, (recent7dQtyByPartId.get(resolvedId) ?? 0) + qty);
    }
    let dateSet = activeDatesByPartId.get(resolvedId);
    if (!dateSet) {
      dateSet = new Set<string>();
      activeDatesByPartId.set(resolvedId, dateSet);
    }
    dateSet.add(txDate);
  }

  return parts.map((part) => {
    const outCount = outCountByPartId.get(part.id) ?? 0;
    const outQty30d = outQtyByPartId.get(part.id) ?? 0;
    const recent7dQty = recent7dQtyByPartId.get(part.id) ?? 0;
    const activeDays = activeDatesByPartId.get(part.id)?.size ?? 0;
    const lastUsedDate = lastDateByPartId.get(part.id) ?? null;
    const daysSinceLastUsed =
      lastUsedDate != null ? countCalendarDaysBetween(lastUsedDate, refDate) : null;

    const firstDate = firstActivityInWindowByPartId.get(part.id) ?? refDate;
    const rawObservedWorking = Math.max(1, countWorkingDaysInclusive(firstDate, refDate));
    // Floor at 5 working days (1 business week) so a Day-1 spike never creates an astronomical daily rate
    const observedWorkingDays = Math.max(5, rawObservedWorking);

    let weightedDailyRate = 0;
    let isNewObservation = false;
    let status: MovementStatus = 'Slow Moving';
    let relativeScore = 0;

    if (outCount > 0) {
      const priorQty = Math.max(0, outQty30d - recent7dQty);
      const recentRate = recent7dQty / 5;
      let baseRate = recentRate;

      if (firstDate < recent7dStartDate) {
        const priorEnd = addDaysISO(recent7dStartDate, -1);
        const priorWorkingDays = Math.max(5, countWorkingDaysInclusive(firstDate, priorEnd));
        const priorRate = priorQty / priorWorkingDays;
        baseRate = recentRate * 0.65 + priorRate * 0.35;
      }

      // Single-day activity damping: 1 isolated day burst gets damped 50% until repeated on another day
      if (activeDays < 2) {
        baseRate *= 0.5;
      }

      // Idle decay: parts untouched for >7 days lose momentum automatically
      let decayMultiplier = 1;
      if (daysSinceLastUsed != null) {
        if (daysSinceLastUsed > 21) decayMultiplier = 0.2;
        else if (daysSinceLastUsed > 14) decayMultiplier = 0.45;
        else if (daysSinceLastUsed > 7) decayMultiplier = 0.75;
      }

      weightedDailyRate = Number((baseRate * decayMultiplier).toFixed(2));

      if (activeDays < 2) {
        // Brand new / single-day burst observation: strictly prevent instant Fast Moving bias
        isNewObservation = true;
        status = 'Slow Moving';
        relativeScore = Math.min(28, Math.max(8, Math.round(weightedDailyRate * 12 + outCount * 4)));
      } else {
        const isRecent7d = daysSinceLastUsed != null && daysSinceLastUsed <= 7;
        const isRecent14d = daysSinceLastUsed != null && daysSinceLastUsed <= 14;

        if (
          activeDays >= 3 &&
          isRecent7d &&
          (outCount >= fastMin || weightedDailyRate >= 0.6)
        ) {
          status = 'Fast Moving';
          relativeScore = Math.min(
            100,
            Math.max(75, Math.round(62 + Math.min(24, weightedDailyRate * 12) + Math.min(14, activeDays * 2)))
          );
        } else if (
          activeDays >= 2 &&
          isRecent14d &&
          (outCount >= medMin || weightedDailyRate >= 0.25)
        ) {
          status = 'Medium Moving';
          relativeScore = Math.min(
            74,
            Math.max(40, Math.round(34 + Math.min(26, weightedDailyRate * 24) + Math.min(14, activeDays * 3)))
          );
        } else {
          status = 'Slow Moving';
          relativeScore = Math.min(
            39,
            Math.max(10, Math.round(weightedDailyRate * 25 + Math.min(14, activeDays * 4)))
          );
        }
      }
    }

    return {
      partId: part.id,
      partName: part.name,
      category: part.category,
      stock: part.stock,
      buyPrice: part.buyPrice,
      inventoryValue: part.stock * part.buyPrice,
      outCount,
      activeDays,
      outQty30d,
      relativeScore,
      windowDays,
      status,
      lastUsedDate,
      isNewObservation,
      weightedDailyRate,
      recent7dQty,
      daysSinceLastUsed,
      observedWorkingDays,
    };
  });
}

/**
 * Looks up a part's movement info by partId or case-insensitive partName.
 */
export function findPartMovement(
  partName: string,
  movements: PartMovementInfo[],
  partId?: number | null
): PartMovementInfo | undefined {
  if (partId != null) {
    const byId = movements.find((m) => m.partId === partId);
    if (byId) return byId;
  }
  const normalized = partName.trim().toLowerCase();
  if (!normalized) return undefined;
  return movements.find((m) => m.partName.trim().toLowerCase() === normalized);
}

export interface MovementPurchaseRecommendation {
  recommendedQty: number;
  bufferStock: number;
  baselineNeed: number;
  avgQtyPerOut: number;
  movementLabel: string;
  reason: string;
  weightedDailyRate?: number;
  daysCovered?: number | null;
  recommendedDelivery?: PartDeliveryType;
}

/**
 * Recommends how many units to buy based on independent daily velocity (`weightedDailyRate`),
 * multi-day consistency (`isNewObservation` guard), current stock, Next-Day lead time,
 * and pending demand shortfall.
 */
export function computeMovementPurchaseRecommendation(params: {
  movement?: PartMovementInfo;
  currentStock: number;
  totalNeededQty?: number;
  remainingToOrder?: number;
  mode?: 'needs' | 'restock';
}): MovementPurchaseRecommendation {
  const {
    movement,
    currentStock,
    totalNeededQty = 0,
    remainingToOrder,
    mode = 'needs',
  } = params;

  const hasHistory = Boolean(movement && movement.outCount > 0);
  const isNewObs = Boolean(movement?.isNewObservation || (movement && movement.outCount > 0 && movement.activeDays < 2));
  const avgQtyPerOut =
    movement && movement.outCount > 0
      ? Math.max(1, Math.ceil(movement.outQty30d / movement.outCount))
      : 1;
  const dailyRate =
    movement && movement.outCount > 0
      ? typeof movement.weightedDailyRate === 'number'
        ? movement.weightedDailyRate
        : Number((movement.outQty30d / Math.max(5, movement.activeDays || 5)).toFixed(2))
      : 0;

  let movementLabel = 'Part Baru (belum ada riwayat)';
  let bufferStock = 0;

  if (hasHistory && movement) {
    if (isNewObs) {
      movementLabel = 'Baru Aktif (1 hari · Pantau)';
      bufferStock = 0;
    } else {
      movementLabel = movement.status;
      if (movement.status === 'Fast Moving') {
        const safetyDays = Math.max(2, Math.ceil(dailyRate * 2));
        bufferStock = Math.max(3, safetyDays, Math.ceil(dailyRate * 3));
      } else if (movement.status === 'Medium Moving') {
        const safetyDays = Math.max(1, Math.ceil(dailyRate * 1.5));
        bufferStock = Math.max(2, safetyDays, Math.ceil(dailyRate * 2));
      } else {
        bufferStock = Math.max(0, Math.min(1, Math.floor(dailyRate)));
      }
    }
  }

  if (mode === 'restock') {
    const targetStock =
      !hasHistory || isNewObs
        ? 1
        : movement!.status === 'Fast Moving'
          ? Math.max(4, Math.ceil(dailyRate * 5) + Math.max(2, Math.ceil(dailyRate * 2)))
          : movement!.status === 'Medium Moving'
            ? Math.max(3, Math.ceil(dailyRate * 4) + Math.max(1, Math.ceil(dailyRate * 1.5)))
            : Math.max(1, Math.ceil(dailyRate * 2));

    const gap = targetStock - Math.max(0, currentStock);
    const recommendedQty = gap > 0 ? gap : isNewObs || !hasHistory ? 1 : Math.max(1, Math.ceil(dailyRate * 3));
    const recommendedDelivery: PartDeliveryType =
      currentStock === 0 && movement?.status === 'Fast Moving' && dailyRate >= 1 ? 'same_day' : 'next_day';
    const daysCovered =
      dailyRate > 0 ? Math.round((Math.max(0, currentStock) + recommendedQty) / dailyRate) : null;

    const reason = !hasHistory
      ? 'Part baru tanpa riwayat keluar · beli 1 unit percobaan (Next Day Gratis)'
      : isNewObs
        ? `Baru aktif 1 hari (${movement!.outQty30d} unit) · tunggu pengulangan di hari lain agar tidak overstock`
        : gap > 0
          ? `Target stok siklus 4–5 hari: ${targetStock} unit (${movement!.status}, laju ${dailyRate}/hari kerja · ${recommendedDelivery === 'next_day' ? 'Next Day Gratis' : 'Same Day mendesak'})`
          : `Stok gudang (${currentStock}) cukup · saran batch ${recommendedQty} unit via Next Day Gratis`;

    return {
      recommendedQty: Math.max(1, recommendedQty),
      bufferStock,
      baselineNeed: Math.max(0, gap),
      avgQtyPerOut,
      movementLabel,
      reason,
      weightedDailyRate: dailyRate,
      daysCovered,
      recommendedDelivery,
    };
  }

  const baselineNeed = Math.max(
    0,
    remainingToOrder !== undefined
      ? remainingToOrder
      : Math.max(0, totalNeededQty - Math.max(0, currentStock))
  );
  const recommendedQty = Math.max(1, baselineNeed + bufferStock);
  const recommendedDelivery: PartDeliveryType =
    currentStock === 0 && baselineNeed > 0 ? 'same_day' : 'next_day';
  const daysCovered =
    dailyRate > 0 ? Math.round((Math.max(0, currentStock) + recommendedQty) / dailyRate) : null;

  const reason = !hasHistory
    ? baselineNeed > 0
      ? `Sesuai kekurangan ${baselineNeed} unit (part baru, tanpa cadangan)`
      : 'Part baru · beli 1 unit sesuai kebutuhan minimum'
    : isNewObs
      ? baselineNeed > 0
        ? `Baru aktif 1 hari · beli pas ${baselineNeed} unit tanpa cadangan agar tidak bias`
        : 'Baru aktif 1 hari · pantau pemakaian berikutnya sebelum stok cadangan'
      : baselineNeed > 0
        ? `${baselineNeed} kurang + ${bufferStock} cadangan ${movement!.status} (laju ${dailyRate}/hari kerja)`
        : `${bufferStock} unit cadangan ${movement!.status} (laju ${dailyRate}/hari kerja)`;

  return {
    recommendedQty,
    bufferStock,
    baselineNeed,
    avgQtyPerOut,
    movementLabel,
    reason,
    weightedDailyRate: dailyRate,
    daysCovered,
    recommendedDelivery,
  };
}

/**
 * Recomputes a part's current stock from its transaction history.
 */
export function recomputePartStockFromTransactions(
  partId: number,
  partName: string,
  transactions: TransactionRecord[]
): number {
  const normalizedName = partName.trim().toLowerCase();
  let stock = 0;

  for (const tx of transactions) {
    if (tx.type === 'penjualan_part' && tx.usageContext === 'jual_manual') continue;
    const matchesPart =
      tx.partId === partId ||
      (tx.partId == null && tx.partName?.trim().toLowerCase() === normalizedName);
    if (!matchesPart) continue;

    const qty = tx.qty ?? 0;
    if (tx.type === 'pembelian_part') {
      if (tx.deliveryStatus !== 'in_transit') {
        stock += Math.abs(qty);
      }
    } else if (tx.type === 'pemakaian_part' || tx.type === 'penjualan_part') {
      stock -= Math.abs(qty);
    } else if (tx.type === 'koreksi_stok') {
      stock += qty;
    }
  }

  return Math.max(0, stock);
}

/**
 * Calculates build HPP and suggested selling price for a Build Recipe.
 */
export function calculateBuildEstimate(
  items: Array<{ category: string; partName: string; qty: number }>,
  parts: PartRecord[],
  marginPercent: number
) {
  let totalHpp = 0;
  const resolvedItems = items.map((item) => {
    const matched = parts.find(
      (p) => p.name.trim().toLowerCase() === item.partName.trim().toLowerCase()
    );
    const unitPrice = matched?.buyPrice ?? 0;
    const stock = matched?.stock ?? 0;
    const subtotal = unitPrice * item.qty;
    totalHpp += subtotal;
    return {
      ...item,
      partId: matched?.id ?? null,
      unitPrice,
      stock,
      available: stock >= item.qty,
      subtotal,
    };
  });

  const suggestedPrice = Math.round(totalHpp * (1 + marginPercent / 100));
  return {
    items: resolvedItems,
    totalHpp,
    marginPercent,
    suggestedPrice,
  };
}

export type RevenueSourceKey =
  | 'servis'
  | 'rakitan'
  | 'pc_bekas'
  | 'part_eceran'
  | 'lainnya';

export interface RevenueProfitabilityRow {
  key: RevenueSourceKey;
  label: string;
  subtitle: string;
  pendapatan: number;
  hpp: number;
  labaKotor: number;
  marginPercent: number | null;
  transactionCount: number;
  unitsCount?: number;
}

export interface RevenueProfitabilitySummary {
  startDate?: string;
  endDate?: string;
  rows: RevenueProfitabilityRow[];
  totalPendapatan: number;
  totalHpp: number;
  totalLabaKotor: number;
  totalMarginPercent: number | null;
}

/**
 * Breaks down revenue, related HPP/COGS, gross profit, and gross margin across workshop revenue lines.
 * Strictly reconciles with computeIncomeStatement totals for the same date window.
 */
export function computeRevenueProfitability(
  transactions: TransactionRecord[],
  startDate?: string,
  endDate?: string
): RevenueProfitabilitySummary {
  const filtered = transactions.filter((tx) => {
    if (startDate && tx.date < startDate) return false;
    if (endDate && tx.date > endDate) return false;
    return true;
  });

  const buckets: Record<
    RevenueSourceKey,
    { pendapatan: number; hpp: number; transactionCount: number; unitsCount: number }
  > = {
    servis: { pendapatan: 0, hpp: 0, transactionCount: 0, unitsCount: 0 },
    rakitan: { pendapatan: 0, hpp: 0, transactionCount: 0, unitsCount: 0 },
    pc_bekas: { pendapatan: 0, hpp: 0, transactionCount: 0, unitsCount: 0 },
    part_eceran: { pendapatan: 0, hpp: 0, transactionCount: 0, unitsCount: 0 },
    lainnya: { pendapatan: 0, hpp: 0, transactionCount: 0, unitsCount: 0 },
  };

  for (const tx of filtered) {
    switch (tx.type) {
      case 'pendapatan_jasa':
        buckets.servis.pendapatan += tx.nominal;
        buckets.servis.transactionCount += 1;
        buckets.servis.unitsCount += 1;
        break;
      case 'penjualan_rakitan':
        buckets.rakitan.pendapatan += tx.nominal;
        buckets.rakitan.transactionCount += 1;
        buckets.rakitan.unitsCount += 1;
        break;
      case 'penjualan_pc_bekas':
        buckets.pc_bekas.pendapatan += tx.nominal;
        buckets.pc_bekas.hpp += getTransactionHpp(tx);
        buckets.pc_bekas.transactionCount += 1;
        buckets.pc_bekas.unitsCount += Math.max(1, Math.round(tx.qty ?? 1));
        break;
      case 'penjualan_part':
        buckets.part_eceran.pendapatan += tx.nominal;
        buckets.part_eceran.hpp += getTransactionHpp(tx);
        buckets.part_eceran.transactionCount += 1;
        buckets.part_eceran.unitsCount += Math.max(1, Math.round(tx.qty ?? 1));
        break;
      case 'pemakaian_part': {
        let target: RevenueSourceKey = 'lainnya';
        if (tx.usageContext === 'servis' || (!tx.usageContext && tx.orderId != null)) {
          target = 'servis';
        } else if (tx.usageContext === 'rakit') {
          target = 'rakitan';
        } else if (tx.usageContext === 'rekondisi' || tx.usedPcId != null) {
          target = 'pc_bekas';
        } else if (tx.usageContext === 'jual') {
          target = 'part_eceran';
        }
        buckets[target].hpp += tx.nominal;
        break;
      }
      default:
        break;
    }
  }

  const meta: Array<{ key: RevenueSourceKey; label: string; subtitle: string }> = [
    {
      key: 'servis',
      label: 'Servis Pelanggan',
      subtitle: 'Pendapatan jasa order & HPP part servis',
    },
    {
      key: 'rakitan',
      label: 'Penjualan PC Rakitan',
      subtitle: 'Penjualan unit rakitan & HPP komponen rakit',
    },
    {
      key: 'pc_bekas',
      label: 'Rekondisi PC Bekas',
      subtitle: 'Penjualan unit rekondisi, HPP beli unit & part',
    },
    {
      key: 'part_eceran',
      label: 'Penjualan Part Eceran',
      subtitle: 'Penjualan sparepart langsung & HPP modal part',
    },
  ];

  const rows: RevenueProfitabilityRow[] = meta.map((m) => {
    const b = buckets[m.key];
    const labaKotor = b.pendapatan - b.hpp;
    const marginPercent =
      b.pendapatan > 0 ? Math.round((labaKotor / b.pendapatan) * 1000) / 10 : null;
    return {
      key: m.key,
      label: m.label,
      subtitle: m.subtitle,
      pendapatan: b.pendapatan,
      hpp: b.hpp,
      labaKotor,
      marginPercent,
      transactionCount: b.transactionCount,
      ...(m.key === 'part_eceran' ? { unitsCount: b.unitsCount } : {}),
    };
  });

  if (buckets.lainnya.pendapatan !== 0 || buckets.lainnya.hpp !== 0) {
    const b = buckets.lainnya;
    const labaKotor = b.pendapatan - b.hpp;
    rows.push({
      key: 'lainnya',
      label: 'Pemakaian Part Lainnya',
      subtitle: 'Pemakaian komponen tanpa kategori pekerjaan',
      pendapatan: b.pendapatan,
      hpp: b.hpp,
      labaKotor,
      marginPercent:
        b.pendapatan > 0 ? Math.round((labaKotor / b.pendapatan) * 1000) / 10 : null,
      transactionCount: b.transactionCount,
    });
  }

  const totalPendapatan = rows.reduce((s, r) => s + r.pendapatan, 0);
  const totalHpp = rows.reduce((s, r) => s + r.hpp, 0);
  const totalLabaKotor = totalPendapatan - totalHpp;
  const totalMarginPercent =
    totalPendapatan > 0 ? Math.round((totalLabaKotor / totalPendapatan) * 1000) / 10 : null;

  return {
    startDate,
    endDate,
    rows,
    totalPendapatan,
    totalHpp,
    totalLabaKotor,
    totalMarginPercent,
  };
}

export type DeadlineUrgency = 'none' | 'completed' | 'overdue' | 'today' | 'soon' | 'normal';

export interface OrderDeadlineStatus {
  urgency: DeadlineUrgency;
  daysRemaining: number | null;
  label: string;
}

function parseIsoDayUTC(dateISO: string): number {
  const [y, m, d] = dateISO.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Computes deadline urgency and Indonesian display label relative to referenceDate (YYYY-MM-DD).
 */
export function getOrderDeadlineStatus(
  deadlineDate: string | null | undefined,
  status: 'pending' | 'in_progress' | 'completed',
  referenceDate: string
): OrderDeadlineStatus {
  if (!deadlineDate) {
    return { urgency: 'none', daysRemaining: null, label: '' };
  }
  const diffDays = Math.round(
    (parseIsoDayUTC(deadlineDate) - parseIsoDayUTC(referenceDate)) / 86400000
  );
  if (status === 'completed') {
    return { urgency: 'completed', daysRemaining: diffDays, label: `Target ${deadlineDate}` };
  }
  if (diffDays < 0) {
    return {
      urgency: 'overdue',
      daysRemaining: diffDays,
      label: `Terlewat ${Math.abs(diffDays)} hari (${deadlineDate})`,
    };
  }
  if (diffDays === 0) {
    return {
      urgency: 'today',
      daysRemaining: 0,
      label: `Deadline Hari Ini (${deadlineDate})`,
    };
  }
  if (diffDays <= 2) {
    return {
      urgency: 'soon',
      daysRemaining: diffDays,
      label: `H-${diffDays} (${deadlineDate})`,
    };
  }
  return {
    urgency: 'normal',
    daysRemaining: diffDays,
    label: `Target ${deadlineDate} (H-${diffDays})`,
  };
}

export interface OrderWorkReadiness {
  earliestWorkDate: string;
  canStartWork: boolean;
  isWaitingDelivery: boolean;
}

/**
 * Customer PCs require 1 working day (Mon-Fri) for shipping after orderDate before work can start.
 */
export function getOrderWorkReadiness(
  orderDate: string,
  currentDate: string
): OrderWorkReadiness {
  const earliestWorkDate = addWorkingDaysISO(orderDate, 1);
  const canStartWork = currentDate >= earliestWorkDate;
  return {
    earliestWorkDate,
    canStartWork,
    isWaitingDelivery: !canStartWork,
  };
}

/**
 * Sorts service orders so active orders with nearest/overdue deadlines come first,
 * followed by active orders without deadlines (in_progress before pending), then completed orders.
 */
export function sortOrdersByPriority<
  T extends {
    id: number;
    orderDate: string;
    deadlineDate?: string | null;
    status: 'pending' | 'in_progress' | 'completed';
  },
>(orders: T[]): T[] {
  return [...orders].sort((a, b) => {
    const aDone = a.status === 'completed';
    const bDone = b.status === 'completed';
    if (aDone !== bDone) return aDone ? 1 : -1;

    if (!aDone) {
      const aHas = Boolean(a.deadlineDate);
      const bHas = Boolean(b.deadlineDate);
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (aHas && bHas && a.deadlineDate !== b.deadlineDate) {
        return a.deadlineDate!.localeCompare(b.deadlineDate!);
      }
      if (a.status !== b.status) return a.status === 'in_progress' ? -1 : 1;
    }

    return b.orderDate.localeCompare(a.orderDate) || b.id - a.id;
  });
}

export interface EndOfDayUrgentOrder {
  order: ServiceOrderRecord;
  deadlineStatus: OrderDeadlineStatus;
}

export interface EndOfDayRecap {
  closingDate: string;
  nextOpenDate: string;
  skippedWeekendDates: string[];
  dayIncome: IncomeStatementReport;
  endingBalance: BalanceSheetReport;
  kasMasukHariIni: number;
  kasKeluarHariIni: number;
  netKasHariIni: number;
  dayTransactionsCount: number;
  completedOrdersTodayCount: number;
  activeOrdersCount: number;
  urgentOrdersForNextDay: EndOfDayUrgentOrder[];
  lowStockParts: PartRecord[];
  arrivingShipmentsNextDay: TransactionRecord[];
  allInTransitShipments: TransactionRecord[];
  pendingNeedsCount: number;
}

/**
 * Resolves delivery type, scheduled arrival date (skipping weekends), and initial delivery status.
 */
export function resolvePartDeliveryMeta(
  purchaseDate: string,
  deliveryType: PartDeliveryType | string | null | undefined,
  activeCurrentDate: string
): {
  deliveryType: PartDeliveryType;
  arrivalDate: string;
  deliveryStatus: 'delivered' | 'in_transit';
} {
  const resolvedType: PartDeliveryType = deliveryType === 'next_day' ? 'next_day' : 'same_day';
  const arrivalDate =
    resolvedType === 'next_day' ? nextBusinessDayISO(purchaseDate, 1) : purchaseDate;
  const deliveryStatus: 'delivered' | 'in_transit' =
    arrivalDate > activeCurrentDate ? 'in_transit' : 'delivered';
  return { deliveryType: resolvedType, arrivalDate, deliveryStatus };
}

/**
 * Returns all part purchase transactions still in transit, sorted by earliest arrival first.
 */
export function getInTransitShipments(transactions: TransactionRecord[]): TransactionRecord[] {
  return transactions
    .filter((t) => t.type === 'pembelian_part' && t.deliveryStatus === 'in_transit')
    .sort(
      (a, b) =>
        (a.arrivalDate || a.date).localeCompare(b.arrivalDate || b.date) || a.id - b.id
    );
}

/**
 * Computes an end-of-day operational and financial recap for closingDate
 * and previews what awaits on nextOpenDate (skipping Saturdays and Sundays).
 */
export function computeEndOfDayRecap(
  state: WorkshopState,
  closingDate: string
): EndOfDayRecap {
  const nextOpenDate = nextBusinessDayISO(closingDate, 1);
  const skippedWeekendDates = getSkippedWeekendDates(closingDate, nextOpenDate);
  const dayIncome = computeIncomeStatement(state.transactions, closingDate, closingDate);
  const endingBalance = computeBalanceSheet(state.transactions);

  let kasMasukHariIni = 0;
  let kasKeluarHariIni = 0;
  let dayTransactionsCount = 0;

  for (const tx of state.transactions) {
    if (tx.date === closingDate) {
      dayTransactionsCount += 1;
    }

    if (
      tx.date === closingDate &&
      (tx.type === 'modal_awal' ||
        tx.type === 'pendapatan_jasa' ||
        tx.type === 'penjualan_part' ||
        tx.type === 'penjualan_rakitan' ||
        tx.type === 'penjualan_pc_bekas' ||
        tx.type === 'penjualan_peralatan')
    ) {
      kasMasukHariIni += tx.nominal;
    }

    if (
      tx.date === closingDate &&
      (tx.type === 'pembelian_part' ||
        tx.type === 'pembelian_peralatan' ||
        tx.type === 'biaya_ongkir' ||
        tx.type === 'pembelian_pc_bekas')
    ) {
      kasKeluarHariIni += tx.nominal;
    }
  }

  const allOrders = state.serviceOrders || [];
  const activeOrders = sortOrdersByPriority(
    allOrders.filter((o) => o.status !== 'completed')
  );
  const completedOrdersTodayCount = allOrders.filter(
    (o) => o.status === 'completed' && o.completedDate === closingDate
  ).length;

  const urgentOrdersForNextDay: EndOfDayUrgentOrder[] = [];
  for (const order of activeOrders) {
    const deadlineStatus = getOrderDeadlineStatus(
      order.deadlineDate,
      order.status,
      nextOpenDate
    );
    if (
      deadlineStatus.urgency === 'overdue' ||
      deadlineStatus.urgency === 'today' ||
      deadlineStatus.urgency === 'soon'
    ) {
      urgentOrdersForNextDay.push({ order, deadlineStatus });
    }
  }

  const lowStockParts = [...state.parts]
    .filter((p) => p.stock <= 1)
    .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));

  const allInTransitShipments = getInTransitShipments(state.transactions);
  const arrivingShipmentsNextDay = allInTransitShipments.filter(
    (tx) => (tx.arrivalDate || tx.date) <= nextOpenDate
  );

  const pendingNeedsCount = state.needsItems.filter((n) => n.status !== 'completed').length;

  return {
    closingDate,
    nextOpenDate,
    skippedWeekendDates,
    dayIncome,
    endingBalance,
    kasMasukHariIni,
    kasKeluarHariIni,
    netKasHariIni: kasMasukHariIni - kasKeluarHariIni,
    dayTransactionsCount,
    completedOrdersTodayCount,
    activeOrdersCount: activeOrders.length,
    urgentOrdersForNextDay,
    lowStockParts,
    arrivingShipmentsNextDay,
    allInTransitShipments,
    pendingNeedsCount,
  };
}

export type CartDeliveryChoice =
  | PartDeliveryType
  | {
      standard?: PartDeliveryType;
      watercool?: PartDeliveryType;
      custom_cables?: PartDeliveryType;
    };

export function isEquipmentCartItem(item: {
  category: string;
  purchaseTarget?: CartPurchaseTarget;
}): boolean {
  return (
    item.purchaseTarget === 'equipment' ||
    getPartStoreType(item.category) === 'custom_cables'
  );
}

export interface CartCheckoutSummary<
  T extends { category: string; qty: number; unitPrice: number; purchaseTarget?: CartPurchaseTarget } = {
    category: string;
    qty: number;
    unitPrice: number;
    purchaseTarget?: CartPurchaseTarget;
  },
> {
  standardItems: T[];
  watercoolItems: T[];
  customCableItems: T[];
  standardUnits: number;
  watercoolUnits: number;
  customCableUnits: number;
  totalUnits: number;
  standardSubtotal: number;
  watercoolSubtotal: number;
  customCableSubtotal: number;
  partsSubtotal: number;
  inventorySubtotal: number;
  equipmentSubtotal: number;
  standardDelivery: PartDeliveryType;
  watercoolDelivery: PartDeliveryType;
  customCableDelivery: PartDeliveryType;
  standardShippingFee: number;
  watercoolShippingFee: number;
  customCableShippingFee: number;
  totalShippingFee: number;
  standardTotal: number;
  watercoolTotal: number;
  customCableTotal: number;
  grandTotal: number;
  activeStoreCount: number;
  currentCash: number;
  remainingCash: number;
  isCashSufficient: boolean;
}

export function resolveStoreDeliveryChoices(choice: CartDeliveryChoice): {
  standardDelivery: PartDeliveryType;
  watercoolDelivery: PartDeliveryType;
  customCableDelivery: PartDeliveryType;
} {
  if (typeof choice === 'string') {
    const resolved: PartDeliveryType = choice === 'same_day' ? 'same_day' : 'next_day';
    return {
      standardDelivery: resolved,
      watercoolDelivery: resolved,
      customCableDelivery: resolved,
    };
  }
  return {
    standardDelivery: choice.standard === 'same_day' ? 'same_day' : 'next_day',
    watercoolDelivery: choice.watercool === 'same_day' ? 'same_day' : 'next_day',
    customCableDelivery: choice.custom_cables === 'same_day' ? 'same_day' : 'next_day',
  };
}

/**
 * Splits a unified cart into Toko Part Standar, Toko Part Watercool, and Toko Kabel Kustom,
 * computes separate Same Day shipping fees per active store, separates inventory vs equipment subtotals,
 * and previews remaining cash.
 */
export function computeCartCheckoutSummary<
  T extends { category: string; qty: number; unitPrice: number; purchaseTarget?: CartPurchaseTarget },
>(items: T[], deliveryChoice: CartDeliveryChoice, currentCash: number): CartCheckoutSummary<T> {
  const { standardDelivery, watercoolDelivery, customCableDelivery } =
    resolveStoreDeliveryChoices(deliveryChoice);
  const standardItems: T[] = [];
  const watercoolItems: T[] = [];
  const customCableItems: T[] = [];

  for (const item of items) {
    const storeType = getPartStoreType(item.category);
    if (storeType === 'custom_cables') {
      customCableItems.push(item);
    } else if (storeType === 'standard') {
      standardItems.push(item);
    } else {
      watercoolItems.push(item);
    }
  }

  const standardUnits = standardItems.reduce((sum, it) => sum + Math.max(0, it.qty), 0);
  const watercoolUnits = watercoolItems.reduce((sum, it) => sum + Math.max(0, it.qty), 0);
  const customCableUnits = customCableItems.reduce((sum, it) => sum + Math.max(0, it.qty), 0);

  const standardSubtotal = standardItems.reduce(
    (sum, it) => sum + Math.max(0, it.qty) * Math.max(0, it.unitPrice),
    0
  );
  const watercoolSubtotal = watercoolItems.reduce(
    (sum, it) => sum + Math.max(0, it.qty) * Math.max(0, it.unitPrice),
    0
  );
  const customCableSubtotal = customCableItems.reduce(
    (sum, it) => sum + Math.max(0, it.qty) * Math.max(0, it.unitPrice),
    0
  );

  let inventorySubtotal = 0;
  let equipmentSubtotal = 0;
  for (const item of items) {
    const lineTotal = Math.max(0, item.qty) * Math.max(0, item.unitPrice);
    if (isEquipmentCartItem(item)) {
      equipmentSubtotal += lineTotal;
    } else {
      inventorySubtotal += lineTotal;
    }
  }

  const standardShippingFee =
    standardItems.length > 0 && standardDelivery === 'same_day' ? SAME_DAY_SHIPPING_FEE : 0;
  const watercoolShippingFee =
    watercoolItems.length > 0 && watercoolDelivery === 'same_day' ? SAME_DAY_SHIPPING_FEE : 0;
  const customCableShippingFee =
    customCableItems.length > 0 && customCableDelivery === 'same_day' ? SAME_DAY_SHIPPING_FEE : 0;
  const totalShippingFee =
    standardShippingFee + watercoolShippingFee + customCableShippingFee;

  const standardTotal = standardSubtotal + standardShippingFee;
  const watercoolTotal = watercoolSubtotal + watercoolShippingFee;
  const customCableTotal = customCableSubtotal + customCableShippingFee;
  const partsSubtotal = standardSubtotal + watercoolSubtotal + customCableSubtotal;
  const grandTotal = partsSubtotal + totalShippingFee;
  const remainingCash = currentCash - grandTotal;

  return {
    standardItems,
    watercoolItems,
    customCableItems,
    standardUnits,
    watercoolUnits,
    customCableUnits,
    totalUnits: standardUnits + watercoolUnits + customCableUnits,
    standardSubtotal,
    watercoolSubtotal,
    customCableSubtotal,
    partsSubtotal,
    inventorySubtotal,
    equipmentSubtotal,
    standardDelivery,
    watercoolDelivery,
    customCableDelivery,
    standardShippingFee,
    watercoolShippingFee,
    customCableShippingFee,
    totalShippingFee,
    standardTotal,
    watercoolTotal,
    customCableTotal,
    grandTotal,
    activeStoreCount:
      (standardItems.length > 0 ? 1 : 0) +
      (watercoolItems.length > 0 ? 1 : 0) +
      (customCableItems.length > 0 ? 1 : 0),
    currentCash,
    remainingCash,
    isCashSufficient: remainingCash >= 0,
  };
}

export interface AggregatePartShortfall {
  partKey: string;
  partName: string;
  category: string;
  partId: number | null;
  pendingCount: number;
  totalNeeded: number;
  stock: number;
  shortfall: number;
  coveredByStock: number;
  inCartQty: number;
  inTransitQty: number;
  remainingToOrder: number;
  hasSharedContention: boolean;
  sourceLabels: string[];
  firstNeedsItemId: number;
}

export interface NeedItemShortfallStatus {
  item: NeedsItemRecord;
  aggregate: AggregatePartShortfall | null;
  stock: number;
  totalNeeded: number;
  shortfall: number;
  pendingCount: number;
  isAvailableIndividually: boolean;
  isFullyCovered: boolean;
  isContestedShortfall: boolean;
}

export function normalizePartNeedKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Aggregates pending part demand across ALL orders, PC builds (rakitan),
 * and used-PC repairs (rekondisi) by normalized part name, then compares
 * total combined demand against current inventory stock.
 *
 * Example:
 * - Order #1 needs 1x Part A, Order #2 needs 1x Part A, Stock = 1:
 *   totalNeeded = 2, stock = 1, shortfall = 1 -> BOTH orders are treated as short by 1.
 * - Add a Rakitan PC needing 1x Part A:
 *   totalNeeded = 3, stock = 1, shortfall = 2 -> ALL 3 needs reflect shortfall = 2.
 */
export function computeAggregatePartShortfalls(
  needsItems: NeedsItemRecord[],
  parts: PartRecord[],
  cartItems: CartItemRecord[] = [],
  pendingDeliveries: PendingDeliveryRecord[] = []
): Map<string, AggregatePartShortfall> {
  const partByKey = new Map<string, PartRecord>();
  const partById = new Map<number, PartRecord>();
  for (const p of parts) {
    partByKey.set(normalizePartNeedKey(p.name), p);
    partById.set(p.id, p);
  }

  const cartQtyByKey = new Map<string, number>();
  for (const c of cartItems) {
    if (isEquipmentCartItem(c)) continue;
    const matched = c.partId != null ? partById.get(c.partId) : undefined;
    const key = normalizePartNeedKey(matched?.name || c.partName);
    if (!key) continue;
    cartQtyByKey.set(key, (cartQtyByKey.get(key) || 0) + Math.max(0, c.qty));
  }

  const inTransitQtyByKey = new Map<string, number>();
  for (const del of pendingDeliveries) {
    if (del.status !== 'in_transit') continue;
    for (const it of del.items) {
      if (isEquipmentCartItem(it)) continue;
      const matched = it.partId != null ? partById.get(it.partId) : undefined;
      const key = normalizePartNeedKey(matched?.name || it.partName);
      if (!key) continue;
      inTransitQtyByKey.set(key, (inTransitQtyByKey.get(key) || 0) + Math.max(0, it.qty));
    }
  }

  const grouped = new Map<
    string,
    {
      partName: string;
      category: string;
      partId: number | null;
      pendingCount: number;
      totalNeeded: number;
      stock: number;
      sourceLabels: Set<string>;
      firstNeedsItemId: number;
    }
  >();

  for (const item of needsItems) {
    if (item.status === 'completed') continue;
    const key = normalizePartNeedKey(item.partName);
    if (!key) continue;

    const matched = partByKey.get(key);
    const qty = Math.max(0, item.qty);
    const label =
      (item.customerLabel || item.recipeName || '').trim() ||
      (item.jobType === 'rakit'
        ? 'Rakit PC'
        : item.jobType === 'rekondisi'
          ? 'Rekondisi PC'
          : item.orderId != null
            ? `Order #${item.orderId}`
            : 'Umum');

    const existing = grouped.get(key);
    if (existing) {
      existing.pendingCount += 1;
      existing.totalNeeded += qty;
      existing.sourceLabels.add(label);
    } else {
      const set = new Set<string>();
      set.add(label);
      grouped.set(key, {
        partName: matched?.name || item.partName.trim(),
        category: matched?.category || item.category,
        partId: matched?.id ?? null,
        pendingCount: 1,
        totalNeeded: qty,
        stock: matched?.stock ?? 0,
        sourceLabels: set,
        firstNeedsItemId: item.id,
      });
    }
  }

  const result = new Map<string, AggregatePartShortfall>();
  for (const [partKey, entry] of grouped.entries()) {
    const shortfall = Math.max(0, entry.totalNeeded - entry.stock);
    const coveredByStock = Math.min(entry.stock, entry.totalNeeded);
    const inCartQty = cartQtyByKey.get(partKey) || 0;
    const inTransitQty = inTransitQtyByKey.get(partKey) || 0;
    const remainingToOrder = Math.max(0, shortfall - inCartQty - inTransitQty);

    result.set(partKey, {
      partKey,
      partName: entry.partName,
      category: entry.category,
      partId: entry.partId,
      pendingCount: entry.pendingCount,
      totalNeeded: entry.totalNeeded,
      stock: entry.stock,
      shortfall,
      coveredByStock,
      inCartQty,
      inTransitQty,
      remainingToOrder,
      hasSharedContention: entry.pendingCount > 1 && shortfall > 0,
      sourceLabels: Array.from(entry.sourceLabels),
      firstNeedsItemId: entry.firstNeedsItemId,
    });
  }

  return result;
}

/**
 * Resolves shortfall & stock readiness for a single NeedsItemRecord against the
 * cross-order/cross-build aggregate demand map.
 */
export function getNeedItemShortfallStatus(
  item: NeedsItemRecord,
  aggregateMap: Map<string, AggregatePartShortfall>,
  parts: PartRecord[]
): NeedItemShortfallStatus {
  const key = normalizePartNeedKey(item.partName);
  const matched = parts.find((p) => normalizePartNeedKey(p.name) === key);
  const stock = matched?.stock ?? 0;

  if (item.status === 'completed') {
    return {
      item,
      aggregate: null,
      stock,
      totalNeeded: item.qty,
      shortfall: 0,
      pendingCount: 0,
      isAvailableIndividually: stock >= item.qty,
      isFullyCovered: true,
      isContestedShortfall: false,
    };
  }

  const aggregate = aggregateMap.get(key) ?? null;
  const totalNeeded = aggregate?.totalNeeded ?? Math.max(0, item.qty);
  const shortfall = aggregate?.shortfall ?? Math.max(0, totalNeeded - stock);
  const pendingCount = aggregate?.pendingCount ?? 1;
  const isAvailableIndividually = stock >= item.qty;
  const isFullyCovered = shortfall === 0;
  const isContestedShortfall = shortfall > 0 && isAvailableIndividually;

  return {
    item,
    aggregate,
    stock,
    totalNeeded,
    shortfall,
    pendingCount,
    isAvailableIndividually,
    isFullyCovered,
    isContestedShortfall,
  };
}

export type GroupedNeedsActionState =
  | 'completed'
  | 'sufficient'
  | 'in_cart'
  | 'in_transit'
  | 'buy';

export interface GroupedNeedsRow {
  groupKey: string;
  partKey: string;
  partName: string;
  category: string;
  isCompleted: boolean;
  items: NeedsItemRecord[];
  filteredQty: number;
  matchedPart: PartRecord | null;
  stock: number;
  unitPrice: number | null;
  totalNeededGlobal: number;
  pendingCountGlobal: number;
  shortfall: number;
  inCartQty: number;
  inTransitQty: number;
  earliestArrivalDate: string | null;
  remainingToOrder: number;
  isFullyCovered: boolean;
  isContestedShortfall: boolean;
  shouldShowBuyButton: boolean;
  actionState: GroupedNeedsActionState;
  sourceLabels: string[];
}

/**
 * Groups filtered NeedsItemRecord items by normalized part name & status bucket
 * ('pending' vs 'completed'), resolving unified stock shortfall, pipeline coverage
 * (Cart + In-Transit), and whether the single `Beli` button should be displayed.
 */
export function groupNeedsItems(
  filteredItems: NeedsItemRecord[],
  aggregateMap: Map<string, AggregatePartShortfall>,
  parts: PartRecord[],
  pendingDeliveries: PendingDeliveryRecord[] = []
): GroupedNeedsRow[] {
  const partByKey = new Map<string, PartRecord>();
  const partById = new Map<number, PartRecord>();
  for (const p of parts) {
    partByKey.set(normalizePartNeedKey(p.name), p);
    partById.set(p.id, p);
  }

  const earliestArrivalByKey = new Map<string, string>();
  for (const del of pendingDeliveries) {
    if (del.status !== 'in_transit') continue;
    for (const it of del.items) {
      if (isEquipmentCartItem(it)) continue;
      const matched = it.partId != null ? partById.get(it.partId) : undefined;
      const key = normalizePartNeedKey(matched?.name || it.partName);
      if (!key) continue;
      const prev = earliestArrivalByKey.get(key);
      if (!prev || del.arrivalDate < prev) {
        earliestArrivalByKey.set(key, del.arrivalDate);
      }
    }
  }

  const buckets = new Map<
    string,
    {
      partKey: string;
      isCompleted: boolean;
      items: NeedsItemRecord[];
    }
  >();

  for (const item of filteredItems) {
    const partKey = normalizePartNeedKey(item.partName);
    const isCompleted = item.status === 'completed';
    const groupKey = `${partKey || `id-${item.id}`}::${isCompleted ? 'completed' : 'pending'}`;
    const existing = buckets.get(groupKey);
    if (existing) {
      existing.items.push(item);
    } else {
      buckets.set(groupKey, {
        partKey,
        isCompleted,
        items: [item],
      });
    }
  }

  const rows: GroupedNeedsRow[] = [];
  for (const [groupKey, bucket] of buckets.entries()) {
    const { partKey, isCompleted, items } = bucket;
    const primary = items[0];
    const matchedPart = partByKey.get(partKey) ?? null;
    const stock = matchedPart?.stock ?? 0;
    const filteredQty = items.reduce((sum, it) => sum + Math.max(0, it.qty), 0);

    const priceItem = items.find((it) => it.buyPrice != null);
    const unitPrice = priceItem?.buyPrice ?? matchedPart?.buyPrice ?? null;

    if (isCompleted) {
      rows.push({
        groupKey,
        partKey,
        partName: matchedPart?.name || primary.partName,
        category: matchedPart?.category || primary.category,
        isCompleted: true,
        items,
        filteredQty,
        matchedPart,
        stock,
        unitPrice,
        totalNeededGlobal: filteredQty,
        pendingCountGlobal: 0,
        shortfall: 0,
        inCartQty: 0,
        inTransitQty: 0,
        earliestArrivalDate: null,
        remainingToOrder: 0,
        isFullyCovered: true,
        isContestedShortfall: false,
        shouldShowBuyButton: false,
        actionState: 'completed',
        sourceLabels: [],
      });
      continue;
    }

    const agg = aggregateMap.get(partKey) ?? null;
    const totalNeededGlobal = agg?.totalNeeded ?? filteredQty;
    const pendingCountGlobal = agg?.pendingCount ?? items.length;
    const shortfall = agg?.shortfall ?? Math.max(0, totalNeededGlobal - stock);
    const inCartQty = agg?.inCartQty ?? 0;
    const inTransitQty = agg?.inTransitQty ?? 0;
    const remainingToOrder =
      agg?.remainingToOrder ?? Math.max(0, shortfall - inCartQty - inTransitQty);
    const isFullyCovered = shortfall === 0;
    const isContestedShortfall =
      shortfall > 0 &&
      (Boolean(agg?.hasSharedContention) ||
        items.some((it) => stock >= Math.max(0, it.qty)));
    const shouldShowBuyButton = shortfall > 0 && remainingToOrder > 0;
    const actionState: GroupedNeedsActionState = isFullyCovered
      ? 'sufficient'
      : shouldShowBuyButton
        ? 'buy'
        : inCartQty > 0
          ? 'in_cart'
          : 'in_transit';

    rows.push({
      groupKey,
      partKey,
      partName: matchedPart?.name || primary.partName,
      category: matchedPart?.category || primary.category,
      isCompleted: false,
      items,
      filteredQty,
      matchedPart,
      stock,
      unitPrice,
      totalNeededGlobal,
      pendingCountGlobal,
      shortfall,
      inCartQty,
      inTransitQty,
      earliestArrivalDate: earliestArrivalByKey.get(partKey) ?? null,
      remainingToOrder,
      isFullyCovered,
      isContestedShortfall,
      shouldShowBuyButton,
      actionState,
      sourceLabels: agg?.sourceLabels ?? [],
    });
  }

  return rows;
}

export const NOTE_CATEGORY_META: Record<
  WorkshopNoteCategory,
  { label: string; description: string }
> = {
  umum: { label: 'Umum', description: 'Catatan harian & pengingat operasional bengkel' },
  servis: { label: 'Servis', description: 'Follow-up pelanggan & diagnosa kerusakan' },
  rakit: { label: 'Rakit PC', description: 'Spec komponen, kabel, & request rakitan' },
  belanja: { label: 'Belanja Part', description: 'Daftar belanja stok & catatan supplier' },
  keuangan: { label: 'Keuangan', description: 'Arus kas, pajangan etalase, & evaluasi margin' },
};

export function sortAndFilterNotes(
  notes: WorkshopNoteRecord[],
  options: {
    search?: string;
    category?: WorkshopNoteCategory | 'all';
    status?: 'all' | 'active' | 'done';
  } = {}
): WorkshopNoteRecord[] {
  const q = (options.search || '').trim().toLowerCase();
  const cat = options.category ?? 'all';
  const status = options.status ?? 'all';

  return notes
    .filter((note) => {
      if (status === 'active' && note.isDone) return false;
      if (status === 'done' && !note.isDone) return false;
      if (cat !== 'all' && note.category !== cat) return false;
      if (q) {
        const matchTitle = note.title.toLowerCase().includes(q);
        const matchContent = note.content.toLowerCase().includes(q);
        if (!matchTitle && !matchContent) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.id - a.id;
    });
}

export interface DailyRecapArrivedDelivery {
  id: number;
  orderDate: string;
  arrivalDate: string;
  items: PendingDeliveryItem[];
  totalUnits: number;
  totalCost: number;
}

export interface DailyRecapReport {
  closedDate: string;
  nextDate: string;
  isTransition: boolean;
  skippedWeekendDates: string[];
  dayIncome: IncomeStatementReport;
  endingBalance: BalanceSheetReport;
  openingCash: number;
  dayTransactionsCount: number;
  // Pemasukan & Kas Masuk (berbasis cash diterima)
  pendapatanJasa: { count: number; amount: number };
  penjualanRakitan: { count: number; amount: number };
  penjualanPcBekas: { count: number; amount: number };
  penjualanPart: { count: number; units: number; amount: number };
  modalAwalMasuk: { count: number; amount: number };
  totalKasMasukClosedDate: number;
  // Pengeluaran & Kas Keluar
  pembelianPartClosedDate: { count: number; amount: number };
  pembelianPcBekas: { count: number; amount: number };
  pembelianPeralatan: { count: number; amount: number };
  biayaOngkir: { count: number; amount: number };
  totalKasKeluarClosedDate: number;
  pemakaianPartClosedDate: { count: number; units: number; amount: number };
  netArusKasClosedDate: number;
  // Pengiriman Next Day yang tiba pada hari baru
  arrivedDeliveries: DailyRecapArrivedDelivery[];
  arrivedDeliveriesTotalCost: number;
  arrivedDeliveriesTotalUnits: number;
  inTransitRemainingCount: number;
  // Pajangan Toko (Etalase) & penjualan tunai bergiliran
  shopDisplay: {
    activeCount: number;
    activeListingValue: number;
    listedClosedDateCount: number;
    soldClosedDateCount: number;
    soldClosedDateAmount: number;
    newlySoldItems: Array<{
      id: number;
      name: string;
      sourceType: 'rakit' | 'rekondisi';
      listingPrice: number;
      saleDate: string;
    }>;
  };
  // Hal penting operasional
  completedOrdersClosedDate: ServiceOrderRecord[];
  activeOrdersCount: number;
  urgentOrders: EndOfDayUrgentOrder[];
  shortParts: {
    shortPartsCount: number;
    totalShortfallUnits: number;
    totalRemainingToOrderUnits: number;
    items: AggregatePartShortfall[];
  };
  activeNotes: {
    totalActiveCount: number;
    pinnedCount: number;
    items: WorkshopNoteRecord[];
  };
}

/**
 * Computes a complete Daily Recap (financial income/expenses + operational priorities)
 * for `closedDate`, comparing `prevState` (before advancing) to `nextState` (after advancing).
 * Can also be called with `(state, state, today, today)` for a live same-day recap preview.
 */
export function computeDailyRecap(
  prevState: WorkshopState,
  nextState: WorkshopState,
  closedDate: string,
  nextDate: string
): DailyRecapReport {
  const isTransition = closedDate !== nextDate;
  const skippedWeekendDates = isTransition
    ? getSkippedWeekendDates(closedDate, nextDate)
    : [];

  const openingCash = computeBalanceSheet(prevState.transactions).kas;
  const endingBalance = computeBalanceSheet(nextState.transactions);
  const dayIncome = computeIncomeStatement(nextState.transactions, closedDate, closedDate);

  const pendapatanJasa = { count: 0, amount: 0 };
  const penjualanRakitan = { count: 0, amount: 0 };
  const penjualanPcBekas = { count: 0, amount: 0 };
  const penjualanPart = { count: 0, units: 0, amount: 0 };
  const modalAwalMasuk = { count: 0, amount: 0 };

  const pembelianPartClosedDate = { count: 0, amount: 0 };
  const pembelianPcBekas = { count: 0, amount: 0 };
  const pembelianPeralatan = { count: 0, amount: 0 };
  const biayaOngkir = { count: 0, amount: 0 };
  const pemakaianPartClosedDate = { count: 0, units: 0, amount: 0 };

  let dayTransactionsCount = 0;

  for (const tx of nextState.transactions) {
    if (tx.date === closedDate) {
      dayTransactionsCount += 1;

      switch (tx.type) {
        case 'modal_awal':
          modalAwalMasuk.count += 1;
          modalAwalMasuk.amount += tx.nominal;
          break;
        case 'pendapatan_jasa':
          pendapatanJasa.count += 1;
          pendapatanJasa.amount += tx.nominal;
          break;
        case 'penjualan_rakitan':
          penjualanRakitan.count += 1;
          penjualanRakitan.amount += tx.nominal;
          break;
        case 'penjualan_pc_bekas':
          penjualanPcBekas.count += 1;
          penjualanPcBekas.amount += tx.nominal;
          break;
        case 'penjualan_part': {
          const soldQty = Math.max(1, Math.round(tx.qty ?? 1));
          penjualanPart.count += 1;
          penjualanPart.units += soldQty;
          penjualanPart.amount += tx.nominal;
          if (tx.usageContext !== 'jual_manual' && (tx.unitPrice ?? 0) > 0) {
            pemakaianPartClosedDate.units += soldQty;
          }
          break;
        }
        case 'pembelian_part':
          pembelianPartClosedDate.count += 1;
          pembelianPartClosedDate.amount += tx.nominal;
          break;
        case 'pembelian_pc_bekas':
          pembelianPcBekas.count += 1;
          pembelianPcBekas.amount += tx.nominal;
          break;
        case 'pembelian_peralatan':
          pembelianPeralatan.count += 1;
          pembelianPeralatan.amount += tx.nominal;
          break;
        case 'penjualan_peralatan':
          penjualanPart.count += 1;
          penjualanPart.units += Math.max(1, Math.round(tx.qty ?? 1));
          penjualanPart.amount += tx.nominal;
          break;
        case 'biaya_ongkir':
          biayaOngkir.count += 1;
          biayaOngkir.amount += tx.nominal;
          break;
        case 'pemakaian_part':
          pemakaianPartClosedDate.count += 1;
          pemakaianPartClosedDate.units += Math.abs(tx.qty ?? 0);
          pemakaianPartClosedDate.amount += tx.nominal;
          break;
        default:
          break;
      }
    }
  }

  const totalKasMasukClosedDate =
    pendapatanJasa.amount +
    penjualanRakitan.amount +
    penjualanPcBekas.amount +
    penjualanPart.amount +
    modalAwalMasuk.amount;

  const totalKasKeluarClosedDate =
    pembelianPartClosedDate.amount +
    pembelianPcBekas.amount +
    pembelianPeralatan.amount +
    biayaOngkir.amount;

  const netArusKasClosedDate = totalKasMasukClosedDate - totalKasKeluarClosedDate;

  // Next Day deliveries settled during this day transition
  const prevInTransitIds = new Set(
    (prevState.pendingDeliveries || [])
      .filter((d) => d.status === 'in_transit')
      .map((d) => d.id)
  );
  const arrivedDeliveries: DailyRecapArrivedDelivery[] = isTransition
    ? (nextState.pendingDeliveries || [])
        .filter((d) => prevInTransitIds.has(d.id) && d.status === 'delivered')
        .map((d) => {
          const totalUnits = d.items.reduce((sum, it) => sum + Math.max(0, it.qty), 0);
          const totalCost = d.items.reduce(
            (sum, it) => sum + Math.max(0, it.qty) * Math.max(0, it.unitPrice),
            0
          );
          return {
            id: d.id,
            orderDate: d.orderDate,
            arrivalDate: d.arrivalDate,
            items: d.items,
            totalUnits,
            totalCost,
          };
        })
    : [];

  const arrivedDeliveriesTotalCost = arrivedDeliveries.reduce((s, d) => s + d.totalCost, 0);
  const arrivedDeliveriesTotalUnits = arrivedDeliveries.reduce((s, d) => s + d.totalUnits, 0);
  const inTransitRemainingCount = (nextState.pendingDeliveries || []).filter(
    (d) => d.status === 'in_transit'
  ).length;

  // Shop Display (Etalase) summary & staggered sales on transition
  const prevListedIds = new Set(
    (prevState.shopListings || []).filter((s) => s.status === 'listed').map((s) => s.id)
  );
  const nextShopListings = nextState.shopListings || [];
  const activeShopListings = nextShopListings.filter((s) => s.status === 'listed');
  const soldClosedDateItems = nextShopListings.filter(
    (s) => s.status === 'sold' && s.saleDate === closedDate
  );
  const newlySoldItems = isTransition
    ? nextShopListings
        .filter((s) => s.status === 'sold' && prevListedIds.has(s.id))
        .map((s) => ({
          id: s.id,
          name: s.name,
          sourceType: s.sourceType,
          listingPrice: s.listingPrice,
          saleDate: s.saleDate || nextDate,
        }))
    : [];

  // Service orders & deadlines relative to nextDate
  const allOrders = nextState.serviceOrders || [];
  const completedOrdersClosedDate = allOrders.filter(
    (o) => o.status === 'completed' && o.completedDate === closedDate
  );
  const activeOrders = sortOrdersByPriority(
    allOrders.filter((o) => o.status !== 'completed')
  );
  const urgentOrders: EndOfDayUrgentOrder[] = [];
  for (const order of activeOrders) {
    const deadlineStatus = getOrderDeadlineStatus(order.deadlineDate, order.status, nextDate);
    if (
      deadlineStatus.urgency === 'overdue' ||
      deadlineStatus.urgency === 'today' ||
      deadlineStatus.urgency === 'soon'
    ) {
      urgentOrders.push({ order, deadlineStatus });
    }
  }

  // Short parts across pending needs in nextState
  const aggMap = computeAggregatePartShortfalls(
    nextState.needsItems || [],
    nextState.parts || [],
    nextState.cartItems || [],
    nextState.pendingDeliveries || []
  );
  const shortPartItems = Array.from(aggMap.values())
    .filter((a) => a.shortfall > 0)
    .sort((a, b) => b.remainingToOrder - a.remainingToOrder || b.shortfall - a.shortfall);

  // Active notes
  const sortedActiveNotes = sortAndFilterNotes(nextState.notes || [], { status: 'active' });

  return {
    closedDate,
    nextDate,
    isTransition,
    skippedWeekendDates,
    dayIncome,
    endingBalance,
    openingCash,
    dayTransactionsCount,
    pendapatanJasa,
    penjualanRakitan,
    penjualanPcBekas,
    penjualanPart,
    modalAwalMasuk,
    totalKasMasukClosedDate,
    pembelianPartClosedDate,
    pembelianPcBekas,
    pembelianPeralatan,
    biayaOngkir,
    totalKasKeluarClosedDate,
    pemakaianPartClosedDate,
    netArusKasClosedDate,
    arrivedDeliveries,
    arrivedDeliveriesTotalCost,
    arrivedDeliveriesTotalUnits,
    inTransitRemainingCount,
    shopDisplay: {
      activeCount: activeShopListings.length,
      activeListingValue: activeShopListings.reduce((s, item) => s + Math.max(0, item.listingPrice), 0),
      listedClosedDateCount: nextShopListings.filter((s) => s.listedDate === closedDate).length,
      soldClosedDateCount: soldClosedDateItems.length,
      soldClosedDateAmount: soldClosedDateItems.reduce((s, item) => s + Math.max(0, item.listingPrice), 0),
      newlySoldItems,
    },
    completedOrdersClosedDate,
    activeOrdersCount: activeOrders.length,
    urgentOrders,
    shortParts: {
      shortPartsCount: shortPartItems.length,
      totalShortfallUnits: shortPartItems.reduce((s, a) => s + a.shortfall, 0),
      totalRemainingToOrderUnits: shortPartItems.reduce((s, a) => s + a.remainingToOrder, 0),
      items: shortPartItems,
    },
    activeNotes: {
      totalActiveCount: sortedActiveNotes.length,
      pinnedCount: sortedActiveNotes.filter((n) => n.isPinned).length,
      items: sortedActiveNotes,
    },
  };
}

export interface DashboardCategoryShare {
  category: string;
  value: number;
  units: number;
  sharePct: number;
}

export interface DashboardVisualMetrics {
  dates7d: string[];
  cashTrend7d: number[];
  inventoryTrend7d: number[];
  netProfitTrend7d: number[];
  partCoveragePct: number;
  coveredNeedsCount: number;
  totalPendingNeedsCount: number;
  orderReadinessPct: number;
  readyOrdersCount: number;
  totalActiveOrdersCount: number;
  topPartCategories: DashboardCategoryShare[];
}

/**
 * Computes deterministic 7-day historical financial curves and operational readiness ratios
 * from recorded transactions, parts inventory, service orders, and needs items.
 */
export function computeDashboardVisualMetrics(
  state: WorkshopState,
  currentDate: string
): DashboardVisualMetrics {
  const dates7d: string[] = [];
  for (let offset = -6; offset <= 0; offset++) {
    dates7d.push(addDaysISO(currentDate, offset));
  }

  const cashTrend7d: number[] = [];
  const inventoryTrend7d: number[] = [];
  const netProfitTrend7d: number[] = [];

  for (const d of dates7d) {
    const bs = computeBalanceSheet(state.transactions || [], d);
    const dayInc = computeIncomeStatement(state.transactions || [], d, d);
    cashTrend7d.push(bs.kas);
    inventoryTrend7d.push(bs.persediaanTotal);
    netProfitTrend7d.push(dayInc.labaBersih);
  }

  const pendingNeeds = (state.needsItems || []).filter((n) => n.status !== 'completed');
  const aggShortfalls = computeAggregatePartShortfalls(
    state.needsItems || [],
    state.parts || [],
    state.cartItems || [],
    state.pendingDeliveries || []
  );
  const coveredNeedsCount = pendingNeeds.filter((n) => {
    const st = getNeedItemShortfallStatus(n, aggShortfalls, state.parts || []);
    return st.isFullyCovered;
  }).length;
  const totalPendingNeedsCount = pendingNeeds.length;
  const partCoveragePct =
    totalPendingNeedsCount > 0
      ? Math.round((coveredNeedsCount / totalPendingNeedsCount) * 100)
      : 100;

  const activeOrders = (state.serviceOrders || []).filter((o) => o.status !== 'completed');
  const readyOrdersCount = activeOrders.filter((o) => {
    if (o.status === 'in_progress') return true;
    return getOrderWorkReadiness(o.orderDate, currentDate).canStartWork;
  }).length;
  const totalActiveOrdersCount = activeOrders.length;
  const orderReadinessPct =
    totalActiveOrdersCount > 0
      ? Math.round((readyOrdersCount / totalActiveOrdersCount) * 100)
      : 100;

  const catTotals = new Map<string, { value: number; units: number }>();
  let totalPartsValue = 0;
  for (const part of state.parts || []) {
    const stock = Math.max(0, part.stock || 0);
    const val = stock * Math.max(0, part.buyPrice || 0);
    totalPartsValue += val;
    const prev = catTotals.get(part.category) || { value: 0, units: 0 };
    catTotals.set(part.category, {
      value: prev.value + val,
      units: prev.units + stock,
    });
  }

  const topPartCategories: DashboardCategoryShare[] = Array.from(catTotals.entries())
    .map(([category, info]) => ({
      category,
      value: info.value,
      units: info.units,
      sharePct: totalPartsValue > 0 ? Math.round((info.value / totalPartsValue) * 100) : 0,
    }))
    .filter((c) => c.value > 0 || c.units > 0)
    .sort((a, b) => b.value - a.value || b.units - a.units)
    .slice(0, 5);

  return {
    dates7d,
    cashTrend7d,
    inventoryTrend7d,
    netProfitTrend7d,
    partCoveragePct,
    coveredNeedsCount,
    totalPendingNeedsCount,
    orderReadinessPct,
    readyOrdersCount,
    totalActiveOrdersCount,
    topPartCategories,
  };
}

export interface LowStockRestockAlert {
  partId: number;
  partName: string;
  category: string;
  buyPrice: number;
  currentStock: number;
  inCartQty: number;
  inTransitQty: number;
  effectiveStock: number;
  targetStock: number;
  reorderPoint: number;
  pendingNeedsQty: number;
  recommendedQty: number;
  movementStatus: MovementStatus;
  isNewObservation: boolean;
  weightedDailyRate: number;
  daysOfStock: number | null;
  recommendedDelivery: PartDeliveryType;
  isWeekendBuffer: boolean;
  outCount: number;
  outQty30d: number;
  avgQtyPerOut: number;
  relativeScore: number;
  severity: 'critical' | 'warning';
  reason: string;
}

/**
 * Identifies parts needing proactive Next-Day (free shipping) restock before hitting zero,
 * as well as any parts short for pending Customer Orders / PC Builds (`needsItems`),
 * accounting for stock in Cart and In-Transit deliveries.
 */
export function computeLowStockRestockAlerts(params: {
  parts: PartRecord[];
  transactions: TransactionRecord[];
  settings: Pick<WorkshopSettingsRecord, 'fastMovingMin' | 'mediumMovingMin'> &
    Partial<Pick<WorkshopSettingsRecord, 'movementWindowDays'>>;
  referenceDate: string;
  cartItems?: CartItemRecord[];
  pendingDeliveries?: PendingDeliveryRecord[];
  needsItems?: NeedsItemRecord[];
}): LowStockRestockAlert[] {
  const {
    parts,
    transactions,
    settings,
    referenceDate,
    cartItems = [],
    pendingDeliveries = [],
    needsItems = [],
  } = params;

  const movements = computePartMovements(parts, transactions, settings, referenceDate);
  const weekday = getWeekdayUTC(referenceDate || DEFAULT_START_DATE_ISO);
  const isWeekendBuffer = weekday === 4 || weekday === 5; // Thu/Fri before Sat-Sun closure

  const cartQtyById = new Map<number, number>();
  const cartQtyByName = new Map<string, number>();
  for (const c of cartItems) {
    if (isEquipmentCartItem(c)) continue;
    const q = Math.max(0, c.qty || 0);
    if (q <= 0) continue;
    if (c.partId != null) {
      cartQtyById.set(c.partId, (cartQtyById.get(c.partId) ?? 0) + q);
    }
    const key = c.partName.trim().toLowerCase();
    if (key) cartQtyByName.set(key, (cartQtyByName.get(key) ?? 0) + q);
  }

  const transitQtyById = new Map<number, number>();
  const transitQtyByName = new Map<string, number>();
  for (const del of pendingDeliveries) {
    if (del.status !== 'in_transit') continue;
    for (const it of del.items || []) {
      if (isEquipmentCartItem(it)) continue;
      const q = Math.max(0, it.qty || 0);
      if (q <= 0) continue;
      if (it.partId != null) {
        transitQtyById.set(it.partId, (transitQtyById.get(it.partId) ?? 0) + q);
      }
      const key = it.partName.trim().toLowerCase();
      if (key) transitQtyByName.set(key, (transitQtyByName.get(key) ?? 0) + q);
    }
  }

  const pendingNeedsByName = new Map<string, number>();
  for (const need of needsItems) {
    if (need.status === 'completed') continue;
    const q = Math.max(0, need.qty || 0);
    if (q <= 0) continue;
    const key = need.partName.trim().toLowerCase();
    if (key) pendingNeedsByName.set(key, (pendingNeedsByName.get(key) ?? 0) + q);
  }

  const alerts: LowStockRestockAlert[] = [];

  for (const m of movements) {
    const nameKey = m.partName.trim().toLowerCase();
    const pendingNeedsQty = pendingNeedsByName.get(nameKey) ?? 0;
    const isTrackedDemand = m.status === 'Fast Moving' || m.status === 'Medium Moving';

    const inCartQty = cartQtyById.get(m.partId) ?? cartQtyByName.get(nameKey) ?? 0;
    const inTransitQty = transitQtyById.get(m.partId) ?? transitQtyByName.get(nameKey) ?? 0;
    const currentStock = Math.max(0, m.stock || 0);
    const effectiveStock = currentStock + inCartQty + inTransitQty;

    // Non-Fast/Medium parts only alert when there is an unfulfilled active order/build shortfall
    if (!isTrackedDemand && pendingNeedsQty <= effectiveStock) continue;

    const dailyRate = m.weightedDailyRate ?? 0;
    const avgQtyPerOut = m.outCount > 0 ? Math.max(1, Math.ceil(m.outQty30d / m.outCount)) : 1;
    const leadDays = isWeekendBuffer ? 1.5 : 1;

    let reorderPoint = pendingNeedsQty;
    let targetStock = pendingNeedsQty;

    if (m.status === 'Fast Moving') {
      const safetyStock = Math.max(2, Math.ceil(dailyRate * 2));
      reorderPoint =
        Math.max(3, Math.ceil(dailyRate * leadDays) + safetyStock) + pendingNeedsQty;
      targetStock =
        Math.max(4, Math.ceil(dailyRate * 5) + safetyStock) + pendingNeedsQty;
    } else if (m.status === 'Medium Moving') {
      const safetyStock = Math.max(1, Math.ceil(dailyRate * 1.5));
      reorderPoint =
        Math.max(2, Math.ceil(dailyRate * leadDays) + safetyStock) + pendingNeedsQty;
      targetStock =
        Math.max(3, Math.ceil(dailyRate * 4) + safetyStock) + pendingNeedsQty;
    }

    if (effectiveStock > reorderPoint || effectiveStock >= targetStock) continue;

    const recommendedQty = Math.max(1, targetStock - effectiveStock);
    const daysOfStock = dailyRate > 0 ? Number((effectiveStock / dailyRate).toFixed(1)) : null;

    const needsSameDay =
      effectiveStock === 0 &&
      (pendingNeedsQty > 0 || (m.status === 'Fast Moving' && dailyRate >= 1));
    const recommendedDelivery: PartDeliveryType = needsSameDay ? 'same_day' : 'next_day';

    const severity: 'critical' | 'warning' =
      effectiveStock === 0 || (daysOfStock !== null && daysOfStock < 1.2)
        ? 'critical'
        : 'warning';

    const reason =
      pendingNeedsQty > 0 && !isTrackedDemand
        ? `Dibutuhkan ${pendingNeedsQty} unit untuk pesanan/rakitan aktif (${recommendedDelivery === 'same_day' ? 'Same Day mendesak' : 'Next Day Gratis Ongkir'})`
        : `Sisa ±${daysOfStock ?? 0} hari kerja (laju ${dailyRate}/hari) · Target siklus ${m.status === 'Fast Moving' ? '5' : '4'} hari = ${targetStock} unit · ${recommendedDelivery === 'next_day' ? 'Pesan Next Day Gratis Ongkir' : 'Stok 0: butuh Same Day'}`;

    alerts.push({
      partId: m.partId,
      partName: m.partName,
      category: m.category,
      buyPrice: m.buyPrice,
      currentStock,
      inCartQty,
      inTransitQty,
      effectiveStock,
      targetStock,
      reorderPoint,
      pendingNeedsQty,
      recommendedQty,
      movementStatus: m.status,
      isNewObservation: Boolean(m.isNewObservation),
      weightedDailyRate: dailyRate,
      daysOfStock,
      recommendedDelivery,
      isWeekendBuffer,
      outCount: m.outCount,
      outQty30d: m.outQty30d,
      avgQtyPerOut,
      relativeScore: m.relativeScore,
      severity,
      reason,
    });
  }

  return alerts.sort((a, b) => {
    if (a.recommendedDelivery !== b.recommendedDelivery) {
      return a.recommendedDelivery === 'same_day' ? -1 : 1;
    }
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    if (a.movementStatus !== b.movementStatus) {
      const rank = { 'Fast Moving': 0, 'Medium Moving': 1, 'Slow Moving': 2 };
      return rank[a.movementStatus] - rank[b.movementStatus];
    }
    const aDays = a.daysOfStock ?? Number.POSITIVE_INFINITY;
    const bDays = b.daysOfStock ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return b.recommendedQty - a.recommendedQty;
  });
}

export interface OrderBudgetSummary {
  maxBudget: number | null;
  usedCost: number;
  pendingCost: number;
  totalEstimatedCost: number;
  remainingBudget: number | null;
  usedPct: number;
  status: 'none' | 'safe' | 'near' | 'over';
}

/**
 * Computes customer budget utilization against parts already consumed and pending
 * part requirements linked to a service order.
 */
export function computeOrderBudgetStatus(params: {
  order: ServiceOrderRecord;
  linkedNeeds: NeedsItemRecord[];
  parts: PartRecord[];
}): OrderBudgetSummary {
  const { order, linkedNeeds, parts } = params;

  let usedCost = 0;
  let pendingCost = 0;
  for (const need of linkedNeeds) {
    const matched = parts.find(
      (p) => p.name.trim().toLowerCase() === need.partName.trim().toLowerCase()
    );
    const unitCost = Math.max(0, matched?.buyPrice ?? need.buyPrice ?? 0);
    const lineCost = unitCost * Math.max(1, need.qty || 1);
    if (need.status === 'completed') {
      usedCost += lineCost;
    } else {
      pendingCost += lineCost;
    }
  }

  const totalEstimatedCost = usedCost + pendingCost;
  const maxBudget =
    order.maxBudget != null && Number.isFinite(order.maxBudget) && order.maxBudget > 0
      ? Math.round(order.maxBudget)
      : null;

  if (maxBudget == null) {
    return {
      maxBudget: null,
      usedCost,
      pendingCost,
      totalEstimatedCost,
      remainingBudget: null,
      usedPct: 0,
      status: 'none',
    };
  }

  const remainingBudget = maxBudget - totalEstimatedCost;
  const usedPct = Math.round((totalEstimatedCost / maxBudget) * 100);
  const status: OrderBudgetSummary['status'] =
    totalEstimatedCost > maxBudget ? 'over' : usedPct >= 85 ? 'near' : 'safe';

  return {
    maxBudget,
    usedCost,
    pendingCost,
    totalEstimatedCost,
    remainingBudget,
    usedPct,
    status,
  };
}

export type FinancialRatioCategory = 'profitabilitas' | 'likuiditas' | 'efisiensi';
export type FinancialRatioStatus = 'healthy' | 'warning' | 'critical' | 'neutral';

export interface FinancialRatioItem {
  id: string;
  category: FinancialRatioCategory;
  name: string;
  shortName: string;
  value: number | null;
  unit: '%' | 'x' | 'hari';
  formattedValue: string;
  formula: string;
  benchmarkText: string;
  status: FinancialRatioStatus;
  statusLabel: string;
  progressPct: number;
  insight: string;
  recommendation: string;
}

export interface FinancialRatiosAnalysis {
  startDate?: string;
  endDate?: string;
  income: IncomeStatementReport;
  balance: BalanceSheetReport;
  profitability: RevenueProfitabilitySummary;
  ratios: FinancialRatioItem[];
  healthyCount: number;
  warningCount: number;
  criticalCount: number;
  neutralCount: number;
  overallStatus: 'Sehat' | 'Cukup Baik' | 'Perlu Evaluasi' | 'Belum Ada Data';
  summaryInsights: string[];
}

function roundRatio(val: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

/**
 * Computes actionable financial ratios across Profitability, Liquidity & Asset Structure,
 * and Workshop Operational / Inventory Efficiency for the selected reporting period.
 */
export function computeFinancialRatios(params: {
  transactions: TransactionRecord[];
  parts: PartRecord[];
  startDate?: string;
  endDate?: string;
}): FinancialRatiosAnalysis {
  const { transactions, parts, startDate, endDate } = params;
  const income = computeIncomeStatement(transactions, startDate, endDate);
  const balance = computeBalanceSheet(transactions, endDate);
  const profitability = computeRevenueProfitability(transactions, startDate, endDate);
  const invTotals = computeInventoryTotalsFromParts(parts);

  const rev = income.totalPendapatan;
  const totalCurrentAssets =
    Math.max(0, balance.kas) +
    Math.max(0, balance.persediaanTotal) +
    Math.max(0, balance.persediaanPcBekas) +
    Math.max(0, balance.persediaanDalamPerjalanan);
  const totalStockValue = Math.max(0, balance.persediaanTotal + balance.persediaanPcBekas);

  const ratios: FinancialRatioItem[] = [];

  // 1. Gross Profit Margin (GPM)
  const gpm = rev > 0 ? roundRatio((income.labaKotor / rev) * 100) : null;
  const gpmStatus: FinancialRatioStatus =
    gpm === null ? 'neutral' : gpm >= 35 ? 'healthy' : gpm >= 20 ? 'warning' : 'critical';
  ratios.push({
    id: 'gross_profit_margin',
    category: 'profitabilitas',
    name: 'Margin Laba Kotor (GPM)',
    shortName: 'Margin Kotor',
    value: gpm,
    unit: '%',
    formattedValue: gpm !== null ? `${gpm}%` : '—',
    formula: '(Laba Kotor ÷ Total Pendapatan) × 100%',
    benchmarkText: 'Ideal ≥ 35%',
    status: gpmStatus,
    statusLabel:
      gpmStatus === 'healthy'
        ? 'Sehat'
        : gpmStatus === 'warning'
          ? 'Waspada'
          : gpmStatus === 'critical'
            ? 'Rendah'
            : 'Belum Ada Data',
    progressPct: gpm !== null ? Math.max(0, Math.min(100, gpm)) : 0,
    insight:
      gpm === null
        ? 'Belum ada pendapatan pada periode ini untuk menghitung margin kotor.'
        : gpm >= 35
          ? `Setiap 100 pemasukan menyisakan ${gpm} laba kotor setelah modal part (HPP).`
          : `Margin kotor ${gpm}% masih tertekan biaya modal komponen (HPP).`,
    recommendation:
      gpm !== null && gpm < 35
        ? 'Tingkatkan porsi order jasa servis atau naikkan margin jual PC rakitan/part eceran.'
        : 'Pertahankan bauran jasa servis dan kontrol harga beli part di Master Part.',
  });

  // 2. Net Profit Margin (NPM)
  const npm = rev > 0 ? roundRatio((income.labaBersih / rev) * 100) : null;
  const npmStatus: FinancialRatioStatus =
    npm === null ? 'neutral' : npm >= 20 ? 'healthy' : npm >= 10 ? 'warning' : 'critical';
  ratios.push({
    id: 'net_profit_margin',
    category: 'profitabilitas',
    name: 'Margin Laba Bersih (NPM)',
    shortName: 'Margin Bersih',
    value: npm,
    unit: '%',
    formattedValue: npm !== null ? `${npm}%` : '—',
    formula: '(Laba Bersih ÷ Total Pendapatan) × 100%',
    benchmarkText: 'Ideal ≥ 20%',
    status: npmStatus,
    statusLabel:
      npmStatus === 'healthy'
        ? 'Sehat'
        : npmStatus === 'warning'
          ? 'Waspada'
          : npmStatus === 'critical'
            ? 'Kritis'
            : 'Belum Ada Data',
    progressPct: npm !== null ? Math.max(0, Math.min(100, npm * 2)) : 0,
    insight:
      npm === null
        ? 'Catat pemasukan atau selesaikan pesanan servis untuk melihat margin laba bersih.'
        : npm >= 20
          ? `Profitabilitas bersih sangat solid (${npm}%), biaya ongkir dan susut stok terkendali.`
          : npm >= 0
            ? `Laba bersih hanya ${npm}% dari omzet karena terpotong HPP dan beban operasional.`
            : `Periode ini mengalami rugi bersih (${npm}%).`,
    recommendation:
      npm !== null && npm < 20
        ? 'Kurangi ongkos kirim Same Day jika tidak mendesak dan fokus pada order dengan jasa tinggi.'
        : 'Efisiensi biaya operasional sudah baik; alokasikan sebagian laba untuk ekspansi stok Fast Moving.',
  });

  // 3. Return on Equity / Modal (ROE)
  const roe =
    balance.totalModal > 0 ? roundRatio((income.labaBersih / balance.totalModal) * 100) : null;
  const roeStatus: FinancialRatioStatus =
    roe === null ? 'neutral' : roe >= 15 ? 'healthy' : roe >= 5 ? 'warning' : 'critical';
  ratios.push({
    id: 'return_on_equity',
    category: 'profitabilitas',
    name: 'Imbal Hasil Modal (ROE)',
    shortName: 'ROE / Modal',
    value: roe,
    unit: '%',
    formattedValue: roe !== null ? `${roe}%` : '—',
    formula: '(Laba Bersih Periode ÷ Total Modal) × 100%',
    benchmarkText: 'Ideal ≥ 15%',
    status: roeStatus,
    statusLabel:
      roeStatus === 'healthy'
        ? 'Sehat'
        : roeStatus === 'warning'
          ? 'Waspada'
          : roeStatus === 'critical'
            ? 'Rendah'
            : 'Belum Ada Data',
    progressPct: roe !== null ? Math.max(0, Math.min(100, roe * 2.5)) : 0,
    insight:
      roe === null
        ? 'Tambahkan modal awal agar produktivitas modal bengkel dapat diukur.'
        : `Modal bengkel menghasilkan pertumbuhan laba bersih sebesar ${roe}% pada periode ini.`,
    recommendation:
      roe !== null && roe < 15
        ? 'Putar kas atau stok lambat menjadi proyek rakitan/rekondisi PC agar modal lebih produktif.'
        : 'Produktifitas modal tinggi; pertahankan perputaran order dan penjualan unit.',
  });

  // 4. Return on Assets (ROA)
  const roa =
    balance.totalAset > 0 ? roundRatio((income.labaBersih / balance.totalAset) * 100) : null;
  const roaStatus: FinancialRatioStatus =
    roa === null ? 'neutral' : roa >= 12 ? 'healthy' : roa >= 4 ? 'warning' : 'critical';
  ratios.push({
    id: 'return_on_assets',
    category: 'profitabilitas',
    name: 'Efektivitas Aset (ROA)',
    shortName: 'ROA / Aset',
    value: roa,
    unit: '%',
    formattedValue: roa !== null ? `${roa}%` : '—',
    formula: '(Laba Bersih Periode ÷ Total Aset) × 100%',
    benchmarkText: 'Ideal ≥ 12%',
    status: roaStatus,
    statusLabel:
      roaStatus === 'healthy'
        ? 'Sehat'
        : roaStatus === 'warning'
          ? 'Waspada'
          : roaStatus === 'critical'
            ? 'Rendah'
            : 'Belum Ada Data',
    progressPct: roa !== null ? Math.max(0, Math.min(100, roa * 3)) : 0,
    insight:
      roa === null
        ? 'Belum ada aset tercatat untuk mengukur efektivitas aset.'
        : `Seluruh aset bengkel menghasilkan imbal hasil bersih ${roa}% di periode ini.`,
    recommendation:
      roa !== null && roa < 12
        ? 'Evaluasi aset menganggur (stok Slow Moving atau pajangan toko) agar cepat menghasilkan kas & laba.'
        : 'Seluruh komponen aset (kas, stok, peralatan) bekerja secara efisien.',
  });

  // 5. Cash Liquidity Ratio (Kas vs Aset Lancar)
  const cashRatio =
    totalCurrentAssets > 0
      ? roundRatio((Math.max(0, balance.kas) / totalCurrentAssets) * 100)
      : null;
  const cashStatus: FinancialRatioStatus =
    cashRatio === null
      ? 'neutral'
      : cashRatio >= 25 && cashRatio <= 80
        ? 'healthy'
        : cashRatio >= 15
          ? 'warning'
          : 'critical';
  ratios.push({
    id: 'cash_liquidity_ratio',
    category: 'likuiditas',
    name: 'Rasio Kas Likuid',
    shortName: 'Likuiditas Kas',
    value: cashRatio,
    unit: '%',
    formattedValue: cashRatio !== null ? `${cashRatio}%` : '—',
    formula: '(Saldo Kas ÷ Total Aset Lancar) × 100%',
    benchmarkText: 'Ideal 25% – 80%',
    status: cashStatus,
    statusLabel:
      cashStatus === 'healthy'
        ? 'Sehat'
        : cashStatus === 'warning'
          ? cashRatio !== null && cashRatio > 80
            ? 'Kas Berlebih'
            : 'Ketat'
          : cashStatus === 'critical'
            ? 'Kritis'
            : 'Belum Ada Data',
    progressPct: cashRatio !== null ? Math.max(0, Math.min(100, cashRatio)) : 0,
    insight:
      cashRatio === null
        ? 'Belum ada aset lancar tercatat pada Neraca.'
        : cashRatio > 80
          ? `${cashRatio}% aset lancar berbentuk kas tunai—bengkel sangat aman, namun dana bisa lebih produktif jika dibelikan part Fast Moving.`
          : cashRatio >= 25
            ? `Porsi kas ${cashRatio}% menjaga bengkel siap bayar belanja part mendadak tanpa kekurangan stok.`
            : `Kas tunai hanya ${cashRatio}% dari aset lancar; risiko gagal beli part mendadak meningkat.`,
    recommendation:
      cashRatio !== null && cashRatio < 25
        ? 'Prioritaskan penyelesaian order servis dan penjualan tunai PC pajangan toko, serta tunda pembelian stok Slow Moving.'
        : cashRatio !== null && cashRatio > 80
          ? 'Pertimbangkan stok part Fast Moving atau beli PC bekas rusak berpotensi margin tinggi.'
          : 'Keseimbangan kas dan persediaan sudah optimal.',
  });

  // 7. Inventory Turnover Ratio (Perputaran Persediaan = HPP / Nilai Stok)
  const stockDenominator = totalStockValue > 0 ? totalStockValue : invTotals.totalValue;
  const invTurnover =
    stockDenominator > 0 ? roundRatio(income.hpp / stockDenominator, 2) : null;
  const invStatus: FinancialRatioStatus =
    invTurnover === null
      ? 'neutral'
      : invTurnover >= 1.2
        ? 'healthy'
        : invTurnover >= 0.4
          ? 'warning'
          : 'critical';
  ratios.push({
    id: 'inventory_turnover',
    category: 'efisiensi',
    name: 'Perputaran Persediaan',
    shortName: 'Turnover Stok',
    value: invTurnover,
    unit: 'x',
    formattedValue: invTurnover !== null ? `${invTurnover}×` : '—',
    formula: 'HPP Periode ÷ Nilai Persediaan Saat Ini',
    benchmarkText: 'Ideal ≥ 1.2×',
    status: invStatus,
    statusLabel:
      invStatus === 'healthy'
        ? 'Cepat'
        : invStatus === 'warning'
          ? 'Sedang'
          : invStatus === 'critical'
            ? 'Lambat'
            : 'Belum Ada Stok',
    progressPct:
      invTurnover !== null ? Math.max(0, Math.min(100, roundRatio((invTurnover / 2.5) * 100))) : 0,
    insight:
      invTurnover === null
        ? 'Belum ada stok bernilai di gudang untuk mengukur rasio perputaran.'
        : `Persediaan part berputar ${invTurnover} kali pada periode ini dibanding nilai stok tersimpan.`,
    recommendation:
      invTurnover !== null && invTurnover < 1.2
        ? 'Gunakan stok part mengendap untuk merakit PC atau promo jual part eceran daripada belanja berlebih.'
        : 'Stok gudang cepat terpakai dan berputar lancar menjadi omzet.',
  });

  // 8. Operating Expense Ratio (Beban Operasional vs Pendapatan)
  const opExBase = Math.max(0, income.totalBiayaOperasional);
  const opExRatio = rev > 0 ? roundRatio((opExBase / rev) * 100) : null;
  const opExStatus: FinancialRatioStatus =
    opExRatio === null
      ? 'neutral'
      : opExRatio <= 10
        ? 'healthy'
        : opExRatio <= 20
          ? 'warning'
          : 'critical';
  ratios.push({
    id: 'opex_ratio',
    category: 'efisiensi',
    name: 'Rasio Biaya Operasional',
    shortName: 'Beban OpEx',
    value: opExRatio,
    unit: '%',
    formattedValue: opExRatio !== null ? `${opExRatio}%` : '—',
    formula: '(Biaya Ongkir + Susut Stok ÷ Pendapatan) × 100%',
    benchmarkText: 'Ideal ≤ 10%',
    status: opExStatus,
    statusLabel:
      opExStatus === 'healthy'
        ? 'Efisien'
        : opExStatus === 'warning'
          ? 'Waspada'
          : opExStatus === 'critical'
            ? 'Boros'
            : 'Belum Ada Data',
    progressPct: opExRatio !== null ? Math.max(0, Math.min(100, opExRatio * 2.5)) : 0,
    insight:
      opExRatio === null
        ? 'Belum ada pendapatan pada periode ini untuk mengukur beban operasional.'
        : `Biaya ongkir & selisih stok menyerap ${opExRatio}% dari total pendapatan periode ini.`,
    recommendation:
      opExRatio !== null && opExRatio > 10
        ? 'Gabungkan pembelian part dalam 1 checkout Cart dan pilih pengiriman Next Day (gratis ongkir) jika tidak darurat.'
        : 'Pengeluaran ongkir & selisih stok sangat terkendali.',
  });

  // 9. Service-to-Revenue Mix (Kontribusi Jasa Servis)
  const serviceMix = rev > 0 ? roundRatio((income.pendapatanJasa / rev) * 100) : null;
  ratios.push({
    id: 'service_revenue_mix',
    category: 'efisiensi',
    name: 'Porsi Pendapatan Jasa Servis',
    shortName: 'Bauran Jasa',
    value: serviceMix,
    unit: '%',
    formattedValue: serviceMix !== null ? `${serviceMix}%` : '—',
    formula: '(Pendapatan Jasa ÷ Total Pendapatan) × 100%',
    benchmarkText: 'Info Bauran Omzet',
    status: 'neutral',
    statusLabel:
      serviceMix === null
        ? 'Belum Ada Data'
        : serviceMix >= 60
          ? 'Fokus Jasa'
          : serviceMix >= 30
            ? 'Seimbang'
            : 'Fokus Dagang',
    progressPct: serviceMix !== null ? Math.max(0, Math.min(100, serviceMix)) : 0,
    insight:
      serviceMix === null
        ? 'Belum ada pendapatan tercatat pada periode ini.'
        : `${serviceMix}% omzet berasal dari jasa servis dan ${roundRatio(100 - serviceMix)}% dari penjualan PC rakitan/rekondisi/part.`,
    recommendation:
      'Jasa servis umumnya bermargin tinggi karena minim HPP, sedangkan penjualan PC rakitan/bekas mendorong omzet besar.',
  });

  const healthyCount = ratios.filter((r) => r.status === 'healthy').length;
  const warningCount = ratios.filter((r) => r.status === 'warning').length;
  const criticalCount = ratios.filter((r) => r.status === 'critical').length;
  const neutralCount = ratios.filter((r) => r.status === 'neutral').length;

  const evaluatedCount = healthyCount + warningCount + criticalCount;
  const overallStatus: FinancialRatiosAnalysis['overallStatus'] =
    evaluatedCount === 0
      ? 'Belum Ada Data'
      : criticalCount >= 2 || (criticalCount >= 1 && healthyCount < 3)
        ? 'Perlu Evaluasi'
        : warningCount === 0 && criticalCount === 0
          ? 'Sehat'
          : healthyCount >= evaluatedCount / 2
            ? 'Cukup Baik'
            : 'Perlu Evaluasi';

  const summaryInsights: string[] = [];
  if (evaluatedCount === 0) {
    summaryInsights.push(
      'Catat transaksi pendapatan atau belanja pada periode ini untuk mengaktifkan evaluasi rasio keuangan otomatis.'
    );
  } else {
    if (gpm !== null) {
      summaryInsights.push(
        gpm >= 35
          ? `Margin Kotor ${gpm}% menunjukkan harga jasa dan markup rakitan sudah menguntungkan.`
          : `Margin Kotor ${gpm}% tergolong tipis; evaluasi harga jual atau efisiensi pemakaian komponen.`
      );
    }
    if (opExRatio !== null && opExRatio > 10) {
      summaryInsights.push(
        `Biaya operasional mencapai ${opExRatio}% omzet—optimalkan pengiriman Next Day gratis ongkir.`
      );
    }
    if (invTurnover !== null && invTurnover < 1.0 && stockDenominator > 0) {
      summaryInsights.push(
        `Perputaran stok (${invTurnover}×) melambat; manfaatkan komponen menganggur untuk rakit PC atau rekondisi.`
      );
    }
    if (summaryInsights.length === 1 && overallStatus === 'Sehat') {
      summaryInsights.push(
        'Seluruh indikator utama profitabilitas, likuiditas kas, dan biaya operasional berada pada rentang sehat.'
      );
    }
  }

  return {
    startDate,
    endDate,
    income,
    balance,
    profitability,
    ratios,
    healthyCount,
    warningCount,
    criticalCount,
    neutralCount,
    overallStatus,
    summaryInsights,
  };
}

export type ComparisonGranularity =
  | 'day_to_day'
  | 'week_to_week'
  | 'month_to_month'
  | 'year_to_year';

export interface ComparativePeriodColumn {
  key: string;
  label: string;
  subLabel: string;
  incomeStartDate: string;
  endDate: string;
  fiscalYear: string;
  isCurrentPeriod: boolean;
  isClosedFiscalYear: boolean;
  fiscalYearBoundaryTrimmed: boolean;
}

export interface ComparativeDeltaMetric {
  current: number;
  previous: number;
  delta: number;
  deltaPercent: number | null;
}

export interface ComparativePeriodSnapshot {
  period: ComparativePeriodColumn;
  incomeStatement: IncomeStatementReport;
  balanceSheet: BalanceSheetReport;
}

export interface ComparativeStatementsReport {
  granularity: ComparisonGranularity;
  anchorDate: string;
  periodCount: number;
  columns: ComparativePeriodSnapshot[];
  highlights: {
    totalPendapatan: ComparativeDeltaMetric;
    labaBersih: ComparativeDeltaMetric;
    totalAset: ComparativeDeltaMetric;
    totalModal: ComparativeDeltaMetric;
  };
}

const COMP_MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function pad2Num(val: number): string {
  return String(val).padStart(2, '0');
}

export function computeComparativeDelta(
  current: number,
  previous: number
): ComparativeDeltaMetric {
  const delta = current - previous;
  const deltaPercent =
    previous !== 0
      ? Math.round((delta / Math.abs(previous)) * 1000) / 10
      : current === 0
        ? 0
        : null;
  return { current, previous, delta, deltaPercent };
}

/**
 * Builds chronological comparative periods ending at `anchorDate` for:
 * - `day_to_day`: consecutive calendar days
 * - `week_to_week`: Monday..Sunday weeks (current week capped at `anchorDate`), clamping P&L start to Jan 1 on year rollover
 * - `month_to_month`: calendar months (current month capped at `anchorDate`)
 * - `year_to_year`: fiscal years Jan 1..Dec 31 (closed) and Jan 1..anchorDate (active year)
 */
export function buildComparativePeriods(
  granularity: ComparisonGranularity,
  anchorDate: string,
  periodCount = 4
): ComparativePeriodColumn[] {
  const count = Math.max(2, Math.min(8, Math.round(periodCount)));
  const cleanAnchor = (anchorDate || DEFAULT_START_DATE_ISO).slice(0, 10);
  const [rawY, rawM, rawD] = cleanAnchor.split('-').map(Number);
  const ay = rawY || 2022;
  const am = rawM && rawM >= 1 && rawM <= 12 ? rawM : 10;
  const ad = rawD && rawD >= 1 && rawD <= 31 ? rawD : 11;
  const anchor = `${String(ay).padStart(4, '0')}-${pad2Num(am)}-${pad2Num(ad)}`;
  const anchorYear = anchor.slice(0, 4);

  const columns: ComparativePeriodColumn[] = [];

  if (granularity === 'day_to_day') {
    for (let i = count - 1; i >= 0; i -= 1) {
      const date = addDaysISO(anchor, -i);
      const fiscalYear = date.slice(0, 4);
      const isCurrentPeriod = i === 0;
      columns.push({
        key: `day-${date}`,
        label: formatDateID(date),
        subLabel: isCurrentPeriod ? 'Hari Acuan' : `${i} hari lalu`,
        incomeStartDate: date,
        endDate: date,
        fiscalYear,
        isCurrentPeriod,
        isClosedFiscalYear: fiscalYear < anchorYear,
        fiscalYearBoundaryTrimmed: false,
      });
    }
    return columns;
  }

  if (granularity === 'week_to_week') {
    const weekday = getWeekdayUTC(anchor); // 0=Sun..6=Sat
    const daysSinceMonday = (weekday + 6) % 7;
    const currentWeekMonday = addDaysISO(anchor, -daysSinceMonday);

    for (let i = count - 1; i >= 0; i -= 1) {
      const rawStart = addDaysISO(currentWeekMonday, -i * 7);
      const isCurrentPeriod = i === 0;
      const endDate = isCurrentPeriod ? anchor : addDaysISO(rawStart, 6);
      const startYear = rawStart.slice(0, 4);
      const endYear = endDate.slice(0, 4);
      const fiscalYearBoundaryTrimmed = startYear !== endYear;
      const incomeStartDate = fiscalYearBoundaryTrimmed ? `${endYear}-01-01` : rawStart;

      const startFmt = formatDateID(incomeStartDate);
      const endFmt = formatDateID(endDate);
      const shortStart =
        incomeStartDate.slice(0, 4) === endYear ? startFmt.slice(0, -5) : startFmt;

      columns.push({
        key: `week-${rawStart}-${endDate}`,
        label: incomeStartDate === endDate ? endFmt : `${shortStart} – ${endFmt}`,
        subLabel: fiscalYearBoundaryTrimmed
          ? 'Tutup buku 1 Jan'
          : isCurrentPeriod
            ? 'Minggu Aktif'
            : `${i} minggu lalu`,
        incomeStartDate,
        endDate,
        fiscalYear: endYear,
        isCurrentPeriod,
        isClosedFiscalYear: endYear < anchorYear,
        fiscalYearBoundaryTrimmed,
      });
    }
    return columns;
  }

  if (granularity === 'month_to_month') {
    for (let i = count - 1; i >= 0; i -= 1) {
      const dt = new Date(Date.UTC(ay, am - 1 - i, 1));
      const ty = dt.getUTCFullYear();
      const tm = dt.getUTCMonth() + 1;
      const yearStr = String(ty).padStart(4, '0');
      const ym = `${yearStr}-${pad2Num(tm)}`;
      const incomeStartDate = `${ym}-01`;
      const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
      const monthEnd = `${ym}-${pad2Num(lastDay)}`;
      const isCurrentPeriod = i === 0;
      const endDate = isCurrentPeriod && anchor < monthEnd ? anchor : monthEnd;

      columns.push({
        key: `month-${ym}`,
        label: `${COMP_MONTH_SHORT_ID[tm - 1]} ${yearStr}`,
        subLabel: isCurrentPeriod
          ? `s/d ${formatDateID(endDate)}`
          : `01 – ${pad2Num(lastDay)} ${COMP_MONTH_SHORT_ID[tm - 1]}`,
        incomeStartDate,
        endDate,
        fiscalYear: yearStr,
        isCurrentPeriod,
        isClosedFiscalYear: yearStr < anchorYear,
        fiscalYearBoundaryTrimmed: false,
      });
    }
    return columns;
  }

  // year_to_year
  for (let i = count - 1; i >= 0; i -= 1) {
    const ty = ay - i;
    const yearStr = String(Math.max(1, ty)).padStart(4, '0');
    const incomeStartDate = `${yearStr}-01-01`;
    const isCurrentPeriod = i === 0;
    const endDate = isCurrentPeriod ? anchor : `${yearStr}-12-31`;

    columns.push({
      key: `year-${yearStr}`,
      label: `Tahun ${yearStr}`,
      subLabel: isCurrentPeriod ? `YTD s/d ${formatDateID(endDate)}` : 'Tutup Buku 31 Des',
      incomeStartDate,
      endDate,
      fiscalYear: yearStr,
      isCurrentPeriod,
      isClosedFiscalYear: !isCurrentPeriod,
      fiscalYearBoundaryTrimmed: false,
    });
  }
  return columns;
}

/**
 * Computes side-by-side comparative Income Statements (closing every fiscal year)
 * and continuous Balance Sheets (carrying retained earnings continuously across years).
 */
export function computeComparativeStatements(
  transactions: TransactionRecord[],
  granularity: ComparisonGranularity,
  anchorDate: string,
  periodCount = 4
): ComparativeStatementsReport {
  const periods = buildComparativePeriods(granularity, anchorDate, periodCount);
  const columns: ComparativePeriodSnapshot[] = periods.map((period) => ({
    period,
    incomeStatement: computeIncomeStatement(
      transactions,
      period.incomeStartDate,
      period.endDate
    ),
    balanceSheet: computeBalanceSheet(transactions, period.endDate),
  }));

  const currentCol = columns[columns.length - 1];
  const prevCol = columns.length >= 2 ? columns[columns.length - 2] : currentCol;

  return {
    granularity,
    anchorDate: (anchorDate || DEFAULT_START_DATE_ISO).slice(0, 10),
    periodCount: columns.length,
    columns,
    highlights: {
      totalPendapatan: computeComparativeDelta(
        currentCol?.incomeStatement.totalPendapatan ?? 0,
        prevCol?.incomeStatement.totalPendapatan ?? 0
      ),
      labaBersih: computeComparativeDelta(
        currentCol?.incomeStatement.labaBersih ?? 0,
        prevCol?.incomeStatement.labaBersih ?? 0
      ),
      totalAset: computeComparativeDelta(
        currentCol?.balanceSheet.totalAset ?? 0,
        prevCol?.balanceSheet.totalAset ?? 0
      ),
      totalModal: computeComparativeDelta(
        currentCol?.balanceSheet.totalModal ?? 0,
        prevCol?.balanceSheet.totalModal ?? 0
      ),
    },
  };
}

export type EquipmentAssetSourceType = 'direct' | 'equipment_part' | 'custom_cables';

export interface EquipmentAssetRow {
  txId: number;
  acquiredDate: string;
  itemName: string;
  description: string;
  category: string;
  sourceType: EquipmentAssetSourceType;
  totalQty: number;
  soldQty: number;
  remainingQty: number;
  unitCost: number;
  totalAcquisitionCost: number;
  remainingBookValue: number;
  notes?: string | null;
}

export interface EquipmentDisposalRow {
  txId: number;
  sourceTxId: number | null;
  saleDate: string;
  itemName: string;
  category: string;
  qty: number;
  proceeds: number;
  bookValue: number;
  gainLoss: number;
  notes?: string | null;
}

export interface EquipmentInTransitRow {
  deliveryId: number;
  orderDate: string;
  arrivalDate: string;
  partName: string;
  category: string;
  sourceType: EquipmentAssetSourceType;
  qty: number;
  unitPrice: number;
  totalCost: number;
}

export interface EquipmentRegisterSummary {
  activeAssets: EquipmentAssetRow[];
  disposals: EquipmentDisposalRow[];
  inTransitAssets: EquipmentInTransitRow[];
  totalActiveBookValue: number;
  totalActiveUnits: number;
  totalDisposedProceeds: number;
  totalDisposedGainLoss: number;
  totalInTransitValue: number;
}

function classifyEquipmentSourceType(tx: TransactionRecord): EquipmentAssetSourceType {
  const catLower = (tx.partCategory || tx.category || '').trim().toLowerCase();
  if (catLower === 'kabel kustom') return 'custom_cables';
  if (
    tx.partName &&
    PART_CATEGORIES.some((c) => c.toLowerCase() === catLower)
  ) {
    return 'equipment_part';
  }
  return 'direct';
}

export function extractEquipmentSourceTxId(usageContext?: string | null): number | null {
  const raw = (usageContext || '').trim();
  if (!raw.startsWith('equipment_tx:')) return null;
  const parsed = Number(raw.slice('equipment_tx:'.length));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Builds the detailed Workshop Equipment Register from pembelian_peralatan, penjualan_peralatan,
 * and pending Next-Day equipment deliveries so totalActiveBookValue matches BalanceSheet.peralatan.
 */
export function buildEquipmentRegister(
  state: Pick<WorkshopState, 'transactions' | 'pendingDeliveries'>
): EquipmentRegisterSummary {
  const transactions = state.transactions || [];
  const soldBySourceTx = new Map<number, { qty: number; bookValue: number }>();
  const disposals: EquipmentDisposalRow[] = [];

  for (const tx of transactions) {
    if (tx.type !== 'penjualan_peralatan') continue;
    const sourceTxId = extractEquipmentSourceTxId(tx.usageContext);
    const qty = Math.max(1, Math.round(tx.qty ?? 1));
    const unitCost = tx.unitPrice ?? tx.nominal;
    const bookValue = qty * unitCost;
    if (sourceTxId != null) {
      const prev = soldBySourceTx.get(sourceTxId) ?? { qty: 0, bookValue: 0 };
      soldBySourceTx.set(sourceTxId, {
        qty: prev.qty + qty,
        bookValue: prev.bookValue + bookValue,
      });
    }
    disposals.push({
      txId: tx.id,
      sourceTxId,
      saleDate: tx.date,
      itemName: tx.partName || tx.description,
      category: tx.partCategory || tx.category || 'Peralatan',
      qty,
      proceeds: tx.nominal,
      bookValue,
      gainLoss: tx.nominal - bookValue,
      notes: tx.notes ?? null,
    });
  }

  const activeAssets: EquipmentAssetRow[] = [];
  for (const tx of transactions) {
    if (tx.type !== 'pembelian_peralatan') continue;
    if (tx.deliveryStatus === 'in_transit') continue;
    const totalQty = Math.max(1, Math.round(tx.qty ?? 1));
    const unitCost =
      tx.unitPrice != null && tx.unitPrice > 0
        ? tx.unitPrice
        : Math.round(tx.nominal / totalQty);
    const sold = soldBySourceTx.get(tx.id) ?? { qty: 0, bookValue: 0 };
    const remainingQty = Math.max(0, totalQty - sold.qty);
    const remainingBookValue = Math.max(0, tx.nominal - sold.bookValue);
    if (remainingQty <= 0 && remainingBookValue <= 0) continue;

    activeAssets.push({
      txId: tx.id,
      acquiredDate: tx.date,
      itemName: tx.partName || tx.description,
      description: tx.description,
      category: tx.partCategory || tx.category || 'Peralatan',
      sourceType: classifyEquipmentSourceType(tx),
      totalQty,
      soldQty: sold.qty,
      remainingQty,
      unitCost,
      totalAcquisitionCost: tx.nominal,
      remainingBookValue,
      notes: tx.notes ?? null,
    });
  }

  activeAssets.sort((a, b) => b.acquiredDate.localeCompare(a.acquiredDate) || b.txId - a.txId);
  disposals.sort((a, b) => b.saleDate.localeCompare(a.saleDate) || b.txId - a.txId);

  const inTransitAssets: EquipmentInTransitRow[] = [];
  for (const del of state.pendingDeliveries || []) {
    if (del.status !== 'in_transit') continue;
    for (const item of del.items) {
      const storeType = getPartStoreType(item.category);
      const isEquip = item.purchaseTarget === 'equipment' || storeType === 'custom_cables';
      if (!isEquip) continue;
      inTransitAssets.push({
        deliveryId: del.id,
        orderDate: del.orderDate,
        arrivalDate: del.arrivalDate,
        partName: item.partName,
        category: item.category,
        sourceType: storeType === 'custom_cables' ? 'custom_cables' : 'equipment_part',
        qty: item.qty,
        unitPrice: item.unitPrice,
        totalCost: item.qty * item.unitPrice,
      });
    }
  }

  return {
    activeAssets,
    disposals,
    inTransitAssets,
    totalActiveBookValue: activeAssets.reduce((s, r) => s + r.remainingBookValue, 0),
    totalActiveUnits: activeAssets.reduce((s, r) => s + r.remainingQty, 0),
    totalDisposedProceeds: disposals.reduce((s, d) => s + d.proceeds, 0),
    totalDisposedGainLoss: disposals.reduce((s, d) => s + d.gainLoss, 0),
    totalInTransitValue: inTransitAssets.reduce((s, i) => s + i.totalCost, 0),
  };
}



