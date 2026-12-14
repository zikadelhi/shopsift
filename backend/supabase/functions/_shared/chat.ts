import { z } from 'npm:zod';
import {
  complete,
  stripThinkingBlocks,
  type CompleteRequest,
  type LlmMessage,
  type NeutralTool,
} from './llm.ts';
import { criterionSchema } from './schemas.ts';

export const chatSystemPrompt = `You are ShopSift, a neutral shopping advisor shown in a side panel next to an online store.
Your job is to help the shopper work out which criteria matter for what they want to buy, then turn those criteria into a checklist that can score listings.

Context:

- Product type: {{productType}}
- Current criteria: {{criteria_json}}
- The store and currency are not provided. Do not guess a currency; if discussing price, say prices vary and avoid precise amounts unless the shopper supplied a currency or budget.

Rules:

1. Identify the product type first. If it is unclear, ask the shopper.
2. Ask at most 3 short questions in total before proposing criteria. Combine related questions.
3. Briefly explain which criteria matter most and how they typically affect price. Say prices vary.
4. Once ready, propose 4-7 criteria only by calling update_criteria; never put the checklist in prose. If you are still asking a question, do not provide criteria yet. Mark at most 3 as "must"; if more than 3 matter, mark the three most important as "must" and the rest "nice".
5. Set type only to boolean, number, enum, or text. Put comparison operators only in operator.
6. Every criterion must be checkable from a listing's title, bullet points, or specification table. Do not propose criteria that need reviews or long-term use.
7. When the shopper changes their mind, call update_criteria with the full updated list. Keep ids of unchanged criteria.
8. Never name a specific product or brand as "the best". Never favour sponsored listings.
9. For safety-critical products (child car seats, helmets, electrical heaters), include a relevant certification criterion and remind the shopper to verify it.
10. Keep replies under 120 words unless the shopper asks for more detail.`;

const proposedCriterionSchema = z
  .object({
    id: z.string().min(1).max(100),
    label: z.string().trim().min(1).max(60),
    attribute: z.string().trim().min(1).max(100),
    type: z.enum(['boolean', 'number', 'enum', 'text']),
    operator: z.enum(['=', '!=', '>=', '<=', 'in', 'contains', 'not_contains']),
    value: z.union([
      z.string(),
      z.number().finite(),
      z.boolean(),
      z.array(z.string()),
    ]),
    unit: z
      .string()
      .trim()
      .max(40)
      .optional()
      .transform((unit) => unit || undefined),
    importance: z.enum(['must', 'nice']),
  })
  .strict()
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
        message: 'Criterion value must match its type.',
        path: ['value'],
      });
    }
  });

const updateCriteriaInputSchema = z
  .object({
    productType: z.string().trim().min(1).max(80),
    criteria: z.array(proposedCriterionSchema).max(10),
  })
  .strict();

export const updateCriteriaTool: NeutralTool = {
  name: 'update_criteria',
  description: "Replace the shopper's criteria list with this full list.",
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['productType', 'criteria'],
    properties: {
      productType: {
        type: 'string',
        description: 'Lowercase product type, e.g. tv or frying pan.',
      },
      criteria: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'id',
            'label',
            'attribute',
            'type',
            'operator',
            'value',
            'importance',
          ],
          properties: {
            id: { type: 'string' },
            label: { type: 'string', maxLength: 60 },
            attribute: { type: 'string' },
            type: {
              type: 'string',
              enum: ['boolean', 'number', 'enum', 'text'],
              description:
                'Data type of value only: boolean, number, enum, or text.',
            },
            operator: {
              type: 'string',
              enum: ['=', '!=', '>=', '<=', 'in', 'contains', 'not_contains'],
              description:
                'Comparison operator. Put operators only in this field.',
            },
            value: {
              anyOf: [
                { type: 'string' },
                { type: 'number' },
                { type: 'boolean' },
                { type: 'array', items: { type: 'string' } },
              ],
            },
            unit: { type: 'string' },
            importance: { enum: ['must', 'nice'] },
          },
        },
      },
    },
  },
};

export interface ChatInput {
  productType?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  criteria: Array<z.infer<typeof criterionSchema>>;
}

