import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { sortAndFilterNotes } from '../../lib/accounting.ts';
import { DEFAULT_START_DATE_ISO } from '../../lib/constants.ts';
import { getNoteCategoryLabelLocalized } from '../../lib/i18n.ts';
import type {
  WorkshopNoteCategory,
  WorkshopNoteRecord,
  WorkshopState,
} from '../../lib/seedData.ts';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { useLanguage } from '../LanguageContext.tsx';
import { Modal } from '../Modal.tsx';
import {
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  IOS_SPRING,
  SegmentedTabs,
  SurfaceCard,
  ValidationErrorBanner,
} from '../MotionPrimitives.tsx';

interface NotesViewProps {
  state: WorkshopState;
  onAddNote: (input: {
    date: string;
    title: string;
    content: string;
    category?: WorkshopNoteCategory;
    isPinned?: boolean;
  }) => Promise<void>;
  onUpdateNote: (
    noteId: number,
    patch: {
      title?: string;
      content?: string;
      category?: WorkshopNoteCategory;
      isPinned?: boolean;
      isDone?: boolean;
      date?: string;
    }
  ) => Promise<void>;
  onDeleteNote: (noteId: number) => Promise<void>;
}

const NOTE_CATEGORIES: WorkshopNoteCategory[] = [
  'umum',
  'servis',
  'rakit',
  'belanja',
  'keuangan',
];

const CATEGORY_STYLE_MAP: Record<
  WorkshopNoteCategory,
  { tint: string; badge: string }
