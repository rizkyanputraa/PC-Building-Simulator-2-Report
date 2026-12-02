import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Package, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLanguage } from './LanguageContext.tsx';

export const IOS_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 32,
  mass: 0.9,
};

export const IOS_SNAPPY_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
};

export const IOS_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface AnimatedNumberProps {
  value: number;
  formatter?: (val: number) => string;
  durationMs?: number;
  decimals?: number;
  className?: string;
}

export function AnimatedNumber({
  value,
  formatter = (v) => String(Math.round(v)),
  durationMs = 440,
  decimals = 0,
  className,
}: AnimatedNumberProps) {
  const prefersReduced = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    if (prefersReduced || !Number.isFinite(value)) {
      currentRef.current = value;
      setDisplayValue(value);
      return;
    }

    const from = currentRef.current;
    const to = value;
    if (from === to) return;

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      // Smooth iOS easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      const nextVal = from + (to - from) * eased;
      currentRef.current = nextVal;
      setDisplayValue(nextVal);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        currentRef.current = to;
        setDisplayValue(to);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs, prefersReduced]);

  const factor = Math.pow(10, Math.max(0, decimals));
  const rounded = decimals > 0 ? Math.round(displayValue * factor) / factor : Math.round(displayValue);
  return <span className={className}>{formatter(rounded)}</span>;
}

interface SparklineSvgProps {
  data: number[];
  strokeColor?: string;
  height?: number;
  width?: number;
  ariaLabel?: string;
  className?: string;
}

export function SparklineSvg({
  data,
  strokeColor = '#0ea5e9',
  height = 34,
  width = 128,
  ariaLabel,
  className = '',
}: SparklineSvgProps) {
  const gradId = useId();
  const prefersReduced = useReducedMotion();

  const points = data.length >= 2 ? data : [data[0] ?? 0, data[0] ?? 0];
  const minVal = Math.min(...points);
  const maxVal = Math.max(...points);
  const range = maxVal - minVal;
  const padY = 4;
  const padX = 3;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = points.map((v, i) => {
    const x = padX + (i / (points.length - 1)) * innerW;
    const norm = range === 0 ? 0.5 : (v - minVal) / range;
    const y = padY + (1 - norm) * innerH;
    return { x, y };
  });

  // Build smooth quadratic bezier path
  let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    const midY = ((p0.y + p1.y) / 2).toFixed(1);
    if (i === 0) {
      linePath += ` Q ${p0.x.toFixed(1)} ${p0.y.toFixed(1)}, ${midX} ${midY}`;
    } else {
      linePath += ` T ${midX} ${midY}`;
    }
  }
  const lastPt = coords[coords.length - 1];
  linePath += ` L ${lastPt.x.toFixed(1)} ${lastPt.y.toFixed(1)}`;

  const areaPath = `${linePath} L ${lastPt.x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={`overflow-visible ${className}`}
      aria-label={ariaLabel}
      role={ariaLabel ? 'img' : undefined}
      aria-hidden={ariaLabel ? undefined : true}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <motion.path
        d={areaPath}
        fill={`url(#${gradId})`}
        initial={prefersReduced ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.45, ease: IOS_EASE }}
      />
      <motion.path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={prefersReduced ? false : { pathLength: 0, opacity: 0.3 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.65, ease: IOS_EASE }}
      />
      <motion.circle
        cx={lastPt.x}
        cy={lastPt.y}
        r="3"
        fill={strokeColor}
        initial={prefersReduced ? false : { scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.35, ...IOS_SNAPPY_SPRING }}
      />
    </svg>
  );
}

interface ProgressRingSvgProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  strokeColor?: string;
  trackColorClass?: string;
  valueClassName?: string;
}

export function ProgressRingSvg({
  percent,
  size = 64,
  strokeWidth = 6,
  strokeColor = '#0ea5e9',
  trackColorClass = 'text-slate-200 dark:text-slate-800',
  valueClassName = 'text-sm font-bold text-slate-900 dark:text-slate-100',
}: ProgressRingSvgProps) {
  const prefersReduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className={trackColorClass}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={prefersReduced ? false : { strokeDashoffset: circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.7, ease: IOS_EASE }}
        />
      </svg>
      <span className={`absolute inset-0 flex items-center justify-center font-num ${valueClassName}`}>
        <AnimatedNumber value={clamped} formatter={(v) => `${v}%`} durationMs={480} />
      </span>
    </div>
  );
}

