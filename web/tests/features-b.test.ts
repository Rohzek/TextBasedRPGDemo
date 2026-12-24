import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { characterSnapshot } from "../src/game/CharacterSnapshot.js";
import { Coins } from "../src/game/character/Coins.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { groupItems, groupNames, itemListText } from "../src/game/items/ItemGroups.js";
import { Items } from "../src/game/items/Items.js";
import { MapView } from "../src/game/MapView.js";
import { Quests } from "../src/game/quest/Quests.js";
import { ANIMALS } from "../src/game/town/Animals.js";
import { Town } from "../src/game/town/Town.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { Settings } from "../src/util/Settings.js";
import { Rng } from "../src/util/Rng.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import type { ClickableItem, ContextChoice, MapState } from "../src/util/GameIO.js";
import { rightPanelMode } from "../src/ui/TerminalIO.js";

/**
 * Worker B features: condensed duplicate stacks, rooftops,
 * rotating town animals + cat clues, uncommitted dungeon
 * entrance. Defaults documented in docs/TOWN.md etc.
 */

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

class FakeIO
{
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	public clickablesSeen: { title: string; items: ClickableItem[] | null }[] = [];
	public contextsSeen: (ContextChoice[] | null)[] = [];
	public mapsSeen: (MapState | null)[] = [];
	private inputs: string[];

	public constructor(inputs: string[])
	{
		this.inputs = [...inputs];
	}

	public async print(message: string): Promise<void>
	{
		this.lines.push(message);
	}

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

	public clearScreen(): void {}
	public setTitle(_title: string): void {}
	public interactive(): boolean { return false; }
	public setActions(actions: string[]): void
	{
		this.actionsSeen.push([...actions]);
	}
	public setClickableItems(title: string, items: ClickableItem[] | null): void
	{
		this.clickablesSeen.push({ title, items });
	}
	public setContextChoices(choices: ContextChoice[] | null): void
	{
		this.contextsSeen.push(choices);
	}
	public setMap(state: MapState | null): void
	{
		this.mapsSeen.push(state);
	}
	public discardQueuedInput(): void {}
	public transcript(): string
	{
		return this.lines.join("\n");
	}
}

function character(name: string): Character
{
	Rng.seed(11);
	const made = new Character();
	made.ChooseGender("female");
	made.ChooseName(name);
	made.ChooseRace("Human");
	made.ChooseClass("Fighter");
	made.GenerateStats();
	made.setGod("Pelor");
	made.setAlignment("Lawful Good");
	made.grantStartingLoadout();
	return made;
}

const CREATE = ["new", "female", "Feat", "Human", "30", "Common",
	"Cleric", "4", "", "", "", "yes"];

async function runTown(inputs: string[]): Promise<FakeIO>
{
	Storage.current = new MemorySaveStorage();
	Settings.showMap = true;
	const io = new FakeIO(inputs);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	return io;
}

// ------------------------------------------------------------------
// 1. Condensed duplicates
// ------------------------------------------------------------------

test("grouping: identical stacks x#, charges stay distinct", () =>
{
	const dagger = () => Items.byName("Dagger")!.copy();
	const kit = (charges: number) =>
	{
		const item = Items.byName("Healer's Kit")!.copy();
		item.charges = charges;
		return item;
	};
	const groups = groupItems([dagger(), dagger(), dagger(),
		kit(4), kit(4), kit(2)]);
	assert.deepEqual(groups.map((g) => g.label),
		["Dagger x3", "Healer's Kit (4 charges) x2", "Healer's Kit (2 charges)"]);
	assert.equal(itemListText([dagger(), dagger()]), "Dagger x2");
	assert.deepEqual(groupNames(["Rope", "Dagger", "Rope"]).map((g) => g.label),
		["Rope x2", "Dagger"]);
});

