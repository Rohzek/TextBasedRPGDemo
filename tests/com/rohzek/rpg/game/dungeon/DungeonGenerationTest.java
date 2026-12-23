package com.rohzek.rpg.game.dungeon;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;

class DungeonGenerationTest
{
	@Test
	void thousandSeedsAreSolvableWindingAndBranched()
	{
		int withDeadEnds = 0;
		for (long seed = 1; seed <= 1000; seed++)
		{
			int floor = 1 + (int) (seed % 3);
			Dungeon dungeon = Dungeon.generate(seed, floor);

			List<Integer> path = dungeon.shortestPath();
			assertFalse(path.isEmpty(), "seed " + seed + " unsolvable");
			assertEquals(dungeon.startId, path.get(0).intValue());
			assertEquals(dungeon.bossId, path.get(path.size() - 1).intValue());
			assertTrue(path.size() - 1 >= 7 + floor,
					"seed " + seed + " path too short: " + (path.size() - 1));
			assertTrue(dungeon.pathDirectionChanges(path) >= 2,
					"seed " + seed + " path too straight");

			Room start = dungeon.start();
			Room boss = dungeon.bossRoom();
			int manhattan = Math.abs(start.x - boss.x) + Math.abs(start.y - boss.y);
			assertTrue(manhattan >= 6, "seed " + seed + " start/boss too close");

			assertEquals(Room.Kind.START, start.kind);
			assertFalse(start.hasLiveEnemy(), "seed " + seed + " start not safe");
			assertEquals(Room.Kind.BOSS, boss.kind);
			assertTrue(boss.boss && boss.hasLiveEnemy(), "seed " + seed + " boss missing");
			assertTrue(boss.enemyLootCoins.totalCopper() > 0, "seed " + seed + " boss has no guaranteed gold");

			// Nothing brutal adjacent to start: no combat/boss next door.
			for (Direction direction : start.exits)
			{
				Room next = dungeon.neighbor(start, direction);
				assertNotNull(next);
				assertFalse(next.hasLiveEnemy() && !next.mimic,
						"seed " + seed + " enemy adjacent to start");
			}

			// Every exit is reciprocal and every room described.
			for (Room room : dungeon.rooms)
			{
				assertFalse(room.description.isBlank(), "seed " + seed + " blank description");
				for (Direction direction : room.exits)
				{
					Room next = dungeon.neighbor(room, direction);
					assertNotNull(next, "seed " + seed + " exit to nowhere");
					assertTrue(next.exits.contains(direction.opposite()),
							"seed " + seed + " one-way exit");
				}
			}

			if (dungeon.deadEndCount() >= 2)
			{
				withDeadEnds++;
			}
		}
		assertTrue(withDeadEnds >= 900, "dead ends in only " + withDeadEnds + "/1000 floors");
	}

	@Test
	void sameSeedSameDungeon()
	{
		Dungeon first = Dungeon.generate(4242L, 2);
		Dungeon second = Dungeon.generate(4242L, 2);
		assertEquals(first.rooms.size(), second.rooms.size());
		for (int i = 0; i < first.rooms.size(); i++)
		{
			assertEquals(first.rooms.get(i).description, second.rooms.get(i).description);
			assertEquals(first.rooms.get(i).kind, second.rooms.get(i).kind);
			assertEquals(first.rooms.get(i).enemyName, second.rooms.get(i).enemyName);
		}
	}

	@Test
	void deeperFloorsAreBigger()
	{
		assertTrue(Dungeon.generate(7L, 5).width > Dungeon.generate(7L, 1).width);
	}
}
