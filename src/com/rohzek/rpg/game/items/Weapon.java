package com.rohzek.rpg.game.items;

public class Weapon extends Item
{
	public String damage;
	public int handedness;
	public boolean offhand;
	public Weapon.DamageType type;
	Weapon.Enchantment enchantment;

	public Weapon(String name, double value, float weight, String damage, Weapon.DamageType type,
			Weapon.Enchantment enchantment, int handedness, boolean offhand)
	{
		super(name, value, weight);
		this.damage = damage;
		this.type = type;
		this.enchantment = enchantment;
		this.handedness = handedness;
		this.offhand = offhand;
	}

	@Override
	public Weapon copy()
	{
		return new Weapon(this.name, this.value, this.weight, this.damage, this.type, this.enchantment,
				this.handedness, this.offhand);
	}

	public enum DamageType
	{
		NONE, BLUDGEONING, PIERCING, POISON, SLASHING
	}

	public enum Enchantment
	{
		NONE
	}
}
