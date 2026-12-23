export class Item
{
	public name: string;
	public value: number;
	/** Java float; stored float32-rounded. */
	public weight: number;
	/**
	 * Remaining charges for charge-based gear (Healer's Kit, Chalk,
	 * Waterskin, Tinderbox); undefined for everything else.
	 * Persisted per-instance in the .char/run save (Save/Load);
	 * name-only stores hand back a fresh full-charge copy.
	 */
	public charges?: number;

	constructor(name: string, value: number, weight: number, charges?: number)
	{
		this.name = name;
		this.value = value;
		this.weight = Math.fround(weight);
		this.charges = charges;
	}

	copy(): Item
	{
		return new Item(this.name, this.value, this.weight, this.charges);
	}

	toString(): string
	{
		return this.name;
	}
}
