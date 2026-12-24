import { Coins } from "../character/Coins.js";
import { Enemy } from "../enemies/Enemy.js";
import { EnemyFactory } from "../enemies/EnemyFactory.js";
import { NpcSheet } from "../npc/NpcSheet.js";
import { JavaRandom } from "../../util/JavaRandom.js";
import { Descriptions } from "../Descriptions.js";
import { Direction } from "./Direction.js";
import { Room } from "./Room.js";

/**
 * A generated dungeon floor. Replaces the recovered 2018 generator,
 * whose MakePath stair-stepped south every step (running off the grid
 * or overshooting the boss) and linked rooms to themselves.
 *
 * Generation, all from one seed so a floor is reproducible:
 * 1. Start and boss rooms are placed far apart.
 * 2. A winding path between them is carved by randomized DFS with a
 *    minimum length and at least two direction changes -- guaranteed
 *    connected, never a straight line.
 * 3. Random branch walks grow dead ends off the path (better loot
 *    odds out there), and sometimes an extra connection makes a loop.
 * 4. Contents are assigned by weight with placement rules, and each
 *    room gets a seeded template description.
 * 5. BFS verifies start reaches boss before the floor is accepted.
 *
 * Seeded parity: Java's `new Random(seed)` is mirrored by JavaRandom
 * and every draw happens in exactly the Java order, including
 * short-circuit draws (e.g. the chest-mimic roll only happens for
 * chests, the gold roll only on floor 2+) and Collections.shuffle's
 * algorithm in the path DFS. The same JavaRandom instance is shared
 * across generation attempts, as in Java.
 */
export class Dungeon {
  width = 0;
  height = 0;
  floor = 0;
  seed = 0;
  rooms: Room[] = [];
  startId = 0;
  bossId = 0;
  /**
   * Bedroll rest already spent this RUN (not per floor:
   * descending keeps it spent, leaving/death ends the run and the
   * next run starts fresh). Persisted in the .run save.
   * The tent has its OWN once-per-run use (0.6.0): carrying
   * both means two dungeon rests, neither item consumed.
   */
  bedrollUsed = false;
  /** Tent rest already spent this run (separate from bedroll). */
  tentUsed = false;
  /**
   * Carried light (0.6.0): a lit torch (1-2 room-cycles) or
   * hooded lantern on one oil flask (3-5 cycles). `roomsLeft`
   * counts the room the player is standing in; entering another
   * room spends a cycle. Null = no carried light. Candles are
   * NOT carried light -- they stay placed in their room forever
   * (Room.placedLight). Persisted in the .run save.
   */
  carriedLight: Dungeon.CarriedLight | null = null;
  /**
   * The wounded adventurer, fully healed, who now follows as an
   * ally until they meet this run's boss (0.6.0). Null = none.
   * Persisted in the .run save; survives descending, retreat,
   * and the player's revive, with HP intact.
   */
  ally: Dungeon.Ally | null = null;

  /** For save/load reconstruction; generation fills the fields in. */
  constructor() {}

  room(id: number): Room | null {
    for (const room of this.rooms) {
      if (room.id === id) {
        return room;
      }
    }
    return null;
  }

  roomAt(x: number, y: number): Room | null {
    for (const room of this.rooms) {
      if (room.x === x && room.y === y) {
        return room;
      }
    }
    return null;
  }

  start(): Room {
    return this.room(this.startId) as Room;
  }

  bossRoom(): Room {
    return this.room(this.bossId) as Room;
  }

  /** The room through an exit, or null if there's no exit that way. */
  neighbor(from: Room, direction: Direction): Room | null {
    if (!from.exits.has(direction)) {
      return null;
    }
    return this.roomAt(from.x + direction.dx, from.y + direction.dy);
  }

