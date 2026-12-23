/**
 * Town animals (0.5.0): Major the alley cat is ANCHORED in the
 * alley, always -- present, pettable, and feedable there, and
 * never a wandering duplicate. He is not in the rotating guest
 * pool at all; his favorites list is flavor, not an itinerary.
 * One or two guest animals (cats/dogs) wander the rest of town,
 * avoiding the alley (Major's kingdom), rotating as owners
 * reclaim escapees and new ones slip their leads.
 *
 * Feeding (rations/food from your pack) is flavor + affection,
 * with Mousey -- who feeds Major herself -- approving in capped,
 * anti-farm amounts; see Town.feedAnimal for the exact rules.
 *
 * State lives in the town save (v7+, extended in v8): who is
 * out, where, how fond each character has made them, and the
 * rotation serial. Rotation triggers: a completed run, a
 * genuinely new character, or enough town steps passing.
 * Picks are seeded from town name + serial, so a town's animal
 * history is deterministic and reload-stable.
 */
export interface AnimalDef {
  id: string;
  name: string;
  species: "cat" | "dog";
  /** Coat / look, for presence lines. */
  look: string;
  personality: string;
  owner: string;
  /** Favorite spots (tile ids, roofs included for cats). */
  favorites: string[];
  /** Presence line fragment: "is asleep on the crates". */
  doing: string[];
  /** Pet responses by affection tier (0 new, 1 fond, 2 devoted). */
  petLines: [string, string, string];
  /** Feed responses: [first/ordinary, devoted]. {food} is filled in. */
  feedLines: [string, string];
}

