import { describe, expect, it, vi } from 'vitest';
import {
  createChatHandler,
  type ChatDependencies,
} from '../../../backend/supabase/functions/_shared/chat-handler';
import type { Criterion } from './types';

const criterion: Criterion = {
  id: 'induction',
  label: 'Induction compatible',
  attribute: 'induction_compatible',
  type: 'boolean',
  operator: '=',
  value: true,
  importance: 'must',
  ticked: true,
};

function request() {
  return new Request('https://shopsift.test/functions/v1/chat', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-install-id': '00000000-0000-4000-8000-000000000001',
      'x-install-token': 'a'.repeat(64),
    },
    body: JSON.stringify({
      chatId: '10000000-0000-4000-8000-000000000001',
      productType: 'frying pan',
      messages: [
        {
          role: 'user',
          content: 'I need a pan. Contact me at person@example.com.',
          at: '2026-01-01T00:00:00.000Z',
        },
      ],
      criteria: [criterion],
    }),
  });
}

function makeDependencies(
  overrides: Partial<ChatDependencies> = {},
): ChatDependencies {
  return {
    authenticate: vi
      .fn()
      .mockResolvedValue({ installId: '00000000-0000-4000-8000-000000000001' }),
    consumeQuota: vi.fn().mockResolvedValue({
      allowed: true,
      used: 1,
      limit: 30,
      isNew: true,
      consentChat: false,
    }),
    generate: vi.fn().mockResolvedValue({
      reply: 'Induction compatibility is useful.',
      criteria: [criterion],
      productType: 'frying pan',
    }),
    saveTranscript: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('backend chat handler', () => {
  it('rejects invalid credentials before metering or model access', async () => {
    const dependencies = makeDependencies({
      authenticate: vi.fn().mockResolvedValue(null),
    });

    const response = await createChatHandler(dependencies)(request());

    expect(response.status).toBe(401);
    expect(dependencies.consumeQuota).not.toHaveBeenCalled();
    expect(dependencies.generate).not.toHaveBeenCalled();
  });

  it('returns a quota-aware 402 without calling the model', async () => {
    const dependencies = makeDependencies({
      consumeQuota: vi.fn().mockResolvedValue({
        allowed: false,
        used: 30,
        limit: 30,
        isNew: true,
        consentChat: false,
      }),
    });

    const response = await createChatHandler(dependencies)(request());

    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({
      error: 'Monthly chat allowance reached',
      quota: { used: 30, limit: 30 },
    });
    expect(dependencies.generate).not.toHaveBeenCalled();
  });

  it('stores only consented transcripts and strips personal details', async () => {
    const dependencies = makeDependencies({
      consumeQuota: vi.fn().mockResolvedValue({
        allowed: true,
        used: 1,
        limit: 30,
        isNew: true,
        consentChat: true,
      }),
    });

    const response = await createChatHandler(dependencies)(request());

    expect(response.status).toBe(200);
    expect(dependencies.saveTranscript).toHaveBeenCalledOnce();
    const savedMessages = vi.mocked(dependencies.saveTranscript).mock
      .calls[0][3];
    expect(savedMessages[0].content).toContain('[removed]');
    expect(savedMessages[0].content).not.toContain('person@example.com');
    expect(savedMessages.at(-1)?.role).toBe('assistant');
  });

  it('clears stored transcripts when chat consent is off', async () => {
    const dependencies = makeDependencies();

    const response = await createChatHandler(dependencies)(request());

    expect(response.status).toBe(200);
    expect(dependencies.saveTranscript).toHaveBeenCalledOnce();
    expect(vi.mocked(dependencies.saveTranscript).mock.calls[0][3]).toEqual([]);
    expect(vi.mocked(dependencies.saveTranscript).mock.calls[0][2]).toBeNull();
  });
});
