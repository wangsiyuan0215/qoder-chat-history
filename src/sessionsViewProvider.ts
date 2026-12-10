import * as fs from "fs";
import * as vscode from "vscode";
import { formatRelativeTimeLocalized, getUiStrings } from "./i18n";
import { buildHoverSnippet } from "./sessionOpener";
import { groupSessions, SessionScanner } from "./sessionScanner";
import type { ChatSession, SessionGroupId, SessionListPayload } from "./types";

const INITIAL_VISIBLE = 5;
const MORE_PAGE_SIZE = 8;
const PINNED_STATE_KEY = "pinnedSessionIds";
const ARCHIVED_STATE_KEY = "archivedSessionIds";
const VIEW_STATE_KEY = "sessionsViewState";
const FIXED_GROUPS = new Set<SessionGroupId>(["pinned", "today"]);
const DEFAULT_COLLAPSED = new Set<SessionGroupId>(["older", "archived"]);

interface ViewState {
  collapsedGroups: Partial<Record<SessionGroupId, boolean>>;
  scrollTop: number;
}

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const readIdList = (globalState: vscode.Memento, key: string): string[] => {
  const raw = globalState.get<unknown>(key, []);
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter(
    (id): id is string => typeof id === "string" && id.length > 0,
  );
};

export class SessionsViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "qoderChatHistory.sessions";

  private view?: vscode.WebviewView;
  private sessions: ChatSession[] = [];
  private query = "";
  private visible = false;
  private pinnedIds: string[] = [];
  private archivedIds: string[] = [];
  private scrollTop = 0;
  private highlightSessionId?: string;
  private knownSessionIds = new Set<string>();
  private bootstrappedIds = false;
  private readonly visibleCounts = new Map<SessionGroupId, number>();
  private readonly collapsedGroups = new Map<SessionGroupId, boolean>();
  private readonly previewCache = new Map<
    string,
    { mtimeMs: number; user: string; assistant: string }
  >();

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly globalState: vscode.Memento,
    private readonly scanner: SessionScanner,
    private readonly onOpenSession: (
      session: ChatSession,
      mode?: "resume" | "preview",
    ) => Promise<void>,
    private readonly onNewChat: () => Promise<void>,
  ) {
    this.pinnedIds = readIdList(globalState, PINNED_STATE_KEY);
    this.archivedIds = readIdList(globalState, ARCHIVED_STATE_KEY);
    this.restoreViewState();
    this.refresh();
  }

  get isVisible(): boolean {
    return this.visible;
  }

  get hasRunningSessions(): boolean {
    return this.sessions.some((session) => session.runStatus === "running");
  }

  getSearchQuery(): string {
    return this.query;
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = webviewView;
    webviewView.title = "";
    webviewView.description = "";
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (message) => {
      switch (message?.type) {
        case "ready":
          this.postList();
          break;
        case "refresh":
          this.refresh();
          break;
        case "search":
          this.query =
            typeof message.query === "string" ? message.query.trim() : "";
          void vscode.commands.executeCommand(
            "setContext",
            "qoderChatHistory.hasSearch",
            Boolean(this.query),
          );
          this.postList();
          break;
        case "openSession": {
          const session = this.sessions.find(
            (item) => item.sessionId === message.sessionId,
          );
          if (session) {
            const mode = message.mode === "preview" ? "preview" : "resume";
            this.scanner.setFocusedSessionId(session.sessionId);
            await this.onOpenSession(session, mode);
          }
          break;
        }
        case "previewSession": {
          if (typeof message.sessionId === "string") {
            this.postHoverPreview(message.sessionId);
          }
          break;
        }
        case "togglePin": {
          if (typeof message.sessionId === "string") {
            await this.togglePin(message.sessionId);
          }
          break;
        }
        case "toggleArchive": {
          if (typeof message.sessionId === "string") {
            await this.toggleArchive(message.sessionId);
          }
          break;
        }
        case "newChat":
          await this.onNewChat();
          break;
        case "loadMore": {
          const groupId = message.groupId as SessionGroupId;
          if (groupId) {
            const current = this.visibleCounts.get(groupId) ?? INITIAL_VISIBLE;
            this.visibleCounts.set(groupId, current + MORE_PAGE_SIZE);
            this.postList();
          }
          break;
        }
        case "toggleGroup": {
          const groupId = message.groupId as SessionGroupId;
          if (groupId && !FIXED_GROUPS.has(groupId)) {
            const collapsed = this.isCollapsed(groupId);
            this.collapsedGroups.set(groupId, !collapsed);
            this.persistViewState();
            this.postList();
          }
          break;
        }
        case "scroll": {
          if (
            typeof message.scrollTop === "number" &&
            Number.isFinite(message.scrollTop)
          ) {
            this.scrollTop = Math.max(0, message.scrollTop);
            this.persistViewState();
          }
          break;
        }
        case "highlightDone":
          this.highlightSessionId = undefined;
          break;
        default:
          break;
      }
    });

    webviewView.onDidChangeVisibility(() => {
      this.visible = webviewView.visible;
      if (webviewView.visible) {
        this.refresh();
      }
    });
    this.visible = webviewView.visible;
    this.postList();
  }

  refresh(): void {
    this.sessions = this.scanner.scan();
    this.pruneIdLists();
    this.detectNewSessions();
    this.postList();
  }

  setSearchQuery(query: string): void {
    this.query = query.trim();
    void vscode.commands.executeCommand(
      "setContext",
      "qoderChatHistory.hasSearch",
      Boolean(this.query),
    );
    this.postList();
  }

  clearSearch(): void {
    this.setSearchQuery("");
  }

  private restoreViewState(): void {
    const raw = this.globalState.get<unknown>(VIEW_STATE_KEY);
    if (!raw || typeof raw !== "object") {
      return;
    }
    const state = raw as ViewState;
    if (
      typeof state.scrollTop === "number" &&
      Number.isFinite(state.scrollTop)
    ) {
      this.scrollTop = Math.max(0, state.scrollTop);
    }
    if (state.collapsedGroups && typeof state.collapsedGroups === "object") {
      for (const [id, collapsed] of Object.entries(state.collapsedGroups)) {
        if (typeof collapsed === "boolean") {
          this.collapsedGroups.set(id as SessionGroupId, collapsed);
        }
      }
    }
  }

  private persistViewState(): void {
    const collapsedGroups: Partial<Record<SessionGroupId, boolean>> = {};
    for (const [id, collapsed] of this.collapsedGroups.entries()) {
      collapsedGroups[id] = collapsed;
    }
    // Also persist defaults that were never toggled so restore is stable.
    for (const id of DEFAULT_COLLAPSED) {
      if (!(id in collapsedGroups)) {
        collapsedGroups[id] = true;
      }
    }
    const payload: ViewState = {
      collapsedGroups,
      scrollTop: this.scrollTop,
    };
    void this.globalState.update(VIEW_STATE_KEY, payload);
  }

  private isCollapsed(groupId: SessionGroupId): boolean {
    if (this.collapsedGroups.has(groupId)) {
      return Boolean(this.collapsedGroups.get(groupId));
    }
    return DEFAULT_COLLAPSED.has(groupId);
  }

  private async togglePin(sessionId: string): Promise<void> {
    const idx = this.pinnedIds.indexOf(sessionId);
    if (idx >= 0) {
      this.pinnedIds.splice(idx, 1);
    } else {
      this.pinnedIds.unshift(sessionId);
      this.archivedIds = this.archivedIds.filter((id) => id !== sessionId);
      await this.globalState.update(ARCHIVED_STATE_KEY, this.archivedIds);
    }
    await this.globalState.update(PINNED_STATE_KEY, this.pinnedIds);
    this.postList();
  }

  private async toggleArchive(sessionId: string): Promise<void> {
    const idx = this.archivedIds.indexOf(sessionId);
    if (idx >= 0) {
      this.archivedIds.splice(idx, 1);
    } else {
      this.archivedIds.unshift(sessionId);
      this.pinnedIds = this.pinnedIds.filter((id) => id !== sessionId);
      await this.globalState.update(PINNED_STATE_KEY, this.pinnedIds);
    }
    await this.globalState.update(ARCHIVED_STATE_KEY, this.archivedIds);
    this.postList();
  }

  private postHoverPreview(sessionId: string): void {
    if (!this.view) {
      return;
    }
    const session = this.sessions.find((item) => item.sessionId === sessionId);
    if (!session) {
      void this.view.webview.postMessage({
        type: "previewSnippet",
        sessionId,
        user: "",
        assistant: "",
      });
      return;
    }

    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(session.transcriptPath).mtimeMs;
    } catch {
      // ignore
    }
    const cached = this.previewCache.get(session.transcriptPath);
    const snippet =
      cached && cached.mtimeMs === mtimeMs
        ? cached
        : (() => {
            const next = buildHoverSnippet(session);
            this.previewCache.set(session.transcriptPath, next);
            return next;
          })();

    void this.view.webview.postMessage({
      type: "previewSnippet",
      sessionId,
      user: snippet.user,
      assistant: snippet.assistant,
    });
  }

  private pruneIdLists(): void {
    const existing = new Set(this.sessions.map((session) => session.sessionId));
    const nextPinned = this.pinnedIds.filter((id) => existing.has(id));
    const nextArchived = this.archivedIds.filter((id) => existing.has(id));
    if (nextPinned.length !== this.pinnedIds.length) {
      this.pinnedIds = nextPinned;
      void this.globalState.update(PINNED_STATE_KEY, this.pinnedIds);
    }
    if (nextArchived.length !== this.archivedIds.length) {
      this.archivedIds = nextArchived;
      void this.globalState.update(ARCHIVED_STATE_KEY, this.archivedIds);
    }
  }

  private detectNewSessions(): void {
    const currentIds = this.sessions.map((session) => session.sessionId);
    const currentSet = new Set(currentIds);

    if (!this.bootstrappedIds) {
      this.knownSessionIds = currentSet;
      this.bootstrappedIds = true;
      this.highlightSessionId = undefined;
      return;
    }

    const newcomers = this.sessions.filter(
      (session) => !this.knownSessionIds.has(session.sessionId),
    );
    this.knownSessionIds = currentSet;

    if (!this.visible || newcomers.length === 0) {
      this.highlightSessionId = undefined;
      return;
    }

    newcomers.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    this.highlightSessionId = newcomers[0]?.sessionId;
  }

  private getFilteredSessions(): ChatSession[] {
    if (!this.query) {
      return this.sessions;
    }
    const q = this.query.toLowerCase();
    return this.sessions.filter((session) => {
      return (
        session.title.toLowerCase().includes(q) ||
        session.projectLabel.toLowerCase().includes(q) ||
        session.sessionId.toLowerCase().includes(q) ||
        (session.cwd?.toLowerCase().includes(q) ?? false)
      );
    });
  }

  private buildPayload(): SessionListPayload {
    const strings = getUiStrings();
    const pinnedSet = new Set(this.pinnedIds);
    const archivedSet = new Set(this.archivedIds);
    const highlightSessionId = this.highlightSessionId;
    const groups = groupSessions(
      this.getFilteredSessions(),
      this.pinnedIds,
      this.archivedIds,
    ).map((group) => {
      const collapsible = !FIXED_GROUPS.has(group.id);
      const collapsed = collapsible ? this.isCollapsed(group.id) : false;
      const visibleCount = this.visibleCounts.get(group.id) ?? INITIAL_VISIBLE;
      const sliced = collapsed ? [] : group.sessions.slice(0, visibleCount);
      return {
        id: group.id,
        label: strings.groups[group.id],
        count: group.sessions.length,
        collapsible,
        collapsed,
        visibleCount,
        hasMore: !collapsed && visibleCount < group.sessions.length,
        sessions: sliced.map((session) => ({
          sessionId: session.sessionId,
          title: session.title,
          relativeTime: formatRelativeTimeLocalized(session.timestamp),
          runStatus: session.runStatus,
          pinned: pinnedSet.has(session.sessionId),
          archived: archivedSet.has(session.sessionId),
        })),
      };
    });

    // Consume one-shot highlight after including it once.
    if (highlightSessionId) {
      this.highlightSessionId = undefined;
    }

    return {
      query: this.query,
      highlightSessionId,
      scrollTop: this.scrollTop,
      strings: {
        empty: strings.empty,
        emptySearch: strings.emptySearch,
        more: strings.more,
        pin: strings.pin,
        unpin: strings.unpin,
        archive: strings.archive,
        unarchive: strings.unarchive,
        previewUser: strings.previewUser,
        previewAssistant: strings.previewAssistant,
        previewEmpty: strings.previewEmpty,
      },
      groups,
    };
  }

  private postList(): void {
    if (!this.view) {
      return;
    }
    void this.view.webview.postMessage({
      type: "list",
      payload: this.buildPayload(),
    });
  }

  private getHtml(_webview: vscode.Webview): string {
    const nonce = String(Date.now());
    const strings = getUiStrings();
    const lang = vscode.env.language || "en";
    return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: var(--vscode-sideBarTitle-background, var(--vscode-sideBar-background));
      --fg: var(--vscode-sideBar-foreground, var(--vscode-foreground));
      --muted: var(--vscode-descriptionForeground);
      --hover: var(--vscode-list-hoverBackground);
      --focus: var(--vscode-focusBorder);
      --icon: var(--vscode-icon-foreground, var(--fg));
    }
    * { box-sizing: border-box; }
    html, body {
      height: 100%;
      background: var(--bg);
    }
    body {
      margin: 0;
      padding: 0 4px 10px;
      font: 12px/1.4 var(--vscode-font-family);
      color: var(--fg);
      overflow: auto;
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 0;
      margin: 0 0 6px;
    }
    .action {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 5px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--fg);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .action:hover { background: var(--hover); }
    .action.selected {
      background: var(--vscode-list-activeSelectionBackground, var(--hover));
      color: var(--vscode-list-activeSelectionForeground, var(--fg));
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .action.selected .action-icon { color: inherit; }
    .action-icon {
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--icon);
      flex: 0 0 auto;
    }
    .action-icon svg {
      width: 14px;
      height: 14px;
      display: block;
      fill: currentColor;
    }
    .search-wrap {
      display: none;
      margin: 0 4px 8px;
    }
    .search-wrap.open { display: block; }
    .search-wrap input {
      width: 100%;
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid var(--vscode-input-border, rgba(127,127,127,.35));
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      outline: none;
      font: inherit;
    }
    .group { margin-bottom: 4px; }
    .group-title {
      display: flex;
      align-items: center;
      gap: 4px;
      width: 100%;
      margin: 8px 2px 4px;
      padding: 2px 8px;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
      font-size: 12px;
      text-align: left;
      justify-content: flex-start;
    }
    .group-title.collapsible { cursor: pointer; border-radius: 4px; }
    .group-title.collapsible:hover { background: var(--hover); }
    .group-label { flex: 0 0 auto; }
    .group-count {
      color: var(--muted);
      font-weight: 500;
      flex: 0 0 auto;
    }
    .chevron {
      width: 12px;
      height: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--muted);
      flex: 0 0 auto;
      margin-left: 2px;
    }
    .chevron svg {
      width: 12px;
      height: 12px;
      display: block;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
      transition: transform 0.12s ease;
    }
    .chevron.expanded svg { transform: rotate(90deg); }
    .group-items {
      display: flex;
      flex-direction: column;
      gap: 0;
      padding-left: 12px;
    }
    .session {
      display: grid;
      grid-template-columns: 14px 1fr auto;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 6px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .session:hover { background: var(--hover); }
    .session.selected {
      background: var(--vscode-list-activeSelectionBackground, var(--hover));
      color: var(--vscode-list-activeSelectionForeground, var(--fg));
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .session.selected .meta { color: inherit; opacity: 0.85; }
    .session:focus {
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .session.flash {
      animation: session-flash 1.1s ease;
    }
    @keyframes session-flash {
      0% { background: color-mix(in srgb, var(--focus) 35%, transparent); }
      100% { background: transparent; }
    }
    .pin-btn, .archive-btn {
      width: 22px;
      height: 22px;
      padding: 0;
      margin: -4px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--icon);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
      z-index: 1;
    }
    .pin-btn:hover, .archive-btn:hover {
      background: rgba(127, 127, 127, 0.35);
      color: var(--fg);
    }
    .pin-btn:focus, .archive-btn:focus {
      outline: 1px solid var(--focus);
      outline-offset: 1px;
    }
    .tip {
      position: fixed;
      z-index: 1100;
      max-width: min(220px, calc(100vw - 12px));
      padding: 3px 7px;
      border-radius: 3px;
      border: 1px solid var(--vscode-editorWidget-border, rgba(127,127,127,.4));
      background: var(--vscode-editorWidget-background, var(--vscode-menu-background, #252526));
      color: var(--vscode-editorWidget-foreground, var(--fg));
      box-shadow: 0 2px 8px rgba(0,0,0,.3);
      font-size: 11px;
      line-height: 1.35;
      white-space: nowrap;
      pointer-events: none;
    }
    .tip[hidden] { display: none; }
    .status-face svg,
    .pin-face svg,
    .archive-btn svg {
      width: 14px;
      height: 14px;
      display: block;
    }
    .status-face svg { fill: currentColor; }
    .pin-face { display: none; color: var(--icon); }
    .pin-face svg, .archive-btn svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.166;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .session:hover .status-face,
    .session.pinned .status-face { display: none; }
    .session:hover .pin-face,
    .session.pinned .pin-face { display: block; }
    .session.pinned .pin-face { color: var(--fg); }
    .session.archived .archive-btn { color: var(--fg); }
    .status-face.busy svg {
      animation: aicoding-chat-status-spin 1s linear infinite;
    }
    @keyframes aicoding-chat-status-spin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .status-face.busy svg { animation: none; }
      .session.flash { animation: none; background: var(--hover); }
    }
    .title {
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .meta {
      color: var(--muted);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      min-width: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
    }
    .meta-time { display: inline; }
    .meta-archive { display: none; }
    .session:hover .meta-time { display: none; }
    .session:hover .meta-archive { display: inline-flex; }
    .session.archived .meta-time { display: none; }
    .session.archived .meta-archive { display: inline-flex; }
    .hover-preview {
      position: fixed;
      z-index: 900;
      box-sizing: border-box;
      padding: 8px 10px;
      border: 1px solid var(--vscode-editorWidget-border, rgba(127,127,127,.35));
      border-radius: 6px;
      background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
      color: var(--vscode-editorWidget-foreground, var(--fg));
      box-shadow: 0 2px 10px rgba(0,0,0,.28);
      pointer-events: none;
      font-size: 11px;
      line-height: 1.45;
      max-height: min(180px, 40vh);
      overflow: auto;
    }
    .hover-preview[hidden] { display: none; }
    .hover-role {
      color: var(--muted);
      font-weight: 600;
      margin: 0 0 2px;
    }
    .hover-role + .hover-text + .hover-role { margin-top: 8px; }
    .hover-text {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
      color: var(--fg);
    }
    .more {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      margin: 0;
      padding: 6px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      font: inherit;
      text-align: left;
      text-decoration: none;
    }
    .more:hover {
      background: var(--hover);
      color: var(--fg);
    }
    .more.selected {
      background: var(--vscode-list-activeSelectionBackground, var(--hover));
      color: var(--vscode-list-activeSelectionForeground, var(--fg));
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .more-icon {
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
    }
    .more-icon svg {
      width: 14px;
      height: 14px;
      display: block;
      fill: currentColor;
    }
    .empty {
      color: var(--muted);
      padding: 16px 8px;
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="actions">
    <button class="action" id="newChatBtn" type="button" tabindex="-1" data-nav-id="action:newChat">
      <span class="action-icon" aria-hidden="true">
        <svg viewBox="0 0 14 14"><path d="M7.583 2.333a.583.583 0 1 0-1.166 0v4.084H2.333a.583.583 0 1 0 0 1.166h4.084v4.084a.583.583 0 1 0 1.166 0V7.583h4.084a.583.583 0 1 0 0-1.166H7.583V2.333Z"/></svg>
      </span>
      <span>${escapeHtml(strings.newChat)}</span>
    </button>
    <button class="action" id="searchBtn" type="button" tabindex="-1" data-nav-id="action:search">
      <span class="action-icon" aria-hidden="true">
        <svg viewBox="0 0 14 14"><path fill-rule="evenodd" clip-rule="evenodd" d="M6.417 1.75a4.667 4.667 0 1 0 2.98 8.254l2.3 2.3a.583.583 0 0 0 .824-.824l-2.3-2.3A4.667 4.667 0 0 0 6.417 1.75Zm-3.5 4.667a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0Z"/></svg>
      </span>
      <span>${escapeHtml(strings.search)}</span>
    </button>
  </div>
  <div class="search-wrap" id="searchWrap">
    <input id="searchInput" type="search" placeholder="${escapeHtml(strings.searchPlaceholder)}" />
  </div>
  <div id="root"><div class="empty">${escapeHtml(strings.loading)}</div></div>
  <div id="hoverPreview" class="hover-preview" hidden></div>
  <div id="tip" class="tip" hidden></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const root = document.getElementById('root');
    const hoverPreview = document.getElementById('hoverPreview');
    const tip = document.getElementById('tip');
    const searchWrap = document.getElementById('searchWrap');
    const searchInput = document.getElementById('searchInput');
    const sessionItemSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="2.25"/></svg>';
    const loadingSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.167a.583.583 0 0 1 .583.583V3.5a.583.583 0 1 1-1.166 0V1.75A.583.583 0 0 1 7 1.167Zm0 8.75a.583.583 0 0 1 .583.583v1.75a.583.583 0 1 1-1.166 0V10.5A.583.583 0 0 1 7 9.917ZM12.833 7a.583.583 0 0 1-.583.583H10.5a.583.583 0 1 1 0-1.166h1.75a.583.583 0 0 1 .583.583Zm-8.75 0a.583.583 0 0 1-.583.583H1.75a.583.583 0 1 1 0-1.166H3.5A.583.583 0 0 1 4.083 7Zm7.042 4.125a.583.583 0 0 1-.825 0L9.063 9.887a.583.583 0 0 1 .824-.824l1.238 1.236a.583.583 0 0 1 0 .826ZM4.937 4.937a.583.583 0 0 1-.825 0L2.877 3.701a.583.583 0 0 1 .825-.826l1.236 1.237a.583.583 0 0 1 0 .825Zm-2.061 6.188a.583.583 0 0 1 0-.825l1.237-1.237a.583.583 0 1 1 .825.824L3.7 11.125a.583.583 0 0 1-.825 0Zm6.187-6.188a.583.583 0 0 1 0-.825l1.236-1.237a.584.584 0 0 1 .826.825L9.887 4.937a.583.583 0 0 1-.824 0Z"/></svg>';
    const pinSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 9.333V12.25M5.25 6.277a1.167 1.167 0 0 1-.648 1.044l-1.038.525A1.167 1.167 0 0 0 2.917 8.89v.443c0 .322.261.584.583.584h7c.322 0 .583-.262.583-.584v-.443a1.167 1.167 0 0 0-.647-1.044l-1.038-.525A1.167 1.167 0 0 1 8.75 6.277V3.5a1.75 1.75 0 1 0-3.5 0v2.777Z"/></svg>';
    const archiveSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1.75 2.333h10.5v1.75H1.75V2.333ZM2.917 4.083v6.417c0 .644.523 1.167 1.167 1.167h5.832c.644 0 1.167-.523 1.167-1.167V4.083M5.25 6.417h3.5"/></svg>';
    const unarchiveSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1.75 2.333h10.5v1.75H1.75V2.333ZM2.917 4.083v6.417c0 .644.523 1.167 1.167 1.167h5.832c.644 0 1.167-.523 1.167-1.167V4.083M7 10.083V6.417M5.25 7.583 7 5.833 8.75 7.583"/></svg>';
    let searchTimer;
    let scrollTimer;
    let hoverTimer;
    let leaveTimer;
    let hoverSessionId = '';
    let selectedNavId = '';
    let restoreScrollTop = 0;
    const newChatBtn = document.getElementById('newChatBtn');
    const searchBtn = document.getElementById('searchBtn');
    let ui = {
      empty: ${JSON.stringify(strings.empty)},
      emptySearch: ${JSON.stringify(strings.emptySearch)},
      more: ${JSON.stringify(strings.more)},
      pin: ${JSON.stringify(strings.pin)},
      unpin: ${JSON.stringify(strings.unpin)},
      archive: ${JSON.stringify(strings.archive)},
      unarchive: ${JSON.stringify(strings.unarchive)},
      previewUser: ${JSON.stringify(strings.previewUser)},
      previewAssistant: ${JSON.stringify(strings.previewAssistant)},
      previewEmpty: ${JSON.stringify(strings.previewEmpty)}
    };

    const escapeHtml = (value) => String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

    const clearHoverPreviewVisual = () => {
      hoverPreview.hidden = true;
      hoverPreview.innerHTML = '';
      hoverPreview.style.width = '';
    };

    const hideHoverPreview = () => {
      clearTimeout(hoverTimer);
      clearTimeout(leaveTimer);
      hoverTimer = undefined;
      leaveTimer = undefined;
      hoverSessionId = '';
      clearHoverPreviewVisual();
    };

    const requestHoverPreview = (sessionId, delayMs) => {
      clearTimeout(hoverTimer);
      hoverSessionId = sessionId;
      hoverTimer = setTimeout(() => {
        if (hoverSessionId !== sessionId) return;
        vscode.postMessage({ type: 'previewSession', sessionId });
      }, delayMs);
    };

    const placePreviewBelowRow = (el, anchorRect) => {
      const pad = 4;
      const width = Math.max(120, Math.min(anchorRect.width, window.innerWidth - pad * 2));
      el.style.width = width + 'px';
      el.style.left = Math.max(pad, Math.min(anchorRect.left, window.innerWidth - width - pad)) + 'px';
      el.style.top = (anchorRect.bottom + 2) + 'px';
      const rect = el.getBoundingClientRect();
      if (rect.bottom > window.innerHeight - pad) {
        el.style.top = Math.max(pad, anchorRect.top - rect.height - 2) + 'px';
      }
    };

    const showHoverPreview = (sessionId, user, assistant, anchorRect) => {
      if (sessionId !== hoverSessionId) return;
      let html = '';
      if (user) {
        html += '<div class="hover-role">' + escapeHtml(ui.previewUser) + '</div>' +
          '<p class="hover-text">' + escapeHtml(user) + '</p>';
      }
      if (assistant) {
        html += '<div class="hover-role">' + escapeHtml(ui.previewAssistant) + '</div>' +
          '<p class="hover-text">' + escapeHtml(assistant) + '</p>';
      }
      if (!html) {
        html = '<p class="hover-text">' + escapeHtml(ui.previewEmpty) + '</p>';
      }
      hoverPreview.innerHTML = html;
      hoverPreview.hidden = false;
      placePreviewBelowRow(hoverPreview, anchorRect);
    };

    const isHoveringSession = (sessionId) => {
      if (!sessionId) return false;
      const row = root.querySelector('[data-session-id="' + CSS.escape(sessionId) + '"]');
      return Boolean(row && row.matches(':hover'));
    };

    const getNavId = (el) => {
      if (!el) return '';
      if (el.dataset && el.dataset.navId) return el.dataset.navId;
      if (el.dataset && el.dataset.sessionId) return 'session:' + el.dataset.sessionId;
      if (el.dataset && el.dataset.moreGroup) return 'more:' + el.dataset.moreGroup;
      return '';
    };

    const getNavItems = () => {
      const items = [];
      if (newChatBtn) items.push(newChatBtn);
      if (searchBtn) items.push(searchBtn);
      root.querySelectorAll('.session, .more').forEach((el) => items.push(el));
      return items;
    };

    const openSearch = () => {
      searchWrap.classList.add('open');
      searchInput.focus();
      searchInput.select();
    };

    const findNavItem = (navId) => getNavItems().find((el) => getNavId(el) === navId);

    const setSelectedNav = (navId, scrollIntoView) => {
      selectedNavId = navId || '';
      getNavItems().forEach((el) => {
        const on = getNavId(el) === selectedNavId;
        el.classList.toggle('selected', on);
        el.tabIndex = on ? 0 : -1;
      });
      if (!selectedNavId || !scrollIntoView) return;
      const el = findNavItem(selectedNavId);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest' });
      el.focus({ preventScroll: true });
    };

    const moveSelection = (delta) => {
      const items = getNavItems();
      if (items.length === 0) return;
      const idx = items.findIndex((el) => getNavId(el) === selectedNavId);
      // No selection yet: Down → New Chat (first); Up → last session/More.
      const next = idx < 0
        ? (delta > 0 ? 0 : items.length - 1)
        : Math.max(0, Math.min(items.length - 1, idx + delta));
      setSelectedNav(getNavId(items[next]), true);
    };

    const openSessionById = (sessionId, altKey) => {
      if (!sessionId) return;
      vscode.postMessage({
        type: 'openSession',
        sessionId,
        mode: altKey ? 'preview' : 'resume'
      });
    };

    const activateSelected = (altKey) => {
      const el = findNavItem(selectedNavId);
      if (!el) return;
      if (el === newChatBtn || selectedNavId === 'action:newChat') {
        vscode.postMessage({ type: 'newChat' });
        return;
      }
      if (el === searchBtn || selectedNavId === 'action:search') {
        openSearch();
        return;
      }
      if (el.dataset.moreGroup) {
        vscode.postMessage({ type: 'loadMore', groupId: el.dataset.moreGroup });
        return;
      }
      if (el.dataset.sessionId) {
        openSessionById(el.dataset.sessionId, altKey);
      }
    };

    const hideTip = () => {
      tip.hidden = true;
      tip.textContent = '';
    };

    const showTip = (el) => {
      const text = el.getAttribute('aria-label');
      if (!text) {
        hideTip();
        return;
      }
      tip.textContent = text;
      tip.hidden = false;
      const rect = el.getBoundingClientRect();
      const tipRect = tip.getBoundingClientRect();
      let left = rect.left + (rect.width - tipRect.width) / 2;
      let top = rect.top - tipRect.height - 5;
      left = Math.max(4, Math.min(left, window.innerWidth - tipRect.width - 4));
      if (top < 4) {
        top = rect.bottom + 5;
      }
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    };

    const render = (payload) => {
      const keepHoverId = hoverSessionId;
      const keepSelectedId = selectedNavId;
      hideTip();
      clearTimeout(hoverTimer);
      clearTimeout(leaveTimer);
      hoverTimer = undefined;
      leaveTimer = undefined;
      clearHoverPreviewVisual();
      if (payload.strings) {
        ui = payload.strings;
      }
      if (typeof payload.scrollTop === 'number') {
        restoreScrollTop = payload.scrollTop;
      }
      if (payload.query) {
        searchWrap.classList.add('open');
        searchInput.value = payload.query;
      }

      if (!payload.groups || payload.groups.length === 0) {
        hoverSessionId = '';
        root.innerHTML = '<div class="empty">' + escapeHtml(payload.query ? ui.emptySearch : ui.empty) + '</div>';
        if (keepSelectedId === 'action:newChat' || keepSelectedId === 'action:search') {
          setSelectedNav(keepSelectedId, false);
        } else {
          selectedNavId = '';
          [newChatBtn, searchBtn].forEach((btn) => {
            if (!btn) return;
            btn.classList.remove('selected');
            btn.tabIndex = -1;
          });
        }
        return;
      }

      root.innerHTML = payload.groups.map((group) => {
        const chevron = group.collapsible
          ? ('<span class="chevron' + (group.collapsed ? '' : ' expanded') + '" aria-hidden="true">' +
              '<svg viewBox="0 0 16 16"><polyline points="6 4 10 8 6 12"/></svg>' +
            '</span>')
          : '';
        const titleClass = 'group-title' + (group.collapsible ? ' collapsible' : '');
        const titleAttrs = group.collapsible
          ? ' type="button" data-group-id="' + escapeHtml(group.id) + '" aria-expanded="' + String(!group.collapsed) + '"'
          : ' type="button" disabled style="opacity:1"';

        const sessions = group.sessions.map((session) => {
          const busy = session.runStatus === 'running';
          const pinned = Boolean(session.pinned);
          const archived = Boolean(session.archived);
          const icon = busy ? loadingSvg : sessionItemSvg;
          const statusClass = busy ? 'status-face busy' : 'status-face';
          const pinAria = escapeHtml(pinned ? ui.unpin : ui.pin);
          const archiveAria = escapeHtml(archived ? ui.unarchive : ui.archive);
          const rowClass = 'session'
            + (pinned ? ' pinned' : '')
            + (archived ? ' archived' : '');
          return (
            '<div class="' + rowClass + '" role="option" tabindex="-1" data-nav-id="session:' + escapeHtml(session.sessionId) + '" data-session-id="' + escapeHtml(session.sessionId) + '">' +
              '<button class="pin-btn" type="button" data-pin-id="' + escapeHtml(session.sessionId) + '" aria-label="' + pinAria + '">' +
                '<span class="' + statusClass + '">' + icon + '</span>' +
                '<span class="pin-face">' + pinSvg + '</span>' +
              '</button>' +
              '<div class="title" title="' + escapeHtml(session.title) + '">' + escapeHtml(session.title) + '</div>' +
              '<div class="meta">' +
                '<span class="meta-time">' + escapeHtml(session.relativeTime) + '</span>' +
                '<button class="archive-btn meta-archive" type="button" data-archive-id="' + escapeHtml(session.sessionId) + '" aria-label="' + archiveAria + '">' +
                  (archived ? unarchiveSvg : archiveSvg) +
                '</button>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        const more = group.hasMore
          ? ('<button class="more" type="button" tabindex="-1" data-nav-id="more:' + escapeHtml(group.id) + '" data-more-group="' + escapeHtml(group.id) + '">' +
              '<span class="more-icon" aria-hidden="true">' +
                '<svg viewBox="0 0 16 16"><circle cx="3" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="13" cy="8" r="1.5"/></svg>' +
              '</span>' +
              '<span>' + escapeHtml(ui.more) + '</span>' +
            '</button>')
          : '';

        return (
          '<div class="group">' +
            '<button class="' + titleClass + '"' + titleAttrs + '>' +
              '<span class="group-label">' + escapeHtml(group.label) + '</span>' +
              '<span class="group-count">(' + group.count + ')</span>' +
              chevron +
            '</button>' +
            '<div class="group-items">' +
              sessions +
              more +
            '</div>' +
          '</div>'
        );
      }).join('');

      requestAnimationFrame(() => {
        document.documentElement.scrollTop = restoreScrollTop;
        document.body.scrollTop = restoreScrollTop;

        if (keepSelectedId && findNavItem(keepSelectedId)) {
          setSelectedNav(keepSelectedId, false);
        } else {
          selectedNavId = '';
          [newChatBtn, searchBtn].forEach((btn) => {
            if (!btn) return;
            btn.classList.remove('selected');
            btn.tabIndex = -1;
          });
        }

        // List refresh replaces DOM; keep preview if the pointer is still on that row.
        if (keepHoverId) {
          const row = root.querySelector('[data-session-id="' + CSS.escape(keepHoverId) + '"]');
          if (row && row.matches(':hover')) {
            requestHoverPreview(keepHoverId, 0);
          } else {
            hoverSessionId = '';
          }
        }

        const highlightId = payload.highlightSessionId;
        if (!highlightId) return;
        const row = root.querySelector('[data-session-id="' + CSS.escape(highlightId) + '"]');
        if (!row) {
          vscode.postMessage({ type: 'highlightDone' });
          return;
        }
        row.classList.add('flash');
        row.scrollIntoView({ block: 'nearest' });
        setTimeout(() => {
          row.classList.remove('flash');
          vscode.postMessage({ type: 'highlightDone' });
        }, 1100);
      });
    };

    root.addEventListener('pointerover', (event) => {
      const actionBtn = event.target.closest('.pin-btn, .archive-btn');
      if (actionBtn) {
        showTip(actionBtn);
      }
    }, true);

    root.addEventListener('pointerout', (event) => {
      const actionBtn = event.target.closest('.pin-btn, .archive-btn');
      if (!actionBtn) return;
      const related = event.relatedTarget;
      if (related && actionBtn.contains(related)) return;
      hideTip();
    }, true);

    root.addEventListener('click', (event) => {
      hideTip();
      hideHoverPreview();
      const more = event.target.closest('[data-more-group]');
      if (more) {
        setSelectedNav(getNavId(more), false);
        vscode.postMessage({ type: 'loadMore', groupId: more.dataset.moreGroup });
        return;
      }
      const archive = event.target.closest('[data-archive-id]');
      if (archive) {
        event.preventDefault();
        event.stopPropagation();
        vscode.postMessage({ type: 'toggleArchive', sessionId: archive.dataset.archiveId });
        return;
      }
      const pin = event.target.closest('[data-pin-id]');
      if (pin) {
        event.preventDefault();
        event.stopPropagation();
        vscode.postMessage({ type: 'togglePin', sessionId: pin.dataset.pinId });
        return;
      }
      const groupTitle = event.target.closest('.group-title.collapsible');
      if (groupTitle) {
        vscode.postMessage({ type: 'toggleGroup', groupId: groupTitle.dataset.groupId });
        return;
      }
      const session = event.target.closest('.session');
      if (session) {
        setSelectedNav(getNavId(session), false);
        openSessionById(session.dataset.sessionId, event.altKey);
      }
    });

    root.addEventListener('pointerover', (event) => {
      const session = event.target.closest('.session');
      if (!session) return;
      clearTimeout(leaveTimer);
      leaveTimer = undefined;
      const sessionId = session.dataset.sessionId;
      if (sessionId === hoverSessionId && !hoverPreview.hidden) return;
      requestHoverPreview(sessionId, sessionId === hoverSessionId ? 0 : 280);
    });

    root.addEventListener('pointerout', (event) => {
      const session = event.target.closest('.session');
      if (!session) return;
      const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
      if (related && session.contains(related)) return;
      const next = related && related.closest ? related.closest('.session') : null;
      if (next && next.dataset.sessionId === session.dataset.sessionId) return;

      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        leaveTimer = undefined;
        if (isHoveringSession(hoverSessionId)) return;
        hideHoverPreview();
      }, 80);
    });

    document.addEventListener('keydown', (event) => {
      if (event.target === searchInput) return;

      if (event.key === 'Escape') {
        hideTip();
        hideHoverPreview();
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        hideTip();
        hideHoverPreview();
        moveSelection(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }

      if (event.key !== 'Enter' && event.key !== ' ') return;

      const archive = event.target.closest('[data-archive-id]');
      if (archive) {
        event.preventDefault();
        vscode.postMessage({ type: 'toggleArchive', sessionId: archive.dataset.archiveId });
        return;
      }
      const pin = event.target.closest('[data-pin-id]');
      if (pin) {
        event.preventDefault();
        vscode.postMessage({ type: 'togglePin', sessionId: pin.dataset.pinId });
        return;
      }

      if (!selectedNavId && !event.target.closest('.session, .more, .action')) return;
      event.preventDefault();
      activateSelected(event.altKey);
    });

    document.addEventListener('mousedown', () => {
      hideTip();
      hideHoverPreview();
    });

    window.addEventListener('blur', () => {
      hideTip();
      hideHoverPreview();
    });
    window.addEventListener('resize', () => {
      hideTip();
      hideHoverPreview();
    });

    newChatBtn.addEventListener('click', () => {
      setSelectedNav('action:newChat', false);
      vscode.postMessage({ type: 'newChat' });
    });

    searchBtn.addEventListener('click', () => {
      setSelectedNav('action:search', false);
      openSearch();
    });

    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        vscode.postMessage({ type: 'search', query: searchInput.value });
      }, 160);
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        searchInput.value = '';
        searchWrap.classList.remove('open');
        vscode.postMessage({ type: 'search', query: '' });
      }
    });

    const reportScroll = () => {
      hideTip();
      hideHoverPreview();
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        const top = document.documentElement.scrollTop || document.body.scrollTop || 0;
        restoreScrollTop = top;
        vscode.postMessage({ type: 'scroll', scrollTop: top });
      }, 120);
    };
    window.addEventListener('scroll', reportScroll, { passive: true });

    window.addEventListener('message', (event) => {
      const message = event.data;
      if (message?.type === 'list') {
        render(message.payload || { groups: [], query: '' });
        return;
      }
      if (message?.type === 'previewSnippet') {
        if (message.sessionId !== hoverSessionId) return;
        const row = root.querySelector('[data-session-id="' + CSS.escape(message.sessionId) + '"]');
        if (!row) {
          hideHoverPreview();
          return;
        }
        showHoverPreview(
          message.sessionId,
          message.user || '',
          message.assistant || '',
          row.getBoundingClientRect()
        );
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}
