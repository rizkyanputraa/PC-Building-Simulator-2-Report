import {
  DEFAULT_SERVICE_CATEGORIES,
  DEFAULT_START_DATE_ISO,
  SERVICE_ORDER_TASK_PRESETS,
  addDaysISO,
} from './constants.ts';
import type {
  PartRecord,
  TransactionRecord,
  WorkshopSettingsRecord,
} from './accounting.ts';
import type { ChartConfigData, RecipePartItem, ServiceOrderTask } from '../db/schema.ts';
import type { ShopDisplayPcRecord } from './shopDisplay.ts';

export interface NeedsItemRecord {
  id: number;
  batchId?: string | null;
  recipeId?: number | null;
  recipeName?: string | null;
  jobType?: 'servis' | 'rakit' | 'rekondisi';
  customerLabel?: string | null;
  usedPcId?: number | null;
  orderId?: number | null;
  category: string;
  partName: string;
  qty: number;
  action: 'pending' | 'use_stock' | 'buy';
  buyPrice?: number | null;
  status: 'pending' | 'completed';
}

export interface ServiceOrderRecord {
  id: number;
  orderDate: string;
  deadlineDate?: string | null;
  customerName: string;
  serviceCategory: string;
  jobDescription: string;
  status: 'pending' | 'in_progress' | 'completed';
  completedDate?: string | null;
  serviceFee?: number | null;
  transactionId?: number | null;
  notes?: string | null;
  maxBudget?: number | null;
  target3dMark?: number | null;
  tasks?: ServiceOrderTask[];
}

export interface BuildRecipeRecord {
  id: number;
  name: string;
  description?: string | null;
  defaultMarginPercent: number;
  items: RecipePartItem[];
}

export interface SavedChartRecord {
  id: number;
  title: string;
  config: ChartConfigData;
  isPinned: boolean;
  pinOrder: number;
}

export interface UsedPcRecord {
  id: number;
  name: string;
  damageNotes?: string | null;
  purchaseDate: string;
  purchasePrice: number;
  repairPartsCost: number;
  status: 'pending' | 'in_repair' | 'ready' | 'listed' | 'sold';
  saleDate?: string | null;
  salePrice?: number | null;
  purchaseTxId?: number | null;
  saleTxId?: number | null;
}

export interface CartItemRecord {
  id: number;
  partId?: number | null;
  partName: string;
  category: string;
  qty: number;
  unitPrice: number;
  needsItemId?: number | null;
  customerLabel?: string | null;
  purchaseTarget?: 'inventory' | 'equipment';
}

export interface PendingDeliveryItem {
  partId?: number | null;
  partName: string;
  category: string;
  qty: number;
  unitPrice: number;
  needsItemId?: number | null;
  customerLabel?: string | null;
  purchaseTarget?: 'inventory' | 'equipment';
}

export interface PendingDeliveryRecord {
  id: number;
  orderDate: string;
  arrivalDate: string;
  deliveryType: 'next_day';
  shippingFee: number;
  status: 'in_transit' | 'delivered';
  items: PendingDeliveryItem[];
}

export interface SaveSlotSummary {
  id: number;
  name: string;
}

export type WorkshopNoteCategory = 'umum' | 'servis' | 'rakit' | 'belanja' | 'keuangan';

export interface WorkshopNoteRecord {
  id: number;
  date: string;
  title: string;
  content: string;
  category: WorkshopNoteCategory;
  isPinned: boolean;
  isDone: boolean;
  updatedAt: string;
}

export interface WorkshopState {
  activeSlotId?: number;
  slots?: SaveSlotSummary[];
  settings: WorkshopSettingsRecord;
  parts: PartRecord[];
  transactions: TransactionRecord[];
  serviceOrders: ServiceOrderRecord[];
  usedPcs: UsedPcRecord[];
  needsItems: NeedsItemRecord[];
  recipes: BuildRecipeRecord[];
  savedCharts: SavedChartRecord[];
  cartItems: CartItemRecord[];
  pendingDeliveries: PendingDeliveryRecord[];
  notes: WorkshopNoteRecord[];
  shopListings?: ShopDisplayPcRecord[];
}

