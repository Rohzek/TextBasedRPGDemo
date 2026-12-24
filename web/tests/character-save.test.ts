import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Inventory } from "../src/game/character/Inventory.js";
import { Money } from "../src/game/character/Money.js";
import { StatAssignment } from "../src/game/creation/StatAssignment.js";
import { Direction } from "../src/game/dungeon/Direction.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Room } from "../src/game/dungeon/Room.js";
import { Items } from "../src/game/items/Items.js";
import { Rng } from "../src/util/Rng.js";
import { Settings } from "../src/util/Settings.js";
import { Load } from "../src/util/savegame/Load.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { Save } from "../src/util/savegame/Save.js";
import {
	LocalStorageSaveStorage,
	MemorySaveStorage,
	Storage,
} from "../src/util/savegame/SaveStorage.js";
import { TownCoinsJson } from "../src/util/savegame/TownCoinsJson.js";

// Currency tests ported from TownTest.java (denominationRatiosIncludingElectrum,
// coinWeightIsFiftyPerPound, paymentMakesChangeAndConservesValue,
// paymentRefusedWhenChangeImpossible, payoutConservesValueAndUsesRealCoins,
// lootCoinsAreNeverCondensed), plus exactness/conservation sweeps.
// Save/load tests ported from SaveLoadTest.java / RunSaveTest.java /
// TownTest.oldSaveMigratesElectrumAndTownTile / saveStorageClearsAreScoped.

function sampleCharacter(): Character
{
	Rng.seed(7);
	const character = new Character();
	character.ChooseGender("female");
	character.ChooseName("Testa");
	character.ChooseRace("Human");
	character.AddLanguage("Elvish");
	character.ChooseClass("Paladin");
	character.GenerateStats();
	character.setGod("Wee Jas");
	character.setAlignment("Lawful Good");
	return character;
}

// ------------------------------------------------------------------
// Currency
// ------------------------------------------------------------------

test("denomination ratios including electrum", () =>
{
	assert.equal(new Coins(0, 1, 0, 0, 0).totalCopper(), 10);
	assert.equal(new Coins(0, 0, 1, 0, 0).totalCopper(), 50);
	assert.equal(new Coins(0, 0, 0, 1, 0).totalCopper(), 100);
	assert.equal(new Coins(0, 0, 0, 0, 1).totalCopper(), 1000);
	// Erika's spec: 1 pp = 10 gp = 20 ep = 100 sp = 1000 cp.
	assert.equal(new Coins(0, 0, 0, 10, 0).totalCopper(),
		new Coins(0, 0, 0, 0, 1).totalCopper());
	assert.equal(new Coins(0, 0, 20, 0, 0).totalCopper(),
		new Coins(0, 0, 0, 0, 1).totalCopper());
	assert.equal(new Coins(0, 100, 0, 0, 0).totalCopper(),
		new Coins(0, 0, 0, 0, 1).totalCopper());
	assert.equal(new Coins(1000, 0, 0, 0, 0).totalCopper(),
		new Coins(0, 0, 0, 0, 1).totalCopper());
	// 1 gp = 2 ep, 1 ep = 5 sp.
	assert.equal(Coins.canonical(100).get(Coins.GP) === 1
		? 100 / Coins.VALUES[Coins.EP] : -1, 2);
	assert.equal(5 * Coins.VALUES[Coins.SP], 50);
	// Canonical is highest denominations only.
	const canonical = Coins.canonical(1234);
	assert.deepEqual(
		[canonical.get(Coins.CP), canonical.get(Coins.SP), canonical.get(Coins.EP),
			canonical.get(Coins.GP), canonical.get(Coins.PP)],
		[4, 3, 0, 2, 1]);
	assert.equal(Coins.canonical(0).describe(), "no coins");
	assert.equal(Coins.canonical(-50).totalCopper(), 0);
	assert.equal(Coins.denomination("ep"), Coins.EP);
	assert.equal(Coins.denomination(" Electrum "), Coins.EP);
	assert.equal(Coins.denomination("platinum"), Coins.PP);
	assert.equal(Coins.denomination("gem"), -1);
	assert.equal(Coins.denomination(null), -1);
});

