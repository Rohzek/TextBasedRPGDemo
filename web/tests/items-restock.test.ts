import assert from "node:assert";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Combat } from "../src/game/Combat.js";
import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Gear } from "../src/game/items/Gear.js";
import { Item } from "../src/game/items/Item.js";
import { Items } from "../src/game/items/Items.js";
import { Town } from "../src/game/town/Town.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import type { ContextChoice, GameIO } from "../src/util/GameIO.js";
import { Rng } from "../src/util/Rng.js";
import { Load } from "../src/util/savegame/Load.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { Save } from "../src/util/savegame/Save.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

// Gear/food catalog, Rose restock cadence, inn menu, bedroll/light.
// Rules and defaults: docs/ITEMS.md.

class ScriptedIO implements GameIO {
  lines: string[] = [];
  contextSeen: (ContextChoice[] | null)[] = [];
  private inputs: string[];

  constructor(inputs: string[]) {
    this.inputs = [...inputs];
  }

  async print(message: string): Promise<void> {
    this.lines.push(message);
  }

  async readLine(): Promise<string | null> {
    return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
  }

  clearScreen(): void {}
  setTitle(_title: string): void {}
  interactive(): boolean {
    return false;
  }
  setActions(_actions: string[]): void {}
  setContextChoices(choices: ContextChoice[] | null): void {
    this.contextSeen.push(choices);
  }
  transcript(): string {
    return this.lines.join("\n");
  }
}

function character(name: string): Character {
  Rng.seed(11);
  const c = new Character();
  c.ChooseGender("female");
  c.ChooseName(name);
  c.ChooseRace("Human");
  c.ChooseClass("Fighter");
  c.GenerateStats();
  c.setGod("Pelor");
  c.setAlignment("Lawful Good");
  c.grantStartingLoadout();
  return c;
}

function give(c: Character, name: string): Item {
  const item = Items.byName(name)!.copy();
  const charges = Gear.fullCharges(name);
  if (charges !== undefined) {
    item.charges = charges;
  }
  c.inventory.items.push(item);
  return item;
}

test("every gear def is in the catalog with a use; food is cheap and weak", () => {
  assert.ok(Gear.DEFS.length >= 40, "broad catalog: " + Gear.DEFS.length);
  for (const def of Gear.DEFS) {
    assert.ok(Items.byName(def.name) !== null, def.name + " in Items.ITEMS");
    assert.ok(def.detail.length > 0, def.name + " has a use detail");
    assert.ok(def.tier >= 1 && def.tier <= 4, def.name + " tiered");
  }
  const potion = Items.byName("Lesser Potion of Healing")!;
  for (const def of Gear.DEFS.filter((d) => d.kind === "food" || d.kind === "drink")) {
    const item = Items.byName(def.name)!;
    assert.ok(item.value < potion.value,
      def.name + " cheaper than a lesser potion");
  }
  // Vendor/loot pools are tiered and cumulative.
  assert.ok(Gear.vendorGear(1).every((d) => d.tier === 1));
  assert.ok(Gear.vendorGear(4).length > Gear.vendorGear(1).length);
  assert.ok(Gear.lootGear(1).some((d) => d.name === "Rations"));
  assert.ok(!Gear.lootGear(1).some((d) => d.name === "Antitoxin"));
});

test("Rose restocks by in-game days (2-4), not runs: clears sold stock, keeps till", () => {
  Rng.seed(7);
  const town = new Town();
  const testa = character("Testa");
  testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
  const sold = give(testa, "Greataxe");
  town.sellToRose(testa, sold);
  assert.ok(town.stockQuantity("Greataxe") >= 1);
  const till = town.roseTill.totalCopper();
  // Scheduled 2-4 days out from founding.
  assert.ok(town.nextRestockTick >= 2 * 36 && town.nextRestockTick <= 4 * 36,
    "first restock in 2-4 days: tick " + town.nextRestockTick);
  // Runs alone never turn the shelves over before the day comes.
  assert.equal(town.noteRunEnded(), false, "run: no turnover");
  assert.equal(town.noteRunEnded(), false, "second run: still no turnover");
  assert.equal(town.restockCount, 0);
  assert.ok(town.stockQuantity("Greataxe") >= 1, "stock untouched");
  // Time reaching the scheduled tick restocks.
  town.advanceTime(town.nextRestockTick - town.clock.ticks);
  assert.equal(town.restockCount, 1);
  assert.equal(town.pendingRestockNotice, true);
  assert.equal(town.stockQuantity("Greataxe"), 0,
    "sold-to-Rose items are cleared too");
  // Till preserved, plus the Greataxe's listed price if it rotated
  // out to an unseen customer during the days that passed.
  const tillGain = town.roseTill.totalCopper() - till;
  assert.ok(tillGain === 0
    || tillGain === town.buyPriceCopper(Items.byName("Greataxe")!),
    "till gain is rotation sale only: " + tillGain);
  assert.ok(town.stockQuantity("Rations") >= 4);
  assert.ok(town.stockQuantity("Torch") >= 3);
  assert.ok(town.stockNames().some((n) => n.includes("Potion of Healing")));
  assert.ok(town.stockNames().length >= 10, "broad finite shelves");
  for (const name of town.stockNames()) {
    assert.ok(town.stockQuantity(name) > 0, name + " finite positive");
  }
  assert.match(town.restockAnnouncement("Testa"), /caravan|turned|shelves/i);
  // Next turnover is again 2-4 days out.
  const gap = town.nextRestockTick - town.clock.ticks;
  assert.ok(gap >= 2 * 36 && gap <= 4 * 36, "next gap 2-4 days: " + gap);
});

