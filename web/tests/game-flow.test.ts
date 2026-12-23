import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { Races } from "../src/game/character/race/Races.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

/** Scripted fake IO: queued inputs, captured output/actions. Non-interactive (no pauses). */
class FakeIO
{
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	private inputs: string[];

	public constructor(inputs: string[])
	{
		this.inputs = [...inputs];
	}

	public async print(message: string): Promise<void>
	{
		this.lines.push(message);
	}

	public async readLine(): Promise<string | null>
	{
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}

	public clearScreen(): void
	{
	}

	public setTitle(_title: string): void
	{
	}

	public interactive(): boolean
	{
		return false;
	}

	public setActions(actions: string[]): void
	{
		this.actionsSeen.push([...actions]);
	}

	public transcript(): string
	{
		return this.lines.join("\n");
	}
}

test("create character (seeded, classic) -> town -> save and quit -> farewell", async () =>
{
	Storage.current = new MemorySaveStorage();
	const io = new FakeIO([
		"new",
		"female",	// gender
		"Testa",	// name
		"dwarf",	// race (no language/bonus prompts)
		"",		// age: random
		"fighter",	// class (non-caster: no spell picks)
		"4",		// classic random stats
		"",		// god: random
		"",		// alignment: random
		"yes",		// accept summary
		"save and quit", // town -> title
		"quit",
	]);
	RPGGame.setIO(io);
	assert.equal(await RPGGame.main({ seed: "42" }), true,
		"quit at title: web navigates home");

	const text = io.transcript();
	assert.match(text, /Hello, and welcome to RPG/);
	assert.match(text, /=== Text Based RPG /);
	assert.match(text, /Character Information:/);
	assert.match(text, /Testa/);
	assert.match(text, /Thanks for playing!/);
	assert.deepEqual(Storage.current.characterNames(), ["Testa"]);
	assert.ok(io.actionsSeen.some(actions => actions.join("/") === "new/load/manage saves/settings/quit"),
		"title menu buttons were offered");
});

test("manage saves lists characters, runs, town, and registry", async () =>
{
	Storage.current = new MemorySaveStorage();
	Storage.current.writeCharacter("Testa", "{}");
	const io = new FakeIO(["manage saves", "back", "quit"]);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "manage-saves" });

	const text = io.transcript();
	assert.match(text, /=== Manage saves ===/);
	assert.match(text, /Characters: Testa/);
	assert.match(text, /Dungeon runs in progress: none/);
	assert.match(text, /Persistent town:/);
	assert.match(text, /NPC registry/);
	assert.match(text, /Thanks for playing!/);
});

test("manage saves: clear npc registry clears sheets, not dungeon runs", async () =>
{
	Storage.current = new MemorySaveStorage();
	for (let i = 0; i < 8; i++)
	{
		Storage.current.writeNpc("npc-" + i, "{}");
	}
	const io = new FakeIO([
		"manage saves",
		"clear npc registry", // button command: must not route to clear dungeon
		"clear npc registry", // typed confirmation
		"back",
		"quit",
	]);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "clear-registry" });

	const text = io.transcript();
	assert.match(text, /NPC registry \(npcs\/ sheets\): 8 NPC\(s\)/);
	assert.doesNotMatch(text, /No dungeon runs in progress to clear/);
	assert.match(text, /Cleared 8 NPC sheet\(s\)\./);
	assert.match(text, /NPC registry \(npcs\/ sheets\): 0 NPC\(s\)/,
		"count refreshes to 0 after clearing");
	assert.equal(Storage.current.npcRegistryCount(), 0);
});

test("manage saves: other buttons still route to their own menus", async () =>
{
	Storage.current = new MemorySaveStorage();
	Storage.current.writeNpc("town-rose", "{}");
	const io = new FakeIO([
		"manage saves",
		"clear dungeon", // no runs: dungeon menu's own message
		"reset town", // no town yet: reset menu's own message
		"delete character", // no characters: delete menu's own message
		"clear npc registry",
		"cancel", // confirmation can be cancelled, nothing cleared
		"back",
		"quit",
	]);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "manage-routing" });

	const text = io.transcript();
	assert.match(text, /No dungeon runs in progress to clear\./);
	assert.match(text, /No town save yet -- nothing to reset\./);
	assert.match(text, /No characters to delete\./);
	assert.match(text, /Cancelled\. Everyone remembers everything/);
	assert.equal(Storage.current.npcRegistryCount(), 1,
		"cancelled registry clear keeps sheets");
});

test("empty seed is a friendly error, not a crash", async () =>
{
	Storage.current = new MemorySaveStorage();
	const io = new FakeIO([]);
	RPGGame.setIO(io);
	assert.equal(await RPGGame.main({ seed: "   " }), false,
		"empty seed: game never started, web stays put");
	assert.match(io.transcript(), /seed is empty/);
});

// Half-Elf creation: +2 Charisma fixed, two chosen +1s to other
// scores. Fighter + standard array + auto places
// STR 15 DEX 13 CON 14 INT 10 WIS 12 CHA 8 before racial bonuses.
async function runHalfElfCreation(
	name: string,
	bonusInputs: string[],
): Promise<{ io: FakeIO; core: Record<string, number> }>
{
	Storage.current = new MemorySaveStorage();
	const io = new FakeIO([
		"new",
		"female",
		name,
		"half-elf",
		"",			// age: random
		"dwarvish",	// language choice
		...bonusInputs,
		"fighter",
		"2",		// standard array
		"auto",
		"",			// god: random
		"",			// alignment: random
		"yes",
		"save and quit",
		"quit",
	]);
	RPGGame.setIO(io);
	assert.equal(await RPGGame.main({ seed: "half-elf-creation" }), true);
	const saved = JSON.parse(
		Storage.current.readCharacter(name) ?? "{}") as {
			stats: { core: Record<string, number> };
		};
	return { io, core: saved.stats.core };
}