test("snapshot pack condenses; equipped stays its own row", () =>
{
	const hero = character("Stacky");
	// Starting dagger is equipped; add two packed daggers + potions.
	hero.inventory.items.push(Items.byName("Dagger")!.copy());
	hero.inventory.items.push(Items.byName("Dagger")!.copy());
	hero.inventory.items.push(Items.byName("Lesser Potion of Healing")!.copy());
	hero.inventory.items.push(Items.byName("Lesser Potion of Healing")!.copy());
	const snap = characterSnapshot(hero);
	const daggers = snap.pack.filter((item) => item.name === "Dagger");
	assert.equal(daggers.length, 1);
	assert.equal(daggers[0].count, 2);
	assert.equal(daggers[0].displayName, "Dagger x2");
	assert.equal(snap.pack.find((i) => i.name.includes("Potion"))?.displayName,
		"Lesser Potion of Healing x2");
	// Equipped weapon is separate, count 1.
	assert.equal(snap.equipped.mainHand?.name, "Dagger");
	assert.equal(snap.equipped.mainHand?.count, 1);
});

test("dungeon pack print + loot condense; typed take takes one", async () =>
{
	Storage.current = new MemorySaveStorage();
	const town = new Town();
	const hero = character("Looty");
	hero.inventory.items.push(Items.byName("Dagger")!.copy());
	hero.inventory.items.push(Items.byName("Dagger")!.copy());
	const dungeon = Dungeon.generate(777n, 1);
	const start = dungeon.rooms[dungeon.startId];
	start.lootItems.push("Candle", "Candle", "Candle");
	const io = new FakeIO(["inventory", "take candle", "quit"]);
	RPGGame.setIO(io);
	const exploration = new Exploration(io, hero, dungeon);
	exploration.setTown(town);
	await exploration.run();
	const text = io.transcript();
	assert.match(text, /Dagger x2/);
	assert.match(text, /Candle x3/);
	// One typed take = one rope in pack, two left on the floor.
	assert.equal(hero.inventory.items.filter((i) => i.name === "Candle").length, 1);
	assert.equal(start.lootItems.filter((name) => name === "Candle").length, 2);
	// Loot context row is one condensed button.
	const contexts = io.contextsSeen.filter((c) => c !== null) as ContextChoice[][];
	assert.ok(contexts.some((c) => c.some((x) => x.label === "Candle x3"
		&& x.command === "take candle")), "condensed loot row");
});

// ------------------------------------------------------------------
// 2. Rooftops
// ------------------------------------------------------------------

test("rooftops: seven climbable buildings, church is not one", () =>
{
	assert.deepEqual(TownMap.ROOFS.map((tile) => tile.id).sort(),
		["bank-roof", "blacksmith-roof", "inn-roof", "market-roof", "retrain-shop-roof", "shop-roof", "spell-shop-roof"]);
	assert.equal(TownMap.roofFor(TownMap.CHURCH), null);
	for (const roof of TownMap.ROOFS)
	{
		const building = TownMap.buildingFor(roof)!;
		assert.equal(TownMap.roofFor(building), roof);
		assert.equal(TownMap.exits(roof).size, 0, roof.id + " no walking exits");
		assert.ok(TownMap.neighbors(roof).includes(building));
		assert.ok(TownMap.neighbors(building).includes(roof));
		// Ground walking never routes onto a roof.
		for (const tile of TownMap.TILES)
		{
			assert.equal([...TownMap.exits(tile).values()].includes(roof),
				false, tile.id + " -> " + roof.id);
		}
	}
	assert.equal(TownMap.allReachable(), true);
});

test("map: visited roof adds ^ and up; standing there labels rooftop", () =>
{
	const visited = ["gate", "south-street", "shop", "shop-roof"];
	const atShop = MapView.town("Meadowhelm", visited, "shop");
	const shopCell = atShop.cells.find((c) => (c.label ?? "").includes("Shop"))!;
	assert.equal(shopCell.icon, "S^");
	assert.ok(shopCell.exits!.includes("up"));
	const onRoof = MapView.town("Meadowhelm", visited, "shop-roof");
	const roofCell = onRoof.cells.find((c) => c.current)!;
	assert.equal(roofCell.label, "Rose's Shop Rooftop");
	assert.equal(roofCell.kind, "rooftop");
	assert.ok(roofCell.exits!.includes("down"));
	assert.match(MapView.ascii(atShop), /\^ rooftop/);
});

