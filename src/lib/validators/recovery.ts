import { z } from 'zod';

export const RecoveryPatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('schedule'),
    handover_location: z.string().trim().min(3, 'Location must be at least 3 characters').max(200),
    handover_time: z
      .string()
      .trim()
      .refine((val) => !Number.isNaN(Date.parse(val)), 'Invalid ISO datetime string'),
    coordination_notes: z.string().trim().max(500).optional().nullable(),
  }),
  z.object({
    action: z.literal('confirm_handover'),
  }),
  z.object({
    action: z.literal('cancel'),
    reason: z.string().trim().max(300).optional().nullable(),
  }),
]);

export const ListMatchesQuerySchema = z.object({
  itemId: z.string().uuid().optional(),
  status: z
    .enum(['suggested', 'verification_pending', 'verified', 'rejected', 'dismissed'])
    .optional(),
});

export const ListNotificationsQuerySchema = z.object({
  unreadOnly: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const MarkNotificationReadSchema = z.object({
  is_read: z.literal(true),
});

export type RecoveryPatchInput = z.infer<typeof RecoveryPatchSchema>;