  /** BFS shortest path of room ids from start to boss, or empty if none. */
  shortestPath(): number[] {
    const cameFrom = new Map<number, number>();
    const queue: number[] = [];
    queue.push(this.startId);
    cameFrom.set(this.startId, -1);
    while (queue.length > 0) {
      const current = queue.shift() as number;
      if (current === this.bossId) {
        break;
      }
      const room = this.room(current) as Room;
      // Java EnumSet iteration order is ordinal order.
      for (const direction of Direction.values()) {
        if (!room.exits.has(direction)) {
          continue;
        }
        const next = this.neighbor(room, direction);
        if (next != null && !cameFrom.has(next.id)) {
          cameFrom.set(next.id, current);
          queue.push(next.id);
        }
      }
    }
    const path: number[] = [];
    if (!cameFrom.has(this.bossId)) {
      return path;
    }
    for (let at = this.bossId; at !== -1; at = cameFrom.get(at) as number) {
      path.push(at);
    }
    path.reverse();
    return path;
  }

  /**
   * The guaranteed winding route, checked on the shortest path so a
   * loop connection can never shortcut it into a straight line:
   * at least 7 + floor steps and at least two direction changes.
   */
  meetsPathMinimums(): boolean {
    const path = this.shortestPath();
    if (path.length === 0 || path.length - 1 < 7 + this.floor) {
      return false;
    }
    return this.pathDirectionChanges(path) >= 2;
  }

  /** Direction changes along a room-id path. */
  pathDirectionChanges(path: number[]): number {
    let changes = 0;
    let previous: Direction | null = null;
    for (let i = 0; i + 1 < path.length; i++) {
      const from = this.room(path[i]) as Room;
      const to = this.room(path[i + 1]) as Room;
      let direction: Direction | null = null;
      for (const candidate of Direction.values()) {
        if (from.x + candidate.dx === to.x && from.y + candidate.dy === to.y) {
          direction = candidate;
        }
      }
      if (previous != null && direction !== previous) {
        changes++;
      }
      previous = direction;
    }
    return changes;
  }

  deadEndCount(): number {
    let count = 0;
    for (const room of this.rooms) {
      if (room.isDeadEnd()) {
        count++;
      }
    }
    return count;
  }

  // ------------------------------------------------------------------
  // Generation
  // ------------------------------------------------------------------

  static generate(seed: number | bigint, floor: number): Dungeon {
    const random = new JavaRandom(seed);
    for (let attempt = 0; attempt < 200; attempt++) {
      const dungeon = Dungeon.tryGenerate(seed, floor, random);
      if (dungeon != null && dungeon.meetsPathMinimums()) {
        return dungeon;
      }
    }
    // Practically unreachable; the property tests cover 1000+ seeds.
    throw new Error("Could not generate a solvable dungeon for seed " + seed);
  }

