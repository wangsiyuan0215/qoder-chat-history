import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { resolveFullSessionId } from "./sessionId";
import { loadOfficialSessionTitles, resolveOfficialTitle } from "./sessionTitles";
import type { ChatSession, SessionGroup, SessionGroupId, SessionRunStatus } from "./types";

const MAX_TITLE_LENGTH = 72;
const MAX_LINES_TO_SCAN = 80;
/** User message with no assistant reply yet → treat as running while fresh. */
const USER_WAITING_MS = 90_000;
const USER_WAITING_FOCUSED_MS = 180_000;
/** Keep Running briefly after size growth so mid-stream polls don't flicker Done. */
const GROWTH_HOLD_MS = 1_500;
const GROWTH_HOLD_FOCUSED_MS = 4_000;

const isConversationTranscript = (fileName: string): boolean => {
  if (!fileName.endsWith(".jsonl")) {
    return false;
  }
  if (fileName.includes(".session.execution.")) {
    return false;
  }
  return true;
};

const decodeProjectLabel = (projectDirName: string, cwd?: string): string => {
  if (cwd) {
    const base = path.basename(cwd);
    if (base) {
      return base;
    }
  }

  // Old layout: "-Users-foo-Works-bar"
  if (projectDirName.startsWith("-")) {
    const cleaned = projectDirName.replace(/^-/, "").replace(/-/g, "/");
    return path.basename(cleaned) || projectDirName;
  }

  // Cache layout: "fuyao-arg-context-5ec57ca3"
  const withoutHash = projectDirName.replace(/-[0-9a-f]{6,}$/i, "");
  return withoutHash || projectDirName;
};

const extractTextContent = (value: unknown): string => {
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
    return record.content
      .map((item) => extractTextContent(item))
      .filter(Boolean)
      .join(" ");
  }

  if (record.message) {
    return extractTextContent(record.message);
  }

  return "";
};

const isNoiseUserText = (text: string): boolean => {
  const trimmed = text.trim();
  if (!trimmed) {
    return true;
  }
  if (trimmed.includes("<system-reminder>")) {
    return true;
  }
  if (trimmed.startsWith("<agent_") || trimmed.startsWith("<think")) {
    return true;
  }
  return false;
};

const isLikelyUserPrompt = (parsed: Record<string, unknown>): boolean => {
  if (parsed.toolUseResult) {
    return false;
  }

  const text = extractTextContent(parsed.message ?? parsed);
  if (!text || isNoiseUserText(text)) {
    return false;
  }

  // Prefer real user queries over tool-result-only turns.
  const message = parsed.message;
  if (message && typeof message === "object") {
    const content = (message as Record<string, unknown>).content;
    if (Array.isArray(content)) {
      const hasUserQuery = content.some((item) => {
        const piece = extractTextContent(item);
        return piece.includes("<user_query>") || (!isNoiseUserText(piece) && piece.length > 0);
      });
      return hasUserQuery;
    }
    if (typeof content === "string") {
      return !isNoiseUserText(content);
    }
  }

  return typeof parsed.content === "string" && !isNoiseUserText(parsed.content);
};

const normalizeTitle = (raw: string): string => {
  const cleaned = raw
    .replace(/<\/?user_query>/gi, " ")
    .replace(/<\/?[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return vscode.l10n.t("Untitled session");
  }

  if (cleaned.length <= MAX_TITLE_LENGTH) {
    return cleaned;
  }

  return `${cleaned.slice(0, MAX_TITLE_LENGTH - 1)}…`;
};

const peekLastRole = (lines: string[]): "user" | "assistant" | "other" | undefined => {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(lines[i]) as Record<string, unknown>;
    } catch {
      continue;
    }
    const type = typeof parsed.type === "string" ? parsed.type : "";
    const role = typeof parsed.role === "string" ? parsed.role : "";
    if (type === "user" || role === "user") {
      return "user";
    }
    if (type === "assistant" || role === "assistant") {
      return "assistant";
    }
  }
  return undefined;
};

