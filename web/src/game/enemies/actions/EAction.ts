import type { Weapon } from "../../items/Weapon.js";

export class EAction
{
	public name: string;
	public hit: string;
	public type: EAction.ActionType;
	/** Package-private in Java; public here (no package visibility in TS). */
	public damageType: Weapon.DamageType;
	public reach: number;
	public targetCount: number;

	constructor(name: string, hit: string, type: EAction.ActionType,
		dtype: Weapon.DamageType, reach: number, targets: number)
	{
		this.name = name;
		this.hit = hit;
		this.type = type;
		this.damageType = dtype;
		this.reach = reach;
		this.targetCount = targets;
	}

	copy(): EAction
	{
		return new EAction(this.name, this.hit, this.type, this.damageType, this.reach,
			this.targetCount);
	}

	toString(): string
	{
		return this.name;
	}
}

export namespace EAction
{
	export const ActionType = {
		MELEE_WEAPON_ATTACK: "MELEE_WEAPON_ATTACK",
		RANGED_WEAPON_ATTACK: "RANGED_WEAPON_ATTACK",
	} as const;
	export type ActionType = (typeof ActionType)[keyof typeof ActionType];
}
