import { Direction } from "../dungeon/Direction.js";
import type { Town } from "./Town.js";
import { TownNpc } from "./TownNpc.js";

/**
 * The town as a hand-authored mini-dungeon: fourteen tiles you walk
 * between with the same conventions as dungeon exploration (walk/go/
 * bare directions, entered-from + way back, concise entry text,
 * look around for the rich description, contextual actions).
 *
 * Rose's shop, Elior's bank, and Erika's inn sit on separate tiles,
 * none adjacent to another, with streets, a square, market stalls, a
 * well, an alley, and a graveyard between them. The dungeon entrance
 * is the town gate tile: you walk there to delve, and a finished run
 * lands you back there.
 *
 *   Graveyard --- North Street --- Erika's Inn
 *       |              |               |
 *     Alley ------ Town Square --- Market Stalls
 *       |              |               |
 *   Rose's Shop -- South Street ---- Well
 *                      |               |
 *                   Town Gate ----- Elior's Bank
 *
 * Player position persists on the character save (town_tile);
 * a new character, an old save, or a character who would spawn in a
 * dead NPC's building starts at the gate instead.
 *
 * (The tile exploration loop itself lives in Game, as in Java.)
 */

/** One town tile (Java nested class TownMap.Tile). */
export class Tile {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  /** The NPC whose building this is, or null for streets/flavor. */
  readonly npc: TownNpc | null;
  readonly dungeonEntrance: boolean;
  /** Flavor interaction key ("notice board", "well", ...), or null. */
  readonly feature: string | null;
  private readonly entry: string | null;
  private readonly look: string | null;
  private readonly deadEntry: string | null;
  private readonly deadLook: string | null;

  constructor(id: string, name: string, x: number, y: number, npc: TownNpc | null,
    dungeonEntrance: boolean, feature: string | null, entry: string | null,
    look: string | null, deadEntry: string | null, deadLook: string | null) {
    this.id = id;
    this.name = name;
    this.x = x;
    this.y = y;
    this.npc = npc;
    this.dungeonEntrance = dungeonEntrance;
    this.feature = feature;
    this.entry = entry;
    this.look = look;
    this.deadEntry = deadEntry;
    this.deadLook = deadLook;
  }

  /** Concise entry description; dead NPC buildings read abandoned. */
  describe(town: Town): string | null {
    const text = this.npc != null && !town.alive(this.npc) ? this.deadEntry : this.entry;
    return text == null ? null : text.replaceAll("{town}", town.name);
  }

  /** The richer look-around description. */
  describeLook(town: Town): string | null {
    const text = this.npc != null && !town.alive(this.npc) ? this.deadLook : this.look;
    return text == null ? null : text.replaceAll("{town}", town.name);
  }
}

