<div align="center">
  <img src="static/aichat-logo.png" alt="AiChat Logo" width="112" />
  <h1>AiChat</h1>
  <p><strong>简约、安静、本地、便携。</strong></p>

  <p>
    <a href="https://github.com/GitCourser/AiChat/releases/latest">
      <img src="https://img.shields.io/github/v/release/GitCourser/AiChat?style=flat-square&color=3f7d58" alt="最新版本" />
    </a>
    <img src="https://img.shields.io/badge/BYOK-纯本地-2563eb?style=flat-square" alt="纯本地 BYOK" />
    <img src="https://img.shields.io/badge/便携-data%2F-10b981?style=flat-square" alt="便携数据目录" />
    <img src="https://img.shields.io/badge/统计追踪-零上报-10b981?style=flat-square" alt="零上报" />
  </p>
</div>

---

**AiChat** 是一款专为自带 API Key（BYOK）用户打造的**轻盈、安静、隐私优先、完全便携**的本地多模型 AI 聊天客户端。

只运行一个 `AiChat.exe` 即可聊天：没有强制登录，没有内嵌中转推广，也没有数据上报。所有会话、设置与密钥都保存在可执行文件同目录的 `data/` 文件夹中，整个目录可以随手拷走。

---

## 界面预览

### 纯净对话 & 深度思考折叠

支持亮/暗/跟随系统主题，内置官方模型图标、自动折叠的思考计时框、隐私脱敏徽章与会话内搜索。

![AiChat 纯净对话界面](docs/screenshots/chat.png)

### 本地隐私脱敏 & 对比记录

每条请求离开发往厂商前自动脱敏，并在本地生成统计看板与左右对照 diff 记录（左侧遮蔽预览，右侧实际发往厂商的仿形假密钥/占位符），同时支持检测 AI 回复并本地还原。

![AiChat 本地隐私脱敏统计看板](docs/screenshots/redaction-log.png)

![AiChat 本地隐私脱敏左右对照 diff 视图](docs/screenshots/redaction-diff.png)

---

## 基本情况

| 维度         | AiChat                                             |
| :----------- | :------------------------------------------------- |
| **运行方式** | 只需 `AiChat.exe`，无需安装、直接运行              |
| **数据目录** | 完全便携：全部数据位于 exe 同目录 `data/`          |
| **隐私脱敏** | 发送前本地可逆脱敏 + 仿形假密钥 + 可视化 diff 日志 |
| **安全防护** | WebCrypto `AES-GCM 256` 密钥库、双层 CSP、本地代理 |
| **多语言**   | 简体中文 · 繁體中文 · English · 日本語 · 한국어    |

---

## 核心功能

### 多协议直连与内置代理

- **四协议原生支持**：OpenAI Chat（`/chat/completions`）、OpenAI Response（`/responses`）、Anthropic Claude、Google Gemini
- **更稳的兼容性**：自动 `/v1` 回退、Base URL 协议头补全、供应商级自定义请求头、响应头/流空闲超时保护、HTTP 400 未知参数自动降级重试
- **内置本地代理**：自动读取 Windows 系统代理或环境变量，支持自定义 HTTP / HTTPS / SOCKS5 代理、绕过规则与一键连通性测试

### 本地隐私脱敏

- 自动识别并遮蔽：**API Key、私钥、数据库连接串、JWT、Bearer 令牌、UUID、手机号、邮箱、身份证（校验位）、银行卡（Luhn）、统一社会信用代码（GB 32100）、IPv4/IPv6/MAC、实体地址**，以及自定义敏感词与正则规则
- 支持**仿形脱敏**、**跨轮内存记忆**、**AI 回复与思考内容同步检测**、**本机自动还原**
- 独立 **脱敏记录** 看板：按天统计图表、分类筛选与左右对照 diff 视图

### 顺手的纯聊天体验

- 流式输出 + **思考过程自动折叠与实时计时** + **5 档推理强度滑块**
- 模型级 **「支持看图 / 支持深度思考」手动开关**
- **会话内搜索（`Ctrl+F`）**、**按会话保存草稿**、**编辑支持「仅保存 / 保存并重发」**、**换模型重试**、**对话分叉**、**双击 `Esc` 防误触停止**、**长对话分页加载**
- **Markdown**（可选保留单次换行）、**LaTeX 公式**、**代码高亮**、**HTML/SVG 沙盒预览**
- 附件支持：位图图片、文本/代码文件、**ZIP 压缩包**、**文件夹**
- **8 种本地合成轻柔完成提示音**
- **内置更新检查**：可手动查询官方 GitHub Releases 最新版本；开启「自动检查更新」后，启动时及每 6 小时静默检查一次（默认关闭）
- **可选托盘图标**：默认关闭；在「关于与更新」中开启后，关闭主窗口会隐藏到托盘，可从托盘菜单新建对话、打开设置或退出，未开启时关闭主窗口直接退出应用

