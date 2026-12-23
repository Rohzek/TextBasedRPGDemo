package com.rohzek.rpg.game;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.character.alignment.Alignments;
import com.rohzek.rpg.game.character.classes.Classes;
import com.rohzek.rpg.game.character.language.Languages;
import com.rohzek.rpg.game.character.race.Races;
import com.rohzek.rpg.game.character.religion.Gods;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Exploration;
import com.rohzek.rpg.game.enemies.Enemies;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownMap;
import com.rohzek.rpg.game.town.TownDialogue;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.RunSave;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Game flow: title (new / load), then the town loop -- merchant, equip,
 * enter the dungeon, save &amp; quit. A character with a run in progress
 * is offered resume; abandoning it is permadeath (no free escape with
 * the loot). {@code --combat-test} keeps the original spawn-any-enemy
 * loop with its test loadout.
 *
 * All input comes through {@link GameIO} and all output through
 * {@link Typewriter}, which is what makes a web front end possible later.
 */
public class Game
{
	private final GameIO io;
	private final List<Path> saves;
	private final boolean combatTestMode;
	Character character;
	/** The persistent town (town.json): Rose, Elior, Erika, and history. */
	private Town town;
	/** Whether the town already knew this character's face on arrival. */
	private boolean knownFace;
	private String greetedCharacter = "";

	public Game(GameIO io, List<Path> saves)
	{
		this(io, saves, false);
	}

	public Game(GameIO io, List<Path> saves, boolean combatTestMode)
	{
		this.io = io;
		this.saves = new ArrayList<>(saves);
		this.combatTestMode = combatTestMode;
	}

	private String readLine()
	{
		return io.readLine();
	}

	/**
	 * Scene flow: result stays readable until Enter, then clear.
	 * Skipped entirely for piped/scripted input. False on EOF.
	 */
	private boolean pauseAndClear()
	{
		if (!io.interactive())
		{
			return true;
		}
		Typewriter.Type("\nPress Enter to continue...", Style.COMMAND);
		if (readLine() == null)
		{
			return false;
		}
		io.clearScreen();
		return true;
	}

	public void StartGame()
	{
		Typewriter.Type("Hello, and welcome to " + RPGGame.GAME_NAME);
		Typewriter.Type(RPGGame.GAME_NAME + " is a fantasy RPG dungeon crawler.");
		while (true)
		{
			if (!titleScreen())
			{
				return;
			}
			if (this.combatTestMode)
			{
				CombatTest();
				return;
			}
			if (resumeOrAbandon())
			{
				townLoop();
			}
			// Back to title after save & quit, permadeath, or abandoning.
		}
	}

	// ------------------------------------------------------------------
	// Title
	// ------------------------------------------------------------------

	/** True when a character is ready; false to exit. */
	private boolean titleScreen()
	{
		io.clearScreen();
		io.setTitle("RPG " + RPGGame.VERSION);
		Typewriter.Type("\n=== Text Based RPG " + RPGGame.VERSION + " ===", Style.TITLE);
		if (!this.saves.isEmpty())
		{
			Typewriter.Type("Saved characters: " + saveNames());
		}
		Typewriter.Type("[new / load / manage saves / quit]", Style.COMMAND);
		while (true)
		{
			String input = readLine();
			if (input == null)
			{
				return false;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.equals("quit") || choice.equals("exit") || choice.equals("q"))
			{
				return false;
			}
			if (choice.equals("new") || choice.equals("new character") || choice.equals("create"))
			{
				return GenerateCharacter();
			}
			if (choice.equals("manage saves") || choice.equals("manage")
					|| choice.equals("saves"))
			{
				if (!manageSavesMenu())
				{
					return false;
				}
				io.clearScreen();
				Typewriter.Type("\n=== Text Based RPG " + RPGGame.VERSION + " ===", Style.TITLE);
				if (!this.saves.isEmpty())
				{
					Typewriter.Type("Saved characters: " + saveNames());
				}
				Typewriter.Type("[new / load / manage saves / quit]", Style.COMMAND);
				continue;
			}
			if (choice.equals("load"))
			{
				if (this.saves.isEmpty())
				{
					Typewriter.Type("No saved characters yet. Type 'new' to create one.");
					continue;
				}
				Typewriter.Type("Which character? " + saveNames());
				String name = readLine();
				if (name == null)
				{
					return false;
				}
				if (loadByName(name.trim()))
				{
					return true;
				}
				Typewriter.Type("No save by that name. [new / load / manage saves / quit]");
				continue;
			}
			if (loadByName(input.trim()))
			{
				return true;
			}
			Typewriter.Type("Type 'new' to create a character, 'load' to load one, "
					+ "'manage saves' to delete saves, or 'quit'.");
		}
	}


	// ------------------------------------------------------------------
	// Manage saves (title screen): delete characters, clear dungeon
	// runs, reset the persistent town. Every destructive action warns
	// exactly what is lost, requires confirmation, and can be
	// cancelled. Storage goes through SaveStorage so the web port can
	// offer the same menu over browser storage.
	// ------------------------------------------------------------------

	/** False only on EOF (exit the game). */
	private boolean manageSavesMenu()
	{
		com.rohzek.rpg.util.savegame.SaveStorage storage =
				com.rohzek.rpg.util.savegame.SaveStorage.files();
		while (true)
		{
			io.clearScreen();
			Typewriter.Type("\n=== Manage saves ===", Style.TITLE);
			List<String> names = storage.characterNames();
			Typewriter.Type("Characters: " + (names.isEmpty() ? "none" : String.join(", ", names)));
			List<String> runs = storage.charactersWithRuns();
			Typewriter.Type("Dungeon runs in progress: "
					+ (runs.isEmpty() ? "none" : String.join(", ", runs)));
			Typewriter.Type("Persistent town: " + (storage.townExists() ? "saved" : "not saved yet"));
			Typewriter.Type("NPC registry (npcs/ sheets): " + storage.npcRegistryCount() + " NPC(s)");
			Typewriter.Type("[delete character / clear dungeon / reset town / clear npc registry / back]",
					Style.COMMAND);
			String input = readLine();
			if (input == null)
			{
				return false;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.equals("back") || choice.equals("cancel") || choice.equals("done"))
			{
				return true;
			}
			boolean keepGoing;
			if (choice.startsWith("delete"))
			{
				keepGoing = deleteCharacterMenu(storage, names);
			} else if (choice.startsWith("clear"))
			{
				keepGoing = clearDungeonMenu(storage, runs);
			} else if (choice.contains("npc") || choice.contains("registry"))
			{
				keepGoing = clearNpcRegistryMenu(storage);
			} else if (choice.startsWith("reset"))
			{
				keepGoing = resetTownMenu(storage);
			} else
			{
				Typewriter.Type("Try: delete character, clear dungeon, reset town, "
						+ "clear npc registry, or back.",
						Style.WARNING);
				keepGoing = true;
			}
			if (!keepGoing)
			{
				return false;
			}
			if (!pauseAndClear())
			{
				return false;
			}
		}
	}

	/** Pick a name from a list by typing it or its number; null = cancel. */
	private String pickName(List<String> names, String prompt)
	{
		for (int i = 0; i < names.size(); i++)
		{
			Typewriter.Type("  " + (i + 1) + ". " + names.get(i));
		}
		Typewriter.Type(prompt + " (or 'cancel')", Style.COMMAND);
		String input = readLine();
		if (input == null)
		{
			return null;
		}
		String text = input.trim();
		if (text.equalsIgnoreCase("cancel") || text.isEmpty())
		{
			return null;
		}
		try
		{
			int index = Integer.parseInt(text) - 1;
			if (index >= 0 && index < names.size())
			{
				return names.get(index);
			}
		} catch (NumberFormatException notANumber)
		{
			for (String name : names)
			{
				if (name.equalsIgnoreCase(text))
				{
					return name;
				}
			}
		}
		Typewriter.Type("No save by that name. Nothing changed.", Style.WARNING);
		return null;
	}

	private boolean deleteCharacterMenu(com.rohzek.rpg.util.savegame.SaveStorage storage,
			List<String> names)
	{
		if (names.isEmpty())
		{
			Typewriter.Type("No characters to delete.");
			return true;
		}
		String name = pickName(names, "Delete which character?");
		if (name == null)
		{
			Typewriter.Type("Cancelled. Nothing deleted.");
			return true;
		}
		Typewriter.Type("\nWARNING: this permanently deletes " + name
				+ " -- the character, everything they carry, and any dungeon run in "
				+ "progress. The town (bank, inn storage, Rose's stock) is NOT affected. "
				+ "This cannot be undone.", Style.WARNING);
		Typewriter.Type("Type the character's name to confirm, or 'cancel':", Style.COMMAND);
		String confirm = readLine();
		if (confirm == null)
		{
			return false;
		}
		if (!confirm.trim().equalsIgnoreCase(name))
		{
			Typewriter.Type("Cancelled. " + name + " is safe.");
			return true;
		}
		boolean deleted = storage.deleteCharacter(name);
		this.saves.removeIf(save -> save.getFileName().toString()
				.equalsIgnoreCase(name + ".char"));
		Typewriter.Type(deleted ? name + " deleted." : "Could not delete " + name + ".",
				Style.WARNING);
		return true;
	}

