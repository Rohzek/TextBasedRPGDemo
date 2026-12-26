import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Combat, type PartyCombatant } from "../src/game/Combat.js";
import { Character } from "../src/game/character/Character.js";
import type { Dungeon } from "../src/game/dungeon/Dungeon.js";
import type { Enemy } from "../src/game/enemies/Enemy.js";
import { Items } from "../src/game/items/Items.js";
import { Rng } from "../src/util/Rng.js";

// Party combat: shared initiative for host + guests (+ ally),
// guest turns via requestAction, enemy targeting a random
// conscious member, downed/death saves/revive for host and
// guests, guest withdraw, wipe defeat, victory with host down.
// Solo behavior is covered by combat-npc.test.ts (deterministic
// transcript); here every fight has a conscious guest.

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

function makeCharacter(name: string, options: {
	hp?: number; maxHp?: number; strength?: number; dexterity?: number;
	level?: number; weapon?: string | null;
} = {}): Character
{
	Rng.seed(11);
	const c = new Character();
	c.ChooseGender("female");
	c.ChooseName(name);
	c.ChooseRace("Human");
	c.ChooseClass("Fighter");
	c.GenerateStats();
	c.setGod("Pelor");
	c.setAlignment("Lawful Good");
	c.grantStartingLoadout();
	c.level = options.level ?? 1;
	c.stats.core.strength = options.strength ?? 16;
	c.stats.core.dexterity = options.dexterity ?? 14;
	c.health.max = options.maxHp ?? 30;
	c.health.current = options.hp ?? c.health.max;
	c.inventory.items = [];
	c.inventory.armor = [];
	c.inventory.main_hand = options.weapon === null
		? Items.NOTHING
		: (Items.byName(options.weapon ?? "Longsword") as never as
			{ copy(): Character["inventory"]["main_hand"] }).copy();
	c.knownSpells = [];
	c.poisoned = false;
	c.dishBuff = null;
	c.recalculateAC();
	return c;
}

function makeEnemy(options: {
	hp?: number; ac?: number; attackBonus?: number; damageBonus?: number;
} = {}): Enemy
{
	const hp = options.hp ?? 500;
	return {
		name: "Training Ogre",
		baseName: "Training Ogre",
		hp,
		maxHp: hp,
		ac: options.ac ?? 5,
		xp: 10,
		attackBonus: options.attackBonus ?? -50,
		damageBonus: options.damageBonus ?? 0,
		fixedLoot: true,
		rageActive: false,
		canRage: false,
		secondWindDice: null,
		secondWindUsed: false,
		layOnHandsPool: 0,
		layOnHandsUsed: false,
		healSpellDice: null,
		spellUses: 0,
		cantripDice: null,
		cantripName: null,
		spellAttackBonus: 0,
		sneakAttackDice: null,
		smiteDice: null,
		smitesLeft: 0,
		smiteUsedThisFight: false,
		smiteNecrotic: false,
		canFlurry: false,
		flurryUsed: false,
		regenPerTurn: 0,
		stats: {
			initiative: 0,
			GetInitiative(this: { initiative: number }): number
			{
				this.initiative = Rng.roll("d20");
				return this.initiative;
			},
		},
		actions: [{ name: "Club", hit: "1d2" }],
		inventory: {
			items: [], platinum: 0, gold: 0, electrum: 0, silver: 0,
			copper: 0,
		},
		RandomizeInventory: () => undefined,
	} as unknown as Enemy;
}

interface GuestRig
{
	combatant: PartyCombatant;
	prompts: string[];
	notifications: string[];
	hpChanges: [number, number][];
}

function makeGuest(name: string, character: Character,
	actions: string[] | ((prompt: string) => string)): GuestRig
{
	const queue = Array.isArray(actions) ? [...actions] : null;
	const rig: GuestRig = {
		prompts: [],
		notifications: [],
		hpChanges: [],
		combatant: {
			id: "guest-" + name.toLowerCase(),
			name,
			character,
			requestAction: async (prompt: string) =>
			{
				rig.prompts.push(prompt);
				return queue !== null
					? (queue.shift() ?? "attack")
					: (actions as (prompt: string) => string)(prompt);
			},
			notify: (text: string) => { rig.notifications.push(text); },
			onHpChange: (hp: number, maxHp: number) =>
			{
				rig.hpChanges.push([hp, maxHp]);
			},
		},
	};
	return rig;
}

