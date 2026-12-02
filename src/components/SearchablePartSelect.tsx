import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { PartRecord } from '../lib/accounting.ts';
import {
  filterAndSortPartOptions,
  findPartByName,
  hasExactPartNameMatch,
} from '../lib/partSearch.ts';
import { useLanguage } from './LanguageContext.tsx';
import { IOS_EASE, IOS_SNAPPY_SPRING, MarqueeText } from './MotionPrimitives.tsx';

interface FloatingRect {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  openUpward: boolean;
}

function useFloatingDropdown(
  open: boolean,
  onClose: () => void
) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<FloatingRect | null>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const spaceBelow = viewportHeight - box.bottom - 12;
    const spaceAbove = box.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(150, Math.min(280, (openUpward ? spaceAbove : spaceBelow) - 48));
    const width = Math.max(box.width, Math.min(340, viewportWidth - 24));
    const left = Math.max(12, Math.min(box.left, viewportWidth - width - 12));

    setRect({
      top: openUpward ? box.top - 4 : box.bottom + 4,
      left,
      width,
      maxHeight,
      openUpward,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, onClose, updatePosition]);

  return { triggerRef, menuRef, rect };
}

interface SearchablePartSelectProps {
  id?: string;
  parts: PartRecord[];
  value: string;
  onChange: (value: string, part?: PartRecord, typedNewName?: string) => void;
  currencySymbol: string;
  allowNewOption?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}

