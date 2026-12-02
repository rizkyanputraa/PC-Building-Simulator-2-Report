import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  Plus,
  Search,
  ShoppingCart,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AudioEqualizerBars,
  CART_LANDED_EVENT,
  CashDeltaBadge,
  CelebrationBurst,
  DayDateTicker,
  FlyToCartOverlay,
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  IOS_SPRING,
  MarqueeText,
  OdometerCount,
  UrgentPulseDot,
  ValueFlashHighlight,
  WorkspaceLoadingSkeleton,
} from './components/MotionPrimitives.tsx';
import { CartCheckoutModal } from './components/CartCheckoutModal.tsx';
import { CommandPaletteModal } from './components/CommandPaletteModal.tsx';
import { CreateOrderModal } from './components/CreateOrderModal.tsx';
import { CreateTransactionModal } from './components/CreateTransactionModal.tsx';
import { DailyRecapModal } from './components/DailyRecapModal.tsx';
import { InitialCapitalModal } from './components/InitialCapitalModal.tsx';
import { useLanguage } from './components/LanguageContext.tsx';
import { Sidebar, type NavTab } from './components/Sidebar.tsx';
import { ToastBanner, type ToastItem } from './components/ToastBanner.tsx';
import { ChartsView } from './components/views/ChartsView.tsx';
import { ClientsView } from './components/views/ClientsView.tsx';
import { DashboardView } from './components/views/DashboardView.tsx';
import { EquipmentView } from './components/views/EquipmentView.tsx';
import { InventoryView } from './components/views/InventoryView.tsx';
import { MasterPartsView } from './components/views/MasterPartsView.tsx';
import { NeedsListView } from './components/views/NeedsListView.tsx';
import { NotesView } from './components/views/NotesView.tsx';
import { OrdersView } from './components/views/OrdersView.tsx';
import { RecipesView } from './components/views/RecipesView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';
import { SettingsView } from './components/views/SettingsView.tsx';
import { TransactionsView } from './components/views/TransactionsView.tsx';
import { UsedPcsView } from './components/views/UsedPcsView.tsx';
import { useWorkshopData } from './hooks/useWorkshopData.ts';
import {
  buildEquipmentRegister,
  computeBalanceSheet,
  computeDailyRecap,
  computeIncomeStatement,
  type DailyRecapReport,
} from './lib/accounting.ts';
import {
  getBackgroundPresetMeta,
  isPhotoBackgroundPreset,
  loadStoredBackgroundPreset,
  loadStoredDarkTheme,
  saveStoredBackgroundPreset,
  saveStoredDarkTheme,
  type WorkspaceBackgroundPreset,
} from './lib/backgroundPresets.ts';
import { getThemeBackgroundImageSrc } from './lib/themeImages.ts';
import { DEFAULT_START_DATE_ISO, type TransactionType } from './lib/constants.ts';
import type { CommandPaletteItem } from './lib/commandSearch.ts';
import {
  sanitizeFileSlug,
  serializeWorkshopBackup,
  triggerBlobDownload,
} from './lib/exportBackup.ts';
import { getNavTabLabel } from './lib/i18n.ts';
import { buildSingleStatementsPdfDoc } from './lib/pdfReport.ts';
import {
  isSoundEnabled,
  playSound,
  setSoundEnabled,
  subscribeSoundSettings,
  unlockAudio,
  wasSemanticSoundPlayedRecently,
} from './lib/soundEffects.ts';

