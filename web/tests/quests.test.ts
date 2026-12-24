import assert from "node:assert";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { characterSnapshot } from "../src/game/CharacterSnapshot.js";
import { Coins } from "../src/game/character/Coins.js";
import { Money } from "../src/game/character/Money.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Items } from "../src/game/items/Items.js";
import { Quests } from "../src/game/quest/Quests.js";
import { Town } from "../src/game/town/Town.js";
import { TownConversation } from "../src/game/town/TownConversation.js";
import { TownDialogue, Situation } from "../src/game/town/TownDialogue.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { figureVariant } from "../src/ui/FigureArt.js";
import type { ContextChoice, GameIO } from "../src/util/GameIO.js";
import { Rng } from "../src/util/Rng.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

// Bounty-board quests, capped small opinion, and Skye the Recovery
// Broker. Mirror of Java QuestsTest; rules in docs/QUESTS.md.

function character(name: string): Character {
  Rng.seed(11);
  const character = new Character();
  character.ChooseGender("female");
  character.ChooseName(name);
  character.ChooseRace("Human");
  character.ChooseClass("Fighter");
  character.GenerateStats();
  character.setGod("Pelor");
  character.setAlignment("Lawful Good");
  character.grantStartingLoadout();
  return character;
}

function townWithPosting(template: string): Town {
  for (let i = 0; i < 200; i++) {
    const town = new Town();
    town.name = "Questwick" + i;
    town.questBoard.length = 0;
    town.questSerial = i;
    Quests.ensureBoard(town);
    if (town.questBoard.some((quest) => quest.template === template)) {
      return town;
    }
  }
  throw new Error("no board with " + template);
}

test("board is seeded deterministic with distinct givers", () => {
  const make = (): Town => {
    const town = new Town();
    town.name = "Meadowhelm";
    town.questBoard.length = 0;
    town.questSerial = 0;
    Quests.ensureBoard(town);
    return town;
  };
  const first = make();
  const second = make();
  assert.equal(first.questBoard.length, Quests.BOARD_SIZE * 3);
  assert.deepEqual(first.questBoard.map((q) => q.id),
    second.questBoard.map((q) => q.id));
  for (const board of Quests.BOARDS) {
    const pool = Quests.postings(first, board);
    assert.equal(pool.length, Quests.BOARD_SIZE);
    assert.equal(new Set(pool.map((q) => q.giver)).size, pool.length);
    assert.ok(pool.every((q) => Quests.boardForTemplate(q.template) === board));
  }
  // No template is posted on two boards at once.
  assert.equal(new Set(first.questBoard.map((q) => q.template)).size,
    first.questBoard.length);
});

test("accept -> progress -> turn in lifecycle", async () => {
  const town = townWithPosting("lamp-wine");
  const testa = character("Testa");
  testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
  assert.match(Quests.accept(town, testa, "lamp-wine", "civic"), /^Accepted from the Civic board/);
  const quest = town.activeQuests[0];
  assert.equal(quest.complete(), false);
  const wine = Items.byName("Bottle of Cheap Wine")!;
  assert.ok(town.stockQuantity("Bottle of Cheap Wine") > 0);
  assert.match(town.buyFromRose(testa, wine), /^You buy/);
  Quests.refreshProgress(town, testa);
  assert.equal(quest.complete(), true);
  const coinsBefore = testa.inventory.coins().totalCopper();
  const opinionBefore = town.opinion(TownNpc.LAMP);
  assert.match(await Quests.turnIn(town, testa, quest, false), /Reward:/);
  assert.equal(testa.inventory.coins().totalCopper(),
    coinsBefore + quest.rewardCopper);
  assert.equal(town.opinion(TownNpc.LAMP), opinionBefore + quest.opinion);
  assert.equal(town.activeQuests.length, 0);
  assert.equal(town.questCompletions.get("lamp-wine"), 1);
  assert.equal(town.questBoard.length, Quests.BOARD_SIZE * 3);
});

test("abandon returns posting with progress reset", () => {
  const town = townWithPosting("rose-slay");
  const testa = character("Testa");
  Quests.accept(town, testa, "rose-slay");
  Quests.event(town, testa, "SLAY", "Goblin", 2);
  assert.equal(town.activeQuests[0].progress, 2);
  assert.match(Quests.abandon(town, testa, "rose-slay"), /^Abandoned/);
  assert.equal(town.activeQuests.length, 0);
  const back = Quests.match(town.questBoard, "rose-slay");
  assert.notEqual(back, null);
  assert.equal(back!.progress, 0);
  assert.equal(back!.acceptedBy, "");
});

