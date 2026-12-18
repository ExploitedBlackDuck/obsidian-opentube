import type { DataAdapter } from "obsidian";
import type { OpenTubeData } from "../types/models";
import { exportLibraryJson } from "./importExport";

export type BackupFiles = Pick<DataAdapter,"read"|"write"|"stat">;

export class Recovery {
  constructor(private files: BackupFiles, private dir: string) {}

  private async slots() {
    return Promise.all([1,2,3].map(async n => {
      const path = this.dir + "/recovery-" + n + ".json";
      const stat = await this.files.stat(path);
      return {path, time: stat?.mtime ?? 0};
    }));
  }

  async list() {
    return (await this.slots()).filter(s => s.time).sort((a,b) => b.time-a.time)
      .map(s => ({time: s.time, read: () => this.files.read(s.path)}));
  }

  async save(data: OpenTubeData) {
    const snapshot = exportLibraryJson(data, {includeSettings:false});
    const [oldest] = (await this.slots()).sort((a,b) => a.time-b.time);
    await this.files.write(oldest.path, snapshot);
    if (await this.files.read(oldest.path) !== snapshot) throw Error("Backup verification failed.");
  }
}

