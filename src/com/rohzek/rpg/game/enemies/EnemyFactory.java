package com.rohzek.rpg.game.enemies;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import com.rohzek.rpg.game.dice.Dice;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Items;

/**
 * Which enemies live on which floor, and how they scale with depth.
 * Base stats in {@link Enemies} never change; scaling is applied to a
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
public final class EnemyFactory
{
	private EnemyFactory()
	{
	}

	/** Weighted pool for a floor: {enemy, weight} pairs. */
	private static List<Object[]> poolForFloor(int floor)
	{
		List<Object[]> pool = new ArrayList<>();
		if (floor <= 1)
		{
			pool.add(new Object[] { Enemies.KOBOLD, 55 });
			pool.add(new Object[] { Enemies.GOBLIN, 35 });
			pool.add(new Object[] { Enemies.HOBGOBLIN, 10 });
		} else if (floor == 2)
		{
			pool.add(new Object[] { Enemies.KOBOLD, 35 });
			pool.add(new Object[] { Enemies.GOBLIN, 40 });
			pool.add(new Object[] { Enemies.HOBGOBLIN, 20 });
			pool.add(new Object[] { Enemies.GNOLL, 5 });
		} else if (floor == 3)
		{
			pool.add(new Object[] { Enemies.KOBOLD, 15 });
			pool.add(new Object[] { Enemies.GOBLIN, 35 });
			pool.add(new Object[] { Enemies.HOBGOBLIN, 35 });
			pool.add(new Object[] { Enemies.GNOLL, 15 });
		} else
		{
			pool.add(new Object[] { Enemies.GOBLIN, 20 });
			pool.add(new Object[] { Enemies.HOBGOBLIN, 40 });
			pool.add(new Object[] { Enemies.GNOLL, 40 });
		}
		return pool;
	}

	public static Enemy randomEnemy(int floor, Random random)
	{
		List<Object[]> pool = poolForFloor(floor);
		int totalWeight = 0;
		for (Object[] entry : pool)
		{
			totalWeight += (Integer) entry[1];
		}
		int pick = random.nextInt(totalWeight);
		for (Object[] entry : pool)
		{
			pick -= (Integer) entry[1];
			if (pick < 0)
			{
				return scaled((Enemy) entry[0], floor, false, random);
			}
		}
		return scaled(Enemies.KOBOLD, floor, false, random);
	}

	/** A mimic for chest features, scaled to the floor. */
	public static Enemy mimic(int floor, Random random)
	{
		return scaled(Enemies.MIMIC, floor, false, random);
	}

	private static final String[][] BOSSES =
	{
			{ "Hobgoblin", "Gribnak, Hobgoblin Warlord" },
			{ "Gnoll", "Mawra the Gnoll Matriarch" },
			{ "Hobgoblin", "Captain Vess, Hobgoblin Tyrant" },
			{ "Gnoll", "Old Fang, Gnoll Packlord" },
			{ "Treasure Chest", "The Hoard That Bites" },
	};

	public static Enemy boss(int floor, Random random)
	{
		String[] boss = BOSSES[Math.min(floor - 1, BOSSES.length - 1)];
		Enemy base = Enemies.GNOLL;
		for (Enemy candidate : Enemies.ENEMIES)
		{
			if (candidate.name.equals(boss[0]))
			{
				base = candidate;
			}
		}
		Enemy scaled = scaled(base, floor, true, random);
		scaled.name = boss[1];
		return scaled;
	}

	/**
	 * A floor-scaled copy with exactly one weapon. Hit points and the
	 * weapon pick use the caller's Random so dungeon generation stays
	 * reproducible from its seed.
	 */
	public static Enemy scaled(Enemy base, int floor, boolean boss, Random random)
	{
		Enemy enemy = base.copy();
		Dice dice = new Dice(random);
		// One weapon per enemy.
		EAction weapon = base.actions.get(random.nextInt(base.actions.size())).copy();
		enemy.actions = new ArrayList<>(List.of(weapon));
		enemy.attackBonus = base.attackBonus + (floor - 1) / 2 + (boss ? 1 : 0);
		int hp = 0;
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
			int damageBonus = (floor - 1) / 2;
			if (damageBonus > 0)
			{
				weapon.hit = addBonus(weapon.hit, damageBonus);
			}
			// Guaranteed good loot on top of the usual random drops.
			enemy.inventory.gold += 15 + random.nextInt(16) + floor * 5;
			enemy.inventory.items.add(guaranteedBossLoot(floor, random).copy());
		} else if (base == Enemies.MIMIC)
		{
			// The roster mimic (9d8+18) is a chest-shaped death
			// sentence; in the dungeon it's a scary surprise, not a
			// guaranteed kill. Still the toughest regular on a floor.
			hp = 10 + floor * 2 + dice.Roll("1d8");
			enemy.xp = base.xp;
			int damageBonus = (floor - 1) / 3;
			if (damageBonus > 0)
			{
				weapon.hit = addBonus(weapon.hit, damageBonus);
			}
		} else
		{
			hp = hp + (floor - 1) * 3;
			enemy.ac = base.ac + Math.min(2, (floor - 1) / 2);
			enemy.xp = (int) Math.round(base.xp * (1.0 + 0.5 * (floor - 1)));
			int damageBonus = (floor - 1) / 3;
			if (damageBonus > 0)
			{
				weapon.hit = addBonus(weapon.hit, damageBonus);
			}
		}
		enemy.hp = hp;
		return enemy;
	}

	private static com.rohzek.rpg.game.items.Item guaranteedBossLoot(int floor, Random random)
	{
		if (floor >= 3)
		{
			return random.nextBoolean() ? Items.byName("Longsword+1") : Items.byName("Iron Breastplate");
		}
		if (floor == 2)
		{
			return random.nextBoolean() ? Items.LONGSWORD : Items.byName("Studded Leather Breastplate");
		}
		return random.nextBoolean() ? Items.SHORTSWORD : Items.LEATHER_BREASTPLATE;
	}

	/** Add a flat bonus to a damage die, e.g. 1d8+1 -> 1d8+3. */
	static String addBonus(String notation, int bonus)
	{
		java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("^(.*?)([+-]\\d+)?$")
				.matcher(notation.trim());
		if (!matcher.matches())
		{
			return notation;
		}
		String dicePart = matcher.group(1);
		int existing = matcher.group(2) == null ? 0 : Integer.parseInt(matcher.group(2));
		int total = existing + bonus;
		return dicePart + (total >= 0 ? "+" + total : "" + total);
	}
}
