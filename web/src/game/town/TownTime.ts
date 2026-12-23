/**
 * Soft town time (0.5.0 part A): a gentle day cycle that flavors
 * descriptions, NPCs, and animals -- and closes nothing. Every
 * shop, service, and door works exactly the same at night as at
 * noon; the phase only changes what the town feels like.
 *
 * One tick is roughly one town action (a move between tiles, a
 * climb, a pet). Six ticks make a phase, six phases a day:
 *
 *   dawn -> morning -> noon -> afternoon -> dusk -> night -> dawn
 *
 * A completed dungeon run advances half a day (12 ticks, see
 * Town.noteRunEnded); resting in your own bed advances to the
 * next dawn. State is a single persisted tick count in the town
 * save (v8 `time.ticks`); older towns migrate to tick 0, which
 * is dawn of day 1.
 */

export type TownPhase =
  | "dawn" | "morning" | "noon" | "afternoon" | "dusk" | "night";

export const TOWN_PHASES: TownPhase[] = [
  "dawn", "morning", "noon", "afternoon", "dusk", "night",
];

/** Town actions per phase. */
export const TICKS_PER_PHASE = 6;
/** Ticks in a full day (6 phases). */
export const TICKS_PER_DAY = TICKS_PER_PHASE * TOWN_PHASES.length;

const PHASE_LINES: Record<TownPhase, string[]> = {
  dawn: [
    "Dawn is just breaking over the rooftops; the town smells of woodsmoke and beginnings.",
    "First light. Somewhere a shutter opens, and somebody is already sweeping.",
  ],
  morning: [
    "Morning light, businesslike and kind. The town is up and about its errands.",
    "A working morning: carts, buckets, and people who know where they're going.",
  ],
  noon: [
    "Noon. The sun stands straight over the square and the shadows hide under things.",
    "Midday glare; even the fountain looks like it is squinting.",
  ],
  afternoon: [
    "Afternoon, long and golden at the edges. Nobody is hurrying anymore.",
    "The day has loosened its collar. Cats own every warm patch of cobble.",
  ],
  dusk: [
    "Dusk. Lamps are coming on one by one, and the sky is doing its best work.",
    "Evening light, violet and forgiving. The inn windows glow first, as always.",
  ],
  night: [
    "Night. The town is quiet but never closed -- lamplight, stars, and Major on patrol.",
    "Deep night. Every door still opens for you; the town just whispers about it.",
  ],
};

/** Outdoor tiles that carry a phase flavor line in descriptions. */
const OUTDOOR_TILES = new Set([
  "gate", "south-street", "north-street", "square", "alley",
  "market", "well", "graveyard", "flower-garden", "woods-edge",
  "house-plot", "home-garden", "home-orchard", "shop-back-alley",
  "spell-shop-back-alley",
]);

export class TownClock {
  /** Total ticks since the town's day 1 dawn. Persisted (v8). */
  ticks = 0;

  constructor(ticks = 0) {
    this.ticks = Math.max(0, Math.trunc(ticks) || 0);
  }

  phase(): TownPhase {
    const index = Math.floor(this.ticks / TICKS_PER_PHASE)
      % TOWN_PHASES.length;
    return TOWN_PHASES[index];
  }

  /** 1-based day number. */
  day(): number {
    return Math.floor(this.ticks / TICKS_PER_DAY) + 1;
  }

  /** Ticks elapsed inside the current phase, 0..5. */
  tickInPhase(): number {
    return this.ticks % TICKS_PER_PHASE;
  }

  isNight(): boolean {
    const phase = this.phase();
    return phase === "night" || phase === "dusk";
  }

  /**
   * Advance time by n ticks (default 1). Returns the new phase
   * and whether the phase changed, so Game can print a flavor
   * line on transitions without polling. Negative n is ignored:
   * time in town only goes one way.
   */
  advance(n = 1): { phase: TownPhase; changed: boolean; flavor: string } {
    const before = this.phase();
    const steps = Math.max(0, Math.trunc(n) || 0);
    this.ticks += steps;
    const phase = this.phase();
    return { phase, changed: phase !== before, flavor: this.flavorLine() };
  }

