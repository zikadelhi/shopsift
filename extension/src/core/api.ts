import { z } from 'zod';
import type {
  ChatMessage,
  Criterion,
  ProductMatch,
  Mismatch,
  ProductSpecs,
  RawProductPage,
  Store,
} from './types';
import { isLocalUrl } from './localUrl';

export const apiCredentialsSchema = z.object({
  installId: z.string().uuid(),
  installToken: z.string().regex(/^[a-f0-9]{64}$/),
});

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

const matchResponseSchema = z
  .object({
    matches: z.array(
      z
        .object({
          productId: z.string().min(1),
          matches: z.record(
            z
              .object({
                criterionHash: z.string().regex(/^[a-f0-9]{64}$/),
                status: z.enum(['yes', 'no', 'unknown']),
                confidence: z.number().min(0).max(1),
                evidence: z.string().min(1).max(160).nullable(),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
  })
  .strict();

const criterionSchema = z.object({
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
});

const chatResponseSchema = z
  .object({
    reply: z.string().min(1),
    criteria: z.array(criterionSchema).max(10).optional(),
    productType: z.string().nullable(),
    quota: z.object({
      used: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
    }),
  })
  .strict();

const chatQuotaErrorSchema = z.object({
  quota: z.object({
    used: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
  }),
});

const DEFAULT_TIMEOUT_MS = 10_000;
const PRODUCT_TIMEOUT_MS = 25_000;
const LOCAL_TIMEOUT_MS = 120_000;
const MAX_ATTEMPTS = 2;

export interface ApiCredentials {
  installId: string;
  installToken: string;
}

export interface ExtractRequest {
  store: Store;
  productId: string;
  page?: RawProductPage;
}

export interface ExtractResponse {
  cached: boolean;
  specs?: ProductSpecs;
  mismatches?: Mismatch[];
}

export interface MatchRequest {
  store: Store;
  items: Array<{ productId: string; pageHash: string }>;
  criteria: Array<{ hash: string; criterion: Criterion }>;
}

export interface MatchResponse {
  matches: ProductMatch[];
}

export interface ChatRequest {
  chatId: string;
  productType?: string;
  messages: ChatMessage[];
  criteria: Criterion[];
}

export interface ChatResponse {
  reply: string;
  criteria?: Criterion[];
  productType: string | null;
  quota: { used: number; limit: number };
}

export interface ApiOptions {
  supabaseUrl?: string;
  anonKey?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
}

export class ChatQuotaError extends Error {
  constructor(
    readonly used: number,
    readonly limit: number,
  ) {
    super('Monthly chat allowance reached.');
    this.name = 'ChatQuotaError';
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ApiError';
  }
}

export async function extractProduct(
  request: ExtractRequest,
  credentials: ApiCredentials,
  options: ApiOptions = {},
): Promise<ExtractResponse> {
  const parsedCredentials = apiCredentialsSchema.safeParse(credentials);
  if (!parsedCredentials.success) {
    throw new ApiError('ShopSift install credentials are invalid.');
  }

  const supabaseUrl = options.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL;
  const anonKey = options.anonKey ?? import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    throw new ApiError('ShopSift API configuration is missing.');
  }

  let endpoint: string;
  try {
    endpoint = new URL('/functions/v1/extract', supabaseUrl).toString();
  } catch (error) {
    throw new ApiError('ShopSift API URL is invalid.', undefined, {
      cause: error,
    });
  }

  const timeoutMs =
    options.timeoutMs ?? requestTimeoutForUrl(supabaseUrl, PRODUCT_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;
  const fetcher = options.fetcher ?? fetch;
  let lastError: unknown;
  let timedOut = false;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      timedOut = true;
      break;
    }

    const controller = new AbortController();
    const abortOnExternalSignal = () => controller.abort();
    if (options.signal?.aborted) {
      controller.abort();
    } else {
      options.signal?.addEventListener('abort', abortOnExternalSignal, {
        once: true,
      });
    }
    const timeout = setTimeout(() => controller.abort(), remainingMs);

    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          'Content-Type': 'application/json',
          'x-install-id': parsedCredentials.data.installId,
          'x-install-token': parsedCredentials.data.installToken,
        },
        body: JSON.stringify(request),
        signal: controller.signal,
      });

      if (!response.ok) {
        const apiError = new ApiError(
          await readApiError(response),
          response.status,
        );
        if (response.status < 500 || attempt === MAX_ATTEMPTS - 1) {
          throw apiError;
        }
        lastError = apiError;
        continue;
      }

      const payload = await readJson(response);

      const parsedResponse = extractResponseSchema.safeParse(payload);
      if (!parsedResponse.success) {
        throw new ApiError(
          'ShopSift API returned an invalid extraction response.',
        );
      }

      const result = parsedResponse.data;
      if (
        result.specs &&
        (result.specs.productId !== request.productId ||
          result.specs.store !== request.store ||
          (request.page && result.specs.pageHash !== request.page.pageHash))
      ) {
        throw new ApiError(
          'ShopSift API returned specs for a different product page.',
        );
      }

      return result;
    } catch (error) {
      if (options.signal?.aborted) {
        throw new ApiError('ShopSift API request was cancelled.', undefined, {
          cause: error,
        });
      }
      if (
        error instanceof ApiError &&
        error.status !== undefined &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw error;
      }

      lastError = error;
      timedOut ||= controller.signal.aborted;
      if (attempt === MAX_ATTEMPTS - 1) {
        if (
          error instanceof ApiError &&
          error.status !== undefined &&
          error.status >= 200 &&
          error.status < 300
        ) {
          throw error;
        }
        throw new ApiError(
          timedOut
            ? `ShopSift API request timed out after ${timeoutMs} ms.`
            : 'ShopSift API request failed after one retry.',
          undefined,
          { cause: error },
        );
      }
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortOnExternalSignal);
    }
  }

  throw new ApiError(
    timedOut
      ? `ShopSift API request timed out after ${timeoutMs} ms.`
      : 'ShopSift API request failed after one retry.',
    undefined,
    { cause: lastError },
  );
}

