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

let testLanguage: string | undefined;
export function __setTestLanguage(locale?: string): void {
  testLanguage = locale;
}
export function getLanguage(): string {
  return testLanguage as unknown as string;
}

export class Plugin {}
export class Scope { register() {} }
export class ItemView { app = { scope: new Scope() }; }
export class Modal {
  app: unknown;
  contentEl: unknown;
  constructor(app?: unknown) {
    this.app = app;
  }
  open(): void {}
  close(): void {}
}
export class FuzzySuggestModal extends Modal {
  placeholder = "";
  setPlaceholder(text: string): this {
    this.placeholder = text;
    return this;
  }
}
export class PluginSettingTab {}
export class Setting {
  settingEl: any;
  name = "";
  desc = "";
  constructor(containerEl?: any) {
    this.settingEl = containerEl?.createDiv ? containerEl.createDiv({ cls: "setting-item" }) : null;
  }
  setName(name: string): this {
    this.name = name;
    this.settingEl?.createDiv?.({ cls: "setting-item-name", text: name });
    return this;
  }
  setDesc(desc: string): this {
    this.desc = desc;
    this.settingEl?.createDiv?.({ cls: "setting-item-description", text: desc });
    return this;
  }
  addButton(cb: (btn: any) => void): this {
    const el = this.settingEl?.createEl
      ? this.settingEl.createEl("button", { attr: { type: "button" } })
      : null;
    const btn = {
      buttonEl: el,
      setButtonText(text: string) {
        if (el) el.text = text;
        return btn;
      },
      setClass(name: string) {
        el?.addClass?.(name);
        return btn;
      },
      setCta() {
        el?.addClass?.("mod-cta");
        return btn;
      },
      setWarning() {
        el?.addClass?.("mod-warning");
        return btn;
      },
      setDisabled(disabled: boolean) {
        if (el) el.disabled = disabled;
        return btn;
      },
      onClick(handler: () => unknown) {
        el?.addEventListener?.("click", handler);
        return btn;
      },
    };
    cb(btn);
    return this;
  }
  addToggle(cb: (toggle: any) => void): this {
    const el = this.settingEl?.createEl
      ? this.settingEl.createEl("input", {
          type: "checkbox",
          attr: { "aria-label": this.name },
        })
      : null;
    let onChangeHandler: ((val: boolean) => unknown) | undefined;
    el?.addEventListener?.("change", () => {
      onChangeHandler?.(Boolean(el.checked));
    });
    const toggle = {
      toggleEl: el,
      setValue(val: boolean) {
        if (el) el.checked = val;
        return toggle;
      },
      onChange(handler: (val: boolean) => unknown) {
        onChangeHandler = handler;
        return toggle;
      },
    };
    cb(toggle);
    return this;
  }
}
export class Notice {
  static messages: string[] = [];
  message: string;
  constructor(message: string) {
    this.message = message;
    Notice.messages.push(message);
  }
}
export function setIcon(): void {}
export const Platform = { isMacOS: true, isDesktopApp: true, isMobileApp: false };

export { load as parseYaml } from "js-yaml";
