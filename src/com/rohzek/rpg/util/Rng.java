package com.rohzek.rpg.util;

import java.util.Random;

import com.rohzek.rpg.game.dice.Dice;

/**
 * Single home for randomness.
 *
 * Everything used to reach into static fields on RPGGame, which had to be
 * initialized in exactly the right order (the enemy table rolls hit points
 * in its static initializer). Rng initializes itself, can be seeded for
 * reproducible runs and tests ({@code --seed}, a number or a word via
 * {@link SeedHash}), and is the one place the TypeScript port needs to
 * mirror for identical dice behavior.
 */
public final class Rng
{
	private static Random random = new Random();
	private static Dice dice = new Dice(random);

	private Rng()
	{
	}

	public static void seed(long seed)
	{
		setRandom(new Random(seed));
	}

	public static void setRandom(Random newRandom)
	{
		random = newRandom;
		dice = new Dice(random);
	}

	public static Random random()
	{
		return random;
	}

	public static Dice dice()
	{
		return dice;
	}

	public static int nextInt(int bound)
	{
		return random.nextInt(bound);
	}

	/** Roll dice notation like "d20", "2d6-2", or "1d8+3". */
	public static int roll(String notation)
	{
		return dice.Roll(notation);
	}
}
