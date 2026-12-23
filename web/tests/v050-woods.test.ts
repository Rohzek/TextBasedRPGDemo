import assert from "node:assert";
import { test } from "node:test";

import { Cooking } from "../src/game/cooking/Cooking.js";
import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Direction } from "../src/game/dungeon/Direction.js";
import { Gear } from "../src/game/items/Gear.js";
import type { Item } from "../src/game/items/Item.js";
import { Items } from "../src/game/items/Items.js";
import { Quests } from "../src/game/quest/Quests.js";
import { Town } from "../src/game/town/Town.js";
import { Hunt } from "../src/game/woods/Hunt.js";
import { Woods } from "../src/game/woods/Woods.js";
import { Rng } from "../src/util/Rng.js";

// 0.5.0 part B: woods overworld, hunting, cooking.
// Rules/defaults: docs/WOODS-COOKING.md; wiring: INTEGRATION-B.md.

function character(name = "Testa"): Character {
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
  // Deterministic hunt checks: Dex/Wis 10 = +0, Fighter = no prof.
  c.stats.core.dexterity = 10;
  c.stats.core.wisdom = 10;
  c.health.max = 30;
  c.health.current = 20;
  c.mana.max = 10;
  c.mana.current = 5;
  return c;
}

function give(c: Character, name: string, count = 1): Item {
  let item: Item | null = null;
  for (let i = 0; i < count; i++) {
    item = Items.byName(name)!.copy();
    const charges = Gear.fullCharges(name);
    if (charges !== undefined) {
      item.charges = charges;
    }
    c.inventory.items.push(item);
  }
  return item as Item;
}

function countInPack(c: Character, name: string): number {
  return c.inventory.items.filter((i) => i.name === name).length;
}

function teleport(state: Woods.WoodsState, tileId: number): Woods.Tile {
  state.playerTileId = tileId;
  const tile = Woods.tileById(state, tileId);
  tile.discovered = true;
  return tile;
}

// ------------------------------------------------------------------
// Woods generation
// ------------------------------------------------------------------

test("woods generation: enchanted quotas, entry, puzzle, weapon, kobold", () => {
  const state = Woods.generate({ seed: 42 });
  // Forest update: dimensions roll independently (seed 42 = 5x11).
  assert.equal(state.width, 5);
  assert.equal(state.height, 11);
  assert.equal(state.tiles.length, 55);
  const entry = Woods.currentTile(state);
  assert.equal(entry.kind, "edge");
  assert.equal(entry.discovered, true);
  assert.match(entry.description, /enchanted|trees have moved/i);

  const puzzleTiles = state.tiles.filter((t) => t.puzzle);
  assert.equal(puzzleTiles.length, 1, "exactly one puzzle chest");
  assert.equal(puzzleTiles[0].kind, "standing-stones");
  assert.equal(state.puzzle.tileId, puzzleTiles[0].id);
  assert.ok(state.puzzle.choices.length >= 3, "button choices exist");

  const weapons = state.tiles.filter((t) => t.lootItem != null);
  assert.equal(weapons.length, 1, "exactly one dropped weapon");
  assert.ok(Items.byName(weapons[0].lootItem) != null);

  const forage = state.tiles.filter((t) => t.forageItem != null);
  assert.ok(forage.length >= 8, "generous forage: " + forage.length);
  for (const tile of forage) {
    assert.ok(Items.byName(tile.forageItem) != null,
      tile.forageItem + " in catalog");
  }
  const coinTiles = state.tiles.filter((t) => t.lootCoins != null);
  assert.ok(coinTiles.length >= 3, "lost coins scattered");
  for (const tile of coinTiles) {
    assert.ok(tile.lootCoins!.totalCopper() < 200,
      "woods coins weaker than dungeon loot");
  }
  const animals = state.tiles.filter((t) => t.animalId != null);
  assert.ok(animals.length >= 5, "huntable animals: " + animals.length);
  for (const tile of animals) {
    assert.ok(Hunt.animalById(tile.animalId) != null);
  }
  assert.ok(state.kobold.tileId >= 0, "escaped kobold present");
  assert.notEqual(state.kobold.tileId, entry.id);
  for (const tile of state.tiles) {
    assert.ok(tile.description.length > 60,
      tile.name + " has a vivid description");
    assert.ok(tile.name.length > 0);
  }
});

