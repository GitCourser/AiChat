<script lang="ts">
  import { Marked } from 'marked';
  import { markedHighlight } from 'marked-highlight';
  import katexExt from 'marked-katex-extension';
  import hljs from 'highlight.js';
  import { Check, Download, ExternalLink, X } from '@lucide/svelte';
  import Tooltip from './Tooltip.svelte';
  import CodeBlock from './CodeBlock.svelte';
  import ChatImage from './ChatImage.svelte';
  import { openExternalUrl } from '../openExternal';

  interface Props {
    content: string;
    codeWrap?: boolean;
    preserveLineBreaks?: boolean;
    isStreaming?: boolean;
  }

  let { content, codeWrap = false, preserveLineBreaks = true, isStreaming = false }: Props = $props();

  const SAFE_URL_RE = /^(https?:\/\/|mailto:|#)/i;
  const SAFE_IMG_RE = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)/i;

  function escapeHtml(raw: string): string {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let mdInstance: ReturnType<typeof buildMarked> | null = null;

  function buildMarked() {
    const instance = new Marked();
    instance.use(katexExt({ throwOnError: false, nonStandard: true }));
    instance.use(
      markedHighlight({
        langPrefix: 'language-',
        highlight: (code: string, lang: string) => {
          try {
            if (lang && hljs.getLanguage(lang)) {
              return hljs.highlight(code, { language: lang }).value;
            }
          } catch {
            // fall through
          }
          try {
            return hljs.highlightAuto(code).value;
          } catch {
            return escapeHtml(code);
          }
        },
      }),
    );
    return instance;
  }

  interface CodeBlockData {
    lang: string;
    html: string;
    raw: string;
  }

  let codeBlocks: CodeBlockData[] = $state([]);
  let images: Array<{ src: string; alt: string }> = $state([]);
  let videos: Array<{ href: string; text: string }> = $state([]);

  let parts: Array<
    | { kind: 'html'; html: string }
    | { kind: 'code'; index: number }
    | { kind: 'img'; index: number }
    | { kind: 'video'; index: number }
  > = $state([]);

  function buildParts(): void {
    if (!mdInstance) mdInstance = buildMarked();
    const md = mdInstance;

    const nextCodeBlocks: CodeBlockData[] = [];
    const nextImages: Array<{ src: string; alt: string }> = [];
    const nextVideos: Array<{ href: string; text: string }> = [];

    const renderer = new md.Renderer();

    renderer.code = function ({ text, lang }: { text: string; lang?: string }) {
      const raw = text ?? '';
      const langName = (lang || '').trim().split(/\s+/)[0] || '';
      let highlighted: string;
      try {
        if (langName && hljs.getLanguage(langName)) {
          highlighted = hljs.highlight(raw, { language: langName }).value;
        } else {
          highlighted = hljs.highlightAuto(raw).value;
        }
      } catch {
        highlighted = escapeHtml(raw);
      }
      nextCodeBlocks.push({ lang: langName, html: highlighted, raw });
      return `\u0000AC_CODE_${nextCodeBlocks.length - 1}\u0000`;
    };

    renderer.link = function ({
      href,
      title,
      tokens,
    }: {
      href: string;
      title?: string | null;
      tokens: unknown[];
    }) {
      const text = (md.Parser.parseInline(tokens as never) as string) ?? '';
      const rawHref = (href || '').trim();
      if (!SAFE_URL_RE.test(rawHref)) {
        return `<span class="rounded px-1 py-0.5 text-xs line-through opacity-60" style="background-color: var(--bg-elevated)" title="已拦截不安全链接协议: ${escapeHtml(rawHref.slice(0, 60))}">${text}</span>`;
      }
      if (/^https?:\/\/.+\.(mp4|webm|mov)(\?.*)?$/i.test(rawHref)) {
        nextVideos.push({ href: rawHref, text });
        return `\u0000AC_VIDEO_${nextVideos.length - 1}\u0000`;
      }
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${escapeHtml(rawHref)}"${titleAttr} target="_blank" rel="noopener noreferrer nofollow">${text}</a>`;
    };

    renderer.image = function ({ href, text }: { href: string; text: string }) {
      const rawSrc = (href || '').trim();
      if (!SAFE_IMG_RE.test(rawSrc)) {
        return `<span class="text-xs opacity-60">[已拦截不安全图片: ${escapeHtml(text || 'image')}]</span>`;
      }
      nextImages.push({ src: rawSrc, alt: text || '' });
      return `\u0000AC_IMG_${nextImages.length - 1}\u0000`;
    };

    const rawHtml = md.parse(content ?? '', {
      renderer,
      breaks: preserveLineBreaks,
      gfm: true,
    }) as string;

    const tokenRe = /\u0000AC_(CODE|IMG|VIDEO)_(\d+)\u0000/g;
    const nextParts: Array<
      | { kind: 'html'; html: string }
      | { kind: 'code'; index: number }
      | { kind: 'img'; index: number }
      | { kind: 'video'; index: number }
    > = [];
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(rawHtml))) {
      if (m.index > last) nextParts.push({ kind: 'html', html: rawHtml.slice(last, m.index) });
      const idx = Number(m[2]);
      if (m[1] === 'CODE') nextParts.push({ kind: 'code', index: idx });
      else if (m[1] === 'IMG') nextParts.push({ kind: 'img', index: idx });
      else nextParts.push({ kind: 'video', index: idx });
      last = tokenRe.lastIndex;
    }
    if (last < rawHtml.length) nextParts.push({ kind: 'html', html: rawHtml.slice(last) });

    codeBlocks = nextCodeBlocks;
    images = nextImages;
    videos = nextVideos;
    parts = nextParts;
  }

  $effect(() => {
    void content;
    void preserveLineBreaks;
    buildParts();
  });

  function onContainerClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) {
      e.preventDefault();
      void openExternalUrl(href);
    }
  }
