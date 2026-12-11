/**
 * Webview keyboard ops (Arrow / Enter / Space / New Chat chord).
 * Injected into `buildSessionsScript` — expects outer scope:
 * searchInput, hideTip, selectedNavId, setSelectedNav, getNavItems, getNavId,
 * findNavItem, newChatBtn, openSessionById, vscode.
 */
export const sessionsKeyboardScript = `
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

    document.addEventListener('keydown', (event) => {
      // ⌥⌘N (mac) / Ctrl+Alt+N (win/linux) — no .selected paint.
      const modPrimary = event.metaKey || event.ctrlKey;
      if (
        modPrimary &&
        event.altKey &&
        !event.shiftKey &&
        (event.key === 'n' || event.key === 'N')
      ) {
        event.preventDefault();
        vscode.postMessage({ type: 'newChat' });
        return;
      }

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
`;
