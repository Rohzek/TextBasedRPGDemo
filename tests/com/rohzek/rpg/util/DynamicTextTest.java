package com.rohzek.rpg.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.Game;
import com.rohzek.rpg.game.SettingsMenu;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.dungeon.CommandParser;
import com.rohzek.rpg.util.DynamicText.Tier;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.RunSave;

/**
 * Dynamic text speed: descriptions type at base speed on first
 * visit, ~4x faster on repeats, ~10x faster once familiar (looked
 * around / examined). Relative to the player's base speed, instant
 * stays instant, toggle persists, familiarity persists per
 * character (.char) and per run (.run).
 */
class DynamicTextTest
{
	private static final List<String> CREATE = List.of(
			"new", "female", "Looker", "Human", "30", "Common",
			"Cleric", "4", "", "", "", "yes");

	@Test
	void tierMathScalesWithBaseSpeed()
	{
		// Normal base: 20 -> 5 -> 2 ms per character.
		assertEquals(20L, DynamicText.delayMs(20L, Tier.FIRST, true));
		assertEquals(5L, DynamicText.delayMs(20L, Tier.REPEAT, true));
		assertEquals(2L, DynamicText.delayMs(20L, Tier.FAMILIAR, true));
		// Slow base scales proportionally, never above base.
		assertEquals(50L, DynamicText.delayMs(50L, Tier.FIRST, true));
		assertEquals(12L, DynamicText.delayMs(50L, Tier.REPEAT, true));
		assertEquals(5L, DynamicText.delayMs(50L, Tier.FAMILIAR, true));
		// Fast base: familiar collapses to instant.
		assertEquals(5L, DynamicText.delayMs(5L, Tier.FIRST, true));
		assertEquals(1L, DynamicText.delayMs(5L, Tier.REPEAT, true));
		assertEquals(0L, DynamicText.delayMs(5L, Tier.FAMILIAR, true));
		// Custom base.
		assertEquals(40L, DynamicText.delayMs(40L, Tier.FIRST, true));
		assertEquals(10L, DynamicText.delayMs(40L, Tier.REPEAT, true));
		assertEquals(4L, DynamicText.delayMs(40L, Tier.FAMILIAR, true));
	}

	@Test
	void instantBaseAndDisabledToggleStayAtBase()
	{
		for (Tier tier : Tier.values())
		{
			assertEquals(0L, DynamicText.delayMs(0L, tier, true),
					"instant base stays instant at " + tier);
			assertEquals(20L, DynamicText.delayMs(20L, tier, false),
					"disabled dynamic text keeps base at " + tier);
		}
	}

	@Test
	void familiarityTiers()
	{
		assertEquals(Tier.FIRST, DynamicText.townTier(false, false, false));
		assertEquals(Tier.REPEAT, DynamicText.townTier(true, false, false));
		assertEquals(Tier.FAMILIAR, DynamicText.townTier(true, true, false));
		assertEquals(Tier.FAMILIAR, DynamicText.townTier(true, false, true));
		// Looked/examined wins even if visited was never recorded
		// (old saves with looked_tiles but no visited_tiles).
		assertEquals(Tier.FAMILIAR, DynamicText.townTier(false, true, false));

		assertEquals(Tier.FIRST, DynamicText.roomTier(0, false, false));
		assertEquals(Tier.REPEAT, DynamicText.roomTier(1, false, false));
		assertEquals(Tier.REPEAT, DynamicText.roomTier(7, false, false));
		assertEquals(Tier.FAMILIAR, DynamicText.roomTier(1, true, false));
		assertEquals(Tier.FAMILIAR, DynamicText.roomTier(1, false, true));
	}

	@Test
	void togglePersistsThroughSettingsFile(@TempDir Path home)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			Settings.Check();
			assertTrue(Settings.dynamicText, "dynamic text defaults on");
			assertTrue(Settings.setDynamic("off"));
			assertFalse(Settings.dynamicText);
			assertFalse(Settings.setDynamic("sideways"));

			// Restart: fresh load through the storage seam.
			Settings.dynamicText = true;
			Settings.Check();
			assertFalse(Settings.dynamicText, "off persisted");

