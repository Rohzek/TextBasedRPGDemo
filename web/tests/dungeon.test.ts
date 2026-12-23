import assert from "node:assert";
import { test } from "node:test";

import { CommandParser } from "../src/game/dungeon/CommandParser.js";
import { Direction } from "../src/game/dungeon/Direction.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Room } from "../src/game/dungeon/Room.js";

/**
 * Dungeon generation properties + command parsing, ported from the
 * Java property tests. Generation is pure and seeded (JavaRandom
 * mirrors java.util.Random, draw order included), so these run
 * without any IO.
 */

test("generation: 1000 seeds are connected, winding, with dead ends", () => {
  for (let seed = 0; seed < 1000; seed++) {
    const dungeon = Dungeon.generate(seed, 1);

    // Start and boss exist and are the rooms they claim to be.
    assert.strictEqual(dungeon.start().kind, Room.Kind.START, `seed ${seed} start kind`);
    assert.strictEqual(dungeon.bossRoom().kind, Room.Kind.BOSS, `seed ${seed} boss kind`);
    assert.ok(dungeon.bossRoom().hasLiveEnemy(), `seed ${seed} boss has a live enemy`);

    // Connected: BFS shortest path runs start -> boss.
    const path = dungeon.shortestPath();
    assert.ok(path.length > 0, `seed ${seed} start reaches boss`);
    assert.strictEqual(path[0], dungeon.startId, `seed ${seed} path starts at start`);
    assert.strictEqual(path[path.length - 1], dungeon.bossId, `seed ${seed} path ends at boss`);

    // Winding: at least 7 + floor steps and >= 2 direction changes,
    // checked on the shortest path so a loop can't shortcut it.
    assert.ok(path.length - 1 >= 7 + dungeon.floor, `seed ${seed} path length ${path.length - 1}`);
    assert.ok(
      dungeon.pathDirectionChanges(path) >= 2,
      `seed ${seed} direction changes ${dungeon.pathDirectionChanges(path)}`,
    );
    assert.ok(dungeon.meetsPathMinimums(), `seed ${seed} meets path minimums`);

    // Dead ends to explore exist.
    assert.ok(dungeon.deadEndCount() > 0, `seed ${seed} has dead ends`);

    // Exits are symmetric and stay on the grid.
    for (const room of dungeon.rooms) {
      assert.ok(room.x >= 0 && room.x < dungeon.width, `seed ${seed} room x in grid`);
      assert.ok(room.y >= 0 && room.y < dungeon.height, `seed ${seed} room y in grid`);
      for (const direction of Direction.values()) {
        if (!room.exits.has(direction)) {
          continue;
        }
        const next = dungeon.neighbor(room, direction);
        assert.ok(next != null, `seed ${seed} exit leads somewhere`);
        assert.ok(
          (next as Room).exits.has(direction.opposite()),
          `seed ${seed} exit is symmetric`,
        );
      }
    }

    // Every room got its seeded descriptions.
    for (const room of dungeon.rooms) {
      assert.ok(room.description.length > 0, `seed ${seed} room description`);
      assert.ok(room.lookDescription.length > 0, `seed ${seed} room look description`);
    }
  }
});

test("generation: deeper floors keep the same guarantees", () => {
  for (const floor of [2, 3, 5]) {
    for (let seed = 0; seed < 100; seed++) {
      const dungeon = Dungeon.generate(seed * 7919 + floor, floor);
      assert.strictEqual(dungeon.floor, floor);
      const path = dungeon.shortestPath();
      assert.ok(path.length > 0, `floor ${floor} seed ${seed} connected`);
      assert.ok(path.length - 1 >= 7 + floor, `floor ${floor} seed ${seed} path length`);
      assert.ok(
        dungeon.pathDirectionChanges(path) >= 2,
        `floor ${floor} seed ${seed} winding`,
      );
      assert.ok(dungeon.deadEndCount() > 0, `floor ${floor} seed ${seed} dead ends`);
    }
  }
});

