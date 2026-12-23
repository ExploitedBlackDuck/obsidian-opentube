// Only fixed categories and aggregate counts. Never retain URLs or request headers.
export const activityLabels = {
  feed: "YouTube feed requests",
  playlist: "Public playlist page requests",
  lookup: "YouTube channel lookups",
  api: "Google Data API requests",
  image: "Thumbnail loads (including cache hits)",
  embed: "Embedded players opened",
  browser: "Default browser launches requested",
};

export class Activity {
  private counts = new Map<keyof typeof activityLabels, number>();
  record(kind: keyof typeof activityLabels) {
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
  }
  rows() {
    return Object.entries(activityLabels).map(([key,label]) =>
      ({label, count:this.counts.get(key as keyof typeof activityLabels) ?? 0}));
  }
  clear() { this.counts.clear(); }
}
