import * as vscode from "vscode";
import { formatRelativeTimeLocalized, getUiStrings } from "./i18n";
import { fingerprintListPayload } from "./listPayload";
import { getNewChatShortcutLabels } from "./newChatShortcut";
import { groupSessions, SessionScanner } from "./sessionScanner";
import type { ChatSession, SessionGroupId, SessionListPayload } from "./types";
import { buildSessionsHtml } from "./webview/sessionsHtml";

const INITIAL_VISIBLE = 5;
const MORE_PAGE_SIZE = 10;
const PINNED_STATE_KEY = "pinnedSessionIds";
const ARCHIVED_STATE_KEY = "archivedSessionIds";
const VIEW_STATE_KEY = "sessionsViewState";
const FIXED_GROUPS = new Set<SessionGroupId>(["pinned", "today", "yesterday"]);
const DEFAULT_COLLAPSED = new Set<SessionGroupId>(["older", "archived"]);

interface ViewState {
  collapsedGroups: Partial<Record<SessionGroupId, boolean>>;
  scrollTop: number;
}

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
  /** True while the webview list is being scrolled — poll must not refresh. */
  private listScrolling = false;
  private lastListFingerprint = "";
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

  get isListScrolling(): boolean {
    return this.listScrolling;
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
    this.lastListFingerprint = "";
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
        case "scrollActivity": {
          const active = Boolean(message.active);
          if (active) {
            this.listScrolling = true;
            break;
          }
          if (!this.listScrolling) {
            break;
          }
          this.listScrolling = false;
          // Catch up status after scroll settles (poll was paused).
          this.refresh();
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

    return {
      query: this.query,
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
    const payload = this.buildPayload();
    const fingerprint = fingerprintListPayload(payload);
    if (fingerprint === this.lastListFingerprint) {
      return;
    }
    this.lastListFingerprint = fingerprint;
    void this.view.webview.postMessage({
      type: "list",
      payload,
    });
  }

  private getHtml(_webview: vscode.Webview): string {
    const nonce = String(Date.now());
    const strings = getUiStrings();
    const lang = vscode.env.language || "en";
    const shortcut = getNewChatShortcutLabels();
    return buildSessionsHtml({
      nonce,
      lang,
      strings,
      newChatShortcut: shortcut.label,
      newChatShortcutAria: shortcut.aria,
    });
  }
}
