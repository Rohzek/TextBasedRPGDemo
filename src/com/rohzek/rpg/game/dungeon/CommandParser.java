package com.rohzek.rpg.game.dungeon;

import java.util.Locale;

/**
 * Free-text command parsing for exploration, with synonyms. Pure and
 * stateless so it ports to TypeScript as-is and unit-tests easily.
 * Unknown input parses as UNKNOWN; the game answers helpfully and
 * never crashes on it.
 */
public final class CommandParser
{
	public enum Type
	{
		LOOK, SEARCH, WALK, TAKE, USE, TALK, FIGHT, INVENTORY, CHARACTER, EQUIP, UNEQUIP,
		HELP, SAVE, QUIT, DESCEND, LEAVE, BACK, SETTINGS, LAY_ON_HANDS, RECOVER, STEAL, GIVE, HEAL, CAST, MAP, QUESTS, BUY, UNKNOWN, EMPTY
	}

	public static final class Command
	{
		public final Type type;
		/** Everything after the verb, trimmed (may be empty). */
		public final String argument;
		/** For USE: the target after "on", or null. */
		public final String target;

		Command(Type type, String argument, String target)
		{
			this.type = type;
			this.argument = argument == null ? "" : argument;
			this.target = target;
		}
	}

	private CommandParser()
	{
	}

	public static Command parse(String input)
	{
		if (input == null || input.isBlank())
		{
			return new Command(Type.EMPTY, "", null);
		}
		String text = input.trim().toLowerCase(Locale.ROOT);
		String[] words = text.split("\\s+");
		String verb = words[0];
		String rest = text.length() > verb.length() ? text.substring(verb.length()).trim() : "";

		// Bare directions: "north", "n", ...
		if (Direction.parse(verb) != null && words.length == 1)
		{
			return new Command(Type.WALK, verb, null);
		}

		if (text.equals("settings") || text.equals("options")
				|| text.equals("text speed") || text.equals("speed")
				|| text.startsWith("speed ") || text.startsWith("text speed ")
				|| text.equals("units") || text.startsWith("units ")
				|| text.equals("dynamic") || text.startsWith("dynamic ")
				|| text.equals("dynamic text") || text.startsWith("dynamic text ")
				|| text.equals("map on") || text.equals("map off")
				|| text.equals("map toggle")
				|| text.equals("show map") || text.startsWith("show map "))
		{
			return new Command(Type.SETTINGS, text, null);
		}

		// Bare "map" prints the discovered-places map (unlisted);
		// "map on/off/toggle" above is the settings command.
		if (text.equals("map"))
		{
			return new Command(Type.MAP, "", null);
		}

		// Quest journal / board commands work in the dungeon too;
		// accept is town-only, turn-in reaches Skye at the entrance.
		if (text.equals("quests") || text.equals("journal")
				|| text.equals("quest log") || text.equals("quest")
				|| text.startsWith("accept ") || text.equals("accept")
				|| text.startsWith("abandon ") || text.equals("abandon")
				|| text.startsWith("turn in ") || text.equals("turn in")
				|| text.startsWith("turnin ") || text.equals("turnin"))
		{
			return new Command(Type.QUESTS, text, null);
		}
		if (verb.equals("buy") || text.equals("buyback") || text.equals("skye"))
		{
			return new Command(Type.BUY, text, null);
		}

		if (text.equals("recover") || text.equals("arcane recovery"))
		{
			return new Command(Type.RECOVER, "", null);
		}

		if (text.equals("lay on hands") || text.startsWith("lay on hands "))
		{
			return new Command(Type.LAY_ON_HANDS,
					text.substring("lay on hands".length()).trim(), null);
		}

		switch (verb)
		{
		case "look":
		case "l":
		case "examine":
		case "x":
			return new Command(Type.LOOK, rest, null);
		case "search":
			return new Command(Type.SEARCH, rest, null);
		case "walk":
		case "go":
		case "move":
		case "head":
			// "go back" / "walk back": return the way you came.
			if (rest.equals("back"))
			{
				return new Command(Type.BACK, "", null);
			}
			return new Command(Type.WALK, rest, null);
		case "back":
		case "return":
			return new Command(Type.BACK, rest, null);
		case "take":
		case "get":
		case "grab":
		case "loot":
		case "pick":
			// "pick up the dagger" -> "the dagger"
			return new Command(Type.TAKE, stripLeading(rest, "up "), null);
		case "use":
		case "drink":
		case "hit":
		case "strike":
		case "open":
			return parseUse(verb, rest);
		case "talk":
		case "speak":
		case "chat":
		case "ask":
			// Full text kept: 'ask prisoner about home' routes by topic.
			return new Command(Type.TALK, text, null);
		case "fight":
		case "attack":
		case "kill":
			return new Command(Type.FIGHT, rest, null);
		case "inventory":
		case "inv":
		case "i":
		case "pack":
			return new Command(Type.INVENTORY, rest, null);
		case "character":
		case "stats":
		case "status":
		case "sheet":
			return new Command(Type.CHARACTER, rest, null);
		case "equip":
		case "wear":
		case "wield":
			return new Command(Type.EQUIP, rest, null);
		case "unequip":
		case "remove":
			return new Command(Type.UNEQUIP, rest, null);
		case "help":
		case "?":
		case "commands":
			return new Command(Type.HELP, rest, null);
		case "save":
			return new Command(Type.SAVE, rest, null);
		case "quit":
		case "exit":
			return new Command(Type.QUIT, rest, null);
		case "descend":
		case "down":
		case "deeper":
			return new Command(Type.DESCEND, rest, null);
		case "leave":
			return new Command(Type.LEAVE, rest, null);
		case "steal":
		case "pickpocket":
			// Unlisted, same as town: not in action lists or help.
			return new Command(Type.STEAL, stripLeading(rest, "from "), null);
		case "give":
			return new Command(Type.GIVE, rest, null);
		case "heal":
			return new Command(Type.HEAL, rest, null);
		case "cast":
			return new Command(Type.CAST, rest, null);
		default:
			return new Command(Type.UNKNOWN, text, null);
		}
	}

	private static Command parseUse(String verb, String rest)
	{
		// "use longsword on cracked wall" / "hit wall with longsword" /
		// "open chest" / "drink potion"
		if (verb.equals("open"))
		{
			return new Command(Type.USE, "", rest.isEmpty() ? "chest" : rest);
		}
		int onIndex = rest.indexOf(" on ");
		if (onIndex >= 0)
		{
			return new Command(Type.USE, rest.substring(0, onIndex).trim(),
					rest.substring(onIndex + 4).trim());
		}
		int withIndex = rest.indexOf(" with ");
		if (withIndex >= 0)
		{
			// "hit cracked wall with longsword": item after "with".
			return new Command(Type.USE, rest.substring(withIndex + 6).trim(),
					rest.substring(0, withIndex).trim());
		}
		return new Command(Type.USE, rest, null);
	}

	private static String stripLeading(String text, String prefix)
	{
		return text.startsWith(prefix) ? text.substring(prefix.length()).trim() : text;
	}
}
