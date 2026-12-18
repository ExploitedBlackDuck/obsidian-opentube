import { buildWatchUrl } from "../security/urlValidator";

// macOS Launch Services receives only a fixed bundle ID and a canonical public video URL.
export function duckArguments(id: string): string[] {
  return ["-b", "com.duckduckgo.macos.browser", buildWatchUrl(id)];
}

export async function openDuckBrowser(id: string): Promise<void> {
  const args = duckArguments(id);
  const { execFile } = require("child_process") as typeof import("child_process");
  await new Promise<void>((resolve, reject) => {
    execFile("/usr/bin/open", args, { shell: false, timeout: 10000 }, error =>
      error ? reject(new Error("DuckDuckGo could not be opened.")) : resolve());
  });
}
