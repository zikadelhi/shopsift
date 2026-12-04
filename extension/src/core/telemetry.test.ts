import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  queueEvent,
  flushTelemetry,
  setConsentState,
  isConsentGranted,
  getExtensionVersion,
} from './telemetry';

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({ shopsiftTelemetryBatch: [] }),
        set: vi.fn().mockResolvedValue(undefined),
      },
    },
    runtime: {
      getManifest: vi.fn().mockResolvedValue({ version: '1.2.3' }),
    },
  },
}));

afterEach(() => {
  vi.clearAllMocks();
  setConsentState(false);
});

describe('telemetry consent', () => {
  it('returns undefined when consent is not known', () => {
    expect(isConsentGranted()).toBeUndefined();
  });

  it('returns false when consent is false', () => {
    setConsentState(false);
    expect(isConsentGranted()).toBe(false);
  });

  it('returns true when consent is true', () => {
    setConsentState(true);
    expect(isConsentGranted()).toBe(true);
  });
});

describe('getExtensionVersion', () => {
  it('returns the version from manifest', async () => {
    const version = await getExtensionVersion();
    expect(version).toBe('1.2.3');
  });
});

describe('queueEvent', () => {
  it('does not throw on invalid events', () => {
    expect(() => queueEvent({ event: 'parse_health' as const, at: '', props: {} })).not.toThrow();
  });

  it('accepts valid events', () => {
    const validEvent = {
      event: 'parse_health' as const,
      at: new Date().toISOString(),
      props: { store: 'amazon.co.uk', success: true },
    };
    expect(() => queueEvent(validEvent)).not.toThrow();
  });
});
