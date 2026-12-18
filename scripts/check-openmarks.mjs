import { build } from "esbuild";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const storage = resolve(process.argv[2] || "../OpenMarks", "src/storage.ts");
const mock = readFileSync("tests/__mocks__/obsidian.ts", "utf8") +
  '\nexport class TFolder {}\nexport {load as parseYaml, dump as stringifyYaml} from "js-yaml";';
const result = await build({
  entryPoints:["scripts/openmarks-probe.mjs"], bundle:true, platform:"node", write:false,
  alias:{"openmarks-storage":storage, "js-yaml":require.resolve("js-yaml")},
  plugins:[{
    name:"memory-vault",
    setup(builder) {
      builder.onResolve({filter:/^obsidian$/},()=>({path:"obsidian",namespace:"mock"}));
      builder.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:mock,loader:"ts",resolveDir:process.cwd()}));
    }
  }]
});
execFileSync(process.execPath, ["-"], {input:result.outputFiles[0].contents,stdio:["pipe","inherit","inherit"]});
