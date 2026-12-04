import { describe, expect, it } from 'vitest';
import {
  createCriteriaSet,
  latestChatForProductType,
  mergeCriteriaTickState,
  precomputeCriterionHashes,
  remainingChatQuota,
  saveChat,
  type StoredChats,
} from './advisor';
import type { ChatMessage, Criterion } from './types';

const criterion: Criterion = {
  id: 'induction',
  label: 'Induction compatible',
  attribute: 'induction_compatible',
  type: 'boolean',
  operator: '=',
  value: true,
  importance: 'must',
  ticked: false,
};

const now = '2026-01-15T12:00:00.000Z';

describe('advisor state helpers', () => {
  it('preserves saved tick state and defaults new criteria to ticked', () => {
    const merged = mergeCriteriaTickState(
      [
        criterion,
        { ...criterion, id: 'oven-safe', label: 'Oven safe', ticked: false },
      ],
      [criterion],
    );

    expect(merged.map(({ ticked }) => ticked)).toEqual([false, true]);
  });

  it('precomputes hashes asynchronously without coupling them to tick state', async () => {
    const hashes = await precomputeCriterionHashes([criterion]);

    expect(hashes.induction).toMatch(/^[a-f0-9]{64}$/);
    expect(
      await precomputeCriterionHashes([{ ...criterion, ticked: true }]),
    ).toEqual(hashes);
  });

  it('increments criteria set versions on each mutation', () => {
    const initial = createCriteriaSet('frying pan', [criterion]);
    const changed = createCriteriaSet('frying pan', [], initial);

    expect(initial.version).toBe(0);
    expect(changed.version).toBe(1);
    expect(changed.id).toBe(initial.id);
  });

  it('keeps only the latest 20 chats and finds the most recent matching type', () => {
    let chats: StoredChats = {};
    for (let index = 0; index < 21; index += 1) {
      const message: ChatMessage = {
        role: 'user',
        content: `message ${index}`,
        at: new Date(Date.parse(now) + index * 1_000).toISOString(),
      };
      chats = saveChat(chats, `chat-${index}`, 'tv', [message]);
    }

    expect(Object.keys(chats)).toHaveLength(20);
    expect(chats['chat-0']).toBeUndefined();
    expect(latestChatForProductType(chats, 'tv')?.[0]).toBe('chat-20');
    expect(latestChatForProductType(chats, 'frying pan')).toBeNull();
  });

  it('treats a quota snapshot from a previous UTC month as stale', () => {
    expect(
      remainingChatQuota(
        { used: 30, limit: 30, at: '2025-12-31T23:59:59.000Z' },
        new Date('2026-01-01T00:00:01.000Z'),
      ),
    ).toBeNull();
    expect(
      remainingChatQuota(
        { used: 12, limit: 30, at: '2026-01-01T00:00:00.000Z' },
        new Date('2026-01-15T00:00:00.000Z'),
      ),
    ).toBe(18);
  });
});
