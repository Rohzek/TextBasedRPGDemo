import assert from "node:assert";
import test from "node:test";

import { Descriptions } from "../src/game/Descriptions.js";
import type { DungeonDescriptionState, TownDescriptionState }
	from "../src/game/Descriptions.js";
import { RPGGame } from "../src/RPGGame.js";
import { Settings } from "../src/util/Settings.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import type { ContextChoice } from "../src/util/GameIO.js";

/**
 * Richer descriptions + web presentation: pinned parity strings
 * with the Java mirror, state consistency, no stats header /
 * action-options lists in web chat (buttons still sent), exits
 * only when the map is hidden, and context choices for popups.
 */

function town(tileId: string, npcName: string | null, npcAlive: boolean,
	lampHere: boolean, lampMood: number, lootState: string,
	feature: string | null): TownDescriptionState {
	return { townName: "Meadowhelm", tileId, npcName, npcAlive, lampHere,
		lampMood, lootState, feature };
}

function room(kind: string, over: Partial<DungeonDescriptionState> = {}):
		DungeonDescriptionState {
	return {
		keyText: "A narrow chamber of damp brick. Torchlight gutters.|Dust hangs.",
		floor: 1, roomId: 3, kind, feature: null, featureResolved: false,
		enemyAlive: false, boss: false, bossDefeated: false, mimic: false,
		npcKind: null, npcPresent: false, lootPresent: false, searched: false,
		...over,
	};
}

test("pinned parity strings (Java mirror)", () => {
	const gate = town("gate", null, false, false, 0, "none", "notice board");
	assert.equal(Descriptions.townConcise(gate),
		"Birdsong and boot-leather keep time here, neither hurrying the other.");
	assert.equal(Descriptions.townLook(gate),
		"The gateposts are carved with tally marks, one for every delver "
		+ "who came back up; the unmarked space is the point. The buildings "
		+ "lean in like neighbors sharing a secret they have kept for years. "
		+ "The notice board draws the eye the way it draws everyone's, eventually.");
	const altar = room("FEATURE", { feature: "altar" });
	assert.equal(Descriptions.dungeonConcise(altar),
		"Damp stone, rotted leather, and something faintly floral argue "
		+ "in the still air.");
	assert.match(Descriptions.dungeonLook(altar), /Candle stubs ring the altar/);
	assert.equal(Descriptions.examineDetail("Meadowhelm|gate", "notice board", "Notices."),
		" Pin holes outnumber the notices a hundred to one; "
		+ "the board remembers every errand.");
});

test("stable, varied, concise tier stays short", () => {
	const tiles = ["gate", "bank", "south-street", "shop", "well", "alley",
		"square", "market", "graveyard", "north-street", "inn", "spell-shop",
		"church", "inn-room"];
	const concise = new Set<string>();
	const look = new Set<string>();
	for (const tile of tiles) {
		const state = town(tile, null, false, false, 0, "none", null);
		assert.equal(Descriptions.townConcise(state), Descriptions.townConcise(state));
		assert.ok(Descriptions.townConcise(state).length < 160, tile);
		assert.ok(Descriptions.townLook(state).length
			> Descriptions.townConcise(state).length, tile);
		concise.add(Descriptions.townConcise(state));
		look.add(Descriptions.townLook(state));
	}
	assert.ok(concise.size >= 6, "seeded variety: " + concise.size);
	assert.equal(look.size, 14);
	for (const kind of ["START", "BOSS", "COMBAT", "EMPTY", "LOOT", "HIDDEN",
			"FEATURE", "NPC"]) {
		assert.ok(Descriptions.dungeonConcise(room(kind)).length < 160, kind);
	}
});

