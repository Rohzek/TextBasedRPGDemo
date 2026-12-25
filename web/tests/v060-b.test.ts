import assert from "node:assert";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Classes } from "../src/game/character/classes/Classes.js";
import { Proficiencies } from "../src/game/character/classes/Proficiencies.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Enchantments } from "../src/game/items/Enchantments.js";
import { Items } from "../src/game/items/Items.js";
import { Weapon } from "../src/game/items/Weapon.js";
import { Topic } from "../src/game/npc/Dialogue.js";
import { NpcSheet } from "../src/game/npc/NpcSheet.js";
import { Quests } from "../src/game/quest/Quests.js";
import { MarketPricing } from "../src/game/town/MarketPricing.js";
import { Town } from "../src/game/town/Town.js";
import { TownConversation } from "../src/game/town/TownConversation.js";
import { Situation, TownDialogue } from "../src/game/town/TownDialogue.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import type { GameIO } from "../src/util/GameIO.js";
import { JavaRandom } from "../src/util/JavaRandom.js";
import { Rng } from "../src/util/Rng.js";
import { Load } from "../src/util/savegame/Load.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { Save } from "../src/util/savegame/Save.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

// 0.6.0 subset B: Wickhin retraining, restock by days, Skye
// market-aware pricing, Ali elemental enchants, Lawrence/Holo
// market duo, dungeon merchant, Second-Chance Charm.

function hero(className = "Fighter", gold = 500): Character {
  Rng.seed(31);
  const c = new Character();
  c.ChooseGender("female");
  c.ChooseName("Testa");
  c.ChooseRace("Human");
  c.ChooseClass(className);
  c.GenerateStats();
  c.setAlignment("Neutral Good");
  c.setGod("Pelor");
  c.inventory.setCoins(new Coins(0, 0, 0, gold, 0));
  return c;
}

function scores(c: Character): number[] {
  const core = c.stats.core;
  return [core.strength, core.dexterity, core.constitution,
    core.intelligence, core.wisdom, core.charisma];
}

// ------------------------------------------------------------------
// Wickhin
// ------------------------------------------------------------------

test("Wickhin: they/them, sheet, dialogue explains health intention", () => {
  const wickhin = TownNpc.WICKHIN;
  assert.equal(wickhin.pronouns(), "they/them");
  assert.equal(TownNpc.byName("Wickhin"), wickhin);
  const sheet = wickhin.sheet(wickhin.maxHp, 0);
  assert.match(sheet, /Pronouns: they\/them/);
  assert.match(sheet, /Wizard/);
  const town = new Town();
  assert.equal(town.wickhinHere("retrain-shop"), true);
  assert.equal(town.wickhinHere("shop"), false);
  assert.ok(town.layout.positions["retrain-shop"] != null,
    "fresh town includes retrain shop");
  const line = TownDialogue.line(wickhin, Situation.TALK, town, "Testa");
  assert.match(line, /health stays exactly as it is/i);
  const greeting = TownConversation.greeting(wickhin, town, hero(), 1, false);
  assert.match(greeting, /health/i);
});