test("woods generation: same seed same woods, new seed new woods", () => {
  const a = Woods.generate({ seed: 7 });
  const b = Woods.generate({ seed: 7 });
  assert.deepEqual(
    a.tiles.map((t) => [t.kind, t.forageItem, t.animalId]),
    b.tiles.map((t) => [t.kind, t.forageItem, t.animalId]));
  assert.equal(a.puzzle.kind, b.puzzle.kind);
  const c = Woods.generate({ seed: 8 });
  assert.notDeepEqual(
    a.tiles.map((t) => t.kind), c.tiles.map((t) => t.kind));
  // Randomized each entry when no seed is pinned.
  Rng.seed(99);
  const d = Woods.generate();
  Rng.seed(100);
  const e = Woods.generate();
  assert.notEqual(d.seed, e.seed);
});

test("woods movement, exits, blocked edge, leave anytime, map", () => {
  const state = Woods.generate({ seed: 3 });
  const entry = Woods.currentTile(state);
  assert.ok(Woods.exits(state).includes(Direction.NORTH));
  assert.ok(!Woods.exits(state).includes(Direction.SOUTH),
    "entry is on the south edge");

  const blocked = Woods.move(state, Direction.SOUTH);
  assert.equal(blocked.moved, false);
  assert.match(blocked.messages.join(" "), /leave woods/);

  const moved = Woods.move(state, Direction.NORTH);
  assert.equal(moved.moved, true);
  assert.equal(moved.tile.discovered, true);
  assert.equal(state.steps, 1);
  assert.match(Woods.describeTile(state), /Paths lead/);
  assert.ok(Woods.actions(state).includes("leave woods"),
    "leave is always offered");
  assert.match(Woods.leaveSummary(state), /rearrange|different next time/);

  const map = Woods.mapState(state);
  assert.equal(map.kind, "woods");
  assert.ok(map.cells.length >= 2,
    "discovered tiles only, plus revealed blockers");
  assert.ok(map.cells.some((c) => c.current));
  assert.ok(map.cells.filter((c) => c.icon !== "X")
    .every((c) => c.exits.length > 0), "passable cells have exits");
  assert.ok(map.cells.filter((c) => c.icon === "X")
    .every((c) => c.exits.length === 0), "blocker cells have none");
  assert.match(Woods.asciiMap(state), /@/);
  assert.equal(entry.kind, "edge");
});

test("forage, search for lost coins, take dropped weapon", () => {
  const state = Woods.generate({ seed: 42 });
  const c = character();

  const forageTile = state.tiles.find((t) => t.forageItem != null)!;
  teleport(state, forageTile.id);
  const got = Woods.forage(state, c, 99); // no herbalism bonus roll
  assert.equal(got.ok, true);
  assert.equal(countInPack(c, forageTile.forageItem!), 1);
  assert.equal(Woods.forage(state, c).ok, false, "picked clean");

  const coinTile = state.tiles.find((t) => t.lootCoins != null)!;
  teleport(state, coinTile.id);
  const purseBefore = c.inventory.coins().totalCopper();
  const found = Woods.search(state, c);
  assert.equal(found.ok, true);
  assert.ok(found.coins != null && found.coins.totalCopper() > 0);
  assert.equal(c.inventory.coins().totalCopper(),
    purseBefore + found.coins!.totalCopper());
  assert.equal(Woods.search(state, c).ok, false, "already searched");

  const weaponTile = state.tiles.find((t) => t.lootItem != null)!;
  teleport(state, weaponTile.id);
  const took = Woods.takeLoot(state, c);
  assert.equal(took.ok, true);
  assert.equal(countInPack(c, weaponTile.lootItem!), 1);
  assert.equal(Woods.takeLoot(state, c).ok, false);
});

// ------------------------------------------------------------------
// Hunting
// ------------------------------------------------------------------

