<script lang="ts">
  import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    Search,
    ShieldCheck,
    ShieldOff,
    Trash,
  } from '@lucide/svelte';
  import { chat, actions } from '../../store/chatStore.svelte';
  import { DEFAULT_SETTINGS } from '../defaults';
  import { getCategoryMeta } from '../privacy';
  import { useI18n } from '../i18n';
  import { confirmDialog } from './ConfirmDialog.svelte';
  import ModelIcon from './ModelIcon.svelte';
  import WindowControls from './WindowControls.svelte';
  import type { RedactionLogEntry } from '../../types';

  function formatDayGroup(ts: number, isEn: boolean): string {
    const d = new Date(ts);
    const now = new Date();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startToday - startDay) / 86400000);
    if (diffDays === 0) return isEn ? 'Today' : '今天';
    if (diffDays === 1) return isEn ? 'Yesterday' : '昨天';
    if (isEn) return `${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}`;
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function formatTime(ts: number): string {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatFullTime(ts: number, isEn: boolean): string {
    const d = new Date(ts);
    return `${formatDayGroup(ts, isEn)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }

  const METHOD_LABEL: Record<string, string> = {
    rule: '规则',
    custom: '自定义词',
    regex: '正则规则',
    seen: '之前见过',
  };

  const METHOD_LABEL_EN: Record<string, string> = {
    rule: 'Rule',
    custom: 'Custom term',
    regex: 'Regex rule',
    seen: 'Seen before',
  };

  let { t, lang } = $derived(useI18n());
  let isEn = $derived(lang === 'en');
  let methodLabels = $derived(isEn ? METHOD_LABEL_EN : METHOD_LABEL);
  let catMeta = (cat: string) => getCategoryMeta(cat, lang);

  let redactionLogs = $derived(chat.redactionLogs);
  let settings = $derived(chat.settings);
  let privacy = $derived({ ...DEFAULT_SETTINGS.privacy, ...(settings.privacy ?? {}) });

  let days = $state<7 | 30>(7);
  let viewMode = $state<'requests' | 'values'>('requests');
  let selectedCategory = $state<string>('ALL');
  let query = $state('');
  let selectedEntryId = $state<string | null>(null);

  let cutoff = $derived(Date.now() - days * 86400000);

  let periodLogs = $derived(redactionLogs.filter((l) => l.timestamp >= cutoff));

  let summary = $derived.by(() => {
    let totalHits = 0;
    let restoredValues = 0;
    let totalUnique = 0;
    const uniqueKeySet = new Set<string>();
    const categoryTotals: Record<string, number> = {};
    const providerCounts: Record<string, { name: string; id: string; count: number }> = {};

    for (const log of periodLogs) {
      totalHits += log.totalHits;
      restoredValues += log.restoredValues;
      totalUnique += log.uniqueValues;
      if (!providerCounts[log.providerId]) {
        providerCounts[log.providerId] = { name: log.providerName, id: log.providerId, count: 0 };
      }
      providerCounts[log.providerId].count += log.totalHits;

      for (const [cat, c] of Object.entries(log.categoryCounts)) {
        categoryTotals[cat] = (categoryTotals[cat] ?? 0) + c;
      }
      for (const h of log.hits) {
        uniqueKeySet.add(`${h.category}:${h.preview}`);
      }
    }

    const topProvider = Object.values(providerCounts).sort((a, b) => b.count - a.count)[0] ?? null;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const buckets: Array<{ label: string; count: number; isToday: boolean }> = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const start = todayStart.getTime() - i * 86400000;
      const end = start + 86400000;
      const count = periodLogs
        .filter((l) => l.timestamp >= start && l.timestamp < end)
        .reduce((sum, l) => sum + l.totalHits, 0);
      const d = new Date(start);
      buckets.push({
        label:
          i === 0
            ? isEn
              ? 'Today'
              : '今天'
            : isEn
              ? `${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}`
              : `${d.getMonth() + 1}月${d.getDate()}日`,
        count,
        isToday: i === 0,
      });
    }
    const maxBucket = Math.max(1, ...buckets.map((b) => b.count));

    return {
      totalHits,
      requestCount: periodLogs.length,
      uniqueCount: uniqueKeySet.size,
      restoredValues,
      unrestoredValues: Math.max(0, totalUnique - restoredValues),
      categoryTotals,
      topProvider,
      buckets,
      maxBucket,
    };
  });

  let filteredLogs = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return periodLogs.filter((log) => {
      if (selectedCategory !== 'ALL' && !(log.categoryCounts[selectedCategory] > 0)) {
        return false;
      }
      if (!q) return true;
      return (
        log.model.toLowerCase().includes(q) ||
        log.providerName.toLowerCase().includes(q) ||
        log.hits.some(
          (h) =>
            h.preview.toLowerCase().includes(q) ||
            h.token.toLowerCase().includes(q) ||
            getCategoryMeta(h.category).label.toLowerCase().includes(q),
        )
      );
    });
  });

  let groupedLogs = $derived.by(() => {
    const groups: Array<{ day: string; entries: RedactionLogEntry[] }> = [];
    for (const log of filteredLogs) {
      const day = formatDayGroup(log.timestamp, isEn);
      const last = groups[groups.length - 1];
      if (last && last.day === day) {
        last.entries.push(log);
      } else {
        groups.push({ day, entries: [log] });
      }
    }
    return groups;
  });

  let valueRows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<
      string,
      {
        category: string;
        preview: string;
        token: string;
        totalCount: number;
        requestCount: number;
        restoredCount: number;
        method: string;
        lastSeen: number;
      }
    >();
    for (const log of periodLogs) {
      for (const h of log.hits) {
        if (selectedCategory !== 'ALL' && h.category !== selectedCategory) continue;
        if (
          q &&
          !h.preview.toLowerCase().includes(q) &&
          !h.token.toLowerCase().includes(q) &&
          !getCategoryMeta(h.category).label.toLowerCase().includes(q)
        ) {
          continue;
        }
        const key = `${h.category}:${h.preview}`;
        const existing = map.get(key);
        if (existing) {
          existing.totalCount += h.count;
          existing.requestCount += 1;
          if (h.restored) existing.restoredCount += 1;
          existing.lastSeen = Math.max(existing.lastSeen, log.timestamp);
        } else {
          map.set(key, {
            category: h.category,
            preview: h.preview,
            token: h.token,
            totalCount: h.count,
            requestCount: 1,
            restoredCount: h.restored ? 1 : 0,
            method: h.method,
            lastSeen: log.timestamp,
          });
        }
      }
    }
    return [...map.values()].sort((a, b) => b.totalCount - a.totalCount);
  });

  let selectedIndex = $derived(
    selectedEntryId ? filteredLogs.findIndex((l) => l.id === selectedEntryId) : -1,
  );
  let selectedEntry = $derived(selectedIndex !== -1 ? filteredLogs[selectedIndex] : null);
  let categoryEntries = $derived(
    Object.entries(summary.categoryTotals).sort((a, b) => b[1] - a[1]),
  );

  function splitMasked(text: string) {
    return text.split(/(⟪[^⟫]+⟫)/g).map((part, idx) => ({
      idx,
      part,
      masked: part.startsWith('⟪') && part.endsWith('⟫'),
    }));
  }

  function splitRedacted(text: string, tokens: string[]) {
    if (tokens.length === 0) return [{ idx: 0, part: text, hit: false }];
    const escaped = tokens
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (escaped.length === 0) return [{ idx: 0, part: text, hit: false }];
    const re = new RegExp(`(${escaped.join('|')})`, 'g');
    const tokenSet = new Set(tokens);
    return text.split(re).map((part, idx) => ({ idx, part, hit: tokenSet.has(part) }));
  }

  async function handleClearLogs() {
    const ok = await confirmDialog({
      title: isEn ? 'Clear Redaction Logs' : '清空脱敏记录',
      message: isEn ? 'Clear all redaction log records?' : '确定清空全部脱敏观测记录吗？',
      confirmText: isEn ? 'Clear' : '清空',
      cancelText: isEn ? 'Cancel' : '取消',
      danger: true,
    });
    if (ok) actions.clearRedactionLogs();
  }
</script>

{#if selectedEntry}
  {const allTokens = $derived(selectedEntry.hits.map((h) => h.token))}
  <div class="flex h-full flex-col overflow-hidden">
    <header
      class="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4"
      style="border-color: var(--border-subtle);"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <button
          type="button"
          onclick={() => (selectedEntryId = null)}
          class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary);"
        >
          <ChevronLeft class="h-4 w-4" />
          <span>{isEn ? 'Redaction Log' : '脱敏记录'}</span>
        </button>
        <span class="shrink-0" style="color: var(--text-muted);">/</span>
        <span data-tauri-drag-region class="truncate font-medium select-none">
          {formatFullTime(selectedEntry.timestamp, isEn)}
        </span>
        <span
          class="hidden shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] sm:inline-flex"
          style="background-color: var(--bg-elevated); color: var(--text-secondary);"
        >
          <ModelIcon
            name={selectedEntry.model}
            fallbackName={selectedEntry.providerName}
            size={13}
          />
          <span>{selectedEntry.providerName} · {selectedEntry.model}</span>
        </span>
        <div data-tauri-drag-region class="h-14 min-w-2 flex-1"></div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={selectedIndex <= 0}
          onclick={() => {
            if (selectedIndex > 0) selectedEntryId = filteredLogs[selectedIndex - 1].id;
          }}
          class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)] disabled:opacity-30"
          title={isEn ? 'Previous' : '上一条'}
        >
          <ChevronUp class="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={selectedIndex >= filteredLogs.length - 1}
          onclick={() => {
            if (selectedIndex < filteredLogs.length - 1)
              selectedEntryId = filteredLogs[selectedIndex + 1].id;
          }}
          class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)] disabled:opacity-30"
          title={isEn ? 'Next' : '下一条'}
        >
          <ChevronDown class="h-4 w-4" />
        </button>
        <WindowControls />
      </div>
    </header>

    <div class="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <div
          class="grid grid-cols-2 gap-3 px-1 text-[11px] font-medium"
          style="color: var(--text-muted);"
        >
          <div>{isEn ? 'Local original preview (safely masked)' : '本机原文预览（已安全遮蔽）'}</div>
          <div>{isEn ? 'Sent to model provider' : '实际发往厂商的内容'}</div>
        </div>

        {#if selectedEntry.segments.length === 0}
          <div
            class="rounded-2xl border p-8 text-center text-xs"
            style="border-color: var(--border-subtle); color: var(--text-muted);"
          >
            {isEn ? 'No text segments stored for this record.' : '该记录未保存文本片段。'}
          </div>
        {:else}
          {#each selectedEntry.segments as seg, idx (`${seg.location}-${idx}`)}
            <div
              class="overflow-hidden rounded-2xl border"
              style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
            >
              <div
                class="flex items-center justify-between border-b px-3.5 py-2 text-[11px]"
                style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary);"
              >
                <div class="flex items-center gap-2">
                  <span class="font-medium">{seg.role}</span>
                  <span class="font-mono opacity-65">{seg.location}</span>
                </div>
                <span class="opacity-75">
                  {isEn ? `${seg.hitCount} masked` : `${seg.hitCount} 处脱敏`}
                </span>
              </div>
              <div
                class="grid divide-y md:grid-cols-2 md:divide-x md:divide-y-0"
                style="border-color: var(--border-subtle);"
              >
                <div class="p-3.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                  {#each splitMasked(seg.beforeMasked) as item (item.idx)}
                    {#if item.masked}
                      <span
                        class="rounded-sm border-b-2 border-amber-400 bg-amber-400/15 px-1 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-200"
                      >
                        {item.part.slice(1, -1)}
                      </span>
                    {:else}
                      <span>{item.part}</span>
                    {/if}
                  {/each}
                </div>
                <div
                  class="p-3.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
                  style="background-color: rgba(128, 128, 128, 0.03);"
                >
                  {#each splitRedacted(seg.afterRedacted, allTokens) as item (item.idx)}
                    {#if item.hit}
                      <span
                        class="rounded border border-amber-500/40 bg-amber-500/15 px-1 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300"
                      >
                        {item.part}
                      </span>
                    {:else}
                      <span>{item.part}</span>
                    {/if}
                  {/each}
                </div>
              </div>
            </div>
          {/each}
        {/if}
      </div>

      <aside
        class="w-full shrink-0 space-y-2.5 overflow-y-auto border-t p-3.5 lg:w-76 lg:border-t-0 lg:border-l"
        style="background-color: var(--bg-sidebar); border-color: var(--border-subtle);"
      >
        <div class="flex items-center justify-between px-1 text-xs font-medium">
          <span>
            {isEn
              ? `Detected items (${selectedEntry.hits.length})`
              : `命中详情（${selectedEntry.hits.length}）`}
          </span>
          <span class="text-[11px]" style="color: var(--text-muted);">
            {isEn ? `${selectedEntry.totalHits} total` : `共 ${selectedEntry.totalHits} 处`}
          </span>
        </div>

        {#each selectedEntry.hits as hit, idx (`${hit.token}-${idx}`)}
          {const meta = $derived(catMeta(hit.category))}
          <div
            class="space-y-1.5 rounded-xl border p-3 text-xs"
            style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 font-medium">
                <span class="h-2 w-2 rounded-full" style="background-color: {meta.color};"></span>
                <span>{meta.label}</span>
              </span>
              <span class="font-mono text-[11px]" style="color: var(--text-muted);">
                ×{hit.count}
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
              <span style="color: var(--text-primary);">{hit.preview}</span>
              <span style="color: var(--text-muted);">→</span>
              <span style="color: {meta.color};">{hit.token}</span>
            </div>

            <div
              class="grid grid-cols-[64px_1fr] gap-y-0.5 pt-1 text-[10px]"
              style="color: var(--text-muted);"
            >
              <span>{isEn ? 'Method' : '查找方式'}</span>
              <span style="color: var(--text-secondary);">
                {methodLabels[hit.method] || hit.method}
              </span>
              <span>{isEn ? 'Location' : '位置'}</span>
              <span class="truncate font-mono" style="color: var(--text-secondary);">
                {hit.location}
              </span>
              <span>{isEn ? 'In reply' : '回复里'}</span>
              <span style="color: {hit.restored ? '#22c55e' : 'var(--text-muted)'};">
                {hit.restored
                  ? isEn
                    ? 'Restored locally'
                    : '已还原原样'
                  : isEn
                    ? 'Not seen'
                    : '未出现'}
              </span>
            </div>
          </div>
        {/each}
      </aside>
    </div>
  </div>
{:else}
  <div class="flex h-full flex-col overflow-hidden">
    <header
      class="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4"
      style="border-color: var(--border-subtle);"
    >
      <div class="flex flex-1 items-center gap-2 text-sm">
        <button
          type="button"
          onclick={() => actions.setActiveView('chat')}
          class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary);"
        >
          <ChevronLeft class="h-4 w-4" />
          <span>{isEn ? 'Back to chat' : '返回对话'}</span>
        </button>
        <span class="shrink-0" style="color: var(--text-muted);">/</span>
        <span data-tauri-drag-region class="shrink-0 font-semibold select-none">
          {isEn ? 'Redaction Log' : '脱敏记录'}
        </span>
        <div data-tauri-drag-region class="h-14 min-w-2 flex-1"></div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        {#if redactionLogs.length > 0}
          <button
            type="button"
            onclick={() => void handleClearLogs()}
            class="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-red-500 transition hover:bg-red-500/10"
          >
            <Trash class="h-3.5 w-3.5" />
            <span>{isEn ? 'Clear logs' : '清空记录'}</span>
          </button>
        {/if}
        <WindowControls />
      </div>
    </header>

    <div class="flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-5xl space-y-5 px-4 py-5 sm:px-6">
        <div
          class="overflow-hidden rounded-2xl border p-5"
          style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="text-sm font-semibold">
                {isEn ? 'Local privacy summary' : '本地脱敏概览'}
              </h2>
              <p class="mt-0.5 text-xs" style="color: var(--text-muted);">
                {isEn
                  ? 'Sensitive values are masked locally before sending and restored on reply'
                  : '请求发送前在本机替换为占位符，收到回复后本地还原'}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onclick={() => actions.setSettingsOpen(true, 'privacy')}
                class="cursor-pointer rounded-lg px-2 py-1 font-medium transition hover:bg-[var(--bg-hover)]"
                style="color: var(--accent);"
              >
                {isEn ? 'Settings › Privacy' : '设置 › 隐私脱敏'}
              </button>
              <button
                type="button"
                onclick={() =>
                  actions.updateSettings({ privacy: { ...privacy, enabled: !privacy.enabled } })}
                class="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 transition hover:bg-[var(--bg-hover)]"
                style="border-color: var(--border-subtle); color: {privacy.enabled
                  ? 'var(--text-secondary)'
                  : '#ef4444'};"
              >
                {#if privacy.enabled}
                  <ShieldCheck class="h-3.5 w-3.5" style="color: var(--accent);" />
                  <span>{isEn ? 'Disable shield' : '关闭脱敏'}</span>
                {:else}
                  <ShieldOff class="h-3.5 w-3.5" />
                  <span>{isEn ? 'Enable shield' : '开启脱敏'}</span>
                {/if}
              </button>
              <div
                class="flex rounded-lg border p-0.5 text-[11px]"
                style="border-color: var(--border-subtle); background-color: var(--bg-elevated);"
              >
                {#each [7, 30] as const as d (d)}
                  <button
                    type="button"
                    onclick={() => (days = d)}
                    class="cursor-pointer rounded-md px-2 py-0.5 transition"
                    style="background-color: {days === d
                      ? 'var(--bg-surface)'
                      : 'transparent'}; color: {days === d
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)'}; font-weight: {days === d ? 600 : 400};"
                  >
                    {isEn ? `${d}d` : `${d} 天`}
                  </button>
                {/each}
              </div>
            </div>
          </div>

          <div class="mt-5 grid gap-5 lg:grid-cols-[1fr_240px]">
            <div
              class="flex flex-col justify-between gap-4 rounded-2xl border p-4"
              style="background-color: var(--bg-app); border-color: var(--border-subtle);"
            >
              <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div
                  class="flex flex-col justify-between rounded-xl border p-3"
                  style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span
                      class="font-mono text-[10px] font-medium"
                      style="color: var(--text-muted);"
                    >
                      01 · {isEn ? 'INPUT' : '本机识别'}
                    </span>
                    <img
                      src="aichat-logo.png"
                      alt="AiChat"
                      class="h-5 w-5 rounded-md object-cover"
                    />
                  </div>
                  <div class="mt-3">
                    <div
                      class="font-mono text-sm font-semibold tabular-nums"
                      style="color: var(--text-primary);"
                    >
                      {summary.totalHits.toLocaleString()} {isEn ? 'hits' : '处'}
                    </div>
                    <div class="mt-0.5 text-[10.5px]" style="color: var(--text-muted);">
                      {isEn
                        ? `${summary.uniqueCount} unique values`
                        : `${summary.uniqueCount} 个不同值`}
                    </div>
                  </div>
                </div>

                <div
                  class="flex flex-col justify-between rounded-xl border p-3"
                  style="background-color: var(--accent-soft); border-color: {privacy.enabled
                    ? 'var(--accent)'
                    : 'var(--border-subtle)'};"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-[10px] font-medium" style="color: var(--accent);">
                      02 · {isEn ? 'MASKED' : '本地脱敏'}
                    </span>
                    <ShieldCheck class="h-4 w-4" style="color: var(--accent);" />
                  </div>
                  <div class="mt-3">
                    <div
                      class="font-mono text-sm font-semibold tabular-nums"
                      style="color: var(--accent);"
                    >
                      {isEn ? '0 leaked' : '0 原文泄露'}
                    </div>
                    <div class="mt-0.5 text-[10.5px]" style="color: var(--text-secondary);">
                      {isEn
                        ? `${summary.restoredValues} restored in reply`
                        : `回复已还原 ${summary.restoredValues} 处`}
                    </div>
                  </div>
                </div>

                <div
                  class="flex flex-col justify-between rounded-xl border p-3"
                  style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span
                      class="font-mono text-[10px] font-medium"
                      style="color: var(--text-muted);"
                    >
                      03 · {isEn ? 'PROVIDER' : '发往厂商'}
                    </span>
                    <ModelIcon
                      name={summary.topProvider?.id || 'openai'}
                      fallbackName={summary.topProvider?.name}
                      size={18}
                    />
                  </div>
                  <div class="mt-3">
                    <div
                      class="truncate text-sm font-semibold"
                      style="color: var(--text-primary);"
                    >
                      {summary.topProvider?.name || (isEn ? 'Provider' : '模型厂商')}
                    </div>
                    <div class="mt-0.5 text-[10.5px]" style="color: var(--text-muted);">
                      {isEn ? 'Placeholders only' : '仅接收占位符'}
                    </div>
                  </div>
                </div>
              </div>

              <div
                class="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11px]"
                style="border-color: var(--border-subtle); color: var(--text-muted);"
              >
                <span>
                  {isEn
                    ? 'All redaction & restoration happens locally — logs store masked previews only'
                    : '所有脱敏与还原均在本机完成，脱敏日志仅保存掩码预览'}
                </span>
                <span
                  class="inline-flex items-center gap-1.5 font-medium"
                  style="color: {privacy.enabled ? 'var(--accent)' : '#ef4444'};"
                >
                  <span
                    class="h-1.5 w-1.5 rounded-full"
                    style="background-color: {privacy.enabled ? 'var(--accent)' : '#ef4444'};"
                  ></span>
                  <span>
                    {privacy.enabled
                      ? isEn
                        ? 'Shield Active'
                        : '防护中'
                      : isEn
                        ? 'Shield Paused'
                        : '已暂停'}
                  </span>
                </span>
              </div>
            </div>

            <div
              class="flex flex-col justify-between rounded-2xl border p-4"
              style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
            >
              <div>
                <div class="text-[11px] font-medium" style="color: var(--text-muted);">
                  {isEn ? `Last ${days}d redacted` : `近 ${days} 天累计脱敏`}
                </div>
                <div class="mt-1 flex items-baseline gap-1.5">
                  <span class="font-mono text-3xl font-semibold tracking-tight tabular-nums">
                    {summary.totalHits.toLocaleString()}
                  </span>
                  <span class="text-xs" style="color: var(--text-muted);">
                    {isEn ? 'items' : '处'}
                  </span>
                </div>
                <div
                  class="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px]"
                  style="color: var(--text-secondary);"
                >
                  <span>
                    <strong class="font-mono font-semibold text-[var(--text-primary)]"
                      >{summary.requestCount}</strong
                    >
                    {isEn ? 'reqs' : '次请求'}
                  </span>
                  <span>
                    <strong class="font-mono font-semibold text-[var(--text-primary)]"
                      >{summary.uniqueCount}</strong
                    >
                    {isEn ? 'unique' : '种值'}
                  </span>
                  <span style={summary.restoredValues > 0 ? 'color: #22c55e;' : undefined}>
                    <strong class="font-mono font-semibold">{summary.restoredValues}</strong>
                    {isEn ? 'restored' : '已还原'}
                  </span>
                  {#if summary.unrestoredValues > 0}
                    <span class="text-amber-500">
                      <strong class="font-mono font-semibold">{summary.unrestoredValues}</strong>
                      {isEn ? 'unused' : '未回显'}
                    </span>
                  {/if}
                </div>
              </div>

              <div class="mt-4">
                <div class="flex h-10 items-end gap-1">
                  {#each summary.buckets as b, idx (idx)}
                    {const pct =
                      $derived(b.count > 0 ? Math.max(12, Math.round((b.count / summary.maxBucket) * 100)) : 4)}
                    <div
                      class="flex-1 rounded-t-sm transition"
                      style="height: {pct}%; background-color: {b.isToday && b.count > 0
                        ? 'var(--accent)'
                        : b.count > 0
                          ? 'var(--border-strong)'
                          : 'var(--bg-surface)'};"
                      title={isEn ? `${b.label}: ${b.count} masked` : `${b.label}: ${b.count} 处`}
                    ></div>
                  {/each}
                </div>
                <div
                  class="mt-1 flex justify-between text-[10px]"
                  style="color: var(--text-muted);"
                >
                  <span>{summary.buckets[0]?.label}</span>
                  <span>{isEn ? 'Today' : '今天'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3">
          <div
            class="flex rounded-xl border p-0.5 text-xs"
            style="border-color: var(--border-subtle); background-color: var(--bg-elevated);"
          >
            <button
              type="button"
              onclick={() => (viewMode = 'requests')}
              class="cursor-pointer rounded-lg px-3 py-1 font-medium transition"
              style="background-color: {viewMode === 'requests'
                ? 'var(--bg-surface)'
                : 'transparent'}; color: {viewMode === 'requests'
                ? 'var(--text-primary)'
                : 'var(--text-muted)'};"
            >
              {isEn ? 'By request' : '按请求'}
            </button>
            <button
              type="button"
              onclick={() => (viewMode = 'values')}
              class="cursor-pointer rounded-lg px-3 py-1 font-medium transition"
              style="background-color: {viewMode === 'values'
                ? 'var(--bg-surface)'
                : 'transparent'}; color: {viewMode === 'values'
                ? 'var(--text-primary)'
                : 'var(--text-muted)'};"
            >
              {isEn ? 'By value' : '按值'}
            </button>
          </div>

          <div
            class="flex min-w-[200px] flex-1 items-center gap-2 rounded-xl border px-3 py-1.5 sm:max-w-xs"
            style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
          >
            <Search class="h-3.5 w-3.5 shrink-0" style="color: var(--text-muted);" />
            <input
              type="text"
              bind:value={query}
              placeholder={isEn ? 'Filter masked items or models...' : '查找脱敏过的词或模型...'}
              class="w-full bg-transparent text-xs outline-none"
              style="color: var(--text-primary);"
            />
          </div>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button
            type="button"
            onclick={() => (selectedCategory = 'ALL')}
            class="cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium transition"
            style="border-color: {selectedCategory === 'ALL'
              ? 'var(--accent)'
              : 'var(--border-subtle)'}; background-color: {selectedCategory === 'ALL'
              ? 'var(--accent-soft)'
              : 'var(--bg-surface)'}; color: {selectedCategory === 'ALL'
              ? 'var(--accent)'
              : 'var(--text-secondary)'};"
          >
            {isEn ? `All ${summary.totalHits}` : `全部 ${summary.totalHits}`}
          </button>
          {#each categoryEntries as [cat, count] (cat)}
            {const meta = $derived(catMeta(cat))}
            {const active = $derived(selectedCategory === cat)}
            <button
              type="button"
              onclick={() => (selectedCategory = active ? 'ALL' : cat)}
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition"
              style="border-color: {active
                ? meta.color
                : 'var(--border-subtle)'}; background-color: {active
                ? `${meta.color}20`
                : 'var(--bg-surface)'}; color: {active
                ? 'var(--text-primary)'
                : 'var(--text-secondary)'};"
            >
              <span class="h-2 w-2 rounded-full" style="background-color: {meta.color};"></span>
              <span>{meta.label} {count}</span>
            </button>
          {/each}
        </div>

        {#if periodLogs.length === 0}
          <div
            class="rounded-2xl border px-6 py-14 text-center"
            style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
          >
            <ShieldCheck class="mx-auto h-9 w-9 opacity-40" style="color: var(--accent);" />
            <div class="mt-3 text-sm font-medium">最近 {days} 天还没有触发过脱敏</div>
            <div class="mt-1 text-xs" style="color: var(--text-muted);">
              当你发送包含手机号、邮箱、密钥、UUID、IP 或实体地址的消息时，这里会自动记录每一次脱敏详情。
            </div>
            <button
              type="button"
              onclick={() => actions.setSettingsOpen(true, 'privacy')}
              class="mt-4 cursor-pointer rounded-xl px-4 py-2 text-xs font-medium text-white transition hover:opacity-90"
              style="background-color: var(--accent);"
            >
              去测试或调整脱敏规则
            </button>
          </div>
        {:else if viewMode === 'requests'}
          <div class="space-y-4">
            {#each groupedLogs as group (group.day)}
              <div class="space-y-1.5">
                <div
                  class="px-1 text-[11px] font-medium"
                  style="color: var(--text-muted);"
                >
                  {group.day}
                </div>
                <div
                  class="divide-y overflow-hidden rounded-2xl border"
                  style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
                >
                  {#each group.entries as entry (entry.id)}
                    {const cats = $derived(Object.entries(entry.categoryCounts).sort((a, b) => b[1] - a[1]))}
                    {const visibleCats = $derived(cats.slice(0, 3))}
                    {const moreCount = $derived(cats.length - visibleCats.length)}
                    <button
                      type="button"
                      onclick={() => (selectedEntryId = entry.id)}
                      class="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs transition hover:bg-[var(--bg-hover)]"
                      style="border-color: var(--border-subtle);"
                    >
                      <div class="flex min-w-0 items-center gap-3">
                        <span
                          class="w-10 shrink-0 font-mono text-[11px]"
                          style="color: var(--text-muted);"
                        >
                          {formatTime(entry.timestamp)}
                        </span>
                        <div class="flex min-w-0 items-center gap-1.5">
                          <span
                            class="hidden truncate sm:inline"
                            style="color: var(--text-secondary);"
                          >
                            {entry.providerName}
                          </span>
                          <span class="hidden opacity-40 sm:inline">→</span>
                          <ModelIcon
                            name={entry.model}
                            fallbackName={entry.providerName}
                            size={15}
                          />
                          <span class="truncate font-mono font-medium">{entry.model}</span>
                        </div>
                      </div>

                      <div class="flex shrink-0 items-center gap-2">
                        <div class="hidden flex-wrap justify-end gap-1 md:flex">
                          {#each visibleCats as [cat, count] (cat)}
                            {const meta = $derived(catMeta(cat))}
                            <span
                              class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px]"
                              style="background-color: {`${meta.color}1c`}; color: {meta.color};"
                            >
                              <span
                                class="h-1.5 w-1.5 rounded-full"
                                style="background-color: {meta.color};"
                              ></span>
                              <span>{meta.label} ×{count}</span>
                            </span>
                          {/each}
                          {#if moreCount > 0}
                            <span
                              class="rounded-md px-1.5 py-0.5 text-[10px]"
                              style="background-color: var(--bg-elevated); color: var(--text-muted);"
                            >
                              +{moreCount}
                            </span>
                          {/if}
                        </div>
                        <span class="w-7 text-right font-mono font-semibold tabular-nums">
                          {entry.totalHits}
                        </span>
                        <ChevronRight class="h-3.5 w-3.5 opacity-45" />
                      </div>
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {:else}
          <div
            class="divide-y overflow-hidden rounded-2xl border"
            style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
          >
            {#each valueRows as row (`${row.category}:${row.preview}`)}
              {const meta = $derived(catMeta(row.category))}
              <div
                class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                style="border-color: var(--border-subtle);"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <span
                    class="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium"
                    style="background-color: {`${meta.color}1c`}; color: {meta.color};"
                  >
                    <span
                      class="h-1.5 w-1.5 rounded-full"
                      style="background-color: {meta.color};"
                    ></span>
                    <span>{meta.label}</span>
                  </span>
                  <span class="truncate font-mono font-medium">{row.preview}</span>
                  <span style="color: var(--text-muted);">→</span>
                  <span class="truncate font-mono text-[11px]" style="color: {meta.color};">
                    {row.token}
                  </span>
                </div>
                <div
                  class="flex shrink-0 items-center gap-3 text-[11px]"
                  style="color: var(--text-muted);"
                >
                  <span>{isEn ? `${row.requestCount} reqs` : `${row.requestCount} 次请求`}</span>
                  <span class="font-mono font-semibold text-[var(--text-primary)]">
                    ×{row.totalCount}
                  </span>
                  <span style={row.restoredCount > 0 ? 'color: #22c55e;' : undefined}>
                    {row.restoredCount > 0
                      ? isEn
                        ? `Restored ${row.restoredCount}`
                        : `已恢复 ${row.restoredCount}`
                      : isEn
                        ? 'Not seen'
                        : '未出现'}
                  </span>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}
