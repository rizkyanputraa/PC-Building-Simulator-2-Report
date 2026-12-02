import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import {
  buildRecipes,
  cartItems,
  needsItems,
  parts,
  pendingDeliveries,
  saveSlots,
  savedCharts,
  serviceOrders,
  shopListings,
  transactions,
  usedPcs,
  workshopNotes,
  workshopSettings,
  type ChartConfigData,
  type PendingDeliveryItemData,
  type RecipePartItem,
  type RestoreBuildPartSnapshot,
  type ServiceOrderTask,
} from './schema.ts';
import type { WorkshopNoteCategory } from '../lib/seedData.ts';
import {
  computeCartCheckoutSummary,
  getOrderWorkReadiness,
  isEquipmentCartItem,
  recomputePartStockFromTransactions,
  type CartDeliveryChoice,
  type TransactionRecord,
} from '../lib/accounting.ts';
import { findMatchingBuildUsageTransactionIds } from '../lib/journalAndClients.ts';
import {
  canSellShopListingOnDate,
  getEarliestShopSaleDate,
  type ShopDisplayPcRecord,
} from '../lib/shopDisplay.ts';
import {
  DEFAULT_SERVICE_CATEGORIES,
  DEFAULT_START_DATE_ISO,
  PART_STORE_META,
  SAME_DAY_SHIPPING_FEE,
  SERVICE_ORDER_TASK_PRESETS,
  addWorkingDaysISO,
  formatDateID,
  getPartStoreType,
  isWeekendISO,
  type CartPurchaseTarget,
} from '../lib/constants.ts';
import { createDemoWorkshopState } from '../lib/seedData.ts';

function sanitizeOrderInt(value: unknown): number | null {
  if (value == null || value === '') return null;
  const num = Math.round(Number(value));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function sanitizeOrderTasks(tasks: unknown): ServiceOrderTask[] {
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
      return { id, label, done: Boolean(raw.done) };
    })
    .filter((t): t is ServiceOrderTask => t !== null);
}

function toTransactionRecord(row: typeof transactions.$inferSelect): TransactionRecord {
  return {
    id: row.id,
    date: row.date,
    type: row.type,
    description: row.description,
    category: row.category,
    nominal: row.nominal,
    partId: row.partId,
    partName: row.partName,
    partCategory: row.partCategory,
    qty: row.qty,
    unitPrice: row.unitPrice,
    usageContext: row.usageContext,
    isPaid: row.isPaid,
    paidDate: row.paidDate,
    usedPcId: row.usedPcId,
    orderId: row.orderId,
    notes: row.notes,
  };
}

async function resolveSlotForUser(userId: number, requestedSlotId?: number | null) {
  let slots = await db
    .select()
    .from(saveSlots)
    .where(eq(saveSlots.userId, userId))
    .orderBy(asc(saveSlots.id));

  if (slots.length === 0) {
    const [created] = await db
      .insert(saveSlots)
      .values({ userId, name: 'Career Utama' })
      .returning();
    slots = [created];

    // Backfill any legacy rows created before multi-slot migration
    await Promise.all([
      db
        .update(workshopSettings)
        .set({ slotId: created.id })
        .where(and(eq(workshopSettings.userId, userId), isNull(workshopSettings.slotId))),
      db
        .update(parts)
        .set({ slotId: created.id })
        .where(and(eq(parts.userId, userId), isNull(parts.slotId))),
      db
        .update(transactions)
        .set({ slotId: created.id })
        .where(and(eq(transactions.userId, userId), isNull(transactions.slotId))),
      db
        .update(serviceOrders)
        .set({ slotId: created.id })
        .where(and(eq(serviceOrders.userId, userId), isNull(serviceOrders.slotId))),
      db
        .update(usedPcs)
        .set({ slotId: created.id })
        .where(and(eq(usedPcs.userId, userId), isNull(usedPcs.slotId))),
      db
        .update(needsItems)
        .set({ slotId: created.id })
        .where(and(eq(needsItems.userId, userId), isNull(needsItems.slotId))),
      db
        .update(buildRecipes)
        .set({ slotId: created.id })
        .where(and(eq(buildRecipes.userId, userId), isNull(buildRecipes.slotId))),
      db
        .update(savedCharts)
        .set({ slotId: created.id })
        .where(and(eq(savedCharts.userId, userId), isNull(savedCharts.slotId))),
      db
        .update(cartItems)
        .set({ slotId: created.id })
        .where(and(eq(cartItems.userId, userId), isNull(cartItems.slotId))),
      db
        .update(pendingDeliveries)
        .set({ slotId: created.id })
        .where(and(eq(pendingDeliveries.userId, userId), isNull(pendingDeliveries.slotId))),
      db
        .update(workshopNotes)
        .set({ slotId: created.id })
        .where(and(eq(workshopNotes.userId, userId), isNull(workshopNotes.slotId))),
      db
        .update(shopListings)
        .set({ slotId: created.id })
        .where(and(eq(shopListings.userId, userId), isNull(shopListings.slotId))),
    ]);
  }

  const matched =
    requestedSlotId && Number.isFinite(requestedSlotId)
      ? slots.find((s) => s.id === requestedSlotId)
      : undefined;
  const activeSlot = matched || slots[0];
  return {
    activeSlotId: activeSlot.id,
    slots: slots.map((s) => ({ id: s.id, name: s.name })),
  };
}

export async function getWorkshopStateForUser(userId: number, requestedSlotId?: number | null) {
  try {
    const { activeSlotId, slots } = await resolveSlotForUser(userId, requestedSlotId);

    let [settings] = await db
      .select()
      .from(workshopSettings)
      .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

    if (!settings) {
      const slotMeta = slots.find((s) => s.id === activeSlotId);
      [settings] = await db
        .insert(workshopSettings)
        .values({
          userId,
          slotId: activeSlotId,
          shopName: slotMeta?.name || 'Bengkel PC Nusantara',
          currencySymbol: '$',
          fastMovingMin: 5,
          mediumMovingMin: 2,
          movementWindowDays: 30,
          currentDate: DEFAULT_START_DATE_ISO,
          serviceCategoriesJson: [...DEFAULT_SERVICE_CATEGORIES],
          serviceTaskPresetsJson: [...SERVICE_ORDER_TASK_PRESETS],
          onboardingCompleted: false,
        })
        .returning();
    }

    const [
      partRows,
      txRows,
      orderRows,
      usedPcRows,
      needsRows,
      recipeRows,
      chartRows,
      cartRows,
      deliveryRows,
      noteRows,
      shopListingRows,
    ] = await Promise.all([
      db
        .select()
        .from(parts)
        .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)))
        .orderBy(asc(parts.category), asc(parts.name)),
      db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)))
        .orderBy(desc(transactions.date), desc(transactions.id)),
      db
        .select()
        .from(serviceOrders)
        .where(and(eq(serviceOrders.userId, userId), eq(serviceOrders.slotId, activeSlotId)))
        .orderBy(desc(serviceOrders.id)),
      db
        .select()
        .from(usedPcs)
        .where(and(eq(usedPcs.userId, userId), eq(usedPcs.slotId, activeSlotId)))
        .orderBy(desc(usedPcs.id)),
      db
        .select()
        .from(needsItems)
        .where(and(eq(needsItems.userId, userId), eq(needsItems.slotId, activeSlotId)))
        .orderBy(desc(needsItems.id)),
      db
        .select()
        .from(buildRecipes)
        .where(and(eq(buildRecipes.userId, userId), eq(buildRecipes.slotId, activeSlotId)))
        .orderBy(asc(buildRecipes.id)),
      db
        .select()
        .from(savedCharts)
        .where(and(eq(savedCharts.userId, userId), eq(savedCharts.slotId, activeSlotId)))
        .orderBy(asc(savedCharts.pinOrder), asc(savedCharts.id)),
      db
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)))
        .orderBy(asc(cartItems.id)),
      db
        .select()
        .from(pendingDeliveries)
        .where(and(eq(pendingDeliveries.userId, userId), eq(pendingDeliveries.slotId, activeSlotId)))
        .orderBy(desc(pendingDeliveries.id)),
      db
        .select()
        .from(workshopNotes)
        .where(and(eq(workshopNotes.userId, userId), eq(workshopNotes.slotId, activeSlotId)))
        .orderBy(desc(workshopNotes.isPinned), desc(workshopNotes.date), desc(workshopNotes.id)),
      db
        .select()
        .from(shopListings)
        .where(and(eq(shopListings.userId, userId), eq(shopListings.slotId, activeSlotId)))
        .orderBy(desc(shopListings.listedDate), desc(shopListings.id)),
    ]);

    return {
      activeSlotId,
      slots,
      settings: {
        shopName: settings.shopName,
        currencySymbol: settings.currencySymbol,
        fastMovingMin: settings.fastMovingMin,
        mediumMovingMin: settings.mediumMovingMin,
        movementWindowDays: settings.movementWindowDays ?? 30,
        currentDate: settings.currentDate || DEFAULT_START_DATE_ISO,
        serviceCategories:
          Array.isArray(settings.serviceCategoriesJson) &&
          settings.serviceCategoriesJson.length > 0
            ? settings.serviceCategoriesJson
            : [...DEFAULT_SERVICE_CATEGORIES],
        serviceTaskPresets: Array.isArray(settings.serviceTaskPresetsJson)
          ? settings.serviceTaskPresetsJson
          : [...SERVICE_ORDER_TASK_PRESETS],
        onboardingCompleted: settings.onboardingCompleted,
      },
      parts: partRows.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        buyPrice: p.buyPrice,
        stock: p.stock,
      })),
      transactions: txRows.map(toTransactionRecord),
      serviceOrders: orderRows.map((o) => ({
        id: o.id,
        orderDate: o.orderDate,
        deadlineDate: o.deadlineDate ?? null,
        customerName: o.customerName,
        serviceCategory: o.serviceCategory,
        jobDescription: o.jobDescription,
        status: o.status as 'pending' | 'in_progress' | 'completed',
        completedDate: o.completedDate,
        serviceFee: o.serviceFee,
        transactionId: o.transactionId,
        notes: o.notes,
        maxBudget: o.maxBudget ?? null,
        target3dMark: o.target3dMark ?? null,
        tasks: sanitizeOrderTasks(o.tasksJson),
      })),
      usedPcs: usedPcRows.map((u) => ({
        id: u.id,
        name: u.name,
        damageNotes: u.damageNotes,
        purchaseDate: u.purchaseDate,
        purchasePrice: u.purchasePrice,
        repairPartsCost: u.repairPartsCost,
        status: u.status as 'pending' | 'in_repair' | 'ready' | 'listed' | 'sold',
        saleDate: u.saleDate,
        salePrice: u.salePrice,
        purchaseTxId: u.purchaseTxId,
        saleTxId: u.saleTxId,
      })),
      needsItems: needsRows.map((n) => ({
        id: n.id,
        batchId: n.batchId,
        recipeId: n.recipeId,
        recipeName: n.recipeName,
        jobType: (
          n.jobType === 'rakit' || n.recipeName
            ? 'rakit'
            : n.jobType === 'rekondisi' || n.usedPcId
              ? 'rekondisi'
              : 'servis'
        ) as 'servis' | 'rakit' | 'rekondisi',
        customerLabel: n.customerLabel ?? n.recipeName ?? null,
        usedPcId: n.usedPcId ?? null,
        orderId: n.orderId ?? null,
        category: n.category,
        partName: n.partName,
        qty: n.qty,
        action: n.action as 'pending' | 'use_stock' | 'buy',
        buyPrice: n.buyPrice,
        status: n.status as 'pending' | 'completed',
      })),
      recipes: recipeRows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        defaultMarginPercent: r.defaultMarginPercent,
        items: r.itemsJson,
      })),
      savedCharts: chartRows.map((c) => ({
        id: c.id,
        title: c.title,
        config: c.configJson,
        isPinned: c.isPinned,
        pinOrder: c.pinOrder,
      })),
      cartItems: cartRows.map((c) => ({
        id: c.id,
        partId: c.partId ?? null,
        partName: c.partName,
        category: c.category,
        qty: c.qty,
        unitPrice: c.unitPrice,
        needsItemId: c.needsItemId ?? null,
        customerLabel: c.customerLabel ?? null,
        purchaseTarget: (c.purchaseTarget === 'equipment' ? 'equipment' : 'inventory') as CartPurchaseTarget,
      })),
      pendingDeliveries: deliveryRows.map((d) => ({
        id: d.id,
        orderDate: d.orderDate,
        arrivalDate: d.arrivalDate,
        deliveryType: 'next_day' as const,
        shippingFee: d.shippingFee,
        status: (d.status === 'delivered' ? 'delivered' : 'in_transit') as
          | 'in_transit'
          | 'delivered',
        items: Array.isArray(d.itemsJson) ? d.itemsJson : [],
      })),
      notes: noteRows.map((n) => ({
        id: n.id,
        date: n.date,
        title: n.title,
        content: n.content,
        category: (
          ['umum', 'servis', 'rakit', 'belanja', 'keuangan'].includes(n.category)
            ? n.category
            : 'umum'
        ) as WorkshopNoteCategory,
        isPinned: n.isPinned,
        isDone: n.isDone,
        updatedAt: (n.updatedAt ?? n.createdAt ?? new Date()).toISOString(),
      })),
      shopListings: shopListingRows.map((l) => ({
        id: l.id,
        sourceType: (l.sourceType === 'rekondisi' ? 'rekondisi' : 'rakit') as 'rakit' | 'rekondisi',
        name: l.name,
        partsSummary: l.partsSummary,
        costBasis: l.costBasis,
        listingPrice: l.listingPrice,
        listedDate: l.listedDate,
        usedPcId: l.usedPcId ?? null,
        status: (l.status === 'sold' ? 'sold' : 'listed') as 'listed' | 'sold',
        saleDate: l.saleDate ?? null,
        saleTxId: l.saleTxId ?? null,
        restoreItems: Array.isArray(l.restoreItemsJson) ? l.restoreItemsJson : undefined,
      })),
    };
  } catch (error) {
    console.error('Failed to load workshop state:', error);
    throw new Error('Gagal memuat data bengkel dari database.', { cause: error });
  }
}

export async function createSaveSlotForUser(
  userId: number,
  name: string,
  mode: 'demo' | 'fresh' = 'fresh'
) {
  try {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('Nama slot pembukuan wajib diisi.');

    const [created] = await db
      .insert(saveSlots)
      .values({ userId, name: cleanName })
      .returning();

    if (mode === 'demo') {
      return await seedDemoForUser(userId, created.id);
    }

    await db.insert(workshopSettings).values({
      userId,
      slotId: created.id,
      shopName: cleanName,
      currencySymbol: '$',
      fastMovingMin: 5,
      mediumMovingMin: 2,
      movementWindowDays: 30,
      currentDate: DEFAULT_START_DATE_ISO,
      serviceCategoriesJson: [...DEFAULT_SERVICE_CATEGORIES],
      serviceTaskPresetsJson: [...SERVICE_ORDER_TASK_PRESETS],
      onboardingCompleted: false,
    });

    return await getWorkshopStateForUser(userId, created.id);
  } catch (error: any) {
    console.error('Failed to create save slot:', error);
    throw new Error(error?.message || 'Gagal membuat slot pembukuan baru.', { cause: error });
  }
}

