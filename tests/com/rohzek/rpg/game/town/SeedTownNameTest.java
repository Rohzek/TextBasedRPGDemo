package com.rohzek.rpg.game.town;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.util.SeedHash;

/**
 * A word seed names a brand-new town (--seed Meadowhelm founds
 * Meadowhelm) but never renames an existing one. Numeric seeds
 * leave the generated name standing.
 */
class SeedTownNameTest
{
	@AfterEach
	void clearSeedTownName()
	{
		Town.setSeedTownName(null);
	}

	@Test
	void freshTownTakesTheWordSeedName(@TempDir Path dir)
	{
		Town.setSeedTownName(SeedHash.townNameFromSeed("meadowhelm"));
		Town town = Town.load(dir.resolve("town.json"));
		assertEquals("Meadowhelm", town.name);
		// Gravestones seed off the town name, so they follow it.
		assertEquals(Town.randomGravestones("Meadowhelm").toString(),
				town.gravestones.toString());
	}

	@Test
	void existingTownIsNeverRenamed(@TempDir Path dir) throws Exception
	{
		Path file = dir.resolve("town.json");
		Town.setSeedTownName(null);
		Town original = Town.load(file);
		original.name = "Pinestead";
		original.save(file);

		Town.setSeedTownName(SeedHash.townNameFromSeed("Meadowhelm"));
		Town reloaded = Town.load(file);
		assertEquals("Pinestead", reloaded.name);
	}

	@Test
	void resetTownTakesTheSeedName(@TempDir Path dir) throws Exception
	{
		Path file = dir.resolve("town.json");
		Town.setSeedTownName(null);
		Town original = Town.load(file);
		original.name = "Pinestead";
		original.save(file);

		// Town reset deletes town.json; the next load founds anew.
		Files.delete(file);
		Town.setSeedTownName(SeedHash.townNameFromSeed("Ember Fall"));
		assertEquals("Ember Fall", Town.load(file).name);
	}

	@Test
	void numericSeedKeepsGeneratedName(@TempDir Path dir)
	{
		Town.setSeedTownName(SeedHash.townNameFromSeed("42"));
		Town town = Town.load(dir.resolve("town.json"));
		assertNotEquals("42", town.name);
		assertEquals(6, town.gravestones.size());
	}
}
