<script lang="ts">
  import { onMount } from 'svelte';
  import {
    CheckSquare,
    ClipboardPaste,
    Copy,
    Download,
    ExternalLink,
    Image as ImageIcon,
    LinkHorizontal,
    Scissors,
  } from '@lucide/svelte';
  import { openExternalUrl } from '../openExternal';
  import { copyImageToClipboard, saveImageAsFile } from '../imageActions';

  interface MenuTargetState {
    x: number;
    y: number;
    kind: 'input' | 'selection' | 'link' | 'image';
    element?: HTMLInputElement | HTMLTextAreaElement;
    selectedText: string;
    hasSelection: boolean;
    isPassword: boolean;
    isReadOnly: boolean;
    linkUrl?: string;
    imageSrc?: string;
    imageOriginalUrl?: string;
    imageAlt?: string;
  }

  let menu = $state<MenuTargetState | null>(null);
  let coords = $state({ left: 0, top: 0 });
  let menuEl = $state<HTMLDivElement | null>(null);

  function setInputValue(
    el: HTMLInputElement | HTMLTextAreaElement,
    nextValue: string,
    selStart: number,
    selEnd: number,
  ) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(el, nextValue);
    } else {
      el.value = nextValue;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    try {
      el.setSelectionRange(selStart, selEnd);
    } catch {
      // Some input types don't support setSelectionRange
    }
  }

  function onContextMenu(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // Allow native controls inside <video> so users can access native playback options
    if (target.closest('video')) return;

    // Right-click on chat/preview image (ignore tiny decorative mascot icons)
    const imgEl = target.closest('img') as HTMLImageElement | null;
    if (imgEl && imgEl.getAttribute('aria-hidden') !== 'true' && imgEl.naturalWidth > 48) {
      e.preventDefault();
      const rawSrc = imgEl.currentSrc || imgEl.src || '';
      const originalUrl =
        imgEl.dataset.originalUrl || (/^https?:\/\//i.test(rawSrc) ? rawSrc : undefined);
      menu = {
        x: e.clientX,
        y: e.clientY,
        kind: 'image',
        selectedText: '',
        hasSelection: false,
        isPassword: false,
        isReadOnly: true,
        imageSrc: rawSrc,
        imageOriginalUrl: originalUrl,
        imageAlt: imgEl.alt || 'aichat-image',
      };
      return;
    }

    const inputEl = target.closest('input, textarea') as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;

    if (
      inputEl &&
      inputEl.type !== 'range' &&
      inputEl.type !== 'checkbox' &&
      inputEl.type !== 'radio'
    ) {
      e.preventDefault();
      const isPassword = inputEl instanceof HTMLInputElement && inputEl.type === 'password';
      const isReadOnly = Boolean(inputEl.readOnly || inputEl.disabled);
      const start = inputEl.selectionStart ?? 0;
      const end = inputEl.selectionEnd ?? 0;
      const selectedText = !isPassword && end > start ? inputEl.value.slice(start, end) : '';
      menu = {
        x: e.clientX,
        y: e.clientY,
        kind: 'input',
        element: inputEl,
        selectedText,
        hasSelection: end > start,
        isPassword,
        isReadOnly,
      };
      return;
    }

    const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
    const href = anchor?.getAttribute('href') || '';
    const selection = window.getSelection()?.toString() || '';

    if (selection.trim()) {
      e.preventDefault();
      menu = {
        x: e.clientX,
        y: e.clientY,
        kind: 'selection',
        selectedText: selection,
        hasSelection: true,
        isPassword: false,
        isReadOnly: true,
      };
      return;
    }

    if (anchor && /^https?:\/\//i.test(href)) {
      e.preventDefault();
      menu = {
        x: e.clientX,
        y: e.clientY,
        kind: 'link',
        selectedText: '',
        hasSelection: false,
        isPassword: false,
        isReadOnly: true,
        linkUrl: href,
      };
      return;
    }

    // Suppress ugly default browser/WebView2 menu on empty app chrome
    e.preventDefault();
    menu = null;
  }

  function close() {
    menu = null;
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') menu = null;
  }

  onMount(() => {
    document.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  $effect(() => {
    if (!menu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuEl && !menuEl.contains(e.target as Node)) {
        menu = null;
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  });

  $effect(() => {
    if (!menu || !menuEl) return;
    const rect = menuEl.getBoundingClientRect();
    const pad = 8;
    const left = Math.min(Math.max(pad, menu.x), window.innerWidth - rect.width - pad);
    const top = Math.min(Math.max(pad, menu.y), window.innerHeight - rect.height - pad);
    coords = { left, top };
  });

  async function handleCopy() {
    const text = menu?.selectedText;
    menu = null;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
    }
  }

  async function handleCut() {
    const current = menu;
    menu = null;
    if (!current) return;
    const el = current.element;
    const text = current.selectedText;
    if (!el || current.isReadOnly || current.isPassword || !text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard write errors
    }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    el.focus();
    const next = el.value.slice(0, start) + el.value.slice(end);
    setInputValue(el, next, start, start);
  }

  async function handlePaste() {
    const current = menu;
    menu = null;
    if (!current) return;
    const el = current.element;
    if (!el || current.isReadOnly) return;
    el.focus();
    try {
      const clip = await navigator.clipboard.readText();
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const next = el.value.slice(0, start) + clip + el.value.slice(end);
      const caret = start + clip.length;
      setInputValue(el, next, caret, caret);
    } catch {
      try {
        document.execCommand('paste');
      } catch {
        // ignore
      }
    }
  }

  function handleSelectAll() {
    const el = menu?.element;
    menu = null;
    if (!el) return;
    el.focus();
    try {
      el.select();
    } catch {
      // ignore
    }
  }

  async function handleCopyLink(url?: string) {
    menu = null;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
  }

  function handleOpenLink(url?: string) {
    menu = null;
    if (!url) return;
    void openExternalUrl(url);
  }

  async function handleSaveImage() {
    const current = menu;
    menu = null;
    if (!current) return;
    const src = current.imageSrc;
    const orig = current.imageOriginalUrl;
    const alt = current.imageAlt;
    if (!src) return;
    try {
      await saveImageAsFile(src, alt, orig);
    } catch {
      // ignore cancelled/failed save
    }
  }

  async function handleCopyImage() {
    const current = menu;
    menu = null;
    if (!current) return;
    const src = current.imageSrc;
    const orig = current.imageOriginalUrl;
    if (!src) return;
    try {
      await copyImageToClipboard(src, orig);
    } catch {
      // ignore clipboard errors
    }
  }

  const rowClass =
    'flex w-full cursor-pointer items-center justify-between gap-5 rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent';
</script>

{#if menu}
  <div
    bind:this={menuEl}
    role="menu"
    tabindex="-1"
    class="animate-modal-in fixed z-[120] min-w-[168px] rounded-xl border p-1.5 shadow-2xl backdrop-blur-md"
    style="left: {coords.left}px; top: {coords.top}px; background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#if menu.kind === 'image'}
      <button type="button" onclick={() => void handleSaveImage()} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <Download class="h-3.5 w-3.5 opacity-75" />
          <span>图片另存为...</span>
        </span>
      </button>
      <button type="button" onclick={() => void handleCopyImage()} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <ImageIcon class="h-3.5 w-3.5 opacity-75" />
          <span>复制图片</span>
        </span>
      </button>
      {#if menu.imageOriginalUrl}
        <div class="my-1 border-t" style="border-color: var(--border-subtle);"></div>
        <button
          type="button"
          onclick={() => void handleCopyLink(menu?.imageOriginalUrl)}
          class={rowClass}
        >
          <span class="inline-flex items-center gap-2">
            <LinkHorizontal class="h-3.5 w-3.5 opacity-75" />
            <span>复制图片链接</span>
          </span>
        </button>
        <button
          type="button"
          onclick={() => handleOpenLink(menu?.imageOriginalUrl)}
          class={rowClass}
        >
          <span class="inline-flex items-center gap-2">
            <ExternalLink class="h-3.5 w-3.5 opacity-75" />
            <span>在新窗口打开</span>
          </span>
        </button>
      {/if}
    {/if}

    {#if menu.kind === 'input'}
      <button
        type="button"
        disabled={!menu.hasSelection || menu.isReadOnly || menu.isPassword}
        onclick={() => void handleCut()}
        class={rowClass}
      >
        <span class="inline-flex items-center gap-2">
          <Scissors class="h-3.5 w-3.5 opacity-75" />
          <span>剪切</span>
        </span>
        <span class="font-mono text-[10px]" style="color: var(--text-muted);">Ctrl+X</span>
      </button>
      <button
        type="button"
        disabled={!menu.hasSelection || menu.isPassword}
        onclick={() => void handleCopy()}
        class={rowClass}
      >
        <span class="inline-flex items-center gap-2">
          <Copy class="h-3.5 w-3.5 opacity-75" />
          <span>复制</span>
        </span>
        <span class="font-mono text-[10px]" style="color: var(--text-muted);">Ctrl+C</span>
      </button>
      <button type="button" disabled={menu.isReadOnly} onclick={() => void handlePaste()} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <ClipboardPaste class="h-3.5 w-3.5 opacity-75" />
          <span>粘贴</span>
        </span>
        <span class="font-mono text-[10px]" style="color: var(--text-muted);">Ctrl+V</span>
      </button>
      <div class="my-1 border-t" style="border-color: var(--border-subtle);"></div>
      <button type="button" onclick={handleSelectAll} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <CheckSquare class="h-3.5 w-3.5 opacity-75" />
          <span>全选</span>
        </span>
        <span class="font-mono text-[10px]" style="color: var(--text-muted);">Ctrl+A</span>
      </button>
    {/if}

    {#if menu.kind === 'selection'}
      <button type="button" onclick={() => void handleCopy()} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <Copy class="h-3.5 w-3.5 opacity-75" />
          <span>复制</span>
        </span>
        <span class="font-mono text-[10px]" style="color: var(--text-muted);">Ctrl+C</span>
      </button>
    {/if}

    {#if menu.kind === 'link'}
      <button type="button" onclick={() => void handleCopyLink(menu?.linkUrl)} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <LinkHorizontal class="h-3.5 w-3.5 opacity-75" />
          <span>复制链接</span>
        </span>
      </button>
      <button type="button" onclick={() => handleOpenLink(menu?.linkUrl)} class={rowClass}>
        <span class="inline-flex items-center gap-2">
          <ExternalLink class="h-3.5 w-3.5 opacity-75" />
          <span>在新窗口打开</span>
        </span>
      </button>
    {/if}
  </div>
{/if}
