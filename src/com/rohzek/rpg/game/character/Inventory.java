package com.rohzek.rpg.game.character;

import java.util.ArrayList;
import java.util.List;

import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Shield;
import com.rohzek.rpg.game.items.Weapon;

/**
 * What a character carries and wears. {@code items} is the backpack;
 * {@code main_hand}, {@code off_hand}, and {@code armor} are equipped and
 * are NOT also in the backpack. Equipping moves an item from the backpack
 * into its slot (swapping whatever was there back), unequipping moves it
 * back. {@link Items#NOTHING} marks an empty hand.
 */
public class Inventory
{
	public int platinum = 0;
	public int gold = 0;
	public int electrum = 0;
	public int silver = 0;
	public int copper = 0;
	public List<Item> items = new ArrayList<>();
	public Item main_hand;
	public Item off_hand;
	public List<Armor> armor;

	public Inventory()
	{
		this.main_hand = Items.NOTHING;
		this.off_hand = Items.NOTHING;
		this.armor = new ArrayList<>();
	}

	public Inventory(int pp, int gp, int sp, int cp, List<Item> items)
	{
		this(pp, gp, sp, cp, items, Items.NOTHING, Items.NOTHING, new ArrayList<>());
	}

	public Inventory(int pp, int gp, int sp, int cp, List<Item> items, Item main_hand, Item off_hand,
			List<Armor> armor)
	{
		this.platinum = pp;
		this.gold = gp;
		this.silver = sp;
		this.copper = cp;
		this.items = items;
		this.main_hand = main_hand == null ? Items.NOTHING : main_hand;
		this.off_hand = off_hand == null ? Items.NOTHING : off_hand;
		this.armor = armor;
	}

	/** The purse as a {@link Coins} pile (a copy; write back with {@link #setCoins}). */
	public Coins coins()
	{
		return new Coins(this.copper, this.silver, this.electrum, this.gold, this.platinum);
	}

	/** Replace the purse with exactly these coins -- never condensed. */
	public void setCoins(Coins coins)
	{
		this.copper = coins.get(Coins.CP);
		this.silver = coins.get(Coins.SP);
		this.electrum = coins.get(Coins.EP);
		this.gold = coins.get(Coins.GP);
		this.platinum = coins.get(Coins.PP);
	}

	/** Add exact coins to the purse (loot keeps its denominations). */
	public void addCoins(Coins coins)
	{
		Coins purse = coins();
		purse.addAll(coins);
		setCoins(purse);
	}

	/** Pack weight: items carried and worn, plus coins at 50 per pound. */
	public double totalWeightPounds()
	{
		double weight = coins().weightPounds();
		for (Item item : this.items)
		{
			weight += item.weight;
		}
		for (Item item : equipped())
		{
			weight += item.weight;
		}
		return weight;
	}

	public Inventory copy()
	{
		List<Item> copiedItems = new ArrayList<>();
		for (Item item : this.items)
		{
			copiedItems.add(item.copy());
		}
		List<Armor> copiedArmor = new ArrayList<>();
		for (Armor piece : this.armor)
		{
			copiedArmor.add(piece.copy());
		}
		Inventory copied = new Inventory(this.platinum, this.gold, this.silver, this.copper, copiedItems,
				this.main_hand.copy(), this.off_hand.copy(), copiedArmor);
		copied.electrum = this.electrum;
		return copied;
	}

	/** The equipped main-hand weapon, or null if the hand is empty/not a weapon. */
	public Weapon mainHandWeapon()
	{
		return this.main_hand instanceof Weapon weapon && !weapon.name.isEmpty() ? weapon : null;
	}

	/**
	 * Total AC bonus from equipped armor and an off-hand shield.
	 *
	 * Playtest balance change: pieces no longer stack at full value
	 * (eight leather pieces + a kite shield was +21, which nothing
	 * could ever hit). The chest piece gives its full armor class
	 * (leather 2, studded 3, iron 5 -- stronger materials and magic
	 * later slot in here), every other piece adds +1 up to +3 total,
	 * and a shield adds half its armor class, rounded up (wooden
	 * buckler +1 ... iron greatshield +4). A full current-best set
	 * is about +12 over unarmored, leaving real headroom above it.
	 */
	public int armorClassBonus()
	{
		int bonus = 0;
		int otherPieces = 0;
		for (Armor piece : this.armor)
		{
			if (piece.slot == Armor.ArmorSlot.CHEST)
			{
				bonus += piece.armorClass;
			} else
			{
				otherPieces++;
			}
		}
		bonus += Math.min(3, otherPieces);
		if (this.off_hand instanceof Shield shield)
		{
			bonus += (shield.armorClass + 1) / 2;
		}
		return bonus;
	}

