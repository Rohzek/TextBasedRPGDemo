import assert from "node:assert";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { Money } from "../src/game/character/Money.js";
import { characterSnapshot } from "../src/game/CharacterSnapshot.js";
import { Descriptions } from "../src/game/Descriptions.js";
import type { DungeonDescriptionState } from "../src/game/Descriptions.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Items } from "../src/game/items/Items.js";
import {
  buildPrompt, lightFact, narrate, narratorCacheEntries, validateReason,
} from "../src/game/narrator/Narrator.js";
import type { SceneFacts } from "../src/game/narrator/Narrator.js";
import { Town } from "../src/game/town/Town.js";
import { Combat } from "../src/game/Combat.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { Blacksmith } from "../src/game/town/Blacksmith.js";
import { rightPanelMode } from "../src/ui/TerminalIO.js";
import { Settings } from "../src/util/Settings.js";
import { isStandalone, nativeInvoke } from "../src/util/Standalone.js";
import { Rng } from "../src/util/Rng.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import type { ContextChoice, GameIO } from "../src/util/GameIO.js";

// 0.7.1: darkvision tiers, narrator light/interactable fencing,
// encumbrance cap, combat sheet panel, refined pricing,
// standalone detection, narrator cache persistence.

class ScriptedIO implements GameIO {
  lines: string[] = [];
  contextSeen: (ContextChoice[] | null)[] = [];
  combatPanelSeen: boolean[] = [];
  private inputs: string[];
  constructor(inputs: string[]) { this.inputs = [...inputs]; }
  async print(message: string): Promise<void> { this.lines.push(message); }
  async readLine(): Promise<string | null> {
    return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
  }
  clearScreen(): void {}
  setTitle(_title: string): void {}
  interactive(): boolean { return false; }
  setActions(_actions: string[]): void {}
  setContextChoices(choices: ContextChoice[] | null): void {
    this.contextSeen.push(choices);
  }
  setCombatPanel(active: boolean): void {
    this.combatPanelSeen.push(active);
  }
  transcript(): string { return this.lines.join("\n"); }
}

function character(race = "Human", name = "Testa"): Character {
  Rng.seed(11);
  const c = new Character();
  c.ChooseGender("female");
  c.ChooseName(name);
  c.ChooseRace(race);
  c.ChooseClass("Fighter");
  c.GenerateStats();
  c.setGod("Pelor");
  c.setAlignment("Lawful Good");
  c.grantStartingLoadout();
  return c;
}

function roomState(over: Partial<DungeonDescriptionState> = {}):
    DungeonDescriptionState {
  return {
    keyText: "A narrow chamber.|Dust hangs.", floor: 1, roomId: 3,
    kind: "EMPTY", feature: null, featureResolved: false,
    enemyAlive: false, boss: false, bossDefeated: false, mimic: false,
    npcKind: null, npcPresent: false, lootPresent: false,
    searched: false, dark: true, lit: false, ...over,
  };
}

test("darkvision races see dim; others pitch black", () => {
  for (const race of ["Dwarf", "Elf", "Gnome", "Half-Elf", "Half-Orc",
      "Tiefling"]) {
    assert.equal(character(race).hasDarkvision(), true, race);
  }
  for (const race of ["Human", "Halfling", "Dragonborn"]) {
    assert.equal(character(race).hasDarkvision(), false, race);
  }
  assert.equal(Descriptions.lightMode(roomState()), "pitch");
  assert.equal(Descriptions.lightMode(roomState({ darkvision: true })), "dim");
  assert.equal(Descriptions.lightMode(
    roomState({ darkvision: true, lit: true })), "lit");
  const dim = Descriptions.dungeonConcise(roomState({
    darkvision: true, enemyAlive: true, enemyName: "Kobold",
    lootPresent: true,
  }));
  assert.match(dim, /grey|outline/i);
  assert.match(dim, /kobold/i, "dim spots the enemy");
  assert.doesNotMatch(dim, /pitch dark/i);
  const pitch = Descriptions.dungeonConcise(roomState());
  assert.match(pitch, /pitch dark|Darkness, complete|No light|Black, wall/);
  const look = Descriptions.dungeonLook(roomState({ darkvision: true }));
  assert.match(look, /real light/i, "dim look admits search needs light");
});

test("dark room in play: elf navigates dim, search needs light", async () => {
  const c = character("Elf");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.dark = true;
  start.lit = false;
  start.hiddenItems = ["Torch"];
  const io = new ScriptedIO(["look around", "search", "quit"]);
  Storage.current = new MemorySaveStorage();
  Settings.aiNarrator = false;
  RPGGame.setIO(io);
  await new Exploration(io, c, dungeon, start.id, start.id, false).run();
  const text = io.transcript();
  assert.match(text, /darkvision|grey/i);
  assert.doesNotMatch(text, /pitch dark/i);
  assert.match(text, /fine-detail work|real light/i);
  assert.equal(start.searched, false, "dark search does not burn the search");
  assert.deepEqual(start.hiddenItems, ["Torch"], "hidden stays hidden");
});

