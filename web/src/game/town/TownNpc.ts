import { Inventory } from "../character/Inventory.js";
import { Core } from "../character/stats/Core.js";
import { Enemy } from "../enemies/Enemy.js";
import { Armor } from "../items/Armor.js";
import { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Shield } from "../items/Shield.js";
import { Weapon } from "../items/Weapon.js";
import { NpcSheet } from "../npc/NpcSheet.js";
import type { MayorProfile } from "./Mayor.js";
import { Town } from "./Town.js";

/**
 * The three people who ARE the town. Each has a real character sheet
 * (race, class, level, stats, HP, one weapon -- the same one-weapon
 * rule as dungeon enemies) and wears decent gear, because a player
 * can try to steal from them, attack them, talk them down, or kill
 * them. Fighting one is meant to be a major challenge with a major
 * reward: their gear is better than anything on Rose's opening
 * shelves, lands in the tile loot pool if they die, and still leaves
 * headroom for stronger and magic gear later.
 *
 * AC, attack bonus, and damage are DERIVED from gear + stats +
 * level, the same math players use: AC = 10 + Dex mod + armor bonus
 * (chest full, other pieces +1 up to +3, shield half rounded up);
 * attack = proficiency + ability mod (Dex for Rose's finesse
 * shortsword, Str for the others); damage = weapon die + ability
 * mod. Class flavor abilities, kept small and principled (no magic
 * system): Rose's first landed hit each fight is a sneak attack
 * (+1d6), Erika the Paladin smites once per fight (+2d8 radiant on
 * her first landed hit) and can lay on hands once per fight
 * (heals 10, costs her turn).
 *
 * Rogues don't use shields: Rose's AC is Dex + studded leather, no
 * shield. Elior (Fighter) and Erika (Paladin) keep theirs.
 *
 * They are named for people Erika knows; keep them playful and
 * capable, never mocking. Their dialogue (see TownDialogue)
 * has a tongue-in-cheek fourth-wall energy: they clearly know it's
 * the same player behind every new character, but they only ever
 * address the character by the character's own name.
 *
 * Java enum -> class with static instances; declaration order is
 * the ordinal order (TownDialogue indexes its line table by it).
 */
export class TownNpc {
  static readonly ROSE = new TownNpc(0, "Rose", "the Merchant", "she", "her", "her", "herself", "Half-Elf", "Rogue", 5, 42, 250, "Shortsword+1",
    ["Studded Leather Breastplate", "Studded Leather Greaves",
      "Studded Leather Boots"],
    null, ["Small Potion of Healing"],
    [12, 17, 13, 14, 15, 16], 14,
    "Rose keeps the only shop for miles and prices like she knows it. "
    + "Her stock is finite, her memory is not.");
  static readonly ELIOR = new TownNpc(1, "Elior", "the Banker", "he", "him", "his", "himself", "Dwarf", "Fighter", 6, 52, 300, "Mace+1",
    ["Iron Breastplate", "Iron Greaves"], "Leather Heater Shield",
    ["Potion of Healing"],
    [16, 11, 17, 15, 14, 12], 13,
    "Elior counts coins the way other people breathe. The vault behind "
    + "him holds whatever the town has trusted him with.");
  static readonly ERIKA = new TownNpc(2, "Erika", "the Innkeeper", "she", "her", "her", "herself", "Human", "Paladin", 5, 44, 300, "Longsword+1",
    ["Iron Breastplate", "Iron Greaves"], "Leather Kite Shield",
    ["Holy Symbol", "Potion of Healing"],
    [16, 11, 15, 11, 14, 16], 12,
    "Erika runs the inn, remembers every guest, and keeps an oath the "
    + "way other people keep a ledger. The holy symbol is not decoration.");
  static readonly ALI = new TownNpc(3, "Ali", "the Spell Merchant", "she", "her", "her", "herself", "Elf", "Wizard", 6, 32, 350, "Quarterstaff",
    [], null, ["Spellbook", "Potion of Healing"],
    [8, 14, 12, 18, 13, 12], 13,
    "Ali sells spells the way Rose sells swords: finite scrolls, exact prices, "
    + "and she has opinions about your handwriting.");
  static readonly MOUSEY = new TownNpc(4, "Mousey", "the Cleric", "she", "her", "her", "herself", "Halfling", "Cleric", 5, 38, 300, "Mace+1",
    ["Studded Leather Breastplate", "Leather Greaves"],
    "Leather Heater Shield", ["Holy Symbol", "Potion of Healing"],
    [12, 12, 14, 11, 17, 15], 12,
    "Mousey keeps the church, the donation box, and a very gentle price list "
    + "for putting adventurers back together.");
  // Lamp has no building: he wanders the town (see Town.wanderLamp).
  // A Bard 2 fallen on hard times -- dangerous-ish to a fresh
  // character, a shameful errand for a mid-level one.
  static readonly LAMP = new TownNpc(5, "Lamp", "the Drunk", "he", "him", "his", "himself", "Human", "Bard", 2, 18, 50, "Dagger",
    ["Leather Boots"], null,
    ["Cracked Lute", "Bottle of Cheap Wine"],
    [11, 13, 12, 10, 9, 15], 9,
    "Lamp was a bard once, and on good nights still is. The town "
    + "keeps him the way it keeps the well: mostly by not "
    + "thinking about it.");
  // Skye has no building either: they keep a blanket stall at the
  // town gate, beside the dungeon stairs, and -- mid-run -- at the
  // dungeon entrance room, where returning to them never ends the
  // run. They recover what dead characters carried and sell it
  // back to whoever comes next. They/them, always.
  static readonly SKYE = new TownNpc(6, "Skye", "the Recovery Broker", "they", "them", "their", "themselves", "Half-Elf", "Ranger", 5, 40, 300, "Scimitar",
    ["Studded Leather Breastplate", "Studded Leather Greaves",
      "Studded Leather Boots"],
    "Leather Buckler", ["Ledger of the Fallen", "Small Potion of Healing"],
    [13, 17, 14, 13, 16, 14], 15,
    "Skye goes down after the fighting stops and brings back what "
    + "the dead were carrying. They keep a ledger of the fallen, "
    + "price everything at a markup, and never, ever guess at a name.");

