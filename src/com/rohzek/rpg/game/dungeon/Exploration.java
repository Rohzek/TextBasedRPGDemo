package com.rohzek.rpg.game.dungeon;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.Combat;
import com.rohzek.rpg.game.Descriptions;
import com.rohzek.rpg.game.MapView;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.enemies.Enemies;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.EnemyFactory;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.ItemPotion;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Weapon;
import com.rohzek.rpg.game.npc.Dialogue;
import com.rohzek.rpg.game.npc.DungeonDialogue;
import com.rohzek.rpg.game.npc.NpcRegistry;
import com.rohzek.rpg.game.npc.NpcSheet;
import com.rohzek.rpg.game.quest.Quests;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownConversation;
import com.rohzek.rpg.game.town.TownDialogue;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.util.DynamicText;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.RunSave;

/**
 * Zork-style dungeon exploration: detailed room descriptions, a
 * contextual action list, and free-text commands (see
 * {@link CommandParser}). All state lives in the {@link Dungeon} rooms
 * plus the character, autosaved to the .run file on every change, so
 * quitting or EOF mid-run resumes exactly here.
 */
public class Exploration
{
	public enum Result
	{
		/** Beat the boss and left; loot banked by the caller. */
		LEFT,
		/** Permadeath; caller deletes the saves. */
		DIED,
		/** Save-and-quit (or EOF); run save is current. */
		QUIT_SAVED
	}

	private final GameIO io;
	private final Character character;
	private Dungeon dungeon;
	private int currentRoomId;
	private int previousRoomId;
	private boolean bossDefeated;
	/** Direction the player entered the current room from (way back). */
	private Direction enteredFrom;
	/**
	 * The persistent town, for quests and Skye at the entrance.
	 * Null in isolated tests: quest/Skye hooks simply stay quiet.
	 */
	private Town town;

	public Exploration(GameIO io, Character character, Dungeon dungeon)
	{
		this(io, character, dungeon, dungeon.startId, dungeon.startId, false);
	}

	public Exploration(GameIO io, Character character, Dungeon dungeon, int currentRoomId,
			int previousRoomId, boolean bossDefeated)
	{
		this(io, character, dungeon, currentRoomId, previousRoomId, bossDefeated, null);
	}

	public Exploration(GameIO io, Character character, Dungeon dungeon, int currentRoomId,
			int previousRoomId, boolean bossDefeated, Direction enteredFrom)
	{
		this.io = io;
		this.character = character;
		this.dungeon = dungeon;
		this.currentRoomId = currentRoomId;
		this.previousRoomId = previousRoomId;
		this.bossDefeated = bossDefeated;
		this.enteredFrom = enteredFrom;
	}

	public Direction enteredFrom()
	{
		return this.enteredFrom;
	}

	/** Attach the town (quests, Skye). Call before run(). */
	public void setTown(Town town)
	{
		this.town = town;
	}

	/** Skye stands in the entrance room of every floor, alive permitting. */
	private boolean skyeHere(Room room)
	{
		return this.town != null && this.town.alive(TownNpc.SKYE)
				&& room.kind == Room.Kind.START;
	}

	private void printQuestMessages(List<String> messages)
	{
		for (String message : messages)
		{
			Typewriter.Type(message, Style.XP);
		}
	}

	public Dungeon dungeon()
	{
		return this.dungeon;
	}

	public boolean bossDefeated()
	{
		return this.bossDefeated;
	}

	private Room current()
	{
		return this.dungeon.room(this.currentRoomId);
	}

	/**
	 * Press-Enter pause + clear; skipped for non-terminal input.
	 * Queued input is discarded first so an Enter pressed while
	 * the result was typing cannot clear it unread (see Game).
	 */
	private boolean pauseAndClear()
	{
		if (!io.interactive())
		{
			return true;
		}
		io.discardQueuedInput();
		Typewriter.Type("\nPress Enter to continue...", Style.COMMAND);
		if (io.readLine() == null)
		{
			return false;
		}
		io.clearScreen();
		return true;
	}

	private void autosave()
	{
		RunSave.of(this.character, this.dungeon, this.currentRoomId, this.previousRoomId,
				this.bossDefeated, this.enteredFrom).write();
	}

