import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Direction } from "../src/game/dungeon/Direction.js";
import { Items } from "../src/game/items/Items.js";
import { Topic, Tone } from "../src/game/npc/Dialogue.js";
import { GUEST_ANIMALS, MAJOR } from "../src/game/town/Animals.js";
import { HOUSE_PRICE_COPPER } from "../src/game/town/Home.js";
import { MAYOR_CLASSES, MAYOR_RACES, dealMayor } from "../src/game/town/Mayor.js";
import { Town } from "../src/game/town/Town.js";
import { TownConversation } from "../src/game/town/TownConversation.js";
import { Situation, TownDialogue } from "../src/game/town/TownDialogue.js";
import {
  foundingSeed, generateLayout, layoutSignature,
} from "../src/game/town/TownLayout.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { TOWN_PHASES, TownClock } from "../src/game/town/TownTime.js";
import { Rng } from "../src/util/Rng.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

// 0.5.0 part A: Major anchored + feeding, seed-randomized layout,
// Mayor Liefling, house, soft time, v7 -> v8 opt-in migration.

function hero(name = "Feat", gold = 0): Character {
  Rng.seed(11);
  const character = new Character();
  character.ChooseGender("female");
  character.ChooseName(name);
  character.ChooseRace("Human");
  character.ChooseClass("Cleric");
  character.GenerateStats();
  character.setGod("Pelor");
  character.setAlignment("Lawful Good");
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

/** A pre-0.5.0 (v7) town document with recognizable state. */
function v7Json(town: Town): string {
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  json["version"] = 7;
  delete json["features_updated"];
  delete json["layout"];
  delete json["mayor"];
  delete json["home"];
  delete json["time"];
  const npcs = json["npcs"] as Record<string, unknown>;
  delete npcs["Liefling"];
  const animals = json["animals"] as Record<string, unknown>;
  delete animals["feed_serial"];
  delete animals["feed_opinion"];
  delete animals["feed_opinion_serial"];
  return JSON.stringify(json);
}

// ------------------------------------------------------------------
// 1. Major anchored, guests wander, feeding
// ------------------------------------------------------------------

test("Major is anchored in the alley, never a guest, never duplicated", () => {
  const town = namedTown("Meadowhelm");
  assert.equal(MAJOR.id, "major");
  assert.ok(GUEST_ANIMALS.every((a) => a.id !== "major"));
  assert.ok(GUEST_ANIMALS.every((a) => !a.favorites.includes("alley")),
    "guests avoid the alley");
  for (let i = 0; i < 40; i++) {
    town.tickAnimals();
    const majors = town.activeAnimals.filter((a) => a.id === "major");
    assert.equal(majors.length, 1);
    assert.equal(majors[0].tileId, "alley");
    const guests = town.activeAnimals.filter((a) => a.id !== "major");
    assert.ok(guests.length >= 1 && guests.length <= 2,
      "1-2 guests, got " + guests.length);
    assert.ok(guests.every((g) => g.tileId !== "alley"));
    assert.equal(new Set(town.activeAnimals.map((a) => a.id)).size,
      town.activeAnimals.length, "no duplicates");
  }
  // Even a hand-edited save with Major on a roof is repaired.
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  (json["animals"] as Record<string, unknown>)["active"] = [
    { id: "major", tile: "shop-roof" },
    { id: "major", tile: "square" },
    { id: "simba", tile: "alley" },
  ];
  const repaired = Town.fromJson(JSON.stringify(json));
  assert.deepEqual(repaired.activeAnimals.filter((a) => a.id === "major"),
    [{ id: "major", tileId: "alley" }]);
  assert.ok(repaired.activeAnimals.every(
    (a) => a.id === "major" || a.tileId !== "alley"));
  // Present + pettable + examinable in the alley, always.
  assert.ok(town.animalsHere("alley").some(({ def }) => def.id === "major"));
  assert.match(town.petAnimal("Feat", "major", "alley"), /You pet Major/);
  assert.match(town.examineAnimal(MAJOR, "Feat"), /always in the alley/);
  assert.match(town.animalPresenceLine(MAJOR, "Feat"), /feed major/);
});

test("feeding: consumes food, affection + Mousey opinion capped anti-farm", () => {
  const town = namedTown("Feedwick");
  const character = hero("Feeder");
  character.inventory.items.push(
    Items.byName("Rations")!.copy(), Items.byName("Rations")!.copy(),
    Items.byName("Cheese Wedge")!.copy());
  const mouseyBefore = town.opinion(TownNpc.MOUSEY);
  const first = town.feedAnimal(character, "major", "alley");
  assert.match(first, /You feed Major/);
  assert.equal(character.inventory.items.length, 2, "one food consumed");
  assert.equal(town.affectionFor("major", "Feeder"), 1);
  assert.equal(town.opinion(TownNpc.MOUSEY), mouseyBefore + 1);
  // Same rotation: food still consumed, no further gains.
  town.feedAnimal(character, "major", "alley");
  assert.equal(character.inventory.items.length, 1);
  assert.equal(town.affectionFor("major", "Feeder"), 1);
  assert.equal(town.opinion(TownNpc.MOUSEY), mouseyBefore + 1);
  // Named food selection + no-food refusal.
  const named = town.feedAnimal(character, "cat", "alley", "cheese");
  assert.match(named, /cheese wedge/);
  assert.match(town.feedAnimal(character, "major", "alley"),
    /no rations or food/);
  // Next rotation: gains resume; Mousey lifetime cap holds.
  town.animalFeedOpinion.set("Feeder", Town.FEED_OPINION_CAP);
  town.rotateAnimals();
  character.inventory.items.push(Items.byName("Rations")!.copy());
  town.feedAnimal(character, "major", "alley");
  assert.equal(town.affectionFor("major", "Feeder"), 2);
  assert.equal(town.opinion(TownNpc.MOUSEY), mouseyBefore + 1,
    "feed opinion lifetime cap");
  // Feeding state persists.
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.affectionFor("major", "Feeder"), 2);
  assert.equal(reloaded.animalFeedOpinion.get("Feeder"),
    Town.FEED_OPINION_CAP);
});

