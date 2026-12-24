/**
 * Seed-randomized town layout (0.5.0 part A).
 *
 * The town skeleton -- gate, streets, square, alley, market,
 * well, flower garden, woods edge -- keeps its shape, so the
 * town always reads as a town. What the seed shuffles is where
 * the buildings stand: Rose's shop, Elior's bank, Erika's inn,
 * Ali's spell shop, and Mousey's church are dealt onto five
 * building plots around the skeleton, the mayor's hall and the
 * house plot pick a spot each, the graveyard tucks in beside
 * wherever the church landed, back alleys appear behind the two
 * shops, and every tile picks a description variant. Two towns
 * with different seeds are genuinely different walks; the same
 * seed always deals the same town.
 *
 * Guarantees, by construction (and unit-tested):
 * - No two NPC buildings are orthogonally adjacent ("non-
 *   adjacent-ish": diagonals happen, shared walls don't).
 * - The gate is always the dungeon entrance, south of South
 *   Street. The graveyard is reachable only through the church.
 * - Every street-level tile is reachable from the gate by
 *   walking (home tiles included; Game gates entry until the
 *   house is bought, the graph itself is whole).
 * - Roofs share their building's cell, wherever it landed.
 *
 * A layout is generated once per town and persisted in the town
 * save (v8 `layout`). Moving town (Mayor Liefling, free, same
 * town name) rerolls it from a fresh seed. Pre-0.5.0 saves keep
 * the LEGACY layout below until the player accepts the one-time
 * "update town features" soft regeneration (see Town).
 *
 * Town save v9 adds Ben's forge ("blacksmith"): dealt onto a
 * free street-adjacent cell in fresh layouts, parked unreachable
 * in the legacy layout, and synthesized into existing post-0.5.0
 * layouts on load (addForgePosition) so every other position in
 * a v8 town stays exactly where it was.
 *
 * Town save v10 adds Wickhin's retraining shop ("retrain-shop")
 * the same way: fresh layouts include it, existing updated towns
 * gain only that shop (addRetrainPosition), and legacy towns keep
 * it parked until "update town features".
 */

export interface TilePos {
  x: number;
  y: number;
}

export interface TownLayoutData {
  /** Seed this layout was dealt from (hash of name / move count). */
  seed: number;
  /** How many times the town has moved (0 = founding layout). */
  moveCount: number;
  /** True for the pre-0.5.0 hand-authored layout (migration). */
  legacy: boolean;
  /** tile id -> grid position (roofs share their building's). */
  positions: Record<string, TilePos>;
  /** tile id -> description variant index. */
  flavor: Record<string, number>;
}

/** Tiles added after the legacy town; unreachable in it. */
export const FEATURE_TILES = [
  "mayor-hall", "flower-garden", "woods-edge", "house-plot",
  "home-garden", "home-orchard", "home-interior",
  "shop-back-alley", "spell-shop-back-alley",
  // v9: Ben's forge, parked in legacy towns until the update.
  "blacksmith",
  // v10: Wickhin's retraining shop, same migration as the forge.
  "retrain-shop",
];

/** Every tile id a layout positions (roofs follow buildings). */
export const LAYOUT_TILE_IDS = [
  "gate", "south-street", "north-street", "square", "alley",
  "market", "well", "shop", "bank", "inn", "spell-shop",
  "church", "graveyard", "inn-room", "mayor-hall",
  "flower-garden", "woods-edge", "house-plot", "home-garden",
  "home-orchard", "home-interior", "shop-back-alley",
  "spell-shop-back-alley", "blacksmith", "retrain-shop",
];