test("Wickhin migration: existing town gains only the shop; legacy waits", () => {
  const town = new Town();
  const before = JSON.parse(JSON.stringify(town.layout.positions)) as
    Record<string, { x: number; y: number }>;
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  json["version"] = 9;
  delete json["wickhin_till"];
  delete json["pending_retrain_notice"];
  delete (json["npcs"] as Record<string, unknown>)["Wickhin"];
  delete ((json["layout"] as Record<string, unknown>)["positions"] as
    Record<string, unknown>)["retrain-shop"];
  const migrated = Town.fromJson(JSON.stringify(json));
  assert.equal(migrated.pendingRetrainNotice, true);
  assert.equal(migrated.featuresUpdated, true);
  assert.ok(migrated.layout.positions["retrain-shop"] != null);
  for (const [id, pos] of Object.entries(before)) {
    if (id === "retrain-shop") continue;
    assert.deepEqual(migrated.layout.positions[id], pos,
      id + " unchanged by Wickhin migration");
  }
  assert.equal(migrated.canEnterTile("retrain-shop"), true);
  assert.equal(migrated.alive(TownNpc.WICKHIN), true);
  assert.equal(JSON.parse(migrated.toJson())["version"], 10);

  // Legacy (pre-feature-update) town: shop parked, not enterable,
  // until updateTownFeatures.
  const legacyJson = JSON.parse(town.toJson()) as Record<string, unknown>;
  legacyJson["version"] = 7;
  delete legacyJson["features_updated"];
  delete legacyJson["layout"];
  const legacy = Town.fromJson(JSON.stringify(legacyJson));
  assert.equal(legacy.featuresUpdated, false);
  assert.equal(legacy.canEnterTile("retrain-shop"), false);
  assert.equal(legacy.wickhinServicesAvailable(), false);
  const c = hero();
  assert.match(legacy.retrainClass(c, "Wizard"), /no retraining shop/i);
  assert.equal(c.inventory.coins().totalCopper(), 50000, "no charge");
  legacy.updateTownFeatures();
  assert.equal(legacy.canEnterTile("retrain-shop"), true);
  assert.equal(legacy.wickhinServicesAvailable(), true);
  assert.match(Town.FEATURE_UPDATE_TEXT, /Wickhin \(they\/them\)/);
});

test("retrain class: couple gp, keeps level/xp/items/money/health", () => {
  const town = new Town();
  const c = hero("Fighter");
  c.level = 4;
  c.experience = 2700;
  c.health.current = 7;
  c.health.max = 33;
  c.inventory.items.push(Items.byName("Rations")!.copy());
  c.inventory.main_hand = Items.byName("Greataxe")!.copy();
  const purseBefore = c.inventory.coins().totalCopper();
  const wickhinBefore = town.wickhinTill.totalCopper();
  const fee = town.retrainFeeCopper();
  assert.equal(fee, 200, "a couple of gold at neutral opinion");
  const message = town.retrainClass(c, "Wizard");
  assert.match(message, /health exactly as it was: 7\/33/);
  assert.equal(c.className(), "Wizard");
  assert.equal(c.level, 4);
  assert.equal(c.experience, 2700);
  assert.equal(c.health.current, 7, "health current untouched");
  assert.equal(c.health.max, 33, "health max not recalculated");
  assert.equal(c.inventory.coins().totalCopper(), purseBefore - fee);
  assert.equal(town.wickhinTill.totalCopper(), wickhinBefore + fee);
  assert.ok(c.inventory.items.some((i) => i.name === "Rations"));
  // Greataxe is illegal for a wizard: back in the pack, not deleted.
  assert.ok(c.inventory.items.some((i) => i.name === "Greataxe"));
  assert.equal(c.character_class?.getAlignment()?.name, "Neutral Good");
  assert.equal(c.character_class?.getGod()?.name, "Pelor");
  assert.ok(town.opinion(TownNpc.WICKHIN) > 0, "fondness grows");
  // Same class and Merchant refused without charge.
  const purse = c.inventory.coins().totalCopper();
  assert.match(town.retrainClass(c, "Wizard"), /already a Wizard/);
  assert.match(town.retrainClass(c, "Merchant"), /not a road|Merchant is a life/);
  assert.equal(c.inventory.coins().totalCopper(), purse);
  assert.ok(!Town.retrainableClasses().includes("Merchant"));
  assert.equal(Town.retrainableClasses().length, 12);
});

test("retrain to caster rerolls low mana; known spells kept + starting", () => {
  const town = new Town();
  const c = hero("Fighter");
  c.mana.current = 0;
  c.mana.max = 0;
  c.knownSpells = ["Cure Wounds"];
  town.retrainClass(c, "Wizard");
  assert.ok(c.mana.max >= 1, "mana max rerolled up");
  assert.equal(c.mana.current, c.mana.max, "mana refilled");
  assert.ok(c.knownSpells.includes("Cure Wounds"), "known spells kept");
  assert.ok(c.knownSpells.length > 1, "starting spells merged");
});

