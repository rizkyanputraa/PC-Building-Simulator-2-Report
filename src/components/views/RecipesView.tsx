import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Columns3,
  Copy,
  Cpu,
  LayoutList,
  Minus,
  PackageCheck,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import {
  calculateBuildEstimate,
  computeAggregatePartShortfalls,
  getNeedItemShortfallStatus,
} from '../../lib/accounting.ts';
import { DEFAULT_START_DATE_ISO, PART_CATEGORIES } from '../../lib/constants.ts';
import {
  classifyBuildBatchKanbanColumn,
  groupBuildBatchesForKanban,
  type BuildKanbanColumnId,
} from '../../lib/journalAndClients.ts';
import type {
  BuildRecipeRecord,
  NeedsItemRecord,
  WorkshopState,
} from '../../lib/seedData.ts';
import {
  canSellShopListingOnDate,
  computeShopDisplaySummary,
  getEarliestShopSaleDate,
} from '../../lib/shopDisplay.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import type { RecipePartItem } from '../../db/schema.ts';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedBar,
  AnimatedNumber,
  IOS_EASE,
  IOS_SPRING,
  MarqueeText,
  OdometerCount,
  ProgressRingSvg,
  StaggerCard,
} from '../MotionPrimitives.tsx';
import { SearchablePartNameSelect } from '../SearchablePartSelect.tsx';
import { SimilarPartWarning } from '../SimilarPartWarning.tsx';

interface RecipesViewProps {
  state: WorkshopState;
  onSaveRecipe: (recipe: {
    id?: number;
    name: string;
    description?: string | null;
    defaultMarginPercent: number;
    items: RecipePartItem[];
  }) => Promise<void>;
  onDeleteRecipe: (recipeId: number) => Promise<void>;
  onInstantiateRecipe: (recipeId: number, customerLabel?: string | null) => Promise<void>;
  onFulfillNeedsItem: (
    needsId: number,
    decision: 'use_stock' | 'buy',
    buyPrice: number | undefined,
    date: string,
    usageContext?: 'servis' | 'rakit' | 'rekondisi',
    buyQty?: number
  ) => Promise<void>;
  onRecordBuildSale: (input: {
    date: string;
    type: string;
    description: string;
    category: string;
    nominal: number;
    isPaid: boolean;
    removeNeedsIds?: number[];
    removeNeedsBatchId?: string | null;
  }) => Promise<void>;
  onListBuildOnShop: (input: {
    name: string;
    partsSummary: string;
    costBasis: number;
    listingPrice: number;
    listedDate: string;
    needsIds: number[];
  }) => Promise<void>;
  onUpdateShopListingPrice: (listingId: number, price: number) => Promise<void>;
  onDeleteShopListing: (listingId: number) => Promise<void>;
  onSellShopListing: (listingId: number, saleDate: string) => Promise<void>;
  onSellMultipleShopListings?: (
    items: Array<{ listingId: number; listingPrice?: number }>,
    saleDate: string
  ) => Promise<void>;
  onCancelBuildBatch: (needsIds: number[], displayName: string) => Promise<void>;
  onAddNeedsItem: (item: {
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
    batchId?: string | null;
    recipeId?: number | null;
    recipeName?: string | null;
    jobType: 'rakit';
    customerLabel: string;
  }) => Promise<void>;
  onUpdateNeedsItemMeta: (
    needsId: number,
    patch: { qty?: number }
  ) => Promise<void>;
  onDeleteNeedsItem: (needsId: number) => Promise<void>;
  onGoToNeeds: () => void;
}

interface BuildBatch {
  key: string;
  isRecipeBatch: boolean;
  displayName: string;
  recipeName: string | null;
  items: NeedsItemRecord[];
  doneCount: number;
  allCompleted: boolean;
  totalHpp: number;
}