  // Mayor Liefling (0.5.0): he/him, always; race/class/gear are
  // dealt per town founding and per move (see Mayor.ts) and
  // applied onto this instance by Town.applyMayorProfile. The
  // values below are the founding defaults before a town loads.
  // He keeps the mayor's hall, sells the house plot, arranges
  // upgrades, and moves the town for free under the same name.
  static readonly LIEFLING = new TownNpc(7, "Liefling", "the Mayor", "he", "him", "his", "himself", "Human", "Fighter", 5, 44, 300, "Longsword",
    ["Iron Breastplate", "Iron Greaves"], "Leather Heater Shield",
    ["Potion of Healing"],
    [16, 12, 16, 12, 13, 13], 14,
    "Mayor Liefling governs the town and remembers every resident, "
    + "including the ones who arrive with new faces.");
  // Ben the Blacksmith (town save v9): keeps the forge, sells
  // basic iron gear at a markup over Rose, buys weapons/armor/
  // shields back for more than she does, and refines gear up
  // to +3 for serious coin (see Blacksmith.ts). His cat is
  // Lugnut, the grey workshop cat who showed up at the forge,
  // stayed until Ben begged someone to take him, and was kept.
  static readonly BEN = new TownNpc(8, "Ben", "the Blacksmith", "he", "him", "his", "himself", "Human", "Fighter", 6, 56, 350, "Warhammer+1",
    ["Iron Breastplate", "Iron Greaves", "Iron Gauntlets"],
    "Iron Heater Shield", ["Potion of Healing"],
    [18, 11, 17, 12, 13, 12], 14,
    "Ben keeps the forge hot and his prices honest-ish: iron gear "
    + "always in stock, fair coin for metal, and refining up to "
    + "+3 for those who can pay. His cat Lugnut supervises every "
    + "repair from the warmest spot in the shop.");