test("ability shuffle: couple gp, same six scores, health untouched", () => {
  const town = new Town();
  const c = hero();
  c.stats.core.strength = 15;
  c.stats.core.dexterity = 14;
  c.stats.core.constitution = 13;
  c.stats.core.intelligence = 12;
  c.stats.core.wisdom = 10;
  c.stats.core.charisma = 8;
  c.health.current = 5;
  c.health.max = 20;
  const purseBefore = c.inventory.coins().totalCopper();
  Rng.seed(99);
  const message = town.shuffleAbilities(c);
  assert.match(message, /same six numbers/);
  assert.deepEqual([...scores(c)].sort((a, b) => a - b),
    [8, 10, 12, 13, 14, 15], "multiset preserved");
  assert.equal(c.health.current, 5);
  assert.equal(c.health.max, 20);
  assert.equal(c.inventory.coins().totalCopper(), purseBefore - 200);
});

test("Wickhin/Lawrence/Holo quest-ish fondness: civic templates exist", () => {
  // Force-refresh the civic board many times; new givers appear.
  const town = new Town();
  const givers = new Set<string>();
  for (let i = 0; i < 40; i++) {
    Quests.refreshBoard(town, "civic");
    for (const q of Quests.postings(town, "civic")) givers.add(q.giver);
  }
  assert.ok(givers.has("Wickhin"), "Wickhin posts: " + [...givers].join(","));
  assert.ok(givers.has("Lawrence") || givers.has("Holo"),
    "duo posts: " + [...givers].join(","));
});

// ------------------------------------------------------------------
// Restock by days + Rose rotation + sleep
// ------------------------------------------------------------------

test("Rose sells player-sold items over time steps; till += listed price", () => {
  Rng.seed(5);
  const town = new Town();
  const c = hero();
  const axe = Items.byName("Greataxe")!.copy();
  c.inventory.items.push(axe);
  town.sellToRose(c, axe);
  assert.equal(town.rosePlayerSold.filter((n) => n === "Greataxe").length, 1);
  const stockBefore = town.stockQuantity("Greataxe");
  const tillBefore = town.roseTill.totalCopper();
  const listed = town.buyPriceCopper(Items.byName("Greataxe")!);
  // Advance phase-steps until it rotates out (1-in-8 each step;
  // bounded well before the first restock clears shelves).
  let sold = 0;
  for (let i = 0; i < 200 && sold === 0; i++) {
    sold = town.rotateRosePlayerSold();
  }
  assert.equal(sold, 1, "rotated out eventually");
  assert.equal(town.stockQuantity("Greataxe"), stockBefore - 1);
  assert.equal(town.roseTill.totalCopper(), tillBefore + listed);
  assert.equal(town.rosePlayerSold.length, 0);
  // Buying back removes the marker.
  const c2 = hero();
  const dagger = Items.byName("Dagger")!.copy();
  c2.inventory.items.push(dagger);
  town.sellToRose(c2, dagger);
  assert.ok(town.rosePlayerSold.includes("Dagger"));
  town.buyFromRose(c2, Items.byName("Dagger")!);
  assert.ok(!town.rosePlayerSold.includes("Dagger"));
});

test("restock tier tied to dungeon wins (shipments), schedule 2-4 days", () => {
  Rng.seed(6);
  const town = new Town();
  town.shipmentsDelivered = 3;
  town.advanceTime(town.nextRestockTick - town.clock.ticks);
  assert.equal(town.restockCount, 1);
  // Tier-3 shelves are broader than tier-1 basics.
  assert.ok(town.stockNames().length >= 10);
  const gap = town.nextRestockTick - town.clock.ticks;
  assert.ok(gap >= 72 && gap <= 144, "next restock 2-4 days: " + gap);
});

test("sleep/rest passes time: inn-style sleepToDawn, home rest, garden", () => {
  const town = new Town();
  town.advanceTime(30); // night of day 1
  const dayBefore = town.clock.day();
  const steps = town.sleepToDawn();
  assert.ok(steps >= 1);
  assert.equal(town.clock.phase(), "dawn");
  assert.equal(town.clock.day(), dayBefore + 1);
  // Sleeping at dawn sleeps the full day (time always passes).
  const steps2 = town.sleepToDawn();
  assert.equal(steps2, 36);
  // Home rest also advances to dawn through the same funnel.
  town.home.owned = true;
  const c = hero();
  c.health.current = 1;
  const before = town.clock.ticks;
  const rested = town.restAtHome(c);
  assert.equal(rested.ok, true);
  assert.ok(town.clock.ticks > before, "home rest advances clock");
  assert.equal(town.clock.phase(), "dawn");
});

