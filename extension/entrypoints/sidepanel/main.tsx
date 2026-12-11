import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { z } from 'zod';
import {
  apiCredentialsSchema,
  ApiError,
  ChatQuotaError,
  sendChatTurn,
} from '../../src/core/api';
import {
  advisorStorageSchemas,
  createCriteriaSet,
  latestChatForProductType,
  mergeCriteriaTickState,
  precomputeCriterionHashes,
  remainingChatQuota,
  saveChat,
  type StoredChats,
} from '../../src/core/advisor';
import { logError } from '../../src/core/errorLog';
import {
  adDisplayModeChangedResponseSchema,
  adDisplayModeSchema,
  messageAckResponseSchema,
  scoresUpdatedMessageSchema,
  specsStatusMessageSchema,
  type AdDisplayMode,
} from '../../src/core/messages';
import type { ChatMessage, CriteriaSet, Criterion } from '../../src/core/types';
import '../../assets/tailwind.css';

const SPECS_STATUS_STORAGE_KEY = 'specsStatusByTab';
const specsStatusRecordSchema = z.record(z.string(), specsStatusMessageSchema);
const storedActiveProductTypeSchema = z.string().trim().min(1).nullable();
const DEFAULT_CHAT_LIMIT = 30;

function AdvisorPanel() {
  const [adDisplayMode, setAdDisplayMode] = useState<AdDisplayMode>('mark');
  const [adDisplayModeLoading, setAdDisplayModeLoading] = useState(true);
  const [adDisplayModeSaving, setAdDisplayModeSaving] = useState(false);
  const [criteriaByType, setCriteriaByType] = useState<
    Record<string, CriteriaSet>
  >({});
  const [criteriaSet, setCriteriaSet] = useState<CriteriaSet | null>(null);
  const [productType, setProductType] = useState('');
  const [criterionHashes, setCriterionHashes] = useState<
    Record<string, string>
  >({});
  const [chats, setChats] = useState<StoredChats>({});
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [quota, setQuota] = useState<{
    used: number;
    limit: number;
    at: string;
  } | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [criterionInput, setCriterionInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [rejectedInstallId, setRejectedInstallId] = useState<string | null>(
    null,
  );
  const [storageError, setStorageError] = useState<string | null>(null);
  const [specsStatus, setSpecsStatus] = useState<z.infer<
    typeof specsStatusMessageSchema
  > | null>(null);
  const [isAmazonSearch, setIsAmazonSearch] = useState(false);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [scoreCount, setScoreCount] = useState<number | null>(null);
  const [checkMoreError, setCheckMoreError] = useState<string | null>(null);
  const [checkingMore, setCheckingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const checklistItemsRef = useRef<HTMLDivElement>(null);
  const initialChatLoadRef = useRef(true);
  const previousMessagesRef = useRef(messages);

  useEffect(() => {
    let active = true;

    void (async () => {
      const stored = await browser.storage.local.get([
        'criteriaByType',
        'activeProductType',
        'chats',
        'quota',
      ]);
      const parsedCriteria = advisorStorageSchemas.criteriaByType.safeParse(
        stored.criteriaByType ?? {},
      );
      const parsedChats = advisorStorageSchemas.chats.safeParse(
        stored.chats ?? {},
      );
      const parsedQuota = advisorStorageSchemas.quota.safeParse(
        stored.quota ?? null,
      );
      if (!parsedCriteria.success || !parsedChats.success) {
        throw new Error('Stored advisor data did not match its contract.');
      }

      const savedType = storedActiveProductTypeSchema.safeParse(
        stored.activeProductType ?? null,
      );
      const allChats = parsedChats.data;
      const newestChat = Object.entries(allChats).sort(
        ([, left], [, right]) =>
          latestChatTimestamp(right) - latestChatTimestamp(left),
      )[0];
      const initialProductType =
        (savedType.success ? savedType.data : null) ??
        newestChat?.[1].productType ??
        '';
      const activeChat = initialProductType
        ? latestChatForProductType(allChats, initialProductType)
        : (newestChat ?? null);
      const initialSet = initialProductType
        ? (parsedCriteria.data[initialProductType] ??
          createCriteriaSet(initialProductType, []))
        : null;

      if (!active) return;
      setCriteriaByType(parsedCriteria.data);
      setChats(allChats);
      setQuota(parsedQuota.success ? parsedQuota.data : null);
      setProductType(initialProductType);
      setCriteriaSet(initialSet);
      setChatId(activeChat?.[0] ?? null);
      setMessages(activeChat?.[1].messages ?? []);
      if (!savedType.success) {
        setStorageError('Could not read the saved advisor category.');
      }
      if (!parsedQuota.success && stored.quota !== undefined) {
        setStorageError('Could not read the saved chat allowance.');
      }
    })()
      .catch(async (cause: unknown) => {
        console.error('[ShopSift] Could not load advisor data.', cause);
        await logError(cause as Error, { context: 'loadAdvisorData' });
        if (active) {
          setStorageError('Could not load saved chats and criteria.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const currentChecklistCount = criteriaSet?.criteria.length ?? 0;

  useEffect(() => {
    if (initialChatLoadRef.current) {
      if (loading) return;
      previousMessagesRef.current = messages;
      initialChatLoadRef.current = false;
      return;
    }

    const messagesChanged = previousMessagesRef.current !== messages;
    previousMessagesRef.current = messages;

    if (!messagesChanged) return;

    chatEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end',
    });
  }, [loading, messages]);

  useEffect(() => {
    let active = true;
    const loadAdDisplayMode = async () => {
      const stored = await browser.storage.sync.get('adDisplayMode');
      if (active && stored.adDisplayMode !== undefined) {
        setAdDisplayMode(adDisplayModeSchema.parse(stored.adDisplayMode));
      }
    };

    void loadAdDisplayMode()
      .catch(async (cause: unknown) => {
        console.error(
          '[ShopSift] Could not load sponsored listing display.',
          cause,
        );
        await logError(cause as Error, { context: 'loadAdDisplayMode' });
        if (active) {
          setStorageError('Could not load sponsored listing display.');
        }
      })
      .finally(() => {
        if (active) setAdDisplayModeLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void precomputeCriterionHashes(criteriaSet?.criteria ?? [])
      .then((hashes) => {
        if (active) setCriterionHashes(hashes);
      })
      .catch(async (cause: unknown) => {
        console.error('[ShopSift] Could not prepare criteria hashes.', cause);
        await logError(cause as Error, { context: 'prepareCriteriaHashes' });
        if (active) {
          setStorageError('Could not prepare criteria for listing checks.');
        }
      });
    return () => {
      active = false;
    };
  }, [criteriaSet]);

  useEffect(() => {
    let active = true;

    const refreshActiveTab = async () => {
      const [tab] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!active) return;
      setActiveTabId(tab?.id ?? null);
      setIsAmazonSearch(isAmazonSearchUrl(tab?.url));
    };
    const handleTabActivated = () => {
      void refreshActiveTab().catch((cause: unknown) => {
        console.error('[ShopSift] Could not read the active tab.', cause);
        void logError(cause as Error, { context: 'handleTabActivated' });
      });
    };
    const handleTabUpdated: Parameters<
      typeof browser.tabs.onUpdated.addListener
    >[0] = (_tabId, changeInfo, tab) => {
      if (changeInfo.url || changeInfo.status === 'complete') {
        setActiveTabId(tab.id ?? null);
        setIsAmazonSearch(isAmazonSearchUrl(tab.url));
        setScoreCount(null);
      }
    };

    void refreshActiveTab().catch((cause: unknown) => {
      console.error('[ShopSift] Could not read the active tab.', cause);
      void logError(cause as Error, { context: 'refreshActiveTab' });
    });
    browser.tabs.onActivated.addListener(handleTabActivated);
    browser.tabs.onUpdated.addListener(handleTabUpdated);
    return () => {
      active = false;
      browser.tabs.onActivated.removeListener(handleTabActivated);
      browser.tabs.onUpdated.removeListener(handleTabUpdated);
    };
  }, []);

  useEffect(() => {
    setScoreCount(null);
  }, [activeTabId, criteriaSet, isAmazonSearch]);

  useEffect(() => {
    const handleScoresUpdated: Parameters<
      typeof browser.runtime.onMessage.addListener
    >[0] = (message) => {
      const parsed = scoresUpdatedMessageSchema.safeParse(message);
      if (!parsed.success || parsed.data.tabId !== activeTabId) return;
      setScoreCount(
        parsed.data.scores.filter((item) => item.score !== null).length,
      );
    };
    browser.runtime.onMessage.addListener(handleScoresUpdated);
    return () => {
      browser.runtime.onMessage.removeListener(handleScoresUpdated);
    };
  }, [activeTabId]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const [tab] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id === undefined) {
        if (active) setSpecsStatus(null);
        return;
      }

      const stored = await browser.storage.session.get(
        SPECS_STATUS_STORAGE_KEY,
      );
      const statuses = specsStatusRecordSchema.safeParse(
        stored[SPECS_STATUS_STORAGE_KEY],
      );
      const status = statuses.success
        ? statuses.data[String(tab.id)]
        : undefined;
      if (active) setSpecsStatus(status?.tabId === tab.id ? status : null);
    };
    const refreshSafely = () => {
      void refresh().catch((cause: unknown) => {
        console.error(
          '[ShopSift] Could not load specification progress.',
          cause,
        );
      });
    };
    const handleStorageChange: Parameters<
      typeof browser.storage.onChanged.addListener
    >[0] = (changes, areaName) => {
      if (areaName === 'session' && SPECS_STATUS_STORAGE_KEY in changes) {
        refreshSafely();
      }
    };

    refreshSafely();
    browser.tabs.onActivated.addListener(refreshSafely);
    browser.storage.onChanged.addListener(handleStorageChange);
    return () => {
      active = false;
      browser.tabs.onActivated.removeListener(refreshSafely);
      browser.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const persistCriteriaSet = async (next: CriteriaSet) => {
    const nextByType = { ...criteriaByType, [next.productType]: next };
    setCriteriaByType(nextByType);
    setCriteriaSet(next);
    setProductType(next.productType);
    try {
      await browser.storage.local.set({
        criteriaByType: nextByType,
        activeProductType: next.productType,
      });
    } catch (cause) {
      console.error('[ShopSift] Could not save criteria.', cause);
      await logError(cause as Error, { context: 'saveCriteria' });
      setStorageError('Could not save your checklist changes.');
    }
  };

  const persistChats = async (next: StoredChats) => {
    setChats(next);
    try {
      await browser.storage.local.set({ chats: next });
    } catch (cause) {
      console.error('[ShopSift] Could not save chat history.', cause);
      await logError(cause as Error, { context: 'saveChatHistory' });
      setStorageError('Could not save your chat history.');
    }
  };

  const persistQuota = async (next: {
    used: number;
    limit: number;
    at: string;
  }) => {
    setQuota(next);
    try {
      await browser.storage.local.set({ quota: next });
    } catch (cause) {
      console.error('[ShopSift] Could not save the chat allowance.', cause);
      await logError(cause as Error, { context: 'saveChatAllowance' });
      setStorageError('Could not save your chat allowance.');
    }
  };

  const submitChat = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed || chatSending) return;

    const userMessage: ChatMessage = {
      role: 'user',
      content: trimmed,
      at: new Date().toISOString(),
    };
    const requestMessages = [...messages, userMessage].slice(-40);
    const requestChatId = chatId ?? crypto.randomUUID();
    setChatId(requestChatId);
    setMessages(requestMessages);
    setChatInput('');
    setCriterionInput('');
    setChatError(null);
    setRejectedInstallId(null);
    setChatSending(true);

    const provisionalType = productType || '';
    await persistChats(
      saveChat(chats, requestChatId, provisionalType, requestMessages),
    );

    let requestInstallId: string | null = null;
    try {
      const stored = await browser.storage.local.get('install');
      const credentials = apiCredentialsSchema.safeParse(stored.install);
      if (!credentials.success) {
        setChatError(
          'The advisor needs a Supabase backend configured. Check that VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in extension/.env.local, then reload the extension.',
        );
        setChatSending(false);
        return;
      }
      requestInstallId = credentials.data.installId;
      const response = await sendChatTurn(
        {
          chatId: requestChatId,
          ...(productType ? { productType } : {}),
          messages: requestMessages,
          criteria: criteriaSet?.criteria ?? [],
        },
        credentials.data,
      );

      const nextProductType = response.productType || productType;
      const productTypeChanged = nextProductType !== productType;
      if (nextProductType && (response.criteria || productTypeChanged)) {
        const previousSet = criteriaByType[nextProductType];
        const savedCriteria =
          nextProductType === productType
            ? (criteriaSet?.criteria ?? [])
            : (previousSet?.criteria ?? []);
        const proposedCriteria = response.criteria
          ? mergeCriteriaTickState(response.criteria, savedCriteria)
          : savedCriteria;
        const existingSet =
          previousSet ??
          (nextProductType === productType
            ? (criteriaSet ?? undefined)
            : undefined);
        const nextSet =
          response.criteria || !existingSet
            ? createCriteriaSet(nextProductType, proposedCriteria, existingSet)
            : existingSet;
        await persistCriteriaSet(nextSet);
      }

      const assistantMessage: ChatMessage = {
        role: 'assistant',
        content: response.reply,
        at: new Date().toISOString(),
      };
      const nextMessages = [...requestMessages, assistantMessage].slice(-40);
      setMessages(nextMessages);
      await persistChats(
        saveChat(
          chats,
          requestChatId,
          nextProductType || provisionalType,
          nextMessages,
        ),
      );
      await persistQuota({ ...response.quota, at: new Date().toISOString() });
    } catch (cause) {
      console.error('[ShopSift] Advisor request failed.', cause);
      await logError(cause as Error, { context: 'advisorRequest' });
      if (cause instanceof ChatQuotaError) {
        await persistQuota({
          used: cause.used,
          limit: cause.limit,
          at: new Date().toISOString(),
        });
        setChatError(
          'You have used this month’s advisor chats. Your checklist still works; new chats reset next month.',
        );
      } else if (cause instanceof ApiError) {
        if (cause.status === 401 && requestInstallId) {
          setRejectedInstallId(requestInstallId);
          setChatError(
            'This installation is not recognized by the backend. Reconnecting creates a new backend identity; locally saved chats and checklists will remain, but previous backend data will not be linked.',
          );
          return;
        }
        setChatError(
          cause.message +
            '. Your checklist and saved conversation are still available.',
        );
      } else {
        setChatError(
          'The advisor could not respond. Your checklist and saved conversation are still available.',
        );
      }
    } finally {
      setChatSending(false);
    }
  };

  const reconnectInstall = async () => {
    if (!rejectedInstallId || chatSending) return;
    setChatSending(true);
    try {
      const response = messageAckResponseSchema.parse(
        await browser.runtime.sendMessage({
          type: 'RECONNECT_INSTALL',
          rejectedInstallId,
        }),
      );
      if (!response.ok) {
        throw new Error('The backend could not register this installation.');
      }
      setRejectedInstallId(null);
      setChatError('Reconnected. Send your message again to retry.');
    } catch (cause) {
      console.error('[ShopSift] Could not reconnect installation.', cause);
      setChatError('Could not reconnect to the backend. Please try again.');
    } finally {
      setChatSending(false);
    }
  };

  const handleChatSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitChat(chatInput);
  };

  const handleCriterionSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = criterionInput.trim();
    if (text) void submitChat(`Add this criterion: "${text}"`);
  };

  const updateCriteria = (update: (criteria: Criterion[]) => Criterion[]) => {
    if (!criteriaSet) return;
    void persistCriteriaSet(
      createCriteriaSet(
        criteriaSet.productType,
        update(criteriaSet.criteria),
        criteriaSet,
      ),
    );
  };

  const handleAdDisplayModeChange = async (nextMode: AdDisplayMode) => {
    const previousMode = adDisplayMode;
    setAdDisplayMode(nextMode);
    setAdDisplayModeSaving(true);
    setStorageError(null);
    try {
      const response = await browser.runtime.sendMessage({
        type: 'AD_DISPLAY_MODE_CHANGED',
        mode: nextMode,
      });
      const parsed = adDisplayModeChangedResponseSchema.safeParse(response);
      if (!parsed.success || !parsed.data.ok) {
        throw new Error(
          'The background did not confirm the sponsored listing display setting.',
        );
      }
    } catch (cause) {
      console.error(
        '[ShopSift] Could not save sponsored listing display.',
        cause,
      );
      await logError(cause as Error, { context: 'saveAdDisplayMode' });
      setAdDisplayMode(previousMode);
      setStorageError(
        'Could not save sponsored listing display. Please try again.',
      );
    } finally {
      setAdDisplayModeSaving(false);
    }
  };

  const startNewChat = () => {
    setChatId(null);
    setMessages([]);
    setChatError(null);
    setRejectedInstallId(null);
    setCriterionInput('');
    if (criteriaSet) {
      void persistCriteriaSet(createCriteriaSet(criteriaSet.productType, []));
    }
  };

  const handleExportErrorLog = async () => {
    try {
      const stored = await browser.storage.local.get([
        'shopsiftErrorLog',
        'install',
      ]);
      const errorLog = (stored.shopsiftErrorLog ?? []) as Array<{
        timestamp: string;
        message: string;
        error?: string;
      }>;
      const parsedInstall = apiCredentialsSchema.safeParse(stored.install);
      const exportData = {
        timestamp: new Date().toISOString(),
        extensionVersion: browser.runtime.getManifest().version,
        installId: parsedInstall.success ? parsedInstall.data.installId : '',
        errorLog,
      };
      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shopsift-error-log-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (cause) {
      console.error('[ShopSift] Could not export error log.', cause);
      await logError(cause as Error, { context: 'exportErrorLog' });
      setStorageError('Could not export error log. Please try again.');
    }
  };

  const handleCheckMore = async () => {
    if (activeTabId === null || !isAmazonSearch) return;
    setCheckingMore(true);
    setCheckMoreError(null);
    try {
      const response = await browser.tabs.sendMessage(activeTabId, {
        type: 'CHECK_MORE_PRODUCTS',
      });
      if (!messageAckResponseSchema.parse(response).ok) {
        throw new Error('No deferred listings are ready to check.');
      }
    } catch (cause) {
      console.error('[ShopSift] Could not check more listings.', cause);
      setCheckMoreError(
        'Could not start more checks. Wait for current checks or any Amazon verification cooldown to finish, then try again.',
      );
    } finally {
      setCheckingMore(false);
    }
  };

  const remaining = remainingChatQuota(quota);
  const scrollToChecklist = () =>
    checklistItemsRef.current?.scrollTo({
      behavior: 'smooth',
      top: 0,
    });
  const scrollToChat = () =>
    chatEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end',
    });
  const chatSection = (
    <section
      key="chat-section"
      aria-labelledby="chat-heading"
      className="scroll-mt-12 border-b border-slate-200 p-4"
      aria-live="polite"
    >
      <h2 id="chat-heading" className="text-sm font-semibold text-slate-500">
        Chat
      </h2>
      <div className="mt-3 flex flex-col gap-3">
        {loading ? (
          <p className="text-sm text-slate-500">
            Loading your saved advisor data…
          </p>
        ) : messages.length === 0 ? (
          <p className="rounded-lg bg-white p-3 text-sm text-slate-600">
            Tell me what you are shopping for, and I’ll help turn your needs
            into a checklist.
          </p>
        ) : (
          messages.map((message, index) => (
            <article
              key={`${message.at}-${index}`}
              className={`max-w-[90%] rounded-lg p-3 text-sm ${
                message.role === 'user'
                  ? 'self-end bg-teal-700 text-white'
                  : 'self-start border border-slate-200 bg-white text-slate-800'
              }`}
            >
              {message.content}
            </article>
          ))
        )}
        {chatError && (
          <p
            className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
            role="alert"
          >
            {chatError}
          </p>
        )}
        {rejectedInstallId && (
          <button
            type="button"
            className="rounded border border-amber-700 px-3 py-2 text-sm text-amber-900 disabled:opacity-50"
            disabled={chatSending}
            onClick={() => void reconnectInstall()}
          >
            Reconnect advisor
          </button>
        )}
        {storageError && (
          <p
            className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
            role="alert"
          >
            {storageError}
          </p>
        )}
        <div ref={chatEndRef} aria-hidden="true" />
      </div>
    </section>
  );
  const checklistSection = (
    <section
      key="checklist-section"
      id="checklist-panel"
      aria-labelledby="criteria-heading"
      className="flex h-[35%] min-h-[140px] shrink-0 flex-col border-t border-slate-200 bg-white"
    >
      <h2
        id="criteria-heading"
        className="shrink-0 px-4 pt-3 text-base font-semibold"
      >
        Your checklist
        {currentChecklistCount > 0 && (
          <span className="ml-2 text-sm font-normal text-slate-500">
            {currentChecklistCount}{' '}
            {currentChecklistCount === 1 ? 'item' : 'items'}
          </span>
        )}
      </h2>
      <div
        id="checklist-items"
        ref={checklistItemsRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-3"
      >
        {!criteriaSet || criteriaSet.criteria.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Your advisor will suggest checkable criteria here.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {criteriaSet.criteria.map((criterion) => (
              <li
                key={criterion.id}
                data-criterion-hash={criterionHashes[criterion.id]}
                className="flex items-start gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={criterion.ticked}
                  aria-label={`Use criterion: ${criterion.label}`}
                  onChange={() =>
                    updateCriteria((criteria) =>
                      criteria.map((item) =>
                        item.id === criterion.id
                          ? { ...item, ticked: !item.ticked }
                          : item,
                      ),
                    )
                  }
                  className="mt-1 size-4 accent-teal-700"
                />
                <span className="min-w-0 flex-1">{criterion.label}</span>
                <button
                  type="button"
                  aria-pressed={criterion.importance === 'must'}
                  aria-label={`${criterion.importance === 'must' ? 'Must-have' : 'Nice-to-have'}: ${criterion.label}`}
                  onClick={() =>
                    updateCriteria((criteria) =>
                      criteria.map((item) =>
                        item.id === criterion.id
                          ? {
                              ...item,
                              importance:
                                item.importance === 'must' ? 'nice' : 'must',
                            }
                          : item,
                      ),
                    )
                  }
                  className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700"
                >
                  {criterion.importance}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${criterion.label}`}
                  onClick={() =>
                    updateCriteria((criteria) =>
                      criteria.filter((item) => item.id !== criterion.id),
                    )
                  }
                  className="px-1 text-slate-500 hover:text-red-700"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={handleCriterionSubmit} className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor="add-criterion">
            Add criterion
          </label>
          <input
            id="add-criterion"
            value={criterionInput}
            onChange={(event) => setCriterionInput(event.currentTarget.value)}
            placeholder="Add a criterion"
            maxLength={500}
            disabled={loading || chatSending}
            className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={loading || chatSending || !criterionInput.trim()}
            className="rounded border border-teal-700 px-3 py-2 text-sm text-teal-800 disabled:opacity-50"
          >
            Add
          </button>
        </form>
      </div>
    </section>
  );
  const settingsPanel = (
    <>
      <section
        aria-labelledby="specs-status-heading"
        className="rounded-lg border border-slate-200 p-3"
      >
        <h2 id="specs-status-heading" className="text-sm font-semibold">
          Product specifications
        </h2>
        <p className="mt-2 text-sm text-slate-600" aria-live="polite">
          {specsStatus
            ? specsStatus.loading > 0
              ? `Checking ${specsStatus.loading} visible listing${specsStatus.loading === 1 ? '' : 's'}…`
              : 'Visible listing checks are complete.'
            : 'Open an Amazon search page to check visible listings.'}
        </p>
        {specsStatus && (
          <p className="mt-1 text-xs text-slate-500">
            {specsStatus.verified} verified · {specsStatus.unverified}{' '}
            unverified
          </p>
        )}
        {scoreCount !== null && (
          <p className="mt-1 text-xs text-slate-500" aria-live="polite">
            Fit scores ready for {scoreCount} visible listing
            {scoreCount === 1 ? '' : 's'}.
          </p>
        )}
        {Boolean(specsStatus?.deferred) && (
          <>
            <p className="mt-2 text-xs text-slate-600">
              {specsStatus?.deferred} listing(s) are waiting because the
              automatic fetch limit was reached.
            </p>
            <button
              type="button"
              onClick={() => void handleCheckMore()}
              disabled={
                checkingMore || specsStatus?.loading !== 0 || !isAmazonSearch
              }
              className="mt-2 rounded border border-teal-700 px-3 py-2 text-sm text-teal-800 disabled:opacity-50"
            >
              Check up to 5 more listings
            </button>
            <p className="mt-1 text-xs text-slate-500">
              This makes up to 5 more Amazon product-page requests.
            </p>
          </>
        )}
        {checkMoreError && (
          <p role="alert" className="mt-2 text-sm text-red-800">
            {checkMoreError}
          </p>
        )}
      </section>
      <section
        aria-labelledby="feedback-heading"
        className="mt-3 rounded-lg border border-slate-200 p-3"
      >
        <h2 id="feedback-heading" className="text-sm font-semibold">
          Diagnostics
        </h2>
        <div className="mt-2 space-y-2">
          <button
            type="button"
            onClick={handleExportErrorLog}
            className="w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Export error log
          </button>
        </div>
      </section>
    </>
  );

  return (
    <main className="flex h-screen min-h-0 flex-col overflow-hidden bg-slate-50 text-slate-900">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/icons/shopsift-32.png"
              alt=""
              aria-hidden="true"
              width="32"
              height="32"
              className="size-8 rounded"
            />
            <div className="min-w-0">
              <h1 className="text-xl font-semibold">ShopSift</h1>
              <p className="truncate text-sm text-slate-600">
                {productType
                  ? `Advisor for ${productType}`
                  : 'Your neutral shopping advisor'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
              onClick={startNewChat}
              disabled={chatSending}
            >
              New chat
            </button>
            <details className="relative">
              <summary
                aria-label="Settings"
                title="Settings"
                className="flex size-9 cursor-pointer list-none items-center justify-center rounded border border-slate-300 text-slate-700 hover:bg-slate-100 [&::-webkit-details-marker]:hidden"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  className="size-5"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12.22 2h-.44a2 2 0 0 0-1.99 1.72l-.26 1.89a8.3 8.3 0 0 0-1.43.83l-1.8-.72a2 2 0 0 0-2.45.92l-.22.38a2 2 0 0 0 .47 2.57l1.48 1.23a8.3 8.3 0 0 0 0 1.66L4.1 13.71a2 2 0 0 0-.47 2.57l.22.38a2 2 0 0 0 2.45.92l1.8-.72c.44.34.92.62 1.43.83l.26 1.89A2 2 0 0 0 11.78 22h.44a2 2 0 0 0 1.99-1.72l.26-1.89c.51-.21.99-.49 1.43-.83l1.8.72a2 2 0 0 0 2.45-.92l.22-.38a2 2 0 0 0-.47-2.57l-1.48-1.23a8.3 8.3 0 0 0 0-1.66l1.48-1.23a2 2 0 0 0 .47-2.57l-.22-.38a2 2 0 0 0-2.45-.92l-1.8.72a8.3 8.3 0 0 0-1.43-.83l-.26-1.89A2 2 0 0 0 12.22 2Z"
                  />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <span className="sr-only">Settings</span>
              </summary>
              <div className="absolute right-0 top-full z-30 mt-2 max-h-[min(70vh,32rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 shadow-xl">
                {settingsPanel}
              </div>
            </details>
          </div>
        </div>
        <div
          aria-label="Sponsored listings"
          className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
          role="group"
        >
          <button
            type="button"
            aria-pressed={adDisplayMode === 'mark'}
            disabled={adDisplayModeLoading || adDisplayModeSaving}
            onClick={() => void handleAdDisplayModeChange('mark')}
            className={`rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50 ${
              adDisplayMode === 'mark'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            Mark ads
          </button>
          <button
            type="button"
            aria-pressed={adDisplayMode === 'remove'}
            disabled={adDisplayModeLoading || adDisplayModeSaving}
            onClick={() => void handleAdDisplayModeChange('remove')}
            className={`rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50 ${
              adDisplayMode === 'remove'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            Remove ads
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500" aria-live="polite">
          {remaining === null
            ? `${quota?.limit ?? DEFAULT_CHAT_LIMIT} advisor chats per month`
            : `${remaining} advisor chat${remaining === 1 ? '' : 's'} left this month`}
        </p>
      </header>

      {!isAmazonSearch && (
        <p className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          Open an Amazon search to start.
        </p>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <nav
            aria-label="Panel sections"
            className="sticky top-0 z-10 flex gap-2 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur"
          >
            <button
              type="button"
              onClick={scrollToChecklist}
              className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-800"
            >
              Checklist
              {currentChecklistCount > 0 && ` (${currentChecklistCount})`}
            </button>
            <button
              type="button"
              onClick={scrollToChat}
              className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-800"
            >
              Chat
            </button>
          </nav>
          {chatSection}
        </div>

        <form
          onSubmit={handleChatSubmit}
          className="shrink-0 border-t border-slate-200 bg-white p-3 shadow-sm"
        >
          <label className="sr-only" htmlFor="advisor-message">
            Message ShopSift
          </label>
          <div className="flex gap-2">
            <input
              id="advisor-message"
              value={chatInput}
              onChange={(event) => setChatInput(event.currentTarget.value)}
              placeholder="What are you looking for?"
              maxLength={4_000}
              disabled={loading || chatSending}
              className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 text-sm focus:border-teal-700 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || chatSending || !chatInput.trim()}
              className="rounded bg-teal-700 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {chatSending ? 'Thinking…' : 'Send'}
            </button>
          </div>
        </form>
        {checklistSection}
      </div>
    </main>
  );
}

function isAmazonSearchUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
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

function latestChatTimestamp(chat: { messages: ChatMessage[] }): number {
  const latest = chat.messages.at(-1)?.at;
  return latest ? Date.parse(latest) : 0;
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('The side panel root element is missing.');

createRoot(rootElement).render(<AdvisorPanel />);
