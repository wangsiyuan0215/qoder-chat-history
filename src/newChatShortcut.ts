/**
 * New Chat chord: Option+Cmd+N (mac) / Ctrl+Alt+N (win/linux).
 * Keep `package.json` keybindings in sync: key `ctrl+alt+n`, mac `cmd+alt+n`.
 */
export interface NewChatShortcutLabels {
  /** Button kbd chip text */
  label: string;
  /** aria-keyshortcuts */
  aria: string;
}

export const getNewChatShortcutLabels = (
  platform: NodeJS.Platform = process.platform,
): NewChatShortcutLabels => {
  if (platform === "darwin") {
    return { label: "⌥⌘N", aria: "Alt+Meta+N" };
  }
  return { label: "Ctrl+Alt+N", aria: "Control+Alt+N" };
};
