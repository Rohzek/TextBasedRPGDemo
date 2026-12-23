import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { Direction } from "../src/game/dungeon/Direction.js";
import { Gear } from "../src/game/items/Gear.js";
import type { Item } from "../src/game/items/Item.js";
import { Items } from "../src/game/items/Items.js";
import { Woods } from "../src/game/woods/Woods.js";
import { Rng } from "../src/util/Rng.js";

// Forest update: variable size, impassable terrain, fishing,
// stick scavenging, ruin/camp loot, look/examine.

function character(dexterity = 10): Character {
  Rng.seed(11);
  const c = new Character();
  c.ChooseGender("female");
  c.ChooseName("Testa");
  c.ChooseRace("Human");
  c.ChooseClass("Fighter");
  c.GenerateStats();
  c.setGod("Pelor");
  c.setAlignment("Lawful Good");
  c.grantStartingLoadout();
  c.stats.core.dexterity = dexterity;
  c.stats.core.wisdom = 10;
  return c;
}

function give(c: Character, name: string): Item {
  const item = Items.byName(name)!.copy();
  c.inventory.items.push(item);
  return item;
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

/** Flood fill over passable tiles from the entry. */
function reachableFromEntry(state: Woods.WoodsState): Set<number> {
  const seen = new Set<number>([state.entryTileId]);
  const queue = [state.tiles[state.entryTileId]];
  while (queue.length > 0) {
    const tile = queue.pop() as Woods.Tile;
    for (const dir of Direction.values()) {
      const next = Woods.tileAt(state, tile.x + dir.dx, tile.y + dir.dy);
      if (next != null && !next.impassable && !seen.has(next.id)) {
        seen.add(next.id);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** A pond tile forced deep and stocked, player standing on it. */
function fishingSpot(state: Woods.WoodsState): Woods.Tile {
  const tile = teleport(state, state.entryTileId);
  tile.kind = "pond";
  tile.waterDepth = 2;
  tile.fishStock = 3;
  tile.impassable = false;
  tile.blocker = null;
  return tile;
}

// ------------------------------------------------------------------
// Generation: size, connectivity, placement
// ------------------------------------------------------------------

test("forest size sweep: 4..11 both dims, connectivity, guarantees", () => {
  const widths = new Set<number>();
  const heights = new Set<number>();
  for (let seed = 1; seed <= 200; seed++) {
    const state = Woods.generate({ seed });
    widths.add(state.width);
    heights.add(state.height);
    assert.ok(state.width >= 4 && state.width <= 11, "width " + seed);
    assert.ok(state.height >= 4 && state.height <= 11, "height " + seed);
    assert.equal(state.tiles.length, state.width * state.height);

    const entry = state.tiles[state.entryTileId];
    assert.equal(entry.kind, "edge");
    assert.equal(entry.y, state.height - 1, "entry on south edge");
    assert.equal(entry.x, Math.floor(state.width / 2), "roughly centered");
    assert.equal(entry.impassable, false);
    for (const dir of Direction.values()) {
      const next = Woods.tileAt(state, entry.x + dir.dx, entry.y + dir.dy);
      if (next != null) {
        assert.equal(next.impassable, false,
          "entry neighbor passable, seed " + seed);
      }
    }

    const puzzleTiles = state.tiles.filter((t) => t.puzzle);
    assert.equal(puzzleTiles.length, 1, "exactly one puzzle chest");
    assert.equal(puzzleTiles[0].impassable, false, "puzzle passable");
    const reachable = reachableFromEntry(state);
    assert.ok(reachable.has(state.puzzle.tileId),
      "puzzle reachable, seed " + seed);
    const passable = state.tiles.filter((t) => !t.impassable).length;
    assert.ok(reachable.size >= Math.ceil(0.7 * passable),
      ">=70% of passable reachable, seed " + seed + ": "
      + reachable.size + "/" + passable);

    const weapons = state.tiles.filter((t) => t.lootItem != null);
    assert.equal(weapons.length, 1, "exactly one dropped weapon");
    assert.ok(state.kobold.tileId >= 0, "exactly one kobold");
    assert.notEqual(state.kobold.tileId, entry.id);
    assert.equal(state.tiles[state.kobold.tileId].impassable, false);
    if (state.prowlerTileId >= 0) {
      assert.equal(state.tiles[state.prowlerTileId].impassable, false);
    }
    // Placement pools never land on impassable tiles.
    for (const tile of state.tiles) {
      if (tile.forageItem != null || tile.lootCoins != null
        || tile.lootItem != null || tile.animalId != null) {
        assert.equal(tile.impassable, false,
          "contents on passable tile, seed " + seed);
      }
      if (tile.impassable) {
        assert.ok(tile.blocker != null && tile.blocker.length > 0,
          "blocker flavor present");
      }
      if (tile.waterDepth > 0) {
        assert.ok(tile.kind === "pond" || tile.kind === "stream");
        assert.equal(tile.fishStock, 3);
      }
    }
    assert.ok(state.tiles.some((t) => t.kind === "ruin" && !t.impassable),
      "at least one passable ruin, seed " + seed);
    assert.ok(state.tiles.some(
      (t) => t.kind === "old-camp" && !t.impassable),
      "at least one passable old camp, seed " + seed);
  }
  assert.equal(Math.min(...widths), 4);
  assert.equal(Math.max(...widths), 11);
  assert.equal(Math.min(...heights), 4);
  assert.equal(Math.max(...heights), 11);
  assert.ok(widths.size >= 6 && heights.size >= 6, "both dims vary");

  // Explicit sizes clamp to 4..11.
  const clamped = Woods.generate({ seed: 1, width: 1, height: 99 });
  assert.equal(clamped.width, 4);
  assert.equal(clamped.height, 11);
  const fixed = Woods.generate({ seed: 1, width: 7, height: 7 });
  assert.equal(fixed.tiles.length, 49);
});

test("forest contents scale with area, capped without overwrite", () => {
  const small = Woods.generate({ seed: 9, width: 4, height: 4 });
  const big = Woods.generate({ seed: 9, width: 11, height: 11 });
  const count = (s: Woods.WoodsState, pick: (t: Woods.Tile) => boolean) =>
    s.tiles.filter(pick).length;
  assert.ok(count(big, (t) => t.forageItem != null)
    > count(small, (t) => t.forageItem != null), "forage scales");
  assert.ok(count(big, (t) => t.animalId != null)
    > count(small, (t) => t.animalId != null), "animals scale");
  assert.ok(count(big, (t) => t.lootCoins != null)
    >= count(small, (t) => t.lootCoins != null), "coins scale");
  assert.ok(count(small, (t) => t.forageItem != null) >= 3,
    "even a tiny woods feeds you");
  assert.equal(count(small, (t) => t.lootItem != null), 1);
  assert.equal(count(big, (t) => t.lootItem != null), 1);
});

// ------------------------------------------------------------------
// Impassable terrain
// ------------------------------------------------------------------

test("impassable: exits, blocked move (no step/tick), map X, reveal", () => {
  const state = Woods.generate({ seed: 42 });
  const entry = Woods.currentTile(state);
  const north = Woods.tileAt(state, entry.x, entry.y - 1)!;
  north.impassable = true;
  north.blocker = "dense bramble";
  north.discovered = false;
  const kindBefore = north.kind;

  assert.ok(!Woods.exits(state).includes(Direction.NORTH));
  const blocked = Woods.blockedExits(state);
  assert.equal(blocked.length >= 1, true);
  assert.ok(blocked.some((b) => b.direction === Direction.NORTH
    && b.blocker === "dense bramble"));
  assert.match(Woods.describeTile(state), /Paths lead/);
  assert.match(Woods.describeTile(state), /Blocked north by dense bramble/);

  const stepsBefore = state.steps;
  const rngBefore = state.rngState;
  const result = Woods.move(state, Direction.NORTH);
  assert.equal(result.moved, false);
  assert.match(result.messages.join(" "), /dense bramble/);
  assert.equal(state.steps, stepsBefore, "no step spent");
  assert.equal(state.rngState, rngBefore, "no tick");
  assert.equal(state.playerTileId, entry.id);
  assert.equal(north.discovered, true, "bumped blocker is seen");

  const cell = Woods.mapState(state).cells
    .find((c) => c.x === north.x && c.y === north.y)!;
  assert.equal(cell.icon, "X");
  assert.equal(cell.kind, kindBefore, "kind stays as rolled");
  assert.deepEqual(cell.exits, []);
  assert.match(Woods.asciiMap(state), /X/);

  // Moving reveals blockers adjacent to the destination.
  const state2 = Woods.generate({ seed: 42 });
  const entry2 = Woods.currentTile(state2);
  const north2 = Woods.tileAt(state2, entry2.x, entry2.y - 1)!;
  north2.impassable = false;
  north2.blocker = null;
  const west2 = Woods.tileAt(state2, north2.x - 1, north2.y);
  assert.ok(west2 != null);
  west2!.impassable = true;
  west2!.blocker = "boulders";
  west2!.discovered = false;
  assert.equal(Woods.move(state2, Direction.NORTH).moved, true);
  assert.equal(west2!.discovered, true, "adjacent blocker revealed");
  assert.match(Woods.asciiMap(state2), /X/);
});

// ------------------------------------------------------------------
// Fishing
// ------------------------------------------------------------------

test("fishing methods auto-best; DC boundaries with pinned Dex", () => {
  const state = Woods.generate({ seed: 42 });
  const tile = fishingSpot(state);
  const c = character(10); // Dex +0

  // By hand, DC 16.
  assert.deepEqual(
    (({ name, dc, itemName }) => ({ name, dc, itemName }))(
      Woods.fishingMethod(c)),
    { name: "by hand", dc: 16, itemName: null });
  assert.ok(Woods.actions(state, c).includes("fish"));
  assert.match(Woods.describeTile(state, tile, c), /deep.*DC 16/);
  let steps = state.steps;
  assert.equal(Woods.fish(state, c, 15).ok, false, "15 < DC 16");
  assert.equal(state.steps, steps + 1, "attempt ticks the clock");
  assert.equal(tile.fishStock, 3, "failure does not deplete");
  const caught = Woods.fish(state, c, 16);
  assert.equal(caught.ok, true, "16 meets DC 16");
  assert.equal(countInPack(c, "Fresh Fish"), 1);
  assert.equal(tile.fishStock, 2, "catch depletes stock");

  // Improvised rod, DC 13.
  give(c, "Improvised Fishing Rod");
  assert.equal(Woods.fishingMethod(c).dc, 13);
  assert.match(Woods.describeTile(state, tile, c),
    /Improvised Fishing Rod, DC 13/);
  tile.fishStock = 3;
  assert.equal(Woods.fish(state, c, 12).ok, false);
  assert.equal(Woods.fish(state, c, 13).ok, true);

  // Fishing Tackle wins over the rod, DC 10.
  give(c, "Fishing Tackle");
  assert.equal(Woods.fishingMethod(c).name, "Fishing Tackle");
  assert.equal(Woods.fishingMethod(c).dc, 10);
  tile.fishStock = 3;
  assert.equal(Woods.fish(state, c, 9).ok, false);
  assert.equal(Woods.fish(state, c, 10).ok, true);
  steps = state.steps;
  assert.ok(steps > 0);

  // Dex modifier counts (and only Dex): Dex 14 = +2, by hand.
  const state2 = Woods.generate({ seed: 42 });
  fishingSpot(state2);
  const nimble = character(14);
  assert.equal(Woods.fish(state2, nimble, 13).ok, false, "13+2 < 16");
  assert.equal(Woods.fish(state2, nimble, 14).ok, true, "14+2 = 16");
});

test("fishing nat 20 better catch; nat 1 snaps only the improvised rod", () => {
  const state = Woods.generate({ seed: 7 });
  const tile = fishingSpot(state);
  const c = character(10);
  const great = Woods.fish(state, c, 20);
  assert.equal(great.ok, true);
  assert.match(great.message, /Natural 20/);
  assert.ok(great.items.length === 2
    || (great.items.length === 1 && great.coins != null),
    "two fish, or a fish and a coin pouch");
  assert.equal(countInPack(c, "Fresh Fish"), great.items.length);
  assert.equal(tile.fishStock, 2, "one catch from the stock");

  const state2 = Woods.generate({ seed: 7 });
  fishingSpot(state2);
  const rodder = character(10);
  give(rodder, "Improvised Fishing Rod");
  const snapped = Woods.fish(state2, rodder, 1);
  assert.equal(snapped.ok, false);
  assert.match(snapped.message, /snaps/);
  assert.equal(countInPack(rodder, "Improvised Fishing Rod"), 0);

  // With tackle in the pack the rod is not the method, so no snap.
  const state3 = Woods.generate({ seed: 7 });
  fishingSpot(state3);
  const tackler = character(10);
  give(tackler, "Improvised Fishing Rod");
  give(tackler, "Fishing Tackle");
  assert.equal(Woods.fish(state3, tackler, 1).ok, false);
  assert.equal(countInPack(tackler, "Improvised Fishing Rod"), 1);
  assert.equal(countInPack(tackler, "Fishing Tackle"), 1);
});

test("fishing refusals (dry/shallow/fished out) never tick; depletion", () => {
  const state = Woods.generate({ seed: 42 });
  const tile = fishingSpot(state);
  const c = character(10);

  tile.kind = "clearing";
  tile.waterDepth = 0;
  tile.fishStock = 0;
  let steps = state.steps;
  const dry = Woods.fish(state, c, 20);
  assert.equal(dry.ok, false);
  assert.match(dry.message, /no water/i);
  assert.equal(state.steps, steps, "dry refusal does not tick");
  assert.ok(!Woods.actions(state, c).includes("fish"));

  tile.kind = "pond";
  tile.waterDepth = 0;
  assert.match(Woods.describeTile(state, tile, c), /too shallow to fish/);
  const shallow = Woods.fish(state, c, 20);
  assert.equal(shallow.ok, false);
  assert.match(shallow.message, /too shallow/i);
  assert.equal(state.steps, steps, "shallow refusal does not tick");
  assert.ok(!Woods.actions(state, c).includes("fish"),
    "no fish button in the shallows");

  tile.waterDepth = 1;
  tile.fishStock = 1;
  give(c, "Fishing Tackle");
  const last = Woods.fish(state, c, 10);
  assert.equal(last.ok, true);
  assert.equal(tile.fishStock, 0);
  assert.match(last.message, /fished out/);
  steps = state.steps;
  const empty = Woods.fish(state, c, 20);
  assert.equal(empty.ok, false);
  assert.match(empty.message, /fished out/i);
  assert.equal(state.steps, steps, "fished-out refusal does not tick");
  assert.ok(!Woods.actions(state, c).includes("fish"));
  assert.match(Woods.describeTile(state, tile, c), /fished out/);
});

// ------------------------------------------------------------------
// Stick scavenging + ruin/camp loot
// ------------------------------------------------------------------

test("stick scavenging: grove search, once per visit, not if rod owned", () => {
  const state = Woods.generate({ seed: 42 });
  const c = character();
  const grove = state.tiles.find((t) => !t.impassable
    && t.id !== state.entryTileId)!;
  grove.kind = "grove";
  teleport(state, grove.id);
  const found = Woods.search(state, c, 0);
  assert.equal(found.ok, true);
  assert.ok(found.items.some((i) => i.name === "Improvised Fishing Rod"));
  assert.equal(countInPack(c, "Improvised Fishing Rod"), 1);
  assert.equal(state.stickFound, true);

  // A second grove this visit yields no second good stick.
  const grove2 = state.tiles.find((t) => !t.impassable && !t.searched
    && t.id !== grove.id)!;
  grove2.kind = "thicket";
  teleport(state, grove2.id);
  const again = Woods.search(state, c, 0);
  assert.ok(!again.items.some((i) => i.name === "Improvised Fishing Rod"));
  assert.equal(countInPack(c, "Improvised Fishing Rod"), 1);

  // Already carrying a rod: the stick stays for later.
  const state2 = Woods.generate({ seed: 42 });
  const owner = character();
  give(owner, "Improvised Fishing Rod");
  const hollow = state2.tiles.find((t) => !t.impassable
    && t.id !== state2.entryTileId)!;
  hollow.kind = "hollow";
  teleport(state2, hollow.id);
  const skipped = Woods.search(state2, owner, 0);
  assert.ok(!skipped.items.some((i) => i.name === "Improvised Fishing Rod"));
  assert.equal(state2.stickFound, false);

  // Chance boundary: 34 finds, 35 does not.
  for (const [roll, finds] of [[34, true], [35, false]] as const) {
    const s = Woods.generate({ seed: 42 });
    const seeker = character();
    const tile = s.tiles.find((t) => !t.impassable
      && t.id !== s.entryTileId)!;
    tile.kind = "grove";
    teleport(s, tile.id);
    const result = Woods.search(s, seeker, roll);
    assert.equal(
      result.items.some((i) => i.name === "Improvised Fishing Rod"),
      finds, "stick roll " + roll);
  }
});

test("ruin/camp search loot: something once, then picked over", () => {
  for (const kind of ["ruin", "old-camp"] as const) {
    const state = Woods.generate({ seed: 42 });
    const c = character();
    const tile = state.tiles.find((t) => t.kind === kind
      && !t.impassable)!;
    teleport(state, tile.id);
    const purseBefore = c.inventory.coins().totalCopper();
    const packBefore = c.inventory.items.length;
    const loot = Woods.search(state, c);
    assert.equal(loot.ok, true);
    assert.ok(loot.items.length >= 1 || loot.coins != null,
      kind + " search finds something");
    for (const item of loot.items) {
      assert.ok(Items.byName(item.name) != null, item.name + " in catalog");
      assert.ok(c.inventory.items.includes(item), "loot in pack");
    }
    if (loot.coins != null) {
      assert.equal(c.inventory.coins().totalCopper(),
        purseBefore + loot.coins.totalCopper());
    }
    assert.equal(c.inventory.items.length, packBefore + loot.items.length);
    const again = Woods.search(state, c);
    assert.equal(again.ok, false, "loot is once per tile");
    assert.equal(again.items.length, 0);
    assert.match(Woods.describeTile(state), /picked over/);
  }
});

test("ruin/camp loot table: variety, rare weapons, partial charges", () => {
  const names = new Set<string>();
  let weapons = 0;
  let searches = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const state = Woods.generate({ seed });
    for (const kind of ["ruin", "old-camp"] as const) {
      const tile = state.tiles.find((t) => t.kind === kind
        && !t.impassable && !t.searched);
      if (tile == null) {
        continue;
      }
      teleport(state, tile.id);
      const loot = Woods.search(state, character());
      searches++;
      for (const item of loot.items) {
        names.add(item.name);
        if (["Shortsword", "Handaxe", "Rapier", "Longsword"]
          .includes(item.name)) {
          weapons++;
        }
        if (item.name === "Spice Kit") {
          assert.ok(item.charges != null && item.charges >= 1
            && item.charges <= 10, "spice kit partial charges");
        }
      }
    }
  }
  assert.ok(searches >= 200);
  for (const expected of ["Rations", "Candle", "Torch", "Hempen Rope"]) {
    assert.ok(names.has(expected), "loot includes " + expected
      + " (saw: " + [...names].join(", ") + ")");
  }
  assert.ok([...names].some((n) => ["Lesser Potion of Healing", "Bedroll",
    "Leather Boots", "Fishing Tackle", "Improvised Fishing Rod"]
    .includes(n)), "uncommon loot appears");
  assert.ok(weapons / searches < 0.08,
    "rare weapons stay rare: " + weapons + "/" + searches);
});

// ------------------------------------------------------------------
// Look / examine
// ------------------------------------------------------------------

test("look and examine: ruin, camp, stones, water, ring, hollow, sign", () => {
  const state = Woods.generate({ seed: 42 });
  const c = character();
  assert.ok(Woods.actions(state, c).includes("look around"));

  const ruin = state.tiles.find((t) => t.kind === "ruin"
    && !t.impassable)!;
  teleport(state, ruin.id);
  const look = Woods.look(state, c);
  assert.match(look, new RegExp(ruin.name));
  assert.match(look, /Paths lead|No open paths/);
  assert.match(look, /Worth a closer look:.*ruin/);
  assert.ok(Woods.examinables(state, c)
    .some((t) => t.name() === "ruin"));
  assert.match(Woods.examine(state, "chimney", c)!, /chimney/);
  assert.match(Woods.examine(state, "examine the ruin", c)!, /hearth/);
  assert.match(Woods.examine(state, "doorstep", c)!, /doorstep/);
  assert.match(Woods.examine(state, "ruin", c)!, /untouched/);
  Woods.search(state, c);
  assert.match(Woods.examine(state, "ruin", c)!, /picked over/);
  assert.match(Woods.look(state, c), /picked over/);

  const camp = state.tiles.find((t) => t.kind === "old-camp"
    && !t.impassable)!;
  teleport(state, camp.id);
  assert.match(Woods.examine(state, "campfire", c)!, /fire ring/);
  assert.match(Woods.examine(state, "cup", c)!, /cup/);
  assert.match(Woods.examine(state, "tent", c)!, /tent/);
  assert.match(Woods.examine(state, "old camp", c)!, /untouched/);

  teleport(state, state.puzzle.tileId);
  assert.ok(Woods.examinables(state, c)
    .some((t) => t.name() === "standing stones"));
  assert.match(Woods.examine(state, "chest", c)!,
    /chest|lever|statue|Carved/i);
  assert.match(Woods.look(state, c), /stone chest/);

  const pond = fishingSpot(state);
  assert.match(Woods.examine(state, "water", c)!, /deep/);
  assert.match(Woods.examine(state, "pond", c)!, /DC 16/);
  pond.waterDepth = 0;
  pond.fishStock = 0;
  assert.match(Woods.examine(state, "water", c)!, /too shallow/);

  const ring = teleport(state, state.entryTileId);
  ring.kind = "mushroom-ring";
  ring.waterDepth = 0;
  assert.match(Woods.examine(state, "ring", c)!, /mushroom/i);
  ring.kind = "hollow";
  assert.match(Woods.examine(state, "hollow tree", c)!, /hollow/);

  ring.kind = "clearing";
  ring.forageItem = "Wild Berries";
  ring.forageTaken = false;
  ring.animalId = "rabbit";
  ring.lootItem = "Dagger";
  ring.lootItemTaken = false;
  assert.match(Woods.examine(state, "wild berries", c)!, /forage/);
  assert.match(Woods.examine(state, "rabbit", c)!, /sign|droppings/);
  assert.match(Woods.examine(state, "dagger", c)!, /take dagger/);
  assert.equal(Woods.examine(state, "banana", c), null);
});

// ------------------------------------------------------------------
// Catalog + serialization
// ------------------------------------------------------------------

test("catalog: improvised rod worthless, unstocked; tackle detail", () => {
  const rod = Items.byName("Improvised Fishing Rod")!;
  assert.equal(rod.value, 0);
  assert.equal(rod.weight, 1);
  const def = Gear.def("Improvised Fishing Rod")!;
  assert.equal(def.kind, "fishing");
  assert.equal(def.tier, 1);
  assert.equal(def.detail,
    "fish deep-enough water (DC 13); may snap; worthless to sell");
  assert.ok(!Gear.vendorGear(4)
    .some((d) => d.name === "Improvised Fishing Rod"),
    "Rose never stocks the improvised rod");
  assert.ok(!Gear.lootGear(3)
    .some((d) => d.name === "Improvised Fishing Rod"),
    "never dungeon loot");
  assert.match(Gear.def("Fishing Tackle")!.detail, /woods/);
  assert.match(Gear.def("Fishing Tackle")!.detail, /fountain/);
});

test("woods serialize: new fields round-trip; old blobs default", () => {
  const state = Woods.generate({ seed: 42 });
  state.stickFound = true;
  const blob = JSON.parse(JSON.stringify(Woods.serialize(state)));
  const loaded = Woods.deserialize(blob)!;
  assert.ok(loaded != null);
  assert.equal(loaded.stickFound, true);
  assert.equal(loaded.tiles.filter((t) => t.impassable).length,
    state.tiles.filter((t) => t.impassable).length);
  assert.deepEqual(loaded.tiles.map((t) => t.waterDepth),
    state.tiles.map((t) => t.waterDepth));
  assert.deepEqual(loaded.tiles.map((t) => t.fishStock),
    state.tiles.map((t) => t.fishStock));
  assert.deepEqual(loaded.tiles.map((t) => t.blocker),
    state.tiles.map((t) => t.blocker));

  // An old blob without the new fields: passable, dry, no stick.
  const old = JSON.parse(JSON.stringify(Woods.serialize(state)));
  delete old.stick_found;
  for (const tile of old.tiles) {
    delete tile.impassable;
    delete tile.blocker;
    delete tile.water_depth;
    delete tile.fish_stock;
  }
  const migrated = Woods.deserialize(old)!;
  assert.ok(migrated != null);
  assert.equal(migrated.stickFound, false);
  assert.ok(migrated.tiles.every((t) => !t.impassable
    && t.blocker === null && t.waterDepth === 0 && t.fishStock === 0));
});