test("new characters do not restock Rose; sleeping to dawn advances the clock", () => {
  Rng.seed(8);
  const town = new Town();
  assert.equal(town.noteCharacterSeen("Alpha"), false);
  assert.equal(town.noteCharacterSeen("Beta"), false);
  assert.equal(town.noteCharacterSeen("Gamma"), false);
  assert.equal(town.restockCount, 0, "new faces never turn shelves over");
  // Sleeping passes time and fires the restock when due.
  const before = town.clock.ticks;
  town.sleepToDawn();
  assert.ok(town.clock.ticks > before, "sleep advances clock");
  assert.equal(town.clock.phase(), "dawn");
  for (let i = 0; i < 5 && town.restockCount === 0; i++) {
    town.sleepToDawn();
  }
  assert.equal(town.restockCount, 1, "restock fires after enough nights");
});

test("inn menu: finite, buyable, refreshes on restock", () => {
  Rng.seed(9);
  const town = new Town();
  assert.ok(town.innFoodQuantity("Hearty Stew") >= 2, "stew always stocked");
  assert.ok(town.innFoodQuantity("Meat Pie") >= 2, "pie always stocked");
  const testa = character("Testa");
  testa.inventory.setCoins(new Coins(0, 0, 0, 10, 0));
  const before = town.innFoodQuantity("Hearty Stew");
  const till = town.innTill.totalCopper();
  const message = town.buyFromInn(testa, Items.byName("Hearty Stew")!);
  assert.match(message, /Hearty Stew/);
  assert.equal(town.innFoodQuantity("Hearty Stew"), before - 1);
  assert.ok(testa.inventory.items.some((i) => i.name === "Hearty Stew"));
  assert.ok(town.innTill.totalCopper() > till, "coins reach the inn till");
  // Sold out refuses.
  town.innFoodStock.set("Hearty Stew", 0);
  assert.match(town.buyFromInn(testa, Items.byName("Hearty Stew")!),
    /all out|sold out|none|gone/i);
  // Restock (by days) refreshes the menu.
  town.advanceTime(town.nextRestockTick - town.clock.ticks);
  assert.ok(town.innFoodQuantity("Hearty Stew") >= 2, "menu refreshed");
});

test("town save round-trips restock counters and inn menu; old saves migrate", () => {
  Rng.seed(10);
  const town = new Town();
  town.noteRunEnded();
  town.noteCharacterSeen("Alpha");
  const loaded = Town.fromJson(town.toJson());
  assert.equal(loaded.runsSinceRestock, 1);
  assert.equal(loaded.newCharactersSinceRestock, 1);
  assert.equal(loaded.innFoodQuantity("Hearty Stew"),
    town.innFoodQuantity("Hearty Stew"));

  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  delete json.runs_since_restock;
  delete json.new_characters_since_restock;
  delete json.restock_count;
  delete json.pending_restock_notice;
  delete json.inn_food_stock;
  delete json.inn_food_stock_max;
  const migrated = Town.fromJson(JSON.stringify(json));
  assert.equal(migrated.runsSinceRestock, 0);
  assert.ok(migrated.innFoodQuantity("Hearty Stew") >= 2,
    "old towns get a fresh menu");
});

