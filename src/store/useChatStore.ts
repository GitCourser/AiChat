/**
 * Legacy module path kept as a thin re-export.
 * The application state now lives in `./chatStore.svelte.ts` (Svelte 5 runes).
 */
export {
  chat,
  actions,
  getState,
  hydrateStore,
  startPersistence,
  flushPendingPersist,
  type ChatState,
  type SettingsTab,
  type ActiveView,
} from './chatStore.svelte';
