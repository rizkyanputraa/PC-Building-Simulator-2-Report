import { Fragment, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Cpu,
  PackageCheck,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { PartRecord } from '../../lib/accounting.ts';
import { PART_CATEGORIES } from '../../lib/constants.ts';
import type { WorkshopState } from '../../lib/seedData.ts';
import { getCategoryVisual } from '../../lib/visualTheme.ts';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  AnimatedNumber,
  IOS_EASE,
  StaggerCard,
  SurfaceCard,
  ValidationErrorBanner,
} from '../MotionPrimitives.tsx';
import { SearchablePartNameSelect } from '../SearchablePartSelect.tsx';
import { SimilarPartWarning } from '../SimilarPartWarning.tsx';

interface MasterPartsViewProps {
  state: WorkshopState;
  onUpsertPart: (input: {
    id?: number;
    name: string;
    category: string;
    buyPrice: number;
  }) => Promise<void>;
}

export function MasterPartsView({ state, onUpsertPart }: MasterPartsViewProps) {
  const { tx, formatMoney, formatNum } = useLanguage();
  const sym = state.settings.currencySymbol;
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PartRecord | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(PART_CATEGORIES[0]);
  const [buyPrice, setBuyPrice] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [expandedPartId, setExpandedPartId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.parts.filter((p) => {
      if (catFilter !== 'ALL' && p.category !== catFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [state.parts, search, catFilter]);

  const totalInventoryValue = useMemo(
    () => state.parts.reduce((sum, p) => sum + p.stock * p.buyPrice, 0),
    [state.parts]
  );

  const emptyPartsCount = useMemo(
    () => state.parts.filter((p) => p.stock === 0).length,
    [state.parts]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCategory(PART_CATEGORIES[0]);
    setBuyPrice('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: PartRecord) => {
    setEditing(p);
    setName(p.name);
    setCategory(p.category);
    setBuyPrice(String(p.buyPrice));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError(
        tx(
          'Pilih atau masukkan nama komponen terlebih dahulu.',
          'Please select or enter a part name first.'
        )
      );
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await onUpsertPart({
        id: editing?.id,
        name: name.trim(),
        category,
        buyPrice: Math.max(0, Number(buyPrice) || 0),
      });
      setModalOpen(false);
    } catch (err: any) {
      setFormError(
        err?.message ||
          tx('Gagal menyimpan data Master Komponen.', 'Failed to save master part entry.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Master Komponen & Harga Beli', 'Parts Catalog & Purchase Pricing')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Daftar referensi komponen, kategori, dan harga beli master. Perubahan harga beli otomatis menilai ulang stok ke Selisih Persediaan.',
              'Reference catalog of parts, categories, and master unit costs. Price updates automatically revalue existing stock to Inventory Variance.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shadow-sm shadow-sky-500/25 transition-all active:scale-95"
        >
          <Plus className="h-4 w-4" />
          <span>{tx('Tambah Master Komponen', 'Add Master Part')}</span>
        </button>
      </div>

      {/* 3-Stat Colorful Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StaggerCard
          index={0}
          className="surface-card surface-tint-sky surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div>
            <p className="text-xs sm:text-sm font-semibold text-sky-700 dark:text-sky-300">
              {tx('Total Jenis Master Komponen', 'Total Catalog Part Types')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100">
              <AnimatedNumber
                value={state.parts.length}
                formatter={(v) => `${formatNum(v)} ${tx('jenis', 'types')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-sky-500/25">
            <Cpu className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard
          index={1}
          className="surface-card surface-tint-emerald surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div>
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              {tx('Total Nilai Stok', 'Total Stock Valuation')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
              <AnimatedNumber
                value={totalInventoryValue}
                formatter={(v) => formatMoney(v, sym)}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/25">
            <PackageCheck className="h-6 w-6" />
          </span>
        </StaggerCard>

        <StaggerCard
          index={2}
          className="surface-card surface-tint-amber surface-card-interactive rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div>
            <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
              {tx('Komponen Stok Habis', 'Out-of-Stock Parts')}
            </p>
            <p className="font-num mt-1.5 text-2xl sm:text-3xl font-extrabold text-amber-600 dark:text-amber-400">
              <AnimatedNumber
                value={emptyPartsCount}
                formatter={(v) => `${formatNum(v)} ${tx('komponen', 'parts')}`}
              />
            </p>
          </div>
          <span className="h-12 w-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-sm shadow-amber-500/25">
            <AlertCircle className="h-6 w-6" />
          </span>
        </StaggerCard>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx('Cari nama komponen di Master...', 'Search part name in catalog...')}
            aria-label={tx('Cari Master Komponen', 'Search Master Parts')}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] pl-10 pr-3.5 py-2.5 text-sm"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label={tx('Filter kategori Master Komponen', 'Filter Master Parts category')}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2.5 text-sm font-medium"
        >
          <option value="ALL">{tx('Semua Kategori', 'All Categories')}</option>
          {PART_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <SurfaceCard className="surface-card rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/90 dark:bg-[#0B111D]">
                <th className="py-3.5 px-4">{tx('Nama Komponen', 'Part Name')}</th>
                <th className="py-3.5 px-4">{tx('Kategori', 'Category')}</th>
                <th className="py-3.5 px-4 text-right">{tx('Harga Beli Tersimpan', 'Saved Unit Cost')}</th>
                <th className="py-3.5 px-4 text-right">{tx('Stok', 'Stock')}</th>
                <th className="py-3.5 px-4 text-right">{tx('Nilai Persediaan', 'Inventory Value')}</th>
                <th className="py-3.5 px-4 text-right">{tx('Aksi', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {tx('Belum ada Master Komponen yang sesuai.', 'No matching master parts found.')}
                  </td>
                </tr>
              ) : (
                <AnimatePresence initial={false}>
                  {filtered.map((p) => {
                    const isExpanded = expandedPartId === p.id;
                    const stockValue = p.stock * p.buyPrice;
                    const catVis = getCategoryVisual(p.category);
                    return (
                      <Fragment key={p.id}>
                        <motion.tr
                          layout="position"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          transition={{ duration: 0.16, ease: IOS_EASE }}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('button, a, input, select')) {
                              return;
                            }
                            setExpandedPartId((curr) => (curr === p.id ? null : p.id));
                          }}
                          className={`cursor-pointer transition-colors ${
                            isExpanded
                              ? 'bg-sky-500/8 hover:bg-sky-500/12'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-label={
                                  isExpanded
                                    ? tx(`Tutup detail komponen ${p.name}`, `Collapse details for ${p.name}`)
                                    : tx(`Buka detail komponen ${p.name}`, `Expand details for ${p.name}`)
                                }
                                onClick={() =>
                                  setExpandedPartId((curr) => (curr === p.id ? null : p.id))
                                }
                                className="p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                              >
                                <motion.span
                                  animate={{ rotate: isExpanded ? 90 : 0 }}
                                  transition={{ duration: 0.16, ease: IOS_EASE }}
                                  className="inline-flex"
                                >
                                  <ChevronRight className="h-4 w-4" />
                                </motion.span>
                              </button>
                              <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${catVis.dotClass}`} />
                              <span>{p.name}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            <span className={`inline-flex items-center px-2.5 py-1 rounded-full font-semibold ${catVis.badgeClass}`}>
                              {p.category}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-num font-semibold text-slate-900 dark:text-slate-100">
                            {formatMoney(p.buyPrice, sym)}
                          </td>
                          <td
                            className={`py-3.5 px-4 text-right font-num font-semibold ${
                              p.stock === 0 ? 'text-rose-600 dark:text-rose-400' : ''
                            }`}
                          >
                            {p.stock === 0 ? tx('0 (Habis)', '0 (Empty)') : formatNum(p.stock)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-num font-semibold text-sky-600 dark:text-sky-400">
                            {formatMoney(stockValue, sym)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              aria-label={tx(`Edit Master Komponen ${p.name}`, `Edit Master Part ${p.name}`)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
                            >
                              <Pencil className="h-3.5 w-3.5 text-sky-500" />
                              <span>{tx('Edit Komponen', 'Edit Part')}</span>
                            </button>
                          </td>
                        </motion.tr>
                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.tr
                              key={`${p.id}-detail`}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.14 }}
                              className="bg-slate-50/75 dark:bg-[#0B111D]/85"
                            >
                              <td colSpan={6} className="p-0">
                                <motion.div
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{ duration: 0.2, ease: IOS_EASE }}
                                  className="overflow-hidden"
                                >
                                  <div className="px-6 py-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs border-t border-slate-200/70 dark:border-slate-800/70">
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Status Ketersediaan', 'Availability Status')}
                                      </p>
                                      <p
                                        className={`mt-0.5 font-semibold ${
                                          p.stock > 0
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                      >
                                        {p.stock > 0
                                          ? tx(
                                              `Tersedia (${formatNum(p.stock)} unit di gudang)`,
                                              `In Stock (${formatNum(p.stock)} units on hand)`
                                            )
                                          : tx('Stok Habis (Perlu Pengadaan Ulang)', 'Out of Stock (Restock Required)')}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Harga Beli Acuan', 'Reference Unit Cost')}
                                      </p>
                                      <p className="mt-0.5 font-num font-semibold text-slate-800 dark:text-slate-200">
                                        {formatMoney(p.buyPrice, sym)} / {tx('unit', 'unit')}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Total Valuasi Stok', 'Total Stock Valuation')}
                                      </p>
                                      <p className="mt-0.5 font-num font-semibold text-sky-600 dark:text-sky-400">
                                        {formatMoney(stockValue, sym)}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                                        {tx('Info Sinkronisasi Master', 'Catalog Sync Note')}
                                      </p>
                                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                                        {p.stock > 0
                                          ? tx(
                                              'Perubahan harga beli otomatis menilai ulang selisih stok.',
                                              'Unit cost updates automatically revalue inventory variance.'
                                            )
                                          : tx(
                                              'Perbarui harga beli kapan saja sebagai acuan pengadaan berikutnya.',
                                              'Update unit cost anytime as a baseline for future purchases.'
                                            )}
                                      </p>
                                    </div>
                                  </div>
                                </motion.div>
                              </td>
                            </motion.tr>
                          )}
                        </AnimatePresence>
                      </Fragment>
                    );
                  })}
                </AnimatePresence>
              )}
            </tbody>
          </table>
        </div>
      </SurfaceCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? tx('Edit Master Komponen', 'Edit Master Part')
            : tx('Tambah Master Komponen', 'Add Master Part')
        }
        subtitle={
          editing
            ? tx(
                'Perbarui nama, kategori, atau harga beli Master Komponen. Perubahan nama tersinkronisasi secara otomatis.',
                'Update part name, category, or master unit cost. Renames sync automatically across records.'
              )
            : tx(
                'Tambahkan referensi komponen baru ke katalog Master Komponen.',
                'Add a new component reference to the Master Parts catalog.'
              )
        }
        icon={<Cpu className="h-4 w-4" />}
        tone="sky"
        size="md"
        titleId="master-part-modal-title"
        closeAriaLabel={tx('Tutup modal master komponen', 'Close master part dialog')}
        disableBackdropClose={submitting}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="mp-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Nama Komponen', 'Part Name')}
            </label>
            {editing ? (
              <input
                id="mp-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormError(null);
                }}
                required
                placeholder={tx('Masukkan nama komponen...', 'Enter part name...')}
                aria-label={tx('Nama Komponen', 'Part Name')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            ) : (
              <SearchablePartNameSelect
                id="mp-name"
                parts={state.parts}
                value={name}
                preferredCategory={category}
                onChange={(val, matched) => {
                  setName(val);
                  setFormError(null);
                  if (matched) {
                    setCategory(matched.category);
                    setBuyPrice(String(matched.buyPrice));
                  }
                }}
                currencySymbol={sym}
                placeholder={tx('Pilih atau cari nama komponen...', 'Select or search part name...')}
                ariaLabel={tx('Nama Komponen', 'Part Name')}
              />
            )}
            <div className="mt-2">
              <SimilarPartWarning
                parts={state.parts}
                candidateName={name}
                excludePartId={editing?.id ?? null}
                currencySymbol={sym}
                onUseExistingPart={(part) => {
                  setName(part.name);
                  setCategory(part.category);
                  if (!editing) {
                    setBuyPrice(String(part.buyPrice));
                  }
                  setFormError(null);
                }}
              />
            </div>
          </div>
          <div>
            <label
              htmlFor="mp-cat"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Kategori', 'Category')}
            </label>
            <select
              id="mp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
            >
              {PART_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="mp-price"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx(`Harga Beli Master (${sym})`, `Master Unit Cost (${sym})`)}
            </label>
            <input
              id="mp-price"
              type="number"
              min="0"
              value={buyPrice}
              onChange={(e) => setBuyPrice(e.target.value)}
              required
              className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm"
            />
            {editing && editing.stock > 0 && Number(buyPrice) !== editing.buyPrice && (
              <div className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5 text-xs text-amber-700 dark:text-amber-300">
                {tx('Terdapat stok sebesar', 'Current stock on hand:')}{' '}
                <span className="font-num font-semibold">{editing.stock} unit</span>:{' '}
                {tx(
                  'perubahan harga akan dinilai ulang ke Selisih Persediaan sebesar',
                  'unit cost adjustment will revalue Inventory Variance by'
                )}{' '}
                <span className="font-num font-semibold">
                  {formatMoney(
                    editing.stock * ((Number(buyPrice) || 0) - editing.buyPrice),
                    sym
                  )}
                </span>
                .
              </div>
            )}
          </div>
          <ValidationErrorBanner error={formError} />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              {tx('Batal', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {submitting ? tx('Menyimpan...', 'Saving...') : tx('Simpan', 'Save')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