test("coin weight is fifty per pound", () =>
{
	assert.ok(Math.abs(new Coins(50, 0, 0, 0, 0).weightPounds() - 1.0) < 0.001);
	assert.ok(Math.abs(new Coins(0, 0, 0, 0, 50).weightPounds() - 1.0) < 0.001);
	assert.ok(Math.abs(new Coins(10, 10, 5, 0, 0).weightPounds() - 0.5) < 0.001);
	const inventory = new Inventory();
	inventory.setCoins(new Coins(100, 0, 0, 0, 0));
	assert.ok(inventory.totalWeightPounds() >= 2.0);
	const previous = Settings.measurements;
	Settings.measurements = "imperial";
	try
	{
		assert.ok(Money.describePurse(inventory).includes("100 coins"));
		assert.equal(new Coins(23, 0, 0, 0, 0).describeWeight(), "23 coins, 0.46 lb");
	} finally
	{
		Settings.measurements = previous;
	}
	assert.equal(Coins.trimWeight(2), "2");
	assert.equal(Coins.trimWeight(0.5), "0.5");
	assert.equal(Coins.trimWeight(0.46), "0.46");
});

test("payment makes change and conserves value", () =>
{
	// Pay 5 gp from a single platinum: change comes back as coins,
	// nothing condenses, total value across purse+till conserved.
	const purse = new Coins(0, 0, 0, 0, 1);
	const till = new Coins(100, 50, 10, 20, 0);
	const before = purse.totalCopper() + till.totalCopper();
	const transaction = Coins.pay(purse, till, 500);
	assert.ok(transaction != null);
	assert.equal(purse.totalCopper(), 500);
	assert.equal(purse.totalCopper() + till.totalCopper(), before);
	assert.equal(transaction.handed.get(Coins.PP), 1);
	assert.equal(transaction.change.totalCopper(), 500);
	assert.equal(transaction.priceCopper, 500);

	// Exact payment spends smallest coins first and takes no change.
	const purse2 = new Coins(30, 5, 2, 3, 0);
	const till2 = new Coins();
	const before2 = purse2.totalCopper() + till2.totalCopper();
	const exact = Coins.pay(purse2, till2, 137);
	assert.ok(exact != null);
	assert.ok(exact.change.isEmpty());
	assert.equal(purse2.totalCopper() + till2.totalCopper(), before2);
	// The 2 ep were NOT broken or condensed away.
	assert.equal(purse2.get(Coins.EP), 2);
});

test("payment refused when change impossible", () =>
{
	// Purse has only a platinum, till is empty: no way to make
	// change for a 3 gp item, so nothing moves.
	const purse = new Coins(0, 0, 0, 0, 1);
	const till = new Coins();
	assert.equal(Coins.pay(purse, till, 300), null);
	assert.equal(purse.get(Coins.PP), 1);
	assert.ok(till.isEmpty());
	// Can't afford it at all.
	assert.equal(Coins.pay(new Coins(0, 0, 0, 1, 0), new Coins(100, 0, 0, 0, 0), 101), null);
	assert.equal(Coins.pay(purse, till, -1), null);
	// Zero price is a no-op transaction.
	const free = Coins.pay(purse, till, 0);
	assert.ok(free != null && free.handed.isEmpty() && free.change.isEmpty());
	assert.equal(purse.get(Coins.PP), 1);
});

test("payout conserves value and uses real coins", () =>
{
	const till = new Coins(100, 50, 10, 20, 0);
	const purse = new Coins(7, 0, 0, 0, 0);
	const before = till.totalCopper() + purse.totalCopper();
	// Sell-back of a longsword: 750 cp.
	const transaction = Coins.payout(till, purse, 750);
	assert.ok(transaction != null);
	assert.equal(till.totalCopper() + purse.totalCopper(), before);
	assert.equal(purse.totalCopper(), 757);
	// Till too poor: refused, nothing moves.
	const poorTill = new Coins(0, 0, 0, 1, 0);
	const purse2 = new Coins();
	assert.equal(Coins.payout(poorTill, purse2, 500), null);
	assert.equal(poorTill.totalCopper(), 100);
	assert.ok(purse2.isEmpty());
});

