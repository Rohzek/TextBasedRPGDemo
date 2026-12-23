package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;
import java.util.Random;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.race.Race;
import com.rohzek.rpg.game.character.race.Races;
import com.rohzek.rpg.game.dungeon.Direction;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.EnemyFactory;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.RunSave;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Erika's 2026-12-22 playtest notes: hard combat with headroom,
 * small improving merchant stock, name matching, scene flow data
 * (entered-from), detailed look, one weapon per enemy, color
 * coding, and choosing character age.
 */
class PlaytestNotesTest
{
	private Character freshCharacter()
	{
		Rng.seed(11);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		return character;
	}

	// ------------------------------------------------------------------
	// Merchant tiers
	// ------------------------------------------------------------------

	@Test
	void merchantStockStartsSmallAndImprovesWithBosses()
	{
		// Town overhaul: Rose's stock is finite and shipments arrive
		// once, when the town's best boss count crosses thresholds.
		Town town = new Town();
		List<String> tier1 = town.stockNames();
		assertTrue(tier1.size() >= 6 && tier1.size() <= 9, tier1.toString());
		assertTrue(tier1.contains("Leather Breastplate"));
		assertTrue(tier1.contains("Shortsword"));
		assertFalse(tier1.contains("Longsword"), "no longsword at first start");
		assertFalse(tier1.stream().anyMatch(n -> n.contains("Kite")), "no kite shield at first start");
		assertFalse(tier1.stream().anyMatch(n -> n.contains("Studded")), "no studded at first start");
		assertFalse(tier1.contains("Small Potion of Healing"), "no better potions at first start");
		assertEquals(10, town.stockQuantity("Lesser Potion of Healing"));

		assertTrue(town.noteBossesBeaten(1));
		assertTrue(town.stockNames().contains("Longsword"));
		assertEquals(1, town.stockQuantity("Longsword"), "exactly one longsword, ever");
		assertFalse(town.noteBossesBeaten(1), "shipments arrive once");
		assertEquals(1, town.stockQuantity("Longsword"));
		town.noteBossesBeaten(2);
		assertTrue(town.stockNames().contains("Studded Leather Breastplate"));
		town.noteBossesBeaten(3);
		assertTrue(town.stockNames().contains("Iron Breastplate"));
		town.noteBossesBeaten(99);
		assertEquals(Town.MAX_TIER, town.shipmentsDelivered);
		assertFalse(town.tierHint(freshCharacter()).isBlank());
		assertTrue(new Town().tierHint(freshCharacter()).contains("boss"));
	}

	@Test
	void bossesBeatenPersistsInCharSave()
	{
		Character character = freshCharacter();
		character.bossesBeaten = 2;
		Character loaded = Load.fromJson(Save.toJson(character));
		assertNotNull(loaded);
		assertEquals(2, loaded.bossesBeaten);
		// Old saves without the field load as 0.
		String oldJson = Save.toJson(character).replaceAll(",\\s*\"bosses_beaten\": 2", "");
		Character oldLoaded = Load.fromJson(oldJson);
		assertNotNull(oldLoaded);
		assertEquals(0, oldLoaded.bossesBeaten);
	}

	private static List<String> names(List<Item> items)
	{
		List<String> names = new ArrayList<>();
		for (Item item : items)
		{
			names.add(item.name);
		}
		return names;
	}

	// ------------------------------------------------------------------
	// Name matching
	// ------------------------------------------------------------------

	@Test
	void nameMatcherHandlesRealTyping()
	{
		Town town = new Town();
		List<Item> stock = new ArrayList<>();
		for (String name : town.stockNames())
		{
			stock.add(Items.byName(name));
		}
		assertEquals("Leather Breastplate", Items.matchIn(stock, "leather breastplate").item.name);
		assertEquals("Leather Breastplate", Items.matchIn(stock, "Leather Breast Plate").item.name);
		assertEquals("Leather Breastplate", Items.matchIn(stock, "breastplate leather").item.name);
		assertEquals("Leather Breastplate", Items.matchIn(stock, "breastplate").item.name);
		assertEquals("Wooden Buckler", Items.matchIn(stock, "buckler").item.name);
		assertEquals("Lesser Potion of Healing", Items.matchIn(stock, "heal potion").item.name);
		assertNull(Items.matchIn(stock, "longsword").item);
		assertTrue(Items.matchIn(stock, "longsword").ambiguous.isEmpty());

		// Ambiguous: several leather pieces.
		Items.Match leather = Items.matchIn(stock, "leather");
		assertNull(leather.item);
		assertTrue(leather.ambiguous.size() >= 3, leather.ambiguous.toString());

		// Exact name wins over ambiguity.
		List<Item> pack = List.of(Items.byName("Longsword"), Items.byName("Longsword+1"),
				Items.byName("Shortsword"));
		assertEquals("Longsword", Items.matchIn(pack, "longsword").item.name);
		Items.Match sword = Items.matchIn(pack, "sword");
		assertNull(sword.item);
		assertTrue(sword.ambiguous.size() >= 2);
	}

