'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Lock, RefreshCw, Sparkles } from 'lucide-react';
import { ItemImage } from '@/components/items/item-image';
import { ScoreBreakdownLedger } from '@/components/matches/score-breakdown';
import { Badge, Button, Notice, Panel } from '@/components/ui/primitives';
import type { ScoreBreakdown } from '@/lib/matching/scoring';
import { formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface ItemDetail {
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
  ai_attributes: Record<string, unknown>;
  ai_status: 'pending' | 'completed' | 'failed';
  location_text: string;
  event_date: string;
  has_image: boolean;
  has_private_notes?: boolean;
}

interface MatchItem {
  id: string;
  deterministic_score: number;
  ai_semantic_rating: 'high' | 'medium' | 'low' | null;
  score_breakdown: Partial<ScoreBreakdown>;
  explanation: string;
  status: string;
  is_verified_match: boolean;
  recovery_id: string | null;
  counterpart_summary: {
    id: string;
    type: string;
    title: string;
    location_text: string;
    event_date: string;
  } | null;
}

export function ItemDetailClient({
  itemId,
  currentUserId,
}: {
  itemId: string;
  currentUserId: string;
}) {
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  const loadItemAndMatches = useCallback(async () => {
    setError(null);
    try {
      const itemRes = await fetch(`/api/items/${itemId}`);
      if (!itemRes.ok) {
        setError('Item report could not be loaded.');
        setLoading(false);
        return null;
      }
      const itemJson = (await itemRes.json()) as { item: ItemDetail };
      setItem(itemJson.item);

      if (itemJson.item.user_id === currentUserId) {
        const matchRes = await fetch(`/api/matches?itemId=${itemId}`);
        if (matchRes.ok) {
          const matchJson = (await matchRes.json()) as { matches: MatchItem[] };
          setMatches(matchJson.matches ?? []);
        }
      }
      return itemJson.item;
    } catch {
      setError('Network error while loading item details.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [itemId, currentUserId]);

  const runAnalysis = useCallback(async () => {
    setAnalyzing(true);
    setAiError(null);
    try {
      const res = await fetch(`/api/items/${itemId}/analyze`, { method: 'POST' });
      const data = (await res.json()) as {
        item?: Partial<ItemDetail>;
        ai_error?: string | null;
      };
      if (!res.ok) {
        setAiError('AI analysis request failed — showing deterministic matches.');
      } else if (data.item?.ai_status === 'failed') {
        setAiError('AI analysis unavailable — showing deterministic matches.');
      }
      await loadItemAndMatches();
    } catch {
      setAiError('AI analysis unavailable — showing deterministic matches.');
    } finally {
      setAnalyzing(false);
    }
  }, [itemId, loadItemAndMatches]);

  useEffect(() => {
    void (async () => {
      const loaded = await loadItemAndMatches();
      if (
        loaded &&
        loaded.user_id === currentUserId &&
        loaded.ai_status === 'pending' &&
        !autoTriggeredRef.current
      ) {
        autoTriggeredRef.current = true;
        void runAnalysis();
      }
    })();
  }, [loadItemAndMatches, currentUserId, runAnalysis]);

  if (loading) {
    return (
      <div className="h-64 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
    );
  }

  if (error || !item) {
    return (
      <Notice tone="danger" title="Error">
        {error ?? 'Item not found.'}
      </Notice>
    );
  }

  const isOwner = item.user_id === currentUserId;
  const canViewImage = item.type === 'lost' || isOwner;
  const aiSummary =
    typeof item.ai_attributes?.summary === 'string' ? item.ai_attributes.summary : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D9D0C1] pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={item.type === 'found' ? 'signal' : 'ink'}>{item.type}</Badge>
            <Badge tone={item.status === 'recovered' ? 'sage' : 'neutral'}>
              {item.status.replace('_', ' ')}
            </Badge>
            <Badge tone={item.ai_status === 'completed' ? 'sage' : 'neutral'}>
              {analyzing ? 'Analyzing with AI...' : `AI: ${item.ai_status}`}
            </Badge>
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold text-[#20201D]">{item.title}</h1>
          <p className="mt-1 text-sm text-[#20201D]/70">
            {formatCategoryLabel(item.category)} · {item.location_text} ·{' '}
            <span className="tabular-nums">{formatDateShort(item.event_date)}</span>
          </p>
        </div>

        {isOwner && (item.ai_status === 'failed' || item.ai_status === 'pending') && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void runAnalysis()}
            disabled={analyzing}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${analyzing ? 'animate-spin' : ''}`} />
            {analyzing ? 'Analyzing...' : 'Retry AI Analysis'}
          </Button>
        )}
      </div>

      {analyzing && (
        <Notice tone="neutral" title="Analyzing item photo & details with AI...">
          Your report and deterministic matches are already saved below. Optional Gemini visual
          enrichment is running and will refresh this view automatically.
        </Notice>
      )}

      {(aiError || item.ai_status === 'failed') && !analyzing && (
        <Notice tone="signal" title="AI analysis unavailable — showing deterministic matches">
          Deterministic scoring still ran using your item attributes. You can retry Gemini visual
          enrichment at any time.
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <ItemImage
            itemId={item.id}
            alt={item.title}
            hasImage={item.has_image}
            canViewImage={canViewImage}
            className="h-64 w-full"
          />

          <Panel className="p-5 text-sm">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-[#20201D]/65">
              Public Attributes
            </h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#20201D]/65">Brand</dt>
                <dd className="font-medium">{item.brand ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#20201D]/65">Primary Color</dt>
                <dd className="font-medium capitalize">{item.primary_color ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#20201D]/65">Secondary Color</dt>
                <dd className="font-medium capitalize">{item.secondary_color ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-[#20201D]/65">Description</dt>
                <dd className="mt-1 text-[#20201D]/85">{item.description}</dd>
              </div>
              {item.distinguishing_features.length > 0 && (
                <div>
                  <dt className="text-[#20201D]/65">Visible Features</dt>
                  <dd className="mt-1.5 flex flex-wrap gap-1.5">
                    {item.distinguishing_features.map((f) => (
                      <Badge key={f} tone="neutral">
                        {f}
                      </Badge>
                    ))}
                  </dd>
                </div>
              )}
            </dl>

            {isOwner && item.has_private_notes && (
              <div className="mt-4 flex items-center gap-2 border-t border-[#D9D0C1] pt-3 text-xs text-[#20201D]/75">
                <Lock className="h-3.5 w-3.5 text-[#F06436]" aria-hidden="true" />
                Encrypted private verification notes are stored safely on the server.
              </div>
            )}
          </Panel>

          {aiSummary && (
            <Panel className="p-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
                <h2 className="font-display text-sm font-semibold">
                  Advisory AI Visual Summary
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#20201D]/80">{aiSummary}</p>
            </Panel>
          )}
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">
              Deterministic Matches ({matches.length})
            </h2>
            <span className="text-xs text-[#20201D]/65">
              Ranked strictly by deterministic_score (0–100)
            </span>
          </div>

          {!isOwner ? (
            <Notice tone="neutral">
              Ranked matches are visible only to the user who filed this report.
            </Notice>
          ) : matches.length === 0 ? (
            <Panel className="p-6 text-center text-sm text-[#20201D]/70">
              No opposite-type open items scored 45+ against this report yet.
            </Panel>
          ) : (
            <div className="space-y-4">
              {matches.map((m) => (
                <Panel key={m.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={m.is_verified_match ? 'sage' : 'signal'}>
                          {m.is_verified_match ? 'Verified Match' : 'AI-Assisted Suggestion'}
                        </Badge>
                        <span className="font-display text-sm font-bold tabular-nums">
                          Score: {Math.round(m.deterministic_score)}/100
                        </span>
                        {m.ai_semantic_rating && (
                          <Badge tone="neutral">AI Advisory: {m.ai_semantic_rating}</Badge>
                        )}
                      </div>
                      <h3 className="mt-2 font-display text-lg font-semibold">
                        {m.counterpart_summary?.title ?? 'Matched Item'}
                      </h3>
                      <p className="text-xs text-[#20201D]/65">
                        {m.counterpart_summary?.location_text} ·{' '}
                        <span className="tabular-nums">
                          {formatDateShort(m.counterpart_summary?.event_date)}
                        </span>
                      </p>
                    </div>

                    <Link
                      href={m.recovery_id ? `/recoveries/${m.recovery_id}` : `/matches/${m.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#20201D] px-3.5 text-xs font-medium text-[#FFFEFA] hover:bg-[#353530]"
                    >
                      {m.recovery_id ? 'Open Recovery' : 'Review & Verify'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-[#20201D]/80">{m.explanation}</p>

                  <div className="mt-4 border-t border-[#D9D0C1] pt-3">
                    <ScoreBreakdownLedger breakdown={m.score_breakdown} />
                  </div>
                </Panel>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
