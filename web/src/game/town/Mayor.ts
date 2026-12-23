/**
 * Mayor Liefling (0.5.0 part A): he/him, always -- but his race
 * and class are dealt fresh for every town founding and every
 * move. One town's Liefling is a Dwarf Fighter with a ledger of
 * paving stones; the next town's is a Tiefling Bard who governs
 * by agenda and encore. The name, the office, the memory, and
 * his opinion of you persist; the sheet rerolls.
 *
 * The profile is persisted in the town save (v8 `mayor`) and
 * applied onto TownNpc.LIEFLING, so the full town-NPC treatment
 * -- sheet, opinion, steal, attack, defuse, dialogue -- works
 * through the same code as Rose/Elior/Erika. Services (house
 * sale, upgrades, moving town) live on Town; this module is
 * the profile deal and its (de)serialization.
 */

import { layoutHash, layoutRng } from "./TownLayout.js";

export interface MayorProfile {
  race: string;
  characterClass: string;
  level: number;
  maxHp: number;
  xp: number;
  weaponName: string;
  armorNames: string[];
  shieldName: string | null;
  carriedNames: string[];
  /** STR, DEX, CON, INT, WIS, CHA. */
  stats: number[];
  stealDc: number;
  alignment: string;
  blurb: string;
}

export const MAYOR_RACES = [
  "Dragonborn", "Dwarf", "Elf", "Gnome", "Half-Elf", "Halfling",
  "Half-Orc", "Human", "Tiefling",
];

export const MAYOR_CLASSES = [
  "Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk",
  "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard",
];

interface ClassKit {
  weapon: string;
  armor: string[];
  shield: string | null;
  carried: string[];
  /** Stat template STR..CHA before seeded jitter. */
  stats: number[];
  hitDie: number;
  governing: string;
}

const HEAVY = ["Iron Breastplate", "Iron Greaves"];
const MEDIUM = ["Studded Leather Breastplate", "Studded Leather Greaves",
  "Studded Leather Boots"];
const LIGHT = ["Leather Breastplate", "Leather Greaves", "Leather Boots"];

const CLASS_KITS: Record<string, ClassKit> = {
  Barbarian: { weapon: "Greataxe", armor: MEDIUM, shield: null,
    carried: ["Potion of Healing"], stats: [17, 13, 16, 10, 12, 14],
    hitDie: 12, governing: "by directness, mostly, and a gavel he treats like a handaxe" },
  Bard: { weapon: "Rapier", armor: LIGHT, shield: null,
    carried: ["Lute", "Potion of Healing"], stats: [11, 15, 12, 13, 12, 17],
    hitDie: 8, governing: "by agenda, encore, and knowing everyone's name and verse" },
  Cleric: { weapon: "Mace", armor: MEDIUM, shield: "Leather Heater Shield",
    carried: ["Holy Symbol", "Potion of Healing"], stats: [13, 11, 14, 12, 17, 15],
    hitDie: 8, governing: "like a parish: everyone fed, everyone counted, everyone forgiven once" },
  Druid: { weapon: "Quarterstaff", armor: LIGHT, shield: null,
    carried: ["Herbalism Kit", "Potion of Healing"], stats: [12, 13, 14, 13, 17, 12],
    hitDie: 8, governing: "by seasons; the town budget has a planting and a harvest" },
  Fighter: { weapon: "Longsword", armor: HEAVY, shield: "Leather Heater Shield",
    carried: ["Potion of Healing"], stats: [16, 12, 16, 12, 13, 13],
    hitDie: 10, governing: "like a drill square: fair, exact, and impossible to argue with" },
  Monk: { weapon: "Quarterstaff", armor: [], shield: null,
    carried: ["Potion of Healing"], stats: [13, 17, 14, 13, 16, 12],
    hitDie: 8, governing: "quietly, at dawn, with the whole town balanced on one breath" },
  Paladin: { weapon: "Longsword", armor: HEAVY, shield: "Leather Kite Shield",
    carried: ["Holy Symbol", "Potion of Healing"], stats: [16, 11, 15, 11, 14, 16],
    hitDie: 10, governing: "by oath: the charter is sworn, and so is he" },
  Ranger: { weapon: "Scimitar", armor: MEDIUM, shield: "Leather Buckler",
    carried: ["Potion of Healing"], stats: [14, 16, 14, 12, 15, 11],
    hitDie: 10, governing: "like a trail: marked, patrolled, and left cleaner than found" },
  Rogue: { weapon: "Shortsword", armor: MEDIUM, shield: null,
    carried: ["Thieves' Tools", "Potion of Healing"], stats: [12, 17, 13, 15, 13, 15],
    hitDie: 8, governing: "by knowing every lock, ledger, and loose floorboard in town" },
  Sorcerer: { weapon: "Dagger", armor: [], shield: null,
    carried: ["Arcane Focus", "Potion of Healing"], stats: [10, 14, 13, 13, 12, 17],
    hitDie: 6, governing: "by charm and the occasional harmless sparkle at council meetings" },
  Warlock: { weapon: "Dagger", armor: LIGHT, shield: null,
    carried: ["Dusty Tome", "Potion of Healing"], stats: [11, 14, 13, 14, 12, 17],
    hitDie: 8, governing: "by contract; every clause read twice, every price named plainly" },
  Wizard: { weapon: "Quarterstaff", armor: [], shield: null,
    carried: ["Spellbook", "Potion of Healing"], stats: [9, 14, 12, 18, 14, 12],
    hitDie: 6, governing: "by catalogue: the town is indexed, cross-referenced, and footnoted" },
};

