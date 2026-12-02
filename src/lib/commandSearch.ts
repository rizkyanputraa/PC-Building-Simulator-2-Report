import type { NavTab } from '../components/Sidebar.tsx';
import { formatCurrencyLocalized, type AppLanguage } from './i18n.ts';
import { buildCustomerDirectory } from './journalAndClients.ts';
import type { WorkshopState } from './seedData.ts';

export type CommandPaletteGroup =
  | 'Aksi Cepat'
  | 'Navigasi'
  | 'Pelanggan'
  | 'Order Pelanggan'
  | 'Persediaan Part'
  | 'Transaksi'
  | 'Catatan';

export type CommandPaletteActionId =
  | 'new_order'
  | 'new_tx'
  | 'open_cart'
  | 'advance_day'
  | 'undo'
  | 'export_backup'
  | 'print_report'
  | 'toggle_theme'
  | 'toggle_sound'
  | 'toggle_language';

export interface CommandPaletteItem {
  id: string;
  group: CommandPaletteGroup;
  title: string;
  subtitle: string;
  badge?: string;
  shortcut?: string;
  disabled?: boolean;
  keywords: string[];
  kind: 'nav' | 'reports_section' | 'action' | 'order' | 'part' | 'transaction' | 'note';
  targetTab?: NavTab;
  reportsSection?: 'statements' | 'comparison' | 'ratios' | 'cashflow';
  actionId?: CommandPaletteActionId;
}

export interface CommandPaletteSearchInput {
  query: string;
  state: WorkshopState;
  canUndo: boolean;
  lastUndoLabel: string | null;
  isDark: boolean;
  soundEnabled: boolean;
  lang?: AppLanguage;
}

export function getCommandGroupLabel(
  group: CommandPaletteGroup,
  lang: AppLanguage = 'id'
): string {
  if (lang === 'id') {
    const idFormal: Record<CommandPaletteGroup, string> = {
      'Aksi Cepat': 'Aksi Cepat',
      Navigasi: 'Navigasi',
      Pelanggan: 'Direktori Pelanggan',
      'Order Pelanggan': 'Pesanan Pelanggan',
      'Persediaan Part': 'Persediaan Komponen',
      Transaksi: 'Transaksi',
      Catatan: 'Catatan',
    };
    return idFormal[group];
  }
  const enMap: Record<CommandPaletteGroup, string> = {
    'Aksi Cepat': 'Quick Actions',
    Navigasi: 'Navigation',
    Pelanggan: 'Client Directory',
    'Order Pelanggan': 'Client Orders',
    'Persediaan Part': 'Parts Inventory',
    Transaksi: 'Transactions',
    Catatan: 'Notes',
  };
  return enMap[group];
}