  /** Ticks until the next dawn (at least 1, so resting always passes time). */
  ticksUntilDawn(): number {
    const into = this.ticks % TICKS_PER_DAY;
    return into === 0 ? TICKS_PER_DAY : TICKS_PER_DAY - into;
  }

  /** Advance to the next dawn; returns ticks passed. */
  advanceToDawn(): number {
    const steps = this.ticksUntilDawn();
    this.ticks += steps;
    return steps;
  }

  /** One flavor sentence for the current phase (rotates by day). */
  flavorLine(): string {
    const lines = PHASE_LINES[this.phase()];
    return lines[(this.day() - 1) % lines.length];
  }

  /** Short label for menus/headers, e.g. "dusk, day 3". */
  label(): string {
    return this.phase() + ", day " + this.day();
  }

  /**
   * Description hook: a phase line for outdoor tiles, "" indoors
   * (roofs count as outdoors). Game/Tile.describe appends this;
   * nothing about availability ever depends on it.
   */
  tileFlavor(tileId: string): string {
    if (tileId.endsWith("-roof")) {
      switch (this.phase()) {
        case "dawn": return "From up here, dawn arrives a minute early.";
        case "night": return "The stars are doing all the lighting up here.";
        case "dusk": return "The whole town's lamps come on below, one by one.";
        default: return "";
      }
    }
    if (!OUTDOOR_TILES.has(tileId)) {
      return "";
    }
    switch (tileId) {
      case "flower-garden":
        return this.phase() === "night"
          ? "The flowers have closed for the night; something small rustles between the beds."
          : this.phase() === "dawn"
            ? "Dew on every petal, and the bees are just clocking in."
            : "";
      case "woods-edge":
        return this.isNight()
          ? "The trees are a darker dark than the sky, full of small night noises."
          : "";
      case "graveyard":
        return this.phase() === "night"
          ? "The stones are pale in the dark, and entirely unbothered."
          : "";
      case "alley":
        return this.phase() === "night"
          ? "The alley at night is Major's whole kingdom, and he knows it."
          : "";
      default:
        return this.flavorLine();
    }
  }

  /** NPC presence hook: how a townsperson reads at this phase. */
  npcFlavor(npcName: string): string {
    const phase = this.phase();
    switch (npcName) {
      case "Lamp":
        return phase === "night" ? "Lamp is in his element, which is to say, awake and singing."
          : phase === "dawn" ? "Lamp is asleep wherever the night left him."
          : "";
      case "Mousey":
        return phase === "dawn" ? "Mousey is up with the dawn, sweeping the church steps."
          : phase === "night" ? "Mousey keeps a candle lit in the church window, for whoever needs it."
          : "";
      case "Erika":
        return phase === "night" ? "Erika is doing the inn's last rounds, candle in hand."
          : phase === "dawn" ? "Erika is already up, and the inn smells of breakfast."
          : "";
      case "Rose":
        return phase === "night" ? "Rose is still open. Rose is always still open. Don't ask how."
          : "";
      case "Liefling":
        return phase === "dawn" ? "Mayor Liefling does his dawn rounds, inspecting his town like a garden."
          : phase === "night" ? "A lamp still burns in the mayor's office window. Paperwork, presumably."
          : "";
      default:
        return "";
    }
  }

  /** Animal presence hook, appended to presence lines. */
  animalFlavor(species: "cat" | "dog"): string {
    switch (this.phase()) {
      case "night":
        return species === "cat"
          ? "Night suits a cat; the eyes give it away."
          : "Half asleep, but the tail still answers to a friendly voice.";
      case "dawn":
        return species === "cat"
          ? "Dawn patrol: every smell checked, in order."
          : "Up with the dawn and delighted about it.";
      case "noon":
        return "Sensibly parked in the shade.";
      default:
        return "";
    }
  }
}
