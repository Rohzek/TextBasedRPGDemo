import type { JavaRandom } from "../../util/JavaRandom.js";
import { Die } from "./Die.js";

/**
 * Parses and rolls dice notation: "d20", "2d6", "2d6-2", "1d8+3",
 * and the original's multiplication/division forms like "2d6*2".
 * Draws from a JavaRandom so seeded rolls match the Java game.
 */
export class Dice
{
	private readonly random: JavaRandom;

	constructor(random: JavaRandom)
	{
		this.random = random;
	}

	Roll(input: string): number;
	Roll(input: string, number: number): Die[];
	Roll(input: string, number?: number): number | Die[]
	{
		if (number === undefined)
		{
			const die = Dice.Convert(input);
			const numbers = die.Roll(this.random);
			return numbers[1];
		}
		const dice: Die[] = [];
		for (const part of input.split(/\s+/))
		{
			dice.push(Dice.Convert(part));
		}

		for (const die of dice)
		{
			die.Roll(this.random);
		}

		return dice;
	}

	/** Roll once, keeping individual faces for the dice popup. */
	RollDetailed(input: string): { faces: number[]; raw: number; total: number; count: number; size: number }
	{
		const die = Dice.Convert(input);
		const [raw, total] = die.Roll(this.random);
		return { faces: [...die.last_faces], raw, total, count: die.count, size: die.size };
	}

	/** Parse count/size without rolling (popup shows the die first). */
	static Shape(input: string): { count: number; size: number }
	{
		const die = Dice.Convert(input);
		return { count: die.count, size: die.size };
	}

	private static Convert(input: string): Die
	{
		const count = Dice.findInt(input, /\d+[dD]/g, 1);
		const size = Dice.findInt(input, /[dD]\d+/g, 1);
		const addition = Dice.findInt(input, /\+\d+/g, 0);
		const subtraction = Dice.findInt(input, /-\d+/g, 0);
		const multiplication = Dice.findInt(input, /\*\d+/g, 0);
		const division = Dice.findInt(input, /\/\d+/g, 1);
		return new Die(size, count, multiplication, division, addition, subtraction);
	}

	/** Last number matched by the pattern, ignoring its non-digit characters. */
	private static findInt(input: string, regex: RegExp, defaultValue: number): number
	{
		let value = defaultValue;
		for (const match of input.matchAll(regex))
		{
			value = parseInt(match[0].replace(/[^0-9]/g, ""), 10);
		}
		return value;
	}
}
