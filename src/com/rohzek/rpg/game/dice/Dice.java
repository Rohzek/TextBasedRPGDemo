package com.rohzek.rpg.game.dice;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@SuppressWarnings({ "unchecked", "rawtypes" })
public class Dice
{
	public int Roll(String input)
	{
		Die die = Convert(input);
		int[] numbers = die.Roll();
		return numbers[1];
	}

	public List<Die> Roll(String input, int number)
	{
		String[] inputs = input.split("\\s+");
		List<Die> dice = new ArrayList();
		String[] var8 = inputs;
		int var7 = inputs.length;

		for (int var6 = 0; var6 < var7; ++var6)
		{
			String in = var8[var6];
			dice.add(Convert(in));
		}

		Iterator var10 = dice.iterator();

		while (var10.hasNext())
		{
			Die die = (Die) var10.next();
			die.Roll();
		}

		return dice;
	}

	private static Die Convert(String input)
	{
		Pattern patternCount = Pattern.compile("\\d+[dD]");
		Pattern patternSize = Pattern.compile("[dD]\\d+");
		Pattern patternAddition = Pattern.compile("\\+\\d+");
		Pattern patternSubtraction = Pattern.compile("\\-\\d+");
		Pattern patternMultiplication = Pattern.compile("\\*\\d+");
		Pattern patternDivision = Pattern.compile("\\/\\d+");
		int size = 1;
		int count = 1;
		int multiplication = 0;
		int division = 1;
		int addition = 0;
		int subtraction = 0;

		Matcher match;
		String result;
		for (match = patternCount.matcher(input); match.find(); count = Integer.parseInt(result))
		{
			result = match.group(0);
			result = result.toLowerCase().replaceAll("([a-z])", "");
		}

		for (match = patternSize.matcher(input); match.find(); size = Integer.parseInt(result))
		{
			result = match.group(0);
			result = result.toLowerCase().replaceAll("([a-z])", "");
		}

		for (match = patternAddition.matcher(input); match.find(); addition = Integer.parseInt(result))
		{
			result = match.group(0);
			result = result.replace("+", "");
		}

		for (match = patternSubtraction.matcher(input); match.find(); subtraction = Integer.parseInt(result))
		{
			result = match.group(0);
			result = result.replace("-", "");
		}

		for (match = patternMultiplication.matcher(input); match.find(); multiplication = Integer.parseInt(result))
		{
			result = match.group(0);
			result = result.replace("*", "");
		}

		for (match = patternDivision.matcher(input); match.find(); division = Integer.parseInt(result))
		{
			result = match.group(0);
			result = result.replace("/", "");
		}

		return new Die(size, count, multiplication, division, addition, subtraction);
	}
}
