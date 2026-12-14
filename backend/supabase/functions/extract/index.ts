import { z } from 'npm:zod';
import {
  createExtractHandler,
  type ExtractDependencies,
  type StoredExtraction,
} from '../_shared/extract-handler.ts';
import { extractProductPage } from '../_shared/extraction.ts';
import { isLocalUrl } from '../_shared/local-url.ts';
import {
  authenticateInstall,
  requiredEnv,
  supabaseRest,
} from '../_shared/wiring.ts';
import { mismatchSchema, specEntrySchema } from '../_shared/schemas.ts';

const productRowSchema = z.object({
  title: z.string(),
  source_bullets: z.array(z.string()).max(15).nullable(),
  specs: z.array(specEntrySchema).max(60),
  mismatches: z.array(mismatchSchema),
  page_hash: z.string().regex(/^[a-f0-9]{64}$/),
  extracted_at: z.string().datetime({ offset: true }),
});

const dependencies: ExtractDependencies = {
  authenticate: authenticateInstall,

  async consumeRateLimit(installId) {
    const currentMinute = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    return z.boolean().parse(
      await supabaseRest('/rest/v1/rpc/consume_rate_limit', {
        method: 'POST',
        body: JSON.stringify({
          p_install_id: installId,
          p_endpoint: 'extract',
          p_window_start: currentMinute.toISOString(),
          p_limit: 60,
        }),
      }),
    );
  },

  async getCached(store, productId) {
    const query = new URLSearchParams({
      select: 'title,source_bullets,specs,mismatches,page_hash,extracted_at',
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
      title: row.title,
      bullets: row.source_bullets,
      specs: row.specs,
      mismatches: row.mismatches,
      pageHash: row.page_hash,
      extractedAt: row.extracted_at,
    };
  },

  extract(page) {
    return extractProductPage(page, getModelConfig());
  },

  async save(store, productId, page, output): Promise<StoredExtraction> {
    const query = new URLSearchParams({
      on_conflict: 'store,product_id',
      select: 'title,source_bullets,specs,mismatches,page_hash,extracted_at',
    });
    const rows = z
      .array(productRowSchema)
      .length(1)
      .parse(
        await supabaseRest(`/rest/v1/product_specs?${query}`, {
          method: 'POST',
          headers: {
            Prefer: 'resolution=merge-duplicates,return=representation',
          },
          body: JSON.stringify({
            store,
            product_id: productId,
            title: page.title,
            source_bullets: page.bullets,
            specs: output.specs,
            mismatches: output.mismatches,
            page_hash: page.pageHash,
            extracted_at: new Date().toISOString(),
          }),
        }),
      );
    const row = rows[0];
    if (!row || row.source_bullets === null) {
      throw new Error('Saved product source bullets are missing.');
    }
    return {
      title: row.title,
      bullets: row.source_bullets,
      specs: row.specs,
      mismatches: row.mismatches,
      pageHash: row.page_hash,
      extractedAt: row.extracted_at,
    };
  },
};

Deno.serve(createExtractHandler(dependencies));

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
    model: requiredEnv('FAST_MODEL'),
    timeoutMs: local ? configuredTimeout : 20_000,
    disableThinking: Deno.env.get('LLM_DISABLE_THINKING') !== 'false',
  };
}
