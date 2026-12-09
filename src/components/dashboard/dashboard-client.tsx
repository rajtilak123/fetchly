'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  FileText,
  Handshake,
  Plus,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Badge, Notice, Panel } from '@/components/ui/primitives';
import { cn, formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface MeResponse {
  profile: { id: string; email: string; full_name: string; phone: string | null };
  is_demo?: boolean;
  persona?: {
    key: 'owner' | 'finder';
    full_name: string;
    role_label: string;
  } | null;
  counts: {
    open_lost: number;
    open_found: number;
    pending_matches: number;
    active_recoveries: number;
    unread_notifications: number;
  };
}

interface ItemRow {
  id: string;
  type: 'lost' | 'found';
  status: string;
  title: string;
  category: string;
  ai_status: string;
  location_text: string;
  event_date: string;
}

interface MatchRow {
  id: string;
  deterministic_score: number;
  ai_semantic_rating: 'high' | 'medium' | 'low' | null;
  explanation: string;
  status: string;
  is_verified_match: boolean;
  user_role: 'owner' | 'finder';
  recovery_id: string | null;
  counterpart_summary: {
    id: string;
    type: string;
    title: string;
    location_text: string;
    event_date: string;
  } | null;
}

interface RecoveryRow {
  id: string;
  status: string;
  user_role: 'owner' | 'finder';
  item_title: string;
  handover_location: string | null;
  handover_time: string | null;
}

interface NotificationRow {
  id: string;
  title: string;
  message: string;
  is_read: boolean;
  related_item_id: string | null;
  related_match_id: string | null;
  related_recovery_id: string | null;
  created_at: string;
}

type TabKey = 'overview' | 'reports' | 'matches' | 'recoveries' | 'notifications';

export function DashboardClient() {
  const [tab, setTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [recoveries, setRecoveries] = useState<RecoveryRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meRes, itemsRes, matchesRes, recRes, notifRes] = await Promise.all([
        fetch('/api/me'),
        fetch('/api/items?scope=mine&limit=20'),
        fetch('/api/matches'),
        fetch('/api/recoveries'),
        fetch('/api/notifications?limit=20'),
      ]);

      if (!meRes.ok) {
        setError('Unable to load your dashboard profile and summary.');
        return;
      }

      const [meJson, itemsJson, matchesJson, recJson, notifJson] = await Promise.all([
        meRes.json() as Promise<MeResponse>,
        itemsRes.ok ? (itemsRes.json() as Promise<{ items: ItemRow[] }>) : { items: [] },
        matchesRes.ok ? (matchesRes.json() as Promise<{ matches: MatchRow[] }>) : { matches: [] },
        recRes.ok ? (recRes.json() as Promise<{ recoveries: RecoveryRow[] }>) : { recoveries: [] },
        notifRes.ok
          ? (notifRes.json() as Promise<{ notifications: NotificationRow[] }>)
          : { notifications: [] },
      ]);

      setMe(meJson);
      setItems(itemsJson.items ?? []);
      setMatches(matchesJson.matches ?? []);
      setRecoveries(recJson.recoveries ?? []);
      setNotifications(notifJson.notifications ?? []);
    } catch {
      setError('Network error while loading dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function markNotificationRead(id: string) {
    const res = await fetch(`/api/notifications/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ is_read: true }),
    });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      setMe((prev) =>
        prev
          ? {
              ...prev,
              counts: {
                ...prev.counts,
                unread_notifications: Math.max(0, prev.counts.unread_notifications - 1),
              },
            }
          : prev,
      );
    }
  }

  const stats = useMemo(
    () =>
      me
        ? [
            { label: 'Open Lost', value: me.counts.open_lost },
            { label: 'Open Found', value: me.counts.open_found },
            { label: 'Pending Matches', value: me.counts.pending_matches },
            { label: 'Active Recoveries', value: me.counts.active_recoveries },
            { label: 'Unread Alerts', value: me.counts.unread_notifications },
          ]
        : [],
    [me],
  );

  const tabs = useMemo<Array<{ key: TabKey; label: string }>>(
    () => [
      { key: 'overview', label: 'Overview' },
      { key: 'reports', label: `My Reports (${items.length})` },
      { key: 'matches', label: `Potential Matches (${matches.length})` },
      { key: 'recoveries', label: `Active Recoveries (${recoveries.length})` },
      { key: 'notifications', label: `Notifications (${notifications.length})` },
    ],
    [items.length, matches.length, recoveries.length, notifications.length],
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
        <div className="h-64 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
      </div>
    );
  }

  if (error || !me) {
    return (
      <Notice tone="danger" title="Dashboard unavailable">
        {error ?? 'Could not load dashboard data.'}
      </Notice>
    );
  }

  return (
    <div className="space-y-6">
      {me.is_demo && me.persona && (
        <div className="rounded-lg border border-[#F06436]/35 bg-[#FFFEFA] px-4 py-3 text-xs text-[#20201D]/85">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              <span className="font-semibold text-[#9c3211] uppercase">Demo Mode Active:</span>{' '}
              Acting as <strong>{me.persona.full_name}</strong> ({me.persona.role_label}).
            </p>
            <p className="text-[#20201D]/70">
              Demo flow: Report Lost (Owner) → Switch to Finder &amp; Report Found → Switch to Owner
              to Verify → Coordinate Handover.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D9D0C1] pb-5">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#20201D]/60 uppercase">
            {me.is_demo && me.persona ? `Demo Persona · ${me.persona.role_label}` : 'Workspace'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#20201D]">
            Welcome back, {me.profile.full_name}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/report/lost"
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-[#20201D] bg-[#FFFEFA] px-4 text-sm font-medium text-[#20201D] hover:bg-[#F5F1E8]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Report Lost Item
          </Link>
          <Link
            href="/report/found"
            className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[#CD441A] px-4 text-sm font-medium text-[#FFFEFA] hover:bg-[#B53913]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Report Found Item
          </Link>
        </div>
      </div>

      <Panel className="grid grid-cols-2 divide-y divide-[#D9D0C1] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
        {stats.map((stat) => (
          <div key={stat.label} className="px-4 py-4">
            <p className="text-xs font-medium text-[#20201D]/65">{stat.label}</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#20201D] tabular-nums">
              {stat.value}
            </p>
          </div>
        ))}
      </Panel>

      <div className="flex flex-wrap gap-1 border-b border-[#D9D0C1] pb-2" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              tab === t.key
                ? 'bg-[#20201D] text-[#FFFEFA]'
                : 'text-[#20201D]/75 hover:bg-[#D9D0C1]/40',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {(tab === 'overview' || tab === 'reports') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Recent Reports</h2>
            <Link href="/items" className="text-xs font-semibold text-[#9c3211] hover:underline">
              View all items
            </Link>
          </div>
          {items.length === 0 ? (
            <Panel className="p-6 text-center text-sm text-[#20201D]/70">
              No lost or found reports yet. Use the buttons above to file your first report.
            </Panel>
          ) : (
            <Panel className="divide-y divide-[#D9D0C1]">
              {(tab === 'overview' ? items.slice(0, 5) : items).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={item.type === 'found' ? 'signal' : 'ink'}>
                        {item.type}
                      </Badge>
                      <Badge tone={item.status === 'recovered' ? 'sage' : 'neutral'}>
                        {item.status.replace('_', ' ')}
                      </Badge>
                      <span className="text-xs text-[#20201D]/60">
                        {formatCategoryLabel(item.category)}
                      </span>
                    </div>
                    <Link
                      href={`/items/${item.id}`}
                      className="mt-1.5 block font-display text-base font-semibold hover:underline"
                    >
                      {item.title}
                    </Link>
                    <p className="text-xs text-[#20201D]/65">
                      {item.location_text} ·{' '}
                      <span className="tabular-nums">{formatDateShort(item.event_date)}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <Badge tone={item.ai_status === 'completed' ? 'sage' : 'neutral'}>
                      AI: {item.ai_status}
                    </Badge>
                    <Link
                      href={`/items/${item.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#20201D] hover:underline"
                    >
                      Details <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ))}
            </Panel>
          )}
        </section>
      )}

      {(tab === 'overview' || tab === 'matches') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Ranked Matches</h2>
            <Link href="/matches" className="text-xs font-medium text-[#F06436] hover:underline">
              Open matches ledger
            </Link>
          </div>
          {matches.length === 0 ? (
            <Panel className="p-6 text-center text-sm text-[#20201D]/70">
              No candidate matches scored 45+ yet. New opposite-type reports will appear here automatically.
            </Panel>
          ) : (
            <Panel className="divide-y divide-[#D9D0C1]">
              {(tab === 'overview' ? matches.slice(0, 5) : matches).map((m) => (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={m.is_verified_match ? 'sage' : 'signal'}>
                        {m.is_verified_match ? 'Verified Match' : 'AI-Assisted Suggestion'}
                      </Badge>
                      <span className="text-xs font-semibold text-[#20201D] tabular-nums">
                        Deterministic Score: {Math.round(m.deterministic_score)}/100
                      </span>
                      {m.ai_semantic_rating && (
                        <span className="inline-flex items-center gap-1 text-xs text-[#20201D]/65">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          Gemini advisory: {m.ai_semantic_rating}
                        </span>
                      )}
                    </div>
                    <Link
                      href={`/matches/${m.id}`}
                      className="mt-1.5 block font-display text-base font-semibold hover:underline"
                    >
                      {m.counterpart_summary?.title ?? 'Matched Report'}
                    </Link>
                    <p className="mt-1 text-xs text-[#20201D]/75">{m.explanation}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={m.recovery_id ? `/recoveries/${m.recovery_id}` : `/matches/${m.id}`}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-[#20201D] px-3 text-xs font-medium text-[#FFFEFA] hover:bg-[#353530]"
                    >
                      {m.recovery_id ? 'Open Recovery' : 'Review Match'}
                    </Link>
                  </div>
                </div>
              ))}
            </Panel>
          )}
        </section>
      )}

      {(tab === 'overview' || tab === 'recoveries') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold">Recoveries</h2>
            <Link href="/recoveries" className="text-xs font-medium text-[#F06436] hover:underline">
              All recoveries
            </Link>
          </div>
          {recoveries.length === 0 ? (
            <Panel className="p-6 text-center text-sm text-[#20201D]/70">
              No active recoveries yet. Passing ownership verification initiates a recovery record.
            </Panel>
          ) : (
            <Panel className="divide-y divide-[#D9D0C1]">
              {recoveries.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="flex items-start gap-3">
                    <Handshake className="mt-0.5 h-4 w-4 text-[#F06436]" aria-hidden="true" />
                    <div>
                      <Link
                        href={`/recoveries/${r.id}`}
                        className="font-display text-sm font-semibold hover:underline"
                      >
                        {r.item_title}
                      </Link>
                      <p className="text-xs text-[#20201D]/65">
                        Role: {r.user_role} · Status: {r.status.replaceAll('_', ' ')}
                        {r.handover_location ? ` · Meetup: ${r.handover_location}` : ''}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/recoveries/${r.id}`}
                    className="inline-flex h-8 items-center rounded-md border border-[#D9D0C1] px-3 text-xs font-medium hover:bg-[#F5F1E8]"
                  >
                    Manage Handover
                  </Link>
                </div>
              ))}
            </Panel>
          )}
        </section>
      )}

      {tab === 'notifications' && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold">Notification Feed</h2>
          {notifications.length === 0 ? (
            <Panel className="p-6 text-center text-sm text-[#20201D]/70">
              <Bell className="mx-auto mb-2 h-5 w-5 text-[#20201D]/45" aria-hidden="true" />
              No notifications yet.
            </Panel>
          ) : (
            <Panel className="divide-y divide-[#D9D0C1]">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 px-5 py-4',
                    !n.is_read && 'bg-[#F5F1E8]/60',
                  )}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      {!n.is_read && <span className="h-2 w-2 rounded-full bg-[#F06436]" />}
                      <p className="text-sm font-semibold">{n.title}</p>
                      <span className="text-xs text-[#20201D]/55 tabular-nums">
                        {formatDateShort(n.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#20201D]/75">{n.message}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        className="rounded-md border border-[#D9D0C1] px-2.5 py-1 text-xs font-medium hover:bg-[#F5F1E8]"
                      >
                        Mark read
                      </button>
                    )}
                    {n.related_match_id && (
                      <Link
                        href={`/matches/${n.related_match_id}`}
                        className="rounded-md bg-[#20201D] px-2.5 py-1 text-xs font-medium text-[#FFFEFA]"
                      >
                        View
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </Panel>
          )}
        </section>
      )}

      {tab === 'overview' && (
        <Notice tone="neutral">
          <span className="inline-flex items-center gap-2 text-xs">
            <ShieldAlert className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
            <span>
              <strong>Deterministic vs AI Clarity:</strong> Match rankings use deterministic scoring (0–100) only.
              Gemini insights are advisory and never prove ownership.
            </span>
          </span>
        </Notice>
      )}
      {tab === 'reports' && items.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-[#20201D]/60">
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          Encrypted private details are never returned by list or detail endpoints.
        </p>
      )}
    </div>
  );
}
