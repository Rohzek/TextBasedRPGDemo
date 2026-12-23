export class Alignment
{
	public name: string;
	public label: string;
	public description: string;

	constructor(name: string, label: string, description: string)
	{
		this.name = name;
		this.label = label;
		this.description = description;
	}

	copy(): Alignment
	{
		return new Alignment(this.name, this.label, this.description);
	}

	toString(): string
	{
		return this.name;
	}
}
