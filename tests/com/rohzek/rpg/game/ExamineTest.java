package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.RunSave;

/**
 * Examinable scenery + persistent expanded descriptions: look at
 * buildings/signs/windows/NPCs, ambiguity and unknown targets, and
 * look-around text that stays expanded on return (town per character
 * on .char, dungeon per run in .run).
 */
class ExamineTest
{
	private static final List<String> CREATE = List.of(
			"new", "female", "Looker", "Human", "30", "Common",
			"Cleric", "4", "", "", "", "yes");

	@Test
	void examineShopSignWindowNpcAmbiguityUnknown(@TempDir Path home)
	{
		List<String> lines = new java.util.ArrayList<>(CREATE);
		lines.addAll(List.of(
				"walk north", "walk west", // gate -> south street -> Rose's shop
				"examine shop", "examine sign", "look at window",
				"x rose", "examine leather", "examine banana",
				"save and quit", "quit"));
		String out = run(home, lines, List.of());
		assertTrue(out.contains("general store"), out);
		assertTrue(out.contains("WEAPONS, ARMOR, POTIONS"), out);
		assertTrue(out.contains("current highlights"), out);
		assertTrue(out.contains("Rose"), out);
		assertTrue(out.contains("Which do you mean"), out);
		assertTrue(out.contains("You don't see \"banana\" here"), out);
	}

	@Test
	void expandedTownDescriptionPersistsPerCharacter(@TempDir Path home) throws Exception
	{
		List<String> lines = new java.util.ArrayList<>(CREATE);
		lines.addAll(List.of(
				"walk north", "walk west", "look around",
				"walk east", "walk west", // leave and return: expanded on entry
				"save and quit", "quit"));
		String out = run(home, lines, List.of());
		int first = out.indexOf("Everything on the shelves is everything there is");
		int second = out.indexOf("Everything on the shelves is everything there is", first + 1);
		assertTrue(first >= 0 && second > first, out);
		Character loaded = Load.read(home.resolve("characters").resolve("Looker.char"));
		assertNotNull(loaded);
		assertTrue(loaded.lookedTiles.contains("shop"), loaded.lookedTiles.toString());
	}

	@Test
	void deadNpcBuildingExaminesAbandoned(@TempDir Path home) throws Exception
	{
		List<String> lines = new java.util.ArrayList<>(CREATE);
		lines.addAll(List.of("save and quit", "quit"));
		run(home, lines, List.of());
		Path townFile = home.resolve("town.json");
		String town = Files.readString(townFile);
		Files.writeString(townFile, town.replaceFirst(
				"(\"Rose\": \\{\\s*\"alive\": )true", "$1false"));
		Path save = home.resolve("characters").resolve("Looker.char");
		String out = run(home, List.of(
				"load", "Looker", "walk north", "walk west",
				"examine shop", "examine window", "save and quit", "quit"),
				List.of(save));
		assertTrue(out.contains("abandoned"), out);
	}

	@Test
	void dungeonExamineAndLookedAroundPersistsInRun(@TempDir Path home)
	{
		List<String> lines = new java.util.ArrayList<>(CREATE);
		lines.addAll(List.of(
				"enter dungeon", "examine walls", "examine banana",
				"look around", "quit", "quit"));
		String out = run(home, lines, List.of());
		assertTrue(out.contains("searched here thoroughly")
				|| out.contains("might turn something up"), out);
		assertTrue(out.contains("You don't see \"banana\" here"), out);
		RunSave run = RunSave.read(home.resolve("characters").resolve("Looker.run"));
		assertNotNull(run);
		assertTrue(run.dungeon.rooms.stream().anyMatch(room -> room.lookedAround),
				"lookedAround persisted in .run");
	}

	private String run(Path home, List<String> lines, List<Path> saves)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			FakeIO io = new FakeIO(lines);
			RPGGame.setIO(io);
			new Game(io, saves).StartGame();
			return io.output();
		} finally
		{
			if (previousHome == null)
			{
				System.clearProperty("rpg.home");
			} else
			{
				System.setProperty("rpg.home", previousHome);
			}
		}
	}

	static class FakeIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();

		FakeIO(List<String> lines)
		{
			this.lines.addAll(lines);
		}

		@Override
		public void print(String message)
		{
			out.append(message).append('\n');
		}

		@Override
		public String readLine()
		{
			return lines.poll();
		}

		@Override
		public void clearScreen()
		{
		}

		@Override
		public void setTitle(String title)
		{
		}

		@Override
		public boolean interactive()
		{
			return false;
		}

		String output()
		{
			return out.toString();
		}
	}
}
