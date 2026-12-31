<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { RotateCcw, SlidersHorizontal, X } from '@lucide/svelte';
  import type { Conversation, ConversationOverrides } from '../../types';
  import { chat, actions } from '../../store/chatStore.svelte';
  import Select from './Select.svelte';

  interface Props {
    conversation: Conversation;
    onClose: () => void;
  }

  let { conversation, onClose }: Props = $props();

  const CONTEXT_OPTIONS = [
    { value: 'inherit', label: '跟随全局' },
    { value: '0', label: '不限制' },
    { value: '4', label: '最近 4 条' },
    { value: '8', label: '最近 8 条' },
    { value: '16', label: '最近 16 条' },
    { value: '32', label: '最近 32 条' },
    { value: '64', label: '最近 64 条' },
  ];

  let settings = $derived(chat.settings);
  let assistants = $derived(chat.assistants);
  let assistant = $derived(assistants.find((a) => a.id === conversation.assistantId));

  const initial = untrack(() => conversation.overrides ?? {});

  let systemPrompt = $state(initial.systemPrompt ?? '');
  let temperature = $state<number | undefined>(initial.temperature);
  let topP = $state<number | undefined>(initial.topP);
  let maxTokens = $state<string>(
    initial.maxTokens !== undefined ? String(initial.maxTokens) : '',
  );
  let contextChoice = $state<string>(
    initial.maxContextMessages !== undefined ? String(initial.maxContextMessages) : 'inherit',
  );

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  let overrideCount = $derived(
    (systemPrompt.trim() ? 1 : 0) +
      (temperature !== undefined ? 1 : 0) +
      (topP !== undefined ? 1 : 0) +
      (maxTokens.trim() ? 1 : 0) +
      (contextChoice !== 'inherit' ? 1 : 0),
  );

  function handleSave() {
    const parsedMaxTokens = Number(maxTokens);
    const next: ConversationOverrides = {};
    if (systemPrompt.trim()) next.systemPrompt = systemPrompt.trim();
    if (temperature !== undefined) next.temperature = temperature;
    if (topP !== undefined) next.topP = topP;
    if (maxTokens.trim() && Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 0) {
      next.maxTokens = Math.round(parsedMaxTokens);
    }
    if (contextChoice !== 'inherit') {
      const n = Number(contextChoice);
      if (Number.isFinite(n) && n >= 0) next.maxContextMessages = n;
    }
    actions.updateConversationOverrides(
      conversation.id,
      Object.keys(next).length > 0 ? next : undefined,
    );
    onClose();
  }

  function handleReset() {
    systemPrompt = '';
    temperature = undefined;
    topP = undefined;
    maxTokens = '';
    contextChoice = 'inherit';
  }
</script>

<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
  role="presentation"
  onclick={(e) => {
    if (e.target === e.currentTarget) onClose();
  }}
