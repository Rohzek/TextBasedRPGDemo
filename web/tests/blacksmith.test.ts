import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Items } from "../src/game/items/Items.js";
import { Topic, Tone } from "../src/game/npc/Dialogue.js";
import { Quests } from "../src/game/quest/Quests.js";
import { animalById } from "../src/game/town/Animals.js";
import { Blacksmith } from "../src/game/town/Blacksmith.js";
import { dealMayor } from "../src/game/town/Mayor.js";
import { Town } from "../src/game/town/Town.js";
import { TownConversation } from "../src/game/town/TownConversation.js";
import { Situation, TownDialogue } from "../src/game/town/TownDialogue.js";
import {
  FEATURE_TILES, LAYOUT_TILE_IDS, foundingSeed, generateLayout,
  legacyLayout, sanitizeLayout,
} from "../src/game/town/TownLayout.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { Rng } from "../src/util/Rng.js";

// Ben the Blacksmith (town save v9): forge tile + layout deal,
// v8 -> v9 forge-only migration, always-in-stock iron at a
// markup, metal buyback above Rose, refining to +3.

function hero(name = "Smithy", gold = 0): Character {
  Rng.seed(23);
  const character = new Character();
  character.ChooseGender("female");
  character.ChooseName(name);
  character.ChooseRace("Human");
  character.ChooseClass("Fighter");
  character.GenerateStats();
  character.setAlignment("Neutral Good");
  character.inventory.setCoins(new Coins(0, 0, 0, gold, 0));
  return character;
}

function namedTown(name: string): Town {
  const town = new Town();
  town.name = name;
  town.layout = generateLayout(foundingSeed(name), 0);
  town.mayorProfile = dealMayor(name + "|0");
  town.featuresUpdated = true;
  town.applyLayoutAndMayor();
  town.ensureAnimals();
  return town;
}

// ------------------------------------------------------------------
// 1. Ben himself
// ------------------------------------------------------------------

test("Ben: ordinal 8, he/him, smith sheet, cat in the blurb", () => {
  const ben = TownNpc.BEN;
  assert.equal(ben.ordinal(), 8);
  assert.equal(TownNpc.values()[8], ben);
  assert.equal(ben.name, "Ben");
  assert.equal(ben.title, "the Blacksmith");
  assert.equal(ben.pronouns(), "he/him");
  assert.equal(ben.possessivePronoun, "his");
  assert.equal(ben.reflexivePronoun, "himself");
  assert.equal(TownNpc.byName("Ben"), ben);
  assert.equal(TownNpc.byName("blacksmith"), ben);
  assert.equal(TownNpc.byName("ben the blacksmith"), ben);
  assert.match(ben.blurb, /Lugnut/);
  for (const gearName of ben.gearNames()) {
    assert.ok(Items.byName(gearName) != null, gearName + " in catalog");
  }
  const town = namedTown("Benwick");
  assert.equal(TownMap.tileForNpc(ben), TownMap.BLACKSMITH);
  assert.equal(TownMap.BLACKSMITH.id, "blacksmith");
  assert.equal(TownMap.BLACKSMITH.name, "Ben's Forge");
  assert.equal(TownMap.roofFor(TownMap.BLACKSMITH),
    TownMap.BLACKSMITH_ROOF);
  assert.equal(TownMap.BLACKSMITH_ROOF.id, "blacksmith-roof");
  const sheet = ben.sheet(town.state(ben).currentHp, 0);
  assert.match(sheet, /Ben the Blacksmith/);
  assert.match(sheet, /Pronouns: he\/him/);
  assert.ok(ben.toEnemy(ben.maxHp) != null);
  assert.equal(town.benHere("blacksmith"), true);
  assert.equal(town.benServicesAvailable(), true);
  assert.equal(town.pendingForgeNotice, false, "fresh town, no notice");
  // Dead Ben: cold forge, no services.
  town.state(ben).alive = false;
  assert.equal(town.benServicesAvailable(), false);
  assert.match(TownMap.BLACKSMITH.describe(town) ?? "", /cold|gone/);
  assert.match(town.buyFromBen(hero("Late", 100), "Longsword"), /cold|gone/);
});

// ------------------------------------------------------------------
// 2. Layout: forge dealt, reachable, no collisions
// ------------------------------------------------------------------