export async function matchProducts(
  request: MatchRequest,
  credentials: ApiCredentials,
  options: ApiOptions = {},
): Promise<MatchResponse> {
  const parsedCredentials = apiCredentialsSchema.safeParse(credentials);
  if (!parsedCredentials.success) {
    throw new ApiError('ShopSift install credentials are invalid.');
  }
  if (request.items.length === 0 || request.criteria.length === 0) {
    return {
      matches: request.items.map(({ productId }) => ({
        productId,
        matches: {},
      })),
    };
  }
  if (request.criteria.length > 12) {
    throw new ApiError('ShopSift can match at most 12 criteria at a time.');
  }

  const supabaseUrl = options.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL;
  const anonKey = options.anonKey ?? import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    throw new ApiError('ShopSift API configuration is missing.');
  }

  let endpoint: string;
  try {
    endpoint = new URL('/functions/v1/match', supabaseUrl).toString();
  } catch (error) {
    throw new ApiError('ShopSift API URL is invalid.', undefined, {
      cause: error,
    });
  }

  const batchSize = isLocalUrl(supabaseUrl) ? 3 : 20;
  const matches: ProductMatch[] = [];
  for (let index = 0; index < request.items.length; index += batchSize) {
    const batch = request.items.slice(index, index + batchSize);
    const result = await postMatchBatch(
      endpoint,
      { ...request, items: batch },
      parsedCredentials.data,
      anonKey,
      options,
    );
    matches.push(...result.matches);
  }

  return { matches };
}

async function postMatchBatch(
  endpoint: string,
  request: MatchRequest,
  credentials: ApiCredentials,
  anonKey: string,
  options: ApiOptions,
): Promise<MatchResponse> {
  const timeoutMs =
    options.timeoutMs ??
    requestTimeoutForUrl(
      options.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL ?? '',
      PRODUCT_TIMEOUT_MS,
    );
  const deadline = Date.now() + timeoutMs;
  let timedOut = false;
  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      timedOut = true;
      break;
    }

    const controller = new AbortController();
    const abortOnExternalSignal = () => controller.abort();
    if (options.signal?.aborted) {
      controller.abort();
    } else {
      options.signal?.addEventListener('abort', abortOnExternalSignal, {
        once: true,
      });
    }
    const timeout = setTimeout(() => controller.abort(), remainingMs);

    try {
      const response = await (options.fetcher ?? fetch)(endpoint, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          'Content-Type': 'application/json',
          'x-install-id': credentials.installId,
          'x-install-token': credentials.installToken,
        },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      if (!response.ok) {
        const apiError = new ApiError(
          await readApiError(response),
          response.status,
        );
        if (response.status < 500 || attempt === MAX_ATTEMPTS - 1) {
          throw apiError;
        }
        lastError = apiError;
        continue;
      }

      const parsed = matchResponseSchema.safeParse(await readJson(response));
      if (!parsed.success) {
        throw new ApiError('ShopSift API returned an invalid match response.');
      }
      const expectedProductIds = request.items.map(
        ({ productId }) => productId,
      );
      if (
        parsed.data.matches.length !== expectedProductIds.length ||
        expectedProductIds.some(
          (productId) =>
            !parsed.data.matches.some((match) => match.productId === productId),
        )
      ) {
        throw new ApiError(
          'ShopSift API returned matches for different products.',
        );
      }
      const expectedHashes = new Set(request.criteria.map(({ hash }) => hash));
      for (const product of parsed.data.matches) {
        if (
          Object.keys(product.matches).length !== expectedHashes.size ||
          [...expectedHashes].some((hash) => !(hash in product.matches))
        ) {
          throw new ApiError(
            'ShopSift API returned matches for different criteria.',
          );
        }
      }
      return parsed.data;
    } catch (error) {
      if (options.signal?.aborted) {
        throw new ApiError('ShopSift API request was cancelled.', undefined, {
          cause: error,
        });
      }
      if (
        error instanceof ApiError &&
        error.status !== undefined &&
        error.status >= 400 &&
        error.status < 500
      ) {
        throw error;
      }
      lastError = error;
      timedOut ||= controller.signal.aborted;
      if (attempt === MAX_ATTEMPTS - 1) {
        if (
          error instanceof ApiError &&
          error.status !== undefined &&
          error.status >= 200 &&
          error.status < 300
        ) {
          throw error;
        }
        throw new ApiError(
          timedOut
            ? `ShopSift API request timed out after ${timeoutMs} ms.`
            : 'ShopSift API request failed after one retry.',
          undefined,
          { cause: error },
        );
      }
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', abortOnExternalSignal);
    }
  }

  throw new ApiError(
    timedOut
      ? `ShopSift API request timed out after ${timeoutMs} ms.`
      : 'ShopSift API request failed after one retry.',
    undefined,
    { cause: lastError },
  );
}