>
  <div
    role="dialog"
    aria-modal="true"
    aria-label="对话设置"
    tabindex="-1"
    class="animate-modal-in flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl"
    style="background-color: var(--bg-surface); border-color: var(--border-strong);"
  >
    <div
      class="flex h-13 shrink-0 items-center justify-between border-b px-5"
      style="border-color: var(--border-subtle);"
    >
      <div class="flex min-w-0 items-center gap-2">
        <SlidersHorizontal class="h-4 w-4 shrink-0" style="color: var(--accent);" />
        <h2 class="truncate text-sm font-semibold">对话设置</h2>
        <span
          class="hidden truncate rounded-md px-2 py-0.5 font-mono text-[10.5px] sm:inline-block"
          style="background-color: var(--bg-elevated); color: var(--text-muted);"
        >
          {conversation.model}
        </span>
      </div>
      <button
        type="button"
        onclick={onClose}
        aria-label="关闭"
        class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-secondary);"
      >
        <X class="h-4 w-4" />
      </button>
    </div>

    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium" style="color: var(--text-secondary);">
            本对话指令（系统提示词）
          </span>
          {#if systemPrompt.trim()}
            <button
              type="button"
              onclick={() => (systemPrompt = '')}
              class="cursor-pointer text-[11px] hover:underline"
              style="color: var(--text-muted);"
            >
              跟随助手默认
            </button>
          {/if}
        </div>
        <textarea
          bind:value={systemPrompt}
          rows={3}
          placeholder={assistant?.systemPrompt?.trim()
            ? `留空则沿用「${assistant.name}」的指令`
            : '留空则不额外添加系统提示词'}
          class="w-full resize-none rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
          style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
        ></textarea>
      </div>

      <div
        class="divide-y rounded-2xl border"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="space-y-2 p-3.5" style="border-color: var(--border-subtle);">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-xs font-medium">温度 (Temperature)</div>
              <div class="text-[11px]" style="color: var(--text-muted);">
                {temperature === undefined
                  ? `跟随默认 · ${assistant?.temperature ?? 0.7}`
                  : `当前覆盖 · ${temperature.toFixed(1)}`}
              </div>
            </div>
            <button
              type="button"
              onclick={() =>
                (temperature =
                  temperature === undefined ? (assistant?.temperature ?? 0.7) : undefined)}
              class="cursor-pointer rounded-lg border px-2 py-1 text-[11px] transition hover:bg-[var(--bg-hover)]"
              style="border-color: var(--border-strong); color: {temperature === undefined
                ? 'var(--text-muted)'
                : 'var(--accent)'};"
            >
              {temperature === undefined ? '跟随默认' : '恢复默认'}
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={2}
            step={0.1}
            value={temperature ?? assistant?.temperature ?? 0.7}
            oninput={(e) => (temperature = Number(e.currentTarget.value))}
            class="w-full cursor-pointer accent-[var(--accent)]"
          />
          <div class="flex justify-between text-[10px]" style="color: var(--text-muted);">
            <span>0 精确</span>
            <span>1.0 平衡</span>
            <span>2.0 创意</span>
          </div>
        </div>

        <div class="space-y-2 p-3.5" style="border-color: var(--border-subtle);">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-xs font-medium">Top P</div>
              <div class="text-[11px]" style="color: var(--text-muted);">
                {topP === undefined ? '跟随模型默认' : `当前覆盖 · ${topP.toFixed(2)}`}
              </div>
            </div>
            <button
              type="button"
              onclick={() => (topP = topP === undefined ? (assistant?.topP ?? 0.9) : undefined)}
              class="cursor-pointer rounded-lg border px-2 py-1 text-[11px] transition hover:bg-[var(--bg-hover)]"
              style="border-color: var(--border-strong); color: {topP === undefined
                ? 'var(--text-muted)'
                : 'var(--accent)'};"
            >
              {topP === undefined ? '模型默认' : '恢复默认'}
            </button>
          </div>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            value={topP ?? assistant?.topP ?? 1}
            oninput={(e) => (topP = Number(e.currentTarget.value))}
            class="w-full cursor-pointer accent-[var(--accent)]"
          />
        </div>

        <div
          class="flex items-center justify-between gap-3 p-3.5"
          style="border-color: var(--border-subtle);"
        >
          <div>
            <div class="text-xs font-medium">最大输出 Token 数</div>
            <div class="text-[11px]" style="color: var(--text-muted);">留空则使用模型默认值</div>
          </div>
          <input
            type="text"
            inputmode="numeric"
            value={maxTokens}
            oninput={(e) => (maxTokens = e.currentTarget.value.replace(/\D/g, ''))}
            placeholder="默认"
            class="w-28 rounded-lg border px-2.5 py-1.5 text-right font-mono text-xs outline-none focus:border-[var(--accent)]"
            style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
          />
        </div>

        <div
          class="flex items-center justify-between gap-3 p-3.5"
          style="border-color: var(--border-subtle);"
        >
          <div>
            <div class="text-xs font-medium">上下文消息数上限</div>
            <div class="text-[11px]" style="color: var(--text-muted);">
              全局当前：{settings.maxContextMessages > 0
                ? `最近 ${settings.maxContextMessages} 条`
                : '不限制'}
            </div>
          </div>
          <div class="min-w-[120px]">
            <Select
              size="sm"
              ariaLabel="上下文消息数上限"
              value={contextChoice}
              onChange={(value) => (contextChoice = value)}
              options={CONTEXT_OPTIONS}
            />
          </div>
        </div>
      </div>
    </div>

    <div
      class="flex shrink-0 items-center justify-between gap-2 border-t px-5 py-3"
      style="border-color: var(--border-subtle);"
    >
      <span class="text-[11px]" style="color: var(--text-muted);">
        {overrideCount === 0
          ? '所有参数都跟随全局默认值'
          : `已为当前对话覆盖 ${overrideCount} 项参数`}
      </span>
      <div class="flex items-center gap-2">
        {#if overrideCount > 0}
          <button
            type="button"
            onclick={handleReset}
            class="inline-flex cursor-pointer items-center gap-1 rounded-xl border px-3 py-1.5 text-xs transition hover:bg-[var(--bg-hover)]"
            style="border-color: var(--border-strong); color: var(--text-secondary);"
          >
            <RotateCcw class="h-3 w-3" />
            <span>恢复默认</span>
          </button>
        {/if}
        <button
          type="button"
          onclick={handleSave}
          class="cursor-pointer rounded-xl px-4 py-1.5 text-xs font-medium text-white transition hover:opacity-90"
          style="background-color: var(--accent);"
        >
          完成
        </button>
      </div>
    </div>
  </div>
</div>
