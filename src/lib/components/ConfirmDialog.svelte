<script lang="ts" module>
  export interface ConfirmOptions {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
  }

  interface PendingConfirm extends ConfirmOptions {
    resolve: (ok: boolean) => void;
  }

  type Listener = (item: PendingConfirm | null) => void;

  const listeners = new Set<Listener>();
  let currentConfirm: PendingConfirm | null = null;

  function notify(next: PendingConfirm | null) {
    currentConfirm = next;
    listeners.forEach((fn) => fn(next));
  }

  export function confirmDialog(options: ConfirmOptions | string): Promise<boolean> {
    const opts: ConfirmOptions = typeof options === 'string' ? { message: options } : options;
    if (currentConfirm) {
      currentConfirm.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      notify({ ...opts, resolve });
    });
  }
</script>

<script lang="ts">
  import { TriangleExclamationPoint, CircleQuestionMark } from '@lucide/svelte';

  let item = $state<PendingConfirm | null>(currentConfirm);
  let confirmBtn = $state<HTMLButtonElement | null>(null);
  let cancelBtn = $state<HTMLButtonElement | null>(null);

  $effect(() => {
    const fn: Listener = (next) => {
      item = next;
    };
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  });

  function close(ok: boolean) {
    if (!item) return;
    const resolve = item.resolve;
    notify(null);
    resolve(ok);
  }

  $effect(() => {
    const current = item;
    if (!current) return;
    const timer = window.setTimeout(() => {
      if (current.danger) cancelBtn?.focus();
      else confirmBtn?.focus();
    }, 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      } else if (e.key === 'Enter' && document.activeElement === confirmBtn) {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
    };
  });
</script>

{#if item}
  {const isDanger = $derived(Boolean(item.danger))}
  {const title = $derived(item.title ?? (isDanger ? '确认操作' : '提示确认'))}
  {const confirmText = $derived(item.confirmText ?? (isDanger ? '确认' : '确定'))}
  {const cancelText = $derived(item.cancelText ?? '取消')}
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
    onclick={(e) => {
      if (e.target === e.currentTarget) close(false);
    }}
    role="presentation"
  >
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      tabindex="-1"
      class="animate-modal-in w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
      style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
    >
      <div class="flex items-start gap-3">
        <div
          class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl {isDanger
            ? 'bg-red-500/12 text-red-500'
            : 'text-[var(--accent)]'}"
          style={isDanger ? '' : 'background-color: var(--accent-soft);'}
        >
          {#if isDanger}
            <TriangleExclamationPoint class="h-4.5 w-4.5" />
          {:else}
            <CircleQuestionMark class="h-4.5 w-4.5" />
          {/if}
        </div>

        <div class="min-w-0 flex-1">
          <h3 class="text-sm font-semibold leading-snug">{title}</h3>
          <p class="mt-1.5 whitespace-pre-line text-xs leading-relaxed" style="color: var(--text-secondary);">
            {item.message}
          </p>
        </div>
      </div>

      <div class="mt-5 flex items-center justify-end gap-2">
        <button
          bind:this={cancelBtn}
          type="button"
          onclick={() => close(false)}
          class="cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
          style="border-color: var(--border-subtle); color: var(--text-secondary);"
        >
          {cancelText}
        </button>
        <button
          bind:this={confirmBtn}
          type="button"
          onclick={() => close(true)}
          class="cursor-pointer rounded-xl px-4 py-2 text-xs font-medium text-white transition hover:opacity-90 {isDanger
            ? 'bg-red-500 hover:bg-red-600'
            : ''}"
          style={isDanger ? '' : 'background-color: var(--accent);'}
        >
          {confirmText}
        </button>
      </div>
    </div>
  </div>
{/if}
