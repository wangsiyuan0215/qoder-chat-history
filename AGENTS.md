# AGENTS.md — Qoder Sessions

Agent-facing context for this repo. Human-oriented docs live in `README.md`.

## What this is

Local VS Code / Qoder CN IDE extension that puts a **Cursor-like chat session list on the left Activity Bar**.

Qoder’s native AI Chat lives in the **right Secondary Side Bar**. This extension does not replace it; it adds a left-side history browser so users can find, pin, archive, preview, and (best-effort) resume local sessions.

- **Product name:** Qoder Sessions (`qoder-sessions`; extension id `siyuanwang.qoder-sessions`)
- **Publisher:** `siyuanwang`
- **Current version:** see `package.json` (do not hardcode here)
- **Git:** https://github.com/wangsiyuan0215/qoder-chat-history (repo folder/name kept; do not rename)
- **VS Marketplace (manage):** https://marketplace.visualstudio.com/manage/publishers/siyuanwang
- **Runtime:** VS Code Extension API `^1.85.0`, TypeScript → CommonJS (`out/extension.js`)
- **Target IDE:** Qoder CN IDE (VS Code fork). Also loads in stock VS Code, but resume/new-chat depend on Qoder-internal commands.
- **Network:** none. Reads local filesystem only. No telemetry, no remote APIs.

## Business problem

When many Qoder chats accumulate, the right Chat UI is hard to browse. Users need:

1. Time-grouped session list (Pinned / Today / 7d / 30d / Older / Archived)
2. Pin & archive (mutually exclusive)
3. Fast open: click = resume; `⌥/Alt`+click = transcript preview
4. Running / Done hint without an official status API
5. Search + keyboard navigation

## Architecture (one sentence)

`extension.ts` wires watchers/commands → `SessionScanner` reads local `.jsonl` (+ optional `local.db` titles) → `SessionsViewProvider` renders a Webview list → `SessionOpener` resumes via Qoder commands or falls back to markdown preview.

```text
┌─────────────────┐     scan / watch      ┌──────────────────┐
│  ~/.qoder-cn/   │ ───────────────────► │ SessionScanner   │
│  + local.db     │                       │ sessionTitles    │
└─────────────────┘                       │ sessionId        │
                                          └────────┬─────────┘
                                                   │ ChatSession[]
                                          ┌────────▼─────────┐
┌─────────────────┐   postMessage         │ SessionsView     │
│ Webview UI      │ ◄───────────────────► │ Provider         │
│ (inline HTML)   │   pin/archive/open    │ (globalState)    │
└─────────────────┘                       └────────┬─────────┘
                                                   │ open(session)
                                          ┌────────▼─────────┐
                                          │ SessionOpener    │
                                          │ aicoding.chat.*  │
                                          └──────────────────┘
```

### Source map (`src/`)

| File                        | Responsibility                                                               |
| --------------------------- | ---------------------------------------------------------------------------- |
| `extension.ts`              | Activate, register commands/webview, fs.watch + poll refresh, welcome tip    |
| `sessionsViewProvider.ts`   | State, messages, pin/archive, fingerprint `postList`; assembles webview HTML |
| `webview/sessionsHtml.ts`   | Webview document shell (CSP, chrome, css/script inject)                      |
| `webview/sessionsCss.ts`    | Sidebar CSS (`--pane-pad-*`, single `#root` scrollport)                      |
| `webview/sessionsScript.ts` | Inline webview JS (render/patch, mouse, scrollActivity); **runtime** copies of structure/nav helpers |
| `webview/sessionsKeyboard.ts` | Webview keyboard ops + New Chat chord (injected into `sessionsScript`) |
| `newChatShortcut.ts`        | Host labels for New Chat kbd chip (⌥⌘N / Ctrl+Alt+N); keep `package.json` keybindings in sync |
| `listPayload.ts`            | Host `fingerprintListPayload`; TS copies of structure/`chooseListRenderMode` for `src/__test__` demos only |
| `src/__test__/`             | Assert demos + TS copies used only by demos (`navAnchor.ts`, `*.demo.ts`; excluded from `tsc` / VSIX) |
| `timeBuckets.ts`            | Pure today/yesterday/7d/30d/older bucketing (no vscode)                      |
| `sessionScanner.ts`         | Discover transcripts, parse meta/title, infer `runStatus`, uses timeBuckets  |
| `sessionOpener.ts`          | Resume / preview / continue-prompt clipboard                                 |
| `sessionTitles.ts`          | Read official tab titles from Qoder `local.db` via `sqlite3`                 |
| `sessionId.ts`              | Expand 8-char conversation-history prefix → full UUID                        |
| `i18n.ts`                   | `vscode.l10n.t` UI strings + relative time                                   |
| `types.ts`                  | `ChatSession`, groups, webview list payload                                  |

