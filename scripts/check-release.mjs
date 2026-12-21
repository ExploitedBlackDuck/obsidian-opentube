// Run before packaging. This checks metadata and annotated APIs, not runtime compatibility.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const read = path => JSON.parse(fs.readFileSync(path, "utf8"));
const manifest = read("manifest.json");
const pkg = read("package.json");
const lock = read("package-lock.json");
const root = lock.packages[""];
if ([pkg,lock,root].some(item => item.version !== manifest.version || item.name !== manifest.id))
  throw Error("Root package metadata differs from the manifest");
if (Object.keys(pkg.dependencies ?? {}).length) throw Error("Review runtime dependencies before release");
for (const [name,range] of Object.entries(pkg.devDependencies)) {
  if (root.devDependencies[name] !== range) throw Error("Lockfile drift: " + name);
}
for (const [name,entry] of Object.entries(lock.packages)) {
  if (!name) continue;
  const url = new URL(entry.resolved);
  if (url.origin !== "https://registry.npmjs.org" || url.username || url.password ||
      !url.pathname.endsWith("-" + entry.version + ".tgz") || !entry.integrity?.startsWith("sha512-"))
    throw Error("Check registry, version and integrity: " + name);
}
const config = ts.readConfigFile("tsconfig.json",ts.sys.readFile).config;
const parsed = ts.parseJsonConfigFileContent(config,ts.sys,process.cwd());
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();
const seen = new Set(), newer = new Set();
const version = s => s.split(".").map(Number).reduce((a,b)=>a*10000+b,0);
function visit(node) {
  if (ts.isIdentifier(node)) {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    for (const declaration of symbol?.declarations ?? []) {
      if (!declaration.getSourceFile().fileName.endsWith("/obsidian/obsidian.d.ts")) continue;
      const since = ts.getJSDocTags(declaration).find(t=>t.tagName.text==="since")?.comment;
      const api = typeof since === "string" && since.match(/\d+\.\d+\.\d+/)?.[0];
      if (!api) continue;
      seen.add(declaration);
      if (version(api)>version(manifest.minAppVersion)) {
        newer.add(node.text+" "+api);
      }
    }
  }
  ts.forEachChild(node,visit);
}
for (const file of program.getSourceFiles()) if (!file.isDeclarationFile && file.fileName.includes("/src/")) visit(file);
if (!seen.size || newer.size) throw Error("Review minimum Obsidian version: " + [...newer].join(", "));
console.log(Object.keys(lock.packages).length-1,"locked packages checked,",seen.size,"annotated Obsidian declarations checked");

// Supply a separately extracted npm package so the normal build stays offline.
if (process.argv.includes("--minimum-api")) {
  const dir = process.argv[process.argv.indexOf("--minimum-api") + 1];
  if (!dir) throw Error("Pass the extracted Obsidian npm package directory");
  const api = read(path.join(dir, "package.json"));
  if (api.name !== "obsidian" || api.version !== manifest.minAppVersion)
    throw Error("Expected obsidian@" + manifest.minAppVersion);
  const types = path.resolve(dir, "obsidian.d.ts");
  const min = ts.parseJsonConfigFileContent({...config, include:["src/**/*.ts"]}, ts.sys, process.cwd());
  const app = ts.createProgram(min.fileNames, {
    ...min.options, noEmit:true, skipLibCheck:true, paths:{obsidian:[types]},
  });
  if (!app.getSourceFile(types)) throw Error("Minimum API declarations were not loaded");
  const errors = [...min.errors, ...ts.getPreEmitDiagnostics(app)];
  if (errors.length) throw Error(ts.formatDiagnostics(errors, {
    getCanonicalFileName: name => name, getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine,
  }));
  console.log("Source type check passed against obsidian@" + api.version);
}
