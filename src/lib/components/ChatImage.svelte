<script lang="ts">
  import { untrack } from 'svelte';
  import { Check, Download, ExternalLink, X } from '@lucide/svelte';
  import Tooltip from './Tooltip.svelte';
  import { openExternalUrl } from '../openExternal';
  import {
    cacheRemoteImageBlob,
    fetchImageBlobViaProxy,
    getCachedRemoteImageDataUrl,
    saveImageAsFile,
  } from '../imageActions';

  interface Props {
    src: string;
    alt?: string;
  }

  let { src, alt = '' }: Props = $props();

  let isHttp = $derived(/^https?:\/\//i.test(src));

  let failed = $state(false);
  let failReason = $state('');
  let cachedSrc = $state<string | null>(null);
  let cacheChecked = $state(untrack(() => !isHttp));
  let imgLoaded = $state(untrack(() => !isHttp));
  let fallbackLoading = $state(false);
  let fallbackAttempted = $state(false);
  let saving = $state(false);
  let savedOk = $state(false);
  let zoomed = $state(false);

  $effect(() => {
    void src;
    void isHttp;
    failed = false;
    failReason = '';
    fallbackAttempted = false;
    fallbackLoading = false;
    savedOk = false;
    if (cachedSrc && cachedSrc.startsWith('blob:')) URL.revokeObjectURL(cachedSrc);
    cachedSrc = null;

    if (!isHttp) {
      cacheChecked = true;
      imgLoaded = true;
      return;
    }

    cacheChecked = false;
    imgLoaded = false;
    let active = true;
    void (async () => {
      const hit = await getCachedRemoteImageDataUrl(src);
      if (!active) return;
      if (hit) {
        cachedSrc = hit;
        imgLoaded = true;
      }
      cacheChecked = true;
    })();
    return () => {
      active = false;
    };
  });

  $effect(() => {
    return () => {
      if (cachedSrc && cachedSrc.startsWith('blob:')) URL.revokeObjectURL(cachedSrc);
    };
  });

  $effect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        zoomed = false;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  let effectiveSrc = $derived(cachedSrc || src);

  async function tryProxyFallback(force = false) {
    if (!isHttp || (!force && (fallbackAttempted || fallbackLoading))) {
      failed = true;
      return;
    }
    fallbackAttempted = true;
    fallbackLoading = true;
    failReason = '';
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const blob = await fetchImageBlobViaProxy(src, controller.signal);
      const cachedDataUrl = await cacheRemoteImageBlob(src, blob);
      if (cachedDataUrl) {
        cachedSrc = cachedDataUrl;
      } else {
        cachedSrc = URL.createObjectURL(blob);
      }
      imgLoaded = true;
      failed = false;
    } catch (err) {
      const msg =
        (err as { name?: string })?.name === 'AbortError'
          ? '加载超时'
          : err instanceof Error
            ? err.message
            : String(err);
      failReason = msg;
      failed = true;
    } finally {
      window.clearTimeout(timer);
      fallbackLoading = false;
    }
  }

  async function handleDownload(e: MouseEvent) {
    e.stopPropagation();
    if (saving) return;
    saving = true;
    try {
      const res = await saveImageAsFile(effectiveSrc, alt || 'aichat-image', isHttp ? src : undefined);
      if (res !== 'cancelled') {
        savedOk = true;
        window.setTimeout(() => (savedOk = false), 1800);
      }
    } catch (err) {
      failReason = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }
</script>

{#if failed}
  <div
    class="my-2 inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs"
    style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary);"
  >
    <span>
      图片加载失败{alt ? `（${alt}）` : ''}{failReason ? `：${failReason}` : ''}
    </span>
    {#if isHttp}
      <button
        type="button"
        onclick={() => {
          fallbackAttempted = false;
          failed = false;
          void tryProxyFallback(true);
        }}
        class="cursor-pointer rounded-md border px-1.5 py-0.5 text-[11px] transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-primary);"
      >
        重试
      </button>
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer nofollow"
        onclick={(e) => {
          e.preventDefault();
          void openExternalUrl(src);
        }}
        class="inline-flex cursor-pointer items-center gap-1 underline"
        style="color: var(--accent);"
      >
        <span>打开原图</span>
        <ExternalLink class="h-3 w-3" />
      </a>
    {/if}
  </div>
{:else}
  <span
    class="group/img relative my-2 inline-block max-w-full overflow-hidden rounded-xl border align-top"
    style="border-color: var(--border-subtle); background-color: var(--bg-elevated);"
  >
    {#if !cacheChecked || !imgLoaded || fallbackLoading}
      <span
        class="flex h-48 w-64 max-w-full animate-pulse items-center justify-center px-4 text-xs"
        style="color: var(--text-muted);"
      >
        {fallbackLoading ? '正在加载图片...' : '加载中...'}
      </span>
    {/if}
    {#if cacheChecked}
      <button
        type="button"
        onclick={() => (zoomed = true)}
        class="block max-w-full cursor-zoom-in"
        aria-label="查看大图"
      >
        <img
          src={effectiveSrc}
          {alt}
          data-original-url={isHttp ? src : undefined}
          referrerpolicy="no-referrer"
          onload={() => {
            imgLoaded = true;
            if (isHttp && !cachedSrc) {
              void fetchImageBlobViaProxy(src)
                .then((blob) => cacheRemoteImageBlob(src, blob))
                .catch(() => {});
            }
          }}
          onerror={() => {
            if (!cachedSrc && !fallbackAttempted && isHttp) {
              void tryProxyFallback();
            } else {
              failed = true;
            }
          }}
          class={imgLoaded && !fallbackLoading
            ? 'block max-h-[520px] max-w-full object-contain'
            : 'pointer-events-none absolute h-px w-px opacity-0'}
        />
      </button>
    {/if}
    {#if imgLoaded && !fallbackLoading}
      <span
        class="pointer-events-none absolute top-2 right-2 flex items-center gap-1 opacity-0 transition-opacity group-hover/img:pointer-events-auto group-hover/img:opacity-100"
      >
        {#if isHttp}
          <Tooltip label="在新窗口打开原图" position="bottom">
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer nofollow"
              onclick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void openExternalUrl(src);
              }}
              class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-black/60 text-white backdrop-blur-sm transition hover:bg-black/80"
              aria-label="在新窗口打开原图"
            >
              <ExternalLink class="h-3.5 w-3.5" />
            </a>
          </Tooltip>
        {/if}
        <Tooltip label={savedOk ? '已保存' : '另存为图片'} position="bottom">
          <button
            type="button"
            disabled={saving}
            onclick={(e) => void handleDownload(e)}
            class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-black/60 text-white backdrop-blur-sm transition hover:bg-black/80 disabled:opacity-60"
            aria-label="另存为图片"
          >
            {#if savedOk}
              <Check class="h-3.5 w-3.5 text-emerald-400" />
            {:else}
              <Download class="h-3.5 w-3.5" />
            {/if}
          </button>
        </Tooltip>
      </span>
    {/if}
  </span>

  {#if zoomed}
    <div
      class="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onclick={(e) => {
        if (e.target === e.currentTarget) zoomed = false;
      }}
      role="presentation"
    >
      <img
        src={effectiveSrc}
        {alt}
        data-original-url={isHttp ? src : undefined}
        referrerpolicy="no-referrer"
        class="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
      />
      <div class="fixed top-4 right-4 flex items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onclick={(e) => void handleDownload(e)}
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs text-white backdrop-blur transition hover:bg-white/25"
        >
          {#if savedOk}
            <Check class="h-3.5 w-3.5 text-emerald-400" />
          {:else}
            <Download class="h-3.5 w-3.5" />
          {/if}
          <span>{savedOk ? '已保存' : '另存为图片'}</span>
        </button>
        <button
          type="button"
          onclick={() => (zoomed = false)}
          class="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25"
          aria-label="关闭预览"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </div>
  {/if}
{/if}
