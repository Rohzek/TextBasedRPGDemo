import { Direction } from "../dungeon/Direction.js";
import type { Town } from "./Town.js";
import {
  DESCRIPTION_VARIANTS, FEATURE_TILES, generateLayout, legacyLayout,
} from "./TownLayout.js";
import type { TownLayoutData } from "./TownLayout.js";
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
 * Rooftops: Rose's shop, Erika's inn, Elior's bank, Ali's spell
 * shop, Ben's forge, and the market awnings can be climbed
 * ('climb up' / 'climb down', buttons included). A roof tile shares its
 * building's grid square -- the map marks it with a ^ and an
 * "up" exit instead of a second cell. The church roof is too
 * steep (and too holy) to climb; trying earns a flavor refusal.
 * Roofs are never walked to, wandered into by Lamp, or spawned
 * in by accident: town_tile persists e.g. "shop-roof" while up
 * there, exactly like "inn-room".
 *
 * Player position persists on the character save (town_tile);
 * a new character, an old save, or a character who would spawn in a
 * dead NPC's building starts at the gate instead.
 *
 * (The tile exploration loop itself lives in Game, as in Java.)
 *
 * 0.5.0: positions and exits come from the town's dealt layout
 * (TownLayout.ts), applied by Town on founding/load/move/feature
 * update. Tile identity is stable (tile === TownMap.INN still
 * holds); only x/y and the exit graph move. New tiles: mayor's
 * hall, flower garden, woods edge, house plot + home garden /
 * orchard / interior, and back alleys behind the two shops.
 * Pre-0.5.0 saves keep the legacy layout -- new tiles parked and
 * unreachable -- until the main-menu "update town features"
 * option is accepted.
 *
 * Town save v9 adds Ben's Forge ("blacksmith", roof
 * "blacksmith-roof"): fronting a street tile wherever the layout
 * dealt/synthesized it (TownLayout.addForgePosition), exits by
 * that adjacency like the other buildings, parked unreachable in
 * legacy towns until the feature update. Town save v10 adds
 * Wickhin's retraining shop ("retrain-shop", roof
 * "retrain-shop-roof") exactly the same way. Lawrence and Holo,
 * the market duo, share the existing market tile on market days.
 */

/** One town tile (Java nested class TownMap.Tile). */
export class Tile {
  readonly id: string;
  readonly name: string;
  /** Grid position; moved by TownMap.applyLayout per town seed. */
  x: number;
  y: number;
  /** The NPC whose building this is, or null for streets/flavor. */
  readonly npc: TownNpc | null;
  readonly dungeonEntrance: boolean;
  /** Flavor interaction key ("notice board", "well", ...), or null. */
  readonly feature: string | null;
  /** Building tile id this is the rooftop of, or null at street level. */
  readonly roofOf: string | null;
  private readonly entry: string | null;
  private readonly look: string | null;
  private readonly deadEntry: string | null;
  private readonly deadLook: string | null;

  constructor(id: string, name: string, x: number, y: number, npc: TownNpc | null,
    dungeonEntrance: boolean, feature: string | null, entry: string | null,
    look: string | null, deadEntry: string | null, deadLook: string | null,
    roofOf: string | null = null) {
    this.id = id;
    this.name = name;
    this.x = x;
    this.y = y;
    this.npc = npc;
    this.dungeonEntrance = dungeonEntrance;
    this.feature = feature;
    this.roofOf = roofOf;
    this.entry = entry;
    this.look = look;
    this.deadEntry = deadEntry;
    this.deadLook = deadLook;
  }

  /** Concise entry description; dead NPC buildings read abandoned. */
  describe(town: Town): string | null {
    const text = this.npc != null && !town.alive(this.npc) ? this.deadEntry : this.entry;
    if (text == null) {
      return null;
    }
    let out = text.replaceAll("{town}", town.name);
    // Dealt description variant (layout flavor), when this town
    // has one for the tile and the building isn't a ruin.
    const variants = DESCRIPTION_VARIANTS[this.id];
    const variant = town.layout.flavor[this.id];
    if (variants != null && variant != null
        && !(this.npc != null && !town.alive(this.npc))) {
      out += " " + variants[variant % variants.length];
    }
    const timeFlavor = town.clock.tileFlavor(this.id);
    if (timeFlavor !== "") {
      out += " " + timeFlavor;
    }
    if (this.id === "house-plot" || this.id.startsWith("home-")) {
      out += " " + town.home.statusLine(town.clock.ticks);
    }
    return out;
  }