test("death returns active quest; completed stays completed", async () => {
  const town = townWithPosting("mousey-donate");
  const testa = character("Testa");
  Quests.accept(town, testa, "mousey-donate");
  Quests.event(town, testa, "DONATE", "", 500);
  await Quests.turnIn(town, testa, town.activeQuests[0], false);
  assert.equal(town.questCompletions.get("mousey-donate"), 1);
  Quests.ensureBoard(town);
  const second = town.questBoard[0];
  Quests.accept(town, testa, "1");
  Quests.onDeath(town, "Testa");
  assert.equal(town.activeQuests.length, 0);
  assert.notEqual(Quests.match(town.questBoard, second.template), null);
  assert.equal(town.questCompletions.get("mousey-donate"), 1);
});

test("opinion diminishes on repeats; small opinion caps", () => {
  const town = townWithPosting("lamp-wine");
  const testa = character("Testa");
  Quests.accept(town, testa, "lamp-wine");
  const quest = town.activeQuests[0];
  assert.equal(Quests.opinionGain(town, quest), quest.opinion);
  town.questCompletions.set("lamp-wine", 2);
  assert.equal(Quests.opinionGain(town, quest), quest.opinion - 2);
  town.questCompletions.set("lamp-wine", 99);
  assert.equal(Quests.opinionGain(town, quest), 1);

  const fresh = new Town();
  assert.equal(Quests.smallOpinion(fresh, TownNpc.ROSE, "Testa", "sell-rare", 3), 1);
  assert.equal(Quests.smallOpinion(fresh, TownNpc.ROSE, "Testa", "sell-rare", 3), 1);
  assert.equal(Quests.smallOpinion(fresh, TownNpc.ROSE, "Testa", "sell-rare", 3), 1);
  assert.equal(Quests.smallOpinion(fresh, TownNpc.ROSE, "Testa", "sell-rare", 3), 0);
  fresh.adjustOpinion(TownNpc.ROSE, 12);
  assert.equal(fresh.opinion(TownNpc.ROSE), 15);
  assert.equal(Quests.smallOpinion(fresh, TownNpc.ROSE, "Other", "sell-rare", 3), 0);
});

test("Lamp coin opinion is capped", () => {
  const town = new Town();
  assert.equal(Quests.lampCoinOpinion(town, "Testa"), 5);
  assert.equal(Quests.lampCoinOpinion(town, "Testa"), 1);
  assert.equal(Quests.lampCoinOpinion(town, "Testa"), 1);
  assert.equal(Quests.lampCoinOpinion(town, "Testa"), 1);
  assert.equal(Quests.lampCoinOpinion(town, "Testa"), 0);
  assert.equal(town.opinion(TownNpc.LAMP), 8);
  town.adjustOpinion(TownNpc.LAMP, 12);
  assert.equal(Quests.lampCoinOpinion(town, "Other"), 0);
});

test("quest item spawn guaranteed; Rose refuses it", () => {
  const town = townWithPosting("ali-scroll");
  const testa = character("Testa");
  Quests.accept(town, testa, "ali-scroll");
  const dungeon = Dungeon.generate(4242n, 1);
  Quests.placeQuestItems(town, dungeon, testa);
  assert.ok(dungeon.rooms.some((room) => room.lootItems.includes("Sealed Scroll")));
  Quests.placeQuestItems(town, dungeon, testa);
  const count = dungeon.rooms.flatMap((room) => room.lootItems)
    .filter((name) => name === "Sealed Scroll").length;
  assert.equal(count, 1);
  const scroll = Items.byName("Sealed Scroll")!.copy();
  testa.inventory.items.push(scroll);
  assert.match(town.sellToRose(testa, scroll), /board work/);
  assert.ok(testa.inventory.items.includes(scroll));
});

