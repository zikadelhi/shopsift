import { z } from 'npm:zod';
import { chatRequestSchema, criterionSchema } from './schemas.ts';
import { stripPersonalInfo } from './strip.ts';

const chatResponseSchema = z
  .object({
    reply: z.string().min(1).max(2_000),
    criteria: z.array(criterionSchema).max(10),
    productType: z.string().nullable(),
    quota: z.object({
      used: z.number().int().nonnegative(),
      limit: z.number().int().positive(),
    }),
  })
  .strict();

const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-install-id, x-install-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};

type ChatRequest = z.infer<typeof chatRequestSchema>;
type Criterion = z.infer<typeof criterionSchema>;

export interface ChatInstall {
  installId: string;
}

export interface ChatQuota {
  allowed: boolean;
  used: number;
  limit: number;
  isNew: boolean;
  consentChat: boolean;
}

export interface ChatDependencies {
  authenticate(request: Request): Promise<ChatInstall | null>;
  consumeQuota(installId: string, chatId: string): Promise<ChatQuota>;
  generate(input: ChatRequest): Promise<{
    reply: string;
    criteria: Criterion[];
    productType: string | null;
  }>;
  saveTranscript(
    installId: string,
    chatId: string,
    productType: string | null,
    messages: Array<z.infer<typeof chatRequestSchema>['messages'][number]>,
  ): Promise<void>;
}

export function createChatHandler(
  dependencies: ChatDependencies,
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const parsedRequest = chatRequestSchema.safeParse(body);
    if (!parsedRequest.success) {
      return jsonResponse({ error: 'Invalid request' }, 400);
    }

    try {
      const install = await dependencies.authenticate(request);
      if (!install) return jsonResponse({ error: 'Unauthorized' }, 401);

      const input = parsedRequest.data;
      const quota = await dependencies.consumeQuota(
        install.installId,
        input.chatId,
      );
      if (!quota.allowed) {
        return jsonResponse(
          {
            error: 'Monthly chat allowance reached',
            quota: { used: quota.used, limit: quota.limit },
          },
          402,
        );
      }

      const generated = await dependencies.generate(input);
      const messages = [
        ...input.messages,
        {
          role: 'assistant' as const,
          content: generated.reply,
          at: new Date().toISOString(),
        },
      ];

      await dependencies.saveTranscript(
        install.installId,
        input.chatId,
        quota.consentChat ? generated.productType : null,
        quota.consentChat
          ? messages.map((message) => ({
              ...message,
              content: stripPersonalInfo(message.content),
            }))
          : [],
      );

      return jsonResponse(
        chatResponseSchema.parse({
          reply: generated.reply,
          criteria: generated.criteria,
          productType: generated.productType,
          quota: { used: quota.used, limit: quota.limit },
        }),
      );
    } catch (error) {
      console.error('Chat request failed.', error);
      if (error instanceof Error) {
        console.error('Error details:', error.message, error.stack);
      }
      return jsonResponse(
        {
          error: 'Chat unavailable',
          details: error instanceof Error ? error.message : String(error),
        },
        503,
      );
    }
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
