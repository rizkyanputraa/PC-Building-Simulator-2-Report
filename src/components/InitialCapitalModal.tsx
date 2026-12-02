import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { DEFAULT_START_DATE_ISO } from '../lib/constants.ts';
import { useLanguage } from './LanguageContext.tsx';
import { Modal } from './Modal.tsx';
import { ValidationErrorBanner } from './MotionPrimitives.tsx';

interface InitialCapitalModalProps {
  open: boolean;
  onClose: () => void;
  defaultShopName: string;
  defaultCurrency: string;
  defaultDate?: string;
  onSubmit: (amount: number, date: string, shopName: string, currencySymbol: string) => Promise<void>;
  onLoadDemo?: () => Promise<void>;
}

export function InitialCapitalModal({
  open,
  onClose,
  defaultShopName,
  defaultCurrency,
  defaultDate = DEFAULT_START_DATE_ISO,
  onSubmit,
  onLoadDemo,
}: InitialCapitalModalProps) {
  const { tx } = useLanguage();
  const [shopName, setShopName] = useState(defaultShopName || 'Bengkel PC Nusantara');
  const [currency, setCurrency] = useState(defaultCurrency || '$');
  const [amount, setAmount] = useState('10000');
  const [date, setDate] = useState(defaultDate || DEFAULT_START_DATE_ISO);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDate(defaultDate || DEFAULT_START_DATE_ISO);
      setShopName(defaultShopName || 'Bengkel PC Nusantara');
      setCurrency(defaultCurrency || '$');
      setErr(null);
    }
  }, [open, defaultDate, defaultShopName, defaultCurrency]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setErr(tx('Nominal Modal Awal harus lebih besar dari 0.', 'Opening Capital amount must be greater than 0.'));
      return;
    }
    setErr(null);
    setSaving(true);
    try {
      await onSubmit(num, date, shopName.trim() || 'Bengkel PC Nusantara', currency);
      onClose();
    } catch (error: any) {
      setErr(error?.message || tx('Gagal menyimpan modal awal.', 'Failed to save opening capital.'));
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tx('Pengaturan Modal Awal Bengkel', 'Workshop Opening Capital Setup')}
      subtitle={tx(
        'Menambah akun Kas dan Ekuitas Modal secara otomatis.',
        'Automatically records Cash and Owner Equity entries.'
      )}
      icon={<Wallet className="h-4 w-4" />}
      tone="sky"
      size="md"
      titleId="modal-awal-title"
      closeAriaLabel={tx('Tutup modal modal awal', 'Close opening capital modal')}
      disableBackdropClose={saving}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="init-shop-name"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
          >
            {tx('Nama Bengkel PC', 'PC Workshop Name')}
          </label>
          <input
            id="init-shop-name"
            type="text"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            required
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="init-currency"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              {tx('Mata Uang', 'Currency')}
            </label>
            <select
              id="init-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className={inputClass}
            >
              <option value="$">$ (Dollar PCBS2)</option>
              <option value="Rp">Rp (Rupiah)</option>
              <option value="Cr">Cr (Credits)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="init-date"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              {tx('Tanggal', 'Date')}
            </label>
            <input
              id="init-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="init-amount"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
          >
            {tx(`Nominal Modal Awal (${currency})`, `Opening Capital Amount (${currency})`)}
          </label>
          <input
            id="init-amount"
            type="number"
            min="1"
            step="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            className={`font-num ${inputClass}`}
          />
        </div>

        <ValidationErrorBanner error={err} />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          {onLoadDemo && (
            <button
              type="button"
              onClick={async () => {
                setSaving(true);
                await onLoadDemo();
                setSaving(false);
                onClose();
              }}
              className="mr-auto text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              {tx('Muat Data Contoh', 'Load Sample Data')}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {tx('Batal', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold"
          >
            {saving
              ? tx('Menyimpan...', 'Saving...')
              : tx('Simpan Modal Awal', 'Save Opening Capital')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
