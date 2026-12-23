/**
 * Your house (0.5.0 part A): a plot in town Mayor Liefling
 * sells for about 500 gp, and -- once bought -- a small
 * persistent worldspace of its own: the plot, a garden, an
 * orchard, and the house interior. Ownership, upgrades,
 * storage, and crops live in the town save (v8 `home`), so the
 * house outlives characters exactly like the inn room storage
 * does; whoever comes next inherits the keys.
 *
 * Before purchase the plot tile is visitable and examinable,
 * but the garden, orchard, and interior are not enterable
 * (Town.canEnterTile; Game enforces it on movement/buttons).
 * After purchase all four tiles are yours to walk.
 *
 * Upgrades are bought from the mayor (Town.buyHomeUpgrade);
 * each is a level ladder with coin costs, persisted. The bed
 * heals and refreshes spells, the kitchen is a cooking hearth,
 * storage grows the chest, garden/orchard upgrades add planting
 * beds/trees. Crops grow with soft town time (Town.advanceTime
 * / runs / resting) and harvest free into your pack.
 */

export type HomeUpgradeId =
  | "bed" | "kitchen" | "storage" | "garden" | "orchard"
  | "porch" | "furnishings";

export interface HomeUpgradeDef {
  id: HomeUpgradeId;
  name: string;
  /** Cost in copper per level, index 0 = level 1. */
  costsCopper: number[];
  blurb: string;
  /** What each level grants, for menus. */
  levelText: string[];
}

export const HOUSE_PRICE_COPPER = 50000; // 500 gp

export const HOME_UPGRADES: HomeUpgradeDef[] = [
  {
    id: "bed", name: "Bed", costsCopper: [5000, 15000],
    blurb: "A real bed, in your own house. Rest heals and refreshes spells.",
    levelText: [
      "sturdy bed: rest heals half your HP and refreshes spells",
      "feather bed: rest heals fully and refreshes spells",
    ],
  },
  {
    id: "kitchen", name: "Kitchen Hearth", costsCopper: [7500],
    blurb: "A cooking hearth of your own (cooking flag for recipes).",
    levelText: ["stone hearth: you can cook at home"],
  },
  {
    id: "storage", name: "Storage Chest", costsCopper: [10000, 25000],
    blurb: "A bigger chest for what you can't bear to lose.",
    levelText: ["iron-bound chest: storage for 50 items",
      "vault chest: storage for 120 items"],
  },
  {
    id: "garden", name: "Garden Beds", costsCopper: [6000, 14000],
    blurb: "Raised beds in the home garden, ready for planting.",
    levelText: ["4 garden beds", "8 garden beds"],
  },
  {
    id: "orchard", name: "Orchard Trees", costsCopper: [9000, 20000],
    blurb: "Young fruit trees in the home orchard.",
    levelText: ["3 orchard trees", "6 orchard trees"],
  },
  {
    id: "porch", name: "Porch", costsCopper: [4000],
    blurb: "A porch with a bench, for watching your street.",
    levelText: ["porch and bench (the town approves)"],
  },
  {
    id: "furnishings", name: "Furnishings", costsCopper: [8000],
    blurb: "Table, chairs, rug, curtains -- a house that looks lived in.",
    levelText: ["furnished rooms (cozy, by any standard)"],
  },
];

export function homeUpgradeById(id: string): HomeUpgradeDef | null {
  return HOME_UPGRADES.find((u) => u.id === id) ?? null;
}

/** Storage capacity by storage upgrade level (0 = included chest). */
export function homeStorageCapacity(storageLevel: number): number {
  return storageLevel >= 2 ? 120 : storageLevel >= 1 ? 50 : 20;
}

export function gardenBeds(gardenLevel: number): number {
  return gardenLevel >= 2 ? 8 : gardenLevel >= 1 ? 4 : 0;
}

export function orchardTrees(orchardLevel: number): number {
  return orchardLevel >= 2 ? 6 : orchardLevel >= 1 ? 3 : 0;
}

export interface CropDef {
  id: string;
  name: string;
  where: "garden" | "orchard";
  /** Soft-time ticks from planting to ready. */
  growTicks: number;
  /** Catalog item harvested, and how many. Free, always. */
  yieldItem: string;
  yieldCount: number;
  blurb: string;
}

export const CROPS: CropDef[] = [
  {
    id: "berries", name: "Berry Bushes", where: "garden",
    growTicks: 18, yieldItem: "Dried Fruit", yieldCount: 2,
    blurb: "Tart little berries, dried on the porch rail.",
  },
  {
    id: "grain", name: "Grain Patch", where: "garden",
    growTicks: 24, yieldItem: "Rations", yieldCount: 2,
    blurb: "Hardy grain, milled and packed as travel rations.",
  },
  {
    id: "herbs", name: "Herb Bed", where: "garden",
    growTicks: 12, yieldItem: "Cheese Wedge", yieldCount: 1,
    blurb: "Herbs for the kitchen; the cheese is a neighbor's thanks.",
  },
  {
    id: "apples", name: "Apple Tree", where: "orchard",
    growTicks: 36, yieldItem: "Dried Fruit", yieldCount: 3,
    blurb: "Crisp apples, dried into rings that keep forever.",
  },
  {
    id: "pears", name: "Pear Tree", where: "orchard",
    growTicks: 36, yieldItem: "Dried Fruit", yieldCount: 3,
    blurb: "Pears so ripe they practically pack themselves.",
  },
];

