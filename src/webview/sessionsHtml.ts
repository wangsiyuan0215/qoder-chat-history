import type { UiStrings } from "../i18n";
import { sessionsCss } from "./sessionsCss";
import { buildSessionsScript } from "./sessionsScript";

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export interface SessionsHtmlArgs {
  nonce: string;
  lang: string;
  strings: UiStrings;
  /** Visible kbd label, e.g. ⌥⌘N / Ctrl+Alt+N */
  newChatShortcut: string;
  /** aria-keyshortcuts value */
  newChatShortcutAria: string;
}

/** Full webview document for the sessions sidebar. */
export const buildSessionsHtml = ({
  nonce,
  lang,
  strings,
  newChatShortcut,
  newChatShortcutAria,
}: SessionsHtmlArgs): string => `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
${sessionsCss}
  </style>
</head>
<body>
  <div class="actions">
    <button class="action" id="newChatBtn" type="button" tabindex="-1" data-nav-id="action:newChat" aria-keyshortcuts="${escapeHtml(newChatShortcutAria)}">
      <span class="action-icon" aria-hidden="true">
        <svg viewBox="0 0 14 14"><path d="M7.583 2.333a.583.583 0 1 0-1.166 0v4.084H2.333a.583.583 0 1 0 0 1.166h4.084v4.084a.583.583 0 1 0 1.166 0V7.583h4.084a.583.583 0 1 0 0-1.166H7.583V2.333Z"/></svg>
      </span>
      <span>${escapeHtml(strings.newChat)}</span>
      <span class="action-kbd" aria-hidden="true">${escapeHtml(newChatShortcut)}</span>
    </button>
  </div>
  <div class="search-wrap" id="searchWrap">
    <span class="search-icon" aria-hidden="true">
      <svg viewBox="0 0 14 14"><path fill-rule="evenodd" clip-rule="evenodd" d="M6.417 1.75a4.667 4.667 0 1 0 2.98 8.254l2.3 2.3a.583.583 0 0 0 .824-.824l-2.3-2.3A4.667 4.667 0 0 0 6.417 1.75Zm-3.5 4.667a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0Z"/></svg>
    </span>
    <input id="searchInput" type="search" placeholder="${escapeHtml(strings.searchPlaceholder)}" aria-label="${escapeHtml(strings.search)}" />
    <button class="search-clear" id="searchClear" type="button" hidden aria-label="${escapeHtml(strings.clearSearch)}" title="${escapeHtml(strings.clearSearch)}">
      <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg>
    </button>
  </div>
  <div id="root"><div class="empty">${escapeHtml(strings.loading)}</div></div>
  <div id="tip" class="tip" hidden></div>
  <script nonce="${nonce}">
${buildSessionsScript({ strings })}
  </script>
</body>
</html>`;
