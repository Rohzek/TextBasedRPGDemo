import { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Coins } from "./Coins.js";
import { Inventory } from "./Inventory.js";

/**
 * Currency helpers on top of {@link Coins}. Rates: 10 cp = 1 sp,
 * 10 sp = 1 gp, 10 gp = 1 pp, 1 pp = 20 ep (1 ep = 5 sp = 50 cp,
 * 1 gp = 2 ep). Item `value` is in gold pieces; prices are
 * handled in copper so change-making stays exact.
 *
 * Nothing here condenses a purse: coins move as individual coins
 * (see {@link Coins.pay} / {@link Coins.payout}), and only a banker
 * converts denominations. The one exception is {@link Money.describeCopper},
 * which describes a price amount in highest denominations for display.
 */
export class Money
{
	public static readonly COPPER_PER_SILVER = 10;
	public static readonly COPPER_PER_ELECTRUM = 50;
	public static readonly COPPER_PER_GOLD = 100;
	public static readonly COPPER_PER_PLATINUM = 1000;

	private constructor()
	{
	}

	public static totalCopper(inventory: Inventory): number
	{
		return inventory.coins().totalCopper();
	}

	/**
	 * Merchant buy price for an item, in copper. Refined/enchanted
	 * gear prices off its effective value (base + cumulative
	 * refine costs), never the token catalog bump -- see
	 * Items.effectiveValueGp. Shop multipliers (Rose 100%, Ben
	 * 125%, Lawrence/Holo 70%, dungeon merchant 125%) apply on top.
	 */
	public static priceCopper(item: Item): number
	{
		return Math.round(Items.effectiveValueGp(item)
			* Money.COPPER_PER_GOLD);
	}

	/** Merchant sell-back price: 50% of value, rounded down to the copper. */
	public static sellPriceCopper(item: Item): number
	{
		return Math.trunc(Money.priceCopper(item) / 2);
	}

	public static canAfford(inventory: Inventory, copper: number): boolean
	{
		return Money.totalCopper(inventory) >= copper;
	}

	/**
	 * Pay an offering with no one to make change (an altar): exact
	 * coins, smallest first, when possible; otherwise the smallest
	 * single coin that covers it is left whole. False, changing
	 * nothing, when the purse can't cover it.
	 */
	public static payOffering(inventory: Inventory, copper: number): boolean
	{
		const purse = inventory.coins();
		if (purse.totalCopper() < copper)
		{
			return false;
		}
		const exact = Coins.exactFrom(purse, copper, true);
		if (exact != null)
		{
			purse.subtractAll(exact);
			inventory.setCoins(purse);
			return true;
		}
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			if (purse.get(denom) > 0 && Coins.VALUES[denom] >= copper)
			{
				purse.add(denom, -1);
				inventory.setCoins(purse);
				return true;
			}
		}
		// A mix that overpays least: hand coins smallest-first until covered.
		let handed = 0;
		for (let denom = Coins.CP; denom <= Coins.PP && handed < copper; denom++)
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
	public static describe(inventory: Inventory): string
	{
		return inventory.coins().describe();
	}

	/** Purse with coin count and weight: "45 gp, 3 sp (48 coins, 0.96 lb)". */
	public static describePurse(inventory: Inventory): string
	{
		const purse = inventory.coins();
		return purse.describe() + " (" + purse.describeWeight() + ")";
	}

	/** A price amount in highest denominations, for display only. */
	public static describeCopper(copper: number): string
	{
		return Coins.canonical(copper).describe();
	}
}