export function SearchablePartSelect({
  id,
  parts,
  value,
  onChange,
  currencySymbol,
  allowNewOption = false,
  placeholder,
  ariaLabel,
}: SearchablePartSelectProps) {
  const { tx, formatMoney } = useLanguage();
  const resolvedPlaceholder = placeholder ?? tx('Pilih komponen...', 'Select part...');
  const prefersReduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const closeMenu = useCallback(() => setOpen(false), []);
  const { triggerRef, menuRef, rect } = useFloatingDropdown(open, closeMenu);

  const selectedPart = useMemo(() => {
    if (!value || value === 'NEW') return undefined;
    return parts.find((p) => String(p.id) === value);
  }, [parts, value]);

  const filteredParts = useMemo(
    () => filterAndSortPartOptions(parts, query),
    [parts, query]
  );

  const cleanQuery = query.trim();
  const showCustomNewOption =
    allowNewOption && cleanQuery.length > 0 && !hasExactPartNameMatch(parts, cleanQuery);

  const triggerLabel =
    value === 'NEW' && allowNewOption
      ? tx('+ Tambah Komponen Baru ke Master', '+ Add New Part to Catalog')
      : selectedPart
        ? `${selectedPart.name} (${selectedPart.category}) · ${tx('Stok', 'Stock')}: ${selectedPart.stock} · ${formatMoney(selectedPart.buyPrice, currencySymbol)}`
        : resolvedPlaceholder;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-300 dark:border-[#2A354D] bg-white dark:bg-[#0F141F] px-3 py-2 text-left text-sm text-slate-900 dark:text-slate-100 hover:border-sky-500/60 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-colors"
      >
        <MarqueeText className={`flex-1 ${!selectedPart && value !== 'NEW' ? 'text-slate-400' : ''}`}>
          {triggerLabel}
        </MarqueeText>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={IOS_SNAPPY_SPRING}
          className="inline-flex shrink-0 text-slate-400"
        >
          <ChevronDown className="h-4 w-4" />
        </motion.span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && rect && (
              <div
                ref={menuRef}
                style={{
                  position: 'fixed',
                  top: rect.top,
                  left: rect.left,
                  width: rect.width,
                  transform: rect.openUpward ? 'translateY(-100%)' : undefined,
                }}
                className="z-[120]"
              >
                <motion.div
                  initial={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.96, y: rect.openUpward ? 6 : -6 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.97, y: rect.openUpward ? 4 : -4 }
                  }
                  transition={{ duration: 0.14, ease: IOS_EASE }}
                  style={{
                    transformOrigin: rect.openUpward ? 'bottom center' : 'top center',
                  }}
                  className="rounded-xl border border-slate-200 dark:border-[#2A354D] bg-white dark:bg-[#161C2B] shadow-2xl overflow-hidden"
                >
                  <div className="p-2 border-b border-slate-200 dark:border-[#232C40] flex items-center gap-2 bg-slate-50 dark:bg-[#111622]">
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filteredParts.length > 0) {
                      const first = filteredParts[0];
                      onChange(String(first.id), first);
                      setOpen(false);
                      setQuery('');
                    } else if (showCustomNewOption) {
                      onChange('NEW', undefined, cleanQuery);
                      setOpen(false);
                      setQuery('');
                    }
                  }
                }}
                placeholder={tx('Cari nama atau kategori komponen...', 'Search part name or category...')}
                aria-label={tx('Cari komponen dalam daftar', 'Search part in dropdown')}
                autoFocus
                className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={tx('Bersihkan pencarian komponen', 'Clear part search')}
                  className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="listbox"
              aria-label={tx('Daftar semua komponen', 'All parts list')}
              style={{ maxHeight: rect.maxHeight }}
              className="overflow-y-auto divide-y divide-slate-100 dark:divide-[#232C40]/60"
            >
              {allowNewOption && (
                <button
                  type="button"
                  role="option"
                  aria-selected={value === 'NEW'}
                  onClick={() => {
                    onChange('NEW', undefined, cleanQuery || undefined);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full px-3 py-2 text-left text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                    value === 'NEW'
                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                      : 'text-sky-600 dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-[#1F273B]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {showCustomNewOption
                      ? tx(`Tambah Komponen Baru: "${cleanQuery}"`, `Add New Part: "${cleanQuery}"`)
                      : tx('+ Tambah Komponen Baru ke Master', '+ Add New Part to Catalog')}
                  </span>
                </button>
              )}

              {filteredParts.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  {tx(
                    `Tidak ada komponen yang cocok dengan "${query}".`,
                    `No components match "${query}".`
                  )}
                </p>
              ) : (
                filteredParts.map((part) => {
                  const isSelected = value === String(part.id);
                  return (
                    <button
                      key={part.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(String(part.id), part);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors active:scale-[0.99] ${
                        isSelected
                          ? 'bg-sky-500/15 text-slate-900 dark:text-slate-100'
                          : 'hover:bg-slate-50 dark:hover:bg-[#1F273B] text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isSelected && (
                            <motion.span
                              initial={prefersReduced ? false : { scale: 0.5 }}
                              animate={{ scale: 1 }}
                              transition={IOS_SNAPPY_SPRING}
                              className="inline-flex shrink-0"
                            >
                              <Check className="h-3 w-3 text-sky-500" />
                            </motion.span>
                          )}
                          <MarqueeText as="p" className="font-medium flex-1">
                            {part.name}
                          </MarqueeText>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {part.category}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-num">
                        <p
                          className={`font-semibold ${
                            part.stock > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500 dark:text-rose-400'
                          }`}
                        >
                          Stok: {part.stock}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatMoney(part.buyPrice, currencySymbol)}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

interface SearchablePartNameSelectProps {
  id?: string;
  parts: PartRecord[];
  value: string;
  onChange: (partName: string, matchedPart?: PartRecord) => void;
  currencySymbol: string;
  preferredCategory?: string;
  allowCustomName?: boolean;
  allowClear?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
}

export function SearchablePartNameSelect({
  id,
  parts,
  value,
  onChange,
  currencySymbol,
  preferredCategory,
  allowCustomName = true,
  allowClear = false,
  placeholder,
  ariaLabel,
  compact = false,
}: SearchablePartNameSelectProps) {
  const { tx, formatMoney } = useLanguage();
  const resolvedPlaceholder = placeholder ?? tx('Pilih atau cari nama komponen...', 'Select or search part name...');
  const prefersReduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const closeMenu = useCallback(() => setOpen(false), []);
  const { triggerRef, menuRef, rect } = useFloatingDropdown(open, closeMenu);

  const matchedSelected = useMemo(
    () => findPartByName(parts, value),
    [parts, value]
  );

  const filteredParts = useMemo(
    () => filterAndSortPartOptions(parts, query, preferredCategory),
    [parts, query, preferredCategory]
  );

  const cleanQuery = query.trim();
  const showCustomOption =
    allowCustomName &&
    cleanQuery.length > 0 &&
    !hasExactPartNameMatch(parts, cleanQuery);

  const hasValue = value.trim().length > 0;

  return (
    <div className="relative flex items-center gap-1">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          setQuery('');
          setOpen((prev) => !prev);
        }}
        className={`w-full flex items-center justify-between gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] text-left text-slate-900 dark:text-slate-100 hover:border-sky-500/60 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-colors ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
        }`}
      >
        <MarqueeText className={`flex-1 ${!hasValue ? 'text-slate-400' : ''}`}>
          {hasValue ? value : resolvedPlaceholder}
        </MarqueeText>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={IOS_SNAPPY_SPRING}
          className="inline-flex shrink-0 text-slate-400"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </motion.span>
      </button>

      {allowClear && hasValue && (
        <button
          type="button"
          onClick={() => onChange('', undefined)}
          aria-label={tx(`Kosongkan ${ariaLabel || 'nama komponen'}`, `Clear ${ariaLabel || 'part name'}`)}
          className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0 transition-transform active:scale-90"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && rect && (
              <div
                ref={menuRef}
                style={{
                  position: 'fixed',
                  top: rect.top,
                  left: rect.left,
                  width: rect.width,
                  transform: rect.openUpward ? 'translateY(-100%)' : undefined,
                }}
                className="z-[120]"
              >
                <motion.div
                  initial={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.96, y: rect.openUpward ? 6 : -6 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.97, y: rect.openUpward ? 4 : -4 }
                  }
                  transition={{ duration: 0.14, ease: IOS_EASE }}
                  style={{
                    transformOrigin: rect.openUpward ? 'bottom center' : 'top center',
                  }}
                  className="rounded-xl border border-slate-200 dark:border-[#2A354D] bg-white dark:bg-[#161C2B] shadow-2xl overflow-hidden"
                >
                  <div className="p-2 border-b border-slate-200 dark:border-[#232C40] flex items-center gap-2 bg-slate-50 dark:bg-[#111622]">
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (cleanQuery && showCustomOption && filteredParts.length === 0) {
                      onChange(cleanQuery, undefined);
                      setOpen(false);
                      setQuery('');
                    } else if (filteredParts.length > 0) {
                      const first = filteredParts[0];
                      onChange(first.name, first);
                      setOpen(false);
                      setQuery('');
                    } else if (showCustomOption) {
                      onChange(cleanQuery, undefined);
                      setOpen(false);
                      setQuery('');
                    }
                  }
                }}
                placeholder={
                  allowCustomName
                    ? tx('Cari komponen atau ketik nama baru...', 'Search part or type new name...')
                    : tx('Cari nama atau kategori komponen...', 'Search part name or category...')
                }
                aria-label={tx('Cari nama komponen dalam daftar', 'Search part name in dropdown')}
                autoFocus
                className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={tx('Bersihkan pencarian nama komponen', 'Clear part name search')}
                  className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="listbox"
              aria-label={tx('Daftar pilihan nama komponen', 'Part name options list')}
              style={{ maxHeight: rect.maxHeight }}
              className="overflow-y-auto divide-y divide-slate-100 dark:divide-[#232C40]/60"
            >
              {showCustomOption && (
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => {
                    onChange(cleanQuery, undefined);
                    setOpen(false);
                    setQuery('');
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-sky-600 dark:text-sky-400 bg-sky-500/8 hover:bg-sky-500/15 transition-colors flex items-center gap-2"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <MarqueeText as="p">
                      {tx(`Gunakan nama baru: "${cleanQuery}"`, `Use new name: "${cleanQuery}"`)}
                    </MarqueeText>
                    <p className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      {tx('Komponen baru (belum ada di Master Komponen)', 'New component (not yet in Parts Catalog)')}
                    </p>
                  </div>
                </button>
              )}

              {filteredParts.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  {cleanQuery
                    ? tx(
                        `Tidak ada komponen di Master Komponen yang cocok dengan "${cleanQuery}".`,
                        `No catalog components match "${cleanQuery}".`
                      )
                    : tx(
                        'Belum ada komponen di Master Komponen. Ketik nama baru di atas.',
                        'No catalog components yet. Type a new name above.'
                      )}
                </p>
              ) : (
                filteredParts.map((part) => {
                  const isSelected =
                    matchedSelected?.id === part.id ||
                    value.trim().toLowerCase() === part.name.trim().toLowerCase();
                  const isPreferredCat =
                    preferredCategory && part.category === preferredCategory;
                  return (
                    <button
                      key={part.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(part.name, part);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                        isSelected
                          ? 'bg-sky-500/15 text-slate-900 dark:text-slate-100'
                          : 'hover:bg-slate-50 dark:hover:bg-[#1F273B] text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {isSelected && (
                            <motion.span
                              initial={prefersReduced ? false : { scale: 0.5 }}
                              animate={{ scale: 1 }}
                              transition={IOS_SNAPPY_SPRING}
                              className="inline-flex shrink-0"
                            >
                              <Check className="h-3 w-3 text-sky-500" />
                            </motion.span>
                          )}
                          <MarqueeText as="p" className="font-medium flex-1">
                            {part.name}
                          </MarqueeText>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {part.category}
                          {isPreferredCat ? tx(' · Sesuai kategori', ' · Matching category') : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-num">
                        <p
                          className={`font-semibold ${
                            part.stock > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500 dark:text-rose-400'
                          }`}
                        >
                          {tx('Stok', 'Stock')}: {part.stock}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatMoney(part.buyPrice, currencySymbol)}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
