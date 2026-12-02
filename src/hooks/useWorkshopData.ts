import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  computeDailyRecap,
  type CartDeliveryChoice,
  type DailyRecapReport,
  type TransactionRecord,
} from '../lib/accounting.ts';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import type { WorkshopNoteCategory, WorkshopState } from '../lib/seedData.ts';
import {
  cloneWorkshopState,
  createLocalSaveSlot,
  deleteLocalSaveSlot,
  loadLocalWorkshopState,
  localAddNeedsItem,
  localAddNote,
  localAddServiceCategory,
  localAddServiceTaskPreset,
  localAddToCart,
  localAdjustPartStock,
  localAdvanceDay,
  localCancelBuildBatch,
  localCancelPendingDelivery,
  localCheckoutCart,
  localClearCart,
  localCompleteServiceOrder,
  localCreateServiceOrder,
  localCreateTransaction,
  localDeleteChart,
  localDeleteNeedsItem,
  localDeleteNote,
  localDeleteRecipe,
  localDeleteServiceCategory,
  localDeleteServiceOrder,
  localDeleteServiceTaskPreset,
  localDeleteTransaction,
  localDeleteShopListing,
  localDuplicateBuildBatch,
  localFulfillNeedsItem,
  localImportBackupToNewSlot,
  localInstantiateRecipe,
  localListBuildOnShop,
  localListUsedPcOnShop,
  type DuplicateBuildBatchInput,
  localRemoveCartItem,
  localRestoreActiveSlotSnapshot,
  localSaveChart,
  localSaveRecipe,
  localSellMultipleShopListings,
  localSellShopListing,
  localSetupInitialCapital,
  localUpdateCartItem,
  localUpdateChartOrderOrPin,
  localUpdateNeedsItemMeta,
  localUpdateNote,
  localUpdateServiceOrder,
  localUpdateSettings,
  localUpdateShopListingPrice,
  localUpdateTransaction,
  localUpdateUsedPc,
  localUpsertPart,
  renameLocalSaveSlot,
  resetLocalToDemo,
  resetLocalToFresh,
  switchLocalSaveSlot,
} from '../lib/localStore.ts';
import type { ChartConfigData, RecipePartItem, ServiceOrderTask } from '../db/schema.ts';
import {
  DEFAULT_START_DATE_ISO,
  addDaysISO,
  addWorkingDaysISO,
} from '../lib/constants.ts';

const CLOUD_SLOT_PREF_PREFIX = 'pcbs2_cloud_active_slot_';
const MAX_UNDO_HISTORY = 15;

interface UndoHistoryEntry {
  label: string;
  slotId?: number;
  snapshot: WorkshopState;
}

