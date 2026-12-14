import { createChatHandler, type ChatDependencies } from '../_shared/chat-handler.ts';
import { authenticateInstall, requiredEnv, supabaseRest } from '../_shared/wiring.ts';

const dependencies: ChatDependencies = {
  async authenticate(request) {
    const installId = await authenticateInstall(request);
    return installId ? { installId } : null;
  },

  async consumeQuota(installId, chatId) {
    return {
      allowed: true,
      used: 0,
      limit: 30,
      isNew: true,
      consentChat: false,
    };
  },

  async generate(input) {
    return {
      reply: 'This is a test response.',
      criteria: input.criteria || [],
      productType: input.productType || null,
    };
  },

  async saveTranscript(installId, chatId, productType, messages) {
    console.log('saveTranscript called with:', { installId, chatId, productType, messages });
  },
};

Deno.serve(createChatHandler(dependencies));
