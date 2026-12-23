package com.rohzek.rpg.game.npc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;
import java.util.Random;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Exploration;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.RunSave;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Dungeon NPCs under town rules: real class/gear/abilities, wounded
 * healing, steal/attack/defuse, loot pool, and the persistent
 * npcs/ registry with returning NPCs. Plus player paladin gates.
 */
class DungeonNpcTest
{
	@TempDir
	Path home;

	private String oldHome;

	@BeforeEach
	void useTempHome()
	{
		oldHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
	}

	@AfterEach
	void restoreHome()
	{
		if (oldHome == null)
		{
			System.clearProperty("rpg.home");
		} else
		{
			System.setProperty("rpg.home", oldHome);
		}
	}

	private Character character(String className, int level)
	{
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass(className);
		character.setAlignment("Lawful Good");
		character.GenerateStats();
		character.setGod("Pelor");
		character.grantStartingLoadout();
		character.level = level;
		character.health.max = 60;
		character.health.current = 60;
		return character;
	}

	private Room npcRoom(Dungeon dungeon, String kind)
	{
		for (Room room : dungeon.rooms)
		{
			if (room.npcKind != null && (kind == null || kind.equals(room.npcKind)))
			{
				return room;
			}
		}
		return null;
	}

	private Dungeon dungeonWithNpc(String kind)
	{
		for (long seed = 1; seed < 500; seed++)
		{
			Dungeon dungeon = Dungeon.generate(seed, 1);
			if (npcRoom(dungeon, kind) != null)
			{
				return dungeon;
			}
		}
		throw new AssertionError("no dungeon with npc kind " + kind);
	}

	@Test
	void dungeonNpcsHaveLegalClassGearAcrossSeeds()
	{
		int npcs = 0;
		boolean[] classesSeen = new boolean[12];
		for (long seed = 1; seed <= 300; seed++)
		{
			Dungeon dungeon = Dungeon.generate(seed, 1 + (int) (seed % 3));
			for (Room room : dungeon.rooms)
			{
				if (room.npcKind == null)
				{
					continue;
				}
				npcs++;
				assertFalse(room.kind == Room.Kind.START || room.kind == Room.Kind.BOSS);
				NpcSheet sheet = room.npcSheet();
				assertTrue(sheet.gearIsClassLegal(),
						sheet.className + " gear " + sheet.gearNames());
				assertEquals(1, sheet.toEnemy(room.npcHp, 0, 0, 0, false).actions.size());
				if (sheet.className.equals("Rogue") || sheet.className.equals("Monk"))
				{
					assertEquals(null, sheet.shieldName);
				}
				if (sheet.className.equals("Monk"))
				{
					assertTrue(sheet.armorNames.isEmpty());
					assertEquals(10 + NpcSheet.mod(sheet.stats[1]) + NpcSheet.mod(sheet.stats[4]),
							sheet.ac());
				}
				for (int i = 0; i < NpcSheet.CLASSES.length; i++)
				{
					if (NpcSheet.CLASSES[i].equals(sheet.className))
					{
						classesSeen[i] = true;
					}
				}
				if ("wounded".equals(room.npcKind))
				{
					assertTrue(room.npcHp < room.npcMaxHp, "wounded starts hurt");
					assertTrue(room.npcRewardCoins.totalCopper() > 0);
				}
			}
		}
		assertTrue(npcs > 100, "npcs=" + npcs);
		for (boolean seen : classesSeen)
		{
			assertTrue(seen, "all twelve classes appear");
		}
	}

	@Test
	void playerPaladinLevelGatesAndPersistence()
	{
		Character paladin = character("Paladin", 1);
		assertEquals(5, paladin.layOnHandsMax());
		assertEquals(0, paladin.smiteMax());
		paladin.level = 2;
		assertEquals(2, paladin.smiteMax());
		paladin.level = 5;
		assertEquals(25, paladin.layOnHandsMax());
		assertEquals(4, paladin.smiteMax());
		assertEquals(2, paladin.greaterSmiteMax());
		paladin.health.current = 40;
		assertEquals(10, paladin.layOnHands(10));
		assertEquals(15, paladin.layOnHandsRemaining());
		assertTrue(paladin.spendSmite(false));
		assertEquals(3, paladin.smiteRemaining());
		Character loaded = Load.fromJson(Save.toJson(paladin));
		assertEquals(15, loaded.layOnHandsRemaining());
		assertEquals(3, loaded.smiteRemaining());
		loaded.restorePaladinResources();
		assertEquals(25, loaded.layOnHandsRemaining());
		assertEquals(4, loaded.smiteRemaining());
	}

