import { Item } from "./Item.js";

export class Armor extends Item
{
	public armorClass: number;
	public material: Armor.ArmorMaterial;
	public slot: Armor.ArmorSlot;

	constructor(name: string, value: number, weight: number, ac: number,
		material: Armor.ArmorMaterial, slot: Armor.ArmorSlot)
	{
		super(name, value, weight);
		this.armorClass = ac;
		this.material = material;
		this.slot = slot;
	}

	override copy(): Armor
	{
		return new Armor(this.name, this.value, this.weight, this.armorClass, this.material,
			this.slot);
	}
}

export namespace Armor
{
	export const ArmorMaterial = {
		LEATHER: "LEATHER",
		LEATHER_STUDDED: "LEATHER_STUDDED",
		IRON: "IRON",
	} as const;
	export type ArmorMaterial = (typeof ArmorMaterial)[keyof typeof ArmorMaterial];

	export const ArmorSlot = {
		HEAD: "HEAD",
		SHOULDERS: "SHOULDERS",
		CHEST: "CHEST",
		ARMS: "ARMS",
		WRISTS: "WRISTS",
		HANDS: "HANDS",
		LEGS: "LEGS",
		FEET: "FEET",
	} as const;
	export type ArmorSlot = (typeof ArmorSlot)[keyof typeof ArmorSlot];
}
