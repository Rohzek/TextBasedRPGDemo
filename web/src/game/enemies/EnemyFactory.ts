import type { JavaRandom } from "../../util/JavaRandom.js";
import { Dice } from "../dice/Dice.js";
import type { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Enemies } from "./Enemies.js";
import type { Enemy } from "./Enemy.js";

/**
 * Which enemies live on which floor, and how they scale with depth.
 * Base stats in Enemies never change; scaling is applied to a copy.
 *
 * 0.5.0 tiers: each roster enemy has a debut floor (minFloor) where
 * its authored stats apply as-is. Scaling is by depth PAST debut
 * (floor - minFloor): +3 HP, +1 attack per two depths, +1 AC per
 * two depths (max +2), +1 damage per three depths, XP x(1 + depth/2).
 * The old roster debuts on floor 1, so its scaling is identical to
 * the pre-0.5.0 formulas at every floor, and the floor-1 pool and
 * boss are unchanged. Bosses are named, authored per floor (table
 * below), with guaranteed loot.
 *
 * Every enemy instance carries exactly ONE weapon, picked from its
 * roster actions at spawn. Balance: combat should be HARD (see
 * docs/BALANCE.md); enemies roll d20 + attackBonus vs AC, then deal
 * their action die as damage, mirroring the player.
 */
export class EnemyFactory
{
	private constructor()
	{
	}

	/**
	 * Weighted pool for a floor, weights sum to 100. Public so
	 * tests/docs can inspect tiers without sampling. Floor 1 is the
	 * pre-0.5.0 pool verbatim.
	 */
	static poolForFloor(floor: number): [Enemy, number][]
	{
		if (floor <= 1)
		{
			return [[Enemies.KOBOLD, 55], [Enemies.GOBLIN, 35],
				[Enemies.HOBGOBLIN, 10]];
		}
		if (floor === 2)
		{
			return [[Enemies.KOBOLD, 20], [Enemies.GOBLIN, 25],
				[Enemies.HOBGOBLIN, 15], [Enemies.GNOLL, 5],
				[Enemies.BANDIT, 10], [Enemies.SKELETON, 10],
				[Enemies.ZOMBIE, 5], [Enemies.ORC, 5],
				[Enemies.GIANT_SPIDER, 5]];
		}
		if (floor === 3)
		{
			return [[Enemies.KOBOLD, 5], [Enemies.GOBLIN, 10],
				[Enemies.HOBGOBLIN, 15], [Enemies.GNOLL, 10],
				[Enemies.SKELETON, 10], [Enemies.ZOMBIE, 5],
				[Enemies.ORC, 10], [Enemies.GIANT_SPIDER, 5],
				[Enemies.BUGBEAR, 10], [Enemies.GHOUL, 10],
				[Enemies.OGRE, 5], [Enemies.GELATINOUS_CUBE, 5]];
		}
		if (floor === 4)
		{
			return [[Enemies.HOBGOBLIN, 10], [Enemies.GNOLL, 10],
				[Enemies.SKELETON, 5], [Enemies.ORC, 5],
				[Enemies.BUGBEAR, 10], [Enemies.GHOUL, 10],
				[Enemies.OGRE, 10], [Enemies.GELATINOUS_CUBE, 5],
				[Enemies.WIGHT, 10], [Enemies.OWLBEAR, 10],
				[Enemies.MINOTAUR, 10], [Enemies.MANTICORE, 5]];
		}
		if (floor === 5)
		{
			return [[Enemies.BUGBEAR, 5], [Enemies.OGRE, 10],
				[Enemies.GELATINOUS_CUBE, 5], [Enemies.WIGHT, 15],
				[Enemies.OWLBEAR, 15], [Enemies.MINOTAUR, 15],
				[Enemies.MANTICORE, 15], [Enemies.TROLL, 15],
				[Enemies.HILL_GIANT, 5]];
		}
		if (floor === 6)
		{
			return [[Enemies.OGRE, 5], [Enemies.GELATINOUS_CUBE, 5],
				[Enemies.WIGHT, 10], [Enemies.OWLBEAR, 10],
				[Enemies.MINOTAUR, 10], [Enemies.MANTICORE, 10],
				[Enemies.TROLL, 15], [Enemies.HILL_GIANT, 10],
				[Enemies.WRAITH, 10], [Enemies.CHIMERA, 5],
				[Enemies.YOUNG_RED_DRAGON, 10]];
		}
		if (floor === 7)
		{
			return [[Enemies.WIGHT, 10], [Enemies.OWLBEAR, 10],
				[Enemies.MINOTAUR, 10], [Enemies.MANTICORE, 10],
				[Enemies.TROLL, 10], [Enemies.HILL_GIANT, 10],
				[Enemies.WRAITH, 15], [Enemies.CHIMERA, 15],
				[Enemies.YOUNG_RED_DRAGON, 10]];
		}
		// Floor 8+: the deep mix; depth scaling keeps raising stats.
		return [[Enemies.WIGHT, 5], [Enemies.OWLBEAR, 5],
			[Enemies.MINOTAUR, 10], [Enemies.MANTICORE, 5],
			[Enemies.TROLL, 10], [Enemies.HILL_GIANT, 10],
			[Enemies.WRAITH, 15], [Enemies.CHIMERA, 15],
			[Enemies.YOUNG_RED_DRAGON, 25]];
	}

