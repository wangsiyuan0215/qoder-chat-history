import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isFullSessionId = (id: string): boolean => UUID_RE.test(id);

/**
 * conversation-history folders use an 8-char prefix; Qoder resume APIs need the full UUID.
 * Full IDs are present under ~/.qoder-cn/cache/experts/<uuid>/ and chatEditingSessions.
 */
export const resolveFullSessionId = (sessionId: string): string => {
  const id = sessionId.trim();
  if (!id) {
    return id;
  }
  if (isFullSessionId(id)) {
    return id;
  }

  const expertsRoot = path.join(os.homedir(), ".qoder-cn", "cache", "experts");
  const fromExperts = findUuidPrefix(expertsRoot, id);
  if (fromExperts) {
    return fromExperts;
  }

  const workspaceRoot = path.join(
    os.homedir(),
    "Library",
    "Application Support",
    "QoderCN",
    "User",
    "workspaceStorage"
  );
  if (fs.existsSync(workspaceRoot)) {
    try {
      for (const workspace of fs.readdirSync(workspaceRoot)) {
        const editingRoot = path.join(workspaceRoot, workspace, "chatEditingSessions");
        const match = findUuidPrefix(editingRoot, id);
        if (match) {
          return match;
        }
      }
    } catch {
      // ignore
    }
  }

  return id;
};

const findUuidPrefix = (dir: string, prefix: string): string | undefined => {
  if (!fs.existsSync(dir)) {
    return undefined;
  }

  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return undefined;
  }

  const matches = entries.filter(
    (name) => isFullSessionId(name) && (name === prefix || name.startsWith(`${prefix}-`))
  );

  if (matches.length === 1) {
    return matches[0];
  }

  // Prefer exact experts metadata sessionId when multiple rare collisions happen.
  if (matches.length > 1) {
    for (const name of matches) {
      const metaPath = path.join(dir, name, "metadata.json");
      try {
        if (!fs.existsSync(metaPath)) {
          continue;
        }
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { sessionId?: string };
        if (typeof meta.sessionId === "string" && meta.sessionId.startsWith(prefix)) {
          return meta.sessionId;
        }
      } catch {
        // ignore
      }
    }
    return matches[0];
  }

  return undefined;
};
