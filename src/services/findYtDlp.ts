import { isDesktopCaptionSupported, validateYtDlpExecutablePath } from "./ytDlpCaptions";
declare const OT_MOBILE: boolean;

// Suggest only. The user reviews the absolute path before it can be used.
export async function findYtDlp(): Promise<string | null> {
  if (OT_MOBILE || !isDesktopCaptionSupported()) return null;
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const os = await import("node:os");
  const windows = process.platform === "win32";
  const dirs = windows
    ? [path.join(os.homedir(), "AppData", "Local", "Microsoft", "WinGet", "Links"),
       path.join(os.homedir(), "scoop", "shims"), "C:\\Program Files\\yt-dlp"]
    : ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", path.join(os.homedir(), ".local", "bin")];
  if (process.platform === "darwin") {
    const root = "/Library/Frameworks/Python.framework/Versions";
    const versions = await fs.readdir(root).catch(() => [] as string[]);
    for (const v of versions.filter(v => /^3\.\d+$/.test(v)).sort((a,b) => b.localeCompare(a,"en",{numeric:true}))) {
      dirs.push(path.join(root,v,"bin"));
    }
  }
  for (const dir of dirs) {
    try {
      const file = validateYtDlpExecutablePath(path.join(dir, windows ? "yt-dlp.exe" : "yt-dlp"));
      if (!(await fs.stat(file)).isFile()) continue;
      await fs.access(file,fs.constants.X_OK);
      return file;
    } catch { /* Try the next installation location. */ }
  }
  return null;
}