test("payout breaks a larger coin and the purse makes change", () =>
{
	// Till holds only a platinum; paying out 700 cp needs 300 cp
	// change from the purse's gold.
	const till = new Coins(0, 0, 0, 0, 1);
	const purse = new Coins(0, 0, 0, 5, 0);
	const before = till.totalCopper() + purse.totalCopper();
	const transaction = Coins.payout(till, purse, 700);
	assert.ok(transaction != null);
	assert.equal(transaction.handed.get(Coins.PP), 1);
	assert.equal(transaction.change.totalCopper(), 300);
	assert.equal(purse.totalCopper(), 1200);
	assert.equal(till.totalCopper(), 300);
	assert.equal(till.totalCopper() + purse.totalCopper(), before);
});

test("exactFrom honours smallest/largest preference and bounds", () =>
{
	const pile = new Coins(10, 10, 2, 2, 0);
	const smallest = Coins.exactFrom(pile, 100, true);
	assert.ok(smallest != null);
	assert.equal(smallest.totalCopper(), 100);
	// Knapsack cost (denom+1)^2: one gold (16) beats two electrum (18)
	// and ten silver (40), so smallest-first still spends the gold --
	// identical to the Java implementation.
	assert.equal(smallest.get(Coins.GP), 1);
	const largest = Coins.exactFrom(pile, 100, false);
	assert.ok(largest != null);
	assert.equal(largest.get(Coins.GP), 1);
	assert.equal(largest.coinCount(), 1);
	// Impossible amounts and over-asks come back null.
	assert.equal(Coins.exactFrom(new Coins(0, 0, 1, 0, 0), 30, true), null);
	assert.equal(Coins.exactFrom(pile, pile.totalCopper() + 1, true), null);
	assert.equal(Coins.exactFrom(pile, -5, true), null);
	const zero = Coins.exactFrom(pile, 0, true);
	assert.ok(zero != null && zero.isEmpty());
	// exactFrom never mutates the source pile.
	assert.equal(pile.totalCopper(), 410);
});

test("pay/payout conserve value or change nothing (sweep)", () =>
{
	// Deterministic LCG so the sweep is reproducible without Rng.
	let state = 123456789;
	const next = (bound: number): number =>
	{
		state = (state * 1103515245 + 12345) & 0x7fffffff;
		return state % bound;
	};
	const randomPile = (): Coins => new Coins(next(40), next(20), next(6), next(8), next(3));
	for (let i = 0; i < 500; i++)
	{
		for (const mode of ["pay", "payout"] as const)
		{
			const purse = randomPile();
			const till = randomPile();
			const purseBefore = purse.copy();
			const tillBefore = till.copy();
			const amount = next(1500);
			const totalBefore = purse.totalCopper() + till.totalCopper();
			const transaction = mode === "pay"
				? Coins.pay(purse, till, amount)
				: Coins.payout(till, purse, amount);
			if (transaction == null)
			{
				assert.equal(purse.describe(), purseBefore.describe());
				assert.equal(till.describe(), tillBefore.describe());
			} else
			{
				assert.equal(purse.totalCopper() + till.totalCopper(), totalBefore);
				assert.equal(transaction.handed.totalCopper()
					- transaction.change.totalCopper(), amount);
				if (mode === "pay")
				{
					assert.equal(purse.totalCopper(), purseBefore.totalCopper() - amount);
					assert.equal(till.totalCopper(), tillBefore.totalCopper() + amount);
				} else
				{
					assert.equal(purse.totalCopper(), purseBefore.totalCopper() + amount);
					assert.equal(till.totalCopper(), tillBefore.totalCopper() - amount);
				}
			}
		}
	}
});

test("loot coins are never condensed; money helpers stay exact", () =>
{
	const inventory = new Inventory();
	inventory.setCoins(new Coins(0, 0, 0, 5, 0));
	inventory.addCoins(new Coins(37, 4, 1, 0, 0));
	const purse = inventory.coins();
	assert.equal(purse.get(Coins.CP), 37);
	assert.equal(purse.get(Coins.SP), 4);
	assert.equal(purse.get(Coins.EP), 1);
	assert.equal(purse.get(Coins.GP), 5);
	assert.equal(Money.describe(inventory), "5 gp, 1 ep, 4 sp, 37 cp");
	assert.equal(Money.describeCopper(1234), "1 pp, 2 gp, 3 sp, 4 cp");
	assert.equal(Money.totalCopper(inventory), 627);
	assert.ok(Money.canAfford(inventory, 627));
	assert.ok(!Money.canAfford(inventory, 628));

	const longsword = Items.byName("Longsword")!;
	assert.equal(Money.priceCopper(longsword), 1500);
	assert.equal(Money.sellPriceCopper(longsword), 750);

	// Offering: exact smallest-first when possible, else one whole coin.
	const altar = new Inventory();
	altar.setCoins(new Coins(3, 2, 0, 1, 0));
	assert.ok(Money.payOffering(altar, 23));
	assert.equal(altar.coins().describe(), "1 gp");
	assert.ok(Money.payOffering(altar, 40));
	assert.ok(altar.coins().isEmpty());
	assert.ok(!Money.payOffering(altar, 1));
});

