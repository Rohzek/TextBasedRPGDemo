export class Health
{
	public current = 0;
	public max = 0;

	constructor(current = 0, max = 0)
	{
		this.current = current;
		this.max = max;
	}

	public copy(): Health
	{
		return new Health(this.current, this.max);
	}

	public Restore(gain: number): number
	{
		this.current += gain;
		if (this.current > this.max)
		{
			this.current = this.max;
		}

		return this.current;
	}

	public Remove(loss: number): number
	{
		this.current -= loss;
		if (this.current < 0)
		{
			this.current = 0;
		}

		return this.current;
	}
}
