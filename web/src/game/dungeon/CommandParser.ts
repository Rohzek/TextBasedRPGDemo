import { Direction } from "./Direction.js";

/**
 * Free-text command parsing for exploration, with synonyms. Pure and
 * stateless so it ports to TypeScript as-is and unit-tests easily.
 * Unknown input parses as UNKNOWN; the game answers helpfully and
 * never crashes on it.
 */
export class CommandParser {
  private constructor() {}

  static parse(input: string | null | undefined): CommandParser.Command {
    if (input == null || input.trim() === "") {
      return new CommandParser.Command(CommandParser.Type.EMPTY, "", null);
    }
    const text = input.trim().toLowerCase();
    const words = text.split(/\s+/);
    const verb = words[0];
    const rest = text.length > verb.length ? text.substring(verb.length).trim() : "";

    // Bare directions: "north", "n", ...
    if (Direction.parse(verb) != null && words.length === 1) {
      return new CommandParser.Command(CommandParser.Type.WALK, verb, null);
    }

    if (
      text === "settings" ||
      text === "options" ||
      text === "text speed" ||
      text === "speed" ||
      text.startsWith("speed ") ||
      text.startsWith("text speed ") ||
      text === "units" ||
      text.startsWith("units ") ||
      text === "dynamic" ||
      text.startsWith("dynamic ") ||
      text === "dynamic text" ||
      text.startsWith("dynamic text ") ||
      text === "map on" ||
      text === "map off" ||
      text === "map toggle" ||
      text === "show map" ||
      text.startsWith("show map ")
    ) {
      return new CommandParser.Command(CommandParser.Type.SETTINGS, text, null);
    }

    // Bare "map" shows the discovered-places map (unlisted);
    // "map on/off/toggle" above is the settings command.
    if (text === "map") {
      return new CommandParser.Command(CommandParser.Type.MAP, "", null);
    }

    // Quest journal / board commands work in the dungeon too;
    // accept is town-only, turn-in reaches Skye at the entrance.
    if (
      text === "quests" || text === "journal" || text === "quest log"
      || text === "quest" || text.startsWith("accept ") || text === "accept"
      || text.startsWith("abandon ") || text === "abandon"
      || text.startsWith("turn in ") || text === "turn in"
      || text.startsWith("turnin ") || text === "turnin"
    ) {
      return new CommandParser.Command(CommandParser.Type.QUESTS, text, null);
    }
    if (verb === "buy" || text === "buyback" || text === "skye") {
      return new CommandParser.Command(CommandParser.Type.BUY, text, null);
    }
    if (verb === "trade" || verb === "sell" || text === "browse") {
      return new CommandParser.Command(CommandParser.Type.TRADE, text, null);
    }

    if (text === "recover" || text === "arcane recovery") {
      return new CommandParser.Command(CommandParser.Type.RECOVER, "", null);
    }

    if (text === "lay on hands" || text.startsWith("lay on hands ")) {
      return new CommandParser.Command(
        CommandParser.Type.LAY_ON_HANDS,
        text.substring("lay on hands".length).trim(),
        null,
      );
    }

    switch (verb) {
      case "look":
      case "l":
      case "examine":
      case "x":
        return new CommandParser.Command(CommandParser.Type.LOOK, rest, null);
      case "search":
        return new CommandParser.Command(CommandParser.Type.SEARCH, rest, null);
      case "walk":
      case "go":
      case "move":
      case "head":
        // "go back" / "walk back": return the way you came.
        if (rest === "back") {
          return new CommandParser.Command(CommandParser.Type.BACK, "", null);
        }
        return new CommandParser.Command(CommandParser.Type.WALK, rest, null);
      case "back":
      case "return":
        return new CommandParser.Command(CommandParser.Type.BACK, rest, null);
      case "take":
      case "get":
      case "grab":
      case "loot":
      case "pick":
        // "pick up the dagger" -> "the dagger"
        return new CommandParser.Command(
          CommandParser.Type.TAKE,
          CommandParser.stripLeading(rest, "up "),
          null,
        );
      case "hit":
      case "strike":
        // "hit chest" attacks the chest (0.5.0); it must not route
        // through USE, where a bare feature name opens it.
        if (rest.replace(/^the /, "") === "chest") {
          return new CommandParser.Command(CommandParser.Type.FIGHT, "chest", null);
        }
        return CommandParser.parseUse(verb, rest);
      case "use":
      case "drink":
      case "eat":
      case "open":
        return CommandParser.parseUse(verb, rest);
      case "light":
        // "light torch" / "light lantern" = use the light source.
        return new CommandParser.Command(
          CommandParser.Type.USE, rest === "" ? "torch" : rest, null);
      case "mark":
        // "mark" / "mark room" = chalk-mark this room.
        return new CommandParser.Command(
          CommandParser.Type.USE, "chalk", null);
      case "rest":
      case "camp":
        // Bare "rest": the exploration layer picks the best
        // unspent carried rest gear (tent and bedroll each have
        // their own once-per-run use, 0.6.0). "rest tent" /
        // "rest bedroll" name one explicitly.
        return new CommandParser.Command(
          CommandParser.Type.USE, rest === "" ? "rest" : rest, null);
      case "throw":
      case "scatter":
        // "throw acid vial" (at the room's enemy, if any).
        return new CommandParser.Command(
          CommandParser.Type.USE, rest, "enemy");
      case "talk":
      case "speak":
      case "chat":
      case "ask":
        // Full text kept: 'ask prisoner about home' routes by topic.
        return new CommandParser.Command(CommandParser.Type.TALK, text, null);
      case "fight":
      case "attack":
      case "kill":
        return new CommandParser.Command(CommandParser.Type.FIGHT, rest, null);
      case "inventory":
      case "inv":
      case "i":
      case "pack":
        return new CommandParser.Command(CommandParser.Type.INVENTORY, rest, null);
      case "character":
      case "stats":
      case "status":
      case "sheet":
        return new CommandParser.Command(CommandParser.Type.CHARACTER, rest, null);
      case "equip":
      case "wear":
      case "wield":
        return new CommandParser.Command(CommandParser.Type.EQUIP, rest, null);
      case "discard":
      case "drop":
        return new CommandParser.Command(CommandParser.Type.DISCARD, rest, null);
      case "unequip":
      case "remove":
        return new CommandParser.Command(CommandParser.Type.UNEQUIP, rest, null);
      case "help":
      case "?":
      case "commands":
        return new CommandParser.Command(CommandParser.Type.HELP, rest, null);
      case "save":
        return new CommandParser.Command(CommandParser.Type.SAVE, rest, null);
      case "quit":
      case "exit":
        return new CommandParser.Command(CommandParser.Type.QUIT, rest, null);
      case "descend":
      case "down":
      case "deeper":
        return new CommandParser.Command(CommandParser.Type.DESCEND, rest, null);
      case "leave":
        return new CommandParser.Command(CommandParser.Type.LEAVE, rest, null);
      case "steal":
      case "pickpocket":
        // Unlisted, same as town: not in action lists or help.
        return new CommandParser.Command(
          CommandParser.Type.STEAL,
          CommandParser.stripLeading(rest, "from "),
          null,
        );
      case "give":
        return new CommandParser.Command(CommandParser.Type.GIVE, rest, null);
      case "heal":
        return new CommandParser.Command(CommandParser.Type.HEAL, rest, null);
      case "cast":
        return new CommandParser.Command(CommandParser.Type.CAST, rest, null);
      case "recharge":
        // MP class-feature recharge (0.6.0).
        return new CommandParser.Command(CommandParser.Type.RECHARGE, rest, null);
      default:
        return new CommandParser.Command(CommandParser.Type.UNKNOWN, text, null);
    }
  }