test("town coins JSON is exact and migrates legacy copper", () =>
{
	const json = TownCoinsJson.of(new Coins(1, 2, 3, 4, 5));
	assert.deepEqual(json, { copper: 1, silver: 2, electrum: 3, gold: 4, platinum: 5 });
	const read = TownCoinsJson.read({ loot_coins: json }, "loot_coins", "loot_copper");
	assert.equal(read.describe(), "5 pp, 4 gp, 3 ep, 2 sp, 1 cp");
	const legacy = TownCoinsJson.read({ loot_copper: 1234 }, "loot_coins", "loot_copper");
	assert.equal(legacy.totalCopper(), 1234);
	assert.equal(legacy.describe(), "1 pp, 2 gp, 3 sp, 4 cp");
	assert.ok(TownCoinsJson.read({}, "loot_coins", "loot_copper").isEmpty());
	assert.ok(TownCoinsJson.read({}, "npc_coins", null).isEmpty());
	// Partial coin objects default missing denominations to zero.
	assert.equal(TownCoinsJson.read({ c: { gold: 2 } }, "c", null).totalCopper(), 200);
});

// ------------------------------------------------------------------
// Character save/load
// ------------------------------------------------------------------

test("save/load round trip preserves fields", () =>
{
	const character = sampleCharacter();
	// Distinct health/mana values: the old Save wrote health into the
	// mana fields, so this is the regression test for that fix.
	character.health.current = 5;
	character.health.max = 12;
	character.mana.current = 3;
	character.mana.max = 9;
	character.level = 3;
	character.experience = 450;
	character.battles = 7;
	character.deepestFloor = 2;
	character.bossesBeaten = 1;
	character.innRoomAccess = true;
	character.townTile = "square";
	character.lookedTiles = ["gate", "square"];
	character.visitedTiles = ["gate", "square", "well"];
	character.examinedTiles = ["well"];
	character.layOnHandsPool = 4;
	character.smiteUses = 1;
	character.greaterSmiteUses = 0;
	character.knownSpells = ["Cure Wounds"];
	character.spellSlotsRemaining = [2, 0, -1];
	character.featureUses = 1;
	character.arcaneRecoveryUsed = true;
	character.mageArmor = true;
	character.knownRecipes = ["campfire-roast", "special-sauce"];
	character.dishBuff = { recipeId: "special-sauce", dish: "Special Sauce",
		tempHp: 4, attackBonus: 1, acBonus: 0, stepsLeft: 12 };
	character.stats.core.initiative = 14;
	character.stats.abilities.firstAid = 2;
	character.inventory.setCoins(new Coins(11, 4, 3, 25, 1));
	character.inventory.items.push(Items.byName("Lesser Potion of Healing")!.copy());
	character.inventory.main_hand = Items.byName("Longsword")!.copy();
	character.inventory.off_hand = Items.byName("Wooden Buckler")!.copy();
	character.inventory.armor.push(
		Items.byName("Leather Breastplate")!.copy() as typeof character.inventory.armor[number]);

	const json = Save.toJson(character);
	// Exact top-level key order, as Gson wrote it.
	assert.deepEqual(Object.keys(JSON.parse(json)), [
		"name", "gender", "health", "mana", "ac", "level", "experience", "stats",
		"race", "class", "magicks", "inventory", "battles", "deepest_floor",
		"deepest_cleared_floor", "bosses_beaten", "inn_room_access", "bank_access", "town_tile", "looked_tiles",
		"visited_tiles", "examined_tiles", "lay_on_hands_pool", "smite_uses",
		"greater_smite_uses", "known_spells", "spell_slots_remaining",
		"feature_uses", "arcane_recovery_used", "mage_armor",
		"poisoned", "poison_guard", "poisoned_weapon", "mousey_charm_claimed",
		"known_recipes", "dish_buff",
	]);

	const loaded = Load.fromJson(json);
	assert.ok(loaded != null);
	assert.equal(loaded.name, "Testa");
	assert.equal(loaded.gender, "Female");
	assert.equal(loaded.race!.name, "Human");
	assert.equal(loaded.character_class!.getName(), "Paladin");
	assert.equal(loaded.character_class!.getGod()!.name, "Wee Jas");
	assert.equal(loaded.character_class!.getAlignment()!.name, "Lawful Good");
	assert.equal(loaded.health.current, 5);
	assert.equal(loaded.health.max, 12);
	assert.equal(loaded.mana.current, 3);
	assert.equal(loaded.mana.max, 9);
	assert.equal(loaded.level, 3);
	assert.equal(loaded.experience, 450);
	assert.equal(loaded.battles, 7);
	assert.equal(loaded.stats.core.strength, character.stats.core.strength);
	assert.equal(loaded.stats.core.initiative, 14);
	assert.equal(loaded.stats.abilities.firstAid, 2);
	assert.equal(loaded.deepestFloor, 2);
	assert.equal(loaded.bossesBeaten, 1);
	assert.equal(loaded.innRoomAccess, true);
	assert.equal(loaded.townTile, "square");
	assert.deepEqual(loaded.lookedTiles, ["gate", "square"]);
	assert.deepEqual(loaded.visitedTiles, ["gate", "square", "well"]);
	assert.deepEqual(loaded.examinedTiles, ["well"]);
	assert.equal(loaded.layOnHandsPool, 4);
	assert.equal(loaded.smiteUses, 1);
	assert.equal(loaded.greaterSmiteUses, 0);
	assert.deepEqual(loaded.knownSpells, ["Cure Wounds"]);
	assert.deepEqual(loaded.spellSlotsRemaining, [2, 0, -1]);
	assert.equal(loaded.featureUses, 1);
	assert.equal(loaded.arcaneRecoveryUsed, true);
	assert.equal(loaded.mageArmor, true);
	assert.deepEqual(loaded.knownRecipes, ["campfire-roast", "special-sauce"]);
	assert.deepEqual(loaded.dishBuff, { recipeId: "special-sauce",
		dish: "Special Sauce", tempHp: 4, attackBonus: 1, acBonus: 0,
		stepsLeft: 12 });
	assert.equal(loaded.inventory.copper, 11);
	assert.equal(loaded.inventory.silver, 4);
	assert.equal(loaded.inventory.electrum, 3);
	assert.equal(loaded.inventory.gold, 25);
	assert.equal(loaded.inventory.platinum, 1);
	assert.deepEqual(loaded.inventory.items.map((item) => item.name),
		["Lesser Potion of Healing"]);
	assert.equal(loaded.inventory.main_hand.name, "Longsword");
	assert.equal(loaded.inventory.off_hand.name, "Wooden Buckler");
	assert.deepEqual(loaded.inventory.armor.map((piece) => piece.name),
		["Leather Breastplate"]);
	// Re-serializing the loaded character gives the same document
	// (ac is recomputed on load, so sync it first).
	character.recalculateAC();
	assert.equal(Save.toJson(loaded), Save.toJson(character));
});