test("board refresh on boss milestone", () => {
  const town = new Town();
  town.name = "Meadowhelm";
  const before = town.questBoard.map((q) => q.id);
  const serialBefore = town.questSerial;
  town.noteBossesBeaten(1);
  assert.ok(town.questSerial > serialBefore);
  assert.equal(town.questBoard.length, Quests.BOARD_SIZE * 3);
  assert.notDeepEqual(town.questBoard.map((q) => q.id), before);
});

test("v4 save migrates; v8 roundtrip preserves quest + Skye state", () => {
  const fresh = new Town();
  fresh.name = "Meadowhelm";
  const v8 = JSON.parse(fresh.toJson()) as Record<string, unknown>;
  assert.equal(v8["version"], 10);
  const v4: Record<string, unknown> = { ...v8, version: 4 };
  for (const key of ["quest_board", "active_quests", "quest_completions",
    "quest_serial", "small_opinion_seen", "skye_stock", "skye_stock_from",
    "skye_till", "animals", "rooftop_searched",
    "features_updated", "layout", "mayor", "home", "time"]) {
    delete v4[key];
  }
  const npcs = { ...(v4["npcs"] as Record<string, unknown>) };
  delete npcs["Skye"];
  delete npcs["Liefling"];
  v4["npcs"] = npcs;
  const migrated = Town.fromJson(JSON.stringify(v4));
  assert.equal(migrated.name, "Meadowhelm");
  assert.equal(migrated.alive(TownNpc.SKYE), true);
  assert.deepEqual(migrated.skyeStock, ["Lesser Potion of Healing"]);
  assert.equal(migrated.questBoard.length, Quests.BOARD_SIZE * 3);
  assert.ok(migrated.stockQuantity("Bottle of Cheap Wine") > 0);
  // Pre-0.5.0 town: legacy layout until the opt-in feature update.
  assert.equal(migrated.needsFeatureUpdate(), true);
  assert.equal(migrated.layout.legacy, true);
  assert.equal(JSON.parse(migrated.toJson())["version"], 10);

  const town = townWithPosting("skye-slay");
  const testa = character("Testa");
  Quests.accept(town, testa, "skye-slay");
  Quests.event(town, testa, "SLAY", "Kobold", 2);
  town.skyeStock.length = 0;
  town.skyeStock.push("Longsword");
  town.skyeStockFrom = "Testa";
  town.skyeTill.addAll(new Coins(1, 2, 3, 4, 0));
  town.smallOpinionSeen.push("tip|Skye|Testa");
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.activeQuests.length, 1);
  assert.equal(reloaded.activeQuests[0].progress, 2);
  assert.deepEqual(reloaded.skyeStock, ["Longsword"]);
  assert.equal(reloaded.skyeStockFrom, "Testa");
  assert.equal(reloaded.skyeTill.totalCopper(), town.skyeTill.totalCopper());
  assert.equal(reloaded.toJson(), town.toJson());
});

test("Skye single potion finite, restocks on new run", () => {
  const town = new Town();
  assert.deepEqual(town.skyeStock, ["Lesser Potion of Healing"]);
  const testa = character("Testa");
  testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
  const potion = Items.byName("Lesser Potion of Healing")!;
  assert.match(town.buyFromSkye(testa, potion), /^You buy back/);
  assert.equal(town.skyeStock.length, 0);
  assert.match(town.buyFromSkye(testa, potion), /Not on the blanket/);
  town.ensureSkyePotion();
  assert.deepEqual(town.skyeStock, ["Lesser Potion of Healing"]);
  town.ensureSkyePotion();
  assert.equal(town.skyeStock.length, 1);
});