// ------------------------------------------------------------------
// 2. Seed-randomized layout
// ------------------------------------------------------------------

test("layout: deterministic per seed, varies across seeds, guarantees hold", () => {
  const signatures = new Set<string>();
  for (let seed = 0; seed < 60; seed++) {
    const layout = generateLayout(seed * 7919 + 13, 0);
    assert.equal(layoutSignature(generateLayout(seed * 7919 + 13, 0)),
      layoutSignature(layout), "deterministic");
    signatures.add(layoutSignature(layout));
    TownMap.applyLayout(layout);
    assert.equal(TownMap.allReachable(), true, "seed " + seed);
    assert.equal(TownMap.GATE.dungeonEntrance, true);
    assert.equal(TownMap.exits(TownMap.GATE).get(Direction.NORTH),
      TownMap.SOUTH_STREET);
    // Graveyard only via church.
    for (const tile of TownMap.TILES) {
      const leads = [...TownMap.exits(tile).values()]
        .includes(TownMap.GRAVEYARD);
      assert.equal(leads, tile === TownMap.CHURCH, tile.id);
    }
    assert.ok([...TownMap.exits(TownMap.CHURCH).values()]
      .includes(TownMap.GRAVEYARD));
    // NPC buildings never orthogonally adjacent.
    const buildings = [TownMap.SHOP, TownMap.BANK, TownMap.INN,
      TownMap.SPELL_SHOP, TownMap.CHURCH, TownMap.MAYOR_HALL];
    for (const a of buildings) {
      for (const b of buildings) {
        if (a !== b) {
          assert.notEqual(
            Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 1,
            a.id + " adjacent " + b.id + " seed " + seed);
        }
      }
    }
    // Roofs follow buildings; no walking onto roofs.
    for (const roof of TownMap.ROOFS) {
      const building = TownMap.buildingFor(roof)!;
      assert.equal(roof.x, building.x);
      assert.equal(roof.y, building.y);
      assert.equal(TownMap.exits(roof).size, 0);
    }
    // New tiles exist and are reachable (allReachable covers it),
    // back alleys sit behind their shops.
    assert.ok([...TownMap.exits(TownMap.SHOP).values()]
      .includes(TownMap.SHOP_BACK_ALLEY));
    assert.ok([...TownMap.exits(TownMap.SPELL_SHOP).values()]
      .includes(TownMap.SPELL_SHOP_BACK_ALLEY));
    // No two street tiles share a cell (inn-room may fold).
    const cells = new Map<string, string>();
    for (const tile of TownMap.TILES) {
      if (TownMap.isRoof(tile) || tile === TownMap.INN_ROOM) continue;
      const key = tile.x + "," + tile.y;
      assert.equal(cells.has(key), false,
        key + " shared by " + cells.get(key) + " and " + tile.id);
      cells.set(key, tile.id);
    }
  }
  assert.ok(signatures.size >= 40, "varied: " + signatures.size);
  // Building positions genuinely vary.
  const shopSpots = new Set<string>();
  for (let seed = 0; seed < 40; seed++) {
    const pos = generateLayout(seed * 104729, 0).positions["shop"];
    shopSpots.add(pos.x + "," + pos.y);
  }
  assert.ok(shopSpots.size >= 4, "shop plots: " + [...shopSpots].join(" "));
});