  private static parseUse(verb: string, rest: string): CommandParser.Command {
    // "use longsword on cracked wall" / "hit wall with longsword" /
    // "open chest" / "drink potion"
    if (verb === "open") {
      return new CommandParser.Command(
        CommandParser.Type.USE,
        "",
        rest === "" ? "chest" : rest,
      );
    }
    const onIndex = rest.indexOf(" on ");
    if (onIndex >= 0) {
      return new CommandParser.Command(
        CommandParser.Type.USE,
        rest.substring(0, onIndex).trim(),
        rest.substring(onIndex + 4).trim(),
      );
    }
    const withIndex = rest.indexOf(" with ");
    if (withIndex >= 0) {
      // "hit cracked wall with longsword": item after "with".
      return new CommandParser.Command(
        CommandParser.Type.USE,
        rest.substring(withIndex + 6).trim(),
        rest.substring(0, withIndex).trim(),
      );
    }
    return new CommandParser.Command(CommandParser.Type.USE, rest, null);
  }

  private static stripLeading(text: string, prefix: string): string {
    return text.startsWith(prefix) ? text.substring(prefix.length).trim() : text;
  }
}

export namespace CommandParser {
  export enum Type {
    LOOK = "LOOK",
    SEARCH = "SEARCH",
    WALK = "WALK",
    TAKE = "TAKE",
    USE = "USE",
    TALK = "TALK",
    FIGHT = "FIGHT",
    INVENTORY = "INVENTORY",
    CHARACTER = "CHARACTER",
    EQUIP = "EQUIP",
    UNEQUIP = "UNEQUIP",
    DISCARD = "DISCARD",
    HELP = "HELP",
    SAVE = "SAVE",
    QUIT = "QUIT",
    DESCEND = "DESCEND",
    LEAVE = "LEAVE",
    BACK = "BACK",
    SETTINGS = "SETTINGS",
    LAY_ON_HANDS = "LAY_ON_HANDS",
    RECOVER = "RECOVER",
    STEAL = "STEAL",
    GIVE = "GIVE",
    HEAL = "HEAL",
    CAST = "CAST",
    RECHARGE = "RECHARGE",
    MAP = "MAP",
    QUESTS = "QUESTS",
    BUY = "BUY",
    TRADE = "TRADE",
    UNKNOWN = "UNKNOWN",
    EMPTY = "EMPTY",
  }

  export class Command {
    readonly type: Type;
    /** Everything after the verb, trimmed (may be empty). */
    readonly argument: string;
    /** For USE: the target after "on", or null. */
    readonly target: string | null;

    constructor(type: Type, argument: string | null, target: string | null) {
      this.type = type;
      this.argument = argument == null ? "" : argument;
      this.target = target;
    }
  }
}
