import { describe, expect, it } from 'vitest';
import { CreateItemSchema } from '@/lib/validators/items';
import { RecoveryPatchSchema } from '@/lib/validators/recovery';
import { SubmitVerificationSchema } from '@/lib/validators/verification';

describe('Domain Zod validators', () => {
  it('requires private_notes >= 10 chars on found items but keeps lost optional', () => {
    const missingFound = CreateItemSchema.safeParse({
      type: 'found',
      title: 'Black Sony Earbuds',
      description: 'Found near central library study area.',
      category: 'electronics',
      location_text: 'Central Library',
      event_date: '2026-12-08',
    });
    expect(missingFound.success).toBe(false);

    const validFound = CreateItemSchema.safeParse({
      type: 'found',
      title: 'Black Sony Earbuds',
      description: 'Found near central library study area.',
      category: 'electronics',
      location_text: 'Central Library',
      event_date: '2026-12-08',
      private_notes: 'Corgi sticker inside lid.',
    });
    expect(validFound.success).toBe(true);

    const validLostNoNotes = CreateItemSchema.safeParse({
      type: 'lost',
      title: 'Black Sony Earbuds',
      description: 'Lost near central library study area.',
      category: 'electronics',
      location_text: 'Central Library',
      event_date: '2026-12-08',
    });
    expect(validLostNoNotes.success).toBe(true);
  });

  it('validates verification submission and recovery discriminated actions', () => {
    expect(
      SubmitVerificationSchema.safeParse({
        answers: [
          { question_id: 'q1', answer: 'corgi' },
          { question_id: 'q2', answer: 'blue' },
          { question_id: 'q3', answer: '7x9' },
        ],
      }).success,
    ).toBe(true);

    expect(
      SubmitVerificationSchema.safeParse({
        answers: [
          { question_id: 'q1', answer: 'corgi' },
          { question_id: 'q1', answer: 'blue' },
          { question_id: 'q3', answer: '7x9' },
        ],
      }).success,
    ).toBe(false);

    expect(
      RecoveryPatchSchema.safeParse({
        action: 'schedule',
        handover_location: 'Library Desk',
        handover_time: '2026-12-09T17:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(RecoveryPatchSchema.safeParse({ action: 'invalid_action' }).success).toBe(false);
  });
});
