import { z } from 'npm:zod';
import {
  createMatchHandler,
  type MatchDependencies,
} from '../_shared/match-handler.ts';
import { specEntrySchema } from '../_shared/schemas.ts';
import { isLocalUrl } from '../_shared/local-url.ts';
import {
  authenticateInstall,
  requiredEnv,
  supabaseRest,
} from '../_shared/wiring.ts';
import { matchProducts } from '../_shared/matching.ts';

const productRowSchema = z.object({
  product_id: z.string().min(1),
  title: z.string(),
  source_bullets: z.array(z.string()).max(15).nullable(),
  specs: z.array(specEntrySchema).max(60),
  page_hash: z.string().regex(/^[a-f0-9]{64}$/),
});

const cachedMatchRowSchema = z.object({
  criterion_hash: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum(['yes', 'no', 'unknown']),
  confidence: z.number().min(0).max(1),
  evidence: z.string().min(1).max(160).nullable(),
  page_hash: z.string().regex(/^[a-f0-9]{64}$/),
});

const modelBaseUrl = Deno.env.get('LLM_BASE_URL');
const isLocalModel = modelBaseUrl ? isLocalUrl(modelBaseUrl) : false;
const maxItems = Math.min(
  configuredLimit('MAX_PRODUCTS_PER_MATCH', 20, 20),
  isLocalModel ? configuredLimit('LOCAL_DEV_MAX_BATCH', 3, 3) : 20,
);
const maxCriteria = configuredLimit('MAX_CRITERIA_PER_MATCH', 12, 12);

const dependencies: MatchDependencies = {
  maxItems,
  maxCriteria,
  authenticate: authenticateInstall,

  async consumeRateLimit(installId) {
    const currentMinute = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    return z.boolean().parse(
      await supabaseRest('/rest/v1/rpc/consume_rate_limit', {
        method: 'POST',
        body: JSON.stringify({
          p_install_id: installId,
          p_endpoint: 'match',
          p_window_start: currentMinute.toISOString(),
          p_limit: 60,
        }),
      }),
    );
  },

  async getProduct(store, productId) {
    const query = new URLSearchParams({
      select: 'product_id,title,source_bullets,specs,page_hash',
      store: `eq.${store}`,
      product_id: `eq.${productId}`,
      limit: '1',
    });
    const rows = z
      .array(productRowSchema)
      .max(1)
      .parse(
        await supabaseRest(`/rest/v1/product_specs?${query}`, {
          method: 'GET',
        }),
      );
    const row = rows[0];
    if (!row || row.source_bullets === null) return null;
    return {
      productId: row.product_id,
      title: row.title,
      bullets: row.source_bullets,
      specs: row.specs,
      pageHash: row.page_hash,
    };
  },

  async getCached(store, productId, pageHash, criterionHashes) {
    if (criterionHashes.length === 0) return [];
    const query = new URLSearchParams({
      select: 'criterion_hash,status,confidence,evidence,page_hash',
      store: `eq.${store}`,
      product_id: `eq.${productId}`,
      criterion_hash: `in.(${criterionHashes.join(',')})`,
      page_hash: `eq.${pageHash}`,
    });
    const rows = z
      .array(cachedMatchRowSchema)
      .max(12)
      .parse(
        await supabaseRest(`/rest/v1/criterion_matches?${query}`, {
          method: 'GET',
        }),
      );
    return rows.map((row) => ({
      productId,
      pageHash: row.page_hash,
      criterionHash: row.criterion_hash,
      status: row.status,
      confidence: row.confidence,
      evidence: row.evidence,
    }));
  },

  match(products) {
    return matchProducts(products, getModelConfig());
  },

  async save(store, productId, pageHash, matches) {
    if (matches.length === 0) return;
    const config = getModelConfig();
    const query = new URLSearchParams({
      on_conflict: 'store,product_id,criterion_hash',
    });
    await supabaseRest(`/rest/v1/criterion_matches?${query}`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(
        matches.map((match) => ({
          store,
          product_id: productId,
          criterion_hash: match.criterionHash,
          status: match.status,
          confidence: match.confidence,
          evidence: match.evidence,
          page_hash: pageHash,
          model: config.model,
        })),
      ),
    });
  },
};

Deno.serve(createMatchHandler(dependencies));

function getModelConfig() {
  const baseUrl = requiredEnv('LLM_BASE_URL');
  const style = z
    .enum(['openai', 'anthropic'])
    .parse(Deno.env.get('LLM_API_STYLE') ?? 'openai');
  const local = isLocalUrl(baseUrl);
  const configuredTimeout = Number(
    Deno.env.get('LOCAL_DEV_TIMEOUT_MS') ?? '120000',
  );
  if (!Number.isSafeInteger(configuredTimeout) || configuredTimeout <= 0) {
    throw new Error('LOCAL_DEV_TIMEOUT_MS must be a positive integer.');
  }

  return {
    baseUrl,
    apiKey: Deno.env.get('LLM_API_KEY') || undefined,
    apiStyle: style,
    model: Deno.env.get('MATCH_MODEL') || requiredEnv('FAST_MODEL'),
    timeoutMs: local ? configuredTimeout : 20_000,
    disableThinking: Deno.env.get('LLM_DISABLE_THINKING') !== 'false',
  };
}

function configuredLimit(
  name: string,
  fallback: number,
  maximum: number,
): number {
  const raw = Deno.env.get(name);
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return Math.min(value, maximum);
}
