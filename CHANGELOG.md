# Changelog

> 1.7.1 is a fork release. Everything below is specific to
> [lixy1998/codian](https://github.com/lixy1998/codian); upstream is
> [BCS1037/codian](https://github.com/BCS1037/codian).

## 1.9.7 — 2026-12-23

- **Turns a provider writes into a loaded conversation now show up without reopening it.** A
  CodeBuddy in-session scheduled task (`CronCreate`) wakes the native CLI, which appends its user
  prompt and answer to the same `~/.codebuddy/projects/.../<sessionId>.jsonl` transcript — Codian
  had hydrated that file once on first open and never read it again, and its ACP updates were
  dropped because no turn of its own was streaming.
  - `CodebuddyConversationHistoryService` can re-read a transcript (`refreshConversationHistory`),
    checks `mtime`/`size` before parsing, and appends only turns after the last known user
    message; the externally owned tail is rewritten while a long run keeps writing its answer.
  - An idle, visible tab asks for a refresh every 4 s (and immediately when activated). The
    refresh is skipped while a turn is streaming and leaves the ACP session id untouched, so the
    conversation continues normally.

## 1.9.5 — 2026-11-29

- **The composer can insert templates from the vault.** The core Templates plugin (and Templater)
  register `editorCallback` commands, so their "Insert template" entry does nothing in the chat
  input box: the composer is a standalone CodeMirror 6 instance bridged to a hidden textarea, well
  outside Obsidian's editor surface. Codian now carries its own entry.
  - A `file-plus` icon at the leading edge of the input toolbar, plus a command
    (`Insert template into chat input`), open a fuzzy picker over the folder configured in
    `.obsidian/templates.json`.
  - `{{title}}`, `{{date}}`, `{{time}}`, and the explicit `{{date:FMT}}` / `{{time:FMT}}` forms are
    expanded with the configured date format; the text lands at the caret, replacing any selection.
  - Insertion goes through a new `ComposerSession.insertText()` path, with a hidden-textarea
    fallback when the live-preview composer is disabled.

## 1.9.4 — 2026-11-29

- **Moving the view between the main area and a sidebar no longer duplicates the composer.** A
  cross-area move rebuilds the view: the old one detaches its running tabs and the new one reclaims
  them, and the reclaim path revealed every tab's content unconditionally. `switchToTab` only
  deactivates the tab it is leaving, and a restore starts without one, so nothing hid the others —
  all restored tabs rendered at once, each with its own composer, while the active tab's composer
  was separately lifted into the shared footer. With several tabs this showed two input boxes with
  the tab bar between them.
  - Reclaimed tabs stay collapsed while a restore is in flight, and a convergence pass hides
    everything except the active tab once it finishes.
- **A failed tab restore no longer leaves the view without its footer.** The tab bar and composer
  are mounted in a `finally` block, so an exception during restore cannot take them down with it.

## 1.9.3 — 2026-11-29

- **Opening the view no longer flashes the default provider's brand.** The header painted
  `DEFAULT_CHAT_PROVIDER_ID` (Claude) the moment it was built, then repainted once the restored tab
  resolved its real provider, so a CodeBuddy setup showed the Claude mark and Claude orange for a
  frame before switching.
  - The logo slot is now left empty and reserved in CSS. It is revealed once the active tab's
    provider is known, gated on a `codian-brand-ready` class set in a `finally` block, so a failed
    tab restore still shows the current provider instead of leaving the logo hidden.
- **The first tab is built from real settings, not defaults.** `onload` schedules the settings load
  without awaiting it and the view did not gate on it, so a workspace restore could build every tab
  against default settings — provider and model resolved as Claude and the toolbar showed the wrong
  model until something else happened to re-render it.
  - The view now waits for `waitForSettingsReady()` before restoring tabs. A failed load degrades to
    a warning and renders with defaults instead of leaving the view blank.

## 1.9.2 — 2026-11-25

- **"Send now" no longer looks broken on providers that cannot be steered.** The delivery setting
  only applied when the active provider advertised `supportsTurnSteer` and exposed `steer()`.
  CodeBuddy and Kimi run over ACP, which has no mid-turn injection primitive, so a message sent
  while a turn was running was queued with no explanation — the setting appeared to do nothing.
  - Those providers now say so: one notice per running turn reports that the message is queued and
    names what "send now" needs. The running turn is left alone.
  - The queue row keeps only edit and discard, since there is no steer to offer.
  - The setting description names the providers this applies to.

## 1.9.1 — 2026-11-24

- **The bundle is 20% smaller and behaves exactly the same.** `main.js` drops from 4.46 MB to
  3.54 MB; nothing changes about how the plugin works, only what ships with it.
  - Only English and Simplified Chinese interface copy is bundled now. The other eight locales
    (de, es, fr, ja, ko, pt, ru, zh-TW) accounted for 708 KB of dead weight. Obsidian's own
    language still drives the interface: Traditional Chinese shows the Simplified copy, and any
    other language falls back to English.
  - zod's locale barrel (`zod/v4/locales/index.js`) is stubbed at build time. The Claude agent SDK
    never reads it, yet zod re-exported every locale through it. The English error maps that
    `zod/v4/classic` imports directly are untouched, so validation messages read as before.

## 1.9.0 — 2026-11-20

- **Chat placement can be changed without a trip to settings.** The panel used to be pinned where
  the "Open Codian in" dropdown put it; switching between a sidebar and a main-editor tab meant
  closing it and editing the setting.
  - New command **Toggle chat placement (sidebar / main tab)** — bind a hotkey once and flip between
    the current sidebar and the main editor area.
  - New commands **Move chat view to Left sidebar / Right sidebar / Main editor tab** for one-way
    jumps, each bindable on its own.
  - The open conversations survive the move. Obsidian rebuilds the view in the
    destination area, so the tab state is persisted first and the unsent drafts
    are carried over — a restoring tab can replace the view instance mid-move,
    so the restore follows whichever view ends up hosting the chat.
  - The dropdown now reflects the new location.
- **The `main.ts` integration suite runs again on a fresh checkout.** It had been
  failing wholesale because the obsidian mock predated `registerHoverLinkSource`
  and because `onload` stopped awaiting the settings load; tests now go through a
  `loadPlugin()` helper that also waits for the deferred load.

## 1.8.0 — 2026-11-16

- **The composer accepts documents, not just images.** Dropping a file used to be a no-op unless it
  was an image, and anything above 5 MB was refused outright.
  - Text-like files (markdown, txt, csv, JSON, source code) are decoded inline — UTF-8 with a GBK
    fallback — and sent as an `<attached_files>` prompt block, so providers without a document
    channel still receive the content.
  - Binary formats (PDF, DOCX, XLSX …) keep only their absolute path, flagged for the agent to open
    with its own file tools.
  - Any non-image vault file can now be dropped in as a `@path` mention; previously only `.md` was
    accepted.
  - Images above the inline ceiling are downscaled (2048 → 900 px, quality 0.9 → 0.7) instead of
    being rejected.
- **A selection now carries its note.** Selecting a few lines sent only those lines plus a
  vault-relative path, so the agent had to locate the file before answering; ACP providers received
  no selection at all.
  - `NativeAcpChatRuntime.prepareTurn` now injects the current note, editor selection, browser and
    canvas context, matching the other providers.
  - The host note travels next to the selection — whole note under 30k characters, otherwise an
    80-line window on each side.
  - `editor_selection`, `editor_note` and `linked_note` carry `full_path`, so the file can be opened
    directly instead of searched for.
- **Sent turns show what they quoted.** User bubbles displayed only the typed text, with no trace of
  the selection, current note or attached documents. Those now render as chips above the bubble;
  clicking one reveals the original excerpt and its path in place.

## 1.7.10 — 2026-11-15

- **Reasoning strength is now its own control.** Effort levels used to live in a hover submenu
  inside the model dropdown, so reaching them meant moving the pointer sideways from a model row.
  They are now a separate toolbar button that opens a dedicated popover; the model dropdown lists
  models only, and the model button no longer appends the current level.
  - Level labels render in Chinese (低 / 中 / 高 / 最高, 开启（默认）…), mapped from the option value
    with the provider's own label kept as a fallback.
  - The popover anchors to the trigger's left edge instead of viewport arithmetic, which pushed it
    toward the right edge in narrow windows.

## 1.7.9 — 2026-10-31

- **The composer wraps again, and grows with what you type.** The CodeMirror composer replaced the
  DOM textarea but never enabled `EditorView.lineWrapping`, so a long prompt stayed on one
  horizontally scrolling line. It also stayed pinned to its 60px floor, because `autoResizeTextarea`
  still measured the source textarea — which is `display:none` now and therefore never changed size.
  The editor's content height now drives the same `--codian-textarea-min-height` variable, capped at
  the same 55%-of-view height as before.
- **Fixed CodeBuddy losing the conversation on every restart.** `session/load` was treated as failed
  whenever the response omitted `sessionId`, which CodeBuddy always does: against CodeBuddy 2.179 the
  response carries only `models`/`modes`/`configOptions`/`multitaskOn` while it replays the whole
  transcript (14 `session/update` notifications in the probe). The runtime fell through to
  `newSession`, so every restart, tab rebuild or conversation switch opened an empty provider
  session — the UI still showed history from Codian's own store while the model had none.
  - The requested id is now kept when the response omits it. Verified that the CLI accepts an id it
    does not know and creates the session under it, so a genuinely missing session still recovers
    instead of erroring.
  - Unlike the read-side stitching in 1.7.7, which repaired the transcript after the fact, this keeps
    the provider session itself intact.
  - Genuine load failures are logged instead of swallowed.

## 1.7.8 — 2026-10-31

- **`initialize` gets its own timeout (30s → 120s).** The first request on a fresh connection pays
  for the CLI's whole cold start — process spawn, bundle parsing, MCP discovery. On a
  memory-constrained machine that routinely takes 30–60s because V8 ends up paging, so the default
  30s budget failed with `Request timeout: initialize (30000ms)` even though the provider was
  configured correctly. Measured on two machines with identical plugin and CLI versions: 2.5–3.3s
  on the machine with free memory, 25.9–59.5s on the one at 0.98GB free.
  - Ordinary requests keep the 30s default; only startup is patient.
  - This makes a slow machine usable, it does not make it faster — the cold start is still bound by
    available memory.

## 1.7.7 — 2026-10-30

- **Stitch split conversations back together.** When the CLI fails to resume a session it starts a
  new one, and the earlier turns stay behind in the old file. Because Codian records only the latest
  id, a conversation could look like it had lost its beginning — one observed case was spread over
  three provider sessions (10 + 8 + 2 messages), of which only the last was visible.
  - `NativeAcpChatRuntime` now appends the previous id to `providerState.sessionChain` whenever the
    session changes, so the link is never lost again.
  - `CodebuddyConversationHistoryService` hydrates every session in that chain, oldest first.
  - Deliberately **no time-based guessing**: provider sessions carry no parent link, and two
    conversations in one vault can overlap minute by minute, so inferring the chain from timestamps
    would splice one conversation's history into another.
  - Verified: the split conversation went from 2 visible messages to 20 (with 106 tool calls), while
    a neighbouring conversation kept its own 2 and was not contaminated.

## 1.7.6 — 2026-10-30

- **Restore reasoning too, collapsible.** The transcript now rebuilds the full turn structure —
  reasoning, prose and tool calls — in the order they happened, instead of only the prose.
  - Everything lands in `contentBlocks` (`thinking` / `text` / `tool_use`), which is what the
    renderer walks; text has to be in there too or the prose disappears.
  - Thinking blocks and tool cards both render collapsed by default (`isExpanded: false`), so a
    long transcript stays scannable with detail one click away. Measured on one conversation:
    8 messages, 51 thinking blocks, 71 tool calls, 0 expanded.

## 1.7.5 — 2026-10-30

- **Hydrate tool calls, not just text.** 1.7.4 restored the conversational turns but dropped
  `function_call` / `function_call_result` records, so a transcript that used 71 tools showed
  replies like "patch applied" and "pushed" with no visible steps behind them. Tool calls are now
  paired by `callId`, attached to the assistant turn that issued them, and carry their output and
  status. One restored conversation went from 8 messages / 0 tools to 12 messages / 71 tools.

## 1.7.4 — 2026-10-30

- **Fix: conversations open empty after a restart.** CodeBuddy was registered without a
  `conversationHistoryService`. Every other provider ships one, and Codian stores only metadata —
  the transcript belongs to the CLI. Without the service, `hydrateConversationHistory` had nothing
  to call, so a restored conversation rendered as an empty welcome screen and clicking it in the
  history list appeared to do nothing.
  - The new service reads `~/.codebuddy/projects/<slug>/<sessionId>.jsonl`. It locates the file by
    session id across project folders rather than recomputing the cwd slug, whose rules are easy to
    get wrong (`d:\Documents\TNote` → `d-Documents-TNote`).
  - Only conversational turns are hydrated; reasoning, tool calls and generated titles are skipped.
- **Fix: `sessionId` was overwritten with null.** `NativeAcpChatRuntime.buildSessionUpdates`
  wrote `this.sessionId` directly, which is null until the CLI has loaded a session. Any save
  before that point persisted null over the stored id, permanently detaching the conversation from
  its provider transcript. It now falls back to the persisted id, matching the other providers.

## 1.7.3 — 2026-10-30

- **Fix history rows that looked unresponsive**: the click handler was bound to
  `.codian-history-item-content` only, so clicking the leading status icon or the padding around
  the row did nothing — the row appeared dead unless you hit the title text. The handler now sits on
  the row itself; the pin / archive / more / delete buttons on the right already stop propagation.
  A row that is already the active conversation still does nothing by design, since there is
  nothing to switch to.

## 1.7.2 — 2026-10-30

- **Fix `HierarchyRequestError` when selecting chat text**: the selection toolbar was created with
  `ownerDocument.createDiv`, which attaches the element straight to the document — a document only
  tolerates one element, so selecting text twice threw `Only one element on document allowed` and the
  toolbar silently failed to appear. It is now built detached and appended to the body once.

## 1.7.1 — 2026-10-30

- **New provider: CodeBuddy** (`codebuddy`), driven over ACP:
  - Registers through the shared native-ACP module, so no provider logic is duplicated. Verified against a live CLI: 16 models with effort options, a 960k context window, and 7 permission modes (`default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`, `fullAccess`).
  - Ships the official mark and the teal brand accent (`#00BC90`). Without `getProviderIcon` the header used to fall back to another provider's logo, which made a CodeBuddy session look like a Claude one.
  - Sanitises the child-process environment before spawn. Inherited `CODEBUDDY_*` switches (for example `CODEBUDDY_FORCE_LITE_WB_BUNDLE`) make `--acp` exit with code 0 and no output; `CODEBUDDY_API_KEY` / `CODEBUDDY_AUTH_TOKEN` and user-configured values survive. `CODEBUDDY_INTERNET_ENVIRONMENT` defaults to `internal`.
  - Model ids gain a `codebuddy/` prefix so selections stay provider-scoped when several providers are enabled.
- **Skills: read what is already on disk**:
  - Listing no longer applies the creation-only naming rules. Non-ASCII folder names (Chinese, etc.) are accepted, and a stale frontmatter `name` is resolved in favour of the folder instead of hiding the package. Creating and renaming keep the strict portable-name rule.
  - Measured on a 62-package vault: 49 skills listed with 12 rejected, versus 60 listed with 1 rejected (`ppt-master` is a multi-skill bundle whose `SKILL.md` sits one level deeper — a structural difference, not a naming one).
- **CodeBuddy reasoning tiers**: the effort submenu now offers only the tiers the CLI accepts (`enabled` / `high`). The previous Low/High/Max fallback produced options that silently did nothing, because ACP exposes a single session-level `thought_level` switch and the richer per-model `_meta.effortOptions` have no reliable apply channel.
- **Distribution**: released at a version above upstream and documented for [BRAT](https://github.com/TfTHacker/obsidian42-brat) updates (`lixy1998/codian`), so the community updater cannot overwrite the fork.

## 1.7.0 — 2026-10-21

- **Multi-Provider Inline Edit & Model Selection**:
  - Expanded the inline edit composer to support all enabled providers (Codex, DeepSeek, Grok, OpenCode, Pi, Claude), grouping models cleanly under their respective provider with official logos.
  - Dynamically initializes and switches the active provider's `InlineEditService` when selecting a model from a different provider, updating theme accents and slash commands in real time.
  - Automatically resolves inline edit defaults from the active conversation or draft tab, and persists user choices to `inlineEditModel` settings.
- **Discrete Reasoning Effort Controls**:
  - Replaced continuous sliders with Codian's sidebar-consistent discrete reasoning effort options (`Low`, `Medium`, `High`, `Max`).
  - Added an effort flyout submenu (`›`) on each adaptive reasoning model in the model dropdown for one-step model and effort selection.
  - Displayed a dedicated `ThinkingSelector` gear menu beside the model button, enabling fast effort level adjustments on the fly.
- **Shared Architecture & Robustness**:
  - Unified toolbar components into canonical shared `ModelSelector` and `ThinkingSelector` modules, eliminating redundant code across chat toolbars and inline editors.
  - Resolved CodeMirror floating dropdown containment clipping using CSS custom properties via `setCssProps`.

## 1.6.2 — 2026-10-21

- **Instant Settings Tab Switching & Navigation**:
  - Retained rendered tab DOM in memory across switches between General, Providers, Workspace, and About tabs, completely eliminating repeated full-page "Loading resources…" delays and UI flickering.
  - Memoized MCP server catalogs in memory for Codex and Claude, preventing repetitive 5+ second external CLI executions during routine settings navigation.
  - Refactored provider cards and workspace segmented tabs to update active states and detail sections incrementally without destroying parent containers.
- **Workspace Resource Refresh & Sync**:
  - Added a dedicated **Refresh** button in the Workspace capabilities toolbar to synchronize external additions or modifications made via CLI or configuration files on demand.
  - Added an informative hint in the MCP section clarifying that server lists are cached in memory and can be refreshed manually when external configuration changes occur.
  - Added full localization for refresh actions and hints across all 10 supported locales.

## 1.6.1 — 2026-10-19

- **Community Plugin Compliance & Review Hardening**:
  - Synchronized `bun.lock` with latest dependencies to ensure seamless dependency resolution in review and installation environments.
  - Replaced native `createEl('span')` and `createEl('div')` invocations with Obsidian's recommended DOM helpers (`createSpan` and `createDiv`).
  - Strengthened strict typing in composer live-preview input bridge, replacing `any` casts with `EdgeRowNavigableElement`.
  - Refactored conversation history and renaming styles to eliminate `:has()` selectors and `!important` declarations, adhering to Obsidian performance guidelines.

## 1.6.0 — 2026-10-19

- **DeepSeek Provider Integration**: Added first-class support for the DeepSeek Provider:
  - DeepSeek reasoning and chat models with configurable reasoning effort and token settings.
  - Native permission modes with granular access control (`Workspace write` and `Full access`).
  - Integrated DeepSeek auxiliary services for inline edits, title generation, instruction refinement, and custom command/skill scanning.
  - Dedicated DeepSeek configuration panel in settings with secure credential handling and connection diagnostics.
- **Responsive Chat Toolbar & Compact Brain Icon**:
  - Dynamically collapses the model selector into a clean brain icon button when the sidebar or chat pane width is constrained.
  - Prevents toolbar wrapping and misalignments when long model names are displayed, keeping model selection, file context, and permission toggles cleanly aligned on a single row.
  - Full model name remains easily accessible via hover tooltip and interactive dropdown selection.

## 1.5.1 — 2026-10-17

- **Streamlined Conversation Menu**: Cleaned up redundant commands in the conversation "More options" (`...`) dropdown and right-click context menus:
  - Removed redundant **Pin** and **Archive** items since dedicated action buttons are already directly accessible on hover within the conversation list.
  - Removed redundant **Switch to session** item since clicking the conversation row directly activates the tab.
  - Removed **Close tab** item to keep the context menu lightweight and focused on essential session actions (Rename, Mark as unread/read, Open in new tab, and Delete).

## 1.5.0 — 2026-10-17

- **Configurable Tab Limit Overflow**: Added a new setting to choose how Codian handles opening conversations beyond the maximum tab limit:
  - **Temporary Tab (Default)**: Opens the conversation in a temporary preview tab replacing the current tab without closing it in history. Interacting or sending a message promotes it to a permanent tab (evicting the oldest non-current tab if needed).
  - **Auto-Close Oldest**: Automatically closes the least recently used tab and opens the new conversation seamlessly.
  - **Strict Limit**: Preserves the strict limit notice and prevents opening more tabs than configured.
- **Clean Session History Styling**: Refined the conversation history list by removing redundant gray card backgrounds and red left lines from open tabs and pinned items. Rows stay clean and transparent by default, reserving the active accent styling exclusively for the current conversation.
- **Dependency Updates**: Upgraded `@anthropic-ai/claude-agent-sdk` to 0.3.296 and updated development dependencies.

## 1.4.1 — 2026-10-17

- **Dual-Pane Tab Visibility**: Enabled the chat tab bar in wide dual-pane mode, providing direct visual access, switching, and management for up to 5 concurrent tabs right above the composer.
- **Session List & Open Tab Badging**: Redesigned session history items into compact, single-line rows; prioritized active and open tabs at the top of the sidebar with distinct pill badges (`[Tab 1]`～`[Tab 5]`) and quick tab-close buttons.
- **Hover Actions & Inline Rename**: Optimized conversation list interactions with smooth hover action reveals, localized close-tab tooltips across all 10 locales, and seamless inline title renaming without layout shift.

## 1.4.0 — 2026-10-16

- **Inline Edit**: Streamlined the composer into a compact card with diff statistics, status indicators, and keyboard shortcuts.
- **Chat Workspace & Dual Pane**: Enhanced wide and dual-pane chat layouts with smoother tab switching and reliable historical session restoration.
- **Rendering & Code Blocks**: Added support for third-party plugin code-block rendering and optimized stored tool output performance.
- **Environment & Editor Context**: Improved login shell discovery across macOS/Linux and expanded context selection to non-Markdown file views.
- **Reliability & Stability**: Hardened tab state machines and asynchronous rendering guards against background UI deadlocks.

## 1.3.3 — 2026-08-20

- Fixed Codex memory citation metadata leaking into visible chat responses and history replay.
- Improved Codex compatibility with streamed and persisted assistant messages.
- Updated Obsidian, Provider, build, and release dependencies and settings type compatibility.

## 1.3.2 — 2026-08-20

- Improved Provider workspace and Codex resource handling.
- Added clearer chat navigation, model-tier feedback, and tab attention indicators.
- Tightened permission prompts, plan approvals, and runtime cleanup.

## 1.3.1 — 2026-08-19

- Added pin/archive controls and filtering for conversation history.
- Added read-only Codex CLI MCP discovery with safe config fallback.

## 1.3.0 — 2026-08-18

- Updated selected provider runtime, history, and compatibility behavior.
- Improved Claude-compatible cancellation and tab-switch recovery.
- Added regression coverage for cross-provider runtime changes.

## 1.2.9 — 2026-08-08

### Marketplace and runtime compatibility

- Synchronized the Bun lockfile with the published dependency graph for Community scanner validation.
- Replaced native DOM factory paths with Obsidian DOM APIs and fixed provider SVG construction during view startup.
- Fixed a blank Codian chat view caused by provider icon creation attaching an SVG root to the document.

### Documentation

- Refreshed the README preview image.

## 1.2.8 — 2026-08-06

### Prompt and context safety

- Hardened prompt context encoding with safe XML attributes, CDATA content, invalid-character normalization, and backward-compatible context parsing.
- Unified editor, browser, canvas, linked-note, chat-selection, and Codex prompt context formatting.

### Models and thinking

- Added Pi `max` thinking effort support with model-aware fallback handling.
- Added opt-in Codex `ultra` reasoning effort support; existing defaults remain unchanged.
- Added title-generation language selection, including interface-language follow mode, across supported Providers.

### Tools, agents, and history

- Normalized task-management tools into stable Todo snapshots across live Claude streams and history replay.
- Improved ACP diff preservation, Pi web-tool rendering, Codex subagent lifecycle handling, Grok tool-result normalization, and provider-native diff replay.
- Restored Pi Skill command replay from persisted history.

### Chat rendering

- Coordinated streaming Markdown renders with snapshot coalescing, visibility-aware throttling, final flushes, and improved thinking-block rendering performance.

### Dependencies and security

- Updated Claude Agent SDK, MCP SDK, development tooling, and release-attestation dependencies, including security maintenance updates.

## 1.2.7 — 2026-07-30

### Kimi Code

- Fixed Kimi Code session start error caused by provider model ID prefix decoding and missing fallback on stale session load.
- Supported dynamic ACP thinking levels (`Low` / `High` / `Max`), automatically adapting the toolbar selector.
- Omitted redundant `(on)` label from the model selector when a model has a single non-configurable effort state.
- Added opt-in diagnostic logging (`.codian/kimi-diagnostics.log`) under Kimi Code settings for remote debugging.

## 1.2.6 — 2026-07-30

### Claude-compatible services

- Kept managed Claude-compatible services on persistent transport from the first turn for more reliable session behavior.
- Stop interrupted Claude turns immediately, discard late provider output, and rebuild the connection for the next message.
- Prevent Claude Code user-setting behavior flags from overriding Codian-managed third-party service configurations.
- Request thinking output from managed third-party services when the endpoint supports it.

### Claude settings and chat feedback

- Removed the redundant manual custom-model input from Claude settings; configured service models remain available in the picker.
- Replaced random waiting messages with clear model and tool progress states.
- Show a slow-service notice when a provider has not responded after 45 seconds.

## 1.2.5 — 2026-07-29

### Claude-compatible chat

- Complete first replies from compatible services, including DeepSeek, when their stream omits Claude Code's final result event.
- Start a new compatible-service conversation through a reliable first-turn path before reusing its provider session.

## 1.2.4 — 2026-07-28

### Chat layout

- Keep the provider header and chat tabs aligned to the start of the pane.
- Keep the composer fixed at the pane bottom while messages scroll independently.

## 1.2.3 — 2026-07-28

### Chat

- Select text in a completed AI reply, then copy it or add it as removable chat context for a follow-up prompt.
- Preserve selected-reply context across all built-in Providers and show compact context chips in the conversation.

## 1.2.1 — 2026-07-27

- Logo refresh.
- About copy update.

## 1.2.0 — 2026-07-27

### Claude models

- Show models configured in Claude Code settings, including global, project, and local model overrides.
- Show built-in Claude models only after native Claude authentication is confirmed.

### Codex MCP

- Read Codex MCP server definitions from `~/.codex/config.toml` and show them in Codian.
- Mark Codex MCP controls as display-only and direct server changes to `codex mcp`.

### OpenCode and agent status

- Keep OpenCode slash-command menus usable when ACP command metadata is delayed or absent.
- Show a running tool card when ACP reports an in-progress tool update before its start event.

## 1.1.4 — 2026-07-27

### Chat and commands

- Made provider slash-command menus load reliably, refresh when chat context changes, and show a retry path when discovery fails.
- Added Codex `/fast` to switch its fast-mode setting directly from chat.
- Improved provider-specific command visibility, cancellation handling, and chat-tab state persistence.

### Models, settings, and history

- Improved model, Provider settings, and command catalog refresh behavior across supported Providers.
- Preserved Claude conversation history after a Claude environment change while preventing accidental resume against the changed service.

## 1.1.3 — 2026-07-26

### Chat navigation

- Fixed conversation-dot preview cards opening at the chat-pane top. Cards now align with the dot being hovered.

## 1.1.2 — 2026-07-26

### Marketplace compliance

- Removed the redundant platform name from plugin and marketplace descriptions to satisfy Community Plugins manifest validation.
- Replaced the altered root license text with the complete canonical GNU AGPL-3.0 text and added a verification guard so repository license detection cannot regress.

## 1.1.1 — 2026-07-26

### Polish and marketplace metadata

- Aligned every About-page section, heading, paragraph, and sponsorship link with the slogan card's left edge.
- Rewrote Codian's public description around its multi-provider agent workspace and updated the Community Plugins listing copy.
- Made the English README the primary project entry point, moved Simplified Chinese documentation to `README_ZH.md`, and retained a compatibility redirect at `README_EN.md`.
- Restored the canonical AGPL-3.0 license file header so GitHub and Obsidian Community Plugins can recognize the repository license; upstream Claudian MIT attribution remains in `NOTICE`.

## 1.1.0 — 2026-07-26

### Chat experience

- Added a compact conversation-dot navigator. It previews each prompt and reply, jumps directly to the prompt, highlights the latest turn with the Obsidian accent color, and leaves clear space for message content.
- Added a General-setting switch between conversation-dot navigation and the original navigation buttons.
- Added the MIT-licensed thinking-orbs `solving` animation to every empty chat tab, with reduced-motion and light/dark-theme support.

### Models and providers

- Unified chat model menus by provider. Claude's configured and third-party models now appear together; unconfigured fallback Claude candidates stay hidden.
- Moved supported model effort choices into the model submenu and display the active effort beside the selected model.
- Added explicit Claude model management with aliases, plus a DeepSeek preset for Anthropic-compatible Claude Code connections.

### Workspace and settings

- Added shared Skill discovery for vault `.agents/skills` entries, including managed symlinks, and show the Providers that support each shared Skill.
- Removed duplicated Workspace resource headings and descriptions.
- Added an About tab with Codian's slogan, feedback guidance, and an Afdian sponsorship link for 维客.

## 1.0.2 — 2026-07-23

- Updated `bun.lock` dependency lockfile for Obsidian Community Store automated review compatibility.

## 1.0.1 — 2026-07-23

- Changed the Obsidian plugin ID from `codian` to `codianz` for Community plugins directory compatibility. The displayed plugin name remains Codian.
- Migrates legacy `.obsidian/plugins/codian/data.json` into an empty `codianz` data store without deleting or overwriting old data.
- Keeps vault-level `.codian/` settings and conversation metadata unchanged.

## 1.0.0 — 2026-07-23

First public source version of Codian.

### Included

- Local coding-agent sidebar and inline-edit workflows for Obsidian.
- Claude, Codex, OpenCode, Pi, Grok, and Kimi provider integrations.
- Conversation history, resume, fork, rewind, search, and multi-tab workflows.
- Skills, slash commands, MCP, subagents, tool approval, and Plan modes.
- MIT-licensed Codian source with retained Claudian attribution.