test("hunt: small game check, harvest, flee; dangerous combat enemy", () => {
  const c = character();
  const rabbit = Hunt.animalById("rabbit")!;
  const clean = Hunt.hunt(c, rabbit, 20);
  assert.equal(clean.outcome, "harvest");
  assert.equal(countInPack(c, "Rabbit Pelt"), 1);
  assert.equal(countInPack(c, "Rabbit Meat"), 1);

  const fled = Hunt.hunt(c, rabbit, 1);
  assert.equal(fled.outcome, "fled");
  assert.match(fled.message, /twig|bolts/);

  const bear = Hunt.animalById("bear")!;
  assert.equal(bear.dangerous, true);
  const wounded = Hunt.hunt(c, bear, 16); // beats DC 15, not superb
  assert.equal(wounded.outcome, "combat");
  assert.ok(wounded.enemy != null);
  assert.equal(wounded.enemy!.fixedLoot, true,
    "Combat loots exactly the harvest");
  assert.ok(wounded.enemy!.inventory.items
    .some((i) => i.name === "Bear Pelt"));
  assert.equal(wounded.enemy!.inventory.items
    .filter((i) => i.name === "Bear Meat").length, 3);
  assert.ok(wounded.enemy!.hp < wounded.enemy!.maxHp
    || wounded.enemy!.maxHp <= 2, "good check wounds it first");
  assert.ok(wounded.enemy!.actions.length === 1);
  assert.ok(wounded.enemy!.xp > 0);

  const superb = Hunt.hunt(c, bear, 20);
  assert.equal(superb.outcome, "harvest", "nat 20 drops even a bear");
  assert.equal(countInPack(c, "Bear Pelt"), 1);

  const charged = Hunt.hunt(c, Hunt.animalById("boar"), 2);
  assert.equal(charged.outcome, "combat");
  assert.match(charged.message, /charges/);
  assert.equal(Hunt.hunt(c, null).outcome, "none");

  // Wide variety, all with pelt + meat in the catalog.
  assert.ok(Hunt.ANIMALS.length >= 10);
  for (const animal of Hunt.ANIMALS) {
    assert.ok(Items.byName(animal.pelt) != null, animal.pelt);
    assert.ok(Items.byName(animal.meat) != null, animal.meat);
    assert.ok(Gear.isPelt(Items.byName(animal.pelt)!));
    assert.ok(Gear.isMeat(Items.byName(animal.meat)!));
  }
  assert.equal(Hunt.matchAnimal("hunt fox")?.id, "fox");
  assert.equal(Hunt.matchAnimal("deer")?.meat, "Venison");
});

test("woods huntHere clears tile on harvest, relocates on flee", () => {
  const state = Woods.generate({ seed: 5 });
  const c = character();
  const tile = state.tiles.find((t) => t.animalId != null)!;
  teleport(state, tile.id);
  const animal = Hunt.animalById(tile.animalId)!;
  const result = Woods.huntHere(state, c, animal.dangerous ? 20 : 20);
  assert.equal(result.outcome, "harvest");
  assert.equal(tile.animalId, null);

  const tile2 = state.tiles.find((t) => t.animalId != null
    && !Hunt.animalById(t.animalId)!.dangerous)!;
  teleport(state, tile2.id);
  const fled = Woods.huntHere(state, c, 1);
  assert.equal(fled.outcome, "fled");
  assert.equal(tile2.animalId, null, "gone from this tile either way");
});

// ------------------------------------------------------------------
// Kobold respawn + quest hook
// ------------------------------------------------------------------

