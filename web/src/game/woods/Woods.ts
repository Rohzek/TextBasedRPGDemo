import { Rng } from "../../util/Rng.js";
import { Coins } from "../character/Coins.js";
import type { Character } from "../character/Character.js";
import { Direction } from "../dungeon/Direction.js";
import { Enemies } from "../enemies/Enemies.js";
import type { Enemy } from "../enemies/Enemy.js";
import { EnemyFactory } from "../enemies/EnemyFactory.js";
import { Gear } from "../items/Gear.js";
import type { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Hunt } from "./Hunt.js";

/**
 * The woods (0.5.0 part B): an enchanted overworld beside town.
 *
 * Entered from the woods-edge town tile (coordinator wires the
 * tile and the loop; INTEGRATION-B.md has the exact wiring).
 * The map is generated fresh on EVERY entry -- the trees move
 * when nobody is looking, and the game says so -- so there is
 * no woods layout to memorize and nothing to save between
 * visits. Leave any time from any tile ("leave woods"): the
 * paths fold back to the edge. That is the whole risk profile:
 * weaker loot than the dungeon (lost coins, a dropped weapon,
 * forage, one puzzle chest, pelts/meat), no permadeath trap,
 * and the one real danger is picking a fight you can't finish
 * (boar/bear/wolf, the escaped kobold, an occasional prowler).
 *
 * This module is a pure state machine: no IO, no Combat, no
 * Town. Actions return messages + flags; the coordinator loop
 * prints them, runs Combat when `encounter` says so, and calls
 * Quests.event(..., "SLAY", target, 1) on a kill (the hook is
 * `slayQuestTarget` + the on*Defeated helpers). Time ticks on
 * every move: the escaped kobold wanders, and after it is
 * killed or driven off another slips in on a different tile
 * some steps later, so kobold kill-quests can always progress
 * in the woods without re-entering.
 *
 * Generation uses a local LCG from the entry seed (like Quests)
 * so a seed reproduces a woods exactly for tests, and entering
 * the woods doesn't perturb the global dice sequence.
 */
export namespace Woods {
  export type TileKind =
    | "edge" | "clearing" | "grove" | "thicket" | "stream" | "pond"
    | "meadow" | "ruin" | "hollow" | "mushroom-ring" | "standing-stones"
    | "old-camp";

  export interface Tile {
    id: number;
    x: number;
    y: number;
    kind: TileKind;
    name: string;
    description: string;
    discovered: boolean;
    searched: boolean;
    /** Forage item name waiting here, or null. */
    forageItem: string | null;
    forageTaken: boolean;
    /** Lost coins hidden here (found by searching), or null. */
    lootCoins: Coins | null;
    lootCoinsTaken: boolean;
    /** Visible dropped item (the dropped weapon), or null. */
    lootItem: string | null;
    lootItemTaken: boolean;
    /** Huntable animal id present (Hunt.ANIMALS), or null. */
    animalId: string | null;
    /** This tile holds the puzzle chest. */
    puzzle: boolean;
  }

  export type PuzzleKind = "riddle" | "lever" | "statue";

  export interface Puzzle {
    kind: PuzzleKind;
    tileId: number;
    /** What the player reads on examine. */
    prompt: string;
    hint: string;
    /** Button labels; every label is a valid typed answer too. */
    choices: string[];
    /** Riddle/statue: accepted answers (normalized). Lever: sequence. */
    solution: string[];
    /** Lever progress so far (empty for riddle/statue). */
    progress: string[];
    attempts: number;
    solved: boolean;
    rewardCoins: Coins;
    rewardItem: string;
  }

  export interface KoboldState {
    /** Tile it currently haunts; -1 while waiting to respawn. */
    tileId: number;
    /** Steps until another escaped kobold slips in; null = present. */
    respawnInSteps: number | null;
    /** How many have been killed/driven off this visit. */
    escapes: number;
    lastTileId: number;
  }

  export interface WoodsState {
    version: 1;
    seed: number;
    width: number;
    height: number;
    tiles: Tile[];
    playerTileId: number;
    entryTileId: number;
    /** Moves taken this visit (the woods' clock). */
    steps: number;
    puzzle: Puzzle;
    kobold: KoboldState;
    /** Optional gnoll/goblin prowler tile; -1 when none/gone. */
    prowlerTileId: number;
    prowlerName: string | null;
    /** LCG state so serialize/deserialize resumes the same woods. */
    rngState: number;
  }

  export interface GenerateOptions {
    seed?: number;
    width?: number;
    height?: number;
  }

  // ----------------------------------------------------------------
  // Generation
  // ----------------------------------------------------------------

  class Lcg {
    state: number;
    constructor(seed: number) {
      this.state = seed === 0 ? 0x2545f491 : seed | 0;
    }
    nextInt(bound: number): number {
      this.state = (Math.imul(this.state, 1664525) + 1013904223) | 0;
      return (this.state >>> 16) % bound;
    }
    chance(percent: number): boolean {
      return this.nextInt(100) < percent;
    }
    pick<T>(list: readonly T[]): T {
      return list[this.nextInt(list.length)];
    }
    shuffle<T>(list: T[]): T[] {
      for (let i = list.length - 1; i > 0; i--) {
        const j = this.nextInt(i + 1);
        const tmp = list[i];
        list[i] = list[j];
        list[j] = tmp;
      }
      return list;
    }
  }

  const TILE_NAMES: Record<TileKind, string[]> = {
    "edge": ["The Woods' Edge"],
    "clearing": ["Sunlit Clearing", "Mossy Clearing", "Fern Clearing"],
    "grove": ["Birch Grove", "Old Oak Grove", "Pine Grove"],
    "thicket": ["Bramble Thicket", "Hazel Thicket", "Dark Thicket"],
    "stream": ["Babbling Stream", "Cold Stream", "Minnow Stream"],
    "pond": ["Mirror Pond", "Duck Pond", "Still Pond"],
    "meadow": ["Wildflower Meadow", "Clover Meadow", "Bee Meadow"],
    "ruin": ["Fallen Ruin", "Ivy Ruin", "Broken Arch"],
    "hollow": ["Hollow Tree", "Root Hollow", "Badger Hollow"],
    "mushroom-ring": ["Mushroom Ring", "Fairy Ring", "Toadstool Ring"],
    "standing-stones": ["Standing Stones"],
    "old-camp": ["Old Camp", "Cold Campfire", "Abandoned Camp"],
  };

