import { describe, expect, it, vi } from 'vitest';
import { extractProductPage } from '../../../backend/supabase/functions/_shared/extraction';
import type { RawProductPage } from './types';

const page: RawProductPage = {
  productId: 'B0TEST1234',
  store: 'amazon.co.uk',
  title: 'Example television',
  bullets: ['4K resolution'],
  rows: [{ key: 'Screen size', value: '55 inches' }],
  pageHash: 'a'.repeat(64),
};

const config = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  apiStyle: 'openai' as const,
  model: 'qwen3.6:35b',
  timeoutMs: 1_000,
  disableThinking: true,
};

describe('product extraction model adapter', () => {
  it('restores styled text to an exact source quote without accepting changed facts', async () => {
    const styledPage = { ...page, bullets: ['𝐏𝐨𝐰𝐞𝐫: 𝟖𝟎𝟎𝟎Pa'] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      completionResponse(
        JSON.stringify({
          specs: [
            { key: 'Power', value: '8000', sourceQuote: 'Power: 8000Pa' },
          ],
          mismatches: [],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);
    try {
      const result = await extractProductPage(styledPage, config);
      expect(result.cacheable).toBe(true);
      expect(result.output).toMatchObject({
        specs: [{ sourceQuote: '𝐏𝐨𝐰𝐞𝐫: 𝟖𝟎𝟎𝟎Pa' }],
      });
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('still rejects a different numeric value in a styled quote', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () =>
      completionResponse(
        JSON.stringify({
          specs: [
            { key: 'Power', value: '9000', sourceQuote: 'Power: 9000Pa' },
          ],
          mismatches: [],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetcher);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await extractProductPage(
        { ...page, bullets: ['𝐏𝐨𝐰𝐞𝐫: 𝟖𝟎𝟎𝟎Pa'] },
        config,
      );
      expect(result.cacheable).toBe(false);
    } finally {
      warning.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('retries once after an ungrounded quote and accepts grounded JSON', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        completionResponse(
          JSON.stringify({
            specs: [
              {
                key: 'Screen size',
                value: '55',
                unit: 'inches',
                sourceQuote: 'Made-up 55-inch screen',
              },
            ],
            mismatches: [],
          }),
        ),
      )
      .mockResolvedValueOnce(
        completionResponse(
          JSON.stringify({
            specs: [
              {
                key: 'Screen size',
                value: '55',
                unit: 'inches',
                sourceQuote: 'Screen size: 55 inches',
              },
            ],
            mismatches: [],
          }),
        ),
      );
    vi.stubGlobal('fetch', fetcher);

    try {
      const result = await extractProductPage(page, config);
      expect(result.cacheable).toBe(true);
      expect(result.output).toMatchObject({
        specs: [{ key: 'Screen size', value: '55', unit: 'inches' }],
        mismatches: [],
      });
      expect(fetcher).toHaveBeenCalledTimes(2);
      const retryBody = JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body));
      expect(retryBody.messages).toHaveLength(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('restores whitespace-normalized quotes and keeps valid specs when only one spec is ungrounded on retry', async () => {
    const spacedPage = {
      ...page,
      bullets: ['16\u00a0GB  DDR5 RAM'],
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        completionResponse(
          JSON.stringify({
            specs: [
              { key: 'RAM', value: '16 GB', sourceQuote: '16 GB DDR5 RAM' },
              { key: 'Bad', value: 'X', sourceQuote: 'Invented spec' },
            ],
            mismatches: [],
          }),
        ),
      )
      .mockResolvedValueOnce(
        completionResponse(
          JSON.stringify({
            specs: [
              { key: 'RAM', value: '16 GB', sourceQuote: '16 GB DDR5 RAM' },
              { key: 'Bad', value: 'X', sourceQuote: 'Still invented' },
            ],
            mismatches: [],
          }),
        ),
      );
    vi.stubGlobal('fetch', fetcher);

    try {
      const result = await extractProductPage(spacedPage, config);
      expect(result.cacheable).toBe(true);
      expect(result.output).toEqual({
        specs: [
          {
            key: 'RAM',
            value: '16 GB',
            sourceQuote: '16\u00a0GB  DDR5 RAM',
          },
        ],
        mismatches: [],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns an uncached empty fallback after the single retry also fails', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        completionResponse('{"unexpected":true}'),
      );
    vi.stubGlobal('fetch', fetcher);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const result = await extractProductPage(page, config);
      expect(result).toEqual({
        output: { specs: [], mismatches: [] },
        cacheable: false,
      });
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(warning).toHaveBeenCalledOnce();
    } finally {
      warning.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

function completionResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      message: { role: 'assistant', content },
      done: true,
    }),
    { status: 200 },
  );
}