test("escaped kobold: defeat respawns elsewhere over time; flee relocates", () => {
  const state = Woods.generate({ seed: 12 });
  const firstTile = state.kobold.tileId;
  teleport(state, firstTile);
  assert.equal(Woods.encounterHere(state), "kobold");
  const enemy = Woods.encounterEnemy(state, "kobold")!;
  assert.equal(enemy.name, "Escaped Kobold");
  assert.equal(Woods.slayQuestTarget(enemy), "Kobold",
    "kill-quest target is the roster name");

  const note = Woods.onKoboldDefeated(state);
  assert.match(note, /restocking kobolds|another will slip in/);
  assert.equal(state.kobold.tileId, -1);
  assert.ok(state.kobold.respawnInSteps! >= 8);

  // Time passes (moves); it respawns on a different tile.
  let respawnMessage = "";
  for (let i = 0; i < 20 && state.kobold.tileId < 0; i++) {
    respawnMessage += Woods.tick(state).join(" ");
  }
  assert.ok(state.kobold.tileId >= 0, "respawned while in the woods");
  assert.notEqual(state.kobold.tileId, firstTile);
  assert.notEqual(state.kobold.tileId, state.playerTileId);
  assert.match(respawnMessage, /escaped kobold has slipped in/);

  // Fleeing combat: it escapes to a different tile immediately.
  const before = state.kobold.tileId;
  teleport(state, before);
  Woods.onKoboldEscaped(state);
  assert.notEqual(state.kobold.tileId, before);
  assert.notEqual(state.kobold.tileId, state.playerTileId);
});

test("kill-quest progress hook: Quests.event SLAY counts woods kills", () => {
  const town = new Town();
  const c = character();
  const quest = new Quests.Quest();
  quest.id = "test-slay";
  quest.kind = "SLAY";
  quest.target = "Kobold";
  quest.goal = 3;
  quest.title = "Keep the Stairs Clear";
  quest.giver = "Skye";
  quest.acceptedBy = c.name;
  town.activeQuests.push(quest);

  const state = Woods.generate({ seed: 12 });
  const enemy = Woods.encounterEnemy(state, "kobold")!;
  const messages = Quests.event(town, c, "SLAY",
    Woods.slayQuestTarget(enemy)!, 1);
  assert.equal(quest.progress, 1);
  assert.match(messages.join(" "), /Quest updated/);

  // Gnoll prowler counts for gnoll quests the same way.
  state.prowlerName = "Gnoll";
  const gnoll = Woods.encounterEnemy(state, "prowler")!;
  assert.equal(Woods.slayQuestTarget(gnoll), "Gnoll");
});

// ------------------------------------------------------------------
// Puzzle chest
// ------------------------------------------------------------------

test("puzzle chest: riddle/statue/lever solvable typed and by button", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 60 && seen.size < 3; seed++) {
    const state = Woods.generate({ seed });
    if (seen.has(state.puzzle.kind)) {
      continue;
    }
    seen.add(state.puzzle.kind);
    const c = character();
    teleport(state, state.puzzle.tileId);
    assert.match(Woods.examinePuzzle(state), /chest|lever|statue|Carved/i);
    assert.ok(Woods.actions(state)
      .some((a) => state.puzzle.choices.includes(a)),
      "choices are buttons");

    const purseBefore = c.inventory.coins().totalCopper();
    if (state.puzzle.kind === "lever") {
      // Wrong first pull resets; then the sequence by button labels.
      const wrong = state.puzzle.choices.find((choice) =>
        !choice.includes(state.puzzle.solution[0]))!;
      assert.equal(Woods.attemptPuzzle(state, c, wrong).solved, false);
      assert.equal(state.puzzle.progress.length, 0);
      for (const sigil of state.puzzle.solution) {
        const result = Woods.attemptPuzzle(state, c,
          "pull " + sigil + " lever");
        if (sigil !== state.puzzle.solution[state.puzzle.solution.length - 1]) {
          assert.equal(result.solved, false);
        } else {
          assert.equal(result.justSolved, true);
        }
      }
    } else {
      assert.equal(Woods.attemptPuzzle(state, c, "answer: banana").solved,
        false);
      // Typed answer (not the button label) also solves.
      const typed = state.puzzle.kind === "statue"
        ? "turn statue " + state.puzzle.solution[0]
        : state.puzzle.solution[0];
      const result = Woods.attemptPuzzle(state, c, typed);
      assert.equal(result.justSolved, true, state.puzzle.kind);
      assert.ok(result.items.length === 1);
    }
    assert.equal(state.puzzle.solved, true);
    assert.ok(c.inventory.coins().totalCopper() > purseBefore,
      "chest coins granted");
    assert.equal(countInPack(c, state.puzzle.rewardItem), 1);
    // Solving twice grants nothing twice.
    const again = Woods.attemptPuzzle(state, c, state.puzzle.choices[0]);
    assert.equal(again.justSolved, false);
    assert.equal(countInPack(c, state.puzzle.rewardItem), 1);
  }
  assert.deepEqual([...seen].sort(), ["lever", "riddle", "statue"],
    "all three puzzle kinds generate");
});

