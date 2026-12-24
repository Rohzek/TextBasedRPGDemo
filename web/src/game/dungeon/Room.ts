import { Coins } from "../character/Coins.js";
import type { DroppedItem } from "../items/DroppedItems.js";
import { NpcRegistry } from "../npc/NpcRegistry.js";
import { NpcSheet } from "../npc/NpcSheet.js";
import { Direction } from "./Direction.js";

/**
 * One dungeon room: grid position, exits, contents, and the state that
 * changes as the player explores (visited, searched, looted, enemy
 * alive). Everything here is plain data so a run save is just JSON and
 * the TypeScript port can mirror the shape exactly.
 *
 * Enemy state is stored denormalized (name, AC, XP, action hit dice,
 * preset loot) so a fled-from enemy keeps its wounds and a boss keeps
 * its guaranteed loot across save/load.
 *
 * Java's EnumSet<Direction> exits becomes a Set<Direction>; iteration
 * sites that need Java's ordinal order use Direction.values() and
 * exits.has(...) (as the Java code already does in most places).
 * Nullable Java String fields are `string | null`, initialized null.
 */
export class Room {
  id: number;
  x: number;
  y: number;
  exits: Set<Direction> = new Set<Direction>();
  kind: Room.Kind = Room.Kind.EMPTY;
  /** Feature key for FEATURE rooms ("cracked wall", "chest", ...), else null. */
  feature: string | null = null;
  /** Seeded template description; stable on revisit and after reload. */
  description = "";
  /** Extra seeded detail shown only by "look around". */
  lookDescription = "";

  // Enemy (COMBAT, BOSS, or a mimic hiding in a chest feature).
  enemyName: string | null = null;
  enemyBaseName: string | null = null;
  boss = false;
  mimic = false;
  enemyHp = 0;
  enemyMaxHp = 0;
  enemyAc = 0;
  enemyXp = 0;
  enemyAttackBonus = 0;
  /** "ActionName|hitDice" entries, already floor-scaled. */
  enemyActions: string[] = [];
  enemyLootItems: string[] = [];
  /** Exact coins the enemy carries; never condensed. */
  enemyLootCoins: Coins = new Coins();

  // Loot lying in the open vs. hidden until searched/interacted.
  lootItems: string[] = [];
  /** Exact loose coins in the open / hidden; never condensed. */
  lootCoins: Coins = new Coins();
  hiddenItems: string[] = [];
  hiddenCoins: Coins = new Coins();

  // NPC (kind NPC): display name and flavor key.
  npcName: string | null = null;
  npcKind: string | null = null;
  // Wounded adventurer (npcKind "wounded"): injury, seeded reward,
  // and resolution state. Persists in the .run save; leaving them
  // means they are still here when you return.
  npcHp = 0;
  npcMaxHp = 0;
  npcResolved = false;
  npcPartialReward = false;
  npcRewardItem: string | null = null;
  npcRewardCoins: Coins = new Coins();
  // Full NPC sheet (same rules as town NPCs) + registry memory.
  // Persists in .run; identity/opinion/history also write back to
  // the npcs/<id>.npc sheet file via NpcRegistry.
  npcId: string | null = null;
  npcPersonalName: string | null = null;
  npcRace: string | null = null;
  npcClass: string | null = null;
  npcLevel = 0;
  npcAlignment: string | null = null;
  npcStats: number[] = [];
  npcWeapon: string | null = null;
  npcArmor: string[] = [];
  npcShield: string | null = null;
  npcCarried: string[] = [];
  /** Dungeon merchant trade stock (npcKind "merchant"), finite. */
  npcStock: string[] = [];
  npcCoins: Coins = new Coins();
  npcOpinion = 0;
  npcStealDc = 12;
  npcDead = false;
  npcReturning = false;
  npcHelped = false;
  npcHealedFlag = false;
  npcRobbed = false;
  npcAttacked = false;
  npcHarmed = false;
  npcTimesMet = 0;
  npcPersonality: string[] = [];
  npcDialogueVisits = 0;
  npcDialogueVisitsBy: Map<string, number> = new Map();
  npcDialogueTopicsDone: string[] = [];
  npcDialogueOpinionSeen: string[] = [];
  npcLayPool = -1;
  npcSmites = -1;
  npcGreaterSmites = -1;
  npcSecondWindUsed = false;