/** FNV-1a 32-bit hash of a string key; deterministic everywhere. */
export function layoutHash(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Small seeded PRNG (mulberry32) so layout deals are reproducible. */
export function layoutRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The fixed skeleton. Coordinates: x east, y south (north is
 * -y, as everywhere in town). The gate is the southernmost
 * street tile, dungeon stairs and all.
 */
const SKELETON: Record<string, TilePos> = {
  "gate": { x: 2, y: 5 },
  "south-street": { x: 2, y: 4 },
  "square": { x: 2, y: 3 },
  "north-street": { x: 2, y: 2 },
  "alley": { x: 1, y: 3 },
  "market": { x: 3, y: 3 },
  "well": { x: 3, y: 4 },
  "flower-garden": { x: 1, y: 2 },
  "woods-edge": { x: 0, y: 2 },
};

/**
 * The five building plots, each orthogonally adjacent to street
 * tiles only -- never to another plot -- which is what makes
 * the non-adjacency guarantee hold for any deal.
 */
const BUILDING_PLOTS: TilePos[] = [
  { x: 1, y: 4 }, // west of South Street, south of the alley
  { x: 3, y: 5 }, // east of the gate, south of the well
  { x: 3, y: 2 }, // east of North Street, north of the market
  { x: 0, y: 3 }, // west of the alley
  { x: 4, y: 3 }, // east of the market
];

const BUILDINGS = ["shop", "bank", "inn", "spell-shop", "church"];

/** Mayor's hall spots: each touches a street/flavor tile only. */
const MAYOR_SPOTS: TilePos[] = [
  { x: 2, y: 1 }, // north of North Street
  { x: 0, y: 1 }, // north of the woods edge
  { x: 2, y: 6 }, // south of the gate (the hall by the road)
];

/** House plot spots, each with room for garden/orchard/interior. */
const HOUSE_SPOTS: { plot: TilePos; garden: TilePos[]; orchard: TilePos[]; interior: TilePos[] }[] = [
  { // west of the gate
    plot: { x: 1, y: 5 },
    garden: [{ x: 0, y: 5 }], orchard: [{ x: 0, y: 6 }],
    interior: [{ x: 1, y: 6 }],
  },
  { // east of the well
    plot: { x: 4, y: 4 },
    garden: [{ x: 5, y: 4 }], orchard: [{ x: 5, y: 5 }, { x: 5, y: 3 }],
    interior: [{ x: 4, y: 5 }, { x: 5, y: 5 }],
  },
  { // north of the flower garden
    plot: { x: 1, y: 1 },
    garden: [{ x: 0, y: 1 }, { x: 1, y: 0 }], orchard: [{ x: 0, y: 0 }],
    interior: [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }],
  },
];

/** Back-alley cell behind each building plot (away from street). */
function backAlleyFor(plot: TilePos): TilePos {
  const key = plot.x + "," + plot.y;
  switch (key) {
    case "1,4": return { x: 0, y: 4 };
    case "3,5": return { x: 4, y: 5 };
    case "3,2": return { x: 4, y: 2 };
    case "0,3": return { x: -1, y: 3 };
    default: return { x: 5, y: 3 }; // 4,3
  }
}

/** Graveyard candidate cells beside a church plot, north first. */
function graveyardCandidates(plot: TilePos): TilePos[] {
  return [
    { x: plot.x, y: plot.y - 1 },
    { x: plot.x + 1, y: plot.y },
    { x: plot.x - 1, y: plot.y },
    { x: plot.x, y: plot.y + 1 },
  ];
}