	private boolean clearDungeonMenu(com.rohzek.rpg.util.savegame.SaveStorage storage,
			List<String> runs)
	{
		if (runs.isEmpty())
		{
			Typewriter.Type("No dungeon runs in progress to clear.");
			return true;
		}
		List<String> options = new ArrayList<>(runs);
		options.add("ALL runs");
		String pick = pickName(options, "Clear which dungeon run?");
		if (pick == null)
		{
			Typewriter.Type("Cancelled. Nothing cleared.");
			return true;
		}
		boolean all = pick.equals("ALL runs");
		Typewriter.Type("\nWARNING: this clears "
				+ (all ? "every dungeon run in progress" : pick + "'s dungeon run")
				+ ". The character(s) stay, exactly as last saved in town, but everything "
				+ "found since entering the dungeon is lost. This cannot be undone.",
				Style.WARNING);
		Typewriter.Type("Type 'yes' to confirm, or 'cancel':", Style.COMMAND);
		String confirm = readLine();
		if (confirm == null)
		{
			return false;
		}
		if (!confirm.trim().equalsIgnoreCase("yes"))
		{
			Typewriter.Type("Cancelled. Nothing cleared.");
			return true;
		}
		if (all)
		{
			Typewriter.Type("Cleared " + storage.clearAllRuns() + " dungeon run(s).",
					Style.WARNING);
		} else
		{
			Typewriter.Type(storage.clearRun(pick) ? pick + "'s run cleared."
					: "No run found for " + pick + ".", Style.WARNING);
		}
		return true;
	}

	private boolean resetTownMenu(com.rohzek.rpg.util.savegame.SaveStorage storage)
	{
		if (!storage.townExists())
		{
			Typewriter.Type("No town save yet -- nothing to reset.");
			return true;
		}
		Typewriter.Type("\nWARNING: this resets the persistent town completely. Rose's "
				+ "stock and till, Elior's bank account and balance, Erika's inn storage, "
				+ "NPC opinions, loot pools, and town history all reset -- and any NPC who "
				+ "died comes back. Characters and dungeon runs are NOT affected. "
				+ "This cannot be undone.", Style.WARNING);
		Typewriter.Type("Type 'reset town' to confirm, or 'cancel':", Style.COMMAND);
		String confirm = readLine();
		if (confirm == null)
		{
			return false;
		}
		if (!confirm.trim().equalsIgnoreCase("reset town"))
		{
			Typewriter.Type("Cancelled. The town remembers everything, as usual.");
			return true;
		}
		boolean reset = storage.resetTown();
		this.town = null;
		this.greetedCharacter = "";
		Typewriter.Type(reset ? "Town reset. Rose, Elior, and Erika are... themselves again."
				: "Could not reset the town.", Style.WARNING);
		return true;
	}

	private boolean clearNpcRegistryMenu(com.rohzek.rpg.util.savegame.SaveStorage storage)
	{
		int count = storage.npcRegistryCount();
		if (count == 0)
		{
			Typewriter.Type("NPC registry is empty -- no sheets to clear.");
			return true;
		}
		Typewriter.Type("\nWARNING: this deletes every NPC sheet in npcs/ (" + count
				+ " NPC(s)). Dungeon NPCs will be forgotten and never return; their opinions "
				+ "and history are gone. Rose, Elior, and Erika's sheets are recreated from "
				+ "town.json on next town load/save -- clearing the registry does NOT reset "
				+ "the town, its stock, bank, or inn storage. Characters and runs are NOT "
				+ "affected. This cannot be undone.", Style.WARNING);
		Typewriter.Type("Type 'clear npc registry' to confirm, or 'cancel':", Style.COMMAND);
		String confirm = readLine();
		if (confirm == null)
		{
			return false;
		}
		if (!confirm.trim().equalsIgnoreCase("clear npc registry"))
		{
			Typewriter.Type("Cancelled. Everyone remembers everything, as usual.");
			return true;
		}
		Typewriter.Type("Cleared " + storage.clearNpcRegistry() + " NPC sheet(s).",
				Style.WARNING);
		return true;
	}

	private String saveNames()
	{
		List<String> names = new ArrayList<>();
		for (Path save : this.saves)
		{
			names.add(save.getFileName().toString().replace(".char", ""));
		}
		return String.join(", ", names);
	}

	private boolean loadByName(String name)
	{
		for (Path save : this.saves)
		{
			if (save.getFileName().toString().replace(".char", "").equalsIgnoreCase(name))
			{
				this.character = Load.read(save);
				if (this.character == null)
				{
					return false;
				}
				Typewriter.Type("\nWelcome back, " + this.character.name + ".");
				for (String notice : this.character.loadNotices)
				{
					Typewriter.Type(notice, Style.WARNING);
				}
				this.character.loadNotices.clear();
				this.character.recalculateAC();
				return true;
			}
		}
		return false;
	}

	private void saveCharacter()
	{
		Save.write(this.character, RunSave.charFile(this.character.name));
		refreshSaves(this.character.name);
	}

	private void refreshSaves(String name)
	{
		Path file = RunSave.charFile(name);
		for (Path save : this.saves)
		{
			if (save.getFileName().equals(file.getFileName()))
			{
				return;
			}
		}
		this.saves.add(file);
	}

	// ------------------------------------------------------------------
	// Resume / abandon / permadeath
	// ------------------------------------------------------------------

	/** True to continue into town; false back to title. */
	private boolean resumeOrAbandon()
	{
		if (!RunSave.runExists(this.character.name))
		{
			return true;
		}
		RunSave run = RunSave.read(this.character.name);
		if (run == null)
		{
			Typewriter.Type("Your saved run could not be read and has been cleared.");
			RunSave.deleteRun(this.character.name);
			return true;
		}
		Typewriter.Type("\n" + this.character.name + " is mid-run on floor " + run.floor
				+ " of the dungeon. [resume / abandon]");
		while (true)
		{
			String input = readLine();
			if (input == null)
			{
				return false;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.startsWith("resume") || choice.equals("r") || choice.equals("yes"))
			{
				this.character = run.character;
				for (String notice : this.character.loadNotices)
				{
					Typewriter.Type(notice, Style.WARNING);
				}
				this.character.loadNotices.clear();
				Exploration.Result result = new Exploration(io, this.character, run.dungeon,
						run.currentRoomId, run.previousRoomId, run.bossDefeated, run.enteredFrom).run();
				return afterRun(result);
			}
			if (choice.startsWith("abandon"))
			{
				Typewriter.Type("Abandoning the run means " + this.character.name
						+ " never comes back. This deletes the character forever. [yes / no]");
				String confirm = readLine();
				if (confirm != null && confirm.trim().equalsIgnoreCase("yes"))
				{
					permadeath(" never returned from the dungeon.");
					return false;
				}
				Typewriter.Type("Then resume, when you're ready. [resume / abandon]");
				continue;
			}
			Typewriter.Type("[resume / abandon]");
		}
	}

	/** Handle a finished run. True = back to town, false = to title. */
	private boolean afterRun(Exploration.Result result)
	{
		switch (result)
		{
		case LEFT:
			saveCharacter();
			RunSave.deleteRun(this.character.name);
			boolean shipment = town().noteBossesBeaten(this.character.bossesBeaten);
			town().noteRunEnded();
			town().save();
			Typewriter.Type("\nYou emerge into daylight, loot banked and character saved. "
					+ (town().alive(TownNpc.ROSE) ? "Rose is already eyeing your pack."
							: "The town is quieter than you left it."),
					Style.XP);
			if (shipment && town().alive(TownNpc.ROSE))
			{
				Typewriter.Type("A shipment has arrived at Rose's shop -- new stock on the shelves.",
						Style.ITEM);
			}
			return true;
		case DIED:
			permadeath(" has died in the dungeon.");
			return false;
		default:
			// Quit saved mid-run: back to title, run resumes later.
			return false;
		}
	}

	private void permadeath(String fate)
	{
		String name = this.character.name;
		// The town persists: it remembers the death, and everything
		// stored with Elior and Erika stays stored.
		town().noteDeath(name);
		town().save();
		RunSave.deleteCharacterAndRun(name);
		this.saves.removeIf(save -> save.getFileName().toString()
				.equals(RunSave.charFile(name).getFileName().toString()));
		Typewriter.Type("\n*** GAME OVER ***", Style.ENEMY);
		Typewriter.Type(name + fate + " Death is permanent: the character and everything "
				+ "they carried are gone.");
	}

	// ------------------------------------------------------------------
	// Town
	// ------------------------------------------------------------------

	private Town town()
	{
		if (this.town == null)
		{
			this.town = Town.load();
		}
		return this.town;
	}

	private TownMap.Tile currentTile()
	{
		TownMap.Tile tile = TownMap.byId(this.character.townTile);
		// Never spawn inside a dead NPC's building.
		if (tile.npc != null && !town().alive(tile.npc))
		{
			tile = TownMap.GATE;
			this.character.townTile = tile.id;
		}
		return tile;
	}

