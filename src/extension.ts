import * as fs from "fs";
import * as vscode from "vscode";
import { SessionOpener } from "./sessionOpener";
import { SessionScanner } from "./sessionScanner";
import { getOfficialTitleWatchPath } from "./sessionTitles";
import { SessionsViewProvider } from "./sessionsViewProvider";
import type { ChatSession } from "./types";

const SIDEBAR_VIEW_COMMAND = "workbench.view.extension.qoder-sessions";

const createNewChat = async (): Promise<void> => {
  const attempts = [
    "aicoding.chat.newChat",
    "aicoding.chat.new",
    "workbench.action.chat.newChat",
  ];

  for (const command of attempts) {
    try {
      await vscode.commands.executeCommand(command);
      try {
        await vscode.commands.executeCommand("workbench.action.focusAuxiliaryBar");
      } catch {
        // ignore
      }
      return;
    } catch {
      // try next
    }
  }

  void vscode.window.showWarningMessage(vscode.l10n.t("Could not create a new Qoder chat tab."));
};

export const activate = (context: vscode.ExtensionContext): void => {
  const scanner = new SessionScanner();
  const opener = new SessionOpener();

  const openSession = async (
    session: ChatSession,
    mode: "resume" | "preview" = "resume"
  ): Promise<void> => {
    scanner.setFocusedSessionId(session.sessionId);
    await opener.open(session, mode);
  };

  const provider = new SessionsViewProvider(
    context.extensionUri,
    context.globalState,
    scanner,
    openSession,
    createNewChat
  );

  const refreshAndUpdate = () => {
    // Watch + focus/theme share this path; skip while the list is scrolling.
    if (provider.isListScrolling) {
      return;
    }
    provider.refresh();
  };

  const openSidebar = async () => {
    await vscode.commands.executeCommand(SIDEBAR_VIEW_COMMAND);
  };

  const toggleSidebar = async () => {
    if (provider.isVisible) {
      try {
        await vscode.commands.executeCommand("workbench.action.toggleSidebarVisibility");
      } catch {
        // ignore
      }
      return;
    }
    await openSidebar();
    refreshAndUpdate();
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SessionsViewProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("qoderChatHistory.toggle", () => {
      void toggleSidebar();
    }),
    vscode.commands.registerCommand("qoderChatHistory.refresh", () => {
      refreshAndUpdate();
    }),
    vscode.commands.registerCommand("qoderChatHistory.newChat", () => {
      void createNewChat();
    }),
    vscode.commands.registerCommand("qoderChatHistory.search", async () => {
      const value = await vscode.window.showInputBox({
        title: vscode.l10n.t("Search Sessions"),
        prompt: vscode.l10n.t("Filter by title, project, or session id"),
        value: provider.getSearchQuery(),
        placeHolder: vscode.l10n.t("e.g. promax, alias_miss_log"),
      });
      if (value === undefined) {
        return;
      }
      provider.setSearchQuery(value);
    }),
    vscode.commands.registerCommand("qoderChatHistory.clearSearch", () => {
      provider.clearSearch();
    }),
    vscode.commands.registerCommand("qoderChatHistory.openSession", async (sessionOrItem?: ChatSession | { session?: ChatSession }) => {
      const session =
        sessionOrItem && "sessionId" in sessionOrItem
          ? sessionOrItem
          : sessionOrItem && "session" in sessionOrItem
            ? sessionOrItem.session
            : undefined;
      if (!session) {
        return;
      }
      await openSession(session);
    }),
    vscode.commands.registerCommand("qoderChatHistory.revealTranscript", async (session?: ChatSession) => {
      if (!session) {
        return;
      }
      await opener.revealTranscript(session);
    }),
    vscode.commands.registerCommand("qoderChatHistory.copyContinuePrompt", async (session?: ChatSession) => {
      if (!session) {
        return;
      }
      await opener.copyContinuePrompt(session);
    })
  );

  let refreshTimer: NodeJS.Timeout | undefined;
  const scheduleRefresh = () => {
    if (refreshTimer) {
      clearTimeout(refreshTimer);
    }
    refreshTimer = setTimeout(() => {
      refreshAndUpdate();
    }, 200);
  };

  for (const root of scanner.getWatchRoots()) {
    try {
      const watcher = fs.watch(root, { recursive: true }, (_event, fileName) => {
        const name = fileName ? String(fileName) : "";
        if (
          name &&
          !name.endsWith(".jsonl") &&
          !name.includes("transcript") &&
          !name.includes("conversation-history")
        ) {
          return;
        }
        scheduleRefresh();
      });
      context.subscriptions.push({
        dispose: () => watcher.close(),
      });
    } catch {
      // fall back to interval
    }
  }

  const titleWatchPath = getOfficialTitleWatchPath();
  if (titleWatchPath) {
    try {
      const titleWatcher = fs.watch(titleWatchPath, (_event, fileName) => {
        const name = fileName ? String(fileName) : "";
        if (name && name !== "local.db" && !name.startsWith("local.db")) {
          return;
        }
        scheduleRefresh();
      });
      context.subscriptions.push({
        dispose: () => titleWatcher.close(),
      });
    } catch {
      // ignore — polling still refreshes titles
    }
  }

  // Poll faster while a session looks Running so Done flips quickly after completion.
  let pollTimer: NodeJS.Timeout | undefined;
  const schedulePoll = () => {
    if (pollTimer) {
      clearTimeout(pollTimer);
    }
    const delay = !provider.isVisible ? 8_000 : provider.hasRunningSessions ? 800 : 2_500;
    pollTimer = setTimeout(() => {
      if (provider.isVisible && !provider.isListScrolling) {
        refreshAndUpdate();
      }
      schedulePoll();
    }, delay);
  };
  schedulePoll();
  context.subscriptions.push({
    dispose: () => {
      if (refreshTimer) {
        clearTimeout(refreshTimer);
      }
      if (pollTimer) {
        clearTimeout(pollTimer);
      }
    },
  });

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) {
        refreshAndUpdate();
      }
    }),
    vscode.window.onDidChangeActiveColorTheme(() => {
      refreshAndUpdate();
    })
  );

  const welcomeKey = "qoderChatHistory.welcomeShown.v6";
  if (!context.globalState.get(welcomeKey)) {
    void vscode.window
      .showInformationMessage(
        vscode.l10n.t(
          "Qoder Sessions shows Running/Done status (inferred) and supports New Chat from the left sidebar."
        ),
        vscode.l10n.t("Open Now")
      )
      .then((choice) => {
        if (choice === "Open Now") {
          void openSidebar();
        }
      });
    void context.globalState.update(welcomeKey, true);
  }
};

export const deactivate = (): void => {
  // no-op
};
