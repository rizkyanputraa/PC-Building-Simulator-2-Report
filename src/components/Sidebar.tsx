import {
  BarChart3,
  Boxes,
  Calendar,
  ChevronRight,
  ClipboardList,
  Cpu,
  FileSpreadsheet,
  FolderKanban,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MonitorCog,
  Moon,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  StickyNote,
  Sun,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  WORKSPACE_BACKGROUND_PRESETS,
  getBackgroundPresetMeta,
  type WorkspaceBackgroundPreset,
} from '../lib/backgroundPresets.ts';
import { DEFAULT_START_DATE_ISO } from '../lib/constants.ts';
import {
  getBackgroundPresetLocalized,
  getNavGroupLabel,
  getSidebarItemLabel,
} from '../lib/i18n.ts';
import type { SaveSlotSummary } from '../lib/seedData.ts';
import { getThemeBackgroundImageSrc } from '../lib/themeImages.ts';
import { getNavTabVisual } from '../lib/visualTheme.ts';
import { useLanguage } from './LanguageContext.tsx';
import {
  AudioEqualizerBars,
  DayDateTicker,
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  IOS_SPRING,
  MarqueeText,
  OdometerCount,
  UrgentPulseDot,
} from './MotionPrimitives.tsx';

export type NavTab =
  | 'dashboard'
  | 'orders'
  | 'pelanggan'
  | 'kebutuhan'
  | 'catatan'
  | 'transaksi'
  | 'laporan'
  | 'persediaan'
  | 'master_part'
  | 'resep'
  | 'pc_bekas'
  | 'peralatan'
  | 'grafik'
  | 'pengaturan';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  shopName: string;
  slots?: SaveSlotSummary[];
  activeSlotId?: number;
  onSwitchSlot?: (slotId: number) => Promise<void>;
  user: User | null;
  onSignIn: () => void;
  onSignOut: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  bgPreset?: WorkspaceBackgroundPreset;
  onChangeBgPreset?: (preset: WorkspaceBackgroundPreset) => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  mobileOpen: boolean;
  onSetMobileOpen: (open: boolean) => void;
  pendingOrdersCount?: number;
  pendingNeedsCount: number;
  activeNotesCount?: number;
  activeUsedPcsCount?: number;
  activeEquipmentCount?: number;
  activeDate?: string;
  onAdvanceDay?: () => void;
  advancingDay?: boolean;
  cartCount?: number;
  inTransitCount?: number;
  onOpenCart?: () => void;
  onOpenCommandPalette?: () => void;
  canUndo?: boolean;
  lastUndoLabel?: string | null;
  onUndo?: () => void;
  undoing?: boolean;
}

interface NavGroupSpec {
  key: 'operations' | 'finance' | 'inventory';
  items: Array<{ id: NavTab; icon: typeof LayoutDashboard }>;
}

const NAV_GROUPS: NavGroupSpec[] = [
  {
    key: 'operations',
    items: [
      { id: 'dashboard', icon: LayoutDashboard },
      { id: 'orders', icon: Inbox },
      { id: 'pelanggan', icon: Users },
      { id: 'kebutuhan', icon: ClipboardList },
      { id: 'catatan', icon: StickyNote },
    ],
  },
  {
    key: 'finance',
    items: [
      { id: 'transaksi', icon: Receipt },
      { id: 'laporan', icon: FileSpreadsheet },
      { id: 'grafik', icon: BarChart3 },
    ],
  },
  {
    key: 'inventory',
    items: [
      { id: 'persediaan', icon: Boxes },
      { id: 'master_part', icon: Cpu },
      { id: 'resep', icon: Wrench },
      { id: 'pc_bekas', icon: MonitorCog },
      { id: 'peralatan', icon: HardDrive },
    ],
  },
];

export const NAV_TAB_LABELS: Record<NavTab, string> = {
  dashboard: 'Dasbor',
  orders: 'Pesanan Pelanggan',
  pelanggan: 'Direktori Pelanggan',
  kebutuhan: 'Kebutuhan Komponen',
  catatan: 'Catatan Bengkel',
  transaksi: 'Jurnal & Transaksi',
  laporan: 'Laporan Keuangan',
  grafik: 'Pembuat Grafik',
  persediaan: 'Persediaan Komponen',
  master_part: 'Master Komponen & Harga',
  resep: 'Perakitan PC & Resep',
  pc_bekas: 'PC Bekas & Rekondisi',
  peralatan: 'Daftar Aset Peralatan',
  pengaturan: 'Pengaturan',
};

