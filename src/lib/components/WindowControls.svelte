<script lang="ts">
  import { isTauriRuntime } from '../api';

  let maximized = $state(false);

  $effect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        if (active) maximized = await win.isMaximized();
        unlisten = await win.onResized(async () => {
          if (active) maximized = await win.isMaximized();
        });
      } catch {
        // ignore outside Tauri
      }
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  });

  function handleMinimize() {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().minimize(),
    );
  }

  function handleToggleMaximize() {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().toggleMaximize(),
    );
  }

  function handleClose() {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow().close(),
    );
  }
</script>

{#if isTauriRuntime()}
  <div class="ml-1 flex h-full shrink-0 items-center border-l pl-1" style="border-color: var(--border-subtle);">
    <button
      type="button"
      onclick={handleMinimize}
      class="flex h-8 w-9 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[var(--bg-hover)]"
      style="color: var(--text-secondary);"
      aria-label="Minimize"
    >
      <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M5 12h14" />
      </svg>
    </button>
    <button
      type="button"
      onclick={handleToggleMaximize}
      class="flex h-8 w-9 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[var(--bg-hover)]"
      aria-label={maximized ? 'Restore' : 'Maximize'}
    >
      {#if maximized}
        <svg viewBox="0 0 24 24" class="h-3 w-3 -scale-x-100" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      {:else}
        <svg viewBox="0 0 24 24" class="h-3 w-3" fill="none" stroke="currentColor" stroke-width="2">
          <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
        </svg>
      {/if}
    </button>
    <button
      type="button"
      onclick={handleClose}
      class="flex h-8 w-9 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[#e81123] hover:text-white"
      style="color: var(--text-secondary);"
      aria-label="Close"
    >
      <svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </svg>
    </button>
  </div>
{/if}
