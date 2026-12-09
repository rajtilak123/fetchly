import { z } from 'zod';

export const ITEM_CATEGORIES = [
  'electronics',
  'wallet_bag',
  'keys',
  'documents_id',
  'accessories',
  'clothing',
  'other',
] as const;

export const ITEM_TYPES = ['lost', 'found'] as const;
export const ITEM_STATUSES = ['open', 'matched', 'in_recovery', 'recovered', 'closed'] as const;

export type ItemCategory = (typeof ITEM_CATEGORIES)[number];
export type ItemType = (typeof ITEM_TYPES)[number];
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const UuidSchema = z.string().uuid('Invalid identifier format');

export const CreateItemSchema = z
  .object({
    type: z.enum(ITEM_TYPES),
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000),
    category: z.enum(ITEM_CATEGORIES),
    brand: z.string().trim().max(60).optional().nullable(),
    primary_color: z.string().trim().max(40).optional().nullable(),
    secondary_color: z.string().trim().max(40).optional().nullable(),
    distinguishing_features: z.array(z.string().trim().min(1).max(80)).max(10).optional().default([]),
    location_text: z.string().trim().min(2, 'Location must be at least 2 characters').max(160),
    event_date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Event date must be YYYY-MM-DD'),
    image_path: z.string().trim().max(300).optional().nullable(),
    private_notes: z.string().trim().max(1000).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const notes = data.private_notes?.trim() ?? '';
    if (data.type === 'found' && notes.length < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['private_notes'],
        message: 'Found item reports require at least 10 characters of private verification details',
      });
    }
  });

export const UpdateItemSchema = z
  .object({
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().min(10).max(2000).optional(),
    location_text: z.string().trim().min(2).max(160).optional(),
    status: z.enum(['open', 'closed']).optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.description !== undefined ||
      data.location_text !== undefined ||
      data.status !== undefined,
    { message: 'At least one updatable field is required' },
  );

export const ListItemsQuerySchema = z.object({
  scope: z.enum(['mine', 'public']).default('mine'),
  type: z.enum(ITEM_TYPES).optional(),
  category: z.enum(ITEM_CATEGORIES).optional(),
  status: z.enum(ITEM_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const AiAttributesSchema = z.object({
  category: z.enum(ITEM_CATEGORIES),
  brand: z.string().trim().max(80).nullable(),
  model: z.string().trim().max(80).nullable(),
  primary_color: z.string().trim().max(40).nullable(),
  secondary_color: z.string().trim().max(40).nullable(),
  material: z.string().trim().max(60).nullable(),
  distinguishing_features: z.array(z.string().trim().min(1).max(80)).max(10),
  visible_text: z.string().trim().max(200).nullable(),
  condition: z.enum(['new', 'good', 'worn', 'damaged', 'unknown']),
  summary: z.string().trim().max(300),
  confidence: z.number().min(0).max(1),
});

export type CreateItemInput = z.infer<typeof CreateItemSchema>;
export type UpdateItemInput = z.infer<typeof UpdateItemSchema>;
export type AiAttributes = z.infer<typeof AiAttributesSchema>;
