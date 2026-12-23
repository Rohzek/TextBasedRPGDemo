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
 * {@code {"measurements": "imperial", "type_speed": 20, "color": true,
 * "dynamic_text": true, "show_map": true}}.
 * Older files without a key keep the default for it.
 */
public class Settings
{
	/** Text-speed presets, ms per character. Normal is the classic pace. */
	public static final long SPEED_INSTANT = 0L;
	public static final long SPEED_FAST = 5L;
	public static final long SPEED_NORMAL = 20L;
	public static final long SPEED_SLOW = 50L;
	public static final long SPEED_MAX = 200L;

	public static String measurements = "imperial";
	public static long typeSpeed = SPEED_NORMAL;
	/** Semantic text color on VT-capable terminals (NO_COLOR overrides). */
	public static boolean color = true;
	/**
	 * Dynamic text speed (see {@link DynamicText}): descriptions of
	 * known places type faster than first visits. On by default.
	 */
	public static boolean dynamicText = true;
	/**
	 * Discovered-places map (web panel; ASCII under scene
	 * descriptions in the downloadable app). On by default -- the
	 * map only ever shows places already visited. "map off" hides
	 * it; the explicit "map" command still prints it either way.
	 */
	public static boolean showMap = true;

	private static Path settingsFile;
	/** Storage seam (web port swaps in browser storage). */
	private static com.rohzek.rpg.util.savegame.SaveStorage storage;

	/** Preset name for the current speed, or "custom". */
	public static String speedName()
	{
		if (typeSpeed <= SPEED_INSTANT)
		{
			return "instant";
		}
		if (typeSpeed == SPEED_FAST)
		{
			return "fast";
		}
		if (typeSpeed == SPEED_NORMAL)
		{
			return "normal";
		}
		if (typeSpeed == SPEED_SLOW)
		{
			return "slow";
		}
		return "custom";
	}

	/**
	 * Set text speed from a preset name ("instant"/"fast"/"normal"/
	 * "slow") or a custom ms-per-character number (0-200). Applies
	 * immediately and persists. False if unrecognized.
	 */
	public static boolean setSpeed(String value)
	{
		if (value == null)
		{
			return false;
		}
		switch (value.trim().toLowerCase(java.util.Locale.ROOT))
		{
		case "instant", "off", "none" -> typeSpeed = SPEED_INSTANT;
		case "fast" -> typeSpeed = SPEED_FAST;
		case "normal", "default", "medium" -> typeSpeed = SPEED_NORMAL;
		case "slow" -> typeSpeed = SPEED_SLOW;
		default ->
		{
			try
			{
				long ms = Long.parseLong(value.trim());
				if (ms < 0 || ms > SPEED_MAX)
				{
					return false;
				}
				typeSpeed = ms;
			} catch (NumberFormatException e)
			{
				return false;
			}
		}
		}
		Save();
		return true;
	}

	/** Set imperial/metric units. Applies immediately and persists. */
	public static boolean setUnits(String value)
	{
		if (value == null)
		{
			return false;
		}
		switch (value.trim().toLowerCase(java.util.Locale.ROOT))
		{
		case "imperial", "us", "feet" -> measurements = "imperial";
		case "metric", "si", "meters", "metres" -> measurements = "metric";
		default ->
		{
			return false;
		}
		}
		Save();
		return true;
	}

	/**
	 * Set dynamic text speed on/off ("on"/"off"/"toggle"). Applies
	 * immediately and persists. False if unrecognized.
	 */
	public static boolean setDynamic(String value)
	{
		if (value == null)
		{
			return false;
		}
		switch (value.trim().toLowerCase(java.util.Locale.ROOT))
		{
		case "on", "true", "yes" -> dynamicText = true;
		case "off", "false", "no" -> dynamicText = false;
		case "toggle" -> dynamicText = !dynamicText;
		default ->
		{
			return false;
		}
		}
		Save();
		return true;
	}

	/**
	 * Set the discovered-places map on/off ("on"/"off"/"toggle").
	 * Applies immediately and persists. False if unrecognized.
	 */
	public static boolean setShowMap(String value)
	{
		if (value == null)
		{
			return false;
		}
		switch (value.trim().toLowerCase(java.util.Locale.ROOT))
		{
		case "on", "true", "yes" -> showMap = true;
		case "off", "false", "no" -> showMap = false;
		case "toggle" -> showMap = !showMap;
		default ->
		{
			return false;
		}
		}
		Save();
		return true;
	}

	/** Load settings via the storage seam, creating defaults if missing. */
	public static void Check()
	{
		storage = com.rohzek.rpg.util.savegame.SaveStorage.files();
		settingsFile = AppPaths.settingsDir().resolve("settings.json");
		String text = storage.readSettings();
		if (text != null)
		{
			Load(text);
		} else
		{
			Save();
		}
	}

	public static void Check(Path settingsDir)
	{
		storage = null;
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
		json.addProperty("dynamic_text", dynamicText);
		json.addProperty("show_map", showMap);

		Gson gson = new GsonBuilder().serializeNulls().setPrettyPrinting().create();
		String text = gson.toJson(json);
		if (storage != null)
		{
			storage.writeSettings(text);
			return;
		}
		try
		{
			Files.createDirectories(settingsFile.getParent());
			Files.writeString(settingsFile, text, StandardCharsets.UTF_8);
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	public static void Load()
	{
		try
		{
			Load(Files.readString(settingsFile, StandardCharsets.UTF_8));
		} catch (IOException | RuntimeException e)
		{
			e.printStackTrace();
		}
	}

	static void Load(String text)
	{
		try
		{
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
			if (json.has("dynamic_text"))
			{
				dynamicText = json.get("dynamic_text").getAsBoolean();
			}
			if (json.has("show_map"))
			{
				showMap = json.get("show_map").getAsBoolean();
			}
			typeSpeed = Math.max(0L, Math.min(SPEED_MAX, typeSpeed));
			if (!measurements.equalsIgnoreCase("imperial") && !measurements.equalsIgnoreCase("metric"))
			{
				measurements = "imperial";
			}
		} catch (RuntimeException e)
		{
			e.printStackTrace();
		}
	}
}