test("dark room in play: human pitch black, enemy unnamed", async () => {
  const c = character("Human");
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.dark = true;
  start.lit = false;
  start.enemyName = "Kobold";
  start.enemyBaseName = "Kobold";
  start.enemyHp = 5;
  start.enemyMaxHp = 5;
  start.lootItems = ["Longsword"];
  const io = new ScriptedIO(["quit"]);
  Storage.current = new MemorySaveStorage();
  Settings.aiNarrator = false;
  RPGGame.setIO(io);
  await new Exploration(io, c, dungeon, start.id, start.id, false).run();
  const text = io.transcript();
  assert.match(text, /Something breathes in the dark/);
  assert.doesNotMatch(text, /You can see: Longsword/);
  const labels = io.contextSeen.flatMap(
    (choices) => (choices ?? []).map((choice) => choice.label));
  assert.ok(!labels.some((label) => /longsword/i.test(label)),
    "pitch-black rows do not leak loot names");
});

const darkFacts: SceneFacts = {
  key: "t-dark", place: "dungeon floor 1", kind: "dungeon room",
  canned: "Grey shapes: walls, a floor, small shapes of loot.",
  exits: ["north"], present: [], items: ["Cheese", "coins"],
  light: "darkvision-dim", features: [],
};

test("narrator prompt states light; validation fences it", () => {
  const prompt = buildPrompt(darkFacts);
  assert.match(prompt.user, /Light \(actual, obey exactly\): dark, seen only by darkvision/);
  assert.match(lightFact({ ...darkFacts, light: "pitch-black" }), /pitch black/);
  // Invented light sources in dim/pitch rooms are rejected.
  assert.match(validateReason(
    "Braziers gutter along the walls, their flames painting the stone.",
    darkFacts) ?? "", /invented light source/);
  assert.match(validateReason(
    "Glowing moss clings to the ceiling above the grey floor shapes.",
    darkFacts) ?? "", /invented light source/);
  assert.match(validateReason(
    "A sconce by the door throws a warm pool across the floor.",
    { ...darkFacts, light: "pitch-black" }) ?? "", /invented light source/);
  // Color and sight are fenced without real light.
  assert.match(validateReason(
    "The red banner hangs grey and still above the floor shapes here.",
    darkFacts) ?? "", /color "red"/);
  assert.match(validateReason(
    "You see a narrow room with walls on every side of you now.",
    { ...darkFacts, light: "pitch-black",
      canned: "Black, wall to wall, navigable only by touch." }) ?? "",
    /sight in pitch black/);
  // Honest dim narration passes.
  assert.equal(validateReason(
    "Grey outlines resolve into walls and a floor, with small shapes "
    + "lying where loot probably rests, detail lost to the dim.",
    darkFacts), null);
  // Lit rooms may dress with light sources.
  assert.equal(validateReason(
    "Braziers gutter along the walls, their flames painting the stone.",
    { ...darkFacts, light: "lit" }), null);
});

test("narrator validation fences invented interactables", () => {
  assert.match(validateReason(
    "An ornate chest sits in the corner beside the cheese and coins.",
    { ...darkFacts, light: "lit" }) ?? "", /invented interactable "chest"/);
  assert.equal(validateReason(
    "The chest sits in the corner beside the cheese and coins here.",
    { ...darkFacts, light: "lit", features: ["chest"] }), null);
  assert.equal(validateReason(
    "The chest sits in the corner beside the cheese and coins here.",
    { ...darkFacts, light: "lit",
      canned: "A chest, some cheese, and loose coins." }), null);
});

test("encumbrance: STR x 15 cap, refusal, sheet current/limit", async () => {
  const c = character("Human");
  c.stats.core.strength = 10;
  assert.equal(c.carryCapacityPounds(), 150);
  const before = c.carriedWeightPounds();
  assert.equal(c.canCarry(150 - before), true);
  assert.equal(c.canCarry(151 - before), false);
  const refusal = c.carryRefusal("Iron Breastplate", 200);
  assert.match(refusal ?? "", /Too heavy/);
  assert.match(refusal ?? "", /150 lb limit \(Strength x 15\)/);
  const snapshot = characterSnapshot(c);
  assert.equal(snapshot.carryCapacityPounds, 150);
  assert.match(snapshot.carryCapacity, /150 lb|68/);

  // Pickup refused past capacity; the item stays on the floor.
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  assert.ok(c.carriedWeightPounds() > 130);
  const dungeon = Dungeon.generate(4242n, 1);
  const start = dungeon.room(dungeon.startId)!;
  start.dark = false;
  start.lit = true;
  start.lootItems = ["Iron Kite Shield"];
  const io = new ScriptedIO(["take iron kite shield", "quit"]);
  Storage.current = new MemorySaveStorage();
  RPGGame.setIO(io);
  await new Exploration(io, c, dungeon, start.id, start.id, false).run();
  assert.match(io.transcript(), /Too heavy/);
  assert.deepEqual(start.lootItems, ["Iron Kite Shield"],
    "refused pickup stays put");
});

