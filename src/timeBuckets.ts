/** Pure local-day time buckets for the session list (no vscode). */

export type TimeBucketId = "today" | "yesterday" | "past7Days" | "past30Days" | "older";

export const startOfLocalDay = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

export const timeBucketBounds = (now = new Date()) => {
  const todayStart = startOfLocalDay(now);
  const yesterdayStart = new Date(todayStart);
  yesterdayStart.setDate(yesterdayStart.getDate() - 1);
  const past7Start = new Date(todayStart);
  past7Start.setDate(past7Start.getDate() - 6);
  const past30Start = new Date(todayStart);
  past30Start.setDate(past30Start.getDate() - 29);
  return { todayStart, yesterdayStart, past7Start, past30Start };
};

export const assignTimeBucket = (timestamp: Date, now = new Date()): TimeBucketId => {
  const { todayStart, yesterdayStart, past7Start, past30Start } = timeBucketBounds(now);
  if (timestamp >= todayStart) {
    return "today";
  }
  if (timestamp >= yesterdayStart) {
    return "yesterday";
  }
  if (timestamp >= past7Start) {
    return "past7Days";
  }
  if (timestamp >= past30Start) {
    return "past30Days";
  }
  return "older";
};
