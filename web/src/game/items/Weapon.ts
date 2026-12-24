import { Item } from "./Item.js";

export class Weapon extends Item
{
	public damage: string;
	public handedness: number;
	public offhand: boolean;
	public type: Weapon.DamageType;
	/** Package-private in Java; public here (no package visibility in TS). */
	public enchantment: Weapon.Enchantment;

	constructor(name: string, value: number, weight: number, damage: string,
		type: Weapon.DamageType, enchantment: Weapon.Enchantment, handedness: number,
		offhand: boolean)
	{
		super(name, value, weight);
		this.damage = damage;
		this.type = type;
		this.enchantment = enchantment;
		this.handedness = handedness;
		this.offhand = offhand;
	}

	override copy(): Weapon
	{
		return new Weapon(this.name, this.value, this.weight, this.damage, this.type,
			this.enchantment, this.handedness, this.offhand);
	}
}

export namespace Weapon
{
	export const DamageType = {
		NONE: "NONE",
		BLUDGEONING: "BLUDGEONING",
		PIERCING: "PIERCING",
		POISON: "POISON",
		FIRE: "FIRE",
		COLD: "COLD",
		LIGHTNING: "LIGHTNING",
		ACID: "ACID",
		SLASHING: "SLASHING",
	} as const;
	export type DamageType = (typeof DamageType)[keyof typeof DamageType];

	export const Enchantment = {
		NONE: "NONE",
		FLAMING: "FLAMING",
		FROST: "FROST",
		STORM: "STORM",
		ACID: "ACID",
	} as const;
	export type Enchantment = (typeof Enchantment)[keyof typeof Enchantment];
}
