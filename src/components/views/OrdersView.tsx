import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Columns3,
  Gauge,
  LayoutList,
  ListChecks,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { ServiceOrderTask } from '../../db/schema.ts';
import {
  computeAggregatePartShortfalls,
  computeOrderBudgetStatus,
  getNeedItemShortfallStatus,
  getOrderDeadlineStatus,
  getOrderWorkReadiness,
  sortOrdersByPriority,
} from '../../lib/accounting.ts';
import {
  DEFAULT_SERVICE_CATEGORIES,
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  SERVICE_ORDER_TASK_PRESETS,
} from '../../lib/constants.ts';
import { localizeOrderDeadlineLabel } from '../../lib/i18n.ts';
import {
  groupOrdersForKanban,
  type OrderKanbanColumnId,
} from '../../lib/journalAndClients.ts';
import type { NeedsItemRecord, ServiceOrderRecord, WorkshopState } from '../../lib/seedData.ts';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { CreateOrderModal } from '../CreateOrderModal.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedBar,
  AnimatedNumber,
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  IOS_SPRING,
  MarqueeText,
  OdometerCount,
  ProgressRingSvg,
  SegmentedTabs,
  StaggerCard,
  UrgentPulseDot,
} from '../MotionPrimitives.tsx';
import { SearchablePartNameSelect, SearchablePartSelect } from '../SearchablePartSelect.tsx';
import { SimilarPartWarning } from '../SimilarPartWarning.tsx';

interface OrdersViewProps {
  state: WorkshopState;
  onAddServiceCategory: (name: string) => Promise<void>;
  onDeleteServiceCategory: (name: string) => Promise<void>;
  onAddServiceTaskPreset: (label: string) => Promise<void>;
  onDeleteServiceTaskPreset: (label: string) => Promise<void>;
  onCreateServiceOrder: (input: {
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
  }) => Promise<void>;
  onUpdateServiceOrder: (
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
  ) => Promise<void>;
  onCompleteServiceOrder: (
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
  ) => Promise<void>;
  onDeleteServiceOrder: (orderId: number) => Promise<void>;
  onAddNeedsItem: (item: {
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
    jobType: 'servis';
    customerLabel: string;
    orderId: number;
  }) => Promise<void>;
  onDeleteNeedsItem: (needsId: number) => Promise<void>;
  onGoToNeeds: () => void;
}

interface CompletePartRow {
  rowId: number;
  partId: string;
  qty: string;
}

