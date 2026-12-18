import type { VideoItem } from "../types/models";

export function eligible(v: VideoItem, days: number, now: number): boolean {
  return [30,90,180,365].includes(days) && v.watchStatus === "watched" &&
    !v.inLatestFeed && !v.watchLater && !v.notePath && !v.savedToOpenMarks && !v.openMarksRef &&
    !!v.statusUpdatedAt && Math.max(Date.parse(v.statusUpdatedAt), Date.parse(v.lastOpenedAt || v.statusUpdatedAt),
      Date.parse(v.lastSeenInFeedAt), Date.parse(v.discoveredAt)) < now - days * 86400000;
}
