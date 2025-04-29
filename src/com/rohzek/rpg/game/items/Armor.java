package com.rohzek.rpg.game.items;

public class Armor extends Item
{
	public int armorClass;
	public Armor.ArmorMaterial material;
	public Armor.ArmorSlot slot;

	public Armor(String name, double value, float weight, int ac, Armor.ArmorMaterial material, Armor.ArmorSlot slot)
	{
		super(name, value, weight);
		this.armorClass = ac;
		this.material = material;
		this.slot = slot;
	}

	public static enum ArmorMaterial
	{
		LEATHER, LEATHER_STUDDED, IRON;
	}

	public static enum ArmorSlot
	{
		HEAD, SHOULDERS, CHEST, ARMS, WRISTS, HANDS, LEGS, FEET;
	}
}
