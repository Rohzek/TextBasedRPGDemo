package com.rohzek.rpg.util.savegame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.nio.file.Path;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.util.Rng;

class SaveLoadTest
{
	private Character sampleCharacter()
	{
		Rng.seed(7);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.AddLanguage("Elvish");
		character.ChooseClass("Paladin");
		character.GenerateStats();
		character.setGod("Wee Jas");
		character.setAlignment("Lawful Good");
		return character;
	}

	@Test
	void saveLoadRoundTrip()
	{
		Character character = sampleCharacter();
		// Distinct health/mana values: the old Save wrote health into the
		// mana fields, so this is the regression test for that fix.
		character.health.current = 5;
		character.health.max = 12;
		character.mana.current = 3;
		character.mana.max = 9;

		Character loaded = Load.fromJson(Save.toJson(character));

		assertNotNull(loaded);
		assertEquals("Testa", loaded.name);
		assertEquals("Female", loaded.gender);
		assertEquals("Human", loaded.race.name);
		assertEquals("Paladin", loaded.character_class.getName());
		assertEquals("Wee Jas", loaded.character_class.getGod().name);
		assertEquals("Lawful Good", loaded.character_class.getAlignment().name);
		assertEquals(5, loaded.health.current);
		assertEquals(12, loaded.health.max);
		assertEquals(3, loaded.mana.current);
		assertEquals(9, loaded.mana.max);
		assertEquals(character.stats.core.strength, loaded.stats.core.strength);
	}

	@Test
	void originalSaveFileStillLoads()
	{
		// examples/Erika.char is the save recovered with the decompiled code.
		Character loaded = Load.read(Path.of("examples", "Erika.char"));

		assertNotNull(loaded);
		assertEquals("Erika", loaded.name);
		assertEquals("Non-Binary", loaded.gender);
		assertEquals("Human", loaded.race.name);
		assertEquals("Paladin", loaded.character_class.getName());
		assertEquals(1, loaded.level);
	}

	@Test
	void unreadableSaveReturnsNull()
	{
		assertNull(Load.fromJson("not json"));
		assertNull(Load.fromJson("{}"));
	}
}