// ------------------------------------------------------------------
// Skye market-aware pricing (generic)
// ------------------------------------------------------------------

test("MarketPricing generic: undercut in-stock, gouge rare/quest, cap", () => {
  const Quote = MarketPricing.Quote;
  const dagger = Items.byName("Dagger")!;
  const quotes = [
    new Quote("rose", "Dagger", 200, 3),
    new Quote("future-shop", "Dagger", 150, 1),
    new Quote("skye", "Dagger", 9999, 1),
    new Quote("rose", "Longsword", 1500, 0), // sold out: ignored
  ];
  // Cheapest replacement elsewhere is the future shop's 150.
  assert.equal(MarketPricing.secondHandPriceCopper(dagger, "skye", quotes, false),
    Math.floor(150 * 0.9));
  // Unavailable ordinary: 150% catalog (Dagger 2 gp).
  assert.equal(MarketPricing.secondHandPriceCopper(dagger, "skye", [], false), 300);
  // Quest: 300%.
  assert.equal(MarketPricing.secondHandPriceCopper(dagger, "skye", [], true), 600);
  // Rare (+3): 250% of effective value (0.7.1: base + cumulative
  // refine costs = 15 + 150 + 450 + 1350 = 1965 gp, not the
  // 30 gp catalog token).
  const rare = Items.byName("Longsword+3")!;
  assert.equal(MarketPricing.isRare(rare), true);
  assert.equal(Items.effectiveValueGp(rare), 1965);
  assert.equal(MarketPricing.secondHandPriceCopper(rare, "skye", [], false),
    Math.round(1965 * 100 * 2.5));
  // Cap: never above 3x replacement cost.
  const cheap = [new Quote("rose", "Dagger", 100, 1)];
  assert.ok(MarketPricing.secondHandPriceCopper(dagger, "skye", cheap, true) <= 300);
});

test("Skye prices against all current shops via marketQuotes", () => {
  const town = new Town();
  const shops = new Set(town.marketQuotes().map((q) => q.shop));
  assert.ok(shops.has("rose"));
  assert.ok(shops.has("ben"), "Ben's always-in-stock rack quotes");
  // Ben stocks iron gear always: Skye undercuts Ben for a Longsword
  // if Rose lacks one, else undercuts Rose -- either way below Ben.
  const sword = Items.byName("Longsword")!;
  assert.ok(town.skyePriceCopper(sword) < Math.round(sword.value * 100 * 1.25));
});

// ------------------------------------------------------------------
// Ali elemental enchants
// ------------------------------------------------------------------

test("Ali enchants any +N at Ben-like prices; catalog + save persist", () => {
  const town = new Town();
  const c = hero("Fighter", 10000);
  const sword = Items.byName("Longsword+3")!.copy();
  c.inventory.main_hand = sword;
  const cost = Enchantments.costCopper(sword)!;
  assert.equal(cost, 405000, "Longsword+3: 150gp x3^3");
  const purseBefore = c.inventory.coins().totalCopper();
  const message = town.enchantWithAli(c, sword, "fire");
  assert.match(message, /Flaming Longsword\+3/);
  assert.equal(c.inventory.main_hand.name, "Flaming Longsword+3",
    "equipped slot kept");
  assert.equal(c.inventory.coins().totalCopper(), purseBefore - cost);
  assert.equal(Enchantments.of(c.inventory.main_hand)?.damageType, "fire");
  // Same element refused free; replacing element works.
  const purse = c.inventory.coins().totalCopper();
  assert.match(town.enchantWithAli(c, c.inventory.main_hand, "flaming"),
    /already/i);
  assert.equal(c.inventory.coins().totalCopper(), purse);
  town.enchantWithAli(c, c.inventory.main_hand, "ice");
  assert.equal(c.inventory.main_hand.name, "Frost Longsword+3");
  // Plain weapon: floor price.
  const dagger = Items.byName("Dagger")!.copy();
  c.inventory.items.push(dagger);
  assert.equal(Enchantments.costCopper(dagger), 10000, "100 gp floor");
  town.enchantWithAli(c, dagger, "storm");
  assert.ok(c.inventory.items.some((i) => i.name === "Storm Dagger"));
  // Catalog variants exist for every element/tier; name-only save.
  for (const name of ["Flaming Dagger", "Frost Longsword+2",
    "Storm Greataxe+1", "Acid Rapier+3"]) {
    const item = Items.byName(name);
    assert.ok(item instanceof Weapon, name + " in catalog");
    assert.ok(Enchantments.of(item!) !== null, name + " enchanted");
  }
  const loaded = Load.fromJson(Save.toJson(c))!;
  assert.equal(loaded.inventory.main_hand.name, "Frost Longsword+3");
  assert.ok(loaded.inventory.items.some((i) => i.name === "Storm Dagger"));
  // Proficiency classification strips the element prefix.
  assert.equal(Proficiencies.baseWeaponName("Flaming Longsword+2"),
    "longsword");
  assert.match(Proficiencies.describe("Merchant"), /NPC-only/);
});