Compiled output: `out/` (gitignored). Package ships compiled JS via `vsce`.

### Data sources (read-only)

```text
~/.qoder-cn/cache/projects/*/conversation-history/*/*.jsonl   # preferred (newer)
~/.qoder-cn/projects/*/transcript/*.jsonl                     # legacy
~/.qoder-cn/cache/experts/<uuid>/                             # full UUID resolve
~/Library/Application Support/QoderCN/User/workspaceStorage/*/chatEditingSessions/
~/Library/Application Support/QoderCN/SharedClientCache/cache/db/local.db  # titles
```

- Skip `*.session.execution.*.jsonl` (not conversation transcripts).
- On ID collision, conversation-history wins over legacy transcript.
- Titles: official `chat_session.session_title` from `local.db` if `sqlite3` works; else first real user prompt excerpt.

### Persistence (extension `globalState`)

| Key                                | Purpose                        |
| ---------------------------------- | ------------------------------ |
| `pinnedSessionIds`                 | Pin order                      |
| `archivedSessionIds`               | Archive list                   |
| `sessionsViewState`                | Scroll + group collapsed flags |
| `qoderChatHistory.welcomeShown.v6` | One-shot welcome               |

Pin ↔ archive are mutually exclusive in `SessionsViewProvider`.

### Refresh model

- `fs.watch` on project roots (+ `local.db` when present), debounced ~200ms; **skipped while list scrolling** (same flag as poll)
- Visibility-aware poll: hidden 8s / idle 2.5s / has Running 800ms; **paused while the list is scrolling** (`scrollActivity`), then one catch-up `refresh` ~200ms after scroll idle
- Focus window / theme change → refresh (also skipped while scrolling)

### Open / resume contract (best-effort)

Resume tries Qoder-internal commands in order, then falls back to temp markdown preview:

1. `aicoding.chat.history(fullId, sessionType, title)`
2. shorter arities / prefix id variants
3. Preview temp file under `/tmp/qoder-sessions/`
4. Offer “Copy Continue Prompt”

New chat tries: `aicoding.chat.newChat` → `aicoding.chat.new` → `workbench.action.chat.newChat`.

**Do not treat these commands as a stable public API.** Signatures vary by Qoder version; keep the try-chain pattern.

### Running / Done inference

No public run-status API. Infer from transcript:

- File size growing (or recently grew within hold window) → `running`
- Last role `user` and mtime still “fresh” → `running` (longer window if focused)
- Else → `done`

Focused session uses longer hold/wait so mid-stream polls don’t flicker.

## Commands / UX surface

- View: Activity Bar container `qoder-sessions` → webview `qoderChatHistory.sessions`
- Toggle: `qoderChatHistory.toggle` (`Cmd/Ctrl+Shift+H`)
- Also: `newChat`, `refresh`, `search`, `clearSearch`, `openSession`, `revealTranscript`, `copyContinuePrompt`
- Activation: `onStartupFinished`

i18n: `package.nls*.json` + `l10n/bundle.l10n.*.json` (`zh-cn` / `de` / `fr` / `ru`) + `vscode.l10n.t` in code. English is the source string in code; other locales are translation maps. Follow IDE language.

## Build & package

```bash
npm install
npm run compile          # tsc → out/
npm run watch            # tsc -watch
npm run package          # vsce package --no-dependencies → *.vsix
```

No unit test harness yet. For non-trivial logic changes, leave the smallest runnable check under `src/__test__/` (`*.demo.ts`, assert-based) per project ponytail rules — don’t add a framework unless asked.

## Local debug (sync to Qoder CN IDE)

Default target IDE on this machine:

```bash
QODER="/Applications/Qoder CN IDE.app/Contents/Resources/app/bin/code"
```

**After any code change that affects the running extension** (UI, logic, i18n, manifest), agents must package and sync end-to-end — do not wait for the user to say 同步, and do not only compile and stop:

1. `npm run package` (runs `compile` via prepublish) → `qoder-sessions-<version>.vsix`
2. Install into **both** profiles used locally:
 ```bash
 "$QODER" --install-extension "./qoder-sessions-<version>.vsix" --force --profile Default
 "$QODER" --install-extension "./qoder-sessions-<version>.vsix" --force --profile siyuan-profile
 ```
