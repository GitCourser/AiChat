<script lang="ts">
  import {
    ArrowDown,
    ArrowUp,
    ChartColumn,
    CircleCheck,
    CircleX,
    Download,
    Globe,
    MessageSquare,
    Trash,
    X,
    Zap,
  } from '@lucide/svelte';
  import { chat, actions } from '../../store/chatStore.svelte';
  import { computeRequestStats, computeUsageSummary, type UsageRange } from '../usageStats';
  import { confirmDialog } from './ConfirmDialog.svelte';
  import ModelIcon from './ModelIcon.svelte';
  import Select from './Select.svelte';

  const RANGE_OPTIONS: Array<{ id: UsageRange; label: string }> = [
    { id: 'today', label: '今天' },
    { id: '7d', label: '近 7 天' },
    { id: '30d', label: '近 30 天' },
    { id: 'all', label: '全部' },
  ];

  function fmtExact(n: number): string {
    return n.toLocaleString('en-US');
  }

  function fmtLogTime(ts: number): string {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}:${ss}`;
  }

  function fmtRate(success: number, total: number): string {
    if (total <= 0) return '—';
    return `${Math.round((success / total) * 100)}%`;
  }

  let conversations = $derived(chat.conversations);
  let requestLogs = $derived(chat.requestLogs);

  let view = $state<'stats' | 'logs'>('stats');
  let range = $state<UsageRange>('all');
  let selectedProvider = $state('');
  let selectedModel = $state('');
  let logStatusFilter = $state<'all' | 'success' | 'error'>('all');
  let logKindFilter = $state<'all' | 'model' | 'search'>('all');

  let summary = $derived(
    computeUsageSummary(conversations, range, {
      providerKey: selectedProvider,
      model: selectedModel,
    }),
  );

  let reqStats = $derived(computeRequestStats(requestLogs, range));

  let visibleLogs = $derived(
    reqStats.filteredLogs.filter(
      (l) =>
        (logStatusFilter === 'all' || l.status === logStatusFilter) &&
        (logKindFilter === 'all' || l.kind === logKindFilter),
    ),
  );

  let maxDaily = $derived(Math.max(1, ...summary.daily.map((d) => d.totalTokens)));
  let totalAcrossAll = $derived(summary.byProvider.reduce((sum, p) => sum + p.totalTokens, 0));
  let hasFilter = $derived(Boolean(selectedProvider || selectedModel));

  function handleExportCsv() {
    const header =
      'Provider,Model,Replies,UsageReplies,PromptTokens,CompletionTokens,CachedTokens,TotalTokens,AvgTokPerSec';
    const rows = summary.byModel.map((m) =>
      [
        `"${m.providerName.replace(/"/g, '""')}"`,
        `"${m.model.replace(/"/g, '""')}"`,
        m.replies,
        m.usageReplies,
        m.promptTokens,
        m.completionTokens,
        m.cachedTokens,
        m.totalTokens,
        m.avgTokPerSec !== null ? m.avgTokPerSec.toFixed(1) : '',
      ].join(','),
    );
    const csv = `\uFEFF${[header, ...rows].join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aichat-usage-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function handleClearLogs() {
    const ok = await confirmDialog({
      title: '清空调用日志',
      message: '确定清空所有模型与搜索调用日志吗？不会影响你的对话记录。',
      confirmText: '清空',
      cancelText: '取消',
      danger: true,
    });
    if (ok) actions.clearRequestLogs();
  }
</script>

<div class="max-w-2xl space-y-5">
  <div class="flex flex-wrap items-center justify-between gap-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <div
        class="inline-flex rounded-xl border p-0.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        {#each [{ id: 'stats', label: '统计' }, { id: 'logs', label: `日志${reqStats.filteredLogs.length > 0 ? ` (${reqStats.filteredLogs.length})` : ''}` }] as const as opt (opt.id)}
          {const active = $derived(view === opt.id)}
          <button
            type="button"
            onclick={() => (view = opt.id)}
            class="cursor-pointer rounded-lg px-3 py-1 text-xs font-medium transition"
            style="background-color: {active
              ? 'var(--accent-soft)'
              : 'transparent'}; color: {active ? 'var(--accent)' : 'var(--text-muted)'};"
          >
            {opt.label}
          </button>
        {/each}
      </div>

      <div
        class="inline-flex rounded-xl border p-0.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        {#each RANGE_OPTIONS as opt (opt.id)}
          {const active = $derived(range === opt.id)}
          <button
            type="button"
            onclick={() => (range = opt.id)}
            class="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition"
            style="background-color: {active
              ? 'var(--bg-surface)'
              : 'transparent'}; color: {active
              ? 'var(--text-primary)'
              : 'var(--text-muted)'}; box-shadow: {active
              ? '0 1px 2px rgba(0,0,0,0.08)'
              : 'none'};"
          >
            {opt.label}
          </button>
        {/each}
      </div>
    </div>

    {#if view === 'stats' && summary.byModel.length > 0}
      <button
        type="button"
        onclick={handleExportCsv}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-secondary);"
      >
        <Download class="h-3.5 w-3.5" />
        <span>导出 CSV</span>
      </button>
    {/if}

    {#if view === 'logs' && requestLogs.length > 0}
      <button
        type="button"
        onclick={() => void handleClearLogs()}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition hover:bg-red-500/10 hover:text-red-500"
        style="border-color: var(--border-strong); color: var(--text-secondary);"
      >
        <Trash class="h-3.5 w-3.5" />
        <span>清空日志</span>
      </button>
    {/if}
  </div>

  {#if view === 'logs'}
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <div
          class="inline-flex rounded-lg border p-0.5"
          style="border-color: var(--border-subtle); background-color: var(--bg-elevated);"
        >
          {#each [{ id: 'all', label: '全部状态' }, { id: 'success', label: '成功' }, { id: 'error', label: '失败' }] as const as opt (opt.id)}
            {const active = $derived(logStatusFilter === opt.id)}
            <button
              type="button"
              onclick={() => (logStatusFilter = opt.id)}
              class="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition"
              style="background-color: {active
                ? 'var(--bg-surface)'
                : 'transparent'}; color: {active ? 'var(--text-primary)' : 'var(--text-muted)'};"
            >
              {opt.label}
            </button>
          {/each}
        </div>
        <div
          class="inline-flex rounded-lg border p-0.5"
          style="border-color: var(--border-subtle); background-color: var(--bg-elevated);"
        >
          {#each [{ id: 'all', label: '全部类型' }, { id: 'model', label: '模型请求' }, { id: 'search', label: '搜索引擎' }] as const as opt (opt.id)}
            {const active = $derived(logKindFilter === opt.id)}
            <button
              type="button"
              onclick={() => (logKindFilter = opt.id)}
              class="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition"
              style="background-color: {active
                ? 'var(--bg-surface)'
                : 'transparent'}; color: {active ? 'var(--text-primary)' : 'var(--text-muted)'};"
            >
              {opt.label}
            </button>
          {/each}
        </div>
      </div>

      {#if visibleLogs.length === 0}
        <div
          class="rounded-2xl border border-dashed px-4 py-10 text-center text-xs"
          style="border-color: var(--border-subtle); color: var(--text-muted);"
        >
          暂无符合条件的调用日志。每次发起对话或联网搜索后，会自动记录成功 / 失败状态与耗时。
        </div>
      {:else}
        <div
          class="divide-y overflow-hidden rounded-2xl border"
          style="border-color: var(--border-subtle); background-color: var(--bg-surface);"
        >
          {#each visibleLogs.slice(0, 120) as log (log.id)}
            {const isOk = $derived(log.status === 'success')}
            <div class="space-y-1 px-4 py-2.5 text-xs" style="border-color: var(--border-subtle);">
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  {#if isOk}
                    <CircleCheck class="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  {:else}
                    <CircleX class="h-3.5 w-3.5 shrink-0 text-red-500" />
                  {/if}
                  {#if log.kind === 'search'}
                    <span class="inline-flex min-w-0 items-center gap-1.5 font-medium">
                      <Globe class="h-3 w-3 shrink-0 opacity-70" />
                      <span class="truncate">搜索引擎 · {log.engine || 'search'}</span>
                    </span>
                  {:else}
                    <span class="min-w-0 truncate">
                      <span class="font-medium">{log.providerName || '服务商'}</span>
                      <span class="mx-1 opacity-40">/</span>
                      <span class="font-mono text-[11px]" style="color: var(--text-secondary);">
                        {log.model}
                      </span>
                    </span>
                  {/if}
                </div>
                <div
                  class="flex shrink-0 items-center gap-2 font-mono text-[10.5px]"
                  style="color: var(--text-muted);"
                >
                  {#if log.totalTokens}
                    <span>{fmtExact(log.totalTokens)} tok</span>
                  {/if}
                  <span>{log.durationMs}ms</span>
                  <span>{fmtLogTime(log.timestamp)}</span>
                </div>
              </div>
              {#if log.errorSummary}
                <div
                  class="truncate pl-5 font-mono text-[10.5px] text-red-500/90"
                  title={log.errorSummary}
                >
                  {log.errorSummary}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}

      <p class="text-[11px] leading-relaxed" style="color: var(--text-muted);">
        日志仅保存在本机（最多保留最近 500 条），只记录状态、耗时、Token 数与脱敏后的错误摘要，不记录对话内容或 API Key。
      </p>
    </div>
  {:else}
    {#if summary.availableProviders.length > 0}
      <div class="flex flex-wrap items-center gap-2">
        <div class="min-w-[140px]">
          <Select
            size="sm"
            ariaLabel="按服务商筛选"
            value={selectedProvider}
            onChange={(val) => {
              selectedProvider = val;
              selectedModel = '';
            }}
            options={[
              { value: '', label: '全部服务商' },
              ...summary.availableProviders.map((p) => ({ value: p.key, label: p.name })),
            ]}
          />
        </div>
        <div class="min-w-[160px]">
          <Select
            size="sm"
            ariaLabel="按模型筛选"
            value={selectedModel}
            onChange={(val) => (selectedModel = val)}
            options={[
              { value: '', label: '全部模型' },
              ...summary.availableModels.map((m) => ({ value: m, label: m })),
            ]}
          />
        </div>
        {#if hasFilter}
          <button
            type="button"
            onclick={() => {
              selectedProvider = '';
              selectedModel = '';
            }}
            class="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition hover:bg-[var(--bg-hover)]"
            style="color: var(--text-muted);"
          >
            <X class="h-3 w-3" />
            <span>清除筛选</span>
          </button>
        {/if}
      </div>
    {/if}

    <section class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div
        class="rounded-2xl border p-3.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--text-muted);">
          <ChartColumn class="h-3.5 w-3.5" style="color: var(--accent);" />
          <span>总 Tokens</span>
        </div>
        <div class="mt-1.5 truncate font-mono text-lg font-semibold" style="color: var(--text-primary);">
          {fmtExact(summary.totalTokens)}
        </div>
        {#if summary.cachedTokens > 0}
          <div class="mt-0.5 font-mono text-[10px]" style="color: var(--accent);">
            缓存 {fmtExact(summary.cachedTokens)}
          </div>
        {:else}
          <div class="mt-0.5 text-[10px]" style="color: var(--text-muted);">
            {summary.conversationsCount} 个对话
          </div>
        {/if}
      </div>

      <div
        class="rounded-2xl border p-3.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--text-muted);">
          <ArrowUp class="h-3.5 w-3.5 opacity-80" />
          <span>输入 / 输出</span>
        </div>
        <div
          class="mt-1.5 truncate font-mono text-sm leading-snug font-semibold"
          style="color: var(--text-primary);"
          title="输入 {fmtExact(summary.promptTokens)} / 输出 {fmtExact(summary.completionTokens)}"
        >
          {fmtExact(summary.promptTokens)}
          <span class="mx-1 opacity-40">/</span>
          {fmtExact(summary.completionTokens)}
        </div>
        <div
          class="mt-0.5 flex items-center gap-1 text-[10px]"
          style="color: var(--text-muted);"
        >
          <ArrowDown class="h-2.5 w-2.5" />
          <span>
            输出占比{' '}
            {summary.totalTokens > 0
              ? `${Math.round((summary.completionTokens / summary.totalTokens) * 100)}%`
              : '0%'}
          </span>
        </div>
      </div>

      <div
        class="rounded-2xl border p-3.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--text-muted);">
          <MessageSquare class="h-3.5 w-3.5 opacity-80" />
          <span>AI 回复数</span>
        </div>
        <div class="mt-1.5 font-mono text-lg font-semibold" style="color: var(--text-primary);">
          {fmtExact(summary.totalReplies)}
        </div>
        <div class="mt-0.5 text-[10px]" style="color: var(--text-muted);">
          {summary.usageReplies} 条含用量
        </div>
      </div>

      <div
        class="rounded-2xl border p-3.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="flex items-center gap-1.5 text-[11px]" style="color: var(--text-muted);">
          <Zap class="h-3.5 w-3.5 opacity-80" />
          <span>平均速度</span>
        </div>
        <div class="mt-1.5 font-mono text-lg font-semibold" style="color: var(--text-primary);">
          {summary.avgTokPerSec !== null ? summary.avgTokPerSec.toFixed(1) : '—'}
        </div>
        <div class="mt-0.5 text-[10px]" style="color: var(--text-muted);">
          {summary.avgTokPerSec !== null ? 'tok/s' : '暂无速度数据'}
        </div>
      </div>
    </section>

    <section class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div
        class="rounded-2xl border p-3.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="mb-2 text-xs font-semibold" style="color: var(--text-secondary);">请求分类</div>
        <div class="space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span>模型请求</span>
            <span class="font-mono text-[11.5px]">
              <span class="text-emerald-600 dark:text-emerald-400">
                成功 {reqStats.model.success}
              </span>
              <span class="mx-1 opacity-35">/</span>
              <span class={reqStats.model.error > 0 ? 'text-red-500' : 'opacity-65'}>
                失败 {reqStats.model.error}
              </span>
              {#if reqStats.model.total > 0}
                <span class="ml-1.5 opacity-55">
                  ({fmtRate(reqStats.model.success, reqStats.model.total)})
                </span>
              {/if}
            </span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span>搜索引擎请求</span>
            <span class="font-mono text-[11.5px]">
              <span class="text-emerald-600 dark:text-emerald-400">
                成功 {reqStats.search.success}
              </span>
              <span class="mx-1 opacity-35">/</span>
              <span class={reqStats.search.error > 0 ? 'text-red-500' : 'opacity-65'}>
                失败 {reqStats.search.error}
              </span>
              {#if reqStats.search.total > 0}
                <span class="ml-1.5 opacity-55">
                  ({fmtRate(reqStats.search.success, reqStats.search.total)})
                </span>
              {/if}
            </span>
          </div>
        </div>
      </div>

      <div
        class="rounded-2xl border p-3.5"
        style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
      >
        <div class="mb-2 flex items-center justify-between">
          <span class="text-xs font-semibold" style="color: var(--text-secondary);">
            供应商请求
          </span>
          {#if reqStats.byProvider.length > 0}
            <button
              type="button"
              onclick={() => (view = 'logs')}
              class="cursor-pointer text-[10.5px] hover:underline"
              style="color: var(--accent);"
            >
              查看日志 →
            </button>
          {/if}
        </div>
        {#if reqStats.byProvider.length === 0}
          <div class="text-[11px]" style="color: var(--text-muted);">
            暂无请求记录（发起对话后自动统计）
          </div>
        {:else}
          <div class="max-h-24 space-y-1.5 overflow-y-auto pr-1 text-xs">
            {#each reqStats.byProvider as p (p.key)}
              <div class="flex items-center justify-between gap-2">
                <span class="truncate font-medium">{p.providerName}</span>
                <span class="shrink-0 font-mono text-[11px]">
                  <span class="text-emerald-600 dark:text-emerald-400">成功 {p.success}</span>
                  <span class="mx-1 opacity-35">/</span>
                  <span class={p.error > 0 ? 'text-red-500' : 'opacity-65'}>失败 {p.error}</span>
                </span>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </section>

    <section class="space-y-2">
      <h3 class="text-xs font-semibold tracking-wide" style="color: var(--text-muted);">
        每日 Token 趋势{range === '7d'
          ? '（近 7 天）'
          : range === 'today'
            ? '（今日）'
            : '（近 14 天）'}
      </h3>
      <div
        class="relative rounded-2xl border px-4 pt-5 pb-3"
        style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
      >
        {#if summary.totalTokens === 0}
          <div
            class="pointer-events-none absolute inset-x-0 top-10 text-center text-[11px]"
            style="color: var(--text-muted);"
          >
            暂无可统计的 Token 用量数据
          </div>
        {/if}
        <div class="flex h-28 items-end gap-1.5">
          {#each summary.daily as d (d.dateKey)}
            {const pct =
              $derived(d.totalTokens > 0 ? Math.max(6, Math.round((d.totalTokens / maxDaily) * 100)) : 0)}
            <div
              class="group/bar flex h-full flex-1 flex-col items-center justify-end gap-1.5"
              title="{d.dateKey}
总计：{fmtExact(d.totalTokens)} tokens
输入：{fmtExact(d.promptTokens)} · 输出：{fmtExact(d.completionTokens)}{d.cachedTokens >
              0
                ? ` · 缓存：${fmtExact(d.cachedTokens)}`
                : ''}
回复：{d.replies} 条"
            >
              <div class="relative flex w-full flex-1 items-end justify-center">
                <div
                  class="w-full max-w-[24px] rounded-t-md transition-all duration-200 group-hover/bar:opacity-100"
                  style="height: {pct > 0
                    ? `${pct}%`
                    : '3px'}; background-color: {pct > 0
                    ? 'var(--accent)'
                    : 'var(--border-subtle)'}; opacity: {pct > 0 ? 0.82 : 0.65};"
                ></div>
              </div>
              <span
                class="truncate font-mono text-[9.5px]"
                style="color: var(--text-muted);"
              >
                {d.label}
              </span>
            </div>
          {/each}
        </div>
      </div>
    </section>

    <section class="space-y-2.5">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-semibold tracking-wide" style="color: var(--text-muted);">
          按服务商与模型明细（精确值）
        </h3>
        <span class="text-[10.5px]" style="color: var(--text-muted);">点击行可联动筛选上方图表</span>
      </div>

      {#if summary.byProvider.length === 0}
        <div
          class="rounded-2xl border px-4 py-8 text-center text-xs"
          style="border-color: var(--border-subtle); color: var(--text-muted);"
        >
          当前时间范围内暂无对话记录
        </div>
      {:else}
        <div class="space-y-3">
          {#each summary.byProvider as prov (prov.key)}
            {const provSelected = $derived(selectedProvider === prov.key && !selectedModel)}
            {const provShare =
              $derived(totalAcrossAll > 0 ? Math.round((prov.totalTokens / totalAcrossAll) * 100) : 0)}
            <div
              class="overflow-hidden rounded-2xl border"
              style="border-color: {provSelected
                ? 'var(--accent)'
                : 'var(--border-subtle)'}; background-color: var(--bg-surface);"
            >
              <button
                type="button"
                onclick={() => {
                  if (provSelected) {
                    selectedProvider = '';
                    selectedModel = '';
                  } else {
                    selectedProvider = prov.key;
                    selectedModel = '';
                  }
                }}
                class="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-[var(--bg-hover)]"
                style="background-color: {provSelected
                  ? 'var(--accent-soft)'
                  : 'var(--bg-elevated)'};"
              >
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <span
                      class="truncate text-xs font-semibold"
                      style="color: var(--text-primary);"
                    >
                      {prov.providerName}
                    </span>
                    {#if totalAcrossAll > 0}
                      <span
                        class="rounded px-1.5 py-0.5 font-mono text-[10px]"
                        style="color: var(--text-muted);"
                      >
                        {provShare}%
                      </span>
                    {/if}
                  </div>
                  <div class="mt-0.5 text-[10.5px]" style="color: var(--text-muted);">
                    {prov.models.length} 个模型 · {prov.replies} 次回复（{prov.usageReplies} 条含用量）
                  </div>
                </div>
                <div class="shrink-0 text-right font-mono">
                  <div class="text-xs font-semibold" style="color: var(--text-primary);">
                    {prov.totalTokens > 0 ? `${fmtExact(prov.totalTokens)} tok` : '—'}
                  </div>
                  {#if prov.totalTokens > 0}
                    <div class="text-[10px]" style="color: var(--text-muted);">
                      ↑{fmtExact(prov.promptTokens)} · ↓{fmtExact(prov.completionTokens)}{prov.cachedTokens >
                      0
                        ? ` · 缓存 ${fmtExact(prov.cachedTokens)}`
                        : ''}
                    </div>
                  {/if}
                </div>
              </button>

              <div class="divide-y" style="border-color: var(--border-subtle);">
                {#each prov.models as row (row.key)}
                  {const rowSelected = $derived(selectedProvider === prov.key && selectedModel === row.model)}
                  {const sharePct =
                    $derived(prov.totalTokens > 0
                      ? Math.max(2, Math.round((row.totalTokens / prov.totalTokens) * 100))
                      : 0)}
                  <button
                    type="button"
                    onclick={() => {
                      if (rowSelected) {
                        selectedProvider = '';
                        selectedModel = '';
                      } else {
                        selectedProvider = prov.key;
                        selectedModel = row.model;
                      }
                    }}
                    class="block w-full cursor-pointer space-y-1.5 px-4 py-2.5 text-left transition hover:bg-[var(--bg-hover)]"
                    style="border-color: var(--border-subtle); background-color: {rowSelected
                      ? 'var(--accent-soft)'
                      : 'transparent'};"
                  >
                    <div class="flex items-center justify-between gap-3">
                      <div class="flex min-w-0 items-center gap-2.5">
                        <ModelIcon name={row.model} fallbackName={row.providerName} size={20} />
                        <div class="min-w-0">
                          <div
                            class="truncate font-mono text-xs font-medium"
                            style="color: var(--text-primary);"
                          >
                            {row.model}
                          </div>
                          <div
                            class="truncate text-[10.5px]"
                            style="color: var(--text-muted);"
                          >
                            {row.replies} 次回复（{row.usageReplies} 条含用量）{row.avgTokPerSec !==
                            null
                              ? ` · 均速 ${row.avgTokPerSec.toFixed(1)} tok/s`
                              : ''}
                          </div>
                        </div>
                      </div>
                      <div class="shrink-0 text-right font-mono">
                        <div class="text-xs font-semibold" style="color: var(--text-primary);">
                          {row.totalTokens > 0 ? fmtExact(row.totalTokens) : '—'}
                        </div>
                        {#if row.totalTokens > 0}
                          <div class="text-[10px]" style="color: var(--text-muted);">
                            ↑{fmtExact(row.promptTokens)} · ↓{fmtExact(row.completionTokens)}{row.cachedTokens >
                            0
                              ? ` · 缓存 ${fmtExact(row.cachedTokens)}`
                              : ''}
                          </div>
                        {/if}
                      </div>
                    </div>
                    {#if sharePct > 0}
                      <div
                        class="h-1 w-full overflow-hidden rounded-full"
                        style="background-color: var(--bg-elevated);"
                      >
                        <div
                          class="h-full rounded-full transition-all duration-200"
                          style="width: {sharePct}%; background-color: var(--accent); opacity: 0.78;"
                        ></div>
                      </div>
                    {/if}
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <p class="text-[11px] leading-relaxed" style="color: var(--text-muted);">
      所有用量与调用日志仅保存在本机，不会上传任何数据；Token 明细基于对话记录统计，成功率与失败记录基于每次真实请求自动记录（最多保留最近 500 条）。
    </p>
  {/if}
</div>