/**
 * Qoder does not expose a public running/completed API for 3rd-party extensions.
 * Infer from last role + recent size growth. Once the transcript ends on an
 * assistant turn and is no longer growing, mark Done immediately (no 12s lag).
 */
const inferRunStatus = (
  mtimeMs: number,
  lastRole: "user" | "assistant" | "other" | undefined,
  options: {
    growing: boolean;
    recentlyGrew: boolean;
    focused: boolean;
  }
): SessionRunStatus => {
  if (options.growing || options.recentlyGrew) {
    return "running";
  }

  // Waiting for the first/next assistant reply.
  const waitMs = options.focused ? USER_WAITING_FOCUSED_MS : USER_WAITING_MS;
  if (lastRole === "user" && Date.now() - mtimeMs <= waitMs) {
    return "running";
  }

  return "done";
};

const readSessionFromTranscript = (
  transcriptPath: string,
  projectDirName: string,
  growth: { growing: boolean; lastGrowthAt?: number },
  focusedSessionId?: string
): ChatSession | undefined => {
  let content: string;
  try {
    content = fs.readFileSync(transcriptPath, "utf8");
  } catch {
    return undefined;
  }

  if (!content.trim()) {
    return undefined;
  }

  let mtimeMs = Date.now();
  try {
    const stat = fs.statSync(transcriptPath);
    mtimeMs = stat.mtimeMs;
  } catch {
    // ignore
  }

  const allLines = content.split(/\r?\n/).filter(Boolean);
  const lines = allLines.slice(0, MAX_LINES_TO_SCAN);
  const lastRole = peekLastRole(allLines);

  let sessionId = path.basename(transcriptPath, ".jsonl");
  let timestamp = new Date(mtimeMs);
  let cwd: string | undefined;
  let title = "";
  let sessionType = "assistant";

  for (const line of lines) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    const type = typeof parsed.type === "string" ? parsed.type : "";

    if (type === "session_meta") {
      if (typeof parsed.sessionId === "string" && parsed.sessionId) {
        sessionId = parsed.sessionId;
      }
      if (typeof parsed.timestamp === "string") {
        const parsedTs = new Date(parsed.timestamp);
        if (!Number.isNaN(parsedTs.getTime())) {
          timestamp = parsedTs;
        }
      }
      if (typeof parsed.cwd === "string" && parsed.cwd) {
        cwd = parsed.cwd;
      }

      const data = parsed.data;
      if (data && typeof data === "object") {
        const metaContent = (data as Record<string, unknown>).content;
        if (metaContent && typeof metaContent === "object") {
          const metaType = (metaContent as Record<string, unknown>).session_type;
          if (typeof metaType === "string" && metaType.trim()) {
            sessionType = metaType.trim();
          }
        }
      }
      continue;
    }

    if (!title && (type === "user" || parsed.role === "user") && isLikelyUserPrompt(parsed)) {
      const text = extractTextContent(parsed.message ?? parsed);
      if (text && !isNoiseUserText(text)) {
        title = normalizeTitle(text);
      }
    }
  }

  if (!title) {
    title = vscode.l10n.t("Untitled session");
  }

  const resolvedId = resolveFullSessionId(sessionId);
  const focused = Boolean(focusedSessionId && resolvedId === focusedSessionId);
  const holdMs = focused ? GROWTH_HOLD_FOCUSED_MS : GROWTH_HOLD_MS;
  const recentlyGrew =
    typeof growth.lastGrowthAt === "number" && Date.now() - growth.lastGrowthAt <= holdMs;

  return {
    sessionId: resolvedId,
    title,
    timestamp,
    cwd,
    projectLabel: decodeProjectLabel(projectDirName, cwd),
    transcriptPath,
    sessionType,
    lastRole,
    runStatus: inferRunStatus(mtimeMs, lastRole, {
      growing: growth.growing,
      recentlyGrew,
      focused,
    }),
  };
};

