import { JavaRandom } from "../../util/JavaRandom.js";
import { Rng } from "../../util/Rng.js";
import { Storage } from "../../util/savegame/SaveStorage.js";
import { Character } from "../character/Character.js";
import { Coins } from "../character/Coins.js";
import { Money } from "../character/Money.js";
import { Proficiencies } from "../character/classes/Proficiencies.js";
import { Armor } from "../items/Armor.js";
import { Item } from "../items/Item.js";
import { Gear } from "../items/Gear.js";
import { Items } from "../items/Items.js";
import { NpcRegistry } from "../npc/NpcRegistry.js";
import { TownMap } from "./TownMap.js";
import { TownName } from "./TownName.js";
import { TownNpc } from "./TownNpc.js";
import { Quests } from "../quest/Quests.js";
import {
  GUEST_ANIMALS, GUEST_FORBIDDEN_TILES, MAJOR, affectionLabel,
  affectionTier, animalById, examineAnimalText,
} from "./Animals.js";
import type { AnimalDef } from "./Animals.js";
import {
  CROPS, HOME_UPGRADES, HOUSE_PRICE_COPPER, HomeState, cropById,
  homeUpgradeById,
} from "./Home.js";
import type { HomeUpgradeId } from "./Home.js";
import { dealMayor, mayorFromJson, mayorToJson } from "./Mayor.js";
import type { MayorProfile } from "./Mayor.js";
import {
  LAYOUT_TILE_IDS, foundingSeed, generateLayout, layoutSignature,
  legacyLayout, moveSeed, sanitizeLayout,
} from "./TownLayout.js";
import type { TownLayoutData } from "./TownLayout.js";
import { Blacksmith } from "./Blacksmith.js";
import { TownClock } from "./TownTime.js";
import type { TownPhase } from "./TownTime.js";

/**
 * The town, persistent across characters and runs. One JSON document
 * (town.json in Java; the Storage seam's town document on the web)
 * holds everything that outlives a character:
 *
 * - Rose's finite stock and till. Buying depletes, selling adds --
 *   across characters. Better stock arrives as one-time shipments
 *   when the town's best-ever boss count crosses thresholds (the
 *   old per-character merchant tiers, made persistent). Every 2
 *   completed runs OR 2 new characters, Rose RESTOCKS: all old
 *   stock is cleared (including anything sold to her -- she ships
 *   it out of town) and an all-new finite stock is shuffled in
 *   from the tier-unlocked pool, misc/consumables included. Her
 *   till is preserved. Erika's inn food refreshes at the same
 *   time. See docs/ITEMS.md.
 * - Elior's bank: a one-time 5 gp account (once ever, not per
 *   character), the stored balance as individual coins, and his
 *   conversion reserve. Conversion itself needs no account.
 * - Erika's inn room storage. Access is 2 gp per character for
 *   that character's lifetime (flag on the .char); the stored items
 *   themselves persist across deaths.
 * - Each NPC's life, current HP, and opinion of "you" -- opinion
 *   persists across characters, because they know. Low opinion means
 *   higher prices and fees and worse sell-back.
 * - Town history: who has been seen, who died, how many bosses
 *   the town has watched fall. Fuel for fourth-wall dialogue.
 *
 * Killing an NPC is permanent: their services and store are gone
 * until the player deletes town.json (documented in the README --
 * that file IS the town). A corrupt town document is backed up
 * (Storage.backupCorrupt) and a fresh town starts, never silently
 * wiped.
 *
 * The tile exploration loop and the NPC service screens (bank, inn,
 * Ali, Mousey, steal/attack/defuse, loot taking) live in Game, as
 * in Java; this class is the persistent state they operate on.
 */

/** Loot pool for one tile (Java nested class Town.LootPool). */
export class LootPool {
  readonly items: string[] = [];
  coins: Coins = new Coins();

  isEmpty(): boolean {
    return this.items.length === 0 && this.coins.isEmpty();
  }
}

/** One gravestone: random old stones + memorials for the fallen. */
export class Gravestone {
  readonly name: string;
  readonly epitaph: string;
  readonly memorial: boolean;

  constructor(name: string, epitaph: string, memorial: boolean) {
    this.name = name;
    this.epitaph = epitaph;
    this.memorial = memorial;
  }
}

/** Per-NPC persistent state (Java nested class Town.NpcState). */
export class NpcState {
  alive = true;
  opinion = 0;
  currentHp: number;
  /**
   * Erika's paladin resources remaining (-1 = full). Same rules
   * as player paladins; persist across fights, restore when she
   * rests (run ends / character death, like her HP).
   */
  layOnHandsPool = -1;
  smiteUses = -1;
  greaterSmiteUses = -1;
  /**
   * Conversation state (v4): total talks, talks per character
   * name, topics discussed ("character|TOPIC") and kind/rude
   * follow-ups already used ("character|TOPIC|TONE", the
   * anti-farm record). Absent in older towns; defaults empty.
   */
  dialogueVisits = 0;
  dialogueVisitsBy: Map<string, number> = new Map();
  dialogueTopicsDone: string[] = [];
  dialogueOpinionSeen: string[] = [];

  constructor(maxHp: number) {
    this.currentHp = maxHp;
  }
}

type JsonObject = Record<string, unknown>;

export class Town {
  /**
   * Save format version. v2: NPC class/gear upgrade (Erika the
   * Paladin, geared NPCs). Class and gear live in the TownNpc enum,
   * not the save, so a v1 town migrates by simply loading: stock,
   * opinions, deaths, and loot pools are untouched, dead NPCs stay
   * dead, and living NPCs pick up the new sheet (current HP clamped
   * to the new maximum).
   *
   * v5: bounty-board quests + Skye the Recovery Broker. Older towns
   * load with a fresh board, Skye alive (absent NPC state defaults
   * alive), and one potion on their blanket; everything else is
   * untouched. See docs/QUESTS.md.
   *
   * v6: adventuring gear + Rose restock + inn food. Older towns
   * load with restock counters at zero and a fresh inn menu;
   * Rose's existing shelves are untouched until the first
   * restock trigger (2 runs or 2 new characters from then on).
   *
   * v7: town animals (Major the alley cat + one rotating guest,
   * affection per character) and rooftop search state (one
   * finite find per roof per restock cycle). Older towns load
   * with Major in the alley, a seeded guest, and unsearched
   * roofs; everything else is untouched.
   *
   * v8 (0.5.0 part A): seed-randomized layout + description
   * variants, Mayor Liefling (dealt race/class), house plot /
   * home ownership + upgrades + crops, soft town time, Major
   * anchored in the alley with 1-2 wandering guests, feeding.
   * MIGRATION IS OPT-IN: a pre-v8 town loads exactly as it was
   * (legacy layout, new tiles unreachable) with
   * featuresUpdated=false; the main menu offers the one-time
   * "update town features" soft regeneration (non-blocking,
   * ignorable, old saves only). Accepting touches ONLY layout,
   * descriptions, and the new tiles -- NPC memory/opinion/
   * stock/bank/storage/graveyard/home are preserved. Fresh
   * towns are born updated and never see the option.
   *
   * v9: Ben the Blacksmith and his forge. A post-0.5.0 (v8)
   * town loads with ONLY the forge added -- sanitizeLayout
   * synthesizes its position, every other layout position is
   * byte-identical -- and pendingForgeNotice set so the player
   * is told Ben has set up shop. A pre-0.5.0 town still loads
   * legacy with the forge parked and unreachable; accepting
   * updateTownFeatures regenerates the layout including the
   * forge (its return text announces him). Fresh towns are
   * born with the forge and no notice. Ben's stock is always
   * in stock (Blacksmith.STOCK, no counts); ben_till and
   * pending_forge_notice persist, absent in older saves.
   */
  static readonly VERSION = 9;
  static readonly BANK_ACCOUNT_FEE_COPPER = 500; // 5 gp access, per character
  static readonly INN_ROOM_FEE_COPPER = 200; // 2 gp, per character

  /** Shipments by tier: item name -> quantity delivered, once. */
  private static readonly SHIPMENTS: [string, number][][] = [
    // Tier 1: opening stock. Basics, finite.
    [["Lesser Potion of Healing", 10], ["Lesser Potion of Mana", 10],
      ["Bottle of Cheap Wine", 3],
      ["Dagger", 3], ["Shortsword", 2], ["Leather Breastplate", 1],
      ["Leather Greaves", 1], ["Leather Helmet", 1], ["Wooden Buckler", 2],
      ["Rations", 6], ["Torch", 6], ["Candle", 4], ["Bedroll", 2],
      ["Hempen Rope", 2], ["Crowbar", 1], ["Chalk", 3],
      ["Ball Bearings", 2], ["Caltrops", 2], ["Oil Flask", 4],
      ["Waterskin", 2], ["Cheese Wedge", 4]],
    // Tier 2: after the town's first boss falls.
    [["Small Potion of Healing", 10], ["Lesser Potion of Healing", 10],
      ["Small Potion of Mana", 5], ["Longsword", 1], ["Mace", 1],
      ["Leather Pauldrons", 1], ["Leather Gloves", 1], ["Leather Boots", 1],
      ["Leather Buckler", 1],
      ["Healer's Kit", 2], ["Thieves' Tools", 1], ["Hooded Lantern", 1],
      ["Holy Water", 2], ["Acid Vial", 2], ["Grappling Hook", 1],
      ["Steel Mirror", 1], ["Tent", 1], ["Handaxe", 1]],
    // Tier 3: after the second boss.
    [["Potion of Healing", 5], ["Small Potion of Healing", 5],
      ["Studded Leather Breastplate", 1], ["Studded Leather Greaves", 1],
      ["Studded Leather Helmet", 1], ["Iron Buckler", 1],
      ["Wooden Kite Shield", 1], ["Light Hammer", 1], ["Quarterstaff", 1],
      ["Antitoxin", 2], ["Alchemist's Fire", 2], ["Battleaxe", 1],
      ["Rapier", 1], ["Herbalism Kit", 1], ["Fishing Tackle", 1]],
    // Tier 4: after the third boss. Still not endgame.
    [["Large Potion of Healing", 5], ["Potion of Healing", 5],
      ["Longsword+1", 1], ["Iron Breastplate", 1], ["Iron Greaves", 1],
      ["Iron Helmet", 1], ["Leather Kite Shield", 1],
      ["Studded Leather Boots", 1],
      ["Basic Poison", 1], ["Navigator's Tools", 1], ["Greataxe", 1],
      ["Light Crossbow", 1], ["Antitoxin", 2]],
  ];
  static readonly MAX_TIER = Town.SHIPMENTS.length;

  private static readonly TIER_HINTS: string[] = [
    "\"That's the lot, {name}. Shelves turn over every couple of runs "
    + "-- or a couple of new faces. Kill a boss and I'll order in the good stock.\"",
    "\"Better, eh, {name}? One boss down. Another and I'll show you what I keep in the back.\"",
    "\"One more boss, {name}, and you get the top shelf. Mind you don't die first. "
    + "Again.\"",
    "\"Top shelf, {name}. Anything finer than this, you'll have to pry off something dead.\"",
  ];

  /**
   * Town name a word seed asked for (`?seed=Meadowhelm`), set by
   * the entry point before the town first loads. Used only when a
   * fresh town is created -- no stored town yet, or right after a
   * town reset deletes it. An existing town keeps its name
   * forever; a seed never renames it. Null (the default, and every
   * numeric seed) means the generated name stands.
   */
  private static seedTownName: string | null = null;

  /** Record (or clear, with null) the word seed's town name. */
  static setSeedTownName(name: string | null): void {
    Town.seedTownName = name;
  }

  /**
   * Chosen once at town creation -- the word seed's name when one
   * was given, otherwise generated; persisted, never renamed.
   */
  name: string = Town.seedTownName ?? TownName.generate();

  // Rose's shop.
  readonly roseStock: Map<string, number> = new Map();
  /**
   * Most of each listing Rose has ever held at once (the denominator
   * in "(7/10 in stock)"). Shipments and sell-backs raise it when
   * stock passes the old peak, so the fraction never exceeds 1.
   */
  readonly roseStockMax: Map<string, number> = new Map();
  roseTill: Coins = new Coins(100, 50, 10, 20, 0);
  /** Highest shipment tier delivered (1-based). */
  shipmentsDelivered = 0;

  // Elior's bank.
  bankAccountOpen = false;
  bankBalance: Coins = new Coins();
  /**
   * Bank interest paid while delving, not yet announced on return
   * to town (copper). Persisted so a death or quit cannot lose
   * or double the notice; the interest itself is already in the
   * balance. See docs/QUESTS.md.
   */
  pendingBankInterestCopper = 0;
  /** Elior's own coin stock, swapped against for conversions/change. */
  bankReserve: Coins = new Coins(500, 200, 50, 50, 5);

  // Rose restock cadence (v6): completed runs and new characters
  // since the last restock. Either counter reaching 2 triggers a
  // full shelf turnover (see restockRose) and resets both.
  runsSinceRestock = 0;
  newCharactersSinceRestock = 0;
  /** Total restocks this town has seen (dialogue/flavor). */
  restockCount = 0;
  /** A restock happened that nobody has been told about yet. */
  pendingRestockNotice = false;

  // Erika's inn.
  readonly innStorage: string[] = [];
  innTill: Coins = new Coins(50, 20, 4, 5, 0);
  /** Finite inn menu stock (food/drink name -> quantity). */
  readonly innFoodStock: Map<string, number> = new Map();
  readonly innFoodStockMax: Map<string, number> = new Map();
  /** Ali's finite spell scrolls (spell name -> count) and till. */
  readonly aliStock: Map<string, number> = new Map();
  /** Ali's version of roseStockMax, per spell scroll. */
  readonly aliStockMax: Map<string, number> = new Map();
  aliTill: Coins = new Coins(50, 30, 5, 10, 0);
  aliShipmentsDelivered = 0;
  /** Mousey's donation box: church healing payments land here. */
  churchTill: Coins = new Coins(100, 40, 5, 5, 0);

  /**
   * Lamp the wandering drunk: where he is, what he's doing, and the
   * few coins to his name. All persist across characters and
   * deaths, like everything else in town.json.
   */
  lampTileId = "square";
  /** 0 mumbling, 1 asleep, 2 singing. Rerolled when he moves. */
  lampMood = 0;
  lampCoins: Coins = new Coins(23, 4, 0, 0, 0);
  // Bounty board (v5): postings, accepted quests, completions per
  // template (diminishing opinion), board seed serial, capped
  // small-opinion records ("source|npc|character").
  readonly questBoard: Quests.Quest[] = [];
  readonly activeQuests: Quests.Quest[] = [];
  readonly questCompletions: Map<string, number> = new Map();
  questSerial = 0;
  readonly smallOpinionSeen: string[] = [];
  // Skye the Recovery Broker (v5): finite blanket stock, whose it
  // was, and their till (finder's-fee coins land here).
  readonly skyeStock: string[] = ["Lesser Potion of Healing"];
  /** Parallel provenance: who each item was recovered from ("" = Skye's own). */
  readonly skyeStockSources: string[] = [""];
  skyeStockFrom = "";
  skyeTill: Coins = new Coins(40, 20, 2, 10, 0);
  /** Coins players have given Lamp, ever. He remembers. */
  lampGifts = 0;

  // Town animals (v7): Major + one rotating guest. See Animals.ts.
  /** Rotation serial; seeded picks key off town name + serial. */
  animalSerial = 0;
  /** Town steps since the last time-based rotation. */
  animalSteps = 0;
  readonly activeAnimals: { id: string; tileId: string }[] = [];
  /** animal id -> character name -> affection points. */
  readonly animalAffection: Map<string, Map<string, number>> = new Map();
  /** "animal|character" -> animalSerial when affection last rose. */
  readonly animalAffectionSerial: Map<string, number> = new Map();
  /** Rotation news nobody has been told yet ("" = none). */
  pendingAnimalNotice = "";
  /** Most recent guest, so rotation never repeats them at once. */
  lastAnimalGuestId = "";
  /**
   * Rooftop search (v7): roof tile id -> restockCount cycle in
   * which it was last searched. A roof yields one finite find
   * per cycle; Rose's restock (2 runs / 2 new characters)
   * refreshes every roof. See searchRooftop.
   */
  readonly rooftopSearchedCycle: Map<string, number> = new Map();

  /**
   * Loot pools by tile id: everything a dead NPC had -- gear, coins,
   * store stock and till, vault contents, inn storage -- lands here
   * and stays, across characters and deaths, until a player chooses
   * to take it piece by piece. Nothing is auto-looted.
   */
  readonly lootPools: Map<string, LootPool> = new Map();

