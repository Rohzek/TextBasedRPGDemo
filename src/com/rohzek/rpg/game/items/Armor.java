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

	@Override
	public Armor copy()
	{
		return new Armor(this.name, this.value, this.weight, this.armorClass, this.material, this.slot);
	}

	public enum ArmorMaterial
	{
		LEATHER, LEATHER_STUDDED, IRON
	}

	public enum ArmorSlot
	{
		HEAD, SHOULDERS, CHEST, ARMS, WRISTS, HANDS, LEGS, FEET
	}
}