export async function renameSaveSlotForUser(
  userId: number,
  slotId: number,
  name: string,
  activeSlotId?: number | null
) {
  try {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('Nama slot pembukuan tidak boleh kosong.');
    await db
      .update(saveSlots)
      .set({ name: cleanName })
      .where(and(eq(saveSlots.id, slotId), eq(saveSlots.userId, userId)));
    return await getWorkshopStateForUser(userId, activeSlotId ?? slotId);
  } catch (error: any) {
    console.error('Failed to rename save slot:', error);
    throw new Error(error?.message || 'Gagal mengganti nama slot.', { cause: error });
  }
}

export async function deleteSaveSlotForUser(
  userId: number,
  slotId: number,
  currentActiveSlotId?: number | null
) {
  try {
    const userSlots = await db
      .select()
      .from(saveSlots)
      .where(eq(saveSlots.userId, userId))
      .orderBy(asc(saveSlots.id));
    if (userSlots.length <= 1) {
      throw new Error('Minimal harus tersisa 1 slot pembukuan.');
    }
    if (!userSlots.some((s) => s.id === slotId)) {
      throw new Error('Slot pembukuan tidak ditemukan.');
    }
    await db
      .delete(saveSlots)
      .where(and(eq(saveSlots.id, slotId), eq(saveSlots.userId, userId)));

    const nextActive =
      currentActiveSlotId && currentActiveSlotId !== slotId
        ? currentActiveSlotId
        : userSlots.find((s) => s.id !== slotId)?.id;
    return await getWorkshopStateForUser(userId, nextActive);
  } catch (error: any) {
    console.error('Failed to delete save slot:', error);
    throw new Error(error?.message || 'Gagal menghapus slot pembukuan.', { cause: error });
  }
}

async function populateSlotWithState(
  userId: number,
  activeSlotId: number,
  sourceState: ReturnType<typeof createDemoWorkshopState>
) {
  await db.transaction(async (txDb) => {
    await txDb
      .delete(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)));
    await txDb
      .delete(serviceOrders)
      .where(and(eq(serviceOrders.userId, userId), eq(serviceOrders.slotId, activeSlotId)));
    await txDb
      .delete(usedPcs)
      .where(and(eq(usedPcs.userId, userId), eq(usedPcs.slotId, activeSlotId)));
    await txDb
      .delete(needsItems)
      .where(and(eq(needsItems.userId, userId), eq(needsItems.slotId, activeSlotId)));
    await txDb
      .delete(buildRecipes)
      .where(and(eq(buildRecipes.userId, userId), eq(buildRecipes.slotId, activeSlotId)));
    await txDb
      .delete(savedCharts)
      .where(and(eq(savedCharts.userId, userId), eq(savedCharts.slotId, activeSlotId)));
    await txDb
      .delete(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)));
    await txDb
      .delete(pendingDeliveries)
      .where(and(eq(pendingDeliveries.userId, userId), eq(pendingDeliveries.slotId, activeSlotId)));
    await txDb
      .delete(workshopNotes)
      .where(and(eq(workshopNotes.userId, userId), eq(workshopNotes.slotId, activeSlotId)));
    await txDb
      .delete(shopListings)
      .where(and(eq(shopListings.userId, userId), eq(shopListings.slotId, activeSlotId)));
    await txDb
      .delete(parts)
      .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));

    const settingsValues = {
      shopName: sourceState.settings.shopName,
      currencySymbol: sourceState.settings.currencySymbol,
      fastMovingMin: sourceState.settings.fastMovingMin,
      mediumMovingMin: sourceState.settings.mediumMovingMin,
      movementWindowDays: sourceState.settings.movementWindowDays ?? 30,
      currentDate: sourceState.settings.currentDate || DEFAULT_START_DATE_ISO,
      serviceCategoriesJson:
        Array.isArray(sourceState.settings.serviceCategories) &&
        sourceState.settings.serviceCategories.length > 0
          ? sourceState.settings.serviceCategories
          : [...DEFAULT_SERVICE_CATEGORIES],
      serviceTaskPresetsJson: Array.isArray(sourceState.settings.serviceTaskPresets)
        ? sourceState.settings.serviceTaskPresets
        : [...SERVICE_ORDER_TASK_PRESETS],
      onboardingCompleted: sourceState.settings.onboardingCompleted,
    };

    const [existingSettings] = await txDb
      .select()
      .from(workshopSettings)
      .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
    if (existingSettings) {
      await txDb
        .update(workshopSettings)
        .set({ ...settingsValues, updatedAt: new Date() })
        .where(eq(workshopSettings.id, existingSettings.id));
    } else {
      await txDb
        .insert(workshopSettings)
        .values({ userId, slotId: activeSlotId, ...settingsValues });
    }

    const partIdMap = new Map<number, number>();
    for (const p of sourceState.parts || []) {
      const [inserted] = await txDb
        .insert(parts)
        .values({
          userId,
          slotId: activeSlotId,
          name: p.name,
          category: p.category,
          buyPrice: p.buyPrice,
          stock: p.stock,
        })
        .returning();
      partIdMap.set(p.id, inserted.id);
    }

    const orderIdMap = new Map<number, number>();
    for (const o of sourceState.serviceOrders || []) {
      const [insertedOrder] = await txDb
        .insert(serviceOrders)
        .values({
          userId,
          slotId: activeSlotId,
          orderDate: o.orderDate,
          deadlineDate: o.deadlineDate ?? null,
          customerName: o.customerName,
          serviceCategory: o.serviceCategory,
          jobDescription: o.jobDescription,
          status: o.status,
          completedDate: o.completedDate ?? null,
          serviceFee: o.serviceFee ?? null,
          notes: o.notes ?? null,
          maxBudget: sanitizeOrderInt(o.maxBudget),
          target3dMark: sanitizeOrderInt(o.target3dMark),
          tasksJson: sanitizeOrderTasks(o.tasks),
        })
        .returning();
      orderIdMap.set(o.id, insertedOrder.id);
    }

    const usedPcIdMap = new Map<number, number>();
    for (const u of sourceState.usedPcs || []) {
      const [inserted] = await txDb
        .insert(usedPcs)
        .values({
          userId,
          slotId: activeSlotId,
          name: u.name,
          damageNotes: u.damageNotes ?? null,
          purchaseDate: u.purchaseDate,
          purchasePrice: u.purchasePrice,
          repairPartsCost: u.repairPartsCost,
          status: u.status,
          saleDate: u.saleDate ?? null,
          salePrice: u.salePrice ?? null,
        })
        .returning();
      usedPcIdMap.set(u.id, inserted.id);
    }

    const txIdMap = new Map<number, number>();
    for (const t of sourceState.transactions || []) {
      const mappedUsedPcId = t.usedPcId ? usedPcIdMap.get(t.usedPcId) ?? null : null;
      const mappedOrderId = t.orderId ? orderIdMap.get(t.orderId) ?? null : null;
      const [insertedTx] = await txDb
        .insert(transactions)
        .values({
          userId,
          slotId: activeSlotId,
          date: t.date,
          type: t.type,
          description: t.description,
          category: t.category,
          nominal: t.nominal,
          partId: t.partId ? partIdMap.get(t.partId) ?? null : null,
          partName: t.partName ?? null,
          partCategory: t.partCategory ?? null,
          qty: t.qty ?? null,
          unitPrice: t.unitPrice ?? null,
          usageContext: t.usageContext ?? null,
          isPaid: t.isPaid,
          paidDate: t.paidDate ?? null,
          usedPcId: mappedUsedPcId,
          orderId: mappedOrderId,
          notes: t.notes ?? null,
        })
        .returning();
      txIdMap.set(t.id, insertedTx.id);
      if (mappedUsedPcId && t.type === 'pembelian_pc_bekas') {
        await txDb
          .update(usedPcs)
          .set({ purchaseTxId: insertedTx.id })
          .where(eq(usedPcs.id, mappedUsedPcId));
      }
      if (mappedUsedPcId && t.type === 'penjualan_pc_bekas') {
        await txDb
          .update(usedPcs)
          .set({ saleTxId: insertedTx.id })
          .where(eq(usedPcs.id, mappedUsedPcId));
      }
      if (mappedOrderId && t.type === 'pendapatan_jasa') {
        await txDb
          .update(serviceOrders)
          .set({ transactionId: insertedTx.id })
          .where(eq(serviceOrders.id, mappedOrderId));
      }
    }

    for (const n of sourceState.needsItems || []) {
      await txDb.insert(needsItems).values({
        userId,
        slotId: activeSlotId,
        batchId: n.batchId ?? null,
        recipeId: n.recipeId ?? null,
        recipeName: n.recipeName ?? null,
        jobType: n.jobType || 'servis',
        customerLabel: n.customerLabel ?? null,
        usedPcId: n.usedPcId ? usedPcIdMap.get(n.usedPcId) ?? null : null,
        orderId: n.orderId ? orderIdMap.get(n.orderId) ?? null : null,
        category: n.category,
        partName: n.partName,
        qty: n.qty,
        action: n.action,
        buyPrice: n.buyPrice ?? null,
        status: n.status,
      });
    }

    for (const r of sourceState.recipes || []) {
      await txDb.insert(buildRecipes).values({
        userId,
        slotId: activeSlotId,
        name: r.name,
        description: r.description ?? null,
        defaultMarginPercent: r.defaultMarginPercent,
        itemsJson: r.items,
      });
    }

    for (const c of sourceState.savedCharts || []) {
      await txDb.insert(savedCharts).values({
        userId,
        slotId: activeSlotId,
        title: c.title,
        configJson: c.config,
        isPinned: c.isPinned,
        pinOrder: c.pinOrder,
      });
    }

    for (const ci of sourceState.cartItems || []) {
      await txDb.insert(cartItems).values({
        userId,
        slotId: activeSlotId,
        partId: ci.partId ? partIdMap.get(ci.partId) ?? null : null,
        partName: ci.partName,
        category: ci.category,
        qty: ci.qty,
        unitPrice: ci.unitPrice,
        needsItemId: null,
        customerLabel: ci.customerLabel ?? null,
        purchaseTarget: isEquipmentCartItem(ci) ? 'equipment' : 'inventory',
      });
    }

    for (const d of sourceState.pendingDeliveries || []) {
      await txDb.insert(pendingDeliveries).values({
        userId,
        slotId: activeSlotId,
        orderDate: d.orderDate,
        arrivalDate: d.arrivalDate,
        deliveryType: d.deliveryType,
        shippingFee: d.shippingFee,
        status: d.status,
        itemsJson: d.items,
      });
    }

    for (const n of sourceState.notes || []) {
      await txDb.insert(workshopNotes).values({
        userId,
        slotId: activeSlotId,
        date: n.date,
        title: n.title,
        content: n.content,
        category: n.category,
        isPinned: n.isPinned,
        isDone: n.isDone,
      });
    }

    for (const l of sourceState.shopListings || []) {
      await txDb.insert(shopListings).values({
        userId,
        slotId: activeSlotId,
        sourceType: l.sourceType,
        name: l.name,
        partsSummary: l.partsSummary,
        costBasis: l.costBasis,
        listingPrice: l.listingPrice,
        listedDate: l.listedDate,
        usedPcId: l.usedPcId ? usedPcIdMap.get(l.usedPcId) ?? null : null,
        status: l.status,
        saleDate: l.saleDate ?? null,
        saleTxId: l.saleTxId ? txIdMap.get(l.saleTxId) ?? null : null,
        restoreItemsJson: l.restoreItems ?? null,
      });
    }
  });
}

export async function seedDemoForUser(userId: number, requestedSlotId?: number | null) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const demo = createDemoWorkshopState(DEFAULT_START_DATE_ISO);
    await populateSlotWithState(userId, activeSlotId, demo);
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to seed demo data:', error);
    throw new Error('Gagal mengisi data contoh ke database.', { cause: error });
  }
}

export async function restoreSlotSnapshotForUser(
  userId: number,
  snapshotState: ReturnType<typeof createDemoWorkshopState>,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await populateSlotWithState(userId, activeSlotId, snapshotState);
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to restore workshop snapshot:', error);
    throw new Error('Gagal memulihkan data slot pembukuan.', { cause: error });
  }
}

export async function importBackupSlotForUser(
  userId: number,
  slotName: string,
  importedState: ReturnType<typeof createDemoWorkshopState>
) {
  try {
    const cleanName = slotName.trim();
    if (!cleanName) throw new Error('Nama slot pembukuan wajib diisi.');
    const [created] = await db
      .insert(saveSlots)
      .values({ userId, name: cleanName })
      .returning();
    await populateSlotWithState(userId, created.id, importedState);
    return await getWorkshopStateForUser(userId, created.id);
  } catch (error: any) {
    console.error('Failed to import backup slot:', error);
    throw new Error(error?.message || 'Gagal mengimpor slot pembukuan dari backup.', {
      cause: error,
    });
  }
}


export async function setupInitialCapitalForUser(
  userId: number,
  amount: number,
  date: string,
  shopName?: string,
  currencySymbol?: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [existingSettings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      if (existingSettings) {
        await txDb
          .update(workshopSettings)
          .set({
            ...(shopName ? { shopName } : {}),
            ...(currencySymbol ? { currencySymbol } : {}),
            onboardingCompleted: true,
            updatedAt: new Date(),
          })
          .where(eq(workshopSettings.id, existingSettings.id));
      } else {
        await txDb.insert(workshopSettings).values({
          userId,
          slotId: activeSlotId,
          shopName: shopName || 'Bengkel PC Nusantara',
          currencySymbol: currencySymbol || '$',
          movementWindowDays: 30,
          onboardingCompleted: true,
        });
      }

      await txDb.insert(transactions).values({
        userId,
        slotId: activeSlotId,
        date,
        type: 'modal_awal',
        description: 'Modal Awal Bengkel PC',
        category: 'Modal',
        nominal: Math.round(amount),
        isPaid: true,
      });
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to setup initial capital:', error);
    throw new Error('Gagal menyimpan modal awal.', { cause: error });
  }
}

export interface UsedPartInput {
  partId?: number | null;
  partName?: string | null;
  qty: number;
  usageContext?: string | null;
}

export interface BrokenPartInput {
  category: string;
  partName: string;
  qty: number;
  buyPrice?: number | null;
}

export interface CreateTransactionInput {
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
  brokenParts?: BrokenPartInput[];
  needsItemId?: number | null;
  notes?: string | null;
  usedParts?: UsedPartInput[];
  removeNeedsIds?: number[];
  removeNeedsBatchId?: string | null;
}

