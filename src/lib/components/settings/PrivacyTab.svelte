<script lang="ts">
  import { ShieldCheck } from '@lucide/svelte';
  import { Toggle } from 'flowbite-svelte';
  import { chat, actions } from '../../../store/chatStore.svelte';
  import { DEFAULT_SETTINGS } from '../../defaults';
  import { createRedactionContext, redactText } from '../../privacy';
  import ToggleRow from './ToggleRow.svelte';
  import type { PrivacySettings } from '../../../types';

  let settings = $derived(chat.settings);
  let privacy = $derived({ ...DEFAULT_SETTINGS.privacy, ...(settings.privacy ?? {}) });

  let sampleText = $state(
    '用户 550e8400-e29b-41d4-a716-446655440000，邮箱 alice@company.com，手机 13812345678，服务器 192.168.10.25，密钥 sk-proj-1234567890abcdefghijklmnop，地址：北京市朝阳区建国路88号SOHO现代城A座1201室',
  );

  function patchPrivacy(patch: Partial<PrivacySettings>) {
    actions.updateSettings({ privacy: { ...privacy, ...patch } });
  }

  let preview = $derived.by(() => {
    const ctx = createRedactionContext();
    const redacted = redactText(sampleText, privacy, ctx);
    return { redacted, total: ctx.total, counts: ctx.counts };
  });

  let countEntries = $derived(Object.entries(preview.counts));
</script>