export function useWorkshopData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [state, setState] = useState<WorkshopState>(() => loadLocalWorkshopState());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeSlotIdRef = useRef<number | undefined>(state.activeSlotId);
  const stateRef = useRef<WorkshopState>(state);
  const undoStackRef = useRef<UndoHistoryEntry[]>([]);
  const [undoMeta, setUndoMeta] = useState<{ count: number; lastLabel: string | null }>({
    count: 0,
    lastLabel: null,
  });

  useEffect(() => {
    stateRef.current = state;
    activeSlotIdRef.current = state.activeSlotId;
    if (user && state.activeSlotId != null) {
      try {
        localStorage.setItem(`${CLOUD_SLOT_PREF_PREFIX}${user.uid}`, String(state.activeSlotId));
      } catch {
        // ignore storage errors
      }
    }
  }, [user, state, state.activeSlotId]);

  const syncUndoMeta = useCallback(() => {
    const stack = undoStackRef.current;
    setUndoMeta({
      count: stack.length,
      lastLabel: stack.length > 0 ? stack[stack.length - 1].label : null,
    });
  }, []);

  const clearUndoHistory = useCallback(() => {
    undoStackRef.current = [];
    setUndoMeta({ count: 0, lastLabel: null });
  }, []);

  const pushUndoSnapshot = useCallback(
    (label: string, snapshot: WorkshopState) => {
      const nextStack = [
        ...undoStackRef.current,
        {
          label,
          slotId: snapshot.activeSlotId,
          snapshot,
        },
      ].slice(-MAX_UNDO_HISTORY);
      undoStackRef.current = nextStack;
      syncUndoMeta();
    },
    [syncUndoMeta]
  );

  const applyLocal = useCallback((fn: (prev: WorkshopState) => WorkshopState): WorkshopState => {
    const next = fn(stateRef.current);
    stateRef.current = next;
    setState(next);
    return next;
  }, []);

  const apiCall = useCallback(
    async (
      url: string,
      options: RequestInit & { slotIdOverride?: number } = {}
    ): Promise<WorkshopState> => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Belum masuk dengan Google.');
      }
      const { slotIdOverride, ...fetchOptions } = options;
      const effectiveSlotId = slotIdOverride ?? activeSlotIdRef.current;
      const token = await currentUser.getIdToken();
      const res = await fetch(url, {
        ...fetchOptions,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(effectiveSlotId != null ? { 'X-Workshop-Slot-Id': String(effectiveSlotId) } : {}),
          ...(fetchOptions.headers || {}),
        },
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Terjadi kesalahan pada server.');
      }
      return json as WorkshopState;
    },
    []
  );

  const runUndoableMutation = useCallback(
    async (
      label: string,
      cloudFn: () => Promise<WorkshopState>,
      localFn: (prev: WorkshopState) => WorkshopState
    ): Promise<WorkshopState> => {
      setError(null);
      const snapshot = cloneWorkshopState(stateRef.current);
      if (user) {
        const next = await cloudFn();
        pushUndoSnapshot(label, snapshot);
        stateRef.current = next;
        setState(next);
        return next;
      }
      const next = applyLocal(localFn);
      pushUndoSnapshot(label, snapshot);
      return next;
    },
    [user, applyLocal, pushUndoSnapshot]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      clearUndoHistory();
      if (nextUser) {
        setLoading(true);
        setError(null);
        try {
          let preferredSlot: number | undefined;
          try {
            const raw = localStorage.getItem(`${CLOUD_SLOT_PREF_PREFIX}${nextUser.uid}`);
            const parsed = Number(raw);
            if (Number.isInteger(parsed) && parsed > 0) preferredSlot = parsed;
          } catch {
            // ignore storage errors
          }
          const cloudState = await apiCall('/api/workshop/state', {
            slotIdOverride: preferredSlot,
          });
          setState(cloudState);
        } catch (err: any) {
          setError(err.message || 'Gagal memuat data cloud.');
        } finally {
          setLoading(false);
        }
      } else {
        setState(loadLocalWorkshopState());
      }
    });
    return () => unsub();
  }, [apiCall, clearUndoHistory]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      setError(err?.message || 'Gagal masuk dengan Google.');
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setError(null);
    clearUndoHistory();
    await signOut(auth);
  }, [clearUndoHistory]);

  const switchSaveSlot = useCallback(
    async (slotId: number) => {
      setError(null);
      if (user) {
        setLoading(true);
        try {
          const next = await apiCall('/api/workshop/state', { slotIdOverride: slotId });
          clearUndoHistory();
          setState(next);
        } catch (err: any) {
          setError(err.message);
          throw err;
        } finally {
          setLoading(false);
        }
      } else {
        clearUndoHistory();
        setState(switchLocalSaveSlot(slotId));
      }
    },
    [user, apiCall, clearUndoHistory]
  );

  const createSaveSlot = useCallback(
    async (name: string, mode: 'demo' | 'fresh' = 'fresh') => {
      setError(null);
      if (user) {
        setLoading(true);
        try {
          const next = await apiCall('/api/workshop/slots', {
            method: 'POST',
            body: JSON.stringify({ name, mode }),
          });
          clearUndoHistory();
          setState(next);
        } catch (err: any) {
          setError(err.message);
          throw err;
        } finally {
          setLoading(false);
        }
      } else {
        clearUndoHistory();
        setState(createLocalSaveSlot(name, mode));
      }
    },
    [user, apiCall, clearUndoHistory]
  );

  const renameSaveSlot = useCallback(
    async (slotId: number, name: string) => {
      setError(null);
      if (user) {
        const next = await apiCall(`/api/workshop/slots/${slotId}`, {
          method: 'PATCH',
          body: JSON.stringify({ name }),
        });
        setState(next);
      } else {
        setState(renameLocalSaveSlot(slotId, name));
      }
    },
    [user, apiCall]
  );

  const deleteSaveSlot = useCallback(
    async (slotId: number) => {
      setError(null);
      if (user) {
        setLoading(true);
        try {
          const next = await apiCall(`/api/workshop/slots/${slotId}`, {
            method: 'DELETE',
          });
          clearUndoHistory();
          setState(next);
        } catch (err: any) {
          setError(err.message);
          throw err;
        } finally {
          setLoading(false);
        }
      } else {
        clearUndoHistory();
        setState(deleteLocalSaveSlot(slotId));
      }
    },
    [user, apiCall, clearUndoHistory]
  );

  const seedDemo = useCallback(async () => {
    setError(null);
    const snapshot = cloneWorkshopState(stateRef.current);
    if (user) {
      setLoading(true);
      try {
        const next = await apiCall('/api/workshop/seed-demo', { method: 'POST' });
        pushUndoSnapshot('Muat Data Contoh', snapshot);
        setState(next);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    } else {
      const next = resetLocalToDemo();
      pushUndoSnapshot('Muat Data Contoh', snapshot);
      setState(next);
    }
  }, [user, apiCall, pushUndoSnapshot]);

  const startFreshLocal = useCallback(() => {
    setError(null);
    const snapshot = cloneWorkshopState(stateRef.current);
    const next = resetLocalToFresh();
    pushUndoSnapshot('Kosongkan Data Slot', snapshot);
    setState(next);
  }, [pushUndoSnapshot]);

  const undoLastAction = useCallback(async (): Promise<{ undone: boolean; label?: string }> => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return { undone: false };
    const top = stack[stack.length - 1];
    setError(null);
    try {
      if (user) {
        const next = await apiCall('/api/workshop/slots/restore', {
          method: 'POST',
          slotIdOverride: top.slotId ?? activeSlotIdRef.current,
          body: JSON.stringify({ state: top.snapshot }),
        });
        undoStackRef.current = stack.slice(0, -1);
        syncUndoMeta();
        stateRef.current = next;
        setState(next);
        return { undone: true, label: top.label };
      } else {
        const next = localRestoreActiveSlotSnapshot(top.snapshot);
        undoStackRef.current = stack.slice(0, -1);
        syncUndoMeta();
        stateRef.current = next;
        setState(next);
        return { undone: true, label: top.label };
      }
    } catch (err: any) {
      setError(err?.message || 'Gagal mengurungkan aksi terakhir.');
      throw err;
    }
  }, [user, apiCall, syncUndoMeta]);

  const importBackupState = useCallback(
    async (
      importedState: WorkshopState,
      mode: 'new_slot' | 'overwrite_active',
      slotName?: string
    ) => {
      setError(null);
      if (mode === 'new_slot') {
        const cleanSlotName =
          (slotName || '').trim() || importedState.settings.shopName || 'Backup Impor';
        if (user) {
          setLoading(true);
          try {
            const next = await apiCall('/api/workshop/slots/import', {
              method: 'POST',
              body: JSON.stringify({ name: cleanSlotName, state: importedState }),
            });
            clearUndoHistory();
            stateRef.current = next;
            setState(next);
          } catch (err: any) {
            setError(err?.message || 'Gagal mengimpor backup ke slot baru.');
            throw err;
          } finally {
            setLoading(false);
          }
        } else {
          const next = localImportBackupToNewSlot(cleanSlotName, importedState);
          clearUndoHistory();
          stateRef.current = next;
          setState(next);
        }
        return;
      }

      const snapshot = cloneWorkshopState(stateRef.current);
      if (user) {
        setLoading(true);
        try {
          const next = await apiCall('/api/workshop/slots/restore', {
            method: 'POST',
            body: JSON.stringify({ state: importedState }),
          });
          pushUndoSnapshot('Impor Backup (.json)', snapshot);
          stateRef.current = next;
          setState(next);
        } catch (err: any) {
          setError(err?.message || 'Gagal memulihkan backup ke slot aktif.');
          throw err;
        } finally {
          setLoading(false);
        }
      } else {
        const next = localRestoreActiveSlotSnapshot(importedState);
        pushUndoSnapshot('Impor Backup (.json)', snapshot);
        stateRef.current = next;
        setState(next);
      }
    },
    [user, apiCall, clearUndoHistory, pushUndoSnapshot]
  );

  const setupInitialCapital = useCallback(
    async (amount: number, date: string, shopName?: string, currencySymbol?: string) => {
      await runUndoableMutation(
        'Catat Modal Awal',
        () =>
          apiCall('/api/workshop/initial-capital', {
            method: 'POST',
            body: JSON.stringify({ amount, date, shopName, currencySymbol }),
          }),
        (prev) => localSetupInitialCapital(prev, amount, date, shopName, currencySymbol)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const createTransaction = useCallback(
    async (input: {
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
      usedPcName?: string | null;
      orderId?: number | null;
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
    }) => {
      await runUndoableMutation(
        'Catat Transaksi',
        () =>
          apiCall('/api/workshop/transactions', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localCreateTransaction(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateTransaction = useCallback(
    async (txId: number, patch: Partial<TransactionRecord>) => {
      await runUndoableMutation(
        'Edit Transaksi',
        () =>
          apiCall(`/api/workshop/transactions/${txId}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateTransaction(prev, txId, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteTransaction = useCallback(
    async (txId: number) => {
      await runUndoableMutation(
        'Hapus Transaksi',
        () =>
          apiCall(`/api/workshop/transactions/${txId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteTransaction(prev, txId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const upsertPart = useCallback(
    async (input: { id?: number; name: string; category: string; buyPrice: number }) => {
      await runUndoableMutation(
        input.id ? 'Ubah Master Part' : 'Tambah Master Part',
        () =>
          apiCall('/api/workshop/parts', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localUpsertPart(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const adjustPartStock = useCallback(
    async (partId: number, newStock: number, reason: string, date: string) => {
      await runUndoableMutation(
        'Koreksi Stok Part',
        () =>
          apiCall(`/api/workshop/parts/${partId}/adjust-stock`, {
            method: 'POST',
            body: JSON.stringify({ newStock, reason, date }),
          }),
        (prev) => localAdjustPartStock(prev, partId, newStock, reason, date)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const addNeedsItem = useCallback(
    async (item: {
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
    }) => {
      await runUndoableMutation(
        'Tambah Kebutuhan Part',
        () =>
          apiCall('/api/workshop/needs', {
            method: 'POST',
            body: JSON.stringify(item),
          }),
        (prev) => localAddNeedsItem(prev, item)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateNeedsItemMeta = useCallback(
    async (
      needsId: number,
      patch: {
        jobType?: 'servis' | 'rakit' | 'rekondisi';
        customerLabel?: string | null;
        usedPcId?: number | null;
        orderId?: number | null;
        qty?: number;
      }
    ) => {
      await runUndoableMutation(
        patch.qty !== undefined ? 'Ubah Jumlah Kebutuhan Part' : 'Ubah Target Kebutuhan',
        () =>
          apiCall(`/api/workshop/needs/${needsId}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateNeedsItemMeta(prev, needsId, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const fulfillNeedsItem = useCallback(
    async (
      needsId: number,
      decision: 'use_stock' | 'buy',
      buyPrice: number | undefined,
      date: string,
      usageContext: 'servis' | 'rakit' | 'rekondisi' = 'servis',
      buyQty?: number
    ) => {
      await runUndoableMutation(
        'Pakai / Beli Part',
        () =>
          apiCall(`/api/workshop/needs/${needsId}/fulfill`, {
            method: 'POST',
            body: JSON.stringify({ decision, buyPrice, date, usageContext, buyQty }),
          }),
        (prev) =>
          localFulfillNeedsItem(prev, needsId, decision, buyPrice, date, usageContext, buyQty)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteNeedsItem = useCallback(
    async (needsId: number) => {
      await runUndoableMutation(
        'Hapus Kebutuhan Part',
        () =>
          apiCall(`/api/workshop/needs/${needsId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteNeedsItem(prev, needsId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const saveRecipe = useCallback(
    async (recipe: {
      id?: number;
      name: string;
      description?: string | null;
      defaultMarginPercent: number;
      items: RecipePartItem[];
    }) => {
      await runUndoableMutation(
        'Simpan Resep Rakit PC',
        () =>
          apiCall('/api/workshop/recipes', {
            method: 'POST',
            body: JSON.stringify(recipe),
          }),
        (prev) => localSaveRecipe(prev, recipe)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteRecipe = useCallback(
    async (recipeId: number) => {
      await runUndoableMutation(
        'Hapus Resep Rakit PC',
        () =>
          apiCall(`/api/workshop/recipes/${recipeId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteRecipe(prev, recipeId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const instantiateRecipe = useCallback(
    async (recipeId: number, customerLabel?: string | null) => {
      await runUndoableMutation(
        'Mulai Proyek Rakit PC',
        () =>
          apiCall(`/api/workshop/recipes/${recipeId}/instantiate`, {
            method: 'POST',
            body: JSON.stringify({ customerLabel }),
          }),
        (prev) => localInstantiateRecipe(prev, recipeId, customerLabel)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const duplicateBuildBatch = useCallback(
    async (input: DuplicateBuildBatchInput) => {
      await runUndoableMutation(
        'Duplikasi Batch Rakit PC',
        () =>
          apiCall('/api/workshop/builds/duplicate', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localDuplicateBuildBatch(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const cancelBuildBatch = useCallback(
    async (needsIds: number[]) => {
      await runUndoableMutation(
        'Batalkan Rakit PC',
        () =>
          apiCall('/api/workshop/builds/cancel', {
            method: 'POST',
            body: JSON.stringify({ needsIds }),
          }),
        (prev) => localCancelBuildBatch(prev, needsIds)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const saveChart = useCallback(
    async (chart: {
      id?: number;
      title: string;
      config: ChartConfigData;
      isPinned?: boolean;
    }) => {
      await runUndoableMutation(
        'Simpan Grafik',
        () =>
          apiCall('/api/workshop/charts', {
            method: 'POST',
            body: JSON.stringify(chart),
          }),
        (prev) => localSaveChart(prev, chart)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteChart = useCallback(
    async (chartId: number) => {
      await runUndoableMutation(
        'Hapus Grafik',
        () =>
          apiCall(`/api/workshop/charts/${chartId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteChart(prev, chartId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateChartOrderOrPin = useCallback(
    async (updates: Array<{ id: number; isPinned?: boolean; pinOrder?: number }>) => {
      await runUndoableMutation(
        'Ubah Susunan Grafik',
        () =>
          apiCall('/api/workshop/charts/reorder', {
            method: 'POST',
            body: JSON.stringify({ updates }),
          }),
        (prev) => localUpdateChartOrderOrPin(prev, updates)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateSettings = useCallback(
    async (patch: Partial<WorkshopState['settings']>) => {
      await runUndoableMutation(
        'Ubah Pengaturan Bengkel',
        () =>
          apiCall('/api/workshop/settings', {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateSettings(prev, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const advanceDay = useCallback(
    async (
      days = 1
    ): Promise<{
      prevDate: string;
      nextDate: string;
      arrivedCount: number;
      skippedWeekend: boolean;
      recap: DailyRecapReport;
    }> => {
      setError(null);
      const prevState = stateRef.current;
      const snapshot = cloneWorkshopState(prevState);
      const base = prevState.settings.currentDate || DEFAULT_START_DATE_ISO;
      const prevInTransitIds = new Set(
        (prevState.pendingDeliveries || [])
          .filter((d) => d.status === 'in_transit')
          .map((d) => d.id)
      );

      let next: WorkshopState;
      if (user) {
        next = await apiCall('/api/workshop/advance-day', {
          method: 'POST',
          body: JSON.stringify({ days }),
        });
        setState(next);
      } else {
        next = localAdvanceDay(prevState, days);
        stateRef.current = next;
        setState(next);
      }
      pushUndoSnapshot('Hari Selanjutnya', snapshot);

      const nextDate = next.settings.currentDate || addWorkingDaysISO(base, days);
      const skippedWeekend = addDaysISO(base, days) !== nextDate;
      const arrivedCount = (next.pendingDeliveries || []).filter(
        (d) => prevInTransitIds.has(d.id) && d.status === 'delivered'
      ).length;
      const recap = computeDailyRecap(prevState, next, base, nextDate);

      return { prevDate: base, nextDate, arrivedCount, skippedWeekend, recap };
    },
    [user, apiCall, pushUndoSnapshot]
  );

  const addToCart = useCallback(
    async (input: {
      partId?: number | null;
      partName: string;
      category: string;
      qty: number;
      unitPrice: number;
      needsItemId?: number | null;
      customerLabel?: string | null;
      purchaseTarget?: 'inventory' | 'equipment';
    }) => {
      await runUndoableMutation(
        'Tambah ke Cart',
        () =>
          apiCall('/api/workshop/cart', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localAddToCart(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateCartItem = useCallback(
    async (cartId: number, patch: { qty?: number; unitPrice?: number }) => {
      await runUndoableMutation(
        'Ubah Item Cart',
        () =>
          apiCall(`/api/workshop/cart/${cartId}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateCartItem(prev, cartId, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const removeCartItem = useCallback(
    async (cartId: number) => {
      await runUndoableMutation(
        'Hapus Item Cart',
        () =>
          apiCall(`/api/workshop/cart/${cartId}`, {
            method: 'DELETE',
          }),
        (prev) => localRemoveCartItem(prev, cartId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const clearCart = useCallback(async () => {
    await runUndoableMutation(
      'Kosongkan Cart',
      () =>
        apiCall('/api/workshop/cart', {
          method: 'DELETE',
        }),
      (prev) => localClearCart(prev)
    );
  }, [runUndoableMutation, apiCall]);

  const checkoutCart = useCallback(
    async (deliveryChoice: CartDeliveryChoice, overrideDate?: string) => {
      await runUndoableMutation(
        'Checkout Cart Pembelian',
        () => {
          const body =
            typeof deliveryChoice === 'string'
              ? { deliveryType: deliveryChoice, date: overrideDate }
              : { deliveryChoices: deliveryChoice, date: overrideDate };
          return apiCall('/api/workshop/cart/checkout', {
            method: 'POST',
            body: JSON.stringify(body),
          });
        },
        (prev) => localCheckoutCart(prev, deliveryChoice, overrideDate)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const cancelPendingDelivery = useCallback(
    async (deliveryId: number) => {
      await runUndoableMutation(
        'Batalkan Pengiriman',
        () =>
          apiCall(`/api/workshop/deliveries/${deliveryId}`, {
            method: 'DELETE',
          }),
        (prev) => localCancelPendingDelivery(prev, deliveryId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateUsedPc = useCallback(
    async (
      usedPcId: number,
      patch: {
        status?: 'pending' | 'in_repair' | 'ready' | 'listed';
        name?: string;
        damageNotes?: string | null;
      }
    ) => {
      await runUndoableMutation(
        'Ubah Status PC Bekas',
        () =>
          apiCall(`/api/workshop/used-pcs/${usedPcId}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateUsedPc(prev, usedPcId, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const listBuildOnShop = useCallback(
    async (input: {
      needsIds: number[];
      name: string;
      listingPrice: number;
      listedDate?: string;
    }) => {
      await runUndoableMutation(
        'Pajang PC Rakitan di Toko',
        () =>
          apiCall('/api/workshop/shop-listings/from-build', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localListBuildOnShop(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const listUsedPcOnShop = useCallback(
    async (input: {
      usedPcId: number;
      listingPrice: number;
      listedDate?: string;
      name?: string;
    }) => {
      await runUndoableMutation(
        'Pajang PC Bekas di Toko',
        () =>
          apiCall('/api/workshop/shop-listings/from-used-pc', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localListUsedPcOnShop(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateShopListingPrice = useCallback(
    async (listingId: number, listingPrice: number) => {
      await runUndoableMutation(
        'Ubah Harga Etalase',
        () =>
          apiCall(`/api/workshop/shop-listings/${listingId}`, {
            method: 'PATCH',
            body: JSON.stringify({ listingPrice }),
          }),
        (prev) => localUpdateShopListingPrice(prev, listingId, listingPrice)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteShopListing = useCallback(
    async (listingId: number) => {
      await runUndoableMutation(
        'Tarik Unit dari Etalase',
        () =>
          apiCall(`/api/workshop/shop-listings/${listingId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteShopListing(prev, listingId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const sellShopListing = useCallback(
    async (listingId: number, input?: { date?: string; listingPrice?: number }) => {
      await runUndoableMutation(
        'Catat Penjualan Etalase (Tunai)',
        () =>
          apiCall(`/api/workshop/shop-listings/${listingId}/sell`, {
            method: 'POST',
            body: JSON.stringify(input || {}),
          }),
        (prev) => localSellShopListing(prev, listingId, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const sellMultipleShopListings = useCallback(
    async (items: Array<{ listingId: number; listingPrice?: number }>, date?: string) => {
      await runUndoableMutation(
        items.length > 1
          ? `Catat Penjualan ${items.length} PC Etalase (Tunai)`
          : 'Catat Penjualan Etalase (Tunai)',
        () =>
          apiCall('/api/workshop/shop-listings/sell-batch', {
            method: 'POST',
            body: JSON.stringify({ items, date }),
          }),
        (prev) => localSellMultipleShopListings(prev, items, date)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const addServiceCategory = useCallback(
    async (name: string) => {
      await runUndoableMutation(
        'Tambah Kategori Order',
        () =>
          apiCall('/api/workshop/service-categories', {
            method: 'POST',
            body: JSON.stringify({ name }),
          }),
        (prev) => localAddServiceCategory(prev, name)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteServiceCategory = useCallback(
    async (name: string) => {
      await runUndoableMutation(
        'Hapus Kategori Order',
        () =>
          apiCall('/api/workshop/service-categories', {
            method: 'DELETE',
            body: JSON.stringify({ name }),
          }),
        (prev) => localDeleteServiceCategory(prev, name)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const addServiceTaskPreset = useCallback(
    async (label: string) => {
      await runUndoableMutation(
        'Tambah Preset Checklist',
        () =>
          apiCall('/api/workshop/service-task-presets', {
            method: 'POST',
            body: JSON.stringify({ label }),
          }),
        (prev) => localAddServiceTaskPreset(prev, label)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteServiceTaskPreset = useCallback(
    async (label: string) => {
      await runUndoableMutation(
        'Hapus Preset Checklist',
        () =>
          apiCall('/api/workshop/service-task-presets', {
            method: 'DELETE',
            body: JSON.stringify({ label }),
          }),
        (prev) => localDeleteServiceTaskPreset(prev, label)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const createServiceOrder = useCallback(
    async (input: {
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
    }) => {
      await runUndoableMutation(
        'Buat Order Baru',
        () =>
          apiCall('/api/workshop/orders', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localCreateServiceOrder(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateServiceOrder = useCallback(
    async (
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
    ) => {
      await runUndoableMutation(
        'Perbarui Order Pelanggan',
        () =>
          apiCall(`/api/workshop/orders/${orderId}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateServiceOrder(prev, orderId, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const completeServiceOrder = useCallback(
    async (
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
    ) => {
      await runUndoableMutation(
        'Selesaikan Order Pelanggan',
        () =>
          apiCall(`/api/workshop/orders/${orderId}/complete`, {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localCompleteServiceOrder(prev, orderId, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteServiceOrder = useCallback(
    async (orderId: number) => {
      await runUndoableMutation(
        'Hapus Order Pelanggan',
        () =>
          apiCall(`/api/workshop/orders/${orderId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteServiceOrder(prev, orderId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const addNote = useCallback(
    async (input: {
      date: string;
      title: string;
      content: string;
      category?: WorkshopNoteCategory;
      isPinned?: boolean;
    }) => {
      await runUndoableMutation(
        'Tambah Catatan',
        () =>
          apiCall('/api/workshop/notes', {
            method: 'POST',
            body: JSON.stringify(input),
          }),
        (prev) => localAddNote(prev, input)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const updateNote = useCallback(
    async (
      noteId: number,
      patch: {
        title?: string;
        content?: string;
        category?: WorkshopNoteCategory;
        isPinned?: boolean;
        isDone?: boolean;
        date?: string;
      }
    ) => {
      await runUndoableMutation(
        'Ubah Catatan',
        () =>
          apiCall(`/api/workshop/notes/${noteId}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        (prev) => localUpdateNote(prev, noteId, patch)
      );
    },
    [runUndoableMutation, apiCall]
  );

  const deleteNote = useCallback(
    async (noteId: number) => {
      await runUndoableMutation(
        'Hapus Catatan',
        () =>
          apiCall(`/api/workshop/notes/${noteId}`, {
            method: 'DELETE',
          }),
        (prev) => localDeleteNote(prev, noteId)
      );
    },
    [runUndoableMutation, apiCall]
  );

  return {
    user,
    authReady,
    state,
    loading,
    error,
    setError,
    canUndo: undoMeta.count > 0,
    undoCount: undoMeta.count,
    lastUndoLabel: undoMeta.lastLabel,
    undoLastAction,
    importBackupState,
    signInWithGoogle,
    signOutUser,
    switchSaveSlot,
    createSaveSlot,
    renameSaveSlot,
    deleteSaveSlot,
    seedDemo,
    startFreshLocal,
    setupInitialCapital,
    createTransaction,
    updateTransaction,
    deleteTransaction,
    updateUsedPc,
    listBuildOnShop,
    listUsedPcOnShop,
    updateShopListingPrice,
    deleteShopListing,
    sellShopListing,
    sellMultipleShopListings,
    upsertPart,
    adjustPartStock,
    addNeedsItem,
    updateNeedsItemMeta,
    fulfillNeedsItem,
    deleteNeedsItem,
    saveRecipe,
    deleteRecipe,
    instantiateRecipe,
    duplicateBuildBatch,
    cancelBuildBatch,
    saveChart,
    deleteChart,
    updateChartOrderOrPin,
    updateSettings,
    advanceDay,
    addToCart,
    updateCartItem,
    removeCartItem,
    clearCart,
    checkoutCart,
    cancelPendingDelivery,
    addServiceCategory,
    deleteServiceCategory,
    addServiceTaskPreset,
    deleteServiceTaskPreset,
    createServiceOrder,
    updateServiceOrder,
    completeServiceOrder,
    deleteServiceOrder,
    addNote,
    updateNote,
    deleteNote,
  };
}
