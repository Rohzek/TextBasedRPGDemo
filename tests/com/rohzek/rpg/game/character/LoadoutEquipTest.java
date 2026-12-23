package com.rohzek.rpg.game.character;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.Rng;

class LoadoutEquipTest
{
	private Character freshCharacter()
	{
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		return character;
	}

	@Test
	void startingLoadoutBounds()
	{
		for (long seed = 1; seed <= 200; seed++)
		{
			Rng.seed(seed);
			Character character = freshCharacter();
			String message = character.grantStartingLoadout();
			assertTrue(message.contains("dagger"), message);
			assertNotNull(character.inventory.mainHandWeapon());
			assertEquals("Dagger", character.inventory.mainHandWeapon().name);
			assertEquals("d4", character.inventory.mainHandWeapon().damage);
			assertTrue(character.inventory.items.isEmpty());
			assertTrue(character.inventory.armor.isEmpty());
			assertTrue(character.inventory.gold >= 20 && character.inventory.gold <= 70,
					"gold " + character.inventory.gold);
			assertEquals(0, character.inventory.gold % 5);
			assertTrue(character.inventory.silver >= 1 && character.inventory.silver <= 10);
			assertTrue(character.inventory.copper >= 1 && character.inventory.copper <= 20);
			// Unarmored AC is 10 + Dex mod.
			assertEquals(10 + character.stats.core.GetDexterityMod(), character.ac);
		}
	}

	@Test
	void equipWiresWeaponAndArmorClass()
	{
		Rng.seed(5);
		Character character = freshCharacter();
		character.grantStartingLoadout();
		int unarmored = character.ac;

		character.inventory.items.add(Items.LONGSWORD.copy());
		character.inventory.items.add(Items.LEATHER_BREASTPLATE.copy());
		character.inventory.items.add(Items.WOODEN_BUCKLER.copy());

		character.inventory.equip(character.inventory.items.get(0));
		assertEquals("Longsword", character.inventory.mainHandWeapon().name);
		// The dagger swapped back into the pack.
		assertTrue(character.inventory.items.stream().anyMatch(item -> item.name.equals("Dagger")));

		character.inventory.equip(Items.findIn(character.inventory.items, "leather breastplate"));
		character.inventory.EquipOffHand(Items.findIn(character.inventory.items, "wooden buckler"));
		int expected = unarmored + Items.LEATHER_BREASTPLATE.armorClass
				+ Items.WOODEN_BUCKLER.armorClass;
		assertEquals(expected, character.recalculateAC());

		character.inventory.unequip("wooden buckler");
		assertEquals(expected - Items.WOODEN_BUCKLER.armorClass, character.recalculateAC());
		assertTrue(character.inventory.items.stream()
				.anyMatch(item -> item.name.equals("Wooden Buckler")));
	}
}
