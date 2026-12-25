// Cache-busting build stamp. index.html and rpg.css ship with a
// __BUILD__ placeholder in their asset URLs (rpg.js?v=__BUILD__,
// rpg.css?v=__BUILD__, ErikasHandwriting.woff2?v=__BUILD__); this
// replaces it in dist/ with a short hash of the bundle contents.
// Browsers cache rpg.js/rpg.css aggressively while revalidating
// index.html, so without the stamp a deploy can pair a fresh page
// with a stale script (new buttons present but unwired). A changed
// bundle now always means a changed URL.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const hash = createHash("sha256");
for (const file of ["dist/rpg.js", "dist/rpg.css", "dist/ErikasHandwriting.woff2", "dist/webllm-part-0.txt"])
{
	hash.update(readFileSync(new URL(`../${file}`, import.meta.url)));
}
const stamp = hash.digest("hex").slice(0, 12);
for (const file of ["dist/index.html", "dist/rpg.css", "dist/rpg.js"])
{
	const path = new URL(`../${file}`, import.meta.url);
	const text = readFileSync(path, "utf8");
	if (!text.includes("__BUILD__"))
	{
		throw new Error(`${file}: no __BUILD__ placeholder to stamp`);
	}
	writeFileSync(path, text.replaceAll("__BUILD__", stamp));
}
console.log(`build stamp: ${stamp}`);
