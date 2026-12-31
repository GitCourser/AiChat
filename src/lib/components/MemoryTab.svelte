<script lang="ts">
  import { untrack } from 'svelte';
  import { Bot, Check, Globe, Pencil, Plus, Trash, X } from '@lucide/svelte';
  import { Toggle } from 'flowbite-svelte';
  import { chat, actions } from '../../store/chatStore.svelte';
  import { DEFAULT_MEMORY_SETTINGS } from '../memory';
  import { confirmDialog } from './ConfirmDialog.svelte';
  import Select from './Select.svelte';
  import type { MemoryItem, MemoryScope } from '../../types';

  let memories = $derived(chat.memories);
  let assistants = $derived(chat.assistants);
  let settings = $derived(chat.settings);
  let memCfg = $derived({ ...DEFAULT_MEMORY_SETTINGS, ...(settings.memory ?? {}) });

  let filterScope = $state<'all' | MemoryScope>('all');
  let draftContent = $state('');
  let draftScope = $state<MemoryScope>('global');
  let draftAssistantId = $state(untrack(() => settings.activeAssistantId || assistants[0]?.id || 'general'));
  let editingId = $state<string | null>(null);
  let editingText = $state('');

  let assistantNameMap = $derived(new Map(assistants.map((a) => [a.id, a.name])));

  let filtered = $derived(
    filterScope === 'all' ? memories : memories.filter((m) => m.scope === filterScope),
  );
  let globalCount = $derived(memories.filter((m) => m.scope === 'global').length);
  let assistantCount = $derived(memories.filter((m) => m.scope === 'assistant').length);

  function handleAdd() {
    const trimmed = draftContent.trim();
    if (!trimmed) return;
    actions.addMemory(trimmed, draftScope, draftScope === 'assistant' ? draftAssistantId : undefined);
    draftContent = '';
  }

  function startEdit(item: MemoryItem) {
    editingId = item.id;
    editingText = item.content;
  }

  function saveEdit() {
    if (!editingId) return;
    const trimmed = editingText.trim();
    if (!trimmed) return;
    actions.updateMemory(editingId, { content: trimmed });
    editingId = null;
    editingText = '';
  }

  function handleDelete(item: MemoryItem) {
    void (async () => {
      const ok = await confirmDialog({
        title: '删除记忆',
        message: '确定删除这条本地记忆吗？删除后无法恢复。',
        confirmText: '删除',
        cancelText: '取消',
        danger: true,
      });
      if (ok) actions.deleteMemory(item.id);
    })();
  }

  function handleClearFiltered() {
    void (async () => {
      const label =
        filterScope === 'global'
          ? '全局记忆'
          : filterScope === 'assistant'
            ? '助手专属记忆'
            : '全部记忆';
      const ok = await confirmDialog({
        title: `清空${label}`,
        message: `确定清空${label}吗？清空后无法恢复。`,
        confirmText: '清空',
        cancelText: '取消',
        danger: true,
      });
      if (ok) actions.clearMemories(filterScope === 'all' ? undefined : filterScope);
    })();
  }
</script>

