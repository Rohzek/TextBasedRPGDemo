package com.rohzek.rpg.game;

import java.util.Locale;

import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Typewriter;

/**
 * In-game settings screen: text speed, dynamic text, units, color,
 * and the discovered-places map ("map on/off/toggle", unlisted in
 * exploration action lists; bare "map" prints the map instead).
 * Listed on the title menu and reachable unlisted during
 * exploration ("settings", "text speed", "speed fast",
 * "dynamic off", ...), because web players can't edit
 * settings.json by hand. Changes apply immediately and persist via
 * the SaveStorage seam (see {@link Settings}).
 */
public final class SettingsMenu
{
	private SettingsMenu()
	{
	}

	/** True if the input is a settings command (any exploration). */
	public static boolean isSettingsCommand(String choice)
	{
		return choice.equals("settings") || choice.equals("options")
				|| choice.equals("text speed") || choice.equals("textspeed")
				|| choice.equals("speed") || choice.startsWith("speed ")
				|| choice.startsWith("text speed ")
				|| choice.equals("units") || choice.startsWith("units ")
				|| choice.equals("metric") || choice.equals("imperial")
				|| choice.equals("dynamic") || choice.startsWith("dynamic ")
				|| choice.equals("dynamic text")
				|| choice.startsWith("dynamic text ")
				|| choice.equals("map on") || choice.equals("map off")
				|| choice.equals("map toggle")
				|| choice.equals("show map") || choice.startsWith("show map ");
	}

	/**
	 * Open the settings screen. An initial command like "speed fast"
	 * or "text speed instant" applies first, then the screen shows.
	 * False only on EOF.
	 */
	public static boolean open(GameIO io, String initialCommand)
	{
		// A screen like the shops: start cleared, not on the scene.
		io.clearScreen();
		if (initialCommand != null)
		{
			apply(initialCommand.trim().toLowerCase(Locale.ROOT));
		}
		while (true)
		{
			Typewriter.Type("\n=== Settings ===", Style.TITLE);
			Typewriter.Type("Text speed: " + Settings.speedName()
					+ " (" + Settings.typeSpeed + " ms per character)");
			Typewriter.Type("Units: " + Settings.measurements
					+ " (height/weight display only)");
			Typewriter.Type("Color: " + (Settings.color ? "on" : "off")
					+ " (VT terminals only; NO_COLOR still wins)");
			Typewriter.Type("Dynamic text: " + (Settings.dynamicText ? "on" : "off")
					+ " (known places describe faster; first visits at base speed)");
			Typewriter.Type("Map: " + (Settings.showMap ? "on" : "off")
					+ " (discovered places only; 'map' prints it, 'map off' hides it)");
			if (io.printsActionOptions())
			{
				Typewriter.Type("[speed instant/fast/normal/slow, speed <0-200 ms>, "
						+ "dynamic on/off, units imperial/metric, color on/off, "
						+ "map on/off, back]",
						Style.COMMAND);
			}
			String input = io.readLine();
			if (input == null)
			{
				return false;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.equals("back") || choice.equals("leave")
					|| choice.equals("done") || choice.equals("exit")
					|| choice.equals("quit") || choice.isEmpty())
			{
				return true;
			}
			if (!apply(choice))
			{
				Typewriter.Type("Try: speed instant, speed fast, speed normal, "
						+ "speed slow, speed 10, units metric, units imperial, "
						+ "color on, color off, map on, map off, back.",
						Style.WARNING);
			}
		}
	}

	/** Apply one settings command; true if recognized. */
	static boolean apply(String choice)
	{
		String value = null;
		if (choice.startsWith("text speed "))
		{
			value = choice.substring("text speed ".length()).trim();
		} else if (choice.startsWith("speed "))
		{
			value = choice.substring("speed ".length()).trim();
		} else if (choice.equals("instant") || choice.equals("fast")
				|| choice.equals("normal") || choice.equals("slow"))
		{
			value = choice;
		}
		if (value != null)
		{
			if (!Settings.setSpeed(value))
			{
				Typewriter.Type("Speed is instant, fast, normal, slow, "
						+ "or 0-200 (ms per character).", Style.WARNING);
				return true;
			}
			Typewriter.Type("Text speed: " + Settings.speedName()
					+ " (" + Settings.typeSpeed + " ms per character).",
					Style.COMMAND);
			return true;
		}
		String units = choice.startsWith("units ")
				? choice.substring("units ".length()).trim()
				: choice.equals("metric") || choice.equals("imperial") ? choice : null;
		if (units != null)
		{
			if (!Settings.setUnits(units))
			{
				Typewriter.Type("Units are imperial or metric.", Style.WARNING);
				return true;
			}
			Typewriter.Type("Units: " + Settings.measurements + ".", Style.COMMAND);
			return true;
		}
		String dynamic = choice.startsWith("dynamic text ")
				? choice.substring("dynamic text ".length()).trim()
				: choice.startsWith("dynamic ")
						? choice.substring("dynamic ".length()).trim() : null;
		if (dynamic != null)
		{
			if (!Settings.setDynamic(dynamic))
			{
				Typewriter.Type("Dynamic text is on or off.", Style.WARNING);
				return true;
			}
			Typewriter.Type("Dynamic text: " + (Settings.dynamicText ? "on" : "off") + ".",
					Style.COMMAND);
			return true;
		}
		String map = choice.startsWith("show map ")
				? choice.substring("show map ".length()).trim()
				: choice.startsWith("map ")
						? choice.substring("map ".length()).trim() : null;
		if (map != null)
		{
			if (!Settings.setShowMap(map))
			{
				Typewriter.Type("Map is on or off (map on / map off / map toggle).",
						Style.WARNING);
				return true;
			}
			Typewriter.Type("Map: " + (Settings.showMap ? "on" : "off") + ".",
					Style.COMMAND);
			return true;
		}
		if (choice.equals("color on") || choice.equals("color off")
				|| choice.equals("color toggle") || choice.equals("color"))
		{
			Settings.color = choice.equals("color on") ? true
					: choice.equals("color off") ? false : !Settings.color;
			Settings.Save();
			Typewriter.Type("Color: " + (Settings.color ? "on" : "off") + ".",
					Style.COMMAND);
			return true;
		}
		return choice.equals("settings") || choice.equals("options")
				|| choice.equals("text speed") || choice.equals("speed")
				|| choice.equals("units") || choice.equals("dynamic")
				|| choice.equals("dynamic text") || choice.equals("show map");
	}
}