	/** AC bonus of a hypothetical set, for the combat-test loadout. */
	public static int armorClassBonusOf(java.util.List<Armor> pieces, Shield shield)
	{
		Inventory probe = new Inventory();
		probe.armor = new ArrayList<>(pieces);
		probe.off_hand = shield == null ? Items.NOTHING : shield;
		return probe.armorClassBonus();
	}

	/**
	 * Equip a backpack item into its slot. Weapons go to the main hand
	 * (two-handed weapons clear the off hand), shields to the off hand,
	 * armor replaces the piece in its slot. Returns what happened.
	 */
	public String equip(Item item)
	{
		if (item instanceof Armor armorPiece)
		{
			return EquipArmor(armorPiece);
		}
		if (item instanceof Shield)
		{
			return EquipOffHand(item);
		}
		if (item instanceof Weapon)
		{
			return EquipMainHand(item);
		}
		return item.name + " can't be equipped.";
	}

	public String EquipMainHand(Item item)
	{
		if (!(item instanceof Weapon weapon) || weapon.name.isEmpty())
		{
			return item.name + " can't be wielded in your main hand.";
		}
		this.items.remove(item);
		if (!this.main_hand.name.isEmpty())
		{
			this.items.add(this.main_hand);
		}
		this.main_hand = item;
		String message = "You wield the " + item.name + ".";
		if (weapon.handedness >= 2 && !this.off_hand.name.isEmpty())
		{
			message += " The " + this.off_hand.name + " goes back in your pack; the " + item.name
					+ " needs both hands.";
			this.items.add(this.off_hand);
			this.off_hand = Items.NOTHING;
		}
		return message;
	}

	public String EquipOffHand(Item item)
	{
		boolean shield = item instanceof Shield;
		boolean offhandWeapon = item instanceof Weapon weapon && weapon.offhand && !weapon.name.isEmpty();
		if (!shield && !offhandWeapon)
		{
			return item.name + " can't go in your off hand.";
		}
		if (this.main_hand instanceof Weapon mainWeapon && mainWeapon.handedness >= 2
				&& !mainWeapon.name.isEmpty())
		{
			return "Your " + mainWeapon.name + " needs both hands. Unequip it first.";
		}
		this.items.remove(item);
		if (!this.off_hand.name.isEmpty())
		{
			this.items.add(this.off_hand);
		}
		this.off_hand = item;
		return shield ? "You strap on the " + item.name + "."
				: "You hold the " + item.name + " in your off hand.";
	}

	public String EquipArmor(Armor piece)
	{
		this.items.remove(piece);
		Armor replaced = null;
		for (Armor worn : this.armor)
		{
			if (worn.slot == piece.slot)
			{
				replaced = worn;
			}
		}
		if (replaced != null)
		{
			this.armor.remove(replaced);
			this.items.add(replaced);
		}
		this.armor.add(piece);
		return "You wear the " + piece.name + "."
				+ (replaced != null ? " The " + replaced.name + " goes back in your pack." : "");
	}

	/** Unequip by slot name ("main hand", "off hand", "shield") or item name. */
	public String unequip(String what)
	{
		String wanted = what == null ? "" : what.trim().toLowerCase();
		if (wanted.equals("main hand") || wanted.equals("main") || wanted.equals("weapon")
				|| Items.matchIn(java.util.List.of(this.main_hand), wanted).found())
		{
			if (this.main_hand.name.isEmpty())
			{
				return "Your main hand is already empty.";
			}
			String name = this.main_hand.name;
			this.items.add(this.main_hand);
			this.main_hand = Items.NOTHING;
			return "You put away the " + name + ".";
		}
		if (wanted.equals("off hand") || wanted.equals("off") || wanted.equals("shield")
				|| Items.matchIn(java.util.List.of(this.off_hand), wanted).found())
		{
			if (this.off_hand.name.isEmpty())
			{
				return "Your off hand is already empty.";
			}
			String name = this.off_hand.name;
			this.items.add(this.off_hand);
			this.off_hand = Items.NOTHING;
			return "You put away the " + name + ".";
		}
		for (Armor piece : new ArrayList<>(this.armor))
		{
			if (Items.matchIn(java.util.List.of(piece), wanted).found()
					|| piece.slot.name().equalsIgnoreCase(wanted))
			{
				this.armor.remove(piece);
				this.items.add(piece);
				return "You take off the " + piece.name + ".";
			}
		}
		return "You aren't wearing anything called \"" + what + "\".";
	}

	/** Everything currently worn/wielded, for display. */
	public List<Item> equipped()
	{
		List<Item> worn = new ArrayList<>();
		if (!this.main_hand.name.isEmpty())
		{
			worn.add(this.main_hand);
		}
		if (!this.off_hand.name.isEmpty())
		{
			worn.add(this.off_hand);
		}
		worn.addAll(this.armor);
		return worn;
	}
}
