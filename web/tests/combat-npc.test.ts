import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Combat } from "../src/game/Combat.js";
import { Examine } from "../src/game/Examine.js";
import { Inventory } from "../src/game/character/Inventory.js";
import { NpcRegistry } from "../src/game/npc/NpcRegistry.js";
import { NpcSheet } from "../src/game/npc/NpcSheet.js";
import { JavaRandom } from "../src/util/JavaRandom.js";
import { Rng } from "../src/util/Rng.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

/** Scripted fake IO: queued inputs, captured output/actions. Non-interactive (no pauses). */
class FakeIO
{
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	private inputs: string[];

	public constructor(inputs: string[])
	{
		this.inputs = [...inputs];
	}

	public async print(message: string): Promise<void>
	{
		this.lines.push(message);
	}

	public async readLine(): Promise<string | null>
	{
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}

	public clearScreen(): void
	{
	}

	public setTitle(_title: string): void
	{
	}

	public interactive(): boolean
	{
		return false;
	}

	public setActions(actions: string[]): void
	{
		this.actionsSeen.push([...actions]);
	}

	public transcript(): string
	{
		return this.lines.join("\n");
	}
}

function mod(stat: number): number
{
	return Math.floor((stat - 10) / 2);
}

/** Minimal Character stand-in with Core's real initiative/attack formulas. */
function fakeCharacter(): Record<string, unknown>
{
	const health = {
		current: 30,
		max: 30,
		Restore(gain: number): number
		{
			this.current = Math.min(this.max, this.current + gain);
			return this.current;
		},
		Remove(loss: number): number
		{
			this.current -= loss;
			return this.current;
		},
	};
	const core = {
		strength: 16,
		dexterity: 14,
		initiative: 0,
		GetInitiative(): number
		{
			this.initiative = Rng.roll("d20") + mod(this.dexterity);
			return this.initiative;
		},
		GetAttackRoll(): number
		{
			return Rng.roll("d20") + mod(this.strength) + 2; // + proficiency at level 1
		},
		GetStrengthMod(): number
		{
			return mod(this.strength);
		},
	};
	const weapon = { name: "Longsword", damage: "1d8" };
	return {
		name: "Testa",
		health,
		ac: 30,
		level: 1,
		battles: 0,
		mageArmor: false,
		knownSpells: [] as string[],
		stats: { core },
		inventory: {
			items: [] as unknown[],
			platinum: 0, gold: 0, electrum: 0, silver: 0, copper: 0,
			mainHandWeapon: () => weapon,
		},
		recalculateAC: () => 30,
		isPaladin: () => false,
		isCaster: () => false,
		isFallenPaladin: () => false,
		className: () => "Fighter",
		layOnHandsRemaining: () => 0,
		smiteRemaining: () => 0,
		greaterSmiteRemaining: () => 0,
		featureUsesRemaining: () => 0,
		spendFeatureUse: () => false,
		spendSmite: () => false,
		layOnHands: () => 0,
		slotsRemaining: () => 0,
		spendSlot: () => false,
		castingMod: () => 0,
		spellAttackBonus: () => 0,
		spellSaveDc: () => 10,
		GainEXP: async () => undefined,
	};
}

/** Minimal Enemy stand-in: weak enough that the seeded fight is a certain victory. */
function fakeEnemy(): Record<string, unknown>
{
	return {
		name: "Training Dummy",
		hp: 5,
		maxHp: 5,
		ac: 5,
		xp: 10,
		attackBonus: -10,
		damageBonus: 0,
		fixedLoot: true,
		rageActive: false,
		canRage: false,
		secondWindDice: null,
		secondWindUsed: false,
		layOnHandsPool: 0,
		layOnHandsUsed: false,
		healSpellDice: null,
		cantripDice: null,
		cantripName: null,
		spellAttackBonus: 0,
		spellUses: 0,
		sneakAttackDice: null,
		smiteDice: null,
		smitesLeft: 0,
		smiteUsedThisFight: false,
		smiteNecrotic: false,
		canFlurry: false,
		flurryUsed: false,
		stats: {
			initiative: 0,
			GetInitiative(this: { initiative: number }): number
			{
				this.initiative = Rng.roll("d20");
				return this.initiative;
			},
		},
		actions: [{ name: "Flail", hit: "1d2" }],
		inventory: {
			items: [] as unknown[],
			platinum: 0, gold: 3, electrum: 0, silver: 0, copper: 0,
		},
		RandomizeInventory: () => undefined,
	};
}

