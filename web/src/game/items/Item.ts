export class Item
{
	public name: string;
	public value: number;
	/** Java float; stored float32-rounded. */
	public weight: number;

	constructor(name: string, value: number, weight: number)
	{
		this.name = name;
		this.value = value;
		this.weight = Math.fround(weight);
	}

	copy(): Item
	{
		return new Item(this.name, this.value, this.weight);
	}

	toString(): string
	{
		return this.name;
	}
}
