import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Gauge, Inbox, ListChecks, Plus, Trash2, Truck, Wallet, X } from 'lucide-react';
import type { ServiceOrderTask } from '../db/schema.ts';
import {
  DEFAULT_SERVICE_CATEGORIES,
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  SERVICE_ORDER_TASK_PRESETS,
  nextBusinessDayISO,
} from '../lib/constants.ts';
import type { WorkshopState } from '../lib/seedData.ts';
import { useLanguage } from './LanguageContext.tsx';
import { Modal } from './Modal.tsx';
import { AnimatedBar, MarqueeText, ValidationErrorBanner } from './MotionPrimitives.tsx';
import { SearchablePartNameSelect } from './SearchablePartSelect.tsx';

interface InitialNeedDraft {
  rowId: number;
  category: string;
  partName: string;
  qty: string;
}

interface CreateOrderModalProps {
  open: boolean;
  onClose: () => void;
  state: WorkshopState;
  onAddServiceCategory: (name: string) => Promise<void>;
  onDeleteServiceCategory: (name: string) => Promise<void>;
  onAddServiceTaskPreset: (label: string) => Promise<void>;
  onDeleteServiceTaskPreset: (label: string) => Promise<void>;
  onCreateServiceOrder: (input: {
    orderDate: string;
    deadlineDate?: string | null;
    customerName: string;
    serviceCategory: string;
    jobDescription?: string;
    notes?: string | null;
    maxBudget?: number | null;
    target3dMark?: number | null;
    tasks?: ServiceOrderTask[];
    initialNeeds?: Array<{
      category: string;
      partName: string;
      qty: number;
      buyPrice?: number | null;
    }>;
  }) => Promise<void>;
  onCreated?: (customerName: string, category: string) => void;
  initialCustomerName?: string;
}