	public Result run()
	{
		Room room = current();
		boolean firstEntry = !room.visited;
		room.visited = true;
		this.character.deepestFloor = Math.max(this.character.deepestFloor, this.dungeon.floor);
		if (this.town != null)
		{
			Quests.placeQuestItems(this.town, this.dungeon, this.character);
			if (firstEntry)
			{
				printQuestMessages(Quests.event(this.town, this.character,
						Quests.Kind.EXPLORE, "", 1));
			}
			printQuestMessages(Quests.refreshProgress(this.town, this.character));
		}
		autosave();
		io.clearScreen();
		describeRoom(room, true);

		while (true)
		{
			Typewriter.Type("\nWhat would you like to do?", Style.COMMAND);
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return Result.QUIT_SAVED;
			}
			CommandParser.Command command = CommandParser.parse(input);
			if (command.type == CommandParser.Type.EMPTY)
			{
				continue;
			}
			Result result = handle(command);
			if (result != null)
			{
				return result;
			}
			// Scene flow: the command's result stays readable until
			// Enter, then the screen clears and the room is
			// re-described fresh. Pauses are skipped for piped input.
			if (!pauseAndClear())
			{
				autosave();
				return Result.QUIT_SAVED;
			}
			describeRoom(current(), true);
		}
	}

	/** Returns a Result when the run ends, else null to keep exploring. */
	private Result handle(CommandParser.Command command)
	{
		Room room = current();
		switch (command.type)
		{
		case EMPTY:
			return null;
		case LOOK:
			if (command.argument.isBlank() || command.argument.equals("around"))
			{
				lookAround(room);
				autosave();
			} else
			{
				examine(room, command.argument);
				autosave();
			}
			return null;
		case SEARCH:
			return search(room);
		case WALK:
			return walk(command.argument);
		case TAKE:
			take(room, command.argument);
			autosave();
			return null;
		case USE:
			return use(room, command);
		case TALK:
			talk(room, command.argument);
			autosave();
			return null;
		case FIGHT:
			return fight(room);
		case INVENTORY:
			io.clearScreen();
			printInventory(this.character);
			return null;
		case CHARACTER:
			io.clearScreen();
			printCharacter(this.character);
			return null;
		case EQUIP:
			equip(command.argument);
			autosave();
			return null;
		case UNEQUIP:
			Typewriter.Type(this.character.inventory.unequip(command.argument));
			this.character.recalculateAC();
			autosave();
			return null;
		case LAY_ON_HANDS:
			layOnHands(command.argument);
			autosave();
			return null;
		case RECOVER:
		{
			int recovered = this.character.arcaneRecovery();
			Typewriter.Type(recovered < 0
					? "Arcane Recovery is a Wizard feature, once per long rest."
					: recovered == 0 ? "No spent slots to recover."
							: "Arcane Recovery: " + recovered + " slot(s) restored from your spellbook.");
			autosave();
			return null;
		}
		case STEAL:
			Result stealResult = stealFromNpc(room);
			autosave();
			return stealResult;
		case GIVE:
			givePotion(room, command.argument);
			autosave();
			return null;
		case HEAL:
			healWounded(room, command.argument);
			autosave();
			return null;
		case CAST:
			castExploration(room, command.argument);
			autosave();
			return null;
		case QUESTS:
			questCommand(room, command.argument);
			autosave();
			return null;
		case BUY:
			return buyFromSkye(room, command.argument);
		case MAP:
			io.clearScreen();
			// Explicit request prints even while show_map is off.
			Typewriter.TypeInstant(MapView.ascii(
					MapView.dungeon(this.dungeon, this.currentRoomId)), Style.EXIT);
			return null;
		case HELP:
			io.clearScreen();
			printHelp();
			return null;
		case SAVE:
			autosave();
			Typewriter.Type("Run saved. You can quit and resume this dungeon later.");
			return null;
		case QUIT:
			autosave();
			Typewriter.Type("You make camp in the dark and rest. (Run saved; resume it from the title.)");
			// Farewell pause before the title screen clears it.
			pauseAndClear();
			return Result.QUIT_SAVED;
		case DESCEND:
			return descend(room);
		case SETTINGS:
			if (!com.rohzek.rpg.game.SettingsMenu.open(io, command.argument))
			{
				autosave();
				return Result.QUIT_SAVED;
			}
			return null;
		case BACK:
			return goBack(room);
		case LEAVE:
			// "leave" banks loot only in the defeated boss's chamber
			// (and at the descend/leave prompt). In free exploration
			// it is a back shortcut -- including leaving a wounded
			// NPC be, which is just walking back the way you came.
			if (this.bossDefeated && room.kind == Room.Kind.BOSS)
			{
				return leave(room);
			}
			return goBack(room);
		default:
			Typewriter.Type("I don't understand \"" + command.argument
					+ "\". Try one of these: " + actionList(room), Style.WARNING);
			return null;
		}
	}

	// ------------------------------------------------------------------
	// Room presentation
	// ------------------------------------------------------------------

	/** Description state for a room: who/what is here right now. */
	private Descriptions.DungeonState dungeonDescriptionState(Room room)
	{
		return new Descriptions.DungeonState(
				room.description + "|" + room.lookDescription,
				this.dungeon.floor, room.id, room.kind.name(), room.feature,
				room.featureResolved, room.hasLiveEnemy(), room.boss,
				this.bossDefeated, room.mimic, room.npcKind, room.npcPresent(),
				!room.lootItems.isEmpty() || !room.lootCoins.isEmpty(),
				room.searched);
	}

	/**
	 * Context choices for web popups: examinables, the room NPC,
	 * visible loot, and known spells. No-op on the console.
	 */
	private void emitRoomContext(Room room)
	{
		List<GameIO.ContextChoice> choices = new ArrayList<>();
		for (com.rohzek.rpg.game.Examine.Target target : roomExaminables(room))
		{
			choices.add(new GameIO.ContextChoice("examinable", target.name(),
					"examine " + target.name().toLowerCase(Locale.ROOT), null));
		}
		if (room.npcPresent())
		{
			choices.add(new GameIO.ContextChoice("npc", room.npcName, "talk",
					room.npcKind));
		}
		for (String item : room.lootItems)
		{
			choices.add(new GameIO.ContextChoice("item", item,
					"take " + item.toLowerCase(Locale.ROOT), "lying in the open"));
		}
		if (!room.lootCoins.isEmpty())
		{
			choices.add(new GameIO.ContextChoice("item", "coins", "take coins",
					room.lootCoins.describe()));
		}
		for (String spell : this.character.knownSpells)
		{
			choices.add(new GameIO.ContextChoice("spell", spell,
					"cast " + spell.toLowerCase(Locale.ROOT), null));
		}
		if (skyeHere(room))
		{
			choices.add(new GameIO.ContextChoice("npc", TownNpc.SKYE.fullName(),
					"talk to skye", Town.opinionLabel(this.town.opinion(TownNpc.SKYE))));
			for (String name : this.town.skyeStock)
			{
				Item item = Items.byName(name);
				if (item != null)
				{
					choices.add(new GameIO.ContextChoice("buyback", item.name,
							"buy " + item.name.toLowerCase(Locale.ROOT),
							(this.town.skyeEffectivePriceCopper(item) == 0 ? "FREE" : Money.describeCopper(this.town.skyePriceCopper(item)))));
				}
			}
			for (Quests.Quest quest : this.town.activeQuests)
			{
				if (quest.complete() && quest.giver.equals(TownNpc.SKYE.name)
						&& quest.acceptedBy.equals(this.character.name))
				{
					choices.add(new GameIO.ContextChoice("quest",
							"Turn in: " + quest.title,
							"turn in " + quest.title.toLowerCase(Locale.ROOT),
							"to Skye"));
				}
			}
		}
		if (this.town != null)
		{
			choices.add(new GameIO.ContextChoice("quest", "Quest log", "quests",
					this.town.activeQuests.size() + " active"));
		}
		io.setContextChoices(choices);
	}

	/**
	 * Describe a room at its dynamic-text tier: first description
	 * at base speed, re-descriptions/revisits faster, looked-around
	 * or examined rooms fastest. Per run, in the .run save.
	 */
	private void describeRoom(Room room, boolean full)
	{
		DynamicText.Tier tier = DynamicText.roomTier(room.descriptionsShown,
				room.lookedAround, room.examined);
		room.descriptionsShown++;
		Typewriter.pushDelay(DynamicText.delayMs(tier));
		try
		{
			describeRoomBody(room, full);
		} finally
		{
			Typewriter.popDelay();
		}
	}

	private void describeRoomBody(Room room, boolean full)
	{
		io.setTitle("RPG " + RPGGame.VERSION + " -- Floor " + this.dungeon.floor + " -- "
				+ this.character.name + " HP: " + this.character.health.current + "/"
				+ this.character.health.max);
		Typewriter.Type("\n-- Floor " + this.dungeon.floor + " --", Style.TITLE);
		Descriptions.DungeonState descriptionState = dungeonDescriptionState(room);
		String entry = Descriptions.dungeonEntryOverride(descriptionState);
		Typewriter.Type((entry != null ? entry : room.description) + " "
				+ Descriptions.dungeonConcise(descriptionState));
		if (room.lookedAround && room.lookDescription != null
				&& !room.lookDescription.isBlank())
		{
			Typewriter.Type(room.lookDescription + " "
					+ Descriptions.dungeonLook(descriptionState));
		}
		if (this.enteredFrom != null && room.exits.contains(this.enteredFrom))
		{
			Typewriter.Type("You entered from the " + this.enteredFrom.label
					+ " (the way back).", Style.EXIT);
		}
		if (room.hasLiveEnemy() && !room.mimic)
		{
			String weapon = room.enemyActions.isEmpty() ? ""
					: " It carries a " + room.enemyActions.get(0).split("\\|")[0].toLowerCase(Locale.ROOT) + ".";
			Typewriter.Type(room.boss ? room.enemyName + " rises to meet you!" + weapon
					: "A " + room.enemyName.toLowerCase(Locale.ROOT) + " lurks here, watching you." + weapon,
					Style.ENEMY);
		}
		if (room.npcPresent())
		{
			Typewriter.Type("Here you see " + room.npcName + " (level " + room.npcLevel + " "
					+ room.npcSheet().classTitle() + ")"
					+ (room.npcReturning ? " -- you have met before." : "") + ".", Style.NPC);
			if ("wounded".equals(room.npcKind))
			{
				Typewriter.Type("They are hurt: " + room.npcHp + "/" + room.npcMaxHp
						+ " HP. Talk to them, heal them, give a potion, or leave them be.",
						Style.WARNING);
			}
		}
		if (skyeHere(room))
		{
			Typewriter.Type("Skye the Recovery Broker is here by the stairs, blanket "
					+ "spread" + (this.town.skyeStock.isEmpty() ? " and bare."
							: ": " + String.join(", ", this.town.skyeStock) + ".")
					+ " Returning here to talk or buy does not end the run. "
					+ "('talk to Skye', 'buy <item>')", Style.NPC);
		}
		if (!room.lootItems.isEmpty() || !room.lootCoins.isEmpty())
		{
			List<String> visible = new ArrayList<>(room.lootItems);
			if (!room.lootCoins.isEmpty())
			{
				visible.add(room.lootCoins.describe() + " in loose coins");
			}
			Typewriter.Type("You can see: " + String.join(", ", visible) + ".", Style.ITEM);
		}
		List<String> exits = new ArrayList<>();
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				exits.add(direction.label + (direction == this.enteredFrom ? " (back)" : ""));
			}
		}
		// Exits in chat only when the map is hidden.
		if (!Settings.showMap)
		{
			Typewriter.Type("Exits: " + String.join(", ", exits) + ".", Style.EXIT);
		}
		if (full)
		{
			if (io.printsActionOptions())
			{
				Typewriter.Type("Actions: " + actionList(room), Style.COMMAND);
			}
			if (Settings.showMap)
			{
				Typewriter.TypeInstant(MapView.ascii(
						MapView.dungeon(this.dungeon, this.currentRoomId)),
						Style.EXIT);
			}
			emitRoomContext(room);
		}
	}

	/**
	 * "look around": the detailed version. Seeded room detail plus
	 * dynamic close-ups -- feature, enemy weapon, NPC, a hint that
	 * something hidden might be here (without giving it away), and
	 * what each exit feels like.
	 */
	private void lookAround(Room room)
	{
		room.lookedAround = true;
		// The expanded description is the big one: familiar tier.
		Typewriter.pushDelay(DynamicText.delayMs(DynamicText.Tier.FAMILIAR));
		try
		{
			lookAroundBody(room);
		} finally
		{
			Typewriter.popDelay();
		}
	}

	private void lookAroundBody(Room room)
	{
		Typewriter.Type("\nYou look around carefully.", Style.TITLE);
		if (this.character.className().equals("Ranger"))
		{
			Typewriter.Type("Tracking: " + bossHint(room, this.dungeon.bossRoom())
					+ " Favored prey sign is fresh here.", Style.XP);
		}
		Descriptions.DungeonState descriptionState = dungeonDescriptionState(room);
		if (room.lookDescription != null && !room.lookDescription.isBlank())
		{
			Typewriter.Type(room.lookDescription + " "
					+ Descriptions.dungeonLook(descriptionState));
		} else
		{
			// Run saves from before look descriptions existed.
			String entry = Descriptions.dungeonEntryOverride(descriptionState);
			Typewriter.Type((entry != null ? entry : room.description) + " "
					+ Descriptions.dungeonLook(descriptionState));
		}
		if (room.hasLiveEnemy() && !room.mimic)
		{
			String weapon = room.enemyActions.isEmpty() ? "its claws"
					: "a " + room.enemyActions.get(0).split("\\|")[0].toLowerCase(Locale.ROOT);
			Typewriter.Type("The " + room.enemyName.toLowerCase(Locale.ROOT) + " is armed with "
					+ weapon + " -- only that, but it looks practiced. ("
					+ room.enemyHp + " HP)", Style.ENEMY);
		}
		if (room.npcPresent())
		{
			Typewriter.Type("Up close: " + room.npcName
					+ (room.npcTalked ? ", already spoken with." : ", waiting to see what you'll do."),
					Style.NPC);
			Typewriter.Type(room.npcSheet().sheet(room.npcHp, room.npcOpinion), Style.NPC);
		}
		boolean hiddenHere = !room.hiddenItems.isEmpty() || !room.hiddenCoins.isEmpty();
		if (hiddenHere && !(room.feature != null && room.feature.equals("chest")))
		{
			Typewriter.Type(room.searched
					? "Something about this room still feels unfinished, as if you missed a spot."
					: "One patch of floor/wall/shadow looks subtly wrong, as if disturbed long ago. "
							+ "Searching might turn something up.", Style.WARNING);
		} else if (room.searched)
		{
			Typewriter.Type("You've already searched here thoroughly.");
		}
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				Room next = this.dungeon.neighbor(room, direction);
				String feel = next != null && next.visited ? "a way you've been"
						: "unexplored dark";
				String back = direction == this.enteredFrom ? " (the way back)" : "";
				Typewriter.Type("To the " + direction.label + ": " + feel + back + ".", Style.EXIT);
			}
		}
	}


	/** "examine X": feature, enemy, NPC, loot, exits, scenery. */
	/** Everything examinable in a room, dynamic bits current. */
	private List<com.rohzek.rpg.game.Examine.Target> roomExaminables(Room room)
	{
		List<com.rohzek.rpg.game.Examine.Target> targets = new ArrayList<>();
		if (room.feature != null)
		{
			targets.add(new com.rohzek.rpg.game.Examine.Target(room.feature,
					List.of("feature"),
					room.featureResolved
							? "The " + room.feature + " has given up its secrets."
							: "The " + room.feature + " invites interaction: "
							+ (room.feature.equals("chest") ? "'open chest' -- carefully."
									: "'use <item> on " + room.feature + "'.")));
		}
		if (room.hasLiveEnemy())
		{
			String weapon = room.enemyActions.isEmpty() ? "its claws"
					: "a " + room.enemyActions.get(0).split("\\|")[0].toLowerCase(Locale.ROOT);
			targets.add(new com.rohzek.rpg.game.Examine.Target(room.enemyName,
					List.of("enemy", "monster", room.boss ? "boss" : "creature"),
					room.mimic ? "It looks like a treasure chest. It is doing a very good job of that."
							: "The " + room.enemyName.toLowerCase(Locale.ROOT) + ", armed with "
							+ weapon + " -- only that, but practiced. " + room.enemyHp + "/"
							+ room.enemyMaxHp + " HP. 'fight' to engage."));
		}
		if (room.npcPresent())
		{
			targets.add(new com.rohzek.rpg.game.Examine.Target(room.npcName,
					List.of(room.npcPersonalName == null ? "adventurer" : room.npcPersonalName,
							"adventurer", "npc"),
					room.npcSheet().sheet(room.npcHp, room.npcOpinion)));
		}
		if (skyeHere(room))
		{
			targets.add(new com.rohzek.rpg.game.Examine.Target(TownNpc.SKYE.fullName(),
					List.of("Skye", "broker", "recovery broker", "blanket"),
					TownNpc.SKYE.sheet(this.town.state(TownNpc.SKYE).currentHp,
							this.town.opinion(TownNpc.SKYE))));
		}
		for (String item : room.lootItems)
		{
			targets.add(new com.rohzek.rpg.game.Examine.Target(item, List.of("loot"),
					item + ", lying in the open. 'take " + item.toLowerCase(Locale.ROOT) + "'."));
		}
		if (!room.lootCoins.isEmpty())
		{
			targets.add(new com.rohzek.rpg.game.Examine.Target("coins", List.of("coin", "loot"),
					room.lootCoins.describe() + " in loose coins. 'take coins'."));
		}
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				Room next = this.dungeon.neighbor(room, direction);
				targets.add(new com.rohzek.rpg.game.Examine.Target(direction.label + " exit",
						List.of(direction.label, "door", "exit", "passage"),
						"To the " + direction.label + ": "
						+ (next != null && next.visited ? "a way you've been."
								: "unexplored dark.")
						+ (direction == this.enteredFrom ? " (the way back)" : "")));
			}
		}
		targets.add(new com.rohzek.rpg.game.Examine.Target("walls",
				List.of("wall", "floor", "shadow", "ceiling", "room"),
				room.searched ? "You've already searched here thoroughly."
						: "Old stone, older damp. 'search' might turn something up."));
		return targets;
	}

	private void examine(Room room, String query)
	{
		String q = com.rohzek.rpg.game.Examine.normalize(
				query.startsWith("at ") ? query.substring(3) : query);
		List<com.rohzek.rpg.game.Examine.Target> targets = roomExaminables(room);
		com.rohzek.rpg.game.Examine.Result result =
				com.rohzek.rpg.game.Examine.match(targets, q);
		switch (result.kind())
		{
		case FOUND -> {
			Typewriter.Type("\n" + result.target().text()
					+ Descriptions.examineDetail(
							this.dungeon.floor + "|" + room.id + "|" + room.description,
							result.target().name(), result.target().text()));
			// Examining something makes the room familiar:
			// its description types fastest from now on.
			room.examined = true;
		}
		case AMBIGUOUS -> {
			List<String> names = new ArrayList<>();
			for (com.rohzek.rpg.game.Examine.Target candidate : result.candidates())
			{
				names.add(candidate.name());
			}
			Typewriter.Type("Which do you mean: " + String.join(", ", names)
					+ "? Examine one by its fuller name.", Style.WARNING);
		}
		default -> {
			List<String> names = new ArrayList<>();
			for (com.rohzek.rpg.game.Examine.Target target : targets)
			{
				names.add(target.name());
			}
			Typewriter.Type("You don't see \"" + query + "\" here. Try 'look around', "
					+ "or examine: " + String.join(", ", names) + ".", Style.WARNING);
		}
		}
	}

	private String actionList(Room room)
	{
		List<String> actions = new ArrayList<>();
		actions.add("look around");
		actions.add("examine <thing>");
		actions.add("search");
		if (room.hasLiveEnemy() && !room.mimic)
		{
			actions.add("fight");
		}
		if (room.feature != null && !room.featureResolved)
		{
			actions.add(room.feature.equals("chest") ? "open chest" : "use <item> on " + room.feature);
		}
		if (room.npcPresent())
		{
			actions.add("talk");
			if ("wounded".equals(room.npcKind))
			{
				actions.add("heal");
				actions.add("give potion");
			}
		}
		if (!room.lootItems.isEmpty() || !room.lootCoins.isEmpty())
		{
			actions.add("take <item>");
		}
		List<String> exits = new ArrayList<>();
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				exits.add(direction.label);
			}
		}
		actions.add("walk " + String.join("/", exits));
		if (this.enteredFrom != null && room.exits.contains(this.enteredFrom))
		{
			actions.add("back");
		}
		if (this.bossDefeated && room.kind == Room.Kind.BOSS)
		{
			actions.add("descend");
			actions.add("leave");
		}
		if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0)
		{
			actions.add("lay on hands");
		}
		if (this.character.isCaster() && !this.character.knownSpells.isEmpty())
		{
			actions.add("cast <spell>");
		}
		if (skyeHere(room))
		{
			actions.add("talk to Skye");
			actions.add("buy <item>");
		}
		actions.add("quests");
		actions.add("inventory");
		actions.add("help");
		actions.add("save");
		actions.add("quit");
		return String.join(", ", actions);
	}

	/** Paladin Lay on Hands out of combat. Blank amount = as much as helps. */
	private void layOnHands(String argument)
	{
		Room room = current();
		if (room.npcPresent() && "wounded".equals(room.npcKind))
		{
			healWounded(room, argument);
			return;
		}
		if (!this.character.isPaladin())
		{
			Typewriter.Type("Only paladins can lay on hands.", Style.WARNING);
			return;
		}
		int missing = this.character.health.max - this.character.health.current;
		int amount = Math.min(this.character.layOnHandsRemaining(), missing);
		if (argument != null && !argument.isBlank())
		{
			try
			{
				amount = Integer.parseInt(argument.trim());
			} catch (NumberFormatException e)
			{
				Typewriter.Type("Heal how much? lay on hands <amount>", Style.WARNING);
				return;
			}
		}
		int healed = this.character.layOnHands(amount);
		if (healed <= 0)
		{
			Typewriter.Type(this.character.layOnHandsRemaining() <= 0
					? "Your lay on hands pool is empty. Rest in town to restore it."
					: "You're already at full health.", Style.WARNING);
			return;
		}
		Typewriter.Type("You lay a " + (this.character.isFallenPaladin() ? "cold, dark" : "glowing")
				+ " hand on your wounds and recover " + healed + " HP. (Pool left: "
				+ this.character.layOnHandsRemaining() + ")", Style.HEALING);
	}

	private void printHelp()
	{
		Typewriter.Type("\nCommands:", Style.TITLE);
		Typewriter.Type("  look / look around     describe the room again (expanded once looked)");
		Typewriter.Type("  examine <thing>        look closely (x <thing>, look at <thing>)");
		Typewriter.Type("  search                 hunt for hidden loot or secrets");
		Typewriter.Type("  walk north (or n)      move; go/move and bare directions work too");
		Typewriter.Type("  back / go back         return the way you came (leave works too,");
		Typewriter.Type("                         except in the boss chamber, where it banks loot)");
		Typewriter.Type("  take <item>            pick up visible loot (take all works)");
		Typewriter.Type("  use <item>             drink a potion, etc.");
		Typewriter.Type("  use <item> on <thing>  interact with a room feature");
		Typewriter.Type("  open chest             ...carefully. Some chests bite.");
		Typewriter.Type("  talk                   converse with whoever is here (ask <name> about home/seen/warning)");
		Typewriter.Type("  heal / give potion     help a wounded adventurer");
		Typewriter.Type("  fight                  start combat with the room's enemy");
		Typewriter.Type("  inventory / character  your pack, purse, and stats");
		Typewriter.Type("  equip <item>           wield/wear something from your pack");
		Typewriter.Type("  unequip <item>         put it back in your pack");
		Typewriter.Type("  lay on hands [amount]  paladin healing pool (restores at inn rest)");
		Typewriter.Type("  cast <spell>           cast a known spell (heals work on wounded NPCs)");
		Typewriter.Type("  descend / leave        after the boss: go deeper, or bank your loot");
		Typewriter.Type("  quests / journal       bounty-board quest log (accept at the town gate)");
		Typewriter.Type("  buy <item>             at the entrance room, buy back from Skye");
		Typewriter.Type("  save / quit            save the run and stop; resume later");
		Typewriter.Type("  map                    discovered rooms only ('map off' hides the map)");
		Typewriter.Type("  settings               text speed, dynamic text, units, color, map");
		Typewriter.Type("                         (known rooms describe faster; 'dynamic off' stops that)");
		Typewriter.Type("\nDeath is permanent. Leaving is only possible after the boss.");
	}

	// ------------------------------------------------------------------
	// Movement and combat
	// ------------------------------------------------------------------

	private Result walk(String argument)
	{
		Direction direction = Direction.parse(argument.replace("the ", "").trim());
		if (direction == null)
		{
			Typewriter.Type("Walk which way? (" + exitLabels(current()) + ")", Style.WARNING);
			return null;
		}
		Room next = this.dungeon.neighbor(current(), direction);
		if (next == null)
		{
			Typewriter.Type("There's no exit to the " + direction.label + ".", Style.WARNING);
			return null;
		}
		this.previousRoomId = this.currentRoomId;
		this.currentRoomId = next.id;
		this.enteredFrom = direction.opposite();
		boolean firstVisit = !next.visited;
		next.visited = true;
		if (firstVisit && this.town != null)
		{
			printQuestMessages(Quests.event(this.town, this.character,
					Quests.Kind.EXPLORE, "", 1));
		}
		autosave();
		return null;
	}

	/**
	 * "back" / "go back" / "return" (and "leave" outside the boss
	 * chamber): move through the entered-from exit. Repeating it
	 * toggles between the two rooms, since each move re-aims the
	 * way back. Counts as a normal move.
	 */
	private Result goBack(Room room)
	{
		if (this.enteredFrom == null || !room.exits.contains(this.enteredFrom)
				|| this.dungeon.neighbor(room, this.enteredFrom) == null)
		{
			Typewriter.Type("There's no way back from here -- this is where "
					+ "you came in. Exits: " + exitLabels(room) + ".", Style.WARNING);
			return null;
		}
		return walk(this.enteredFrom.label);
	}

	private String exitLabels(Room room)
	{
		List<String> exits = new ArrayList<>();
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				exits.add(direction.label);
			}
		}
		return String.join(", ", exits);
	}

	private Result fight(Room room)
	{
		if (room.hasLiveEnemy() && !room.mimic)
		{
			return combat(room);
		}
		if (skyeHere(room))
		{
			this.town.adjustOpinion(TownNpc.SKYE, -30);
			Typewriter.Type("You draw on Skye the Recovery Broker at their own blanket. "
					+ "The town will remember this, " + this.character.name + ".",
					Style.ENEMY);
			return skyeCombat(room);
		}
		if (room.npcPresent())
		{
			// Unlisted attack, same hidden rule as town NPCs.
			room.npcAttacked = true;
			room.npcHarmed = true;
			room.npcOpinion = Math.max(-100, room.npcOpinion - 30);
			Typewriter.Type("You draw on " + room.npcName + ". They remember faces, "
					+ this.character.name + " -- and the hand behind them.", Style.ENEMY);
			return npcCombat(room);
		}
		Typewriter.Type("There's nothing here to fight.");
		return null;
	}

	private Result combat(Room room)
	{
		Enemy enemy = reconstructEnemy(room);
		Combat.Outcome outcome = new Combat(io, this.character).Encounter(enemy);
		room.enemyHp = Math.max(0, enemy.hp);
		switch (outcome)
		{
		case VICTORY:
			room.enemyHp = 0;
			if (this.town != null)
			{
				printQuestMessages(Quests.event(this.town, this.character,
						Quests.Kind.SLAY, enemy.baseName, 1));
				if (room.boss)
				{
					printQuestMessages(Quests.event(this.town, this.character,
							Quests.Kind.BOSS, "", 1));
				}
			}
			if (room.boss)
			{
				if (!this.bossDefeated)
				{
					this.character.bossesBeaten++;
				}
				this.bossDefeated = true;
				autosave();
				if (!pauseAndClear())
				{
					autosave();
					return Result.QUIT_SAVED;
				}
				return bossChoice(room);
			}
			autosave();
			return null;
		case DEFEAT:
			this.character.deathCause = (room.boss ? "the boss, " : "") + enemy.name
					+ ", on floor " + this.dungeon.floor;
			return Result.DIED;
		case FLED:
			autosave();
			if (this.previousRoomId != this.currentRoomId)
			{
				Room from = current();
				int fledFrom = this.currentRoomId;
				this.currentRoomId = this.previousRoomId;
				this.previousRoomId = fledFrom;
				// The way back is the direction we just fled through.
				for (Direction direction : Direction.values())
				{
					if (current().x + direction.dx == from.x && current().y + direction.dy == from.y)
					{
						this.enteredFrom = direction;
					}
				}
				current().visited = true;
				autosave();
				Typewriter.Type("You flee back the way you came. The "
						+ room.enemyName.toLowerCase(Locale.ROOT) + " remains behind you.",
						Style.WARNING);
			} else
			{
				Typewriter.Type("There's nowhere to flee to!", Style.WARNING);
			}
			return null;
		default:
			autosave();
			return Result.QUIT_SAVED;
		}
	}

	/** Rebuild the live Enemy from the room's stored state. */
	static Enemy reconstructEnemy(Room room)
	{
		Enemy base = Enemies.KOBOLD;
		for (Enemy candidate : Enemies.ENEMIES)
		{
			if (candidate.name.equalsIgnoreCase(room.enemyBaseName))
			{
				base = candidate;
			}
		}
		Enemy enemy = base.copy();
		enemy.name = room.enemyName;
		enemy.baseName = room.enemyBaseName;
		enemy.hp = room.enemyHp;
		enemy.ac = room.enemyAc;
		enemy.xp = room.enemyXp;
		enemy.attackBonus = room.enemyAttackBonus;
		enemy.actions = new ArrayList<>();
		for (String entry : room.enemyActions)
		{
			String[] parts = entry.split("\\|", 2);
			for (EAction action : base.actions)
			{
				if (action.name.equals(parts[0]))
				{
					EAction copy = action.copy();
					copy.hit = parts.length > 1 ? parts[1] : action.hit;
					enemy.actions.add(copy);
				}
			}
		}
		if (enemy.actions.isEmpty())
		{
			// Old run saves could store several actions; an enemy
			// carries one weapon, so keep the first.
			enemy.actions = new ArrayList<>(List.of(base.actions.get(0).copy()));
		}
		if (enemy.actions.size() > 1)
		{
			enemy.actions = new ArrayList<>(List.of(enemy.actions.get(0)));
		}
		enemy.inventory = new com.rohzek.rpg.game.character.Inventory();
		for (String itemName : room.enemyLootItems)
		{
			Item item = Items.byName(itemName);
			if (item != null)
			{
				enemy.inventory.items.add(item.copy());
			}
		}
		enemy.inventory.setCoins(room.enemyLootCoins.copy());
		return enemy;
	}

	private Result bossChoice(Room room)
	{
		while (true)
		{
			Typewriter.Type("\nThe boss is dead. The way deeper yawns open, and the way out is yours.");
			if (io.printsActionOptions())
		{
			Typewriter.Type("[descend / leave / stay and explore]", Style.COMMAND);
		}
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return Result.QUIT_SAVED;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.startsWith("descend") || choice.equals("down") || choice.equals("deeper"))
			{
				return descend(room);
			}
			if (choice.startsWith("leave") || choice.equals("out") || choice.equals("exit"))
			{
				return leave(room);
			}
			if (choice.startsWith("stay") || choice.startsWith("explore") || choice.equals("look"))
			{
				return null;
			}
			Typewriter.Type("Descend, leave, or stay and explore?");
		}
	}

	private Result descend(Room room)
	{
		if (!this.bossDefeated || room.kind != Room.Kind.BOSS)
		{
			Typewriter.Type("The way deeper is sealed until the boss of this floor is dead.");
			return null;
		}
		payBankInterest("floor " + this.dungeon.floor + " cleared");
		int nextFloor = this.dungeon.floor + 1;
		this.character.shortRest(); // Warlock pact slots return.
		int heal = Math.max(1, this.character.health.max / 4);
		int before = this.character.health.current;
		this.character.health.Restore(heal);
		Typewriter.Type("\nYou rest a moment on the stairs, recovering "
				+ (this.character.health.current - before) + " HP, then descend to floor "
				+ nextFloor + ".");
		long nextSeed = this.dungeon.seed * 31L + nextFloor * 1000003L;
		this.dungeon = Dungeon.generate(nextSeed, nextFloor);
		NpcRegistry.adoptDungeon(this.dungeon, this.character.name, Rng.random());
		this.currentRoomId = this.dungeon.startId;
		this.previousRoomId = this.dungeon.startId;
		this.enteredFrom = null;
		this.bossDefeated = false;
		this.character.deepestFloor = Math.max(this.character.deepestFloor, nextFloor);
		current().visited = true;
		if (this.town != null)
		{
			Quests.placeQuestItems(this.town, this.dungeon, this.character);
			printQuestMessages(Quests.event(this.town, this.character,
					Quests.Kind.EXPLORE, "", 1));
			printQuestMessages(Quests.refreshProgress(this.town, this.character));
		}
		autosave();
		return null;
	}

	private Result leave(Room room)
	{
		if (!this.bossDefeated)
		{
			Typewriter.Type("The entrance sealed behind you. The only way out is through the boss.");
			return null;
		}
		if (room.kind != Room.Kind.BOSS)
		{
			Typewriter.Type("The way out is through the boss chamber.");
			return null;
		}
		payBankInterest("floor " + this.dungeon.floor + " cleared");
		return Result.LEFT;
	}

	/**
	 * One floor-clear's bank interest (2%, capped; see Town).
	 * Shown as a transaction now; Elior announces the total on
	 * return to town. Descend/leave are the once-per-clear gate.
	 */
	private void payBankInterest(String reason)
	{
		if (this.town == null)
		{
			return;
		}
		int paid = this.town.payBankInterest();
		if (paid > 0)
		{
			Typewriter.Type("(Bank interest: +" + Money.describeCopper(paid)
					+ " on your stored balance, " + reason + ". Balance: "
					+ this.town.bankBalance.describe() + ".)", Style.CURRENCY);
			this.town.save();
		}
	}

	// ------------------------------------------------------------------
	// Searching, taking, using
	// ------------------------------------------------------------------

	private Result search(Room room)
	{
		if (room.feature != null && room.feature.equals("chest") && room.mimic && !room.featureResolved)
		{
			if (Rng.nextInt(100) < 50)
			{
				Typewriter.Type("You peer at the chest... and notice teeth along the lid's edge. "
						+ "That is not a chest.");
			} else
			{
				Typewriter.Type("The chest looks ordinary. Probably.");
			}
			room.searched = true;
			autosave();
			return null;
		}
		boolean hasHidden = !room.hiddenItems.isEmpty() || !room.hiddenCoins.isEmpty();
		int chance = 65 + this.character.stats.core.GetWisdomMod() * 5 - (room.searched ? 20 : 0);
		chance = Math.max(20, Math.min(90, chance));
		room.searched = true;
		if (hasHidden && Rng.nextInt(100) < chance)
		{
			revealHidden(room, "Searching carefully, you find:");
		} else if (hasHidden)
		{
			Typewriter.Type("You search the room but find nothing. (Something might still be here...)");
		} else if (Rng.nextInt(100) < 15)
		{
			com.rohzek.rpg.game.character.Coins foundCoins = new com.rohzek.rpg.game.character.Coins(
					10 + Rng.nextInt(40), Rng.nextInt(5 * this.dungeon.floor), 0, 0, 0);
			room.lootCoins.addAll(foundCoins);
			Typewriter.Type("Tucked in a crack, you find " + foundCoins.describe() + " in old coins.");
		} else
		{
			Typewriter.Type("You search the room and find nothing of value.");
		}
		autosave();
		return null;
	}

	private void revealHidden(Room room, String intro)
	{
		List<String> found = new ArrayList<>(room.hiddenItems);
		room.lootItems.addAll(room.hiddenItems);
		room.hiddenItems.clear();
		if (!room.hiddenCoins.isEmpty())
		{
			found.add(room.hiddenCoins.describe() + " in coins");
			room.lootCoins.addAll(room.hiddenCoins);
			room.hiddenCoins.clear();
		}
		Typewriter.Type(intro + " " + String.join(", ", found) + ".");
	}

	private void take(Room room, String argument)
	{
		String wanted = argument.replaceFirst("^the ", "").trim();
		if (room.lootItems.isEmpty() && room.lootCoins.isEmpty())
		{
			Typewriter.Type("There's nothing here to take.");
			return;
		}
		if (wanted.isEmpty() || wanted.equals("all") || wanted.equals("everything"))
		{
			for (String itemName : room.lootItems)
			{
				Item item = Items.byName(itemName);
				if (item != null)
				{
					this.character.inventory.items.add(item.copy());
					Typewriter.Type("Taken: " + item.name, Style.ITEM);
				}
			}
			room.lootItems.clear();
			if (!room.lootCoins.isEmpty())
			{
				this.character.inventory.addCoins(room.lootCoins);
				Typewriter.Type("Taken: " + room.lootCoins.describe() + ".");
				room.lootCoins.clear();
			}
			if (this.town != null)
			{
				printQuestMessages(Quests.refreshProgress(this.town, this.character));
			}
			return;
		}
		if ((wanted.contains("coin") || wanted.contains("gold") || wanted.contains("money"))
				&& !room.lootCoins.isEmpty())
		{
			this.character.inventory.addCoins(room.lootCoins);
			Typewriter.Type("Taken: " + room.lootCoins.describe() + ".");
			room.lootCoins.clear();
			return;
		}
		List<Item> visible = new ArrayList<>();
		for (String itemName : room.lootItems)
		{
			Item item = Items.byName(itemName);
			if (item != null)
			{
				visible.add(item);
			}
		}
		Items.Match match = Items.matchIn(visible, wanted);
		Item found = match.item;
		if (found == null)
		{
			if (!match.ambiguous.isEmpty())
			{
				Typewriter.Type("Which one? " + joinNames(match.ambiguous)
						+ " -- be more specific.", Style.WARNING);
			} else
			{
				Typewriter.Type("You don't see \"" + argument + "\" here. Visible: "
						+ String.join(", ", room.lootItems) + ".", Style.WARNING);
			}
			return;
		}
		room.lootItems.remove(found.name);
		this.character.inventory.items.add(found.copy());
		Typewriter.Type("Taken: " + found.name, Style.ITEM);
		if (this.town != null)
		{
			printQuestMessages(Quests.refreshProgress(this.town, this.character));
		}
	}

	/**
	 * Feature interactions are data-driven in spirit: feature + item kind
	 * maps to weighted outcomes (treasure / nothing / noise / harm), so
	 * new interactions are content, and they port cleanly.
	 */
	private Result use(Room room, CommandParser.Command command)
	{
		String itemName = command.argument.replaceFirst("^the ", "").trim();
		String target = command.target == null ? null
				: command.target.replaceFirst("^the ", "").trim();

		// Using a feature directly: "use fountain", "open chest".
		if (target == null && room.feature != null
				&& (itemName.equals(room.feature) || itemName.isEmpty()))
		{
			return useFeature(room, null);
		}
		if (target != null && room.feature != null && target.contains(room.feature))
		{
			Item item = findCarried(itemName);
			if (item == null && !itemName.isEmpty())
			{
				Typewriter.Type("You aren't carrying \"" + command.argument + "\".");
				return null;
			}
			return useFeature(room, item);
		}
		if (target != null)
		{
			Typewriter.Type("There's no " + target + " here to use anything on.");
			return null;
		}

		// Plain "use <item>": potions, mostly.
		Item item = findCarried(itemName);
		if (item == null)
		{
			Typewriter.Type("You aren't carrying \"" + command.argument + "\".");
			return null;
		}
		if (item instanceof ItemPotion potion)
		{
			this.character.inventory.items.remove(potion);
			int hpBefore = this.character.health.current;
			int mpBefore = this.character.mana.current;
			potion.onUse(this.character);
			if (potion.type == ItemPotion.PotionType.HEALTH_POTION)
			{
				Typewriter.Type("You drink the " + potion.name + " and recover "
						+ (this.character.health.current - hpBefore) + " HP. ("
						+ this.character.health.current + "/" + this.character.health.max + ")");
			} else
			{
				Typewriter.Type("You drink the " + potion.name + " and recover "
						+ (this.character.mana.current - mpBefore) + " MP. ("
						+ this.character.mana.current + "/" + this.character.mana.max + ")");
			}
			autosave();
			return null;
		}
		Typewriter.Type("You can't think of a use for the " + item.name + " right now. "
				+ (room.feature != null ? "Try: use " + item.name.toLowerCase(Locale.ROOT)
						+ " on " + room.feature : ""));
		return null;
	}

	private Item findCarried(String name)
	{
		Items.Match match = matchCarried(name);
		if (match.item == null && !match.ambiguous.isEmpty())
		{
			Typewriter.Type("Which one? " + joinNames(match.ambiguous)
					+ " -- be more specific.", Style.WARNING);
		}
		return match.item;
	}

	private Items.Match matchCarried(String name)
	{
		if (name == null || name.isBlank())
		{
			return Items.matchIn(java.util.List.of(), name);
		}
		Items.Match inPack = Items.matchIn(this.character.inventory.items, name);
		if (inPack.found() || !inPack.ambiguous.isEmpty())
		{
			return inPack;
		}
		return Items.matchIn(this.character.inventory.equipped(), name);
	}

	private Result useFeature(Room room, Item item)
	{
		String feature = room.feature;
		if (feature == null)
		{
			Typewriter.Type("There's nothing special here to interact with.");
			return null;
		}
		if (room.featureResolved)
		{
			Typewriter.Type("You've already dealt with the " + feature + ".");
			return null;
		}
		boolean weapon = item instanceof Weapon;
		int roll = Rng.nextInt(100);

		switch (feature)
		{
		case "chest":
			room.featureResolved = true;
			if (room.mimic && room.hasLiveEnemy())
			{
				Typewriter.Type("The chest lunges at you, lid snapping like jaws. It's a mimic!");
				room.mimic = false;
				return combat(room);
			}
			Typewriter.Type("You open the chest.");
			if (!room.hiddenItems.isEmpty() || !room.hiddenCoins.isEmpty())
			{
				revealHidden(room, "Inside:");
			} else
			{
				Typewriter.Type("Empty, except for dust and disappointment.");
			}
			break;
		case "cracked wall":
			if (!weapon)
			{
				Typewriter.Type("The crack is too narrow for fingers. A weapon might widen it: "
						+ "use <weapon> on cracked wall.");
				return null;
			}
			if (roll < 45)
			{
				room.featureResolved = true;
				Typewriter.Type("Your " + item.name + " strikes the crack and a stone clatters loose, "
						+ "exposing a hollow behind the wall.");
				revealHidden(room, "Hidden in the hollow:");
			} else if (roll < 80)
			{
				Typewriter.Type("You chip at the crack. Stone dust, nothing more. This time.");
			} else
			{
				Typewriter.Type("The blow rings through the dungeon like a bell...");
				autosave();
				return wanderingEnemy(room);
			}
			break;
		case "rubble pile":
		case "bones":
		case "shelves":
			if (roll < 70)
			{
				room.featureResolved = true;
				Typewriter.Type("You dig through the " + feature + ".");
				if (!room.hiddenItems.isEmpty() || !room.hiddenCoins.isEmpty())
				{
					revealHidden(room, "Buried there:");
				} else
				{
					Typewriter.Type("Nothing but dust and old sorrow.");
				}
			} else
			{
				Typewriter.Type("You sift the " + feature + " and find nothing. Yet.");
			}
			break;
		case "statue":
			if (weapon && roll < 35)
			{
				room.featureResolved = true;
				Typewriter.Type("Your blow cracks the statue's base, and something glints inside.");
				revealHidden(room, "Inside the base:");
			} else if (roll < 55)
			{
				int damage = Rng.roll("1d4");
				this.character.health.Remove(damage);
				Typewriter.Type("A cold pressure fills the room. The god, or whatever it was, "
						+ "does not approve. You take " + damage + " damage. ("
						+ this.character.health.current + "/" + this.character.health.max + " HP)");
				if (this.character.health.current < 1)
				{
					this.character.deathCause = "foul fountain water, on floor "
							+ this.dungeon.floor;
					return Result.DIED;
				}
			} else
			{
				Typewriter.Type("The statue watches. Nothing happens.");
			}
			break;
		case "fountain":
			room.featureResolved = true;
			if (roll < 70)
			{
				int before = this.character.health.current;
				this.character.health.Restore(Rng.roll("1d6+2"));
				Typewriter.Type("You drink from the fountain. The water is cold and sweet; you recover "
						+ (this.character.health.current - before) + " HP.");
			} else
			{
				int damage = Rng.roll("1d4");
				this.character.health.Remove(damage);
				Typewriter.Type("The water is foul. You retch and take " + damage + " damage. ("
						+ this.character.health.current + "/" + this.character.health.max + " HP)");
				if (this.character.health.current < 1)
				{
					this.character.deathCause = "foul fountain water, on floor "
							+ this.dungeon.floor;
					return Result.DIED;
				}
			}
			break;
		case "altar":
			if (Money.totalCopper(this.character.inventory) >= 1000)
			{
				Money.payOffering(this.character.inventory, 1000);
				room.featureResolved = true;
				int before = this.character.health.current;
				this.character.health.Restore(Math.max(1, this.character.health.max / 4));
				Typewriter.Type("You leave 10 gp on the altar. Warmth spreads through you; you recover "
						+ (this.character.health.current - before) + " HP.");
			} else
			{
				Typewriter.Type("The altar expects an offering of 10 gp. Your purse is too light.");
			}
			break;
		default:
			Typewriter.Type("Nothing happens.");
			break;
		}
		autosave();
		return null;
	}

	/** Noise attracted something. It fights in this room, then it's gone. */
	private Result wanderingEnemy(Room room)
	{
		Enemy enemy = EnemyFactory.randomEnemy(this.dungeon.floor, new java.util.Random(Rng.random().nextLong()));
		Typewriter.Type("Something heard that. A " + enemy.name.toLowerCase(Locale.ROOT)
				+ " comes to investigate!");
		Room ambush = new Room(-1, room.x, room.y);
		ambush.enemyName = enemy.name;
		ambush.enemyBaseName = enemy.baseName;
		ambush.enemyHp = enemy.hp;
		ambush.enemyMaxHp = enemy.hp;
		ambush.enemyAc = enemy.ac;
		ambush.enemyXp = enemy.xp;
		ambush.enemyAttackBonus = enemy.attackBonus;
		for (EAction action : enemy.actions)
		{
			ambush.enemyActions.add(action.name + "|" + action.hit);
		}
		Combat.Outcome outcome = new Combat(io, this.character).Encounter(enemy);
		if (outcome == Combat.Outcome.DEFEAT)
		{
			this.character.deathCause = enemy.name + " (a chest mimic ambush), on floor "
					+ this.dungeon.floor;
			return Result.DIED;
		}
		if (outcome == Combat.Outcome.INPUT_ENDED)
		{
			autosave();
			return Result.QUIT_SAVED;
		}
		if (outcome == Combat.Outcome.FLED)
		{
			Typewriter.Type("You slip away into the dark.");
		}
		autosave();
		return null;
	}

	// ------------------------------------------------------------------
	// NPCs
	// ------------------------------------------------------------------

	/** Exploration casting: heals (self or wounded NPC), mage armor, light, recovery. */
	private void castExploration(Room room, String argument)
	{
		if (!this.character.isCaster() || this.character.knownSpells.isEmpty())
		{
			Typewriter.Type("You know no spells. Ali in town sells learning.", Style.WARNING);
			return;
		}
		if (argument == null || argument.isBlank())
		{
			Typewriter.Type("Known spells: " + String.join(", ", this.character.knownSpells)
					+ ". Cast which?", Style.COMMAND);
			return;
		}
		com.rohzek.rpg.game.magic.Spells.Spell spell = null;
		for (String known : this.character.knownSpells)
		{
			if (known.equalsIgnoreCase(argument.trim()))
			{
				spell = com.rohzek.rpg.game.magic.Spells.byName(known);
			}
		}
		if (spell == null)
		{
			Typewriter.Type("You don't know that spell.", Style.WARNING);
			return;
		}
		if (spell.level() > 0 && this.character.slotsRemaining(spell.level()) <= 0)
		{
			Typewriter.Type("No level " + spell.level() + " slots left. Rest at the inn.",
					Style.WARNING);
			return;
		}
		switch (spell.kind())
		{
		case HEAL ->
		{
			this.character.spendSlot(spell.level());
			int heal = Math.max(1, Rng.roll(spell.dice()) + this.character.castingMod());
			if (room.npcPresent() && "wounded".equals(room.npcKind))
			{
				int applied = Math.min(heal, room.npcMaxHp - room.npcHp);
				Typewriter.Type("You cast " + spell.name() + " on " + room.npcPersonalName
						+ ". +" + applied + " HP.", Style.HEALING);
				afterWoundedHealed(room, applied);
			} else
			{
				this.character.health.Restore(heal);
				Typewriter.Type("You cast " + spell.name() + " and recover " + heal + " HP.",
						Style.HEALING);
			}
		}
		case MAGE_ARMOR ->
		{
			this.character.spendSlot(spell.level());
			this.character.mageArmor = true;
			Typewriter.Type("Mage Armor settles over you. AC "
					+ this.character.recalculateAC() + ".", Style.XP);
		}
		case UTILITY ->
			Typewriter.Type("Light blooms, and the room's corners confess their contents. "
					+ bossHint(room, this.dungeon.bossRoom()), Style.XP);
		default ->
			Typewriter.Type(spell.name() + " is for combat. Save the slot.", Style.WARNING);
		}
	}

	/**
	 * A real conversation with whoever is here: generated traits and
	 * a home town, returning memory (helped/healed, robbed,
	 * attacked) in the greeting and the memory topic, numbered or
	 * typed topics (why / seen / home / warning / themselves /
	 * memory / sheet / goodbye), and deeper/kind/neutral/rude
	 * follow-ups with the same capped anti-farm opinion rules as
	 * town (see Dialogue). First-talk benefits (prisoner potion,
	 * pilgrim water, ghost XP, rival coins, wounded options) fire
	 * exactly once, on opening, as before; hostile NPCs still
	 * refuse. Dead or resolved NPCs never talk.
	 */
	private void talk(Room room, String argument)
	{
		if (skyeHere(room) && !room.npcPresent())
		{
			talkToSkye(room);
			return;
		}
		if (!room.npcPresent())
		{
			if (room.npcDead && room.npcPersonalName != null)
			{
				Typewriter.Type(room.npcPersonalName
						+ " is gone. The dead do not converse.", Style.WARNING);
			} else
			{
				Typewriter.Type("There's no one here to talk to.");
			}
			return;
		}
		String name = room.npcPersonalName;
		boolean hostile = room.npcOpinion <= -30;
		boolean cold = room.npcOpinion < -10;
		boolean firstTalk = !room.npcTalked;
		room.npcDialogueVisits++;
		int visits = room.npcDialogueVisitsBy
				.getOrDefault(this.character.name, 0) + 1;
		room.npcDialogueVisitsBy.put(this.character.name, visits);
		if (room.npcPersonality.isEmpty())
		{
			room.npcPersonality = Dialogue.traitsFor(npcDialogueKey(room));
		}
		if (hostile)
		{
			Typewriter.Type(name + " wants nothing to do with you. \"Walk away, "
					+ this.character.name + ".\"", Style.NPC);
			room.npcTalked = true;
			NpcRegistry.updateFromRoom(room, this.character.name);
			return;
		}
		sayDungeonNpc(room, DungeonDialogue.greeting(dungeonContext(room, visits)));
		if (firstTalk && !cold)
		{
			switch (room.npcKind)
			{
			case "wounded" -> Typewriter.Type(
					"Options: heal (paladin Lay on Hands), give potion, "
							+ "or walk away and return later.", Style.COMMAND);
			case "prisoner" -> {
				this.character.inventory.items
						.add(Items.LESSER_POTION_OF_HEALING.copy());
				Typewriter.Type("Received: Lesser Potion of Healing.");
				markHelped(room);
			}
			case "pilgrim" -> {
				int before = this.character.health.current;
				this.character.health.Restore(Rng.roll("1d6+2"));
				Typewriter.Type("They share blessed water; you recover "
						+ (this.character.health.current - before) + " HP.");
				markHelped(room);
			}
			case "ghost" -> {
				this.character.GainEXP(10 * this.dungeon.floor);
				Typewriter.Type("Their story teaches you something. (+"
						+ (10 * this.dungeon.floor) + " XP)");
				markHelped(room);
			}
			case "rival" -> {
				if (!room.npcCoins.isEmpty())
				{
					com.rohzek.rpg.game.character.Coins gift = room.npcCoins.copy();
					room.npcCoins.clear();
					this.character.inventory.addCoins(gift);
					Typewriter.Type("Received: " + gift.describe() + ".");
					markHelped(room);
				}
			}
			default -> { }
			}
		} else if (firstTalk && cold)
		{
			Typewriter.Type(name + " helps no further. Opinion matters, even down here.",
					Style.WARNING);
		}
		room.npcTalked = true;
		NpcRegistry.updateFromRoom(room, this.character.name);
		autosave();

		Dialogue.Ask ask = Dialogue.parseAsk(argument == null ? "" : argument,
				List.of(name, room.npcKind));
		Dialogue.Topic pending = ask == null ? null
				: mapDungeonTopic(ask.topic());
		if (pending == null && ask != null && ask.rawTopic() != null
				&& !ask.rawTopic().isEmpty())
		{
			Typewriter.Type(name + " shakes their head. \"Ask why I'm here, "
					+ "what I've seen, about home, for a warning, or what I "
					+ "remember, " + this.character.name + ".\"", Style.WARNING);
		}
		while (true)
		{
			if (!room.npcPresent())
			{
				return;
			}
			if (pending != null)
			{
				Dialogue.Topic topic = pending;
				pending = null;
				if (topic == Dialogue.Topic.GOODBYE)
				{
					sayDungeonNpc(room, DungeonDialogue.goodbyeLine(
							dungeonContext(room, visits)));
					return;
				}
				if (topic == Dialogue.Topic.SHEET)
				{
					Typewriter.Type("\n" + room.npcSheet().sheet(room.npcHp,
							room.npcOpinion), Style.NPC);
					continue;
				}
				String outcome = discussDungeonTopic(room, topic, visits);
				if (outcome == null)
				{
					continue;
				}
				if (outcome.startsWith("topic:"))
				{
					pending = Dialogue.Topic.valueOf(outcome.substring(6));
					continue;
				}
				if (outcome.equals("goodbye"))
				{
					sayDungeonNpc(room, DungeonDialogue.goodbyeLine(
							dungeonContext(room, visits)));
				}
				return;
			}
			printDungeonTopicMenu(room);
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.isEmpty())
			{
				continue;
			}
			if (Dialogue.isGoodbye(text))
			{
				sayDungeonNpc(room, DungeonDialogue.goodbyeLine(
						dungeonContext(room, visits)));
				return;
			}
			if ("wounded".equals(room.npcKind)
					&& (text.equals("heal") || text.startsWith("heal ")))
			{
				healWounded(room, text.substring(4).trim());
				autosave();
				return;
			}
			if ("wounded".equals(room.npcKind) && text.startsWith("give"))
			{
				givePotion(room, text.substring(4).trim());
				autosave();
				return;
			}
			Dialogue.Topic topic = Dialogue.parseTopicChoice(text,
					DungeonDialogue.MENU, List.of(name, room.npcKind));
			if (topic == null)
			{
				Typewriter.Type("Pick a number, or ask about: why, seen, "
						+ "home, warning, yourself, memory. 'goodbye' to "
						+ "leave.", Style.WARNING);
				continue;
			}
			pending = topic;
		}
	}

	/** One dungeon topic plus follow-ups; outcome codes as in town. */
	private String discussDungeonTopic(Room room, Dialogue.Topic topic,
			int visits)
	{
		Dialogue.noteTopic(room.npcDialogueTopicsDone, this.character.name,
				topic);
		sayDungeonNpc(room, DungeonDialogue.topicLine(topic,
				dungeonContext(room, visits)));
		NpcRegistry.updateFromRoom(room, this.character.name);
		autosave();
		while (true)
		{
			printDungeonFollowUpMenu(room);
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return "";
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.isEmpty())
			{
				continue;
			}
			if (Dialogue.isGoodbye(text) || text.equals("6"))
			{
				return "goodbye";
			}
			if (text.equals("5") || text.equals("topics")
					|| text.equals("back to topics") || text.equals("menu"))
			{
				return null;
			}
			if ("wounded".equals(room.npcKind)
					&& (text.equals("heal") || text.startsWith("heal ")))
			{
				healWounded(room, text.substring(4).trim());
				autosave();
				return "";
			}
			if ("wounded".equals(room.npcKind) && text.startsWith("give"))
			{
				givePotion(room, text.substring(4).trim());
				autosave();
				return "";
			}
			Dialogue.Tone tone = Dialogue.parseTone(text);
			if (tone == Dialogue.Tone.DEEPER)
			{
				sayDungeonNpc(room, DungeonDialogue.deeperLine(topic,
						dungeonContext(room, visits)));
				continue;
			}
			if (tone != null)
			{
				boolean repeat = (tone == Dialogue.Tone.KIND
						|| tone == Dialogue.Tone.RUDE)
						&& Dialogue.toneAlreadyUsed(
								room.npcDialogueOpinionSeen,
								this.character.name, topic, tone);
				sayDungeonNpc(room, DungeonDialogue.toneLine(tone,
						dungeonContext(room, visits)));
				int delta = Dialogue.applyToneOpinion(
						room.npcDialogueOpinionSeen, this.character.name,
						topic, tone, room.npcOpinion);
				if (delta != 0)
				{
					room.npcOpinion = Math.max(-100,
							Math.min(100, room.npcOpinion + delta));
					Typewriter.Type("(" + room.npcPersonalName
							+ "'s opinion of " + this.character.name + ": "
							+ com.rohzek.rpg.game.town.Town
									.opinionLabel(room.npcOpinion) + ".)",
							Style.ITEM);
				} else if (repeat)
				{
					Typewriter.Type("(" + room.npcPersonalName
							+ " has heard that from " + this.character.name
							+ " before; opinion unchanged.)", Style.ITEM);
				}
				NpcRegistry.updateFromRoom(room, this.character.name);
				autosave();
				return null;
			}
			Dialogue.Topic next = Dialogue.parseTopicChoice(text,
					DungeonDialogue.MENU,
					List.of(room.npcPersonalName, room.npcKind));
			if (next != null && next != Dialogue.Topic.GOODBYE)
			{
				return "topic:" + next.name();
			}
			Typewriter.Type("1 ask deeper, 2 kind, 3 neutral, 4 rude, "
					+ "5 back to topics, 6 goodbye -- or type a topic.",
					Style.WARNING);
		}
	}

	private String npcDialogueKey(Room room)
	{
		return room.npcId != null ? room.npcId
				: room.npcPersonalName + "|" + room.npcKind;
	}

	private DungeonDialogue.Context dungeonContext(Room room, int visits)
	{
		String alignment = this.character.character_class == null
				|| this.character.character_class.getAlignment() == null ? ""
						: this.character.character_class.getAlignment().name;
		return new DungeonDialogue.Context(this.character.name, room.npcKind,
				room.npcPersonalName, room.npcRace, room.npcClass,
				room.npcAlignment, room.npcLevel, room.npcWeapon,
				this.dungeon.floor, bossHint(room, this.dungeon.bossRoom()),
				room.npcPersonality, Dialogue.homeFor(npcDialogueKey(room)),
				room.npcOpinion, room.npcReturning, room.npcHelped,
				room.npcHealedFlag, room.npcRobbed, room.npcAttacked,
				room.npcHarmed, room.npcTimesMet, visits,
				this.character.race == null ? "" : this.character.race.name,
				this.character.className(), alignment,
				this.character.isFallenPaladin(),
				this.character.health.current, this.character.health.max,
				this.character.level);
	}

	/** Town topic words heard down here map to dungeon topics. */
	private static Dialogue.Topic mapDungeonTopic(Dialogue.Topic topic)
	{
		if (topic == null)
		{
			return null;
		}
		return switch (topic)
		{
		case SERVICE -> Dialogue.Topic.WARNING;
		case GOSSIP, EVENTS, OTHERS -> Dialogue.Topic.MEMORY;
		case DUNGEON -> Dialogue.Topic.SEEN;
		default -> topic;
		};
	}

	private void sayDungeonNpc(Room room, String line)
	{
		Typewriter.Type("\n" + room.npcPersonalName + ": \"" + line + "\"",
				Style.NPC);
	}

	private void printDungeonTopicMenu(Room room)
	{
		StringBuilder menu = new StringBuilder("\nTalking with ")
				.append(room.npcPersonalName).append(" (")
				.append(room.npcKind).append("):");
		List<GameIO.ContextChoice> choices = new ArrayList<>();
		for (int i = 0; i < DungeonDialogue.MENU.size(); i++)
		{
			Dialogue.Topic topic = DungeonDialogue.MENU.get(i);
			menu.append("\n  ").append(i + 1).append(". ")
					.append(DungeonDialogue.topicLabel(topic,
							room.npcPersonalName));
			choices.add(new GameIO.ContextChoice("topic",
					DungeonDialogue.topicLabel(topic, room.npcPersonalName),
					DungeonDialogue.topicCommand(topic), null));
		}
		if ("wounded".equals(room.npcKind))
		{
			menu.append("\n  heal / give potion -- help them, then step back");
			choices.add(new GameIO.ContextChoice("service", "Heal them",
					"heal", null));
			choices.add(new GameIO.ContextChoice("service",
					"Give a potion", "give potion", null));
		}
		io.setContextChoices(choices);
		Typewriter.TypeInstant(menu.toString(), Style.COMMAND);
		if (io.printsActionOptions())
		{
			Typewriter.TypeInstant("[number or keyword / ask about <topic>"
					+ " / goodbye]", Style.COMMAND);
		}
	}

	private void printDungeonFollowUpMenu(Room room)
	{
		List<GameIO.ContextChoice> choices = new ArrayList<>();
		choices.add(new GameIO.ContextChoice("response", "Ask deeper",
				"ask deeper", null));
		choices.add(new GameIO.ContextChoice("response",
				"Say something kind", "kind", null));
		choices.add(new GameIO.ContextChoice("response",
				"Keep it neutral", "neutral", null));
		choices.add(new GameIO.ContextChoice("response",
				"Say something rude", "rude", null));
		choices.add(new GameIO.ContextChoice("response",
				"Back to topics", "topics", null));
		choices.add(new GameIO.ContextChoice("response", "Say goodbye",
				"goodbye", null));
		io.setContextChoices(choices);
		Typewriter.TypeInstant("\n  1. Ask deeper\n  2. Say something kind"
				+ "\n  3. Keep it neutral\n  4. Say something rude"
				+ "\n  5. Back to topics\n  6. Say goodbye",
				Style.COMMAND);
		if (io.printsActionOptions())
		{
			Typewriter.TypeInstant("[1-6 / deeper / kind / neutral / rude"
					+ " / goodbye]", Style.COMMAND);
		}
	}

	private void markHelped(Room room)
	{
		room.npcHelped = true;
		room.npcOpinion = Math.min(100, room.npcOpinion + 5);
	}

	/** Heal the wounded NPC with Lay on Hands (paladins only). */
	private void healWounded(Room room, String argument)
	{
		if (!room.npcPresent() || !"wounded".equals(room.npcKind))
		{
			Typewriter.Type("No wounded adventurer here to heal.", Style.WARNING);
			return;
		}
		if (!this.character.isPaladin())
		{
			Typewriter.Type("Only paladins can lay on hands. You could give a potion instead.",
					Style.WARNING);
			return;
		}
		int missing = room.npcMaxHp - room.npcHp;
		int amount = Math.min(this.character.layOnHandsRemaining(), missing);
		if (argument != null && !argument.isBlank())
		{
			try
			{
				amount = Integer.parseInt(argument.trim());
			} catch (NumberFormatException e)
			{
				Typewriter.Type("Heal how much? heal <amount>", Style.WARNING);
				return;
			}
		}
		// Spend from the pool without healing the player: layOnHands()
		// heals self, so spend via a temporary full-health trick is
		// wrong -- use the pool directly through healAmount below.
		int healed = spendLayOnHandsForOther(amount, missing);
		if (healed <= 0)
		{
			Typewriter.Type(this.character.layOnHandsRemaining() <= 0
					? "Your lay on hands pool is empty. Rest in town to restore it."
					: "They don't need healing.", Style.WARNING);
			return;
		}
		boolean fallen = this.character.isFallenPaladin();
		Typewriter.Type("You lay a " + (fallen ? "cold, dark" : "glowing") + " hand on "
				+ room.npcPersonalName + "'s wound. +" + healed + " HP. (Pool left: "
				+ this.character.layOnHandsRemaining() + ")", Style.HEALING);
		if ("Paladin".equals(room.npcClass))
		{
			Typewriter.Type(room.npcPersonalName + " stares at "
					+ (fallen ? "the dark light. \"...An oathbreaker with mercy. Huh.\""
							: "the light. \"An oath kept. Thank you.\""), Style.NPC);
		}
		afterWoundedHealed(room, healed);
	}

	/** Spend Lay on Hands pool on someone else; returns HP restored. */
	private int spendLayOnHandsForOther(int amount, int missing)
	{
		int healed = Math.max(0, Math.min(amount,
				Math.min(this.character.layOnHandsRemaining(), missing)));
		if (healed > 0)
		{
			this.character.spendLayOnHands(healed);
		}
		return healed;
	}

	/** Give the wounded NPC your weakest healing potion. */
	private void givePotion(Room room, String argument)
	{
		if (!room.npcPresent() || !"wounded".equals(room.npcKind))
		{
			Typewriter.Type("No wounded adventurer here to give a potion to.", Style.WARNING);
			return;
		}
		ItemPotion weakest = null;
		for (Item item : this.character.inventory.items)
		{
			if (item instanceof ItemPotion potion
					&& potion.type == ItemPotion.PotionType.HEALTH_POTION)
			{
				if (weakest == null || potion.level.ordinal() < weakest.level.ordinal())
				{
					weakest = potion;
				}
			}
		}
		if (weakest == null)
		{
			Typewriter.Type("You have no healing potion to give.", Style.WARNING);
			return;
		}
		this.character.inventory.items.remove(weakest);
		int healed = Math.min(room.npcMaxHp - room.npcHp, Rng.roll(weakest.level.getValue()));
		Typewriter.Type("You give " + room.npcPersonalName + " your " + weakest.name + ". +"
				+ healed + " HP.", Style.HEALING);
		afterWoundedHealed(room, healed);
	}

	/** Shared wounded resolution: partial stabilizes, full heals + reward + departs. */
	private void afterWoundedHealed(Room room, int healed)
	{
		room.npcHp += healed;
		room.npcHealedFlag = true;
		room.npcHelped = true;
		room.npcOpinion = Math.min(100, room.npcOpinion + (room.npcHp >= room.npcMaxHp ? 25 : 10));
		String hint = bossHint(room, this.dungeon.bossRoom());
		if (room.npcHp >= room.npcMaxHp)
		{
			room.npcResolved = true;
			Typewriter.Type(room.npcPersonalName + " stands, steadier. \"I owe you, "
					+ this.character.name + ". " + hint + "\"", Style.NPC);
			if (!room.npcRewardCoins.isEmpty())
			{
				this.character.inventory.addCoins(room.npcRewardCoins);
				Typewriter.Type("Received: " + room.npcRewardCoins.describe() + " in coins.",
						Style.CURRENCY);
				room.npcRewardCoins.clear();
			}
			if (room.npcRewardItem != null)
			{
				this.character.inventory.items.add(Items.byName(room.npcRewardItem).copy());
				Typewriter.Type("Received: " + room.npcRewardItem + ".", Style.ITEM);
				room.npcRewardItem = null;
			}
			if (this.town != null)
			{
				printQuestMessages(Quests.event(this.town, this.character,
						Quests.Kind.HEAL, "", 1));
			}
			int xp = 25 * this.dungeon.floor;
			this.character.GainEXP(xp);
			Typewriter.Type("Kindness teaches something too. (+" + xp + " XP) "
					+ room.npcPersonalName + " limps off toward the entrance -- "
					+ "you may meet again.", Style.XP);
		} else
		{
			Typewriter.Type(room.npcPersonalName + " breathes easier (" + room.npcHp + "/"
					+ room.npcMaxHp + " HP). \"Stabilized, at least. " + hint + "\"", Style.NPC);
			if (!room.npcPartialReward && !room.npcRewardCoins.isEmpty())
			{
				// Lesser reward: half the coins (exact coins, smallest first).
				int half = Math.max(1, room.npcRewardCoins.totalCopper() / 2);
				com.rohzek.rpg.game.character.Coins part =
						com.rohzek.rpg.game.character.Coins.exactFrom(room.npcRewardCoins, half, true);
				if (part != null)
				{
					room.npcRewardCoins.subtractAll(part);
					this.character.inventory.addCoins(part);
					Typewriter.Type("Received: " + part.describe() + " in coins.", Style.CURRENCY);
				}
				room.npcPartialReward = true;
			}
			Typewriter.Type("They remain here. Heal them fully, or come back later.",
					Style.COMMAND);
		}
		NpcRegistry.updateFromRoom(room, this.character.name);
	}

	/** Unlisted steal, same hidden rule as town. Caught = combat. */
	private Result stealFromNpc(Room room)
	{
		if (skyeHere(room) && !room.npcPresent())
		{
			return stealFromSkye(room);
		}
		if (!room.npcPresent())
		{
			Typewriter.Type("No one here to steal from.", Style.WARNING);
			return null;
		}
		int dc = room.npcStealDc + Math.max(0, -room.npcOpinion / 10);
		int bonus = this.character.stats.core.GetDexterityMod()
				+ (this.character.className().equalsIgnoreCase("rogue")
						? this.character.CalculateProficiency() : 0);
		int roll = Rng.roll("d20") + bonus;
		Typewriter.Type("You try to steal from " + room.npcName + "... (stealth " + roll
				+ " vs DC " + dc + ")");
		if (roll < dc)
		{
			room.npcRobbed = true;
			room.npcHarmed = true;
			room.npcOpinion = Math.max(-100, room.npcOpinion - 20);
			Typewriter.Type(room.npcPersonalName + " catches your wrist. \"Really, "
					+ this.character.name + "?\"", Style.ENEMY);
			return npcCombat(room);
		}
		room.npcRobbed = true;
		room.npcOpinion = Math.max(-100, room.npcOpinion - 10);
		String loot = null;
		if (!room.npcCarried.isEmpty() && Rng.nextInt(100) < 50)
		{
			String name = room.npcCarried.remove(Rng.nextInt(room.npcCarried.size()));
			this.character.inventory.items.add(Items.byName(name).copy());
			loot = "the " + name;
		} else if (!room.npcCoins.isEmpty())
		{
			int take = Math.min(room.npcCoins.totalCopper(), 50 + Rng.nextInt(150));
			com.rohzek.rpg.game.character.Coins exact =
					com.rohzek.rpg.game.character.Coins.exactFrom(room.npcCoins, take, true);
			if (exact != null)
			{
				room.npcCoins.subtractAll(exact);
				this.character.inventory.addCoins(exact);
				loot = exact.describe() + " in coins";
			}
		}
		Typewriter.Type("You get away with " + (loot == null ? "nothing but a racing heart" : loot)
				+ ". " + room.npcPersonalName + " will notice. They always notice.", Style.ITEM);
		NpcRegistry.updateFromRoom(room, this.character.name);
		return null;
	}

	/** Combat with a dungeon NPC: defuse allowed, death -> room loot pool. */
	private Result npcCombat(Room room)
	{
		NpcSheet sheet = room.npcSheet();
		Enemy enemy = sheet.toEnemy(room.npcHp,
				room.npcLayPool < 0 ? sheet.layOnHandsMax() : room.npcLayPool,
				room.npcSmites < 0 ? sheet.smiteMax() : room.npcSmites,
				room.npcGreaterSmites < 0 ? sheet.greaterSmiteMax() : room.npcGreaterSmites,
				room.npcSecondWindUsed);
		Combat combat = new Combat(io, this.character);
		int[] attempts = { 0 };
		combat.setDefuseHandler((fight, foe) ->
		{
			int dc = 12 + Math.max(0, -room.npcOpinion / 10) + fight.damageDealt / 10
					+ attempts[0] * 2;
			attempts[0]++;
			int roll = Rng.roll("d20") + this.character.stats.core.GetCharismaMod()
					+ this.character.CalculateProficiency();
			Typewriter.Type("\nYou lower your weapon and talk fast. (persuasion " + roll
					+ " vs DC " + dc + ")");
			if (roll >= dc)
			{
				room.npcOpinion = Math.max(-100, room.npcOpinion - 15);
				Typewriter.Type(room.npcPersonalName + " lowers their " + room.npcWeapon
						+ ". \"Fine. Walk away, " + this.character.name
						+ ". We're not done, you and I.\"", Style.NPC);
				return true;
			}
			room.npcOpinion = Math.max(-100, room.npcOpinion - 2);
			Typewriter.Type(room.npcPersonalName + " is not listening, "
					+ this.character.name + ".", Style.ENEMY);
			return false;
		});
		Combat.Outcome outcome = combat.Encounter(enemy);
		room.npcHp = Math.max(0, enemy.hp);
		room.npcLayPool = enemy.layOnHandsPool;
		room.npcSmites = enemy.smitesLeft;
		room.npcGreaterSmites = enemy.greaterSmitesLeft;
		room.npcSecondWindUsed = enemy.secondWindUsed;
		switch (outcome)
		{
		case VICTORY:
			room.npcDead = true;
			room.npcHp = 0;
			// Nothing auto-taken: gear, purse, and any wounded reward
			// land in the room loot pool, piece by piece.
			room.lootItems.addAll(sheet.gearNames());
			if (room.npcRewardItem != null)
			{
				room.lootItems.add(room.npcRewardItem);
				room.npcRewardItem = null;
			}
			room.lootCoins.addAll(room.npcCoins);
			room.lootCoins.addAll(room.npcRewardCoins);
			room.npcCoins.clear();
			room.npcRewardCoins.clear();
			Typewriter.Type("\n" + room.npcName + " is dead. Their gear and coins lie here, "
					+ "unclaimed -- take what you choose.", Style.ITEM);
			break;
		case DEFEAT:
			this.character.deathCause = room.npcName + ", on floor " + this.dungeon.floor;
			NpcRegistry.updateFromRoom(room, this.character.name);
			autosave();
			return Result.DIED;
		case FLED:
			room.npcOpinion = Math.max(-100, room.npcOpinion - 10);
			Typewriter.Type(room.npcPersonalName + " lets you run, " + this.character.name
					+ ". They will remember.", Style.WARNING);
			break;
		case DEFUSED:
			break;
		default:
			NpcRegistry.updateFromRoom(room, this.character.name);
			autosave();
			return Result.QUIT_SAVED;
		}
		NpcRegistry.updateFromRoom(room, this.character.name);
		autosave();
		return null;
	}


	// ------------------------------------------------------------------
	// Quests + Skye at the dungeon entrance (returning never ends the run)
	// ------------------------------------------------------------------

	/** 'quests' / 'abandon' / 'turn in' (Skye) / 'accept' (town only). */
	private void questCommand(Room room, String text)
	{
		if (this.town == null)
		{
			Typewriter.Type("No quest journal down here.", Style.WARNING);
			return;
		}
		if (text.equals("quests") || text.equals("journal")
				|| text.equals("quest log") || text.equals("quest"))
		{
			for (String line : Quests.journalLines(this.town, this.character))
			{
				Typewriter.TypeInstant(line, Style.ITEM);
			}
			return;
		}
		if (text.startsWith("accept"))
		{
			Typewriter.Type("Postings are accepted at the notice board in town. "
					+ "Skye can sell you a potion, though.", Style.WARNING);
			return;
		}
		if (text.startsWith("abandon"))
		{
			Typewriter.Type(Quests.abandon(this.town, this.character,
					text.substring("abandon".length()).trim()), Style.WARNING);
			this.town.save();
			return;
		}
		// turn in: only Skye receives work down here.
		String query = text.replaceFirst("^turn ?in\\s*", "").trim();
		Quests.Quest quest = Quests.match(this.town.activeQuests, query);
		if (quest == null && query.isEmpty())
		{
			for (Quests.Quest active : this.town.activeQuests)
			{
				if (active.complete() && active.giver.equals(TownNpc.SKYE.name))
				{
					quest = active;
					break;
				}
			}
		}
		if (quest == null)
		{
			Typewriter.Type("Turn in which quest? 'quests' lists them.", Style.WARNING);
			return;
		}
		if (!quest.giver.equals(TownNpc.SKYE.name) || !skyeHere(room))
		{
			Typewriter.Type("\"" + quest.title + "\" turns in to " + quest.giver
					+ " in person, in town"
					+ (quest.giver.equals(TownNpc.SKYE.name)
							? " -- or here at the entrance room." : "."), Style.WARNING);
			return;
		}
		Typewriter.Type(Quests.turnIn(this.town, this.character, quest, false), Style.XP);
		this.town.save();
	}

	/** 'buy <item>' / 'buyback' / 'skye' at the entrance room. */
	private Result buyFromSkye(Room room, String text)
	{
		if (!skyeHere(room))
		{
			Typewriter.Type(this.town != null && !this.town.alive(TownNpc.SKYE)
					? "Skye is gone. Nobody recovers the fallen anymore."
					: "Skye keeps the entrance room. Head back to the stairs to buy.",
					Style.WARNING);
			return null;
		}
		if (text.equals("buyback") || text.equals("skye") || text.equals("buy"))
		{
			skyeBuyScreen(room);
			return null;
		}
		String wanted = text.substring(4).replaceFirst("^the ", "").trim();
		buySkyeItem(wanted);
		autosave();
		return null;
	}

	private void buySkyeItem(String wanted)
	{
		List<Item> stock = new ArrayList<>();
		for (String name : this.town.skyeStock)
		{
			Item item = Items.byName(name);
			if (item != null)
			{
				stock.add(item);
			}
		}
		Item item = null;
		Items.Match match = null;
		try
		{
			int index = Integer.parseInt(wanted) - 1;
			if (index >= 0 && index < stock.size())
			{
				item = stock.get(index);
			}
		} catch (NumberFormatException notANumber)
		{
			match = Items.matchIn(stock, wanted);
			item = match.item;
		}
		if (item != null)
		{
			Typewriter.Type(this.town.buyFromSkye(this.character, item), Style.ITEM);
			printQuestMessages(Quests.refreshProgress(this.town, this.character));
		} else if (match != null && !match.ambiguous.isEmpty())
		{
			Typewriter.Type("\"Which one, " + this.character.name + "? "
					+ joinNames(match.ambiguous) + " -- buy the number.\"", Style.WARNING);
		} else
		{
			Typewriter.Type("\"Not on the blanket, " + this.character.name
					+ ". What you see is what came back up.\"", Style.WARNING);
		}
		this.town.save();
	}

	/** Skye's blanket, mid-run: browse and buy; the run goes on. */
	private void skyeBuyScreen(Room room)
	{
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.SKYE,
				TownDialogue.greeting(TownNpc.SKYE, this.town,
						this.town.charactersSeen.contains(this.character.name)),
				this.town, this.character.name), Style.NPC);
		while (true)
		{
			if (!skyeHere(room) || this.character.health.current < 1)
			{
				return;
			}
			Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (this.town.skyeStock.isEmpty())
			{
				Typewriter.TypeInstant("The blanket is bare. \"One potion restocks when "
						+ "somebody delves again, " + this.character.name + ".\"",
						Style.WARNING);
			} else
			{
				for (int i = 0; i < this.town.skyeStock.size(); i++)
				{
					Item item = Items.byName(this.town.skyeStock.get(i));
					if (item != null)
					{
						Typewriter.TypeInstant("  " + (i + 1) + ". " + item.name + " -- "
								+ (this.town.skyeEffectivePriceCopper(item) == 0 ? "FREE" : Money.describeCopper(this.town.skyePriceCopper(item))),
								Style.PRICE);
					}
				}
			}
			if (io.printsActionOptions())
			{
				Typewriter.Type("[buy <name or number> / talk / leave]", Style.COMMAND);
			}
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done")
					|| text.equals("exit"))
			{
				return;
			}
			if (text.startsWith("buy "))
			{
				buySkyeItem(text.substring(4).replaceFirst("^the ", "").trim());
			} else if (text.equals("talk") || text.startsWith("talk")
					|| text.startsWith("ask"))
			{
				talkToSkye(room);
				return;
			} else if (text.equals("quests") || text.equals("journal"))
			{
				questCommand(room, text);
			} else
			{
				Typewriter.Type("Try: buy lesser potion of healing, buy 1, talk, leave.",
						Style.WARNING);
			}
			autosave();
			if (!pauseAndClear())
			{
				autosave();
				return;
			}
		}
	}

	/**
	 * A real conversation with Skye at the entrance, same topics,
	 * follow-ups, and capped opinion rules as in town. The buyback
	 * service opens from inside; leaving it returns to the run.
	 */
	private void talkToSkye(Room room)
	{
		TownNpc npc = TownNpc.SKYE;
		int visits = this.town.noteDialogueVisit(npc, this.character.name);
		this.town.save();
		boolean knownFace = this.town.charactersSeen.contains(this.character.name);
		Typewriter.Type("\nSkye: \"" + TownConversation.greeting(npc, this.town,
				this.character, visits, knownFace) + "\"", Style.NPC);
		while (true)
		{
			StringBuilder menu = new StringBuilder("\nTalking with ")
					.append(npc.fullName()).append(" (")
					.append(Town.opinionLabel(this.town.opinion(npc))).append("):");
			List<GameIO.ContextChoice> choices = new ArrayList<>();
			for (int i = 0; i < TownConversation.MENU.size(); i++)
			{
				Dialogue.Topic topic = TownConversation.MENU.get(i);
				menu.append("\n  ").append(i + 1).append(". ")
						.append(TownConversation.topicLabel(npc, topic));
				choices.add(new GameIO.ContextChoice("topic",
						TownConversation.topicLabel(npc, topic),
						TownConversation.topicCommand(topic), null));
			}
			menu.append("\n  ").append(TownConversation.serviceLabel(npc))
					.append(" ('buyback')");
			choices.add(new GameIO.ContextChoice("service",
					TownConversation.serviceLabel(npc), "buyback", null));
			io.setContextChoices(choices);
			Typewriter.TypeInstant(menu.toString(), Style.COMMAND);
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.isEmpty())
			{
				continue;
			}
			if (Dialogue.isGoodbye(text))
			{
				Typewriter.Type("\nSkye: \"" + TownConversation.goodbyeLine(npc,
						this.town, this.character) + "\"", Style.NPC);
				return;
			}
			if (text.equals("buyback") || text.equals("skye") || text.equals("buy")
					|| text.startsWith("buy "))
			{
				if (text.startsWith("buy "))
				{
					buySkyeItem(text.substring(4).replaceFirst("^the ", "").trim());
				} else
				{
					skyeBuyScreen(room);
				}
				return;
			}
			Dialogue.Ask ask = Dialogue.parseAsk(text, TownConversation.npcNames());
			Dialogue.Topic topic = Dialogue.parseTopicChoice(text,
					TownConversation.MENU, TownConversation.npcNames());
			if (topic == null)
			{
				Typewriter.Type("Pick a number, or ask about: yourself, trade, gossip, "
						+ "dungeon, others, recent events. 'buyback' for the blanket, "
						+ "'goodbye' to leave.", Style.WARNING);
				continue;
			}
			if (topic == Dialogue.Topic.GOODBYE)
			{
				Typewriter.Type("\nSkye: \"" + TownConversation.goodbyeLine(npc,
						this.town, this.character) + "\"", Style.NPC);
				return;
			}
			if (topic == Dialogue.Topic.SHEET)
			{
				Typewriter.Type("\n" + npc.sheet(this.town.state(npc).currentHp,
						this.town.opinion(npc)), Style.NPC);
				continue;
			}
			String other = ask != null ? ask.other()
					: Dialogue.otherNamed(text, TownConversation.npcNames());
			if (!discussSkyeTopic(topic, other))
			{
				return;
			}
		}
	}

	/** One Skye topic plus follow-ups; false when the talk ends. */
	private boolean discussSkyeTopic(Dialogue.Topic topic, String other)
	{
		TownNpc npc = TownNpc.SKYE;
		Town.NpcState state = this.town.state(npc);
		Dialogue.noteTopic(state.dialogueTopicsDone, this.character.name, topic);
		TownNpc otherNpc = other == null ? null : TownConversation.byName(other);
		Typewriter.Type("\nSkye: \"" + TownConversation.topicLine(npc, topic, this.town,
				this.character, otherNpc) + "\"", Style.NPC);
		this.town.save();
		while (true)
		{
			List<GameIO.ContextChoice> choices = new ArrayList<>();
			choices.add(new GameIO.ContextChoice("response", "Ask deeper",
					"ask deeper", null));
			choices.add(new GameIO.ContextChoice("response", "Say something kind",
					"kind", null));
			choices.add(new GameIO.ContextChoice("response", "Keep it neutral",
					"neutral", null));
			choices.add(new GameIO.ContextChoice("response", "Say something rude",
					"rude", null));
			choices.add(new GameIO.ContextChoice("response", "Back to topics",
					"topics", null));
			choices.add(new GameIO.ContextChoice("response", "Say goodbye",
					"goodbye", null));
			choices.add(new GameIO.ContextChoice("service",
					TownConversation.serviceLabel(npc), "buyback", null));
			io.setContextChoices(choices);
			Typewriter.TypeInstant("\n  1. Ask deeper\n  2. Say something kind"
					+ "\n  3. Keep it neutral\n  4. Say something rude"
					+ "\n  5. Back to topics\n  6. Say goodbye", Style.COMMAND);
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return false;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.isEmpty())
			{
				continue;
			}
			if (Dialogue.isGoodbye(text) || text.equals("6"))
			{
				Typewriter.Type("\nSkye: \"" + TownConversation.goodbyeLine(npc,
						this.town, this.character) + "\"", Style.NPC);
				return false;
			}
			if (text.equals("5") || text.equals("topics") || text.equals("menu"))
			{
				return true;
			}
			Dialogue.Tone tone = Dialogue.parseTone(text);
			if (tone == Dialogue.Tone.DEEPER)
			{
				Typewriter.Type("\nSkye: \"" + TownConversation.deeperLine(npc, topic,
						this.town, this.character) + "\"", Style.NPC);
				continue;
			}
			if (tone != null)
			{
				boolean repeat = (tone == Dialogue.Tone.KIND
						|| tone == Dialogue.Tone.RUDE)
						&& Dialogue.toneAlreadyUsed(state.dialogueOpinionSeen,
								this.character.name, topic, tone);
				Typewriter.Type("\nSkye: \"" + TownConversation.toneLine(npc, tone,
						this.town, this.character) + "\"", Style.NPC);
				int delta = Dialogue.applyToneOpinion(state.dialogueOpinionSeen,
						this.character.name, topic, tone, this.town.opinion(npc));
				if (delta != 0)
				{
					this.town.adjustOpinion(npc, delta);
					Typewriter.Type("(Skye's opinion of " + this.character.name + ": "
							+ Town.opinionLabel(this.town.opinion(npc)) + ".)", Style.ITEM);
				} else if (repeat)
				{
					Typewriter.Type("(Skye has heard that from " + this.character.name
							+ " before; opinion unchanged.)", Style.ITEM);
				}
				this.town.save();
				return true;
			}
			Typewriter.Type("1 ask deeper, 2 kind, 3 neutral, 4 rude, "
					+ "5 back to topics, 6 goodbye.", Style.WARNING);
		}
	}

	/** Unlisted steal from Skye at the entrance; caught = combat. */
	private Result stealFromSkye(Room room)
	{
		int dc = TownNpc.SKYE.stealDc
				+ Math.max(0, -this.town.opinion(TownNpc.SKYE) / 10);
		int bonus = this.character.stats.core.GetDexterityMod()
				+ (this.character.className().equalsIgnoreCase("rogue")
						? this.character.CalculateProficiency() : 0);
		int roll = Rng.roll("d20") + bonus;
		Typewriter.Type("You try to steal from Skye the Recovery Broker... (stealth "
				+ roll + " vs DC " + dc + ")");
		if (roll < dc)
		{
			this.town.adjustOpinion(TownNpc.SKYE, -20);
			Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
					TownDialogue.Situation.CAUGHT_STEALING, this.town,
					this.character.name), Style.ENEMY);
			this.town.save();
			return skyeCombat(room);
		}
		String loot = null;
		if (!this.town.skyeStock.isEmpty() && Rng.nextInt(100) < 50)
		{
			String name = this.town.skyeStock
					.remove(Rng.nextInt(this.town.skyeStock.size()));
			this.character.inventory.items.add(Items.byName(name).copy());
			loot = "the " + name + " off Skye's blanket";
		} else if (!this.town.skyeTill.isEmpty())
		{
			int take = Math.min(this.town.skyeTill.totalCopper(), 100 + Rng.nextInt(200));
			com.rohzek.rpg.game.character.Coins exact =
					com.rohzek.rpg.game.character.Coins.exactFrom(this.town.skyeTill,
							take, true);
			if (exact != null)
			{
				this.town.skyeTill.subtractAll(exact);
				this.character.inventory.addCoins(exact);
				loot = exact.describe() + " in coins";
			}
		}
		this.town.adjustOpinion(TownNpc.SKYE, -10);
		Typewriter.Type("You get away with "
				+ (loot == null ? "nothing but a racing heart" : loot)
				+ ". Skye will notice. They always notice.", Style.ITEM);
		this.town.save();
		autosave();
		return null;
	}

	/** Combat with Skye: defuse allowed; death pools stock at the gate. */
	private Result skyeCombat(Room room)
	{
		Town.NpcState state = this.town.state(TownNpc.SKYE);
		Enemy enemy = TownNpc.SKYE.toEnemy(state.currentHp);
		Combat combat = new Combat(io, this.character);
		int[] attempts = { 0 };
		combat.setDefuseHandler((fight, foe) ->
		{
			int dc = 12 + Math.max(0, -this.town.opinion(TownNpc.SKYE) / 10)
					+ fight.damageDealt / 10 + attempts[0] * 2;
			attempts[0]++;
			int roll = Rng.roll("d20") + this.character.stats.core.GetCharismaMod()
					+ this.character.CalculateProficiency();
			Typewriter.Type("\nYou lower your weapon and talk fast. (persuasion " + roll
					+ " vs DC " + dc + ")");
			if (roll >= dc)
			{
				this.town.adjustOpinion(TownNpc.SKYE, -15);
				Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
						TownDialogue.Situation.DEFUSED, this.town, this.character.name),
						Style.NPC);
				return true;
			}
			this.town.adjustOpinion(TownNpc.SKYE, -2);
			Typewriter.Type("Skye is not listening, " + this.character.name + ".",
					Style.ENEMY);
			return false;
		});
		Combat.Outcome outcome = combat.Encounter(enemy);
		switch (outcome)
		{
		case VICTORY:
			state.alive = false;
			state.currentHp = 0;
			this.town.addMemorial(TownNpc.SKYE.fullName(),
					"Level " + TownNpc.SKYE.level + " " + TownNpc.SKYE.race + " "
							+ TownNpc.SKYE.characterClass + ". Killed in " + this.town.name
							+ " by " + this.character.name + ". The town remembers.");
			Town.LootPool pool = this.town.lootPool("gate");
			pool.items.addAll(this.town.skyeStock);
			this.town.skyeStock.clear();
			this.town.skyeStockSources.clear();
			this.town.skyeStockFrom = "";
			pool.coins.addAll(this.town.skyeTill);
			this.town.skyeTill.clear();
			pool.items.addAll(TownNpc.SKYE.gearNames());
			Typewriter.Type("\nSkye the Recovery Broker is dead. Permanently. The town "
					+ "has no recovery broker (no buyback now) anymore, "
					+ this.character.name + ". Everything they had lies at the town "
					+ "gate, unclaimed.", Style.ENEMY);
			break;
		case DEFEAT:
			state.currentHp = Math.max(1, enemy.hp);
			this.town.save();
			this.character.deathCause = TownNpc.SKYE.fullName() + ", on floor "
					+ this.dungeon.floor;
			autosave();
			return Result.DIED;
		case FLED:
			state.currentHp = Math.max(1, enemy.hp);
			this.town.adjustOpinion(TownNpc.SKYE, -10);
			Typewriter.Type("Skye lets you run, " + this.character.name
					+ ". They will remember. Their prices already do.", Style.WARNING);
			break;
		default:
			state.currentHp = Math.max(1, enemy.hp);
			break;
		}
		this.town.save();
		autosave();
		return null;
	}

	private String bossHint(Room from, Room boss)
	{
		int dx = boss.x - from.x;
		int dy = boss.y - from.y;
		if (dx == 0 && dy == 0)
		{
			return "The boss is right here!";
		}
		StringBuilder hint = new StringBuilder("The boss's chamber lies ");
		if (dy < 0)
		{
			hint.append("north");
		} else if (dy > 0)
		{
			hint.append("south");
		}
		if (dx != 0)
		{
			if (dy != 0)
			{
				hint.append(" and ");
			}
			hint.append(dx > 0 ? "east" : "west");
		}
		hint.append(" of here, as the crow flies.");
		return hint.toString();
	}

	// ------------------------------------------------------------------
	// Shared displays (also used by the town menu). Callers clear
	// the screen first when these are a command's whole result
	// (character/inventory), so the sheet never dumps onto the
	// scene behind it; the caller's press-Enter pause then
	// clears again and redraws the scene. printCharacter embeds
	// printInventory, so the clear must not live in either one.
	// ------------------------------------------------------------------

	public static void printInventory(Character character)
	{
		Typewriter.Type("\nPurse: " + Money.describePurse(character.inventory), Style.CURRENCY);
		Typewriter.Type("Carrying: "
				+ com.rohzek.rpg.util.Units.weight(
						character.inventory.totalWeightPounds())
				+ " total (" + com.rohzek.rpg.util.Units.coinNote() + ")",
				Style.ITEM);
		List<Item> equipped = character.inventory.equipped();
		Typewriter.Type("Equipped: " + (equipped.isEmpty() ? "nothing" : joinNames(equipped))
				+ "  (AC " + character.recalculateAC() + ")", Style.ITEM);
		Typewriter.Type("Pack: " + (character.inventory.items.isEmpty() ? "empty"
				: joinNames(character.inventory.items)), Style.ITEM);
	}

	public static void printCharacter(Character character)
	{
		Typewriter.Type(character.toString());
		Typewriter.Type("AC: " + character.recalculateAC() + "  Weapon: "
				+ (character.inventory.mainHandWeapon() == null ? "fists"
						: character.inventory.mainHandWeapon().name)
				+ "  Deepest floor: " + character.deepestFloor);
		printInventory(character);
	}

	private static String joinNames(List<Item> items)
	{
		List<String> names = new ArrayList<>();
		for (Item item : items)
		{
			names.add(item.name);
		}
		return String.join(", ", names);
	}

	private void equip(String argument)
	{
		String wanted = argument.replaceFirst("^the ", "").trim();
		// "equip dagger off hand" / "equip shield offhand"
		boolean offHand = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
		if (offHand)
		{
			wanted = wanted.replaceAll(" off ?hand$", "").trim();
		}
		Items.Match match = Items.matchIn(this.character.inventory.items, wanted);
		Item item = match.item;
		if (item == null)
		{
			if (!match.ambiguous.isEmpty())
			{
				Typewriter.Type("Which one? " + joinNames(match.ambiguous)
						+ " -- be more specific.", Style.WARNING);
			} else
			{
				Typewriter.Type("You don't have \"" + argument + "\" in your pack.", Style.WARNING);
			}
			return;
		}
		String message = this.character.equipItem(item, offHand);
		Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")");
	}
}
