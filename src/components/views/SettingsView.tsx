import { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronRight,
  Cpu,
  Download,
  FolderKanban,
  Image as ImageIcon,
  Languages,
  Palette,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import {
  PATTERN_BACKGROUND_PRESETS,
  PHOTO_BACKGROUND_PRESETS,
  type WorkspaceBackgroundPreset,
} from '../../lib/backgroundPresets.ts';
import { getThemeBackgroundImageSrc } from '../../lib/themeImages.ts';
import {
  DEFAULT_START_DATE_ISO,
  addWorkingDaysISO,
  isWeekendISO,
} from '../../lib/constants.ts';
import {
  parseWorkshopBackupJson,
  sanitizeFileSlug,
  serializeWorkshopBackup,
  triggerBlobDownload,
} from '../../lib/exportBackup.ts';
import { LANGUAGE_OPTIONS, getBackgroundPresetLocalized } from '../../lib/i18n.ts';
import type { SaveSlotSummary, WorkshopState } from '../../lib/seedData.ts';
import {
  getSoundVolume,
  playSound,
  setSoundVolume,
  subscribeSoundSettings,
  unlockAudio,
} from '../../lib/soundEffects.ts';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import {
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  MarqueeText,
  StaggerCard,
  SurfaceCard,
  ValidationErrorBanner,
} from '../MotionPrimitives.tsx';

interface SettingsViewProps {
  state: WorkshopState;
  isDark: boolean;
  onToggleTheme: () => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  bgPreset: WorkspaceBackgroundPreset;
  onChangeBgPreset: (preset: WorkspaceBackgroundPreset) => void;
  onUpdateSettings: (patch: Partial<WorkshopState['settings']>) => Promise<void>;
  onSwitchSaveSlot: (slotId: number) => Promise<void>;
  onCreateSaveSlot: (name: string, mode: 'demo' | 'fresh') => Promise<void>;
  onRenameSaveSlot: (slotId: number, name: string) => Promise<void>;
  onDeleteSaveSlot: (slotId: number) => Promise<void>;
  onOpenInitialCapital: () => void;
  onSeedDemo: () => Promise<void>;
  onStartFresh: () => void;
  onImportBackup?: (
    importedState: WorkshopState,
    mode: 'new_slot' | 'overwrite_active',
    slotName?: string
  ) => Promise<void>;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
  isSignedIn: boolean;
}

export function SettingsView({
  state,
  isDark,
  onToggleTheme,
  soundEnabled = true,
  onToggleSound,
  bgPreset,
  onChangeBgPreset,
  onUpdateSettings,
  onSwitchSaveSlot,
  onCreateSaveSlot,
  onRenameSaveSlot,
  onDeleteSaveSlot,
  onOpenInitialCapital,
  onSeedDemo,
  onStartFresh,
  onImportBackup,
  onNotify,
  isSignedIn,
}: SettingsViewProps) {
  const { lang, setLang, tx, formatDate } = useLanguage();
  const [shopName, setShopName] = useState(state.settings.shopName);
  const [currencySymbol, setCurrencySymbol] = useState(state.settings.currencySymbol);
  const [currentDate, setCurrentDate] = useState(
    state.settings.currentDate || DEFAULT_START_DATE_ISO
  );
  const [saved, setSaved] = useState(false);

  // Save slot management state
  const slots = state.slots || [{ id: state.activeSlotId || 1, name: tx('Karier Utama', 'Main Career') }];
  const [newSlotName, setNewSlotName] = useState('');
  const [newSlotMode, setNewSlotMode] = useState<'fresh' | 'demo'>('fresh');
  const [slotSubmitting, setSlotSubmitting] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [renamingSlotId, setRenamingSlotId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingSlot, setDeletingSlot] = useState<SaveSlotSummary | null>(null);
  const [soundVolPct, setSoundVolPct] = useState<number>(() => Math.round(getSoundVolume() * 100));

  // Backup & restore JSON state
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    state: WorkshopState;
    slotName: string;
    exportedAt?: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<'new_slot' | 'overwrite_active'>('new_slot');
  const [importSlotName, setImportSlotName] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    return subscribeSoundSettings(() => {
      setSoundVolPct(Math.round(getSoundVolume() * 100));
    });
  }, []);

  // Sync form fields cleanly whenever user switches slot or settings update
  useEffect(() => {
    setShopName(state.settings.shopName);
    setCurrencySymbol(state.settings.currencySymbol);
    setCurrentDate(state.settings.currentDate || DEFAULT_START_DATE_ISO);
  }, [
    state.activeSlotId,
    state.settings.shopName,
    state.settings.currencySymbol,
    state.settings.currentDate,
  ]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateSettings({
      shopName: shopName.trim() || tx('Bengkel PC Nusantara', 'Nusantara PC Workshop'),
      currencySymbol,
      fastMovingMin: state.settings.fastMovingMin,
      mediumMovingMin: state.settings.mediumMovingMin,
      currentDate: currentDate || DEFAULT_START_DATE_ISO,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSlotError(null);
    const clean = newSlotName.trim();
    if (!clean) {
      setSlotError(
        tx('Masukkan nama slot pembukuan baru.', 'Please enter a name for the new ledger slot.')
      );
      return;
    }
    setSlotSubmitting(true);
    try {
      await onCreateSaveSlot(clean, newSlotMode);
      setNewSlotName('');
      setNewSlotMode('fresh');
    } catch (err: any) {
      setSlotError(
        err?.message || tx('Gagal membuat slot pembukuan baru.', 'Failed to create new ledger slot.')
      );
    } finally {
      setSlotSubmitting(false);
    }
  };

  const handleSaveRename = async (slotId: number) => {
    setSlotError(null);
    const clean = renameValue.trim();
    if (!clean) {
      setSlotError(tx('Nama slot tidak boleh kosong.', 'Slot name cannot be empty.'));
      return;
    }
    try {
      await onRenameSaveSlot(slotId, clean);
      setRenamingSlotId(null);
    } catch (err: any) {
      setSlotError(
        err?.message || tx('Gagal mengubah nama slot.', 'Failed to rename ledger slot.')
      );
    }
  };

  const inputClass =
    'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500';

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
          {tx('Pengaturan Bengkel', 'Workshop Settings')}
        </h2>
        <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
          {tx(
            'Kelola bahasa antarmuka, multi-slot pembukuan PCBS2, identitas bengkel, mata uang, dan pencadangan data.',
            'Manage interface language, multi-slot PCBS2 ledgers, workshop profile, currency, and backups.'
          )}
        </p>
      </div>

      {/* PILIHAN BAHASA ANTARMUKA */}
      <StaggerCard
        index={0}
        hoverLift={false}
        hoverScale={1.008}
        className="surface-card surface-tint-sky rounded-2xl p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/20 flex items-center justify-center shrink-0">
              <Languages className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Bahasa Antarmuka & Laporan', 'Interface & Reporting Language')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {tx(
                  'Pilih bahasa resmi untuk seluruh menu, grafik, analisis rasio, dan dokumen PDF.',
                  'Select the standard professional language for all views, charts, ratio insights, and PDF reports.'
                )}
              </p>
            </div>
          </div>
          <span className="font-num rounded-full bg-sky-500/15 px-2.5 py-1 text-xs font-bold text-sky-700 dark:text-sky-300 shrink-0">
            {lang.toUpperCase()}
          </span>
        </div>

        <LayoutGroup id="settings-language-selector">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {LANGUAGE_OPTIONS.map((opt) => {
              const active = lang === opt.id;
              return (
                <motion.button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  whileHover={{ y: -2, scale: 1.012, transition: IOS_SNAPPY_SPRING }}
                  whileTap={{ scale: 0.98, transition: IOS_SNAPPY_SPRING }}
                  onClick={() => {
                    if (lang !== opt.id) {
                      setLang(opt.id);
                      onNotify?.(
                        opt.id === 'en'
                          ? 'Interface language switched to Professional English.'
                          : 'Bahasa antarmuka diubah ke Bahasa Indonesia Baku.',
                        'info'
                      );
                    }
                  }}
                  className={`relative text-left rounded-xl border p-4 transition-colors space-y-1.5 overflow-hidden ${
                    active
                      ? 'border-sky-500 bg-sky-500/5'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-[#0B111D]/50'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="settings-lang-active"
                      transition={IOS_SNAPPY_SPRING}
                      className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-sky-500/40"
                      aria-hidden="true"
                    />
                  )}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-num text-xs font-bold px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {opt.codeLabel}
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {opt.label}
                      </span>
                    </div>
                    {active && <Check className="h-4 w-4 text-sky-500 shrink-0" />}
                  </div>
                  <p className="relative z-10 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {lang === 'en' ? opt.descriptionEn : opt.descriptionId}
                  </p>
                </motion.button>
              );
            })}
          </div>
        </LayoutGroup>
      </StaggerCard>

      {/* MULTI-SLOT PEMBUKUAN (SAVE CAREER) */}
      <StaggerCard index={1} hoverLift={false} hoverScale={1.008} className="surface-card surface-tint-violet rounded-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm shadow-violet-500/20 flex items-center justify-center shrink-0">
              <FolderKanban className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Multi-Slot Pembukuan (Save Career PCBS2)', 'Multi-Slot Ledgers (PCBS2 Career Saves)')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {tx(
                  'Pisahkan pembukuan untuk beberapa save game berbeda (misalnya Karier Utama, Hard Mode, atau Eksperimen).',
                  'Maintain separate ledgers across different game saves (e.g., Main Career, Hard Mode, or Sandbox).'
                )}
              </p>
            </div>
          </div>
          <span className="font-num rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300 shrink-0">
            {slots.length} {tx('slot', slots.length === 1 ? 'slot' : 'slots')}
          </span>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
          <AnimatePresence initial={false}>
            {slots.map((slot) => {
              const isActive = slot.id === state.activeSlotId;
              const isRenaming = renamingSlotId === slot.id;
              return (
                <motion.div
                  key={slot.id}
                  layout="position"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: IOS_EASE }}
                  className={`p-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    isActive ? 'bg-sky-500/5' : ''
                  }`}
                >
                <div className="min-w-0 flex-1">
                  {isRenaming ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        aria-label={tx(`Ubah nama slot ${slot.name}`, `Rename slot ${slot.name}`)}
                        className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveRename(slot.id)}
                        aria-label={tx('Simpan nama slot', 'Save slot name')}
                        className="p-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingSlotId(null)}
                        aria-label={tx('Batal ubah nama slot', 'Cancel rename slot')}
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MarqueeText className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {slot.name}
                      </MarqueeText>
                      {isActive && (
                        <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                          {tx('Aktif', 'Active')}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {!isRenaming && (
                  <div className="flex items-center gap-2 shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => onSwitchSaveSlot(slot.id)}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors"
                      >
                        {tx('Buka Slot', 'Switch Slot')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingSlotId(slot.id);
                        setRenameValue(slot.name);
                      }}
                      aria-label={tx(`Ubah nama slot ${slot.name}`, `Rename slot ${slot.name}`)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={slots.length <= 1}
                      onClick={() => setDeletingSlot(slot)}
                      aria-label={tx(`Hapus slot ${slot.name}`, `Delete slot ${slot.name}`)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-500 hover:bg-rose-500/10 disabled:opacity-35 disabled:pointer-events-none"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>

        <form
          onSubmit={handleCreateSlot}
          className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
        >
          <div className="sm:col-span-5">
            <label
              htmlFor="new-slot-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Nama Slot Pembukuan Baru', 'New Ledger Slot Name')}
            </label>
            <input
              id="new-slot-name"
              type="text"
              value={newSlotName}
              onChange={(e) => setNewSlotName(e.target.value)}
              placeholder={tx('Contoh: Hard Mode Run #2', 'e.g., Hard Mode Run #2')}
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-4">
            <label
              htmlFor="new-slot-mode"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Isi Awal Slot', 'Initial Slot Data')}
            </label>
            <select
              id="new-slot-mode"
              value={newSlotMode}
              onChange={(e) => setNewSlotMode(e.target.value as 'fresh' | 'demo')}
              className={inputClass}
            >
              <option value="fresh">{tx('Bengkel Kosong Baru', 'Blank New Workshop')}</option>
              <option value="demo">{tx('Data Contoh PCBS2', 'PCBS2 Sample Data')}</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={slotSubmitting}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-violet-500/20 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>
                {slotSubmitting
                  ? tx('Membuat...', 'Creating...')
                  : tx('Buat Slot Baru', 'Create Slot')}
              </span>
            </button>
          </div>
          <ValidationErrorBanner error={slotError} className="sm:col-span-12" />
        </form>
      </StaggerCard>

      <StaggerCard index={2} hoverLift={false} hoverScale={1.008} className="surface-card surface-tint-emerald rounded-2xl">
        <form onSubmit={handleSave} className="p-6 space-y-5">
        <div className="flex items-center gap-3">
          <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/20 flex items-center justify-center shrink-0">
            <SlidersHorizontal className="h-5 w-5" />
          </span>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {tx('Identitas & Mata Uang Bengkel (Slot Aktif)', 'Workshop Identity & Currency (Active Slot)')}
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="set-shop-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              {tx('Nama Bengkel PC', 'Workshop Name')}
            </label>
            <input
              id="set-shop-name"
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              required
              className={inputClass}
            />
          </div>
          <div>
            <label
              htmlFor="set-currency"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              {tx('Simbol Mata Uang Gim', 'In-Game Currency Symbol')}
            </label>
            <select
              id="set-currency"
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              className={inputClass}
            >
              <option value="$">{tx('$ (Dolar PCBS2)', '$ (PCBS2 Dollar)')}</option>
              <option value="Rp">{tx('Rp (Rupiah)', 'Rp (Indonesian Rupiah)')}</option>
              <option value="Cr">{tx('Cr (Kredit)', 'Cr (Credits)')}</option>
            </select>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label
                htmlFor="set-current-date"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                <Calendar className="h-4 w-4 text-sky-500" />
                <span>
                  {tx(
                    'Tanggal Aktif Simulasi (Bawaan: 11 Okt 2022)',
                    'Active Simulation Date (Default: Oct 11, 2022)'
                  )}
                </span>
              </label>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tx('Hari operasional:', 'Operating schedule:')}{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {tx('Senin–Jumat (Sabtu & Minggu tutup)', 'Monday–Friday (Closed Weekends)')}
                </strong>{' '}
                · {tx('Tanggal aktif:', 'Active date:')}{' '}
                <span className="font-num font-semibold text-slate-700 dark:text-slate-300">
                  {formatDate(currentDate, true)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentDate(DEFAULT_START_DATE_ISO)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {tx('Atur Ulang 11 Okt 2022', 'Reset Oct 11, 2022')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setCurrentDate((d) => addWorkingDaysISO(d || DEFAULT_START_DATE_ISO, 1))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 text-xs font-semibold"
              >
                <span>{tx('+1 Hari Kerja', '+1 Business Day')}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <input
            id="set-current-date"
            type="date"
            value={currentDate}
            onChange={(e) => setCurrentDate(e.target.value)}
            required
            className={`font-num max-w-xs ${inputClass}`}
          />
          {isWeekendISO(currentDate) && (
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
              {tx(
                'Catatan: Tanggal ini jatuh pada hari Sabtu atau Minggu (bengkel tutup). Klik "+1 Hari Kerja" untuk melompat ke hari Senin.',
                'Note: This date falls on a weekend (workshop closed). Click "+1 Business Day" to advance to Monday.'
              )}
            </p>
          )}
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              {tx(
                'Evaluasi Pergerakan Komponen (Kontinu & Perbandingan Relatif)',
                'Component Movement Classification (Continuous & Relative)'
              )}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tx(
                'Status Fast / Medium / Slow Moving dihitung secara kontinu sepanjang riwayat transaksi (tanpa batas hari) berdasarkan frekuensi keluar dibandingkan seluruh komponen aktif lainnya.',
                'Fast / Medium / Slow Moving status is calculated continuously across full transaction history based on issue frequency relative to all other active components.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="surface-card surface-tint-emerald rounded-xl px-3.5 py-3">
              <p className="font-bold text-emerald-600 dark:text-emerald-400">
                Fast Moving (≥ 75%)
              </p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {tx(
                  'Frekuensi pemakaian tertinggi dibandingkan komponen aktif lainnya.',
                  'Highest issue frequency compared to other active components.'
                )}
              </p>
            </div>
            <div className="surface-card surface-tint-amber rounded-xl px-3.5 py-3">
              <p className="font-bold text-amber-600 dark:text-amber-400">
                Medium Moving (33%–74%)
              </p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {tx(
                  'Frekuensi pemakaian menengah di antara komponen aktif.',
                  'Moderate issue frequency among active components.'
                )}
              </p>
            </div>
            <div className="surface-card surface-tint-rose rounded-xl px-3.5 py-3">
              <p className="font-bold text-rose-600 dark:text-rose-400">
                Slow Moving (&lt; 33% / 0×)
              </p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {tx(
                  'Jarang terpakai atau belum pernah keluar sejauh ini.',
                  'Infrequently issued or not yet used in operations.'
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {tx('Tema Saat Ini:', 'Current Theme:')}{' '}
            {isDark ? tx('Mode Gelap', 'Dark Mode') : tx('Mode Terang', 'Light Mode')}
          </button>

          <div className="flex items-center gap-3">
            {saved && (
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {tx('Pengaturan berhasil disimpan.', 'Settings saved successfully.')}
              </span>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-emerald-500/20"
            >
              <Save className="h-4 w-4" />
              <span>{tx('Simpan Pengaturan', 'Save Settings')}</span>
            </button>
          </div>
        </div>
        </form>
      </StaggerCard>

      {/* TAMPILAN & GAYA BACKGROUND WORKSPACE */}
      <StaggerCard index={3} hoverLift={false} hoverScale={1.008} className="surface-card surface-tint-amber rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/20 flex items-center justify-center shrink-0">
              <Palette className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Gaya Latar Belakang Ruang Kerja', 'Workspace Background Style')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {tx(
                  'Pilih tampilan latar belakang yang paling nyaman untuk Mode Gelap maupun Mode Terang.',
                  'Choose the most comfortable canvas backdrop for either Dark Mode or Light Mode.'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-transform"
          >
            {isDark ? tx('Mode Gelap Aktif', 'Dark Mode Active') : tx('Mode Terang Aktif', 'Light Mode Active')}
          </button>
        </div>

        <LayoutGroup id="settings-bg-presets">
          <div className="space-y-5">
            {/* Group 1: Foto Teknologi & Perangkat Keras Komputer */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                  <Cpu className="h-4 w-4 text-sky-500 shrink-0" />
                  <span>{tx('Tema Foto Teknologi & Komputer', 'Technology & PC Hardware Themes')}</span>
                </div>
                <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                  {tx('4 Tema Foto HD', '4 HD Photo Themes')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {PHOTO_BACKGROUND_PRESETS.map((preset) => {
                  const active = bgPreset === preset.id;
                  const loc = getBackgroundPresetLocalized(preset.id, lang);
                  const photoSrc = getThemeBackgroundImageSrc(preset.id);
                  return (
                    <motion.button
                      key={preset.id}
                      type="button"
                      data-testid={`bg-preset-card-${preset.id}`}
                      aria-pressed={active}
                      whileHover={{ y: -2, scale: 1.016, transition: IOS_SNAPPY_SPRING }}
                      whileTap={{ scale: 0.97, transition: IOS_SNAPPY_SPRING }}
                      onClick={() => onChangeBgPreset(preset.id)}
                      onPointerMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (rect.width > 0 && rect.height > 0) {
                          const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
                          const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
                          e.currentTarget.style.setProperty('--sheen-x', `${x}%`);
                          e.currentTarget.style.setProperty('--sheen-y', `${y}%`);
                        }
                      }}
                      className={`group relative text-left rounded-xl border p-3 transition-colors space-y-2.5 overflow-hidden ${
                        active
                          ? 'border-sky-500 bg-sky-500/8'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-[#0B111D]/60'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                        style={{
                          background:
                            'radial-gradient(220px circle at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(56, 189, 248, 0.16), rgba(255, 255, 255, 0.08) 42%, transparent 72%)',
                        }}
                      />
                      {active && (
                        <motion.span
                          layoutId="settings-bg-active"
                          transition={IOS_SNAPPY_SPRING}
                          className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-sky-500/45"
                          aria-hidden="true"
                        />
                      )}
                      <div
                        className="relative z-10 aspect-[16/9] w-full rounded-lg border border-slate-200/80 dark:border-slate-700/70 overflow-hidden"
                        style={{ backgroundImage: preset.fallbackGradient }}
                      >
                        {photoSrc && (
                          <img
                            src={photoSrc}
                            alt={loc.label}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="h-full w-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-slate-950/15 to-transparent" />
                        <div className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-slate-950/65 backdrop-blur-xs px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          <ImageIcon className="h-3 w-3 text-sky-300" />
                          <span>PC Lab</span>
                        </div>
                        <div className="absolute inset-x-2 bottom-2 h-5 rounded border border-white/25 dark:border-slate-600/70 bg-white/85 dark:bg-[#111827]/85 backdrop-blur-xs flex items-center px-2 gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: preset.accentHex }}
                          />
                          <span className="h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-600" />
                        </div>
                      </div>
                      <div className="relative z-10">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-slate-100">
                            {loc.label}
                          </span>
                          {active && <Check className="h-4 w-4 text-sky-500 shrink-0" />}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {loc.description}
                        </p>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Group 2: Gaya Latar Minimalis & Pola Teknis */}
            <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {tx('Gaya Latar Minimalis & Pola Teknis', 'Minimalist & Technical Pattern Styles')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {PATTERN_BACKGROUND_PRESETS.map((preset) => {
                  const active = bgPreset === preset.id;
                  const loc = getBackgroundPresetLocalized(preset.id, lang);
                  return (
                    <motion.button
                      key={preset.id}
                      type="button"
                      data-testid={`bg-preset-card-${preset.id}`}
                      aria-pressed={active}
                      whileHover={{ y: -2, scale: 1.018, transition: IOS_SNAPPY_SPRING }}
                      whileTap={{ scale: 0.97, transition: IOS_SNAPPY_SPRING }}
                      onClick={() => onChangeBgPreset(preset.id)}
                      className={`relative text-left rounded-xl border p-3 transition-colors space-y-2.5 overflow-hidden ${
                        active
                          ? 'border-sky-500 bg-sky-500/5'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-[#0B111D]/50'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="settings-bg-active"
                          transition={IOS_SNAPPY_SPRING}
                          className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-sky-500/40"
                          aria-hidden="true"
                        />
                      )}
                      <div
                        className={`relative z-10 h-16 w-full rounded-lg border border-slate-200/80 dark:border-slate-700/70 bg-preview-tile app-bg-${preset.id} flex items-end p-2`}
                      >
                        <div className="w-full h-5 rounded border border-slate-200/70 dark:border-slate-700/60 bg-white/85 dark:bg-[#111827]/85" />
                      </div>
                      <div className="relative z-10">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {loc.label}
                          </span>
                          {active && <Check className="h-3.5 w-3.5 text-sky-500 shrink-0" />}
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {loc.description}
                        </p>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        </LayoutGroup>
      </StaggerCard>

      {/* EFEK SUARA INTERAKTIF */}
      <StaggerCard index={4} hoverLift={false} hoverScale={1.008} className="surface-card surface-tint-indigo rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 ${
                soundEnabled
                  ? 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/20'
                  : 'bg-slate-200/80 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Efek Suara Interaktif (Umpan Balik Audio)', 'Interactive Sound Effects (Audio Feedback)')}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {tx(
                  'Putar efek suara lembut untuk setiap klik tombol, pindah menu, simpan data, transaksi kasir, ganti hari, dan hapus item.',
                  'Play subtle audio cues for button clicks, navigation tabs, saves, register entries, day advances, and deletions.'
                )}
              </p>
            </div>
          </div>

          {onToggleSound && (
            <button
              type="button"
              data-sfx="none"
              role="switch"
              aria-checked={soundEnabled}
              onClick={onToggleSound}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                soundEnabled
                  ? 'border-indigo-500/40 bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-500 hover:to-violet-500'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              <span>{soundEnabled ? tx('Suara Aktif', 'Sound Enabled') : tx('Suara Nonaktif', 'Sound Muted')}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="sm:col-span-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="sound-volume-slider"
                className="font-semibold text-slate-700 dark:text-slate-300"
              >
                {tx('Volume Efek Suara', 'Sound Effects Volume')}
              </label>
              <span className="font-num font-bold text-sky-600 dark:text-sky-400">
                {soundVolPct}%
              </span>
            </div>
            <input
              id="sound-volume-slider"
              type="range"
              min={10}
              max={100}
              step={5}
              value={soundVolPct}
              onChange={(e) => {
                const nextPct = Number(e.target.value);
                setSoundVolPct(nextPct);
                setSoundVolume(nextPct / 100);
              }}
              className="w-full accent-sky-600 cursor-pointer"
            />
          </div>

          <div className="sm:col-span-7 space-y-1.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {tx('Uji Coba Suara Aksi', 'Preview Action Cues')}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-sfx="none"
                onClick={() => {
                  unlockAudio();
                  playSound('click', { force: true });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111D] hover:border-sky-500/40 text-xs font-medium text-slate-700 dark:text-slate-200 active:scale-95 transition-transform"
              >
                <Play className="h-3 w-3 text-sky-500" />
                <span>{tx('Uji Klik', 'Test Click')}</span>
              </button>
              <button
                type="button"
                data-sfx="none"
                onClick={() => {
                  unlockAudio();
                  playSound('success', { force: true });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15 text-xs font-medium text-emerald-700 dark:text-emerald-300 active:scale-95 transition-transform"
              >
                <Play className="h-3 w-3" />
                <span>{tx('Uji Sukses', 'Test Success')}</span>
              </button>
              <button
                type="button"
                data-sfx="none"
                onClick={() => {
                  unlockAudio();
                  playSound('cash', { force: true });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15 text-xs font-medium text-amber-700 dark:text-amber-300 active:scale-95 transition-transform"
              >
                <Play className="h-3 w-3" />
                <span>{tx('Uji Kasir', 'Test Cash')}</span>
              </button>
              <button
                type="button"
                data-sfx="none"
                onClick={() => {
                  unlockAudio();
                  playSound('delete', { force: true });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/15 text-xs font-medium text-rose-700 dark:text-rose-300 active:scale-95 transition-transform"
              >
                <Play className="h-3 w-3" />
                <span>{tx('Uji Hapus', 'Test Delete')}</span>
              </button>
            </div>
          </div>
        </div>
      </StaggerCard>

      <SurfaceCard hoverScale={1.008} className="surface-card surface-tint-cyan rounded-2xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-cyan-500 to-sky-600 text-white shadow-sm shadow-cyan-500/20 flex items-center justify-center shrink-0">
            <Download className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {tx(
                'Cadangan (.json), Modal Awal & Pengelolaan Data (Slot Aktif)',
                'Backups (.json), Opening Capital & Data Management (Active Slot)'
              )}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {tx(
                'Ekspor seluruh data slot pembukuan aktif ke berkas JSON atau pulihkan kembali kapan saja.',
                'Export all data from the active ledger slot to a JSON file or restore from a backup anytime.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => {
              const activeSlot =
                slots.find((s) => s.id === state.activeSlotId)?.name || tx('Karier Utama', 'Main Career');
              const json = serializeWorkshopBackup(state, activeSlot);
              const slug = sanitizeFileSlug(activeSlot);
              const dateTag = state.settings.currentDate || DEFAULT_START_DATE_ISO;
              triggerBlobDownload(
                `backup-${slug}-${dateTag}.json`,
                json,
                'application/json;charset=utf-8;'
              );
              onNotify?.(
                tx(
                  `Cadangan JSON slot "${activeSlot}" berhasil diunduh.`,
                  `JSON backup for slot "${activeSlot}" downloaded.`
                )
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-emerald-500/20"
          >
            <Download className="h-4 w-4" />
            <span>{tx('Ekspor Cadangan (.json)', 'Export Backup (.json)')}</span>
          </button>

          {onImportBackup && (
            <>
              <input
                ref={backupFileInputRef}
                type="file"
                accept=".json,application/json"
                aria-label={tx('Pilih berkas cadangan JSON', 'Choose JSON backup file')}
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setImportError(null);
                  const text = await file.text();
                  const parsed = parseWorkshopBackupJson(text);
                  if (!parsed.ok) {
                    setImportPreview(null);
                    setImportError(parsed.error);
                    return;
                  }
                  setImportPreview({
                    fileName: file.name,
                    state: parsed.state,
                    slotName: parsed.slotName,
                    exportedAt: parsed.exportedAt,
                  });
                  setImportSlotName(`${parsed.slotName} (${tx('Pemulihan', 'Restored')})`);
                  setImportMode('new_slot');
                }}
              />
              <button
                type="button"
                onClick={() => backupFileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs sm:text-sm font-semibold"
              >
                <Upload className="h-4 w-4" />
                <span>{tx('Impor / Pulihkan Cadangan (.json)', 'Import / Restore Backup (.json)')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenInitialCapital}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Wallet className="h-4 w-4" />
            <span>{tx('Tambah Modal Awal', 'Add Opening Capital')}</span>
          </button>
          <button
            type="button"
            onClick={onSeedDemo}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-sky-500/40 text-sky-600 dark:text-sky-400 text-xs sm:text-sm font-semibold hover:bg-sky-500/10"
          >
            <RefreshCw className="h-4 w-4" />
            <span>{tx('Muat Ulang Data Contoh PCBS2', 'Reload PCBS2 Sample Data')}</span>
          </button>
          {!isSignedIn && (
            <button
              type="button"
              onClick={onStartFresh}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs sm:text-sm font-semibold hover:bg-rose-500/10"
            >
              <Trash2 className="h-4 w-4" />
              <span>{tx('Kosongkan Data & Mulai Baru', 'Clear Data & Start Fresh')}</span>
            </button>
          )}
        </div>

        <ValidationErrorBanner error={importError} />

        {importPreview && onImportBackup && (
          <div className="surface-card surface-tint-sky rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {tx('Pratinjau Berkas Cadangan:', 'Backup File Preview:')} {importPreview.fileName}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 font-num">
                  {tx('Bengkel:', 'Workshop:')} {importPreview.state.settings.shopName} ·{' '}
                  {tx('Tanggal:', 'Date:')}{' '}
                  {formatDate(
                    importPreview.state.settings.currentDate || DEFAULT_START_DATE_ISO
                  )}{' '}
                  · {importPreview.state.transactions.length} {tx('transaksi', 'transactions')} ·{' '}
                  {importPreview.state.parts.length} {tx('master komponen', 'catalog parts')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                aria-label={tx('Batalkan pratinjau impor', 'Cancel import preview')}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <label
                className={`flex items-start gap-2 rounded-lg border p-2.5 cursor-pointer ${
                  importMode === 'new_slot'
                    ? 'border-sky-500 bg-white dark:bg-[#0B111D]'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'new_slot'}
                  onChange={() => setImportMode('new_slot')}
                  className="mt-0.5 accent-sky-600"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">
                    {tx('Buat Slot Baru (Aman)', 'Create New Slot (Safe)')}
                  </strong>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tx(
                      'Simpan ke slot terpisah tanpa mengubah slot aktif saat ini.',
                      'Import into a separate slot without modifying your active ledger.'
                    )}
                  </span>
                </span>
              </label>

              <label
                className={`flex items-start gap-2 rounded-lg border p-2.5 cursor-pointer ${
                  importMode === 'overwrite_active'
                    ? 'border-amber-500 bg-white dark:bg-[#0B111D]'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'overwrite_active'}
                  onChange={() => setImportMode('overwrite_active')}
                  className="mt-0.5 accent-amber-600"
                />
                <span>
                  <strong className="block text-slate-900 dark:text-slate-100">
                    {tx('Timpa Slot Aktif', 'Overwrite Active Slot')}
                  </strong>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tx(
                      'Ganti isi slot aktif dengan data cadangan (dapat dibatalkan via Undo).',
                      'Replace active slot contents with backup data (reversible via Undo).'
                    )}
                  </span>
                </span>
              </label>
            </div>

            {importMode === 'new_slot' && (
              <div>
                <label
                  htmlFor="import-slot-name"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Nama Slot Baru untuk Hasil Impor', 'New Slot Name for Imported Data')}
                </label>
                <input
                  id="import-slot-name"
                  type="text"
                  value={importSlotName}
                  onChange={(e) => setImportSlotName(e.target.value)}
                  className={`max-w-sm ${inputClass}`}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={importing}
                onClick={async () => {
                  setImportError(null);
                  setImporting(true);
                  try {
                    await onImportBackup(
                      importPreview.state,
                      importMode,
                      importMode === 'new_slot'
                        ? importSlotName.trim() || importPreview.slotName
                        : undefined
                    );
                    playSound('success');
                    onNotify?.(
                      importMode === 'new_slot'
                        ? tx(
                            `Cadangan berhasil diimpor ke slot "${importSlotName.trim() || importPreview.slotName}".`,
                            `Backup imported into slot "${importSlotName.trim() || importPreview.slotName}".`
                          )
                        : tx(
                            'Cadangan berhasil dipulihkan ke slot aktif.',
                            'Backup successfully restored to the active slot.'
                          )
                    );
                    setImportPreview(null);
                  } catch (err: any) {
                    setImportError(
                      err?.message ||
                        tx('Gagal mengimpor berkas cadangan.', 'Failed to import backup file.')
                    );
                  } finally {
                    setImporting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  {importing
                    ? tx('Memproses...', 'Processing...')
                    : tx('Terapkan Cadangan', 'Apply Backup')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {tx('Batal', 'Cancel')}
              </button>
            </div>
          </div>
        )}
      </SurfaceCard>

      <ConfirmDialog
        open={Boolean(deletingSlot)}
        title={tx('Hapus Slot Pembukuan?', 'Delete Ledger Slot?')}
        message={
          deletingSlot
            ? tx(
                `Semua transaksi, stok komponen, pesanan pelanggan, dan laporan di dalam slot "${deletingSlot.name}" akan dihapus permanen.`,
                `All transactions, part inventory, client orders, and reports inside slot "${deletingSlot.name}" will be permanently deleted.`
              )
            : ''
        }
        onCancel={() => setDeletingSlot(null)}
        onConfirm={async () => {
          if (!deletingSlot) return;
          const id = deletingSlot.id;
          setDeletingSlot(null);
          await onDeleteSaveSlot(id);
        }}
      />
    </div>
  );
}
