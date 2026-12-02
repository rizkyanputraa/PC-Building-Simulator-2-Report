import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Boxes,
  Compass,
  FileSpreadsheet,
  Inbox,
  Receipt,
  Search,
  StickyNote,
  Undo2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  getCommandGroupLabel,
  searchCommandPalette,
  type CommandPaletteGroup,
  type CommandPaletteItem,
} from '../lib/commandSearch.ts';
import type { WorkshopState } from '../lib/seedData.ts';
import { useLanguage } from './LanguageContext.tsx';
import { IOS_EASE, IOS_SNAPPY_SPRING, MarqueeText } from './MotionPrimitives.tsx';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  state: WorkshopState;
  canUndo: boolean;
  lastUndoLabel: string | null;
  isDark: boolean;
  soundEnabled: boolean;
  onExecuteItem: (item: CommandPaletteItem) => void;
}

function getGroupIcon(group: CommandPaletteGroup) {
  switch (group) {
    case 'Aksi Cepat':
      return Zap;
    case 'Navigasi':
      return Compass;
    case 'Pelanggan':
      return Users;
    case 'Order Pelanggan':
      return Inbox;
    case 'Persediaan Part':
      return Boxes;
    case 'Transaksi':
      return Receipt;
    case 'Catatan':
      return StickyNote;
    default:
      return FileSpreadsheet;
  }
}