test("generation: same seed is deterministic (deep-equal)", () => {
  for (const [seed, floor] of [
    [0, 1],
    [42, 1],
    [123456789, 2],
    [-7, 3],
    [20261222, 1],
  ] as const) {
    const first = Dungeon.generate(seed, floor);
    const second = Dungeon.generate(seed, floor);
    assert.deepStrictEqual(second, first, `seed ${seed} floor ${floor} regenerates identically`);
  }
});

test("generation: different seeds give different floors", () => {
  const a = Dungeon.generate(1, 1);
  const b = Dungeon.generate(2, 1);
  assert.notDeepStrictEqual(b, a);
});

test("parser: bare directions and walk synonyms", () => {
  for (const input of ["north", "n", "south", "s", "east", "e", "west", "w"]) {
    const command = CommandParser.parse(input);
    assert.strictEqual(command.type, CommandParser.Type.WALK, input);
    assert.strictEqual(command.argument, input, input);
  }
  for (const input of ["walk north", "go north", "move north", "head north"]) {
    const command = CommandParser.parse(input);
    assert.strictEqual(command.type, CommandParser.Type.WALK, input);
    assert.strictEqual(command.argument, "north", input);
  }
  // Case and surrounding space don't matter.
  assert.strictEqual(CommandParser.parse("  NORTH ").type, CommandParser.Type.WALK);
});

test("parser: back and leave shortcuts", () => {
  for (const input of ["back", "return", "go back", "walk back", "move back", "head back"]) {
    assert.strictEqual(CommandParser.parse(input).type, CommandParser.Type.BACK, input);
  }
  assert.strictEqual(CommandParser.parse("leave").type, CommandParser.Type.LEAVE);
  assert.strictEqual(CommandParser.parse("descend").type, CommandParser.Type.DESCEND);
  assert.strictEqual(CommandParser.parse("down").type, CommandParser.Type.DESCEND);
  assert.strictEqual(CommandParser.parse("deeper").type, CommandParser.Type.DESCEND);
});

test("parser: verb synonyms", () => {
  const cases: Array<[string, CommandParser.Type]> = [
    ["look", CommandParser.Type.LOOK],
    ["l", CommandParser.Type.LOOK],
    ["examine chest", CommandParser.Type.LOOK],
    ["x chest", CommandParser.Type.LOOK],
    ["search", CommandParser.Type.SEARCH],
    ["take dagger", CommandParser.Type.TAKE],
    ["get dagger", CommandParser.Type.TAKE],
    ["grab dagger", CommandParser.Type.TAKE],
    ["loot", CommandParser.Type.TAKE],
    ["talk", CommandParser.Type.TALK],
    ["speak to pilgrim", CommandParser.Type.TALK],
    ["chat", CommandParser.Type.TALK],
    ["fight", CommandParser.Type.FIGHT],
    ["attack", CommandParser.Type.FIGHT],
    ["kill", CommandParser.Type.FIGHT],
    ["inventory", CommandParser.Type.INVENTORY],
    ["inv", CommandParser.Type.INVENTORY],
    ["i", CommandParser.Type.INVENTORY],
    ["pack", CommandParser.Type.INVENTORY],
    ["character", CommandParser.Type.CHARACTER],
    ["stats", CommandParser.Type.CHARACTER],
    ["status", CommandParser.Type.CHARACTER],
    ["sheet", CommandParser.Type.CHARACTER],
    ["equip dagger", CommandParser.Type.EQUIP],
    ["wear helmet", CommandParser.Type.EQUIP],
    ["wield dagger", CommandParser.Type.EQUIP],
    ["unequip dagger", CommandParser.Type.UNEQUIP],
    ["remove helmet", CommandParser.Type.UNEQUIP],
    ["help", CommandParser.Type.HELP],
    ["?", CommandParser.Type.HELP],
    ["commands", CommandParser.Type.HELP],
    ["save", CommandParser.Type.SAVE],
    ["quit", CommandParser.Type.QUIT],
    ["exit", CommandParser.Type.QUIT],
    ["heal", CommandParser.Type.HEAL],
    ["give potion", CommandParser.Type.GIVE],
    ["cast cure wounds", CommandParser.Type.CAST],
    ["steal", CommandParser.Type.STEAL],
    ["pickpocket", CommandParser.Type.STEAL],
    ["settings", CommandParser.Type.SETTINGS],
    ["options", CommandParser.Type.SETTINGS],
    ["recover", CommandParser.Type.RECOVER],
    ["arcane recovery", CommandParser.Type.RECOVER],
    ["lay on hands", CommandParser.Type.LAY_ON_HANDS],
    ["lay on hands 5", CommandParser.Type.LAY_ON_HANDS],
  ];
  for (const [input, type] of cases) {
    assert.strictEqual(CommandParser.parse(input).type, type, input);
  }
});