test("charges and poison persist in character save; old strings load", () => {
  const testa = character("Testa");
  testa.inventory.items = [];
  const kit = give(testa, "Healer's Kit");
  kit.charges = 2;
  give(testa, "Rations");
  testa.poisoned = true;
  testa.poisonedWeapon = true;
  const loaded = Load.fromJson(Save.toJson(testa))!;
  const loadedKit = loaded.inventory.items
    .find((i) => i.name === "Healer's Kit")!;
  assert.equal(loadedKit.charges, 2);
  assert.equal(loaded.poisoned, true);
  assert.equal(loaded.poisonedWeapon, true);

  const json = JSON.parse(Save.toJson(testa)) as Record<string, unknown>;
  const inventory = json.inventory as Record<string, unknown>;
  inventory.items = ["Rations", "Torch"];
  delete json.poisoned;
  const old = Load.fromJson(JSON.stringify(json))!;
  assert.equal(old.inventory.items.length, 2);
  assert.equal(old.poisoned, false);
});

test("bedroll: 60% once per run, not consumed; torch lights; chalk marks", async () => {
  Storage.current = new MemorySaveStorage();
  const testa = character("Testa");
  testa.health.max = 100;
  testa.health.current = 10;
  give(testa, "Bedroll");
  give(testa, "Torch");
  give(testa, "Chalk");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.enemyName = null;
  start.enemyHp = 0;
  const io = new ScriptedIO(["rest", "rest", "light torch", "mark", "quit"]);
  RPGGame.setIO(io);
  Rng.seed(3);
  await new Exploration(io, testa, dungeon).run();
  assert.equal(testa.health.current, 70, "60% of 100, second rest refused");
  assert.equal(dungeon.bedrollUsed, true);
  assert.ok(testa.inventory.items.some((i) => i.name === "Bedroll"),
    "bedroll not consumed");
  assert.ok(!testa.inventory.items.some((i) => i.name === "Torch"),
    "torch consumed");
  assert.equal(start.lit, true);
  assert.equal(start.marked, true);

  // Run save persists bedroll + room flags.
  const saved = RunSave.of(testa, dungeon, dungeon.startId,
    dungeon.startId, false, null);
  const restored = RunSave.fromJson(saved.toJson())!;
  assert.equal(restored.dungeon.bedrollUsed, true);
  const restoredStart = restored.dungeon.room(restored.dungeon.startId)!;
  assert.equal(restoredStart.lit, true);
  assert.equal(restoredStart.marked, true);
});

test("bedroll refused with a live enemy in the room", async () => {
  Storage.current = new MemorySaveStorage();
  const testa = character("Testa");
  testa.health.max = 100;
  testa.health.current = 10;
  give(testa, "Bedroll");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.enemyName = "Gnoll";
  start.enemyHp = 5;
  const io = new ScriptedIO(["rest", "quit"]);
  RPGGame.setIO(io);
  Rng.seed(3);
  await new Exploration(io, testa, dungeon).run();
  assert.equal(testa.health.current, 10, "no rest beside a live enemy");
  assert.equal(dungeon.bedrollUsed, false);
});

test("combat heal popup includes food; heal rations eats it", async () => {
  const testa = character("Testa");
  testa.health.max = 60;
  testa.health.current = 20;
  testa.inventory.items = [];
  give(testa, "Rations");
  give(testa, "Rations");
  const io = new ScriptedIO(["heal rations", "run"]);
  RPGGame.setIO(io);
  Rng.seed(31);
  await new Combat(io, testa).Encounter(TownNpc.ELIOR.toEnemy(52));
  const first = io.contextSeen.find((c) => c !== null) as ContextChoice[];
  const food = first.find((c) => c.command === "heal rations");
  assert.ok(food, "food row in heal popup");
  assert.match(food.detail ?? "", /1d4/);
  assert.match(io.transcript(), /Rations|rations/, "rations eaten");
  assert.equal(
    testa.inventory.items.filter((i) => i.name === "Rations").length, 1);
});

test("throwing acid in combat spends the vial", async () => {
  const testa = character("Testa");
  testa.health.max = 200;
  testa.health.current = 200;
  testa.stats.core.dexterity = 30;
  testa.inventory.items = [];
  give(testa, "Acid Vial");
  const io = new ScriptedIO(["throw acid vial", "run"]);
  RPGGame.setIO(io);
  Rng.seed(31);
  await new Combat(io, testa).Encounter(TownNpc.ELIOR.toEnemy(52));
  assert.ok(!testa.inventory.items.some((i) => i.name === "Acid Vial"),
    "vial spent");
  assert.match(io.transcript(), /acid/i);
});
