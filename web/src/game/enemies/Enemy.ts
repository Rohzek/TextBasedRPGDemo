import { Rng } from "../../util/Rng.js";
import type { Inventory } from "../character/Inventory.js";
import type { Alignment } from "../character/alignment/Alignment.js";
import { Core } from "../character/stats/Core.js";
import { Gear } from "../items/Gear.js";
import { Items } from "../items/Items.js";
import type { EAction } from "./actions/EAction.js";

export class Enemy
{
	public name = "";
	/** Roster name this enemy was scaled from (bosses get display names). */
	public baseName = "";
	public type: Enemy.EnemyType;
	/** Package-private in Java; public here (no package visibility in TS). */
	public alignment: Alignment;
	public hp = 0;
	public maxHp = 0;
	public hitDie = "";
	public ac = 0;
	public xp = 0;
	/** Bonus on the d20 attack roll against the character's AC. */
	public attackBonus = 2;
	/**
	 * Town NPCs: combat drops no random loot. Their possessions and
	 * store are looted by the town code only if they actually die, so
	 * defusing or fleeing never duplicates anything.
	 */
	public fixedLoot = false;
	/** Ability modifier added to weapon damage (town NPCs; dungeon enemies 0). */
	public damageBonus = 0;
	/** Rogue sneak attack: bonus dice on the first landed hit, then spent. */
	public sneakAttackDice: string | null = null;
	/** Paladin divine smite: bonus radiant dice, smitesLeft times. */
	public smiteDice: string | null = null;
	public smitesLeft = 0;
	/**
	 * Paladin lay on hands pool remaining (same 5 x level rule as
	 * players). Erika spends at most 10 of it per fight -- merciful
	 * AI, documented in docs/BALANCE.md -- and the pool persists in
	 * the town save across fights until she rests.
	 */
	public layOnHandsPool = 0;
	public layOnHandsUsed = false;
	public greaterSmitesLeft = 0;
	/** NPC AI restraint: at most one smite per fight, pool persists. */
	public smiteUsedThisFight = false;
	/** NPC class abilities (see game/npc/NpcSheet); null/false for monsters. */
	public npcClass: string | null = null;
	public smiteNecrotic = false;
	public canRage = false;
	public rageActive = false;
	public secondWindDice: string | null = null;
	public secondWindUsed = false;
	public canFlurry = false;
	public flurryUsed = false;
	public knownSpells: string[] = [];
	public cantripName: string | null = null;
	public cantripDice: string | null = null;
	public healSpellDice: string | null = null;
	public spellAttackBonus = 2;
	public spellUses = 0;
	/**
	 * 0.5.0 tiers: first floor this roster enemy appears on. Its
	 * authored stats are its debut-floor stats; EnemyFactory scales
	 * by depth past debut, so old roster (minFloor 1) scales exactly
	 * as before. Derived from the roster on reconstruct, never saved.
	 */
	public minFloor = 1;
	/** Loot richness 0 (kobold) .. 5 (dragon); see RandomizeInventory. */
	public lootTier = 0;
	/** HP regained at the start of its combat turn (troll: 3). */
	public regenPerTurn = 0;
	public stats: Core;
	public speed = 30;
	public actions: EAction[];
	public inventory: Inventory;

	constructor(name: string, type: Enemy.EnemyType, alignment: Alignment, hp: string,
		ac: number, xp: number, stats: number[], speed: number, inventory: Inventory,
		actions: EAction[]);
	constructor(name: string, type: Enemy.EnemyType, alignment: Alignment, hp: string,
		ac: number, xp: number, stats: Core, speed: number, inventory: Inventory,
		actions: EAction[]);
	constructor(name: string, type: Enemy.EnemyType, alignment: Alignment, hp: string,
		ac: number, xp: number, stats: number[] | Core, speed: number,
		inventory: Inventory, actions: EAction[])
	{
		this.name = name;
		this.baseName = name;
		this.type = type;
		this.alignment = alignment;
		this.hitDie = hp;
		// Faithful to Java: constructing an enemy rolls its hit
		// points from the global Rng (the Enemies roster rolls at
		// class-load time; copy() rolls too and then overwrites).
		while (this.hp < 1)
		{
			this.hp = Rng.roll(this.hitDie);
		}
		this.ac = ac;
		this.xp = xp;
		this.stats = Array.isArray(stats) ? new Core(stats) : stats;
		this.speed = speed;
		this.inventory = inventory;
		this.actions = actions;
	}

	copy(): Enemy
	{
		const copied = new Enemy(this.name, this.type, this.alignment, this.hitDie, this.ac,
			this.xp, this.stats.copy(), this.speed, this.inventory.copy(), this.actions);
		copied.baseName = this.baseName;
		copied.hp = this.hp;
		copied.maxHp = this.maxHp;
		copied.attackBonus = this.attackBonus;
		copied.damageBonus = this.damageBonus;
		copied.fixedLoot = this.fixedLoot;
		copied.sneakAttackDice = this.sneakAttackDice;
		copied.smiteDice = this.smiteDice;
		copied.smitesLeft = this.smitesLeft;
		copied.greaterSmitesLeft = this.greaterSmitesLeft;
		copied.layOnHandsPool = this.layOnHandsPool;
		copied.npcClass = this.npcClass;
		copied.smiteNecrotic = this.smiteNecrotic;
		copied.canRage = this.canRage;
		copied.secondWindDice = this.secondWindDice;
		copied.secondWindUsed = this.secondWindUsed;
		copied.canFlurry = this.canFlurry;
		copied.knownSpells = [...this.knownSpells];
		copied.cantripName = this.cantripName;
		copied.cantripDice = this.cantripDice;
		copied.healSpellDice = this.healSpellDice;
		copied.spellAttackBonus = this.spellAttackBonus;
		copied.spellUses = this.spellUses;
		copied.minFloor = this.minFloor;
		copied.lootTier = this.lootTier;
		copied.regenPerTurn = this.regenPerTurn;
		return copied;
	}