// ------------------------------------------------------------------
// Items / vendors
// ------------------------------------------------------------------

test("catalog: ingredients, spice kit, meat, pelts, dishes wired", () => {
  for (const name of ["Bell Pepper", "Onion", "Tomato", "Wild Berries",
    "Crisp Apple", "Wild Herbs", "Wild Mushrooms", "Honeycomb",
    "Duck Egg", "Sack of Flour", "Spice Kit", "Weathered Recipe Card",
    "Special Sauce", "Campfire Roast", "Hunter's Stew"]) {
    assert.ok(Items.byName(name) != null, name + " in catalog");
    assert.ok(Gear.def(name) != null, name + " has a use");
  }
  assert.equal(Gear.fullCharges("Spice Kit"), 10);
  assert.ok(Gear.isDish(Items.byName("Special Sauce")!));
  assert.ok(Gear.isFood(Items.byName("Special Sauce")!),
    "dishes heal through existing eat paths");
  assert.ok(Gear.isIngredient(Items.byName("Bell Pepper")!));
  assert.ok(!Gear.isFood(Items.byName("Rabbit Meat")!),
    "raw meat is not eaten raw");

  const vendor = Gear.vendorGear(1).map((d) => d.name);
  assert.ok(vendor.includes("Spice Kit"), "Rose stocks spice kits");
  assert.ok(vendor.includes("Bell Pepper"), "Rose stocks ingredients");
  assert.ok(!vendor.includes("Rabbit Pelt"), "Rose buys pelts, not stocks");
  assert.ok(!vendor.includes("Special Sauce"), "dishes are cooked, not stocked");
  const loot = Gear.lootGear(3).map((d) => d.name);
  for (const name of ["Bell Pepper", "Rabbit Meat", "Bear Pelt",
    "Special Sauce", "Spice Kit"]) {
    assert.ok(!loot.includes(name), name + " does not drop underground");
  }
  for (const name of ["Bell Pepper", "Onion", "Tomato", "Sack of Flour"]) {
    assert.ok(Gear.INN_FOOD.includes(name), "inn sells " + name);
  }
});

test("Rose buys pelts and meat; inn sells ingredients", () => {
  Rng.seed(21);
  const town = new Town();
  const c = character();
  c.inventory.setCoins(new Coins(0, 0, 0, 10, 0));
  const pelt = give(c, "Fox Pelt");
  const meat = give(c, "Venison");
  const before = c.inventory.coins().totalCopper();
  assert.match(town.sellToRose(c, pelt), /You sell the Fox Pelt/);
  assert.match(town.sellToRose(c, meat), /You sell the Venison/);
  assert.ok(c.inventory.coins().totalCopper() > before,
    "pelts/meat are income");
  assert.equal(countInPack(c, "Fox Pelt"), 0);

  town.innFoodStock.set("Bell Pepper", 3);
  const bought = town.buyFromInn(c, Items.byName("Bell Pepper")!);
  assert.match(bought, /Bell Pepper/);
  assert.equal(countInPack(c, "Bell Pepper"), 1);
});

// ------------------------------------------------------------------
// Cooking
// ------------------------------------------------------------------