export function requestTimeoutForUrl(
  supabaseUrl: string,
  hostedTimeoutMs = DEFAULT_TIMEOUT_MS,
): number {
  try {
    if (isLocalUrl(supabaseUrl)) return LOCAL_TIMEOUT_MS;
  } catch {
    return hostedTimeoutMs;
  }

  return hostedTimeoutMs;
}

export async function sendChatTurn(
  request: ChatRequest,
  credentials: ApiCredentials,
  options: ApiOptions = {},
): Promise<ChatResponse> {
  const parsedCredentials = apiCredentialsSchema.safeParse(credentials);
  if (!parsedCredentials.success) {
    throw new ApiError('ShopSift install credentials are invalid.');
  }

  const supabaseUrl = options.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL;
  const anonKey = options.anonKey ?? import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    throw new ApiError(
      'ShopSift API configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in extension/.env.local.',
    );
  }

  let endpoint: string;
  try {
    endpoint = new URL('/functions/v1/chat', supabaseUrl).toString();
  } catch (error) {
    throw new ApiError('ShopSift API URL is invalid.', undefined, {
      cause: error,
    });
  }

  const timeoutMs = options.timeoutMs ?? requestTimeoutForUrl(supabaseUrl);
  const controller = new AbortController();
  const abortOnExternalSignal = () => controller.abort();
  if (options.signal?.aborted) {
    controller.abort();
  } else {
    options.signal?.addEventListener('abort', abortOnExternalSignal, {
      once: true,
    });
  }
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await (options.fetcher ?? fetch)(endpoint, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        'x-install-id': parsedCredentials.data.installId,
        'x-install-token': parsedCredentials.data.installToken,
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await readJson(response);
      if (response.status === 402) {
        const quota = chatQuotaErrorSchema.safeParse(errorBody);
        if (quota.success) {
          throw new ChatQuotaError(
            quota.data.quota.used,
            quota.data.quota.limit,
          );
        }
      }
      throw new ApiError(
        readErrorMessage(errorBody, response.status),
        response.status,
      );
    }

    const parsedResponse = chatResponseSchema.safeParse(
      await readJson(response),
    );
    if (!parsedResponse.success) {
      throw new ApiError('ShopSift API returned an invalid chat response.');
    }
    return parsedResponse.data;
  } catch (error) {
    if (error instanceof ApiError || error instanceof ChatQuotaError) {
      throw error;
    }
    if (options.signal?.aborted) {
      throw new ApiError('ShopSift chat request was cancelled.', undefined, {
        cause: error,
      });
    }
    if (controller.signal.aborted) {
      throw new ApiError(
        `ShopSift chat request timed out after ${timeoutMs} ms.`,
        undefined,
        { cause: error },
      );
    }
    throw new ApiError('ShopSift chat request failed.', undefined, {
      cause: error,
    });
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortOnExternalSignal);
  }
}

async function readApiError(response: Response): Promise<string> {
  return readErrorMessage(await readJson(response), response.status);
}

async function readJson(response: Response): Promise<unknown> {
  const body = await response.text();
  try {
    return JSON.parse(body) as unknown;
  } catch (error) {
    const contentType =
      response.headers.get('content-type') ?? 'missing content-type';
    throw new ApiError(
      `ShopSift API returned invalid JSON (${response.status}; ${contentType}; ${body.length} bytes).`,
      response.status,
      { cause: error },
    );
  }
}

function readErrorMessage(body: unknown, status: number): string {
  const parsed = z.object({ error: z.string() }).safeParse(body);
  return parsed.success
    ? parsed.data.error
    : `ShopSift API request failed (${status}).`;
}
