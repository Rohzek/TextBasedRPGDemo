package com.rohzek.rpg.game.character.health;

public class Health
{
	public int current = 0;
	public int max = 0;

	public Health()
	{
	}

	public Health(int current, int max)
	{
		this.current = current;
		this.max = max;
	}

	public Health copy()
	{
		return new Health(this.current, this.max);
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