export function CommandPaletteModal({
  open,
  onClose,
  state,
  canUndo,
  lastUndoLabel,
  isDark,
  soundEnabled,
  onExecuteItem,
}: CommandPaletteModalProps) {
  const { lang, tx } = useLanguage();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    }
  }, [open]);

  const items = useMemo(
    () =>
      searchCommandPalette({
        query,
        state,
        canUndo,
        lastUndoLabel,
        isDark,
        soundEnabled,
        lang,
      }),
    [query, state, canUndo, lastUndoLabel, isDark, soundEnabled, lang]
  );

  useEffect(() => {
    if (items.length === 0) {
      setActiveIndex(0);
      return;
    }
    const firstEnabled = items.findIndex((i) => !i.disabled);
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0);
  }, [query, items.length]);

  const groupedSections = useMemo(() => {
    const groups: Array<{ group: CommandPaletteGroup; entries: Array<{ item: CommandPaletteItem; flatIndex: number }> }> = [];
    const indexMap = new Map<CommandPaletteGroup, number>();
    items.forEach((item, flatIndex) => {
      const existingIdx = indexMap.get(item.group);
      if (existingIdx == null) {
        indexMap.set(item.group, groups.length);
        groups.push({ group: item.group, entries: [{ item, flatIndex }] });
      } else {
        groups[existingIdx].entries.push({ item, flatIndex });
      }
    });
    return groups;
  }, [items]);

  const moveSelection = (delta: 1 | -1) => {
    if (items.length === 0) return;
    let cursor = activeIndex;
    for (let step = 0; step < items.length; step++) {
      cursor = (cursor + delta + items.length) % items.length;
      if (!items[cursor]?.disabled) {
        setActiveIndex(cursor);
        const rowEl = listRef.current?.querySelector(`[data-cp-index="${cursor}"]`);
        rowEl?.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(-1);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[activeIndex];
      if (target && !target.disabled) {
        onExecuteItem(target);
      }
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex items-start justify-center px-4 pt-16 sm:pt-24 pb-8"
          role="dialog"
          aria-modal="true"
          aria-label={tx('Pencarian & Pintasan Cepat', 'Quick Search & Commands')}
          onKeyDown={handleKeyDown}
        >
          <motion.div
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.14, ease: IOS_EASE }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            aria-hidden="true"
          />

          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -8, scale: 0.98 }}
            transition={IOS_SNAPPY_SPRING}
            className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#0F172A] shadow-2xl"
          >
            {/* Search Input Header */}
            <div className="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
              <Search className="h-4.5 w-4.5 text-sky-500 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tx(
                  'Cari menu, pesanan pelanggan, komponen, transaksi, atau aksi...',
                  'Search views, client orders, parts, transactions, or actions...'
                )}
                aria-label={tx(
                  'Cari menu, order, part, transaksi, atau aksi',
                  'Search menu, orders, parts, transactions, or actions'
                )}
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={tx('Hapus kata kunci', 'Clear search query')}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ESC
              </button>
            </div>

            {/* Results */}
            <div
              ref={listRef}
              className="max-h-[60vh] overflow-y-auto px-2 py-2 space-y-3"
            >
              {groupedSections.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {tx(
                      `Tidak ditemukan hasil untuk "${query}"`,
                      `No matching results for "${query}"`
                    )}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tx(
                      'Coba kata kunci lain seperti nama pelanggan, nama komponen, "Perbandingan", atau "Cadangan".',
                      'Try another keyword such as customer name, part name, "Comparison", or "Backup".'
                    )}
                  </p>
                </div>
              ) : (
                groupedSections.map((sec) => {
                  const GroupIcon = getGroupIcon(sec.group);
                  return (
                    <div key={sec.group} className="space-y-1">
                      <div className="flex items-center gap-1.5 px-2.5 pt-1 text-[11px] font-bold tracking-wide text-slate-400 dark:text-slate-500 uppercase">
                        <GroupIcon className="h-3 w-3" />
                        <span>{getCommandGroupLabel(sec.group, lang)}</span>
                      </div>
                      <div className="space-y-0.5">
                        {sec.entries.map(({ item, flatIndex }) => {
                          const isSelected = flatIndex === activeIndex;
                          const isUndoItem = item.actionId === 'undo';
                          return (
                            <button
                              key={item.id}
                              type="button"
                              data-cp-index={flatIndex}
                              disabled={item.disabled}
                              onMouseEnter={() => {
                                if (!item.disabled) setActiveIndex(flatIndex);
                              }}
                              onClick={() => {
                                if (!item.disabled) onExecuteItem(item);
                              }}
                              className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                                item.disabled
                                  ? 'opacity-45 cursor-not-allowed'
                                  : isSelected
                                    ? 'bg-sky-500/12 text-slate-900 dark:text-slate-100'
                                    : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                {isUndoItem && (
                                  <Undo2 className="h-4 w-4 text-amber-500 shrink-0" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <MarqueeText as="p" className="text-xs sm:text-sm font-semibold">
                                    {item.title}
                                  </MarqueeText>
                                  <MarqueeText as="p" className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {item.subtitle}
                                  </MarqueeText>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {item.badge && (
                                  <span className="font-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                    {item.badge}
                                  </span>
                                )}
                                {item.shortcut ? (
                                  <kbd className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    {item.shortcut}
                                  </kbd>
                                ) : (
                                  <ArrowRight
                                    className={`h-3.5 w-3.5 transition-opacity ${
                                      isSelected
                                        ? 'opacity-100 text-sky-500'
                                        : 'opacity-0'
                                    }`}
                                  />
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer Hints */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-3">
                <span>
                  <kbd className="font-mono font-semibold text-slate-700 dark:text-slate-300">↑↓</kbd>{' '}
                  {tx('Pilih', 'Navigate')}
                </span>
                <span>
                  <kbd className="font-mono font-semibold text-slate-700 dark:text-slate-300">Enter</kbd>{' '}
                  {tx('Jalankan', 'Execute')}
                </span>
                <span>
                  <kbd className="font-mono font-semibold text-slate-700 dark:text-slate-300">Esc</kbd>{' '}
                  {tx('Tutup', 'Close')}
                </span>
              </div>
              <span>{tx('Pintasan: Ctrl+K / ⌘K · Urungkan: Ctrl+Z', 'Shortcuts: Ctrl+K / ⌘K · Undo: Ctrl+Z')}</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