	@Test
	void woundedHealedByPaladinRewardAndRegistry()
	{
		Dungeon dungeon = dungeonWithNpc("wounded");
		Room room = npcRoom(dungeon, "wounded");
		Character paladin = character("Paladin", 5);
		NpcRegistry.adoptDungeon(dungeon, paladin.name, new Random(1));
		assertNotNull(room.npcId);
		assertTrue(Files.exists(NpcRegistry.fileFor(room.npcId)), "sheet file created");
		ScriptedIO io = new ScriptedIO(List.of("talk", "heal", "quit"));
		RPGGame.setIO(io);
		Rng.seed(3);
		new Exploration(io, paladin, dungeon, room.id, room.id, false).run();
		String out = io.output();
		assertTrue(out.contains("Talking with " + room.npcPersonalName), out);
		assertTrue(out.contains("Options: heal"), out);
		assertTrue(room.npcResolved, out);
		assertTrue(room.npcHealedFlag);
		assertTrue(room.npcOpinion >= 25);
		assertTrue(paladin.layOnHandsRemaining() < 25, "pool spent");
		NpcRegistry.Record record = NpcRegistry.byId(room.npcId);
		assertNotNull(record);
		assertTrue(record.healed && record.helped && record.alive);
		assertEquals(room.npcPersonalName, record.sheet.name);
	}

	@Test
	void woundedPotionPartialAndLeaveReturn()
	{
		Dungeon dungeon = dungeonWithNpc("wounded");
		Room room = npcRoom(dungeon, "wounded");
		room.npcHp = Math.max(1, room.npcMaxHp - 14);
		Character fighter = character("Fighter", 2);
		fighter.inventory.items.add(Items.LESSER_POTION_OF_HEALING.copy());
		NpcRegistry.adoptDungeon(dungeon, fighter.name, new Random(2));
		ScriptedIO io = new ScriptedIO(List.of("give potion", "quit"));
		RPGGame.setIO(io);
		Rng.seed(5);
		new Exploration(io, fighter, dungeon, room.id, room.id, false).run();
		assertFalse(room.npcResolved, "lesser potion only stabilizes: " + io.output());
		assertTrue(room.npcPresent(), "left wounded remain for return");
		assertTrue(room.npcPartialReward);
		// Persistence in .run shape.
		String json = RunSave.of(fighter, dungeon, room.id, room.id, false, null).toJson();
		RunSave loaded = RunSave.fromJson(json);
		Room loadedRoom = loaded.dungeon.room(room.id);
		assertEquals(room.npcId, loadedRoom.npcId);
		assertEquals(room.npcClass, loadedRoom.npcClass);
		assertEquals(room.npcHp, loadedRoom.npcHp);
		assertEquals(room.npcOpinion, loadedRoom.npcOpinion);
	}

