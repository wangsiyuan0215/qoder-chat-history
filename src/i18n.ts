import * as vscode from "vscode";
import type { SessionGroupId } from "./types";

export interface UiStrings {
  newChat: string;
  search: string;
  searchPlaceholder: string;
  loading: string;
  empty: string;
  emptySearch: string;
  more: string;
  pin: string;
  unpin: string;
  archive: string;
  unarchive: string;
  previewUser: string;
  previewAssistant: string;
  previewEmpty: string;
  groups: Record<SessionGroupId, string>;
}

export const getUiStrings = (): UiStrings => ({
  newChat: vscode.l10n.t("New Chat"),
  search: vscode.l10n.t("Search"),
  searchPlaceholder: vscode.l10n.t("Search sessions"),
  loading: vscode.l10n.t("Loading…"),
  empty: vscode.l10n.t("No chat sessions found yet."),
  emptySearch: vscode.l10n.t("No sessions match the current search."),
  more: vscode.l10n.t("More"),
  pin: vscode.l10n.t("Click to pin"),
  unpin: vscode.l10n.t("Click to unpin"),
  archive: vscode.l10n.t("Click to archive"),
  unarchive: vscode.l10n.t("Click to unarchive"),
  previewUser: vscode.l10n.t("User"),
  previewAssistant: vscode.l10n.t("Assistant"),
  previewEmpty: vscode.l10n.t("No preview available."),
  groups: {
    pinned: vscode.l10n.t("Pinned"),
    today: vscode.l10n.t("Today"),
    past7Days: vscode.l10n.t("Past 7 Days"),
    past30Days: vscode.l10n.t("Past 30 Days"),
    older: vscode.l10n.t("Older"),
    archived: vscode.l10n.t("Archived"),
  },
});

export const formatRelativeTimeLocalized = (date: Date, now = new Date()): string => {
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diffMs < minute) {
    return vscode.l10n.t("now");
  }
  if (diffMs < hour) {
    return vscode.l10n.t("{0}m", Math.floor(diffMs / minute));
  }
  if (diffMs < day) {
    return vscode.l10n.t("{0}h", Math.floor(diffMs / hour));
  }
  return vscode.l10n.t("{0}d", Math.floor(diffMs / day));
};
