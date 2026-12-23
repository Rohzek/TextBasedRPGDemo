import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
	normalizeTimePhase,
	timeIconSvg,
	TIME_OF_DAY_PHASES,
} from "../src/ui/TimeIcon.js";

// Time-of-day overlay icon (ui/TimeIcon.ts + TerminalIO
// setTimeOfDay): pure SVG building, no DOM. The sun climbs
// and sinks across the six phases so each reads differently
// at badge size; unknown phases get a neutral clock.

describe("timeIconSvg", () => {
	test("all six phases render distinct inline SVGs", () => {
		assert.deepEqual([...TIME_OF_DAY_PHASES], [
			"dawn", "morning", "noon", "afternoon", "dusk", "night",
		]);
		const svgs = TIME_OF_DAY_PHASES.map((phase) => timeIconSvg(phase));
		assert.equal(new Set(svgs).size, 6);
		for (const [index, phase] of TIME_OF_DAY_PHASES.entries()) {
			const svg = svgs[index];
			assert.match(svg, /^<svg class="time-icon-svg" /);
			assert.match(svg, new RegExp(`data-phase="${phase}"`));
			assert.match(svg, /viewBox="0 0 24 24"/);
			assert.match(svg, /aria-hidden="true"/);
			assert.match(svg, /<\/svg>$/);
			// Drawn art only: no emoji / non-ASCII, no assets.
			assert.match(svg, /^[\x00-\x7f]+$/);
			assert.doesNotMatch(svg, /<img|href=|url\(/);
		}
	});

	test("the sun climbs, peaks, lowers, and sinks", () => {
		// Dawn: shallow cap peeking over the horizon line.
		assert.match(timeIconSvg("dawn"), /M7\.7 17 A5 5/);
		assert.match(timeIconSvg("dawn"), /<line[^>]*y1="17"/);
		// Morning: whole disc just clear of the horizon.
		assert.match(timeIconSvg("morning"), /<circle cx="12" cy="13" r="4\.4"/);
		assert.match(timeIconSvg("morning"), /<line[^>]*y1="19"/);
		// Noon: full high sun with rays all round (8), no horizon.
		assert.match(timeIconSvg("noon"), /<circle cx="12" cy="12" r="4\.6"/);
		assert.equal(timeIconSvg("noon").match(/<line/g)?.length, 8);
		// Afternoon: full sun again, lower and golden.
		assert.match(timeIconSvg("afternoon"),
			/<circle cx="12" cy="14\.4" r="4\.4" fill="#ffbf3f"\/>/);
		// Dusk: red half-sun sinking through the horizon.
		assert.match(timeIconSvg("dusk"), /M7 16 A5 5/);
		assert.match(timeIconSvg("dusk"), /fill="#ff3860"/);
		// Night: crescent moon plus stars, no sun disc.
		assert.match(timeIconSvg("night"), /fill="#dbeafe"/);
		assert.ok((timeIconSvg("night").match(/<circle/g)?.length ?? 0) >= 2);
		assert.doesNotMatch(timeIconSvg("night"), /r="4\./);
	});

	test("phase names are case/space-insensitive", () => {
		assert.equal(timeIconSvg(" Dusk "), timeIconSvg("dusk"));
		assert.equal(normalizeTimePhase("NIGHT"), "night");
	});

	test("unknown phases fall back to a neutral clock", () => {
		const fallback = timeIconSvg("unknown");
		assert.match(fallback, /data-phase="unknown"/);
		assert.equal(timeIconSvg(""), fallback);
		assert.equal(timeIconSvg("teatime"), fallback);
		assert.equal(normalizeTimePhase("teatime"), "unknown");
		// Raw input is never interpolated into the markup.
		assert.equal(timeIconSvg('"><script>alert(1)</script>'), fallback);
		assert.doesNotMatch(fallback, /script/);
	});
});

describe("time icon overlay wiring", () => {
	// Compiled tests live in dist-js/tests/, sources in web/.
	const webRoot = new URL("../../", import.meta.url);
	const css = readFileSync(new URL("src/ui/rpg.css", webRoot), "utf8");

	test("GameIO seam and TerminalIO implementation exist", () => {
		const gameIo = readFileSync(
			new URL("src/util/GameIO.ts", webRoot), "utf8");
		assert.match(gameIo,
			/setTimeOfDay\?\(info: \{ phase: string; label: string \} \| null\): void;/);
		const terminalIo = readFileSync(
			new URL("src/ui/TerminalIO.ts", webRoot), "utf8");
		assert.match(terminalIo,
			/setTimeOfDay\(info: \{ phase: string; label: string \} \| null\): void/);
		// Mounted in #stage (outside #terminal, so clearScreen
		// cannot remove it), reusing any existing #time-icon.
		assert.match(terminalIo, /getElementById\("stage"\)/);
		assert.match(terminalIo, /getElementById\("time-icon"\)/);
		assert.match(terminalIo, /stage\.appendChild\(icon\)/);
	});

	test("CSS parks it as a top-right overlay in the terminal cell", () => {
		const block = css.match(/#time-icon \{([^}]*)\}/)?.[1] ?? "";
		assert.match(block, /grid-area: terminal;/);
		assert.match(block, /justify-self: end;/);
		assert.match(block, /align-self: start;/);
		assert.match(block, /z-index: 5;/);
		assert.match(block, /margin: 8px;/);
		assert.match(block, /pointer-events: auto;/);
		assert.match(block, /height: 34px;/);
		assert.match(block, /background: rgba\(5, 7, 15, 0\.62\);/);
		// display:inline-flex would otherwise override [hidden].
		assert.match(css, /#time-icon\[hidden\] \{\s+display: none;/);
		assert.match(css, /\.time-icon-label\[hidden\] \{\s+display: none;/);
		// Smaller on phones.
		assert.match(css,
			/@media \(max-width: 48rem\) \{\s+#time-icon \{\s+margin: 6px;\s+min-width: 32px;\s+height: 32px;/);
	});
});
