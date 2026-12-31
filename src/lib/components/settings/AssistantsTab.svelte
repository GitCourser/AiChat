<script lang="ts">
  import { Bot, Check, Pencil, Plus, Trash, X } from '@lucide/svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { useI18n } from '../../i18n';

  let { t } = $derived(useI18n());
  let assistants = $derived(chat.assistants);
  let activeAssistantId = $derived(chat.settings.activeAssistantId);

  let selectedId = $state('');
  let editingName = $state(false);
  let nameDraft = $state('');

  $effect(() => {
    if (!selectedId && assistants.length > 0) {
      selectedId = assistants[0].id;
    }
  });

  let selected = $derived(assistants.find((a) => a.id === selectedId) ?? assistants[0]);

  $effect(() => {
    // Reset rename mode whenever selection changes
    selectedId;
    editingName = false;
  });

  function commitName() {
    if (!selected) return;
    if (nameDraft.trim()) actions.updateAssistant(selected.id, { name: nameDraft.trim() });
    editingName = false;
  }

  async function handleDelete() {
    if (!selected) return;
    const { confirmDialog } = await import('../ConfirmDialog.svelte');
    const ok = await confirmDialog({
      title: '删除助手预设',
      message: `确定删除助手「${selected.name}」吗？删除后其提示词将无法恢复。`,
      confirmText: '确认删除',
      cancelText: t.cancel,
      danger: true,
    });
    if (!ok) return;
    const fallback = assistants.find((a) => a.id !== selected.id);
    actions.deleteAssistant(selected.id);
    if (fallback) selectedId = fallback.id;
  }

  function handleAdd() {
    const id = actions.addAssistant({
      name: '新助手',
      description: '自定义系统提示词',
      systemPrompt: '你是一个有帮助的 AI 助手。',
      temperature: 0.7,
    });
    selectedId = id;
  }
</script>