function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  if (!y || !m || !d) return baseISO;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function OrdersView({
  state,
  onAddServiceCategory,
  onDeleteServiceCategory,
  onAddServiceTaskPreset,
  onDeleteServiceTaskPreset,
  onCreateServiceOrder,
  onUpdateServiceOrder,
  onCompleteServiceOrder,
  onDeleteServiceOrder,
  onAddNeedsItem,
  onDeleteNeedsItem,
  onGoToNeeds,
}: OrdersViewProps) {
  const { lang, tx, formatDate, formatMoney, formatNum } = useLanguage();
  const prefersReduced = useReducedMotion();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;

  const orders = state.serviceOrders || [];
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const serviceCategories = useMemo(() => {
    const raw = state.settings.serviceCategories;
    return Array.isArray(raw) && raw.length > 0 ? raw : [...DEFAULT_SERVICE_CATEGORIES];
  }, [state.settings.serviceCategories]);

  const serviceTaskPresets = useMemo(() => {
    const raw = state.settings.serviceTaskPresets;
    return Array.isArray(raw) ? raw : [...SERVICE_ORDER_TASK_PRESETS];
  }, [state.settings.serviceTaskPresets]);

  // Deadline edit modal state
  const [deadlineModalOrder, setDeadlineModalOrder] = useState<ServiceOrderRecord | null>(null);
  const [editingDeadlineValue, setEditingDeadlineValue] = useState('');
  const [deadlineSaving, setDeadlineSaving] = useState(false);

  // Target & Checklist edit modal state
  const [specsModalOrder, setSpecsModalOrder] = useState<ServiceOrderRecord | null>(null);
  const [editMaxBudget, setEditMaxBudget] = useState('');
  const [editTarget3dMark, setEditTarget3dMark] = useState('');
  const [editTasks, setEditTasks] = useState<ServiceOrderTask[]>([]);
  const [editCustomTask, setEditCustomTask] = useState('');
  const [showEditAddPreset, setShowEditAddPreset] = useState(false);
  const [editNewPresetLabel, setEditNewPresetLabel] = useState('');
  const [editPresetSaving, setEditPresetSaving] = useState(false);
  const [specsSaving, setSpecsSaving] = useState(false);

  // List / Kanban & filter state
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const [flashLaneId, setFlashLaneId] = useState<OrderKanbanColumnId | null>(null);

  const triggerLaneFlash = (lane: OrderKanbanColumnId) => {
    setFlashLaneId(lane);
    window.setTimeout(() => {
      setFlashLaneId((cur) => (cur === lane ? null : cur));
    }, 900);
  };

  // Delete confirmation state
  const [deletingOrder, setDeletingOrder] = useState<ServiceOrderRecord | null>(null);

  // Complete order modal state
  const [completingOrder, setCompletingOrder] = useState<ServiceOrderRecord | null>(null);
  const [completeDate, setCompleteDate] = useState(today);
  const [serviceFee, setServiceFee] = useState('');
  const [completeCategory, setCompleteCategory] = useState('');
  const [completeNotes, setCompleteNotes] = useState('');
  const [includeParts, setIncludeParts] = useState(false);
  const [partRows, setPartRows] = useState<CompletePartRow[]>([]);
  const [extraRemoveNeedsIds, setExtraRemoveNeedsIds] = useState<number[]>([]);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [completingSubmitting, setCompletingSubmitting] = useState(false);

  // Diagnosis / Add component needs on saved orders
  const [addingNeedOrderId, setAddingNeedOrderId] = useState<number | null>(null);
  const [managingNeedsOrderId, setManagingNeedsOrderId] = useState<number | null>(null);
  const [diagPartName, setDiagPartName] = useState('');
  const [diagCategory, setDiagCategory] = useState<string>(PART_CATEGORIES[0]);
  const [diagQty, setDiagQty] = useState('1');
  const [diagBuyPrice, setDiagBuyPrice] = useState('');
  const [diagSaving, setDiagSaving] = useState(false);
  const [busyOrderNeedId, setBusyOrderNeedId] = useState<number | null>(null);

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'completed'),
    [orders]
  );
  const completedOrders = useMemo(
    () => orders.filter((o) => o.status === 'completed'),
    [orders]
  );

  const urgentDeadlinesCount = useMemo(
    () =>
      activeOrders.filter((o) => {
        const dl = getOrderDeadlineStatus(o.deadlineDate, o.status, today);
        return dl.urgency === 'overdue' || dl.urgency === 'today' || dl.urgency === 'soon';
      }).length,
    [activeOrders, today]
  );

  const activeOrderNeedsCount = useMemo(() => {
    const activeIds = new Set(activeOrders.map((o) => o.id));
    return state.needsItems.filter(
      (n) => n.orderId != null && activeIds.has(n.orderId) && n.status !== 'completed'
    ).length;
  }, [activeOrders, state.needsItems]);

  const totalCompletedRevenue = useMemo(
    () => completedOrders.reduce((sum, o) => sum + (o.serviceFee ?? 0), 0),
    [completedOrders]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = orders.filter((o) => {
      if (statusFilter === 'active' && o.status === 'completed') return false;
      if (statusFilter === 'completed' && o.status !== 'completed') return false;
      if (q) {
        const hay = `${o.customerName} ${o.serviceCategory} ${o.jobDescription} ${o.notes || ''} ${o.deadlineDate || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortOrdersByPriority(list);
  }, [orders, statusFilter, search]);

  const kanbanColumns = useMemo(
    () => groupOrdersForKanban(filteredOrders, today),
    [filteredOrders, today]
  );

  const visibleKanbanLanes: OrderKanbanColumnId[] = useMemo(() => {
    if (statusFilter === 'completed') return ['completed'];
    if (statusFilter === 'all') {
      return ['waiting_delivery', 'ready_to_start', 'in_progress', 'completed'];
    }
    return ['waiting_delivery', 'ready_to_start', 'in_progress'];
  }, [statusFilter]);

  const findMatchedPart = (partName: string) =>
    state.parts.find((p) => p.name.trim().toLowerCase() === partName.trim().toLowerCase());

  const aggregateShortfalls = useMemo(
    () =>
      computeAggregatePartShortfalls(
        state.needsItems,
        state.parts,
        state.cartItems || [],
        state.pendingDeliveries || []
      ),
    [state.needsItems, state.parts, state.cartItems, state.pendingDeliveries]
  );

  const getOrderNeeds = (orderId: number): NeedsItemRecord[] =>
    state.needsItems.filter((n) => n.orderId === orderId);

  const managingNeedsOrder = useMemo(
    () =>
      managingNeedsOrderId != null
        ? orders.find((o) => o.id === managingNeedsOrderId && o.status !== 'completed') ?? null
        : null,
    [orders, managingNeedsOrderId]
  );

  const resetDiagForm = () => {
    setDiagPartName('');
    setDiagCategory(PART_CATEGORIES[0]);
    setDiagQty('1');
    setDiagBuyPrice('');
  };

  const openInlineAddNeed = (orderId: number) => {
    setAddingNeedOrderId(orderId);
    resetDiagForm();
  };

  const openManageNeedsModal = (orderId: number) => {
    setAddingNeedOrderId(null);
    setManagingNeedsOrderId(orderId);
    resetDiagForm();
  };

  const handleAddOrderNeedSubmit = async (
    order: ServiceOrderRecord,
    closeInlineOnSuccess: boolean
  ) => {
    const cleanName = diagPartName.trim();
    if (!cleanName || diagSaving) return;
    const qty = Math.max(1, Math.round(Number(diagQty) || 1));
    const matched = findMatchedPart(cleanName);
    const parsedPrice = Number(diagBuyPrice);
    const buyPrice =
      Number.isFinite(parsedPrice) && parsedPrice > 0
        ? Math.round(parsedPrice)
        : matched?.buyPrice ?? null;

    setDiagSaving(true);
    try {
      await onAddNeedsItem({
        category: diagCategory || matched?.category || PART_CATEGORIES[0],
        partName: cleanName,
        qty,
        buyPrice,
        jobType: 'servis',
        customerLabel: order.customerName,
        orderId: order.id,
      });
      resetDiagForm();
      if (closeInlineOnSuccess) {
        setAddingNeedOrderId(null);
      }
    } finally {
      setDiagSaving(false);
    }
  };

  const handleDeleteOrderNeed = async (needsId: number) => {
    if (busyOrderNeedId !== null) return;
    setBusyOrderNeedId(needsId);
    try {
      await onDeleteNeedsItem(needsId);
    } finally {
      setBusyOrderNeedId(null);
    }
  };

  const openSpecsModal = (order: ServiceOrderRecord) => {
    setSpecsModalOrder(order);
    setEditMaxBudget(order.maxBudget ? String(order.maxBudget) : '');
    setEditTarget3dMark(order.target3dMark ? String(order.target3dMark) : '');
    setEditTasks(Array.isArray(order.tasks) ? order.tasks.map((t) => ({ ...t })) : []);
    setEditCustomTask('');
    setShowEditAddPreset(false);
    setEditNewPresetLabel('');
  };

  const handleInlineToggleTask = async (order: ServiceOrderRecord, taskId: string) => {
    const currentTasks = Array.isArray(order.tasks) ? order.tasks : [];
    const nextTasks = currentTasks.map((t) =>
      t.id === taskId ? { ...t, done: !t.done } : t
    );
    await onUpdateServiceOrder(order.id, { tasks: nextTasks });
  };

  const handleInlineDeleteTask = async (order: ServiceOrderRecord, taskId: string) => {
    const currentTasks = Array.isArray(order.tasks) ? order.tasks : [];
    const nextTasks = currentTasks.filter((t) => t.id !== taskId);
    await onUpdateServiceOrder(order.id, { tasks: nextTasks });
  };

  const handleSaveEditNewPreset = async () => {
    const clean = editNewPresetLabel.trim();
    if (!clean) return;
    setEditPresetSaving(true);
    try {
      await onAddServiceTaskPreset(clean);
      setEditTasks((prev) =>
        prev.some((t) => t.label.toLowerCase() === clean.toLowerCase())
          ? prev
          : [
              ...prev,
              {
                id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                label: clean,
                done: false,
              },
            ]
      );
      setEditNewPresetLabel('');
      setShowEditAddPreset(false);
    } finally {
      setEditPresetSaving(false);
    }
  };

  const openCompleteModal = (order: ServiceOrderRecord) => {
    if (order.status === 'pending' && !getOrderWorkReadiness(order.orderDate, today).canStartWork) {
      return;
    }
    setCompleteError(null);
    setCompletingOrder(order);
    setCompleteDate(today);
    setServiceFee('');
    setCompleteCategory(order.serviceCategory);
    setCompleteNotes(order.notes || '');

    const linkedNeeds = getOrderNeeds(order.id);
    const pendingLinked = linkedNeeds.filter((n) => n.status !== 'completed');

    const prefilledRows: CompletePartRow[] = [];
    let counter = 1;
    for (const need of pendingLinked) {
      const matched = findMatchedPart(need.partName);
      if (matched && matched.stock > 0) {
        prefilledRows.push({
          rowId: counter++,
          partId: String(matched.id),
          qty: String(need.qty),
        });
      }
    }

    setIncludeParts(prefilledRows.length > 0);
    setPartRows(
      prefilledRows.length > 0 ? prefilledRows : [{ rowId: 1, partId: '', qty: '1' }]
    );
    setExtraRemoveNeedsIds([]);
  };

  const otherPendingServiceNeeds = useMemo(() => {
    if (!completingOrder) return [];
    return state.needsItems.filter(
      (n) =>
        n.status !== 'completed' &&
        n.orderId !== completingOrder.id &&
        (n.jobType === 'servis' || (!n.jobType && !n.recipeName && !n.usedPcId))
    );
  }, [completingOrder, state.needsItems]);

  const handlePullOtherNeedIntoComplete = (needIdStr: string) => {
    if (!needIdStr) return;
    const needId = Number(needIdStr);
    const need = state.needsItems.find((n) => n.id === needId);
    if (!need) return;

    setExtraRemoveNeedsIds((prev) => Array.from(new Set([...prev, need.id])));
    const matched = findMatchedPart(need.partName);
    if (matched) {
      setIncludeParts(true);
      setPartRows((prev) => {
        const hasBlankOnly = prev.length === 1 && prev[0].partId === '';
        const nextRow: CompletePartRow = {
          rowId: (prev[prev.length - 1]?.rowId ?? 0) + 1,
          partId: String(matched.id),
          qty: String(need.qty),
        };
        return hasBlankOnly ? [nextRow] : [...prev, nextRow];
      });
    }
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingOrder) return;
    setCompleteError(null);

    const parsedFee = Math.round(Number(serviceFee) || 0);
    if (!Number.isFinite(parsedFee) || parsedFee <= 0) {
      setCompleteError(
        tx(
          'Masukkan nominal pendapatan jasa lebih dari 0.',
          'Please enter a service revenue amount greater than 0.'
        )
      );
      return;
    }

    let usedPartsPayload: Array<{ partId: number; partName: string; qty: number }> | undefined;
    if (includeParts) {
      const validRows = partRows.filter((r) => r.partId !== '');
      if (validRows.length > 0) {
        const qtyTotals = new Map<number, number>();
        const built: Array<{ partId: number; partName: string; qty: number }> = [];
        for (const row of validRows) {
          const p = state.parts.find((item) => String(item.id) === row.partId);
          if (!p) continue;
          const q = Math.max(1, Math.floor(Number(row.qty) || 1));
          const acc = (qtyTotals.get(p.id) ?? 0) + q;
          if (acc > p.stock) {
            setCompleteError(
              tx(
                `Stok "${p.name}" tidak mencukupi (tersedia ${p.stock}, diminta ${acc}).`,
                `Insufficient stock for "${p.name}" (${p.stock} available, ${acc} requested).`
              )
            );
            return;
          }
          qtyTotals.set(p.id, acc);
          built.push({ partId: p.id, partName: p.name, qty: q });
        }
        usedPartsPayload = built;
      }
    }

    setCompletingSubmitting(true);
    try {
      const linkedCount = getOrderNeeds(completingOrder.id).length + extraRemoveNeedsIds.length;
      await onCompleteServiceOrder(completingOrder.id, {
        date: completeDate,
        serviceFee: parsedFee,
        category: completeCategory.trim() || completingOrder.serviceCategory,
        usedParts: usedPartsPayload,
        removeNeedsIds: extraRemoveNeedsIds,
        notes: completeNotes.trim() || null,
      });

      const feeText = formatMoney(parsedFee, sym);
      setBanner(
        lang === 'en'
          ? `Order "${completingOrder.customerName}" completed! Service revenue of ${feeText} recorded to Cash${
              usedPartsPayload && usedPartsPayload.length > 0
                ? ` along with ${usedPartsPayload.length} component usage(s) (COGS)`
                : ''
            }${linkedCount > 0 ? `, and ${linkedCount} linked component requirement(s) were automatically removed.` : '.'}`
          : `Pesanan "${completingOrder.customerName}" selesai. Pendapatan jasa sebesar ${feeText} dicatat ke Kas${
              usedPartsPayload && usedPartsPayload.length > 0
                ? ` beserta ${usedPartsPayload.length} pemakaian komponen (HPP)`
                : ''
            }${linkedCount > 0 ? `, serta ${linkedCount} daftar kebutuhan komponen terkait otomatis dihapus.` : '.'}`
      );
      triggerLaneFlash('completed');
      setCompletingOrder(null);
    } catch (err: any) {
      setCompleteError(
        err?.message ||
          tx('Gagal menyelesaikan pesanan pelanggan.', 'Failed to complete client order.')
      );
    } finally {
      setCompletingSubmitting(false);
    }
  };

  const completingLinkedNeeds = completingOrder ? getOrderNeeds(completingOrder.id) : [];
  const completingAlreadyUsedNeeds = completingLinkedNeeds.filter((n) => n.status === 'completed');
  const completingPendingNeeds = completingLinkedNeeds.filter((n) => n.status !== 'completed');

  const estimatedPartsHpp = useMemo(() => {
    if (!includeParts) return 0;
    return partRows.reduce((sum, r) => {
      const m = state.parts.find((p) => String(p.id) === r.partId);
      if (!m) return sum;
      return sum + m.buyPrice * Math.max(1, Number(r.qty) || 1);
    }, 0);
  }, [includeParts, partRows, state.parts]);

  const parsedCompleteFee = Math.max(0, Math.round(Number(serviceFee) || 0));

  const deadlinePresets = [
    { label: tx('Hari Ini', 'Today'), value: today },
    { label: tx('Besok (H-1)', 'Tomorrow (+1d)'), value: addDaysISO(today, 1) },
    { label: tx('+3 Hari', '+3 Days'), value: addDaysISO(today, 3) },
    { label: tx('+7 Hari', '+7 Days'), value: addDaysISO(today, 7) },
  ];

  return (
    <div className="space-y-7">
      {/* Header + Primary Pop-Up CTA */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Pesanan Pelanggan (Servis)', 'Client Service Orders')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Catat pesanan servis dari pelanggan, pantau kesiapan komponen dan tenggat waktu, lalu selesaikan pencatatan jasa melalui jendela dialog.',
              'Record incoming client service requests, track component readiness and deadlines, and finalize service revenue via the completion modal.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 shadow-sm shadow-sky-500/25"
        >
          <Plus className="h-4 w-4" />
          <span>{tx('Tambah Pesanan Baru', 'New Client Order')}</span>
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StaggerCard index={0} className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Pesanan Aktif (Menunggu / Dikerjakan)', 'Active Orders (Pending / In Progress)')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <AnimatedNumber value={activeOrders.length} formatter={(v) => formatNum(v)} />
            </p>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {activeOrders.filter((o) => o.status === 'in_progress').length}{' '}
              {tx('dikerjakan', 'in progress')} ·{' '}
              {activeOrders.filter((o) => o.status === 'pending').length}{' '}
              {tx('menunggu', 'pending')}
              {urgentDeadlinesCount > 0 ? (
                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                  {' '}
                  · {urgentDeadlinesCount} {tx('mendekati tenggat', 'approaching deadline')}
                </span>
              ) : null}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25 flex items-center justify-center shrink-0">
            <Wrench className="h-5 w-5" />
          </span>
        </StaggerCard>

        <StaggerCard index={1} className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Kebutuhan Komponen Pesanan Aktif', 'Active Order Component Needs')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              <AnimatedNumber
                value={activeOrderNeedsCount}
                formatter={(v) => `${formatNum(v)} ${tx('item', v === 1 ? 'item' : 'items')}`}
              />
            </p>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {tx(
                'Otomatis terhapus saat pesanan diselesaikan',
                'Automatically cleared once the order is completed'
              )}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 flex items-center justify-center shrink-0">
            <ClipboardList className="h-5 w-5" />
          </span>
        </StaggerCard>

        <StaggerCard index={2} className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Pesanan Selesai & Pendapatan Jasa', 'Completed Orders & Service Revenue')}
            </p>
            <p className="font-num mt-2 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber
                value={totalCompletedRevenue}
                formatter={(v) => formatMoney(v, sym)}
              />
            </p>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {completedOrders.length}{' '}
              {tx('pesanan telah diselesaikan', completedOrders.length === 1 ? 'order completed' : 'orders completed')}
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 flex items-center justify-center shrink-0">
            <CheckCircle2 className="h-5 w-5" />
          </span>
        </StaggerCard>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          {banner}
        </div>
      )}

      {/* Filter, View Mode Toggle & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          layoutId="orders-status-tabs"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { id: 'active', label: tx('Perlu Ditindaklanjuti', 'Action Required'), count: activeOrders.length },
            { id: 'completed', label: tx('Selesai', 'Completed'), count: completedOrders.length },
            { id: 'all', label: tx('Semua', 'All'), count: orders.length },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111827] p-1 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                viewMode === 'list'
                  ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <LayoutList className="h-4 w-4" />
              <span>{tx('Daftar', 'List')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              aria-pressed={viewMode === 'kanban'}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                viewMode === 'kanban'
                  ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Columns3 className="h-4 w-4" />
              <span>{tx('Papan Kanban', 'Kanban Board')}</span>
            </button>
          </div>

          <div className="relative flex-1 sm:w-72">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx('Cari pelanggan, kategori, pekerjaan...', 'Search client, category, job...')}
              aria-label={tx('Cari pesanan pelanggan', 'Search client orders')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Orders List / Kanban Board */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] p-10 text-center">
          <ClipboardCheck className="mx-auto h-8 w-8 text-slate-400 mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {orders.length === 0
              ? tx('Belum ada pesanan pelanggan yang tercatat.', 'No client orders have been recorded yet.')
              : tx(
                  'Tidak ada pesanan pelanggan yang sesuai dengan filter ini.',
                  'No client orders match the current filter.'
                )}
          </p>
          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>
              {orders.length === 0
                ? tx('Tambah Pesanan Pertama', 'Create First Order')
                : tx('Tambah Pesanan Baru', 'New Client Order')}
            </span>
          </button>
        </div>
      ) : viewMode === 'kanban' ? (
        <LayoutGroup id="orders-kanban-board">
        <motion.div
          layoutRoot
          className={`grid grid-cols-1 gap-4 ${
            visibleKanbanLanes.length === 1
              ? 'lg:grid-cols-1 max-w-2xl'
              : visibleKanbanLanes.length === 4
                ? 'md:grid-cols-2 xl:grid-cols-4'
                : 'lg:grid-cols-3'
          }`}
        >
          {visibleKanbanLanes.map((laneId) => {
            const laneOrders = kanbanColumns[laneId];
            const laneMeta =
                  laneId === 'waiting_delivery'
                    ? {
                        title: tx('Menunggu Pengiriman', 'Awaiting Delivery'),
                        subtitle: tx('Tiba 1 hari kerja', 'Arrives in 1 business day'),
                        icon: Truck,
                        headerAccent: 'surface-tint-amber border-amber-500/35 text-amber-800 dark:text-amber-200',
                        iconBg: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-xs',
                        badgeClass: 'bg-amber-500/20 text-amber-800 dark:text-amber-200',
                      }
                    : laneId === 'ready_to_start'
                      ? {
                          title: tx('Siap Dikerjakan', 'Ready to Work'),
                          subtitle: tx('Unit tiba, belum dimulai', 'Unit delivered, queued'),
                          icon: Clock,
                          headerAccent: 'surface-tint-indigo border-indigo-500/35 text-indigo-800 dark:text-indigo-200',
                          iconBg: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xs',
                          badgeClass: 'bg-indigo-500/20 text-indigo-800 dark:text-indigo-200',
                        }
                      : laneId === 'in_progress'
                        ? {
                            title: tx('Sedang Dikerjakan', 'In Progress'),
                            subtitle: tx('Pengerjaan & uji coba aktif', 'Active assembly & testing'),
                            icon: Wrench,
                            headerAccent: 'surface-tint-sky border-sky-500/35 text-sky-800 dark:text-sky-200',
                            iconBg: 'bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-xs',
                            badgeClass: 'bg-sky-500/20 text-sky-800 dark:text-sky-200',
                          }
                        : {
                            title: tx('Selesai', 'Completed'),
                            subtitle: tx('Pendapatan jasa tercatat', 'Service fee recorded'),
                            icon: CheckCircle2,
                            headerAccent: 'surface-tint-emerald border-emerald-500/35 text-emerald-800 dark:text-emerald-200',
                            iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs',
                            badgeClass: 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200',
                          };
            const LaneIcon = laneMeta.icon;

            return (
              <div
                key={laneId}
                className={`rounded-2xl border p-4 flex flex-col gap-3.5 min-h-[280px] transition-shadow duration-300 ${
                  flashLaneId === laneId
                    ? 'border-sky-400/75 ring-2 ring-sky-400/35 bg-sky-500/5 dark:bg-sky-500/8'
                    : 'border-slate-200/90 dark:border-slate-800/90 bg-slate-50/80 dark:bg-[#0B111D]/90'
                }`}
              >
                <div className={`rounded-xl border px-3.5 py-3 flex items-center justify-between gap-2.5 ${laneMeta.headerAccent}`}>
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${laneMeta.iconBg}`}>
                      <LaneIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <MarqueeText as="h3" className="text-sm font-bold">
                        {laneMeta.title}
                      </MarqueeText>
                      <MarqueeText as="p" className="text-xs opacity-80">
                        {laneMeta.subtitle}
                      </MarqueeText>
                    </div>
                  </div>
                  <span className={`font-num px-2.5 py-1 rounded-lg text-xs sm:text-sm font-extrabold shrink-0 inline-flex items-center ${laneMeta.badgeClass}`}>
                    <OdometerCount value={laneOrders.length} />
                  </span>
                </div>

                {laneOrders.length === 0 ? (
                  <div className="flex-1 rounded-xl border border-dashed border-slate-300/80 dark:border-slate-800 p-6 flex items-center justify-center text-center text-xs text-slate-400 dark:text-slate-500">
                    {tx('Belum ada pesanan di kolom ini.', 'No orders in this stage.')}
                  </div>
                ) : (
                  <motion.div layout={prefersReduced ? false : true} className="space-y-3">
                    {laneOrders.map((order) => {
                      const linkedNeeds = getOrderNeeds(order.id);
                      const isCompleted = order.status === 'completed';
                      const readiness = getOrderWorkReadiness(order.orderDate, today);
                      const dl = getOrderDeadlineStatus(order.deadlineDate, order.status, today);
                      const orderTasks = Array.isArray(order.tasks) ? order.tasks : [];
                      const doneTasksCount = orderTasks.filter((t) => t.done).length;
                      const readyNeedsCount = linkedNeeds.filter((need) => {
                        if (need.status === 'completed') return true;
                        return getNeedItemShortfallStatus(need, aggregateShortfalls, state.parts)
                          .isFullyCovered;
                      }).length;
                      const readinessPct =
                        linkedNeeds.length > 0
                          ? Math.round((readyNeedsCount / linkedNeeds.length) * 100)
                          : 100;
                      const budget = computeOrderBudgetStatus({
                        order,
                        linkedNeeds,
                        parts: state.parts,
                      });

                      return (
                        <motion.div
                          key={order.id}
                          layoutId={`order-kanban-card-${order.id}`}
                          layout={prefersReduced ? false : true}
                          initial={false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            layout: { type: 'spring', stiffness: 360, damping: 30, mass: 0.85 },
                            opacity: { duration: 0.18, ease: IOS_EASE },
                          }}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 space-y-2.5 shadow-2xs"
                        >
                          <motion.div
                            layout={prefersReduced ? false : 'position'}
                            className="flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 font-num">
                                #{order.id} · {formatDate(order.orderDate)}
                              </p>
                              <MarqueeText as="h4" className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                                {order.customerName}
                              </MarqueeText>
                              <p className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                                {order.serviceCategory}
                              </p>
                            </div>
                            {!isCompleted && (
                              <button
                                type="button"
                                onClick={() => setDeletingOrder(order)}
                                aria-label={tx(`Hapus pesanan ${order.customerName}`, `Delete order ${order.customerName}`)}
                                className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </motion.div>

                          {order.jobDescription?.trim() && (
                            <MarqueeText as="p" className="text-xs text-slate-600 dark:text-slate-300">
                              {order.jobDescription}
                            </MarqueeText>
                          )}

                          {!isCompleted && (
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1 font-num font-semibold ${
                                  dl.urgency === 'overdue' || dl.urgency === 'today'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : dl.urgency === 'soon'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {(dl.urgency === 'overdue' || dl.urgency === 'today') && (
                                  <UrgentPulseDot tone="rose" />
                                )}
                                <CalendarClock className="h-3 w-3 shrink-0" />
                                <span>
                                  {dl.urgency !== 'none'
                                    ? localizeOrderDeadlineLabel(dl, order.deadlineDate, lang)
                                    : tx('Tanpa tenggat', 'No deadline')}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeadlineModalOrder(order);
                                  setEditingDeadlineValue(order.deadlineDate || today);
                                }}
                                className="font-semibold text-sky-600 dark:text-sky-400 hover:underline shrink-0"
                              >
                                {tx('Tenggat', 'Deadline')}
                              </button>
                            </div>
                          )}

                          {/* Tasks & Parts Compact Progress */}
                          <div className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
                            {orderTasks.length > 0 && (
                              <div className="flex items-center justify-between gap-2 text-[11px] font-num">
                                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                                  <ListChecks className="h-3 w-3 text-sky-500" />
                                  {doneTasksCount}/{orderTasks.length} {tx('tugas', 'tasks')}
                                </span>
                                <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                  <AnimatedBar
                                    percent={Math.round((doneTasksCount / orderTasks.length) * 100)}
                                    barClassName={
                                      doneTasksCount === orderTasks.length ? 'bg-emerald-500' : 'bg-sky-500'
                                    }
                                  />
                                </div>
                              </div>
                            )}
                            {linkedNeeds.length > 0 && !isCompleted && (
                              <div className="flex items-center justify-between gap-2 text-[11px] font-num">
                                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                                  <ClipboardList className="h-3 w-3 text-amber-500" />
                                  {readyNeedsCount}/{linkedNeeds.length} {tx('komponen siap', 'parts ready')}
                                </span>
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                  {readinessPct}%
                                </span>
                              </div>
                            )}
                            {(budget.maxBudget != null || (order.target3dMark != null && order.target3dMark > 0)) && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-num">
                                {budget.maxBudget != null && (
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold ${
                                      budget.status === 'over'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    <Wallet className="h-3 w-3" />
                                    {formatMoney(budget.maxBudget, sym)}
                                  </span>
                                )}
                                {order.target3dMark != null && order.target3dMark > 0 && (
                                  <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
                                    <Gauge className="h-3 w-3" />
                                    3DMark {formatNum(order.target3dMark)}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Lane Action Buttons */}
                          {isCompleted ? (
                            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between text-xs">
                              <span className="text-slate-500 dark:text-slate-400">
                                {tx('Jasa Tercatat', 'Service Fee')}
                              </span>
                              <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                                {formatMoney(order.serviceFee ?? 0, sym)}
                              </span>
                            </div>
                          ) : laneId === 'waiting_delivery' ? (
                            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                                <Truck className="h-3 w-3 shrink-0" />
                                {tx('Siap', 'Ready')} {formatDate(readiness.earliestWorkDate)}
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openManageNeedsModal(order.id)}
                                  className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>{tx('Part', 'Parts')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openSpecsModal(order)}
                                  className="inline-flex items-center gap-1 font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                  <span>{tx('Target & Tugas', 'Specs')}</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5">
                                {laneId === 'ready_to_start' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      triggerLaneFlash('in_progress');
                                      onUpdateServiceOrder(order.id, { status: 'in_progress' });
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-[11px] font-semibold"
                                  >
                                    <Play className="h-3 w-3" />
                                    <span>{tx('Mulai', 'Start')}</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      triggerLaneFlash('ready_to_start');
                                      onUpdateServiceOrder(order.id, { status: 'pending' });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <RotateCcw className="h-3 w-3 text-amber-500" />
                                    <span>{tx('Siap', 'Ready')}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openManageNeedsModal(order.id)}
                                  title={tx('Tambah atau kelola part hasil diagnosa', 'Add or manage diagnosed component needs')}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] font-semibold"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>{tx('Part', 'Parts')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openSpecsModal(order)}
                                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-500"
                                  title={tx('Atur Target & Tugas', 'Edit Targets & Tasks')}
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                </button>
                              </div>

                              <button
                                type="button"
                                onClick={() => openCompleteModal(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>{tx('Selesaikan', 'Complete')}</span>
                              </button>
                            </div>
                          )}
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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <AnimatePresence mode="popLayout" initial={false}>
            {filteredOrders.map((order, idx) => {
              const linkedNeeds = getOrderNeeds(order.id);
              const isCompleted = order.status === 'completed';
              const readiness = getOrderWorkReadiness(order.orderDate, today);
              const isWaitingDelivery = order.status === 'pending' && readiness.isWaitingDelivery;
              const dl = getOrderDeadlineStatus(order.deadlineDate, order.status, today);
              const readyNeedsCount = linkedNeeds.filter((need) => {
                if (need.status === 'completed') return true;
                return getNeedItemShortfallStatus(need, aggregateShortfalls, state.parts)
                  .isFullyCovered;
              }).length;
              const readinessPct =
                linkedNeeds.length > 0
                  ? Math.round((readyNeedsCount / linkedNeeds.length) * 100)
                  : 100;

              const cardBorderClass =
                !isCompleted && (dl.urgency === 'overdue' || dl.urgency === 'today')
                  ? 'border-rose-500/45 dark:border-rose-500/40'
                  : !isCompleted && dl.urgency === 'soon'
                    ? 'border-amber-500/45 dark:border-amber-500/40'
                    : 'border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700';

              return (
                <StaggerCard
                  key={order.id}
                  index={idx}
                  layout
                  className={`surface-card rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-4 transition-colors ${cardBorderClass}`}
                >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-[13px] font-medium text-slate-500 dark:text-slate-400">
                        {tx('Pesanan', 'Order')} #{order.id} · {formatDate(order.orderDate)} ·{' '}
                        <span className="font-semibold text-sky-600 dark:text-sky-400">
                          {order.serviceCategory}
                        </span>
                      </p>
                      <MarqueeText as="h3" className="mt-1 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                        {order.customerName}
                      </MarqueeText>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                        isCompleted
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : order.status === 'in_progress'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : order.status === 'in_progress' ? (
                        <Wrench className="h-3.5 w-3.5" />
                      ) : isWaitingDelivery ? (
                        <Truck className="h-3.5 w-3.5" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isCompleted
                          ? `${tx('Selesai', 'Completed')} (${formatDate(order.completedDate || order.orderDate)})`
                          : order.status === 'in_progress'
                            ? tx('Sedang Dikerjakan', 'In Progress')
                            : isWaitingDelivery
                              ? tx('Menunggu Pengiriman', 'Awaiting Delivery')
                              : tx('Menunggu Tindak Lanjut', 'Pending Action')}
                      </span>
                    </span>
                  </div>

                  {isWaitingDelivery && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
                      <Truck className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {tx(
                          'Unit PC dalam pengiriman (1 hari kerja) · Siap dikerjakan',
                          'PC unit in transit (1 business day) · Ready for work'
                        )}{' '}
                        <strong className="font-num">
                          {formatDate(readiness.earliestWorkDate, true)}
                        </strong>
                      </span>
                    </div>
                  )}

                  {/* Deadline Indicator -> Opens Deadline Pop-Up */}
                  {!isCompleted ? (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      {dl.urgency !== 'none' ? (
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold font-num ${
                            dl.urgency === 'overdue' || dl.urgency === 'today'
                              ? 'text-rose-600 dark:text-rose-400'
                              : dl.urgency === 'soon'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {dl.urgency === 'overdue' || dl.urgency === 'today' ? (
                            <span className="inline-flex items-center gap-1.5">
                              <UrgentPulseDot tone="rose" />
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            </span>
                          ) : (
                            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>{localizeOrderDeadlineLabel(dl, order.deadlineDate, lang)}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500">
                          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                          <span>{tx('Tanpa batas tenggat waktu', 'No deadline set')}</span>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDeadlineModalOrder(order);
                          setEditingDeadlineValue(order.deadlineDate || today);
                        }}
                        className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                      >
                        {order.deadlineDate
                          ? tx('Ubah Tenggat', 'Edit Deadline')
                          : tx('+ Atur Tenggat', '+ Set Deadline')}
                      </button>
                    </div>
                  ) : (
                    dl.urgency !== 'none' && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-num text-slate-500 dark:text-slate-400">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span>{localizeOrderDeadlineLabel(dl, order.deadlineDate, lang)}</span>
                      </p>
                    )
                  )}

                  {order.jobDescription?.trim() && (
                    <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                      {order.jobDescription}
                    </p>
                  )}
                  {order.notes && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tx('Catatan:', 'Notes:')} {order.notes}
                    </p>
                  )}

                  {(() => {
                    const orderTasks = Array.isArray(order.tasks) ? order.tasks : [];
                    const doneTasksCount = orderTasks.filter((t) => t.done).length;
                    const budget = computeOrderBudgetStatus({
                      order,
                      linkedNeeds,
                      parts: state.parts,
                    });
                    const hasBudget = budget.maxBudget != null;
                    const has3dMark = order.target3dMark != null && order.target3dMark > 0;

                    return (
                      <div className="space-y-2.5">
                        {(has3dMark || hasBudget) && (
                          <div
                            className={`rounded-lg border px-3 py-2.5 space-y-2 text-xs ${
                              budget.status === 'over'
                                ? 'border-rose-500/40 bg-rose-500/8'
                                : budget.status === 'near'
                                  ? 'border-amber-500/40 bg-amber-500/8'
                                  : 'border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {hasBudget ? (
                                <span className="inline-flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                                  <ProgressRingSvg
                                    percent={Math.min(100, budget.usedPct)}
                                    size={48}
                                    strokeWidth={5}
                                    strokeColor={
                                      budget.status === 'over'
                                        ? '#f43f5e'
                                        : budget.status === 'near'
                                          ? '#f59e0b'
                                          : '#10b981'
                                    }
                                    valueClassName="text-[11px] font-bold text-slate-900 dark:text-slate-100"
                                  />
                                  <span className="inline-flex items-center gap-1.5 text-sm">
                                    <Wallet className="h-4 w-4 text-emerald-500 shrink-0" />
                                    <span>
                                      {tx('Anggaran Maks.:', 'Max Budget:')}{' '}
                                      <span className="font-num font-bold">{formatMoney(budget.maxBudget!, sym)}</span>
                                    </span>
                                  </span>
                                </span>
                              ) : (
                                <span />
                              )}

                              {has3dMark && (
                                <span className="inline-flex items-center gap-1.5 font-num text-sm font-semibold text-indigo-600 dark:text-indigo-400">
                                  <Gauge className="h-4 w-4 shrink-0" />
                                  <span>
                                    {tx('Target 3DMark:', '3DMark Target:')} {formatNum(order.target3dMark!)}
                                  </span>
                                </span>
                              )}
                            </div>

                            {hasBudget && !isCompleted && (
                              <div className="space-y-1.5">
                                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <AnimatedBar
                                    percent={Math.min(100, budget.usedPct)}
                                    barClassName={
                                      budget.status === 'over'
                                        ? 'bg-gradient-to-r from-rose-500 to-pink-500'
                                        : budget.status === 'near'
                                          ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                                          : 'bg-gradient-to-r from-emerald-500 to-teal-500'
                                    }
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-num">
                                  <span className="text-slate-600 dark:text-slate-300">
                                    {tx('Estimasi Komponen:', 'Est. Parts Cost:')}{' '}
                                    {formatMoney(budget.totalEstimatedCost, sym)} ({budget.usedPct}%)
                                  </span>
                                  <span
                                    className={`font-semibold ${
                                      budget.status === 'over'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : budget.status === 'near'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {budget.remainingBudget! < 0
                                      ? tx(
                                          `Melebihi anggaran ${formatMoney(Math.abs(budget.remainingBudget!), sym)}`,
                                          `Over budget by ${formatMoney(Math.abs(budget.remainingBudget!), sym)}`
                                        )
                                      : tx(
                                          `Sisa anggaran ${formatMoney(budget.remainingBudget!, sym)}`,
                                          `${formatMoney(budget.remainingBudget!, sym)} remaining`
                                        )}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {(orderTasks.length > 0 || !isCompleted) && (
                          <div className="rounded-lg border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D] p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                                <ListChecks className="h-3.5 w-3.5 text-sky-500" />
                                <span>
                                  {tx('Daftar Periksa Tugas PCBS 2', 'PCBS 2 Task Checklist')}
                                  {orderTasks.length > 0
                                    ? ` (${doneTasksCount}/${orderTasks.length})`
                                    : ''}
                                </span>
                              </span>
                              {!isCompleted && (
                                <button
                                  type="button"
                                  onClick={() => openSpecsModal(order)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                  <span>{tx('Atur Target & Tugas', 'Edit Targets & Tasks')}</span>
                                </button>
                              )}
                            </div>

                            {orderTasks.length > 0 && (
                              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <AnimatedBar
                                  percent={Math.round((doneTasksCount / orderTasks.length) * 100)}
                                  barClassName={
                                    doneTasksCount === orderTasks.length
                                      ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                                      : 'bg-gradient-to-r from-sky-500 to-indigo-500'
                                  }
                                />
                              </div>
                            )}

                            {orderTasks.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {tx(
                                  'Belum ada daftar periksa tugas atau anggaran khusus.',
                                  'No task checklist or budget cap configured yet.'
                                )}
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                <AnimatePresence initial={false}>
                                  {orderTasks.map((task) => (
                                    <motion.div
                                      key={task.id}
                                      layout="position"
                                      initial={{ opacity: 0, y: 4 }}
                                      animate={{ opacity: 1, y: 0 }}
                                      exit={{ opacity: 0, height: 0 }}
                                      transition={{ duration: 0.16, ease: IOS_EASE }}
                                      className={`flex items-center justify-between gap-2 text-xs sm:text-sm rounded-lg px-2.5 py-1.5 overflow-hidden ${
                                        !isCompleted
                                          ? 'hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                                          : ''
                                      }`}
                                    >
                                      <label
                                        className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                                          !isCompleted ? 'cursor-pointer' : ''
                                        }`}
                                      >
                                        <motion.input
                                          type="checkbox"
                                          checked={task.done}
                                          disabled={isCompleted}
                                          whileTap={isCompleted ? undefined : { scale: 0.82 }}
                                          animate={task.done ? { scale: [1, 1.18, 1] } : { scale: 1 }}
                                          transition={IOS_SNAPPY_SPRING}
                                          onChange={() => handleInlineToggleTask(order, task.id)}
                                          className="accent-sky-600 h-4 w-4 rounded shrink-0"
                                        />
                                        <span
                                          className={`transition-colors duration-200 ${
                                            task.done
                                              ? 'line-through text-slate-400 dark:text-slate-500'
                                              : 'text-slate-700 dark:text-slate-200 font-medium'
                                          }`}
                                        >
                                          {task.label}
                                        </span>
                                      </label>
                                      {!isCompleted && (
                                        <button
                                          type="button"
                                          onClick={() => handleInlineDeleteTask(order, task.id)}
                                          aria-label={tx(
                                            `Hapus tugas ${task.label} dari pesanan ${order.customerName}`,
                                            `Remove task ${task.label} from ${order.customerName}`
                                          )}
                                          title={tx('Hapus daftar periksa', 'Remove checklist item')}
                                          className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0 transition-colors"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </motion.div>
                                  ))}
                                </AnimatePresence>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {isCompleted ? (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">
                        {tx('Pendapatan Jasa Tercatat', 'Recorded Service Revenue')}
                      </span>
                      <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                        {formatMoney(order.serviceFee ?? 0, sym)}
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0B111D] p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          {tx('Kebutuhan Komponen Pesanan', 'Order Component Needs')} ({linkedNeeds.length})
                        </span>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              addingNeedOrderId === order.id
                                ? setAddingNeedOrderId(null)
                                : openInlineAddNeed(order.id)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap"
                          >
                            {addingNeedOrderId === order.id ? (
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
                          <button
                            type="button"
                            onClick={onGoToNeeds}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                          >
                            <ClipboardList className="h-3 w-3" />
                            <span>{tx('Kebutuhan Komponen', 'Component Needs')}</span>
                          </button>
                        </div>
                      </div>

                      {addingNeedOrderId === order.id && (
                        <div className="rounded-lg border border-amber-500/30 bg-white dark:bg-[#111827] p-2.5 space-y-2">
                          <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            {tx(
                              'Tambah kebutuhan part hasil diagnosa (otomatis masuk ke Kebutuhan Komponen)',
                              'Add diagnosed replacement part (syncs automatically to Component Needs)'
                            )}
                          </p>
                          <div className="grid grid-cols-12 gap-2 items-center">
                            <div className="col-span-12 sm:col-span-6">
                              <SearchablePartNameSelect
                                parts={state.parts}
                                value={diagPartName}
                                preferredCategory={diagCategory}
                                allowClear
                                compact
                                onChange={(val, matched) => {
                                  setDiagPartName(val);
                                  if (matched) {
                                    setDiagCategory(matched.category);
                                    setDiagBuyPrice(String(matched.buyPrice));
                                  }
                                }}
                                currencySymbol={sym}
                                placeholder={tx('Cari / ketik nama part rusak...', 'Search / type faulty part...')}
                                ariaLabel={tx(`Nama part diagnosa pesanan ${order.customerName}`, `Diagnosed part for ${order.customerName}`)}
                              />
                            </div>
                            <select
                              value={diagCategory}
                              onChange={(e) => setDiagCategory(e.target.value)}
                              aria-label={tx('Kategori part diagnosa', 'Diagnosed part category')}
                              className="col-span-6 sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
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
                              value={diagQty}
                              onChange={(e) => setDiagQty(e.target.value)}
                              aria-label={tx('Jumlah part diagnosa', 'Diagnosed part qty')}
                              className="col-span-6 sm:col-span-2 font-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <SimilarPartWarning
                            parts={state.parts}
                            candidateName={diagPartName}
                            currencySymbol={sym}
                            compact
                            onUseExistingPart={(part) => {
                              setDiagPartName(part.name);
                              setDiagCategory(part.category);
                              setDiagBuyPrice(String(part.buyPrice));
                            }}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <input
                              type="number"
                              min="0"
                              value={diagBuyPrice}
                              onChange={(e) => setDiagBuyPrice(e.target.value)}
                              placeholder={tx(`Est. harga beli (${sym}, opsional)`, `Est. cost (${sym}, optional)`)}
                              aria-label={tx('Estimasi harga part', 'Estimated part cost')}
                              className="font-num w-44 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setAddingNeedOrderId(null)}
                                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                              >
                                {tx('Batal', 'Cancel')}
                              </button>
                              <button
                                type="button"
                                disabled={!diagPartName.trim() || diagSaving}
                                onClick={() => handleAddOrderNeedSubmit(order, true)}
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-[11px] font-semibold"
                              >
                                <Plus className="h-3 w-3" />
                                <span>
                                  {diagSaving
                                    ? tx('Menyimpan...', 'Saving...')
                                    : tx('Simpan Part', 'Save Part')}
                                </span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {linkedNeeds.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                            <AnimatedBar
                              percent={readinessPct}
                              barClassName={
                                readinessPct === 100
                                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                                  : 'bg-gradient-to-r from-amber-500 to-orange-500'
                              }
                            />
                          </div>
                          <p className="text-[11px] font-num text-slate-500 dark:text-slate-400">
                            {tx('Kesiapan komponen:', 'Component readiness:')} {readyNeedsCount}/{linkedNeeds.length}{' '}
                            {tx('siap', 'ready')} ({readinessPct}%)
                          </p>
                        </div>
                      )}

                      {linkedNeeds.length === 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {tx(
                            'Belum ada komponen khusus yang terhubung ke pesanan ini. Klik "+ Tambah Part" setelah diagnosa.',
                            'No components linked yet. Click "+ Add Part" after diagnosing faulty hardware.'
                          )}
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {linkedNeeds.map((need) => {
                            const st = getNeedItemShortfallStatus(
                              need,
                              aggregateShortfalls,
                              state.parts
                            );
                            return (
                              <li
                                key={need.id}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <MarqueeText className="text-slate-700 dark:text-slate-200 flex-1">
                                  {need.partName}{' '}
                                  <span className="font-num text-slate-500 dark:text-slate-400">
                                    ({need.qty}x · {need.category})
                                  </span>
                                </MarqueeText>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {need.status === 'completed' ? (
                                    <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 whitespace-nowrap">
                                      {tx('Sudah Digunakan (HPP)', 'Issued (COGS)')}
                                    </span>
                                  ) : st.isFullyCovered ? (
                                    <span className="font-num text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                      {tx('Stok siap', 'In stock')} ({st.stock})
                                    </span>
                                  ) : st.pendingCount > 1 ? (
                                    <span className="font-num text-[11px] font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                      {tx(
                                        `Kurang ${st.shortfall} (butuh ${st.totalNeeded} · stok ${st.stock})`,
                                        `Short ${st.shortfall} (need ${st.totalNeeded} · stock ${st.stock})`
                                      )}
                                    </span>
                                  ) : (
                                    <span className="font-num text-[11px] font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                                      {tx(
                                        `Perlu pengadaan · kurang ${st.shortfall} (stok ${st.stock})`,
                                        `Order needed · short ${st.shortfall} (stock ${st.stock})`
                                      )}
                                    </span>
                                  )}
                                  {need.status !== 'completed' && (
                                    <button
                                      type="button"
                                      disabled={busyOrderNeedId === need.id}
                                      onClick={() => handleDeleteOrderNeed(need.id)}
                                      aria-label={tx(
                                        `Hapus kebutuhan ${need.partName} dari pesanan ${order.customerName}`,
                                        `Remove need ${need.partName} from ${order.customerName}`
                                      )}
                                      title={tx('Hapus kebutuhan part ini', 'Remove this component need')}
                                      className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-40"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                {!isCompleted && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
                    <div className="flex items-center gap-2">
                      {order.status === 'pending' ? (
                        <button
                          type="button"
                          disabled={isWaitingDelivery}
                          title={
                            isWaitingDelivery
                              ? tx(
                                  `Menunggu pengiriman 1 hari kerja (siap ${formatDate(readiness.earliestWorkDate, true)})`,
                                  `Awaiting 1 business day delivery (ready ${formatDate(readiness.earliestWorkDate, true)})`
                                )
                              : undefined
                          }
                          onClick={() => onUpdateServiceOrder(order.id, { status: 'in_progress' })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-transparent transition-colors whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5 text-sky-500" />
                          <span>{tx('Mulai Pengerjaan', 'Start Work')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onUpdateServiceOrder(order.id, { status: 'pending' })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                          <span>{tx('Tandai Menunggu', 'Mark Pending')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeletingOrder(order)}
                        aria-label={tx(`Hapus pesanan ${order.customerName}`, `Delete order ${order.customerName}`)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={isWaitingDelivery}
                      title={
                        isWaitingDelivery
                          ? tx(
                              `Menunggu pengiriman 1 hari kerja (tiba ${formatDate(readiness.earliestWorkDate, true)})`,
                              `Awaiting 1 business day delivery (arrives ${formatDate(readiness.earliestWorkDate, true)})`
                            )
                          : undefined
                      }
                      onClick={() => openCompleteModal(order)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-emerald-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{tx('Selesaikan & Catat Jasa', 'Complete & Record Fee')}</span>
                    </button>
                  </div>
                )}
              </StaggerCard>
            );
          })}
          </AnimatePresence>
        </div>
      )}

      {/* Create Order Pop-Up */}
      <CreateOrderModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        state={state}
        onAddServiceCategory={onAddServiceCategory}
        onDeleteServiceCategory={onDeleteServiceCategory}
        onAddServiceTaskPreset={onAddServiceTaskPreset}
        onDeleteServiceTaskPreset={onDeleteServiceTaskPreset}
        onCreateServiceOrder={onCreateServiceOrder}
        onCreated={(cust, cat) =>
          setBanner(
            tx(
              `Pesanan pelanggan "${cust}" (${cat}) berhasil disimpan. Menunggu pengiriman 1 hari kerja sebelum pekerjaan dapat dimulai.`,
              `Client order "${cust}" (${cat}) saved. Awaiting 1 business day delivery before work can begin.`
            )
          )
        }
      />

      {/* Deadline Editor Pop-Up Window */}
      <Modal
        open={Boolean(deadlineModalOrder)}
        onClose={() => setDeadlineModalOrder(null)}
        title={
          deadlineModalOrder
            ? `${tx('Atur Tenggat Waktu Pesanan', 'Set Deadline for Order')} #${deadlineModalOrder.id}`
            : tx('Atur Tenggat Waktu', 'Set Deadline')
        }
        subtitle={
          deadlineModalOrder
            ? `${deadlineModalOrder.customerName} · ${deadlineModalOrder.serviceCategory}`
            : undefined
        }
        icon={<CalendarClock className="h-4 w-4" />}
        tone="amber"
        size="md"
        titleId="deadline-modal-title"
        closeAriaLabel={tx('Tutup pengaturan tenggat waktu', 'Close deadline settings')}
        disableBackdropClose={deadlineSaving}
      >
        {deadlineModalOrder && (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {tx('Pilihan Cepat Target Tenggat', 'Quick Deadline Presets')}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {deadlinePresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setEditingDeadlineValue(preset.value)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                      editingDeadlineValue === preset.value
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111D] text-slate-700 dark:text-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="modal-edit-deadline-date"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Tanggal Tenggat Waktu', 'Deadline Date')}
              </label>
              <input
                id="modal-edit-deadline-date"
                type="date"
                value={editingDeadlineValue}
                onChange={(e) => setEditingDeadlineValue(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              {deadlineModalOrder.deadlineDate ? (
                <button
                  type="button"
                  disabled={deadlineSaving}
                  onClick={async () => {
                    setDeadlineSaving(true);
                    try {
                      await onUpdateServiceOrder(deadlineModalOrder.id, { deadlineDate: null });
                      setDeadlineModalOrder(null);
                    } finally {
                      setDeadlineSaving(false);
                    }
                  }}
                  className="px-3 py-2 rounded-lg border border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  {tx('Hapus Tenggat', 'Remove Deadline')}
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeadlineModalOrder(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  {tx('Batal', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={deadlineSaving}
                  onClick={async () => {
                    setDeadlineSaving(true);
                    try {
                      await onUpdateServiceOrder(deadlineModalOrder.id, {
                        deadlineDate: editingDeadlineValue.trim() || null,
                      });
                      setDeadlineModalOrder(null);
                    } finally {
                      setDeadlineSaving(false);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {deadlineSaving
                    ? tx('Menyimpan...', 'Saving...')
                    : tx('Simpan Tenggat', 'Save Deadline')}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit Target, Budget & Checklist Modal */}
      <Modal
        open={Boolean(specsModalOrder)}
        onClose={() => setSpecsModalOrder(null)}
        title={
          specsModalOrder
            ? `${tx('Target & Daftar Periksa Pesanan', 'Targets & Checklist for Order')} #${specsModalOrder.id}`
            : tx('Target & Daftar Periksa', 'Targets & Checklist')
        }
        subtitle={
          specsModalOrder
            ? `${specsModalOrder.customerName} · ${specsModalOrder.serviceCategory}`
            : undefined
        }
        icon={<ListChecks className="h-4 w-4" />}
        tone="sky"
        size="lg"
        titleId="specs-checklist-modal-title"
        closeAriaLabel={tx('Tutup pengaturan target dan daftar periksa', 'Close target and checklist settings')}
        disableBackdropClose={specsSaving}
      >
        {specsModalOrder && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-order-max-budget"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{tx('Anggaran Maksimal', 'Maximum Budget')} ({sym})</span>
                </label>
                <input
                  id="edit-order-max-budget"
                  type="number"
                  min="0"
                  value={editMaxBudget}
                  onChange={(e) => setEditMaxBudget(e.target.value)}
                  placeholder={tx('Kosongkan jika tanpa batas', 'Leave blank for no cap')}
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-order-target-3dmark"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  <Gauge className="h-3.5 w-3.5 text-indigo-500" />
                  <span>{tx('Target Skor 3DMark', '3DMark Score Target')}</span>
                </label>
                <input
                  id="edit-order-target-3dmark"
                  type="number"
                  min="0"
                  value={editTarget3dMark}
                  onChange={(e) => setEditTarget3dMark(e.target.value)}
                  placeholder={tx('Contoh: 12500', 'e.g., 12500')}
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tx('Daftar Periksa Tugas PCBS 2', 'PCBS 2 Task Checklist')} ({editTasks.length})
                </p>
                <button
                  type="button"
                  onClick={() => setShowEditAddPreset((v) => !v)}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                >
                  {showEditAddPreset ? tx('Tutup', 'Close') : tx('+ Templat Tugas', '+ Task Preset')}
                </button>
              </div>
              {serviceTaskPresets.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx(
                    'Belum ada templat tugas tersimpan. Klik "+ Templat Tugas" atau tambahkan tugas khusus di bawah ini.',
                    'No task presets saved yet. Click "+ Task Preset" or add a custom task below.'
                  )}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {serviceTaskPresets.map((preset) => {
                    const selected = editTasks.some(
                      (t) => t.label.toLowerCase() === preset.toLowerCase()
                    );
                    return (
                      <div
                        key={preset}
                        className={`inline-flex items-stretch rounded-md border overflow-hidden transition-colors ${
                          selected
                            ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setEditTasks((prev) =>
                              prev.some((t) => t.label.toLowerCase() === preset.toLowerCase())
                                ? prev.filter((t) => t.label.toLowerCase() !== preset.toLowerCase())
                                : [
                                    ...prev,
                                    {
                                      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                      label: preset,
                                      done: false,
                                    },
                                  ]
                            )
                          }
                          className="px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {selected ? `✓ ${preset}` : `+ ${preset}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteServiceTaskPreset(preset)}
                          aria-label={tx(`Hapus templat tugas ${preset}`, `Delete task preset ${preset}`)}
                          title={tx(`Hapus templat tugas ${preset}`, `Delete task preset ${preset}`)}
                          className="px-1.5 flex items-center justify-center border-l border-slate-200/80 dark:border-slate-700/70 text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {showEditAddPreset && (
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 flex flex-wrap items-end gap-2.5">
                  <div className="flex-1 min-w-[200px]">
                    <label
                      htmlFor="edit-new-task-preset"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Nama Templat Tugas Baru', 'New Task Preset Name')}
                    </label>
                    <input
                      id="edit-new-task-preset"
                      type="text"
                      value={editNewPresetLabel}
                      onChange={(e) => setEditNewPresetLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEditNewPreset();
                        }
                      }}
                      placeholder={tx('Contoh: Pindai Virus / Perbarui BIOS', 'e.g., Virus Scan / BIOS Flash')}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={editPresetSaving || !editNewPresetLabel.trim()}
                    onClick={handleSaveEditNewPreset}
                    className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    {editPresetSaving ? tx('Menyimpan...', 'Saving...') : tx('Simpan Templat', 'Save Preset')}
                  </button>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  id="edit-order-custom-task"
                  type="text"
                  value={editCustomTask}
                  onChange={(e) => setEditCustomTask(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = editCustomTask.trim();
                      if (!clean) return;
                      if (!editTasks.some((t) => t.label.toLowerCase() === clean.toLowerCase())) {
                        setEditTasks((prev) => [
                          ...prev,
                          {
                            id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            label: clean,
                            done: false,
                          },
                        ]);
                      }
                      setEditCustomTask('');
                    }
                  }}
                  placeholder={tx('Tambahkan tugas khusus...', 'Add custom task...')}
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={!editCustomTask.trim()}
                  onClick={() => {
                    const clean = editCustomTask.trim();
                    if (!clean) return;
                    if (!editTasks.some((t) => t.label.toLowerCase() === clean.toLowerCase())) {
                      setEditTasks((prev) => [
                        ...prev,
                        {
                          id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          label: clean,
                          done: false,
                        },
                      ]);
                    }
                    setEditCustomTask('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-45 text-sky-700 dark:text-sky-300 text-xs font-semibold whitespace-nowrap"
                >
                  {tx('+ Tambah', '+ Add')}
                </button>
              </div>

              {editTasks.length > 0 && (
                <ul className="space-y-1.5 pt-1">
                  {editTasks.map((task) => (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs"
                    >
                      <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={task.done}
                          onChange={() =>
                            setEditTasks((prev) =>
                              prev.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t))
                            )
                          }
                          className="accent-sky-600 h-3.5 w-3.5 shrink-0"
                        />
                        <MarqueeText
                          className={
                            task.done
                              ? 'line-through text-slate-400 dark:text-slate-500 flex-1'
                              : 'text-slate-800 dark:text-slate-200 flex-1'
                          }
                        >
                          {task.label}
                        </MarqueeText>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditTasks((prev) => prev.filter((t) => t.id !== task.id))
                        }
                        aria-label={tx(`Hapus tugas ${task.label}`, `Remove task ${task.label}`)}
                        className="p-1 rounded text-rose-500 hover:bg-rose-500/10 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setSpecsModalOrder(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={specsSaving}
                onClick={async () => {
                  setSpecsSaving(true);
                  try {
                    const nextBudget = Math.round(Number(editMaxBudget));
                    const next3dMark = Math.round(Number(editTarget3dMark));
                    await onUpdateServiceOrder(specsModalOrder.id, {
                      maxBudget: Number.isFinite(nextBudget) && nextBudget > 0 ? nextBudget : null,
                      target3dMark:
                        Number.isFinite(next3dMark) && next3dMark > 0 ? next3dMark : null,
                      tasks: editTasks,
                    });
                    setSpecsModalOrder(null);
                  } finally {
                    setSpecsSaving(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {specsSaving
                  ? tx('Menyimpan...', 'Saving...')
                  : tx('Simpan Target & Daftar Periksa', 'Save Targets & Checklist')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Complete Order Modal */}
      <Modal
        open={Boolean(completingOrder)}
        onClose={() => setCompletingOrder(null)}
        title={tx('Selesaikan Pesanan & Catat Pendapatan Jasa', 'Complete Order & Record Service Revenue')}
        subtitle={
          completingOrder
            ? `${tx('Pesanan', 'Order')} #${completingOrder.id} · ${completingOrder.customerName} · ${
                completingOrder.jobDescription?.trim() || completingOrder.serviceCategory
              }`
            : undefined
        }
        icon={<CheckCircle2 className="h-4 w-4" />}
        tone="emerald"
        size="2xl"
        titleId="complete-order-title"
        closeAriaLabel={tx('Tutup modal penyelesaian pesanan', 'Close order completion modal')}
        disableBackdropClose={completingSubmitting}
      >
        {completingOrder && (
          <form onSubmit={handleCompleteSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="complete-order-date"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Selesai', 'Completion Date')}
                </label>
                <input
                  id="complete-order-date"
                  type="date"
                  value={completeDate}
                  onChange={(e) => setCompleteDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="complete-order-category"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Kategori Jasa', 'Service Category')}
                </label>
                <select
                  id="complete-order-category"
                  value={completeCategory}
                  onChange={(e) => setCompleteCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  {Array.from(new Set([...serviceCategories, completingOrder.serviceCategory])).map(
                    (c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    )
                  )}
                </select>
              </div>
              <div>
                <label
                  htmlFor="complete-order-fee"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Nominal Pendapatan Jasa', 'Service Fee Amount')} ({sym})
                </label>
                <input
                  id="complete-order-fee"
                  type="number"
                  min="1"
                  value={serviceFee}
                  onChange={(e) => setServiceFee(e.target.value)}
                  required
                  placeholder={tx('Contoh: 250', 'e.g., 250')}
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Linked Needs Info & Part Usage */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-3">
              {completingAlreadyUsedNeeds.length > 0 && (
                <div className="rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300 space-y-1">
                  <p className="font-semibold">
                    {tx(
                      'Komponen sudah digunakan dari Persediaan sebelumnya (HPP sudah tercatat):',
                      'Components already issued from Inventory previously (COGS already recorded):'
                    )}
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {completingAlreadyUsedNeeds.map((n) => (
                      <li key={n.id}>
                        {n.partName} ({n.qty}x) — {tx('tidak akan dipotong dua kali', 'will not be deducted twice')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {completingPendingNeeds.some(
                (n) => !getNeedItemShortfallStatus(n, aggregateShortfalls, state.parts).isFullyCovered
              ) && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300 space-y-1">
                  <p className="font-semibold">
                    {tx(
                      'Stok komponen kebutuhan pesanan belum mencukupi atau dialokasikan ke kebutuhan lain:',
                      'Order component requirements have insufficient warehouse stock or are shared with other needs:'
                    )}
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {completingPendingNeeds
                      .map((n) => ({
                        n,
                        st: getNeedItemShortfallStatus(n, aggregateShortfalls, state.parts),
                      }))
                      .filter(({ st }) => !st.isFullyCovered)
                      .map(({ n, st }) => (
                        <li key={n.id}>
                          {n.partName} (
                          {tx(
                            `butuh pesanan ini ${n.qty}x · total gabungan ${st.totalNeeded}x · stok gudang ${st.stock} · kurang ${st.shortfall}x`,
                            `this order ${n.qty}x · combined need ${st.totalNeeded}x · warehouse stock ${st.stock} · short ${st.shortfall}x`
                          )}
                          )
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              <label
                htmlFor="complete-include-parts"
                className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <input
                  id="complete-include-parts"
                  type="checkbox"
                  checked={includeParts}
                  onChange={(e) => setIncludeParts(e.target.checked)}
                  className="accent-sky-600"
                />
                <span>
                  {tx(
                    'Sertakan pemakaian komponen dari Persediaan (otomatis mencatat HPP)',
                    'Include components issued from Inventory (automatically records COGS)'
                  )}
                </span>
              </label>

              {includeParts && (
                <div className="space-y-3 pt-1">
                  {otherPendingServiceNeeds.length > 0 && (
                    <div>
                      <label
                        htmlFor="pull-other-service-need"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {tx(
                          'Tambahkan dari Daftar Kebutuhan Komponen Lainnya (Opsional)',
                          'Pull from Other Component Requirements (Optional)'
                        )}
                      </label>
                      <select
                        id="pull-other-service-need"
                        value=""
                        onChange={(e) => handlePullOtherNeedIntoComplete(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="">
                          {tx(
                            '-- Pilih kebutuhan komponen tambahan untuk digunakan dan dihapus --',
                            '-- Select additional component need to issue & clear --'
                          )}
                        </option>
                        {otherPendingServiceNeeds.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.partName} ({n.qty}x){n.customerLabel ? ` · ${n.customerLabel}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        {tx('Komponen yang Digunakan dari Persediaan', 'Components Issued from Inventory')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPartRows((prev) => [
                            ...prev,
                            {
                              rowId: (prev[prev.length - 1]?.rowId ?? 0) + 1,
                              partId: '',
                              qty: '1',
                            },
                          ])
                        }
                        className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                      >
                        {tx('+ Tambah Komponen', '+ Add Component')}
                      </button>
                    </div>

                    {partRows.map((row, idx) => {
                      const matched = state.parts.find((p) => String(p.id) === row.partId);
                      const rowQty = Math.max(1, Number(row.qty) || 1);
                      return (
                        <div key={row.rowId} className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-8">
                            <SearchablePartSelect
                              id={`order-complete-part-${idx}`}
                              parts={state.parts}
                              value={row.partId}
                              onChange={(val) =>
                                setPartRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId ? { ...r, partId: val } : r
                                  )
                                )
                              }
                              currencySymbol={sym}
                              ariaLabel={tx(
                                `Pilih komponen pesanan baris ${idx + 1}`,
                                `Select component row ${idx + 1}`
                              )}
                            />
                          </div>
                          <div className="col-span-3">
                            <input
                              type="number"
                              min="1"
                              value={row.qty}
                              onChange={(e) =>
                                setPartRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId ? { ...r, qty: e.target.value } : r
                                  )
                                )
                              }
                              aria-label={tx(
                                `Jumlah komponen pesanan baris ${idx + 1}`,
                                `Component quantity row ${idx + 1}`
                              )}
                              className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div className="col-span-1 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setPartRows((prev) =>
                                  prev.length > 1
                                    ? prev.filter((r) => r.rowId !== row.rowId)
                                    : [{ rowId: row.rowId, partId: '', qty: '1' }]
                                )
                              }
                              aria-label={tx(
                                `Hapus komponen pesanan baris ${idx + 1}`,
                                `Remove component row ${idx + 1}`
                              )}
                              className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          {matched && (
                            <p className="col-span-12 text-[11px] font-num text-slate-500 dark:text-slate-400">
                              {tx('HPP:', 'COGS:')} {formatMoney(matched.buyPrice * rowQty, sym)} ·{' '}
                              {tx('Stok tersedia:', 'Available stock:')}{' '}
                              <span
                                className={
                                  matched.stock < rowQty
                                    ? 'text-rose-500 font-semibold'
                                    : 'text-emerald-500 font-semibold'
                                }
                              >
                                {matched.stock}
                              </span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {completingLinkedNeeds.length > 0 && (
                <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 border-t border-slate-200 dark:border-slate-800 pt-2">
                  {tx(
                    `${completingLinkedNeeds.length} item Kebutuhan Komponen milik Pesanan #${completingOrder.id} (${completingOrder.customerName}) akan otomatis dihapus setelah pesanan diselesaikan.`,
                    `${completingLinkedNeeds.length} Component Requirement(s) linked to Order #${completingOrder.id} (${completingOrder.customerName}) will be cleared upon completion.`
                  )}
                </p>
              )}
            </div>

            {/* Unfinished Task Checklist & Customer Budget Reminder */}
            {Array.isArray(completingOrder.tasks) &&
              completingOrder.tasks.some((t) => !t.done) && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {tx('Pengingat Daftar Periksa:', 'Checklist Reminder:')}{' '}
                      {completingOrder.tasks.filter((t) => t.done).length}/
                      {completingOrder.tasks.length} {tx('tugas selesai', 'tasks completed')}
                    </span>
                  </p>
                  <p className="text-[11px]">
                    {tx('Belum diselesaikan:', 'Pending items:')}{' '}
                    {completingOrder.tasks
                      .filter((t) => !t.done)
                      .map((t) => t.label)
                      .join(', ')}
                  </p>
                </div>
              )}

            {/* Live Financial Summary Strip */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 grid grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">
                  {tx('Pendapatan Jasa', 'Service Revenue')}
                </p>
                <p className="font-num font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatMoney(parsedCompleteFee, sym)}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">
                  {tx('HPP Komponen Baru', 'New Parts COGS')}
                </p>
                <p className="font-num font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
                  {formatMoney(estimatedPartsHpp, sym)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-slate-500 dark:text-slate-400">
                  {tx('Estimasi Laba Kotor', 'Est. Gross Profit')}
                </p>
                <p
                  className={`font-num font-bold mt-0.5 ${
                    parsedCompleteFee - estimatedPartsHpp >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(parsedCompleteFee - estimatedPartsHpp, sym)}
                </p>
              </div>
            </div>

            {completingOrder.maxBudget != null && completingOrder.maxBudget > 0 && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  {tx('Anggaran Maksimal Pelanggan:', 'Client Maximum Budget:')}{' '}
                  <strong className="font-num text-slate-900 dark:text-slate-100">
                    {formatMoney(completingOrder.maxBudget, sym)}
                  </strong>
                </span>
                <span
                  className={`font-num font-semibold ${
                    estimatedPartsHpp > completingOrder.maxBudget
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {estimatedPartsHpp > completingOrder.maxBudget
                    ? tx(
                        `HPP komponen melebihi anggaran ${formatMoney(estimatedPartsHpp - completingOrder.maxBudget, sym)}`,
                        `Parts COGS exceeds budget by ${formatMoney(estimatedPartsHpp - completingOrder.maxBudget, sym)}`
                      )
                    : tx(
                        `HPP komponen sesuai anggaran (sisa ${formatMoney(completingOrder.maxBudget - estimatedPartsHpp, sym)})`,
                        `Within budget (${formatMoney(completingOrder.maxBudget - estimatedPartsHpp, sym)} remaining)`
                      )}
                </span>
              </div>
            )}

            <div>
              <label
                htmlFor="complete-order-notes"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Catatan Penyelesaian (Opsional)', 'Completion Notes (Optional)')}
              </label>
              <input
                id="complete-order-notes"
                type="text"
                value={completeNotes}
                onChange={(e) => setCompleteNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            {completeError && <p className="text-xs font-medium text-rose-500">{completeError}</p>}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setCompletingOrder(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={completingSubmitting}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {completingSubmitting
                  ? tx('Menyimpan...', 'Saving...')
                  : tx('Selesaikan Pesanan & Catat Jasa', 'Complete Order & Record Fee')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Diagnosed Component Needs Modal (great for Kanban cards) */}
      <Modal
        open={Boolean(managingNeedsOrder)}
        onClose={() => setManagingNeedsOrderId(null)}
        title={
          managingNeedsOrder
            ? `${tx('Diagnosa & Kebutuhan Part Pesanan', 'Order Diagnosis & Component Needs')} #${managingNeedsOrder.id}`
            : tx('Kebutuhan Part Pesanan', 'Order Component Needs')
        }
        subtitle={
          managingNeedsOrder
            ? `${managingNeedsOrder.customerName} · ${managingNeedsOrder.serviceCategory}`
            : undefined
        }
        icon={<ClipboardList className="h-4 w-4" />}
        tone="amber"
        size="lg"
        titleId="order-needs-diagnosis-title"
        closeAriaLabel={tx('Tutup kebutuhan part pesanan', 'Close order component needs')}
        disableBackdropClose={diagSaving}
      >
        {managingNeedsOrder && (() => {
          const modalNeeds = getOrderNeeds(managingNeedsOrder.id);
          return (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                  {tx(
                    'Tambah Part Rusak Hasil Diagnosa',
                    'Add Diagnosed Replacement Part'
                  )}
                </p>
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-12 sm:col-span-6">
                    <SearchablePartNameSelect
                      parts={state.parts}
                      value={diagPartName}
                      preferredCategory={diagCategory}
                      allowClear
                      compact
                      onChange={(val, matched) => {
                        setDiagPartName(val);
                        if (matched) {
                          setDiagCategory(matched.category);
                          setDiagBuyPrice(String(matched.buyPrice));
                        }
                      }}
                      currencySymbol={sym}
                      placeholder={tx('Cari / ketik nama komponen...', 'Search / type component name...')}
                      ariaLabel={tx('Nama komponen diagnosa pesanan', 'Order diagnosed component name')}
                    />
                  </div>
                  <select
                    value={diagCategory}
                    onChange={(e) => setDiagCategory(e.target.value)}
                    aria-label={tx('Kategori komponen diagnosa', 'Diagnosed component category')}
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
                    value={diagQty}
                    onChange={(e) => setDiagQty(e.target.value)}
                    aria-label={tx('Jumlah komponen diagnosa', 'Diagnosed component quantity')}
                    className="col-span-6 sm:col-span-2 font-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <SimilarPartWarning
                  parts={state.parts}
                  candidateName={diagPartName}
                  currencySymbol={sym}
                  compact
                  onUseExistingPart={(part) => {
                    setDiagPartName(part.name);
                    setDiagCategory(part.category);
                    setDiagBuyPrice(String(part.buyPrice));
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="number"
                    min="0"
                    value={diagBuyPrice}
                    onChange={(e) => setDiagBuyPrice(e.target.value)}
                    placeholder={tx(`Est. harga beli (${sym}, opsional)`, `Est. cost (${sym}, optional)`)}
                    aria-label={tx('Estimasi harga komponen', 'Estimated component price')}
                    className="font-num w-52 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={!diagPartName.trim() || diagSaving}
                    onClick={() => handleAddOrderNeedSubmit(managingNeedsOrder, false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>
                      {diagSaving
                        ? tx('Menyimpan...', 'Saving...')
                        : tx('Tambah ke Pesanan', 'Add to Order')}
                    </span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {tx('Daftar Kebutuhan Part Pesanan Ini', 'Current Order Part Needs')} ({modalNeeds.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setManagingNeedsOrderId(null);
                      onGoToNeeds();
                    }}
                    className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    {tx('Buka Kebutuhan Komponen →', 'Open Component Needs →')}
                  </button>
                </div>

                {modalNeeds.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    {tx(
                      'Belum ada kebutuhan part yang tercatat untuk pesanan ini.',
                      'No component requirements recorded for this order yet.'
                    )}
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200/80 dark:divide-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111D]">
                    {modalNeeds.map((need) => {
                      const st = getNeedItemShortfallStatus(need, aggregateShortfalls, state.parts);
                      return (
                        <li
                          key={need.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {need.qty}× {need.partName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {need.category}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {need.status === 'completed' ? (
                              <span className="font-semibold text-sky-600 dark:text-sky-400">
                                {tx('Sudah Digunakan (HPP)', 'Issued (COGS)')}
                              </span>
                            ) : st.isFullyCovered ? (
                              <span className="font-num font-semibold text-emerald-600 dark:text-emerald-400">
                                {tx('Stok siap', 'In stock')} ({st.stock})
                              </span>
                            ) : (
                              <span className="font-num font-semibold text-amber-600 dark:text-amber-400">
                                {tx(`Kurang ${st.shortfall} (stok ${st.stock})`, `Short ${st.shortfall} (stock ${st.stock})`)}
                              </span>
                            )}
                            {need.status !== 'completed' && (
                              <button
                                type="button"
                                disabled={busyOrderNeedId === need.id}
                                onClick={() => handleDeleteOrderNeed(need.id)}
                                aria-label={tx(`Hapus ${need.partName}`, `Remove ${need.partName}`)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setManagingNeedsOrderId(null)}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
                >
                  {tx('Selesai', 'Done')}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingOrder)}
        title={tx('Hapus Pesanan Pelanggan?', 'Delete Client Order?')}
        message={
          deletingOrder
            ? tx(
                `Pesanan #${deletingOrder.id} atas nama "${deletingOrder.customerName}" akan dihapus beserta daftar kebutuhan komponen yang terhubung.`,
                `Order #${deletingOrder.id} for "${deletingOrder.customerName}" and its linked component requirements will be deleted.`
              )
            : ''
        }
        onCancel={() => setDeletingOrder(null)}
        onConfirm={async () => {
          if (!deletingOrder) return;
          const id = deletingOrder.id;
          setDeletingOrder(null);
          await onDeleteServiceOrder(id);
        }}
      />
    </div>
  );
}