3. Remind once to **Developer: Reload Window** if the user still needs a reload for the change to show.

Rules:

- Prefer VSIX install over “Install Extension from Location…”; location install is fine for one-off manual debugging.
- Docs-only edits (`AGENTS.md`, comments) do not require sync unless the user asks.
- If the user says **升版后再同步**: bump `package.json` `version`, append **更新记录** in `README.md` (newest first), then package + install both profiles. Do not Marketplace-publish unless asked.
- If the user names specific profiles, install only those; otherwise always cover `Default` + `siyuan-profile`.
- Verify with `"$QODER" --list-extensions --show-versions --profile <name>` and expect `siyuanwang.qoder-sessions@<version>`.
- Do not leave stale older `*.vsix` as the install target — pin the path to the version just packaged.
- After an extension-id rename, uninstall the previous id (`siyuanwang.qoder-chat-history`) from both profiles so Activity Bar does not show two entries.
- Webview-only tweaks still need a reload after install; `npm run watch` alone does not update an already-installed VSIX.

## Publish (GitHub Actions + Marketplace Trusted Publishing)

Marketplace release uses OIDC — no `VSCE_PAT` in repo secrets.

- Workflow: `.github/workflows/publish.yml` (filename is part of the Trusted Publishing policy — **do not rename** without updating Marketplace)
- Trigger: manual `workflow_dispatch` only (`gh workflow run publish.yml` or Actions UI)
- Job needs `permissions: id-token: write` + `contents: write` (GitHub Release)
- Pushing changes under `.github/workflows/` needs GitHub `workflow` scope (or SSH). If HTTPS push is rejected, use SSH or run: `gh auth refresh -h github.com -s workflow,repo,read:org,gist`
- Requires `@vscode/vsce` **^4.1** (OIDC support)
- Trusted Publishing policy (publisher `siyuanwang`): owner `wangsiyuan0215`, repo `qoder-chat-history`, workflow `publish.yml`, Environment empty
- Manage: https://marketplace.visualstudio.com/manage/publishers/siyuanwang → Trusted Publishing

**Publish job steps (same VSIX for both targets):**

1. `vsce package` → `qoder-sessions-<version>.vsix` (CI trims README **更新记录** to **at most 4 versions** for the Marketplace description; restores full README afterward)
2. `gh release create v<version>` attach that VSIX; notes from README **更新记录** for this version (else `--generate-notes`)
3. `vsce publish --packagePath <same.vsix> --oidc` → Marketplace

Typical release: bump `package.json` version → (if user-facing) update README **更新记录** → commit/push → run **Publish** workflow.

**Release constraint (required before every publish):**

1. **更新记录 / Marketplace / GitHub Release notes = plugin user-facing only.** Newest first: version + date. Under each version, group bullets as `#### Features` / `#### Bug Fixes` / `#### Improvements` (omit empty groups). GitHub Release body is copied from that section.
2. **Marketplace description changelog cap:** packaged README shows at most **4** `###` version blocks under **更新记录** (newest first). Enforced by `scripts/trim-readme-changelog.mjs` in `publish.yml` before `vsce package` — effective from the **next** Publish after 1.3.20; do not republish 1.3.20 just for this. Repo `README.md` on git may keep older versions for history.
3. **Do not** put non-plugin work in **更新记录** or release/product description: CI/workflows, AGENTS/docs-for-agents, publish plumbing, repo hygiene, internal refactors with no UX change.
4. **Tooling-only changes do not get a version bump or Publish.** Ship them as normal commits on the current version. No Marketplace release, no GitHub Release, no `package.json` version bump, no **更新记录** section — unless the same commit also has user-facing plugin changes.
5. If the product pitch itself changed (not just a bug fix), refresh `package.nls.json` **and** every `package.nls.*.json` `qoderChatHistory.description` together — still user-facing only.
6. When the version includes user-facing changes: do not bump / run **Publish** until step 1 is done in the same release commit (or the commit immediately before publish).


## Coding conventions for agents