  lootPool(tileId: string): LootPool {
    let pool = this.lootPools.get(tileId);
    if (pool === undefined) {
      pool = new LootPool();
      this.lootPools.set(tileId, pool);
    }
    return pool;
  }

  // NPC state, keyed by TownNpc name.
  readonly npcs: Map<string, NpcState> = new Map();

  // History the town remembers.
  readonly charactersSeen: string[] = [];
  lastCharacterName = "";
  lastDeathName = "";
  deaths = 0;

  /**
   * Church graveyard stones, persisted in town.json. Random stones
   * are generated once per town; every permadeath (and every town
   * NPC killed) appends a memorial stone. Town reset clears both
   * and regenerates the random set.
   */
  readonly gravestones: Gravestone[] = [];
  /** Best bosses-beaten count of any character the town has seen. */
  townBossesBeaten = 0;

  // ---- 0.5.0 part A (v8) --------------------------------------
  /**
   * Dealt layout (positions + description variants), generated
   * once from the town name and persisted. Pre-v8 saves load
   * with the legacy layout until the feature update is accepted.
   */
  layout: TownLayoutData = generateLayout(foundingSeed(this.name));
  /**
   * True once the town has 0.5.0 features (fresh towns: born
   * true; migrated towns: after the main-menu update option).
   */
  featuresUpdated = true;
  /** Mayor Liefling's dealt profile (race/class reroll per move). */
  mayorProfile: MayorProfile = dealMayor(this.name + "|0");
  /** The mayor's till: house/upgrades payments land here. */
  mayorTill: Coins = new Coins(50, 30, 5, 20, 0);
  /** House ownership/upgrades/storage/crops (see Home.ts). */
  home: HomeState = new HomeState();
  /** Soft town time (see TownTime.ts). Nothing ever closes. */
  clock: TownClock = new TownClock();
  /** "animal|character" -> serial when feeding last raised affection. */
  readonly animalFeedSerial: Map<string, number> = new Map();
  /** character -> total Mousey opinion gained from feeding (cap). */
  readonly animalFeedOpinion: Map<string, number> = new Map();
  /** "character" -> serial when feeding last raised Mousey opinion. */
  readonly animalFeedOpinionSerial: Map<string, number> = new Map();

  // ---- v9: Ben the Blacksmith ----------------------------------
  /** Ben's till: forge sales/refining land here, buybacks pay out. */
  benTill: Coins = new Coins(200, 100, 20, 50, 2);
  /**
   * The forge was newly added to an existing town (v8 -> v9
   * load) and nobody has been told yet. Game shows the notice
   * once and clears it. Fresh towns and pre-0.5.0 towns (forge
   * arrives via updateTownFeatures, whose text announces him)
   * never set it.
   */
  pendingForgeNotice = false;

  constructor() {
    for (const npc of TownNpc.values()) {
      this.npcs.set(npc.name, new NpcState(npc.maxHp));
    }
    this.deliverShipmentsUpTo(1);
    this.deliverAliShipmentsUpTo(1);
    this.refreshInnFood();
    Quests.ensureBoard(this);
    this.ensureAnimals();
    this.gravestones.push(...Town.randomGravestones(this.name));
    this.applyLayoutAndMayor();
  }

  /** Push this town's layout + mayor deal onto the static map/NPC. */
  applyLayoutAndMayor(): void {
    TownMap.applyLayout(this.layout);
    TownNpc.LIEFLING.applyMayorProfile(this.mayorProfile);
    const mayorState = this.npcs.get(TownNpc.LIEFLING.name);
    if (mayorState != null && mayorState.alive) {
      mayorState.currentHp = Math.min(
        mayorState.currentHp, TownNpc.LIEFLING.maxHp);
    }
  }

