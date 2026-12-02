import { AlertTriangle } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useLanguage } from './LanguageContext.tsx';
import { Modal } from './Modal.tsx';
import { IOS_EASE } from './MotionPrimitives.tsx';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const prefersReduced = useReducedMotion();
  const { tx } = useLanguage();
  const resolvedConfirm = confirmLabel ?? tx('Ya, Hapus', 'Yes, Delete');
  const resolvedCancel = cancelLabel ?? tx('Batal', 'Cancel');

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="md"
      tone={tone === 'danger' ? 'rose' : 'sky'}
      icon={
        <motion.span
          key={open ? 'confirm-icon-open' : 'confirm-icon-idle'}
          initial={prefersReduced ? false : { scale: 0.55, rotate: -10 }}
          animate={
            prefersReduced
              ? { scale: 1, rotate: 0 }
              : { scale: [0.6, 1.2, 0.94, 1], rotate: [0, -8, 6, -3, 0] }
          }
          transition={{ duration: 0.42, ease: IOS_EASE }}
          className="inline-flex"
        >
          <AlertTriangle className="h-4 w-4" />
        </motion.span>
      }
      titleId="confirm-dialog-title"
      closeAriaLabel={tx('Tutup konfirmasi', 'Close confirmation dialog')}
      disableBackdropClose={busy}
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all active:scale-95"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 rounded-lg text-xs font-semibold text-white transition-all active:scale-95 disabled:opacity-60 ${
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-500'
                : 'bg-sky-600 hover:bg-sky-500'
            }`}
          >
            {busy ? tx('Memproses...', 'Processing...') : resolvedConfirm}
          </button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{message}</p>
    </Modal>
  );
}