function buildStaticItems(input: CommandPaletteSearchInput): CommandPaletteItem[] {
  const { state, canUndo, lastUndoLabel, isDark, soundEnabled, lang = 'id' } = input;
  const cartCount = (state.cartItems || []).length;
  const en = lang === 'en';

  const actions: CommandPaletteItem[] = [
    {
      id: 'act:new-order',
      group: 'Aksi Cepat',
      title: en ? 'Create New Client Order' : 'Buat Pesanan Pelanggan Baru',
      subtitle: en
        ? 'Record a new service request, PC build, or customer hardware upgrade'
        : 'Catat permintaan servis, perakitan PC, atau peningkatan perangkat keras pelanggan',
      badge: en ? 'Order' : 'Pesanan',
      kind: 'action',
      actionId: 'new_order',
      keywords: ['order', 'pesanan', 'baru', 'new', 'servis', 'service', 'pelanggan', 'rakit', 'build'],
    },
    {
      id: 'act:new-tx',
      group: 'Aksi Cepat',
      title: en ? 'Record New Journal Entry' : 'Catat Transaksi Jurnal Baru',
      subtitle: en
        ? 'Sales of builds/parts, services, shipping expenses, equipment, or operations'
        : 'Penjualan PC rakitan/komponen, jasa servis, biaya kirim, peralatan, atau operasional',
      badge: en ? 'Ledger' : 'Jurnal',
      kind: 'action',
      actionId: 'new_tx',
      keywords: ['transaksi', 'transaction', 'jurnal', 'journal', 'catat', 'record', 'penjualan', 'sale'],
    },
    {
      id: 'act:open-cart',
      group: 'Aksi Cepat',
      title: en
        ? `Open Purchase Cart${cartCount > 0 ? ` (${cartCount})` : ''}`
        : `Buka Keranjang Pembelian Komponen${cartCount > 0 ? ` (${cartCount})` : ''}`,
      subtitle: en
        ? 'Checkout Same-Day Delivery (+shipping) or Next-Day Free Shipping component orders'
        : 'Selesaikan pembelian komponen Pengiriman Hari yang Sama (+ongkos kirim) atau Hari Berikutnya',
      badge: cartCount > 0 ? (en ? `${cartCount} items` : `${cartCount} item`) : en ? 'Cart' : 'Keranjang',
      kind: 'action',
      actionId: 'open_cart',
      keywords: ['cart', 'keranjang', 'checkout', 'beli', 'purchase', 'part', 'komponen'],
    },
    {
      id: 'act:advance-day',
      group: 'Aksi Cepat',
      title: en ? 'Advance to Next Business Day (+1 Day)' : 'Lanjut ke Hari Kerja Berikutnya (+1 Hari)',
      subtitle: en
        ? `Current active date: ${state.settings.currentDate} (Mon–Fri)`
        : `Tanggal aktif saat ini: ${state.settings.currentDate} (Senin–Jumat)`,
      badge: en ? 'Simulation' : 'Simulasi',
      kind: 'action',
      actionId: 'advance_day',
      keywords: ['hari', 'selanjutnya', 'berikutnya', 'next', 'day', 'advance', 'maju', 'kalender'],
    },
    {
      id: 'act:undo',
      group: 'Aksi Cepat',
      title:
        canUndo && lastUndoLabel
          ? en
            ? `Undo: ${lastUndoLabel}`
            : `Urungkan: ${lastUndoLabel}`
          : en
            ? 'Undo Last Action'
            : 'Urungkan Tindakan Terakhir',
      subtitle: canUndo
        ? en
          ? 'Restore workshop state immediately prior to the last change'
          : 'Kembalikan kondisi pembukuan bengkel tepat sebelum perubahan terakhir'
        : en
          ? 'No session changes available to undo'
          : 'Belum ada perubahan sesi yang dapat diurungkan',
      shortcut: 'Ctrl+Z',
      disabled: !canUndo,
      kind: 'action',
      actionId: 'undo',
      keywords: ['undo', 'urungkan', 'batal', 'cancel', 'rollback', 'kembalikan', 'revert'],
    },
    {
      id: 'act:export-backup',
      group: 'Aksi Cepat',
      title: en ? 'Export Accounting Slot Backup (.json)' : 'Ekspor Cadangan Slot Pembukuan (.json)',
      subtitle: en
        ? 'Download full JSON backup of the active accounting slot'
        : 'Unduh berkas cadangan lengkap untuk slot pembukuan aktif saat ini',
      badge: en ? 'Backup' : 'Cadangan',
      kind: 'action',
      actionId: 'export_backup',
      keywords: ['ekspor', 'export', 'backup', 'cadangan', 'json', 'download', 'simpan'],
    },
    {
      id: 'act:print-report',
      group: 'Aksi Cepat',
      title: en ? 'Download Financial Statements PDF' : 'Unduh PDF Laporan Keuangan',
      subtitle: en
        ? 'Generate and download Balance Sheet and Income Statement PDF immediately'
        : 'Buat dan unduh langsung berkas PDF Neraca serta Laporan Laba Rugi periode berjalan',
      badge: 'PDF',
      kind: 'action',
      actionId: 'print_report',
      keywords: ['cetak', 'print', 'pdf', 'unduh', 'download', 'laporan', 'report', 'neraca', 'balance sheet'],
    },
    {
      id: 'act:toggle-language',
      group: 'Aksi Cepat',
      title: en ? 'Switch Language to Bahasa Indonesia (Baku)' : 'Ganti Bahasa Antarmuka ke English',
      subtitle: en
        ? 'Change interface, reports, and date format to Standard Indonesian'
        : 'Ubah antarmuka, laporan keuangan, dan format tanggal ke Bahasa Inggris profesional',
      badge: en ? 'ID' : 'EN',
      kind: 'action',
      actionId: 'toggle_language',
      keywords: ['bahasa', 'language', 'indonesia', 'english', 'inggris', 'locale', 'translate'],
    },
    {
      id: 'act:toggle-theme',
      group: 'Aksi Cepat',
      title: isDark
        ? en
          ? 'Switch to Light Mode'
          : 'Ganti ke Mode Terang'
        : en
          ? 'Switch to Dark Mode'
          : 'Ganti ke Mode Gelap',
      subtitle: en ? 'Toggle day or night workspace appearance' : 'Ubah tema tampilan siang atau malam',
      kind: 'action',
      actionId: 'toggle_theme',
      keywords: ['tema', 'theme', 'dark', 'light', 'gelap', 'terang', 'mode'],
    },
    {
      id: 'act:toggle-sound',
      group: 'Aksi Cepat',
      title: soundEnabled
        ? en
          ? 'Mute Interface Audio'
          : 'Senyapkan Efek Audio'
        : en
          ? 'Enable Interface Audio'
          : 'Aktifkan Efek Audio',
      subtitle: en
        ? 'Enable or mute subtle UI interaction feedback sounds'
        : 'Aktifkan atau nonaktifkan umpan balik audio antarmuka',
      kind: 'action',
      actionId: 'toggle_sound',
      keywords: ['suara', 'sound', 'audio', 'mute', 'senyap', 'bisu', 'sfx'],
    },
  ];

  const navItems: CommandPaletteItem[] = [
    {
      id: 'nav:dashboard',
      group: 'Navigasi',
      title: en ? 'Executive Dashboard' : 'Dasbor Ringkasan',
      subtitle: en
        ? 'Cash position, profitability, stock alerts, and active workshop orders'
        : 'Ringkasan saldo kas, profitabilitas, kebutuhan stok, dan pesanan aktif',
      kind: 'nav',
      targetTab: 'dashboard',
      keywords: ['dashboard', 'dasbor', 'beranda', 'home', 'ringkasan', 'overview'],
    },
    {
      id: 'nav:orders',
      group: 'Navigasi',
      title: en ? 'Client Orders' : 'Pesanan Pelanggan',
      subtitle: en
        ? 'Manage service queue, budget caps, 3DMark targets, and deadlines'
        : 'Kelola antrean servis, batas anggaran, target 3DMark, dan tenggat waktu',
      kind: 'nav',
      targetTab: 'orders',
      keywords: ['order', 'pesanan', 'pelanggan', 'client', 'servis', 'service', 'deadline'],
    },
    {
      id: 'nav:pelanggan',
      group: 'Navigasi',
      title: en ? 'Client Directory & Service History' : 'Direktori & Riwayat Pelanggan',
      subtitle: en
        ? 'Client profiles, lifetime revenue contribution, active orders, and repair history'
        : 'Profil pelanggan, total omzet per klien, pesanan aktif, dan riwayat servis',
      kind: 'nav',
      targetTab: 'pelanggan',
      keywords: ['pelanggan', 'client', 'klien', 'customer', 'riwayat', 'history', 'direktori', 'directory'],
    },
    {
      id: 'nav:kebutuhan',
      group: 'Navigasi',
      title: en ? 'Component Requirements' : 'Kebutuhan Komponen',
      subtitle: en
        ? 'List of components required for client orders, PC builds, and refurbishing'
        : 'Daftar komponen yang dibutuhkan untuk pesanan, perakitan, dan rekondisi',
      kind: 'nav',
      targetTab: 'kebutuhan',
      keywords: ['kebutuhan', 'needs', 'requirements', 'belanja', 'part', 'komponen'],
    },
    {
      id: 'nav:catatan',
      group: 'Navigasi',
      title: en ? 'Workshop Notes' : 'Catatan Bengkel',
      subtitle: en
        ? 'Daily task checklists, procurement memos, and operational reminders'
        : 'Daftar periksa tugas harian, memo pengadaan, dan pengingat operasional',
      kind: 'nav',
      targetTab: 'catatan',
      keywords: ['catatan', 'notes', 'memo', 'todo', 'checklist'],
    },
    {
      id: 'nav:transaksi',
      group: 'Navigasi',
      title: en ? 'Journal & Transactions' : 'Jurnal & Transaksi',
      subtitle: en
        ? 'Cash-basis accounting ledger history and CSV export'
        : 'Riwayat pembukuan berbasis kas diterima dan ekspor CSV',
      kind: 'nav',
      targetTab: 'transaksi',
      keywords: ['transaksi', 'transaction', 'jurnal', 'ledger', 'kas', 'cash', 'csv'],
    },
    {
      id: 'nav:laporan',
      group: 'Navigasi',
      title: en
        ? 'Financial Statements (Balance Sheet & Income Statement)'
        : 'Laporan Keuangan (Neraca & Laba Rugi)',
      subtitle: en
        ? 'Asset and equity position, Income Statement, and business-line profitability'
        : 'Posisi aset dan ekuitas, Laporan Laba Rugi, serta profitabilitas lini usaha',
      kind: 'reports_section',
      targetTab: 'laporan',
      reportsSection: 'statements',
      keywords: ['laporan', 'keuangan', 'financial', 'statements', 'neraca', 'balance', 'income', 'laba', 'rugi'],
    },
    {
      id: 'nav:laporan-comparison',
      group: 'Navigasi',
      title: en
        ? 'Period Comparison (Day / Week / Month / Year)'
        : 'Perbandingan Periode (Harian / Mingguan / Bulanan / Tahunan)',
      subtitle: en
        ? 'Compare annual-closing Income Statements and continuous multi-period Balance Sheets'
        : 'Sandingkan Laba Rugi tutup buku tahunan dan Neraca kontinu lintas periode',
      badge: en ? 'Comparative' : 'Komparatif',
      kind: 'reports_section',
      targetTab: 'laporan',
      reportsSection: 'comparison',
      keywords: ['perbandingan', 'comparison', 'comparative', 'periode', 'period', 'day', 'week', 'month', 'year'],
    },
    {
      id: 'nav:laporan-ratios',
      group: 'Navigasi',
      title: en ? 'Financial Ratio Analysis' : 'Analisis Rasio Keuangan',
      subtitle: en
        ? 'Gross margin, net margin, cash liquidity, and operational efficiency'
        : 'Margin kotor, margin bersih, rasio likuiditas kas, dan efisiensi stok',
      kind: 'reports_section',
      targetTab: 'laporan',
      reportsSection: 'ratios',
      keywords: ['rasio', 'ratio', 'analisis', 'analysis', 'margin', 'likuiditas', 'liquidity'],
    },
    {
      id: 'nav:laporan-cashflow',
      group: 'Navigasi',
      title: en ? 'Delivery Schedule & Cash Flow Runway' : 'Kalender Pengiriman & Proyeksi Arus Kas',
      subtitle: en
        ? 'Incoming shipments, order deadlines, and projected cash runway'
        : 'Jadwal kiriman komponen, tenggat pesanan, dan proyeksi kas bersih',
      kind: 'reports_section',
      targetTab: 'laporan',
      reportsSection: 'cashflow',
      keywords: ['arus kas', 'cash flow', 'kalender', 'schedule', 'proyeksi', 'forecast', 'pengiriman', 'delivery'],
    },
    {
      id: 'nav:grafik',
      group: 'Navigasi',
      title: en ? 'Custom Chart Builder' : 'Pembuat Grafik Kustom',
      subtitle: en
        ? 'Build analytical charts and pin them to your Dashboard'
        : 'Buat dan sematkan grafik tren keuangan ke Dasbor utama',
      kind: 'nav',
      targetTab: 'grafik',
      keywords: ['grafik', 'chart', 'tren', 'trend', 'visualisasi', 'analytics'],
    },
    {
      id: 'nav:persediaan',
      group: 'Navigasi',
      title: en ? 'Parts Inventory' : 'Persediaan Komponen',
      subtitle: en
        ? 'Warehouse stock, Fast/Medium/Slow Moving tiers, stock adjustments, and CSV'
        : 'Stok gudang, klasifikasi pergerakan stok, penyesuaian stok, dan ekspor CSV',
      kind: 'nav',
      targetTab: 'persediaan',
      keywords: ['persediaan', 'inventory', 'stok', 'stock', 'gudang', 'warehouse', 'fast moving'],
    },
    {
      id: 'nav:master_part',
      group: 'Navigasi',
      title: en ? 'Parts Catalog & Pricing' : 'Master Komponen & Harga',
      subtitle: en
        ? 'Component specifications catalog, categories, and reference purchase prices'
        : 'Katalog spesifikasi komponen, kategori, dan harga beli referensi',
      kind: 'nav',
      targetTab: 'master_part',
      keywords: ['master', 'part', 'komponen', 'katalog', 'catalog', 'harga', 'price'],
    },
    {
      id: 'nav:resep',
      group: 'Navigasi',
      title: en ? 'PC Builds & Recipes' : 'Perakitan PC & Resep',
      subtitle: en
        ? 'Calculate PC build COGS, manage build projects, and display PCs in shop'
        : 'Hitung HPP perakitan PC, kelola proyek perakitan, dan pajang unit di toko',
      kind: 'nav',
      targetTab: 'resep',
      keywords: ['rakit', 'build', 'resep', 'recipe', 'pc', 'hpp', 'cogs', 'pajang', 'etalase', 'display'],
    },
    {
      id: 'nav:pc_bekas',
      group: 'Navigasi',
      title: en ? 'Used & Refurbished PCs' : 'PC Bekas & Rekondisi',
      subtitle: en
        ? 'Track used PC acquisitions, repair part costs, and shop display cash sales'
        : 'Pantau pembelian PC bekas, biaya komponen perbaikan, dan pajangan etalase toko',
      kind: 'nav',
      targetTab: 'pc_bekas',
      keywords: ['bekas', 'used', 'rekondisi', 'refurbished', 'pc', 'pajang', 'etalase', 'display'],
    },
    {
      id: 'nav:peralatan',
      group: 'Navigasi',
      title: en ? 'Workshop Equipment Register' : 'Daftar Aset Peralatan',
      subtitle: en
        ? 'Track workshop tools, own-PC parts, custom cables, and cash asset disposals'
        : 'Pantau aset alat bengkel, komponen PC sendiri, kabel kustom, dan penjualan aset',
      kind: 'nav',
      targetTab: 'peralatan',
      keywords: ['peralatan', 'equipment', 'aset', 'asset', 'kabel', 'pc sendiri', 'jual aset'],
    },
    {
      id: 'nav:pengaturan',
      group: 'Navigasi',
      title: en ? 'Settings, Language & Slot Backup' : 'Pengaturan, Bahasa & Cadangan Slot',
      subtitle: en
        ? 'Manage accounting slots, JSON backup, interface language, theme, and audio'
        : 'Kelola slot pembukuan, cadangan JSON, bahasa antarmuka, tema, dan efek audio',
      kind: 'nav',
      targetTab: 'pengaturan',
      keywords: ['pengaturan', 'settings', 'slot', 'backup', 'restore', 'json', 'bahasa', 'language'],
    },
  ];

  return [...actions, ...navItems];
}