  /** The richer look-around description. */
  describeLook(town: Town): string | null {
    const text = this.npc != null && !town.alive(this.npc) ? this.deadLook : this.look;
    return text == null ? null : text.replaceAll("{town}", town.name);
  }
}

export class TownMap {
  /**
   * Dynamic button for a tile feature, or null for ordinary
   * scenery. Only readable/interactive features get one; trees,
   * flowers, beds, and hearths are examine-flavor, never a bogus
   * "read <scenery>" command.
   */
  static featureAction(feature: string | null): string | null {
    switch (feature) {
      case "well": return "drink";
      case "notice board": return "read notice board";
      case "gravestones": return "read gravestones";
      case "market stalls": return "browse";
      case "for sale sign": return "examine sign";
      default: return null;
    }
  }

  static readonly GATE = new Tile("gate", "Town Gate", 1, 3, null, true, "notice board",
    "A weathered sign over the gate reads: WELCOME TO {town}. Beside it, the dungeon entrance: a staircase going down into "
    + "the dark, sealed by old stone and older warnings. The dungeon "
    + "notice board leans against the gatepost.",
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
    "South Street, cobbled and quiet, between the gate and the square. "
    + "The well is close by, and shop doors open off it.",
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
    "A narrow alley between leaning buildings, off the town square. "
    + "It smells of rain and secrets. Major the alley cat lives here.",
    "Crates, a rain barrel, and -- usually -- Major the alley cat, who watches you with professional interest. "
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
    + "Every couple of days Lawrence and Holo open them up with cheap "
    + "goods and foreign coin talk. The square is close by, and the "
    + "well not far.",
    "Crates, a scale with one pan missing, and price tags in hands "
    + "you half-recognize. When the duo is in, the stalls hold stock "
    + "Rose cannot match and Ben will not forgive. Rose has opinions "
    + "about that. So does Ben.",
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
    "North Street, flower boxes and crooked chimneys, off the town square. "
    + "The flower garden blooms nearby.",
    "Awnings, window boxes, and a dog-shaped hollow in the dust in the exact middle of the street, "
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
    "A small stone church with warm windows; a side gate leads to the " + "church graveyard. Mousey the Cleric is sweeping the "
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

  /**
   * Rooftops, one per climbable building (market = the stall
   * awnings and their plank walkway). Same grid square as the
   * building below; exits() gives them no walking exits, Game
   * handles climb up/down, and MapView folds them into the
   * building's cell with a ^ marker.
   */
  static readonly SHOP_ROOF = new Tile("shop-roof", "Rose's Shop Rooftop", 0, 2,
    null, false, null,
    "Rose's rooftop: warm shingles, a chimney breathing woodsmoke, and a "
    + "view straight down South Street to the gate. Pigeons own the ridge; "
    + "they are letting you visit. 'climb down' returns to the shop door, "
    + "'search' checks the gutters.",
    "From up here the whole town is roofline and chimney smoke: the inn's "
    + "sign creaking east, laundry flags over South Street, the church "
    + "spire too steep and holy to even consider. Someone small has "
    + "scratched their initials into a shingle and drawn a very confident "
    + "arrow pointing at the dungeon stairs. The gutters collect what "
    + "birds drop and children forget.",
    null, null, "shop");
  static readonly INN_ROOF = new Tile("inn-roof", "Erika's Inn Rooftop", 2, 0,
    null, false, null,
    "The inn roof: broad, gentle shingles above the common room's murmur, "
    + "chimney warm as a cat's favorite chair. North Street unrolls below, "
    + "flower boxes and all. 'climb down' to the inn door, 'search' the "
    + "gutters and eaves.",
    "Stew-smell and woodsmoke rise through the chimney in a column you "
    + "could follow home from anywhere. Someone has left a row of smooth "
    + "pebbles along the ridge, smallest to largest, like a tiny staircase "
    + "for birds. The town looks kind from here -- which, Erika would say, "
    + "is because it mostly is.",
    null, null, "inn");
  static readonly BANK_ROOF = new Tile("bank-roof", "Elior's Bank Rooftop", 2, 3,
    null, false, null,
    "The bank roof: flat stone slabs, iron railings, and not one loose "
    + "thing Elior has not accounted for twice. The gate and its dungeon "
    + "stairs brood below. 'climb down' to the bank door, 'search' anyway -- "
    + "birds do not respect ledgers.",
    "Every slab is numbered in faded paint, because of course it is. A "
    + "pigeon has nevertheless built a nest in the one corner the numbers "
    + "miss, lined with what looks suspiciously like ledger ribbon. From "
    + "here you can see Skye's blanket, the notice board, and every delver "
    + "who ever hesitated at the stairs.",
    null, null, "bank");
  static readonly SPELL_SHOP_ROOF = new Tile("spell-shop-roof",
    "Ali's Spell Shop Rooftop", -1, 1, null, false, null,
    "Ali's rooftop: narrow, tall, and faintly humming. Chalk runes ring "
    + "the chimney in Ali's precise hand; ozone tickles your nose. "
    + "'climb down' to the spell shop door, 'search' between the shingles "
    + "-- carefully.",
    "The runes are weather wards, mostly, with one that just says NO in "
    + "three alphabets. A weather vane shaped like an open book turns "
    + "pages in the wind. From this height the alley below is a green "
    + "crack of shadow, and the square's fountain throws back the sky.",
    null, null, "spell-shop");
  static readonly MARKET_ROOF = new Tile("market-roof", "Market Awnings", 2, 1,
    null, false, null,
    "Up on the market awnings: canvas drum-tight under your boots, plank "
    + "walkways between the stall frames, and the whole square laid out "
    + "like a map of itself. 'climb down' to the stalls, 'search' the "
    + "canvas folds.",
    "Between market days the awnings hold rainwater in bright pockets and "
    + "whatever the wind and the town's children have lost up here. Price "
    + "tags from seasons past flutter from the frame, still advertising "
    + "peaches. The church roof looms east, steep as a sermon.",
    null, null, "market");


  // ---- 0.5.0 tiles -------------------------------------------------
  static readonly MAYOR_HALL = new Tile("mayor-hall", "Mayor's Hall", 2, 1,
    TownNpc.LIEFLING, false, "notice board",
    "The mayor's hall: a tidy civic building with a flag, flower boxes, "
    + "and a door that is always, pointedly, open. Mayor Liefling keeps "
    + "office here -- house deeds, upgrades, and moving the whole town.",
    "Inside: a big desk, the civic notice board, a bigger map of {town} that never quite matches "
    + "the streets, and a charter under glass. Liefling knows every "
    + "resident by name, including the ones who arrive with new faces. "
    + "His prices are posted, his memory is longer than the charter, and "
    + "he will move the town for free, any time, under the same name.",
    "The mayor's hall stands quiet, flag at half-mast. Liefling is gone, "
    + "and nobody is left to sell deeds or move the town.",
    "Dust on the big desk, the charter still under glass. Without "
    + "Liefling, the hall is just a building with good posture.");
  static readonly FLOWER_GARDEN = new Tile("flower-garden", "Flower Garden",
    1, 2, null, false, "flowers",
    "A flower garden by the square: raised beds, a bench, and bees "
    + "working the blooms like it is their job. It is.",
    "Someone tends this garden with love and a very small trowel. "
    + "Marigolds, lavender, and one defiant rose bush. A small sign "
    + "reads: PLEASE ENJOY. THE BEES INSIST.",
    null, null);
  static readonly WOODS_EDGE = new Tile("woods-edge", "Woods Edge", 0, 2,
    null, false, "notice board",
    "The edge of the woods, where the town stops pretending it is in "
    + "charge. Shade, birdsong, a path that thinks about continuing, "
    + "and the woods notice board nailed to a post.",
    "Mushrooms ring a stump, squirrels conduct surveillance, and the "
    + "trees get serious quickly past the first row. The woods board "
    + "posts forage, pelts, herbs, and one escaped kobold. Town sounds "
    + "are still audible here, softened to a murmur.",
    null, null);
  static readonly HOUSE_PLOT = new Tile("house-plot", "House Plot", 1, 5,
    null, false, "for sale sign",
    "A house plot with a fence, good soil, and a small house that "
    + "could be yours. A sign reads: FOR SALE -- SEE MAYOR LIEFLING.",
    "The plot catches the morning sun. There is room for a garden, "
    + "an orchard, a porch to watch the street from -- a whole small "
    + "life, about 500 gp from Mayor Liefling, upgrades after that. "
    + "Until it is bought, the garden, orchard, and interior are "
    + "not yours to enter; the plot itself is fair to visit.",
    null, null);
  static readonly HOME_GARDEN = new Tile("home-garden", "Your Garden",
    0, 5, null, false, "garden beds",
    "Your garden: soil, sun, and whatever you have planted in it.",
    "Raised beds if you have bought them, honest dirt if you have "
    + "not. Crops grow with the town's days and harvest free -- "
    + "'plant' and 'harvest' here, once beds are in.",
    null, null);
  static readonly HOME_ORCHARD = new Tile("home-orchard", "Your Orchard",
    0, 6, null, false, "fruit trees",
    "Your orchard: young trees, grass, and future fruit.",
    "The trees take their time and then give generously. Plant "
    + "apples or pears once trees are bought from the mayor; "
    + "harvest is free, always.",
    null, null);
  static readonly HOME_INTERIOR = new Tile("home-interior", "Your House",
    1, 6, null, false, "hearth",
    "Inside your house: your floor, your walls, your door that locks. "
    + "What you store here outlives you, like the inn room -- but this "
    + "one is yours.",
    "A bed if you have bought one, a hearth if the kitchen is in, a "
    + "chest for what you cannot bear to lose. Resting here heals "
    + "and refreshes spells, better with a better bed.",
    null, null);
  static readonly SHOP_BACK_ALLEY = new Tile("shop-back-alley",
    "Behind Rose's Shop", 0, 4, null, false, null,
    "The back alley behind Rose's shop: crates, barrels, and the "
    + "honest back door. Deliveries come this way; gossip leaves.",
    "Chalk tallies mark deliveries nobody else remembers. A cat-sized "
    + "gap in the fence is worn smooth -- not Major, though. Major "
    + "does not leave his alley. Somebody else's cat, then.",
    null, null);
  static readonly SPELL_SHOP_BACK_ALLEY = new Tile("spell-shop-back-alley",
    "Behind Ali's Spell Shop", -1, 3, null, false, null,
    "The back alley behind Ali's spell shop, faintly humming. "
    + "Chalk runes ring the back step in a precise hand.",
    "The runes are weather wards, mostly, with one that just says NO "
    + "in three alphabets. The air smells of ozone and old paper, "
    + "and a pigeon is reading over your shoulder.",
    null, null);

  // ---- v9 tile: Ben's forge --------------------------------------
  static readonly BLACKSMITH = new Tile("blacksmith", "Ben's Forge", 3, -2,
    TownNpc.BEN, false, null,
    "Ben's forge: a coal-bright hearth, an anvil scarred by ten "
    + "thousand honest blows, and racks of iron gear that are "
    + "always in stock because Ben makes more. Ben the Blacksmith "
    + "looks up from the work, hammer paused, appraising your gear "
    + "the way Rose appraises your purse. His cat Lugnut supervises "
    + "from the warmest spot in the shop.",
    "Weapons, armor, and shields on the racks, every one of them "
    + "iron and every one replaceable -- that is the deal here, at "
    + "a markup over Rose's shelves. Ben buys metal back for better "
    + "coin than she does, and refines gear a step at a time, up "
    + "to +3, for serious money. The quench barrel steams, the "
    + "bellows breathe, and Lugnut the grey workshop cat inspects "
    + "your boots for grease. Ben begged someone to take him once. "
    + "Then he kept him. Neither of them mentions it.",
    "The forge is cold, the anvil silent, the racks empty. Ben is "
    + "gone, and nobody in town works iron anymore.",
    "Cold coals and a quench barrel gone still. Without Ben there "
    + "is no refining, no iron rack, and no fair price for metal -- "
    + "Rose's shelves are the whole market again. Lugnut's warm "
    + "spot by the hearth is empty.");
  static readonly BLACKSMITH_ROOF = new Tile("blacksmith-roof",
    "Ben's Forge Rooftop", 3, -2, null, false, null,
    "The forge roof: warm tiles over the hearth's breath, a chimney "
    + "that sparkles faintly at dusk, and a view of the whole town "
    + "going about its business. 'climb down' returns to the forge "
    + "door, 'search' checks the gutters -- carefully, everything "
    + "up here is either hot or Lugnut's.",
    "Heat shimmers off the tiles in a column you could steer by. "
    + "Someone -- Ben, presumably, or the cat -- has left a row of "
    + "bent nails along the ridge, sorted by how badly they bent. "
    + "From here Rose's shop, the inn sign, and the dungeon stairs "
    + "all look close enough to walk to. They are. That is the "
    + "whole town, working as intended.",
    null, null, "blacksmith");

  // ---- v10 tile: Wickhin's retraining shop ---------------------
  static readonly RETRAIN_SHOP = new Tile("retrain-shop",
    "Wickhin's Retraining Shop", 4, -2,
    TownNpc.WICKHIN, false, null,
    "Wickhin's retraining shop: twelve class banners hung at "
    + "exactly the same height, a tailor's dummy wearing three "
    + "professions at once, and Wickhin the Retrainer looking up "
    + "from a ledger of lives re-threaded. They change classes "
    + "and shuffle abilities for a couple of gold -- and they "
    + "will tell you plainly, before any coin moves, that your "
    + "health stays exactly as it is.",
    "Mirrors that show you a half-step to the left of yourself, "
    + "shelves of folded tabards for every class, and a sign in "
    + "Wickhin's careful hand: 'Same person. New road. Your "
    + "health, level, gear, and purse walk out with you -- I "
    + "re-cut the coat, I do not touch the miles.' A second "
    + "sign, smaller: 'Ability shuffles: no refunds on fate.'",
    "The banners hang still, the mirrors show only you, and the "
    + "ledger is closed. Wickhin is gone, and nobody in town "
    + "re-threads lives anymore.",
    "Folded tabards, an empty tailor's dummy, and silence. "
    + "Without Wickhin, the class you have is the class you "
    + "keep, and your gifts stay where they fell.");
  static readonly RETRAIN_SHOP_ROOF = new Tile("retrain-shop-roof",
    "Wickhin's Rooftop", 4, -2, null, false, null,
    "Wickhin's roof: twelve small weather vanes, each pointing "
    + "a slightly different way, and a view of the whole town "
    + "deciding what to be. 'climb down' returns to the shop "
    + "door, 'search' checks the gutters.",
    "Someone has chalked a practice sigil by the chimney and "
    + "then, thoughtfully, chalked a line through it. From here "
    + "every roof in town looks like a choice somebody made.",
    null, null, "retrain-shop");

  static readonly TILES: Tile[] = [TownMap.GRAVEYARD, TownMap.NORTH_STREET, TownMap.INN, TownMap.SPELL_SHOP,
    TownMap.ALLEY, TownMap.SQUARE, TownMap.MARKET, TownMap.CHURCH, TownMap.SHOP, TownMap.SOUTH_STREET, TownMap.WELL, TownMap.GATE, TownMap.BANK, TownMap.INN_ROOM,
    TownMap.MAYOR_HALL, TownMap.FLOWER_GARDEN, TownMap.WOODS_EDGE,
    TownMap.HOUSE_PLOT, TownMap.HOME_GARDEN, TownMap.HOME_ORCHARD,
    TownMap.HOME_INTERIOR, TownMap.SHOP_BACK_ALLEY,
    TownMap.SPELL_SHOP_BACK_ALLEY, TownMap.BLACKSMITH,
    TownMap.RETRAIN_SHOP,
    TownMap.SHOP_ROOF, TownMap.INN_ROOF, TownMap.BANK_ROOF, TownMap.SPELL_SHOP_ROOF, TownMap.MARKET_ROOF,
    TownMap.BLACKSMITH_ROOF, TownMap.RETRAIN_SHOP_ROOF];

  /** Every rooftop tile, in building order. */
  static readonly ROOFS: Tile[] = [TownMap.SHOP_ROOF, TownMap.INN_ROOF,
    TownMap.BANK_ROOF, TownMap.SPELL_SHOP_ROOF, TownMap.MARKET_ROOF,
    TownMap.BLACKSMITH_ROOF, TownMap.RETRAIN_SHOP_ROOF];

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

  static isRoof(tile: Tile): boolean {
    return tile.roofOf != null;
  }

  /** The rooftop of a building tile, or null (church, streets, ...). */
  static roofFor(building: Tile): Tile | null {
    for (const roof of TownMap.ROOFS) {
      if (roof.roofOf === building.id) {
        return roof;
      }
    }
    return null;
  }

  /** The building under a rooftop tile, or null at street level. */
  static buildingFor(roof: Tile): Tile | null {
    return roof.roofOf == null ? null : TownMap.byId(roof.roofOf);
  }

  /**
   * Neighbors for clues and animal drift: walking exits plus the
   * roof<->building pair (a cat on the shop roof is "near" the
   * shop, and pawprints below the eaves mean something).
   */
  static neighbors(tile: Tile): Tile[] {
    const out: Tile[] = [...TownMap.exits(tile).values()];
    const roof = TownMap.roofFor(tile);
    if (roof != null) {
      out.push(roof);
    }
    const building = TownMap.buildingFor(tile);
    if (building != null) {
      out.push(building);
      for (const next of TownMap.exits(building).values()) {
        if (!out.includes(next)) {
          out.push(next);
        }
      }
    }
    return out;
  }

  /** Layout currently applied to the static tiles (legacy until a town loads). */
  private static currentLayout: TownLayoutData = legacyLayout();

  static layout(): TownLayoutData {
    return TownMap.currentLayout;
  }

  /**
   * Apply a town's dealt layout: move every tile to its dealt
   * cell (roofs follow their building) and make exits() follow
   * the layout's graph. Town calls this on founding, load,
   * feature update, and move. One active town at a time, as
   * with the rest of the static map.
   */
  static applyLayout(layout: TownLayoutData): void {
    TownMap.currentLayout = layout;
    for (const [id, pos] of Object.entries(layout.positions)) {
      const tile = TownMap.TILES.find((t) => t.id === id);
      if (tile != null) {
        tile.x = pos.x;
        tile.y = pos.y;
      }
    }
    for (const roof of TownMap.ROOFS) {
      const building = TownMap.buildingFor(roof);
      if (building != null) {
        roof.x = building.x;
        roof.y = building.y;
      }
    }
  }

  /** Undirected walking edges (tile id pairs) for a layout. */
  private static edges(layout: TownLayoutData): [string, string][] {
    if (layout.legacy) {
      // Pre-0.5.0 town, exactly as hand-authored. The 0.5.0
      // tiles have no edges: unreachable until the feature update.
      return [
        ["gate", "south-street"], ["gate", "bank"],
        ["south-street", "shop"], ["south-street", "square"],
        ["south-street", "well"], ["shop", "alley"],
        ["alley", "square"], ["alley", "spell-shop"],
        ["square", "market"], ["square", "north-street"],
        ["market", "inn"], ["market", "well"], ["market", "church"],
        ["north-street", "inn"], ["well", "bank"],
        ["church", "graveyard"],
      ];
    }
    const edges: [string, string][] = [
      ["gate", "south-street"], ["south-street", "square"],
      ["square", "north-street"], ["square", "alley"],
      ["square", "market"], ["south-street", "well"],
      ["market", "well"], ["alley", "flower-garden"],
      ["flower-garden", "north-street"],
      ["flower-garden", "woods-edge"],
      ["shop", "shop-back-alley"],
      ["spell-shop", "spell-shop-back-alley"],
      ["church", "graveyard"],
      ["house-plot", "home-garden"], ["home-garden", "home-orchard"],
    ];
    const skeleton = ["gate", "south-street", "north-street", "square",
      "alley", "market", "well", "flower-garden", "woods-edge"];
    const adjacent = (a: string, b: string): boolean => {
      const pa = layout.positions[a];
      const pb = layout.positions[b];
      return pa != null && pb != null
        && Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y) === 1;
    };
    // Buildings, mayor's hall, and house plot connect to the
    // skeleton tiles they stand beside.
    for (const id of ["shop", "bank", "inn", "spell-shop", "church",
        "mayor-hall", "house-plot", "blacksmith", "retrain-shop"]) {
      for (const street of skeleton) {
        if (adjacent(id, street)) {
          edges.push([id, street]);
        }
      }
    }
    // The interior connects by its door to whichever home tile
    // it stands beside (plot preferred).
    for (const id of ["house-plot", "home-garden", "home-orchard"]) {
      if (adjacent("home-interior", id)) {
        edges.push(["home-interior", id]);
        break;
      }
    }
    return edges;
  }

