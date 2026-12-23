export class Trait
{
	public name: string;
	public description: string;

	constructor(name: string, description: string)
	{
		this.name = name;
		this.description = description;
	}

	copy(): Trait
	{
		return new Trait(this.name, this.description);
	}

	toString(): string
	{
		return this.name;
	}
}
