<div align="center">
  <img src="images/banners/banner-1400x560.jpg" alt="Comments Insight banner with its teal speech bubble and magnifying glass icon" width="100%" />
</div>

<div align="center">

# Comments Insight

Extract comments and replies from supported webpages. Use your configured AI service to identify recurring topics and sentiment, then export a visual report as HTML.

**English** · [简体中文](README.zh-CN.md) · [Privacy Policy](PRIVACY.md)

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-blue?logo=googlechrome)](https://chromewebstore.google.com/detail/comments-insight/dabladpkeglokmgppgicnbnajlipgfap) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org/) [![React](https://img.shields.io/badge/React-19.2-61dafb)](https://react.dev/) [![Vite](https://img.shields.io/badge/Vite-6.4-646cff)](https://vitejs.dev/) [![CRXJS](https://img.shields.io/badge/CRXJS-2.4-000000)](https://crxjs.dev/vite-plugin/)

</div>

## 📚 Table of Contents

- [Comments Insight](#comments-insight)
  - [📚 Table of Contents](#-table-of-contents)
  - [🔎 Overview](#-overview)
  - [📸 Screenshots](#-screenshots)
  - [✨ Features](#-features)
  - [🔑 API Key Security Note](#-api-key-security-note)
  - [🧱 Architecture](#-architecture)
  - [📦 Project Structure](#-project-structure)
  - [🚀 Quick Start](#-quick-start)
    - [Install from Chrome Web Store](#install-from-chrome-web-store)
    - [Install the GitHub Release](#install-the-github-release)
    - [Build from Source](#build-from-source)
  - [🧭 Usage](#-usage)
    - [Configure an AI Service](#configure-an-ai-service)
    - [Using the Extension](#using-the-extension)
  - [⚙️ Configuration](#️-configuration)
  - [🧰 Tech Stack](#-tech-stack)
  - [🛠️ Commands](#️-commands)
  - [🤝 Contributing](#-contributing)
  - [📝 License](#-license)

## 🔎 Overview

- Manifest V3 Chrome extension with multi-page UI: Popup, Options, History, Logs.
- Built with Vite, React, TypeScript, and `@crxjs/vite-plugin`.
- Collects comments and nested replies using site rules with AI-assisted selector setup, streams analysis progress, and produces Markdown analyses and visual HTML reports.
- Persists history in Dexie-backed IndexedDB with lightweight metadata paging and search, plus local task/log storage.

## 📸 Screenshots

<a href="images/screenshots/en-US/00-cover.jpg">
  <img src="images/screenshots/en-US/00-cover.jpg" alt="Topics from the Yangwang U9 Xtreme speed test and six platforms with built-in comment extraction rules" width="100%" />
</a>

The screenshots follow the discussion on YOUCAR’s Yangwang U9 Xtreme speed-test video. Comment excerpts are anonymized paraphrases, and the analysis and dashboard are adapted from the original exports. [Source video](https://www.youtube.com/watch?v=uxdE0I-VaFc)

<table>
  <tr>
    <td width="50%">
      <a href="images/screenshots/en-US/01-analysis.jpg">
        <img src="images/screenshots/en-US/01-analysis.jpg" alt="Dark theme analysis of viewer discussions about driver safety, impact speed, and stability" />
      </a>
    </td>
    <td width="50%">
      <a href="images/screenshots/en-US/02-collect.jpg">
        <img src="images/screenshots/en-US/02-collect.jpg" alt="Light and dark extension popups showing comment collection side by side" />
      </a>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="images/screenshots/en-US/03-comments.jpg">
        <img src="images/screenshots/en-US/03-comments.jpg" alt="Saved comments in the light theme with search, sorting, and an expanded reply" />
      </a>
    </td>
    <td width="50%">
      <a href="images/screenshots/en-US/04-export.jpg">
        <img src="images/screenshots/en-US/04-export.jpg" alt="Visual dashboard and export options for Markdown analysis, HTML reports, and CSV comments" />
      </a>
    </td>
  </tr>
</table>

## ✨ Features

- 🧲 **Comment extraction.** Use built-in or custom site rules to collect comments and nested replies. Inline emoji images in comments, replies, and post content are restored as readable text so emoji-only discussions are preserved for search, CSV export, and AI analysis. AI-assisted rule generation checks selectors against the page before saving them. The popup shows progress, and extraction tasks stop if their source page changes.
- 🧠 **AI Analysis**:
  - **Scalable Processing**: Automatically batches large comment sets with concurrency control (up to 3 concurrent requests) to handle long threads efficiently.
  - **Streaming Responses**: Streams Chat Completions, OpenAI Responses, and Anthropic Messages output, keeps long requests alive with activity-based timeouts, and shows live receiving progress in Popup and History actions.
  - **Thought Filtering**: Supports reasoning models (like DeepSeek) by automatically stripping `<think>` tags from output for clean reports.
  - **Invalid Output Guard**: Empty model responses are rejected and retried. Malformed or incomplete streams fail instead of being stored as successful reports.
  - Comprehensive reports including Sentiment Distribution, Hot Comments, Top Discussed, and Interaction Analysis.
  - **Dynamic Visual Reports** (enabled by default): generates a visual HTML dashboard through a second model call, strips scripts, forms, frames, event handlers, and external URLs, then renders the static result in a network-blocked sandbox.
  - The default analysis and report prompts follow the selected language. You can edit either template or reset it to the default.
- 🧩 **Scraper Config**:
  - Add, edit, import or export site rules. Choose **Generate Config** to ask your model for a new rule.
  - Visual selector validation and caching for performance.
  - **Scheduled Rule Update Checks**: Periodically checks GitHub (`default_rules.json`) for updates (enabled by default every 24 hours; configurable or toggleable in Options) and alerts via toolbar badge, Popup banner, Options tab badge/banner, and desktop notifications with direct diff-preview sync.
- 🗂️ **History & Logs**:
  - **Token Tracking**: Locally records token usage stats for better cost management.
  - IndexedDB history storage with metadata-only paging and search for fast browsing.
  - Sanitized AI/system logs with local inspection tools for debugging.
  - Search saved records by title or URL; search within a record's comments and sort them by time, likes, or reply count.
- 🌐 **Languages.** English, Simplified Chinese, Traditional Chinese, Japanese, Korean, French, European Portuguese, and Spanish. Choose a language in Options.
- 🎨 **Appearance.** Choose **Light** with warm paper tones, **Dark** with charcoal tones, or **System** to follow your device setting. Find the controls under **Options → Extension Settings → Basic Settings → Theme**.
- 🛠️ **Developer Mode**: Toggle advanced features like AI Logs and Selector Testing tools.

## 🔑 API Key Security Note

API keys are encrypted in local extension storage. The same browser profile holds the encryption material, so anyone with access to that profile can potentially recover the key. Settings exports omit the key. Switching to a different endpoint in Options or an import clears the previous key and model. You can supply new values for the new endpoint. Changing only the protocol or using an equivalent URL keeps the same settings.

The extension sends credentials and any data needed for the requested AI operation directly to your configured endpoint. Remote endpoints require HTTPS. Loopback development endpoints can use HTTP. Enter the final API URL because the extension rejects redirects. [Privacy Policy](PRIVACY.md)

## 🧱 Architecture

- **Background**: The Service Worker runs migrations before initializing `TaskManager`, owns streaming `AIService` calls, schedules periodic GitHub rule checks in `CrawlingConfigUpdateService` via `chrome.alarms`, and persists data through stores injected by `ServiceContainer`. UI requests use `START_*` messages; background jobs send validated `RUN_*` commands to content scripts.
- **Content Scripts**: Accept validated content-only commands, perform abortable DOM traversal and `MutationObserver`-powered interactions, and return extraction/configuration outcomes to the background task.
- **Popup**: Main control center for triggering tasks, viewing page status, monitoring granular real-time progress, and surfacing crawling-rule update banners.
- **Options**: AI provider presets, protocol and model configuration, prompts, scraper management, and automatic crawling-rule update check settings with diff-preview sync.
- **History**: Browses Dexie-backed extraction records, reruns analysis, monitors streaming progress, and exports sanitized reports.
- **Sandbox**: An opaque-origin, network-blocked iframe that sanitizes model-generated HTML and renders only static HTML/CSS without `chrome.*` APIs or extension-page privileges.

## 📦 Project Structure

```
src/
  background/            # Service Worker (TaskManager, AIService, CrawlingConfigUpdateService, ...)
    ai/                  # AI helpers: CommentAnalyzer, PromptBuilder, TimestampNormalizer
    handlers/            # Message handlers: extraction, analysis, config, history, settings, task, misc
    storage/             # Dexie/chrome.storage stores + DataMigrator
  content/               # Content Scripts
    handlers/            # Message handlers: extraction, config-generation, dom, tools
    prompts.ts           # Rule generation prompts bundled into the content chunk
    strategies/          # ConfiguredStrategy and AIConfigGenerator
    utils/               # abort, selector-rule, text-extract (emoji restoration)
  popup/                 # Extension popup UI
  options/               # Options page: settings & scraper configs
  history/               # History page: browsing & re-analysis
  logs/                  # Debug logs viewer
  sandbox/               # Sandboxed page for rendering LLM-generated dynamic reports
  config/
    constants/           # Themed constants (ai, dom, extraction, timing, ui, ...)
    default_rules.json   # Default crawling rules bundle
  components/            # Shared UI components (Toast, ConfirmDialog)
  hooks/                 # Shared React hooks (useTheme, useToast, useConfirm)
  utils/                 # Shared utilities (Logger, Export, validation, tokenizer, ...)
  types/                 # TypeScript definitions
  locales/               # Application translations for eight locales
  styles/                # Global CSS with Tailwind
vite.config.ts          # Build config
vitest.config.ts        # Test config
```

## 🚀 Quick Start

### Install from Chrome Web Store

**[📦 Install from Chrome Web Store →](https://chromewebstore.google.com/detail/comments-insight/dabladpkeglokmgppgicnbnajlipgfap)**

Comments Insight requires Chrome 116 or later. Choose **Add to Chrome** on the store listing to install the extension.

### Install the GitHub Release

1. Download `extension.zip` from the [latest GitHub release](https://github.com/cyber-tao/comments-insight/releases/latest) and extract it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`. Pin the extension to open the popup from the toolbar.

### Build from Source

Use Node.js 22.12 or later. The repository uses Bun 1.4.4.

Run these commands from the repository root.

```bash
bun install --frozen-lockfile
bun run build
```

At `chrome://extensions`, enable **Developer mode** and select `dist` using **Load unpacked**. For live development, use `bun run dev`. It also rebuilds the standalone content script when its dependencies change. Reload pages that already have the script injected before trying a change.

## 🧭 Usage

### Configure an AI Service

AI-assisted rule generation, analysis, and visual reports support OpenAI Chat Completions, OpenAI Responses, and Anthropic Messages endpoints.

1. Open **Options** from the extension's toolbar menu and go to **AI Model**.
2. Choose a **Provider preset** (OpenAI, Anthropic, Gemini, DeepSeek, or OpenRouter), or choose **Custom** and enter the **API URL** and **API protocol**. Presets fill the address and protocol; switching endpoints clears the previous key and model. Gemini uses its OpenAI-compatible API.
3. Enter the service's **API Key** if required. Enter a model ID or select one using **Fetch Available Models**. Manual model IDs remain available even when model discovery fails or the model is not listed. Anthropic uses a workspace-scoped API key.
4. Click **Test Model**. A successful test confirms that the extension can reach the configured model.

The extension keeps one active configuration. Existing configurations retain Chat Completions on upgrade. Sampling parameters (`temperature`, `top_p`, and `top_k`) are omitted so the service uses its defaults.

### Using the Extension

1. Open a post or video with comments and click the extension icon.
2. Select **Extract Comments** to use a built-in or custom rule locally. If there is no matching rule, add or import one in Options, or choose **Generate Config** to send the hostname and a filtered sample of the page structure to your AI service. After saving a rule, select **Extract Comments**. A missing or unreadable rule stops extraction. Optional timestamp normalization uses AI separately. If the background worker restarts during generation and can no longer verify the original rule version, generate the rule again.
3. After extraction finishes, select **View Comments** to see the saved discussion. With an AI service configured, select **Analyze Comments** to generate a report.
4. Open **View History** to find saved results. The extension keeps the latest 200 records. If extraction finds no comments, retry after the page has loaded or check the rule. Search counts matching replies and expands their parent threads. Export comments as CSV, analysis as Markdown, and visual reports as HTML.

## ⚙️ Configuration

- **AI Model.** Configure the provider, protocol, endpoint, model ID, context window, and output token limit to match the service you use.
- **DOM analysis.** `maxDepth` controls how deeply AI rule generation examines page structure. Older depth settings remain readable in imported configurations.
- **Prompts**: Customize labels/placeholders like `{comments_data}`, `{post_content}`, etc.
- **Crawling Config Updates**: Toggle automatic checks, set the check interval (12h / 24h / 7d), check manually, and preview changes in **Options → Crawling Configurations**. Sync keeps disabled built-in rules disabled. If older validation indicators cannot be tied to the current rule version, they reappear after validation. If another page changes a rule, compare the draft with the latest version before saving.
- **Developer Mode**: Enable in Settings to see "View AI Logs" and selector testing tools.

## 🧰 Tech Stack

- **Framework**: React 19.2, Vite 6.4
- **Language**: TypeScript 5.9 (strict mode)
- **Styling**: TailwindCSS 3.4 with dark mode support
- **Extension**: Manifest V3, CRXJS 2.4
- **i18n**: i18next 25.6 + react-i18next 16.5
- **Markdown**: react-markdown 10.1 + remark-gfm 4.0
- **Storage**: Dexie 4.4 backed by IndexedDB
- **Testing**: Vitest 4.1 with unit and [E2E tests](docs/e2e-testing.md) (Puppeteer 25.17)
- **Code Quality**: ESLint 9.39 + Prettier 3.6

## 🛠️ Commands

- `bun run dev`: Start dev server with HMR
- `bun run build`: Production build (TypeScript check + Vite build)
- `bun run preview`: Preview production build
- `bun run package`: Build and package for distribution (.zip)
- `bun run typecheck`: Run TypeScript checks
- `bun run lint`: Run ESLint and verify localization coverage
- `bun run i18n:check`: Check the eight interface catalogs and Chrome metadata
- `bun run lint:fix`: Run ESLint with auto-fix
- `bun run format`: Format code with Prettier
- `bun run format:check`: Check formatting with Prettier
- `bun run test`: Run unit tests
- `bun run test:coverage`: Run tests and enforce coverage thresholds
- `bun run test:e2e`: Run the built extension against the local browser E2E fixture
- `bun run version:check`: Verify package, manifest, and release-tag version consistency
- `bun run audit`: Check high severity production dependency issues

## 🤝 Contributing

Report bugs and request features in [GitHub Issues](https://github.com/cyber-tao/comments-insight/issues). Before submitting a code change, run `bun run version:check`, `bun run format:check`, `bun run typecheck`, `bun run lint`, `bun run test:coverage`, and `bun run build`. See the [browser E2E guide](docs/e2e-testing.md) for `bun run test:e2e`.

## 📝 License

[MIT License](LICENSE)
