import { Rng } from "../../util/Rng.js";
import type { Character } from "../character/Character.js";
import { Gear } from "../items/Gear.js";
import type { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";

/**
 * Cooking (0.5.0 part B): known recipes only, cooked at a hearth
 * (Erika's inn kitchen or the rented inn room -- the coordinator
 * decides which tiles count and passes `atHearth`), eaten for
 * healing plus a small timed buff.
 *
 * Recipes are learned, never guessed: a new character knows only
 * Campfire Roast. The rest are learned by conversation (Erika
 * teaches her special sauce), bought by name, or found on a
 * Weathered Recipe Card (woods puzzle chest, Rose's shelves).
 * `learnRecipe` is the one door; every source funnels through it.
 *
 * Buffs: there is no temp-HP/attack-bonus system in Combat yet,
 * so the buff is documented state on CookingState -- temp HP pool,
 * +attack, +AC, lasting a number of steps (moves/combat rounds,
 * coordinator ticks). INTEGRATION-B.md gives the exact Combat
 * hooks: add attackBonus() to the player's attack roll,
 * acBonus() into recalculateAC or the enemy hit check, and run
 * incoming damage through absorbDamage() first. Until those hooks
 * land, eating a dish still heals (Gear.isFood covers dishes in
 * every existing eat path); the buff simply waits in state.
 *
 * Persistence: CookingState is plain versioned data. Proposed
 * home is a per-character field (`known_recipes` + `dish_buff`
 * in the .char save, defaulted on load) -- see INTEGRATION-B.md.
 * serialize()/deserialize() here are the save shape; unknown
 * recipe ids and out-of-range numbers are dropped/clamped, and
 * a missing/garbage blob deserializes to a fresh state, so old
 * saves load exactly as before.
 */
export namespace Cooking {
  /** Where cooking is allowed; coordinator maps tiles to this. */
  export type Hearth = "inn" | "home" | null;

  /** One ingredient slot: a named item, any meat, or a spice charge. */
  export interface Ingredient {
    /** Display label, e.g. "Bell Pepper", "any meat", "spice (1 charge)". */
    label: string;
    /** Exact item name, when the slot wants a specific thing. */
    name?: string;
    /** Any raw meat fills this slot (Gear kind "meat"). */
    meat?: boolean;
    /** One charge of a Spice Kit. */
    spice?: boolean;
    count: number;
  }

  export interface BuffSpec {
    tempHp: number;
    attackBonus: number;
    acBonus: number;
    /** Mana restored immediately on eating (not timed). */
    manaRestore: number;
    /** Steps (moves / combat rounds) the timed part lasts. */
    steps: number;
  }

  export interface Recipe {
    id: string;
    /** Dish item name (must exist in Items.ITEMS + Gear dish def). */
    dish: string;
    /** One-line flavor for menus/journal. */
    blurb: string;
    ingredients: Ingredient[];
    buff: BuffSpec;
    /** Who teaches it in conversation, if anyone (coordinator wires). */
    teacher: string | null;
    /** Price to buy the recipe by name, copper; 0 = not for sale. */
    priceCopper: number;
  }

  const meat = (count = 1): Ingredient =>
    ({ label: "any meat", meat: true, count });
  const spice = (): Ingredient =>
    ({ label: "spice (1 Spice Kit charge)", spice: true, count: 1 });
  const ing = (name: string, count = 1): Ingredient =>
    ({ label: name, name, count });
  const buff = (tempHp: number, attackBonus: number, acBonus: number,
    manaRestore = 0, steps = 30): BuffSpec =>
    ({ tempHp, attackBonus, acBonus, manaRestore, steps });

  /**
   * The recipe book. Heal dice live in Gear (dish defs); buffs
   * here. Special Sauce is Erika's: meat + bell pepper + onion +
   * tomato + a pinch of spice, cooked by vibes and experience --
   * the amounts below are the game's, not hers.
   */
  export const RECIPES: Recipe[] = [
    { id: "special-sauce", dish: "Special Sauce",
      blurb: "Meat, pepper, onion, and tomato cooked down dark and "
        + "sweet with spice. Goes with almost anything.",
      ingredients: [meat(), ing("Bell Pepper"), ing("Onion"),
        ing("Tomato"), spice()],
      buff: buff(5, 1, 0), teacher: "Erika", priceCopper: 0 },
    { id: "campfire-roast", dish: "Campfire Roast",
      blurb: "Meat, spice, fire, patience. The first recipe anyone learns.",
      ingredients: [meat(), spice()],
      buff: buff(2, 0, 0), teacher: null, priceCopper: 0 },
    { id: "hunters-stew", dish: "Hunter's Stew",
      blurb: "Whatever the woods gave up, simmered with onion and mushrooms.",
      ingredients: [meat(), ing("Onion"), ing("Wild Mushrooms")],
      buff: buff(3, 0, 0), teacher: "Rose", priceCopper: 150 },
    { id: "roast-venison", dish: "Roast Venison",
      blurb: "Deer, herbs, and spice, roasted until the edges crisp.",
      ingredients: [ing("Venison"), ing("Wild Herbs"), spice()],
      buff: buff(4, 0, 0), teacher: null, priceCopper: 250 },
    { id: "pepper-skillet", dish: "Pepper Skillet",
      blurb: "Pepper, onion, and tomato blistered in the pan, cheese melted over.",
      ingredients: [ing("Bell Pepper"), ing("Onion"), ing("Tomato"),
        ing("Cheese Wedge")],
      buff: buff(0, 1, 0), teacher: "Erika", priceCopper: 150 },
    { id: "berry-honey-cake", dish: "Berry Honey Cake",
      blurb: "Berries and honeycomb baked into a small, dense, golden cake.",
      ingredients: [ing("Wild Berries"), ing("Honeycomb"),
        ing("Sack of Flour")],
      buff: buff(0, 0, 0, 4), teacher: "Mousey", priceCopper: 200 },
    { id: "mushroom-omelette", dish: "Mushroom Omelette",
      blurb: "Duck egg, mushrooms, and cheese, folded soft.",
      ingredients: [ing("Duck Egg"), ing("Wild Mushrooms"),
        ing("Cheese Wedge")],
      buff: buff(0, 0, 1), teacher: null, priceCopper: 150 },
    { id: "herb-glazed-duck", dish: "Herb-Glazed Duck",
      blurb: "Duck lacquered with honey and wild herbs.",
      ingredients: [ing("Duck Meat"), ing("Honeycomb"), ing("Wild Herbs")],
      buff: buff(0, 1, 0), teacher: null, priceCopper: 250 },
    { id: "tomato-herb-soup", dish: "Tomato Herb Soup",
      blurb: "Tomato and onion simmered down with herbs. Simple, warm, kind.",
      ingredients: [ing("Tomato"), ing("Onion"), ing("Wild Herbs")],
      buff: buff(2, 0, 0), teacher: "Erika", priceCopper: 100 },
  ];

  /** Known from character creation; everything else is learned. */
  export const STARTING_RECIPES: string[] = ["campfire-roast"];

  export function recipeById(id: string | null | undefined): Recipe | null {
    if (id == null) {
      return null;
    }
    return RECIPES.find((r) => r.id === id.toLowerCase()) ?? null;
  }

  export function recipeForDish(itemName: string): Recipe | null {
    return RECIPES.find((r) => r.dish === itemName) ?? null;
  }

  /**
   * Typed lookup ("special sauce", "sauce", "stew", "omelette"):
   * exact dish/id first, then unique token match. Ambiguous or
   * unknown returns null (caller lists known recipes instead).
   */
  export function matchRecipe(text: string | null | undefined): Recipe | null {
    if (text == null || text.trim() === "") {
      return null;
    }
    const wanted = text.trim().toLowerCase().replace(/^cook\s+/, "");
    for (const recipe of RECIPES) {
      if (recipe.dish.toLowerCase() === wanted || recipe.id === wanted
        || recipe.id.replace(/-/g, " ") === wanted) {
        return recipe;
      }
    }
    const matches = RECIPES.filter((recipe) =>
      recipe.dish.toLowerCase().includes(wanted)
      || recipe.id.replace(/-/g, " ").includes(wanted));
    return matches.length === 1 ? matches[0] : null;
  }

  /** Timed dish buff currently on the character, if any. */
  export interface DishBuff {
    recipeId: string;
    dish: string;
    tempHp: number;
    attackBonus: number;
    acBonus: number;
    stepsLeft: number;
  }

  /** Per-character cooking state (proposed .char fields; see header). */
  export interface CookingState {
    version: 1;
    knownRecipes: string[];
    buff: DishBuff | null;
  }

  export function freshState(): CookingState {
    return { version: 1, knownRecipes: [...STARTING_RECIPES], buff: null };
  }

  /** Save shape: plain JSON-safe data, versioned. */
  export function serialize(state: CookingState): unknown {
    return {
      version: 1,
      known_recipes: [...state.knownRecipes],
      dish_buff: state.buff == null ? null : { ...state.buff },
    };
  }

  /**
   * Load shape: accepts serialize() output, a bare known-recipes
   * array, or nothing/garbage (old saves) -> fresh state. Unknown
   * recipe ids are dropped; numbers are clamped to sane ranges.
   */
  export function deserialize(raw: unknown): CookingState {
    const state = freshState();
    if (raw == null) {
      return state;
    }
    const known: unknown = Array.isArray(raw)
      ? raw
      : (raw as Record<string, unknown>)["known_recipes"]
        ?? (raw as Record<string, unknown>)["knownRecipes"];
    if (Array.isArray(known)) {
      const ids = known.filter((id): id is string =>
        typeof id === "string" && recipeById(id) != null)
        .map((id) => id.toLowerCase());
      // A present-but-empty list still means the starting recipe:
      // nobody un-learns how to roast meat over a fire.
      state.knownRecipes = [...new Set([...STARTING_RECIPES, ...ids])];
    }
    if (!Array.isArray(raw) && typeof raw === "object") {
      const rawBuff = (raw as Record<string, unknown>)["dish_buff"]
        ?? (raw as Record<string, unknown>)["buff"];
      if (rawBuff != null && typeof rawBuff === "object") {
        const b = rawBuff as Record<string, unknown>;
        const recipe = recipeById(
          typeof b["recipeId"] === "string" ? b["recipeId"] : null);
        const stepsLeft = clampInt(b["stepsLeft"], 0, 999);
        if (recipe != null && stepsLeft > 0) {
          state.buff = {
            recipeId: recipe.id,
            dish: recipe.dish,
            tempHp: clampInt(b["tempHp"], 0, 50),
            attackBonus: clampInt(b["attackBonus"], 0, 5),
            acBonus: clampInt(b["acBonus"], 0, 5),
            stepsLeft,
          };
        }
      }
    }
    return state;
  }

  function clampInt(value: unknown, min: number, max: number): number {
    const n = typeof value === "number" && Number.isFinite(value)
      ? Math.trunc(value) : 0;
    return Math.max(min, Math.min(max, n));
  }

  export function knows(state: CookingState, recipeId: string): boolean {
    return state.knownRecipes.includes(recipeId.toLowerCase());
  }

  export function unknownRecipes(state: CookingState): Recipe[] {
    return RECIPES.filter((r) => !knows(state, r.id));
  }

  export interface LearnResult {
    learned: boolean;
    recipe: Recipe | null;
    message: string;
  }

  /**
   * The one door for learning: conversation, purchase, and recipe
   * cards all call this. `source` is flavor ("Erika shows you...",
   * "The card's faded handwriting...") supplied by the caller.
   */
  export function learnRecipe(state: CookingState, recipeId: string,
    source?: string): LearnResult {
    const recipe = recipeById(recipeId);
    if (recipe == null) {
      return { learned: false, recipe: null,
        message: "That recipe doesn't exist." };
    }
    if (knows(state, recipe.id)) {
      return { learned: false, recipe,
        message: "You already know how to make " + recipe.dish + "." };
    }
    state.knownRecipes.push(recipe.id);
    return { learned: true, recipe,
      message: (source != null && source !== "" ? source + " " : "")
        + "You learn to cook " + recipe.dish + ": "
        + recipe.ingredients.map((i) => i.label).join(" + ") + ". "
        + recipe.blurb };
  }

  /**
   * Use a Weathered Recipe Card from the pack: teaches one random
   * unknown recipe and consumes the card. All known -> the card
   * stays in the pack (sell it, gift it) and nothing is consumed.
   * `pick` injects the choice index for tests.
   */
  export function useRecipeCard(character: Character, state: CookingState,
    pick?: number): LearnResult {
    const card = character.inventory.items
      .find((item) => item.name === "Weathered Recipe Card");
    if (card == null) {
      return { learned: false, recipe: null,
        message: "You don't have a recipe card." };
    }
    const unknown = unknownRecipes(state);
    if (unknown.length === 0) {
      return { learned: false, recipe: null,
        message: "You already know every recipe the card could teach. "
          + "It stays in your pack." };
    }
    const index = pick != null
      ? Math.max(0, Math.min(unknown.length - 1, Math.trunc(pick)))
      : Rng.nextInt(unknown.length);
    const result = learnRecipe(state, unknown[index].id,
      "The card's faded handwriting resolves into steps you can follow.");
    if (result.learned) {
      removeItem(character, card);
    }
    return result;
  }

  function removeItem(character: Character, item: Item): void {
    const index = character.inventory.items.indexOf(item);
    if (index >= 0) {
      character.inventory.items.splice(index, 1);
    }
  }

  /** How many of an ingredient slot the pack currently covers. */
  export function ingredientHave(character: Character,
    slot: Ingredient): number {
    const pack = character.inventory.items;
    if (slot.spice) {
      return pack.filter((i) => i.name === "Spice Kit")
        .reduce((sum, i) => sum + (i.charges ?? 0), 0);
    }
    if (slot.meat) {
      return pack.filter((i) => Gear.isMeat(i)).length;
    }
    return pack.filter((i) => i.name === slot.name).length;
  }

  export interface CookCheck {
    ok: boolean;
    recipe: Recipe | null;
    /** Human-readable blockers, empty when ok. */
    missing: string[];
    message: string;
  }

  /** Can this character cook this recipe here, right now? */
  export function canCook(character: Character, state: CookingState,
    recipeId: string, hearth: Hearth): CookCheck {
    const recipe = recipeById(recipeId);
    if (recipe == null) {
      return { ok: false, recipe: null, missing: [],
        message: "You don't know a recipe by that name." };
    }
    if (!knows(state, recipe.id)) {
      return { ok: false, recipe, missing: [],
        message: "You don't know how to make " + recipe.dish
          + " yet. Recipes are learned -- from people, from cards, "
          + "or bought by name." };
    }
    if (hearth == null) {
      return { ok: false, recipe, missing: [],
        message: "You need a hearth to cook -- Erika's inn kitchen, "
          + "or the stove in your rented room." };
    }
    const missing: string[] = [];
    for (const slot of recipe.ingredients) {
      const have = ingredientHave(character, slot);
      if (have < slot.count) {
        missing.push(slot.label + " (" + have + "/" + slot.count + ")");
      }
    }
    return {
      ok: missing.length === 0,
      recipe,
      missing,
      message: missing.length === 0
        ? "You have everything for " + recipe.dish + "."
        : "Missing for " + recipe.dish + ": " + missing.join(", ") + ".",
    };
  }

  export interface CookResult {
    ok: boolean;
    recipe: Recipe | null;
    dish: Item | null;
    message: string;
  }

  /**
   * Cook one serving: consumes ingredients (cheapest meat first,
   * so the venison survives a stew), spends a spice charge when
   * called for, and puts the dish in the pack. Does not auto-eat.
   */
  export function cook(character: Character, state: CookingState,
    recipeId: string, hearth: Hearth): CookResult {
    const check = canCook(character, state, recipeId, hearth);
    if (!check.ok || check.recipe == null) {
      return { ok: false, recipe: check.recipe, dish: null,
        message: check.message };
    }
    const recipe = check.recipe;
    const used: string[] = [];
    for (const slot of recipe.ingredients) {
      for (let n = 0; n < slot.count; n++) {
        if (slot.spice) {
          const kit = character.inventory.items
            .find((i) => i.name === "Spice Kit" && (i.charges ?? 0) > 0);
          if (kit != null) {
            if (Gear.spendCharge(kit) === "empty") {
              removeItem(character, kit);
              used.push("the last of the Spice Kit");
            } else {
              used.push("a pinch of spice");
            }
          }
        } else if (slot.meat) {
          const meats = character.inventory.items
            .filter((i) => Gear.isMeat(i))
            .sort((a, b) => a.value - b.value);
          if (meats.length > 0) {
            used.push(meats[0].name);
            removeItem(character, meats[0]);
          }
        } else {
          const item = character.inventory.items
            .find((i) => i.name === slot.name);
          if (item != null) {
            used.push(item.name);
            removeItem(character, item);
          }
        }
      }
    }
    const dishItem = (Items.byName(recipe.dish) as Item).copy();
    character.inventory.items.push(dishItem);
    return { ok: true, recipe, dish: dishItem,
      message: "At the " + (hearth === "home" ? "room's little stove"
        : "inn hearth") + " you cook " + recipe.dish + " from "
        + used.join(", ") + ". " + recipe.blurb
        + " (eat " + recipe.dish.toLowerCase() + " when you're ready.)" };
  }

  export interface EatResult {
    dish: string;
    healed: number;
    manaRestored: number;
    buff: DishBuff | null;
    message: string;
  }

  /**
   * Eat a cooked dish from the pack: heal (Gear dice + Herbalism
   * Kit bonus, like all food), restore mana if the recipe says
   * so, and set/replace the timed buff. A fresh buff replaces the
   * old one, but temp HP never drops from re-eating (max of both).
   * Returns null for non-dishes so generic food paths keep them.
   * `healRoll` injects the dice result for tests.
   */
  export function eatDish(character: Character, state: CookingState,
    item: Item, healRoll?: number): EatResult | null {
    const recipe = recipeForDish(item.name);
    const def = Gear.def(item.name);
    if (recipe == null || def == null || def.kind !== "dish"
      || !character.inventory.items.includes(item)) {
      return null;
    }
    removeItem(character, item);
    const rolled = healRoll ?? Rng.roll(def.heal ?? "1d4");
    const bonus = Gear.foodBonus(character.inventory.items);
    const before = character.health.current;
    character.health.Restore(Math.max(0, rolled + bonus));
    const healed = character.health.current - before;
    let manaRestored = 0;
    if (recipe.buff.manaRestore > 0) {
      const manaBefore = character.mana.current;
      character.mana.Restore(recipe.buff.manaRestore);
      manaRestored = character.mana.current - manaBefore;
    }
    let buff: DishBuff | null = null;
    if (recipe.buff.tempHp > 0 || recipe.buff.attackBonus > 0
      || recipe.buff.acBonus > 0) {
      buff = {
        recipeId: recipe.id,
        dish: recipe.dish,
        tempHp: Math.max(recipe.buff.tempHp, state.buff?.tempHp ?? 0),
        attackBonus: recipe.buff.attackBonus,
        acBonus: recipe.buff.acBonus,
        stepsLeft: recipe.buff.steps,
      };
      state.buff = buff;
    }
    const parts = ["You eat the " + recipe.dish + ". +" + healed + " HP"
      + (manaRestored > 0 ? ", +" + manaRestored + " mana" : "") + "."];
    if (buff != null) {
      const bits: string[] = [];
      if (buff.tempHp > 0) bits.push(buff.tempHp + " temp HP");
      if (buff.attackBonus > 0) bits.push("+" + buff.attackBonus + " attack");
      if (buff.acBonus > 0) bits.push("+" + buff.acBonus + " AC");
      parts.push("Warm and fed: " + bits.join(", ")
        + " for a while (" + buff.stepsLeft + " steps).");
    }
    return { dish: recipe.dish, healed, manaRestored, buff,
      message: parts.join(" ") };
  }

  /** Current timed-buff bonuses (0 when no buff / expired). */
  export function attackBonus(state: CookingState): number {
    return state.buff != null && state.buff.stepsLeft > 0
      ? state.buff.attackBonus : 0;
  }

  export function acBonus(state: CookingState): number {
    return state.buff != null && state.buff.stepsLeft > 0
      ? state.buff.acBonus : 0;
  }

  export function tempHp(state: CookingState): number {
    return state.buff != null && state.buff.stepsLeft > 0
      ? state.buff.tempHp : 0;
  }

  /**
   * Run incoming damage through the temp-HP pool first.
   * Returns how much was absorbed and how much gets through;
   * the caller applies `remaining` to real HP.
   */
  export function absorbDamage(state: CookingState,
    amount: number): { absorbed: number; remaining: number } {
    const damage = Math.max(0, Math.trunc(amount));
    if (state.buff == null || state.buff.tempHp <= 0 || damage === 0) {
      return { absorbed: 0, remaining: damage };
    }
    const absorbed = Math.min(state.buff.tempHp, damage);
    state.buff.tempHp -= absorbed;
    return { absorbed, remaining: damage - absorbed };
  }

  /**
   * Advance time: one step per move / combat round (coordinator
   * calls). Returns a message when the buff wears off, else null.
   */
  export function tickBuff(state: CookingState, steps = 1): string | null {
    if (state.buff == null) {
      return null;
    }
    state.buff.stepsLeft -= Math.max(0, Math.trunc(steps));
    if (state.buff.stepsLeft > 0) {
      return null;
    }
    const dish = state.buff.dish;
    state.buff = null;
    return "The warm, fed feeling from the " + dish + " fades.";
  }

  /** Long rest / death / new character: buffs don't carry over. */
  export function clearBuff(state: CookingState): void {
    state.buff = null;
  }

  export interface RecipeRow {
    id: string;
    dish: string;
    known: boolean;
    canCookNow: boolean;
    /** Button command, e.g. "cook special sauce". */
    command: string;
    detail: string;
    missing: string[];
  }

  /**
   * Menu/journal rows for known recipes (unknown ones are counted,
   * not listed -- known-recipes-only means no spoilers). Detail
   * shows ingredients with have/need so buttons explain themselves.
   */
  export function recipeRows(character: Character, state: CookingState,
    hearth: Hearth): RecipeRow[] {
    return RECIPES.filter((r) => knows(state, r.id)).map((recipe) => {
      const check = canCook(character, state, recipe.id, hearth);
      const parts = recipe.ingredients.map((slot) =>
        slot.label + " " + ingredientHave(character, slot)
        + "/" + slot.count);
      return {
        id: recipe.id,
        dish: recipe.dish,
        known: true,
        canCookNow: check.ok,
        command: "cook " + recipe.dish.toLowerCase(),
        detail: parts.join(" + ")
          + (hearth == null ? " (needs a hearth)" : ""),
        missing: check.missing,
      };
    });
  }

  /** Journal text: known recipes in full, unknown as a count. */
  export function journalLines(state: CookingState): string[] {
    const lines = ["Recipes you know:"];
    for (const recipe of RECIPES) {
      if (knows(state, recipe.id)) {
        lines.push("  " + recipe.dish + " -- "
          + recipe.ingredients.map((i) => i.label).join(" + ")
          + ". " + recipe.blurb);
      }
    }
    const unknown = unknownRecipes(state).length;
    if (unknown > 0) {
      lines.push("  (" + unknown + " more recipe"
        + (unknown === 1 ? "" : "s") + " out there to learn -- "
        + "ask around, check Rose's shelves, watch for cards.)");
    }
    if (state.buff != null) {
      lines.push("  Fed on " + state.buff.dish + ": "
        + state.buff.tempHp + " temp HP, +" + state.buff.attackBonus
        + " attack, +" + state.buff.acBonus + " AC ("
        + state.buff.stepsLeft + " steps left).");
    }
    return lines;
  }
}