function scoreMatch(haystack: string, titleLower: string, tokens: string[]): number {
  let score = 0;
  for (const token of tokens) {
    const titleIdx = titleLower.indexOf(token);
    if (titleIdx === 0) {
      score += 40;
    } else if (titleIdx > 0) {
      score += 24;
    } else if (haystack.includes(token)) {
      score += 10;
    } else {
      return -1;
    }
  }
  return score;
}

export function searchCommandPalette(
  input: CommandPaletteSearchInput
): CommandPaletteItem[] {
  const lang = input.lang ?? 'id';
  const en = lang === 'en';
  const clean = input.query.trim().toLowerCase();
  const staticItems = buildStaticItems(input);

  if (!clean) {
    return staticItems;
  }

  const tokens = clean.split(/\s+/).filter(Boolean);
  const sym = input.state.settings.currencySymbol || '$';

  const orderItems: CommandPaletteItem[] = (input.state.serviceOrders || []).map((o) => ({
    id: `order:${o.id}`,
    group: 'Order Pelanggan',
    title: `${o.customerName} · ${o.serviceCategory}`,
    subtitle: `${o.jobDescription}${
      o.deadlineDate ? ` · ${en ? 'Due' : 'Tenggat'} ${o.deadlineDate}` : ''
    }`,
    badge:
      o.status === 'completed'
        ? en
          ? 'Completed'
          : 'Selesai'
        : o.status === 'in_progress'
          ? en
            ? 'In Progress'
            : 'Dikerjakan'
          : en
            ? 'Pending'
            : 'Menunggu',
    kind: 'order',
    targetTab: 'orders',
    keywords: [o.customerName, o.serviceCategory, o.jobDescription, o.notes || '', o.orderDate],
  }));

  const partItems: CommandPaletteItem[] = (input.state.parts || []).map((p) => ({
    id: `part:${p.id}`,
    group: 'Persediaan Part',
    title: p.name,
    subtitle: `${p.category} · ${en ? 'Stock' : 'Stok'} ${p.stock} · ${
      en ? 'Cost' : 'Harga Beli'
    } ${formatCurrencyLocalized(p.buyPrice, sym, lang)}`,
    badge: `${en ? 'Stock' : 'Stok'} ${p.stock}`,
    kind: 'part',
    targetTab: 'persediaan',
    keywords: [p.name, p.category, String(p.stock)],
  }));

  const txItems: CommandPaletteItem[] = (input.state.transactions || []).map((t) => ({
    id: `tx:${t.id}`,
    group: 'Transaksi',
    title: t.description,
    subtitle: `${t.date} · ${t.category} · ${formatCurrencyLocalized(t.nominal, sym, lang)}`,
    badge: t.date,
    kind: 'transaction',
    targetTab: 'transaksi',
    keywords: [t.description, t.category, t.type, t.partName || '', t.date, t.notes || ''],
  }));

  const noteItems: CommandPaletteItem[] = (input.state.notes || []).map((n) => ({
    id: `note:${n.id}`,
    group: 'Catatan',
    title: n.title,
    subtitle: `${n.date} · ${n.content.slice(0, 70)}`,
    badge: n.isDone ? (en ? 'Completed' : 'Selesai') : n.category,
    kind: 'note',
    targetTab: 'catatan',
    keywords: [n.title, n.content, n.category, n.date],
  }));

  const rankGroup = (items: CommandPaletteItem[], limit: number) =>
    items
      .map((item) => {
        const titleLower = item.title.toLowerCase();
        const haystack = [item.title, item.subtitle, item.badge || '', ...item.keywords]
          .join(' ')
          .toLowerCase();
        const score = scoreMatch(haystack, titleLower, tokens);
        return { item, score };
      })
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.item);

  const clientItems: CommandPaletteItem[] = buildCustomerDirectory(input.state).map((c) => ({
    id: `client:${c.id}`,
    group: 'Pelanggan',
    title: c.contactLabel ? `${c.displayName} (${c.contactLabel})` : c.displayName,
    subtitle: `${en ? 'Revenue' : 'Omzet'} ${formatCurrencyLocalized(c.totalRevenue, sym, lang)} · ${
      c.totalOrdersCount
    } ${en ? 'orders' : 'pesanan'}`,
    badge: c.isRepeat ? (en ? 'Repeat' : 'Berulang') : undefined,
    kind: 'nav',
    targetTab: 'pelanggan',
    keywords: [c.displayName, c.contactLabel, ...c.serviceCategories],
  }));

  return [
    ...rankGroup(
      staticItems.filter((i) => i.group === 'Aksi Cepat'),
      6
    ),
    ...rankGroup(
      staticItems.filter((i) => i.group === 'Navigasi'),
      8
    ),
    ...rankGroup(clientItems, 4),
    ...rankGroup(orderItems, 5),
    ...rankGroup(partItems, 5),
    ...rankGroup(txItems, 5),
    ...rankGroup(noteItems, 4),
  ];
}