export class TownMap {
  static readonly GATE = new Tile("gate", "Town Gate", 1, 3, null, true, "notice board",
    "A weathered sign over the gate reads: WELCOME TO {town}. Beside it, the dungeon entrance: a staircase going down into "
    + "the dark, sealed by old stone and older warnings. A notice board leans "
    + "against the gatepost.",
    "The gate is more symbol than defense; nothing has come up those stairs in "
    + "living memory, which everyone agrees is exactly what the last town said. "
    + "The notice board is layered with handwriting -- bounties, lost cats, and "
    + "names crossed out in a careful hand.",
    null, null);
  static readonly BANK = new Tile("bank", "Elior's Bank", 2, 3, TownNpc.ELIOR, false, null,
    "A squat stone bank -- deposits, withdrawals, and coin conversion, per the " + "painted sign. Its door is like a shield. Elior the Banker watches you "
    + "over his ledger, already counting something.",
    "Every coin in the building is accounted for twice. Elior's ledger has a page "
    + "for every name the town has ever known, including several that never "
    + "opened an account. He turns pages without looking at them.",
    "The bank is dark, its great door hanging open. Dust is already settling "
    + "on the ledger. Elior is gone.",
    "Without Elior, the vault is just a heavy room. The ledger lies open to a "
    + "page of names, the last entries unfinished. No one will keep the "
    + "town's money now.");
  static readonly SOUTH_STREET = new Tile("south-street", "South Street", 1, 2, null, false,
    null,
    "South Street, cobbled and quiet. Rose's shop is west, the well east, "
    + "the square north, the gate south.",
    "Someone has chalked a hopscotch grid on the cobbles and then, thinking "
    + "better of it, chalked a warning sign beside it. Laundry hangs overhead "
    + "like flags of a very small, very clean nation.",
    null, null);
  static readonly SHOP = new Tile("shop", "Rose's Shop", 0, 2, TownNpc.ROSE, false, null,
    "Rose's general store: weapons, armor, shields, and potions on shelves of " + "finite stock behind a counter worn smooth by "
    + "haggling. Rose the Merchant is already appraising your purse.",
    "Everything on the shelves is everything there is: when the longsword sells, "
    + "there is no second longsword. Rose knows every item by sight and every "
    + "customer by... something. She is smiling like she recognizes you.",
    "Rose's shop stands empty, shelves picked over, counter bare. A hand-painted "
    + "sign has fallen face-down. Rose is gone.",
    "Dust outlines mark where stock used to sit. The shop's whole inventory, "
    + "such as it was, is gone with Rose. The town has no merchant anymore, "
    + "and the shelves will not refill themselves.");
  static readonly WELL = new Tile("well", "The Well", 2, 2, null, false, "well",
    "The town well, rope and bucket and a rim polished by a thousand hands. "
    + "The water below is black and patient.",
    "Coins glint at the bottom -- wishes, mostly copper, one suspicious electrum. "
    + "Someone has carved initials into the rim, over and over, in what looks "
    + "like the same handwriting at different ages.",
    null, null);
  static readonly ALLEY = new Tile("alley", "The Alley", 0, 1, null, false, null,
    "A narrow alley between leaning buildings. It smells of rain and secrets. "
    + "Rose's shop is south, the square east.",
    "Crates, a rain barrel, and a cat that watches you with professional interest. "
    + "The walls are scratched with tallies -- someone counting something, "
    + "or someone.",
    null, null);
  static readonly SQUARE = new Tile("square", "Town Square", 1, 1, null, false, null,
    "The town square: a fountain that mostly works, benches, and the feeling "
    + "of being politely observed. Streets lead every way.",
    "The fountain's statue is of a hero whose name has worn off the plaque. "
    + "Locals nod to you as you pass, the way people nod at weather they "
    + "have seen before.",
    null, null);
  static readonly MARKET = new Tile("market", "Market Stalls", 2, 1, null, false,
    "market stalls",
    "Market stalls, shuttered between market days. Canvas flaps in the wind. "
    + "Erika's inn is north, the well south, the square west.",
    "Empty crates, a scale with one pan missing, and price tags from seasons "
    + "past. Whoever runs these stalls, it isn't anyone you've met. "
    + "Rose would have opinions about that.",
    null, null);
  static readonly GRAVEYARD = new Tile("graveyard", "The Graveyard", 3, 0, null, false,
    "gravestones",
    "The church graveyard, reached through the church side gate, small and " + "well-kept. Some stones are old. Some are "
    + "not old at all.",
    "Fresh earth, older earth, and a row of markers with names you might "
    + "recognize if you read them. Someone leaves flowers. Someone always "
    + "leaves flowers.",
    null, null);
  static readonly NORTH_STREET = new Tile("north-street", "North Street", 1, 0, null,
    false, null,
    "North Street, flower boxes and crooked chimneys. Erika's inn is east, "
    + "the square south. The church graveyard lies east, behind its gate.",
    "Awnings, window boxes, and a dog asleep in the exact middle of the street, "
    + "traffic be damned. The inn's sign creaks somewhere east, welcoming "
    + "in a way that feels personal.",
    null, null);
  static readonly INN = new Tile("inn", "Erika's Inn", 2, 0, TownNpc.ERIKA, false, null,
    "Erika's inn -- rooms, a warm common room, and safe storage for adventurers. " + "Warm light in the windows and a sign that just says INN, "
    + "as if daring you to argue. Erika the Innkeeper is already waving.",
    "The common room smells of stew and woodsmoke. A guest book sits open by "
    + "the door, full of names in many handwritings. Upstairs is the room -- "
    + "the one where adventurers store what they can't bear to lose.",
    "The inn is quiet, hearth cold, sign creaking. Erika is gone, and the "
    + "guest book lies closed.",
    "Without Erika the inn is just a building with good bones. The room upstairs "
    + "keeps whatever it was keeping, but no one rents it, guards it, or "
    + "remembers whose things they were.");

  static readonly SPELL_SHOP = new Tile("spell-shop", "Ali's Spell Shop", -1, 1,
    TownNpc.ALI, false, null,
    "Ali's spell shop, narrow and tall: scrolls and tomes, spells taught for coin. " + "Scrolls in pigeonholes and a smell of "
    + "ozone and old paper. Ali the Wizard is annotating something.",
    "Every scroll is catalogued twice, once by school and once by how much trouble "
    + "it causes. Ali knows which spells you know. Ali always knows.",
    "The spell shop is dark, pigeonholes empty. Ali is gone.",
    "Without Ali, the scrolls are just paper. No one left to teach the words.");
  static readonly CHURCH = new Tile("church", "The Church", 3, 1, TownNpc.MOUSEY,
    false, null,
    "A small stone church with warm windows; a side gate north leads to the " + "church graveyard. Mousey the Cleric is sweeping the "
    + "steps, holy symbol bright. Healing here costs a small sum -- "
    + "the dungeon doesn't patch you up for free anymore.",
    "Candles, a donation box, and pews worn smooth. Mousey hums while she works "
    + "and pretends not to count your wounds.",
    "The church is quiet and cold. Mousey is gone.",
    "No Mousey, no church healing. Potions and your own spells will have to do.");

