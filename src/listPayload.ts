import type { SessionListPayload } from "./types";

/** Content fingerprint for list posts. Omits scrollTop so scroll persistence never forces a redraw. */
export const fingerprintListPayload = (payload: SessionListPayload): string => {
  const { scrollTop: _scrollTop, ...rest } = payload;
  return JSON.stringify(rest);
};

/**
 * Structural key: group set + session ids. Field-only changes keep the same key.
 * shortcut: duplicated inline in webview/sessionsScript.ts (runtime source of truth); keep in sync.
 */
export const listStructureKey = (payload: SessionListPayload): string => {
  if (!payload.groups || payload.groups.length === 0) {
    return `empty:${payload.query || ""}`;
  }
  return payload.groups
    .map(
      (g) =>
        [
          g.id,
          g.collapsed ? "1" : "0",
          g.hasMore ? "1" : "0",
          String(g.count),
          g.label,
          g.sessions.map((s) => s.sessionId).join(","),
        ].join("/"),
    )
    .join("|");
};

export type ListRenderMode = "patch" | "rebuild";

/**
 * Same structure + a mounted list → patch rows; otherwise full rebuild.
 * shortcut: duplicated inline in webview/sessionsScript.ts (runtime source of truth); keep in sync.
 */
export const chooseListRenderMode = (
  prevStructureKey: string,
  nextStructureKey: string,
  hasMountedList: boolean,
): ListRenderMode => {
  if (
    hasMountedList &&
    prevStructureKey === nextStructureKey &&
    !nextStructureKey.startsWith("empty:")
  ) {
    return "patch";
  }
  return "rebuild";
};
