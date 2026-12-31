import type {
  AppSettings,
  AssistantPreset,
  ChatMessage,
  Conversation,
  ConversationOverrides,
  ExportBackup,
  MemoryItem,
  MemoryScope,
  MessageAttachment,
  ModelOption,
  ProviderConfig,
  RedactionLogEntry,
  RequestLogEntry,
} from "../types";
import {
  DEFAULT_MEMORY_SETTINGS,
  formatMemoriesForPrompt,
} from "../lib/memory";
import {
  DEFAULT_ASSISTANTS,
  DEFAULT_PROVIDERS,
  DEFAULT_SETTINGS,
  ACCENT_PALETTES,
  createId,
  getModelDisplayName,
} from "../lib/defaults";
import { streamChatCompletion, type GithubUpdateResult } from "../lib/api";
import { detectMediaModelKind } from "../lib/mediaGen";
import { mergeShortcutSettings } from "../lib/shortcuts";
import {
  buildContextualSearchQuery,
  formatCurrentLocalDateTime,
  formatSearchContextForPrompt,
  performWebSearch,
} from "../lib/webSearch";
import { SOUND_OPTIONS, playCompletionSound } from "../lib/sound";
import {
  decryptSecret,
  encryptSecret,
  getCachedCiphertext,
  isEncryptedSecret,
  isVaultActive,
} from "../lib/keyVault";
import {
  IDB_IMAGE_PREFIX,
  deleteImages,
  getImage,
  isIdbImageRef,
  putImage,
} from "../lib/imageStore";

export type SettingsTab =
  | "providers"
  | "assistants"
  | "memory"
  | "appearance"
  | "proxy"
  | "privacy"
  | "usage"
  | "shortcuts"
  | "general"
  | "about";

export type ActiveView = "chat" | "redaction";

const STORAGE_KEY = "aichat-storage-v1";

const activeControllers = new Map<string, AbortController>();
let pendingPersistValue: string | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let encryptingInFlight = false;

function isValidAccentColor(
  value: unknown
): value is AppSettings["accentColor"] {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(ACCENT_PALETTES, value)
  );
}

function isValidSoundStyle(value: unknown): value is AppSettings["soundStyle"] {
  return (
    typeof value === "string" &&
    SOUND_OPTIONS.some((opt) => opt.value === value)
  );
}

function collectImageIds(messages: ChatMessage[]): string[] {
  const ids: string[] = [];
  for (const m of messages) {
    for (const a of m.attachments || []) {
      if (a.id && a.kind !== "text" && a.kind !== "archive" && a.dataUrl) {
        ids.push(a.id);
      }
    }
  }
  return ids;
}

function hasProxyCredentials(raw: string): boolean {
  if (!raw || isEncryptedSecret(raw)) return false;
  try {
    const u = new URL(raw.includes("://") ? raw : `http://${raw}`);
    return Boolean(u.username || u.password);
  } catch {
    return raw.includes("@");
  }
}