test("death stocks Skye: pack + equipped, coins fee, quest items out", () => {
  const town = new Town();
  const dead = character("Deadpan");
  dead.inventory.items.length = 0;
  dead.inventory.main_hand = Items.NOTHING;
  dead.inventory.off_hand = Items.NOTHING;
  dead.inventory.armor.length = 0;
  dead.inventory.items.push(Items.byName("Dagger")!.copy());
  dead.inventory.items.push(Items.byName("Sealed Scroll")!.copy());
  const sword = Items.byName("Longsword")!.copy();
  dead.inventory.items.push(sword);
  dead.equipItem(sword, false);
  dead.inventory.setCoins(new Coins(10, 5, 1, 7, 0));
  const tillBefore = town.skyeTill.totalCopper();
  town.stockSkyeFromDeath(dead);
  assert.ok(town.skyeStock.includes("Dagger"));
  assert.ok(town.skyeStock.includes("Longsword"));
  assert.equal(town.skyeStock.includes("Sealed Scroll"), false);
  assert.equal(town.skyeStockGrouped().get("Lesser Potion of Healing"), 1);
  assert.equal(town.skyeStockFrom, "Deadpan");
  assert.equal(town.skyeTill.totalCopper(),
    tillBefore + new Coins(10, 5, 1, 7, 0).totalCopper());
  const second = character("Second");
  second.inventory.items.length = 0;
  second.inventory.main_hand = Items.NOTHING;
  second.inventory.off_hand = Items.NOTHING;
  second.inventory.armor.length = 0;
  second.inventory.items.push(Items.byName("Mace")!.copy());
  second.inventory.items.push(Items.byName("Dagger")!.copy());
  town.stockSkyeFromDeath(second);
  // Stock ACCUMULATES across deaths (Erika).
  assert.ok(town.skyeStock.includes("Dagger"));
  assert.ok(town.skyeStock.includes("Longsword"));
  assert.ok(town.skyeStock.includes("Mace"));
  assert.equal(town.skyeStockFrom, "Second");
  assert.equal(town.skyeStockGrouped().get("Dagger"), 2);
  assert.ok(town.skyeStockSummary()
    .includes("Dagger x2 (from Deadpan, Second)"));
  assert.equal(town.skyeStockGrouped().get("Lesser Potion of Healing"), 1);
  const buyer = character("Buyer");
  buyer.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
  town.buyFromSkye(buyer, Items.byName("Dagger")!);
  assert.equal(town.skyeStockGrouped().get("Dagger"), 1);
  const reloaded = Town.fromJson(town.toJson());
  assert.deepEqual(reloaded.skyeStock, town.skyeStock);
  assert.deepEqual(reloaded.skyeStockSources, town.skyeStockSources);
  const oldJson = JSON.parse(town.toJson());
  delete oldJson["skye_stock_sources"];
  const migrated = Town.fromJson(JSON.stringify(oldJson));
  assert.deepEqual(migrated.skyeStock, town.skyeStock);
  assert.equal(migrated.skyeStockSources.length, town.skyeStock.length);
});

test("Skye generosity frees excess stock, cheapest/duplicated first", () => {
  const town = new Town();
  town.skyeStock.length = 0;
  town.skyeStockSources.length = 0;
  for (let i = 0; i < 4; i++) {
    town.skyeStock.push("Dagger");
    town.skyeStockSources.push("Dead" + i);
  }
  town.skyeStock.push("Longsword", "Mace");
  town.skyeStockSources.push("DeadA", "DeadB");
  assert.equal(town.skyeFreeCount(), 0);
  town.skyeStock.push("Dagger", "Longsword", "Lesser Potion of Healing");
  town.skyeStockSources.push("DeadC", "DeadD", "");
  assert.equal(town.skyeFreeCount(), 3);
  assert.equal(town.skyeFreeCountFor("Dagger"), 3);
  assert.equal(town.skyeEffectivePriceCopper(Items.byName("Dagger")!), 0);
  assert.ok(town.skyeEffectivePriceCopper(Items.byName("Longsword")!) > 0);
  assert.ok(town.skyeStockSummary().includes("Dagger x5 (3 FREE)"));
  assert.ok(town.skyeGenerosityLine().includes("3 item(s)"));
  const broke = character("Broke");
  broke.inventory.setCoins(new Coins(0, 0, 0, 0, 0));
  const claimed = town.buyFromSkye(broke, Items.byName("Dagger")!);
  assert.ok(claimed.includes("Free"), claimed);
  assert.equal(town.skyeStock.length, 8);
  assert.equal(town.skyeFreeCount(), 2);
  town.adjustOpinion(TownNpc.SKYE, 25);
  assert.equal(town.skyeGenerosityThreshold(), 5);
  assert.equal(town.skyeFreeCount(), 3);
  town.adjustOpinion(TownNpc.SKYE, -50);
  assert.equal(town.skyeGenerosityThreshold(), 8);
  assert.equal(town.skyeFreeCount(), 0);
});

