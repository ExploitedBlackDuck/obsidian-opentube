export type CaptionLanguage = "en" | "de";

export interface CaptionDownloadPrefs {
  permitted: boolean;
  executablePath: string;
  language: CaptionLanguage;
  autoDownloadOnOpen: boolean;
}

interface LocalStorageHost {
  loadLocalStorage?(key: string): unknown;
  saveLocalStorage?(key: string, value: unknown): void;
  vault?: { getName?(): string };
}

const STORAGE_KEY = "opentube:ytdlp-captions:v1";

const DEFAULT_CAPTION_PREFS: CaptionDownloadPrefs = {
  permitted: false,
  executablePath: "",
  language: "en",
  autoDownloadOnOpen: false,
};

function sanitizePrefs(raw: unknown): CaptionDownloadPrefs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_CAPTION_PREFS };
  }
  const obj = raw as Record<string, unknown>;
  const permitted = obj.permitted === true;
  const executablePath =
    typeof obj.executablePath === "string"
      ? obj.executablePath.replace(/[\0\r\n]/g, "").trim().slice(0, 1024)
      : "";
  const language: CaptionLanguage = obj.language === "de" ? "de" : "en";
  const autoDownloadOnOpen = permitted && obj.autoDownloadOnOpen === true;
  return {
    permitted,
    executablePath,
    language,
    autoDownloadOnOpen,
  };
}

/**
 * Device-local storage for optional desktop yt-dlp caption downloads.
 * Executable paths and device permission never enter data.json or sync across vaults.
 */
export class CaptionPrefsStore {
  private cached: CaptionDownloadPrefs = { ...DEFAULT_CAPTION_PREFS };

  constructor(private readonly host?: LocalStorageHost) {
    this.cached = this.readFromDevice();
  }

  private fallbackKey(): string {
    const vaultName = this.host?.vault?.getName?.()?.trim() || "default";
    return `${STORAGE_KEY}:${vaultName}`;
  }

  private readFromDevice(): CaptionDownloadPrefs {
    try {
      if (
        this.host &&
        typeof this.host.loadLocalStorage === "function" &&
        typeof this.host.saveLocalStorage === "function"
      ) {
        const raw = this.host.loadLocalStorage(STORAGE_KEY);
        return raw == null ? { ...DEFAULT_CAPTION_PREFS } : sanitizePrefs(raw);
      }
      const webStore = window.localStorage;
      if (webStore && typeof webStore.getItem === "function") {
        const rawText = webStore.getItem(this.fallbackKey());
        return rawText ? sanitizePrefs(JSON.parse(rawText)) : { ...DEFAULT_CAPTION_PREFS };
      }
    } catch {
      // Fall back to safe disabled defaults if local storage is damaged
    }
    return { ...DEFAULT_CAPTION_PREFS };
  }

  get(): CaptionDownloadPrefs {
    return { ...this.cached };
  }

  update(patch: Partial<CaptionDownloadPrefs>): CaptionDownloadPrefs {
    const merged = sanitizePrefs({
      ...this.cached,
      ...patch,
      ...(patch.permitted === false ? { autoDownloadOnOpen: false } : {}),
    });
    this.cached = merged;
    try {
      if (
        this.host &&
        typeof this.host.loadLocalStorage === "function" &&
        typeof this.host.saveLocalStorage === "function"
      ) {
        this.host.saveLocalStorage(STORAGE_KEY, merged);
      } else {
        const webStore = window.localStorage;
        if (webStore && typeof webStore.setItem === "function") {
          webStore.setItem(this.fallbackKey(), JSON.stringify(merged));
        }
      }
    } catch {
      // Keep updated device preferences in memory for the current session
    }
    return this.get();
  }
}
