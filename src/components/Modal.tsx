import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLanguage } from './LanguageContext.tsx';
import { IOS_EASE, IOS_SPRING } from './MotionPrimitives.tsx';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';
export type ModalTone = 'sky' | 'emerald' | 'amber' | 'rose' | 'violet';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  tone?: ModalTone;
  size?: ModalSize;
  titleId?: string;
  closeAriaLabel?: string;
  disableBackdropClose?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
};

const TONE_CLASSES: Record<ModalTone, string> = {
  sky: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/25 border-transparent',
  emerald: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 border-transparent',
  amber: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 border-transparent',
  rose: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/25 border-transparent',
  violet: 'bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm shadow-violet-500/25 border-transparent',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  tone = 'sky',
  size = 'lg',
  titleId,
  closeAriaLabel,
  disableBackdropClose = false,
  children,
  footer,
}: ModalProps) {
  const autoId = useId();
  const headingId = titleId || autoId;
  const prefersReduced = useReducedMotion();
  const { tx } = useLanguage();
  const resolvedCloseAriaLabel = closeAriaLabel || tx('Tutup jendela', 'Close dialog');

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape' && !disableBackdropClose) {
        e.preventDefault();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [open, onClose, disableBackdropClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5"
        >
          {/* Frosted Animated Backdrop */}
          <motion.div
            onClick={() => {
              if (!disableBackdropClose) onClose();
            }}
            aria-hidden="true"
            initial={prefersReduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReduced ? undefined : { opacity: 0 }}
            transition={{ duration: 0.16, ease: IOS_EASE }}
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
          />

          {/* Pop-Up Window Frame */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
            transition={{
              scale: IOS_SPRING,
              y: IOS_SPRING,
              opacity: { duration: 0.14, ease: IOS_EASE },
            }}
            className={`relative z-10 w-full ${SIZE_CLASSES[size]} max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200/95 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-2xl ring-1 ring-slate-950/5 dark:ring-white/5`}
          >
            {/* Window Title Bar */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-gradient-to-r from-slate-50/90 to-white dark:from-[#0D1422] dark:to-[#111827] px-6 py-4.5 shrink-0">
              <div className="flex items-start gap-3.5 min-w-0">
                {icon && (
                  <div
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${TONE_CLASSES[tone]}`}
                  >
                    {icon}
                  </div>
                )}
                <div className="min-w-0">
                  <h3
                    id={headingId}
                    className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-snug"
                  >
                    {title}
                  </h3>
                  {subtitle && (
                    <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label={resolvedCloseAriaLabel}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors active:scale-95 shrink-0"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">{children}</div>

            {/* Optional Footer */}
            {footer && (
              <div className="border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/60 dark:bg-[#0D1422]/70 px-6 py-4 shrink-0">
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