export function Sidebar({
  activeTab,
  onSelectTab,
  shopName,
  slots = [],
  activeSlotId,
  onSwitchSlot,
  user,
  onSignIn,
  onSignOut,
  isDark,
  onToggleTheme,
  bgPreset = 'blueprint',
  onChangeBgPreset,
  soundEnabled = true,
  onToggleSound,
  mobileOpen,
  onSetMobileOpen,
  pendingOrdersCount = 0,
  pendingNeedsCount,
  activeNotesCount = 0,
  activeUsedPcsCount = 0,
  activeEquipmentCount = 0,
  activeDate = DEFAULT_START_DATE_ISO,
  onAdvanceDay,
  advancingDay = false,
  cartCount = 0,
  inTransitCount = 0,
  onOpenCart,
  onOpenCommandPalette,
  canUndo = false,
  lastUndoLabel = null,
  onUndo,
  undoing = false,
}: SidebarProps) {
  const { lang, setLang, tx, formatDate } = useLanguage();
  const [themeDrawerOpen, setThemeDrawerOpen] = useState(false);

  const getBadgeCount = (id: NavTab) => {
    if (id === 'orders') return pendingOrdersCount;
    if (id === 'kebutuhan') return pendingNeedsCount;
    if (id === 'catatan') return activeNotesCount;
    if (id === 'pc_bekas') return activeUsedPcsCount;
    if (id === 'peralatan') return activeEquipmentCount;
    return 0;
  };

  const prefersReduced = useReducedMotion();

  const renderNavItem = (
    item: { id: NavTab; icon: typeof LayoutDashboard },
    navPrefix: 'desktop' | 'mobile'
  ) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    const count = getBadgeCount(item.id);
    const label = getSidebarItemLabel(item.id, lang);
    const visual = getNavTabVisual(item.id);

    return (
      <motion.button
        key={item.id}
        type="button"
        whileHover={prefersReduced ? undefined : { x: 2 }}
        whileTap={prefersReduced ? undefined : { scale: 0.97 }}
        transition={IOS_SNAPPY_SPRING}
        onClick={() => {
          onSelectTab(item.id);
          onSetMobileOpen(false);
        }}
        className={`group relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-sm transition-colors whitespace-nowrap shrink-0 ${
          isActive
            ? visual.activeTextClass
            : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-slate-100 font-medium'
        }`}
      >
        {isActive && (
          <motion.span
            layoutId={`sidebar-active-indicator-${navPrefix}`}
            transition={IOS_SNAPPY_SPRING}
            className={`absolute inset-0 rounded-xl overflow-hidden ${visual.activeBgClass}`}
            aria-hidden="true"
          >
            <span className={`absolute left-0 top-2 bottom-2 w-1 rounded-r-full ${visual.activeBarClass}`} />
          </motion.span>
        )}
        <span className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
          <motion.span
            key={isActive ? 'active' : 'idle'}
            initial={prefersReduced || !isActive ? false : { scale: 0.8, rotate: -6 }}
            animate={{ scale: isActive ? 1.05 : 1, rotate: 0 }}
            transition={IOS_SNAPPY_SPRING}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg shrink-0 transition-colors ${
              isActive ? visual.iconTileActiveClass : visual.iconTileIdleClass
            }`}
          >
            <Icon className="h-4 w-4" />
          </motion.span>
          <MarqueeText className="flex-1 text-left">{label}</MarqueeText>
        </span>
        {count > 0 && (
          <motion.span
            key={count}
            initial={prefersReduced ? false : { scale: 0.65, opacity: 0.6 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={IOS_SNAPPY_SPRING}
            className={`relative z-10 font-num text-xs font-bold tabular-nums px-2 py-0.5 rounded-md ${
              isActive
                ? visual.badgeClass
                : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
            }`}
          >
            {count}
          </motion.span>
        )}
      </motion.button>
    );
  };

  const renderNavContent = (navPrefix: 'desktop' | 'mobile') => (
    <div className="flex h-full flex-col justify-between bg-white/95 dark:bg-[#0D1422]/95 backdrop-blur-md border-r border-slate-200/90 dark:border-slate-800/90">
      <div className="flex-1 min-h-0 flex flex-col">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-gradient-to-r from-sky-500/8 via-indigo-500/5 to-transparent">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 text-white shadow-md shadow-sky-500/25 ring-1 ring-white/25">
              <Cpu className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <MarqueeText
                as="h3"
                className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                {shopName}
              </MarqueeText>
              <MarqueeText as="p" className="text-xs font-medium text-sky-600 dark:text-sky-400">
                PC Building Simulator 2
              </MarqueeText>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSetMobileOpen(false)}
            aria-label={tx('Tutup menu navigasi', 'Close navigation menu')}
            className="lg:hidden rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Save Career Slot Switcher */}
        {slots.length > 0 && onSwitchSlot && (
          <div className="px-3.5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D]/60 space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <FolderKanban className="h-3.5 w-3.5 text-sky-500" />
                <span>{tx('Slot Pembukuan', 'Ledger Slot')}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  onSelectTab('pengaturan');
                  onSetMobileOpen(false);
                }}
                className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
              >
                {tx('Kelola', 'Manage')}
              </button>
            </div>
            <select
              aria-label={tx('Pilih slot pembukuan', 'Select ledger slot')}
              value={activeSlotId ?? slots[0]?.id ?? ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (Number.isInteger(nextId) && nextId > 0) {
                  onSwitchSlot(nextId);
                  onSetMobileOpen(false);
                }
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100"
            >
              {slots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Grouped Navigation */}
        <nav
          aria-label={tx('Navigasi Utama', 'Main Navigation')}
          className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.key} className="space-y-1.5">
              <p className="px-3 pb-0.5 text-xs font-bold tracking-wide text-slate-400 dark:text-slate-500">
                {getNavGroupLabel(group.key, lang)}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => renderNavItem(item, navPrefix))}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Utility Zone */}
      <div className="p-3.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
        {renderNavItem({ id: 'pengaturan', icon: Settings }, navPrefix)}

        {/* Compact Language Switcher (ID / EN) */}
        <div
          role="group"
          aria-label={tx('Pilih bahasa antarmuka', 'Select interface language')}
          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#0B111D]/70 px-3 py-2"
        >
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Globe className="h-4 w-4 text-sky-500 shrink-0" />
            <span>{tx('Bahasa', 'Language')}</span>
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-0.5">
            <button
              type="button"
              data-testid={`lang-btn-id-${navPrefix}`}
              aria-pressed={lang === 'id'}
              onClick={() => setLang('id')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                lang === 'id'
                  ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              ID
            </button>
            <button
              type="button"
              data-testid={`lang-btn-en-${navPrefix}`}
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                lang === 'en'
                  ? 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        {onChangeBgPreset && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-[#0B111D]/70 overflow-hidden">
            <button
              type="button"
              data-testid={`sidebar-theme-picker-${navPrefix}`}
              aria-expanded={themeDrawerOpen}
              onClick={() => setThemeDrawerOpen((open) => !open)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {(() => {
                  const thumbSrc = getThemeBackgroundImageSrc(bgPreset);
                  const meta = getBackgroundPresetMeta(bgPreset);
                  return (
                    <span
                      className={`h-6 w-9 rounded-md border border-slate-300/80 dark:border-slate-700 overflow-hidden shrink-0 ${
                        thumbSrc ? '' : `bg-preview-tile app-bg-${bgPreset}`
                      }`}
                      style={thumbSrc ? { backgroundImage: meta.fallbackGradient } : undefined}
                    >
                      {thumbSrc && (
                        <img
                          src={thumbSrc}
                          alt=""
                          aria-hidden="true"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </span>
                  );
                })()}
                <span className="min-w-0">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 leading-none">
                    {tx('Tema Latar', 'Backdrop')}
                  </span>
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 truncate mt-0.5">
                    {getBackgroundPresetLocalized(bgPreset, lang).label}
                  </span>
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-slate-400 shrink-0">
                <ImageIcon className="h-3.5 w-3.5 text-sky-500" />
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform ${
                    themeDrawerOpen ? 'rotate-90' : ''
                  }`}
                />
              </span>
            </button>

            <AnimatePresence initial={false}>
              {themeDrawerOpen && (
                <motion.div
                  initial={prefersReduced ? false : { height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={prefersReduced ? undefined : { height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: IOS_EASE }}
                  className="overflow-hidden border-t border-slate-200/80 dark:border-slate-800/80"
                >
                  <div className="p-2 grid grid-cols-2 gap-1.5">
                    {WORKSPACE_BACKGROUND_PRESETS.map((preset) => {
                      const active = bgPreset === preset.id;
                      const thumbSrc = getThemeBackgroundImageSrc(preset.id);
                      const loc = getBackgroundPresetLocalized(preset.id, lang);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            onChangeBgPreset(preset.id);
                          }}
                          className={`group rounded-lg border p-1 text-left transition-colors ${
                            active
                              ? 'border-sky-500 bg-sky-500/10'
                              : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div
                            className={`h-9 w-full rounded overflow-hidden border border-slate-200/70 dark:border-slate-700/70 ${
                              thumbSrc ? '' : `bg-preview-tile app-bg-${preset.id}`
                            }`}
                            style={
                              thumbSrc ? { backgroundImage: preset.fallbackGradient } : undefined
                            }
                          >
                            {thumbSrc && (
                              <img
                                src={thumbSrc}
                                alt=""
                                aria-hidden="true"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            )}
                          </div>
                          <span className="mt-1 block text-[10px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {loc.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/60 transition-colors whitespace-nowrap"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isDark ? 'sun' : 'moon'}
                initial={prefersReduced ? false : { rotate: -45, scale: 0.7, opacity: 0 }}
                animate={{ rotate: 0, scale: 1, opacity: 1 }}
                exit={prefersReduced ? undefined : { rotate: 45, scale: 0.7, opacity: 0 }}
                transition={{ duration: 0.16, ease: IOS_EASE }}
                className="inline-flex shrink-0"
              >
                {isDark ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4 text-indigo-500" />
                )}
              </motion.span>
            </AnimatePresence>
            <span>{isDark ? tx('Terang', 'Light') : tx('Gelap', 'Dark')}</span>
          </button>
          {onToggleSound && (
            <button
              type="button"
              data-sfx="none"
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                soundEnabled
                  ? 'border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200/80 dark:border-slate-800 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={soundEnabled ? 'sound-on' : 'sound-off'}
                  initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={prefersReduced ? undefined : { scale: 0.7, opacity: 0 }}
                  transition={IOS_SNAPPY_SPRING}
                  className="inline-flex shrink-0"
                >
                  {soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-sky-500" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </motion.span>
              </AnimatePresence>
              <span>{soundEnabled ? tx('Suara', 'Sound') : tx('Senyap', 'Muted')}</span>
              {soundEnabled && <AudioEqualizerBars className="text-sky-500" />}
            </button>
          )}
        </div>

        {user ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 dark:bg-[#0B111D] p-3 space-y-2">
            <div className="px-0.5 min-w-0">
              <MarqueeText as="p" className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {user.displayName || user.email}
              </MarqueeText>
              <MarqueeText as="p" className="text-xs text-emerald-600 dark:text-emerald-400">
                {tx('Tersinkronisasi Cloud SQL', 'Synced with Cloud SQL')}
              </MarqueeText>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              <span>{tx('Keluar', 'Sign Out')}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-sky-500/20 transition-all whitespace-nowrap"
          >
            <LogIn className="h-4 w-4" />
            <span>{tx('Masuk Google (Cloud)', 'Sign In with Google')}</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Header Bar (compact <= 15% height) */}
      <header className="no-print lg:hidden sticky top-0 z-30 flex items-center justify-between gap-2 px-3 py-2.5 bg-white/95 dark:bg-[#111827]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSetMobileOpen(true)}
            aria-label={tx('Buka menu navigasi', 'Open navigation menu')}
            className="p-1.5 -ml-1 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-sky-600 text-white">
            <Cpu className="h-3.5 w-3.5" />
          </div>
          <MarqueeText className="hidden sm:inline-block text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 flex-1">
            {shopName}
          </MarqueeText>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label={tx('Buka pencarian cepat (Ctrl+K)', 'Open quick search (Ctrl+K)')}
              title={tx('Pencarian & Pintasan Cepat (Ctrl+K)', 'Quick Search & Shortcuts (Ctrl+K)')}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111D] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}
          {onUndo && canUndo && (
            <button
              type="button"
              disabled={undoing}
              onClick={onUndo}
              aria-label={
                lastUndoLabel
                  ? `${tx('Urungkan', 'Undo')}: ${lastUndoLabel}`
                  : tx('Urungkan aksi terakhir', 'Undo last action')
              }
              title={
                lastUndoLabel
                  ? `${tx('Urungkan', 'Undo')}: ${lastUndoLabel}`
                  : tx('Urungkan aksi terakhir', 'Undo last action')
              }
              className="p-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          )}
          {onOpenCart && (
            <button
              type="button"
              data-cart-target="true"
              onClick={onOpenCart}
              aria-label={tx('Buka Keranjang Pembelian Komponen', 'Open Parts Purchase Cart')}
              className="relative inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111D] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold whitespace-nowrap"
            >
              <ShoppingCart className="h-3.5 w-3.5 text-sky-500" />
              {cartCount > 0 && (
                <span className="font-num text-sky-600 dark:text-sky-400 font-bold inline-flex items-center">
                  <OdometerCount value={cartCount} />
                </span>
              )}
              {cartCount === 0 && inTransitCount > 0 && (
                <span className="inline-flex items-center gap-1 font-num text-amber-600 dark:text-amber-400 font-bold">
                  <UrgentPulseDot tone="amber" />
                  <span>{inTransitCount}</span>
                </span>
              )}
            </button>
          )}
          {onAdvanceDay && (
            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111D] p-0.5 overflow-hidden">
              <span className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-num font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                <Calendar className="h-3 w-3 text-sky-500 shrink-0" />
                <DayDateTicker dateKey={activeDate} label={formatDate(activeDate)} />
              </span>
              <button
                type="button"
                disabled={advancingDay}
                onClick={onAdvanceDay}
                aria-label={tx('Ke hari kerja berikutnya', 'Advance to next business day')}
                title={tx(
                  'Maju 1 hari kerja (Sabtu & Minggu tutup)',
                  'Advance 1 business day (Closed on Sat & Sun)'
                )}
                className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 text-sky-700 dark:text-sky-300 text-[11px] font-semibold transition-all active:scale-95 whitespace-nowrap"
              >
                <span>{tx('+1 Hari', '+1 Day')}</span>
                <motion.span
                  animate={advancingDay ? { x: [0, 3, 0] } : { x: 0 }}
                  transition={
                    advancingDay
                      ? { duration: 0.45, repeat: Infinity, ease: 'easeInOut' }
                      : IOS_SNAPPY_SPRING
                  }
                  className="inline-flex"
                >
                  <ChevronRight className="h-3 w-3" />
                </motion.span>
              </button>
            </div>
          )}
          {onToggleSound && (
            <button
              type="button"
              data-sfx="none"
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              aria-label={
                soundEnabled
                  ? tx('Matikan efek suara', 'Mute sound effects')
                  : tx('Nyalakan efek suara', 'Enable sound effects')
              }
              className={`hidden sm:inline-flex p-1.5 rounded-lg transition-colors ${
                soundEnabled
                  ? 'text-sky-600 dark:text-sky-400 hover:bg-sky-500/10'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={soundEnabled ? 'm-sound-on' : 'm-sound-off'}
                  initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={prefersReduced ? undefined : { scale: 0.7, opacity: 0 }}
                  transition={IOS_SNAPPY_SPRING}
                  className="inline-flex"
                >
                  {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </motion.span>
              </AnimatePresence>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={tx('Ubah tema tampilan', 'Toggle display theme')}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isDark ? 'm-sun' : 'm-moon'}
                initial={prefersReduced ? false : { rotate: -45, scale: 0.7, opacity: 0 }}
                animate={{ rotate: 0, scale: 1, opacity: 1 }}
                exit={prefersReduced ? undefined : { rotate: 45, scale: 0.7, opacity: 0 }}
                transition={{ duration: 0.16, ease: IOS_EASE }}
                className="inline-flex"
              >
                {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>
      </header>

      {/* Desktop Fixed Sidebar */}
      <aside className="no-print relative z-20 hidden lg:block w-72 shrink-0 sticky top-0 h-screen">
        {renderNavContent('desktop')}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <motion.div
              initial={prefersReduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={prefersReduced ? undefined : { opacity: 0 }}
              transition={{ duration: 0.18, ease: IOS_EASE }}
              className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs"
              onClick={() => onSetMobileOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={prefersReduced ? false : { x: '-100%' }}
              animate={{ x: 0 }}
              exit={prefersReduced ? undefined : { x: '-100%' }}
              transition={IOS_SPRING}
              className="relative z-50 w-72 max-w-[85vw] h-full"
            >
              {renderNavContent('mobile')}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
