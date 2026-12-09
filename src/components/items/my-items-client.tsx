'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Notice, Panel } from '@/components/ui/primitives';
import { formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface ItemSummary {
  id: string;
  type: 'lost' | 'found';
  status: string;
  title: string;
  description: string;
  category: string;
  ai_status: string;
  location_text: string;
  event_date: string;
  has_image: boolean;
}

export function MyItemsClient() {
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = typeFilter === 'all' ? 'scope=mine&limit=50' : `scope=mine&type=${typeFilter}&limit=50`;
      const res = await fetch(`/api/items?${qs}`);
      if (!res.ok) {
        setError('Failed to load your item reports.');
        return;
      }
      const data = (await res.json()) as { items: ItemSummary[] };
      setItems(data.items ?? []);
    } catch {
      setError('Network error while loading your items.');
    } finally {
      setLoading(false);
    }
  }, [typeFilter]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  async function toggleStatus(item: ItemSummary) {
    setActionError(null);
    const nextStatus = item.status === 'open' ? 'closed' : 'open';
    const res = await fetch(`/api/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setActionError(data.error?.message ?? 'Could not update item status.');
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: nextStatus } : i)));
  }

  async function deleteItem(id: string) {
    setActionError(null);
    const res = await fetch(`/api/items/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setActionError(data.error?.message ?? 'Could not delete item.');
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== id));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D9D0C1] pb-5">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#20201D]/60 uppercase">
            Ledger
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold">My Items</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/report/lost"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#D9D0C1] bg-[#FFFEFA] px-3 text-xs font-medium hover:bg-[#F5F1E8]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Report Lost
          </Link>
          <Link
            href="/report/found"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#CD441A] px-3 text-xs font-medium text-[#FFFEFA] hover:bg-[#B53913]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Report Found
          </Link>
        </div>
      </div>

      <div className="flex gap-2" role="group" aria-label="Filter reports by type">
        {(['all', 'lost', 'found'] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={typeFilter === filter}
            onClick={() => setTypeFilter(filter)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
              typeFilter === filter
                ? 'bg-[#20201D] text-[#FFFEFA]'
                : 'border border-[#D9D0C1] bg-[#FFFEFA] text-[#20201D] hover:bg-[#F5F1E8]'
            }`}
          >
            {filter}
          </button>
        ))}
      </div>

      {actionError && (
        <Notice tone="danger" title="Action blocked">
          {actionError}
        </Notice>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
      ) : error ? (
        <Notice tone="danger">{error}</Notice>
      ) : items.length === 0 ? (
        <Panel className="p-8 text-center text-sm text-[#20201D]/70">
          No items found under this filter.
        </Panel>
      ) : (
        <Panel className="divide-y divide-[#D9D0C1]">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
            >
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={item.type === 'found' ? 'signal' : 'ink'}>{item.type}</Badge>
                  <Badge tone={item.status === 'recovered' ? 'sage' : 'neutral'}>
                    {item.status.replace('_', ' ')}
                  </Badge>
                  <Badge tone={item.ai_status === 'completed' ? 'sage' : 'neutral'}>
                    AI: {item.ai_status}
                  </Badge>
                  <span className="text-xs text-[#20201D]/60">
                    {formatCategoryLabel(item.category)}
                  </span>
                </div>
                <Link
                  href={`/items/${item.id}`}
                  className="mt-1.5 block font-display text-lg font-semibold hover:underline"
                >
                  {item.title}
                </Link>
                <p className="mt-1 line-clamp-2 text-xs text-[#20201D]/80">{item.description}</p>
                <p className="mt-1 text-xs text-[#20201D]/75">
                  {item.location_text} ·{' '}
                  <span className="tabular-nums">{formatDateShort(item.event_date)}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {['open', 'closed'].includes(item.status) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void toggleStatus(item)}
                  >
                    {item.status === 'open' ? 'Close' : 'Reopen'}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => void deleteItem(item.id)}
                  aria-label={`Delete ${item.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Link
                  href={`/items/${item.id}`}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-[#20201D] px-3 text-xs font-medium text-[#FFFEFA] hover:bg-[#353530]"
                >
                  Open <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ))}
        </Panel>
      )}
    </div>
  );
}
