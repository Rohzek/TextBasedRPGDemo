package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.dungeon.Direction;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Exploration;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.savegame.RunSave;

/**
 * "back" / "go back" / "return" / "leave" return to the last tile
 * or room. Service menus and the defeated-boss chamber keep their
 * own "leave" meaning.
 */
class BackShortcutTest
{
	private static final List<String> CREATE = List.of(
			"new", "female", "Backer", "Human", "30", "Common",
			"Cleric", "4", "", "", "", "yes");

	@Test
	void townBackTogglesAndSpawnHasNoBack(@TempDir Path home)
	{
		List<String> lines = new java.util.ArrayList<>(CREATE);
		lines.addAll(List.of(
				"back", // spawn at the gate: no way back yet
				"walk north", // gate -> South Street
				"back", // -> Town Gate
				"go back", // toggles -> South Street
				"leave", // free-exploration leave -> Town Gate
				"save and quit", "quit"));
		String out = runGame(home, lines);
		assertTrue(out.contains("There's no way back from here"), out);
		// Gate described at spawn, after back, and after leave.
		assertTrue(count(out, "=== Town Gate") >= 3, out);
		// South Street after walking north and after toggling back.
		assertTrue(count(out, "=== South Street") >= 2, out);
		assertTrue(out.contains("back"), out);
	}

	@Test
	void shopMenuLeaveStillExitsMenuNotTile(@TempDir Path home)
	{
		List<String> lines = new java.util.ArrayList<>(CREATE);
		lines.addAll(List.of(
				"walk north", "walk west", // gate -> South Street -> Rose's
				"shop", "leave", // menu leave: still on Rose's tile
				"back", // tile back -> South Street
				"save and quit", "quit"));
		String out = runGame(home, lines);
		int shopList = out.indexOf("in stock");
		int backToStreet = out.lastIndexOf("=== South Street");
		assertTrue(shopList >= 0 && backToStreet > shopList, out);
		// Rose's tile re-described after the menu closed.
		assertTrue(count(out, "=== Rose's Shop") >= 2, out);
	}

	@Test
	void dungeonBackTogglesAndSpawnHasNoBack(@TempDir Path home)
	{
		Rng.seed(7);
		Dungeon dungeon = Dungeon.generate(42, 1);
		Room start = dungeon.room(dungeon.startId);
		Direction first = null;
		for (Direction direction : Direction.values())
		{
			if (start.exits.contains(direction))
			{
				first = direction;
				break;
			}
		}
		assertNotNull(first);
		Room neighbor = dungeon.neighbor(start, first);
		assertNotNull(neighbor);

		// Spawn: back goes nowhere.
		FakeIO spawnIo = new FakeIO(List.of("back", "quit"));
		withHome(home, () -> { RPGGame.setIO(spawnIo); new Exploration(spawnIo, character(), dungeon).run(); });
		assertTrue(spawnIo.output().contains("There's no way back from here"),
				spawnIo.output());
		assertEquals(dungeon.startId, readRun(home).currentRoomId);

		// Walk out, back, back again (toggle), leave (= back).
		FakeIO io = new FakeIO(List.of(
				"walk " + first.label, "back", "return", "leave", "quit"));
		withHome(home, () -> { RPGGame.setIO(io); new Exploration(io, character(), dungeon).run(); });
		// walk->neighbor, back->start, return->neighbor, leave->start.
		assertEquals(dungeon.startId, readRun(home).currentRoomId);
		assertTrue(io.output().contains("the way back"), io.output());
	}

	@Test
	void bossChamberLeaveStillBanksLoot(@TempDir Path home)
	{
		Rng.seed(7);
		Dungeon dungeon = Dungeon.generate(42, 1);
		Room boss = dungeon.bossRoom();
		FakeIO io = new FakeIO(List.of("leave"));
		Exploration.Result[] result = new Exploration.Result[1];
		withHome(home, () -> result[0] = new Exploration(io, character(), dungeon,
				boss.id, boss.id, true).run());
		assertEquals(Exploration.Result.LEFT, result[0]);
	}

	@Test
	void titleSettingsMenuAndTownSpeedCommand(@TempDir Path home) throws Exception
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			com.rohzek.rpg.util.Settings.Check();
			List<String> lines = new java.util.ArrayList<>(List.of(
					"settings", "speed fast", "color off", "back"));
			lines.addAll(CREATE);
			lines.addAll(List.of(
					"text speed instant", "units metric", "back", // unlisted in town
					"character", "inventory",
					"save and quit", "quit"));
			String out = runGame(home, lines);
			assertTrue(out.contains("[new / load / manage saves / settings / quit]"), out);
			assertTrue(out.contains("=== Settings ==="), out);
			assertTrue(out.contains("Text speed: fast"), out);
			assertTrue(out.contains("Color: off"), out);
			assertTrue(out.contains("Text speed: instant"), out);
			assertTrue(out.contains("Units: metric"), out);
			assertTrue(out.contains(" cm"), out);
			assertTrue(out.contains(" kg"), out);
			String saved = java.nio.file.Files.readString(
					home.resolve("settings").resolve("settings.json"));
			assertTrue(saved.contains("\"type_speed\": 0"), saved);
			assertTrue(saved.contains("\"color\": false"), saved);
			assertTrue(saved.contains("\"measurements\": \"metric\""), saved);
		} finally
		{
			com.rohzek.rpg.util.Settings.typeSpeed =
					com.rohzek.rpg.util.Settings.SPEED_NORMAL;
			com.rohzek.rpg.util.Settings.color = true;
			com.rohzek.rpg.util.Settings.measurements = "imperial";
			if (previousHome == null)
			{
				System.clearProperty("rpg.home");
			} else
			{
				System.setProperty("rpg.home", previousHome);
			}
		}
	}

	private Character character()
	{
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Backer");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.setAlignment("Lawful Good");
		character.GenerateStats();
		character.setGod("Pelor");
		character.grantStartingLoadout();
		return character;
	}

	private RunSave readRun(Path home)
	{
		RunSave run = RunSave.read(
				home.resolve("characters").resolve("Backer.run"));
		assertNotNull(run);
		return run;
	}

	private int count(String text, String needle)
	{
		int total = 0;
		for (int i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1))
		{
			total++;
		}
		return total;
	}

	private void withHome(Path home, Runnable body)
	{
		String previous = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			body.run();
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

	private String runGame(Path home, List<String> lines)
	{
		FakeIO io = new FakeIO(lines);
		withHome(home, () ->
		{
			RPGGame.setIO(io);
			new Game(io, List.of()).StartGame();
		});
		return io.output();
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
