<script lang="ts">
  import {
    Check,
    CodeXml,
    Copy,
    Download,
    Globe,
    Maximize2,
    Play,
    X,
  } from '@lucide/svelte';
  import Tooltip from './Tooltip.svelte';
  import { confirmDialog } from './ConfirmDialog.svelte';
  import { safeFilename } from '../export';
  import { isTauriRuntime } from '../api';
  import { useI18n } from '../i18n';

  interface Props {
    lang: string;
    code: string;
    codeWrap?: boolean;
    isStreaming?: boolean;
  }

  let { lang, code, codeWrap = false, isStreaming = false }: Props = $props();

  const LANG_EXT_MAP: Record<string, string> = {
    html: 'html',
    htm: 'html',
    svg: 'svg',
    css: 'css',
    scss: 'scss',
    js: 'js',
    javascript: 'js',
    jsx: 'jsx',
    ts: 'ts',
    typescript: 'ts',
    tsx: 'tsx',
    py: 'py',
    python: 'py',
    json: 'json',
    md: 'md',
    markdown: 'md',
    sql: 'sql',
    sh: 'sh',
    bash: 'sh',
    zsh: 'sh',
    ps1: 'ps1',
    powershell: 'ps1',
    bat: 'bat',
    go: 'go',
    rust: 'rs',
    rs: 'rs',
    java: 'java',
    c: 'c',
    cpp: 'cpp',
    cs: 'cs',
    php: 'php',
    rb: 'rb',
    yaml: 'yaml',
    yml: 'yml',
    xml: 'xml',
    csv: 'csv',
    txt: 'txt',
  };

  const STRICT_PREVIEW_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none';">`;
  const HTTPS_ONLY_PREVIEW_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src https:; form-action 'none';">`;
  const SANDBOX_STORAGE_SHIM = '<scr' + 'ipt>(function(){function m(){var d=Object.create(null);return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null;},setItem:function(k,v){d[String(k)]=String(v);},removeItem:function(k){delete d[String(k)];},clear:function(){d=Object.create(null);},key:function(i){var ks=Object.keys(d);return i>=0&&i<ks.length?ks[i]:null;},get length(){return Object.keys(d).length;}};}try{var x=window.localStorage;x.setItem("__nl_t","1");x.removeItem("__nl_t");}catch(e){try{Object.defineProperty(window,"localStorage",{value:m(),configurable:true});}catch(_){}}try{var y=window.sessionStorage;y.setItem("__nl_t","1");y.removeItem("__nl_t");}catch(e){try{Object.defineProperty(window,"sessionStorage",{value:m(),configurable:true});}catch(_){}}})();</scr' + 'ipt>';

  function injectPreviewCsp(html: string, allowNetwork: boolean): string {
    const headInject = `${allowNetwork ? HTTPS_ONLY_PREVIEW_CSP : STRICT_PREVIEW_CSP}${SANDBOX_STORAGE_SHIM}`;
    if (/<head[^>]*>/i.test(html)) {
      return html.replace(/<head[^>]*>/i, (m) => `${m}${headInject}`);
    }
    if (/<html[^>]*>/i.test(html)) {
      return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${headInject}</head>`);
    }
    return `<!doctype html><html><head><meta charset="utf-8">${headInject}</head><body>${html}</body></html>`;
  }

  function wrapSvgForPreview(svgCode: string): string {
    return `<!doctype html><html><head><meta charset="utf-8">${STRICT_PREVIEW_CSP}<style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#18181b;}svg{max-width:95vw;max-height:95vh;}</style></head><body>${svgCode}</body></html>`;
  }

  async function saveCodeAsFile(
    filename: string,
    content: string,
  ): Promise<'picker' | 'download' | 'cancelled'> {
    const ext = filename.split('.').pop()?.toLowerCase() || 'txt';
    const mime =
      ext === 'html'
        ? 'text/html'
        : ext === 'svg'
          ? 'image/svg+xml'
          : ext === 'json'
            ? 'application/json'
            : ext === 'css'
              ? 'text/css'
              : 'text/plain';

    const win = window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName: string;
        types: Array<{ description: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
      }>;
    };

    if (typeof win.showSaveFilePicker === 'function') {
      try {
        const handle = await win.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: ext.toUpperCase(), accept: { [mime]: [`.${ext}`] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        return 'picker';
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return 'cancelled';
        }
      }
    }

    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return 'download';
  }

  function getSuggestedFilename(langName: string, codeText: string): string {
    const normalized = langName.toLowerCase();
    const ext = LANG_EXT_MAP[normalized] || 'txt';
    if (ext === 'html') {
      const titleMatch = codeText.match(/<title[^>]*>([^<]{1,40})<\/title>/i);
      if (titleMatch?.[1]) {
        const safe = safeFilename(titleMatch[1].trim().replace(/\s+/g, '-'));
        if (safe) return `${safe}.html`;
      }
      return 'index.html';
    }
    return `snippet.${ext}`;
  }

  let copied = $state(false);
  let saved = $state(false);
  let previewMode = $state(false);
  let fullscreen = $state(false);
  let allowNetwork = $state(false);
  let desktopPreviewUrl = $state<string | null>(null);
  let preEl = $state<HTMLPreElement | null>(null);
  let stickCodeBottom = true;

  let { t } = $derived(useI18n());

  let lowerLang = $derived(lang.toLowerCase());
  let isHtml = $derived(
    lowerLang === 'html' || lowerLang === 'htm' || /<!doctype\s+html|<html[\s>]/i.test(code),
  );
  let isSvg = $derived(lowerLang === 'svg' || /^\s*<svg[\s>]/i.test(code));
  let canPreview = $derived(isHtml || isSvg);
  let previewDoc = $derived(isSvg ? wrapSvgForPreview(code) : injectPreviewCsp(code, allowNetwork));
  let effectivePreview = $derived(previewMode && canPreview && !isStreaming);

  $effect(() => {
    if (!effectivePreview || !isTauriRuntime()) {
      desktopPreviewUrl = null;
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const url = (await invoke('preview_store_html', {
          html: previewDoc,
          allowNetwork: isHtml && allowNetwork,
        })) as string;
        if (!cancelled) desktopPreviewUrl = url;
      } catch {
        if (!cancelled) desktopPreviewUrl = null;
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    if (!isStreaming || !stickCodeBottom) return;
    void code;
    if (preEl && preEl.scrollHeight > preEl.clientHeight) {
      preEl.scrollTop = preEl.scrollHeight;
    }
  });

  function handleCodeScroll() {
    if (!preEl) return;
    stickCodeBottom = preEl.scrollHeight - preEl.scrollTop - preEl.clientHeight < 28;
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      copied = true;
      window.setTimeout(() => (copied = false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleSaveAs() {
    const suggested = getSuggestedFilename(isHtml ? 'html' : isSvg ? 'svg' : lang, code);
    const res = await saveCodeAsFile(suggested, code);
    if (res !== 'cancelled') {
      saved = true;
      window.setTimeout(() => (saved = false), 1800);
    }
  }
</script>

<div
  class="code-card my-3 overflow-hidden rounded-2xl border {codeWrap ? 'code-wrap' : ''}"
  style="background-color: var(--code-bg); border-color: var(--border-strong);"
>
  <div
    class="flex items-center justify-between px-3.5 py-2 text-xs"
    style="background-color: var(--code-header); color: #a6adc8;"
  >
    <span class="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wide uppercase">
      <CodeXml class="h-3.5 w-3.5 opacity-75" />
      <span>{isHtml ? 'HTML' : lang || 'text'}</span>
    </span>

    <div class="flex items-center gap-1">
      {#if effectivePreview && isHtml}
        <Tooltip
          label={allowNetwork ? '已允许联网资源（点击恢复离线沙盒）' : '离线沙盒中（点击允许联网资源）'}
          position="bottom"
        >
          <button
            type="button"
            onclick={() => {
              if (!allowNetwork) {
                void (async () => {
                  const ok = await confirmDialog({
                    title: '允许预览加载外部资源',
                    message:
                      '允许此 HTML 预览加载外部 HTTPS 网络资源（如 CDN 脚本/图片）？\n仍会拦截 http:// 本机/内网请求与表单提交，请确认代码来源可信。',
                    confirmText: '允许联网',
                  });
                  if (ok) allowNetwork = true;
                })();
              } else {
                allowNetwork = false;
              }
            }}
            class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition {allowNetwork
              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
              : 'hover:bg-white/10 hover:text-white'}"
            aria-label="切换预览联网权限"
          >
            <Globe class="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      {/if}

      {#if effectivePreview}
        <Tooltip label="全屏运行" position="bottom">
          <button
            type="button"
            onclick={() => (fullscreen = true)}
            class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10 hover:text-white"
            aria-label="全屏运行"
          >
            <Maximize2 class="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      {/if}

      <Tooltip label={saved ? '已保存' : '另存为本地文件'} position="bottom">
        <button
          type="button"
          onclick={() => void handleSaveAs()}
          class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10 hover:text-white"
          aria-label="另存为本地文件"
        >
          {#if saved}
            <Check class="h-3.5 w-3.5 text-emerald-400" />
          {:else}
            <Download class="h-3.5 w-3.5" />
          {/if}
        </button>
      </Tooltip>

      <Tooltip label={copied ? t.copied : t.copy} position="bottom">
        <button
          type="button"
          onclick={() => void handleCopy()}
          class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10 hover:text-white"
          aria-label={t.copy}
        >
          {#if copied}
            <Check class="h-3.5 w-3.5 text-emerald-400" />
          {:else}
            <Copy class="h-3.5 w-3.5" />
          {/if}
        </button>
      </Tooltip>

      {#if canPreview}
        <Tooltip
          label={isStreaming ? '等待代码输出完成后可预览' : previewMode ? '查看代码' : '运行预览'}
          position="bottom"
        >
          <button
            type="button"
            disabled={isStreaming}
            onclick={() => (previewMode = !previewMode)}
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg transition disabled:cursor-not-allowed disabled:opacity-40 {effectivePreview
              ? 'cursor-pointer bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50'
              : 'cursor-pointer hover:bg-white/10 hover:text-white'}"
            aria-label={previewMode ? '查看代码' : '运行预览'}
          >
            {#if effectivePreview}
              <CodeXml class="h-3.5 w-3.5" />
            {:else}
              <Play class="h-3.5 w-3.5" />
            {/if}
          </button>
        </Tooltip>
      {/if}
    </div>
  </div>

  {#if effectivePreview}
    <div class="bg-[#111216]">
      {#if isTauriRuntime()}
        {#if desktopPreviewUrl}
          {#key desktopPreviewUrl}
            <iframe
              src={desktopPreviewUrl}
              sandbox="allow-scripts"
              referrerpolicy="no-referrer"
              title="HTML Preview"
              class="block h-[420px] w-full border-0 bg-white outline-none"
            ></iframe>
          {/key}
        {:else}
          <div class="flex h-[420px] w-full items-center justify-center bg-[#18181b] text-xs text-zinc-400">
            正在启动隔离沙盒预览...
          </div>
        {/if}
      {:else}
        <iframe
          srcdoc={previewDoc}
          sandbox="allow-scripts"
          referrerpolicy="no-referrer"
          title="HTML Preview"
          class="block h-[420px] w-full border-0 bg-white outline-none"
        ></iframe>
      {/if}
    </div>
  {:else}
    <pre bind:this={preEl} onscroll={handleCodeScroll} class="max-h-[480px] overflow-auto">
      <code class="hljs {lang ? `language-${lang}` : ''}">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html code}
      </code>
    </pre>
  {/if}
</div>

{#if fullscreen && effectivePreview}
  <div
    class="fixed inset-0 z-50 flex flex-col bg-black/85 p-3 sm:p-5"
    onclick={() => (fullscreen = false)}
    role="presentation"
  >
    <div
      class="flex h-11 shrink-0 items-center justify-between rounded-t-2xl border-b px-4"
      style="background-color: var(--code-header); border-color: rgba(255, 255, 255, 0.1); color: #e4e4e7;"
      onclick={(e) => e.stopPropagation()}
      role="presentation"
    >
      <span class="inline-flex items-center gap-2 text-xs font-medium">
        <Play class="h-3.5 w-3.5 text-emerald-400" />
        <span>沙盒实时预览（已隔离本地存储与网络权限）</span>
      </span>
      <div class="flex items-center gap-1.5">
        <Tooltip label="另存为本地文件" position="bottom">
          <button
            type="button"
            onclick={() => void handleSaveAs()}
            class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10"
          >
            {#if saved}
              <Check class="h-4 w-4 text-emerald-400" />
            {:else}
              <Download class="h-4 w-4" />
            {/if}
          </button>
        </Tooltip>
        <Tooltip label="关闭全屏" position="bottom">
          <button
            type="button"
            onclick={() => (fullscreen = false)}
            class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-white/10"
          >
            <X class="h-4 w-4" />
          </button>
        </Tooltip>
      </div>
    </div>
    {#if isTauriRuntime()}
      {#if desktopPreviewUrl}
        {#key `fs-${desktopPreviewUrl}`}
          <iframe
            src={desktopPreviewUrl}
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            title="HTML Preview Fullscreen"
            class="h-full min-h-0 w-full flex-1 border-0 bg-white outline-none"
          ></iframe>
        {/key}
      {/if}
    {:else}
      <iframe
        srcdoc={previewDoc}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        title="HTML Preview Fullscreen"
        class="h-full min-h-0 w-full flex-1 border-0 bg-white outline-none"
      ></iframe>
    {/if}
  </div>
{/if}