test("layout: forge present, reachable, street-fronting, no shared walls", () => {
  assert.ok(LAYOUT_TILE_IDS.includes("blacksmith"));
  const streets = ["gate", "south-street", "north-street", "square",
    "alley", "market", "well", "flower-garden", "woods-edge"];
  const buildings = [TownMap.SHOP, TownMap.BANK, TownMap.INN,
    TownMap.SPELL_SHOP, TownMap.CHURCH, TownMap.MAYOR_HALL];
  for (let seed = 0; seed < 80; seed++) {
    const layout = generateLayout(seed * 7919 + 5, 0);
    const forge = layout.positions["blacksmith"];
    assert.ok(forge != null, "forge dealt, seed " + seed);
    TownMap.applyLayout(layout);
    assert.equal(TownMap.allReachable(), true, "seed " + seed);
    const exits = [...TownMap.exits(TownMap.BLACKSMITH).values()];
    assert.ok(exits.length >= 1, "forge has exits, seed " + seed);
    assert.ok(exits.some((tile) => streets.includes(tile.id)),
      "forge fronts a street, seed " + seed);
    for (const building of buildings) {
      assert.notEqual(
        Math.abs(building.x - TownMap.BLACKSMITH.x)
          + Math.abs(building.y - TownMap.BLACKSMITH.y), 1,
        "forge shares a wall with " + building.id + ", seed " + seed);
    }
    // No two street-level tiles share a cell.
    const cells = new Map<string, string>();
    for (const tile of TownMap.TILES) {
      if (TownMap.isRoof(tile) || tile === TownMap.INN_ROOM) continue;
      const key = tile.x + "," + tile.y;
      assert.equal(cells.has(key), false,
        key + " shared by " + cells.get(key) + " and " + tile.id);
      cells.set(key, tile.id);
    }
    // Roof follows the forge; no walking exits up there.
    assert.equal(TownMap.BLACKSMITH_ROOF.x, TownMap.BLACKSMITH.x);
    assert.equal(TownMap.BLACKSMITH_ROOF.y, TownMap.BLACKSMITH.y);
    assert.equal(TownMap.exits(TownMap.BLACKSMITH_ROOF).size, 0);
  }
});

test("layout: legacy forge parked unreachable; sanitize adds only the forge", () => {
  assert.ok(FEATURE_TILES.includes("blacksmith"));
  const legacy = legacyLayout();
  assert.ok(legacy.positions["blacksmith"] != null, "parked position");
  TownMap.applyLayout(legacy);
  assert.equal(TownMap.allReachable(), true, "legacy map whole");
  assert.equal(TownMap.exits(TownMap.BLACKSMITH).size, 0,
    "no exits to the parked forge");

  // A v8 layout (no blacksmith position) sanitizes, other
  // positions byte-identical, forge on a free street frontage.
  for (let seed = 0; seed < 40; seed++) {
    const layout = generateLayout(seed * 104729 + 3, 0);
    const raw = JSON.parse(JSON.stringify({
      seed: layout.seed, move_count: layout.moveCount,
      legacy: false, positions: layout.positions,
      flavor: layout.flavor,
    })) as Record<string, unknown>;
    delete (raw["positions"] as Record<string, unknown>)["blacksmith"];
    const repaired = sanitizeLayout(raw);
    assert.ok(repaired != null, "v8 layout must not sanitize to null");
    for (const id of LAYOUT_TILE_IDS) {
      if (id === "blacksmith") continue;
      assert.deepEqual(repaired.positions[id], layout.positions[id],
        id + " unchanged, seed " + seed);
    }
    const forge = repaired.positions["blacksmith"];
    assert.ok(forge != null);
    const occupied = new Set(Object.entries(repaired.positions)
      .filter(([id]) => id !== "blacksmith")
      .map(([, pos]) => pos.x + "," + pos.y));
    assert.equal(occupied.has(forge.x + "," + forge.y), false,
      "forge cell free, seed " + seed);
    TownMap.applyLayout(repaired);
    assert.equal(TownMap.allReachable(), true,
      "repaired layout reachable, seed " + seed);
    assert.ok(TownMap.exits(TownMap.BLACKSMITH).size >= 1);
  }
  // Other missing tiles are still unusable.
  const broken = JSON.parse(JSON.stringify({
    seed: 1, move_count: 0, legacy: false,
    positions: generateLayout(1, 0).positions, flavor: {},
  })) as Record<string, unknown>;
  delete (broken["positions"] as Record<string, unknown>)["shop"];
  assert.equal(sanitizeLayout(broken), null);
});

