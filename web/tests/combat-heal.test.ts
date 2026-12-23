import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Combat } from "../src/game/Combat.js";
import { Character } from "../src/game/character/Character.js";
import { Items } from "../src/game/items/Items.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { Rng } from "../src/util/Rng.js";
import type { ContextChoice } from "../src/util/GameIO.js";

/** Scripted fake IO capturing the heal context choices. */
class FakeIO
{
	public lines: string[] = [];
	public contextSeen: (ContextChoice[] | null)[] = [];
	private inputs: string[];
	public constructor(inputs: string[]) { this.inputs = [...inputs]; }
	public async print(message: string): Promise<void> { this.lines.push(message); }
	public async readLine(): Promise<string | null>
	{
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}
	public clearScreen(): void { }
	public setTitle(_title: string): void { }
	public interactive(): boolean { return false; }
	public setActions(): void { }
	public setContextChoices(choices: ContextChoice[] | null): void
	{
		this.contextSeen.push(choices);
	}
	public transcript(): string { return this.lines.join("\n"); }
}

function character(className: string, level: number): Character
{
	Rng.seed(11);
	const c = new Character();
	c.ChooseGender("female");
	c.ChooseName("Testa");
	c.ChooseRace("Human");
	c.ChooseClass(className);
	c.setAlignment("Lawful Good");
	c.GenerateStats();
	c.setGod("Pelor");
	c.grantStartingLoadout();
	c.level = level;
	c.health.max = 60;
	c.health.current = 20;
	return c;
}

test("combat heal context: potions, Lay on Hands, healing spells with slots", async () =>
{
	const paladin = character("Paladin", 3);
	paladin.inventory.items = [
		Items.LESSER_POTION_OF_HEALING.copy(),
		Items.LESSER_POTION_OF_HEALING.copy(),
		Items.GREATER_POTION_OF_HEALING.copy(),
		Items.LESSER_POTION_OF_MANA.copy(),
	];
	paladin.knownSpells = ["Cure Wounds", "Fire Bolt"];
	const io = new FakeIO(["heal greater potion of healing", "run"]);
	RPGGame.setIO(io as never);
	Rng.seed(31);
	await new Combat(io as never, paladin).Encounter(TownNpc.ELIOR.toEnemy(52));

	const first = io.contextSeen.find(c => c !== null) as ContextChoice[];
	const byCommand = new Map(first.map(c => [c.command, c]));
	// Potions grouped with heal dice + count; mana potion excluded.
	assert.equal(byCommand.get("heal lesser potion of healing")?.label,
		"Lesser Potion of Healing \u00d72");
	assert.match(byCommand.get("heal lesser potion of healing")?.detail ?? "",
		/heals 1d4\+1 HP \u00b7 2 owned/);
	assert.match(byCommand.get("heal greater potion of healing")?.detail ?? "",
		/heals 10d4\+20 HP \u00b7 1 owned/);
	assert.ok(![...byCommand.keys()].some(c => c.includes("mana")));
	// Lay on Hands pool + Cure Wounds with slots; Fire Bolt excluded.
	assert.match(byCommand.get("lay on hands")?.detail ?? "", /pool \d+ HP remaining/);
	assert.match(byCommand.get("cast cure wounds")?.detail ?? "",
		/heals 1d8[+-]?\d* HP \u00b7 level 1 \u00b7 \d+ slots? left/);
	assert.ok(!byCommand.has("cast fire bolt"));
	// The popup's exact command drank the named (greater) potion,
	// not the weakest.
	assert.match(io.transcript(), /You drink the Greater Potion of Healing/);
	assert.equal(paladin.inventory.items.filter(
		i => i.name === "Greater Potion of Healing").length, 0);
	assert.equal(paladin.inventory.items.filter(
		i => i.name === "Lesser Potion of Healing").length, 2);
});

test("combat heal context: nothing available carries the disabled reason", async () =>
{
	const fighter = character("Fighter", 1);
	fighter.inventory.items = [];
	fighter.knownSpells = [];
	const io = new FakeIO(["run"]);
	RPGGame.setIO(io as never);
	Rng.seed(32);
	await new Combat(io as never, fighter).Encounter(TownNpc.ELIOR.toEnemy(52));
	const first = io.contextSeen.find(c => c !== null) as ContextChoice[];
	assert.deepEqual(first, [{
		kind: "item",
		label: "No healing available",
		command: "heal",
		detail: "No potions, food, or healing magic available",
		disabled: true,
		disabledReason: "No potions, food, or healing magic available",
	}]);
});

test("combat heal context: healing spell out of slots is greyed with reason", async () =>
{
	const cleric = character("Cleric", 3);
	cleric.inventory.items = [];
	cleric.knownSpells = ["Cure Wounds"];
	while (cleric.slotsRemaining(1) > 0)
	{
		cleric.spendSlot(1);
	}
	const io = new FakeIO(["run"]);
	RPGGame.setIO(io as never);
	Rng.seed(33);
	await new Combat(io as never, cleric).Encounter(TownNpc.ELIOR.toEnemy(52));
	const first = io.contextSeen.find(c => c !== null) as ContextChoice[];
	const cure = first.find(c => c.command === "cast cure wounds");
	assert.equal(cure?.disabled, true);
	assert.equal(cure?.disabledReason, "No level 1 slots left");
	assert.ok(first.some(c => c.disabled === true
		&& c.disabledReason === "No potions, food, or healing magic available"));
});