test("Ben can still refine an enchanted weapon", () => {
  const town = new Town();
  const c = hero("Fighter", 10000);
  const sword = Items.byName("Flaming Longsword")!.copy();
  c.inventory.items.push(sword);
  const message = town.refineWithBen(c, sword);
  assert.match(message, /Flaming Longsword\+1/);
  assert.ok(c.inventory.items.some((i) => i.name === "Flaming Longsword+1"));
});

// ------------------------------------------------------------------
// Lawrence & Holo + Merchant class
// ------------------------------------------------------------------

test("Merchant is NPC-only: not player-selectable, sheet + proficiencies", () => {
  assert.ok(!Classes.CLASSES.some((cls) => cls.getName() === "Merchant"));
  assert.ok(!NpcSheet.CLASSES.includes("Merchant"));
  assert.deepEqual(NpcSheet.NPC_ONLY_CLASSES, ["Merchant"]);
  const sheet = NpcSheet.generate(2, new JavaRandom(42), "Merchant");
  assert.equal(sheet.className, "Merchant");
  assert.match(sheet.abilitiesText(), /NPC-only/);
  assert.match(sheet.sheet(sheet.maxHp, 0), /Merchant/);
});

test("Lawrence he/him + Holo she/her: duo every couple days, cheap, flavor", () => {
  assert.equal(TownNpc.LAWRENCE.pronouns(), "he/him");
  assert.equal(TownNpc.HOLO.pronouns(), "she/her");
  assert.match(TownNpc.LAWRENCE.sheet(TownNpc.LAWRENCE.maxHp, 0), /Merchant/);
  assert.match(TownNpc.HOLO.sheet(TownNpc.HOLO.maxHp, 0), /Merchant/);
  const town = new Town();
  assert.equal(town.clock.day(), 1);
  assert.equal(town.marketDuoPresent(), false, "day 1: shuttered");
  assert.equal(town.daysUntilMarket(), 1);
  town.sleepToDawn(); // day 2
  assert.equal(town.marketDuoPresent(), true, "day 2: stalls open");
  assert.equal(town.marketDuoHere("market"), true);
  town.ensureMarketStock();
  assert.ok(town.marketStock.size >= 5, "finite cheap stock dealt");
  // Cheap: 70% catalog before opinion.
  const rations = Items.byName("Rations")!;
  assert.ok(town.marketStockQuantity("Rations") > 0);
  assert.equal(town.marketPriceCopper(rations),
    Math.ceil(rations.value * 100 * 0.7 - 1e-9));
  // Higher-tier showpieces can appear before Rose unlocks them.
  const names = [...town.marketStock.keys()];
  assert.ok(names.length >= 5);
  // Foreign currency flavor names one of the four.
  const flavors = names.map((n) => town.foreignPriceFlavor(Items.byName(n)!));
  assert.ok(flavors.every((f) => /Lumione|Limar|Trenni|Trie/.test(f)),
    flavors.join(" | "));
  // Trade works and opinion/fondness moves.
  const c = hero();
  const purseBefore = c.inventory.coins().totalCopper();
  const bought = town.buyFromMarket(c, rations);
  assert.match(bought, /Rations/);
  assert.ok(c.inventory.coins().totalCopper() < purseBefore);
  assert.ok(c.inventory.items.some((i) => i.name === "Rations"));
  assert.ok(town.opinion(TownNpc.LAWRENCE) > 0);
  const soldItem = c.inventory.items.find((i) => i.name === "Rations")!;
  assert.match(town.sellToMarket(c, soldItem), /Rations/);
  assert.ok(town.opinion(TownNpc.HOLO) > 0);
  // Next day shuttered again; day after, back with fresh stock.
  town.sleepToDawn();
  assert.equal(town.marketDuoPresent(), false);
  town.sleepToDawn();
  assert.equal(town.marketDuoPresent(), true);
  assert.equal(town.pendingMarketNotice, true, "arrival noticed");
});