// ------------------------------------------------------------------
// 3. Save migration
// ------------------------------------------------------------------

test("migration: v8 town gains only the forge + pending notice", () => {
  const town = namedTown("Forgewick");
  const before = JSON.parse(JSON.stringify(town.layout.positions)) as
    Record<string, { x: number; y: number }>;
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  json["version"] = 8;
  delete json["ben_till"];
  delete json["pending_forge_notice"];
  delete (json["npcs"] as Record<string, unknown>)["Ben"];
  delete ((json["layout"] as Record<string, unknown>)["positions"] as
    Record<string, unknown>)["blacksmith"];

  const migrated = Town.fromJson(JSON.stringify(json));
  assert.equal(migrated.pendingForgeNotice, true);
  assert.equal(migrated.featuresUpdated, true);
  assert.equal(migrated.needsFeatureUpdate(), false);
  for (const id of LAYOUT_TILE_IDS) {
    if (id === "blacksmith") continue;
    assert.deepEqual(migrated.layout.positions[id], before[id],
      id + " byte-identical after v9 migration");
  }
  assert.ok(migrated.layout.positions["blacksmith"] != null);
  assert.equal(migrated.canEnterTile("blacksmith"), true);
  assert.equal(migrated.benServicesAvailable(), true);
  assert.equal(migrated.alive(TownNpc.BEN), true, "Ben arrives alive");
  assert.equal(TownMap.allReachable(), true);
  // Notice persists until shown/cleared, then stays cleared.
  const stillPending = Town.fromJson(migrated.toJson());
  assert.equal(stillPending.pendingForgeNotice, true);
  stillPending.pendingForgeNotice = false;
  assert.equal(Town.fromJson(stillPending.toJson()).pendingForgeNotice,
    false);
  assert.equal(JSON.parse(migrated.toJson())["version"], 10);
});

test("migration: pre-0.5 town has no forge until the feature update", () => {
  const town = namedTown("Oldforge");
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  json["version"] = 7;
  delete json["features_updated"];
  delete json["layout"];
  delete json["mayor"];
  delete json["home"];
  delete json["time"];
  delete json["ben_till"];
  delete json["pending_forge_notice"];
  const npcs = json["npcs"] as Record<string, unknown>;
  delete npcs["Liefling"];
  delete npcs["Ben"];

  const migrated = Town.fromJson(JSON.stringify(json));
  assert.equal(migrated.needsFeatureUpdate(), true);
  assert.equal(migrated.layout.legacy, true);
  assert.equal(migrated.pendingForgeNotice, false);
  assert.equal(migrated.canEnterTile("blacksmith"), false);
  assert.equal(migrated.benServicesAvailable(), false);
  assert.match(migrated.buyFromBen(hero("Early", 100), "Longsword"),
    /update town features/);
  assert.match(Town.FEATURE_UPDATE_TEXT, /Ben/);
  assert.match(Town.FEATURE_UPDATE_TEXT, /forge/);

  const notice = migrated.updateTownFeatures();
  assert.match(notice, /Ben/);
  assert.match(notice, /forge/);
  assert.equal(migrated.layout.legacy, false);
  assert.ok(migrated.layout.positions["blacksmith"] != null);
  assert.equal(migrated.canEnterTile("blacksmith"), true);
  assert.equal(migrated.benServicesAvailable(), true);
  assert.equal(TownMap.allReachable(), true);
  // The update text was the notice; no second pending notice.
  assert.equal(migrated.pendingForgeNotice, false);
  assert.equal(Town.fromJson(migrated.toJson()).pendingForgeNotice, false);
});

test("save: ben till + pending notice roundtrip", () => {
  const town = namedTown("Tillwick");
  town.benTill = new Coins(1, 2, 3, 4, 5);
  town.pendingForgeNotice = true;
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.benTill.totalCopper(),
    new Coins(1, 2, 3, 4, 5).totalCopper());
  assert.equal(reloaded.pendingForgeNotice, true);
  assert.equal(reloaded.toJson(), town.toJson(), "roundtrip stable");
});

// ------------------------------------------------------------------
// 4. Pricing and trade
// ------------------------------------------------------------------

