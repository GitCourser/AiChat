<script lang="ts">
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { ACCENT_PALETTES } from '../../defaults';
  import { useI18n } from '../../i18n';
  import Select from '../Select.svelte';
  import ToggleRow from './ToggleRow.svelte';
  import type { AccentColor, ChatWidth, FontSize, ThemeMode } from '../../../types';

  let { t } = $derived(useI18n());
  let settings = $derived(chat.settings);
  let accentKeys = $derived(Object.keys(ACCENT_PALETTES) as AccentColor[]);
</script>

<div class="max-w-2xl space-y-5">
  <section class="space-y-3">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.secThemeLayout}
    </h3>

    <div class="grid gap-3 sm:grid-cols-2">
      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          {t.themeMode}
        </span>
        <Select
          ariaLabel={t.themeMode}
          value={settings.theme}
          onChange={(theme) => actions.updateSettings({ theme: theme as ThemeMode })}
          options={[
            { value: 'system', label: t.themeSystem },
            { value: 'light', label: t.themeLight },
            { value: 'dark', label: t.themeDark },
          ]}
        />
      </div>

      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          {t.fontSize}
        </span>
        <Select
          ariaLabel={t.fontSize}
          value={settings.fontSize}
          onChange={(fontSize) => actions.updateSettings({ fontSize: fontSize as FontSize })}
          options={[
            { value: 'sm', label: t.fontSmall },
            { value: 'base', label: t.fontBase },
            { value: 'lg', label: t.fontLarge },
          ]}
        />
      </div>

      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          {t.chatWidth}
        </span>
        <Select
          ariaLabel={t.chatWidth}
          value={settings.chatWidth ?? 'normal'}
          onChange={(chatWidth) => actions.updateSettings({ chatWidth: chatWidth as ChatWidth })}
          options={[
            { value: 'normal', label: t.widthNormal },
            { value: 'wide', label: t.widthWide },
          ]}
        />
      </div>
    </div>

    <div
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
      style="border-color: var(--border-subtle);"
    >
      <div>
        <div class="text-xs font-medium">{t.accentColor}</div>
        <div class="text-[11px]" style="color: var(--text-muted);">{t.accentColorDesc}</div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        {#each accentKeys as key (key)}
          {const p = $derived(ACCENT_PALETTES[key])}
          {const active = $derived((settings.accentColor ?? 'jade') === key)}
          <button
            type="button"
            onclick={() => actions.updateSettings({ accentColor: key })}
            class="flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition"
            style="border-color: {active
              ? p.swatch
              : 'var(--border-subtle)'}; background-color: {active
              ? 'var(--bg-elevated)'
              : 'transparent'}; color: {active
              ? 'var(--text-primary)'
              : 'var(--text-secondary)'};"
            title={p.label}
          >
            <span class="h-3 w-3 rounded-full" style="background-color: {p.swatch};"></span>
            <span>{p.label}</span>
          </button>
        {/each}
      </div>
    </div>
  </section>

  <section class="space-y-2.5 border-t pt-4" style="border-color: var(--border-subtle);">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.secMessageDisplay}
    </h3>
    <ToggleRow
      title={t.expandReasoning}
      description={t.expandReasoningDesc}
      checked={Boolean(settings.expandReasoningByDefault)}
      onChange={(expandReasoningByDefault) =>
        actions.updateSettings({ expandReasoningByDefault })}
    />
    <ToggleRow
      title={t.showMessageMeta}
      description={t.showMessageMetaDesc}
      checked={settings.showMessageMeta ?? true}
      onChange={(showMessageMeta) => actions.updateSettings({ showMessageMeta })}
    />
    <ToggleRow
      title={t.codeWrap}
      description={t.codeWrapDesc}
      checked={Boolean(settings.codeWrap)}
      onChange={(codeWrap) => actions.updateSettings({ codeWrap })}
    />
    <ToggleRow
      title="保留单次换行"
      description="开启后 AI 回复里的单个换行也会直接换行（更适合中文对话、诗歌与清单）"
      checked={settings.preserveLineBreaks ?? true}
      onChange={(preserveLineBreaks) => actions.updateSettings({ preserveLineBreaks })}
    />
  </section>
</div>