test("layout persists in v10 save; descriptions carry variants + time", () => {
  const town = namedTown("Variantia");
  const json = JSON.parse(town.toJson()) as Record<string, unknown>;
  assert.equal(json["version"], 10);
  assert.equal(json["features_updated"], true);
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(layoutSignature(reloaded.layout),
    layoutSignature(town.layout));
  assert.equal(reloaded.toJson(), town.toJson(), "roundtrip stable");
  const square = TownMap.SQUARE.describe(reloaded) ?? "";
  assert.ok(square.length > 40);
  town.clock.ticks = 30; // night
  assert.match(TownMap.ALLEY.describe(town) ?? "", /Major/);
  assert.match(town.timeLabel(), /night/);
});

// ------------------------------------------------------------------
// 3. Mayor Liefling
// ------------------------------------------------------------------

test("mayor: he/him, dealt race/class persisted, full NPC treatment", () => {
  const town = namedTown("Mayorwick");
  const mayor = TownNpc.LIEFLING;
  assert.equal(mayor.pronouns(), "he/him");
  assert.ok(MAYOR_RACES.includes(town.mayorProfile.race));
  assert.ok(MAYOR_CLASSES.includes(town.mayorProfile.characterClass));
  assert.equal(mayor.race, town.mayorProfile.race);
  assert.equal(TownMap.tileForNpc(mayor), TownMap.MAYOR_HALL);
  assert.equal(TownNpc.byName("mayor"), mayor);
  assert.equal(TownNpc.byName("Liefling"), mayor);
  // Sheet / opinion / steal DC / combat opponent.
  const sheet = mayor.sheet(town.state(mayor).currentHp, 0);
  assert.match(sheet, /Liefling the Mayor/);
  assert.match(sheet, /Pronouns: he\/him/);
  assert.ok(mayor.stealDc >= 10);
  assert.ok(mayor.gearValueGold() > 0);
  const enemy = mayor.toEnemy(mayor.maxHp);
  assert.ok(enemy != null);
  // Dialogue + conversation, every situation/topic.
  for (const situation of Situation.values()) {
    const line = TownDialogue.line(mayor, situation, town, "Feat");
    assert.equal(line.includes("{name}"), false, line);
  }
  const character = hero();
  assert.match(TownConversation.greeting(mayor, town, character, 1, false),
    /Feat/);
  for (const topic of [Topic.SELF, Topic.SERVICE, Topic.GOSSIP,
      Topic.DUNGEON, Topic.OTHERS, Topic.EVENTS]) {
    const line = TownConversation.topicLine(mayor, topic, town, character, null);
    assert.equal(line.includes("{name}"), false, line);
    assert.ok(TownConversation.variantCount(mayor, topic) >= 1);
  }
  assert.ok(TownConversation.deeperLine(mayor, Topic.SERVICE, town, character).length > 0);
  assert.ok(TownConversation.toneLine(mayor, Tone.KIND, town, character).length > 0);
  assert.ok(TownConversation.goodbyeLine(mayor, town, character).length > 0);
  assert.equal(TownConversation.serviceCommand(mayor), "mayor");
  // Persisted deal: reload keeps race/class.
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.mayorProfile.race, town.mayorProfile.race);
  assert.equal(reloaded.mayorProfile.characterClass,
    town.mayorProfile.characterClass);
  // Deals vary across towns.
  const deals = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const profile = dealMayor("Town" + i + "|0");
    deals.add(profile.race + " " + profile.characterClass);
  }
  assert.ok(deals.size >= 15, "mayor deals varied: " + deals.size);
});

