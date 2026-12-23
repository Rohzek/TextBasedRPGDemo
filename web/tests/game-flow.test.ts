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

test("empty seed is a friendly error, not a crash", async () =>
{
	Storage.current = new MemorySaveStorage();
	const io = new FakeIO([]);
	RPGGame.setIO(io);
	assert.equal(await RPGGame.main({ seed: "   " }), false,
		"empty seed: game never started, web stays put");
	assert.match(io.transcript(), /seed is empty/);
});