test("pricing: Ben dearer than Rose, buys metal better, refuses the rest", () => {
  const town = namedTown("Pricewick");
  assert.ok(Blacksmith.STOCK.length >= 15);
  for (const name of Blacksmith.STOCK) {
    const item = Items.byName(name);
    assert.ok(item != null, name + " exists in catalog");
    assert.ok(Blacksmith.isForgeGear(item), name + " is forge gear");
    const benSell = town.benSellPriceCopper(item);
    const roseSell = town.buyPriceCopper(item);
    const benBuy = town.benBuyPriceCopper(item);
    const roseBuy = town.sellPriceCopper(item);
    assert.ok(benSell > roseSell,
      name + ": Ben sell " + benSell + " > Rose " + roseSell);
    assert.ok(benBuy != null && benBuy > roseBuy,
      name + ": Ben buy " + benBuy + " > Rose " + roseBuy);
    assert.ok(benBuy != null && benBuy < benSell,
      name + ": Ben buy below Ben sell");
  }
  // Exact neutral math: 125% sell, 60% buy.
  const longsword = Items.byName("Longsword")!;
  assert.equal(Blacksmith.sellPrice(longsword, 1), 1875);
  assert.equal(Blacksmith.buyPrice(longsword, 1), 900);
  // Opinion: fond Ben charges less and pays more.
  const neutralSell = town.benSellPriceCopper(longsword);
  const neutralBuy = town.benBuyPriceCopper(longsword)!;
  town.adjustOpinion(TownNpc.BEN, 25);
  assert.ok(town.benSellPriceCopper(longsword) < neutralSell);
  assert.ok(town.benBuyPriceCopper(longsword)! > neutralBuy);
  // Refusals: potions, food, quest items, the improvised rod.
  for (const name of ["Lesser Potion of Healing", "Rations",
      "Gleaming Ore", "Improvised Fishing Rod"]) {
    const item = Items.byName(name);
    assert.ok(item != null, name + " in catalog");
    assert.equal(Blacksmith.buyPrice(item, 1), null, name + " refused");
    assert.equal(town.benBuyPriceCopper(item), null);
  }
});

test("trade: buy always in stock, sell metal, non-metal pointed to Rose", () => {
  const town = namedTown("Tradewick");
  const character = hero("Buyer", 200);
  const price = town.benSellPriceCopper(Items.byName("Longsword")!);
  const tillBefore = town.benTill.totalCopper();
  assert.match(town.buyFromBen(character, "Longsword"), /You buy/);
  assert.match(town.buyFromBen(character, "Longsword"), /You buy/,
    "second longsword: the rack never empties");
  assert.equal(character.inventory.items
    .filter((item) => item.name === "Longsword").length, 2);
  assert.equal(town.benTill.totalCopper(), tillBefore + price * 2);
  assert.match(town.buyFromBen(character, "Longsword+1"),
    /Not on my rack/);
  assert.match(town.buyFromBen(hero("Poor", 1), "Iron Breastplate"),
    /Iron costs/);

  const sword = character.inventory.items
    .find((item) => item.name === "Longsword")!;
  const buyback = town.benBuyPriceCopper(sword)!;
  const purseBefore = character.inventory.coins().totalCopper();
  assert.match(town.sellToBen(character, sword), /You sell/);
  assert.equal(character.inventory.coins().totalCopper(),
    purseBefore + buyback);
  assert.equal(character.inventory.items.includes(sword), false);

  const potion = Items.byName("Lesser Potion of Healing")!.copy();
  character.inventory.items.push(potion);
  assert.match(town.sellToBen(character, potion), /Rose/);
  assert.ok(character.inventory.items.includes(potion),
    "refused item stays in the pack");
  const rod = Items.byName("Improvised Fishing Rod")!.copy();
  character.inventory.items.push(rod);
  assert.match(town.sellToBen(character, rod), /Rose|Not my trade/);
  // Equipped gear must be unequipped to sell, like Rose.
  const equipped = character.inventory.items
    .find((item) => item.name === "Longsword")!;
  character.inventory.equip(equipped);
  assert.match(town.sellToBen(character, equipped), /unequip/);
});

// ------------------------------------------------------------------
// 5. Refining
// ------------------------------------------------------------------

