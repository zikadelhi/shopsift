import { z } from 'zod';

const criterionSchema = z
  .object({
    id: z.string().min(1),
    label: z.string(),
    attribute: z.string(),
    type: z.enum(['boolean', 'number', 'enum', 'text']),
    operator: z.enum(['=', '!=', '>=', '<=', 'in', 'contains', 'not_contains']),
    value: z.union([
      z.string(),
      z.number().finite(),
      z.boolean(),
      z.array(z.string()),
    ]),
    unit: z.string().optional(),
    importance: z.enum(['must', 'nice']),
    ticked: z.boolean(),
  })
  .strict();

const criteriaSetSchema = z
  .object({
    id: z.string().min(1),
    productType: z.string(),
    criteria: z.array(criterionSchema).max(10),
    version: z.number().int().nonnegative(),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

const scoreSchema = z
  .object({
    productId: z.string().min(1),
    score: z.number().int().min(1).max(10).nullable(),
    met: z.number().int().nonnegative(),
    unmet: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
    cappedByMust: z.boolean(),
  })
  .strict();

export const adDisplayModeSchema = z.enum(['mark', 'remove']);
export type AdDisplayMode = z.infer<typeof adDisplayModeSchema>;

export const adDisplayModeChangedMessageSchema = z
  .object({
    type: z.literal('AD_DISPLAY_MODE_CHANGED'),
    mode: adDisplayModeSchema,
  })
  .strict();

export const messageAckResponseSchema = z
  .object({
    ok: z.boolean(),
  })
  .strict();

export const reconnectInstallMessageSchema = z
  .object({
    type: z.literal('RECONNECT_INSTALL'),
    rejectedInstallId: z.string().uuid(),
  })
  .strict();

export const openPanelMessageSchema = z
  .object({
    type: z.literal('OPEN_PANEL'),
  })
  .strict();

export const panelVisibilityChangedMessageSchema = z
  .object({
    type: z.literal('PANEL_VISIBILITY_CHANGED'),
    visible: z.boolean(),
  })
  .strict();

export const checkMoreProductsMessageSchema = z
  .object({ type: z.literal('CHECK_MORE_PRODUCTS') })
  .strict();

export const openPanelResponseSchema = messageAckResponseSchema;

export const adDisplayModeChangedResponseSchema = messageAckResponseSchema;

export const criteriaChangedMessageSchema = z
  .object({
    type: z.literal('CRITERIA_CHANGED'),
    set: criteriaSetSchema,
  })
  .strict();

export const scoresFromContentMessageSchema = z
  .object({
    type: z.literal('SCORES_UPDATED'),
    scores: z.array(scoreSchema),
  })
  .strict();

export const scoresUpdatedMessageSchema = z
  .object({
    type: z.literal('SCORES_UPDATED'),
    tabId: z.number().int(),
    scores: z.array(scoreSchema),
  })
  .strict();

export const specsProgressMessageSchema = z
  .object({
    type: z.literal('SPECS_PROGRESS'),
    loading: z.number().int().nonnegative(),
    verified: z.number().int().nonnegative(),
    unverified: z.number().int().nonnegative(),
    deferred: z.number().int().nonnegative().default(0),
  })
  .strict();

export const specsStatusMessageSchema = specsProgressMessageSchema
  .omit({ type: true })
  .extend({
    type: z.literal('SPECS_STATUS'),
    tabId: z.number().int(),
  })
  .strict();
