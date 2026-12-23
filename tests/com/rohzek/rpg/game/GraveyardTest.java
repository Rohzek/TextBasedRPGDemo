package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
import com.rohzek.rpg.game.dungeon.Direction;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownMap;
import com.rohzek.rpg.util.GameIO;

/**
 * Church graveyard: entered only through the church side gate, random
 * stones generated once per town, fallen characters (and killed town
 * NPCs) get memorial stones the next character can read.
 */
class GraveyardTest
{
	@Test
	void graveyardOnlyThroughChurch()
	{
		assertEquals(1, TownMap.exits(TownMap.GRAVEYARD).size());
		assertEquals(TownMap.CHURCH, TownMap.exits(TownMap.GRAVEYARD).get(Direction.SOUTH));
		assertEquals(TownMap.GRAVEYARD, TownMap.exits(TownMap.CHURCH).get(Direction.NORTH));
		for (TownMap.Tile tile : TownMap.TILES)
		{
			if (tile != TownMap.CHURCH)
			{
				assertFalse(TownMap.exits(tile).containsValue(TownMap.GRAVEYARD),
						tile.id + " must not lead to the graveyard");
			}
		}
		assertTrue(TownMap.allReachable());
	}

	@Test
	void randomStonesPersistAndResetClearsMemorials()
	{
		Town town = new Town();
		assertEquals(6, town.gravestones.size());
		assertTrue(town.gravestones.stream().noneMatch(Town.Gravestone::memorial));
		town.addMemorial("Fallen One", "Level 2 Human Cleric. Killed by a kobold.");
		Town roundTrip = Town.fromJson(town.toJson());
		assertEquals(town.gravestones, roundTrip.gravestones);
		assertEquals("Fallen One", roundTrip.newestMemorial().name());
		// Town reset deletes town.json; a fresh town regenerates random
		// stones with no memorials.
		Town fresh = new Town();
		assertTrue(fresh.gravestones.stream().noneMatch(Town.Gravestone::memorial));
	}

	@Test
	void deathAppendsMemorialReadableByNextCharacter(@TempDir Path home) throws Exception
	{
		List<String> lines = new ArrayList<>(List.of(
				"new", "female", "Doomed", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"enter dungeon", "quit", // save run, back to title
				"load", "Doomed", "abandon", "yes", // permadeath + memorial
				"new", "female", "Mourner", "Human", "30", "Common",
				"Fighter", "4", "", "", "yes",
				"walk north", "walk north", "walk east", "walk east", // to church
				"examine side gate", "walk north", // through gate to graveyard
				"look around", "examine gravestones", "examine Doomed",
				"save and quit", "quit"));
		String out = run(home, lines);
		assertTrue(out.contains("buried in the"), out);
		assertTrue(out.contains("church graveyard"), out);
		assertTrue(out.contains("Doomed (fresh)"), out);
		assertTrue(out.contains("Level 1 Human Cleric"), out);
		String townJson = Files.readString(home.resolve("town.json"));
		assertTrue(townJson.contains("\"memorial\": true"), townJson);
	}

	private String run(Path home, List<String> lines)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			FakeIO io = new FakeIO(lines);
			RPGGame.setIO(io);
			// Saves list refreshed by the game itself after creation.
			new Game(io, new ArrayList<>()).StartGame();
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