function sanitizeErrorSummary(msg: string): string {
  return msg
    .replace(
      /\b(?:sk|pk|rk|key|sess|api)[-_][a-zA-Z0-9_-]{8,}\b/gi,
      "[REDACTED]"
    )
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(
      /([?&](?:key|api_key|token|access_token)=)[^&\s]+/gi,
      "$1[REDACTED]"
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function makeTitleFromText(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "新对话";
  return cleaned.length > 28 ? `${cleaned.slice(0, 28)}…` : cleaned;
}

export interface ChatState {
  conversations: Conversation[];
  activeConversationId: string | null;
  providers: ProviderConfig[];
  assistants: AssistantPreset[];
  settings: AppSettings;
  streamingConversationIds: Record<string, boolean>;
  streamingThinkingIds: Record<string, boolean>;
  activeView: ActiveView;
  redactionLogs: RedactionLogEntry[];
  requestLogs: RequestLogEntry[];
  memories: MemoryItem[];
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  drafts: Record<string, string>;
  storageError: string | null;
  vaultActive: boolean;
  availableUpdate: GithubUpdateResult | null;
  updateDismissedVersion: string | null;
}

export const chat = $state<ChatState>({
  conversations: [],
  activeConversationId: null,
  providers: DEFAULT_PROVIDERS,
  assistants: DEFAULT_ASSISTANTS,
  settings: DEFAULT_SETTINGS,
  streamingConversationIds: {},
  streamingThinkingIds: {},
  activeView: "chat",
  redactionLogs: [],
  requestLogs: [],
  memories: [],
  settingsOpen: false,
  settingsTab: "providers",
  drafts: {},
  storageError: null,
  vaultActive: false,
  availableUpdate: null,
  updateDismissedVersion: null,
});

export function getState(): ChatState {
  return chat;
}

function setStorageError(msg: string | null): void {
  chat.storageError = msg;
}

/* ------------------------------------------------------------------ */
/* Persistence (debounced localStorage with secret encryption)        */
/* ------------------------------------------------------------------ */

function transformStoredJsonForEncryption(raw: string): {
  json: string;
  needsAsyncEncrypt: boolean;
  imagesToPersist: Array<{ id: string; dataUrl: string }>;
} {
  try {
    const parsed = JSON.parse(raw) as {
      state?: {
        providers?: ProviderConfig[];
        conversations?: Conversation[];
        settings?: AppSettings;
      };
    };
    const providers = parsed?.state?.providers;
    const conversations = parsed?.state?.conversations;
    let needsAsyncEncrypt = false;
    let changed = false;
    const imagesToPersist: Array<{ id: string; dataUrl: string }> = [];

    const nextProviders = Array.isArray(providers)
      ? providers.map((p) => {
          if (!p || !p.apiKey || isEncryptedSecret(p.apiKey)) return p;
          const cached = getCachedCiphertext(p.apiKey);
          if (cached && cached !== p.apiKey) {
            changed = true;
            return { ...p, apiKey: cached };
          }
          // Never write plaintext apiKey to localStorage, even for 1ms
          needsAsyncEncrypt = true;
          changed = true;
          return { ...p, apiKey: "" };
        })
      : providers;

    const nextConversations = Array.isArray(conversations)
      ? conversations.map((c) => {
          if (!c || !Array.isArray(c.messages)) return c;
          let convChanged = false;
          const nextMsgs = c.messages.map((m) => {
            if (
              !m ||
              !Array.isArray(m.attachments) ||
              m.attachments.length === 0
            )
              return m;
            let msgChanged = false;
            const nextAtts = m.attachments.map((a) => {
              if (
                a &&
                a.id &&
                a.kind !== "text" &&
                a.kind !== "archive" &&
                typeof a.dataUrl === "string" &&
                a.dataUrl.startsWith("data:image/")
              ) {
                imagesToPersist.push({ id: a.id, dataUrl: a.dataUrl });
                msgChanged = true;
                convChanged = true;
                changed = true;
                return { ...a, dataUrl: `${IDB_IMAGE_PREFIX}${a.id}` };
              }
              return a;
            });
            return msgChanged ? { ...m, attachments: nextAtts } : m;
          });
          return convChanged ? { ...c, messages: nextMsgs } : c;
        })
      : conversations;

    let nextSettings = parsed?.state?.settings;
    const rawCustomTerms = nextSettings?.privacy?.customTerms;
    if (rawCustomTerms && !isEncryptedSecret(rawCustomTerms)) {
      const cachedTerms = getCachedCiphertext(rawCustomTerms);
      if (cachedTerms && cachedTerms !== rawCustomTerms) {
        changed = true;
        nextSettings = {
          ...nextSettings!,
          privacy: { ...nextSettings!.privacy, customTerms: cachedTerms },
        };
      } else {
        needsAsyncEncrypt = true;
        changed = true;
        nextSettings = {
          ...nextSettings!,
          privacy: { ...nextSettings!.privacy, customTerms: "" },
        };
      }
    }

    const rawProxyUrl = nextSettings?.proxyUrl ?? "";
    if (hasProxyCredentials(rawProxyUrl)) {
      const cachedProxy = getCachedCiphertext(rawProxyUrl);
      if (cachedProxy && cachedProxy !== rawProxyUrl) {
        changed = true;
        nextSettings = { ...nextSettings!, proxyUrl: cachedProxy };
      } else {
        needsAsyncEncrypt = true;
        changed = true;
        nextSettings = { ...nextSettings!, proxyUrl: "" };
      }
    }

    if (nextSettings?.webSearch) {
      const wsKeyFields = ["customApiKey", "tavilyApiKey"] as const;
      const wsPatch: Record<string, string> = {};
      let wsChanged = false;
      for (const field of wsKeyFields) {
        const val = nextSettings.webSearch[field] ?? "";
        if (val && !isEncryptedSecret(val)) {
          const cached = getCachedCiphertext(val);
          if (cached && cached !== val) {
            wsPatch[field] = cached;
            wsChanged = true;
          } else {
            needsAsyncEncrypt = true;
            wsPatch[field] = "";
            wsChanged = true;
          }
        }
      }
      if (wsChanged) {
        changed = true;
        nextSettings = {
          ...nextSettings,
          webSearch: { ...nextSettings.webSearch, ...wsPatch },
        };
      }
    }

    if (!changed) return { json: raw, needsAsyncEncrypt, imagesToPersist };
    return {
      json: JSON.stringify({
        ...parsed,
        state: {
          ...parsed.state,
          providers: nextProviders,
          conversations: nextConversations,
          settings: nextSettings,
        },
      }),
      needsAsyncEncrypt,
      imagesToPersist,
    };
  } catch {
    return { json: raw, needsAsyncEncrypt: false, imagesToPersist: [] };
  }
}

function writeRawPersistNow(raw: string): void {
  if (typeof window === "undefined") return;
  try {
    const { json, needsAsyncEncrypt, imagesToPersist } =
      transformStoredJsonForEncryption(raw);
    if (imagesToPersist.length > 0) {
      for (const img of imagesToPersist) {
        void putImage(img.id, img.dataUrl);
      }
    }
    window.localStorage.setItem(STORAGE_KEY, json);
    if (needsAsyncEncrypt) {
      void encryptAllSecretsInPlace();
    }
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === "QuotaExceededError" ||
        err.code === 22 ||
        err.code === 1014);
    const msg = isQuota
      ? "本地存储空间已满（可能是历史图片附件过多），新消息暂时无法保存。请导出备份并清理部分旧对话。"
      : "本地数据保存失败，请检查存储权限。";
    setStorageError(msg);
  }
}

export function flushPendingPersist(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (pendingPersistValue !== null) {
    const val = pendingPersistValue;
    pendingPersistValue = null;
    writeRawPersistNow(val);
  }
}

function schedulePersist(raw: string): void {
  pendingPersistValue = raw;
  if (persistTimer !== null) return;
  persistTimer = setTimeout(flushPendingPersist, 600);
}

function serializePersistedState(): string {
  return JSON.stringify({
    version: 1,
    state: {
      conversations: chat.conversations,
      activeConversationId: chat.activeConversationId,
      providers: chat.providers,
      assistants: chat.assistants,
      redactionLogs: chat.redactionLogs,
      requestLogs: chat.requestLogs,
      memories: chat.memories,
      drafts: chat.drafts,
      settings: chat.settings,
    },
  });
}

async function encryptAllSecretsInPlace(): Promise<void> {
  if (encryptingInFlight || typeof window === "undefined") return;
  encryptingInFlight = true;
  try {
    const active = await isVaultActive();
    if (!active) return;

    const encProviderEntries = await Promise.all(
      chat.providers.map(async (p) => {
        if (!p.apiKey) return [p.id, ""] as const;
        if (isEncryptedSecret(p.apiKey)) return [p.id, p.apiKey] as const;
        const cipher = await encryptSecret(p.apiKey);
        return [p.id, cipher] as const;
      })
    );
    const encMap = new Map(encProviderEntries);

    const rawTerms = chat.settings.privacy?.customTerms ?? "";
    const encTerms =
      rawTerms && !isEncryptedSecret(rawTerms)
        ? await encryptSecret(rawTerms)
        : rawTerms;

    const rawProxy = chat.settings.proxyUrl ?? "";
    const encProxy = hasProxyCredentials(rawProxy)
      ? await encryptSecret(rawProxy)
      : rawProxy;

    const encryptedSearchKeys = new Map<string, string>();
    for (const field of ["customApiKey", "tavilyApiKey"] as const) {
      const rawVal = chat.settings.webSearch?.[field] ?? "";
      if (rawVal && !isEncryptedSecret(rawVal)) {
        encryptedSearchKeys.set(field, await encryptSecret(rawVal));
      }
    }

    const latestRaw = window.localStorage.getItem(STORAGE_KEY);
    if (!latestRaw) return;
    const latestParsed = JSON.parse(latestRaw) as {
      state?: {
        providers?: ProviderConfig[];
        settings?: AppSettings;
      };
    };

    let changed = false;
    const finalProviders = (latestParsed.state?.providers || []).map((p) => {
      if (!p) return p;
      const target = encMap.get(p.id);
      if (target && isEncryptedSecret(target) && p.apiKey !== target) {
        changed = true;
        return { ...p, apiKey: target };
      }
      return p;
    });

    let finalSettings = latestParsed.state?.settings;
    if (
      finalSettings?.privacy &&
      encTerms &&
      isEncryptedSecret(encTerms) &&
      finalSettings.privacy.customTerms !== encTerms
    ) {
      changed = true;
      finalSettings = {
        ...finalSettings,
        privacy: { ...finalSettings.privacy, customTerms: encTerms },
      };
    }

    if (
      finalSettings &&
      encProxy &&
      isEncryptedSecret(encProxy) &&
      finalSettings.proxyUrl !== encProxy
    ) {
      changed = true;
      finalSettings = { ...finalSettings, proxyUrl: encProxy };
    }

    if (finalSettings?.webSearch && encryptedSearchKeys.size > 0) {
      const wsPatch: Record<string, string> = {};
      let wsChanged = false;
      for (const [field, encVal] of encryptedSearchKeys.entries()) {
        if (
          encVal &&
          isEncryptedSecret(encVal) &&
          (
            finalSettings.webSearch as unknown as Record<
              string,
              string | undefined
            >
          )[field] !== encVal
        ) {
          wsPatch[field] = encVal;
          wsChanged = true;
        }
      }
      if (wsChanged) {
        changed = true;
        finalSettings = {
          ...finalSettings,
          webSearch: { ...finalSettings.webSearch, ...wsPatch },
        };
      }
    }

    if (changed) {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...latestParsed,
          state: {
            ...latestParsed.state,
            providers: finalProviders,
            settings: finalSettings,
          },
        })
      );
    }
  } catch {
    // ignore background encryption error
  } finally {
    encryptingInFlight = false;
  }
}

