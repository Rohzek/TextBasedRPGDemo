import { Storage } from "./savegame/SaveStorage.js";
import { isStandalone } from "./Standalone.js";

/**
 * Player settings, stored as the same JSON document as the Java
 * game's settings/settings.json:
 * `{"measurements": "imperial", "type_speed": 20, "color": true,
 * "dynamic_text": true, "show_map": true}`.
 * Older documents without a key keep the default for it.
 *
 * Persistence goes through the storage seam
 * (Storage.current.readSettings/writeSettings, see
 * util/savegame/SaveStorage.ts): browser storage on the web, an
 * in-memory store in tests. Storage is only touched inside methods,
 * never at module init, and every access is guarded so settings
 * still work (in-memory only) if storage isn't ready yet.
 */
export class Settings
{
	/** Text-speed presets, ms per character. Normal is the classic pace. */
	static readonly SPEED_INSTANT = 0;
	static readonly SPEED_FAST = 5;
	static readonly SPEED_NORMAL = 20;
	static readonly SPEED_SLOW = 50;
	static readonly SPEED_MAX = 200;

	static measurements = "imperial";
	static typeSpeed = Settings.SPEED_NORMAL;
	/** Semantic text color (the front end may still render plain). */
	static color = true;
	/**
	 * Dynamic text speed (see DynamicText): descriptions of
	 * known places type faster than first visits. On by default.
	 */
	static dynamicText = true;
	/**
	 * Discovered-places map panel. On by default -- the map only
	 * ever shows places already visited. "map off" swaps the panel for the tiny paper
   * character sheet, full-time, until shown again.
	 */
	static showMap = true;
	/** Standalone (Tauri) bundles the model: narrator on by default there; web opt-in. Saved setting always wins. */
	static aiNarrator = isStandalone();
	/** Optional click-to-roll dice popup for player rolls. Off by default. */
	static dicePopup = false;
	/** Dice popup color; pink first, as Erika asked. */
	static diceColor = "pink";
	static readonly DICE_COLORS = [
		"pink", "blue", "purple", "green", "red", "gold", "black", "white",
	] as const;

	private constructor()
	{
	}

