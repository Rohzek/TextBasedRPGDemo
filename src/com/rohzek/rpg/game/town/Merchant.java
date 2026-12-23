package com.rohzek.rpg.game.town;

import java.util.ArrayList;
import java.util.List;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;

/**
 * The merchant outside the dungeon. Basic phase-1 stock: potions,
 * dagger/shortsword/longsword tiers, leather and studded armor pieces,
 * bucklers and kite shields -- a sensible subset of the existing item
 * tables at their existing values. She buys loot at 50% of value.
 * Stock tiers/rotation by deepest floor are phase 2.
 */
public class Merchant
{
	public static final String NAME = "Marta the Merchant";

	private static final String[] STOCK_NAMES =
	{
			"Lesser Potion of Healing", "Small Potion of Healing", "Potion of Healing",
			"Lesser Potion of Mana", "Small Potion of Mana",
			"Dagger", "Shortsword", "Longsword", "Mace", "Light Hammer", "Quarterstaff",
			"Leather Helmet", "Leather Pauldrons", "Leather Breastplate", "Leather Couter",
			"Leather Bracers", "Leather Gloves", "Leather Greaves", "Leather Boots",
			"Studded Leather Helmet", "Studded Leather Breastplate", "Studded Leather Greaves",
			"Wooden Buckler", "Leather Buckler", "Iron Buckler",
			"Wooden Kite Shield", "Leather Kite Shield", "Iron Kite Shield",
	};

	public List<Item> stock()
	{
		List<Item> stock = new ArrayList<>();
		for (String name : STOCK_NAMES)
		{
			Item item = Items.byName(name);
			if (item != null)
			{
				stock.add(item);
			}
		}
		return stock;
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
