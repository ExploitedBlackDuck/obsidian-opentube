export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

export class TFolder { children: (TFile | TFolder)[] = []; }

export class TFile {
  path: string;
  constructor(path = "") {
    this.path = path;
  }
}

export async function requestUrl(): Promise<never> {
  throw new Error("requestUrl is not available in Node test environment; inject a mock HttpClient.");
}

export class Plugin {}
export class Scope { register() {} }
export class ItemView { app = { scope: new Scope() }; }
export class Modal {}
export class FuzzySuggestModal extends Modal {}
export class PluginSettingTab {}
export class Setting {}
export class Notice {
  constructor(_message: string) {}
}
export function setIcon(): void {}
export const Platform = { isMacOS: true };
