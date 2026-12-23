package com.rohzek.rpg.game.town;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.Rng;

class MerchantTest
{
	private Character characterWith(int pp, int gp, int sp, int cp)
	{
		Rng.seed(11);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		character.inventory.platinum = pp;
		character.inventory.gold = gp;
		character.inventory.silver = sp;
		character.inventory.copper = cp;
		return character;
	}

	@Test
	void currencyConversionAndChangeMaking()
	{
		Character character = characterWith(1, 0, 0, 0);
		assertEquals(1000, Money.totalCopper(character.inventory));
		// Pay 5 gp from a single platinum piece: 500 cp back,
		// re-denominated canonically.
		assertTrue(Money.pay(character.inventory, 500));
		assertEquals(500, Money.totalCopper(character.inventory));
		assertEquals(5, character.inventory.gold);
		assertEquals(0, character.inventory.platinum);

		Money.add(character.inventory, 123);
		assertEquals(623, Money.totalCopper(character.inventory));
		assertEquals(6, character.inventory.gold);
		assertEquals(2, character.inventory.silver);
		assertEquals(3, character.inventory.copper);
	}

	@Test
	void cannotOverpay()
	{
		Character character = characterWith(0, 1, 0, 0);
		assertEquals(false, Money.pay(character.inventory, 101));
		assertEquals(100, Money.totalCopper(character.inventory));
	}

	@Test
	void buyAtValueSellAtHalf()
	{
		Merchant merchant = new Merchant();
		Character character = characterWith(0, 20, 0, 0);
		Item longsword = Items.byName("Longsword");
		merchant.buy(character, longsword);
		assertEquals(500, Money.totalCopper(character.inventory));
		assertEquals(1, character.inventory.items.size());
		assertEquals("Longsword", character.inventory.items.get(0).name);

		merchant.sell(character, character.inventory.items.get(0));
		// Sold at 50% of 15 gp = 7.5 gp.
		assertEquals(1250, Money.totalCopper(character.inventory));
		assertTrue(character.inventory.items.isEmpty());
	}

	@Test
	void buyRefusedWhenBroke()
	{
		Merchant merchant = new Merchant();
		Character character = characterWith(0, 1, 0, 0);
		merchant.buy(character, Items.byName("Longsword"));
		assertTrue(character.inventory.items.isEmpty());
		assertEquals(100, Money.totalCopper(character.inventory));
	}

	@Test
	void stockIsRealItems()
	{
		Character character = characterWith(0, 0, 0, 0);
		for (Item item : new Merchant().stock(character))
		{
			assertTrue(item.value > 0, item.name);
		}
		// Small stock, not the whole catalog (playtest note).
		assertTrue(new Merchant().stock(character).size() <= 9);
	}
}