export const ANIMALS: AnimalDef[] = [
  {
    id: "major", name: "Major", species: "cat",
    look: "a scar-eared grey tabby",
    personality: "professional, unimpressed, secretly devoted to whoever feeds him",
    owner: "nobody, officially; four feeders, unofficially",
    favorites: ["alley"], // anchored: flavor only, he never leaves
    doing: [
      "is asleep on the crates like he pays rent there",
      "watches the street with professional interest",
      "is washing one paw with great ceremony",
      "sits in the exact center of the path, daring you to go around",
    ],
    petLines: [
      "Major permits exactly three strokes, then moves one inch away. A negotiation.",
      "Major leans into your hand despite himself, then pretends he didn't.",
      "Major headbutts your shin and purrs like a small engine. The town's toughest critic, won.",
    ],
    feedLines: [
      "Major inspects the {food} like a health inspector, then eats it in the exact center of the alley, where everyone can see whose alley it is.",
      "Major eats, then headbutts your shin twice -- feeder's honors. Mousey would approve; Mousey always approves of feeding Major.",
    ],
  },
  {
    id: "stella", name: "Stella", species: "dog",
    look: "a black dog with a pumpkin-orange collar",
    personality: "joyful, food-motivated, convinced every person is a friend she hasn't greeted yet",
    owner: "the miller's family, who love her and cannot keep a gate latched",
    favorites: ["square", "north-street", "flower-garden", "market", "well", "house-plot"],
    doing: [
      "is greeting the fountain like an old friend",
      "trots in a happy circle, tail at full wag",
      "has found a stick of enormous importance",
      "sits very politely, hoping politeness is edible",
    ],
    petLines: [
      "Stella wags so hard her whole back end joins in.",
      "Stella flops onto her side, presenting the belly. Trust, total and immediate.",
      "Stella leans her whole weight against your leg and sighs like she's home.",
    ],
    feedLines: [
      "Stella inhales the {food} and looks up, hopeful that the trick works twice.",
      "Stella eats the {food}, then leans her whole weight against your leg. You are family now. It is official.",
    ],
  },
  {
    id: "winnie", name: "Winnie", species: "cat",
    look: "a round grey cat",
    personality: "serene, sun-powered, moves only for food or better sun",
    owner: "Erika, who claims Winnie is an inn cat and also not hers",
    favorites: ["inn-roof", "inn", "flower-garden", "square", "mayor-hall"],
    doing: [
      "is asleep in the warmest spot available, correctly chosen",
      "blinks slowly at the world, approving of most of it",
      "is loafed with her paws tucked, a grey loaf of contentment",
    ],
    petLines: [
      "Winnie opens one eye, decides you're acceptable, and closes it.",
      "Winnie purrs without waking, a small grey motor in the sun.",
      "Winnie rolls, just slightly, so your hand finds the good spot. High honor.",
    ],
    feedLines: [
      "Winnie wakes for the {food}, eats without fully committing to consciousness, and purrs.",
      "Winnie eats the {food} and rolls, just slightly, into your hand. The sun, the food, you: a perfect arrangement.",
    ],
  },
  {
    id: "lugnut", name: "Lugnut", species: "cat",
    look: "a grey cat with workshop dust on his paws",
    personality: "a former shop cat, mechanical-minded, supervises all repairs",
    owner: "Ben the Blacksmith, who begged someone to take him and then kept him",
    favorites: ["blacksmith", "blacksmith-roof", "south-street", "shop", "shop-back-alley", "gate", "bank-roof"],
    doing: [
      "is supervising the forge from its warmest spot, whiskers singed with authority",
      "is inspecting a cart wheel like it owes him an explanation",
      "sits by the road, watching traffic with a mechanic's eye",
      "has claimed a warm patch of cobble and all of its heat",
    ],
    petLines: [
      "Lugnut sniffs your hand for grease, finds none, allows it anyway.",
      "Lugnut chirps -- an actual chirp -- and bumps your knuckles.",
      "Lugnut climbs half into your lap, all elbows and purr. Supervision complete.",
    ],
    feedLines: [
      "Lugnut sniffs the {food} for grease, finds the acceptable amount, and eats like a supervisor on break.",
      "Lugnut eats the {food} and chirps at you. In workshop language, that is a promotion.",
    ],
  },
  {
    id: "simba", name: "Simba", species: "cat",
    look: "an orange chaos gremlin of a cat",
    personality: "fearless, vertical, currently planning something",
    owner: "a family by the well, whose curtains have given up",
    favorites: ["well", "market-roof", "shop-roof", "woods-edge", "square"],
    doing: [
      "is at the top of something he should not be at the top of",
      "is stalking a leaf with lethal seriousness",
      "zooms past at ankle height for reasons known only to him",
    ],
    petLines: [
      "Simba allows two pets, then attacks your sleeve in play. Fair trade.",
      "Simba headbutts you, then immediately chases his own tail. Balance.",
      "Simba flops dramatically at your feet, purring, chaos paused. Briefly.",
    ],
    feedLines: [
      "Simba attacks the {food} from above, because of course he does, and wins.",
      "Simba eats the {food} at maximum speed, then zooms in a circle to celebrate you specifically.",
    ],
  },
  {
    id: "kovu", name: "Kovu", species: "cat",
    look: "the other orange chaos gremlin",
    personality: "Simba's accomplice; quieter, therefore more dangerous",
    owner: "the same family by the well, whose cats escape in shifts",
    favorites: ["market", "market-roof", "graveyard", "church", "spell-shop-back-alley"],
    doing: [
      "watches from a shadow with only his tail tip moving",
      "is sitting in a crate that is clearly too small, perfectly",
      "has arranged himself where the light makes him look innocent",
    ],
    petLines: [
      "Kovu tolerates the pet, eyes on something behind you. Probably nothing.",
      "Kovu purrs in a low gear and kneads the air.",
      "Kovu climbs your shoulder like a parrot and settles. You live here now.",
    ],
    feedLines: [
      "Kovu eats the {food} in a shadow, politely, watching you the whole time. Trust, Kovu-style.",
      "Kovu eats, then climbs your shoulder to supervise the rest of your day. Feeder privileges.",
    ],
  },
  {
    id: "biscuit-dog", name: "Biscuit", species: "dog",
    look: "a flour-dusted bakery dog",
    personality: "gentle, crumb-aware, apologetic about everything except crumbs",
    owner: "the baker, whose door Biscuit has learned to open",
    favorites: ["market", "square", "south-street", "flower-garden"],
    doing: [
      "is following a crumb trail of his own optimism",
      "sits outside the stalls, being good at maximum volume",
      "has flour on his nose and no regrets anywhere",
    ],
    petLines: [
      "Biscuit's tail thumps the ground in a slow, happy rhythm.",
      "Biscuit sighs and rests his chin on your boot.",
      "Biscuit brings you nothing, proudly, and waits to be thanked. You thank him.",
    ],
    feedLines: [
      "Biscuit takes the {food} gently, apologetically, and with total crumb awareness.",
      "Biscuit eats the {food}, sighs, and rests his chin on your boot. Bakery rules: feeders are good people.",
    ],
  },
  {
    id: "captain", name: "Captain", species: "dog",
    look: "a one-eared harbor dog far from any harbor",
    personality: "dignified, weather-wise, barks at storms before they arrive",
    owner: "a retired sailor by the gate",
    favorites: ["gate", "south-street", "woods-edge", "square", "house-plot"],
    doing: [
      "stands facing the wind, reading weather nobody else can see",
      "is asleep with one ear up, on duty even dreaming",
      "patrols his corner in a slow, official circuit",
    ],
    petLines: [
      "Captain accepts the pet like a salute returned.",
      "Captain's tail wags once, twice -- a storm of affection, by his standards.",
      "Captain leans against you and watches the road. You are crew now.",
    ],
    feedLines: [
      "Captain accepts the {food} like a ration issued on a well-run ship: promptly, and with dignity.",
      "Captain eats the {food}, then stands watch beside you a while. Crew eats together.",
    ],
  },
];

