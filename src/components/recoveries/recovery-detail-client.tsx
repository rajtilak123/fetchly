'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, CheckCircle2, Mail, MapPin, Phone, UserCheck, XCircle } from 'lucide-react';
import { ItemImage } from '@/components/items/item-image';
import {
  Badge,
  Button,
  FieldLabel,
  Input,
  Notice,
  Panel,
  Textarea,
} from '@/components/ui/primitives';
import { formatCategoryLabel, formatDateShort } from '@/lib/utils';

interface RecoveryDetail {
  id: string;
  match_id: string;
  status: string;
  handover_location: string | null;
  handover_time: string | null;
  coordination_notes: string | null;
  owner_confirmed_at: string | null;
  finder_confirmed_at: string | null;
  completed_at: string | null;
  user_role: 'owner' | 'finder';
}

interface CounterpartContact {
  role: 'owner' | 'finder';
  full_name: string;
  email: string | null;
  phone: string | null;
}

interface FoundItemSummary {
  id: string;
  title: string;
  category: string;
  location_text: string;
  has_image: boolean;
  can_view_image: boolean;
}

function toLocalDateTimeInputValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function RecoveryDetailClient({ recoveryId }: { recoveryId: string }) {
  const [recovery, setRecovery] = useState<RecoveryDetail | null>(null);
  const [counterpart, setCounterpart] = useState<CounterpartContact | null>(null);
  const [foundItem, setFoundItem] = useState<FoundItemSummary | null>(null);

  const [locationInput, setLocationInput] = useState('');
  const [timeInput, setTimeInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [cancelReason, setCancelReason] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadRecovery = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/recoveries/${recoveryId}`);
      if (!res.ok) {
        setError('Unable to load recovery details.');
        return;
      }
      const data = (await res.json()) as {
        recovery: RecoveryDetail;
        counterpart: CounterpartContact;
        found_item: FoundItemSummary | null;
      };
      setRecovery(data.recovery);
      setCounterpart(data.counterpart);
      setFoundItem(data.found_item);

      setLocationInput(data.recovery.handover_location ?? '');
      if (data.recovery.handover_time) {
        setTimeInput(toLocalDateTimeInputValue(data.recovery.handover_time));
      }
      setNotesInput(data.recovery.coordination_notes ?? '');
    } catch {
      setError('Network error while loading recovery.');
    } finally {
      setLoading(false);
    }
  }, [recoveryId]);

  useEffect(() => {
    void loadRecovery();
  }, [loadRecovery]);

  async function handleSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const parsedDate = new Date(timeInput);
    if (!timeInput || Number.isNaN(parsedDate.getTime())) {
      setError('Please choose a valid handover date and time.');
      return;
    }

    setBusy(true);

    try {
      const res = await fetch(`/api/recoveries/${recoveryId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'schedule',
          handover_location: locationInput,
          handover_time: parsedDate.toISOString(),
          coordination_notes: notesInput.trim() || null,
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? 'Failed to schedule handover.');
        return;
      }
      setNotice('Handover schedule saved and counterpart notified.');
      await loadRecovery();
    } catch {
      setError('Network error while scheduling handover.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmHandover() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/recoveries/${recoveryId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'confirm_handover' }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? 'Failed to confirm handover.');
        return;
      }
      setNotice('Your handover confirmation has been recorded.');
      await loadRecovery();
    } catch {
      setError('Network error while confirming handover.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/recoveries/${recoveryId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel',
          reason: cancelReason.trim() || null,
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? 'Failed to cancel recovery.');
        return;
      }
      setNotice('Recovery cancelled. Contact access and found-item photo access have been revoked.');
      await loadRecovery();
    } catch {
      setError('Network error while cancelling recovery.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="h-64 animate-pulse rounded-lg border border-[#D9D0C1] bg-[#FFFEFA]" />
    );
  }

  if (error && !recovery) {
    return (
      <Notice tone="danger" title="Recovery unavailable">
        {error}
      </Notice>
    );
  }

  if (!recovery || !counterpart) return null;

  const isTerminal = recovery.status === 'completed' || recovery.status === 'cancelled';
  const canSchedule = ['initiated', 'handover_scheduled'].includes(recovery.status);
  const currentUserConfirmed =
    recovery.user_role === 'owner'
      ? Boolean(recovery.owner_confirmed_at)
      : Boolean(recovery.finder_confirmed_at);
  const canConfirm =
    !isTerminal &&
    ['handover_scheduled', 'handover_confirmed_by_owner', 'handover_confirmed_by_finder'].includes(
      recovery.status,
    ) &&
    !currentUserConfirmed;

  return (
    <div className="space-y-6">
      <div className="border-b border-[#D9D0C1] pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            tone={
              recovery.status === 'completed'
                ? 'sage'
                : recovery.status === 'cancelled'
                  ? 'danger'
                  : 'signal'
            }
          >
            {recovery.status.replaceAll('_', ' ')}
          </Badge>
          <Badge tone="neutral">Your role: {recovery.user_role}</Badge>
        </div>
        <h1 className="mt-2 font-display text-3xl font-bold">
          {foundItem?.title ?? 'Recovery Coordination'}
        </h1>
        <p className="mt-1 text-sm text-[#20201D]/70">
          {foundItem ? `${formatCategoryLabel(foundItem.category)} · ${foundItem.location_text}` : ''}
        </p>
      </div>

      {error && (
        <Notice tone="danger" title="Error">
          {error}
        </Notice>
      )}

      {notice && (
        <Notice tone="sage" title="Updated">
          {notice}
        </Notice>
      )}

      {recovery.status === 'completed' && (
        <Notice tone="sage" title="Recovery Completed">
          Both owner and finder confirmed handover on{' '}
          <span className="tabular-nums">{formatDateShort(recovery.completed_at)}</span>. Both item
          reports are now marked recovered.
        </Notice>
      )}

      {recovery.status === 'cancelled' && (
        <Notice tone="danger" title="Recovery Cancelled">
          This recovery was cancelled. Both items reverted to open, counterpart contact details are
          withheld, and found-item photo access is revoked.
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          {foundItem && (
            <ItemImage
              itemId={foundItem.id}
              alt={foundItem.title}
              hasImage={foundItem.has_image}
              canViewImage={foundItem.can_view_image}
              className="h-60 w-full"
            />
          )}

          <Panel className="p-5">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold">
                Authorized Counterpart ({counterpart.role})
              </h2>
            </div>
            <div className="mt-3 space-y-2 text-sm">
              <p className="font-semibold text-[#20201D]">{counterpart.full_name}</p>
              {counterpart.email ? (
                <>
                  <p className="flex items-center gap-2 text-xs text-[#20201D]/80">
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    {counterpart.email}
                  </p>
                  <p className="flex items-center gap-2 text-xs text-[#20201D]/80">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    {counterpart.phone ?? 'No phone number provided'}
                  </p>
                </>
              ) : (
                <p className="text-xs text-[#20201D]/60">
                  Direct email and phone are withheld once a recovery is completed or cancelled.
                </p>
              )}
            </div>
          </Panel>

          <Panel className="p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-[#20201D]/65">
              Dual Confirmation Ledger
            </h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#20201D]/70">Owner confirmed</dt>
                <dd className="font-medium tabular-nums">
                  {recovery.owner_confirmed_at
                    ? formatDateShort(recovery.owner_confirmed_at)
                    : 'Pending'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#20201D]/70">Finder confirmed</dt>
                <dd className="font-medium tabular-nums">
                  {recovery.finder_confirmed_at
                    ? formatDateShort(recovery.finder_confirmed_at)
                    : 'Pending'}
                </dd>
              </div>
            </dl>
          </Panel>
        </div>

        <div className="space-y-6 lg:col-span-7">
          <Panel className="p-6">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#F06436]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold">Handover Schedule</h2>
            </div>

            {recovery.handover_location && (
              <div className="mt-3 rounded-md border border-[#D9D0C1] bg-[#F5F1E8]/60 p-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold">
                  <MapPin className="h-3.5 w-3.5 text-[#F06436]" aria-hidden="true" />
                  {recovery.handover_location}
                </p>
                {recovery.handover_time && (
                  <p className="mt-1 text-[#20201D]/75 tabular-nums">
                    Scheduled for {new Date(recovery.handover_time).toLocaleString()}
                  </p>
                )}
                {recovery.coordination_notes && (
                  <p className="mt-1 text-[#20201D]/75">{recovery.coordination_notes}</p>
                )}
              </div>
            )}

            {canSchedule && (
              <form onSubmit={handleSchedule} className="mt-4 space-y-4">
                <div>
                  <FieldLabel htmlFor="handover_location" required>
                    Public Meetup Spot
                  </FieldLabel>
                  <Input
                    id="handover_location"
                    required
                    minLength={3}
                    maxLength={200}
                    placeholder="e.g., Central Library Security Desk"
                    value={locationInput}
                    onChange={(e) => setLocationInput(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="handover_time" required>
                    Date & Time
                  </FieldLabel>
                  <Input
                    id="handover_time"
                    type="datetime-local"
                    required
                    value={timeInput}
                    onChange={(e) => setTimeInput(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="coordination_notes">Logistics Notes</FieldLabel>
                  <Textarea
                    id="coordination_notes"
                    rows={2}
                    maxLength={500}
                    placeholder="Optional notes for meeting safely in a public venue."
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="ink" disabled={busy}>
                  {busy ? 'Saving...' : 'Save Handover Schedule'}
                </Button>
              </form>
            )}
          </Panel>

          {!isTerminal && (
            <Panel className="p-6">
              <h2 className="font-display text-lg font-semibold">Handover Actions</h2>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="primary"
                  disabled={!canConfirm || busy}
                  onClick={() => void handleConfirmHandover()}
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {currentUserConfirmed
                    ? 'You Already Confirmed'
                    : recovery.user_role === 'owner'
                      ? 'Confirm Item Received'
                      : 'Confirm Item Handed Over'}
                </Button>
              </div>

              <div className="mt-6 border-t border-[#D9D0C1] pt-4">
                <FieldLabel htmlFor="cancel_reason">Cancel Recovery (Optional Reason)</FieldLabel>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <Input
                    id="cancel_reason"
                    maxLength={300}
                    placeholder="Reason for cancelling handover"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    className="mt-0 flex-1"
                  />
                  <Button
                    type="button"
                    variant="danger"
                    disabled={busy}
                    onClick={() => void handleCancel()}
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Cancel Recovery
                  </Button>
                </div>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
