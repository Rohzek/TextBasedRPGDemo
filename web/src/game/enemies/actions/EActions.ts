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
	// 0.5.0 tiers (docs/BALANCE.md). Names matching a catalog weapon
	// (Items.byName) can drop as loot; natural weapons cannot, by
	// design. Damage types are flavor only in Combat; acid/necrotic
	// map to POISON, the closest existing type.
	static readonly SHORTSWORD: EAction = new EAction("Shortsword", "1d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly SCIMITAR_BANDIT: EAction = new EAction("Scimitar", "1d6+1", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly LIGHT_CROSSBOW: EAction = new EAction("Light Crossbow", "1d8+1", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 80, 1);
	static readonly SLAM: EAction = new EAction("Slam", "1d6+1", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING, 5, 1);
	static readonly GREATAXE_ORC: EAction = new EAction("Greataxe", "1d12+3", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly JAVELIN_ORC: EAction = new EAction("Javelin", "1d6+3", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 30, 1);
	static readonly BITE_SPIDER: EAction = new EAction("Bite", "1d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.POISON, 5, 1);
	static readonly MORNINGSTAR: EAction = new EAction("Morningstar", "2d8+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly JAVELIN_BUGBEAR: EAction = new EAction("Javelin", "1d6+2", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 30, 1);
	static readonly CLAWS_GHOUL: EAction = new EAction("Claws", "2d4+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly BITE_GHOUL: EAction = new EAction("Bite", "2d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly GREATCLUB_OGRE: EAction = new EAction("Greatclub", "2d8+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING, 5, 1);
	static readonly JAVELIN_OGRE: EAction = new EAction("Javelin", "1d8+4", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 30, 1);
	static readonly PSEUDOPOD_CUBE: EAction = new EAction("Pseudopod", "2d6+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.POISON, 5, 1);
	static readonly LONGSWORD_WIGHT: EAction = new EAction("Longsword", "1d8+2", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly LONG_BOW_WIGHT: EAction = new EAction("Longbow", "1d8+2", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 150, 1);
	static readonly BEAK: EAction = new EAction("Beak", "1d10+5", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly CLAWS_OWLBEAR: EAction = new EAction("Claws", "2d8+5", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly GREATAXE_MINOTAUR: EAction = new EAction("Greataxe", "1d12+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly GORE: EAction = new EAction("Gore", "2d8+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly TAIL_SPIKES: EAction = new EAction("Tail Spikes", "1d8+3", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 100, 1);
	static readonly BITE_MANTICORE: EAction = new EAction("Bite", "1d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly CLAWS_TROLL: EAction = new EAction("Claws", "2d6+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly BITE_TROLL: EAction = new EAction("Bite", "1d6+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly GREATCLUB_GIANT: EAction = new EAction("Greatclub", "2d8+5", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING, 10, 1);
	static readonly ROCK: EAction = new EAction("Rock", "2d6+5", EAction.ActionType.RANGED_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING, 60, 1);
	static readonly LIFE_DRAIN: EAction = new EAction("Life Drain", "2d8+3", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.POISON, 5, 1);
	static readonly BITE_CHIMERA: EAction = new EAction("Bite", "2d6+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 5, 1);
	static readonly RAM: EAction = new EAction("Ram", "2d6+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.BLUDGEONING, 5, 1);
	static readonly BITE_DRAGON: EAction = new EAction("Bite", "2d10+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.PIERCING, 10, 1);
	static readonly CLAWS_DRAGON: EAction = new EAction("Claws", "2d6+4", EAction.ActionType.MELEE_WEAPON_ATTACK, Weapon.DamageType.SLASHING, 5, 1);
	static readonly ACTIONS: EAction[] = [EActions.ACID, EActions.BITE, EActions.BITE_MIMIC, EActions.DAGGER, EActions.LONGSWORD, EActions.LONG_BOW, EActions.PSEUDOPOD, EActions.SCIMITAR, EActions.SHORT_BOW, EActions.SLING, EActions.SPEAR,
				EActions.SPEAR_RANGED, EActions.SHORTSWORD, EActions.SCIMITAR_BANDIT,
				EActions.LIGHT_CROSSBOW, EActions.SLAM, EActions.GREATAXE_ORC, EActions.JAVELIN_ORC,
				EActions.BITE_SPIDER, EActions.MORNINGSTAR, EActions.JAVELIN_BUGBEAR, EActions.CLAWS_GHOUL,
				EActions.BITE_GHOUL, EActions.GREATCLUB_OGRE, EActions.JAVELIN_OGRE,
				EActions.PSEUDOPOD_CUBE, EActions.LONGSWORD_WIGHT, EActions.LONG_BOW_WIGHT,
				EActions.BEAK, EActions.CLAWS_OWLBEAR, EActions.GREATAXE_MINOTAUR, EActions.GORE,
				EActions.TAIL_SPIKES, EActions.BITE_MANTICORE, EActions.CLAWS_TROLL, EActions.BITE_TROLL,
				EActions.GREATCLUB_GIANT, EActions.ROCK, EActions.LIFE_DRAIN, EActions.BITE_CHIMERA,
				EActions.RAM, EActions.BITE_DRAGON, EActions.CLAWS_DRAGON];

	private constructor()
	{
	}
}