  // Wickhin (0.6.0, town save v10): they/them, always. Keeps the
  // retraining shop: class changes and ability shuffles for a
  // couple of gold, keeping level/XP/items/money/health exactly
  // as they were (see Town.retrainClass). Migrated like Ben.
  static readonly WICKHIN = new TownNpc(9, "Wickhin", "the Retrainer", "they", "them", "their", "themselves", "Tiefling", "Wizard", 6, 34, 350, "Quarterstaff+1",
    [], null, ["Spellbook", "Potion of Healing"],
    [8, 13, 12, 17, 16, 15], 14,
    "Wickhin re-threads lives the way tailors re-cut coats: a new "
    + "class, a shuffled set of gifts, same person underneath. "
    + "They are very clear that your health is yours and stays "
    + "exactly as it is -- they change the shape of the road, "
    + "never the miles already walked.");
  // Lawrence and Holo (0.6.0): the market duo, Merchants both
  // (NPC-only class), in town every couple of days with cheap
  // goods -- including stock above Rose's current tier -- and
  // foreign coin in their talk: Lumione, Limar, Trenni, Trie.
  // Lawrence he/him, Holo she/her, always. Rose and Ben complain.
  static readonly LAWRENCE = new TownNpc(10, "Lawrence", "the Market Trader", "he", "him", "his", "himself", "Human", "Merchant", 5, 36, 300, "Shortsword+1",
    ["Studded Leather Breastplate", "Studded Leather Boots"],
    null, ["Small Potion of Healing"],
    [11, 14, 13, 15, 12, 17], 14,
    "Lawrence arrives with the market stalls and prices like the "
    + "road owes him money. He quotes in Lumione and Limar and "
    + "accepts local coin at his own cheerful exchange rate.");
  static readonly HOLO = new TownNpc(11, "Holo", "the Market Trader", "she", "her", "her", "herself", "Half-Elf", "Merchant", 5, 34, 300, "Dagger+1",
    ["Studded Leather Breastplate", "Studded Leather Greaves",
      "Studded Leather Boots"],
    null, ["Small Potion of Healing"],
    [10, 16, 12, 16, 14, 18], 15,
    "Holo keeps the duo's books, the good stock, and the last "
    + "word on every price. She counts in Trenni and Trie and "
    + "smiles when Rose's shutters rattle.");

  private static readonly VALUES: TownNpc[] = [
    TownNpc.ROSE, TownNpc.ELIOR, TownNpc.ERIKA,
    TownNpc.ALI, TownNpc.MOUSEY, TownNpc.LAMP, TownNpc.SKYE,
    TownNpc.LIEFLING, TownNpc.BEN,
    TownNpc.WICKHIN, TownNpc.LAWRENCE, TownNpc.HOLO,
  ];

  static values(): TownNpc[] {
    return [...TownNpc.VALUES];
  }

  /** Java enum ordinal (declaration order). */
  readonly ordinalValue: number;
  readonly name: string;
  readonly title: string;
  /** Canonical pronouns: Rose/Ali/Erika/Mousey/Holo she/her, Elior/Lamp/Liefling/Ben/Lawrence he/him, Skye/Wickhin they/them. */
  readonly subjectPronoun: string;
  readonly objectPronoun: string;
  readonly possessivePronoun: string;
  readonly reflexivePronoun: string;
  race: string;
  characterClass: string;
  level: number;
  maxHp: number;
  xp: number;
  weaponName: string;
  /** Worn armor pieces, by catalog name. */
  armorNames: string[];
  /** Shield by catalog name, or null (Rose: rogues don't use shields). */
  shieldName: string | null;
  /** Other carried gear (holy symbol, potions), by catalog name. */
  carriedNames: string[];
  /** Strength, Dexterity, Constitution, Intelligence, Wisdom, Charisma. */
  stats: number[];
  /** Base difficulty of stealing from them, before opinion. */
  stealDc: number;
  blurb: string;
  /** Mayor only: dealt alignment (others are fixed above). */
  mayorAlignment = "Lawful Neutral";

  /**
   * Apply a dealt mayor profile (Mayor.ts) onto LIEFLING. Town
   * calls this on founding, load, feature update, and move, so
   * sheet/opinion/steal/attack/defuse all see the current deal.
   * Pronouns never change: he/him.
   */
  applyMayorProfile(profile: MayorProfile): void {
    this.race = profile.race;
    this.characterClass = profile.characterClass;
    this.level = profile.level;
    this.maxHp = profile.maxHp;
    this.xp = profile.xp;
    this.weaponName = profile.weaponName;
    this.armorNames = [...profile.armorNames];
    this.shieldName = profile.shieldName;
    this.carriedNames = [...profile.carriedNames];
    this.stats = [...profile.stats];
    this.stealDc = profile.stealDc;
    this.blurb = profile.blurb;
    this.mayorAlignment = profile.alignment;
  }

