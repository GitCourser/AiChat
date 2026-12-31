<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import {
    CircleExclamationPoint,
    Brain,
    Check,
    ChevronDown,
    ChevronRight,
    Clock,
    Copy,
    Download,
    ExternalLink,
    FileArchive,
    FileText,
    GitBranch,
    Globe,
    Languages,
    Pencil,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Trash,
    X,
    Zap,
  } from '@lucide/svelte';
  import type { ChatMessage, ModelOption } from '../../types';
  import MarkdownRenderer from './MarkdownRenderer.svelte';
  import ModelIcon from './ModelIcon.svelte';
  import Tooltip from './Tooltip.svelte';
  import { confirmDialog } from './ConfirmDialog.svelte';
  import { useI18n } from '../i18n';
  import { isImeComposing } from '../ime';
  import { safeFilename } from '../export';
  import { formatExactTokens } from '../contextWindow';
  import { getTranslateLangLabel, translateMessageText } from '../translate';
  import { getImage, IDB_IMAGE_PREFIX, isIdbImageRef } from '../imageStore';
  import { chat } from '../../store/chatStore.svelte';

  interface Props {
    conversationId: string;
    message: ChatMessage;
    isStreaming: boolean;
    isThinking: boolean;
    expandReasoningByDefault?: boolean;
    showMessageMeta?: boolean;
    codeWrap?: boolean;
    preserveLineBreaks?: boolean;
    isSearchMatch?: boolean;
    isActiveSearchMatch?: boolean;
    availableModels?: ModelOption[];
    onRegenerate: (conversationId: string, id: string, override?: { providerId: string; model: string }) => void;
    onEditAndResend: (conversationId: string, id: string, newContent: string) => void;
    onSaveEditOnly?: (conversationId: string, id: string, newContent: string) => void;
    onFork?: (conversationId: string, id: string) => void;
    onDelete: (conversationId: string, id: string) => void;
  }

  let {
    conversationId,
    message,
    isStreaming,
    isThinking,
    expandReasoningByDefault = false,
    showMessageMeta = true,
    codeWrap = false,
    preserveLineBreaks = true,
    isSearchMatch = false,
    isActiveSearchMatch = false,
    availableModels = [],
    onRegenerate,
    onEditAndResend,
    onSaveEditOnly,
    onFork,
    onDelete,
  }: Props = $props();

  let { t, lang } = $derived(useI18n());
  let isEn = $derived(lang === 'en');

  let copied = $state(false);
  let errCopied = $state(false);
  let editing = $state(false);
  let draft = $state('');
  let modelPickerOpen = $state(false);
  let reasoningOpen = $state(untrack(() => isThinking || expandReasoningByDefault));
  let reasoningExpandedFull = $state(false);
  let liveThinkingSec = $state('0.0');
  let reasoningCopied = $state(false);
  let searchOpen = $state(false);
  let previewImg = $state<string | null>(null);
  let translationOpen = $state(false);
  let translating = $state(false);
  let translatedText = $state('');
  let translationErr = $state<string | null>(null);
  let translationCopied = $state(false);
  let translationPairLabel = $state('');

  let userToggledReasoning = false;
  let thinkingStartAt: number | null = null;
  let thinkingScrollEl = $state<HTMLDivElement | null>(null);
  let modelPickerEl = $state<HTMLDivElement | null>(null);
  let translateAbort: AbortController | null = null;

  let translateFrom = $derived(chat.settings.translateFrom ?? 'en');
  let translateTo = $derived(chat.settings.translateTo ?? 'zh-CN');

  onDestroy(() => {
    translateAbort?.abort();
  });

  $effect(() => {
    const streaming = isThinking;
    void message.reasoning;
    if (streaming) {
      if (thinkingStartAt === null) thinkingStartAt = Date.now();
      if (!userToggledReasoning) reasoningOpen = true;
    } else {
      thinkingStartAt = null;
    }
  });

  $effect(() => {
    if (!isThinking) return;
    void message.reasoning;
    const timer = window.setInterval(() => {
      if (thinkingStartAt !== null) {
        liveThinkingSec = ((Date.now() - thinkingStartAt) / 1000).toFixed(1);
      }
    }, 100);
    return () => window.clearInterval(timer);
  });

  $effect(() => {
    if (isThinking && reasoningOpen && thinkingScrollEl) {
      void message.reasoning;
      thinkingScrollEl.scrollTop = thinkingScrollEl.scrollHeight;
    }
  });

  $effect(() => {
    if (!modelPickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (modelPickerEl && !modelPickerEl.contains(e.target as Node)) {
        modelPickerOpen = false;
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  });

  let thinkingSeconds = $derived(
    message.reasoningDurationMs ? (message.reasoningDurationMs / 1000).toFixed(1) : null,
  );
  let totalSeconds = $derived(message.durationMs ? (message.durationMs / 1000).toFixed(1) : null);
  let isMediaStatusOnly = $derived(
    Boolean(message.content && message.content.startsWith('__AICHAT_MEDIA_STATUS__:')),
  );
  let hasVisibleContent = $derived(Boolean(message.content && !isMediaStatusOnly));
  let isMediaOnlyReply = $derived(
    Boolean(
      hasVisibleContent &&
        /^(!\[[^\]]*\]\([^)]+\)|\[[^\]]*\]\(https?:\/\/[^)]+\.(mp4|webm|mov)(\?[^)]*)?\))\s*$/i.test(
          message.content.trim(),
        ),
    ),
  );
  let hasTokenUsage = $derived(
    Boolean(
      message.usage &&
        ((message.usage.promptTokens ?? 0) > 0 || (message.usage.completionTokens ?? 0) > 0),
    ),
  );

  let highlightRingClass = $derived(
    isActiveSearchMatch
      ? 'rounded-2xl ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-app)]'
      : isSearchMatch
        ? 'rounded-2xl ring-1 ring-[var(--accent)]/50'
        : '',
  );

  async function runTranslate(force = false) {
    if (!force && translationOpen) {
      translationOpen = false;
      return;
    }
    if (
      !force &&
      translatedText &&
      translationPairLabel === `${getTranslateLangLabel(translateFrom)} → ${getTranslateLangLabel(translateTo)}`
    ) {
      translationOpen = true;
      return;
    }
    const rawText = message.content?.trim() || '';
    if (!rawText || rawText.startsWith('__AICHAT_MEDIA_STATUS__:')) return;
    const cleanText = rawText
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[[^\]]*\]\(https?:\/\/[^)]+\.(?:mp4|webm|mov)(?:\?[^)]*)?\)/gi, '')
      .trim();
    if (!cleanText) return;

    translateAbort?.abort();
    const controller = new AbortController();
    translateAbort = controller;

    translationOpen = true;
    translating = true;
    translationErr = null;
    translatedText = '';
    translationPairLabel = `${getTranslateLangLabel(translateFrom)} → ${getTranslateLangLabel(translateTo)}`;

    try {
      const out = await translateMessageText(
        cleanText,
        translateFrom,
        translateTo,
        controller.signal,
        (partial) => (translatedText = partial),
      );
      translatedText = out;
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        translationErr = err instanceof Error ? err.message : String(err);
      }
    } finally {
      translating = false;
    }
  }

  async function handleCopyReasoning(e: MouseEvent) {
    e.stopPropagation();
    if (!message.reasoning) return;
    try {
      await navigator.clipboard.writeText(message.reasoning);
      reasoningCopied = true;
      window.setTimeout(() => (reasoningCopied = false), 1500);
    } catch {
      // ignore
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message.content);
      copied = true;
      window.setTimeout(() => (copied = false), 1600);
    } catch {
      // ignore
    }
  }

  function handleDelete() {
    const isUser = message.role === 'user';
    void (async () => {
      const ok = await confirmDialog({
        title: isUser ? '删除消息' : '删除回复',
        message: isUser
          ? '确定删除你发送的这条消息吗？删除后无法恢复。'
          : '确定删除 AI 的这条回复吗？删除后无法恢复。',
        confirmText: t.delete,
        cancelText: t.cancel,
        danger: true,
      });
      if (ok) onDelete(conversationId, message.id);
    })();
  }

  function startEdit() {
    draft = message.content;
    editing = true;
  }

  function handleSaveEdit() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onEditAndResend(conversationId, message.id, trimmed);
    editing = false;
  }

  function handleSaveEditOnly() {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSaveEditOnly?.(conversationId, message.id, trimmed);
    editing = false;
  }

  function handleExportSingle() {
    const parts: string[] = [];
    if (message.model) parts.push(`> 模型：\`${message.model}\`\n`);
    if (message.reasoning?.trim()) {
      parts.push(`<details><summary>思考过程</summary>\n\n${message.reasoning}\n\n</details>\n`);
    }
    parts.push(message.content || '');
    const blob = new Blob([parts.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFilename((message.content || 'reply').slice(0, 28))}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
</script>

{#snippet userImageAttachment(dataUrl: string, name: string)}
  {const isRef = $derived(isIdbImageRef(dataUrl))}
  {#await (isRef ? getImage(dataUrl.slice(IDB_IMAGE_PREFIX.length)) : Promise.resolve(dataUrl)) then resolved}
      {#if !resolved}
        <div
          class="inline-flex max-w-[260px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs"
          style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-muted);"
          title="本地图片缓存已失效"
        >
          <span class="truncate">图片缓存已失效 · {name}</span>
        </div>
      {:else}
        <button
          type="button"
          onclick={() => (previewImg = resolved)}
          class="cursor-zoom-in overflow-hidden rounded-xl border transition hover:opacity-90"
          style="border-color: var(--border-strong);"
        >
          <img src={resolved} alt={name} class="max-h-40 max-w-52 object-cover" />
        </button>
      {/if}
    {:catch}
      <div
        class="inline-flex max-w-[260px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-muted);"
      >
        <span class="truncate">图片缓存已失效 · {name}</span>
      </div>
    {/await}
  {/snippet}

{#snippet translationCard(alignRight: boolean)}
  {#if translationOpen}
    <div
      class="mt-1.5 w-full max-w-[85%] overflow-hidden rounded-xl border text-xs {alignRight ? 'self-end' : ''}"
      style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-primary);"
    >
      <div
        class="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]"
        style="border-color: var(--border-subtle); color: var(--text-muted);"
      >
        <span class="inline-flex items-center gap-1.5 font-medium">
          <Languages class="h-3 w-3" style="color: var(--accent);" />
          <span>译文 · {translationPairLabel}</span>
        </span>
        <div class="flex items-center gap-1">
          {#if translatedText && !translating}
            <button
              type="button"
              onclick={() => {
                void navigator.clipboard.writeText(translatedText);
                translationCopied = true;
                window.setTimeout(() => (translationCopied = false), 1400);
              }}
              class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)]"
              title="复制译文"
            >
              {#if translationCopied}
                <Check class="h-3 w-3 text-emerald-500" />
              {:else}
                <Copy class="h-3 w-3" />
              {/if}
            </button>
          {/if}
          <button
            type="button"
            onclick={() => void runTranslate(true)}
            disabled={translating}
            class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
            title="重新翻译"
          >
            <RotateCcw class="h-3 w-3" />
          </button>
          <button
            type="button"
            onclick={() => {
              translateAbort?.abort();
              translationOpen = false;
            }}
            class="cursor-pointer rounded p-1 transition hover:bg-[var(--bg-hover)]"
            title="收起译文"
          >
            <X class="h-3 w-3" />
          </button>
        </div>
      </div>
      <div class="px-3 py-2 text-xs leading-relaxed">
        {#if translationErr}
          <div class="text-red-500">{translationErr}</div>
        {:else if translatedText}
          <div class="break-words whitespace-pre-wrap">{translatedText}</div>
        {:else if translating}
          <div class="flex items-center gap-2 py-0.5">
            <img
              src="aichat-mascot.png"
              alt=""
              aria-hidden="true"
              class="animate-mascot-bob h-5 w-5 shrink-0 object-contain"
              draggable="false"
            />
            <span class="shimmer-text font-medium">正在翻译...</span>
          </div>
        {/if}
      </div>
    </div>
  {/if}
{/snippet}

{#if message.role === 'user'}
  <div id="msg-{message.id}" class="group flex flex-col items-end gap-1.5 transition-shadow {highlightRingClass}">
    {#if message.attachments && message.attachments.length > 0}
      <div class="flex max-w-[82%] flex-wrap justify-end gap-2">
        {#each message.attachments as att (att.id)}
          {#if att.kind === 'text' || att.kind === 'archive'}
            <div
              class="inline-flex max-w-[260px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
              style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary);"
            >
              {#if att.kind === 'archive'}
                <FileArchive class="h-3.5 w-3.5 shrink-0" style="color: var(--accent);" />
              {:else}
                <FileText class="h-3.5 w-3.5 shrink-0" style="color: var(--accent);" />
              {/if}
              <span class="truncate font-medium">
                {att.name}{att.kind === 'archive' && att.fileCount ? ` (${att.fileCount})` : ''}
              </span>
            </div>
          {:else}
            {@render userImageAttachment(att.dataUrl, att.name)}
          {/if}
        {/each}
      </div>
    {/if}

    {#if editing}
      <div class="w-full max-w-[85%] rounded-2xl border p-3" style="background-color: var(--bg-surface); border-color: var(--accent);">
        <textarea
          bind:value={draft}
          rows="3"
          class="w-full resize-y bg-transparent text-sm outline-none"
          style="color: var(--text-primary);"
          onkeydown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSaveEdit();
            if (e.key === 'Escape') {
              draft = message.content;
              editing = false;
            }
          }}
        ></textarea>
        <div class="mt-2 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onclick={() => {
              draft = message.content;
              editing = false;
            }}
            class="cursor-pointer rounded-lg px-2.5 py-1 text-xs transition hover:bg-[var(--bg-hover)]"
            style="color: var(--text-secondary);"
          >
            {t.cancel}
          </button>
          {#if onSaveEditOnly}
            <button
              type="button"
              onclick={handleSaveEditOnly}
              class="cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
              style="border-color: var(--border-strong); color: var(--text-primary);"
              title="仅修改这条文字，保留后续对话"
            >
              仅保存
            </button>
          {/if}
          <button
            type="button"
            onclick={handleSaveEdit}
            class="cursor-pointer rounded-lg px-3 py-1 text-xs font-medium text-white transition hover:opacity-90"
            style="background-color: var(--accent);"
          >
            {t.saveAndResend}
          </button>
        </div>
      </div>
    {:else if message.content}
      <div
        class="max-w-[84%] rounded-2xl rounded-tr-md px-4 py-2.5 leading-relaxed break-words whitespace-pre-wrap"
        style="background-color: var(--bg-user-bubble); color: var(--text-user-bubble);"
      >
        {message.content}
      </div>
    {/if}

    {#if !editing}
      <div class="flex items-center gap-1">
        {#if message.redactedCount && message.redactedCount > 0}
          <span
            class="mr-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
            style="background-color: var(--accent-soft); color: var(--accent);"
            title="发送给模型厂商前已在本地自动脱敏敏感信息"
          >
            <ShieldCheck class="h-3 w-3" />
            <span>{isEn ? `${message.redactedCount} masked` : `已脱敏 ${message.redactedCount} 项`}</span>
          </span>
        {/if}
        <div class="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <Tooltip label={copied ? t.copied : t.copy} position="bottom">
            <button
              type="button"
              onclick={handleCopy}
              class="cursor-pointer rounded-md p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              aria-label={t.copy}
            >
              {#if copied}
                <Check class="h-3.5 w-3.5 text-emerald-500" />
              {:else}
                <Copy class="h-3.5 w-3.5" />
              {/if}
            </button>
          </Tooltip>
          {#if message.content}
            <Tooltip label={translationOpen ? '收起译文' : '翻译'} position="bottom">
              <button
                type="button"
                onclick={() => void runTranslate()}
                class="cursor-pointer rounded-md p-1.5 transition hover:bg-[var(--bg-hover)]"
                style="color: {translationOpen ? 'var(--accent)' : 'var(--text-muted)'};"
                aria-label="翻译"
              >
                <Languages class="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          {/if}
          <Tooltip label={t.editAndResend} position="bottom">
            <button
              type="button"
              onclick={startEdit}
              class="cursor-pointer rounded-md p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              aria-label={t.editAndResend}
            >
              <Pencil class="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.delete} position="bottom">
            <button
              type="button"
              onclick={handleDelete}
              class="cursor-pointer rounded-md p-1.5 transition hover:bg-red-500/10 hover:text-red-500"
              style="color: var(--text-muted);"
              aria-label={t.delete}
            >
              <Trash class="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
        {@render translationCard(true)}
      </div>
    {/if}

    {#if previewImg}
      <div
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        onclick={(e) => {
          if (e.target === e.currentTarget) previewImg = null;
        }}
        role="presentation"
      >
        <button
          type="button"
          onclick={() => (previewImg = null)}
          class="absolute top-4 right-4 cursor-pointer rounded-full bg-black/50 p-2 text-white hover:bg-black/70"
          aria-label="关闭预览"
        >
          <X class="h-5 w-5" />
        </button>
        <img
          src={previewImg}
          alt="preview"
          class="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
        />
      </div>
    {/if}
  </div>
{:else}
  <div id="msg-{message.id}" class="group flex items-start gap-3 transition-shadow {highlightRingClass}">
    <div class="mt-0.5 shrink-0">
      <ModelIcon name={message.model || 'AI'} fallbackName={message.providerName} size={28} />
    </div>

    <div class="min-w-0 flex-1 space-y-2">
      <div class="flex flex-wrap items-center gap-2 text-xs" style="color: var(--text-muted);">
        <span class="font-medium" style="color: var(--text-secondary);">
          {message.model || 'AI 助手'}
        </span>
        {#if message.providerName}
          <span class="opacity-70">{message.providerName}</span>
        {/if}
        {#if showMessageMeta && totalSeconds && !isStreaming}
          <span class="opacity-65">
            {totalSeconds}s{hasVisibleContent && !isMediaOnlyReply ? ` · ${message.content.length} ${t.chars}` : ''}
          </span>
        {/if}
        {#if message.redactedCount && message.redactedCount > 0 && !isStreaming}
          <span
            class="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
            style="background-color: var(--accent-soft); color: var(--accent);"
            title="此回复或历史转发中已触发本地隐私脱敏（可在「脱敏记录」查看详情）"
          >
            <ShieldCheck class="h-3 w-3" />
            <span>{isEn ? `${message.redactedCount} masked` : `已脱敏 ${message.redactedCount} 项`}</span>
          </span>
        {/if}
      </div>

      {#if message.reasoning}
        <div
          class="overflow-hidden rounded-xl border transition-all"
          style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
        >
          <div
            role="button"
            tabindex="0"
            onclick={() => {
              userToggledReasoning = true;
              reasoningOpen = !reasoningOpen;
            }}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                userToggledReasoning = true;
                reasoningOpen = !reasoningOpen;
              }
            }}
            class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs font-medium transition hover:opacity-85"
            style="color: var(--text-secondary);"
          >
            <Brain
              class="h-3.5 w-3.5 shrink-0 {isThinking ? 'animate-pulse' : ''}"
              style="color: var(--accent);"
            />
            <span class="truncate {isThinking ? 'shimmer-text font-medium' : ''}">
              {isThinking
                ? `${t.thinking} ${liveThinkingSec}s`
                : thinkingSeconds
                  ? `${t.thoughtPrefix} ${thinkingSeconds} ${t.thoughtSecondsSuffix}`
                  : t.thoughtProcess}
            </span>
            {#if !isThinking}
              <span class="shrink-0 text-[10px] opacity-55">
                · {message.reasoning.length} {t.chars}
              </span>
            {/if}
            <div class="ml-auto flex shrink-0 items-center gap-1">
              {#if reasoningOpen && !isThinking && message.reasoning.length > 350}
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    reasoningExpandedFull = !reasoningExpandedFull;
                  }}
                  class="cursor-pointer rounded px-1.5 py-0.5 text-[10px] opacity-70 transition hover:bg-[var(--bg-hover)] hover:opacity-100"
                  style="color: var(--text-secondary);"
                >
                  {reasoningExpandedFull ? '限高' : '展开全部'}
                </button>
              {/if}
              {#if reasoningOpen}
                <button
                  type="button"
                  onclick={(e) => void handleCopyReasoning(e)}
                  class="cursor-pointer rounded p-1 opacity-60 transition hover:bg-[var(--bg-hover)] hover:opacity-100"
                  title="复制思考过程"
                >
                  {#if reasoningCopied}
                    <Check class="h-3 w-3 text-emerald-500" />
                  {:else}
                    <Copy class="h-3 w-3" />
                  {/if}
                </button>
              {/if}
              {#if reasoningOpen}
                <ChevronDown class="h-3.5 w-3.5 opacity-60" />
              {:else}
                <ChevronRight class="h-3.5 w-3.5 opacity-60" />
              {/if}
            </div>
          </div>
          {#if reasoningOpen}
            <div class="relative border-t" style="border-color: var(--border-subtle);">
              {#if isThinking}
                <div
                  class="pointer-events-none absolute inset-x-0 top-0 z-10 h-6"
                  style="background: linear-gradient(to bottom, var(--bg-elevated), transparent);"
                ></div>
              {/if}
              <div
                bind:this={thinkingScrollEl}
                class="overflow-y-auto px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap {reasoningExpandedFull
                  ? 'max-h-none'
                  : isThinking
                    ? 'max-h-36'
                    : 'max-h-72'}"
                style="color: var(--text-secondary);"
              >
                {message.reasoning}
              </div>
            </div>
          {/if}
        </div>
      {/if}

      {#if message.webSearch}
        <div
          class="overflow-hidden rounded-xl border"
          style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
        >
          <div
            role="button"
            tabindex="0"
            onclick={() => (searchOpen = !searchOpen)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                searchOpen = !searchOpen;
              }
            }}
            class="flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs transition hover:bg-[var(--bg-hover)]"
            style="color: var(--text-secondary);"
          >
            <div class="flex min-w-0 items-center gap-2">
              <Globe class="h-3.5 w-3.5 shrink-0" style="color: var(--accent);" />
              <span class="truncate font-medium">联网搜索：{message.webSearch.query}</span>
              {#if message.webSearch.redactedQuery}
                <span
                  class="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px]"
                  style="background-color: var(--accent-soft); color: var(--accent);"
                  title="发送给搜索引擎前已自动脱敏敏感词"
                >
                  已脱敏
                </span>
              {/if}
            </div>
            <div class="flex shrink-0 items-center gap-2 text-[11px]" style="color: var(--text-muted);">
              {#if message.webSearch.durationMs > 0}
                <span>{(message.webSearch.durationMs / 1000).toFixed(1)}s</span>
              {/if}
              <span
                class={message.webSearch.results.length === 0 && message.webSearch.failed
                  ? 'text-amber-600 dark:text-amber-300'
                  : ''}
              >
                {message.webSearch.results.length > 0
                  ? `${message.webSearch.results.length} 条结果`
                  : message.webSearch.failed
                    ? '搜索失败'
                    : '无结果'}
              </span>
              {#if searchOpen}
                <ChevronDown class="h-3.5 w-3.5 opacity-60" />
              {:else}
                <ChevronRight class="h-3.5 w-3.5 opacity-60" />
              {/if}
            </div>
          </div>

          {#if !searchOpen && message.webSearch.results.length === 0 && message.webSearch.error}
            <div
              class="border-t px-3 py-1.5 text-[11px] text-amber-600 dark:text-amber-300"
              style="border-color: var(--border-subtle);"
            >
              {message.webSearch.error}
            </div>
          {/if}

          {#if searchOpen}
            <div class="space-y-1.5 border-t px-3 py-2.5" style="border-color: var(--border-subtle);">
              {#if message.webSearch.error}
                <div class="text-[11px] text-amber-600 dark:text-amber-300">
                  {message.webSearch.error}
                </div>
              {/if}
              {#each message.webSearch.results as item, idx (`${item.url}-${idx}`)}
                <a
                  href={/^https?:\/\//i.test(item.url) ? item.url : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="flex items-center justify-between gap-3 rounded-lg border px-2.5 py-1.5 text-xs transition hover:bg-[var(--bg-hover)]"
                  style="background-color: var(--bg-app); border-color: var(--border-subtle);"
                >
                  <div class="min-w-0 flex-1">
                    <div class="truncate font-medium" style="color: var(--text-primary);">{item.title}</div>
                    {#if item.snippet}
                      <div class="mt-0.5 line-clamp-1 text-[10.5px]" style="color: var(--text-muted);">
                        {item.snippet}
                      </div>
                    {/if}
                  </div>
                  <span
                    class="inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px]"
                    style="color: var(--text-muted);"
                  >
                    <span>{item.domain}</span>
                    <ExternalLink class="h-2.5 w-2.5" />
                  </span>
                </a>
              {/each}
            </div>
          {/if}
        </div>
      {/if}

      {#if message.content?.startsWith('__AICHAT_MEDIA_STATUS__:')}
        {#if isStreaming}
          <div class="flex items-center gap-2 py-1 text-xs">
            <img
              src="aichat-mascot.png"
              alt=""
              aria-hidden="true"
              class="animate-mascot-bob h-6 w-6 shrink-0 select-none object-contain"
              draggable="false"
            />
            <span class="shimmer-text font-medium">
              {message.content.slice('__AICHAT_MEDIA_STATUS__:'.length)}
            </span>
          </div>
        {/if}
      {:else if message.content}
        <div class="min-w-0">
          <MarkdownRenderer
            content={message.content}
            {codeWrap}
            {preserveLineBreaks}
            {isStreaming}
          />
          {#if isStreaming && !isThinking}
            <span class="streaming-cursor"></span>
          {/if}
        </div>
      {:else if isStreaming && !message.reasoning}
        <div class="flex items-center gap-2 py-1 text-xs">
          <img
            src="aichat-mascot.png"
            alt=""
            aria-hidden="true"
            class="animate-mascot-bob h-6 w-6 shrink-0 select-none object-contain"
            draggable="false"
          />
          <span class="shimmer-text font-medium">{t.generating}</span>
        </div>
      {/if}

      {#if message.error}
        <div
          class="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300"
        >
          <CircleExclamationPoint class="mt-0.5 h-4 w-4 shrink-0" />
          <div class="min-w-0 flex-1 break-words">
            <div class="font-medium">{t.requestError}</div>
            <div class="mt-0.5 opacity-90">{message.error}</div>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onclick={() => onRegenerate(conversationId, message.id)}
                class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-500/25 px-2.5 py-1 text-[11px] transition hover:bg-red-500/15"
              >
                <RotateCcw class="h-3 w-3" />
                <span>重试</span>
              </button>
              <button
                type="button"
                onclick={() => {
                  void navigator.clipboard.writeText(message.error || '');
                  errCopied = true;
                  window.setTimeout(() => (errCopied = false), 1500);
                }}
                class="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-red-500/25 px-2.5 py-1 text-[11px] transition hover:bg-red-500/15"
              >
                {#if errCopied}
                  <Check class="h-3 w-3" />
                {:else}
                  <Copy class="h-3 w-3" />
                {/if}
                <span>{errCopied ? '已复制' : '复制报错'}</span>
              </button>
            </div>
          </div>
        </div>
      {/if}

      {#if !isStreaming && showMessageMeta && hasTokenUsage}
        <div
          class="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 font-mono text-[11px]"
          style="color: var(--text-muted);"
        >
          {#if (message.usage?.promptTokens ?? 0) > 0}
            <span title="输入 Tokens">
              ↑ {formatExactTokens(message.usage!.promptTokens!)} tokens{message.usage!.cachedTokens &&
              message.usage!.cachedTokens > 0
                ? ` (${formatExactTokens(message.usage!.cachedTokens)} cached)`
                : ''}
            </span>
          {/if}
          {#if (message.usage?.completionTokens ?? 0) > 0}
            <span title="输出 Tokens">
              ↓ {formatExactTokens(message.usage!.completionTokens!)} tokens
            </span>
          {/if}
          {#if (message.usage?.completionTokens ?? 0) > 0 &&
            message.durationMs !== undefined &&
            message.durationMs >= 250}
            <span class="inline-flex items-center gap-1" title="平均输出速度">
              <Zap class="h-3 w-3 opacity-75" />
              {(message.usage!.completionTokens! / (message.durationMs / 1000)).toFixed(1)} tok/s
            </span>
          {/if}
          {#if !totalSeconds && message.durationMs !== undefined && message.durationMs >= 200}
            <span class="inline-flex items-center gap-1" title="总耗时">
              <Clock class="h-3 w-3 opacity-75" />
              {(message.durationMs / 1000).toFixed(1)}s
            </span>
          {/if}
        </div>
      {/if}

      {#if !isStreaming}
        <div
          class="flex items-center gap-0.5 pt-0.5 transition-opacity {translationOpen || modelPickerOpen
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}"
        >
          {#if hasVisibleContent}
            <Tooltip label={copied ? t.copied : t.copy} position="bottom">
              <button
                type="button"
                onclick={handleCopy}
                class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
                style="color: var(--text-muted);"
                aria-label={t.copy}
              >
                {#if copied}
                  <Check class="h-3.5 w-3.5 text-emerald-500" />
                {:else}
                  <Copy class="h-3.5 w-3.5" />
                {/if}
              </button>
            </Tooltip>
          {/if}
          {#if hasVisibleContent && !isMediaOnlyReply}
            <Tooltip label={translationOpen ? '收起译文' : '翻译'} position="bottom">
              <button
                type="button"
                onclick={() => void runTranslate()}
                class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
                style="color: {translationOpen ? 'var(--accent)' : 'var(--text-muted)'};"
                aria-label="翻译"
              >
                <Languages class="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          {/if}
          <Tooltip label={t.retry} position="bottom">
            <button
              type="button"
              onclick={() => onRegenerate(conversationId, message.id)}
              class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              aria-label={t.retry}
            >
              <RotateCcw class="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          {#if availableModels.length > 1}
            <div bind:this={modelPickerEl} class="relative">
              <Tooltip label="换模型重试" position="bottom">
                <button
                  type="button"
                  onclick={() => (modelPickerOpen = !modelPickerOpen)}
                  class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
                  style="color: {modelPickerOpen ? 'var(--accent)' : 'var(--text-muted)'};"
                  aria-label="换模型重试"
                >
                  <Sparkles class="h-3.5 w-3.5" />
                </button>
              </Tooltip>
              {#if modelPickerOpen}
                <div
                  class="animate-modal-in absolute bottom-full left-0 z-40 mb-1.5 max-h-60 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border p-1.5 shadow-xl"
                  style="background-color: var(--bg-surface); border-color: var(--border-strong);"
                >
                  <div class="px-2 py-1 text-[10px] font-medium" style="color: var(--text-muted);">
                    选择模型重新生成
                  </div>
                  {#each availableModels as opt (`${opt.providerId}:${opt.model}`)}
                    <button
                      type="button"
                      onclick={() => {
                        modelPickerOpen = false;
                        onRegenerate(conversationId, message.id, {
                          providerId: opt.providerId,
                          model: opt.model,
                        });
                      }}
                      class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                      style="color: var(--text-primary);"
                    >
                      <ModelIcon name={opt.model} fallbackName={opt.providerName} size={15} />
                      <span class="truncate">{opt.displayName || opt.model}</span>
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          {/if}
          {#if hasVisibleContent}
            <Tooltip label="导出此条 Markdown" position="bottom">
              <button
                type="button"
                onclick={handleExportSingle}
                class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
                style="color: var(--text-muted);"
                aria-label="导出此条 Markdown"
              >
                <Download class="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          {/if}
          {#if onFork}
            <Tooltip label="从此消息分叉对话" position="bottom">
              <button
                type="button"
                onclick={() => onFork(conversationId, message.id)}
                class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
                style="color: var(--text-muted);"
                aria-label="分叉"
              >
                <GitBranch class="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          {/if}
          <Tooltip label={t.delete} position="bottom">
            <button
              type="button"
              onclick={handleDelete}
              class="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 transition hover:bg-red-500/10 hover:text-red-500"
              style="color: var(--text-muted);"
              aria-label={t.delete}
            >
              <Trash class="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      {/if}
      {@render translationCard(false)}
    </div>
  </div>
{/if}