  // Exploration state.
  visited = false;
  /** Looked around: entry then shows the expanded description. */
  lookedAround = false;
  /** Examined something here (dynamic text: familiar, fastest). */
  examined = false;
  /**
   * Times this room's description has been shown this run
   * (dynamic text: 0 = first visit at base speed, then repeat).
   */
  descriptionsShown = 0;
  searched = false;
  featureResolved = false;
  npcTalked = false;
  /** Chalk-marked by the player: shows as x on the dungeon map. */
  marked = false;
  /** Chest feature with a lock (thieves' tools/crowbar/Strength). */
  featureLocked = false;
  /**
   * Player attacked this chest and it was only a chest (0.5.0):
   * dented, no benefit, loot/lock untouched. Save-compat: defaults
   * false for old run saves; RunSave may persist it as an optional
   * field (see INTEGRATION-C.md) -- losing it on reload only loses
   * the dent flavor, never loot or state that matters.
   */
  chestDented = false;
  /** Scattered hazard waiting for a fight: "ball bearings" etc. */
  hazard: string | null = null;
  /** Herbalism forage already gathered here this run. */
  foraged = false;
  /**
   * Dark room: description stays terse/non-visual until lit
   * (Light cantrip sets lit). Generated seeded by hash (see
   * Descriptions.darkForRoom); both flags persist in the run save.
   * Non-dark rooms are simply lit from the start.
   */
  dark = false;
  lit = true;
  /** Player brought light here: search/mimic bonuses apply. */
  illuminated = false;
  /**
   * Permanent placed light stuck in this room ("candle",
   * "tinderbox", "spell"): a lit candle stays lit forever but
   * never leaves the room it was placed in. Null = none.
   * Persisted in the .run save; absent in older saves.
   */
  placedLight: string | null = null;
  /**
   * This room is lit only by the player's carried torch/lantern
   * right now: leaving (or the light expiring) lets a dark room
   * go dark again. Persisted so a resumed run matches.
   */
  carriedLit = false;
  /** Waterskin refills taken from this room's fountain (max 2). */
  fountainRefills = 0;
  /**
   * Items discarded here (0.6.0): on the floor, takeable, with
   * charges intact. Persist for the run in the .run save; when
   * the run ends or descends, Skye gathers the valuable ones
   * (see Town.gatherDungeonDiscards).
   */
  droppedItems: DroppedItem[] = [];

  /** Dark and not yet lit: only terse description is shown. */
  darkUnlit(): boolean {
    return this.dark && !this.lit;
  }

  constructor(id: number, x: number, y: number) {
    this.id = id;
    this.x = x;
    this.y = y;
  }

  /** NPC present and interactable (not departed, not dead). */
  npcPresent(): boolean {
    return this.npcName != null && !this.npcResolved && !this.npcDead;
  }

  npcSheet(): NpcSheet {
    const sheet = new NpcSheet();
    sheet.name = this.npcPersonalName as string;
    sheet.race = this.npcRace as string;
    sheet.className = this.npcClass as string;
    sheet.level = Math.max(1, this.npcLevel);
    sheet.maxHp = this.npcMaxHp;
    sheet.xp = 25 * sheet.level;
    sheet.weaponName = this.npcWeapon as string;
    sheet.armorNames = [...this.npcArmor];
    sheet.shieldName = this.npcShield as string;
    sheet.carriedNames = [...this.npcCarried];
    for (let i = 0; i < 6 && i < this.npcStats.length; i++) {
      sheet.stats[i] = this.npcStats[i];
    }
    sheet.alignment = this.npcAlignment as string;
    sheet.stealDc = this.npcStealDc;
    if (this.npcPersonality.length > 0) {
      sheet.blurb = "Traits: " + this.npcPersonality.join("; ") + ".";
    }
    return sheet;
  }

