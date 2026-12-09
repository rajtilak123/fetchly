import { z } from 'zod';

export const ProfileUpdateSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(80, 'Full name must be at most 80 characters')
      .optional(),
    phone: z
      .union([z.string().trim().max(30, 'Phone must be at most 30 characters'), z.null()])
      .transform((val) => (val === '' ? null : val))
      .optional(),
  })
  .refine((data) => data.full_name !== undefined || data.phone !== undefined, {
    message: 'At least one field (full_name or phone) must be provided',
  });

export type ProfileUpdateInput = z.infer<typeof ProfileUpdateSchema>;
