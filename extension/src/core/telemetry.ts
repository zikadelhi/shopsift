import { browser } from 'wxt/browser';
import type { EventEnvelope } from './types';

const TELEMETRY_BATCH_KEY = 'shopsiftTelemetryBatch';
const MAX_BATCH_SIZE = 50;
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;
const FLUSH_INTERVAL_MS = 30000; // Flush every 30 seconds
const EVENTS_ENDPOINT = '/functions/v1/events';

let batch: Omit<EventEnvelope, 'installId'>[] = [];
let currentInstallId: string | null = null;
let flushTimer: number | undefined;
let isFlushing = false;
let consentResearchKnown = false;
let consentResearchValue = false;

// Track extension version once
let extensionVersion: string | undefined;

export function setInstallId(installId: string): void {
  currentInstallId = installId;
}

export async function getExtensionVersion(): Promise<string> {
  if (extensionVersion) return extensionVersion;
  try {
    const manifest = await browser.runtime.getManifest();
    extensionVersion = manifest.version ?? 'unknown';
  } catch {
    extensionVersion = 'unknown';
  }
  return extensionVersion;
}

export function isConsentGranted(): boolean | undefined {
  if (!consentResearchKnown) return undefined;
  return consentResearchValue;
}

export function setConsentState(research: boolean): void {
  consentResearchKnown = true;
  consentResearchValue = research;
}

export function setConsentFromServer(installId: string): Promise<void> {
  // Fetch consent state from server and update local state
  return (async () => {
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
      if (!supabaseUrl || !anonKey) return;

      const url = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/installs?install_id=eq.${installId}&select=consent_research&limit=1`;
      const response = await fetch(url, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
      });

      if (!response.ok) return;

      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        setConsentState(!!data[0].consent_research);
      }
    } catch {
      // Ignore consent fetch errors
    }
  })();
}

async function loadBatch(): Promise<Omit<EventEnvelope, 'installId'>[]> {
  try {
    const stored = await browser.storage.local.get(TELEMETRY_BATCH_KEY);
    const data = stored[TELEMETRY_BATCH_KEY];
    if (Array.isArray(data)) {
      return data.filter(
        (e: unknown) =>
          typeof e === 'object' &&
          e !== null &&
          'event' in e &&
          typeof (e as Record<string, unknown>).event === 'string' &&
          'at' in e &&
          typeof (e as Record<string, unknown>).at === 'string',
      ) as Omit<EventEnvelope, 'installId'>[];
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

async function saveBatch(
  events: Omit<EventEnvelope, 'installId'>[],
): Promise<void> {
  try {
    await browser.storage.local.set({
      [TELEMETRY_BATCH_KEY]: events.slice(-MAX_BATCH_SIZE),
    });
  } catch {
    // Ignore storage errors
  }
}

async function sendBatch(
  events: Omit<EventEnvelope, 'installId'>[],
): Promise<boolean> {
  if (events.length === 0) return true;
  if (!currentInstallId) return false;

  const version = await getExtensionVersion();
  const enriched = events.map((e) => ({
    ...e,
    installId: currentInstallId,
    extensionVersion: version,
  }));

  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
      if (!supabaseUrl || !anonKey) {
        throw new Error('Supabase credentials not configured');
      }

      const url = new URL(EVENTS_ENDPOINT, supabaseUrl).toString();
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: JSON.stringify({ events: enriched }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      return true;
    } catch (error) {
      lastError = error;
      if (attempt < MAX_RETRIES - 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)),
        );
      }
    }
  }

  console.error('[ShopSift] Telemetry send failed after retries:', lastError);
  return false;
}

async function flush(): Promise<void> {
  if (isFlushing) return;
  isFlushing = true;

  try {
    const consent = isConsentGranted();
    if (consent === false) {
      // Clear batch if consent was explicitly revoked
      await saveBatch([]);
      return;
    }
    // If consent is undefined (unknown), let events pass through to server for filtering

    const events = await loadBatch();
    if (events.length === 0) return;

    const success = await sendBatch(events);
    if (success) {
      await saveBatch([]);
    }
    // If send failed, events remain in storage for retry
  } catch (error) {
    console.error('[ShopSift] Telemetry flush failed:', error);
  } finally {
    isFlushing = false;
  }
}

function scheduleFlush(): void {
  flushTimer = (setTimeout as typeof globalThis.setTimeout)(() => {
    void flush();
    scheduleFlush();
  }, FLUSH_INTERVAL_MS) as unknown as number;
}

export function queueEvent(envelope: Omit<EventEnvelope, 'installId'>): void {
  if (!envelope.event || !envelope.at) {
    console.warn('[ShopSift] Invalid telemetry event dropped:', envelope);
    return;
  }

  batch.push(envelope);

  if (batch.length >= MAX_BATCH_SIZE) {
    void sendBatch(batch).then((success) => {
      if (success) {
        batch = [];
      }
    });
  }
}

export async function flushTelemetry(): Promise<void> {
  if (batch.length > 0) {
    await sendBatch(batch);
    batch = [];
  }
  await flush();
}

export function initTelemetry(): void {
  void (async () => {
    batch = await loadBatch();
    scheduleFlush();
  })();
}

export function shutdownTelemetry(): void {
  if (flushTimer !== undefined) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  void flush();
}
