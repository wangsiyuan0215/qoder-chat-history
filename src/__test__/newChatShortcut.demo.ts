import assert from "node:assert/strict";
import { getNewChatShortcutLabels } from "../newChatShortcut";

assert.deepEqual(getNewChatShortcutLabels("darwin"), {
  label: "⌥⌘N",
  aria: "Alt+Meta+N",
});
assert.deepEqual(getNewChatShortcutLabels("win32"), {
  label: "Ctrl+Alt+N",
  aria: "Control+Alt+N",
});
assert.deepEqual(getNewChatShortcutLabels("linux"), {
  label: "Ctrl+Alt+N",
  aria: "Control+Alt+N",
});
console.log("newChatShortcut.demo: ok");