export async function createTransactionForUser(
  userId: number,
  input: CreateTransactionInput,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      if (input.type === 'pembelian_part') {
        const qty = Math.max(1, Math.round(input.qty || 1));
        const unitPrice = Math.max(0, Math.round(input.unitPrice ?? Math.round(input.nominal / qty)));
        const partName = (input.partName || input.description).trim();
        const partCategory = input.partCategory || input.category || 'CPU';

        const existingParts = await txDb
          .select()
          .from(parts)
          .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));

        let part =
          (input.partId ? existingParts.find((p) => p.id === input.partId) : undefined) ||
          existingParts.find((p) => p.name.trim().toLowerCase() === partName.toLowerCase());

        if (!part) {
          [part] = await txDb
            .insert(parts)
            .values({
              userId,
              slotId: activeSlotId,
              name: partName,
              category: partCategory,
              buyPrice: unitPrice,
              stock: qty,
            })
            .returning();
        } else {
          if (part.stock > 0 && part.buyPrice !== unitPrice) {
            const diff = part.stock * (unitPrice - part.buyPrice);
            await txDb.insert(transactions).values({
              userId,
              slotId: activeSlotId,
              date: input.date,
              type: 'koreksi_harga',
              description: `Revaluasi harga beli ${part.name} (${part.buyPrice} -> ${unitPrice})`,
              category: part.category,
              nominal: diff,
              partId: part.id,
              partName: part.name,
              partCategory: part.category,
              qty: part.stock,
              unitPrice: unitPrice - part.buyPrice,
              usageContext: 'koreksi',
              isPaid: true,
            });
          }
          await txDb
            .update(parts)
            .set({
              buyPrice: unitPrice,
              stock: part.stock + qty,
              updatedAt: new Date(),
            })
            .where(and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        }

        await txDb.insert(transactions).values({
          userId,
          slotId: activeSlotId,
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
        const existingParts = await txDb
          .select()
          .from(parts)
          .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        const part =
          (input.partId ? existingParts.find((p) => p.id === input.partId) : undefined) ||
          existingParts.find(
            (p) => p.name.trim().toLowerCase() === (input.partName || '').trim().toLowerCase()
          );

        if (!part) {
          throw new Error('PART_NOT_FOUND');
        }
        if (part.stock < qty) {
          throw new Error('INSUFFICIENT_STOCK');
        }

        let linkedUsedPc: typeof usedPcs.$inferSelect | undefined;
        if (input.usedPcId) {
          const [pcRow] = await txDb
            .select()
            .from(usedPcs)
            .where(
              and(
                eq(usedPcs.id, input.usedPcId),
                eq(usedPcs.userId, userId),
                eq(usedPcs.slotId, activeSlotId)
              )
            );
          if (!pcRow) throw new Error('USED_PC_NOT_FOUND');
          if (pcRow.status !== 'in_repair') throw new Error('USED_PC_NOT_IN_REPAIR');
          linkedUsedPc = pcRow;
        }

        await txDb
          .update(parts)
          .set({ stock: part.stock - qty, updatedAt: new Date() })
          .where(and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));

        const usageCost = qty * part.buyPrice;
        if (linkedUsedPc) {
          await txDb
            .update(usedPcs)
            .set({
              repairPartsCost: linkedUsedPc.repairPartsCost + usageCost,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(usedPcs.id, linkedUsedPc.id),
                eq(usedPcs.userId, userId),
                eq(usedPcs.slotId, activeSlotId)
              )
            );
        }

        await txDb.insert(transactions).values({
          userId,
          slotId: activeSlotId,
          date: input.date,
          type: 'pemakaian_part',
          description:
            input.description ||
            (linkedUsedPc
              ? `Perbaikan ${linkedUsedPc.name} · Pakai ${part.name} (${qty}x)`
              : `Pemakaian ${part.name} (${qty}x)`),
          category: part.category,
          nominal: usageCost,
          partId: part.id,
          partName: part.name,
          partCategory: part.category,
          qty,
          unitPrice: part.buyPrice,
          usageContext: linkedUsedPc ? 'rekondisi' : input.usageContext || 'servis',
          usedPcId: linkedUsedPc?.id ?? null,
          isPaid: true,
          notes: input.notes ?? null,
        });

        if (input.needsItemId) {
          await txDb
            .update(needsItems)
            .set({
              action: 'use_stock',
              status: 'completed',
              ...(linkedUsedPc ? { usedPcId: linkedUsedPc.id } : {}),
            })
            .where(
              and(
                eq(needsItems.id, input.needsItemId),
                eq(needsItems.userId, userId),
                eq(needsItems.slotId, activeSlotId)
              )
            );
        }
      } else if (input.type === 'penjualan_part') {
        const qty = Math.max(1, Math.round(Number(input.qty) || 1));
        const isExplicitManual = input.usageContext === 'jual_manual';
        const cleanInputName = (input.partName || '').trim();

        const existingParts = isExplicitManual
          ? []
          : await txDb
              .select()
              .from(parts)
              .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        const part = isExplicitManual
          ? undefined
          : (input.partId != null
              ? existingParts.find((p) => p.id === input.partId)
              : undefined) ||
            (input.partId == null && cleanInputName !== ''
              ? existingParts.find(
                  (p) => p.name.trim().toLowerCase() === cleanInputName.toLowerCase()
                )
              : undefined);

        if (input.partId != null && !part) {
          throw new Error('PART_NOT_FOUND');
        }

        if (part) {
          if (part.stock < qty) {
            throw new Error('INSUFFICIENT_STOCK');
          }

          await txDb
            .update(parts)
            .set({ stock: part.stock - qty, updatedAt: new Date() })
            .where(and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));

          await txDb.insert(transactions).values({
            userId,
            slotId: activeSlotId,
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
            throw new Error('MANUAL_PART_NAME_REQUIRED');
          }
          const manualCat =
            (input.partCategory || input.category || 'Part Bekas').trim() || 'Part Bekas';
          await txDb.insert(transactions).values({
            userId,
            slotId: activeSlotId,
            date: input.date,
            type: 'penjualan_part',
            description:
              input.description || `Penjualan Part Bekas/Manual: ${cleanInputName} (${qty}x)`,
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
            ? validBroken.map((bp) => `${bp.partName.trim()} (${Math.max(1, Math.round(bp.qty || 1))}x)`).join(', ')
            : null;
        const damage = (input.damageNotes ?? input.notes ?? autoDamage) || null;

        const [insertedPc] = await txDb
          .insert(usedPcs)
          .values({
            userId,
            slotId: activeSlotId,
            name: pcName,
            damageNotes: damage,
            purchaseDate: input.date,
            purchasePrice,
            repairPartsCost: 0,
            status: 'pending',
          })
          .returning();

        const [insertedTx] = await txDb
          .insert(transactions)
          .values({
            userId,
            slotId: activeSlotId,
            date: input.date,
            type: 'pembelian_pc_bekas',
            description: input.description || `Beli PC Bekas Rusak: ${pcName}`,
            category: input.category || 'PC Bekas',
            nominal: purchasePrice,
            usedPcId: insertedPc.id,
            isPaid: true,
            notes: damage,
          })
          .returning();

        await txDb
          .update(usedPcs)
          .set({ purchaseTxId: insertedTx.id })
          .where(
            and(
              eq(usedPcs.id, insertedPc.id),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );

        if (validBroken.length > 0) {
          const existingParts = await txDb
            .select()
            .from(parts)
            .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
          for (const bp of validBroken) {
            const pName = bp.partName.trim();
            const matched = existingParts.find(
              (p) => p.name.trim().toLowerCase() === pName.toLowerCase()
            );
            await txDb.insert(needsItems).values({
              userId,
              slotId: activeSlotId,
              jobType: 'rekondisi',
              customerLabel: pcName,
              usedPcId: insertedPc.id,
              category: bp.category || matched?.category || 'CPU',
              partName: pName,
              qty: Math.max(1, Math.round(bp.qty || 1)),
              buyPrice: bp.buyPrice ?? matched?.buyPrice ?? null,
              action: 'pending',
              status: 'pending',
            });
          }
        }
      } else if (input.type === 'penjualan_pc_bekas') {
        if (!input.usedPcId) throw new Error('USED_PC_NOT_FOUND');
        const [pcRow] = await txDb
          .select()
          .from(usedPcs)
          .where(
            and(
              eq(usedPcs.id, input.usedPcId),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );
        if (!pcRow) throw new Error('USED_PC_NOT_FOUND');
        if (pcRow.status === 'sold') throw new Error('USED_PC_ALREADY_SOLD');

        const salePrice = Math.max(1, Math.round(input.nominal));

        const [insertedTx] = await txDb
          .insert(transactions)
          .values({
            userId,
            slotId: activeSlotId,
            date: input.date,
            type: 'penjualan_pc_bekas',
            description: input.description || `Penjualan PC Rekondisi: ${pcRow.name}`,
            category: input.category || 'PC Bekas Rekondisi',
            nominal: salePrice,
            qty: 1,
            unitPrice: pcRow.purchasePrice,
            usedPcId: pcRow.id,
            isPaid: true,
            paidDate: input.paidDate || input.date,
            notes: input.notes ?? null,
          })
          .returning();

        await txDb
          .update(usedPcs)
          .set({
            status: 'sold',
            saleDate: input.date,
            salePrice,
            saleTxId: insertedTx.id,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(usedPcs.id, pcRow.id),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );

        await txDb
          .delete(needsItems)
          .where(
            and(
              eq(needsItems.userId, userId),
              eq(needsItems.slotId, activeSlotId),
              eq(needsItems.usedPcId, pcRow.id)
            )
          );
      } else if (input.type === 'penjualan_rakitan') {
        await txDb.insert(transactions).values({
          userId,
          slotId: activeSlotId,
          date: input.date,
          type: 'penjualan_rakitan',
          description: input.description,
          category: input.category || 'Komputer Rakitan',
          nominal: Math.round(input.nominal),
          isPaid: true,
          paidDate: input.paidDate || input.date,
          notes: input.notes ?? null,
        });

        if (input.usedParts && input.usedParts.length > 0) {
          const existingParts = await txDb
            .select()
            .from(parts)
            .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
          const stockRemaining = new Map<number, number>(existingParts.map((p) => [p.id, p.stock]));

          for (const used of input.usedParts) {
            const usedQty = Math.max(1, Math.round(used.qty || 1));
            const part =
              (used.partId ? existingParts.find((p) => p.id === used.partId) : undefined) ||
              existingParts.find(
                (p) => p.name.trim().toLowerCase() === (used.partName || '').trim().toLowerCase()
              );
            if (!part) {
              throw new Error('PART_NOT_FOUND');
            }
            const available = stockRemaining.get(part.id) ?? 0;
            if (available < usedQty) {
              throw new Error('INSUFFICIENT_STOCK');
            }
            stockRemaining.set(part.id, available - usedQty);

            await txDb
              .update(parts)
              .set({ stock: available - usedQty, updatedAt: new Date() })
              .where(
                and(
                  eq(parts.id, part.id),
                  eq(parts.userId, userId),
                  eq(parts.slotId, activeSlotId)
                )
              );

            await txDb.insert(transactions).values({
              userId,
              slotId: activeSlotId,
              date: input.date,
              type: 'pemakaian_part',
              description: `${input.description} · Pakai ${part.name} (${usedQty}x)`,
              category: part.category,
              nominal: usedQty * part.buyPrice,
              partId: part.id,
              partName: part.name,
              partCategory: part.category,
              qty: usedQty,
              unitPrice: part.buyPrice,
              usageContext: used.usageContext || 'rakit',
              isPaid: true,
              notes: input.notes ?? null,
            });
          }
        }
      } else {
        let resolvedPartName = input.partName ?? null;
        let resolvedPartCategory = input.partCategory ?? null;
        let resolvedQty = input.qty ?? null;
        let resolvedUnitPrice = input.unitPrice ?? null;
        const resolvedUsageContext = input.usageContext ?? null;
        const resolvedNominal = Math.round(input.nominal);

        if (input.type === 'penjualan_peralatan') {
          if (!Number.isFinite(resolvedNominal) || resolvedNominal < 0) {
            throw new Error('INVALID_EQUIPMENT_SALE_NOMINAL');
          }
          const saleQty = Math.max(1, Math.round(input.qty ?? 1));
          resolvedQty = saleQty;
          let unitCost =
            input.unitPrice != null && Number.isFinite(input.unitPrice)
              ? Math.max(0, Math.round(input.unitPrice))
              : resolvedNominal;

          if (resolvedUsageContext && resolvedUsageContext.startsWith('equipment_tx:')) {
            const sourceTxId = Number(resolvedUsageContext.slice('equipment_tx:'.length));
            const [sourceTx] = await txDb
              .select()
              .from(transactions)
              .where(
                and(
                  eq(transactions.id, sourceTxId),
                  eq(transactions.userId, userId),
                  eq(transactions.slotId, activeSlotId),
                  eq(transactions.type, 'pembelian_peralatan')
                )
              );
            if (!sourceTx) {
              throw new Error('EQUIPMENT_SOURCE_NOT_FOUND');
            }
            const priorDisposals = await txDb
              .select()
              .from(transactions)
              .where(
                and(
                  eq(transactions.userId, userId),
                  eq(transactions.slotId, activeSlotId),
                  eq(transactions.type, 'penjualan_peralatan'),
                  eq(transactions.usageContext, resolvedUsageContext)
                )
              );
            const sourceTotalQty = Math.max(1, Math.round(sourceTx.qty ?? 1));
            const soldQty = priorDisposals.reduce(
              (s, t) => s + Math.max(1, Math.round(t.qty ?? 1)),
              0
            );
            if (soldQty + saleQty > sourceTotalQty) {
              throw new Error('EQUIPMENT_DISPOSAL_EXCEEDS_QTY');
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

        await txDb.insert(transactions).values({
          userId,
          slotId: activeSlotId,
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

        // Optional part usage bundled with Pendapatan Jasa
        if (input.type === 'pendapatan_jasa' && input.usedParts && input.usedParts.length > 0) {
          const existingParts = await txDb
            .select()
            .from(parts)
            .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
          const stockRemaining = new Map<number, number>(existingParts.map((p) => [p.id, p.stock]));

          for (const used of input.usedParts) {
            const usedQty = Math.max(1, Math.round(used.qty || 1));
            const part =
              (used.partId ? existingParts.find((p) => p.id === used.partId) : undefined) ||
              existingParts.find(
                (p) => p.name.trim().toLowerCase() === (used.partName || '').trim().toLowerCase()
              );
            if (!part) {
              throw new Error('PART_NOT_FOUND');
            }
            const available = stockRemaining.get(part.id) ?? 0;
            if (available < usedQty) {
              throw new Error('INSUFFICIENT_STOCK');
            }
            stockRemaining.set(part.id, available - usedQty);

            await txDb
              .update(parts)
              .set({ stock: available - usedQty, updatedAt: new Date() })
              .where(
                and(
                  eq(parts.id, part.id),
                  eq(parts.userId, userId),
                  eq(parts.slotId, activeSlotId)
                )
              );

            await txDb.insert(transactions).values({
              userId,
              slotId: activeSlotId,
              date: input.date,
              type: 'pemakaian_part',
              description: `${input.description} · Pakai ${part.name} (${usedQty}x)`,
              category: part.category,
              nominal: usedQty * part.buyPrice,
              partId: part.id,
              partName: part.name,
              partCategory: part.category,
              qty: usedQty,
              unitPrice: part.buyPrice,
              usageContext: used.usageContext || 'servis',
              orderId: input.orderId ?? null,
              isPaid: true,
              notes: input.notes ?? null,
            });
          }
        }
      }

      if (input.removeNeedsBatchId) {
        await txDb
          .delete(needsItems)
          .where(
            and(
              eq(needsItems.userId, userId),
              eq(needsItems.slotId, activeSlotId),
              eq(needsItems.batchId, input.removeNeedsBatchId)
            )
          );
      }
      if (input.removeNeedsIds && input.removeNeedsIds.length > 0) {
        await txDb
          .delete(needsItems)
          .where(
            and(
              eq(needsItems.userId, userId),
              eq(needsItems.slotId, activeSlotId),
              inArray(needsItems.id, input.removeNeedsIds)
            )
          );
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    if (error?.message === 'PART_NOT_FOUND') {
      throw new Error('Part tidak ditemukan di Master Part.');
    }
    if (error?.message === 'INSUFFICIENT_STOCK') {
      throw new Error('Stok part di Persediaan tidak mencukupi.');
    }
    if (error?.message === 'USED_PC_NOT_FOUND') {
      throw new Error('Unit PC bekas tidak ditemukan.');
    }
    if (error?.message === 'USED_PC_NOT_IN_REPAIR') {
      throw new Error(
        'Ubah status PC bekas ke Dalam Perbaikan terlebih dahulu sebelum memasang part.'
      );
    }
    if (error?.message === 'USED_PC_ALREADY_SOLD') {
      throw new Error('Unit PC bekas tersebut sudah terjual.');
    }
    if (error?.message === 'EQUIPMENT_SOURCE_NOT_FOUND') {
      throw new Error('Aset peralatan sumber tidak ditemukan.');
    }
    if (error?.message === 'EQUIPMENT_DISPOSAL_EXCEEDS_QTY') {
      throw new Error('Jumlah unit peralatan yang dilepas melebihi sisa unit aktif.');
    }
    if (error?.message === 'INVALID_EQUIPMENT_SALE_NOMINAL') {
      throw new Error('Nilai penjualan atau pelepasan peralatan tidak valid.');
    }
    console.error('Failed to create transaction:', error);
    throw new Error('Gagal mencatat transaksi.', { cause: error });
  }
}

export async function updateTransactionForUser(
  userId: number,
  txId: number,
  patch: Partial<CreateTransactionInput>,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [existing] = await txDb
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.id, txId),
            eq(transactions.userId, userId),
            eq(transactions.slotId, activeSlotId)
          )
        );

      if (!existing) return;

      let nextNominal = patch.nominal !== undefined ? Math.round(patch.nominal) : existing.nominal;
      const nextQty =
        patch.qty !== undefined && patch.qty !== null
          ? Math.max(1, Math.round(Number(patch.qty) || 1))
          : existing.qty;
      const nextUnitPrice =
        patch.unitPrice !== undefined ? patch.unitPrice : existing.unitPrice;

      if (
        (existing.type === 'pembelian_part' || existing.type === 'pemakaian_part') &&
        nextQty != null &&
        nextUnitPrice != null
      ) {
        nextNominal = Math.abs(nextQty) * nextUnitPrice;
      }

      await txDb
        .update(transactions)
        .set({
          date: patch.date ?? existing.date,
          description: patch.description ?? existing.description,
          category: patch.category ?? existing.category,
          nominal: nextNominal,
          qty: nextQty,
          unitPrice: nextUnitPrice,
          isPaid: patch.isPaid ?? existing.isPaid,
          paidDate: patch.paidDate !== undefined ? patch.paidDate : existing.paidDate,
          notes: patch.notes !== undefined ? patch.notes : existing.notes,
        })
        .where(
          and(
            eq(transactions.id, txId),
            eq(transactions.userId, userId),
            eq(transactions.slotId, activeSlotId)
          )
        );

      if (existing.partId) {
        const [part] = await txDb
          .select()
          .from(parts)
          .where(
            and(
              eq(parts.id, existing.partId),
              eq(parts.userId, userId),
              eq(parts.slotId, activeSlotId)
            )
          );

        if (part) {
          const allTxs = await txDb
            .select()
            .from(transactions)
            .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)));
          const recomputedStock = recomputePartStockFromTransactions(
            part.id,
            part.name,
            allTxs.map(toTransactionRecord)
          );
          await txDb
            .update(parts)
            .set({ stock: recomputedStock, updatedAt: new Date() })
            .where(
              and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId))
            );
        }
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to update transaction:', error);
    throw new Error('Gagal memperbarui transaksi.', { cause: error });
  }
}

export async function deleteTransactionForUser(
  userId: number,
  txId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [existing] = await txDb
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.id, txId),
            eq(transactions.userId, userId),
            eq(transactions.slotId, activeSlotId)
          )
        );

      if (!existing) return;

      if (existing.type === 'pembelian_peralatan') {
        const linkedDisposals = await txDb
          .select({ id: transactions.id })
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              eq(transactions.slotId, activeSlotId),
              eq(transactions.type, 'penjualan_peralatan'),
              eq(transactions.usageContext, `equipment_tx:${txId}`)
            )
          );
        if (linkedDisposals.length > 0) {
          throw new Error('EQUIPMENT_HAS_DISPOSALS');
        }
      } else if (existing.type === 'pembelian_pc_bekas' && existing.usedPcId) {
        const [pcRow] = await txDb
          .select()
          .from(usedPcs)
          .where(
            and(
              eq(usedPcs.id, existing.usedPcId),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );
        if (pcRow?.status === 'sold' || pcRow?.status === 'listed') {
          throw new Error('USED_PC_SOLD_CANNOT_DELETE_PURCHASE');
        }
        await txDb
          .delete(needsItems)
          .where(
            and(
              eq(needsItems.userId, userId),
              eq(needsItems.slotId, activeSlotId),
              eq(needsItems.usedPcId, existing.usedPcId)
            )
          );
        await txDb
          .delete(usedPcs)
          .where(
            and(
              eq(usedPcs.id, existing.usedPcId),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );
      }

      await txDb
        .update(shopListings)
        .set({
          status: 'listed',
          saleDate: null,
          saleTxId: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(shopListings.saleTxId, txId),
            eq(shopListings.userId, userId),
            eq(shopListings.slotId, activeSlotId)
          )
        );

      await txDb
        .delete(transactions)
        .where(
          and(
            eq(transactions.id, txId),
            eq(transactions.userId, userId),
            eq(transactions.slotId, activeSlotId)
          )
        );

      if (existing.type === 'penjualan_pc_bekas' && existing.usedPcId) {
        const linkedListings = await txDb
          .select()
          .from(shopListings)
          .where(
            and(
              eq(shopListings.userId, userId),
              eq(shopListings.slotId, activeSlotId),
              eq(shopListings.usedPcId, existing.usedPcId),
              eq(shopListings.status, 'listed')
            )
          );
        await txDb
          .update(usedPcs)
          .set({
            status: linkedListings.length > 0 ? 'listed' : 'ready',
            saleDate: null,
            salePrice: null,
            saleTxId: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(usedPcs.id, existing.usedPcId),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );
      } else if (existing.type === 'pemakaian_part' && existing.usedPcId) {
        const [pcRow] = await txDb
          .select()
          .from(usedPcs)
          .where(
            and(
              eq(usedPcs.id, existing.usedPcId),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );
        if (pcRow) {
          await txDb
            .update(usedPcs)
            .set({
              repairPartsCost: Math.max(0, pcRow.repairPartsCost - existing.nominal),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(usedPcs.id, existing.usedPcId),
                eq(usedPcs.userId, userId),
                eq(usedPcs.slotId, activeSlotId)
              )
            );
        }
      } else if (existing.type === 'pendapatan_jasa' && existing.orderId) {
        await txDb
          .update(serviceOrders)
          .set({
            status: 'in_progress',
            completedDate: null,
            serviceFee: null,
            transactionId: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(serviceOrders.id, existing.orderId),
              eq(serviceOrders.userId, userId),
              eq(serviceOrders.slotId, activeSlotId)
            )
          );
      }

      if (existing.partId) {
        const [part] = await txDb
          .select()
          .from(parts)
          .where(
            and(
              eq(parts.id, existing.partId),
              eq(parts.userId, userId),
              eq(parts.slotId, activeSlotId)
            )
          );
        if (part) {
          const allTxs = await txDb
            .select()
            .from(transactions)
            .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)));
          const recomputedStock = recomputePartStockFromTransactions(
            part.id,
            part.name,
            allTxs.map(toTransactionRecord)
          );
          await txDb
            .update(parts)
            .set({ stock: recomputedStock, updatedAt: new Date() })
            .where(
              and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId))
            );
        }
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    if (error?.message === 'USED_PC_SOLD_CANNOT_DELETE_PURCHASE') {
      throw new Error('Hapus transaksi penjualan PC bekas ini terlebih dahulu.');
    }
    if (error?.message === 'EQUIPMENT_HAS_DISPOSALS') {
      throw new Error('Hapus transaksi penjualan atau pelepasan peralatan terkait terlebih dahulu.');
    }
    console.error('Failed to delete transaction:', error);
    throw new Error('Gagal menghapus transaksi.', { cause: error });
  }
}