  private static tryGenerate(
    seed: number | bigint,
    floor: number,
    random: JavaRandom,
  ): Dungeon | null {
    const dungeon = new Dungeon();
    dungeon.seed = typeof seed === "bigint" ? Number(seed) : seed;
    dungeon.floor = floor;
    const size = 7 + Math.min(3, Math.trunc((floor - 1) / 2));
    dungeon.width = size;
    dungeon.height = size;

    const minSteps = 7 + floor;
    const maxSteps = minSteps + 6;

    // Place start and boss far apart.
    let start: number[] | null = null;
    let boss: number[] | null = null;
    for (let i = 0; i < 200 && boss == null; i++) {
      const candidateStart = [random.nextInt(size), random.nextInt(size)];
      const candidateBoss = [random.nextInt(size), random.nextInt(size)];
      const manhattan =
        Math.abs(candidateStart[0] - candidateBoss[0]) +
        Math.abs(candidateStart[1] - candidateBoss[1]);
      if (manhattan >= Math.max(6, minSteps - 3)) {
        start = candidateStart;
        boss = candidateBoss;
      }
    }
    if (boss == null || start == null) {
      return null;
    }

    const path = Dungeon.carvePath(size, start, boss, minSteps, maxSteps, random);
    if (path == null) {
      return null;
    }

    const byCell = new Map<string, Room>();
    let nextId = 0;
    for (const cell of path) {
      const room = new Room(nextId++, cell[0], cell[1]);
      dungeon.rooms.push(room);
      byCell.set(Dungeon.cellKey(cell[0], cell[1]), room);
    }
    for (let i = 0; i + 1 < path.length; i++) {
      Dungeon.connect(
        byCell.get(Dungeon.cellKey(path[i][0], path[i][1])) as Room,
        byCell.get(Dungeon.cellKey(path[i + 1][0], path[i + 1][1])) as Room,
      );
    }
    dungeon.startId = (byCell.get(Dungeon.cellKey(start[0], start[1])) as Room).id;
    dungeon.bossId = (byCell.get(Dungeon.cellKey(boss[0], boss[1])) as Room).id;

    // Grow dead-end branches off the main path.
    const targetRooms = path.length + 4 + floor + random.nextInt(4);
    let guard = 0;
    while (dungeon.rooms.length < targetRooms && guard++ < 300) {
      const from = dungeon.rooms[random.nextInt(dungeon.rooms.length)];
      const branchLength = 1 + random.nextInt(3);
      let current = from;
      for (let step = 0; step < branchLength && dungeon.rooms.length < targetRooms; step++) {
        const options: Direction[] = [];
        for (const direction of Direction.values()) {
          const nx = current.x + direction.dx;
          const ny = current.y + direction.dy;
          if (nx >= 0 && ny >= 0 && nx < size && ny < size && !byCell.has(Dungeon.cellKey(nx, ny))) {
            options.push(direction);
          }
        }
        if (options.length === 0) {
          break;
        }
        const direction = options[random.nextInt(options.length)];
        const next = new Room(nextId++, current.x + direction.dx, current.y + direction.dy);
        dungeon.rooms.push(next);
        byCell.set(Dungeon.cellKey(next.x, next.y), next);
        Dungeon.connect(current, next);
        current = next;
      }
    }

    // Sometimes add one loop connection between adjacent rooms, as
    // long as real dead ends survive.
    if (random.nextInt(100) < 35) {
      const candidates: Room[][] = [];
      for (const room of dungeon.rooms) {
        for (const direction of [Direction.EAST, Direction.SOUTH]) {
          const other = byCell.get(Dungeon.cellKey(room.x + direction.dx, room.y + direction.dy));
          if (other != null && !room.exits.has(direction)) {
            candidates.push([room, other]);
          }
        }
      }
      if (candidates.length > 0 && dungeon.deadEndCount() >= 3) {
        const pair = candidates[random.nextInt(candidates.length)];
        Dungeon.connect(pair[0], pair[1]);
      }
    }

    Dungeon.assignContents(dungeon, random);
    return dungeon;
  }

  private static cellKey(x: number, y: number): string {
    return x + "," + y;
  }

  private static connect(a: Room, b: Room): void {
    for (const direction of Direction.values()) {
      if (a.x + direction.dx === b.x && a.y + direction.dy === b.y) {
        a.exits.add(direction);
        b.exits.add(direction.opposite());
      }
    }
  }

  /**
   * Randomized DFS for a self-avoiding path from start to boss with
   * length in [minSteps, maxSteps] and at least two direction changes.
   * Neighbors are tried in an order biased toward the boss but shuffled,
   * so paths wind instead of beelining.
   */
  private static carvePath(
    size: number,
    start: number[],
    boss: number[],
    minSteps: number,
    maxSteps: number,
    random: JavaRandom,
  ): number[][] | null {
    const path: number[][] = [];
    const visited = new Set<string>();
    path.push(start);
    visited.add(Dungeon.cellKey(start[0], start[1]));
    const budget = [20000];
    return Dungeon.dfsPath(size, boss, minSteps, maxSteps, random, path, visited, budget)
      ? path
      : null;
  }

