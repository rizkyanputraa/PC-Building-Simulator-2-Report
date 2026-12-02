import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { type TransactionRecord } from '../../lib/accounting.ts';
import {
  DEFAULT_START_DATE_ISO,
  TRANSACTION_TYPE_META,
  addDaysISO,
  type TransactionType,
} from '../../lib/constants.ts';
import {
  buildTransactionsCsv,
  sanitizeFileSlug,
  triggerBlobDownload,
} from '../../lib/exportBackup.ts';
import { getTransactionTypeMetaLocalized } from '../../lib/i18n.ts';
import {
  filterAndSortTransactions,
  paginateList,
  summarizeFilteredTransactions,
  type TransactionSortBy,
} from '../../lib/journalAndClients.ts';
import type { WorkshopState } from '../../lib/seedData.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import { AnimatePresence, motion } from 'motion/react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import {
  CreateTransactionModal,
  type CreateTransactionInput,
} from '../CreateTransactionModal.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedNumber,
  IOS_EASE,
  MarqueeText,
  SlideOverDrawer,
  StaggerCard,
  SurfaceCard,
  ValueFlashHighlight,
} from '../MotionPrimitives.tsx';

interface TransactionsViewProps {
  state: WorkshopState;
  onCreateTransaction: (input: CreateTransactionInput) => Promise<void>;
  onAddToCart?: (item: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
    purchaseTarget?: 'inventory' | 'equipment';
  }) => Promise<void>;
  onOpenCart?: () => void;
  onUpdateTransaction: (txId: number, patch: Partial<TransactionRecord>) => Promise<void>;
  onDeleteTransaction: (txId: number) => Promise<void>;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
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