test("encumbrance: buying past capacity is refused, no charge", () => {
  const town = new Town();
  const c = character("Human");
  c.stats.core.strength = 3; // 45 lb cap
  for (let i = 0; i < 3; i++) {
    c.inventory.items.push(Items.byName("Iron Breastplate")!.copy());
  }
  c.inventory.gold = 500;
  const purseBefore = c.inventory.coins().totalCopper();
  const message = town.buyFromBen(c, "Iron Kite Shield");
  assert.match(message, /Too heavy/);
  assert.equal(c.inventory.coins().totalCopper(), purseBefore);
  assert.ok(!c.inventory.items.some((i) => i.name === "Iron Kite Shield"));
});

test("refined pricing: effective value in every shop", () => {
  const plus1 = Items.byName("Longsword+1")!;
  assert.equal(Items.effectiveValueGp(plus1), 165);
  assert.equal(Items.effectiveValueGp(Items.byName("Longsword+2")!), 615);
  assert.equal(Items.effectiveValueGp(Items.byName("Longsword")!), 15);
  assert.equal(Money.priceCopper(plus1), 16500);
  const town = new Town();
  // Rose: full effective value at neutral opinion (was 2 pp).
  assert.ok(town.buyPriceCopper(plus1) >= 16500);
  // Ben: 125% of effective; sell-back 60% -- no refine arbitrage.
  assert.equal(Blacksmith.sellPrice(plus1, 1), Math.ceil(16500 * 1.25));
  assert.ok((Blacksmith.buyPrice(plus1, 1) ?? 0) < 15000,
    "sell-back stays below the 150 gp refine cost");
  // Lawrence/Holo stay the cheap source: 70% of effective.
  assert.ok(town.marketPriceCopper(plus1) < town.buyPriceCopper(plus1));
  assert.ok(town.marketPriceCopper(plus1) >= Math.floor(16500 * 0.7),
    "duo price is 70% of effective value, opinion aside");
});

test("combat panel: sheet swaps in for combat, map returns", () => {
  assert.equal(rightPanelMode(true, false, false, true, true), "sheet");
  assert.equal(rightPanelMode(true, false, false, true, false), "map");
  assert.equal(rightPanelMode(true, true, false, true, true), "sheet",
    "combat wins over a map peek");
  assert.equal(rightPanelMode(true, false, false, false, true), "map",
    "no snapshot, no sheet");
});

test("combat panel hooks fire on enter and exit, throw included", async () => {
  const c = character("Human");
  c.health.max = 60;
  c.health.current = 60;
  c.inventory.items.push(Items.byName("Alchemist's Fire")!.copy());
  const io = new ScriptedIO(["run", "run", "run"]);
  RPGGame.setIO(io);
  Rng.seed(31);
  const fight = new Combat(io, c);
  fight.queuedThrow = "alchemist's fire";
  await fight.Encounter(TownNpc.ELIOR.toEnemy(52));
  assert.deepEqual(io.combatPanelSeen, [true, false]);
});

test("standalone detection uses Tauri internals", () => {
  const g = globalThis as Record<string, unknown>;
  assert.equal(isStandalone(), false);
  assert.equal(nativeInvoke(), null);
  g.__TAURI_INTERNALS__ = {
    invoke: async (cmd: string) => "ran:" + cmd,
  };
  try {
    assert.equal(isStandalone(), true);
    assert.ok(nativeInvoke() !== null);
  } finally {
    delete g.__TAURI_INTERNALS__;
  }
  assert.equal(isStandalone(), false);
});

test("narrator cache persists in the save and survives toggle off", async () => {
  const storage = new MemorySaveStorage();
  storage.writeNarratorCache(JSON.stringify({
    "keep|entry": "The forge glows in the same words as last time.",
  }));
  Storage.current = storage;
  Settings.aiNarrator = true;
  const facts: SceneFacts = {
    key: "keep|entry", place: "Forge", kind: "town",
    canned: "Authored forge text.", exits: [], present: [], items: [],
  };
  // Cache hit needs no engine and returns the saved words.
  assert.equal(await narrate(facts),
    "The forge glows in the same words as last time.");
  assert.ok(narratorCacheEntries().some(([key]) => key === "keep|entry"));
  // Toggle off: authored text, cache retained in the save.
  Settings.aiNarrator = false;
  assert.equal(await narrate(facts), "Authored forge text.");
  assert.match(storage.readNarratorCache() ?? "", /keep\|entry/);
  Settings.aiNarrator = false;
});
