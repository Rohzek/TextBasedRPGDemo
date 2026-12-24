import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { MapView } from "../src/game/MapView.js";
import { Quests } from "../src/game/quest/Quests.js";
import { Town } from "../src/game/town/Town.js";
import {
  foundingSeed, generateLayout, sanitizeLayout,
} from "../src/game/town/TownLayout.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { Rng } from "../src/util/Rng.js";

// Regression (Erika, Velior, 0.6.0): Wickhin's shop was added by
// migration but never showed on the map -- it landed in a cell
// she had never visited, the map shows visited tiles only, and
// the notice said "check the map". Migrated shops now reveal
// from any neighboring tile and carry real map icons.

test("Velior v9 layout gains Wickhin, visible from woods edge", () => {
  const layout = generateLayout(foundingSeed("Velior"), 0);
  const raw = JSON.parse(JSON.stringify({
    seed: layout.seed, move_count: 0, legacy: false,
    positions: layout.positions, flavor: layout.flavor,
  })) as Record<string, unknown>;
  delete (raw["positions"] as Record<string, unknown>)["retrain-shop"];
  const repaired = sanitizeLayout(raw);
  assert.ok(repaired != null);
  const shop = repaired.positions["retrain-shop"];
  assert.ok(shop != null, "retrain shop synthesized");
  const occupied = new Set(Object.entries(repaired.positions)
    .filter(([id]) => id !== "retrain-shop")
    .map(([, pos]) => pos.x + "," + pos.y));
  assert.equal(occupied.has(shop.x + "," + shop.y), false,
    "shop cell free, no overlap");
  TownMap.applyLayout(repaired);
  assert.equal(TownMap.allReachable(), true);
  assert.ok(TownMap.exits(TownMap.RETRAIN_SHOP).size >= 1,
    "shop reachable by walking");

  // Erika had visited the woods edge (and most of town) but
  // never the shop cell: the map must still show the shop.
  const visited = ["gate", "south-street", "square", "north-street",
    "alley", "market", "well", "flower-garden", "woods-edge",
    "bank", "inn", "shop", "spell-shop", "church", "mayor-hall",
    "house-plot", "blacksmith"];
  const map = MapView.town("Velior", visited, "bank");
  const cell = map.cells.find((c) => c.kind === "retrain-shop");
  assert.ok(cell != null, "Wickhin's shop on the map");
  assert.equal(cell.label, "Wickhin's Retraining Shop");
  assert.equal(cell.icon, "w");
  const forge = map.cells.find((c) => c.kind === "blacksmith");
  assert.ok(forge != null);
  assert.equal(forge.icon, "F");
});

test("fresh towns include Wickhin on a free reachable cell", () => {
  for (let seed = 0; seed < 40; seed++) {
    const layout = generateLayout(seed * 31337 + 7, 0);
    const shop = layout.positions["retrain-shop"];
    assert.ok(shop != null, "seed " + seed);
    const cells = Object.values(layout.positions)
      .map((pos) => pos.x + "," + pos.y);
    assert.ok(new Set(cells).size >= cells.length - 1,
      "only inn-room may share a cell, seed " + seed);
    TownMap.applyLayout(layout);
    assert.equal(TownMap.allReachable(), true, "seed " + seed);
  }
});

function quest(board: Quests.Board, kind: Quests.Kind,
    rewardCopper: number, goal = 1): Quests.Quest {
  const q = new Quests.Quest();
  q.board = board;
  q.kind = kind;
  q.rewardCopper = rewardCopper;
  q.goal = goal;
  return q;
}

test("quest XP scales by board and difficulty, displayed", () => {
  const civicErrand = quest("civic", "GIVE_COIN", 200);
  const woodsErrand = quest("woods", "BRING", 400, 2);
  const dungeonRetrieve = quest("dungeon", "RETRIEVE", 800);
  const bossQuest = quest("dungeon", "BOSS", 900);
  assert.ok(Quests.xpReward(civicErrand) < Quests.xpReward(woodsErrand));
  assert.ok(Quests.xpReward(woodsErrand)
    < Quests.xpReward(dungeonRetrieve));
  assert.ok(Quests.xpReward(dungeonRetrieve)
    < Quests.xpReward(bossQuest));
  assert.equal(Quests.xpReward(bossQuest), 150);
  assert.ok(Quests.xpReward(civicErrand) >= 15);
  // Bigger coin reward (later-game postings) pays more XP.
  assert.ok(Quests.xpReward(quest("dungeon", "RETRIEVE", 1200))
    > Quests.xpReward(dungeonRetrieve));
  // Shown on the posting.
  bossQuest.title = "Clear the Floor";
  bossQuest.giver = "Erika";
  assert.match(bossQuest.describe(), /\+ 150 XP/);
});

test("turn-in grants and displays quest XP", async () => {
  Rng.seed(11);
  const character = new Character();
  character.ChooseGender("female");
  character.ChooseName("Testa");
  character.ChooseRace("Human");
  character.ChooseClass("Fighter");
  character.GenerateStats();
  character.setGod("Pelor");
  character.setAlignment("Lawful Good");
  character.grantStartingLoadout();
  const town = new Town();
  town.name = "Xpwick";
  const q = quest("dungeon", "RETRIEVE", 800);
  q.id = "rose-ore#1";
  q.template = "rose-ore";
  q.giver = "Rose";
  q.title = "A Gleaming Find";
  q.target = "Gleaming Ore";
  q.progress = 1;
  q.acceptedBy = "Testa";
  town.activeQuests.push(q);
  const { Items } = await import("../src/game/items/Items.js");
  character.inventory.items.push(Items.byName("Gleaming Ore")!.copy());
  const before = character.experience;
  const message = await Quests.turnIn(town, character, q, false);
  assert.match(message, /and 85 XP\./);
  assert.equal(character.experience, before + 85);
});
