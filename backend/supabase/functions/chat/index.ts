import { z } from 'npm:zod';
import {
  createChatHandler,
  type ChatDependencies,
} from '../_shared/chat-handler.ts';
import { chatSystemPrompt, generateChatTurn } from '../_shared/chat.ts';
import { isLocalUrl } from '../_shared/local-url.ts';
import {
  authenticateInstall,
  positiveIntegerEnv,
  requiredEnv,
  supabaseRest,
} from '../_shared/wiring.ts';

const quotaRowsSchema = z
  .array(
    z.object({
      allowed: z.boolean(),
      used: z.number().int().nonnegative(),
      quota_limit: z.number().int().positive(),
      is_new: z.boolean(),
      consent_chat: z.boolean(),
    }),
  )
  .length(1);

const savedChatRowsSchema = z
  .array(z.object({ id: z.string().uuid() }))
  .length(1);
const CHAT_LIMIT = positiveIntegerEnv('CHAT_ALLOWANCE_PER_MONTH', 30);

const dependencies: ChatDependencies = {
  async authenticate(request) {
    const installId = await authenticateInstall(request);
    return installId ? { installId } : null;
  },

  async consumeQuota(installId, chatId) {
    const rows = quotaRowsSchema.parse(
      await supabaseRest('/rest/v1/rpc/consume_chat_session', {
        method: 'POST',
        body: JSON.stringify({
          p_install_id: installId,
          p_chat_id: chatId,
          p_limit: CHAT_LIMIT,
        }),
      }),
    );
    const row = rows[0];
    return {
      allowed: row.allowed,
      used: row.used,
      limit: row.quota_limit,
      isNew: row.is_new,
      consentChat: row.consent_chat,
    };
  },

  async generate(input) {
    const baseUrl = requiredEnv('LLM_BASE_URL');
    const style = z
      .enum(['openai', 'anthropic'])
      .parse(Deno.env.get('LLM_API_STYLE') ?? 'openai');
    const timeoutMs = isLocalUrl(baseUrl)
      ? positiveIntegerEnv('LOCAL_DEV_TIMEOUT_MS', 120_000)
      : 10_000;

    return generateChatTurn(
      {
        productType: input.productType,
        messages: input.messages.map(({ role, content }) => ({
          role,
          content,
        })),
        criteria: input.criteria ?? [],
      },
      {
        baseUrl,
        apiKey: Deno.env.get('LLM_API_KEY') || undefined,
        style,
        model: requiredEnv('CHAT_MODEL'),
        timeoutMs,
        disableThinking: Deno.env.get('LLM_DISABLE_THINKING') !== 'false',
      },
      chatSystemPrompt,
    );
  },

  async saveTranscript(installId, chatId, productType, messages) {
    const query = new URLSearchParams({
      select: 'id',
      id: `eq.${chatId}`,
    });
    const rows = savedChatRowsSchema.parse(
      await supabaseRest(`/rest/v1/chats?${query}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          install_id: installId,
          product_type: productType,
          messages,
          updated_at: new Date().toISOString(),
        }),
      }),
    );
    if (rows.length !== 1) {
      throw new Error('The chat session could not be saved.');
    }
  },
};

Deno.serve(createChatHandler(dependencies));
