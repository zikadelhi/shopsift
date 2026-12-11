import { z } from 'zod';
import { criterionHash } from './hash';
import type { ChatMessage, CriteriaSet, Criterion } from './types';

const criterionSchema = z
  .object({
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
  })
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

const chatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4_000),
  at: z.string().datetime({ offset: true }),
});

const criteriaSetSchema = z.object({
  id: z.string().min(1),
  productType: z.string(),
  criteria: z.array(criterionSchema).max(10),
  version: z.number().int().nonnegative(),
  updatedAt: z.string().datetime({ offset: true }),
});

const storedChatSchema = z.object({
  productType: z.string(),
  messages: z.array(chatMessageSchema).max(200),
});

export const advisorStorageSchemas = {
  criteriaByType: z.record(criteriaSetSchema),
  chats: z.record(storedChatSchema),
  quota: z
    .object({
      used: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
      at: z.string().datetime({ offset: true }),
    })
    .nullable(),
};

export type StoredChat = z.infer<typeof storedChatSchema>;
export type StoredChats = Record<string, StoredChat>;

export function createCriteriaSet(
  productType: string,
  criteria: Criterion[],
  previous?: CriteriaSet,
): CriteriaSet {
  return {
    id: previous?.id ?? crypto.randomUUID(),
    productType,
    criteria,
    version: previous ? previous.version + 1 : 0,
    updatedAt: new Date().toISOString(),
  };
}

export function mergeCriteriaTickState(
  proposed: Criterion[],
  saved: Criterion[],
): Criterion[] {
  const savedById = new Map(
    saved.map((criterion) => [criterion.id, criterion]),
  );
  const usedIds = new Set<string>();

  return proposed.map((criterion) => {
    let id = criterion.id;
    if (usedIds.has(id)) {
      do {
        id = crypto.randomUUID();
      } while (usedIds.has(id) || savedById.has(id));
    }
    usedIds.add(id);
    return {
      ...criterion,
      id,
      ticked: savedById.get(id)?.ticked ?? true,
    };
  });
}

export async function precomputeCriterionHashes(
  criteria: Criterion[],
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    criteria.map(
      async (criterion) =>
        [criterion.id, await criterionHash(criterion)] as const,
    ),
  );
  return Object.fromEntries(entries);
}

export function saveChat(
  chats: StoredChats,
  chatId: string,
  productType: string,
  messages: ChatMessage[],
): StoredChats {
  const updated: StoredChats = {
    ...chats,
    [chatId]: { productType, messages },
  };
  const newestFirst = Object.entries(updated).sort(
    ([, left], [, right]) => latestMessageTime(right) - latestMessageTime(left),
  );
  return Object.fromEntries(newestFirst.slice(0, 20));
}

export function latestChatForProductType(
  chats: StoredChats,
  productType: string,
): [string, StoredChat] | null {
  return (
    Object.entries(chats)
      .filter(([, chat]) => chat.productType === productType)
      .sort(
        ([, left], [, right]) =>
          latestMessageTime(right) - latestMessageTime(left),
      )[0] ?? null
  );
}

export function remainingChatQuota(
  quota: { used: number; limit: number; at: string } | null,
  now = new Date(),
): number | null {
  if (!quota) return null;
  const recordedAt = new Date(quota.at);
  if (
    recordedAt.getUTCFullYear() !== now.getUTCFullYear() ||
    recordedAt.getUTCMonth() !== now.getUTCMonth()
  ) {
    return null;
  }
  return Math.max(0, quota.limit - quota.used);
}

function latestMessageTime(chat: StoredChat): number {
  const latest = chat.messages.at(-1)?.at;
  return latest ? Date.parse(latest) : 0;
}
