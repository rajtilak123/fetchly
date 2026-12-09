import { describe, expect, it } from 'vitest';
import { computeDeterministicMatch, type MatchableItem } from '@/lib/matching/scoring';

const baseLost: MatchableItem = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: 'aaaa1111-1111-4111-8111-111111111111',
  type: 'lost',
  status: 'open',
  title: 'Black Sony Wireless Earbuds Case',
  description: 'Matte black Sony wireless earbuds charging case with corner scratch.',
  category: 'electronics',
  brand: 'Sony',
  primary_color: 'black',
  secondary_color: 'silver',
  distinguishing_features: ['corner scratch', 'matte finish'],
  location_text: 'Central Library 2nd Floor',
  event_date: '2026-12-08',
};

const baseFound: MatchableItem = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: 'bbbb2222-2222-4222-8222-222222222222',
  type: 'found',
  status: 'open',
  title: 'Black Sony Earbuds Charging Case',
  description: 'Matte black Sony wireless earbuds case with corner scratch.',
  category: 'electronics',
  brand: 'Sony',
  primary_color: 'black',
  secondary_color: 'silver',
  distinguishing_features: ['corner scratch', 'matte finish'],
  location_text: 'Central Library 2nd Floor',
  event_date: '2026-12-08',
};

describe('Deterministic matching scoring engine', () => {
  it('awards >= 90 on exact match across dimensions', () => {
    const res = computeDeterministicMatch(baseLost, baseFound);
    expect(res.deterministic_score).toBeGreaterThanOrEqual(90);
    expect(res.score_breakdown.category).toBe(25);
    expect(res.score_breakdown.color).toBe(20);
    expect(res.score_breakdown.location).toBe(10);
    expect(res.score_breakdown.date).toBe(5);
  });

  it('scores category mismatch low (< 45)', () => {
    const res = computeDeterministicMatch(baseLost, {
      ...baseFound,
      category: 'wallet_bag',
      brand: 'Coach',
      primary_color: 'brown',
      secondary_color: null,
      title: 'Brown Leather Bifold Wallet',
      description: 'Found a brown leather wallet near bus stop.',
      distinguishing_features: ['zipper pocket'],
      location_text: 'Transit Station',
    });
    expect(res.score_breakdown.category).toBe(0);
    expect(res.deterministic_score).toBeLessThan(45);
  });

  it('handles partial color and implausible > 2 days prior found date', () => {
    const partialColor = computeDeterministicMatch(baseLost, {
      ...baseFound,
      secondary_color: 'grey',
    });
    expect(partialColor.score_breakdown.color).toBe(15);

    const tenDaysBefore = computeDeterministicMatch(baseLost, {
      ...baseFound,
      event_date: '2026-11-28',
    });
    expect(tenDaysBefore.score_breakdown.date).toBe(0);
  });
});
