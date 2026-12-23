import { JavaRandom } from "../../util/JavaRandom.js";
import { Rng } from "../../util/Rng.js";

/**
 * Fantasy town names from syllable parts: a evocative first element
 * joined to a settlement suffix (Thornwick, Emberfall style), or a
 * two-syllable coined name. Seeded, so a town's name is reproducible;
 * generated once when a town is created and persisted in town.json.
 */
export class TownName {
  private static readonly FIRST: string[] = [
    "Thorn", "Ember", "Stone", "Raven", "Willow", "Ash", "Briar", "Cinder",
    "Dusk", "Elder", "Fen", "Glimmer", "Hallow", "Iron", "Juniper", "Kestrel",
    "Lark", "Mist", "Night", "Oaken", "Pale", "Quill", "Rowan", "Sable",
    "Tarn", "Umber", "Vale", "Winter", "Yarrow", "Zephyr", "Amber", "Bramble",
    "Copper", "Dawn", "Frost", "Gold", "Hazel", "Lantern", "Meadow", "North",
    "Opal", "Pine", "Reed", "Silver", "Thistle", "Wren",
  ];
  private static readonly SUFFIX: string[] = [
    "wick", "fall", "haven", "ford", "mere", "gate", "hollow", "reach",
    "spire", "watch", "brook", "crest", "dale", "fell", "gard", "helm",
    "keep", "marsh", "port", "ridge", "shaw", "stead", "thorpe", "vale",
    "wood", "bridge", "cliff", "field", "grove", "harbor",
  ];
  private static readonly ONSET: string[] = [
    "Ka", "Thae", "Mor", "Sel", "Va", "Lor", "Ael", "Bren", "Cor", "Dae",
    "Fen", "Gal", "Hel", "Ith", "Jor", "Kel", "Lys", "Mir", "Nor", "Ond",
    "Per", "Ryn", "Sar", "Tor", "Ul", "Ver", "Wyn", "Ysol", "Zel", "Ash",
  ];
  private static readonly CODA: string[] = [
    "dor", "mere", "thas", "wyn", "gard", "fell", "ris", "mund", "thar",
    "ven", "quil", "dun", "ara", "ion", "essa", "or", "ath", "il", "une", "or",
  ];

  private constructor() {
  }

  /**
   * Seeded name (Java `generate(long)`), or a fresh name from the
   * game's RNG when called with no seed (Java `generate()`; new town
   * / town reset).
   */
  static generate(seed?: number | bigint): string {
    const random = new JavaRandom(seed ?? Rng.random().nextLong());
    if (random.nextInt(100) < 70) {
      return TownName.FIRST[random.nextInt(TownName.FIRST.length)]
        + TownName.SUFFIX[random.nextInt(TownName.SUFFIX.length)];
    }
    return TownName.ONSET[random.nextInt(TownName.ONSET.length)]
      + TownName.CODA[random.nextInt(TownName.CODA.length)];
  }
}