export function CreateOrderModal({
  open,
  onClose,
  state,
  onAddServiceCategory,
  onDeleteServiceCategory,
  onAddServiceTaskPreset,
  onDeleteServiceTaskPreset,
  onCreateServiceOrder,
  onCreated,
  initialCustomerName,
}: CreateOrderModalProps) {
  const { tx, formatDate, formatMoney } = useLanguage();
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;

  const serviceCategories = useMemo(() => {
    const raw = state.settings.serviceCategories;
    return Array.isArray(raw) && raw.length > 0 ? raw : [...DEFAULT_SERVICE_CATEGORIES];
  }, [state.settings.serviceCategories]);

  const serviceTaskPresets = useMemo(() => {
    const raw = state.settings.serviceTaskPresets;
    return Array.isArray(raw) ? raw : [...SERVICE_ORDER_TASK_PRESETS];
  }, [state.settings.serviceTaskPresets]);

  const [orderDate, setOrderDate] = useState(today);
  const [deadlineDate, setDeadlineDate] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [serviceCategory, setServiceCategory] = useState(serviceCategories[0] || 'Pembersihan');
  const [notes, setNotes] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [target3dMark, setTarget3dMark] = useState('');
  const [tasks, setTasks] = useState<ServiceOrderTask[]>([]);
  const [customTaskInput, setCustomTaskInput] = useState('');
  const [initialNeeds, setInitialNeeds] = useState<InitialNeedDraft[]>([]);

  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  const [showAddPreset, setShowAddPreset] = useState(false);
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [presetSaving, setPresetSaving] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setOrderDate(today);
      setFormError(null);
      if (!serviceCategories.includes(serviceCategory)) {
        setServiceCategory(serviceCategories[0] || 'Pembersihan');
      }
    }
  }, [open, today, serviceCategories, serviceCategory]);

  useEffect(() => {
    if (open && initialCustomerName !== undefined) {
      setCustomerName(initialCustomerName);
    }
  }, [open, initialCustomerName]);

  const findMatchedPart = (partName: string) =>
    state.parts.find((p) => p.name.trim().toLowerCase() === partName.trim().toLowerCase());

  const handleSaveNewCategory = async () => {
    const clean = newCatName.trim();
    if (!clean) return;
    setCatError(null);
    setCatSaving(true);
    try {
      await onAddServiceCategory(clean);
      setServiceCategory(clean);
      setNewCatName('');
      setShowAddCat(false);
    } catch (err: any) {
      setCatError(err?.message || tx('Gagal menambahkan kategori.', 'Failed to add category.'));
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (cat: string) => {
    setCatError(null);
    try {
      await onDeleteServiceCategory(cat);
      if (serviceCategory === cat) {
        const fallback = serviceCategories.find((c) => c !== cat) || '';
        setServiceCategory(fallback);
      }
    } catch (err: any) {
      setCatError(err?.message || tx('Gagal menghapus kategori.', 'Failed to delete category.'));
    }
  };

  const handleSaveNewPreset = async () => {
    const clean = newPresetLabel.trim();
    if (!clean) return;
    setPresetSaving(true);
    try {
      await onAddServiceTaskPreset(clean);
      setTasks((prev) =>
        prev.some((t) => t.label.toLowerCase() === clean.toLowerCase())
          ? prev
          : [
              ...prev,
              {
                id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                label: clean,
                done: false,
              },
            ]
      );
      setNewPresetLabel('');
      setShowAddPreset(false);
    } finally {
      setPresetSaving(false);
    }
  };

  const handleTogglePresetTask = (presetLabel: string) => {
    setTasks((prev) => {
      const exists = prev.some((t) => t.label.toLowerCase() === presetLabel.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.label.toLowerCase() !== presetLabel.toLowerCase());
      }
      return [
        ...prev,
        {
          id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: presetLabel,
          done: false,
        },
      ];
    });
  };

  const handleAddCustomTask = () => {
    const clean = customTaskInput.trim();
    if (!clean) return;
    setTasks((prev) => {
      if (prev.some((t) => t.label.toLowerCase() === clean.toLowerCase())) return prev;
      return [
        ...prev,
        {
          id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: clean,
          done: false,
        },
      ];
    });
    setCustomTaskInput('');
  };

  const parsedMaxBudget = useMemo(() => {
    const n = Math.round(Number(maxBudget));
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [maxBudget]);

  const parsedTarget3dMark = useMemo(() => {
    const n = Math.round(Number(target3dMark));
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [target3dMark]);

  const estimatedNeedsCost = useMemo(() => {
    return initialNeeds.reduce((sum, row) => {
      if (!row.partName.trim()) return sum;
      const matched = findMatchedPart(row.partName);
      const unit = matched?.buyPrice ?? 0;
      const qty = Math.max(1, Math.floor(Number(row.qty) || 1));
      return sum + unit * qty;
    }, 0);
  }, [initialNeeds, state.parts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!customerName.trim()) {
      setFormError(tx('Masukkan nama atau alamat surel pelanggan.', 'Please enter the customer name or email.'));
      return;
    }
    if (!serviceCategory.trim()) {
      setFormError(tx('Pilih kategori pekerjaan servis.', 'Please select a service job category.'));
      return;
    }

    setSubmitting(true);
    try {
      const validNeeds = initialNeeds
        .filter((r) => r.partName.trim() !== '')
        .map((r) => {
          const matched = findMatchedPart(r.partName);
          return {
            category: r.category || matched?.category || PART_CATEGORIES[0],
            partName: r.partName.trim(),
            qty: Math.max(1, Math.floor(Number(r.qty) || 1)),
            buyPrice: matched?.buyPrice ?? null,
          };
        });

      const savedCustomer = customerName.trim();
      const savedCategory = serviceCategory.trim();

      await onCreateServiceOrder({
        orderDate,
        deadlineDate: deadlineDate.trim() || null,
        customerName: savedCustomer,
        serviceCategory: savedCategory,
        jobDescription: '',
        notes: notes.trim() || null,
        maxBudget: parsedMaxBudget,
        target3dMark: parsedTarget3dMark,
        tasks,
        initialNeeds: validNeeds,
      });

      setDeadlineDate('');
      setCustomerName('');
      setNotes('');
      setMaxBudget('');
      setTarget3dMark('');
      setTasks([]);
      setCustomTaskInput('');
      setInitialNeeds([]);
      onCreated?.(savedCustomer, savedCategory);
      onClose();
    } catch (err: any) {
      setFormError(err?.message || tx('Gagal menyimpan pesanan pelanggan.', 'Failed to save client order.'));
    } finally {
      setSubmitting(false);
    }
  };

  const sym = state.settings.currencySymbol;
  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100';

  const effectiveOrderDate = orderDate || today;
  const nextOpenDay = nextBusinessDayISO(effectiveOrderDate, 1);
  const plusTwoOpenDays = nextBusinessDayISO(effectiveOrderDate, 2);
  const plusThreeOpenDays = nextBusinessDayISO(effectiveOrderDate, 3);
  const plusFiveOpenDays = nextBusinessDayISO(effectiveOrderDate, 5);
  const [ty, tm, td] = effectiveOrderDate.split('-').map(Number);
  const isFridayOrder = Boolean(ty && tm && td && new Date(Date.UTC(ty, tm - 1, td)).getUTCDay() === 5);

  const deadlinePresets = [
    {
      label: isFridayOrder ? tx('Senin Depan', 'Next Monday') : tx('Besok (+1 HK)', 'Tomorrow (+1 BD)'),
      value: nextOpenDay,
    },
    { label: tx('+2 Hari Kerja', '+2 Business Days'), value: plusTwoOpenDays },
    { label: tx('+3 Hari Kerja', '+3 Business Days'), value: plusThreeOpenDays },
    { label: tx('+5 Hari Kerja', '+5 Business Days'), value: plusFiveOpenDays },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tx('Input Pesanan Pelanggan Baru', 'New Client Order')}
      subtitle={tx(
        'Catat pesanan servis dari surel atau pelanggan sebelum dibukukan sebagai Pendapatan Jasa.',
        'Record incoming service orders before booking them as Service Revenue.'
      )}
      icon={<Inbox className="h-4 w-4" />}
      tone="sky"
      size="2xl"
      titleId="create-order-modal-title"
      closeAriaLabel={tx('Tutup jendela input pesanan', 'Close order modal')}
      disableBackdropClose={submitting}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {tx('Batal', 'Cancel')}
          </button>
          <button
            type="submit"
            form="create-order-form"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{submitting ? tx('Menyimpan...', 'Saving...') : tx('Simpan Pesanan', 'Save Order')}</span>
          </button>
        </div>
      }
    >
      <form id="create-order-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="modal-order-customer"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Nama / Surel Pelanggan', 'Client Name / Email')}
            </label>
            <input
              id="modal-order-customer"
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
              placeholder={tx('Contoh: Budi Santoso (budi@pcmail.sim)', 'e.g. Alex Mercer (alex@pcmail.sim)')}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="modal-order-date"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Tanggal Pesanan Masuk', 'Order Received Date')}
            </label>
            <input
              id="modal-order-date"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              required
              className={inputClass}
            />
          </div>
        </div>

        {/* Service Category Selector + Quick Add & Delete */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {tx('Kategori Pekerjaan Servis', 'Service Job Category')}
            </span>
            <button
              type="button"
              onClick={() => setShowAddCat((v) => !v)}
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {showAddCat ? tx('Tutup', 'Close') : tx('+ Kategori Baru', '+ New Category')}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {serviceCategories.map((cat) => {
              const active = serviceCategory === cat;
              return (
                <div
                  key={cat}
                  className={`flex items-stretch rounded-lg border transition-colors overflow-hidden ${
                    active
                      ? 'border-sky-500 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setServiceCategory(cat)}
                    className="flex-1 min-w-0 px-3 py-2 text-xs font-semibold text-left overflow-hidden"
                  >
                    <MarqueeText>{cat}</MarqueeText>
                  </button>
                  <button
                    type="button"
                    disabled={serviceCategories.length <= 1}
                    onClick={() => handleDeleteCategory(cat)}
                    aria-label={tx(`Hapus kategori ${cat}`, `Delete category ${cat}`)}
                    title={
                      serviceCategories.length <= 1
                        ? tx('Minimal 1 kategori harus tersisa', 'At least 1 category must remain')
                        : tx(`Hapus kategori ${cat}`, `Delete category ${cat}`)
                    }
                    className="px-2 flex items-center justify-center border-l border-slate-200/80 dark:border-slate-700/70 text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-30 disabled:pointer-events-none shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {catError && <p className="text-xs font-medium text-rose-500">{catError}</p>}

          {showAddCat && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 flex flex-wrap items-end gap-2.5">
              <div className="flex-1 min-w-[200px]">
                <label
                  htmlFor="modal-new-service-category"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Nama Kategori Pekerjaan Baru', 'New Job Category Name')}
                </label>
                <input
                  id="modal-new-service-category"
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder={tx('Contoh: Delidding CPU / Repaste GPU', 'e.g. CPU Delidding / GPU Repaste')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                disabled={catSaving || !newCatName.trim()}
                onClick={handleSaveNewCategory}
                className="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                {catSaving ? tx('Menambahkan...', 'Adding...') : tx('Simpan Kategori', 'Save Category')}
              </button>
            </div>
          )}
        </div>

        {/* Optional Notes */}
        <div>
          <label
            htmlFor="modal-order-notes"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
          >
            {tx('Catatan Tambahan (Opsional)', 'Additional Notes (Optional)')}
          </label>
          <input
            id="modal-order-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={tx('Contoh: Anggaran maksimal $200, target selesai sebelum Jumat', 'e.g. Max budget $200, finish before Friday')}
            className={inputClass}
          />
        </div>

        {/* Deadline with visual quick presets */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="modal-order-deadline"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <CalendarClock className="h-3.5 w-3.5 text-sky-500" />
              <span>{tx('Target Tenggat Waktu (Opsional)', 'Target Deadline (Optional)')}</span>
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {deadlinePresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setDeadlineDate(preset.value)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors ${
                    deadlineDate === preset.value
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              {deadlineDate && (
                <button
                  type="button"
                  onClick={() => setDeadlineDate('')}
                  className="px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-rose-500"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          <input
            id="modal-order-deadline"
            type="date"
            value={deadlineDate}
            onChange={(e) => setDeadlineDate(e.target.value)}
            className={inputClass}
          />
        </div>

        {/* Target Budget & 3DMark */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-3">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {tx(
              'Batas Anggaran & Target Skor Benchmark Pelanggan (Opsional)',
              'Client Maximum Budget & Target Benchmark Score (Optional)'
            )}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="modal-order-max-budget"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                <span>{tx(`Anggaran Maksimal (${sym})`, `Maximum Budget (${sym})`)}</span>
              </label>
              <input
                id="modal-order-max-budget"
                type="number"
                min="0"
                value={maxBudget}
                onChange={(e) => setMaxBudget(e.target.value)}
                placeholder={tx('Contoh: 500', 'e.g. 500')}
                className={`font-num ${inputClass}`}
              />
            </div>
            <div>
              <label
                htmlFor="modal-order-target-3dmark"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                <Gauge className="h-3.5 w-3.5 text-indigo-500" />
                <span>{tx('Target Skor 3DMark', 'Target 3DMark Score')}</span>
              </label>
              <input
                id="modal-order-target-3dmark"
                type="number"
                min="0"
                value={target3dMark}
                onChange={(e) => setTarget3dMark(e.target.value)}
                placeholder={tx('Contoh: 12500', 'e.g. 12500')}
                className={`font-num ${inputClass}`}
              />
            </div>
          </div>
        </div>

        {/* Checklist Tugas PCBS 2 */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <ListChecks className="h-3.5 w-3.5 text-sky-500" />
              <span>{tx('Daftar Tugas PCBS 2', 'PCBS 2 Task Checklist')} ({tasks.length})</span>
            </span>
            <button
              type="button"
              onClick={() => setShowAddPreset((v) => !v)}
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {showAddPreset ? tx('Tutup', 'Close') : tx('+ Pilihan Daftar Tugas', '+ Task Preset')}
            </button>
          </div>
          {serviceTaskPresets.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tx(
                'Belum ada pilihan tugas tersimpan. Klik "+ Pilihan Daftar Tugas" atau tambahkan tugas khusus di bawah.',
                'No saved task presets yet. Click "+ Task Preset" or add a custom task below.'
              )}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {serviceTaskPresets.map((preset) => {
                const selected = tasks.some(
                  (t) => t.label.toLowerCase() === preset.toLowerCase()
                );
                return (
                  <div
                    key={preset}
                    className={`inline-flex items-stretch rounded-md border overflow-hidden transition-colors ${
                      selected
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleTogglePresetTask(preset)}
                      className="px-2.5 py-1 text-[11px] font-semibold"
                    >
                      {selected ? `✓ ${preset}` : `+ ${preset}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteServiceTaskPreset(preset)}
                      aria-label={tx(`Hapus pilihan tugas ${preset}`, `Delete task preset ${preset}`)}
                      title={tx(`Hapus pilihan tugas ${preset}`, `Delete task preset ${preset}`)}
                      className="px-1.5 flex items-center justify-center border-l border-slate-200/80 dark:border-slate-700/70 text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 shrink-0"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {showAddPreset && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 flex flex-wrap items-end gap-2.5">
              <div className="flex-1 min-w-[200px]">
                <label
                  htmlFor="modal-new-task-preset"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Nama Pilihan Tugas Tersimpan Baru', 'New Saved Task Preset Name')}
                </label>
                <input
                  id="modal-new-task-preset"
                  type="text"
                  value={newPresetLabel}
                  onChange={(e) => setNewPresetLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveNewPreset();
                    }
                  }}
                  placeholder={tx('Contoh: Pindai Virus / Flash BIOS', 'e.g. Virus Scan / Flash BIOS')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                disabled={presetSaving || !newPresetLabel.trim()}
                onClick={handleSaveNewPreset}
                className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
              >
                {presetSaving ? tx('Menyimpan...', 'Saving...') : tx('Simpan Pilihan', 'Save Preset')}
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <input
              id="modal-order-custom-task"
              type="text"
              value={customTaskInput}
              onChange={(e) => setCustomTaskInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomTask();
                }
              }}
              placeholder={tx('Tugas khusus lainnya (mis. Periksa PSU / Flash BIOS)...', 'Custom task (e.g. Check PSU / Flash BIOS)...')}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddCustomTask}
              disabled={!customTaskInput.trim()}
              className="px-3 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 disabled:opacity-45 text-sky-700 dark:text-sky-300 text-xs font-semibold whitespace-nowrap"
            >
              {tx('+ Tambah Tugas', '+ Add Task')}
            </button>
          </div>
          {tasks.length > 0 && (
            <ul className="space-y-1 pt-1">
              {tasks.map((task) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs"
                >
                  <MarqueeText className="flex-1 text-slate-800 dark:text-slate-200">
                    {task.label}
                  </MarqueeText>
                  <button
                    type="button"
                    onClick={() => setTasks((prev) => prev.filter((t) => t.id !== task.id))}
                    aria-label={tx(`Hapus tugas ${task.label}`, `Remove task ${task.label}`)}
                    className="p-1 rounded text-rose-500 hover:bg-rose-500/10 shrink-0"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Optional Initial Component Needs */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B111D] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {tx('Kebutuhan Komponen Pesanan Ini (Opsional)', 'Required Components for This Order (Optional)')}
            </span>
            <button
              type="button"
              onClick={() =>
                setInitialNeeds((prev) => [
                  ...prev,
                  {
                    rowId: (prev[prev.length - 1]?.rowId ?? 0) + 1,
                    category: PART_CATEGORIES[0],
                    partName: '',
                    qty: '1',
                  },
                ])
              }
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              {tx('+ Tambah Kebutuhan Komponen', '+ Add Component Need')}
            </button>
          </div>

          {initialNeeds.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tx(
                'Belum ada komponen ditambahkan. Anda tetap dapat menambahkan kebutuhan komponen nanti dari menu Kebutuhan Komponen.',
                'No components added yet. You can add component needs later from the Component Needs menu.'
              )}
            </p>
          ) : (
            <div className="space-y-2">
              {initialNeeds.map((row, idx) => {
                const matched = row.partName.trim() ? findMatchedPart(row.partName) : undefined;
                return (
                  <div key={row.rowId} className="space-y-1">
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-12 sm:col-span-3">
                        <select
                          value={row.category}
                          onChange={(e) =>
                            setInitialNeeds((prev) =>
                              prev.map((r) =>
                                r.rowId === row.rowId ? { ...r, category: e.target.value } : r
                              )
                            )
                          }
                          aria-label={tx(`Kategori komponen pesanan ${idx + 1}`, `Order part category ${idx + 1}`)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                        >
                          {PART_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-8 sm:col-span-6">
                        <SearchablePartNameSelect
                          parts={state.parts}
                          value={row.partName}
                          preferredCategory={row.category}
                          allowClear
                          compact
                          onChange={(val, m) => {
                            const matchedPart = m || findMatchedPart(val);
                            setInitialNeeds((prev) =>
                              prev.map((r) =>
                                r.rowId === row.rowId
                                  ? {
                                      ...r,
                                      partName: val,
                                      category: matchedPart?.category || r.category,
                                    }
                                  : r
                              )
                            );
                          }}
                          currencySymbol={state.settings.currencySymbol}
                          placeholder={tx('Cari / pilih nama komponen...', 'Search / select part name...')}
                          ariaLabel={tx(`Nama komponen pesanan ${idx + 1}`, `Order part name ${idx + 1}`)}
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-2">
                        <input
                          type="number"
                          min="1"
                          value={row.qty}
                          onChange={(e) =>
                            setInitialNeeds((prev) =>
                              prev.map((r) =>
                                r.rowId === row.rowId ? { ...r, qty: e.target.value } : r
                              )
                            )
                          }
                          aria-label={tx(`Jumlah komponen pesanan ${idx + 1}`, `Order part qty ${idx + 1}`)}
                          className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setInitialNeeds((prev) => prev.filter((r) => r.rowId !== row.rowId))
                          }
                          aria-label={tx(`Hapus komponen pesanan ${idx + 1}`, `Remove order part ${idx + 1}`)}
                          className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {row.partName.trim() && (
                      <p className="text-[11px] font-num text-slate-500 dark:text-slate-400 pl-1">
                        {matched
                          ? matched.stock >= (Number(row.qty) || 1)
                            ? tx(
                                `Stok tersedia di gudang: ${matched.stock} unit`,
                                `Available in stock: ${matched.stock} units`
                              )
                            : tx(
                                `Stok gudang: ${matched.stock} unit (perlu pengadaan di Kebutuhan Komponen)`,
                                `Warehouse stock: ${matched.stock} units (purchase required)`
                              )
                          : tx(
                              'Belum terdaftar di Master Komponen (akan masuk ke Kebutuhan Komponen)',
                              'Not in Parts Catalog yet (will be added to Component Needs)'
                            )}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {(parsedMaxBudget != null || estimatedNeedsCost > 0) && (
            <div className="rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-[#111827] px-3 py-2.5 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  {tx('Estimasi Biaya Komponen:', 'Estimated Component Cost:')}{' '}
                  <strong className="font-num text-slate-900 dark:text-slate-100">
                    {formatMoney(estimatedNeedsCost, sym)}
                  </strong>
                </span>
                {parsedMaxBudget != null && (
                  <span
                    className={`font-num font-semibold ${
                      estimatedNeedsCost > parsedMaxBudget
                        ? 'text-rose-600 dark:text-rose-400'
                        : estimatedNeedsCost / parsedMaxBudget >= 0.85
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {estimatedNeedsCost > parsedMaxBudget
                      ? tx(
                          `Melebihi anggaran ${formatMoney(estimatedNeedsCost - parsedMaxBudget, sym)}!`,
                          `Over budget by ${formatMoney(estimatedNeedsCost - parsedMaxBudget, sym)}!`
                        )
                      : tx(
                          `Sisa anggaran ${formatMoney(parsedMaxBudget - estimatedNeedsCost, sym)}`,
                          `Remaining budget ${formatMoney(parsedMaxBudget - estimatedNeedsCost, sym)}`
                        )}
                  </span>
                )}
              </div>
              {parsedMaxBudget != null && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <AnimatedBar
                    percent={Math.min(100, Math.round((estimatedNeedsCost / parsedMaxBudget) * 100))}
                    barClassName={
                      estimatedNeedsCost > parsedMaxBudget
                        ? 'bg-rose-500'
                        : estimatedNeedsCost / parsedMaxBudget >= 0.85
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
          <Truck className="h-3.5 w-3.5 shrink-0" />
          <span>
            {tx(
              'Unit PC pelanggan memerlukan pengiriman 1 hari kerja (siap dikerjakan pada',
              'Client PC requires 1 business day transit (ready for service on'
            )}{' '}
            <strong className="font-num">{formatDate(nextOpenDay, true)}</strong>).
          </span>
        </div>

        <ValidationErrorBanner error={formError} />
      </form>
    </Modal>
  );
}
