import { z } from 'zod';

export const SubmitVerificationSchema = z.object({
  answers: z
    .array(
      z.object({
        question_id: z.enum(['q1', 'q2', 'q3']),
        answer: z.string().trim().min(1, 'Answer cannot be empty').max(100),
      }),
    )
    .length(3, 'All 3 verification questions must be answered')
    .refine(
      (items) => new Set(items.map((item) => item.question_id)).size === 3,
      'Answers must cover q1, q2, and q3 without duplicates',
    ),
});

export const VerificationGenSchema = z.object({
  questions: z
    .array(
      z.object({
        id: z.enum(['q1', 'q2', 'q3']),
        prompt: z.string().trim().min(10).max(200),
        format_hint: z.string().trim().min(2).max(60),
        accepted_answers: z.array(z.string().trim().min(1).max(60)).min(1).max(6),
      }),
    )
    .length(3)
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === 3,
      'Questions must use distinct ids q1, q2, q3',
    ),
});

export const SemanticEvaluationSchema = z.object({
  evaluations: z.array(
    z.object({
      candidate_id: z.string().uuid(),
      ai_semantic_rating: z.enum(['high', 'medium', 'low']),
      explanation: z.string().trim().min(10).max(400),
    }),
  ),
});

export type SubmitVerificationInput = z.infer<typeof SubmitVerificationSchema>;
export type VerificationGenOutput = z.infer<typeof VerificationGenSchema>;
