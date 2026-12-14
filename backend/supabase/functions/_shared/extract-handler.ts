import { z } from 'npm:zod';
import {
  extractRequestSchema,
  mismatchSchema,
  productSpecsSchema,
  specEntrySchema,
} from './schemas.ts';
import { pageHash } from './hash.ts';

const extractionOutputSchema = z
  .object({
    specs: z.array(specEntrySchema).max(60),
    mismatches: z.array(mismatchSchema).max(60),
  })
  .strict();

const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-install-id, x-install-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};

type ExtractRequest = z.infer<typeof extractRequestSchema>;
type ProductSpecs = z.infer<typeof productSpecsSchema>;
type ExtractedOutput = z.infer<typeof extractionOutputSchema>;
type Store = ExtractRequest['store'];

export interface StoredExtraction {
  title: string;
  bullets: string[];
  specs: ExtractedOutput['specs'];
  mismatches: ExtractedOutput['mismatches'];
  pageHash: string;
  extractedAt: string;
}

export interface ExtractDependencies {
  authenticate(request: Request): Promise<string | null>;
  consumeRateLimit(installId: string): Promise<boolean>;
  getCached(store: Store, productId: string): Promise<StoredExtraction | null>;
  extract(page: NonNullable<ExtractRequest['page']>): Promise<{
    output: unknown;
    cacheable: boolean;
  }>;
  save(
    store: Store,
    productId: string,
    page: NonNullable<ExtractRequest['page']>,
    output: ExtractedOutput,
  ): Promise<StoredExtraction>;
}

export function createExtractHandler(
  dependencies: ExtractDependencies,
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const parsedRequest = extractRequestSchema.safeParse(body);
    if (!parsedRequest.success) {
      return jsonResponse({ error: 'Invalid request' }, 400);
    }

    try {
      const installId = await dependencies.authenticate(request);
      if (!installId) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }

      if (!(await dependencies.consumeRateLimit(installId))) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429);
      }

      const input = parsedRequest.data;
      const page = input.page;
      if (
        page &&
        (page.productId !== input.productId || page.store !== input.store)
      ) {
        return jsonResponse(
          { error: 'Page does not match the requested product' },
          400,
        );
      }
      if (page && (await pageHash(page)) !== page.pageHash) {
        return jsonResponse({ error: 'Product page hash is invalid' }, 400);
      }

      const cached = await dependencies.getCached(input.store, input.productId);
      if (cached && (!page || cached.pageHash === page.pageHash)) {
        return jsonResponse(
          createResponse(true, input.store, input.productId, cached),
        );
      }
      if (!page) {
        return jsonResponse({ cached: false, specs: [], mismatches: [] });
      }

      const generated = await dependencies.extract(page);
      const output = extractionOutputSchema.safeParse(generated.output);
      if (!output.success) {
        console.warn(
          'Extraction output failed schema validation; returning empty.',
        );
      }

      if (generated.cacheable && output.success) {
        const saved = await dependencies.save(
          input.store,
          input.productId,
          page,
          output.data,
        );
        return jsonResponse(
          createResponse(false, input.store, input.productId, saved),
        );
      }

      return jsonResponse({
        cached: false,
        specs: output.success ? output.data.specs : [],
        mismatches: output.success ? output.data.mismatches : [],
      });
    } catch (error) {
      console.error('Extraction request failed.', error);
      return jsonResponse({ error: 'Extraction unavailable' }, 503);
    }
  };
}

function createResponse(
  cached: boolean,
  store: Store,
  productId: string,
  extraction: StoredExtraction,
): {
  cached: boolean;
  specs: ProductSpecs;
  mismatches: ExtractedOutput['mismatches'];
} {
  return {
    cached,
    specs: productSpecsSchema.parse({
      productId,
      store,
      title: extraction.title,
      specs: extraction.specs,
      pageHash: extraction.pageHash,
      extractedAt: extraction.extractedAt,
    }),
    mismatches: z.array(mismatchSchema).parse(extraction.mismatches),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
