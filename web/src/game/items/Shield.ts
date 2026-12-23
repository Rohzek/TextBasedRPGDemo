import { Item } from "./Item.js";

export class Shield extends Item
{
	public type: Shield.ShieldMaterial;
	public armorClass: number;

	constructor(name: string, value: number, weight: number, type: Shield.ShieldMaterial,
		ac: number)
	{
		super(name, value, weight);
		this.type = type;
		this.armorClass = ac;
	}

	override copy(): Shield
	{
		return new Shield(this.name, this.value, this.weight, this.type, this.armorClass);
	}
}

export namespace Shield
{
	export const ShieldMaterial = {
		IRON: "IRON",
		LEATHER: "LEATHER",
		WOODEN: "WOODEN",
	} as const;
	export type ShieldMaterial = (typeof ShieldMaterial)[keyof typeof ShieldMaterial];
}
