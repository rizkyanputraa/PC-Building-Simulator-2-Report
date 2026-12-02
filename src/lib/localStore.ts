import {
  computeCartCheckoutSummary,
  getOrderWorkReadiness,
  isEquipmentCartItem,
  recomputePartStockFromTransactions,
  type CartDeliveryChoice,
  type PartRecord,
  type TransactionRecord,
} from './accounting.ts';
import { findMatchingBuildUsageTransactionIds } from './journalAndClients.ts';
import {
  DEFAULT_SERVICE_CATEGORIES,
  DEFAULT_START_DATE_ISO,
  PART_STORE_META,
  SAME_DAY_SHIPPING_FEE,
  SERVICE_ORDER_TASK_PRESETS,
  addDaysISO,
  addWorkingDaysISO,
  formatDateID,
  getPartStoreType,
  isWeekendISO,
  type CartPurchaseTarget,
} from './constants.ts';
import {
  canSellShopListingOnDate,
  getEarliestShopSaleDate,
  type ShopDisplayPcRecord,
} from './shopDisplay.ts';
import {
  createDemoWorkshopState,
  type BuildRecipeRecord,
  type CartItemRecord,
  type NeedsItemRecord,
  type PendingDeliveryRecord,
  type SavedChartRecord,
  type ServiceOrderRecord,
  type UsedPcRecord,
  type WorkshopNoteCategory,
  type WorkshopNoteRecord,
  type WorkshopState,
} from './seedData.ts';
import type {
  ChartConfigData,
  RecipePartItem,
  RestoreBuildPartSnapshot,
  ServiceOrderTask,
} from '../db/schema.ts';

const LEGACY_STORAGE_KEY = 'pcbs2_workshop_state_v1';
const SLOTS_STORAGE_KEY = 'pcbs2_workshop_slots_v2';

let memorySlotsFallback: LocalSlotsStore | null = null;

interface LocalSlotEntry {
  id: number;
  name: string;
  state: WorkshopState;
}

interface LocalSlotsStore {
  activeSlotId: number;
  slots: LocalSlotEntry[];
}

function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, it) => (it.id > max ? it.id : max), 0) + 1;
}

function sanitizePositiveInt(value: unknown): number | null {
  if (value == null || value === '') return null;
  const num = Math.round(Number(value));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function sanitizeServiceOrderTasks(tasks: unknown): ServiceOrderTask[] {
  if (!Array.isArray(tasks)) return [];
  return tasks
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const raw = item as Partial<ServiceOrderTask>;
      const label = typeof raw.label === 'string' ? raw.label.trim() : '';
      if (!label) return null;
      const id =
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim()
          : `task-${idx + 1}`;
      return {
        id,
        label,
        done: Boolean(raw.done),
      };
    })
    .filter((t): t is ServiceOrderTask => t !== null);
}

function normalizeStateFields(parsed: WorkshopState): WorkshopState {
  return {
    ...parsed,
    settings: {
      ...parsed.settings,
      movementWindowDays:
        typeof parsed.settings?.movementWindowDays === 'number' &&
        parsed.settings.movementWindowDays >= 1
          ? Math.round(parsed.settings.movementWindowDays)
          : 30,
      currentDate: parsed.settings?.currentDate || DEFAULT_START_DATE_ISO,
      serviceCategories:
        Array.isArray(parsed.settings?.serviceCategories) &&
        parsed.settings.serviceCategories.length > 0
          ? parsed.settings.serviceCategories
          : [...DEFAULT_SERVICE_CATEGORIES],
      serviceTaskPresets: Array.isArray(parsed.settings?.serviceTaskPresets)
        ? parsed.settings.serviceTaskPresets
        : [...SERVICE_ORDER_TASK_PRESETS],
    },
    serviceOrders: Array.isArray(parsed.serviceOrders)
      ? parsed.serviceOrders.map((o) => ({
          ...o,
          maxBudget: sanitizePositiveInt(o.maxBudget),
          target3dMark: sanitizePositiveInt(o.target3dMark),
          tasks: sanitizeServiceOrderTasks(o.tasks),
        }))
      : [],
    usedPcs: Array.isArray(parsed.usedPcs) ? parsed.usedPcs : [],
    cartItems: Array.isArray(parsed.cartItems) ? parsed.cartItems : [],
    pendingDeliveries: Array.isArray(parsed.pendingDeliveries) ? parsed.pendingDeliveries : [],
    notes: Array.isArray(parsed.notes) ? parsed.notes : [],
    shopListings: Array.isArray(parsed.shopListings) ? parsed.shopListings : [],
  };
}

function createFreshState(shopName = 'Bengkel PC Baru'): WorkshopState {
  return {
    settings: {
      shopName,
      currencySymbol: '$',
      fastMovingMin: 5,
      mediumMovingMin: 2,
      movementWindowDays: 30,
      currentDate: DEFAULT_START_DATE_ISO,
      serviceCategories: [...DEFAULT_SERVICE_CATEGORIES],
      serviceTaskPresets: [...SERVICE_ORDER_TASK_PRESETS],
      onboardingCompleted: false,
    },
    parts: [],
    transactions: [],
    serviceOrders: [],
    usedPcs: [],
    needsItems: [],
    recipes: [],
    savedCharts: [],
    cartItems: [],
    pendingDeliveries: [],
    notes: [],
    shopListings: [],
  };
}

function attachSlotMeta(store: LocalSlotsStore): WorkshopState {
  const active =
    store.slots.find((s) => s.id === store.activeSlotId) || store.slots[0];
  const normalized = normalizeStateFields(active.state);
  return {
    ...normalized,
    activeSlotId: active.id,
    slots: store.slots.map((s) => ({ id: s.id, name: s.name })),
  };
}

function readLocalSlotsStore(): LocalSlotsStore {
  let canUseBrowserStorage = false;
  try {
    if (typeof localStorage !== 'undefined') {
      canUseBrowserStorage = true;
      const rawSlots = localStorage.getItem(SLOTS_STORAGE_KEY);
      if (rawSlots) {
        const parsed = JSON.parse(rawSlots) as LocalSlotsStore;
        if (parsed && Array.isArray(parsed.slots) && parsed.slots.length > 0) {
          const validSlots = parsed.slots.filter(
            (s) => s && typeof s.id === 'number' && s.state && Array.isArray(s.state.parts)
          );
          if (validSlots.length > 0) {
            const activeExists = validSlots.some((s) => s.id === parsed.activeSlotId);
            const normalized: LocalSlotsStore = {
              activeSlotId: activeExists ? parsed.activeSlotId : validSlots[0].id,
              slots: validSlots,
            };
            memorySlotsFallback = normalized;
            return normalized;
          }
        }
      }

      // Migrate legacy single-slot storage cleanly
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as WorkshopState;
        if (legacy && Array.isArray(legacy.parts) && Array.isArray(legacy.transactions)) {
          const migrated: LocalSlotsStore = {
            activeSlotId: 1,
            slots: [{ id: 1, name: 'Career Utama', state: normalizeStateFields(legacy) }],
          };
          writeLocalSlotsStore(migrated);
          return migrated;
        }
      }
    }
  } catch {
    canUseBrowserStorage = false;
  }

  if (!canUseBrowserStorage && memorySlotsFallback && memorySlotsFallback.slots.length > 0) {
    return memorySlotsFallback;
  }

  const demo = createDemoWorkshopState(DEFAULT_START_DATE_ISO);
  const initial: LocalSlotsStore = {
    activeSlotId: 1,
    slots: [{ id: 1, name: 'Career Utama', state: demo }],
  };
  writeLocalSlotsStore(initial);
  return initial;
}

function writeLocalSlotsStore(store: LocalSlotsStore): void {
  memorySlotsFallback = store;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // ignore storage quota / SSR issues
  }
}

export function loadLocalWorkshopState(): WorkshopState {
  return attachSlotMeta(readLocalSlotsStore());
}

export function saveLocalWorkshopState(state: WorkshopState): void {
  try {
    const store = readLocalSlotsStore();
    const targetId = state.activeSlotId ?? store.activeSlotId;
    const exists = store.slots.some((s) => s.id === targetId);
    const { activeSlotId: _a, slots: _s, ...pureState } = state;
    const updatedSlots = exists
      ? store.slots.map((s) =>
          s.id === targetId ? { ...s, state: normalizeStateFields(pureState) } : s
        )
      : [...store.slots, { id: targetId, name: 'Career Utama', state: normalizeStateFields(pureState) }];
    writeLocalSlotsStore({
      activeSlotId: targetId,
      slots: updatedSlots,
    });
  } catch {
    // ignore storage quota issues
  }
}

export function switchLocalSaveSlot(slotId: number): WorkshopState {
  const store = readLocalSlotsStore();
  if (!store.slots.some((s) => s.id === slotId)) {
    throw new Error('Slot pembukuan tidak ditemukan.');
  }
  const nextStore: LocalSlotsStore = { ...store, activeSlotId: slotId };
  writeLocalSlotsStore(nextStore);
  return attachSlotMeta(nextStore);
}

export function createLocalSaveSlot(
  name: string,
  mode: 'demo' | 'fresh' = 'fresh'
): WorkshopState {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Nama slot pembukuan wajib diisi.');
  const store = readLocalSlotsStore();
  const newId = nextId(store.slots);
  const baseState =
    mode === 'demo'
      ? createDemoWorkshopState(DEFAULT_START_DATE_ISO)
      : createFreshState(cleanName);
  const nextStore: LocalSlotsStore = {
    activeSlotId: newId,
    slots: [...store.slots, { id: newId, name: cleanName, state: baseState }],
  };
  writeLocalSlotsStore(nextStore);
  return attachSlotMeta(nextStore);
}

export function renameLocalSaveSlot(slotId: number, name: string): WorkshopState {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Nama slot pembukuan tidak boleh kosong.');
  const store = readLocalSlotsStore();
  if (!store.slots.some((s) => s.id === slotId)) {
    throw new Error('Slot pembukuan tidak ditemukan.');
  }
  const nextStore: LocalSlotsStore = {
    ...store,
    slots: store.slots.map((s) => (s.id === slotId ? { ...s, name: cleanName } : s)),
  };
  writeLocalSlotsStore(nextStore);
  return attachSlotMeta(nextStore);
}

export function deleteLocalSaveSlot(slotId: number): WorkshopState {
  const store = readLocalSlotsStore();
  if (store.slots.length <= 1) {
    throw new Error('Minimal harus tersisa 1 slot pembukuan.');
  }
  const remaining = store.slots.filter((s) => s.id !== slotId);
  if (remaining.length === store.slots.length) {
    throw new Error('Slot pembukuan tidak ditemukan.');
  }
  const nextActive =
    store.activeSlotId === slotId ? remaining[0].id : store.activeSlotId;
  const nextStore: LocalSlotsStore = {
    activeSlotId: nextActive,
    slots: remaining,
  };
  writeLocalSlotsStore(nextStore);
  return attachSlotMeta(nextStore);
}