async function hydrateStoredImages(): Promise<void> {
  try {
    let hasInlineLegacyImage = false;
    const refsToLoad: Array<{ id: string }> = [];

    for (const c of chat.conversations) {
      for (const m of c.messages) {
        for (const a of m.attachments || []) {
          if (a.kind === "text" || a.kind === "archive") continue;
          if (isIdbImageRef(a.dataUrl)) {
            refsToLoad.push({ id: a.dataUrl.slice(IDB_IMAGE_PREFIX.length) });
          } else if (a.dataUrl && a.dataUrl.startsWith("data:image/")) {
            hasInlineLegacyImage = true;
          }
        }
      }
    }

    if (refsToLoad.length > 0) {
      const loaded = new Map<string, string>();
      await Promise.all(
        refsToLoad.map(async ({ id }) => {
          const val = await getImage(id);
          if (val) loaded.set(id, val);
        })
      );
      if (loaded.size > 0) {
        chat.conversations = chat.conversations.map((c) => ({
          ...c,
          messages: c.messages.map((m) => {
            if (!m.attachments?.length) return m;
            let changed = false;
            const nextAtts = m.attachments.map((a) => {
              if (isIdbImageRef(a.dataUrl)) {
                const id = a.dataUrl.slice(IDB_IMAGE_PREFIX.length);
                const real = loaded.get(id);
                if (real) {
                  changed = true;
                  return { ...a, dataUrl: real };
                }
              }
              return a;
            });
            return changed ? { ...m, attachments: nextAtts } : m;
          }),
        }));
      }
    }

    if (hasInlineLegacyImage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) writeRawPersistNow(raw);
    }
  } catch {
    // ignore image hydration errors
  }
}

async function hydrateDecryptedApiKeys(): Promise<void> {
  await hydrateStoredImages();
  try {
    const active = await isVaultActive();
    const hasEncryptedKey = chat.providers.some(
      (p) => p.apiKey && isEncryptedSecret(p.apiKey)
    );
    const hasPlaintextKey = chat.providers.some(
      (p) => p.apiKey && !isEncryptedSecret(p.apiKey)
    );
    const storedTerms = chat.settings.privacy?.customTerms ?? "";
    const hasEncryptedTerms = Boolean(
      storedTerms && isEncryptedSecret(storedTerms)
    );
    const hasPlaintextTerms = Boolean(
      storedTerms && !isEncryptedSecret(storedTerms)
    );
    const storedProxy = chat.settings.proxyUrl ?? "";
    const hasEncryptedProxy = Boolean(
      storedProxy && isEncryptedSecret(storedProxy)
    );
    const hasPlaintextProxy = hasProxyCredentials(storedProxy);
    const searchKeyFields = ["customApiKey", "tavilyApiKey"] as const;
    const storedSearchKeys = searchKeyFields.map((field) => ({
      field,
      value: chat.settings.webSearch?.[field] ?? "",
    }));
    const hasEncryptedSearchKey = storedSearchKeys.some((k) =>
      Boolean(k.value && isEncryptedSecret(k.value))
    );
    const hasPlaintextSearchKey = storedSearchKeys.some((k) =>
      Boolean(k.value && !isEncryptedSecret(k.value))
    );

    let nextProviders = chat.providers;
    let nextSettings = chat.settings;
    let shouldPatch = false;

    if (hasEncryptedKey && active) {
      nextProviders = await Promise.all(
        chat.providers.map(async (p) => {
          if (!p.apiKey || !isEncryptedSecret(p.apiKey)) return p;
          const plain = await decryptSecret(p.apiKey);
          return plain !== p.apiKey ? { ...p, apiKey: plain } : p;
        })
      );
      shouldPatch = true;
    }

    if (hasEncryptedTerms && active) {
      const plainTerms = await decryptSecret(storedTerms);
      nextSettings = {
        ...nextSettings,
        privacy: { ...nextSettings.privacy, customTerms: plainTerms },
      };
      shouldPatch = true;
    }

    if (hasEncryptedProxy && active) {
      const plainProxy = await decryptSecret(storedProxy);
      nextSettings = { ...nextSettings, proxyUrl: plainProxy };
      shouldPatch = true;
    }

    if (hasEncryptedSearchKey && active && nextSettings.webSearch) {
      const wsPatch: Record<string, string> = {};
      for (const { field, value } of storedSearchKeys) {
        if (value && isEncryptedSecret(value)) {
          wsPatch[field] = await decryptSecret(value);
        }
      }
      if (Object.keys(wsPatch).length > 0) {
        nextSettings = {
          ...nextSettings,
          webSearch: { ...nextSettings.webSearch, ...wsPatch },
        };
        shouldPatch = true;
      }
    }

    if (shouldPatch) {
      chat.providers = nextProviders;
      chat.settings = nextSettings;
    }
    chat.vaultActive = active;

    if (
      (hasPlaintextKey ||
        hasPlaintextTerms ||
        hasPlaintextProxy ||
        hasPlaintextSearchKey) &&
      active
    ) {
      await encryptAllSecretsInPlace();
    }
  } catch {
    // keep app usable even if vault fails
  }
}

/* ------------------------------------------------------------------ */
/* Storage hydration & migration                                      */
/* ------------------------------------------------------------------ */