test("rooftop search: seeded finite find, refreshes on restock cycle", () =>
{
	const town = new Town();
	town.name = "Meadowhelm";
	const hero = character("Climber");
	hero.inventory.setCoins(new Coins(0, 0, 0, 0, 0));
	const before = hero.inventory.coins().totalCopper();
	const first = town.searchRooftop("shop-roof", hero);
	assert.match(first, /bird-dropped|forgotten|left behind|coins|Cheese|Chalk|Candle|Rations|Fruit|Bearings/);
	const gained = hero.inventory.coins().totalCopper() - before;
	const itemsAfterFirst = hero.inventory.items.length;
	// Same cycle: pigeons only, nothing more.
	const second = town.searchRooftop("shop-roof", hero);
	assert.match(second, /pigeon|feather|restock/i);
	assert.equal(hero.inventory.coins().totalCopper() - before, gained);
	assert.equal(hero.inventory.items.length, itemsAfterFirst);
	// Deterministic: a fresh same-name town finds the same thing.
	const twin = new Town();
	twin.name = "Meadowhelm";
	const hero2 = character("Climber");
	hero2.inventory.setCoins(new Coins(0, 0, 0, 0, 0));
	assert.equal(twin.searchRooftop("shop-roof", hero2), first);
	// Restock cycle refreshes.
	town.restockCount++;
	const third = town.searchRooftop("shop-roof", hero);
	assert.doesNotMatch(third, /search the gutters and shingles again/i);
	// Persisted.
	const reloaded = Town.fromJson(town.toJson());
	assert.equal(reloaded.rooftopSearchedCycle.get("shop-roof"), town.restockCount);
});

