package com.rohzek.rpg.game.dice;

import java.util.Random;

public class Die
{
	public int size;
	public int count;
	public int multiplication;
	public int division;
	public int addition;
	public int subtraction;
	public int last_roll;
	public int last_total;

	public Die()
	{
	}

	public Die(int size, int count, int multiplication, int division, int addition, int subtraction)
	{
		this.size = size;
		this.count = count;
		this.multiplication = multiplication;
		this.division = division;
		this.addition = addition;
		this.subtraction = subtraction;
	}

	/** Returns {raw roll total, modified total}. */
	public int[] Roll(Random random)
	{
		int rolls = 0;
		int number = 0;

		for (int i = 0; i < this.count; i++)
		{
			number = 1 + random.nextInt(this.size);
			rolls += number;
		}

		int total = rolls;

		if (this.multiplication > 1)
		{
			// Original behavior: only the last die rolled is multiplied.
			total = number * this.multiplication;
		}

		if (this.division > 1)
		{
			total /= this.division;
		}

		if (this.addition > 0)
		{
			total += this.addition;
		}

		if (this.subtraction > 0)
		{
			total -= this.subtraction;
		}

		this.last_roll = rolls;
		this.last_total = total;
		return new int[] { rolls, total };
	}

	public String toString()
	{
		return String.format("Die Params: %sd%s*%s/%s+%s-%s Last Roll: %s Last Total: %s", this.count, this.size,
				this.multiplication, this.division, this.addition, this.subtraction, this.last_roll, this.last_total);
	}
}