	static randomEnemy(floor: number, random: JavaRandom): Enemy
	{
		const pool = EnemyFactory.poolForFloor(floor);
		let totalWeight = 0;
		for (const entry of pool)
		{
			totalWeight += entry[1];
		}
		let pick = random.nextInt(totalWeight);
		for (const entry of pool)
		{
			pick -= entry[1];
			if (pick < 0)
			{
				return EnemyFactory.scaled(entry[0], floor, false, random);
			}
		}
		return EnemyFactory.scaled(Enemies.KOBOLD, floor, false, random);
	}

	/** A mimic for chest features, scaled to the floor. */
	static mimic(floor: number, random: JavaRandom): Enemy
	{
		return EnemyFactory.scaled(Enemies.MIMIC, floor, false, random);
	}

	/**
	 * Boss per floor: [base name, display name, flat HP, HP die, AC,
	 * XP]. Floors 1-2 are the pre-0.5.0 bosses with identical stats
	 * (HP 10 + 3*floor + 1d6, AC min(roster, 13 + floor), XP x3).
	 * Deeper bosses are authored, not formula-scaled off a regular.
	 * Past floor 7 the dragon continues, +10 HP / +500 XP per floor.
	 */
	private static readonly BOSSES: [string, string, number, string, number, number][] =
	[
		["Hobgoblin", "Gribnak, Hobgoblin Warlord", 13, "1d6", 14, 300],
		["Gnoll", "Mawra the Gnoll Matriarch", 16, "1d6", 15, 300],
		["Ogre", "Brog the Ogre Chieftain", 34, "1d8", 12, 900],
		["Owlbear", "Old Scarfeather, Owlbear Matriarch", 48, "1d10", 14, 1400],
		["Troll", "Gharzug the Troll King", 52, "1d10", 15, 2200],
		["Wraith", "The Pale Prior, Wraith", 58, "1d10", 14, 3600],
		["Young Red Dragon", "Vexalia, Young Red Dragon", 72, "1d10", 18, 4600],
	];

	/** Display name of a floor's boss (docs/tests; no RNG consumed). */
	static bossNameForFloor(floor: number): string
	{
		const boss = EnemyFactory.BOSSES[
			Math.min(Math.max(floor, 1) - 1, EnemyFactory.BOSSES.length - 1)];
		return boss[1];
	}

	static boss(floor: number, random: JavaRandom): Enemy
	{
		const boss = EnemyFactory.BOSSES[
			Math.min(Math.max(floor, 1) - 1, EnemyFactory.BOSSES.length - 1)];
		const base = Enemies.byBaseName(boss[0]) ?? Enemies.GNOLL;
		const scaled = EnemyFactory.scaled(base, floor, true, random);
		scaled.name = boss[1];
		return scaled;
	}

