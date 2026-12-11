import type { UiStrings } from "../i18n";

export interface SessionsScriptArgs {
  strings: Pick<
    UiStrings,
    "empty" | "emptySearch" | "more" | "pin" | "unpin" | "archive" | "unarchive"
  >;
}

/** Inline webview script body (no <script> tags). */
export const buildSessionsScript = ({
  strings,
}: SessionsScriptArgs): string => `
    const vscode = acquireVsCodeApi();
    const root = document.getElementById('root');
    const tip = document.getElementById('tip');
    const searchInput = document.getElementById('searchInput');
    const searchClear = document.getElementById('searchClear');
    const sessionItemSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="2.25"/></svg>';
    const loadingSvg = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.167a.583.583 0 0 1 .583.583V3.5a.583.583 0 1 1-1.166 0V1.75A.583.583 0 0 1 7 1.167Zm0 8.75a.583.583 0 0 1 .583.583v1.75a.583.583 0 1 1-1.166 0V10.5A.583.583 0 0 1 7 9.917ZM12.833 7a.583.583 0 0 1-.583.583H10.5a.583.583 0 1 1 0-1.166h1.75a.583.583 0 0 1 .583.583Zm-8.75 0a.583.583 0 0 1-.583.583H1.75a.583.583 0 1 1 0-1.166H3.5A.583.583 0 0 1 4.083 7Zm7.042 4.125a.583.583 0 0 1-.825 0L9.063 9.887a.583.583 0 0 1 .824-.824l1.238 1.236a.583.583 0 0 1 0 .826ZM4.937 4.937a.583.583 0 0 1-.825 0L2.877 3.701a.583.583 0 0 1 .825-.826l1.236 1.237a.583.583 0 0 1 0 .825Zm-2.061 6.188a.583.583 0 0 1 0-.825l1.237-1.237a.583.583 0 1 1 .825.824L3.7 11.125a.583.583 0 0 1-.825 0Zm6.187-6.188a.583.583 0 0 1 0-.825l1.236-1.237a.584.584 0 0 1 .826.825L9.887 4.937a.583.583 0 0 1-.824 0Z"/></svg>';
    const pinSvg = '<svg viewBox="64 64 896 896" aria-hidden="true"><path d="M878.3 392.1L631.9 145.7c-6.5-6.5-15-9.7-23.5-9.7s-17 3.2-23.5 9.7L423.8 306.9c-12.2-1.4-24.5-2-36.8-2-73.2 0-146.4 24.1-206.5 72.3a33.23 33.23 0 00-2.7 49.4l181.7 181.7-215.4 215.2a15.8 15.8 0 00-4.6 9.8l-3.4 37.2c-.9 9.4 6.6 17.4 15.9 17.4.5 0 1 0 1.5-.1l37.2-3.4c3.7-.3 7.2-2 9.8-4.6l215.4-215.4 181.7 181.7c6.5 6.5 15 9.7 23.5 9.7 9.7 0 19.3-4.2 25.9-12.4 56.3-70.3 79.7-158.3 70.2-243.4l161.1-161.1c12.9-12.8 12.9-33.8 0-46.8zM666.2 549.3l-24.5 24.5 3.8 34.4a259.92 259.92 0 01-30.4 153.9L262 408.8c12.9-7.1 26.3-13.1 40.3-17.9 27.2-9.4 55.7-14.1 84.7-14.1 9.6 0 19.3.5 28.9 1.6l34.4 3.8 24.5-24.5L608.5 224 800 415.5 666.2 549.3z"/></svg>';
    const pinnedSvg = '<svg viewBox="64 64 896 896" aria-hidden="true"><path d="M878.3 392.1L631.9 145.7c-6.5-6.5-15-9.7-23.5-9.7s-17 3.2-23.5 9.7L423.8 306.9c-12.2-1.4-24.5-2-36.8-2-73.2 0-146.4 24.1-206.5 72.3-15.4 12.3-16.6 35.4-2.7 49.4l181.7 181.7-215.4 215.2a15.8 15.8 0 0 0-4.6 9.8l-3.4 37.2c-.9 9.4 6.6 17.4 15.9 17.4.5 0 1 0 1.5-.1l37.2-3.4c3.7-.3 7.2-2 9.8-4.6l215.4-215.4 181.7 181.7c6.5 6.5 15 9.7 23.5 9.7 9.7 0 19.3-4.2 25.9-12.4 56.3-70.3 79.7-158.3 70.2-243.4l161.1-161.1c12.9-12.8 12.9-33.8 0-46.8z"/></svg>';
    const archiveSvg = '<svg viewBox="0 0 1024 1024" aria-hidden="true"><path d="M885.2 446.3l-.2-.8-112.2-285.1c-5-16.1-19.9-27.2-36.8-27.2H281.2c-17 0-32.1 11.3-36.9 27.6L139.4 443l-.3.7-.2.8c-1.3 4.9-1.7 9.9-1 14.8-.1 1.6-.2 3.2-.2 4.8V830a60.9 60.9 0 0060.8 60.8h627.2c33.5 0 60.8-27.3 60.9-60.8V464.1c0-1.3 0-2.6-.1-3.7.4-4.9 0-9.6-1.3-14.1zm-295.8-43l-.3 15.7c-.8 44.9-31.8 75.1-77.1 75.1-22.1 0-41.1-7.1-54.8-20.6S436 441.2 435.6 419l-.3-15.7H229.5L309 210h399.2l81.7 193.3H589.4zm-375 76.8h157.3c24.3 57.1 76 90.8 140.4 90.8 33.7 0 65-9.4 90.3-27.2 22.2-15.6 39.5-37.4 50.7-63.6h156.5V814H214.4V480.1z"/></svg>';
    const unarchiveSvg = '<svg viewBox="64 64 896 896" aria-hidden="true"><path d="M793 242H366v-74c0-6.7-7.7-10.4-12.9-6.3l-142 112a8 8 0 000 12.6l142 112c5.2 4.1 12.9.4 12.9-6.3v-74h415v470H175c-4.4 0-8 3.6-8 8v60c0 4.4 3.6 8 8 8h618c35.3 0 64-28.7 64-64V306c0-35.3-28.7-64-64-64z"/></svg>';
    let searchTimer;
    let scrollTimer;
    // Caret (Arrow ±1 origin) vs paint (.selected). Mouse More sets caret only.
    let selectedNavId = '';
    let paintSelection = true;
    let restoreScrollTop = 0;
    let lastStructureKey = '';
    const newChatBtn = document.getElementById('newChatBtn');
    let ui = {
      empty: ${JSON.stringify(strings.empty)},
      emptySearch: ${JSON.stringify(strings.emptySearch)},
      more: ${JSON.stringify(strings.more)},
      pin: ${JSON.stringify(strings.pin)},
      unpin: ${JSON.stringify(strings.unpin)},
      archive: ${JSON.stringify(strings.archive)},
      unarchive: ${JSON.stringify(strings.unarchive)}
    };

    // Runtime copies of navAnchor / listPayload helpers (no Function#toString inject).
    const resolvePreservedNavId = (navId, hasNavId, lastSessionNavIdInGroup) => {
      if (!navId) return '';
      if (hasNavId(navId)) return navId;
      if (!navId.startsWith('more:')) return '';
      return lastSessionNavIdInGroup(navId.slice('more:'.length)) || '';
    };

    const listStructureKey = (payload) => {
      if (!payload.groups || payload.groups.length === 0) {
        return 'empty:' + (payload.query || '');
      }
      return payload.groups
        .map((g) =>
          [
            g.id,
            g.collapsed ? '1' : '0',
            g.hasMore ? '1' : '0',
            String(g.count),
            g.label,
            g.sessions.map((s) => s.sessionId).join(','),
          ].join('/'),
        )
        .join('|');
    };

    const chooseListRenderMode = (prevStructureKey, nextStructureKey, hasMountedList) => {
      if (
        hasMountedList &&
        prevStructureKey === nextStructureKey &&
        !nextStructureKey.startsWith('empty:')
      ) {
        return 'patch';
      }
      return 'rebuild';
    };

    const escapeHtml = (value) => String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

    const getNavId = (el) => {
      if (!el) return '';
      if (el.dataset && el.dataset.navId) return el.dataset.navId;
      if (el.dataset && el.dataset.sessionId) return 'session:' + el.dataset.sessionId;
      if (el.dataset && el.dataset.moreGroup) return 'more:' + el.dataset.moreGroup;
      return '';
    };

    const getNavItems = () => {
      const items = [];
      if (newChatBtn) items.push(newChatBtn);
      root.querySelectorAll('.session, .more').forEach((el) => items.push(el));
      return items;
    };

    const syncSearchClear = () => {
      if (!searchClear) return;
      searchClear.hidden = !searchInput.value;
    };

    const clearSearchInput = () => {
      searchInput.value = '';
      syncSearchClear();
      vscode.postMessage({ type: 'search', query: '' });
    };

    const findNavItem = (navId) => getNavItems().find((el) => getNavId(el) === navId);

    const lastSessionNavIdInGroup = (groupId) => {
      const groups = root.querySelectorAll('.group');
      for (const group of groups) {
        const title = group.querySelector('.group-title[data-group-id]');
        if (!title || title.dataset.groupId !== groupId) continue;
        const sessions = group.querySelectorAll('.session');
        if (sessions.length === 0) return '';
        return getNavId(sessions[sessions.length - 1]);
      }
      return '';
    };

    const syncNavDom = (scrollIntoView) => {
      getNavItems().forEach((el) => {
        const on = getNavId(el) === selectedNavId;
        el.classList.toggle('selected', paintSelection && on);
        el.tabIndex = on ? 0 : -1;
      });
      if (!selectedNavId || !scrollIntoView) return;
      const el = findNavItem(selectedNavId);
      if (!el) return;
      el.scrollIntoView({ block: 'nearest' });
      el.focus({ preventScroll: true });
    };

    // Keyboard / explicit select: caret + .selected paint.
    const setSelectedNav = (navId, scrollIntoView) => {
      selectedNavId = navId || '';
      paintSelection = true;
      syncNavDom(scrollIntoView);
    };

    // Mouse More: caret only so next Arrow starts here; hover handles chrome.
    const setNavCaret = (navId) => {
      selectedNavId = navId || '';
      paintSelection = false;
      syncNavDom(false);
    };

    const clearNav = () => {
      selectedNavId = '';
      paintSelection = true;
      if (!newChatBtn) return;
      newChatBtn.classList.remove('selected');
      newChatBtn.tabIndex = -1;
    };

    const moveSelection = (delta) => {
      const items = getNavItems();
      if (items.length === 0) return;
      const idx = items.findIndex((el) => getNavId(el) === selectedNavId);
      // No caret yet: Down → New Chat (first); Up → last session/More.
      const next = idx < 0
        ? (delta > 0 ? 0 : items.length - 1)
        : Math.max(0, Math.min(items.length - 1, idx + delta));
      setSelectedNav(getNavId(items[next]), true);
    };

    const openSessionById = (sessionId, altKey) => {
      if (!sessionId) return;
      vscode.postMessage({
        type: 'openSession',
        sessionId,
        mode: altKey ? 'preview' : 'resume'
      });
    };

    const activateSelected = (altKey) => {
      const el = findNavItem(selectedNavId);
      if (!el) return;
      if (el === newChatBtn || selectedNavId === 'action:newChat') {
        vscode.postMessage({ type: 'newChat' });
        return;
      }
      if (el.dataset.moreGroup) {
        vscode.postMessage({ type: 'loadMore', groupId: el.dataset.moreGroup });
        return;
      }
      if (el.dataset.sessionId) {
        openSessionById(el.dataset.sessionId, altKey);
      }
    };

    const hideTip = () => {
      tip.hidden = true;
      tip.textContent = '';
    };

    const showTip = (el) => {
      const text = el.getAttribute('aria-label');
      if (!text) {
        hideTip();
        return;
      }
      tip.textContent = text;
      tip.hidden = false;
      const rect = el.getBoundingClientRect();
      const tipRect = tip.getBoundingClientRect();
      let left = rect.left + (rect.width - tipRect.width) / 2;
      let top = rect.top - tipRect.height - 5;
      left = Math.max(4, Math.min(left, window.innerWidth - tipRect.width - 4));
      if (top < 4) {
        top = rect.bottom + 5;
      }
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    };

    const sessionRowHtml = (session) => {
      const busy = session.runStatus === 'running';
      const pinned = Boolean(session.pinned);
      const archived = Boolean(session.archived);
      const icon = busy ? loadingSvg : sessionItemSvg;
      const statusClass = busy ? 'status-face busy' : 'status-face';
      const pinAria = escapeHtml(pinned ? ui.unpin : ui.pin);
      const archiveAria = escapeHtml(archived ? ui.unarchive : ui.archive);
      const rowClass = 'session'
        + (pinned ? ' pinned' : '')
        + (archived ? ' archived' : '');
      return (
        '<div class="' + rowClass + '" role="option" tabindex="-1" data-nav-id="session:' + escapeHtml(session.sessionId) + '" data-session-id="' + escapeHtml(session.sessionId) + '">' +
          '<button class="pin-btn" type="button" data-pin-id="' + escapeHtml(session.sessionId) + '" aria-label="' + pinAria + '">' +
            '<span class="' + statusClass + '">' + icon + '</span>' +
            '<span class="pin-face">' + (pinned ? pinnedSvg : pinSvg) + '</span>' +
          '</button>' +
          '<div class="title" title="' + escapeHtml(session.title) + '">' + escapeHtml(session.title) + '</div>' +
          '<div class="meta">' +
            '<span class="meta-time">' + escapeHtml(session.relativeTime) + '</span>' +
            '<button class="archive-btn meta-archive" type="button" data-archive-id="' + escapeHtml(session.sessionId) + '" aria-label="' + archiveAria + '">' +
              (archived ? unarchiveSvg : archiveSvg) +
            '</button>' +
          '</div>' +
        '</div>'
      );
    };

    const patchSessionRow = (row, session) => {
      const busy = session.runStatus === 'running';
      const pinned = Boolean(session.pinned);
      const archived = Boolean(session.archived);
      row.classList.toggle('pinned', pinned);
      row.classList.toggle('archived', archived);
      const statusFace = row.querySelector('.status-face');
      if (statusFace) {
        const nextClass = busy ? 'status-face busy' : 'status-face';
        if (statusFace.className !== nextClass) {
          statusFace.className = nextClass;
          statusFace.innerHTML = busy ? loadingSvg : sessionItemSvg;
        }
      }
      const pinFace = row.querySelector('.pin-face');
      if (pinFace) {
        pinFace.innerHTML = pinned ? pinnedSvg : pinSvg;
      }
      const pinBtn = row.querySelector('.pin-btn');
      if (pinBtn) {
        pinBtn.setAttribute('aria-label', pinned ? ui.unpin : ui.pin);
      }
      const title = row.querySelector('.title');
      if (title && title.getAttribute('title') !== session.title) {
        title.textContent = session.title;
        title.setAttribute('title', session.title);
      }
      const metaTime = row.querySelector('.meta-time');
      if (metaTime && metaTime.textContent !== session.relativeTime) {
        metaTime.textContent = session.relativeTime;
      }
      const archiveBtn = row.querySelector('.archive-btn');
      if (archiveBtn) {
        archiveBtn.setAttribute('aria-label', archived ? ui.unarchive : ui.archive);
        archiveBtn.innerHTML = archived ? unarchiveSvg : archiveSvg;
      }
    };

    const restoreNavAfterRender = (keepSelectedId, keepPaint) => {
      const restored = resolvePreservedNavId(
        keepSelectedId,
        (id) => Boolean(findNavItem(id)),
        lastSessionNavIdInGroup
      );
      if (restored) {
        selectedNavId = restored;
        paintSelection = keepPaint;
        syncNavDom(false);
      } else {
        clearNav();
      }
    };

    const render = (payload) => {
      const keepSelectedId = selectedNavId;
      const keepPaint = paintSelection;
      hideTip();
      if (payload.strings) {
        ui = payload.strings;
      }
      // Prefer live scroll when a list is already up (payload.scrollTop lags).
      if (root.querySelector('.group')) {
        restoreScrollTop = root.scrollTop;
      } else if (typeof payload.scrollTop === 'number') {
        restoreScrollTop = payload.scrollTop;
      }
      searchInput.value = payload.query || '';
      syncSearchClear();

      const nextKey = listStructureKey(payload);
      const hasMountedList = Boolean(root.querySelector('.group'));
      const mode = chooseListRenderMode(lastStructureKey, nextKey, hasMountedList);

      if (mode === 'patch') {
        payload.groups.forEach((group) => {
          group.sessions.forEach((session) => {
            const row = root.querySelector('[data-session-id="' + CSS.escape(session.sessionId) + '"]');
            if (row) patchSessionRow(row, session);
          });
        });
        return;
      }

      lastStructureKey = nextKey;

      if (!payload.groups || payload.groups.length === 0) {
        root.innerHTML = '<div class="empty">' + escapeHtml(payload.query ? ui.emptySearch : ui.empty) + '</div>';
        if (keepSelectedId === 'action:newChat') {
          selectedNavId = keepSelectedId;
          paintSelection = keepPaint;
          syncNavDom(false);
        } else {
          clearNav();
        }
        return;
      }

      root.innerHTML = payload.groups.map((group) => {
        const chevron = group.collapsible
          ? ('<span class="chevron' + (group.collapsed ? '' : ' expanded') + '" aria-hidden="true">' +
              '<svg viewBox="0 0 16 16"><polyline points="6 4 10 8 6 12"/></svg>' +
            '</span>')
          : '';
        const titleClass = 'group-title' + (group.collapsible ? ' collapsible' : '');
        const titleAttrs = group.collapsible
          ? ' type="button" data-group-id="' + escapeHtml(group.id) + '" aria-expanded="' + String(!group.collapsed) + '"'
          : ' type="button" disabled style="opacity:1"';

        const sessions = group.sessions.map((session) => sessionRowHtml(session)).join('');

        const more = group.hasMore
          ? ('<button class="more" type="button" tabindex="-1" data-nav-id="more:' + escapeHtml(group.id) + '" data-more-group="' + escapeHtml(group.id) + '">' +
              '<span class="more-icon" aria-hidden="true">' +
                '<svg viewBox="0 0 16 16"><circle cx="3" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="13" cy="8" r="1.5"/></svg>' +
              '</span>' +
              '<span>' + escapeHtml(ui.more) + '</span>' +
            '</button>')
          : '';

        return (
          '<div class="group">' +
            '<button class="' + titleClass + '"' + titleAttrs + '>' +
              '<span class="group-label">' + escapeHtml(group.label) + '</span>' +
              '<span class="group-count">(' + group.count + ')</span>' +
              chevron +
            '</button>' +
            '<div class="group-items">' +
              sessions +
              more +
            '</div>' +
          '</div>'
        );
      }).join('');

      root.scrollTop = restoreScrollTop;
      requestAnimationFrame(() => {
        root.scrollTop = restoreScrollTop;
        restoreNavAfterRender(keepSelectedId, keepPaint);
      });
    };

    root.addEventListener('pointerover', (event) => {
      const actionBtn = event.target.closest('.pin-btn, .archive-btn');
      if (actionBtn) {
        showTip(actionBtn);
      }
    }, true);

    root.addEventListener('pointerout', (event) => {
      const actionBtn = event.target.closest('.pin-btn, .archive-btn');
      if (!actionBtn) return;
      const related = event.relatedTarget;
      if (related && actionBtn.contains(related)) return;
      hideTip();
    }, true);

    root.addEventListener('mousedown', (event) => {
      const more = event.target.closest('[data-more-group]');
      if (!more || event.button !== 0) return;
      // No focus ring; caret is applied on click via setNavCaret.
      event.preventDefault();
    }, true);

    root.addEventListener('click', (event) => {
      hideTip();
      const more = event.target.closest('[data-more-group]');
      if (more) {
        setNavCaret(getNavId(more));
        vscode.postMessage({ type: 'loadMore', groupId: more.dataset.moreGroup });
        return;
      }
      const archive = event.target.closest('[data-archive-id]');
      if (archive) {
        event.preventDefault();
        event.stopPropagation();
        vscode.postMessage({ type: 'toggleArchive', sessionId: archive.dataset.archiveId });
        return;
      }
      const pin = event.target.closest('[data-pin-id]');
      if (pin) {
        event.preventDefault();
        event.stopPropagation();
        vscode.postMessage({ type: 'togglePin', sessionId: pin.dataset.pinId });
        return;
      }
      const groupTitle = event.target.closest('.group-title.collapsible');
      if (groupTitle) {
        vscode.postMessage({ type: 'toggleGroup', groupId: groupTitle.dataset.groupId });
        return;
      }
      const session = event.target.closest('.session');
      if (session) {
        setSelectedNav(getNavId(session), false);
        openSessionById(session.dataset.sessionId, event.altKey);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.target === searchInput) return;

      if (event.key === 'Escape') {
        hideTip();
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        hideTip();
        moveSelection(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }

      if (event.key !== 'Enter' && event.key !== ' ') return;

      const archive = event.target.closest('[data-archive-id]');
      if (archive) {
        event.preventDefault();
        vscode.postMessage({ type: 'toggleArchive', sessionId: archive.dataset.archiveId });
        return;
      }
      const pin = event.target.closest('[data-pin-id]');
      if (pin) {
        event.preventDefault();
        vscode.postMessage({ type: 'togglePin', sessionId: pin.dataset.pinId });
        return;
      }

      if (!selectedNavId && !event.target.closest('.session, .more, .action')) return;
      event.preventDefault();
      activateSelected(event.altKey);
    });

    document.addEventListener('mousedown', () => {
      hideTip();
    });

    window.addEventListener('blur', () => {
      hideTip();
    });
    window.addEventListener('resize', () => {
      hideTip();
    });

    newChatBtn.addEventListener('click', () => {
      setSelectedNav('action:newChat', false);
      vscode.postMessage({ type: 'newChat' });
    });

    searchInput.addEventListener('input', () => {
      syncSearchClear();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        vscode.postMessage({ type: 'search', query: searchInput.value });
      }, 160);
    });

    searchClear.addEventListener('click', () => {
      clearSearchInput();
      searchInput.focus();
    });

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (searchInput.value) {
          clearSearchInput();
          return;
        }
        searchInput.blur();
      }
    });

    let scrollIdleTimer;
    let scrollActive = false;
    const reportScroll = () => {
      hideTip();
      if (!scrollActive) {
        scrollActive = true;
        vscode.postMessage({ type: 'scrollActivity', active: true });
      }
      clearTimeout(scrollTimer);
      clearTimeout(scrollIdleTimer);
      scrollTimer = setTimeout(() => {
        const top = root.scrollTop || 0;
        restoreScrollTop = top;
        vscode.postMessage({ type: 'scroll', scrollTop: top });
      }, 120);
      scrollIdleTimer = setTimeout(() => {
        scrollActive = false;
        vscode.postMessage({ type: 'scrollActivity', active: false });
      }, 200);
    };
    root.addEventListener('scroll', reportScroll, { passive: true });

    window.addEventListener('message', (event) => {
      const message = event.data;
      if (message?.type === 'list') {
        render(message.payload || { groups: [], query: '' });
      }
    });

    vscode.postMessage({ type: 'ready' });
`;
