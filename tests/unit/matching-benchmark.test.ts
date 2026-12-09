import { describe, expect, it } from 'vitest';
import {
  computeDeterministicMatch,
  prepareMatchItem,
  scorePreparedMatch,
  tokenizeText,
  type MatchableItem,
} from '@/lib/matching/scoring';

function makeCandidate(index: number): MatchableItem {
  return {
    id: `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`,
    user_id: 'bbbb2222-2222-4222-8222-222222222222',
    type: 'found',
    status: 'open',
    title: `Black Sony Wireless Earbuds Case Variant ${index}`,
    description:
      'Matte black Sony WF-1000XM5 wireless earbuds charging case with corner scuff, leather sleeve, and braided lanyard.',
    category: index % 3 === 0 ? 'wallet_bag' : 'electronics',
    brand: index % 2 === 0 ? 'Sony' : 'Apple',
    primary_color: 'black',
    secondary_color: 'silver',
    distinguishing_features: ['corner scuff', 'matte finish', 'braided lanyard'],
    ai_attributes: {
      material: 'polycarbonate',
      visible_text: 'SONY WF1000',
      distinguishing_features: ['hinge scratch'],
    },
    location_text: 'Central Library 2nd Floor North Wing',
    event_date: '2026-12-08',
  };
}

describe('Matching scoring edge cases & batch precomputation benchmark', () => {
  const source: MatchableItem = {
    id: '11111111-1111-4111-8111-111111111111',
    user_id: 'aaaa1111-1111-4111-8111-111111111111',
    type: 'lost',
    status: 'open',
    title: 'Black Sony Wireless Earbuds Case',
    description:
      'Lost matte black Sony WF-1000XM5 charging case with corner scuff and braided lanyard near Central Library.',
    category: 'electronics',
    brand: null,
    primary_color: null,
    secondary_color: 'silver',
    distinguishing_features: ['corner scuff', 'matte finish'],
    ai_attributes: {
      brand: 'Sony',
      model: 'WF-1000XM5',
      primary_color: 'black',
      material: 'polycarbonate',
      visible_text: 'SONY',
    },
    location_text: 'Central Library 2nd Floor',
    event_date: '2026-12-08',
  };

  it('handles stop words, punctuation, null input, and date proximity boundaries accurately', () => {
    expect(tokenizeText(null).size).toBe(0);
    expect(tokenizeText('the a and near with my lost found').size).toBe(0);
    expect(Array.from(tokenizeText('Sony WF-1000XM5!'))).toEqual(['sony', 'wf', '1000xm5']);

    // Direct + AI attributes fallback (when model matches too -> 20 pts brand/model)
    const cand = {
      ...makeCandidate(2),
      ai_attributes: { ...makeCandidate(2).ai_attributes, model: 'WF-1000XM5' },
    };
    const res = computeDeterministicMatch(source, cand);
    expect(res.score_breakdown.category).toBe(25);
    expect(res.score_breakdown.color).toBe(20);
    expect(res.score_breakdown.brand).toBe(20);
    expect(res.score_breakdown.date).toBe(5);

    // Exactly 2 days before lost date is permitted (3 pts)
    const twoDaysBefore = computeDeterministicMatch(source, { ...cand, event_date: '2026-12-06' });
    expect(twoDaysBefore.score_breakdown.date).toBe(3);

    // 3 days before lost date is implausible (0 pts)
    const threeDaysBefore = computeDeterministicMatch(source, { ...cand, event_date: '2026-12-05' });
    expect(threeDaysBefore.score_breakdown.date).toBe(0);

    // Cross primary/secondary color still awards 5 pts
    const crossColor = computeDeterministicMatch(
      { ...source, primary_color: 'black', secondary_color: null, ai_attributes: null },
      { ...cand, primary_color: 'silver', secondary_color: 'black', ai_attributes: null },
    );
    expect(crossColor.score_breakdown.color).toBe(5);
  });

  it('extracts model tokens across ai_attributes.model, title, and description consistently', () => {
    const modelInDescLost: MatchableItem = {
      id: '11111111-1111-4111-8111-111111111112',
      user_id: 'aaaa1111-1111-4111-8111-111111111111',
      type: 'lost',
      status: 'open',
      title: 'Matte Black Sony Headphones',
      description: 'Lost matte black Sony WH-1000XM5 wireless headphones at North Campus Cafe.',
      category: 'electronics',
      brand: 'Sony',
      primary_color: 'black',
      secondary_color: null,
      distinguishing_features: [],
      ai_attributes: null,
      location_text: 'North Campus Cafe',
      event_date: '2026-12-08',
    };

    const modelInAiFound: MatchableItem = {
      ...modelInDescLost,
      id: '22222222-2222-4222-8222-222222222223',
      user_id: 'bbbb2222-2222-4222-8222-222222222222',
      type: 'found',
      title: 'Found Black Over-Ear Audio Device',
      description: 'Found black wireless audio gear near cafe table.',
      ai_attributes: { model: 'WH-1000XM5' },
    };

    // Description ("WH-1000XM5") matches ai_attributes.model ("WH-1000XM5") -> 20 brand/model points
    const descVsAi = computeDeterministicMatch(modelInDescLost, modelInAiFound);
    expect(descVsAi.score_breakdown.brand).toBe(20);

    // Title ("WH-1000XM5") matches ai_attributes.model ("WH-1000XM5") -> 20 brand/model points
    const titleVsAi = computeDeterministicMatch(
      {
        ...modelInDescLost,
        title: 'Lost Sony WH-1000XM5 Headphones',
        description: 'Lost near North Campus Cafe.',
      },
      modelInAiFound,
    );
    expect(titleVsAi.score_breakdown.brand).toBe(20);

    // ai_attributes.model matches ai_attributes.model -> 20 brand/model points
    const aiVsAi = computeDeterministicMatch(
      {
        ...modelInDescLost,
        title: 'Lost Black Sony Audio Device',
        description: 'Lost near North Campus Cafe.',
        ai_attributes: { model: 'WH-1000XM5' },
      },
      modelInAiFound,
    );
    expect(aiVsAi.score_breakdown.brand).toBe(20);
  });

  it('produces identical results with prepareMatchItem + scorePreparedMatch and completes 1,000 candidates fast', () => {
    const candidates = Array.from({ length: 1000 }, (_, i) => makeCandidate(i));

    const t0 = performance.now();
    const baseline = candidates.map((c) => computeDeterministicMatch(source, c));
    const baselineMs = performance.now() - t0;

    const t1 = performance.now();
    const preparedSource = prepareMatchItem(source);
    const optimized = candidates.map((c) => scorePreparedMatch(preparedSource, prepareMatchItem(c)));
    const optimizedMs = performance.now() - t1;

    expect(optimized).toEqual(baseline);
    expect(optimizedMs).toBeLessThan(250);
    // Emit readable benchmark line in test output for empirical comparison
    console.info(
      `[Benchmark] 1000 candidates: baseline=${baselineMs.toFixed(2)}ms, prepared=${optimizedMs.toFixed(2)}ms`,
    );
  });
});