	/** Preset name for the current speed, or "custom". */
	static speedName(): string
	{
		if (Settings.typeSpeed <= Settings.SPEED_INSTANT)
		{
			return "instant";
		}
		if (Settings.typeSpeed === Settings.SPEED_FAST)
		{
			return "fast";
		}
		if (Settings.typeSpeed === Settings.SPEED_NORMAL)
		{
			return "normal";
		}
		if (Settings.typeSpeed === Settings.SPEED_SLOW)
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
	static setSpeed(value: string | null): boolean
	{
		if (value === null)
		{
			return false;
		}
		switch (value.trim().toLowerCase())
		{
		case "instant":
		case "off":
		case "none":
			Settings.typeSpeed = Settings.SPEED_INSTANT;
			break;
		case "fast":
			Settings.typeSpeed = Settings.SPEED_FAST;
			break;
		case "normal":
		case "default":
		case "medium":
			Settings.typeSpeed = Settings.SPEED_NORMAL;
			break;
		case "slow":
			Settings.typeSpeed = Settings.SPEED_SLOW;
			break;
		default:
		{
			const trimmed = value.trim();
			// Java Long.parseLong: optional sign, digits only.
			if (!/^[+-]?\d+$/.test(trimmed))
			{
				return false;
			}
			const ms = Number(trimmed);
			if (ms < 0 || ms > Settings.SPEED_MAX)
			{
				return false;
			}
			Settings.typeSpeed = ms;
			break;
		}
		}
		Settings.Save();
		return true;
	}

	/** Set imperial/metric units. Applies immediately and persists. */
	static setUnits(value: string | null): boolean
	{
		if (value === null)
		{
			return false;
		}
		switch (value.trim().toLowerCase())
		{
		case "imperial":
		case "us":
		case "feet":
			Settings.measurements = "imperial";
			break;
		case "metric":
		case "si":
		case "meters":
		case "metres":
			Settings.measurements = "metric";
			break;
		default:
			return false;
		}
		Settings.Save();
		return true;
	}

	/**
	 * Set dynamic text speed on/off ("on"/"off"/"toggle"). Applies
	 * immediately and persists. False if unrecognized.
	 */
	static setDynamic(value: string | null): boolean
	{
		if (value === null)
		{
			return false;
		}
		switch (value.trim().toLowerCase())
		{
		case "on":
		case "true":
		case "yes":
			Settings.dynamicText = true;
			break;
		case "off":
		case "false":
		case "no":
			Settings.dynamicText = false;
			break;
		case "toggle":
			Settings.dynamicText = !Settings.dynamicText;
			break;
		default:
			return false;
		}
		Settings.Save();
		return true;
	}

	/**
	 * Set the discovered-places map on/off ("on"/"off"/"toggle").
	 * Applies immediately and persists. False if unrecognized.
	 */
	static setShowMap(value: string | null): boolean {
		if (value === null) {
			return false;
		}
		switch (value.trim().toLowerCase()) {
		case "on":
		case "true":
		case "yes":
			Settings.showMap = true;
			break;
		case "off":
		case "false":
		case "no":
			Settings.showMap = false;
			break;
		case "toggle":
			Settings.showMap = !Settings.showMap;
			break;
		default:
			return false;
		}
		Settings.Save();
		return true;
	}

	static setDicePopup(value: string | null): boolean {
		if (value === null) return false;
		switch (value.trim().toLowerCase()) {
		case "on": case "true": case "yes": Settings.dicePopup = true; break;
		case "off": case "false": case "no": Settings.dicePopup = false; break;
		case "toggle": Settings.dicePopup = !Settings.dicePopup; break;
		default: return false;
		}
		Settings.Save();
		return true;
	}

	static setDiceColor(value: string | null): boolean {
		if (value === null) return false;
		const color = value.trim().toLowerCase();
		if (!(Settings.DICE_COLORS as readonly string[]).includes(color)) {
			return false;
		}
		Settings.diceColor = color;
		Settings.Save();
		return true;
	}

	/** Load settings via the storage seam, creating defaults if missing. */
	static Check(): void
	{
		const text = Settings.readStored();
		if (text !== null)
		{
			Settings.Load(text);
		} else
		{
			Settings.Save();
		}
	}

	static Save(): void
	{
		// Same key order and pretty shape as the Java Gson output.
		const json = {
			measurements: Settings.measurements,
			type_speed: Settings.typeSpeed,
			color: Settings.color,
			dynamic_text: Settings.dynamicText,
			show_map: Settings.showMap,
			ai_narrator: Settings.aiNarrator,
			dice_popup: Settings.dicePopup,
			dice_color: Settings.diceColor,
		};
		Settings.writeStored(JSON.stringify(json, null, 2));
	}

	/** Reload from storage, or load a settings JSON document directly. */
	static Load(text?: string): void
	{
		const document = text ?? Settings.readStored();
		if (document === null)
		{
			return;
		}
		try
		{
			const json = JSON.parse(document) as Record<string, unknown>;
			if ("measurements" in json)
			{
				Settings.measurements = String(json["measurements"]);
			}
			if ("type_speed" in json)
			{
				Settings.typeSpeed = Number(json["type_speed"]);
			}
			if ("color" in json)
			{
				Settings.color = Boolean(json["color"]);
			}
			if ("dynamic_text" in json)
			{
				Settings.dynamicText = Boolean(json["dynamic_text"]);
			}
			if ("show_map" in json)
			{
				Settings.showMap = Boolean(json["show_map"]);
			}
			if ("ai_narrator" in json) {
				Settings.aiNarrator = Boolean(json["ai_narrator"]);
			}
			if ("dice_popup" in json) {
				Settings.dicePopup = Boolean(json["dice_popup"]);
			}
			if ("dice_color" in json) {
				const color = String(json["dice_color"]).toLowerCase();
				Settings.diceColor =
					(Settings.DICE_COLORS as readonly string[]).includes(color)
						? color : "pink";
			}
			Settings.typeSpeed = Math.max(0,
				Math.min(Settings.SPEED_MAX, Settings.typeSpeed));
			if (Settings.measurements.toLowerCase() !== "imperial"
				&& Settings.measurements.toLowerCase() !== "metric")
			{
				Settings.measurements = "imperial";
			}
		} catch (e)
		{
			// Java prints the stack trace and keeps current values.
			console.error(e);
		}
	}

	private static readStored(): string | null
	{
		try
		{
			const storage = Storage?.current;
			if (!storage || typeof storage.readSettings !== "function")
			{
				return null;
			}
			return storage.readSettings();
		} catch (e)
		{
			console.error(e);
			return null;
		}
	}

	private static writeStored(text: string): void
	{
		try
		{
			const storage = Storage?.current;
			if (!storage || typeof storage.writeSettings !== "function")
			{
				return;
			}
			storage.writeSettings(text);
		} catch (e)
		{
			console.error(e);
		}
	}
}
