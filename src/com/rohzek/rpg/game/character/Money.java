package com.rohzek.rpg.game.character;

import com.rohzek.rpg.game.items.Item;

/**
 * Currency helpers on top of {@link Coins}. Rates: 10 cp = 1 sp,
 * 10 sp = 1 gp, 10 gp = 1 pp, 1 pp = 20 ep (1 ep = 5 sp = 50 cp,
 * 1 gp = 2 ep). Item {@code value} is in gold pieces; prices are
 * handled in copper so change-making stays exact.
 *
 * Nothing here condenses a purse: coins move as individual coins
 * (see {@link Coins#pay} / {@link Coins#payout}), and only a banker
 * converts denominations. The one exception is {@link #describeCopper},
 * which describes a price amount in highest denominations for display.
 */
public final class Money
{
	public static final int COPPER_PER_SILVER = 10;
	public static final int COPPER_PER_ELECTRUM = 50;
	public static final int COPPER_PER_GOLD = 100;
	public static final int COPPER_PER_PLATINUM = 1000;

	private Money()
	{
	}

	public static int totalCopper(Inventory inventory)
	{
		return inventory.coins().totalCopper();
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
	 * Pay an offering with no one to make change (an altar): exact
	 * coins, smallest first, when possible; otherwise the smallest
	 * single coin that covers it is left whole. False, changing
	 * nothing, when the purse can't cover it.
	 */
	public static boolean payOffering(Inventory inventory, int copper)
	{
		Coins purse = inventory.coins();
		if (purse.totalCopper() < copper)
		{
			return false;
		}
		Coins exact = Coins.exactFrom(purse, copper, true);
		if (exact != null)
		{
			purse.subtractAll(exact);
			inventory.setCoins(purse);
			return true;
		}
		for (int denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			if (purse.get(denom) > 0 && Coins.VALUES[denom] >= copper)
			{
				purse.add(denom, -1);
				inventory.setCoins(purse);
				return true;
			}
		}
		// A mix that overpays least: hand coins smallest-first until covered.
		int handed = 0;
		for (int denom = Coins.CP; denom <= Coins.PP && handed < copper; denom++)
		{
			while (purse.get(denom) > 0 && handed < copper)
			{
				purse.add(denom, -1);
				handed += Coins.VALUES[denom];
			}
		}
		inventory.setCoins(purse);
		return handed >= copper;
	}

	/** "1 pp, 3 gp, 2 ep, 4 sp, 7 cp" -- the actual coins held. */
	public static String describe(Inventory inventory)
	{
		return inventory.coins().describe();
	}

	/** Purse with coin count and weight: "45 gp, 3 sp (48 coins, 0.96 lb)". */
	public static String describePurse(Inventory inventory)
	{
		Coins purse = inventory.coins();
		return purse.describe() + " (" + purse.describeWeight() + ")";
	}

	/** A price amount in highest denominations, for display only. */
	public static String describeCopper(int copper)
	{
		return Coins.canonical(copper).describe();
	}
}
