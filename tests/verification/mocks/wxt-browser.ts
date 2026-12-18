// Minimal in-memory stand-in for `wxt/browser` used by the verification tests.
// Backed by globalThis so the store survives vi.resetModules() re-imports.
interface StoreShape {
  store: Map<string, unknown>;
}
const globalStore = ((globalThis as Record<string, unknown>).__shopsiftBrowserStore ??
  { store: new Map<string, unknown>() }) as StoreShape;
(globalThis as Record<string, unknown>).__shopsiftBrowserStore = globalStore;
const store = globalStore.store;

export const browser = {
  storage: {
    local: {
      async get(key: string): Promise<Record<string, unknown>> {
        return store.has(key) ? { [key]: store.get(key) } : {};
      },
      async set(items: Record<string, unknown>): Promise<void> {
        for (const [key, value] of Object.entries(items)) store.set(key, value);
      },
      async remove(key: string): Promise<void> {
        store.delete(key);
      },
    },
  },
  runtime: {
    async getManifest(): Promise<{ version: string }> {
      return { version: '0.1.5' };
    },
  },
};

export function __resetBrowserStorage(): void {
  store.clear();
}