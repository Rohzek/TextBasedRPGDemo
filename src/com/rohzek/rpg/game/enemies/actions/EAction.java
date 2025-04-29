package com.rohzek.rpg.game.enemies.actions;

import com.rohzek.rpg.game.items.Weapon;

public class EAction
{
	public String name;
	public String hit;
	public EAction.ActionType type;
	Weapon.DamageType damageType;
	public int reach;
	public int targetCount;

	public EAction(String name, String hit, EAction.ActionType type, Weapon.DamageType dtype, int reach, int targets)
	{
		this.name = name;
		this.hit = hit;
		this.type = type;
		this.damageType = dtype;
		this.reach = reach;
		this.targetCount = targets;
	}

	public EAction copy()
	{
		return new EAction(this.name, this.hit, this.type, this.damageType, this.reach, this.targetCount);
	}

	public String toString()
	{
		return this.name;
	}

	public static enum ActionType
	{
		MELEE_WEAPON_ATTACK, RANGED_WEAPON_ATTACK;
	}
}
