'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Lock, ShieldCheck, Sparkles, XCircle } from 'lucide-react';
import { ScoreBreakdownLedger } from '@/components/matches/score-breakdown';
import { Badge, Button, Notice, Panel } from '@/components/ui/primitives';
import type { ScoreBreakdown } from '@/lib/matching/scoring';
import { formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface MatchSummary {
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
  counterpart_summary: {
    id: string;
    type: 'lost' | 'found';
    title: string;
    category: string;
    location_text: string;
    event_date: string;
    has_image: boolean;
    can_view_image: boolean;
  } | null;
}

const STATUS_FILTERS = [
  'all',
  'suggested',
  'verification_pending',
  'verified',
  'rejected',
  'dismissed',
] as const;

export function MatchesClient() {
  const router = useRouter();
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('all');
  const [loading, setLoading] = useState(true);
  const [busyMatchId, setBusyMatchId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter === 'all' ? '' : `?status=${statusFilter}`;
      const res = await fetch(`/api/matches${qs}`);
      if (!res.ok) {
        setError('Unable to load matches.');
        return;
      }
      const data = (await res.json()) as { matches: MatchSummary[] };
      setMatches(data.matches ?? []);
    } catch {
      setError('Network error while loading matches.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  async function handleStartVerification(matchId: string) {
    setError(null);
    setBusyMatchId(matchId);
    try {
      const res = await fetch(`/api/matches/${matchId}/verify`, { method: 'POST' });
      const data = (await res.json()) as {
        verification_session?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.verification_session?.id) {
        setError(data.error?.message ?? 'Could not start verification challenge.');
        return;
      }
      router.push(`/verifications/${data.verification_session.id}`);
    } catch {
      setError('Network error while starting verification.');
    } finally {
      setBusyMatchId(null);
    }
  }

  async function handleDismiss(matchId: string) {
    setError(null);
    setBusyMatchId(matchId);
    try {
      const res = await fetch(`/api/matches/${matchId}/dismiss`, { method: 'POST' });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? 'Could not dismiss match.');
        return;
      }
      await loadMatches();
    } catch {
      setError('Network error while dismissing match.');
    } finally {
      setBusyMatchId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#D9D0C1] pb-5">
        <p className="text-xs font-semibold tracking-wide text-[#F06436] uppercase">
          Ranked Suggestions
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold">Matches</h1>
        <p className="mt-1 text-sm text-[#20201D]/75">
          Ordered strictly by authoritative deterministic scoring (0–100). Found-item photos stay
          locked until ownership verification passes.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter matches by status">
        {STATUS_FILTERS.map((st) => (
          <button
            key={st}
            type="button"
            aria-pressed={statusFilter === st}
            onClick={() => setStatusFilter(st)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
              statusFilter === st
                ? 'bg-[#20201D] text-[#FFFEFA]'
                : 'border border-[#D9D0C1] bg-[#FFFEFA] text-[#20201D] hover:bg-[#F5F1E8]'
            }`}
          >
            {st.replace('_', ' ')}
          </button>
        ))}
      </div>

      {error && (
        <Notice tone="danger" title="Action error">
          {error}
        </Notice>
      )}

      {loading ? (
        <div className="h-56 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
      ) : matches.length === 0 ? (
        <Panel className="p-8 text-center text-sm text-[#20201D]/70">
          No matches found for this filter.
        </Panel>
      ) : (
        <div className="space-y-4">
          {matches.map((m) => (
            <Panel key={m.id} className="p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={m.is_verified_match ? 'sage' : 'signal'}>
                      {m.is_verified_match
                        ? 'Verified Match'
                        : 'AI-Assisted Suggestion — Not Verified'}
                    </Badge>
                    <Badge tone="neutral">{m.status.replace('_', ' ')}</Badge>
                    <span className="font-display text-sm font-bold tabular-nums">
                      Deterministic: {Math.round(m.deterministic_score)}/100
                    </span>
                    {m.ai_semantic_rating && (
                      <span className="inline-flex items-center gap-1 text-xs text-[#20201D]/70">
                        <Sparkles className="h-3.5 w-3.5 text-[#F06436]" aria-hidden="true" />
                        Gemini advisory: {m.ai_semantic_rating}
                      </span>
                    )}
                  </div>

                  <Link
                    href={`/matches/${m.id}`}
                    className="mt-2 block font-display text-xl font-semibold hover:underline"
                  >
                    {m.counterpart_summary?.title ?? 'Matched Report'}
                  </Link>
                  <p className="mt-0.5 text-xs text-[#20201D]/65">
                    {m.counterpart_summary
                      ? `${formatCategoryLabel(m.counterpart_summary.category)} · ${m.counterpart_summary.location_text} · ${formatDateShort(m.counterpart_summary.event_date)}`
                      : ''}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-[#20201D]/85">{m.explanation}</p>

                  {m.counterpart_summary?.type === 'found' &&
                    m.counterpart_summary.has_image &&
                    !m.counterpart_summary.can_view_image && (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#20201D]/65">
                        <Lock className="h-3.5 w-3.5 text-[#F06436]" aria-hidden="true" />
                        Found-item photo locked until verification passes.
                      </p>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {m.recovery_id ? (
                    <Link
                      href={`/recoveries/${m.recovery_id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#20201D] px-4 text-xs font-medium text-[#FFFEFA] hover:bg-[#353530]"
                    >
                      Open Recovery <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : (
                    <>
                      {m.user_role === 'owner' &&
                        ['suggested', 'verification_pending'].includes(m.status) && (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={busyMatchId === m.id}
                            onClick={() => void handleStartVerification(m.id)}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            {busyMatchId === m.id
                              ? 'Preparing Challenge...'
                              : m.active_verification_id
                                ? 'Resume Verification'
                                : 'Verify Ownership'}
                          </Button>
                        )}
                      {['suggested', 'verification_pending'].includes(m.status) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyMatchId === m.id}
                          onClick={() => void handleDismiss(m.id)}
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          Dismiss
                        </Button>
                      )}
                      <Link
                        href={`/matches/${m.id}`}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 text-xs font-medium hover:bg-[#F5F1E8]"
                      >
                        Details
                      </Link>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-4 border-t border-[#D9D0C1] pt-4">
                <ScoreBreakdownLedger breakdown={m.score_breakdown} />
              </div>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
