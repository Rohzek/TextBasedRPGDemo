package com.rohzek.rpg.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.game.character.Coins;

/**
 * Imperial/metric display conversion: internal values unchanged,
 * rounding documented in {@link Units}.
 */
class UnitsTest
{
	@Test
	void formattingBothModes()
	{
		assertEquals("5'9\"", Units.height(5, 9, 175.26f, false));
		assertEquals("175 cm", Units.height(5, 9, 175.26f, true));
		assertEquals("150 lb", Units.bodyWeight(150, false));
		assertEquals("68 kg", Units.bodyWeight(150, true));
		assertEquals("0.46 lb", Units.weight(0.46, false));
		assertEquals("209 g", Units.weight(0.46, true));
		assertEquals("10 lb", Units.weight(10, false));
		assertEquals("4.5 kg", Units.weight(10, true));
		assertEquals("30 ft", Units.distanceFeet(30, false));
		assertEquals("9.1 m", Units.distanceFeet(30, true));
	}

	@Test
	void coinWeightFollowsSetting()
	{
		String previous = Settings.measurements;
		try
		{
			Settings.measurements = "imperial";
			assertTrue(new Coins(23, 0, 0, 0, 0).describeWeight().endsWith("lb"));
			Settings.measurements = "metric";
			assertTrue(new Coins(23, 0, 0, 0, 0).describeWeight().endsWith("g"));
		} finally
		{
			Settings.measurements = previous;
		}
	}

	@Test
	void unitsPersistRoundTrip(@TempDir Path home)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			Settings.Check();
			assertEquals("imperial", Settings.measurements);
			assertTrue(Settings.setUnits("metric"));
			assertTrue(Units.metric());
			assertFalse(Settings.setUnits("furlongs"));
			Settings.measurements = "imperial";
			Settings.Check();
			assertEquals("metric", Settings.measurements);
			assertTrue(Settings.setUnits("imperial"));
		} finally
		{
			Settings.measurements = "imperial";
			if (previousHome == null)
			{
				System.clearProperty("rpg.home");
			} else
			{
				System.setProperty("rpg.home", previousHome);
			}
		}
	}
}
