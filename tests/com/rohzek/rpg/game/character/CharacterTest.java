package com.rohzek.rpg.game.character;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.util.Rng;

class CharacterTest
{
	@Test
	void generationChoicesStick()
	{
		Rng.seed(99);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("half elf");
		assertEquals("Half-Elf", character.race.name);
		character.ChooseClass("Rogue");
		character.GenerateStats();
		assertEquals(1, character.level);
		assertTrue(character.health.max >= 1);
		assertTrue(character.health.current == character.health.max);
		assertTrue(character.mana.max >= 1);
	}

	@Test
	void randomLanguageIsNotADuplicate()
	{
		Rng.seed(3);
		Character character = new Character();
		character.ChooseRace("Human");
		for (int i = 0; i < 5; i++)
		{
			character.GenerateRandomLanguage();
		}
		assertEquals(character.race.languages.size(),
				character.race.languages.stream().distinct().count());
	}
}
