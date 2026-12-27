import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
	buildSaveBundle,
	isPressEnterPrompt,
	parseLaunchParams,
	parseSaveBundle,
	sanitizeTitle,
	shareLinkForSeed,
	styleClassName,
} from "../src/ui/TerminalIO.js";
import {
	normalizeSeedInput,
	parseSeed,
	townNameFromSeed,
} from "../src/util/SeedHash.js";

// Pure-logic tests for the web shell: no DOM involved. Style values are
// passed as member names and ANSI strings so the tests hold however
// Style.ts represents the enum.

describe("styleClassName", () => {
	test("maps every Style member name to its CSS class", () => {
		assert.equal(styleClassName("DEFAULT"), "style-default");
		assert.equal(styleClassName("TITLE"), "style-title");
		assert.equal(styleClassName("EXIT"), "style-exit");
		assert.equal(styleClassName("ITEM"), "style-item");
		assert.equal(styleClassName("CURRENCY"), "style-currency");
		assert.equal(styleClassName("ENEMY"), "style-enemy");
		assert.equal(styleClassName("NPC"), "style-npc");
		assert.equal(styleClassName("DAMAGE_TAKEN"), "style-damage-taken");
		assert.equal(styleClassName("DAMAGE_DEALT"), "style-damage-dealt");
		assert.equal(styleClassName("HEALING"), "style-healing");
		assert.equal(styleClassName("XP"), "style-xp");
		assert.equal(styleClassName("COMMAND"), "style-command");
		assert.equal(styleClassName("WARNING"), "style-warning");
		assert.equal(styleClassName("PRICE"), "style-price");
	});

	test("maps ANSI parameter strings from Style.java", () => {
		assert.equal(styleClassName("1;36"), "style-title");
		assert.equal(styleClassName("33"), "style-item");
		assert.equal(styleClassName("1;31"), "style-enemy");
		assert.equal(styleClassName("35"), "style-npc");
		assert.equal(styleClassName("31"), "style-damage-taken");
		assert.equal(styleClassName("32"), "style-damage-dealt");
		assert.equal(styleClassName("95"), "style-xp");
		assert.equal(styleClassName("36"), "style-command");
		assert.equal(styleClassName("1;33"), "style-warning");
	});

	test("color off renders everything as default", () => {
		assert.equal(styleClassName("TITLE", false), "style-default");
		assert.equal(styleClassName("ENEMY", false), "style-default");
		assert.equal(styleClassName("XP", false), "style-default");
	});

	test("unknown or missing styles fall back to default", () => {
		assert.equal(styleClassName("NOPE"), "style-default");
		assert.equal(styleClassName(undefined), "style-default");
		assert.equal(styleClassName(null), "style-default");
	});
});

describe("isPressEnterPrompt", () => {
	test("spots the engine's pause lines", () => {
		assert.equal(isPressEnterPrompt("Press Enter to continue..."), true);
		assert.equal(isPressEnterPrompt("\n\nPress Enter to start..."), true);
		assert.equal(isPressEnterPrompt("press  enter to continue"), true);
	});

	test("ordinary lines are not pauses", () => {
		assert.equal(isPressEnterPrompt("What do you do?"), false);
		// A prompt with a typed alternative is not a pause.
		assert.equal(isPressEnterPrompt(
			"Press enter to keep those, or type 'choose' to pick your own"), false);
		assert.equal(isPressEnterPrompt(""), false);
	});
});

describe("sanitizeTitle", () => {
	test("strips control characters and collapses whitespace", () => {
		assert.equal(sanitizeTitle("RPG\u0007 0.3.0-alpha"), "RPG 0.3.0-alpha");
		assert.equal(sanitizeTitle("  Meadowhelm\n"), "Meadowhelm");
	});
});

