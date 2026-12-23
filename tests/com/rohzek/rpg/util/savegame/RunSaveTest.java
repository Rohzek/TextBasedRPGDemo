package com.rohzek.rpg.util.savegame;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.AppPaths;
import com.rohzek.rpg.util.Rng;

class RunSaveTest
{
	private Character character()
	{
		Rng.seed(21);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		character.setGod("");
		character.setAlignment("");
		character.grantStartingLoadout();
		character.inventory.items.add(Items.LESSER_POTION_OF_HEALING.copy());
		character.deepestFloor = 2;
		return character;
	}

	@Test
	void runSaveRoundTripIsIdentical()
	{
		Character character = character();
		Dungeon dungeon = Dungeon.generate(98765L, 2);
		Room boss = dungeon.bossRoom();
		boss.enemyHp = 3;
		Room start = dungeon.start();
		start.visited = true;
		start.lootItems.add("Dagger");
		start.lootCoins = new com.rohzek.rpg.game.character.Coins(42, 3, 1, 0, 0);

		RunSave run = RunSave.of(character, dungeon, start.id, start.id, false);
		RunSave loaded = RunSave.fromJson(run.toJson());

		assertNotNull(loaded);
		assertEquals(98765L, loaded.seed);
		assertEquals(2, loaded.floor);
		assertEquals(start.id, loaded.currentRoomId);
		assertEquals("Testa", loaded.character.name);
		assertEquals(2, loaded.character.deepestFloor);
		assertEquals("Dagger", loaded.character.inventory.mainHandWeapon().name);
		assertEquals(dungeon.rooms.size(), loaded.dungeon.rooms.size());
		for (int i = 0; i < dungeon.rooms.size(); i++)
		{
			Room expected = dungeon.rooms.get(i);
			Room actual = loaded.dungeon.rooms.get(i);
			assertEquals(expected.description, actual.description);
			assertEquals(expected.kind, actual.kind);
			assertEquals(expected.exits, actual.exits);
			assertEquals(expected.enemyName, actual.enemyName);
			assertEquals(expected.enemyBaseName, actual.enemyBaseName);
			assertEquals(expected.enemyHp, actual.enemyHp);
			assertEquals(expected.lootItems, actual.lootItems);
			assertEquals(expected.hiddenItems, actual.hiddenItems);
		}
		assertEquals(3, loaded.dungeon.bossRoom().enemyHp);
		assertEquals(42, loaded.dungeon.start().lootCoins.get(com.rohzek.rpg.game.character.Coins.CP));
		assertEquals(3, loaded.dungeon.start().lootCoins.get(com.rohzek.rpg.game.character.Coins.SP));
		assertEquals(1, loaded.dungeon.start().lootCoins.get(com.rohzek.rpg.game.character.Coins.EP));
		// Re-serializing the loaded run gives the same JSON.
		assertEquals(run.toJson(), loaded.toJson());
	}

	@Test
	void permadeathDeletesOnlyTheRightFiles(@TempDir Path home) throws Exception
	{
		String previous = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			Path characters = AppPaths.charactersDir();
			Files.createDirectories(characters);
			Path charFile = characters.resolve("Testa.char");
			Path runFile = characters.resolve("Testa.run");
			Path decoyChar = characters.resolve("Other.char");
			Path decoyRun = characters.resolve("Testa2.run");
			Path decoyTxt = characters.resolve("Testa.txt");
			for (Path file : new Path[] { charFile, runFile, decoyChar, decoyRun, decoyTxt })
			{
				Files.writeString(file, "{}");
			}

			assertTrue(RunSave.deleteCharacterAndRun("Testa"));
			assertFalse(Files.exists(charFile));
			assertFalse(Files.exists(runFile));
			assertTrue(Files.exists(decoyChar));
			assertTrue(Files.exists(decoyRun));
			assertTrue(Files.exists(decoyTxt));
		} finally
		{
			if (previous == null)
			{
				System.clearProperty("rpg.home");
			} else
			{
				System.setProperty("rpg.home", previous);
			}
		}
	}

	@Test
	void fileBaseSanitizesNames()
	{
		assertEquals("Erika", RunSave.fileBase("Erika"));
		assertEquals("___etc_passwd", RunSave.fileBase("../../etc/passwd"));
		assertEquals("character", RunSave.fileBase(""));
		assertEquals("A_B", RunSave.fileBase("A B"));
	}
}
