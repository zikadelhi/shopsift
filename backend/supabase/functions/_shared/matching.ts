import { z } from 'zod';
import type {
  Criterion,
  CriterionMatch,
  ProductMatch,
} from '../../../../extension/src/core/types.ts';
import {
  complete,
  extractFirstJsonObject,
  type LlmApiStyle,
  type LlmMessage,
} from './llm.ts';
import { criterionMatchSchema } from './schemas.ts';

const modelOutputSchema = z
  .object({
    products: z.array(
      z
        .object({
          productId: z.string().min(1),
          matches: z.array(criterionMatchSchema),
        })
        .strict(),
    ),
  })
  .strict();

export interface MatchCriterion {
  hash: string;
  criterion: Criterion;
}

export interface MatchProductInput {
  productId: string;
  title: string;
  bullets: string[];
  specs: Array<{ key: string; value: string; sourceQuote: string }>;
  criteria: MatchCriterion[];
}

export interface MatchingConfig {
  baseUrl: string;
  apiKey?: string;
  apiStyle: LlmApiStyle;
  model: string;
  timeoutMs: number;
  disableThinking: boolean;
}

const matchingSystemPrompt = `You judge whether one product meets each shopping criterion, using ONLY the listing data given.
Input is JSON containing products with title, bullets, extracted specs, and criteria.
Return JSON: {"products":[{"productId":"...","matches":[{"criterionHash":"...","status":"yes|no|unknown","confidence":0.0,"evidence":"..."}]}]}
Rules:
- Return exactly one match for every criterion hash supplied for each product, with the same productId.
- status "yes": the data explicitly shows the criterion is met.
- status "no": the data explicitly shows it is NOT met.
- status "unknown": the data does not say. Never infer from brand, price, model name or general knowledge.
- A definite "no" requires evidence that rules out the criterion, not merely a generic or incomplete description. For example, "a motor" does not establish that a desk is not dual-motor; use "unknown" unless the page explicitly indicates a single motor or otherwise rules out two. Explicit exclusions such as "all heat sources except induction", "not suitable for X", or "without X" DO establish a definite "no" when X is the criterion.
- Convert units only when unambiguous (e.g. cm to inches).
- Amazon.de listings may be in German or English depending on the shopper's account language. Treat German text the same as English: "Ja"=yes, "Nein"=no, "Zentimeter"=cm, "Induktionsgeeignet"=induction compatible, "Spülmaschinenfest"=dishwasher safe, "Ofenfeste Temperatur"=oven-safe temperature, "Material"=material, "Beschichtung"=coating, "Geeignet für"=suitable for, "Nicht geeignet für"=not suitable for.
- Evidence must be a verbatim quote from that product's title, a bullet, or one of its spec sourceQuote fields, at most 160 characters; use null only for "unknown".
- confidence must be from 0 to 1.
- Return no prose, markdown, or extra fields.`;

export async function matchProducts(
  products: MatchProductInput[],
  config: MatchingConfig,
): Promise<ProductMatch[]> {
  if (products.length === 0) return [];
  const firstUserMessage = JSON.stringify({ products });
  let messages: LlmMessage[] = [{ role: 'user', content: firstUserMessage }];
  let lastValidationErrors: string[] = [];
  const deadline = Date.now() + config.timeoutMs;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;

    const completion = await complete({
      style: config.apiStyle,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      system: matchingSystemPrompt,
      messages,
      temperature: 0,
      jsonMode: true,
      disableThinking: config.disableThinking,
      timeoutMs: remainingMs,
    });

    const json = extractFirstJsonObject(completion.text);
    let candidate: unknown;
    if (json) {
      try {
        candidate = JSON.parse(json);
      } catch {
        lastValidationErrors = ['Response did not contain valid JSON.'];
      }
    } else {
      lastValidationErrors = ['Response did not contain a JSON object.'];
    }

    if (candidate !== undefined) {
      const parsed = modelOutputSchema.safeParse(candidate);
      if (parsed.success) {
        const validationErrors = validateMatches(
          products,
          parsed.data.products,
        );
        if (validationErrors.length === 0) {
          return parsed.data.products.map(({ productId, matches }) => ({
            productId,
            matches: Object.fromEntries(
              matches.map((match) => [match.criterionHash, match]),
            ),
          }));
        }
        lastValidationErrors = validationErrors;
      } else {
        lastValidationErrors = parsed.error.issues.map(
          (issue) => `${issue.path.join('.') || 'output'}: ${issue.message}`,
        );
      }
    }

    if (attempt === 0) {
      messages = [
        ...messages,
        { role: 'assistant', content: completion.text },
        {
          role: 'user',
          content: [
            `The previous response failed validation: ${lastValidationErrors.join('; ')}.`,
            'Evidence for yes/no must be copied verbatim from the original title, a bullet, or a spec sourceQuote.',
            'Do not paraphrase or combine a spec key with its value; use only the exact sourceQuote text.',
            'If no exact quote supports a definite result, return status "unknown" with evidence null.',
            'Return corrected JSON only, matching the required shape exactly.',
          ].join(' '),
        },
      ];
    }
  }

  throw new Error(
    `Matching model did not return a validated result: ${lastValidationErrors.join('; ') || 'request timed out'}`,
  );
}

function validateMatches(
  products: MatchProductInput[],
  output: Array<{ productId: string; matches: CriterionMatch[] }>,
): string[] {
  const errors: string[] = [];
  const expectedProducts = new Map(
    products.map((product) => [product.productId, product]),
  );
  const seenProducts = new Set<string>();

  if (output.length !== products.length) {
    errors.push('Output must include exactly one entry for every product.');
  }

  for (const result of output) {
    const product = expectedProducts.get(result.productId);
    if (!product) {
      errors.push(`Unexpected productId: ${result.productId}.`);
      continue;
    }
    if (seenProducts.has(result.productId)) {
      errors.push(`Duplicate productId: ${result.productId}.`);
      continue;
    }
    seenProducts.add(result.productId);

    const expectedHashes = new Set(product.criteria.map(({ hash }) => hash));
    const seenHashes = new Set<string>();
    if (result.matches.length !== expectedHashes.size) {
      errors.push(`Wrong number of matches for ${result.productId}.`);
    }
    for (const match of result.matches) {
      if (!expectedHashes.has(match.criterionHash)) {
        errors.push(`Unexpected criterion hash for ${result.productId}.`);
        continue;
      }
      if (seenHashes.has(match.criterionHash)) {
        errors.push(`Duplicate criterion hash for ${result.productId}.`);
        continue;
      }
      seenHashes.add(match.criterionHash);

      if (match.status === 'unknown') {
        if (match.evidence !== null) {
          errors.push(
            `Unknown match must not include evidence for ${result.productId}.`,
          );
        }
      } else if (
        !match.evidence ||
        ![
          product.title,
          ...product.bullets,
          ...product.specs.map((spec) => spec.sourceQuote),
        ].some((source) => source.includes(match.evidence!))
      ) {
        errors.push(`Evidence is not verbatim for ${result.productId}.`);
      }
    }
  }

  return errors;
}

export { matchingSystemPrompt, modelOutputSchema as matchingOutputSchema };