  private constructor(ordinalValue: number, name: string, title: string,
    subjectPronoun: string, objectPronoun: string, possessivePronoun: string,
    reflexivePronoun: string, race: string,
    characterClass: string, level: number, maxHp: number, xp: number, weaponName: string,
    armorNames: string[], shieldName: string | null, carriedNames: string[], stats: number[],
    stealDc: number, blurb: string) {
    this.ordinalValue = ordinalValue;
    this.name = name;
    this.title = title;
    this.subjectPronoun = subjectPronoun;
    this.objectPronoun = objectPronoun;
    this.possessivePronoun = possessivePronoun;
    this.reflexivePronoun = reflexivePronoun;
    this.race = race;
    this.characterClass = characterClass;
    this.level = level;
    this.maxHp = maxHp;
    this.xp = xp;
    this.weaponName = weaponName;
    this.armorNames = armorNames;
    this.shieldName = shieldName;
    this.carriedNames = carriedNames;
    this.stats = stats;
    this.stealDc = stealDc;
    this.blurb = blurb;
  }

  ordinal(): number {
    return this.ordinalValue;
  }

  fullName(): string {
    return this.name + " " + this.title;
  }

  /** Pronouns, for sheets and dialogue. Skye is they/them, always. */
  pronouns(): string {
    return this.subjectPronoun + "/" + this.objectPronoun;
  }

  /** 5e alignment. Erika is Lawful Good -- a paladin whose oath holds. */
  alignment(): string {
    switch (this) {
      case TownNpc.ROSE: return "Chaotic Neutral";
      case TownNpc.ELIOR: return "Lawful Neutral";
      case TownNpc.ERIKA: return "Lawful Good";
      case TownNpc.ALI: return "Neutral Good";
      case TownNpc.MOUSEY: return "Lawful Good";
      case TownNpc.LAMP: return "Chaotic Neutral";
      case TownNpc.SKYE: return "True Neutral";
      case TownNpc.LIEFLING: return this.mayorAlignment;
      case TownNpc.BEN: return "Neutral Good";
      case TownNpc.WICKHIN: return "Neutral Good";
      case TownNpc.LAWRENCE: return "Chaotic Neutral";
      case TownNpc.HOLO: return "Chaotic Good";
      default: return "True Neutral";
    }
  }

  weapon(): Weapon {
    return Items.byName(this.weaponName) as Weapon;
  }

  armorPieces(): Armor[] {
    const pieces: Armor[] = [];
    for (const armorName of this.armorNames) {
      pieces.push(Items.byName(armorName) as Armor);
    }
    return pieces;
  }

  shield(): Shield | null {
    return this.shieldName == null ? null : Items.byName(this.shieldName) as Shield;
  }

  /** Everything they wear and carry, weapon first. Loot pool on death. */
  gearNames(): string[] {
    const gear: string[] = [];
    gear.push(this.weaponName);
    gear.push(...this.armorNames);
    if (this.shieldName != null) {
      gear.push(this.shieldName);
    }
    gear.push(...this.carriedNames);
    return gear;
  }

  /** Total catalog value of their gear, in gold -- the size of the reward. */
  gearValueGold(): number {
    let total = 0;
    for (const gearName of this.gearNames()) {
      const item: Item | null = Items.byName(gearName);
      if (item != null) {
        total += item.value;
      }
    }
    return total;
  }

  private core(): Core {
    return new Core(this.stats[0], this.stats[1], this.stats[2],
      this.stats[3], this.stats[4], this.stats[5]);
  }

  /** Same proficiency curve as player characters. */
  proficiency(): number {
    return Math.floor(2.0 + 0.25 * (this.level - 2));
  }

  /** Ability modifier behind their weapon: Dex (finesse) for Rose, Str otherwise. */
  abilityMod(): number {
    return this.toSheet().abilityMod();
  }

  attackBonus(): number {
    return this.proficiency() + this.abilityMod();
  }

  /** 10 + Dex mod + worn armor/shield bonus, player formula. */
  ac(): number {
    return 10 + this.core().GetDexterityMod()
      + Inventory.armorClassBonusOf(this.armorPieces(), this.shield());
  }