- **Smallest correct diff.** No new deps, no abstractions, no drive-by refactors.
- TypeScript `strict`; prefer `const` arrow functions; named exports where natural.
- Keep the webview as plain inline HTML/CSS/JS under `src/webview/` (assembled by `buildSessionsHtml`); no React/bundler unless explicitly requested.
- UI strings go through `vscode.l10n.t` / `getUiStrings()`; update `l10n/` + `package.nls*.json` together when adding user-visible text.
- Prefer reading/writing through existing helpers (`SessionScanner`, `SessionOpener`, `resolveFullSessionId`) instead of duplicating filesystem/JSONL parsing.
- Escape any transcript text before injecting into HTML (`escapeHtml` pattern already in the provider).
- When changing resume behavior, extend the **attempt chain**; don’t assume a single command signature.
- When changing run-status inference, consider flicker on focused vs unfocused sessions.
- **Do not** reintroduce `Function#toString()` to share helpers with the webview. `listStructureKey` / `chooseListRenderMode` / `resolvePreservedNavId` live **inline in `webview/sessionsScript.ts`** (runtime source of truth). Matching TS lives in `listPayload.ts` (structure helpers) and `src/__test__/navAnchor.ts` — change the algorithm in **both** places (script first, then TS + demo).

## Boundaries — do not

- Do not call remote Qoder / Capgemini / usage APIs (not available to 3rd-party extensions; out of scope).
- Do not write into `~/.qoder-cn/**` session transcripts or `local.db` (read-only consumers).
- Do not commit secrets, PATs, or user chat contents. Local paths above are machine-private.
- Do not add Node UI frameworks, bundlers, or React for the sidebar unless explicitly requested — current UI is inline webview HTML.
- Do not “fix” missing resume by inventing undocumented Qoder RPCs; fall back to preview + continue prompt.
- Do not treat Running/Done as authoritative product status in copy or docs.
- Do not put CI / AGENTS / publish-workflow / non-UX changes into `README.md` **更新记录** (see Publish section).
- Do not bump `package.json` version or run **Publish** for tooling-only commits (see Publish section).
- Do not publish a Marketplace release that has user-facing changes without updating `README.md` **更新记录** for that version (see Publish section).

## Quick change recipes

| Goal                                        | Touch                                     |
| ------------------------------------------- | ----------------------------------------- |
| List layout / pin / archive / keyboard      | `webview/sessionsCss.ts` + `sessionsScript.ts` + `sessionsKeyboard.ts` (+ provider messages) |
| New Chat shortcut label / chord             | `newChatShortcut.ts` + `package.json` keybindings + `sessionsKeyboard.ts` |
| List structure key / patch vs rebuild / nav caret | `webview/sessionsScript.ts` **and** `listPayload.ts` / `src/__test__/navAnchor.ts` + demos (keep in sync) |
| Discover paths / title / runStatus / groups | `sessionScanner.ts`                       |
| Resume / preview / continue prompt          | `sessionOpener.ts`                        |
| Official titles                             | `sessionTitles.ts`                        |
| UUID prefix expand                          | `sessionId.ts`                            |
| Commands / watchers / poll                  | `extension.ts`                            |
| Manifest / keybinding / view contrib        | `package.json` + nls files                |
| UI / command i18n                           | `l10n/` + `package.nls*.json` + `i18n.ts` |
| Marketplace publish workflow                | `.github/workflows/publish.yml`           |

## Known ceilings (intentional)

- Resume is best-effort against private IDE commands.
- Status is inferred, not live from the chat engine.
- Title DB needs local `sqlite3` CLI; silently falls back if missing/locked.
- macOS-oriented `local.db` / Application Support paths; Linux/Windows Qoder layouts may need path ports later.
- List scrollport is **`#root` only** (`html, body { overflow: hidden; max-height: 100% }`; `#root { flex: 1 1 0; min-height: 0; overflow-y: auto }`; New Chat + always-visible search input stay outside `#root`). Keep horizontal padding on `#root` so row hover does not flush into the scrollbar; style `#root` scrollbar thin + transparent track (VS Code slider tokens). Do not let the document scroll again — that yields dual scrollbars.
- Poll/`postList`: skip when `fingerprintListPayload` matches (ignores `scrollTop`). Webview patches rows in place when `listStructureKey` is unchanged; full HTML rebuild only on structure/empty changes. On full rebuild, restore **`#root.scrollTop` live** when a list is already mounted. New sessions appear as normal list inserts — no flash / scroll-into-view.
- Webview helpers are **not** injected via `.toString()`: runtime JS is duplicated in `sessionsScript.ts`; TS modules + demos can drift if only one side is edited. Upgrade path: host sends `structureKey` in the list payload, or a plain shared `.js` read as text — until then, always edit both.