export function createDemoWorkshopState(referenceDate = DEFAULT_START_DATE_ISO): WorkshopState {
  const d = (offset: number) => addDaysISO(referenceDate, offset);

  const parts: PartRecord[] = [
    { id: 1, name: 'Intel Core i5-13600K', category: 'CPU', buyPrice: 310, stock: 3 },
    { id: 2, name: 'AMD Ryzen 7 7800X3D', category: 'CPU', buyPrice: 420, stock: 2 },
    { id: 3, name: 'MSI MAG B760 Tomahawk', category: 'Motherboards', buyPrice: 210, stock: 2 },
    { id: 4, name: 'ASUS TUF B650-PLUS', category: 'Motherboards', buyPrice: 225, stock: 1 },
    { id: 5, name: 'Corsair Vengeance 16GB DDR5', category: 'RAM', buyPrice: 75, stock: 6 },
    { id: 6, name: 'NVIDIA RTX 4070 Super', category: 'GPU', buyPrice: 590, stock: 2 },
    { id: 7, name: 'NVIDIA RTX 4060 Ti', category: 'GPU', buyPrice: 390, stock: 1 },
    { id: 8, name: 'Samsung 990 Pro 1TB', category: 'M.2 Storage', buyPrice: 110, stock: 4 },
    { id: 9, name: 'Corsair RM750e 750W', category: 'PSU', buyPrice: 105, stock: 3 },
    { id: 10, name: 'NZXT H5 Flow', category: 'Cases', buyPrice: 95, stock: 2 },
    { id: 11, name: 'DeepCool AK620', category: 'CPU Cooling', buyPrice: 65, stock: 3 },
    { id: 12, name: 'Arctic P12 PWM Fan', category: 'Case Fans', buyPrice: 15, stock: 8 },
    { id: 13, name: 'EK-Quantum Vector GPU Block', category: 'GPU Block', buyPrice: 185, stock: 0 },
  ];

  // Stock reconciliation & relative frequency check (d(0)):
  // Part 1 (Ryzen 7 7800X3D): +5 -2 = 3 (1x keluar -> Slow Moving)
  // Part 2 (i5-13600K): +3 -1 = 2 -> wait 2x keluar -> Medium Moving
  // Part 5 (Corsair DDR5): +12 -6 = 6 (3x keluar -> Fast Moving)
  // Part 8 (Samsung 990 Pro): +8 -4 = 4 (2x keluar -> Medium Moving)
  // Part 9 (Corsair RM750e): +6 -3 = 3 (2x keluar -> Medium Moving)
  // Part 10 (NZXT H5 Flow): +4 -2 = 2 (2x keluar -> Medium Moving)
  // Part 11 (DeepCool AK620): +5 -2 = 3 (2x keluar -> Medium Moving)
  // Part 12 (Arctic P12): +15 -6 -1(koreksi) = 8 (2x keluar -> Medium Moving)
  // Part 13 (EK GPU Block): +0 -0 = 0 (0x keluar -> Slow Moving)
  const transactions: TransactionRecord[] = [
    {
      id: 1,
      date: d(0),
      type: 'modal_awal',
      description: 'Modal Awal Bengkel PC',
      category: 'Modal',
      nominal: 15000,
      isPaid: true,
    },
    {
      id: 2,
      date: d(0),
      type: 'pembelian_peralatan',
      description: 'Meja Kerja Anti-Statis & Alat Diagnosa PSU',
      category: 'Peralatan',
      nominal: 850,
      isPaid: true,
    },
    {
      id: 3,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Awal CPU Intel i5-13600K (5x)',
      category: 'CPU',
      nominal: 1550,
      partId: 1,
      partName: 'Intel Core i5-13600K',
      partCategory: 'CPU',
      qty: 5,
      unitPrice: 310,
      isPaid: true,
    },
    {
      id: 4,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Awal Ryzen 7 7800X3D (3x)',
      category: 'CPU',
      nominal: 1260,
      partId: 2,
      partName: 'AMD Ryzen 7 7800X3D',
      partCategory: 'CPU',
      qty: 3,
      unitPrice: 420,
      isPaid: true,
    },
    {
      id: 5,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Motherboard MSI B760 (3x) & ASUS B650 (2x)',
      category: 'Motherboards',
      nominal: 630,
      partId: 3,
      partName: 'MSI MAG B760 Tomahawk',
      partCategory: 'Motherboards',
      qty: 3,
      unitPrice: 210,
      isPaid: true,
    },
    {
      id: 6,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Motherboard ASUS TUF B650-PLUS (2x)',
      category: 'Motherboards',
      nominal: 450,
      partId: 4,
      partName: 'ASUS TUF B650-PLUS',
      partCategory: 'Motherboards',
      qty: 2,
      unitPrice: 225,
      isPaid: true,
    },
    {
      id: 7,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok RAM Corsair Vengeance 16GB DDR5 (12x)',
      category: 'RAM',
      nominal: 900,
      partId: 5,
      partName: 'Corsair Vengeance 16GB DDR5',
      partCategory: 'RAM',
      qty: 12,
      unitPrice: 75,
      isPaid: true,
    },
    {
      id: 8,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok GPU NVIDIA RTX 4070 Super (3x)',
      category: 'GPU',
      nominal: 1770,
      partId: 6,
      partName: 'NVIDIA RTX 4070 Super',
      partCategory: 'GPU',
      qty: 3,
      unitPrice: 590,
      isPaid: true,
    },
    {
      id: 9,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok GPU NVIDIA RTX 4060 Ti (2x)',
      category: 'GPU',
      nominal: 780,
      partId: 7,
      partName: 'NVIDIA RTX 4060 Ti',
      partCategory: 'GPU',
      qty: 2,
      unitPrice: 390,
      isPaid: true,
    },
    {
      id: 10,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Samsung 990 Pro 1TB (8x)',
      category: 'M.2 Storage',
      nominal: 880,
      partId: 8,
      partName: 'Samsung 990 Pro 1TB',
      partCategory: 'M.2 Storage',
      qty: 8,
      unitPrice: 110,
      isPaid: true,
    },
    {
      id: 11,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok PSU Corsair RM750e 750W (6x)',
      category: 'PSU',
      nominal: 630,
      partId: 9,
      partName: 'Corsair RM750e 750W',
      partCategory: 'PSU',
      qty: 6,
      unitPrice: 105,
      isPaid: true,
    },
    {
      id: 12,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Casing NZXT H5 Flow (4x)',
      category: 'Cases',
      nominal: 380,
      partId: 10,
      partName: 'NZXT H5 Flow',
      partCategory: 'Cases',
      qty: 4,
      unitPrice: 95,
      isPaid: true,
    },
    {
      id: 13,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Cooler DeepCool AK620 (5x)',
      category: 'CPU Cooling',
      nominal: 325,
      partId: 11,
      partName: 'DeepCool AK620',
      partCategory: 'CPU Cooling',
      qty: 5,
      unitPrice: 65,
      isPaid: true,
    },
    {
      id: 14,
      date: d(0),
      type: 'pembelian_part',
      description: 'Stok Fan Arctic P12 PWM (15x)',
      category: 'Case Fans',
      nominal: 225,
      partId: 12,
      partName: 'Arctic P12 PWM Fan',
      partCategory: 'Case Fans',
      qty: 15,
      unitPrice: 15,
      isPaid: true,
    },
    {
      id: 15,
      date: d(0),
      type: 'biaya_ongkir',
      description: 'Ongkos Kirim Paket Pengiriman Stok Gudang',
      category: 'Operasional',
      nominal: 95,
      isPaid: true,
    },
    {
      id: 16,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Upgrade RAM Servis Email #104 (2x)',
      category: 'RAM',
      nominal: 150,
      partId: 5,
      partName: 'Corsair Vengeance 16GB DDR5',
      partCategory: 'RAM',
      qty: 2,
      unitPrice: 75,
      usageContext: 'servis',
      isPaid: true,
    },
    {
      id: 17,
      date: d(0),
      type: 'pendapatan_jasa',
      description: 'Servis Email #104 - Upgrade RAM & Bersih Debu',
      category: 'Servis',
      nominal: 240,
      isPaid: true,
    },
    {
      id: 18,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (CPU i5-13600K)',
      category: 'CPU',
      nominal: 310,
      partId: 1,
      partName: 'Intel Core i5-13600K',
      partCategory: 'CPU',
      qty: 1,
      unitPrice: 310,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 19,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (Mobo B760)',
      category: 'Motherboards',
      nominal: 210,
      partId: 3,
      partName: 'MSI MAG B760 Tomahawk',
      partCategory: 'Motherboards',
      qty: 1,
      unitPrice: 210,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 20,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (RAM 2x16GB)',
      category: 'RAM',
      nominal: 150,
      partId: 5,
      partName: 'Corsair Vengeance 16GB DDR5',
      partCategory: 'RAM',
      qty: 2,
      unitPrice: 75,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 21,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (RTX 4060 Ti)',
      category: 'GPU',
      nominal: 390,
      partId: 7,
      partName: 'NVIDIA RTX 4060 Ti',
      partCategory: 'GPU',
      qty: 1,
      unitPrice: 390,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 22,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (SSD + PSU + Case + Cooler + Fan)',
      category: 'M.2 Storage',
      nominal: 220,
      partId: 8,
      partName: 'Samsung 990 Pro 1TB',
      partCategory: 'M.2 Storage',
      qty: 2,
      unitPrice: 110,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 23,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (PSU RM750e)',
      category: 'PSU',
      nominal: 105,
      partId: 9,
      partName: 'Corsair RM750e 750W',
      partCategory: 'PSU',
      qty: 1,
      unitPrice: 105,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 24,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (Case NZXT H5 Flow)',
      category: 'Cases',
      nominal: 95,
      partId: 10,
      partName: 'NZXT H5 Flow',
      partCategory: 'Cases',
      qty: 1,
      unitPrice: 95,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 25,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (Cooler AK620)',
      category: 'CPU Cooling',
      nominal: 65,
      partId: 11,
      partName: 'DeepCool AK620',
      partCategory: 'CPU Cooling',
      qty: 1,
      unitPrice: 65,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 26,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit PC Gaming Mid-Range (Fan Arctic P12 3x)',
      category: 'Case Fans',
      nominal: 45,
      partId: 12,
      partName: 'Arctic P12 PWM Fan',
      partCategory: 'Case Fans',
      qty: 3,
      unitPrice: 15,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 27,
      date: d(0),
      type: 'penjualan_rakitan',
      description: 'Penjualan PC Gaming Mid-Range #PC-01 (Klien: Raka)',
      category: 'Komputer Rakitan',
      nominal: 1950,
      isPaid: true,
      paidDate: d(0),
    },
    {
      id: 28,
      date: d(0),
      type: 'pendapatan_jasa',
      description: 'Servis Email #112 - Instalasi Watercooling & OC Benchmark',
      category: 'Servis',
      nominal: 420,
      isPaid: true,
    },
    {
      id: 29,
      date: d(0),
      type: 'penjualan_part',
      description: 'Jual Eceran Corsair Vengeance 16GB DDR5 (2x)',
      category: 'RAM',
      nominal: 210,
      partId: 5,
      partName: 'Corsair Vengeance 16GB DDR5',
      partCategory: 'RAM',
      qty: 2,
      unitPrice: 75,
      usageContext: 'jual',
      isPaid: true,
    },
    {
      id: 30,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (Ryzen 7 7800X3D)',
      category: 'CPU',
      nominal: 420,
      partId: 2,
      partName: 'AMD Ryzen 7 7800X3D',
      partCategory: 'CPU',
      qty: 1,
      unitPrice: 420,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 31,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (ASUS TUF B650)',
      category: 'Motherboards',
      nominal: 225,
      partId: 4,
      partName: 'ASUS TUF B650-PLUS',
      partCategory: 'Motherboards',
      qty: 1,
      unitPrice: 225,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 32,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (RTX 4070 Super)',
      category: 'GPU',
      nominal: 590,
      partId: 6,
      partName: 'NVIDIA RTX 4070 Super',
      partCategory: 'GPU',
      qty: 1,
      unitPrice: 590,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 33,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (Samsung 990 Pro 2x)',
      category: 'M.2 Storage',
      nominal: 220,
      partId: 8,
      partName: 'Samsung 990 Pro 1TB',
      partCategory: 'M.2 Storage',
      qty: 2,
      unitPrice: 110,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 34,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (PSU RM750e 2x)',
      category: 'PSU',
      nominal: 210,
      partId: 9,
      partName: 'Corsair RM750e 750W',
      partCategory: 'PSU',
      qty: 2,
      unitPrice: 105,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 35,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (Case + Cooler + Fan 3x)',
      category: 'Cases',
      nominal: 95,
      partId: 10,
      partName: 'NZXT H5 Flow',
      partCategory: 'Cases',
      qty: 1,
      unitPrice: 95,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 36,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (Cooler AK620)',
      category: 'CPU Cooling',
      nominal: 65,
      partId: 11,
      partName: 'DeepCool AK620',
      partCategory: 'CPU Cooling',
      qty: 1,
      unitPrice: 65,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 37,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Rakit Workstation Creator (Fan Arctic P12 3x)',
      category: 'Case Fans',
      nominal: 45,
      partId: 12,
      partName: 'Arctic P12 PWM Fan',
      partCategory: 'Case Fans',
      qty: 3,
      unitPrice: 15,
      usageContext: 'rakit',
      isPaid: true,
    },
    {
      id: 38,
      date: d(0),
      type: 'pemakaian_part',
      description: 'Servis Email #118 - Ganti CPU i5-13600K Pelanggan',
      category: 'CPU',
      nominal: 310,
      partId: 1,
      partName: 'Intel Core i5-13600K',
      partCategory: 'CPU',
      qty: 1,
      unitPrice: 310,
      usageContext: 'servis',
      isPaid: true,
    },
    {
      id: 39,
      date: d(0),
      type: 'pendapatan_jasa',
      description: 'Servis Email #118 - Penggantian Prosesor & Stress Test',
      category: 'Perbaikan Part',
      nominal: 460,
      orderId: 3,
      isPaid: true,
    },
    {
      id: 41,
      date: d(0),
      type: 'biaya_ongkir',
      description: 'Ongkos Kirim Ekspres Pengiriman PC Rakitan',
      category: 'Operasional',
      nominal: 45,
      isPaid: true,
    },
    {
      id: 42,
      date: d(0),
      type: 'koreksi_stok',
      description: 'Koreksi Stok Audit: 1x Arctic P12 PWM Fan Rusak',
      category: 'Case Fans',
      nominal: -15,
      partId: 12,
      partName: 'Arctic P12 PWM Fan',
      partCategory: 'Case Fans',
      qty: -1,
      unitPrice: 15,
      usageContext: 'koreksi',
      notes: 'Rusak saat uji coba fan hub',
      isPaid: true,
    },
    {
      id: 43,
      date: d(0),
      type: 'pembelian_pc_bekas',
      description: 'Beli PC Bekas Rusak: PC Bekas Office Dell OptiPlex',
      category: 'PC Bekas',
      nominal: 280,
      usedPcId: 1,
      notes: 'PSU mati & perlu pembersihan debu',
      isPaid: true,
    },
  ];

  const usedPcs: UsedPcRecord[] = [
    {
      id: 1,
      name: 'PC Bekas Office Dell OptiPlex',
      damageNotes: 'PSU mati & perlu pembersihan debu',
      purchaseDate: d(0),
      purchasePrice: 280,
      repairPartsCost: 0,
      status: 'pending',
      saleDate: null,
      salePrice: null,
      purchaseTxId: 43,
      saleTxId: null,
    },
  ];

  const serviceOrders: ServiceOrderRecord[] = [
    {
      id: 1,
      orderDate: d(0),
      deadlineDate: d(2),
      customerName: 'Budi Santoso (budi@pcmail.gg)',
      serviceCategory: 'Perbaikan Part',
      jobDescription: 'Upgrade CPU ke Intel Core i5-13600K & bersihkan debu casing',
      status: 'pending',
      completedDate: null,
      serviceFee: null,
      transactionId: null,
      notes: 'Pelanggan via Email #121',
      maxBudget: 380,
      target3dMark: null,
      tasks: [
        { id: 't1-1', label: 'Pasang CPU Intel Core i5-13600K', done: false },
        { id: 't1-2', label: 'Ganti Thermal Paste', done: false },
        { id: 't1-3', label: 'Bersihkan Debu Casing', done: false },
      ],
    },
    {
      id: 2,
      orderDate: d(-1),
      deadlineDate: d(0),
      customerName: 'Rian Pratama (rian.oc@pcmail.gg)',
      serviceCategory: 'Custom Watercooling',
      jobDescription: 'Pasang GPU Waterblock EK-Quantum Vector & flush coolant',
      status: 'in_progress',
      completedDate: null,
      serviceFee: null,
      transactionId: null,
      notes: 'Pelanggan via Email #122',
      maxBudget: 250,
      target3dMark: 18500,
      tasks: [
        { id: 't2-1', label: 'Pasang GPU Waterblock EK-Quantum', done: true },
        { id: 't2-2', label: 'Isi Ulang & Flush Coolant', done: false },
        { id: 't2-3', label: 'Uji Stress Test & 3DMark', done: false },
      ],
    },
    {
      id: 3,
      orderDate: d(0),
      deadlineDate: d(1),
      customerName: 'Fajar Hidayat (Email #118)',
      serviceCategory: 'Perbaikan Part',
      jobDescription: 'Penggantian Prosesor & Stress Test 3DMark',
      status: 'completed',
      completedDate: d(0),
      serviceFee: 460,
      transactionId: 39,
      notes: null,
      maxBudget: 500,
      target3dMark: 14200,
      tasks: [
        { id: 't3-1', label: 'Pasang Prosesor Baru', done: true },
        { id: 't3-2', label: 'Stress Test 3DMark', done: true },
      ],
    },
  ];

  const needsItems: NeedsItemRecord[] = [
    {
      id: 1,
      jobType: 'servis',
      orderId: 1,
      customerLabel: 'Budi Santoso (budi@pcmail.gg)',
      category: 'CPU',
      partName: 'Intel Core i5-13600K',
      qty: 1,
      action: 'pending',
      buyPrice: 310,
      status: 'pending',
    },
    {
      id: 2,
      jobType: 'servis',
      orderId: 2,
      customerLabel: 'Rian Pratama (rian.oc@pcmail.gg)',
      category: 'GPU Block',
      partName: 'EK-Quantum Vector GPU Block',
      qty: 1,
      action: 'pending',
      buyPrice: 185,
      status: 'pending',
    },
    {
      id: 3,
      jobType: 'rakit',
      customerLabel: 'PC Office - Pak Hendra',
      category: 'RAM',
      partName: 'Corsair Vengeance 16GB DDR5',
      qty: 2,
      action: 'pending',
      buyPrice: 75,
      status: 'pending',
    },
    {
      id: 4,
      jobType: 'rekondisi',
      customerLabel: 'PC Bekas Office Dell OptiPlex',
      usedPcId: 1,
      category: 'PSU',
      partName: 'Corsair RM750e 750W',
      qty: 1,
      action: 'pending',
      buyPrice: 105,
      status: 'pending',
    },
  ];

  const recipes: BuildRecipeRecord[] = [
    {
      id: 1,
      name: 'PC Gaming Mid-Range 1080p',
      description: 'Rakitan populer untuk orderan gaming esports & AAA 1080p High.',
      defaultMarginPercent: 22,
      items: [
        { category: 'CPU', partName: 'Intel Core i5-13600K', qty: 1 },
        { category: 'Motherboards', partName: 'MSI MAG B760 Tomahawk', qty: 1 },
        { category: 'RAM', partName: 'Corsair Vengeance 16GB DDR5', qty: 2 },
        { category: 'GPU', partName: 'NVIDIA RTX 4060 Ti', qty: 1 },
        { category: 'M.2 Storage', partName: 'Samsung 990 Pro 1TB', qty: 1 },
        { category: 'PSU', partName: 'Corsair RM750e 750W', qty: 1 },
        { category: 'Cases', partName: 'NZXT H5 Flow', qty: 1 },
        { category: 'CPU Cooling', partName: 'DeepCool AK620', qty: 1 },
      ],
    },
    {
      id: 2,
      name: 'Workstation Creator RTX 4070 Super',
      description: 'Build performa tinggi untuk rendering 3D & editing 4K.',
      defaultMarginPercent: 25,
      items: [
        { category: 'CPU', partName: 'AMD Ryzen 7 7800X3D', qty: 1 },
        { category: 'Motherboards', partName: 'ASUS TUF B650-PLUS', qty: 1 },
        { category: 'RAM', partName: 'Corsair Vengeance 16GB DDR5', qty: 2 },
        { category: 'GPU', partName: 'NVIDIA RTX 4070 Super', qty: 1 },
        { category: 'M.2 Storage', partName: 'Samsung 990 Pro 1TB', qty: 2 },
        { category: 'PSU', partName: 'Corsair RM750e 750W', qty: 1 },
        { category: 'Cases', partName: 'NZXT H5 Flow', qty: 1 },
        { category: 'CPU Cooling', partName: 'DeepCool AK620', qty: 1 },
      ],
    },
  ];

  const savedCharts: SavedChartRecord[] = [
    {
      id: 1,
      title: 'Tren Pendapatan per Jenis',
      config: {
        source: 'pendapatan',
        chartType: 'stacked_bar',
        period: '30d',
        groupBy: 'weekly',
        splitBy: 'revenue_type',
        comparePrevious: false,
        top10: false,
        showLabels: false,
        primaryColor: '#38BDF8',
      },
      isPinned: true,
      pinOrder: 1,
    },
    {
      id: 2,
      title: 'Pergerakan Saldo Kas',
      config: {
        source: 'saldo_kas',
        chartType: 'area',
        period: '30d',
        groupBy: 'daily',
        splitBy: 'none',
        comparePrevious: false,
        top10: false,
        showLabels: false,
        primaryColor: '#10B981',
      },
      isPinned: true,
      pinOrder: 2,
    },
    {
      id: 3,
      title: 'Nilai Persediaan per Kategori',
      config: {
        source: 'nilai_persediaan',
        chartType: 'horizontal_bar',
        period: '30d',
        groupBy: 'daily',
        splitBy: 'category',
        comparePrevious: false,
        top10: true,
        showLabels: true,
        primaryColor: '#06B6D4',
      },
      isPinned: false,
      pinOrder: 3,
    },
  ];

  const shopListings: ShopDisplayPcRecord[] = [
    {
      id: 1,
      sourceType: 'rakit',
      name: 'Workstation Creator #PC-02',
      partsSummary:
        'AMD Ryzen 7 7800X3D, ASUS TUF B650-PLUS, RTX 4070 Super, 2x Samsung 990 Pro 1TB, 2x Corsair RM750e 750W, NZXT H5 Flow, DeepCool AK620, 3x Arctic P12 PWM',
      costBasis: 1870,
      listingPrice: 2350,
      listedDate: d(0),
      usedPcId: null,
      status: 'listed',
      saleDate: null,
      saleTxId: null,
      restoreItems: [
        {
          category: 'CPU',
          partName: 'AMD Ryzen 7 7800X3D',
          qty: 1,
          buyPrice: 420,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'Motherboards',
          partName: 'ASUS TUF B650-PLUS',
          qty: 1,
          buyPrice: 225,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'GPU',
          partName: 'NVIDIA RTX 4070 Super',
          qty: 1,
          buyPrice: 590,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'M.2 Storage',
          partName: 'Samsung 990 Pro 1TB',
          qty: 2,
          buyPrice: 110,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'PSU',
          partName: 'Corsair RM750e 750W',
          qty: 2,
          buyPrice: 105,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'Cases',
          partName: 'NZXT H5 Flow',
          qty: 1,
          buyPrice: 95,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'CPU Cooling',
          partName: 'DeepCool AK620',
          qty: 1,
          buyPrice: 65,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
        {
          category: 'Case Fans',
          partName: 'Arctic P12 PWM Fan',
          qty: 3,
          buyPrice: 15,
          recipeId: 2,
          recipeName: 'Workstation Creator RTX 4070 Super',
          customerLabel: 'Workstation Creator #PC-02',
        },
      ],
    },
  ];

  const notes: WorkshopNoteRecord[] = [
    {
      id: 1,
      date: d(0),
      title: 'Cek EK-Quantum Vector GPU Block untuk Rian',
      content:
        'Stok blok GPU watercooling sedang 0. Segera masukkan ke Cart Toko Part Watercool agar order custom loop Rian Pratama selesai tepat waktu.',
      category: 'belanja',
      isPinned: true,
      isDone: false,
      updatedAt: `${d(0)}T09:30:00.000Z`,
    },
    {
      id: 2,
      date: d(0),
      title: 'Etalase Toko: Workstation Creator #PC-02',
      content:
        'Workstation Creator #PC-02 sudah selesai dirakit dan dipajang di toko seharga $2,350. Pendapatan dagang masuk ke Kas saat unit terjual mulai hari kerja berikutnya.',
      category: 'keuangan',
      isPinned: false,
      isDone: false,
      updatedAt: `${d(0)}T14:15:00.000Z`,
    },
    {
      id: 3,
      date: d(0),
      title: 'Test Stress 3DMark Dell OptiPlex Rekondisi',
      content:
        'Setelah PSU Corsair RM750e terpasang, jalankan OCCT & pembersihan thermal paste sebelum dipindahkan ke status Siap Dijual atau dipajang di toko.',
      category: 'servis',
      isPinned: false,
      isDone: false,
      updatedAt: `${d(0)}T16:00:00.000Z`,
    },
  ];

  return {
    activeSlotId: 1,
    slots: [{ id: 1, name: 'Career Utama' }],
    settings: {
      shopName: 'Bengkel PC Nusantara',
      currencySymbol: '$',
      fastMovingMin: 5,
      mediumMovingMin: 2,
      movementWindowDays: 30,
      currentDate: referenceDate,
      serviceCategories: [...DEFAULT_SERVICE_CATEGORIES],
      serviceTaskPresets: [...SERVICE_ORDER_TASK_PRESETS],
      onboardingCompleted: true,
    },
    parts,
    transactions,
    serviceOrders,
    usedPcs,
    needsItems,
    recipes,
    savedCharts,
    cartItems: [],
    pendingDeliveries: [],
    notes,
    shopListings,
  };
}