  /** Class flavor abilities, for the sheet. Empty when none. */
  abilitiesText(): string {
    return this.toSheet().abilitiesText();
  }

  /** Their character sheet, as shown by talk/examine. Gear included. */
  sheet(currentHp: number, opinion: number): string {
    const labels = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
    let sheet = "";
    sheet += this.fullName() + " -- level " + this.level + " " + this.race
      + " " + this.characterClass + ", " + this.alignment() + "\n";
    sheet += "HP " + currentHp + "/" + this.maxHp + "  AC "
      + this.ac() + "  Attack +" + this.attackBonus() + "  Damage "
      + this.weapon().damage + (this.abilityMod() >= 0 ? "+" : "")
      + this.abilityMod() + "\n";
    for (let i = 0; i < labels.length; i++) {
      if (i > 0) {
        sheet += "  ";
      }
      sheet += labels[i] + " " + this.stats[i];
    }
    sheet += "\nWearing: " + this.gearNames().join(", ");
    sheet += "\n" + this.abilitiesText();
    sheet += "\nPronouns: " + this.pronouns();
    sheet += "\nOpinion of you: " + Town.opinionLabel(opinion);
    sheet += "\n" + this.blurb;
    return sheet;
  }

  /** This NPC as a shared NpcSheet (registry mirror + combat). */
  toSheet(): NpcSheet {
    const sheet = new NpcSheet();
    sheet.name = this.name;
    sheet.race = this.race;
    sheet.className = this.characterClass;
    sheet.level = this.level;
    sheet.maxHp = this.maxHp;
    sheet.xp = this.xp;
    sheet.weaponName = this.weaponName;
    sheet.armorNames = [...this.armorNames];
    sheet.shieldName = this.shieldName;
    sheet.carriedNames = [...this.carriedNames];
    sheet.stats = [...this.stats];
    sheet.alignment = this.alignment();
    sheet.pronouns = this.pronouns();
    sheet.stealDc = this.stealDc;
    sheet.blurb = this.blurb;
    return sheet;
  }

  /**
   * Build the combat opponent for this NPC at their current HP.
   * Fixed loot: combat itself drops nothing random -- whatever they
   * carry (and whatever their store holds) is looted by the town
   * code if they die, so a defused or fled fight duplicates nothing.
   */
  toEnemy(currentHp: number): Enemy;
  toEnemy(currentHp: number, layOnHandsPool: number, smites: number, greaterSmites: number): Enemy;
  toEnemy(currentHp: number, layOnHandsPool?: number, smites?: number, greaterSmites?: number): Enemy {
    // Full paladin resources; Game passes persisted remainders.
    // Same class abilities as every NPC (NpcSheet): Rose sneak
    // attack scaled by level, Elior Second Wind, Erika paladin
    // pool/smites with persisted remainders passed in.
    return this.toSheet().toEnemy(currentHp,
      layOnHandsPool ?? this.layOnHandsMax(),
      smites ?? this.smiteMax(),
      greaterSmites ?? this.greaterSmiteMax(), false);
  }

  /** Lay on Hands pool maximum, same rule as player paladins. */
  layOnHandsMax(): number {
    return this.characterClass === "Paladin" ? 5 * this.level : 0;
  }

  smiteMax(): number {
    return this.characterClass === "Paladin" ? 4 : 0;
  }

  greaterSmiteMax(): number {
    return this.characterClass === "Paladin" ? 2 : 0;
  }

  static byName(text: string | null): TownNpc | null {
    const wanted = text == null ? "" : text.trim().toLowerCase();
    for (const npc of TownNpc.values()) {
      if (npc.name.toLowerCase() === wanted
        || npc.title.replaceAll("the ", "").toLowerCase() === wanted
        || (npc === TownNpc.LIEFLING && wanted === "mayor liefling")
        || (npc === TownNpc.BEN && wanted === "ben the blacksmith")
        || (npc === TownNpc.WICKHIN && wanted === "wickhin the retrainer")
        || (npc === TownNpc.LAWRENCE && wanted === "lawrence the market trader")
        || (npc === TownNpc.HOLO && wanted === "holo the market trader")) {
        return npc;
      }
    }
    return null;
  }
}
