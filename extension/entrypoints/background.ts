import { browser } from 'wxt/browser';
import { apiCredentialsSchema } from '../src/core/api';
import { initTelemetry, setConsentState, setInstallId, setConsentFromServer, shutdownTelemetry } from '../src/core/telemetry';
import {
  adDisplayModeChangedMessageSchema,
  adDisplayModeSchema,
  criteriaChangedMessageSchema,
  openPanelMessageSchema,
  reconnectInstallMessageSchema,
  scoresFromContentMessageSchema,
  specsProgressMessageSchema,
  specsStatusMessageSchema,
  type AdDisplayMode,
} from '../src/core/messages';
import { z } from 'zod';

const SPECS_STATUS_STORAGE_KEY = 'specsStatusByTab';
const specsStatusRecordSchema = z.record(z.string(), specsStatusMessageSchema);
let specsStatusWriteQueue: Promise<void> = Promise.resolve();
let registrationQueue: Promise<void> = Promise.resolve();

const registerResponseSchema = apiCredentialsSchema;

type SidePanelLifecycleDetails = {
  windowId: number;
  tabId?: number;
};

type SidePanelLifecycleEvent = {
  addListener(listener: (details: SidePanelLifecycleDetails) => void): void;
};

type SidePanelLifecycleApi = {
  onOpened?: SidePanelLifecycleEvent;
  onClosed?: SidePanelLifecycleEvent;
};

