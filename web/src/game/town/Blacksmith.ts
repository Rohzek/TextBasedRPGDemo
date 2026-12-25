import { Armor } from "../items/Armor.js";
import { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Shield } from "../items/Shield.js";
import { Weapon } from "../items/Weapon.js";

/**
 * Ben the Blacksmith's trade math (town save v9). Pure pricing /
 * refining rules; the transactions themselves (coins, pack/equipped
 * swaps, opinion) live in Town.buyFromBen / sellToBen /
 * refineWithBen, the same split as Rose's stock vs Town's till.
 *
 * How Ben differs from Rose:
 * - His basic iron gear is ALWAYS in stock (a forge makes more);
 *   there are no stock counts to deplete. He charges for that
 *   certainty: 125% of catalog value before opinion, where Rose
 *   charges catalog value before opinion.
 * - He buys back only his trade -- weapons, armor, shields --
 *   but pays 60% of catalog value at neutral opinion where Rose
 *   pays 50%. Potions, food, tools, quest items, and worthless
 *   improvisations (the 0 gp fishing rod) are refused; Rose is
 *   the general store.
 * - He refines weapons/armor/shields one +N step at a time, up
 *   to +3. Cost is steep and triples per step: the +1 step is
 *   max(100 gp, 10x the unrefined catalog value), +2 is 3x that,
 *   +3 is 3x again. A 15 gp longsword refines for 150/450/1350
 *   gp; a 2 gp dagger hits the floor at 100/300/900 gp.
 *
 * Refined armor/shield variants ("Iron Breastplate+1", ...) are
 * catalog entries; until one exists, canRefine still says yes
 * for armor/shields (the variants are coming) and Town refuses
 * gracefully at the counter if Items.byName cannot resolve the
 * refined name yet. Weapons refine only when the refined
 * variant is already in the catalog (Longsword+1 yes, a plain
 * Dagger only once "Dagger+1" exists).
 *
 * All prices are copper. Item `value` is gold pieces (float);
 * 1 gp = 100 cp, as in Money.priceCopper.
 */
export class Blacksmith {
  private constructor() {
  }

  /**
   * Always-in-stock basic metal gear, by catalog name. Every
   * name here exists in Items (verified); stockItems() still
   * guards with byName so a catalog rename degrades to a
   * shorter rack, never a crash.
   */
  static readonly STOCK: string[] = [
    // Iron weapons.
    "Dagger", "Shortsword", "Longsword", "Mace", "Handaxe",
    "Battleaxe", "Warhammer", "Light Hammer", "Spear",
    // Iron armor, every slot.
    "Iron Helmet", "Iron Pauldrons", "Iron Breastplate",
    "Iron Couter", "Iron Bracers", "Iron Gauntlets",
    "Iron Greaves", "Iron Sabaton",
    // Iron shields.
    "Iron Buckler", "Iron Heater Shield", "Iron Kite Shield",
  ];

  /** Stock resolved against the catalog (missing names skipped). */
  static stockItems(): Item[] {
    const items: Item[] = [];
    for (const name of Blacksmith.STOCK) {
      const item = Items.byName(name);
      if (item != null) {
        items.push(item);
      }
    }
    return items;
  }

  /** True when the name is on Ben's always-in-stock rack. */
  static isStocked(itemName: string): boolean {
    return Blacksmith.STOCK.includes(itemName)
      && Items.byName(itemName) != null;
  }

  /**
   * Ben's trade: weapons, armor, and shields with real value.
   * The empty-hand marker and 0-value improvisations (the
   * improvised fishing rod) are not gear he will touch.
   */
  static isForgeGear(item: Item): boolean {
    return (item instanceof Weapon || item instanceof Armor
        || item instanceof Shield)
      && item.name.length > 0 && item.value > 0;
  }

  /**
   * What Ben charges, in copper: 125% of catalog value scaled
   * by opinion. Town passes its priceMultiplier(BEN) (fond
   * 0.95, neutral 1.0, wary 1.10, hostile 1.25, furious 1.50),
   * the same multiplier shape Rose's buyPriceCopper uses -- so
   * at equal opinion Ben is always dearer than Rose, which is
   * the price of the rack never being empty.
   */
  static sellPrice(item: Item, opinionMult = 1): number {
    return Math.max(1, Math.ceil(
      Items.effectiveValueGp(item) * 100 * 1.25 * opinionMult - 1e-9));
  }

  /**
   * What Ben pays for gear, in copper, or null when he refuses
   * it (not a weapon/armor/shield, or worth nothing). 60% of
   * catalog value at neutral opinion -- better than Rose's
   * 50% -- scaled by opinion. Town passes
   * sellFraction(BEN) / 0.5, so fond opinion pays 66%, wary
   * 54%, hostile 42%, furious 30%: always a step above Rose's
   * fraction at the same opinion tier. Capped below his own
   * sell price, so buy-and-resell can never profit.
   */
  static buyPrice(item: Item, opinionMult = 1): number | null {
    if (!Blacksmith.isForgeGear(item)) {
      return null;
    }
    const raw = Math.floor(Items.effectiveValueGp(item) * 100 * 0.60 * opinionMult + 1e-9);
    const cap = Blacksmith.sellPrice(item, opinionMult) - 1;
    if (cap < 1) {
      return null;
    }
    return Math.max(1, Math.min(raw, cap));
  }

  /** Refinement tier from the "+N" name suffix (0 = unrefined). */
  static tierOf(item: Item): number {
    const match = /\+([0-9]+)$/.exec(item.name);
    return match == null ? 0 : parseInt(match[1], 10);
  }

  /** Catalog name with any "+N" suffix stripped. */
  static baseName(item: Item): string {
    return item.name.replace(/\+[0-9]+$/, "");
  }

  /** Name one refinement step up, or null at the +3 ceiling. */
  static refinedName(item: Item): string | null {
    const tier = Blacksmith.tierOf(item);
    return tier >= 3 ? null
      : Blacksmith.baseName(item) + "+" + (tier + 1);
  }

  /**
   * May Ben refine this? Weapons/armor/shields below +3, when
   * the refined variant is in the catalog -- or is armor/a
   * shield, whose +N variants are catalog-bound (Town checks
   * Items.byName at the counter and refuses gracefully until
   * the variant actually exists).
   */
  static canRefine(item: Item): boolean {
    if (!Blacksmith.isForgeGear(item)) {
      return false;
    }
    const refined = Blacksmith.refinedName(item);
    if (refined == null) {
      return false;
    }
    return Items.byName(refined) != null
      || item instanceof Armor || item instanceof Shield;
  }

  /**
   * Cost in copper to refine one step, or null when the item
   * is not forge gear or already +3. The +1 step costs
   * max(100 gp, 10x the unrefined base catalog value); each
   * further step triples. Longsword (15 gp): 150/450/1350 gp.
   * Dagger (2 gp): the 100 gp floor, 100/300/900 gp.
   */
  static refineCost(item: Item): number | null {
    if (!Blacksmith.isForgeGear(item)) {
      return null;
    }
    const tier = Blacksmith.tierOf(item);
    if (tier >= 3) {
      return null;
    }
    const base = Items.byName(Blacksmith.baseName(item));
    const baseValueGp = base != null ? base.value : item.value;
    const firstStepGp = Math.max(100, baseValueGp * 10);
    return Math.round(firstStepGp * Math.pow(3, tier) * 100);
  }
}
