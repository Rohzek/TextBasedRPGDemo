package com.rohzek.rpg.util;

import java.io.File;
import java.net.URISyntaxException;
import java.nio.file.Path;
import java.nio.file.Paths;

/**
 * Where settings and character saves live.
 *
 * Portable by default, like the original: a {@code settings/} folder and a
 * {@code characters/} folder next to the jar, so the whole game can live on
 * a USB stick or a Raspberry Pi SD card. Override with {@code --home <path>},
 * {@code -Drpg.home=<path>}, or the {@code RPG_HOME} environment variable.
 * When running from classes instead of a jar (Gradle, an IDE), the working
 * directory is used.
 */
public final class AppPaths
{
	private AppPaths()
	{
	}

	public static Path baseDir()
	{
		String override = System.getProperty("rpg.home");
		if (override == null || override.isBlank())
		{
			override = System.getenv("RPG_HOME");
		}
		if (override != null && !override.isBlank())
		{
			return Paths.get(override).toAbsolutePath();
		}

		try
		{
			File codeSource = new File(
					AppPaths.class.getProtectionDomain().getCodeSource().getLocation().toURI().getPath());
			if (codeSource.isFile() && codeSource.getName().toLowerCase().endsWith(".jar"))
			{
				return codeSource.getParentFile().toPath().toAbsolutePath();
			}
		} catch (URISyntaxException | NullPointerException e)
		{
			// Fall through to the working directory.
		}
		return Paths.get(System.getProperty("user.dir")).toAbsolutePath();
	}

	public static Path settingsDir()
	{
		return baseDir().resolve("settings");
	}

	public static Path charactersDir()
	{
		return baseDir().resolve("characters");
	}
}