test("Skye pricing is market-aware: cheaper than new in stock, gouge unavailable", () => {
  const town = new Town();
  const potion = Items.byName("Lesser Potion of Healing")!;
  const value = Money.priceCopper(potion);
  // Rose stocks lesser potions: Skye undercuts the replacement price.
  assert.ok(town.stockQuantity("Lesser Potion of Healing") > 0
    || town.marketStockQuantity("Lesser Potion of Healing") > 0);
  const inStock = town.skyePriceCopper(potion);
  assert.ok(inStock < value, "cheaper than new: " + inStock + " < " + value);
  assert.equal(inStock, Math.ceil(value * 0.9 - 1e-9));
  // Opinion still scales the market price.
  town.adjustOpinion(TownNpc.SKYE, 25);
  assert.equal(town.skyePriceCopper(potion),
    Math.ceil(value * 0.9 * 0.95 - 1e-9));
  town.adjustOpinion(TownNpc.SKYE, -25);
  // Unavailable anywhere: ordinary goods gouge at 150% of catalog.
  town.roseStock.delete("Lesser Potion of Healing");
  town.marketStock.delete("Lesser Potion of Healing");
  // Day 1: duo absent, so no market quote either.
  assert.equal(town.skyePriceCopper(potion),
    Math.ceil(value * 1.5 - 1e-9));
  town.adjustOpinion(TownNpc.SKYE, -10);
  assert.equal(town.skyePriceCopper(potion),
    Math.ceil(value * 1.5 * 1.10 - 1e-9));
});

test("Skye pronouns they/them; figure variant is neutral", () => {
  assert.equal(TownNpc.SKYE.pronouns(), "they/them");
  const sheet = TownNpc.SKYE.sheet(TownNpc.SKYE.maxHp, 0);
  assert.match(sheet, /Pronouns: they\/them/);
  assert.match(sheet, /Ranger/);
  assert.equal(TownNpc.SKYE.toSheet().pronouns, "they/them");
  const town = new Town();
  const testa = character("Testa");
  const wrong = / (he|she|him|her|his|hers|himself|herself) /;
  for (const situation of Object.values(Situation)) {
    const line = TownDialogue.line(TownNpc.SKYE, situation, town, "Testa");
    assert.equal(wrong.test(" " + line.toLowerCase() + " "), false, line);
  }
  for (let i = 0; i < 40; i++) {
    Rng.seed(i);
    for (const line of [
      TownConversation.greeting(TownNpc.SKYE, town, testa, 1, false),
      TownConversation.goodbyeLine(TownNpc.SKYE, town, testa),
    ]) {
      assert.equal(wrong.test(" " + line.toLowerCase() + " "), false, line);
    }
  }
  // Non-binary figure: mid hair + neutral silhouette (Skye's variant).
  const skyeLike = character("Skye");
  skyeLike.ChooseGender("non-binary");
  skyeLike.ChooseRace("Half-Elf");
  skyeLike.ChooseClass("Ranger");
  const variant = figureVariant(characterSnapshot(skyeLike));
  assert.equal(variant.hair, "mid");
  assert.equal(variant.silhouette, "neutral");
});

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

test("Skye entrance access mid-run does not end the run", async () => {
  Storage.current = new MemorySaveStorage();
  const town = new Town();
  const testa = character("Testa");
  testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
  const dungeon = Dungeon.generate(777n, 1);
  const io = new ScriptedIO([
    "buy lesser potion of healing",
    "quests",
    "talk to skye",
    "goodbye",
    "quit",
  ]);
  RPGGame.setIO(io);
  const exploration = new Exploration(io, testa, dungeon);
  exploration.setTown(town);
  const result = await exploration.run();
  assert.equal(result, Exploration.Result.QUIT_SAVED);
  const out = io.transcript();
  assert.match(out, /Skye the Recovery Broker is here/);
  assert.match(out, /You buy back the Lesser Potion of Healing/);
  assert.match(out, /Quest journal/);
  assert.equal(town.skyeStock.length, 0);
  const kinds = io.contextSeen.flatMap((choices) => choices ?? [])
    .map((choice) => choice.kind);
  assert.ok(kinds.includes("buyback"), kinds.join(","));
  assert.ok(kinds.includes("quest"), kinds.join(","));
});