export function cropById(id: string): CropDef | null {
  return CROPS.find((c) => c.id === id) ?? null;
}

/** One planted bed/tree. `readyAtTick` is a town-clock tick. */
export interface Planting {
  cropId: string;
  plantedAtTick: number;
  readyAtTick: number;
}

export class HomeState {
  owned = false;
  /** Character who signed the deed (flavor; keys pass on). */
  ownerName = "";
  readonly upgrades: Record<HomeUpgradeId, number> = {
    bed: 0, kitchen: 0, storage: 0, garden: 0, orchard: 0,
    porch: 0, furnishings: 0,
  };
  /** Stored item names, like inn storage. Capacity by upgrade. */
  readonly storage: string[] = [];
  readonly garden: Planting[] = [];
  readonly orchard: Planting[] = [];

  level(id: HomeUpgradeId): number {
    return this.upgrades[id] ?? 0;
  }

  /** Cooking hearth flag (kitchen upgrade bought). */
  canCook(): boolean {
    return this.owned && this.level("kitchen") >= 1;
  }

  storageCapacity(): number {
    return homeStorageCapacity(this.level("storage"));
  }

  /** Next upgrade level's cost in copper, or null when maxed. */
  nextCostCopper(id: HomeUpgradeId): number | null {
    const def = homeUpgradeById(id);
    if (def == null) {
      return null;
    }
    const level = this.level(id);
    return level < def.costsCopper.length ? def.costsCopper[level] : null;
  }

  plantings(where: "garden" | "orchard"): Planting[] {
    return where === "garden" ? this.garden : this.orchard;
  }

  capacity(where: "garden" | "orchard"): number {
    return where === "garden"
      ? gardenBeds(this.level("garden"))
      : orchardTrees(this.level("orchard"));
  }

  /** Ready plantings at a town-clock tick. */
  readyCount(where: "garden" | "orchard", tick: number): number {
    return this.plantings(where).filter((p) => tick >= p.readyAtTick).length;
  }

  /** One-line status for menus/descriptions. */
  statusLine(tick: number): string {
    if (!this.owned) {
      return "The house plot is for sale -- see Mayor Liefling (about 500 gp).";
    }
    const parts = ["Your house"];
    if (this.level("bed") > 0) parts.push("bed");
    if (this.canCook()) parts.push("hearth");
    if (this.level("porch") > 0) parts.push("porch");
    const ready = this.readyCount("garden", tick)
      + this.readyCount("orchard", tick);
    if (ready > 0) {
      parts.push(ready + (ready === 1 ? " crop" : " crops") + " ready to harvest");
    }
    return parts.join(", ") + ".";
  }

  toJson(): Record<string, unknown> {
    const planting = (p: Planting): Record<string, unknown> => ({
      crop: p.cropId, planted_at: p.plantedAtTick, ready_at: p.readyAtTick,
    });
    return {
      owned: this.owned,
      owner: this.ownerName,
      upgrades: { ...this.upgrades },
      storage: [...this.storage],
      garden: this.garden.map(planting),
      orchard: this.orchard.map(planting),
    };
  }

  /** Tolerant load: unknown/missing fields default, never throws. */
  static fromJson(raw: unknown): HomeState {
    const home = new HomeState();
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
      return home;
    }
    const json = raw as Record<string, unknown>;
    home.owned = json["owned"] === true;
    home.ownerName = typeof json["owner"] === "string" ? json["owner"] : "";
    const upgrades = json["upgrades"];
    if (upgrades != null && typeof upgrades === "object"
        && !Array.isArray(upgrades)) {
      for (const def of HOME_UPGRADES) {
        const value = (upgrades as Record<string, unknown>)[def.id];
        if (typeof value === "number") {
          home.upgrades[def.id] = Math.max(0,
            Math.min(def.costsCopper.length, Math.trunc(value)));
        }
      }
    }
    if (Array.isArray(json["storage"])) {
      for (const entry of json["storage"] as unknown[]) {
        if (typeof entry === "string") {
          home.storage.push(entry);
        }
      }
    }
    const loadPlantings = (key: string, into: Planting[]): void => {
      if (!Array.isArray(json[key])) {
        return;
      }
      for (const entry of json[key] as unknown[]) {
        if (entry == null || typeof entry !== "object"
            || Array.isArray(entry)) {
          continue;
        }
        const p = entry as Record<string, unknown>;
        if (typeof p["crop"] === "string" && cropById(p["crop"]) != null) {
          into.push({
            cropId: p["crop"],
            plantedAtTick: typeof p["planted_at"] === "number"
              ? Math.trunc(p["planted_at"]) : 0,
            readyAtTick: typeof p["ready_at"] === "number"
              ? Math.trunc(p["ready_at"]) : 0,
          });
        }
      }
    };
    loadPlantings("garden", home.garden);
    loadPlantings("orchard", home.orchard);
    return home;
  }
}
