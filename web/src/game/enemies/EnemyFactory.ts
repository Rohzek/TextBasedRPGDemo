import type { JavaRandom } from "../../util/JavaRandom.js";
import { Dice } from "../dice/Dice.js";
import type { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Enemies } from "./Enemies.js";
import type { Enemy } from "./Enemy.js";

/**
 * Which enemies live on which floor, and how they scale with depth.
 * Base stats in Enemies never change; scaling is applied to a
 * copy: more hit points, a little more AC, more XP, a growing attack
 * bonus, and (deeper down) a bonus on damage dice. Bosses are named,
 * tougher variants with guaranteed loot.
 *
 * Every enemy instance carries exactly ONE weapon, picked from its
 * roster actions at spawn: a kobold has a sling or a dagger, never
 * both. Its attacks, the room description, and its loot all agree.
 *
 * Balance (Erika's playtest call: combat should be HARD, with
 * headroom for stronger gear/magic later -- see docs/BALANCE.md):
 * enemies roll d20 + attackBonus against AC and deal their action
 * die as damage, mirroring the player's attack. The old model
 * (damage die rolled against AC, roll = damage) made stacked armor
 * literally unhittable.
 */
export class EnemyFactory
{
	private constructor()
	{
	}

	/** Weighted pool for a floor: {enemy, weight} pairs. */
	private static poolForFloor(floor: number): [Enemy, number][]
	{
		const pool: [Enemy, number][] = [];
		if (floor <= 1)
		{
			pool.push([Enemies.KOBOLD, 55]);
			pool.push([Enemies.GOBLIN, 35]);
			pool.push([Enemies.HOBGOBLIN, 10]);
		} else if (floor === 2)
		{
			pool.push([Enemies.KOBOLD, 35]);
			pool.push([Enemies.GOBLIN, 40]);
			pool.push([Enemies.HOBGOBLIN, 20]);
			pool.push([Enemies.GNOLL, 5]);
		} else if (floor === 3)
		{
			pool.push([Enemies.KOBOLD, 15]);
			pool.push([Enemies.GOBLIN, 35]);
			pool.push([Enemies.HOBGOBLIN, 35]);
			pool.push([Enemies.GNOLL, 15]);
		} else
		{
			pool.push([Enemies.GOBLIN, 20]);
			pool.push([Enemies.HOBGOBLIN, 40]);
			pool.push([Enemies.GNOLL, 40]);
		}
		return pool;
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

	private static readonly BOSSES: string[][] =
	[
		["Hobgoblin", "Gribnak, Hobgoblin Warlord"],
		["Gnoll", "Mawra the Gnoll Matriarch"],
		["Hobgoblin", "Captain Vess, Hobgoblin Tyrant"],
		["Gnoll", "Old Fang, Gnoll Packlord"],
		["Treasure Chest", "The Hoard That Bites"],
	];

	static boss(floor: number, random: JavaRandom): Enemy
	{
		const boss = EnemyFactory.BOSSES[
			Math.min(floor - 1, EnemyFactory.BOSSES.length - 1)];
		let base = Enemies.GNOLL;
		for (const candidate of Enemies.ENEMIES)
		{
			if (candidate.name === boss[0])
			{
				base = candidate;
			}
		}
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
		// Java int division truncates toward zero.
		enemy.attackBonus = base.attackBonus + Math.trunc((floor - 1) / 2) + (boss ? 1 : 0);
		let hp = 0;
		while (hp < 1)
		{
			hp = dice.Roll(enemy.hitDie);
		}
		if (boss)
		{
			// Hard but beatable with modest gear + potions on floor 1
			// (simulated ~55%); deeper bosses grow HP/AC/attack.
			hp = 10 + floor * 3 + dice.Roll("1d6");
			enemy.ac = Math.min(base.ac, 13 + floor);
			enemy.xp = base.xp * 3;
			const damageBonus = Math.trunc((floor - 1) / 2);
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
			// The roster mimic (9d8+18) is a chest-shaped death
			// sentence; in the dungeon it's a scary surprise, not a
			// guaranteed kill. Still the toughest regular on a floor.
			hp = 10 + floor * 2 + dice.Roll("1d8");
			enemy.xp = base.xp;
			const damageBonus = Math.trunc((floor - 1) / 3);
			if (damageBonus > 0)
			{
				weapon.hit = EnemyFactory.addBonus(weapon.hit, damageBonus);
			}
		} else
		{
			hp = hp + (floor - 1) * 3;
			enemy.ac = base.ac + Math.min(2, Math.trunc((floor - 1) / 2));
			// Java Math.round(double): floor(x + 0.5).
			enemy.xp = Math.floor(base.xp * (1.0 + 0.5 * (floor - 1)) + 0.5);
			const damageBonus = Math.trunc((floor - 1) / 3);
			if (damageBonus > 0)
			{
				weapon.hit = EnemyFactory.addBonus(weapon.hit, damageBonus);
			}
		}
		enemy.hp = hp;
		return enemy;
	}

	private static guaranteedBossLoot(floor: number, random: JavaRandom): Item
	{
		if (floor >= 3)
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
