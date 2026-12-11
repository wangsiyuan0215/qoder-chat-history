import * as vscode from "vscode";
import { formatRelativeTimeLocalized, getUiStrings } from "./i18n";
import { resolvePreservedNavId } from "./navAnchor";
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
    if (this.archivedIds.includes(sessionId)) {
      return;
    }
    const idx = this.pinnedIds.indexOf(sessionId);
    if (idx >= 0) {
      this.pinnedIds.splice(idx, 1);
    } else {
      this.pinnedIds.unshift(sessionId);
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
      margin: 0;
    }
    #root {
      margin-top: 14px;
    }
    .search-wrap.open + #root {
      margin-top: 0;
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
      position: relative;
      margin: 2px 4px 22px;
    }
    .search-wrap.open { display: block; }
    .search-wrap input {
      width: 100%;
      padding: 6px 28px 6px 8px;
      border-radius: 6px;
      border: 1px solid var(--vscode-input-border, rgba(127,127,127,.35));
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      outline: none;
      font: inherit;
    }
    .search-wrap input::-webkit-search-cancel-button,
    .search-wrap input::-webkit-search-decoration {
      -webkit-appearance: none;
      appearance: none;
    }
    .search-clear {
      position: absolute;
      right: 4px;
      top: 50%;
      transform: translateY(-50%);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      padding: 0;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--icon);
      cursor: pointer;
    }
    .search-clear[hidden] { display: none; }
    .search-clear:hover { background: var(--hover); color: var(--fg); }
    .search-clear svg {
      width: 12px;
      height: 12px;
      display: block;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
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
      line-height: 16px;
      text-align: left;
      justify-content: flex-start;
    }
    .group-title.collapsible { cursor: pointer; border-radius: 4px; }
    .group-title.collapsible:hover { color: #000; }
    .group-title.collapsible:hover .group-count,
    .group-title.collapsible:hover .chevron { color: inherit; }
    .group-label,
    .group-count {
      display: inline-flex;
      align-items: center;
      flex: 0 0 auto;
      line-height: 16px;
    }
    .group-count {
      color: var(--muted);
      font-weight: 500;
    }
    .chevron {
      width: 12px;
      height: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--muted);
      flex: 0 0 auto;
      line-height: 0;
      transform: translateY(1px);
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
      transform-origin: center;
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
    .archive-btn svg {
      width: 16px;
      height: 16px;
      fill: currentColor;
      stroke: none;
    }
    .session.archived .archive-btn svg {
      width: 13px;
      height: 13px;
    }
    .status-face svg { fill: currentColor; }
    .pin-face { display: none; color: var(--icon); }
    .pin-face svg { fill: currentColor; stroke: none; }
    .session:hover .status-face,
    .session.pinned .status-face { display: none; }
    .session:hover .pin-face,
    .session.pinned .pin-face { display: block; }
    .session.pinned .pin-face { color: var(--fg); }
    .session.archived .pin-btn { pointer-events: none; }
    .session.archived:hover .status-face { display: unset; }
    .session.archived:hover .pin-face,
    .session.archived .pin-face { display: none; }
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
      margin-left: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
    }
    .meta-time { display: inline; }
    .meta-archive { display: none; }
    .session:hover .meta-time { display: none; }
    .session:hover .meta-archive { display: inline-flex; }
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
    <button class="action" id="searchBtn" type="button" tabindex="-1" data-nav-id="action:search" aria-pressed="false">
      <span class="action-icon" aria-hidden="true">
        <svg viewBox="0 0 14 14"><path fill-rule="evenodd" clip-rule="evenodd" d="M6.417 1.75a4.667 4.667 0 1 0 2.98 8.254l2.3 2.3a.583.583 0 0 0 .824-.824l-2.3-2.3A4.667 4.667 0 0 0 6.417 1.75Zm-3.5 4.667a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0Z"/></svg>
      </span>
      <span>${escapeHtml(strings.search)}</span>
    </button>
  </div>
  <div class="search-wrap" id="searchWrap">
    <input id="searchInput" type="search" placeholder="${escapeHtml(strings.searchPlaceholder)}" />
    <button class="search-clear" id="searchClear" type="button" hidden aria-label="${escapeHtml(strings.clearSearch)}" title="${escapeHtml(strings.clearSearch)}">
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg>
    </button>
  </div>
  <div id="root"><div class="empty">${escapeHtml(strings.loading)}</div></div>
  <div id="tip" class="tip" hidden></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const root = document.getElementById('root');
    const tip = document.getElementById('tip');
    const searchWrap = document.getElementById('searchWrap');
    const searchInput = document.getElementById('searchInput');
    const searchClear = document.getElementById('searchClear');
    const sessionItemSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="2.25"/></svg>';
    const loadingSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.167a.583.583 0 0 1 .583.583V3.5a.583.583 0 1 1-1.166 0V1.75A.583.583 0 0 1 7 1.167Zm0 8.75a.583.583 0 0 1 .583.583v1.75a.583.583 0 1 1-1.166 0V10.5A.583.583 0 0 1 7 9.917ZM12.833 7a.583.583 0 0 1-.583.583H10.5a.583.583 0 1 1 0-1.166h1.75a.583.583 0 0 1 .583.583Zm-8.75 0a.583.583 0 0 1-.583.583H1.75a.583.583 0 1 1 0-1.166H3.5A.583.583 0 0 1 4.083 7Zm7.042 4.125a.583.583 0 0 1-.825 0L9.063 9.887a.583.583 0 0 1 .824-.824l1.238 1.236a.583.583 0 0 1 0 .826ZM4.937 4.937a.583.583 0 0 1-.825 0L2.877 3.701a.583.583 0 0 1 .825-.826l1.236 1.237a.583.583 0 0 1 0 .825Zm-2.061 6.188a.583.583 0 0 1 0-.825l1.237-1.237a.583.583 0 1 1 .825.824L3.7 11.125a.583.583 0 0 1-.825 0Zm6.187-6.188a.583.583 0 0 1 0-.825l1.236-1.237a.584.584 0 0 1 .826.825L9.887 4.937a.583.583 0 0 1-.824 0Z"/></svg>';
    const pinSvg = '<svg viewBox="64 64 896 896" aria-hidden="true"><path d="M878.3 392.1L631.9 145.7c-6.5-6.5-15-9.7-23.5-9.7s-17 3.2-23.5 9.7L423.8 306.9c-12.2-1.4-24.5-2-36.8-2-73.2 0-146.4 24.1-206.5 72.3a33.23 33.23 0 00-2.7 49.4l181.7 181.7-215.4 215.2a15.8 15.8 0 00-4.6 9.8l-3.4 37.2c-.9 9.4 6.6 17.4 15.9 17.4.5 0 1 0 1.5-.1l37.2-3.4c3.7-.3 7.2-2 9.8-4.6l215.4-215.4 181.7 181.7c6.5 6.5 15 9.7 23.5 9.7 9.7 0 19.3-4.2 25.9-12.4 56.3-70.3 79.7-158.3 70.2-243.4l161.1-161.1c12.9-12.8 12.9-33.8 0-46.8zM666.2 549.3l-24.5 24.5 3.8 34.4a259.92 259.92 0 01-30.4 153.9L262 408.8c12.9-7.1 26.3-13.1 40.3-17.9 27.2-9.4 55.7-14.1 84.7-14.1 9.6 0 19.3.5 28.9 1.6l34.4 3.8 24.5-24.5L608.5 224 800 415.5 666.2 549.3z"/></svg>';
    const pinnedSvg = '<svg viewBox="64 64 896 896" aria-hidden="true"><path d="M878.3 392.1L631.9 145.7c-6.5-6.5-15-9.7-23.5-9.7s-17 3.2-23.5 9.7L423.8 306.9c-12.2-1.4-24.5-2-36.8-2-73.2 0-146.4 24.1-206.5 72.3-15.4 12.3-16.6 35.4-2.7 49.4l181.7 181.7-215.4 215.2a15.8 15.8 0 0 0-4.6 9.8l-3.4 37.2c-.9 9.4 6.6 17.4 15.9 17.4.5 0 1 0 1.5-.1l37.2-3.4c3.7-.3 7.2-2 9.8-4.6l215.4-215.4 181.7 181.7c6.5 6.5 15 9.7 23.5 9.7 9.7 0 19.3-4.2 25.9-12.4 56.3-70.3 79.7-158.3 70.2-243.4l161.1-161.1c12.9-12.8 12.9-33.8 0-46.8z"/></svg>';
    const archiveSvg = '<svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M885.2 446.3l-.2-.8-112.2-285.1c-5-16.1-19.9-27.2-36.8-27.2H281.2c-17 0-32.1 11.3-36.9 27.6L139.4 443l-.3.7-.2.8c-1.3 4.9-1.7 9.9-1 14.8-.1 1.6-.2 3.2-.2 4.8V830a60.9 60.9 0 0060.8 60.8h627.2c33.5 0 60.8-27.3 60.9-60.8V464.1c0-1.3 0-2.6-.1-3.7.4-4.9 0-9.6-1.3-14.1zm-295.8-43l-.3 15.7c-.8 44.9-31.8 75.1-77.1 75.1-22.1 0-41.1-7.1-54.8-20.6S436 441.2 435.6 419l-.3-15.7H229.5L309 210h399.2l81.7 193.3H589.4zm-375 76.8h157.3c24.3 57.1 76 90.8 140.4 90.8 33.7 0 65-9.4 90.3-27.2 22.2-15.6 39.5-37.4 50.7-63.6h156.5V814H214.4V480.1z"/></svg>';
    const unarchiveSvg = '<svg viewBox="64 64 896 896" aria-hidden="true"><path d="M793 242H366v-74c0-6.7-7.7-10.4-12.9-6.3l-142 112a8 8 0 000 12.6l142 112c5.2 4.1 12.9.4 12.9-6.3v-74h415v470H175c-4.4 0-8 3.6-8 8v60c0 4.4 3.6 8 8 8h618c35.3 0 64-28.7 64-64V306c0-35.3-28.7-64-64-64z"/></svg>';
    let searchTimer;
    let scrollTimer;
    // Caret (Arrow ±1 origin) vs paint (.selected). Mouse More sets caret only.
    let selectedNavId = '';
    let paintSelection = true;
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
      unarchive: ${JSON.stringify(strings.unarchive)}
    };

    const resolvePreservedNavId = ${resolvePreservedNavId.toString()};

    const escapeHtml = (value) => String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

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

    const syncSearchBtn = (open) => {
      if (!searchBtn) return;
      searchBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
    };

    const syncSearchClear = () => {
      if (!searchClear) return;
      searchClear.hidden = !searchInput.value;
    };

    const openSearch = () => {
      searchWrap.classList.add('open');
      syncSearchBtn(true);
      syncSearchClear();
      searchInput.focus();
      searchInput.select();
    };

    const closeSearch = () => {
      searchInput.value = '';
      searchWrap.classList.remove('open');
      syncSearchBtn(false);
      syncSearchClear();
      vscode.postMessage({ type: 'search', query: '' });
    };

    const toggleSearch = () => {
      if (searchWrap.classList.contains('open')) {
        closeSearch();
        return;
      }
      openSearch();
    };

    const findNavItem = (navId) => getNavItems().find((el) => getNavId(el) === navId);

    const lastSessionNavIdInGroup = (groupId) => {
      const groups = root.querySelectorAll('.group');
      for (const group of groups) {
        const title = group.querySelector('.group-title[data-group-id]');
        if (!title || title.dataset.groupId !== groupId) continue;
        const sessions = group.querySelectorAll('.session');
        if (sessions.length === 0) return '';
        return getNavId(sessions[sessions.length - 1]);
      }
      return '';
    };

    const syncNavDom = (scrollIntoView) => {
      getNavItems().forEach((el) => {
        const on = getNavId(el) === selectedNavId;
        el.classList.toggle('selected', paintSelection && on);
        el.tabIndex = on ? 0 : -1;
      });
      if (!selectedNavId || !scrollIntoView) return;
      const el = findNavItem(selectedNavId);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest' });
      el.focus({ preventScroll: true });
    };

    // Keyboard / explicit select: caret + .selected paint.
    const setSelectedNav = (navId, scrollIntoView) => {
      selectedNavId = navId || '';
      paintSelection = true;
      syncNavDom(scrollIntoView);
    };

    // Mouse More: caret only so next Arrow starts here; hover handles chrome.
    const setNavCaret = (navId) => {
      selectedNavId = navId || '';
      paintSelection = false;
      syncNavDom(false);
    };

    const clearNav = () => {
      selectedNavId = '';
      paintSelection = true;
      [newChatBtn, searchBtn].forEach((btn) => {
        if (!btn) return;
        btn.classList.remove('selected');
        btn.tabIndex = -1;
      });
    };

    const moveSelection = (delta) => {
      const items = getNavItems();
      if (items.length === 0) return;
      const idx = items.findIndex((el) => getNavId(el) === selectedNavId);
      // No caret yet: Down → New Chat (first); Up → last session/More.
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
        toggleSearch();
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
      const keepSelectedId = selectedNavId;
      const keepPaint = paintSelection;
      hideTip();
      if (payload.strings) {
        ui = payload.strings;
      }
      if (typeof payload.scrollTop === 'number') {
        restoreScrollTop = payload.scrollTop;
      }
      if (payload.query) {
        searchWrap.classList.add('open');
        searchInput.value = payload.query;
        syncSearchBtn(true);
      } else if (!searchWrap.classList.contains('open')) {
        syncSearchBtn(false);
      }
      syncSearchClear();

      if (!payload.groups || payload.groups.length === 0) {
        root.innerHTML = '<div class="empty">' + escapeHtml(payload.query ? ui.emptySearch : ui.empty) + '</div>';
        if (keepSelectedId === 'action:newChat' || keepSelectedId === 'action:search') {
          selectedNavId = keepSelectedId;
          paintSelection = keepPaint;
          syncNavDom(false);
        } else {
          clearNav();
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
                '<span class="pin-face">' + (pinned ? pinnedSvg : pinSvg) + '</span>' +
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

        const restored = resolvePreservedNavId(
          keepSelectedId,
          (id) => Boolean(findNavItem(id)),
          lastSessionNavIdInGroup
        );
        if (restored) {
          selectedNavId = restored;
          paintSelection = keepPaint;
          syncNavDom(false);
        } else {
          clearNav();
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

    root.addEventListener('mousedown', (event) => {
      const more = event.target.closest('[data-more-group]');
      if (!more || event.button !== 0) return;
      // No focus ring; caret is applied on click via setNavCaret.
      event.preventDefault();
    }, true);

    root.addEventListener('click', (event) => {
      hideTip();
      const more = event.target.closest('[data-more-group]');
      if (more) {
        setNavCaret(getNavId(more));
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

    document.addEventListener('keydown', (event) => {
      if (event.target === searchInput) return;

      if (event.key === 'Escape') {
        hideTip();
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        hideTip();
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
    });

    window.addEventListener('blur', () => {
      hideTip();
    });
    window.addEventListener('resize', () => {
      hideTip();
    });

    newChatBtn.addEventListener('click', () => {
      setSelectedNav('action:newChat', false);
      vscode.postMessage({ type: 'newChat' });
    });

    searchBtn.addEventListener('click', () => {
      setNavCaret('action:search');
      toggleSearch();
    });

    searchInput.addEventListener('input', () => {
      syncSearchClear();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        vscode.postMessage({ type: 'search', query: searchInput.value });
      }, 160);
    });

    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      syncSearchClear();
      vscode.postMessage({ type: 'search', query: '' });
      searchInput.focus();
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeSearch();
      }
    });

    const reportScroll = () => {
      hideTip();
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
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}