export function resetLocalToDemo(): WorkshopState {
  const store = readLocalSlotsStore();
  const demo = createDemoWorkshopState(DEFAULT_START_DATE_ISO);
  const next: WorkshopState = {
    ...demo,
    activeSlotId: store.activeSlotId,
    slots: store.slots.map((s) => ({ id: s.id, name: s.name })),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function resetLocalToFresh(): WorkshopState {
  const store = readLocalSlotsStore();
  const activeSlot = store.slots.find((s) => s.id === store.activeSlotId);
  const fresh: WorkshopState = {
    ...createFreshState(activeSlot?.name || 'Bengkel PC Baru'),
    activeSlotId: store.activeSlotId,
    slots: store.slots.map((s) => ({ id: s.id, name: s.name })),
  };
  saveLocalWorkshopState(fresh);
  return fresh;
}

export function localSetupInitialCapital(
  state: WorkshopState,
  amount: number,
  date: string,
  shopName?: string,
  currencySymbol?: string
): WorkshopState {
  const tx: TransactionRecord = {
    id: nextId(state.transactions),
    date,
    type: 'modal_awal',
    description: 'Modal Awal Bengkel PC',
    category: 'Modal',
    nominal: Math.round(amount),
    isPaid: true,
  };
  const next: WorkshopState = {
    ...state,
    settings: {
      ...state.settings,
      ...(shopName ? { shopName } : {}),
      ...(currencySymbol ? { currencySymbol } : {}),
      onboardingCompleted: true,
    },
    transactions: [tx, ...state.transactions],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localCreateTransaction(
  state: WorkshopState,
  input: {
    date: string;
    type: string;
    description: string;
    category: string;
    nominal: number;
    partId?: number | null;
    partName?: string | null;
    partCategory?: string | null;
    qty?: number | null;
    unitPrice?: number | null;
    usageContext?: string | null;
    isPaid?: boolean;
    paidDate?: string | null;
    usedPcId?: number | null;
    orderId?: number | null;
    usedPcName?: string | null;
    damageNotes?: string | null;
    brokenParts?: Array<{
      category: string;
      partName: string;
      qty: number;
      buyPrice?: number | null;
    }>;
    needsItemId?: number | null;
    notes?: string | null;
    usedParts?: Array<{
      partId?: number | null;
      partName?: string | null;
      qty: number;
      usageContext?: string | null;
    }>;
    removeNeedsIds?: number[];
    removeNeedsBatchId?: string | null;
  }
): WorkshopState {
  let parts = [...state.parts];
  let usedPcs = [...(state.usedPcs || [])];
  let needsItems = [...state.needsItems];
  const transactions = [...state.transactions];
  let txCounter = nextId(transactions);
  let usedPcCounter = nextId(usedPcs);
  let needsCounter = nextId(needsItems);

  if (input.type === 'pembelian_part') {
    const qty = Math.max(1, Math.round(input.qty || 1));
    const unitPrice = Math.max(0, Math.round(input.unitPrice ?? Math.round(input.nominal / qty)));
    const partName = (input.partName || input.description).trim();
    const partCategory = input.partCategory || input.category || 'CPU';

    const existingIdx = parts.findIndex(
      (p) =>
        (input.partId && p.id === input.partId) ||
        p.name.trim().toLowerCase() === partName.toLowerCase()
    );

    let part: PartRecord;
    if (existingIdx === -1) {
      part = {
        id: nextId(parts),
        name: partName,
        category: partCategory,
        buyPrice: unitPrice,
        stock: qty,
      };
      parts.push(part);
    } else {
      const prev = parts[existingIdx];
      if (prev.stock > 0 && prev.buyPrice !== unitPrice) {
        const diff = prev.stock * (unitPrice - prev.buyPrice);
        transactions.unshift({
          id: txCounter++,
          date: input.date,
          type: 'koreksi_harga',
          description: `Revaluasi harga beli ${prev.name} (${prev.buyPrice} -> ${unitPrice})`,
          category: prev.category,
          nominal: diff,
          partId: prev.id,
          partName: prev.name,
          partCategory: prev.category,
          qty: prev.stock,
          unitPrice: unitPrice - prev.buyPrice,
          usageContext: 'koreksi',
          isPaid: true,
        });
      }
      part = {
        ...prev,
        buyPrice: unitPrice,
        stock: prev.stock + qty,
      };
      parts[existingIdx] = part;
    }

    transactions.unshift({
      id: txCounter++,
      date: input.date,
      type: 'pembelian_part',
      description: input.description || `Pembelian ${part.name} (${qty}x)`,
      category: part.category,
      nominal: qty * unitPrice,
      partId: part.id,
      partName: part.name,
      partCategory: part.category,
      qty,
      unitPrice,
      isPaid: true,
      notes: input.notes ?? null,
    });
  } else if (input.type === 'pemakaian_part') {
    const qty = Math.max(1, Math.round(input.qty || 1));
    const idx = parts.findIndex(
      (p) =>
        (input.partId && p.id === input.partId) ||
        p.name.trim().toLowerCase() === (input.partName || '').trim().toLowerCase()
    );
    if (idx === -1) throw new Error('Part tidak ditemukan di Master Part.');
    const part = parts[idx];
    if (part.stock < qty) throw new Error('Stok part di Persediaan tidak mencukupi.');

    const linkedPcIdx = input.usedPcId
      ? usedPcs.findIndex((u) => u.id === input.usedPcId)
      : -1;
    if (input.usedPcId && linkedPcIdx === -1) {
      throw new Error('Unit PC bekas tidak ditemukan.');
    }

    parts[idx] = { ...part, stock: part.stock - qty };
    const usageCost = qty * part.buyPrice;
    const linkedPc = linkedPcIdx !== -1 ? usedPcs[linkedPcIdx] : null;
    if (linkedPc && linkedPc.status !== 'in_repair') {
      throw new Error(
        'Ubah status PC bekas ke Dalam Perbaikan terlebih dahulu sebelum memasang part.'
      );
    }
    if (linkedPc && linkedPcIdx !== -1) {
      usedPcs[linkedPcIdx] = {
        ...linkedPc,
        repairPartsCost: linkedPc.repairPartsCost + usageCost,
      };
    }

    transactions.unshift({
      id: txCounter++,
      date: input.date,
      type: 'pemakaian_part',
      description:
        input.description ||
        (linkedPc
          ? `Perbaikan ${linkedPc.name} · Pakai ${part.name} (${qty}x)`
          : `Pemakaian ${part.name} (${qty}x)`),
      category: part.category,
      nominal: usageCost,
      partId: part.id,
      partName: part.name,
      partCategory: part.category,
      qty,
      unitPrice: part.buyPrice,
      usageContext: linkedPc ? 'rekondisi' : input.usageContext || 'servis',
      usedPcId: linkedPc?.id ?? null,
      needsItemId: input.needsItemId ?? null,
      isPaid: true,
      notes: input.notes ?? null,
    });

    if (input.needsItemId) {
      needsItems = needsItems.map((n) =>
        n.id === input.needsItemId
          ? {
              ...n,
              action: 'use_stock',
              status: 'completed',
              ...(linkedPc ? { usedPcId: linkedPc.id } : {}),
            }
          : n
      );
    }
  } else if (input.type === 'penjualan_part') {
    const qty = Math.max(1, Math.round(Number(input.qty) || 1));
    const isExplicitManual = input.usageContext === 'jual_manual';
    const cleanInputName = (input.partName || '').trim();

    const idx = isExplicitManual
      ? -1
      : parts.findIndex(
          (p) =>
            (input.partId != null && p.id === input.partId) ||
            (input.partId == null &&
              cleanInputName !== '' &&
              p.name.trim().toLowerCase() === cleanInputName.toLowerCase())
        );

    if (input.partId != null && idx === -1) {
      throw new Error('Part tidak ditemukan di Master Part.');
    }

    if (idx !== -1) {
      const part = parts[idx];
      if (part.stock < qty) throw new Error('Stok part di Persediaan tidak mencukupi.');

      parts[idx] = { ...part, stock: part.stock - qty };
      transactions.unshift({
        id: txCounter++,
        date: input.date,
        type: 'penjualan_part',
        description: input.description || `Penjualan ${part.name} (${qty}x)`,
        category: part.category,
        nominal: Math.round(input.nominal),
        partId: part.id,
        partName: part.name,
        partCategory: part.category,
        qty,
        unitPrice: part.buyPrice,
        usageContext: 'jual',
        isPaid: true,
        notes: input.notes ?? null,
      });
    } else {
      if (!cleanInputName) {
        throw new Error('Nama part yang dijual wajib diisi.');
      }
      const manualCat = (input.partCategory || input.category || 'Part Bekas').trim() || 'Part Bekas';
      transactions.unshift({
        id: txCounter++,
        date: input.date,
        type: 'penjualan_part',
        description: input.description || `Penjualan Part Bekas/Manual: ${cleanInputName} (${qty}x)`,
        category: manualCat,
        nominal: Math.round(input.nominal),
        partId: null,
        partName: cleanInputName,
        partCategory: manualCat,
        qty,
        unitPrice: 0,
        usageContext: 'jual_manual',
        isPaid: true,
        notes: input.notes ?? null,
      });
    }
  } else if (input.type === 'pembelian_pc_bekas') {
    const purchasePrice = Math.max(1, Math.round(input.nominal));
    const pcName = (input.usedPcName || input.description || 'PC Bekas Rusak').trim();
    const validBroken = (input.brokenParts || []).filter((bp) => bp.partName?.trim());
    const autoDamage =
      validBroken.length > 0
        ? validBroken
            .map((bp) => `${bp.partName.trim()} (${Math.max(1, Math.round(bp.qty || 1))}x)`)
            .join(', ')
        : null;
    const damage = (input.damageNotes ?? input.notes ?? autoDamage) || null;
    const newTxId = txCounter++;
    const newPc: UsedPcRecord = {
      id: usedPcCounter++,
      name: pcName,
      damageNotes: damage,
      purchaseDate: input.date,
      purchasePrice,
      repairPartsCost: 0,
      status: 'pending',
      saleDate: null,
      salePrice: null,
      purchaseTxId: newTxId,
      saleTxId: null,
    };
    usedPcs = [newPc, ...usedPcs];
    transactions.unshift({
      id: newTxId,
      date: input.date,
      type: 'pembelian_pc_bekas',
      description: input.description || `Beli PC Bekas Rusak: ${pcName}`,
      category: input.category || 'PC Bekas',
      nominal: purchasePrice,
      usedPcId: newPc.id,
      isPaid: true,
      notes: damage,
    });

    if (validBroken.length > 0) {
      const addedNeeds: NeedsItemRecord[] = validBroken.map((bp) => {
        const pName = bp.partName.trim();
        const matched = parts.find((p) => p.name.trim().toLowerCase() === pName.toLowerCase());
        return {
          id: needsCounter++,
          jobType: 'rekondisi',
          customerLabel: pcName,
          usedPcId: newPc.id,
          category: bp.category || matched?.category || 'CPU',
          partName: pName,
          qty: Math.max(1, Math.round(bp.qty || 1)),
          buyPrice: bp.buyPrice ?? matched?.buyPrice ?? null,
          action: 'pending',
          status: 'pending',
        };
      });
      needsItems = [...addedNeeds, ...needsItems];
    }
  } else if (input.type === 'penjualan_pc_bekas') {
    const pcIdx = usedPcs.findIndex((u) => u.id === input.usedPcId);
    if (pcIdx === -1) throw new Error('Unit PC bekas tidak ditemukan.');
    const pc = usedPcs[pcIdx];
    if (pc.status === 'sold') throw new Error('Unit PC bekas tersebut sudah terjual.');

    const salePrice = Math.max(1, Math.round(input.nominal));
    const saleTxId = txCounter++;

    usedPcs[pcIdx] = {
      ...pc,
      status: 'sold',
      saleDate: input.date,
      salePrice,
      saleTxId,
    };

    transactions.unshift({
      id: saleTxId,
      date: input.date,
      type: 'penjualan_pc_bekas',
      description: input.description || `Penjualan PC Rekondisi: ${pc.name}`,
      category: input.category || 'PC Bekas Rekondisi',
      nominal: salePrice,
      qty: 1,
      unitPrice: pc.purchasePrice,
      usedPcId: pc.id,
      isPaid: true,
      paidDate: input.paidDate || input.date,
      notes: input.notes ?? null,
    });

    needsItems = needsItems.filter((n) => n.usedPcId !== pc.id);
  } else if (input.type === 'penjualan_rakitan') {
    const resolvedUsed: Array<{ partIndex: number; qty: number; usageContext: string }> = [];
    if (input.usedParts && input.usedParts.length > 0) {
      const simulatedStock = new Map<number, number>(parts.map((p) => [p.id, p.stock]));
      for (const used of input.usedParts) {
        const usedQty = Math.max(1, Math.round(used.qty || 1));
        const idx = parts.findIndex(
          (p) =>
            (used.partId && p.id === used.partId) ||
            p.name.trim().toLowerCase() === (used.partName || '').trim().toLowerCase()
        );
        if (idx === -1) throw new Error('Part tidak ditemukan di Master Part.');
        const part = parts[idx];
        const remaining = simulatedStock.get(part.id) ?? 0;
        if (remaining < usedQty) throw new Error('Stok part di Persediaan tidak mencukupi.');
        simulatedStock.set(part.id, remaining - usedQty);
        resolvedUsed.push({
          partIndex: idx,
          qty: usedQty,
          usageContext: used.usageContext || 'rakit',
        });
      }
    }

    transactions.unshift({
      id: txCounter++,
      date: input.date,
      type: 'penjualan_rakitan',
      description: input.description,
      category: input.category || 'Komputer Rakitan',
      nominal: Math.round(input.nominal),
      isPaid: true,
      paidDate: input.paidDate || input.date,
      notes: input.notes ?? null,
    });

    for (const item of resolvedUsed) {
      const part = parts[item.partIndex];
      parts[item.partIndex] = { ...part, stock: part.stock - item.qty };
      transactions.unshift({
        id: txCounter++,
        date: input.date,
        type: 'pemakaian_part',
        description: `${input.description} · Pakai ${part.name} (${item.qty}x)`,
        category: part.category,
        nominal: item.qty * part.buyPrice,
        partId: part.id,
        partName: part.name,
        partCategory: part.category,
        qty: item.qty,
        unitPrice: part.buyPrice,
        usageContext: item.usageContext,
        isPaid: true,
        notes: input.notes ?? null,
      });
    }
  } else {
    const resolvedUsed: Array<{ partIndex: number; qty: number; usageContext: string }> = [];
    if (input.type === 'pendapatan_jasa' && input.usedParts && input.usedParts.length > 0) {
      const simulatedStock = new Map<number, number>(parts.map((p) => [p.id, p.stock]));
      for (const used of input.usedParts) {
        const usedQty = Math.max(1, Math.round(used.qty || 1));
        const idx = parts.findIndex(
          (p) =>
            (used.partId && p.id === used.partId) ||
            p.name.trim().toLowerCase() === (used.partName || '').trim().toLowerCase()
        );
        if (idx === -1) throw new Error('Part tidak ditemukan di Master Part.');
        const part = parts[idx];
        const remaining = simulatedStock.get(part.id) ?? 0;
        if (remaining < usedQty) throw new Error('Stok part di Persediaan tidak mencukupi.');
        simulatedStock.set(part.id, remaining - usedQty);
        resolvedUsed.push({
          partIndex: idx,
          qty: usedQty,
          usageContext: used.usageContext || 'servis',
        });
      }
    }

    let resolvedPartName = input.partName ?? null;
    let resolvedPartCategory = input.partCategory ?? null;
    let resolvedQty = input.qty ?? null;
    let resolvedUnitPrice = input.unitPrice ?? null;
    const resolvedUsageContext = input.usageContext ?? null;
    const resolvedNominal = Math.round(input.nominal);

    if (input.type === 'penjualan_peralatan') {
      if (!Number.isFinite(resolvedNominal) || resolvedNominal < 0) {
        throw new Error('Nilai penjualan atau pelepasan peralatan tidak valid.');
      }
      const saleQty = Math.max(1, Math.round(input.qty ?? 1));
      resolvedQty = saleQty;
      let unitCost =
        input.unitPrice != null && Number.isFinite(input.unitPrice)
          ? Math.max(0, Math.round(input.unitPrice))
          : resolvedNominal;

      if (resolvedUsageContext && resolvedUsageContext.startsWith('equipment_tx:')) {
        const sourceTxId = Number(resolvedUsageContext.slice('equipment_tx:'.length));
        const sourceTx = transactions.find(
          (t) => t.id === sourceTxId && t.type === 'pembelian_peralatan'
        );
        if (!sourceTx) {
          throw new Error('Aset peralatan sumber tidak ditemukan.');
        }
        if (sourceTx.deliveryStatus === 'in_transit') {
          throw new Error('Peralatan masih dalam pengiriman Next Day.');
        }
        const sourceTotalQty = Math.max(1, Math.round(sourceTx.qty ?? 1));
        const soldQty = transactions
          .filter(
            (t) =>
              t.type === 'penjualan_peralatan' && t.usageContext === resolvedUsageContext
          )
          .reduce((s, t) => s + Math.max(1, Math.round(t.qty ?? 1)), 0);
        if (soldQty + saleQty > sourceTotalQty) {
          throw new Error('Jumlah unit peralatan yang dilepas melebihi sisa unit aktif.');
        }
        unitCost =
          sourceTx.unitPrice != null && sourceTx.unitPrice > 0
            ? sourceTx.unitPrice
            : Math.round(sourceTx.nominal / sourceTotalQty);
        resolvedPartName = resolvedPartName || sourceTx.partName || sourceTx.description;
        resolvedPartCategory =
          resolvedPartCategory || sourceTx.partCategory || sourceTx.category;
      }

      resolvedUnitPrice = unitCost;
    }

    transactions.unshift({
      id: txCounter++,
      date: input.date,
      type: input.type,
      description: input.description,
      category: input.category,
      nominal: resolvedNominal,
      partId: input.partId ?? null,
      partName: resolvedPartName,
      partCategory: resolvedPartCategory,
      qty: resolvedQty,
      unitPrice: resolvedUnitPrice,
      usageContext: resolvedUsageContext,
      orderId: input.orderId ?? null,
      isPaid: true,
      paidDate: input.paidDate ?? input.date,
      notes: input.notes ?? null,
    });

    for (const item of resolvedUsed) {
      const part = parts[item.partIndex];
      parts[item.partIndex] = { ...part, stock: part.stock - item.qty };
      transactions.unshift({
        id: txCounter++,
        date: input.date,
        type: 'pemakaian_part',
        description: `${input.description} · Pakai ${part.name} (${item.qty}x)`,
        category: part.category,
        nominal: item.qty * part.buyPrice,
        partId: part.id,
        partName: part.name,
        partCategory: part.category,
        qty: item.qty,
        unitPrice: part.buyPrice,
        usageContext: item.usageContext,
        orderId: input.orderId ?? null,
        isPaid: true,
        notes: input.notes ?? null,
      });
    }
  }

  if (input.removeNeedsBatchId) {
    needsItems = needsItems.filter((n) => n.batchId !== input.removeNeedsBatchId);
  }
  if (input.removeNeedsIds && input.removeNeedsIds.length > 0) {
    const idSet = new Set(input.removeNeedsIds);
    needsItems = needsItems.filter((n) => !idSet.has(n.id));
  }

  const next: WorkshopState = {
    ...state,
    parts,
    usedPcs,
    transactions,
    needsItems,
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateTransaction(
  state: WorkshopState,
  txId: number,
  patch: Partial<TransactionRecord>
): WorkshopState {
  const existing = state.transactions.find((t) => t.id === txId);
  if (!existing) return state;

  const updatedTxs = state.transactions.map((tx) => {
    if (tx.id !== txId) return tx;
    const nextQty =
      patch.qty !== undefined && patch.qty !== null
        ? Math.max(1, Math.round(Number(patch.qty) || 1))
        : tx.qty;
    const nextUnitPrice = patch.unitPrice !== undefined ? patch.unitPrice : tx.unitPrice;
    let nextNominal = patch.nominal !== undefined ? Math.round(patch.nominal) : tx.nominal;
    if (
      (tx.type === 'pembelian_part' || tx.type === 'pemakaian_part') &&
      nextQty != null &&
      nextUnitPrice != null
    ) {
      nextNominal = Math.abs(nextQty) * nextUnitPrice;
    }
    return {
      ...tx,
      ...patch,
      qty: nextQty,
      unitPrice: nextUnitPrice,
      nominal: nextNominal,
    };
  });

  const parts = state.parts.map((part) => {
    if (part.id !== existing.partId) return part;
    return {
      ...part,
      stock: recomputePartStockFromTransactions(part.id, part.name, updatedTxs),
    };
  });

  const next: WorkshopState = { ...state, transactions: updatedTxs, parts };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteTransaction(state: WorkshopState, txId: number): WorkshopState {
  const existing = state.transactions.find((t) => t.id === txId);
  let usedPcs = [...(state.usedPcs || [])];
  let serviceOrders = [...(state.serviceOrders || [])];
  let needsItems = state.needsItems;
  const shopListings = (state.shopListings || []).map((listing) =>
    listing.saleTxId === txId
      ? { ...listing, status: 'listed' as const, saleDate: null, saleTxId: null }
      : listing
  );

  if (existing?.type === 'pembelian_peralatan') {
    const linkedTag = `equipment_tx:${txId}`;
    const hasDisposals = state.transactions.some(
      (t) => t.type === 'penjualan_peralatan' && t.usageContext === linkedTag
    );
    if (hasDisposals) {
      throw new Error('Hapus transaksi penjualan atau pelepasan peralatan terkait terlebih dahulu.');
    }
  } else if (existing?.type === 'pembelian_pc_bekas' && existing.usedPcId) {
    const pc = usedPcs.find((u) => u.id === existing.usedPcId);
    if (pc?.status === 'sold' || pc?.status === 'listed') {
      throw new Error('Hapus transaksi penjualan atau tarik unit dari pajangan terlebih dahulu.');
    }
    needsItems = needsItems.filter((n) => n.usedPcId !== existing.usedPcId);
    usedPcs = usedPcs.filter((u) => u.id !== existing.usedPcId);
  } else if (existing?.type === 'penjualan_pc_bekas' && existing.usedPcId) {
    const isStillListed = shopListings.some(
      (l) => l.status === 'listed' && l.usedPcId === existing.usedPcId
    );
    usedPcs = usedPcs.map((u) =>
      u.id === existing.usedPcId
        ? {
            ...u,
            status: isStillListed ? 'listed' : 'ready',
            saleDate: null,
            salePrice: null,
            saleTxId: null,
          }
        : u
    );
  } else if (existing?.type === 'pemakaian_part' && existing.usedPcId) {
    usedPcs = usedPcs.map((u) =>
      u.id === existing.usedPcId
        ? { ...u, repairPartsCost: Math.max(0, u.repairPartsCost - existing.nominal) }
        : u
    );
  } else if (existing?.type === 'pendapatan_jasa' && existing.orderId) {
    serviceOrders = serviceOrders.map((o) =>
      o.id === existing.orderId
        ? {
            ...o,
            status: 'in_progress',
            completedDate: null,
            serviceFee: null,
            transactionId: null,
          }
        : o
    );
  }

  const updatedTxs = state.transactions.filter((t) => t.id !== txId);
  const parts = state.parts.map((part) => {
    if (!existing?.partId || part.id !== existing.partId) return part;
    return {
      ...part,
      stock: recomputePartStockFromTransactions(part.id, part.name, updatedTxs),
    };
  });
  const next: WorkshopState = {
    ...state,
    transactions: updatedTxs,
    parts,
    usedPcs,
    serviceOrders,
    needsItems,
    shopListings,
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateUsedPc(
  state: WorkshopState,
  usedPcId: number,
  patch: { status?: 'pending' | 'in_repair' | 'ready' | 'listed'; name?: string; damageNotes?: string | null }
): WorkshopState {
  const next: WorkshopState = {
    ...state,
    usedPcs: (state.usedPcs || []).map((u) =>
      u.id === usedPcId
        ? {
            ...u,
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.damageNotes !== undefined
              ? { damageNotes: patch.damageNotes?.trim() || null }
              : {}),
          }
        : u
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpsertPart(
  state: WorkshopState,
  input: { id?: number; name: string; category: string; buyPrice: number }
): WorkshopState {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('Nama part wajib diisi.');
  }
  const cleanLower = cleanName.toLowerCase();
  const buyPrice = Math.max(0, Math.round(input.buyPrice));
  const transactions = [...state.transactions];
  const parts = [...state.parts];

  if (input.id) {
    const idx = parts.findIndex((p) => p.id === input.id);
    if (idx !== -1) {
      const existing = parts[idx];
      const duplicate = parts.find(
        (p) => p.id !== existing.id && p.name.trim().toLowerCase() === cleanLower
      );
      if (duplicate) {
        throw new Error(`Nama part "${cleanName}" sudah digunakan di Master Part.`);
      }

      const oldLower = existing.name.trim().toLowerCase();
      const nameChanged = existing.name !== cleanName;

      if (existing.stock > 0 && existing.buyPrice !== buyPrice) {
        const diff = existing.stock * (buyPrice - existing.buyPrice);
        transactions.unshift({
          id: nextId(transactions),
          date: state.settings.currentDate || DEFAULT_START_DATE_ISO,
          type: 'koreksi_harga',
          description: `Perubahan Harga Master ${cleanName} (${existing.buyPrice} -> ${buyPrice})`,
          category: input.category,
          nominal: diff,
          partId: existing.id,
          partName: cleanName,
          partCategory: input.category,
          qty: existing.stock,
          unitPrice: buyPrice - existing.buyPrice,
          usageContext: 'koreksi',
          isPaid: true,
        });
      }

      parts[idx] = { ...existing, name: cleanName, category: input.category, buyPrice };

      const syncedTransactions = nameChanged
        ? transactions.map((tx) => {
            const matches =
              tx.partId === existing.id ||
              (tx.partId == null &&
                tx.usageContext !== 'jual_manual' &&
                tx.partName?.trim().toLowerCase() === oldLower);
            return matches ? { ...tx, partName: cleanName } : tx;
          })
        : transactions;

      const syncedNeeds = nameChanged
        ? state.needsItems.map((n) =>
            n.partName.trim().toLowerCase() === oldLower ? { ...n, partName: cleanName } : n
          )
        : state.needsItems;

      const syncedCart = nameChanged
        ? (state.cartItems || []).map((c) =>
            c.partId === existing.id || c.partName.trim().toLowerCase() === oldLower
              ? { ...c, partName: cleanName }
              : c
          )
        : state.cartItems;

      const syncedRecipes = nameChanged
        ? (state.recipes || []).map((r) => ({
            ...r,
            items: r.items.map((it) =>
              it.partName.trim().toLowerCase() === oldLower
                ? { ...it, partName: cleanName }
                : it
            ),
          }))
        : state.recipes;

      const syncedDeliveries = nameChanged
        ? (state.pendingDeliveries || []).map((d) => ({
            ...d,
            items: d.items.map((it) =>
              it.partId === existing.id || it.partName.trim().toLowerCase() === oldLower
                ? { ...it, partName: cleanName }
                : it
            ),
          }))
        : state.pendingDeliveries;

      const next: WorkshopState = {
        ...state,
        parts,
        transactions: syncedTransactions,
        needsItems: syncedNeeds,
        cartItems: syncedCart,
        recipes: syncedRecipes,
        pendingDeliveries: syncedDeliveries,
      };
      saveLocalWorkshopState(next);
      return next;
    }
  }

  const duplicateCreate = parts.find((p) => p.name.trim().toLowerCase() === cleanLower);
  if (duplicateCreate) {
    throw new Error(`Nama part "${cleanName}" sudah ada di Master Part.`);
  }

  parts.push({
    id: nextId(parts),
    name: cleanName,
    category: input.category,
    buyPrice,
    stock: 0,
  });

  const next: WorkshopState = { ...state, parts, transactions };
  saveLocalWorkshopState(next);
  return next;
}

export function localAdjustPartStock(
  state: WorkshopState,
  partId: number,
  newStock: number,
  reason: string,
  date: string
): WorkshopState {
  const idx = state.parts.findIndex((p) => p.id === partId);
  if (idx === -1) throw new Error('Part tidak ditemukan.');
  const part = state.parts[idx];
  const target = Math.max(0, Math.round(newStock));
  const deltaQty = target - part.stock;
  if (deltaQty === 0) return state;

  const parts = [...state.parts];
  parts[idx] = { ...part, stock: target };

  const tx: TransactionRecord = {
    id: nextId(state.transactions),
    date,
    type: 'koreksi_stok',
    description: `Koreksi Stok ${part.name} (${deltaQty > 0 ? '+' : ''}${deltaQty}): ${reason}`,
    category: part.category,
    nominal: deltaQty * part.buyPrice,
    partId: part.id,
    partName: part.name,
    partCategory: part.category,
    qty: deltaQty,
    unitPrice: part.buyPrice,
    usageContext: 'koreksi',
    notes: reason,
    isPaid: true,
  };

  const next: WorkshopState = {
    ...state,
    parts,
    transactions: [tx, ...state.transactions],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localAddNeedsItem(
  state: WorkshopState,
  item: {
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
    batchId?: string | null;
    recipeId?: number | null;
    recipeName?: string | null;
    jobType?: 'servis' | 'rakit' | 'rekondisi';
    customerLabel?: string | null;
    usedPcId?: number | null;
    orderId?: number | null;
  }
): WorkshopState {
  const resolvedJobType =
    item.jobType ||
    (item.recipeName ? 'rakit' : item.usedPcId ? 'rekondisi' : 'servis');
  const linkedOrder = item.orderId
    ? (state.serviceOrders || []).find((o) => o.id === item.orderId)
    : undefined;
  const resolvedLabel =
    item.customerLabel?.trim() || linkedOrder?.customerName || item.recipeName || null;

  const newItem: NeedsItemRecord = {
    id: nextId(state.needsItems),
    category: item.category,
    partName: item.partName.trim(),
    qty: Math.max(1, Math.round(item.qty)),
    buyPrice: item.buyPrice ?? null,
    batchId: item.batchId ?? null,
    recipeId: item.recipeId ?? null,
    recipeName: item.recipeName ?? null,
    jobType: resolvedJobType,
    customerLabel: resolvedLabel,
    usedPcId: item.usedPcId ?? null,
    orderId: item.orderId ?? null,
    action: 'pending',
    status: 'pending',
  };
  const next: WorkshopState = {
    ...state,
    needsItems: [newItem, ...state.needsItems],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateNeedsItemMeta(
  state: WorkshopState,
  needsId: number,
  patch: {
    jobType?: 'servis' | 'rakit' | 'rekondisi';
    customerLabel?: string | null;
    usedPcId?: number | null;
    orderId?: number | null;
    qty?: number;
  }
): WorkshopState {
  const linkedOrder =
    patch.orderId !== undefined && patch.orderId !== null
      ? (state.serviceOrders || []).find((o) => o.id === patch.orderId)
      : undefined;

  const nextQty =
    patch.qty !== undefined && Number.isFinite(patch.qty)
      ? Math.max(1, Math.round(patch.qty))
      : undefined;

  const next: WorkshopState = {
    ...state,
    needsItems: state.needsItems.map((n) =>
      n.id === needsId
        ? {
            ...n,
            ...(patch.jobType !== undefined ? { jobType: patch.jobType } : {}),
            ...(patch.customerLabel !== undefined
              ? { customerLabel: patch.customerLabel?.trim() || linkedOrder?.customerName || null }
              : linkedOrder
                ? { customerLabel: linkedOrder.customerName }
                : {}),
            ...(patch.usedPcId !== undefined ? { usedPcId: patch.usedPcId } : {}),
            ...(patch.orderId !== undefined ? { orderId: patch.orderId } : {}),
            ...(nextQty !== undefined && n.status !== 'completed' ? { qty: nextQty } : {}),
          }
        : n
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localFulfillNeedsItem(
  state: WorkshopState,
  needsId: number,
  decision: 'use_stock' | 'buy',
  buyPrice: number | undefined,
  date: string,
  usageContext: 'servis' | 'rakit' | 'rekondisi' = 'servis',
  buyQty?: number
): WorkshopState {
  const item = state.needsItems.find((n) => n.id === needsId);
  if (!item) throw new Error('Item kebutuhan tidak ditemukan.');

  const label = item.customerLabel || item.recipeName;
  const prefix = label ? `[${label}] ` : '';

  let updatedState: WorkshopState;
  if (decision === 'use_stock') {
    updatedState = localCreateTransaction(state, {
      date,
      type: 'pemakaian_part',
      description: `${prefix}Pemakaian ${item.partName} (${item.qty}x)`,
      category: item.category,
      nominal: 0,
      partName: item.partName,
      partCategory: item.category,
      qty: item.qty,
      usedPcId: item.usedPcId ?? null,
      needsItemId: item.id,
      usageContext:
        item.jobType === 'rakit' || item.recipeName
          ? 'rakit'
          : item.jobType === 'rekondisi' || item.usedPcId
            ? 'rekondisi'
            : usageContext,
    });
  } else {
    const price = Math.max(0, Math.round(buyPrice ?? item.buyPrice ?? 0));
    const qtyToBuy = Math.max(1, Math.round(buyQty ?? item.qty));
    updatedState = localCreateTransaction(state, {
      date,
      type: 'pembelian_part',
      description: `${prefix}Pembelian ${item.partName} (${qtyToBuy}x)`,
      category: item.category,
      nominal: qtyToBuy * price,
      partName: item.partName,
      partCategory: item.category,
      qty: qtyToBuy,
      unitPrice: price,
    });
  }

  const next: WorkshopState = {
    ...updatedState,
    needsItems: updatedState.needsItems.map((n) =>
      n.id === needsId
        ? {
            ...n,
            action: decision,
            buyPrice: decision === 'buy' ? Math.round(buyPrice ?? n.buyPrice ?? 0) : n.buyPrice,
            status: decision === 'use_stock' ? 'completed' : 'pending',
          }
        : n
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteNeedsItem(state: WorkshopState, needsId: number): WorkshopState {
  const next: WorkshopState = {
    ...state,
    needsItems: state.needsItems.filter((n) => n.id !== needsId),
    cartItems: (state.cartItems || []).map((c) =>
      c.needsItemId === needsId ? { ...c, needsItemId: null } : c
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localSaveRecipe(
  state: WorkshopState,
  recipe: {
    id?: number;
    name: string;
    description?: string | null;
    defaultMarginPercent: number;
    items: RecipePartItem[];
  }
): WorkshopState {
  let recipes: BuildRecipeRecord[];
  if (recipe.id) {
    recipes = state.recipes.map((r) =>
      r.id === recipe.id
        ? {
            ...r,
            name: recipe.name,
            description: recipe.description ?? null,
            defaultMarginPercent: recipe.defaultMarginPercent,
            items: recipe.items,
          }
        : r
    );
  } else {
    recipes = [
      ...state.recipes,
      {
        id: nextId(state.recipes),
        name: recipe.name,
        description: recipe.description ?? null,
        defaultMarginPercent: recipe.defaultMarginPercent,
        items: recipe.items,
      },
    ];
  }
  const next: WorkshopState = { ...state, recipes };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteRecipe(state: WorkshopState, recipeId: number): WorkshopState {
  const next: WorkshopState = {
    ...state,
    recipes: state.recipes.filter((r) => r.id !== recipeId),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localInstantiateRecipe(
  state: WorkshopState,
  recipeId: number,
  customerLabel?: string | null
): WorkshopState {
  const recipe = state.recipes.find((r) => r.id === recipeId);
  if (!recipe) return state;

  const batchId = `build-${recipe.id}-${Date.now()}`;
  const resolvedLabel = customerLabel?.trim() || recipe.name;
  let idCounter = nextId(state.needsItems);
  const newItems: NeedsItemRecord[] = recipe.items.map((item) => {
    const matched = state.parts.find(
      (p) => p.name.trim().toLowerCase() === item.partName.trim().toLowerCase()
    );
    return {
      id: idCounter++,
      batchId,
      recipeId: recipe.id,
      recipeName: recipe.name,
      jobType: 'rakit',
      customerLabel: resolvedLabel,
      category: item.category,
      partName: item.partName,
      qty: item.qty,
      buyPrice: matched?.buyPrice ?? null,
      action: 'pending',
      status: 'pending',
    };
  });

  const next: WorkshopState = {
    ...state,
    needsItems: [...newItems, ...state.needsItems],
  };
  saveLocalWorkshopState(next);
  return next;
}

export interface DuplicateBuildBatchInput {
  sourceItems: Array<{
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
    recipeId?: number | null;
    recipeName?: string | null;
  }>;
  customerLabel: string;
  copies?: number;
}

export function localDuplicateBuildBatch(
  state: WorkshopState,
  input: DuplicateBuildBatchInput
): WorkshopState {
  const cleanSource = (input.sourceItems || []).filter((it) => it.partName?.trim());
  if (cleanSource.length === 0) {
    throw new Error('Rakitan sumber tidak memiliki komponen untuk disalin.');
  }
  const baseLabel = input.customerLabel.trim() || 'Rakitan Salinan';
  const copyCount = Math.min(10, Math.max(1, Math.round(Number(input.copies) || 1)));
  const stamp = Date.now();
  let idCounter = nextId(state.needsItems);
  const clonedItems: NeedsItemRecord[] = [];

  for (let i = 0; i < copyCount; i++) {
    const batchId = `build-copy-${stamp}-${i + 1}`;
    const resolvedLabel = copyCount > 1 ? `${baseLabel} #${i + 1}` : baseLabel;
    for (const item of cleanSource) {
      const cleanName = item.partName.trim();
      const matched = state.parts.find(
        (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      clonedItems.push({
        id: idCounter++,
        batchId,
        recipeId: item.recipeId ?? null,
        recipeName: item.recipeName ?? null,
        jobType: 'rakit',
        customerLabel: resolvedLabel,
        category: item.category || matched?.category || 'CPU',
        partName: cleanName,
        qty: Math.max(1, Math.round(Number(item.qty) || 1)),
        buyPrice: matched?.buyPrice ?? item.buyPrice ?? null,
        action: 'pending',
        status: 'pending',
      });
    }
  }

  const next: WorkshopState = {
    ...state,
    needsItems: [...clonedItems, ...state.needsItems],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localCancelBuildBatch(state: WorkshopState, needsIds: number[]): WorkshopState {
  const cleanIds = Array.from(
    new Set(needsIds.map((id) => Math.round(Number(id))).filter((id) => Number.isFinite(id) && id > 0))
  );
  if (cleanIds.length === 0) return state;

  const targetIdSet = new Set(cleanIds);
  const targetNeeds = state.needsItems.filter((n) => targetIdSet.has(n.id));
  if (targetNeeds.length === 0) return state;

  const completedNeeds = targetNeeds.filter((n) => n.status === 'completed');
  const matchedTxIds = new Set(
    findMatchingBuildUsageTransactionIds(completedNeeds, state.transactions)
  );
  const removedTxs = state.transactions.filter((tx) => matchedTxIds.has(tx.id));
  const updatedTransactions = state.transactions.filter((tx) => !matchedTxIds.has(tx.id));

  const affectedPartIds = new Set<number>();
  const affectedPartNames = new Set<string>();
  for (const tx of removedTxs) {
    if (tx.partId != null) affectedPartIds.add(tx.partId);
    if (tx.partName) affectedPartNames.add(tx.partName.trim().toLowerCase());
  }
  for (const need of completedNeeds) {
    if (need.partName) affectedPartNames.add(need.partName.trim().toLowerCase());
  }

  const parts = state.parts.map((part) => {
    const isAffected =
      affectedPartIds.has(part.id) ||
      affectedPartNames.has(part.name.trim().toLowerCase());
    if (!isAffected) return part;
    return {
      ...part,
      stock: recomputePartStockFromTransactions(part.id, part.name, updatedTransactions),
    };
  });

  const usedPcDeductions = new Map<number, number>();
  for (const tx of removedTxs) {
    if (tx.usedPcId != null) {
      usedPcDeductions.set(tx.usedPcId, (usedPcDeductions.get(tx.usedPcId) || 0) + tx.nominal);
    }
  }
  const usedPcs = (state.usedPcs || []).map((u) => {
    const ded = usedPcDeductions.get(u.id);
    if (!ded) return u;
    return { ...u, repairPartsCost: Math.max(0, u.repairPartsCost - ded) };
  });

  const needsItems = state.needsItems.filter((n) => !targetIdSet.has(n.id));
  const cartItems = (state.cartItems || []).map((c) =>
    c.needsItemId != null && targetIdSet.has(c.needsItemId)
      ? { ...c, needsItemId: null }
      : c
  );

  const next: WorkshopState = {
    ...state,
    parts,
    usedPcs,
    transactions: updatedTransactions,
    needsItems,
    cartItems,
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localSaveChart(
  state: WorkshopState,
  chart: { id?: number; title: string; config: ChartConfigData; isPinned?: boolean }
): WorkshopState {
  let savedCharts: SavedChartRecord[];
  if (chart.id) {
    savedCharts = state.savedCharts.map((c) =>
      c.id === chart.id
        ? {
            ...c,
            title: chart.title,
            config: chart.config,
            ...(chart.isPinned !== undefined ? { isPinned: chart.isPinned } : {}),
          }
        : c
    );
  } else {
    savedCharts = [
      ...state.savedCharts,
      {
        id: nextId(state.savedCharts),
        title: chart.title,
        config: chart.config,
        isPinned: chart.isPinned ?? false,
        pinOrder: state.savedCharts.length + 1,
      },
    ];
  }
  const next: WorkshopState = { ...state, savedCharts };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteChart(state: WorkshopState, chartId: number): WorkshopState {
  const next: WorkshopState = {
    ...state,
    savedCharts: state.savedCharts.filter((c) => c.id !== chartId),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateChartOrderOrPin(
  state: WorkshopState,
  updates: Array<{ id: number; isPinned?: boolean; pinOrder?: number }>
): WorkshopState {
  const map = new Map(updates.map((u) => [u.id, u]));
  const savedCharts = state.savedCharts
    .map((c) => {
      const u = map.get(c.id);
      if (!u) return c;
      return {
        ...c,
        ...(u.isPinned !== undefined ? { isPinned: u.isPinned } : {}),
        ...(u.pinOrder !== undefined ? { pinOrder: u.pinOrder } : {}),
      };
    })
    .sort((a, b) => a.pinOrder - b.pinOrder || a.id - b.id);

  const next: WorkshopState = { ...state, savedCharts };
  saveLocalWorkshopState(next);
  return next;
}

function settleDueDeliveriesInMemory(state: WorkshopState, upToDate: string): WorkshopState {
  const due = (state.pendingDeliveries || [])
    .filter((d) => d.status === 'in_transit' && d.arrivalDate <= upToDate)
    .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate) || a.id - b.id);

  if (due.length === 0) return state;

  let cur = state;
  const deliveredIds = new Set<number>();

  for (const delivery of due) {
    for (const item of delivery.items) {
      const prefix = item.customerLabel ? `[${item.customerLabel}] ` : '';
      const isEquipment = isEquipmentCartItem(item);
      if (isEquipment) {
        const isCustomCable = getPartStoreType(item.category) === 'custom_cables';
        cur = localCreateTransaction(cur, {
          date: delivery.arrivalDate,
          type: 'pembelian_peralatan',
          description: `${prefix}Pembelian Peralatan Next Day: ${item.partName} (${item.qty}x)`,
          category: isCustomCable ? 'Kabel Kustom' : 'Peralatan',
          nominal: item.qty * item.unitPrice,
          partId: null,
          partName: item.partName,
          partCategory: item.category,
          qty: item.qty,
          unitPrice: item.unitPrice,
          isPaid: true,
          notes: `Tiba via Next Day Delivery (Order ${delivery.orderDate}) · Peralatan/PC Sendiri`,
        });
      } else {
        cur = localCreateTransaction(cur, {
          date: delivery.arrivalDate,
          type: 'pembelian_part',
          description: `${prefix}Pembelian Next Day: ${item.partName} (${item.qty}x)`,
          category: item.category,
          nominal: item.qty * item.unitPrice,
          partId: item.partId ?? null,
          partName: item.partName,
          partCategory: item.category,
          qty: item.qty,
          unitPrice: item.unitPrice,
          notes: `Tiba via Next Day Delivery (Order ${delivery.orderDate})`,
        });

        if (item.needsItemId != null) {
          cur = {
            ...cur,
            needsItems: cur.needsItems.map((n) =>
              n.id === item.needsItemId
                ? {
                    ...n,
                    action: 'buy',
                    buyPrice: item.unitPrice,
                  }
                : n
            ),
          };
        }
      }
    }
    deliveredIds.add(delivery.id);
  }

  return {
    ...cur,
    pendingDeliveries: (cur.pendingDeliveries || []).map((d) =>
      deliveredIds.has(d.id) ? { ...d, status: 'delivered' } : d
    ),
  };
}

export function localAddToCart(
  state: WorkshopState,
  input: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
    needsItemId?: number | null;
    customerLabel?: string | null;
    purchaseTarget?: CartPurchaseTarget;
  }
): WorkshopState {
  const cleanName = input.partName.trim();
  if (!cleanName) throw new Error('Nama part wajib diisi.');
  const qty = Math.max(1, Math.round(input.qty || 1));
  const unitPrice = Math.round(input.unitPrice);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw new Error(`Masukkan harga beli valid (> 0) untuk "${cleanName}".`);
  }

  const purchaseTarget: CartPurchaseTarget =
    getPartStoreType(input.category) === 'custom_cables' || input.purchaseTarget === 'equipment'
      ? 'equipment'
      : 'inventory';

  const matchedMaster =
    purchaseTarget === 'equipment'
      ? undefined
      : (input.partId ? state.parts.find((p) => p.id === input.partId) : undefined) ||
        state.parts.find((p) => p.name.trim().toLowerCase() === cleanName.toLowerCase());

  const existingCart = [...(state.cartItems || [])];
  const matchIdx = existingCart.findIndex((c) => {
    const existingTarget: CartPurchaseTarget = isEquipmentCartItem(c) ? 'equipment' : 'inventory';
    if (existingTarget !== purchaseTarget) return false;
    if (input.needsItemId != null && c.needsItemId != null) {
      return c.needsItemId === input.needsItemId;
    }
    return (
      c.needsItemId == null &&
      input.needsItemId == null &&
      c.partName.trim().toLowerCase() === cleanName.toLowerCase()
    );
  });

  let updatedCart: CartItemRecord[];
  if (matchIdx !== -1) {
    updatedCart = existingCart.map((c, idx) =>
      idx === matchIdx
        ? {
            ...c,
            partId:
              purchaseTarget === 'equipment'
                ? null
                : (matchedMaster?.id ?? c.partId ?? input.partId ?? null),
            partName: matchedMaster?.name ?? cleanName,
            category: input.category || matchedMaster?.category || c.category,
            qty: c.qty + qty,
            unitPrice,
            customerLabel: input.customerLabel ?? c.customerLabel ?? null,
            purchaseTarget,
          }
        : c
    );
  } else {
    const newItem: CartItemRecord = {
      id: nextId(existingCart),
      partId:
        purchaseTarget === 'equipment'
          ? null
          : (matchedMaster?.id ?? input.partId ?? null),
      partName: matchedMaster?.name ?? cleanName,
      category: input.category || matchedMaster?.category || 'CPU',
      qty,
      unitPrice,
      needsItemId: purchaseTarget === 'equipment' ? null : (input.needsItemId ?? null),
      customerLabel: input.customerLabel?.trim() || null,
      purchaseTarget,
    };
    updatedCart = [...existingCart, newItem];
  }

  const next: WorkshopState = {
    ...state,
    cartItems: updatedCart,
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateCartItem(
  state: WorkshopState,
  cartId: number,
  patch: { qty?: number; unitPrice?: number }
): WorkshopState {
  const existing = (state.cartItems || []).find((c) => c.id === cartId);
  if (!existing) throw new Error('Item cart tidak ditemukan.');
  const nextQty = patch.qty !== undefined ? Math.max(1, Math.round(patch.qty)) : existing.qty;
  const nextPrice =
    patch.unitPrice !== undefined ? Math.round(patch.unitPrice) : existing.unitPrice;
  if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
    throw new Error('Harga beli satuan harus lebih besar dari 0.');
  }

  const next: WorkshopState = {
    ...state,
    cartItems: (state.cartItems || []).map((c) =>
      c.id === cartId ? { ...c, qty: nextQty, unitPrice: nextPrice } : c
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localRemoveCartItem(state: WorkshopState, cartId: number): WorkshopState {
  const next: WorkshopState = {
    ...state,
    cartItems: (state.cartItems || []).filter((c) => c.id !== cartId),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localClearCart(state: WorkshopState): WorkshopState {
  const next: WorkshopState = {
    ...state,
    cartItems: [],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localCheckoutCart(
  state: WorkshopState,
  deliveryChoice: CartDeliveryChoice,
  overrideDate?: string
): WorkshopState {
  const activeDate = (overrideDate || state.settings.currentDate || DEFAULT_START_DATE_ISO).slice(
    0,
    10
  );
  if (isWeekendISO(activeDate)) {
    throw new Error('Sabtu & Minggu bengkel tutup. Maju ke hari Senin terlebih dahulu.');
  }
  const cart = state.cartItems || [];
  if (cart.length === 0) {
    throw new Error('Cart pembelian part masih kosong.');
  }
  for (const item of cart) {
    if (item.qty < 1 || !Number.isFinite(item.unitPrice) || item.unitPrice <= 0) {
      throw new Error(`Harga atau jumlah tidak valid untuk "${item.partName}".`);
    }
  }

  const summary = computeCartCheckoutSummary(cart, deliveryChoice, 0);
  const storeBatches: Array<{
    storeType: 'standard' | 'watercool' | 'custom_cables';
    items: CartItemRecord[];
    delivery: 'same_day' | 'next_day';
  }> = [
    {
      storeType: 'standard',
      items: summary.standardItems,
      delivery: summary.standardDelivery,
    },
    {
      storeType: 'watercool',
      items: summary.watercoolItems,
      delivery: summary.watercoolDelivery,
    },
    {
      storeType: 'custom_cables',
      items: summary.customCableItems,
      delivery: summary.customCableDelivery,
    },
  ];

  let cur = state;
  const newDeliveries: PendingDeliveryRecord[] = [];
  const arrivalDate = addWorkingDaysISO(activeDate, 1);

  for (const batch of storeBatches) {
    if (batch.items.length === 0) continue;
    const storeLabel = PART_STORE_META[batch.storeType].label;

    if (batch.delivery === 'same_day') {
      for (const item of batch.items) {
        const prefix = item.customerLabel ? `[${item.customerLabel}] ` : '';
        const isEquipment = isEquipmentCartItem(item);
        if (isEquipment) {
          const isCustomCable = batch.storeType === 'custom_cables';
          cur = localCreateTransaction(cur, {
            date: activeDate,
            type: 'pembelian_peralatan',
            description: `${prefix}Pembelian Peralatan Same Day (${storeLabel}): ${item.partName} (${item.qty}x)`,
            category: isCustomCable ? 'Kabel Kustom' : 'Peralatan',
            nominal: item.qty * item.unitPrice,
            partId: null,
            partName: item.partName,
            partCategory: item.category,
            qty: item.qty,
            unitPrice: item.unitPrice,
            isPaid: true,
            notes: `Same Day Delivery · ${storeLabel} · Peralatan/PC Sendiri`,
          });
        } else {
          cur = localCreateTransaction(cur, {
            date: activeDate,
            type: 'pembelian_part',
            description: `${prefix}Pembelian Same Day (${storeLabel}): ${item.partName} (${item.qty}x)`,
            category: item.category,
            nominal: item.qty * item.unitPrice,
            partId: item.partId ?? null,
            partName: item.partName,
            partCategory: item.category,
            qty: item.qty,
            unitPrice: item.unitPrice,
            notes: `Same Day Delivery · ${storeLabel}`,
          });

          if (item.needsItemId != null) {
            cur = {
              ...cur,
              needsItems: cur.needsItems.map((n) =>
                n.id === item.needsItemId
                  ? {
                      ...n,
                      action: 'buy',
                      buyPrice: item.unitPrice,
                    }
                  : n
              ),
            };
          }
        }
      }

      cur = localCreateTransaction(cur, {
        date: activeDate,
        type: 'biaya_ongkir',
        description: `Ongkos Kirim Same Day - ${storeLabel} (${batch.items.length} item)`,
        category: 'Operasional',
        nominal: SAME_DAY_SHIPPING_FEE,
        isPaid: true,
        notes: `Ongkir Same Day · ${storeLabel}`,
      });
    } else {
      const existingAll = [...(cur.pendingDeliveries || []), ...newDeliveries];
      newDeliveries.push({
        id: nextId(existingAll),
        orderDate: activeDate,
        arrivalDate,
        deliveryType: 'next_day',
        shippingFee: 0,
        status: 'in_transit',
        items: batch.items.map((c) => ({
          partId: isEquipmentCartItem(c) ? null : (c.partId ?? null),
          partName: c.partName,
          category: c.category,
          qty: c.qty,
          unitPrice: c.unitPrice,
          needsItemId: isEquipmentCartItem(c) ? null : (c.needsItemId ?? null),
          customerLabel: c.customerLabel ?? null,
          purchaseTarget: isEquipmentCartItem(c) ? ('equipment' as const) : ('inventory' as const),
        })),
      });
    }
  }

  const next: WorkshopState = {
    ...cur,
    cartItems: [],
    pendingDeliveries: [...newDeliveries, ...(cur.pendingDeliveries || [])],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localCancelPendingDelivery(
  state: WorkshopState,
  deliveryId: number
): WorkshopState {
  const existing = (state.pendingDeliveries || []).find((d) => d.id === deliveryId);
  if (!existing) return state;
  if (existing.status !== 'in_transit') {
    throw new Error('Pengiriman yang sudah tiba tidak dapat dibatalkan.');
  }
  const next: WorkshopState = {
    ...state,
    pendingDeliveries: (state.pendingDeliveries || []).filter((d) => d.id !== deliveryId),
  };
  saveLocalWorkshopState(next);
  return next;
}

function applyListingCashSale(
  state: WorkshopState,
  listing: ShopDisplayPcRecord,
  saleDate: string,
  overridePrice?: number
): WorkshopState {
  const finalPrice =
    overridePrice !== undefined ? Math.round(overridePrice) : listing.listingPrice;
  if (!Number.isFinite(finalPrice) || finalPrice <= 0) {
    throw new Error('Harga jual komputer harus lebih besar dari 0.');
  }

  const prevTxIds = new Set(state.transactions.map((t) => t.id));
  const afterTx = localCreateTransaction(state, {
    date: saleDate,
    type: listing.sourceType === 'rakit' ? 'penjualan_rakitan' : 'penjualan_pc_bekas',
    description:
      listing.sourceType === 'rakit'
        ? `Penjualan PC Rakitan (Etalase): ${listing.name}`
        : `Penjualan PC Rekondisi (Etalase): ${listing.name}`,
    category: listing.sourceType === 'rakit' ? 'Komputer Rakitan' : 'PC Bekas Rekondisi',
    nominal: finalPrice,
    isPaid: true,
    paidDate: saleDate,
    usedPcId: listing.sourceType === 'rekondisi' ? listing.usedPcId ?? null : null,
    notes: `HPP/Modal Unit: ${listing.costBasis} · Pajang ${listing.listedDate}`,
  });

  const createdTx = afterTx.transactions.find((t) => !prevTxIds.has(t.id));

  return {
    ...afterTx,
    shopListings: (afterTx.shopListings || []).map((item) =>
      item.id === listing.id
        ? {
            ...item,
            listingPrice: finalPrice,
            status: 'sold',
            saleDate,
            saleTxId: createdTx?.id ?? null,
          }
        : item
    ),
  };
}

export function localListBuildOnShop(
  state: WorkshopState,
  input: {
    needsIds: number[];
    name: string;
    listingPrice: number;
    listedDate?: string;
  }
): WorkshopState {
  const cleanIds = Array.from(
    new Set(
      (input.needsIds || [])
        .map((id) => Math.round(Number(id)))
        .filter((id) => Number.isFinite(id) && id > 0)
    )
  );
  if (cleanIds.length === 0) {
    throw new Error('Pilih komponen rakitan yang telah selesai dipasang.');
  }

  const targetIdSet = new Set(cleanIds);
  const targetNeeds = state.needsItems.filter((n) => targetIdSet.has(n.id));
  if (targetNeeds.length === 0) {
    throw new Error('Proyek rakit PC tidak ditemukan.');
  }
  if (targetNeeds.some((n) => n.status !== 'completed')) {
    throw new Error('Semua part rakitan harus selesai terpasang (Ready To Sell) sebelum dipajang.');
  }

  const listingPrice = Math.round(Number(input.listingPrice));
  if (!Number.isFinite(listingPrice) || listingPrice <= 0) {
    throw new Error('Masukkan harga jual etalase yang valid (> 0).');
  }

  const listedDate = (
    input.listedDate ||
    state.settings.currentDate ||
    DEFAULT_START_DATE_ISO
  ).slice(0, 10);

  const matchedTxIds = new Set(
    findMatchingBuildUsageTransactionIds(targetNeeds, state.transactions)
  );
  let costBasis = 0;
  if (matchedTxIds.size > 0) {
    costBasis = state.transactions
      .filter((tx) => matchedTxIds.has(tx.id))
      .reduce((sum, tx) => sum + Math.max(0, tx.nominal), 0);
  }
  if (costBasis <= 0) {
    costBasis = targetNeeds.reduce((sum, n) => {
      const matchedPart = state.parts.find(
        (p) => p.name.trim().toLowerCase() === n.partName.trim().toLowerCase()
      );
      const unitBuy = matchedPart?.buyPrice ?? n.buyPrice ?? 0;
      return sum + Math.max(1, n.qty) * Math.max(0, unitBuy);
    }, 0);
  }

  const resolvedName =
    input.name.trim() ||
    targetNeeds[0].customerLabel ||
    targetNeeds[0].recipeName ||
    'PC Rakitan';

  const partsSummary = targetNeeds
    .map((n) => `${Math.max(1, n.qty)}x ${n.partName}`)
    .join(', ');

  const restoreItems: RestoreBuildPartSnapshot[] = targetNeeds.map((n) => ({
    category: n.category,
    partName: n.partName,
    qty: Math.max(1, n.qty),
    buyPrice: n.buyPrice ?? null,
    recipeId: n.recipeId ?? null,
    recipeName: n.recipeName ?? null,
    customerLabel: n.customerLabel ?? resolvedName,
  }));

  const newListing: ShopDisplayPcRecord = {
    id: nextId(state.shopListings || []),
    sourceType: 'rakit',
    name: resolvedName,
    partsSummary,
    costBasis,
    listingPrice,
    listedDate,
    usedPcId: null,
    status: 'listed',
    saleDate: null,
    saleTxId: null,
    restoreItems,
  };

  const next: WorkshopState = {
    ...state,
    needsItems: state.needsItems.filter((n) => !targetIdSet.has(n.id)),
    cartItems: (state.cartItems || []).map((c) =>
      c.needsItemId != null && targetIdSet.has(c.needsItemId)
        ? { ...c, needsItemId: null }
        : c
    ),
    shopListings: [newListing, ...(state.shopListings || [])],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localListUsedPcOnShop(
  state: WorkshopState,
  input: {
    usedPcId: number;
    listingPrice: number;
    listedDate?: string;
    name?: string;
  }
): WorkshopState {
  const pc = (state.usedPcs || []).find((u) => u.id === input.usedPcId);
  if (!pc) throw new Error('Unit PC bekas tidak ditemukan.');
  if (pc.status !== 'ready') {
    throw new Error('Hanya PC bekas berstatus Siap Jual yang bisa dipajang di toko.');
  }

  const listingPrice = Math.round(Number(input.listingPrice));
  if (!Number.isFinite(listingPrice) || listingPrice <= 0) {
    throw new Error('Masukkan harga jual etalase yang valid (> 0).');
  }

  const listedDate = (
    input.listedDate ||
    state.settings.currentDate ||
    DEFAULT_START_DATE_ISO
  ).slice(0, 10);
  const resolvedName = input.name?.trim() || pc.name;
  const costBasis = pc.purchasePrice + pc.repairPartsCost;
  const partsSummary = pc.damageNotes?.trim()
    ? `Rekondisi: ${pc.damageNotes.trim()}`
    : 'Unit PC Bekas Rekondisi Siap Jual';

  const newListing: ShopDisplayPcRecord = {
    id: nextId(state.shopListings || []),
    sourceType: 'rekondisi',
    name: resolvedName,
    partsSummary,
    costBasis,
    listingPrice,
    listedDate,
    usedPcId: pc.id,
    status: 'listed',
    saleDate: null,
    saleTxId: null,
  };

  const next: WorkshopState = {
    ...state,
    usedPcs: (state.usedPcs || []).map((u) =>
      u.id === pc.id ? { ...u, name: resolvedName, status: 'listed' } : u
    ),
    shopListings: [newListing, ...(state.shopListings || [])],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateShopListingPrice(
  state: WorkshopState,
  listingId: number,
  listingPrice: number
): WorkshopState {
  const target = (state.shopListings || []).find((l) => l.id === listingId);
  if (!target) throw new Error('Unit pajangan tidak ditemukan.');
  if (target.status !== 'listed') {
    throw new Error('Harga unit yang sudah terjual tidak dapat diubah di etalase.');
  }
  const cleanPrice = Math.round(Number(listingPrice));
  if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) {
    throw new Error('Harga jual etalase harus lebih besar dari 0.');
  }

  const next: WorkshopState = {
    ...state,
    shopListings: (state.shopListings || []).map((l) =>
      l.id === listingId ? { ...l, listingPrice: cleanPrice } : l
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteShopListing(state: WorkshopState, listingId: number): WorkshopState {
  const target = (state.shopListings || []).find((l) => l.id === listingId);
  if (!target) return state;
  if (target.status !== 'listed') {
    throw new Error(
      'Unit yang sudah terjual tidak dapat ditarik langsung. Hapus transaksi penjualannya terlebih dahulu.'
    );
  }

  let usedPcs = [...(state.usedPcs || [])];
  let needsItems = [...state.needsItems];

  if (target.sourceType === 'rekondisi' && target.usedPcId != null) {
    usedPcs = usedPcs.map((u) =>
      u.id === target.usedPcId ? { ...u, status: 'ready' } : u
    );
  } else if (target.sourceType === 'rakit' && target.restoreItems && target.restoreItems.length > 0) {
    const batchId = `build-display-${Date.now()}`;
    let counter = nextId(needsItems);
    const restored: NeedsItemRecord[] = target.restoreItems.map((snap) => ({
      id: counter++,
      batchId,
      recipeId: snap.recipeId ?? null,
      recipeName: snap.recipeName ?? null,
      jobType: 'rakit',
      customerLabel: snap.customerLabel || target.name,
      usedPcId: null,
      orderId: null,
      category: snap.category,
      partName: snap.partName,
      qty: Math.max(1, snap.qty),
      buyPrice: snap.buyPrice ?? null,
      action: 'use_stock',
      status: 'completed',
    }));
    needsItems = [...restored, ...needsItems];
  }

  const next: WorkshopState = {
    ...state,
    usedPcs,
    needsItems,
    shopListings: (state.shopListings || []).filter((l) => l.id !== listingId),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localSellShopListing(
  state: WorkshopState,
  listingId: number,
  input?: { date?: string; listingPrice?: number }
): WorkshopState {
  const target = (state.shopListings || []).find((l) => l.id === listingId);
  if (!target) throw new Error('Unit pajangan tidak ditemukan.');
  if (target.status !== 'listed') throw new Error('Unit pajangan tersebut sudah terjual.');

  const saleDate = (
    input?.date ||
    state.settings.currentDate ||
    DEFAULT_START_DATE_ISO
  ).slice(0, 10);

  if (!canSellShopListingOnDate(target, saleDate)) {
    throw new Error(
      `Komputer "${target.name}" baru dipajang hari ini. Penjualan tunai baru bisa dicatat mulai hari kerja berikutnya (${formatDateID(getEarliestShopSaleDate(target.listedDate), true)}).`
    );
  }

  const next = applyListingCashSale(state, target, saleDate, input?.listingPrice);
  saveLocalWorkshopState(next);
  return next;
}

export function localSellMultipleShopListings(
  state: WorkshopState,
  items: Array<{ listingId: number; listingPrice?: number }>,
  date?: string
): WorkshopState {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Pilih minimal satu komputer di etalase untuk dicatat terjual.');
  }

  const saleDate = (
    date ||
    state.settings.currentDate ||
    DEFAULT_START_DATE_ISO
  ).slice(0, 10);

  const uniqueItems: Array<{ listingId: number; listingPrice?: number }> = [];
  const seenIds = new Set<number>();
  for (const entry of items) {
    const id = Math.round(Number(entry.listingId));
    if (!Number.isFinite(id) || id <= 0 || seenIds.has(id)) continue;
    seenIds.add(id);
    uniqueItems.push({ listingId: id, listingPrice: entry.listingPrice });
  }
  if (uniqueItems.length === 0) {
    throw new Error('Pilih minimal satu komputer di etalase untuk dicatat terjual.');
  }

  // Validate all selections upfront so batch sale is atomic
  for (const entry of uniqueItems) {
    const target = (state.shopListings || []).find((l) => l.id === entry.listingId);
    if (!target) throw new Error(`Unit pajangan #${entry.listingId} tidak ditemukan.`);
    if (target.status !== 'listed') {
      throw new Error(`Unit pajangan "${target.name}" sudah terjual sebelumnya.`);
    }
    if (!canSellShopListingOnDate(target, saleDate)) {
      throw new Error(
        `Komputer "${target.name}" baru dipajang hari ini. Penjualan tunai baru bisa dicatat mulai hari kerja berikutnya (${formatDateID(getEarliestShopSaleDate(target.listedDate), true)}).`
      );
    }
    const price =
      entry.listingPrice !== undefined ? Math.round(Number(entry.listingPrice)) : target.listingPrice;
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error(`Harga jual "${target.name}" harus lebih besar dari 0.`);
    }
  }

  let next = state;
  for (const entry of uniqueItems) {
    const freshTarget = (next.shopListings || []).find((l) => l.id === entry.listingId)!;
    next = applyListingCashSale(next, freshTarget, saleDate, entry.listingPrice);
  }
  saveLocalWorkshopState(next);
  return next;
}

function collectWorkingStepDates(prevDate: string, targetDate: string): string[] {
  if (!targetDate || targetDate <= prevDate) return [];
  const steps: string[] = [];
  let cursor = addWorkingDaysISO(prevDate, 1);
  let guard = 0;
  while (cursor <= targetDate && guard < 365) {
    steps.push(cursor);
    cursor = addWorkingDaysISO(cursor, 1);
    guard += 1;
  }
  if (
    (steps.length === 0 || steps[steps.length - 1] < targetDate) &&
    !isWeekendISO(targetDate)
  ) {
    steps.push(targetDate);
  }
  return steps;
}

export function localUpdateSettings(
  state: WorkshopState,
  patch: Partial<WorkshopState['settings']>
): WorkshopState {
  const prevDate = (state.settings.currentDate || DEFAULT_START_DATE_ISO).slice(0, 10);
  let next: WorkshopState = {
    ...state,
    settings: { ...state.settings, ...patch },
  };
  if (patch.currentDate) {
    const targetDate = patch.currentDate.slice(0, 10);
    const stepDates = collectWorkingStepDates(prevDate, targetDate);
    for (const stepDate of stepDates) {
      next = settleDueDeliveriesInMemory(next, stepDate);
    }
    next = settleDueDeliveriesInMemory(next, targetDate);
  }
  saveLocalWorkshopState(next);
  return next;
}

export function localAdvanceDay(state: WorkshopState, workingDays = 1): WorkshopState {
  const current = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const nextDate = addWorkingDaysISO(current, workingDays);
  return localUpdateSettings(state, { currentDate: nextDate });
}

export function localAddServiceCategory(state: WorkshopState, name: string): WorkshopState {
  const clean = name.trim();
  if (!clean) return state;
  const existing = state.settings.serviceCategories || [...DEFAULT_SERVICE_CATEGORIES];
  if (existing.some((c) => c.toLowerCase() === clean.toLowerCase())) {
    return state;
  }
  const next: WorkshopState = {
    ...state,
    settings: {
      ...state.settings,
      serviceCategories: [...existing, clean],
    },
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteServiceCategory(state: WorkshopState, name: string): WorkshopState {
  const clean = name.trim();
  if (!clean) return state;
  const existing = state.settings.serviceCategories || [...DEFAULT_SERVICE_CATEGORIES];
  const remaining = existing.filter((c) => c.toLowerCase() !== clean.toLowerCase());
  if (remaining.length === existing.length) return state;
  if (remaining.length === 0) {
    throw new Error('Minimal harus tersisa 1 kategori pekerjaan servis.');
  }
  const next: WorkshopState = {
    ...state,
    settings: {
      ...state.settings,
      serviceCategories: remaining,
    },
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localAddServiceTaskPreset(state: WorkshopState, label: string): WorkshopState {
  const clean = label.trim();
  if (!clean) return state;
  const existing = Array.isArray(state.settings.serviceTaskPresets)
    ? state.settings.serviceTaskPresets
    : [...SERVICE_ORDER_TASK_PRESETS];
  if (existing.some((t) => t.toLowerCase() === clean.toLowerCase())) {
    return state;
  }
  const next: WorkshopState = {
    ...state,
    settings: {
      ...state.settings,
      serviceTaskPresets: [...existing, clean],
    },
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteServiceTaskPreset(state: WorkshopState, label: string): WorkshopState {
  const clean = label.trim();
  if (!clean) return state;
  const existing = Array.isArray(state.settings.serviceTaskPresets)
    ? state.settings.serviceTaskPresets
    : [...SERVICE_ORDER_TASK_PRESETS];
  const remaining = existing.filter((t) => t.toLowerCase() !== clean.toLowerCase());
  if (remaining.length === existing.length) return state;
  const next: WorkshopState = {
    ...state,
    settings: {
      ...state.settings,
      serviceTaskPresets: remaining,
    },
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localCreateServiceOrder(
  state: WorkshopState,
  input: {
    orderDate: string;
    deadlineDate?: string | null;
    customerName: string;
    serviceCategory: string;
    jobDescription?: string;
    notes?: string | null;
    maxBudget?: number | null;
    target3dMark?: number | null;
    tasks?: ServiceOrderTask[];
    initialNeeds?: Array<{
      category: string;
      partName: string;
      qty: number;
      buyPrice?: number | null;
    }>;
  }
): WorkshopState {
  const cleanCustomer = input.customerName.trim();
  const cleanCategory = input.serviceCategory.trim();
  const cleanJob = (input.jobDescription || '').trim();
  if (!cleanCustomer) throw new Error('Nama / email pelanggan wajib diisi.');
  if (!cleanCategory) throw new Error('Kategori pekerjaan servis wajib dipilih.');

  const existingCats = state.settings.serviceCategories || [...DEFAULT_SERVICE_CATEGORIES];
  const nextCats = existingCats.some((c) => c.toLowerCase() === cleanCategory.toLowerCase())
    ? existingCats
    : [...existingCats, cleanCategory];

  const existingOrders = state.serviceOrders || [];
  const newOrder: ServiceOrderRecord = {
    id: nextId(existingOrders),
    orderDate: input.orderDate,
    deadlineDate: input.deadlineDate?.trim() || null,
    customerName: cleanCustomer,
    serviceCategory: cleanCategory,
    jobDescription: cleanJob,
    status: 'pending',
    completedDate: null,
    serviceFee: null,
    transactionId: null,
    notes: input.notes?.trim() || null,
    maxBudget: sanitizePositiveInt(input.maxBudget),
    target3dMark: sanitizePositiveInt(input.target3dMark),
    tasks: sanitizeServiceOrderTasks(input.tasks),
  };

  let needsItems = [...state.needsItems];
  let needsCounter = nextId(needsItems);
  const validInitial = (input.initialNeeds || []).filter((it) => it.partName?.trim());
  if (validInitial.length > 0) {
    const added: NeedsItemRecord[] = validInitial.map((it) => {
      const pName = it.partName.trim();
      const matched = state.parts.find(
        (p) => p.name.trim().toLowerCase() === pName.toLowerCase()
      );
      return {
        id: needsCounter++,
        jobType: 'servis',
        orderId: newOrder.id,
        customerLabel: cleanCustomer,
        category: it.category || matched?.category || 'CPU',
        partName: pName,
        qty: Math.max(1, Math.round(it.qty || 1)),
        buyPrice: it.buyPrice ?? matched?.buyPrice ?? null,
        action: 'pending',
        status: 'pending',
      };
    });
    needsItems = [...added, ...needsItems];
  }

  const next: WorkshopState = {
    ...state,
    settings: {
      ...state.settings,
      serviceCategories: nextCats,
    },
    serviceOrders: [newOrder, ...existingOrders],
    needsItems,
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateServiceOrder(
  state: WorkshopState,
  orderId: number,
  patch: {
    status?: 'pending' | 'in_progress';
    deadlineDate?: string | null;
    customerName?: string;
    serviceCategory?: string;
    jobDescription?: string;
    notes?: string | null;
    maxBudget?: number | null;
    target3dMark?: number | null;
    tasks?: ServiceOrderTask[];
  }
): WorkshopState {
  const currentDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  if (patch.status === 'in_progress') {
    const existing = (state.serviceOrders || []).find((o) => o.id === orderId);
    if (existing && existing.status !== 'completed') {
      const readiness = getOrderWorkReadiness(existing.orderDate, currentDate);
      if (!readiness.canStartWork) {
        throw new Error(
          `Order "${existing.customerName}" masih menunggu pengiriman 1 hari kerja. Pekerjaan baru dapat dimulai pada ${formatDateID(readiness.earliestWorkDate, true)}.`
        );
      }
    }
  }

  const nextOrders = (state.serviceOrders || []).map((o) => {
    if (o.id !== orderId) return o;
    return {
      ...o,
      ...(patch.status !== undefined && o.status !== 'completed' ? { status: patch.status } : {}),
      ...(patch.deadlineDate !== undefined
        ? { deadlineDate: patch.deadlineDate?.trim() || null }
        : {}),
      ...(patch.customerName !== undefined ? { customerName: patch.customerName.trim() } : {}),
      ...(patch.serviceCategory !== undefined
        ? { serviceCategory: patch.serviceCategory.trim() }
        : {}),
      ...(patch.jobDescription !== undefined
        ? { jobDescription: patch.jobDescription.trim() }
        : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes?.trim() || null } : {}),
      ...(patch.maxBudget !== undefined ? { maxBudget: sanitizePositiveInt(patch.maxBudget) } : {}),
      ...(patch.target3dMark !== undefined
        ? { target3dMark: sanitizePositiveInt(patch.target3dMark) }
        : {}),
      ...(patch.tasks !== undefined ? { tasks: sanitizeServiceOrderTasks(patch.tasks) } : {}),
    };
  });

  const updatedOrder = nextOrders.find((o) => o.id === orderId);
  const nextNeeds =
    updatedOrder && patch.customerName !== undefined
      ? state.needsItems.map((n) =>
          n.orderId === orderId ? { ...n, customerLabel: updatedOrder.customerName } : n
        )
      : state.needsItems;

  const next: WorkshopState = {
    ...state,
    serviceOrders: nextOrders,
    needsItems: nextNeeds,
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localCompleteServiceOrder(
  state: WorkshopState,
  orderId: number,
  input: {
    date: string;
    serviceFee: number;
    category?: string;
    usedParts?: Array<{
      partId?: number | null;
      partName?: string | null;
      qty: number;
    }>;
    removeNeedsIds?: number[];
    notes?: string | null;
  }
): WorkshopState {
  const order = (state.serviceOrders || []).find((o) => o.id === orderId);
  if (!order) throw new Error('Order pelanggan tidak ditemukan.');
  if (order.status === 'completed') throw new Error('Order pelanggan ini sudah diselesaikan.');
  if (order.status === 'pending') {
    const currentDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
    const readiness = getOrderWorkReadiness(order.orderDate, currentDate);
    if (!readiness.canStartWork) {
      throw new Error(
        `Order "${order.customerName}" masih menunggu pengiriman 1 hari kerja. Pekerjaan baru dapat dimulai/diselesaikan pada ${formatDateID(readiness.earliestWorkDate, true)}.`
      );
    }
  }

  const fee = Math.round(input.serviceFee);
  if (!Number.isFinite(fee) || fee <= 0) {
    throw new Error('Nominal pendapatan jasa harus lebih besar dari 0.');
  }

  const orderNeedsIds = state.needsItems
    .filter((n) => n.orderId === orderId)
    .map((n) => n.id);
  const mergedRemoveIds = Array.from(
    new Set([...orderNeedsIds, ...(input.removeNeedsIds || [])])
  );

  const orderTasks = Array.isArray(order.tasks) ? order.tasks : [];
  const jobSummary =
    order.jobDescription?.trim() ||
    (orderTasks.length > 0
      ? orderTasks.map((t) => t.label).join(', ')
      : order.serviceCategory.trim());
  const txDescription = jobSummary
    ? `Servis ${order.customerName} - ${jobSummary}`
    : `Servis ${order.customerName}`;

  const afterTx = localCreateTransaction(state, {
    date: input.date,
    type: 'pendapatan_jasa',
    description: txDescription,
    category: (input.category || order.serviceCategory).trim() || 'Servis',
    nominal: fee,
    orderId: order.id,
    isPaid: true,
    notes: input.notes?.trim() || order.notes || null,
    usedParts: (input.usedParts || []).map((u) => ({
      ...u,
      usageContext: 'servis',
    })),
    removeNeedsIds: mergedRemoveIds,
  });

  const createdServiceTx = afterTx.transactions.find(
    (t) => t.type === 'pendapatan_jasa' && t.orderId === order.id
  );

  const next: WorkshopState = {
    ...afterTx,
    serviceOrders: (afterTx.serviceOrders || []).map((o) =>
      o.id === orderId
        ? {
            ...o,
            status: 'completed',
            completedDate: input.date,
            serviceFee: fee,
            transactionId: createdServiceTx?.id ?? null,
          }
        : o
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteServiceOrder(state: WorkshopState, orderId: number): WorkshopState {
  const order = (state.serviceOrders || []).find((o) => o.id === orderId);
  if (!order) return state;
  if (order.status === 'completed') {
    throw new Error('Hapus transaksi Pendapatan Jasa terkait terlebih dahulu sebelum menghapus order selesai.');
  }
  const next: WorkshopState = {
    ...state,
    serviceOrders: (state.serviceOrders || []).filter((o) => o.id !== orderId),
    needsItems: state.needsItems.filter((n) => n.orderId !== orderId),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localAddNote(
  state: WorkshopState,
  input: {
    date: string;
    title: string;
    content: string;
    category?: WorkshopNoteCategory;
    isPinned?: boolean;
  }
): WorkshopState {
  const title = (input.title || '').trim();
  const content = (input.content || '').trim();
  if (!title && !content) {
    throw new Error('Judul atau isi catatan wajib diisi.');
  }
  const existing = state.notes || [];
  const category: WorkshopNoteCategory = ['umum', 'servis', 'rakit', 'belanja', 'keuangan'].includes(
    input.category || ''
  )
    ? (input.category as WorkshopNoteCategory)
    : 'umum';
  const note: WorkshopNoteRecord = {
    id: nextId(existing),
    date: input.date || state.settings.currentDate || DEFAULT_START_DATE_ISO,
    title: title || content.slice(0, 60),
    content: content || title,
    category,
    isPinned: Boolean(input.isPinned),
    isDone: false,
    updatedAt: new Date().toISOString(),
  };
  const next: WorkshopState = {
    ...state,
    notes: [note, ...existing],
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localUpdateNote(
  state: WorkshopState,
  noteId: number,
  patch: {
    title?: string;
    content?: string;
    category?: WorkshopNoteCategory;
    isPinned?: boolean;
    isDone?: boolean;
    date?: string;
  }
): WorkshopState {
  const existing = state.notes || [];
  const target = existing.find((n) => n.id === noteId);
  if (!target) throw new Error('Catatan tidak ditemukan.');

  const nextTitle = patch.title !== undefined ? patch.title.trim() : target.title;
  const nextContent = patch.content !== undefined ? patch.content.trim() : target.content;
  if (!nextTitle && !nextContent) {
    throw new Error('Judul atau isi catatan tidak boleh kosong.');
  }

  const next: WorkshopState = {
    ...state,
    notes: existing.map((n) =>
      n.id === noteId
        ? {
            ...n,
            title: nextTitle || nextContent.slice(0, 60),
            content: nextContent || nextTitle,
            category:
              patch.category &&
              ['umum', 'servis', 'rakit', 'belanja', 'keuangan'].includes(patch.category)
                ? patch.category
                : n.category,
            ...(patch.date !== undefined ? { date: patch.date } : {}),
            ...(patch.isPinned !== undefined ? { isPinned: Boolean(patch.isPinned) } : {}),
            ...(patch.isDone !== undefined ? { isDone: Boolean(patch.isDone) } : {}),
            updatedAt: new Date().toISOString(),
          }
        : n
    ),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function localDeleteNote(state: WorkshopState, noteId: number): WorkshopState {
  const next: WorkshopState = {
    ...state,
    notes: (state.notes || []).filter((n) => n.id !== noteId),
  };
  saveLocalWorkshopState(next);
  return next;
}

export function cloneWorkshopState(state: WorkshopState): WorkshopState {
  return JSON.parse(JSON.stringify(state)) as WorkshopState;
}

export function localRestoreActiveSlotSnapshot(snapshotState: WorkshopState): WorkshopState {
  const store = readLocalSlotsStore();
  const targetId = store.activeSlotId;
  const { activeSlotId: _a, slots: _s, ...pureSnapshot } = cloneWorkshopState(snapshotState);
  const normalized = normalizeStateFields(pureSnapshot);

  const updatedSlots = store.slots.map((s) =>
    s.id === targetId ? { ...s, state: normalized } : s
  );
  writeLocalSlotsStore({
    activeSlotId: targetId,
    slots: updatedSlots,
  });
  return loadLocalWorkshopState();
}

export function localImportBackupToNewSlot(
  slotName: string,
  importedState: WorkshopState
): WorkshopState {
  const cleanName = slotName.trim();
  if (!cleanName) {
    throw new Error('Nama slot pembukuan wajib diisi.');
  }
  const store = readLocalSlotsStore();
  const newSlotId = nextId(store.slots);
  const { activeSlotId: _a, slots: _s, ...pureState } = cloneWorkshopState(importedState);
  const normalized = normalizeStateFields(pureState);

  const updated: LocalSlotsStore = {
    activeSlotId: newSlotId,
    slots: [...store.slots, { id: newSlotId, name: cleanName, state: normalized }],
  };
  writeLocalSlotsStore(updated);
  return loadLocalWorkshopState();
}
