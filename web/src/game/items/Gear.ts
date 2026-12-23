import type { Item } from "./Item.js";

/**
 * Adventuring gear metadata (D&D 5e SRD equipment, priced for this
 * game's economy -- see docs/ITEMS.md for the scaling notes).
 *
 * The catalog rows themselves (name/value/weight, weapons) live in
 * Items.ITEMS so every existing name-based system (saves, stock,
 * loot, Skye, inn storage) works unchanged. This table is the
 * behavior layer: what kind of thing it is, which vendor/loot tier
 * unlocks it, how much food heals, and the one-line use text shown
 * in shop/inventory rows. Every entry here has a wired use in
 * Exploration, Combat, or Town -- nothing is decorative.
 *
 * Charges: a few items carry per-instance charges (Item.charges,
 * persisted in the .char/run save). Catalog copies start full.
 * Name-only stores (inn storage, Skye's blanket, Rose's shelves)
 * hand back a fresh full-charge copy; that is documented in
 * docs/ITEMS.md rather than hidden.
 */
export class Gear {
  private constructor() {}

  static readonly DEFS: Gear.Def[] = [
    // --- Food and drink: heal less than potions, cost far less.
    // Lesser Potion of Healing is 1d4+1 for 3 gp; the best food
    // here is 1d4 for 5 sp. Herbalism Kit adds +2 to food.
    { name: "Rations", kind: "food", tier: 1, heal: "1d4",
      detail: "eat: heals 1d4 HP" },
    { name: "Hearty Stew", kind: "food", tier: 1, heal: "1d4",
      detail: "eat: heals 1d4 HP (inn fare)" },
    { name: "Meat Pie", kind: "food", tier: 1, heal: "1d2+1",
      detail: "eat: heals 1d2+1 HP (inn fare)" },
    { name: "Cheese Wedge", kind: "food", tier: 1, heal: "1d2",
      detail: "eat: heals 1d2 HP" },
    { name: "Dried Fruit", kind: "food", tier: 1, heal: "1d2",
      detail: "eat: heals 1d2 HP" },
    { name: "Fresh Fish", kind: "food", tier: 1, heal: "1d4",
      detail: "eat: heals 1d4 HP" },
    { name: "Tankard of Ale", kind: "drink", tier: 1, heal: "1d2",
      detail: "drink: heals 1d2 HP" },
    { name: "Bottle of Cheap Wine", kind: "drink", tier: 1, heal: "1d3",
      detail: "drink: heals 1d3 HP (Lamp's favorite)" },
    { name: "Waterskin", kind: "drink", tier: 1, heal: "1d2", charges: 3,
      detail: "drink: heals 1d2 HP, 3 drinks; refill at a fountain" },

    // --- Rest and light.
    { name: "Bedroll", kind: "bedroll", tier: 1,
      detail: "rest in a safe room: heal 60% max HP, once per run" },
    { name: "Tent", kind: "tent", tier: 2,
      detail: "rest in a safe room: heal 75% max HP, once per run" },
    { name: "Torch", kind: "light", tier: 1,
      detail: "light this room: detailed look, +15 search (consumed)" },
    { name: "Candle", kind: "light", tier: 1,
      detail: "light this room: detailed look, +15 search (consumed)" },
    { name: "Hooded Lantern", kind: "lantern", tier: 2,
      detail: "burns an Oil Flask to light this room (+15 search)" },
    { name: "Oil Flask", kind: "oil", tier: 1,
      detail: "lantern fuel; or slick a floor / burn a feature" },
    { name: "Tinderbox", kind: "tinderbox", tier: 1, charges: 5,
      detail: "light this room without a torch (5 sparks)" },

    // --- Tools.
    { name: "Hempen Rope", kind: "rope", tier: 1,
      detail: "climb/pry features; escape a live enemy (Dex check)" },
    { name: "Grappling Hook", kind: "grapple", tier: 2,
      detail: "climb features; sure escape from a live enemy" },
    { name: "Thieves' Tools", kind: "thieves", tier: 2,
      detail: "+2 steal, open locked chests, spot mimics" },
    { name: "Crowbar", kind: "crowbar", tier: 1,
      detail: "pry chests/walls/statues; +5 search while carried" },
    { name: "Steel Mirror", kind: "mirror", tier: 2,
      detail: "peek through exits; +5 search while carried" },
    { name: "Chalk", kind: "chalk", tier: 1, charges: 10,
      detail: "mark this room on the map (10 marks)" },
    { name: "Healer's Kit", kind: "healer", tier: 2, charges: 5,
      detail: "heal 1d4+1 HP or stabilize the wounded (5 charges)" },
    { name: "Herbalism Kit", kind: "herbalism", tier: 2,
      detail: "food heals +2 while carried; forage once per room" },
    { name: "Navigator's Tools", kind: "navigator", tier: 3,
      detail: "use: direction and distance to the boss" },
    { name: "Fishing Tackle", kind: "fishing", tier: 2,
      detail: "use at a fountain: catch a Fresh Fish" },

    // --- Combat consumables and cures.
    { name: "Antitoxin", kind: "antitoxin", tier: 3,
      detail: "cure poison, or guard against the next poisoning" },
    { name: "Holy Water", kind: "thrown", tier: 2, heal: "2d6",
      detail: "throw: 2d6 radiant to undead, 1d4 splash to others" },
    { name: "Acid Vial", kind: "thrown", tier: 2, heal: "2d6",
      detail: "throw: 2d6 acid damage" },
    { name: "Alchemist's Fire", kind: "thrown", tier: 3, heal: "1d4",
      detail: "throw: 1d4 fire, then 1d4 burning for 2 turns" },
    { name: "Ball Bearings", kind: "hindrance", tier: 1,
      detail: "scatter: enemy attacks at -3 for a turn" },
    { name: "Caltrops", kind: "hindrance", tier: 1,
      detail: "scatter: 1d4 damage, enemy attacks at -3 for a turn" },
    { name: "Net", kind: "net", tier: 1,
      detail: "throw: enemy may lose its next turn" },
    { name: "Hunting Trap", kind: "trap", tier: 2,
      detail: "throw/set: 1d6 damage, enemy attacks at -2 for a turn" },
    { name: "Basic Poison", kind: "poison", tier: 4,
      detail: "apply to your weapon: next landed hit +2d4 poison" },

    // --- SRD weapons (behavior is the weapon system itself).
    { name: "Club", kind: "weapon", tier: 1, detail: "simple weapon, 1d4" },
    { name: "Javelin", kind: "weapon", tier: 1, detail: "simple weapon, 1d6" },
    { name: "Handaxe", kind: "weapon", tier: 1, detail: "simple weapon, 1d6" },
    { name: "Battleaxe", kind: "weapon", tier: 2, detail: "martial weapon, 1d8" },
    { name: "Rapier", kind: "weapon", tier: 2, detail: "martial weapon, 1d8 (rogues too)" },
    { name: "Greataxe", kind: "weapon", tier: 3, detail: "martial weapon, 1d12, two-handed" },
    { name: "Light Crossbow", kind: "weapon", tier: 3, detail: "simple weapon, 1d8, two-handed" },
  ];

