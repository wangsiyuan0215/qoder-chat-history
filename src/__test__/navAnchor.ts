/**
 * After a list re-render, keep the keyboard caret stable.
 * `more:group` may vanish on the last page — fall back to that group's last session.
 * shortcut: duplicated inline in webview/sessionsScript.ts (runtime source of truth); keep in sync.
 */
export const resolvePreservedNavId = (
  navId: string,
  hasNavId: (id: string) => boolean,
  lastSessionNavIdInGroup: (groupId: string) => string,
): string => {
  if (!navId) return "";
  if (hasNavId(navId)) return navId;
  if (!navId.startsWith("more:")) return "";
  return lastSessionNavIdInGroup(navId.slice("more:".length)) || "";
};
