<script lang="ts">
  import { onMount } from 'svelte';
  import App from '../lib/components/App.svelte';
  import TrayMenu from '../lib/components/TrayMenu.svelte';
  import { hydrateStore, startPersistence } from '../store/chatStore.svelte';

  let ready = $state(false);
  let isTrayMenu = $state(false);

  onMount(() => {
    isTrayMenu = window.__AICHAT_WINDOW__ === 'tray-menu';
    if (isTrayMenu) {
      ready = true;
      return;
    }
    hydrateStore();
    const stopPersistence = startPersistence();
    ready = true;
    return () => stopPersistence();
  });
</script>

{#if ready}
  {#if isTrayMenu}
    <TrayMenu />
  {:else}
    <App />
  {/if}
{/if}
