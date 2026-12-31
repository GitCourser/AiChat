<script lang="ts">
  import {
    Activity,
    Check,
    Eye,
    EyeOff,
    GripVertical,
    LoaderCircle,
    Pencil,
    Plus,
    RefreshCw,
    Search,
    Trash,
    X,
  } from '@lucide/svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { getModelDisplayName } from '../../defaults';
  import { getEffectiveCapabilities } from '../../modelCapabilities';
  import {
    fetchProviderModels,
    getOpenAIEndpoint,
    testProviderConnection,
  } from '../../api';
  import { useI18n } from '../../i18n';
  import { reorderArray, useSmoothReorder } from '../../useSmoothReorder.svelte';
  import Select from '../Select.svelte';
  import ModelIcon from '../ModelIcon.svelte';
  import { confirmDialog } from '../ConfirmDialog.svelte';
  import type { ApiProtocol, ProviderConfig } from '../../../types';

  let { t } = $derived(useI18n());
  let providers = $derived(chat.providers);
  let settings = $derived(chat.settings);

  let selectedId = $state('');
  let showKey = $state(false);
  let newModel = $state('');
  let modelSearch = $state('');
  let fetching = $state(false);
  let testingConn = $state(false);
  let statusMsg = $state<{ type: 'ok' | 'err'; text: string } | null>(null);

  let editingProviderName = $state(false);
  let providerNameDraft = $state('');

  let headersOpen = $state(false);
  let headersDraft = $state('');
  let headersErr = $state<string | null>(null);

  let editingModelId = $state<string | null>(null);
  let modelIdDraft = $state('');
  let modelAliasDraft = $state('');
  let modelVisionDraft = $state<'auto' | 'yes' | 'no'>('auto');
  let modelReasoningDraft = $state<'auto' | 'yes' | 'no'>('auto');

  let fetchedModels = $state<string[] | null>(null);
  let pickerSelected = $state<Set<string>>(new Set());
  let pickerSearch = $state('');
  let pickerFilter = $state<'all' | 'new' | 'added'>('all');
  let modelTestResults = $state<
    Record<string, { status: 'testing' | 'ok' | 'err'; latencyMs?: number; message?: string }>
  >({});
  let batchProgress = $state<{ done: number; total: number } | null>(null);

  $effect(() => {
    if (!selectedId && providers.length > 0) {
      selectedId = providers[0].id;
    }
  });

  let selected = $derived(providers.find((p) => p.id === selectedId) ?? providers[0]);

  $effect(() => {
    // Reset editor state when switching provider
    const id = selectedId;
    void id;
    statusMsg = null;
    showKey = false;
    modelSearch = '';
    editingProviderName = false;
    editingModelId = null;
    fetchedModels = null;
    pickerSelected = new Set();
    modelTestResults = {};
    batchProgress = null;
    pickerSearch = '';
    pickerFilter = 'all';
    headersOpen = false;
    headersErr = null;
    const cur = providers.find((p) => p.id === selectedId) ?? providers[0];
    headersDraft =
      cur?.customHeaders && Object.keys(cur.customHeaders).length > 0
        ? JSON.stringify(cur.customHeaders, null, 2)
        : '';
  });

  $effect(() => {
    if (!fetchedModels) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        fetchedModels = null;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  let filteredModels = $derived.by(() => {
    if (!selected) return [];
    const q = modelSearch.trim().toLowerCase();
    if (!q) return selected.models;
    return selected.models.filter((m) => {
      const display = getModelDisplayName(selected, m).toLowerCase();
      return m.toLowerCase().includes(q) || display.includes(q);
    });
  });

  let addedModelSet = $derived(new Set(selected?.models ?? []));

  let pickerStats = $derived.by(() => {
    if (!fetchedModels) return { total: 0, added: 0, unadded: 0 };
    let added = 0;
    for (const m of fetchedModels) {
      if (addedModelSet.has(m)) added += 1;
    }
    return {
      total: fetchedModels.length,
      added,
      unadded: fetchedModels.length - added,
    };
  });

  let visiblePickerModels = $derived.by(() => {
    if (!fetchedModels) return [];
    const q = pickerSearch.trim().toLowerCase();
    return fetchedModels.filter((m) => {
      const isAdded = addedModelSet.has(m);
      if (pickerFilter === 'new' && isAdded) return false;
      if (pickerFilter === 'added' && !isAdded) return false;
      if (q && !m.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  const providerReorder = useSmoothReorder(
    () => providers.length,
    (from, to) => actions.reorderProviders(from, to),
    4,
  );

  let canReorderModels = $derived(!modelSearch.trim() && editingModelId === null);
  const modelReorder = useSmoothReorder(
    () => selected?.models.length ?? 0,
    (from, to) => {
      if (!selected) return;
      actions.updateProvider(selected.id, {
        models: reorderArray(selected.models, from, to),
      });
    },
    6,
  );

  function getRequestOpts() {
    return {
      proxy: {
        mode: settings.proxyMode ?? 'none',
        url: settings.proxyUrl ?? '',
        bypass: settings.proxyBypass ?? 'localhost,127.0.0.1,::1',
      },
    };
  }

  function commitProviderName() {
    if (!selected) return;
    const trimmed = providerNameDraft.trim();
    if (trimmed) actions.updateProvider(selected.id, { name: trimmed });
    editingProviderName = false;
  }

  function startEditModel(modelId: string) {
    if (!selected) return;
    editingModelId = modelId;
    modelIdDraft = modelId;
    modelAliasDraft = selected.modelAliases?.[modelId] ?? '';
    const cap = selected.modelCapabilities?.[modelId];
    modelVisionDraft = cap?.vision === true ? 'yes' : cap?.vision === false ? 'no' : 'auto';
    modelReasoningDraft =
      cap?.reasoning === true ? 'yes' : cap?.reasoning === false ? 'no' : 'auto';
  }

  function commitEditModel() {
    if (!selected || !editingModelId) return;
    const nextId = modelIdDraft.trim() || editingModelId;
    const nextAlias = modelAliasDraft.trim();
    const dedupedModels = Array.from(
      new Set(selected.models.map((m) => (m === editingModelId ? nextId : m))),
    );
    const nextAliases: Record<string, string> = { ...(selected.modelAliases ?? {}) };
    if (nextId !== editingModelId) delete nextAliases[editingModelId];
    if (nextAlias) nextAliases[nextId] = nextAlias;
    else delete nextAliases[nextId];

    const nextCaps = { ...(selected.modelCapabilities ?? {}) };
    if (nextId !== editingModelId) delete nextCaps[editingModelId];
    const capObj: { vision?: boolean; reasoning?: boolean } = {};
    if (modelVisionDraft === 'yes') capObj.vision = true;
    else if (modelVisionDraft === 'no') capObj.vision = false;
    if (modelReasoningDraft === 'yes') capObj.reasoning = true;
    else if (modelReasoningDraft === 'no') capObj.reasoning = false;
    if (Object.keys(capObj).length > 0) nextCaps[nextId] = capObj;
    else delete nextCaps[nextId];

    actions.updateProvider(selected.id, {
      models: dedupedModels,
      modelAliases: nextAliases,
      modelCapabilities: nextCaps,
    });
    editingModelId = null;
  }

  async function handleFetchModels() {
    if (!selected) return;
    fetching = true;
    statusMsg = null;
    try {
      const models = await fetchProviderModels(selected, getRequestOpts());
      if (models.length === 0) {
        statusMsg = { type: 'err', text: '接口返回成功，但模型列表为空。' };
      } else {
        const unique = Array.from(new Set(models.map((m) => m.trim()).filter(Boolean))).sort(
          (a, b) => a.localeCompare(b),
        );
        fetchedModels = unique;
        pickerSelected = new Set();
        pickerSearch = '';
        pickerFilter = 'all';
        statusMsg = {
          type: 'ok',
          text: `已获取 ${unique.length} 个模型，请在弹窗中勾选需要添加的模型。`,
        };
      }
    } catch (err) {
      statusMsg = {
        type: 'err',
        text: err instanceof Error ? err.message : String(err),
      };
    } finally {
      fetching = false;
    }
  }

  function togglePickerModel(modelId: string) {
    if (addedModelSet.has(modelId)) return;
    const next = new Set(pickerSelected);
    if (next.has(modelId)) next.delete(modelId);
    else next.add(modelId);
    pickerSelected = next;
  }

  function addModelsToProvider(modelsToAdd: string[]) {
    if (!selected || modelsToAdd.length === 0) return;
    const merged = Array.from(new Set([...selected.models, ...modelsToAdd]));
    actions.updateProvider(selected.id, { models: merged });
    const next = new Set(pickerSelected);
    for (const m of modelsToAdd) next.delete(m);
    pickerSelected = next;
  }

  function removeModelFromProvider(modelId: string) {
    if (!selected) return;
    const nextAliases = { ...(selected.modelAliases ?? {}) };
    delete nextAliases[modelId];
    const nextCaps = { ...(selected.modelCapabilities ?? {}) };
    delete nextCaps[modelId];
    actions.updateProvider(selected.id, {
      models: selected.models.filter((item) => item !== modelId),
      modelAliases: nextAliases,
      modelCapabilities: nextCaps,
    });
  }

  function confirmPickerAdd(addAllNew = false) {
    if (!selected || !fetchedModels) return;
    const list = addAllNew
      ? fetchedModels.filter((m) => !addedModelSet.has(m))
      : Array.from(pickerSelected).filter((m) => !addedModelSet.has(m));
    if (list.length > 0) {
      const merged = Array.from(new Set([...selected.models, ...list]));
      actions.updateProvider(selected.id, { models: merged });
      statusMsg = { type: 'ok', text: `已成功添加 ${list.length} 个模型。` };
    }
    fetchedModels = null;
    pickerSelected = new Set();
  }

  async function testSingleModel(modelId: string) {
    if (!selected) return;
    modelTestResults = { ...modelTestResults, [modelId]: { status: 'testing' } };
    const res = await testProviderConnection(selected, modelId, getRequestOpts());
    modelTestResults = {
      ...modelTestResults,
      [modelId]: {
        status: res.ok ? 'ok' : 'err',
        latencyMs: res.latencyMs,
        message: res.message,
      },
    };
    statusMsg = {
      type: res.ok ? 'ok' : 'err',
      text: res.ok ? `${modelId} · ${res.message}` : `测试失败（${modelId}）：${res.message}`,
    };
    return res;
  }

  async function handleTestConnection() {
    if (!selected) return;
    if (selected.models.length === 0) {
      statusMsg = { type: 'err', text: '请先添加或获取至少一个模型再测试连接。' };
      return;
    }
    const targets = selected.models.filter(
      (m) => !getEffectiveCapabilities(m, selected.modelCapabilities?.[m]).isMedia,
    );
    const skippedCount = selected.models.length - targets.length;
    if (targets.length === 0) {
      statusMsg = {
        type: 'ok',
        text: '当前列表均为生图/生视频模型，已跳过自动测速以免消耗额度。',
      };
      return;
    }

    testingConn = true;
    statusMsg = null;
    batchProgress = { done: 0, total: targets.length };
    const nextTests = { ...modelTestResults };
    for (const m of targets) nextTests[m] = { status: 'testing' };
    modelTestResults = nextTests;

    let done = 0;
    let okCount = 0;
    let errCount = 0;
    const queue = [...targets];
    const concurrency = Math.min(3, queue.length);

    const worker = async () => {
      while (queue.length > 0) {
        const modelId = queue.shift();
        if (!modelId) break;
        const res = await testProviderConnection(selected, modelId, getRequestOpts());
        done += 1;
        if (res.ok) okCount += 1;
        else errCount += 1;
        modelTestResults = {
          ...modelTestResults,
          [modelId]: {
            status: res.ok ? 'ok' : 'err',
            latencyMs: res.latencyMs,
            message: res.message,
          },
        };
        batchProgress = { done, total: targets.length };
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    testingConn = false;
    batchProgress = null;

    const skipSuffix = skippedCount > 0 ? `（已跳过 ${skippedCount} 个媒体模型）` : '';
    statusMsg = {
      type: errCount === 0 ? 'ok' : 'err',
      text:
        errCount === 0
          ? `全部 ${okCount} 个模型连接正常${skipSuffix}`
          : `测试完成：${okCount} 个正常，${errCount} 个失败${skipSuffix}`,
    };
  }

  function handleAddModel() {
    if (!selected) return;
    const trimmed = newModel.trim();
    if (!trimmed) return;
    if (!selected.models.includes(trimmed)) {
      actions.updateProvider(selected.id, { models: [...selected.models, trimmed] });
    }
    newModel = '';
  }

  async function handleDeleteProvider() {
    if (!selected) return;
    const keyNote = selected.apiKey?.trim() ? '（含已保存的 API Key）' : '';
    const ok = await confirmDialog({
      title: '删除服务商',
      message: `确定删除「${selected.name}」吗？\n删除后将移除其接口配置、${selected.models.length} 个模型${keyNote}，且无法撤销。`,
      confirmText: '确认删除',
      cancelText: t.cancel,
      danger: true,
    });
    if (!ok) return;
    const fallback = providers.find((p) => p.id !== selected.id);
    actions.deleteProvider(selected.id);
    if (fallback) selectedId = fallback.id;
  }

  async function handleClearModels() {
    if (!selected) return;
    const ok = await confirmDialog({
      title: '清空模型列表',
      message: `确定清空 ${selected.name} 下的全部模型吗？`,
      confirmText: '清空',
      danger: true,
    });
    if (ok) {
      actions.updateProvider(selected.id, {
        models: [],
        modelAliases: {},
        modelCapabilities: {},
      });
    }
  }

  async function handleSaveHeaders() {
    if (!selected) return;
    const trimmed = headersDraft.trim();
    if (!trimmed) {
      actions.updateProvider(selected.id, { customHeaders: undefined });
      headersErr = null;
      statusMsg = { type: 'ok', text: '已清空自定义请求头。' };
      return;
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        headersErr = '必须是 JSON 对象，例如 {"X-Foo": "bar"}';
        return;
      }
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && k.trim()) clean[k.trim()] = v;
      }
      actions.updateProvider(selected.id, { customHeaders: clean });
      headersErr = null;
      statusMsg = { type: 'ok', text: `已保存 ${Object.keys(clean).length} 个自定义请求头。` };
    } catch {
      headersErr = 'JSON 格式不正确';
    }
  }

  let baseUrlPreview = $derived.by(() => {
    if (!selected) return '';
    const raw = selected.baseUrl.trim();
    if (!raw) return '';
    const cleaned = raw.replace(/\/+$/, '');
    const hasVersionSuffix = /\/v\d+(?:beta)?(?:\/|$)/i.test(cleaned);
    if (selected.protocol === 'anthropic') {
      if (/\/v1\/messages$/i.test(cleaned)) return cleaned;
      if (/\/v1$/i.test(cleaned)) return `${cleaned}/messages`;
      return `${cleaned}/v1/messages`;
    }
    if (selected.protocol === 'gemini') {
      return hasVersionSuffix
        ? `${cleaned}/models/{model}:streamGenerateContent`
        : `${cleaned}/v1beta/models/{model}:streamGenerateContent`;
    }
    if (selected.protocol === 'openai-responses') {
      return getOpenAIEndpoint(cleaned, '/responses');
    }
    return getOpenAIEndpoint(cleaned, '/chat/completions');
  });

  let needsV1Hint = $derived.by(() => {
    if (!selected) return false;
    const cleaned = selected.baseUrl.trim().replace(/\/+$/, '');
    if (!cleaned) return false;
    const hasVersionSuffix = /\/v\d+(?:beta)?(?:\/|$)/i.test(cleaned);
    return (
      (selected.protocol === 'openai' || selected.protocol === 'openai-responses') &&
      !hasVersionSuffix &&
      !/\/(chat\/completions|responses)$/i.test(cleaned)
    );
  });
</script>

{#if selected}
  <div class="flex flex-col gap-3 md:flex-row md:gap-4">
    <div class="flex shrink-0 flex-col md:sticky md:top-0 md:max-h-[calc(86vh-110px)] md:w-48">
      <div
        bind:this={providerReorder.containerEl}
        class="max-h-48 space-y-1 overflow-y-auto pr-1 md:max-h-none md:min-h-0 md:flex-1"
      >
        {#each providers as p, idx (p.id)}
          {const active = $derived(p.id === selected.id)}
          <div
            {@attach providerReorder.itemRef(idx)}
            style={providerReorder.getItemStyle(idx, {
              backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: active ? 600 : 400,
            })}
            class="group/prov flex w-full items-center gap-1 rounded-xl border border-transparent px-1.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
          >
            <span
              onpointerdown={(e) => providerReorder.startDrag(idx, e)}
              class="flex shrink-0 cursor-grab touch-none items-center justify-center rounded p-0.5 opacity-25 transition group-hover/prov:opacity-55 hover:opacity-80 active:cursor-grabbing"
              title="拖动排序"
              role="presentation"
            >
              <GripVertical class="h-3.5 w-3.5" />
            </span>
            <button
              type="button"
              onclick={() => {
                if (!providerReorder.isDragging) selectedId = p.id;
              }}
              class="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg text-left outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
            >
              <span class="flex min-w-0 items-center gap-2">
                <ModelIcon name={p.id} fallbackName={p.name} size={18} />
                <span class="truncate">{p.name}</span>
              </span>
              <span
                class="mr-1 h-2 w-2 shrink-0 rounded-full"
                style="background-color: {p.enabled ? '#22c55e' : 'var(--border-strong)'};"
                title={p.enabled ? '已启用' : '未启用'}
              ></span>
            </button>
          </div>
        {/each}
      </div>

      <button
        type="button"
        onclick={() => {
          const id = actions.addCustomProvider();
          selectedId = id;
        }}
        class="mt-2 flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed px-3 py-2 text-xs transition hover:bg-[var(--bg-hover)]"
        style="border-color: var(--border-strong); color: var(--text-secondary);"
      >
        <Plus class="h-3.5 w-3.5" />
        <span>{t.addCustomProvider}</span>
      </button>
    </div>

    <div
      class="flex-1 space-y-4 rounded-2xl border p-4"
      style="background-color: var(--bg-app); border-color: var(--border-subtle);"
    >
      <div class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 flex-1 items-center gap-1.5">
          {#if editingProviderName}
            <input
              type="text"
              value={providerNameDraft}
              oninput={(e) => (providerNameDraft = e.currentTarget.value)}
              onkeydown={(e) => {
                if (e.isComposing) return;
                if (e.key === 'Enter') commitProviderName();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  editingProviderName = false;
                }
              }}
              class="min-w-0 flex-1 rounded-lg border px-2.5 py-1 text-sm font-semibold outline-none"
              style="background-color: var(--bg-surface); border-color: var(--accent); color: var(--text-primary);"
            />
            <button
              type="button"
              onclick={commitProviderName}
              class="cursor-pointer rounded-lg p-1.5 text-emerald-500 transition hover:bg-emerald-500/10"
              title="保存名称"
            >
              <Check class="h-4 w-4" />
            </button>
            <button
              type="button"
              onclick={() => (editingProviderName = false)}
              class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              title="取消"
            >
              <X class="h-4 w-4" />
            </button>
          {:else}
            <ModelIcon name={selected.id} fallbackName={selected.name} size={22} />
            <span class="truncate text-sm font-semibold" style="color: var(--text-primary);">
              {selected.name}
            </span>
            <button
              type="button"
              onclick={() => {
                providerNameDraft = selected.name;
                editingProviderName = true;
              }}
              class="shrink-0 cursor-pointer rounded-lg p-1 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              title="修改服务商名称"
              aria-label="修改服务商名称"
            >
              <Pencil class="h-3.5 w-3.5" />
            </button>
          {/if}
        </div>

        <div class="flex items-center gap-2.5">
          <label
            class="flex cursor-pointer items-center gap-2 rounded-full px-2 py-1 text-xs transition hover:bg-[var(--bg-hover)]"
            title={selected.enabled ? '已启用此服务商（点击关闭）' : '已停用此服务商（点击启用）'}
          >
            <span
              class="font-medium"
              style="color: {selected.enabled ? 'var(--text-primary)' : 'var(--text-muted)'};"
            >
              {t.enable}
            </span>
            <span class="relative inline-flex shrink-0 items-center">
              <input
                type="checkbox"
                checked={selected.enabled}
                onchange={(e) =>
                  actions.updateProvider(selected.id, { enabled: e.currentTarget.checked })}
                class="peer sr-only"
              />
              <span
                class="h-5 w-9 rounded-full bg-zinc-400/40 transition-colors duration-200 peer-checked:bg-[var(--accent)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--accent)]/40"
              ></span>
              <span
                class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 peer-checked:translate-x-4"
              ></span>
            </span>
          </label>
          {#if providers.length > 1}
            <button
              type="button"
              onclick={() => void handleDeleteProvider()}
              class="cursor-pointer rounded-lg p-1.5 text-red-500 transition hover:bg-red-500/10"
              title="删除服务商"
            >
              <Trash class="h-4 w-4" />
            </button>
          {/if}
        </div>
      </div>

      <div class="grid gap-3 sm:grid-cols-2">
        <div>
          <span
            class="mb-1 block text-[11px] font-medium"
            style="color: var(--text-muted);"
          >
            {t.apiProtocol}
          </span>
          <Select
            ariaLabel="API 协议"
            value={selected.protocol}
            onChange={(protocol) => actions.updateProvider(selected.id, { protocol: protocol as ApiProtocol })}
            options={[
              { value: 'openai', label: 'OpenAI Chat' },
              { value: 'openai-responses', label: 'OpenAI Response' },
              { value: 'anthropic', label: 'Anthropic' },
              { value: 'gemini', label: 'Google' },
            ]}
          />
        </div>

        <div>
          <span
            class="mb-1 block text-[11px] font-medium"
            style="color: var(--text-muted);"
          >
            API 地址 (Base URL)
          </span>
          <input
            type="text"
            value={selected.baseUrl}
            oninput={(e) => actions.updateProvider(selected.id, { baseUrl: e.currentTarget.value })}
            placeholder={selected.protocol === 'anthropic'
              ? 'https://api.anthropic.com'
              : selected.protocol === 'gemini'
                ? 'https://generativelanguage.googleapis.com'
                : selected.protocol === 'openai-responses'
                  ? 'https://api.openai.com/v1'
                  : 'https://api.deepseek.com/v1'}
            class="w-full rounded-xl border px-3 py-2 text-xs outline-none"
            style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
          />
          {#if !selected.baseUrl.trim()}
            <p class="mt-1.5 text-[11px]" style="color: var(--text-muted);">
              {selected.protocol === 'openai' || selected.protocol === 'openai-responses'
                ? '大多数 OpenAI 兼容服务商需以 /v1 结尾（如 https://api.example.com/v1）'
                : selected.protocol === 'anthropic'
                  ? '填写站点根地址即可，系统会自动补全 /v1/messages'
                  : '填写站点根地址即可，系统会自动补全 /v1beta/models/...'}
            </p>
          {:else}
            <div class="mt-1.5 space-y-1">
              {#if needsV1Hint}
                <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-300">
                  <span>大多数兼容接口需要加 /v1</span>
                  <button
                    type="button"
                    onclick={() =>
                      actions.updateProvider(selected.id, {
                        baseUrl: `${selected.baseUrl.trim().replace(/\/+$/, '')}/v1`,
                      })}
                    class="cursor-pointer rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium transition hover:bg-amber-500/20"
                  >
                    + 补全 /v1
                  </button>
                </div>
              {/if}
              <p
                class="truncate font-mono text-[10px]"
                style="color: var(--text-muted);"
                title={baseUrlPreview}
              >
                实际请求：{baseUrlPreview}
              </p>
            </div>
          {/if}
        </div>
      </div>

      <div>
        <div class="mb-1 flex items-center justify-between text-[11px]">
          <span class="font-medium" style="color: var(--text-muted);">{t.apiKeyLabel}</span>
        </div>
        <div class="flex items-center gap-2">
          <input
            type={showKey ? 'text' : 'password'}
            value={selected.apiKey}
            oninput={(e) => {
              const apiKey = e.currentTarget.value;
              actions.updateProvider(selected.id, {
                apiKey,
                enabled: apiKey.trim().length > 0 ? true : selected.enabled,
              });
            }}
            placeholder="sk-..."
            class="flex-1 rounded-xl border px-3 py-2 font-mono text-xs outline-none"
            style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
          />
          <button
            type="button"
            onclick={() => (showKey = !showKey)}
            class="cursor-pointer rounded-xl border p-2 transition hover:bg-[var(--bg-hover)]"
            style="border-color: var(--border-strong); color: var(--text-secondary);"
            title={showKey ? '隐藏密钥' : '显示密钥'}
          >
            {#if showKey}
              <EyeOff class="h-4 w-4" />
            {:else}
              <Eye class="h-4 w-4" />
            {/if}
          </button>
        </div>
        {#if selected.enabled && !selected.apiKey.trim() && !/127\.0\.0\.1|localhost/i.test(selected.baseUrl)}
          <p class="mt-1 text-[10px] text-amber-600 dark:text-amber-400">
            提示：此服务商已启用但 API Key 为空（本地 Ollama 可忽略）。
          </p>
        {/if}
      </div>

      <div class="border-t pt-2" style="border-color: var(--border-subtle);">
        <button
          type="button"
          onclick={() => (headersOpen = !headersOpen)}
          class="cursor-pointer text-[11px] font-medium transition hover:opacity-80"
          style="color: var(--text-muted);"
        >
          {headersOpen ? '▾ 隐藏高级：自定义请求头' : '▸ 高级：自定义请求头（可选）'}
          {#if selected.customHeaders && Object.keys(selected.customHeaders).length > 0}
            <span
              class="ml-1.5 rounded px-1.5 py-0.5 text-[10px]"
              style="background-color: var(--accent-soft); color: var(--accent);"
            >
              {Object.keys(selected.customHeaders).length} 项
            </span>
          {/if}
        </button>
        {#if headersOpen}
          <div class="mt-2 space-y-1.5">
            <textarea
              rows={3}
              value={headersDraft}
              oninput={(e) => {
                headersDraft = e.currentTarget.value;
                headersErr = null;
              }}
              placeholder={'{\n  "X-Custom-Header": "value"\n}'}
              class="w-full resize-y rounded-xl border px-3 py-2 font-mono text-[11px] outline-none"
              style="background-color: var(--bg-surface); border-color: {headersErr
                ? '#ef4444'
                : 'var(--border-strong)'}; color: var(--text-primary);"
            ></textarea>
            {#if headersErr}
              <div class="text-[10px] text-red-500">{headersErr}</div>
            {/if}
            <div class="flex justify-end gap-2">
              <button
                type="button"
                onclick={() => void handleSaveHeaders()}
                class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
                style="border-color: var(--border-strong); color: var(--text-primary);"
              >
                保存请求头
              </button>
            </div>
          </div>
        {/if}
      </div>

      <div class="space-y-2.5 pt-1">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-medium">
            {t.modelList}（{selected.models.length}）
          </span>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onclick={() => void handleTestConnection()}
              disabled={testingConn}
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
              style="border-color: var(--border-strong); color: var(--text-primary);"
              title="并发测试当前服务商的全部对话模型（自动跳过生图/生视频模型）"
            >
              {#if testingConn}
                <LoaderCircle class="h-3.5 w-3.5 animate-spin" />
              {:else}
                <Activity class="h-3.5 w-3.5" />
              {/if}
              <span>
                {batchProgress ? `测试中 ${batchProgress.done}/${batchProgress.total}` : '测试全部'}
              </span>
            </button>
            <button
              type="button"
              onclick={() => void handleFetchModels()}
              disabled={fetching}
              class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition hover:bg-[var(--bg-hover)] disabled:opacity-50"
              style="border-color: var(--border-strong); color: var(--text-primary);"
            >
              {#if fetching}
                <LoaderCircle class="h-3.5 w-3.5 animate-spin" />
              {:else}
                <RefreshCw class="h-3.5 w-3.5" />
              {/if}
              <span>{t.fetchModels}</span>
            </button>
            {#if selected.models.length > 0}
              <button
                type="button"
                onclick={() => void handleClearModels()}
                class="cursor-pointer rounded-lg border px-2 py-1 text-[11px] text-red-500 transition hover:bg-red-500/10"
                style="border-color: var(--border-subtle);"
                title="清空模型列表"
              >
                {t.clear}
              </button>
            {/if}
          </div>
        </div>

        {#if statusMsg}
          <div
            class="rounded-xl px-3 py-2 text-[11px] {statusMsg.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
              : 'bg-red-500/10 text-red-600 dark:text-red-300'}"
          >
            {statusMsg.text}
          </div>
        {/if}

        <div class="flex flex-col gap-2 sm:flex-row">
          <div class="flex flex-1 gap-2">
            <input
              type="text"
              value={newModel}
              oninput={(e) => (newModel = e.currentTarget.value)}
              onkeydown={(e) => {
                if (e.key === 'Enter') handleAddModel();
              }}
              placeholder={t.addModelPlaceholder}
              class="flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none"
              style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
            />
            <button
              type="button"
              onclick={handleAddModel}
              class="shrink-0 cursor-pointer rounded-xl px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90"
              style="background-color: var(--accent);"
            >
              {t.add}
            </button>
          </div>
          {#if selected.models.length > 5}
            <div
              class="flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 sm:w-44"
              style="background-color: var(--bg-surface); border-color: var(--border-subtle);"
            >
              <Search class="h-3.5 w-3.5 shrink-0" style="color: var(--text-muted);" />
              <input
                type="text"
                value={modelSearch}
                oninput={(e) => (modelSearch = e.currentTarget.value)}
                placeholder={t.filterModels}
                class="w-full bg-transparent text-xs outline-none"
                style="color: var(--text-primary);"
              />
            </div>
          {/if}
        </div>

        <div
          bind:this={modelReorder.containerEl}
          class="max-h-60 space-y-1.5 overflow-y-auto pt-1"
        >
          {#if filteredModels.length === 0}
            <div class="py-5 text-center text-xs" style="color: var(--text-muted);">
              {modelSearch ? t.noMatchingModels : t.noModels}
            </div>
          {:else}
            {#each filteredModels as m, idx (m)}
              {const displayName = $derived(getModelDisplayName(selected, m))}
              {const hasAlias = $derived(displayName !== m)}
              {#if editingModelId === m}
                <div
                  class="space-y-2 rounded-xl border p-2.5"
                  style="background-color: var(--bg-elevated); border-color: var(--accent);"
                >
                  <div class="grid gap-2 sm:grid-cols-2">
                    <div>
                      <span class="mb-0.5 block text-[10px]" style="color: var(--text-muted);">
                        {t.modelDisplayLabel}
                      </span>
                      <input
                        type="text"
                        value={modelAliasDraft}
                        oninput={(e) => (modelAliasDraft = e.currentTarget.value)}
                        onkeydown={(e) => {
                          if (e.isComposing) return;
                          if (e.key === 'Enter') commitEditModel();
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            editingModelId = null;
                          }
                        }}
                        placeholder="例如：DeepSeek R1"
                        class="w-full rounded-lg border px-2.5 py-1 text-xs outline-none"
                        style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
                      />
                    </div>
                    <div>
                      <span class="mb-0.5 block text-[10px]" style="color: var(--text-muted);">
                        {t.modelIdLabel}
                      </span>
                      <input
                        type="text"
                        value={modelIdDraft}
                        oninput={(e) => (modelIdDraft = e.currentTarget.value)}
                        onkeydown={(e) => {
                          if (e.isComposing) return;
                          if (e.key === 'Enter') commitEditModel();
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            editingModelId = null;
                          }
                        }}
                        class="w-full rounded-lg border px-2.5 py-1 font-mono text-xs outline-none"
                        style="background-color: var(--bg-surface); border-color: var(--border-strong); color: var(--text-primary);"
                      />
                    </div>
                  </div>
                  <div class="grid gap-2 sm:grid-cols-2">
                    <div>
                      <span class="mb-0.5 block text-[10px]" style="color: var(--text-muted);">
                        支持看图（视觉）
                      </span>
                      <Select
                        size="sm"
                        ariaLabel="支持看图"
                        value={modelVisionDraft}
                        onChange={(v) => (modelVisionDraft = v as 'auto' | 'yes' | 'no')}
                        options={[
                          { value: 'auto', label: '自动判断' },
                          { value: 'yes', label: '支持看图' },
                          { value: 'no', label: '不支持看图' },
                        ]}
                      />
                    </div>
                    <div>
                      <span class="mb-0.5 block text-[10px]" style="color: var(--text-muted);">
                        支持深度思考
                      </span>
                      <Select
                        size="sm"
                        ariaLabel="支持深度思考"
                        value={modelReasoningDraft}
                        onChange={(v) => (modelReasoningDraft = v as 'auto' | 'yes' | 'no')}
                        options={[
                          { value: 'auto', label: '自动判断' },
                          { value: 'yes', label: '支持思考' },
                          { value: 'no', label: '不支持思考' },
                        ]}
                      />
                    </div>
                  </div>
                  <div class="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onclick={() => (editingModelId = null)}
                      class="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] transition hover:bg-[var(--bg-hover)]"
                      style="color: var(--text-secondary);"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onclick={commitEditModel}
                      class="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-white transition hover:opacity-90"
                      style="background-color: var(--accent);"
                    >
                      <Check class="h-3 w-3" />
                      <span>保存</span>
                    </button>
                  </div>
                </div>
              {:else}
                <div
                  {@attach canReorderModels && modelReorder.itemRef(idx)}
                  class="group/model flex items-center justify-between gap-2 rounded-xl border px-2 py-1.5 text-xs"
                  style={canReorderModels
                    ? modelReorder.getItemStyle(idx, {
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-primary)',
                      })
                    : 'background-color: var(--bg-elevated); color: var(--text-primary); border-color: var(--border-subtle);'}
                >
                  <div class="flex min-w-0 flex-1 items-center gap-2 truncate">
                    {#if canReorderModels}
                      <span
                        onpointerdown={(e) => modelReorder.startDrag(idx, e)}
                        class="flex shrink-0 cursor-grab touch-none items-center justify-center rounded p-0.5 opacity-25 transition group-hover/model:opacity-60 hover:opacity-80 active:cursor-grabbing"
                        title="拖动排序"
                        role="presentation"
                      >
                        <GripVertical class="h-3.5 w-3.5" />
                      </span>
                    {/if}
                    <ModelIcon name={m} fallbackName={selected.name} size={20} />
                    <div class="min-w-0 flex-1 truncate">
                      <span class="font-medium">{displayName}</span>
                      {#if hasAlias}
                        <span
                          class="ml-2 font-mono text-[10px]"
                          style="color: var(--text-muted);"
                        >
                          {m}
                        </span>
                      {/if}
                    </div>

                    {#if !getEffectiveCapabilities(m, selected.modelCapabilities?.[m]).isMedia}
                      {const eff = $derived(getEffectiveCapabilities(m, selected.modelCapabilities?.[m]))}
                      <span class="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onclick={(e) => {
                            e.stopPropagation();
                            const nextCaps = { ...(selected.modelCapabilities ?? {}) };
                            nextCaps[m] = { ...(nextCaps[m] ?? {}), vision: !eff.vision };
                            actions.updateProvider(selected.id, { modelCapabilities: nextCaps });
                          }}
                          class="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition {eff.vision
                            ? 'bg-emerald-500/14 text-emerald-600 hover:bg-emerald-500/24 dark:text-emerald-300'
                            : 'bg-zinc-500/12 text-zinc-400 opacity-65 hover:bg-zinc-500/20 hover:opacity-100'}"
                          title="{eff.vision ? '支持看图' : '不支持看图'}（{eff.visionSource === 'manual' ? '已手动设置' : '自动识别'}，点击切换）"
                        >
                          <Eye class="h-2.5 w-2.5" />
                          <span>看图</span>
                        </button>
                        <button
                          type="button"
                          onclick={(e) => {
                            e.stopPropagation();
                            const nextCaps = { ...(selected.modelCapabilities ?? {}) };
                            nextCaps[m] = { ...(nextCaps[m] ?? {}), reasoning: !eff.reasoning };
                            actions.updateProvider(selected.id, { modelCapabilities: nextCaps });
                          }}
                          class="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition {eff.reasoning
                            ? 'bg-violet-500/14 text-violet-600 hover:bg-violet-500/24 dark:text-violet-300'
                            : 'bg-zinc-500/12 text-zinc-400 opacity-65 hover:bg-zinc-500/20 hover:opacity-100'}"
                          title="{eff.reasoning ? '支持推理/深度思考' : '未启用推理'}（{eff.reasoningSource === 'manual' ? '已手动设置' : '自动识别'}，点击切换）"
                        >
                          <span class="inline-block h-2.5 w-2.5 rounded-full border border-current"></span>
                          <span>推理</span>
                        </button>
                      </span>
                    {/if}
                  </div>

                  <div class="flex shrink-0 items-center gap-1">
                    {#if modelTestResults[m]?.status === 'ok'}
                      <span
                        class="mr-0.5 rounded-md bg-emerald-500/14 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-600 dark:text-emerald-300"
                        title={`连接正常（${modelTestResults[m]?.latencyMs}ms）`}
                      >
                        {modelTestResults[m]?.latencyMs}ms
                      </span>
                    {:else if modelTestResults[m]?.status === 'err'}
                      <span
                        class="mr-0.5 rounded-md bg-red-500/14 px-1.5 py-0.5 text-[10px] font-medium text-red-500"
                        title={modelTestResults[m]?.message || '连接失败'}
                      >
                        失败
                      </span>
                    {/if}
                    <button
                      type="button"
                      disabled={modelTestResults[m]?.status === 'testing'}
                      onclick={() => void testSingleModel(m)}
                      class="cursor-pointer rounded-md p-1 opacity-65 transition hover:bg-[var(--bg-hover)] hover:opacity-100 disabled:cursor-wait disabled:opacity-80"
                      style="color: var(--text-secondary);"
                      title="测试此模型连接"
                      aria-label={`测试 ${displayName}`}
                    >
                      {#if modelTestResults[m]?.status === 'testing'}
                        <LoaderCircle class="h-3 w-3 animate-spin" style="color: var(--accent);" />
                      {:else}
                        <Activity class="h-3 w-3" />
                      {/if}
                    </button>
                    <button
                      type="button"
                      onclick={() => startEditModel(m)}
                      class="cursor-pointer rounded-md p-1 opacity-70 transition hover:bg-[var(--bg-hover)] hover:opacity-100"
                      style="color: var(--text-secondary);"
                      title="修改名称或模型 ID"
                      aria-label={`修改 ${displayName}`}
                    >
                      <Pencil class="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onclick={() => removeModelFromProvider(m)}
                      class="cursor-pointer rounded-md p-1 opacity-65 transition hover:bg-red-500/10 hover:text-red-500 hover:opacity-100"
                      title="移除此模型"
                      aria-label={`移除 ${displayName}`}
                    >
                      <Trash class="h-3 w-3" />
                    </button>
                  </div>
                </div>
              {/if}
            {/each}
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

{#if fetchedModels}
  <div
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) fetchedModels = null;
    }}
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-label="选择要添加的模型"
      tabindex="-1"
      class="animate-modal-in flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
      style="background-color: var(--bg-surface); border-color: var(--border-strong);"
    >
      <div
        class="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5"
        style="border-color: var(--border-subtle);"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <ModelIcon name={selected.id} fallbackName={selected.name} size={22} />
          <div class="min-w-0">
            <div class="truncate text-sm font-semibold">
              选择要添加的模型 · {selected.name}
            </div>
            <div class="text-[11px]" style="color: var(--text-muted);">
              共获取 {pickerStats.total} 个 · 已添加 {pickerStats.added} 个 · 本次已选
              {pickerSelected.size} 个
            </div>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (fetchedModels = null)}
          class="cursor-pointer rounded-lg p-1.5 transition hover:bg-[var(--bg-hover)]"
          style="color: var(--text-secondary);"
          aria-label="关闭"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div
        class="shrink-0 space-y-2.5 border-b px-5 py-3"
        style="background-color: var(--bg-app); border-color: var(--border-subtle);"
      >
        <div
          class="flex items-center gap-2 rounded-xl border px-3 py-2"
          style="background-color: var(--bg-surface); border-color: var(--border-strong);"
        >
          <Search class="h-3.5 w-3.5 shrink-0" style="color: var(--text-muted);" />
          <input
            type="text"
            value={pickerSearch}
            oninput={(e) => (pickerSearch = e.currentTarget.value)}
            placeholder="搜索模型名称或 ID（如 claude、gpt-4、deepseek）..."
            class="w-full bg-transparent text-xs outline-none"
            style="color: var(--text-primary);"
          />
          {#if pickerSearch}
            <button
              type="button"
              onclick={() => (pickerSearch = '')}
              class="cursor-pointer rounded p-0.5 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-muted);"
              aria-label="清空搜索"
            >
              <X class="h-3 w-3" />
            </button>
          {/if}
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1">
            {#each [{ id: 'all', label: `全部 (${pickerStats.total})` }, { id: 'new', label: `未添加 (${pickerStats.unadded})` }, { id: 'added', label: `已添加 (${pickerStats.added})` }] as const as pill (pill.id)}
              {const active = $derived(pickerFilter === pill.id)}
              <button
                type="button"
                onclick={() => (pickerFilter = pill.id)}
                class="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium transition"
                style="background-color: {active
                  ? 'var(--accent-soft)'
                  : 'transparent'}; color: {active ? 'var(--accent)' : 'var(--text-secondary)'};"
              >
                {pill.label}
              </button>
            {/each}
          </div>

          <div class="flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onclick={() => {
                const next = new Set(pickerSelected);
                for (const m of visiblePickerModels) {
                  if (!addedModelSet.has(m)) next.add(m);
                }
                pickerSelected = next;
              }}
              class="cursor-pointer rounded-md px-2 py-1 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--accent);"
            >
              全选当前
            </button>
            <button
              type="button"
              onclick={() => (pickerSelected = new Set())}
              class="cursor-pointer rounded-md px-2 py-1 transition hover:bg-[var(--bg-hover)]"
              style="color: var(--text-secondary);"
            >
              清空选择
            </button>
          </div>
        </div>
      </div>

      <div class="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-3">
        {#if visiblePickerModels.length === 0}
          <div class="py-10 text-center text-xs" style="color: var(--text-muted);">
            {pickerSearch ? '没有匹配的模型' : '当前筛选下没有模型'}
          </div>
        {:else}
          {#each visiblePickerModels as m (m)}
            {const isAdded = $derived(addedModelSet.has(m))}
            {const isChecked = $derived(pickerSelected.has(m))}
            <div
              class="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs transition {isAdded
                ? 'cursor-default'
                : 'cursor-pointer hover:bg-[var(--bg-hover)]'}"
              style="background-color: {isChecked
                ? 'var(--accent-soft)'
                : isAdded
                  ? 'var(--bg-elevated)'
                  : 'transparent'}; border-color: {isChecked
                ? 'var(--accent)'
                : 'var(--border-subtle)'};"
              onclick={() => togglePickerModel(m)}
              role="presentation"
            >
              <div class="flex min-w-0 flex-1 items-center gap-2.5">
                {#if isAdded}
                  <span
                    class="flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-500"
                    title="已添加"
                  >
                    <Check class="h-3 w-3" />
                  </span>
                {:else}
                  <span
                    class="flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition"
                    style="background-color: {isChecked
                      ? 'var(--accent)'
                      : 'transparent'}; border-color: {isChecked
                      ? 'var(--accent)'
                      : 'var(--border-strong)'}; color: #fff;"
                  >
                    {#if isChecked}
                      <Check class="h-3 w-3" />
                    {/if}
                  </span>
                {/if}
                <ModelIcon name={m} fallbackName={selected.name} size={18} />
                <span
                  class="truncate font-mono text-[11.5px]"
                  style="color: {isAdded ? 'var(--text-secondary)' : 'var(--text-primary)'};"
                >
                  {m}
                </span>
              </div>

              {#if isAdded}
                <div class="flex shrink-0 items-center gap-1.5">
                  <span
                    class="rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-300"
                  >
                    已添加
                  </span>
                  <button
                    type="button"
                    onclick={(e) => {
                      e.stopPropagation();
                      removeModelFromProvider(m);
                    }}
                    class="cursor-pointer rounded-md p-1 opacity-65 transition hover:bg-red-500/10 hover:text-red-500 hover:opacity-100"
                    title="移除此模型"
                    aria-label={`移除 ${m}`}
                  >
                    <X class="h-3 w-3" />
                  </button>
                </div>
              {:else}
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    addModelsToProvider([m]);
                  }}
                  class="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  style="border-color: var(--border-subtle); color: var(--text-secondary);"
                  title="立即添加此模型"
                  aria-label={`添加 ${m}`}
                >
                  <Plus class="h-3.5 w-3.5" />
                </button>
              {/if}
            </div>
          {/each}
        {/if}
      </div>

      <div
        class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-5 py-3"
        style="background-color: var(--bg-app); border-color: var(--border-subtle);"
      >
        <span class="text-[11px]" style="color: var(--text-muted);">
          {pickerSelected.size > 0
            ? `已选择 ${pickerSelected.size} 个新模型`
            : '勾选模型，或点击右侧 + 单独添加'}
        </span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={() => (fetchedModels = null)}
            class="cursor-pointer rounded-xl px-3 py-1.5 text-xs transition hover:bg-[var(--bg-hover)]"
            style="color: var(--text-secondary);"
          >
            取消
          </button>
          {#if pickerStats.unadded > 0}
            <button
              type="button"
              onclick={() => confirmPickerAdd(true)}
              class="cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
              style="border-color: var(--border-strong); color: var(--text-primary);"
            >
              全部添加 ({pickerStats.unadded})
            </button>
          {/if}
          <button
            type="button"
            disabled={pickerSelected.size === 0}
            onclick={() => confirmPickerAdd(false)}
            class="cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            style="background-color: var(--accent);"
          >
            添加所选 ({pickerSelected.size})
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}