test("half-elf buttons toggle two +1s with count, then confirm", async () =>
{
	const { io, core } = await runHalfElfCreation("Buttons", [
		"confirm (0/2)",	// too early: reprompt, stays in choice
		"dexterity",		// select 1/2 (must NOT move to class)
		"✓ dexterity",		// tap again: unselect
		"dexterity",		// select again
		"charisma",			// not allowed: already +2
		"wisdom",			// select 2/2
		"strength",			// third: reprompt
		"confirm (2/2)",
	]);
	const text = io.transcript();
	assert.match(text, /\+2 Charisma and a \+1 to two other/);
	assert.match(text, /Selected \(1\/2\): Dexterity/);
	assert.match(text, /Selected \(2\/2\): Dexterity, Wisdom/);
	assert.match(text, /Charisma already gets \+2/);
	assert.match(text, /Already two selected/);
	// Buttons: five choices (no Charisma), count, random; the
	// selected score is marked and confirm shows the count.
	assert.ok(io.actionsSeen.some((actions) =>
		actions.join("/") ===
			"strength/dexterity/constitution/intelligence/wisdom/confirm (0/2)/random"));
	assert.ok(io.actionsSeen.some((actions) =>
		actions.includes("✓ dexterity")
		&& actions.includes("confirm (1/2)")));
	assert.ok(io.actionsSeen.some((actions) =>
		actions.includes("✓ wisdom")
		&& actions.includes("confirm (2/2)")));
	assert.ok(!io.actionsSeen.some((actions) =>
		actions.includes("charisma")
		&& actions.includes("confirm (0/2)")),
		"charisma is never a +1 button");
	// DEX 13+1, WIS 12+1, CHA 8+2; the rest untouched.
	assert.equal(core.dexterity, 14);
	assert.equal(core.wisdom, 13);
	assert.equal(core.charisma, 10);
	assert.equal(core.strength, 15);
	assert.equal(core.constitution, 14);
	assert.equal(core.intelligence, 10);
});

test("half-elf typed pair works; charisma/duplicate reprompt", async () =>
{
	const { io, core } = await runHalfElfCreation("Typed", [
		"charisma dexterity",	// charisma not allowed
		"dexterity dexterity",	// must be distinct
		"dex wis",				// typed pair, short forms
	]);
	const text = io.transcript();
	assert.match(text, /Charisma already gets \+2/);
	assert.match(text, /two different ability scores/);
	assert.equal(core.dexterity, 14);
	assert.equal(core.wisdom, 13);
	assert.equal(core.charisma, 10);
});

test("half-elf blank/random picks two distinct non-charisma +1s", async () =>
{
	const { core } = await runHalfElfCreation("Randi", ["random"]);
	const base: Record<string, number> = {
		strength: 15, dexterity: 13, constitution: 14,
		intelligence: 10, wisdom: 12,
	};
	const raised = Object.keys(base)
		.filter((stat) => core[stat] === base[stat] + 1);
	assert.equal(raised.length, 2,
		`exactly two +1s, got ${raised.join(", ")}`);
	for (const stat of Object.keys(base))
	{
		assert.ok(core[stat] === base[stat] || core[stat] === base[stat] + 1,
			`${stat} raised by at most 1`);
	}
	assert.equal(core.charisma, 10, "charisma gets the fixed +2");
});

test("racial ability bonuses audit (5e base races, no subraces)", () =>
{
	// STR DEX CON INT WIS CHA deltas from a flat 10 base.
	// Half-Elf's two chosen +1s are creation-only, on top of
	// the fixed +2 Charisma checked here.
	const expected: Record<string, number[]> = {
		"Dragonborn": [2, 0, 0, 0, 0, 1],
		"Dwarf": [0, 0, 2, 0, 0, 0],
		"Elf": [0, 2, 0, 0, 0, 0],
		"Gnome": [0, 0, 0, 2, 0, 0],
		"Half-Elf": [0, 0, 0, 0, 0, 2],
		"Halfling": [0, 2, 0, 0, 0, 0],
		"Half-Orc": [2, 0, 1, 0, 0, 0],
		"Human": [1, 1, 1, 1, 1, 1],
		"Tiefling": [0, 0, 0, 1, 0, 2],
	};
	for (const race of Races.RACES)
	{
		const character = new Character();
		const core = character.stats.core;
		core.strength = core.dexterity = core.constitution = 10;
		core.intelligence = core.wisdom = core.charisma = 10;
		character.AddRacialStats(race);
		assert.deepEqual(
			[core.strength, core.dexterity, core.constitution,
				core.intelligence, core.wisdom, core.charisma]
				.map((value) => value - 10),
			expected[race.name],
			race.name);
	}
	// A repeated choice never stacks into +2.
	const character = new Character();
	character.stats.core.dexterity = 10;
	character.AddBonusStats("dexterity dexterity");
	assert.equal(character.stats.core.dexterity, 11);
});