<div class="max-w-2xl space-y-5">
  <section class="space-y-3">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
        本地隐私脱敏
      </h3>
      <span
        class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
        style="background-color: {privacy.enabled
          ? 'var(--accent-soft)'
          : 'var(--bg-elevated)'}; color: {privacy.enabled
          ? 'var(--accent)'
          : 'var(--text-muted)'};"
      >
        <ShieldCheck class="h-3 w-3" />
        <span>{privacy.enabled ? '防护中' : '已关闭'}</span>
      </span>
    </div>

    <ToggleRow
      title="启用本地隐私脱敏"
      description="发往模型厂商前，在本地自动遮蔽敏感信息，厂商永远看不到原文（含文本附件）"
      checked={privacy.enabled}
      onChange={(enabled) => patchPrivacy({ enabled })}
    />

    <ToggleRow
      title="强力防护（宽松匹配，推荐）"
      description="宁可多护不错漏：额外遮蔽 10 位以上纯数字、无前缀随机长密钥、未过校验位的证件/卡号，以及 QQ/验证码/学号/工号"
      checked={privacy.strictMode}
      onChange={(strictMode) => patchPrivacy({ strictMode })}
    />

    <ToggleRow
      title="仿形脱敏（密钥保持原格式）"
      description="将 sk-proj-xxxx 替换为相同前缀与长度的假密钥，不破坏代码格式校验，AI 也不会追问占位符"
      checked={privacy.shapePreserving}
      onChange={(shapePreserving) => patchPrivacy({ shapePreserving })}
    />

    <ToggleRow
      title="同时对 AI 回复进行脱敏检测与记录"
      description="检查模型回复与思考内容中的敏感信息并写入脱敏记录，且在后续轮次中自动记住并继续脱敏（仅存内存，刷新清空）"
      checked={privacy.redactAiReplies ?? true}
      onChange={(redactAiReplies) => patchPrivacy({ redactAiReplies })}
    />

    <ToggleRow
      title="AI 回复也在本机屏幕上遮蔽显示"
      description="开启后，模型回复里出现的手机号、密钥、地址等敏感信息在屏幕上也直接显示为占位符"
      checked={Boolean(privacy.maskAiRepliesOnScreen)}
      onChange={(maskAiRepliesOnScreen) => patchPrivacy({ maskAiRepliesOnScreen })}
    />

    <ToggleRow
      title="在回复中自动还原真实内容"
      description="当 AI 在回复里引用占位符或仿形假密钥时，仅在你本机屏幕上还原为原文"
      checked={privacy.restoreInReplies}
      onChange={(restoreInReplies) => patchPrivacy({ restoreInReplies })}
    />

    <div class="grid gap-2 sm:grid-cols-2">
      {#each [{ key: 'maskSecrets' as const, label: 'API Key / 私钥 / 连接串' }, { key: 'maskUuid' as const, label: 'UUID（防拆碎、整串脱敏）' }, { key: 'maskEmail' as const, label: '电子邮箱地址' }, { key: 'maskPhone' as const, label: '手机号 / 国际号 / 座机' }, { key: 'maskIdCard' as const, label: '身份证号（校验位验证）' }, { key: 'maskBankCard' as const, label: '银行卡号（Luhn 校验）' }, { key: 'maskUscc' as const, label: '统一社会信用代码（GB 32100）' }, { key: 'maskIp' as const, label: 'IPv4 / IPv6 / MAC 地址' }, { key: 'maskAddress' as const, label: '实体地址 / 收货地址' }] as rule (rule.key)}
        <div
          class="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
          style="border-color: var(--border-subtle); opacity: {privacy.enabled ? 1 : 0.55};"
        >
          <label for={`privacy-rule-${rule.key}`} class="min-w-0 cursor-pointer select-none">
            {rule.label}
          </label>
          <Toggle
            id={`privacy-rule-${rule.key}`}
            checked={privacy[rule.key]}
            disabled={!privacy.enabled}
            class="shrink-0 [&>span]:me-0"
            onchange={(e) => patchPrivacy({ [rule.key]: e.currentTarget.checked })}
          />
        </div>
      {/each}
    </div>

    <div class="grid gap-3 pt-1 sm:grid-cols-2">
      <div>
        <label for="privacy-custom-terms" class="mb-1 block text-xs" style="color: var(--text-secondary);">
          自定义敏感词（每行或逗号分隔）
        </label>
        <textarea
          id="privacy-custom-terms"
          rows={3}
          disabled={!privacy.enabled}
          value={privacy.customTerms}
          oninput={(e) => patchPrivacy({ customTerms: e.currentTarget.value })}
          placeholder="公司内部项目名、真实姓名、服务器密码..."
          class="w-full resize-y rounded-xl border px-3 py-2 text-xs outline-none disabled:opacity-55"
          style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
        ></textarea>
      </div>
      <div>
        <label for="privacy-allow-list" class="mb-1 block text-xs" style="color: var(--text-secondary);">
          永不脱敏白名单（每行或逗号分隔）
        </label>
        <textarea
          id="privacy-allow-list"
          rows={3}
          disabled={!privacy.enabled}
          value={privacy.allowList}
          oninput={(e) => patchPrivacy({ allowList: e.currentTarget.value })}
          placeholder="example.com、测试 ID、公开示例密钥..."
          class="w-full resize-y rounded-xl border px-3 py-2 text-xs outline-none disabled:opacity-55"
          style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
        ></textarea>
      </div>
    </div>

    <div>
      <label for="privacy-custom-regex" class="mb-1 block text-xs" style="color: var(--text-secondary);">
        自定义正则规则（每行一条，格式：<code>标签 = 正则表达式</code>）
      </label>
      <textarea
        id="privacy-custom-regex"
        rows={2}
        disabled={!privacy.enabled}
        value={privacy.customRegex}
        oninput={(e) => patchPrivacy({ customRegex: e.currentTarget.value })}
        placeholder="ORDER_ID = ORD-\d{8}-\d{4}"
        class="w-full resize-y rounded-xl border px-3 py-2 font-mono text-xs outline-none disabled:opacity-55"
        style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
      ></textarea>
    </div>
  </section>

  <section class="space-y-2.5 border-t pt-4" style="border-color: var(--border-subtle);">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
        脱敏效果实时预览
      </h3>
      <span class="text-[11px]" style="color: var(--accent);">
        已遮蔽 {preview.total} 项
      </span>
    </div>

    {#if countEntries.length > 0}
      <div class="flex flex-wrap gap-1.5">
        {#each countEntries as [cat, count] (cat)}
          <span
            class="rounded-md px-2 py-0.5 font-mono text-[10px]"
            style="background-color: var(--accent-soft); color: var(--accent);"
          >
            {cat} ×{count}
          </span>
        {/each}
      </div>
    {/if}

    <textarea
      rows={3}
      value={sampleText}
      oninput={(e) => (sampleText = e.currentTarget.value)}
      class="w-full resize-y rounded-xl border px-3 py-2 text-xs outline-none"
      style="background-color: var(--bg-app); border-color: var(--border-strong); color: var(--text-primary);"
    ></textarea>
    <div class="flex flex-wrap gap-1.5">
      {#each [{ label: 'UUID', text: 'traceId=550e8400-e29b-41d4-a716-446655440000' }, { label: '英文+手机', text: 'callme13812345678 / +86 139-8765-4321' }, { label: '密钥与加粗密码', text: 'OPENAI_API_KEY=sk-proj-1234567890abcdefghijkl\n- **密码：** MySecret@99\n私钥: 0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' }, { label: 'IP/IPv6/MAC', text: '内网 10.2.3.4，IPv6 2001:db8::1，网卡 00:1A:2B:3C:4D:5E，本机 127.0.0.1' }, { label: '实体地址', text: '收货地址：上海市浦东新区世纪大道100号环球金融中心2801室' }] as preset (preset.label)}
        <button
          type="button"
          onclick={() => (sampleText = preset.text)}
          class="cursor-pointer rounded-lg border px-2 py-1 text-[10px] transition hover:bg-[var(--bg-hover)]"
          style="border-color: var(--border-subtle); color: var(--text-secondary);"
        >
          试：{preset.label}
        </button>
      {/each}
    </div>
    <div
      class="rounded-xl border px-3 py-2.5 text-xs leading-relaxed break-words whitespace-pre-wrap"
      style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary);"
    >
      <div class="mb-1 text-[10px] font-medium opacity-70">实际发往模型厂商的内容：</div>
      <div style="color: var(--text-primary);">{preview.redacted}</div>
    </div>
  </section>

  <section class="space-y-2.5 border-t pt-4" style="border-color: var(--border-subtle);">
    <h3 class="text-xs font-semibold tracking-wide uppercase" style="color: var(--text-muted);">
      内置安全防护（针对同类客户端历史漏洞）
    </h3>
    <div
      class="space-y-2 rounded-2xl border p-4 text-[11px] leading-relaxed"
      style="background-color: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary);"
    >
      <div>• <strong>零自定义协议 / 零命令执行</strong>：杜绝点击恶意链接触发远程代码执行（RCE）。</div>
      <div>
        • <strong>严格链接与图片白名单</strong>：Markdown 仅放行 <code>http/https/mailto</code> 链接与常见位图，拦截
        <code>javascript:</code> / SVG 脚本注入。
      </div>
      <div>
        • <strong>本地加密存储 API Key 与自定义敏感词</strong>：使用 WebCrypto AES-GCM 256（不可导出密钥存
        IndexedDB），<code>localStorage</code> 全程 0 毫秒明文落盘，备份默认不导出 Key。
      </div>
      <div>
        • <strong>主页面与预览双层 CSP</strong>：生产构建启用严格内容安全策略；HTML
        预览默认断网沙盒，即使手动放行联网也仅限 HTTPS 并封禁本机/内网请求。
      </div>
      <div>
        • <strong>不加载外部跟踪与 CDN</strong>：图标、公式、高亮与字体全部本地打包，不向第三方上报数据。
      </div>
      <div>
        • <strong>文本附件同步脱敏</strong>：上传的 TXT / MD / 代码文件内容同样会经过本地脱敏规则后再发送。
      </div>
    </div>
  </section>
</div>