const startOfLocalDay = (date: Date): Date => {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

export const formatRelativeTime = (date: Date, now = new Date()): string => {
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diffMs < minute) {
    return "now";
  }
  if (diffMs < hour) {
    return `${Math.floor(diffMs / minute)}m`;
  }
  if (diffMs < day) {
    return `${Math.floor(diffMs / hour)}h`;
  }
  return `${Math.floor(diffMs / day)}d`;
};

export const groupSessions = (
  sessions: ChatSession[],
  pinnedIds: string[] = [],
  archivedIds: string[] = [],
  now = new Date()
): SessionGroup[] => {
  const todayStart = startOfLocalDay(now);
  const past7Start = new Date(todayStart);
  past7Start.setDate(past7Start.getDate() - 6);
  const past30Start = new Date(todayStart);
  past30Start.setDate(past30Start.getDate() - 29);

  const byId = new Map(sessions.map((session) => [session.sessionId, session]));
  const pinnedSessions = pinnedIds
    .map((id) => byId.get(id))
    .filter((session): session is ChatSession => Boolean(session));
  const archivedSessions = archivedIds
    .map((id) => byId.get(id))
    .filter((session): session is ChatSession => Boolean(session));
  const pinnedSet = new Set(pinnedSessions.map((session) => session.sessionId));
  const archivedSet = new Set(archivedSessions.map((session) => session.sessionId));

  const buckets: Record<Exclude<SessionGroupId, "pinned" | "archived">, ChatSession[]> = {
    today: [],
    past7Days: [],
    past30Days: [],
    older: [],
  };

  for (const session of sessions) {
    if (pinnedSet.has(session.sessionId) || archivedSet.has(session.sessionId)) {
      continue;
    }
    if (session.timestamp >= todayStart) {
      buckets.today.push(session);
      continue;
    }
    if (session.timestamp >= past7Start) {
      buckets.past7Days.push(session);
      continue;
    }
    if (session.timestamp >= past30Start) {
      buckets.past30Days.push(session);
      continue;
    }
    buckets.older.push(session);
  }

  const sortByNewest = (a: ChatSession, b: ChatSession) => b.timestamp.getTime() - a.timestamp.getTime();

  const groups: SessionGroup[] = [
    { id: "pinned", label: "Pinned", sessions: pinnedSessions },
    { id: "today", label: "Today", sessions: buckets.today.sort(sortByNewest) },
    { id: "past7Days", label: "Past 7 Days", sessions: buckets.past7Days.sort(sortByNewest) },
    { id: "past30Days", label: "Past 30 Days", sessions: buckets.past30Days.sort(sortByNewest) },
    { id: "older", label: "Older", sessions: buckets.older.sort(sortByNewest) },
    { id: "archived", label: "Archived", sessions: archivedSessions },
  ];

  return groups.filter((group) => group.sessions.length > 0);
};

export class SessionScanner {
  private readonly legacyProjectsRoot: string;
  private readonly cacheProjectsRoot: string;
  private readonly previousSizes = new Map<string, number>();
  private readonly lastGrowthAt = new Map<string, number>();
  private focusedSessionId?: string;

  constructor(
    legacyProjectsRoot = path.join(os.homedir(), ".qoder-cn", "projects"),
    cacheProjectsRoot = path.join(os.homedir(), ".qoder-cn", "cache", "projects")
  ) {
    this.legacyProjectsRoot = legacyProjectsRoot;
    this.cacheProjectsRoot = cacheProjectsRoot;
  }

  setFocusedSessionId(sessionId: string | undefined): void {
    this.focusedSessionId = sessionId;
  }

  getWatchRoots(): string[] {
    return [this.legacyProjectsRoot, this.cacheProjectsRoot].filter((root) => fs.existsSync(root));
  }

  getProjectsRoot(): string {
    return this.cacheProjectsRoot;
  }

