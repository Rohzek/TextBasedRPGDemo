import { Rng } from "../../util/Rng.js";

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
export class StatAssignment
{
	public static readonly STATS: string[] = ["strength", "dexterity", "constitution",
		"intelligence", "wisdom", "charisma"];
	public static readonly SHORT: string[] = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
	public static readonly STANDARD_ARRAY: number[] = [15, 14, 13, 12, 10, 8];
	public static readonly POINT_BUY_BUDGET = 27;

	private constructor()
	{
	}

	/** Six straight d20s, the game's original stat roll. */
	public static rollArray(): number[]
	{
		const scores: number[] = [];
		for (let i = 0; i < 6; i++)
		{
			scores.push(Rng.roll("d20"));
		}
		return scores;
	}

	public static standardArray(): number[]
	{
		const scores: number[] = [];
		for (const score of StatAssignment.STANDARD_ARRAY)
		{
			scores.push(score);
		}
		return scores;
	}

	/** 5e point-buy cost of a score from 8 to 15; -1 outside that range. */
	public static pointBuyCost(score: number): number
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

	public static pointBuyTotal(scores: number[]): number
	{
		let total = 0;
		for (const score of scores)
		{
			const cost = StatAssignment.pointBuyCost(score);
			if (cost < 0)
			{
				return -1;
			}
			total += cost;
		}
		return total;
	}

	public static pointBuyValid(scores: number[]): boolean
	{
		const total = StatAssignment.pointBuyTotal(scores);
		return total >= 0 && total <= StatAssignment.POINT_BUY_BUDGET;
	}

	/** Index of a stat by full name, abbreviation, or 1-6; -1 if unknown. */
	public static statIndex(text: string | null): number
	{
		if (text == null)
		{
			return -1;
		}
		const t = text.trim().toLowerCase();
		for (let i = 0; i < StatAssignment.STATS.length; i++)
		{
			if (t === StatAssignment.STATS[i] || t === StatAssignment.SHORT[i].toLowerCase()
				|| t === String(i + 1))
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
	public static autoAssign(className: string, scores: number[]): Map<string, number>
	{
		const sorted = [...scores].sort((a, b) => b - a);
		const priority = StatAssignment.priorityFor(className);
		const result = new Map<string, number>();
		for (let rank = 0; rank < 6; rank++)
		{
			result.set(StatAssignment.STATS[priority[rank]], sorted[rank]);
		}
		// Present in canonical stat order.
		const ordered = new Map<string, number>();
		for (const stat of StatAssignment.STATS)
		{
			ordered.set(stat, result.get(stat)!);
		}
		return ordered;
	}

	/** Stat indices in priority order for a class. */
	public static priorityFor(className: string | null): number[]
	{
		// STR DEX CON INT WIS CHA = 0 1 2 3 4 5
		switch (className == null ? "" : className)
		{
		case "Barbarian": return [0, 2, 1, 4, 5, 3];
		case "Bard": return [5, 1, 2, 4, 3, 0];
		case "Cleric": return [4, 2, 0, 5, 1, 3];
		case "Druid": return [4, 2, 1, 3, 5, 0];
		case "Fighter": return [0, 2, 1, 4, 3, 5];
		case "Monk": return [1, 4, 2, 0, 5, 3];
		case "Paladin": return [0, 5, 2, 4, 1, 3];
		case "Ranger": return [1, 4, 2, 0, 3, 5];
		case "Rogue": return [1, 2, 5, 3, 4, 0];
		case "Sorcerer": return [5, 2, 1, 4, 3, 0];
		case "Warlock": return [5, 2, 1, 4, 3, 0];
		case "Wizard": return [3, 2, 1, 4, 5, 0];
		default: return [0, 1, 2, 3, 4, 5];
		}
	}

	public static modifierText(score: number): string
	{
		const mod = Math.floor((score - 10) / 2.0);
		return (mod >= 0 ? "+" : "") + mod;
	}

	public static describeArray(scores: number[]): string
	{
		let text = "";
		for (let i = 0; i < scores.length; i++)
		{
			if (i > 0)
			{
				text += ", ";
			}
			text += scores[i] + " (" + StatAssignment.modifierText(scores[i]) + ")";
		}
		return text;
	}

	/** True when the assignment uses each array score exactly once. */
	public static consumesExactly(assignment: Map<string, number>, scores: number[]): boolean
	{
		if (assignment.size !== 6)
		{
			return false;
		}
		const used = [...assignment.values()].sort((a, b) => a - b);
		const expected = [...scores].sort((a, b) => a - b);
		return used.length === expected.length
			&& used.every((score, i) => score === expected[i])
			&& StatAssignment.STATS.every((stat) => assignment.has(stat));
	}
}
