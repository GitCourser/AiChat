<script lang="ts">
  import { untrack } from 'svelte';
  import { ExternalLink, LoaderCircle, RefreshCw } from '@lucide/svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { APP_VERSION, OFFICIAL_GITHUB_REPO } from '../../defaults';
  import { checkGithubUpdate, type GithubUpdateResult } from '../../api';
  import { openExternalUrl } from '../../openExternal';
  import { useI18n } from '../../i18n';
  import MarkdownRenderer from '../MarkdownRenderer.svelte';
  import ToggleRow from './ToggleRow.svelte';

  let { t } = $derived(useI18n());
  let settings = $derived(chat.settings);
  let availableUpdate = $derived(chat.availableUpdate);

  let checking = $state(false);
  let result = $state<GithubUpdateResult | null>(untrack(() => availableUpdate));

  let releaseTargetUrl = $derived(
    result?.releaseUrl && /^https:\/\//i.test(result.releaseUrl)
      ? result.releaseUrl
      : result?.status === 'update-available'
        ? `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest`
        : '',
  );

  function handleOpenRelease() {
    if (releaseTargetUrl) void openExternalUrl(releaseTargetUrl);
  }

  $effect(() => {
    if (availableUpdate?.status === 'update-available' && !result) {
      result = availableUpdate;
    }
  });

  async function handleCheckUpdate() {
    checking = true;
    result = null;
    const res = await checkGithubUpdate(OFFICIAL_GITHUB_REPO, APP_VERSION, {
      proxy: {
        mode: settings.proxyMode ?? 'none',
        url: settings.proxyUrl ?? '',
        bypass: settings.proxyBypass ?? 'localhost,127.0.0.1,::1',
      },
    });
    checking = false;
    result = res;
    if (res.status === 'update-available') {
      actions.setAvailableUpdate(res);
    } else if (res.status === 'up-to-date') {
      actions.setAvailableUpdate(null);
    }
  }
</script>

<div class="max-w-2xl space-y-5">
  <div
    class="flex flex-col items-center rounded-2xl border px-6 py-7 text-center"
    style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
  >
    <img
      src="aichat-logo.png"
      alt="AiChat"
      class="h-[72px] w-[72px] rounded-[22%] object-cover shadow-md"
    />
    <h3 class="mt-3 text-lg font-semibold tracking-tight">AiChat</h3>
    <div
      class="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs"
      style="color: var(--text-muted);"
    >
      <span
        class="rounded-full px-2 py-0.5 font-mono text-[11px]"
        style="background-color: var(--accent-soft); color: var(--accent);"
      >
        v{APP_VERSION}
      </span>
    </div>
    <p class="mt-3 max-w-sm text-xs leading-relaxed" style="color: var(--text-secondary);">
      {t.aboutDesc}
    </p>
  </div>

  <section class="space-y-3">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.secTray}
    </h3>
    <ToggleRow
      title={t.trayIcon}
      description={t.trayIconDesc}
      checked={settings.trayIconEnabled === true}
      onChange={(trayIconEnabled) => actions.updateSettings({ trayIconEnabled })}
    />
  </section>

  <section class="space-y-3">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.secUpdate}
    </h3>
    <ToggleRow
      title={t.autoCheckUpdate}
      description={t.autoCheckUpdateDesc}
      checked={settings.autoCheckUpdate === true}
      onChange={(autoCheckUpdate) => actions.updateSettings({ autoCheckUpdate })}
    />
    <div class="space-y-3 rounded-2xl border p-4" style="border-color: var(--border-subtle);">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 text-xs font-medium">
            <span>当前版本</span>
            <span
              class="rounded-md px-1.5 py-0.5 font-mono text-[11px]"
              style="background-color: var(--accent-soft); color: var(--accent);"
            >
              v{APP_VERSION}
            </span>
          </div>
          <div class="mt-1 text-[11px]" style="color: var(--text-muted);">
            检查官方仓库的最新版本号。
          </div>
        </div>
        <button
          type="button"
          onclick={() => void handleCheckUpdate()}
          disabled={checking}
          class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
          style="background-color: var(--accent);"
        >
          {#if checking}
            <LoaderCircle class="h-3.5 w-3.5 animate-spin" />
          {:else}
            <RefreshCw class="h-3.5 w-3.5" />
          {/if}
          <span>{t.checkUpdate}</span>
        </button>
      </div>

      {#if result}
        <div
          class="space-y-3 rounded-xl px-3.5 py-3 text-xs {result.status === 'error'
            ? 'bg-red-500/10 text-red-600 dark:text-red-300'
            : result.status === 'update-available'
              ? 'border'
              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'}"
          style={result.status === 'update-available'
            ? 'background-color: var(--bg-elevated); border-color: var(--border-strong); color: var(--text-primary);'
            : ''}
        >
          <div class="flex flex-wrap items-center justify-between gap-2 font-medium">
            <span
              class={result.status === 'update-available'
                ? 'text-amber-600 dark:text-amber-300'
                : ''}
            >
              {#if result.status === 'up-to-date'}
                {t.upToDate} (v{APP_VERSION})
              {:else if result.status === 'update-available'}
                {t.updateFound}{result.latestVersion}
              {:else}
                {result.message}
              {/if}
            </span>
            {#if releaseTargetUrl}
              <button
                type="button"
                onclick={handleOpenRelease}
                class="inline-flex cursor-pointer items-center gap-1 text-[11px] underline hover:opacity-80"
                style="color: var(--accent);"
              >
                <span>{t.viewRelease}</span>
                <ExternalLink class="h-3 w-3" />
              </button>
            {/if}
          </div>

          {#if result.status === 'update-available' && result.releaseNotes}
            <div
              class="max-h-44 overflow-y-auto rounded-lg border px-3 py-2 text-[11.5px]"
              style="background-color: var(--bg-app); border-color: var(--border-subtle);"
            >
              <MarkdownRenderer
                content={result.releaseNotes.slice(0, 1800)}
                preserveLineBreaks={true}
              />
            </div>
          {/if}
        </div>
      {/if}

      <div class="text-[11px]" style="color: var(--text-muted);">
        {t.updateProxyNote}
      </div>
    </div>
  </section>
</div>