  const TILE_DESCRIPTIONS: Record<TileKind, string[]> = {
    "edge": [
      "Town sounds fade behind you -- a door, a voice, then only leaves. "
        + "The path ahead splits around roots that were not, you are fairly "
        + "sure, arranged like that yesterday. The woods are enchanted and "
        + "make no apology for it: every visit, the trees have moved.",
    ],
    "clearing": [
      "Sunlight pours into a bowl of grass and ferns, thick with the smell "
        + "of warm earth. Butterflies work the flowers like they are paid by "
        + "the hour. Somewhere above, a bird is showing off.",
      "A clearing ringed with young birches, their leaves turning silver-side "
        + "in a breeze you can't quite feel. The grass is soft enough to nap "
        + "in, and something small has clearly tried.",
    ],
    "grove": [
      "Old trees stand in a loose circle, trunks furred with moss on the "
        + "north side, canopy so thick the light comes down green. Your "
        + "footsteps are quiet here whether you want them to be or not.",
      "A grove of tall pines, the ground deep in rust-colored needles that "
        + "hush every step. Resin and rain-that-hasn't-fallen-yet hang in the air.",
    ],
    "thicket": [
      "Brambles and hazel crowd the path to a green tunnel. Thorns tug at "
        + "your sleeves like the woods checking your pockets. Berries gleam "
        + "deep in the tangle where only birds and the determined can reach.",
      "A thicket so dense the light gives up halfway down. Small rustlings "
        + "start and stop around you, always just out of sight, always amused.",
    ],
    "stream": [
      "A stream chuckles over flat stones, cold enough to ache, clear enough "
        + "to count the minnows. Mint grows wild along the banks and perfumes "
        + "every step.",
      "Water threads between mossy rocks, pooling in amber shallows where "
        + "trout shadows hold still against the current. Dragonflies stitch "
        + "the air above it, blue as dropped sky.",
    ],
    "pond": [
      "A pond holds the sky so still that the trees reflected in it look more "
        + "real than the trees. Reeds whisper at the edges. Something plips, "
        + "leaving rings that widen and think better of it.",
      "Dark water under overhanging willows, lily pads crowded with frogs "
        + "who regard you as a passing weather event. The mud at the edge is "
        + "a guestbook of prints.",
    ],
    "meadow": [
      "A meadow waist-deep in wildflowers -- clover, yarrow, something purple "
        + "that smells like honey and summer. Bees drift through it in a "
        + "contented haze, too busy to mind you.",
      "Grass and flowers roll to the treeline, seed heads catching the light. "
        + "The whole place hums: insects, wind, and the green growing of things.",
    ],
    "ruin": [
      "Broken stones shoulder out of the leaf litter -- a wall once, a doorway "
        + "once, somebody's whole life once. Ivy has signed its name over all "
        + "of it. A carved lintel lies face-up, its letters worn to suggestions.",
      "Ruined masonry in the trees: two standing walls, a hearth gone cold "
        + "centuries ago, a step worn hollow by feet. The woods are patiently "
        + "eating the rest.",
    ],
    "hollow": [
      "An ancient tree, hollow as a held breath, its opening tall enough to "
        + "step into. Inside smells of dry rot and owl pellets. Someone -- "
        + "something -- has lined the floor with moss, carefully, like a bed.",
      "Roots arch over a hollow big enough to shelter in, the earth beneath "
        + "packed smooth. Acorns are cached in every crevice, counted by a "
        + "squirrel with strong opinions.",
    ],
    "mushroom-ring": [
      "A perfect ring of mushrooms, pale as moonlight, in grass that grows "
        + "darker inside the circle. The air smells faintly of rain and "
        + "something sweet you can't name. Stepping in feels like accepting "
        + "an invitation you didn't read.",
      "Toadstools in a ring, red-capped and storybook-smug. Fireflies drift "
        + "above them even in daylight, or something very like fireflies.",
    ],
    "standing-stones": [
      "Standing stones lean in a rough circle, taller than you, grey with "
        + "lichen and carved with spirals that seem to move if you look at "
        + "them sideways. In the center, half-sunk in the turf, sits a "
        + "stone chest with no visible lock.",
    ],
    "old-camp": [
      "A cold campfire ringed with stones, a log bench, a kettle rusted "
        + "through. Whoever camped here left in a hurry or in no hurry at "
        + "all -- the woods keep that part to themselves.",
      "An old camp: flattened grass where a tent stood, a fire pit full of "
        + "rain, a tin cup hanging from a branch by its handle, waiting.",
    ],
  };

  /** Forage by tile kind: what grows/lives where. */
  const FORAGE_BY_KIND: Partial<Record<TileKind, string[]>> = {
    "clearing": ["Wild Berries", "Crisp Apple", "Wild Herbs"],
    "grove": ["Wild Mushrooms", "Wild Herbs", "Crisp Apple"],
    "thicket": ["Wild Berries", "Bell Pepper", "Onion"],
    "stream": ["Wild Herbs", "Tomato"],
    "pond": ["Duck Egg", "Wild Herbs"],
    "meadow": ["Bell Pepper", "Tomato", "Onion", "Honeycomb", "Wild Berries"],
    "hollow": ["Wild Mushrooms", "Honeycomb"],
    "mushroom-ring": ["Wild Mushrooms", "Wild Herbs"],
    "ruin": ["Wild Herbs", "Onion"],
    "old-camp": ["Onion", "Tomato"],
  };

  /** Weak dropped weapons: somebody's bad day, your lucky find. */
  const DROPPED_WEAPONS = ["Dagger", "Club", "Handaxe", "Shortsword",
    "Quarterstaff", "Spear", "Light Hammer", "Javelin"];

