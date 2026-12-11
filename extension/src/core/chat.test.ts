import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  chatSystemPrompt,
  generateChatTurn,
  updateCriteriaTool,
} from '../../../backend/supabase/functions/_shared/chat';
import {
  toAnthropicTools,
  toOpenAiTools,
  type CompleteRequest,
} from '../../../backend/supabase/functions/_shared/llm';
import type { Criterion } from './types';

const currentCriterion: Criterion = {
  id: 'brightness',
  label: 'At least 1000 nits',
  attribute: 'peak_brightness',
  type: 'number',
  operator: '>=',
  value: 1000,
  unit: 'nits',
  importance: 'must',
  ticked: false,
};

const input = {
  productType: 'tv',
  messages: [{ role: 'user' as const, content: 'A TV for a bright room' }],
  criteria: [currentCriterion],
};

const config = {
  style: 'openai' as const,
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: 'test-model',
  timeoutMs: 1_000,
  disableThinking: true,
};

function completion(text: string, inputValue?: unknown) {
  return {
    text,
    toolCalls:
      inputValue === undefined
        ? []
        : [{ name: 'update_criteria', input: inputValue }],
  };
}

describe('chat criteria generation', () => {
  it('keeps the deployable system prompt synchronized with its Markdown source', async () => {
    const markdownPrompt = await readFile(
      resolve(
        process.cwd(),
        '../backend/supabase/functions/_shared/prompts/chat.v1.md',
      ),
      'utf8',
    );

    expect(chatSystemPrompt).toBe(markdownPrompt.trimEnd());
  });

  it('converts the update_criteria tool to both supported API styles', () => {
    expect(toOpenAiTools([updateCriteriaTool])[0]).toMatchObject({
      type: 'function',
      function: {
        name: 'update_criteria',
        parameters: updateCriteriaTool.schema,
      },
    });
    expect(toAnthropicTools([updateCriteriaTool])[0]).toMatchObject({
      name: 'update_criteria',
      input_schema: updateCriteriaTool.schema,
    });
  });

  it('preserves tick state for existing ids and defaults new criteria to ticked', async () => {
    const model = vi.fn(async (request: CompleteRequest) => {
      expect(request.temperature).toBe(0.4);
      expect(request.disableThinking).toBe(true);
      return completion('These are useful starting points.', {
        productType: 'TV',
        criteria: [
          {
            id: 'brightness',
            label: 'Peak brightness of at least 1000 nits',
            attribute: 'peak_brightness',
            type: 'number',
            operator: '>=',
            value: 1000,
            unit: 'nits',
            importance: 'must',
          },
          {
            id: 'refresh-rate',
            label: 'At least 120 Hz',
            attribute: 'refresh_rate',
            type: 'number',
            operator: '>=',
            value: 120,
            unit: 'Hz',
            importance: 'nice',
          },
        ],
      });
    });

    const result = await generateChatTurn(
      input,
      config,
      'Product: {{productType}}. Criteria: {{criteria_json}}',
      model,
    );

    expect(result.productType).toBe('tv');
    expect(result.criteria).toHaveLength(2);
    expect(result.criteria[0].ticked).toBe(false);
    expect(result.criteria[1].ticked).toBe(true);
    expect(model).toHaveBeenCalledOnce();
    expect(model.mock.calls[0][0].tools).toEqual([updateCriteriaTool]);
  });

  it('keeps the existing checklist when the model asks a question', async () => {
    const result = await generateChatTurn(
      input,
      config,
      'Product: {{productType}}. Criteria: {{criteria_json}}',
      async () => completion('What is your budget?'),
    );

    expect(result).toEqual({
      reply: 'What is your budget?',
      criteria: [currentCriterion],
      productType: 'tv',
    });
  });

  it('treats a blank optional unit as omitted', async () => {
    const result = await generateChatTurn(
      { ...input, criteria: [] },
      config,
      'Product: {{productType}}. Criteria: {{criteria_json}}',
      async () =>
        completion('', {
          productType: 'tv',
          criteria: [
            {
              id: 'screen-size',
              label: 'Screen size',
              attribute: 'screen_size',
              type: 'number',
              operator: '>=',
              value: 55,
              unit: '',
              importance: 'nice',
            },
          ],
        }),
    );

    expect(result.criteria).toMatchObject([
      { id: 'screen-size', value: 55, ticked: true },
    ]);
    expect(result.criteria[0]).not.toHaveProperty('unit');
  });

  it('retries invalid tool input and falls back without changing criteria', async () => {
    const model = vi
      .fn()
      .mockResolvedValueOnce(
        completion('', {
          productType: 'tv',
          criteria: [
            {
              id: 'brightness',
              label: 'Brightness',
              attribute: 'peak_brightness',
              type: 'number',
              operator: '>=',
              value: 'very bright',
              importance: 'must',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(completion('I could not validate the list.'));

    const result = await generateChatTurn(
      input,
      config,
      'Product: {{productType}}. Criteria: {{criteria_json}}',
      model,
    );

    expect(model).toHaveBeenCalledTimes(2);
    expect(result.criteria).toEqual([currentCriterion]);
    expect(result.reply).toBe('I could not validate the list.');
  });

  it('keeps at most three proposed criteria as must-have', async () => {
    const tooManyMust = Array.from({ length: 4 }, (_, index) => ({
      id: `criterion-${index}`,
      label: `Criterion ${index}`,
      attribute: `attribute_${index}`,
      type: 'boolean',
      operator: '=',
      value: true,
      importance: 'must',
    }));
    const model = vi.fn(async () =>
      completion('', { productType: 'tv', criteria: tooManyMust }),
    );

    const result = await generateChatTurn(
      input,
      config,
      'Product: {{productType}}. Criteria: {{criteria_json}}',
      model,
    );

    expect(model).toHaveBeenCalledOnce();
    expect(result.criteria.map(({ importance }) => importance)).toEqual([
      'must',
      'must',
      'must',
      'nice',
    ]);
  });
});