test("original save shape still loads; unreadable saves return null", () =>
{
	// examples/Erika.char, the save recovered with the decompiled code.
	const erika = Load.fromJson(JSON.stringify({
		name: "Erika",
		gender: "Non-Binary",
		health: { current: 9, max: 9 },
		mana: { current: 9, max: 9 },
		ac: 13,
		level: 1,
		experience: 0,
		stats: {
			core: {
				strength: 7, dexterity: 17, constitution: 8, intelligence: 5,
				wisdom: 11, charisma: 7, initiative: 0,
			},
			abilities: { firstAid: 0 },
		},
		race: {
			name: "Human", age: 20, weight: 128.84, heightCentimeters: 163.84,
			traits: [], languages: ["Common", "Elvish"],
		},
		class: { name: "Paladin", god: "Wee Jas", alignment: "Lawful Good" },
		magicks: [],
		inventory: {
			platinum: 0, gold: 0, silver: 0, copper: 0, items: [],
			main_hand: "", off_hand: "", armor: [],
		},
		battles: 0,
	}));
	assert.ok(erika != null);
	assert.equal(erika.name, "Erika");
	assert.equal(erika.gender, "Non-Binary");
	assert.equal(erika.race!.name, "Human");
	assert.equal(erika.character_class!.getName(), "Paladin");
	assert.equal(erika.level, 1);
	// Old-save defaults: gate tile, no electrum, full paladin pools,
	// class starting spells.
	assert.equal(erika.townTile, "gate");
	assert.equal(erika.inventory.electrum, 0);
	assert.equal(erika.deepestFloor, 0);
	assert.equal(erika.bossesBeaten, 0);
	assert.equal(erika.innRoomAccess, false);
	assert.equal(erika.layOnHandsPool, -1);
	assert.deepEqual(erika.knownSpells, ["Cure Wounds"]);
	assert.deepEqual(erika.lookedTiles, []);
	assert.deepEqual(erika.visitedTiles, []);
	assert.deepEqual(erika.examinedTiles, []);

	assert.equal(Load.fromJson("not json"), null);
	assert.equal(Load.fromJson("{}"), null);
});