<div class="max-w-2xl space-y-5">
  <section
    class="divide-y rounded-2xl border"
    style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
  >
    <div
      class="flex items-center justify-between gap-3 px-4 py-3"
      style="border-color: var(--border-subtle);"
    >
      <div class="min-w-0">
        <div class="flex items-center gap-1.5 text-sm font-medium">
          <Globe class="h-3.5 w-3.5" style="color: var(--accent);" />
          <span>全局记忆</span>
        </div>
        <p class="mt-0.5 text-xs" style="color: var(--text-muted);">
          所有对话共享的长期偏好（如称呼、语言习惯、工作背景）
        </p>
      </div>
      <Toggle
        checked={memCfg.globalEnabled}
        class="[&>span]:me-0"
        onchange={(e) =>
          actions.updateSettings({ memory: { ...memCfg, globalEnabled: e.currentTarget.checked } })}
      />
    </div>

    <div
      class="flex items-center justify-between gap-3 px-4 py-3"
      style="border-color: var(--border-subtle);"
    >
      <div class="min-w-0">
        <div class="flex items-center gap-1.5 text-sm font-medium">
          <Bot class="h-3.5 w-3.5" style="color: var(--accent);" />
          <span>助手专属记忆</span>
        </div>
        <p class="mt-0.5 text-xs" style="color: var(--text-muted);">
          仅在使用对应助手预设时生效，避免不同角色记忆串台
        </p>
      </div>
      <Toggle
        checked={memCfg.assistantEnabled}
        class="[&>span]:me-0"
        onchange={(e) =>
          actions.updateSettings({ memory: { ...memCfg, assistantEnabled: e.currentTarget.checked } })}
      />
    </div>
  </section>

  <section
    class="space-y-3 rounded-2xl border p-4"
    style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="text-xs font-medium" style="color: var(--text-secondary);">添加一条本地记忆</div>
      <div class="flex items-center gap-2">
        <div
          class="inline-flex rounded-lg border p-0.5"
          style="border-color: var(--border-subtle); background-color: var(--bg-surface);"
        >
          {#each ['global', 'assistant'] as const as sc (sc)}
            {const active = $derived(draftScope === sc)}
            <button
              type="button"
              onclick={() => (draftScope = sc)}
              class="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition"
              style="background-color: {active
                ? 'var(--accent-soft)'
                : 'transparent'}; color: {active ? 'var(--accent)' : 'var(--text-muted)'};"
            >
              {sc === 'global' ? '全局' : '助手专属'}
            </button>
          {/each}
        </div>
        {#if draftScope === 'assistant' && assistants.length > 0}
          <div class="min-w-[130px]">
            <Select
              size="sm"
              ariaLabel="选择记忆所属助手"
              value={draftAssistantId}
              onChange={(v) => (draftAssistantId = v)}
              options={assistants.map((a) => ({ value: a.id, label: a.name }))}
            />
          </div>
        {/if}
      </div>
    </div>

    <textarea
      bind:value={draftContent}
      onkeydown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          handleAdd();
        }
      }}
      rows="2"
      placeholder="例如：回答尽量简洁，优先使用简体中文；解释技术问题时用零基础比喻。"
      class="w-full resize-none rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none focus:border-[var(--accent)]"
      style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
    ></textarea>

    <div class="flex items-center justify-between gap-2">
      <span class="text-[11px]" style="color: var(--text-muted);">
        仅保存在本机 · 发送前同样经过隐私脱敏处理
      </span>
      <button
        type="button"
        disabled={!draftContent.trim()}
        onclick={handleAdd}
        class="inline-flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
        style="background-color: var(--accent);"
      >
        <Plus class="h-3.5 w-3.5" />
        <span>添加记忆</span>
      </button>
    </div>
  </section>

  <section class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        {#each [{ id: 'all', label: `全部 (${memories.length})` }, { id: 'global', label: `全局 (${globalCount})` }, { id: 'assistant', label: `助手专属 (${assistantCount})` }] as const as opt (opt.id)}
          {const active = $derived(filterScope === opt.id)}
          <button
            type="button"
            onclick={() => (filterScope = opt.id)}
            class="cursor-pointer rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition"
            style="background-color: {active
              ? 'var(--accent-soft)'
              : 'var(--bg-elevated)'}; color: {active ? 'var(--accent)' : 'var(--text-secondary)'};"
          >
            {opt.label}
          </button>
        {/each}
      </div>

      {#if filtered.length > 0}
        <button
          type="button"
          onclick={handleClearFiltered}
          class="cursor-pointer rounded-lg px-2 py-1 text-[11px] transition hover:bg-red-500/10 hover:text-red-500"
          style="color: var(--text-muted);"
        >
          清空
        </button>
      {/if}
    </div>

    {#if filtered.length === 0}
      <div
        class="rounded-2xl border border-dashed px-4 py-8 text-center text-xs"
        style="border-color: var(--border-subtle); color: var(--text-muted);"
      >
        还没有保存的记忆。添加后，AI 会在新对话中自动参考你的偏好。
      </div>
    {:else}
      <div class="space-y-2">
        {#each filtered as item (item.id)}
          {const isEditing = $derived(editingId === item.id)}
          {const assistantLabel = $derived(item.assistantId
            ? (assistantNameMap.get(item.assistantId) ?? '已删除助手')
            : '')}
          <div
            class="rounded-xl border px-3.5 py-2.5 transition"
            style="background-color: var(--bg-elevated); border-color: var(--border-subtle); opacity: {item.enabled
              ? 1
              : 0.6};"
          >
            {#if isEditing}
              <div class="space-y-2">
                <textarea
                  bind:value={editingText}
                  rows="2"
                  class="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
                  style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
                ></textarea>
                <div class="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onclick={() => (editingId = null)}
                    class="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                    style="border-color: var(--border-subtle); color: var(--text-secondary);"
                  >
                    <X class="h-3 w-3" />
                    <span>取消</span>
                  </button>
                  <button
                    type="button"
                    onclick={saveEdit}
                    class="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-white"
                    style="background-color: var(--accent);"
                  >
                    <Check class="h-3 w-3" />
                    <span>保存</span>
                  </button>
                </div>
              </div>
            {:else}
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0 flex-1 space-y-1">
                  <p class="break-words whitespace-pre-wrap text-xs leading-relaxed" style="color: var(--text-primary);">
                    {item.content}
                  </p>
                  <div class="flex items-center gap-1.5 text-[10.5px]" style="color: var(--text-muted);">
                    <span
                      class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5"
                      style="background-color: var(--bg-surface); color: {item.scope === 'global'
                        ? 'var(--accent)'
                        : 'var(--text-secondary)'};"
                    >
                      {#if item.scope === 'global'}
                        <Globe class="h-2.5 w-2.5" />
                        <span>全局</span>
                      {:else}
                        <Bot class="h-2.5 w-2.5" />
                        <span>{assistantLabel}</span>
                      {/if}
                    </span>
                  </div>
                </div>
                <div class="flex shrink-0 items-center gap-1.5">
                  <label class="relative inline-flex cursor-pointer items-center" title={item.enabled ? '已启用' : '已停用'}>
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      class="peer sr-only"
                      onchange={(e) => actions.updateMemory(item.id, { enabled: e.currentTarget.checked })}
                    />
                    <span class="h-4 w-7 rounded-full bg-zinc-400/40 transition peer-checked:bg-[var(--accent)]"></span>
                    <span
                      class="absolute top-0.5 left-0.5 h-3 w-3 rounded-full bg-white shadow transition peer-checked:translate-x-3"
                    ></span>
                  </label>
                  <button
                    type="button"
                    onclick={() => startEdit(item)}
                    class="cursor-pointer rounded-md p-1 opacity-70 transition hover:bg-[var(--bg-hover)] hover:opacity-100"
                    title="编辑"
                  >
                    <Pencil class="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onclick={() => handleDelete(item)}
                    class="cursor-pointer rounded-md p-1 opacity-65 transition hover:bg-red-500/10 hover:text-red-500 hover:opacity-100"
                    title="删除"
                  >
                    <Trash class="h-3 w-3" />
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </section>
</div>
