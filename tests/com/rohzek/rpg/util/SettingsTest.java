package com.rohzek.rpg.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
	}
}
