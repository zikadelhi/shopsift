import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMatchHandler } from '../../../backend/supabase/functions/_shared/match-handler';
import {
  matchProducts as generateMatches,
  matchingSystemPrompt,
} from '../../../backend/supabase/functions/_shared/matching';
import { criterionHash } from './hash';
import type { Criterion } from './types';

const criterion: Criterion = {
  id: 'material',
  label: 'Stainless steel',
  attribute: 'material',
  type: 'enum',
  operator: 'contains',
  value: 'stainless steel',
  importance: 'must',
  ticked: true,
};
const pageHash = 'b'.repeat(64);
const productId = 'B012345678';
const productData = {
  productId,
  title: 'Cookware pan',
  bullets: ['Dishwasher safe'],
  specs: [
    {
      key: 'Material',
      value: 'Stainless steel',
      sourceQuote: 'Material: Stainless steel',
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('product matching model validation', () => {
  it('accepts complete criterion results with verbatim evidence', async () => {
    const hash = 'a'.repeat(64);
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        openAiResponse({
          products: [
            {
              productId,
              matches: [
                {
                  criterionHash: hash,
                  status: 'yes',
                  confidence: 0.94,
                  evidence: 'Material: Stainless steel',
                },
              ],
            },
          ],
        }),
      ),
    );

    await expect(
      generateMatches(
        [
          {
            ...productData,
            criteria: [{ hash, criterion }],
          },
        ],
        {
          baseUrl: 'https://llm.example.test/v1',
          apiStyle: 'openai',
          model: 'test-model',
          timeoutMs: 1_000,
          disableThinking: true,
        },
      ),
    ).resolves.toEqual([
      {
        productId,
        matches: {
          [hash]: {
            criterionHash: hash,
            status: 'yes',
            confidence: 0.94,
            evidence: 'Material: Stainless steel',
          },
        },
      },
    ]);
  });

  it('retries once when model evidence is not verbatim', async () => {
    const hash = 'a'.repeat(64);
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        openAiResponse({
          products: [
            {
              productId,
              matches: [
                {
                  criterionHash: hash,
                  status: 'yes',
                  confidence: 0.9,
                  evidence: 'Stainless cookware',
                },
              ],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        openAiResponse({
          products: [
            {
              productId,
              matches: [
                {
                  criterionHash: hash,
                  status: 'yes',
                  confidence: 0.9,
                  evidence: 'Material: Stainless steel',
                },
              ],
            },
          ],
        }),
      );
    vi.stubGlobal('fetch', fetcher);

    await expect(
      generateMatches([{ ...productData, criteria: [{ hash, criterion }] }], {
        baseUrl: 'https://llm.example.test/v1',
        apiStyle: 'openai',
        model: 'test-model',
        timeoutMs: 1_000,
        disableThinking: true,
      }),
    ).resolves.toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('accepts verbatim evidence from a product bullet', async () => {
    const hash = 'd'.repeat(64);
    const dishwasherCriterion: Criterion = {
      id: 'dishwasher',
      label: 'Dishwasher safe',
      attribute: 'dishwasher_safe',
      type: 'boolean',
      operator: '=',
      value: true,
      importance: 'nice',
      ticked: true,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        openAiResponse({
          products: [
            {
              productId,
              matches: [
                {
                  criterionHash: hash,
                  status: 'yes',
                  confidence: 0.9,
                  evidence: 'Dishwasher safe',
                },
              ],
            },
          ],
        }),
      ),
    );

    await expect(
      generateMatches(
        [
          {
            ...productData,
            criteria: [{ hash, criterion: dishwasherCriterion }],
          },
        ],
        {
          baseUrl: 'https://llm.example.test/v1',
          apiStyle: 'openai',
          model: 'test-model',
          timeoutMs: 1_000,
          disableThinking: true,
        },
      ),
    ).resolves.toMatchObject([
      { productId, matches: { [hash]: { evidence: 'Dishwasher safe' } } },
    ]);
  });
});

describe('match endpoint handler', () => {
  it.each(['cached', 'generated'])(
    'does not treat generic %s evidence as proof that a boolean feature is absent',
    async (source) => {
      const motor: Criterion = {
        ...criterion,
        id: 'motor',
        label: 'Dual motor',
        attribute: 'dual_motor',
        type: 'boolean',
        operator: '=',
        value: true,
      };
      const mop: Criterion = {
        ...motor,
        id: 'mop',
        label: 'Mop',
        attribute: 'mop',
      };
      const suction: Criterion = {
        ...motor,
        id: 'suction',
        label: 'At least 8000 Pa',
        attribute: 'suction',
        type: 'number',
        operator: '>=',
        value: 8000,
      };
      const inputs = await Promise.all(
        [motor, mop, suction].map(async (item) => ({
          hash: await criterionHash(item),
          criterion: item,
        })),
      );
      const matches = inputs.map(({ hash }, index) => ({
        criterionHash: hash,
        status: 'no' as const,
        confidence: 0.9,
        evidence: ['a motor', 'No mop included', '4000 Pa'][index],
      }));
      const dependencies = {
        authenticate: vi.fn().mockResolvedValue('install-id'),
        consumeRateLimit: vi.fn().mockResolvedValue(true),
        getProduct: vi.fn().mockResolvedValue({ ...productData, pageHash }),
        getCached: vi
          .fn()
          .mockResolvedValue(
            source === 'cached'
              ? matches.map((match) => ({ ...match, productId, pageHash }))
              : [],
          ),
        match: vi.fn().mockResolvedValue([
          {
            productId,
            matches: Object.fromEntries(
              matches.map((match) => [match.criterionHash, match]),
            ),
          },
        ]),
        save: vi.fn().mockResolvedValue(undefined),
      };
      const handler = createMatchHandler(dependencies);
      const response = await handler(
        new Request('https://api.example.test/functions/v1/match', {
          method: 'POST',
          body: JSON.stringify({
            store: 'amazon.co.uk',
            items: [{ productId, pageHash }],
            criteria: inputs,
          }),
        }),
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.matches[0].matches[inputs[0].hash]).toEqual({
        criterionHash: inputs[0].hash,
        status: 'unknown',
        confidence: 0,
        evidence: null,
      });
      expect(body.matches[0].matches[inputs[1].hash].status).toBe('no');
      expect(body.matches[0].matches[inputs[2].hash].status).toBe('no');
      if (source === 'generated') {
        expect(dependencies.save.mock.calls[0][3][0].status).toBe('unknown');
      }
    },
  );

  it('matches uncached criteria, verifies hashes, and saves evidence', async () => {
    const hash = await criterionHash(criterion);
    const match = {
      criterionHash: hash,
      status: 'yes' as const,
      confidence: 0.94,
      evidence: 'Material: Stainless steel',
    };
    const dependencies = {
      authenticate: vi.fn().mockResolvedValue('install-id'),
      consumeRateLimit: vi.fn().mockResolvedValue(true),
      getProduct: vi.fn().mockResolvedValue({ ...productData, pageHash }),
      getCached: vi.fn().mockResolvedValue([]),
      match: vi
        .fn()
        .mockResolvedValue([{ productId, matches: { [hash]: match } }]),
      save: vi.fn().mockResolvedValue(undefined),
    };
    const handler = createMatchHandler(dependencies);

    const response = await handler(
      new Request('https://api.example.test/functions/v1/match', {
        method: 'POST',
        body: JSON.stringify({
          store: 'amazon.co.uk',
          items: [{ productId, pageHash }],
          criteria: [{ hash, criterion }],
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      matches: [
        {
          productId,
          matches: {
            [hash]: {
              criterionHash: hash,
              status: 'yes',
              confidence: 0.94,
              evidence: 'Material: Stainless steel',
            },
          },
        },
      ],
    });
    expect(dependencies.match).toHaveBeenCalledWith([
      {
        ...productData,
        criteria: [{ hash, criterion }],
      },
    ]);
    expect(dependencies.save).toHaveBeenCalledWith(
      'amazon.co.uk',
      productId,
      pageHash,
      [match],
    );
  });

  it('uses cached matches without calling the model again', async () => {
    const hash = await criterionHash(criterion);
    const match = {
      productId,
      pageHash,
      criterionHash: hash,
      status: 'yes' as const,
      confidence: 0.94,
      evidence: 'Material: Stainless steel',
    };
    const dependencies = {
      authenticate: vi.fn().mockResolvedValue('install-id'),
      consumeRateLimit: vi.fn().mockResolvedValue(true),
      getProduct: vi.fn().mockResolvedValue({ ...productData, pageHash }),
      getCached: vi.fn().mockResolvedValue([match]),
      match: vi.fn(),
      save: vi.fn(),
    };
    const handler = createMatchHandler(dependencies);

    const response = await handler(
      new Request('https://api.example.test/functions/v1/match', {
        method: 'POST',
        body: JSON.stringify({
          store: 'amazon.co.uk',
          items: [{ productId, pageHash }],
          criteria: [{ hash, criterion }],
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      matches: [
        {
          productId,
          matches: {
            [hash]: {
              criterionHash: hash,
              status: 'yes',
              confidence: 0.94,
              evidence: 'Material: Stainless steel',
            },
          },
        },
      ],
    });
    expect(dependencies.match).not.toHaveBeenCalled();
    expect(dependencies.save).not.toHaveBeenCalled();
  });

  it('returns unknown without calling the model for stale or missing specs', async () => {
    const hash = await criterionHash(criterion);
    const dependencies = {
      authenticate: vi.fn().mockResolvedValue('install-id'),
      consumeRateLimit: vi.fn().mockResolvedValue(true),
      getProduct: vi.fn().mockResolvedValue({
        ...productData,
        pageHash: 'c'.repeat(64),
      }),
      getCached: vi.fn().mockResolvedValue([]),
      match: vi.fn(),
      save: vi.fn(),
    };
    const handler = createMatchHandler(dependencies);

    const response = await handler(
      new Request('https://api.example.test/functions/v1/match', {
        method: 'POST',
        body: JSON.stringify({
          store: 'amazon.co.uk',
          items: [{ productId, pageHash }],
          criteria: [{ hash, criterion }],
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      matches: [
        {
          productId,
          matches: {
            [hash]: {
              criterionHash: hash,
              status: 'unknown',
              confidence: 0,
              evidence: null,
            },
          },
        },
      ],
    });
    expect(dependencies.match).not.toHaveBeenCalled();
  });

  it('rejects a client-supplied criterion hash that does not match the criterion', async () => {
    const dependencies = {
      authenticate: vi.fn().mockResolvedValue('install-id'),
      consumeRateLimit: vi.fn().mockResolvedValue(true),
      getProduct: vi.fn(),
      getCached: vi.fn(),
      match: vi.fn(),
      save: vi.fn(),
    };
    const handler = createMatchHandler(dependencies);

    const response = await handler(
      new Request('https://api.example.test/functions/v1/match', {
        method: 'POST',
        body: JSON.stringify({
          store: 'amazon.co.uk',
          items: [{ productId, pageHash }],
          criteria: [{ hash: 'a'.repeat(64), criterion }],
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(dependencies.getProduct).not.toHaveBeenCalled();
  });

  it('enforces the configured local product batch limit', async () => {
    const hash = await criterionHash(criterion);
    const dependencies = {
      maxItems: 1,
      authenticate: vi.fn(),
      consumeRateLimit: vi.fn(),
      getProduct: vi.fn(),
      getCached: vi.fn(),
      match: vi.fn(),
      save: vi.fn(),
    };
    const handler = createMatchHandler(dependencies);

    const response = await handler(
      new Request('https://api.example.test/functions/v1/match', {
        method: 'POST',
        body: JSON.stringify({
          store: 'amazon.co.uk',
          items: [
            { productId, pageHash },
            { productId: 'B098765432', pageHash },
          ],
          criteria: [{ hash, criterion }],
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(dependencies.authenticate).not.toHaveBeenCalled();
  });
});

describe('matching system prompt', () => {
  it('includes German language awareness for amazon.de listings', () => {
    expect(matchingSystemPrompt).toContain('Amazon.de');
    expect(matchingSystemPrompt).toContain('Ja');
    expect(matchingSystemPrompt).toContain('Nein');
    expect(matchingSystemPrompt).toContain('Zentimeter');
    expect(matchingSystemPrompt).toContain('Induktionsgeeignet');
    expect(matchingSystemPrompt).toContain('Spülmaschinenfest');
    expect(matchingSystemPrompt).toContain('Ofenfeste Temperatur');
    expect(matchingSystemPrompt).toContain('Geeignet für');
    expect(matchingSystemPrompt).toContain('Nicht geeignet für');
    expect(matchingSystemPrompt).toContain('Beschichtung');
  });
});

function openAiResponse(content: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: JSON.stringify(content),
          },
        },
      ],
    }),
    { status: 200 },
  );
}
