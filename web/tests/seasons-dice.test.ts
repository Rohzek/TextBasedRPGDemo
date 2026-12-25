import test from "node:test";
import assert from "node:assert";
import { TownClock, TICKS_PER_DAY, DAYS_PER_YEAR } from "../src/game/town/TownTime.js";
import { buildPrompt, validateReason } from "../src/game/narrator/Narrator.js";
import { Settings } from "../src/util/Settings.js";
import { playerRoll } from "../src/util/DiceRoll.js";
import { Rng } from "../src/util/Rng.js";
import type { GameIO, DiceRequest } from "../src/util/GameIO.js";

test("calendar: months, years, seasons from ticks", () => {
  const start = new TownClock(0, "Velior");
  assert.equal(start.dayOfMonth(), 1);
  assert.equal(start.monthName(), "Frostwane");
  assert.equal(start.year(), 1);
  assert.equal(start.season(), "winter");
  const spring = new TownClock(60 * TICKS_PER_DAY, "Velior");
  assert.equal(spring.monthName(), "Seedfall");
  assert.equal(spring.season(), "spring");
  const year2 = new TownClock(DAYS_PER_YEAR * TICKS_PER_DAY, "Velior");
  assert.equal(year2.year(), 2);
  assert.equal(year2.dayOfMonth(), 1);
  assert.match(year2.label(), /year 2/);
});

test("weather deterministic per town/date, seasonal tables", () => {
  const a = new TownClock(10 * TICKS_PER_DAY, "Velior");
  const b = new TownClock(10 * TICKS_PER_DAY, "Velior");
  assert.equal(a.weather(), b.weather());
  assert.equal(a.weatherLine(), b.weatherLine());
  // Winter never heats; summer never snows, across a whole year scan.
  for (let d = 0; d < DAYS_PER_YEAR; d++) {
    const c = new TownClock(d * TICKS_PER_DAY, "Velior");
    if (c.season() === "winter") assert.notEqual(c.weather(), "heat");
    if (c.season() === "summer") assert.notEqual(c.weather(), "snow");
    if (c.season() === "spring") assert.notEqual(c.weather(), "snow");
  }
  assert.match(a.tileFlavor("square"), /Spring|Summer|Autumn|Winter|sky|Rain|Snow|Fog|Wind|Heat|Frost|cloud/i);
  assert.equal(a.tileFlavor("shop"), "");
});

test("narrator facts carry calendar/weather; contradictions rejected", () => {
  const facts = { key: "t", place: "Town Square", kind: "town",
    canned: "The fountain mostly works, which the town counts as character.",
    exits: ["north"], present: [], items: [], time: "noon",
    calendar: "14 Sunhigh, year 1 (summer, clear)", season: "summer", weather: "clear" };
  const p = buildPrompt(facts);
  assert.match(p.user, /Calendar: 14 Sunhigh/);
  assert.match(p.user, /Weather.*clear/);
  assert.match(validateReason(
    "Snow falls over the fountain, softening every edge of the square at noon.",
    facts) ?? "", /contradicted weather/);
  assert.match(validateReason(
    "Winter has settled over the fountain, and the square feels hushed and pale.",
    facts) ?? "", /contradicted season/);
  assert.equal(validateReason(
    "Summer light pools on the fountain, and the square feels warm and unhurried.",
    facts), null);
});

test("dice settings: off by default, pink default, colors persist in JSON", () => {
  Settings.dicePopup = false; Settings.diceColor = "pink";
  assert.equal(Settings.setDiceColor("blue"), true);
  assert.equal(Settings.diceColor, "blue");
  assert.equal(Settings.setDiceColor("plaid"), false);
  assert.equal(Settings.setDiceColor("pink"), true);
  Settings.Load(JSON.stringify({ dice_popup: true, dice_color: "purple" }));
  assert.equal(Settings.dicePopup, true);
  assert.equal(Settings.diceColor, "purple");
  Settings.Load(JSON.stringify({ dice_color: "plaid" }));
  assert.equal(Settings.diceColor, "pink");
  Settings.dicePopup = false; Settings.diceColor = "pink";
});

test("playerRoll popup: click roll exact faces/total returned", async () => {
  Rng.seed(42);
  Settings.dicePopup = true; Settings.diceColor = "pink";
  let seen: DiceRequest | null = null;
  const io = {
    print: async () => {}, readLine: async () => null,
    clearScreen: () => {}, setTitle: () => {},
    rollDice: async (req: DiceRequest) => {
      seen = req;
      const result = req.roll(); // the click
      assert.equal(result.faces.length, 2);
      assert.equal(result.total, result.faces[0] + result.faces[1]);
      return result; // Continue
    },
  } as unknown as GameIO;
  const total = await playerRoll(io, "Damage", "2d6");
  assert.ok(seen !== null);
  assert.equal((seen as DiceRequest).color, "pink");
  assert.equal((seen as DiceRequest).size, 6);
  assert.ok(total >= 2 && total <= 12);
  // Same seed, popup off: identical sequence (no generator drift).
  Rng.seed(42); Settings.dicePopup = false;
  assert.equal(await playerRoll(io, "Damage", "2d6"), total);
  Settings.dicePopup = false; Settings.diceColor = "pink";
});