</script>

<div class="markdown-body" onclick={onContainerClick} role="presentation">
  {#each parts as part, i (i)}
    {#if part.kind === 'html'}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      {@html part.html}
    {:else if part.kind === 'code'}
      {const block = $derived(codeBlocks[part.index])}
      {#if block}
        <CodeBlock lang={block.lang} code={block.raw} {codeWrap} {isStreaming} />
      {/if}
    {:else if part.kind === 'img'}
      {const image = $derived(images[part.index])}
      {#if image}
        <ChatImage src={image.src} alt={image.alt} />
      {/if}
    {:else if part.kind === 'video'}
      {const video = $derived(videos[part.index])}
      {#if video}
        <span
          class="my-2 block max-w-full overflow-hidden rounded-2xl border"
          style="border-color: var(--border-subtle); background-color: var(--bg-elevated);"
        >
          <!-- svelte-ignore a11y_media_has_caption -->
          <video
            src={video.href}
            controls
            preload="metadata"
            class="block max-h-[420px] w-full"
            style="background-color: var(--bg-surface);"
          ></video>
          <span
            class="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px]"
            style="border-color: var(--border-subtle); color: var(--text-secondary);"
          >
            <span class="truncate opacity-80">{video.text}</span>
            <span class="flex shrink-0 items-center gap-1">
              <a
                href={video.href}
                download
                class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:bg-[var(--bg-hover)]"
                style="color: var(--text-secondary); text-decoration: none;"
              >
                <Download class="h-3 w-3" />
                <span>下载</span>
              </a>
              <a
                href={video.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                class="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:bg-[var(--bg-hover)]"
                style="color: var(--accent); text-decoration: none;"
              >
                <span>打开</span>
                <ExternalLink class="h-3 w-3" />
              </a>
            </span>
          </span>
        </span>
      {/if}
    {/if}
  {/each}
</div>
