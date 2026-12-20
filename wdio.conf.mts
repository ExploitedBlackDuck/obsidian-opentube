import path from "node:path";
import { readFileSync } from "node:fs";

const minimum = process.env.npm_lifecycle_event === "test:e2e:minimum";
const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
// 1.7.2 was early access. The public 1.7.4 archive needs no Catalyst credentials.
const publicBaseline = process.env.npm_lifecycle_event === "test:e2e:public";
const target = minimum ? manifest.minAppVersion : publicBaseline ? "1.7.4" : "latest";
if (minimum && !/^\d+\.\d+\.\d+$/.test(target)) throw Error("Invalid minimum Obsidian version");
console.log("OpenTube desktop test target", target);

export const config: WebdriverIO.Config = {
  runner: "local",
  framework: "mocha",
  specs: ["./tests/e2e/**/*.e2e.mts"],
  maxInstances: 1,
  capabilities: [
    {
      browserName: "obsidian",
      browserVersion: target,
      "wdio:obsidianOptions": {
        installerVersion: process.env.OT_INSTALLER || (minimum ? "earliest" : publicBaseline ? target : "latest"),
        ...(process.env.OT_BINARY ? {binaryPath: process.env.OT_BINARY} : {}),
        plugins: ["."],
        vault: "demo-vault",
      },
      "goog:chromeOptions": {
        args: ["--window-size=1400,900"],
      },
    },
  ],
  services: ["obsidian"],
  reporters: ["spec", "obsidian"],
  cacheDir: path.resolve(".obsidian-cache"),
  logLevel: "warn",
  waitforTimeout: 20000,
  waitforInterval: 200,
  mochaOpts: {
    ui: "bdd",
    timeout: 120000,
  },
};