  /**
   * The rented room upstairs at Erika's inn: its own tile, entered
   * only from the inn tile ("enter room"), never by walking north
   * and never wandered into (Lamp's tile weights don't include it,
   * Erika stays downstairs). Grid position is just north of the
   * inn for the map; exits() special-cases it like the graveyard.
   * town_tile persists "inn-room" while inside, so saving and
   * quitting there resumes in the room (access permitting).
   */
  static readonly INN_ROOM = new Tile("inn-room", "Your Room at the Inn", 2, -1,
    null, false, null,
    "Your room upstairs at Erika's inn: a bed, a chest for what you "
      + "can't bear to lose, and a door that locks. What you store "
      + "here outlives you; Erika keeps it that way.",
    "The bed is narrow and honest. The chest at its foot holds what "
      + "you've stored; your pack holds the rest. A small window "
      + "looks over North Street. Downstairs, the common room "
      + "murmurs without you.",
    null, null);

  static readonly TILES: Tile[] = [TownMap.GRAVEYARD, TownMap.NORTH_STREET, TownMap.INN, TownMap.SPELL_SHOP,
    TownMap.ALLEY, TownMap.SQUARE, TownMap.MARKET, TownMap.CHURCH, TownMap.SHOP, TownMap.SOUTH_STREET, TownMap.WELL, TownMap.GATE, TownMap.BANK, TownMap.INN_ROOM];

  private constructor() {
  }

  static byId(id: string | null | undefined): Tile {
    for (const tile of TownMap.TILES) {
      if (tile.id === id) {
        return tile;
      }
    }
    return TownMap.GATE;
  }

  static tileForNpc(npc: TownNpc): Tile | null {
    for (const tile of TownMap.TILES) {
      if (tile.npc === npc) {
        return tile;
      }
    }
    return null;
  }

  /**
   * Exits from a tile: direction -> neighboring tile (grid adjacency).
   * Iteration order matches Java's EnumMap (Direction declaration
   * order: NORTH, SOUTH, EAST, WEST) -- Lamp's wander and the action
   * lists depend on it.
   */
  static exits(from: Tile): Map<Direction, Tile> {
    const exits = new Map<Direction, Tile>();
    // The graveyard is entered only through the church side gate
    // (north from the church, south back), whatever the grid says.
    if (from === TownMap.GRAVEYARD) {
      exits.set(Direction.SOUTH, TownMap.CHURCH);
      return exits;
    }
    // The inn room is reached by its door from the inn tile
    // ("enter room"), not by walking; south/downstairs returns.
    if (from === TownMap.INN_ROOM) {
      exits.set(Direction.SOUTH, TownMap.INN);
      return exits;
    }
    for (const direction of [Direction.NORTH, Direction.SOUTH, Direction.EAST, Direction.WEST]) {
      for (const tile of TownMap.TILES) {
        if (tile.x === from.x + direction.dx && tile.y === from.y + direction.dy
          && tile !== TownMap.GRAVEYARD && tile !== TownMap.INN_ROOM) {
          exits.set(direction, tile);
        }
      }
    }
    if (from === TownMap.CHURCH) {
      // Java EnumMap still iterates NORTH first even though it was
      // put last; rebuild so Map iteration order matches.
      const ordered = new Map<Direction, Tile>();
      ordered.set(Direction.NORTH, TownMap.GRAVEYARD);
      for (const [direction, tile] of exits) {
        ordered.set(direction, tile);
      }
      return ordered;
    }
    return exits;
  }

  /**
   * Every tile reachable from the gate by walking (map sanity,
   * tested). The inn room is door-only, so it is excluded here;
   * Game reaches it from the inn tile.
   */
  static allReachable(): boolean {
    const seen: Tile[] = [];
    const queue: Tile[] = [];
    queue.push(TownMap.GATE);
    seen.push(TownMap.GATE);
    while (queue.length > 0) {
      const current = queue.shift() as Tile;
      for (const next of TownMap.exits(current).values()) {
        if (!seen.includes(next)) {
          seen.push(next);
          queue.push(next);
        }
      }
    }
    return seen.length === TownMap.TILES.length - 1 && !seen.includes(TownMap.INN_ROOM);
  }
}

// Java nested-type spelling for importers: TownMap.Tile
export namespace TownMap {
  export type Tile = import("./TownMap.js").Tile;
}