test("Rose and Ben complain about the duo", () => {
  const town = new Town();
  town.sleepToDawn(); // duo present
  const c = hero();
  const roseLine = TownConversation.topicLine(TownNpc.ROSE, Topic.OTHERS,
    town, c, TownNpc.LAWRENCE);
  assert.match(roseLine, /Lawrence|Holo|undercut|stall/i);
  const benLine = TownConversation.topicLine(TownNpc.BEN, Topic.OTHERS,
    town, c, TownNpc.HOLO);
  assert.match(benLine, /Holo|Lawrence|undercut|stall|iron/i);
});

// ------------------------------------------------------------------
// Dungeon merchant
// ------------------------------------------------------------------

class ScriptedIO implements GameIO {
  lines: string[] = [];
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
  setContextChoices(): void {}
  transcript(): string { return this.lines.join("\n"); }
}

test("dungeon merchant spawns as Merchant with finite stock and till", () => {
  let merchantRoom = null as null | ReturnType<typeof Dungeon.generate>["rooms"][number];
  for (let seed = 1n; seed < 200n && merchantRoom === null; seed++) {
    const dungeon = Dungeon.generate(seed, 1);
    merchantRoom = dungeon.rooms.find((r) => r.npcKind === "merchant") ?? null;
  }
  assert.ok(merchantRoom !== null, "merchant spawns in some dungeon");
  assert.equal(merchantRoom!.npcClass, "Merchant");
  assert.ok(merchantRoom!.npcStock.length >= 3, "finite stock dealt");
  assert.ok(merchantRoom!.npcCoins.totalCopper() >= 2000, "working till");
});

test("dungeon merchant trades buy/sell; stock persists in run save", async () => {
  Storage.current = new MemorySaveStorage();
  const town = new Town();
  const c = hero("Fighter", 1000);
  c.inventory.setCoins(new Coins(100, 100, 0, 1000, 0)); // small coins for change
  c.inventory.items.push(Items.byName("Dagger")!.copy());
  const dungeon = Dungeon.generate(777n, 1);
  // Stage a merchant in a quiet non-entrance room (Skye holds the
  // entrance blanket, and buy routes to her there).
  const start = dungeon.rooms.find((r) => r.id !== dungeon.startId
    && !r.hasLiveEnemy())!;
  dungeon.startId = start.id;
  start.enemyName = null;
  start.npcKind = "merchant";
  start.npcName = "a dungeon merchant";
  start.npcResolved = false;
  start.npcDead = false;
  start.applyNpcSheet(NpcSheet.generate(1, new JavaRandom(7), "Merchant"));
  start.npcHp = start.npcMaxHp;
  start.npcStock = ["Rations", "Torch"];
  start.npcCoins = new Coins(0, 0, 0, 50, 0);
  start.npcOpinion = 0;
  const io = new ScriptedIO(["trade", "buy rations", "sell dagger", "quit"]);
  RPGGame.setIO(io);
  const exploration = new Exploration(io, c, dungeon);
  exploration.setTown(town);
  await exploration.run();
  const text = io.transcript();
  assert.match(text, /merchant/i);
  assert.ok(c.inventory.items.some((i) => i.name === "Rations"),
    "bought rations: " + text.slice(-800));
  assert.ok(!c.inventory.items.some((i) => i.name === "Dagger"),
    "sold dagger");
  assert.ok(start.npcStock.includes("Dagger"), "sold item joins stock");
  assert.ok(!start.npcStock.includes("Rations"), "stock finite");
  // Run save round-trips merchant stock; old saves default empty.
  const saved = RunSave.of(c, dungeon, start.id, start.id, false).toJson();
  const loaded = RunSave.fromJson(saved);
  assert.ok(loaded !== null);
  const room = loaded!.dungeon.rooms[dungeon.startId];
  assert.deepEqual(room.npcStock, start.npcStock);
  const oldJson = JSON.parse(saved) as Record<string, unknown>;
  const rooms = (oldJson["dungeon"] as Record<string, unknown>)["rooms"] as Record<string, unknown>[];
  for (const r of rooms) delete r["npc_stock"];
  const oldLoaded = RunSave.fromJson(JSON.stringify(oldJson));
  assert.ok(oldLoaded !== null, "old run save still loads");
});

