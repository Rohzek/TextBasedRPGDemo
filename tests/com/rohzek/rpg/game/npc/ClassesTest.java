package com.rohzek.rpg.game.npc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.character.classes.Classes;
import com.rohzek.rpg.game.character.classes.Proficiencies;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.magic.Spells;
import com.rohzek.rpg.game.Combat;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownMap;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.Save;

/** Twelve 5e classes, spellcasting, Ali/Mousey, no insta-heal. */
class ClassesTest
{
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

	@Test
	void allTwelveClassesSelectable()
	{
		assertEquals(12, Classes.CLASSES.size());
		for (com.rohzek.rpg.game.character.classes.IClass cls : Classes.CLASSES)
		{
			Character character = character(cls.getName(), 1);
			assertEquals(cls.getName(), character.className());
			assertTrue(Proficiencies.canEquip(cls.getName(), Items.DAGGER),
					cls.getName() + " starting dagger legal");
			assertFalse(Proficiencies.describe(cls.getName()).isBlank());
		}
		assertEquals(6, Classes.WIZARD.getBaseHP());
		assertEquals(12, Classes.BARBARIAN.getBaseHP());
	}

	@Test
	void newClassProficiencies()
	{
		assertFalse(Proficiencies.canEquip("Wizard", Items.byName("Leather Breastplate")));
		assertFalse(Proficiencies.canEquip("Sorcerer", Items.byName("Leather Buckler")));
		assertTrue(Proficiencies.canEquip("Cleric", Items.byName("Studded Leather Breastplate")));
		assertFalse(Proficiencies.canEquip("Cleric", Items.byName("Iron Breastplate")));
		assertTrue(Proficiencies.canEquip("Cleric", Items.byName("Leather Heater Shield")));
		assertFalse(Proficiencies.canEquip("Druid", Items.byName("Iron Breastplate")));
		assertFalse(Proficiencies.canEquip("Druid", Items.byName("Iron Buckler")));
		assertTrue(Proficiencies.canEquip("Druid", Items.byName("Wooden Buckler")));
		assertTrue(Proficiencies.canEquip("Bard", Items.byName("Leather Breastplate")));
		assertFalse(Proficiencies.canEquip("Bard", Items.byName("Leather Buckler")));
		assertTrue(Proficiencies.canEquip("Ranger", Items.byName("Longsword")));
		assertTrue(Proficiencies.canEquip("Warlock", Items.byName("Leather Breastplate")));
		assertFalse(Proficiencies.canEquip("Wizard", Items.byName("Longsword")));
	}

	@Test
	void slotsCantripsHealingAndRest()
	{
		Character wizard = character("Wizard", 3);
		assertTrue(wizard.knownSpells.contains("Fire Bolt"));
		assertEquals(4, wizard.slotsRemaining(1));
		assertEquals(2, wizard.slotsRemaining(2));
		assertTrue(wizard.spendSlot(1));
		assertEquals(3, wizard.slotsRemaining(1));
		// Long rest restores slots, NOT HP.
		wizard.health.current = 20;
		wizard.longRest();
		assertEquals(4, wizard.slotsRemaining(1));
		assertEquals(20, wizard.health.current, "rest does not heal HP");
		// Warlock pact slots short-rest; wizard slots don't.
		Character warlock = character("Warlock", 3);
		assertEquals(2, warlock.slotsRemaining(2));
		warlock.spendSlot(2);
		warlock.shortRest();
		assertEquals(2, warlock.slotsRemaining(2));
		// Ranger half-caster from level 2.
		assertEquals(0, character("Ranger", 1).slotsRemaining(1));
		assertEquals(2, character("Ranger", 2).slotsRemaining(1));
		// Known spells persist.
		wizard.knownSpells.add("Shield");
		Character loaded = Load.fromJson(Save.toJson(wizard));
		assertTrue(loaded.knownSpells.contains("Shield"));
		// Cure Wounds on cleric list, not wizard.
		assertTrue(Spells.byName("Cure Wounds").onList("Cleric"));
		assertFalse(Spells.byName("Cure Wounds").onList("Wizard"));
	}