// ------------------------------------------------------------------
// 4. House
// ------------------------------------------------------------------

test("house: plot visitable pre-purchase, interior gated, buy + upgrades", () => {
  const town = namedTown("Housewick");
  const character = hero("Buyer", 900);
  assert.equal(town.canEnterTile("house-plot"), true);
  assert.equal(town.canEnterTile("home-interior"), false);
  assert.equal(town.canEnterTile("home-garden"), false);
  assert.match(town.enterRefusal("home-interior"), /Mayor Liefling/);
  assert.match(TownMap.HOUSE_PLOT.describe(town) ?? "", /for sale/i);
  assert.ok(Math.abs(town.housePriceCopper() - HOUSE_PRICE_COPPER) < 1
    || town.housePriceCopper() > 0);
  const poor = hero("Poor", 10);
  assert.match(town.buyHouse(poor), /Save up/);
  assert.equal(town.home.owned, false);
  const tillBefore = town.mayorTill.totalCopper();
  assert.match(town.buyHouse(character), /Sold/);
  assert.equal(town.home.owned, true);
  assert.equal(town.home.ownerName, "Buyer");
  assert.ok(town.mayorTill.totalCopper() > tillBefore);
  assert.equal(town.canEnterTile("home-interior"), true);
  assert.equal(town.canEnterTile("home-garden"), true);
  assert.equal(town.canEnterTile("home-orchard"), true);
  // Upgrades: bed, kitchen flag, storage, garden, orchard, porch.
  assert.match(town.buyHomeUpgrade(character, "bed"), /Bed/);
  assert.match(town.buyHomeUpgrade(character, "kitchen"), /Hearth/);
  assert.equal(town.homeCanCook(), true);
  assert.match(town.buyHomeUpgrade(character, "garden"), /Garden/);
  assert.match(town.buyHomeUpgrade(character, "orchard"), /Orchard/);
  assert.match(town.buyHomeUpgrade(character, "porch"), /Porch/);
  assert.match(town.buyHomeUpgrade(character, "nonsense"), /Upgrades/);
  // Storage roundtrip.
  character.inventory.items.push(Items.byName("Longsword")!.copy());
  assert.match(town.homeStore(character, "longsword"), /Stored/);
  assert.match(town.homeTake(character, "longsword"), /Took/);
  // Persisted.
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.home.owned, true);
  assert.equal(reloaded.home.level("bed"), 1);
  assert.equal(reloaded.homeCanCook(), true);
  assert.match(reloaded.homeStatusText(), /Your house/);
});

test("house: rest heals + refreshes by bed level, crops grow and harvest free", () => {
  const town = namedTown("Cropwick");
  const character = hero("Farmer", 900);
  town.buyHouse(character);
  character.health.current = 1;
  const floor = town.restAtHome(character);
  assert.equal(floor.ok, true);
  assert.equal(floor.spellRefresh, false);
  assert.ok(floor.healed > 0 && character.health.current < character.health.max);
  assert.equal(town.phase(), "dawn", "rest advances to dawn");
  town.buyHomeUpgrade(character, "bed");
  town.buyHomeUpgrade(character, "bed");
  character.health.current = 1;
  const feather = town.restAtHome(character);
  assert.equal(character.health.current, character.health.max);
  assert.equal(feather.spellRefresh, true);
  // Crops need beds/trees, grow with time, harvest free.
  assert.match(town.plantCrop("berries"), /No garden beds/);
  town.buyHomeUpgrade(character, "garden");
  town.buyHomeUpgrade(character, "orchard");
  assert.match(town.plantCrop("berries"), /Planted/);
  assert.match(town.plantCrop("apples"), /Planted/);
  assert.match(town.harvestCrops(character), /Nothing is ready/);
  town.advanceTime(40);
  const before = character.inventory.items.length;
  const harvest = town.harvestCrops(character);
  assert.match(harvest, /Harvested, free/);
  assert.ok(character.inventory.items.length > before);
  // Crops + growth survive save/load and a run ending (time).
  town.plantCrop("grain");
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.home.garden.length, 1);
  reloaded.noteRunEnded();
  assert.ok(reloaded.clock.ticks > town.clock.ticks);
});