async function runFight(seed: number, inputs: string[],
	defuse?: boolean): Promise<{ outcome: Combat.Outcome; io: FakeIO; character: Record<string, unknown> }>
{
	Rng.seed(seed);
	const io = new FakeIO(inputs);
	(RPGGame as unknown as { setIO(io: unknown): void }).setIO(io);
	const character = fakeCharacter();
	const combat = new Combat(io as never, character as never);
	if (defuse !== undefined)
	{
		combat.setDefuseHandler({ attempt: async () => defuse });
	}
	const outcome = await combat.Encounter(fakeEnemy() as never);
	return { outcome, io, character };
}

test("seeded combat: scripted attacks win, transcript is deterministic", async () =>
{
	const first = await runFight(42, ["attack", "attack", "attack", "attack", "attack"]);
	assert.equal(first.outcome, Combat.Outcome.VICTORY);
	const text = first.io.transcript();
	assert.match(text, /Rolling for Testa's initiative\./);
	// Web chat drops the bracketed action list; buttons carry it.
	assert.doesNotMatch(text, /\[Attack, Heal, Run\]/);
	assert.match(text, /Enemy has died\./);
	assert.match(text, /Gained 10 XP\./);
	assert.match(text, /Found 3 gold!/);
	assert.equal(first.character.battles, 1);
	// Combat menu publishes tap-button commands.
	assert.deepEqual(first.io.actionsSeen[0], ["attack", "heal", "run"]);

	const second = await runFight(42, ["attack", "attack", "attack", "attack", "attack"]);
	assert.equal(second.outcome, Combat.Outcome.VICTORY);
	assert.equal(second.io.transcript(), text);
});

test("combat outcomes: fled, input ended, defused, heal without potion keeps turn", async () =>
{
	assert.equal((await runFight(7, ["run"])).outcome, Combat.Outcome.FLED);
	assert.equal((await runFight(7, [])).outcome, Combat.Outcome.INPUT_ENDED);

	const defused = await runFight(7, ["defuse"], true);
	assert.equal(defused.outcome, Combat.Outcome.DEFUSED);
	assert.deepEqual(defused.io.actionsSeen[0], ["attack", "heal", "defuse", "run"]);

	const healed = await runFight(7, ["heal", "run"]);
	assert.equal(healed.outcome, Combat.Outcome.FLED);
	assert.match(healed.io.transcript(), /You have no healing potion or food to use!/);
});

test("examine matching: exact, ambiguous, none, normalize", () =>
{
	const targets = [
		new Examine.Target("leather breastplate", ["armor"], "Sturdy."),
		new Examine.Target("leather greaves", ["armor"], "Scuffed."),
		new Examine.Target("sign", ["board"], "WEAPONS, ARMOR, POTIONS"),
	];
	const exact = Examine.match(targets, "the sign");
	assert.equal(exact.kind(), Examine.Kind.FOUND);
	assert.equal(exact.target()?.text(), "WEAPONS, ARMOR, POTIONS");

	const ambiguous = Examine.match(targets, "leather");
	assert.equal(ambiguous.kind(), Examine.Kind.AMBIGUOUS);
	assert.equal(ambiguous.candidates().length, 2);

	assert.equal(Examine.match(targets, "banana").kind(), Examine.Kind.NONE);
	assert.equal(Examine.normalize("  The  Leather, Breastplate! "), "leather breastplate");
});

test("npc sheet derivation: AC/attack from gear and stats, monk unarmored", () =>
{
	const sheet = new NpcSheet();
	sheet.name = "Testa";
	sheet.race = "Human";
	sheet.className = "Fighter";
	sheet.level = 3;
	sheet.alignment = "Lawful Good";
	sheet.stats = [16, 14, 14, 10, 12, 10];
	sheet.maxHp = 28;
	sheet.weaponName = "Longsword";
	sheet.armorNames = ["Leather Breastplate", "Leather Greaves"];
	sheet.shieldName = "Leather Heater Shield";
	// Attack: proficiency floor(2 + 0.25*(3-2)) = 2, + Str mod 3.
	assert.equal(sheet.proficiency(), 2);
	assert.equal(sheet.abilityMod(), 3);
	assert.equal(sheet.attackBonus(), 5);
	// AC: 10 + Dex mod 2 + armor/shield stacking bonus from Inventory.
	assert.equal(sheet.ac(),
		10 + 2 + Inventory.armorClassBonusOf(sheet.armorPieces(), sheet.shield()));
	assert.ok(sheet.ac() > 12);
	assert.match(sheet.sheet(28, 0), /Testa -- level 3 Human Fighter, Lawful Good/);
	assert.match(sheet.sheet(28, 0), /Attack \+5/);

	const monk = new NpcSheet();
	monk.className = "Monk";
	monk.level = 2;
	monk.stats = [12, 16, 12, 10, 14, 10];
	monk.weaponName = "Quarterstaff";
	assert.equal(monk.ac(), 10 + 3 + 2); // 10 + Dex + Wis, no armor

	const enemy = sheet.toEnemy(20, 0, 0, 0, false);
	assert.equal(enemy.hp, 20);
	assert.equal(enemy.maxHp, 28);
	assert.equal(enemy.ac, sheet.ac());
	assert.equal(enemy.attackBonus, sheet.attackBonus());
	assert.equal(enemy.damageBonus, sheet.abilityMod());
	assert.equal(enemy.fixedLoot, true);
});

test("npc sheet generation: seeded, deterministic, class-legal gear", () =>
{
	const a = NpcSheet.generate(2, new JavaRandom(99));
	const b = NpcSheet.generate(2, new JavaRandom(99));
	assert.deepEqual(
		[a.name, a.race, a.className, a.level, a.alignment, a.stats, a.weaponName, a.armorNames],
		[b.name, b.race, b.className, b.level, b.alignment, b.stats, b.weaponName, b.armorNames]);
	assert.ok(NpcSheet.CLASSES.includes(a.className));
	for (let seed = 0; seed < 60; seed++)
	{
		for (const floor of [1, 2, 3, 5])
		{
			const sheet = NpcSheet.generate(floor, new JavaRandom(seed * 10 + floor));
			assert.ok(sheet.gearIsClassLegal(),
				sheet.className + " gear legal: " + sheet.gearNames().join(", "));
			assert.ok(sheet.maxHp > 0 && sheet.ac() >= 10);
		}
	}
});

test("npc registry persistence via MemorySaveStorage", () =>
{
	Storage.current = new MemorySaveStorage();
	const sheet = NpcSheet.generate(1, new JavaRandom(5));
	const record = new NpcRegistry.Record();
	record.id = "npc-test0001";
	record.origin = "dungeon";
	record.sheet = sheet;
	record.currentHp = sheet.maxHp - 2;
	record.opinion = 12;
	record.helped = true;
	record.timesMet = 2;
	record.lastCharacter = "Testa";
	record.coins.set(3, 7); // GP
	NpcRegistry.write(record);

	assert.equal(NpcRegistry.count(), 1);
	const loaded = NpcRegistry.byId("npc-test0001");
	assert.ok(loaded !== null);
	assert.equal(loaded.sheet.name, sheet.name);
	assert.equal(loaded.sheet.className, sheet.className);
	assert.deepEqual(loaded.sheet.stats, sheet.stats);
	assert.deepEqual(loaded.sheet.armorNames, sheet.armorNames);
	assert.equal(loaded.sheet.shieldName, sheet.shieldName);
	assert.equal(loaded.currentHp, sheet.maxHp - 2);
	assert.equal(loaded.opinion, 12);
	assert.equal(loaded.helped, true);
	assert.equal(loaded.timesMet, 2);
	assert.equal(loaded.coins.get(3), 7);
	assert.ok(loaded.lastSeen !== "");

	// Dead and town records never return; the living dungeon one does.
	const dead = new NpcRegistry.Record();
	dead.id = "npc-dead0001";
	dead.origin = "dungeon";
	dead.sheet = NpcSheet.generate(1, new JavaRandom(6));
	dead.currentHp = 0;
	dead.alive = false;
	NpcRegistry.write(dead);
	const drawn = NpcRegistry.drawReturning(new Set(), new JavaRandom(1));
	assert.equal(drawn?.id, "npc-test0001");

	// Corrupt document reads as null, not a crash.
	Storage.current.writeNpc("npc-corrupt1", "{not json");
	assert.equal(NpcRegistry.byId("npc-corrupt1"), null);
	assert.equal(NpcRegistry.byId(null), null);
	assert.equal(NpcRegistry.byId("npc-missing"), null);

	assert.equal(NpcRegistry.clear(), 3);
	assert.equal(NpcRegistry.count(), 0);
});