	@Test
	void stealAttackDefuseAndLootPool()
	{
		// Attack a weak NPC with a strong character: death -> loot pool.
		Dungeon dungeon = dungeonWithNpc(null);
		Room room = npcRoom(dungeon, null);
		room.npcHp = 1;
		Character fighter = character("Fighter", 5);
		fighter.stats.core.strength = 30;
		fighter.inventory.items.add(Items.byName("Longsword+3") == null
				? Items.LONGSWORD.copy() : Items.byName("Longsword+3").copy());
		fighter.equipItem(fighter.inventory.items.get(fighter.inventory.items.size() - 1), false);
		NpcRegistry.adoptDungeon(dungeon, fighter.name, new Random(4));
		List<String> gear = room.npcSheet().gearNames();
		ScriptedIO io = new ScriptedIO(List.of("attack", "attack", "attack", "attack", "quit"));
		RPGGame.setIO(io);
		Rng.seed(9);
		new Exploration(io, fighter, dungeon, room.id, room.id, false).run();
		assertTrue(room.npcDead, io.output());
		for (String name : gear)
		{
			assertTrue(room.lootItems.contains(name), name + " in loot pool");
		}
		assertFalse(NpcRegistry.byId(room.npcId).alive, "sheet marked deceased");

		// Defuse: charismatic character talks an NPC down.
		Dungeon dungeon2 = dungeonWithNpc(null);
		Room room2 = npcRoom(dungeon2, null);
		Character bardish = character("Paladin", 5);
		bardish.stats.core.charisma = 30;
		NpcRegistry.adoptDungeon(dungeon2, bardish.name, new Random(6));
		ScriptedIO io2 = new ScriptedIO(List.of("attack", "defuse", "defuse", "defuse", "quit"));
		RPGGame.setIO(io2);
		Rng.seed(13);
		new Exploration(io2, bardish, dungeon2, room2.id, room2.id, false).run();
		assertTrue(io2.output().contains("lowers their"), io2.output());
		assertFalse(room2.npcDead);
		assertTrue(room2.npcOpinion < 0, "defuse costs opinion");
	}

	@Test
	void returningNpcPreservesIdentityOpinionAndDeadExcluded()
	{
		Dungeon first = dungeonWithNpc(null);
		Room room = npcRoom(first, null);
		NpcRegistry.adoptDungeon(first, "Testa", new Random(1));
		room.npcOpinion = 40;
		room.npcHelped = true;
		room.npcHealedFlag = true;
		NpcRegistry.updateFromRoom(room, "Testa");
		String id = room.npcId;
		String name = room.npcPersonalName;

		// Force return draws until adopted (35% per room, weighted).
		boolean returned = false;
		for (int attempt = 0; attempt < 60 && !returned; attempt++)
		{
			Dungeon next = dungeonWithNpc(null);
			NpcRegistry.adoptDungeon(next, "OtherChar", new Random(100 + attempt));
			for (Room candidate : next.rooms)
			{
				if (id.equals(candidate.npcId))
				{
					returned = true;
					assertEquals(name, candidate.npcPersonalName);
					assertEquals(40, candidate.npcOpinion);
					assertTrue(candidate.npcReturning);
					assertTrue(candidate.npcHealedFlag);
				}
			}
		}
		assertTrue(returned, "helped NPC returns eventually");

		// Dead never returns.
		room.npcDead = true;
		NpcRegistry.updateFromRoom(room, "Testa");
		assertFalse(NpcRegistry.byId(id).alive);
		for (int attempt = 0; attempt < 30; attempt++)
		{
			Dungeon next = dungeonWithNpc(null);
			NpcRegistry.adoptDungeon(next, "OtherChar", new Random(500 + attempt));
			for (Room candidate : next.rooms)
			{
				assertFalse(id.equals(candidate.npcId), "dead NPC returned");
			}
		}
		// Clear registry scoping: sheets gone, other files untouched.
		assertTrue(NpcRegistry.count() > 0);
		int cleared = NpcRegistry.clear();
		assertTrue(cleared > 0);
		assertEquals(0, NpcRegistry.count());
	}

	@Test
	void townNpcSheetsSyncToRegistry()
	{
		com.rohzek.rpg.game.town.Town town = new com.rohzek.rpg.game.town.Town();
		town.syncNpcSheets();
		for (String id : List.of("town-rose", "town-elior", "town-erika"))
		{
			NpcRegistry.Record record = NpcRegistry.byId(id);
			assertNotNull(record, id);
			assertEquals("town", record.origin);
		}
		assertEquals("Paladin", NpcRegistry.byId("town-erika").sheet.className);
		assertEquals(null, NpcRegistry.byId("town-rose").sheet.shieldName);
	}

	static class ScriptedIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();

		ScriptedIO(List<String> lines)
		{
			this.lines.addAll(lines);
		}

		String output()
		{
			return out.toString();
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
		public boolean interactive()
		{
			return false;
		}

		@Override
		public void clearScreen()
		{
		}

		@Override
		public void setTitle(String title)
		{
		}
	}
}
