<div align="center">
  <img src="images/banners/banner-1400x560.jpg" alt="评论洞察横幅，图标以青绿色对话气泡和放大镜为主" width="100%" />
</div>

<div align="center">

# 评论洞察 (Comments Insight)

从受支持的网页中提取评论和回复，用你配置的 AI 服务找出常见话题和情绪倾向，并生成可导出的 HTML 报告。

[English](README.md) · **简体中文** · [隐私政策](PRIVACY.zh-CN.md)

[![Chrome 网上应用店](https://img.shields.io/badge/Chrome%20网上应用店-安装-blue?logo=googlechrome)](https://chromewebstore.google.com/detail/comments-insight/dabladpkeglokmgppgicnbnajlipgfap) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org/) [![React](https://img.shields.io/badge/React-19.2-61dafb)](https://react.dev/) [![Vite](https://img.shields.io/badge/Vite-6.4-646cff)](https://vitejs.dev/) [![CRXJS](https://img.shields.io/badge/CRXJS-2.4-000000)](https://crxjs.dev/vite-plugin/)

</div>

## 📚 目录

- [评论洞察 (Comments Insight)](#评论洞察-comments-insight)
  - [📚 目录](#-目录)
  - [🔎 概览](#-概览)
  - [📸 演示截图](#-演示截图)
  - [✨ 核心功能](#-核心功能)
  - [🔑 API 密钥安全说明](#-api-密钥安全说明)
  - [🧱 架构设计](#-架构设计)
  - [📦 项目结构](#-项目结构)
  - [🚀 快速开始](#-快速开始)
    - [从 Chrome 网上应用店安装](#从-chrome-网上应用店安装)
    - [从 GitHub 发布页安装](#从-github-发布页安装)
    - [从源码构建](#从源码构建)
  - [🧭 使用方法](#-使用方法)
    - [配置 AI 服务](#配置-ai-服务)
    - [使用扩展](#使用扩展)
  - [⚙️ 配置说明](#️-配置说明)
  - [🧰 技术栈](#-技术栈)
  - [🛠️ 开发命令](#️-开发命令)
  - [🤝 贡献指南](#-贡献指南)
  - [📝 开源协议](#-开源协议)

## 🔎 概览

- 基于 Manifest V3 的 Chrome 扩展，包含 Popup、选项页、历史记录和日志视图。
- 使用 Vite、React、TypeScript 和 `@crxjs/vite-plugin` 构建。
- 结合站点规则与 AI 辅助选择器配置提取评论和嵌套回复，展示实时分析进度，并生成 Markdown 分析和可视化 HTML 报告。
- 使用 Dexie 驱动的 IndexedDB 保存历史记录，支持轻量元数据分页与搜索，并在本地保存任务和日志。

## 📸 演示截图

<a href="images/screenshots/zh-CN/00-cover.jpg">
  <img src="images/screenshots/zh-CN/00-cover.jpg" alt="仰望 U9 Xtreme 极速测试的评论议题，以及内置评论提取规则的六个平台" width="100%" />
</a>

下方用 YOUCAR 仰望 U9 Xtreme 极速测试视频展示如何归纳讨论。评论节选已匿名转述，分析与看板依据原始导出整理。 [原视频](https://www.youtube.com/watch?v=uxdE0I-VaFc)

<table>
  <tr>
    <td width="50%">
      <a href="images/screenshots/zh-CN/01-analysis.jpg">
        <img src="images/screenshots/zh-CN/01-analysis.jpg" alt="深色主题下的 AI 分析，归纳观众对车手安全、撞击速度和高速稳定性的讨论" />
      </a>
    </td>
    <td width="50%">
      <a href="images/screenshots/zh-CN/02-collect.jpg">
        <img src="images/screenshots/zh-CN/02-collect.jpg" alt="并排展示提取评论的浅色和深色扩展弹窗" />
      </a>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="images/screenshots/zh-CN/03-comments.jpg">
        <img src="images/screenshots/zh-CN/03-comments.jpg" alt="浅色主题下搜索和排序已保存的评论，并展开一条回复" />
      </a>
    </td>
    <td width="50%">
      <a href="images/screenshots/zh-CN/04-export.jpg">
        <img src="images/screenshots/zh-CN/04-export.jpg" alt="动态看板与导出选项，支持 Markdown 分析、HTML 报告和 CSV 评论" />
      </a>
    </td>
  </tr>
</table>

## ✨ 核心功能

- 🧲 **评论提取**。使用内置或自定义站点规则收集评论和嵌套回复，并将评论、回复和帖子正文中的内联表情图片还原为可读文本，使纯表情讨论也能被保留用于搜索、CSV 导出与 AI 分析。AI 辅助生成的规则会先在当前页面验证选择器，再保存。弹窗显示提取进度，来源页面变化时，提取任务会停止。
- 🧠 **AI 分析**:
  - **大规模并发处理**: 自动对长评论流进行分批处理，支持多达 3 个并发请求，大幅提升分析速度。
  - **流式响应**: 支持 Chat Completions、OpenAI Responses 和 Anthropic Messages 流式输出，通过响应活动刷新超时计时，并在弹窗和历史记录操作中显示实时接收进度。
  - **思考过程过滤**: 自动识别并移除 DeepSeek 等推理模型产生的 `<think>` 标签，确保报告内容纯净。
  - **无效输出防护**: 空模型响应会被拒绝并重试；格式损坏或未完整结束的流式响应会报错，不会保存为成功报告。
  - 全方位报告：包含情感分布、热门评论、核心议题和互动分析。
  - **动态可视化报告**（默认开启）：通过第二次模型调用生成 HTML 仪表盘，移除脚本、表单、框架、事件处理器和外部 URL 后，在禁止联网的沙箱中渲染静态结果。
  - 分析和报告的默认提示词随界面语言切换。两种模板都可以编辑或恢复为默认值。
- 🧩 **爬虫配置**:
  - 可按站点添加、编辑、导入或导出规则。点击**生成配置**可让 AI 辅助生成新规则。
  - 可视化选择器验证与性能缓存。
  - **定时检查规则更新**: 默认每 24 小时检查 GitHub（`default_rules.json`）是否有新规则（可在选项页配置频率或开关），发现更新时通过扩展徽标、Popup 横幅、选项页标签徽标/横幅及桌面通知提醒，并支持直达差异预览同步。
- 🗂️ **历史与日志**:
  - **Token 消耗统计**: 在本地记录 Token 用量统计，帮助掌握使用成本。
  - 使用 IndexedDB 保存历史记录，并通过元数据分页和搜索提升列表浏览性能。
  - 对 AI/系统日志进行敏感信息清洗，并提供本地调试查看工具。
  - 按标题或 URL 搜索历史记录；可在单条记录中搜索评论，并按时间、点赞数或回复数排序。
- 🌐 **多语言支持**。在扩展选项中可选择简体中文、繁体中文、英语、日语、韩语、法语、葡萄牙语（葡萄牙）或西班牙语。
- 🎨 **外观**。浅色主题采用暖纸色，深色主题采用炭灰色。可在 **选项 → 扩展设置 → 基本设置 → 主题** 中选择 **浅色**、**深色**或**跟随系统**。
- 🛠️ **开发者模式**: 可开启 AI 日志详细视图和选择器测试工具。

## 🔑 API 密钥安全说明

API 密钥以加密形式保存在扩展的本地存储中。用于加密的数据也存于同一浏览器配置文件中，能访问该配置文件的人有可能恢复密钥。导出的设置不包含 API 密钥。在选项页或通过导入切换到不同端点时，扩展会清空旧密钥和模型，并接受为新端点明确填写或导入的新值。只切换协议或改用等价地址时会保留原值。

执行 AI 操作时，扩展会将凭证及该操作所需的数据直接发送到你配置的端点。远程端点须使用 HTTPS，本地回环地址上的开发服务可使用 HTTP。扩展会拒绝重定向，请填写最终的 API URL。 [隐私政策](PRIVACY.zh-CN.md)

## 🧱 架构设计

- **Background（后台）**: Service Worker 先执行数据迁移，再初始化 `TaskManager`，统一处理流式 `AIService` 调用，通过 `CrawlingConfigUpdateService` 与 `chrome.alarms` 调度 GitHub 默认规则定时检查，并通过 `ServiceContainer` 注入的 Store 持久化数据。UI 使用 `START_*` 消息创建任务，后台任务再向内容脚本发送经过验证的 `RUN_*` 命令。
- **Content Scripts（内容脚本）**: 只接受经过验证的内容端命令，执行可取消的 DOM 遍历和 `MutationObserver` 交互，并把提取或配置结果返回后台任务。
- **Popup（弹窗）**: 控制中心，用于触发任务、查看页面状态、监控细粒度实时进度以及展示爬取规则更新提示横幅。
- **Options（选项）**: 选择 AI 服务商预设，配置协议、模型、提示词、爬虫规则，以及配置自动爬取规则更新检查与差异预览同步。
- **History（历史）**: 浏览基于 Dexie 保存的提取记录、重新分析、监控流式进度并导出经过清洗的报告。
- **Sandbox（沙箱）**: 禁止联网的不透明源 iframe；对模型生成的 HTML 进行清洗，只渲染静态 HTML/CSS，不具备 `chrome.*` API 或扩展页面权限。

## 📦 项目结构

```
src/
  background/            # Service Worker（TaskManager、AIService、CrawlingConfigUpdateService 等）
    ai/                  # AI 辅助：CommentAnalyzer、PromptBuilder、TimestampNormalizer
    handlers/            # 消息处理器：extraction、analysis、config、history、settings、task、misc
    storage/             # Dexie/chrome.storage 存储 + DataMigrator
  content/               # 内容脚本
    handlers/            # 消息处理器：extraction、config-generation、dom、tools
    prompts.ts           # 随内容脚本打包的规则生成提示词
    strategies/          # ConfiguredStrategy、AIConfigGenerator
    utils/               # abort、selector-rule、text-extract（表情还原）
  popup/                 # 扩展弹窗 UI
  options/               # 选项页：设置与爬取配置
  history/               # 历史页：浏览与重新分析
  logs/                  # 调试日志查看器
  sandbox/               # 沙箱页：渲染 LLM 生成的动态报告
  config/
    constants/           # 按主题分文件的常量（ai、dom、extraction、timing、ui 等）
    default_rules.json   # 默认爬取规则
  components/            # 共用 UI 组件（Toast、ConfirmDialog）
  hooks/                 # 共用 React Hooks（useTheme、useToast、useConfirm）
  utils/                 # 共用工具（Logger、Export、validation、tokenizer 等）
  types/                 # TypeScript 类型定义
  locales/               # 扩展界面的八套语言资源
  styles/                # 全局 CSS（含 Tailwind）
vite.config.ts          # 构建配置
vitest.config.ts        # 测试配置
```

## 🚀 快速开始

### 从 Chrome 网上应用店安装

**[📦 从 Chrome 网上应用店安装 →](https://chromewebstore.google.com/detail/comments-insight/dabladpkeglokmgppgicnbnajlipgfap)**

Comments Insight 需要 Chrome 116 或更高版本。在商店页面点击 **添加至 Chrome** 即可安装扩展。

### 从 GitHub 发布页安装

1. 在 [GitHub 最新发布页](https://github.com/cyber-tao/comments-insight/releases/latest) 下载并解压 `extension.zip`。
2. 打开 `chrome://extensions`，启用 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择包含 `manifest.json` 的解压目录。将扩展固定到工具栏后，即可从工具栏打开弹窗。

### 从源码构建

使用 Node.js 22.12 及以上版本。项目使用 Bun 1.4.4。

在仓库根目录运行以下命令。

```bash
bun install --frozen-lockfile
bun run build
```

打开 `chrome://extensions` 并启用 **开发者模式**，通过 **加载已解压的扩展程序** 选择 `dist`。开发时可用 `bun run dev` 启动热更新。内容脚本及其依赖变更后会重新生成独立脚本，已注入脚本的网页需要刷新后再操作。

## 🧭 使用方法

### 配置 AI 服务

AI 辅助生成规则、评论分析和可视化报告支持 OpenAI Chat Completions、OpenAI Responses 和 Anthropic Messages 三种 API 协议。

1. 从工具栏的扩展菜单打开 **选项**，进入 **AI 模型**。
2. 选择**服务商预设**（OpenAI、Anthropic、Gemini、DeepSeek 或 OpenRouter），也可选择**自定义**并填写 **API URL** 和 **API 协议**。预设会填写地址与协议；切换端点会清空原来的密钥和模型。Gemini 使用其 OpenAI 兼容接口。
3. 如果服务要求认证，填入 **API 密钥**。输入模型 ID，或点击 **获取可用模型** 后选择。即使列表获取失败或不包含目标模型，仍可手动输入。Anthropic 使用工作空间范围的 API 密钥。
4. 点击 **测试模型**。测试成功表示扩展可以调用已配置的模型。

扩展保留一套当前配置，旧配置升级后继续使用 Chat Completions。请求不发送 `temperature`、`top_p` 或 `top_k`，采样行为由服务商默认值决定。

### 使用扩展

1. 打开有评论的帖子或视频，点击扩展图标。
2. 已有站点规则时，点击**提取评论**在本地采集。没有匹配规则时，可在选项页添加或导入规则，也可点击**生成配置**，将站点主机名和经过筛选的页面结构样本交给 AI 生成规则。保存后再点击**提取评论**。规则丢失或读取失败会停止提取。可选的时间标准化会单独调用 AI。若扩展后台重启后无法核实原规则版本，请重新生成规则。
3. 提取完成后，点击 **查看评论** 浏览保存的讨论。配置了 AI 服务后，可点击 **分析评论** 生成报告。
4. 打开 **历史记录** 查找保存的结果。评论可导出为 CSV，分析结果可导出为 Markdown，可视化报告可导出为 HTML。历史记录保留最近 200 条。未采集到评论时，可以等页面加载完成后重新提取或检查站点规则。搜索会统计命中的回复并展开所在讨论串。

## ⚙️ 配置说明

- **AI 模型**。根据所用服务配置服务商、协议、端点、模型 ID、上下文长度和输出 Token 上限。
- **DOM 分析**。`maxDepth` 控制 AI 生成规则时检查页面结构的深度。导入旧设置时仍可读取原有深度字段。
- **提示词**: 可通过 `{comments_data}`, `{post_content}` 等占位符自定义分析逻辑。
- **爬取配置更新**: 在 **选项 → 爬取配置** 中可开关自动检查、设置检查间隔（12 小时 / 24 小时 / 7 天）、手动检查并预览远程规则差异。同步不会恢复已禁用的内置规则。旧版验证标记若无法与当前规则对应，重新验证后才会显示。其他页面修改规则后，可先比较草稿和最新版本，再决定如何保存。
- **开发者模式**: 开启后可在弹窗中查看“AI 日志”和选择器测试工具。

## 🧰 技术栈

- **框架**: React 19.2, Vite 6.4
- **语言**: TypeScript 5.9（严格模式）
- **样式**: TailwindCSS 3.4（支持暗色模式）
- **扩展协议**: Manifest V3, CRXJS 2.4
- **国际化**: i18next 25.6 + react-i18next 16.5
- **Markdown**: react-markdown 10.1 + remark-gfm 4.0
- **存储**: Dexie 4.4 + IndexedDB
- **测试**: Vitest 4.1 单元测试 + [E2E 测试](docs/e2e-testing.md)（Puppeteer 25.17）
- **代码质量**: ESLint 9.39 + Prettier 3.6

## 🛠️ 开发命令

- `bun run dev`: 启动开发服务器（支持 HMR）
- `bun run build`: 正式打包构建（TypeScript 检查 + Vite 构建）
- `bun run preview`: 预览生产构建
- `bun run package`: 构建并打包发布（生成 .zip）
- `bun run typecheck`: 执行 TypeScript 类型检查
- `bun run lint`: 运行 ESLint 并检查本地化覆盖情况
- `bun run i18n:check`: 检查八套界面翻译和 Chrome 扩展元数据
- `bun run lint:fix`: 执行代码检查并自动修复
- `bun run format`: 使用 Prettier 格式化代码
- `bun run format:check`: 使用 Prettier 检查格式
- `bun run test`: 运行单元测试
- `bun run test:coverage`: 运行测试并强制执行覆盖率阈值
- `bun run test:e2e`: 使用本地浏览器和测试页面验证已构建的扩展
- `bun run version:check`: 校验 package、manifest 和发布 tag 的版本一致性
- `bun run audit`: 检查生产依赖中的高危安全问题

## 🤝 贡献指南

欢迎在 [GitHub Issues](https://github.com/cyber-tao/comments-insight/issues)反馈问题或提出功能建议。提交代码变更前，请运行 `bun run version:check`、`bun run format:check`、`bun run typecheck`、`bun run lint`、`bun run test:coverage` 和 `bun run build`。运行 `bun run test:e2e` 的方法见[浏览器端到端测试指南（英文）](docs/e2e-testing.md)。

## 📝 开源协议

[MIT 许可证](LICENSE)