test("killing Skye pools stock, till, and gear at the gate", async () => {
  Storage.current = new MemorySaveStorage();
  const town = new Town();
  town.skyeStock.length = 0;
  town.skyeStock.push("Longsword");
  town.skyeStockFrom = "Deadpan";
  const till = town.skyeTill.totalCopper();
  town.state(TownNpc.SKYE).currentHp = 1;
  const testa = character("Testa");
  testa.health.max = 500;
  testa.health.current = 500;
  testa.level = 10;
  testa.stats.core.strength = 30;
  testa.stats.core.dexterity = 30;
  const blade = Items.byName("Longsword+1")!.copy();
  testa.inventory.items.push(blade);
  testa.equipItem(blade, false);
  const dungeon = Dungeon.generate(777n, 1);
  const inputs = ["attack", ...Array(30).fill("attack"), "quit"];
  const io = new ScriptedIO(inputs);
  RPGGame.setIO(io);
  const exploration = new Exploration(io, testa, dungeon);
  exploration.setTown(town);
  await exploration.run();
  assert.equal(town.alive(TownNpc.SKYE), false, io.transcript());
  assert.equal(town.skyeStock.length, 0);
  const pool = town.lootPools.get("gate")!;
  assert.ok(pool.items.includes("Longsword"), pool.items.join(","));
  assert.ok(pool.items.includes("Ledger of the Fallen"), pool.items.join(","));
  assert.ok(pool.items.some((n) => n.startsWith("Scimitar")), pool.items.join(","));
  assert.equal(pool.coins.totalCopper(), till);
  assert.match(town.buyFromSkye(testa, Items.byName("Longsword")!),
    /Skye is gone/);
  assert.equal(town.skyeHere("gate"), false);
});

test("bank interest: exact math, cap, pending persists", () => {
  assert.equal(Town.bankInterestFor(0), 0);
  assert.equal(Town.bankInterestFor(49), 0);
  assert.equal(Town.bankInterestFor(50), 1);
  assert.equal(Town.bankInterestFor(99), 1);
  assert.equal(Town.bankInterestFor(100), 2);
  assert.equal(Town.bankInterestFor(1000), 20);
  assert.equal(Town.bankInterestFor(1666), 33);
  assert.equal(Town.bankInterestFor(25000), 500);
  assert.equal(Town.bankInterestFor(1000000), 500);

  const town = new Town();
  town.bankBalance = Coins.canonical(1000);
  assert.equal(town.payBankInterest(), 0); // no account
  assert.equal(town.bankBalance.totalCopper(), 1000);

  town.bankAccountOpen = true;
  assert.equal(town.payBankInterest(), 20);
  assert.equal(town.bankBalance.totalCopper(), 1020);
  assert.equal(town.bankBalance.get(Coins.PP), 1);
  assert.equal(town.bankBalance.get(Coins.SP), 2);
  assert.equal(town.pendingBankInterestCopper, 20);

  const loaded = Town.fromJson(town.toJson())!;
  assert.equal(loaded.bankBalance.totalCopper(), 1020);
  assert.equal(loaded.pendingBankInterestCopper, 20);

  loaded.bankBalance = new Coins();
  assert.equal(loaded.payBankInterest(), 0);
  loaded.bankBalance = Coins.canonical(100000);
  assert.equal(loaded.payBankInterest(), 500);
  assert.equal(loaded.bankBalance.totalCopper(), 100500);
});

test("canonical NPC pronouns", () => {
  assert.equal(TownNpc.ROSE.pronouns(), "she/her");
  assert.equal(TownNpc.ALI.pronouns(), "she/her");
  assert.equal(TownNpc.MOUSEY.pronouns(), "she/her");
  assert.equal(TownNpc.ERIKA.pronouns(), "she/her");
  assert.equal(TownNpc.ELIOR.pronouns(), "he/him");
  assert.equal(TownNpc.LAMP.pronouns(), "he/him");
  assert.equal(TownNpc.SKYE.pronouns(), "they/them");
  assert.equal(TownNpc.ALI.possessivePronoun, "her");
  assert.equal(TownNpc.ALI.reflexivePronoun, "herself");
  assert.equal(TownNpc.LAMP.reflexivePronoun, "himself");
  assert.equal(TownNpc.SKYE.reflexivePronoun, "themselves");
  for (const npc of TownNpc.values()) {
    assert.match(npc.sheet(npc.maxHp, 0),
      new RegExp("Pronouns: " + npc.pronouns().replace("/", "\\/")));
    assert.equal(npc.toSheet().pronouns, npc.pronouns());
  }
});

