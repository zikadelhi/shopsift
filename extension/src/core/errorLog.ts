import { browser } from 'wxt/browser';

const ERROR_LOG_KEY = 'shopsiftErrorLog';
const MAX_ERROR_LOG_ENTRIES = 100;

export async function logError(
  error: Error | string,
  context?: Record<string, unknown>,
): Promise<void> {
  const message = typeof error === 'string' ? error : error.message;
  const stack = error instanceof Error ? error.stack : undefined;
  const entry = {
    timestamp: new Date().toISOString(),
    message,
    stack,
    context,
  };

  try {
    const stored = await browser.storage.local.get(ERROR_LOG_KEY);
    const existingLog = (stored[ERROR_LOG_KEY] ?? []) as Array<{
      timestamp: string;
      message: string;
      stack?: string;
      context?: Record<string, unknown>;
    }>;
    const updatedLog = [...existingLog, entry].slice(-MAX_ERROR_LOG_ENTRIES);
    await browser.storage.local.set({ [ERROR_LOG_KEY]: updatedLog });
  } catch (cause) {
    console.error('[ShopSift] Could not log error.', cause);
  }
}

export async function clearErrorLog(): Promise<void> {
  try {
    await browser.storage.local.remove(ERROR_LOG_KEY);
  } catch (cause) {
    console.error('[ShopSift] Could not clear error log.', cause);
  }
}
