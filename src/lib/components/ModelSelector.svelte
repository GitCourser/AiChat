<script lang="ts">
  import { Check, ChevronDown, Search, Settings } from '@lucide/svelte';
  import { chat, actions } from '../../store/chatStore.svelte';
  import { getModelDisplayName } from '../defaults';
  import { useI18n } from '../i18n';
  import ModelIcon from './ModelIcon.svelte';

  let open = $state(false);
  let query = $state('');
  let wrapperEl = $state<HTMLDivElement | null>(null);
  let { t } = $derived(useI18n());

  let providers = $derived(chat.providers);
  let settings = $derived(chat.settings);
  let activeConv = $derived(chat.conversations.find((c) => c.id === chat.activeConversationId));
  let currentProviderId = $derived(activeConv?.providerId ?? settings.activeProviderId);
  let currentModel = $derived(activeConv?.model ?? settings.activeModel);

  let grouped = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return providers
      .filter((p) => p.enabled && p.models.length > 0)
      .map((p) => ({
        provider: p,
        models: q
          ? p.models.filter((m) => {
              const alias = getModelDisplayName(p, m).toLowerCase();
              return m.toLowerCase().includes(q) || alias.includes(q) || p.name.toLowerCase().includes(q);
            })
          : p.models,
      }))
      .filter((g) => g.models.length > 0);
  });

  let activeProvider = $derived(providers.find((p) => p.id === currentProviderId && p.enabled));
  let currentModelDisplay = $derived(getModelDisplayName(activeProvider, currentModel));
  let hasAnyEnabled = $derived(providers.some((p) => p.enabled && p.models.length > 0));

  $effect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapperEl && !wrapperEl.contains(e.target as Node)) {
        open = false;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') open = false;
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  });
</script>

{#if !hasAnyEnabled}
  <button
    type="button"
    onclick={() => actions.setSettingsOpen(true, 'providers')}
    class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition hover:opacity-90"
    style="border-color: var(--border-strong); background-color: var(--accent-soft); color: var(--accent);"
  >
    <Settings class="h-3.5 w-3.5" />
    <span>{t.configureModelApi}</span>
  </button>
{:else}
  <div bind:this={wrapperEl} class="relative">
    <button
      type="button"
      onclick={() => (open = !open)}
      class="inline-flex max-w-[260px] cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition"
      style="border-color: {open ? 'var(--border-strong)' : 'var(--border-subtle)'}; background-color: {open
        ? 'var(--bg-elevated)'
        : 'var(--bg-surface)'}; color: var(--text-primary);"
      title={activeProvider ? `${activeProvider.name} · ${currentModel}` : currentModel}
    >
      <ModelIcon name={currentModel} fallbackName={activeProvider?.name} size={18} />
      <span class="truncate">{currentModelDisplay}</span>
      <ChevronDown
        class="h-3.5 w-3.5 shrink-0 transition-transform {open ? 'rotate-180' : ''}"
        style="color: var(--text-muted);"
      />
    </button>

    {#if open}
      <div
        class="animate-modal-in absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border shadow-xl"
        style="background-color: var(--bg-surface); border-color: var(--border-strong);"
      >
        <div class="border-b p-2" style="border-color: var(--border-subtle);">
          <div class="relative">
            <Search
              class="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
              style="color: var(--text-muted);"
            />
            <input
              bind:value={query}
              type="text"
              placeholder={t.searchModels}
              class="w-full rounded-lg py-1.5 pr-2.5 pl-8 text-sm outline-none"
              style="background-color: var(--bg-elevated); color: var(--text-primary);"
            />
          </div>
        </div>

        <div class="max-h-80 overflow-y-auto p-1.5">
          {#if grouped.length === 0}
            <div class="px-3 py-6 text-center text-xs" style="color: var(--text-muted);">
              {t.noMatchingModels}
            </div>
          {:else}
            {#each grouped as { provider, models } (provider.id)}
              <div class="mb-2 last:mb-0">
                <div
                  class="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold tracking-wide"
                  style="color: var(--text-muted);"
                >
                  <ModelIcon name={provider.id} fallbackName={provider.name} size={14} />
                  <span>{provider.name}</span>
                </div>
                {#each models as m (m)}
                  {const selected = $derived(provider.id === currentProviderId && m === currentModel)}
                  {const displayName = $derived(getModelDisplayName(provider, m))}
                  {const hasAlias = $derived(displayName !== m)}
                  <button
                    type="button"
                    onclick={() => {
                      actions.selectModel(provider.id, m);
                      open = false;
                      query = '';
                    }}
                    class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-[var(--bg-hover)]"
                    style="background-color: {selected
                      ? 'var(--accent-soft)'
                      : 'transparent'}; color: {selected ? 'var(--accent)' : 'var(--text-primary)'};"
                  >
                    <ModelIcon name={m} fallbackName={provider.name} size={18} />
                    <div class="min-w-0 flex-1">
                      <div class="truncate">{displayName}</div>
                      {#if hasAlias}
                        <div class="truncate font-mono text-[10px]" style="color: var(--text-muted);">
                          {m}
                        </div>
                      {/if}
                    </div>
                    {#if selected}
                      <Check class="h-4 w-4 shrink-0" />
                    {/if}
                  </button>
                {/each}
              </div>
            {/each}
          {/if}
        </div>

        <div class="border-t p-1.5" style="border-color: var(--border-subtle);">
          <button
            type="button"
            onclick={() => {
              open = false;
              actions.setSettingsOpen(true, 'providers');
            }}
            class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition hover:opacity-80"
            style="color: var(--text-secondary);"
          >
            <Settings class="h-3.5 w-3.5" />
            <span>{t.manageProviders}</span>
          </button>
        </div>
      </div>
    {/if}
  </div>
{/if}
