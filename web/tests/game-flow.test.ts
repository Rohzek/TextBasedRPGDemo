import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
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