export default defineBackground(() => {
  // Initialize telemetry early
  initTelemetry();

  const adDisplayModeReady = ensureAdDisplayModeDefault();
  void adDisplayModeReady.catch((error: unknown) => {
    console.error(
      '[ShopSift] Could not initialize sponsored listing display.',
      error,
    );
  });

  void browser.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => {
      console.error('[ShopSift] Could not configure the side panel.', error);
    });

  const sidePanelLifecycle = browser.sidePanel as typeof browser.sidePanel &
    SidePanelLifecycleApi;
  sidePanelLifecycle.onOpened?.addListener((details) => {
    void setPanelVisibilityForAmazonTab(details, true).catch(
      (error: unknown) => {
        console.warn('[ShopSift] Could not activate the Amazon page.', error);
      },
    );
  });
  sidePanelLifecycle.onClosed?.addListener((details) => {
    void setPanelVisibilityForAmazonTab(details, false).catch(
      (error: unknown) => {
        console.warn('[ShopSift] Could not restore the Amazon page.', error);
      },
    );
  });

  browser.runtime.onInstalled.addListener(() => {
    void registerInstall().catch((error: unknown) => {
      console.error('[ShopSift] Install registration failed.', error);
    });
    void refreshOpenSearchTabs().catch((error: unknown) => {
      console.error('[ShopSift] Could not reconnect open search tabs.', error);
    });
  });

  async function refreshOpenSearchTabs(): Promise<void> {
    const tabs = await browser.tabs.query({
      url: [
        'https://www.amazon.co.uk/s*',
        'https://www.amazon.com/s*',
        'https://www.amazon.de/s*',
      ],
    });
    const results = await Promise.allSettled(
      tabs.flatMap((tab) =>
        tab.id !== undefined && tab.status === 'complete'
          ? [
              browser.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['/content-scripts/amazon.js'],
              }),
            ]
          : [],
      ),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        console.warn(
          '[ShopSift] Could not reconnect a search tab.',
          result.reason,
        );
      }
    }
  }

  browser.runtime.onStartup.addListener(() => {
    void registerInstall().catch((error: unknown) => {
      console.error('[ShopSift] Install registration failed.', error);
    });
  });

  // Register immediately when the background starts (handles --load-extension scenarios)
  void registerInstall().catch((error: unknown) => {
    console.error('[ShopSift] Install registration failed.', error);
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const reconnect = reconnectInstallMessageSchema.safeParse(message);
    if (reconnect.success) {
      if (
        sender.id !== browser.runtime.id ||
        !sender.url?.startsWith(browser.runtime.getURL(''))
      ) {
        return false;
      }

      void registerInstall(reconnect.data.rejectedInstallId)
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => {
          console.error('[ShopSift] Install reconnection failed.', error);
          sendResponse({ ok: false });
        });
      return true;
    }

    const openPanel = openPanelMessageSchema.safeParse(message);
    if (openPanel.success) {
      if (
        sender.id !== browser.runtime.id ||
        !isAmazonSearchPage(sender.url) ||
        sender.tab?.id === undefined
      ) {
        return false;
      }

      void browser.sidePanel
        .open({ tabId: sender.tab.id })
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => {
          console.warn(
            '[ShopSift] Chrome did not allow opening the advisor from the callout.',
            error,
          );
          sendResponse({ ok: false });
        });
      return true;
    }

    const parsed = adDisplayModeChangedMessageSchema.safeParse(message);
    if (parsed.success) {
      if (
        sender.id !== browser.runtime.id ||
        !sender.url?.startsWith(browser.runtime.getURL(''))
      ) {
        return false;
      }

      void updateAdDisplayMode(parsed.data.mode, adDisplayModeReady)
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => {
          console.error(
            '[ShopSift] Could not update sponsored listing display.',
            error,
          );
          sendResponse({ ok: false });
        });
      return true;
    }

    const criteria = criteriaChangedMessageSchema.safeParse(message);
    if (criteria.success) {
      if (
        sender.id !== browser.runtime.id ||
        !sender.url?.startsWith(browser.runtime.getURL(''))
      ) {
        return false;
      }

      void sendCriteriaToActiveSearchTab(criteria.data)
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => {
          console.error('[ShopSift] Could not update listing criteria.', error);
          sendResponse({ ok: false });
        });
      return true;
    }

    const scores = scoresFromContentMessageSchema.safeParse(message);
    if (
      scores.success &&
      sender.id === browser.runtime.id &&
      isAmazonSearchPage(sender.url) &&
      sender.tab?.id !== undefined
    ) {
      void browser.runtime
        .sendMessage({
          type: 'SCORES_UPDATED',
          tabId: sender.tab.id,
          scores: scores.data.scores,
        })
        .catch((error: unknown) => {
          console.warn(
            '[ShopSift] Could not forward listing scores to the advisor panel.',
            error,
          );
        });
      sendResponse({ ok: true });
      return false;
    }

    const progress = specsProgressMessageSchema.safeParse(message);
    if (
      !progress.success ||
      sender.id !== browser.runtime.id ||
      !isAmazonSearchPage(sender.url) ||
      sender.tab?.id === undefined
    ) {
      return false;
    }

    const status = {
      type: 'SPECS_STATUS' as const,
      tabId: sender.tab.id,
      loading: progress.data.loading,
      verified: progress.data.verified,
      unverified: progress.data.unverified,
      deferred: progress.data.deferred,
    };
    void updateSpecsStatus(sender.tab.id, status)
      .then(() => sendResponse({ ok: true }))
      .catch((error: unknown) => {
        console.error('[ShopSift] Could not save extraction status.', error);
        sendResponse({ ok: false });
      });
    return true;
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void updateSpecsStatus(tabId, null).catch((error: unknown) => {
      console.error('[ShopSift] Could not clear extraction status.', error);
    });
  });
});

async function setPanelVisibilityForAmazonTab(
  details: SidePanelLifecycleDetails,
  visible: boolean,
): Promise<void> {
  const tab =
    details.tabId === undefined
      ? (
          await browser.tabs.query({
            active: true,
            windowId: details.windowId,
          })
        )[0]
      : await browser.tabs.get(details.tabId);
  if (tab?.id === undefined || !isAmazonSearchPage(tab.url)) return;
  await browser.tabs.sendMessage(tab.id, {
    type: 'PANEL_VISIBILITY_CHANGED',
    visible,
  });
}

async function sendCriteriaToActiveSearchTab(
  message: z.infer<typeof criteriaChangedMessageSchema>,
): Promise<void> {
  const [tab] = await browser.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (tab?.id === undefined || !isAmazonSearchPage(tab.url)) return;
  await browser.tabs.sendMessage(tab.id, message);
}