/** Description variant sentences, appended by Tile.describe. */
export const DESCRIPTION_VARIANTS: Record<string, string[]> = {
  "square": [
    "A chalk hopscotch grid, much argued over, marks one corner.",
    "Someone has planted marigolds around the fountain, defiantly cheerful.",
    "Pigeons conduct their parliament on the statue's shoulders.",
  ],
  "south-street": [
    "Laundry hangs overhead like flags of a very small, very clean nation.",
    "A cat-shaped shadow is painted on one wall; nobody admits to it.",
    "The cobbles here are newer, and somebody is proud of them.",
  ],
  "north-street": [
    "Flower boxes compete up and down the street, fiercely and silently.",
    "Crooked chimneys lean together like old friends sharing a secret.",
    "Awnings stripe the street in faded, beloved colors.",
  ],
  "alley": [
    "Crates, a rain barrel, and Major's whole kingdom, in that order.",
    "The walls are scratched with tallies -- someone counting something.",
    "It smells of rain, fish, and secrets kept professionally.",
  ],
  "market": [
    "Canvas flaps in the wind; the stalls dream of market day.",
    "Price tags from seasons past still advertise peaches.",
    "A scale with one pan missing presides over nothing, fairly.",
  ],
  "well": [
    "Coins glint at the bottom -- wishes, mostly copper.",
    "Initials are carved into the rim in the same handwriting at different ages.",
    "The bucket has a name painted on it. The name is Bucket.",
  ],
  "gate": [
    "The notice board is layered with bounties, lost cats, and crossed-out names.",
    "Skye's blanket by the stairs is folded with military precision.",
    "The dungeon stairs breathe cold air, even on warm days.",
  ],
  "flower-garden": [
    "Bees work the beds in shifts, union rules strictly observed.",
    "A bench faces the flowers, for sitting and being improved by them.",
    "Someone weeds here with love and a very small trowel.",
  ],
  "woods-edge": [
    "The trees start politely and get serious quickly.",
    "Mushrooms ring one stump in a near-perfect circle. Near enough.",
    "Birdsong, shade, and the feeling of being watched by squirrels.",
  ],
  "mayor-hall": [
    "A brass plaque by the door has been polished to a mirror.",
    "Flower boxes, a flag, and a notice about notices, posted neatly.",
    "The hall clock is five minutes fast. The mayor insists this is leadership.",
  ],
  "house-plot": [
    "Good soil, a fence that mostly fences, and room to become a home.",
    "An old apple stump marks where a garden wants to be.",
    "The plot catches the morning sun like it was saving it for you.",
  ],
  "shop-back-alley": [
    "Crates, barrels, and the shop's honest back door.",
    "Chalk marks tally deliveries nobody else remembers.",
  ],
  "spell-shop-back-alley": [
    "Faint chalk runes ring the back step; one just says NO.",
    "The air back here smells of ozone and old paper.",
  ],
  "blacksmith": [
    "Sparks drift from the chimney and die politely in the street.",
    "A rack of horseshoes by the door, each one argued into shape.",
    "The quench barrel steams; somewhere inside, a cat supervises.",
  ],
  "retrain-shop": [
    "A sign of a coat being re-cut hangs over the door, needle mid-stitch.",
    "Chalk tallies by the step count lives re-threaded, not lives replaced.",
    "The window shows twelve class banners, none of them hung higher than the rest.",
  ],
};

/** Street/flavor tiles a building may front onto. */
const STREET_TILES = ["gate", "south-street", "north-street",
  "square", "alley", "market", "well", "flower-garden",
  "woods-edge"];

/** NPC buildings the forge should not share a wall with. */
const NPC_BUILDINGS = ["shop", "bank", "inn", "spell-shop",
  "church", "mayor-hall"];

/**
 * Deterministic forge placement: the free cell nearest the
 * market (then the square) that fronts a street tile, preferring
 * cells that share no wall with another NPC building. Used by
 * generateLayout (after buildings/house/mayor are dealt, before
 * back alleys/graveyard/inn room, which then route around it)
 * and by sanitizeLayout to synthesize the forge into a v8
 * layout that predates it -- every other position untouched.
 * Falls back to any free street-adjacent cell, then to the free
 * cell nearest the market, so it always returns a position.
 */
export function addForgePosition(
    positions: Record<string, TilePos>): TilePos {
  return addBuildingPosition(positions, NPC_BUILDINGS);
}

/** Wickhin's shop: same placement, also avoiding Ben's forge. */
export function addRetrainPosition(
    positions: Record<string, TilePos>): TilePos {
  return addBuildingPosition(positions, [...NPC_BUILDINGS, "blacksmith"]);
}