test("parser: arguments and use-target splitting", () => {
  assert.strictEqual(CommandParser.parse("pick up the dagger").argument, "the dagger");
  assert.strictEqual(CommandParser.parse("talk to pilgrim").argument, "talk to pilgrim");
  assert.strictEqual(CommandParser.parse("ask pilgrim about home").type, CommandParser.Type.TALK);
  assert.strictEqual(CommandParser.parse("ask pilgrim about home").argument, "ask pilgrim about home");
  assert.strictEqual(CommandParser.parse("steal from pilgrim").argument, "pilgrim");
  assert.strictEqual(CommandParser.parse("lay on hands 5").argument, "5");

  const useOn = CommandParser.parse("use longsword on cracked wall");
  assert.strictEqual(useOn.type, CommandParser.Type.USE);
  assert.strictEqual(useOn.argument, "longsword");
  assert.strictEqual(useOn.target, "cracked wall");

  const hitWith = CommandParser.parse("hit cracked wall with longsword");
  assert.strictEqual(hitWith.type, CommandParser.Type.USE);
  assert.strictEqual(hitWith.argument, "longsword");
  assert.strictEqual(hitWith.target, "cracked wall");

  const open = CommandParser.parse("open chest");
  assert.strictEqual(open.type, CommandParser.Type.USE);
  assert.strictEqual(open.argument, "");
  assert.strictEqual(open.target, "chest");

  const openBare = CommandParser.parse("open");
  assert.strictEqual(openBare.target, "chest");

  const drink = CommandParser.parse("drink potion");
  assert.strictEqual(drink.type, CommandParser.Type.USE);
  assert.strictEqual(drink.argument, "potion");
  assert.strictEqual(drink.target, null);
});

test("parser: empty and unknown input never crash", () => {
  assert.strictEqual(CommandParser.parse("").type, CommandParser.Type.EMPTY);
  assert.strictEqual(CommandParser.parse("   ").type, CommandParser.Type.EMPTY);
  assert.strictEqual(CommandParser.parse(null).type, CommandParser.Type.EMPTY);
  const unknown = CommandParser.parse("xyzzy plugh");
  assert.strictEqual(unknown.type, CommandParser.Type.UNKNOWN);
  assert.strictEqual(unknown.argument, "xyzzy plugh");
});

test("direction: parse, opposite, values order", () => {
  assert.strictEqual(Direction.parse("north"), Direction.NORTH);
  assert.strictEqual(Direction.parse(" N "), Direction.NORTH);
  assert.strictEqual(Direction.parse("up"), null);
  assert.strictEqual(Direction.parse(null), null);
  assert.strictEqual(Direction.NORTH.opposite(), Direction.SOUTH);
  assert.strictEqual(Direction.EAST.opposite(), Direction.WEST);
  assert.deepStrictEqual(
    Direction.values().map((d) => d.label),
    ["north", "south", "east", "west"],
  );
});
