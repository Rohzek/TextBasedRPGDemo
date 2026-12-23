export class God
{
	public name: string;
	public title: string;

	constructor(name: string, title: string)
	{
		this.name = name;
		this.title = title;
	}

	copy(): God
	{
		return new God(this.name, this.title);
	}

	toString(): string
	{
		return this.name;
	}
}
