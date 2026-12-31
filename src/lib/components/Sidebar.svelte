<script lang="ts">
  import {
    Bot,
    Check,
    MessageSquare,
    Moon,
    PanelLeftClose,
    Pencil,
    Pin,
    Plus,
    Search,
    Settings,
    ShieldCheck,
    Sun,
    Trash,
    X,
  } from '@lucide/svelte';
  import { chat, actions } from '../../store/chatStore.svelte';
  import { useI18n } from '../i18n';
  import { confirmDialog } from './ConfirmDialog.svelte';
  import { isImeComposing } from '../ime';

  interface Props {
    desktopOpen: boolean;
    mobileOpen: boolean;
    onCloseMobile: () => void;
    onCollapseDesktop: () => void;
    effectiveTheme: 'light' | 'dark';
  }

  let { desktopOpen, mobileOpen, onCloseMobile, onCollapseDesktop, effectiveTheme }: Props = $props();

  let search = $state('');
  let editingId = $state<string | null>(null);
  let editingTitle = $state('');
  let { t } = $derived(useI18n());

  let conversations = $derived(chat.conversations);
  let activeConversationId = $derived(chat.activeConversationId);
  let activeView = $derived(chat.activeView);
  let redactionLogs = $derived(chat.redactionLogs);
  let streamingIds = $derived(chat.streamingConversationIds);
  let availableUpdate = $derived(chat.availableUpdate);
  let hasUpdate = $derived(availableUpdate?.status === 'update-available');

  let totalRedactedHits = $derived(redactionLogs.reduce((sum, l) => sum + l.totalHits, 0));

  let filtered = $derived.by(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? conversations.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.messages.some((m) => m.content.toLowerCase().includes(q)),
        )
      : conversations;
    return [...list].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  });

  function startRename(id: string, title: string) {
    editingId = id;
    editingTitle = title;
  }

  function commitRename() {
    if (editingId && editingTitle.trim()) {
      actions.renameConversation(editingId, editingTitle);
    }
    editingId = null;
  }

  function handleToggleTheme() {
    actions.updateSettings({ theme: effectiveTheme === 'dark' ? 'light' : 'dark' });
  }

  function handleNewChat() {
    actions.createConversation();
    onCloseMobile();
  }
</script>

{#if mobileOpen}
  <div class="fixed inset-0 z-30 bg-black/40 md:hidden" onclick={onCloseMobile} role="presentation"></div>
{/if}

<aside
  class="fixed inset-y-0 left-0 z-40 flex w-[272px] shrink-0 flex-col border-r transition-transform duration-200 md:static md:translate-x-0 {mobileOpen
    ? 'translate-x-0'
    : '-translate-x-full'} {desktopOpen ? 'md:flex' : 'md:hidden'}"
  style="background-color: var(--bg-sidebar); border-color: var(--border-subtle);"
