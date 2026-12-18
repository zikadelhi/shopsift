/**
 * VERIFICATION A (supporting proof) — paste the raw zod error.
 *
 * `extractResponseSchema` in extension/src/core/api.ts is module-private, and
 * api.ts:268-273 discards the zod error (only the ApiError message survives).
 * This test reproduces the client schema VERBATIM (api.ts lines 18-55, same
 * zod version via the `npm:zod` alias) and runs the REAL extract-handler
 * response through it, printing the zod error for the verification report.
 */
import { describe, expect, it } from 'vitest';
import { z } from 'npm:zod';
import {
  createExtractHandler,
} from '../../backend/supabase/functions/_shared/extract-handler.ts';
import { pageHash } from '../../backend/supabase/functions/_shared/hash.ts';

// --- verbatim copy of extension/src/core/api.ts lines 18-55 ---
const specEntrySchema = z.object({
  key: z.string(),
  value: z.string(),
  unit: z.string().optional(),
  sourceQuote: z.string().min(1).max(160),
});

const productSpecsSchema = z.object({
  productId: z.string().min(1),
  store: z.enum(['amazon.co.uk', 'amazon.com', 'amazon.de']),
  title: z.string(),
  specs: z.array(specEntrySchema).max(60),
  pageHash: z.string().regex(/^[a-f0-9]{64}$/),
  extractedAt: z.string().datetime({ offset: true }),
});

const mismatchSchema = z.object({
  claim: z.string(),
  claimQuote: z.string().min(1).max(160),
  specQuote: z.string().min(1).max(160),
  confidence: z.number().min(0).max(1),
});

const extractResponseSchema = z
  .object({
    cached: z.boolean(),
    specs: productSpecsSchema.optional(),
    mismatches: z.array(mismatchSchema).max(60).optional(),
  })
  .strict()
  .superRefine((response, context) => {
    if (response.cached && (!response.specs || !response.mismatches)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A cached extraction must include specs and mismatches.',
      });
    }
  });
// --- end verbatim copy ---

const CREDENTIALS = {
  installId: '3f7a1c2e-9b4d-4e5f-8a6b-1c2d3e4f5a6b',
  installToken: 'a'.repeat(64),
};

describe('A-proof. raw zod error for the real server response', () => {
  it('prints the zod error produced by the client schema on the server payload', async () => {
    const handler = createExtractHandler({
      authenticate: async () => CREDENTIALS.installId,
      consumeRateLimit: async () => true,
      getCached: async () => null,
      extract: async () => ({ output: { specs: [], mismatches: [] }, cacheable: false }),
      save: async (_store, _productId, page, output) => ({
        title: page.title,
        bullets: page.bullets,
        specs: output.specs,
        mismatches: output.mismatches,
        pageHash: page.pageHash,
        extractedAt: new Date().toISOString(),
      }),
    });

    const page = {
      productId: 'B0VERIFY01',
      store: 'amazon.co.uk' as const,
      title: 'Verify Test TV 55"',
      bullets: ['Mini-LED panel'],
      rows: [],
      pageHash: '',
    };
    const pageWithHash = { ...page, pageHash: await pageHash(page) };

    const response = await handler(
      new Request('https://verify.supabase.co/functions/v1/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: 'anon-key',
          Authorization: 'Bearer anon-key',
          'x-install-id': CREDENTIALS.installId,
          'x-install-token': CREDENTIALS.installToken,
        },
        body: JSON.stringify({ store: page.store, productId: page.productId }),
      }),
    );
    const payload = await response.json();

    const parsed = extractResponseSchema.safeParse(payload);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      // eslint-disable-next-line no-console
      console.log(
        'SERVER PAYLOAD:',
        JSON.stringify(payload),
        '\nZOD ERROR:',
        JSON.stringify(parsed.error.issues, null, 2),
      );
      expect(parsed.error.issues.length).toBeGreaterThan(0);
    }
    void pageWithHash;
  });
});