test("old save migrates electrum and town tile defaults", () =>
{
	const character = sampleCharacter();
	character.inventory.setCoins(new Coins(3, 2, 4, 5, 1));
	character.townTile = "square";
	const loaded = Load.fromJson(Save.toJson(character));
	assert.ok(loaded != null);
	assert.equal(loaded.inventory.electrum, 4);
	assert.equal(loaded.townTile, "square");
	// Strip the new fields: an old save loads with defaults.
	const oldJson = Save.toJson(character)
		.replace(/,\s*"electrum": 4/, "")
		.replace(/,\s*"town_tile": "square"/, "");
	const oldLoaded = Load.fromJson(oldJson);
	assert.ok(oldLoaded != null);
	assert.equal(oldLoaded.inventory.electrum, 0);
	assert.equal(oldLoaded.townTile, "gate");
	assert.equal(oldLoaded.inventory.gold, 5);
});

// ------------------------------------------------------------------
// Storage / manage saves
// ------------------------------------------------------------------

test("settings document via MemorySaveStorage", () =>
{
	const storage = new MemorySaveStorage();
	assert.equal(storage.readSettings(), null);
	const settings = JSON.stringify({
		measurements: "imperial", type_speed: 20, color: true, dynamic_text: true,
	}, null, 2);
	storage.writeSettings(settings);
	assert.equal(storage.readSettings(), settings);
	assert.equal(storage.backing.get("rpg:settings"), settings);
	// Overwriting keeps one document.
	storage.writeSettings("{}");
	assert.equal(storage.readSettings(), "{}");
});

