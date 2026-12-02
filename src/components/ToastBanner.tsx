import { CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLanguage } from './LanguageContext.tsx';
import { IOS_SNAPPY_SPRING } from './MotionPrimitives.tsx';

export interface ToastItem {
  id: number;
  message: string;
  tone?: 'success' | 'info';
}

interface ToastBannerProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastBanner({ toasts, onDismiss }: ToastBannerProps) {
  const prefersReduced = useReducedMotion();
  const { tx } = useLanguage();

  return (
    <div
      aria-live="polite"
      className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout="position"
            initial={prefersReduced ? false : { opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 10, scale: 0.95 }}
            transition={IOS_SNAPPY_SPRING}
            className="pointer-events-auto relative overflow-hidden flex items-start gap-3 rounded-2xl border border-slate-200/95 dark:border-slate-700/90 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md px-4 py-3 shadow-xl ring-1 ring-slate-950/5 dark:ring-white/5"
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                toast.tone === 'info'
                  ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                  : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {toast.tone === 'info' ? (
                <Info className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
            </span>
            <p className="flex-1 text-xs font-medium leading-relaxed text-slate-800 dark:text-slate-100 pt-0.5">
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={tx('Tutup notifikasi', 'Close notification')}
              className="rounded-md p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors active:scale-95"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            {!prefersReduced && (
              <motion.span
                aria-hidden="true"
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 4, ease: 'linear' }}
                style={{ transformOrigin: 'left center' }}
                className={`absolute bottom-0 left-0 right-0 h-0.5 ${
                  toast.tone === 'info' ? 'bg-sky-500/70' : 'bg-emerald-500/70'
                }`}
              />
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