  const RIDDLES: { prompt: string; hint: string; answers: string[];
    choices: string[] }[] = [
    { prompt: "Carved around the chest lid: \"I speak without a mouth and "
        + "hear without ears. I have no body, but I come alive with wind. "
        + "What am I?\"",
      hint: "Shout at the stones and something shouts back.",
      answers: ["echo", "an echo", "the echo"],
      choices: ["answer: an echo", "answer: the wind", "answer: a ghost"] },
    { prompt: "Carved around the chest lid: \"The more of me you take, "
        + "the more you leave behind. What am I?\"",
      hint: "Look at the soft earth around the stones.",
      answers: ["footsteps", "steps", "footstep", "a footstep"],
      choices: ["answer: footsteps", "answer: breaths", "answer: coins"] },
    { prompt: "Carved around the chest lid: \"I am always coming but "
        + "never arrive. What am I?\"",
      hint: "The innkeeper says it about rest days.",
      answers: ["tomorrow", "the tomorrow"],
      choices: ["answer: tomorrow", "answer: winter", "answer: the boss"] },
    { prompt: "Carved around the chest lid: \"What has roots nobody sees, "
        + "is taller than trees, up and up it goes, and yet never grows?\"",
      hint: "You can see one from the town gate on a clear day.",
      answers: ["mountain", "a mountain", "the mountain"],
      choices: ["answer: a mountain", "answer: a tower", "answer: smoke"] },
  ];

  const LEVER_SIGILS = ["sun", "moon", "star", "leaf", "wave"];
  const STATUE_HINTS: { hint: string; answer: string }[] = [
    { hint: "Face me toward the dawn, and I will open my hands.",
      answer: "east" },
    { hint: "Face me toward the dusk, and I will open my hands.",
      answer: "west" },
    { hint: "Face me toward the cold star that never moves, "
        + "and I will open my hands.",
      answer: "north" },
    { hint: "Face me toward the warm wind and the long summer, "
        + "and I will open my hands.",
      answer: "south" },
  ];

  export function generate(options: GenerateOptions = {}): WoodsState {
    const seed = (options.seed ?? Rng.nextInt(0x7fffffff)) | 0;
    const rng = new Lcg(seed);
    const width = Math.max(4, Math.min(12, options.width ?? 7));
    const height = Math.max(4, Math.min(12, options.height ?? 7));

    const kinds: TileKind[] = ["clearing", "grove", "thicket", "stream",
      "pond", "meadow", "ruin", "hollow", "mushroom-ring", "old-camp"];
    const tiles: Tile[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const kind = rng.pick(kinds);
        tiles.push({
          id: y * width + x, x, y, kind,
          name: rng.pick(TILE_NAMES[kind]),
          description: rng.pick(TILE_DESCRIPTIONS[kind]),
          discovered: false, searched: false,
          forageItem: null, forageTaken: false,
          lootCoins: null, lootCoinsTaken: false,
          lootItem: null, lootItemTaken: false,
          animalId: null, puzzle: false,
        });
      }
    }

    // Entry at the south-center edge; puzzle stones far from it.
    const entryX = Math.floor(width / 2);
    const entry = tiles[(height - 1) * width + entryX];
    entry.kind = "edge";
    entry.name = TILE_NAMES["edge"][0];
    entry.description = TILE_DESCRIPTIONS["edge"][0];
    entry.discovered = true;

    const far = tiles.filter((t) => t.id !== entry.id
      && Math.abs(t.x - entry.x) + Math.abs(t.y - entry.y) >= 4);
    const puzzleTile = rng.pick(far.length > 0 ? far : tiles.slice(0, -1));
    puzzleTile.kind = "standing-stones";
    puzzleTile.name = TILE_NAMES["standing-stones"][0];
    puzzleTile.description = TILE_DESCRIPTIONS["standing-stones"][0];
    puzzleTile.puzzle = true;

    const shuffled = rng.shuffle(tiles.filter((t) => t.id !== entry.id));
    let cursor = 0;
    const nextTile = (): Tile => shuffled[cursor++ % shuffled.length];

    // Forage: generous -- this is the cooking supply run.
    const forageCount = 8 + rng.nextInt(5); // 8..12
    for (let i = 0; i < forageCount; i++) {
      const tile = nextTile();
      const pool = FORAGE_BY_KIND[tile.kind]
        ?? ["Wild Berries", "Wild Herbs"];
      tile.forageItem = rng.pick(pool);
      tile.forageTaken = false;
    }

    // Lost coins: small, hidden, weaker than any dungeon room.
    const coinCount = 3 + rng.nextInt(3); // 3..5
    for (let i = 0; i < coinCount; i++) {
      const tile = nextTile();
      tile.lootCoins = new Coins(5 + rng.nextInt(40),
        rng.chance(50) ? 1 + rng.nextInt(3) : 0, 0,
        rng.chance(15) ? 1 : 0, 0);
      tile.lootCoinsTaken = false;
    }

    // Exactly one dropped weapon, visible.
    const weaponTile = nextTile();
    weaponTile.lootItem = rng.pick(DROPPED_WEAPONS);
    weaponTile.lootItemTaken = false;

    // Huntable animals on their own tiles.
    const animalCount = 6 + rng.nextInt(4); // 6..9
    for (let i = 0; i < animalCount; i++) {
      const tile = nextTile();
      if (tile.animalId == null) {
        tile.animalId = Hunt.pickAnimal(
          rng.nextInt(Hunt.ANIMALS.reduce((s, a) => s + a.weight, 0))).id;
      }
    }

    // The escaped kobold starts away from the edge.
    const koboldTile = rng.pick(far.length > 0 ? far : shuffled);

    // Occasional prowler (gnoll/goblin) for kill-quest progress.
    let prowlerTileId = -1;
    let prowlerName: string | null = null;
    if (rng.chance(60)) {
      const tile = nextTile();
      prowlerTileId = tile.id;
      prowlerName = rng.chance(40) ? "Gnoll" : "Goblin";
    }

    const puzzle = makePuzzle(rng, puzzleTile.id);