test("manage-saves operations are scoped", () =>
{
	const storage = new MemorySaveStorage();
	storage.writeCharacter("Alice", "{}");
	storage.writeRun("Alice", "{}");
	storage.writeCharacter("Bob", "{}");
	storage.writeRun("Bob", "{}");
	storage.writeTown("{}");
	storage.writeSettings("keep");
	storage.writeNpc("npc-aaaa", "{}");
	storage.writeNpc("npc-bbbb", "{}");

	assert.deepEqual(storage.characterNames(), ["Alice", "Bob"]);
	assert.deepEqual(storage.charactersWithRuns(), ["Alice", "Bob"]);

	// Clear one run: character stays, other run stays.
	assert.ok(storage.clearRun("Alice"));
	assert.ok(storage.characterExists("Alice"));
	assert.ok(!storage.runExists("Alice"));
	assert.ok(storage.runExists("Bob"));
	assert.ok(!storage.clearRun("Alice"));

	// Delete a character: char + run go, town/settings/npcs stay.
	assert.ok(storage.deleteCharacter("Bob"));
	assert.ok(!storage.characterExists("Bob"));
	assert.ok(!storage.runExists("Bob"));
	assert.ok(storage.townExists());
	assert.equal(storage.readSettings(), "keep");
	assert.equal(storage.npcRegistryCount(), 2);
	assert.ok(!storage.deleteCharacter("Bob"));

	// Crafted names cannot escape the character documents.
	assert.ok(!storage.deleteCharacter("../settings"));
	assert.equal(storage.readSettings(), "keep");

	// Clear all runs counts what it cleared.
	storage.writeRun("Alice", "{}");
	storage.writeCharacter("Cara", "{}");
	storage.writeRun("Cara", "{}");
	assert.equal(storage.clearAllRuns(), 2);
	assert.deepEqual(storage.charactersWithRuns(), []);
	assert.deepEqual(storage.characterNames(), ["Alice", "Cara"]);

	// Reset town: only the town document goes.
	assert.ok(storage.resetTown());
	assert.ok(!storage.townExists());
	assert.equal(storage.readTown(), null);
	assert.ok(storage.characterExists("Alice"));
	assert.ok(!storage.resetTown());

	// NPC registry: ids, single delete, clear.
	assert.deepEqual(storage.npcIds(), ["npc-aaaa", "npc-bbbb"]);
	assert.equal(storage.readNpc("npc-aaaa"), "{}");
	assert.ok(storage.deleteNpc("npc-aaaa"));
	assert.ok(!storage.deleteNpc("npc-aaaa"));
	assert.equal(storage.clearNpcRegistry(), 1);
	assert.equal(storage.npcRegistryCount(), 0);
	assert.ok(storage.characterExists("Alice"));

	// Corrupt backups land under rpg:backup:... and overwrite.
	storage.backupCorrupt("town", null, "this is not json");
	assert.equal(storage.backing.get("rpg:backup:town:"), "this is not json");
	storage.backupCorrupt("town", null, "still not json");
	assert.equal(storage.backing.get("rpg:backup:town:"), "still not json");
	storage.backupCorrupt("character", "Alice", "{broken");
	assert.equal(storage.backing.get("rpg:backup:character:Alice"), "{broken");
});

test("character names sanitize like Java file names", () =>
{
	assert.equal(RunSave.fileBase("Erika"), "Erika");
	assert.equal(RunSave.fileBase("../../etc/passwd"), "___etc_passwd");
	assert.equal(RunSave.fileBase(""), "character");
	assert.equal(RunSave.fileBase("A B"), "A_B");
	assert.equal(RunSave.fileBase(null), "character");

	const storage = new MemorySaveStorage();
	storage.writeCharacter("A B", "{}");
	assert.deepEqual(storage.characterNames(), ["A_B"]);
	assert.equal(storage.readCharacter("A B"), "{}");
	assert.equal(storage.readCharacter("A_B"), "{}");
});