	/**
	 * Roll this enemy's drops. An enemy carries exactly one weapon
	 * (its single action), and that weapon may drop; the rest is
	 * coin and the odd potion. Bosses keep their guaranteed loot,
	 * which is already in the inventory before this is called.
	 */
	RandomizeInventory(): void
	{
		const base = this.baseName === null ? this.name : this.baseName;
		if (base.toLowerCase() === "treasure chest")
		{
			this.inventory.platinum += Rng.nextInt(1);
			this.inventory.gold += Rng.nextInt(10);
			this.inventory.electrum += Rng.nextInt(10);
			this.inventory.silver += Rng.nextInt(200);
			this.inventory.copper += Rng.nextInt(300);
			this.inventory.items.push(
				Items.ITEMS[Rng.nextInt(Items.ITEMS.length)].copy());
		} else
		{
			// Coin by loot tier. Tiers 0-1 are the pre-0.5.0 amounts
			// (kobold/goblin, hobgoblin/gnoll) unchanged; deeper
			// tiers pay for the harder fight. Exact coins, never
			// condensed, same as everywhere else.
			switch (this.lootTier)
			{
			case 0:
				this.inventory.electrum += Rng.nextInt(3);
				this.inventory.silver += Rng.nextInt(50);
				this.inventory.copper += Rng.nextInt(100);
				break;
			case 1:
				this.inventory.electrum += Rng.nextInt(6);
				this.inventory.silver += Rng.nextInt(200);
				this.inventory.copper += Rng.nextInt(300);
				break;
			case 2:
				this.inventory.gold += Rng.nextInt(8);
				this.inventory.electrum += Rng.nextInt(10);
				this.inventory.silver += Rng.nextInt(200);
				this.inventory.copper += Rng.nextInt(200);
				break;
			case 3:
				this.inventory.gold += Rng.nextInt(20);
				this.inventory.electrum += Rng.nextInt(15);
				this.inventory.silver += Rng.nextInt(300);
				this.inventory.copper += Rng.nextInt(100);
				break;
			case 4:
				this.inventory.platinum += Rng.nextInt(2);
				this.inventory.gold += Rng.nextInt(40);
				this.inventory.electrum += Rng.nextInt(20);
				this.inventory.silver += Rng.nextInt(300);
				break;
			default:
				this.inventory.platinum += Rng.nextInt(4);
				this.inventory.gold += Rng.nextInt(80);
				this.inventory.electrum += Rng.nextInt(30);
				this.inventory.silver += Rng.nextInt(400);
				break;
			}
		}
		// The one weapon it was actually wielding may drop.
		if (this.actions.length > 0 && Rng.nextInt(100) < 35)
		{
			const weapon = Items.byName(this.actions[0].name);
			if (weapon !== null && weapon.name.length > 0)
			{
				this.inventory.items.push(weapon.copy());
			}
		}

		if (Rng.nextInt(100) < 40)
		{
			// Potion tier follows loot tier; tiers 0-2 keep the
			// lesser potion they always dropped.
			const potion = this.lootTier >= 5 ? Items.POTION_OF_HEALING
				: this.lootTier >= 3 ? Items.SMALL_POTION_OF_HEALING
				: Items.LESSER_POTION_OF_HEALING;
			this.inventory.items.push(potion.copy());
		}

		// Adventuring gear drops: what a delver-eater had in its
		// pockets. Tier 1-2 misc/consumables (food, light, tools,
		// thrown vials); the deep stuff stays in loot/vendor pools.
		if (Rng.nextInt(100) < 30)
		{
			const pool = Gear.lootGear(this.lootTier <= 1 ? 2 : 3).filter(def => def.kind !== "weapon");
			const def = pool[Rng.nextInt(pool.length)];
			const item = Items.byName(def.name);
			if (item !== null)
			{
				this.inventory.items.push(item.copy());
			}
		}
	}

	toString(): string
	{
		return this.name;
	}
}

export namespace Enemy
{
	export const EnemyType = {
		SHAPECHANGER: "SHAPECHANGER",
		GOBLINOID: "GOBLINOID",
		KOBOLD: "KOBOLD",
		GNOLL: "GNOLL",
		HUMANOID: "HUMANOID",
		UNDEAD: "UNDEAD",
		BEAST: "BEAST",
		GIANT: "GIANT",
		MONSTROSITY: "MONSTROSITY",
		DRAGON: "DRAGON",
		OOZE: "OOZE",
	} as const;
	export type EnemyType = (typeof EnemyType)[keyof typeof EnemyType];
}
