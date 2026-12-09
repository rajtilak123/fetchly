import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import type { RecoveryPatchInput } from '@/lib/validators/recovery';

export const ACTIVE_RECOVERY_STATUSES = [
  'initiated',
  'handover_scheduled',
  'handover_confirmed_by_owner',
  'handover_confirmed_by_finder',
] as const;

export const IMAGE_ALLOWED_RECOVERY_STATUSES = [
  'initiated',
  'handover_scheduled',
  'handover_confirmed_by_owner',
  'handover_confirmed_by_finder',
  'completed',
] as const;

interface RecoveryRow {
  id: string;
  match_id: string;
  status: string;
  owner_user_id: string;
  finder_user_id: string;
  owner_confirmed_at: string | null;
  finder_confirmed_at: string | null;
  coordination_notes: string | null;
}

interface MatchPairRow {
  id: string;
  lost_item_id: string;
  found_item_id: string;
}

export class RecoveryFlowError extends Error {
  status: number;
  code: 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' | 'VALIDATION_ERROR' | 'INTERNAL_ERROR';

  constructor(status: number, code: RecoveryFlowError['code'], message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function notifyRecoveryInitialized(
  recoveryId: string,
  ownerUserId: string,
  finderUserId: string,
  matchId: string,
): Promise<void> {
  const supabaseAdmin = createAdminClient();
  await supabaseAdmin.from('notifications').insert([
    {
      user_id: ownerUserId,
      type: 'verification_passed',
      title: 'Ownership verified',
      message: 'Verification passed! Counterpart contact info and handover scheduling are now unlocked.',
      related_match_id: matchId,
      related_recovery_id: recoveryId,
    },
    {
      user_id: finderUserId,
      type: 'verification_passed',
      title: 'Owner verified',
      message: 'A claimant passed ownership verification! Coordinate handover in the recovery tracker.',
      related_match_id: matchId,
      related_recovery_id: recoveryId,
    },
  ]);
}

/**
 * Projects counterpart contact details strictly when the recovery is in an active handover status.
 * Once completed or cancelled, email and phone are withheld to protect privacy.
 */
export async function getAuthorizedCounterpart(
  recovery: {
    id: string;
    status: string;
    owner_user_id: string;
    finder_user_id: string;
  },
  actorUserId: string,
): Promise<{
  role: 'owner' | 'finder';
  full_name: string;
  email: string | null;
  phone: string | null;
}> {
  const isOwner = recovery.owner_user_id === actorUserId;
  const counterpartId = isOwner ? recovery.finder_user_id : recovery.owner_user_id;
  const counterpartRole = isOwner ? 'finder' : 'owner';

  const supabaseAdmin = createAdminClient();
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('full_name, email, phone')
    .eq('id', counterpartId)
    .maybeSingle();

  const isActiveHandover = (ACTIVE_RECOVERY_STATUSES as readonly string[]).includes(recovery.status);

  return {
    role: counterpartRole,
    full_name: profile?.full_name ?? 'Fetchly User',
    email: isActiveHandover ? (profile?.email ?? null) : null,
    phone: isActiveHandover ? (profile?.phone ?? null) : null,
  };
}

async function scheduleRecoveryHandover(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  recovery: RecoveryRow,
  counterpartId: string,
  payload: Extract<RecoveryPatchInput, { action: 'schedule' }>,
) {
  if (!['initiated', 'handover_scheduled'].includes(recovery.status)) {
    throw new RecoveryFlowError(
      409,
      'CONFLICT',
      'Handover cannot be rescheduled after confirmation has begun.',
    );
  }

  const { data: updated, error: updErr } = await supabaseAdmin
    .from('recoveries')
    .update({
      handover_location: payload.handover_location,
      handover_time: new Date(payload.handover_time).toISOString(),
      coordination_notes: payload.coordination_notes ?? null,
      status: 'handover_scheduled',
    })
    .eq('id', recovery.id)
    .select('*')
    .single();

  if (updErr || !updated) {
    throw new RecoveryFlowError(500, 'INTERNAL_ERROR', 'Failed to schedule handover.');
  }

  await supabaseAdmin.from('notifications').insert({
    user_id: counterpartId,
    type: 'recovery_updated',
    title: 'Handover scheduled',
    message: `Handover proposed at ${payload.handover_location}.`,
    related_match_id: recovery.match_id,
    related_recovery_id: recovery.id,
  });

  return updated;
}

async function confirmRecoveryHandover(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  recovery: RecoveryRow,
  matchRow: MatchPairRow | null,
  isOwner: boolean,
  counterpartId: string,
) {
  if (
    ![
      'handover_scheduled',
      'handover_confirmed_by_owner',
      'handover_confirmed_by_finder',
    ].includes(recovery.status)
  ) {
    throw new RecoveryFlowError(
      409,
      'CONFLICT',
      'Schedule handover location and time before confirming handover.',
    );
  }

  const nowIso = new Date().toISOString();
  const ownerConfirmedAt = isOwner ? recovery.owner_confirmed_at ?? nowIso : recovery.owner_confirmed_at;
  const finderConfirmedAt = !isOwner
    ? recovery.finder_confirmed_at ?? nowIso
    : recovery.finder_confirmed_at;

  const bothConfirmed = Boolean(ownerConfirmedAt && finderConfirmedAt);
  const nextStatus = bothConfirmed
    ? 'completed'
    : isOwner
      ? 'handover_confirmed_by_owner'
      : 'handover_confirmed_by_finder';

  const { data: updated, error: updErr } = await supabaseAdmin
    .from('recoveries')
    .update({
      owner_confirmed_at: ownerConfirmedAt,
      finder_confirmed_at: finderConfirmedAt,
      completed_at: bothConfirmed ? nowIso : null,
      status: nextStatus,
    })
    .eq('id', recovery.id)
    .select('*')
    .single();

  if (updErr || !updated) {
    throw new RecoveryFlowError(500, 'INTERNAL_ERROR', 'Failed to confirm handover.');
  }

  if (bothConfirmed) {
    await Promise.all([
      matchRow
        ? supabaseAdmin
            .from('items')
            .update({ status: 'recovered' })
            .in('id', [matchRow.lost_item_id, matchRow.found_item_id])
        : Promise.resolve(),
      supabaseAdmin.from('notifications').insert([
        {
          user_id: recovery.owner_user_id,
          type: 'recovery_completed',
          title: 'Item recovery completed',
          message: 'Both parties confirmed handover. Your item is marked recovered!',
          related_match_id: recovery.match_id,
          related_recovery_id: recovery.id,
        },
        {
          user_id: recovery.finder_user_id,
          type: 'recovery_completed',
          title: 'Item recovery completed',
          message: 'Both parties confirmed handover. Thank you for returning the item!',
          related_match_id: recovery.match_id,
          related_recovery_id: recovery.id,
        },
      ]),
    ]);
  } else {
    await supabaseAdmin.from('notifications').insert({
      user_id: counterpartId,
      type: 'recovery_updated',
      title: 'Handover confirmed by counterpart',
      message: 'Your counterpart confirmed the handover. Please confirm on your side to complete.',
      related_match_id: recovery.match_id,
      related_recovery_id: recovery.id,
    });
  }

  return updated;
}

async function cancelRecoveryHandover(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  recovery: RecoveryRow,
  matchRow: MatchPairRow | null,
  counterpartId: string,
  payload: Extract<RecoveryPatchInput, { action: 'cancel' }>,
) {
  const { data: cancelled, error: cancelErr } = await supabaseAdmin
    .from('recoveries')
    .update({
      status: 'cancelled',
      coordination_notes: payload.reason ?? recovery.coordination_notes,
    })
    .eq('id', recovery.id)
    .select('*')
    .single();

  if (cancelErr || !cancelled) {
    throw new RecoveryFlowError(500, 'INTERNAL_ERROR', 'Failed to cancel recovery.');
  }

  await Promise.all([
    matchRow
      ? supabaseAdmin
          .from('items')
          .update({ status: 'open' })
          .in('id', [matchRow.lost_item_id, matchRow.found_item_id])
      : Promise.resolve(),
    matchRow
      ? supabaseAdmin.from('matches').update({ status: 'dismissed' }).eq('id', matchRow.id)
      : Promise.resolve(),
    supabaseAdmin.from('notifications').insert({
      user_id: counterpartId,
      type: 'recovery_updated',
      title: 'Recovery cancelled',
      message:
        'The recovery was cancelled. Contact details and found-item image access have been revoked.',
      related_match_id: recovery.match_id,
      related_recovery_id: recovery.id,
    }),
  ]);

  return cancelled;
}

export async function updateRecoveryState(
  recoveryId: string,
  actorUserId: string,
  payload: RecoveryPatchInput,
) {
  const supabaseAdmin = createAdminClient();

  const { data: recoveryData, error: fetchErr } = await supabaseAdmin
    .from('recoveries')
    .select('*')
    .eq('id', recoveryId)
    .maybeSingle();

  const recovery = recoveryData as RecoveryRow | null;
  if (fetchErr || !recovery) {
    throw new RecoveryFlowError(404, 'NOT_FOUND', 'Recovery record not found.');
  }

  const isOwner = recovery.owner_user_id === actorUserId;
  const isFinder = recovery.finder_user_id === actorUserId;
  if (!isOwner && !isFinder) {
    throw new RecoveryFlowError(403, 'FORBIDDEN', 'You are not a participant in this recovery.');
  }

  if (recovery.status === 'completed' || recovery.status === 'cancelled') {
    throw new RecoveryFlowError(
      409,
      'CONFLICT',
      `Recovery is already '${recovery.status}' and cannot be modified.`,
    );
  }

  const counterpartId = isOwner ? recovery.finder_user_id : recovery.owner_user_id;

  const { data: matchData } = await supabaseAdmin
    .from('matches')
    .select('id, lost_item_id, found_item_id')
    .eq('id', recovery.match_id)
    .maybeSingle();
  const matchRow = (matchData as MatchPairRow | null) ?? null;

  if (payload.action === 'schedule') {
    return scheduleRecoveryHandover(supabaseAdmin, recovery, counterpartId, payload);
  }
  if (payload.action === 'confirm_handover') {
    return confirmRecoveryHandover(supabaseAdmin, recovery, matchRow, isOwner, counterpartId);
  }
  return cancelRecoveryHandover(supabaseAdmin, recovery, matchRow, counterpartId, payload);
}