test("cooking: known recipes only, learn, hearth, ingredients, spice", () => {
  const c = character();
  const state = Cooking.freshState();
  assert.deepEqual(state.knownRecipes, ["campfire-roast"]);
  give(c, "Rabbit Meat");
  give(c, "Bell Pepper");
  give(c, "Onion");
  give(c, "Tomato");
  give(c, "Spice Kit");

  const unknown = Cooking.canCook(c, state, "special-sauce", "inn");
  assert.equal(unknown.ok, false);
  assert.match(unknown.message, /don't know how to make/);

  const learned = Cooking.learnRecipe(state, "special-sauce",
    "Erika shows you, by vibes and experience.");
  assert.equal(learned.learned, true);
  assert.match(learned.message, /learn to cook Special Sauce/);
  assert.equal(Cooking.learnRecipe(state, "special-sauce").learned, false,
    "no double-learning");

  assert.equal(Cooking.canCook(c, state, "special-sauce", null).ok, false,
    "needs a hearth");
  assert.match(Cooking.canCook(c, state, "special-sauce", null).message,
    /hearth/);

  const cooked = Cooking.cook(c, state, "special-sauce", "inn");
  assert.equal(cooked.ok, true);
  assert.equal(countInPack(c, "Special Sauce"), 1);
  assert.equal(countInPack(c, "Rabbit Meat"), 0, "meat consumed");
  assert.equal(countInPack(c, "Bell Pepper"), 0);
  const kit = c.inventory.items.find((i) => i.name === "Spice Kit")!;
  assert.equal(kit.charges, 9, "one spice charge spent");

  const missing = Cooking.canCook(c, state, "special-sauce", "inn");
  assert.equal(missing.ok, false);
  assert.ok(missing.missing.length >= 3);
  assert.match(missing.message, /Missing for Special Sauce/);
});

test("cooking: cheapest meat first; spice kit empties and is removed", () => {
  const c = character();
  const state = Cooking.freshState();
  give(c, "Venison");      // 0.8 gp -- should survive
  give(c, "Squirrel Meat"); // 0.15 gp -- should be cooked
  const kit = give(c, "Spice Kit");
  kit.charges = 1;
  const cooked = Cooking.cook(c, state, "campfire-roast", "home");
  assert.equal(cooked.ok, true);
  assert.equal(countInPack(c, "Squirrel Meat"), 0);
  assert.equal(countInPack(c, "Venison"), 1);
  assert.equal(countInPack(c, "Spice Kit"), 0, "empty kit removed");
  assert.equal(countInPack(c, "Campfire Roast"), 1);
});

test("eat dish: heal, buff, absorb, tick expiry; non-dish returns null", () => {
  const c = character();
  const state = Cooking.freshState();
  Cooking.learnRecipe(state, "special-sauce");
  const dish = give(c, "Special Sauce");
  const eaten = Cooking.eatDish(c, state, dish, 7);
  assert.ok(eaten != null);
  assert.equal(eaten!.healed, 7);
  assert.equal(c.health.current, 27);
  assert.equal(countInPack(c, "Special Sauce"), 0);
  assert.equal(Cooking.attackBonus(state), 1);
  assert.equal(Cooking.tempHp(state), 5);

  const absorbed = Cooking.absorbDamage(state, 3);
  assert.deepEqual(absorbed, { absorbed: 3, remaining: 0 });
  assert.equal(Cooking.tempHp(state), 2);
  const through = Cooking.absorbDamage(state, 10);
  assert.deepEqual(through, { absorbed: 2, remaining: 8 });

  assert.equal(Cooking.tickBuff(state, 29), null);
  assert.match(Cooking.tickBuff(state, 1)!, /fades/);
  assert.equal(Cooking.attackBonus(state), 0);
  assert.equal(state.buff, null);

  const rations = give(c, "Rations");
  assert.equal(Cooking.eatDish(c, state, rations), null,
    "plain food stays with generic eat paths");
  assert.equal(countInPack(c, "Rations"), 1, "not consumed");

  // Berry Honey Cake restores mana instead of a timed buff.
  Cooking.learnRecipe(state, "berry-honey-cake");
  const cake = give(c, "Berry Honey Cake");
  const cakeEaten = Cooking.eatDish(c, state, cake, 4)!;
  assert.equal(cakeEaten.manaRestored, 4);
  assert.equal(c.mana.current, 9);
});

test("recipe card teaches one unknown, consumed; all-known keeps card", () => {
  const c = character();
  const state = Cooking.freshState();
  give(c, "Weathered Recipe Card");
  const result = Cooking.useRecipeCard(c, state, 0);
  assert.equal(result.learned, true);
  assert.equal(state.knownRecipes.length, 2);
  assert.equal(countInPack(c, "Weathered Recipe Card"), 0);

  for (const recipe of Cooking.RECIPES) {
    Cooking.learnRecipe(state, recipe.id);
  }
  give(c, "Weathered Recipe Card");
  const kept = Cooking.useRecipeCard(c, state, 0);
  assert.equal(kept.learned, false);
  assert.equal(countInPack(c, "Weathered Recipe Card"), 1);
});

test("recipes: ~8+, special sauce shape, rows/journal/match", () => {
  assert.ok(Cooking.RECIPES.length >= 8);
  const sauce = Cooking.recipeById("special-sauce")!;
  assert.deepEqual(sauce.ingredients.map((i) => i.label),
    ["any meat", "Bell Pepper", "Onion", "Tomato",
      "spice (1 Spice Kit charge)"]);
  assert.equal(sauce.teacher, "Erika");
  for (const recipe of Cooking.RECIPES) {
    assert.ok(Items.byName(recipe.dish) != null, recipe.dish);
    assert.ok(Gear.isDish(Items.byName(recipe.dish)!), recipe.dish);
    assert.ok(Items.byName(recipe.dish)!.value < 3,
      recipe.dish + " cheaper than a lesser potion");
  }
  assert.equal(Cooking.matchRecipe("cook special sauce")?.id,
    "special-sauce");
  assert.equal(Cooking.matchRecipe("omelette")?.id, "mushroom-omelette");
  assert.equal(Cooking.matchRecipe("banana"), null);

  const c = character();
  const state = Cooking.freshState();
  const rows = Cooking.recipeRows(c, state, "inn");
  assert.equal(rows.length, 1, "known recipes only listed");
  assert.equal(rows[0].command, "cook campfire roast");
  assert.equal(rows[0].canCookNow, false);
  assert.match(Cooking.journalLines(state).join("\n"),
    /Campfire Roast[\s\S]*more recipes out there/);
});

test("cooking state save compat: round-trip, garbage defaults, clamps", () => {
  const state = Cooking.freshState();
  Cooking.learnRecipe(state, "hunters-stew");
  state.buff = { recipeId: "hunters-stew", dish: "Hunter's Stew",
    tempHp: 3, attackBonus: 0, acBonus: 0, stepsLeft: 12 };
  const loaded = Cooking.deserialize(
    JSON.parse(JSON.stringify(Cooking.serialize(state))));
  assert.deepEqual(loaded.knownRecipes,
    ["campfire-roast", "hunters-stew"]);
  assert.equal(loaded.buff?.tempHp, 3);
  assert.equal(loaded.buff?.stepsLeft, 12);

  // Old save / no field / garbage: fresh state, never a crash.
  for (const raw of [null, undefined, 42, "nope", {}, []]) {
    const fresh = Cooking.deserialize(raw);
    assert.deepEqual(fresh.knownRecipes, ["campfire-roast"]);
    assert.equal(fresh.buff, null);
  }
  const pruned = Cooking.deserialize({
    version: 1,
    known_recipes: ["special-sauce", "not-a-recipe", 7],
    dish_buff: { recipeId: "special-sauce", tempHp: 9999,
      attackBonus: 99, acBonus: -3, stepsLeft: 5 },
  });
  assert.deepEqual(pruned.knownRecipes,
    ["campfire-roast", "special-sauce"]);
  assert.equal(pruned.buff?.tempHp, 50, "clamped");
  assert.equal(pruned.buff?.attackBonus, 5, "clamped");
  assert.equal(pruned.buff?.acBonus, 0, "clamped");
});

test("woods serialize round-trip; garbage returns null", () => {
  const state = Woods.generate({ seed: 42 });
  Woods.move(state, Direction.NORTH);
  const loaded = Woods.deserialize(
    JSON.parse(JSON.stringify(Woods.serialize(state))));
  assert.ok(loaded != null);
  assert.equal(loaded!.seed, 42);
  assert.equal(loaded!.playerTileId, state.playerTileId);
  assert.equal(loaded!.puzzle.kind, state.puzzle.kind);
  assert.equal(loaded!.tiles.filter((t) => t.discovered).length,
    state.tiles.filter((t) => t.discovered).length);
  assert.equal(Woods.deserialize(null), null);
  assert.equal(Woods.deserialize({ width: 7 }), null);
  assert.equal(Woods.deserialize("woods"), null);
});