  scan(): ChatSession[] {
    const byId = new Map<string, ChatSession>();

    for (const session of this.scanLegacyTranscripts()) {
      byId.set(session.sessionId, session);
    }

    // Newer conversation-history wins when IDs collide.
    for (const session of this.scanConversationHistory()) {
      byId.set(session.sessionId, session);
    }

    const officialTitles = loadOfficialSessionTitles();
    for (const session of byId.values()) {
      const official = resolveOfficialTitle(session.sessionId, officialTitles);
      if (official) {
        session.title = official;
      }
    }

    return [...byId.values()].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }

  private scanLegacyTranscripts(): ChatSession[] {
    if (!fs.existsSync(this.legacyProjectsRoot)) {
      return [];
    }

    const sessions: ChatSession[] = [];
    let projectDirs: string[] = [];
    try {
      projectDirs = fs.readdirSync(this.legacyProjectsRoot);
    } catch {
      return [];
    }

    for (const projectDirName of projectDirs) {
      const transcriptDir = path.join(this.legacyProjectsRoot, projectDirName, "transcript");
      this.collectJsonlFiles(transcriptDir, projectDirName, sessions);
    }

    return sessions;
  }

  private scanConversationHistory(): ChatSession[] {
    if (!fs.existsSync(this.cacheProjectsRoot)) {
      return [];
    }

    const sessions: ChatSession[] = [];
    let projectDirs: string[] = [];
    try {
      projectDirs = fs.readdirSync(this.cacheProjectsRoot);
    } catch {
      return [];
    }

    for (const projectDirName of projectDirs) {
      const historyRoot = path.join(this.cacheProjectsRoot, projectDirName, "conversation-history");
      if (!fs.existsSync(historyRoot) || !fs.statSync(historyRoot).isDirectory()) {
        continue;
      }

      let sessionDirs: string[] = [];
      try {
        sessionDirs = fs.readdirSync(historyRoot);
      } catch {
        continue;
      }

      for (const sessionDirName of sessionDirs) {
        const sessionDir = path.join(historyRoot, sessionDirName);
        try {
          if (!fs.statSync(sessionDir).isDirectory()) {
            continue;
          }
        } catch {
          continue;
        }

        const preferred = path.join(sessionDir, `${sessionDirName}.jsonl`);
        if (fs.existsSync(preferred) && fs.statSync(preferred).isFile()) {
          const session = this.readTracked(preferred, projectDirName);
          if (session) {
            sessions.push(session);
          }
          continue;
        }

        this.collectJsonlFiles(sessionDir, projectDirName, sessions);
      }
    }

    return sessions;
  }

  private collectJsonlFiles(dir: string, projectDirName: string, out: ChatSession[]): void {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      return;
    }

    let files: string[] = [];
    try {
      files = fs.readdirSync(dir);
    } catch {
      return;
    }

    for (const fileName of files) {
      if (!isConversationTranscript(fileName)) {
        continue;
      }

      const transcriptPath = path.join(dir, fileName);
      try {
        if (!fs.statSync(transcriptPath).isFile()) {
          continue;
        }
      } catch {
        continue;
      }

      const session = this.readTracked(transcriptPath, projectDirName);
      if (session) {
        out.push(session);
      }
    }
  }

  private readTracked(transcriptPath: string, projectDirName: string): ChatSession | undefined {
    const previousSize = this.previousSizes.get(transcriptPath);
    let currentSize = previousSize;
    try {
      currentSize = fs.statSync(transcriptPath).size;
    } catch {
      // ignore
    }

    const growing =
      typeof previousSize === "number" &&
      typeof currentSize === "number" &&
      currentSize > previousSize;

    if (growing) {
      this.lastGrowthAt.set(transcriptPath, Date.now());
    }

    const lastGrowth = this.lastGrowthAt.get(transcriptPath);

    const session = readSessionFromTranscript(
      transcriptPath,
      projectDirName,
      {
        growing,
        lastGrowthAt: lastGrowth,
      },
      this.focusedSessionId
    );
    if (!session) {
      return undefined;
    }

    if (typeof currentSize === "number") {
      this.previousSizes.set(transcriptPath, currentSize);
    }

    return session;
  }
}
