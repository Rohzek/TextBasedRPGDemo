package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.creation.StatAssignment;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownName;

class CreationAndTownNameTest
{
	@Test
	void assignmentConsumesArrayExactly()
	{
		List<Integer> scores = List.of(18, 7, 12, 12, 3, 15);
		Map<String, Integer> assigned = StatAssignment.autoAssign("Wizard", scores);
		assertTrue(StatAssignment.consumesExactly(assigned, scores));
		assertEquals(18, assigned.get("intelligence"));
		assertEquals(15, assigned.get("constitution"));
		assertFalse(StatAssignment.consumesExactly(
				Map.of("strength", 18, "dexterity", 7, "constitution", 12,
						"intelligence", 12, "wisdom", 3, "charisma", 14), scores));
	}

	@Test
	void standardArrayAndPointBuy()
	{
		assertEquals(List.of(15, 14, 13, 12, 10, 8), StatAssignment.standardArray());
		// Standard array costs exactly the 27-point budget.
		assertEquals(27, StatAssignment.pointBuyTotal(new int[] { 15, 14, 13, 12, 10, 8 }));
		assertTrue(StatAssignment.pointBuyValid(new int[] { 15, 15, 13, 8, 8, 8 }));
		assertFalse(StatAssignment.pointBuyValid(new int[] { 15, 15, 15, 10, 8, 8 }));
		assertEquals(-1, StatAssignment.pointBuyCost(16));
		assertEquals(-1, StatAssignment.pointBuyCost(7));
		assertEquals(9, StatAssignment.pointBuyCost(15));
	}

	@Test
	void autoAssignPutsBestInPrimary()
	{
		List<Integer> scores = StatAssignment.standardArray();
		assertEquals(15, StatAssignment.autoAssign("Rogue", scores).get("dexterity"));
		assertEquals(15, StatAssignment.autoAssign("Cleric", scores).get("wisdom"));
		assertEquals(15, StatAssignment.autoAssign("Paladin", scores).get("strength"));
		assertEquals(14, StatAssignment.autoAssign("Paladin", scores).get("charisma"));
	}

	@Test
	void racialBonusesApplyAfterAssignment()
	{
		Character elf = new Character();
		elf.ChooseRace("Elf");
		elf.ChooseClass("Wizard");
		elf.applyAssignedStats(StatAssignment.autoAssign("Wizard", StatAssignment.standardArray()));
		int dexBefore = elf.stats.core.dexterity;
		elf.AddRacialStats(elf.race);
		assertEquals(dexBefore + 2, elf.stats.core.dexterity);

		Character human = new Character();
		human.ChooseRace("Human");
		human.ChooseClass("Fighter");
		human.applyAssignedStats(StatAssignment.autoAssign("Fighter", StatAssignment.standardArray()));
		human.AddRacialStats(human.race);
		assertEquals(16, human.stats.core.strength);
	}

	@Test
	void townNamePersistsAndMigrates()
	{
		Town town = new Town();
		assertFalse(town.name.isBlank());
		Town roundTrip = Town.fromJson(town.toJson());
		assertEquals(town.name, roundTrip.name);

		// Pre-name save: strip the field, migration generates one and
		// the next save keeps it.
		String legacy = town.toJson().replaceFirst("\"name\": \"[^\"]*\",", "");
		Town migrated = Town.fromJson(legacy);
		assertFalse(migrated.name.isBlank());
		assertEquals(migrated.name, Town.fromJson(migrated.toJson()).name);
	}

	@Test
	void townNameGeneratorSanity()
	{
		Set<String> names = new HashSet<>();
		for (long seed = 0; seed < 500; seed++)
		{
			String name = TownName.generate(seed);
			assertTrue(name.matches("[A-Z][a-z]{3,14}"), name);
			names.add(name);
		}
		assertTrue(names.size() > 300, "varied: " + names.size());
		assertEquals(TownName.generate(42), TownName.generate(42));
		assertNotEquals(TownName.generate(1), TownName.generate(2));
	}
}