function addBuildingPosition(
    positions: Record<string, TilePos>, avoidIds: string[]): TilePos {
  const occupied = new Set(Object.values(positions)
    .map((pos) => pos.x + "," + pos.y));
  const free = (pos: TilePos): boolean =>
    !occupied.has(pos.x + "," + pos.y);
  const adjacentTo = (pos: TilePos, ids: string[]): boolean =>
    ids.some((id) => {
      const other = positions[id];
      return other != null
        && Math.abs(other.x - pos.x) + Math.abs(other.y - pos.y) === 1;
    });
  const market = positions["market"] ?? { x: 3, y: 3 };
  const square = positions["square"] ?? { x: 2, y: 3 };
  const rank = (pos: TilePos): [number, number, number, number] => [
    Math.abs(pos.x - market.x) + Math.abs(pos.y - market.y),
    Math.abs(pos.x - square.x) + Math.abs(pos.y - square.y),
    pos.y, pos.x,
  ];
  const byRank = (a: TilePos, b: TilePos): number => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return ra[i] - rb[i];
    }
    return 0;
  };
  // Every cell fronting a street tile, best first.
  const candidates: TilePos[] = [];
  const seen = new Set<string>();
  for (const id of STREET_TILES) {
    const street = positions[id];
    if (street == null) continue;
    for (const [dx, dy] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
      const pos = { x: street.x + dx, y: street.y + dy };
      const key = pos.x + "," + pos.y;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(pos);
      }
    }
  }
  candidates.sort(byRank);
  const streetFront = candidates.filter(free);
  const noSharedWall = streetFront.filter(
    (pos) => !adjacentTo(pos, avoidIds));
  if (noSharedWall.length > 0) return noSharedWall[0];
  if (streetFront.length > 0) return streetFront[0];
  // Hand-edited layout with every street frontage taken: nearest
  // free cell to the market, spiraling out deterministically.
  for (let radius = 1; radius <= 12; radius++) {
    const ring: TilePos[] = [];
    for (let x = market.x - radius; x <= market.x + radius; x++) {
      for (let y = market.y - radius; y <= market.y + radius; y++) {
        if (Math.abs(x - market.x) + Math.abs(y - market.y) === radius) {
          ring.push({ x, y });
        }
      }
    }
    ring.sort(byRank);
    const spot = ring.find(free);
    if (spot != null) return spot;
  }
  return { x: market.x + 13, y: market.y };
}

/** The founding seed for a town name (deterministic from name). */
export function foundingSeed(townName: string): number {
  return layoutHash("town-layout|" + townName);
}

/** Seed for the nth move: same name, new deal, every time. */
export function moveSeed(townName: string, moveCount: number): number {
  return layoutHash("town-layout|" + townName + "|move|" + moveCount);
}

/**
 * Deal a layout from a seed. Pure and deterministic: the same
 * seed always produces the same positions and flavor picks.
 */