export default function App() {
  const {
    user,
    state,
    loading,
    error,
    setError,
    canUndo,
    lastUndoLabel,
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
    listBuildOnShop,
    listUsedPcOnShop,
    updateShopListingPrice,
    deleteShopListing,
    sellShopListing,
    sellMultipleShopListings,
    updateUsedPc,
    upsertPart,
    adjustPartStock,
    addNeedsItem,
    updateNeedsItemMeta,
    fulfillNeedsItem,
    deleteNeedsItem,
    saveRecipe,
    deleteRecipe,
    instantiateRecipe,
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
  } = useWorkshopData();

  const { lang, setLang, tx, formatDate, formatMoney } = useLanguage();

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [reportsSection, setReportsSection] = useState<'statements' | 'comparison' | 'ratios' | 'cashflow'>('statements');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => loadStoredDarkTheme());
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());
  const [bgPreset, setBgPreset] = useState<WorkspaceBackgroundPreset>(() =>
    loadStoredBackgroundPreset()
  );
  const [failedBgImageKey, setFailedBgImageKey] = useState<string | null>(null);
  const [initialCapitalOpen, setInitialCapitalOpen] = useState(false);
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);
  const [quickOrderCustomerName, setQuickOrderCustomerName] = useState<string>('');
  const [quickTxOpen, setQuickTxOpen] = useState(false);
  const [quickTxInitialType, setQuickTxInitialType] =
    useState<TransactionType>('penjualan_rakitan');
  const [cartOpen, setCartOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [dailyRecapReport, setDailyRecapReport] = useState<DailyRecapReport | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [celebrationKey, setCelebrationKey] = useState(0);
  const [slotSwitching, setSlotSwitching] = useState(false);

  const triggerCelebration = useCallback(() => {
    setCelebrationKey((k) => k + 1);
  }, []);

  useEffect(() => subscribeSoundSettings(() => setSoundEnabledState(isSoundEnabled())), []);

  const handleToggleSound = useCallback(() => {
    unlockAudio();
    const next = !isSoundEnabled();
    setSoundEnabled(next);
    setSoundEnabledState(next);
    if (next) {
      playSound('toggle', { force: true });
    }
  }, []);

  // Global sound listener: covers every button click, tab switch, checkbox toggle, and dropdown select
  useEffect(() => {
    const handleUnlock = () => unlockAudio();

    const handleDocumentClick = (e: MouseEvent) => {
      if (!isSoundEnabled()) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const clickable = target.closest('button, [role="button"], a[href]') as HTMLElement | null;
      if (!clickable) return;
      if (clickable.hasAttribute('disabled') || clickable.getAttribute('aria-disabled') === 'true') {
        return;
      }
      if (clickable.dataset.sfx === 'none') return;

      // Skip generic click if a specific semantic sound (cash/success/delete/etc.) already triggered
      if (wasSemanticSoundPlayedRecently(110)) return;
      playSound(clickable.dataset.sfx === 'nav' ? 'nav' : 'click');
    };

    const handleDocumentChange = (e: Event) => {
      if (!isSoundEnabled()) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.dataset.sfx === 'none') return;
      const tag = target.tagName;
      if (
        tag === 'SELECT' ||
        (tag === 'INPUT' &&
          ((target as HTMLInputElement).type === 'checkbox' ||
            (target as HTMLInputElement).type === 'radio'))
      ) {
        if (!wasSemanticSoundPlayedRecently(110)) {
          playSound('toggle');
        }
      }
    };

    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    document.addEventListener('click', handleDocumentClick, false);
    document.addEventListener('change', handleDocumentChange, false);
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      document.removeEventListener('click', handleDocumentClick, false);
      document.removeEventListener('change', handleDocumentChange, false);
    };
  }, []);

  useEffect(() => {
    if (error) {
      playSound('error');
    }
  }, [error]);

  const notify = useCallback((message: string, tone: 'success' | 'info' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    saveStoredDarkTheme(isDark);
  }, [isDark]);

  const handleChangeBgPreset = useCallback((next: WorkspaceBackgroundPreset) => {
    setBgPreset(next);
    saveStoredBackgroundPreset(next);
  }, []);

  useEffect(() => {
    if (window.scrollY > 0) {
      window.scrollTo(0, 0);
    }
  }, [activeTab]);

  // If user is signed in to Cloud SQL for the first time with no onboarding completed yet,
  // open the Initial Capital modal automatically so they can set Modal Awal or load demo data.
  useEffect(() => {
    if (user && !loading && !state.settings.onboardingCompleted && state.transactions.length === 0) {
      setInitialCapitalOpen(true);
    }
  }, [user, loading, state.settings.onboardingCompleted, state.transactions.length]);

  const pendingOrdersCount = (state.serviceOrders || []).filter(
    (o) => o.status !== 'completed'
  ).length;
  const pendingNeedsCount = state.needsItems.filter((n) => n.status !== 'completed').length;
  const activeNotesCount = (state.notes || []).filter((n) => !n.isDone).length;
  const activeUsedPcsCount = (state.usedPcs || []).filter((u) => u.status !== 'sold').length;

  const balanceSheet = useMemo(
    () => computeBalanceSheet(state.transactions),
    [state.transactions]
  );
  const sym = state.settings.currencySymbol;

  const [cartImpactKey, setCartImpactKey] = useState(0);
  const [balancePulseKey, setBalancePulseKey] = useState(0);
  const prevBalanceSigRef = useRef<string | null>(null);
  const prevPulseSlotRef = useRef<number | undefined>(state.activeSlotId);

  useEffect(() => {
    const onCartLanded = () => setCartImpactKey((k) => k + 1);
    window.addEventListener(CART_LANDED_EVENT, onCartLanded);
    return () => window.removeEventListener(CART_LANDED_EVENT, onCartLanded);
  }, []);

  useEffect(() => {
    const sig = `${state.transactions.length}:${balanceSheet.kas}:${balanceSheet.totalAset}:${balanceSheet.isBalanced}`;
    if (prevPulseSlotRef.current !== state.activeSlotId) {
      prevPulseSlotRef.current = state.activeSlotId;
      prevBalanceSigRef.current = sig;
      return;
    }
    if (prevBalanceSigRef.current === null) {
      prevBalanceSigRef.current = sig;
      return;
    }
    if (prevBalanceSigRef.current !== sig) {
      prevBalanceSigRef.current = sig;
      if (balanceSheet.isBalanced) {
        setBalancePulseKey((k) => k + 1);
      }
    }
  }, [
    state.activeSlotId,
    state.transactions.length,
    balanceSheet.kas,
    balanceSheet.totalAset,
    balanceSheet.isBalanced,
  ]);

  const activeSlotName = useMemo(
    () =>
      (state.slots || []).find((s) => s.id === state.activeSlotId)?.name || 'Career Utama',
    [state.slots, state.activeSlotId]
  );

  const cartCount = (state.cartItems || []).length;
  const inTransitCount = (state.pendingDeliveries || []).filter(
    (d) => d.status === 'in_transit'
  ).length;

  const activeDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const [advancingDay, setAdvancingDay] = useState(false);

  const handleAdvanceDay = useCallback(async () => {
    if (advancingDay) return;
    setAdvancingDay(true);
    try {
      const { nextDate, arrivedCount, skippedWeekend, recap } = await advanceDay(1);
      setDailyRecapReport(recap);
      playSound('advance_day');
      const parts: string[] = [
        tx(
          `Tanggal aktif berpindah ke ${formatDate(nextDate, true)}.`,
          `Active date advanced to ${formatDate(nextDate, true)}.`
        ),
      ];
      if (skippedWeekend) {
        parts.push(
          tx('Sabtu dan Minggu bengkel tutup.', 'Workshop is closed on Saturdays and Sundays.')
        );
      }
      if (arrivedCount > 0) {
        parts.push(
          tx(
            `${arrivedCount} pengiriman Next Day telah tiba dan dicatat ke Persediaan.`,
            `${arrivedCount} Next-Day shipment(s) arrived and were added to Inventory.`
          )
        );
      }
      if (recap.shopDisplay.newlySoldItems.length > 0) {
        const soldNames = recap.shopDisplay.newlySoldItems.map((s) => s.name).join(', ');
        parts.push(
          tx(
            `Pajangan toko terjual tunai: ${soldNames}.`,
            `Shop display sold for cash: ${soldNames}.`
          )
        );
      }
      notify(
        parts.join(' '),
        arrivedCount > 0 || recap.shopDisplay.newlySoldItems.length > 0 ? 'success' : 'info'
      );
    } finally {
      setAdvancingDay(false);
    }
  }, [advancingDay, advanceDay, notify, tx, formatDate]);

  const handleSwitchSlot = useCallback(
    async (slotId: number) => {
      setSlotSwitching(true);
      const startedAt = Date.now();
      try {
        await switchSaveSlot(slotId);
        const elapsed = Date.now() - startedAt;
        if (elapsed < 220) {
          await new Promise((r) => window.setTimeout(r, 220 - elapsed));
        }
        playSound('nav');
        const target = (state.slots || []).find((s) => s.id === slotId);
        if (target) {
          notify(
            tx(
              `Beralih ke slot pembukuan "${target.name}".`,
              `Switched to ledger slot "${target.name}".`
            ),
            'info'
          );
        }
      } finally {
        setSlotSwitching(false);
      }
    },
    [switchSaveSlot, state.slots, notify, tx]
  );

  const handleUndo = useCallback(async () => {
    if (!canUndo || undoing) return;
    setUndoing(true);
    try {
      const res = await undoLastAction();
      if (res.undone) {
        playSound('toggle');
        notify(
          res.label
            ? tx(`Tindakan dibatalkan: ${res.label}.`, `Action undone: ${res.label}.`)
            : tx('Tindakan terakhir berhasil dibatalkan.', 'Last action has been undone.'),
          'info'
        );
      }
    } finally {
      setUndoing(false);
    }
  }, [canUndo, undoing, undoLastAction, notify, tx]);

  const executeCommandPaletteItem = useCallback(
    (item: CommandPaletteItem) => {
      setCommandPaletteOpen(false);
      if (item.kind === 'reports_section') {
        playSound('nav');
        setReportsSection(item.reportsSection || 'statements');
        setActiveTab('laporan');
        return;
      }
      if (
        item.kind === 'nav' ||
        item.kind === 'order' ||
        item.kind === 'part' ||
        item.kind === 'transaction' ||
        item.kind === 'note'
      ) {
        if (item.targetTab) {
          playSound('nav');
          if (item.targetTab === 'laporan') setReportsSection('statements');
          setActiveTab(item.targetTab);
        }
        return;
      }
      if (item.kind === 'action') {
        switch (item.actionId) {
          case 'new_order':
            playSound('modal');
            setQuickOrderOpen(true);
            break;
          case 'new_tx':
            playSound('modal');
            setQuickTxInitialType('penjualan_rakitan');
            setQuickTxOpen(true);
            break;
          case 'open_cart':
            playSound('modal');
            setCartOpen(true);
            break;
          case 'advance_day':
            void handleAdvanceDay();
            break;
          case 'undo':
            void handleUndo();
            break;
          case 'export_backup': {
            const json = serializeWorkshopBackup(state, activeSlotName);
            const slug = sanitizeFileSlug(activeSlotName);
            const dateTag = state.settings.currentDate || DEFAULT_START_DATE_ISO;
            triggerBlobDownload(
              `backup-${slug}-${dateTag}.json`,
              json,
              'application/json;charset=utf-8;'
            );
            playSound('success');
            notify(
              tx(
                `Cadangan JSON slot "${activeSlotName}" berhasil diunduh.`,
                `JSON backup for slot "${activeSlotName}" downloaded successfully.`
              )
            );
            break;
          }
          case 'print_report': {
            playSound('success');
            setReportsSection('statements');
            setActiveTab('laporan');
            const slug = sanitizeFileSlug(state.settings.shopName);
            const endDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
            const startDate = `${endDate.slice(0, 7)}-01`;
            const bs = computeBalanceSheet(state.transactions, endDate);
            const is = computeIncomeStatement(state.transactions, startDate, endDate);
            const doc = buildSingleStatementsPdfDoc({
              shopName: state.settings.shopName,
              startDate,
              endDate,
              balanceSheet: bs,
              incomeStatement: is,
              sym: state.settings.currencySymbol,
              lang,
            });
            triggerBlobDownload(
              `${lang === 'en' ? 'financial-statements' : 'laporan-keuangan'}-${slug}-${startDate}-${lang === 'en' ? 'to' : 'sd'}-${endDate}.pdf`,
              doc.output('blob'),
              'application/pdf'
            );
            notify(
              tx(
                'Laporan Neraca dan Laba Rugi berhasil diunduh dalam format PDF.',
                'Balance Sheet and Income Statement downloaded as PDF.'
              )
            );
            break;
          }
          case 'toggle_language': {
            const nextLang = lang === 'id' ? 'en' : 'id';
            playSound('toggle');
            setLang(nextLang);
            notify(
              nextLang === 'en'
                ? 'Interface language switched to English (Professional).'
                : 'Bahasa antarmuka diubah ke Bahasa Indonesia (Baku).',
              'info'
            );
            break;
          }
          case 'toggle_theme':
            playSound('toggle');
            setIsDark((d) => !d);
            break;
          case 'toggle_sound':
            handleToggleSound();
            break;
        }
      }
    },
    [state, activeSlotName, lang, setLang, tx, handleAdvanceDay, handleUndo, handleToggleSound, notify]
  );

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => {
          if (!open) playSound('modal');
          return !open;
        });
        return;
      }

      if (key === 'z' && !e.shiftKey && !e.altKey) {
        const activeEl = document.activeElement as HTMLElement | null;
        const tag = activeEl?.tagName;
        const isTyping =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean(activeEl?.isContentEditable);
        if (!isTyping && canUndo && !commandPaletteOpen) {
          e.preventDefault();
          void handleUndo();
        }
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [canUndo, commandPaletteOpen, handleUndo]);

  const activePresetMeta = getBackgroundPresetMeta(bgPreset);
  const photoBgSrc = getThemeBackgroundImageSrc(bgPreset);
  const isPhotoBg = isPhotoBackgroundPreset(bgPreset);

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`relative min-h-screen flex flex-col lg:flex-row text-slate-900 dark:text-slate-100 ${
          isPhotoBg ? 'app-bg-photo' : `app-bg-${bgPreset}`
        }`}
      >
        {photoBgSrc && (
          <div
            className="no-print fixed inset-0 z-0 pointer-events-none select-none overflow-hidden"
            style={{ backgroundImage: activePresetMeta.fallbackGradient }}
            aria-hidden="true"
          >
            {failedBgImageKey !== bgPreset && (
              <img
                key={bgPreset}
                src={photoBgSrc}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                onError={() => setFailedBgImageKey(bgPreset)}
                className="h-full w-full object-cover object-center transition-opacity duration-500"
              />
            )}
            <div className="absolute inset-0 bg-[#eef4fb]/78 dark:bg-[#060a13]/72 backdrop-blur-[1.5px] transition-colors duration-300" />
            <div className="absolute inset-0 bg-gradient-to-br from-sky-500/8 via-transparent to-indigo-500/10 dark:from-sky-500/12 dark:via-transparent dark:to-slate-950/35" />
          </div>
        )}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          playSound('nav');
          setActiveTab(tab);
        }}
        shopName={state.settings.shopName}
        slots={state.slots}
        activeSlotId={state.activeSlotId}
        onSwitchSlot={handleSwitchSlot}
        user={user}
        onSignIn={signInWithGoogle}
        onSignOut={signOutUser}
        isDark={isDark}
        onToggleTheme={() => {
          playSound('toggle');
          setIsDark((d) => !d);
        }}
        bgPreset={bgPreset}
        onChangeBgPreset={handleChangeBgPreset}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        mobileOpen={mobileOpen}
        onSetMobileOpen={setMobileOpen}
        pendingOrdersCount={pendingOrdersCount}
        pendingNeedsCount={pendingNeedsCount}
        activeNotesCount={activeNotesCount}
        activeUsedPcsCount={activeUsedPcsCount}
        activeEquipmentCount={
          buildEquipmentRegister({
            transactions: state.transactions,
            pendingDeliveries: state.pendingDeliveries,
          }).activeAssets.length
        }
        activeDate={activeDate}
        onAdvanceDay={handleAdvanceDay}
        advancingDay={advancingDay}
        cartCount={cartCount}
        inTransitCount={inTransitCount}
        onOpenCart={() => {
          playSound('modal');
          setCartOpen(true);
        }}
        onOpenCommandPalette={() => {
          playSound('modal');
          setCommandPaletteOpen(true);
        }}
        canUndo={canUndo}
        lastUndoLabel={lastUndoLabel}
        onUndo={handleUndo}
        undoing={undoing}
      />

      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Contextual Workspace Top Bar (Desktop & Tablet) */}
        <div className="no-print hidden lg:flex items-center justify-end 2xl:justify-between gap-3 px-6 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#0B111E]/85 backdrop-blur-md sticky top-0 z-20">
          <div className="hidden 2xl:flex flex-1 items-center gap-2 text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                playSound('nav');
                setActiveTab('dashboard');
              }}
              className="inline-flex items-center hover:text-slate-900 dark:hover:text-slate-100 transition-colors max-w-[170px] min-w-0"
            >
              <MarqueeText>{state.settings.shopName}</MarqueeText>
            </button>
            <span className="shrink-0" aria-hidden="true">
              /
            </span>
            <button
              type="button"
              onClick={() => {
                playSound('nav');
                setActiveTab('pengaturan');
              }}
              className="inline-flex items-center font-semibold text-sky-600 dark:text-sky-400 hover:underline max-w-[150px] min-w-0"
              title={tx('Kelola slot pembukuan', 'Manage ledger slots')}
            >
              <MarqueeText>{activeSlotName}</MarqueeText>
            </button>
            <span className="shrink-0" aria-hidden="true">
              /
            </span>
            <MarqueeText className="font-bold text-slate-900 dark:text-slate-100 max-w-[260px]">
              {getNavTabLabel(activeTab, lang)}
            </MarqueeText>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-2 text-xs sm:text-[13px]">
              <button
                type="button"
                onClick={() => {
                  playSound('nav');
                  setReportsSection('statements');
                  setActiveTab('laporan');
                }}
                title={
                  balanceSheet.isBalanced
                    ? tx('Neraca Seimbang — buka Laporan Keuangan', 'Balanced — open Financial Statements')
                    : tx('Periksa Neraca — buka Laporan Keuangan', 'Check Balance — open Financial Statements')
                }
                aria-label={
                  balanceSheet.isBalanced
                    ? tx('Neraca Seimbang', 'Balanced')
                    : tx('Periksa Neraca', 'Check Balance')
                }
                className={`relative overflow-visible flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap font-semibold ${
                  balanceSheet.isBalanced
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15'
                }`}
              >
                {balancePulseKey > 0 && balanceSheet.isBalanced && (
                  <motion.span
                    key={`balance-pulse-${balancePulseKey}`}
                    initial={{ scale: 0.94, opacity: 0.65 }}
                    animate={{ scale: 1.32, opacity: 0 }}
                    transition={{ duration: 0.8, ease: IOS_EASE }}
                    className="pointer-events-none absolute inset-0 rounded-lg border-2 border-emerald-400/75"
                    aria-hidden="true"
                  />
                )}
                <motion.span
                  key={`${balanceSheet.isBalanced ? 'balanced' : 'unbalanced'}-${balancePulseKey}`}
                  initial={{ scale: 0.72, opacity: 0.65 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={IOS_SPRING}
                  className="inline-flex"
                >
                  <CheckCircle2
                    className={`h-4 w-4 ${
                      balanceSheet.isBalanced ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  />
                </motion.span>
                <span className="hidden 2xl:inline">
                  {balanceSheet.isBalanced
                    ? tx('Neraca Seimbang', 'Balanced')
                    : tx('Periksa Neraca', 'Check Balance')}
                </span>
              </button>
              <span className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/25 bg-sky-500/8 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <span>{tx('Kas:', 'Cash:')}</span>
                <ValueFlashHighlight value={balanceSheet.kas} resetKey={state.activeSlotId}>
                  <strong className="font-num font-bold text-slate-900 dark:text-slate-100">
                    {formatMoney(balanceSheet.kas, sym)}
                  </strong>
                </ValueFlashHighlight>
                <CashDeltaBadge
                  value={balanceSheet.kas}
                  resetKey={state.activeSlotId}
                  formatter={(d) => formatMoney(d, sym)}
                  className="absolute -bottom-6 right-0 z-30 shadow-md"
                />
              </span>
            </div>

            <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-[#0B111D] p-1 shrink-0 overflow-hidden">
              <span
                title={tx(
                  `Tanggal aktif bengkel: ${formatDate(activeDate, true)} (Jam operasional Senin-Jumat, Sabtu & Minggu tutup)`,
                  `Active workshop date: ${formatDate(activeDate, true)} (Business hours Mon-Fri, closed weekends)`
                )}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs sm:text-[13px] font-num font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap"
              >
                <Calendar className="h-4 w-4 text-indigo-500 shrink-0" />
                <DayDateTicker dateKey={activeDate} label={formatDate(activeDate, true)} />
              </span>
              <button
                type="button"
                disabled={advancingDay}
                onClick={handleAdvanceDay}
                aria-label={tx('Ke hari kerja berikutnya', 'Advance to next business day')}
                title={tx(
                  'Maju 1 hari kerja (Sabtu & Minggu bengkel tutup)',
                  'Advance 1 business day (Closed on Saturdays and Sundays)'
                )}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-sky-500/15 to-indigo-500/15 hover:from-sky-500/25 hover:to-indigo-500/25 disabled:opacity-50 text-sky-700 dark:text-sky-300 text-xs font-bold transition-all active:scale-95 whitespace-nowrap"
              >
                <span>{tx('Hari Berikutnya', 'Next Day')}</span>
                <motion.span
                  animate={advancingDay ? { x: [0, 4, 0] } : { x: 0 }}
                  transition={
                    advancingDay
                      ? { duration: 0.45, repeat: Infinity, ease: 'easeInOut' }
                      : IOS_SNAPPY_SPRING
                  }
                  className="inline-flex"
                >
                  <ChevronRight className="h-4 w-4" />
                </motion.span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                playSound('modal');
                setCommandPaletteOpen(true);
              }}
              aria-label={tx('Buka pencarian cepat (Ctrl+K)', 'Open quick search (Ctrl+K)')}
              title={tx('Pencarian & Pintasan Cepat (Ctrl+K / ⌘K)', 'Quick Search & Shortcuts (Ctrl+K / ⌘K)')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-[13px] font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="h-4 w-4 text-sky-500" />
              <span>{tx('Cari', 'Search')}</span>
              <kbd className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-mono text-slate-400">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              disabled={!canUndo || undoing}
              onClick={handleUndo}
              aria-label={
                lastUndoLabel
                  ? `${tx('Urungkan', 'Undo')}: ${lastUndoLabel}`
                  : tx('Urungkan tindakan terakhir', 'Undo last action')
              }
              title={
                canUndo && lastUndoLabel
                  ? `${tx('Urungkan', 'Undo')}: ${lastUndoLabel} (Ctrl+Z)`
                  : tx('Belum ada perubahan sesi untuk diurungkan', 'No session changes available to undo')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-[13px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                canUndo
                  ? 'border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 active:scale-95'
                  : 'border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-[#0B111D]/50 text-slate-400 dark:text-slate-600 opacity-60'
              }`}
            >
              <Undo2 className="h-4 w-4" />
              <span>{tx('Urungkan', 'Undo')}</span>
            </button>

            <button
              type="button"
              data-sfx="none"
              onClick={handleToggleSound}
              aria-pressed={soundEnabled}
              aria-label={
                soundEnabled
                  ? tx('Matikan efek suara interaksi', 'Mute interaction sound effects')
                  : tx('Nyalakan efek suara interaksi', 'Enable interaction sound effects')
              }
              title={
                soundEnabled
                  ? tx('Efek suara aktif (klik untuk membisukan)', 'Sound effects enabled (click to mute)')
                  : tx('Efek suara nonaktif (klik untuk menyalakan)', 'Sound effects muted (click to enable)')
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-[13px] font-semibold transition-all active:scale-95 whitespace-nowrap shrink-0 ${
                soundEnabled
                  ? 'border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300 hover:bg-violet-500/15'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B111D] text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={soundEnabled ? 'top-sound-on' : 'top-sound-off'}
                  initial={{ scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.7, opacity: 0 }}
                  transition={IOS_SNAPPY_SPRING}
                  className="inline-flex shrink-0"
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-violet-500" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </motion.span>
              </AnimatePresence>
              <span>{soundEnabled ? tx('Suara', 'Sound') : tx('Senyap', 'Muted')}</span>
              {soundEnabled && <AudioEqualizerBars className="text-violet-500" />}
            </button>

            <motion.button
              type="button"
              data-cart-target="true"
              onClick={() => {
                playSound('modal');
                setCartOpen(true);
              }}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={IOS_SNAPPY_SPRING}
              aria-label={tx('Buka Keranjang Pembelian Komponen', 'Open Parts Purchase Cart')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/15 text-amber-800 dark:text-amber-200 text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <motion.span
                key={`cart-ico-${cartImpactKey}`}
                initial={cartImpactKey > 0 ? { scale: 1.32, rotate: -14 } : false}
                animate={{ scale: 1, rotate: 0 }}
                transition={IOS_SPRING}
                className="inline-flex"
              >
                <ShoppingCart className="h-4 w-4 text-amber-500" />
              </motion.span>
              <span>{tx('Keranjang', 'Cart')}</span>
              <AnimatePresence mode="popLayout" initial={false}>
                {cartCount > 0 ? (
                  <motion.span
                    key="cart-count-pill"
                    initial={{ scale: 0.65, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.65, opacity: 0 }}
                    transition={IOS_SNAPPY_SPRING}
                    className="font-num px-2 py-0.5 rounded-md bg-amber-500 text-white text-xs font-bold leading-none inline-flex items-center"
                  >
                    <OdometerCount value={cartCount} />
                  </motion.span>
                ) : inTransitCount > 0 ? (
                  <motion.span
                    key={`transit-${inTransitCount}`}
                    initial={{ scale: 0.75, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.75, opacity: 0 }}
                    transition={IOS_SNAPPY_SPRING}
                    className="inline-flex items-center gap-1 font-num px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold leading-none"
                  >
                    <UrgentPulseDot tone="amber" />
                    <span>{inTransitCount} {tx('kirim', 'in transit')}</span>
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </motion.button>

            <motion.button
              type="button"
              onClick={() => {
                playSound('modal');
                setQuickOrderOpen(true);
              }}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={IOS_SNAPPY_SPRING}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-[13px] font-semibold shadow-sm shadow-sky-500/25 transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>{tx('Pesanan Baru', 'New Order')}</span>
            </motion.button>
          </div>
        </div>

        <main className="flex-1 min-w-0 overflow-x-hidden p-4 sm:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-center justify-between gap-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-600 dark:text-rose-400"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                {tx('Tutup', 'Dismiss')}
              </button>
            </div>
          )}

          {loading || slotSwitching ? (
            <WorkspaceLoadingSkeleton />
          ) : (
            <motion.div
              key={`${state.activeSlotId ?? 'default'}-${activeTab}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16, ease: IOS_EASE }}
            >
              {activeTab === 'dashboard' && (
                <DashboardView
                  state={state}
                  isDark={isDark}
                  onNavigate={(tab) => {
                    playSound('nav');
                    if (tab === 'laporan') setReportsSection('statements');
                    setActiveTab(tab);
                  }}
                  onOpenFinancialRatios={() => {
                    playSound('nav');
                    setReportsSection('ratios');
                    setActiveTab('laporan');
                  }}
                  onOpenCashFlowSchedule={() => {
                    playSound('nav');
                    setReportsSection('cashflow');
                    setActiveTab('laporan');
                  }}
                  onOpenInitialCapital={() => {
                    playSound('modal');
                    setInitialCapitalOpen(true);
                  }}
                  onOpenCreateOrder={() => {
                    playSound('modal');
                    setQuickOrderOpen(true);
                  }}
                  onOpenCreateTransaction={() => {
                    playSound('modal');
                    setQuickTxInitialType('penjualan_rakitan');
                    setQuickTxOpen(true);
                  }}
                  onOpenDailyRecap={() => {
                    playSound('modal');
                    setDailyRecapReport(computeDailyRecap(state, state, activeDate, activeDate));
                  }}
                  onAddToCart={async (item) => {
                    await addToCart(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" (${item.qty}x) ditambahkan ke Keranjang Pembelian.`,
                        `"${item.partName}" (${item.qty}x) added to the Purchase Cart.`
                      )
                    );
                  }}
                  onOpenCart={() => {
                    playSound('modal');
                    setCartOpen(true);
                  }}
                  onUpdateServiceOrder={async (orderId, patch) => {
                    await updateServiceOrder(orderId, patch);
                    playSound('success');
                    notify(
                      patch.tasks
                        ? tx('Daftar periksa pesanan diperbarui.', 'Order checklist updated.')
                        : tx('Pesanan pelanggan diperbarui.', 'Client order updated.')
                    );
                  }}
                  onUpdateShopListingPrice={async (listingId, price) => {
                    await updateShopListingPrice(listingId, price);
                    playSound('success');
                    notify(
                      tx('Harga jual pajangan toko diperbarui.', 'Shop display price updated.')
                    );
                  }}
                  onDeleteShopListing={async (listingId) => {
                    await deleteShopListing(listingId);
                    playSound('delete');
                    notify(
                      tx(
                        'Unit PC ditarik kembali dari pajangan toko.',
                        'PC unit removed from shop display.'
                      ),
                      'info'
                    );
                  }}
                  onSellShopListing={async (listingId, saleDate) => {
                    await sellShopListing(listingId, saleDate ? { date: saleDate } : undefined);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        'PC pajangan terjual tunai dan Pendapatan Dagang tercatat ke Kas.',
                        'Shop display PC sold for cash and Revenue recorded to Cash.'
                      )
                    );
                  }}
                  onSellMultipleShopListings={async (items, saleDate) => {
                    await sellMultipleShopListings(items, saleDate);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        `${items.length} PC pajangan terjual tunai dan Pendapatan Dagang tercatat ke Kas.`,
                        `${items.length} shop display PC(s) sold for cash and Revenue recorded to Cash.`
                      )
                    );
                  }}
                  onUpdateChartOrderOrPin={updateChartOrderOrPin}
                />
              )}

              {activeTab === 'orders' && (
                <OrdersView
                  state={state}
                  onAddServiceCategory={async (name) => {
                    await addServiceCategory(name);
                    playSound('success');
                  }}
                  onDeleteServiceCategory={async (name) => {
                    await deleteServiceCategory(name);
                    playSound('delete');
                    notify(tx(`Kategori "${name}" dihapus.`, `Category "${name}" deleted.`), 'info');
                  }}
                  onAddServiceTaskPreset={async (label) => {
                    await addServiceTaskPreset(label);
                    playSound('success');
                  }}
                  onDeleteServiceTaskPreset={async (label) => {
                    await deleteServiceTaskPreset(label);
                    playSound('delete');
                    notify(
                      tx(
                        `Templat tugas "${label}" dihapus.`,
                        `Checklist preset "${label}" deleted.`
                      ),
                      'info'
                    );
                  }}
                  onCreateServiceOrder={async (input) => {
                    await createServiceOrder(input);
                    playSound('success');
                    notify(
                      tx(
                        `Pesanan "${input.customerName}" berhasil disimpan.`,
                        `Client order for "${input.customerName}" saved.`
                      )
                    );
                  }}
                  onUpdateServiceOrder={async (id, patch) => {
                    await updateServiceOrder(id, patch);
                    playSound('success');
                  }}
                  onCompleteServiceOrder={async (id, input) => {
                    await completeServiceOrder(id, input);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        'Pesanan selesai dan Pendapatan Jasa tercatat ke Kas.',
                        'Order completed and Service Revenue recorded to Cash.'
                      )
                    );
                  }}
                  onDeleteServiceOrder={async (id) => {
                    await deleteServiceOrder(id);
                    playSound('delete');
                    notify(tx('Pesanan pelanggan dihapus.', 'Client order deleted.'), 'info');
                  }}
                  onAddNeedsItem={async (item) => {
                    await addNeedsItem(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" (${item.qty}×) ditambahkan ke kebutuhan pesanan & Kebutuhan Komponen.`,
                        `"${item.partName}" (${item.qty}×) added to order needs & Component Needs.`
                      )
                    );
                  }}
                  onDeleteNeedsItem={async (needsId) => {
                    await deleteNeedsItem(needsId);
                    playSound('delete');
                    notify(
                      tx('Kebutuhan part pesanan dihapus.', 'Order component requirement removed.'),
                      'info'
                    );
                  }}
                  onGoToNeeds={() => {
                    playSound('nav');
                    setActiveTab('kebutuhan');
                  }}
                />
              )}

              {activeTab === 'pelanggan' && (
                <ClientsView
                  state={state}
                  onCreateOrderForClient={(customerName) => {
                    playSound('modal');
                    setQuickOrderCustomerName(customerName);
                    setQuickOrderOpen(true);
                  }}
                  onGoToOrders={() => {
                    playSound('nav');
                    setActiveTab('orders');
                  }}
                  onGoToTransactions={() => {
                    playSound('nav');
                    setActiveTab('transaksi');
                  }}
                />
              )}

              {activeTab === 'transaksi' && (
                <TransactionsView
                  state={state}
                  onCreateTransaction={async (input) => {
                    await createTransaction(input);
                    playSound(
                      input.type === 'pendapatan_jasa' ||
                        input.type === 'penjualan_part' ||
                        input.type === 'penjualan_rakitan' ||
                        input.type === 'penjualan_pc_bekas' ||
                        input.type === 'penjualan_peralatan'
                        ? 'cash'
                        : 'success'
                    );
                    if (
                      input.type === 'penjualan_rakitan' ||
                      input.type === 'penjualan_pc_bekas'
                    ) {
                      triggerCelebration();
                    }
                    notify(
                      tx(
                        'Transaksi berhasil dicatat ke jurnal.',
                        'Transaction recorded in the journal.'
                      )
                    );
                  }}
                  onAddToCart={async (item) => {
                    await addToCart(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" (${item.qty}x) ditambahkan ke Keranjang.`,
                        `"${item.partName}" (${item.qty}x) added to Cart.`
                      )
                    );
                  }}
                  onOpenCart={() => {
                    playSound('modal');
                    setCartOpen(true);
                  }}
                  onUpdateTransaction={async (id, patch) => {
                    await updateTransaction(id, patch);
                    playSound('success');
                    notify(tx('Transaksi diperbarui.', 'Transaction updated.'));
                  }}
                  onDeleteTransaction={async (id) => {
                    await deleteTransaction(id);
                    playSound('delete');
                    notify(
                      tx(
                        'Transaksi dihapus dan saldo disesuaikan.',
                        'Transaction deleted and balances recalculated.'
                      ),
                      'info'
                    );
                  }}
                  onNotify={notify}
                />
              )}

              {activeTab === 'laporan' && (
                <ReportsView
                  state={state}
                  activeSection={reportsSection}
                  onChangeSection={setReportsSection}
                  onNotify={notify}
                />
              )}

              {activeTab === 'persediaan' && (
                <InventoryView
                  state={state}
                  onAdjustStock={async (partId, newStock, reason, date) => {
                    await adjustPartStock(partId, newStock, reason, date);
                    playSound('success');
                    notify(
                      tx(
                        'Koreksi stok dicatat ke Selisih Persediaan.',
                        'Stock adjustment recorded to Inventory Variance.'
                      )
                    );
                  }}
                  onAddToNeeds={async (item) => {
                    await addNeedsItem(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" ditambahkan ke Kebutuhan Komponen.`,
                        `"${item.partName}" added to Component Needs.`
                      )
                    );
                  }}
                  onAddToCart={async (item) => {
                    await addToCart(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" (${item.qty}x) ditambahkan ke Keranjang Pembelian.`,
                        `"${item.partName}" (${item.qty}x) added to the Purchase Cart.`
                      )
                    );
                  }}
                  onOpenCart={() => {
                    playSound('modal');
                    setCartOpen(true);
                  }}
                  onGoToNeeds={() => {
                    playSound('nav');
                    setActiveTab('kebutuhan');
                  }}
                  onNotify={notify}
                />
              )}

              {activeTab === 'master_part' && (
                <MasterPartsView
                  state={state}
                  onUpsertPart={async (input) => {
                    await upsertPart(input);
                    playSound('success');
                    notify(
                      tx(
                        `Master komponen "${input.name}" disimpan.`,
                        `Component catalog entry "${input.name}" saved.`
                      )
                    );
                  }}
                />
              )}

              {activeTab === 'kebutuhan' && (
                <NeedsListView
                  state={state}
                  onAddNeedsItem={async (item) => {
                    await addNeedsItem(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" ditambahkan ke Kebutuhan Komponen.`,
                        `"${item.partName}" added to Component Needs.`
                      )
                    );
                  }}
                  onUpdateNeedsItemMeta={async (id, patch) => {
                    await updateNeedsItemMeta(id, patch);
                    playSound('success');
                    notify(
                      tx(
                        'Target pelanggan atau pesanan diperbarui.',
                        'Client / order assignment updated.'
                      )
                    );
                  }}
                  onAddToCart={async (item) => {
                    await addToCart(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" (${item.qty}x) dimasukkan ke Keranjang Pembelian.`,
                        `"${item.partName}" (${item.qty}x) added to Purchase Cart.`
                      )
                    );
                  }}
                  onOpenCart={() => {
                    playSound('modal');
                    setCartOpen(true);
                  }}
                  onDeleteNeedsItem={async (id) => {
                    await deleteNeedsItem(id);
                    playSound('delete');
                    notify(
                      tx('Item kebutuhan komponen dihapus.', 'Component need item removed.'),
                      'info'
                    );
                  }}
                  onGoToRakitPc={() => {
                    playSound('nav');
                    setActiveTab('resep');
                  }}
                />
              )}

              {activeTab === 'catatan' && (
                <NotesView
                  state={state}
                  onAddNote={async (input) => {
                    await addNote(input);
                    playSound('success');
                    notify(tx('Catatan baru berhasil disimpan.', 'New workshop note saved.'));
                  }}
                  onUpdateNote={async (noteId, patch) => {
                    await updateNote(noteId, patch);
                    playSound('success');
                    notify(tx('Catatan diperbarui.', 'Note updated.'));
                  }}
                  onDeleteNote={async (noteId) => {
                    await deleteNote(noteId);
                    playSound('delete');
                    notify(tx('Catatan dihapus.', 'Note deleted.'), 'info');
                  }}
                />
              )}

              {activeTab === 'resep' && (
                <RecipesView
                  state={state}
                  onSaveRecipe={async (recipe) => {
                    await saveRecipe(recipe);
                    playSound('success');
                    notify(tx(`Resep "${recipe.name}" tersimpan.`, `Build recipe "${recipe.name}" saved.`));
                  }}
                  onDeleteRecipe={async (id) => {
                    await deleteRecipe(id);
                    playSound('delete');
                    notify(tx('Resep perakitan dihapus.', 'Build recipe deleted.'), 'info');
                  }}
                  onInstantiateRecipe={async (id, label) => {
                    await instantiateRecipe(id, label);
                    playSound('success');
                    notify(
                      tx(
                        'Proyek perakitan PC baru ditambahkan pada tab Rakit PC.',
                        'New PC build project added under PC Builds.'
                      )
                    );
                  }}
                  onFulfillNeedsItem={async (id, decision, price, date, ctx, qty) => {
                    await fulfillNeedsItem(id, decision, price, date, ctx, qty);
                    playSound('success');
                    notify(
                      tx(
                        'Komponen digunakan dari Persediaan untuk Perakitan PC dan dicatat ke HPP.',
                        'Component issued from Inventory for PC Build and recorded to COGS.'
                      )
                    );
                  }}
                  onRecordBuildSale={async (input) => {
                    await createTransaction(input);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        'Penjualan komputer rakitan dicatat tunai ke Kas.',
                        'Custom PC build sale recorded directly to Cash.'
                      )
                    );
                  }}
                  onListBuildOnShop={async (input) => {
                    await listBuildOnShop(input);
                    playSound('success');
                    notify(
                      tx(
                        `PC rakitan "${input.name}" dipajang di toko. Siap terjual tunai mulai besok hari kerja.`,
                        `Build "${input.name}" listed on Shop Display. Eligible for cash sale next business day.`
                      )
                    );
                  }}
                  onUpdateShopListingPrice={async (listingId, price) => {
                    await updateShopListingPrice(listingId, price);
                    playSound('success');
                    notify(
                      tx('Harga jual pajangan toko diperbarui.', 'Shop display price updated.')
                    );
                  }}
                  onDeleteShopListing={async (listingId) => {
                    await deleteShopListing(listingId);
                    playSound('delete');
                    notify(
                      tx(
                        'Unit PC rakitan ditarik kembali ke status Siap Jual.',
                        'Build unit returned to Ready To Sell.'
                      ),
                      'info'
                    );
                  }}
                  onSellShopListing={async (listingId, saleDate) => {
                    await sellShopListing(listingId, saleDate ? { date: saleDate } : undefined);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        'PC rakitan terjual tunai dan Pendapatan Dagang masuk Kas.',
                        'Build sold for cash and Merchandise Revenue added to Cash.'
                      )
                    );
                  }}
                  onSellMultipleShopListings={async (items, saleDate) => {
                    await sellMultipleShopListings(items, saleDate);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        `${items.length} PC pajangan terjual tunai dan Pendapatan Dagang masuk Kas.`,
                        `${items.length} shop display PC(s) sold for cash and Revenue added to Cash.`
                      )
                    );
                  }}
                  onCancelBuildBatch={async (needsIds, displayName) => {
                    await cancelBuildBatch(needsIds);
                    playSound('delete');
                    notify(
                      tx(
                        `Proyek rakit PC "${displayName}" dibatalkan. Pemakaian part dan transaksi terkait telah dihapus.`,
                        `PC build "${displayName}" cancelled. Part usages and linked transactions reverted.`
                      ),
                      'info'
                    );
                  }}
                  onAddNeedsItem={async (item) => {
                    await addNeedsItem(item);
                    playSound('success');
                    notify(
                      tx(
                        `"${item.partName}" (${item.qty}×) ditambahkan ke proyek Rakit PC & Kebutuhan Komponen.`,
                        `"${item.partName}" (${item.qty}×) added to PC build & Component Needs.`
                      )
                    );
                  }}
                  onUpdateNeedsItemMeta={async (needsId, patch) => {
                    await updateNeedsItemMeta(needsId, patch);
                    playSound('success');
                  }}
                  onDeleteNeedsItem={async (needsId) => {
                    await deleteNeedsItem(needsId);
                    playSound('delete');
                    notify(
                      tx('Kebutuhan komponen rakitan dihapus.', 'Build component requirement removed.'),
                      'info'
                    );
                  }}
                  onGoToNeeds={() => {
                    playSound('nav');
                    setActiveTab('kebutuhan');
                  }}
                />
              )}

              {activeTab === 'pc_bekas' && (
                <UsedPcsView
                  state={state}
                  onCreateTransaction={async (input) => {
                    await createTransaction(input);
                    playSound(input.type === 'penjualan_pc_bekas' ? 'cash' : 'success');
                    if (input.type === 'penjualan_pc_bekas') {
                      triggerCelebration();
                    }
                    notify(tx('Transaksi PC Bekas berhasil dicatat.', 'Used PC transaction recorded.'));
                  }}
                  onUpdateUsedPc={async (id, patch) => {
                    await updateUsedPc(id, patch);
                    playSound('success');
                    notify(tx('Status unit PC bekas diperbarui.', 'Used PC unit status updated.'));
                  }}
                  onListUsedPcOnShop={async (input) => {
                    await listUsedPcOnShop(input);
                    playSound('success');
                    notify(
                      tx(
                        'Unit PC rekondisi dipajang di toko. Siap terjual tunai mulai besok hari kerja.',
                        'Refurbished PC listed on Shop Display. Eligible for cash sale next business day.'
                      )
                    );
                  }}
                  onUpdateShopListingPrice={async (listingId, price) => {
                    await updateShopListingPrice(listingId, price);
                    playSound('success');
                    notify(
                      tx('Harga jual pajangan toko diperbarui.', 'Shop display price updated.')
                    );
                  }}
                  onDeleteShopListing={async (listingId) => {
                    await deleteShopListing(listingId);
                    playSound('delete');
                    notify(
                      tx(
                        'Unit PC ditarik kembali dari pajangan toko.',
                        'Used PC returned to Ready status.'
                      ),
                      'info'
                    );
                  }}
                  onSellShopListing={async (listingId, saleDate) => {
                    await sellShopListing(listingId, saleDate ? { date: saleDate } : undefined);
                    playSound('cash');
                    triggerCelebration();
                    notify(
                      tx(
                        'PC bekas pajangan terjual tunai dan masuk Kas.',
                        'Listed used PC sold for cash and recorded to Cash.'
                      )
                    );
                  }}
                  onGoToNeeds={() => {
                    playSound('nav');
                    setActiveTab('kebutuhan');
                  }}
                />
              )}

              {activeTab === 'peralatan' && (
                <EquipmentView
                  state={state}
                  onOpenBuyEquipment={() => {
                    playSound('modal');
                    setQuickTxInitialType('pembelian_peralatan');
                    setQuickTxOpen(true);
                  }}
                  onCreateTransaction={async (input) => {
                    await createTransaction(input);
                    playSound(input.type === 'penjualan_peralatan' ? 'cash' : 'success');
                    notify(
                      tx(
                        'Pelepasan aset peralatan berhasil dicatat ke Kas & Neraca.',
                        'Equipment disposal recorded to Cash & Balance Sheet.'
                      )
                    );
                  }}
                />
              )}

              {activeTab === 'grafik' && (
                <ChartsView
                  state={state}
                  isDark={isDark}
                  onSaveChart={async (c) => {
                    await saveChart(c);
                    playSound('success');
                    notify(tx(`Grafik "${c.title}" disimpan.`, `Chart "${c.title}" saved.`));
                  }}
                  onDeleteChart={async (id) => {
                    await deleteChart(id);
                    playSound('delete');
                    notify(tx('Grafik dihapus.', 'Chart deleted.'), 'info');
                  }}
                  onUpdateChartOrderOrPin={updateChartOrderOrPin}
                />
              )}

              {activeTab === 'pengaturan' && (
                <SettingsView
                  state={state}
                  isDark={isDark}
                  onToggleTheme={() => {
                    playSound('toggle');
                    setIsDark((d) => !d);
                  }}
                  soundEnabled={soundEnabled}
                  onToggleSound={handleToggleSound}
                  bgPreset={bgPreset}
                  onChangeBgPreset={handleChangeBgPreset}
                  onUpdateSettings={async (patch) => {
                    await updateSettings(patch);
                    playSound('success');
                    notify(
                      tx('Pengaturan bengkel berhasil disimpan.', 'Workshop settings saved.')
                    );
                  }}
                  onSwitchSaveSlot={handleSwitchSlot}
                  onCreateSaveSlot={async (name, mode) => {
                    await createSaveSlot(name, mode);
                    playSound('success');
                    notify(
                      tx(
                        `Slot pembukuan "${name}" dibuat dan diaktifkan.`,
                        `Ledger slot "${name}" created and opened.`
                      )
                    );
                  }}
                  onRenameSaveSlot={async (id, name) => {
                    await renameSaveSlot(id, name);
                    playSound('success');
                    notify(
                      tx(`Nama slot diubah menjadi "${name}".`, `Slot renamed to "${name}".`)
                    );
                  }}
                  onDeleteSaveSlot={async (id) => {
                    await deleteSaveSlot(id);
                    playSound('delete');
                    notify(tx('Slot pembukuan dihapus.', 'Ledger slot deleted.'), 'info');
                  }}
                  onOpenInitialCapital={() => {
                    playSound('modal');
                    setInitialCapitalOpen(true);
                  }}
                  onSeedDemo={async () => {
                    await seedDemo();
                    playSound('success');
                    notify(tx('Data contoh PCBS2 berhasil dimuat.', 'PCBS2 sample data loaded.'));
                  }}
                  onStartFresh={() => {
                    playSound('delete');
                    startFreshLocal();
                    setInitialCapitalOpen(true);
                  }}
                  onImportBackup={importBackupState}
                  onNotify={notify}
                  isSignedIn={Boolean(user)}
                />
              )}
            </motion.div>
          )}
        </main>
      </div>

      <CreateOrderModal
        open={quickOrderOpen}
        onClose={() => {
          setQuickOrderOpen(false);
          setQuickOrderCustomerName('');
        }}
        initialCustomerName={quickOrderCustomerName}
        state={state}
        onAddServiceCategory={async (name) => {
          await addServiceCategory(name);
          playSound('success');
        }}
        onDeleteServiceCategory={async (name) => {
          await deleteServiceCategory(name);
          playSound('delete');
          notify(tx(`Kategori "${name}" dihapus.`, `Category "${name}" deleted.`), 'info');
        }}
        onAddServiceTaskPreset={async (label) => {
          await addServiceTaskPreset(label);
          playSound('success');
        }}
        onDeleteServiceTaskPreset={async (label) => {
          await deleteServiceTaskPreset(label);
          playSound('delete');
          notify(
            tx(`Templat tugas "${label}" dihapus.`, `Checklist preset "${label}" deleted.`),
            'info'
          );
        }}
        onCreateServiceOrder={async (input) => {
          await createServiceOrder(input);
          playSound('success');
          notify(
            tx(
              `Pesanan "${input.customerName}" berhasil disimpan.`,
              `Client order for "${input.customerName}" saved.`
            )
          );
        }}
      />

      <CreateTransactionModal
        open={quickTxOpen}
        onClose={() => setQuickTxOpen(false)}
        state={state}
        initialType={quickTxInitialType}
        onCreateTransaction={async (input) => {
          await createTransaction(input);
          playSound(
            input.type === 'pendapatan_jasa' ||
              input.type === 'penjualan_part' ||
              input.type === 'penjualan_rakitan' ||
              input.type === 'penjualan_pc_bekas' ||
              input.type === 'penjualan_peralatan'
              ? 'cash'
              : 'success'
          );
          if (
            input.type === 'penjualan_rakitan' ||
            input.type === 'penjualan_pc_bekas'
          ) {
            triggerCelebration();
          }
          notify(tx('Transaksi berhasil dicatat ke jurnal.', 'Transaction recorded in journal.'));
        }}
        onAddToCart={async (item) => {
          await addToCart(item);
          playSound('success');
          notify(
            tx(
              `"${item.partName}" (${item.qty}x) ditambahkan ke Keranjang Pembelian.`,
              `"${item.partName}" (${item.qty}x) added to the Purchase Cart.`
            )
          );
        }}
        onOpenCart={() => {
          playSound('modal');
          setCartOpen(true);
        }}
      />

      <CartCheckoutModal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        state={state}
        onAddToCart={addToCart}
        onUpdateCartItem={updateCartItem}
        onRemoveCartItem={async (id) => {
          await removeCartItem(id);
          playSound('delete');
        }}
        onClearCart={async () => {
          await clearCart();
          playSound('delete');
        }}
        onCheckoutCart={async (choice) => {
          const res = await checkoutCart(choice);
          playSound('cash');
          return res;
        }}
        onCancelPendingDelivery={async (id) => {
          await cancelPendingDelivery(id);
          playSound('delete');
        }}
        onNotify={notify}
      />

      <InitialCapitalModal
        open={initialCapitalOpen}
        onClose={() => setInitialCapitalOpen(false)}
        defaultShopName={state.settings.shopName}
        defaultCurrency={state.settings.currencySymbol}
        defaultDate={activeDate}
        onSubmit={async (amount, date, name, symVal) => {
          await setupInitialCapital(amount, date, name, symVal);
          playSound('cash');
          notify(tx('Modal awal berhasil dicatat.', 'Opening capital recorded.'));
        }}
        onLoadDemo={async () => {
          await seedDemo();
          playSound('success');
          notify(tx('Data contoh PCBS2 berhasil dimuat.', 'PCBS2 sample data loaded.'));
        }}
      />

      <DailyRecapModal
        open={Boolean(dailyRecapReport)}
        onClose={() => setDailyRecapReport(null)}
        report={dailyRecapReport}
        currencySymbol={sym}
        shopListings={state.shopListings || []}
        currentCashBalance={balanceSheet.kas}
        onSellMultipleShopListings={async (items, saleDate) => {
          await sellMultipleShopListings(items, saleDate);
          playSound('cash');
          triggerCelebration();
          notify(
            tx(
              `${items.length} PC pajangan terjual tunai dan dicatat ke Pendapatan Dagang & Kas.`,
              `${items.length} shop display PC(s) sold for cash and added to Revenue & Cash.`
            )
          );
        }}
        onNavigate={(tab) => {
          playSound('nav');
          setActiveTab(tab);
        }}
      />

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        state={state}
        canUndo={canUndo}
        lastUndoLabel={lastUndoLabel}
        isDark={isDark}
        soundEnabled={soundEnabled}
        onExecuteItem={executeCommandPaletteItem}
      />

      <FlyToCartOverlay />
      <CelebrationBurst burstKey={celebrationKey} />
      <ToastBanner
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
      </div>
    </MotionConfig>
  );
}
