export class Abilities
{
	public firstAid = 0;

	constructor(firstAid = 0)
	{
		this.firstAid = firstAid;
	}

	public Copy(): Abilities
	{
		return new Abilities(this.firstAid);
	}
}
