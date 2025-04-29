package com.rohzek.rpg.game.character;

import java.util.ArrayList;
import java.util.List;

import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;

@SuppressWarnings({ "unchecked", "rawtypes" })
public class Inventory
{
	public int platinum = 0;
	public int gold = 0;
	public int silver = 0;
	public int copper = 0;
	public List<Item> items = new ArrayList();
	public Item main_hand;
	public Item off_hand;
	public List<Armor> armor;

	public Inventory()
	{
		this.main_hand = Items.NOTHING;
		this.off_hand = Items.NOTHING;
		this.armor = new ArrayList();
	}

	public Inventory(int pp, int gp, int sp, int cp, List<Item> items)
	{
		this.main_hand = Items.NOTHING;
		this.off_hand = Items.NOTHING;
		this.armor = new ArrayList();
		this.platinum = pp;
		this.gold = gp;
		this.silver = sp;
		this.copper = cp;
		this.items = items;
	}

	public Inventory(int pp, int gp, int sp, int cp, List<Item> items, Item main_hand, Item off_hand, List<Armor> armor)
	{
		this.main_hand = Items.NOTHING;
		this.off_hand = Items.NOTHING;
		this.armor = new ArrayList();
		this.platinum = pp;
		this.gold = gp;
		this.silver = sp;
		this.copper = cp;
		this.items = items;
		this.main_hand = main_hand;
		this.off_hand = off_hand;
		this.armor = armor;
	}

	public Inventory copy()
	{
		return new Inventory(this.platinum, this.gold, this.silver, this.copper, this.items, this.main_hand,
				this.off_hand, this.armor);
	}

	public void EquipMainHand()
	{
	}

	public void EquipOffHand()
	{
	}

	public void EquipArmor()
	{
	}
}