test("state consistency: dead NPC, Lamp mood, loot, boss dead", () => {
	const dead = Descriptions.townLook(town("shop", "Rose", false, false, 0, "empty", null));
	assert.match(dead, /will not be coming back/);
	assert.match(dead, /picked clean/);
	assert.doesNotMatch(dead, /counts stock/);
	assert.match(Descriptions.townLook(town("square", null, false, true, 1, "none", null)), /snores/);
	assert.match(Descriptions.townLook(town("square", null, false, true, 2, "none", null)), /Prudence/);
	const bossDead = room("BOSS", { boss: true, bossDefeated: true });
	assert.match(Descriptions.dungeonEntryOverride(bossDead) ?? "", /stands empty/);
	assert.equal(Descriptions.dungeonEntryOverride(
		room("BOSS", { boss: true, enemyAlive: true })), null);
	assert.match(Descriptions.dungeonLook(bossDead), /did not expect you/);
	assert.match(Descriptions.dungeonConcise(
		room("FEATURE", { feature: "chest", featureResolved: true })), /stands open/);
	assert.match(Descriptions.dungeonLook(room("LOOT", { searched: true })), /picked over/);
	assert.match(Descriptions.dungeonLook(
		room("NPC", { npcKind: "wounded", npcPresent: true })), /breathing is shallow/);
	assert.equal(Descriptions.examineDetail("k", "Rose",
		"Rose the Merchant -- level 5 Half-Elf Rogue"), "");
	assert.notEqual(Descriptions.examineDetail("k", "walls", "Old stone."), "");
});

class FakeIO {
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	public contextSeen: (ContextChoice[] | null)[] = [];
	private inputs: string[];
	public constructor(inputs: string[]) { this.inputs = [...inputs]; }
	public async print(message: string): Promise<void> { this.lines.push(message); }
	public async readLine(): Promise<string | null> {
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}
	public clearScreen(): void { }
	public setTitle(_title: string): void { }
	public interactive(): boolean { return false; }
	public setActions(actions: string[]): void { this.actionsSeen.push([...actions]); }
	public setContextChoices(choices: ContextChoice[] | null): void {
		this.contextSeen.push(choices);
	}
	public transcript(): string { return this.lines.join("\n"); }
}

const CREATE = ["new", "female", "Desc", "Human", "30", "Common",
	"Cleric", "4", "", "", "", "yes"];

async function run(inputs: string[], showMap: boolean): Promise<FakeIO> {
	Storage.current = new MemorySaveStorage();
	Settings.showMap = showMap;
	const io = new FakeIO(inputs);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	return io;
}

test("web chat: no stats header, no action lists, exits gated by map", async () => {
	const io = await run([...CREATE, "look around", "east", "bank", "leave",
		"save and quit", "quit"], true);
	const text = io.transcript();
	// No character name/stats header line on town pages.
	assert.doesNotMatch(text, /Desc -- HP \d+\/\d+, AC/);
	// No bracketed action-options lists (title, town, bank).
	assert.doesNotMatch(text, /\[new \/ load/);
	assert.doesNotMatch(text, /\[walk <direction>/);
	assert.doesNotMatch(text, /\[open account \//);
	// Map shown: no Exits line in chat.
	assert.doesNotMatch(text, /^Exits:/m);
	// Buttons still received the lists.
	assert.ok(io.actionsSeen.some(a => a.includes("enter dungeon")));
	assert.ok(io.actionsSeen.some(a => a.includes("open account")));
	// Context choices: town examinables + bank NPC.
	const contexts = io.contextSeen.filter(c => c !== null) as ContextChoice[][];
	assert.ok(contexts.some(c => c.some(x => x.kind === "examinable"
		&& x.command.startsWith("examine "))), "town examinables");
	assert.ok(contexts.some(c => c.some(x => x.kind === "npc"
		&& x.label.includes("Elior"))), "bank npc context");
	// Look-around tier is richer than the concise entry.
	assert.match(text, /WELCOME TO/);
});

test("web chat: exits print when the map is hidden; help still lists", async () => {
	const io = await run([...CREATE, "help", "save and quit", "quit"], false);
	const text = io.transcript();
	assert.match(text, /^Exits: /m);
	assert.match(text, /Walk with walk\/go/);
});

test("service context: shop items and keeper", async () => {
	const io = await run([...CREATE, "north", "west", "shop", "leave",
		"save and quit", "quit"], true);
	const contexts = io.contextSeen.filter(c => c !== null) as ContextChoice[][];
	assert.ok(contexts.some(c => c.some(x => x.kind === "npc"
		&& x.label.includes("Rose"))
		&& c.some(x => x.kind === "item" && x.command.startsWith("buy "))),
		"shop context with Rose + buyable items");
	assert.doesNotMatch(io.transcript(), /\[buy <name or number>/);
});
