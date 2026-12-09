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

export interface PreparedItemProfile {
  item: MatchableItem;
  category: string;
  primaryColor: string;
  secondaryColor: string;
  brand: string;
  rawModel: string;
  modelTokens: Set<string>;
  featureTokens: Set<string>;
  locationTokens: Set<string>;
  eventDateMs: number;
}

const NON_ALNUM_REGEX = /[^a-z0-9\s]/g;
const WHITESPACE_REGEX = /\s+/;
const DAY_MS = 1000 * 60 * 60 * 24;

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

function addTokensInto(text: string | null | undefined, target: Set<string>): void {
  if (!text) return;
  const parts = text.toLowerCase().replace(NON_ALNUM_REGEX, ' ').split(WHITESPACE_REGEX);
  for (let i = 0; i < parts.length; i += 1) {
    const token = parts[i];
    if (token.length >= 2 && !STOP_WORDS.has(token)) {
      target.add(token);
    }
  }
}

export function tokenizeText(text: string | null | undefined): Set<string> {
  const result = new Set<string>();
  addTokensInto(text, result);
  return result;
}

function normalizeStr(val: string | null | undefined): string {
  return (val ?? '').trim().toLowerCase();
}

function jaccardOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of smaller) {
    if (larger.has(token)) intersection += 1;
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
 * Precomputes normalized attributes and token sets once per item
 * so batch matching avoids O(N) redundant tokenization of the source item.
 */
export function prepareMatchItem(item: MatchableItem): PreparedItemProfile {
  const featureTokens = new Set<string>();
  addTokensInto(item.title, featureTokens);
  addTokensInto(item.description, featureTokens);
  addTokensInto(item.ai_attributes?.material, featureTokens);
  addTokensInto(item.ai_attributes?.visible_text, featureTokens);

  for (const feat of item.distinguishing_features) {
    addTokensInto(feat, featureTokens);
  }
  if (item.ai_attributes?.distinguishing_features) {
    for (const feat of item.ai_attributes.distinguishing_features) {
      addTokensInto(feat, featureTokens);
    }
  }

  const modelTokens = new Set<string>();
  addTokensInto(item.ai_attributes?.model, modelTokens);
  addTokensInto(item.title, modelTokens);
  addTokensInto(item.description, modelTokens);

  return {
    item,
    category: normalizeStr(item.category),
    primaryColor: getEffectiveField(item.primary_color, item.ai_attributes?.primary_color),
    secondaryColor: getEffectiveField(item.secondary_color, item.ai_attributes?.secondary_color),
    brand: getEffectiveField(item.brand, item.ai_attributes?.brand),
    rawModel: normalizeStr(item.ai_attributes?.model),
    modelTokens,
    featureTokens,
    locationTokens: tokenizeText(item.location_text),
    eventDateMs: Date.parse(`${item.event_date}T00:00:00Z`),
  };
}

/**
 * Scores a candidate against an already-prepared source profile.
 */
export function scorePreparedMatch(
  src: PreparedItemProfile,
  cand: PreparedItemProfile,
): DeterministicMatchResult {
  // 1. Category (25 pts)
  const category = src.category === cand.category ? 25 : 0;

  // 2. Color (20 pts: primary = 15, secondary/cross = 5)
  let color = 0;
  if (src.primaryColor && cand.primaryColor && src.primaryColor === cand.primaryColor) {
    color += 15;
  }
  if (
    (src.secondaryColor && cand.secondaryColor && src.secondaryColor === cand.secondaryColor) ||
    (src.primaryColor && cand.secondaryColor && src.primaryColor === cand.secondaryColor) ||
    (src.secondaryColor && cand.primaryColor && src.secondaryColor === cand.primaryColor)
  ) {
    color += 5;
  }

  // 3. Brand / Model (20 pts: brand = 15, model overlap = 5)
  let brand = 0;
  const sameBrand = Boolean(src.brand && cand.brand && src.brand === cand.brand);
  if (sameBrand) {
    brand += 15;
  }
  if (sameBrand && jaccardOverlap(src.modelTokens, cand.modelTokens) > 0) {
    brand += 5;
  } else if (src.rawModel && cand.rawModel && src.rawModel === cand.rawModel) {
    brand += 5;
  }

  // 4. Distinguishing features & keyword overlap (20 pts)
  const featureJaccard = jaccardOverlap(src.featureTokens, cand.featureTokens);
  const features = Math.min(20, Math.round(featureJaccard * 40));

  // 5. Location overlap (10 pts)
  const locJaccard = jaccardOverlap(src.locationTokens, cand.locationTokens);
  const location = Math.min(10, Math.round(locJaccard * 10));

  // 6. Event date proximity (5 pts)
  const lostMs = src.item.type === 'lost' ? src.eventDateMs : cand.eventDateMs;
  const foundMs = src.item.type === 'found' ? src.eventDateMs : cand.eventDateMs;
  const dayDiff = Math.round((foundMs - lostMs) / DAY_MS);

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
  if (category > 0) reasons.push(`same category (${src.item.category.replace('_', ' ')})`);
  if (color >= 15) reasons.push(`matching ${src.primaryColor} color`);
  if (brand >= 15) {
    reasons.push(`matching brand (${src.item.brand || src.item.ai_attributes?.brand})`);
  }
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

/**
 * Authoritative deterministic match scoring engine (0-100 points).
 * AI confidence is never included in deterministic_score.
 */
export function computeDeterministicMatch(
  source: MatchableItem,
  candidate: MatchableItem,
): DeterministicMatchResult {
  return scorePreparedMatch(prepareMatchItem(source), prepareMatchItem(candidate));
}
