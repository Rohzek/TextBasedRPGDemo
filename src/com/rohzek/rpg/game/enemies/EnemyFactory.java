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
 * copy: more hit points, a little more AC, more XP, and (deeper down)
 * a bonus on their action hit dice. Bosses are named, much tougher
 * variants with guaranteed loot.
 *
 * Balance context: enemy hit dice are rolled against the character's AC
 * and the roll is also the damage, so a floor-1 kobold (1d4+2, max 6)
 * can essentially never hit even an unarmored character (AC 10+Dex).
 * Danger ramps through hit points, AC (harder for the player to hit),
 * and boss action dice that can actually reach a geared character's AC.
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
	 * A floor-scaled copy. Hit points are rolled with the caller's Random
	 * so dungeon generation stays reproducible from its seed.
	 */
	public static Enemy scaled(Enemy base, int floor, boolean boss, Random random)
	{
		Enemy enemy = base.copy();
		Dice dice = new Dice(random);
		int hp = 0;
		while (hp < 1)
		{
			hp = dice.Roll(enemy.hitDie);
		}
		if (boss)
		{
			// Beatable with basic gear + potions on floor 1, tankier deeper.
			hp = hp + 10 + floor * 4;
			enemy.ac = Math.min(base.ac + 1, 14 + floor);
			enemy.xp = base.xp * 3;
			enemy.actions = scaledActions(base.actions, 2 + floor / 2);
			// Guaranteed good loot on top of the usual random drops.
			enemy.inventory.gold += 15 + random.nextInt(16) + floor * 5;
			enemy.inventory.items.add(guaranteedBossLoot(floor, random).copy());
		} else
		{
			hp = hp + (floor - 1) * 3;
			enemy.ac = base.ac + Math.min(3, (floor - 1) / 2);
			enemy.xp = (int) Math.round(base.xp * (1.0 + 0.5 * (floor - 1)));
			int actionBonus = (floor - 1) / 2;
			if (actionBonus > 0)
			{
				enemy.actions = scaledActions(base.actions, actionBonus);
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

	/** Add a flat bonus to each action's hit dice, e.g. 1d8+1 -> 1d8+3. */
	static List<EAction> scaledActions(List<EAction> actions, int bonus)
	{
		List<EAction> scaled = new ArrayList<>();
		for (EAction action : actions)
		{
			EAction copy = action.copy();
			copy.hit = addBonus(action.hit, bonus);
			scaled.add(copy);
		}
		return scaled;
	}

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