>
  <div class="flex h-14 shrink-0 items-center justify-between px-3.5">
    <div data-tauri-drag-region class="flex flex-1 items-center gap-2.5 select-none">
      <img
        src="aichat-logo.png"
        alt="AiChat"
        class="h-8 w-8 shrink-0 rounded-[9px] object-cover ring-1 ring-black/10 dark:ring-white/12"
      />
      <span class="text-sm font-semibold tracking-tight">AiChat</span>
    </div>
    <button
      type="button"
      onclick={() => {
        onCollapseDesktop();
        onCloseMobile();
      }}
      class="shrink-0 cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
      style="color: var(--text-muted);"
      title={t.collapseSidebar}
    >
      <PanelLeftClose class="h-4 w-4" />
    </button>
  </div>

  <div class="px-3 pb-2.5">
    <button
      type="button"
      onclick={handleNewChat}
      class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-medium transition hover:bg-[var(--bg-elevated)]"
      style="background-color: var(--bg-surface); border-color: var(--border-strong); box-shadow: var(--shadow-card); color: var(--text-primary);"
    >
      <Plus class="h-4 w-4" style="color: var(--accent);" />
      <span>{t.newChat}</span>
    </button>
  </div>

  <div class="px-3 pb-2">
    <div class="flex items-center gap-2 rounded-xl px-2.5 py-1.5" style="background-color: var(--bg-elevated);">
      <Search class="h-3.5 w-3.5 shrink-0" style="color: var(--text-muted);" />
      <input
        id="aichat-sidebar-search"
        type="text"
        bind:value={search}
        placeholder={t.searchChats}
        class="w-full bg-transparent text-xs outline-none"
        style="color: var(--text-primary);"
      />
      {#if search}
        <button type="button" onclick={() => (search = '')} class="cursor-pointer" style="color: var(--text-muted);">
          <X class="h-3.5 w-3.5" />
        </button>
      {/if}
    </div>
  </div>

  <div class="flex-1 overflow-y-auto px-2 py-1">
    {#if filtered.length === 0}
      <div class="px-3 py-10 text-center text-xs" style="color: var(--text-muted);">
        {search ? t.noMatchingChats : t.noChatsYet}
      </div>
    {:else}
      <div class="space-y-0.5">
        {#each filtered as conv (conv.id)}
          {const isActive = $derived(conv.id === activeConversationId)}
          {const isStreaming = $derived(Boolean(streamingIds[conv.id]))}
          {const isEditing = $derived(editingId === conv.id)}
          <div
            class="group relative flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm transition"
            style="background-color: {isActive
              ? 'var(--bg-active)'
              : 'transparent'}; color: {isActive
              ? 'var(--text-primary)'
              : 'var(--text-secondary)'};"
            onclick={() => {
              if (!isEditing) {
                actions.setActiveConversation(conv.id);
                onCloseMobile();
              }
            }}
            onkeydown={(e) => {
              if (!isEditing && e.key === 'Enter') {
                actions.setActiveConversation(conv.id);
                onCloseMobile();
              }
            }}
            role="button"
            tabindex="0"
          >
            {#if isEditing}
              <div class="flex flex-1 items-center gap-1" onclick={(e) => e.stopPropagation()} role="presentation">
                <input
                  type="text"
                  bind:value={editingTitle}
                  onkeydown={(e) => {
                    if (isImeComposing(e)) return;
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') editingId = null;
                  }}
                  class="w-full rounded-md border px-1.5 py-0.5 text-xs outline-none"
                  style="background-color: var(--bg-surface); border-color: var(--accent); color: var(--text-primary);"
                />
                <button type="button" onclick={commitRename} class="cursor-pointer rounded p-1 hover:bg-[var(--bg-hover)]">
                  <Check class="h-3.5 w-3.5 text-emerald-500" />
                </button>
              </div>
            {:else}
              {#if conv.pinned}
                <Pin class="h-3.5 w-3.5 shrink-0" style="color: var(--accent);" />
              {:else}
                <MessageSquare
                  class="h-3.5 w-3.5 shrink-0 {isStreaming ? 'animate-pulse' : ''}"
                  style="color: {isStreaming ? 'var(--accent)' : 'var(--text-muted)'};"
                />
              {/if}
              <span class="flex-1 cursor-pointer truncate text-[13px]">{conv.title}</span>
              <div
                class="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex"
                onclick={(e) => e.stopPropagation()}
                role="presentation"
              >
                <button
                  type="button"
                  onclick={() => actions.togglePinConversation(conv.id)}
                  class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)]"
                  style="color: {conv.pinned ? 'var(--accent)' : 'var(--text-muted)'};"
                  title={conv.pinned ? t.unpin : t.pin}
                >
                  <Pin class="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onclick={() => startRename(conv.id, conv.title)}
                  class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)]"
                  style="color: var(--text-muted);"
                  title={t.rename}
                >
                  <Pencil class="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onclick={() => {
                    if (conv.messages.length === 0) {
                      actions.deleteConversation(conv.id);
                      return;
                    }
                    void (async () => {
                      const ok = await confirmDialog({
                        title: t.delete,
                        message: `确定删除对话「${conv.title || t.newChat}」（共 ${conv.messages.length} 条消息）吗？删除后无法恢复。`,
                        confirmText: t.delete,
                        cancelText: t.cancel,
                        danger: true,
                      });
                      if (ok) actions.deleteConversation(conv.id);
                    })();
                  }}
                  class="cursor-pointer rounded p-1 transition hover:bg-red-500/10 hover:text-red-500"
                  style="color: var(--text-muted);"
                  title={t.delete}
                >
                  <Trash class="h-3 w-3" />
                </button>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <div class="shrink-0 space-y-1 border-t p-2.5" style="border-color: var(--border-subtle);">
    <button
      type="button"
      onclick={() => {
        actions.setActiveView(activeView === 'redaction' ? 'chat' : 'redaction');
        onCloseMobile();
      }}
      class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
      style="background-color: {activeView === 'redaction'
        ? 'var(--accent-soft)'
        : 'transparent'}; color: {activeView === 'redaction'
        ? 'var(--accent)'
        : 'var(--text-secondary)'};"
    >
      <span class="flex items-center gap-2.5">
        <ShieldCheck class="h-4 w-4" />
        <span>{t.redactionLog}</span>
      </span>
      {#if totalRedactedHits > 0}
        <span
          class="rounded-full px-1.5 py-0.5 font-mono text-[10px]"
          style="background-color: var(--bg-elevated); color: var(--text-muted);"
        >
          {totalRedactedHits}
        </span>
      {/if}
    </button>
    <button
      type="button"
      onclick={() => actions.setSettingsOpen(true, 'assistants')}
      class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
      style="color: var(--text-secondary);"
    >
      <Bot class="h-4 w-4" />
      <span>{t.assistantPresets}</span>
    </button>
    <div class="flex items-center gap-1">
      <button
        type="button"
        onclick={() => actions.setSettingsOpen(true, hasUpdate ? 'about' : 'providers')}
        class="flex flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-secondary);"
        title={hasUpdate ? `发现新版本 ${availableUpdate?.latestVersion}，点击查看更新` : t.settingsAndModels}
      >
        <span class="flex min-w-0 items-center gap-2.5">
          <span class="relative flex shrink-0">
            <Settings class="h-4 w-4" />
            {#if hasUpdate}
              <span
                class="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full"
                style="background-color: var(--accent); box-shadow: 0 0 0 2px var(--bg-sidebar);"
              ></span>
            {/if}
          </span>
          <span class="truncate">{t.settingsAndModels}</span>
        </span>
        {#if hasUpdate}
          <span
            class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
            style="background-color: var(--accent-soft); color: var(--accent);"
          >
            新版本
          </span>
        {/if}
      </button>
      <button
        type="button"
        onclick={handleToggleTheme}
        class="cursor-pointer rounded-xl p-2 transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-secondary);"
        title={effectiveTheme === 'dark' ? t.switchToLight : t.switchToDark}
      >
        {#if effectiveTheme === 'dark'}
          <Sun class="h-4 w-4" />
        {:else}
          <Moon class="h-4 w-4" />
        {/if}
      </button>
    </div>
  </div>
</aside>
