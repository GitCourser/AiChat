<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Eye, EyeOff, LoaderCircle, RefreshCw, Search } from '@lucide/svelte';
  import { Toggle } from 'flowbite-svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { DEFAULT_SETTINGS } from '../../defaults';
  import {
    fetchLocalProxyStatus,
    testProxyConnection,
    type LocalProxyStatus,
  } from '../../api';
  import { performWebSearch, WEB_SEARCH_ENGINES } from '../../webSearch';
  import { useI18n } from '../../i18n';
  import Select from '../Select.svelte';
  import type {
    CustomSearchAuthHeader,
    ProxyMode,
    WebSearchEngine,
    WebSearchSettings,
  } from '../../../types';

  type ProxyProtocol = 'http' | 'https' | 'socks5';

  interface ProxyFields {
    protocol: ProxyProtocol;
    host: string;
    port: string;
    username: string;
    password: string;
  }

  function safeDecode(v: string): string {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  }

  function parseProxyUrl(raw: string): ProxyFields {
    const trimmed = (raw || '').trim();
    if (!trimmed) {
      return { protocol: 'http', host: '', port: '', username: '', password: '' };
    }
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
    const candidate = hasScheme ? trimmed : `http://${trimmed}`;
    try {
      const u = new URL(candidate);
      const scheme = u.protocol.replace(/:$/, '').toLowerCase();
      const protocol: ProxyProtocol =
        scheme === 'https'
          ? 'https'
          : scheme === 'socks5' || scheme === 'socks5h'
            ? 'socks5'
            : 'http';
      const host = u.hostname.replace(/^\[|\]$/g, '');
      return {
        protocol,
        host,
        port: u.port || '',
        username: safeDecode(u.username),
        password: safeDecode(u.password),
      };
    } catch {
      return { protocol: 'http', host: trimmed, port: '', username: '', password: '' };
    }
  }

  function buildProxyUrl(fields: ProxyFields): string {
    const rawHost = fields.host.trim().replace(/^\[|\]$/g, '');
    if (!rawHost) return '';
    const host = rawHost.includes(':') ? `[${rawHost}]` : rawHost;
    const port = fields.port.trim().replace(/\D/g, '');
    const portPart = port ? `:${port}` : '';
    let authPart = '';
    if (fields.username || fields.password) {
      const user = encodeURIComponent(fields.username);
      const pass = fields.password ? `:${encodeURIComponent(fields.password)}` : '';
      authPart = `${user}${pass}@`;
    }
    return `${fields.protocol}://${authPart}${host}${portPart}`;
  }

  function maskProxyUrlCredentials(raw: string): string {
    const f = parseProxyUrl(raw);
    if (!f.host) return raw;
    const host = f.host.includes(':') ? `[${f.host}]` : f.host;
    const portPart = f.port ? `:${f.port}` : '';
    const authPart = f.username
      ? `${f.username}${f.password ? ':••••••' : ''}@`
      : f.password
        ? ':••••••@'
        : '';
    return `${f.protocol}://${authPart}${host}${portPart}`;
  }

  let { t } = $derived(useI18n());
  let settings = $derived(chat.settings);
  let vaultActive = $derived(chat.vaultActive);

  let proxyStatus = $state<LocalProxyStatus | null>(null);
  let testingProxy = $state(false);
  let proxyTestMsg = $state<{ type: 'ok' | 'err'; text: string } | null>(null);
  let testingSearch = $state(false);
  let searchTestMsg = $state<{ type: 'ok' | 'err'; text: string } | null>(null);
  let showTavilyKey = $state(false);
  let showProxyPwd = $state(false);

  let webSearch = $derived({
    ...(DEFAULT_SETTINGS.webSearch ?? {
      enabled: false,
      engine: 'bing' as WebSearchEngine,
      maxResults: 6,
      customUrl: '',
      customApiKey: '',
      customAuthHeader: 'bearer' as CustomSearchAuthHeader,
    }),
    ...(settings.webSearch ?? {}),
  });

  let proxyFields = $state<ProxyFields>(untrack(() => parseProxyUrl(settings.proxyUrl ?? '')));
  let lastBuilt = '';
  $effect(() => {
    const incoming = settings.proxyUrl ?? '';
    if (incoming !== lastBuilt) {
      lastBuilt = incoming;
      proxyFields = parseProxyUrl(incoming);
    }
  });

  function updateWebSearch(patch: Partial<WebSearchSettings>) {
    actions.updateSettings({ webSearch: { ...webSearch, ...patch } });
  }

  function updateProxyField<K extends keyof ProxyFields>(key: K, value: ProxyFields[K]) {
    const next = { ...proxyFields, [key]: value };
    const built = buildProxyUrl(next);
    lastBuilt = built;
    proxyFields = next;
    actions.updateSettings({ proxyUrl: built });
  }

  async function refreshSystemProxy(force = false) {
    const status = await fetchLocalProxyStatus(force);
    proxyStatus = status;
  }

  onMount(() => {
    void refreshSystemProxy(false);
  });

  async function handleTestProxy() {
    testingProxy = true;
    proxyTestMsg = null;
    const res = await testProxyConnection({
      mode: settings.proxyMode ?? 'none',
      url: settings.proxyUrl ?? '',
      bypass: settings.proxyBypass ?? 'localhost,127.0.0.1,::1',
    });
    testingProxy = false;
    if (res.ok) {
      const via = res.effectiveProxy
        ? `经由 ${maskProxyUrlCredentials(res.effectiveProxy)}`
        : '直连';
      proxyTestMsg = {
        type: 'ok',
        text: `连接成功（${via}，HTTP ${res.status}，耗时 ${res.latencyMs}ms）`,
      };
    } else {
      proxyTestMsg = {
        type: 'err',
        text: `测试失败：${res.error || '无法连接'}`,
      };
    }
  }

  async function handleTestSearch() {
    testingSearch = true;
    searchTestMsg = null;
    const meta = await performWebSearch(
      'OpenAI latest news',
      webSearch,
      {
        proxy: {
          mode: settings.proxyMode ?? 'none',
          url: settings.proxyUrl ?? '',
          bypass: settings.proxyBypass ?? 'localhost,127.0.0.1,::1',
        },
      },
      settings.privacy,
    );
    testingSearch = false;
    if (meta.results.length > 0) {
      searchTestMsg = {
        type: 'ok',
        text: `搜索正常（${meta.engine}，耗时 ${(meta.durationMs / 1000).toFixed(1)}s，获取 ${meta.results.length} 条结果）`,
      };
    } else {
      searchTestMsg = {
        type: 'err',
        text: meta.error || '未获取到搜索结果',
      };
    }
  }
