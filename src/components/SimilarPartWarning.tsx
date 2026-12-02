import { useMemo } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { PartRecord } from '../lib/accounting.ts';
import { findSimilarParts, type SimilarPartMatchReason } from '../lib/partSearch.ts';
import { useLanguage } from './LanguageContext.tsx';

interface SimilarPartWarningProps {
  parts: PartRecord[];
  candidateName: string;
  excludePartId?: number | null;
  currencySymbol: string;
  onUseExistingPart: (part: PartRecord) => void;
  compact?: boolean;
}

export function SimilarPartWarning({
  parts,
  candidateName,
  excludePartId = null,
  currencySymbol,
  onUseExistingPart,
  compact = false,
}: SimilarPartWarningProps) {
  const { tx, formatMoney, formatNum } = useLanguage();

  const matches = useMemo(
    () => findSimilarParts(parts, candidateName, { limit: 3, excludePartId }),
    [parts, candidateName, excludePartId]
  );

  if (matches.length === 0) return null;

  const getReasonLabel = (reason: SimilarPartMatchReason) => {
    switch (reason) {
      case 'spacing_or_symbol':
        return tx('Mirip spasi/simbol', 'Spacing/symbol match');
      case 'typo':
        return tx('Mirip ejaan', 'Possible typo');
      case 'contains':
        return tx('Nama termuat', 'Partial match');
      case 'token_overlap':
        return tx('Kata kunci mirip', 'Similar keywords');
    }
  };

  return (
    <div
      role="status"
      data-testid="similar-part-warning"
      className={`rounded-xl border border-amber-500/35 bg-amber-500/10 ${
        compact ? 'p-2.5 space-y-1.5' : 'p-3 space-y-2'
      }`}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
            {tx(
              'Komponen serupa sudah ada di Master Komponen',
              'Similar component already exists in Master Catalog'
            )}
          </p>
          <p className="text-[11px] text-amber-700/90 dark:text-amber-300/90">
            {tx(
              'Gunakan komponen yang sudah terdaftar agar stok, HPP, dan histori transaksi tidak terpecah.',
              'Reuse an existing catalog entry so warehouse stock, COGS, and history stay unified.'
            )}
          </p>
        </div>
      </div>

      <ul className="space-y-1.5">
        {matches.map(({ part, matchReason }) => (
          <li
            key={part.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-white/90 dark:bg-[#0B111D]/90 px-2.5 py-1.5 text-xs"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {part.name}
                </span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                  {getReasonLabel(matchReason)}
                </span>
              </div>
              <p className="font-num text-[11px] text-slate-500 dark:text-slate-400">
                {part.category} · {tx('Stok', 'Stock')}: {formatNum(part.stock)} ·{' '}
                {formatMoney(part.buyPrice, currencySymbol)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUseExistingPart(part)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95"
            >
              <Check className="h-3 w-3" />
              <span>{tx('Pakai Nama Ini', 'Use Existing')}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