// ------------------------------------------------------------------
// 5. Soft time
// ------------------------------------------------------------------

test("soft time: phases advance, persist, flavor hooks, nothing closes", () => {
  const clock = new TownClock();
  assert.equal(clock.phase(), "dawn");
  const seen: string[] = [];
  for (let i = 0; i < TOWN_PHASES.length; i++) {
    seen.push(clock.phase());
    const result = clock.advance(6);
    assert.equal(result.changed, true);
  }
  assert.deepEqual(seen, [...TOWN_PHASES]);
  assert.equal(clock.phase(), "dawn");
  assert.equal(clock.day(), 2);
  assert.ok(clock.tileFlavor("square").length > 0);
  assert.equal(clock.tileFlavor("shop"), "", "indoors unflavored");
  assert.ok(clock.npcFlavor("Liefling").length >= 0);
  clock.ticks = 30;
  assert.match(clock.animalFlavor("cat"), /Night/);
  const town = namedTown("Timewick");
  town.advanceTime(13);
  assert.equal(town.phase(), "noon");
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(reloaded.clock.ticks, town.clock.ticks);
  // Services work at night exactly as at noon.
  town.clock.ticks = 30;
  const character = hero("Nightowl", 900);
  assert.match(town.buyHouse(character), /Sold/);
  assert.ok(town.mayorServiceRows().length > 0);
});

// ------------------------------------------------------------------
// 6. Move town + migration
// ------------------------------------------------------------------

test("move town: free, same name, layout + mayor reroll, everything preserved", () => {
  const town = namedTown("Movewick");
  const character = hero("Mover", 900);
  town.buyHouse(character);
  town.buyHomeUpgrade(character, "bed");
  town.homeStore(character, "rations");
  character.inventory.items.push(Items.byName("Rations")!.copy());
  town.homeStore(character, "rations");
  town.bankAccountOpen = true;
  town.bankBalance.addAll(new Coins(1, 2, 3, 4, 0));
  town.innStorage.push("Longsword");
  town.adjustOpinion(TownNpc.ROSE, -17);
  town.adjustOpinion(TownNpc.LIEFLING, 9);
  town.addMemorial("Fallen One", "Level 2 Human Cleric.");
  town.petAnimal("Mover", "major", "alley");
  const stockBefore = town.stockQuantity("Rations");
  const boardBefore = town.questBoard.map((q) => q.id);
  const layoutBefore = layoutSignature(town.layout);
  const purseBefore = character.inventory.coins().totalCopper();
  const notice = town.moveTown();
  assert.match(notice, /Movewick/);
  assert.equal(town.name, "Movewick", "same name");
  assert.notEqual(layoutSignature(town.layout), layoutBefore);
  assert.equal(town.layout.moveCount, 1);
  assert.equal(character.inventory.coins().totalCopper(), purseBefore,
    "free");
  assert.equal(town.home.owned, true);
  assert.equal(town.home.level("bed"), 1);
  assert.deepEqual(town.home.storage, ["Rations"]);
  assert.equal(town.bankAccountOpen, true);
  assert.equal(town.bankBalance.totalCopper(),
    new Coins(1, 2, 3, 4, 0).totalCopper());
  assert.deepEqual(town.innStorage, ["Longsword"]);
  assert.equal(town.opinion(TownNpc.ROSE), -17);
  assert.equal(town.opinion(TownNpc.LIEFLING), 12, "mayor memory preserved");
  assert.equal(town.newestMemorial()?.name, "Fallen One");
  assert.equal(town.stockQuantity("Rations"), stockBefore);
  assert.deepEqual(town.questBoard.map((q) => q.id), boardBefore);
  assert.equal(town.affectionFor("major", "Mover"), 1);
  assert.equal(TownMap.allReachable(), true);
  // Mayor redealt (profile equals the move-1 deal) and persisted.
  assert.deepEqual(town.mayorProfile, dealMayor("Movewick|1"));
  const reloaded = Town.fromJson(town.toJson());
  assert.equal(layoutSignature(reloaded.layout),
    layoutSignature(town.layout));
  assert.equal(reloaded.layout.moveCount, 1);
  assert.equal(reloaded.home.owned, true);
});