async function updateSpecsStatus(
  tabId: number,
  status: z.infer<typeof specsStatusMessageSchema> | null,
): Promise<void> {
  const write = specsStatusWriteQueue.then(async () => {
    const stored = await browser.storage.session.get(SPECS_STATUS_STORAGE_KEY);
    const parsed = specsStatusRecordSchema.safeParse(
      stored[SPECS_STATUS_STORAGE_KEY],
    );
    const statuses = parsed.success ? { ...parsed.data } : {};
    if (status) {
      statuses[String(tabId)] = status;
    } else {
      delete statuses[String(tabId)];
    }
    await browser.storage.session.set({
      [SPECS_STATUS_STORAGE_KEY]: statuses,
    });
  });
  specsStatusWriteQueue = write.catch(() => {});
  await write;
}

function isAmazonSearchPage(senderUrl: string | undefined): boolean {
  if (!senderUrl) return false;
  try {
    const url = new URL(senderUrl);
    return (
      url.protocol === 'https:' &&
      ['www.amazon.co.uk', 'www.amazon.com', 'www.amazon.de'].includes(
        url.hostname,
      ) &&
      url.pathname.startsWith('/s')
    );
  } catch {
    return false;
  }
}

async function ensureAdDisplayModeDefault(): Promise<void> {
  const { adDisplayMode } = await browser.storage.sync.get('adDisplayMode');
  if (!adDisplayModeSchema.safeParse(adDisplayMode).success) {
    await browser.storage.sync.set({ adDisplayMode: 'mark' });
  }
}

async function updateAdDisplayMode(
  mode: AdDisplayMode,
  adDisplayModeReady: Promise<void>,
): Promise<void> {
  await adDisplayModeReady;
  await browser.storage.sync.set({ adDisplayMode: mode });

  const tabs = await browser.tabs.query({
    url: [
      'https://www.amazon.co.uk/s*',
      'https://www.amazon.com/s*',
      'https://www.amazon.de/s*',
    ],
  });
  const results = await Promise.allSettled(
    tabs.map((tab) =>
      tab.id === undefined
        ? Promise.resolve()
        : browser.tabs.sendMessage(tab.id, {
            type: 'AD_DISPLAY_MODE_CHANGED',
            mode,
          }),
    ),
  );

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.warn(
        `[ShopSift] Could not update sponsored listing display in Amazon tab ${tabs[index]?.id ?? 'unknown'}.`,
        result.reason,
      );
    }
  });
}

function registerInstall(rejectedInstallId?: string): Promise<void> {
  const registration = registrationQueue.then(() =>
    performInstallRegistration(rejectedInstallId),
  );
  registrationQueue = registration.catch(() => {});
  return registration;
}

async function performInstallRegistration(
  rejectedInstallId?: string,
): Promise<void> {
  const existing = await browser.storage.local.get('install');
  const parsed = registerResponseSchema.safeParse(existing.install);
  if (
    parsed.success &&
    (!rejectedInstallId || parsed.data.installId !== rejectedInstallId)
  ) {
    // Set installId for telemetry from cached credentials
    setInstallId(parsed.data.installId);
    // Fetch consent state from server
    void setConsentFromServer(parsed.data.installId);
    return;
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    throw new Error('ShopSift API configuration is missing.');
  }

  const chromeVersion = navigator.userAgent.match(/Chrome\/(\d+)/)?.[1];
  const response = await fetch(
    `${supabaseUrl.replace(/\/$/, '')}/functions/v1/register`,
    {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(chromeVersion ? { browser: `chrome/${chromeVersion}` } : {}),
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`ShopSift registration failed (${response.status})`);
  }

  const credentials = registerResponseSchema.parse(await response.json());
  await browser.storage.local.set({ install: credentials });

  // Set installId for telemetry
  setInstallId(credentials.installId);
  // Fetch consent state from server
  void setConsentFromServer(credentials.installId);
}
