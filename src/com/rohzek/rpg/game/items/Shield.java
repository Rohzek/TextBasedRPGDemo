package com.rohzek.rpg.game.items;

public class Shield extends Item
{
	public Shield.ShieldMaterial type;
	public int armorClass;

	public Shield(String name, double value, float weight, Shield.ShieldMaterial type, int ac)
	{
		super(name, value, weight);
		this.type = type;
		this.armorClass = ac;
	}

	@Override
	public Shield copy()
	{
		return new Shield(this.name, this.value, this.weight, this.type, this.armorClass);
	}

	public enum ShieldMaterial
	{
		IRON, LEATHER, WOODEN
	}
}
