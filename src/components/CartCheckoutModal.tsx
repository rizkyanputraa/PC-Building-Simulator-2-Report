import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Calendar,
  Check,
  Droplets,
  Minus,
  Package,
  Plus,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  computeBalanceSheet,
  computeCartCheckoutSummary,
  isEquipmentCartItem,
  type CartDeliveryChoice,
} from '../lib/accounting.ts';
import {
  CUSTOM_CABLE_CATEGORY,
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  SAME_DAY_SHIPPING_FEE,
  addDaysISO,
  addWorkingDaysISO,
  getPartStoreType,
  isWeekendISO,
  type CartPurchaseTarget,
  type PartDeliveryType,
  type PartStoreType,
} from '../lib/constants.ts';
import { getPartStoreMetaLocalized } from '../lib/i18n.ts';
import type { CartItemRecord, WorkshopState } from '../lib/seedData.ts';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLanguage } from './LanguageContext.tsx';
import { Modal } from './Modal.tsx';
import {
  AnimatedNumber,
  IOS_EASE,
  IOS_SNAPPY_SPRING,
  MarqueeText,
  ValidationErrorBanner,
} from './MotionPrimitives.tsx';
import { SearchablePartSelect } from './SearchablePartSelect.tsx';
import { SimilarPartWarning } from './SimilarPartWarning.tsx';

interface CartCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  state: WorkshopState;
  onAddToCart: (input: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
    needsItemId?: number | null;
    customerLabel?: string | null;
    purchaseTarget?: CartPurchaseTarget;
  }) => Promise<void>;
  onUpdateCartItem: (
    cartId: number,
    patch: { qty?: number; unitPrice?: number }
  ) => Promise<void>;
  onRemoveCartItem: (cartId: number) => Promise<void>;
  onClearCart: () => Promise<void>;
  onCheckoutCart: (deliveryChoice: CartDeliveryChoice) => Promise<void>;
  onCancelPendingDelivery: (deliveryId: number) => Promise<void>;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

interface CartItemRowProps {
  item: CartItemRecord;
  sym: string;
  disabled: boolean;
  onUpdate: (cartId: number, patch: { qty?: number; unitPrice?: number }) => Promise<void>;
  onRemove: (cartId: number) => Promise<void>;
}

function CartItemRow({ item, sym, disabled, onUpdate, onRemove }: CartItemRowProps) {
  const { tx, formatMoney } = useLanguage();
  const [qtyStr, setQtyStr] = useState(String(item.qty));
  const [priceStr, setPriceStr] = useState(String(item.unitPrice));

  useEffect(() => {
    setQtyStr(String(item.qty));
    setPriceStr(String(item.unitPrice));
  }, [item.qty, item.unitPrice]);

  const commitQty = async (nextVal: number) => {
    const clean = Math.max(1, Math.round(nextVal || 1));
    setQtyStr(String(clean));
    if (clean !== item.qty) {
      await onUpdate(item.id, { qty: clean });
    }
  };

  const commitPrice = async (nextVal: number) => {
    const clean = Math.round(nextVal);
    if (!Number.isFinite(clean) || clean <= 0) {
      setPriceStr(String(item.unitPrice));
      return;
    }
    setPriceStr(String(clean));
    if (clean !== item.unitPrice) {
      await onUpdate(item.id, { unitPrice: clean });
    }
  };

  const isEquipment = isEquipmentCartItem(item);

  return (
    <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <MarqueeText as="p" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {item.partName}
          </MarqueeText>
          {isEquipment && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25 shrink-0">
              {tx('Peralatan · Non-Stok', 'Equipment · Non-Stock')}
            </span>
          )}
        </div>
        <MarqueeText as="p" className="text-xs text-slate-500 dark:text-slate-400">
          {item.category}
          {item.customerLabel ? ` · ${tx('Untuk', 'For')}: ${item.customerLabel}` : ''}
        </MarqueeText>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D]">
          <button
            type="button"
            disabled={disabled || item.qty <= 1}
            onClick={() => commitQty(item.qty - 1)}
            aria-label={tx(`Kurangi jumlah ${item.partName}`, `Decrease quantity for ${item.partName}`)}
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-all active:scale-90"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <input
            type="number"
            min="1"
            value={qtyStr}
            onChange={(e) => setQtyStr(e.target.value)}
            onBlur={() => commitQty(Number(qtyStr))}
            aria-label={tx(`Jumlah ${item.partName}`, `Quantity ${item.partName}`)}
            className="font-num w-12 bg-transparent text-center text-xs font-semibold text-slate-900 dark:text-slate-100 py-1 focus:outline-none"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => commitQty(item.qty + 1)}
            aria-label={tx(`Tambah jumlah ${item.partName}`, `Increase quantity for ${item.partName}`)}
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-all active:scale-90"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2 py-1">
          <span className="text-[11px] font-medium text-slate-400">{sym}</span>
          <input
            type="number"
            min="1"
            value={priceStr}
            onChange={(e) => setPriceStr(e.target.value)}
            onBlur={() => commitPrice(Number(priceStr))}
            aria-label={tx(`Harga beli satuan ${item.partName}`, `Unit purchase price ${item.partName}`)}
            className="font-num w-16 bg-transparent text-right text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
          />
        </div>

        <div className="text-right min-w-[76px]">
          <p className="font-num text-xs font-bold text-slate-900 dark:text-slate-100">
            <AnimatedNumber
              value={item.qty * item.unitPrice}
              formatter={(v) => formatMoney(v, sym)}
            />
          </p>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onRemove(item.id)}
          aria-label={tx(`Hapus ${item.partName} dari keranjang`, `Remove ${item.partName} from cart`)}
          className="p-1.5 rounded-md text-rose-500 hover:bg-rose-500/10 disabled:opacity-40 transition-all active:scale-90"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface StoreCartSectionProps {
  storeType: PartStoreType;
  items: CartItemRecord[];
  subtotal: number;
  units: number;
  delivery: PartDeliveryType;
  onChangeDelivery: (next: PartDeliveryType) => void;
  shippingFee: number;
  activeDate: string;
  nextArrivalDate: string;
  nextDaySkipsWeekend: boolean;
  sym: string;
  disabled: boolean;
  onUpdateItem: (cartId: number, patch: { qty?: number; unitPrice?: number }) => Promise<void>;
  onRemoveItem: (cartId: number) => Promise<void>;
}

