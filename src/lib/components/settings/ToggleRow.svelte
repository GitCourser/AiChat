<script lang="ts">
  import { Toggle } from 'flowbite-svelte';

  interface Props {
    title: string;
    description: string;
    checked: boolean;
    onChange: (value: boolean) => void;
  }

  let { title, description, checked, onChange }: Props = $props();
</script>

<label
  class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3"
  style="border-color: var(--border-subtle);"
>
  <div>
    <div class="text-xs font-medium">{title}</div>
    <div class="text-[11px]" style="color: var(--text-muted);">{description}</div>
  </div>
  <Toggle checked={checked} size="default" class="[&>span]:me-0" onchange={(e) => onChange(e.currentTarget.checked)} />
</label>
