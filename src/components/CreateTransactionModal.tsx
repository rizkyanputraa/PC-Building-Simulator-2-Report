import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Cpu,
  MonitorCog,
  PackagePlus,
  Plus,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  Wallet,
  Wrench,
} from 'lucide-react';
import {
  computeBalanceSheet,
  computeMovementPurchaseRecommendation,
  computePartMovements,
  findPartMovement,
  type MovementStatus,
} from '../lib/accounting.ts';
import {
  CUSTOM_CABLE_CATEGORY,
  DEFAULT_START_DATE_ISO,
  PART_CATEGORIES,
  getPartStoreType,
  type CartPurchaseTarget,
  type TransactionType,
} from '../lib/constants.ts';
import {
  getPartStoreMetaLocalized,
  getTransactionTypeMetaLocalized,
  localizeMovementRecommendation,
} from '../lib/i18n.ts';
import type { NeedsItemRecord, WorkshopState } from '../lib/seedData.ts';
import { useLanguage } from './LanguageContext.tsx';
import { Modal } from './Modal.tsx';
import { MarqueeText, ValidationErrorBanner } from './MotionPrimitives.tsx';
import { SearchablePartNameSelect, SearchablePartSelect } from './SearchablePartSelect.tsx';
import { SimilarPartWarning } from './SimilarPartWarning.tsx';

export interface CreateTransactionInput {
  date: string;
  type: string;
  description: string;
  category: string;
  nominal: number;
  partId?: number | null;
  partName?: string | null;
  partCategory?: string | null;
  qty?: number | null;
  unitPrice?: number | null;
  usageContext?: string | null;
  isPaid?: boolean;
  paidDate?: string | null;
  usedPcId?: number | null;
  usedPcName?: string | null;
  damageNotes?: string | null;
  brokenParts?: Array<{
    category: string;
    partName: string;
    qty: number;
    buyPrice?: number | null;
  }>;
  notes?: string | null;
  usedParts?: Array<{
    partId?: number | null;
    partName?: string | null;
    qty: number;
    usageContext?: string | null;
  }>;
  removeNeedsIds?: number[];
  removeNeedsBatchId?: string | null;
}

interface CreateTransactionModalProps {
  open: boolean;
  onClose: () => void;
  state: WorkshopState;
  initialType?: TransactionType;
  onCreateTransaction: (input: CreateTransactionInput) => Promise<void>;
  onAddToCart?: (item: {
    partId?: number | null;
    partName: string;
    category: string;
    qty: number;
    unitPrice: number;
    purchaseTarget?: CartPurchaseTarget;
  }) => Promise<void>;
  onOpenCart?: () => void;
  onCreated?: () => void;
}

const CREATABLE_TYPES: Array<{
  type: TransactionType;
  shortId: string;
  shortEn: string;
  flow: 'in' | 'out' | 'internal';
  icon: typeof Receipt;
}> = [
  { type: 'penjualan_rakitan', shortId: 'Jual Rakitan', shortEn: 'PC Build Sale', flow: 'in', icon: Cpu },
  { type: 'pembelian_part', shortId: 'Beli Komponen', shortEn: 'Buy Parts', flow: 'out', icon: ShoppingCart },
  { type: 'pemakaian_part', shortId: 'Pakai Komponen', shortEn: 'Use Parts', flow: 'internal', icon: Wrench },
  { type: 'penjualan_part', shortId: 'Jual Komponen', shortEn: 'Sell Parts', flow: 'in', icon: ShoppingBag },
  { type: 'pembelian_pc_bekas', shortId: 'Beli PC Bekas', shortEn: 'Buy Used PC', flow: 'out', icon: MonitorCog },
  { type: 'penjualan_pc_bekas', shortId: 'Jual PC Bekas', shortEn: 'Sell Used PC', flow: 'in', icon: MonitorCog },
  { type: 'pembelian_peralatan', shortId: 'Beli Peralatan', shortEn: 'Buy Equipment', flow: 'out', icon: PackagePlus },
  { type: 'biaya_ongkir', shortId: 'Ongkos Kirim', shortEn: 'Shipping Cost', flow: 'out', icon: Truck },
  { type: 'modal_awal', shortId: 'Modal Awal', shortEn: 'Opening Capital', flow: 'in', icon: Wallet },
];

