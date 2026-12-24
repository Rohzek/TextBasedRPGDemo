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

	/**
	 * Effective AC bonus when equipped (0.6.0 shield tiers):
	 * the catalog armorClass IS the effective bonus -- no hidden
	 * halving. Bucklers are wooden +1 / leather +2 / iron +3,
	 * each larger size +1 more (heater 2/3/4, kite 3/4/5,
	 * greatshield 4/5/6: the top size is compressed, diminishing
	 * returns on bulk). Ben's +N refinement is already included
	 * in armorClass, so a +3 shield is +3 effective over plain.
	 * Ali's elemental enchants are weapons-only; shields cannot
	 * be enchanted.
	 */
	public effectiveAc(): number
	{
		return this.armorClass;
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