test("refine: cost scaling, floor, tier cap, variant rules", () => {
  const longsword = Items.byName("Longsword")!;
  assert.equal(Blacksmith.refineCost(longsword), 15000, "+1: 150 gp");
  assert.equal(Blacksmith.refineCost(Items.byName("Longsword+1")!),
    45000, "+2: 450 gp");
  assert.equal(Blacksmith.refineCost(Items.byName("Longsword+2")!),
    135000, "+3: 1350 gp");
  assert.equal(Blacksmith.refineCost(Items.byName("Longsword+3")!),
    null, "+3 is the ceiling");
  assert.equal(Blacksmith.refineCost(Items.byName("Dagger")!),
    10000, "dagger hits the 100 gp floor");
  assert.equal(Blacksmith.refinedName(longsword), "Longsword+1");
  assert.equal(Blacksmith.refinedName(Items.byName("Longsword+3")!),
    null);
  assert.equal(Blacksmith.tierOf(Items.byName("Longsword+2")!), 2);
  assert.equal(Blacksmith.canRefine(longsword), true);
  assert.equal(Blacksmith.canRefine(Items.byName("Longsword+3")!), false);
  assert.equal(Blacksmith.canRefine(
    Items.byName("Lesser Potion of Healing")!), false);
  // Armor/shields refine (variants are catalog-bound).
  assert.equal(Blacksmith.canRefine(Items.byName("Iron Breastplate")!),
    true);
  assert.equal(Blacksmith.canRefine(Items.byName("Iron Kite Shield")!),
    true);
  assert.equal(Blacksmith.refinedName(Items.byName("Iron Breastplate")!),
    "Iron Breastplate+1");
});

test("refine: pack and equipped swaps, refusals charge nothing", () => {
  const town = namedTown("Refinewick");
  const character = hero("Refiner", 1000);
  const sword = Items.byName("Longsword")!.copy();
  character.inventory.items.push(sword);
  const tillBefore = town.benTill.totalCopper();
  const purseBefore = character.inventory.coins().totalCopper();
  assert.match(town.refineWithBen(character, sword), /Longsword\+1/);
  assert.equal(character.inventory.items[0].name, "Longsword+1");
  assert.equal(character.inventory.coins().totalCopper(),
    purseBefore - 15000);
  assert.equal(town.benTill.totalCopper(), tillBefore + 15000);

  // Equipped weapon refines in the hand.
  character.inventory.equip(character.inventory.items[0]);
  assert.equal(character.inventory.main_hand.name, "Longsword+1");
  assert.match(town.refineWithBen(character,
    character.inventory.main_hand), /Longsword\+2/);
  assert.equal(character.inventory.main_hand.name, "Longsword+2");

  // Armor: swaps in the armor slot once the variant is in the
  // catalog; until then a graceful refusal that charges nothing.
  const breastplate = Items.byName("Iron Breastplate")!.copy();
  character.inventory.items.push(breastplate);
  character.inventory.equip(breastplate);
  const purse2 = character.inventory.coins().totalCopper();
  const armorResult = town.refineWithBen(character, breastplate);
  if (Items.byName("Iron Breastplate+1") != null) {
    assert.match(armorResult, /Iron Breastplate\+1/);
    assert.ok(character.inventory.armor
      .some((piece) => piece.name === "Iron Breastplate+1"));
  } else {
    assert.match(armorResult, /Not yet|steel/);
    assert.ok(character.inventory.armor.includes(breastplate as never));
    assert.equal(character.inventory.coins().totalCopper(), purse2,
      "refused refine charges nothing");
  }

  // +3 ceiling, non-gear, and empty purse all refuse cleanly.
  const maxed = Items.byName("Longsword+3")!.copy();
  character.inventory.items.push(maxed);
  assert.match(town.refineWithBen(character, maxed), /ceiling|\+3/);
  const potion = Items.byName("Lesser Potion of Healing")!.copy();
  character.inventory.items.push(potion);
  assert.match(town.refineWithBen(character, potion), /Rose/);
  const poor = hero("Broke", 10);
  const poorSword = Items.byName("Longsword")!.copy();
  poor.inventory.items.push(poorSword);
  assert.match(town.refineWithBen(poor, poorSword), /Serious coin/);
  assert.equal(poor.inventory.items[0].name, "Longsword");
});

// ------------------------------------------------------------------
// 6. Conversation, quests, cat
// ------------------------------------------------------------------

