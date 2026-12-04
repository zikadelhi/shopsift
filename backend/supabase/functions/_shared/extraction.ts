import { z } from 'zod';
import type { RawProductPage } from '../../../../extension/src/core/types.ts';
import {
  extractFirstJsonObject,
  complete,
  type LlmApiStyle,
  type LlmMessage,
} from './llm.ts';
import { mismatchSchema, specEntrySchema } from './schemas.ts';

const outputSchema = z
  .object({
    specs: z.array(specEntrySchema).max(60),
    mismatches: z.array(mismatchSchema).max(60),
  })
  .strict();

const extractionSystemPrompt = `You extract product specifications from the supplied product-page text.

Rules:
- Use only facts explicitly present in the supplied title, bullets, and specification rows. Do not infer or fill gaps.
- Preserve the meaning and units of each value. Prefer concise, normalized keys without changing the source meaning.
- Every spec must include a short sourceQuote copied verbatim from the supplied text; keep it at or below 160 characters.
- Only report a mismatch when a concrete product claim in the title or bullets directly contradicts a specification row. Be conservative; absence of a detail is not a contradiction.
- For each mismatch, quote both the claim and contradictory specification verbatim (each at or below 160 characters) and assign confidence from 0 to 1.
- Return no more than 60 specs. Return no prose, markdown, or extra fields.
- Output exactly this JSON shape: {"specs":[{"key":"...","value":"...","unit":"...","sourceQuote":"..."}],"mismatches":[{"claim":"...","claimQuote":"...","specQuote":"...","confidence":0.9}]}
- Omit unit when no explicit unit applies. Use empty arrays when no supported facts or contradictions are present.`;

export interface ExtractionConfig {
  baseUrl: string;
  apiKey?: string;
  apiStyle: LlmApiStyle;
  model: string;
  timeoutMs: number;
  disableThinking: boolean;
}

export async function extractProductPage(
  page: RawProductPage,
  config: ExtractionConfig,
): Promise<{ output: unknown; cacheable: boolean }> {
  const firstUserMessage = JSON.stringify({
    title: page.title,
    bullets: page.bullets,
    rows: page.rows,
  });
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
      system: extractionSystemPrompt,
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
      const parsed = outputSchema.safeParse(candidate);
      if (parsed.success) {
        restoreFormattedQuotes(page, parsed.data);
        const groundingErrors = validateSourceQuotes(page, parsed.data);
        if (groundingErrors.length === 0) {
          return { output: parsed.data, cacheable: true };
        }
        if (attempt === 1) {
          const filtered = filterGroundedOutput(page, parsed.data);
          if (filtered.specs.length > 0) {
            return { output: filtered, cacheable: true };
          }
        }
        lastValidationErrors = groundingErrors;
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
          content: `The previous response failed schema validation: ${lastValidationErrors.join('; ')}. Return corrected JSON only, matching the required shape exactly.`,
        },
      ];
    }
  }

  console.warn('Extraction model did not return a validated result.', {
    errors: lastValidationErrors,
  });
  return { output: { specs: [], mismatches: [] }, cacheable: false };
}

function restoreFormattedQuotes(
  page: RawProductPage,
  output: z.infer<typeof outputSchema>,
): void {
  const allSourceText = [
    page.title,
    ...page.bullets,
    ...page.rows.flatMap((row) => [
      row.key,
      row.value,
      `${row.key}: ${row.value}`,
    ]),
  ];
  const claimSourceText = [page.title, ...page.bullets];
  for (const spec of output.specs) {
    spec.sourceQuote = restoreQuote(spec.sourceQuote, allSourceText);
  }
  for (const mismatch of output.mismatches) {
    mismatch.claimQuote = restoreQuote(mismatch.claimQuote, claimSourceText);
    mismatch.specQuote = restoreQuote(mismatch.specQuote, allSourceText);
  }
}

function restoreQuote(quote: string, sources: string[]): string {
  if (sources.some((text) => text.includes(quote))) return quote;
  const fold = (character: string) => {
    const code = character.codePointAt(0) ?? 0;
    if (code === 0x200b || code === 0xfeff || code === 0x00ad) return '';
    if (/\s/.test(character)) return ' ';
    if (code < 0x1d400 || code > 0x1d7ff) return character;
    const normalized = character.normalize('NFKC');
    return /^[A-Za-z0-9]$/.test(normalized) ? normalized : character;
  };
  const collapseSpaces = (text: string) => {
    let out = '';
    let prevSpace = false;
    for (const ch of text) {
      const f = fold(ch);
      if (!f) continue;
      if (f === ' ') {
        if (!prevSpace) {
          out += ' ';
          prevSpace = true;
        }
      } else {
        out += f;
        prevSpace = false;
      }
    }
    return out.trim();
  };
  const normalizedQuote = collapseSpaces(quote);
  if (!normalizedQuote) return quote;
  for (const source of sources) {
    let normalized = '';
    const offsets: number[] = [];
    let prevSpace = true;
    for (let index = 0; index < source.length;) {
      const character = String.fromCodePoint(source.codePointAt(index)!);
      const folded = fold(character);
      for (const fCh of folded) {
        if (fCh === ' ') {
          if (!prevSpace) {
            offsets.push(index);
            normalized += ' ';
            prevSpace = true;
          }
        } else {
          offsets.push(index);
          normalized += fCh;
          prevSpace = false;
        }
      }
      index += character.length;
    }
    const start = normalized.indexOf(normalizedQuote);
    if (start < 0) continue;
    const end = start + normalizedQuote.length;
    const restored = source.slice(
      offsets[start],
      offsets[end] ?? source.length,
    );
    if (restored.length <= 160) return restored;
  }
  return quote;
}

function filterGroundedOutput(
  page: RawProductPage,
  output: z.infer<typeof outputSchema>,
): z.infer<typeof outputSchema> {
  const allSourceText = [
    page.title,
    ...page.bullets,
    ...page.rows.flatMap((row) => [
      row.key,
      row.value,
      `${row.key}: ${row.value}`,
    ]),
  ];
  const claimSourceText = [page.title, ...page.bullets];
  return {
    specs: output.specs.filter((spec) =>
      allSourceText.some((text) => text.includes(spec.sourceQuote)),
    ),
    mismatches: output.mismatches.filter(
      (mismatch) =>
        claimSourceText.some((text) => text.includes(mismatch.claimQuote)) &&
        allSourceText.some((text) => text.includes(mismatch.specQuote)),
    ),
  };
}

function validateSourceQuotes(
  page: RawProductPage,
  output: z.infer<typeof outputSchema>,
): string[] {
  const allSourceText = [
    page.title,
    ...page.bullets,
    ...page.rows.flatMap((row) => [
      row.key,
      row.value,
      `${row.key}: ${row.value}`,
    ]),
  ];
  const claimSourceText = [page.title, ...page.bullets];
  const errors: string[] = [];

  output.specs.forEach((spec, index) => {
    if (!allSourceText.some((text) => text.includes(spec.sourceQuote))) {
      errors.push(
        `specs.${index}.sourceQuote: quote is not present in the product page.`,
      );
    }
  });
  output.mismatches.forEach((mismatch, index) => {
    if (!claimSourceText.some((text) => text.includes(mismatch.claimQuote))) {
      errors.push(
        `mismatches.${index}.claimQuote: quote is not present in the product claims.`,
      );
    }
    if (!allSourceText.some((text) => text.includes(mismatch.specQuote))) {
      errors.push(
        `mismatches.${index}.specQuote: quote is not present in the product page.`,
      );
    }
  });
  return errors;
}

export { extractionSystemPrompt, outputSchema as extractionOutputSchema };