function mergePersistedState(raw: string): void {
  let persisted: Partial<ChatState> | null = null;
  try {
    const parsed = JSON.parse(raw) as {
      state?: Partial<ChatState>;
    } & Partial<ChatState>;
    persisted = parsed?.state ?? (parsed as Partial<ChatState>);
  } catch {
    return;
  }
  if (!persisted) return;

  const validConversations = Array.isArray(persisted.conversations)
    ? persisted.conversations.filter((c): c is Conversation =>
        Boolean(
          c &&
            typeof c === "object" &&
            typeof c.id === "string" &&
            Array.isArray(c.messages)
        )
      )
    : chat.conversations;

  const validProviders =
    Array.isArray(persisted.providers) && persisted.providers.length > 0
      ? persisted.providers.filter((p): p is ProviderConfig =>
          Boolean(
            p &&
              typeof p === "object" &&
              typeof p.id === "string" &&
              Array.isArray(p.models)
          )
        )
      : chat.providers;

  const RETIRED_DEFAULT_PROVIDER_IDS = new Set([
    "moonshot",
    "zhipu",
    "dashscope",
    "volcengine",
    "minimax",
    "mistral",
    "groq",
  ]);
  const persistedSchemaVer = persisted.settings?.providersSchemaVersion ?? 1;
  let mergedProviders =
    validProviders.length > 0 ? [...validProviders] : [...chat.providers];
  if (persistedSchemaVer < 3) {
    mergedProviders = mergedProviders.filter(
      (p) =>
        !RETIRED_DEFAULT_PROVIDER_IDS.has(p.id) ||
        Boolean(p.isCustom) ||
        Boolean(p.enabled) ||
        Boolean(p.apiKey && p.apiKey.trim())
    );
    const existingIds = new Set(mergedProviders.map((p) => p.id));
    for (const def of DEFAULT_PROVIDERS) {
      if (!existingIds.has(def.id)) mergedProviders.push(def);
    }
  }

  const validAssistants =
    Array.isArray(persisted.assistants) && persisted.assistants.length > 0
      ? persisted.assistants
      : chat.assistants;
  const validLogs = Array.isArray(persisted.redactionLogs)
    ? persisted.redactionLogs
    : [];
  const validRequestLogs = Array.isArray(persisted.requestLogs)
    ? persisted.requestLogs.slice(0, 500)
    : [];
  const validMemories = Array.isArray(persisted.memories)
    ? persisted.memories
    : [];
  const savedSettings = persisted.settings || ({} as Partial<AppSettings>);
  const savedWs = (savedSettings.webSearch || {}) as Record<string, unknown>;
  const rawEngine = String((savedWs as { engine?: string }).engine || "bing");

  const webSearch = (() => {
    const base = { ...DEFAULT_SETTINGS.webSearch!, ...savedWs };
    const validEngines = new Set(["exa", "bing", "custom"]);
    if (!validEngines.has(rawEngine)) {
      if (rawEngine === "tavily" && base.tavilyApiKey) {
        return {
          ...base,
          engine: "custom" as const,
          customUrl: base.customUrl || "https://api.tavily.com/search",
          customApiKey: base.customApiKey || base.tavilyApiKey,
        };
      }
      if (rawEngine === "searxng" && base.searxngUrl) {
        return {
          ...base,
          engine: "custom" as const,
          customUrl:
            base.customUrl || `${base.searxngUrl.replace(/\/+$/, "")}/search`,
        };
      }
      return { ...base, engine: "exa" as const };
    }
    return base;
  })();

  chat.conversations = validConversations;
  if (
    typeof persisted.activeConversationId === "string" ||
    persisted.activeConversationId === null
  ) {
    chat.activeConversationId = persisted.activeConversationId;
  }
  chat.providers = mergedProviders;
  chat.assistants = validAssistants;
  chat.redactionLogs = validLogs;
  chat.requestLogs = validRequestLogs;
  chat.memories = validMemories;
  chat.drafts =
    persisted.drafts && typeof persisted.drafts === "object"
      ? persisted.drafts
      : {};
  chat.settings = {
    ...chat.settings,
    ...savedSettings,
    accentColor: isValidAccentColor(savedSettings.accentColor)
      ? savedSettings.accentColor
      : DEFAULT_SETTINGS.accentColor,
    soundStyle: isValidSoundStyle(savedSettings.soundStyle)
      ? savedSettings.soundStyle
      : DEFAULT_SETTINGS.soundStyle,
    providersSchemaVersion: 3,
    autoCheckUpdate: savedSettings.autoCheckUpdate === true,
    trayIconEnabled: savedSettings.trayIconEnabled === true,
    webSearch,
    privacy: {
      ...DEFAULT_SETTINGS.privacy,
      ...(savedSettings.privacy || {}),
    },
    memory: {
      ...DEFAULT_MEMORY_SETTINGS,
      ...(savedSettings.memory || {}),
    },
    shortcuts: mergeShortcutSettings(savedSettings.shortcuts),
  };
}

export function hydrateStore(): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) mergePersistedState(raw);
  } catch {
    // ignore storage access issues
  }
  void hydrateDecryptedApiKeys();
}

let persistenceStarted = false;

export function startPersistence(): () => void {
  if (persistenceStarted || typeof window === "undefined") return () => {};
  persistenceStarted = true;
  const stop = $effect.root(() => {
    $effect(() => {
      const raw = serializePersistedState();
      schedulePersist(raw);
    });
  });
  window.addEventListener("pagehide", flushPendingPersist);
  window.addEventListener("beforeunload", flushPendingPersist);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushPendingPersist();
  });
  return () => {
    stop();
    persistenceStarted = false;
  };
}

/* ------------------------------------------------------------------ */
/* Streaming                                                          */
/* ------------------------------------------------------------------ */

function resolveProviderAndModel(
  conv?: Conversation
): { provider: ProviderConfig; model: string } | null {
  const enabled = chat.providers.filter(
    (p) => p.enabled && p.models.length > 0
  );
  if (enabled.length === 0) return null;

  const targetProviderId = conv?.providerId || chat.settings.activeProviderId;
  const targetModel = conv?.model || chat.settings.activeModel;

  const matchedProvider = enabled.find((p) => p.id === targetProviderId);
  if (matchedProvider) {
    const model = matchedProvider.models.includes(targetModel)
      ? targetModel
      : matchedProvider.models[0];
    return { provider: matchedProvider, model };
  }

  const fallback = enabled[0];
  return { provider: fallback, model: fallback.models[0] };
}

function patchAssistantMessage(
  conversationId: string,
  assistantMessageId: string,
  patch: Partial<ChatMessage>
): void {
  const conv = chat.conversations.find((c) => c.id === conversationId);
  if (!conv) return;
  const msg = conv.messages.find((m) => m.id === assistantMessageId);
  if (!msg) return;
  Object.assign(msg, patch);
  conv.updatedAt = Date.now();
}

