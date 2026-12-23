import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Settings } from "../src/util/Settings.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import type { ClickableItem, MapState } from "../src/util/GameIO.js";

/**
 * Feedback update (web): staircase wording, typed talk, inn room
 * tile, map emission, button re-setting (bank especially), and
 * clickable item lists. The "talk only refreshes" bug was UI-side
 * (early tap queued into the Press-Enter pause); engine side every
 * screen re-sets actions each loop and pauses discard queued input.
 */
class FakeIO
{
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	public clickablesSeen: { title: string; items: ClickableItem[] | null }[] = [];
	public mapsSeen: (MapState | null)[] = [];
	public discards = 0;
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

	public setClickableItems(title: string, items: ClickableItem[] | null): void
	{
		this.clickablesSeen.push({ title, items });
	}

	public setMap(state: MapState | null): void
	{
		this.mapsSeen.push(state);
	}

	public discardQueuedInput(): void
	{
		this.discards++;
	}

	public transcript(): string
	{
		return this.lines.join("\n");
	}
}

const CREATE = ["new", "female", "Feed", "Human", "30", "Common",
	"Cleric", "4", "", "", "", "yes"];
const TO_INN = ["north", "north", "east", "north"];

async function run(inputs: string[]): Promise<FakeIO>
{
	Storage.current = new MemorySaveStorage();
	Settings.showMap = true;
	const io = new FakeIO(inputs);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	return io;
}

test("staircase wording at the gate", async () =>
{
	const io = await run([...CREATE, "examine staircase", "save and quit", "quit"]);
	assert.match(io.transcript(), /a staircase going down/);
	assert.doesNotMatch(io.transcript(), /a stair going/);
});

test("typed talk variants: named, in bank menu, elsewhere", async () =>
{
	const io = await run([...CREATE,
		"east", "talk to Elior", "goodbye", "bank",
		"speak with Elior", "goodbye", "leave",
		"talk Rose", "save and quit", "quit"]);
	assert.match(io.transcript(), /Elior/);
	assert.match(io.transcript(), /Rose's shop is on South Street/);
});

test("bank buttons re-set after every bank action", async () =>
{
	const io = await run([...CREATE,
		"east", "bank", "open account", "deposit all", "withdraw all",
		"convert all", "talk", "goodbye", "bogus", "leave", "save and quit", "quit"]);
	const bankSets = io.actionsSeen.filter(a => a.includes("convert all")
		&& a.includes("leave"));
	assert.ok(bankSets.length >= 6,
		"bank actions re-set each loop, saw " + bankSets.length);
	assert.ok(bankSets.some(a => a.includes("open account")));
	assert.ok(bankSets.some(a => a.includes("deposit all")
		&& a.includes("withdraw all")));
	// Clickables cleared in the bank.
	assert.ok(io.clickablesSeen.some(c => c.items === null));
});

test("inn room: door prompt, storage clickables, back", async () =>
{
	const io = await run([...CREATE, ...TO_INN,
		"enter room", "no", "enter room", "yes",
		"unequip dagger", "store dagger", "retrieve dagger",
		"talk", "steal", "back", "enter room", "leave",
		"save and quit", "quit"]);
	const text = io.transcript();
	assert.match(text, /Your Room at the Inn/);
	assert.match(text, /Stored in the chest:/);
	assert.match(text, /In your pack:/);
	assert.match(text, /Stored the Dagger/);
	assert.match(text, /Retrieved the Dagger/);
	assert.match(text, /No one is up here but you/);
	const roomLists = io.clickablesSeen.filter(c =>
		c.title.includes("Your room") && c.items !== null);
	assert.ok(roomLists.length > 0, "room clickable list emitted");
	assert.ok(roomLists.some(c => c.items!.some(i =>
		i.command === "store dagger" || i.command === "retrieve dagger")));
});

test("map emitted in town, discovered only; map off emits null", async () =>
{
	const io = await run([...CREATE, "map off", "north", "map on", "north",
		"save and quit", "quit"]);
	const townMaps = io.mapsSeen.filter(m => m !== null && m.kind === "town");
	assert.ok(townMaps.length > 0);
	for (const map of townMaps)
	{
		assert.ok(!map!.cells.some(c => c.label === "Graveyard"),
			"undiscovered landmark leaked");
		assert.ok(map!.cells.some(c => c.current));
	}
	assert.ok(io.mapsSeen.some(m => m === null), "null when off/outside");
});

test("Rose/Ali/Mousey clickable lists with disabled states", async () =>
{
	// Rose: gate -> north -> west (rose shop tile) ; Ali: north, north,
	// west, west; Mousey: square east, east (church).
	const io = await run([...CREATE,
		"north", "west", "shop", "leave",
		"east", "north", "west", "west", "spells", "leave",
		"east", "east", "east", "east", "church", "leave",
		"save and quit", "quit"]);
	const titles = io.clickablesSeen.map(c => c.title);
	assert.ok(titles.some(t => t.includes("Rose's shop")), titles.join("|"));
	assert.ok(titles.some(t => t.includes("Ali's scrolls")), titles.join("|"));
	assert.ok(titles.some(t => t.includes("Mousey's healing")), titles.join("|"));
	const rose = io.clickablesSeen.find(c => c.title.includes("Rose's shop"))!;
	assert.ok(rose.items!.some(i => i.command.startsWith("buy ")));
	const ali = io.clickablesSeen.find(c => c.title.includes("Ali's scrolls"))!;
	assert.ok(ali.items!.every(i => i.command.startsWith("learn ")));
	assert.ok(ali.items!.some(i => i.disabled && i.disabledReason),
		"some spell disabled with reason (known/class/level/price)");
});