function StoreCartSection({
  storeType,
  items,
  subtotal,
  units,
  delivery,
  onChangeDelivery,
  shippingFee,
  activeDate,
  nextArrivalDate,
  nextDaySkipsWeekend,
  sym,
  disabled,
  onUpdateItem,
  onRemoveItem,
}: StoreCartSectionProps) {
  const prefersReduced = useReducedMotion();
  const { lang, tx, formatDate, formatMoney } = useLanguage();
  const meta = getPartStoreMetaLocalized(storeType, lang);
  const isWatercool = storeType === 'watercool';
  const isCustomCables = storeType === 'custom_cables';
  const accentBorder = isCustomCables
    ? 'border-violet-500/30 dark:border-violet-500/25'
    : isWatercool
      ? 'border-cyan-500/30 dark:border-cyan-500/25'
      : 'border-sky-500/30 dark:border-sky-500/25';
  const headerBg = isCustomCables
    ? 'bg-violet-500/8 border-b border-violet-500/20'
    : isWatercool
      ? 'bg-cyan-500/8 border-b border-cyan-500/20'
      : 'bg-sky-500/8 border-b border-sky-500/20';

  return (
    <section
      className={`rounded-xl border ${accentBorder} bg-white dark:bg-[#111827] overflow-hidden`}
    >
      <div className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${headerBg}`}>
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${
              isCustomCables
                ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400'
                : isWatercool
                  ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                  : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
            }`}
          >
            {isCustomCables ? (
              <Cable className="h-3.5 w-3.5" />
            ) : isWatercool ? (
              <Droplets className="h-3.5 w-3.5" />
            ) : (
              <Store className="h-3.5 w-3.5" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {meta.label}{' '}
              <span className="font-num font-semibold text-slate-500 dark:text-slate-400">
                ({items.length} {tx('jenis', 'types')} · {units} {tx('unit', 'units')})
              </span>
            </h5>
            <MarqueeText as="p" className="text-[10px] text-slate-500 dark:text-slate-400">
              {meta.description}
            </MarqueeText>
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            {tx('Subtotal + Ongkir', 'Subtotal + Shipping')}
          </p>
          <p className="font-num text-xs font-bold text-slate-900 dark:text-slate-100">
            <AnimatedNumber
              value={subtotal + shippingFee}
              formatter={(v) => formatMoney(v, sym)}
            />
          </p>
        </div>
      </div>

      {/* Store Items */}
      <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 max-h-48 overflow-y-auto">
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.div
              key={item.id}
              layout={!prefersReduced}
              initial={prefersReduced ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: IOS_EASE }}
              className="overflow-hidden"
            >
              <CartItemRow
                item={item}
                sym={sym}
                disabled={disabled}
                onUpdate={onUpdateItem}
                onRemove={onRemoveItem}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Store-specific Delivery Selector */}
      <div className="border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B111D] p-3 space-y-2">
        <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {tx(`Pengiriman ${meta.label}`, `${meta.label} Delivery`)}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label
            htmlFor={`delivery-${storeType}-next-day`}
            className={`relative overflow-hidden rounded-lg border p-2.5 cursor-pointer transition-all active:scale-[0.99] flex items-start gap-2 ${
              delivery === 'next_day'
                ? 'border-sky-500/70'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            {delivery === 'next_day' && (
              <motion.span
                layoutId={`cart-delivery-active-${storeType}`}
                transition={IOS_SNAPPY_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-lg bg-sky-500/10 ring-1 ring-inset ring-sky-500/45"
              />
            )}
            <input
              id={`delivery-${storeType}-next-day`}
              type="radio"
              name={`cart-delivery-${storeType}`}
              checked={delivery === 'next_day'}
              onChange={() => onChangeDelivery('next_day')}
              className="relative z-10 mt-0.5 accent-sky-600"
            />
            <div className="relative z-10 min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-slate-100">
                  <Truck className="h-3.5 w-3.5 text-sky-500" />
                  <span>Next Day</span>
                </span>
                <span className="font-num font-bold text-emerald-600 dark:text-emerald-400">
                  {tx('Gratis', 'Free')}
                </span>
              </div>
              <p className="text-[10px] font-num text-sky-600 dark:text-sky-400 mt-0.5">
                {tx('Tiba', 'Arrives')}: {formatDate(nextArrivalDate, true)}
                {nextDaySkipsWeekend ? tx(' (Sab/Min tutup)', ' (Closed Sat/Sun)') : ''}
              </p>
            </div>
          </label>

          <label
            htmlFor={`delivery-${storeType}-same-day`}
            className={`relative overflow-hidden rounded-lg border p-2.5 cursor-pointer transition-all active:scale-[0.99] flex items-start gap-2 ${
              delivery === 'same_day'
                ? 'border-amber-500/70'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            {delivery === 'same_day' && (
              <motion.span
                layoutId={`cart-delivery-active-${storeType}`}
                transition={IOS_SNAPPY_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-lg bg-amber-500/10 ring-1 ring-inset ring-amber-500/45"
              />
            )}
            <input
              id={`delivery-${storeType}-same-day`}
              type="radio"
              name={`cart-delivery-${storeType}`}
              checked={delivery === 'same_day'}
              onChange={() => onChangeDelivery('same_day')}
              className="relative z-10 mt-0.5 accent-amber-500"
            />
            <div className="relative z-10 min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-slate-100">
                  <Zap className="h-3.5 w-3.5 text-amber-500" />
                  <span>Same Day</span>
                </span>
                <span className="font-num font-bold text-amber-600 dark:text-amber-400">
                  +{formatMoney(SAME_DAY_SHIPPING_FEE, sym)}
                </span>
              </div>
              <p className="text-[10px] font-num text-amber-600 dark:text-amber-400 mt-0.5">
                {tx('Tiba: Hari ini', 'Arrives: Today')} ({formatDate(activeDate, true)})
              </p>
            </div>
          </label>
        </div>
      </div>
    </section>
  );
}

export function CartCheckoutModal({
  open,
  onClose,
  state,
  onAddToCart,
  onUpdateCartItem,
  onRemoveCartItem,
  onClearCart,
  onCheckoutCart,
  onCancelPendingDelivery,
  onNotify,
}: CartCheckoutModalProps) {
  const prefersReduced = useReducedMotion();
  const { lang, tx, formatDate, formatMoney } = useLanguage();
  const sym = state.settings.currencySymbol;
  const activeDate = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const isClosedToday = isWeekendISO(activeDate);

  const [standardDelivery, setStandardDelivery] = useState<PartDeliveryType>('next_day');
  const [watercoolDelivery, setWatercoolDelivery] = useState<PartDeliveryType>('next_day');
  const [customCablesDelivery, setCustomCablesDelivery] = useState<PartDeliveryType>('next_day');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Quick-add inside Cart
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickAddMode, setQuickAddMode] = useState<'inventory' | 'equipment_part' | 'custom_cables'>('inventory');
  const [selectedPartId, setSelectedPartId] = useState<string>('NEW');
  const [newPartName, setNewPartName] = useState('');
  const [partCategory, setPartCategory] = useState<string>(PART_CATEGORIES[0]);
  const [addQty, setAddQty] = useState('1');
  const [addPrice, setAddPrice] = useState('');
  const [addingItem, setAddingItem] = useState(false);

  const cartItems = state.cartItems || [];
  const inTransitDeliveries = useMemo(
    () => (state.pendingDeliveries || []).filter((d) => d.status === 'in_transit'),
    [state.pendingDeliveries]
  );

  const balanceSheet = useMemo(
    () => computeBalanceSheet(state.transactions),
    [state.transactions]
  );

  const nextArrivalDate = useMemo(() => addWorkingDaysISO(activeDate, 1), [activeDate]);
  const nextDaySkipsWeekend = useMemo(
    () => addDaysISO(activeDate, 1) !== nextArrivalDate,
    [activeDate, nextArrivalDate]
  );

  const summary = useMemo(
    () =>
      computeCartCheckoutSummary(
        cartItems,
        {
          standard: standardDelivery,
          watercool: watercoolDelivery,
          custom_cables: customCablesDelivery,
        },
        balanceSheet.kas
      ),
    [cartItems, standardDelivery, watercoolDelivery, customCablesDelivery, balanceSheet.kas]
  );

  const inTransitCommitment = useMemo(
    () =>
      inTransitDeliveries.reduce(
        (sum, del) =>
          sum + del.items.reduce((s, it) => s + it.qty * it.unitPrice, 0) + (del.shippingFee || 0),
        0
      ),
    [inTransitDeliveries]
  );

  const quickAddStoreType = useMemo<PartStoreType>(() => {
    if (quickAddMode === 'custom_cables') return 'custom_cables';
    const matched =
      selectedPartId && selectedPartId !== 'NEW'
        ? state.parts.find((p) => p.id === Number(selectedPartId))
        : undefined;
    return getPartStoreType(matched?.category || partCategory);
  }, [quickAddMode, selectedPartId, state.parts, partCategory]);

  useEffect(() => {
    if (open) {
      setModalError(null);
      if (cartItems.length === 0 && inTransitDeliveries.length === 0) {
        setShowQuickAdd(true);
      }
    }
  }, [open, cartItems.length, inTransitDeliveries.length]);

  const handleSelectQuickPart = (val: string, _part?: unknown, typedNewName?: string) => {
    setSelectedPartId(val);
    if (val === 'NEW' || val === '') {
      setAddPrice('');
      if (val === 'NEW' && typedNewName) {
        setNewPartName(typedNewName);
      }
      return;
    }
    const found = state.parts.find((p) => p.id === Number(val));
    if (found) {
      setPartCategory(found.category);
      setAddPrice(String(found.buyPrice));
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const isCustomCable = quickAddMode === 'custom_cables';
    const isEquipmentPart = quickAddMode === 'equipment_part';
    const matched =
      !isCustomCable && selectedPartId && selectedPartId !== 'NEW'
        ? state.parts.find((p) => p.id === Number(selectedPartId))
        : undefined;
    const finalName = isCustomCable ? newPartName.trim() : matched?.name || newPartName.trim();
    if (!finalName) {
      setModalError(
        isCustomCable
          ? tx('Masukkan nama kabel kustom terlebih dahulu.', 'Enter custom cable name first.')
          : tx(
              'Pilih komponen atau ketik nama komponen baru terlebih dahulu.',
              'Please select a component or enter a new component name first.'
            )
      );
      return;
    }

    const parsedQty = Math.max(1, Math.floor(Number(addQty) || 1));
    const parsedPrice = Math.round(Number(addPrice) || 0);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setModalError(
        tx(
          `Masukkan harga beli per unit (> 0) untuk "${finalName}".`,
          `Enter a unit purchase price (> 0) for "${finalName}".`
        )
      );
      return;
    }

    const resolvedCategory = isCustomCable
      ? CUSTOM_CABLE_CATEGORY
      : matched?.category || partCategory;
    const targetStore = getPartStoreType(resolvedCategory);
    const purchaseTarget: CartPurchaseTarget =
      isCustomCable || isEquipmentPart ? 'equipment' : 'inventory';

    setAddingItem(true);
    try {
      await onAddToCart({
        partId: purchaseTarget === 'equipment' ? null : (matched?.id ?? null),
        partName: finalName,
        category: resolvedCategory,
        qty: parsedQty,
        unitPrice: parsedPrice,
        purchaseTarget,
      });
      setNewPartName('');
      setAddQty('1');
      if (selectedPartId === 'NEW' || isCustomCable) setAddPrice('');
      setShowQuickAdd(false);
      onNotify?.(
        tx(
          `"${finalName}" (${parsedQty}x) masuk ke Keranjang (${getPartStoreMetaLocalized(targetStore, lang).label}${purchaseTarget === 'equipment' ? ' · Peralatan' : ''}).`,
          `"${finalName}" (${parsedQty}x) added to Cart (${getPartStoreMetaLocalized(targetStore, lang).label}${purchaseTarget === 'equipment' ? ' · Equipment' : ''}).`
        )
      );
    } catch (err: any) {
      setModalError(err?.message || tx('Gagal menambahkan komponen ke keranjang.', 'Failed to add component to cart.'));
    } finally {
      setAddingItem(false);
    }
  };

  const handleCheckout = async () => {
    setModalError(null);
    setSubmitting(true);
    const hasStandard = summary.standardItems.length > 0;
    const hasWatercool = summary.watercoolItems.length > 0;
    const hasCustomCables = summary.customCableItems.length > 0;
    const anySameDay =
      (hasStandard && standardDelivery === 'same_day') ||
      (hasWatercool && watercoolDelivery === 'same_day') ||
      (hasCustomCables && customCablesDelivery === 'same_day');
    const allSameDay =
      (!hasStandard || standardDelivery === 'same_day') &&
      (!hasWatercool || watercoolDelivery === 'same_day') &&
      (!hasCustomCables || customCablesDelivery === 'same_day');

    try {
      await onCheckoutCart({
        standard: standardDelivery,
        watercool: watercoolDelivery,
        custom_cables: customCablesDelivery,
      });
      if (allSameDay) {
        onNotify?.(
          tx(
            `Pembelian ${cartItems.length} item selesai (Same Day Delivery, total ongkir ${formatMoney(summary.totalShippingFee, sym)}). Langsung tercatat ke pembukuan!`,
            `Purchase of ${cartItems.length} item(s) completed (Same-Day Delivery, shipping ${formatMoney(summary.totalShippingFee, sym)}). Recorded immediately!`
          ),
          'success'
        );
        onClose();
      } else if (anySameDay) {
        onNotify?.(
          tx(
            `Pembelian diproses! Item Same Day langsung tercatat (ongkir ${formatMoney(summary.totalShippingFee, sym)}), sedangkan Next Day tiba ${formatDate(nextArrivalDate, true)}.`,
            `Order processed! Same-Day items recorded immediately (shipping ${formatMoney(summary.totalShippingFee, sym)}), while Next-Day items arrive ${formatDate(nextArrivalDate, true)}.`
          ),
          'info'
        );
      } else {
        onNotify?.(
          tx(
            `Pesanan ${cartItems.length} item diproses via Next Day Delivery (Gratis Ongkir). Akan tiba pada ${formatDate(nextArrivalDate, true)}.`,
            `Order of ${cartItems.length} item(s) processed via Next-Day Delivery (Free Shipping). Arriving on ${formatDate(nextArrivalDate, true)}.`
          ),
          'info'
        );
      }
    } catch (err: any) {
      setModalError(err?.message || tx('Gagal memproses pembelian keranjang.', 'Failed to process cart checkout.'));
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-xs text-slate-900 dark:text-slate-100';

  const stickyCheckoutFooter =
    cartItems.length > 0 ? (
      <div data-testid="cart-sticky-footer" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {summary.standardItems.length > 0 && (
              <span>
                {getPartStoreMetaLocalized('standard', lang).shortLabel} ({summary.standardUnits}u ·{' '}
                {summary.standardDelivery === 'same_day' ? 'Same Day' : 'Next Day'}):{' '}
                <strong className="font-num text-slate-900 dark:text-slate-100">
                  {formatMoney(summary.standardSubtotal, sym)}
                </strong>
              </span>
            )}
            {summary.watercoolItems.length > 0 && (
              <span>
                {getPartStoreMetaLocalized('watercool', lang).shortLabel} ({summary.watercoolUnits}u ·{' '}
                {summary.watercoolDelivery === 'same_day' ? 'Same Day' : 'Next Day'}):{' '}
                <strong className="font-num text-slate-900 dark:text-slate-100">
                  {formatMoney(summary.watercoolSubtotal, sym)}
                </strong>
              </span>
            )}
            {summary.customCableItems.length > 0 && (
              <span>
                {getPartStoreMetaLocalized('custom_cables', lang).shortLabel} ({summary.customCableUnits}u ·{' '}
                {summary.customCableDelivery === 'same_day' ? 'Same Day' : 'Next Day'}):{' '}
                <strong className="font-num text-slate-900 dark:text-slate-100">
                  {formatMoney(summary.customCableSubtotal, sym)}
                </strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {summary.equipmentSubtotal > 0 && (
              <span className="font-num font-semibold text-violet-600 dark:text-violet-400">
                {tx('Peralatan', 'Equipment')}: {formatMoney(summary.equipmentSubtotal, sym)}
              </span>
            )}
            <span
              className={`font-num font-semibold ${
                summary.totalShippingFee === 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {tx('Ongkir', 'Shipping')}:{' '}
              {summary.totalShippingFee === 0 ? (
                tx('Gratis', 'Free')
              ) : (
                <AnimatedNumber
                  value={summary.totalShippingFee}
                  formatter={(v) => formatMoney(v, sym)}
                />
              )}
              {summary.totalShippingFee > SAME_DAY_SHIPPING_FEE
                ? ` (${Math.round(summary.totalShippingFee / SAME_DAY_SHIPPING_FEE)}×)`
                : ''}
            </span>
          </div>
        </div>

        {/* Compact Cash Before -> After Preview */}
        <div
          className={`rounded-lg border px-3 py-2 grid grid-cols-3 gap-2 text-xs ${
            summary.isCashSufficient
              ? 'border-emerald-500/25 bg-emerald-500/8'
              : 'border-rose-500/35 bg-rose-500/10'
          }`}
        >
          <div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {tx('Kas Saat Ini', 'Current Cash')}
            </p>
            <p className="font-num font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
              <AnimatedNumber
                value={summary.currentCash}
                formatter={(v) => formatMoney(v, sym)}
              />
            </p>
          </div>
          <div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {tx('Total Belanja', 'Cart Total')}
            </p>
            <p className="font-num font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
              <AnimatedNumber
                value={summary.grandTotal}
                formatter={(v) => `-${formatMoney(v, sym)}`}
              />
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {tx('Sisa Kas', 'Cash After')}
            </p>
            <p
              className={`font-num font-bold text-xs sm:text-sm ${
                summary.isCashSufficient
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              <AnimatedNumber
                value={summary.remainingCash}
                formatter={(v) => formatMoney(v, sym)}
              />
            </p>
          </div>
        </div>

        {!summary.isCashSufficient && (
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {tx(
                `Saldo kas kurang ${formatMoney(Math.abs(summary.remainingCash), sym)} untuk menyelesaikan pembelian seluruh komponen pada keranjang ini.`,
                `Cash balance is short by ${formatMoney(Math.abs(summary.remainingCash), sym)} to complete this purchase.`
              )}
            </span>
          </p>
        )}

        {inTransitCommitment > 0 && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-num">
            {tx(
              `Ada ${inTransitDeliveries.length} kiriman Next Day dalam perjalanan (${formatMoney(inTransitCommitment, sym)} · sisa kas akhir est.: ${formatMoney(summary.remainingCash - inTransitCommitment, sym)}).`,
              `${inTransitDeliveries.length} Next-Day order(s) in transit (${formatMoney(inTransitCommitment, sym)} · est. final cash: ${formatMoney(summary.remainingCash - inTransitCommitment, sym)}).`
            )}
          </p>
        )}

        <ValidationErrorBanner error={modalError} />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tx('Total Pembayaran', 'Total Payment')}
            </p>
            <p className="font-num text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
              <AnimatedNumber
                value={summary.grandTotal}
                formatter={(v) => formatMoney(v, sym)}
              />
            </p>
          </div>
          <button
            type="button"
            data-testid="cart-checkout-submit"
            disabled={submitting || isClosedToday}
            onClick={handleCheckout}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-xs font-bold shadow-xs transition-all active:scale-95"
          >
            <Check className="h-4 w-4" />
            <span>
              {submitting
                ? tx('Memproses...', 'Processing...')
                : tx(
                    `Beli (${cartItems.length} Item · ${formatMoney(summary.grandTotal, sym)})`,
                    `Checkout (${cartItems.length} Items · ${formatMoney(summary.grandTotal, sym)})`
                  )}
            </span>
          </button>
        </div>
      </div>
    ) : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tx('Keranjang Pembelian Toko', 'Store Purchase Cart')}
      subtitle={tx(
        'Satu keranjang terintegrasi yang dipisah otomatis per toko (Part Standar, Part Watercool, & Kabel Kustom) dengan ongkos kirim masing-masing.',
        'One unified cart automatically grouped by store (Standard Parts, Watercooling Parts, & Custom Cables) with independent store shipping.'
      )}
      icon={<ShoppingCart className="h-4 w-4" />}
      tone="sky"
      size="2xl"
      titleId="cart-checkout-modal-title"
      closeAriaLabel={tx('Tutup jendela keranjang pembelian', 'Close purchase cart dialog')}
      disableBackdropClose={submitting}
      footer={stickyCheckoutFooter}
    >
      <div className="space-y-4">
        {/* Operating Schedule & Current Cash Strip */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            isClosedToday
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] text-slate-600 dark:text-slate-300'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Calendar className="h-3.5 w-3.5 text-sky-500 shrink-0" />
            <span>
              {tx('Tanggal Aktif', 'Active Date')}:{' '}
              <strong className="font-num text-slate-900 dark:text-slate-100">
                {formatDate(activeDate, true)}
              </strong>
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
            <Wallet className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            <span>
              {tx('Kas Saat Ini', 'Current Cash')}:{' '}
              <strong className="font-num text-slate-900 dark:text-slate-100">
                <AnimatedNumber
                  value={balanceSheet.kas}
                  formatter={(v) => formatMoney(v, sym)}
                />
              </strong>
            </span>
          </span>
        </div>

        {/* Cart Header + Quick Add Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {tx('Isi Keranjang', 'Cart Contents')} ({cartItems.length} {tx('jenis', 'types')} · {summary.totalUnits} {tx('unit', 'units')})
            </h4>
            {cartItems.length > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => onClearCart()}
                className="text-[11px] font-semibold text-rose-500 hover:underline transition-transform active:scale-95"
              >
                {tx('Kosongkan', 'Clear All')}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowQuickAdd((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold transition-all active:scale-95"
          >
            <Plus className={`h-3.5 w-3.5 transition-transform ${showQuickAdd ? 'rotate-45' : ''}`} />
            <span>
              {showQuickAdd
                ? tx('Tutup Formulir Komponen', 'Close Component Form')
                : tx('Tambah Komponen ke Keranjang', 'Add Component to Cart')}
            </span>
          </button>
        </div>

        {/* Inline Quick-Add Part to Cart */}
        <AnimatePresence initial={false}>
          {showQuickAdd && (
            <motion.form
              key="cart-quick-add"
              onSubmit={handleQuickAdd}
              initial={prefersReduced ? false : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: IOS_EASE }}
              className="overflow-hidden rounded-xl border border-sky-500/25 bg-slate-50/90 dark:bg-[#0B111D] p-3.5 space-y-3"
            >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {tx('Tujuan & Toko Pembelian', 'Purchase Purpose & Store')}
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                    quickAddStoreType === 'custom_cables'
                      ? 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                      : quickAddStoreType === 'watercool'
                        ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                        : 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  }`}
                >
                  {tx('Toko', 'Store')}: {getPartStoreMetaLocalized(quickAddStoreType, lang).label}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuickAddMode('inventory')}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                    quickAddMode === 'inventory'
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tx('Stok Persediaan', 'Resale Inventory')}
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAddMode('equipment_part')}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                    quickAddMode === 'equipment_part'
                      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tx('Part PC Sendiri (Peralatan)', 'Own PC Part (Equipment)')}
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAddMode('custom_cables')}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                    quickAddMode === 'custom_cables'
                      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tx('Kabel Kustom (Toko Ke-3)', 'Custom Cables (3rd Store)')}
                </button>
              </div>
            </div>

            {quickAddMode === 'custom_cables' ? (
              <div>
                <label
                  htmlFor="cart-custom-cable-name"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Nama Kabel Kustom (Masuk Akun Peralatan)', 'Custom Cable Name (Recorded as Equipment)')}
                </label>
                <input
                  id="cart-custom-cable-name"
                  type="text"
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  placeholder={tx('Contoh: Kabel PSU Sleeved 24-Pin + GPU 8-Pin', 'e.g. Sleeved 24-Pin ATX + 8-Pin GPU Cables')}
                  className={inputClass}
                />
              </div>
            ) : (
              <>
                <SearchablePartSelect
                  id="cart-part-select"
                  parts={state.parts}
                  value={selectedPartId}
                  onChange={handleSelectQuickPart}
                  currencySymbol={sym}
                  allowNewOption
                  ariaLabel={tx('Pilih Komponen untuk Keranjang', 'Select Component for Cart')}
                />

                {selectedPartId === 'NEW' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="cart-new-name"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {tx('Nama Komponen Baru', 'New Component Name')}
                      </label>
                      <input
                        id="cart-new-name"
                        type="text"
                        value={newPartName}
                        onChange={(e) => setNewPartName(e.target.value)}
                        placeholder={tx('Contoh: Ryzen 5 7600', 'Example: Ryzen 5 7600')}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="cart-new-cat"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {tx('Kategori', 'Category')}
                      </label>
                      <select
                        id="cart-new-cat"
                        value={partCategory}
                        onChange={(e) => setPartCategory(e.target.value)}
                        className={inputClass}
                      >
                        {PART_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c} ({getPartStoreMetaLocalized(getPartStoreType(c), lang).shortLabel})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {selectedPartId === 'NEW' && (
                  <SimilarPartWarning
                    parts={state.parts}
                    candidateName={newPartName}
                    currencySymbol={sym}
                    compact
                    onUseExistingPart={(part) => {
                      setSelectedPartId(String(part.id));
                      setPartCategory(part.category);
                      setAddPrice(String(part.buyPrice));
                      setNewPartName('');
                    }}
                  />
                )}
              </>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label
                  htmlFor="cart-add-qty"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Jumlah (Unit)', 'Quantity (Units)')}
                </label>
                <input
                  id="cart-add-qty"
                  type="number"
                  min="1"
                  value={addQty}
                  onChange={(e) => setAddQty(e.target.value)}
                  className={`font-num ${inputClass}`}
                />
              </div>
              <div>
                <label
                  htmlFor="cart-add-price"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Harga Beli / Unit', 'Unit Purchase Price')} ({sym})
                </label>
                <input
                  id="cart-add-price"
                  type="number"
                  min="1"
                  value={addPrice}
                  onChange={(e) => setAddPrice(e.target.value)}
                  placeholder={tx('Contoh: 120', 'Example: 120')}
                  className={`font-num ${inputClass}`}
                />
              </div>
              <button
                type="submit"
                disabled={addingItem}
                className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold transition-all active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{addingItem ? tx('Menambahkan...', 'Adding...') : tx('Masuk Keranjang', 'Add to Cart')}</span>
              </button>
            </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Store-Separated Items inside 1 Unified Cart */}
        {cartItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-7 px-4 text-center space-y-1.5">
            <ShoppingCart className="h-6 w-6 text-slate-400 mx-auto" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {tx('Keranjang pembelian komponen masih kosong.', 'The component purchase cart is currently empty.')}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tx(
                'Komponen dari Kebutuhan Komponen atau formulir di atas otomatis dipisahkan antara Toko Komponen Standar dan Toko Komponen Watercool sebelum Anda menyelesaikan pembayaran.',
                'Items from Component Needs or the form above are automatically separated into Standard Parts Store and Watercooling Parts Store before checkout.'
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {summary.standardItems.length > 0 && (
              <StoreCartSection
                storeType="standard"
                items={summary.standardItems}
                subtotal={summary.standardSubtotal}
                units={summary.standardUnits}
                delivery={summary.standardDelivery}
                onChangeDelivery={setStandardDelivery}
                shippingFee={summary.standardShippingFee}
                activeDate={activeDate}
                nextArrivalDate={nextArrivalDate}
                nextDaySkipsWeekend={nextDaySkipsWeekend}
                sym={sym}
                disabled={submitting}
                onUpdateItem={onUpdateCartItem}
                onRemoveItem={onRemoveCartItem}
              />
            )}

            {summary.watercoolItems.length > 0 && (
              <StoreCartSection
                storeType="watercool"
                items={summary.watercoolItems}
                subtotal={summary.watercoolSubtotal}
                units={summary.watercoolUnits}
                delivery={summary.watercoolDelivery}
                onChangeDelivery={setWatercoolDelivery}
                shippingFee={summary.watercoolShippingFee}
                activeDate={activeDate}
                nextArrivalDate={nextArrivalDate}
                nextDaySkipsWeekend={nextDaySkipsWeekend}
                sym={sym}
                disabled={submitting}
                onUpdateItem={onUpdateCartItem}
                onRemoveItem={onRemoveCartItem}
              />
            )}

            {summary.customCableItems.length > 0 && (
              <StoreCartSection
                storeType="custom_cables"
                items={summary.customCableItems}
                subtotal={summary.customCableSubtotal}
                units={summary.customCableUnits}
                delivery={summary.customCableDelivery}
                onChangeDelivery={setCustomCablesDelivery}
                shippingFee={summary.customCableShippingFee}
                activeDate={activeDate}
                nextArrivalDate={nextArrivalDate}
                nextDaySkipsWeekend={nextDaySkipsWeekend}
                sym={sym}
                disabled={submitting}
                onUpdateItem={onUpdateCartItem}
                onRemoveItem={onRemoveCartItem}
              />
            )}

            {summary.activeStoreCount === 1 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
                {tx(
                  'Item dipisahkan otomatis berdasarkan toko (Part Standar, Part Watercool, atau Kabel Kustom). Menambah item dari toko lain akan memunculkan bagian toko terpisah.',
                  'Items are grouped automatically by store (Standard Parts, Watercooling Parts, or Custom Cables). Adding items from another store will create a separate store section.'
                )}
              </p>
            )}
          </div>
        )}

        {cartItems.length === 0 && <ValidationErrorBanner error={modalError} />}

        {/* In-Transit Next Day Deliveries */}
        {inTransitDeliveries.length > 0 && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                <Package className="h-3.5 w-3.5" />
                <span>
                  {tx('Dalam Pengiriman Next Day', 'In-Transit Next-Day Deliveries')} ({inTransitDeliveries.length})
                </span>
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {tx('Otomatis masuk Persediaan / Peralatan saat tiba', 'Auto-posted to Inventory / Equipment on arrival')}
              </span>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto">
              <AnimatePresence initial={false}>
                {inTransitDeliveries.map((del) => {
                  const delTotal = del.items.reduce((s, it) => s + it.qty * it.unitPrice, 0);
                  const storeTypes = new Set(del.items.map((it) => getPartStoreType(it.category)));
                  const storeBadge =
                    storeTypes.size === 1
                      ? getPartStoreMetaLocalized(Array.from(storeTypes)[0], lang).label
                      : Array.from(storeTypes)
                          .map((st) => getPartStoreMetaLocalized(st, lang).shortLabel)
                          .join(' & ');
                  return (
                    <motion.div
                      key={del.id}
                      layout={!prefersReduced}
                      initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: IOS_EASE }}
                      className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 space-y-2 overflow-hidden"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-num font-semibold text-slate-800 dark:text-slate-100">
                          {storeBadge} · {tx('Pesan', 'Ordered')} {formatDate(del.orderDate)} → {tx('Tiba', 'Arrives')}{' '}
                          <span className="text-sky-600 dark:text-sky-400">
                            {formatDate(del.arrivalDate, true)}
                          </span>
                        </span>
                        <div className="flex items-center gap-2.5">
                          <span className="font-num font-bold text-slate-900 dark:text-slate-100">
                            {formatMoney(delTotal, sym)} ({tx('Gratis Ongkir', 'Free Shipping')})
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await onCancelPendingDelivery(del.id);
                              onNotify?.(
                                tx('Pengiriman Next Day dibatalkan.', 'Next-Day delivery cancelled.'),
                                'info'
                              );
                            }}
                            className="text-[11px] font-semibold text-rose-500 hover:underline transition-transform active:scale-95"
                          >
                            {tx('Batalkan', 'Cancel')}
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {del.items.map((it, idx) => (
                          <span
                            key={`${del.id}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-200 font-num"
                          >
                            {it.qty}x {it.partName} ({formatMoney(it.unitPrice, sym)})
                          </span>
                        ))}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