  /** Java String.hashCode (32-bit, over UTF-16 code units). */
  private static javaHashCode(text: string): number {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
    }
    return hash;
  }

  /** Seeded random old stones for a fresh town. */
  static randomGravestones(townName: string): Gravestone[] {
    const first = ["Bram", "Odessa", "Fenwick", "Marla", "Tobias", "Ines",
      "Corin", "Alba", "Rurik", "Selma", "Hob", "Verity"];
    const last = ["Thistledown", "Marsh", "Underbough", "Fenner", "Galloway",
      "Rook", "Holloway", "Bramble", "Sorn", "Millow"];
    const epitaphs = [
      "Went downstairs. Came back up. Mostly.",
      "Beloved. Stubborn. Right about the well.",
      "She kept the gate. The gate keeps her.",
      "Third time lucky was not.",
      "He owed everyone money and everyone forgave him.",
      "Resting. Do not knock.",
      "She read the warnings. All of them. Twice.",
      "A good neighbor, a terrible delver.",
      "The dungeon sends its regards.",
      "Gone to see what's down there."];
    // Java: new Random(townName.hashCode() * 31L + 7)
    const random = new JavaRandom(BigInt(Town.javaHashCode(townName)) * 31n + 7n);
    const stones: Gravestone[] = [];
    const used = new Set<string>();
    while (stones.length < 6) {
      const name = first[random.nextInt(first.length)] + " "
        + last[random.nextInt(last.length)];
      if (!used.has(name)) {
        used.add(name);
        stones.push(new Gravestone(name,
          epitaphs[random.nextInt(epitaphs.length)], false));
      }
    }
    return stones;
  }

  /** Append a memorial stone for a fallen character or town NPC. */
  addMemorial(name: string, epitaph: string): void {
    this.gravestones.push(new Gravestone(name, epitaph, true));
  }

  /** Most recent memorial stone, or null. */
  newestMemorial(): Gravestone | null {
    for (let i = this.gravestones.length - 1; i >= 0; i--) {
      if (this.gravestones[i].memorial) {
        return this.gravestones[i];
      }
    }
    return null;
  }

  // ------------------------------------------------------------------
  // NPC state and opinion
  // ------------------------------------------------------------------

  state(npc: TownNpc): NpcState {
    return this.npcs.get(npc.name) as NpcState;
  }

  alive(npc: TownNpc): boolean {
    return this.state(npc).alive;
  }

  opinion(npc: TownNpc): number {
    return this.state(npc).opinion;
  }

  /** Record a conversation opening; returns this character's visit count. */
  noteDialogueVisit(npc: TownNpc, characterName: string): number {
    const state = this.state(npc);
    state.dialogueVisits++;
    const visits = (state.dialogueVisitsBy.get(characterName) ?? 0) + 1;
    state.dialogueVisitsBy.set(characterName, visits);
    return visits;
  }

  /** Conversations this character has had with this NPC. */
  dialogueVisitsFor(npc: TownNpc, characterName: string): number {
    return this.state(npc).dialogueVisitsBy.get(characterName) ?? 0;
  }

  adjustOpinion(npc: TownNpc, delta: number): void {
    const state = this.state(npc);
    state.opinion = Math.max(-100, Math.min(100, state.opinion + delta));
  }

  static opinionLabel(opinion: number): string {
    if (opinion >= 20) {
      return "fond of you";
    }
    if (opinion >= 0) {
      return "neutral";
    }
    if (opinion >= -19) {
      return "wary of you";
    }
    if (opinion >= -49) {
      return "hostile to you";
    }
    return "furious with you";
  }

  /**
   * Price multiplier from opinion: fond -5%, neutral list price,
   * wary +10%, hostile +25%, furious +50%. Applies to Rose's prices
   * and to bank/inn fees.
   */
  priceMultiplier(npc: TownNpc): number {
    const opinion = this.opinion(npc);
    if (opinion >= 20) {
      return 0.95;
    }
    if (opinion >= 0) {
      return 1.0;
    }
    if (opinion >= -19) {
      return 1.10;
    }
    if (opinion >= -49) {
      return 1.25;
    }
    return 1.50;
  }

  /** Sell-back fraction of value: 50% at neutral, worse when disliked. */
  sellFraction(npc: TownNpc): number {
    const opinion = this.opinion(npc);
    if (opinion >= 20) {
      return 0.55;
    }
    if (opinion >= 0) {
      return 0.50;
    }
    if (opinion >= -19) {
      return 0.45;
    }
    if (opinion >= -49) {
      return 0.35;
    }
    return 0.25;
  }

  buyPriceCopper(item: Item): number {
    return Math.max(1, Math.ceil(Money.priceCopper(item) * this.priceMultiplier(TownNpc.ROSE) - 1e-9));
  }

  sellPriceCopper(item: Item): number {
    return Math.max(1, Math.floor(Money.priceCopper(item) * this.sellFraction(TownNpc.ROSE) + 1e-9));
  }

  feeCopper(npc: TownNpc, baseCopper: number): number {
    return Math.max(1, Math.ceil(baseCopper * this.priceMultiplier(npc) - 1e-9));
  }

  // ------------------------------------------------------------------
  // Rose's finite stock and shipments
  // ------------------------------------------------------------------

  /** Deliver any shipments the town's boss count has earned. */
  deliverShipmentsUpTo(tier: number): void {
    const target = Math.max(1, Math.min(Town.MAX_TIER, tier));
    while (this.shipmentsDelivered < target) {
      this.shipmentsDelivered++;
      for (const entry of Town.SHIPMENTS[this.shipmentsDelivered - 1]) {
        const name = entry[0];
        const quantity = entry[1];
        this.roseStock.set(name, (this.roseStock.get(name) ?? 0) + quantity);
        Town.noteStockPeak(this.roseStock, this.roseStockMax, name);
      }
    }
  }

  private static readonly ALI_SHIPMENTS: string[][] = [
    ["Fire Bolt", "Eldritch Blast", "Sacred Flame", "Produce Flame", "Vicious Mockery",
      "Ray of Frost", "Light", "Cure Wounds", "Healing Word", "Magic Missile",
      "Shield", "Mage Armor", "Guiding Bolt", "Thunderwave", "Hunter's Mark",
      "Hex"],
    ["Scorching Ray", "Hold Person", "Prayer of Healing", "Moonbeam", "Cure Wounds",
      "Magic Missile"],
    ["Fireball", "Lightning Bolt", "Mass Healing Word"],
    ["Fireball", "Hold Person", "Scorching Ray"],
  ];

  deliverAliShipmentsUpTo(tier: number): void {
    const target = Math.max(1, Math.min(Town.ALI_SHIPMENTS.length, tier));
    while (this.aliShipmentsDelivered < target) {
      this.aliShipmentsDelivered++;
      for (const spell of Town.ALI_SHIPMENTS[this.aliShipmentsDelivered - 1]) {
        this.aliStock.set(spell, (this.aliStock.get(spell) ?? 0) + 1);
        Town.noteStockPeak(this.aliStock, this.aliStockMax, spell);
      }
    }
  }

  /** Note a character's progress; may trigger a shipment. True if one arrived. */
  noteBossesBeaten(bossesBeaten: number): boolean {
    if (bossesBeaten <= this.townBossesBeaten) {
      return false;
    }
    this.townBossesBeaten = bossesBeaten;
    const before = this.shipmentsDelivered;
    this.deliverShipmentsUpTo(1 + bossesBeaten);
    this.deliverAliShipmentsUpTo(1 + bossesBeaten);
    // Boss milestone: unaccepted postings reroll at the new scale.
    Quests.refreshBoard(this);
    return this.shipmentsDelivered > before;
  }

  tierHint(character: Character): string {
    const tier = Math.max(1, Math.min(Town.MAX_TIER, this.shipmentsDelivered));
    return Town.TIER_HINTS[tier - 1].replaceAll("{name}", character.name);
  }

  // ------------------------------------------------------------------
  // Rose restock (v6): every 2 runs OR 2 new characters
  // ------------------------------------------------------------------

  /** Restock trigger threshold for both counters. */
  static readonly RESTOCK_EVERY = 2;

  /**
   * Non-gear restock pool by unlock tier: [name, minQty, maxQty].
   * Gear (food, light, tools, thrown, new weapons) joins from
   * Gear.vendorGear(tier) with quantities by kind. Cumulative:
   * a tier-3 restock can still stock tier-1 basics.
   */
  private static readonly RESTOCK_POOL: [string, number, number][][] = [
    // Tier 1
    [["Lesser Potion of Healing", 5, 10], ["Lesser Potion of Mana", 3, 8],
      ["Bottle of Cheap Wine", 1, 3], ["Dagger", 1, 3], ["Shortsword", 1, 2],
      ["Leather Breastplate", 1, 1], ["Leather Greaves", 1, 1],
      ["Leather Helmet", 1, 1], ["Leather Gloves", 1, 1],
      ["Leather Boots", 1, 1], ["Wooden Buckler", 1, 2],
      ["Quarterstaff", 1, 1], ["Spear", 1, 1]],
    // Tier 2
    [["Small Potion of Healing", 5, 10], ["Small Potion of Mana", 3, 5],
      ["Longsword", 1, 1], ["Mace", 1, 1], ["Leather Pauldrons", 1, 1],
      ["Leather Buckler", 1, 1], ["Leather Heater Shield", 1, 1],
      ["Studded Leather Gloves", 1, 1], ["Studded Leather Boots", 1, 1]],
    // Tier 3
    [["Potion of Healing", 3, 5], ["Studded Leather Breastplate", 1, 1],
      ["Studded Leather Greaves", 1, 1], ["Studded Leather Helmet", 1, 1],
      ["Iron Buckler", 1, 1], ["Wooden Kite Shield", 1, 1],
      ["Light Hammer", 1, 1], ["Shortsword+1", 1, 1]],
    // Tier 4
    [["Large Potion of Healing", 3, 5], ["Greater Potion of Healing", 1, 2],
      ["Longsword+1", 1, 1], ["Iron Breastplate", 1, 1],
      ["Iron Greaves", 1, 1], ["Iron Helmet", 1, 1],
      ["Leather Kite Shield", 1, 1], ["Studded Leather Boots", 1, 1]],
  ];

  /** Quantity range for a gear listing in a restock, by kind. */
  private static gearRestockQty(def: Gear.Def): [number, number] {
    switch (def.kind) {
      case "food": case "drink": return [3, 8];
      case "light": case "oil": return [3, 6];
      case "thrown": case "hindrance": case "net": return [1, 3];
      case "chalk": return [2, 4];
      default: return [1, 1]; // tools, rest, weapons, cures
    }
  }

  /**
   * Check the restock counters; on trigger, turn Rose's shelves
   * over and refresh Erika's inn food. Returns true if a restock
   * happened. Counters reset either way once the threshold hits,
   * even if Rose is dead (her shop stays gone; the inn still
   * refreshes while Erika lives).
   */
  maybeRestock(): boolean {
    if (this.runsSinceRestock < Town.RESTOCK_EVERY
      && this.newCharactersSinceRestock < Town.RESTOCK_EVERY) {
      return false;
    }
    this.runsSinceRestock = 0;
    this.newCharactersSinceRestock = 0;
    this.restockCount++;
    if (this.alive(TownNpc.ROSE)) {
      this.restockRose();
      this.pendingRestockNotice = true;
    }
    if (this.alive(TownNpc.ERIKA)) {
      this.refreshInnFood();
    }
    return true;
  }

  /**
   * All-new finite stock: EVERY old listing is cleared first --
   * unsold shipments, leftovers, and anything players sold to
   * Rose (she ships buy-backs out of town; documented in
   * docs/ITEMS.md). Her till is untouched. The new shelves are
   * shuffled from the tier-unlocked pool (shipmentsDelivered):
   * guaranteed healing potions, rations, and torches, plus a
   * random spread of gear, consumables, weapons, and armor.
   */
  restockRose(): void {
    const tier = Math.max(1, Math.min(Town.MAX_TIER, this.shipmentsDelivered));
    this.roseStock.clear();
    this.roseStockMax.clear();

    const pool: [string, number, number][] = [];
    for (let t = 0; t < tier; t++) {
      pool.push(...Town.RESTOCK_POOL[t]);
    }
    for (const def of Gear.vendorGear(tier)) {
      if (def.name === "Fresh Fish" || def.name === "Hearty Stew") {
        continue; // inn/caught food, not shelf stock
      }
      const [min, max] = Town.gearRestockQty(def);
      pool.push([def.name, min, max]);
    }

    const stock = (name: string, min: number, max: number): void => {
      const qty = min + Rng.nextInt(max - min + 1);
      this.roseStock.set(name, (this.roseStock.get(name) ?? 0) + qty);
      Town.noteStockPeak(this.roseStock, this.roseStockMax, name);
    };

    // Guaranteed basics so a restock never strands a delver.
    const potion = ["Lesser Potion of Healing", "Small Potion of Healing",
      "Potion of Healing", "Large Potion of Healing"][tier - 1];
    stock(potion, 5, 10);
    stock("Rations", 4, 8);
    stock("Torch", 3, 6);

    // Shuffle the rest of the pool and take a finite spread.
    const shuffled = pool.filter((entry) => entry[0] !== potion
      && entry[0] !== "Rations" && entry[0] !== "Torch");
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Rng.nextInt(i + 1);
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }
    const listings = Math.min(shuffled.length, 11 + tier * 2);
    for (let i = 0; i < listings; i++) {
      stock(shuffled[i][0], shuffled[i][1], shuffled[i][2]);
    }
  }

  /** Rose's announcement line for a fresh restock. */
  restockAnnouncement(characterName: string): string {
    return "\"New stock, " + characterName + ". Old shelves went out "
      + "with the caravan -- everything you sold me too, so don't go "
      + "looking for it. What you see is what's here, and when it's "
      + "gone it's gone until the next turnover.\"";
  }

  // ------------------------------------------------------------------
  // Erika's inn food: finite menu, refreshed with Rose's restock
  // ------------------------------------------------------------------

  /**
   * Small refresh: the old menu is cleared and a fresh finite
   * spread is cooked up. Stew and pie are always on; the rest
   * of the menu is a coin flip each, 2-5 servings.
   */
  refreshInnFood(): void {
    this.innFoodStock.clear();
    this.innFoodStockMax.clear();
    for (const name of Gear.INN_FOOD) {
      const always = name === "Hearty Stew" || name === "Meat Pie";
      if (!always && Rng.nextInt(100) >= 65) {
        continue;
      }
      const qty = 2 + Rng.nextInt(4);
      this.innFoodStock.set(name, qty);
      Town.noteStockPeak(this.innFoodStock, this.innFoodStockMax, name);
    }
  }

  innFoodNames(): string[] {
    return [...this.innFoodStock.keys()]
      .filter((name) => (this.innFoodStock.get(name) ?? 0) > 0);
  }

  innFoodQuantity(itemName: string): number {
    return this.innFoodStock.get(itemName) ?? 0;
  }

  innFoodNotation(itemName: string): string {
    return Town.notation(this.innFoodQuantity(itemName),
      this.innFoodStockMax.get(itemName) ?? this.innFoodQuantity(itemName));
  }

  /** Inn menu price: list value scaled by Erika's opinion. */
  innFoodPriceCopper(item: Item): number {
    return Math.max(1, Math.ceil(Money.priceCopper(item)
      * this.priceMultiplier(TownNpc.ERIKA) - 1e-9));
  }

  /** Buy one serving off Erika's menu into the pack. */
  buyFromInn(character: Character, stockItem: Item): string {
    if (!this.alive(TownNpc.ERIKA)) {
      return "The inn is dark. Erika is gone, and so is the cooking.";
    }
    if (this.innFoodQuantity(stockItem.name) < 1) {
      return "\"All out of " + stockItem.name.toLowerCase() + ", "
        + character.name + ". The pot only stretches so far.\"";
    }
    const price = this.innFoodPriceCopper(stockItem);
    const purse = character.inventory.coins();
    if (purse.totalCopper() < price) {
      return "\"That's " + Money.describeCopper(price) + ", "
        + character.name + ". Come back when your purse agrees.\"";
    }
    const transaction = Coins.pay(purse, this.innTill, price);
    if (transaction == null) {
      return "\"I can't make change for that, " + character.name
        + ". Smaller coins, or see Elior about breaking them.\"";
    }
    character.inventory.setCoins(purse);
    character.inventory.items.push(stockItem.copy());
    this.innFoodStock.set(stockItem.name,
      (this.innFoodStock.get(stockItem.name) ?? 0) - 1);
    return "Erika serves up the " + stockItem.name + " for "
      + Money.describeCopper(price) + ". "
      + transaction.describe("You hand over") + " Purse: "
      + Money.describePurse(character.inventory)
      + ". ('use " + stockItem.name.toLowerCase() + "' to eat it.)";
  }

  // ------------------------------------------------------------------
  // Lamp, wandering
  // ------------------------------------------------------------------

  /**
   * Tiles Lamp drifts through, weighted: inn/square/alley most,
   * streets/well/market often, gate and church porch rarely. The
   * shop, bank, spell shop, and graveyard stay Lamp-free -- their
   * keepers shoo him out, and even Lamp respects the graveyard.
   * He never enters the dungeon.
   */
  private static readonly LAMP_TILES: Map<string, number> = new Map([
    ["inn", 3], ["square", 3], ["alley", 3], ["well", 2], ["market", 2],
    ["north-street", 2], ["south-street", 2], ["gate", 1], ["church", 1],
    // 0.5.0: garden bench yes, woods edge rarely, back alleys
    // sometimes; the mayor's hall shoos him out like the shops.
    ["flower-garden", 2], ["woods-edge", 1], ["house-plot", 1],
    ["shop-back-alley", 1], ["spell-shop-back-alley", 1],
  ]);

  lampHere(tileId: string): boolean {
    return this.alive(TownNpc.LAMP) && this.lampTileId === tileId;
  }

  /** Skye keeps the town gate tile (and the dungeon entrance room). */
  skyeHere(tileId: string): boolean {
    return this.alive(TownNpc.SKYE) && tileId === "gate";
  }

  /**
   * One step of Lamp's random walk, called as the player moves and
   * acts around town. Usually he stays put; sometimes he ambles to
   * an adjacent Lamp tile and his mood rerolls. True if he moved.
   */
  wanderLamp(): boolean {
    if (!this.alive(TownNpc.LAMP) || Rng.nextInt(100) >= 55) {
      return false;
    }
    const options: TownMap.Tile[] = [];
    for (const next of TownMap.exits(TownMap.byId(this.lampTileId)).values()) {
      const weight = Town.LAMP_TILES.get(next.id) ?? 0;
      for (let i = 0; i < weight; i++) {
        options.push(next);
      }
    }
    if (options.length === 0) {
      return false;
    }
    this.lampTileId = options[Rng.nextInt(options.length)].id;
    const mood = Rng.nextInt(100);
    this.lampMood = mood < 30 ? 1 : mood < 50 ? 2 : 0;
    return true;
  }

  /** How Lamp presents on this tile, for the tile description. */
  lampPresenceLine(): string {
    let where: string;
    switch (this.lampTileId) {
      case "well": where = "against the well"; break;
      case "inn": where = "by the inn door, where the warm air spills out"; break;
      case "alley": where = "among the alley crates"; break;
      case "market": where = "under a market stall awning"; break;
      case "church": where = "on the church steps"; break;
      case "gate": where = "by the gatepost, watching the stairs"; break;
      case "square": where = "on a square bench"; break;
      case "flower-garden": where = "on the garden bench, among the marigolds"; break;
      case "woods-edge": where = "against a tree at the woods edge"; break;
      case "house-plot": where = "by the house plot fence"; break;
      case "shop-back-alley":
      case "spell-shop-back-alley": where = "among the back-alley crates"; break;
      default: where = "against a street wall"; break;
    }
    switch (this.lampMood) {
      case 1:
        return "Lamp the Drunk is asleep " + where + ", bottle cradled like a lute.";
      case 2:
        return "Lamp the Drunk is singing " + where
          + ", cracked lute and all. It is almost in tune.";
      default:
        return "Lamp the Drunk is mumbling " + where
          + ", mid-conversation with nobody. Opinion of you: "
          + Town.opinionLabel(this.opinion(TownNpc.LAMP)) + ".";
    }
  }


  // ------------------------------------------------------------------
  // Town animals (v7) and rooftop search
  // ------------------------------------------------------------------

  /** Seeded pick in [0, bound) from a string key; no RNG consumed. */
  private seededPick(key: string, bound: number): number {
    return (Quests.hash32(key) >>> 0) % bound;
  }

  /**
   * Repair/anchor the animal roster: Major is ALWAYS in the
   * alley (exactly once, never wandering, never a guest), and
   * 1-2 guests wander elsewhere, never in the alley. Hand-edited
   * or pre-0.5.0 saves are repaired to that shape on load.
   */
  ensureAnimals(): void {
    const seen = new Set<string>();
    for (let i = this.activeAnimals.length - 1; i >= 0; i--) {
      const active = this.activeAnimals[i];
      if (animalById(active.id) == null || seen.has(active.id)) {
        this.activeAnimals.splice(i, 1);
      } else {
        seen.add(active.id);
      }
    }
    // Major: anchored. Any saved position is overridden.
    const majorIndex = this.activeAnimals.findIndex((a) => a.id === "major");
    if (majorIndex >= 0) {
      this.activeAnimals.splice(majorIndex, 1);
    }
    this.activeAnimals.unshift({ id: "major", tileId: "alley" });
    // Guests: 1-2, never in the alley/interiors, favorites only.
    const guests = this.activeAnimals.filter((a) => a.id !== "major");
    for (const guest of guests) {
      const def = animalById(guest.id) as AnimalDef;
      if (GUEST_FORBIDDEN_TILES.has(guest.tileId)
          || !this.featuresUpdated && guest.tileId !== "alley"
            && ["flower-garden", "woods-edge", "mayor-hall",
              "house-plot", "shop-back-alley",
              "spell-shop-back-alley", "blacksmith",
              "blacksmith-roof"].includes(guest.tileId)) {
        guest.tileId = this.guestHomeTile(def);
      }
    }
    while (this.activeAnimals.length > 3) {
      const guestIndex = this.activeAnimals.findIndex((a) => a.id !== "major");
      this.activeAnimals.splice(guestIndex, 1);
    }
    if (this.activeAnimals.length === 1) {
      // Nobody visiting: deal the founding guest(s) for this serial.
      for (const guest of this.pickGuests(this.lastAnimalGuestId)) {
        this.activeAnimals.push(
          { id: guest.id, tileId: this.guestHomeTile(guest) });
        this.lastAnimalGuestId = guest.id;
      }
    }
  }

  /** A guest's starting tile: first favorite they may actually use. */
  private guestHomeTile(def: AnimalDef): string {
    for (const tileId of def.favorites) {
      if (!GUEST_FORBIDDEN_TILES.has(tileId)
          && (this.featuresUpdated
            || !["flower-garden", "woods-edge", "mayor-hall",
              "house-plot", "shop-back-alley",
              "spell-shop-back-alley", "blacksmith",
              "blacksmith-roof"].includes(tileId))) {
        return tileId;
      }
    }
    return "square";
  }

  /**
   * Deal 1-2 guests for the current serial, seeded from town
   * name + serial, excluding Major (never in the pool) and,
   * where possible, the previous guest.
   */
  private pickGuests(excludeId: string): AnimalDef[] {
    const count = 1 + this.seededPick(
      this.name + "|animal-count|" + this.animalSerial, 2);
    const excluded = new Set(excludeId.split(","));
    const pool = GUEST_ANIMALS.filter((a) => !excluded.has(a.id));
    const guests: AnimalDef[] = [];
    let salt = 0;
    while (guests.length < count && guests.length < pool.length) {
      const pick = pool[this.seededPick(
        this.name + "|animal|" + this.animalSerial + "|" + salt,
        pool.length)];
      salt++;
      if (!guests.includes(pick)) {
        guests.push(pick);
      }
    }
    return guests;
  }

  /** Animals (def + where) currently on a tile. Major: alley, always. */
  animalsHere(tileId: string): { def: AnimalDef; tileId: string }[] {
    this.ensureAnimals();
    const out: { def: AnimalDef; tileId: string }[] = [];
    for (const active of this.activeAnimals) {
      if (active.tileId === tileId) {
        const def = animalById(active.id);
        if (def != null) {
          out.push({ def, tileId: active.tileId });
        }
      }
    }
    return out;
  }

  /** Presence line for one animal, seeded by serial + steps + phase. */
  animalPresenceLine(def: AnimalDef, characterName: string): string {
    const doing = def.doing[this.seededPick(
      this.name + "|doing|" + def.id + "|" + this.animalSerial
      + "|" + Math.trunc(this.animalSteps / 6), def.doing.length)];
    const affection = this.affectionFor(def.id, characterName);
    const phaseFlavor = this.clock.animalFlavor(def.species);
    return def.name + " the " + def.species + ", " + def.look + ", " + doing
      + ". ('pet " + def.name.toLowerCase() + "' or 'feed "
      + def.name.toLowerCase() + "' -- "
      + affectionLabel(affection) + ".)"
      + (phaseFlavor === "" ? "" : " " + phaseFlavor);
  }

  affectionFor(animalId: string, characterName: string): number {
    return this.animalAffection.get(animalId)?.get(characterName) ?? 0;
  }

  /** Consistent examine text (see Animals.examineAnimalText). */
  examineAnimal(def: AnimalDef, characterName: string): string {
    return examineAnimalText(def, this.affectionFor(def.id, characterName));
  }

  /** Affection ceiling: devoted is devoted; no infinite farming. */
  static readonly AFFECTION_CAP = 12;
  /** Mousey opinion from feeding: +1/serial/character, +10 lifetime. */
  static readonly FEED_OPINION_CAP = 10;

  private raiseAffection(animalId: string, characterName: string): number {
    const next = Math.min(Town.AFFECTION_CAP,
      this.affectionFor(animalId, characterName) + 1);
    let byCharacter = this.animalAffection.get(animalId);
    if (byCharacter === undefined) {
      byCharacter = new Map();
      this.animalAffection.set(animalId, byCharacter);
    }
    byCharacter.set(characterName, next);
    return next;
  }

  private findAnimalHere(query: string, tileId: string):
      { def: AnimalDef; tileId: string } | null {
    const here = this.animalsHere(tileId);
    const wanted = query.trim().toLowerCase().replace(/^the /, "");
    return here.find(({ def }) => wanted === ""
      || def.name.toLowerCase() === wanted || def.species === wanted)
      ?? null;
  }

  /**
   * Pet an animal here (by name, species, or bare "pet").
   * Affection rises at most once per animal per character per
   * rotation serial, so petting is for joy, not farming; the
   * lines still vary with affection tier. Major is always
   * pettable in the alley.
   */
  petAnimal(characterName: string, query: string, tileId: string): string {
    const found = this.findAnimalHere(query, tileId);
    if (found == null) {
      const here = this.animalsHere(tileId);
      return here.length === 0
        ? "No animal here to pet. Major is in the alley, always; the "
          + "town's other escapees could be anywhere with sun or crumbs."
        : "No " + (query.trim() || "animal") + " here -- "
          + here.map(({ def }) => def.name).join(" and ")
          + " would accept pets, though.";
    }
    const def = found.def;
    const key = def.id + "|" + characterName;
    let affection = this.affectionFor(def.id, characterName);
    let rose = false;
    if ((this.animalAffectionSerial.get(key) ?? -1) < this.animalSerial
        || affection === 0) {
      affection = this.raiseAffection(def.id, characterName);
      rose = true;
      this.animalAffectionSerial.set(key, this.animalSerial);
    }
    const line = def.petLines[affectionTier(affection)];
    return "You pet " + def.name + ". " + line
      + (rose ? " (" + def.name + " is " + affectionLabel(affection) + ".)" : "");
  }

  /**
   * Feed an animal here rations/food from the character's pack
   * (typed "feed major", "feed cat rations", button alike --
   * Game passes the query; an optional item name picks the food,
   * otherwise the first food item in the pack is used). One
   * item is consumed. Flavor + affection, anti-farm capped:
   *
   * - Affection +1 at most once per animal per character per
   *   rotation serial (separate from petting, so pet+feed can
   *   each count once), capped at AFFECTION_CAP. Feeding again
   *   in the same serial still consumes food and reads warmly,
   *   but gains nothing -- joy, not farming.
   * - Mousey, who feeds Major herself, approves: her opinion
   *   +1 at most once per character per rotation serial (any
   *   animal), and at most FEED_OPINION_CAP (+10) per character
   *   ever from feeding. Only while Mousey is alive.
   */
  feedAnimal(character: Character, query: string, tileId: string,
      itemName = ""): string {
    const found = this.findAnimalHere(query, tileId);
    if (found == null) {
      const here = this.animalsHere(tileId);
      return here.length === 0
        ? "No animal here to feed. Major is in the alley, always, "
          + "and he accepts rations with professional gratitude."
        : "No " + (query.trim() || "animal") + " here -- "
          + here.map(({ def }) => def.name).join(" and ")
          + " would accept a snack, though.";
    }
    const def = found.def;
    const wanted = itemName.trim().toLowerCase();
    const index = character.inventory.items.findIndex((item) =>
      Gear.isFood(item)
      && (wanted === "" || item.name.toLowerCase() === wanted
        || item.name.toLowerCase().includes(wanted)));
    if (index < 0) {
      return "You have no " + (wanted === "" ? "rations or food" : itemName)
        + " to feed " + def.name + ". Rose and Erika sell food; "
        + def.name + " will wait. Patiently. Mostly.";
    }
    const [food] = character.inventory.items.splice(index, 1);
    const key = def.id + "|" + character.name;
    let affection = this.affectionFor(def.id, character.name);
    let rose = false;
    if ((this.animalFeedSerial.get(key) ?? -1) < this.animalSerial
        || affection === 0) {
      affection = this.raiseAffection(def.id, character.name);
      rose = true;
      this.animalFeedSerial.set(key, this.animalSerial);
    }
    let mouseyNote = "";
    if (this.alive(TownNpc.MOUSEY)
        && (this.animalFeedOpinionSerial.get(character.name) ?? -1)
          < this.animalSerial
        && (this.animalFeedOpinion.get(character.name) ?? 0)
          < Town.FEED_OPINION_CAP) {
      this.animalFeedOpinionSerial.set(character.name, this.animalSerial);
      this.animalFeedOpinion.set(character.name,
        (this.animalFeedOpinion.get(character.name) ?? 0) + 1);
      this.adjustOpinion(TownNpc.MOUSEY, 1);
      mouseyNote = " Mousey, who feeds the town's animals herself, "
        + "approves. (Her opinion of you rises.)";
    }
    const line = def.feedLines[affectionTier(affection) >= 2 ? 1 : 0]
      .replaceAll("{food}", food.name.toLowerCase());
    return "You feed " + def.name + " the " + food.name.toLowerCase()
      + ". " + line
      + (rose ? " (" + def.name + " is " + affectionLabel(affection) + ".)" : "")
      + mouseyNote;
  }

  /**
   * Guests drift toward favorite spots as you move (seeded, no
   * RNG consumed, so Lamp's wander parity is untouched). Major
   * never drifts: the alley is his. Guests never enter the
   * alley or interiors; cats include rooftops, dogs don't.
   */
  wanderAnimals(): void {
    for (const active of this.activeAnimals) {
      if (active.id === "major") {
        active.tileId = "alley";
        continue;
      }
      const def = animalById(active.id);
      if (def == null) {
        continue;
      }
      const roll = this.seededPick(this.name + "|drift|" + def.id + "|"
        + this.animalSerial + "|" + this.animalSteps, 100);
      if (roll < 45) {
        const spots = def.favorites.filter((tileId) =>
          !GUEST_FORBIDDEN_TILES.has(tileId)
          && (this.featuresUpdated
            || !["flower-garden", "woods-edge", "mayor-hall",
              "house-plot", "shop-back-alley",
              "spell-shop-back-alley", "blacksmith",
              "blacksmith-roof"].includes(tileId)));
        if (spots.length > 0) {
          active.tileId = spots[this.seededPick(
            this.name + "|spot|" + def.id + "|" + this.animalSerial
            + "|" + this.animalSteps, spots.length)];
        }
      }
    }
  }

  /**
   * Town steps passing: soft time advances one tick, guests
   * drift, and every 18 steps the guest roster rotates. Game
   * already calls this on town moves/climbs, so time flows
   * without new wiring; coordinator may also call advanceTime.
   */
  tickAnimals(): void {
    this.clock.advance(1);
    this.animalSteps++;
    this.wanderAnimals();
    if (this.animalSteps >= 18) {
      this.animalSteps = 0;
      this.rotateAnimals();
    }
  }

  /**
   * One rotation: the guests are reclaimed by their owners and
   * 1-2 new escapees slip out (never Major -- he is anchored in
   * the alley and is not in the pool). Leaves a pending notice
   * for the next town scene.
   */
  rotateAnimals(): void {
    this.ensureAnimals();
    this.animalSerial++;
    const oldGuests = this.activeAnimals
      .filter((a) => a.id !== "major")
      .map((a) => animalById(a.id))
      .filter((def): def is AnimalDef => def != null);
    const next = this.pickGuests(oldGuests.length > 0
      ? oldGuests.map((g) => g.id).join(",") : this.lastAnimalGuestId);
    this.activeAnimals.length = 0;
    this.activeAnimals.push({ id: "major", tileId: "alley" });
    for (const guest of next) {
      this.activeAnimals.push(
        { id: guest.id, tileId: this.guestHomeTile(guest) });
      this.lastAnimalGuestId = guest.id;
    }
    const arrivals = next.map((g) => g.name + " the " + g.species)
      .join(" and ");
    this.pendingAnimalNotice = (oldGuests.length > 0
      ? oldGuests.map((g) => g.name + " the " + g.species
          + " was reclaimed by " + g.owner).join(", and ")
        + " -- and "
      : "")
      + arrivals + (next.length === 1 ? " has" : " have")
      + " slipped out to wander " + this.name + ". "
      + next.map((g) => g.name + " is " + g.personality + ".").join(" ")
      + " Major, in the alley as always, pretends not to care.";
  }

  /**
   * Search a rooftop: one finite find per roof per restock
   * cycle (seeded by town + roof + cycle). Bird-dropped coins,
   * a kid's forgotten small thing, or both. Re-searching the
   * same cycle finds only pigeons; Rose's restock refreshes.
   */
  searchRooftop(roofTileId: string, character: Character): string {
    const cycle = this.restockCount;
    if ((this.rooftopSearchedCycle.get(roofTileId) ?? -1) >= cycle
        && this.rooftopSearchedCycle.has(roofTileId)) {
      return "You search the gutters and shingles again: pigeon feathers, "
        + "a bottle cap, nothing the birds or kids have dropped since. "
        + "(Rooftops refill when Rose restocks -- every couple of runs.)";
    }
    this.rooftopSearchedCycle.set(roofTileId, cycle);
    const key = this.name + "|roof|" + roofTileId + "|" + cycle;
    const roll = this.seededPick(key, 100);
    const parts: string[] = [];
    if (roll < 70) {
      // Bird-dropped coins: exact small change, never a fortune.
      const copper = 3 + this.seededPick(key + "|cp", 16);
      const silver = this.seededPick(key + "|sp", 3);
      const coins = new Coins(copper, silver, 0, 0, 0);
      character.inventory.addCoins(coins);
      parts.push("in the gutter, bird-dropped coins glinting: "
        + coins.describe() + " (a magpie's savings, now yours)");
    }
    if (roll >= 40) {
      const kidThings = ["Cheese Wedge", "Dried Fruit", "Chalk",
        "Candle", "Ball Bearings", "Rations"];
      const name = kidThings[this.seededPick(key + "|kid", kidThings.length)];
      const item = Items.byName(name);
      if (item != null) {
        character.inventory.items.push(item.copy());
        parts.push("tucked behind the chimney, a kid's forgotten "
          + name.toLowerCase() + ", left by whoever's secret rooftop "
          + "fort this is");
      }
    }
    if (parts.length === 0) {
      return "You search the roof thoroughly: nests, feathers, one very "
        + "judgmental pigeon. Nothing dropped, nothing forgotten -- this "
        + "time. (Rooftops refill when Rose restocks.)";
    }
    return "Searching the rooftop, you find " + parts.join("; and ") + ".";
  }

  /** Stock listings with quantity > 0, in shelf order. */
  stockNames(): string[] {
    const names: string[] = [];
    for (const [name, quantity] of this.roseStock) {
      if (quantity > 0) {
        names.push(name);
      }
    }
    return names;
  }

  stockQuantity(itemName: string): number {
    return this.roseStock.get(itemName) ?? 0;
  }

  /** Every Rose listing ever stocked, sold-out ones included. */
  stockListings(): string[] {
    return [...this.roseStock.keys()];
  }

  private static noteStockPeak(stock: Map<string, number>,
    peaks: Map<string, number>, name: string): void {
    peaks.set(name, Math.max(peaks.get(name) ?? Number.MIN_SAFE_INTEGER,
      stock.get(name) ?? 0));
  }

  /**
   * "(7/10 in stock)" -- current over most-ever-held, so a listing
   * reads as availability, never as a quantity handed over. Sold
   * out says so: "(0/10 in stock -- sold out)".
   */
  stockNotation(itemName: string): string {
    return Town.notation(this.stockQuantity(itemName),
      this.roseStockMax.get(itemName) ?? this.stockQuantity(itemName));
  }

  /** Ali's scroll version of stockNotation. */
  aliStockNotation(spellName: string): string {
    const quantity = this.aliStock.get(spellName) ?? 0;
    return Town.notation(quantity, this.aliStockMax.get(spellName) ?? quantity);
  }

  private static notation(quantity: number, peak: number): string {
    const max = Math.max(peak, quantity);
    return "(" + quantity + "/" + max + " in stock"
      + (quantity <= 0 ? " -- sold out" : "") + ")";
  }

  /**
   * Buy one of a stocked item. Real coins move purse -> till with
   * accurate change; stock decrements. Returns a player message.
   */
  buyFromRose(character: Character, stockItem: Item): string {
    if (!this.alive(TownNpc.ROSE)) {
      return "The shop is empty. Rose is gone.";
    }
    if (this.stockQuantity(stockItem.name) < 1) {
      return "\"Sold out, " + character.name + ". That was the last one there is.\"";
    }
    const price = this.buyPriceCopper(stockItem);
    const purse = character.inventory.coins();
    if (purse.totalCopper() < price) {
      return "\"That's " + Money.describeCopper(price) + ", " + character.name
        + ", and your purse says otherwise.\"";
    }
    const transaction = Coins.pay(purse, this.roseTill, price);
    if (transaction == null) {
      return "\"I can't make change for that, " + character.name
        + ". Smaller coins, or see Elior about breaking them.\"";
    }
    character.inventory.setCoins(purse);
    character.inventory.items.push(stockItem.copy());
    this.roseStock.set(stockItem.name, (this.roseStock.get(stockItem.name) ?? 0) - 1);
    let message = "You buy the " + stockItem.name + " for " + Money.describeCopper(price)
      + ". " + transaction.describe("You hand over") + " Purse: "
      + Money.describePurse(character.inventory) + ".";
    // Buying is unrestricted; using it may not be. Rose says so.
    if (!Proficiencies.canEquip(character.className(), stockItem)) {
      message += " Rose raises an eyebrow. \"You know a " + character.className()
        + " can't actually use that, " + character.name
        + "? Your coin, your pack, your problem.\"";
    }
    return message;
  }

  /**
   * Sell a backpack item to Rose. Paid in real coins from her till;
   * the item joins her finite stock for the next character.
   */
  sellToRose(character: Character, item: Item): string {
    if (!this.alive(TownNpc.ROSE)) {
      return "The shop is empty. Rose is gone.";
    }
    if (!character.inventory.items.includes(item)) {
      return "\"You'd have to unequip that first, " + character.name + ".\"";
    }
    if (Quests.isQuestItem(item.name)) {
      return "\"That's board work, " + character.name
        + ", not merchandise. Turn it in to whoever posted it.\"";
    }
    const price = this.sellPriceCopper(item);
    const purse = character.inventory.coins();
    const transaction = Coins.payout(this.roseTill, purse, price);
    if (transaction == null) {
      return "\"My till can't cover that right now, " + character.name
        + " -- not in coin I can actually hand you. Try me after someone buys something.\"";
    }
    character.inventory.setCoins(purse);
    character.inventory.items.splice(character.inventory.items.indexOf(item), 1);
    this.roseStock.set(item.name, (this.roseStock.get(item.name) ?? 0) + 1);
    Town.noteStockPeak(this.roseStock, this.roseStockMax, item.name);
    // Small opinion: a rare find (10+ gp) impresses Rose, capped.
    if (Money.priceCopper(item) >= 1000) {
      Quests.smallOpinion(this, TownNpc.ROSE, character.name, "sell-rare", 3);
    }
    return "You sell the " + item.name + " for " + Money.describeCopper(price) + ". "
      + transaction.describe("Rose pays") + " Purse: "
      + Money.describePurse(character.inventory) + ".";
  }

  // ------------------------------------------------------------------
  // Ben the Blacksmith (v9): always-in-stock iron, metal buyback,
  // refining to +3. Pricing math in Blacksmith.ts.
  // ------------------------------------------------------------------

  /** Ben is at his forge tile (and the forge exists in this town). */
  benHere(tileId: string): boolean {
    return this.featuresUpdated && this.alive(TownNpc.BEN)
      && tileId === "blacksmith";
  }

  /** Forge services need the feature update and a living Ben. */
  benServicesAvailable(): boolean {
    return this.featuresUpdated && this.alive(TownNpc.BEN);
  }

  private benRefusal(): string {
    if (!this.featuresUpdated) {
      return "There is no forge in town yet. (Main menu: "
        + "\"update town features\" adds it, gently -- Ben and all.)";
    }
    return "The forge is cold. Ben is gone, and nobody left in "
      + "town works iron or refines gear.";
  }

  /** Ben's rack: basic iron gear, always in stock, catalog order. */
  benStockNames(): string[] {
    return Blacksmith.stockItems().map((item) => item.name);
  }

  /** What Ben charges for an item, copper (125% of value, opinion). */
  benSellPriceCopper(item: Item): number {
    return Blacksmith.sellPrice(item, this.priceMultiplier(TownNpc.BEN));
  }

  /**
   * What Ben pays for gear, copper, or null when he refuses it
   * (not a weapon/armor/shield, or worth nothing). 60% of value
   * at neutral opinion, scaled by his sell fraction -- always a
   * step above Rose's 50% at the same opinion tier.
   */
  benBuyPriceCopper(item: Item): number | null {
    return Blacksmith.buyPrice(item,
      this.sellFraction(TownNpc.BEN) / 0.5);
  }

  /** Cost in copper to refine one step, or null (+3 / not gear). */
  benRefineCostCopper(item: Item): number | null {
    return Blacksmith.refineCost(item);
  }

  /**
   * Buy basic iron gear off Ben's rack. Always in stock -- he
   * makes more -- at 125% of catalog value before opinion.
   * Accepts a catalog name (the forge screen's rows) or an Item.
   */
  buyFromBen(character: Character, itemName: string | Item): string {
    if (!this.benServicesAvailable()) {
      return this.benRefusal();
    }
    const name = typeof itemName === "string" ? itemName : itemName.name;
    const stockItem = Items.byName(name);
    if (stockItem == null || !Blacksmith.isStocked(name)) {
      return "\"Not on my rack, " + character.name + ". Iron weapons, "
        + "iron armor, iron shields -- that is the whole shop. "
        + "Anything finer, Rose's shelves or the dungeon.\"";
    }
    const price = this.benSellPriceCopper(stockItem);
    const purse = character.inventory.coins();
    if (purse.totalCopper() < price) {
      return "\"That's " + Money.describeCopper(price) + ", "
        + character.name + ". Iron costs what iron costs. "
        + "Sell me metal, or come back richer.\"";
    }
    const transaction = Coins.pay(purse, this.benTill, price);
    if (transaction == null) {
      return "\"I can't make change for that, " + character.name
        + ". Smaller coins, or see Elior about breaking them.\"";
    }
    character.inventory.setCoins(purse);
    character.inventory.items.push(stockItem.copy());
    let message = "You buy the " + stockItem.name + " for "
      + Money.describeCopper(price) + ". "
      + transaction.describe("You hand over") + " Purse: "
      + Money.describePurse(character.inventory) + ".";
    if (!Proficiencies.canEquip(character.className(), stockItem)) {
      message += " Ben grunts. \"A " + character.className()
        + " can't use that, " + character.name
        + ". Your coin. Lugnut saw nothing.\"";
    }
    return message;
  }

  /**
   * Sell a backpack weapon/armor/shield to Ben: 60% of value at
   * neutral opinion, better than Rose, paid from his till. The
   * piece is melted down / reworked -- his rack is always the
   * same basic iron, never your old gear at a markup. Anything
   * that is not metal gear is refused with a pointer to Rose.
   */
  sellToBen(character: Character, item: Item): string {
    if (!this.benServicesAvailable()) {
      return this.benRefusal();
    }
    if (!character.inventory.items.includes(item)) {
      return "\"You'd have to unequip that first, " + character.name
        + ". I buy gear, not the person wearing it.\"";
    }
    if (Quests.isQuestItem(item.name)) {
      return "\"That's board work, " + character.name
        + ", not scrap. Turn it in to whoever posted it.\"";
    }
    const price = this.benBuyPriceCopper(item);
    if (price == null) {
      return "\"Not my trade, " + character.name + ". Weapons, armor, "
        + "shields -- metal I can work. The rest is Rose's "
        + "department; she buys anything with a price on it.\"";
    }
    const purse = character.inventory.coins();
    const transaction = Coins.payout(this.benTill, purse, price);
    if (transaction == null) {
      return "\"My till can't cover that right now, " + character.name
        + " -- not in coin I can actually hand you. Buy something, "
        + "or try me after someone else does.\"";
    }
    character.inventory.setCoins(purse);
    character.inventory.items.splice(
      character.inventory.items.indexOf(item), 1);
    if (Money.priceCopper(item) >= 1000) {
      Quests.smallOpinion(this, TownNpc.BEN, character.name,
        "sell-rare", 3);
    }
    return "You sell the " + item.name + " to Ben for "
      + Money.describeCopper(price) + ". "
      + transaction.describe("Ben pays") + " Purse: "
      + Money.describePurse(character.inventory)
      + ". He sets it by the forge; good metal never stays scrap.";
  }

  /**
   * Refine a weapon/armor/shield one +N step (to +3 at most),
   * in the pack or equipped -- the refined piece takes the old
   * one's exact place, hand or armor slot included. Cost:
   * max(100 gp, 10x base value) for +1, tripling per step
   * (Blacksmith.refineCost). Refused: non-gear (Rose's
   * department), +3 already, weapons with no refined variant
   * in the catalog, and armor/shields whose variant has not
   * reached the catalog yet.
   */
  refineWithBen(character: Character, item: Item): string {
    if (!this.benServicesAvailable()) {
      return this.benRefusal();
    }
    const inventory = character.inventory;
    const packIndex = inventory.items.indexOf(item);
    const inMainHand = inventory.main_hand === item;
    const inOffHand = inventory.off_hand === item;
    const armorIndex = item instanceof Armor
      ? inventory.armor.indexOf(item) : -1;
    if (packIndex < 0 && !inMainHand && !inOffHand && armorIndex < 0) {
      return "\"You aren't carrying that, " + character.name
        + ". Bring me the piece itself.\"";
    }
    if (Quests.isQuestItem(item.name)) {
      return "\"That's board work, " + character.name
        + ". I don't put an edge on other people's errands.\"";
    }
    if (!Blacksmith.isForgeGear(item)) {
      return "\"Not my trade, " + character.name + ". Weapons, armor, "
        + "shields -- metal I can work. The rest is Rose's "
        + "department.\"";
    }
    if (Blacksmith.tierOf(item) >= 3) {
      return "\"" + item.name + " is as fine as my hammer makes, "
        + character.name + ". +3 is the ceiling. Anything beyond "
        + "that is Ali's department, or the dungeon's.\"";
    }
    if (!Blacksmith.canRefine(item)) {
      return "\"Can't improve that make, " + character.name
        + ". Some pieces take refining and some just take "
        + "sharpening. That one is the second kind.\"";
    }
    const refinedName = Blacksmith.refinedName(item);
    const refined = refinedName == null ? null : Items.byName(refinedName);
    if (refined == null) {
      return "\"Not yet, " + character.name + ". I can see the "
        + refinedName + " in my head, but the steel for it "
        + "hasn't reached my rack. Ask again when it has.\"";
    }
    const cost = Blacksmith.refineCost(item);
    if (cost == null) {
      return "\"Can't refine that, " + character.name + ".\"";
    }
    const purse = inventory.coins();
    if (purse.totalCopper() < cost) {
      return "\"Refining the " + item.name + " to " + refined.name
        + " is " + Money.describeCopper(cost) + ", "
        + character.name + ". Serious coin for serious work. "
        + "The forge will keep.\"";
    }
    const transaction = Coins.pay(purse, this.benTill, cost);
    if (transaction == null) {
      return "\"I can't make change for that, " + character.name
        + ". Smaller coins, or see Elior about breaking them.\"";
    }
    inventory.setCoins(purse);
    const replacement = refined.copy();
    if (packIndex >= 0) {
      inventory.items[packIndex] = replacement;
    } else if (inMainHand) {
      inventory.main_hand = replacement;
    } else if (inOffHand) {
      inventory.off_hand = replacement;
    } else {
      inventory.armor[armorIndex] = replacement as Armor;
    }
    Quests.smallOpinion(this, TownNpc.BEN, character.name, "refine", 3);
    return "Ben works the " + item.name + " at the forge -- heat, "
      + "hammer, quench, and Lugnut supervising -- and hands back "
      + "the " + refined.name + " for " + Money.describeCopper(cost)
      + ". " + transaction.describe("You hand over") + " Purse: "
      + Money.describePurse(inventory) + ". \"Mind the edge. "
      + "It's honest now.\"";
  }

  // ------------------------------------------------------------------
  // Skye the Recovery Broker: buyback of the fallen
  // ------------------------------------------------------------------

  /** 150% of catalog value, opinion tiers on top. */
  skyePriceCopper(item: Item): number {
    return Math.max(1, Math.ceil(Money.priceCopper(item) * 1.5
      * this.priceMultiplier(TownNpc.SKYE) - 1e-9));
  }


  /**
   * Skye's generosity (Erika): stock over the threshold makes the
   * excess (capped at 4) FREE -- cheapest/most-duplicated first.
   * Fond opinion lowers threshold to 5; hostile raises to 8.
   * Recalculated from current stock; each free item finite.
   */
  skyeGenerosityThreshold(): number {
    const opinion = this.opinion(TownNpc.SKYE);
    return opinion >= 20 ? 5 : opinion <= -20 ? 8 : 6;
  }

  skyeFreeCount(): number {
    return Math.max(0, Math.min(4,
      this.skyeStock.length - this.skyeGenerosityThreshold()));
  }

  skyeFreeIndexes(): number[] {
    const free = this.skyeFreeCount();
    if (free === 0) {
      return [];
    }
    const counts = this.skyeStockGrouped();
    const order = this.skyeStock.map((_, i) => i);
    order.sort((a, b) => {
      const nameA = this.skyeStock[a];
      const nameB = this.skyeStock[b];
      const byDup = (counts.get(nameB) ?? 0) - (counts.get(nameA) ?? 0);
      if (byDup !== 0) return byDup;
      const itemA = Items.byName(nameA);
      const itemB = Items.byName(nameB);
      const priceA = itemA == null ? Number.MAX_SAFE_INTEGER
        : this.skyePriceCopper(itemA);
      const priceB = itemB == null ? Number.MAX_SAFE_INTEGER
        : this.skyePriceCopper(itemB);
      return priceA !== priceB ? priceA - priceB : a - b;
    });
    return order.slice(0, free);
  }

  skyeFreeCountFor(itemName: string): number {
    return this.skyeFreeIndexes()
      .filter(i => this.skyeStock[i] === itemName).length;
  }

  skyeEffectivePriceCopper(item: Item): number {
    return this.skyeFreeCountFor(item.name) > 0
      ? 0 : this.skyePriceCopper(item);
  }

  skyeGenerosityLine(): string {
    const free = this.skyeFreeCount();
    if (free === 0) {
      return "";
    }
    return "\"Blanket's getting heavy, and I'm not a warehouse. "
      + free + " item(s) on it are free to a good home -- "
      + "cheapest first, no catch but the carrying.\"";
  }

  /** A new run restocks the single potion when the blanket is bare. */
  ensureSkyePotion(): void {
    if (this.alive(TownNpc.SKYE) && this.skyeStock.length === 0) {
      this.skyeStock.push("Lesser Potion of Healing");
      this.skyeStockSources.push("");
      this.skyeStockFrom = "";
    }
  }

  /**
   * Permadeath recovery: the dead character's pack and equipped
   * gear ACCUMULATE on Skye's blanket (quest items excluded --
   * their quests returned to the board); unsold stock from earlier
   * deaths stays, each item remembering whose it was. One lesser
   * potion is kept, topped up only when none remains. Coins are
   * Skye's finder's fee.
   * Inn storage and bank balance are untouched.
   */
  stockSkyeFromDeath(dead: Character): void {
    if (!this.alive(TownNpc.SKYE)) {
      return;
    }
    for (const item of dead.inventory.items) {
      if (!Quests.isQuestItem(item.name)) {
        this.skyeStock.push(item.name);
        this.skyeStockSources.push(dead.name);
      }
    }
    for (const item of dead.inventory.equipped()) {
      if (!Quests.isQuestItem(item.name)) {
        this.skyeStock.push(item.name);
        this.skyeStockSources.push(dead.name);
      }
    }
    if (!this.skyeStock.includes("Lesser Potion of Healing")) {
      this.skyeStock.push("Lesser Potion of Healing");
      this.skyeStockSources.push("");
    }
    this.skyeStockFrom = dead.name;
    this.skyeTill.addAll(dead.inventory.coins());
  }

  /** Stock grouped by item name: name -> count, insertion order. */
  skyeStockGrouped(): Map<string, number> {
    const grouped = new Map<string, number>();
    for (const name of this.skyeStock) {
      grouped.set(name, (grouped.get(name) ?? 0) + 1);
    }
    return grouped;
  }

  /** Whose recoveries of this item are on the blanket, distinct. */
  skyeStockSourcesFor(itemName: string): string[] {
    const sources: string[] = [];
    for (let i = 0; i < this.skyeStock.length; i++) {
      if (this.skyeStock[i] === itemName) {
        const source = this.skyeStockSources[i] ?? "";
        if (source !== "" && !sources.includes(source)) {
          sources.push(source);
        }
      }
    }
    return sources;
  }

  /** Grouped blanket listing: "Dagger x2 (from A, B), Potion". */
  skyeStockSummary(): string {
    const parts: string[] = [];
    for (const [name, count] of this.skyeStockGrouped()) {
      const sources = this.skyeStockSourcesFor(name);
      const freeHere = this.skyeFreeCountFor(name);
      parts.push(name + (count > 1 ? " x" + count : "")
        + (freeHere > 0 ? " (" + freeHere + " FREE)" : "")
        + (sources.length === 0 ? "" : " (from " + sources.join(", ") + ")"));
    }
    return parts.join(", ");
  }

  /** Buy one item off Skye's blanket. Exact coins, finite stock. */
  buyFromSkye(character: Character, stockItem: Item): string {
    if (!this.alive(TownNpc.SKYE)) {
      return "The blanket is gone. Skye is gone. Nobody recovers the fallen anymore.";
    }
    let index = this.skyeStock.indexOf(stockItem.name);
    for (const freeIndex of this.skyeFreeIndexes()) {
      if (this.skyeStock[freeIndex] === stockItem.name) {
        index = freeIndex;
        break;
      }
    }
    if (index < 0) {
      return "\"Not on the blanket, " + character.name
        + ". What you see is what came back up.\"";
    }
    const price = this.skyeEffectivePriceCopper(stockItem);
    const purse = character.inventory.coins();
    if (purse.totalCopper() < price) {
      return "\"That's " + Money.describeCopper(price) + ", " + character.name
        + ". Recovery isn't charity; the stairs charge me too.\"";
    }
    const transaction = Coins.pay(purse, this.skyeTill, price);
    if (transaction == null) {
      return "\"I can't make change for that, " + character.name
        + ". Smaller coins, or see Elior about breaking them.\"";
    }
    character.inventory.setCoins(purse);
    character.inventory.items.push(stockItem.copy());
    this.skyeStock.splice(index, 1);
    if (index < this.skyeStockSources.length) {
      this.skyeStockSources.splice(index, 1);
    }
    if (price === 0) {
      return "Skye waves the coins away. \"Free, " + character.name
        + ". Blanket was getting heavy.\" You take the "
        + stockItem.name + ". Purse: "
        + Money.describePurse(character.inventory) + ".";
    }
    return "You buy back the " + stockItem.name + " for "
      + Money.describeCopper(price) + ". " + transaction.describe("You hand over")
      + " Purse: " + Money.describePurse(character.inventory) + ".";
  }

  // ------------------------------------------------------------------
  // Bank interest: 2% per boss floor cleared
  // ------------------------------------------------------------------

  /** Interest cap per floor cleared (anti-farm): 5 gp. */
  static readonly BANK_INTEREST_CAP_COPPER = 500;

  /**
   * Interest for one cleared floor on a balance: 2%, rounded
   * down to copper, minimum 1 cp once the balance reaches 50 cp,
   * capped per clear. Pure math, identical in both engines.
   */
  static bankInterestFor(balanceCopper: number): number {
    if (balanceCopper < 50) {
      return 0;
    }
    return Math.min(Town.BANK_INTEREST_CAP_COPPER,
      Math.max(1, Math.trunc(balanceCopper * 2 / 100)));
  }

  /**
   * Pay one floor-clear's interest into the stored balance as
   * exact canonical coins. Only with an open account and a
   * positive balance. Returns copper paid (0 = none). The caller
   * (descend/leave after a boss) is the once-per-clear gate:
   * descending resets the boss flag and leaving ends the run,
   * so save/resume cannot double-pay a floor.
   */
  payBankInterest(): number {
    if (!this.bankAccountOpen || this.bankBalance.totalCopper() <= 0) {
      return 0;
    }
    const amount = Town.bankInterestFor(this.bankBalance.totalCopper());
    if (amount <= 0) {
      return 0;
    }
    this.bankBalance.addAll(Coins.canonical(amount));
    this.pendingBankInterestCopper += amount;
    return amount;
  }

  // ------------------------------------------------------------------
  // Soft time (0.5.0): phases flavor the town; nothing closes.
  // ------------------------------------------------------------------

  /** Current phase: dawn/morning/noon/afternoon/dusk/night. */
  phase(): TownPhase {
    return this.clock.phase();
  }

  /** Advance soft time n ticks; returns phase + transition flavor. */
  advanceTime(n = 1): { phase: TownPhase; changed: boolean; flavor: string } {
    return this.clock.advance(n);
  }

  /** "dusk, day 3" for headers/menus. */
  timeLabel(): string {
    return this.clock.label();
  }

  // ------------------------------------------------------------------
  // Feature update migration (pre-0.5.0 saves, main-menu option)
  // ------------------------------------------------------------------

  /** Exact text for the main-menu option / confirmation. */
  static readonly FEATURE_UPDATE_TEXT =
    "Update town features? This one-time update regenerates the "
    + "town layout and descriptions and adds the new places: the "
    + "mayor's hall, flower garden, woods edge, house plot, back "
    + "alleys, and Ben's forge -- Ben the Blacksmith sells iron "
    + "gear, buys metal back, and refines weapons and armor. "
    + "It does NOT touch NPC memory or opinion, "
    + "shop stock, the bank, any storage, the graveyard, or your "
    + "home. The town keeps its name. You can ignore this and "
    + "keep playing exactly as before.";

  /**
   * True only for pre-0.5.0 saves that have not accepted the
   * update. The option lives on the MAIN MENU (non-blocking,
   * ignorable); fresh towns never see it.
   */
  needsFeatureUpdate(): boolean {
    return !this.featuresUpdated;
  }

  /**
   * Accept the one-time soft regeneration: new layout +
   * descriptions + new tiles, mayor dealt, everything else
   * preserved exactly. Idempotent; returns the notice to print.
   */
  updateTownFeatures(): string {
    if (this.featuresUpdated) {
      return "Town features are already up to date.";
    }
    this.layout = generateLayout(foundingSeed(this.name), 0);
    this.mayorProfile = dealMayor(this.name + "|0");
    this.featuresUpdated = true;
    this.applyLayoutAndMayor();
    this.ensureAnimals();
    return "The town has been gently rearranged: new streets, a "
      + "mayor's hall, a flower garden, a woods edge, a house plot "
      + "for sale, back alleys behind the shops, and Ben's forge -- "
      + "Ben the Blacksmith (he/him) sells iron gear, buys metal "
      + "back for fair coin, and refines weapons and armor up to "
      + "+3. His cat Lugnut supervises. Mayor "
      + "Liefling -- a " + this.mayorProfile.race + " "
      + this.mayorProfile.characterClass + ", he/him -- keeps "
      + "office at the hall. Everything else is exactly as you "
      + "left it: memories, stock, bank, storage, graveyard, home.";
  }

  // ------------------------------------------------------------------
  // Mayor Liefling: house sale, upgrades, moving town
  // ------------------------------------------------------------------

  mayorHere(tileId: string): boolean {
    return this.featuresUpdated && this.alive(TownNpc.LIEFLING)
      && tileId === "mayor-hall";
  }

  /** Mayor services need the feature update and a living mayor. */
  mayorServicesAvailable(): boolean {
    return this.featuresUpdated && this.alive(TownNpc.LIEFLING);
  }

  private mayorRefusal(): string {
    if (!this.featuresUpdated) {
      return "There is no mayor's hall yet. (Main menu: "
        + "\"update town features\" adds it, gently.)";
    }
    return "The mayor's hall is quiet. Liefling is gone, and nobody "
      + "is left to handle deeds, upgrades, or moving the town.";
  }

  /** House price in copper, scaled by the mayor's opinion. */
  housePriceCopper(): number {
    return this.feeCopper(TownNpc.LIEFLING, HOUSE_PRICE_COPPER);
  }

  /** Upgrade price in copper, or null when maxed/unknown. */
  homeUpgradePriceCopper(id: string): number | null {
    const def = homeUpgradeById(id);
    if (def == null) {
      return null;
    }
    const cost = this.home.nextCostCopper(def.id);
    return cost == null ? null
      : this.feeCopper(TownNpc.LIEFLING, cost);
  }

  /** Menu rows for the mayor screen: label + command + price. */
  mayorServiceRows(): { label: string; command: string; priceCopper: number | null }[] {
    const rows: { label: string; command: string; priceCopper: number | null }[] = [];
    if (!this.mayorServicesAvailable()) {
      return rows;
    }
    if (!this.home.owned) {
      rows.push({
        label: "Buy the house plot (" + Money.describeCopper(this.housePriceCopper()) + ")",
        command: "buy house", priceCopper: this.housePriceCopper(),
      });
    } else {
      for (const def of HOME_UPGRADES) {
        const price = this.homeUpgradePriceCopper(def.id);
        if (price != null) {
          rows.push({
            label: def.name + " -- " + def.levelText[this.home.level(def.id)]
              + " (" + Money.describeCopper(price) + ")",
            command: "upgrade " + def.id, priceCopper: price,
          });
        }
      }
    }
    rows.push({
      label: "Move town to a new layout (free, same name)",
      command: "move town", priceCopper: 0,
    });
    return rows;
  }

  private payMayor(character: Character, priceCopper: number): boolean {
    const purse = character.inventory.coins();
    if (purse.totalCopper() < priceCopper) {
      return false;
    }
    const transaction = Coins.pay(purse, this.mayorTill, priceCopper);
    if (transaction == null) {
      return false;
    }
    character.inventory.setCoins(purse);
    return true;
  }

  /**
   * Buy the house plot (~500 gp, opinion-scaled). Ownership is
   * town-persistent: the house, its storage, and its crops
   * outlive characters, like the inn room.
   */
  buyHouse(character: Character): string {
    if (!this.mayorServicesAvailable()) {
      return this.mayorRefusal();
    }
    if (this.home.owned) {
      return "\"The plot is already yours, " + character.name
        + ". Deed recorded, keys delivered, garden waiting.\"";
    }
    const price = this.housePriceCopper();
    if (!this.payMayor(character, price)) {
      return "\"The house plot is " + Money.describeCopper(price)
        + ", " + character.name + ". Save up; it is not going "
        + "anywhere, and neither am I.\"";
    }
    this.home.owned = true;
    this.home.ownerName = character.name;
    this.adjustOpinion(TownNpc.LIEFLING, 2);
    return "\"Sold, " + character.name + ". The plot, the garden, "
      + "the orchard, and the little house are yours -- deed "
      + "recorded in the register, spelled right. Upgrades when "
      + "you are ready: bed, hearth, storage, beds, trees, porch.\"";
  }

  /** Buy the next level of a home upgrade from the mayor. */
  buyHomeUpgrade(character: Character, upgradeId: string): string {
    if (!this.mayorServicesAvailable()) {
      return this.mayorRefusal();
    }
    const def = homeUpgradeById(upgradeId.trim().toLowerCase());
    if (def == null) {
      return "\"Upgrades, " + character.name + ": "
        + HOME_UPGRADES.map((u) => u.id).join(", ") + ".\"";
    }
    if (!this.home.owned) {
      return "\"Buy the house plot first, " + character.name
        + " -- then we furnish it together.\"";
    }
    const price = this.homeUpgradePriceCopper(def.id);
    if (price == null) {
      return "\"Your " + def.name.toLowerCase() + " is already "
        + "the finest in " + this.name + ", " + character.name + ".\"";
    }
    if (!this.payMayor(character, price)) {
      return "\"That is " + Money.describeCopper(price) + ", "
        + character.name + ". The town will keep.\"";
    }
    const level = this.home.level(def.id) + 1;
    this.home.upgrades[def.id] = level;
    this.adjustOpinion(TownNpc.LIEFLING, 1);
    return "\"Done, " + character.name + ": " + def.name + " -- "
      + def.levelText[level - 1] + ". Recorded in the register.\"";
  }

  /**
   * Move town: FREE, any time, SAME town name. Only the layout
   * and descriptions reroll (new seed), and Mayor Liefling's
   * race/class redeal. Preserved exactly: NPC memory/opinion/
   * life, shop/Ali/inn/Skye stock and tills, bank, inn + home
   * storage, graveyard stones, home ownership/upgrades/crops,
   * quests (board, active, completions), animals and affection,
   * loot pools, history, and soft time. Returns the notice.
   */
  moveTown(): string {
    if (!this.mayorServicesAvailable()) {
      return this.mayorRefusal();
    }
    let moveCount = this.layout.moveCount + 1;
    let layout = generateLayout(moveSeed(this.name, moveCount), moveCount);
    // A move must actually redeal the streets.
    while (layoutSignature(layout) === layoutSignature(this.layout)) {
      moveCount++;
      layout = generateLayout(moveSeed(this.name, moveCount), moveCount);
    }
    this.layout = layout;
    this.mayorProfile = dealMayor(this.name + "|" + moveCount);
    const mayorState = this.state(TownNpc.LIEFLING);
    this.applyLayoutAndMayor();
    if (mayorState.alive) {
      mayorState.currentHp = TownNpc.LIEFLING.maxHp;
    }
    this.ensureAnimals();
    return "The town of " + this.name + " packs up and resettles: "
      + "same name, same people, same bank, stock, storage, "
      + "graveyard, and home -- new streets. Mayor Liefling is "
      + "now a " + this.mayorProfile.race + " "
      + this.mayorProfile.characterClass
      + " (he/him, as always), and he remembers you exactly as "
      + "well as he did before the move.";
  }

  // ------------------------------------------------------------------
  // House worldspace: entry, storage, rest, planting
  // ------------------------------------------------------------------

  /**
   * May the player enter this tile right now? The house plot is
   * always visitable; garden/orchard/interior only once owned
   * (and only after the feature update). Game enforces this on
   * movement and buttons; everything else is always enterable.
   */
  canEnterTile(tileId: string): boolean {
    if (["home-garden", "home-orchard", "home-interior"].includes(tileId)) {
      return this.featuresUpdated && this.home.owned;
    }
    if (["mayor-hall", "flower-garden", "woods-edge", "house-plot",
        "shop-back-alley", "spell-shop-back-alley",
        "blacksmith"].includes(tileId)) {
      return this.featuresUpdated;
    }
    return true;
  }

  /** Why a tile cannot be entered, for refusal text ("" if it can). */
  enterRefusal(tileId: string): string {
    if (this.canEnterTile(tileId)) {
      return "";
    }
    if (!this.featuresUpdated) {
      return "That part of town is not here yet. (Main menu: "
        + "\"update town features\" adds it, gently.)";
    }
    return "The garden, orchard, and house are not yours yet. "
      + "The plot is for sale -- see Mayor Liefling at the hall "
      + "(about 500 gp).";
  }

  /** Cooking hearth flag for recipe/cooking wiring. */
  homeCanCook(): boolean {
    return this.home.canCook();
  }

  /** Store a pack item in the home chest (capacity by upgrade). */
  homeStore(character: Character, itemName: string): string {
    if (!this.home.owned) {
      return "You do not own the house yet. See Mayor Liefling.";
    }
    const wanted = itemName.trim().toLowerCase();
    const index = character.inventory.items.findIndex((item) =>
      item.name.toLowerCase() === wanted
      || item.name.toLowerCase().includes(wanted));
    if (index < 0) {
      return "You are not carrying any " + itemName + ".";
    }
    if (this.home.storage.length >= this.home.storageCapacity()) {
      return "Your home chest is full (" + this.home.storageCapacity()
        + " items). Mayor Liefling sells a bigger one.";
    }
    const [item] = character.inventory.items.splice(index, 1);
    this.home.storage.push(item.name);
    return "Stored the " + item.name + " in your home chest ("
      + this.home.storage.length + "/" + this.home.storageCapacity() + ").";
  }

  /** Take an item back out of the home chest. */
  homeTake(character: Character, itemName: string): string {
    if (!this.home.owned) {
      return "You do not own the house yet. See Mayor Liefling.";
    }
    const wanted = itemName.trim().toLowerCase();
    const index = this.home.storage.findIndex((name) =>
      name.toLowerCase() === wanted
      || name.toLowerCase().includes(wanted));
    if (index < 0) {
      return "Your home chest holds no " + itemName + ".";
    }
    const [name] = this.home.storage.splice(index, 1);
    const item = Items.byName(name);
    if (item != null) {
      character.inventory.items.push(item.copy());
    }
    return "Took the " + name + " from your home chest.";
  }

  /**
   * Rest at home: bed level decides healing (none: floor, 25%;
   * bed 1: half; bed 2: full), a real bed refreshes spells
   * (long rest), and time advances to the next dawn either way.
   * Applies to the character directly; returns the report.
   */
  restAtHome(character: Character): {
    ok: boolean; healed: number; spellRefresh: boolean; text: string;
  } {
    if (!this.home.owned) {
      return { ok: false, healed: 0, spellRefresh: false,
        text: "You do not own the house yet. See Mayor Liefling." };
    }
    const bed = this.home.level("bed");
    const fraction = bed >= 2 ? 1 : bed >= 1 ? 0.5 : 0.25;
    const missing = Math.max(0, character.health.max - character.health.current);
    const healed = Math.min(missing,
      Math.max(bed > 0 ? 1 : 0, Math.ceil(character.health.max * fraction)));
    character.health.Restore(healed);
    const spellRefresh = bed >= 1;
    if (spellRefresh) {
      character.longRest();
    }
    this.clock.advanceToDawn();
    const where = bed >= 2 ? "your feather bed"
      : bed >= 1 ? "your sturdy bed" : "the floorboards (a bed would help)";
    return {
      ok: true, healed, spellRefresh,
      text: "You rest in " + where + " and wake at dawn in your own "
        + "house. Healed " + healed + " HP"
        + (spellRefresh ? "; spells refreshed." : "."),
    };
  }

  /** Plant a crop in the home garden/orchard (needs beds/trees). */
  plantCrop(cropId: string): string {
    if (!this.home.owned) {
      return "You do not own the house yet. See Mayor Liefling.";
    }
    const crop = cropById(cropId.trim().toLowerCase());
    if (crop == null) {
      return "Plantable: " + CROPS.map((c) =>
        c.id + " (" + c.where + ")").join(", ") + ".";
    }
    const capacity = this.home.capacity(crop.where);
    if (capacity === 0) {
      return "No " + (crop.where === "garden" ? "garden beds" : "orchard trees")
        + " yet -- Mayor Liefling sells them as upgrades.";
    }
    if (this.home.plantings(crop.where).length >= capacity) {
      return "Every " + (crop.where === "garden" ? "bed" : "tree spot")
        + " is planted. Harvest when ready, or upgrade with the mayor.";
    }
    this.home.plantings(crop.where).push({
      cropId: crop.id,
      plantedAtTick: this.clock.ticks,
      readyAtTick: this.clock.ticks + crop.growTicks,
    });
    return "Planted " + crop.name.toLowerCase() + " in your "
      + crop.where + ". Ready in about "
      + Math.ceil(crop.growTicks / 6) + " phases of town time; "
      + "harvest is free.";
  }

  /** Harvest every ready crop (optionally one kind), free. */
  harvestCrops(character: Character, cropId = ""): string {
    if (!this.home.owned) {
      return "You do not own the house yet. See Mayor Liefling.";
    }
    const wanted = cropId.trim().toLowerCase();
    const gained: string[] = [];
    for (const where of ["garden", "orchard"] as const) {
      const plantings = this.home.plantings(where);
      for (let i = plantings.length - 1; i >= 0; i--) {
        const planting = plantings[i];
        if (this.clock.ticks < planting.readyAtTick
            || (wanted !== "" && planting.cropId !== wanted)) {
          continue;
        }
        const crop = cropById(planting.cropId);
        plantings.splice(i, 1);
        if (crop == null) {
          continue;
        }
        const item = Items.byName(crop.yieldItem);
        for (let n = 0; n < crop.yieldCount && item != null; n++) {
          character.inventory.items.push(item.copy());
        }
        gained.push(crop.yieldItem + " x" + crop.yieldCount
          + " (" + crop.name.toLowerCase() + ")");
      }
    }
    if (gained.length === 0) {
      const growing = this.home.garden.length + this.home.orchard.length;
      return growing === 0
        ? "Nothing planted. 'plant berries' in the garden, "
          + "'plant apples' in the orchard (beds/trees via the mayor)."
        : "Nothing is ready yet. Crops grow with town time -- "
          + "delve, rest, live a little, then harvest free.";
    }
    return "Harvested, free as promised: " + gained.join(", ") + ".";
  }

  /** Home status for menus/examine (owned, upgrades, crops, chest). */
  homeStatusText(): string {
    if (!this.home.owned) {
      return "House plot for sale: about 500 gp from Mayor Liefling. "
        + "The plot is visitable now; garden, orchard, and interior "
        + "open once it is yours.";
    }
    const upgrades = HOME_UPGRADES
      .filter((u) => this.home.level(u.id) > 0)
      .map((u) => u.name + " " + this.home.level(u.id))
      .join(", ");
    return "Your house (deed: " + (this.home.ownerName || "yours") + "). "
      + (upgrades === "" ? "No upgrades yet. " : "Upgrades: " + upgrades + ". ")
      + "Chest " + this.home.storage.length + "/"
      + this.home.storageCapacity() + ". Garden "
      + this.home.garden.length + "/" + this.home.capacity("garden")
      + " planted, orchard " + this.home.orchard.length + "/"
      + this.home.capacity("orchard") + " planted. "
      + this.home.statusLine(this.clock.ticks);
  }

  // ------------------------------------------------------------------
  // History
  // ------------------------------------------------------------------

  /**
   * Record a character arriving in town. True if the town knows
   * this face. A genuinely new character counts toward Rose's
   * restock cadence (2 new faces turn the shelves over).
   */
  noteCharacterSeen(name: string): boolean {
    const known = this.charactersSeen.includes(name);
    if (!known) {
      this.charactersSeen.push(name);
      this.newCharactersSinceRestock++;
      this.maybeRestock();
      // A new face in town: somebody's pet gets reclaimed, or
      // another one slips its lead (see rotateAnimals).
      this.rotateAnimals();
    }
    this.lastCharacterName = name;
    return known;
  }

  noteDeath(name: string): void {
    this.deaths++;
    this.clock.advance(6); // a phase passes while the next face is rolled
    this.lastDeathName = name;
    // Time passes while the next character is rolled up: wounds close.
    for (const npc of TownNpc.values()) {
      const state = this.state(npc);
      if (state.alive) {
        state.currentHp = npc.maxHp;
        state.layOnHandsPool = -1;
        state.smiteUses = -1;
        state.greaterSmiteUses = -1;
      }
    }
  }

  /**
   * A run ended (left the dungeon, or died in it): NPCs rest and
   * heal, and the run counts toward Rose's restock cadence
   * (2 completed runs turn the shelves over). True if the
   * restock trigger fired on this run.
   */
  noteRunEnded(): boolean {
    this.runsSinceRestock++;
    this.clock.advance(12); // half a day below: crops grow, phases turn
    // Time passed below: the town's animals rotate too.
    this.rotateAnimals();
    const restocked = this.maybeRestock();
    for (const npc of TownNpc.values()) {
      const state = this.state(npc);
      if (state.alive) {
        state.currentHp = npc.maxHp;
        state.layOnHandsPool = -1;
        state.smiteUses = -1;
        state.greaterSmiteUses = -1;
      }
    }
    return restocked;
  }

  // ------------------------------------------------------------------
  // Persistence: the Storage seam's town document
  // ------------------------------------------------------------------

  static load(): Town {
    const text = Storage.current.readTown();
    let town: Town;
    if (text == null) {
      town = new Town();
    } else {
      try {
        town = Town.fromJson(text);
      } catch (e) {
        // Never silently wipe the town: keep the corrupt document.
        Storage.current.backupCorrupt("town", "town.json", text);
        console.error("town.json could not be read ("
          + (e instanceof Error ? e.message : String(e))
          + "); backed up to town.json.corrupt and a fresh town started.");
        town = new Town();
      }
    }
    town.syncNpcSheets();
    return town;
  }

  /**
   * Mirror Rose/Elior/Erika into npcs/town-<name>.npc. town.json
   * stays authoritative for town services/state; these sheets are
   * the registry copies every generated NPC gets.
   */
  syncNpcSheets(): void {
    for (const npc of TownNpc.values()) {
      const record = new NpcRegistry.Record();
      record.id = "town-" + npc.name.toLowerCase();
      record.origin = "town";
      record.sheet = npc.toSheet();
      const state = this.state(npc);
      record.currentHp = state.currentHp;
      record.opinion = state.opinion;
      record.alive = state.alive;
      record.dialogueVisits = state.dialogueVisits;
      record.dialogueVisitsBy = new Map(state.dialogueVisitsBy);
      record.dialogueTopicsDone = [...state.dialogueTopicsDone];
      record.dialogueOpinionSeen = [...state.dialogueOpinionSeen];
      switch (npc) {
        case TownNpc.ROSE: record.coins = this.roseTill.copy(); break;
        case TownNpc.ELIOR: record.coins = this.bankReserve.copy(); break;
        case TownNpc.ERIKA: record.coins = this.innTill.copy(); break;
        case TownNpc.ALI: record.coins = this.aliTill.copy(); break;
        case TownNpc.MOUSEY: record.coins = this.churchTill.copy(); break;
        case TownNpc.LAMP: record.coins = this.lampCoins.copy(); break;
        case TownNpc.SKYE: record.coins = this.skyeTill.copy(); break;
        case TownNpc.LIEFLING: record.coins = this.mayorTill.copy(); break;
        case TownNpc.BEN: record.coins = this.benTill.copy(); break;
      }
      const existing = NpcRegistry.byId(record.id);
      if (existing != null) {
        record.helped = existing.helped;
        record.healed = existing.healed;
        record.robbed = existing.robbed;
        record.attacked = existing.attacked;
        record.harmed = existing.harmed;
        record.timesMet = existing.timesMet;
        record.lastCharacter = existing.lastCharacter;
      }
      NpcRegistry.write(record);
    }
  }

  save(): void {
    Storage.current.writeTown(this.toJson());
    this.syncNpcSheets();
  }

  toJson(): string {
    const json: JsonObject = {};
    json["version"] = Town.VERSION;
    json["name"] = this.name;
    const stock: JsonObject = {};
    for (const [name, quantity] of this.roseStock) {
      stock[name] = quantity;
    }
    json["rose_stock"] = stock;
    const stockMax: JsonObject = {};
    for (const [name, quantity] of this.roseStockMax) {
      stockMax[name] = quantity;
    }
    json["rose_stock_max"] = stockMax;
    json["rose_till"] = Town.coinsJson(this.roseTill);
    json["shipments_delivered"] = this.shipmentsDelivered;
    json["bank_account_open"] = this.bankAccountOpen;
    json["bank_balance"] = Town.coinsJson(this.bankBalance);
    json["bank_interest_pending"] = this.pendingBankInterestCopper;
    json["bank_reserve"] = Town.coinsJson(this.bankReserve);
    json["inn_storage"] = [...this.innStorage];
    json["inn_till"] = Town.coinsJson(this.innTill);
    json["runs_since_restock"] = this.runsSinceRestock;
    json["new_characters_since_restock"] = this.newCharactersSinceRestock;
    json["restock_count"] = this.restockCount;
    json["pending_restock_notice"] = this.pendingRestockNotice;
    const innFood: JsonObject = {};
    for (const [name, quantity] of this.innFoodStock) {
      innFood[name] = quantity;
    }
    json["inn_food_stock"] = innFood;
    const innFoodMax: JsonObject = {};
    for (const [name, quantity] of this.innFoodStockMax) {
      innFoodMax[name] = quantity;
    }
    json["inn_food_stock_max"] = innFoodMax;
    const aliStockJson: JsonObject = {};
    for (const [name, quantity] of this.aliStock) {
      aliStockJson[name] = quantity;
    }
    json["ali_stock"] = aliStockJson;
    const aliStockMaxJson: JsonObject = {};
    for (const [name, quantity] of this.aliStockMax) {
      aliStockMaxJson[name] = quantity;
    }
    json["ali_stock_max"] = aliStockMaxJson;
    json["ali_till"] = Town.coinsJson(this.aliTill);
    json["ali_shipments_delivered"] = this.aliShipmentsDelivered;
    json["church_till"] = Town.coinsJson(this.churchTill);
    json["lamp_tile"] = this.lampTileId;
    json["lamp_mood"] = this.lampMood;
    json["lamp_coins"] = Town.coinsJson(this.lampCoins);
    json["lamp_gifts"] = this.lampGifts;
    // v7 animals + rooftop search state.
    const affection: JsonObject = {};
    for (const [animalId, byCharacter] of this.animalAffection) {
      const inner: JsonObject = {};
      for (const [characterName, points] of byCharacter) {
        inner[characterName] = points;
      }
      affection[animalId] = inner;
    }
    const affectionSerial: JsonObject = {};
    for (const [key, serial] of this.animalAffectionSerial) {
      affectionSerial[key] = serial;
    }
    const feedSerial: JsonObject = {};
    for (const [key, serial] of this.animalFeedSerial) {
      feedSerial[key] = serial;
    }
    const feedOpinion: JsonObject = {};
    for (const [name, total] of this.animalFeedOpinion) {
      feedOpinion[name] = total;
    }
    const feedOpinionSerial: JsonObject = {};
    for (const [name, serial] of this.animalFeedOpinionSerial) {
      feedOpinionSerial[name] = serial;
    }
    json["animals"] = {
      serial: this.animalSerial,
      steps: this.animalSteps,
      active: this.activeAnimals.map((a) => ({ id: a.id, tile: a.tileId })),
      affection,
      affection_serial: affectionSerial,
      feed_serial: feedSerial,
      feed_opinion: feedOpinion,
      feed_opinion_serial: feedOpinionSerial,
      pending_notice: this.pendingAnimalNotice,
      last_guest: this.lastAnimalGuestId,
    };
    const rooftopSearched: JsonObject = {};
    for (const [roofId, cycle] of this.rooftopSearchedCycle) {
      rooftopSearched[roofId] = cycle;
    }
    json["rooftop_searched"] = rooftopSearched;
    json["quest_board"] = this.questBoard.map((q) => Town.questJson(q));
    json["active_quests"] = this.activeQuests.map((q) => Town.questJson(q));
    const completions: JsonObject = {};
    for (const [template, count] of this.questCompletions) {
      completions[template] = count;
    }
    json["quest_completions"] = completions;
    json["quest_serial"] = this.questSerial;
    json["small_opinion_seen"] = [...this.smallOpinionSeen];
    json["skye_stock"] = [...this.skyeStock];
    json["skye_stock_sources"] = this.skyeStock.map(
      (_, i) => this.skyeStockSources[i] ?? "");
    json["skye_stock_from"] = this.skyeStockFrom;
    json["skye_till"] = Town.coinsJson(this.skyeTill);
    const npcsJson: JsonObject = {};
    for (const npc of TownNpc.values()) {
      const state = this.state(npc);
      const npcJson: JsonObject = {};
      npcJson["alive"] = state.alive;
      npcJson["opinion"] = state.opinion;
      npcJson["current_hp"] = state.currentHp;
      npcJson["lay_on_hands_pool"] = state.layOnHandsPool;
      npcJson["smite_uses"] = state.smiteUses;
      npcJson["greater_smite_uses"] = state.greaterSmiteUses;
      npcJson["dialogue_visits"] = state.dialogueVisits;
      const visitsBy: JsonObject = {};
      for (const [name, count] of state.dialogueVisitsBy) {
        visitsBy[name] = count;
      }
      npcJson["dialogue_visits_by"] = visitsBy;
      npcJson["dialogue_topics_done"] = [...state.dialogueTopicsDone];
      npcJson["dialogue_opinion_seen"] = [...state.dialogueOpinionSeen];
      npcsJson[npc.name] = npcJson;
    }
    json["npcs"] = npcsJson;
    const pools: JsonObject = {};
    for (const [tileId, pool] of this.lootPools) {
      const poolJson: JsonObject = {};
      poolJson["items"] = [...pool.items];
      poolJson["coins"] = Town.coinsJson(pool.coins);
      pools[tileId] = poolJson;
    }
    json["loot_pools"] = pools;
    json["characters_seen"] = [...this.charactersSeen];
    json["last_character"] = this.lastCharacterName;
    json["last_death"] = this.lastDeathName;
    json["deaths"] = this.deaths;
    json["town_bosses_beaten"] = this.townBossesBeaten;
    json["gravestones"] = this.gravestones.map((stone) => {
      const stoneJson: JsonObject = {};
      stoneJson["name"] = stone.name;
      stoneJson["epitaph"] = stone.epitaph;
      stoneJson["memorial"] = stone.memorial;
      return stoneJson;
    });
    // v8: layout, feature-update stamp, mayor, home, soft time.
    json["features_updated"] = this.featuresUpdated;
    const positions: JsonObject = {};
    for (const id of LAYOUT_TILE_IDS) {
      const pos = this.layout.positions[id];
      if (pos != null) {
        positions[id] = { x: pos.x, y: pos.y };
      }
    }
    json["layout"] = {
      seed: this.layout.seed,
      move_count: this.layout.moveCount,
      legacy: this.layout.legacy,
      positions,
      flavor: { ...this.layout.flavor },
    };
    json["mayor"] = {
      ...mayorToJson(this.mayorProfile),
      till: Town.coinsJson(this.mayorTill),
    };
    json["home"] = this.home.toJson();
    json["time"] = { ticks: this.clock.ticks };
    // v9: Ben's till + forge-arrival notice.
    json["ben_till"] = Town.coinsJson(this.benTill);
    json["pending_forge_notice"] = this.pendingForgeNotice;
    return JSON.stringify(json, null, 2);
  }

  static fromJson(text: string): Town {
    const parsed: unknown = JSON.parse(text);
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("town document is not a JSON object");
    }
    const json = parsed as JsonObject;
    const town = new Town();
    // Migration: towns saved before names existed get one on first
    // load and keep it forever after (saved back on next save).
    town.name = typeof json["name"] === "string" && (json["name"] as string).trim() !== ""
      ? json["name"] as string : TownName.generate();
    town.roseStock.clear();
    const stock = Town.reqObject(json, "rose_stock");
    for (const [name, quantity] of Object.entries(stock)) {
      town.roseStock.set(name, Town.asInt(quantity, "rose_stock." + name));
    }
    town.roseTill = Town.coinsFromJson(Town.optObject(json, "rose_till"));
    town.shipmentsDelivered = Town.reqInt(json, "shipments_delivered");
    town.roseStockMax.clear();
    if ("rose_stock_max" in json) {
      for (const [name, quantity] of Object.entries(Town.reqObject(json, "rose_stock_max"))) {
        town.roseStockMax.set(name, Town.asInt(quantity, "rose_stock_max." + name));
      }
    } else {
      // Pre-notation save: rebuild peaks from every shipment the
      // town has received, so "(3/10 in stock)" keeps its 10.
      for (let tier = 0; tier < Math.min(town.shipmentsDelivered, Town.SHIPMENTS.length); tier++) {
        for (const entry of Town.SHIPMENTS[tier]) {
          town.roseStockMax.set(entry[0],
            (town.roseStockMax.get(entry[0]) ?? 0) + entry[1]);
        }
      }
    }
    // v5 migration: cheap wine joined Rose's tier-1 stock (Lamp's
    // quest). Towns that predate it get the listing once; a
    // sold-out listing (quantity 0) is left sold out.
    if (!town.roseStock.has("Bottle of Cheap Wine")) {
      town.roseStock.set("Bottle of Cheap Wine", 3);
    }
    for (const name of town.roseStock.keys()) {
      Town.noteStockPeak(town.roseStock, town.roseStockMax, name);
    }
    town.bankAccountOpen = Town.reqBool(json, "bank_account_open");
    town.bankBalance = Town.coinsFromJson(Town.optObject(json, "bank_balance"));
    town.pendingBankInterestCopper = "bank_interest_pending" in json
      ? Town.reqInt(json, "bank_interest_pending") : 0;
    town.bankReserve = Town.coinsFromJson(Town.optObject(json, "bank_reserve"));
    town.innStorage.length = 0;
    for (const element of Town.reqArray(json, "inn_storage")) {
      town.innStorage.push(Town.asString(element, "inn_storage"));
    }
    town.innTill = Town.coinsFromJson(Town.optObject(json, "inn_till"));
    // v6 restock counters + inn menu; absent in older towns
    // (counters start at zero, menu is the fresh one from the
    // constructor, Rose's shelves load exactly as saved).
    town.runsSinceRestock = "runs_since_restock" in json
      ? Town.reqInt(json, "runs_since_restock") : 0;
    town.newCharactersSinceRestock = "new_characters_since_restock" in json
      ? Town.reqInt(json, "new_characters_since_restock") : 0;
    town.restockCount = "restock_count" in json
      ? Town.reqInt(json, "restock_count") : 0;
    town.pendingRestockNotice = "pending_restock_notice" in json
      && Town.reqBool(json, "pending_restock_notice");
    if ("inn_food_stock" in json) {
      town.innFoodStock.clear();
      for (const [name, quantity] of Object.entries(
          Town.reqObject(json, "inn_food_stock"))) {
        town.innFoodStock.set(name, Town.asInt(quantity, "inn_food_stock." + name));
      }
      town.innFoodStockMax.clear();
      if ("inn_food_stock_max" in json) {
        for (const [name, quantity] of Object.entries(
            Town.reqObject(json, "inn_food_stock_max"))) {
          town.innFoodStockMax.set(name,
            Town.asInt(quantity, "inn_food_stock_max." + name));
        }
      }
      for (const name of town.innFoodStock.keys()) {
        Town.noteStockPeak(town.innFoodStock, town.innFoodStockMax, name);
      }
    }
    if ("ali_stock" in json) {
      town.aliStock.clear();
      for (const [name, quantity] of Object.entries(Town.reqObject(json, "ali_stock"))) {
        town.aliStock.set(name, Town.asInt(quantity, "ali_stock." + name));
      }
      town.aliTill = Town.coinsFromJson(Town.optObject(json, "ali_till"));
      town.aliShipmentsDelivered = "ali_shipments_delivered" in json
        ? Town.reqInt(json, "ali_shipments_delivered") : 1;
      town.churchTill = Town.coinsFromJson(Town.optObject(json, "church_till"));
      town.aliStockMax.clear();
      if ("ali_stock_max" in json) {
        for (const [name, quantity] of Object.entries(Town.reqObject(json, "ali_stock_max"))) {
          town.aliStockMax.set(name, Town.asInt(quantity, "ali_stock_max." + name));
        }
      } else {
        for (let tier = 0; tier < Math.min(town.aliShipmentsDelivered,
          Town.ALI_SHIPMENTS.length); tier++) {
          for (const spell of Town.ALI_SHIPMENTS[tier]) {
            town.aliStockMax.set(spell, (town.aliStockMax.get(spell) ?? 0) + 1);
          }
        }
      }
      for (const spell of town.aliStock.keys()) {
        Town.noteStockPeak(town.aliStock, town.aliStockMax, spell);
      }
    }
    if ("lamp_tile" in json) {
      town.lampTileId = Town.reqString(json, "lamp_tile");
      town.lampMood = "lamp_mood" in json ? Town.reqInt(json, "lamp_mood") : 0;
      if ("lamp_coins" in json) {
        town.lampCoins = Town.coinsFromJson(Town.optObject(json, "lamp_coins"));
      }
      town.lampGifts = "lamp_gifts" in json ? Town.reqInt(json, "lamp_gifts") : 0;
    }
    // v7 animals + rooftops; absent in older towns (migration:
    // Major + a guest seeded from the loaded town name).
    town.activeAnimals.length = 0;
    if ("animals" in json) {
      const animals = Town.reqObject(json, "animals");
      town.animalSerial = "serial" in animals
        ? Town.asInt(animals["serial"], "animals.serial") : 0;
      town.animalSteps = "steps" in animals
        ? Town.asInt(animals["steps"], "animals.steps") : 0;
      if (Array.isArray(animals["active"])) {
        for (const element of animals["active"] as unknown[]) {
          if (element != null && typeof element === "object"
              && !Array.isArray(element)) {
            const entry = element as JsonObject;
            const id = Town.asString(entry["id"], "animals.active.id");
            if (animalById(id) != null) {
              town.activeAnimals.push({ id,
                tileId: Town.asString(entry["tile"], "animals.active.tile") });
            }
          }
        }
      }
      if (animals["affection"] != null
          && typeof animals["affection"] === "object") {
        for (const [animalId, inner] of Object.entries(
            animals["affection"] as JsonObject)) {
          if (inner != null && typeof inner === "object"
              && !Array.isArray(inner)) {
            const byCharacter = new Map<string, number>();
            for (const [characterName, points] of Object.entries(
                inner as JsonObject)) {
              byCharacter.set(characterName,
                Town.asInt(points, "animals.affection"));
            }
            town.animalAffection.set(animalId, byCharacter);
          }
        }
      }
      if (animals["affection_serial"] != null
          && typeof animals["affection_serial"] === "object") {
        for (const [key, serial] of Object.entries(
            animals["affection_serial"] as JsonObject)) {
          town.animalAffectionSerial.set(key,
            Town.asInt(serial, "animals.affection_serial"));
        }
      }
      const loadSerialMap = (key: string, into: Map<string, number>): void => {
        const raw = animals[key];
        if (raw != null && typeof raw === "object" && !Array.isArray(raw)) {
          for (const [name, value] of Object.entries(raw as JsonObject)) {
            into.set(name, Town.asInt(value, "animals." + key));
          }
        }
      };
      loadSerialMap("feed_serial", town.animalFeedSerial);
      loadSerialMap("feed_opinion", town.animalFeedOpinion);
      loadSerialMap("feed_opinion_serial", town.animalFeedOpinionSerial);
      town.pendingAnimalNotice = typeof animals["pending_notice"] === "string"
        ? animals["pending_notice"] : "";
      town.lastAnimalGuestId = typeof animals["last_guest"] === "string"
        ? animals["last_guest"] : "";
    }
    town.ensureAnimals();
    if ("rooftop_searched" in json) {
      for (const [roofId, cycle] of Object.entries(
          Town.reqObject(json, "rooftop_searched"))) {
        town.rooftopSearchedCycle.set(roofId,
          Town.asInt(cycle, "rooftop_searched"));
      }
    }
    const npcsJson = Town.reqObject(json, "npcs");
    for (const npc of TownNpc.values()) {
      const npcJson = Town.optObject(npcsJson, npc.name);
      if (npcJson == null) {
        continue;
      }
      const state = town.state(npc);
      state.alive = Town.reqBool(npcJson, "alive");
      state.opinion = Town.reqInt(npcJson, "opinion");
      // Clamp to the (possibly rebalanced) maximum; a v1 Erika
      // at 60 HP becomes a 44 HP paladin, not a 60 HP one.
      state.currentHp = Math.min(Town.reqInt(npcJson, "current_hp"), npc.maxHp);
      state.layOnHandsPool = Town.getOrMinusOne(npcJson, "lay_on_hands_pool");
      state.smiteUses = Town.getOrMinusOne(npcJson, "smite_uses");
      state.greaterSmiteUses = Town.getOrMinusOne(npcJson, "greater_smite_uses");
      // v4 dialogue state; absent in older towns (migration).
      state.dialogueVisits = "dialogue_visits" in npcJson
        ? Town.asInt(npcJson["dialogue_visits"], "dialogue_visits") : 0;
      if ("dialogue_visits_by" in npcJson
          && typeof npcJson["dialogue_visits_by"] === "object"
          && npcJson["dialogue_visits_by"] !== null) {
        for (const [name, count] of Object.entries(
            npcJson["dialogue_visits_by"] as JsonObject)) {
          state.dialogueVisitsBy.set(name, Town.asInt(count, "dialogue_visits_by"));
        }
      }
      if (Array.isArray(npcJson["dialogue_topics_done"])) {
        state.dialogueTopicsDone = (npcJson["dialogue_topics_done"] as unknown[])
          .map((v) => Town.asString(v, "dialogue_topics_done"));
      }
      if (Array.isArray(npcJson["dialogue_opinion_seen"])) {
        state.dialogueOpinionSeen = (npcJson["dialogue_opinion_seen"] as unknown[])
          .map((v) => Town.asString(v, "dialogue_opinion_seen"));
      }
    }
    town.lootPools.clear();
    if ("loot_pools" in json) {
      const pools = Town.reqObject(json, "loot_pools");
      for (const [tileId, value] of Object.entries(pools)) {
        const pool = new LootPool();
        if (value == null || typeof value !== "object" || Array.isArray(value)) {
          throw new Error("loot_pools." + tileId + " is not an object");
        }
        const poolJson = value as JsonObject;
        for (const element of Town.reqArray(poolJson, "items")) {
          pool.items.push(Town.asString(element, "loot_pools." + tileId + ".items"));
        }
        pool.coins = Town.coinsFromJson(Town.optObject(poolJson, "coins"));
        town.lootPools.set(tileId, pool);
      }
    }
    town.charactersSeen.length = 0;
    for (const element of Town.reqArray(json, "characters_seen")) {
      town.charactersSeen.push(Town.asString(element, "characters_seen"));
    }
    town.lastCharacterName = Town.reqString(json, "last_character");
    town.lastDeathName = Town.reqString(json, "last_death");
    town.deaths = Town.reqInt(json, "deaths");
    town.townBossesBeaten = Town.reqInt(json, "town_bosses_beaten");
    if (Array.isArray(json["gravestones"])) {
      town.gravestones.length = 0;
      for (const element of json["gravestones"] as unknown[]) {
        if (element == null || typeof element !== "object" || Array.isArray(element)) {
          throw new Error("gravestones entry is not an object");
        }
        const stoneJson = element as JsonObject;
        town.gravestones.push(new Gravestone(
          Town.reqString(stoneJson, "name"),
          Town.reqString(stoneJson, "epitaph"),
          "memorial" in stoneJson && Town.reqBool(stoneJson, "memorial")));
      }
    }
    // v5 quests + Skye; absent in older towns (migration: fresh
    // board, one potion, Skye alive by absent NPC state).
    if (Array.isArray(json["quest_board"])) {
      town.questBoard.length = 0;
      for (const element of json["quest_board"] as unknown[]) {
        town.questBoard.push(Town.questFromJson(element));
      }
    }
    if (Array.isArray(json["active_quests"])) {
      town.activeQuests.length = 0;
      for (const element of json["active_quests"] as unknown[]) {
        town.activeQuests.push(Town.questFromJson(element));
      }
    }
    if ("quest_completions" in json) {
      town.questCompletions.clear();
      for (const [template, count] of Object.entries(
          Town.reqObject(json, "quest_completions"))) {
        town.questCompletions.set(template,
          Town.asInt(count, "quest_completions"));
      }
    }
    town.questSerial = "quest_serial" in json
      ? Town.reqInt(json, "quest_serial") : 0;
    if (Array.isArray(json["small_opinion_seen"])) {
      town.smallOpinionSeen.length = 0;
      for (const element of json["small_opinion_seen"] as unknown[]) {
        town.smallOpinionSeen.push(Town.asString(element, "small_opinion_seen"));
      }
    }
    if (Array.isArray(json["skye_stock"])) {
      town.skyeStock.length = 0;
      for (const element of json["skye_stock"] as unknown[]) {
        town.skyeStock.push(Town.asString(element, "skye_stock"));
      }
    }
    town.skyeStockFrom = "skye_stock_from" in json
      ? Town.reqString(json, "skye_stock_from") : "";
    // Migration: old saves have one provenance for all stock.
    town.skyeStockSources.length = 0;
    if (Array.isArray(json["skye_stock_sources"])) {
      for (const element of json["skye_stock_sources"] as unknown[]) {
        town.skyeStockSources.push(Town.asString(element, "skye_stock_sources"));
      }
    }
    while (town.skyeStockSources.length < town.skyeStock.length) {
      town.skyeStockSources.push(town.skyeStockFrom);
    }
    if ("skye_till" in json) {
      town.skyeTill = Town.coinsFromJson(Town.optObject(json, "skye_till"));
    }
    if (!("quest_board" in json)) {
      // Migration only: a saved board loads exactly as saved
      // (accepting a posting leaves three up until turn-in).
      Quests.ensureBoard(town);
    }
    // v8 migration (opt-in): pre-0.5.0 saves (no features_updated
    // stamp) load with the LEGACY layout and new tiles unreachable;
    // the main menu offers the one-time update. Nothing else about
    // the town changes here -- stock, bank, storage, graveyard,
    // NPC memory/opinion, quests, and home load exactly as saved.
    // v9: Ben's forge. A post-0.5.0 town whose save predates it
    // (version < 9, or a layout with no blacksmith position) gets
    // ONLY the forge synthesized into its layout -- every other
    // position byte-identical -- plus pendingForgeNotice so the
    // player hears Ben has set up shop. A pre-0.5.0 town keeps
    // the forge parked in the legacy layout, no notice, until
    // updateTownFeatures regenerates including the forge.
    const savedVersion = typeof json["version"] === "number"
      ? Math.trunc(json["version"]) : 0;
    if ("ben_till" in json) {
      town.benTill = Town.coinsFromJson(Town.optObject(json, "ben_till"));
    }
    town.pendingForgeNotice = json["pending_forge_notice"] === true;
    const rawLayout = json["layout"];
    const rawPositions = rawLayout != null
        && typeof rawLayout === "object" && !Array.isArray(rawLayout)
      ? (rawLayout as JsonObject)["positions"] : null;
    const layoutHadForge = rawPositions != null
      && typeof rawPositions === "object"
      && !Array.isArray(rawPositions)
      && "blacksmith" in (rawPositions as JsonObject);
    town.featuresUpdated = json["features_updated"] === true;
    const savedLayout = sanitizeLayout(json["layout"]);
    if (town.featuresUpdated) {
      town.layout = savedLayout != null && !savedLayout.legacy
        ? savedLayout
        : generateLayout(foundingSeed(town.name), 0);
      if (savedVersion < 9 || !layoutHadForge) {
        town.pendingForgeNotice = true;
      }
    } else {
      town.layout = legacyLayout();
      town.pendingForgeNotice = false;
    }
    const mayorJson = Town.optObject(json, "mayor");
    town.mayorProfile = mayorFromJson(mayorJson)
      ?? dealMayor(town.name + "|" + town.layout.moveCount);
    if (mayorJson != null && "till" in mayorJson) {
      town.mayorTill = Town.coinsFromJson(
        Town.optObject(mayorJson, "till"));
    }
    town.home = HomeState.fromJson(json["home"]);
    const timeJson = Town.optObject(json, "time");
    town.clock = new TownClock(
      timeJson != null && typeof timeJson["ticks"] === "number"
        ? timeJson["ticks"] : 0);
    town.applyLayoutAndMayor();
    town.ensureAnimals();
    return town;
  }

  private static questJson(quest: Quests.Quest): JsonObject {
    const json: JsonObject = {};
    json["id"] = quest.id;
    json["template"] = quest.template;
    json["giver"] = quest.giver;
    json["kind"] = quest.kind;
    json["title"] = quest.title;
    json["blurb"] = quest.blurb;
    json["target"] = quest.target;
    json["goal"] = quest.goal;
    json["progress"] = quest.progress;
    json["baseline"] = quest.baseline;
    json["reward_copper"] = quest.rewardCopper;
    if (quest.rewardItem != null) {
      json["reward_item"] = quest.rewardItem;
    }
    json["opinion"] = quest.opinion;
    json["accepted_by"] = quest.acceptedBy;
    json["board"] = quest.board;
    json["cat_color"] = quest.catColor;
    json["cat_tile"] = quest.catTile;
    json["cat_carried"] = quest.catCarried;
    json["cat_clue_level"] = quest.catClueLevel;
    json["cat_clue_sources"] = [...quest.catClueSources];
    json["cat_last_clue"] = quest.catLastClue;
    return json;
  }

  private static questFromJson(element: unknown): Quests.Quest {
    if (element == null || typeof element !== "object"
      || Array.isArray(element)) {
      throw new Error("quest entry is not an object");
    }
    const json = element as JsonObject;
    const quest = new Quests.Quest();
    quest.id = Town.reqString(json, "id");
    quest.template = Town.reqString(json, "template");
    quest.giver = Town.reqString(json, "giver");
    quest.kind = Town.reqString(json, "kind") as Quests.Kind;
    quest.title = Town.reqString(json, "title");
    quest.blurb = Town.reqString(json, "blurb");
    quest.target = Town.reqString(json, "target");
    quest.goal = Town.reqInt(json, "goal");
    quest.progress = Town.reqInt(json, "progress");
    quest.baseline = Town.reqInt(json, "baseline");
    quest.rewardCopper = Town.reqInt(json, "reward_copper");
    quest.rewardItem = "reward_item" in json
      ? Town.reqString(json, "reward_item") : null;
    quest.opinion = Town.reqInt(json, "opinion");
    quest.acceptedBy = Town.reqString(json, "accepted_by");
    quest.board = (typeof json["board"] === "string"
      ? json["board"] : Quests.boardForTemplate(quest.template)) as Quests.Board;
    quest.catColor = Town.reqString(json, "cat_color");
    quest.catTile = Town.reqString(json, "cat_tile");
    quest.catCarried = json["cat_carried"] === true;
    quest.catClueLevel = "cat_clue_level" in json
      ? Town.asInt(json["cat_clue_level"], "cat_clue_level") : 0;
    quest.catClueSources = Array.isArray(json["cat_clue_sources"])
      ? (json["cat_clue_sources"] as unknown[])
        .map((v) => Town.asString(v, "cat_clue_sources")) : [];
    quest.catLastClue = typeof json["cat_last_clue"] === "string"
      ? json["cat_last_clue"] : "";
    return quest;
  }

  static coinsJson(coins: Coins): JsonObject {
    const json: JsonObject = {};
    json["copper"] = coins.get(Coins.CP);
    json["silver"] = coins.get(Coins.SP);
    json["electrum"] = coins.get(Coins.EP);
    json["gold"] = coins.get(Coins.GP);
    json["platinum"] = coins.get(Coins.PP);
    return json;
  }

  static coinsFromJson(json: JsonObject | null): Coins {
    if (json == null) {
      return new Coins();
    }
    return new Coins(Town.getOrZero(json, "copper"), Town.getOrZero(json, "silver"),
      Town.getOrZero(json, "electrum"), Town.getOrZero(json, "gold"),
      Town.getOrZero(json, "platinum"));
  }

  private static getOrMinusOne(json: JsonObject, key: string): number {
    return key in json ? Town.asInt(json[key], key) : -1;
  }

  private static getOrZero(json: JsonObject, key: string): number {
    return key in json ? Town.asInt(json[key], key) : 0;
  }

  // Gson getAsInt/getAsBoolean/getAsString/getAsJsonObject throw on
  // missing or wrong-typed required fields; mirror that so a corrupt
  // document takes the backup path instead of half-loading.
  private static asInt(value: unknown, key: string): number {
    if (typeof value === "number") {
      return Math.trunc(value);
    }
    if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
      return parseInt(value.trim(), 10);
    }
    throw new Error("town document field " + key + " is not an integer");
  }

  private static asString(value: unknown, key: string): string {
    if (typeof value === "string") {
      return value;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    throw new Error("town document field " + key + " is not a string");
  }

  private static reqInt(json: JsonObject, key: string): number {
    if (!(key in json)) {
      throw new Error("town document is missing " + key);
    }
    return Town.asInt(json[key], key);
  }

  private static reqBool(json: JsonObject, key: string): boolean {
    if (!(key in json)) {
      throw new Error("town document is missing " + key);
    }
    const value = json[key];
    if (typeof value === "boolean") {
      return value;
    }
    if (typeof value === "string") {
      return value.toLowerCase() === "true";
    }
    throw new Error("town document field " + key + " is not a boolean");
  }

  private static reqString(json: JsonObject, key: string): string {
    if (!(key in json)) {
      throw new Error("town document is missing " + key);
    }
    return Town.asString(json[key], key);
  }

  private static reqObject(json: JsonObject, key: string): JsonObject {
    const value = Town.optObject(json, key);
    if (value == null) {
      throw new Error("town document is missing " + key);
    }
    return value;
  }

  private static optObject(json: JsonObject, key: string): JsonObject | null {
    const value = json[key];
    if (value == null) {
      return null;
    }
    if (typeof value !== "object" || Array.isArray(value)) {
      throw new Error("town document field " + key + " is not an object");
    }
    return value as JsonObject;
  }

  private static reqArray(json: JsonObject, key: string): unknown[] {
    const value = json[key];
    if (!Array.isArray(value)) {
      throw new Error("town document field " + key + " is not an array");
    }
    return value as unknown[];
  }

  /** Resolve a stocked item name to the catalog item, or null. */
  static catalogItem(name: string): Item | null {
    return Items.byName(name);
  }
}

// Java nested-type spellings for importers:
// Town.LootPool, Town.NpcState, Town.Gravestone
export namespace Town {
  export type LootPool = import("./Town.js").LootPool;
  export type NpcState = import("./Town.js").NpcState;
  export type Gravestone = import("./Town.js").Gravestone;
}