describe("parseLaunchParams", () => {
	test("no params means an unseeded normal run", () => {
		assert.deepEqual(parseLaunchParams(""), { seed: null, combatTest: false });
	});

	test("word and numeric seeds pass through as strings", () => {
		assert.equal(parseLaunchParams("?seed=meadowhelm").seed, "meadowhelm");
		assert.equal(parseLaunchParams("?seed=42").seed, "42");
		assert.equal(parseLaunchParams("?seed=-7").seed, "-7");
		assert.equal(parseLaunchParams("?seed=two%20words").seed, "two words");
	});

	test("trailing slash / encoding normalize: ?seed=Velior/ is Velior", () => {
		for (const search of [
			"?seed=Velior/",
			"?seed=Velior///",
			"?seed=Velior%2F",
			"?seed=Velior%252F",
			"?seed=%56elior",
			"?seed=Velior%2f%20",
		]) {
			assert.equal(parseLaunchParams(search).seed, "Velior", search);
		}
		// Same hash and same town name as the clean seed.
		const fromSlash = parseLaunchParams("?seed=Velior/").seed;
		assert.equal(parseSeed(fromSlash ?? ""), parseSeed("Velior"));
		assert.equal(parseSeed("Velior/"), parseSeed("Velior"));
		assert.equal(townNameFromSeed(fromSlash), "Velior");
		assert.equal(townNameFromSeed("Velior/"), "Velior");
		assert.equal(normalizeSeedInput("42/"), "42");
		assert.equal(parseSeed("42/"), 42n);
	});

	test("empty seed is no seed", () => {
		assert.equal(parseLaunchParams("?seed=").seed, null);
		assert.equal(parseLaunchParams("?seed=%20%20").seed, null);
		assert.equal(parseLaunchParams("?seed=/").seed, null);
		assert.equal(parseLaunchParams("?seed=%2F").seed, null);
	});

	test("combat-test flag", () => {
		assert.equal(parseLaunchParams("?combat-test").combatTest, true);
		assert.equal(parseLaunchParams("?combat-test=1").combatTest, true);
		assert.equal(parseLaunchParams("?combat-test=false").combatTest, false);
		assert.equal(parseLaunchParams("?seed=x&combat-test").combatTest, true);
	});
});

describe("shareLinkForSeed", () => {
	test("sets the seed and drops combat-test", () => {
		assert.equal(
			shareLinkForSeed("https://rohzek.com/rpg/?combat-test", "meadowhelm"),
			"https://rohzek.com/rpg/?seed=meadowhelm",
		);
		assert.equal(
			shareLinkForSeed("https://rohzek.com/rpg/?seed=old", "new seed"),
			"https://rohzek.com/rpg/?seed=new+seed",
		);
	});

	test("share link normalizes seed and path", () => {
		assert.equal(
			shareLinkForSeed("https://rohzek.com/rpg/?seed=Velior/", "Velior/"),
			"https://rohzek.com/rpg/?seed=Velior",
		);
		assert.equal(
			shareLinkForSeed("https://rohzek.com/rpg", "Velior%2F"),
			"https://rohzek.com/rpg/?seed=Velior",
		);
		// Round trip: the shared link parses back to the same seed.
		const link = shareLinkForSeed(
			"https://rohzek.com/rpg/", "Ember Fall/");
		assert.equal(
			parseLaunchParams(new URL(link).search).seed, "Ember Fall");
	});
});

describe("save bundles", () => {
	test("round-trips rpg: entries and ignores foreign keys", () => {
		const bundle = buildSaveBundle(
			{
				"rpg:character:Erika": "{\"name\":\"Erika\"}",
				"rpg:town": "{}",
				"other-app:key": "not ours",
			},
			"2026-12-22T00:00:00.000Z",
		);
		assert.deepEqual(parseSaveBundle(bundle), {
			"rpg:character:Erika": "{\"name\":\"Erika\"}",
			"rpg:town": "{}",
		});
	});

	test("rejects non-JSON and foreign bundles", () => {
		assert.throws(() => parseSaveBundle("not json"), /not valid JSON/);
		assert.throws(() => parseSaveBundle("{\"app\":\"other\",\"saves\":{}}"), /not a Coin, Grave & Dungeon save bundle/);
		assert.throws(() => parseSaveBundle("42"), /not a Coin, Grave & Dungeon save bundle/);
	});

	test("rejects non-rpg: keys and non-string values", () => {
		const badKey = JSON.stringify({
			app: "text-based-rpg",
			version: 1,
			saves: { "evil:key": "x" },
		});
		assert.throws(() => parseSaveBundle(badKey), /unexpected key/);
		const badValue = JSON.stringify({
			app: "text-based-rpg",
			version: 1,
			saves: { "rpg:town": { nested: true } },
		});
		assert.throws(() => parseSaveBundle(badValue), /not text/);
	});

	test("rejects an empty bundle", () => {
		const empty = JSON.stringify({ app: "text-based-rpg", version: 1, saves: {} });
		assert.throws(() => parseSaveBundle(empty), /empty/);
	});
});
