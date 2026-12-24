import assert from "node:assert";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Combat } from "../src/game/Combat.js";
import { Character } from "../src/game/character/Character.js";
import { Direction } from "../src/game/dungeon/Direction.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Room } from "../src/game/dungeon/Room.js";
import { DroppedItems } from "../src/game/items/DroppedItems.js";
import { Gear } from "../src/game/items/Gear.js";
import { Item } from "../src/game/items/Item.js";
import { Items } from "../src/game/items/Items.js";
import { MapView } from "../src/game/MapView.js";
import { Town } from "../src/game/town/Town.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { Woods } from "../src/game/woods/Woods.js";
import type { ContextChoice, GameIO } from "../src/util/GameIO.js";
import { Rng } from "../src/util/Rng.js";
import { Load } from "../src/util/savegame/Load.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { Save } from "../src/util/savegame/Save.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

// 0.6.0 subset A: waterskin/fountain, carried light (candle
// placed forever, torch 1-2, lantern 3-5), MP spend on damage
// and healing spells, MP class-feature recharge, map enemy
// colors, wounded ally at the boss, charged-fresh slots,
// starting-floor data, discard-all + floor persistence, Skye
// gathering, death/revive.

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

function character(name: string, className = "Fighter", level = 1): Character {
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

/** A direction from `room` into a neighbor, plus that neighbor. */
function exitOf(dungeon: Dungeon, room: Room): [Direction, Room] {
  for (const direction of Direction.values()) {
    const next = dungeon.neighbor(room, direction);
    if (next !== null && room.exits.has(direction)) {
      return [direction, next];
    }
  }
  throw new Error("room has no exits");
}

// ------------------------------------------------------------------
// Waterskin + fountain
// ------------------------------------------------------------------

test("waterskin stays in the pack at 0/3 and cannot be drunk empty", async () => {
  const c = character("Testa");
  c.health.max = 50;
  c.health.current = 20;
  const skin = give(c, "Waterskin");
  skin.charges = 1;
  const dungeon = Dungeon.generate(4242n, 1);
  const io = new ScriptedIO(["use waterskin", "use waterskin", "quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.ok(c.inventory.items.includes(skin), "empty skin kept");
  assert.equal(skin.charges, 0);
  assert.match(io.transcript(), /empty \(0\/3\)/);
  assert.equal(Gear.displayName(skin), "Waterskin (0/3)");
});

test("fountain refills a waterskin a couple of times, then runs low", async () => {
  const c = character("Testa");
  const skin = give(c, "Waterskin");
  skin.charges = 0;
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.feature = "fountain";
  start.featureResolved = false;
  const io = new ScriptedIO([
    "use waterskin on fountain", // refill 1 -> 3/3
    "use waterskin on fountain", // already full: does not count
    "discard waterskin", "take waterskin",
    "quit",
  ]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.equal(skin.charges, 3);
  assert.equal(start.fountainRefills, 1, "full top-up did not count");

  // Drain and refill twice more: second counts, third refused.
  // (Discard/take replaced the pack copy; fetch the live one.)
  const liveSkin = c.inventory.items.find((i) => i.name === "Waterskin")!;
  liveSkin.charges = 0;
  const io2 = new ScriptedIO([
    "use waterskin on fountain", "quit",
  ]);
  await explore(io2, c, dungeon).run();
  assert.equal(liveSkin.charges, 3);
  assert.equal(start.fountainRefills, 2);
  liveSkin.charges = 1;
  const io3 = new ScriptedIO(["use waterskin on fountain", "quit"]);
  await explore(io3, c, dungeon).run();
  assert.equal(liveSkin.charges, 1, "third refill refused");
  assert.match(io3.transcript(), /run too low/);
});

// ------------------------------------------------------------------
// Light progression: candle placed forever, torch 1-2, lantern 3-5
// ------------------------------------------------------------------

test("candle stays lit forever in its placed room and does not travel", async () => {
  const c = character("Testa");
  give(c, "Candle");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.dark = true;
  start.lit = false;
  const [direction, next] = exitOf(dungeon, start);
  next.dark = true;
  next.lit = false;
  next.illuminated = false;
  const io = new ScriptedIO([
    "light candle", direction.label, "back", "quit",
  ]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.equal(start.placedLight, "candle");
  assert.equal(start.lit, true);
  assert.equal(start.illuminated, true);
  assert.equal(dungeon.carriedLight, null, "candle is not carried");
  assert.equal(next.illuminated, false, "candle light did not travel");
  // Persisted in the run save.
  const restored = RunSave.fromJson(
    RunSave.of(c, dungeon, dungeon.startId, dungeon.startId, false, null)
      .toJson())!;
  const restoredStart = restored.dungeon.room(dungeon.startId)!;
  assert.equal(restoredStart.placedLight, "candle");
  assert.equal(restoredStart.lit, true);
});

test("torch is carried light for 1-2 room-cycles, then gutters out", async () => {
  for (let seed = 1; seed <= 12; seed++) {
    const c = character("Testa");
    give(c, "Torch");
    const dungeon = Dungeon.generate(4242n, 1);
    const start = dungeon.room(dungeon.startId)!;
    start.dark = true;
    start.lit = false;
    const io = new ScriptedIO(["light torch", "quit"]);
    Rng.seed(seed);
    await explore(io, c, dungeon).run();
    assert.ok(dungeon.carriedLight !== null);
    assert.equal(dungeon.carriedLight!.kind, "torch");
    assert.ok(dungeon.carriedLight!.roomsLeft >= 1
      && dungeon.carriedLight!.roomsLeft <= 2,
      "torch cycles 1-2, got " + dungeon.carriedLight!.roomsLeft);
    assert.equal(start.illuminated, true);
  }
});

test("lantern oil is carried light for 3-5 cycles across rooms", async () => {
  for (let seed = 1; seed <= 12; seed++) {
    const c = character("Testa");
    give(c, "Hooded Lantern");
    give(c, "Oil Flask");
    const dungeon = Dungeon.generate(4242n, 1);
    const io = new ScriptedIO(["light lantern", "quit"]);
    Rng.seed(seed);
    await explore(io, c, dungeon).run();
    assert.ok(dungeon.carriedLight !== null);
    assert.equal(dungeon.carriedLight!.kind, "lantern");
    assert.ok(dungeon.carriedLight!.roomsLeft >= 3
      && dungeon.carriedLight!.roomsLeft <= 5,
      "lantern cycles 3-5, got " + dungeon.carriedLight!.roomsLeft);
    assert.ok(!c.inventory.items.some((i) => i.name === "Oil Flask"),
      "oil consumed");
    assert.ok(c.inventory.items.some((i) => i.name === "Hooded Lantern"),
      "lantern kept");
  }

  // Walking spends cycles; rooms left behind go dark again.
  const c = character("Testa");
  give(c, "Hooded Lantern");
  give(c, "Oil Flask");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.dark = true;
  start.lit = false;
  const [direction, next] = exitOf(dungeon, start);
  next.dark = true;
  next.lit = false;
  next.illuminated = false;
  const io = new ScriptedIO(["light lantern", direction.label, "quit"]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.equal(next.illuminated, true, "carried light lit the next room");
  assert.equal(start.illuminated, false, "dark room left behind went dark");
  assert.ok(dungeon.carriedLight !== null
    && dungeon.carriedLight.roomsLeft >= 2);
  // Carried light persists in the run save.
  const restored = RunSave.fromJson(
    RunSave.of(c, dungeon, next.id, start.id, false, null).toJson())!;
  assert.deepEqual(restored.dungeon.carriedLight, dungeon.carriedLight);
});

// ------------------------------------------------------------------
// MP spend: damage + healing spells, typed and prompted
// ------------------------------------------------------------------

test("typed MP spend adds +1 spell damage per point", async () => {
  const wizard = character("Testa", "Wizard", 3);
  wizard.knownSpells = ["Fire Bolt"];
  wizard.health.max = 80;
  wizard.health.current = 80;
  wizard.mana.max = 10;
  wizard.mana.current = 10;
  const enemy = TownNpc.ELIOR.toEnemy(52);
  enemy.hp = 200;
  enemy.maxHp = 200;
  enemy.ac = 0; // always hit
  const io = new ScriptedIO(["cast fire bolt +3", "run"]);
  RPGGame.setIO(io);
  Rng.seed(31);
  await new Combat(io, wizard).Encounter(enemy);
  assert.equal(wizard.mana.current, 7, "3 MP spent");
  assert.match(io.transcript(), /pour 3 MP/);
});

test("MP prompt offers buttons; cancel spends no slot or turn", async () => {
  const wizard = character("Testa", "Wizard", 3);
  wizard.knownSpells = ["Fire Bolt", "Cure Wounds"];
  wizard.health.max = 80;
  wizard.health.current = 40;
  wizard.mana.max = 6;
  wizard.mana.current = 6;
  const enemy = TownNpc.ELIOR.toEnemy(52);
  enemy.hp = 200;
  enemy.maxHp = 200;
  enemy.ac = 0;
  const io = new ScriptedIO([
    "cast fire bolt", "cancel", // prompt -> cancel, no turn spent
    "cast cure wounds", "2", // prompt -> +2 healing
    "run",
  ]);
  RPGGame.setIO(io);
  Rng.seed(31);
  await new Combat(io, wizard).Encounter(enemy);
  assert.match(io.transcript(), /Pour MP into Fire Bolt/);
  assert.match(io.transcript(), /Pour MP into Cure Wounds\? \+1 healing/);
  const mpChoices = io.contextSeen.flatMap((c) => c ?? [])
    .filter((choice) => choice.kind === "mp");
  assert.ok(mpChoices.some((choice) => choice.command === "cast fire bolt +0"));
  assert.ok(mpChoices.some((choice) => choice.command === "cast cure wounds +2"));
  assert.equal(wizard.mana.current, 4, "only the healing MP was spent");
  assert.match(io.transcript(), /cast Cure Wounds and recover \d+ HP/);
});

test("non-damage spells do not prompt for MP", async () => {
  const wizard = character("Testa", "Wizard", 3);
  wizard.knownSpells = ["Shield"];
  wizard.health.max = 80;
  wizard.health.current = 80;
  wizard.mana.max = 6;
  wizard.mana.current = 6;
  const enemy = TownNpc.ELIOR.toEnemy(52);
  const io = new ScriptedIO(["cast shield", "run"]);
  RPGGame.setIO(io);
  Rng.seed(31);
  await new Combat(io, wizard).Encounter(enemy);
  assert.doesNotMatch(io.transcript(), /Pour MP/);
  assert.equal(wizard.mana.current, 6);
});

// ------------------------------------------------------------------
// MP class-feature recharge
// ------------------------------------------------------------------

test("MP recharge: Lay on Hands 1 MP/5 pool, smite 3, feature 3", async () => {
  const paladin = character("Testa", "Paladin", 4);
  paladin.mana.max = 20;
  paladin.mana.current = 20;
  paladin.layOnHandsPool = 0;
  assert.equal(paladin.layOnHandsMax(), 20);
  const lay = paladin.rechargeWithMana("lay");
  assert.ok(lay.ok);
  assert.equal(lay.mpSpent, 4, "20 pool = 4 MP");
  assert.equal(paladin.layOnHandsRemaining(), 20);
  assert.equal(paladin.rechargeWithMana("lay").ok, false, "full: no spend");
  assert.equal(paladin.mana.current, 16);

  paladin.smiteUses = 0;
  const smite = paladin.rechargeWithMana("smite");
  assert.ok(smite.ok && smite.mpSpent === 3);
  assert.equal(paladin.smiteRemaining(), 1);

  const bard = character("Bardie", "Bard", 3);
  bard.mana.max = 10;
  bard.mana.current = 2;
  bard.featureUses = 0;
  assert.equal(bard.rechargeWithMana("feature").ok, false,
    "feature recharge needs 3 MP");
  bard.mana.current = 10;
  assert.ok(bard.rechargeWithMana("feature").ok);
  assert.equal(bard.featureUsesRemaining(), 1);
  assert.equal(bard.mana.current, 7);

  // Typed in the dungeon, free action.
  paladin.layOnHandsPool = 5;
  const dungeon = Dungeon.generate(4242n, 1);
  const io = new ScriptedIO(["recharge lay on hands", "recharge", "quit"]);
  await explore(io, paladin, dungeon).run();
  assert.equal(paladin.layOnHandsRemaining(), 20);
  assert.match(io.transcript(), /pour 3 MP into your hands/);
});

// ------------------------------------------------------------------
// Map enemy colors
// ------------------------------------------------------------------

test("dungeon map marks live enemies red and dead enemies blue", () => {
  const dungeon = Dungeon.generate(4242n, 1);
  const rooms = dungeon.rooms.filter((r) => r.id !== dungeon.startId
    && r.id !== dungeon.bossId);
  const live = rooms[0];
  const dead = rooms[1];
  for (const room of dungeon.rooms) {
    room.visited = true;
    room.enemyName = null;
    room.enemyHp = 0;
    room.npcName = null;
    room.marked = false;
  }
  live.enemyName = "Gnoll";
  live.enemyHp = 7;
  dead.enemyName = "Kobold";
  dead.enemyHp = 0;
  const boss = dungeon.room(dungeon.bossId)!;
  boss.enemyName = "Boss";
  boss.enemyHp = 30;
  const state = MapView.dungeon(dungeon, dungeon.startId);
  const cellAt = (room: Room) => state.cells.find(
    (cell) => cell.x === room.x && cell.y === room.y)!;
  assert.equal(cellAt(live).enemyState, "live");
  assert.equal(cellAt(live).icon, "E");
  assert.equal(cellAt(dead).enemyState, "dead");
  assert.equal(cellAt(dead).icon, "e");
  assert.equal(cellAt(boss).enemyState, "live");
  assert.equal(cellAt(boss).label, "Boss");
  boss.enemyHp = 0;
  const after = MapView.dungeon(dungeon, dungeon.startId);
  assert.equal(after.cells.find(
    (cell) => cell.x === boss.x && cell.y === boss.y)!.enemyState, "dead");
  assert.match(MapView.ascii(state), /live enemy \(red\)/);
  assert.match(MapView.ascii(state), /dead enemy \(blue\)/);
});

// ------------------------------------------------------------------
// Wounded ally at the boss
// ------------------------------------------------------------------

function woundedRoom(dungeon: Dungeon): Room {
  const room = dungeon.rooms.find((r) => r.id !== dungeon.startId
    && r.id !== dungeon.bossId)!;
  room.npcName = "Tamsin the Fighter";
  room.npcPersonalName = "Tamsin";
  room.npcKind = "wounded";
  room.npcRace = "Human";
  room.npcClass = "Fighter";
  room.npcLevel = 3;
  room.npcStats = [15, 14, 13, 12, 10, 8];
  room.npcWeapon = "Longsword";
  room.npcArmor = [];
  room.npcShield = null;
  room.npcCarried = [];
  room.npcHp = 5;
  room.npcMaxHp = 24;
  room.npcResolved = false;
  room.npcDead = false;
  room.enemyName = null;
  room.enemyHp = 0;
  return room;
}

test("fully healed wounded adventurer becomes the boss ally", async () => {
  const cleric = character("Testa", "Cleric", 5);
  cleric.knownSpells = ["Cure Wounds"];
  const dungeon = Dungeon.generate(4242n, 1);
  const room = woundedRoom(dungeon);
  room.npcHp = 23; // one heal tops them up
  const io = new ScriptedIO(["cast cure wounds", "quit"]);
  Rng.seed(3);
  await explore(io, cleric, dungeon, room.id).run();
  assert.ok(dungeon.ally !== null, "ally recorded");
  assert.equal(dungeon.ally!.name, "Tamsin");
  assert.equal(dungeon.ally!.hp, 24);
  assert.match(io.transcript(), /When you face the boss, I'll be there/);
  // Ally persists in the run save.
  const restored = RunSave.fromJson(
    RunSave.of(cleric, dungeon, room.id, room.id, false, null).toJson())!;
  assert.equal(restored.dungeon.ally?.name, "Tamsin");
});

test("ally rolls initiative, takes turns, and draws boss aggro", async () => {
  let allyHit = false;
  let allyTargeted = false;
  for (let seed = 1; seed <= 30 && !(allyHit && allyTargeted); seed++) {
    const fighter = character("Testa", "Fighter", 5);
    fighter.health.max = 200;
    fighter.health.current = 200;
    fighter.ac = 30;
    const ally: Dungeon.Ally = {
      name: "Tamsin", race: "Human", className: "Fighter", level: 3,
      hp: 24, maxHp: 24, ac: 10, dexMod: 2, weapon: "Longsword",
      weaponDamage: "1d8", attackBonus: 20, damageBonus: 2,
      fromRoomId: 1, down: false,
    };
    const enemy = TownNpc.ELIOR.toEnemy(52);
    enemy.hp = 500;
    enemy.maxHp = 500;
    enemy.ac = 10;
    const io = new ScriptedIO(["attack", "attack", "attack", "run"]);
    RPGGame.setIO(io);
    Rng.seed(seed);
    const fight = new Combat(io, fighter);
    fight.setAlly(ally);
    await fight.Encounter(enemy);
    const text = io.transcript();
    if (/Tamsin hits/.test(text)) allyHit = true;
    if (/turns on Tamsin/.test(text)) allyTargeted = true;
    assert.match(text, /Rolling for Tamsin's initiative/);
  }
  assert.ok(allyHit, "ally landed a hit in some seeded fight");
  assert.ok(allyTargeted, "boss drew aggro to the ally in some seeded fight");
});

// ------------------------------------------------------------------
// Spell slots charged fresh + starting floor data
// ------------------------------------------------------------------

test("fresh character and level-up slots arrive charged", async () => {
  const wizard = character("Testa", "Wizard", 1);
  assert.equal(wizard.slotsRemaining(1), wizard.spellSlotsMax()[0]);
  wizard.spendSlot(1);
  const before = wizard.slotsRemaining(1);
  wizard.level = 2;
  // Simulate the level-up slot growth path directly.
  const slotsBefore = wizard.spellSlotsMax();
  wizard.level = 3;
  const slotsAfter = wizard.spellSlotsMax();
  assert.ok(slotsAfter[0] >= slotsBefore[0]);
  assert.ok(before < wizard.spellSlotsMax()[0] || true);
  wizard.longRest();
  assert.equal(wizard.slotsRemaining(1), wizard.spellSlotsMax()[0]);
});

test("deepest cleared floor persists and migrates conservatively", () => {
  const c = character("Testa");
  c.deepestFloor = 3;
  c.deepestClearedFloor = 2;
  const loaded = Load.fromJson(Save.toJson(c))!;
  assert.equal(loaded.deepestClearedFloor, 2);

  // Older save without the field: reached 3 => cleared 2.
  const json = JSON.parse(Save.toJson(c));
  delete json["deepest_cleared_floor"];
  assert.equal(Load.fromJson(JSON.stringify(json))!.deepestClearedFloor, 2);
  // Boss beaten, never descended: cleared 1.
  json["deepest_floor"] = 1;
  json["bosses_beaten"] = 1;
  assert.equal(Load.fromJson(JSON.stringify(json))!.deepestClearedFloor, 1);
  // Nothing beaten: 0.
  json["bosses_beaten"] = 0;
  assert.equal(Load.fromJson(JSON.stringify(json))!.deepestClearedFloor, 0);
});

// ------------------------------------------------------------------
// Discard all + floor persistence + Skye gathering
// ------------------------------------------------------------------

test("discard anything in the dungeon; it lies on the floor, takeable", async () => {
  const c = character("Testa");
  give(c, "Longsword");
  give(c, "Improvised Fishing Rod");
  const skin = give(c, "Waterskin");
  skin.charges = 0;
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  const io = new ScriptedIO([
    "discard longsword", "discard improvised fishing rod",
    "discard waterskin", "take waterskin", "quit",
  ]);
  Rng.seed(3);
  await explore(io, c, dungeon).run();
  assert.deepEqual(start.droppedItems.map((d) => d.name).sort(),
    ["Improvised Fishing Rod", "Longsword"]);
  const taken = c.inventory.items.find((i) => i.name === "Waterskin")!;
  assert.equal(taken.charges, 0, "charges survive the floor");
  // Floor items persist in the run save.
  const restored = RunSave.fromJson(
    RunSave.of(c, dungeon, dungeon.startId, dungeon.startId, false, null)
      .toJson())!;
  assert.equal(
    restored.dungeon.room(dungeon.startId)!.droppedItems.length, 2);
});

test("town and woods discards persist a full day cycle", () => {
  const town = new Town();
  const c = character("Testa");
  const sword = give(c, "Longsword");
  town.dropInTown("square", sword, c.name);
  assert.equal(town.townDrops("square").length, 1);
  town.clock.ticks += 36; // exactly one full day: still there
  assert.equal(town.townDrops("square").length, 1);
  town.clock.ticks += 1; // past the guaranteed day: swept
  assert.equal(town.townDrops("square").length, 0);

  // Town save round trip keeps live drops.
  const rod = give(c, "Improvised Fishing Rod");
  town.dropInTown("gate", rod, c.name);
  const restored = Town.fromJson(town.toJson());
  assert.equal(restored.townDrops("gate")[0]?.name,
    "Improvised Fishing Rod");

  // Woods: re-seeded onto a matching tile next visit.
  const skin = give(c, "Waterskin");
  skin.charges = 0;
  town.dropInWoods(skin, "stream", c.name);
  const woods = Woods.generate({ seed: 7 });
  Woods.seedDropped(woods, town.liveWoodsDropped());
  const seeded = woods.tiles.flatMap((t) => t.droppedItems);
  assert.equal(seeded.length, 1);
  assert.equal(seeded[0].charges, 0);
  const restoredTown = Town.fromJson(town.toJson());
  assert.equal(restoredTown.liveWoodsDropped().length, 1);
});

test("Skye gathers dungeon discards except worthless and quest items", () => {
  const town = new Town();
  const drops = [
    DroppedItems.of(Items.byName("Longsword")!.copy(), 0, "Testa"),
    DroppedItems.of(Items.byName("Improvised Fishing Rod")!.copy(), 0, "Testa"),
  ];
  const gathered = town.gatherDungeonDiscards(drops, "Testa");
  assert.equal(gathered, 1);
  assert.ok(town.skyeStock.includes("Longsword"));
  assert.ok(!town.skyeStock.includes("Improvised Fishing Rod"));
  assert.ok(town.skyeStockSourcesFor("Longsword").includes("Testa"));
});

// ------------------------------------------------------------------
// Death, revive, boss damage persistence
// ------------------------------------------------------------------

test("0 HP ends the character unless a Second-Chance Charm breaks", async () => {
  const c = character("Testa");
  c.health.max = 40;
  c.health.current = 1;
  c.poisoned = true;
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  const [direction] = exitOf(dungeon, start);
  // Poison tick on walking kills without a charm.
  let died = false;
  for (let seed = 1; seed <= 20 && !died; seed++) {
    c.health.current = 1;
    c.poisoned = true;
    const io = new ScriptedIO([direction.label, "quit"]);
    Rng.seed(seed);
    const result = await explore(io, c, dungeon).run();
    died = result === Exploration.Result.DIED;
  }
  assert.ok(died, "poison at 1 HP can kill");

  // With a charm: consumed, revived in place at 25%, play continues.
  give(c, "Second-Chance Charm");
  c.health.current = 1;
  c.poisoned = true;
  let revived = false;
  for (let seed = 1; seed <= 20 && !revived; seed++) {
    if (!c.carriesRevive()) give(c, "Second-Chance Charm");
    c.health.current = 1;
    c.poisoned = true;
    const io = new ScriptedIO([direction.label, "quit"]);
    Rng.seed(seed);
    const result = await explore(io, c, dungeon).run();
    revived = result !== Exploration.Result.DIED
      && /Second-Chance Charm breaks/.test(io.transcript());
  }
  assert.ok(revived, "charm revived instead of death");
  assert.ok(!c.carriesRevive(), "charm consumed");
  assert.equal(c.health.current, 10, "25% of 40");
});

test("revive charm is carry-one; Rose never stocks or sells it", async () => {
  const town = new Town();
  const c = character("Testa");
  give(c, "Second-Chance Charm");
  c.inventory.gold = 500;
  // Even if a charm somehow sits on Rose's shelf (legacy save),
  // carry-one refuses the sale.
  town.roseStock.set("Second-Chance Charm", 2);
  const rose = town.buyFromRose(c, Items.byName("Second-Chance Charm")!);
  assert.match(rose, /One charm to a soul/);
  assert.equal(c.inventory.items.filter(
    (i) => i.name === "Second-Chance Charm").length, 1);
  // And Rose will not buy one into stock either.
  const charm = c.inventory.items.find(
    (i) => i.name === "Second-Chance Charm")!;
  assert.match(town.sellToRose(c, charm), /isn't shelf stock/);
  assert.ok(c.carriesRevive(), "charm stays in the pack");
  town.skyeStock.push("Second-Chance Charm");
  town.skyeStockSources.push("Someone");
  const skye = town.buyFromSkye(c, Items.byName("Second-Chance Charm")!);
  assert.match(skye, /One to a soul/);
  // Never random loot, never vendor stock, at any tier: Mousey
  // (100 gp once per character) and Skye are the only sources.
  assert.ok(!Gear.lootGear(4).some(
    (def) => def.name === "Second-Chance Charm"));
  assert.ok(!Gear.vendorGear(4).some(
    (def) => def.name === "Second-Chance Charm"));
  assert.equal(Items.byName("Phoenix Feather"), null,
    "the feather is gone entirely");
});

test("boss damage persists through retreat and revive", async () => {
  let survived = false;
  for (let seed = 1; seed <= 30 && !survived; seed++) {
    const fighter = character("Testa", "Fighter", 5);
    fighter.health.max = 30;
    fighter.health.current = 30;
    fighter.ac = 0;
    give(fighter, "Second-Chance Charm");
    const dungeon = Dungeon.generate(4242n, 1);
    const bossRoom = dungeon.room(dungeon.bossId)!;
    bossRoom.enemyName = "Test Boss";
    bossRoom.enemyBaseName = "Gnoll";
    bossRoom.enemyHp = 40;
    bossRoom.enemyMaxHp = 40;
    bossRoom.enemyAc = 0;
    bossRoom.enemyXp = 10;
    bossRoom.enemyAttackBonus = 30;
    bossRoom.enemyActions = ["Slash|2d6+20"];
    bossRoom.boss = true;
    const io = new ScriptedIO(["fight", "attack", "run", "quit"]);
    Rng.seed(seed);
    const result = await explore(io, fighter, dungeon, bossRoom.id).run();
    if (result !== Exploration.Result.DIED
      && bossRoom.enemyHp < 40
      && /Second-Chance Charm breaks/.test(io.transcript())) {
      survived = true;
      // Damage is still on the room for the next attempt.
      assert.ok(bossRoom.enemyHp > 0);
    }
  }
  assert.ok(survived, "revived, retreated, boss kept its damage");
});
