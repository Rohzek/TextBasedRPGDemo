// Cross-platform web build (Windows cmd/PowerShell have no cp/mkdir -p,
// which broke the standalone CI). Run from web/: node tools/build.mjs
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: web, stdio: "inherit", shell: process.platform === "win32" });

run("npx", ["tsc", "-p", "tsconfig.json"]);
mkdirSync(join(web, "dist"), { recursive: true });
run("npx", ["esbuild", "dist-js/src/main.js", "--bundle", "--minify", "--format=iife", "--outfile=dist/rpg.js"]);
for (const f of ["index.html", "manifest.webmanifest", "sw.js"])
  cpSync(join(web, f), join(web, "dist", f));
if (existsSync(join(web, "icons"))) {
  mkdirSync(join(web, "dist", "icons"), { recursive: true });
  for (const f of readdirSync(join(web, "icons")).filter((f) => f.endsWith(".png")))
    cpSync(join(web, "icons", f), join(web, "dist", "icons", f));
}
cpSync(join(web, "src/ui/rpg.css"), join(web, "dist/rpg.css"));
cpSync(join(web, "src/ui/ErikasHandwriting.woff2"), join(web, "dist/ErikasHandwriting.woff2"));
run("node", ["tools/stamp-build.mjs"]);
