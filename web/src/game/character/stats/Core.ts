import { Rng } from "../../../util/Rng.js";
import type { Character } from "../Character.js";

export class Core
{
	public character: Character | null = null;
	public STATS: string[] = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom",
		"Charisma"];
	public strength = 0;
	public dexterity = 0;
	public constitution = 0;
	public intelligence = 0;
	public wisdom = 0;
	public charisma = 0;
	public initiative = 0;

	constructor(character: Character);
	constructor(arr: number[]);
	constructor(strength: number, dexterity: number, constitution: number, intelligence: number,
		wisdom: number, charisma: number);
	constructor(first: Character | number[] | number, dexterity?: number, constitution?: number,
		intelligence?: number, wisdom?: number, charisma?: number)
	{
		if (Array.isArray(first))
		{
			this.strength = first[0];
			this.dexterity = first[1];
			this.constitution = first[2];
			this.intelligence = first[3];
			this.wisdom = first[4];
			this.charisma = first[5];
		} else if (typeof first === "number")
		{
			this.strength = first;
			this.dexterity = dexterity!;
			this.constitution = constitution!;
			this.intelligence = intelligence!;
			this.wisdom = wisdom!;
			this.charisma = charisma!;
		} else
		{
			this.character = first;
		}
	}

	public copy(): Core
	{
		return new Core(this.strength, this.dexterity, this.constitution, this.intelligence,
			this.wisdom, this.charisma);
	}

	public GetInitiative(): number
	{
		const dex = this.GetDexterityMod();
		this.initiative = Rng.roll("d20") + dex;
		return this.initiative;
	}

	public GetAttackRoll(): number
	{
		const str = this.GetStrengthMod();
		return this.character == null ? Rng.roll("d20") + str
			: Rng.roll("d20") + str + this.character.CalculateProficiency();
	}

	public GetStrengthMod(): number
	{
		return this.GetMod(this.strength);
	}

	public GetDexterityMod(): number
	{
		return this.GetMod(this.dexterity);
	}

	public GetConstitutionMod(): number
	{
		return this.GetMod(this.constitution);
	}

	public GetIntelligenceMod(): number
	{
		return this.GetMod(this.intelligence);
	}

	public GetWisdomMod(): number
	{
		return this.GetMod(this.wisdom);
	}

	public GetCharismaMod(): number
	{
		return this.GetMod(this.charisma);
	}

	private GetMod(level: number): number
	{
		switch (level)
		{
		case 1:
			return -5;
		case 2:
		case 3:
			return -4;
		case 4:
		case 5:
			return -3;
		case 6:
		case 7:
			return -2;
		case 8:
		case 9:
			return -1;
		case 10:
		case 11:
			return 0;
		case 12:
		case 13:
			return 1;
		case 14:
		case 15:
			return 2;
		case 16:
		case 17:
			return 3;
		case 18:
		case 19:
			return 4;
		case 20:
		case 21:
			return 5;
		case 22:
		case 23:
			return 6;
		case 24:
		case 25:
			return 7;
		case 26:
		case 27:
			return 8;
		case 28:
		case 29:
			return 9;
		case 30:
			return 10;
		default:
			return 0;
		}
	}
}
