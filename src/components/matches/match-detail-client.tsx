'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { ItemImage } from '@/components/items/item-image';
import { ScoreBreakdownLedger } from '@/components/matches/score-breakdown';
import { Badge, Button, Notice, Panel } from '@/components/ui/primitives';
import type { ScoreBreakdown } from '@/lib/matching/scoring';
import { formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface MatchItemSide {
  id: string;
  type: 'lost' | 'found';
  title: string;
  description: string;
  category: string;
  brand: string | null;
  primary_color: string | null;
  location_text: string;
  event_date: string;
  has_image: boolean;
  can_view_image: boolean;
}

interface MatchDetailPayload {
  id: string;
  deterministic_score: number;
  ai_semantic_rating: 'high' | 'medium' | 'low' | null;
  score_breakdown: Partial<ScoreBreakdown>;
  explanation: string;
  status: string;
  is_verified_match: boolean;
  user_role: 'owner' | 'finder';
  active_verification_id: string | null;
  recovery_id: string | null;
  lost_item: MatchItemSide;
  found_item: MatchItemSide;
}

export function MatchDetailClient({ matchId }: { matchId: string }) {
  const router = useRouter();
  const [match, setMatch] = useState<MatchDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMatch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${matchId}`);
      if (!res.ok) {
        setError('Unable to load match details.');
        return;
      }
      const data = (await res.json()) as { match: MatchDetailPayload };
      setMatch(data.match);
    } catch {
      setError('Network error while loading match.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void loadMatch();
  }, [loadMatch]);

  async function handleStartVerification() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${matchId}/verify`, { method: 'POST' });
      const data = (await res.json()) as {
        verification_session?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.verification_session?.id) {
        setError(data.error?.message ?? 'Unable to generate verification questions right now.');
        return;
      }
      router.push(`/verifications/${data.verification_session.id}`);
    } catch {
      setError('Network error while starting verification.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDismiss() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${matchId}/dismiss`, { method: 'POST' });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? 'Could not dismiss match.');
        return;
      }
      await loadMatch();
    } catch {
      setError('Network error while dismissing match.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="h-64 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
    );
  }

  if (error && !match) {
    return (
      <Notice tone="danger" title="Match unavailable">
        {error}
      </Notice>
    );
  }

  if (!match) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D9D0C1] pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={match.is_verified_match ? 'sage' : 'signal'}>
              {match.is_verified_match
                ? 'Verified Ownership'
                : 'AI-Assisted Suggestion — Verification Required'}
            </Badge>
            <Badge tone="neutral">{match.status.replace('_', ' ')}</Badge>
            <span className="font-display text-sm font-bold tabular-nums">
              Deterministic Score: {Math.round(match.deterministic_score)}/100
            </span>
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold text-[#20201D]">
            Match Comparison & Verification
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {match.recovery_id ? (
            <Link
              href={`/recoveries/${match.recovery_id}`}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-[#20201D] px-4 text-sm font-medium text-[#FFFEFA] hover:bg-[#353530]"
            >
              Open Recovery Tracker <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          ) : (
            <>
              {match.user_role === 'owner' &&
                ['suggested', 'verification_pending'].includes(match.status) && (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={busy}
                    onClick={() => void handleStartVerification()}
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    {busy
                      ? 'Generating Questions...'
                      : match.active_verification_id
                        ? 'Resume Ownership Verification'
                        : 'Verify Ownership (3 Questions)'}
                  </Button>
                )}
              {['suggested', 'verification_pending'].includes(match.status) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleDismiss()}
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  Dismiss Match
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {error && (
        <Notice tone="danger" title="Error">
          {error}
        </Notice>
      )}

      <Panel className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold">Deterministic Score Breakdown</h2>
          {match.ai_semantic_rating && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#20201D]/75">
              <Sparkles className="h-3.5 w-3.5 text-[#F06436]" aria-hidden="true" />
              Gemini Advisory Rating: <strong className="capitalize">{match.ai_semantic_rating}</strong>
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-[#20201D]/80">{match.explanation}</p>
        <div className="mt-4 border-t border-[#D9D0C1] pt-4">
          <ScoreBreakdownLedger breakdown={match.score_breakdown} />
        </div>
      </Panel>

      <div className="grid gap-6 md:grid-cols-2">
        {[
          { label: 'Lost Report (Owner)', item: match.lost_item },
          { label: 'Found Report (Finder)', item: match.found_item },
        ].map(({ label, item }) => (
          <Panel key={item.id} className="p-5">
            <p className="text-xs font-semibold tracking-wide text-[#20201D]/60 uppercase">
              {label}
            </p>
            <h3 className="mt-1 font-display text-xl font-bold">{item.title}</h3>
            <p className="mt-0.5 text-xs text-[#20201D]/65">
              {formatCategoryLabel(item.category)} · {item.location_text} ·{' '}
              <span className="tabular-nums">{formatDateShort(item.event_date)}</span>
            </p>

            <div className="mt-4">
              <ItemImage
                itemId={item.id}
                alt={item.title}
                hasImage={item.has_image}
                canViewImage={item.can_view_image}
                className="h-52 w-full"
              />
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[#20201D]/80">{item.description}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-[#20201D]/70">
              {item.brand && <Badge tone="neutral">Brand: {item.brand}</Badge>}
              {item.primary_color && (
                <Badge tone="neutral">Color: {item.primary_color}</Badge>
              )}
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
