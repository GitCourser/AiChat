<script lang="ts">
  import { onMount } from 'svelte';
  import { AppWindow, MessageSquarePlus, Power, Settings, ShieldCheck } from '@lucide/svelte';
  import { ACCENT_PALETTES, APP_VERSION } from '../defaults';
  import { resolveLanguage } from '../i18n';
  import type { AccentColor, LanguageMode, ResolvedLanguage, ThemeMode } from '../../types';

  interface TrayPrefs {
    theme: ThemeMode;
    accentColor: AccentColor;
    language: LanguageMode;
    privacyEnabled: boolean;
  }

  const STORAGE_KEY = 'aichat-storage-v1';

  function readTrayPrefs(): TrayPrefs {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return {
          theme: 'system',
          accentColor: 'jade',
          language: 'system',
          privacyEnabled: true,
        };
      }
      const parsed = JSON.parse(raw) as {
        state?: {
          settings?: {
            theme?: ThemeMode;
            accentColor?: AccentColor;
            language?: LanguageMode;
            privacy?: { enabled?: boolean };
          };
        };
      };
      const s = parsed?.state?.settings;
      return {
        theme: s?.theme ?? 'system',
        accentColor: s?.accentColor ?? 'jade',
        language: s?.language ?? 'system',
        privacyEnabled: s?.privacy?.enabled ?? true,
      };
    } catch {
      return {
        theme: 'system',
        accentColor: 'jade',
        language: 'system',
        privacyEnabled: true,
      };
    }
  }

  const LABELS: Record<
    ResolvedLanguage,
    {
      show: string;
      newChat: string;
      settings: string;
      quit: string;
      shieldOn: string;
      shieldOff: string;
    }
  > = {
    'zh-CN': {
      show: '显示 AiChat',
      newChat: '新建对话',
      settings: '设置',
      quit: '退出 AiChat',
      shieldOn: '隐私脱敏已开启',
      shieldOff: '隐私脱敏已关闭',
    },
    'zh-TW': {
      show: '顯示 AiChat',
      newChat: '新增對話',
      settings: '設定',
      quit: '結束 AiChat',
      shieldOn: '隱私脫敏已開啟',
      shieldOff: '隱私脫敏已關閉',
    },
    en: {
      show: 'Show AiChat',
      newChat: 'New Chat',
      settings: 'Settings',
      quit: 'Quit AiChat',
      shieldOn: 'Redaction ON',
      shieldOff: 'Redaction OFF',
    },
    ja: {
      show: 'AiChat を表示',
      newChat: '新規チャット',
      settings: '設定',
      quit: 'AiChat を終了',
      shieldOn: '脱敏オン',
      shieldOff: '脱敏オフ',
    },
    ko: {
      show: 'AiChat 열기',
      newChat: '새 대화',
      settings: '설정',
      quit: 'AiChat 종료',
      shieldOn: '마스킹 켜짐',
      shieldOff: '마스킹 꺼짐',
    },
  };

  let prefs = $state<TrayPrefs>(readTrayPrefs());
  let systemDark = $state(
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  );

  let effectiveDark = $derived(
    prefs.theme === 'system' ? systemDark : prefs.theme === 'dark',
  );
  let lang = $derived(resolveLanguage(prefs.language));
  let text = $derived(LABELS[lang] ?? LABELS['zh-CN']);

  $effect(() => {
    document.documentElement.classList.toggle('dark', effectiveDark);
    const palette = ACCENT_PALETTES[prefs.accentColor] ?? ACCENT_PALETTES.jade;
    const tone = effectiveDark ? palette.dark : palette.light;
    document.documentElement.style.setProperty('--accent', tone.accent);
    document.documentElement.style.setProperty('--accent-hover', tone.hover);
    document.documentElement.style.setProperty('--accent-soft', tone.soft);
  });

  onMount(() => {
    document.documentElement.classList.add('tray-menu-root');
    const sync = () => {
      prefs = readTrayPrefs();
    };
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMq = (e: MediaQueryListEvent) => {
      systemDark = e.matches;
    };

    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    mq.addEventListener('change', onMq);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void import('@tauri-apps/api/core').then(({ invoke }) => invoke('tray_hide_menu'));
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      document.documentElement.classList.remove('tray-menu-root');
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener('keydown', onKey);
      mq.removeEventListener('change', onMq);
    };
  });

  function runCmd(cmd: string) {
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke(cmd));
  }
</script>

<div class="flex h-screen w-screen items-center justify-center bg-transparent p-2 select-none">
  <div
    class="flex w-full flex-col overflow-hidden rounded-2xl border p-1.5 shadow-lg backdrop-blur-xl"
    style="background-color: {effectiveDark
      ? 'rgba(25, 25, 29, 0.96)'
      : 'rgba(255, 255, 255, 0.97)'}; border-color: var(--border-strong); color: var(--text-primary);"
  >
    <div
      class="mb-1 flex items-center justify-between gap-2 border-b px-2.5 pt-1.5 pb-2"
      style="border-color: var(--border-subtle);"
    >
      <div class="flex min-w-0 items-center gap-2">
        <img
          src="aichat-logo.png"
          alt="AiChat"
          class="h-5 w-5 shrink-0 rounded-[5px] object-cover"
        />
        <span class="truncate text-xs font-semibold tracking-tight">AiChat</span>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <span
          title={prefs.privacyEnabled ? text.shieldOn : text.shieldOff}
          class="inline-flex h-4 w-4 items-center justify-center rounded-full"
          style="color: {prefs.privacyEnabled ? 'var(--accent)' : 'var(--text-muted)'};"
        >
          <ShieldCheck class="h-3.5 w-3.5" />
        </span>
        <span
          class="rounded-md px-1.5 py-0.5 font-mono text-[9px] leading-none"
          style="background-color: var(--bg-elevated); color: var(--text-muted);"
        >
          v{APP_VERSION}
        </span>
      </div>
    </div>

    <div class="space-y-0.5">
      <button
        type="button"
        onclick={() => runCmd('tray_show_main')}
        class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-primary);"
      >
        <AppWindow class="h-3.5 w-3.5 shrink-0" style="color: var(--accent);" />
        <span class="truncate">{text.show}</span>
      </button>

      <button
        type="button"
        onclick={() => runCmd('tray_new_chat')}
        class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-primary);"
      >
        <MessageSquarePlus class="h-3.5 w-3.5 shrink-0" style="color: var(--text-secondary);" />
        <span class="truncate">{text.newChat}</span>
      </button>

      <button
        type="button"
        onclick={() => runCmd('tray_open_settings')}
        class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-[var(--bg-hover)]"
        style="color: var(--text-primary);"
      >
        <Settings class="h-3.5 w-3.5 shrink-0" style="color: var(--text-secondary);" />
        <span class="truncate">{text.settings}</span>
      </button>
    </div>

    <div class="my-1 border-t" style="border-color: var(--border-subtle);"></div>
    <button
      type="button"
      onclick={() => runCmd('tray_quit')}
      class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-red-500/12 hover:text-red-500"
      style="color: var(--text-secondary);"
    >
      <Power class="h-3.5 w-3.5 shrink-0" />
      <span class="truncate">{text.quit}</span>
    </button>
  </div>
</div>