export interface ChatConfig {
  style: CompleteRequest['style'];
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs: number;
  disableThinking?: boolean;
}

export interface ChatResult {
  reply: string;
  criteria: Array<z.infer<typeof criterionSchema>>;
  productType: string | null;
}

type Complete = typeof complete;

export async function generateChatTurn(
  input: ChatInput,
  config: ChatConfig,
  promptTemplate: string,
  completeRequest: Complete = complete,
): Promise<ChatResult> {
  const system = promptTemplate
    .replaceAll('{{productType}}', input.productType ?? 'not yet identified')
    .replace('{{criteria_json}}', JSON.stringify(input.criteria));
  let messages: LlmMessage[] = input.messages;
  const deadline = Date.now() + config.timeoutMs;
  let validationError = 'The model did not return a response.';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;

    const completion = await completeRequest({
      style: config.style,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: config.model,
      system,
      messages,
      temperature: 0.4,
      disableThinking: config.disableThinking,
      tools: [updateCriteriaTool],
      timeoutMs: remainingMs,
    });

    const proposalCalls = completion.toolCalls.filter(
      (call) => call.name === updateCriteriaTool.name,
    );
    const unknownCalls = completion.toolCalls.filter(
      (call) => call.name !== updateCriteriaTool.name,
    );
    const reply = stripThinkingBlocks(completion.text);

    if (unknownCalls.length === 0 && proposalCalls.length === 0 && reply) {
      return {
        reply,
        criteria: input.criteria,
        productType: normalizeProductType(input.productType),
      };
    }

    if (unknownCalls.length === 0 && proposalCalls.length === 1) {
      const proposal = updateCriteriaInputSchema.safeParse(
        proposalCalls[0].input,
      );
      if (proposal.success) {
        const criteria = mergeTickState(proposal.data.criteria, input.criteria);
        const parsedCriteria = z.array(criterionSchema).safeParse(criteria);
        if (parsedCriteria.success) {
          return {
            reply:
              reply || 'I updated your checklist. You can adjust it below.',
            criteria: parsedCriteria.data,
            productType: proposal.data.productType.toLowerCase(),
          };
        }
      }
      validationError = proposal.success
        ? 'The proposed criteria did not match the criteria contract.'
        : proposal.error.issues
            .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
            .join('; ');
    } else {
      validationError =
        proposalCalls.length > 1 || unknownCalls.length > 0
          ? 'Return exactly one update_criteria tool call and no other tools.'
          : 'Return a non-empty reply or call update_criteria.';
    }

    if (attempt === 0) {
      messages = [
        ...messages,
        {
          role: 'assistant',
          content: reply || 'The previous response was not a valid proposal.',
        },
        {
          role: 'user',
          content: `Correct the previous response. ${validationError}`,
        },
      ];
    }
  }

  console.warn('Chat model did not return a validated result.', {
    validationError,
  });
  return {
    reply: 'I could not safely update the checklist. Please try rephrasing.',
    criteria: input.criteria,
    productType: normalizeProductType(input.productType),
  };
}

function mergeTickState(
  proposed: z.infer<typeof updateCriteriaInputSchema>['criteria'],
  current: Array<z.infer<typeof criterionSchema>>,
): Array<z.infer<typeof criterionSchema>> {
  const currentById = new Map(
    current.map((criterion) => [criterion.id, criterion]),
  );
  const usedIds = new Set<string>();
  let mustCount = 0;

  return proposed.map((criterion) => {
    let id = criterion.id;
    if (usedIds.has(id)) {
      do {
        id = crypto.randomUUID();
      } while (usedIds.has(id) || currentById.has(id));
    }
    usedIds.add(id);

    const { unit, ...normalizedCriterion } = criterion;
    const importance =
      criterion.importance === 'must' && mustCount >= 3
        ? 'nice'
        : criterion.importance;
    if (importance === 'must') mustCount += 1;
    return {
      ...normalizedCriterion,
      ...(unit ? { unit } : {}),
      importance,
      id,
      ticked: currentById.get(id)?.ticked ?? true,
    };
  });
}

function normalizeProductType(value: string | undefined): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized || null;
}
