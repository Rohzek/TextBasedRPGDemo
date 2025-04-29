package com.rohzek.rpg.game.character.mana;

public class Mana
{
	public int current = 0;
	public int max = 0;

	public Mana()
	{
	}

	public Mana(int current, int max)
	{
		this.current = current;
		this.max = max;
	}

	public Mana copy()
	{
		return new Mana(this.current, this.max);
	}

	public int Restore(int gain)
	{
		this.current += gain;
		if (this.current > this.max)
		{
			this.current = this.max;
		}

		return this.current;
	}

	public int Remove(int loss)
	{
		this.current -= loss;
		if (this.current < 0)
		{
			this.current = 0;
		}

		return this.current;
	}
}
