<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    TriangleExclamationPoint,
    ArrowDown,
    Check,
    ChevronDown,
    ChevronUp,
    Download,
    Eraser,
    FolderOpen,
    PanelLeftOpen,
    Search,
    Settings,
    SlidersHorizontal,
    Sparkles,
    X,
  } from '@lucide/svelte';
  import { chat, actions } from '../../store/chatStore.svelte';
  import Sidebar from './Sidebar.svelte';
  import ModelSelector from './ModelSelector.svelte';
  import MessageItem from './MessageItem.svelte';
  import Composer from './Composer.svelte';
  import SettingsModal from './SettingsModal.svelte';
  import ChatSettingsModal from './ChatSettingsModal.svelte';
  import RedactionLogView from './RedactionLogView.svelte';
  import WindowControls from './WindowControls.svelte';
  import ConfirmDialogHost, { confirmDialog } from './ConfirmDialog.svelte';
  import ContextMenuHost from './ContextMenu.svelte';
  import { ACCENT_PALETTES, APP_VERSION, OFFICIAL_GITHUB_REPO } from '../defaults';
  import { checkGithubUpdate, isTauriRuntime } from '../api';
  import { matchesShortcut, mergeShortcutSettings } from '../shortcuts';
  import { exportConversationMarkdown, safeFilename, supportsSaveFilePicker } from '../export';
  import { useI18n } from '../i18n';
  import type { ModelOption } from '../../types';

  let { t, lang } = $derived(useI18n());

  let effectiveTheme = $state<'light' | 'dark'>('light');
  let systemDark = $state(
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );

  $effect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => (systemDark = e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  });

  $effect(() => {
    const mode = chat.settings.theme;
    effectiveTheme = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
  });

  $effect(() => {
    if (typeof document === 'undefined') return;
    const accentColor = chat.settings.accentColor ?? 'jade';
    document.documentElement.classList.toggle('dark', effectiveTheme === 'dark');
    const palette = ACCENT_PALETTES[accentColor] ?? ACCENT_PALETTES.jade;
    const tone = effectiveTheme === 'dark' ? palette.dark : palette.light;
    document.documentElement.style.setProperty('--accent', tone.accent);
    document.documentElement.style.setProperty('--accent-hover', tone.hover);
    document.documentElement.style.setProperty('--accent-soft', tone.soft);
    if (isTauriRuntime()) {
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('set_window_theme', { dark: effectiveTheme === 'dark' }))
        .catch(() => {});
    }
  });

  $effect(() => {
    if (!isTauriRuntime()) return;
    const enabled = chat.settings.trayIconEnabled === true;
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('set_tray_enabled', { enabled }))
      .catch(() => {});
  });

  $effect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.title = "AiChat";
  });

  let desktopSidebarOpen = $state(true);
  let mobileSidebarOpen = $state(false);
  let showScrollBottom = $state(false);
  let exportOpen = $state(false);
  let chatSettingsOpen = $state(false);
  let exportName = $state('');
  let includeReasoning = $state(true);
  let toast = $state<string | null>(null);
  let chatSearchOpen = $state(false);
  let chatSearchQuery = $state('');
  let chatSearchIndex = $state(0);
  let visibleCount = $state(60);
  let lastEscAt = 0;
  let toastTimer: number | null = null;
  let chatSearchInputEl = $state<HTMLInputElement | null>(null);
  let scrollEl = $state<HTMLDivElement | null>(null);
  let stickToBottom = true;
  let hasMounted = false;

  function showToast(msg: string) {
    toast = msg;
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastTimer = null;
      toast = null;
    }, 3500);
  }

  onDestroy(() => {
    if (toastTimer !== null) window.clearTimeout(toastTimer);
  });

  let activeConv = $derived(
    chat.conversations.find((c) => c.id === chat.activeConversationId),
  );
  let providers = $derived(chat.providers);
  let settings = $derived(chat.settings);
  let activeView = $derived(chat.activeView);
  let storageError = $derived(chat.storageError);
  let streamingConversationIds = $derived(chat.streamingConversationIds);
  let streamingThinkingIds = $derived(chat.streamingThinkingIds);
  let availableUpdate = $derived(chat.availableUpdate);
  let updateDismissedVersion = $derived(chat.updateDismissedVersion);

  let fontSize = $derived(settings.fontSize);
  let chatWidthClass = $derived(settings.chatWidth === 'wide' ? 'max-w-5xl' : 'max-w-3xl');

  let availableModels = $derived.by<ModelOption[]>(() => {
    const list: ModelOption[] = [];
    for (const p of providers) {
      if (!p.enabled) continue;
      for (const m of p.models) {
        list.push({
          providerId: p.id,
          providerName: p.name,
          protocol: p.protocol,
          model: m,
          displayName: p.modelAliases?.[m]?.trim() || m,
        });
      }
    }
    return list;
  });

  let isConvStreaming = $derived(
    activeConv ? Boolean(streamingConversationIds[activeConv.id]) : false,
  );

  let messages = $derived(activeConv?.messages ?? []);
  let hiddenCount = $derived(Math.max(0, messages.length - visibleCount));
  let visibleMessages = $derived(
    hiddenCount > 0 ? messages.slice(hiddenCount) : messages,
  );

  let searchMatches = $derived.by(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    return messages
      .filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          (m.reasoning && m.reasoning.toLowerCase().includes(q)),
      )
      .map((m) => m.id);
  });

  let activeMatchId = $derived(
    searchMatches.length > 0
      ? searchMatches[
          ((chatSearchIndex % searchMatches.length) + searchMatches.length) %
            searchMatches.length
        ]
      : null,
  );

  let userTurns = $derived(messages.filter((m) => m.role === 'user'));

  let hasEnabledProvider = $derived(
    providers.some((p) => p.enabled && p.models.length > 0),
  );

  let fontClass = $derived(
    fontSize === 'sm' ? 'text-[14px]' : fontSize === 'lg' ? 'text-[16px]' : 'text-[15px]',
  );

  function scrollToBottom(behavior: ScrollBehavior = 'auto') {
    if (!scrollEl) return;
    scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior });
    stickToBottom = true;
    showScrollBottom = false;
  }

  function handleScroll() {
    if (!scrollEl) return;
    const distance = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
    const atBottom = distance < 100;
    stickToBottom = atBottom;
    showScrollBottom = !atBottom && scrollEl.scrollHeight > scrollEl.clientHeight + 200;
  }

  function openExportDialog() {
    if (!activeConv) return;
    exportName = `${safeFilename(activeConv.title)}.md`;
    includeReasoning = true;
    exportOpen = true;
  }

  async function handleConfirmExport(pickLocation: boolean) {
    if (!activeConv) return;
    const res = await exportConversationMarkdown(activeConv, {
      filename: exportName,
      includeReasoning,
      pickLocation,
    });
    if (res.saved) {
      exportOpen = false;
      showToast(
        res.method === 'picker'
          ? `已导出「${res.filename}」到你选择的位置`
          : `已导出「${res.filename}」到浏览器默认「下载」文件夹`,
      );
    }
  }

  function handleRegenerate(
    convId: string,
    id: string,
    override?: { providerId: string; model: string },
  ) {
    void actions.regenerateMessage(convId, id, override);
  }

  function handleEditAndResend(convId: string, id: string, content: string) {
    void actions.editAndResendMessage(convId, id, content);
  }

  function handleSaveEditOnly(convId: string, id: string, content: string) {
    actions.saveEditedUserMessage(convId, id, content);
  }

  function handleFork(convId: string, id: string) {
    actions.forkConversationFromMessage(convId, id);
  }

  function handleDelete(convId: string, id: string) {
    actions.deleteMessage(convId, id);
  }

  function jumpToMessage(msgId: string) {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    const needed = messages.length - idx + 5;
    if (needed > visibleCount) {
      visibleCount = needed;
    }
    stickToBottom = false;
    window.setTimeout(() => {
      document.getElementById(`msg-${msgId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 40);
  }

  // Silent background update check (opt-in): 2.5s after enabling and every 6 hours while open
  $effect(() => {
    if (!chat.settings.autoCheckUpdate) return;
    let cancelled = false;
    const runSilentCheck = async () => {
      const cur = chat.settings;
      try {
        const res = await checkGithubUpdate(OFFICIAL_GITHUB_REPO, APP_VERSION, {
          proxy: {
            mode: cur.proxyMode ?? 'none',
            url: cur.proxyUrl ?? '',
            bypass: cur.proxyBypass ?? 'localhost,127.0.0.1,::1',
          },
        });
        if (cancelled) return;
        if (res.status === 'update-available') {
          actions.setAvailableUpdate(res);
        } else if (res.status === 'up-to-date') {
          actions.setAvailableUpdate(null);
        }
      } catch {
        // Stay completely silent on network errors / rate limits
      }
    };
    const initTimer = window.setTimeout(() => void runSilentCheck(), 2500);
    const intervalTimer = window.setInterval(() => void runSilentCheck(), 6 * 60 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.clearInterval(intervalTimer);
    };
  });

  onMount(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const un = await listen<string>('aichat-tray-action', (event) => {
          if (!active) return;
          if (event.payload === 'new-chat') {
            actions.setActiveView('chat');
            actions.createConversation();
          } else if (event.payload === 'open-settings') {
            actions.setSettingsOpen(true);
          }
        });
        if (active) unlisten = un;
        else un();
      } catch {
        // ignore outside Tauri
      }
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  });

  // Global keyboard shortcuts
  $effect(() => {
    if (typeof window === 'undefined') return;
    const shortcuts = mergeShortcutSettings(settings.shortcuts);
    if (!shortcuts.enabled) return;

    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const b = shortcuts.bindings;

      if (matchesShortcut(e, b.newChat)) {
        e.preventDefault();
        actions.createConversation();
        return;
      }
      if (matchesShortcut(e, b.toggleSidebar)) {
        e.preventDefault();
        if (window.innerWidth < 768) {
          mobileSidebarOpen = !mobileSidebarOpen;
        } else {
          desktopSidebarOpen = !desktopSidebarOpen;
        }
        return;
      }
      if (matchesShortcut(e, b.openSettings)) {
        e.preventDefault();
        actions.setSettingsOpen(true);
        return;
      }
      if (matchesShortcut(e, b.searchChats)) {
        e.preventDefault();
        desktopSidebarOpen = true;
        mobileSidebarOpen = window.innerWidth < 768;
        window.setTimeout(() => {
          document.getElementById('aichat-sidebar-search')?.focus();
        }, 60);
        return;
      }
      if (
        matchesShortcut(e, b.searchInChat) &&
        activeView === 'chat' &&
        activeConv &&
        activeConv.messages.length > 0
      ) {
        e.preventDefault();
        chatSearchOpen = true;
        window.setTimeout(() => chatSearchInputEl?.focus(), 30);
        return;
      }

      // Double-Esc to stop streaming (prevents accidental single-Esc stop)
      if (
        b.doubleEscStop &&
        e.key === 'Escape' &&
        !exportOpen &&
        !chatSettingsOpen &&
        !chat.settingsOpen &&
        isConvStreaming
      ) {
        const now = Date.now();
        if (now - lastEscAt < 800) {
          lastEscAt = 0;
          actions.stopStreaming(activeConv?.id);
          showToast('已停止生成');
        } else {
          lastEscAt = now;
          showToast('再按一次 Esc 停止生成');
        }
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  });

  // Auto-scroll on new content
  $effect(() => {
    void activeConv?.id;
    void messages.length;
    void messages[messages.length - 1]?.content;
    void messages[messages.length - 1]?.reasoning;
    if (stickToBottom) {
      scrollToBottom('auto');
    }
  });

  // Reset on conversation switch
  $effect(() => {
    const id = activeConv?.id;
    void id;
    stickToBottom = true;
    visibleCount = 60;
    chatSearchOpen = false;
    chatSearchQuery = '';
    chatSearchIndex = 0;
    if (hasMounted) scrollToBottom('auto');
  });

  // Jump to search match
  $effect(() => {
    if (activeMatchId) {
      jumpToMessage(activeMatchId);
    }
  });

  onMount(() => {
    hasMounted = true;
  });
</script>

<div
  class="flex h-full w-full overflow-hidden"
  style="background-color: var(--bg-app); color: var(--text-primary);"
>
  <Sidebar
    desktopOpen={desktopSidebarOpen}
    mobileOpen={mobileSidebarOpen}
    onCloseMobile={() => (mobileSidebarOpen = false)}
    onCollapseDesktop={() => (desktopSidebarOpen = false)}
    {effectiveTheme}
  />

  <main class="relative flex min-w-0 flex-1 flex-col">
    {#if activeView === 'redaction'}
      <RedactionLogView />
    {:else}
      <header
        class="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4"
        style="background-color: var(--bg-app); border-color: var(--border-subtle);"
      >
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onclick={() => {
              if (window.innerWidth < 768) {
                mobileSidebarOpen = true;
              } else {
                desktopSidebarOpen = !desktopSidebarOpen;
              }
            }}
            class="shrink-0 cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)] {desktopSidebarOpen
              ? 'md:hidden'
              : ''}"
            style="color: var(--text-secondary);"
            title={t.expandSidebar}
          >
            <PanelLeftOpen class="h-4 w-4" />
          </button>
          <h1 data-tauri-drag-region class="truncate text-sm font-medium select-none">
            {activeConv?.title || t.newChat}
          </h1>
          <div data-tauri-drag-region class="h-14 min-w-2 flex-1"></div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          {#if activeConv && messages.length > 0}
            <button
              type="button"
              onclick={() => {
                chatSearchOpen = !chatSearchOpen;
                window.setTimeout(() => chatSearchInputEl?.focus(), 30);
              }}
              class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: {chatSearchOpen
                ? 'var(--accent)'
                : 'var(--text-secondary)'}; background-color: {chatSearchOpen
                ? 'var(--accent-soft)'
                : 'transparent'};"
              title="搜索当前对话 (Ctrl+F)"
            >
              <Search class="h-4 w-4" />
            </button>
            <button
              type="button"
              onclick={() => (chatSettingsOpen = true)}
              class="relative cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: {activeConv.overrides
                ? 'var(--accent)'
                : 'var(--text-secondary)'}; background-color: {activeConv.overrides
                ? 'var(--accent-soft)'
                : 'transparent'};"
              title="当前对话设置（指令 / 温度 / 上下文）"
            >
              <SlidersHorizontal class="h-4 w-4" />
            </button>
            <button
              type="button"
              onclick={openExportDialog}
              class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-secondary);"
              title={t.exportMarkdown}
            >
              <Download class="h-4 w-4" />
            </button>
            <span
              aria-hidden="true"
              class="mx-0.5 h-4 w-px shrink-0"
              style="background-color: var(--border-subtle);"
            ></span>
            <button
              type="button"
              onclick={() => {
                void (async () => {
                  if (!activeConv) return;
                  const ok = await confirmDialog({
                    title: t.clearMessages,
                    message: t.confirmClearMessages,
                    confirmText: t.clearMessages,
                    cancelText: t.cancel,
                    danger: true,
                  });
                  if (ok) actions.clearConversationMessages(activeConv.id);
                })();
              }}
              class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-secondary);"
              title={t.clearMessages}
            >
              <Eraser class="h-4 w-4" />
            </button>
          {/if}
          <ModelSelector />
          <WindowControls />
        </div>
      </header>

      {#if storageError}
        <div
          class="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          <span class="flex items-center gap-2">
            <TriangleExclamationPoint class="h-4 w-4 shrink-0" />
            <span>{storageError}</span>
          </span>
          <button
            type="button"
            onclick={() => actions.clearStorageError()}
            class="cursor-pointer rounded p-0.5 hover:bg-amber-500/20"
            aria-label="关闭提示"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      {/if}

      {#if chatSearchOpen && activeConv}
        <div
          class="flex shrink-0 items-center justify-center gap-2 border-b px-4 py-2 text-xs"
          style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
        >
          <Search class="h-3.5 w-3.5 shrink-0" style="color: var(--text-muted);" />
          <input
            bind:this={chatSearchInputEl}
            type="text"
            bind:value={chatSearchQuery}
            oninput={() => (chatSearchIndex = 0)}
            onkeydown={(e) => {
              if (e.key === 'Enter' && searchMatches.length > 0) {
                chatSearchIndex = e.shiftKey ? chatSearchIndex - 1 : chatSearchIndex + 1;
              } else if (e.key === 'Escape') {
                e.preventDefault();
                chatSearchOpen = false;
                chatSearchQuery = '';
              }
            }}
            placeholder="搜索当前对话中的关键词..."
            class="w-56 max-w-[45vw] bg-transparent text-xs outline-none"
            style="color: var(--text-primary);"
          />
          {#if chatSearchQuery.trim()}
            <span
              class="shrink-0 font-mono text-[11px]"
              style="color: var(--text-muted);"
            >
              {searchMatches.length === 0
                ? '0 条'
                : `${(((chatSearchIndex % searchMatches.length) + searchMatches.length) % searchMatches.length) + 1}/${searchMatches.length}`}
            </span>
          {/if}
          <button
            type="button"
            disabled={searchMatches.length === 0}
            onclick={() => (chatSearchIndex -= 1)}
            class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)] disabled:opacity-35"
            title="上一条"
          >
            <ChevronUp class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={searchMatches.length === 0}
            onclick={() => (chatSearchIndex += 1)}
            class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)] disabled:opacity-35"
            title="下一条"
          >
            <ChevronDown class="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onclick={() => {
              chatSearchOpen = false;
              chatSearchQuery = '';
            }}
            class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)]"
            title="关闭搜索"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      {/if}

      <div
        bind:this={scrollEl}
        onscroll={handleScroll}
        class="flex-1 overflow-y-auto {fontClass}"
      >
        {#if messages.length === 0}
          <div
            class="mx-auto flex min-h-full max-w-2xl flex-col items-center justify-center px-6 py-8 text-center"
          >
            <img
              src="aichat-logo.png"
              alt="AiChat"
              class="mb-4 h-20 w-20 rounded-[22%] object-cover shadow-xl ring-1 ring-black/10 dark:ring-white/12"
            />

            <h2 class="text-xl font-semibold tracking-tight">AiChat</h2>
            <p class="mt-2 max-w-lg text-sm leading-relaxed" style="color: var(--text-secondary);">
              {t.welcomeSubtitle}
            </p>

            {#if !hasEnabledProvider}
              <button
                type="button"
                onclick={() => actions.setSettingsOpen(true, 'providers')}
                class="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:opacity-90"
                style="background-color: var(--accent);"
              >
                <Settings class="h-4 w-4" />
                <span>{t.setupApiKeyCta}</span>
              </button>
            {/if}

            <div class="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
              {#each [{ title: t.qp1Title, prompt: t.qp1Prompt }, { title: t.qp2Title, prompt: t.qp2Prompt }, { title: t.qp3Title, prompt: t.qp3Prompt }, { title: t.qp4Title, prompt: t.qp4Prompt }] as item (item.title)}
                <button
                  type="button"
                  onclick={() => void actions.sendMessage(item.prompt)}
                  class="aichat-prompt-card cursor-pointer rounded-2xl border p-3.5 text-left"
                >
                  <div class="text-[12.5px] font-semibold" style="color: var(--text-primary);">
                    {item.title}
                  </div>
                  <div
                    class="mt-1 line-clamp-2 text-xs leading-relaxed"
                    style="color: var(--text-secondary);"
                  >
                    {item.prompt}
                  </div>
                </button>
              {/each}
            </div>
          </div>
        {:else}
          <div class="mx-auto w-full {chatWidthClass} space-y-6 px-4 py-6">
            {#if hiddenCount > 0}
              <div class="flex justify-center pb-1">
                <button
                  type="button"
                  onclick={() => (visibleCount += 60)}
                  class="cursor-pointer rounded-full border px-4 py-1.5 text-xs transition hover:bg-[var(--bg-hover)]"
                  style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-secondary);"
                >
                  加载更早的 {Math.min(60, hiddenCount)} 条消息（共 {hiddenCount} 条未显示）
                </button>
              </div>
            {/if}
            {#each visibleMessages as msg, idx (msg.id)}
              <MessageItem
                conversationId={activeConv!.id}
                message={msg}
                isStreaming={isConvStreaming &&
                  idx === visibleMessages.length - 1 &&
                  msg.role === 'assistant'}
                isThinking={Boolean(streamingThinkingIds[msg.id])}
                expandReasoningByDefault={settings.expandReasoningByDefault}
                showMessageMeta={settings.showMessageMeta}
                codeWrap={settings.codeWrap}
                preserveLineBreaks={settings.preserveLineBreaks ?? true}
                isSearchMatch={searchMatches.includes(msg.id)}
                isActiveSearchMatch={activeMatchId === msg.id}
                {availableModels}
                onRegenerate={handleRegenerate}
                onEditAndResend={handleEditAndResend}
                onSaveEditOnly={handleSaveEditOnly}
                onFork={handleFork}
                onDelete={handleDelete}
              />
            {/each}
          </div>
        {/if}
      </div>

      {#if userTurns.length >= 6}
        <nav
          aria-label="对话快速跳转"
          class="absolute top-1/2 right-2 z-10 hidden -translate-y-1/2 flex-col items-end gap-1.5 lg:flex"
        >
          {#each userTurns.slice(-18) as u, idx (u.id)}
            <button
              type="button"
              onclick={() => jumpToMessage(u.id)}
              title="#{idx + 1}：{(u.content || '[附件]').slice(0, 42)}"
              class="h-1.5 w-2.5 cursor-pointer rounded-full opacity-35 transition-all hover:w-5 hover:opacity-100"
              style="background-color: var(--accent);"
            ></button>
          {/each}
        </nav>
      {/if}

      {#if showScrollBottom}
        <button
          type="button"
          onclick={() => scrollToBottom('smooth')}
          class="absolute right-6 bottom-28 z-20 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border shadow-md transition hover:scale-105"
          style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-secondary);"
          title={t.scrollToBottom}
        >
          <ArrowDown class="h-4 w-4" />
        </button>
      {/if}

      <Composer />
    {/if}
  </main>

  <SettingsModal />
  <ConfirmDialogHost />
  <ContextMenuHost />

  {#if chatSettingsOpen && activeConv}
    <ChatSettingsModal conversation={activeConv} onClose={() => (chatSettingsOpen = false)} />
  {/if}

  {#if exportOpen && activeConv}
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="presentation"
      onclick={(e) => {
        if (e.target === e.currentTarget) exportOpen = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="导出对话"
        tabindex="-1"
        class="animate-modal-in w-full max-w-md rounded-2xl border p-5 shadow-2xl"
        style="background-color: var(--bg-surface); border-color: var(--border-strong);"
      >
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Download class="h-4 w-4" style="color: var(--accent);" />
            <h3 class="text-sm font-semibold">导出当前对话</h3>
          </div>
          <button
            type="button"
            onclick={() => (exportOpen = false)}
            class="cursor-pointer rounded-lg p-1 transition hover:bg-[var(--bg-hover)]"
            style="color: var(--text-muted);"
            aria-label="关闭"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <div class="mt-4 space-y-3 text-xs">
          <div>
            <span class="mb-1 block" style="color: var(--text-secondary);">
              文件名（Markdown 格式，共 {activeConv.messages.length} 条消息）
            </span>
            <input
              type="text"
              bind:value={exportName}
              class="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
              style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
            />
          </div>

          <label
            class="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5"
            style="border-color: var(--border-subtle);"
          >
            <span>同时导出模型思考过程</span>
            <input
              type="checkbox"
              bind:checked={includeReasoning}
              class="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          <div
            class="rounded-xl px-3 py-2.5 text-[11px] leading-relaxed"
            style="background-color: var(--bg-elevated); color: var(--text-secondary);"
          >
            <div>
              <strong>保存位置说明：</strong>
              点击「直接下载」会保存到浏览器默认的<strong>「下载」文件夹</strong>
              （通常是 <code>C:\Users\你的用户名\Downloads</code>）
              {supportsSaveFilePicker() ? '；也可以点击「选择保存位置…」自定义目录。' : '。'}
            </div>
          </div>
        </div>

        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onclick={() => (exportOpen = false)}
            class="cursor-pointer rounded-xl px-3 py-2 text-xs transition hover:bg-[var(--bg-hover)]"
            style="color: var(--text-secondary);"
          >
            取消
          </button>
          {#if supportsSaveFilePicker()}
            <button
              type="button"
              onclick={() => void handleConfirmExport(true)}
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
              style="border-color: var(--border-strong); color: var(--text-primary);"
            >
              <FolderOpen class="h-3.5 w-3.5" />
              <span>选择保存位置…</span>
            </button>
          {/if}
          <button
            type="button"
            onclick={() => void handleConfirmExport(false)}
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-white transition hover:opacity-90"
            style="background-color: var(--accent);"
          >
            <Download class="h-3.5 w-3.5" />
            <span>直接下载</span>
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if availableUpdate?.status === 'update-available' && availableUpdate.latestVersion && updateDismissedVersion !== availableUpdate.latestVersion}
    <div
      class="animate-modal-in fixed top-14 right-5 z-40 flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-xs shadow-lg"
      style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
    >
      <span
        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl"
        style="background-color: var(--accent-soft); color: var(--accent);"
      >
        <Sparkles class="h-3.5 w-3.5" />
      </span>
      <div class="min-w-0">
        <div class="font-medium">发现新版本 {availableUpdate.latestVersion}</div>
        <div class="text-[10.5px]" style="color: var(--text-muted);">当前 v{APP_VERSION}</div>
      </div>
      <button
        type="button"
        onclick={() => actions.setSettingsOpen(true, 'about')}
        class="shrink-0 cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:opacity-90"
        style="background-color: var(--accent);"
      >
        查看更新
      </button>
      <button
        type="button"
        onclick={() => actions.dismissUpdateToast()}
        class="shrink-0 cursor-pointer rounded-lg p-1 transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-muted);"
        aria-label="暂不提醒"
        title="本次暂不提醒"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>
  {/if}

  {#if toast}
    <div
      class="animate-modal-in fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border px-4 py-2 text-xs shadow-lg"
      style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
    >
      <Check class="h-4 w-4 shrink-0 text-emerald-500" />
      <span>{toast}</span>
    </div>
  {/if}
</div>