export async function updateUsedPcForUser(
  userId: number,
  usedPcId: number,
  patch: {
    status?: 'pending' | 'in_repair' | 'ready' | 'listed';
    name?: string;
    damageNotes?: string | null;
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .update(usedPcs)
      .set({
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.damageNotes !== undefined ? { damageNotes: patch.damageNotes?.trim() || null } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(usedPcs.id, usedPcId),
          eq(usedPcs.userId, userId),
          eq(usedPcs.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to update used PC:', error);
    throw new Error('Gagal memperbarui data PC bekas.', { cause: error });
  }
}

export async function upsertPartForUser(
  userId: number,
  input: { id?: number; name: string; category: string; buyPrice: number },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const cleanName = input.name.trim();
      if (!cleanName) {
        throw new Error('PART_NAME_REQUIRED');
      }
      const cleanLower = cleanName.toLowerCase();
      const buyPrice = Math.max(0, Math.round(input.buyPrice));
      const allSlotParts = await txDb
        .select()
        .from(parts)
        .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));

      if (input.id) {
        const existing = allSlotParts.find((p) => p.id === input.id);
        if (existing) {
          const duplicate = allSlotParts.find(
            (p) => p.id !== existing.id && p.name.trim().toLowerCase() === cleanLower
          );
          if (duplicate) {
            throw new Error('DUPLICATE_PART_NAME');
          }

          const oldLower = existing.name.trim().toLowerCase();
          const nameChanged = existing.name !== cleanName;

          if (existing.stock > 0 && existing.buyPrice !== buyPrice) {
            const [slotSettings] = await txDb
              .select({ currentDate: workshopSettings.currentDate })
              .from(workshopSettings)
              .where(
                and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId))
              );
            const activeDate = slotSettings?.currentDate || DEFAULT_START_DATE_ISO;
            const diff = existing.stock * (buyPrice - existing.buyPrice);
            await txDb.insert(transactions).values({
              userId,
              slotId: activeSlotId,
              date: activeDate,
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

          await txDb
            .update(parts)
            .set({
              name: cleanName,
              category: input.category,
              buyPrice,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(parts.id, existing.id),
                eq(parts.userId, userId),
                eq(parts.slotId, activeSlotId)
              )
            );

          if (nameChanged) {
            const slotTxs = await txDb
              .select()
              .from(transactions)
              .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)));
            for (const tx of slotTxs) {
              const matches =
                tx.partId === existing.id ||
                (tx.partId == null &&
                  tx.usageContext !== 'jual_manual' &&
                  tx.partName?.trim().toLowerCase() === oldLower);
              if (matches) {
                await txDb
                  .update(transactions)
                  .set({ partName: cleanName })
                  .where(eq(transactions.id, tx.id));
              }
            }

            const slotNeeds = await txDb
              .select()
              .from(needsItems)
              .where(and(eq(needsItems.userId, userId), eq(needsItems.slotId, activeSlotId)));
            for (const n of slotNeeds) {
              if (n.partName.trim().toLowerCase() === oldLower) {
                await txDb
                  .update(needsItems)
                  .set({ partName: cleanName })
                  .where(eq(needsItems.id, n.id));
              }
            }

            const slotCart = await txDb
              .select()
              .from(cartItems)
              .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)));
            for (const c of slotCart) {
              if (c.partId === existing.id || c.partName.trim().toLowerCase() === oldLower) {
                await txDb
                  .update(cartItems)
                  .set({ partName: cleanName })
                  .where(eq(cartItems.id, c.id));
              }
            }

            const slotRecipes = await txDb
              .select()
              .from(buildRecipes)
              .where(and(eq(buildRecipes.userId, userId), eq(buildRecipes.slotId, activeSlotId)));
            for (const r of slotRecipes) {
              const hasMatch = r.itemsJson.some(
                (it) => it.partName.trim().toLowerCase() === oldLower
              );
              if (hasMatch) {
                await txDb
                  .update(buildRecipes)
                  .set({
                    itemsJson: r.itemsJson.map((it) =>
                      it.partName.trim().toLowerCase() === oldLower
                        ? { ...it, partName: cleanName }
                        : it
                    ),
                  })
                  .where(eq(buildRecipes.id, r.id));
              }
            }

            const slotDeliveries = await txDb
              .select()
              .from(pendingDeliveries)
              .where(
                and(
                  eq(pendingDeliveries.userId, userId),
                  eq(pendingDeliveries.slotId, activeSlotId)
                )
              );
            for (const d of slotDeliveries) {
              const hasMatch = d.itemsJson.some(
                (it) =>
                  it.partId === existing.id || it.partName.trim().toLowerCase() === oldLower
              );
              if (hasMatch) {
                await txDb
                  .update(pendingDeliveries)
                  .set({
                    itemsJson: d.itemsJson.map((it) =>
                      it.partId === existing.id || it.partName.trim().toLowerCase() === oldLower
                        ? { ...it, partName: cleanName }
                        : it
                    ),
                  })
                  .where(eq(pendingDeliveries.id, d.id));
              }
            }
          }

          return;
        }
      }

      const duplicateCreate = allSlotParts.find((p) => p.name.trim().toLowerCase() === cleanLower);
      if (duplicateCreate) {
        throw new Error('DUPLICATE_PART_NAME');
      }

      await txDb.insert(parts).values({
        userId,
        slotId: activeSlotId,
        name: cleanName,
        category: input.category,
        buyPrice,
        stock: 0,
      });
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    if (error?.message === 'PART_NAME_REQUIRED') {
      throw new Error('Nama part wajib diisi.');
    }
    if (error?.message === 'DUPLICATE_PART_NAME') {
      throw new Error('Nama part tersebut sudah ada di Master Part.');
    }
    console.error('Failed to save master part:', error);
    throw new Error('Gagal menyimpan Master Part.', { cause: error });
  }
}

export async function adjustPartStockForUser(
  userId: number,
  partId: number,
  newStock: number,
  reason: string,
  date: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [part] = await txDb
        .select()
        .from(parts)
        .where(
          and(eq(parts.id, partId), eq(parts.userId, userId), eq(parts.slotId, activeSlotId))
        );
      if (!part) throw new Error('Part tidak ditemukan.');

      const target = Math.max(0, Math.round(newStock));
      const deltaQty = target - part.stock;
      if (deltaQty === 0) return;

      await txDb
        .update(parts)
        .set({ stock: target, updatedAt: new Date() })
        .where(
          and(eq(parts.id, partId), eq(parts.userId, userId), eq(parts.slotId, activeSlotId))
        );

      await txDb.insert(transactions).values({
        userId,
        slotId: activeSlotId,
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
      });
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to adjust stock:', error);
    throw new Error('Gagal melakukan koreksi stok.', { cause: error });
  }
}

