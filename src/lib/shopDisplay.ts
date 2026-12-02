import type { RestoreBuildPartSnapshot } from '../db/schema.ts';
import { DEFAULT_START_DATE_ISO, addWorkingDaysISO } from './constants.ts';

export type ShopDisplaySourceType = 'rakit' | 'rekondisi';
export type ShopDisplayStatus = 'listed' | 'sold';

export interface ShopDisplayPcRecord {
  id: number;
  sourceType: ShopDisplaySourceType;
  name: string;
  partsSummary: string;
  costBasis: number;
  listingPrice: number;
  listedDate: string;
  usedPcId?: number | null;
  status: ShopDisplayStatus;
  saleDate?: string | null;
  saleTxId?: number | null;
  restoreItems?: RestoreBuildPartSnapshot[];
}

export function getEarliestShopSaleDate(listedDate: string): string {
  return addWorkingDaysISO(listedDate || DEFAULT_START_DATE_ISO, 1);
}

export function canSellShopListingOnDate(
  listing: Pick<ShopDisplayPcRecord, 'status' | 'listedDate'>,
  saleDate: string
): boolean {
  if (listing.status !== 'listed') return false;
  const cleanSaleDate = (saleDate || DEFAULT_START_DATE_ISO).slice(0, 10);
  return cleanSaleDate >= getEarliestShopSaleDate(listing.listedDate);
}

export function getEligibleShopListingsForDate<T extends ShopDisplayPcRecord>(
  listings: T[],
  date: string
): T[] {
  return [...listings]
    .filter((item) => canSellShopListingOnDate(item, date))
    .sort((a, b) => a.listedDate.localeCompare(b.listedDate) || a.id - b.id);
}

export interface ShopDisplaySummary {
  activeListings: ShopDisplayPcRecord[];
  soldListings: ShopDisplayPcRecord[];
  activeCount: number;
  readyToSellCount: number;
  activeCostBasis: number;
  activeListingValue: number;
  activeEstimatedProfit: number;
  soldCount: number;
}

export function computeShopDisplaySummary(
  listings: ShopDisplayPcRecord[] | undefined,
  referenceDate: string
): ShopDisplaySummary {
  const safe = Array.isArray(listings) ? listings : [];
  const activeListings = [...safe]
    .filter((item) => item.status === 'listed')
    .sort((a, b) => b.listedDate.localeCompare(a.listedDate) || b.id - a.id);
  const soldListings = [...safe]
    .filter((item) => item.status === 'sold')
    .sort(
      (a, b) =>
        (b.saleDate || b.listedDate).localeCompare(a.saleDate || a.listedDate) || b.id - a.id
    );

  const readyToSellCount = activeListings.filter((item) =>
    canSellShopListingOnDate(item, referenceDate)
  ).length;
  const activeCostBasis = activeListings.reduce((sum, item) => sum + Math.max(0, item.costBasis), 0);
  const activeListingValue = activeListings.reduce(
    (sum, item) => sum + Math.max(0, item.listingPrice),
    0
  );

  return {
    activeListings,
    soldListings,
    activeCount: activeListings.length,
    readyToSellCount,
    activeCostBasis,
    activeListingValue,
    activeEstimatedProfit: activeListingValue - activeCostBasis,
    soldCount: soldListings.length,
  };
}
