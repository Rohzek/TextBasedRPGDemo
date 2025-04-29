package com.rohzek.rpg.game.dice;

import com.rohzek.rpg.RPGGame;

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

	public Die(int si, int c, int m, int d, int a, int su)
	{
		this.size = si;
		this.count = c;
		this.multiplication = m;
		this.division = d;
		this.addition = a;
		this.subtraction = su;
	}

	public int[] Roll()
	{
		int[] results = new int[2];
		int rolls = 0;
		int number = 0;
		int total = 0;

		for (int i = 0; i < this.count; ++i)
		{
			number = 1 + RPGGame.random.nextInt(this.size);
			rolls += number;
		}

		total = rolls;
		
		if (this.multiplication > 1)
		{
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

		results[0] = rolls;
		results[1] = total;
		this.last_roll = rolls;
		this.last_total = total;
		return results;
	}

	public String toString()
	{
		return String.format("Die Params: %sd%s*%s/%s+%s-%s Last Roll: %s Last Total: %s", this.count, this.size,
				this.multiplication, this.division, this.addition, this.subtraction, this.last_roll, this.last_total);
	}
}