</script>

<div class="max-w-2xl space-y-5">
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
          {t.secProxy}
        </h3>
        <button
          type="button"
          onclick={() => void handleTestProxy()}
          disabled={testingProxy}
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
          style="border-color: var(--border-strong);"
        >
          {#if testingProxy}
            <LoaderCircle class="h-3.5 w-3.5 animate-spin" />
          {:else}
            <RefreshCw class="h-3.5 w-3.5" />
          {/if}
          <span>{t.testConnectivity}</span>
        </button>
      </div>

      <div class="space-y-3 rounded-2xl border p-4" style="border-color: var(--border-subtle);">
        <div>
          <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
            {t.proxyMode}
          </span>
          <Select
            ariaLabel={t.proxyMode}
            value={settings.proxyMode ?? 'none'}
            onChange={(proxyMode) => {
              actions.updateSettings({ proxyMode: proxyMode as ProxyMode });
              proxyTestMsg = null;
            }}
            options={[
              { value: 'none', label: t.proxyNone },
              { value: 'system', label: t.proxySystem },
              { value: 'custom', label: t.proxyCustom },
            ]}
          />
        </div>

        {#if (settings.proxyMode ?? 'none') === 'system'}
          <div
            class="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]"
            style="background-color: var(--bg-elevated); color: var(--text-secondary);"
          >
            <span class="truncate">
              {proxyStatus?.systemProxy
                ? `已检测到系统代理：${proxyStatus.systemProxy}（${
                    proxyStatus.source === 'windows-registry' ? 'Windows 系统设置' : '环境变量'
                  }）`
                : '未检测到启用的系统代理，将直连请求'}
            </span>
            <button
              type="button"
              onclick={() => void refreshSystemProxy(true)}
              class="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
              style="color: var(--accent);"
            >
              {t.redetect}
            </button>
          </div>
        {/if}

        {#if (settings.proxyMode ?? 'none') === 'custom'}
          <div class="space-y-3">
            <div>
              <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                代理类型
              </span>
              <Select
                ariaLabel="代理类型"
                value={proxyFields.protocol}
                onChange={(v) => updateProxyField('protocol', v as ProxyProtocol)}
                options={[
                  { value: 'http', label: 'HTTP' },
                  { value: 'https', label: 'HTTPS' },
                  { value: 'socks5', label: 'SOCKS5' },
                ]}
              />
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
              <div>
                <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                  主机
                </span>
                <input
                  type="text"
                  value={proxyFields.host}
                  oninput={(e) => {
                    const val = e.currentTarget.value;
                    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(val.trim())) {
                      const parsed = parseProxyUrl(val);
                      proxyFields = parsed;
                      const built = buildProxyUrl(parsed);
                      lastBuilt = built;
                      actions.updateSettings({ proxyUrl: built });
                      return;
                    }
                    updateProxyField('host', val);
                  }}
                  placeholder="127.0.0.1"
                  class="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
                  style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
                />
              </div>
              <div>
                <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                  端口
                </span>
                <input
                  type="text"
                  inputmode="numeric"
                  value={proxyFields.port}
                  oninput={(e) => {
                    const digits = e.currentTarget.value.replace(/\D/g, '').slice(0, 5);
                    if (!digits || Number(digits) <= 65535) {
                      updateProxyField('port', digits);
                    }
                  }}
                  placeholder="7890"
                  class="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
                  style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
                />
              </div>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                  用户名（可选）
                </span>
                <input
                  type="text"
                  value={proxyFields.username}
                  oninput={(e) => updateProxyField('username', e.currentTarget.value)}
                  placeholder="无认证可留空"
                  autocomplete="off"
                  class="w-full rounded-xl border px-3 py-2 text-xs outline-none"
                  style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
                />
              </div>
              <div>
                <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                  密码（可选）
                </span>
                <div class="relative">
                  <input
                    type={showProxyPwd ? 'text' : 'password'}
                    value={proxyFields.password}
                    oninput={(e) => updateProxyField('password', e.currentTarget.value)}
                    placeholder="无认证可留空"
                    autocomplete="new-password"
                    class="w-full rounded-xl border py-2 pr-9 pl-3 text-xs outline-none"
                    style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
                  />
                  <button
                    type="button"
                    onclick={() => (showProxyPwd = !showProxyPwd)}
                    class="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-md p-1 transition hover:bg-[var(--bg-hover)]"
                    style="color: var(--text-muted);"
                    aria-label={showProxyPwd ? '隐藏密码' : '显示密码'}
                  >
                    {#if showProxyPwd}
                      <EyeOff class="h-3.5 w-3.5" />
                    {:else}
                      <Eye class="h-3.5 w-3.5" />
                    {/if}
                  </button>
                </div>
              </div>
            </div>

            {#if proxyFields.host.trim()}
              <div
                class="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]"
                style="background-color: var(--bg-elevated); color: var(--text-secondary);"
              >
                <span class="truncate font-mono">
                  {maskProxyUrlCredentials(buildProxyUrl(proxyFields))}
                </span>
                <span class="shrink-0" style="color: var(--text-muted);">
                  {proxyFields.password && vaultActive
                    ? '密码已本地 AES-GCM 加密 · 立即生效'
                    : '修改后立即生效，无需重启'}
                </span>
              </div>
            {/if}
          </div>
        {/if}

        {#if (settings.proxyMode ?? 'none') !== 'none'}
          <div>
            <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
              {t.proxyBypass}
            </span>
            <input
              type="text"
              value={settings.proxyBypass ?? 'localhost,127.0.0.1,::1'}
              oninput={(e) => actions.updateSettings({ proxyBypass: e.currentTarget.value })}
              placeholder="localhost,127.0.0.1,::1"
              class="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
              style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
            />
          </div>
        {/if}

        {#if proxyTestMsg}
          <div
            class="rounded-xl px-3 py-2 text-[11px] {proxyTestMsg.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
              : 'bg-red-500/10 text-red-600 dark:text-red-300'}"
          >
            {proxyTestMsg.text}
          </div>
        {/if}
      </div>
    </section>
    <section class="space-y-2.5 border-t pt-4" style="border-color: var(--border-subtle);">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
          搜索
        </h3>
        <button
          type="button"
          onclick={() => void handleTestSearch()}
          disabled={testingSearch}
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
          style="border-color: var(--border-strong);"
        >
          {#if testingSearch}
            <LoaderCircle class="h-3.5 w-3.5 animate-spin" />
          {:else}
            <Search class="h-3.5 w-3.5" />
          {/if}
          <span>测试搜索</span>
        </button>
      </div>

      <label
        class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5"
        style="border-color: var(--border-subtle);"
      >
        <div>
          <div class="text-xs font-medium">启用联网搜索</div>
          <div class="mt-0.5 text-[11px]" style="color: var(--text-muted);">
            开启后，发消息前会先检索网页参考资料并自动脱敏搜索词；也可以在输入框下方随时开关。
          </div>
        </div>
        <Toggle
          checked={webSearch.enabled}
          class="[&>span]:me-0"
          onchange={(e) => updateWebSearch({ enabled: e.currentTarget.checked })}
        />
      </label>

      <div class="space-y-3 rounded-2xl border p-4" style="border-color: var(--border-subtle);">
        <div>
          <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
            搜索引擎
          </span>
          <Select
            ariaLabel="搜索引擎"
            value={webSearch.engine}
            onChange={(engine) => {
              updateWebSearch({ engine: engine as WebSearchEngine });
              searchTestMsg = null;
            }}
            options={WEB_SEARCH_ENGINES.map((e) => ({
              value: e.id,
              label: `${e.name}（${e.badge}）`,
              description: e.desc,
            }))}
          />
        </div>

        <div>
          <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
            每次返回结果数量
          </span>
          <Select
            ariaLabel="每次返回结果数量"
            value={String(webSearch.maxResults)}
            onChange={(v) => updateWebSearch({ maxResults: Number(v) })}
            options={[
              { value: '3', label: '3 条（精简省 Token）' },
              { value: '5', label: '5 条' },
              { value: '6', label: '6 条（推荐）' },
              { value: '8', label: '8 条' },
              { value: '10', label: '10 条（更全面）' },
            ]}
          />
        </div>

        {#if webSearch.engine === 'custom'}
          <div
            class="space-y-3 border-t pt-3"
            style="border-color: var(--border-subtle);"
          >
            <div>
              <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                搜索接口地址
              </span>
              <input
                type="text"
                value={webSearch.customUrl ?? ''}
                oninput={(e) => updateWebSearch({ customUrl: e.currentTarget.value })}
                placeholder="https://api.example.com/v1/search"
                class="w-full rounded-xl border px-3 py-2 font-mono text-xs outline-none"
                style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
              />
              <p class="mt-1 text-[10.5px]" style="color: var(--text-muted);">
                兼容标准 JSON 搜索 API（优先 POST，404/405 自动回退 GET）。
              </p>
            </div>

            <div>
              <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                API Key（可选）
              </span>
              <div class="relative">
                <input
                  type={showTavilyKey ? 'text' : 'password'}
                  value={webSearch.customApiKey ?? ''}
                  oninput={(e) => updateWebSearch({ customApiKey: e.currentTarget.value })}
                  placeholder="填入你的搜索服务 API Key（留空可用于免 Key 接口）"
                  class="w-full rounded-xl border py-2 pr-9 pl-3 font-mono text-xs outline-none"
                  style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
                />
                <button
                  type="button"
                  onclick={() => (showTavilyKey = !showTavilyKey)}
                  class="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-md p-1 transition hover:bg-[var(--bg-hover)]"
                  style="color: var(--text-muted);"
                  aria-label={showTavilyKey ? '隐藏 Key' : '显示 Key'}
                >
                  {#if showTavilyKey}
                    <EyeOff class="h-3.5 w-3.5" />
                  {:else}
                    <Eye class="h-3.5 w-3.5" />
                  {/if}
                </button>
              </div>
            </div>

            <div>
              <span class="mb-1 block text-xs" style="color: var(--text-secondary);">
                鉴权方式
              </span>
              <Select
                ariaLabel="鉴权方式"
                value={webSearch.customAuthHeader ?? 'bearer'}
                onChange={(v) => updateWebSearch({ customAuthHeader: v as CustomSearchAuthHeader })}
                options={[
                  { value: 'bearer', label: 'Authorization: Bearer' },
                  { value: 'x-api-key', label: 'X-API-Key' },
                ]}
              />
            </div>
          </div>
        {/if}

        {#if searchTestMsg}
          <div
            class="rounded-xl px-3 py-2 text-[11px] {searchTestMsg.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
              : 'bg-red-500/10 text-red-600 dark:text-red-300'}"
          >
            {searchTestMsg.text}
          </div>
        {/if}
      </div>
    </section>
</div>
