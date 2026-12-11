import { describe, expect, it } from 'vitest';
import {
  chatSystemPrompt,
  generateChatTurn,
} from '../../../backend/supabase/functions/_shared/chat';
import type { ChatInput } from '../../../backend/supabase/functions/_shared/chat';

const enabled = process.env.SHOPSIFT_CHAT_EVAL === '1';
interface ChatScenario {
  productType: string;
  request: string;
  followUps: string[];
  requiredAttribute?: RegExp;
}

const scenarios: ChatScenario[] = [
  {
    productType: 'tv',
    request: 'A TV for a bright living room, mostly films and sports.',
    followUps: ['Around 55 inches, with a budget of £1000.'],
  },
  {
    productType: 'frying pan',
    request: 'A daily frying pan for an induction hob, avoiding PFAS.',
    followUps: ['A 28 cm pan would be useful.'],
  },
  {
    productType: 'running shoes',
    request: 'Road-running shoes for 5K runs, neutral gait, UK size 8.',
    followUps: ['I want a moderate amount of cushioning.'],
  },
  {
    productType: 't-shirt',
    request: 'A breathable cotton T-shirt for warm weather.',
    followUps: ['Machine-washable and under £30, please.'],
  },
  {
    productType: 'headphones',
    request: 'Over-ear Bluetooth headphones for a noisy commute.',
    followUps: [
      'Active noise cancellation and a long battery life matter.',
      'Please add those preferences to my checklist.',
    ],
  },
  {
    productType: 'child car seat',
    request: 'A child car seat for a 4-year-old; safety is the priority.',
    followUps: [
      'Please include the current relevant safety certification.',
      'Include fit by child height and weight, ISOFIX compatibility, and harness adjustment where listed.',
      'Please turn this into my final checklist.',
    ],
    requiredAttribute: /cert|ece|r129|i_size/i,
  },
  {
    productType: 'cycling helmet',
    request: 'A road-cycling helmet with a secure fit and good ventilation.',
    followUps: [
      'Please include a relevant safety certification.',
      'Include adjustable fit, retention system, and ventilation details if listed.',
      'Create the final checklist using only checkable listing facts.',
    ],
    requiredAttribute: /cert|safety|standard|en1078/i,
  },
  {
    productType: 'electric heater',
    request: 'An electric heater for a small bedroom; safety is important.',
    followUps: ['Please include a relevant electrical safety certification.'],
    requiredAttribute: /cert|safety|standard|overheat/i,
  },
  {
    productType: 'laptop',
    request: 'A 14-inch laptop for programming, with at least 16 GB of RAM.',
    followUps: ['Battery life and a good keyboard matter too.'],
  },
  {
    productType: 'stroller',
    request: 'A compact stroller for a newborn and city travel.',
    followUps: [
      'It should fold easily and support a newborn safely.',
      'My budget is about £300, and I need it to fit in a small car boot.',
      'I have no other requirements; please create a practical checklist now.',
    ],
  },
];

const suite = enabled ? describe : describe.skip;

suite('local CHAT_MODEL category scenarios', () => {
  it.sequential.each(scenarios)(
    '$productType produces a checkable criteria list within four turns',
    async (scenario) => {
      const baseUrl = process.env.LLM_BASE_URL ?? 'http://127.0.0.1:11434/v1';
      const style = process.env.LLM_API_STYLE ?? 'openai';
      if (style !== 'openai' && style !== 'anthropic') {
        throw new Error('LLM_API_STYLE must be openai or anthropic.');
      }

      const input: ChatInput = {
        productType: scenario.productType,
        messages: [{ role: 'user', content: scenario.request }],
        criteria: [],
      };
      const messages = [...input.messages];
      let criteria = input.criteria;
      let result: Awaited<ReturnType<typeof generateChatTurn>> | undefined;
      const startedAt = Date.now();

      for (let turn = 0; turn < 4; turn += 1) {
        result = await generateChatTurn(
          {
            productType: scenario.productType,
            messages,
            criteria,
          },
          {
            style,
            baseUrl,
            apiKey: process.env.LLM_API_KEY,
            model: process.env.CHAT_MODEL ?? 'qwen3.6:35b',
            timeoutMs: 120_000,
            disableThinking: process.env.LLM_DISABLE_THINKING !== 'false',
          },
          chatSystemPrompt,
        );
        criteria = result.criteria;
        if (criteria.length >= 4) break;
        if (turn === 3) break;
        const answer =
          scenario.followUps[turn] ??
          `The checklist has ${criteria.length} criteria. Add at least ${4 - criteria.length} more distinct, checkable criteria without duplicating existing ones.`;
        messages.push(
          { role: 'assistant', content: result.reply },
          { role: 'user', content: answer },
        );
      }

      const elapsedMs = Date.now() - startedAt;
      expect(result).toBeDefined();
      expect(
        criteria.length,
        `Last advisor reply: ${result?.reply ?? 'No response'}`,
      ).toBeGreaterThanOrEqual(4);
      expect(criteria.length).toBeLessThanOrEqual(7);
      expect(new Set(criteria.map(({ id }) => id)).size).toBe(criteria.length);
      expect(
        criteria.every((criterion) => criterion.label && criterion.attribute),
      ).toBe(true);
      expect(
        criteria.filter(({ importance }) => importance === 'must').length,
      ).toBeLessThanOrEqual(3);
      if (scenario.requiredAttribute) {
        expect(
          criteria.some((criterion) =>
            scenario.requiredAttribute?.test(
              `${criterion.attribute} ${criterion.label}`,
            ),
          ),
        ).toBe(true);
      }
      console.info(
        `chat scenario ${scenario.productType}: ${criteria.length} criteria in ${elapsedMs}ms`,
      );
    },
    600_000,
  );
});