	/**
	 * A floor-scaled copy with exactly one weapon. Hit points and the
	 * weapon pick use the caller's Random so dungeon generation stays
	 * reproducible from its seed.
	 */
	static scaled(base: Enemy, floor: number, boss: boolean, random: JavaRandom): Enemy
	{
		const enemy = base.copy();
		const dice = new Dice(random);
		// One weapon per enemy.
		const weapon = base.actions[random.nextInt(base.actions.length)].copy();
		enemy.actions = [weapon];
		// Depth past debut. Old roster debuts floor 1, so depth is
		// floor - 1: the old formulas exactly.
		const depth = Math.max(0, floor - base.minFloor);
		enemy.attackBonus = base.attackBonus + Math.trunc(depth / 2) + (boss ? 1 : 0);
		let hp = 0;
		while (hp < 1)
		{
			hp = dice.Roll(enemy.hitDie);
		}
		if (boss)
		{
			const table = EnemyFactory.BOSSES[
				Math.min(Math.max(floor, 1) - 1, EnemyFactory.BOSSES.length - 1)];
			const extraFloors = Math.max(0, floor - EnemyFactory.BOSSES.length);
			hp = table[2] + dice.Roll(table[3]) + extraFloors * 10;
			enemy.ac = table[4];
			enemy.xp = table[5] + extraFloors * 500;
			const damageBonus = Math.trunc(depth / 2);
			if (damageBonus > 0)
			{
				weapon.hit = EnemyFactory.addBonus(weapon.hit, damageBonus);
			}
			// Guaranteed good loot on top of the usual random drops.
			enemy.inventory.gold += 15 + random.nextInt(16) + floor * 5;
			enemy.inventory.items.push(
				EnemyFactory.guaranteedBossLoot(floor, random).copy());
		} else if (base === Enemies.MIMIC)
		{
			// Roster mimic (9d8+18) scaled down: a scary surprise,
			// not a guaranteed kill. XP grows with depth now (was
			// flat 450 at every floor).
			hp = 10 + floor * 2 + dice.Roll("1d8");
			enemy.xp = Math.floor(base.xp * (1.0 + 0.25 * depth) + 0.5);
			const damageBonus = Math.trunc(depth / 3);
			if (damageBonus > 0)
			{
				weapon.hit = EnemyFactory.addBonus(weapon.hit, damageBonus);
			}
		} else
		{
			hp = hp + depth * 3;
			enemy.ac = base.ac + Math.min(2, Math.trunc(depth / 2));
			// Java Math.round(double): floor(x + 0.5).
			enemy.xp = Math.floor(base.xp * (1.0 + 0.5 * depth) + 0.5);
			const damageBonus = Math.trunc(depth / 3);
			if (damageBonus > 0)
			{
				weapon.hit = EnemyFactory.addBonus(weapon.hit, damageBonus);
			}
		}
		enemy.hp = hp;
		enemy.maxHp = hp;
		return enemy;
	}

	private static guaranteedBossLoot(floor: number, random: JavaRandom): Item
	{
		if (floor >= 7)
		{
			return (random.nextBoolean() ? Items.byName("Greatsword+3")
				: Items.byName("Longsword+3")) as Item;
		}
		if (floor >= 5)
		{
			return (random.nextBoolean() ? Items.byName("Greatsword+2")
				: Items.byName("Longsword+2")) as Item;
		}
		if (floor === 4)
		{
			return (random.nextBoolean() ? Items.byName("Longsword+2")
				: Items.byName("Iron Breastplate")) as Item;
		}
		if (floor === 3)
		{
			return (random.nextBoolean() ? Items.byName("Longsword+1")
				: Items.byName("Iron Breastplate")) as Item;
		}
		if (floor === 2)
		{
			return random.nextBoolean() ? Items.LONGSWORD
				: Items.byName("Studded Leather Breastplate") as Item;
		}
		return random.nextBoolean() ? Items.SHORTSWORD : Items.LEATHER_BREASTPLATE;
	}

	/** Add a flat bonus to a damage die, e.g. 1d8+1 -> 1d8+3. */
	static addBonus(notation: string, bonus: number): string
	{
		const matcher = /^(.*?)([+-]\d+)?$/.exec(notation.trim());
		if (matcher === null)
		{
			return notation;
		}
		const dicePart = matcher[1];
		const existing = matcher[2] === undefined ? 0 : parseInt(matcher[2], 10);
		const total = existing + bonus;
		return dicePart + (total >= 0 ? "+" + total : "" + total);
	}
}
