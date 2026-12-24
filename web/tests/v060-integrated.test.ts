import assert from "node:assert";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Gear } from "../src/game/items/Gear.js";
import { Item } from "../src/game/items/Item.js";
import { Items } from "../src/game/items/Items.js";
import { Town } from "../src/game/town/Town.js";
import { characterSnapshot } from "../src/game/CharacterSnapshot.js";
import { Inventory } from "../src/game/character/Inventory.js";
import { Shield } from "../src/game/items/Shield.js";
import type { ContextChoice, GameIO } from "../src/util/GameIO.js";
import { Rng } from "../src/util/Rng.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

// 0.6.0 integration (subset A + B unified): the Second-Chance
// Charm is the only revive item (Mousey 100 gp once per
// character + Skye's expensive restock; death paths revive in
// place at 25% HP; no Phoenix Feather, no Rose sale), tent and
// bedroll are separate once-per-run rests, one free throwable
// use opens combat, and sleeping/resting passes time through
// Town.onTimeAdvanced (restock, market duo, garden, discard
// expiry, carried-light burn).

class ScriptedIO implements GameIO {
  lines: string[] = [];
  actionsSeen: string[][] = [];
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
  setActions(actions: string[]): void {
    this.actionsSeen.push([...actions]);
  }
  setContextChoices(choices: ContextChoice[] | null): void {
    this.contextSeen.push(choices);
  }
  transcript(): string {
    return this.lines.join("\n");
  }
}