// ------------------------------------------------------------------
// Second-Chance Charm
// ------------------------------------------------------------------

test("Mousey charm: 100 gp donation, once per character", () => {
  const town = new Town();
  const c = hero("Fighter", 500);
  assert.ok(Items.byName("Second-Chance Charm") !== null);
  const purseBefore = c.inventory.coins().totalCopper();
  const churchBefore = town.churchTill.totalCopper();
  const message = town.donateForCharm(c);
  assert.match(message, /Second-Chance Charm/);
  assert.equal(c.inventory.coins().totalCopper(), purseBefore - 10000);
  assert.equal(town.churchTill.totalCopper(), churchBefore + 10000);
  assert.equal(c.mouseyCharmClaimed, true);
  assert.ok(c.inventory.items.some((i) => i.name === "Second-Chance Charm"));
  // Once per character, even after losing the charm.
  c.inventory.items = c.inventory.items
    .filter((i) => i.name !== "Second-Chance Charm");
  assert.match(town.donateForCharm(c), /once|already|Skye/i);
  assert.equal(c.inventory.coins().totalCopper(), purseBefore - 10000);
  // Flag persists; old saves default false.
  const loaded = Load.fromJson(Save.toJson(c))!;
  assert.equal(loaded.mouseyCharmClaimed, true);
  const oldJson = JSON.parse(Save.toJson(hero())) as Record<string, unknown>;
  delete oldJson["mousey_charm_claimed"];
  assert.equal(Load.fromJson(JSON.stringify(oldJson))!.mouseyCharmClaimed,
    false);
});

test("Skye carries one expensive charm, restocked over days", () => {
  const town = new Town();
  assert.equal(town.skyeStock.filter((n) => n === "Second-Chance Charm").length,
    0, "not on day 1");
  // Advance past the first charm tick (day 4).
  town.advanceTime(3 * 36);
  const charms = town.skyeStock.filter((n) => n === "Second-Chance Charm");
  assert.equal(charms.length, 1, "exactly one");
  const charm = Items.byName("Second-Chance Charm")!;
  const price = town.skyePriceCopper(charm);
  assert.ok(price >= 20000, "expensive: " + price);
  // More time does not stack a second while one sits there.
  town.advanceTime(8 * 36);
  assert.equal(town.skyeStock.filter((n) => n === "Second-Chance Charm").length,
    1);
  // Buying it schedules the next one days later, not immediately.
  const c = hero("Fighter", 1000);
  town.buyFromSkye(c, charm);
  assert.ok(c.inventory.items.some((i) => i.name === "Second-Chance Charm"));
  town.advanceTime(36);
  assert.equal(town.skyeStock.filter((n) => n === "Second-Chance Charm").length,
    0, "no instant restock");
  town.advanceTime(4 * 36);
  assert.equal(town.skyeStock.filter((n) => n === "Second-Chance Charm").length,
    1, "restocked after days");
});

// ------------------------------------------------------------------
// Save compatibility
// ------------------------------------------------------------------

