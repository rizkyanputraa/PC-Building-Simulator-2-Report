import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Cpu,
  Gauge,
  Inbox,
  ListChecks,
  Mail,
  Plus,
  Receipt,
  Repeat,
  Search,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getOrderDeadlineStatus,
  getOrderWorkReadiness,
} from '../../lib/accounting.ts';
import { DEFAULT_START_DATE_ISO, type TransactionType } from '../../lib/constants.ts';
import {
  getTransactionTypeMetaLocalized,
  localizeOrderDeadlineLabel,
} from '../../lib/i18n.ts';
import {
  buildCustomerDirectory,
  filterAndSortCustomers,
  type CustomerFilterMode,
  type CustomerProfileSummary,
  type CustomerSortBy,
} from '../../lib/journalAndClients.ts';
import type { WorkshopState } from '../../lib/seedData.ts';
import { useLanguage } from '../LanguageContext.tsx';
import {
  AnimatedNumber,
  IOS_EASE,
  MarqueeText,
  SegmentedTabs,
  StaggerCard,
  SurfaceCard,
} from '../MotionPrimitives.tsx';

interface ClientsViewProps {
  state: WorkshopState;
  onCreateOrderForClient: (customerName: string) => void;
  onGoToOrders: () => void;
  onGoToTransactions: () => void;
}

function formatClientDisplayName(displayName: string, lang: 'id' | 'en'): string {
  if (lang === 'en' && /^Pelanggan Email #/i.test(displayName)) {
    return displayName.replace(/^Pelanggan /i, 'Client ');
  }
  return displayName;
}

