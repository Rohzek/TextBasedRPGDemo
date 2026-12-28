// Cross-platform web build (Windows cmd/PowerShell have no cp/mkdir -p,
// which broke the standalone CI). Run from web/: node tools/build.mjs
//
// Deliberately no npx and no shell: on Windows npx is a .cmd shim, and
// execFileSync(..., { shell: true }) failures dump a Node stack trace
// with stdout/stderr null (stdio was inherited, not piped), which
// pushes the real tsc diagnostics off the top of the console. That is
// exactly what hid a "Cannot find module PartyWorld" error from a
// partial local checkout on 2026-12-25. tsc runs through node directly,
// esbuild through its JS API, diagnostics print one per line
// (--pretty false), and a failure ends with a short footer instead of
// a stack dump.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");

const tscBin = join(web, "node_modules/typescript/bin/tsc");
const esbuildPkg = join(web, "node_modules/esbuild/package.json");
if (!existsSync(tscBin) || !existsSync(esbuildPkg)) {
  console.error(
    "web dependencies are not installed (node_modules/typescript or " +
      "node_modules/esbuild missing).\n" +
      "Run: npm --prefix web ci   (or npm --prefix web install)\n" +
      "build-standalone.ps1 does this for you; this only happens when " +
      "running tools/build.mjs by hand on a fresh checkout."
  );
  process.exit(1);
}

function runNode(label, script, args, hint) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: web,
    stdio: "inherit",
  });
  if (result.error) {
    console.error(`\n${label} could not start: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`\n${label} failed (exit ${result.status}). The errors are above this line.`);
    if (hint) console.error(hint);
    process.exit(result.status ?? 1);
  }
}

runNode(
  "TypeScript compile (tsc)",
  tscBin,
  ["-p", "tsconfig.json", "--pretty", "false"],
  "If the errors say \"Cannot find module\" or \"has no exported member\" " +
    "(for example PartyWorld), this checkout is incomplete or mixed " +
    "between versions: some files are newer than the rest. Fix with a " +
    "full update, not hand-copied files:\n" +
    "  git checkout main\n" +
    "  git pull\n" +
    "then rebuild. New files added by a PR are the ones hand-copying misses."
);

mkdirSync(join(web, "dist"), { recursive: true });
try {
  const { buildSync } = await import("esbuild");
  buildSync({
    entryPoints: [join(web, "dist-js/src/main.js")],
    bundle: true,
    minify: true,
    format: "iife",
    outfile: join(web, "dist/rpg.js"),
    logLevel: "info",
  });
} catch (error) {
  console.error(`\nesbuild bundle failed: ${error.message ?? error}`);
  process.exit(1);
}

for (const f of ["index.html", "manifest.webmanifest", "sw.js"])
  cpSync(join(web, f), join(web, "dist", f));
if (existsSync(join(web, "icons"))) {
  mkdirSync(join(web, "dist", "icons"), { recursive: true });
  for (const f of readdirSync(join(web, "icons")).filter((f) => f.endsWith(".png")))
    cpSync(join(web, "icons", f), join(web, "dist", "icons", f));
}
cpSync(join(web, "src/ui/rpg.css"), join(web, "dist/rpg.css"));
if (existsSync(join(web, "assets"))) {
  mkdirSync(join(web, "dist", "assets"), { recursive: true });
  for (const f of readdirSync(join(web, "assets")).filter((f) => f.endsWith(".webp")))
    cpSync(join(web, "assets", f), join(web, "dist", "assets", f));
}
cpSync(join(web, "src/ui/ErikasHandwriting.woff2"), join(web, "dist/ErikasHandwriting.woff2"));
runNode("Build stamp", join(web, "tools/stamp-build.mjs"), []);
