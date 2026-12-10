import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const LOCAL_DB_PATH = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "QoderCN",
  "SharedClientCache",
  "cache",
  "db",
  "local.db"
);

const CACHE_TTL_MS = 1_500;

interface TitleCache {
  loadedAt: number;
  mtimeMs: number;
  byId: Map<string, string>;
}

let cache: TitleCache | undefined;

const getDbMtimeMs = (): number => {
  try {
    return fs.statSync(LOCAL_DB_PATH).mtimeMs;
  } catch {
    return 0;
  }
};

/**
 * Qoder stores the chat-tab title in SharedClientCache local.db (chat_session.session_title).
 * Prefer this over the first user-message excerpt so the sidebar matches the tab label.
 */
export const loadOfficialSessionTitles = (): Map<string, string> => {
  const mtimeMs = getDbMtimeMs();
  if (!mtimeMs) {
    return new Map();
  }

  if (cache && cache.mtimeMs === mtimeMs && Date.now() - cache.loadedAt < CACHE_TTL_MS) {
    return cache.byId;
  }

  const byId = new Map<string, string>();
  try {
    const raw = execFileSync(
      "sqlite3",
      [
        "-json",
        LOCAL_DB_PATH,
        "SELECT session_id AS sessionId, session_title AS title FROM chat_session WHERE session_title IS NOT NULL AND trim(session_title) != '';",
      ],
      {
        encoding: "utf8",
        timeout: 2_500,
        maxBuffer: 2 * 1024 * 1024,
      }
    );

    const rows = JSON.parse(raw) as Array<{ sessionId?: string; title?: string }>;
    for (const row of rows) {
      const sessionId = typeof row.sessionId === "string" ? row.sessionId.trim() : "";
      const title = typeof row.title === "string" ? row.title.trim() : "";
      if (!sessionId || !title) {
        continue;
      }
      byId.set(sessionId, title);
    }
  } catch {
    // sqlite3 missing or DB locked — keep empty and fall back to transcript titles.
  }

  cache = { loadedAt: Date.now(), mtimeMs, byId };
  return byId;
};

export const resolveOfficialTitle = (
  sessionId: string,
  titles: Map<string, string>
): string | undefined => {
  const id = sessionId.trim();
  if (!id) {
    return undefined;
  }

  const direct = titles.get(id);
  if (direct) {
    return direct;
  }

  // conversation-history folders use an 8-char prefix of the full UUID.
  for (const [key, title] of titles) {
    if (key.startsWith(`${id}-`)) {
      return title;
    }
  }

  return undefined;
};

export const getOfficialTitleWatchPath = (): string | undefined => {
  const dir = path.dirname(LOCAL_DB_PATH);
  return fs.existsSync(dir) ? dir : undefined;
};
