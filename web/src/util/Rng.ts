import { Dice } from "../game/dice/Dice.js";
import { JavaRandom } from "./JavaRandom.js";

/**
 * Single home for randomness.
 *
 * Everything used to reach into static fields on RPGGame, which had to be
 * initialized in exactly the right order (the enemy table rolls hit points
 * in its static initializer). Rng initializes itself, can be seeded for
 * reproducible runs and tests (`--seed` / `?seed=`), and is the one place
 * the TypeScript port mirrors for identical dice behavior: the underlying
 * generator is an exact java.util.Random replication (see JavaRandom).
 *
 * Note the Rng <-> Dice import cycle is runtime-safe: Dice only uses
 * JavaRandom, and Rng constructs its Dice at module init from a
 * JavaRandom, never the other way around.
 */
export class Rng
{
	private static _random = new JavaRandom();
	private static _dice = new Dice(Rng._random);

	private constructor()
	{
	}

	static seed(seed: number | bigint): void
	{
		Rng.setRandom(new JavaRandom(seed));
	}

	static setRandom(newRandom: JavaRandom): void
	{
		Rng._random = newRandom;
		Rng._dice = new Dice(Rng._random);
	}

	static random(): JavaRandom
	{
		return Rng._random;
	}

	static dice(): Dice
	{
		return Rng._dice;
	}

	static nextInt(bound: number): number
	{
		return Rng._random.nextInt(bound);
	}

	/** Roll dice notation like "d20", "2d6-2", or "1d8+3". */
	static roll(notation: string): number
	{
		return Rng._dice.Roll(notation);
	}

	static rollDetailed(notation: string)
	{
		return Rng._dice.RollDetailed(notation);
	}
}
