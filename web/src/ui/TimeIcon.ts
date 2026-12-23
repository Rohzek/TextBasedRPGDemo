/**
 * Time-of-day overlay icons (ui/TerminalIO.ts setTimeOfDay):
 * one small inline SVG per phase, drawn -- never emoji, never
 * an external asset. Pure string building, no DOM, so tests
 * can pin every phase (tests/time-icon.test.ts).
 *
 * The sun climbs and sinks across the day so the phase reads
 * at a glance at ~26px: dawn is a shallow cap barely peeking
 * over the horizon, morning is almost fully up just above it,
 * noon is a full high sun with rays all round, afternoon is
 * the full sun lower and golden, dusk is a red half-sun
 * sinking through the horizon, and night is a crescent moon
 * with stars. An unknown phase gets a neutral clock face
 * rather than a wrong sun.
 */

/** Phases the engine pushes; anything else is the fallback. */
export const TIME_OF_DAY_PHASES = [
	"dawn",
	"morning",
	"noon",
	"afternoon",
	"dusk",
	"night",
] as const;

export type TimeOfDayPhase = (typeof TIME_OF_DAY_PHASES)[number];

/** Canonical phase for a raw engine string, or "unknown". */
export function normalizeTimePhase(
	phase: string,
): TimeOfDayPhase | "unknown" {
	const key = phase.trim().toLowerCase();
	return (TIME_OF_DAY_PHASES as readonly string[]).includes(key)
		? (key as TimeOfDayPhase)
		: "unknown";
}

/**
 * Inline SVG markup for one phase (case/space-insensitive;
 * unknown phases fall back to a clock). Safe to assign via
 * innerHTML: the only interpolated value is the canonical
 * phase name from the fixed list above, never raw input.
 * Decorative -- the overlay button carries the spoken label,
 * so the art itself is aria-hidden.
 */
export function timeIconSvg(phase: string): string {
	const canonical = normalizeTimePhase(phase);
	return `<svg class="time-icon-svg" data-phase="${canonical}" `
		+ `viewBox="0 0 24 24" aria-hidden="true" focusable="false">`
		+ ICON_BODIES[canonical]
		+ `</svg>`;
}

/** Horizon line shared by the sun-near-the-ground phases. */
function horizon(y: number, color: string): string {
	return `<line x1="2.5" y1="${y}" x2="21.5" y2="${y}" `
		+ `stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`;
}

/** Short sun rays: [x1, y1, x2, y2] segments around a centre. */
function rays(segments: ReadonlyArray<readonly number[]>, color: string): string {
	return segments
		.map(([x1, y1, x2, y2]) =>
			`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" `
			+ `stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`)
		.join("");
}

const ICON_BODIES: Record<TimeOfDayPhase | "unknown", string> = {
	// Barely peeking: a shallow cap of sun (circle centre well
	// below the horizon) with three short rays above it.
	dawn:
		rays([[5.5, 12.5, 4.2, 10.6], [12, 11, 12, 8.6], [18.5, 12.5, 19.8, 10.6]],
			"#ffb86b")
		+ `<path d="M7.7 17 A5 5 0 0 1 16.3 17 Z" fill="#ff9e64"/>`
		+ horizon(17, "#8fa3c4"),
	// Almost fully up: the whole disc, just clear of the horizon.
	morning:
		rays([[7.9, 8.9, 6.3, 7.3], [12, 7.2, 12, 5], [16.1, 8.9, 17.7, 7.3],
			[6.2, 13, 4, 13], [17.8, 13, 20, 13]], "#ffd166")
		+ `<circle cx="12" cy="13" r="4.4" fill="#ffd166"/>`
		+ horizon(19, "#8fa3c4"),
	// Full high sun, rays all round, no horizon.
	noon:
		rays([[12, 6.1, 12, 3.7], [16.2, 7.8, 17.9, 6.1], [17.9, 12, 20.3, 12],
			[16.2, 16.2, 17.9, 17.9], [12, 17.9, 12, 20.3], [7.8, 16.2, 6.1, 17.9],
			[6.1, 12, 3.7, 12], [7.8, 7.8, 6.1, 6.1]], "#ffe74c")
		+ `<circle cx="12" cy="12" r="4.6" fill="#fff3b0"/>`,
	// Full sun again, but lower and golden, sinking toward evening.
	afternoon:
		rays([[7.9, 10.3, 6.3, 8.7], [12, 8.6, 12, 6.4], [16.1, 10.3, 17.7, 8.7],
			[6.2, 14.4, 4, 14.4], [17.8, 14.4, 20, 14.4]], "#ffbf3f")
		+ `<circle cx="12" cy="14.4" r="4.4" fill="#ffbf3f"/>`
		+ horizon(20.6, "#8fa3c4"),
	// Sinking: a red half-sun, the lower half already below ground.
	dusk:
		rays([[7.5, 11.5, 5.9, 9.9], [12, 9.7, 12, 7.4], [16.5, 11.5, 18.1, 9.9]],
			"#ff7a59")
		+ `<path d="M7 16 A5 5 0 0 1 17 16 Z" fill="#ff3860"/>`
		+ horizon(16, "#8fa3c4"),
	// Crescent moon (two arcs, no mask ids to collide) + stars.
	night:
		`<path d="M20.6 13.2 A8.8 8.8 0 1 1 10.8 3.4 `
		+ `A7 7 0 0 0 20.6 13.2 Z" fill="#dbeafe"/>`
		+ `<circle cx="18.2" cy="4.8" r="0.95" fill="#fff3b0"/>`
		+ `<circle cx="20.8" cy="8.6" r="0.7" fill="#dbeafe"/>`,
	// Fallback: a plain clock face -- time-ish, claims no phase.
	unknown:
		`<circle cx="12" cy="12" r="8" fill="none" stroke="#8fa3c4" `
		+ `stroke-width="1.8"/>`
		+ `<path d="M12 7.5 V12 L15.4 14" fill="none" stroke="#d7e3f4" `
		+ `stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
};