export async function addNeedsItemForUser(
  userId: number,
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
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const resolvedJobType =
      item.jobType || (item.recipeName ? 'rakit' : item.usedPcId ? 'rekondisi' : 'servis');
    let resolvedLabel = item.customerLabel?.trim() || item.recipeName || null;
    if (!resolvedLabel && item.orderId) {
      const [ord] = await db
        .select()
        .from(serviceOrders)
        .where(
          and(
            eq(serviceOrders.id, item.orderId),
            eq(serviceOrders.userId, userId),
            eq(serviceOrders.slotId, activeSlotId)
          )
        );
      if (ord) resolvedLabel = ord.customerName;
    }

    await db.insert(needsItems).values({
      userId,
      slotId: activeSlotId,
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
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to add needs item:', error);
    throw new Error('Gagal menambahkan daftar kebutuhan part.', { cause: error });
  }
}

export async function updateNeedsItemMetaForUser(
  userId: number,
  needsId: number,
  patch: {
    jobType?: 'servis' | 'rakit' | 'rekondisi';
    customerLabel?: string | null;
    usedPcId?: number | null;
    orderId?: number | null;
    qty?: number;
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [existing] = await db
      .select()
      .from(needsItems)
      .where(
        and(
          eq(needsItems.id, needsId),
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId)
        )
      );
    let resolvedLabel = patch.customerLabel !== undefined ? patch.customerLabel?.trim() || null : undefined;
    if (patch.orderId !== undefined && patch.orderId !== null && !resolvedLabel) {
      const [ord] = await db
        .select()
        .from(serviceOrders)
        .where(
          and(
            eq(serviceOrders.id, patch.orderId),
            eq(serviceOrders.userId, userId),
            eq(serviceOrders.slotId, activeSlotId)
          )
        );
      if (ord) resolvedLabel = ord.customerName;
    }

    const nextQty =
      patch.qty !== undefined && Number.isFinite(patch.qty) && existing?.status !== 'completed'
        ? Math.max(1, Math.round(patch.qty))
        : undefined;

    await db
      .update(needsItems)
      .set({
        ...(patch.jobType !== undefined ? { jobType: patch.jobType } : {}),
        ...(resolvedLabel !== undefined ? { customerLabel: resolvedLabel } : {}),
        ...(patch.usedPcId !== undefined ? { usedPcId: patch.usedPcId } : {}),
        ...(patch.orderId !== undefined ? { orderId: patch.orderId } : {}),
        ...(nextQty !== undefined ? { qty: nextQty } : {}),
      })
      .where(
        and(
          eq(needsItems.id, needsId),
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to update needs item metadata:', error);
    throw new Error('Gagal memperbarui pelanggan kebutuhan part.', { cause: error });
  }
}

export async function fulfillNeedsItemForUser(
  userId: number,
  needsId: number,
  decision: 'use_stock' | 'buy',
  buyPrice: number | undefined,
  date: string,
  usageContext: 'servis' | 'rakit' | 'rekondisi' = 'servis',
  buyQty?: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [item] = await db
      .select()
      .from(needsItems)
      .where(
        and(
          eq(needsItems.id, needsId),
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId)
        )
      );
    if (!item) throw new Error('Item kebutuhan tidak ditemukan.');

    const label = item.customerLabel || item.recipeName;
    const prefix = label ? `[${label}] ` : '';

    if (decision === 'use_stock') {
      await createTransactionForUser(
        userId,
        {
          date,
          type: 'pemakaian_part',
          description: `${prefix}Pemakaian ${item.partName} (${item.qty}x)`,
          category: item.category,
          nominal: 0,
          partName: item.partName,
          partCategory: item.category,
          qty: item.qty,
          usedPcId: item.usedPcId ?? null,
          usageContext:
            item.jobType === 'rakit' || item.recipeName
              ? 'rakit'
              : item.jobType === 'rekondisi' || item.usedPcId
                ? 'rekondisi'
                : usageContext,
        },
        activeSlotId
      );
    } else {
      const price = Math.max(0, Math.round(buyPrice ?? item.buyPrice ?? 0));
      const qtyToBuy = Math.max(1, Math.round(buyQty ?? item.qty));
      await createTransactionForUser(
        userId,
        {
          date,
          type: 'pembelian_part',
          description: `${prefix}Pembelian ${item.partName} (${qtyToBuy}x)`,
          category: item.category,
          nominal: qtyToBuy * price,
          partName: item.partName,
          partCategory: item.category,
          qty: qtyToBuy,
          unitPrice: price,
        },
        activeSlotId
      );
    }

    await db
      .update(needsItems)
      .set({
        action: decision,
        buyPrice: decision === 'buy' ? Math.round(buyPrice ?? item.buyPrice ?? 0) : item.buyPrice,
        status: decision === 'use_stock' ? 'completed' : 'pending',
      })
      .where(
        and(
          eq(needsItems.id, needsId),
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId)
        )
      );

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to fulfill needs item:', error);
    throw new Error(error?.message || 'Gagal memproses kebutuhan part.', { cause: error });
  }
}

export async function deleteNeedsItemForUser(
  userId: number,
  needsId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .update(cartItems)
      .set({ needsItemId: null })
      .where(
        and(
          eq(cartItems.needsItemId, needsId),
          eq(cartItems.userId, userId),
          eq(cartItems.slotId, activeSlotId)
        )
      );
    await db
      .delete(needsItems)
      .where(
        and(
          eq(needsItems.id, needsId),
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to delete needs item:', error);
    throw new Error('Gagal menghapus item kebutuhan.', { cause: error });
  }
}

export async function saveRecipeForUser(
  userId: number,
  recipe: {
    id?: number;
    name: string;
    description?: string | null;
    defaultMarginPercent: number;
    items: RecipePartItem[];
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    if (recipe.id) {
      await db
        .update(buildRecipes)
        .set({
          name: recipe.name,
          description: recipe.description ?? null,
          defaultMarginPercent: recipe.defaultMarginPercent,
          itemsJson: recipe.items,
        })
        .where(
          and(
            eq(buildRecipes.id, recipe.id),
            eq(buildRecipes.userId, userId),
            eq(buildRecipes.slotId, activeSlotId)
          )
        );
    } else {
      await db.insert(buildRecipes).values({
        userId,
        slotId: activeSlotId,
        name: recipe.name,
        description: recipe.description ?? null,
        defaultMarginPercent: recipe.defaultMarginPercent,
        itemsJson: recipe.items,
      });
    }
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to save recipe:', error);
    throw new Error('Gagal menyimpan resep rakitan.', { cause: error });
  }
}

export async function deleteRecipeForUser(
  userId: number,
  recipeId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .delete(buildRecipes)
      .where(
        and(
          eq(buildRecipes.id, recipeId),
          eq(buildRecipes.userId, userId),
          eq(buildRecipes.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to delete recipe:', error);
    throw new Error('Gagal menghapus resep rakitan.', { cause: error });
  }
}

export async function instantiateRecipeForUser(
  userId: number,
  recipeId: number,
  customerLabel?: string | null,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [recipe] = await db
      .select()
      .from(buildRecipes)
      .where(
        and(
          eq(buildRecipes.id, recipeId),
          eq(buildRecipes.userId, userId),
          eq(buildRecipes.slotId, activeSlotId)
        )
      );
    if (!recipe) throw new Error('Resep tidak ditemukan.');

    const existingParts = await db
      .select()
      .from(parts)
      .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
    const batchId = `build-${recipe.id}-${Date.now()}`;
    const resolvedLabel = customerLabel?.trim() || recipe.name;

    for (const item of recipe.itemsJson) {
      const matched = existingParts.find(
        (p) => p.name.trim().toLowerCase() === item.partName.trim().toLowerCase()
      );
      await db.insert(needsItems).values({
        userId,
        slotId: activeSlotId,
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
      });
    }

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to instantiate recipe:', error);
    throw new Error('Gagal mengirim resep ke Daftar Kebutuhan Part.', { cause: error });
  }
}

export async function duplicateBuildBatchForUser(
  userId: number,
  input: {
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
  },
  requestedSlotId?: number | null
) {
  try {
    const cleanSource = (input.sourceItems || []).filter((it) => it.partName?.trim());
    if (cleanSource.length === 0) {
      throw new Error('EMPTY_SOURCE_ITEMS');
    }
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const existingParts = await db
      .select()
      .from(parts)
      .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
    const baseLabel = input.customerLabel?.trim() || 'Rakitan Salinan';
    const copyCount = Math.min(10, Math.max(1, Math.round(Number(input.copies) || 1)));
    const stamp = Date.now();

    for (let i = 0; i < copyCount; i++) {
      const batchId = `build-copy-${stamp}-${i + 1}`;
      const resolvedLabel = copyCount > 1 ? `${baseLabel} #${i + 1}` : baseLabel;
      for (const item of cleanSource) {
        const cleanName = item.partName.trim();
        const matched = existingParts.find(
          (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
        );
        await db.insert(needsItems).values({
          userId,
          slotId: activeSlotId,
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

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    if (error?.message === 'EMPTY_SOURCE_ITEMS') {
      throw new Error('Rakitan sumber tidak memiliki komponen untuk disalin.', { cause: error });
    }
    console.error('Failed to duplicate build batch:', error);
    throw new Error('Gagal menyalin proyek rakit PC.', { cause: error });
  }
}

export async function cancelBuildBatchForUser(
  userId: number,
  needsIds: number[],
  requestedSlotId?: number | null
) {
  try {
    const cleanIds = Array.from(
      new Set(
        (needsIds || [])
          .map((id) => Math.round(Number(id)))
          .filter((id) => Number.isFinite(id) && id > 0)
      )
    );
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    if (cleanIds.length === 0) {
      return await getWorkshopStateForUser(userId, activeSlotId);
    }

    await db.transaction(async (txDb) => {
      const targetRows = await txDb
        .select()
        .from(needsItems)
        .where(
          and(
            eq(needsItems.userId, userId),
            eq(needsItems.slotId, activeSlotId),
            inArray(needsItems.id, cleanIds)
          )
        );
      if (targetRows.length === 0) return;

      const completedNeeds = targetRows
        .filter((n) => n.status === 'completed')
        .map((n) => ({
          id: n.id,
          batchId: n.batchId,
          recipeId: n.recipeId,
          recipeName: n.recipeName,
          jobType: (n.jobType as 'servis' | 'rakit' | 'rekondisi' | null) || 'rakit',
          customerLabel: n.customerLabel,
          usedPcId: n.usedPcId,
          orderId: n.orderId,
          category: n.category,
          partName: n.partName,
          qty: n.qty,
          buyPrice: n.buyPrice,
          action: n.action as 'pending' | 'use_stock' | 'buy',
          status: n.status as 'pending' | 'completed',
        }));

      const allTxRows = await txDb
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)))
        .orderBy(desc(transactions.id));

      const matchedTxIds = findMatchingBuildUsageTransactionIds(
        completedNeeds,
        allTxRows.map(toTransactionRecord)
      );
      const matchedTxIdSet = new Set(matchedTxIds);
      const removedTxRows = allTxRows.filter((r) => matchedTxIdSet.has(r.id));

      if (matchedTxIds.length > 0) {
        await txDb
          .delete(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              eq(transactions.slotId, activeSlotId),
              inArray(transactions.id, matchedTxIds)
            )
          );
      }

      await txDb
        .update(cartItems)
        .set({ needsItemId: null })
        .where(
          and(
            eq(cartItems.userId, userId),
            eq(cartItems.slotId, activeSlotId),
            inArray(cartItems.needsItemId, cleanIds)
          )
        );

      await txDb
        .delete(needsItems)
        .where(
          and(
            eq(needsItems.userId, userId),
            eq(needsItems.slotId, activeSlotId),
            inArray(needsItems.id, cleanIds)
          )
        );

      const affectedPartIds = new Set<number>();
      const affectedPartNames = new Set<string>();
      for (const tx of removedTxRows) {
        if (tx.partId != null) affectedPartIds.add(tx.partId);
        if (tx.partName) affectedPartNames.add(tx.partName.trim().toLowerCase());
      }
      for (const need of completedNeeds) {
        if (need.partName) affectedPartNames.add(need.partName.trim().toLowerCase());
      }

      if (affectedPartIds.size > 0 || affectedPartNames.size > 0) {
        const remainingTxs = allTxRows
          .filter((r) => !matchedTxIdSet.has(r.id))
          .map(toTransactionRecord);
        const allParts = await txDb
          .select()
          .from(parts)
          .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        for (const part of allParts) {
          const isAffected =
            affectedPartIds.has(part.id) ||
            affectedPartNames.has(part.name.trim().toLowerCase());
          if (!isAffected) continue;
          const recomputed = recomputePartStockFromTransactions(part.id, part.name, remainingTxs);
          await txDb
            .update(parts)
            .set({ stock: recomputed, updatedAt: new Date() })
            .where(
              and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId))
            );
        }
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to cancel build batch:', error);
    throw new Error('Gagal membatalkan proyek rakit PC.', { cause: error });
  }
}

export async function saveChartForUser(
  userId: number,
  chart: { id?: number; title: string; config: ChartConfigData; isPinned?: boolean },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    if (chart.id) {
      await db
        .update(savedCharts)
        .set({
          title: chart.title,
          configJson: chart.config,
          ...(chart.isPinned !== undefined ? { isPinned: chart.isPinned } : {}),
        })
        .where(
          and(
            eq(savedCharts.id, chart.id),
            eq(savedCharts.userId, userId),
            eq(savedCharts.slotId, activeSlotId)
          )
        );
    } else {
      const existing = await db
        .select()
        .from(savedCharts)
        .where(and(eq(savedCharts.userId, userId), eq(savedCharts.slotId, activeSlotId)));
      await db.insert(savedCharts).values({
        userId,
        slotId: activeSlotId,
        title: chart.title,
        configJson: chart.config,
        isPinned: chart.isPinned ?? false,
        pinOrder: existing.length + 1,
      });
    }
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to save chart:', error);
    throw new Error('Gagal menyimpan grafik.', { cause: error });
  }
}

export async function deleteChartForUser(
  userId: number,
  chartId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .delete(savedCharts)
      .where(
        and(
          eq(savedCharts.id, chartId),
          eq(savedCharts.userId, userId),
          eq(savedCharts.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to delete chart:', error);
    throw new Error('Gagal menghapus grafik.', { cause: error });
  }
}

export async function updateChartOrderOrPinForUser(
  userId: number,
  updates: Array<{ id: number; isPinned?: boolean; pinOrder?: number }>,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      for (const u of updates) {
        await txDb
          .update(savedCharts)
          .set({
            ...(u.isPinned !== undefined ? { isPinned: u.isPinned } : {}),
            ...(u.pinOrder !== undefined ? { pinOrder: u.pinOrder } : {}),
          })
          .where(
            and(
              eq(savedCharts.id, u.id),
              eq(savedCharts.userId, userId),
              eq(savedCharts.slotId, activeSlotId)
            )
          );
      }
    });
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to update chart pin/order:', error);
    throw new Error('Gagal memperbarui urutan grafik.', { cause: error });
  }
}

async function executePartPurchaseInTx(
  txDb: any,
  userId: number,
  activeSlotId: number,
  params: {
    date: string;
    partId?: number | null;
    partName: string;
    partCategory: string;
    qty: number;
    unitPrice: number;
    description: string;
    notes?: string | null;
    needsItemId?: number | null;
  }
) {
  const qty = Math.max(1, Math.round(params.qty || 1));
  const unitPrice = Math.max(0, Math.round(params.unitPrice));
  const partName = params.partName.trim();
  const partCategory = params.partCategory || 'CPU';

  const existingParts = await txDb
    .select()
    .from(parts)
    .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));

  let part =
    (params.partId ? existingParts.find((p: any) => p.id === params.partId) : undefined) ||
    existingParts.find((p: any) => p.name.trim().toLowerCase() === partName.toLowerCase());

  if (!part) {
    [part] = await txDb
      .insert(parts)
      .values({
        userId,
        slotId: activeSlotId,
        name: partName,
        category: partCategory,
        buyPrice: unitPrice,
        stock: qty,
      })
      .returning();
  } else {
    if (part.stock > 0 && part.buyPrice !== unitPrice) {
      const diff = part.stock * (unitPrice - part.buyPrice);
      await txDb.insert(transactions).values({
        userId,
        slotId: activeSlotId,
        date: params.date,
        type: 'koreksi_harga',
        description: `Revaluasi harga beli ${part.name} (${part.buyPrice} -> ${unitPrice})`,
        category: part.category,
        nominal: diff,
        partId: part.id,
        partName: part.name,
        partCategory: part.category,
        qty: part.stock,
        unitPrice: unitPrice - part.buyPrice,
        usageContext: 'koreksi',
        isPaid: true,
      });
    }
    await txDb
      .update(parts)
      .set({
        buyPrice: unitPrice,
        stock: part.stock + qty,
        updatedAt: new Date(),
      })
      .where(and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
  }

  await txDb.insert(transactions).values({
    userId,
    slotId: activeSlotId,
    date: params.date,
    type: 'pembelian_part',
    description: params.description,
    category: part.category,
    nominal: qty * unitPrice,
    partId: part.id,
    partName: part.name,
    partCategory: part.category,
    qty,
    unitPrice,
    isPaid: true,
    notes: params.notes ?? null,
  });

  if (params.needsItemId != null) {
    await txDb
      .update(needsItems)
      .set({
        action: 'buy',
        buyPrice: unitPrice,
      })
      .where(
        and(
          eq(needsItems.id, params.needsItemId),
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId)
        )
      );
  }
}

