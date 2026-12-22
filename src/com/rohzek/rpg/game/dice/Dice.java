package com.rohzek.rpg.game.dice;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parses and rolls dice notation: "d20", "2d6", "2d6-2", "1d8+3",
 * and the original's multiplication/division forms like "2d6*2".
 */
public class Dice
{
	private final Random random;

	public Dice(Random random)
	{
		this.random = random;
	}

	public int Roll(String input)
	{
		Die die = Convert(input);
		int[] numbers = die.Roll(random);
		return numbers[1];
	}

	public List<Die> Roll(String input, int number)
	{
		List<Die> dice = new ArrayList<>();
		for (String in : input.split("\\s+"))
		{
			dice.add(Convert(in));
		}

		for (Die die : dice)
		{
			die.Roll(random);
		}

		return dice;
	}

	private static Die Convert(String input)
	{
		int count = findInt(input, "\\d+[dD]", 1);
		int size = findInt(input, "[dD]\\d+", 1);
		int addition = findInt(input, "\\+\\d+", 0);
		int subtraction = findInt(input, "\\-\\d+", 0);
		int multiplication = findInt(input, "\\*\\d+", 0);
		int division = findInt(input, "\\/\\d+", 1);
		return new Die(size, count, multiplication, division, addition, subtraction);
	}

	/** Last number matched by the pattern, ignoring its non-digit characters. */
	private static int findInt(String input, String regex, int defaultValue)
	{
		int value = defaultValue;
		Matcher match = Pattern.compile(regex).matcher(input);
		while (match.find())
		{
			value = Integer.parseInt(match.group(0).replaceAll("[^0-9]", ""));
		}
		return value;
	}
}
