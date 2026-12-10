export type SessionGroupId = "pinned" | "today" | "past7Days" | "past30Days" | "older" | "archived";

export type SessionRunStatus = "running" | "done";

export interface ChatSession {
  sessionId: string;
  title: string;
  timestamp: Date;
  cwd?: string;
  projectLabel: string;
  transcriptPath: string;
  sessionType: string;
  runStatus: SessionRunStatus;
  lastRole?: "user" | "assistant" | "other";
}

export interface SessionGroup {
  id: SessionGroupId;
  label: string;
  sessions: ChatSession[];
}

export interface SessionListPayload {
  query: string;
  highlightSessionId?: string;
  scrollTop?: number;
  strings: {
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
  };
  groups: Array<{
    id: SessionGroupId;
    label: string;
    count: number;
    collapsible: boolean;
    collapsed: boolean;
    visibleCount: number;
    hasMore: boolean;
    sessions: Array<{
      sessionId: string;
      title: string;
      relativeTime: string;
      runStatus: SessionRunStatus;
      pinned: boolean;
      archived: boolean;
    }>;
  }>;
}