async function settleDueDeliveriesInTx(
  txDb: any,
  userId: number,
  activeSlotId: number,
  upToDate: string
) {
  const inTransit = await txDb
    .select()
    .from(pendingDeliveries)
    .where(
      and(
        eq(pendingDeliveries.userId, userId),
        eq(pendingDeliveries.slotId, activeSlotId),
        eq(pendingDeliveries.status, 'in_transit')
      )
    )
    .orderBy(asc(pendingDeliveries.arrivalDate), asc(pendingDeliveries.id));

  const due = inTransit.filter((d: any) => d.arrivalDate <= upToDate);
  for (const delivery of due) {
    const items = Array.isArray(delivery.itemsJson)
      ? (delivery.itemsJson as PendingDeliveryItemData[])
      : [];
    for (const item of items) {
      const prefix = item.customerLabel ? `[${item.customerLabel}] ` : '';
      if (isEquipmentCartItem(item)) {
        const isCustomCable = getPartStoreType(item.category) === 'custom_cables';
        await txDb.insert(transactions).values({
          userId,
          slotId: activeSlotId,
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
        await executePartPurchaseInTx(txDb, userId, activeSlotId, {
          date: delivery.arrivalDate,
          partId: item.partId ?? null,
          partName: item.partName,
          partCategory: item.category,
          qty: item.qty,
          unitPrice: item.unitPrice,
          description: `${prefix}Pembelian Next Day: ${item.partName} (${item.qty}x)`,
          notes: `Tiba via Next Day Delivery (Order ${delivery.orderDate})`,
          needsItemId: item.needsItemId ?? null,
        });
      }
    }
    await txDb
      .update(pendingDeliveries)
      .set({ status: 'delivered' })
      .where(
        and(
          eq(pendingDeliveries.id, delivery.id),
          eq(pendingDeliveries.userId, userId),
          eq(pendingDeliveries.slotId, activeSlotId)
        )
      );
  }
}

export async function addToCartForUser(
  userId: number,
  input: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
    needsItemId?: number | null;
    customerLabel?: string | null;
    purchaseTarget?: CartPurchaseTarget;
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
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

    await db.transaction(async (txDb) => {
      const existingParts =
        purchaseTarget === 'equipment'
          ? []
          : await txDb
              .select()
              .from(parts)
              .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
      const matchedMaster =
        purchaseTarget === 'equipment'
          ? undefined
          : (input.partId ? existingParts.find((p) => p.id === input.partId) : undefined) ||
            existingParts.find((p) => p.name.trim().toLowerCase() === cleanName.toLowerCase());

      const existingCart = await txDb
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)));

      const matchedCart = existingCart.find((c) => {
        const existingTarget: CartPurchaseTarget =
          c.purchaseTarget === 'equipment' || getPartStoreType(c.category) === 'custom_cables'
            ? 'equipment'
            : 'inventory';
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

      if (matchedCart) {
        await txDb
          .update(cartItems)
          .set({
            partId:
              purchaseTarget === 'equipment'
                ? null
                : (matchedMaster?.id ?? matchedCart.partId ?? input.partId ?? null),
            partName: matchedMaster?.name ?? cleanName,
            category: input.category || matchedMaster?.category || matchedCart.category,
            qty: matchedCart.qty + qty,
            unitPrice,
            customerLabel: input.customerLabel ?? matchedCart.customerLabel ?? null,
            purchaseTarget,
          })
          .where(eq(cartItems.id, matchedCart.id));
      } else {
        await txDb.insert(cartItems).values({
          userId,
          slotId: activeSlotId,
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
        });
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to add cart item:', error);
    throw new Error(error?.message || 'Gagal menambahkan part ke cart.', { cause: error });
  }
}

export async function updateCartItemForUser(
  userId: number,
  cartId: number,
  patch: { qty?: number; unitPrice?: number },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [existing] = await db
      .select()
      .from(cartItems)
      .where(
        and(
          eq(cartItems.id, cartId),
          eq(cartItems.userId, userId),
          eq(cartItems.slotId, activeSlotId)
        )
      );
    if (!existing) throw new Error('Item cart tidak ditemukan.');
    const nextQty = patch.qty !== undefined ? Math.max(1, Math.round(patch.qty)) : existing.qty;
    const nextPrice =
      patch.unitPrice !== undefined ? Math.round(patch.unitPrice) : existing.unitPrice;
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      throw new Error('Harga beli satuan harus lebih besar dari 0.');
    }

    await db
      .update(cartItems)
      .set({ qty: nextQty, unitPrice: nextPrice })
      .where(eq(cartItems.id, cartId));

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to update cart item:', error);
    throw new Error(error?.message || 'Gagal memperbarui item cart.', { cause: error });
  }
}

export async function removeCartItemForUser(
  userId: number,
  cartId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .delete(cartItems)
      .where(
        and(
          eq(cartItems.id, cartId),
          eq(cartItems.userId, userId),
          eq(cartItems.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to remove cart item:', error);
    throw new Error('Gagal menghapus item dari cart.', { cause: error });
  }
}

export async function clearCartForUser(userId: number, requestedSlotId?: number | null) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)));
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to clear cart:', error);
    throw new Error('Gagal mengosongkan cart.', { cause: error });
  }
}

export async function checkoutCartForUser(
  userId: number,
  deliveryChoice: CartDeliveryChoice,
  overrideDate?: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);

    await db.transaction(async (txDb) => {
      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

      const activeDate = (
        overrideDate ||
        settings?.currentDate ||
        DEFAULT_START_DATE_ISO
      ).slice(0, 10);

      if (isWeekendISO(activeDate)) {
        throw new Error('Sabtu & Minggu bengkel tutup. Maju ke hari Senin terlebih dahulu.');
      }

      const cartRows = await txDb
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)))
        .orderBy(asc(cartItems.id));

      if (cartRows.length === 0) {
        throw new Error('Cart pembelian part masih kosong.');
      }

      for (const item of cartRows) {
        if (item.qty < 1 || !Number.isFinite(item.unitPrice) || item.unitPrice <= 0) {
          throw new Error(`Harga atau jumlah tidak valid untuk "${item.partName}".`);
        }
      }

      const normalizedCart = cartRows.map((c) => ({
        ...c,
        purchaseTarget: (
          c.purchaseTarget === 'equipment' || getPartStoreType(c.category) === 'custom_cables'
            ? 'equipment'
            : 'inventory'
        ) as CartPurchaseTarget,
      }));

      const summary = computeCartCheckoutSummary(normalizedCart, deliveryChoice, 0);
      const storeBatches = [
        {
          storeType: 'standard' as const,
          items: summary.standardItems,
          delivery: summary.standardDelivery,
        },
        {
          storeType: 'watercool' as const,
          items: summary.watercoolItems,
          delivery: summary.watercoolDelivery,
        },
        {
          storeType: 'custom_cables' as const,
          items: summary.customCableItems,
          delivery: summary.customCableDelivery,
        },
      ];
      const arrivalDate = addWorkingDaysISO(activeDate, 1);

      for (const batch of storeBatches) {
        if (batch.items.length === 0) continue;
        const storeLabel = PART_STORE_META[batch.storeType].label;

        if (batch.delivery === 'same_day') {
          for (const item of batch.items) {
            const prefix = item.customerLabel ? `[${item.customerLabel}] ` : '';
            if (isEquipmentCartItem(item)) {
              const isCustomCable = batch.storeType === 'custom_cables';
              await txDb.insert(transactions).values({
                userId,
                slotId: activeSlotId,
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
              await executePartPurchaseInTx(txDb, userId, activeSlotId, {
                date: activeDate,
                partId: item.partId ?? null,
                partName: item.partName,
                partCategory: item.category,
                qty: item.qty,
                unitPrice: item.unitPrice,
                description: `${prefix}Pembelian Same Day (${storeLabel}): ${item.partName} (${item.qty}x)`,
                notes: `Same Day Delivery · ${storeLabel}`,
                needsItemId: item.needsItemId ?? null,
              });
            }
          }

          await txDb.insert(transactions).values({
            userId,
            slotId: activeSlotId,
            date: activeDate,
            type: 'biaya_ongkir',
            description: `Ongkos Kirim Same Day - ${storeLabel} (${batch.items.length} item)`,
            category: 'Operasional',
            nominal: SAME_DAY_SHIPPING_FEE,
            isPaid: true,
            notes: `Ongkir Same Day · ${storeLabel}`,
          });
        } else {
          const itemsPayload: PendingDeliveryItemData[] = batch.items.map((c) => ({
            partId: isEquipmentCartItem(c) ? null : (c.partId ?? null),
            partName: c.partName,
            category: c.category,
            qty: c.qty,
            unitPrice: c.unitPrice,
            needsItemId: isEquipmentCartItem(c) ? null : (c.needsItemId ?? null),
            customerLabel: c.customerLabel ?? null,
            purchaseTarget: isEquipmentCartItem(c) ? 'equipment' : 'inventory',
          }));

          await txDb.insert(pendingDeliveries).values({
            userId,
            slotId: activeSlotId,
            orderDate: activeDate,
            arrivalDate,
            deliveryType: 'next_day',
            shippingFee: 0,
            status: 'in_transit',
            itemsJson: itemsPayload,
          });
        }
      }

      await txDb
        .delete(cartItems)
        .where(and(eq(cartItems.userId, userId), eq(cartItems.slotId, activeSlotId)));
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to checkout cart:', error);
    throw new Error(error?.message || 'Gagal menyelesaikan pembelian cart.', { cause: error });
  }
}

export async function cancelPendingDeliveryForUser(
  userId: number,
  deliveryId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [existing] = await db
      .select()
      .from(pendingDeliveries)
      .where(
        and(
          eq(pendingDeliveries.id, deliveryId),
          eq(pendingDeliveries.userId, userId),
          eq(pendingDeliveries.slotId, activeSlotId)
        )
      );
    if (!existing) return await getWorkshopStateForUser(userId, activeSlotId);
    if (existing.status !== 'in_transit') {
      throw new Error('Pengiriman yang sudah tiba tidak dapat dibatalkan.');
    }
    await db.delete(pendingDeliveries).where(eq(pendingDeliveries.id, deliveryId));
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to cancel pending delivery:', error);
    throw new Error(error?.message || 'Gagal membatalkan pengiriman.', { cause: error });
  }
}