> = {
  umum: {
    tint: '',
    badge: 'bg-slate-200/75 dark:bg-slate-800 text-slate-700 dark:text-slate-200',
  },
  servis: {
    tint: 'surface-tint-sky',
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  rakit: {
    tint: 'surface-tint-indigo',
    badge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  },
  belanja: {
    tint: 'surface-tint-amber',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  keuangan: {
    tint: 'surface-tint-emerald',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
};

export function NotesView({
  state,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: NotesViewProps) {
  const { lang, tx, formatDate } = useLanguage();
  const prefersReduced = useReducedMotion();
  const activeDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const notes = state.notes || [];

  // Composer state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<WorkshopNoteCategory>('umum');
  const [date, setDate] = useState(activeDate);
  const [isPinned, setIsPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState<WorkshopNoteCategory | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'done'>('all');

  // Edit & Delete modals
  const [editingNote, setEditingNote] = useState<WorkshopNoteRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<WorkshopNoteCategory>('umum');
  const [editDate, setEditDate] = useState(activeDate);
  const [editPinned, setEditPinned] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingNote, setDeletingNote] = useState<WorkshopNoteRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<number | null>(null);

  const activeNotesCount = useMemo(() => notes.filter((n) => !n.isDone).length, [notes]);
  const pinnedActiveCount = useMemo(
    () => notes.filter((n) => !n.isDone && n.isPinned).length,
    [notes]
  );
  const doneNotesCount = useMemo(() => notes.filter((n) => n.isDone).length, [notes]);

  const filteredNotes = useMemo(
    () =>
      sortAndFilterNotes(notes, {
        search,
        category: filterCategory,
        status: filterStatus,
      }),
    [notes, search, filterCategory, filterStatus]
  );

  const pinnedActiveList = useMemo(
    () => filteredNotes.filter((n) => n.isPinned && !n.isDone),
    [filteredNotes]
  );
  const regularList = useMemo(
    () => filteredNotes.filter((n) => !(n.isPinned && !n.isDone)),
    [filteredNotes]
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim() && !content.trim()) {
      setFormError(tx('Tulis judul atau isi catatan terlebih dahulu.', 'Please enter a note title or content first.'));
      return;
    }
    setSubmitting(true);
    try {
      await onAddNote({
        date: date || activeDate,
        title: title.trim(),
        content: content.trim(),
        category,
        isPinned,
      });
      setTitle('');
      setContent('');
      setIsPinned(false);
      setDate(activeDate);
    } catch (err: any) {
      setFormError(err?.message || tx('Gagal menyimpan catatan.', 'Failed to save note.'));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (note: WorkshopNoteRecord) => {
    setEditingNote(note);
    setEditTitle(note.title);
    setEditContent(note.content);
    setEditCategory(note.category);
    setEditDate(note.date);
    setEditPinned(note.isPinned);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingNote) return;
    if (!editTitle.trim() && !editContent.trim()) return;
    setSavingEdit(true);
    try {
      await onUpdateNote(editingNote.id, {
        title: editTitle.trim(),
        content: editContent.trim(),
        category: editCategory,
        date: editDate || activeDate,
        isPinned: editPinned,
      });
      setEditingNote(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTogglePin = async (note: WorkshopNoteRecord) => {
    setRowBusyId(note.id);
    try {
      await onUpdateNote(note.id, { isPinned: !note.isPinned });
    } finally {
      setRowBusyId(null);
    }
  };

  const handleToggleDone = async (note: WorkshopNoteRecord) => {
    setRowBusyId(note.id);
    try {
      await onUpdateNote(note.id, { isDone: !note.isDone });
    } finally {
      setRowBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingNote) return;
    setDeletingBusy(true);
    try {
      await onDeleteNote(deletingNote.id);
      setDeletingNote(null);
    } finally {
      setDeletingBusy(false);
    }
  };

  const renderNoteCard = (note: WorkshopNoteRecord) => {
    const busy = rowBusyId === note.id;
    const catLabel = getNoteCategoryLabelLocalized(note.category || 'umum', lang);
    const style = CATEGORY_STYLE_MAP[note.category || 'umum'] || CATEGORY_STYLE_MAP.umum;
    return (
      <motion.div
        role="article"
        key={note.id}
        layoutId={prefersReduced ? undefined : `note-card-${note.id}`}
        layout={!prefersReduced}
        initial={prefersReduced ? false : { opacity: 0, y: 10, scale: 0.985 }}
        animate={{
          opacity: note.isDone ? 0.78 : 1,
          y: 0,
          scale: 1,
          transition: { duration: 0.22, ease: IOS_EASE },
        }}
        exit={prefersReduced ? undefined : { opacity: 0, scale: 0.96, y: -6 }}
        whileHover={prefersReduced ? undefined : { y: -2, scale: 1.015, transition: IOS_SNAPPY_SPRING }}
        transition={{ ...IOS_SNAPPY_SPRING, layout: IOS_SPRING }}
        className={`surface-card surface-card-interactive rounded-2xl p-5 ${
          note.isDone
            ? 'bg-slate-50/80 dark:bg-[#0D1422]/80'
            : `${style.tint} ${note.isPinned ? 'border-amber-500/45' : ''}`
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ${style.badge}`}>
              {catLabel}
            </span>
            <span className="font-num text-slate-500 dark:text-slate-400">
              {formatDate(note.date, true)}
            </span>
            {note.isPinned && !note.isDone && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                <Pin className="h-3 w-3" />
                <span>{tx('Disematkan', 'Pinned')}</span>
              </span>
            )}
            {note.isDone && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                <span>{tx('Selesai', 'Completed')}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleTogglePin(note)}
              aria-label={
                note.isPinned
                  ? tx(`Lepas pin ${note.title}`, `Unpin ${note.title}`)
                  : tx(`Sematkan ${note.title}`, `Pin ${note.title}`)
              }
              title={note.isPinned ? tx('Lepas sematan', 'Unpin note') : tx('Sematkan catatan di atas', 'Pin note to top')}
              className={`p-1.5 rounded-lg text-xs transition-colors disabled:opacity-50 ${
                note.isPinned
                  ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {note.isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleToggleDone(note)}
              aria-label={
                note.isDone
                  ? tx(`Buka kembali ${note.title}`, `Reopen ${note.title}`)
                  : tx(`Tandai selesai ${note.title}`, `Mark complete ${note.title}`)
              }
              title={note.isDone ? tx('Tandai masih aktif', 'Mark as active') : tx('Tandai selesai', 'Mark as completed')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                note.isDone
                  ? 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20'
              }`}
            >
              {note.isDone ? (
                <>
                  <RotateCcw className="h-3 w-3" />
                  <span>{tx('Aktifkan', 'Reopen')}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{tx('Selesai', 'Complete')}</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => openEditModal(note)}
              aria-label={tx(`Edit catatan ${note.title}`, `Edit note ${note.title}`)}
              title={tx('Edit catatan', 'Edit note')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-slate-100 dark:hover:text-sky-400 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeletingNote(note)}
              aria-label={tx(`Hapus catatan ${note.title}`, `Delete note ${note.title}`)}
              title={tx('Hapus catatan', 'Delete note')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <h4
          className={`mt-2.5 text-base font-bold tracking-tight ${
            note.isDone
              ? 'line-through text-slate-500 dark:text-slate-400'
              : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {note.title}
        </h4>

        {note.content && note.content !== note.title && (
          <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line text-slate-600 dark:text-slate-300">
            {note.content}
          </p>
        )}
      </motion.div>
    );
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            {tx('Catatan Bengkel', 'Workshop Notes')}
          </h2>
          <p className="mt-1 text-sm sm:text-base text-slate-500 dark:text-slate-400">
            {tx(
              'Tulis pengingat pelanggan, catatan belanja stok part, atau daftar tugas harian.',
              'Record client reminders, component procurement notes, or daily workshop checklists.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-1.5 text-slate-600 dark:text-slate-300">
            <span>{tx('Aktif:', 'Active:')}</span>
            <strong className="font-num font-bold text-slate-900 dark:text-slate-100">
              {activeNotesCount}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-amber-700 dark:text-amber-300">
            <span>{tx('Disematkan:', 'Pinned:')}</span>
            <strong className="font-num font-bold">{pinnedActiveCount}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-emerald-700 dark:text-emerald-300">
            <span>{tx('Selesai:', 'Completed:')}</span>
            <strong className="font-num font-bold">{doneNotesCount}</strong>
          </span>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Composer */}
        <SurfaceCard
          role="region"
          ariaLabel={tx('Tulis Catatan Baru', 'Compose New Note')}
          className="surface-card surface-tint-sky lg:col-span-4 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm shadow-sky-500/20 shrink-0">
              <StickyNote className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tx('Tulis Catatan Baru', 'Write New Note')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tx('Muncul di rekap harian jika masih aktif.', 'Appears in the daily recap while active.')}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="note-title-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {tx('Judul Catatan', 'Note Title')}
              </label>
              <input
                id="note-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tx('Mis. Restock RTX 4060 Ti atau tagih invoice', 'e.g. Restock RTX 4060 Ti or follow up invoice')}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {tx('Kategori', 'Category')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {NOTE_CATEGORIES.map((cat) => {
                    const selected = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          selected
                            ? 'bg-sky-600 text-white'
                            : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111D] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {getNoteCategoryLabelLocalized(cat, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="note-date-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {tx('Tanggal Catatan', 'Note Date')}
                </label>
                <input
                  id="note-date-input"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="note-content-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {tx('Isi Catatan', 'Note Content')}
              </label>
              <textarea
                id="note-content-input"
                rows={4}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={tx(
                  'Detail pekerjaan, nama pelanggan, atau komponen yang perlu dipantau...',
                  'Job details, client name, or components to monitor...'
                )}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-y"
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>{tx('Sematkan catatan di bagian atas (Pin)', 'Pin note to top')}</span>
            </label>

            <ValidationErrorBanner error={formError} />

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-sky-500/25 transition-all active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              <span>
                {submitting ? tx('Menyimpan...', 'Saving...') : tx('Simpan Catatan', 'Save Note')}
              </span>
            </button>
          </form>
        </SurfaceCard>

        {/* Right Notes Feed */}
        <section className="lg:col-span-8 space-y-4">
          {/* Filter Bar */}
          <SurfaceCard className="surface-card rounded-2xl p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tx('Cari judul atau isi catatan...', 'Search note title or content...')}
                  aria-label={tx('Cari catatan', 'Search notes')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111D] pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                />
              </div>

              <SegmentedTabs
                layoutId="notes-status-tabs"
                value={filterStatus}
                onChange={setFilterStatus}
                options={[
                  { id: 'all', label: tx('Semua', 'All') },
                  { id: 'active', label: tx('Aktif', 'Active') },
                  { id: 'done', label: tx('Selesai', 'Completed') },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFilterCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  filterCategory === 'all'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tx('Semua Kategori', 'All Categories')}
              </button>
              {NOTE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    filterCategory === cat
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {getNoteCategoryLabelLocalized(cat, lang)}
                </button>
              ))}
            </div>
          </SurfaceCard>

          {/* Notes List */}
          {filteredNotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] p-10 text-center space-y-2">
              <StickyNote className="h-8 w-8 mx-auto text-slate-400 dark:text-slate-500" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {notes.length === 0
                  ? tx('Belum ada catatan tersimpan.', 'No notes saved yet.')
                  : tx('Tidak ada catatan yang cocok dengan filter.', 'No notes match the current filter.')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {notes.length === 0
                  ? tx(
                      'Gunakan formulir di sebelah kiri untuk menulis memo, pengingat pelanggan, atau rencana pengadaan.',
                      'Use the form on the left to write memos, client reminders, or procurement plans.'
                    )
                  : tx(
                      'Ubah kata kunci pencarian atau pilih filter kategori lainnya.',
                      'Try adjusting your search keywords or selecting another category filter.'
                    )}
              </p>
            </div>
          ) : (
            <LayoutGroup id="notes-board">
              <div className="space-y-5">
                {pinnedActiveList.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <Pin className="h-3.5 w-3.5" />
                      <span>
                        {tx(
                          `Catatan Disematkan (${pinnedActiveList.length})`,
                          `Pinned Notes (${pinnedActiveList.length})`
                        )}
                      </span>
                    </p>
                    <motion.div layout className="space-y-3">
                      <AnimatePresence initial={false}>{pinnedActiveList.map(renderNoteCard)}</AnimatePresence>
                    </motion.div>
                  </div>
                )}

                {regularList.length > 0 && (
                  <div className="space-y-2.5">
                    {pinnedActiveList.length > 0 && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {tx(
                          `Catatan Lainnya (${regularList.length})`,
                          `Other Notes (${regularList.length})`
                        )}
                      </p>
                    )}
                    <motion.div layout className="space-y-3">
                      <AnimatePresence initial={false}>{regularList.map(renderNoteCard)}</AnimatePresence>
                    </motion.div>
                  </div>
                )}
              </div>
            </LayoutGroup>
          )}
        </section>
      </div>

      {/* Edit Modal */}
      <Modal
        open={Boolean(editingNote)}
        onClose={() => !savingEdit && setEditingNote(null)}
        title={tx('Edit Catatan', 'Edit Note')}
        subtitle={
          editingNote
            ? tx(
                `Dibuat tanggal ${formatDate(editingNote.date, true)}`,
                `Created on ${formatDate(editingNote.date, true)}`
              )
            : undefined
        }
        icon={<Pencil className="h-4 w-4" />}
        tone="sky"
        size="lg"
        titleId="edit-note-modal-title"
        closeAriaLabel={tx('Tutup edit catatan', 'Close edit note dialog')}
        disableBackdropClose={savingEdit}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div>
            <label
              htmlFor="edit-note-title"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              {tx('Judul Catatan', 'Note Title')}
            </label>
            <input
              id="edit-note-title"
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-note-category"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {tx('Kategori', 'Category')}
              </label>
              <select
                id="edit-note-category"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value as WorkshopNoteCategory)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                {NOTE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {getNoteCategoryLabelLocalized(cat, lang)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="edit-note-date"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {tx('Tanggal', 'Date')}
              </label>
              <input
                id="edit-note-date"
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-note-content"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              {tx('Isi Catatan', 'Note Content')}
            </label>
            <textarea
              id="edit-note-content"
              rows={4}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={editPinned}
              onChange={(e) => setEditPinned(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600"
            />
            <span>{tx('Sematkan catatan di bagian atas', 'Pin note to top')}</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditingNote(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {tx('Batal', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={savingEdit || (!editTitle.trim() && !editContent.trim())}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {savingEdit ? tx('Menyimpan...', 'Saving...') : tx('Simpan Perubahan', 'Save Changes')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingNote)}
        title={tx('Hapus Catatan', 'Delete Note')}
        message={tx(
          `Hapus catatan "${deletingNote?.title || ''}" secara permanen?`,
          `Permanently delete note "${deletingNote?.title || ''}"?`
        )}
        confirmLabel={tx('Ya, Hapus', 'Yes, Delete')}
        busy={deletingBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deletingBusy && setDeletingNote(null)}
      />
    </div>
  );
}