  private static dfsPath(
    size: number,
    boss: number[],
    minSteps: number,
    maxSteps: number,
    random: JavaRandom,
    path: number[][],
    visited: Set<string>,
    budget: number[],
  ): boolean {
    if (budget[0]-- <= 0) {
      return false;
    }
    const current = path[path.length - 1];
    const steps = path.length - 1;
    if (current[0] === boss[0] && current[1] === boss[1]) {
      return steps >= minSteps && Dungeon.directionChanges(path) >= 2;
    }
    if (steps >= maxSteps) {
      return false;
    }
    const manhattan = Math.abs(current[0] - boss[0]) + Math.abs(current[1] - boss[1]);
    if (manhattan > maxSteps - steps) {
      return false;
    }

    const directions: Direction[] = [...Direction.values()];
    // java.util.Collections.shuffle(list, random), exactly:
    // for (int i = size; i > 1; i--) swap(list, i - 1, random.nextInt(i));
    for (let i = directions.length; i > 1; i--) {
      const j = random.nextInt(i);
      const tmp = directions[i - 1];
      directions[i - 1] = directions[j];
      directions[j] = tmp;
    }
    // Bias toward the boss, but keep the shuffle's influence so the
    // path meanders: sort by distance plus a random jitter.
    // Jitter draws happen in shuffled order, as in Java.
    const score = new Map<Direction, number>();
    for (const direction of directions) {
      const nx = current[0] + direction.dx;
      const ny = current[1] + direction.dy;
      score.set(direction, Math.abs(nx - boss[0]) + Math.abs(ny - boss[1]) + random.nextInt(4));
    }
    // Java List.sort is stable; so is Array.prototype.sort (ES2019+),
    // so ties keep the shuffled order in both.
    directions.sort((a, b) => (score.get(a) as number) - (score.get(b) as number));

    for (const direction of directions) {
      const nx = current[0] + direction.dx;
      const ny = current[1] + direction.dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size || visited.has(Dungeon.cellKey(nx, ny))) {
        continue;
      }
      path.push([nx, ny]);
      visited.add(Dungeon.cellKey(nx, ny));
      if (Dungeon.dfsPath(size, boss, minSteps, maxSteps, random, path, visited, budget)) {
        return true;
      }
      path.pop();
      visited.delete(Dungeon.cellKey(nx, ny));
    }
    return false;
  }

  /** Direction changes along a carved path (also used by tests via shortestPath). */
  static directionChanges(path: number[][]): number {
    let changes = 0;
    for (let i = 2; i < path.length; i++) {
      const dx1 = path[i - 1][0] - path[i - 2][0];
      const dy1 = path[i - 1][1] - path[i - 2][1];
      const dx2 = path[i][0] - path[i - 1][0];
      const dy2 = path[i][1] - path[i - 1][1];
      if (dx1 !== dx2 || dy1 !== dy2) {
        changes++;
      }
    }
    return changes;
  }

  // ------------------------------------------------------------------
  // Contents
  // ------------------------------------------------------------------

  private static readonly FEATURES = [
    "cracked wall",
    "rubble pile",
    "statue",
    "fountain",
    "altar",
    "shelves",
    "bones",
    "chest",
  ];

  private static readonly NPCS: string[][] = [
    ["a shackled prisoner", "prisoner"],
    ["a wandering pilgrim", "pilgrim"],
    ["the ghost of an old adventurer", "ghost"],
    ["a rival adventurer, resting", "rival"],
    ["a wounded adventurer", "wounded"],
    ["a wounded adventurer", "wounded"],
    ["a dungeon merchant, pack open", "merchant"],
  ];

  private static readonly WOUNDED_NAMES = [
    "Bram",
    "Sella",
    "Tomas",
    "Ivy",
    "Corin",
    "Maren",
    "Joss",
    "Alba",
  ];

  private static assignContents(dungeon: Dungeon, random: JavaRandom): void {
    const start = dungeon.start();
    const bossRoom = dungeon.bossRoom();
    start.kind = Room.Kind.START;
    bossRoom.kind = Room.Kind.BOSS;
    Dungeon.placeEnemy(bossRoom, EnemyFactory.boss(dungeon.floor, random), true);

    const nextToStart = new Set<number>();
    for (const direction of Direction.values()) {
      if (!start.exits.has(direction)) {
        continue;
      }
      const neighbor = dungeon.neighbor(start, direction);
      if (neighbor != null) {
        nextToStart.add(neighbor.id);
      }
    }

    let npcCount = 0;
    for (const room of dungeon.rooms) {
      if (room.kind === Room.Kind.START || room.kind === Room.Kind.BOSS) {
        room.description = Dungeon.describe(room, dungeon.floor, random);
        room.lookDescription = Dungeon.describeLook(room, random);
        continue;
      }
      const gentle = nextToStart.has(room.id);
      const deadEnd = room.isDeadEnd();
      const kind = Dungeon.rollKind(random, gentle, deadEnd, npcCount);
      if (kind === Room.Kind.NPC) {
        npcCount++;
      }
      room.kind = kind;
      switch (kind) {
        case Room.Kind.COMBAT:
          Dungeon.placeEnemy(room, EnemyFactory.randomEnemy(dungeon.floor, random), false);
          break;
        case Room.Kind.LOOT:
          room.lootItems.push(Dungeon.rollLootItem(dungeon.floor, random, false));
          room.lootCoins = Dungeon.rollCurrency(dungeon.floor, random);
          break;
        case Room.Kind.HIDDEN:
          room.hiddenItems.push(Dungeon.rollLootItem(dungeon.floor, random, true));
          room.hiddenCoins = Dungeon.rollCurrency(dungeon.floor, random);
          break;
        case Room.Kind.FEATURE:
          room.feature = Dungeon.FEATURES[random.nextInt(Dungeon.FEATURES.length)];
          room.hiddenItems.push(Dungeon.rollLootItem(dungeon.floor, random, true));
          room.hiddenCoins = Dungeon.rollCurrency(dungeon.floor, random);
          if (room.feature === "chest" && random.nextInt(100) < 25) {
            room.mimic = true;
            Dungeon.placeEnemy(room, EnemyFactory.mimic(dungeon.floor, random), false);
          }
          // Locked chests (~35% of non-mimic chests), derived from
          // seed+room so generation consumes no extra RNG draws.
          if (room.feature === "chest" && !room.mimic) {
            const hash = (Math.imul(dungeon.seed | 0, 2654435761)
              ^ Math.imul(room.id + 1, 40503)) >>> 0;
            room.featureLocked = hash % 100 < 35;
          }
          break;
        case Room.Kind.NPC: {
          const npc = Dungeon.NPCS[random.nextInt(Dungeon.NPCS.length)];
          room.npcKind = npc[1];
          // Every dungeon NPC is a real character: seeded class
          // from the five, level scaled to floor, class-legal
          // gear, one weapon (NpcSheet). Registry adoption at
          // run start may swap in a returning NPC instead.
          const sheet = room.npcKind === "merchant"
            ? NpcSheet.generate(dungeon.floor, random, "Merchant")
            : NpcSheet.generate(dungeon.floor, random);
          room.applyNpcSheet(sheet);
          room.npcCoins = Dungeon.rollCurrency(dungeon.floor, random);
          if (room.npcKind === "merchant") {
            // Finite trade stock + a real till to buy pack goods.
            room.npcStock = [
              "Lesser Potion of Healing", "Lesser Potion of Healing",
              "Rations", "Torch",
              Dungeon.rollLootItem(dungeon.floor, random, false),
              Dungeon.rollLootItem(dungeon.floor, random, true),
              Dungeon.rollLootItem(dungeon.floor, random, false),
            ];
            room.npcCoins.addAll(Coins.canonical(2000 + dungeon.floor * 500));
          }
          room.npcHp = room.npcMaxHp;
          let descriptor: string;
          switch (room.npcKind) {
            case "wounded":
              descriptor = "the wounded adventurer";
              break;
            case "prisoner":
              descriptor = "a shackled prisoner";
              break;
            case "pilgrim":
              descriptor = "a wandering pilgrim";
              break;
            case "ghost":
              descriptor = "an old adventurer's ghost";
              break;
            case "rival":
              descriptor = "a rival adventurer";
              break;
            case "merchant":
              descriptor = "a dungeon merchant";
              break;
            default:
              descriptor = "an adventurer";
              break;
          }
          room.npcName = sheet.name + ", " + descriptor;
          if (room.npcKind === "wounded") {
            // Injury to heal, seeded gratitude reward.
            room.npcHp = Math.max(1, room.npcMaxHp - (6 + random.nextInt(9)));
            room.npcRewardCoins = Dungeon.rollCurrency(dungeon.floor, random);
            room.npcRewardItem =
              random.nextInt(100) < 60 ? Dungeon.rollLootItem(dungeon.floor, random, true) : null;
          }
          break;
        }
        default:
          break;
      }
      room.description = Dungeon.describe(room, dungeon.floor, random);
      room.lookDescription = Dungeon.describeLook(room, random);
      // Dark rooms, seeded by hash only: no generation RNG is
      // consumed, so contents and seeded parity are unchanged.
      room.dark = Descriptions.darkForRoom(dungeon.seed, dungeon.floor,
        room.id, room.kind);
      room.lit = !room.dark;
    }
  }

  private static rollKind(
    random: JavaRandom,
    gentle: boolean,
    deadEnd: boolean,
    npcCount: number,
  ): Room.Kind {
    // Weights: combat, empty, open loot, hidden loot, feature, npc.
    const weights = gentle
      ? [0, 40, 25, 15, 15, 5]
      : deadEnd
        ? [20, 15, 20, 20, 20, 5]
        : [32, 22, 12, 12, 14, 8];
    if (npcCount >= 2) {
      weights[5] = 0;
    }
    const kinds = [
      Room.Kind.COMBAT,
      Room.Kind.EMPTY,
      Room.Kind.LOOT,
      Room.Kind.HIDDEN,
      Room.Kind.FEATURE,
      Room.Kind.NPC,
    ];
    let total = 0;
    for (const weight of weights) {
      total += weight;
    }
    let pick = random.nextInt(total);
    for (let i = 0; i < kinds.length; i++) {
      pick -= weights[i];
      if (pick < 0) {
        return kinds[i];
      }
    }
    return Room.Kind.EMPTY;
  }

  private static placeEnemy(room: Room, enemy: Enemy, boss: boolean): void {
    room.enemyName = enemy.name;
    room.enemyBaseName = enemy.baseName;
    room.boss = boss;
    room.enemyHp = enemy.hp;
    room.enemyMaxHp = enemy.hp;
    room.enemyAc = enemy.ac;
    room.enemyXp = enemy.xp;
    room.enemyAttackBonus = enemy.attackBonus;
    room.enemyActions = [];
    for (const action of enemy.actions) {
      room.enemyActions.push(action.name + "|" + action.hit);
    }
    room.enemyLootItems = [];
    for (const item of enemy.inventory.items) {
      room.enemyLootItems.push(item.name);
    }
    room.enemyLootCoins = enemy.inventory.coins();
  }

  /** Loot item names by floor tier; hidden loot skews a tier better. */
  static rollLootItem(floor: number, random: JavaRandom, hidden: boolean): string {
    const tier = Math.min(3, floor + (hidden && random.nextInt(100) < 40 ? 1 : 0));
    let table: string[];
    switch (tier) {
      case 1:
        table = [
          "Lesser Potion of Healing",
          "Lesser Potion of Healing",
          "Lesser Potion of Mana",
          "Dagger",
          "Wooden Buckler",
          "Leather Gloves",
          "Leather Boots",
          "Leather Helmet",
          // Adventuring gear (tier 1): food, light, tools.
          "Rations", "Torch", "Candle", "Chalk", "Crowbar",
          "Hempen Rope", "Ball Bearings", "Caltrops", "Bedroll",
          "Cheese Wedge", "Oil Flask", "Club", "Javelin",
        ];
        break;
      case 2:
        table = [
          "Small Potion of Healing",
          "Lesser Potion of Healing",
          "Shortsword",
          "Leather Breastplate",
          "Leather Greaves",
          "Leather Buckler",
          "Studded Leather Gloves",
          "Studded Leather Boots",
          // Tier-2 gear joins the pool.
          "Healer's Kit", "Thieves' Tools", "Steel Mirror",
          "Hooded Lantern", "Holy Water", "Acid Vial",
          "Grappling Hook", "Handaxe", "Rations", "Torch",
        ];
        break;
      default:
        table = [
          "Potion of Healing",
          "Small Potion of Healing",
          "Longsword",
          "Studded Leather Breastplate",
          "Iron Buckler",
          "Leather Kite Shield",
          "Shortsword+1",
          "Iron Helmet",
          // Tier-3/4 gear: cures, fire, poison, big weapons.
          "Antitoxin", "Alchemist's Fire", "Navigator's Tools",
          "Basic Poison", "Battleaxe", "Rapier", "Greataxe",
          "Light Crossbow", "Healer's Kit", "Tent",
        ];
        break;
    }
    return table[random.nextInt(table.length)];
  }

  /**
   * A loose pile of individual coins, mixed denominations -- mostly
   * copper and silver, the odd electrum or gold on deeper floors.
   * Picked up exactly as found; only a banker condenses it.
   */
  static rollCurrency(floor: number, random: JavaRandom): Coins {
    const coins = new Coins();
    coins.add(Coins.CP, random.nextInt(40) + 5);
    coins.add(Coins.SP, random.nextInt(10 * floor));
    if (random.nextInt(100) < 25 + floor * 5) {
      coins.add(Coins.EP, 1 + random.nextInt(2 * floor));
    }
    if (floor >= 2 && random.nextInt(100) < 20 + floor * 5) {
      coins.add(Coins.GP, 1 + random.nextInt(floor));
    }
    return coins;
  }

  // ------------------------------------------------------------------
  // Descriptions (seeded templates; stable per room)
  // ------------------------------------------------------------------

  private static readonly SHAPES = [
    "a narrow",
    "a wide",
    "a round",
    "a square",
    "a low-ceilinged",
    "a vaulted",
    "an irregular",
  ];
  private static readonly MATERIALS = [
    "rough-hewn stone",
    "damp brick",
    "cracked marble",
    "packed earth and timber",
    "blackened stone",
    "mossy flagstone",
  ];
  private static readonly LIGHTING = [
    "Torchlight gutters in iron sconces.",
    "A shaft of pale light falls from a crack above.",
    "Glowing moss smears the walls with green light.",
    "Your light is the only light here, and the dark leans close.",
    "Embers smolder in a rusted brazier.",
  ];
  private static readonly FLAVOR = [
    "Old scorch marks streak one wall.",
    "Something small skitters away into a crack.",
    "The air smells of dust and old rain.",
    "Scratch marks score the floor by the doorway.",
    "A faded mural shows a hero you don't recognize, mid-swing.",
    "Water drips somewhere, slow and patient.",
    "The silence here has weight.",
  ];

  private static describe(room: Room, floor: number, random: JavaRandom): string {
    let text = "";
    if (room.kind === Room.Kind.START) {
      text +=
        "The dungeon entrance. Stairs climb back to daylight behind you, " +
        "and the dark ahead smells of stone and old secrets. " +
        "Once you leave this room, the only way out is through the boss.";
      return text;
    }
    if (room.kind === Room.Kind.BOSS) {
      text +=
        "A great chamber, wider than the rest, its far wall hung with tattered banners. " +
        "Something large has made this place its throne room, and it knows you're here.";
      return text;
    }
    const shape = Dungeon.SHAPES[random.nextInt(Dungeon.SHAPES.length)];
    text += shape.charAt(0).toUpperCase() + shape.substring(1);
    text += " chamber of " + Dungeon.MATERIALS[random.nextInt(Dungeon.MATERIALS.length)] + ". ";
    text += Dungeon.LIGHTING[random.nextInt(Dungeon.LIGHTING.length)] + " ";
    if (room.feature != null) {
      text += Dungeon.featureSentence(room.feature) + " ";
    } else if (random.nextInt(100) < 60) {
      text += Dungeon.FLAVOR[random.nextInt(Dungeon.FLAVOR.length)] + " ";
    }
    return text.trim();
  }

  static featureSentence(feature: string): string {
    switch (feature) {
      case "cracked wall":
        return "One wall is split by a long crack, and loose stones litter its base.";
      case "rubble pile":
        return "A pile of rubble slumps in the corner, half-burying something.";
      case "statue":
        return "A weathered statue of a forgotten god watches the room with stone eyes.";
      case "fountain":
        return "A cracked fountain burbles dark water into a shallow basin.";
      case "altar":
        return "A squat altar stands here, its top stained and scratched with offerings past.";
      case "shelves":
        return "Rotting shelves line one wall, sagging under jars and mildewed books.";
      case "bones":
        return "Bones are scattered across the floor, picked clean long ago.";
      case "chest":
        return "An iron-bound chest sits against the far wall, lid shut tight.";
      default:
        return "Something here catches your eye.";
    }
  }

  private static readonly LOOK_ATMOSPHERE = [
    "Dust hangs in the air, undisturbed for years until you arrived.",
    "Your footsteps sound too loud here, and then too quiet.",
    "The stone is cold through your boots. Something lived here once, or died here.",
    "Faint scratches and old stains tell a story you'd rather not finish reading.",
    "The dark beyond your light feels occupied, even when it isn't.",
    "A smell of iron and wet earth clings to everything.",
  ];

  private static readonly LOOK_DETAILS = [
    "In one corner, a previous visitor's pack has rotted into the floorboards of history.",
    "Someone chalked a tally on the wall. It stops at eleven.",
    "A rusted sconce still holds the stub of a candle, burned to nothing.",
    "Mouse bones and a single lost coin sit in a crack by the wall.",
    "The mortar between the stones is newer in one patch, as if repaired in a hurry.",
    "Old boot prints cross the dust, none of them fresh.",
  ];

  /** The "look around" text: seeded, stable, more than entry gives. */
  static describeLook(room: Room, random: JavaRandom): string {
    let text = "";
    if (room.kind === Room.Kind.START) {
      text +=
        "Daylight falls down the stairs behind you, already feeling far away. " +
        "Boot prints in the dust go in. Fewer come back out.";
      return text;
    }
    if (room.kind === Room.Kind.BOSS) {
      text +=
        "Trophies line the walls: bent shields, a snapped spear, helmets with " +
        "the dents still in them. The floor is swept clean in a wide circle, " +
        "like a dueling ring. Whatever rules here expects challengers.";
      return text;
    }
    text += Dungeon.LOOK_ATMOSPHERE[random.nextInt(Dungeon.LOOK_ATMOSPHERE.length)] + " ";
    if (room.feature != null) {
      text += Dungeon.featureCloseUp(room.feature) + " ";
    }
    text += Dungeon.LOOK_DETAILS[random.nextInt(Dungeon.LOOK_DETAILS.length)];
    return text.trim();
  }

  static featureCloseUp(feature: string): string {
    switch (feature) {
      case "cracked wall":
        return (
          "Up close, the crack in the wall is deep and dark, and the stones around it " +
          "sound hollow when you tap them. Something could be hidden back there."
        );
      case "rubble pile":
        return (
          "The rubble is mostly fallen ceiling, but a few stones look stacked, " +
          "as if someone buried something and meant to come back."
        );
      case "statue":
        return (
          "The statue's face has been worn smooth by centuries of hands touching it " +
          "for luck. Its base is cracked, and the crack is newer than the statue."
        );
      case "fountain":
        return (
          "Coins glint at the bottom of the fountain basin, green with age. " +
          "The water smells faintly of copper and rain."
        );
      case "altar":
        return (
          "The altar's offering bowl is empty but polished by use. " +
          "Whatever answers here, it has been fed before."
        );
      case "shelves":
        return (
          "Most of the jars are empty or worse, but the shelves are deep, " +
          "and the back row is hidden in shadow."
        );
      case "bones":
        return (
          "The bones are old and gnawed. One skeleton still wears a belt, " +
          "and belts have pouches."
        );
      case "chest":
        return (
          "The chest's iron bands are oiled and its lock is clean -- " +
          "someone maintains it, or something pretends to be maintained."
        );
      default:
        return "It rewards a closer look.";
    }
  }
}
export namespace Dungeon
{
	/** Carried torch/lantern light; see Dungeon.carriedLight. */
	export interface CarriedLight
	{
		kind: "torch" | "lantern";
		/** Room-cycles remaining, including the current room. */
		roomsLeft: number;
	}

	/**
	 * A fully-healed wounded adventurer following the player to
	 * the boss. Snapshot of their NPC sheet at heal time; HP is
	 * live (boss aggro can wound/kill them). `down` = dead or
	 * fled; they never rejoin this run.
	 */
	export interface Ally
	{
		name: string;
		race: string;
		className: string;
		level: number;
		hp: number;
		maxHp: number;
		ac: number;
		dexMod: number;
		weapon: string;
		weaponDamage: string;
		attackBonus: number;
		damageBonus: number;
		/** Room the ally was healed in (flavor/provenance). */
		fromRoomId: number;
		down: boolean;
	}
}