  applyNpcSheet(sheet: NpcSheet): void {
    this.npcPersonalName = sheet.name;
    this.npcRace = sheet.race;
    this.npcClass = sheet.className;
    this.npcLevel = sheet.level;
    this.npcAlignment = sheet.alignment;
    this.npcStats = [];
    for (const stat of sheet.stats) {
      this.npcStats.push(stat);
    }
    this.npcWeapon = sheet.weaponName;
    this.npcArmor = [...sheet.armorNames];
    this.npcShield = sheet.shieldName;
    this.npcCarried = [...sheet.carriedNames];
    this.npcMaxHp = sheet.maxHp;
    this.npcStealDc = sheet.stealDc;
    this.npcLayPool = -1;
    this.npcSmites = -1;
    this.npcGreaterSmites = -1;
    this.npcSecondWindUsed = false;
  }

  /** Returning NPC: identity/memory preserved, rested, re-injured if wounded room. */
  applyNpcRecord(record: NpcRegistry.Record, returning: boolean): void {
    this.applyNpcSheet(record.sheet);
    this.npcId = record.id;
    this.npcOpinion = record.opinion;
    this.npcCoins = record.coins.copy();
    this.npcHelped = record.helped;
    this.npcHealedFlag = record.healed;
    this.npcRobbed = record.robbed;
    this.npcAttacked = record.attacked;
    this.npcHarmed = record.harmed;
    this.npcTimesMet = record.timesMet;
    this.npcPersonality = [...record.personality];
    this.npcDialogueVisits = record.dialogueVisits;
    this.npcDialogueVisitsBy = new Map(record.dialogueVisitsBy);
    this.npcDialogueTopicsDone = [...record.dialogueTopicsDone];
    this.npcDialogueOpinionSeen = [...record.dialogueOpinionSeen];
    this.npcReturning = returning;
    this.npcDead = !record.alive;
    if ("wounded" === this.npcKind) {
      const missing = Math.max(4, Math.trunc(this.npcMaxHp / 3));
      this.npcHp = Math.max(1, this.npcMaxHp - missing);
    } else {
      this.npcHp = this.npcMaxHp;
    }
    let descriptor: string;
    switch (this.npcKind == null ? "" : this.npcKind) {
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
    this.npcName = record.sheet.name + ", " + descriptor;
  }

  toNpcRecord(): NpcRegistry.Record {
    const record = new NpcRegistry.Record();
    record.id = this.npcId as string;
    record.origin = "dungeon";
    record.sheet = this.npcSheet();
    record.currentHp = this.npcHp;
    record.coins = this.npcCoins.copy();
    record.opinion = this.npcOpinion;
    record.alive = !this.npcDead;
    record.helped = this.npcHelped;
    record.healed = this.npcHealedFlag;
    record.robbed = this.npcRobbed;
    record.attacked = this.npcAttacked;
    record.harmed = this.npcHarmed;
    record.timesMet = this.npcTimesMet;
    record.personality = [...this.npcPersonality];
    record.dialogueVisits = this.npcDialogueVisits;
    record.dialogueVisitsBy = new Map(this.npcDialogueVisitsBy);
    record.dialogueTopicsDone = [...this.npcDialogueTopicsDone];
    record.dialogueOpinionSeen = [...this.npcDialogueOpinionSeen];
    return record;
  }

  hasLiveEnemy(): boolean {
    return this.enemyName != null && this.enemyHp > 0;
  }

  isDeadEnd(): boolean {
    return this.exits.size === 1 && this.kind !== Room.Kind.START && this.kind !== Room.Kind.BOSS;
  }

  toString(): string {
    const exits = Direction.values()
      .filter((direction) => this.exits.has(direction))
      .map((direction) => direction.name)
      .join(", ");
    return (
      "Room " + this.id + " (" + this.x + "," + this.y + ") " + this.kind + " exits=[" + exits + "]"
    );
  }
}

export namespace Room {
  export enum Kind {
    START = "START",
    BOSS = "BOSS",
    COMBAT = "COMBAT",
    EMPTY = "EMPTY",
    LOOT = "LOOT",
    HIDDEN = "HIDDEN",
    FEATURE = "FEATURE",
    NPC = "NPC",
  }
}