	// ------------------------------------------------------------------
	// One weapon per enemy
	// ------------------------------------------------------------------

	@Test
	void everyEnemyCarriesExactlyOneWeapon()
	{
		for (long seed = 1; seed <= 300; seed++)
		{
			for (int floor = 1; floor <= 4; floor++)
			{
				Enemy enemy = EnemyFactory.randomEnemy(floor, new Random(seed * 31 + floor));
				assertEquals(1, enemy.actions.size(),
						enemy.name + " seed " + seed + " floor " + floor);
				Enemy boss = EnemyFactory.boss(floor, new Random(seed * 17 + floor));
				assertEquals(1, boss.actions.size(), boss.name);
				Enemy mimic = EnemyFactory.mimic(floor, new Random(seed));
				assertEquals(1, mimic.actions.size(), "mimic");
			}
			Dungeon dungeon = Dungeon.generate(seed, 1 + (int) (seed % 3));
			for (Room room : dungeon.rooms)
			{
				if (room.enemyName != null)
				{
					assertEquals(1, room.enemyActions.size(),
							room.enemyName + " in dungeon seed " + seed);
				}
			}
		}
	}

	// ------------------------------------------------------------------
	// Entered-from + look detail, persisted in run save
	// ------------------------------------------------------------------

	@Test
	void enteredFromAndLookSurviveRunSaveRoundTrip()
	{
		Character character = freshCharacter();
		Dungeon dungeon = Dungeon.generate(42, 1);
		for (Room room : dungeon.rooms)
		{
			assertFalse(room.lookDescription.isBlank(), "look detail missing");
			assertFalse(room.lookDescription.equals(room.description),
					"look must differ from entry description");
		}
		RunSave run = RunSave.of(character, dungeon, dungeon.startId, dungeon.startId, false,
				Direction.SOUTH);
		RunSave loaded = RunSave.fromJson(run.toJson());
		assertNotNull(loaded);
		assertEquals(Direction.SOUTH, loaded.enteredFrom);
		assertEquals(dungeon.start().lookDescription, loaded.dungeon.start().lookDescription);
		// Old run saves without entered_from still load.
		String oldJson = run.toJson().replaceAll("(?m)^.*\"entered_from\".*\\n", "");
		RunSave oldLoaded = RunSave.fromJson(oldJson);
		assertNotNull(oldLoaded);
		assertNull(oldLoaded.enteredFrom);
	}

	// ------------------------------------------------------------------
	// Color coding
	// ------------------------------------------------------------------

	@Test
	void colorSettingPersistsAndDefaultsOn(@TempDir Path dir) throws Exception
	{
		boolean previous = Settings.color;
		try
		{
			// Old settings file without the color key: default on.
			Files.writeString(dir.resolve("settings.json"),
					"{\"measurements\": \"imperial\", \"type_speed\": 20}");
			Settings.color = true;
			Settings.Check(dir);
			assertTrue(Settings.color);
			Settings.color = false;
			Settings.Save();
			Settings.color = true;
			Settings.Load();
			assertFalse(Settings.color);
		} finally
		{
			Settings.color = previous;
		}
	}

	// ------------------------------------------------------------------
	// Age choice
	// ------------------------------------------------------------------

	@Test
	void ageRangesCoverEveryRace()
	{
		for (Race race : Races.RACES)
		{
			int[] range = Races.ageRange(race.name);
			assertTrue(range[0] > 0 && range[1] > range[0], race.name);
			for (long seed = 1; seed <= 50; seed++)
			{
				Rng.seed(seed);
				int age = Races.rollAge(race.name);
				assertTrue(age >= range[0] && age <= range[1],
						race.name + " rolled " + age);
			}
		}
		// The preserved quirk: Half-Elf/Half-Orc use the default range.
		assertEquals(16, Races.ageRange("Half-Elf")[0]);
		assertEquals(35, Races.ageRange("Half-Orc")[1]);
	}