export function ClientsView({
  state,
  onCreateOrderForClient,
  onGoToOrders,
  onGoToTransactions,
}: ClientsViewProps) {
  const { lang, tx, formatDate, formatMoney, formatNum } = useLanguage();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<CustomerFilterMode>('all');
  const [sortBy, setSortBy] = useState<CustomerSortBy>('revenue_desc');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);

  const directory = useMemo(() => buildCustomerDirectory(state), [state]);

  const filteredClients = useMemo(
    () =>
      filterAndSortCustomers(directory, {
        search,
        filter: filterMode,
        sortBy,
      }),
    [directory, search, filterMode, sortBy]
  );

  useEffect(() => {
    if (filteredClients.length === 0) {
      setSelectedClientId(null);
      return;
    }
    if (!selectedClientId || !filteredClients.some((c) => c.id === selectedClientId)) {
      setSelectedClientId(filteredClients[0].id);
    }
  }, [filteredClients, selectedClientId]);

  const selectedClient: CustomerProfileSummary | null = useMemo(
    () => filteredClients.find((c) => c.id === selectedClientId) ?? filteredClients[0] ?? null,
    [filteredClients, selectedClientId]
  );

  const metrics = useMemo(() => {
    const activeClients = directory.filter((c) => c.activeOrdersCount > 0).length;
    const repeatClients = directory.filter((c) => c.isRepeat).length;
    const totalClientRevenue = directory.reduce((sum, c) => sum + c.totalRevenue, 0);
    return {
      totalClients: directory.length,
      activeClients,
      repeatClients,
      totalClientRevenue,
    };
  }, [directory]);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Direktori & Riwayat Pelanggan', 'Client Directory & Service History')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Pantau rekam jejak servis, kontribusi omzet tunai, riwayat pembelian, serta spesifikasi PC tiap pelanggan.',
              'Track repair history, cash revenue contribution, purchase history, and PC build specs per client.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToOrders}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap transition-colors"
          >
            <Inbox className="h-4 w-4 text-sky-500" />
            <span>{tx('Lihat Antrean Pesanan', 'View Order Queue')}</span>
          </button>
          <button
            type="button"
            onClick={() => onCreateOrderForClient('')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/25 transition-all active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>{tx('Tambah Pesanan Baru', 'New Client Order')}</span>
          </button>
        </div>
      </div>

      {/* 4 Colorful Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StaggerCard index={0} className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Total Pelanggan Terdaftar', 'Registered Clients')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <AnimatedNumber
                value={metrics.totalClients}
                formatter={(v) => `${formatNum(v)} ${tx('klien', 'clients')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-sky-500/25">
            <Users className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard index={1} className="surface-card surface-tint-indigo surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-indigo-700 dark:text-indigo-300">
              {tx('Pelanggan Pesanan Aktif', 'Clients With Active Orders')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-indigo-600 dark:text-indigo-400">
              <AnimatedNumber
                value={metrics.activeClients}
                formatter={(v) => `${formatNum(v)} ${tx('aktif', 'active')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-indigo-500/25">
            <Wrench className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard index={2} className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Pelanggan Tetap', 'Repeat Clients')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              <AnimatedNumber
                value={metrics.repeatClients}
                formatter={(v) => `${formatNum(v)} ${tx('klien', 'clients')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-sm shadow-amber-500/25">
            <Repeat className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard index={3} className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Akumulasi Omzet Pelanggan', 'Cumulative Client Revenue')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber
                value={metrics.totalClientRevenue}
                formatter={(v) => formatMoney(v, sym)}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/25">
            <TrendingUp className="h-6 w-6" />
          </span>
        </StaggerCard>
      </div>

      {/* Filters & Sort Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx(
                'Cari nama pelanggan, email, atau layanan...',
                'Search client name, email, or service...'
              )}
              aria-label={tx('Cari pelanggan', 'Search clients')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <SegmentedTabs
            layoutId="clients-filter-tabs"
            value={filterMode}
            onChange={setFilterMode}
            options={[
              { id: 'all', label: tx('Semua', 'All'), count: directory.length },
              {
                id: 'active_orders',
                label: tx('Pesanan Aktif', 'Active Orders'),
                count: metrics.activeClients,
              },
              {
                id: 'repeat',
                label: tx('Pelanggan Tetap', 'Repeat'),
                count: metrics.repeatClients,
              },
            ]}
          />
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="client-sort-select"
            className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
          >
            {tx('Urutkan:', 'Sort by:')}
          </label>
          <select
            id="client-sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as CustomerSortBy)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 text-sm font-medium text-slate-900 dark:text-slate-100"
          >
            <option value="revenue_desc">{tx('Omzet Tertinggi', 'Highest Revenue')}</option>
            <option value="recent_desc">{tx('Aktivitas Terbaru', 'Most Recent Activity')}</option>
            <option value="orders_desc">{tx('Jumlah Pesanan', 'Most Orders')}</option>
            <option value="name_asc">{tx('Nama Pelanggan (A–Z)', 'Client Name (A–Z)')}</option>
          </select>
        </div>
      </div>

      {/* Master-Detail Client Directory */}
      {filteredClients.length === 0 ? (
        <SurfaceCard className="surface-card rounded-2xl p-10 text-center">
          <Users className="mx-auto h-9 w-9 text-slate-400 mb-2.5" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {directory.length === 0
              ? tx(
                  'Belum ada data pelanggan yang tercatat di pembukuan.',
                  'No client profiles are recorded in the ledger yet.'
                )
              : tx(
                  'Tidak ada pelanggan yang sesuai dengan kata kunci atau filter.',
                  'No clients match your search query or selected filter.'
                )}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tx(
              'Profil pelanggan otomatis terbentuk dari Pesanan Pelanggan dan transaksi penjualan.',
              'Client profiles are automatically compiled from Client Orders and sales transactions.'
            )}
          </p>
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Client Directory List */}
          <div className="lg:col-span-5 space-y-3">
            {filteredClients.map((client, idx) => {
              const isSelected = selectedClient?.id === client.id;
              const avatarGradients = [
                'from-sky-500 to-indigo-600',
                'from-emerald-500 to-teal-600',
                'from-violet-500 to-purple-600',
                'from-amber-500 to-orange-500',
              ];
              const avatarGrad = avatarGradients[idx % avatarGradients.length];
              return (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => setSelectedClientId(client.id)}
                  className={`w-full text-left rounded-2xl border p-4.5 transition-all ${
                    isSelected
                      ? 'surface-card surface-tint-sky border-sky-500/70 shadow-sm'
                      : 'surface-card surface-card-interactive hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span
                        className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${avatarGrad} text-white font-bold text-sm shrink-0 shadow-xs`}
                      >
                        {client.displayName.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <MarqueeText as="h3" className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                            {formatClientDisplayName(client.displayName, lang)}
                          </MarqueeText>
                          {client.isRepeat && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 text-[11px] font-semibold">
                              <Repeat className="h-3 w-3" />
                              {tx('Tetap', 'Repeat')}
                            </span>
                          )}
                        </div>
                        {client.contactLabel ? (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                            <Mail className="h-3.5 w-3.5 shrink-0" />
                            <MarqueeText className="flex-1">{client.contactLabel}</MarqueeText>
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                            {tx('Klien Bengkel', 'Workshop Client')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-num text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                        {formatMoney(client.totalRevenue, sym)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-num">
                        {client.lastActivityDate
                          ? formatDate(client.lastActivityDate)
                          : '-'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300 font-num">
                      <span>
                        {client.totalOrdersCount} {tx('pesanan', 'orders')}
                      </span>
                      <span>·</span>
                      <span>
                        {client.transactions.length} {tx('transaksi', 'entries')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {client.activeOrdersCount > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-sky-500/12 text-sky-700 dark:text-sky-300 font-semibold">
                          {client.activeOrdersCount} {tx('aktif', 'active')}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Column: Client Service & Transaction Detail */}
          <div className="lg:col-span-7">
            <AnimatePresence mode="wait">
              {selectedClient && (
                <motion.div
                  key={selectedClient.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: IOS_EASE }}
                >
                  <SurfaceCard className="surface-card rounded-2xl p-5 sm:p-6 space-y-6">
                    {/* Profile Header */}
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800/80 pb-5">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white font-bold text-base shrink-0 shadow-sm shadow-sky-500/25">
                          {selectedClient.displayName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <MarqueeText as="h3" className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                              {formatClientDisplayName(selectedClient.displayName, lang)}
                            </MarqueeText>
                            {selectedClient.isRepeat && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 text-xs font-semibold">
                                <Sparkles className="h-3.5 w-3.5" />
                                {tx('Pelanggan Tetap', 'Repeat Client')}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                            {selectedClient.contactLabel || tx('Tanpa detail kontak tercatat', 'No contact tag recorded')}
                            {selectedClient.lastActivityDate && (
                              <>
                                {' · '}
                                {tx('Aktivitas terakhir:', 'Last activity:')}{' '}
                                <span className="font-num font-medium text-slate-700 dark:text-slate-300">
                                  {formatDate(selectedClient.lastActivityDate, true)}
                                </span>
                              </>
                            )}
                          </p>
                          {selectedClient.serviceCategories.length > 0 && (
                            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                              {tx('Layanan terkait:', 'Related services:')}{' '}
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {selectedClient.serviceCategories.join(' · ')}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onCreateOrderForClient(selectedClient.primaryOrderName || selectedClient.displayName)
                        }
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/20 transition-all active:scale-95"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{tx('Buat Pesanan Klien', 'New Order for Client')}</span>
                      </button>
                    </div>

                    {/* 4 Mini Client Financial Metrics */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="surface-card surface-tint-emerald rounded-xl p-3.5">
                        <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                          {tx('Total Omzet', 'Total Revenue')}
                        </p>
                        <p className="font-num mt-1 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                          {formatMoney(selectedClient.totalRevenue, sym)}
                        </p>
                      </div>

                      <div className="surface-card rounded-xl p-3.5">
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          {tx('HPP Komponen', 'Parts COGS')}
                        </p>
                        <p className="font-num mt-1 text-lg font-extrabold text-slate-900 dark:text-slate-100">
                          {formatMoney(selectedClient.partsCostCogs, sym)}
                        </p>
                      </div>

                      <div className="surface-card surface-tint-sky rounded-xl p-3.5">
                        <p className="text-xs font-medium text-sky-700 dark:text-sky-300">
                          {tx('Kontribusi Bersih', 'Net Margin')}
                        </p>
                        <p className="font-num mt-1 text-lg font-extrabold text-sky-600 dark:text-sky-400">
                          {formatMoney(selectedClient.netContribution, sym)}
                        </p>
                      </div>

                      <div className="surface-card surface-tint-violet rounded-xl p-3.5">
                        <p className="text-xs font-medium text-violet-700 dark:text-violet-300">
                          {tx('Pesanan Selesai', 'Completed Orders')}
                        </p>
                        <p className="font-num mt-1 text-lg font-extrabold text-violet-600 dark:text-violet-400">
                          {formatNum(selectedClient.completedOrdersCount)} /{' '}
                          {formatNum(selectedClient.totalOrdersCount)}
                        </p>
                      </div>
                    </div>

                    {/* Service Orders History */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                          <Wrench className="h-4 w-4 text-sky-500" />
                          <span>
                            {tx('Riwayat Pesanan & Servis', 'Service & Build Order History')} (
                            {selectedClient.orders.length})
                          </span>
                        </h4>
                        {selectedClient.pendingNeedsCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                            <ClipboardList className="h-3.5 w-3.5" />
                            <span>
                              {selectedClient.pendingNeedsCount}{' '}
                              {tx('komponen belum terpenuhi', 'pending parts')}
                            </span>
                          </span>
                        )}
                      </div>

                      {selectedClient.orders.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400">
                          {tx(
                            'Pelanggan ini tercatat langsung melalui transaksi penjualan tanpa antrean pesanan servis.',
                            'This client was recorded directly through a sales transaction without a service queue entry.'
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {selectedClient.orders.map((order) => {
                            const tasks = Array.isArray(order.tasks) ? order.tasks : [];
                            const doneTasks = tasks.filter((t) => t.done).length;
                            const dl = getOrderDeadlineStatus(order.deadlineDate, order.status, today);
                            const readiness = getOrderWorkReadiness(order.orderDate, today);
                            const statusLabel =
                              order.status === 'completed'
                                ? tx('Selesai', 'Completed')
                                : order.status === 'in_progress'
                                  ? tx('Sedang Dikerjakan', 'In Progress')
                                  : readiness.isWaitingDelivery
                                    ? tx('Menunggu Pengiriman', 'Awaiting Delivery')
                                    : tx('Siap Dikerjakan', 'Ready to Work');

                            return (
                              <div
                                key={order.id}
                                className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D] p-3.5 space-y-2"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                      #{order.id} · {order.serviceCategory}
                                    </p>
                                    <p className="text-[11px] font-num text-slate-500 dark:text-slate-400">
                                      {tx('Masuk:', 'Received:')} {formatDate(order.orderDate)}
                                      {order.completedDate
                                        ? ` · ${tx('Selesai:', 'Completed:')} ${formatDate(order.completedDate)}`
                                        : dl.urgency !== 'none'
                                          ? ` · ${localizeOrderDeadlineLabel(dl, order.deadlineDate, lang)}`
                                          : ''}
                                    </p>
                                  </div>
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                                      order.status === 'completed'
                                        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                                        : order.status === 'in_progress'
                                          ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                                          : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {order.status === 'completed' ? (
                                      <CheckCircle2 className="h-3 w-3" />
                                    ) : (
                                      <CalendarClock className="h-3 w-3" />
                                    )}
                                    {statusLabel}
                                  </span>
                                </div>

                                {order.jobDescription?.trim() && (
                                  <p className="text-xs text-slate-700 dark:text-slate-200">
                                    {order.jobDescription}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-num">
                                  {order.serviceFee != null && (
                                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                                      <Wallet className="h-3 w-3" />
                                      {tx('Jasa:', 'Fee:')} {formatMoney(order.serviceFee, sym)}
                                    </span>
                                  )}
                                  {order.maxBudget != null && order.maxBudget > 0 && (
                                    <span className="inline-flex items-center gap-1">
                                      <Wallet className="h-3 w-3 text-slate-400" />
                                      {tx('Anggaran Maks.:', 'Budget Cap:')} {formatMoney(order.maxBudget, sym)}
                                    </span>
                                  )}
                                  {order.target3dMark != null && order.target3dMark > 0 && (
                                    <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-semibold">
                                      <Gauge className="h-3 w-3" />
                                      3DMark {formatNum(order.target3dMark)}
                                    </span>
                                  )}
                                  {tasks.length > 0 && (
                                    <span className="inline-flex items-center gap-1">
                                      <ListChecks className="h-3 w-3 text-sky-500" />
                                      {doneTasks}/{tasks.length} {tx('tugas selesai', 'tasks done')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Linked Transactions */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                          <Receipt className="h-4 w-4 text-emerald-500" />
                          <span>
                            {tx('Riwayat Transaksi & Pembayaran Tunai', 'Transactions & Cash Ledger')} (
                            {selectedClient.transactions.length})
                          </span>
                        </h4>
                        <button
                          type="button"
                          onClick={onGoToTransactions}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          <span>{tx('Buka Jurnal Lengkap', 'Open Full Journal')}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>

                      {selectedClient.transactions.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400">
                          {tx(
                            'Belum ada transaksi pendapatan atau pemakaian komponen yang tercatat untuk klien ini.',
                            'No revenue or part usage transactions recorded for this client yet.'
                          )}
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0B111D]">
                          {selectedClient.transactions.map((t) => {
                            const meta = getTransactionTypeMetaLocalized(t.type as TransactionType, lang);
                            const isCashSale =
                              t.type === 'penjualan_rakitan' ||
                              t.type === 'penjualan_pc_bekas' ||
                              t.type === 'pendapatan_jasa' ||
                              t.type === 'penjualan_part';
                            const isPartCogs = t.type === 'pemakaian_part';
                            return (
                              <div
                                key={t.id}
                                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    {isPartCogs ? (
                                      <Cpu className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                    ) : (
                                      <UserCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                    )}
                                    <MarqueeText as="p" className="font-semibold text-slate-900 dark:text-slate-100 flex-1">
                                      {t.description}
                                    </MarqueeText>
                                  </div>
                                  <p className="mt-0.5 text-[11px] font-num text-slate-500 dark:text-slate-400">
                                    {formatDate(t.date)} · {meta.shortLabel}
                                    {t.partName ? ` · ${t.partName}` : ''}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2.5 shrink-0">
                                  <span
                                    className={`font-num font-bold ${
                                      isPartCogs
                                        ? 'text-slate-600 dark:text-slate-300'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {isPartCogs ? `${tx('HPP', 'COGS')} ` : ''}
                                    {formatMoney(t.nominal, sym)}
                                  </span>

                                  {isCashSale && (
                                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                      {tx('Tunai', 'Cash')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </SurfaceCard>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </div>
  );
}