	private void describeTile(TownMap.Tile tile, com.rohzek.rpg.game.dungeon.Direction enteredFrom,
			boolean full)
	{
		io.setTitle("RPG " + RPGGame.VERSION + " -- Town: " + tile.name + " -- "
				+ this.character.name + " HP: " + this.character.health.current + "/"
				+ this.character.health.max);
		Typewriter.Type("\n=== " + tile.name + " ===", Style.TITLE);
		Typewriter.Type(tile.describe(town()));
		if (full)
		{
			Typewriter.Type(tile.describeLook(town()));
		}
		if (enteredFrom != null)
		{
			Typewriter.Type("You came from the " + enteredFrom.label + " (the way back).",
					Style.EXIT);
		}
		if (tile.npc != null && town().alive(tile.npc))
		{
			Typewriter.Type(tile.npc.fullName() + " is here. Opinion of you: "
					+ Town.opinionLabel(town().opinion(tile.npc)) + ".", Style.NPC);
		}
		Town.LootPool pool = town().lootPools.get(tile.id);
		if (pool != null && !pool.isEmpty())
		{
			List<String> visible = new ArrayList<>();
			Map<String, Integer> counts = new java.util.LinkedHashMap<>();
			for (String name : pool.items)
			{
				counts.merge(name, 1, Integer::sum);
			}
			for (Map.Entry<String, Integer> entry : counts.entrySet())
			{
				visible.add(entry.getValue() > 1
						? entry.getValue() + "x " + entry.getKey() : entry.getKey());
			}
			if (!pool.coins.isEmpty())
			{
				visible.add(pool.coins.describe() + " in coins");
			}
			Typewriter.Type("Lying here, unclaimed: " + String.join(", ", visible) + ".",
					Style.ITEM);
		}
		List<String> exits = new ArrayList<>();
		for (Map.Entry<com.rohzek.rpg.game.dungeon.Direction, TownMap.Tile> exit : TownMap
				.exits(tile).entrySet())
		{
			exits.add(exit.getKey().label + " to " + exit.getValue().name
					+ (enteredFrom == exit.getKey() ? " (back)" : ""));
		}
		Typewriter.Type("Exits: " + String.join(", ", exits) + ".", Style.EXIT);
		Typewriter.Type(this.character.name + " -- HP " + this.character.health.current + "/"
				+ this.character.health.max + ", AC " + this.character.recalculateAC()
				+ ", purse " + Money.describe(this.character.inventory));
		List<String> actions = new ArrayList<>();
		actions.add("walk <direction>");
		actions.add("look around");
		if (tile.npc == TownNpc.ROSE && town().alive(TownNpc.ROSE))
		{
			actions.add("shop");
			actions.add("talk");
		}
		if (tile.npc == TownNpc.ELIOR && town().alive(TownNpc.ELIOR))
		{
			actions.add("bank");
			actions.add("talk");
		}
		if (tile.npc == TownNpc.ERIKA && town().alive(TownNpc.ERIKA))
		{
			actions.add("inn");
			actions.add("talk");
		}
		if (tile.feature != null)
		{
			actions.add(tile.feature.equals("well") ? "drink" : "read " + tile.feature);
		}
		Town.LootPool actionPool = town().lootPools.get(tile.id);
		if (actionPool != null && !actionPool.isEmpty())
		{
			actions.add("take <item>");
			actions.add("take coins");
			actions.add("take all");
		}
		if (tile.dungeonEntrance)
		{
			actions.add("enter dungeon");
		}
		actions.add("equip");
		actions.add("inventory");
		actions.add("character");
		actions.add("save and quit");
		Typewriter.Type("[" + String.join(" / ", actions) + "]", Style.COMMAND);
	}

