package com.rohzek.rpg.game.enemies.actions;

import java.util.Arrays;
import java.util.List;

import com.rohzek.rpg.game.items.Weapon;

public class EActions
{
	public static final EAction ACID;
	public static final EAction BITE;
	public static final EAction BITE_MIMIC;
	public static final EAction DAGGER;
	public static final EAction LONGSWORD;
	public static final EAction LONG_BOW;
	public static final EAction PSEUDOPOD;
	public static final EAction SCIMITAR;
	public static final EAction SHORT_BOW;
	public static final EAction SLING;
	public static final EAction SPEAR;
	public static final EAction SPEAR_RANGED;
	public static final List<EAction> ACTIONS;

	static
	{
		ACID = new EAction("Acid", "1d8", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.POISON, 5, 1);
		BITE = new EAction("Bite", "1d4+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
		BITE_MIMIC = new EAction("Bite", "1d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5,
				1);
		DAGGER = new EAction("Dagger", "1d4+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5,
				1);
		LONGSWORD = new EAction("Longsword", "1d8+1", EAction.ActionType.MELEE_WEAPON_ATTACK,
				Weapon.DamageType.SLASHING, 5, 1);
		LONG_BOW = new EAction("Longbow", "1d8+1", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING,
				150, 1);
		PSEUDOPOD = new EAction("Pseudopod", "1d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK,
				Weapon.DamageType.BLUDGEONING, 5, 1);
		SCIMITAR = new EAction("Scimitar", "1d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING,
				5, 1);
		SHORT_BOW = new EAction("Short Bow", "1d6+2", EAction.ActionType.RANGED_WEAPON_ATTACK,
				Weapon.DamageType.PIERCING, 80, 1);
		SLING = new EAction("Sling", "1d4+2", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING,
				30, 1);
		SPEAR = new EAction("Spear", "1d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
		SPEAR_RANGED = new EAction("Spear", "1d6+2", EAction.ActionType.RANGED_WEAPON_ATTACK,
				Weapon.DamageType.PIERCING, 20, 1);
		ACTIONS = Arrays.asList(ACID, BITE, BITE_MIMIC, DAGGER, LONGSWORD, LONG_BOW, PSEUDOPOD, SCIMITAR, SHORT_BOW, SLING, SPEAR,
				SPEAR_RANGED);
	}
}
