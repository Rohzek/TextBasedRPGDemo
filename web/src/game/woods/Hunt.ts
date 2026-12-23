import { Rng } from "../../util/Rng.js";
import type { Character } from "../character/Character.js";
import { Inventory } from "../character/Inventory.js";
import { Alignments } from "../character/alignment/Alignments.js";
import { Enemy } from "../enemies/Enemy.js";
import { EAction } from "../enemies/actions/EAction.js";
import { Gear } from "../items/Gear.js";
import type { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Weapon } from "../items/Weapon.js";

/**
 * Huntable woods animals (0.5.0 part B).
 *
 * Small game is a check: d20 + the better of Dexterity/Wisdom
 * (+ proficiency for Rangers and Druids, who know the woods)
 * against the animal's DC. Success is a clean harvest -- pelt
 * and meat straight into the pack. Failure is a fleeing animal
 * (gone, or slipped to another tile; Woods decides).
 *
 * Boar, bear, and wolf are dangerous: a merely good check only
 * wounds and angers them, and the hunt becomes real combat
 * through the existing Enemy/Combat path. Their Enemy carries
 * fixedLoot with the pelt/meat already in its inventory, so
 * Combat's loot step hands over exactly the harvest -- no
 * random dungeon loot, no coins. Only a superb check
 * (DC + 8, or a natural 20) drops a dangerous animal cleanly.
 *
 * Pelts are the woods' income (Rose buys them); meat feeds the
 * cooking system. Values live in Items/Gear; yields here.
 */
export namespace Hunt {
  export interface AnimalDef {
    id: string;
    /** Display name, e.g. "Red Fox". */
    name: string;
    /** Lowercase species word for commands ("hunt fox"). */
    species: string;
    /** Spawn weight when Woods stocks a tile. */
    weight: number;
    /** Hunt check DC. */
    dc: number;
    dangerous: boolean;
    /** Pelt/hide/feather item name (Gear kind "pelt"). */
    pelt: string;
    peltCount: number;
    /** Meat item name (Gear kind "meat"). */
    meat: string;
    meatCount: number;
    /** Presence line fragment: "a rabbit freezes in the clover". */
    presence: string;
    /** Sign text for search/examine. */
    sign: string;
    /** Combat stats when dangerous (ignored otherwise). */
    combat?: {
      hitDie: string;
      ac: number;
      xp: number;
      attackBonus: number;
      actionName: string;
      damage: string;
      stats: number[];
      speed: number;
    };
  }