	@Test
	void ageChoiceRepromptsAndSaves(@TempDir Path home) throws Exception
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			ScriptedIO io = new ScriptedIO(List.of(
					"new", "female", "Ageless", "Elf",
					"999", // out of range: reprompt
					"abc", // non-numeric: reprompt
					"120", // in Elf range
					"Fighter", "4", "", "", "yes", "save and quit", "quit"));
			RPGGame.setIO(io);
			new Game(io, List.of()).StartGame();
			assertTrue(io.output().contains("18 to 135"), io.output());
			Path save = home.resolve("characters").resolve("Ageless.char");
			assertTrue(Files.exists(save), "character saved");
			Character loaded = Load.read(save);
			assertNotNull(loaded);
			assertEquals(120, loaded.race.age);
			assertTrue(loaded.toString().contains("Age: 120"));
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

	@Test
	void ageBlankKeepsRolledAgeInRange(@TempDir Path home) throws Exception
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			ScriptedIO io = new ScriptedIO(List.of(
					"new", "female", "Blankage", "Dwarf", "random",
					"Fighter", "4", "", "", "yes", "save and quit", "quit"));
			RPGGame.setIO(io);
			new Game(io, List.of()).StartGame();
			Character loaded = Load.read(home.resolve("characters").resolve("Blankage.char"));
			assertNotNull(loaded);
			int[] range = Races.ageRange("Dwarf");
			assertTrue(loaded.race.age >= range[0] && loaded.race.age <= range[1],
					"age " + loaded.race.age);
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

	/** Line-fed GameIO for scripted flows; non-interactive (no pauses). */
	static class ScriptedIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();

		ScriptedIO(List<String> lines)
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

	// ------------------------------------------------------------------
	// Balance simulation (loose bounds; docs/BALANCE.md has the table)
	// ------------------------------------------------------------------

	@Test
	void floorOneBossBalanceTargets()
	{
		// Profiles from docs/BALANCE.md: HP13, attack +3 (Str 14 +
		// proficiency), damage adds Str mod +2.
		double dagger = bossWinRate(11, 4, 0, 1);
		double modest = bossWinRate(17, 6, 3, 1);
		double best = bossWinRate(20, 8, 3, 2);
		assertTrue(dagger < 0.20, "dagger-only boss win rate " + dagger);
		assertTrue(modest > 0.35 && modest < 0.85, "modest boss win rate " + modest);
		assertTrue(best > modest, "best gear must beat modest");
	}

	/** Simulate floor-1 boss fights with the real boss stats. */
	private double bossWinRate(int playerAc, int weaponDie, int potions, int potionDice)
	{
		Random random = new Random(1234);
		int trials = 4000;
		int wins = 0;
		for (int trial = 0; trial < trials; trial++)
		{
			Enemy boss = EnemyFactory.boss(1, new Random(trial * 7919L));
			int playerHp = 13;
			int bossHp = boss.hp;
			int pots = potions;
			String damage = boss.actions.get(0).hit;
			boolean playerFirst = random.nextInt(20) + 2 >= random.nextInt(20) + 2;
			for (int round = 0; round < 200 && playerHp > 0 && bossHp > 0; round++)
			{
				for (int turn = 0; turn < 2 && playerHp > 0 && bossHp > 0; turn++)
				{
					boolean playerTurn = (turn == 0) == playerFirst;
					if (playerTurn)
					{
						if (pots > 0 && playerHp <= 6)
						{
							pots--;
							int heal = potionDice == 1 ? random.nextInt(4) + 2
									: random.nextInt(4) + random.nextInt(4) + 4;
							playerHp = Math.min(13, playerHp + heal);
						} else if (random.nextInt(20) + 1 + 3 >= boss.ac)
						{
							bossHp -= Math.max(1, random.nextInt(weaponDie) + 1 + 2);
						}
					} else if (random.nextInt(20) + 1 + boss.attackBonus >= playerAc)
					{
						playerHp -= Math.max(1, rollDice(damage, random));
					}
				}
			}
			if (bossHp <= 0 && playerHp > 0)
			{
				wins++;
			}
		}
		return (double) wins / trials;
	}

	private static int rollDice(String notation, Random random)
	{
		// Handles the action dice used here: 1d8+1, 1d6+2, 1d4+2...
		String[] parts = notation.split("d|\\+");
		int count = parts[0].isEmpty() ? 1 : Integer.parseInt(parts[0]);
		int sides = Integer.parseInt(parts[1]);
		int bonus = parts.length > 2 ? Integer.parseInt(parts[2]) : 0;
		int total = bonus;
		for (int i = 0; i < count; i++)
		{
			total += random.nextInt(sides) + 1;
		}
		return total;
	}
}
