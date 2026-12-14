import { z } from 'npm:zod';
import {
  criterionMatchSchema,
  matchRequestSchema,
  specEntrySchema,
} from './schemas.ts';
import { criterionCanonical, sha256Hex } from './hash.ts';
import type { MatchCriterion, MatchProductInput } from './matching.ts';

const storedProductSchema = z.object({
  productId: z.string().min(1),
  title: z.string(),
  bullets: z.array(z.string()).max(15),
  specs: z.array(specEntrySchema).max(60),
  pageHash: z.string().regex(/^[a-f0-9]{64}$/),
});

const storedMatchSchema = criterionMatchSchema.extend({
  productId: z.string().min(1),
  pageHash: z.string().regex(/^[a-f0-9]{64}$/),
});

const matchResponseSchema = z.object({
  matches: z.array(
    z.object({
      productId: z.string().min(1),
      matches: z.record(criterionMatchSchema),
    }),
  ),
});

type MatchRequest = z.infer<typeof matchRequestSchema>;
type Store = MatchRequest['store'];
type MatchItem = MatchRequest['items'][number];
type Criterion = MatchRequest['criteria'][number];
type StoredProduct = z.infer<typeof storedProductSchema>;
type StoredMatch = z.infer<typeof storedMatchSchema>;

export interface MatchDependencies {
  maxItems?: number;
  maxCriteria?: number;
  authenticate(request: Request): Promise<string | null>;
  consumeRateLimit(installId: string): Promise<boolean>;
  getProduct(store: Store, productId: string): Promise<StoredProduct | null>;
  getCached(
    store: Store,
    productId: string,
    pageHash: string,
    criterionHashes: string[],
  ): Promise<StoredMatch[]>;
  match(products: MatchProductInput[]): Promise<
    Array<{
      productId: string;
      matches: Record<string, z.infer<typeof criterionMatchSchema>>;
    }>
  >;
  save(
    store: Store,
    productId: string,
    pageHash: string,
    matches: Array<z.infer<typeof criterionMatchSchema>>,
  ): Promise<void>;
}

const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-install-id, x-install-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};

export function createMatchHandler(
  dependencies: MatchDependencies,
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

    const parsedRequest = matchRequestSchema.safeParse(body);
    if (!parsedRequest.success) {
      return jsonResponse({ error: 'Invalid request' }, 400);
    }

    try {
      if (parsedRequest.data.items.length > (dependencies.maxItems ?? 20)) {
        return jsonResponse({ error: 'Too many products in the request' }, 400);
      }
      if (
        parsedRequest.data.criteria.length > (dependencies.maxCriteria ?? 12)
      ) {
        return jsonResponse({ error: 'Too many criteria in the request' }, 400);
      }

      const installId = await dependencies.authenticate(request);
      if (!installId) return jsonResponse({ error: 'Unauthorized' }, 401);
      if (!(await dependencies.consumeRateLimit(installId))) {
        return jsonResponse({ error: 'Rate limit exceeded' }, 429);
      }

      const input = parsedRequest.data;
      for (const criterion of input.criteria) {
        const expectedHash = await sha256Hex(
          criterionCanonical(criterion.criterion),
        );
        if (expectedHash !== criterion.hash) {
          return jsonResponse({ error: 'Criterion hash is invalid' }, 400);
        }
      }

      const products = await Promise.all(
        input.items.map((item) =>
          prepareProduct(dependencies, input.store, item, input.criteria),
        ),
      );
      const toMatch = products.flatMap((product) =>
        product.missingCriteria.length > 0
          ? [
              {
                productId: product.item.productId,
                title: product.product?.title ?? '',
                bullets: product.product?.bullets ?? [],
                specs: product.product?.specs ?? [],
                criteria: product.missingCriteria,
              },
            ]
          : [],
      );
      const generated =
        toMatch.length > 0 ? await dependencies.match(toMatch) : [];
      const generatedByProduct = new Map(
        generated.map((product) => [product.productId, product.matches]),
      );

      for (const product of products) {
        const newMatches = generatedByProduct.get(product.item.productId);
        if (newMatches && product.product) {
          const matches = product.missingCriteria.flatMap(
            ({ hash, criterion }) => {
              const match = newMatches[hash];
              return match ? [conservativeBooleanMatch(match, criterion)] : [];
            },
          );
          if (matches.length !== product.missingCriteria.length) {
            throw new Error('Matching model omitted a requested criterion.');
          }
          await dependencies.save(
            input.store,
            product.item.productId,
            product.item.pageHash,
            matches,
          );
          for (const match of matches) {
            product.matchByHash.set(match.criterionHash, match);
          }
        }
      }

      const response = {
        matches: products.map(({ item, matchByHash }) => ({
          productId: item.productId,
          matches: Object.fromEntries(
            input.criteria.map(({ hash, criterion }) => [
              hash,
              conservativeBooleanMatch(
                matchByHash.get(hash) ?? unknownMatch(hash),
                criterion,
              ),
            ]),
          ),
        })),
      };
      return jsonResponse(matchResponseSchema.parse(response));
    } catch (error) {
      console.error('Matching request failed.', error);
      return jsonResponse({ error: 'Matching unavailable' }, 503);
    }
  };
}

function conservativeBooleanMatch(
  match: z.infer<typeof criterionMatchSchema>,
  criterion: Criterion['criterion'],
): z.infer<typeof criterionMatchSchema> {
  if (
    criterion.type !== 'boolean' ||
    criterion.operator !== '=' ||
    criterion.value !== true ||
    match.status !== 'no'
  ) {
    return match;
  }
  const explicitNegative =
    /\b(?:no|not|never|without|neither|cannot|can't|isn't|doesn't|absent|false|nicht|ohne|kein(?:e|en|em|er|es)?)\b|\bnon[-\s]/i;
  if (match.evidence && explicitNegative.test(match.evidence)) return match;
  return unknownMatch(match.criterionHash);
}

async function prepareProduct(
  dependencies: MatchDependencies,
  store: Store,
  item: MatchItem,
  criteria: Criterion[],
): Promise<{
  item: MatchItem;
  product: StoredProduct | null;
  matchByHash: Map<string, z.infer<typeof criterionMatchSchema>>;
  missingCriteria: MatchCriterion[];
}> {
  const productResult = await dependencies.getProduct(store, item.productId);
  const product = productResult
    ? storedProductSchema.parse(productResult)
    : null;
  const matchByHash = new Map<string, z.infer<typeof criterionMatchSchema>>();
  if (!product || product.pageHash !== item.pageHash) {
    return {
      item,
      product: null,
      matchByHash,
      missingCriteria: [],
    };
  }

  const hashes = criteria.map(({ hash }) => hash);
  const cached = z
    .array(storedMatchSchema)
    .parse(
      await dependencies.getCached(
        store,
        item.productId,
        item.pageHash,
        hashes,
      ),
    );
  for (const match of cached) {
    matchByHash.set(match.criterionHash, {
      criterionHash: match.criterionHash,
      status: match.status,
      confidence: match.confidence,
      evidence: match.evidence,
    });
  }

  return {
    item,
    product,
    matchByHash,
    missingCriteria: criteria
      .filter(({ hash }) => !matchByHash.has(hash))
      .map(({ hash, criterion }) => ({ hash, criterion })),
  };
}

function unknownMatch(
  criterionHash: string,
): z.infer<typeof criterionMatchSchema> {
  return {
    criterionHash,
    status: 'unknown',
    confidence: 0,
    evidence: null,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
