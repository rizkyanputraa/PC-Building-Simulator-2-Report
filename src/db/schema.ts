import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface RecipePartItem {
  category: string;
  partName: string;
  qty: number;
}

export interface ServiceOrderTask {
  id: string;
  label: string;
  done: boolean;
}

export interface PendingDeliveryItemData {
  partId?: number | null;
  partName: string;
  category: string;
  qty: number;
  unitPrice: number;
  needsItemId?: number | null;
  customerLabel?: string | null;
  purchaseTarget?: 'inventory' | 'equipment';
}

export interface RestoreBuildPartSnapshot {
  category: string;
  partName: string;
  qty: number;
  buyPrice?: number | null;
  recipeId?: number | null;
  recipeName?: string | null;
  customerLabel?: string | null;
}

export interface ChartConfigData {
  source:
    | 'pendapatan'
    | 'hpp'
    | 'laba_kotor'
    | 'laba_bersih'
    | 'laba_kotor_vs_bersih'
    | 'biaya_ongkir'
    | 'saldo_kas'
    | 'nilai_persediaan'
    | 'jumlah_stok'
    | 'pergerakan_part'
    | 'pemakaian_part';
  chartType: 'line' | 'bar' | 'stacked_bar' | 'horizontal_bar' | 'pie' | 'doughnut' | 'area';
  period: '7d' | '30d' | '3m' | 'ytd' | 'custom';
  customStart?: string;
  customEnd?: string;
  groupBy: 'daily' | 'weekly' | 'monthly';
  splitBy: 'none' | 'revenue_type' | 'category' | 'part';
  comparePrevious: boolean;
  top10: boolean;
  showLabels: boolean;
  primaryColor: string;
  inventoryCategoryFilter?: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const saveSlots = pgTable('save_slots', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const workshopSettings = pgTable('workshop_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  shopName: text('shop_name').notNull().default('Bengkel PC Nusantara'),
  currencySymbol: text('currency_symbol').notNull().default('$'),
  fastMovingMin: integer('fast_moving_min').notNull().default(5),
  mediumMovingMin: integer('medium_moving_min').notNull().default(2),
  movementWindowDays: integer('movement_window_days').notNull().default(30),
  currentDate: text('current_date').notNull().default('2022-10-11'),
  serviceCategoriesJson: jsonb('service_categories_json').$type<string[]>(),
  serviceTaskPresetsJson: jsonb('service_task_presets_json').$type<string[]>(),
  onboardingCompleted: boolean('onboarding_completed').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const parts = pgTable('parts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull(),
  buyPrice: integer('buy_price').notNull().default(0),
  stock: integer('stock').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const transactions = pgTable('transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  date: text('date').notNull(), // YYYY-MM-DD
  type: text('type').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull(),
  nominal: integer('nominal').notNull(),
  partId: integer('part_id').references(() => parts.id, { onDelete: 'set null' }),
  partName: text('part_name'),
  partCategory: text('part_category'),
  qty: integer('qty'),
  unitPrice: integer('unit_price'),
  usageContext: text('usage_context'),
  isPaid: boolean('is_paid').notNull().default(true),
  paidDate: text('paid_date'),
  usedPcId: integer('used_pc_id'),
  orderId: integer('order_id'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const serviceOrders = pgTable('service_orders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  orderDate: text('order_date').notNull(),
  deadlineDate: text('deadline_date'),
  customerName: text('customer_name').notNull(),
  serviceCategory: text('service_category').notNull(),
  jobDescription: text('job_description').notNull(),
  status: text('status').notNull().default('pending'),
  completedDate: text('completed_date'),
  serviceFee: integer('service_fee'),
  transactionId: integer('transaction_id'),
  notes: text('notes'),
  maxBudget: integer('max_budget'),
  target3dMark: integer('target_3dmark'),
  tasksJson: jsonb('tasks_json').$type<ServiceOrderTask[]>(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const usedPcs = pgTable('used_pcs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  damageNotes: text('damage_notes'),
  purchaseDate: text('purchase_date').notNull(),
  purchasePrice: integer('purchase_price').notNull(),
  repairPartsCost: integer('repair_parts_cost').notNull().default(0),
  status: text('status').notNull().default('pending'),
  saleDate: text('sale_date'),
  salePrice: integer('sale_price'),
  purchaseTxId: integer('purchase_tx_id'),
  saleTxId: integer('sale_tx_id'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const needsItems = pgTable('needs_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  batchId: text('batch_id'),
  recipeId: integer('recipe_id'),
  recipeName: text('recipe_name'),
  jobType: text('job_type').notNull().default('servis'),
  customerLabel: text('customer_label'),
  usedPcId: integer('used_pc_id'),
  orderId: integer('order_id'),
  category: text('category').notNull(),
  partName: text('part_name').notNull(),
  qty: integer('qty').notNull(),
  action: text('action').notNull().default('pending'),
  buyPrice: integer('buy_price'),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const buildRecipes = pgTable('build_recipes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  defaultMarginPercent: integer('default_margin_percent').notNull().default(20),
  itemsJson: jsonb('items_json').$type<RecipePartItem[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const savedCharts = pgTable('saved_charts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  configJson: jsonb('config_json').$type<ChartConfigData>().notNull(),
  isPinned: boolean('is_pinned').notNull().default(false),
  pinOrder: integer('pin_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow(),
});

export const cartItems = pgTable('cart_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  partId: integer('part_id').references(() => parts.id, { onDelete: 'set null' }),
  partName: text('part_name').notNull(),
  category: text('category').notNull(),
  qty: integer('qty').notNull(),
  unitPrice: integer('unit_price').notNull(),
  needsItemId: integer('needs_item_id'),
  customerLabel: text('customer_label'),
  purchaseTarget: text('purchase_target').notNull().default('inventory'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const pendingDeliveries = pgTable('pending_deliveries', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  orderDate: text('order_date').notNull(),
  arrivalDate: text('arrival_date').notNull(),
  deliveryType: text('delivery_type').notNull().default('next_day'),
  shippingFee: integer('shipping_fee').notNull().default(0),
  status: text('status').notNull().default('in_transit'),
  itemsJson: jsonb('items_json').$type<PendingDeliveryItemData[]>().notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const workshopNotes = pgTable('workshop_notes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  category: text('category').notNull().default('umum'),
  isPinned: boolean('is_pinned').notNull().default(false),
  isDone: boolean('is_done').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const shopListings = pgTable('shop_listings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slotId: integer('slot_id').references(() => saveSlots.id, { onDelete: 'cascade' }),
  sourceType: text('source_type').notNull(), // 'rakit' | 'rekondisi'
  name: text('name').notNull(),
  partsSummary: text('parts_summary').notNull().default(''),
  costBasis: integer('cost_basis').notNull().default(0),
  listingPrice: integer('listing_price').notNull().default(0),
  listedDate: text('listed_date').notNull(),
  usedPcId: integer('used_pc_id'),
  status: text('status').notNull().default('listed'), // 'listed' | 'sold'
  saleDate: text('sale_date'),
  saleTxId: integer('sale_tx_id'),
  restoreItemsJson: jsonb('restore_items_json').$type<RestoreBuildPartSnapshot[]>(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  saveSlots: many(saveSlots),
  settings: many(workshopSettings),
  parts: many(parts),
  transactions: many(transactions),
  serviceOrders: many(serviceOrders),
  usedPcs: many(usedPcs),
  needsItems: many(needsItems),
  buildRecipes: many(buildRecipes),
  savedCharts: many(savedCharts),
  cartItems: many(cartItems),
  pendingDeliveries: many(pendingDeliveries),
  workshopNotes: many(workshopNotes),
  shopListings: many(shopListings),
}));