export function generateLayout(seed: number, moveCount = 0): TownLayoutData {
  const rng = layoutRng(seed);
  const positions: Record<string, TilePos> = {};
  const used = new Set<string>();
  const place = (id: string, pos: TilePos): void => {
    positions[id] = { x: pos.x, y: pos.y };
    used.add(pos.x + "," + pos.y);
  };
  const free = (pos: TilePos): boolean => !used.has(pos.x + "," + pos.y);

  for (const [id, pos] of Object.entries(SKELETON)) {
    place(id, pos);
  }

  // Deal the five NPC buildings onto the five plots.
  const plots = shuffled(BUILDING_PLOTS, rng);
  BUILDINGS.forEach((id, i) => place(id, plots[i]));
  const plotOf = (id: string): TilePos => positions[id];

  // House plot + its worldspace (garden/orchard/interior),
  // placed before the mayor so spots never collide.
  const house = HOUSE_SPOTS[Math.floor(rng() * HOUSE_SPOTS.length)];
  place("house-plot", house.plot);
  const placeFirstFree = (id: string, candidates: TilePos[]): void => {
    const spot = candidates.find(free) ?? candidates[0];
    place(id, spot);
  };
  placeFirstFree("home-garden", house.garden);
  placeFirstFree("home-interior", house.interior);
  placeFirstFree("home-orchard", house.orchard);

  // Mayor's hall on a remaining civic spot.
  const mayorSpots = shuffled(MAYOR_SPOTS.filter(free), rng);
  place("mayor-hall", mayorSpots[0] ?? MAYOR_SPOTS[0]);

  // Ben's forge (v9): free street-fronting cell nearest the
  // market, no shared wall with another NPC building. Dealt
  // before back alleys/graveyard/inn room so they route around
  // it; consumes no RNG, so the rest of the deal is unchanged.
  place("blacksmith", addForgePosition(positions));
  // Wickhin's retraining shop (v10): same deterministic deal,
  // right after the forge, also consuming no RNG.
  place("retrain-shop", addRetrainPosition(positions));

  // Back alleys behind the two shops, wherever they landed;
  // if the home worldspace took the cell, use another free
  // neighbor of the shop plot.
  const placeBackAlley = (id: string, building: string): void => {
    const plot = plotOf(building);
    const candidates = [backAlleyFor(plot),
      { x: plot.x, y: plot.y + 1 }, { x: plot.x, y: plot.y - 1 },
      { x: plot.x + 1, y: plot.y }, { x: plot.x - 1, y: plot.y }];
    place(id, candidates.find(free) ?? candidates[0]);
  };
  placeBackAlley("shop-back-alley", "shop");
  placeBackAlley("spell-shop-back-alley", "spell-shop");

  // Graveyard beside the church, first free side (north preferred).
  const graveSpots = graveyardCandidates(plotOf("church")).filter(free);
  place("graveyard", graveSpots[0] ?? { x: 4, y: 2 });

  // The inn room: a free cell beside the inn, else the inn's own
  // cell (door-only either way; the map folds it in).
  const inn = plotOf("inn");
  const roomSpots = [
    { x: inn.x, y: inn.y - 1 }, { x: inn.x + 1, y: inn.y },
    { x: inn.x - 1, y: inn.y }, { x: inn.x, y: inn.y + 1 },
  ].filter(free);
  if (roomSpots.length > 0) {
    place("inn-room", roomSpots[0]);
  } else {
    positions["inn-room"] = { x: inn.x, y: inn.y };
  }

  // Description variants, one seeded pick per flavored tile.
  const flavor: Record<string, number> = {};
  for (const id of Object.keys(DESCRIPTION_VARIANTS)) {
    flavor[id] = Math.floor(rng() * DESCRIPTION_VARIANTS[id].length);
  }

  return { seed, moveCount, legacy: false, positions, flavor };
}

/**
 * The pre-0.5.0 hand-authored layout, kept for migrated saves
 * until the player accepts the one-time feature update. The
 * 0.5.0 tiles are positioned off to the side and unreachable:
 * no exits lead to them (see TownMap.exits).
 */
