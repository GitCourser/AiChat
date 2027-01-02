<script lang="ts">
  import { onMount } from 'svelte';
  import {
    CircleCheck,
    Download,
    FolderOpen,
    RotateCcw,
    Trash,
    Upload,
    Volume2,
  } from '@lucide/svelte';
  import { Toggle } from 'flowbite-svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { LANGUAGE_OPTIONS, useI18n } from '../../i18n';
  import { exportFullBackup, parseBackupFile } from '../../export';
  import { getTotalImageStorageBytes } from '../../imageStore';
  import { playCompletionSound, SOUND_OPTIONS } from '../../sound';
  import { TRANSLATE_SOURCE_OPTIONS, TRANSLATE_TARGET_OPTIONS } from '../../translate';
  import { isTauriRuntime } from '../../api';
  import Select from '../Select.svelte';
  import ToggleRow from './ToggleRow.svelte';
  import { confirmDialog } from '../ConfirmDialog.svelte';
  import type { LanguageMode } from '../../../types';

  let { t } = $derived(useI18n());
  let settings = $derived(chat.settings);
  let conversations = $derived(chat.conversations);
  let providers = $derived(chat.providers);

  let fileInputEl = $state<HTMLInputElement | null>(null);
  let notice = $state<{ type: 'ok' | 'err'; text: string } | null>(null);
  let exportIncludeKeys = $state(false);
  let mediaBytes = $state(0);

  onMount(() => {
    void getTotalImageStorageBytes().then((v) => (mediaBytes = v));
  });

  $effect(() => {
    void conversations.length;
    void getTotalImageStorageBytes().then((v) => (mediaBytes = v));
  });

  let stats = $derived.by(() => {
    const messageCount = conversations.reduce((sum, c) => sum + c.messages.length, 0);
    const enabledProviders = providers.filter((p) => p.enabled).length;
    let totalBytes = mediaBytes;
    try {
      totalBytes += new Blob([
        window.localStorage.getItem('aichat-storage-v1') || '',
      ]).size;
    } catch {
      // ignore
    }
    const sizeText =
      totalBytes > 1024 * 1024
        ? `${(totalBytes / 1024 / 1024).toFixed(2)} MB`
        : `${Math.max(1, Math.round(totalBytes / 1024))} KB`;
    return {
      conversations: conversations.length,
      messages: messageCount,
      enabledProviders,
      sizeText,
    };
  });

  async function handleImport(file: File) {
    try {
      const raw = await file.text();
      const backup = parseBackupFile(raw);
      const hasBackupKeys = backup.providers.some((p) => p.apiKey && p.apiKey.trim());
      const ok = await confirmDialog({
        title: '确认导入备份',
        message: `内含 ${backup.conversations.length} 个对话、${backup.providers.length} 个服务商、${backup.assistants.length} 个助手。\n当前进行的回复将被中止，现有对话列表会被备份内容替换。${
          !hasBackupKeys ? '\n（此备份不含 API Key，将自动保留你当前已保存的密钥）' : ''
        }`,
        confirmText: '确认导入',
        danger: true,
      });
      if (!ok) return;
      actions.restoreBackup(backup, { keepExistingKeys: true });
      notice = { type: 'ok', text: `已恢复 ${backup.conversations.length} 个对话与配置！` };
    } catch (err) {
      notice = { type: 'err', text: err instanceof Error ? err.message : String(err) };
    }
  }

  async function handleExport() {
    if (exportIncludeKeys) {
      const ok = await confirmDialog({
        title: '导出含明文 API Key 的备份',
        message: '导出的 JSON 备份将包含明文 API Key，请勿发送给他人或上传到网盘。确定继续？',
        confirmText: '继续导出',
        danger: true,
      });
      if (!ok) return;
    }
    const res = await exportFullBackup(actions.buildBackup(), {
      includeApiKeys: exportIncludeKeys,
      pickLocation: true,
    });
    if (!res.saved) return;
    const where =
      res.method === 'picker' ? '你选择的位置' : '系统默认「下载 (Downloads)」文件夹';
    notice = {
      type: 'ok',
      text: exportIncludeKeys
        ? `已导出「${res.filename}」到${where}（含 API Key，请妥善保管）。`
        : `已导出「${res.filename}」到${where}（已自动剥离 API Key 与代理密码）。`,
    };
  }

  async function handleOpenDataDir() {
    if (!isTauriRuntime()) {
      notice = {
        type: 'ok',
        text: '请在桌面客户端中使用此按钮打开本地数据目录。',
      };
      return;
    }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const dir = await invoke<string>('open_data_dir');
      notice = { type: 'ok', text: `已打开本地数据目录：${dir}` };
    } catch (err) {
      notice = {
        type: 'err',
        text: `打开数据目录失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  async function handleResetDefaults() {
    const ok = await confirmDialog({
      title: t.resetDefaults,
      message: t.confirmResetDefaults,
      confirmText: t.resetDefaults,
      cancelText: t.cancel,
      danger: true,
    });
    if (ok) {
      actions.resetSettingsKeepData();
      notice = { type: 'ok', text: t.resetDefaults };
    }
  }

  async function handleClearAll() {
    const ok = await confirmDialog({
      title: t.clearAllChats,
      message: t.confirmClearAll,
      confirmText: t.clearAllChats,
      cancelText: t.cancel,
      danger: true,
    });
    if (ok) {
      actions.clearAllConversations();
      notice = { type: 'ok', text: t.clearAllChats };
    }
  }
</script>

<div class="max-w-2xl space-y-5">
  <section class="space-y-3">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.secChatBehavior}
    </h3>

    <div class="grid gap-3 sm:grid-cols-2">
      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          {t.language}
        </span>
        <Select
          ariaLabel={t.language}
          value={settings.language ?? 'zh-CN'}
          onChange={(language) => actions.updateSettings({ language: language as LanguageMode })}
          options={LANGUAGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>

      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          {t.maxContext}
        </span>
        <input
          type="number"
          min={0}
          max={200}
          value={settings.maxContextMessages}
          oninput={(e) =>
            actions.updateSettings({
              maxContextMessages: Math.max(0, Number(e.currentTarget.value) || 0),
            })}
          class="w-full rounded-xl border px-3 py-2 text-xs outline-none"
          style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
        />
      </div>
    </div>

    <ToggleRow
      title={t.autoTitle}
      description={t.autoTitleDesc}
      checked={settings.autoTitle}
      onChange={(autoTitle) => actions.updateSettings({ autoTitle })}
    />
  </section>

  <section class="space-y-3 border-t pt-4" style="border-color: var(--border-subtle);">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
        消息翻译
      </h3>
      {#if (settings.translateFrom ?? 'en') !== 'auto'}
        <button
          type="button"
          onclick={() =>
            actions.updateSettings({
              translateFrom: settings.translateTo ?? 'zh-CN',
              translateTo: settings.translateFrom ?? 'en',
            })}
          class="cursor-pointer rounded-lg border px-2 py-0.5 text-[11px] transition hover:bg-[var(--bg-hover)]"
          style="border-color: var(--border-subtle); color: var(--text-secondary);"
          title="互换源语言与目标语言"
        >
          ⇄ 互换方向
        </button>
      {/if}
    </div>

    <div class="grid gap-3 sm:grid-cols-2">
      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          源语言（默认英文）
        </span>
        <Select
          ariaLabel="翻译源语言"
          value={settings.translateFrom ?? 'en'}
          onChange={(translateFrom) => actions.updateSettings({ translateFrom })}
          options={TRANSLATE_SOURCE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>
      <div>
        <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
          目标语言（默认中文）
        </span>
        <Select
          ariaLabel="翻译目标语言"
          value={settings.translateTo ?? 'zh-CN'}
          onChange={(translateTo) => actions.updateSettings({ translateTo })}
          options={TRANSLATE_TARGET_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>
    </div>
    <div class="text-[11px]" style="color: var(--text-muted);">
      悬停在任意「你发送的」或「AI 回复的」消息下方点击翻译图标即可就地翻译，使用当前模型并自动经过本地隐私脱敏。
    </div>
  </section>

  <section class="space-y-3 border-t pt-4" style="border-color: var(--border-subtle);">
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
        完成提示音
      </h3>
      <button
        type="button"
        onclick={() => playCompletionSound(settings.soundStyle ?? 'dew', settings.soundVolume ?? 0.35)}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-primary);"
      >
        <Volume2 class="h-3.5 w-3.5" style="color: var(--accent);" />
        <span>试听</span>
      </button>
    </div>

    <ToggleRow
      title="回复完成时播放轻柔提示音"
      description="依据 AiChat 风格纯本地合成，无需下载音频，轻盈不打扰"
      checked={settings.soundEnabled ?? true}
      onChange={(soundEnabled) => actions.updateSettings({ soundEnabled })}
    />

    <div
      class="space-y-3 rounded-2xl border p-3.5 transition"
      style="border-color: var(--border-subtle); opacity: {(settings.soundEnabled ?? true)
        ? 1
        : 0.55};"
    >
      <div>
        <div class="mb-2 text-xs" style="color: var(--text-secondary);">
          音色风格（点击即可试听）
        </div>
        <div class="grid gap-1.5 sm:grid-cols-2">
          {#each SOUND_OPTIONS as opt (opt.value)}
            {const active = $derived((settings.soundStyle ?? 'dew') === opt.value)}
            <button
              type="button"
              onclick={() => {
                actions.updateSettings({ soundStyle: opt.value });
                playCompletionSound(opt.value, settings.soundVolume ?? 0.35);
              }}
              class="flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition hover:bg-[var(--bg-hover)]"
              style="border-color: {active
                ? 'var(--accent)'
                : 'var(--border-subtle)'}; background-color: {active
                ? 'var(--accent-soft)'
                : 'var(--bg-app)'};"
            >
              <div class="min-w-0">
                <div
                  class="text-xs font-medium"
                  style="color: {active ? 'var(--accent)' : 'var(--text-primary)'};"
                >
                  {opt.label}
                </div>
                <div class="truncate text-[10px]" style="color: var(--text-muted);">
                  {opt.desc}
                </div>
              </div>
              <Volume2
                class="h-3.5 w-3.5 shrink-0"
                style="color: {active
                  ? 'var(--accent)'
                  : 'var(--text-muted)'}; opacity: {active ? 1 : 0.55};"
              />
            </button>
          {/each}
        </div>
      </div>

      <div class="pt-1">
        <div class="mb-1 flex items-center justify-between text-xs">
          <span style="color: var(--text-secondary);">音量</span>
          <span class="font-mono text-[11px]" style="color: var(--text-muted);">
            {Math.round((settings.soundVolume ?? 0.35) * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={0.05}
          max={1}
          step={0.05}
          disabled={!(settings.soundEnabled ?? true)}
          value={settings.soundVolume ?? 0.35}
          oninput={(e) => actions.updateSettings({ soundVolume: Number(e.currentTarget.value) })}
          class="w-full accent-[var(--accent)]"
        />
      </div>

      <ToggleRow
        title="仅在窗口不在前台时响铃"
        description="切换到其他标签页或软件时才提醒，当前正在聊天时保持安静"
        checked={Boolean(settings.soundOnlyInBackground)}
        onChange={(soundOnlyInBackground) => actions.updateSettings({ soundOnlyInBackground })}
      />
    </div>
  </section>

  <section class="space-y-3 border-t pt-4" style="border-color: var(--border-subtle);">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.secDataBackup}
    </h3>

    <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {#each [{ label: t.statChats, value: stats.conversations }, { label: t.statMessages, value: stats.messages }, { label: t.statProviders, value: stats.enabledProviders }, { label: t.statStorage, value: stats.sizeText }] as item (item.label)}
        <div
          class="rounded-xl border px-3 py-2.5 text-center"
          style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
        >
          <div class="text-sm font-semibold">{item.value}</div>
          <div class="mt-0.5 text-[10px]" style="color: var(--text-muted);">{item.label}</div>
        </div>
      {/each}
    </div>

    {#if notice}
      <div
        class="flex items-center gap-2 rounded-xl px-3 py-2 text-xs {notice.type === 'ok'
          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
          : 'bg-red-500/10 text-red-600 dark:text-red-300'}"
      >
        <CircleCheck class="h-4 w-4 shrink-0" />
        <span>{notice.text}</span>
      </div>
    {/if}

    <label
      class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs"
      style="border-color: var(--border-subtle);"
    >
      <span>导出备份时包含 API Key（默认关闭以防密钥泄露）</span>
      <Toggle
        checked={exportIncludeKeys}
        class="[&>span]:me-0"
        onchange={(e) => (exportIncludeKeys = e.currentTarget.checked)}
      />
    </label>

    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        onclick={() => void handleExport()}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong);"
      >
        <Download class="h-3.5 w-3.5" />
        <span>{t.exportAll}</span>
      </button>

      <input
        bind:this={fileInputEl}
        type="file"
        accept="application/json"
        class="hidden"
        onchange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void handleImport(file);
          e.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        onclick={() => fileInputEl?.click()}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong);"
      >
        <Upload class="h-3.5 w-3.5" />
        <span>{t.importBackup}</span>
      </button>

      <button
        type="button"
        onclick={() => void handleOpenDataDir()}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong);"
        title="打开 AiChat 在本机保存配置与加密密钥的数据目录"
      >
        <FolderOpen class="h-3.5 w-3.5" />
        <span>打开数据目录</span>
      </button>

      <button
        type="button"
        onclick={() => void handleResetDefaults()}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-secondary);"
      >
        <RotateCcw class="h-3.5 w-3.5" />
        <span>{t.resetDefaults}</span>
      </button>

      <button
        type="button"
        onclick={() => void handleClearAll()}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-red-500/30 px-3.5 py-2 text-xs font-medium text-red-500 transition hover:bg-red-500/10"
      >
        <Trash class="h-3.5 w-3.5" />
        <span>{t.clearAllChats}</span>
      </button>
    </div>

    <p class="text-[11px] leading-relaxed" style="color: var(--text-muted);">
      {t.localOnlyNote} 「{t.resetDefaults}」不会清除你已添加的服务商、模型、API Key 或历史对话。
    </p>
  </section>
</div>
