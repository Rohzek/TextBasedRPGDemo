/**
 * Semantic text styles. Game code says what a line *means* (danger,
 * loot, healing...); the front end decides how that looks. The web
 * front end maps these to CSS classes (`style-title`, `style-exit`,
 * ...); the downloadable app maps them to the ANSI codes in
 * {@link StyleAnsi} on VT-capable terminals only. Meaning is never
 * carried by color alone -- the text says it too, color just makes
 * it scannable.
 *
 * Port of the Java `Style` enum: a string enum, so `Style.TITLE`
 * is `"TITLE"` (and serializes/compares as such). The Java enum's
 * `ansi` field lives in {@link StyleAnsi} here.
 */
export const Style = {
	/** Body text; the terminal default. */
	DEFAULT: "DEFAULT",
	/** Scene/room titles: bold cyan. */
	TITLE: "TITLE",
	/** Exits and directions: bold green. */
	EXIT: "EXIT",
	/** Items and loot: yellow. */
	ITEM: "ITEM",
	/** Money: bright yellow (gold). */
	CURRENCY: "CURRENCY",
	/** Enemies and danger: bold red. */
	ENEMY: "ENEMY",
	/** NPCs: magenta. */
	NPC: "NPC",
	/** Damage you take: red. */
	DAMAGE_TAKEN: "DAMAGE_TAKEN",
	/** Damage you deal: green. */
	DAMAGE_DEALT: "DAMAGE_DEALT",
	/** Healing: bold green. */
	HEALING: "HEALING",
	/** XP and level-ups: bright magenta. */
	XP: "XP",
	/** Commands and action lists: cyan. */
	COMMAND: "COMMAND",
	/** Warnings and errors: bold yellow. */
	WARNING: "WARNING",
	/** Merchant prices: gold. */
	PRICE: "PRICE",
} as const;

export type Style = (typeof Style)[keyof typeof Style];

/** ANSI SGR parameter strings from the Java enum, e.g. "1;31" for bold red. */
export const StyleAnsi: Record<Style, string> = {
	DEFAULT: "",
	TITLE: "1;36",
	EXIT: "1;32",
	ITEM: "33",
	CURRENCY: "93",
	ENEMY: "1;31",
	NPC: "35",
	DAMAGE_TAKEN: "31",
	DAMAGE_DEALT: "32",
	HEALING: "1;32",
	XP: "95",
	COMMAND: "36",
	WARNING: "1;33",
	PRICE: "93",
};
