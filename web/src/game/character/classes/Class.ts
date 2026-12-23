import type { Alignment } from "../alignment/Alignment.js";
import type { God } from "../religion/God.js";
import type { IClass } from "./IClass.js";

export class Class implements IClass
{
	private name: string;
	private description: string;
	private alignment: Alignment | null = null;
	private god: God | null = null;
	private hitDice: string;
	private baseHP: number;
	private manaDice: string;
	private baseMP: number;

	constructor(name: string, hd: string, base: number, md: string, basem: number,
		description: string)
	{
		this.name = name;
		this.hitDice = hd;
		this.baseHP = base;
		this.manaDice = md;
		this.baseMP = basem;
		this.description = description;
	}

	copy(): Class
	{
		return new Class(this.name, this.hitDice, this.baseHP, this.manaDice, this.baseMP,
			this.description);
	}

	getName(): string
	{
		return this.name;
	}

	getHitDice(): string
	{
		return this.hitDice;
	}

	getManaDice(): string
	{
		return this.manaDice;
	}

	getBaseHP(): number
	{
		return this.baseHP;
	}

	getBaseMP(): number
	{
		return this.baseMP;
	}

	getDescription(): string
	{
		return this.description;
	}

	getGod(): God | null
	{
		return this.god;
	}

	getAlignment(): Alignment | null
	{
		return this.alignment;
	}

	setDescription(description: string): void
	{
		this.description = description;
	}

	setGod(god: God | null): void
	{
		this.god = god;
	}

	setAlignment(alignment: Alignment | null): void
	{
		this.alignment = alignment;
	}

	toString(): string
	{
		return this.getName();
	}
}
