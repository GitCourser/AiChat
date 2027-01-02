<script lang="ts">
  import JSZip from 'jszip';
  import {
    ArrowUp,
    Brain,
    Check,
    ChevronDown,
    FileArchive,
    FileText,
    FolderOpen,
    Gauge,
    Globe,
    Image as ImageIcon,
    MessageSquarePlus,
    Plus,
    Settings,
    ShieldCheck,
    ShieldOff,
    Square,
    TriangleExclamationPoint,
    X,
  } from '@lucide/svelte';
  import { Toggle } from 'flowbite-svelte';
  import type { MessageAttachment, ReasoningEffort } from '../../types';
  import { createId, DEFAULT_SETTINGS, REASONING_LEVELS } from '../defaults';
  import { chat, actions } from '../../store/chatStore.svelte';
  import { useI18n } from '../i18n';
  import { isImeComposing } from '../ime';
  import { putImage } from '../imageStore';
  import { estimateTokensFromText, formatCompactTokens, guessContextLimit } from '../contextWindow';
  import { WEB_SEARCH_ENGINES } from '../webSearch';
  import { DEFAULT_MEMORY_SETTINGS, getActiveMemories } from '../memory';
  import Select from './Select.svelte';

  const TEXT_EXTENSIONS =
    /\.(txt|md|markdown|json|csv|tsv|log|js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|c|cpp|h|hpp|cs|rb|php|sh|bat|ps1|sql|html|htm|css|scss|xml|svg|yaml|yml|toml|ini|env|conf|vue|svelte|astro|proto|graphql)$/i;

  const IGNORED_PATH_SEGMENTS =
    /(^|\/)(node_modules|\.git|dist|build|\.next|\.nuxt|target|__pycache__|\.venv|venv|\.cache)(\/|$)/i;

  const SAFE_RASTER_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  const MAX_ARCHIVE_FILES = 30;
  const MAX_SINGLE_TEXT_BYTES = 200 * 1024;
  const MAX_ARCHIVE_TOTAL_BYTES = 600 * 1024;
  const MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES = 2 * 1024 * 1024;
  const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 15 * 1024 * 1024;
  const LONG_PASTE_THRESHOLD = 6000;

  function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function readFileAsText(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(file, 'utf-8');
    });
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  }

  async function extractZipAttachment(file: File): Promise<MessageAttachment | null> {
    if (file.size > 20 * 1024 * 1024) return null;
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);

    const chunks: string[] = [];
    let totalBytes = 0;
    let fileCount = 0;
    let skipped = 0;

    const entries = Object.values(zip.files).sort((a, b) => a.name.localeCompare(b.name));
    let totalUncompressedRead = 0;
    for (const entry of entries) {
      if (entry.dir) continue;
      if (IGNORED_PATH_SEGMENTS.test(entry.name)) continue;
      if (!TEXT_EXTENSIONS.test(entry.name)) continue;
      if (fileCount >= MAX_ARCHIVE_FILES || totalBytes >= MAX_ARCHIVE_TOTAL_BYTES) {
        skipped += 1;
        continue;
      }
      const declaredSize = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
      if (
        declaredSize > MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES ||
        totalUncompressedRead + declaredSize > MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES
      ) {
        skipped += 1;
        continue;
      }
      const content = await entry.async('string');
      totalUncompressedRead += content.length;
      if (totalUncompressedRead > MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES) {
        skipped += 1;
        break;
      }
      if (content.includes('\u0000')) continue;
      const clipped =
        content.length > MAX_SINGLE_TEXT_BYTES
          ? `${content.slice(0, MAX_SINGLE_TEXT_BYTES)}\n... (文件过大已截断)`
          : content;
      chunks.push(`===== ${entry.name} =====\n${clipped}`);
      totalBytes += clipped.length;
      fileCount += 1;
    }

    if (fileCount === 0) return null;
    return {
      id: createId(),
      name: file.name,
      mimeType: 'text/plain',
      dataUrl: '',
      kind: 'archive',
      textContent: chunks.join('\n\n'),
      fileCount,
      size: totalBytes,
    };
  }

  async function extractFolderAttachment(files: File[]): Promise<MessageAttachment | null> {
    const chunks: string[] = [];
    let totalBytes = 0;
    let fileCount = 0;
    let skipped = 0;

    for (const file of files) {
      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      if (IGNORED_PATH_SEGMENTS.test(relPath)) continue;
      if (!TEXT_EXTENSIONS.test(file.name)) continue;
      if (fileCount >= MAX_ARCHIVE_FILES || totalBytes >= MAX_ARCHIVE_TOTAL_BYTES) {
        skipped += 1;
        continue;
      }
      if (file.size > MAX_SINGLE_TEXT_BYTES) {
        skipped += 1;
        continue;
      }
      const content = await readFileAsText(file);
      if (content.includes('\u0000')) continue;
      chunks.push(`===== ${relPath} =====\n${content}`);
      totalBytes += content.length;
      fileCount += 1;
    }

    if (fileCount === 0) return null;
    const rootName = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath?.split('/')[0] || 'folder';
    return {
      id: createId(),
      name: `${rootName}/`,
      mimeType: 'text/plain',
      dataUrl: '',
      kind: 'archive',
      textContent: chunks.join('\n\n'),
      fileCount,
      size: totalBytes,
    };
  }

  let attachments = $state<MessageAttachment[]>([]);
  let dragging = $state(false);
  let attachMenuOpen = $state(false);
  let reasoningOpen = $state(false);
  let searchMenuOpen = $state(false);
  let memoryMenuOpen = $state(false);
  let ctxMenuOpen = $state(false);
  let confirmDisablePrivacy = $state(false);
  let uploadNotice = $state<string | null>(null);
  let longPasteCandidate = $state<string | null>(null);
  let text = $state('');

  let textareaEl = $state<HTMLTextAreaElement | null>(null);
  let imageInputEl = $state<HTMLInputElement | null>(null);
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let zipInputEl = $state<HTMLInputElement | null>(null);
  let folderInputEl = $state<HTMLInputElement | null>(null);
  let attachMenuEl = $state<HTMLDivElement | null>(null);
  let reasoningMenuEl = $state<HTMLDivElement | null>(null);
  let searchMenuEl = $state<HTMLDivElement | null>(null);
  let memoryMenuEl = $state<HTMLDivElement | null>(null);
  let ctxMenuEl = $state<HTMLDivElement | null>(null);

  let { t, lang } = $derived(useI18n());
  let isEn = $derived(lang === 'en');

  let settings = $derived(chat.settings);
  let providers = $derived(chat.providers);
  let assistants = $derived(chat.assistants);
  let memories = $derived(chat.memories);
  let activeConversationId = $derived(chat.activeConversationId);
  let activeConv = $derived(chat.conversations.find((c) => c.id === chat.activeConversationId));
  let currentProviderId = $derived(activeConv?.providerId ?? settings.activeProviderId);
  let currentModelId = $derived(activeConv?.model ?? settings.activeModel);
  let currentProvider = $derived(providers.find((p) => p.id === currentProviderId));
  let modelVisionDisabled = $derived(
    currentProvider?.modelCapabilities?.[currentModelId]?.vision === false,
  );
  let hasImageAttachment = $derived(attachments.some((a) => a.kind !== 'text' && a.kind !== 'archive'));
  let draftKey = $derived(activeConversationId ?? '__new__');
  let storedDraft = $derived(chat.drafts[activeConversationId ?? '__new__'] ?? '');

  let isStreaming = $derived(
    chat.activeConversationId ? Boolean(chat.streamingConversationIds[chat.activeConversationId]) : false,
  );

  $effect(() => {
    text = storedDraft;
    longPasteCandidate = null;
  });

  function updateComposerText(next: string) {
    text = next;
    actions.setDraft(draftKey, next);
  }

  let privacy = $derived({ ...DEFAULT_SETTINGS.privacy, ...(settings.privacy ?? {}) });
  let webSearch = $derived({
    ...(DEFAULT_SETTINGS.webSearch ?? {
      enabled: false,
      engine: 'bing' as const,
      maxResults: 6,
      customUrl: '',
      customApiKey: '',
      customAuthHeader: 'bearer' as const,
    }),
    ...(settings.webSearch ?? {}),
  });

  function updateWebSearch(patch: Partial<typeof webSearch>) {
    actions.updateSettings({ webSearch: { ...webSearch, ...patch } });
  }

  let ctxLimit = $derived(guessContextLimit(currentModelId));
  let lastUsageMsg = $derived(
    activeConv
      ? [...activeConv.messages].reverse().find((m) => m.role === 'assistant' && m.usage)
      : undefined,
  );
  let estHistoryTokens = $derived(
    (activeConv?.messages ?? []).reduce(
      (sum, m) => sum + estimateTokensFromText(m.content) + estimateTokensFromText(m.reasoning || ''),
      0,
    ),
  );
  let estDraftTokens = $derived(estimateTokensFromText(text));
  let exactIn = $derived(lastUsageMsg?.usage?.promptTokens);
  let exactOut = $derived(lastUsageMsg?.usage?.completionTokens);
  let exactCached = $derived(lastUsageMsg?.usage?.cachedTokens ?? 0);
  let hasExactUsage = $derived(exactIn !== undefined || exactOut !== undefined);
  let totalCtxTokens = $derived(
    hasExactUsage
      ? (exactIn ?? 0) + (exactOut ?? 0) + estDraftTokens
      : estHistoryTokens + estDraftTokens,
  );
  let ctxPct = $derived(Math.min(100, Math.round((totalCtxTokens / ctxLimit) * 100)));
  let ctxColor = $derived(ctxPct >= 90 ? '#ef4444' : ctxPct >= 70 ? '#f59e0b' : 'var(--accent)');
  const ringR = 6.5;
  const ringCirc = 2 * Math.PI * ringR;
  let ringDash = $derived(ringCirc * (1 - Math.min(1, totalCtxTokens / ctxLimit)));

  let effort = $derived<ReasoningEffort>(settings.reasoningEffort ?? 'auto');
  let effortIndex = $derived(Math.max(0, REASONING_LEVELS.findIndex((l) => l.value === effort)));
  let currentLevel = $derived(REASONING_LEVELS[effortIndex]);
  const REASONING_SHORT_EN: Record<string, string> = {
    auto: 'Auto',
    off: 'Off',
    low: 'Low',
    medium: 'Med',
    high: 'High',
  };
  let effortShort = $derived(
    isEn ? REASONING_SHORT_EN[effort] || currentLevel.shortLabel : currentLevel.shortLabel,
  );
  let activeAssistantId = $derived(activeConv?.assistantId ?? settings.activeAssistantId);
  let memCfg = $derived({ ...DEFAULT_MEMORY_SETTINGS, ...(settings.memory ?? {}) });
  let activeMemoriesList = $derived(getActiveMemories(memories, memCfg, activeAssistantId));
  let activeMemoryCount = $derived(activeMemoriesList.length);
  let memoryAnyEnabled = $derived(memCfg.globalEnabled || memCfg.assistantEnabled);

  function updateMemorySettings(patch: Partial<typeof memCfg>) {
    actions.updateSettings({ memory: { ...memCfg, ...patch } });
  }

  $effect(() => {
    const el = textareaEl;
    if (!el) return;
    void text;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  });

  $effect(() => {
    if (!attachMenuOpen && !reasoningOpen && !searchMenuOpen && !memoryMenuOpen && !ctxMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (attachMenuEl && !attachMenuEl.contains(target)) attachMenuOpen = false;
      if (reasoningMenuEl && !reasoningMenuEl.contains(target)) reasoningOpen = false;
      if (searchMenuEl && !searchMenuEl.contains(target)) searchMenuOpen = false;
      if (memoryMenuEl && !memoryMenuEl.contains(target)) memoryMenuOpen = false;
      if (ctxMenuEl && !ctxMenuEl.contains(target)) ctxMenuOpen = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        attachMenuOpen = false;
        reasoningOpen = false;
        searchMenuOpen = false;
        memoryMenuOpen = false;
        ctxMenuOpen = false;
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  });

  function showTempNotice(msg: string) {
    uploadNotice = msg;
    window.setTimeout(() => (uploadNotice = null), 3200);
  }

  async function addFiles(files: File[]) {
    const added: MessageAttachment[] = [];
    for (const file of files.slice(0, 8)) {
      if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
        try {
          const zipAtt = await extractZipAttachment(file);
          if (zipAtt) added.push(zipAtt);
          else showTempNotice(`未在 ${file.name} 中找到可读取的文本/代码文件`);
        } catch {
          showTempNotice(`无法解压 ${file.name}，请确认 ZIP 格式有效`);
        }
      } else if (
        SAFE_RASTER_IMAGE_TYPES.has(file.type.toLowerCase()) ||
        (!file.type && /\.(png|jpe?g|gif|webp)$/i.test(file.name))
      ) {
        if (file.size > 8 * 1024 * 1024) {
          showTempNotice(`图片 ${file.name} 超过 8MB 上限`);
          continue;
        }
        const dataUrl = await readFileAsDataUrl(file);
        const imgId = createId();
        await putImage(imgId, dataUrl);
        const inferredMime =
          file.type ||
          (/\.webp$/i.test(file.name)
            ? 'image/webp'
            : /\.gif$/i.test(file.name)
              ? 'image/gif'
              : /\.jpe?g$/i.test(file.name)
                ? 'image/jpeg'
                : 'image/png');
        added.push({
          id: imgId,
          name: file.name || 'image.png',
          mimeType: inferredMime,
          dataUrl,
          kind: 'image',
          size: file.size,
        });
      } else if (
        file.type.startsWith('text/') ||
        file.type === 'application/json' ||
        file.type === 'application/xml' ||
        TEXT_EXTENSIONS.test(file.name)
      ) {
        if (file.size > MAX_SINGLE_TEXT_BYTES) {
          showTempNotice(`文件 ${file.name} 超过 200KB 上限`);
          continue;
        }
        const textContent = await readFileAsText(file);
        added.push({
          id: createId(),
          name: file.name || 'file.txt',
          mimeType: file.type || 'text/plain',
          dataUrl: '',
          kind: 'text',
          textContent,
          size: file.size,
        });
      } else if (file.name) {
        showTempNotice(`暂不支持的文件类型：${file.name}（支持 PNG/JPG/WEBP/GIF、文本/代码、ZIP）`);
      }
    }
    if (added.length > 0) {
      attachments = [...attachments, ...added].slice(0, 10);
    }
  }

  async function handleFolderPick(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const att = await extractFolderAttachment(Array.from(fileList));
    if (!att) {
      showTempNotice('未在所选文件夹中找到可读取的文本/代码文件');
      return;
    }
    attachments = [...attachments, att].slice(0, 10);
  }

  async function handleSubmit() {
    if (isStreaming) {
      actions.stopStreaming();
      return;
    }
    const canSend = text.trim().length > 0 || attachments.length > 0;
    if (!canSend) return;
    const sent = await actions.sendMessage(text, attachments);
    if (sent) {
      updateComposerText('');
      attachments = [];
      longPasteCandidate = null;
      if (textareaEl) textareaEl.style.height = 'auto';
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (isImeComposing(e)) return;
    const wantSend =
      settings.sendShortcut === 'enter'
        ? e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey
        : e.key === 'Enter' && (e.ctrlKey || e.metaKey);
    if (wantSend) {
      e.preventDefault();
      void handleSubmit();
    }
  }

  function handlePaste(e: ClipboardEvent) {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((f): f is File => f !== null);
    if (files.length > 0) {
      e.preventDefault();
      void addFiles(files);
      return;
    }
    const pastedText = e.clipboardData?.getData('text/plain') || '';
    if (pastedText && pastedText.length >= LONG_PASTE_THRESHOLD) {
      longPasteCandidate = pastedText;
    }
  }

  function convertLongPasteToFile() {
    if (!longPasteCandidate) return;
    const content = longPasteCandidate;
    const clipped =
      content.length > MAX_SINGLE_TEXT_BYTES
        ? `${content.slice(0, MAX_SINGLE_TEXT_BYTES)}\n... (文本过大已截断)`
        : content;
    const att: MessageAttachment = {
      id: createId(),
      name: `pasted-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.txt`,
      mimeType: 'text/plain',
      dataUrl: '',
      kind: 'text',
      textContent: clipped,
      size: clipped.length,
    };
    attachments = [...attachments, att].slice(0, 10);
    if (text.includes(content)) {
      updateComposerText(text.replace(content, '').trim());
    }
    longPasteCandidate = null;
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragging = false;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) void addFiles(files);
  }

  $effect(() => {
    const hasFiles = (e: globalThis.DragEvent) =>
      Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'));
    const onWinDragOver = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      dragging = true;
    };
    const onWinDragLeave = (e: globalThis.DragEvent) => {
      if (!e.relatedTarget) dragging = false;
    };
    const onWinDrop = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragging = false;
      if (chat.settingsOpen) return;
      const files = e.dataTransfer ? Array.from(e.dataTransfer.files) : [];
      if (files.length > 0) void addFiles(files);
    };
    window.addEventListener('dragover', onWinDragOver);
    window.addEventListener('dragleave', onWinDragLeave);
    window.addEventListener('drop', onWinDrop);
    return () => {
      window.removeEventListener('dragover', onWinDragOver);
      window.removeEventListener('dragleave', onWinDragLeave);
      window.removeEventListener('drop', onWinDrop);
    };
  });

  function handleShieldClick() {
    if (privacy.enabled) {
      confirmDisablePrivacy = true;
    } else {
      actions.updateSettings({ privacy: { ...privacy, enabled: true } });
    }
  }

  let canSend = $derived(text.trim().length > 0 || attachments.length > 0);
  let chatWidthClass = $derived(settings.chatWidth === 'wide' ? 'max-w-5xl' : 'max-w-3xl');
  let fillPercent = $derived((effortIndex / (REASONING_LEVELS.length - 1)) * 100);

  const ATTACH_MENU_ITEMS = [
    { key: 'image', label: '添加图片', sub: 'PNG / JPG / WEBP' },
    { key: 'file', label: '添加文件', sub: 'TXT / MD / 代码等' },
    { key: 'zip', label: '导入 ZIP 压缩包', sub: '自动读取内含文本' },
    { key: 'folder', label: '导入文件夹', sub: '跳过 node_modules 等' },
  ] as const;

  function triggerAttach(kind: 'image' | 'file' | 'zip' | 'folder') {
    attachMenuOpen = false;
    if (kind === 'image') imageInputEl?.click();
    else if (kind === 'file') fileInputEl?.click();
    else if (kind === 'zip') zipInputEl?.click();
    else folderInputEl?.click();
  }
