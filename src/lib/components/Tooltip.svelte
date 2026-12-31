<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    label: string;
    position?: 'top' | 'bottom';
    children: Snippet;
  }

  let { label, position = 'bottom', children }: Props = $props();
</script>

<span class="group/tip relative inline-flex items-center">
  {@render children()}
  <span
    role="tooltip"
    class="pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none shadow-lg opacity-0 transition-all duration-150 group-hover/tip:opacity-100 {position ===
    'top'
      ? 'bottom-full mb-1.5 translate-y-0.5 group-hover/tip:translate-y-0'
      : 'top-full mt-1.5 -translate-y-0.5 group-hover/tip:translate-y-0'}"
    style="background-color: var(--code-header); border-color: rgba(255, 255, 255, 0.12); color: #f4f4f5;"
  >
    {label}
  </span>
</span>