test("conversation: Ben greetings, topics, tones, others both ways", () => {
  const town = namedTown("Talkwick");
  const character = hero("Talker");
  const ben = TownNpc.BEN;
  assert.match(TownConversation.greeting(ben, town, character, 1, false),
    /Talker/);
  assert.match(TownConversation.greeting(ben, town, character, 5, true),
    /Talker/);
  for (const topic of [Topic.SELF, Topic.SERVICE, Topic.GOSSIP,
      Topic.DUNGEON, Topic.OTHERS, Topic.EVENTS]) {
    const line = TownConversation.topicLine(ben, topic, town, character,
      topic === Topic.OTHERS ? TownNpc.ROSE : null);
    assert.equal(line.includes("{name}"), false, line);
    assert.ok(line.length > 20, line);
  }
  for (const topic of [Topic.SELF, Topic.SERVICE, Topic.GOSSIP,
      Topic.DUNGEON]) {
    assert.ok(TownConversation.variantCount(ben, topic) >= 6,
      "deep pool: " + topic.name);
  }
  // Ben on Rose, Rose on Ben, mayor on Ben.
  assert.match(TownConversation.topicLine(ben, Topic.OTHERS, town,
    character, TownNpc.ROSE), /Rose/);
  assert.match(TownConversation.topicLine(TownNpc.ROSE, Topic.OTHERS,
    town, character, ben), /Ben|Lugnut/);
  assert.match(TownConversation.topicLine(TownNpc.LIEFLING, Topic.OTHERS,
    town, character, ben), /Ben/);
  assert.match(TownConversation.topicLine(ben, Topic.SELF, town,
    character, null), /Ben|Lugnut|forge|hammer|anvil|cat/i);
  assert.ok(TownConversation.deeperLine(ben, Topic.SERVICE, town,
    character).length > 0);
  for (const tone of [Tone.KIND, Tone.NEUTRAL, Tone.RUDE]) {
    assert.ok(TownConversation.toneLine(ben, tone, town, character)
      .length > 0);
  }
  assert.ok(TownConversation.goodbyeLine(ben, town, character).length > 0);
  assert.equal(TownConversation.serviceCommand(ben), "forge");
  assert.match(TownConversation.serviceLabel(ben), /forge/i);
  assert.match(TownConversation.topicLabel(ben, Topic.SERVICE),
    /forge|refining/i);
  for (const situation of Situation.values()) {
    const line = TownDialogue.line(ben, situation, town, "Talker");
    assert.equal(line.includes("{name}"), false, line);
    assert.equal(line.includes("{lastDeath}"), false, line);
    assert.equal(line.includes("{town}"), false, line);
  }
});

test("quests: Ben posts civic work; turn-in raises his opinion", async () => {
  const town = namedTown("Questwick");
  assert.equal(Quests.boardForTemplate("civic-ben-ore"), "civic");
  assert.equal(Quests.boardForTemplate("civic-ben-kobolds"), "civic");
  let posting: Quests.Quest | undefined;
  for (let i = 0; i < 300 && posting == null; i++) {
    Quests.refreshBoard(town, "civic");
    posting = town.questBoard.find((q) => q.giver === "Ben");
  }
  assert.ok(posting != null, "Ben posting appears on the civic board");
  assert.equal(posting.board, "civic");
  assert.equal(posting.giverNpc(), TownNpc.BEN);

  const character = hero("Errand");
  character.inventory.items.push(Items.byName("Gleaming Ore")!.copy());
  const quest = new Quests.Quest();
  quest.id = "civic-ben-ore#test";
  quest.template = "civic-ben-ore";
  quest.giver = "Ben";
  quest.kind = "BRING";
  quest.title = "Ore for the Forge";
  quest.blurb = "Bring me a chunk of gleaming ore from below.";
  quest.target = "Gleaming Ore";
  quest.goal = 1;
  quest.rewardCopper = 900;
  quest.opinion = 7;
  quest.acceptedBy = character.name;
  quest.board = "civic";
  town.activeQuests.push(quest);
  const opinionBefore = town.opinion(TownNpc.BEN);
  const result = await Quests.turnIn(town, character, quest, false);
  assert.match(result, /forge|Lugnut/);
  assert.ok(town.opinion(TownNpc.BEN) > opinionBefore,
    "Ben fondness path");
  assert.equal(character.inventory.items
    .some((item) => item.name === "Gleaming Ore"), false,
    "ore handed over");
});

test("cat: Lugnut is Ben's, and the forge is a favorite", () => {
  const lugnut = animalById("lugnut");
  assert.ok(lugnut != null);
  assert.match(lugnut.owner, /Ben the Blacksmith/);
  assert.match(lugnut.owner, /begged someone to take him and then kept him/);
  assert.ok(lugnut.favorites.includes("blacksmith"));
});