export function legacyLayout(): TownLayoutData {
  const positions: Record<string, TilePos> = {
    "gate": { x: 1, y: 3 }, "bank": { x: 2, y: 3 },
    "south-street": { x: 1, y: 2 }, "shop": { x: 0, y: 2 },
    "well": { x: 2, y: 2 }, "alley": { x: 0, y: 1 },
    "square": { x: 1, y: 1 }, "market": { x: 2, y: 1 },
    "graveyard": { x: 3, y: 0 }, "north-street": { x: 1, y: 0 },
    "inn": { x: 2, y: 0 }, "spell-shop": { x: -1, y: 1 },
    "church": { x: 3, y: 1 }, "inn-room": { x: 2, y: -1 },
    // 0.5.0 tiles: parked, unreachable until the feature update.
    "mayor-hall": { x: 1, y: -2 }, "flower-garden": { x: 0, y: 0 },
    "woods-edge": { x: -1, y: 0 }, "house-plot": { x: 0, y: 3 },
    "home-garden": { x: -1, y: 3 }, "home-orchard": { x: -1, y: 4 },
    "home-interior": { x: 0, y: 4 },
    "shop-back-alley": { x: -1, y: 2 },
    "spell-shop-back-alley": { x: -2, y: 1 },
    // v9 forge: parked, unreachable until the feature update.
    "blacksmith": { x: 3, y: -2 },
    // v10 retraining shop: parked the same way.
    "retrain-shop": { x: 4, y: -2 },
  };
  return { seed: 0, moveCount: 0, legacy: true, positions, flavor: {} };
}

/** Compact signature, to prove a move actually redealt the town. */
export function layoutSignature(layout: TownLayoutData): string {
  return LAYOUT_TILE_IDS
    .map((id) => {
      const pos = layout.positions[id];
      return id + "@" + (pos == null ? "?" : pos.x + "," + pos.y);
    })
    .join(";");
}

/**
 * Validate a persisted layout; returns a repaired copy or null
 * when it is unusable (caller regenerates from the town name --
 * layout damage must never cost the player their town).
 */
export function sanitizeLayout(raw: unknown): TownLayoutData | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const json = raw as Record<string, unknown>;
  const rawPositions = json["positions"];
  if (rawPositions == null || typeof rawPositions !== "object"
      || Array.isArray(rawPositions)) {
    return null;
  }
  const positions: Record<string, TilePos> = {};
  let forgeMissing = false;
  let retrainMissing = false;
  for (const id of LAYOUT_TILE_IDS) {
    const entry = (rawPositions as Record<string, unknown>)[id];
    if (entry == null || typeof entry !== "object" || Array.isArray(entry)) {
      // A v8 layout predates Ben's forge: synthesize only the
      // forge position below, every other tile exactly as saved.
      // Any other missing tile still means an unusable layout.
      if (id === "blacksmith") {
        forgeMissing = true;
        continue;
      }
      if (id === "retrain-shop") {
        retrainMissing = true;
        continue;
      }
      return null;
    }
    const pos = entry as Record<string, unknown>;
    if (typeof pos["x"] !== "number" || typeof pos["y"] !== "number") {
      if (id === "blacksmith") {
        forgeMissing = true;
        continue;
      }
      if (id === "retrain-shop") {
        retrainMissing = true;
        continue;
      }
      return null;
    }
    positions[id] = { x: Math.trunc(pos["x"]), y: Math.trunc(pos["y"]) };
  }
  if (forgeMissing) {
    positions["blacksmith"] = addForgePosition(positions);
  }
  if (retrainMissing) {
    // A v9 (or older) layout predates Wickhin: synthesize only
    // the retraining shop, every other tile exactly as saved.
    positions["retrain-shop"] = addRetrainPosition(positions);
  }
  const flavor: Record<string, number> = {};
  const rawFlavor = json["flavor"];
  if (rawFlavor != null && typeof rawFlavor === "object"
      && !Array.isArray(rawFlavor)) {
    for (const [id, value] of Object.entries(
        rawFlavor as Record<string, unknown>)) {
      if (typeof value === "number" && id in DESCRIPTION_VARIANTS) {
        flavor[id] = Math.abs(Math.trunc(value))
          % DESCRIPTION_VARIANTS[id].length;
      }
    }
  }
  return {
    seed: typeof json["seed"] === "number" ? Math.trunc(json["seed"]) : 0,
    moveCount: typeof json["move_count"] === "number"
      ? Math.max(0, Math.trunc(json["move_count"])) : 0,
    legacy: json["legacy"] === true,
    positions,
    flavor,
  };
}