  export const ANIMALS: AnimalDef[] = [
    { id: "rabbit", name: "Rabbit", species: "rabbit", weight: 18, dc: 10,
      dangerous: false, pelt: "Rabbit Pelt", peltCount: 1,
      meat: "Rabbit Meat", meatCount: 1,
      presence: "a rabbit freezes in the clover, ears up, deciding about you",
      sign: "tiny round droppings and a run worn through the grass" },
    { id: "squirrel", name: "Squirrel", species: "squirrel", weight: 14,
      dc: 11, dangerous: false, pelt: "Squirrel Pelt", peltCount: 1,
      meat: "Squirrel Meat", meatCount: 1,
      presence: "a squirrel scolds you from a low branch, tail flagging",
      sign: "chewed nutshells scattered under the tree" },
    { id: "duck", name: "Duck", species: "duck", weight: 12, dc: 10,
      dangerous: false, pelt: "Duck Feathers", peltCount: 1,
      meat: "Duck Meat", meatCount: 1,
      presence: "a duck paddles in a slow circle, watching you sideways",
      sign: "feathers and dabbling marks in the mud" },
    { id: "pheasant", name: "Pheasant", species: "pheasant", weight: 10,
      dc: 12, dangerous: false, pelt: "Pheasant Feathers", peltCount: 1,
      meat: "Pheasant Meat", meatCount: 1,
      presence: "a pheasant struts through the brush, copper and green and proud",
      sign: "a dust-bathing hollow and one long barred feather" },
    { id: "raccoon", name: "Raccoon", species: "raccoon", weight: 10,
      dc: 11, dangerous: false, pelt: "Raccoon Pelt", peltCount: 1,
      meat: "Raccoon Meat", meatCount: 1,
      presence: "a raccoon sits up and washes its hands, entirely unbothered",
      sign: "little handprints in the mud by the water" },
    { id: "fox", name: "Red Fox", species: "fox", weight: 8, dc: 13,
      dangerous: false, pelt: "Fox Pelt", peltCount: 1,
      meat: "Fox Meat", meatCount: 1,
      presence: "a red fox flows between the trees, pausing to look back at you",
      sign: "a musky smell and a narrow trail through the ferns" },
    { id: "deer", name: "Deer", species: "deer", weight: 10, dc: 13,
      dangerous: false, pelt: "Deer Hide", peltCount: 1,
      meat: "Venison", meatCount: 2,
      presence: "a deer stands in a shaft of light, head high, one ear turning",
      sign: "cloven prints and bark rubbed raw at shoulder height" },
    { id: "boar", name: "Wild Boar", species: "boar", weight: 6, dc: 13,
      dangerous: true, pelt: "Boar Hide", peltCount: 1,
      meat: "Boar Meat", meatCount: 2,
      presence: "a wild boar roots in the leaf litter, tusks pale, temper short",
      sign: "ground torn up like a plowed field, smelling of musk",
      combat: { hitDie: "2d8+2", ac: 11, xp: 50, attackBonus: 3,
        actionName: "Tusks", damage: "1d6+1",
        stats: [13, 11, 12, 2, 9, 5], speed: 40 } },
    { id: "wolf", name: "Wolf", species: "wolf", weight: 5, dc: 14,
      dangerous: true, pelt: "Wolf Pelt", peltCount: 1,
      meat: "Wolf Meat", meatCount: 1,
      presence: "a wolf watches from the treeline, grey as woodsmoke, patient",
      sign: "big paw prints in a straight, purposeful line",
      combat: { hitDie: "2d8+2", ac: 13, xp: 50, attackBonus: 4,
        actionName: "Bite", damage: "1d6+2",
        stats: [12, 15, 12, 3, 12, 6], speed: 40 } },
    { id: "bear", name: "Bear", species: "bear", weight: 3, dc: 15,
      dangerous: true, pelt: "Bear Pelt", peltCount: 1,
      meat: "Bear Meat", meatCount: 3,
      presence: "a bear stands in the clearing like the woods grew it on purpose",
      sign: "claw marks high on the bark and a smell of honey and fur",
      combat: { hitDie: "3d10+6", ac: 11, xp: 100, attackBonus: 4,
        actionName: "Claws", damage: "1d8+3",
        stats: [17, 10, 14, 2, 12, 7], speed: 40 } },
  ];

  export function animalById(id: string | null | undefined): AnimalDef | null {
    if (id == null) {
      return null;
    }
    return ANIMALS.find((a) => a.id === id.toLowerCase()) ?? null;
  }

  /** Typed lookup: "fox", "red fox", "deer" all find their animal. */
  export function matchAnimal(text: string | null | undefined): AnimalDef | null {
    if (text == null || text.trim() === "") {
      return null;
    }
    const wanted = text.trim().toLowerCase()
      .replace(/^(hunt|attack|shoot|stalk)\s+/, "");
    return ANIMALS.find((a) => a.species === wanted
      || a.name.toLowerCase() === wanted
      || a.name.toLowerCase().includes(wanted)) ?? null;
  }

  /** Weighted pick; `roll` in [0, totalWeight) injectable for tests. */
  export function pickAnimal(roll?: number): AnimalDef {
    const total = ANIMALS.reduce((sum, a) => sum + a.weight, 0);
    let pick = roll != null
      ? Math.max(0, Math.min(total - 1, Math.trunc(roll)))
      : Rng.nextInt(total);
    for (const animal of ANIMALS) {
      if (pick < animal.weight) {
        return animal;
      }
      pick -= animal.weight;
    }
    return ANIMALS[0];
  }

  /** Hunt check modifier: better of Dex/Wis, +prof for woods classes. */
  export function huntModifier(character: Character): number {
    const core = character.stats.core;
    let mod = Math.max(core.GetDexterityMod(), core.GetWisdomMod());
    const cls = character.className().toLowerCase();
    if (cls === "ranger" || cls === "druid") {
      mod += character.CalculateProficiency();
    }
    if (Gear.has(character.inventory.items, "Hunting Trap")) {
      mod += 1;
    }
    return mod;
  }

  /** Pelt + meat item copies for a harvest. */
  export function harvestItems(animal: AnimalDef): Item[] {
    const items: Item[] = [];
    for (let i = 0; i < animal.peltCount; i++) {
      items.push((Items.byName(animal.pelt) as Item).copy());
    }
    for (let i = 0; i < animal.meatCount; i++) {
      items.push((Items.byName(animal.meat) as Item).copy());
    }
    return items;
  }