{#if selected}
  <div class="flex flex-col gap-4 md:flex-row">
    <div class="shrink-0 space-y-1 md:w-44">
      {#each assistants as a (a.id)}
        {const active = $derived(a.id === selected?.id)}
        <button
          type="button"
          onclick={() => (selectedId = a.id)}
          class="w-full cursor-pointer overflow-hidden rounded-xl px-3 py-2 text-left text-xs transition"
          style="background-color: {active
            ? 'var(--bg-elevated)'
            : 'transparent'}; color: {active
            ? 'var(--text-primary)'
            : 'var(--text-secondary)'}; font-weight: {active ? 600 : 400};"
        >
          <div class="flex items-center gap-1.5">
            <span class="truncate">{a.name}</span>
            {#if a.id === activeAssistantId}
              <span
                class="shrink-0 rounded px-1 py-0.5 text-[9px] font-medium"
                style="background-color: var(--accent-soft); color: var(--accent);"
              >
                {t.defaultBadge}
              </span>
            {/if}
          </div>
          <div class="mt-0.5 truncate pr-1 text-[10px] opacity-65">{a.description}</div>
        </button>
      {/each}

      <button
        type="button"
        onclick={handleAdd}
        class="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2 text-xs transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-secondary);"
      >
        <Plus class="h-3.5 w-3.5" />
        <span>{t.newAssistant}</span>
      </button>
    </div>

    <div
      class="flex-1 space-y-3.5 rounded-2xl border p-4"
      style="background-color: var(--bg-app); border-color: var(--border-subtle);"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 flex-1 items-center gap-1.5">
          {#if editingName}
            <input
              type="text"
              bind:value={nameDraft}
              onkeydown={(e) => {
                if (e.isComposing) return;
                if (e.key === 'Enter') commitName();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  editingName = false;
                }
              }}
              class="min-w-0 flex-1 rounded-lg border px-2.5 py-1 text-sm font-semibold outline-none"
              style="background-color: var(--bg-surface); border-color: var(--accent); color: var(--text-primary);"
            />
            <button
              type="button"
              onclick={commitName}
              class="cursor-pointer rounded-lg p-1.5 text-emerald-500 transition hover:bg-emerald-500/10"
              title="保存名称"
            >
              <Check class="h-4 w-4" />
            </button>
            <button
              type="button"
              onclick={() => (editingName = false)}
              class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              title="取消"
            >
              <X class="h-4 w-4" />
            </button>
          {:else}
            <span
              class="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md"
              style="background-color: var(--accent-soft); color: var(--accent);"
            >
              <Bot class="h-3.5 w-3.5" />
            </span>
            <span class="truncate text-sm font-semibold" style="color: var(--text-primary);">
              {selected.name}
            </span>
            <button
              type="button"
              onclick={() => {
                nameDraft = selected.name;
                editingName = true;
              }}
              class="shrink-0 cursor-pointer rounded-lg p-1 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              title="修改助手名称"
              aria-label="修改助手名称"
            >
              <Pencil class="h-3.5 w-3.5" />
            </button>
          {/if}
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          {#if selected.id !== activeAssistantId}
            <button
              type="button"
              onclick={() => actions.updateSettings({ activeAssistantId: selected.id })}
              class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
              style="border-color: var(--border-strong); color: var(--text-secondary);"
            >
              {t.setDefault}
            </button>
          {/if}
          {#if assistants.length > 1}
            <button
              type="button"
              onclick={() => void handleDelete()}
              class="cursor-pointer rounded-lg p-1.5 text-red-500 transition hover:bg-red-500/10"
              title="删除助手"
            >
              <Trash class="h-4 w-4" />
            </button>
          {/if}
        </div>
      </div>

      <div>
        <span class="mb-1 block text-[11px] font-medium" style="color: var(--text-muted);">
          {t.shortDesc}
        </span>
        <input
          type="text"
          value={selected.description}
          oninput={(e) => actions.updateAssistant(selected.id, { description: e.currentTarget.value })}
          class="w-full rounded-xl border px-3 py-2 text-xs outline-none"
          style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
        />
      </div>

      <div>
        <span class="mb-1 block text-[11px] font-medium" style="color: var(--text-muted);">
          {t.systemPrompt}
        </span>
        <textarea
          rows={5}
          value={selected.systemPrompt}
          oninput={(e) => actions.updateAssistant(selected.id, { systemPrompt: e.currentTarget.value })}
          class="w-full resize-y rounded-xl border px-3 py-2 text-xs leading-relaxed outline-none"
          style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
        ></textarea>
      </div>

      <div>
        <div class="mb-1 flex items-center justify-between text-[11px]">
          <span class="font-medium" style="color: var(--text-muted);">{t.temperature}</span>
          <span class="font-mono">{selected.temperature.toFixed(1)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={2}
          step={0.1}
          value={selected.temperature}
          oninput={(e) => actions.updateAssistant(selected.id, { temperature: Number(e.currentTarget.value) })}
          class="w-full accent-[var(--accent)]"
        />
        <div class="mt-0.5 flex justify-between text-[10px]" style="color: var(--text-muted);">
          <span>{t.tempPrecise}</span>
          <span>{t.tempBalanced}</span>
          <span>{t.tempCreative}</span>
        </div>
      </div>

      <div
        class="grid gap-3 border-t pt-3 sm:grid-cols-2"
        style="border-color: var(--border-subtle);"
      >
        <div>
          <span class="mb-1 block text-[11px] font-medium" style="color: var(--text-muted);">
            {t.topP}
          </span>
          <input
            type="number"
            min={0.05}
            max={1}
            step={0.05}
            value={selected.topP ?? ''}
            oninput={(e) =>
              actions.updateAssistant(selected.id, {
                topP:
                  e.currentTarget.value === ''
                    ? undefined
                    : Math.min(1, Math.max(0.05, Number(e.currentTarget.value))),
              })}
            placeholder="例如 0.9"
            class="w-full rounded-xl border px-3 py-1.5 text-xs outline-none"
            style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
          />
        </div>

        <div>
          <span class="mb-1 block text-[11px] font-medium" style="color: var(--text-muted);">
            {t.maxTokens}
          </span>
          <input
            type="number"
            min={64}
            max={65536}
            step={256}
            value={selected.maxTokens ?? ''}
            oninput={(e) =>
              actions.updateAssistant(selected.id, {
                maxTokens:
                  e.currentTarget.value === ''
                    ? undefined
                    : Math.max(64, Number(e.currentTarget.value)),
              })}
            placeholder="例如 4096"
            class="w-full rounded-xl border px-3 py-1.5 text-xs outline-none"
            style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
          />
        </div>
      </div>
    </div>
  </div>
{/if}