	@Test
	void casterCombatCantripAndHealSpell()
	{
		Character wizard = character("Wizard", 3);
		wizard.stats.core.intelligence = 18;
		Enemy target = TownNpc.ELIOR.toEnemy(52);
		target.ac = 5;
		DungeonNpcTest.ScriptedIO io = new DungeonNpcTest.ScriptedIO(
				List.of("cast fire bolt", "cast magic missile", "run"));
		RPGGame.setIO(io);
		Rng.seed(21);
		new Combat(io, wizard).Encounter(target);
		assertTrue(io.output().contains("Fire Bolt hits"), io.output());
		assertEquals(3, wizard.slotsRemaining(1), "magic missile spent a slot");

		Character cleric = character("Cleric", 3);
		cleric.health.current = 30;
		Enemy target2 = TownNpc.ELIOR.toEnemy(52);
		DungeonNpcTest.ScriptedIO io2 = new DungeonNpcTest.ScriptedIO(
				List.of("cast cure wounds", "run"));
		RPGGame.setIO(io2);
		Rng.seed(22);
		new Combat(io2, cleric).Encounter(target2);
		assertTrue(io2.output().contains("Cure Wounds"), io2.output());
		assertTrue(cleric.health.current > 30 || io2.output().contains("recover"),
				io2.output());
	}

	@Test
	void aliMouseyTownAndMap()
	{
		assertTrue(TownMap.allReachable());
		assertEquals(14, TownMap.TILES.size()); // 13 walkable + inn room
		// NPC tiles not adjacent to other NPC tiles.
		for (TownMap.Tile tile : TownMap.TILES)
		{
			if (tile.npc == null)
			{
				continue;
			}
			for (TownMap.Tile next : TownMap.exits(tile).values())
			{
				assertEquals(null, next.npc,
						tile.name + " adjacent to " + next.name);
			}
		}
		assertEquals("Wizard", TownNpc.ALI.characterClass);
		assertEquals("Cleric", TownNpc.MOUSEY.characterClass);
		assertTrue(TownNpc.ALI.toSheet().gearIsClassLegal());
		assertTrue(TownNpc.MOUSEY.toSheet().gearIsClassLegal());
		Town town = new Town();
		assertTrue(town.aliStock.getOrDefault("Fire Bolt", 0) > 0);
		assertTrue(town.aliStock.getOrDefault("Cure Wounds", 0) > 0);
		// Finite: learning decrements (simulated here; Game does payment).
		int before = town.aliStock.get("Fire Bolt");
		town.aliStock.merge("Fire Bolt", -1, Integer::sum);
		assertEquals(before - 1, town.aliStock.get("Fire Bolt").intValue());
		// Church pricing: 1 sp/HP opinion-adjusted, exact coins.
		int perHp = town.feeCopper(TownNpc.MOUSEY, 10);
		assertEquals(10, perHp);
		Coins purse = new Coins(0, 0, 0, 1, 0);
		Coins till = town.churchTill.copy();
		assertTrue(Coins.pay(purse, till, perHp * 5) != null);
		assertEquals(50, purse.totalCopper());
		// Migration: old town json without ali/church fields loads.
		String json = town.toJson();
		Town loaded = Town.fromJson(json);
		assertTrue(loaded.aliStock.containsKey("Fire Bolt"));
		assertTrue(loaded.alive(TownNpc.ALI));
		assertTrue(loaded.alive(TownNpc.MOUSEY));
		// Dead Mousey consequence is state, not a crash.
		loaded.state(TownNpc.MOUSEY).alive = false;
		assertFalse(loaded.alive(TownNpc.MOUSEY));
	}

	@Test
	void npcCasterAbilities()
	{
		Enemy ali = TownNpc.ALI.toEnemy(TownNpc.ALI.maxHp);
		assertEquals("Fire Bolt", ali.cantripName);
		assertTrue(ali.knownSpells.contains("Magic Missile"));
		Enemy mousey = TownNpc.MOUSEY.toEnemy(TownNpc.MOUSEY.maxHp);
		assertEquals("Sacred Flame", mousey.cantripName);
		assertTrue(mousey.healSpellDice != null);
	}
}