  private static readonly BY_NAME = new Map<string, Gear.Def>(
    Gear.DEFS.map((def) => [def.name.toLowerCase(), def]));

  static def(name: string | null | undefined): Gear.Def | null {
    if (name == null) {
      return null;
    }
    return Gear.BY_NAME.get(name.toLowerCase()) ?? null;
  }

  static isGear(item: Item): boolean {
    return Gear.def(item.name) != null;
  }

  /** Food/drink that heals when eaten (heal popup + use rows). */
  static isFood(item: Item): boolean {
    const def = Gear.def(item.name);
    return def != null && (def.kind === "food" || def.kind === "drink")
      && def.heal != null;
  }

  /** Items with a combat "throw/scatter" action. */
  static isThrowable(item: Item): boolean {
    const def = Gear.def(item.name);
    return def != null && (def.kind === "thrown" || def.kind === "hindrance"
      || def.kind === "net" || def.kind === "trap" || def.kind === "oil");
  }

  /** Erika's inn menu: food and drink she keeps in stock. */
  static readonly INN_FOOD: string[] = [
    "Hearty Stew", "Meat Pie", "Cheese Wedge", "Dried Fruit",
    "Tankard of Ale", "Rations", "Bottle of Cheap Wine",
  ];

  /** Gear names unlocked at a vendor tier (cumulative). */
  static vendorGear(tier: number): Gear.Def[] {
    return Gear.DEFS.filter((def) => def.tier <= tier);
  }