const ALIGNMENTS = [
  "Lawful Good", "Neutral Good", "Lawful Neutral", "True Neutral",
  "Chaotic Good",
];

/**
 * Deal a mayor profile from a seed key (town name + move count).
 * Deterministic: reloading a town never rerolls its mayor; only
 * founding and moving do.
 */
export function dealMayor(seedKey: string): MayorProfile {
  const rng = layoutRng(layoutHash("mayor|" + seedKey));
  const race = MAYOR_RACES[Math.floor(rng() * MAYOR_RACES.length)];
  const characterClass =
    MAYOR_CLASSES[Math.floor(rng() * MAYOR_CLASSES.length)];
  const kit = CLASS_KITS[characterClass];
  const level = 5;
  const stats = kit.stats.map((base) =>
    Math.max(8, Math.min(18, base + Math.floor(rng() * 3) - 1)));
  const conMod = Math.floor((stats[2] - 10) / 2);
  const maxHp = kit.hitDie + conMod
    + (level - 1) * (Math.floor(kit.hitDie / 2) + 1 + conMod);
  return {
    race,
    characterClass,
    level,
    maxHp,
    xp: 300,
    weaponName: kit.weapon,
    armorNames: [...kit.armor],
    shieldName: kit.shield,
    carriedNames: [...kit.carried],
    stats,
    stealDc: 14,
    alignment: characterClass === "Paladin" ? "Lawful Good"
      : ALIGNMENTS[Math.floor(rng() * ALIGNMENTS.length)],
    blurb: "Mayor Liefling, a " + race + " " + characterClass
      + ", governs " + kit.governing
      + ". He sells the house plot, arranges upgrades, and -- "
      + "for free, any time -- can move the whole town to a new "
      + "layout under the same name. He remembers every resident. "
      + "Including the ones who arrive with new faces.",
  };
}

export function mayorToJson(profile: MayorProfile): Record<string, unknown> {
  return {
    race: profile.race,
    class: profile.characterClass,
    level: profile.level,
    max_hp: profile.maxHp,
    xp: profile.xp,
    weapon: profile.weaponName,
    armor: [...profile.armorNames],
    shield: profile.shieldName,
    carried: [...profile.carriedNames],
    stats: [...profile.stats],
    steal_dc: profile.stealDc,
    alignment: profile.alignment,
    blurb: profile.blurb,
  };
}

/** Tolerant load; returns null when unusable (caller redeals). */
export function mayorFromJson(raw: unknown): MayorProfile | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const json = raw as Record<string, unknown>;
  const race = json["race"];
  const characterClass = json["class"];
  if (typeof race !== "string" || !MAYOR_RACES.includes(race)
      || typeof characterClass !== "string"
      || !MAYOR_CLASSES.includes(characterClass)) {
    return null;
  }
  const strings = (value: unknown): string[] => Array.isArray(value)
    ? (value as unknown[]).filter(
        (v): v is string => typeof v === "string")
    : [];
  const stats = Array.isArray(json["stats"])
    && (json["stats"] as unknown[]).length === 6
    && (json["stats"] as unknown[]).every((v) => typeof v === "number")
    ? (json["stats"] as number[]).map((v) =>
        Math.max(3, Math.min(20, Math.trunc(v))))
    : [...CLASS_KITS[characterClass].stats];
  const num = (value: unknown, fallback: number): number =>
    typeof value === "number" ? Math.trunc(value) : fallback;
  const dealt = dealMayor(race + "|" + characterClass);
  return {
    race,
    characterClass,
    level: Math.max(1, num(json["level"], 5)),
    maxHp: Math.max(1, num(json["max_hp"], dealt.maxHp)),
    xp: Math.max(0, num(json["xp"], 300)),
    weaponName: typeof json["weapon"] === "string"
      ? json["weapon"] : dealt.weaponName,
    armorNames: strings(json["armor"]),
    shieldName: typeof json["shield"] === "string" ? json["shield"] : null,
    carriedNames: strings(json["carried"]),
    stats,
    stealDc: num(json["steal_dc"], 14),
    alignment: typeof json["alignment"] === "string"
      ? json["alignment"] : dealt.alignment,
    blurb: typeof json["blurb"] === "string" ? json["blurb"] : dealt.blurb,
  };
}
