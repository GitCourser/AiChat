<script lang="ts">
  import { RotateCcw, X } from '@lucide/svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import {
    DEFAULT_SHORTCUTS,
    eventToShortcut,
    formatShortcut,
    mergeShortcutSettings,
  } from '../../shortcuts';
  import { useI18n } from '../../i18n';
  import Select from '../Select.svelte';
  import type { SendShortcut } from '../../../types';

  type BindableShortcutKey =
    | 'newChat'
    | 'searchChats'
    | 'searchInChat'
    | 'toggleSidebar'
    | 'openSettings';

  let { t } = $derived(useI18n());
  let settings = $derived(chat.settings);
  let shortcuts = $derived(mergeShortcutSettings(settings.shortcuts));

  let recordingKey = $state<BindableShortcutKey | null>(null);
  let conflictMsg = $state<string | null>(null);

  let items = $derived([
    { key: 'newChat' as const, label: t.newChat, desc: '快速开启一段新对话（桌面端常用）' },
    { key: 'searchChats' as const, label: '搜索所有对话', desc: '聚焦左侧对话搜索框' },
    { key: 'searchInChat' as const, label: '搜索当前对话', desc: '在当前消息中查找关键词' },
    { key: 'toggleSidebar' as const, label: '切换侧边栏', desc: '展开或收起左侧对话列表' },
    { key: 'openSettings' as const, label: t.settingsTitle, desc: '打开设置窗口' },
  ]);

  $effect(() => {
    if (!recordingKey) return;
    const key = recordingKey;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        recordingKey = null;
        conflictMsg = null;
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        actions.updateSettings({
          shortcuts: {
            ...shortcuts,
            bindings: { ...shortcuts.bindings, [key]: '' },
          },
        });
        recordingKey = null;
        conflictMsg = null;
        return;
      }
      const combo = eventToShortcut(e);
      if (!combo) return;

      const conflict = items.find(
        (it) => it.key !== key && shortcuts.bindings[it.key] === combo,
      );
      if (conflict) {
        conflictMsg = `快捷键 ${formatShortcut(combo)} 已被「${conflict.label}」占用`;
        return;
      }

      actions.updateSettings({
        shortcuts: {
          ...shortcuts,
          bindings: { ...shortcuts.bindings, [key]: combo },
        },
      });
      recordingKey = null;
      conflictMsg = null;
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  function handleResetDefaults() {
    recordingKey = null;
    conflictMsg = null;
    actions.updateSettings({
      sendShortcut: 'enter',
      shortcuts: {
        enabled: DEFAULT_SHORTCUTS.enabled,
        bindings: { ...DEFAULT_SHORTCUTS.bindings },
      },
    });
  }
</script>

<div class="max-w-2xl space-y-5">
  <section
    class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3.5"
    style="background-color: var(--bg-elevated); border-color: var(--border-subtle);"
  >
    <div class="min-w-0 flex-1">
      <div class="text-sm font-medium" style="color: var(--text-primary);">
        启用全局快捷键
      </div>
      <div class="mt-0.5 text-[11px]" style="color: var(--text-muted);">
        关闭后禁用下方所有全局快捷键（保留基础输入框发送与 Esc 关闭弹窗）
      </div>
    </div>
    <div class="flex shrink-0 items-center gap-2.5">
      <button
        type="button"
        onclick={handleResetDefaults}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-secondary);"
      >
        <RotateCcw class="h-3.5 w-3.5" />
        <span>恢复默认</span>
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={shortcuts.enabled}
        aria-label="启用全局快捷键"
        onclick={() => {
          recordingKey = null;
          conflictMsg = null;
          actions.updateSettings({
            shortcuts: { ...shortcuts, enabled: !shortcuts.enabled },
          });
        }}
        class="relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors"
        style="background-color: {shortcuts.enabled
          ? 'var(--accent)'
          : 'var(--border-strong)'};"
      >
        <span
          class="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform {shortcuts.enabled
            ? 'translate-x-5'
            : 'translate-x-0'}"
        ></span>
      </button>
    </div>
  </section>

  <section class="space-y-2.5">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      {t.sendShortcut}
    </h3>
    <div class="rounded-2xl border p-4" style="border-color: var(--border-subtle);">
      <Select
        ariaLabel={t.sendShortcut}
        value={settings.sendShortcut}
        onChange={(sendShortcut) =>
          actions.updateSettings({ sendShortcut: sendShortcut as SendShortcut })}
        options={[
          { value: 'enter', label: t.shortcutEnterOption },
          { value: 'ctrl-enter', label: t.shortcutCtrlEnterOption },
        ]}
      />
    </div>
  </section>

  <section
    class="space-y-2.5 transition-opacity {shortcuts.enabled ? '' : 'pointer-events-none opacity-45'}"
  >
    <div class="flex items-center justify-between">
      <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
        自定义快捷键
      </h3>
      <span class="text-[11px]" style="color: var(--text-muted);">点击按键修改，按 Esc 取消</span>
    </div>

    {#if conflictMsg}
      <div
        class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-600 dark:text-amber-300"
      >
        {conflictMsg}
      </div>
    {/if}

    <div class="divide-y rounded-2xl border" style="border-color: var(--border-subtle);">
      {#each items as item (item.key)}
        {const isRecording = $derived(recordingKey === item.key)}
        {const binding = $derived(shortcuts.bindings[item.key])}
        <div
          class="flex items-center justify-between gap-3 px-4 py-3"
          style="border-color: var(--border-subtle);"
        >
          <div class="min-w-0">
            <div class="text-xs font-medium" style="color: var(--text-primary);">
              {item.label}
            </div>
            <div class="mt-0.5 text-[11px]" style="color: var(--text-muted);">{item.desc}</div>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onclick={() => {
                conflictMsg = null;
                recordingKey = isRecording ? null : item.key;
              }}
              class="min-w-[96px] cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] transition"
              style="background-color: {isRecording
                ? 'var(--accent-soft)'
                : 'var(--bg-elevated)'}; border-color: {isRecording
                ? 'var(--accent)'
                : 'var(--border-strong)'}; color: {isRecording
                ? 'var(--accent)'
                : binding
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)'};"
            >
              {isRecording ? '请按键...' : formatShortcut(binding)}
            </button>
            {#if binding && !isRecording}
              <button
                type="button"
                onclick={() =>
                  actions.updateSettings({
                    shortcuts: {
                      ...shortcuts,
                      bindings: { ...shortcuts.bindings, [item.key]: '' },
                    },
                  })}
                title="清除此快捷键"
                aria-label="清除{item.label}快捷键"
                class="cursor-pointer rounded-md p-1 transition hover:bg-[var(--bg-hover)]"
                style="color: var(--text-muted);"
              >
                <X class="h-3.5 w-3.5" />
              </button>
            {/if}
          </div>
        </div>
      {/each}

      <div
        class="flex items-center justify-between gap-3 px-4 py-3"
        style="border-color: var(--border-subtle);"
      >
        <div class="min-w-0">
          <div class="text-xs font-medium" style="color: var(--text-primary);">
            双击 Esc 停止生成
          </div>
          <div class="mt-0.5 text-[11px]" style="color: var(--text-muted);">
            连续按两次 Esc 停止当前输出（防误触）
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={shortcuts.bindings.doubleEscStop}
          aria-label="双击 Esc 停止生成"
          onclick={() =>
            actions.updateSettings({
              shortcuts: {
                ...shortcuts,
                bindings: {
                  ...shortcuts.bindings,
                  doubleEscStop: !shortcuts.bindings.doubleEscStop,
                },
              },
            })}
          class="relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors"
          style="background-color: {shortcuts.bindings.doubleEscStop
            ? 'var(--accent)'
            : 'var(--border-strong)'};"
        >
          <span
            class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform {shortcuts
              .bindings.doubleEscStop
              ? 'translate-x-4'
              : 'translate-x-0'}"
          ></span>
        </button>
      </div>
    </div>
  </section>
</div>