  /**
   * Exits from a tile: direction -> neighboring tile, from the
   * applied layout's graph. Iteration order is NORTH, SOUTH,
   * EAST, WEST (Java EnumMap order; Lamp's wander and the
   * action lists depend on it). Rooftops have no walking exits
   * (climb down, in Game); the inn room returns south by its
   * door. Home garden/orchard/interior appear here once the
   * feature update is in -- Game gates entry until the house
   * is bought (Town.canEnterTile), the graph itself is whole.
   */
  static exits(from: Tile): Map<Direction, Tile> {
    const exits = new Map<Direction, Tile>();
    if (TownMap.isRoof(from)) {
      return exits;
    }
    if (from === TownMap.INN_ROOM) {
      exits.set(Direction.SOUTH, TownMap.INN);
      return exits;
    }
    const layout = TownMap.currentLayout;
    const neighbors: Tile[] = [];
    for (const [a, b] of TownMap.edges(layout)) {
      if (a === from.id) {
        neighbors.push(TownMap.byId(b));
      } else if (b === from.id) {
        neighbors.push(TownMap.byId(a));
      }
    }
    for (const direction of [Direction.NORTH, Direction.SOUTH,
        Direction.EAST, Direction.WEST]) {
      for (const tile of neighbors) {
        if (tile.x === from.x + direction.dx
            && tile.y === from.y + direction.dy) {
          exits.set(direction, tile);
        }
      }
    }
    return exits;
  }

  /**
   * Every tile reachable from the gate by walking (map sanity,
   * tested). The inn room is door-only and rooftops are
   * climb-only, so both are excluded; in the legacy layout the
   * 0.5.0 feature tiles are unreachable by design.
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
    const featureCount = TownMap.currentLayout.legacy
      ? FEATURE_TILES.length : 0;
    return seen.length === TownMap.TILES.length - 1
        - TownMap.ROOFS.length - featureCount
      && !seen.includes(TownMap.INN_ROOM)
      && TownMap.ROOFS.every((roof) => !seen.includes(roof))
      && (!TownMap.currentLayout.legacy
        || FEATURE_TILES.every((id) => !seen.includes(TownMap.byId(id))));
  }

  /** A fresh dealt layout for a seed (re-exported for Game/tests). */
  static dealLayout(seed: number, moveCount = 0): TownLayoutData {
    return generateLayout(seed, moveCount);
  }
}

// Java nested-type spelling for importers: TownMap.Tile
export namespace TownMap {
  export type Tile = import("./TownMap.js").Tile;
}