test("scripted climb up/down buttons + church refusal", async () =>
{
	// Walk to Rose's shop (wherever this town dealt it), climb,
	// search, down; then to the church, try to climb there.
	const io = await runTown([...CREATE,
		"@goto:shop", "climb up", "look around", "search", "climb down",
		"@goto:church", "climb up",
		"save and quit", "quit"]);
	const text = io.transcript();
	assert.match(text, /Rose's Shop Rooftop/);
	assert.match(text, /steep|spire|Mousey/i);
	assert.ok(io.actionsSeen.some((a) => a.includes("climb up")),
		"climb up button at shop");
	assert.ok(io.actionsSeen.some((a) => a.includes("climb down")),
		"climb down button on roof");
	assert.ok(io.actionsSeen.some((a) => a.includes("search")),
		"search button on roof");
	const maps = io.mapsSeen.filter((m) => m !== null) as MapState[];
	assert.ok(maps.some((m) => m.cells.some((c) => c.kind === "rooftop"
		&& c.current)), "map shows current rooftop");
});

// ------------------------------------------------------------------
// 3. Town animals + cat clues
// ------------------------------------------------------------------

test("animals: Major + 1-2 guests, rotation replaces guests, notices", () =>
{
	const town = new Town();
	town.name = "Meadowhelm";
	town.ensureAnimals();
	// 0.5.0 roster shape, every rotation: Major anchored in the
	// alley (exactly once) plus 1-2 distinct guests, never in the
	// alley. There is no Major-alone rotation anymore.
	const assertRoster = (): string[] =>
	{
		const majors = town.activeAnimals.filter((a) => a.id === "major");
		assert.deepEqual(majors, [{ id: "major", tileId: "alley" }]);
		const guests = town.activeAnimals.filter((a) => a.id !== "major");
		assert.ok(guests.length >= 1 && guests.length <= 2,
			"1-2 guests, got " + guests.length);
		assert.ok(guests.every((g) => g.tileId !== "alley"));
		assert.equal(new Set(town.activeAnimals.map((a) => a.id)).size,
			town.activeAnimals.length, "no duplicates");
		return guests.map((g) => g.id);
	};
	const guestCounts = new Set<number>();
	guestCounts.add(assertRoster().length);
	for (let i = 0; i < 12; i++)
	{
		const before = assertRoster();
		const serial = town.animalSerial;
		town.rotateAnimals();
		assert.equal(town.animalSerial, serial + 1);
		const after = assertRoster();
		guestCounts.add(after.length);
		// The first reclaimed guest does not immediately re-slip;
		// the notice names the reclaim, the arrivals, and Major.
		assert.ok(!after.includes(before[0]),
			before[0] + " reclaimed, then back at once");
		assert.match(town.pendingAnimalNotice, /was reclaimed by/);
		assert.match(town.pendingAnimalNotice, /slipped out to wander Meadowhelm/);
		assert.match(town.pendingAnimalNotice,
			/Major, in the alley as always/);
	}
	assert.deepEqual([...guestCounts].sort(), [1, 2],
		"both guest counts occur across rotations");
	// Time rotation: 18 steps.
	const serial = town.animalSerial;
	for (let i = 0; i < 18; i++)
	{
		town.tickAnimals();
	}
	assert.ok(town.animalSerial > serial);
	assertRoster();
	// Dogs never drift to roofs; cats may.
	for (const def of ANIMALS)
	{
		if (def.species === "dog")
		{
			assert.ok(def.favorites.every((id) => !id.endsWith("-roof")),
				def.name);
		}
	}
});

test("petting: affection once per rotation, persists per character", () =>
{
	const town = new Town();
	town.name = "Meadowhelm";
	town.ensureAnimals();
	const first = town.petAnimal("Feat", "major", "alley");
	assert.match(first, /You pet Major/);
	assert.equal(town.affectionFor("major", "Feat"), 1);
	// No farming within the same rotation.
	town.petAnimal("Feat", "", "alley");
	town.petAnimal("Feat", "cat", "alley");
	assert.equal(town.affectionFor("major", "Feat"), 1);
	// Another character has their own affection.
	town.petAnimal("Other", "major", "alley");
	assert.equal(town.affectionFor("major", "Other"), 1);
	// After a rotation, affection can rise again. Major is
	// anchored in the alley through every rotation.
	town.rotateAnimals();
	assert.deepEqual(
		town.activeAnimals.filter((a) => a.id === "major"),
		[{ id: "major", tileId: "alley" }]);
	town.petAnimal("Feat", "major", "alley");
	assert.equal(town.affectionFor("major", "Feat"), 2);
	// Save/load roundtrip (town v8).
	const reloaded = Town.fromJson(town.toJson());
	assert.equal(reloaded.affectionFor("major", "Feat"), 2);
	assert.deepEqual(reloaded.activeAnimals, town.activeAnimals);
	assert.equal(JSON.parse(town.toJson())["version"], 10);
});

test("v6 town migrates: animals + rooftop state default in", () =>
{
	const town = new Town();
	town.name = "Meadowhelm";
	const json = JSON.parse(town.toJson()) as Record<string, unknown>;
	json["version"] = 6;
	delete json["animals"];
	delete json["rooftop_searched"];
	// A real v6 save also predates every v8 field.
	for (const key of ["features_updated", "layout", "mayor", "home", "time"])
	{
		delete json[key];
	}
	delete (json["npcs"] as Record<string, unknown>)["Liefling"];
	const migrated = Town.fromJson(JSON.stringify(json));
	assert.deepEqual(
		migrated.activeAnimals.filter((a) => a.id === "major"),
		[{ id: "major", tileId: "alley" }]);
	assert.ok(migrated.activeAnimals.length >= 2
		&& migrated.activeAnimals.length <= 3,
		"Major + 1-2 guests, got " + migrated.activeAnimals.length);
	assert.equal(migrated.rooftopSearchedCycle.size, 0);
	// Legacy layout until the opt-in feature update; saving
	// stamps v8 without forcing the update.
	assert.equal(migrated.needsFeatureUpdate(), true);
	assert.equal(migrated.layout.legacy, true);
	const saved = JSON.parse(migrated.toJson()) as Record<string, unknown>;
	assert.equal(saved["version"], 10);
	assert.equal(saved["features_updated"], false);
});

function catQuestTown(): { town: Town; hero: Character }
{
	for (let i = 0; i < 200; i++)
	{
		const town = new Town();
		town.name = "Questwick" + i;
		town.questBoard.length = 0;
		town.questSerial = i;
		Quests.ensureBoard(town);
		const posting = town.questBoard.find((q) => q.template === "mousey-cat");
		if (posting !== undefined)
		{
			const hero = character("Feat");
			Quests.accept(town, hero, "mousey-cat");
			return { town, hero };
		}
	}
	throw new Error("no cat posting");
}

test("cat clues: pawprints + asking narrow the journal; flee resets", () =>
{
	const { town, hero } = catQuestTown();
	const quest = Quests.catQuest(town, hero)!;
	quest.catTile = "shop-roof";
	quest.catClueLevel = 0;
	quest.catClueSources = [];
	quest.catLastClue = "";
	// Pawprints below the roof: fresh trail, area-level.
	const prints = Quests.catPawprintClue(town, hero, "shop")!;
	assert.match(prints, /pawprints/i);
	assert.equal(quest.catClueLevel, 2);
	assert.match(quest.progressText(), /last sign:/);
	assert.match(quest.catLastClue, /above Rose's Shop/);
	// Same source again: no further narrowing.
	Quests.catPawprintClue(town, hero, "shop");
	assert.equal(quest.catClueLevel, 2);
	// Asking Lamp about a rooftop cat narrows to exact.
	const lamp = Quests.catClueFromNpc(town, hero, "Lamp", "square")!;
	assert.match(lamp, /Lamp|everything/);
	assert.equal(quest.catClueLevel, 3);
	assert.match(quest.catLastClue, /Rose's Shop Rooftop/);
	// Repeat ask: no new sign.
	assert.match(Quests.catClueFromNpc(town, hero, "Lamp", "square")!,
		/No new sign/);
	// Clue state persists.
	const reloaded = Town.fromJson(town.toJson());
	const reloadedQuest = Quests.catQuest(reloaded, hero)!;
	assert.equal(reloadedQuest.catClueLevel, 3);
	assert.equal(reloadedQuest.catTile, "shop-roof");
	// Failed coax: cat flees (possibly to a roof), clue capped.
	quest.catTile = "alley";
	const fled = Quests.coaxCat(town, hero, "alley", -20);
	assert.match(fled, /slips away/);
	assert.notEqual(quest.catTile, "alley");
	assert.ok(quest.catClueLevel <= 1);
	assert.deepEqual(quest.catClueSources, []);
});

test("Major is not the quest cat, even on the same tile", () =>
{
	const { town, hero } = catQuestTown();
	const quest = Quests.catQuest(town, hero)!;
	quest.catTile = "alley";
	town.ensureAnimals();
	const major = town.activeAnimals.find((a) => a.id === "major")!;
	major.tileId = "alley";
	assert.match(Quests.catLine(town, hero, "alley")!,
		/pointedly not the same cat/);
	// Alley pawprints far from the cat are Major's decoy.
	quest.catTile = "graveyard";
	quest.catClueSources = [];
	assert.match(Quests.catPawprintClue(town, hero, "alley")!,
		/all Major's/);
});

test("scripted pet in the alley (Major)", async () =>
{
	// Walk to the alley, wherever the dealt layout put it.
	const io = await runTown([...CREATE,
		"@goto:alley", "pet major", "examine major",
		"save and quit", "quit"]);
	const text = io.transcript();
	assert.match(text, /Major the cat/);
	assert.match(text, /You pet Major/);
	assert.ok(io.actionsSeen.some((a) => a.some((x) => x.startsWith("pet "))),
		"pet button present");
});

// ------------------------------------------------------------------
// 4. Dungeon entrance commit rule
// ------------------------------------------------------------------

test("entrance: back/leave backs out uncommitted, no door slam", async () =>
{
	for (const word of ["back", "leave"])
	{
		Storage.current = new MemorySaveStorage();
		const town = new Town();
		const hero = character("Feat");
		const dungeon = Dungeon.generate(777n, 1);
		const io = new FakeIO([word]);
		RPGGame.setIO(io);
		const exploration = new Exploration(io, hero, dungeon);
		exploration.setTown(town);
		const result = await exploration.run();
		assert.equal(result, Exploration.Result.BACKED_OUT, word);
		assert.equal(exploration.committed(), false);
		assert.doesNotMatch(io.transcript(), /door slams shut and seals/);
		assert.ok(io.actionsSeen.some((a) => a.includes("back")
			&& a.includes("leave")), "back+leave buttons");
	}
});

test("entrance: stepping deeper commits with the slam; return keeps Skye, no exit", async () =>
{
	Storage.current = new MemorySaveStorage();
	const town = new Town();
	const hero = character("Feat");
	const dungeon = Dungeon.generate(777n, 1);
	const start = dungeon.rooms[dungeon.startId];
	const out = [...start.exits.keys()][0];
	const io = new FakeIO([out.label, "back", "back", "leave",
		"buyback", "leave", "quit"]);
	RPGGame.setIO(io);
	const exploration = new Exploration(io, hero, dungeon);
	exploration.setTown(town);
	const result = await exploration.run();
	const text = io.transcript();
	assert.match(text, /door slams shut and seals/);
	assert.equal(exploration.committed(), true);
	// Back in the entrance: Skye present, sealed, leave refused.
	assert.match(text, /Skye/);
	assert.match(text, /sealed/);
	assert.notEqual(result, Exploration.Result.BACKED_OUT);
});

test("run save: committed roundtrip + old-save inference", () =>
{
	Storage.current = new MemorySaveStorage();
	const hero = character("Feat");
	const dungeon = Dungeon.generate(777n, 1);
	const fresh = RunSave.of(hero, dungeon, dungeon.startId, -1, false);
	assert.equal(fresh.committed, false);
	const json = JSON.parse(fresh.toJson()) as Record<string, unknown>;
	assert.equal(json["committed"], false);
	// Old save without the field, still in entrance: uncommitted.
	delete json["committed"];
	assert.equal(RunSave.fromJson(JSON.stringify(json))!.committed, false);
	// Old save mid-dungeon: committed.
	const mid = RunSave.of(hero, dungeon, dungeon.startId, -1, false);
	const midJson = JSON.parse(mid.toJson()) as Record<string, unknown>;
	delete midJson["committed"];
	const other = dungeon.rooms.find((room) => room.id !== dungeon.startId)!;
	midJson["current_room"] = other.id;
	assert.equal(RunSave.fromJson(JSON.stringify(midJson))!.committed, true);
	// Explicit committed survives.
	const sealed = RunSave.of(hero, dungeon, dungeon.startId, -1,
		false, null, true);
	assert.equal(RunSave.fromJson(sealed.toJson())!.committed, true);
});

test("right column: map hidden -> paper sheet full-time, peek shows map", () =>
{
	// Map shown: map (pad below, as before).
	assert.equal(rightPanelMode(true, false, false, true), "map");
	// Map hidden: tiny paper sheet takes the slot.
	assert.equal(rightPanelMode(false, false, false, true), "sheet");
	// Typed "map" peek while hidden: map once.
	assert.equal(rightPanelMode(false, true, false, true), "map");
	// Equip screen: sheet regardless of map setting.
	assert.equal(rightPanelMode(true, false, true, true), "sheet");
	assert.equal(rightPanelMode(false, true, true, true), "sheet");
	// No character yet: never a sheet.
	assert.equal(rightPanelMode(false, false, false, false), "map");
	assert.equal(rightPanelMode(false, false, true, false), "map");
});