export function CreateTransactionModal({
  open,
  onClose,
  state,
  initialType = 'penjualan_rakitan',
  onCreateTransaction,
  onAddToCart,
  onOpenCart,
  onCreated,
}: CreateTransactionModalProps) {
  const { lang, tx, formatMoney } = useLanguage();
  const sym = state.settings.currencySymbol;
  const today = state.settings.currentDate || DEFAULT_START_DATE_ISO;
  const [txType, setTxType] = useState<TransactionType>(initialType);
  const [txDate, setTxDate] = useState(today);
  const [txCategory, setTxCategory] = useState('Komputer Rakitan');
  const [txNominal, setTxNominal] = useState('');
  const [selectedPartId, setSelectedPartId] = useState<string>('');
  const [newPartName, setNewPartName] = useState('');
  const [partCategory, setPartCategory] = useState<string>(PART_CATEGORIES[0]);
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [usageContext, setUsageContext] = useState('servis');
  const [partSellMode, setPartSellMode] = useState<'manual' | 'stock'>('manual');
  const [extraSellRows, setExtraSellRows] = useState<
    Array<{
      rowId: number;
      sellMode: 'manual' | 'stock';
      partId: string;
      partName: string;
      partCategory: string;
      qty: string;
      sellTotal: string;
    }>
  >([]);
  const [notes, setNotes] = useState('');

  const [usedPcName, setUsedPcName] = useState('');
  const [selectedUsedPcId, setSelectedUsedPcId] = useState<string>('');
  const [txBrokenParts, setTxBrokenParts] = useState<
    Array<{ rowId: number; category: string; partName: string; qty: string }>
  >([]);
  const [linkedBuildKey, setLinkedBuildKey] = useState<string>('');
  const [equipmentBuyMode, setEquipmentBuyMode] = useState<
    'direct' | 'equipment_part' | 'custom_cables'
  >('direct');

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const unsoldUsedPcs = useMemo(
    () => (state.usedPcs || []).filter((u) => u.status !== 'sold' && u.status !== 'listed'),
    [state.usedPcs]
  );

  const readyBuildBatches = useMemo(() => {
    const groups = new Map<string, { isRecipeBatch: boolean; items: NeedsItemRecord[] }>();
    for (const item of state.needsItems) {
      const itemJob = item.jobType || (item.recipeName ? 'rakit' : 'servis');
      if (item.batchId) {
        const entry = groups.get(item.batchId) || { isRecipeBatch: true, items: [] };
        entry.items.push(item);
        groups.set(item.batchId, entry);
      } else if (itemJob === 'rakit') {
        const key = `rakit:${(item.customerLabel || 'Rakitan Umum').trim().toLowerCase()}`;
        const entry = groups.get(key) || { isRecipeBatch: false, items: [] };
        entry.items.push(item);
        groups.set(key, entry);
      }
    }
    return Array.from(groups.entries())
      .map(([key, group]) => {
        const items = group.items;
        const displayName = items[0]?.customerLabel || items[0]?.recipeName || 'Komputer Rakitan';
        const allCompleted = items.length > 0 && items.every((it) => it.status === 'completed');
        const totalHpp = items.reduce((sum, it) => {
          const matched = state.parts.find(
            (p) => p.name.trim().toLowerCase() === it.partName.trim().toLowerCase()
          );
          const unit = matched?.buyPrice ?? it.buyPrice ?? 0;
          return sum + unit * it.qty;
        }, 0);
        return {
          key,
          isRecipeBatch: group.isRecipeBatch,
          displayName,
          items,
          allCompleted,
          totalHpp,
        };
      })
      .filter((b) => b.allCompleted);
  }, [state.needsItems, state.parts]);

  const handleTypeChange = (nextType: TransactionType) => {
    setTxType(nextType);
    setFormError(null);
    if (nextType === 'penjualan_rakitan') setTxCategory('Komputer Rakitan');
    else if (nextType === 'pembelian_pc_bekas') {
      setTxCategory('PC Bekas');
      setTxBrokenParts([]);
    } else if (nextType === 'penjualan_pc_bekas') {
      setTxCategory('PC Bekas Rekondisi');
      setSelectedUsedPcId(unsoldUsedPcs[0] ? String(unsoldUsedPcs[0].id) : '');
    } else if (nextType === 'pembelian_peralatan') {
      setTxCategory('Peralatan');
      setEquipmentBuyMode('direct');
      setSelectedPartId('NEW');
      setNewPartName('');
      setUnitPrice('');
    }
    else if (nextType === 'biaya_ongkir') setTxCategory('Operasional');
    else if (nextType === 'modal_awal') setTxCategory('Modal');
    else setTxCategory(partCategory);

    if (nextType === 'pemakaian_part') {
      const firstInStock = state.parts.find((p) => p.stock > 0) || state.parts[0];
      if (firstInStock) {
        setSelectedPartId(String(firstInStock.id));
        setPartCategory(firstInStock.category);
        setUnitPrice(String(firstInStock.buyPrice));
      } else {
        setSelectedPartId('');
      }
    } else if (nextType === 'penjualan_part') {
      setPartSellMode('manual');
      setExtraSellRows([]);
      setSelectedPartId('');
      setNewPartName('');
      setPartCategory('Part Bekas');
      setTxCategory('Part Bekas');
      setUnitPrice('');
    } else if (nextType === 'pembelian_part') {
      setSelectedPartId('NEW');
      setUnitPrice('');
    }
    setLinkedBuildKey('');
  };

  const handlePartSellModeChange = (mode: 'manual' | 'stock') => {
    setPartSellMode(mode);
    setFormError(null);
    if (mode === 'manual') {
      setSelectedPartId('');
      setUnitPrice('');
      if (!partCategory) setPartCategory('Part Bekas');
    } else {
      const firstInStock = state.parts.find((p) => p.stock > 0) || state.parts[0];
      if (firstInStock) {
        setSelectedPartId(String(firstInStock.id));
        setPartCategory(firstInStock.category);
        setTxCategory(firstInStock.category);
        setUnitPrice(String(firstInStock.buyPrice));
      } else {
        setSelectedPartId('');
      }
    }
  };

  useEffect(() => {
    if (open) {
      setFormError(null);
      setTxDate(today);
      setTxNominal('');
      setNewPartName('');
      setQty('1');
      setNotes('');
      setUsedPcName('');
      setTxBrokenParts([]);
      setExtraSellRows([]);
      setLinkedBuildKey('');
      setEquipmentBuyMode('direct');
      handleTypeChange(initialType);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialType, today]);

  const currentCash = useMemo(
    () => computeBalanceSheet(state.transactions).kas,
    [state.transactions]
  );

  const partMovements = useMemo(
    () =>
      computePartMovements(
        state.parts,
        state.transactions,
        state.settings,
        txDate || today
      ),
    [state.parts, state.transactions, state.settings, txDate, today]
  );

  const selectedMasterPart = useMemo(() => {
    if (!selectedPartId || selectedPartId === 'NEW') return undefined;
    return state.parts.find((p) => p.id === Number(selectedPartId));
  }, [state.parts, selectedPartId]);

  const selectedPartMovement = useMemo(() => {
    if (!selectedMasterPart) return undefined;
    return findPartMovement(selectedMasterPart.name, partMovements, selectedMasterPart.id);
  }, [selectedMasterPart, partMovements]);

  const restockRecommendation = useMemo(() => {
    if (txType !== 'pembelian_part' || !selectedMasterPart) return undefined;
    const raw = computeMovementPurchaseRecommendation({
      movement: selectedPartMovement,
      currentStock: selectedMasterPart.stock,
      mode: 'restock',
    });
    return localizeMovementRecommendation(raw, lang);
  }, [txType, selectedMasterPart, selectedPartMovement, lang]);

  const handleSelectPart = (val: string, typedNewName?: string) => {
    setSelectedPartId(val);
    if (val === 'NEW') {
      if (typedNewName) setNewPartName(typedNewName);
      return;
    }
    if (val === '') return;
    const part = state.parts.find((p) => p.id === Number(val));
    if (part) {
      setPartCategory(part.category);
      setTxCategory(part.category);
      setUnitPrice(String(part.buyPrice));
    }
  };

  const movementColor = (status: MovementStatus) => {
    if (status === 'Fast Moving') return 'text-emerald-600 dark:text-emerald-400';
    if (status === 'Medium Moving') return 'text-amber-600 dark:text-amber-400';
    return 'text-rose-600 dark:text-rose-400';
  };

  const computedPreviewNominal = useMemo(() => {
    const q = Math.max(1, Math.round(Number(qty) || 1));
    if (
      txType === 'pembelian_part' ||
      (txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct')
    ) {
      return q * Math.max(0, Number(unitPrice) || 0);
    }
    if (txType === 'pemakaian_part') return q * (selectedMasterPart?.buyPrice || 0);
    if (txType === 'penjualan_part') {
      const extraSum = extraSellRows.reduce(
        (sum, r) => sum + Math.max(0, Math.round(Number(r.sellTotal) || 0)),
        0
      );
      return Math.max(0, Math.round(Number(txNominal) || 0)) + extraSum;
    }
    return Math.max(0, Number(txNominal) || 0);
  }, [txType, equipmentBuyMode, qty, unitPrice, selectedMasterPart, txNominal, extraSellRows]);

  const totalPartSellUnits = useMemo(() => {
    if (txType !== 'penjualan_part') return 0;
    const q1 = Math.max(1, Math.round(Number(qty) || 1));
    return (
      q1 +
      extraSellRows.reduce((sum, r) => sum + Math.max(1, Math.round(Number(r.qty) || 1)), 0)
    );
  }, [txType, qty, extraSellRows]);

  const executeSubmit = async (openCartAfter = false) => {
    setFormError(null);
    setSubmitting(true);
    try {
      const parsedQty = Math.max(1, Math.round(Number(qty) || 1));
      const parsedUnit = Number(unitPrice) || 0;
      const isPartBuy = txType === 'pembelian_part';
      const isPartUse = txType === 'pemakaian_part';
      const isPartSell = txType === 'penjualan_part';
      const isManualPartSell = isPartSell && partSellMode === 'manual';
      const isStockPartSell = isPartSell && partSellMode === 'stock';

      const selectedPart =
        !isManualPartSell && selectedPartId && selectedPartId !== 'NEW'
          ? state.parts.find((p) => p.id === Number(selectedPartId))
          : undefined;

      if ((isPartUse || isStockPartSell) && !selectedPart) {
        setFormError(
          tx(
            'Pilih komponen dari Master Komponen terlebih dahulu.',
            'Please select a component from the Parts Catalog first.'
          )
        );
        setSubmitting(false);
        return;
      }

      if (isPartSell) {
        const rawLines = [
          {
            label: tx('Baris 1', 'Line 1'),
            sellMode: partSellMode,
            partId: selectedPartId,
            partName: newPartName,
            partCategory,
            qty: parsedQty,
            sellTotal: Math.round(Number(txNominal) || 0),
          },
          ...extraSellRows.map((r, i) => ({
            label: tx(`Baris ${i + 2}`, `Line ${i + 2}`),
            sellMode: r.sellMode,
            partId: r.partId,
            partName: r.partName,
            partCategory: r.partCategory,
            qty: Math.max(1, Math.round(Number(r.qty) || 1)),
            sellTotal: Math.round(Number(r.sellTotal) || 0),
          })),
        ];

        const plannedStockUsage = new Map<number, number>();
        const payloads: CreateTransactionInput[] = [];

        for (const line of rawLines) {
          if (!Number.isFinite(line.sellTotal) || line.sellTotal <= 0) {
            setFormError(
              tx(
                `${line.label}: Total harga jual harus lebih besar dari 0.`,
                `${line.label}: Total selling price must be greater than 0.`
              )
            );
            setSubmitting(false);
            return;
          }
          if (line.sellMode === 'stock') {
            const master = line.partId
              ? state.parts.find((p) => p.id === Number(line.partId))
              : undefined;
            if (!master) {
              setFormError(
                tx(
                  `${line.label}: Pilih komponen dari Master Komponen terlebih dahulu.`,
                  `${line.label}: Please select a component from the Parts Catalog first.`
                )
              );
              setSubmitting(false);
              return;
            }
            const usedSoFar = plannedStockUsage.get(master.id) ?? 0;
            if (master.stock < usedSoFar + line.qty) {
              setFormError(
                tx(
                  `${line.label}: Stok "${master.name}" tidak mencukupi (tersedia ${master.stock}, total dijual ${usedSoFar + line.qty}).`,
                  `${line.label}: Insufficient stock for "${master.name}" (available ${master.stock}, total sold ${usedSoFar + line.qty}).`
                )
              );
              setSubmitting(false);
              return;
            }
            plannedStockUsage.set(master.id, usedSoFar + line.qty);
            payloads.push({
              date: txDate,
              type: 'penjualan_part',
              description: `${getTransactionTypeMetaLocalized('penjualan_part', lang).shortLabel} ${master.name} (${line.qty}x)`,
              category: master.category,
              nominal: line.sellTotal,
              partId: master.id,
              partName: master.name,
              partCategory: master.category,
              qty: line.qty,
              unitPrice: master.buyPrice,
              usageContext: 'jual',
              isPaid: true,
              paidDate: txDate,
              notes: notes.trim() || null,
            });
          } else {
            const cleanName = line.partName.trim();
            if (!cleanName) {
              setFormError(
                tx(
                  `${line.label}: Masukkan nama komponen bekas atau manual yang dijual.`,
                  `${line.label}: Enter the name of the used or manual component sold.`
                )
              );
              setSubmitting(false);
              return;
            }
            const cleanCat = line.partCategory.trim() || 'Part Bekas';
            payloads.push({
              date: txDate,
              type: 'penjualan_part',
              description: tx(
                `Penjualan Komponen Bekas/Manual: ${cleanName} (${line.qty}x)`,
                `Used/Manual Part Sale: ${cleanName} (${line.qty}x)`
              ),
              category: cleanCat,
              nominal: line.sellTotal,
              partId: null,
              partName: cleanName,
              partCategory: cleanCat,
              qty: line.qty,
              unitPrice: 0,
              usageContext: 'jual_manual',
              isPaid: true,
              paidDate: txDate,
              notes: notes.trim() || null,
            });
          }
        }

        for (const payload of payloads) {
          await onCreateTransaction(payload);
        }

        onCreated?.();
        onClose();
        setSubmitting(false);
        return;
      }

      if (isPartBuy && selectedPartId === 'NEW' && !newPartName.trim()) {
        setFormError(tx('Masukkan nama komponen baru.', 'Enter the new component name.'));
        setSubmitting(false);
        return;
      }

      if (txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct') {
        const isCustomCable = equipmentBuyMode === 'custom_cables';
        const equipPartName = isCustomCable
          ? newPartName.trim()
          : selectedPart?.name || newPartName.trim();
        if (!equipPartName) {
          setFormError(
            isCustomCable
              ? tx('Masukkan nama kabel kustom terlebih dahulu.', 'Enter custom cable name first.')
              : tx('Pilih komponen atau ketik nama komponen untuk PC sendiri.', 'Select or enter a component name.')
          );
          setSubmitting(false);
          return;
        }
        if (!Number.isFinite(parsedUnit) || parsedUnit <= 0) {
          setFormError(tx('Masukkan harga beli per unit (> 0).', 'Enter a unit purchase price (> 0).'));
          setSubmitting(false);
          return;
        }
        const resolvedCat = isCustomCable
          ? CUSTOM_CABLE_CATEGORY
          : selectedPart?.category || partCategory;

        if (onAddToCart) {
          await onAddToCart({
            partId: null,
            partName: equipPartName,
            category: resolvedCat,
            qty: parsedQty,
            unitPrice: Math.round(parsedUnit),
            purchaseTarget: 'equipment',
          });
          onCreated?.();
          onClose();
          if (openCartAfter && onOpenCart) {
            onOpenCart();
          }
          setSubmitting(false);
          return;
        }

        await onCreateTransaction({
          date: txDate,
          type: 'pembelian_peralatan',
          description: isCustomCable
            ? tx(`Pembelian Kabel Kustom: ${equipPartName} (${parsedQty}x)`, `Custom Cable Purchase: ${equipPartName} (${parsedQty}x)`)
            : tx(`Pembelian Peralatan (Part PC Sendiri): ${equipPartName} (${parsedQty}x)`, `Equipment Purchase (Own PC Part): ${equipPartName} (${parsedQty}x)`),
          category: isCustomCable ? 'Kabel Kustom' : 'Peralatan',
          nominal: parsedQty * Math.round(parsedUnit),
          partId: null,
          partName: equipPartName,
          partCategory: resolvedCat,
          qty: parsedQty,
          unitPrice: Math.round(parsedUnit),
          isPaid: true,
          paidDate: txDate,
          notes: notes.trim() || tx('Untuk Peralatan / PC Sendiri (Non-Persediaan)', 'For Workshop Equipment / Own PC (Non-Inventory)'),
        });
        onCreated?.();
        onClose();
        setSubmitting(false);
        return;
      }

      if (isPartBuy && onAddToCart) {
        if (!Number.isFinite(parsedUnit) || parsedUnit <= 0) {
          setFormError(tx('Masukkan harga beli per unit (> 0).', 'Enter a unit purchase price (> 0).'));
          setSubmitting(false);
          return;
        }
        await onAddToCart({
          partId: selectedPart?.id ?? null,
          partName: selectedPart?.name ?? newPartName.trim(),
          category: selectedPart?.category ?? partCategory,
          qty: parsedQty,
          unitPrice: Math.round(parsedUnit),
          purchaseTarget: 'inventory',
        });
        onCreated?.();
        onClose();
        if (openCartAfter && onOpenCart) {
          onOpenCart();
        }
        setSubmitting(false);
        return;
      }

      if (txType === 'pembelian_pc_bekas' && !usedPcName.trim()) {
        setFormError(
          tx(
            'Masukkan nama atau spesifikasi PC bekas yang dibeli.',
            'Enter the name or specifications of the purchased used PC.'
          )
        );
        setSubmitting(false);
        return;
      }

      const selectedUsedPc =
        txType === 'penjualan_pc_bekas'
          ? unsoldUsedPcs.find((u) => String(u.id) === selectedUsedPcId)
          : undefined;
      if (txType === 'penjualan_pc_bekas' && !selectedUsedPc) {
        setFormError(
          tx('Pilih unit PC bekas yang belum terjual.', 'Select an unsold used PC unit.')
        );
        setSubmitting(false);
        return;
      }

      let removeNeedsIdsPayload: number[] | undefined;
      let removeNeedsBatchIdPayload: string | undefined;
      let linkedBuildName: string | undefined;
      if (txType === 'penjualan_rakitan' && linkedBuildKey) {
        const build = readyBuildBatches.find((b) => b.key === linkedBuildKey);
        if (build) {
          linkedBuildName = build.displayName;
          removeNeedsIdsPayload = build.items.map((i) => i.id);
          if (build.isRecipeBatch) {
            removeNeedsBatchIdPayload = build.key;
          }
        }
      }

      const nominal = isPartBuy
        ? parsedQty * parsedUnit
        : isPartUse
          ? parsedQty * (selectedPart?.buyPrice || 0)
          : Number(txNominal);

      if (!isPartUse && (!Number.isFinite(nominal) || nominal <= 0)) {
        setFormError(tx('Nominal harus lebih besar dari 0.', 'Amount must be greater than 0.'));
        setSubmitting(false);
        return;
      }

      const txMeta = getTransactionTypeMetaLocalized(txType, lang);
      let autoDescription = txMeta.label;
      if (isPartBuy || isPartUse) {
        const pName = selectedPart?.name || newPartName.trim();
        autoDescription = `${txMeta.shortLabel} ${pName} (${parsedQty}x)`;
      } else if (txType === 'penjualan_rakitan') {
        autoDescription = linkedBuildName
          ? tx(`Penjualan Rakitan: ${linkedBuildName}`, `PC Build Sale: ${linkedBuildName}`)
          : notes.trim()
            ? tx(`Penjualan Rakitan: ${notes.trim()}`, `PC Build Sale: ${notes.trim()}`)
            : tx('Penjualan Komputer Rakitan', 'Custom PC Build Sale');
      } else if (txType === 'pembelian_pc_bekas') {
        autoDescription = tx(
          `Pembelian PC Bekas Rusak: ${usedPcName.trim()}`,
          `Damaged Used PC Purchase: ${usedPcName.trim()}`
        );
      } else if (txType === 'penjualan_pc_bekas' && selectedUsedPc) {
        autoDescription = tx(
          `Penjualan PC Rekondisi: ${selectedUsedPc.name}`,
          `Refurbished PC Sale: ${selectedUsedPc.name}`
        );
      } else if (txType === 'pembelian_peralatan') {
        autoDescription = notes.trim()
          ? tx(`Pembelian Peralatan: ${notes.trim()}`, `Equipment Purchase: ${notes.trim()}`)
          : tx(
              `Pembelian Peralatan (${txCategory.trim() || 'Peralatan'})`,
              `Equipment Purchase (${txCategory.trim() || 'Equipment'})`
            );
      } else if (txType === 'biaya_ongkir') {
        autoDescription = notes.trim()
          ? tx(`Biaya Ongkos Kirim: ${notes.trim()}`, `Shipping Expense: ${notes.trim()}`)
          : tx('Biaya Ongkos Kirim', 'Shipping Expense');
      } else if (txType === 'modal_awal') {
        autoDescription = tx('Modal Awal Bengkel PC', 'Workshop Opening Capital');
      }

      const isPaidTx = true;

      const brokenPartsPayload =
        txType === 'pembelian_pc_bekas'
          ? txBrokenParts
              .filter((r) => r.partName.trim() !== '')
              .map((r) => {
                const matched = state.parts.find(
                  (p) => p.name.trim().toLowerCase() === r.partName.trim().toLowerCase()
                );
                return {
                  category: r.category || matched?.category || 'CPU',
                  partName: r.partName.trim(),
                  qty: Math.max(1, Math.floor(Number(r.qty) || 1)),
                  buyPrice: matched?.buyPrice ?? null,
                };
              })
          : undefined;

      await onCreateTransaction({
        date: txDate,
        type: txType,
        description: autoDescription,
        category:
          isPartBuy || isPartUse
            ? selectedPart?.category || partCategory
            : txCategory.trim() || txMeta.shortLabel,
        nominal,
        partId: selectedPart?.id ?? null,
        partName: selectedPart?.name ?? (newPartName.trim() || null),
        partCategory: selectedPart?.category ?? partCategory,
        qty:
          isPartBuy || isPartUse
            ? parsedQty
            : txType === 'penjualan_pc_bekas'
              ? 1
              : null,
        unitPrice: isPartBuy
          ? parsedUnit
          : txType === 'penjualan_pc_bekas'
            ? selectedUsedPc?.purchasePrice ?? null
            : selectedPart?.buyPrice ?? null,
        usageContext: isPartUse ? usageContext : null,
        isPaid: isPaidTx,
        paidDate: txDate,
        usedPcId: selectedUsedPc?.id ?? null,
        usedPcName: txType === 'pembelian_pc_bekas' ? usedPcName.trim() : null,
        damageNotes: txType === 'pembelian_pc_bekas' ? notes.trim() || null : null,
        brokenParts: brokenPartsPayload,
        notes: notes.trim() || null,
        removeNeedsIds: removeNeedsIdsPayload,
        removeNeedsBatchId: removeNeedsBatchIdPayload ?? null,
      });

      onCreated?.();
      onClose();
    } catch (err: any) {
      setFormError(err?.message || tx('Gagal menyimpan transaksi.', 'Failed to save transaction.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSubmit(false);
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-3 py-2 text-sm text-slate-900 dark:text-slate-100';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tx('Catat Transaksi Baru', 'Record New Transaction')}
      subtitle={tx(
        'Pilih jenis transaksi dengan cepat, lalu isi nominal atau komponen terkait.',
        'Select a transaction type, then enter the amount or related components.'
      )}
      icon={<Receipt className="h-4 w-4" />}
      tone="sky"
      size="2xl"
      titleId="create-tx-title"
      closeAriaLabel={tx('Tutup modal transaksi', 'Close transaction modal')}
      disableBackdropClose={submitting}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Visual Transaction Type Grid */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {tx('Pilih Jenis Transaksi', 'Select Transaction Type')}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {getTransactionTypeMetaLocalized(txType, lang).label}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {CREATABLE_TYPES.map((item) => {
              const Icon = item.icon;
              const active = txType === item.type;
              const flowColor =
                item.flow === 'in'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : item.flow === 'out'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-sky-600 dark:text-sky-400';
              return (
                <button
                  key={item.type}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleTypeChange(item.type)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                    active
                      ? 'border-sky-500 bg-sky-500/12 ring-1 ring-sky-500/30'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B111D] hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      item.flow === 'in'
                        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                        : item.flow === 'out'
                          ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                          : 'bg-sky-500/12 text-sky-600 dark:text-sky-400'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <MarqueeText as="p" className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {lang === 'en' ? item.shortEn : item.shortId}
                    </MarqueeText>
                    <p className={`text-[10px] font-medium flex items-center gap-0.5 ${flowColor}`}>
                      {item.flow === 'in' ? (
                        <>
                          <ArrowDownLeft className="h-2.5 w-2.5" />
                          <span>{tx('Masuk', 'Inflow')}</span>
                        </>
                      ) : item.flow === 'out' ? (
                        <>
                          <ArrowUpRight className="h-2.5 w-2.5" />
                          <span>{tx('Keluar', 'Outflow')}</span>
                        </>
                      ) : (
                        <>
                          <ArrowLeftRight className="h-2.5 w-2.5" />
                          <span>Internal</span>
                        </>
                      )}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Hidden/fallback accessible select sync + Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label
              htmlFor="tx-type"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Jenis Terpilih', 'Selected Type')}
            </label>
            <select
              id="tx-type"
              value={txType}
              onChange={(e) => handleTypeChange(e.target.value as TransactionType)}
              className={inputClass}
            >
              {CREATABLE_TYPES.map((t) => (
                <option key={t.type} value={t.type}>
                  {getTransactionTypeMetaLocalized(t.type, lang).label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="tx-date"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              {tx('Tanggal Transaksi', 'Transaction Date')}
            </label>
            <input
              id="tx-date"
              type="date"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
              required
              className={inputClass}
            />
          </div>
        </div>

        {(txType === 'pembelian_part' ||
          txType === 'pemakaian_part' ||
          txType === 'penjualan_part') && (
          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/80 dark:bg-[#0B111D]">
            {txType === 'penjualan_part' && (
              <div className="space-y-2">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  {tx('Sumber Komponen yang Dijual', 'Source of Sold Component')}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={partSellMode === 'manual'}
                    onClick={() => handlePartSellModeChange('manual')}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      partSellMode === 'manual'
                        ? 'border-sky-500 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-semibold">
                      {tx('Input Manual (Bekas / Rusak)', 'Manual Entry (Used / Defective)')}
                    </p>
                    <p className="text-[11px] opacity-80">
                      {tx(
                        'Komponen copotan, rusak, atau bekas pelanggan (tidak memotong stok)',
                        'Salvaged, faulty, or client-owned parts (does not deduct warehouse stock)'
                      )}
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-pressed={partSellMode === 'stock'}
                    onClick={() => handlePartSellModeChange('stock')}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      partSellMode === 'stock'
                        ? 'border-sky-500 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-semibold">
                      {tx('Dari Stok Persediaan', 'From Warehouse Inventory')}
                    </p>
                    <p className="text-[11px] opacity-80">
                      {tx(
                        'Pilih dari Master Komponen & kurangi stok gudang (+HPP)',
                        'Select from Parts Catalog & deduct warehouse stock (+COGS)'
                      )}
                    </p>
                  </button>
                </div>
              </div>
            )}

            {txType === 'penjualan_part' && partSellMode === 'manual' ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="tx-manual-part-name"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Nama Komponen Bekas / Rusak (Input Manual)', 'Used / Faulty Part Name (Manual)')}
                    </label>
                    <input
                      id="tx-manual-part-name"
                      type="text"
                      value={newPartName}
                      onChange={(e) => setNewPartName(e.target.value)}
                      placeholder={tx('Contoh: GPU GTX 1050 Ti Bekas Copotan', 'e.g. Salvaged GTX 1050 Ti GPU')}
                      required
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tx-manual-part-cat"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Kategori Komponen', 'Component Category')}
                    </label>
                    <select
                      id="tx-manual-part-cat"
                      value={partCategory}
                      onChange={(e) => setPartCategory(e.target.value)}
                      className={inputClass}
                    >
                      <option value="Part Bekas">{tx('Komponen Bekas', 'Used Component')}</option>
                      {PART_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tx(
                    'Tidak harus ada di Persediaan — hasil penjualan langsung menambah Kas & Pendapatan Lain-Lain.',
                    'Does not need to exist in Inventory — proceeds directly increase Cash & Other Revenue.'
                  )}
                </p>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="tx-part-select"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Pilih Komponen (Cari dari Semua Komponen)', 'Select Component (Search Catalog)')}
                </label>
                <SearchablePartSelect
                  id="tx-part-select"
                  parts={state.parts}
                  value={selectedPartId}
                  onChange={(val, _part, typedNewName) => handleSelectPart(val, typedNewName)}
                  currencySymbol={sym}
                  allowNewOption={txType === 'pembelian_part'}
                  ariaLabel={tx('Pilih Komponen', 'Select Component')}
                />
              </div>
            )}

            {txType === 'pembelian_part' && selectedPartId === 'NEW' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="tx-new-part-name"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Nama Komponen Baru', 'New Component Name')}
                    </label>
                    <input
                      id="tx-new-part-name"
                      type="text"
                      value={newPartName}
                      onChange={(e) => setNewPartName(e.target.value)}
                      placeholder={tx('Contoh: Ryzen 5 7600', 'e.g. Ryzen 5 7600')}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tx-new-part-cat"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Kategori Persediaan', 'Inventory Category')}
                    </label>
                    <select
                      id="tx-new-part-cat"
                      value={partCategory}
                      onChange={(e) => setPartCategory(e.target.value)}
                      className={inputClass}
                    >
                      {PART_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <SimilarPartWarning
                  parts={state.parts}
                  candidateName={newPartName}
                  currencySymbol={sym}
                  compact
                  onUseExistingPart={(part) => {
                    setSelectedPartId(String(part.id));
                    setPartCategory(part.category);
                    setTxCategory(part.category);
                    setUnitPrice(String(part.buyPrice));
                    setNewPartName('');
                  }}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tx('Kategori Pergerakan (Kontinu):', 'Movement Tier (Continuous):')}{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {tx('Komponen Baru (belum ada riwayat)', 'New Component (no history yet)')}
                  </span>
                </p>
              </>
            )}

            {txType === 'pembelian_part' && selectedMasterPart && selectedPartMovement && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">
                      {tx('Pergerakan Mandiri (30 Hari):', 'Independent Velocity (30d):')}{' '}
                    </span>
                    <span className={`font-semibold ${movementColor(selectedPartMovement.status)}`}>
                      {selectedPartMovement.isNewObservation
                        ? tx('Baru Aktif (1 hari · Pantau)', 'New (1-day obs)')
                        : selectedPartMovement.status}
                    </span>
                  </div>
                  <div className="font-num text-slate-500 dark:text-slate-400">
                    {selectedPartMovement.activeDays} {tx('hr aktif', 'active d')} ·{' '}
                    {(selectedPartMovement.weightedDailyRate ?? 0).toFixed(2)} {tx('unit/hr', 'u/d')} (
                    {selectedPartMovement.outQty30d} {tx('unit', 'u')}) · {tx('Terakhir:', 'Last:')}{' '}
                    {selectedPartMovement.lastUsedDate || tx('Belum pernah', 'Never')} · {tx('Stok:', 'Stock:')}{' '}
                    {selectedMasterPart.stock}
                  </div>
                </div>
                {restockRecommendation && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {tx(
                          `Rekomendasi Beli: ${restockRecommendation.recommendedQty} unit`,
                          `Recommended Qty: ${restockRecommendation.recommendedQty} units`
                        )}
                      </span>{' '}
                      · {restockRecommendation.reason}
                    </div>
                    <button
                      type="button"
                      onClick={() => setQty(String(restockRecommendation.recommendedQty))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold whitespace-nowrap"
                    >
                      {tx(
                        `Pakai Rekomendasi (${restockRecommendation.recommendedQty})`,
                        `Apply Suggested (${restockRecommendation.recommendedQty})`
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tx-qty"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Jumlah (Unit)', 'Quantity (Units)')}
                </label>
                <input
                  id="tx-qty"
                  type="number"
                  min="1"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  required
                  className={`font-num ${inputClass}`}
                />
              </div>
              {txType === 'pembelian_part' ? (
                <div>
                  <label
                    htmlFor="tx-unit-price"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx(`Harga Beli / Unit (${sym})`, `Unit Cost (${sym})`)}
                  </label>
                  <input
                    id="tx-unit-price"
                    type="number"
                    min="0"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    required
                    className={`font-num ${inputClass}`}
                  />
                </div>
              ) : txType === 'pemakaian_part' ? (
                <div>
                  <label
                    htmlFor="tx-usage-ctx"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx('Keperluan', 'Usage Purpose')}
                  </label>
                  <select
                    id="tx-usage-ctx"
                    value={usageContext}
                    onChange={(e) => setUsageContext(e.target.value)}
                    className={inputClass}
                  >
                    <option value="servis">{tx('Servis Pelanggan', 'Client Repair')}</option>
                    <option value="rakit">{tx('Perakitan PC', 'Custom PC Build')}</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="tx-sell-total"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx(`Total Harga Jual (${sym})`, `Total Selling Price (${sym})`)}
                  </label>
                  <input
                    id="tx-sell-total"
                    type="number"
                    min="1"
                    value={txNominal}
                    onChange={(e) => setTxNominal(e.target.value)}
                    required
                    className={`font-num ${inputClass}`}
                  />
                  {Number(txNominal) > 0 && (
                    <p className="mt-1 text-[11px] font-num text-slate-500 dark:text-slate-400">
                      = {Math.max(1, Math.round(Number(qty) || 1))} {tx('unit', 'units')} ×{' '}
                      {formatMoney(
                        Math.round(
                          Math.max(0, Number(txNominal) || 0) /
                            Math.max(1, Math.round(Number(qty) || 1))
                        ),
                        sym
                      )}
                      /{tx('unit', 'unit')}
                    </p>
                  )}
                </div>
              )}
            </div>

            {txType === 'penjualan_part' && (
              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tx(
                      'Jual lebih dari 1 jenis komponen sekaligus? Tambahkan baris di bawah.',
                      'Selling multiple components at once? Add additional rows below.'
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setExtraSellRows((prev) => [
                        ...prev,
                        {
                          rowId: (prev[prev.length - 1]?.rowId ?? 0) + 1,
                          sellMode: 'manual',
                          partId: '',
                          partName: '',
                          partCategory: 'Part Bekas',
                          qty: '1',
                          sellTotal: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-[11px] font-semibold whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{tx('Tambah Komponen Lain', 'Add Another Component')}</span>
                  </button>
                </div>

                {extraSellRows.map((row, idx) => {
                  const rowQty = Math.max(1, Math.round(Number(row.qty) || 1));
                  const rowSell = Math.max(0, Number(row.sellTotal) || 0);
                  return (
                    <div
                      key={row.rowId}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-3 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {tx(`Komponen #${idx + 2}`, `Item #${idx + 2}`)}
                          </span>
                          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setExtraSellRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId
                                      ? { ...r, sellMode: 'manual', partId: '' }
                                      : r
                                  )
                                )
                              }
                              className={`px-2 py-0.5 font-medium ${
                                row.sellMode === 'manual'
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-slate-50 dark:bg-[#0B111D] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              Manual
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExtraSellRows((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId ? { ...r, sellMode: 'stock' } : r
                                  )
                                )
                              }
                              className={`px-2 py-0.5 font-medium ${
                                row.sellMode === 'stock'
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-slate-50 dark:bg-[#0B111D] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {tx('Stok', 'Stock')}
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExtraSellRows((prev) => prev.filter((r) => r.rowId !== row.rowId))
                          }
                          aria-label={tx(`Hapus baris jual komponen ${idx + 2}`, `Remove component row ${idx + 2}`)}
                          className="p-1 rounded text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {row.sellMode === 'manual' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={row.partName}
                            onChange={(e) =>
                              setExtraSellRows((prev) =>
                                prev.map((r) =>
                                  r.rowId === row.rowId ? { ...r, partName: e.target.value } : r
                                )
                              )
                            }
                            required
                            placeholder={tx(`Nama komponen manual #${idx + 2}...`, `Manual part name #${idx + 2}...`)}
                            aria-label={tx(`Nama komponen manual baris ${idx + 2}`, `Manual part name row ${idx + 2}`)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <select
                            value={row.partCategory}
                            onChange={(e) =>
                              setExtraSellRows((prev) =>
                                prev.map((r) =>
                                  r.rowId === row.rowId
                                    ? { ...r, partCategory: e.target.value }
                                    : r
                                )
                              )
                            }
                            aria-label={tx(`Kategori komponen manual baris ${idx + 2}`, `Manual part category row ${idx + 2}`)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          >
                            <option value="Part Bekas">{tx('Komponen Bekas', 'Used Component')}</option>
                            {PART_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <SearchablePartSelect
                          parts={state.parts}
                          value={row.partId}
                          onChange={(val, part) =>
                            setExtraSellRows((prev) =>
                              prev.map((r) =>
                                r.rowId === row.rowId
                                  ? {
                                      ...r,
                                      partId: val,
                                      partName: part?.name ?? r.partName,
                                      partCategory: part?.category ?? r.partCategory,
                                    }
                                  : r
                              )
                            )
                          }
                          currencySymbol={sym}
                          ariaLabel={tx(`Pilih komponen stok baris ${idx + 2}`, `Select stock component row ${idx + 2}`)}
                        />
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                            {tx('Jumlah (Unit)', 'Quantity (Units)')}
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={row.qty}
                            onChange={(e) =>
                              setExtraSellRows((prev) =>
                                prev.map((r) =>
                                  r.rowId === row.rowId ? { ...r, qty: e.target.value } : r
                                )
                              )
                            }
                            required
                            aria-label={tx(`Jumlah unit baris ${idx + 2}`, `Quantity row ${idx + 2}`)}
                            className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                            {tx(`Total Harga Jual (${sym})`, `Total Selling Price (${sym})`)}
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={row.sellTotal}
                            onChange={(e) =>
                              setExtraSellRows((prev) =>
                                prev.map((r) =>
                                  r.rowId === row.rowId ? { ...r, sellTotal: e.target.value } : r
                                )
                              )
                            }
                            required
                            aria-label={tx(`Total harga jual baris ${idx + 2}`, `Total selling price row ${idx + 2}`)}
                            className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B111D] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                      {rowSell > 0 && (
                        <p className="text-[11px] font-num text-slate-500 dark:text-slate-400">
                          = {rowQty} {tx('unit', 'units')} × {formatMoney(Math.round(rowSell / rowQty), sym)}/unit
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {txType === 'penjualan_rakitan' && readyBuildBatches.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2">
            <label
              htmlFor="tx-linked-build"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              {tx(
                'Tautkan Proyek Rakitan Siap Jual (Otomatis Hapus Kebutuhan Komponen)',
                'Link Ready-to-Sell PC Build (Automatically Clears Component Needs)'
              )}
            </label>
            <select
              id="tx-linked-build"
              value={linkedBuildKey}
              onChange={(e) => setLinkedBuildKey(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="">{tx('-- Tidak ditautkan (input manual) --', '-- Unlinked (manual entry) --')}</option>
              {readyBuildBatches.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.displayName} ({b.items.length} {tx('komponen', 'parts')} · {tx('HPP', 'COGS')}: {formatMoney(b.totalHpp, sym)})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tx(
                'Masukkan harga jual secara manual pada kolom Nominal di bawah.',
                'Enter the selling price manually in the Amount field below.'
              )}
            </p>
          </div>
        )}

        {txType === 'pembelian_pc_bekas' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-3">
            <div>
              <label
                htmlFor="tx-used-pc-name"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {tx('Nama / Spesifikasi Unit PC Bekas Rusak', 'Damaged Used PC Name / Specification')}
              </label>
              <input
                id="tx-used-pc-name"
                type="text"
                value={usedPcName}
                onChange={(e) => setUsedPcName(e.target.value)}
                required
                placeholder={tx('Contoh: PC Gaming Bekas GTX 1660 (Mati Total)', 'e.g. Used GTX 1660 Gaming PC (No Power)')}
                className={inputClass}
              />
            </div>

            <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {tx(
                    'Komponen yang Rusak (Otomatis masuk Kebutuhan Komponen)',
                    'Faulty Components (Auto-added to Component Needs)'
                  )}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTxBrokenParts((prev) => [
                      ...prev,
                      {
                        rowId: (prev[prev.length - 1]?.rowId ?? 0) + 1,
                        category: PART_CATEGORIES[0],
                        partName: '',
                        qty: '1',
                      },
                    ])
                  }
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  {tx('+ Tambah Komponen Rusak', '+ Add Faulty Component')}
                </button>
              </div>
              {txBrokenParts.map((bp, idx) => (
                <div key={bp.rowId} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-4">
                    <select
                      value={bp.category}
                      onChange={(e) =>
                        setTxBrokenParts((prev) =>
                          prev.map((r) =>
                            r.rowId === bp.rowId ? { ...r, category: e.target.value } : r
                          )
                        )
                      }
                      aria-label={tx(`Kategori komponen rusak ${idx + 1}`, `Faulty component category ${idx + 1}`)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2 py-1.5 text-xs"
                    >
                      {PART_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-5">
                    <SearchablePartNameSelect
                      parts={state.parts}
                      value={bp.partName}
                      preferredCategory={bp.category}
                      allowClear
                      compact
                      onChange={(val, m) => {
                        const matched =
                          m ||
                          state.parts.find(
                            (p) => p.name.trim().toLowerCase() === val.trim().toLowerCase()
                          );
                        setTxBrokenParts((prev) =>
                          prev.map((r) =>
                            r.rowId === bp.rowId
                              ? {
                                  ...r,
                                  partName: val,
                                  category: matched?.category || r.category,
                                }
                              : r
                          )
                        );
                      }}
                      currencySymbol={sym}
                      placeholder={tx('Cari / pilih nama komponen...', 'Search / select part name...')}
                      ariaLabel={tx(`Nama komponen rusak ${idx + 1}`, `Faulty component name ${idx + 1}`)}
                    />
                  </div>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min="1"
                      value={bp.qty}
                      onChange={(e) =>
                        setTxBrokenParts((prev) =>
                          prev.map((r) =>
                            r.rowId === bp.rowId ? { ...r, qty: e.target.value } : r
                          )
                        )
                      }
                      aria-label={tx(`Jumlah komponen rusak ${idx + 1}`, `Faulty component qty ${idx + 1}`)}
                      className="font-num w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setTxBrokenParts((prev) => prev.filter((r) => r.rowId !== bp.rowId))
                      }
                      aria-label={tx(`Hapus komponen rusak ${idx + 1}`, `Remove faulty component ${idx + 1}`)}
                      className="p-1 rounded text-rose-500 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {txType === 'penjualan_pc_bekas' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B111D] p-3.5 space-y-2.5">
            <label
              htmlFor="tx-used-pc-select"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              {tx('Pilih Unit PC Bekas yang Terjual', 'Select Sold Used PC Unit')}
            </label>
            <select
              id="tx-used-pc-select"
              value={selectedUsedPcId}
              onChange={(e) => setSelectedUsedPcId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            >
              {unsoldUsedPcs.length === 0 ? (
                <option value="">
                  {tx('-- Belum ada unit PC bekas tersedia --', '-- No used PC units available --')}
                </option>
              ) : (
                unsoldUsedPcs.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {tx('Harga Beli (Calon HPP)', 'Purchase Cost (COGS Basis)')}: {formatMoney(u.purchasePrice, sym)}
                  </option>
                ))
              )}
            </select>
          </div>
        )}

        {txType === 'pembelian_peralatan' && (
          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/80 dark:bg-[#0B111D]">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {tx('Jenis Pembelian Peralatan', 'Equipment Purchase Mode')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEquipmentBuyMode('direct');
                    setTxCategory('Peralatan');
                    setFormError(null);
                  }}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    equipmentBuyMode === 'direct'
                      ? 'border-sky-500 bg-sky-500/12 text-sky-700 dark:text-sky-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold">{tx('Peralatan Umum', 'General Equipment')}</p>
                  <p className="text-[11px] opacity-80">
                    {tx('Meja, alat servis, dll (catat langsung)', 'Workbenches, tools, etc. (direct entry)')}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEquipmentBuyMode('equipment_part');
                    setSelectedPartId('NEW');
                    setNewPartName('');
                    setUnitPrice('');
                    setFormError(null);
                  }}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    equipmentBuyMode === 'equipment_part'
                      ? 'border-violet-500 bg-violet-500/12 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold">{tx('Part PC Sendiri', 'Own PC Parts')}</p>
                  <p className="text-[11px] opacity-80">
                    {tx('Part Standar/Watercool · Tidak masuk Persediaan', 'Standard/Watercool · Non-Inventory')}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEquipmentBuyMode('custom_cables');
                    setNewPartName('');
                    setUnitPrice('');
                    setFormError(null);
                  }}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                    equipmentBuyMode === 'custom_cables'
                      ? 'border-violet-500 bg-violet-500/12 text-violet-700 dark:text-violet-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <p className="text-xs font-semibold">{tx('Kabel Kustom', 'Custom Cables')}</p>
                  <p className="text-[11px] opacity-80">
                    {tx('Toko Kabel Kustom (Ongkir Terpisah)', 'Custom Cables Store (Separate Shipping)')}
                  </p>
                </button>
              </div>
            </div>

            {equipmentBuyMode === 'equipment_part' && (
              <div className="space-y-3 pt-1">
                <div>
                  <label
                    htmlFor="tx-equip-part-select"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx('Pilih Referensi Part atau Ketik Part Baru (Standar / Watercool)', 'Select Reference Part or Enter New Part (Standard / Watercool)')}
                  </label>
                  <SearchablePartSelect
                    id="tx-equip-part-select"
                    parts={state.parts}
                    value={selectedPartId}
                    onChange={(val, _part, typedNewName) => handleSelectPart(val, typedNewName)}
                    currencySymbol={sym}
                    allowNewOption
                    ariaLabel={tx('Pilih Komponen untuk PC Sendiri', 'Select Part for Own PC')}
                  />
                </div>

                {selectedPartId === 'NEW' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="tx-equip-new-name"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {tx('Nama Komponen untuk PC Sendiri', 'Component Name for Own PC')}
                      </label>
                      <input
                        id="tx-equip-new-name"
                        type="text"
                        value={newPartName}
                        onChange={(e) => setNewPartName(e.target.value)}
                        placeholder={tx('Contoh: Ryzen 9 7950X (PC Bengkel)', 'e.g. Ryzen 9 7950X (Workshop PC)')}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tx-equip-new-cat"
                        className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                      >
                        {tx('Toko Asal (Standar / Watercool)', 'Source Store (Standard / Watercool)')}
                      </label>
                      <select
                        id="tx-equip-new-cat"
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
                      setUnitPrice(String(part.buyPrice));
                      setNewPartName('');
                    }}
                  />
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="tx-equip-qty"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Jumlah (Unit)', 'Quantity (Units)')}
                    </label>
                    <input
                      id="tx-equip-qty"
                      type="number"
                      min="1"
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      required
                      className={`font-num ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tx-equip-price"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx(`Harga Beli / Unit (${sym})`, `Unit Cost (${sym})`)}
                    </label>
                    <input
                      id="tx-equip-price"
                      type="number"
                      min="1"
                      value={unitPrice}
                      onChange={(e) => setUnitPrice(e.target.value)}
                      required
                      className={`font-num ${inputClass}`}
                    />
                  </div>
                </div>
              </div>
            )}

            {equipmentBuyMode === 'custom_cables' && (
              <div className="space-y-3 pt-1">
                <div>
                  <label
                    htmlFor="tx-cable-name"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {tx('Nama Kabel Kustom', 'Custom Cable Name')}
                  </label>
                  <input
                    id="tx-cable-name"
                    type="text"
                    value={newPartName}
                    onChange={(e) => setNewPartName(e.target.value)}
                    placeholder={tx('Contoh: Kabel PSU Sleeved 24-Pin ATX Putih', 'e.g. White Sleeved 24-Pin ATX PSU Cable')}
                    required
                    className={inputClass}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="tx-cable-qty"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx('Jumlah (Set / Unit)', 'Quantity (Sets / Units)')}
                    </label>
                    <input
                      id="tx-cable-qty"
                      type="number"
                      min="1"
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      required
                      className={`font-num ${inputClass}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tx-cable-price"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {tx(`Harga Beli / Unit (${sym})`, `Unit Cost (${sym})`)}
                    </label>
                    <input
                      id="tx-cable-price"
                      type="number"
                      min="1"
                      value={unitPrice}
                      onChange={(e) => setUnitPrice(e.target.value)}
                      required
                      className={`font-num ${inputClass}`}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {txType !== 'pembelian_part' &&
          txType !== 'pemakaian_part' &&
          txType !== 'penjualan_part' &&
          (txType !== 'pembelian_peralatan' || equipmentBuyMode === 'direct') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tx-cat"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx('Kategori', 'Category')}
                </label>
                <input
                  id="tx-cat"
                  type="text"
                  value={txCategory}
                  onChange={(e) => setTxCategory(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>
              <div>
                <label
                  htmlFor="tx-nominal"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
                >
                  {tx(`Nominal (${sym})`, `Amount (${sym})`)}
                </label>
                <input
                  id="tx-nominal"
                  type="number"
                  min="1"
                  value={txNominal}
                  onChange={(e) => setTxNominal(e.target.value)}
                  required
                  className={`font-num ${inputClass}`}
                />
              </div>
            </div>
          )}

        <div>
          <label
            htmlFor="tx-notes"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1"
          >
            {tx('Catatan Tambahan (Opsional)', 'Additional Notes (Optional)')}
          </label>
          <input
            id="tx-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputClass}
          />
        </div>

        {/* Live Impact Summary Box */}
        <div className="rounded-xl border border-sky-500/25 bg-sky-500/8 px-4 py-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-sky-700 dark:text-sky-300">
                {(txType === 'pembelian_part' ||
                  (txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct')) &&
                onAddToCart
                  ? `${tx('Masuk Cart', 'Add to Cart')} · ${getPartStoreMetaLocalized(
                      txType === 'pembelian_peralatan' && equipmentBuyMode === 'custom_cables'
                        ? 'custom_cables'
                        : getPartStoreType(selectedMasterPart?.category || partCategory),
                      lang
                    ).label}`
                  : tx('Jurnal Otomatis', 'Automated Journal Entry')}
              </p>
              <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                {txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct' && onAddToCart
                  ? tx(
                      'Masuk Cart sebagai Pembelian Peralatan (Kas -, Peralatan +). Tidak masuk stok Persediaan & pilih Next Day (Gratis) / Same Day (+100/toko) saat checkout.',
                      'Added to Cart as Equipment Purchase (Cash -, Equipment +). Excluded from Inventory; choose Next-Day (Free) or Same-Day (+100/store) at checkout.'
                    )
                  : txType === 'pembelian_part' && onAddToCart
                    ? tx(
                        'Komponen dipisah per toko (Standar, Watercool, & Kabel Kustom). Pilih Next Day (Gratis) atau Same Day (+100/toko) saat checkout di Cart.',
                        'Items are grouped by store (Standard, Watercool, & Custom Cables). Choose Next-Day (Free) or Same-Day (+100/store) at Cart checkout.'
                      )
                    : txType === 'penjualan_part' && partSellMode === 'manual'
                      ? tx(
                          'Kas (+), Pendapatan Lain-Lain (+) · Penjualan komponen bekas/rusak manual (tidak memotong Persediaan & tanpa HPP).',
                          'Cash (+), Other Revenue (+) · Manual used/faulty component sale (no Inventory deduction & no COGS).'
                        )
                      : getTransactionTypeMetaLocalized(txType, lang).journalHint}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {(txType === 'pembelian_part' ||
                  (txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct')) &&
                onAddToCart
                  ? tx('Subtotal Item', 'Item Subtotal')
                  : txType === 'penjualan_part'
                    ? tx(
                        `Total Penjualan (${totalPartSellUnits} unit${extraSellRows.length > 0 ? ` · ${1 + extraSellRows.length} komponen` : ''})`,
                        `Total Sale (${totalPartSellUnits} units${extraSellRows.length > 0 ? ` · ${1 + extraSellRows.length} items` : ''})`
                      )
                    : tx('Estimasi Nominal', 'Estimated Amount')}
              </p>
              <p className="font-num text-base font-bold text-slate-900 dark:text-slate-100">
                {formatMoney(computedPreviewNominal, sym)}
              </p>
            </div>
          </div>

          {(txType === 'pembelian_part' ||
            (txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct')) &&
            onAddToCart &&
            (() => {
              const existingCartTotal = (state.cartItems || []).reduce(
                (s, it) => s + it.qty * it.unitPrice,
                0
              );
              const estSisaKas = currentCash - existingCartTotal - computedPreviewNominal;
              return (
                <div className="pt-2 border-t border-sky-500/20 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-num text-slate-600 dark:text-slate-300">
                    {tx('Kas Saat Ini:', 'Current Cash:')} <strong>{formatMoney(currentCash, sym)}</strong>
                    {existingCartTotal > 0
                      ? ` · ${tx('Cart saat ini:', 'Current Cart:')} ${formatMoney(existingCartTotal, sym)}`
                      : ''}
                  </span>
                  <span
                    className={`font-num font-bold ${
                      estSisaKas >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {tx('Est. Sisa Kas (tanpa ongkir):', 'Est. Cash Remaining (excl. shipping):')}{' '}
                    {formatMoney(estSisaKas, sym)}
                  </span>
                </div>
              );
            })()}
        </div>

        <ValidationErrorBanner error={formError} />

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {tx('Batal', 'Cancel')}
          </button>
          {(txType === 'pembelian_part' ||
            (txType === 'pembelian_peralatan' && equipmentBuyMode !== 'direct')) &&
          onAddToCart ? (
            <>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-semibold disabled:opacity-60"
              >
                {submitting ? tx('Menambah...', 'Adding...') : tx('Tambah ke Cart', 'Add to Cart')}
              </button>
              {onOpenCart && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => executeSubmit(true)}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {submitting ? tx('Menambah...', 'Adding...') : tx('Tambah & Buka Cart', 'Add & Open Cart')}
                </button>
              )}
            </>
          ) : (
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold disabled:opacity-60"
            >
              {submitting ? tx('Menyimpan...', 'Saving...') : tx('Simpan Transaksi', 'Save Transaction')}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
