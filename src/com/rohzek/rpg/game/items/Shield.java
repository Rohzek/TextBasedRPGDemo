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

	public static enum ShieldMaterial
	{
		IRON, LEATHER, WOODEN;
	}
}