async function runFight(seed: number, hostInputs: string[],
	host: Character, enemy: Enemy, guests: GuestRig[],
	ally?: Dungeon.Ally): Promise<{
		outcome: Combat.Outcome; io: FakeIO; combat: Combat;
	}>
{
	const io = new FakeIO(hostInputs);
	RPGGame.setIO(io as never);
	Rng.seed(seed);
	const combat = new Combat(io as never, host);
	combat.setPartyCombatants(guests.map((g) => g.combatant));
	if (ally !== undefined)
	{
		combat.setAlly(ally);
	}
	const outcome = await combat.Encounter(enemy);
	return { outcome, io, combat };
}

test("party: guest rolls initiative and takes prompted turns", async () =>
{
	const host = makeCharacter("Hosty");
	const guest = makeGuest("Guesty", makeCharacter("Guesty"), ["attack"]);
	const { outcome, io } = await runFight(42, ["attack", "run"],
		host, makeEnemy(), [guest]);
	assert.equal(outcome, Combat.Outcome.FLED);
	assert.match(io.transcript(), /Rolling for Guesty's initiative\./);
	assert.match(io.transcript(), /Guesty attacks Training Ogre with Longsword/);
	assert.ok(guest.prompts.length >= 1);
	assert.match(guest.prompts[0], /\[attack, heal.*revive <name>, run\]/);
});

test("party: static provider supplies guests; setPartyCombatants dedupes", async () =>
{
	const host = makeCharacter("Hosty");
	const guest = makeGuest("Guesty", makeCharacter("Guesty"), ["attack"]);
	// Dedupe by id and drop the host's own character.
	const probe = new Combat(new FakeIO([]) as never, host);
	probe.setPartyCombatants([guest.combatant, guest.combatant, {
		...guest.combatant, id: "host-again", character: host,
	}]);
	assert.equal(probe.partyCombatants.length, 1);

	Combat.partyProvider = () => [guest.combatant];
	try
	{
		const io = new FakeIO(["attack", "run"]);
		RPGGame.setIO(io as never);
		Rng.seed(42);
		const outcome = await new Combat(io as never, host)
			.Encounter(makeEnemy());
		assert.equal(outcome, Combat.Outcome.FLED);
		assert.ok(guest.prompts.length >= 1,
			"provider guest was prompted with no setPartyCombatants call");
	} finally
	{
		Combat.partyProvider = null;
	}
});

test("party: guest heal drinks their weakest potion", async () =>
{
	const host = makeCharacter("Hosty");
	const guestCharacter = makeCharacter("Guesty", { hp: 5, maxHp: 30 });
	guestCharacter.inventory.items = [
		Items.GREATER_POTION_OF_HEALING.copy(),
		Items.LESSER_POTION_OF_HEALING.copy(),
	];
	const guest = makeGuest("Guesty", guestCharacter, ["heal", "run"]);
	const { io } = await runFight(7, ["attack", "run"],
		host, makeEnemy(), [guest]);
	assert.match(io.transcript(),
		/Guesty drinks the Lesser Potion of Healing/);
	assert.ok(guestCharacter.health.current > 5);
	assert.equal(guestCharacter.inventory.items.length, 1);
	assert.ok(guest.hpChanges.some(([hp]) => hp > 5));
});

test("party: unclear guest input re-prompts once, then attacks", async () =>
{
	const host = makeCharacter("Hosty");
	const guest = makeGuest("Guesty", makeCharacter("Guesty"),
		["bogus", "nonsense", "run"]);
	const { io } = await runFight(7, ["attack", "attack", "run"],
		host, makeEnemy(), [guest]);
	assert.ok(guest.prompts.length >= 2);
	assert.match(guest.prompts[1], /One more try/);
	assert.match(io.transcript(), /Guesty hesitates/);
	assert.match(io.transcript(), /shakes it off and attacks/);
	assert.match(io.transcript(), /Guesty attacks Training Ogre/);
});

test("party: guest heal with no potion re-prompts, turn not wasted", async () =>
{
	const host = makeCharacter("Hosty");
	const guest = makeGuest("Guesty", makeCharacter("Guesty"),
		["heal", "attack", "run"]);
	const { io } = await runFight(7, ["attack", "attack", "run"],
		host, makeEnemy(), [guest]);
	assert.match(io.transcript(), /Guesty has no healing potion/);
	assert.match(io.transcript(), /Guesty attacks Training Ogre/);
	assert.ok(guest.prompts.length >= 2);
});

test("party: guest run withdraws only the guest", async () =>
{
	const host = makeCharacter("Hosty");
	const guest = makeGuest("Guesty", makeCharacter("Guesty"), ["run"]);
	const { outcome, io, combat } = await runFight(7,
		["attack", "attack", "run"], host, makeEnemy(), [guest]);
	assert.equal(outcome, Combat.Outcome.FLED);
	assert.match(io.transcript(), /Guesty withdraws from the fight/);
	assert.equal(combat.partyCombatants.length, 0);
	assert.equal(guest.prompts.length, 1,
		"withdrawn guest is never prompted again");
});

test("party: enemy can target and down a guest; host can revive them", async () =>
{
	let found = false;
	for (let seed = 1; seed <= 60 && !found; seed++)
	{
		const host = makeCharacter("Hosty", { hp: 500, maxHp: 500 });
		const guest = makeGuest("Guesty",
			makeCharacter("Guesty", { hp: 5, maxHp: 30 }), ["attack"]);
		const { io } = await runFight(seed,
			["attack", "revive Guesty", "revive Guesty", "revive Guesty",
				"run"],
			host, makeEnemy({ hp: 10000, ac: 100, attackBonus: 50,
				damageBonus: 50 }), [guest]);
		const text = io.transcript();
		if (/Guesty is DOWNED/.test(text)
			&& /tends to Guesty \(medicine \d+\)/.test(text))
		{
			found = true;
			assert.ok(guest.hpChanges.some(([hp]) => hp === 0),
				"onHpChange reported the guest at 0 HP");
			assert.ok(guest.notifications.some(
				(note) => note.includes("DOWNED")));
			// Host revive was offered as a tap action too.
			assert.ok(io.actionsSeen.some(
				(actions) => actions.includes("revive guesty")));
		}
	}
	assert.ok(found, "some seed downs the guest and the host revives");
});

test("party: downed guest rolls death saves while host fights on", async () =>
{
	let found = false;
	for (let seed = 1; seed <= 60 && !found; seed++)
	{
		const host = makeCharacter("Hosty", { hp: 500, maxHp: 500 });
		const guest = makeGuest("Guesty",
			makeCharacter("Guesty", { hp: 5, maxHp: 30 }), ["attack"]);
		const { io } = await runFight(seed,
			["attack", "attack", "attack", "attack", "attack", "attack",
				"attack", "attack", "run"],
			host, makeEnemy({ hp: 10000, ac: 100, attackBonus: 50,
				damageBonus: 50 }), [guest]);
		if (/Guesty rolls .*death save/.test(io.transcript()))
		{
			found = true;
		}
	}
	assert.ok(found, "some seed has the downed guest rolling death saves");
});

test("party: host downed is not defeat; guest revives the host", async () =>
{
	let found = false;
	for (let seed = 1; seed <= 60 && !found; seed++)
	{
		const host = makeCharacter("Hosty", { hp: 5, maxHp: 30 });
		const guest = makeGuest("Guesty",
			makeCharacter("Guesty", { hp: 500, maxHp: 500 }),
			(prompt) => prompt.includes("Downed: Hosty")
				? "revive Hosty" : "attack");
		const { io } = await runFight(seed,
			["attack", "attack", "attack", "attack", "attack", "attack",
				"attack", "attack", "attack", "attack", "run"],
			host, makeEnemy({ hp: 10000, ac: 100, attackBonus: 50,
				damageBonus: 50 }), [guest]);
		const text = io.transcript();
		if (/Hosty is DOWNED/.test(text)
			&& /Guesty tends to Hosty \(medicine \d+\)/.test(text))
		{
			found = true;
			assert.doesNotMatch(text, /You have died/);
		}
	}
	assert.ok(found, "some seed downs the host and the guest revives");
});

test("party: guest can pour a potion down a downed host's throat", async () =>
{
	let found = false;
	for (let seed = 1; seed <= 60 && !found; seed++)
	{
		const host = makeCharacter("Hosty", { hp: 5, maxHp: 30 });
		const guestCharacter = makeCharacter("Guesty",
			{ hp: 500, maxHp: 500 });
		guestCharacter.inventory.items = [
			Items.LESSER_POTION_OF_HEALING.copy()];
		const guest = makeGuest("Guesty", guestCharacter,
			(prompt) => prompt.includes("Downed: Hosty")
				? "heal Hosty" : "attack");
		const { io } = await runFight(seed,
			["attack", "attack", "attack", "attack", "attack", "attack",
				"attack", "attack", "attack", "attack", "run"],
			host, makeEnemy({ hp: 10000, ac: 100, attackBonus: 50,
				damageBonus: 50 }), [guest]);
		if (/pours the Lesser Potion of Healing down Hosty's throat/
			.test(io.transcript()))
		{
			found = true;
		}
	}
	assert.ok(found, "some seed has the guest potion-reviving the host");
});

test("party: wipe is defeat", async () =>
{
	const host = makeCharacter("Hosty", { hp: 5, maxHp: 30 });
	const guest = makeGuest("Guesty",
		makeCharacter("Guesty", { hp: 5, maxHp: 30 }), ["attack"]);
	const { outcome, io } = await runFight(3,
		Array.from({ length: 100 }, () => "attack"),
		host, makeEnemy({ hp: 10000, ac: 100, attackBonus: 50,
			damageBonus: 50 }), [guest]);
	assert.equal(outcome, Combat.Outcome.DEFEAT);
	assert.match(io.transcript(), /is DOWNED/);
});

test("party: enemy death is victory even with the host downed", async () =>
{
	let found = false;
	for (let seed = 1; seed <= 60 && !found; seed++)
	{
		const host = makeCharacter("Hosty",
			{ hp: 5, maxHp: 30, strength: 8, weapon: null });
		const guest = makeGuest("Guesty",
			makeCharacter("Guesty", { hp: 500, maxHp: 500,
				strength: 20, weapon: "Longsword+3" }), ["attack"]);
		const { outcome, io } = await runFight(seed,
			["attack", "attack", "attack", "attack", "attack"],
			host, makeEnemy({ hp: 12, ac: 5, attackBonus: 50,
				damageBonus: 50 }), [guest]);
		if (outcome === Combat.Outcome.VICTORY
			&& host.health.current < 1
			&& /Hosty is DOWNED/.test(io.transcript()))
		{
			found = true;
		}
	}
	assert.ok(found, "some seed wins with the host downed at 0 HP");
});

test("party: wounded ally and guest share one initiative order", async () =>
{
	const host = makeCharacter("Hosty", { hp: 200, maxHp: 200 });
	const guest = makeGuest("Guesty", makeCharacter("Guesty"), ["attack"]);
	const ally: Dungeon.Ally = {
		name: "Tamsin", race: "Human", className: "Fighter", level: 3,
		hp: 24, maxHp: 24, ac: 10, dexMod: 2, weapon: "Longsword",
		weaponDamage: "1d8", attackBonus: 20, damageBonus: 2,
		fromRoomId: 1, down: false,
	};
	const { io } = await runFight(9, ["attack", "attack", "run"],
		host, makeEnemy(), [guest], ally);
	assert.match(io.transcript(), /Rolling for Tamsin's initiative/);
	assert.match(io.transcript(), /Rolling for Guesty's initiative/);
	assert.ok(guest.prompts.length >= 1);
});