</script>

<div class="mx-auto w-full {chatWidthClass} px-4 pt-2 pb-4">
  {#if modelVisionDisabled && hasImageAttachment}
    <div class="mb-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-center text-xs text-amber-700 dark:text-amber-300">
      当前模型已标记为「不支持看图」，发送时将自动忽略图片（可在设置 → 模型编辑中调整）。
    </div>
  {/if}

  {#if uploadNotice}
    <div
      class="mb-2 rounded-xl border px-3 py-1.5 text-center text-xs"
      style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary);"
    >
      {uploadNotice}
    </div>
  {/if}

  {#if longPasteCandidate}
    <div
      class="mb-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs"
      style="background-color: var(--accent-soft); border-color: var(--accent); color: var(--text-primary);"
    >
      <span>检测到刚粘贴了超长文本（{longPasteCandidate.length} 字符），是否转为文件附件保持聊天整洁？</span>
      <div class="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onclick={convertLongPasteToFile}
          class="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium text-white transition hover:opacity-90"
          style="background-color: var(--accent);"
        >
          转为附件
        </button>
        <button
          type="button"
          onclick={() => (longPasteCandidate = null)}
          class="cursor-pointer rounded-lg p-1 opacity-70 hover:opacity-100"
          aria-label="忽略"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  {/if}

  <div
    ondragover={(e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      dragging = true;
    }}
    ondragleave={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        dragging = false;
      }
    }}
    ondrop={handleDrop}
    role="group"
    class="aichat-composer rounded-2xl border p-2.5"
    style={dragging ? 'border-color: var(--accent); box-shadow: var(--shadow-composer), 0 0 0 3px var(--accent-soft);' : ''}
  >
    {#if attachments.length > 0}
      <div class="mb-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto px-1">
        {#each attachments as att (att.id)}
          {#if att.kind === 'text' || att.kind === 'archive'}
            <div
              class="flex max-w-[240px] items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs"
              style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-primary);"
            >
              {#if att.kind === 'archive'}
                <FileArchive class="h-4 w-4 shrink-0" style="color: var(--accent);" />
              {:else}
                <FileText class="h-4 w-4 shrink-0" style="color: var(--accent);" />
              {/if}
              <div class="min-w-0 flex-1">
                <div class="truncate font-medium">{att.name}</div>
                <div class="text-[10px]" style="color: var(--text-muted);">
                  {att.kind === 'archive' && att.fileCount ? `${att.fileCount} 个文件 · ` : ''}{typeof att.size === 'number'
                    ? formatSize(att.size)
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onclick={() => (attachments = attachments.filter((item) => item.id !== att.id))}
                class="shrink-0 cursor-pointer rounded-full p-0.5 opacity-60 transition hover:opacity-100"
                aria-label="移除附件"
              >
                <X class="h-3.5 w-3.5" />
              </button>
            </div>
          {:else}
            <div class="group relative overflow-hidden rounded-xl border" style="border-color: var(--border-subtle);">
              <img src={att.dataUrl} alt={att.name} class="h-16 w-16 object-cover" />
              <button
                type="button"
                onclick={() => (attachments = attachments.filter((item) => item.id !== att.id))}
                class="absolute top-1 right-1 cursor-pointer rounded-full bg-black/65 p-0.5 text-white transition hover:bg-black/85"
                aria-label="移除图片"
              >
                <X class="h-3 w-3" />
              </button>
            </div>
          {/if}
        {/each}
      </div>
    {/if}

    <textarea
      bind:this={textareaEl}
      bind:value={text}
      rows={1}
      oninput={() => actions.setDraft(draftKey, text)}
      onkeydown={handleKeyDown}
      onpaste={handlePaste}
      placeholder={t.composerPlaceholder}
      class="max-h-[220px] min-h-[42px] w-full resize-none bg-transparent px-1.5 py-1 text-sm leading-relaxed outline-none"
      style="color: var(--text-primary);"
    ></textarea>

    <input
      bind:this={imageInputEl}
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      multiple
      class="hidden"
      onchange={(e) => {
        if (e.currentTarget.files) void addFiles(Array.from(e.currentTarget.files));
        e.currentTarget.value = '';
      }}
    />
    <input
      bind:this={fileInputEl}
      type="file"
      accept=".txt,.md,.markdown,.json,.csv,.tsv,.log,.js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.go,.rs,.java,.c,.cpp,.h,.hpp,.cs,.rb,.php,.sh,.bat,.ps1,.sql,.html,.htm,.css,.scss,.xml,.yaml,.yml,.toml,.ini,.env,.conf,.vue,.svelte"
      multiple
      class="hidden"
      onchange={(e) => {
        if (e.currentTarget.files) void addFiles(Array.from(e.currentTarget.files));
        e.currentTarget.value = '';
      }}
    />
    <input
      bind:this={zipInputEl}
      type="file"
      accept=".zip,application/zip"
      multiple
      class="hidden"
      onchange={(e) => {
        if (e.currentTarget.files) void addFiles(Array.from(e.currentTarget.files));
        e.currentTarget.value = '';
      }}
    />
    <input
      bind:this={folderInputEl}
      type="file"
      multiple
      class="hidden"
      webkitdirectory
      onchange={(e) => {
        void handleFolderPick(e.currentTarget.files);
        e.currentTarget.value = '';
      }}
    />

    <div class="mt-1.5 flex items-center justify-between gap-2 px-1">
      <div class="flex flex-wrap items-center gap-1.5">
        <div bind:this={attachMenuEl} class="relative">
          <button
            type="button"
            onclick={() => {
              attachMenuOpen = !attachMenuOpen;
              reasoningOpen = false;
              searchMenuOpen = false;
              memoryMenuOpen = false;
              ctxMenuOpen = false;
            }}
            class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[var(--bg-hover)]"
            style="color: {attachMenuOpen
              ? 'var(--accent)'
              : 'var(--text-secondary)'}; background-color: {attachMenuOpen
              ? 'var(--accent-soft)'
              : 'transparent'};"
            title="添加图片、文件、ZIP 或文件夹"
            aria-label="添加附件"
          >
            <Plus class="h-4 w-4 transition-transform {attachMenuOpen ? 'rotate-45' : ''}" />
          </button>

          {#if attachMenuOpen}
            <div
              class="animate-modal-in absolute bottom-full left-0 z-40 mb-2 w-48 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border p-1.5 shadow-xl"
              style="background-color: var(--bg-surface); border-color: var(--border-strong);"
            >
              {#each ATTACH_MENU_ITEMS as item (item.key)}
                {const Icon =
                  $derived(item.key === 'image'
                    ? ImageIcon
                    : item.key === 'file'
                      ? FileText
                      : item.key === 'zip'
                        ? FileArchive
                        : FolderOpen)}
                <button
                  type="button"
                  onclick={() => triggerAttach(item.key)}
                  class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                  style="color: var(--text-primary);"
                >
                  <Icon class="h-4 w-4 shrink-0" style="color: var(--text-secondary);" />
                  <div class="min-w-0">
                    <div class="font-medium leading-tight">{item.label}</div>
                    <div class="text-[10px]" style="color: var(--text-muted);">{item.sub}</div>
                  </div>
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <div bind:this={searchMenuEl} class="relative">
          <div
            class="inline-flex h-7 items-center rounded-lg transition"
            style="background-color: {webSearch.enabled || searchMenuOpen
              ? 'var(--accent-soft)'
              : 'transparent'};"
          >
            <button
              type="button"
              onclick={() => updateWebSearch({ enabled: !webSearch.enabled })}
              class="flex h-7 cursor-pointer items-center rounded-l-lg pl-1.5 pr-1 transition hover:bg-[var(--bg-hover)]"
              style="color: {webSearch.enabled ? 'var(--accent)' : 'var(--text-muted)'};"
              title={webSearch.enabled
                ? `联网搜索已开启（${webSearch.engine}），点击关闭`
                : '联网搜索已关闭，点击开启'}
              aria-label="联网搜索开关"
              aria-pressed={webSearch.enabled}
            >
              <Globe class="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onclick={() => {
                searchMenuOpen = !searchMenuOpen;
                memoryMenuOpen = false;
                attachMenuOpen = false;
                reasoningOpen = false;
                ctxMenuOpen = false;
              }}
              class="flex h-7 cursor-pointer items-center rounded-r-lg pl-0.5 pr-1 transition hover:bg-[var(--bg-hover)]"
              style="color: {searchMenuOpen ? 'var(--accent)' : 'var(--text-muted)'};"
              title="选择搜索引擎"
              aria-label="选择搜索引擎"
            >
              <ChevronDown class="h-2.5 w-2.5 opacity-70" />
            </button>
          </div>

          {#if searchMenuOpen}
            <div
              class="animate-modal-in absolute bottom-full left-0 z-40 mb-2 w-56 max-w-[calc(100vw-2rem)] rounded-2xl border p-2 shadow-xl"
              style="background-color: var(--bg-surface); border-color: var(--border-strong);"
            >
              <div class="space-y-0.5">
                {#each WEB_SEARCH_ENGINES as eng (eng.id)}
                  {const active = $derived(webSearch.engine === eng.id)}
                  <button
                    type="button"
                    onclick={() => updateWebSearch({ engine: eng.id })}
                    class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                    style="color: {active
                      ? 'var(--accent)'
                      : 'var(--text-primary)'}; font-weight: {active ? 600 : 400};"
                  >
                    <span class="truncate">
                      {eng.name} <span class="text-[10px] opacity-65">{eng.badge}</span>
                    </span>
                    {#if active}
                      <Check class="h-3.5 w-3.5 shrink-0" />
                    {/if}
                  </button>
                {/each}
              </div>

              <div class="my-1 border-t" style="border-color: var(--border-subtle);"></div>

              <button
                type="button"
                onclick={() => {
                  searchMenuOpen = false;
                  actions.setSettingsOpen(true, 'proxy');
                }}
                class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition hover:bg-[var(--bg-hover)]"
                style="color: var(--text-secondary);"
              >
                <Settings class="h-3.5 w-3.5 shrink-0" />
                <span>管理搜索引擎</span>
              </button>
            </div>
          {/if}
        </div>

        <div bind:this={memoryMenuEl} class="relative">
          <button
            type="button"
            onclick={() => {
              memoryMenuOpen = !memoryMenuOpen;
              searchMenuOpen = false;
              attachMenuOpen = false;
              reasoningOpen = false;
              ctxMenuOpen = false;
            }}
            class="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-1.5 transition hover:bg-[var(--bg-hover)]"
            style="color: {activeMemoryCount > 0 || memoryMenuOpen
              ? 'var(--accent)'
              : 'var(--text-muted)'}; background-color: {activeMemoryCount > 0 || memoryMenuOpen
              ? 'var(--accent-soft)'
              : 'transparent'};"
            title={activeMemoryCount > 0
              ? `长期记忆已生效（${activeMemoryCount} 条）`
              : memoryAnyEnabled
                ? '长期记忆（暂无生效条目）'
                : '长期记忆已关闭'}
            aria-label="长期记忆开关"
          >
            <Brain class="h-3.5 w-3.5" />
            {#if activeMemoryCount > 0}
              <span class="font-mono text-[10px] leading-none font-semibold">{activeMemoryCount}</span>
            {/if}
          </button>

          {#if memoryMenuOpen}
            <div
              class="animate-modal-in absolute bottom-full left-0 z-40 mb-2 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border p-2 shadow-xl"
              style="background-color: var(--bg-surface); border-color: var(--border-strong);"
            >
              <div class="flex items-center justify-between px-2.5 py-1.5">
                <span class="text-xs font-semibold">长期记忆</span>
                <span class="font-mono text-[10.5px]" style="color: var(--text-muted);">
                  {memories.length} 条
                </span>
              </div>

              <div class="my-1 border-t" style="border-color: var(--border-subtle);"></div>

              <label
                class="flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--bg-hover)]"
              >
                <div class="min-w-0">
                  <div class="text-xs font-medium">助手专属记忆</div>
                  <div class="text-[10.5px]" style="color: var(--text-muted);">
                    同一助手的所有对话共享
                  </div>
                </div>
                <Toggle
                  checked={memCfg.assistantEnabled}
                  size="small"
                  class="[&>span]:me-0"
                  onchange={(e) => updateMemorySettings({ assistantEnabled: e.currentTarget.checked })}
                />
              </label>

              <label
                class="flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--bg-hover)]"
              >
                <div class="min-w-0">
                  <div class="text-xs font-medium">全局记忆</div>
                  <div class="text-[10.5px]" style="color: var(--text-muted);">
                    所有对话共享的长期偏好
                  </div>
                </div>
                <Toggle
                  checked={memCfg.globalEnabled}
                  size="small"
                  class="[&>span]:me-0"
                  onchange={(e) => updateMemorySettings({ globalEnabled: e.currentTarget.checked })}
                />
              </label>

              <div class="my-1 border-t" style="border-color: var(--border-subtle);"></div>

              <div class="flex items-center justify-between gap-2 px-2.5 py-1.5">
                <span class="text-[11px]" style="color: var(--text-muted);">
                  已保存 {memories.length} 条
                </span>
                <button
                  type="button"
                  onclick={() => {
                    memoryMenuOpen = false;
                    actions.setSettingsOpen(true, 'memory');
                  }}
                  class="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium transition hover:opacity-90"
                  style="background-color: var(--accent-soft); color: var(--accent);"
                >
                  管理记忆
                </button>
              </div>
            </div>
          {/if}
        </div>

        <button
          type="button"
          onclick={handleShieldClick}
          class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[var(--bg-hover)]"
          style="color: {privacy.enabled
            ? 'var(--accent)'
            : 'var(--text-muted)'}; background-color: {privacy.enabled
            ? 'var(--accent-soft)'
            : 'transparent'};"
          title={privacy.enabled ? '隐私脱敏已开启（点击将弹出确认提示）' : '隐私脱敏已关闭（点击重新开启）'}
          aria-label="隐私脱敏开关"
        >
          {#if privacy.enabled}
            <ShieldCheck class="h-4 w-4" />
          {:else}
            <ShieldOff class="h-4 w-4" />
          {/if}
        </button>

        <Select
          size="sm"
          placement="top"
          ariaLabel={t.switchAssistant}
          value={activeAssistantId}
          onChange={(v) => actions.selectAssistant(v)}
          options={assistants.map((a) => ({ value: a.id, label: a.name, description: a.description }))}
        />
      </div>

      <div class="flex items-center gap-1.5">
        <div bind:this={ctxMenuEl} class="relative">
          <button
            type="button"
            onclick={() => {
              ctxMenuOpen = !ctxMenuOpen;
              reasoningOpen = false;
              attachMenuOpen = false;
              searchMenuOpen = false;
              memoryMenuOpen = false;
            }}
            class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:bg-[var(--bg-hover)]"
            title={`上下文窗口占用约 ${ctxPct}%（${formatCompactTokens(totalCtxTokens)} / ${formatCompactTokens(ctxLimit)}）`}
            aria-label="上下文窗口"
          >
            <svg class="h-4.5 w-4.5 -rotate-90" viewBox="0 0 18 18">
              <circle cx="9" cy="9" r={ringR} fill="none" stroke="var(--border-strong)" stroke-width="2" />
              <circle
                cx="9"
                cy="9"
                r={ringR}
                fill="none"
                stroke={ctxColor}
                stroke-width="2"
                stroke-linecap="round"
                stroke-dasharray={ringCirc}
                stroke-dashoffset={ringDash}
                style="transition: stroke-dashoffset 220ms ease;"
              />
            </svg>
          </button>

          {#if ctxMenuOpen}
            <div
              class="animate-modal-in absolute right-0 bottom-full z-40 mb-2 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border p-3.5 shadow-xl"
              style="background-color: var(--bg-surface); border-color: var(--border-strong);"
            >
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium" style="color: var(--text-primary);">上下文窗口</span>
                <span class="font-mono font-semibold" style="color: {ctxColor};">{ctxPct}%</span>
              </div>
              <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full" style="background-color: var(--bg-elevated);">
                <div
                  class="h-full rounded-full transition-all duration-200"
                  style="width: {Math.max(ctxPct > 0 ? 3 : 0, ctxPct)}%; background-color: {ctxColor};"
                ></div>
              </div>

              <div class="mt-3 space-y-1.5 text-[11.5px]">
                <div class="flex items-center justify-between">
                  <span style="color: var(--text-muted);">当前占用{hasExactUsage ? '' : '（估算）'}</span>
                  <span class="font-mono" style="color: var(--text-primary);">
                    {formatCompactTokens(totalCtxTokens)} / {formatCompactTokens(ctxLimit)}
                  </span>
                </div>
                {#if hasExactUsage}
                  <div class="flex items-center justify-between">
                    <span style="color: var(--text-muted);">输入 / 输出</span>
                    <span class="font-mono" style="color: var(--text-secondary);">
                      {formatCompactTokens(exactIn ?? 0)} / {formatCompactTokens(exactOut ?? 0)}
                    </span>
                  </div>
                {/if}
                {#if exactCached > 0}
                  <div class="flex items-center justify-between">
                    <span style="color: var(--text-muted);">缓存命中</span>
                    <span class="font-mono" style="color: var(--accent);">
                      {formatCompactTokens(exactCached)}
                    </span>
                  </div>
                {/if}
              </div>

              {#if ctxPct >= 30}
                <div class="my-2.5 border-t" style="border-color: var(--border-subtle);"></div>
                <button
                  type="button"
                  onclick={() => {
                    ctxMenuOpen = false;
                    actions.createConversation();
                  }}
                  class="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] transition hover:bg-[var(--bg-hover)]"
                  style="color: var(--text-secondary);"
                >
                  <MessageSquarePlus class="h-3.5 w-3.5 shrink-0" />
                  <span>新开对话以释放上下文</span>
                </button>
              {/if}
            </div>
          {/if}
        </div>

        <div bind:this={reasoningMenuEl} class="relative">
          <button
            type="button"
            onclick={() => {
              reasoningOpen = !reasoningOpen;
              attachMenuOpen = false;
              ctxMenuOpen = false;
              searchMenuOpen = false;
              memoryMenuOpen = false;
            }}
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition hover:bg-[var(--bg-hover)]"
            style="background-color: {reasoningOpen || (effort !== 'auto' && effort !== 'off')
              ? 'var(--accent-soft)'
              : 'var(--bg-elevated)'}; color: {effort !== 'auto' && effort !== 'off'
              ? 'var(--accent)'
              : 'var(--text-secondary)'};"
            title={`推理强度：${currentLevel.label}（${currentLevel.desc}）`}
          >
            <Gauge class="h-3.5 w-3.5 shrink-0" />
            <span>{effortShort}</span>
          </button>

          {#if reasoningOpen}
            <div
              class="animate-modal-in absolute right-0 bottom-full z-40 mb-2 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border p-3.5 shadow-xl"
              style="background-color: var(--bg-surface); border-color: var(--border-strong);"
            >
              <div class="mb-3 flex items-center justify-between text-xs">
                <span class="inline-flex items-center gap-1.5 font-medium" style="color: var(--text-primary);">
                  <Gauge class="h-3.5 w-3.5" style="color: var(--accent);" />
                  <span>推理强度</span>
                </span>
                <span class="font-semibold" style="color: var(--accent);">{currentLevel.label}</span>
              </div>

              <div class="relative py-2">
                <div
                  class="relative h-5 w-full overflow-hidden rounded-full border"
                  style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
                >
                  <div
                    class="h-full rounded-full transition-all duration-150"
                    style="width: {Math.max(10, fillPercent)}%; background-color: var(--accent); opacity: {effort ===
                    'off'
                      ? 0.35
                      : 1};"
                  ></div>
                </div>

                <div class="pointer-events-none absolute inset-x-2.5 top-1/2 flex -translate-y-1/2 justify-between">
                  {#each REASONING_LEVELS as lvl, idx (lvl.value)}
                    <span
                      class="h-1.5 w-1.5 rounded-full"
                      style="background-color: {idx <= effortIndex
                        ? 'rgba(255,255,255,0.65)'
                        : 'var(--border-strong)'};"
                    ></span>
                  {/each}
                </div>

                <div
                  class="pointer-events-none absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full border-2 bg-white shadow-md transition-all duration-150"
                  style="left: calc({fillPercent}% - {fillPercent * 0.24}px); border-color: var(--accent);"
                ></div>

                <input
                  type="range"
                  min="0"
                  max={REASONING_LEVELS.length - 1}
                  step="1"
                  value={effortIndex}
                  oninput={(e) => {
                    const lvl = REASONING_LEVELS[Number(e.currentTarget.value)];
                    if (lvl) actions.updateSettings({ reasoningEffort: lvl.value });
                  }}
                  aria-label="推理强度"
                  class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>

              <div class="mt-1 flex justify-between text-[10px]">
                {#each REASONING_LEVELS as lvl (lvl.value)}
                  {const active = $derived(lvl.value === effort)}
                  <button
                    type="button"
                    onclick={() => actions.updateSettings({ reasoningEffort: lvl.value })}
                    class="cursor-pointer transition"
                    style="color: {active
                      ? 'var(--accent)'
                      : 'var(--text-muted)'}; font-weight: {active ? 600 : 400};"
                  >
                    {lvl.shortLabel}
                  </button>
                {/each}
              </div>

              <div class="mt-2.5 text-[11px] leading-relaxed" style="color: var(--text-muted);">
                {currentLevel.desc}
              </div>
            </div>
          {/if}
        </div>

        <span class="ml-1 hidden text-[11px] lg:inline" style="color: var(--text-muted);">
          {settings.sendShortcut === 'enter' ? t.shortcutEnterHint : t.shortcutCtrlEnterHint}
        </span>
        <button
          type="button"
          onclick={() => void handleSubmit()}
          disabled={!isStreaming && !canSend}
          class="ml-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-white transition disabled:cursor-not-allowed disabled:opacity-35"
          style="background-color: {isStreaming ? '#ef4444' : 'var(--accent)'};"
          title={isStreaming ? t.stop : t.send}
        >
          {#if isStreaming}
            <Square class="h-3.5 w-3.5 fill-current" />
          {:else}
            <ArrowUp class="h-4 w-4" />
          {/if}
        </button>
      </div>
    </div>
  </div>

  {#if confirmDisablePrivacy}
    <div
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onclick={(e) => {
        if (e.target === e.currentTarget) confirmDisablePrivacy = false;
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="确认关闭隐私脱敏"
        tabindex="-1"
        class="animate-modal-in w-full max-w-sm rounded-2xl border p-5 shadow-2xl"
        style="background-color: var(--bg-surface); border-color: var(--border-strong);"
      >
        <div class="flex items-start gap-3">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
            <TriangleExclamationPoint class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <h3 class="text-sm font-semibold">是否关闭隐私脱敏？</h3>
            <p class="mt-1.5 text-xs leading-relaxed" style="color: var(--text-secondary);">
              关闭后，你发送的手机号、邮箱、API 密钥、UUID、实体地址和文件内容将<strong>不再脱敏</strong>，会直接发送给模型厂商。
            </p>
          </div>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onclick={() => (confirmDisablePrivacy = false)}
            class="cursor-pointer rounded-xl px-3.5 py-2 text-xs font-medium text-white transition hover:opacity-90"
            style="background-color: var(--accent);"
          >
            继续保持开启
          </button>
          <button
            type="button"
            onclick={() => {
              actions.updateSettings({ privacy: { ...privacy, enabled: false } });
              confirmDisablePrivacy = false;
            }}
            class="cursor-pointer rounded-xl border border-red-500/35 px-3.5 py-2 text-xs font-medium text-red-500 transition hover:bg-red-500/10"
          >
            确认关闭
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>
