<script lang="ts">
  import { onMount } from 'svelte';
  import {
    ChartColumn,
    Bot,
    Brain,
    Globe,
    Info,
    Keyboard,
    Palette,
    Server,
    ShieldCheck,
    SlidersHorizontal,
    X,
  } from '@lucide/svelte';
  import { chat, actions, type SettingsTab } from '../../store/chatStore.svelte';
  import { useI18n } from '../i18n';
  import ProvidersTab from './settings/ProvidersTab.svelte';
  import AssistantsTab from './settings/AssistantsTab.svelte';
  import AppearanceTab from './settings/AppearanceTab.svelte';
  import ProxyTab from './settings/ProxyTab.svelte';
  import GeneralTab from './settings/GeneralTab.svelte';
  import AboutTab from './settings/AboutTab.svelte';
  import ShortcutsTab from './settings/ShortcutsTab.svelte';
  import PrivacyTab from './settings/PrivacyTab.svelte';
  import MemoryTab from './MemoryTab.svelte';
  import UsageTab from './UsageTab.svelte';

  let { t } = $derived(useI18n());
  let settingsOpen = $derived(chat.settingsOpen);
  let settingsTab = $derived(chat.settingsTab);

  let contentEl = $state<HTMLDivElement | null>(null);

  $effect(() => {
    settingsTab;
    if (contentEl) contentEl.scrollTop = 0;
  });

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && chat.settingsOpen) {
        actions.setSettingsOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  let tabs = $derived<Array<{
    id: SettingsTab;
    label: string;
    icon: typeof Server;
  }>>([
    { id: 'providers', label: t.tabProviders, icon: Server },
    { id: 'assistants', label: t.tabAssistants, icon: Bot },
    { id: 'memory', label: t.tabMemory, icon: Brain },
    { id: 'appearance', label: t.tabAppearance, icon: Palette },
    { id: 'proxy', label: t.tabProxy, icon: Globe },
    { id: 'privacy', label: t.tabPrivacy, icon: ShieldCheck },
    { id: 'usage', label: t.tabUsage, icon: ChartColumn },
    { id: 'shortcuts', label: t.tabShortcuts, icon: Keyboard },
    { id: 'general', label: t.tabGeneral, icon: SlidersHorizontal },
    { id: 'about', label: t.tabAbout, icon: Info },
  ]);
</script>

{#if settingsOpen}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[4px] sm:p-6"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) actions.setSettingsOpen(false);
    }}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.settingsTitle}
      tabindex="-1"
      class="animate-modal-in flex h-[86vh] max-h-[740px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border"
      style="background-color: var(--bg-surface); border-color: var(--border-strong);"
    >
      <div
        class="flex h-14 shrink-0 items-center justify-between border-b px-5"
        style="border-color: var(--border-subtle);"
      >
        <div class="flex items-center gap-2.5">
          <h2 class="text-base font-semibold">{t.settingsTitle}</h2>
        </div>
        <button
          type="button"
          onclick={() => actions.setSettingsOpen(false)}
          aria-label={t.closeSettings}
          title={t.closeSettings}
          class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary);"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav
          class="flex shrink-0 gap-1 overflow-x-auto border-b p-2 sm:w-40 sm:flex-col sm:border-r sm:border-b-0 sm:p-2.5 md:w-44"
          style="background-color: var(--bg-sidebar); border-color: var(--border-subtle);"
        >
          {#each tabs as tab (tab.id)}
            {const Icon = $derived(tab.icon)}
            {const active = $derived(settingsTab === tab.id)}
            <button
              type="button"
              onclick={() => actions.setSettingsTab(tab.id)}
              class="flex shrink-0 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition sm:w-full"
              style="background-color: {active
                ? 'var(--accent-soft)'
                : 'transparent'}; color: {active
                ? 'var(--accent)'
                : 'var(--text-secondary)'};"
            >
              <Icon class="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          {/each}
        </nav>

        <div bind:this={contentEl} class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          {#if settingsTab === 'providers'}
            <ProvidersTab />
          {:else if settingsTab === 'assistants'}
            <AssistantsTab />
          {:else if settingsTab === 'memory'}
            <MemoryTab />
          {:else if settingsTab === 'appearance'}
            <AppearanceTab />
          {:else if settingsTab === 'proxy'}
            <ProxyTab />
          {:else if settingsTab === 'privacy'}
            <PrivacyTab />
          {:else if settingsTab === 'usage'}
            <UsageTab />
          {:else if settingsTab === 'shortcuts'}
            <ShortcutsTab />
          {:else if settingsTab === 'general'}
            <GeneralTab />
          {:else if settingsTab === 'about'}
            <AboutTab />
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