async function runStreamForConversation(
  conversationId: string,
  historyBeforeAssistant: ChatMessage[],
  assistantMessageId: string,
  provider: ProviderConfig,
  model: string,
  assistant: AssistantPreset | undefined
): Promise<void> {
  const previous = activeControllers.get(conversationId);
  if (previous) previous.abort();

  const controller = new AbortController();
  activeControllers.set(conversationId, controller);

  const startedAt = Date.now();
  let thinkingStartAt: number | null = null;
  let thinkingDurationMs: number | undefined;
  let pendingDelta: {
    content: string;
    reasoning: string;
    isThinking: boolean;
  } | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const clearFlushTimer = () => {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  };

  const flushPendingDelta = () => {
    clearFlushTimer();
    if (!pendingDelta) return;
    const { content, reasoning, isThinking } = pendingDelta;
    pendingDelta = null;

    const conv = chat.conversations.find((c) => c.id === conversationId);
    const msg = conv?.messages.find((m) => m.id === assistantMessageId);
    if (conv && msg) {
      msg.content = content;
      msg.reasoning = reasoning || undefined;
      msg.reasoningDurationMs = thinkingDurationMs;
      conv.updatedAt = Date.now();
    }
    if (Boolean(chat.streamingThinkingIds[assistantMessageId]) !== isThinking) {
      chat.streamingThinkingIds[assistantMessageId] = isThinking;
    }
  };

  const scheduleDeltaFlush = () => {
    if (flushTimer !== null) return;
    flushTimer = setTimeout(flushPendingDelta, 32);
  };

  chat.streamingConversationIds[conversationId] = true;
  chat.streamingThinkingIds[assistantMessageId] = false;

  try {
    const settings = chat.settings;
    const lastUserMsg = [...historyBeforeAssistant]
      .reverse()
      .find((m) => m.role === "user");
    const logEntryId = createId();
    const logTimestamp = Date.now();
    const requestOpts = {
      proxy: {
        mode: settings.proxyMode ?? "none",
        url: settings.proxyUrl ?? "",
        bypass: settings.proxyBypass ?? "localhost,127.0.0.1,::1",
      },
      privacy: settings.privacy ?? DEFAULT_SETTINGS.privacy,
      reasoningEffort: settings.reasoningEffort ?? "auto",
    };

    const extraPromptParts: string[] = [];
    const currentConv = chat.conversations.find((c) => c.id === conversationId);
    const convOverrides = currentConv?.overrides;

    const memoryBlock = formatMemoriesForPrompt(
      chat.memories,
      settings.memory,
      assistant?.id ?? currentConv?.assistantId ?? settings.activeAssistantId
    );
    if (memoryBlock) extraPromptParts.push(memoryBlock);

    const webSearchCfg = settings.webSearch ?? DEFAULT_SETTINGS.webSearch;
    const isMediaModel =
      provider.protocol === "openai" && detectMediaModelKind(model) !== null;
    let addedSearchPrompt = false;
    if (
      webSearchCfg?.enabled &&
      !isMediaModel &&
      lastUserMsg?.content?.trim()
    ) {
      const lastUserIdx = historyBeforeAssistant.lastIndexOf(lastUserMsg);
      const previousUserPrompts = historyBeforeAssistant
        .slice(
          0,
          lastUserIdx >= 0 ? lastUserIdx : historyBeforeAssistant.length
        )
        .filter((m) => m.role === "user" && m.content?.trim())
        .map((m) => m.content);
      const contextualQuery = buildContextualSearchQuery(
        lastUserMsg.content,
        previousUserPrompts
      );
      const searchMeta = await performWebSearch(
        contextualQuery || lastUserMsg.content,
        webSearchCfg,
        requestOpts,
        settings.privacy ?? DEFAULT_SETTINGS.privacy,
        controller.signal
      );
      patchAssistantMessage(conversationId, assistantMessageId, {
        webSearch: searchMeta,
      });
      const searchLog: RequestLogEntry = {
        id: createId(),
        timestamp: Date.now(),
        kind: "search",
        status: searchMeta.error ? "error" : "success",
        engine: searchMeta.engine,
        durationMs: Math.max(0, Math.round(searchMeta.durationMs || 0)),
        errorSummary: searchMeta.error
          ? sanitizeErrorSummary(searchMeta.error)
          : undefined,
      };
      chat.requestLogs = [searchLog, ...chat.requestLogs].slice(0, 500);
      extraPromptParts.push(formatSearchContextForPrompt(searchMeta));
      addedSearchPrompt = true;
    }

    if (!isMediaModel && !addedSearchPrompt) {
      extraPromptParts.push(`当前本机时间：${formatCurrentLocalDateTime()}。`);
    }

    const effectiveAssistant: AssistantPreset | undefined = convOverrides
      ? {
          ...(assistant ?? {
            id: "override",
            name: "Custom",
            description: "",
            systemPrompt: "",
            temperature: 0.7,
          }),
          ...(convOverrides.systemPrompt !== undefined &&
          convOverrides.systemPrompt.trim() !== ""
            ? { systemPrompt: convOverrides.systemPrompt }
            : {}),
          ...(convOverrides.temperature !== undefined
            ? { temperature: convOverrides.temperature }
            : {}),
          ...(convOverrides.topP !== undefined
            ? { topP: convOverrides.topP }
            : {}),
          ...(convOverrides.maxTokens !== undefined
            ? { maxTokens: convOverrides.maxTokens }
            : {}),
        }
      : assistant;
    const effectiveMaxContext =
      convOverrides?.maxContextMessages !== undefined
        ? convOverrides.maxContextMessages
        : settings.maxContextMessages;
    const extraSystemPrompt =
      extraPromptParts.length > 0 ? extraPromptParts.join("\n\n") : undefined;

    const result = await streamChatCompletion(
      provider,
      model,
      effectiveAssistant,
      historyBeforeAssistant,
      effectiveMaxContext,
      {
        ...requestOpts,
        extraSystemPrompt,
      },
      {
        signal: controller.signal,
        onRedactionLog: (payload) => {
          const fullEntry: RedactionLogEntry = {
            ...payload,
            id: logEntryId,
            timestamp: logTimestamp,
            conversationId,
          };
          const existingIdx = chat.redactionLogs.findIndex(
            (l) => l.id === logEntryId
          );
          if (existingIdx !== -1) {
            chat.redactionLogs[existingIdx] = fullEntry;
          } else {
            chat.redactionLogs = [fullEntry, ...chat.redactionLogs].slice(
              0,
              300
            );
          }
        },
        onRedactedMessages: (countsByMessageId) => {
          const conv = chat.conversations.find((c) => c.id === conversationId);
          if (!conv) return;
          for (const m of conv.messages) {
            if (countsByMessageId[m.id])
              m.redactedCount = countsByMessageId[m.id];
          }
        },
        onRedactionSummary: (count) => {
          if (!lastUserMsg) return;
          const conv = chat.conversations.find((c) => c.id === conversationId);
          const msg = conv?.messages.find((m) => m.id === lastUserMsg.id);
          if (msg) msg.redactedCount = count;
        },
        onDelta: ({ content, reasoning, isThinking }) => {
          if (isThinking && thinkingStartAt === null) {
            thinkingStartAt = Date.now();
          } else if (
            !isThinking &&
            thinkingStartAt !== null &&
            thinkingDurationMs === undefined
          ) {
            thinkingDurationMs = Date.now() - thinkingStartAt;
          }
          pendingDelta = { content, reasoning, isThinking };
          scheduleDeltaFlush();
        },
      }
    );

    flushPendingDelta();

    const finalThinkingMs =
      thinkingDurationMs ??
      (thinkingStartAt !== null ? Date.now() - thinkingStartAt : undefined);

    const durationMs = Date.now() - startedAt;
    patchAssistantMessage(conversationId, assistantMessageId, {
      content: result.content,
      reasoning: result.reasoning || undefined,
      redactedCount:
        result.aiReplyRedactedCount > 0
          ? result.aiReplyRedactedCount
          : undefined,
      durationMs,
      reasoningDurationMs: finalThinkingMs,
      usage: result.usage,
    });

    const successLog: RequestLogEntry = {
      id: createId(),
      timestamp: Date.now(),
      kind: "model",
      status: "success",
      providerId: provider.id,
      providerName: provider.name,
      model,
      durationMs,
      promptTokens: result.usage?.promptTokens,
      completionTokens: result.usage?.completionTokens,
      cachedTokens: result.usage?.cachedTokens,
      totalTokens:
        result.usage?.totalTokens ??
        ((result.usage?.promptTokens ?? 0) +
          (result.usage?.completionTokens ?? 0) ||
          undefined),
    };
    chat.requestLogs = [successLog, ...chat.requestLogs].slice(0, 500);

    const latestSettings = chat.settings;
    const soundOn = latestSettings.soundEnabled ?? true;
    const bgOnly = Boolean(latestSettings.soundOnlyInBackground);
    const hasOutput = Boolean(
      result.content?.trim() || result.reasoning?.trim()
    );
    if (
      soundOn &&
      hasOutput &&
      !controller.signal.aborted &&
      (!bgOnly || (typeof document !== "undefined" && document.hidden))
    ) {
      playCompletionSound(
        latestSettings.soundStyle ?? "dew",
        latestSettings.soundVolume ?? 0.35
      );
    }
  } catch (err: unknown) {
    flushPendingDelta();
    if ((err as { name?: string })?.name === "AbortError") {
      patchAssistantMessage(conversationId, assistantMessageId, {
        durationMs: Date.now() - startedAt,
      });
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      const durationMs = Date.now() - startedAt;
      patchAssistantMessage(conversationId, assistantMessageId, {
        error: msg,
        durationMs,
      });
      const errorLog: RequestLogEntry = {
        id: createId(),
        timestamp: Date.now(),
        kind: "model",
        status: "error",
        providerId: provider.id,
        providerName: provider.name,
        model,
        durationMs,
        errorSummary: sanitizeErrorSummary(msg),
      };
      chat.requestLogs = [errorLog, ...chat.requestLogs].slice(0, 500);
    }
  } finally {
    clearFlushTimer();
    if (activeControllers.get(conversationId) === controller) {
      activeControllers.delete(conversationId);
    }
    delete chat.streamingConversationIds[conversationId];
    delete chat.streamingThinkingIds[assistantMessageId];
  }
}