test("old town/character saves load with subset-B defaults", () => {
  const town = new Town();
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  json["version"] = 9;
  for (const key of ["wickhin_till", "pending_retrain_notice",
    "market_till", "market_stock", "market_stock_max",
    "market_stock_day", "pending_market_notice", "next_restock_tick",
    "rose_player_sold", "next_skye_charm_tick"]) {
    delete json[key];
  }
  const migrated = Town.fromJson(JSON.stringify(json));
  assert.equal(migrated.wickhinTill.totalCopper(),
    new Town().wickhinTill.totalCopper(), "seeded till default");
  assert.deepEqual(migrated.rosePlayerSold, []);
  // Schedules are in the future, not immediately due.
  assert.ok(migrated.nextRestockTick > migrated.clock.ticks);
  assert.equal(migrated.restockCount, town.restockCount);
  assert.equal(migrated.alive(TownNpc.LAWRENCE), true);
  assert.equal(migrated.alive(TownNpc.HOLO), true);
  assert.equal(migrated.opinion(TownNpc.WICKHIN), 0);
});

// ------------------------------------------------------------------
// Scripted game flows
// ------------------------------------------------------------------

function townGotoStep(fromId: string, toId: string): string {
  const queue: [string, string][] = [[fromId, ""]];
  const seen = new Set<string>([fromId]);
  while (queue.length > 0) {
    const [id, first] = queue.shift() as [string, string];
    for (const [direction, next] of TownMap.exits(TownMap.byId(id))) {
      if (next.id !== toId && next.id.startsWith("home-")) continue;
      const step = first === "" ? direction.label : first;
      if (next.id === toId) return step;
      if (!seen.has(next.id)) {
        seen.add(next.id);
        queue.push([next.id, step]);
      }
    }
  }
  throw new Error("no town path " + fromId + " -> " + toId);
}

class GotoIO extends ScriptedIO {
  private queue: string[];
  private gotoSteps = 0;
  constructor(inputs: string[]) {
    super([]);
    this.queue = [...inputs];
  }
  override async readLine(): Promise<string | null> {
    while (this.queue.length > 0 && this.queue[0].startsWith("@goto:")) {
      const target = this.queue[0].slice("@goto:".length);
      const current = this.currentTownTileId();
      if (current === target) {
        this.queue.shift();
        this.gotoSteps = 0;
        continue;
      }
      if (++this.gotoSteps > 40) throw new Error("@goto stuck");
      return townGotoStep(current, target);
    }
    return this.queue.length > 0 ? (this.queue.shift() as string) : null;
  }
  private currentTownTileId(): string {
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const match = this.lines[i].match(/=== (.+) -- [^=]+ ===/);
      const tile = match === null ? undefined
        : TownMap.TILES.find((t) => t.name === match[1]);
      if (tile !== undefined) return tile.id;
    }
    return "gate";
  }
}

const CREATE = ["new", "female", "Feed", "Human", "30", "Common",
  "Cleric", "4", "", "", "", "yes"];

async function runGame(inputs: string[]): Promise<GotoIO> {
  Storage.current = new MemorySaveStorage();
  const io = new GotoIO(inputs);
  RPGGame.setIO(io);
  await RPGGame.main({ seed: "42" });
  return io;
}

test("scripted: Wickhin retrain screen changes class, health explained", async () => {
  const io = await runGame([...CREATE,
    "@goto:retrain-shop", "retrain", "change class fighter", "",
    "leave", "save and quit", "quit"]);
  const text = io.transcript();
  assert.match(text, /Wickhin/);
  assert.match(text, /health stays exactly as it is/i);
  assert.match(text, /You are a Fighter now|re-threads/i);
});

test("scripted: inn sleep passes to dawn; market duo arrives day 2", async () => {
  const io = await runGame([...CREATE,
    "@goto:market", "market", "",
    "@goto:inn", "enter room", "yes", "rest", "back",
    "@goto:market", "market", "leave",
    "save and quit", "quit"]);
  const text = io.transcript();
  assert.match(text, /sleep upstairs and wake at dawn/i);
  assert.match(text, /Lawrence|Holo/);
});