export interface SegmentedTabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  options: ReadonlyArray<SegmentedTabOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  className = '',
}: SegmentedTabsProps<T>) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-slate-100/85 dark:bg-[#0D1422] p-1 ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`relative px-3.5 py-2 rounded-lg text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              active
                ? 'text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={IOS_SNAPPY_SPRING}
                className="absolute inset-0 rounded-lg bg-gradient-to-r from-sky-600 to-indigo-600 shadow-sm shadow-sky-500/20"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <span>{opt.label}</span>
              {opt.count !== undefined && (
                <span className="font-num opacity-85">({opt.count})</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface SurfaceCardProps {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
  hoverScale?: number;
  hoverY?: number;
  tapScale?: number;
  layout?: boolean;
  role?: string;
  ariaLabel?: string;
}

export function SurfaceCard({
  children,
  className = '',
  interactive = false,
  hoverScale = 1.02,
  hoverY,
  tapScale,
  layout = false,
  role,
  ariaLabel,
}: SurfaceCardProps) {
  const prefersReduced = useReducedMotion();
  const resolvedY = hoverY ?? (interactive ? -2 : 0);
  const resolvedTap = tapScale ?? (interactive ? 0.99 : undefined);

  return (
    <motion.div
      role={role}
      aria-label={ariaLabel}
      layout={layout && !prefersReduced}
      transition={{ ...IOS_SNAPPY_SPRING, layout: IOS_SPRING }}
      whileHover={
        prefersReduced
          ? undefined
          : {
              scale: hoverScale,
              ...(resolvedY !== 0 ? { y: resolvedY } : {}),
              transition: IOS_SNAPPY_SPRING,
            }
      }
      whileTap={
        prefersReduced || resolvedTap === undefined
          ? undefined
          : { scale: resolvedTap, transition: IOS_SNAPPY_SPRING }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function useCursorSheen() {
  const prefersReduced = useReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sheenActive, setSheenActive] = useState(false);

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (prefersReduced) return;
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
      const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
      el.style.setProperty('--sheen-x', `${x}%`);
      el.style.setProperty('--sheen-y', `${y}%`);
      if (!sheenActive) setSheenActive(true);
    },
    [prefersReduced, sheenActive]
  );

  const onPointerLeave = useCallback(() => {
    setSheenActive(false);
  }, []);

  return {
    containerRef,
    sheenActive: !prefersReduced && sheenActive,
    handlers: {
      onPointerMove,
      onPointerLeave,
    },
  };
}

interface StaggerCardProps {
  children: ReactNode;
  index?: number;
  className?: string;
  hoverLift?: boolean;
  hoverScale?: number;
  layout?: boolean;
  interactiveSheen?: boolean;
}

export function StaggerCard({
  children,
  index = 0,
  className = '',
  hoverLift = true,
  hoverScale = 1.02,
  layout = false,
  interactiveSheen = false,
}: StaggerCardProps) {
  const prefersReduced = useReducedMotion();
  const { sheenActive, handlers } = useCursorSheen();

  return (
    <motion.div
      layout={layout && !prefersReduced}
      initial={prefersReduced ? false : { opacity: 0, y: 12, scale: 0.985 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        transition: {
          duration: 0.26,
          delay: Math.min(index * 0.04, 0.22),
          ease: IOS_EASE,
        },
      }}
      exit={prefersReduced ? undefined : { opacity: 0, y: -6, scale: 0.985 }}
      transition={{ ...IOS_SNAPPY_SPRING, layout: IOS_SPRING }}
      whileHover={
        prefersReduced
          ? undefined
          : hoverLift
            ? { y: -2, scale: hoverScale, transition: IOS_SNAPPY_SPRING }
            : { scale: hoverScale, transition: IOS_SNAPPY_SPRING }
      }
      whileTap={
        hoverLift && !prefersReduced
          ? { scale: 0.992, transition: IOS_SNAPPY_SPRING }
          : undefined
      }
      onPointerMove={interactiveSheen ? handlers.onPointerMove : undefined}
      onPointerLeave={interactiveSheen ? handlers.onPointerLeave : undefined}
      className={`${interactiveSheen ? 'relative overflow-hidden ' : ''}${className}`}
    >
      {interactiveSheen && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
          style={{
            opacity: sheenActive ? 1 : 0,
            background:
              'radial-gradient(240px circle at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(56, 189, 248, 0.16), rgba(255, 255, 255, 0.07) 42%, transparent 74%)',
          }}
        />
      )}
      {children}
    </motion.div>
  );
}

interface AnimatedSectionProps {
  children: ReactNode;
  sectionKey: string;
  className?: string;
}

export function AnimatedSection({
  children,
  sectionKey,
  className = '',
}: AnimatedSectionProps) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      key={sectionKey}
      initial={prefersReduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: IOS_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface AnimatedBarProps {
  percent: number;
  barClassName?: string;
  delay?: number;
}

export function AnimatedBar({
  percent,
  barClassName = 'bg-sky-500',
  delay = 0,
}: AnimatedBarProps) {
  const prefersReduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <motion.div
      initial={prefersReduced ? false : { scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.55, delay, ease: IOS_EASE }}
      style={{ width: `${clamped}%`, transformOrigin: 'left center' }}
      className={`h-full rounded-full ${barClassName}`}
    />
  );
}

interface CashDeltaBadgeProps {
  value: number;
  resetKey?: string | number | null;
  formatter: (absDelta: number) => string;
  className?: string;
}

export function CashDeltaBadge({
  value,
  resetKey,
  formatter,
  className = '',
}: CashDeltaBadgeProps) {
  const prefersReduced = useReducedMotion();
  const prevValueRef = useRef(value);
  const prevResetKeyRef = useRef(resetKey);
  const [deltaEvent, setDeltaEvent] = useState<{ id: number; amount: number } | null>(null);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      prevValueRef.current = value;
      setDeltaEvent(null);
      return;
    }

    const diff = value - prevValueRef.current;
    prevValueRef.current = value;
    if (!Number.isFinite(diff) || Math.abs(diff) < 0.01) return;

    const id = Date.now() + Math.floor(Math.random() * 1000);
    setDeltaEvent({ id, amount: diff });
    const timer = window.setTimeout(() => {
      setDeltaEvent((curr) => (curr?.id === id ? null : curr));
    }, 1850);
    return () => window.clearTimeout(timer);
  }, [value, resetKey]);

  return (
    <AnimatePresence>
      {deltaEvent && (
        <motion.span
          key={deltaEvent.id}
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8, scale: 0.86 }}
          animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: -2, scale: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.92 }}
          transition={IOS_SNAPPY_SPRING}
          className={`pointer-events-none select-none font-num text-[11px] font-bold px-1.5 py-0.5 rounded-md border whitespace-nowrap shadow-xs ${
            deltaEvent.amount >= 0
              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : 'border-rose-500/35 bg-rose-500/15 text-rose-600 dark:text-rose-400'
          } ${className}`}
        >
          {deltaEvent.amount >= 0 ? `+${formatter(deltaEvent.amount)}` : `-${formatter(Math.abs(deltaEvent.amount))}`}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

