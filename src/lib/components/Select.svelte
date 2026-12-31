<script lang="ts" generics="T extends string = string">
  import type { Snippet } from 'svelte';
  import { Check, ChevronDown } from '@lucide/svelte';

  interface SelectOption<V extends string = string> {
    value: V;
    label: string;
    description?: string;
  }

  interface Props {
    value: T;
    onChange: (value: T) => void;
    options: SelectOption<T>[];
    size?: 'sm' | 'md';
    placement?: 'bottom' | 'top';
    icon?: Snippet;
    className?: string;
    ariaLabel?: string;
    placeholder?: string;
  }

  let {
    value,
    onChange,
    options,
    size = 'md',
    placement = 'bottom',
    icon,
    className = '',
    ariaLabel,
    placeholder = '请选择',
  }: Props = $props();

  let open = $state(false);
  let rootEl = $state<HTMLDivElement | null>(null);

  let selected = $derived(options.find((o) => o.value === value));
  let isSmall = $derived(size === 'sm');

  $effect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootEl && !rootEl.contains(e.target as Node)) {
        open = false;
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        open = false;
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  });
</script>

<div bind:this={rootEl} class="relative {className}">
  <button
    type="button"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={ariaLabel}
    onclick={() => (open = !open)}
    class="flex w-full cursor-pointer items-center justify-between gap-2 text-left transition-[border-color,box-shadow] duration-150 outline-none {isSmall
      ? 'rounded-lg px-2 py-1 text-xs'
      : 'rounded-xl border px-3 py-2 text-xs'}"
    style="background-color: {isSmall ? 'var(--bg-elevated)' : 'var(--bg-surface)'}; border-color: {open
      ? 'var(--accent)'
      : 'var(--border-strong)'}; box-shadow: {open && !isSmall
      ? '0 0 0 2px var(--accent-soft)'
      : 'none'}; color: var(--text-primary);"
  >
    <span class="flex min-w-0 items-center gap-1.5">
      {#if icon}
        <span class="shrink-0 opacity-70">{@render icon()}</span>
      {/if}
      <span
        class="truncate"
        style="color: {selected
          ? isSmall
            ? 'var(--text-secondary)'
            : 'var(--text-primary)'
          : 'var(--text-muted)'};"
      >
        {selected?.label ?? placeholder}
      </span>
    </span>
    <ChevronDown
      class="shrink-0 transition-transform duration-150 {isSmall ? 'h-3 w-3' : 'h-3.5 w-3.5'} {open
        ? 'rotate-180'
        : ''}"
      style="color: var(--text-muted);"
    />
  </button>

  {#if open}
    <div
      role="listbox"
      class="animate-modal-in absolute z-50 min-w-full overflow-hidden rounded-xl border p-1 shadow-xl {placement ===
      'top'
        ? 'bottom-full left-0 mb-1.5 w-44'
        : 'top-full left-0 mt-1.5'}"
      style="background-color: var(--bg-surface); border-color: var(--border-strong);"
    >
      <div class="max-h-60 overflow-y-auto">
        {#each options as opt (opt.value)}
          {const isSelected = $derived(opt.value === value)}
          <button
            type="button"
            role="option"
            aria-selected={isSelected}
            onclick={() => {
              onChange(opt.value);
              open = false;
            }}
            class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-hover)]"
            style="background-color: {isSelected
              ? 'var(--accent-soft)'
              : 'transparent'}; color: {isSelected
              ? 'var(--accent)'
              : 'var(--text-primary)'};"
          >
            <div class="min-w-0 flex-1">
              <div class="truncate {isSelected ? 'font-medium' : ''}">{opt.label}</div>
              {#if opt.description}
                <div
                  class="mt-0.5 truncate text-[10px]"
                  style="color: {isSelected
                    ? 'var(--accent)'
                    : 'var(--text-muted)'}; opacity: {isSelected ? 0.8 : 1};"
                >
                  {opt.description}
                </div>
              {/if}
            </div>
            {#if isSelected}
              <Check class="h-3.5 w-3.5 shrink-0" />
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {/if}
</div>