function toShopListingRecord(row: typeof shopListings.$inferSelect): ShopDisplayPcRecord {
  return {
    id: row.id,
    sourceType: row.sourceType === 'rekondisi' ? 'rekondisi' : 'rakit',
    name: row.name,
    partsSummary: row.partsSummary,
    costBasis: row.costBasis,
    listingPrice: row.listingPrice,
    listedDate: row.listedDate,
    usedPcId: row.usedPcId ?? null,
    status: row.status === 'sold' ? 'sold' : 'listed',
    saleDate: row.saleDate ?? null,
    saleTxId: row.saleTxId ?? null,
    restoreItems: Array.isArray(row.restoreItemsJson) ? row.restoreItemsJson : undefined,
  };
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

async function applyListingCashSaleInTx(
  txDb: any,
  userId: number,
  activeSlotId: number,
  listing: typeof shopListings.$inferSelect,
  saleDate: string,
  overridePrice?: number
) {
  const finalPrice =
    overridePrice !== undefined ? Math.round(overridePrice) : listing.listingPrice;
  if (!Number.isFinite(finalPrice) || finalPrice <= 0) {
    throw new Error('Harga jual komputer harus lebih besar dari 0.');
  }

  const isRakit = listing.sourceType === 'rakit';
  let usedPcRow: typeof usedPcs.$inferSelect | undefined;
  if (!isRakit && listing.usedPcId != null) {
    const [foundPc] = await txDb
      .select()
      .from(usedPcs)
      .where(
        and(
          eq(usedPcs.id, listing.usedPcId),
          eq(usedPcs.userId, userId),
          eq(usedPcs.slotId, activeSlotId)
        )
      );
    usedPcRow = foundPc;
  }

  const [insertedTx] = await txDb
    .insert(transactions)
    .values({
      userId,
      slotId: activeSlotId,
      date: saleDate,
      type: isRakit ? 'penjualan_rakitan' : 'penjualan_pc_bekas',
      description: isRakit
        ? `Penjualan PC Rakitan (Etalase): ${listing.name}`
        : `Penjualan PC Rekondisi (Etalase): ${listing.name}`,
      category: isRakit ? 'Komputer Rakitan' : 'PC Bekas Rekondisi',
      nominal: finalPrice,
      qty: 1,
      unitPrice: isRakit ? listing.costBasis : (usedPcRow?.purchasePrice ?? listing.costBasis),
      usedPcId: !isRakit ? listing.usedPcId ?? null : null,
      isPaid: true,
      paidDate: saleDate,
      notes: `HPP/Modal Unit: ${listing.costBasis} · Pajang ${listing.listedDate}`,
    })
    .returning();

  if (!isRakit && listing.usedPcId != null) {
    await txDb
      .update(usedPcs)
      .set({
        status: 'sold',
        saleDate,
        salePrice: finalPrice,
        saleTxId: insertedTx.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(usedPcs.id, listing.usedPcId),
          eq(usedPcs.userId, userId),
          eq(usedPcs.slotId, activeSlotId)
        )
      );

    await txDb
      .delete(needsItems)
      .where(
        and(
          eq(needsItems.userId, userId),
          eq(needsItems.slotId, activeSlotId),
          eq(needsItems.usedPcId, listing.usedPcId)
        )
      );
  }

  await txDb
    .update(shopListings)
    .set({
      listingPrice: finalPrice,
      status: 'sold',
      saleDate,
      saleTxId: insertedTx.id,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(shopListings.id, listing.id),
        eq(shopListings.userId, userId),
        eq(shopListings.slotId, activeSlotId)
      )
    );
}

export async function listBuildOnShopForUser(
  userId: number,
  input: { needsIds: number[]; name: string; listingPrice: number; listedDate?: string },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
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

    const listingPrice = Math.round(Number(input.listingPrice));
    if (!Number.isFinite(listingPrice) || listingPrice <= 0) {
      throw new Error('Masukkan harga jual etalase yang valid (> 0).');
    }

    await db.transaction(async (txDb) => {
      const targetNeeds = await txDb
        .select()
        .from(needsItems)
        .where(
          and(
            eq(needsItems.userId, userId),
            eq(needsItems.slotId, activeSlotId),
            inArray(needsItems.id, cleanIds)
          )
        );
      if (targetNeeds.length === 0) {
        throw new Error('Proyek rakit PC tidak ditemukan.');
      }
      if (targetNeeds.some((n) => n.status !== 'completed')) {
        throw new Error('Semua part rakitan harus selesai terpasang (Ready To Sell) sebelum dipajang.');
      }

      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const listedDate = (
        input.listedDate ||
        settings?.currentDate ||
        DEFAULT_START_DATE_ISO
      ).slice(0, 10);

      const allTxRows = await txDb
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.slotId, activeSlotId)));
      const normalizedNeeds = targetNeeds.map((n) => ({
        id: n.id,
        batchId: n.batchId,
        recipeId: n.recipeId,
        recipeName: n.recipeName,
        jobType: 'rakit' as const,
        customerLabel: n.customerLabel ?? n.recipeName ?? null,
        usedPcId: n.usedPcId ?? null,
        orderId: n.orderId ?? null,
        category: n.category,
        partName: n.partName,
        qty: n.qty,
        action: n.action as 'pending' | 'use_stock' | 'buy',
        buyPrice: n.buyPrice,
        status: n.status as 'pending' | 'completed',
      }));
      const matchedTxIds = new Set(
        findMatchingBuildUsageTransactionIds(normalizedNeeds, allTxRows.map(toTransactionRecord))
      );

      let costBasis = 0;
      if (matchedTxIds.size > 0) {
        costBasis = allTxRows
          .filter((tx) => matchedTxIds.has(tx.id))
          .reduce((sum, tx) => sum + Math.max(0, tx.nominal), 0);
      }
      if (costBasis <= 0) {
        const existingParts = await txDb
          .select()
          .from(parts)
          .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        costBasis = targetNeeds.reduce((sum, n) => {
          const matchedPart = existingParts.find(
            (p) => p.name.trim().toLowerCase() === n.partName.trim().toLowerCase()
          );
          return sum + Math.max(1, n.qty) * Math.max(0, matchedPart?.buyPrice ?? n.buyPrice ?? 0);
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

      await txDb.insert(shopListings).values({
        userId,
        slotId: activeSlotId,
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
        restoreItemsJson: restoreItems,
      });

      await txDb
        .update(cartItems)
        .set({ needsItemId: null })
        .where(
          and(
            eq(cartItems.userId, userId),
            eq(cartItems.slotId, activeSlotId),
            inArray(cartItems.needsItemId, cleanIds)
          )
        );

      await txDb
        .delete(needsItems)
        .where(
          and(
            eq(needsItems.userId, userId),
            eq(needsItems.slotId, activeSlotId),
            inArray(needsItems.id, cleanIds)
          )
        );
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to list build on shop:', error);
    throw new Error(error?.message || 'Gagal memajang PC rakitan di toko.', { cause: error });
  }
}

export async function listUsedPcOnShopForUser(
  userId: number,
  input: { usedPcId: number; listingPrice: number; listedDate?: string; name?: string },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const listingPrice = Math.round(Number(input.listingPrice));
    if (!Number.isFinite(listingPrice) || listingPrice <= 0) {
      throw new Error('Masukkan harga jual etalase yang valid (> 0).');
    }

    await db.transaction(async (txDb) => {
      const [pcRow] = await txDb
        .select()
        .from(usedPcs)
        .where(
          and(
            eq(usedPcs.id, input.usedPcId),
            eq(usedPcs.userId, userId),
            eq(usedPcs.slotId, activeSlotId)
          )
        );
      if (!pcRow) throw new Error('Unit PC bekas tidak ditemukan.');
      if (pcRow.status !== 'ready') {
        throw new Error('Hanya PC bekas berstatus Siap Jual yang bisa dipajang di toko.');
      }

      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const listedDate = (
        input.listedDate ||
        settings?.currentDate ||
        DEFAULT_START_DATE_ISO
      ).slice(0, 10);

      const resolvedName = input.name?.trim() || pcRow.name;
      const costBasis = pcRow.purchasePrice + pcRow.repairPartsCost;
      const partsSummary = pcRow.damageNotes?.trim()
        ? `Rekondisi: ${pcRow.damageNotes.trim()}`
        : 'Unit PC Bekas Rekondisi Siap Jual';

      await txDb
        .update(usedPcs)
        .set({ name: resolvedName, status: 'listed', updatedAt: new Date() })
        .where(eq(usedPcs.id, pcRow.id));

      await txDb.insert(shopListings).values({
        userId,
        slotId: activeSlotId,
        sourceType: 'rekondisi',
        name: resolvedName,
        partsSummary,
        costBasis,
        listingPrice,
        listedDate,
        usedPcId: pcRow.id,
        status: 'listed',
        saleDate: null,
        saleTxId: null,
      });
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to list used PC on shop:', error);
    throw new Error(error?.message || 'Gagal memajang PC bekas di toko.', { cause: error });
  }
}

export async function updateShopListingPriceForUser(
  userId: number,
  listingId: number,
  listingPrice: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const cleanPrice = Math.round(Number(listingPrice));
    if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) {
      throw new Error('Harga jual etalase harus lebih besar dari 0.');
    }

    const [existing] = await db
      .select()
      .from(shopListings)
      .where(
        and(
          eq(shopListings.id, listingId),
          eq(shopListings.userId, userId),
          eq(shopListings.slotId, activeSlotId)
        )
      );
    if (!existing) throw new Error('Unit pajangan tidak ditemukan.');
    if (existing.status !== 'listed') {
      throw new Error('Harga unit yang sudah terjual tidak dapat diubah di etalase.');
    }

    await db
      .update(shopListings)
      .set({ listingPrice: cleanPrice, updatedAt: new Date() })
      .where(eq(shopListings.id, listingId));

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to update shop listing price:', error);
    throw new Error(error?.message || 'Gagal memperbarui harga jual pajangan.', { cause: error });
  }
}

export async function deleteShopListingForUser(
  userId: number,
  listingId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [existing] = await txDb
        .select()
        .from(shopListings)
        .where(
          and(
            eq(shopListings.id, listingId),
            eq(shopListings.userId, userId),
            eq(shopListings.slotId, activeSlotId)
          )
        );
      if (!existing) return;
      if (existing.status !== 'listed') {
        throw new Error(
          'Unit yang sudah terjual tidak dapat ditarik langsung. Hapus transaksi penjualannya terlebih dahulu.'
        );
      }

      if (existing.sourceType === 'rekondisi' && existing.usedPcId != null) {
        await txDb
          .update(usedPcs)
          .set({ status: 'ready', updatedAt: new Date() })
          .where(
            and(
              eq(usedPcs.id, existing.usedPcId),
              eq(usedPcs.userId, userId),
              eq(usedPcs.slotId, activeSlotId)
            )
          );
      } else if (
        existing.sourceType === 'rakit' &&
        Array.isArray(existing.restoreItemsJson) &&
        existing.restoreItemsJson.length > 0
      ) {
        const batchId = `build-display-${Date.now()}`;
        for (const snap of existing.restoreItemsJson) {
          await txDb.insert(needsItems).values({
            userId,
            slotId: activeSlotId,
            batchId,
            recipeId: snap.recipeId ?? null,
            recipeName: snap.recipeName ?? null,
            jobType: 'rakit',
            customerLabel: snap.customerLabel || existing.name,
            usedPcId: null,
            orderId: null,
            category: snap.category,
            partName: snap.partName,
            qty: Math.max(1, snap.qty),
            buyPrice: snap.buyPrice ?? null,
            action: 'use_stock',
            status: 'completed',
          });
        }
      }

      await txDb.delete(shopListings).where(eq(shopListings.id, listingId));
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to delete shop listing:', error);
    throw new Error(error?.message || 'Gagal menarik unit dari pajangan.', { cause: error });
  }
}

export async function sellShopListingForUser(
  userId: number,
  listingId: number,
  input?: { date?: string; listingPrice?: number },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [existing] = await txDb
        .select()
        .from(shopListings)
        .where(
          and(
            eq(shopListings.id, listingId),
            eq(shopListings.userId, userId),
            eq(shopListings.slotId, activeSlotId)
          )
        );
      if (!existing) throw new Error('Unit pajangan tidak ditemukan.');
      if (existing.status !== 'listed') throw new Error('Unit pajangan tersebut sudah terjual.');

      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const saleDate = (
        input?.date ||
        settings?.currentDate ||
        DEFAULT_START_DATE_ISO
      ).slice(0, 10);

      if (!canSellShopListingOnDate(toShopListingRecord(existing), saleDate)) {
        throw new Error(
          `Komputer "${existing.name}" baru dipajang hari ini. Penjualan tunai baru bisa dicatat mulai hari kerja berikutnya (${formatDateID(getEarliestShopSaleDate(existing.listedDate), true)}).`
        );
      }

      await applyListingCashSaleInTx(txDb, userId, activeSlotId, existing, saleDate, input?.listingPrice);
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to sell shop listing:', error);
    throw new Error(error?.message || 'Gagal mencatat penjualan unit etalase.', { cause: error });
  }
}

export async function sellMultipleShopListingsForUser(
  userId: number,
  items: Array<{ listingId: number; listingPrice?: number }>,
  date?: string,
  requestedSlotId?: number | null
) {
  try {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Pilih minimal satu komputer di etalase untuk dicatat terjual.');
    }
    const uniqueItems: Array<{ listingId: number; listingPrice?: number }> = [];
    const seenIds = new Set<number>();
    for (const entry of items) {
      const id = Math.round(Number(entry?.listingId));
      if (!Number.isFinite(id) || id <= 0 || seenIds.has(id)) continue;
      seenIds.add(id);
      uniqueItems.push({ listingId: id, listingPrice: entry?.listingPrice });
    }
    if (uniqueItems.length === 0) {
      throw new Error('Pilih minimal satu komputer di etalase untuk dicatat terjual.');
    }

    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db.transaction(async (txDb) => {
      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const saleDate = (
        date ||
        settings?.currentDate ||
        DEFAULT_START_DATE_ISO
      ).slice(0, 10);

      const rows = await txDb
        .select()
        .from(shopListings)
        .where(
          and(
            eq(shopListings.userId, userId),
            eq(shopListings.slotId, activeSlotId),
            inArray(
              shopListings.id,
              uniqueItems.map((u) => u.listingId)
            )
          )
        );
      const rowMap = new Map(rows.map((r: any) => [r.id, r]));

      for (const entry of uniqueItems) {
        const existing = rowMap.get(entry.listingId);
        if (!existing) throw new Error(`Unit pajangan #${entry.listingId} tidak ditemukan.`);
        if (existing.status !== 'listed') {
          throw new Error(`Unit pajangan "${existing.name}" sudah terjual sebelumnya.`);
        }
        if (!canSellShopListingOnDate(toShopListingRecord(existing), saleDate)) {
          throw new Error(
            `Komputer "${existing.name}" baru dipajang hari ini. Penjualan tunai baru bisa dicatat mulai hari kerja berikutnya (${formatDateID(getEarliestShopSaleDate(existing.listedDate), true)}).`
          );
        }
      }

      for (const entry of uniqueItems) {
        const existing = rowMap.get(entry.listingId)!;
        await applyListingCashSaleInTx(
          txDb,
          userId,
          activeSlotId,
          existing,
          saleDate,
          entry.listingPrice
        );
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to sell multiple shop listings:', error);
    throw new Error(error?.message || 'Gagal mencatat penjualan unit etalase.', { cause: error });
  }
}

async function processWorkingDayRangeInTx(
  txDb: any,
  userId: number,
  activeSlotId: number,
  prevDate: string,
  targetDate: string
) {
  const stepDates = collectWorkingStepDates(prevDate, targetDate);
  for (const stepDate of stepDates) {
    await settleDueDeliveriesInTx(txDb, userId, activeSlotId, stepDate);
  }
  await settleDueDeliveriesInTx(txDb, userId, activeSlotId, targetDate);
}

export async function advanceDayForUser(
  userId: number,
  workingDays = 1,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);

    await db.transaction(async (txDb) => {
      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

      const current = (settings?.currentDate || DEFAULT_START_DATE_ISO).slice(0, 10);
      const nextDate = addWorkingDaysISO(current, workingDays);

      await txDb
        .update(workshopSettings)
        .set({ currentDate: nextDate, updatedAt: new Date() })
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

      await processWorkingDayRangeInTx(txDb, userId, activeSlotId, current, nextDate);
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to advance day:', error);
    throw new Error(error?.message || 'Gagal memajukan hari.', { cause: error });
  }
}

export async function updateSettingsForUser(
  userId: number,
  patch: Partial<{
    shopName: string;
    currencySymbol: string;
    fastMovingMin: number;
    mediumMovingMin: number;
    movementWindowDays: number;
    currentDate: string;
    serviceCategories: string[];
    serviceTaskPresets: string[];
    onboardingCompleted: boolean;
  }>,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const { serviceCategories, serviceTaskPresets, movementWindowDays, ...rest } = patch;
    const normalizedWindowDays =
      movementWindowDays !== undefined
        ? Math.max(1, Math.min(365, Math.round(Number(movementWindowDays) || 30)))
        : undefined;
    await db.transaction(async (txDb) => {
      const [prevSettings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const prevDate = (prevSettings?.currentDate || DEFAULT_START_DATE_ISO).slice(0, 10);

      await txDb
        .update(workshopSettings)
        .set({
          ...rest,
          ...(normalizedWindowDays !== undefined
            ? { movementWindowDays: normalizedWindowDays }
            : {}),
          ...(serviceCategories !== undefined ? { serviceCategoriesJson: serviceCategories } : {}),
          ...(serviceTaskPresets !== undefined
            ? { serviceTaskPresetsJson: serviceTaskPresets }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      if (patch.currentDate) {
        await processWorkingDayRangeInTx(
          txDb,
          userId,
          activeSlotId,
          prevDate,
          patch.currentDate.slice(0, 10)
        );
      }
    });
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to update settings:', error);
    throw new Error('Gagal menyimpan pengaturan.', { cause: error });
  }
}

export async function addServiceCategoryForUser(
  userId: number,
  name: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const clean = name.trim();
    if (!clean) return await getWorkshopStateForUser(userId, activeSlotId);

    const [settings] = await db
      .select()
      .from(workshopSettings)
      .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

    const current =
      Array.isArray(settings?.serviceCategoriesJson) && settings.serviceCategoriesJson.length > 0
        ? settings.serviceCategoriesJson
        : [...DEFAULT_SERVICE_CATEGORIES];

    if (!current.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      await db
        .update(workshopSettings)
        .set({
          serviceCategoriesJson: [...current, clean],
          updatedAt: new Date(),
        })
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
    }

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error) {
    console.error('Failed to add service category:', error);
    throw new Error('Gagal menambahkan kategori servis.', { cause: error });
  }
}

export async function deleteServiceCategoryForUser(
  userId: number,
  name: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const clean = name.trim();
    if (!clean) return await getWorkshopStateForUser(userId, activeSlotId);

    const [settings] = await db
      .select()
      .from(workshopSettings)
      .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

    const current =
      Array.isArray(settings?.serviceCategoriesJson) && settings.serviceCategoriesJson.length > 0
        ? settings.serviceCategoriesJson
        : [...DEFAULT_SERVICE_CATEGORIES];

    const remaining = current.filter((c) => c.toLowerCase() !== clean.toLowerCase());
    if (remaining.length === 0) {
      throw new Error('Minimal harus tersisa 1 kategori pekerjaan servis.');
    }

    if (remaining.length !== current.length) {
      await db
        .update(workshopSettings)
        .set({
          serviceCategoriesJson: remaining,
          updatedAt: new Date(),
        })
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
    }

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to delete service category:', error);
    throw new Error(error?.message || 'Gagal menghapus kategori servis.', { cause: error });
  }
}

export async function addServiceTaskPresetForUser(
  userId: number,
  label: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const clean = label.trim();
    if (!clean) return await getWorkshopStateForUser(userId, activeSlotId);

    const [settings] = await db
      .select()
      .from(workshopSettings)
      .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

    const current = Array.isArray(settings?.serviceTaskPresetsJson)
      ? settings.serviceTaskPresetsJson
      : [...SERVICE_ORDER_TASK_PRESETS];

    if (!current.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      await db
        .update(workshopSettings)
        .set({
          serviceTaskPresetsJson: [...current, clean],
          updatedAt: new Date(),
        })
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
    }

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to add service task preset:', error);
    throw new Error(error?.message || 'Gagal menambahkan pilihan checklist.', { cause: error });
  }
}

export async function deleteServiceTaskPresetForUser(
  userId: number,
  label: string,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const clean = label.trim();
    if (!clean) return await getWorkshopStateForUser(userId, activeSlotId);

    const [settings] = await db
      .select()
      .from(workshopSettings)
      .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));

    const current = Array.isArray(settings?.serviceTaskPresetsJson)
      ? settings.serviceTaskPresetsJson
      : [...SERVICE_ORDER_TASK_PRESETS];

    const remaining = current.filter((t) => t.toLowerCase() !== clean.toLowerCase());
    if (remaining.length !== current.length) {
      await db
        .update(workshopSettings)
        .set({
          serviceTaskPresetsJson: remaining,
          updatedAt: new Date(),
        })
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
    }

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to delete service task preset:', error);
    throw new Error(error?.message || 'Gagal menghapus pilihan checklist.', { cause: error });
  }
}

