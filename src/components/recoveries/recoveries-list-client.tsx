'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Handshake } from 'lucide-react';
import { Badge, Notice, Panel } from '@/components/ui/primitives';
import { formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface RecoveryListRow {
  id: string;
  status: string;
  user_role: 'owner' | 'finder';
  item_title: string;
  item_category: string;
  handover_location: string | null;
  handover_time: string | null;
  created_at: string;
}

export function RecoveriesListClient() {
  const [recoveries, setRecoveries] = useState<RecoveryListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/recoveries');
        if (!res.ok) {
          setError('Unable to load recoveries.');
          return;
        }
        const data = (await res.json()) as { recoveries: RecoveryListRow[] };
        setRecoveries(data.recoveries ?? []);
      } catch {
        setError('Network error while loading recoveries.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#D9D0C1] pb-5">
        <p className="text-xs font-semibold tracking-wide text-[#F06436] uppercase">
          Handover Tracking
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold">Recoveries</h1>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
      ) : error ? (
        <Notice tone="danger">{error}</Notice>
      ) : recoveries.length === 0 ? (
        <Panel className="p-8 text-center text-sm text-[#20201D]/70">
          <Handshake className="mx-auto mb-2 h-5 w-5 text-[#20201D]/45" aria-hidden="true" />
          No recovery records yet. Once ownership verification passes, handover tracking starts here.
        </Panel>
      ) : (
        <Panel className="divide-y divide-[#D9D0C1]">
          {recoveries.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      r.status === 'completed'
                        ? 'sage'
                        : r.status === 'cancelled'
                          ? 'danger'
                          : 'signal'
                    }
                  >
                    {r.status.replaceAll('_', ' ')}
                  </Badge>
                  <Badge tone="neutral">Role: {r.user_role}</Badge>
                  <span className="text-xs text-[#20201D]/60">
                    {formatCategoryLabel(r.item_category)}
                  </span>
                </div>
                <Link
                  href={`/recoveries/${r.id}`}
                  className="mt-1.5 block font-display text-lg font-semibold hover:underline"
                >
                  {r.item_title}
                </Link>
                <p className="mt-1 text-xs text-[#20201D]/65">
                  {r.handover_location
                    ? `Meetup: ${r.handover_location}`
                    : 'Meetup location not scheduled yet'}
                  {r.handover_time ? ` · ${formatDateShort(r.handover_time)}` : ''}
                </p>
              </div>
              <Link
                href={`/recoveries/${r.id}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#20201D] px-3.5 text-xs font-medium text-[#FFFEFA] hover:bg-[#353530]"
              >
                Coordinate <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}
