import type { JavaRandom } from "../../util/JavaRandom.js";

export class Die
{
	public size = 0;
	public count = 0;
	public multiplication = 0;
	public division = 0;
	public addition = 0;
	public subtraction = 0;
	public last_roll = 0;
	public last_total = 0;

	constructor();
	constructor(size: number, count: number, multiplication: number, division: number,
		addition: number, subtraction: number);
	constructor(size?: number, count?: number, multiplication?: number, division?: number,
		addition?: number, subtraction?: number)
	{
		if (size !== undefined)
		{
			this.size = size;
			this.count = count ?? 0;
			this.multiplication = multiplication ?? 0;
			this.division = division ?? 0;
			this.addition = addition ?? 0;
			this.subtraction = subtraction ?? 0;
		}
	}

	/** Individual faces from the most recent roll. */
	public last_faces: number[] = [];

	/** Returns {raw roll total, modified total}. */
	Roll(random: JavaRandom): [number, number]
	{
		let rolls = 0;
		let number = 0;
		this.last_faces = [];

		for (let i = 0; i < this.count; i++)
		{
			number = 1 + random.nextInt(this.size);
			this.last_faces.push(number);
			rolls += number;
		}

		let total = rolls;

		if (this.multiplication > 1)
		{
			// Original behavior: only the last die rolled is multiplied.
			total = number * this.multiplication;
		}

		if (this.division > 1)
		{
			// Java int division truncates toward zero.
			total = Math.trunc(total / this.division);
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
		return [rolls, total];
	}

	toString(): string
	{
		return `Die Params: ${this.count}d${this.size}*${this.multiplication}/${this.division}+${this.addition}-${this.subtraction} Last Roll: ${this.last_roll} Last Total: ${this.last_total}`;
	}
}
