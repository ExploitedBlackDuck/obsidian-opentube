import { validVersion } from "./release-version.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const releaseDir = path.join(rootDir, "release");
const manifest = JSON.parse(
  fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"),
);
const version = manifest.version;
execFileSync(process.execPath, [path.join(rootDir,"scripts","check-release.mjs")], {stdio:"inherit"});
const readJson = name => JSON.parse(fs.readFileSync(path.join(rootDir,name),"utf8"));
if (manifest.id !== "opentube" || !validVersion(version) ||
    readJson("package.json").version !== version || readJson("package-lock.json").version !== version ||
    readJson("versions.json")[version] !== manifest.minAppVersion ||
    !manifest.author || !manifest.description || typeof manifest.isDesktopOnly !== "boolean") {
  throw new Error("Release metadata is inconsistent.");
}
for (const file of ["README.md","LICENSE","main.js","styles.css"]) {
  if (!fs.statSync(path.join(rootDir,file)).size) throw new Error("Empty release file: "+file);
}

fs.mkdirSync(releaseDir, { recursive: true });

// 1. Build compiled plugin ZIP: opentube/{main.js, manifest.json, styles.css}
const stagingRoot = path.join(releaseDir, ".staging-plugin");
const stagingPluginDir = path.join(stagingRoot, manifest.id);
fs.rmSync(stagingRoot, { recursive: true, force: true });
fs.mkdirSync(stagingPluginDir, { recursive: true });

for (const filename of ["main.js", "manifest.json", "styles.css"]) {
  const src = path.join(rootDir, filename);
  if (!fs.existsSync(src)) {
    throw new Error(`Required build file missing: ${src}`);
  }
  fs.copyFileSync(src, path.join(stagingPluginDir, filename));
}

const pluginZipPath = path.join(releaseDir, `opentube-plugin-${version}.zip`);
fs.rmSync(pluginZipPath, { force: true });
execFileSync("zip", ["-rq", pluginZipPath, manifest.id], { cwd: stagingRoot });
// 2. Build complete TypeScript source ZIP
const sourceStagingRoot = path.join(releaseDir, ".staging-source");
const sourceDir = path.join(sourceStagingRoot, `opentube-source-${version}`);
fs.rmSync(sourceStagingRoot, { recursive: true, force: true });
fs.mkdirSync(sourceDir, { recursive: true });

const includeEntries = [
  "main.js",
  "src",
  "tests",
  "docs",
  "scripts",
  "manifest.json",
  "versions.json",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "esbuild.config.mjs",
  "wdio.conf.mts",
  "eslint.config.mjs",
  "styles.css",
  "README.md",
  "CONTRIBUTING.md",
  ".github/workflows",
  "LICENSE",
];

function copyRecursive(src, dest) {
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) throw Error("Unexpected symlink in release: "+src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === ".DS_Store" || entry === "test-results.json" || entry === "test-obsidian-launch.mjs") continue;
      if (/^(?:data\.json|recovery-\d+\.json|\.env(?:\..*)?|.*\.(?:pem|key|log))$/i.test(entry))
        throw Error("Review private file before packaging: "+entry);
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

for (const entry of includeEntries) {
  const fullSrc = path.join(rootDir, entry);
  if (fs.existsSync(fullSrc)) {
    copyRecursive(fullSrc, path.join(sourceDir, entry));
  }
}

// Generate fictional records in staging. Never package a working vault.
execFileSync(process.execPath, [path.join(sourceDir, "scripts", "setup-demo-vault.mjs")]);
// Only use the just-generated, isolated demo. Keep test data out of the install folder.
const demo = JSON.parse(fs.readFileSync(path.join(sourceDir,"demo-vault",".obsidian","plugins",manifest.id,"data.json"),"utf8"));
const {schemaVersion, collections, channels, videos} = demo;
if (Object.keys(channels).length !== 4 || Object.keys(collections).length !== 4 ||
    Object.keys(videos).length !== 11 || !videos.dSysVid0001?.watchLater) {
  throw Error("Update the tester guide for the new demo data before packaging.");
}
for (const video of Object.values(videos)) {
  delete video.notePath;
  delete video.openMarksRef;
  video.savedToOpenMarks = false;
}
const sampleName = "fictional-library.json";
fs.writeFileSync(path.join(stagingRoot,sampleName), JSON.stringify({
  format:"opentube-backup", schemaVersion, exportedAt:"2026-12-19T00:00:00Z",
  data:{schemaVersion,collections,channels,videos}
},null,2));
const testerZipPath = path.join(releaseDir, `opentube-test-kit-${version}.zip`);
fs.copyFileSync(path.join(rootDir, "docs", "COMMUNITY_TESTING.md"), path.join(stagingRoot, "COMMUNITY_TESTING.md"));
fs.copyFileSync(path.join(rootDir, "LICENSE"), path.join(stagingRoot, "LICENSE"));
fs.rmSync(testerZipPath, { force: true });
execFileSync("zip", ["-rq", testerZipPath, manifest.id, "COMMUNITY_TESTING.md", "LICENSE", sampleName], { cwd: stagingRoot });
fs.rmSync(stagingRoot, { recursive: true, force: true });

const sourceZipPath = path.join(releaseDir, `opentube-source-${version}.zip`);
fs.rmSync(sourceZipPath, { force: true });
execFileSync("zip", ["-rq", sourceZipPath, `opentube-source-${version}`], {
  cwd: sourceStagingRoot,
});
fs.rmSync(sourceStagingRoot, { recursive: true, force: true });

console.log(`Created ${pluginZipPath} (${fs.statSync(pluginZipPath).size} bytes)`);
console.log(`Created ${sourceZipPath} (${fs.statSync(sourceZipPath).size} bytes)`);

const assets = ["main.js","manifest.json","styles.css"].map(name => {
  const dir = path.join(releaseDir,version);
  fs.mkdirSync(dir,{recursive:true});
  const target = path.join(dir,name);
  fs.copyFileSync(path.join(rootDir,name),target);
  return target;
});
const hashes = [pluginZipPath, sourceZipPath, testerZipPath, ...assets].map(file =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex")+"  "+path.relative(releaseDir,file)
);
fs.writeFileSync(path.join(releaseDir, `opentube-${version}-SHA256.txt`), hashes.join("\n")+"\n");