			assertTrue(Settings.setDynamic("toggle"));
			assertTrue(Settings.dynamicText);
			Settings.dynamicText = false;
			Settings.Check();
			assertTrue(Settings.dynamicText, "on persisted");
		} finally
		{
			Settings.dynamicText = true;
			restoreHome(previousHome);
		}
	}

	@Test
	void dynamicCommandRecognizedInTownAndDungeon()
	{
		assertTrue(SettingsMenu.isSettingsCommand("dynamic"));
		assertTrue(SettingsMenu.isSettingsCommand("dynamic off"));
		assertTrue(SettingsMenu.isSettingsCommand("dynamic text on"));
		assertEquals(CommandParser.Type.SETTINGS,
				CommandParser.parse("dynamic off").type);
		assertEquals(CommandParser.Type.SETTINGS,
				CommandParser.parse("dynamic").type);
	}

	@Test
	void typewriterOverrideAppliesPerBlock()
	{
		List<Long> delays = new ArrayList<>();
		GameIO recording = new GameIO()
		{
			@Override
			public void print(String message)
			{
				delays.add(-1L);
			}

			@Override
			public void printAtSpeed(String message, Style style, long delayMs)
			{
				delays.add(delayMs);
			}

			@Override
			public String readLine()
			{
				return null;
			}

			@Override
			public void clearScreen()
			{
			}

			@Override
			public void setTitle(String title)
			{
			}
		};
		RPGGame.setIO(recording);
		Typewriter.Type("base speed line");
		Typewriter.pushDelay(2L);
		try
		{
			Typewriter.Type("familiar description");
			Typewriter.pushDelay(5L);
			try
			{
				Typewriter.Type("nested repeat");
			} finally
			{
				Typewriter.popDelay();
			}
			Typewriter.Type("still familiar");
		} finally
		{
			Typewriter.popDelay();
		}
		Typewriter.Type("base again");
		assertEquals(List.of(-1L, 2L, 5L, 2L, -1L), delays);
	}

	@Test
	void townVisitedAndExaminedPersistPerCharacter(@TempDir Path home) throws Exception
	{
		List<String> lines = new ArrayList<>(CREATE);
		lines.addAll(List.of(
				"walk north", "walk west", // gate -> south street -> Rose's shop
				"examine sign", "examine banana",
				"save and quit", "quit"));
		run(home, lines);
		Character loaded = Load.read(home.resolve("characters").resolve("Looker.char"));
		assertNotNull(loaded);
		assertTrue(loaded.visitedTiles.contains("gate"), loaded.visitedTiles.toString());
		assertTrue(loaded.visitedTiles.contains("shop"), loaded.visitedTiles.toString());
		assertTrue(loaded.examinedTiles.contains("shop"),
				"successful examine marks the tile familiar");
		assertEquals(1, loaded.examinedTiles.size(),
				"failed examine (banana) marks nothing new");
	}

	@Test
	void dungeonExaminedAndDescriptionsPersistInRun(@TempDir Path home) throws Exception
	{
		List<String> lines = new ArrayList<>(CREATE);
		lines.addAll(List.of(
				"enter dungeon", "examine walls", "quit", "quit"));
		run(home, lines);
		Path runFile = home.resolve("characters").resolve("Looker.run");
		RunSave run = RunSave.read(runFile);
		assertNotNull(run);
		assertTrue(run.dungeon.rooms.stream().anyMatch(room -> room.examined),
				"examined persisted in .run");
		assertTrue(run.dungeon.rooms.stream()
				.anyMatch(room -> room.visited && room.descriptionsShown >= 1),
				"descriptionsShown persisted in .run");

		// Old .run without the new keys: a visited room resumes as a
		// repeat visit, not a first.
		String json = Files.readString(runFile);
		json = json.replaceAll("\"descriptions_shown\": \\d+,?\\s*", "");
		json = json.replaceAll("\"examined\": (true|false),?\\s*", "");
		Files.writeString(runFile, json);
		RunSave old = RunSave.read(runFile);
		assertNotNull(old);
		assertTrue(old.dungeon.rooms.stream()
				.filter(room -> room.visited)
				.allMatch(room -> room.descriptionsShown == 1 && !room.examined),
				"old save defaults: visited = repeat tier");
		assertTrue(old.dungeon.rooms.stream()
				.filter(room -> !room.visited)
				.allMatch(room -> room.descriptionsShown == 0),
				"old save defaults: unvisited = first tier");
	}

	private String run(Path home, List<String> lines)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			FakeIO io = new FakeIO(lines);
			RPGGame.setIO(io);
			new Game(io, List.of()).StartGame();
			return io.output();
		} finally
		{
			restoreHome(previousHome);
		}
	}

	private static void restoreHome(String previousHome)
	{
		if (previousHome == null)
		{
			System.clearProperty("rpg.home");
		} else
		{
			System.setProperty("rpg.home", previousHome);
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
