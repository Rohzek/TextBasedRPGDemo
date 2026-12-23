package com.rohzek.rpg.util;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

/**
 * Player settings, stored as settings/settings.json next to the jar
 * (see {@link AppPaths}). Same file format as the original:
 * {@code {"measurements": "imperial", "type_speed": 20, "color": true}}.
 * Older files without a key keep the default for it.
 */
public class Settings
{
	public static String measurements = "imperial";
	public static long typeSpeed = 20L;
	/** Semantic text color on VT-capable terminals (NO_COLOR overrides). */
	public static boolean color = true;

	private static Path settingsFile;

	/** Load settings from the default location, creating defaults if missing. */
	public static void Check()
	{
		Check(AppPaths.settingsDir());
	}

	public static void Check(Path settingsDir)
	{
		settingsFile = settingsDir.resolve("settings.json");
		try
		{
			Files.createDirectories(settingsDir);
		} catch (IOException e)
		{
			e.printStackTrace();
		}

		if (Files.exists(settingsFile))
		{
			Load();
		} else
		{
			Save();
		}
	}

	public static void Save()
	{
		JsonObject json = new JsonObject();
		json.addProperty("measurements", measurements);
		json.addProperty("type_speed", typeSpeed);
		json.addProperty("color", color);

		Gson gson = new GsonBuilder().serializeNulls().setPrettyPrinting().create();
		try
		{
			Files.createDirectories(settingsFile.getParent());
			Files.writeString(settingsFile, gson.toJson(json), StandardCharsets.UTF_8);
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	public static void Load()
	{
		try
		{
			String text = Files.readString(settingsFile, StandardCharsets.UTF_8);
			JsonObject json = JsonParser.parseString(text).getAsJsonObject();
			if (json.has("measurements"))
			{
				measurements = json.get("measurements").getAsString();
			}
			if (json.has("type_speed"))
			{
				typeSpeed = json.get("type_speed").getAsLong();
			}
			if (json.has("color"))
			{
				color = json.get("color").getAsBoolean();
			}
			if (!measurements.equalsIgnoreCase("imperial") && !measurements.equalsIgnoreCase("metric"))
			{
				measurements = "imperial";
			}
		} catch (IOException | RuntimeException e)
		{
			e.printStackTrace();
		}
	}
}