test("Save/Load/RunSave go through Storage.current", () =>
{
	const previous = Storage.current;
	const storage = new MemorySaveStorage();
	Storage.current = storage;
	try
	{
		const character = sampleCharacter();
		Save.Write(character, "Testa.char");
		assert.deepEqual(storage.characterNames(), ["Testa"]);
		const loaded = Load.Read("Testa.char");
		assert.ok(loaded != null);
		assert.equal(loaded.name, "Testa");
		assert.equal(Load.read("Nobody"), null);

		// Run document round trip through storage.
		const dungeon = new Dungeon();
		dungeon.width = 7;
		dungeon.height = 7;
		dungeon.floor = 2;
		dungeon.seed = 98765;
		const start = new Room(0, 1, 1);
		start.kind = (Room as unknown as { Kind: Record<string, Room["kind"]> }).Kind.START;
		start.exits = new Set([Direction.EAST]);
		start.visited = true;
		start.lootItems.push("Dagger");
		start.lootCoins = new Coins(42, 3, 1, 0, 0);
		const boss = new Room(1, 2, 1);
		boss.kind = (Room as unknown as { Kind: Record<string, Room["kind"]> }).Kind.BOSS;
		boss.exits = new Set([Direction.WEST]);
		boss.enemyName = "Boss";
		boss.enemyHp = 3;
		dungeon.rooms = [start, boss];
		dungeon.startId = 0;
		dungeon.bossId = 1;
		character.deepestFloor = 2;

		const run = RunSave.of(character, dungeon, start.id, start.id, false, Direction.WEST);
		run.write();
		assert.ok(RunSave.runExists("Testa"));
		const loadedRun = RunSave.read("Testa");
		assert.ok(loadedRun != null);
		assert.equal(loadedRun.seed, 98765);
		assert.equal(loadedRun.floor, 2);
		assert.equal(loadedRun.currentRoomId, start.id);
		assert.equal(loadedRun.enteredFrom, Direction.WEST);
		assert.equal(loadedRun.character.name, "Testa");
		assert.equal(loadedRun.character.deepestFloor, 2);
		assert.equal(loadedRun.dungeon.rooms.length, 2);
		assert.equal(loadedRun.dungeon.bossRoom()!.enemyHp, 3);
		assert.equal(loadedRun.dungeon.start()!.lootCoins.get(Coins.CP), 42);
		assert.equal(loadedRun.dungeon.start()!.lootCoins.get(Coins.SP), 3);
		assert.equal(loadedRun.dungeon.start()!.lootCoins.get(Coins.EP), 1);
		assert.deepEqual(loadedRun.dungeon.start()!.lootItems, ["Dagger"]);
		// Room graph shape: exits/kind survive as enum names in JSON.
		const runJson = JSON.parse(run.toJson());
		assert.equal(runJson.version, 1);
		assert.equal(runJson.entered_from, "WEST");
		assert.deepEqual(runJson.dungeon.rooms[0].exits, ["EAST"]);
		assert.equal(runJson.dungeon.rooms[0].kind, "START");
		assert.deepEqual(runJson.dungeon.rooms[0].loot_coins,
			{ copper: 42, silver: 3, electrum: 1, gold: 0, platinum: 0 });
		// Re-serializing the loaded run gives the same JSON.
		assert.equal(loadedRun.toJson(), run.toJson());

		// Permadeath deletes only this character + run.
		storage.writeCharacter("Other", "{}");
		storage.writeRun("Other", "{}");
		assert.ok(RunSave.deleteCharacterAndRun("Testa"));
		assert.ok(!storage.characterExists("Testa"));
		assert.ok(!storage.runExists("Testa"));
		assert.ok(storage.characterExists("Other"));
		assert.ok(storage.runExists("Other"));
	} finally
	{
		Storage.current = previous;
	}
});

test("LocalStorageSaveStorage uses rpg: keys over an injected backing", () =>
{
	const map = new Map<string, string>();
	const backing = {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => { map.set(key, value); },
		removeItem: (key: string) => { map.delete(key); },
		key: (index: number) => [...map.keys()][index] ?? null,
		get length() { return map.size; },
	};
	const storage = new LocalStorageSaveStorage(backing);
	storage.writeCharacter("Alice", "{}");
	storage.writeTown("{}");
	storage.writeSettings("{}");
	assert.deepEqual([...map.keys()].sort(),
		["rpg:char:Alice", "rpg:settings", "rpg:town"]);
	assert.deepEqual(storage.characterNames(), ["Alice"]);
	assert.ok(storage.townExists());
});

// ------------------------------------------------------------------
// Stat assignment (creation layer sanity)
// ------------------------------------------------------------------

test("stat assignment: point buy, auto-assign, names", () =>
{
	assert.equal(StatAssignment.pointBuyTotal([15, 14, 13, 12, 10, 8]), 27);
	assert.ok(StatAssignment.pointBuyValid([15, 14, 13, 12, 10, 8]));
	assert.ok(!StatAssignment.pointBuyValid([15, 15, 15, 15, 15, 15]));
	assert.equal(StatAssignment.pointBuyCost(16), -1);
	assert.equal(StatAssignment.statIndex("dex"), 1);
	assert.equal(StatAssignment.statIndex("Wisdom"), 4);
	assert.equal(StatAssignment.statIndex("6"), 5);
	assert.equal(StatAssignment.statIndex("luck"), -1);
	assert.equal(StatAssignment.modifierText(15), "+2");
	assert.equal(StatAssignment.modifierText(8), "-1");
	assert.equal(StatAssignment.describeArray([15, 8]), "15 (+2), 8 (-1)");

	const scores = StatAssignment.standardArray();
	const assigned = StatAssignment.autoAssign("Wizard", scores);
	assert.equal(assigned.get("intelligence"), 15);
	assert.equal(assigned.get("constitution"), 14);
	assert.ok(StatAssignment.consumesExactly(assigned, scores));
	assert.deepEqual([...assigned.keys()], StatAssignment.STATS);
});