export function TransactionsView({
  state,
  onCreateTransaction,
  onAddToCart,
  onOpenCart,
  onUpdateTransaction,
  onDeleteTransaction,
  onNotify,
}: TransactionsViewProps) {
  const { lang, tx, formatMoney, formatNum, formatDate } = useLanguage();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<TransactionSortBy>('date_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionRecord | null>(null);
  const [deletingTx, setDeletingTx] = useState<TransactionRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [expandedTxId, setExpandedTxId] = useState<number | null>(null);
  const [drawerTxId, setDrawerTxId] = useState<number | null>(null);

  const drawerTx = useMemo(
    () => (drawerTxId != null ? state.transactions.find((t) => t.id === drawerTxId) ?? null : null),
    [state.transactions, drawerTxId]
  );

  // Edit form state
  const [editDate, setEditDate] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editNominal, setEditNominal] = useState('');
  const [editQty, setEditQty] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const allCashSummary = useMemo(
    () => summarizeFilteredTransactions(state.transactions),
    [state.transactions]
  );

  const filteredTransactions = useMemo(
    () =>
      filterAndSortTransactions(state.transactions, {
        search,
        typeFilter,
        dateFrom,
        dateTo,
        sortBy,
      }),
    [state.transactions, search, typeFilter, dateFrom, dateTo, sortBy]
  );

  const filteredSummary = useMemo(
    () => summarizeFilteredTransactions(filteredTransactions),
    [filteredTransactions]
  );

  const pagination = useMemo(
    () => paginateList(filteredTransactions, page, pageSize),
    [filteredTransactions, page, pageSize]
  );

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, dateFrom, dateTo, sortBy, pageSize]);

  const hasActiveFilters = Boolean(
    search.trim() || typeFilter !== 'ALL' || dateFrom || dateTo
  );

  const resetAllFilters = () => {
    setSearch('');
    setTypeFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setSortBy('date_desc');
  };

  const applyDatePreset = (preset: 'all' | 'today' | '7d' | 'month' | 'year') => {
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7d') {
      setDateFrom(addDaysISO(today, -6));
      setDateTo(today);
    } else if (preset === 'month') {
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
    } else {
      setDateFrom(`${today.slice(0, 4)}-01-01`);
      setDateTo(today);
    }
  };

  const toggleHeaderSort = (column: 'date' | 'nominal' | 'category') => {
    if (column === 'date') {
      setSortBy((curr) => (curr === 'date_desc' ? 'date_asc' : 'date_desc'));
    } else if (column === 'nominal') {
      setSortBy((curr) => (curr === 'nominal_desc' ? 'nominal_asc' : 'nominal_desc'));
    } else {
      setSortBy('category_asc');
    }
  };

  const openEdit = (t: TransactionRecord) => {
    setEditingTx(t);
    setEditDate(t.date);
    setEditCategory(t.category);
    setEditNominal(String(t.nominal));
    setEditQty(t.qty != null ? String(t.qty) : '');
    setEditNotes(t.notes || '');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    await onUpdateTransaction(editingTx.id, {
      date: editDate,
      category: editCategory,
      nominal: Number(editNominal),
      ...(editQty !== '' ? { qty: Number(editQty) } : {}),
      notes: editNotes || null,
    });
    setEditingTx(null);
  };

  const renderDirectionIcon = (type: string) => {
    if (INFLOW_TYPES.has(type)) {
      return (
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 shrink-0">
          <ArrowDownLeft className="h-4 w-4" />
        </span>
      );
    }
    if (OUTFLOW_TYPES.has(type)) {
      return (
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-sm shadow-rose-500/25 shrink-0">
          <ArrowUpRight className="h-4 w-4" />
        </span>
      );
    }
    return (
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25 shrink-0">
        <ArrowLeftRight className="h-4 w-4" />
      </span>
    );
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100';

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Jurnal & Transaksi', 'Journal & Transactions')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Catat penjualan tunai, pembelian komponen, pemakaian stok, peralatan, dan ongkos kirim secara basis kas.',
              'Record cash sales, part purchases, inventory usage, equipment, and shipping fees on a strict cash basis.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={filteredTransactions.length === 0}
            onClick={() => {
              const csv = buildTransactionsCsv(filteredTransactions, sym);
              const slug = sanitizeFileSlug(state.settings.shopName);
              const dateTag = state.settings.currentDate || DEFAULT_START_DATE_ISO;
              triggerBlobDownload(
                `jurnal-transaksi-${slug}-${dateTag}.csv`,
                csv,
                'text/csv;charset=utf-8;'
              );
              onNotify?.(
                tx(
                  `${filteredTransactions.length} transaksi diekspor ke CSV (siap Excel).`,
                  `${filteredTransactions.length} transactions exported to CSV (Excel-ready).`
                )
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-45 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
          >
            <Download className="h-4 w-4 text-emerald-500" />
            <span>{tx('Ekspor CSV', 'Export CSV')}</span>
          </button>
          {onOpenCart && (
            <button
              type="button"
              onClick={onOpenCart}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/22 text-sky-700 dark:text-sky-300 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
            >
              <ShoppingCart className="h-4 w-4" />
              <span>
                {tx('Cart Komponen', 'Parts Cart')} ({(state.cartItems || []).length})
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/25 transition-all"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Catat Transaksi', 'Record Transaction')}</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StaggerCard index={0} className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Total Entri Jurnal', 'Total Journal Entries')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight
                value={state.transactions.length}
                resetKey={state.activeSlotId}
                positiveTone="sky"
              >
                <AnimatedNumber
                  value={state.transactions.length}
                  formatter={(v) => `${formatNum(v)} ${tx('transaksi', 'entries')}`}
                />
              </ValueFlashHighlight>
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25 flex items-center justify-center shrink-0">
            <Receipt className="h-5 w-5" />
          </span>
        </StaggerCard>

        <StaggerCard index={1} className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Total Kas Masuk', 'Total Cash Inflows')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <ValueFlashHighlight
                value={allCashSummary.cashInflow}
                resetKey={state.activeSlotId}
              >
                <AnimatedNumber
                  value={allCashSummary.cashInflow}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 flex items-center justify-center shrink-0">
            <ArrowDownLeft className="h-5 w-5" />
          </span>
        </StaggerCard>

        <StaggerCard index={2} className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Total Kas Keluar', 'Total Cash Outflows')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <ValueFlashHighlight
                value={allCashSummary.cashOutflow}
                resetKey={state.activeSlotId}
                invertDirection
              >
                <AnimatedNumber
                  value={allCashSummary.cashOutflow}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </ValueFlashHighlight>
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-sm shadow-rose-500/25 flex items-center justify-center shrink-0">
            <ArrowUpRight className="h-5 w-5" />
          </span>
        </StaggerCard>
      </div>

      {/* Filters, Date Range & Sort */}
      <SurfaceCard className="surface-card rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx(
                'Cari keterangan, komponen, kategori, atau catatan...',
                'Search description, part, category, or notes...'
              )}
              aria-label={tx('Cari transaksi', 'Search transactions')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label={tx('Filter jenis transaksi', 'Filter transaction type')}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
          >
            <option value="ALL">{tx('Semua Jenis Transaksi', 'All Transaction Types')}</option>
            {Object.values(TRANSACTION_TYPE_META).map((m) => (
              <option key={m.type} value={m.type}>
                {getTransactionTypeMetaLocalized(m.type, lang).label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
              <Calendar className="h-4 w-4 text-sky-500" />
              <span>{tx('Rentang Tanggal:', 'Date Range:')}</span>
            </span>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label={tx('Dari tanggal', 'From date')}
              className="font-num rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
            />
            <span className="text-xs text-slate-400">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label={tx('Sampai tanggal', 'To date')}
              className="font-num rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
            />

            <div className="flex flex-wrap items-center gap-1.5 ml-1">
              {[
                { id: 'all' as const, label: tx('Semua', 'All') },
                { id: 'today' as const, label: tx('Hari Ini', 'Today') },
                { id: '7d' as const, label: tx('7 Hari', '7 Days') },
                { id: 'month' as const, label: tx('Bulan Ini', 'This Month') },
                { id: 'year' as const, label: tx('Tahun Ini', 'This Year') },
              ].map((preset) => {
                const isActive =
                  (preset.id === 'all' && !dateFrom && !dateTo) ||
                  (preset.id === 'today' && dateFrom === today && dateTo === today) ||
                  (preset.id === '7d' && dateFrom === addDaysISO(today, -6) && dateTo === today) ||
                  (preset.id === 'month' &&
                    dateFrom === `${today.slice(0, 7)}-01` &&
                    dateTo === today) ||
                  (preset.id === 'year' &&
                    dateFrom === `${today.slice(0, 4)}-01-01` &&
                    dateTo === today);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDatePreset(preset.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="tx-sort-select"
              className="text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              {tx('Urutkan:', 'Sort:')}
            </label>
            <select
              id="tx-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as TransactionSortBy)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              <option value="date_desc">{tx('Tanggal Terbaru', 'Newest Date')}</option>
              <option value="date_asc">{tx('Tanggal Terlama', 'Oldest Date')}</option>
              <option value="nominal_desc">{tx('Nominal Tertinggi', 'Highest Amount')}</option>
              <option value="nominal_asc">{tx('Nominal Terendah', 'Lowest Amount')}</option>
              <option value="category_asc">{tx('Kategori (A–Z)', 'Category (A–Z)')}</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                <span>{tx('Reset', 'Reset')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Filtered Cash Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-num">
            {tx('Hasil:', 'Results:')}{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatNum(filteredSummary.count)}
            </strong>{' '}
            {tx('transaksi', 'entries')}
            {hasActiveFilters ? ` (${tx('dari', 'of')} ${formatNum(state.transactions.length)})` : ''}
          </span>
          <div className="flex flex-wrap items-center gap-4 font-num">
            <span>
              {tx('Kas Masuk:', 'Cash Inflow:')}{' '}
              <ValueFlashHighlight
                value={filteredSummary.cashInflow}
                resetKey={state.activeSlotId}
              >
                <strong className="text-emerald-600 dark:text-emerald-400">
                  +{formatMoney(filteredSummary.cashInflow, sym)}
                </strong>
              </ValueFlashHighlight>
            </span>
            <span>
              {tx('Kas Keluar:', 'Cash Outflow:')}{' '}
              <ValueFlashHighlight
                value={filteredSummary.cashOutflow}
                resetKey={state.activeSlotId}
                invertDirection
              >
                <strong className="text-rose-600 dark:text-rose-400">
                  -{formatMoney(filteredSummary.cashOutflow, sym)}
                </strong>
              </ValueFlashHighlight>
            </span>
            <span>
              {tx('Arus Kas Bersih:', 'Net Cash Flow:')}{' '}
              <ValueFlashHighlight
                value={filteredSummary.netCashFlow}
                resetKey={state.activeSlotId}
                positiveTone="sky"
              >
                <strong
                  className={
                    filteredSummary.netCashFlow >= 0
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  {formatMoney(filteredSummary.netCashFlow, sym)}
                </strong>
              </ValueFlashHighlight>
            </span>
          </div>
        </div>
      </SurfaceCard>

      {/* Table */}
      <SurfaceCard className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/90 dark:bg-[#0B111D]">
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('date')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                  >
                    <span>{tx('Tanggal', 'Date')}</span>
                    {sortBy === 'date_desc' ? (
                      <ArrowDown className="h-3 w-3 text-sky-500" />
                    ) : sortBy === 'date_asc' ? (
                      <ArrowUp className="h-3 w-3 text-sky-500" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-50" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-4">{tx('Jenis & Jurnal', 'Type & Posting')}</th>
                <th className="py-3 px-4">{tx('Keterangan', 'Description')}</th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('category')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                  >
                    <span>{tx('Kategori', 'Category')}</span>
                    {sortBy === 'category_asc' ? (
                      <ArrowUp className="h-3 w-3 text-sky-500" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-50" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('nominal')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors ml-auto"
                  >
                    <span>{tx('Nominal', 'Amount')}</span>
                    {sortBy === 'nominal_desc' ? (
                      <ArrowDown className="h-3 w-3 text-sky-500" />
                    ) : sortBy === 'nominal_asc' ? (
                      <ArrowUp className="h-3 w-3 text-sky-500" />
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-50" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-4">{tx('Status', 'Status')}</th>
                <th className="py-3 px-4 text-right">{tx('Aksi', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
              {pagination.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {tx('Tidak ada transaksi yang sesuai filter.', 'No transactions match your filters.')}
                  </td>
                </tr>
              ) : (
                <AnimatePresence initial={false}>
                  {pagination.items.map((t) => {
                    const meta = getTransactionTypeMetaLocalized(t.type as TransactionType, lang);
                    const isExpanded = expandedTxId === t.id;
                    const isCashInflow = INFLOW_TYPES.has(t.type);
                    return (
                      <Fragment key={t.id}>
                        <motion.tr
                          layout="position"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: -12 }}
                          transition={{ duration: 0.16, ease: IOS_EASE }}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('button, a, input, select')) {
                              return;
                            }
                            setDrawerTxId(t.id);
                          }}
                          className={`cursor-pointer transition-colors ${
                            drawerTxId === t.id || isExpanded
                              ? 'bg-sky-500/8 hover:bg-sky-500/12'
                              : 'hover:bg-sky-500/[0.04] dark:hover:bg-sky-500/[0.06]'
                          }`}
                        >
                        <td className="py-3.5 px-4 font-num text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={
                                isExpanded
                                  ? tx(`Tutup ringkasan baris ${t.description}`, `Collapse row summary ${t.description}`)
                                  : tx(`Buka ringkasan baris ${t.description}`, `Expand row summary ${t.description}`)
                              }
                              onClick={() =>
                                setExpandedTxId((curr) => (curr === t.id ? null : t.id))
                              }
                              className="p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                            >
                              <motion.span
                                animate={{ rotate: isExpanded ? 90 : 0 }}
                                transition={{ duration: 0.16, ease: IOS_EASE }}
                                className="inline-flex"
                              >
                                <ChevronRight className="h-3.5 w-3.5" />
                              </motion.span>
                            </button>
                            <span>{formatDate(t.date)}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {renderDirectionIcon(t.type)}
                            <div className="min-w-0 max-w-[200px]">
                              <MarqueeText as="div" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {meta?.shortLabel || t.type}
                              </MarqueeText>
                              <MarqueeText as="div" className="text-xs text-slate-500 dark:text-slate-400">
                                {meta?.journalHint}
                              </MarqueeText>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-800 dark:text-slate-200 max-w-[280px]">
                          <MarqueeText as="div" className="text-sm font-semibold max-w-[260px]">
                            {t.description}
                          </MarqueeText>
                          {t.qty != null && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-num mt-0.5">
                              {t.type === 'penjualan_part' ? (
                                <>
                                  {tx('Qty', 'Qty')}: {t.qty} {tx('unit', 'units')} · {tx('Jual', 'Sold')}{' '}
                                  {formatMoney(
                                    Math.round(t.nominal / Math.max(1, t.qty)),
                                    sym
                                  )}
                                  /unit
                                  {t.unitPrice != null && t.unitPrice > 0
                                    ? ` · ${tx('HPP', 'COGS')} ${formatMoney(t.unitPrice, sym)}/unit`
                                    : ''}
                                </>
                              ) : (
                                <>
                                  {tx('Qty', 'Qty')}: {t.qty}
                                  {t.unitPrice != null
                                    ? ` × ${formatMoney(t.unitPrice, sym)}`
                                    : ''}
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {(() => {
                            const catVis = getCategoryVisual(t.category);
                            return (
                              <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${catVis.badgeClass}`}>
                                <span className={`h-2 w-2 rounded-full shrink-0 ${catVis.dotClass}`} />
                                <span>{t.category}</span>
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-num text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatMoney(t.nominal, sym)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {isCashInflow ? (
                            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              {tx('Kas Diterima', 'Cash Received')}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">
                              {tx('Selesai', 'Settled')}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(t)}
                              aria-label={tx(`Edit transaksi ${t.description}`, `Edit transaction ${t.description}`)}
                              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTx(t)}
                              aria-label={tx(`Hapus transaksi ${t.description}`, `Delete transaction ${t.description}`)}
                              className="p-1.5 rounded-md text-rose-500 hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                        </motion.tr>
                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.tr
                              key={`${t.id}-detail`}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.14 }}
                              className="bg-slate-50/75 dark:bg-[#0B111D]/85"
                            >
                              <td colSpan={7} className="p-0">
                                <motion.div
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{ duration: 0.2, ease: IOS_EASE }}
                                  className="overflow-hidden"
                                >
                                  <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs border-t border-slate-200/70 dark:border-slate-800/70">
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Jenis Jurnal Lengkap', 'Full Transaction Type')}
                                      </p>
                                      <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                                        {meta?.label || t.type}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Komponen / Unit Terkait', 'Related Component / Unit')}
                                      </p>
                                      <p className="mt-0.5 font-medium text-slate-700 dark:text-slate-300 font-num">
                                        {t.partName
                                          ? `${t.partName}${t.qty ? ` (${t.qty}×)` : ''}`
                                          : t.usedPcId
                                            ? tx(`Unit PC Bekas #${t.usedPcId}`, `Used PC Unit #${t.usedPcId}`)
                                            : t.qty != null
                                              ? `${t.qty} ${tx('unit', 'units')}`
                                              : '-'}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Status Pencatatan', 'Posting Status')}
                                      </p>
                                      <p className="mt-0.5 font-medium text-slate-700 dark:text-slate-300 font-num">
                                        {isCashInflow
                                          ? tx(
                                              `Kas diterima (${formatDate(t.paidDate || t.date)})`,
                                              `Cash received (${formatDate(t.paidDate || t.date)})`
                                            )
                                          : tx(
                                              `Tercatat (${formatDate(t.date)})`,
                                              `Recorded (${formatDate(t.date)})`
                                            )}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Catatan Tambahan', 'Additional Notes')}
                                      </p>
                                      <p className="mt-0.5 text-slate-700 dark:text-slate-300">
                                        {t.notes?.trim()
                                          ? t.notes
                                          : tx('Tidak ada catatan tambahan', 'No additional notes')}
                                      </p>
                                    </div>
                                  </div>
                                </motion.div>
                              </td>
                            </motion.tr>
                          )}
                        </AnimatePresence>
                      </Fragment>
                    );
                  })}
                </AnimatePresence>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111D] text-xs">
          <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300 font-num">
            <span>
              {tx(
                `Menampilkan ${pagination.startItem}–${pagination.endItem} dari ${pagination.totalItems} transaksi`,
                `Showing ${pagination.startItem}–${pagination.endItem} of ${pagination.totalItems} entries`
              )}
            </span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label={tx('Jumlah baris per halaman', 'Rows per page')}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2 py-1 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value={10}>10 / {tx('hal.', 'page')}</option>
              <option value={20}>20 / {tx('hal.', 'page')}</option>
              <option value={50}>50 / {tx('hal.', 'page')}</option>
              <option value={0}>{tx('Semua baris', 'All rows')}</option>
            </select>
          </div>

          {pagination.totalPages > 1 && (
            <div className="flex items-center gap-1.5 font-num">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label={tx('Halaman sebelumnya', 'Previous page')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 font-semibold"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>{tx('Sebelumnya', 'Prev')}</span>
              </button>
              <span className="px-2 text-slate-600 dark:text-slate-300 font-semibold">
                {tx(
                  `Hal. ${pagination.page} / ${pagination.totalPages}`,
                  `Page ${pagination.page} / ${pagination.totalPages}`
                )}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                aria-label={tx('Halaman berikutnya', 'Next page')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 font-semibold"
              >
                <span>{tx('Berikutnya', 'Next')}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </SurfaceCard>

      {/* Create Transaction Pop-Up */}
      <CreateTransactionModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        state={state}
        onCreateTransaction={onCreateTransaction}
        onAddToCart={onAddToCart}
        onOpenCart={onOpenCart}
      />


      {/* Edit Transaction Pop-Up */}
      <Modal
        open={Boolean(editingTx)}
        onClose={() => setEditingTx(null)}
        title={tx('Edit Transaksi', 'Edit Transaction')}
        subtitle={editingTx?.description}
        icon={<Pencil className="h-4 w-4" />}
        tone="sky"
        size="md"
        titleId="edit-tx-title"
        closeAriaLabel={tx('Tutup modal edit transaksi', 'Close edit transaction modal')}
      >
        {editingTx && (
          <form onSubmit={handleEditSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {tx('Tanggal', 'Date')}
              </label>
              <input
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                required
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {tx('Kategori', 'Category')}
                </label>
                <input
                  type="text"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {tx(`Nominal (${sym})`, `Amount (${sym})`)}
                </label>
                <input
                  type="number"
                  value={editNominal}
                  onChange={(e) => setEditNominal(e.target.value)}
                  required
                  className={`font-num ${inputClass}`}
                />
              </div>
            </div>
            {editingTx.qty != null && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {tx('Jumlah (Qty)', 'Quantity')}
                </label>
                <input
                  type="number"
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value)}
                  className={`font-num ${inputClass}`}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {tx('Catatan', 'Notes')}
              </label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                {tx('Batal', 'Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
              >
                {tx('Simpan Perubahan', 'Save Changes')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingTx)}
        title={tx('Hapus Transaksi?', 'Delete Transaction?')}
        message={
          deletingTx
            ? tx(
                `Transaksi "${deletingTx.description}" (${formatMoney(deletingTx.nominal, sym)}) akan dihapus dan jurnal terkait ikut disesuaikan.`,
                `Transaction "${deletingTx.description}" (${formatMoney(deletingTx.nominal, sym)}) will be deleted and related ledger entries adjusted.`
              )
            : ''
        }
        confirmLabel={tx('Ya, Hapus Transaksi', 'Yes, Delete')}
        tone="danger"
        busy={deletingBusy}
        onCancel={() => setDeletingTx(null)}
        onConfirm={async () => {
          if (!deletingTx) return;
          setDeletingBusy(true);
          try {
            await onDeleteTransaction(deletingTx.id);
            setDeletingTx(null);
            if (drawerTxId === deletingTx.id) setDrawerTxId(null);
          } finally {
            setDeletingBusy(false);
          }
        }}
      />

      {/* Slide-Over Transaction Detail Drawer */}
      <SlideOverDrawer
        open={Boolean(drawerTx)}
        onClose={() => setDrawerTxId(null)}
        title={drawerTx ? `${tx('Detail Transaksi', 'Transaction Detail')} #${drawerTx.id}` : ''}
        subtitle={
          drawerTx
            ? `${formatDate(drawerTx.date, true)} · ${getTransactionTypeMetaLocalized(drawerTx.type as TransactionType, lang)?.label || drawerTx.type}`
            : undefined
        }
        icon={<Receipt className="h-4 w-4" />}
        tone={
          drawerTx && INFLOW_TYPES.has(drawerTx.type)
            ? 'emerald'
            : drawerTx && OUTFLOW_TYPES.has(drawerTx.type)
              ? 'amber'
              : 'sky'
        }
        widthClass="max-w-lg"
        titleId="tx-detail-drawer-title"
        closeAriaLabel={tx('Tutup laci detail transaksi', 'Close transaction details drawer')}
        footer={
          drawerTx && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = drawerTx;
                    setDrawerTxId(null);
                    openEdit(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>{tx('Edit Transaksi', 'Edit')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingTx(drawerTx)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/35 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{tx('Hapus', 'Delete')}</span>
                </button>
              </div>
            </div>
          )
        }
      >
        {drawerTx && (() => {
          const meta = getTransactionTypeMetaLocalized(drawerTx.type as TransactionType, lang);
          const isInflow = INFLOW_TYPES.has(drawerTx.type);
          const isOutflow = OUTFLOW_TYPES.has(drawerTx.type);
          return (
            <div className="space-y-4">
              {/* Highlighted Amount Card */}
              <div
                className={`rounded-2xl border p-5 flex items-center justify-between gap-3 ${
                  isInflow
                    ? 'border-emerald-500/35 surface-tint-emerald'
                    : isOutflow
                      ? 'border-rose-500/35 surface-tint-rose'
                      : 'border-sky-500/35 surface-tint-sky'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {tx('Nominal Transaksi', 'Transaction Amount')}
                  </p>
                  <p
                    className={`font-num mt-1 text-2xl sm:text-3xl font-extrabold ${
                      isInflow
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isOutflow
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-sky-600 dark:text-sky-400'
                    }`}
                  >
                    <ValueFlashHighlight
                      value={drawerTx.nominal}
                      resetKey={drawerTx.id}
                      positiveTone={isInflow ? 'emerald' : 'sky'}
                    >
                      {formatMoney(drawerTx.nominal, sym)}
                    </ValueFlashHighlight>
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-lg border ${
                    isInflow
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isInflow ? tx('Kas Diterima', 'Cash Received') : tx('Selesai', 'Settled')}
                </span>
              </div>

              {/* Description & Posting */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
                <div>
                  <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    {tx('Keterangan Lengkap', 'Full Description')}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                    {drawerTx.description}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {tx('Jenis & Dampak Jurnal', 'Type & Journal Impact')}
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                      {meta?.label || drawerTx.type}
                    </p>
                    {meta?.journalHint && (
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {meta.journalHint}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {tx('Kategori & Tanggal', 'Category & Date')}
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                      {drawerTx.category}
                    </p>
                    <p className="mt-0.5 font-num text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDate(drawerTx.date, true)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {tx('Komponen / Unit Terkait', 'Related Component / Unit')}
                    </p>
                    <p className="mt-0.5 font-medium text-slate-800 dark:text-slate-200 font-num">
                      {drawerTx.partName
                        ? `${drawerTx.partName}${drawerTx.qty ? ` (${drawerTx.qty}×)` : ''}`
                        : drawerTx.usedPcId
                          ? tx(`Unit PC Bekas #${drawerTx.usedPcId}`, `Used PC Unit #${drawerTx.usedPcId}`)
                          : drawerTx.qty != null
                            ? `${drawerTx.qty} ${tx('unit', 'units')}`
                            : '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {tx('Rincian Harga / Unit', 'Unit Pricing Breakdown')}
                    </p>
                    <p className="mt-0.5 font-num font-medium text-slate-800 dark:text-slate-200">
                      {drawerTx.type === 'penjualan_part' && drawerTx.qty ? (
                        <>
                          {tx('Jual', 'Sold')}{' '}
                          {formatMoney(Math.round(drawerTx.nominal / Math.max(1, drawerTx.qty)), sym)}
                          /unit
                          {drawerTx.unitPrice != null && drawerTx.unitPrice > 0
                            ? ` · ${tx('HPP', 'COGS')} ${formatMoney(drawerTx.unitPrice, sym)}/unit`
                            : ''}
                        </>
                      ) : drawerTx.qty != null && drawerTx.unitPrice != null ? (
                        `${drawerTx.qty} × ${formatMoney(drawerTx.unitPrice, sym)}`
                      ) : (
                        formatMoney(drawerTx.nominal, sym)
                      )}
                    </p>
                  </div>
                </div>


                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                  <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    {tx('Catatan Tambahan', 'Additional Notes')}
                  </p>
                  <p className="mt-0.5 text-slate-700 dark:text-slate-300">
                    {drawerTx.notes?.trim()
                      ? drawerTx.notes
                      : tx('Tidak ada catatan tambahan', 'No additional notes')}
                  </p>
                </div>
              </div>
            </div>
          );
        })()}
      </SlideOverDrawer>
    </div>
  );
}
