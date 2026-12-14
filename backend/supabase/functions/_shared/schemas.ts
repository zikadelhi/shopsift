import { z } from 'npm:zod';

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const storeSchema = z.enum(['amazon.co.uk', 'amazon.com', 'amazon.de']);
const currencySchema = z.enum(['GBP', 'USD', 'EUR']);
const criterionTypeSchema = z.enum(['boolean', 'number', 'enum', 'text']);
const operatorSchema = z.enum([
  '=',
  '!=',
  '>=',
  '<=',
  'in',
  'contains',
  'not_contains',
]);
const importanceSchema = z.enum(['must', 'nice']);
const criterionValueSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.array(z.string()),
]);

export const tileSchema = z.object({
  productId: z.string().min(1),
  store: storeSchema,
  url: z.string().url(),
  title: z.string(),
  priceMinor: z.number().int().nonnegative().nullable(),
  currency: currencySchema,
  rating: z.number().min(0).max(5).nullable(),
  reviewCount: z.number().int().nonnegative().nullable(),
  position: z.number().int().positive(),
  sponsored: z.boolean(),
});

export const specRowSchema = z.object({
  key: z.string(),
  value: z.string(),
});

export const rawProductPageSchema = z.object({
  productId: z.string().min(1),
  store: storeSchema,
  title: z.string(),
  bullets: z.array(z.string()).max(15),
  rows: z.array(specRowSchema).max(80),
  pageHash: hashSchema,
});

export const specEntrySchema = z.object({
  key: z.string(),
  value: z.string(),
  unit: z.string().optional(),
  sourceQuote: z.string().min(1).max(160),
});

export const productSpecsSchema = z.object({
  productId: z.string().min(1),
  store: storeSchema,
  title: z.string(),
  specs: z.array(specEntrySchema).max(60),
  pageHash: hashSchema,
  extractedAt: z.string().datetime({ offset: true }),
});

export const mismatchSchema = z.object({
  claim: z.string(),
  claimQuote: z.string().min(1).max(160),
  specQuote: z.string().min(1).max(160),
  confidence: z.number().min(0).max(1),
});

export const criterionSchema = z
  .object({
    id: z.string().min(1),
    label: z.string(),
    attribute: z.string(),
    type: criterionTypeSchema,
    operator: operatorSchema,
    value: criterionValueSchema,
    unit: z.string().optional(),
    importance: importanceSchema,
    ticked: z.boolean(),
  })
  .superRefine((criterion, context) => {
    const valueMatchesType =
      (criterion.type === 'boolean' && typeof criterion.value === 'boolean') ||
      (criterion.type === 'number' && typeof criterion.value === 'number') ||
      (criterion.type === 'enum' &&
        (typeof criterion.value === 'string' ||
          Array.isArray(criterion.value))) ||
      (criterion.type === 'text' && typeof criterion.value === 'string');

    if (!valueMatchesType) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Criterion value must match its type',
        path: ['value'],
      });
    }
  });

export const criteriaSetSchema = z.object({
  id: z.string().min(1),
  productType: z.string(),
  criteria: z.array(criterionSchema),
  version: z.number().int().nonnegative(),
  updatedAt: z.string().datetime({ offset: true }),
});

export const criterionMatchSchema = z
  .object({
    criterionHash: hashSchema,
    status: z.enum(['yes', 'no', 'unknown']),
    confidence: z.number().min(0).max(1),
    evidence: z.string().min(1).max(160).nullable(),
  })
  .strict();

export const productMatchSchema = z
  .object({
    productId: z.string().min(1),
    matches: z.record(criterionMatchSchema),
  })
  .strict();

export const scoreSchema = z.object({
  productId: z.string().min(1),
  score: z.number().int().min(1).max(10).nullable(),
  met: z.number().int().nonnegative(),
  unmet: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
  cappedByMust: z.boolean(),
});

export const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4_000),
  at: z.string().datetime({ offset: true }),
});

export const msgSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('TILES_UPDATED'),
    tabId: z.number(),
    tiles: z.array(tileSchema),
  }),
  z.object({ type: z.literal('REQUEST_TILES') }),
  z.object({ type: z.literal('CRITERIA_CHANGED'), set: criteriaSetSchema }),
  z.object({
    type: z.literal('SCORES_UPDATED'),
    tabId: z.number(),
    scores: z.array(scoreSchema),
  }),
  z.object({ type: z.literal('TILE_CLICKED'), tile: tileSchema }),
  z.object({ type: z.literal('OPEN_PANEL') }),
  z.object({
    type: z.literal('SPECS_STATUS'),
    tabId: z.number(),
    loading: z.number().int().nonnegative(),
    verified: z.number().int().nonnegative(),
    unverified: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('SPECS_PROGRESS'),
    loading: z.number().int().nonnegative(),
    verified: z.number().int().nonnegative(),
    unverified: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('ACTIVE_TAB_CHANGED'),
    tabId: z.number().nullable(),
    isAmazonSearch: z.boolean(),
  }),
  z.object({ type: z.literal('QUIET_MODE_CHANGED'), enabled: z.boolean() }),
]);

export const eventEnvelopeSchema = z.object({
  installId: z.string().uuid(),
  event: z.enum([
    'install',
    'consent_updated',
    'search_viewed',
    'panel_opened',
    'chat_turn',
    'criteria_changed',
    'criterion_toggled',
    'scores_shown',
    'tile_clicked',
    'purchase_marked',
    'checkin_answered',
    'parse_health',
    'parse_failure',
    'extension_health',
  ]),
  at: z.string().datetime({ offset: true }),
  props: z.record(z.unknown()),
  extensionVersion: z.string().optional(),
});

export const registerRequestSchema = z.object({
  browser: z.string().optional(),
  country: z.string().optional(),
});

export const consentRequestSchema = z.object({
  research: z.boolean(),
  chat: z.boolean(),
  country: z.enum(['GB', 'US']).optional(),
});

export const extractRequestSchema = z.object({
  store: storeSchema,
  productId: z.string().min(1),
  page: rawProductPageSchema.optional(),
});

export const matchRequestSchema = z.object({
  store: storeSchema,
  items: z
    .array(z.object({ productId: z.string().min(1), pageHash: hashSchema }))
    .max(20),
  criteria: z
    .array(z.object({ hash: hashSchema, criterion: criterionSchema }))
    .max(12),
});

export const chatRequestSchema = z
  .object({
    chatId: z.string().uuid(),
    productType: z.string().trim().min(1).max(80).optional(),
    messages: z.array(chatMessageSchema).min(1).max(40),
    criteria: z.array(criterionSchema).max(10).optional(),
  })
  .strict()
  .refine((request) => request.messages.at(-1)?.role === 'user', {
    message: 'The latest chat message must be from the user.',
    path: ['messages'],
  });

export const purchaseRequestSchema = z.object({
  store: storeSchema,
  productId: z.string().min(1),
  priceMinor: z.number().int().nonnegative().nullable(),
  currency: currencySchema,
  criteriaSetId: z.string().uuid().nullable(),
});

export const checkinRequestSchema = z.object({
  purchaseId: z.string().uuid(),
  answer: z.enum(['happy', 'not_happy', 'returned']),
  comment: z.string().optional(),
});

export const eventsRequestSchema = z.object({
  events: z.array(eventEnvelopeSchema).max(50),
});

export const deleteMyDataRequestSchema = z.object({});