function character(name: string, className = "Fighter",
  level = 1): Character {
  Rng.seed(11);
  const c = new Character();
  c.ChooseGender("female");
  c.ChooseName(name);
  c.ChooseRace("Human");
  c.ChooseClass(className);
  c.GenerateStats();
  c.setGod("Pelor");
  c.setAlignment("Lawful Good");
  c.grantStartingLoadout();
  c.level = level;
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

function explore(io: ScriptedIO, c: Character, dungeon: Dungeon,
  roomId = dungeon.startId): Exploration {
  Storage.current = new MemorySaveStorage();
  RPGGame.setIO(io);
  return new Exploration(io, c, dungeon, roomId, roomId, false, null,
    dungeon.floor > 1);
}

function charms(c: Character): number {
  return c.inventory.items
    .filter((i) => i.name === "Second-Chance Charm").length;
}

// ------------------------------------------------------------------
// Tent AND bedroll: separate once-per-run uses, neither consumed
// ------------------------------------------------------------------

test("tent and bedroll rest separately, once each per run", async () => {
  const c = character("Testa");
  c.health.max = 100;
  c.health.current = 10;
  give(c, "Bedroll");
  give(c, "Tent");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.enemyName = null;
  start.enemyHp = 0;

  // Bare "rest" picks the tent first (it heals more: 75%).
  const io = new ScriptedIO(["rest", "quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.equal(dungeon.tentUsed, true);
  assert.equal(dungeon.bedrollUsed, false, "bedroll use untouched");
  assert.equal(c.health.current, 85);

  // Hurt again: the bedroll rest is still there (60%).
  c.health.current = 10;
  const io2 = new ScriptedIO(["rest bedroll", "quit"]);
  await explore(io2, c, dungeon).run();
  assert.equal(dungeon.bedrollUsed, true);
  assert.equal(c.health.current, 70);

  // Both spent: rest is refused, nothing consumed either time.
  c.health.current = 10;
  const io3 = new ScriptedIO(["rest", "rest tent", "quit"]);
  await explore(io3, c, dungeon).run();
  assert.equal(c.health.current, 10, "both rests spent");
  assert.ok(c.inventory.items.some((i) => i.name === "Tent"));
  assert.ok(c.inventory.items.some((i) => i.name === "Bedroll"));

  // Both flags persist in the .run save; older saves default.
  const saved = RunSave.of(c, dungeon, dungeon.startId,
    dungeon.startId, false, null);
  const restored = RunSave.fromJson(saved.toJson())!;
  assert.equal(restored.dungeon.tentUsed, true);
  assert.equal(restored.dungeon.bedrollUsed, true);
  const oldJson = JSON.parse(saved.toJson()) as Record<string, unknown>;
  const oldDungeon = oldJson["dungeon"] as Record<string, unknown>;
  delete oldDungeon["tent_used"];
  const migrated = RunSave.fromJson(JSON.stringify(oldJson))!;
  assert.equal(migrated.dungeon.tentUsed, false);
});

// ------------------------------------------------------------------
// Sleeping/resting passes time: light burn + discard expiry
// ------------------------------------------------------------------

test("dungeon rest burns carried light; placed light survives", async () => {
  const c = character("Testa");
  c.health.max = 100;
  c.health.current = 10;
  give(c, "Bedroll");
  give(c, "Tent");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.enemyName = null;
  start.enemyHp = 0;
  start.dark = true;
  start.lit = true;
  start.illuminated = true;
  start.carriedLit = true;
  dungeon.carriedLight = { kind: "torch", roomsLeft: 2 };

  // Half a day asleep: the torch gutters out, room goes dark.
  const io = new ScriptedIO(["rest bedroll", "quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.equal(dungeon.carriedLight, null, "torch burned out");
  assert.equal(start.illuminated, false);
  assert.match(io.transcript(), /burned down while you slept/);

  // A lantern loses 2 cycles instead of going out.
  c.health.current = 10;
  dungeon.carriedLight = { kind: "lantern", roomsLeft: 5 };
  const io2 = new ScriptedIO(["rest tent", "quit"]);
  await explore(io2, c, dungeon).run();
  assert.equal(dungeon.carriedLight?.roomsLeft, 3);
  assert.match(io2.transcript(), /lantern burned lower/);
});

test("time passing prunes town/woods discards via onTimeAdvanced", () => {
  const town = new Town();
  const dagger = Items.byName("Dagger")!.copy();
  town.dropInTown("market", dagger, "Testa");
  town.dropInWoods(Items.byName("Torch")!.copy(), "clearing", "Testa");
  assert.equal(town.droppedByTile.get("market")!.length, 1);
  assert.equal(town.woodsDropped.length, 1);
  // Within the guaranteed day cycle both persist.
  town.advanceTime(36);
  assert.equal(town.droppedByTile.get("market")!.length, 1);
  assert.equal(town.woodsDropped.length, 1);
  // Sleeping past the cycle sweeps them -- no take/look needed.
  town.sleepToDawn();
  town.sleepToDawn();
  assert.equal(town.droppedByTile.get("market")!.length, 0,
    "town discard expired while sleeping");
  assert.equal(town.woodsDropped.length, 0,
    "woods discard expired while sleeping");
});

test("sleeping fires restock, market duo, and garden readiness", () => {
  const town = new Town();
  town.home.owned = true;
  town.home.upgrades.garden = 1;
  // Plant, then sleep until the crop is ready by the clock.
  assert.match(town.plantCrop("berries"), /Planted/);
  const restocksBefore = town.restockCount;
  let duoSeen = false;
  for (let i = 0; i < 8; i++) {
    town.sleepToDawn();
    if (town.marketDuoPresent()) {
      duoSeen = true;
      assert.ok(town.marketStockNames().length > 0,
        "duo stock dealt on their day");
    }
  }
  assert.ok(duoSeen, "market duo arrived on an even day");
  assert.ok(town.restockCount > restocksBefore,
    "Rose restocked by the calendar while sleeping");
  const c = character("Testa");
  assert.match(town.harvestCrops(c), /Harvested/,
    "garden crop ready after sleeping");
});

// ------------------------------------------------------------------
// One free throwable use before combat starts
// ------------------------------------------------------------------

function enemyRoom(dungeon: Dungeon, hp: number) {
  const room = dungeon.room(dungeon.startId)!;
  room.enemyName = "Test Gnoll";
  room.enemyBaseName = "Gnoll";
  room.enemyHp = hp;
  room.enemyMaxHp = hp;
  room.enemyAc = -10; // throws always land in these tests
  room.enemyXp = 10;
  room.enemyAttackBonus = 0;
  room.enemyActions = ["Slash|1d2"];
  room.boss = false;
  room.mimic = false;
  return room;
}

test("free throw before combat can kill before initiative", async () => {
  const c = character("Testa");
  give(c, "Acid Vial");
  const dungeon = Dungeon.generate(4242n, 1);
  const room = enemyRoom(dungeon, 2);
  const io = new ScriptedIO(["throw acid vial", "quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  const text = io.transcript();
  assert.match(text, /free throw/);
  assert.ok(!/Rolling for/.test(text),
    "no initiative rolled: the throw ended it");
  assert.equal(room.enemyHp, 0);
  assert.match(text, /Acid eats into/);
});

test("free throw does not spend the first combat turn", async () => {
  let ok = false;
  for (let seed = 1; seed <= 30 && !ok; seed++) {
    const c = character("Testa", "Fighter", 5);
    c.health.max = 100;
    c.health.current = 100;
    give(c, "Acid Vial");
    const dungeon = Dungeon.generate(4242n, 1);
    const room = enemyRoom(dungeon, 60);
    const io = new ScriptedIO(
      ["throw acid vial", "attack", "run", "quit"]);
    Rng.seed(seed);
    await explore(io, c, dungeon).run();
    const text = io.transcript();
    const throwAt = text.indexOf("free throw");
    const initAt = text.indexOf("Rolling for");
    if (throwAt >= 0 && initAt > throwAt
      && room.enemyHp < 60
      && /What would you like to do/.test(text)) {
      // Throw resolved pre-initiative, then a normal player
      // turn still happened (the attack input was consumed).
      ok = true;
    }
  }
  assert.ok(ok, "throw first, initiative after, turn intact");
});

test("throw UI row only with a live non-mimic enemy present", async () => {
  const c = character("Testa");
  give(c, "Acid Vial");
  const dungeon = Dungeon.generate(4242n, 1);
  const room = enemyRoom(dungeon, 20);
  const io = new ScriptedIO(["quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  const choices = io.contextSeen.flatMap((x) => x ?? []);
  const row = choices.find((x) => x.command === "throw acid vial");
  assert.ok(row, "throw row offered pre-combat");
  assert.match(row!.label, /free/i);

  // No enemy: no throw row, and typed throw is refused safely.
  room.enemyHp = 0;
  room.enemyName = null;
  const io2 = new ScriptedIO(["throw acid vial", "quit"]);
  await explore(io2, c, dungeon).run();
  const choices2 = io2.contextSeen.flatMap((x) => x ?? []);
  assert.ok(!choices2.some((x) => x.command === "throw acid vial"));
  assert.ok(c.inventory.items.some((i) => i.name === "Acid Vial"),
    "vial kept when nothing to throw at");
});

// ------------------------------------------------------------------
// Carry-one guards on every B shop / merchant / duo path
// ------------------------------------------------------------------

test("carry-one charm guards inn, Ben, market duo, merchant", async () => {
  const town = new Town();
  const c = character("Testa");
  c.inventory.gold = 1000;
  give(c, "Second-Chance Charm");
  const charm = Items.byName("Second-Chance Charm")!;

  town.innFoodStock.set("Second-Chance Charm", 1);
  assert.match(town.buyFromInn(c, charm), /One charm to a soul/);
  assert.match(town.buyFromBen(c, charm), /One charm to a soul/);

  // Market duo: stock one on their day; still refused.
  while (!town.marketDuoPresent()) {
    town.advanceTime(36);
  }
  town.ensureMarketStock();
  town.marketStock.set("Second-Chance Charm", 1);
  assert.match(town.buyFromMarket(c, charm), /One charm to a soul/);
  assert.equal(charms(c), 1);

  // Dungeon merchant: stock stays in the pack, coin unspent.
  const dungeon = Dungeon.generate(4242n, 1);
  const room = dungeon.room(dungeon.startId)!;
  room.enemyName = null;
  room.enemyHp = 0;
  room.npcKind = "merchant";
  room.npcPersonalName = "Test Trader";
  room.npcName = "Test Trader";
  room.npcHp = 20;
  room.npcMaxHp = 20;
  room.npcStock = ["Second-Chance Charm"];
  const purseBefore = c.inventory.coins().totalCopper();
  const io = new ScriptedIO(["buy second-chance charm", "quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.match(io.transcript(), /One charm to a soul/);
  assert.equal(charms(c), 1);
  assert.deepEqual(room.npcStock, ["Second-Chance Charm"]);
  assert.equal(c.inventory.coins().totalCopper(), purseBefore);
});

test("charm sources are only Mousey once + Skye restock", () => {
  const town = new Town();
  const c = character("Testa");
  c.inventory.gold = 1000;
  // Mousey: 100 gp, once per character, carry-one.
  assert.match(town.donateForCharm(c), /Second-Chance Charm/);
  assert.equal(charms(c), 1);
  assert.match(town.donateForCharm(c), /Once/);
  // Lose it: Mousey does not repeat; Skye's restock is the way.
  c.inventory.items = c.inventory.items
    .filter((i) => i.name !== "Second-Chance Charm");
  assert.match(town.donateForCharm(c), /Once/);
  town.advanceTime(4 * 36);
  assert.equal(town.skyeStock
    .filter((n) => n === "Second-Chance Charm").length, 1);
  const price = town.skyePriceCopper(
    Items.byName("Second-Chance Charm")!);
  assert.ok(price >= 20000, "Skye's charm is expensive: " + price);
  town.buyFromSkye(c, Items.byName("Second-Chance Charm")!);
  assert.equal(charms(c), 1);
  // Revive in place at 25%: the unified death-path behavior.
  c.health.max = 40;
  c.health.current = 0;
  c.poisoned = true;
  assert.equal(c.tryRevive(), true);
  assert.equal(c.health.current, 10);
  assert.equal(c.poisoned, false);
  assert.equal(charms(c), 0, "charm consumed");
  c.health.current = 0;
  assert.equal(c.tryRevive(), false, "no charm, no revive");
});


// ------------------------------------------------------------------
// Shield AC tiers (Erika): material always matters, sheet is honest
// ------------------------------------------------------------------

test("shield effective AC: buckler 1/2/3, every size/material step +1", () => {
  const table: [string, number][] = [
    ["Wooden Buckler", 1], ["Leather Buckler", 2], ["Iron Buckler", 3],
    ["Wooden Heater Shield", 2], ["Leather Heater Shield", 3],
    ["Iron Heater Shield", 4],
    ["Wooden Kite Shield", 3], ["Leather Kite Shield", 4],
    ["Iron Kite Shield", 5],
    ["Wooden Greatshield", 4], ["Leather Greatshield", 5],
    ["Iron Greatshield", 6],
  ];
  for (const [name, eff] of table) {
    const shield = Items.byName(name) as Shield;
    assert.ok(shield instanceof Shield, name);
    assert.equal(shield.effectiveAc(), eff, name);
    // Equipped alone, the bonus is exactly the effective AC.
    assert.equal(Inventory.armorClassBonusOf([], shield), eff, name);
  }
  // No two same-size shields share an effective bonus, and
  // prices rise with material within each size.
  for (const size of ["Buckler", "Heater Shield", "Kite Shield",
    "Greatshield"]) {
    const row = ["Wooden", "Leather", "Iron"]
      .map((m) => Items.byName(m + " " + size) as Shield);
    assert.ok(row[0].effectiveAc() < row[1].effectiveAc()
      && row[1].effectiveAc() < row[2].effectiveAc(), size + " tiers");
    assert.ok(row[0].value < row[1].value
      && row[1].value < row[2].value, size + " prices");
  }
});

test("shield +N variants add their tier to effective AC and value", () => {
  for (const [name, eff] of [
    ["Wooden Buckler+1", 2], ["Leather Buckler+2", 4],
    ["Iron Buckler+3", 6], ["Wooden Greatshield+3", 7],
    ["Iron Greatshield+3", 9],
  ] as [string, number][]) {
    const shield = Items.byName(name) as Shield;
    assert.ok(shield instanceof Shield, name + " in catalog");
    assert.equal(shield.effectiveAc(), eff, name);
    assert.equal(Inventory.armorClassBonusOf([], shield), eff, name);
  }
  // Value doubles per refinement tier off the plain price.
  assert.equal((Items.byName("Iron Buckler+3") as Shield).value,
    (Items.byName("Iron Buckler") as Shield).value * 8);
  // Ali's enchants are weapons-only: no enchanted shields exist
  // and she refuses to enchant one.
  assert.equal(Items.byName("Flaming Iron Buckler"), null);
  const town = new Town();
  const c = character("Testa");
  c.inventory.gold = 1000;
  const shield = give(c, "Iron Buckler");
  assert.match(town.enchantWithAli(c, shield, "fire"),
    /blades, not luggage/);
});

test("character sheet displays shield effective AC", () => {
  const c = character("Testa");
  const shield = give(c, "Leather Buckler");
  c.inventory.equip(shield);
  const snap = characterSnapshot(c);
  assert.equal(snap.equipped.offHand?.kind, "shield");
  assert.equal(snap.equipped.offHand?.armorClass, 2);
  assert.equal(snap.equipped.offHand?.detail, "+2 AC (leather shield)");
  // Pack shields show the same honest number.
  give(c, "Iron Greatshield");
  const packShield = characterSnapshot(c).pack
    .find((i) => i.name === "Iron Greatshield");
  assert.equal(packShield?.detail, "+6 AC (iron shield)");
  // Total AC includes the full effective bonus.
  const bare = character("Testa");
  assert.equal(c.recalculateAC() - bare.recalculateAC(), 2);
});