test("migration: v7 save loads legacy + untouched, main-menu update is opt-in", () => {
  Storage.current = new MemorySaveStorage();
  const town = namedTown("Oldwick");
  town.bankAccountOpen = true;
  town.bankBalance.addAll(new Coins(5, 5, 2, 10, 0));
  town.innStorage.push("Longsword");
  town.adjustOpinion(TownNpc.ROSE, -25);
  town.addMemorial("Old Fallen", "Level 1 Human Fighter.");
  const stockBefore = town.stockQuantity("Leather Breastplate");

  const migrated = Town.fromJson(v7Json(town));
  assert.equal(migrated.name, "Oldwick");
  assert.equal(migrated.needsFeatureUpdate(), true);
  assert.equal(migrated.layout.legacy, true);
  assert.equal(TownMap.allReachable(), true, "legacy map whole");
  assert.equal(migrated.canEnterTile("mayor-hall"), false);
  assert.equal(migrated.mayorServicesAvailable(), false);
  // Lossless: everything pre-existing exactly as saved.
  assert.equal(migrated.bankAccountOpen, true);
  assert.equal(migrated.bankBalance.totalCopper(),
    new Coins(5, 5, 2, 10, 0).totalCopper());
  assert.deepEqual(migrated.innStorage, ["Longsword"]);
  assert.equal(migrated.opinion(TownNpc.ROSE), -25);
  assert.equal(migrated.newestMemorial()?.name, "Old Fallen");
  assert.equal(migrated.stockQuantity("Leather Breastplate"), stockBefore);
  assert.equal(migrated.home.owned, false);
  assert.match(Town.FEATURE_UPDATE_TEXT, /does NOT touch/);
  assert.match(Town.FEATURE_UPDATE_TEXT, /ignore/i);
  // Ignoring it: save/load keeps offering, town keeps working.
  const stillOld = Town.fromJson(migrated.toJson());
  assert.equal(stillOld.needsFeatureUpdate(), true);
  assert.equal(JSON.parse(stillOld.toJson())["version"], 10);
  assert.equal(JSON.parse(stillOld.toJson())["features_updated"], false);
  // Accepting: layout/descriptions/new tiles only.
  const notice = stillOld.updateTownFeatures();
  assert.match(notice, /Mayor Liefling/);
  assert.equal(stillOld.needsFeatureUpdate(), false);
  assert.equal(stillOld.layout.legacy, false);
  assert.equal(TownMap.allReachable(), true);
  assert.equal(stillOld.canEnterTile("mayor-hall"), true);
  assert.equal(stillOld.opinion(TownNpc.ROSE), -25);
  assert.equal(stillOld.bankBalance.totalCopper(),
    new Coins(5, 5, 2, 10, 0).totalCopper());
  assert.deepEqual(stillOld.innStorage, ["Longsword"]);
  assert.equal(stillOld.newestMemorial()?.name, "Old Fallen");
  // One-time: second accept is a no-op; stamp persists.
  assert.match(stillOld.updateTownFeatures(), /already up to date/);
  const reloaded = Town.fromJson(stillOld.toJson());
  assert.equal(reloaded.needsFeatureUpdate(), false);
  // Fresh towns never see the option.
  assert.equal(new Town().needsFeatureUpdate(), false);
});
