import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { resolveFullSessionId } from "./sessionId";
import type { ChatSession } from "./types";

const MAX_PREVIEW_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 4000;

const extractPreviewText = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  if (!value || typeof value !== "object") {
    return "";
  }

  const record = value as Record<string, unknown>;
  if (typeof record.text === "string") {
    return record.text;
  }
  if (typeof record.content === "string") {
    return record.content;
  }
  if (Array.isArray(record.content)) {
    return record.content.map((item) => extractPreviewText(item)).filter(Boolean).join("\n");
  }
  if (record.message) {
    return extractPreviewText(record.message);
  }
  return "";
};

const buildContinuePrompt = (session: ChatSession): string => {
  return [
    `Continue the previous Qoder chat session.`,
    `Session ID: ${session.sessionId}`,
    `Project: ${session.projectLabel}`,
    session.cwd ? `Working directory: ${session.cwd}` : undefined,
    `Original title: ${session.title}`,
    `Transcript: ${session.transcriptPath}`,
    ``,
    `Please continue from the prior context.`,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
};

const buildTranscriptMarkdown = (session: ChatSession): string => {
  const lines = [
    `# ${session.title}`,
    ``,
    `- Session ID: \`${session.sessionId}\``,
    `- Project: ${session.projectLabel}`,
    session.cwd ? `- CWD: \`${session.cwd}\`` : undefined,
    `- Updated: ${session.timestamp.toISOString()}`,
    `- File: \`${session.transcriptPath}\``,
    ``,
    `---`,
    ``,
  ].filter((line): line is string => line !== undefined);

  try {
    const raw = fs.readFileSync(session.transcriptPath, "utf8");
    const entries = raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>;
        } catch {
          return undefined;
        }
      })
      .filter((entry): entry is Record<string, unknown> => Boolean(entry));

    let shown = 0;
    for (const entry of entries) {
      const type = typeof entry.type === "string" ? entry.type : "";
      if (type !== "user" && type !== "assistant" && entry.role !== "user" && entry.role !== "assistant") {
        continue;
      }

      const role =
        type === "user" || entry.role === "user"
          ? "User"
          : type === "assistant" || entry.role === "assistant"
            ? "Assistant"
            : "Message";

      let text = extractPreviewText(entry.message ?? entry).trim();
      if (!text) {
        continue;
      }
      if (text.length > MAX_MESSAGE_CHARS) {
        text = `${text.slice(0, MAX_MESSAGE_CHARS)}…`;
      }

      lines.push(`## ${role}`, ``, text, ``);
      shown += 1;
      if (shown >= MAX_PREVIEW_MESSAGES) {
        lines.push(`_Preview truncated._`, ``);
        break;
      }
    }
  } catch {
    lines.push(`_Failed to read transcript._`, ``);
  }

  return lines.join("\n");
};

export class SessionOpener {
  async open(session: ChatSession, mode: "resume" | "preview" = "resume"): Promise<void> {
    if (mode === "preview") {
      await this.openPreview(session);
      return;
    }

    const resumed = await this.tryResume(session);
    if (resumed) {
      void vscode.window.setStatusBarMessage(
        vscode.l10n.t("Opened session: {0}", session.title),
        2500
      );
      return;
    }

    await this.openPreview(session);
    const copyAction = vscode.l10n.t("Copy Continue Prompt");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t("Could not resume session in Qoder chat. Opened transcript preview instead."),
      copyAction
    );
    if (choice === copyAction) {
      await this.copyContinuePrompt(session);
    }
  }

  async copyContinuePrompt(session: ChatSession): Promise<void> {
    await vscode.env.clipboard.writeText(buildContinuePrompt(session));
    void vscode.window.showInformationMessage(vscode.l10n.t("Continue prompt copied to clipboard."));
  }

  async revealTranscript(session: ChatSession): Promise<void> {
    const uri = vscode.Uri.file(session.transcriptPath);
    await vscode.commands.executeCommand("revealFileInOS", uri);
  }

  private async tryResume(session: ChatSession): Promise<boolean> {
    const fullId = resolveFullSessionId(session.sessionId);
    const sessionType = session.sessionType || "assistant";
    const title = session.title || vscode.l10n.t("Chat");

    const attempts: Array<() => Thenable<unknown>> = [
      // Native Past Chats path.
      () => vscode.commands.executeCommand("aicoding.chat.history", fullId, sessionType, title),
      () => vscode.commands.executeCommand("aicoding.chat.history", fullId, sessionType),
      () => vscode.commands.executeCommand("aicoding.chat.history", fullId),
    ];

    if (fullId !== session.sessionId) {
      attempts.push(
        () => vscode.commands.executeCommand("aicoding.chat.history", session.sessionId, sessionType, title),
        () => vscode.commands.executeCommand("aicoding.chat.history", session.sessionId, sessionType)
      );
    }

    for (const attempt of attempts) {
      try {
        await attempt();
        await this.focusChatSidebar();
        return true;
      } catch {
        // try next signature
      }
    }

    return false;
  }

  private async focusChatSidebar(): Promise<void> {
    // Best-effort: bring Qoder chat (auxiliary bar) forward after restore.
    const focusCommands = [
      "workbench.action.focusAuxiliaryBar",
      "aicoding.chat.focus",
      "workbench.view.extension.aicoding-chat",
    ];

    for (const command of focusCommands) {
      try {
        await vscode.commands.executeCommand(command);
      } catch {
        // ignore unknown commands
      }
    }
  }

  private async openPreview(session: ChatSession): Promise<void> {
    const markdown = buildTranscriptMarkdown(session);
    const fileName = `qoder-chat-${session.sessionId.slice(0, 8)}.md`;
    const tempDir = path.join(os.tmpdir(), "qoder-chat-history");
    fs.mkdirSync(tempDir, { recursive: true });
    const tempPath = path.join(tempDir, fileName);
    fs.writeFileSync(tempPath, markdown, "utf8");

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(tempPath));
    await vscode.window.showTextDocument(doc, { preview: true, preserveFocus: false });
  }
}