export async function createServiceOrderForUser(
  userId: number,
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
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const cleanCustomer = input.customerName.trim();
    const cleanCategory = input.serviceCategory.trim();
    const cleanJob = (input.jobDescription || '').trim();
    if (!cleanCustomer) throw new Error('Nama / email pelanggan wajib diisi.');
    if (!cleanCategory) throw new Error('Kategori pekerjaan servis wajib dipilih.');

    await db.transaction(async (txDb) => {
      const [settings] = await txDb
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const existingCats =
        Array.isArray(settings?.serviceCategoriesJson) &&
        settings.serviceCategoriesJson.length > 0
          ? settings.serviceCategoriesJson
          : [...DEFAULT_SERVICE_CATEGORIES];
      if (!existingCats.some((c) => c.toLowerCase() === cleanCategory.toLowerCase())) {
        await txDb
          .update(workshopSettings)
          .set({
            serviceCategoriesJson: [...existingCats, cleanCategory],
            updatedAt: new Date(),
          })
          .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      }

      const [insertedOrder] = await txDb
        .insert(serviceOrders)
        .values({
          userId,
          slotId: activeSlotId,
          orderDate: input.orderDate,
          deadlineDate: input.deadlineDate?.trim() || null,
          customerName: cleanCustomer,
          serviceCategory: cleanCategory,
          jobDescription: cleanJob,
          status: 'pending',
          notes: input.notes?.trim() || null,
          maxBudget: sanitizeOrderInt(input.maxBudget),
          target3dMark: sanitizeOrderInt(input.target3dMark),
          tasksJson: sanitizeOrderTasks(input.tasks),
        })
        .returning();

      const validInitial = (input.initialNeeds || []).filter((it) => it.partName?.trim());
      if (validInitial.length > 0) {
        const existingParts = await txDb
          .select()
          .from(parts)
          .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        for (const it of validInitial) {
          const pName = it.partName.trim();
          const matched = existingParts.find(
            (p) => p.name.trim().toLowerCase() === pName.toLowerCase()
          );
          await txDb.insert(needsItems).values({
            userId,
            slotId: activeSlotId,
            jobType: 'servis',
            orderId: insertedOrder.id,
            customerLabel: cleanCustomer,
            category: it.category || matched?.category || 'CPU',
            partName: pName,
            qty: Math.max(1, Math.round(it.qty || 1)),
            buyPrice: it.buyPrice ?? matched?.buyPrice ?? null,
            action: 'pending',
            status: 'pending',
          });
        }
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to create service order:', error);
    throw new Error(error?.message || 'Gagal menyimpan order pelanggan.', { cause: error });
  }
}

export async function updateServiceOrderForUser(
  userId: number,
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
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [existing] = await db
      .select()
      .from(serviceOrders)
      .where(
        and(
          eq(serviceOrders.id, orderId),
          eq(serviceOrders.userId, userId),
          eq(serviceOrders.slotId, activeSlotId)
        )
      );
    if (!existing) throw new Error('Order pelanggan tidak ditemukan.');

    if (patch.status === 'in_progress' && existing.status !== 'completed') {
      const [settings] = await db
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const currentDate = settings?.currentDate || DEFAULT_START_DATE_ISO;
      const readiness = getOrderWorkReadiness(existing.orderDate, currentDate);
      if (!readiness.canStartWork) {
        throw new Error(
          `Order "${existing.customerName}" masih menunggu pengiriman 1 hari kerja. Pekerjaan baru dapat dimulai pada ${formatDateID(readiness.earliestWorkDate, true)}.`
        );
      }
    }

    await db.transaction(async (txDb) => {
      await txDb
        .update(serviceOrders)
        .set({
          ...(patch.status !== undefined && existing.status !== 'completed'
            ? { status: patch.status }
            : {}),
          ...(patch.deadlineDate !== undefined
            ? { deadlineDate: patch.deadlineDate?.trim() || null }
            : {}),
          ...(patch.customerName !== undefined
            ? { customerName: patch.customerName.trim() }
            : {}),
          ...(patch.serviceCategory !== undefined
            ? { serviceCategory: patch.serviceCategory.trim() }
            : {}),
          ...(patch.jobDescription !== undefined
            ? { jobDescription: patch.jobDescription.trim() }
            : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes?.trim() || null } : {}),
          ...(patch.maxBudget !== undefined
            ? { maxBudget: sanitizeOrderInt(patch.maxBudget) }
            : {}),
          ...(patch.target3dMark !== undefined
            ? { target3dMark: sanitizeOrderInt(patch.target3dMark) }
            : {}),
          ...(patch.tasks !== undefined ? { tasksJson: sanitizeOrderTasks(patch.tasks) } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(serviceOrders.id, orderId),
            eq(serviceOrders.userId, userId),
            eq(serviceOrders.slotId, activeSlotId)
          )
        );

      if (patch.customerName !== undefined) {
        await txDb
          .update(needsItems)
          .set({ customerLabel: patch.customerName.trim() })
          .where(
            and(
              eq(needsItems.userId, userId),
              eq(needsItems.slotId, activeSlotId),
              eq(needsItems.orderId, orderId)
            )
          );
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to update service order:', error);
    throw new Error(error?.message || 'Gagal memperbarui order pelanggan.', { cause: error });
  }
}

export async function completeServiceOrderForUser(
  userId: number,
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
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [order] = await db
      .select()
      .from(serviceOrders)
      .where(
        and(
          eq(serviceOrders.id, orderId),
          eq(serviceOrders.userId, userId),
          eq(serviceOrders.slotId, activeSlotId)
        )
      );
    if (!order) throw new Error('Order pelanggan tidak ditemukan.');
    if (order.status === 'completed') throw new Error('Order pelanggan ini sudah diselesaikan.');

    if (order.status === 'pending') {
      const [settings] = await db
        .select()
        .from(workshopSettings)
        .where(and(eq(workshopSettings.userId, userId), eq(workshopSettings.slotId, activeSlotId)));
      const currentDate = settings?.currentDate || DEFAULT_START_DATE_ISO;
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

    await db.transaction(async (txDb) => {
      const orderTasks = sanitizeOrderTasks(order.tasksJson);
      const jobSummary =
        order.jobDescription?.trim() ||
        (orderTasks.length > 0
          ? orderTasks.map((t) => t.label).join(', ')
          : order.serviceCategory.trim());
      const description = jobSummary
        ? `Servis ${order.customerName} - ${jobSummary}`
        : `Servis ${order.customerName}`;
      const txCategory = (input.category || order.serviceCategory).trim() || 'Servis';
      const txNotes = input.notes?.trim() || order.notes || null;

      if (input.usedParts && input.usedParts.length > 0) {
        const existingParts = await txDb
          .select()
          .from(parts)
          .where(and(eq(parts.userId, userId), eq(parts.slotId, activeSlotId)));
        const stockRemaining = new Map<number, number>(existingParts.map((p) => [p.id, p.stock]));

        for (const used of input.usedParts) {
          const usedQty = Math.max(1, Math.round(used.qty || 1));
          const part =
            (used.partId ? existingParts.find((p) => p.id === used.partId) : undefined) ||
            existingParts.find(
              (p) => p.name.trim().toLowerCase() === (used.partName || '').trim().toLowerCase()
            );
          if (!part) throw new Error('Part tidak ditemukan di Master Part.');
          const available = stockRemaining.get(part.id) ?? 0;
          if (available < usedQty) throw new Error('Stok part di Persediaan tidak mencukupi.');
          stockRemaining.set(part.id, available - usedQty);

          await txDb
            .update(parts)
            .set({ stock: available - usedQty, updatedAt: new Date() })
            .where(
              and(eq(parts.id, part.id), eq(parts.userId, userId), eq(parts.slotId, activeSlotId))
            );

          await txDb.insert(transactions).values({
            userId,
            slotId: activeSlotId,
            date: input.date,
            type: 'pemakaian_part',
            description: `${description} · Pakai ${part.name} (${usedQty}x)`,
            category: part.category,
            nominal: usedQty * part.buyPrice,
            partId: part.id,
            partName: part.name,
            partCategory: part.category,
            qty: usedQty,
            unitPrice: part.buyPrice,
            usageContext: 'servis',
            orderId: order.id,
            isPaid: true,
            notes: txNotes,
          });
        }
      }

      const [insertedTx] = await txDb
        .insert(transactions)
        .values({
          userId,
          slotId: activeSlotId,
          date: input.date,
          type: 'pendapatan_jasa',
          description,
          category: txCategory,
          nominal: fee,
          orderId: order.id,
          isPaid: true,
          notes: txNotes,
        })
        .returning();

      await txDb
        .update(serviceOrders)
        .set({
          status: 'completed',
          completedDate: input.date,
          serviceFee: fee,
          transactionId: insertedTx.id,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(serviceOrders.id, orderId),
            eq(serviceOrders.userId, userId),
            eq(serviceOrders.slotId, activeSlotId)
          )
        );

      await txDb
        .delete(needsItems)
        .where(
          and(
            eq(needsItems.userId, userId),
            eq(needsItems.slotId, activeSlotId),
            eq(needsItems.orderId, orderId)
          )
        );

      if (input.removeNeedsIds && input.removeNeedsIds.length > 0) {
        await txDb
          .delete(needsItems)
          .where(
            and(
              eq(needsItems.userId, userId),
              eq(needsItems.slotId, activeSlotId),
              inArray(needsItems.id, input.removeNeedsIds)
            )
          );
      }
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to complete service order:', error);
    throw new Error(error?.message || 'Gagal menyelesaikan order pelanggan.', { cause: error });
  }
}

export async function deleteServiceOrderForUser(
  userId: number,
  orderId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [existing] = await db
      .select()
      .from(serviceOrders)
      .where(
        and(
          eq(serviceOrders.id, orderId),
          eq(serviceOrders.userId, userId),
          eq(serviceOrders.slotId, activeSlotId)
        )
      );
    if (!existing) return await getWorkshopStateForUser(userId, activeSlotId);
    if (existing.status === 'completed') {
      throw new Error(
        'Hapus transaksi Pendapatan Jasa terkait terlebih dahulu sebelum menghapus order selesai.'
      );
    }

    await db.transaction(async (txDb) => {
      await txDb
        .delete(needsItems)
        .where(
          and(
            eq(needsItems.userId, userId),
            eq(needsItems.slotId, activeSlotId),
            eq(needsItems.orderId, orderId)
          )
        );
      await txDb
        .delete(serviceOrders)
        .where(
          and(
            eq(serviceOrders.id, orderId),
            eq(serviceOrders.userId, userId),
            eq(serviceOrders.slotId, activeSlotId)
          )
        );
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to delete service order:', error);
    throw new Error(error?.message || 'Gagal menghapus order pelanggan.', { cause: error });
  }
}

export async function addNoteForUser(
  userId: number,
  input: {
    date: string;
    title: string;
    content: string;
    category?: WorkshopNoteCategory;
    isPinned?: boolean;
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const title = (input.title || '').trim();
    const content = (input.content || '').trim();
    if (!title && !content) {
      throw new Error('Judul atau isi catatan wajib diisi.');
    }
    const category: WorkshopNoteCategory = ['umum', 'servis', 'rakit', 'belanja', 'keuangan'].includes(
      input.category || ''
    )
      ? (input.category as WorkshopNoteCategory)
      : 'umum';

    await db.insert(workshopNotes).values({
      userId,
      slotId: activeSlotId,
      date: input.date || DEFAULT_START_DATE_ISO,
      title: title || content.slice(0, 60),
      content: content || title,
      category,
      isPinned: Boolean(input.isPinned),
      isDone: false,
      updatedAt: new Date(),
    });

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to add note:', error);
    throw new Error(error?.message || 'Gagal menambahkan catatan.', { cause: error });
  }
}

export async function updateNoteForUser(
  userId: number,
  noteId: number,
  patch: {
    title?: string;
    content?: string;
    category?: WorkshopNoteCategory;
    isPinned?: boolean;
    isDone?: boolean;
    date?: string;
  },
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    const [existing] = await db
      .select()
      .from(workshopNotes)
      .where(
        and(
          eq(workshopNotes.id, noteId),
          eq(workshopNotes.userId, userId),
          eq(workshopNotes.slotId, activeSlotId)
        )
      );
    if (!existing) throw new Error('Catatan tidak ditemukan.');

    const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
    const nextContent = patch.content !== undefined ? patch.content.trim() : existing.content;
    if (!nextTitle && !nextContent) {
      throw new Error('Judul atau isi catatan tidak boleh kosong.');
    }

    const nextCategory =
      patch.category && ['umum', 'servis', 'rakit', 'belanja', 'keuangan'].includes(patch.category)
        ? patch.category
        : existing.category;

    await db
      .update(workshopNotes)
      .set({
        title: nextTitle || nextContent.slice(0, 60),
        content: nextContent || nextTitle,
        category: nextCategory,
        ...(patch.date !== undefined ? { date: patch.date } : {}),
        ...(patch.isPinned !== undefined ? { isPinned: Boolean(patch.isPinned) } : {}),
        ...(patch.isDone !== undefined ? { isDone: Boolean(patch.isDone) } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(workshopNotes.id, noteId),
          eq(workshopNotes.userId, userId),
          eq(workshopNotes.slotId, activeSlotId)
        )
      );

    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to update note:', error);
    throw new Error(error?.message || 'Gagal memperbarui catatan.', { cause: error });
  }
}

export async function deleteNoteForUser(
  userId: number,
  noteId: number,
  requestedSlotId?: number | null
) {
  try {
    const { activeSlotId } = await resolveSlotForUser(userId, requestedSlotId);
    await db
      .delete(workshopNotes)
      .where(
        and(
          eq(workshopNotes.id, noteId),
          eq(workshopNotes.userId, userId),
          eq(workshopNotes.slotId, activeSlotId)
        )
      );
    return await getWorkshopStateForUser(userId, activeSlotId);
  } catch (error: any) {
    console.error('Failed to delete note:', error);
    throw new Error(error?.message || 'Gagal menghapus catatan.', { cause: error });
  }
}