test("gender options are first-class", () => {
  const c = character("Testa");
  c.ChooseGender("female");
  assert.equal(c.gender, "Female");
  c.ChooseGender("male");
  assert.equal(c.gender, "Male");
  c.ChooseGender("non-binary");
  assert.equal(c.gender, "Non-Binary");
  c.ChooseGender("3");
  assert.equal(c.gender, "Non-Binary");
  c.ChooseGender("agender");
  assert.equal(c.gender, "agender");
});

test("missing cat quest lifecycle", async () => {
  const town = townWithPosting("mousey-cat");
  const testa = character("Testa");
  const posting = town.questBoard.find((q) => q.template === "mousey-cat")!;
  assert.match(posting.title, /^Lost: /);
  assert.notEqual(posting.target, "");
  assert.notEqual(posting.catColor, "");
  assert.match(Quests.accept(town, testa, "mousey-cat"), /Accepted/);
  const quest = Quests.catQuest(town, testa)!;
  assert.notEqual(quest.catTile, "");
  assert.equal(Quests.catHere(town, testa, quest.catTile), true);
  assert.match(Quests.catLine(town, testa, quest.catTile)!, new RegExp(quest.target));
  assert.match(Quests.coaxCat(town, testa, quest.catTile, 20), /purr/);
  assert.equal(quest.complete(), true);
  assert.match(Quests.catLine(town, testa, "church")!, /purring/);
  const opinionBefore = town.opinion(TownNpc.MOUSEY);
  const coinsBefore = testa.inventory.coins().totalCopper();
  assert.match(await Quests.turnIn(town, testa, quest, false), /church is whole again/);
  assert.ok(town.opinion(TownNpc.MOUSEY) > opinionBefore);
  assert.ok(testa.inventory.coins().totalCopper() > coinsBefore);
  const town2 = townWithPosting("mousey-cat");
  Quests.accept(town2, testa, "mousey-cat");
  Quests.onDeath(town2, testa.name);
  assert.equal(town2.activeQuests.length, 0);
  assert.ok(town2.questBoard.some(
    (q) => q.template === "mousey-cat" && !q.catCarried));
  const town3 = townWithPosting("mousey-cat");
  Quests.accept(town3, testa, "mousey-cat");
  const tile = Quests.catQuest(town3, testa)!.catTile;
  const loaded = Town.fromJson(town3.toJson())!;
  assert.equal(Quests.catQuest(loaded, testa)!.catTile, tile);
});

test("bank access is per character, balance persists", () => {
  const town = new Town();
  const first = character("First");
  first.bankAccess = true;
  town.bankAccountOpen = true;
  town.bankBalance = Coins.canonical(3000);
  assert.equal(town.payBankInterest(), 60);
  const second = character("Second");
  assert.equal(second.bankAccess, false);
  assert.equal(town.bankBalance.totalCopper(), 3060);
  const boardTown = townWithPosting("elior-deposit");
  boardTown.bankAccountOpen = true;
  boardTown.bankBalance = Coins.canonical(5000);
  Quests.accept(boardTown, second, "elior-deposit");
  Quests.refreshProgress(boardTown, second);
  const deposit = boardTown.activeQuests[0];
  assert.equal(deposit.progress, 0);
  second.bankAccess = true;
  Quests.refreshProgress(boardTown, second);
  assert.ok(deposit.progress > 0);
  assert.equal(second.copy().bankAccess, true);
});