export function animalById(id: string): AnimalDef | null {
  return ANIMALS.find((animal) => animal.id === id) ?? null;
}

/** Affection tier for pet lines: 0 new, 1 fond (2+), 2 devoted (5+). */
export function affectionTier(affection: number): 0 | 1 | 2 {
  return affection >= 5 ? 2 : affection >= 2 ? 1 : 0;
}

export function affectionLabel(affection: number): string {
  return affection >= 5 ? "devoted to you"
    : affection >= 2 ? "fond of you"
    : affection >= 1 ? "warming to you" : "new to you";
}

/** The anchored alley cat. Never in the guest pool, never wanders. */
export const MAJOR: AnimalDef = ANIMALS[0];

/** Guest pool: everyone except Major. */
export const GUEST_ANIMALS: AnimalDef[] =
  ANIMALS.filter((animal) => animal.id !== "major");

/** Tiles guests never wander into: Major's alley, interiors, roofs for dogs handled by favorites. */
export const GUEST_FORBIDDEN_TILES = new Set([
  "alley", "inn-room", "home-interior",
]);

/**
 * Consistent examine text for an animal, wherever Game shows it
 * (examine <name>, context rows, sheet-style popups).
 */
export function examineAnimalText(def: AnimalDef, affection: number): string {
  const where = def.id === "major"
    ? "Major lives in the alley. He is always in the alley. "
      + "The alley is, legally speaking, his."
    : "Usually found around "
      + def.favorites.map((spot) => spot.replaceAll("-", " ")).join(", ")
      + " -- never the alley; that is Major's.";
  return def.name + " the " + def.species + ", " + def.look + ". "
    + "Personality: " + def.personality + ". Owner: " + def.owner + ". "
    + where + " Opinion of you: " + affectionLabel(affection)
    + ". ('pet " + def.name.toLowerCase() + "' or 'feed "
    + def.name.toLowerCase() + "' with rations/food from your pack.)";
}