	private void townLoop()
	{
		if (!this.greetedCharacter.equals(this.character.name))
		{
			this.greetedCharacter = this.character.name;
			this.knownFace = town().noteCharacterSeen(this.character.name);
			if (!this.knownFace && this.character.isFallenPaladin()
					&& town().alive(TownNpc.ERIKA))
			{
				// Erika is Lawful Good. She can tell, and it costs you.
				town().adjustOpinion(TownNpc.ERIKA, -5);
			}
			if (town().noteBossesBeaten(this.character.bossesBeaten)
					&& town().alive(TownNpc.ROSE))
			{
				Typewriter.Type("A shipment has arrived at Rose's shop since the last boss fell.",
						Style.ITEM);
			}
			town().save();
		}
		com.rohzek.rpg.game.dungeon.Direction enteredFrom = null;
		while (true)
		{
			TownMap.Tile tile = currentTile();
			io.clearScreen();
			describeTile(tile, enteredFrom, false);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);

			// Movement: walk/go/move <dir>, or a bare direction.
			com.rohzek.rpg.game.dungeon.Direction move = parseDirection(choice);
			if (move != null)
			{
				TownMap.Tile next = TownMap.exits(tile).get(move);
				if (next == null)
				{
					Typewriter.Type("You can't go " + move.label + " from here.", Style.WARNING);
				} else
				{
					this.character.townTile = next.id;
					enteredFrom = move.opposite();
					saveCharacter();
				}
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}

			if (choice.equals("look") || choice.equals("look around") || choice.equals("l"))
			{
				io.clearScreen();
				describeTile(tile, enteredFrom, true);
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}

			if (choice.equals("lay on hands") || choice.startsWith("lay on hands "))
			{
				layOnHandsTown(choice.substring("lay on hands".length()).trim());
				saveCharacter();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}

			if (choice.startsWith("equip ") || choice.startsWith("unequip "))
			{
				equipDirect(choice);
				saveCharacter();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}

			// Unlisted steal/attack, only on the NPC's own tile.
			if (handleTownNpcCommand(choice, tile))
			{
				if (this.character.health.current < 1)
				{
					return; // Died in town; permadeath already handled.
				}
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}

			if (choice.equals("take") || choice.startsWith("take "))
			{
				takeFromLootPool(tile, choice.substring(4).trim());
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}

			switch (choice)
			{
			case "shop":
			case "merchant":
			case "rose":
			case "buy":
			case "sell":
				if (tile.npc == TownNpc.ROSE)
				{
					merchantScreen();
				} else
				{
					Typewriter.Type("Rose's shop is on South Street, west end. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "bank":
			case "banker":
			case "elior":
				if (tile.npc == TownNpc.ELIOR)
				{
					bankScreen();
				} else
				{
					Typewriter.Type("Elior's bank is east of the town gate. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "inn":
			case "innkeeper":
			case "erika":
			case "room":
				if (tile.npc == TownNpc.ERIKA)
				{
					innScreen();
				} else
				{
					Typewriter.Type("Erika's inn is on North Street, east end. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "talk":
			case "examine":
			case "sheet":
				if (tile.npc != null && town().alive(tile.npc))
				{
					talkToNpc(tile.npc);
				} else if (tile.npc != null)
				{
					Typewriter.Type(TownDialogue.line(tile.npc,
							TownDialogue.Situation.DEAD_PLACE, town(), this.character.name),
							Style.NPC);
				} else
				{
					Typewriter.Type("No one here to talk to.", Style.WARNING);
				}
				break;
			case "read":
			case "read notice board":
			case "notice board":
			case "board":
				if ("notice board".equals(tile.feature))
				{
					readNoticeBoard();
				} else
				{
					Typewriter.Type("Nothing to read here.", Style.WARNING);
				}
				break;
			case "drink":
			case "well":
				if ("well".equals(tile.feature))
				{
					Typewriter.Type("Cold, clean water. It tastes faintly of copper and "
							+ "other people's wishes.");
				} else
				{
					Typewriter.Type("Nothing to drink here.", Style.WARNING);
				}
				break;
			case "read gravestones":
			case "gravestones":
			case "graves":
				if ("gravestones".equals(tile.feature))
				{
					readGravestones();
				} else
				{
					Typewriter.Type("No gravestones here.", Style.WARNING);
				}
				break;
			case "market stalls":
			case "stalls":
			case "browse":
				if ("market stalls".equals(tile.feature))
				{
					Typewriter.Type("Shuttered stalls and empty crates. Market day is "
							+ "not today. Rose, across town, would want you to know her "
							+ "shop is open.");
				} else
				{
					Typewriter.Type("No stalls here.", Style.WARNING);
				}
				break;
			case "equip":
			case "gear":
				equipScreen();
				break;
			case "inventory":
			case "inv":
			case "i":
				Exploration.printInventory(this.character);
				break;
			case "character":
			case "stats":
				Exploration.printCharacter(this.character);
				break;
			case "dungeon":
			case "enter":
			case "enter dungeon":
			case "delve":
				if (!tile.dungeonEntrance)
				{
					Typewriter.Type("The dungeon entrance is at the town gate, "
							+ "south end of town. Walk there first.", Style.WARNING);
					break;
				}
				if (!enterDungeon())
				{
					return;
				}
				enteredFrom = null;
				break;
			case "save":
			case "save and quit":
			case "quit":
			case "exit":
				saveCharacter();
				town().save();
				Typewriter.Type("Saved. See you next time, " + this.character.name + ".");
				return;
			case "help":
				Typewriter.Type("Walk with walk/go/north/south/east/west (or n/s/e/w). "
						+ "Look around for detail. Rose's shop: southwest. Elior's bank: "
						+ "southeast by the gate. Erika's inn: northeast. Dungeon: the gate.",
						Style.COMMAND);
				Typewriter.Type(com.rohzek.rpg.game.character.classes.Proficiencies
						.describe(this.character.className())
						+ " (5e rules; no alignment restrictions -- but a Paladin who "
						+ "isn't Lawful Good/Neutral is a Fallen Paladin.)", Style.COMMAND);
				break;
			default:
				Typewriter.Type("Try: walk north, look around, talk, shop/bank/inn on "
						+ "their tiles, equip, inventory, character, help, save and quit.",
						Style.WARNING);
				break;
			}
			saveCharacter();
			town().save();
			if (!pauseAndClear())
			{
				saveCharacter();
				return;
			}
		}
	}

	private com.rohzek.rpg.game.dungeon.Direction parseDirection(String choice)
	{
		String text = choice;
		for (String verb : new String[] { "walk ", "go ", "move ", "head " })
		{
			if (text.startsWith(verb))
			{
				text = text.substring(verb.length()).trim();
				break;
			}
		}
		switch (text)
		{
		case "north":
		case "n":
			return com.rohzek.rpg.game.dungeon.Direction.NORTH;
		case "south":
		case "s":
			return com.rohzek.rpg.game.dungeon.Direction.SOUTH;
		case "east":
		case "e":
			return com.rohzek.rpg.game.dungeon.Direction.EAST;
		case "west":
		case "w":
			return com.rohzek.rpg.game.dungeon.Direction.WEST;
		default:
			return null;
		}
	}

	private void readNoticeBoard()
	{
		Typewriter.Type("The notice board:", Style.TITLE);
		Typewriter.Type("- Bounty: one dead boss. Reward: Rose orders better stock. "
				+ "Again. -- R.");
		Typewriter.Type("- Lost: one cat. Answers to nothing. -- the alley");
		Typewriter.Type("- Bank accounts outlive account holders. Five gold, once. -- E.");
		Typewriter.Type("- Room upstairs, two gold a lifetime. Store what you love. -- Erika");
		if (town().deaths > 0)
		{
			Typewriter.Type("- In memory of " + town().lastDeathName + ". "
					+ town().deaths + " name(s) crossed out so far. -- the town");
		}
	}

	private void readGravestones()
	{
		if (town().deaths == 0)
		{
			Typewriter.Type("Old stones, older names. None of them are yours. Yet.");
			return;
		}
		Typewriter.Type("Among the stones, a newer one: " + town().lastDeathName + ". "
				+ town().deaths + " adventurer(s) the town has buried or remembered. "
				+ "The flowers are fresh. Someone always leaves flowers.", Style.NPC);
	}

	/** Paladin Lay on Hands in town (also in dungeon/combat). */
	private void layOnHandsTown(String argument)
	{
		if (!this.character.isPaladin())
		{
			Typewriter.Type("Only paladins can lay on hands.", Style.WARNING);
			return;
		}
		int missing = this.character.health.max - this.character.health.current;
		int amount = Math.min(this.character.layOnHandsRemaining(), missing);
		if (!argument.isBlank())
		{
			try
			{
				amount = Integer.parseInt(argument);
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
					? "Your lay on hands pool is empty. Rest before a run to restore it."
					: "You're already at full health.", Style.WARNING);
			return;
		}
		Typewriter.Type("You lay a " + (this.character.isFallenPaladin() ? "cold, dark" : "glowing")
				+ " hand on your wounds and recover " + healed + " HP. (Pool left: "
				+ this.character.layOnHandsRemaining() + ")", Style.HEALING);
	}

	private void equipDirect(String choice)
	{
		boolean unequip = choice.startsWith("unequip ");
		String wanted = choice.substring(unequip ? 8 : 6).replaceFirst("^the ", "").trim();
		if (unequip)
		{
			Typewriter.Type(this.character.inventory.unequip(wanted));
			this.character.recalculateAC();
			return;
		}
		boolean offHand = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
		if (offHand)
		{
			wanted = wanted.replaceAll(" off ?hand$", "").trim();
		}
		Items.Match match = Items.matchIn(this.character.inventory.items, wanted);
		if (match.item == null)
		{
			Typewriter.Type(match.ambiguous.isEmpty()
					? "You don't have \"" + wanted + "\" in your pack."
					: "Which one? " + namesOf(match.ambiguous) + " -- be more specific.",
					Style.WARNING);
		} else
		{
			String message = this.character.equipItem(match.item, offHand);
			Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")",
					Style.ITEM);
		}
	}

	private static String namesOf(List<Item> items)
	{
		List<String> names = new ArrayList<>();
		for (Item item : items)
		{
			names.add(item.name);
		}
		return String.join(", ", names);
	}

	/** True = back to town, false = leave town loop (death/quit mid-run). */
	private boolean enterDungeon()
	{
		// Resting in town between runs restores you: long rest.
		// (The descend rest heal does NOT restore paladin resources.)
		this.character.health.Restore(this.character.health.max);
		this.character.mana.Restore(this.character.mana.max);
		this.character.restorePaladinResources();
		long seed = Rng.random().nextLong();
		Dungeon dungeon = Dungeon.generate(seed, 1);
		com.rohzek.rpg.game.npc.NpcRegistry.adoptDungeon(dungeon, this.character.name,
				Rng.random());
		Typewriter.Type("\nYou descend into the dark. The entrance seals behind you -- "
				+ "the only way out is through the boss. Death is permanent.", Style.WARNING);
		if (!pauseAndClear())
		{
			saveCharacter();
			return false;
		}
		Exploration.Result result = new Exploration(io, this.character, dungeon).run();
		// However the run ends, the town gate is where you surface.
		this.character.townTile = TownMap.GATE.id;
		return afterRun(result);
	}

	// ------------------------------------------------------------------
	// Town screens and equip
	// ------------------------------------------------------------------

	// ------------------------------------------------------------------
	// Town NPCs: talk, steal, attack, defuse, kill
	// ------------------------------------------------------------------

	private void talkToNpc(TownNpc npc)
	{
		TownDialogue.Situation situation = npc == TownNpc.ERIKA
				&& this.character.isFallenPaladin() ? TownDialogue.Situation.FALLEN_PALADIN
						: TownDialogue.Situation.TALK;
		Typewriter.Type(TownDialogue.line(npc, situation, town(), this.character.name),
				Style.NPC);
		Typewriter.Type("\n" + npc.sheet(town().state(npc).currentHp, town().opinion(npc)),
				Style.NPC);
	}

	/**
	 * Unlisted commands: steal / attack, only on the NPC's own tile.
	 * True when the command was one of those (handled, for better or
	 * worse).
	 */
	private boolean handleTownNpcCommand(String choice, TownMap.Tile tile)
	{
		boolean steal = choice.equals("steal") || choice.startsWith("steal from")
				|| choice.equals("pickpocket") || choice.startsWith("pickpocket");
		boolean attack = choice.equals("attack") || choice.startsWith("attack ")
				|| choice.equals("fight");
		if (!steal && !attack)
		{
			return false;
		}
		if (tile.npc == null)
		{
			Typewriter.Type("No one here to " + (steal ? "steal from" : "attack") + ".",
					Style.WARNING);
			return true;
		}
		TownNpc npc = tile.npc;
		if (!town().alive(npc))
		{
			Typewriter.Type(npc.name + " is gone. There's nothing left to take.",
					Style.WARNING);
			return true;
		}
		if (steal)
		{
			stealFrom(npc);
		} else
		{
			town().adjustOpinion(npc, -30);
			Typewriter.Type("You draw on " + npc.fullName() + " in their own "
					+ (npc == TownNpc.ROSE ? "shop" : npc == TownNpc.ELIOR ? "bank" : "inn")
					+ ". The town will remember this, " + this.character.name + ".",
					Style.ENEMY);
			npcCombat(npc);
		}
		return true;
	}

	private void stealFrom(TownNpc npc)
	{
		int dc = npc.stealDc + Math.max(0, -town().opinion(npc) / 10);
		int bonus = this.character.stats.core.GetDexterityMod()
				+ (this.character.character_class.getName().equalsIgnoreCase("rogue")
						? this.character.CalculateProficiency() : 0);
		int roll = Rng.roll("d20") + bonus;
		Typewriter.Type("You try to steal from " + npc.fullName() + "... (stealth "
				+ roll + " vs DC " + dc + ")");
		if (roll < dc)
		{
			town().adjustOpinion(npc, -20);
			Typewriter.Type(TownDialogue.line(npc, TownDialogue.Situation.CAUGHT_STEALING,
					town(), this.character.name), Style.ENEMY);
			npcCombat(npc);
			return;
		}
		// Success: real coins or a real item, from real stock.
		String loot = null;
		Coins purse = this.character.inventory.coins();
		switch (npc)
		{
		case ROSE:
			if (!town().stockNames().isEmpty() && Rng.nextInt(100) < 50)
			{
				List<String> names = town().stockNames();
				String name = names.get(Rng.nextInt(names.size()));
				town().roseStock.merge(name, -1, Integer::sum);
				this.character.inventory.items.add(Items.byName(name).copy());
				loot = "the " + name + " off Rose's shelf";
			} else
			{
				loot = stealCoins(town().roseTill, purse, 100 + Rng.nextInt(200));
			}
			break;
		case ELIOR:
			Coins vault = town().bankBalance.totalCopper() > 0 ? town().bankBalance
					: town().bankReserve;
			loot = stealCoins(vault, purse, 200 + Rng.nextInt(300));
			break;
		case ERIKA:
			if (!town().innStorage.isEmpty() && Rng.nextInt(100) < 60)
			{
				String name = town().innStorage.remove(Rng.nextInt(town().innStorage.size()));
				this.character.inventory.items.add(Items.byName(name).copy());
				loot = "the " + name + " from the inn room";
			} else
			{
				loot = stealCoins(town().innTill, purse, 100 + Rng.nextInt(150));
			}
			break;
		}
		this.character.inventory.setCoins(purse);
		// They notice eventually. Opinion drops even on success.
		town().adjustOpinion(npc, -10);
		Typewriter.Type("You get away with " + (loot == null ? "nothing but a racing heart" : loot)
				+ ". " + npc.name + " will notice. They always notice.", Style.ITEM);
	}

	/** Move up to {@code amount} copper of real coins; describe, or null. */
	private String stealCoins(Coins from, Coins purse, int amount)
	{
		int take = Math.min(amount, from.totalCopper());
		if (take <= 0)
		{
			return null;
		}
		Coins.Transaction transaction = Coins.payout(from, purse, take);
		if (transaction == null)
		{
			// Take whatever single coins are there, smallest first.
			Coins exact = Coins.exactFrom(from, take, true);
			if (exact == null)
			{
				return null;
			}
			from.subtractAll(exact);
			purse.addAll(exact);
			return exact.describe();
		}
		return transaction.handed.describe();
	}

	/** Combat with a town NPC, including the Defuse option. */
	private void npcCombat(TownNpc npc)
	{
		Town.NpcState state = town().state(npc);
		com.rohzek.rpg.game.enemies.Enemy enemy = npc.toEnemy(state.currentHp,
				state.layOnHandsPool < 0 ? npc.layOnHandsMax() : state.layOnHandsPool,
				state.smiteUses < 0 ? npc.smiteMax() : state.smiteUses,
				state.greaterSmiteUses < 0 ? npc.greaterSmiteMax() : state.greaterSmiteUses);
		Combat combat = new Combat(io, this.character);
		int[] attempts = { 0 };
		combat.setDefuseHandler((fight, foe) ->
		{
			int dc = 12 + Math.max(0, -town().opinion(npc) / 10) + fight.damageDealt / 10
					+ attempts[0] * 2;
			attempts[0]++;
			int roll = Rng.roll("d20") + this.character.stats.core.GetCharismaMod()
					+ this.character.CalculateProficiency();
			Typewriter.Type("\nYou lower your weapon and talk fast. (persuasion " + roll
					+ " vs DC " + dc + ")");
			if (roll >= dc)
			{
				town().adjustOpinion(npc, -15);
				Typewriter.Type(TownDialogue.line(npc, TownDialogue.Situation.DEFUSED,
						town(), this.character.name), Style.NPC);
				return true;
			}
			town().adjustOpinion(npc, -2);
			Typewriter.Type(npc.name + " is not listening, " + this.character.name + ".",
					Style.ENEMY);
			return false;
		});
		Combat.Outcome outcome = combat.Encounter(enemy);
		// Erika's spent pool/smites persist until she rests.
		state.layOnHandsPool = enemy.layOnHandsPool;
		state.smiteUses = enemy.smitesLeft;
		state.greaterSmiteUses = enemy.greaterSmitesLeft;
		switch (outcome)
		{
		case VICTORY:
			killNpc(npc);
			break;
		case DEFEAT:
			state.currentHp = Math.max(1, enemy.hp);
			town().save();
			permadeath(" was killed by " + npc.fullName() + " in town.");
			break;
		case FLED:
			state.currentHp = Math.max(1, enemy.hp);
			town().adjustOpinion(npc, -10);
			Typewriter.Type(npc.name + " lets you run, " + this.character.name
					+ ". They will remember. Their prices already do.", Style.WARNING);
			break;
		case DEFUSED:
			state.currentHp = Math.max(1, enemy.hp);
			break;
		default:
			state.currentHp = Math.max(1, enemy.hp);
			break;
		}
		saveCharacter();
		town().save();
	}

	/**
	 * Killing a town NPC is permanent. Nothing is auto-looted:
	 * everything they had -- gear, coins, store stock and till, vault
	 * contents including the stored bank balance, inn storage -- goes
	 * into that tile's persistent loot pool, where it stays across
	 * characters and deaths until someone chooses to take it piece by
	 * piece. Their services are gone until town.json is deleted.
	 */
	private void killNpc(TownNpc npc)
	{
		Town.NpcState state = town().state(npc);
		state.alive = false;
		state.currentHp = 0;
		TownMap.Tile tile = TownMap.tileForNpc(npc);
		Town.LootPool pool = town().lootPool(tile.id);
		switch (npc)
		{
		case ROSE:
			for (Map.Entry<String, Integer> entry : town().roseStock.entrySet())
			{
				for (int i = 0; i < entry.getValue(); i++)
				{
					pool.items.add(entry.getKey());
				}
			}
			town().roseStock.clear();
			pool.coins.addAll(town().roseTill);
			town().roseTill.clear();
			break;
		case ELIOR:
			pool.coins.addAll(town().bankBalance);
			town().bankBalance.clear();
			pool.coins.addAll(town().bankReserve);
			town().bankReserve.clear();
			town().bankAccountOpen = false;
			break;
		case ERIKA:
			pool.items.addAll(town().innStorage);
			town().innStorage.clear();
			pool.coins.addAll(town().innTill);
			town().innTill.clear();
			break;
		}
		// Everything they wore and carried -- weapon, armor, shield,
		// holy symbol, potions -- joins the pool. The major reward.
		pool.items.addAll(npc.gearNames());
		Typewriter.Type("\n" + npc.fullName() + " is dead. Permanently. The town has no "
				+ (npc == TownNpc.ROSE ? "merchant" : npc == TownNpc.ELIOR ? "banker" : "innkeeper")
				+ " anymore, " + this.character.name + ".", Style.ENEMY);
		Typewriter.Type("Everything they had lies here, unclaimed -- take what you choose, "
				+ "leave what you don't. It will keep. It always keeps.", Style.ITEM);
	}

	/** Take from a tile's loot pool: an item, the coins, or everything. */
	private void takeFromLootPool(TownMap.Tile tile, String wanted)
	{
		Town.LootPool pool = town().lootPools.get(tile.id);
		if (pool == null || pool.isEmpty())
		{
			Typewriter.Type("Nothing here to take.", Style.WARNING);
			return;
		}
		String text = wanted.replaceFirst("^the ", "").trim();
		if (text.isEmpty() || text.equals("all") || text.equals("everything"))
		{
			for (String name : pool.items)
			{
				this.character.inventory.items.add(Items.byName(name).copy());
				Typewriter.Type("Taken: " + name, Style.ITEM);
			}
			pool.items.clear();
			if (!pool.coins.isEmpty())
			{
				this.character.inventory.addCoins(pool.coins);
				Typewriter.Type("Taken: " + pool.coins.describe() + " in coins.", Style.CURRENCY);
				pool.coins.clear();
			}
			return;
		}
		if (text.contains("coin") || text.contains("money") || text.equals("gold")
				|| text.equals("purse"))
		{
			if (pool.coins.isEmpty())
			{
				Typewriter.Type("No coins lying here.", Style.WARNING);
				return;
			}
			this.character.inventory.addCoins(pool.coins);
			Typewriter.Type("Taken: " + pool.coins.describe() + " in coins. Purse: "
					+ Money.describePurse(this.character.inventory) + ".", Style.CURRENCY);
			pool.coins.clear();
			return;
		}
		List<Item> visible = new ArrayList<>();
		for (String name : pool.items)
		{
			visible.add(Items.byName(name));
		}
		Items.Match match = Items.matchIn(visible, text);
		if (match.item == null)
		{
			Typewriter.Type(match.ambiguous.isEmpty()
					? "Nothing called \"" + text + "\" lying here."
					: "Which one? " + namesOf(match.ambiguous) + " -- be more specific.",
					Style.WARNING);
			return;
		}
		pool.items.remove(match.item.name);
		this.character.inventory.items.add(match.item.copy());
		Typewriter.Type("Taken: " + match.item.name
				+ (pool.isEmpty() ? ". That's everything." : ". The rest stays where it lies."),
				Style.ITEM);
	}

	// ------------------------------------------------------------------
	// Rose's shop
	// ------------------------------------------------------------------

	private void merchantScreen()
	{
		io.clearScreen();
		if (!town().alive(TownNpc.ROSE))
		{
			Typewriter.Type("\n" + TownDialogue.line(TownNpc.ROSE,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name), Style.NPC);
			return;
		}
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.ROSE,
				TownDialogue.greeting(TownNpc.ROSE, town(), this.knownFace), town(),
				this.character.name), Style.NPC);
		Typewriter.Type(town().tierHint(this.character), Style.NPC);
		while (true)
		{
			if (!town().alive(TownNpc.ROSE) || this.character.health.current < 1)
			{
				return;
			}
			List<String> stockNames = town().stockNames();
			// The stock list prints instantly -- no typewriter crawl.
			Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (stockNames.isEmpty())
			{
				Typewriter.TypeInstant("The shelves are bare. Everything there was, is sold.",
						Style.WARNING);
			}
			for (int i = 0; i < stockNames.size(); i++)
			{
				Item item = Items.byName(stockNames.get(i));
				Typewriter.TypeInstant("  " + (i + 1) + ". " + item.name + " x"
						+ town().stockQuantity(item.name) + " -- "
						+ Money.describeCopper(town().buyPriceCopper(item)), Style.PRICE);
			}
			if (!this.character.inventory.items.isEmpty())
			{
				List<String> sellable = new ArrayList<>();
				for (Item item : this.character.inventory.items)
				{
					sellable.add(item.name + " (" + Money.describeCopper(town().sellPriceCopper(item))
							+ ")");
				}
				Typewriter.TypeInstant("In your pack (Rose buys): " + String.join(", ", sellable),
						Style.ITEM);
			}
			Typewriter.Type("[buy <name or number> / sell <name> / talk / leave]", Style.COMMAND);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done")
					|| text.equals("exit"))
			{
				saveCharacter();
				town().save();
				return;
			}
			if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ROSE)))
			{
				// Steal/attack resolved (or combat happened).
			} else if (text.equals("talk") || text.equals("examine") || text.equals("sheet"))
			{
				talkToNpc(TownNpc.ROSE);
			} else if (text.startsWith("buy "))
			{
				String wanted = text.substring(4).replaceFirst("^the ", "").trim();
				Item item = null;
				Items.Match match = null;
				List<Item> stock = new ArrayList<>();
				for (String name : stockNames)
				{
					stock.add(Items.byName(name));
				}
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
					Typewriter.Type(town().buyFromRose(this.character, item), Style.ITEM);
				} else if (match != null && !match.ambiguous.isEmpty())
				{
					List<String> options = new ArrayList<>();
					for (Item candidate : match.ambiguous)
					{
						options.add((stock.indexOf(candidate) + 1) + ". " + candidate.name);
					}
					Typewriter.Type("\"Which one, " + this.character.name + "? "
							+ String.join(", ", options) + " -- buy the number.\"", Style.WARNING);
				} else
				{
					Typewriter.Type("\"I don't stock that, " + this.character.name
							+ ". What you see is what exists.\"", Style.WARNING);
				}
			} else if (text.startsWith("sell "))
			{
				String wanted = text.substring(5).replaceFirst("^the ", "").trim();
				Items.Match match = Items.matchIn(this.character.inventory.items, wanted);
				if (match.item != null)
				{
					Typewriter.Type(town().sellToRose(this.character, match.item), Style.CURRENCY);
				} else if (!match.ambiguous.isEmpty())
				{
					Typewriter.Type("\"Which one, " + this.character.name + "? "
							+ namesOf(match.ambiguous) + " -- be more specific.\"", Style.WARNING);
				} else
				{
					Typewriter.Type("\"Nothing by that name in your pack, " + this.character.name
							+ ". Unequip it first if you're wearing it.\"", Style.WARNING);
				}
			} else
			{
				Typewriter.Type("Try: buy leather breastplate, buy 3, sell dagger, talk, or leave.",
						Style.WARNING);
			}
			saveCharacter();
			town().save();
			if (!pauseAndClear())
			{
				return;
			}
		}
	}

	// ------------------------------------------------------------------
	// Elior's bank
	// ------------------------------------------------------------------

	/** Parse "10 gp", "5 ep 3 sp", "100 copper" into exact coins, or null. */
	private Coins parseCoins(String text)
	{
		String[] parts = text.trim().toLowerCase(Locale.ROOT).split("\\s+");
		if (parts.length == 0 || parts.length % 2 != 0)
		{
			return null;
		}
		Coins coins = new Coins();
		for (int i = 0; i < parts.length; i += 2)
		{
			int amount;
			try
			{
				amount = Integer.parseInt(parts[i]);
			} catch (NumberFormatException notANumber)
			{
				return null;
			}
			int denom = Coins.denomination(parts[i + 1]);
			if (amount < 0 || denom < 0)
			{
				return null;
			}
			coins.add(denom, amount);
		}
		return coins;
	}

	private void bankScreen()
	{
		io.clearScreen();
		if (!town().alive(TownNpc.ELIOR))
		{
			Typewriter.Type("\n" + TownDialogue.line(TownNpc.ELIOR,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name), Style.NPC);
			return;
		}
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.ELIOR,
				TownDialogue.greeting(TownNpc.ELIOR, town(), this.knownFace), town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!town().alive(TownNpc.ELIOR) || this.character.health.current < 1)
			{
				return;
			}
			Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (town().bankAccountOpen)
			{
				Typewriter.TypeInstant("Account balance: " + town().bankBalance.describe()
						+ " (" + town().bankBalance.describeWeight() + ")", Style.CURRENCY);
			} else
			{
				Typewriter.TypeInstant("No account. Opening one costs "
						+ Money.describeCopper(town().feeCopper(TownNpc.ELIOR,
								Town.BANK_ACCOUNT_FEE_COPPER))
						+ ", once, ever -- it outlives characters.", Style.PRICE);
			}
			Typewriter.Type("[open account / deposit <coins|all> / withdraw <coins|all> / "
					+ "convert all / convert <coins> to <unit> / talk / leave]", Style.COMMAND);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done")
					|| text.equals("exit"))
			{
				saveCharacter();
				town().save();
				return;
			}
			if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ELIOR)))
			{
				// Resolved.
			} else if (text.equals("talk") || text.equals("examine") || text.equals("sheet"))
			{
				talkToNpc(TownNpc.ELIOR);
			} else if (text.equals("open account") || text.equals("account")
					|| text.equals("open"))
			{
				openBankAccount();
			} else if (text.startsWith("deposit"))
			{
				bankDeposit(text.substring("deposit".length()).trim());
			} else if (text.startsWith("withdraw"))
			{
				bankWithdraw(text.substring("withdraw".length()).trim());
			} else if (text.startsWith("convert") || text.startsWith("break"))
			{
				bankConvert(text);
			} else
			{
				Typewriter.Type("Try: open account, deposit 10 gp, deposit all, withdraw 5 ep, "
						+ "convert all, convert 1 pp to ep, talk, leave.", Style.WARNING);
			}
			saveCharacter();
			town().save();
			if (!pauseAndClear())
			{
				return;
			}
		}
	}

	private void openBankAccount()
	{
		if (town().bankAccountOpen)
		{
			Typewriter.Type("\"The account is already open, " + this.character.name
					+ ". It was paid for once. Once is the whole point.\"", Style.NPC);
			return;
		}
		int fee = town().feeCopper(TownNpc.ELIOR, Town.BANK_ACCOUNT_FEE_COPPER);
		Coins purse = this.character.inventory.coins();
		Coins.Transaction transaction = Coins.pay(purse, town().bankReserve, fee);
		if (transaction == null)
		{
			Typewriter.Type("\"" + Money.describeCopper(fee) + ", " + this.character.name
					+ ". Your purse, or my ability to make change, says otherwise.\"",
					Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		town().bankAccountOpen = true;
		Typewriter.Type("Account opened for " + Money.describeCopper(fee) + ". "
				+ transaction.describe("You hand over")
				+ " Whatever you store here survives you, " + this.character.name + ".",
				Style.CURRENCY);
	}

	private void bankDeposit(String argument)
	{
		if (!town().bankAccountOpen)
		{
			Typewriter.Type("\"No account, no deposits, " + this.character.name
					+ ". Five gold, once. Conversion is free either way.\"", Style.WARNING);
			return;
		}
		Coins purse = this.character.inventory.coins();
		Coins deposit = argument.equals("all") ? purse.copy() : parseCoins(argument);
		if (deposit == null || deposit.isEmpty())
		{
			Typewriter.Type("Deposit what? Try: deposit 10 gp, deposit 5 ep 3 sp, deposit all.",
					Style.WARNING);
			return;
		}
		if (!purse.subtractAll(deposit))
		{
			Typewriter.Type("\"You don't have those exact coins, " + this.character.name
					+ ". I count what is, not what should be.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		town().bankBalance.addAll(deposit);
		Typewriter.Type("Deposited " + deposit.describe() + ". Balance: "
				+ town().bankBalance.describe() + ".", Style.CURRENCY);
	}

	private void bankWithdraw(String argument)
	{
		if (!town().bankAccountOpen)
		{
			Typewriter.Type("\"No account, nothing to withdraw, " + this.character.name + ".\"",
					Style.WARNING);
			return;
		}
		Coins purse = this.character.inventory.coins();
		if (argument.equals("all"))
		{
			Coins all = town().bankBalance.copy();
			purse.addAll(all);
			town().bankBalance.clear();
			this.character.inventory.setCoins(purse);
			Typewriter.Type("Withdrew everything: " + all.describe() + ". Purse: "
					+ Money.describePurse(this.character.inventory) + ".", Style.CURRENCY);
			return;
		}
		Coins wanted = parseCoins(argument);
		if (wanted == null || wanted.isEmpty())
		{
			Typewriter.Type("Withdraw what? Try: withdraw 10 gp, withdraw 5 ep, withdraw all.",
					Style.WARNING);
			return;
		}
		if (town().bankBalance.subtractAll(wanted))
		{
			purse.addAll(wanted);
			this.character.inventory.setCoins(purse);
			Typewriter.Type("Withdrew " + wanted.describe() + ". Balance: "
					+ town().bankBalance.describe() + ".", Style.CURRENCY);
			return;
		}
		// Exact denominations not in the balance: pay the value out of
		// the balance, breaking coins against Elior's reserve.
		int amount = wanted.totalCopper();
		Coins balance = town().bankBalance;
		Coins exact = Coins.exactFrom(balance, amount, false);
		if (exact != null)
		{
			balance.subtractAll(exact);
			purse.addAll(exact);
			this.character.inventory.setCoins(purse);
			Typewriter.Type("Withdrew " + exact.describe() + " (same value, "
					+ this.character.name + "). Balance: " + balance.describe() + ".",
					Style.CURRENCY);
			return;
		}
		// Simulate first: value moves balance -> reserve (with change),
		// then canonical coins reserve -> player. Refuse before touching
		// anything if the reserve can't supply them.
		Coins received = Coins.canonical(amount);
		Coins reserveProbe = town().bankReserve.copy();
		Coins balanceProbe = balance.copy();
		if (Coins.payout(balanceProbe, reserveProbe, amount) == null
				|| !reserveProbe.subtractAll(received))
		{
			Typewriter.Type("\"I cannot break that cleanly today, " + this.character.name
					+ ". Withdraw exact coins instead.\"", Style.WARNING);
			return;
		}
		Coins.payout(balance, town().bankReserve, amount);
		town().bankReserve.subtractAll(received);
		purse.addAll(received);
		this.character.inventory.setCoins(purse);
		Typewriter.Type("Withdrew " + received.describe() + ". Balance: "
				+ town().bankBalance.describe() + ".", Style.CURRENCY);
	}

	private void bankConvert(String text)
	{
		Coins purse = this.character.inventory.coins();
		String argument = text.replaceFirst("^(convert|break)\\s*", "").trim();
		if (argument.equals("all") || argument.isEmpty())
		{
			// Whole purse to highest denominations, swapped with reserve.
			int value = purse.totalCopper();
			int fee = town().opinion(TownNpc.ELIOR) <= -20 ? Math.max(1, value / 20) : 0;
			Coins received = Coins.canonical(value - fee);
			if (!town().bankReserve.subtractAll(received))
			{
				Typewriter.Type("\"My reserve can't cover that conversion today, "
						+ this.character.name + ". Smaller amounts.\"", Style.WARNING);
				return;
			}
			town().bankReserve.addAll(purse);
			this.character.inventory.setCoins(received);
			Typewriter.Type("Elior counts, swaps, counts again. Your purse is now "
					+ received.describe() + " (" + received.describeWeight() + ")"
					+ (fee > 0 ? ", less a " + Money.describeCopper(fee) + " fee." : "."),
					Style.CURRENCY);
			return;
		}
		// convert <coins> to <unit>  /  break <coins> into <unit>
		String[] sides = argument.split("\\s+(to|into)\\s+");
		if (sides.length != 2)
		{
			Typewriter.Type("Try: convert all, convert 1 pp to ep, convert 100 sp to gp, "
					+ "break 1 gp into sp.", Style.WARNING);
			return;
		}
		Coins given = parseCoins(sides[0]);
		int target = Coins.denomination(sides[1].trim());
		if (given == null || given.isEmpty() || target < 0)
		{
			Typewriter.Type("Try: convert 1 pp to ep, convert 100 sp to gp.", Style.WARNING);
			return;
		}
		int value = given.totalCopper();
		if (value % Coins.VALUES[target] != 0)
		{
			Typewriter.Type("\"" + given.describe() + " doesn't divide evenly into "
					+ Coins.NAMES[target] + ", " + this.character.name
					+ ". I do not round. I never round.\"", Style.WARNING);
			return;
		}
		Coins received = new Coins();
		received.set(target, value / Coins.VALUES[target]);
		if (!purse.subtractAll(given))
		{
			Typewriter.Type("\"You don't have those exact coins, " + this.character.name + ".\"",
					Style.WARNING);
			return;
		}
		if (!town().bankReserve.subtractAll(received))
		{
			Typewriter.Type("\"My reserve is short on " + Coins.NAMES[target] + " today, "
					+ this.character.name + ".\"", Style.WARNING);
			return;
		}
		town().bankReserve.addAll(given);
		purse.addAll(received);
		this.character.inventory.setCoins(purse);
		Typewriter.Type("Converted " + given.describe() + " into " + received.describe()
				+ ". Purse: " + Money.describePurse(this.character.inventory) + ".",
				Style.CURRENCY);
	}

	// ------------------------------------------------------------------
	// Erika's inn
	// ------------------------------------------------------------------

	private void innScreen()
	{
		io.clearScreen();
		if (!town().alive(TownNpc.ERIKA))
		{
			Typewriter.Type("\n" + TownDialogue.line(TownNpc.ERIKA,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name), Style.NPC);
			return;
		}
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.ERIKA,
				this.character.isFallenPaladin() ? TownDialogue.Situation.FALLEN_PALADIN
						: TownDialogue.greeting(TownNpc.ERIKA, town(), this.knownFace),
				town(), this.character.name), Style.NPC);
		while (true)
		{
			if (!town().alive(TownNpc.ERIKA) || this.character.health.current < 1)
			{
				return;
			}
			if (this.character.innRoomAccess)
			{
				Typewriter.TypeInstant("\nThe room upstairs is yours, " + this.character.name
						+ ". Stored there: "
						+ (town().innStorage.isEmpty() ? "nothing yet"
								: String.join(", ", town().innStorage))
						+ ".", Style.ITEM);
			} else
			{
				Typewriter.TypeInstant("\nThe room upstairs costs "
						+ Money.describeCopper(town().feeCopper(TownNpc.ERIKA,
								Town.INN_ROOM_FEE_COPPER))
						+ " for your lifetime, " + this.character.name
						+ ". Stored things outlive guests; access doesn't.", Style.PRICE);
			}
			Typewriter.TypeInstant("Your purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			Typewriter.Type("[rent room / store <item> / retrieve <item> / talk / leave]",
					Style.COMMAND);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done")
					|| text.equals("exit"))
			{
				saveCharacter();
				town().save();
				return;
			}
			if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ERIKA)))
			{
				// Resolved.
			} else if (text.equals("talk") || text.equals("examine") || text.equals("sheet"))
			{
				talkToNpc(TownNpc.ERIKA);
			} else if (text.equals("rent room") || text.equals("rent") || text.equals("pay")
					|| text.equals("room"))
			{
				rentInnRoom();
			} else if (text.startsWith("store "))
			{
				storeAtInn(text.substring(6).replaceFirst("^the ", "").trim());
			} else if (text.startsWith("retrieve ") || text.startsWith("take "))
			{
				retrieveFromInn(text.replaceFirst("^(retrieve|take)\\s+", "")
						.replaceFirst("^the ", "").trim());
			} else
			{
				Typewriter.Type("Try: rent room, store longsword, retrieve longsword, talk, leave.",
						Style.WARNING);
			}
			saveCharacter();
			town().save();
			if (!pauseAndClear())
			{
				return;
			}
		}
	}

	private void rentInnRoom()
	{
		if (this.character.innRoomAccess)
		{
			Typewriter.Type("\"Already yours, " + this.character.name
					+ ". For as long as you're you.\"", Style.NPC);
			return;
		}
		int fee = town().feeCopper(TownNpc.ERIKA, Town.INN_ROOM_FEE_COPPER);
		Coins purse = this.character.inventory.coins();
		Coins.Transaction transaction = Coins.pay(purse, town().innTill, fee);
		if (transaction == null)
		{
			Typewriter.Type("\"" + Money.describeCopper(fee) + ", " + this.character.name
					+ ". Come back when your purse agrees.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.character.innRoomAccess = true;
		Typewriter.Type("The room upstairs is yours, " + this.character.name + ". "
				+ transaction.describe("You hand over")
				+ " Whatever you store there stays, whatever happens to you.", Style.ITEM);
	}

	private void storeAtInn(String wanted)
	{
		if (!this.character.innRoomAccess)
		{
			Typewriter.Type("\"Rent the room first, " + this.character.name
					+ ". Two gold, your lifetime.\"", Style.WARNING);
			return;
		}
		Items.Match match = Items.matchIn(this.character.inventory.items, wanted);
		if (match.item == null)
		{
			Typewriter.Type(match.ambiguous.isEmpty()
					? "\"Nothing by that name in your pack, " + this.character.name
							+ ". Unequip it first if you're wearing it.\""
					: "\"Which one, " + this.character.name + "? " + namesOf(match.ambiguous)
							+ " -- be more specific.\"",
					Style.WARNING);
			return;
		}
		this.character.inventory.items.remove(match.item);
		town().innStorage.add(match.item.name);
		Typewriter.Type("Stored the " + match.item.name + " in your room. It'll be here, "
				+ this.character.name + ". Even if you aren't.", Style.ITEM);
	}

	private void retrieveFromInn(String wanted)
	{
		if (!this.character.innRoomAccess)
		{
			Typewriter.Type("\"Rent the room first, " + this.character.name
					+ ". Two gold, your lifetime. What's stored stays stored until then.\"",
					Style.WARNING);
			return;
		}
		List<Item> stored = new ArrayList<>();
		for (String name : town().innStorage)
		{
			stored.add(Items.byName(name));
		}
		Items.Match match = Items.matchIn(stored, wanted);
		if (match.item == null)
		{
			Typewriter.Type(match.ambiguous.isEmpty()
					? "\"Nothing by that name in the room, " + this.character.name + ".\""
					: "\"Which one, " + this.character.name + "? " + namesOf(match.ambiguous)
							+ " -- be more specific.\"",
					Style.WARNING);
			return;
		}
		town().innStorage.remove(match.item.name);
		this.character.inventory.items.add(match.item.copy());
		Typewriter.Type("Retrieved the " + match.item.name + " from your room.", Style.ITEM);
	}

	private void equipScreen()
	{
		io.clearScreen();
		while (true)
		{
			Exploration.printInventory(this.character);
			Typewriter.Type("[equip <item> / equip <item> off hand / unequip <item> / back]",
					Style.COMMAND);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("back") || text.equals("done") || text.equals("leave") || text.equals("exit"))
			{
				saveCharacter();
				return;
			}
			if (text.startsWith("equip "))
			{
				String wanted = text.substring(6).replaceFirst("^the ", "").trim();
				boolean offHand = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
				if (offHand)
				{
					wanted = wanted.replaceAll(" off ?hand$", "").trim();
				}
				Items.Match match = Items.matchIn(this.character.inventory.items, wanted);
				if (match.item == null)
				{
					Typewriter.Type(match.ambiguous.isEmpty()
							? "You don't have \"" + wanted + "\" in your pack."
							: "Which one? " + namesOf(match.ambiguous) + " -- be more specific.",
							Style.WARNING);
				} else
				{
					String message = this.character.equipItem(match.item, offHand);
					Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")",
							Style.ITEM);
				}
			}
			else if (text.startsWith("unequip "))
			{
				String wanted = text.substring(8).trim();
				Typewriter.Type(this.character.inventory.unequip(wanted), Style.ITEM);
				this.character.recalculateAC();
			} else
			{
				Typewriter.Type("Try: equip shortsword, equip wooden buckler off hand, unequip dagger, back.",
						Style.WARNING);
			}
			saveCharacter();
			if (!pauseAndClear())
			{
				return;
			}
		}
	}

	/**
	 * Age choice: type an age in the race's range, or blank/"random"
	 * to keep the rolled age. Out-of-range and non-numeric answers
	 * reprompt with the range shown. False on EOF.
	 */
	private boolean chooseAge()
	{
		int[] range = Races.ageRange(this.character.race.name);
		while (true)
		{
			Typewriter.Type("\nHow old is your character? " + this.character.race.name
					+ "s here are " + range[0] + " to " + range[1]
					+ " years old. (Leave blank for random age: "
					+ this.character.race.age + ")");
			String input = readLine();
			if (input == null)
			{
				return false;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.isEmpty() || text.equals("random"))
			{
				if (this.character.race.age < range[0] || this.character.race.age > range[1])
				{
					this.character.race.age = Races.rollAge(this.character.race.name);
				}
				return true;
			}
			try
			{
				int age = Integer.parseInt(text);
				if (age >= range[0] && age <= range[1])
				{
					this.character.race.age = age;
					return true;
				}
				Typewriter.Type("Age must be between " + range[0] + " and " + range[1]
						+ " for a " + this.character.race.name + ".", Style.WARNING);
			} catch (NumberFormatException notANumber)
			{
				Typewriter.Type("Please type an age between " + range[0] + " and " + range[1]
						+ ", or leave blank for random.", Style.WARNING);
			}
		}
	}

	// Character creation (original prompts preserved)
	public boolean GenerateCharacter()
	{
		while (true)
		{
			this.character = new Character();

			Typewriter.Type("\nWhat is your character's gender? (Leave blank for random gender)");
			String gender = readLine();
			if (gender == null)
			{
				return false;
			}
			this.character.ChooseGender(gender);

			Typewriter.Type("\nWhat is your character's name? (Leave blank for random name)");
			String name = readLine();
			if (name == null)
			{
				return false;
			}
			this.character.ChooseName(name);

			Typewriter.Type("\nWhat is your character's race? (Leave blank for random race)");
			Typewriter.Type(Races.RACES.toString());
			String race = readLine();
			if (race == null)
			{
				return false;
			}
			this.character.ChooseRace(race);
			this.character.AddRacialStats(this.character.race);
			if (!chooseAge())
			{
				return false;
			}

			String raceName = this.character.race.name.toLowerCase();
			if (raceName.equals("human") || raceName.equals("half-elf") || raceName.equals("half elf"))
			{
				Typewriter.Type("\nAs a " + this.character.race.name
						+ " you get a language selection. What language would you like? (Leave blank for random language)");
				Typewriter.Type(Languages.LANGUAGES.toString());
				Typewriter.Type("(Please keep in mind that you already speak: " + this.character.race.languages + ")");
				String language = readLine();
				if (language == null)
				{
					return false;
				}
				this.character.AddLanguage(language);
			}

			if (raceName.equals("half-elf") || raceName.equals("half elf"))
			{
				Typewriter.Type("\nAs a " + this.character.race.name
						+ " you get a +1 to two ability scores. Which two would you like? (Leave blank for random selection)");
				Typewriter.Type(this.character.stats.core.STATS.toString());
				Typewriter.Type("(Please separate your choices with a space)");
				String bonusStats = readLine();
				if (bonusStats == null)
				{
					return false;
				}
				this.character.AddBonusStats(bonusStats);
			}

			Typewriter.Type("\nWhat is your character's class? (Leave blank for random class)");
			Typewriter.Type(Classes.CLASSES.toString());
			String characterClass = readLine();
			if (characterClass == null)
			{
				return false;
			}
			this.character.ChooseClass(characterClass);
			this.character.GenerateStats();

			Typewriter.Type("\nWhat is your character's god or goddess? (Leave blank for random god)");
			Typewriter.Type(Gods.GODS.toString());
			String god = readLine();
			if (god == null)
			{
				return false;
			}
			this.character.setGod(god);

			Typewriter.Type("\nWhat is your character's alignment? (Leave blank for random alignment)");
			Typewriter.Type(Alignments.ALIGNMENTS.toString());
			String alignment = readLine();
			if (alignment == null)
			{
				return false;
			}
			this.character.setAlignment(alignment);
			if (this.character.isFallenPaladin())
			{
				// House rule, allowed but named: 5e has no alignment
				// restrictions, but this paladin's oath is broken.
				Typewriter.Type("\nWarning: a Paladin who is not Lawful Good or Lawful "
						+ "Neutral is a Fallen Paladin -- an Oathbreaker. You may proceed; "
						+ "the title, and Erika at the inn, will know.", Style.WARNING);
			}

			RPGGame.clrscr();
			Typewriter.Type("\nCharacter Information:");
			Typewriter.Type(this.character.toString());
			Typewriter.Type("\nStart game with this character?");
			Typewriter.Type("[yes/no]");
			String accept = readLine();
			if (accept == null)
			{
				return false;
			}
			RPGGame.clrscr();
			if (accept.toLowerCase().contains("yes"))
			{
				String loadout = this.character.grantStartingLoadout();
				Typewriter.Type("\n" + loadout);
				Typewriter.Type("Rose the Merchant waits in town if you'd like to spend it first. Elior the Banker and Erika the Innkeeper are there too.");
				saveCharacter();
				return true;
			}
		}
	}


	// ------------------------------------------------------------------
	// Combat test (the original tested loop, preserved)
	// ------------------------------------------------------------------

	public void CombatTest()
	{
		while (true)
		{
			RPGGame.clrscr();
			Typewriter.Type("Combat Test " + RPGGame.VERSION);
			Typewriter.Type("Which enemy would you like to spawn? (or type quit to exit)");
			Typewriter.Type(Enemies.ENEMIES.toString());
			String enemyName = readLine();
			if (enemyName == null)
			{
				return;
			}
			enemyName = enemyName.trim().toLowerCase(Locale.ROOT);
			if (enemyName.equals("quit") || enemyName.equals("exit"))
			{
				return;
			}

			while (!enemyName.equals("kobold") && !enemyName.equals("goblin") && !enemyName.equals("hobgoblin")
					&& !enemyName.equals("gnoll") && !enemyName.equals("treasure chest"))
			{
				Typewriter.Type("\nEnemy type not found. Please try again.\n");
				Typewriter.Type("\nWhich enemy would you like to spawn? (or type quit to exit)");
				Typewriter.Type(Enemies.ENEMIES.toString());
				enemyName = readLine();
				if (enemyName == null)
				{
					return;
				}
				enemyName = enemyName.trim().toLowerCase(Locale.ROOT);
				if (enemyName.equals("quit") || enemyName.equals("exit"))
				{
					return;
				}
			}

			Enemy enemy = null;
			for (Enemy candidate : Enemies.ENEMIES)
			{
				if (candidate.name.toLowerCase(Locale.ROOT).equals(enemyName))
				{
					enemy = candidate.copy();
					enemy.hp = Math.max(1, Rng.roll(candidate.hitDie));
					// One weapon per enemy, here too.
					enemy.actions = new ArrayList<>(List.of(
							candidate.actions.get(Rng.nextInt(candidate.actions.size())).copy()));
				}
			}

			// Test loadout AC under the current armor formula:
			// 10 + Dex + full leather set + iron kite shield.
			int ac = 10 + this.character.stats.core.GetDexterityMod()
					+ com.rohzek.rpg.game.character.Inventory.armorClassBonusOf(
							Items.LEATHER_SET, Items.IRON_KITE);

			RPGGame.clrscr();
			this.character.ac = ac;
			Typewriter.Type("\nCharacter information:");
			Typewriter.Type("Name: " + this.character.name);
			Typewriter.Type("HP: " + this.character.health.current);
			Typewriter.Type("AC: " + this.character.ac);
			Typewriter.Type("Weapon: " + Items.LONGSWORD.name);
			Typewriter.Type("Shield: " + Items.IRON_KITE.name);
			Typewriter.Type("Armor: " + Items.LEATHER_SET + "\n");
			Typewriter.Type("\nEnemy information:");
			Typewriter.Type("Name: " + enemy.name);
			Typewriter.Type("HP: " + enemy.hp);
			Typewriter.Type("AC: " + enemy.ac);
			Typewriter.Type("Actions: " + enemy.actions + "\n");
			if (!pauseAndClear())
			{
				return;
			}
			RPGGame.clrscr();
			Combat.Outcome outcome = new Combat(io, this.character, true).Encounter(enemy);
			if (outcome == Combat.Outcome.DEFEAT || outcome == Combat.Outcome.INPUT_ENDED)
			{
				return;
			}
			this.character.health.Restore(this.character.health.max);
		}
	}
}
