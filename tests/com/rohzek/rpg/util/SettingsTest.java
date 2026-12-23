package com.rohzek.rpg.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SettingsTest
{
	@TempDir
	Path tempDir;

	@Test
	void defaultsAreCreatedAndReloaded() throws Exception
	{
		Path settingsDir = tempDir.resolve("settings");
		Settings.Check(settingsDir);
		assertTrue(Files.exists(settingsDir.resolve("settings.json")));
		assertEquals("imperial", Settings.measurements);
		assertEquals(20L, Settings.typeSpeed);

		Settings.measurements = "metric";
		Settings.typeSpeed = 0L;
		Settings.Save();

		Settings.measurements = "imperial";
		Settings.typeSpeed = 20L;
		Settings.Check(settingsDir);
		assertEquals("metric", Settings.measurements);
		assertEquals(0L, Settings.typeSpeed);

		// Leave globals as the game expects them.
		Settings.measurements = "imperial";
		Settings.typeSpeed = 20L;
		Settings.color = true;
	}

	@Test
	void speedPresetsCustomAndPersistenceRoundTrip()
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", tempDir.toString());
		try
		{
			Settings.Check();
			assertTrue(Settings.setSpeed("instant"));
			assertEquals(0L, Settings.typeSpeed);
			assertEquals("instant", Settings.speedName());
			assertTrue(Settings.setSpeed("fast"));
			assertEquals(Settings.SPEED_FAST, Settings.typeSpeed);
			assertTrue(Settings.setSpeed("slow"));
			assertEquals(Settings.SPEED_SLOW, Settings.typeSpeed);
			assertTrue(Settings.setSpeed("12"));
			assertEquals("custom", Settings.speedName());
			assertFalse(Settings.setSpeed("ludicrous"));
			assertFalse(Settings.setSpeed("999"));
			Settings.color = false;
			Settings.Save();

			// Restart: fresh load through the storage seam.
			Settings.typeSpeed = Settings.SPEED_NORMAL;
			Settings.color = true;
			Settings.Check();
			assertEquals(12L, Settings.typeSpeed);
			assertFalse(Settings.color);
			assertTrue(Settings.setSpeed("normal"));
		} finally
		{
			Settings.typeSpeed = Settings.SPEED_NORMAL;
			Settings.color = true;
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
	void instantSpeedPrintsWithoutDelay()
	{
		java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
		ConsoleIO io = new ConsoleIO(new java.util.Scanner(""),
				new java.io.PrintStream(buffer), ConsoleIO.Mode.ANSI,
				(command, env) -> { });
		long previous = Settings.typeSpeed;
		try
		{
			Settings.typeSpeed = Settings.SPEED_INSTANT;
			long start = System.nanoTime();
			io.print("x".repeat(500));
			long elapsedMs = (System.nanoTime() - start) / 1_000_000;
			// At normal speed this would take ~10 seconds.
			assertTrue(elapsedMs < 1000, "instant took " + elapsedMs + "ms");
			assertTrue(buffer.toString().contains("x".repeat(500)));
		} finally
		{
			Settings.typeSpeed = previous;
		}
	}
}
