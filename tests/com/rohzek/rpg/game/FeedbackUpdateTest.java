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
import com.rohzek.rpg.game.town.TownMap;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Settings;

/**
 * Feedback update: staircase wording, typed talk variants, the inn
 * room as its own tile, discovered-only map + show_map setting.
 * (The web "talk only refreshes" bug was UI-side -- buttons tappable
 * before readLine was pending queued 'talk' into the Press-Enter
 * pause; engine side, pauses now discard already-queued input so a
 * stale Enter can't clear dialogue unread.)
 */
class FeedbackUpdateTest
{
	private static final List<String> CREATE = List.of(
			"new", "female", "Feed", "Human", "30", "Common",
			"Cleric", "4", "", "", "", "yes");

	/** Gate -> north -> north (square) -> east (market) -> north (inn). */
	private static final List<String> TO_INN = List.of(
			"north", "north", "east", "north");

	@Test
	void staircaseWording(@TempDir Path home)
	{
		FakeIO io = run(home, concat(CREATE,
				List.of("examine staircase", "save and quit", "quit")));
		assertTrue(io.output().contains("a staircase going down"), io.output());
		assertFalse(io.output().contains("a stair going"), io.output());
	}

	@Test
	void typedTalkVariantsWork(@TempDir Path home)
	{
		// Bank tile is east of the gate; talk to Elior by name, then
		// bare talk inside the bank menu, then a named talk for
		// someone elsewhere (directions, not a silent refresh).
		FakeIO io = run(home, concat(CREATE, List.of(
				"east", "talk to Elior", "goodbye", "bank",
				"speak with Elior", "goodbye",
				"leave", "talk Rose", "talk Nobody",
				"save and quit", "quit")));
		String out = io.output();
		assertTrue(out.contains("Elior"), out);
		assertTrue(out.contains("Rose's shop is on South Street"), out);
		assertTrue(out.contains("No one called"), out);
	}

	@Test
	void innRoomDoorPromptStoreRetrieveBack(@TempDir Path home)
	{
		FakeIO io = run(home, concat(CREATE, TO_INN, List.of(
				"enter room", "no",          // decline at the door
				"enter room", "yes",         // pay 2gp lifetime, go up
				"unequip dagger", "store dagger", "inventory", "retrieve dagger",
				"talk", "steal", "inn",      // nobody/services up here
				"back",                      // downstairs to inn tile
				"enter room",                // paid: straight in
				"leave",
				"save and quit", "quit")));
		String out = io.output();
		assertTrue(out.contains("Your Room at the Inn"), out);
		assertTrue(out.contains("Stored in the chest:"), out);
		assertTrue(out.contains("In your pack:"), out);
		assertTrue(out.contains("Stored the Dagger"), out);
		assertTrue(out.contains("Retrieved the Dagger"), out);
		assertTrue(out.contains("No one up here but you"), out);
		assertTrue(out.contains("no one up here to steal from"), out);
		assertTrue(out.contains("downstairs"), out);
	}

	@Test
	void innRoomTileIsDoorOnlyAndLampNeverWandersIn()
	{
		assertEquals(14, TownMap.TILES.size());
		assertEquals(List.of(TownMap.INN),
				new ArrayList<>(TownMap.exits(TownMap.INN_ROOM).values()));
		assertFalse(TownMap.exits(TownMap.INN).containsValue(TownMap.INN_ROOM),
				"walking north from the inn must not enter the room");
		assertTrue(TownMap.allReachable());
	}

	@Test
	void mapShowsDiscoveredOnlyAndSettingPersists(@TempDir Path home)
			throws Exception
	{
		FakeIO io = run(home, concat(CREATE, List.of(
				"map", "map off", "map", "map on",
				"save and quit", "quit")));
		String out = io.output();
		assertTrue(out.contains("@"), out);
		assertTrue(out.contains("Gate"), out);
		// Undiscovered landmarks stay off the map.
		assertFalse(out.contains("Graveyard"), out);
		assertTrue(out.contains("Map: off"), out);
		assertTrue(Settings.showMap, "map on re-enables");
		String json = Files.readString(home.resolve("settings/settings.json"));
		assertTrue(json.contains("\"show_map\": true"), json);
	}

	@Test
	void showMapDefaultsOn()
	{
		assertTrue(Settings.showMap);
	}

	@SafeVarargs
	private static List<String> concat(List<String>... parts)
	{
		List<String> all = new ArrayList<>();
		for (List<String> part : parts)
		{
			all.addAll(part);
		}
		return all;
	}

	private FakeIO run(Path home, List<String> lines)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			FakeIO io = new FakeIO(lines);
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
			out.append("[clear]\n");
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