/* ------------------------------------------------------------------ */
/* Actions                                                            */
/* ------------------------------------------------------------------ */

export const actions = {
  setActiveView(view: ActiveView) {
    chat.activeView = view;
  },

  clearRedactionLogs() {
    chat.redactionLogs = [];
  },

  clearRequestLogs() {
    chat.requestLogs = [];
  },

  clearStorageError() {
    chat.storageError = null;
  },

  setAvailableUpdate(info: GithubUpdateResult | null) {
    chat.availableUpdate = info;
  },

  dismissUpdateToast() {
    chat.updateDismissedVersion = chat.availableUpdate?.latestVersion ?? null;
  },

  setDraft(conversationKey: string, text: string) {
    if (!text) {
      if (conversationKey in chat.drafts) {
        delete chat.drafts[conversationKey];
      }
      return;
    }
    if (chat.drafts[conversationKey] === text) return;
    chat.drafts[conversationKey] = text;
  },

  setSettingsOpen(open: boolean, tab?: SettingsTab) {
    chat.settingsOpen = open;
    if (tab) chat.settingsTab = tab;
  },

  setSettingsTab(tab: SettingsTab) {
    chat.settingsTab = tab;
  },

  updateSettings(patch: Partial<AppSettings>) {
    chat.settings = { ...chat.settings, ...patch };
  },

  resetSettingsKeepData() {
    chat.settings = {
      ...DEFAULT_SETTINGS,
      privacy: { ...DEFAULT_SETTINGS.privacy },
      activeProviderId: chat.settings.activeProviderId,
      activeModel: chat.settings.activeModel,
      activeAssistantId: chat.settings.activeAssistantId,
      githubRepo: chat.settings.githubRepo,
    };
  },

  getAvailableModels(): ModelOption[] {
    const list: ModelOption[] = [];
    for (const p of chat.providers) {
      if (!p.enabled) continue;
      for (const model of p.models) {
        list.push({
          providerId: p.id,
          providerName: p.name,
          protocol: p.protocol,
          model,
          displayName: getModelDisplayName(p, model),
        });
      }
    }
    return list;
  },

  selectModel(providerId: string, model: string) {
    chat.settings = {
      ...chat.settings,
      activeProviderId: providerId,
      activeModel: model,
    };
    const conv = chat.conversations.find(
      (c) => c.id === chat.activeConversationId
    );
    if (conv) {
      conv.providerId = providerId;
      conv.model = model;
    }
  },

  selectAssistant(assistantId: string) {
    chat.settings = { ...chat.settings, activeAssistantId: assistantId };
    const conv = chat.conversations.find(
      (c) => c.id === chat.activeConversationId
    );
    if (conv) conv.assistantId = assistantId;
  },

  updateProvider(id: string, patch: Partial<ProviderConfig>) {
    const providers = chat.providers.map((p) =>
      p.id === id ? { ...p, ...patch } : p
    );
    const updated = providers.find((p) => p.id === id);
    let nextSettings = chat.settings;
    if (updated?.enabled && updated.models.length > 0) {
      const currentActive = providers.find(
        (p) => p.id === chat.settings.activeProviderId
      );
      if (
        !currentActive ||
        !currentActive.enabled ||
        currentActive.models.length === 0
      ) {
        nextSettings = {
          ...nextSettings,
          activeProviderId: updated.id,
          activeModel: updated.models[0],
        };
      } else if (
        chat.settings.activeProviderId === id &&
        !updated.models.includes(chat.settings.activeModel)
      ) {
        nextSettings = { ...nextSettings, activeModel: updated.models[0] };
      }
    }
    chat.providers = providers;
    chat.settings = nextSettings;
  },

  addCustomProvider(): string {
    const id = `custom-${createId().slice(0, 8)}`;
    const custom: ProviderConfig = {
      id,
      name: "自定义服务商",
      protocol: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "",
      enabled: false,
      models: [],
      isCustom: true,
    };
    chat.providers = [...chat.providers, custom];
    return id;
  },

  deleteProvider(id: string) {
    const remaining = chat.providers.filter((p) => p.id !== id);
    let nextSettings = chat.settings;
    if (chat.settings.activeProviderId === id) {
      const fallback =
        remaining.find((p) => p.enabled && p.models.length > 0) ?? remaining[0];
      nextSettings = {
        ...nextSettings,
        activeProviderId: fallback?.id ?? "",
        activeModel: fallback?.models[0] ?? "",
      };
    }
    chat.providers = remaining;
    chat.settings = nextSettings;
  },

  reorderProviders(fromIndex: number, toIndex: number) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= chat.providers.length ||
      toIndex >= chat.providers.length
    ) {
      return;
    }
    const next = chat.providers.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    chat.providers = next;
  },

  addAssistant(preset: Omit<AssistantPreset, "id">): string {
    const id = `assistant-${createId().slice(0, 8)}`;
    chat.assistants = [...chat.assistants, { ...preset, id }];
    return id;
  },

  updateAssistant(id: string, patch: Partial<AssistantPreset>) {
    chat.assistants = chat.assistants.map((a) =>
      a.id === id ? { ...a, ...patch } : a
    );
  },

  deleteAssistant(id: string) {
    if (chat.assistants.length <= 1) return;
    const remaining = chat.assistants.filter((a) => a.id !== id);
    const fallbackId = remaining[0].id;
    chat.assistants = remaining;
    if (chat.settings.activeAssistantId === id) {
      chat.settings = { ...chat.settings, activeAssistantId: fallbackId };
    }
  },

  createConversation(): string {
    const resolved = resolveProviderAndModel();
    const now = Date.now();
    const id = createId();
    const conv: Conversation = {
      id,
      title: "新对话",
      messages: [],
      providerId: resolved?.provider.id ?? chat.settings.activeProviderId,
      model: resolved?.model ?? chat.settings.activeModel,
      assistantId: chat.settings.activeAssistantId,
      createdAt: now,
      updatedAt: now,
    };
    chat.conversations = [conv, ...chat.conversations];
    chat.activeConversationId = id;
    chat.activeView = "chat";
    return id;
  },

  setActiveConversation(id: string | null) {
    chat.activeConversationId = id;
    chat.activeView = "chat";
  },

  renameConversation(id: string, title: string) {
    const conv = chat.conversations.find((c) => c.id === id);
    if (!conv) return;
    conv.title = title.trim() || conv.title;
    conv.updatedAt = Date.now();
  },

  togglePinConversation(id: string) {
    const conv = chat.conversations.find((c) => c.id === id);
    if (!conv) return;
    conv.pinned = !conv.pinned;
  },

  deleteConversation(id: string) {
    const ctrl = activeControllers.get(id);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(id);
    }
    const target = chat.conversations.find((c) => c.id === id);
    if (target) {
      const imgIds = collectImageIds(target.messages);
      if (imgIds.length > 0) void deleteImages(imgIds);
    }
    const next = chat.conversations.filter((c) => c.id !== id);
    if (chat.activeConversationId === id) {
      chat.activeConversationId = next[0]?.id ?? null;
    }
    chat.conversations = next;
  },

  clearConversationMessages(id: string) {
    const ctrl = activeControllers.get(id);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(id);
    }
    const target = chat.conversations.find((c) => c.id === id);
    if (target) {
      const imgIds = collectImageIds(target.messages);
      if (imgIds.length > 0) void deleteImages(imgIds);
    }
    const conv = chat.conversations.find((c) => c.id === id);
    if (conv) {
      conv.messages = [];
      conv.updatedAt = Date.now();
    }
    delete chat.streamingConversationIds[id];
  },

  async sendMessage(
    text: string,
    attachments: MessageAttachment[] = []
  ): Promise<boolean> {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return false;

    let activeConv = chat.conversations.find(
      (c) => c.id === chat.activeConversationId
    );
    const resolved = resolveProviderAndModel(activeConv);
    if (!resolved) {
      actions.setSettingsOpen(true, "providers");
      return false;
    }

    if (!activeConv) {
      const newId = actions.createConversation();
      activeConv = chat.conversations.find((c) => c.id === newId)!;
    }

    const convId = activeConv.id;
    const now = Date.now();
    const userMsg: ChatMessage = {
      id: createId(),
      role: "user",
      content: trimmed,
      attachments: attachments.length > 0 ? attachments : undefined,
      createdAt: now,
    };

    const assistantMsgId = createId();
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      model: resolved.model,
      providerId: resolved.provider.id,
      providerName: resolved.provider.name,
      createdAt: now + 1,
    };

    const isFirstMessage = activeConv.messages.length === 0;
    const shouldAutoTitle =
      chat.settings.autoTitle &&
      isFirstMessage &&
      activeConv.title === "新对话";
    const historyForApi = [...activeConv.messages, userMsg];

    delete chat.drafts[convId];
    delete chat.drafts["__new__"];
    activeConv.title = shouldAutoTitle
      ? makeTitleFromText(trimmed || "图片对话")
      : activeConv.title;
    activeConv.providerId = resolved.provider.id;
    activeConv.model = resolved.model;
    activeConv.messages = [...activeConv.messages, userMsg, assistantMsg];
    activeConv.updatedAt = now;

    const assistantPreset = chat.assistants.find(
      (a) => a.id === activeConv?.assistantId
    );
    void runStreamForConversation(
      convId,
      historyForApi,
      assistantMsgId,
      resolved.provider,
      resolved.model,
      assistantPreset
    );
    return true;
  },

  async regenerateMessage(
    conversationId: string,
    assistantMessageId: string,
    override?: { providerId: string; model: string }
  ): Promise<void> {
    const conv = chat.conversations.find((c) => c.id === conversationId);
    if (!conv) return;

    let resolved: { provider: ProviderConfig; model: string } | null = null;
    if (override) {
      const p = chat.providers.find(
        (item) => item.id === override.providerId && item.enabled
      );
      if (p && p.models.includes(override.model)) {
        resolved = { provider: p, model: override.model };
      }
    }
    if (!resolved) resolved = resolveProviderAndModel(conv);
    if (!resolved) {
      actions.setSettingsOpen(true, "providers");
      return;
    }

    const idx = conv.messages.findIndex((m) => m.id === assistantMessageId);
    if (idx === -1) return;

    const historyBefore = conv.messages.slice(0, idx);
    const newAssistantId = createId();
    const newAssistantMsg: ChatMessage = {
      id: newAssistantId,
      role: "assistant",
      content: "",
      model: resolved.model,
      providerId: resolved.provider.id,
      providerName: resolved.provider.name,
      createdAt: Date.now(),
    };

    conv.providerId = resolved.provider.id;
    conv.model = resolved.model;
    conv.messages = [...historyBefore, newAssistantMsg];
    conv.updatedAt = Date.now();

    const assistantPreset = chat.assistants.find(
      (a) => a.id === conv.assistantId
    );
    await runStreamForConversation(
      conv.id,
      historyBefore,
      newAssistantId,
      resolved.provider,
      resolved.model,
      assistantPreset
    );
  },

  async editAndResendMessage(
    conversationId: string,
    userMessageId: string,
    newContent: string
  ): Promise<void> {
    const trimmed = newContent.trim();
    if (!trimmed) return;

    const conv = chat.conversations.find((c) => c.id === conversationId);
    if (!conv) return;

    const resolved = resolveProviderAndModel(conv);
    if (!resolved) {
      actions.setSettingsOpen(true, "providers");
      return;
    }

    const idx = conv.messages.findIndex((m) => m.id === userMessageId);
    if (idx === -1) return;

    const originalMsg = conv.messages[idx];
    const updatedUserMsg: ChatMessage = { ...originalMsg, content: trimmed };
    const historyBefore = [...conv.messages.slice(0, idx), updatedUserMsg];
    const newAssistantId = createId();
    const newAssistantMsg: ChatMessage = {
      id: newAssistantId,
      role: "assistant",
      content: "",
      model: resolved.model,
      providerId: resolved.provider.id,
      providerName: resolved.provider.name,
      createdAt: Date.now(),
    };

    conv.messages = [...historyBefore, newAssistantMsg];
    conv.updatedAt = Date.now();

    const assistantPreset = chat.assistants.find(
      (a) => a.id === conv.assistantId
    );
    await runStreamForConversation(
      conv.id,
      historyBefore,
      newAssistantId,
      resolved.provider,
      resolved.model,
      assistantPreset
    );
  },

  saveEditedUserMessage(
    conversationId: string,
    userMessageId: string,
    newContent: string
  ) {
    const trimmed = newContent.trim();
    if (!trimmed) return;
    const conv = chat.conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    const msg = conv.messages.find((m) => m.id === userMessageId);
    if (!msg) return;
    msg.content = trimmed;
    conv.updatedAt = Date.now();
  },

  forkConversationFromMessage(conversationId: string, messageId: string) {
    const conv = chat.conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    const idx = conv.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;
    const now = Date.now();
    const newId = createId();
    const branched: Conversation = {
      ...conv,
      id: newId,
      title: `${conv.title} · 分支`,
      pinned: false,
      messages: conv.messages.slice(0, idx + 1).map((m) => ({ ...m })),
      createdAt: now,
      updatedAt: now,
    };
    chat.conversations = [branched, ...chat.conversations];
    chat.activeConversationId = newId;
  },

  deleteMessage(conversationId: string, messageId: string) {
    const conv = chat.conversations.find((c) => c.id === conversationId);
    if (!conv) return;
    const msg = conv.messages.find((m) => m.id === messageId);
    if (msg) {
      const imgIds = collectImageIds([msg]);
      if (imgIds.length > 0) void deleteImages(imgIds);
    }
    conv.messages = conv.messages.filter((m) => m.id !== messageId);
  },

  stopStreaming(conversationId?: string) {
    const targetId = conversationId ?? chat.activeConversationId;
    if (!targetId) return;
    const ctrl = activeControllers.get(targetId);
    if (ctrl) {
      ctrl.abort();
      activeControllers.delete(targetId);
    }
  },

  buildBackup(): ExportBackup {
    return {
      version: 1,
      app: "AiChat",
      exportedAt: Date.now(),
      conversations: chat.conversations,
      providers: chat.providers,
      assistants: chat.assistants,
      memories: chat.memories,
      settings: chat.settings,
    };
  },

  restoreBackup(
    backup: ExportBackup,
    options?: { keepExistingKeys?: boolean }
  ) {
    for (const ctrl of activeControllers.values()) ctrl.abort();
    activeControllers.clear();

    const currentProviders = chat.providers;
    const keepExistingKeys = options?.keepExistingKeys ?? true;
    const mergedProviders = backup.providers.map((p) => {
      if (!keepExistingKeys || (p.apiKey && p.apiKey.trim())) return p;
      const prev = currentProviders.find((cp) => cp.id === p.id);
      return prev?.apiKey ? { ...p, apiKey: prev.apiKey } : p;
    });

    chat.conversations = backup.conversations;
    chat.activeConversationId = backup.conversations[0]?.id ?? null;
    chat.providers = mergedProviders;
    chat.assistants =
      backup.assistants.length > 0 ? backup.assistants : DEFAULT_ASSISTANTS;
    chat.memories = Array.isArray(backup.memories)
      ? backup.memories
      : chat.memories;
    chat.settings = {
      ...DEFAULT_SETTINGS,
      ...backup.settings,
      privacy: {
        ...DEFAULT_SETTINGS.privacy,
        ...(backup.settings?.privacy ?? {}),
      },
    };
    chat.streamingConversationIds = {};
    chat.streamingThinkingIds = {};
  },

  addMemory(content: string, scope: MemoryScope, assistantId?: string): string {
    const id = createId();
    const trimmed = content.trim();
    if (!trimmed) return id;
    const now = Date.now();
    const item: MemoryItem = {
      id,
      content: trimmed,
      scope,
      assistantId: scope === "assistant" ? assistantId : undefined,
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    chat.memories = [item, ...chat.memories];
    return id;
  },

  updateMemory(
    id: string,
    patch: Partial<
      Pick<MemoryItem, "content" | "scope" | "assistantId" | "enabled">
    >
  ) {
    chat.memories = chat.memories.map((m) => {
      if (m.id !== id) return m;
      const nextScope = patch.scope ?? m.scope;
      return {
        ...m,
        ...patch,
        content: patch.content !== undefined ? patch.content.trim() : m.content,
        assistantId:
          nextScope === "assistant"
            ? patch.assistantId ?? m.assistantId
            : undefined,
        updatedAt: Date.now(),
      };
    });
  },

  deleteMemory(id: string) {
    chat.memories = chat.memories.filter((m) => m.id !== id);
  },

  clearMemories(scope?: MemoryScope) {
    chat.memories = scope ? chat.memories.filter((m) => m.scope !== scope) : [];
  },

  updateConversationOverrides(
    id: string,
    overrides: ConversationOverrides | undefined
  ) {
    const conv = chat.conversations.find((c) => c.id === id);
    if (!conv) return;
    const cleaned = overrides
      ? Object.fromEntries(
          Object.entries(overrides).filter(
            ([, v]) => v !== undefined && v !== ""
          )
        )
      : undefined;
    conv.overrides =
      cleaned && Object.keys(cleaned).length > 0
        ? (cleaned as ConversationOverrides)
        : undefined;
    conv.updatedAt = Date.now();
  },

  clearAllConversations() {
    for (const ctrl of activeControllers.values()) ctrl.abort();
    activeControllers.clear();
    const allImgIds = chat.conversations.flatMap((c) =>
      collectImageIds(c.messages)
    );
    if (allImgIds.length > 0) void deleteImages(allImgIds);
    chat.conversations = [];
    chat.activeConversationId = null;
    chat.streamingConversationIds = {};
    chat.streamingThinkingIds = {};
  },
};
