package com.rohzek.rpg.game.character;

import com.rohzek.rpg.game.items.Item;

/**
 * Currency math for the four denominations already in the save format.
 * Rates are the classic ones: 1 platinum = 10 gold = 100 silver = 1000
 * copper. Item {@code value} is in gold pieces, so prices convert through
 * copper to keep change-making exact.
 */
public final class Money
{
	public static final int COPPER_PER_SILVER = 10;
	public static final int COPPER_PER_GOLD = 100;
	public static final int COPPER_PER_PLATINUM = 1000;

	private Money()
	{
	}

	public static int totalCopper(Inventory inventory)
	{
		return inventory.platinum * COPPER_PER_PLATINUM + inventory.gold * COPPER_PER_GOLD
				+ inventory.silver * COPPER_PER_SILVER + inventory.copper;
	}

	/** Merchant buy price for an item, in copper. */
	public static int priceCopper(Item item)
	{
		return (int) Math.round(item.value * COPPER_PER_GOLD);
	}

	/** Merchant sell-back price: 50% of value, rounded down to the copper. */
	public static int sellPriceCopper(Item item)
	{
		return priceCopper(item) / 2;
	}

	public static boolean canAfford(Inventory inventory, int copper)
	{
		return totalCopper(inventory) >= copper;
	}

	/**
	 * Pay an amount, breaking larger coins and making change as needed.
	 * The remaining purse is re-denominated canonically (platinum, then
	 * gold, silver, copper). Returns false, changing nothing, if the
	 * purse can't cover it.
	 */
	public static boolean pay(Inventory inventory, int copper)
	{
		int total = totalCopper(inventory);
		if (copper < 0 || total < copper)
		{
			return false;
		}
		setFromCopper(inventory, total - copper);
		return true;
	}

	/** Add an amount (loot, selling), re-denominating canonically. */
	public static void add(Inventory inventory, int copper)
	{
		if (copper > 0)
		{
			setFromCopper(inventory, totalCopper(inventory) + copper);
		}
	}

	public static void setFromCopper(Inventory inventory, int copper)
	{
		int remaining = Math.max(0, copper);
		inventory.platinum = remaining / COPPER_PER_PLATINUM;
		remaining %= COPPER_PER_PLATINUM;
		inventory.gold = remaining / COPPER_PER_GOLD;
		remaining %= COPPER_PER_GOLD;
		inventory.silver = remaining / COPPER_PER_SILVER;
		inventory.copper = remaining % COPPER_PER_SILVER;
	}

	/** "45 gp, 3 sp, 7 cp" -- zero denominations are omitted. */
	public static String describe(Inventory inventory)
	{
		StringBuilder text = new StringBuilder();
		append(text, inventory.platinum, "pp");
		append(text, inventory.gold, "gp");
		append(text, inventory.silver, "sp");
		append(text, inventory.copper, "cp");
		return text.length() == 0 ? "no coins" : text.toString();
	}

	/** A copper amount in the same style, for prices. */
	public static String describeCopper(int copper)
	{
		Inventory purse = new Inventory();
		setFromCopper(purse, copper);
		return describe(purse);
	}

	private static void append(StringBuilder text, int amount, String unit)
	{
		if (amount > 0)
		{
			if (text.length() > 0)
			{
				text.append(", ");
			}
			text.append(amount).append(' ').append(unit);
		}
	}
}