test("three boards: scoped accept, shared journal limit, migration", () => {
  const town = new Town();
  town.name = "Boardwick";
  town.questBoard.length = 0;
  Quests.ensureBoard(town);
  const hero = character("Boardy");
  // Numeric accept is scoped to the board you are standing at.
  const dungeonFirst = Quests.postings(town, "dungeon")[0];
  assert.match(Quests.accept(town, hero, "1", "dungeon"), /Dungeon board/);
  assert.equal(town.activeQuests[0].template, dungeonFirst.template);
  // A civic template cannot be accepted from the dungeon board.
  const civic = Quests.postings(town, "civic")[0];
  assert.match(Quests.accept(town, hero, civic.template, "dungeon"),
    /No posting on this board/);
  assert.match(Quests.accept(town, hero, "1", "woods"), /Woods board/);
  assert.match(Quests.accept(town, hero, "1", "civic"), /Civic board/);
  // Journal limit is shared across boards.
  assert.match(Quests.accept(town, hero, "1", "dungeon"), /journal is full/);
  assert.equal(town.activeQuests.length, Quests.MAX_ACTIVE);
  // Board lines label the pool and the shared limit.
  assert.match(Quests.boardLines(town, hero, "woods")[0], /Woods board/);
  assert.match(Quests.boardLines(town, hero, "woods")[0], /across all three boards/);
  // Old save without board fields migrates by template, active intact.
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  for (const key of ["quest_board", "active_quests"]) {
    for (const q of json[key] as Record<string, unknown>[]) delete q["board"];
  }
  const migrated = Town.fromJson(JSON.stringify(json));
  assert.equal(migrated.activeQuests.length, Quests.MAX_ACTIVE);
  assert.ok(migrated.activeQuests.every(
    (q) => q.board === Quests.boardForTemplate(q.template)));
  assert.ok(migrated.questBoard.every(
    (q) => q.board === Quests.boardForTemplate(q.template)));
});


test("dynamic feature buttons are valid commands, never read scenery", () => {
  const allowed = new Set(["drink", "read notice board",
    "read gravestones", "browse", "examine sign"]);
  for (const tile of TownMap.TILES) {
    const action = TownMap.featureAction(tile.feature);
    assert.ok(action === null || allowed.has(action),
      tile.id + " feature " + tile.feature + " -> " + action);
    assert.ok(action === null || !/^read (trees|flowers|market stalls|garden beds|fruit trees|hearth|for sale sign)$/.test(action));
  }
  assert.equal(TownMap.featureAction("trees"), null);
  assert.equal(TownMap.featureAction("flowers"), null);
  assert.equal(TownMap.featureAction("market stalls"), "browse");
  // All three board tiles offer the readable board button.
  for (const id of ["gate", "woods-edge", "mayor-hall"]) {
    assert.equal(TownMap.featureAction(TownMap.byId(id).feature),
      "read notice board", id);
  }
});

test("typed accept/read/board work at all three boards (scripted)", async () => {
  const { Save } = await import("../src/util/savegame/Save.js");
  const runAt = async (tileId: string, inputs: string[]) => {
    Storage.current = new MemorySaveStorage();
    const town = new Town();
    town.name = "Velior";
    town.save();
    const hero = character("Boardy");
    hero.townTile = tileId;
    hero.visitedTiles = [tileId];
    await Save.write(hero, "Boardy");
    const io = new ScriptedIO(["load", "Boardy", ...inputs,
      "save and quit", "quit"]);
    RPGGame.setIO(io);
    await RPGGame.main({ seed: "Velior" });
    return io;
  };
  // Mayor's hall: the reported bug -- accept 3 said walk to gate.
  let io = await runAt("mayor-hall",
    ["read civic board", "accept 3", "quests", "abandon 1",
     "mayor", "accept 2"]);
  let out = io.transcript();
  assert.match(out, /Civic board \(mayor's hall\)/);
  assert.match(out, /Accepted from the Civic board/);
  assert.doesNotMatch(out, /town gate\. Walk there first/);
  assert.match(out, /Abandoned/);
  // Quest-popup rows at the mayor tile carry civic accept commands.
  const mayorRows = io.contextSeen.flatMap((c) => c ?? [])
    .filter((c) => c.kind === "quest" && c.command.startsWith("accept "));
  assert.ok(mayorRows.some((c) => /Civic board/.test(c.detail ?? "")),
    JSON.stringify(mayorRows));
  // Woods edge and gate accept their own pools by number.
  io = await runAt("woods-edge", ["board", "accept 1", "quests"]);
  out = io.transcript();
  assert.match(out, /Woods board \(woods edge\)/);
  assert.match(out, /Accepted from the Woods board/);
  io = await runAt("gate", ["read notice board", "accept 1"]);
  assert.match(io.transcript(), /Accepted from the Dungeon board/);
  // Away from any board, accept names all three locations.
  io = await runAt("square", ["accept 1"]);
  out = io.transcript();
  assert.match(out, /dungeon work at the town gate, woods work at the woods edge, civic work at the mayor's hall/);
  assert.doesNotMatch(out, /Accepted from/);
});
