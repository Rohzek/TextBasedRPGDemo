package com.rohzek.rpg.game.town;

import java.util.ArrayList;
import java.util.List;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;

/**
 * Marta, the merchant outside the dungeon. Her stock is small --
 * eight or nine listings, never the whole catalog -- and it improves
 * as the character proves themselves: each boss beaten unlocks the
 * next tier (persisted as {@code bosses_beaten} in the .char). A
 * fresh character sees only basics: no longsword, no kite shield,
 * no studded leather, no better potions. She buys loot at 50%.
 */
public class Merchant
{
	public static final String NAME = "Marta the Merchant";
	public static final int MAX_TIER = 4;

	/** Stock by tier (index 0 = tier 1, a brand-new character). */
	private static final String[][] STOCK_BY_TIER =
	{
			// Tier 1: basics only.
			{ "Lesser Potion of Healing", "Lesser Potion of Mana", "Dagger", "Shortsword",
					"Leather Breastplate", "Leather Greaves", "Leather Helmet", "Wooden Buckler" },
			// Tier 2: after the first boss.
			{ "Small Potion of Healing", "Lesser Potion of Healing", "Small Potion of Mana",
					"Longsword", "Mace", "Leather Pauldrons", "Leather Gloves", "Leather Boots",
					"Leather Buckler" },
			// Tier 3: after the second boss.
			{ "Potion of Healing", "Small Potion of Healing", "Studded Leather Breastplate",
					"Studded Leather Greaves", "Studded Leather Helmet", "Iron Buckler",
					"Wooden Kite Shield", "Light Hammer", "Quarterstaff" },
			// Tier 4: after the third boss. Still not endgame -- iron
			// and a +1 sword leave room for steel, mithril, and magic.
			{ "Large Potion of Healing", "Potion of Healing", "Longsword+1", "Iron Breastplate",
					"Iron Greaves", "Iron Helmet", "Leather Kite Shield", "Studded Leather Boots" },
	};

	private static final String[] TIER_HINTS =
	{
			"\"That's the lot for now. Bring me proof you can survive down there -- "
					+ "a dead boss, say -- and I'll dig out the good stock.\"",
			"\"Better, eh? Kill another boss and I'll show you what I keep in the back.\"",
			"\"One more boss and you get the top shelf. Mind you don't die first.\"",
			"\"Top shelf, love. Anything finer than this, you'll have to pry off something dead.\"",
	};

	/** Merchant tier for a character: 1 + bosses beaten, capped. */
	public static int tierFor(Character character)
	{
		return Math.min(MAX_TIER, 1 + Math.max(0, character.bossesBeaten));
	}

	public List<Item> stock(Character character)
	{
		return stockForTier(tierFor(character));
	}

	public List<Item> stockForTier(int tier)
	{
		List<Item> stock = new ArrayList<>();
		for (String name : STOCK_BY_TIER[Math.max(1, Math.min(MAX_TIER, tier)) - 1])
		{
			Item item = Items.byName(name);
			if (item != null)
			{
				stock.add(item);
			}
		}
		return stock;
	}

	/** Marta's line about stock improving (or not) at this tier. */
	public String tierHint(Character character)
	{
		return TIER_HINTS[tierFor(character) - 1];
	}

	/** Buy a stock item into the backpack. Returns a message for the player. */
	public String buy(Character character, Item stockItem)
	{
		int price = Money.priceCopper(stockItem);
		if (!Money.canAfford(character.inventory, price))
		{
			return "\"That's " + Money.describeCopper(price) + ", and your purse says otherwise.\"";
		}
		Money.pay(character.inventory, price);
		character.inventory.items.add(stockItem.copy());
		return "You buy the " + stockItem.name + " for " + Money.describeCopper(price) + ". Purse: "
				+ Money.describe(character.inventory) + ".";
	}

	/** Sell a backpack item at 50% of value. Returns a message. */
	public String sell(Character character, Item item)
	{
		if (!character.inventory.items.contains(item))
		{
			return "\"You'd have to unequip that first, love.\"";
		}
		int price = Money.sellPriceCopper(item);
		character.inventory.items.remove(item);
		Money.add(character.inventory, price);
		return "You sell the " + item.name + " for " + Money.describeCopper(price) + ". Purse: "
				+ Money.describe(character.inventory) + ".";
	}
}
