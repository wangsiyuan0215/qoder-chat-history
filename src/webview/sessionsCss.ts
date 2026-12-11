/** Inline webview CSS for the sessions sidebar. */
export const sessionsCss = `
    :root {
      color-scheme: light dark;
      --bg: var(--vscode-sideBarTitle-background, var(--vscode-sideBar-background));
      --fg: var(--vscode-sideBar-foreground, var(--vscode-foreground));
      --muted: var(--vscode-descriptionForeground);
      --hover: var(--vscode-list-hoverBackground);
      --focus: var(--vscode-focusBorder);
      --icon: var(--vscode-icon-foreground, var(--fg));
      --pane-pad-left: 8px;
      --pane-pad-right: 8px;
    }
    * { box-sizing: border-box; }
    /* Single scrollport: only #root scrolls. html/body must never grow a second bar. */
    html, body {
      width: 100%;
      height: 100%;
      max-height: 100%;
      overflow: hidden;
      background: var(--bg);
    }
    body {
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      font: 12px/1.4 var(--vscode-font-family);
      color: var(--fg);
    }
    .actions {
      display: flex;
      flex-direction: column;
      flex: 0 0 auto;
      gap: 0;
      margin: 0;
      padding: 0 var(--pane-pad-right) 0 var(--pane-pad-left);
      background: var(--bg);
    }
    #root {
      flex: 1 1 0;
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
      overscroll-behavior: contain;
      margin-top: 0;
      padding: 0 var(--pane-pad-right) 10px var(--pane-pad-left);
      scrollbar-width: thin;
      scrollbar-color: var(--vscode-scrollbarSlider-background, rgba(100,100,100,.4)) transparent;
    }
    #root::-webkit-scrollbar {
      width: 8px;
    }
    #root::-webkit-scrollbar-track {
      background: transparent;
    }
    #root::-webkit-scrollbar-thumb {
      background: var(--vscode-scrollbarSlider-background, rgba(100,100,100,.4));
      border-radius: 4px;
      border: 2px solid transparent;
      background-clip: padding-box;
    }
    #root::-webkit-scrollbar-thumb:hover {
      background: var(--vscode-scrollbarSlider-hoverBackground, rgba(100,100,100,.55));
      border: 2px solid transparent;
      background-clip: padding-box;
    }
    .action {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 5px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--fg);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .action:hover { background: var(--hover); }
    /* Keyboard caret: same wash as hover; dark fill is only .session.opened */
    .action.selected {
      background: var(--hover);
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .action.selected .action-icon { color: inherit; }
    .action-icon {
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--icon);
      flex: 0 0 auto;
    }
    .action-kbd {
      margin-left: auto;
      flex: 0 0 auto;
      font-size: 11px;
      font-weight: 500;
      line-height: 16px;
      padding: 0 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fg) 12%, transparent);
      color: var(--muted);
      letter-spacing: 0.02em;
    }
    .action-icon svg {
      width: 14px;
      height: 14px;
      display: block;
      fill: currentColor;
    }
    .search-wrap {
      position: relative;
      flex: 0 0 auto;
      margin: 6px var(--pane-pad-right) 4px var(--pane-pad-left);
      background: var(--bg);
    }
    .search-icon {
      position: absolute;
      left: 8px;
      top: 50%;
      transform: translateY(-50%);
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--icon);
      pointer-events: none;
    }
    .search-icon svg {
      width: 14px;
      height: 14px;
      display: block;
      fill: currentColor;
    }
    .search-wrap input {
      width: 100%;
      padding: 6px 28px 6px 28px;
      border-radius: 6px;
      border: 1px solid var(--vscode-input-border, rgba(127,127,127,.35));
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      outline: none;
      font: inherit;
    }
    .search-wrap input::-webkit-search-cancel-button,
    .search-wrap input::-webkit-search-decoration {
      -webkit-appearance: none;
      appearance: none;
    }
    .search-clear {
      position: absolute;
      right: 4px;
      top: 50%;
      transform: translateY(-50%);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      padding: 0;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--icon);
      cursor: pointer;
    }
    .search-clear[hidden] { display: none; }
    .search-clear:hover { background: var(--hover); color: var(--fg); }
    .search-clear svg {
      width: 12px;
      height: 12px;
      display: block;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
    }
    .group { margin-bottom: 4px; }
    .group-title {
      display: flex;
      align-items: center;
      gap: 4px;
      width: 100%;
      margin: 8px 0 4px;
      padding: 2px 8px;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
      font-size: 12px;
      line-height: 16px;
      text-align: left;
      justify-content: flex-start;
    }
    .group-title.collapsible { cursor: pointer; border-radius: 4px; }
    .group-title.collapsible:hover { color: #000; }
    .group-title.collapsible:hover .group-count,
    .group-title.collapsible:hover .chevron { color: inherit; }
    .group-label,
    .group-count {
      display: inline-flex;
      align-items: center;
      flex: 0 0 auto;
      line-height: 16px;
    }
    .group-count {
      color: var(--muted);
      font-weight: 500;
    }
    .chevron {
      width: 12px;
      height: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--muted);
      flex: 0 0 auto;
      line-height: 0;
      transform: translateY(1px);
    }
    .chevron svg {
      width: 12px;
      height: 12px;
      display: block;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
      transition: transform 0.12s ease;
      transform-origin: center;
    }
    .chevron.expanded svg { transform: rotate(90deg); }
    .group-items {
      display: flex;
      flex-direction: column;
      gap: 0;
    }
    .session {
      display: grid;
      grid-template-columns: 14px 1fr auto;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 6px 8px;
      border-radius: 6px;
      cursor: pointer;
    }
    .session:hover { background: var(--hover); }
    .session.selected {
      background: var(--hover);
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .session.opened {
      background: var(--vscode-list-activeSelectionBackground, var(--hover));
      color: var(--vscode-list-activeSelectionForeground, var(--fg));
    }
    .session.opened .meta { color: inherit; opacity: 0.85; }
    .session.opened.selected {
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .session:focus {
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .pin-btn, .archive-btn {
      width: 22px;
      height: 22px;
      padding: 0;
      margin: -4px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--icon);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      position: relative;
      z-index: 1;
    }
    .pin-btn:hover, .archive-btn:hover {
      background: rgba(127, 127, 127, 0.35);
      color: var(--fg);
    }
    .pin-btn:focus, .archive-btn:focus {
      outline: 1px solid var(--focus);
      outline-offset: 1px;
    }
    .tip {
      position: fixed;
      z-index: 1100;
      max-width: min(220px, calc(100vw - 12px));
      padding: 3px 7px;
      border-radius: 3px;
      border: 1px solid var(--vscode-editorWidget-border, rgba(127,127,127,.4));
      background: var(--vscode-editorWidget-background, var(--vscode-menu-background, #252526));
      color: var(--vscode-editorWidget-foreground, var(--fg));
      box-shadow: 0 2px 8px rgba(0,0,0,.3);
      font-size: 11px;
      line-height: 1.35;
      white-space: nowrap;
      pointer-events: none;
    }
    .tip[hidden] { display: none; }
    .status-face svg,
    .archive-btn svg {
      width: 14px;
      height: 14px;
      display: block;
    }
    .pin-face svg {
      width: 12px;
      height: 12px;
      display: block;
    }
    .archive-btn svg {
      width: 16px;
      height: 16px;
      fill: currentColor;
      stroke: none;
    }
    .session.archived .archive-btn svg {
      width: 13px;
      height: 13px;
    }
    .status-face { color: color-mix(in srgb, var(--muted) 72%, transparent); }
    .status-face svg { fill: currentColor; }
    .status-face.busy { color: var(--icon); }
    .pin-face { display: none; color: var(--icon); }
    .pin-face svg { fill: currentColor; stroke: none; }
    .session:hover .status-face { display: none; }
    .session:hover .pin-face { display: block; }
    .session.pinned:hover .pin-face { color: var(--fg); }
    .session.archived .pin-btn { pointer-events: none; }
    .session.archived:hover .status-face { display: unset; }
    .session.archived:hover .pin-face,
    .session.archived .pin-face { display: none; }
    .session.archived .archive-btn { color: var(--fg); }
    .status-face.busy svg {
      animation: aicoding-chat-status-spin 1s linear infinite;
    }
    @keyframes aicoding-chat-status-spin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .status-face.busy svg { animation: none; }
    }
    .title {
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .meta {
      color: var(--muted);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      min-width: 14px;
      margin-left: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
    }
    .meta-time { display: inline; }
    .meta-archive { display: none; }
    .session:hover .meta-time { display: none; }
    .session:hover .meta-archive { display: inline-flex; }
    .more {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      margin: 0;
      padding: 6px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      font: inherit;
      text-align: left;
      text-decoration: none;
    }
    .more:hover {
      background: var(--hover);
      color: var(--fg);
    }
    .more.selected {
      background: var(--hover);
      color: var(--fg);
      outline: 1px solid var(--focus);
      outline-offset: -1px;
    }
    .more-icon {
      width: 14px;
      height: 14px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
    }
    .more-icon svg {
      width: 14px;
      height: 14px;
      display: block;
      fill: currentColor;
    }
    .empty {
      color: var(--muted);
      padding: 16px 8px;
      text-align: center;
    }
`;