  /**
   * A dangerous animal as a combat Enemy. fixedLoot with the
   * harvest pre-loaded: Combat loots exactly pelt + meat and
   * grants XP; no random drops. `wounded` (a good-but-not-great
   * hunt check) starts it at half HP.
   */
  export function animalEnemy(animal: AnimalDef, wounded = false): Enemy {
    const combat = animal.combat ?? {
      hitDie: "1d6", ac: 10, xp: 10, attackBonus: 2,
      actionName: "Bite", damage: "1d4",
      stats: [10, 12, 10, 2, 10, 5], speed: 30,
    };
    const inventory = new Inventory();
    inventory.items.push(...harvestItems(animal));
    const enemy = new Enemy(animal.name, Enemy.EnemyType.HUMANOID,
      Alignments.NEUTRAL_NEUTRAL, combat.hitDie, combat.ac, combat.xp,
      combat.stats, combat.speed, inventory,
      [new EAction(combat.actionName, combat.damage,
        EAction.ActionType.MELEE_WEAPON_ATTACK,
        Weapon.DamageType.PIERCING, 5, 1)]);
    enemy.baseName = animal.name;
    enemy.attackBonus = combat.attackBonus;
    enemy.fixedLoot = true;
    enemy.maxHp = enemy.hp;
    if (wounded) {
      enemy.hp = Math.max(1, Math.floor(enemy.hp / 2));
    }
    return enemy;
  }

  export type HuntOutcome =
    | "harvest"      // clean kill; items granted
    | "fled"         // animal got away; tile clears (Woods may relocate)
    | "combat"       // dangerous animal charges; caller runs Combat
    | "none";        // no such animal here

  export interface HuntResult {
    outcome: HuntOutcome;
    animal: AnimalDef | null;
    roll: number;
    total: number;
    dc: number;
    /** Items put in the pack (harvest only). */
    items: Item[];
    /** Enemy to fight (combat only). */
    enemy: Enemy | null;
    message: string;
  }

  /**
   * Attempt a hunt. Mutates the pack on harvest; on combat the
   * caller runs `new Combat(io, character).Encounter(result.enemy)`
   * and Woods clears the tile on victory (loot/XP already handled
   * by Combat). `roll` injects the raw d20 for tests.
   */
  export function hunt(character: Character, animal: AnimalDef | null,
    roll?: number): HuntResult {
    if (animal == null) {
      return { outcome: "none", animal: null, roll: 0, total: 0, dc: 0,
        items: [], enemy: null,
        message: "There's nothing here to hunt. The woods keep their own counsel." };
    }
    const raw = roll != null
      ? Math.max(1, Math.min(20, Math.trunc(roll)))
      : Rng.roll("d20");
    const total = raw + huntModifier(character);
    const superb = raw === 20 || total >= animal.dc + 8;

    if (total >= animal.dc && (!animal.dangerous || superb)) {
      const items = harvestItems(animal);
      character.inventory.items.push(...items);
      return { outcome: "harvest", animal, roll: raw, total, dc: animal.dc,
        items, enemy: null,
        message: (superb && animal.dangerous
          ? "One perfect, patient moment -- and the " + animal.species
            + " never knows. "
          : "A clean hunt. ")
          + "You take the " + animal.species + ": "
          + items.map((i) => i.name).join(", ")
          + ". (Sell the " + (animal.pelt.toLowerCase().includes("feather")
            ? "feathers" : "pelt") + " to Rose; cook the meat at a hearth.)" };
    }

    if (animal.dangerous) {
      // A good check wounds it; a poor one just announces dinner.
      const wounded = total >= animal.dc;
      return { outcome: "combat", animal, roll: raw, total, dc: animal.dc,
        items: [], enemy: animalEnemy(animal, wounded),
        message: wounded
          ? "Your strike lands, but not cleanly -- the " + animal.species
            + " wheels on you, bleeding and furious!"
          : "The " + animal.species + " hears you coming and charges!" };
    }

    return { outcome: "fled", animal, roll: raw, total, dc: animal.dc,
      items: [], enemy: null,
      message: raw === 1
        ? "A twig snaps like a dropped plate. The " + animal.species
          + " is gone before you finish wincing."
        : "The " + animal.species + " bolts into the green and is gone." };
  }
}