  /** Gear names that can drop as loot on a floor tier (1..3+). */
  static lootGear(floorTier: number): Gear.Def[] {
    // Floor 1 sees tier 1, floor 2 tier <=2, floor 3+ everything
    // except Basic Poison stays a rare tier-4 vendor/loot find.
    const cap = floorTier <= 1 ? 1 : floorTier === 2 ? 2 : 4;
    return Gear.DEFS.filter((def) => def.tier <= cap
      && def.name !== "Fresh Fish" && def.name !== "Hearty Stew");
  }

  static has(items: Item[], name: string): boolean {
    return items.some((item) => item.name === name);
  }

  /** Thieves' Tools: +2 to steal rolls wherever stealing happens. */
  static stealBonus(items: Item[]): number {
    return Gear.has(items, "Thieves' Tools") ? 2 : 0;
  }

  /** Search bonus from carried tools (room light is separate). */
  static searchBonus(items: Item[]): number {
    let bonus = 0;
    if (Gear.has(items, "Crowbar")) {
      bonus += 5;
    }
    if (Gear.has(items, "Steel Mirror")) {
      bonus += 5;
    }
    return bonus;
  }

  /** Herbalism Kit: food heals this much extra while carried. */
  static foodBonus(items: Item[]): number {
    return Gear.has(items, "Herbalism Kit") ? 2 : 0;
  }

  /** Full charges for a fresh catalog copy, or undefined. */
  static fullCharges(name: string): number | undefined {
    return Gear.def(name)?.charges;
  }

  /**
   * Spend one charge. Returns "spent" (charges remain), "empty"
   * (that was the last one; caller removes the item), or "none"
   * (item has no charges; caller consumes it whole).
   */
  static spendCharge(item: Item): "spent" | "empty" | "none" {
    if (item.charges == null) {
      return "none";
    }
    item.charges--;
    return item.charges > 0 ? "spent" : "empty";
  }

  /** Display name with charges, e.g. "Healer's Kit (4 charges)". */
  static displayName(item: Item): string {
    if (item.charges == null) {
      return item.name;
    }
    return item.name + " (" + item.charges
      + (item.charges === 1 ? " charge" : " charges") + ")";
  }
}

export namespace Gear {
  export type Kind =
    | "food" | "drink" | "bedroll" | "tent" | "light" | "lantern"
    | "oil" | "tinderbox" | "rope" | "grapple" | "thieves"
    | "crowbar" | "mirror" | "chalk" | "healer" | "herbalism"
    | "navigator" | "fishing" | "antitoxin" | "thrown"
    | "hindrance" | "net" | "trap" | "poison" | "weapon";

  export interface Def {
    name: string;
    kind: Kind;
    /** Vendor tier that unlocks it (1 = opening shelves). */
    tier: number;
    /** Heal dice for food/drink; damage dice for thrown items. */
    heal?: string;
    /** Full charges on a fresh copy, when charge-based. */
    charges?: number;
    /** One-line use text for shop/inventory rows. */
    detail: string;
  }
}
