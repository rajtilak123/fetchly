export interface MatchableItem {
  id: string;
  user_id: string;
  type: 'lost' | 'found';
  status: string;
  title: string;
  description: string;
  category: string;
  brand: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  distinguishing_features: string[];
  ai_attributes?: {
    brand?: string | null;
    model?: string | null;
    primary_color?: string | null;
    secondary_color?: string | null;
    material?: string | null;
    distinguishing_features?: string[];
    visible_text?: string | null;
    summary?: string;
  } | null;
  location_text: string;
  event_date: string;
}

export interface ScoreBreakdown {
  category: number;
  color: number;
  brand: number;
  features: number;
  location: number;
  date: number;
}

export interface DeterministicMatchResult {
  deterministic_score: number;
  score_breakdown: ScoreBreakdown;
  explanation: string;
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'in',
  'on',
  'at',
  'near',
  'with',
  'my',
  'found',
  'lost',
  'item',
  'case',
  'this',
  'that',
  'very',
  'small',
  'large',
]);

export function tokenizeText(text: string | null | undefined): Set<string> {
  if (!text) return new Set();
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return new Set(tokens);
}

function normalizeStr(val: string | null | undefined): string {
  return (val ?? '').trim().toLowerCase();
}

function jaccardOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function getEffectiveField(
  direct: string | null | undefined,
  ai: string | null | undefined,
): string {
  return normalizeStr(direct) || normalizeStr(ai);
}

/**
 * Authoritative deterministic match scoring engine (0-100 points).
 * AI confidence is never included in deterministic_score.
 */
export function computeDeterministicMatch(
  source: MatchableItem,
  candidate: MatchableItem,
): DeterministicMatchResult {
  // 1. Category (25 pts)
  const category =
    normalizeStr(source.category) === normalizeStr(candidate.category) ? 25 : 0;

  // 2. Color (20 pts: primary = 15, secondary/cross = 5)
  const srcPrimary = getEffectiveField(source.primary_color, source.ai_attributes?.primary_color);
  const candPrimary = getEffectiveField(
    candidate.primary_color,
    candidate.ai_attributes?.primary_color,
  );
  const srcSecondary = getEffectiveField(
    source.secondary_color,
    source.ai_attributes?.secondary_color,
  );
  const candSecondary = getEffectiveField(
    candidate.secondary_color,
    candidate.ai_attributes?.secondary_color,
  );

  let color = 0;
  if (srcPrimary && candPrimary && srcPrimary === candPrimary) {
    color += 15;
  }
  if (
    (srcSecondary && candSecondary && srcSecondary === candSecondary) ||
    (srcPrimary && candSecondary && srcPrimary === candSecondary) ||
    (srcSecondary && candPrimary && srcSecondary === candPrimary)
  ) {
    color += 5;
  }

  // 3. Brand / Model (20 pts: brand = 15, model overlap = 5)
  const srcBrand = getEffectiveField(source.brand, source.ai_attributes?.brand);
  const candBrand = getEffectiveField(candidate.brand, candidate.ai_attributes?.brand);
  let brand = 0;
  if (srcBrand && candBrand && srcBrand === candBrand) {
    brand += 15;
  }
  const srcModelTokens = tokenizeText(source.ai_attributes?.model ?? source.title);
  const candModelTokens = tokenizeText(candidate.ai_attributes?.model ?? candidate.title);
  if (
    srcBrand &&
    candBrand &&
    srcBrand === candBrand &&
    jaccardOverlap(srcModelTokens, candModelTokens) > 0
  ) {
    brand += 5;
  } else if (
    source.ai_attributes?.model &&
    candidate.ai_attributes?.model &&
    normalizeStr(source.ai_attributes.model) === normalizeStr(candidate.ai_attributes.model)
  ) {
    brand += 5;
  }

  // 4. Distinguishing features & keyword overlap (20 pts)
  const srcFeatureTokens = new Set<string>([
    ...tokenizeText(source.title),
    ...tokenizeText(source.description),
    ...tokenizeText(source.ai_attributes?.material),
    ...tokenizeText(source.ai_attributes?.visible_text),
    ...source.distinguishing_features.flatMap((f) => Array.from(tokenizeText(f))),
    ...(source.ai_attributes?.distinguishing_features ?? []).flatMap((f) =>
      Array.from(tokenizeText(f)),
    ),
  ]);
  const candFeatureTokens = new Set<string>([
    ...tokenizeText(candidate.title),
    ...tokenizeText(candidate.description),
    ...tokenizeText(candidate.ai_attributes?.material),
    ...tokenizeText(candidate.ai_attributes?.visible_text),
    ...candidate.distinguishing_features.flatMap((f) => Array.from(tokenizeText(f))),
    ...(candidate.ai_attributes?.distinguishing_features ?? []).flatMap((f) =>
      Array.from(tokenizeText(f)),
    ),
  ]);

  const featureJaccard = jaccardOverlap(srcFeatureTokens, candFeatureTokens);
  const features = Math.min(20, Math.round(featureJaccard * 40));

  // 5. Location overlap (10 pts)
  const srcLocTokens = tokenizeText(source.location_text);
  const candLocTokens = tokenizeText(candidate.location_text);
  const locJaccard = jaccardOverlap(srcLocTokens, candLocTokens);
  const location = Math.min(10, Math.round(locJaccard * 10));

  // 6. Event date proximity (5 pts)
  const lostItem = source.type === 'lost' ? source : candidate;
  const foundItem = source.type === 'found' ? source : candidate;
  const lostMs = Date.parse(`${lostItem.event_date}T00:00:00Z`);
  const foundMs = Date.parse(`${foundItem.event_date}T00:00:00Z`);
  const dayDiff = Math.round((foundMs - lostMs) / (1000 * 60 * 60 * 24));

  let date = 0;
  if (!Number.isNaN(dayDiff) && dayDiff >= -2) {
    const absDiff = Math.abs(dayDiff);
    if (absDiff <= 1) date = 5;
    else if (absDiff <= 3) date = 3;
    else if (absDiff <= 7) date = 1;
  }

  const deterministic_score = Number(
    Math.min(100, category + color + brand + features + location + date).toFixed(2),
  );

  const reasons: string[] = [];
  if (category > 0) reasons.push(`same category (${source.category.replace('_', ' ')})`);
  if (color >= 15) reasons.push(`matching ${srcPrimary} color`);
  if (brand >= 15) reasons.push(`matching brand (${source.brand || source.ai_attributes?.brand})`);
  if (features >= 8) reasons.push('overlapping description/feature keywords');
  if (location >= 5) reasons.push('nearby location');
  if (date >= 3) reasons.push('close event dates');

  const explanation =
    reasons.length > 0
      ? `Deterministic match (${deterministic_score}/100) based on ${reasons.join(', ')}.`
      : `Deterministic baseline score (${deterministic_score}/100) across category, attributes, location, and date.`;

  return {
    deterministic_score,
    score_breakdown: { category, color, brand, features, location, date },
    explanation,
  };
}
