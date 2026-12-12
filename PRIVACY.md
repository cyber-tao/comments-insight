# Comments Insight Privacy Policy

Last updated: December 12, 2026

Comments Insight is a browser extension that extracts comments from webpages and, when requested by the user, sends selected page data to an AI API endpoint configured by the user. This policy describes the data handled by the extension and where it goes.

## Summary

- The extension developer does not operate an intermediary API server and does not receive extension data.
- The extension does not include advertising, analytics, tracking pixels, or developer-operated telemetry.
- Settings, extracted comments, reports, task state, usage counters, and logs are stored locally in the browser.
- AI-powered features send data directly from the extension to the AI endpoint selected by the user. The endpoint provider's own privacy policy and retention terms apply.

## Data handled by the extension

### Page and browsing data

When the user starts extraction, configuration generation, or analysis, the extension may process the current page URL, title, post content, comment text, usernames, timestamps, likes, replies, and simplified portions of the page DOM. This data is used only to provide the requested extraction, selector generation, analysis, and report features.

The extension does not send browsing history to the developer or build a developer-operated browsing profile. Its content script is injected on demand only after the user initiates comment extraction, rule generation, or selector testing on the active tab, and can access the current page URL for those actions. Normal feature records are created after user action. If Developer Mode is enabled, detailed AI prompts and responses may also be stored in local logs after credential sanitization; those logs can contain page DOM, post text, usernames, and comments. None of this data is used for advertising or profiling.

### AI configuration and credentials

The configured API URL, model name, API key, timeout, token limits, and prompt templates are stored in `chrome.storage.local`. The API key is encrypted locally, but the key material is stored in the same extension storage. This protects against accidental plaintext exposure; it is not a security boundary against malware, a compromised browser profile, or another actor with local access.

The API key is sent only to the user-configured AI endpoint when the extension lists models, tests the connection, or invokes an AI feature. Settings exports omit the API key. Changing to a different normalized API endpoint clears the previous key and model in Options and during import. Values explicitly supplied for the new endpoint can be used. Equivalent URLs or a protocol change at the same endpoint retain the key and model. Stale edits bound to a different endpoint or protocol are rejected.

Saving removal of a key also invalidates in-memory connection verification, so a late result from an earlier connection test cannot restore that key for a new operation. This does not automatically cancel a task that has already started or recall requests already sent to a provider.

### Locally stored results

The extension stores the following data locally:

- extracted comments, page metadata, Markdown analysis, and generated visual reports in IndexedDB;
- settings, crawling rules, task state, selector cache, and token usage counters in extension storage;
- credential-sanitized AI and system logs for local diagnostics; in Developer Mode, AI logs can contain full prompts, responses, and related page/comment content.

When a record is added, the extension keeps the 200 most recent records by extraction time. System and AI logs each keep up to 100 entries. AI logs also have a total limit of 200,000 serialized characters. Older records are removed as these limits are reached. Data can also be deleted or overwritten through the extension, by clearing browser data, or by uninstalling the extension.

## Data sent to third parties

### User-selected AI provider

Rules extract comments locally. Missing rules and read errors stop extraction. The extension never switches to direct AI extraction. When you use an AI feature, the provider may receive the following data.

- Authentication and AI requests can include the configured API key and model identifier.
- When you request a rule, the extension sends the hostname and filtered page structure, including tags, structural identifiers, class names and selected attributes. These may contain site-specific identifiers. The sample excludes page text, form values, link destinations and the full page URL.
- Optional timestamp normalization sends time values, their positions and a reference time.
- Analysis can include comments, replies, usernames, likes, timestamps and post metadata such as the title, URL and post content.
- Visual reports may include the analysis, post metadata and up to ten top-level comments ranked by likes, with their authors and replies. Both analysis and visual reports can include your custom prompts.

Remote AI endpoints must use HTTPS. Plain HTTP is accepted only for loopback development endpoints such as `localhost` or `127.0.0.1`. Enter the final API URL for the provider. The extension rejects redirects before sending a follow-up request. The provider may process or retain requests under its own terms. Users should not configure a provider they do not trust or submit content they are not authorized to process.

### Crawling-rule updates

Periodic checks for updated default crawling rules are enabled by default (every 24 hours; configurable or toggleable in Options), and users can also trigger a manual check or sync at any time. Both automatic checks and manual syncs fetch a public JSON file from GitHub (`raw.githubusercontent.com`) without credentials. GitHub receives ordinary request metadata such as the IP address and user agent; the request does not include the configured AI key, extracted comments, or stored reports.

### Report display and exports

The extension displays model-generated Markdown images as alternative text instead of loading them. HTML visual reports run in a network-blocked sandbox. Ordinary text links can still take the user to another site when explicitly clicked; that site's own policy applies.

Markdown exports preserve the report as text and may contain URLs or raw HTML from the model. The extension does not control how an external Markdown viewer handles those contents. Review an exported report before opening it in a viewer that permits external resources or active HTML. HTML exports are separately sanitized and include a restrictive Content Security Policy.

## Sharing and sale

The developer does not sell, rent, or use extension data for advertising, credit decisions, or unrelated profiling. The extension sends data only to the user-selected AI endpoint and, during scheduled or manual crawling-rule update checks, requests the public rules from GitHub as described above. Other handled data remains in browser storage on the user's device.

## User controls

Users can:

- choose a local or remote AI endpoint and remove the API key at any time;
- disable optional AI-generated visual reports;
- disable or adjust automatic GitHub crawling-rule update checks in Options;
- delete individual history items or clear history through the extension;
- clear extension storage or uninstall the extension to remove locally stored data;
- export settings without exporting the API key.

## Permissions

- `storage` and `unlimitedStorage` store settings, task state, logs, and extracted history.
- `tabs`, `scripting`, and HTTP/HTTPS host access let the user run extraction on webpages on demand and allow the background service worker to inject and communicate with the content script.
- `notifications` reports completion or failure of user-started background tasks and alerts when GitHub crawling-rule updates are available.
- `alarms` schedules periodic background checks for public GitHub crawling-rule updates when enabled in Options.

These permissions are used only for the extension's user-facing functionality.

## Chrome Web Store Limited Use

The extension's use and transfer of information received from Chrome APIs and webpage access complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including its Limited Use requirements. Data is used only to provide or improve the extension's single purpose of extracting and analyzing comments and the related user-requested features described above. It is not used for advertising, unrelated profiling, credit decisions, or sale to data brokers.

## Security

The extension validates message and storage payloads, sanitizes logs and exported reports, renders generated reports as non-executable content in a restricted sandbox, and rejects insecure remote AI endpoints. No software or storage mechanism can guarantee absolute security, so users should protect their browser profile and API credentials.

## Changes and contact

Material changes to this policy will be reflected in this document and its last-updated date. Questions or privacy requests can be submitted at <https://github.com/cyber-tao/comments-insight/issues>.

A Simplified Chinese version is available in [PRIVACY.zh-CN.md](PRIVACY.zh-CN.md).