---

## 快速开始

### Windows 10 / 11（64 位）

前往 [GitHub Releases](https://github.com/GitCourser/AiChat/releases/latest) 下载：

- **`AiChat_<版本>_x64.zip`** — 免安装便携包，解压后双击 `AiChat.exe` 直接运行

> **提示：**
>
> - 需要 **Windows 10 / 11（64 位）**，依赖系统自带的 WebView2。
> - 首次运行会在 `AiChat.exe` 同目录自动创建 `data/` 目录，用于存放设置、会话、密钥、缓存等全部数据。

### 从源码构建

```bash
git clone https://github.com/GitCourser/AiChat.git
cd AiChat
npm install
npm run tauri build
```

> 版本发布：执行 `npm version patch`（或 `minor` / `major`）会更新 `package.json`、`package-lock.json`、`src-tauri/Cargo.toml` 与 `src-tauri/Cargo.lock`，但不会自动提交或打 tag；确认变更后手动提交，并创建 `v<版本号>` tag 以触发发布工作流。前端界面和 Tauri 应用版本都从 `package.json` 读取。

> Debian 必备包: pkg-config libglib2.0-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-1

---

## 项目结构

```text
AiChat/
├── src/                        # SvelteKit 前端源码
│   ├── routes/                 # 页面入口（+layout.svelte、+page.svelte，关闭 SSR）
│   ├── store/                  # 全局状态（Svelte 5 runes 实现于 chatStore.svelte.ts）
│   ├── lib/
│   │   ├── components/         # 界面组件
│   │   │   └── settings/       # 设置弹窗各标签页
│   │   ├── api.ts              # 多协议请求与流式输出
│   │   ├── privacy.ts          # 本地隐私脱敏与还原
│   │   ├── keyVault.ts         # WebCrypto AES-GCM 密钥库
│   │   ├── mediaGen.ts         # 图片 / 视频生成
│   │   ├── webSearch.ts        # 联网搜索
│   │   ├── i18n.ts             # 多语言
│   │   └── ...                 # 导出、记忆、用量统计、提示音等
│   ├── types.ts                # 全局类型定义
│   ├── app.css                 # 全局样式（Tailwind CSS）
│   └── app.html                # HTML 模板
├── src-tauri/                  # Tauri 桌面端（Rust）
│   ├── src/
│   │   ├── lib.rs              # 内嵌代理流、系统代理探测、托盘与预览沙盒命令
│   │   └── main.rs             # 程序入口
│   ├── capabilities/           # 桌面端权限配置
│   ├── icons/                  # 应用图标
│   ├── Cargo.toml
│   └── tauri.conf.json
├── static/                     # 静态资源（Logo 等）
├── docs/screenshots/           # README 截图
├── .github/workflows/          # 发布构建工作流
├── package.json
├── vite.config.ts
└── tsconfig.json
```

`data/` 数据目录与 `build/`、`src-tauri/target/` 等构建产物在运行或构建时生成，不纳入版本控制。

---

## 常用快捷键

| 快捷键     | 功能               |
| :--------- | :----------------- |
| `Ctrl + N` | 新建对话           |
| `Ctrl + K` | 搜索侧边栏对话     |
| `Ctrl + F` | 搜索当前对话内容   |
| `Ctrl + B` | 折叠 / 展开侧边栏  |
| `Ctrl + ,` | 打开设置           |
| 双击 `Esc` | 停止生成（防误触） |

---

## 安全设计

- **完全便携**：所有应用数据统一写入 exe 同目录 `data/`，不在用户目录生成额外文件夹
- **零明文 `localStorage` 落盘**：API Key 与自定义敏感词均通过 WebCrypto `AES-GCM 256` 加密（不可导出密钥存 `IndexedDB`）
- **Gemini Key 走请求头**：使用 `x-goog-api-key`，不放进 URL 查询参数
- **双层 CSP 隔离**：生产包启用严格 CSP；HTML/SVG 预览默认完全断网沙盒，手动放行联网也仅限 HTTPS，封禁本机/内网 `http://`、`file:`、`ws:` 与表单提交
- **备份默认不导出 Key**：JSON 备份默认剥离 API Key；导入前校验来源并二次确认，默认保留当前已有密钥
- **更新检查仅访问官方 GitHub 仓库**：只查询最新版本号，不自动下载或执行文件

> 请**不要**在源码中写死任何 API Key；若导出含 Key 的备份文件，请妥善私下保管（`aichat-backup-*.json` 已加入 `.gitignore`）。

---

## 感谢

基于 [NoriLess](https://github.com/crazyxw6/NoriLess) 二开。

## 开源协议

MIT License。