interface ValidationErrorBannerProps {
  error: string | null | undefined;
  className?: string;
}

export function ValidationErrorBanner({ error, className = '' }: ValidationErrorBannerProps) {
  const prefersReduced = useReducedMotion();
  return (
    <AnimatePresence mode="wait">
      {error ? (
        <motion.p
          key={error}
          role="alert"
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, x: 0 }}
          animate={
            prefersReduced
              ? { opacity: 1 }
              : {
                  opacity: 1,
                  x: [0, -7, 7, -5, 5, -2, 2, 0],
                  transition: { duration: 0.36, ease: 'easeOut' },
                }
          }
          exit={{ opacity: 0, transition: { duration: 0.14 } }}
          className={`text-xs font-medium text-rose-600 dark:text-rose-400 ${className}`}
        >
          {error}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

interface DayDateTickerProps {
  dateKey: string;
  label: string;
  className?: string;
}

export function DayDateTicker({ dateKey, label, className = '' }: DayDateTickerProps) {
  const prefersReduced = useReducedMotion();
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={dateKey}
        initial={prefersReduced ? false : { opacity: 0, y: 7 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReduced ? undefined : { opacity: 0, y: -7 }}
        transition={IOS_SNAPPY_SPRING}
        className={`inline-block ${className}`}
      >
        {label}
      </motion.span>
    </AnimatePresence>
  );
}

interface UrgentPulseDotProps {
  tone?: 'rose' | 'amber';
  className?: string;
}

export function UrgentPulseDot({ tone = 'rose', className = '' }: UrgentPulseDotProps) {
  const prefersReduced = useReducedMotion();
  const solidClass = tone === 'rose' ? 'bg-rose-500' : 'bg-amber-500';
  const haloClass = tone === 'rose' ? 'bg-rose-500/60' : 'bg-amber-500/60';

  return (
    <span
      className={`relative inline-flex h-2 w-2 shrink-0 ${className}`}
      aria-hidden="true"
    >
      {!prefersReduced && (
        <motion.span
          animate={{ scale: [1, 2.1, 2.1], opacity: [0.65, 0, 0] }}
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
          className={`absolute inset-0 rounded-full ${haloClass}`}
        />
      )}
      <span className={`relative inline-flex h-2 w-2 rounded-full ${solidClass}`} />
    </span>
  );
}

interface QuickCartRestockButtonProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => Promise<void> | void;
  disabled?: boolean;
  label: string;
  addedLabel?: string;
  ariaLabel?: string;
  className?: string;
  icon: ReactNode;
  checkIcon: ReactNode;
}

export function QuickCartRestockButton({
  onClick,
  disabled = false,
  label,
  addedLabel,
  ariaLabel,
  className = '',
  icon,
  checkIcon,
}: QuickCartRestockButtonProps) {
  const prefersReduced = useReducedMotion();
  const { tx } = useLanguage();
  const resolvedAddedLabel = addedLabel ?? tx('Masuk Keranjang', 'Added to Cart');
  const [justAdded, setJustAdded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handlePress = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const sourceEl = e.currentTarget;
    await onClick(e);
    triggerFlyToCart(sourceEl);
    setJustAdded(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setJustAdded(false);
    }, 1250);
  };

  return (
    <motion.button
      type="button"
      disabled={disabled}
      onClick={handlePress}
      aria-label={ariaLabel}
      whileHover={prefersReduced || disabled ? undefined : { scale: 1.03 }}
      whileTap={prefersReduced || disabled ? undefined : { scale: 0.95 }}
      transition={IOS_SNAPPY_SPRING}
      className={`${className} ${
        justAdded
          ? '!bg-emerald-600 !border-emerald-500 !text-white'
          : ''
      }`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {justAdded ? (
          <motion.span
            key="added"
            initial={prefersReduced ? false : { opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.75 }}
            transition={IOS_SNAPPY_SPRING}
            className="inline-flex items-center gap-1"
          >
            {checkIcon}
            <span>{resolvedAddedLabel}</span>
          </motion.span>
        ) : (
          <motion.span
            key="idle"
            initial={prefersReduced ? false : { opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.85 }}
            transition={IOS_SNAPPY_SPRING}
            className="inline-flex items-center gap-1"
          >
            {icon}
            <span>{label}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

const CONFETTI_PIECES = [
  { x: -115, y: -42, r: -140, color: 'bg-emerald-400', shape: 'rounded-full h-2 w-2' },
  { x: -82, y: -72, r: 120, color: 'bg-sky-400', shape: 'rounded-xs h-2.5 w-1.5' },
  { x: -54, y: -56, r: -95, color: 'bg-amber-400', shape: 'rounded-full h-2 w-2' },
  { x: -28, y: -82, r: 160, color: 'bg-indigo-400', shape: 'rounded-xs h-2 w-2' },
  { x: 0, y: -88, r: 90, color: 'bg-emerald-500', shape: 'rounded-xs h-2.5 w-1.5' },
  { x: 30, y: -80, r: -130, color: 'bg-amber-300', shape: 'rounded-full h-2 w-2' },
  { x: 58, y: -58, r: 145, color: 'bg-sky-400', shape: 'rounded-xs h-2 w-2' },
  { x: 86, y: -70, r: -110, color: 'bg-rose-400', shape: 'rounded-xs h-2.5 w-1.5' },
  { x: 118, y: -40, r: 135, color: 'bg-emerald-400', shape: 'rounded-full h-2 w-2' },
  { x: -95, y: 18, r: 80, color: 'bg-amber-400', shape: 'rounded-xs h-1.5 w-2.5' },
  { x: 96, y: 16, r: -85, color: 'bg-sky-500', shape: 'rounded-xs h-1.5 w-2.5' },
  { x: 0, y: 24, r: 180, color: 'bg-emerald-400', shape: 'rounded-full h-1.5 w-1.5' },
] as const;

interface CelebrationBurstProps {
  burstKey: number;
}

export function CelebrationBurst({ burstKey }: CelebrationBurstProps) {
  const prefersReduced = useReducedMotion();
  const [activeId, setActiveId] = useState<number>(0);

  useEffect(() => {
    if (burstKey <= 0) return;
    setActiveId(burstKey);
    const timer = window.setTimeout(() => {
      setActiveId((curr) => (curr === burstKey ? 0 : curr));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [burstKey]);

  if (prefersReduced) {
    return null;
  }

  return (
    <AnimatePresence>
      {activeId > 0 && (
        <motion.div
          key={activeId}
          aria-hidden="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-50 pointer-events-none select-none"
        >
          <motion.span
            initial={{ scale: 0.2, opacity: 0.55 }}
            animate={{ scale: 2.2, opacity: 0 }}
            transition={{ duration: 0.75, ease: IOS_EASE }}
            className="absolute -left-6 -top-6 h-12 w-12 rounded-full border-2 border-emerald-400/70"
          />
          {CONFETTI_PIECES.map((piece, idx) => (
            <motion.span
              key={idx}
              initial={{ x: 0, y: 0, scale: 0.2, rotate: 0, opacity: 1 }}
              animate={{
                x: piece.x,
                y: piece.y + 42,
                scale: [0.3, 1.15, 0.85],
                rotate: piece.r,
                opacity: [1, 1, 0],
              }}
              transition={{
                duration: 0.92,
                delay: idx * 0.015,
                ease: IOS_EASE,
              }}
              className={`absolute block ${piece.shape} ${piece.color} shadow-xs`}
            />
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function WorkspaceLoadingSkeleton() {
  const prefersReduced = useReducedMotion();
  const { tx } = useLanguage();
  return (
    <motion.div
      key="workspace-skeleton"
      initial={prefersReduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={prefersReduced ? undefined : { opacity: 0 }}
      transition={{ duration: 0.16, ease: IOS_EASE }}
      aria-busy="true"
      aria-label={tx('Memuat pembukuan bengkel', 'Loading workshop ledger')}
      className="space-y-6 animate-pulse"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-64 rounded-xl bg-slate-200/80 dark:bg-slate-800/80" />
          <div className="h-4 w-80 max-w-full rounded-lg bg-slate-200/60 dark:bg-slate-800/60" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-28 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
          <div className="h-9 w-32 rounded-lg bg-slate-200/80 dark:bg-slate-800/80" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-32 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 bg-white/70 dark:bg-[#111827]/70 p-5 space-y-3"
          >
            <div className="h-3.5 w-24 rounded bg-slate-200/80 dark:bg-slate-800/80" />
            <div className="h-7 w-36 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-28 rounded bg-slate-200/60 dark:bg-slate-800/60" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 h-72 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 bg-white/70 dark:bg-[#111827]/70 p-5 space-y-4">
          <div className="h-4 w-40 rounded bg-slate-200/80 dark:bg-slate-800/80" />
          <div className="h-52 w-full rounded-xl bg-slate-200/50 dark:bg-slate-800/50" />
        </div>
        <div className="lg:col-span-5 h-72 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 bg-white/70 dark:bg-[#111827]/70 p-5 space-y-3">
          <div className="h-4 w-44 rounded bg-slate-200/80 dark:bg-slate-800/80" />
          {[0, 1, 2, 3].map((r) => (
            <div key={r} className="h-11 w-full rounded-lg bg-slate-200/60 dark:bg-slate-800/60" />
          ))}
        </div>
      </div>
    </motion.div>
  );
}

interface AudioEqualizerBarsProps {
  className?: string;
}

export function AudioEqualizerBars({ className = '' }: AudioEqualizerBarsProps) {
  const prefersReduced = useReducedMotion();
  const scales = [
    [0.35, 0.95, 0.45, 0.8, 0.35],
    [0.85, 0.4, 1, 0.5, 0.85],
    [0.5, 0.9, 0.35, 0.95, 0.5],
  ] as const;

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-end gap-[2px] h-3 w-3 shrink-0 ${className}`}
    >
      {scales.map((frames, idx) =>
        prefersReduced ? (
          <span
            key={idx}
            style={{
              height: '100%',
              transform: `scaleY(${idx === 1 ? 0.85 : 0.55})`,
              transformOrigin: 'bottom center',
            }}
            className="w-[2px] rounded-full bg-current opacity-85"
          />
        ) : (
          <motion.span
            key={idx}
            style={{ height: '100%', transformOrigin: 'bottom center' }}
            animate={{ scaleY: [...frames] }}
            transition={{
              duration: 1.05 + idx * 0.16,
              repeat: Infinity,
              ease: 'easeInOut',
              delay: idx * 0.12,
            }}
            className="w-[2px] rounded-full bg-current"
          />
        )
      )}
    </span>
  );
}

interface MarqueeTextProps {
  children: ReactNode;
  as?: 'span' | 'p' | 'h3' | 'h4' | 'h5' | 'div';
  className?: string;
  speedPxPerSec?: number;
  title?: string;
}

export function MarqueeText({
  children,
  as = 'span',
  className = '',
  speedPxPerSec = 32,
  title,
}: MarqueeTextProps) {
  const prefersReduced = useReducedMotion();
  const containerRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  const measure = () => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;
    const containerW = container.clientWidth;
    const trackW = Math.ceil(track.scrollWidth);
    const diff = trackW - containerW;
    setOverflowPx(diff > 3 ? diff : 0);
  };

  useLayoutEffect(() => {
    measure();
  }, [children]);

  useEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;

    let rafId = 0;
    const scheduleMeasure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measure);
    };

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null;
    observer?.observe(container);
    observer?.observe(track);

    let cancelled = false;
    if (typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) scheduleMeasure();
      });
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, []);

  const isOverflowing = overflowPx > 3 && !prefersReduced;
  const travelPx = overflowPx + 12;
  const durationSec = Math.max(5.2, Math.min(18, travelPx / Math.max(16, speedPxPerSec) + 3.4));
  const resolvedTitle = title ?? (typeof children === 'string' ? children : undefined);

  const trackStyle: CSSProperties | undefined = isOverflowing
    ? ({
        '--marquee-distance': `-${travelPx}px`,
        '--marquee-duration': `${durationSec.toFixed(2)}s`,
      } as CSSProperties)
    : undefined;

  const Component = as;
  const layoutClass = `block overflow-hidden whitespace-nowrap min-w-0 max-w-full ${
    isOverflowing ? 'marquee-mask-active px-0.5' : ''
  } ${className}`;

  return (
    <Component
      ref={(node: HTMLElement | null) => {
        containerRef.current = node;
      }}
      title={resolvedTitle}
      data-marquee={isOverflowing ? 'active' : 'idle'}
      className={layoutClass}
    >
      <span
        ref={trackRef}
        style={trackStyle}
        className={`inline-block whitespace-nowrap align-bottom ${
          isOverflowing ? 'marquee-scroll-active' : ''
        }`}
      >
        {children}
      </span>
    </Component>
  );
}

interface ValueFlashHighlightProps {
  value: number;
  resetKey?: string | number | null;
  children: ReactNode;
  className?: string;
  invertDirection?: boolean;
  positiveTone?: 'emerald' | 'sky';
}

export function ValueFlashHighlight({
  value,
  resetKey,
  children,
  className = '',
  invertDirection = false,
  positiveTone = 'emerald',
}: ValueFlashHighlightProps) {
  const prefersReduced = useReducedMotion();
  const prevValueRef = useRef(value);
  const prevResetKeyRef = useRef(resetKey);
  const [flashState, setFlashState] = useState<{
    epoch: number;
    tone: 'emerald' | 'rose' | 'sky';
  } | null>(null);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      prevValueRef.current = value;
      setFlashState(null);
      return;
    }

    const prev = prevValueRef.current;
    prevValueRef.current = value;
    if (prefersReduced || !Number.isFinite(value) || !Number.isFinite(prev)) return;
    if (Math.abs(value - prev) < 0.001) return;

    const increased = value > prev;
    const tone: 'emerald' | 'rose' | 'sky' = invertDirection
      ? increased
        ? 'rose'
        : positiveTone
      : increased
        ? positiveTone
        : 'rose';

    const epoch = Date.now() + Math.floor(Math.random() * 1000);
    setFlashState({ epoch, tone });
    const timer = window.setTimeout(() => {
      setFlashState((curr) => (curr?.epoch === epoch ? null : curr));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [value, resetKey, invertDirection, positiveTone, prefersReduced]);

  const flashClass = flashState
    ? flashState.tone === 'emerald'
      ? 'animate-value-flash-emerald'
      : flashState.tone === 'rose'
        ? 'animate-value-flash-rose'
        : 'animate-value-flash-sky'
    : '';

  return (
    <span className={`relative inline-flex items-center ${className}`}>
      {flashState && (
        <span
          key={flashState.epoch}
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-x-1.5 -inset-y-0.5 ${flashClass}`}
        />
      )}
      <span className="relative z-10">{children}</span>
    </span>
  );
}

interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  tone?: 'sky' | 'emerald' | 'amber' | 'indigo' | 'slate';
  widthClass?: string;
  titleId?: string;
  closeAriaLabel?: string;
  headerActions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  icon,
  tone = 'sky',
  widthClass = 'max-w-2xl',
  titleId,
  closeAriaLabel,
  headerActions,
  footer,
  children,
}: SlideOverDrawerProps) {
  const prefersReduced = useReducedMotion();
  const { tx } = useLanguage();
  const generatedId = useId();
  const resolvedTitleId = titleId || `drawer-title-${generatedId}`;

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  const toneBadgeClass =
    tone === 'emerald'
      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25'
      : tone === 'amber'
        ? 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25'
        : tone === 'indigo'
          ? 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25'
          : tone === 'slate'
            ? 'bg-gradient-to-br from-slate-600 to-slate-700 text-white shadow-sm'
            : 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/25';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby={resolvedTitleId}
        >
          <motion.div
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/65"
            aria-hidden="true"
          />

          <motion.div
            initial={prefersReduced ? false : { x: '100%' }}
            animate={{ x: 0 }}
            exit={prefersReduced ? undefined : { x: '100%' }}
            transition={prefersReduced ? { duration: 0.01 } : IOS_SPRING}
            className={`relative z-10 w-full ${widthClass} h-full bg-white dark:bg-[#0D1422] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col`}
          >
            <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0 bg-gradient-to-r from-slate-50/90 to-white dark:from-[#0B111D] dark:to-[#111827]">
              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                {icon && (
                  <span
                    className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${toneBadgeClass}`}
                  >
                    {icon}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <MarqueeText
                    as="h3"
                    className="text-lg font-bold text-slate-900 dark:text-slate-100"
                  >
                    <span id={resolvedTitleId}>{title}</span>
                  </MarqueeText>
                  {subtitle && (
                    <MarqueeText
                      as="p"
                      className="text-sm text-slate-500 dark:text-slate-400 mt-0.5"
                    >
                      {subtitle}
                    </MarqueeText>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {headerActions}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={closeAriaLabel || tx('Tutup laci detail', 'Close details drawer')}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">{children}</div>

            {footer && (
              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-[#0B111D]/90 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

const DIGITS_STRIP = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

interface OdometerCountProps {
  value: number;
  className?: string;
}

export function OdometerCount({ value, className = '' }: OdometerCountProps) {
  const prefersReduced = useReducedMotion();
  const safeVal = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const text = String(safeVal);

  if (prefersReduced) {
    return <span className={`tabular-nums inline-block ${className}`}>{text}</span>;
  }

  return (
    <span
      className={`tabular-nums inline-flex items-baseline leading-none overflow-hidden ${className}`}
      aria-label={text}
    >
      {text.split('').map((ch, idx) => {
        const digit = Number(ch);
        if (!Number.isInteger(digit)) {
          return <span key={`sep-${idx}`}>{ch}</span>;
        }
        const placeKey = `${text.length - idx}`;
        return (
          <span
            key={placeKey}
            className="relative inline-block h-[1em] w-[0.62em] overflow-hidden align-baseline"
            aria-hidden="true"
          >
            <motion.span
              initial={false}
              animate={{ y: `-${digit * 10}%` }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="flex flex-col items-center w-full"
            >
              {DIGITS_STRIP.map((d) => (
                <span key={d} className="block h-[1em] leading-[1em]">
                  {d}
                </span>
              ))}
            </motion.span>
          </span>
        );
      })}
    </span>
  );
}

const FLY_TO_CART_EVENT = 'pcbs-fly-to-cart';
export const CART_LANDED_EVENT = 'pcbs-cart-landed';

interface FlyParcelItem {
  id: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function triggerFlyToCart(sourceEl?: HTMLElement | null): void {
  if (typeof window === 'undefined') return;
  const rect = sourceEl?.getBoundingClientRect();
  const startX = rect && rect.width > 0 ? rect.left + rect.width / 2 : window.innerWidth * 0.5;
  const startY = rect && rect.height > 0 ? rect.top + rect.height / 2 : window.innerHeight * 0.55;
  window.dispatchEvent(
    new CustomEvent(FLY_TO_CART_EVENT, {
      detail: { startX, startY },
    })
  );
}

export function FlyToCartOverlay() {
  const prefersReduced = useReducedMotion();
  const [parcels, setParcels] = useState<FlyParcelItem[]>([]);
  const nextIdRef = useRef(1);

  useEffect(() => {
    if (typeof window === 'undefined' || prefersReduced) return;

    const handleFly = (ev: Event) => {
      const custom = ev as CustomEvent<{ startX?: number; startY?: number }>;
      const startX = custom.detail?.startX ?? window.innerWidth * 0.5;
      const startY = custom.detail?.startY ?? window.innerHeight * 0.5;

      const targets = Array.from(
        document.querySelectorAll<HTMLElement>('[data-cart-target="true"]')
      );
      const visibleTarget = targets.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (!visibleTarget) {
        window.dispatchEvent(new CustomEvent(CART_LANDED_EVENT));
        return;
      }

      const targetRect = visibleTarget.getBoundingClientRect();
      const endX = targetRect.left + targetRect.width / 2;
      const endY = targetRect.top + targetRect.height / 2;

      const id = nextIdRef.current++;
      setParcels((prev) => [...prev.slice(-4), { id, startX, startY, endX, endY }]);

      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent(CART_LANDED_EVENT));
      }, 460);

      window.setTimeout(() => {
        setParcels((prev) => prev.filter((p) => p.id !== id));
      }, 680);
    };

    window.addEventListener(FLY_TO_CART_EVENT, handleFly);
    return () => window.removeEventListener(FLY_TO_CART_EVENT, handleFly);
  }, [prefersReduced]);

  if (typeof document === 'undefined' || prefersReduced) return null;

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[120] overflow-hidden" aria-hidden="true">
      <AnimatePresence>
        {parcels.map((p) => {
          const midX = (p.startX + p.endX) / 2;
          const peakY = Math.min(p.startY, p.endY) - Math.max(46, Math.abs(p.endX - p.startX) * 0.14);
          return (
            <motion.div
              key={p.id}
              initial={{
                x: p.startX - 16,
                y: p.startY - 16,
                scale: 1.05,
                opacity: 0,
                rotate: -12,
              }}
              animate={{
                x: [p.startX - 16, midX - 16, p.endX - 14],
                y: [p.startY - 16, peakY - 16, p.endY - 14],
                scale: [1.08, 1.0, 0.45],
                opacity: [0.2, 1, 1, 0],
                rotate: [-12, 8, 22],
              }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.56, ease: IOS_EASE }}
              className="fixed top-0 left-0 flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-lg shadow-amber-500/40 ring-2 ring-white/50"
            >
              <Package className="h-4 w-4" />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>,
    document.body
  );
}