    return {
      version: 1, seed, width, height, tiles,
      playerTileId: entry.id, entryTileId: entry.id, steps: 0,
      puzzle,
      kobold: { tileId: koboldTile.id, respawnInSteps: null,
        escapes: 0, lastTileId: koboldTile.id },
      prowlerTileId, prowlerName,
      rngState: rng.state,
    };
  }

  function makePuzzle(rng: Lcg, tileId: number): Puzzle {
    const rewardCoins = new Coins(rng.nextInt(50), 2 + rng.nextInt(6),
      rng.chance(40) ? 1 : 0, 1 + rng.nextInt(2), 0);
    const rewardItem = rng.pick(["Weathered Recipe Card", "Spice Kit",
      "Lesser Potion of Healing", "Honeycomb", "Weathered Recipe Card"]);
    const kind = rng.pick(["riddle", "lever", "statue"] as PuzzleKind[]);
    if (kind === "riddle") {
      const riddle = rng.pick(RIDDLES);
      return { kind, tileId, prompt: riddle.prompt, hint: riddle.hint,
        choices: riddle.choices, solution: riddle.answers,
        progress: [], attempts: 0, solved: false,
        rewardCoins, rewardItem };
    }
    if (kind === "lever") {
      const sigils = rng.shuffle([...LEVER_SIGILS]).slice(0, 3);
      const sequence = rng.shuffle([...sigils]);
      return { kind, tileId,
        prompt: "Three stone levers stand before the chest, carved with a "
          + sigils.join(", a ") + ". An inscription reads: \"Pull us in "
          + "the order the day remembers: first the " + sequence[0]
          + ", then the " + sequence[1] + ", and last the "
          + sequence[2] + ".\"",
        hint: "The inscription gives the order; a wrong pull resets them all.",
        choices: sigils.map((s) => "pull " + s + " lever"),
        solution: sequence, progress: [], attempts: 0, solved: false,
        rewardCoins, rewardItem };
    }
    const statue = rng.pick(STATUE_HINTS);
    return { kind, tileId,
      prompt: "A weathered statue kneels before the chest, hands cupped, "
        + "mounted on a stone disc that can turn. Its plinth reads: \""
        + statue.hint + "\"",
      hint: "Turn the statue to face the right direction.",
      choices: ["turn statue north", "turn statue south",
        "turn statue east", "turn statue west"],
      solution: [statue.answer], progress: [], attempts: 0,
      solved: false, rewardCoins, rewardItem };
  }

  // ----------------------------------------------------------------
  // Tiles, movement, time
  // ----------------------------------------------------------------

  export function tileById(state: WoodsState, id: number): Tile {
    return state.tiles[id];
  }

  export function currentTile(state: WoodsState): Tile {
    return state.tiles[state.playerTileId];
  }

  export function tileAt(state: WoodsState, x: number, y: number): Tile | null {
    if (x < 0 || y < 0 || x >= state.width || y >= state.height) {
      return null;
    }
    return state.tiles[y * state.width + x];
  }

  /** Every in-bounds neighbor is walkable; the woods have no walls. */
  export function exits(state: WoodsState, tile = currentTile(state)): Direction[] {
    return Direction.values().filter((dir) =>
      tileAt(state, tile.x + dir.dx, tile.y + dir.dy) != null);
  }

  export type Encounter = "kobold" | "prowler" | null;

  export interface MoveResult {
    moved: boolean;
    tile: Tile;
    messages: string[];
    /** Combat the coordinator should start on arrival, if any. */
    encounter: Encounter;
  }

  /**
   * Walk one tile. Ticks the woods clock: the kobold wanders
   * every few steps and respawns on a different tile after
   * being killed/driven off. Arrival on the kobold/prowler
   * tile reports an encounter; the coordinator runs Combat.
   */
  export function move(state: WoodsState, direction: Direction): MoveResult {
    const from = currentTile(state);
    const to = tileAt(state, from.x + direction.dx, from.y + direction.dy);
    if (to == null) {
      return { moved: false, tile: from, encounter: null,
        messages: ["The trees close ranks that way -- bramble, root, and "
          + "a slope of wet leaves. The woods end there, or pretend to. "
          + "(You can leave the woods from anywhere: 'leave woods'.)"] };
    }
    state.playerTileId = to.id;
    to.discovered = true;
    state.steps++;
    const messages = tick(state);
    return { moved: true, tile: to, messages,
      encounter: encounterHere(state) };
  }

  export function encounterHere(state: WoodsState): Encounter {
    if (state.kobold.tileId === state.playerTileId) {
      return "kobold";
    }
    if (state.prowlerTileId === state.playerTileId
      && state.prowlerName != null) {
      return "prowler";
    }
    return null;
  }

  /**
   * Advance the woods clock one step (called by move; exposed
   * so waiting/searching can tick time too). Returns flavor
   * messages: kobold sign, respawn sign.
   */
  export function tick(state: WoodsState): string[] {
    const messages: string[] = [];
    const rng = new Lcg(state.rngState);
    const kobold = state.kobold;
    if (kobold.respawnInSteps != null) {
      kobold.respawnInSteps--;
      if (kobold.respawnInSteps <= 0) {
        kobold.respawnInSteps = null;
        kobold.tileId = randomTileAwayFrom(state, rng,
          [state.playerTileId, kobold.lastTileId]);
        kobold.lastTileId = kobold.tileId;
        messages.push("Somewhere in the green, a twig snaps and a small "
          + "voice curses in Draconic. Another escaped kobold has slipped "
          + "into the woods.");
      }
    } else if (state.steps % 3 === 0
      && kobold.tileId !== state.playerTileId) {
      // It wanders: a different tile every few steps, never onto you.
      const next = randomTileAwayFrom(state, rng,
        [state.playerTileId, kobold.tileId]);
      kobold.tileId = next;
      kobold.lastTileId = next;
      if (adjacent(state, next, state.playerTileId)) {
        messages.push("You hear scrabbling and muttering nearby -- the "
          + "escaped kobold is close.");
      }
    }
    state.rngState = rng.state;
    return messages;
  }

  function adjacent(state: WoodsState, a: number, b: number): boolean {
    const ta = state.tiles[a];
    const tb = state.tiles[b];
    return Math.abs(ta.x - tb.x) + Math.abs(ta.y - tb.y) === 1;
  }

  function randomTileAwayFrom(state: WoodsState, rng: Lcg,
    avoid: number[]): number {
    const pool = state.tiles.filter((t) => !avoid.includes(t.id)
      && t.id !== state.entryTileId);
    return rng.pick(pool.length > 0 ? pool : state.tiles).id;
  }

  /** Leave any time, from anywhere: the paths fold back to town. */
  export function leaveSummary(state: WoodsState): string {
    const discovered = state.tiles.filter((t) => t.discovered).length;
    return "You follow a path that wasn't there a moment ago, and the "
      + "trees politely rearrange themselves behind you. Town sounds "
      + "return. (" + discovered + " of " + state.tiles.length
      + " woods tiles found this visit; the woods will be different "
      + "next time.)";
  }

  // ----------------------------------------------------------------
  // Description + actions (typed commands and buttons share these)
  // ----------------------------------------------------------------

  export function describeTile(state: WoodsState,
    tile = currentTile(state)): string {
    const lines = [tile.name, tile.description];
    if (tile.forageItem != null && !tile.forageTaken) {
      lines.push("Foraging here: " + tile.forageItem.toLowerCase()
        + ", ripe for the taking. (forage)");
    }
    if (tile.lootItem != null && !tile.lootItemTaken) {
      lines.push("Half-buried in the leaf litter: a "
        + tile.lootItem.toLowerCase()
        + ", dropped by somebody in a hurry. (take "
        + tile.lootItem.toLowerCase() + ")");
    }
    const animal = Hunt.animalById(tile.animalId);
    if (animal != null) {
      lines.push("Here: " + animal.presence + ". (hunt "
        + animal.species + (animal.dangerous
          ? " -- dangerous; it will fight" : "") + ")");
    }
    if (tile.puzzle) {
      lines.push(state.puzzle.solved
        ? "The stone chest stands open and empty, its puzzle spent."
        : "The stone chest waits, puzzle and all. (examine stones)");
    }
    if (state.kobold.tileId === tile.id) {
      lines.push("An escaped kobold is here, clutching a stolen spoon "
        + "like a holy symbol!");
    }
    if (state.prowlerTileId === tile.id && state.prowlerName != null) {
      lines.push("A " + state.prowlerName.toLowerCase()
        + " prowls here, and it has seen you!");
    }
    lines.push("Paths lead " + exits(state, tile)
      .map((d) => d.label).join(", ")
      + ". ('leave woods' returns to town from anywhere.)");
    return lines.join("\n");
  }

  /** Button commands for the current tile (all also typeable). */
  export function actions(state: WoodsState): string[] {
    const tile = currentTile(state);
    const list: string[] = exits(state, tile).map((d) => d.label);
    if (tile.forageItem != null && !tile.forageTaken) {
      list.push("forage");
    }
    if (!tile.searched) {
      list.push("search");
    }
    if (tile.lootItem != null && !tile.lootItemTaken) {
      list.push("take " + tile.lootItem.toLowerCase());
    }
    const animal = Hunt.animalById(tile.animalId);
    if (animal != null) {
      list.push("hunt " + animal.species);
    }
    if (tile.puzzle && !state.puzzle.solved) {
      list.push("examine stones");
      list.push(...state.puzzle.choices);
    }
    list.push("leave woods");
    return list;
  }

  // ----------------------------------------------------------------
  // Forage / search / take
  // ----------------------------------------------------------------

  export interface GatherResult {
    ok: boolean;
    items: Item[];
    coins: Coins | null;
    message: string;
  }

  /** Take the visible forage. Herbalism Kit: sometimes a second helping. */
  export function forage(state: WoodsState, character: Character,
    bonusRoll?: number): GatherResult {
    const tile = currentTile(state);
    if (tile.forageItem == null || tile.forageTaken) {
      return { ok: false, items: [], coins: null,
        message: "Nothing here is ripe, edible, or obviously useful. "
          + "The woods provide, but not on this tile." };
    }
    tile.forageTaken = true;
    const items = [(Items.byName(tile.forageItem) as Item).copy()];
    let extra = "";
    if (Gear.has(character.inventory.items, "Herbalism Kit")) {
      const roll = bonusRoll ?? Rng.nextInt(100);
      if (roll < 40) {
        items.push((Items.byName(tile.forageItem) as Item).copy());
        extra = " Your Herbalism Kit earns its keep: a second helping, "
          + "picked clean.";
      }
    }
    character.inventory.items.push(...items);
    return { ok: true, items, coins: null,
      message: "You forage " + items.map((i) => i.name).join(" and ")
        + "." + extra
        + " (Cook at a hearth, eat fruit as-is, or sell to Rose.)" };
  }

  /**
   * Search the tile: finds lost coins, reads animal sign, and
   * hints at the kobold. One thorough search per tile per visit.
   */
  export function search(state: WoodsState,
    character: Character): GatherResult {
    const tile = currentTile(state);
    if (tile.searched) {
      return { ok: false, items: [], coins: null,
        message: "You've already turned this place over. "
          + "The leaves have settled back, unimpressed." };
    }
    tile.searched = true;
    const notes: string[] = [];
    let coins: Coins | null = null;
    if (tile.lootCoins != null && !tile.lootCoinsTaken) {
      tile.lootCoinsTaken = true;
      coins = tile.lootCoins;
      character.inventory.addCoins(coins);
      notes.push("Under the leaf litter: lost coins -- "
        + coins.describe() + ". Somebody's pocket had a hole, "
        + "or a very bad day.");
    }
    const animal = Hunt.animalById(tile.animalId);
    if (animal != null) {
      notes.push("Sign here: " + animal.sign + ".");
    }
    if (state.kobold.tileId >= 0
      && adjacent(state, state.kobold.tileId, tile.id)) {
      notes.push("Small clawed footprints, fresh, and a dropped button. "
        + "The escaped kobold passed this way.");
    }
    if (notes.length === 0) {
      notes.push("You search the ferns, the roots, the interesting "
        + "hollow log. Acorns. A very confident beetle. Nothing else.");
    }
    return { ok: true, items: [], coins, message: notes.join(" ") };
  }

  /** Take the visible dropped item (the weapon). */
  export function takeLoot(state: WoodsState,
    character: Character): GatherResult {
    const tile = currentTile(state);
    if (tile.lootItem == null || tile.lootItemTaken) {
      return { ok: false, items: [], coins: null,
        message: "Nothing here to take but leaves." };
    }
    tile.lootItemTaken = true;
    const item = (Items.byName(tile.lootItem) as Item).copy();
    character.inventory.items.push(item);
    return { ok: true, items: [item], coins: null,
      message: "You take the " + item.name
        + ". Dropped, not cursed -- probably. (equip "
        + item.name.toLowerCase() + ", or sell it to Rose.)" };
  }

  // ----------------------------------------------------------------
  // Hunting (delegates the check to Hunt; owns tile bookkeeping)
  // ----------------------------------------------------------------

  export function huntHere(state: WoodsState, character: Character,
    roll?: number): Hunt.HuntResult {
    const tile = currentTile(state);
    const animal = Hunt.animalById(tile.animalId);
    const result = Hunt.hunt(character, animal, roll);
    if (result.outcome === "harvest") {
      tile.animalId = null;
    } else if (result.outcome === "fled") {
      // Gone from here; half the time it slips to another tile
      // and can be found again this visit.
      tile.animalId = null;
      const rng = new Lcg(state.rngState);
      if (animal != null && rng.chance(50)) {
        const pool = state.tiles.filter((t) => t.animalId == null
          && t.id !== tile.id && t.id !== state.entryTileId);
        if (pool.length > 0) {
          rng.pick(pool).animalId = animal.id;
        }
      }
      state.rngState = rng.state;
    }
    // "combat": tile keeps the animal until onAnimalDefeated /
    // onAnimalEscaped, so fleeing combat doesn't delete it.
    return result;
  }

  /** Dangerous animal killed in Combat (loot/XP already granted there). */
  export function onAnimalDefeated(state: WoodsState): void {
    currentTile(state).animalId = null;
  }

  /** Player fled animal combat: it keeps the tile, wary now. */
  export function onAnimalEscaped(state: WoodsState): string {
    const animal = Hunt.animalById(currentTile(state).animalId);
    return animal == null ? ""
      : "The " + animal.species + " lets you go, for now. "
        + "It will be watching if you come back.";
  }

  // ----------------------------------------------------------------
  // Kobold / prowler combat hooks + kill-quest progress
  // ----------------------------------------------------------------

  /**
   * The enemy to fight for an encounter. Woods enemies are
   * floor-1 scaled roster enemies, so Combat, loot, XP, and
   * SLAY quest targets behave exactly as in the dungeon.
   */
  export function encounterEnemy(state: WoodsState,
    encounter: Encounter): Enemy | null {
    if (encounter === "kobold") {
      const enemy = EnemyFactory.scaled(Enemies.KOBOLD, 1, false,
        Rng.random());
      enemy.name = "Escaped Kobold";
      enemy.baseName = "Kobold"; // quest target stays "Kobold"
      return enemy;
    }
    if (encounter === "prowler" && state.prowlerName != null) {
      const base = state.prowlerName === "Gnoll"
        ? Enemies.GNOLL : Enemies.GOBLIN;
      return EnemyFactory.scaled(base, 1, false, Rng.random());
    }
    return null;
  }

  /**
   * Kill-quest hook: the name to feed Quests.event(town,
   * character, "SLAY", target, 1) after a victory -- kobold,
   * gnoll, goblin, or a dangerous animal's name (future hunt
   * quests). Null for anything that shouldn't count.
   */
  export function slayQuestTarget(enemy: Enemy): string | null {
    const base = enemy.baseName !== "" ? enemy.baseName : enemy.name;
    return base === "" ? null : base;
  }

  /**
   * Kobold killed: another escaped kobold slips into the woods
   * on a different tile after some steps (tick drives it), so
   * the visit can keep feeding kobold kill-quests.
   */
  export function onKoboldDefeated(state: WoodsState): string {
    const rng = new Lcg(state.rngState);
    state.kobold.escapes++;
    state.kobold.lastTileId = state.kobold.tileId;
    state.kobold.tileId = -1;
    state.kobold.respawnInSteps = 8 + rng.nextInt(7); // 8..14 steps
    state.rngState = rng.state;
    return "The escaped kobold is dealt with. Somewhere, a cage door "
      + "rattles -- the woods have a way of restocking kobolds. "
      + "Give it a little time and another will slip in.";
  }

  /** Player fled kobold combat: it escapes to a different tile now. */
  export function onKoboldEscaped(state: WoodsState): string {
    const rng = new Lcg(state.rngState);
    state.kobold.escapes++;
    state.kobold.lastTileId = state.kobold.tileId;
    state.kobold.tileId = randomTileAwayFrom(state, rng,
      [state.playerTileId, state.kobold.lastTileId]);
    state.kobold.lastTileId = state.kobold.tileId;
    state.rngState = rng.state;
    return "The kobold vanishes into the green, cackling. It has "
      + "relocated -- the woods will keep its secret a while.";
  }

  export function onProwlerDefeated(state: WoodsState): void {
    state.prowlerTileId = -1;
    state.prowlerName = null;
  }

  export function onProwlerEscaped(state: WoodsState): string {
    const rng = new Lcg(state.rngState);
    if (state.prowlerTileId >= 0) {
      state.prowlerTileId = randomTileAwayFrom(state, rng,
        [state.playerTileId, state.prowlerTileId]);
    }
    state.rngState = rng.state;
    return "It breaks off into the trees. The woods feel watched.";
  }

  // ----------------------------------------------------------------
  // Puzzle chest
  // ----------------------------------------------------------------

  export interface PuzzleResult {
    solved: boolean;
    /** True only on the solving attempt (reward granted then). */
    justSolved: boolean;
    message: string;
    items: Item[];
    coins: Coins | null;
  }

  export function examinePuzzle(state: WoodsState): string {
    const puzzle = state.puzzle;
    if (puzzle.solved) {
      return "The stone chest stands open and empty. The stones "
        + "have gone back to pretending to be scenery.";
    }
    return puzzle.prompt + "\n(" + puzzle.hint + " Answer by typing, "
      + "or use the buttons: " + puzzle.choices.join(" / ") + ".)";
  }

  function normalizeAnswer(text: string): string {
    return text.trim().toLowerCase()
      .replace(/^(answer|say|pull|turn|face|the)\s+/g, "")
      .replace(/\s+(lever|statue)$/, "")
      .replace(/[^a-z ]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Attempt the puzzle with a typed answer or a button label
   * (choices are valid inputs verbatim). Riddle/statue solve in
   * one correct answer; levers need the sequence, wrong pulls
   * reset progress. No punishment beyond attempts -- the woods
   * are the gentle place. Reward is granted on solving.
   */
  export function attemptPuzzle(state: WoodsState,
    character: Character, input: string): PuzzleResult {
    const puzzle = state.puzzle;
    const none = { items: [] as Item[], coins: null };
    if (currentTile(state).id !== puzzle.tileId) {
      return { solved: puzzle.solved, justSolved: false, ...none,
        message: "There's no puzzle here -- the standing stones are "
          + "elsewhere in the woods." };
    }
    if (puzzle.solved) {
      return { solved: true, justSolved: false, ...none,
        message: "The chest is already open. The stones approve of "
          + "your thoroughness." };
    }
    puzzle.attempts++;
    const answer = normalizeAnswer(input);

    if (puzzle.kind === "lever") {
      const sigil = LEVER_SIGILS.find((s) => answer.includes(s));
      if (sigil == null) {
        return { solved: false, justSolved: false, ...none,
          message: "Pull which lever? (" + puzzle.choices.join(" / ")
            + ")" };
      }
      const expected = puzzle.solution[puzzle.progress.length];
      if (sigil !== expected) {
        puzzle.progress = [];
        return { solved: false, justSolved: false, ...none,
          message: "The " + sigil + " lever grinds down -- and all "
            + "three spring back up with a stone sigh. Wrong order. "
            + "The inscription waits, patient as geology." };
      }
      puzzle.progress.push(sigil);
      if (puzzle.progress.length < puzzle.solution.length) {
        return { solved: false, justSolved: false, ...none,
          message: "The " + sigil + " lever sinks and stays. "
            + "Something deep in the chest clicks. ("
            + puzzle.progress.length + "/" + puzzle.solution.length
            + ")" };
      }
      return solvePuzzle(state, character,
        "The last lever sinks. The chest lid grinds open on its own.");
    }

    const accepted = puzzle.solution.some((solution) =>
      answer === normalizeAnswer(solution)
      || answer.endsWith(normalizeAnswer(solution)));
    if (!accepted) {
      return { solved: false, justSolved: false, ...none,
        message: puzzle.kind === "riddle"
          ? "The stones are silent. That isn't it. (" + puzzle.hint + ")"
          : "The statue turns with a grinding creak... and stops. "
            + "Nothing opens. (" + puzzle.hint + ")" };
    }
    return solvePuzzle(state, character, puzzle.kind === "riddle"
      ? "A seam of light runs around the chest lid, and it opens "
        + "like it was only ever waiting to be asked properly."
      : "The statue's cupped hands part, and the chest lid sighs open.");
  }

  function solvePuzzle(state: WoodsState, character: Character,
    opening: string): PuzzleResult {
    const puzzle = state.puzzle;
    puzzle.solved = true;
    const item = (Items.byName(puzzle.rewardItem) as Item).copy();
    if (item.name === "Spice Kit") {
      item.charges = Gear.fullCharges("Spice Kit");
    }
    character.inventory.items.push(item);
    character.inventory.addCoins(puzzle.rewardCoins);
    return { solved: true, justSolved: true, items: [item],
      coins: puzzle.rewardCoins,
      message: opening + " Inside: " + puzzle.rewardCoins.describe()
        + " and a " + item.name + ". Modest, by dungeon standards -- "
        + "the woods pay in lunches and lunches' worth of coin." };
  }

  // ----------------------------------------------------------------
  // Map data (discovered tiles only, like town/dungeon maps)
  // ----------------------------------------------------------------

  export interface WoodsMapCell {
    x: number;
    y: number;
    label?: string;
    icon: string;
    current: boolean;
    kind: string;
    exits: string[];
  }

  export interface WoodsMapState {
    kind: "woods";
    title: string;
    cells: WoodsMapCell[];
  }

  const TILE_ICONS: Record<TileKind, string> = {
    "edge": "E", "clearing": ".", "grove": "T", "thicket": "#",
    "stream": "~", "pond": "o", "meadow": "*", "ruin": "R",
    "hollow": "H", "mushroom-ring": "m", "standing-stones": "S",
    "old-camp": "c",
  };

  /**
   * Discovered-only map, same cell shape as MapView's town/
   * dungeon maps. kind is "woods": the coordinator extends the
   * GameIO MapState union (or maps it to "dungeon") -- see
   * INTEGRATION-B.md. Undiscovered tiles never appear.
   */
  export function mapState(state: WoodsState,
    title = "The Woods"): WoodsMapState {
    const cells: WoodsMapCell[] = [];
    for (const tile of state.tiles) {
      const current = tile.id === state.playerTileId;
      if (!current && !tile.discovered) {
        continue;
      }
      cells.push({
        x: tile.x, y: tile.y,
        label: tile.name,
        icon: TILE_ICONS[tile.kind],
        current,
        kind: tile.kind,
        exits: exits(state, tile).map((d) => d.label),
      });
    }
    return { kind: "woods", title, cells };
  }

  /** ASCII map for terminals/tests: ? = undiscovered. */
  export function asciiMap(state: WoodsState): string {
    const rows: string[] = [];
    for (let y = 0; y < state.height; y++) {
      let row = "";
      for (let x = 0; x < state.width; x++) {
        const tile = state.tiles[y * state.width + x];
        row += tile.id === state.playerTileId ? "@"
          : tile.discovered ? TILE_ICONS[tile.kind] : "?";
      }
      rows.push(row);
    }
    return rows.join("\n");
  }

  // ----------------------------------------------------------------
  // Serialization (versioned; woods normally live one visit only)
  // ----------------------------------------------------------------

  function coinsToArray(coins: Coins | null): number[] | null {
    if (coins == null) {
      return null;
    }
    return [coins.get(Coins.CP), coins.get(Coins.SP), coins.get(Coins.EP),
      coins.get(Coins.GP), coins.get(Coins.PP)];
  }

  function coinsFromArray(raw: unknown): Coins | null {
    if (!Array.isArray(raw) || raw.length !== 5) {
      return null;
    }
    const n = raw.map((v) => typeof v === "number" && Number.isFinite(v)
      ? Math.max(0, Math.trunc(v)) : 0);
    return new Coins(n[0], n[1], n[2], n[3], n[4]);
  }

  /**
   * Plain JSON-safe snapshot. Not required for play (a visit is
   * one sitting; quitting mid-woods should return the character
   * to the woods edge), but provided so a run-save can carry a
   * visit if the coordinator wants one. deserialize validates
   * shape and returns null on garbage -- regenerate instead.
   */
  export function serialize(state: WoodsState): unknown {
    return {
      version: 1,
      seed: state.seed, width: state.width, height: state.height,
      player_tile: state.playerTileId, entry_tile: state.entryTileId,
      steps: state.steps, rng_state: state.rngState,
      tiles: state.tiles.map((t) => ({
        kind: t.kind, name: t.name, description: t.description,
        discovered: t.discovered, searched: t.searched,
        forage_item: t.forageItem, forage_taken: t.forageTaken,
        loot_coins: coinsToArray(t.lootCoins),
        loot_coins_taken: t.lootCoinsTaken,
        loot_item: t.lootItem, loot_item_taken: t.lootItemTaken,
        animal_id: t.animalId, puzzle: t.puzzle,
      })),
      puzzle: {
        kind: state.puzzle.kind, tile_id: state.puzzle.tileId,
        prompt: state.puzzle.prompt, hint: state.puzzle.hint,
        choices: state.puzzle.choices, solution: state.puzzle.solution,
        progress: state.puzzle.progress, attempts: state.puzzle.attempts,
        solved: state.puzzle.solved,
        reward_coins: coinsToArray(state.puzzle.rewardCoins),
        reward_item: state.puzzle.rewardItem,
      },
      kobold: { tile_id: state.kobold.tileId,
        respawn_in_steps: state.kobold.respawnInSteps,
        escapes: state.kobold.escapes,
        last_tile_id: state.kobold.lastTileId },
      prowler_tile: state.prowlerTileId,
      prowler_name: state.prowlerName,
    };
  }

  export function deserialize(raw: unknown): WoodsState | null {
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
      return null;
    }
    const data = raw as Record<string, unknown>;
    const width = data["width"];
    const height = data["height"];
    const rawTiles = data["tiles"];
    if (typeof width !== "number" || typeof height !== "number"
      || !Array.isArray(rawTiles) || rawTiles.length !== width * height) {
      return null;
    }
    const str = (v: unknown, fallback: string): string =>
      typeof v === "string" ? v : fallback;
    const strOrNull = (v: unknown): string | null =>
      typeof v === "string" ? v : null;
    const bool = (v: unknown): boolean => v === true;
    const int = (v: unknown, fallback: number): number =>
      typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : fallback;

    const tiles: Tile[] = rawTiles.map((rawTile, id) => {
      const t = (rawTile ?? {}) as Record<string, unknown>;
      const kind = str(t["kind"], "clearing") as TileKind;
      return {
        id, x: id % width, y: Math.floor(id / width),
        kind: TILE_NAMES[kind] != null ? kind : "clearing",
        name: str(t["name"], "Woods"),
        description: str(t["description"], ""),
        discovered: bool(t["discovered"]), searched: bool(t["searched"]),
        forageItem: strOrNull(t["forage_item"]),
        forageTaken: bool(t["forage_taken"]),
        lootCoins: coinsFromArray(t["loot_coins"]),
        lootCoinsTaken: bool(t["loot_coins_taken"]),
        lootItem: strOrNull(t["loot_item"]),
        lootItemTaken: bool(t["loot_item_taken"]),
        animalId: Hunt.animalById(strOrNull(t["animal_id"]))?.id ?? null,
        puzzle: bool(t["puzzle"]),
      };
    });

    const rawPuzzle = (data["puzzle"] ?? {}) as Record<string, unknown>;
    const puzzleTileId = int(rawPuzzle["tile_id"], -1);
    if (puzzleTileId < 0 || puzzleTileId >= tiles.length) {
      return null;
    }
    const strArray = (v: unknown): string[] => Array.isArray(v)
      ? v.filter((s): s is string => typeof s === "string") : [];
    const puzzleKind = str(rawPuzzle["kind"], "riddle");
    const puzzle: Puzzle = {
      kind: puzzleKind === "lever" || puzzleKind === "statue"
        ? puzzleKind : "riddle",
      tileId: puzzleTileId,
      prompt: str(rawPuzzle["prompt"], ""),
      hint: str(rawPuzzle["hint"], ""),
      choices: strArray(rawPuzzle["choices"]),
      solution: strArray(rawPuzzle["solution"]),
      progress: strArray(rawPuzzle["progress"]),
      attempts: int(rawPuzzle["attempts"], 0),
      solved: bool(rawPuzzle["solved"]),
      rewardCoins: coinsFromArray(rawPuzzle["reward_coins"]) ?? new Coins(),
      rewardItem: Items.byName(str(rawPuzzle["reward_item"], "Honeycomb"))
        != null ? str(rawPuzzle["reward_item"], "Honeycomb") : "Honeycomb",
    };

    const rawKobold = (data["kobold"] ?? {}) as Record<string, unknown>;
    const playerTileId = int(data["player_tile"], 0);
    return {
      version: 1,
      seed: int(data["seed"], 0), width, height, tiles,
      playerTileId: Math.max(0, Math.min(tiles.length - 1, playerTileId)),
      entryTileId: Math.max(0,
        Math.min(tiles.length - 1, int(data["entry_tile"], 0))),
      steps: Math.max(0, int(data["steps"], 0)),
      puzzle,
      kobold: {
        tileId: int(rawKobold["tile_id"], -1),
        respawnInSteps: typeof rawKobold["respawn_in_steps"] === "number"
          ? Math.max(0, Math.trunc(rawKobold["respawn_in_steps"])) : null,
        escapes: Math.max(0, int(rawKobold["escapes"], 0)),
        lastTileId: int(rawKobold["last_tile_id"], -1),
      },
      prowlerTileId: int(data["prowler_tile"], -1),
      prowlerName: strOrNull(data["prowler_name"]),
      rngState: int(data["rng_state"], 0x2545f491),
    };
  }
}
