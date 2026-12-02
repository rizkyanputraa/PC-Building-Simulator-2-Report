import type { PartRecord } from './accounting.ts';

export function filterAndSortPartOptions(
  parts: PartRecord[],
  query: string,
  preferredCategory?: string
): PartRecord[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? parts.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
    : [...parts];

  if (!preferredCategory) {
    return filtered.sort((a, b) => a.name.localeCompare(b.name));
  }

  return [...filtered].sort((a, b) => {
    const aPreferred = a.category === preferredCategory ? 0 : 1;
    const bPreferred = b.category === preferredCategory ? 0 : 1;
    if (aPreferred !== bPreferred) return aPreferred - bPreferred;
    return a.name.localeCompare(b.name);
  });
}

export function hasExactPartNameMatch(parts: PartRecord[], query: string): boolean {
  const clean = query.trim().toLowerCase();
  if (!clean) return false;
  return parts.some((p) => p.name.trim().toLowerCase() === clean);
}

export function findPartByName(parts: PartRecord[], name: string): PartRecord | undefined {
  const clean = name.trim().toLowerCase();
  if (!clean) return undefined;
  return parts.find((p) => p.name.trim().toLowerCase() === clean);
}

/**
 * Normalizes spacing, hyphens, slashes, and punctuation into clean lowercase tokens
 * while preserving alphanumeric separators so "RTX 4060Ti" and "RTX-4060 Ti" compare accurately.
 */
export function normalizePartSearchKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/([a-z])(\d)/gi, '$1 $2')
    .replace(/(\d)([a-z])/gi, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactAlphanumKey(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function levenshteinDistance(a: string, b: string, maxCap = 6): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxCap) return maxCap + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a[i - 1];
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxCap) return maxCap + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[lb];
}

export type SimilarPartMatchReason = 'spacing_or_symbol' | 'typo' | 'contains' | 'token_overlap';

export interface SimilarPartMatch {
  part: PartRecord;
  matchReason: SimilarPartMatchReason;
  score: number;
}

/**
 * Detects existing Master Catalog parts that look like near-duplicates of a newly typed part name
 * (e.g., missing/extra spaces, hyphen differences, minor typos, or strong model-token overlap).
 * Returns [] when input is < 3 chars or already an exact match (since exact match reuses the existing part).
 */
export function findSimilarParts(
  parts: PartRecord[],
  candidateName: string,
  options?: { limit?: number; excludePartId?: number | null }
): SimilarPartMatch[] {
  const raw = candidateName.trim();
  if (raw.length < 3 || parts.length === 0) return [];
  const limit = options?.limit ?? 3;
  const excludeId = options?.excludePartId ?? null;

  const activeParts = excludeId != null ? parts.filter((p) => p.id !== excludeId) : parts;
  if (hasExactPartNameMatch(activeParts, raw)) return [];

  const candCompact = compactAlphanumKey(raw);
  const candNorm = normalizePartSearchKey(raw);
  const candTokens = candNorm.split(' ').filter((t) => t.length >= 2);
  if (candCompact.length < 3) return [];

  const matches: SimilarPartMatch[] = [];

  for (const part of activeParts) {
    const partCompact = compactAlphanumKey(part.name);
    const partNorm = normalizePartSearchKey(part.name);
    if (!partCompact) continue;

    // 1) Identical alphanumeric signature (differs only by spaces, hyphens, slashes)
    if (partCompact === candCompact || partNorm === candNorm) {
      matches.push({ part, matchReason: 'spacing_or_symbol', score: 100 });
      continue;
    }

    // 2) Small typo on compact string (e.g. "Corsar Vengeance" / "RTX 4060 Tii")
    const dist = levenshteinDistance(candCompact, partCompact, 3);
    const maxLen = Math.max(candCompact.length, partCompact.length);
    if (dist > 0 && dist <= (maxLen >= 10 ? 2 : 1)) {
      matches.push({ part, matchReason: 'typo', score: 92 - dist * 5 });
      continue;
    }

    // 3) Strong substring match (e.g. "i5-13600K" -> "Intel Core i5-13600K", or "990 Pro 1TB" -> "Samsung 990 Pro 1TB")
    if (
      candCompact.length >= 4 &&
      (partCompact.includes(candCompact) || candCompact.includes(partCompact))
    ) {
      const ratio = Math.min(candCompact.length, partCompact.length) / maxLen;
      if (ratio >= 0.42) {
        matches.push({
          part,
          matchReason: 'contains',
          score: Math.round(70 + ratio * 18),
        });
        continue;
      }
    }

    // 4) Token overlap + fuzzy token comparison
    const partTokens = partNorm.split(' ').filter((t) => t.length >= 2);
    if (candTokens.length >= 2 && partTokens.length >= 2) {
      let matchedTokens = 0;
      let numericModelMatch = false;
      for (const ct of candTokens) {
        const hasMatch = partTokens.some((pt) => {
          if (pt === ct) return true;
          if (ct.length >= 4 && pt.length >= 4 && levenshteinDistance(ct, pt, 1) <= 1) return true;
          return false;
        });
        if (hasMatch) {
          matchedTokens += 1;
          if (/\d/.test(ct) && ct.length >= 3) numericModelMatch = true;
        }
      }
      const overlap = matchedTokens / Math.max(candTokens.length, partTokens.length);
      if (overlap >= 0.55 || (matchedTokens >= 2 && numericModelMatch)) {
        matches.push({
          part,
          matchReason: 'token_overlap',
          score: Math.round(55 + overlap * 25 + (numericModelMatch ? 8 : 0)),
        });
      }
    }
  }

  return matches
    .sort((a, b) => b.score - a.score || a.part.name.localeCompare(b.part.name))
    .slice(0, limit);
}
