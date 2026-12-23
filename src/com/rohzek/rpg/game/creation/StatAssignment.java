package com.rohzek.rpg.game.creation;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.rohzek.rpg.util.Rng;

/**
 * Player-chosen ability scores at character creation. NPCs never use
 * this; they stay randomly rolled.
 *
 * The rolled array uses the game's original dice -- one straight d20
 * per score, the same roll classic mode has always made -- so choosing
 * where the numbers go is the only change, not stronger dice. (5e's
 * 4d6-drop-lowest averages about 1.7 points higher per score; switching
 * to it would be quiet power creep, so it is left as Erika's call.)
 */
public final class StatAssignment
{
	public static final String[] STATS = { "strength", "dexterity", "constitution", "intelligence", "wisdom",
			"charisma" };
	public static final String[] SHORT = { "STR", "DEX", "CON", "INT", "WIS", "CHA" };
	public static final int[] STANDARD_ARRAY = { 15, 14, 13, 12, 10, 8 };
	public static final int POINT_BUY_BUDGET = 27;

	private StatAssignment()
	{
	}

	/** Six straight d20s, the game's original stat roll. */
	public static List<Integer> rollArray()
	{
		List<Integer> scores = new ArrayList<>();
		for (int i = 0; i < 6; i++)
		{
			scores.add(Rng.roll("d20"));
		}
		return scores;
	}

	public static List<Integer> standardArray()
	{
		List<Integer> scores = new ArrayList<>();
		for (int score : STANDARD_ARRAY)
		{
			scores.add(score);
		}
		return scores;
	}

	/** 5e point-buy cost of a score from 8 to 15; -1 outside that range. */
	public static int pointBuyCost(int score)
	{
		switch (score)
		{
		case 8: return 0;
		case 9: return 1;
		case 10: return 2;
		case 11: return 3;
		case 12: return 4;
		case 13: return 5;
		case 14: return 7;
		case 15: return 9;
		default: return -1;
		}
	}

	public static int pointBuyTotal(int[] scores)
	{
		int total = 0;
		for (int score : scores)
		{
			int cost = pointBuyCost(score);
			if (cost < 0)
			{
				return -1;
			}
			total += cost;
		}
		return total;
	}

	public static boolean pointBuyValid(int[] scores)
	{
		int total = pointBuyTotal(scores);
		return total >= 0 && total <= POINT_BUY_BUDGET;
	}

	/** Index of a stat by full name, abbreviation, or 1-6; -1 if unknown. */
	public static int statIndex(String text)
	{
		if (text == null)
		{
			return -1;
		}
		String t = text.trim().toLowerCase(java.util.Locale.ROOT);
		for (int i = 0; i < STATS.length; i++)
		{
			if (t.equals(STATS[i]) || t.equals(SHORT[i].toLowerCase(java.util.Locale.ROOT))
					|| t.equals(String.valueOf(i + 1)))
			{
				return i;
			}
		}
		return -1;
	}

	/**
	 * Sensible placement for a class: highest scores into its primary
	 * ability, then Constitution, then Dexterity, then the rest.
	 * Returns stat name -> score, consuming the array exactly.
	 */
	public static Map<String, Integer> autoAssign(String className, List<Integer> scores)
	{
		List<Integer> sorted = new ArrayList<>(scores);
		sorted.sort((a, b) -> Integer.compare(b, a));
		int[] priority = priorityFor(className);
		Map<String, Integer> result = new LinkedHashMap<>();
		for (int rank = 0; rank < 6; rank++)
		{
			result.put(STATS[priority[rank]], sorted.get(rank));
		}
		// Present in canonical stat order.
		Map<String, Integer> ordered = new LinkedHashMap<>();
		for (String stat : STATS)
		{
			ordered.put(stat, result.get(stat));
		}
		return ordered;
	}

	/** Stat indices in priority order for a class. */
	public static int[] priorityFor(String className)
	{
		// STR DEX CON INT WIS CHA = 0 1 2 3 4 5
		switch (className == null ? "" : className)
		{
		case "Barbarian": return new int[] { 0, 2, 1, 4, 5, 3 };
		case "Bard": return new int[] { 5, 1, 2, 4, 3, 0 };
		case "Cleric": return new int[] { 4, 2, 0, 5, 1, 3 };
		case "Druid": return new int[] { 4, 2, 1, 3, 5, 0 };
		case "Fighter": return new int[] { 0, 2, 1, 4, 3, 5 };
		case "Monk": return new int[] { 1, 4, 2, 0, 5, 3 };
		case "Paladin": return new int[] { 0, 5, 2, 4, 1, 3 };
		case "Ranger": return new int[] { 1, 4, 2, 0, 3, 5 };
		case "Rogue": return new int[] { 1, 2, 5, 3, 4, 0 };
		case "Sorcerer": return new int[] { 5, 2, 1, 4, 3, 0 };
		case "Warlock": return new int[] { 5, 2, 1, 4, 3, 0 };
		case "Wizard": return new int[] { 3, 2, 1, 4, 5, 0 };
		default: return new int[] { 0, 1, 2, 3, 4, 5 };
		}
	}

	public static String modifierText(int score)
	{
		int mod = (int) Math.floor((score - 10) / 2.0);
		return (mod >= 0 ? "+" : "") + mod;
	}

	public static String describeArray(List<Integer> scores)
	{
		StringBuilder text = new StringBuilder();
		for (int i = 0; i < scores.size(); i++)
		{
			if (i > 0)
			{
				text.append(", ");
			}
			text.append(scores.get(i)).append(" (").append(modifierText(scores.get(i))).append(')');
		}
		return text.toString();
	}

	/** True when the assignment uses each array score exactly once. */
	public static boolean consumesExactly(Map<String, Integer> assignment, List<Integer> scores)
	{
		if (assignment.size() != 6)
		{
			return false;
		}
		List<Integer> used = new ArrayList<>(assignment.values());
		List<Integer> expected = new ArrayList<>(scores);
		used.sort(Integer::compareTo);
		expected.sort(Integer::compareTo);
		return used.equals(expected) && assignment.keySet().containsAll(Arrays.asList(STATS));
	}
}