export function RecipesView({
  state,
  onSaveRecipe,
  onDeleteRecipe,
  onInstantiateRecipe,
  onFulfillNeedsItem,
  onRecordBuildSale,
  onListBuildOnShop,
  onUpdateShopListingPrice,
  onDeleteShopListing,
  onSellShopListing,
  onSellMultipleShopListings,
  onCancelBuildBatch,
  onAddNeedsItem,
  onUpdateNeedsItemMeta,
  onDeleteNeedsItem,
  onGoToNeeds,
}: RecipesViewProps) {
  const { tx, formatDate, formatMoney } = useLanguage();
  const prefersReduced = useReducedMotion();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BuildRecipeRecord | null>(null);
  const [duplicatingFrom, setDuplicatingFrom] = useState<string | null>(null);
  const [deletingRecipe, setDeletingRecipe] = useState<BuildRecipeRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState<RecipePartItem[]>([
    { category: 'CPU', partName: '', qty: 1 },
  ]);
  const [orderLabels, setOrderLabels] = useState<Record<number, string>>({});

  // Active PC Build tracking state
  const [buildViewMode, setBuildViewMode] = useState<'kanban' | 'list'>('kanban');
  const [buildSearch, setBuildSearch] = useState('');
  const [busyNeedId, setBusyNeedId] = useState<number | null>(null);
  const [busyBatchKey, setBusyBatchKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [buildMessage, setBuildMessage] = useState<string | null>(null);
  const [cancellingBatch, setCancellingBatch] = useState<BuildBatch | null>(null);
  const [cancellingBusy, setCancellingBusy] = useState(false);
  const [flashLaneId, setFlashLaneId] = useState<BuildKanbanColumnId | null>(null);
  const prevBatchLaneMapRef = useRef<Map<string, BuildKanbanColumnId> | null>(null);

  // Add / adjust component needs inside active PC build projects
  const [addingPartBatchKey, setAddingPartBatchKey] = useState<string | null>(null);
  const [newBuildPartName, setNewBuildPartName] = useState('');
  const [newBuildPartCategory, setNewBuildPartCategory] = useState<string>(PART_CATEGORIES[0]);
  const [newBuildPartQty, setNewBuildPartQty] = useState('1');
  const [addingPartBusy, setAddingPartBusy] = useState(false);

  // Build Sale Modal state (strict cash basis)
  const [sellingBatch, setSellingBatch] = useState<BuildBatch | null>(null);
  const [batchSaleDate, setBatchSaleDate] = useState(today);
  const [batchSalePrice, setBatchSalePrice] = useState('');
  const [batchSaleError, setBatchSaleError] = useState<string | null>(null);
  const [batchSaleBusy, setBatchSaleBusy] = useState(false);

  // Shop Display listing modal & inline management state
  const [listingBatch, setListingBatch] = useState<BuildBatch | null>(null);
  const [listingPriceInput, setListingPriceInput] = useState('');
  const [listingDateInput, setListingDateInput] = useState(today);
  const [listingError, setListingError] = useState<string | null>(null);
  const [listingBusy, setListingBusy] = useState(false);
  const [editingShopId, setEditingShopId] = useState<number | null>(null);
  const [editingShopPrice, setEditingShopPrice] = useState('');
  const [shopActionBusyId, setShopActionBusyId] = useState<number | null>(null);
  const [selectedShopIds, setSelectedShopIds] = useState<number[]>([]);
  const [batchSellingShop, setBatchSellingShop] = useState(false);

  const shopSummary = useMemo(
    () => computeShopDisplaySummary(state.shopListings, today),
    [state.shopListings, today]
  );

  const findPart = (partName: string) =>
    state.parts.find((p) => p.name.trim().toLowerCase() === partName.trim().toLowerCase());

  const cartItems = state.cartItems || [];
  const inTransitDeliveries = useMemo(
    () => (state.pendingDeliveries || []).filter((d) => d.status === 'in_transit'),
    [state.pendingDeliveries]
  );

  const cartItemByNeedsId = useMemo(() => {
    const map = new Map<number, { qty: number; unitPrice: number }>();
    for (const c of cartItems) {
      if (c.needsItemId != null) {
        map.set(c.needsItemId, { qty: c.qty, unitPrice: c.unitPrice });
      }
    }
    return map;
  }, [cartItems]);

  const inTransitByNeedsId = useMemo(() => {
    const map = new Map<number, { arrivalDate: string; qty: number }>();
    for (const del of inTransitDeliveries) {
      for (const it of del.items) {
        if (it.needsItemId != null) {
          map.set(it.needsItemId, { arrivalDate: del.arrivalDate, qty: it.qty });
        }
      }
    }
    return map;
  }, [inTransitDeliveries]);

  const aggregateShortfalls = useMemo(
    () =>
      computeAggregatePartShortfalls(
        state.needsItems,
        state.parts,
        cartItems,
        state.pendingDeliveries || []
      ),
    [state.needsItems, state.parts, cartItems, state.pendingDeliveries]
  );

  // Group active PC builds (both recipe batches AND manual jobType === 'rakit' needs items)
  const buildBatches: BuildBatch[] = useMemo(() => {
    const groups = new Map<string, { isRecipeBatch: boolean; items: NeedsItemRecord[] }>();
    for (const item of state.needsItems) {
      const itemJob = item.jobType || (item.recipeName ? 'rakit' : 'servis');
      if (item.batchId) {
        const entry = groups.get(item.batchId) || { isRecipeBatch: true, items: [] };
        entry.items.push(item);
        groups.set(item.batchId, entry);
      } else if (itemJob === 'rakit') {
        const labelKey = (item.customerLabel || 'Rakitan Umum').trim().toLowerCase();
        const key = `rakit:${labelKey}`;
        const entry = groups.get(key) || { isRecipeBatch: false, items: [] };
        entry.items.push(item);
        groups.set(key, entry);
      }
    }
    return Array.from(groups.entries()).map(([key, group]) => {
      const batchItems = group.items;
      const displayName =
        batchItems[0]?.customerLabel ||
        batchItems[0]?.recipeName ||
        tx('Komputer Rakitan', 'Custom PC Build');
      const recipeName = batchItems[0]?.recipeName || null;
      const doneCount = batchItems.filter((it) => it.status === 'completed').length;
      const allCompleted = batchItems.length > 0 && doneCount === batchItems.length;
      const totalHpp = batchItems.reduce((sum, it) => {
        const matched = findPart(it.partName);
        const unit = matched?.buyPrice ?? it.buyPrice ?? 0;
        return sum + unit * it.qty;
      }, 0);
      return {
        key,
        isRecipeBatch: group.isRecipeBatch,
        displayName,
        recipeName,
        items: batchItems,
        doneCount,
        allCompleted,
        totalHpp,
      };
    });
  }, [state.needsItems, state.parts, tx]);

  const filteredBuildBatches = useMemo(() => {
    const q = buildSearch.trim().toLowerCase();
    if (!q) return buildBatches;
    return buildBatches.filter((batch) => {
      const hay = `${batch.displayName} ${batch.recipeName || ''} ${batch.items
        .map((it) => `${it.partName} ${it.category}`)
        .join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [buildBatches, buildSearch]);

  const kanbanBuilds = useMemo(
    () => groupBuildBatchesForKanban(filteredBuildBatches, aggregateShortfalls, state.parts),
    [filteredBuildBatches, aggregateShortfalls, state.parts]
  );

  const allKanbanBuilds = useMemo(
    () => groupBuildBatchesForKanban(buildBatches, aggregateShortfalls, state.parts),
    [buildBatches, aggregateShortfalls, state.parts]
  );

  // Detect automatic stage transitions and highlight the destination Kanban column
  useEffect(() => {
    const nextMap = new Map<string, BuildKanbanColumnId>();
    for (const batch of buildBatches) {
      nextMap.set(batch.key, classifyBuildBatchKanbanColumn(batch, aggregateShortfalls, state.parts));
    }
    const prevMap = prevBatchLaneMapRef.current;
    prevBatchLaneMapRef.current = nextMap;
    if (!prevMap) return;

    let movedToLane: BuildKanbanColumnId | null = null;
    for (const [key, nextLane] of nextMap.entries()) {
      const prevLane = prevMap.get(key);
      if (prevLane && prevLane !== nextLane) {
        movedToLane = nextLane;
      }
    }
    if (!movedToLane) return;

    setFlashLaneId(movedToLane);
    const timer = window.setTimeout(() => {
      setFlashLaneId((cur) => (cur === movedToLane ? null : cur));
    }, 950);
    return () => window.clearTimeout(timer);
  }, [buildBatches, aggregateShortfalls, state.parts]);

  const handleUseBuildStock = async (item: NeedsItemRecord) => {
    setActionError(null);
    setBuildMessage(null);
    const st = getNeedItemShortfallStatus(item, aggregateShortfalls, state.parts);
    if (!st.isFullyCovered) {
      setActionError(
        st.isContestedShortfall
          ? tx(
              `Stok "${item.partName}" sedang berebut (${st.stock} tersedia untuk total kebutuhan ${st.totalNeeded}). Lakukan pembelian kekurangannya (${st.shortfall} unit) di Kebutuhan Komponen terlebih dahulu.`,
              `Stock for "${item.partName}" is contested (${st.stock} on hand for ${st.totalNeeded} total demand). Purchase the ${st.shortfall}-unit shortfall in Component Needs first.`
            )
          : tx(
              `Stok "${item.partName}" kurang ${st.shortfall} unit. Lakukan pembelian kekurangannya di Kebutuhan Komponen terlebih dahulu.`,
              `Stock for "${item.partName}" is short by ${st.shortfall} units. Purchase the shortfall in Component Needs first.`
            )
      );
      return;
    }
    setBusyNeedId(item.id);
    try {
      await onFulfillNeedsItem(item.id, 'use_stock', undefined, today, 'rakit');
      setBuildMessage(
        tx(
          `Stok "${item.partName}" (${item.qty}×) berhasil digunakan untuk perakitan & dicatat ke HPP.`,
          `Stock "${item.partName}" (${item.qty}×) issued to build and recorded to COGS.`
        )
      );
    } catch (err: any) {
      setActionError(
        err?.message ||
          tx('Gagal menggunakan stok untuk komponen perakitan.', 'Failed to allocate stock to build.')
      );
    } finally {
      setBusyNeedId(null);
    }
  };

  const handleUseAllReadyBuildStock = async (batch: BuildBatch) => {
    setActionError(null);
    setBuildMessage(null);
    const readyItems = batch.items.filter((it) => {
      if (it.status === 'completed') return false;
      return getNeedItemShortfallStatus(it, aggregateShortfalls, state.parts).isFullyCovered;
    });
    if (readyItems.length === 0) return;

    setBusyBatchKey(batch.key);
    let issuedCount = 0;
    try {
      for (const it of readyItems) {
        await onFulfillNeedsItem(it.id, 'use_stock', undefined, today, 'rakit');
        issuedCount += 1;
      }
      setBuildMessage(
        tx(
          `${issuedCount} komponen yang stoknya tersedia pada "${batch.displayName}" berhasil dipakai ke perakitan (HPP).`,
          `${issuedCount} ready part(s) for "${batch.displayName}" issued from stock to build (COGS).`
        )
      );
    } catch (err: any) {
      setActionError(
        err?.message ||
          tx('Sebagian stok gagal dialokasikan ke proyek perakitan.', 'Failed to allocate one or more parts to build.')
      );
    } finally {
      setBusyBatchKey(null);
    }
  };

  const openAddPartToBatch = (batchKey: string) => {
    setAddingPartBatchKey(batchKey);
    setNewBuildPartName('');
    setNewBuildPartCategory(PART_CATEGORIES[0]);
    setNewBuildPartQty('1');
    setActionError(null);
  };

  const handleSubmitAddPartToBatch = async (batch: BuildBatch) => {
    const cleanName = newBuildPartName.trim();
    if (!cleanName || addingPartBusy) return;
    setActionError(null);
    setBuildMessage(null);
    const qty = Math.max(1, Math.round(Number(newBuildPartQty) || 1));
    const matched = findPart(cleanName);
    const targetLabel =
      batch.items[0]?.customerLabel ||
      (batch.isRecipeBatch ? batch.displayName : 'Rakitan Umum');

    setAddingPartBusy(true);
    try {
      await onAddNeedsItem({
        category: newBuildPartCategory || matched?.category || PART_CATEGORIES[0],
        partName: cleanName,
        qty,
        buyPrice: matched?.buyPrice ?? null,
        batchId: batch.isRecipeBatch ? batch.key : null,
        recipeId: batch.items[0]?.recipeId ?? null,
        recipeName: batch.recipeName ?? null,
        jobType: 'rakit',
        customerLabel: targetLabel,
      });
      setBuildMessage(
        tx(
          `"${cleanName}" (${qty}×) ditambahkan ke "${batch.displayName}" & Kebutuhan Komponen.`,
          `"${cleanName}" (${qty}×) added to "${batch.displayName}" & Component Needs.`
        )
      );
      setAddingPartBatchKey(null);
      setNewBuildPartName('');
      setNewBuildPartQty('1');
    } catch (err: any) {
      setActionError(
        err?.message ||
          tx('Gagal menambahkan komponen ke proyek rakit PC.', 'Failed to add component to PC build.')
      );
    } finally {
      setAddingPartBusy(false);
    }
  };

  const handleAdjustBuildNeedQty = async (item: NeedsItemRecord, delta: number) => {
    if (item.status === 'completed' || busyNeedId !== null || busyBatchKey !== null) return;
    const nextQty = Math.max(1, item.qty + delta);
    if (nextQty === item.qty) return;
    setActionError(null);
    setBuildMessage(null);
    setBusyNeedId(item.id);
    try {
      await onUpdateNeedsItemMeta(item.id, { qty: nextQty });
    } catch (err: any) {
      setActionError(
        err?.message ||
          tx('Gagal mengubah jumlah komponen rakitan.', 'Failed to update build component quantity.')
      );
    } finally {
      setBusyNeedId(null);
    }
  };

  const handleRemoveBuildNeed = async (batch: BuildBatch, item: NeedsItemRecord) => {
    if (
      item.status === 'completed' ||
      batch.items.length <= 1 ||
      busyNeedId !== null ||
      busyBatchKey !== null
    ) {
      return;
    }
    setActionError(null);
    setBuildMessage(null);
    setBusyNeedId(item.id);
    try {
      await onDeleteNeedsItem(item.id);
      setBuildMessage(
        tx(
          `"${item.partName}" dihapus dari "${batch.displayName}" & Kebutuhan Komponen.`,
          `"${item.partName}" removed from "${batch.displayName}" & Component Needs.`
        )
      );
    } catch (err: any) {
      setActionError(
        err?.message ||
          tx('Gagal menghapus komponen dari proyek rakit PC.', 'Failed to remove component from PC build.')
      );
    } finally {
      setBusyNeedId(null);
    }
  };

  const handleConfirmBuildSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellingBatch) return;
    setBatchSaleError(null);
    if (!sellingBatch.allCompleted) {
      setBatchSaleError(
        tx(
          'Semua komponen yang dibutuhkan harus menggunakan stok terlebih dahulu sebelum komputer rakitan dijual.',
          'All required parts must be issued from stock before selling this custom build.'
        )
      );
      return;
    }
    const nominal = Math.round(Number(batchSalePrice) || 0);
    if (!Number.isFinite(nominal) || nominal <= 0) {
      setBatchSaleError(
        tx(
          `Masukkan harga jual manual yang valid (> 0) untuk "${sellingBatch.displayName}".`,
          `Enter a valid selling price (> 0) for "${sellingBatch.displayName}".`
        )
      );
      return;
    }

    setBatchSaleBusy(true);
    try {
      await onRecordBuildSale({
        date: batchSaleDate,
        type: 'penjualan_rakitan',
        description: `Penjualan Rakitan: ${sellingBatch.displayName}`,
        category: 'Komputer Rakitan',
        nominal,
        isPaid: true,
        removeNeedsIds: sellingBatch.items.map((i) => i.id),
        ...(sellingBatch.isRecipeBatch ? { removeNeedsBatchId: sellingBatch.key } : {}),
      });
      setBuildMessage(
        tx(
          `Penjualan Rakitan "${sellingBatch.displayName}" sebesar ${formatMoney(nominal, sym)} dicatat tunai ke Kas (Pendapatan Dagang) & ${sellingBatch.items.length} item komponen perakitan terkait telah selesai.`,
          `Custom Build sale "${sellingBatch.displayName}" for ${formatMoney(nominal, sym)} recorded directly to Cash (Merchandise Revenue) & ${sellingBatch.items.length} linked part requirements cleared.`
        )
      );
      setSellingBatch(null);
    } catch (err: any) {
      setBatchSaleError(
        err?.message ||
          tx('Gagal mencatat penjualan komputer rakitan.', 'Failed to record custom PC build sale.')
      );
    } finally {
      setBatchSaleBusy(false);
    }
  };

  const openListOnShopModal = (batch: BuildBatch) => {
    setListingBatch(batch);
    const suggested = batch.totalHpp > 0 ? String(Math.round(batch.totalHpp * 1.2)) : '';
    setListingPriceInput(suggested);
    setListingDateInput(today);
    setListingError(null);
  };

  const handleConfirmListOnShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listingBatch) return;
    setListingError(null);
    if (!listingBatch.allCompleted) {
      setListingError(
        tx(
          'Semua komponen harus terpasang sebelum PC rakitan dipajang di toko.',
          'All parts must be installed before listing this build on shop display.'
        )
      );
      return;
    }
    const listingPrice = Math.round(Number(listingPriceInput) || 0);
    if (!Number.isFinite(listingPrice) || listingPrice <= 0) {
      setListingError(
        tx('Masukkan harga jual etalase yang valid (> 0).', 'Enter a valid listing price (> 0).')
      );
      return;
    }
    const partsSummary = listingBatch.items
      .map((it) => `${it.qty}x ${it.partName}`)
      .join(', ');
    setListingBusy(true);
    try {
      await onListBuildOnShop({
        name: listingBatch.displayName,
        partsSummary,
        costBasis: listingBatch.totalHpp,
        listingPrice,
        listedDate: listingDateInput || today,
        needsIds: listingBatch.items.map((it) => it.id),
      });
      setBuildMessage(
        tx(
          `"${listingBatch.displayName}" dipajang di Etalase Toko seharga ${formatMoney(listingPrice, sym)}. Pendapatan baru dicatat saat terjual & cash diterima (mulai ${formatDate(getEarliestShopSaleDate(listingDateInput || today))}).`,
          `"${listingBatch.displayName}" listed on Shop Display at ${formatMoney(listingPrice, sym)}. Cash revenue records when sold (eligible from ${formatDate(getEarliestShopSaleDate(listingDateInput || today))}).`
        )
      );
      setListingBatch(null);
    } catch (err: any) {
      setListingError(
        err?.message || tx('Gagal memajang PC rakitan ke toko.', 'Failed to list build on shop display.')
      );
    } finally {
      setListingBusy(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setDuplicatingFrom(null);
    setName('');
    setDescription('');
    setItems([
      { category: 'CPU', partName: '', qty: 1 },
      { category: 'Motherboards', partName: '', qty: 1 },
      { category: 'RAM', partName: '', qty: 2 },
      { category: 'GPU', partName: '', qty: 1 },
    ]);
    setModalOpen(true);
  };

  const openEdit = (recipe: BuildRecipeRecord) => {
    setEditing(recipe);
    setDuplicatingFrom(null);
    setName(recipe.name);
    setDescription(recipe.description || '');
    setItems(recipe.items.map((it) => ({ ...it })));
    setModalOpen(true);
  };

  const openDuplicate = (recipe: BuildRecipeRecord) => {
    const existingNames = new Set(state.recipes.map((r) => r.name.trim().toLowerCase()));
    const copyWord = tx('Salinan', 'Copy');
    let candidateName = `${recipe.name} (${copyWord})`;
    let suffix = 2;
    while (existingNames.has(candidateName.trim().toLowerCase())) {
      candidateName = `${recipe.name} (${copyWord} ${suffix})`;
      suffix += 1;
    }
    setEditing(null);
    setDuplicatingFrom(recipe.name);
    setName(candidateName);
    setDescription(recipe.description || '');
    setItems(recipe.items.map((it) => ({ ...it })));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanItems = items
      .filter((it) => it.partName.trim() !== '')
      .map((it) => ({
        category: it.category,
        partName: it.partName.trim(),
        qty: Math.max(1, Number(it.qty) || 1),
      }));
    if (!name.trim() || cleanItems.length === 0) return;

    await onSaveRecipe({
      id: editing?.id,
      name: name.trim(),
      description: description.trim() || null,
      defaultMarginPercent: editing?.defaultMarginPercent ?? 0,
      items: cleanItems,
    });
    if (duplicatingFrom) {
      setBuildMessage(
        tx(
          `Templat resep "${name.trim()}" berhasil disalin dari "${duplicatingFrom}".`,
          `Recipe template "${name.trim()}" duplicated from "${duplicatingFrom}".`
        )
      );
    }
    setDuplicatingFrom(null);
    setModalOpen(false);
  };

  const parsedBatchSalePrice = Math.max(0, Math.round(Number(batchSalePrice) || 0));

  const kanbanLaneIds: BuildKanbanColumnId[] = [
    'waiting_parts',
    'assembling',
    'ready_to_sell',
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Perakitan PC & Resep Rakitan', 'PC Builds & Build Recipes')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Pantau alur perakitan komputer dengan 3 kolom Kanban otomatis — pasang komponen satu per satu dari stok sebelum mencatat penjualan.',
              'Track custom PC builds across 3 automatic Kanban lanes — install parts one by one from stock before recording sales.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToNeeds}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <span>{tx('Buka Kebutuhan Komponen', 'Open Component Needs')}</span>
            <ArrowRight className="h-4 w-4 text-sky-500" />
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/25 transition-all active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Buat Resep Rakitan', 'Create Build Recipe')}</span>
          </button>
        </div>
      </div>

      {/* Colorful Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StaggerCard
          index={0}
          className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div>
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Proyek Rakit PC Aktif', 'Active Build Projects')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <AnimatedNumber
                value={buildBatches.length}
                formatter={(v) => `${Math.round(v)} ${tx('proyek', 'builds')}`}
              />
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-num">
              {allKanbanBuilds.waiting_parts.length} Awaiting Part ·{' '}
              {allKanbanBuilds.assembling.length} Assembling
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-sky-500/25">
            <Wrench className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard
          index={1}
          className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div>
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              Ready To Sell
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber
                value={allKanbanBuilds.ready_to_sell.length}
                formatter={(v) => `${Math.round(v)} ${tx('unit siap', 'ready')}`}
              />
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 font-num">
              {tx('Semua part terpasang & siap dijual', 'All parts installed & ready to sell')}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/25">
            <CheckCircle2 className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard
          index={2}
          className="surface-card surface-tint-violet surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div>
            <p className="text-xs sm:text-sm font-semibold text-violet-700 dark:text-violet-300">
              {tx('Templat Resep Rakitan', 'Build Recipe Templates')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-violet-600 dark:text-violet-400">
              <AnimatedNumber
                value={state.recipes.length}
                formatter={(v) => `${Math.round(v)} ${tx('templat', 'recipes')}`}
              />
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {tx('Klik Rakit Sekarang untuk mulai', 'Click Start Build to launch')}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-violet-500/25">
            <Cpu className="h-6 w-6" />
          </span>
        </StaggerCard>
      </div>

      {actionError && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-600 dark:text-rose-400">
          {actionError}
        </div>
      )}
      {buildMessage && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-700 dark:text-emerald-300">
          {buildMessage}
        </div>
      )}

      {/* Section 1: Active PC Build Workbench (Kanban & List) */}
      <section aria-label={tx('Proyek Rakit PC Aktif', 'Active PC Build Projects')} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {tx('Proyek Rakit PC Aktif', 'Active PC Build Projects')} ({filteredBuildBatches.length})
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {tx(
                'Proyek berpindah otomatis dari Awaiting Part → Assembling → Ready To Sell setiap tahap selesai.',
                'Builds move automatically from Awaiting Part → Assembling → Ready To Sell as each stage finishes.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Kanban / List View Toggle */}
            <div
              role="group"
              aria-label={tx('Mode tampilan perakitan', 'Build view mode')}
              className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-[#0B111D] p-1"
            >
              <button
                type="button"
                aria-pressed={buildViewMode === 'kanban'}
                onClick={() => setBuildViewMode('kanban')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                  buildViewMode === 'kanban'
                    ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Columns3 className="h-4 w-4" />
                <span>{tx('Papan Kanban', 'Kanban Board')}</span>
              </button>
              <button
                type="button"
                aria-pressed={buildViewMode === 'list'}
                onClick={() => setBuildViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                  buildViewMode === 'list'
                    ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <LayoutList className="h-4 w-4" />
                <span>{tx('Daftar', 'List')}</span>
              </button>
            </div>

            {buildBatches.length > 0 && (
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={buildSearch}
                  onChange={(e) => setBuildSearch(e.target.value)}
                  placeholder={tx('Cari proyek rakitan / part...', 'Search build project / part...')}
                  aria-label={tx('Cari proyek rakit PC', 'Search PC build projects')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] pl-10 pr-3.5 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            )}
          </div>
        </div>

        {filteredBuildBatches.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/80 dark:bg-[#111827]/80 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {buildBatches.length === 0
              ? tx(
                  'Belum ada proyek rakit PC aktif. Klik "Rakit Sekarang" pada salah satu resep di bawah atau tambahkan kebutuhan bertipe Perakitan PC di Kebutuhan Komponen.',
                  'No active PC build projects yet. Click "Start Build" on any recipe below or add PC Build requirements in Component Needs.'
                )
              : tx(
                  'Tidak ada proyek perakitan yang sesuai dengan kata kunci pencarian.',
                  'No active build projects match your search query.'
                )}
          </div>
        ) : buildViewMode === 'kanban' ? (
          <LayoutGroup id="builds-kanban-board">
          <motion.div layoutRoot className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {kanbanLaneIds.map((laneId) => {
              const laneBatches = kanbanBuilds[laneId];
              const isFlashing = flashLaneId === laneId;
              const laneMeta =
                laneId === 'waiting_parts'
                  ? {
                      title: 'Awaiting Part',
                      subtitle: tx(
                        'Ada part yang belum lengkap',
                        'Missing or unstocked parts'
                      ),
                      icon: Clock,
                      headerAccent:
                        'surface-tint-amber border-amber-500/35 text-amber-800 dark:text-amber-200',
                      iconBg:
                        'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-xs',
                      badgeClass: 'bg-amber-500/20 text-amber-800 dark:text-amber-200',
                      barClass: 'bg-gradient-to-r from-amber-500 to-orange-400',
                      flashClass: 'ring-2 ring-amber-400/75 shadow-lg shadow-amber-500/15',
                    }
                  : laneId === 'assembling'
                    ? {
                        title: 'Assembling',
                        subtitle: tx(
                          'Part lengkap · pasang satu per satu',
                          'Parts complete · install one by one'
                        ),
                        icon: Wrench,
                        headerAccent:
                          'surface-tint-sky border-sky-500/35 text-sky-800 dark:text-sky-200',
                        iconBg:
                          'bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-xs',
                        badgeClass: 'bg-sky-500/20 text-sky-800 dark:text-sky-200',
                        barClass: 'bg-gradient-to-r from-sky-500 to-cyan-400',
                        flashClass: 'ring-2 ring-sky-400/75 shadow-lg shadow-sky-500/15',
                      }
                    : {
                        title: 'Ready To Sell',
                        subtitle: tx(
                          'Semua part terpasang · siap dijual',
                          'All parts installed · ready to sell'
                        ),
                        icon: CheckCircle2,
                        headerAccent:
                          'surface-tint-emerald border-emerald-500/35 text-emerald-800 dark:text-emerald-200',
                        iconBg:
                          'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs',
                        badgeClass: 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200',
                        barClass: 'bg-gradient-to-r from-emerald-500 to-teal-400',
                        flashClass: 'ring-2 ring-emerald-400/75 shadow-lg shadow-emerald-500/15',
                      };
              const LaneIcon = laneMeta.icon;

              return (
                <div
                  key={laneId}
                  data-testid={`build-kanban-lane-${laneId}`}
                  className={`rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-slate-50/80 dark:bg-[#0B111D]/90 p-3.5 flex flex-col gap-3 min-h-[280px] transition-all duration-300 ${
                    isFlashing ? laneMeta.flashClass : ''
                  }`}
                >
                  <div
                    className={`rounded-xl border px-3.5 py-3 flex items-center justify-between gap-2.5 ${laneMeta.headerAccent}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${laneMeta.iconBg}`}
                      >
                        <LaneIcon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-bold leading-snug">
                          {laneMeta.title}
                        </h4>
                        <p className="text-[11px] opacity-80 leading-snug mt-0.5">
                          {laneMeta.subtitle}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-num px-2.5 py-1 rounded-lg text-xs sm:text-sm font-extrabold shrink-0 inline-flex items-center ${laneMeta.badgeClass}`}
                    >
                      <OdometerCount value={laneBatches.length} />
                    </span>
                  </div>

                  {laneBatches.length === 0 ? (
                    <div className="flex-1 rounded-xl border border-dashed border-slate-300/80 dark:border-slate-800 p-6 flex items-center justify-center text-center text-xs text-slate-400 dark:text-slate-500">
                      {tx('Belum ada proyek di kolom ini.', 'No builds in this stage.')}
                    </div>
                  ) : (
                    <motion.div layout={prefersReduced ? false : true} className="space-y-3">
                      {laneBatches.map((batch) => {
                        const pct =
                          batch.items.length > 0
                            ? Math.round((batch.doneCount / batch.items.length) * 100)
                            : 0;
                        const coveredPendingItems = batch.items.filter(
                          (it) =>
                            it.status !== 'completed' &&
                            getNeedItemShortfallStatus(it, aggregateShortfalls, state.parts)
                              .isFullyCovered
                        );
                        const needsOrderItems = batch.items.filter((it) => {
                          if (it.status === 'completed') return false;
                          const st = getNeedItemShortfallStatus(it, aggregateShortfalls, state.parts);
                          return (
                            !st.isFullyCovered &&
                            !cartItemByNeedsId.has(it.id) &&
                            !inTransitByNeedsId.has(it.id)
                          );
                        });
                        const batchBusy = busyBatchKey === batch.key;

                        return (
                          <motion.div
                            key={batch.key}
                            layoutId={`build-kanban-card-${batch.key}`}
                            layout={prefersReduced ? false : true}
                            initial={false}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              layout: { type: 'spring', stiffness: 360, damping: 30, mass: 0.85 },
                              opacity: { duration: 0.18, ease: IOS_EASE },
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 space-y-3 shadow-2xs"
                          >
                            <motion.div
                              layout={prefersReduced ? false : 'position'}
                              className="flex items-start justify-between gap-2.5"
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <span
                                  className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${laneMeta.iconBg}`}
                                >
                                  <Cpu className="h-4 w-4" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <MarqueeText
                                    as="h5"
                                    className="text-sm font-bold text-slate-900 dark:text-slate-100"
                                  >
                                    {batch.displayName}
                                  </MarqueeText>
                                  {batch.recipeName && batch.recipeName !== batch.displayName && (
                                    <MarqueeText
                                      as="p"
                                      className="text-[11px] font-medium text-sky-600 dark:text-sky-400"
                                    >
                                      {batch.recipeName}
                                    </MarqueeText>
                                  )}
                                  <p className="mt-0.5 text-xs font-num text-slate-500 dark:text-slate-400">
                                    HPP:{' '}
                                    <strong className="text-slate-800 dark:text-slate-200">
                                      {formatMoney(batch.totalHpp, sym)}
                                    </strong>
                                  </p>
                                </div>
                              </div>

                              <span
                                className={`font-num px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${laneMeta.badgeClass}`}
                              >
                                {batch.doneCount}/{batch.items.length}
                              </span>
                            </motion.div>

                            {/* Progress Bar */}
                            <div className="space-y-1">
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <AnimatedBar percent={pct} barClassName={laneMeta.barClass} />
                              </div>
                            </div>

                            {/* Parts checklist inside Kanban card */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  {tx('Daftar Komponen', 'Components')} ({batch.doneCount}/{batch.items.length})
                                </span>
                                <button
                                  type="button"
                                  disabled={batchBusy || addingPartBusy}
                                  onClick={() =>
                                    addingPartBatchKey === batch.key
                                      ? setAddingPartBatchKey(null)
                                      : openAddPartToBatch(batch.key)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 font-semibold"
                                >
                                  {addingPartBatchKey === batch.key ? (
                                    <>
                                      <X className="h-3 w-3" />
                                      <span>{tx('Tutup', 'Close')}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="h-3 w-3" />
                                      <span>{tx('Tambah Part', 'Add Part')}</span>
                                    </>
                                  )}
                                </button>
                              </div>

                              {addingPartBatchKey === batch.key && (
                                <div className="rounded-lg border border-sky-500/35 bg-sky-500/5 p-2.5 space-y-2">
                                  <SearchablePartNameSelect
                                    parts={state.parts}
                                    value={newBuildPartName}
                                    preferredCategory={newBuildPartCategory}
                                    allowClear
                                    compact
                                    onChange={(val, matched) => {
                                      setNewBuildPartName(val);
                                      if (matched) {
                                        setNewBuildPartCategory(matched.category);
                                      }
                                    }}
                                    currencySymbol={sym}
                                    placeholder={tx('Cari / ketik part...', 'Search / type part...')}
                                    ariaLabel={tx(`Tambah part untuk ${batch.displayName}`, `Add part to ${batch.displayName}`)}
                                  />
                                  <div className="grid grid-cols-12 gap-1.5 items-center">
                                    <select
                                      value={newBuildPartCategory}
                                      onChange={(e) => setNewBuildPartCategory(e.target.value)}
                                      aria-label={tx('Kategori part rakitan', 'Build part category')}
                                      className="col-span-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100"
                                    >
                                      {PART_CATEGORIES.map((c) => (
                                        <option key={c} value={c}>
                                          {c}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="number"
                                      min="1"
                                      value={newBuildPartQty}
                                      onChange={(e) => setNewBuildPartQty(e.target.value)}
                                      aria-label={tx('Jumlah part rakitan', 'Build part quantity')}
                                      className="col-span-5 font-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100"
                                    />
                                  </div>
                                  <SimilarPartWarning
                                    parts={state.parts}
                                    candidateName={newBuildPartName}
                                    currencySymbol={sym}
                                    compact
                                    onUseExistingPart={(part) => {
                                      setNewBuildPartName(part.name);
                                      setNewBuildPartCategory(part.category);
                                    }}
                                  />
                                  <div className="flex justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setAddingPartBatchKey(null)}
                                      className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                                    >
                                      {tx('Batal', 'Cancel')}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!newBuildPartName.trim() || addingPartBusy}
                                      onClick={() => handleSubmitAddPartToBatch(batch)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                                    >
                                      <Plus className="h-3 w-3" />
                                      <span>{addingPartBusy ? tx('Menyimpan...', 'Saving...') : tx('Simpan', 'Add')}</span>
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111D]/70">
                                {batch.items.map((it) => {
                                  const st = getNeedItemShortfallStatus(
                                    it,
                                    aggregateShortfalls,
                                    state.parts
                                  );
                                  const inCart = cartItemByNeedsId.get(it.id);
                                  const inTransit = inTransitByNeedsId.get(it.id);
                                  const isUsed = it.status === 'completed';
                                  const catVis = getCategoryVisual(it.category);
                                  const rowBusy = busyNeedId === it.id || batchBusy;

                                  return (
                                    <div
                                      key={it.id}
                                      className="px-2.5 py-2 space-y-1.5 text-xs"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                          className={`h-2 w-2 rounded-full shrink-0 ${catVis.dotClass}`}
                                          aria-hidden="true"
                                        />
                                        <MarqueeText
                                          as="p"
                                          className={`flex-1 font-medium ${
                                            isUsed
                                              ? 'line-through text-slate-400 dark:text-slate-500'
                                              : 'text-slate-800 dark:text-slate-200'
                                          }`}
                                        >
                                          {it.qty}× {it.partName}
                                        </MarqueeText>
                                      </div>

                                      <div className="flex items-center justify-between gap-2">
                                        <p className="text-[11px] font-num min-w-0 truncate">
                                          {isUsed ? (
                                            <span className="text-sky-600 dark:text-sky-400 font-semibold">
                                              {tx('Terpakai', 'Issued')}
                                            </span>
                                          ) : inCart ? (
                                            <span className="text-sky-600 dark:text-sky-400 font-semibold">
                                              {tx('Keranjang', 'Cart')} ({inCart.qty}×)
                                            </span>
                                          ) : inTransit ? (
                                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                              {tx('Transit', 'Transit')} · {formatDate(inTransit.arrivalDate)}
                                            </span>
                                          ) : st.isFullyCovered ? (
                                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                              {tx('Stok', 'Stock')}: {st.stock}
                                            </span>
                                          ) : (
                                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                              {tx('Kurang', 'Short')} {st.shortfall} ({tx('stok', 'stock')}{' '}
                                              {st.stock})
                                            </span>
                                          )}
                                        </p>

                                        {!isUsed && (
                                          <div className="flex items-center gap-1 shrink-0">
                                            <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-[11px] font-num">
                                              <button
                                                type="button"
                                                disabled={rowBusy || it.qty <= 1}
                                                onClick={() => handleAdjustBuildNeedQty(it, -1)}
                                                aria-label={tx(`Kurangi qty ${it.partName}`, `Decrease qty ${it.partName}`)}
                                                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded-l-md"
                                              >
                                                <Minus className="h-2.5 w-2.5" />
                                              </button>
                                              <span className="px-1.5 font-semibold text-slate-800 dark:text-slate-200">
                                                {it.qty}
                                              </span>
                                              <button
                                                type="button"
                                                disabled={rowBusy}
                                                onClick={() => handleAdjustBuildNeedQty(it, 1)}
                                                aria-label={tx(`Tambah qty ${it.partName}`, `Increase qty ${it.partName}`)}
                                                className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded-r-md"
                                              >
                                                <Plus className="h-2.5 w-2.5" />
                                              </button>
                                            </div>
                                            {batch.items.length > 1 && (
                                              <button
                                                type="button"
                                                disabled={rowBusy}
                                                onClick={() => handleRemoveBuildNeed(batch, it)}
                                                aria-label={tx(`Hapus ${it.partName} dari rakitan`, `Remove ${it.partName} from build`)}
                                                title={tx('Hapus part ini dari proyek rakit PC', 'Remove part from build')}
                                                className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-35"
                                              >
                                                <Trash2 className="h-3 w-3" />
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              disabled={!st.isFullyCovered || rowBusy}
                                              onClick={() => handleUseBuildStock(it)}
                                              aria-label={tx(
                                                `Pakai Stok ${it.partName} untuk ${batch.displayName}`,
                                                `Use Stock ${it.partName} for ${batch.displayName}`
                                              )}
                                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-35 disabled:cursor-not-allowed text-white text-[11px] font-semibold shrink-0 whitespace-nowrap"
                                            >
                                              <PackageCheck className="h-3 w-3" />
                                              <span>
                                                {busyNeedId === it.id
                                                  ? tx('...', '...')
                                                  : tx('Pakai', 'Issue')}
                                              </span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Lane Card Footer CTA */}
                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              {batch.allCompleted ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openListOnShopModal(batch)}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white text-xs font-semibold shadow-xs transition-all active:scale-95 whitespace-nowrap"
                                  >
                                    <Store className="h-3.5 w-3.5" />
                                    <span>{tx('Pajang di Toko', 'List on Shop')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSellingBatch(batch);
                                      setBatchSaleDate(today);
                                      setBatchSalePrice('');
                                      setBatchSaleError(null);
                                    }}
                                    title={tx('Catat langsung terjual tunai sekarang', 'Record direct cash sale now')}
                                    className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-all whitespace-nowrap"
                                  >
                                    <ShoppingBag className="h-3.5 w-3.5" />
                                    <span>{tx('Jual Tunai', 'Cash Sale')}</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  {coveredPendingItems.length > 0 && (
                                    <button
                                      type="button"
                                      disabled={batchBusy || busyNeedId !== null}
                                      onClick={() => handleUseAllReadyBuildStock(batch)}
                                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-all active:scale-95 whitespace-nowrap"
                                    >
                                      <PackageCheck className="h-3.5 w-3.5" />
                                      <span>
                                        {batchBusy
                                          ? tx('Memproses...', 'Issuing...')
                                          : coveredPendingItems.length === 1
                                            ? tx('Pakai Stok Siap (1)', 'Issue Ready Part (1)')
                                            : tx(
                                                `Pakai Semua Stok (${coveredPendingItems.length})`,
                                                `Issue Ready (${coveredPendingItems.length})`
                                              )}
                                      </span>
                                    </button>
                                  )}
                                  {needsOrderItems.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={onGoToNeeds}
                                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap"
                                    >
                                      <ShoppingCart className="h-3.5 w-3.5" />
                                      <span>
                                        {tx(
                                          `Beli Kurang (${needsOrderItems.length})`,
                                          `Buy Short (${needsOrderItems.length})`
                                        )}
                                      </span>
                                    </button>
                                  )}
                                </>
                              )}
                              <button
                                type="button"
                                disabled={batchBusy || busyNeedId !== null || cancellingBusy}
                                onClick={() => setCancellingBatch(batch)}
                                aria-label={tx(
                                  `Batalkan Rakit PC ${batch.displayName}`,
                                  `Cancel PC Build ${batch.displayName}`
                                )}
                                title={tx(
                                  'Batalkan proyek rakit PC beserta seluruh pemakaian part dan transaksinya',
                                  'Cancel PC build project and revert all part usages and transactions'
                                )}
                                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-rose-500/35 bg-rose-500/8 hover:bg-rose-500/15 disabled:opacity-45 text-rose-600 dark:text-rose-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>{tx('Batalkan', 'Cancel')}</span>
                              </button>
                            </div>
                          </motion.div>
                        );
                      })}
                    </motion.div>
                  )}
                </div>
              );
            })}
          </motion.div>
          </LayoutGroup>
        ) : (
          <motion.div layout className="space-y-4">
            <AnimatePresence initial={false}>
              {filteredBuildBatches.map((batch, idx) => {
                const pct =
                  batch.items.length > 0
                    ? Math.round((batch.doneCount / batch.items.length) * 100)
                    : 0;

                return (
                  <StaggerCard
                    key={batch.key}
                    index={idx}
                    layout
                    hoverLift={false}
                    hoverScale={1.006}
                    className={`surface-card rounded-2xl p-5 sm:p-6 space-y-4 ${
                      batch.allCompleted ? 'surface-tint-emerald' : 'surface-tint-sky'
                    }`}
                  >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <span
                        className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 text-white shadow-sm ${
                          batch.allCompleted
                            ? 'bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/25'
                            : 'bg-gradient-to-br from-sky-500 to-indigo-600 shadow-sky-500/25'
                        }`}
                      >
                        <Cpu className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                          {tx('Proyek Perakitan Komputer', 'PC Assembly Project')}
                        </p>
                        <MarqueeText as="h4" className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                          {batch.displayName}
                          {batch.recipeName && batch.recipeName !== batch.displayName
                            ? ` (${batch.recipeName})`
                            : ''}
                        </MarqueeText>
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 font-num">
                          {batch.doneCount} / {batch.items.length} {tx('komponen terpakai', 'parts issued')} ({pct}%) ·{' '}
                          {tx('Total HPP Rakitan:', 'Total Build COGS:')}{' '}
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatMoney(batch.totalHpp, sym)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyNeedId !== null || busyBatchKey !== null || cancellingBusy}
                          onClick={() => setCancellingBatch(batch)}
                          aria-label={tx(
                            `Batalkan Rakit PC ${batch.displayName}`,
                            `Cancel PC Build ${batch.displayName}`
                          )}
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/8 hover:bg-rose-500/15 disabled:opacity-45 text-rose-600 dark:text-rose-400 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                        >
                          <Ban className="h-4 w-4" />
                          <span>{tx('Batalkan Rakit PC', 'Cancel Build')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!batch.allCompleted}
                          onClick={() => openListOnShopModal(batch)}
                          title={
                            batch.allCompleted
                              ? tx('Pajang unit ke Etalase Toko dengan harga jual', 'Place unit on Shop Display with selling price')
                              : tx('Semua part harus terpasang sebelum dipajang', 'All parts must be installed before listing')
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap shadow-xs"
                        >
                          <Store className="h-4 w-4" />
                          <span>{tx('Pajang di Toko', 'List on Shop')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!batch.allCompleted}
                          title={
                            batch.allCompleted
                              ? tx(
                                  'Semua komponen sudah terpakai — catat langsung penjualan tunai',
                                  'All parts issued — record immediate cash sale'
                                )
                              : tx(
                                  'Semua komponen harus menggunakan stok terlebih dahulu sebelum komputer rakitan dapat dijual',
                                  'All components must be issued from stock before selling this custom build'
                                )
                          }
                          onClick={() => {
                            setSellingBatch(batch);
                            setBatchSaleDate(today);
                            setBatchSalePrice('');
                            setBatchSaleError(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap"
                        >
                          <ShoppingBag className="h-4 w-4" />
                          <span>{tx('Jual Tunai', 'Cash Sale')}</span>
                        </button>
                      </div>
                      {!batch.allCompleted && (
                        <span className="text-xs text-amber-600 dark:text-amber-400">
                          {tx('Gunakan stok semua komponen dahulu', 'Issue all parts from stock first')} ({batch.doneCount}/{batch.items.length})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <AnimatedBar
                      percent={pct}
                      barClassName={
                        batch.allCompleted
                          ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                          : 'bg-gradient-to-r from-sky-500 to-indigo-400'
                      }
                    />
                  </div>

                  {/* Components checklist with add/adjust/remove + Pakai Stok */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {tx('Daftar Kebutuhan Part Rakitan', 'Build Component Requirements')} ({batch.doneCount}/{batch.items.length})
                      </span>
                      <button
                        type="button"
                        disabled={busyBatchKey === batch.key || addingPartBusy}
                        onClick={() =>
                          addingPartBatchKey === batch.key
                            ? setAddingPartBatchKey(null)
                            : openAddPartToBatch(batch.key)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold"
                      >
                        {addingPartBatchKey === batch.key ? (
                          <>
                            <X className="h-3.5 w-3.5" />
                            <span>{tx('Tutup Form', 'Close Form')}</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5" />
                            <span>{tx('Tambah Part ke Rakitan', 'Add Part to Build')}</span>
                          </>
                        )}
                      </button>
                    </div>

                    {addingPartBatchKey === batch.key && (
                      <div className="rounded-xl border border-sky-500/35 bg-sky-500/5 p-3 space-y-2.5">
                        <p className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                          {tx(
                            'Tambah part baru ke proyek rakitan (otomatis masuk ke Kebutuhan Komponen)',
                            'Add a new part to this build project (automatically updates Component Needs)'
                          )}
                        </p>
                        <div className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-12 sm:col-span-6">
                            <SearchablePartNameSelect
                              parts={state.parts}
                              value={newBuildPartName}
                              preferredCategory={newBuildPartCategory}
                              allowClear
                              compact
                              onChange={(val, matched) => {
                                setNewBuildPartName(val);
                                if (matched) {
                                  setNewBuildPartCategory(matched.category);
                                }
                              }}
                              currencySymbol={sym}
                              placeholder={tx('Cari / ketik nama komponen...', 'Search / type component name...')}
                              ariaLabel={tx(`Tambah part untuk ${batch.displayName}`, `Add part for ${batch.displayName}`)}
                            />
                          </div>
                          <select
                            value={newBuildPartCategory}
                            onChange={(e) => setNewBuildPartCategory(e.target.value)}
                            aria-label={tx('Kategori part rakitan', 'Build part category')}
                            className="col-span-6 sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {PART_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min="1"
                            value={newBuildPartQty}
                            onChange={(e) => setNewBuildPartQty(e.target.value)}
                            aria-label={tx('Jumlah part rakitan', 'Build part qty')}
                            className="col-span-6 sm:col-span-2 font-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <SimilarPartWarning
                          parts={state.parts}
                          candidateName={newBuildPartName}
                          currencySymbol={sym}
                          compact
                          onUseExistingPart={(part) => {
                            setNewBuildPartName(part.name);
                            setNewBuildPartCategory(part.category);
                          }}
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setAddingPartBatchKey(null)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {tx('Batal', 'Cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={!newBuildPartName.trim() || addingPartBusy}
                            onClick={() => handleSubmitAddPartToBatch(batch)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>
                              {addingPartBusy
                                ? tx('Menyimpan...', 'Saving...')
                                : tx('Tambah Part', 'Add Part')}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111D]/70">
                      {batch.items.map((it) => {
                        const st = getNeedItemShortfallStatus(it, aggregateShortfalls, state.parts);
                        const inCart = cartItemByNeedsId.get(it.id);
                        const inTransit = inTransitByNeedsId.get(it.id);
                        const isUsed = it.status === 'completed';
                        const catVis = getCategoryVisual(it.category);
                        const rowBusy = busyNeedId === it.id || busyBatchKey === batch.key;

                        return (
                          <div
                            key={it.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`h-2.5 w-2.5 rounded-full shrink-0 ${catVis.dotClass}`}
                                  aria-hidden="true"
                                />
                                <MarqueeText as="p" className="font-semibold text-slate-900 dark:text-slate-100 flex-1">
                                  {it.qty}× {it.partName}
                                </MarqueeText>
                                <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${catVis.badgeClass}`}>
                                  {it.category}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-num">
                                <span className="text-slate-500 dark:text-slate-400">
                                  {tx('Stok gudang', 'Warehouse stock')}:{' '}
                                  <strong className="text-slate-700 dark:text-slate-200">{st.stock}</strong>
                                </span>
                                <span>·</span>
                                {isUsed ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-sky-600 dark:text-sky-400">
                                    <Check className="h-3.5 w-3.5" />
                                    {tx('Sudah Terpakai (HPP)', 'Issued (COGS)')}
                                  </span>
                                ) : inCart ? (
                                  <span className="font-semibold text-sky-600 dark:text-sky-400">
                                    {tx('Di Keranjang', 'In Cart')} ({inCart.qty}×)
                                    {st.shortfall > 0 ? ` · ${tx('Stok Kurang', 'Short')} ${st.shortfall}` : ''}
                                  </span>
                                ) : inTransit ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                                    <Truck className="h-3.5 w-3.5" />
                                    {tx('Dalam Pengiriman · Tiba', 'In Transit · Arrives')}{' '}
                                    {formatDate(inTransit.arrivalDate)}
                                  </span>
                                ) : st.isFullyCovered ? (
                                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                    {tx('Stok Tersedia', 'In Stock')}
                                  </span>
                                ) : st.isContestedShortfall ? (
                                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                                    {tx(
                                      `Stok Kurang (${st.shortfall} · alokasi bersama ${st.stock} unit untuk ${st.totalNeeded} kebutuhan)`,
                                      `Stock Short (${st.shortfall} · shared ${st.stock} on hand for ${st.totalNeeded} demand)`
                                    )}
                                  </span>
                                ) : (
                                  <span className="font-semibold text-amber-600 dark:text-amber-400">
                                    {tx('Stok Kurang', 'Stock Short')} ({st.shortfall})
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {!isUsed && (
                                <>
                                  <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-xs font-num">
                                    <button
                                      type="button"
                                      disabled={rowBusy || it.qty <= 1}
                                      onClick={() => handleAdjustBuildNeedQty(it, -1)}
                                      aria-label={tx(`Kurangi qty ${it.partName}`, `Decrease qty ${it.partName}`)}
                                      className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded-l-lg"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <span className="px-2 font-semibold text-slate-800 dark:text-slate-200">
                                      {it.qty}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => handleAdjustBuildNeedQty(it, 1)}
                                      aria-label={tx(`Tambah qty ${it.partName}`, `Increase qty ${it.partName}`)}
                                      className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded-r-lg"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </div>
                                  {batch.items.length > 1 && (
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => handleRemoveBuildNeed(batch, it)}
                                      aria-label={tx(`Hapus ${it.partName} dari rakitan`, `Remove ${it.partName} from build`)}
                                      title={tx('Hapus part ini dari proyek rakit PC', 'Remove part from build')}
                                      className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-35"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  {!st.isFullyCovered && !inCart && !inTransit && (
                                    <button
                                      type="button"
                                      onClick={onGoToNeeds}
                                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold whitespace-nowrap"
                                    >
                                      <ShoppingCart className="h-3.5 w-3.5" />
                                      <span>{tx('Beli di Kebutuhan', 'Buy in Needs')}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={!st.isFullyCovered || rowBusy}
                                    onClick={() => handleUseBuildStock(it)}
                                    title={
                                      !st.isFullyCovered
                                        ? st.isContestedShortfall
                                          ? tx(
                                              `Stok terbagi: butuh total ${st.totalNeeded} unit lintas pesanan & rakitan, stok gudang hanya ${st.stock} (kurang ${st.shortfall}). Lakukan pembelian terlebih dahulu.`,
                                              `Contested stock: ${st.totalNeeded} units required across orders & builds, only ${st.stock} on hand (${st.shortfall} short). Restock first.`
                                            )
                                          : tx(
                                              `Stok tidak mencukupi (kurang ${st.shortfall} unit). Lakukan pembelian terlebih dahulu di Kebutuhan Komponen.`,
                                              `Insufficient stock (${st.shortfall} short). Purchase in Component Needs first.`
                                            )
                                        : tx(
                                            `Gunakan ${it.qty} unit ${it.partName} dari Persediaan ke Perakitan`,
                                            `Issue ${it.qty} unit(s) of ${it.partName} from Inventory to Build`
                                          )
                                    }
                                    aria-label={tx(
                                      `Pakai Stok ${it.partName} untuk ${batch.displayName}`,
                                      `Use Stock ${it.partName} for ${batch.displayName}`
                                    )}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-semibold transition-all active:scale-95 whitespace-nowrap"
                                  >
                                    <PackageCheck className="h-3.5 w-3.5" />
                                    <span>
                                      {busyNeedId === it.id
                                        ? tx('Memproses...', 'Issuing...')
                                        : tx('Pakai Stok', 'Use Stock')}
                                    </span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </StaggerCard>
              );
            })}
            </AnimatePresence>
          </motion.div>
        )}
      </section>

      {/* Section 1.5: Etalase Toko (Shop Display) */}
      <section aria-label={tx('Etalase Toko — PC Dipajang', 'Shop Display — Listed PCs')} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {tx('Etalase Toko — PC Dipajang', 'Shop Display — Listed PCs')} ({shopSummary.activeCount})
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {tx(
                'Unit yang dipajang tidak langsung menjadi omzet; mulai hari kerja berikutnya Anda bisa mencatat satu atau lebih PC yang terjual tunai sebagai Pendapatan Dagang, sementara unit yang belum terjual tetap berada di etalase.',
                'Displayed units do not post revenue immediately; starting next business day you can record one or more units sold for cash as Merchandise Revenue while unsold units remain on display.'
              )}
            </p>
          </div>
          {shopSummary.activeCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {onSellMultipleShopListings && shopSummary.readyToSellCount > 1 && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs">
                  <button
                    type="button"
                    disabled={batchSellingShop}
                    onClick={() => {
                      const eligibleIds = shopSummary.activeListings
                        .filter((it) => canSellShopListingOnDate(it, today))
                        .map((it) => it.id);
                      if (selectedShopIds.length === eligibleIds.length) {
                        setSelectedShopIds([]);
                      } else {
                        setSelectedShopIds(eligibleIds);
                      }
                    }}
                    className="font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
                  >
                    {selectedShopIds.length >= 2
                      ? tx('Batal Pilih', 'Clear')
                      : tx(
                          `Pilih Semua Siap (${shopSummary.readyToSellCount})`,
                          `Select Eligible (${shopSummary.readyToSellCount})`
                        )}
                  </button>
                  {selectedShopIds.length > 0 && (
                    <button
                      type="button"
                      disabled={batchSellingShop}
                      onClick={async () => {
                        setBatchSellingShop(true);
                        try {
                          await onSellMultipleShopListings(
                            selectedShopIds.map((listingId) => ({ listingId })),
                            today
                          );
                          setSelectedShopIds([]);
                        } finally {
                          setBatchSellingShop(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      <span>
                        {batchSellingShop
                          ? tx('Mencatat...', 'Recording...')
                          : tx(
                              `Catat Terjual Tunai (${selectedShopIds.length})`,
                              `Record Cash Sale (${selectedShopIds.length})`
                            )}
                      </span>
                    </button>
                  )}
                </div>
              )}
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-num">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Total Nilai Etalase:', 'Total Display Value:')}{' '}
                </span>
                <strong className="text-amber-700 dark:text-amber-300">
                  {formatMoney(shopSummary.activeListingValue, sym)}
                </strong>
              </div>
            </div>
          )}
        </div>

        {shopSummary.activeListings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/80 dark:bg-[#111827]/80 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {tx(
              'Belum ada unit PC di etalase toko. Selesaikan perakitan di kolom Ready To Sell lalu klik "Pajang di Toko".',
              'No PCs currently on shop display. Finish a build in Ready To Sell and click "List on Shop".'
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {shopSummary.activeListings.map((item) => {
              const earliestSale = getEarliestShopSaleDate(item.listedDate);
              const canSellToday = canSellShopListingOnDate(item, today);
              const isEditing = editingShopId === item.id;
              const isBusy = shopActionBusyId === item.id || batchSellingShop;
              const isChecked = selectedShopIds.includes(item.id);
              const estProfit = item.listingPrice - item.costBasis;
              return (
                <div
                  key={item.id}
                  className="surface-card surface-tint-amber rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          {onSellMultipleShopListings && shopSummary.readyToSellCount > 1 && (
                            <input
                              type="checkbox"
                              disabled={!canSellToday || isBusy}
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedShopIds((prev) =>
                                    prev.includes(item.id) ? prev : [...prev, item.id]
                                  );
                                } else {
                                  setSelectedShopIds((prev) => prev.filter((id) => id !== item.id));
                                }
                              }}
                              aria-label={tx(`Pilih ${item.name} terjual tunai`, `Select ${item.name} cash sale`)}
                              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500"
                            />
                          )}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              item.sourceType === 'rakit'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                            }`}
                          >
                            {item.sourceType === 'rakit'
                              ? tx('PC Rakitan', 'Custom Build')
                              : tx('PC Rekondisi', 'Refurbished PC')}
                          </span>
                        </div>
                        <MarqueeText as="h4" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                          {item.name}
                        </MarqueeText>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-num text-base font-extrabold text-amber-600 dark:text-amber-400">
                          {formatMoney(item.listingPrice, sym)}
                        </p>
                        <p className="font-num text-[11px] text-emerald-600 dark:text-emerald-400">
                          {tx('Laba', 'Margin')} {formatMoney(estProfit, sym)}
                        </p>
                      </div>
                    </div>

                    {item.partsSummary && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {item.partsSummary}
                      </p>
                    )}

                    <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D]/80 px-3 py-2 flex items-center justify-between text-[11px] font-num">
                      <span className="text-slate-500 dark:text-slate-400">
                        {tx('Modal/HPP:', 'Cost Basis:')} <strong>{formatMoney(item.costBasis, sym)}</strong>
                      </span>
                      <span
                        className={`font-semibold ${
                          canSellToday
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {canSellToday
                          ? tx('Siap terjual tunai', 'Ready for cash sale')
                          : tx(`Mulai ${formatDate(earliestSale)}`, `From ${formatDate(earliestSale)}`)}
                      </span>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                      <input
                        type="number"
                        min="1"
                        value={editingShopPrice}
                        onChange={(e) => setEditingShopPrice(e.target.value)}
                        aria-label={tx(`Edit harga pajangan ${item.name}`, `Edit display price ${item.name}`)}
                        className="font-num flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          const nextPrice = Math.round(Number(editingShopPrice) || 0);
                          if (nextPrice <= 0) return;
                          setShopActionBusyId(item.id);
                          try {
                            await onUpdateShopListingPrice(item.id, nextPrice);
                            setEditingShopId(null);
                          } finally {
                            setShopActionBusyId(null);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                      >
                        {tx('Simpan', 'Save')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingShopId(null)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                      >
                        {tx('Batal', 'Cancel')}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingShopId(item.id);
                            setEditingShopPrice(String(item.listingPrice));
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>{tx('Edit Harga', 'Edit Price')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setShopActionBusyId(item.id);
                            try {
                              await onDeleteShopListing(item.id);
                            } finally {
                              setShopActionBusyId(null);
                            }
                          }}
                          title={tx('Tarik unit kembali dari etalase', 'Withdraw unit from display')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{tx('Tarik', 'Withdraw')}</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={!canSellToday || isBusy}
                        title={
                          canSellToday
                            ? tx('Catat terjual tunai sekarang', 'Record cash sale now')
                            : tx(
                                `Siap terjual paling cepat ${formatDate(earliestSale, true)}`,
                                `Eligible for sale starting ${formatDate(earliestSale, true)}`
                              )
                        }
                        onClick={async () => {
                          if (!canSellToday) return;
                          setShopActionBusyId(item.id);
                          try {
                            await onSellShopListing(item.id, today);
                          } finally {
                            setShopActionBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold whitespace-nowrap"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        <span>{tx('Catat Terjual Tunai', 'Record Cash Sale')}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Template Resep Rakitan */}
      <section aria-label={tx('Templat Resep Rakitan', 'Build Recipe Templates')} className="space-y-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {tx('Templat Resep Rakitan', 'Build Recipe Templates')} ({state.recipes.length})
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {tx(
              'Simpan templat rakitan PC. Klik "Rakit Sekarang" untuk membuat proyek rakit baru di Papan Kanban sekaligus mencatat kebutuhan komponennya.',
              'Save reusable PC build templates. Click "Start Build" to launch a Kanban build project and register part requirements.'
            )}
          </p>
        </div>

        {state.recipes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {tx(
                'Belum ada resep rakitan tersimpan. Buat templat rakitan pertama Anda.',
                'No build recipes saved yet. Create your first PC build template.'
              )}
            </p>
          </div>
        ) : (
          <motion.div layout className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <AnimatePresence initial={false}>
              {state.recipes.map((recipe, idx) => {
                const est = calculateBuildEstimate(recipe.items, state.parts, 0);
                const readyCount = est.items.filter((it) => it.available).length;
                const totalItems = est.items.length;
                const readyPct = totalItems > 0 ? Math.round((readyCount / totalItems) * 100) : 0;

                return (
                  <StaggerCard
                    key={recipe.id}
                    index={idx}
                    layout
                    className={`surface-card surface-card-interactive rounded-2xl p-5 sm:p-6 flex flex-col justify-between ${
                      readyPct === 100 ? 'surface-tint-emerald' : 'surface-tint-violet'
                    }`}
                  >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm shadow-violet-500/25">
                          <Cpu className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <MarqueeText as="h4" className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                            {recipe.name}
                          </MarqueeText>
                          {recipe.description && (
                            <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                              {recipe.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openDuplicate(recipe)}
                          title={tx(`Salin templat ${recipe.name}`, `Duplicate template ${recipe.name}`)}
                          aria-label={tx(`Salin resep ${recipe.name}`, `Duplicate recipe ${recipe.name}`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{tx('Salin Resep', 'Duplicate')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(recipe)}
                          aria-label={tx(`Edit resep ${recipe.name}`, `Edit recipe ${recipe.name}`)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingRecipe(recipe)}
                          aria-label={tx(`Hapus resep ${recipe.name}`, `Delete recipe ${recipe.name}`)}
                          className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-[#0B111D]/80 p-3 flex items-center gap-3.5">
                      <ProgressRingSvg
                        percent={readyPct}
                        size={48}
                        strokeWidth={5}
                        strokeColor={readyPct === 100 ? '#10b981' : '#f59e0b'}
                        valueClassName="text-[11px] font-extrabold text-slate-900 dark:text-slate-100"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {tx('Kesiapan Stok Komponen', 'Part Stock Readiness')}
                          </span>
                          <span
                            className={`font-num font-bold ${
                              readyPct === 100
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {readyCount}/{totalItems} {tx('komponen siap', 'parts ready')} ({readyPct}%)
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <AnimatedBar
                            percent={readyPct}
                            barClassName={
                              readyPct === 100
                                ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                                : 'bg-gradient-to-r from-amber-500 to-orange-400'
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-3.5 divide-y divide-slate-200/80 dark:divide-slate-800/80 text-xs sm:text-sm">
                      {est.items.map((item, itemIdx) => {
                        const catVis = getCategoryVisual(item.category);
                        return (
                          <div key={itemIdx} className="py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-2">
                              <span
                                className={`h-2.5 w-2.5 rounded-full shrink-0 ${catVis.dotClass}`}
                                aria-hidden="true"
                              />
                              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {item.qty}× {item.partName}
                              </span>
                              <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${catVis.badgeClass}`}>
                                {item.category}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span
                                className={`font-num text-xs font-semibold ${
                                  item.available
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {tx('Stok', 'Stock')}: {item.stock}
                              </span>
                              <span className="font-num font-bold text-slate-900 dark:text-slate-100 w-20 text-right">
                                {formatMoney(item.subtotal, sym)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs sm:text-sm">
                      <span className="text-slate-500 dark:text-slate-400">
                        {tx('Estimasi HPP:', 'Estimated COGS:')}{' '}
                      </span>
                      <span className="font-num font-extrabold text-slate-900 dark:text-slate-100">
                        {formatMoney(est.totalHpp, sym)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={orderLabels[recipe.id] ?? ''}
                        onChange={(e) =>
                          setOrderLabels((prev) => ({ ...prev, [recipe.id]: e.target.value }))
                        }
                        placeholder={tx('Nama pelanggan / pesanan...', 'Client / order label...')}
                        aria-label={tx(
                          `Pelanggan atau pesanan untuk ${recipe.name}`,
                          `Client or order label for ${recipe.name}`
                        )}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-xs sm:text-sm w-48 text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const label = orderLabels[recipe.id]?.trim();
                          await onInstantiateRecipe(recipe.id, label || recipe.name);
                          setOrderLabels((prev) => ({ ...prev, [recipe.id]: '' }));
                          setBuildMessage(
                            tx(
                              `Proyek rakitan "${label || recipe.name}" ditambahkan ke Papan Kanban Rakit PC di atas.`,
                              `Build project "${label || recipe.name}" added to the PC Build Kanban board above.`
                            )
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold transition-all active:scale-95 whitespace-nowrap shadow-xs"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{tx('Rakit Sekarang', 'Start Build')}</span>
                      </button>
                    </div>
                  </div>
                </StaggerCard>
              );
            })}
            </AnimatePresence>
          </motion.div>
        )}
      </section>

      {/* Record Build Sale Pop-Up Window */}
      <Modal
        open={Boolean(sellingBatch)}
        onClose={() => setSellingBatch(null)}
        title={tx('Catat Penjualan Komputer Rakitan', 'Record Custom PC Build Sale')}
        subtitle={
          sellingBatch
            ? tx(
                `${sellingBatch.displayName} · ${sellingBatch.items.length} komponen sudah terpakai`,
                `${sellingBatch.displayName} · ${sellingBatch.items.length} parts already issued`
              )
            : undefined
        }
        icon={<ShoppingBag className="h-4 w-4" />}
        tone="emerald"
        size="md"
        titleId="build-sale-modal-title"
        closeAriaLabel={tx('Tutup modal penjualan rakitan', 'Close build sale dialog')}
        disableBackdropClose={batchSaleBusy}
      >
        {sellingBatch && (
          <form onSubmit={handleConfirmBuildSale} className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between font-semibold text-slate-700 dark:text-slate-200">
                <span>{tx('Rincian Komponen Terpakai', 'Issued Components Summary')}</span>
                <span className="font-num">
                  {tx('HPP', 'COGS')}: {formatMoney(sellingBatch.totalHpp, sym)}
                </span>
              </div>
              <ul className="space-y-1 text-slate-600 dark:text-slate-300 max-h-36 overflow-y-auto">
                {sellingBatch.items.map((it) => (
                  <li key={it.id} className="flex items-center justify-between gap-2">
                    <MarqueeText className="flex-1">
                      {it.qty}× {it.partName}
                    </MarqueeText>
                    <span className="text-[11px] text-slate-400 shrink-0">{it.category}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="modal-build-sale-date"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Penjualan', 'Sale Date')}
                </label>
                <input
                  id="modal-build-sale-date"
                  type="date"
                  value={batchSaleDate}
                  onChange={(e) => setBatchSaleDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-build-sale-price"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx(`Harga Jual Manual (${sym})`, `Selling Price (${sym})`)}
                </label>
                <input
                  id="modal-build-sale-price"
                  type="number"
                  min="1"
                  value={batchSalePrice}
                  onChange={(e) => setBatchSalePrice(e.target.value)}
                  required
                  placeholder={tx('Nominal penjualan...', 'Sale amount...')}
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-3 flex items-center justify-between text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">
                  {tx('Estimasi Laba Kotor', 'Estimated Gross Profit')}
                </p>
                <p
                  className={`font-num text-base font-bold ${
                    parsedBatchSalePrice - sellingBatch.totalHpp >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(parsedBatchSalePrice - sellingBatch.totalHpp, sym)}
                </p>
              </div>
              <p className="text-[11px] text-right text-emerald-600 dark:text-emerald-400 max-w-[55%]">
                {tx(
                  `Masuk tunai ke Kas & Pendapatan Dagang, serta ${sellingBatch.items.length} item komponen rakitan dihapus otomatis.`,
                  `Posts cash directly to Cash & Revenue, and clears ${sellingBatch.items.length} build part requirements.`
                )}
              </p>
            </div>

            {batchSaleError && (
              <p className="text-xs font-medium text-rose-500">{batchSaleError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setSellingBatch(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={batchSaleBusy}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {batchSaleBusy
                  ? tx('Menyimpan...', 'Saving...')
                  : tx('Catat Penjualan Tunai', 'Record Cash Sale')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* List Completed Build on Shop Display Pop-Up */}
      <Modal
        open={Boolean(listingBatch)}
        onClose={() => setListingBatch(null)}
        title={tx('Pajang PC Rakitan di Toko', 'List Custom Build on Shop Display')}
        subtitle={
          listingBatch
            ? tx(
                `${listingBatch.displayName} · HPP ${formatMoney(listingBatch.totalHpp, sym)}`,
                `${listingBatch.displayName} · COGS ${formatMoney(listingBatch.totalHpp, sym)}`
              )
            : undefined
        }
        icon={<Store className="h-4 w-4" />}
        tone="amber"
        size="md"
        titleId="list-build-shop-modal-title"
        closeAriaLabel={tx('Tutup modal pajang di toko', 'Close shop display listing modal')}
        disableBackdropClose={listingBusy}
      >
        {listingBatch && (
          <form onSubmit={handleConfirmListOnShop} className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between font-semibold text-slate-700 dark:text-slate-200">
                <span>{tx('Ringkasan Komponen', 'Components Summary')}</span>
                <span className="font-num">
                  {tx('Total HPP', 'Total COGS')}: {formatMoney(listingBatch.totalHpp, sym)}
                </span>
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                {listingBatch.items.map((it) => `${it.qty}× ${it.partName}`).join(', ')}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="modal-list-build-date"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Pajang', 'Listing Date')}
                </label>
                <input
                  id="modal-list-build-date"
                  type="date"
                  value={listingDateInput}
                  onChange={(e) => setListingDateInput(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="modal-list-build-price"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx(`Harga Jual Etalase (${sym})`, `Display Price (${sym})`)}
                </label>
                <input
                  id="modal-list-build-price"
                  type="number"
                  min="1"
                  value={listingPriceInput}
                  onChange={(e) => setListingPriceInput(e.target.value)}
                  required
                  placeholder={tx('Input harga jual...', 'Enter selling price...')}
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-3.5 py-3 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Proyeksi Laba Kotor saat Terjual', 'Projected Gross Profit on Sale')}
                </span>
                <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                  {formatMoney(
                    Math.max(0, Math.round(Number(listingPriceInput) || 0)) - listingBatch.totalHpp,
                    sym
                  )}
                </span>
              </div>
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                {tx(
                  `Pendapatan dagang baru dicatat ketika PC terjual tunai & cash diterima — paling cepat mulai ${formatDate(getEarliestShopSaleDate(listingDateInput || today), true)}.`,
                  `Revenue only records when sold for cash — earliest eligible sale date is ${formatDate(getEarliestShopSaleDate(listingDateInput || today), true)}.`
                )}
              </p>
            </div>

            {listingError && <p className="text-xs font-medium text-rose-500">{listingError}</p>}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setListingBatch(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={listingBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-white text-xs font-semibold"
              >
                <Store className="h-3.5 w-3.5" />
                <span>{listingBusy ? tx('Memajang...', 'Listing...') : tx('Pajang di Toko', 'List on Shop')}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Recipe Editor Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setDuplicatingFrom(null);
          setModalOpen(false);
        }}
        title={
          editing
            ? tx('Edit Resep Rakitan', 'Edit Build Recipe')
            : duplicatingFrom
              ? tx('Salin Resep Rakitan', 'Duplicate Build Recipe')
              : tx('Buat Resep Rakitan Baru', 'Create New Build Recipe')
        }
        subtitle={
          duplicatingFrom
            ? tx(
                `Duplikasi dari "${duplicatingFrom}" — sesuaikan nama atau komponen lalu simpan sebagai templat baru.`,
                `Duplicated from "${duplicatingFrom}" — adjust the title or parts and save as a new template.`
              )
            : tx(
                'Susun daftar komponen rakitan standar agar dapat langsung dijadikan proyek rakit PC dalam satu klik.',
                'Configure a reusable component list so you can launch custom PC builds in one click.'
              )
        }
        icon={duplicatingFrom ? <Copy className="h-4 w-4" /> : <Cpu className="h-4 w-4" />}
        tone="sky"
        size="2xl"
        titleId="recipe-modal-title"
        closeAriaLabel={tx('Tutup modal resep', 'Close recipe dialog')}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label
              htmlFor="recipe-name-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Nama Rakitan', 'Build Name')}
            </label>
            <input
              id="recipe-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder={tx('Contoh: PC Gaming Entry Level', 'e.g., Entry-Level Gaming Rig')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {tx('Deskripsi (Opsional)', 'Description (Optional)')}
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tx('Target performa atau catatan perakitan...', 'Performance target or assembly notes...')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tx('Daftar Komponen per Kategori', 'Components by Category')}
              </span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [...prev, { category: 'CPU', partName: '', qty: 1 }])
                }
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                {tx('+ Tambah Baris Komponen', '+ Add Component Row')}
              </button>
            </div>

            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={it.category}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, category: e.target.value } : row
                      )
                    )
                  }
                  aria-label={tx(`Kategori baris ${idx + 1}`, `Category row ${idx + 1}`)}
                  className="col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-2 text-xs"
                >
                  {PART_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <div className="col-span-5">
                  <SearchablePartNameSelect
                    parts={state.parts}
                    value={it.partName}
                    preferredCategory={it.category}
                    allowClear
                    compact
                    onChange={(val, m) => {
                      const matched =
                        m ||
                        state.parts.find(
                          (p) => p.name.toLowerCase() === val.trim().toLowerCase()
                        );
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                partName: val,
                                ...(matched ? { category: matched.category } : {}),
                              }
                            : row
                        )
                      );
                    }}
                    currencySymbol={sym}
                    placeholder={tx('Cari / pilih nama komponen...', 'Search / select part name...')}
                    ariaLabel={tx(`Nama komponen baris ${idx + 1}`, `Part name row ${idx + 1}`)}
                  />
                </div>
                <input
                  type="number"
                  min="1"
                  value={it.qty}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) } : row
                      )
                    )
                  }
                  aria-label={tx(`Jumlah baris ${idx + 1}`, `Quantity row ${idx + 1}`)}
                  className="col-span-2 font-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label={tx(`Hapus baris ${idx + 1}`, `Remove row ${idx + 1}`)}
                  className="col-span-1 p-1.5 text-rose-500 hover:bg-rose-500/10 rounded"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <div className="col-span-12">
                  <SimilarPartWarning
                    parts={state.parts}
                    candidateName={it.partName}
                    currencySymbol={sym}
                    compact
                    onUseExistingPart={(part) =>
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, partName: part.name, category: part.category }
                            : row
                        )
                      )
                    }
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              {tx('Batal', 'Cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
            >
              {duplicatingFrom
                ? tx('Simpan Salinan Resep', 'Save Duplicated Recipe')
                : tx('Simpan Resep', 'Save Recipe')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancellingBatch)}
        title={tx('Batalkan Proyek Rakit PC?', 'Cancel PC Build Project?')}
        message={
          cancellingBatch
            ? cancellingBatch.doneCount > 0
              ? tx(
                  `Proyek rakit PC "${cancellingBatch.displayName}" akan dibatalkan. Semua ${cancellingBatch.doneCount} pemakaian part yang sudah terpasang akan dikembalikan ke Persediaan, dan transaksi pemakaian part terkait akan dihapus otomatis dari daftar Transaksi.`,
                  `PC build project "${cancellingBatch.displayName}" will be cancelled. All ${cancellingBatch.doneCount} issued part usage(s) will be restored to Inventory and their transactions removed from the Transactions list.`
                )
              : tx(
                  `Proyek rakit PC "${cancellingBatch.displayName}" akan dibatalkan dan seluruh ${cancellingBatch.items.length} kebutuhan komponennya akan dihapus.`,
                  `PC build project "${cancellingBatch.displayName}" will be cancelled and its ${cancellingBatch.items.length} queued component requirement(s) removed.`
                )
            : ''
        }
        confirmLabel={tx('Ya, Batalkan Rakit PC', 'Yes, Cancel Build')}
        cancelLabel={tx('Kembali', 'Back')}
        tone="danger"
        busy={cancellingBusy}
        onCancel={() => setCancellingBatch(null)}
        onConfirm={async () => {
          if (!cancellingBatch) return;
          setActionError(null);
          setBuildMessage(null);
          setCancellingBusy(true);
          try {
            const ids = cancellingBatch.items.map((it) => it.id);
            const label = cancellingBatch.displayName;
            await onCancelBuildBatch(ids, label);
            setCancellingBatch(null);
            setBuildMessage(
              tx(
                `Proyek rakit PC "${label}" dibatalkan; pemakaian part dikembalikan ke stok dan transaksinya dihapus.`,
                `PC build "${label}" cancelled; part usages returned to stock and transactions removed.`
              )
            );
          } catch (err: any) {
            setActionError(
              err?.message ||
                tx('Gagal membatalkan proyek rakit PC.', 'Failed to cancel PC build project.')
            );
            setCancellingBatch(null);
          } finally {
            setCancellingBusy(false);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingRecipe)}
        title={tx('Hapus Resep Rakitan?', 'Delete Build Recipe?')}
        message={
          deletingRecipe
            ? tx(
                `Resep "${deletingRecipe.name}" akan dihapus permanen. Kebutuhan komponen yang sudah dibuat sebelumnya tidak ikut terhapus.`,
                `Recipe "${deletingRecipe.name}" will be permanently removed. Previously queued component needs will remain intact.`
              )
            : ''
        }
        confirmLabel={tx('Ya, Hapus Resep', 'Delete Recipe')}
        cancelLabel={tx('Batal', 'Cancel')}
        tone="danger"
        busy={deletingBusy}
        onCancel={() => setDeletingRecipe(null)}
        onConfirm={async () => {
          if (!deletingRecipe) return;
          setDeletingBusy(true);
          try {
            await onDeleteRecipe(deletingRecipe.id);
            setDeletingRecipe(null);
          } finally {
            setDeletingBusy(false);
          }
        }}
      />
    </div>
  );
}
