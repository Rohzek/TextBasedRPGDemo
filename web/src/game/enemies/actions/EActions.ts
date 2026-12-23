import { Weapon } from "../../items/Weapon.js";
import { EAction } from "./EAction.js";

export class EActions
{
	static readonly ACID: EAction = new EAction("Acid", "1d8", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.POISON, 5, 1);
	static readonly BITE: EAction = new EAction("Bite", "1d4+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly BITE_MIMIC: EAction = new EAction("Bite", "1d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5,
				1);
	static readonly DAGGER: EAction = new EAction("Dagger", "1d4+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5,
				1);
	static readonly LONGSWORD: EAction = new EAction("Longsword", "1d8+1", EAction.ActionType.MELEE_WEAPON_ATTACK,
				Weapon.DamageType.SLASHING, 5, 1);
	static readonly LONG_BOW: EAction = new EAction("Longbow", "1d8+1", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING,
				150, 1);
	static readonly PSEUDOPOD: EAction = new EAction("Pseudopod", "1d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK,
				Weapon.DamageType.BLUDGEONING, 5, 1);
	static readonly SCIMITAR: EAction = new EAction("Scimitar", "1d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING,
				5, 1);
	static readonly SHORT_BOW: EAction = new EAction("Short Bow", "1d6+2", EAction.ActionType.RANGED_WEAPON_ATTACK,
				Weapon.DamageType.PIERCING, 80, 1);
	static readonly SLING: EAction = new EAction("Sling", "1d4+2", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING,
				30, 1);
	static readonly SPEAR: EAction = new EAction("Spear", "1d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly SPEAR_RANGED: EAction = new EAction("Spear", "1d6+2", EAction.ActionType.RANGED_WEAPON_ATTACK,
				Weapon.DamageType.PIERCING, 20, 1);
	static readonly ACTIONS: EAction[] = [EActions.ACID, EActions.BITE, EActions.BITE_MIMIC, EActions.DAGGER, EActions.LONGSWORD, EActions.LONG_BOW, EActions.PSEUDOPOD, EActions.SCIMITAR, EActions.SHORT_BOW, EActions.SLING, EActions.SPEAR,
				EActions.SPEAR_RANGED];

	private constructor()
	{
	}
}
