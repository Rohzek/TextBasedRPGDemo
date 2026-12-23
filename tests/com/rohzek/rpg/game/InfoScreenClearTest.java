package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.util.GameIO;

/**
 * Regression (Erika): the 'character' option dumped the sheet onto
 * the scene behind it instead of starting on a cleared screen.
 * Info screens (character, inventory, help, map, settings; equip
 * already did) clear first, then the existing press-Enter pause
 * clears again and the scene redraws -- in town and in the dungeon.
 * FakeIO records clears as "[clear]" lines.
 */
class InfoScreenClearTest
{
	@Test
	void townAndDungeonInfoScreensStartClearedThenPauseAndRedraw(@TempDir Path home)
	{
		FakeIO io = run(home, true, List.of(
				"", // welcome pause
				"new", "female", "ClearTest", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"", // intro pause before town
				"character", "", // sheet, pause, tile redraws
				"inventory", "",
				"help", "",
				"map", "",
				"settings", "back", "",
				"equip", "back", "",
				"enter dungeon", "", // descent pause
				"character", "", // sheet, pause, room redraws
				"inventory", "",
				"help", "",
				"map", "",
				"quit", "", // camp farewell pause
				"quit"));
		String out = io.output();

		// Town character sheet (after the creation summary's copy):
		// clear immediately before it, pause after it, then the
		// tile scene redraws.
		int sheet = out.indexOf("Name: ClearTest", out.indexOf("Town Gate"));
		assertTrue(sheet > 0, out);
		assertTrue(out.substring(0, sheet).endsWith("[clear]\n\n"),
				"sheet must start on a cleared screen:\n" + out);
		int sheetPause = out.indexOf("Press Enter to continue", sheet);
		int tileRedraw = out.indexOf("Town Gate", sheetPause);
		assertTrue(sheetPause > sheet && tileRedraw > sheetPause, out);

		// Town inventory / help / map / settings / equip all start
		// cleared too (equip already did; pinned here).
		assertTrue(out.contains("[clear]\n\nPurse:"), out);
		assertTrue(out.contains("[clear]\nWalk with walk/go"), out);
		assertTrue(out.contains("[clear]\nMap -- "), out);
		assertTrue(out.contains("[clear]\n\n=== Settings ==="), out);

		// Dungeon character sheet: same flow against the room scene.
		int dungeonSheet = out.indexOf("Name: ClearTest", out.indexOf("-- Floor "));
		assertTrue(dungeonSheet > sheet, out);
		assertTrue(out.substring(0, dungeonSheet).endsWith("[clear]\n\n"),
				"dungeon sheet must start on a cleared screen:\n" + out);
		int dungeonPause = out.indexOf("Press Enter to continue", dungeonSheet);
		int roomRedraw = out.indexOf("-- Floor ", dungeonPause);
		assertTrue(dungeonPause > dungeonSheet && roomRedraw > dungeonPause, out);
		assertTrue(out.contains("[clear]\n\nCommands:"), out);
	}

	@Test
	void pipedInputStillClearsSheetButSkipsPause(@TempDir Path home)
	{
		FakeIO io = run(home, false, List.of(
				"new", "female", "PipeClear", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"character", "save and quit", "quit"));
		String out = io.output();
		int sheet = out.indexOf("Name: PipeClear", out.indexOf("Town Gate"));
		assertTrue(sheet > 0, out);
		assertTrue(out.substring(0, sheet).endsWith("[clear]\n\n"), out);
		assertFalse(out.contains("Press Enter to continue"), out);
	}

	private FakeIO run(Path home, boolean interactive, List<String> lines)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			FakeIO io = new FakeIO(lines, interactive);
			RPGGame.setIO(io);
			new Game(io, List.of()).StartGame();
			return io;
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
		private final boolean interactive;

		FakeIO(List<String> lines, boolean interactive)
		{
			this.lines.addAll(lines);
			this.interactive = interactive;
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
			out.append("[clear]\n");
		}

		@Override
		public void setTitle(String title)
		{
		}

		@Override
		public boolean interactive()
		{
			return interactive;
		}

		String output()
		{
			return out.toString();
		}
	}
}
