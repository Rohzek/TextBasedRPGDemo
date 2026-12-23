import assert from "node:assert";
import test from "node:test";

import { Descriptions } from "../src/game/Descriptions.js";
import type { DungeonDescriptionState, TownDescriptionState }
	from "../src/game/Descriptions.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Room } from "../src/game/dungeon/Room.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Character } from "../src/game/character/Character.js";
import { DynamicText } from "../src/util/DynamicText.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { RPGGame } from "../src/RPGGame.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { Settings } from "../src/util/Settings.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import type { ContextChoice } from "../src/util/GameIO.js";

/**
 * Richer descriptions + web presentation: concise tier 2-4
 * sentences, look-around rich multi-sentence, seeded stable
 * variety, state consistency (NPC alive/dead, Lamp mood, quest
 * cat, loot, searched, boss dead), dark rooms terse until lit,
 * dynamic speed preserved, no stats header / action-options
 * lists in web chat (buttons still sent), exits only when the
 * map is hidden, and context choices for popups.
 */

function town(tileId: string, npcName: string | null, npcAlive: boolean,
	lampHere: boolean, lampMood: number, lootState: string,
	feature: string | null,
	over: Partial<TownDescriptionState> = {}): TownDescriptionState {
	return { townName: "Meadowhelm", tileId, npcName, npcAlive, lampHere,
		lampMood, lootState, feature, ...over };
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

function sentences(text: string): number {
	return (text.match(/[.!?](\s|$)/g) ?? []).length;
}

test("determinism: same place, same text; different places differ", () => {
	const gate = town("gate", null, false, false, 0, "none", "notice board");
	assert.equal(Descriptions.townConcise(gate), Descriptions.townConcise(gate));
	assert.equal(Descriptions.townLook(gate), Descriptions.townLook(gate));
	assert.notEqual(Descriptions.townConcise(gate),
		Descriptions.townConcise({ ...gate, townName: "Otherhelm" }));
	const altar = room("FEATURE", { feature: "altar" });
	assert.equal(Descriptions.dungeonConcise(altar),
		Descriptions.dungeonConcise(altar));
	assert.equal(Descriptions.dungeonLook(altar), Descriptions.dungeonLook(altar));
	assert.notEqual(Descriptions.dungeonLook(altar),
		Descriptions.dungeonLook({ ...altar, roomId: 4 }));
	assert.match(Descriptions.dungeonLook(altar), /altar|offering bowl|candle/i);
	assert.equal(Descriptions.examineDetail("Meadowhelm|gate", "notice board", "Notices."),
		" Pin holes outnumber the notices a hundred to one; "
		+ "the board remembers every errand.");
});

test("tiers: concise 2-4 sentences, look rich and longer, no echo", () => {
	const tiles = ["gate", "bank", "south-street", "shop", "well", "alley",
		"square", "market", "graveyard", "north-street", "inn", "spell-shop",
		"church", "inn-room"];
	const concise = new Set<string>();
	const look = new Set<string>();
	for (const tile of tiles) {
		const state = town(tile, null, false, false, 0, "none", null);
		const c = Descriptions.townConcise(state);
		const l = Descriptions.townLook(state);
		assert.ok(sentences(c) >= 2 && sentences(c) <= 4, tile + " concise " + c);
		assert.ok(sentences(l) >= 5, tile + " look " + l);
		assert.ok(l.length > c.length, tile);
		for (const sentence of c.split(". ")) {
			assert.ok(!l.includes(sentence.replace(/\.$/, "")),
				tile + " look echoes concise: " + sentence);
		}
		concise.add(c);
		look.add(l);
	}
	assert.ok(concise.size >= 12, "seeded variety: " + concise.size);
	assert.equal(look.size, 14);
	for (const kind of ["START", "BOSS", "COMBAT", "EMPTY", "LOOT", "HIDDEN",
			"FEATURE", "NPC"]) {
		const state = room(kind, { feature: kind === "FEATURE" ? "altar" : null });
		const c = Descriptions.dungeonConcise(state);
		const l = Descriptions.dungeonLook(state);
		assert.ok(sentences(c) >= 2 && sentences(c) <= 4, kind + " concise " + c);
		assert.ok(sentences(l) >= 5, kind + " look " + l);
		assert.ok(l.length > c.length, kind);
	}
	// Every feature reads specifically, resolved or not.
	for (const feature of ["cracked wall", "rubble pile", "statue", "fountain",
			"altar", "shelves", "bones", "chest"]) {
		const open = Descriptions.dungeonLook(room("FEATURE", { feature }));
		const done = Descriptions.dungeonLook(room("FEATURE",
			{ feature, featureResolved: true }));
		assert.notEqual(open, done, feature);
	}
});

test("state consistency: dead NPC, Lamp mood, loot, boss dead, cat", () => {
	const dead = Descriptions.townLook(town("shop", "Rose", false, false, 0, "empty", null));
	assert.match(dead, /will not be coming back/);
	assert.match(dead, /picked clean/);
	assert.doesNotMatch(dead, /counts stock|re-pricing/);
	assert.match(Descriptions.townConcise(
		town("shop", "Rose", true, false, 0, "present", null)), /Rose/);
	assert.match(Descriptions.townLook(town("square", null, false, true, 1, "none", null)), /snores|hat over his face|tide/);
	assert.match(Descriptions.townLook(town("square", null, false, true, 2, "none", null)), /Prudence|fountain statue|verse is about you/);
	assert.match(Descriptions.townLook(town("gate", null, false, false, 0, "none", null,
		{ skyeHere: true })), /Skye/);
	const catHere = town("alley", null, false, false, 0, "none", null,
		{ catState: "here", catName: "Miso", catColor: "grey" });
	assert.match(Descriptions.townConcise(catHere), /grey cat is hiding/);
	assert.match(Descriptions.townLook(catHere), /Miso, the grey church cat/);
	assert.match(Descriptions.townLook({ ...catHere, catState: "carried" }),
		/Miso rides in your arms/);
	assert.doesNotMatch(Descriptions.townLook(
		town("alley", null, false, false, 0, "none", null)), /Miso/);
	const bossDead = room("BOSS", { boss: true, bossDefeated: true });
	assert.match(Descriptions.dungeonEntryOverride(bossDead) ?? "", /stands empty/);
	assert.equal(Descriptions.dungeonEntryOverride(
		room("BOSS", { boss: true, enemyAlive: true })), null);
	assert.match(Descriptions.dungeonLook(bossDead),
		/did not expect you|end where the fight did|banners hang limp/);
	assert.match(Descriptions.dungeonConcise(
		room("FEATURE", { feature: "chest", featureResolved: true })), /stands open/);
	assert.match(Descriptions.dungeonLook(room("LOOT", { searched: true })), /picked over/);
	assert.match(Descriptions.dungeonLook(room("LOOT", { searched: true })),
		/search marks|turned stones|over this room by hand/);
	assert.match(Descriptions.dungeonLook(
		room("NPC", { npcKind: "wounded", npcPresent: true })),
		/breathing is shallow|dragged themselves/);
	assert.match(Descriptions.dungeonLook(
		room("NPC", { npcKind: "wounded", npcDead: true })), /beyond waiting/);
	assert.match(Descriptions.dungeonConcise(
		room("LOOT", { lootPresent: true })), /careful eye|catch your light|plain sight/);
	assert.equal(Descriptions.examineDetail("k", "Rose",
		"Rose the Merchant -- level 5 Half-Elf Rogue"), "");
	assert.notEqual(Descriptions.examineDetail("k", "walls", "Old stone."), "");
});

test("dark rooms: terse until lit, then detailed", () => {
	const dark = room("FEATURE", { feature: "chest", dark: true, lit: false,
		lootPresent: true });
	const concise = Descriptions.dungeonConcise(dark);
	const look = Descriptions.dungeonLook({ ...dark, canLight: true });
	assert.ok(sentences(concise) <= 2, concise);
	assert.ok(look.length < Descriptions.dungeonLook(
		{ ...dark, lit: true }).length / 2, look);
	assert.match(look, /Light cantrip/);
	// No visual detail leaks: no chest, loot, or landmark text.
	assert.doesNotMatch(concise + look, /chest|valuables|plinth/i);
	assert.equal(Descriptions.dungeonEntryOverride(
		room("BOSS", { boss: true, bossDefeated: true, dark: true, lit: false })), null);
	// Lit: full detailed tiers return.
	const lit = { ...dark, lit: true };
	assert.ok(sentences(Descriptions.dungeonConcise(lit)) >= 3);
	assert.ok(sentences(Descriptions.dungeonLook(lit)) >= 5);
	assert.match(Descriptions.dungeonLook(lit), /chest|lock|iron bands/i);
	// Enemy presence is audible in the dark, not described visually.
	assert.match(Descriptions.dungeonLook(room("COMBAT",
		{ dark: true, lit: false, enemyAlive: true })), /breathes in the dark/);
});

test("dark generation: seeded, some rooms, never start/boss", () => {
	assert.equal(Descriptions.darkForRoom(42, 1, 0, "START"), false);
	assert.equal(Descriptions.darkForRoom(42, 1, 0, "BOSS"), false);
	let darkCount = 0;
	let total = 0;
	for (let seed = 1; seed <= 20; seed++) {
		const dungeon = Dungeon.generate(seed, 1);
		const again = Dungeon.generate(seed, 1);
		for (const r of dungeon.rooms) {
			total++;
			if (r.dark) {
				darkCount++;
				assert.equal(r.lit, false);
				assert.ok(r.darkUnlit());
				assert.notEqual(r.kind, Room.Kind.START);
				assert.notEqual(r.kind, Room.Kind.BOSS);
			} else {
				assert.equal(r.lit, true);
			}
			// Deterministic across generations of the same seed.
			assert.equal(again.room(r.id)?.dark, r.dark);
		}
	}
	assert.ok(darkCount > 0 && darkCount < total / 2,
		"dark rooms: " + darkCount + "/" + total);
});

test("dark/lit persists in run save; old saves default lit", () => {
	Storage.current = new MemorySaveStorage();
	const character = new Character();
	character.ChooseGender("female");
	character.ChooseName("DescDark");
	character.ChooseRace("Human");
	character.ChooseClass("Cleric");
	character.setAlignment("Lawful Good");
	character.GenerateStats();
	character.setGod("Pelor");
	character.grantStartingLoadout();
	const dungeon = Dungeon.generate(7, 1);
	const darkRoom = dungeon.rooms.find(r => r.dark) ?? dungeon.rooms[1];
	darkRoom.dark = true;
	darkRoom.lit = false;
	const json = RunSave.of(character, dungeon, dungeon.startId,
		dungeon.startId, false).toJson();
	const loaded = RunSave.fromJson(json);
	assert.ok(loaded != null);
	assert.equal(loaded.dungeon.room(darkRoom.id)?.dark, true);
	assert.equal(loaded.dungeon.room(darkRoom.id)?.lit, false);
	assert.ok(loaded.dungeon.room(darkRoom.id)?.darkUnlit());
	// Lighting it persists too.
	darkRoom.lit = true;
	const relit = RunSave.fromJson(RunSave.of(character, dungeon,
		dungeon.startId, dungeon.startId, false).toJson());
	assert.equal(relit?.dungeon.room(darkRoom.id)?.dark, true);
	assert.equal(relit?.dungeon.room(darkRoom.id)?.lit, true);
	// Old save without the fields: lit and detailed, as before.
	const old = JSON.parse(json) as { dungeon: { rooms: Record<string, unknown>[] } };
	for (const r of old.dungeon.rooms) {
		delete r["dark"];
		delete r["lit"];
	}
	const migrated = RunSave.fromJson(JSON.stringify(old));
	for (const r of migrated?.dungeon.rooms ?? []) {
		assert.equal(r.dark, false);
		assert.equal(r.lit, true);
	}
});

test("dynamic speed preserved: familiar still fastest", () => {
	assert.equal(DynamicText.delayMs(20, DynamicText.Tier.FIRST, true), 20);
	assert.equal(DynamicText.delayMs(20, DynamicText.Tier.REPEAT, true), 5);
	assert.equal(DynamicText.delayMs(20, DynamicText.Tier.FAMILIAR, true), 2);
	assert.equal(DynamicText.roomTier(0, false, false), DynamicText.Tier.FIRST);
	assert.equal(DynamicText.roomTier(1, false, false), DynamicText.Tier.REPEAT);
	assert.equal(DynamicText.roomTier(1, true, false), DynamicText.Tier.FAMILIAR);
});

/**
 * Scripted navigation for the seed-dealt town layout: a queued
 * "@goto:<tile-id>" input is never sent to the game. Instead,
 * each readLine returns the next BFS direction (over
 * TownMap.exits, so whatever layout this town was dealt) from
 * the tile whose header was printed last, until arrival; then
 * the token is dropped and the real next input is returned.
 * Fixed legacy walks (gate -east-> bank, north/west -> shop)
 * no longer hold, so scripted town tests navigate this way.
 */
function townGotoStep(fromId: string, toId: string): string {
	const queue: [string, string][] = [[fromId, ""]];
	const seen = new Set<string>([fromId]);
	while (queue.length > 0) {
		const [id, first] = queue.shift() as [string, string];
		for (const [direction, next] of TownMap.exits(TownMap.byId(id))) {
			// House garden/orchard/interior are gated until bought;
			// never route through them.
			if (next.id !== toId && next.id.startsWith("home-")) {
				continue;
			}
			const step = first === "" ? direction.label : first;
			if (next.id === toId) {
				return step;
			}
			if (!seen.has(next.id)) {
				seen.add(next.id);
				queue.push([next.id, step]);
			}
		}
	}
	throw new Error("no town path " + fromId + " -> " + toId);
}

class FakeIO {
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	public contextSeen: (ContextChoice[] | null)[] = [];
	private inputs: string[];
	public constructor(inputs: string[]) { this.inputs = [...inputs]; }
	public async print(message: string): Promise<void> { this.lines.push(message); }
	private gotoSteps = 0;

	public async readLine(): Promise<string | null> {
		while (this.inputs.length > 0 && this.inputs[0].startsWith("@goto:")) {
			const target = this.inputs[0].slice("@goto:".length);
			const current = this.currentTownTileId();
			if (current === target) {
				this.inputs.shift();
				this.gotoSteps = 0;
				continue;
			}
			if (++this.gotoSteps > 40) {
				throw new Error("@goto:" + target + " stuck at " + current);
			}
			return townGotoStep(current, target);
		}
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}

	/** Tile id from the last printed "=== <tile> -- <town> ===" header. */
	private currentTownTileId(): string {
		for (let i = this.lines.length - 1; i >= 0; i--) {
			const match = this.lines[i].match(/=== (.+) -- [^=]+ ===/);
			const tile = match === null ? undefined
				: TownMap.TILES.find((t) => t.name === match[1]);
			if (tile !== undefined) {
				return tile.id;
			}
		}
		return "gate";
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

test("dark room in play: terse, Light reveals the detail", async () => {
	Storage.current = new MemorySaveStorage();
	Settings.showMap = true;
	const character = new Character();
	character.ChooseGender("female");
	character.ChooseName("DescLight");
	character.ChooseRace("Human");
	character.ChooseClass("Cleric");
	character.setAlignment("Lawful Good");
	character.GenerateStats();
	character.setGod("Pelor");
	character.grantStartingLoadout();
	assert.ok(character.knownSpells.some(
		spell => spell.toLowerCase() === "light"));
	const dungeon = Dungeon.generate(11, 1);
	const darkRoom = dungeon.rooms.find(r => r.dark) ?? dungeon.rooms[1];
	darkRoom.dark = true;
	darkRoom.lit = false;
	const io = new FakeIO(["look around", "cast light", "quit"]);
	RPGGame.setIO(io);
	await new Exploration(io, character, dungeon,
		darkRoom.id, darkRoom.id, false).run();
	const text = io.transcript();
	// Entry + look-around in the dark are terse and hint at Light;
	// the stored detailed description does not leak before lighting.
	assert.match(text, /pitch dark|Darkness, complete|No light reaches|Black, wall to wall/);
	assert.match(text, /Light cantrip would tell you/);
	const beforeLight = text.split("Light blooms")[0];
	assert.ok(!beforeLight.includes(darkRoom.description),
		"dark entry leaked stored description");
	// Casting Light lights it permanently and the re-describe is detailed.
	assert.match(text, /dark room gives up its shape/);
	assert.equal(darkRoom.lit, true);
	assert.ok(text.split("Light blooms")[1].includes(darkRoom.description));
});

test("web chat: no stats header, no action lists, exits gated by map", async () => {
	const io = await run([...CREATE, "look around", "@goto:bank", "bank", "leave",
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
	const io = await run([...CREATE, "@goto:shop", "shop", "leave",
		"save and quit", "quit"], true);
	const contexts = io.contextSeen.filter(c => c !== null) as ContextChoice[][];
	assert.ok(contexts.some(c => c.some(x => x.kind === "npc"
		&& x.label.includes("Rose"))
		&& c.some(x => x.kind === "item" && x.command.startsWith("buy "))),
		"shop context with Rose + buyable items");
	assert.doesNotMatch(io.transcript(), /\[buy <name or number>/);
});
