package com.rohzek.rpg.game;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.creation.StatAssignment;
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
import com.rohzek.rpg.game.npc.Dialogue;
import com.rohzek.rpg.game.town.TownConversation;
import com.rohzek.rpg.game.town.TownDialogue;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.game.quest.Quests;
import com.rohzek.rpg.util.DynamicText;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Settings;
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
	 *
	 * Queued input is discarded first: an Enter pressed while the
	 * result (say, NPC dialogue) was still typing must not satisfy
	 * this pause and clear the scene before it is read -- that was
	 * the "talk only refreshes the scene" bug. The pause always
	 * waits for a fresh Enter after the prompt.
	 */
	private boolean pauseAndClear()
	{
		if (!io.interactive())
		{
			return true;
		}
		io.discardQueuedInput();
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
		// The title screen clears immediately; let the welcome be read.
		if (!pauseAndClear())
		{
			return;
		}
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
		printActionOptions("[new / load / manage saves / settings / quit]");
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
			if (SettingsMenu.isSettingsCommand(choice))
			{
				if (!SettingsMenu.open(io, choice))
				{
					return false;
				}
				io.clearScreen();
				Typewriter.Type("\n=== Text Based RPG " + RPGGame.VERSION + " ===", Style.TITLE);
				if (!this.saves.isEmpty())
				{
					Typewriter.Type("Saved characters: " + saveNames());
				}
				printActionOptions("[new / load / manage saves / settings / quit]");
				continue;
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
				printActionOptions("[new / load / manage saves / settings / quit]");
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
				Typewriter.Type("No save by that name. [new / load / manage saves / settings / quit]");
				continue;
			}
			if (loadByName(input.trim()))
			{
				return true;
			}
			Typewriter.Type("Type 'new' to create a character, 'load' to load one, "
					+ "'manage saves' to delete saves, 'settings', or 'quit'.");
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
			printActionOptions("[delete character / clear dungeon / reset town / clear npc registry / back]");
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
				+ "NPC opinions, loot pools, town history, and graveyard memorials all " + "reset -- and any NPC who "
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
				// Welcome-back + notices stay readable before town clears.
				pauseAndClear();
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
			pauseAndClear();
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
				boolean hadNotices = !this.character.loadNotices.isEmpty();
				this.character.loadNotices.clear();
				if (hadNotices)
				{
					pauseAndClear();
				}
				Exploration exploration = new Exploration(io, this.character, run.dungeon,
						run.currentRoomId, run.previousRoomId, run.bossDefeated, run.enteredFrom);
				exploration.setTown(town());
				Exploration.Result result = exploration.run();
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
			printActionOptions("[resume / abandon]");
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
			Typewriter.Type("\nYou emerge into daylight at " + this.character.health.current
					+ "/" + this.character.health.max + " HP -- no free patch-up. "
					+ "Mousey's church (east of the market) heals for a small sum; "
					+ "inn rest restores slots/pool. Loot banked and character saved. "
					+ (town().alive(TownNpc.ROSE) ? "Rose is already eyeing your pack."
							: "The town is quieter than you left it."),
					Style.XP);
			if (shipment && town().alive(TownNpc.ROSE))
			{
				Typewriter.Type("A shipment has arrived at Rose's shop -- new stock on the shelves.",
						Style.ITEM);
			}
			for (String message : Quests.refreshProgress(town(), this.character))
			{
				Typewriter.Type(message, Style.XP);
			}
			printBankInterestNotice();
			// Emerge text stays readable before the town tile clears it.
			pauseAndClear();
			return true;
		case DIED:
			permadeath(" has died in the dungeon.");
			return false;
		default:
			// Quit saved mid-run: back to title, run resumes later.
			return false;
		}
	}

	/**
	 * Elior's interest notice on return to town: the total paid
	 * while delving, shown once and cleared (persisted pending
	 * amount, so death/quit cannot lose or repeat it).
	 */
	private void printBankInterestNotice()
	{
		int pending = town().pendingBankInterestCopper;
		if (pending <= 0)
		{
			return;
		}
		town().pendingBankInterestCopper = 0;
		town().save();
		if (town().alive(TownNpc.ELIOR))
		{
			Typewriter.Type("A note from Elior, in a careful hand: \"Interest on your "
					+ "stored balance while you were below, " + this.character.name
					+ ": +" + Money.describeCopper(pending) + " in exact coins. "
					+ "Balance: " + town().bankBalance.describe()
					+ ". Two percent per floor cleared; the ledger provides.\"",
					Style.CURRENCY);
		} else
		{
			Typewriter.Type("(Bank interest of +" + Money.describeCopper(pending)
					+ " was credited to the stored balance while you were below. "
					+ "Balance: " + town().bankBalance.describe() + ".)",
					Style.CURRENCY);
		}
	}

	private void permadeath(String fate)
	{
		String name = this.character.name;
		// Active quests return to the board uncompleted; what the
		// dead carried becomes Skye's buyback stock (quest items
		// excluded). Bank and inn storage are never touched.
		Quests.onDeath(town(), name);
		town().stockSkyeFromDeath(this.character);
		// The town persists: it remembers the death, and everything
		// stored with Elior and Erika stays stored.
		town().noteDeath(name);
		String cause = this.character.deathCause == null
				|| this.character.deathCause.isBlank() ? fate.trim()
						: "Killed by " + this.character.deathCause + ".";
		town().addMemorial(name, "Level " + this.character.level + " "
				+ (this.character.race == null ? "" : this.character.race.name + " ")
				+ this.character.className() + ". " + cause + " Deepest floor "
				+ Math.max(1, this.character.deepestFloor) + ", "
				+ this.character.bossesBeaten + " boss"
				+ (this.character.bossesBeaten == 1 ? "" : "es") + " beaten.");
		town().save();
		RunSave.deleteCharacterAndRun(name);
		this.saves.removeIf(save -> save.getFileName().toString()
				.equals(RunSave.charFile(name).getFileName().toString()));
		Typewriter.Type("\n*** GAME OVER ***", Style.ENEMY);
		Typewriter.Type(name + fate);
		if (this.character.deathCause != null && !this.character.deathCause.isBlank())
		{
			Typewriter.Type("Killed by " + this.character.deathCause + ".");
		}
		Typewriter.Type(name + " was level " + this.character.level + ", reached floor "
				+ Math.max(1, this.character.deepestFloor) + ", and beat "
				+ this.character.bossesBeaten + " boss"
				+ (this.character.bossesBeaten == 1 ? "" : "es") + ".");
		Typewriter.Type("Death is permanent: the character is gone. " + name
				+ " is buried in the " + town().name
				+ " church graveyard, under a fresh stone."
				+ (town().alive(TownNpc.SKYE)
						? " Skye recovered what " + name + " carried; it is on their "
								+ "blanket at the gate, at a markup, for whoever comes next."
						: " Everything they carried is gone with them."));
		// Let them read it. Interactive only -- piped/scripted input
		// skips like every other pause, and this is the single pause
		// on every death path (combat returns straight here).
		pauseAndClear();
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
		return TownMap.byId(this.character.townTile);
	}

	/** Print an action-options list unless the front end opts out (web buttons). */
	private void printActionOptions(String options)
	{
		if (io.printsActionOptions())
		{
			Typewriter.Type(options, Style.COMMAND);
		}
	}

	/** Description state for a tile: who/what is here right now. */
	private Descriptions.TownState townDescriptionState(TownMap.Tile tile)
	{
		String catLine = Quests.catLine(town(), this.character, tile.id);
		if (catLine != null)
		{
			Typewriter.Type(catLine, Style.NPC);
		}
		Town.LootPool pool = town().lootPools.get(tile.id);
		return new Descriptions.TownState(town().name, tile.id,
				tile.npc == null ? null : tile.npc.name,
				tile.npc != null && town().alive(tile.npc),
				town().lampHere(tile.id), town().lampMood,
				pool == null ? "none" : pool.isEmpty() ? "empty" : "present",
				tile.feature);
	}

	/**
	 * Context choices for web popups: examinables, the tile NPC
	 * (and Lamp), unclaimed loot, and known spells. No-op on the
	 * console (GameIO default).
	 */
	private void emitTownContext(TownMap.Tile tile)
	{
		List<GameIO.ContextChoice> choices = new ArrayList<>();
		for (Examine.Target target : townExaminables(tile))
		{
			choices.add(new GameIO.ContextChoice("examinable", target.name(),
					"examine " + target.name().toLowerCase(Locale.ROOT), null));
		}
		if (tile.npc != null && town().alive(tile.npc))
		{
			choices.add(new GameIO.ContextChoice("npc", tile.npc.fullName(),
					"talk", Town.opinionLabel(town().opinion(tile.npc))));
		}
		if (town().lampHere(tile.id))
		{
			choices.add(new GameIO.ContextChoice("npc", TownNpc.LAMP.fullName(),
					"talk", Town.opinionLabel(town().opinion(TownNpc.LAMP))));
		}
		Town.LootPool pool = town().lootPools.get(tile.id);
		if (pool != null)
		{
			for (String item : pool.items)
			{
				choices.add(new GameIO.ContextChoice("item", item,
						"take " + item.toLowerCase(Locale.ROOT), "unclaimed here"));
			}
			if (!pool.coins.isEmpty())
			{
				choices.add(new GameIO.ContextChoice("item", "coins", "take coins",
						pool.coins.describe()));
			}
		}
		for (String spell : this.character.knownSpells)
		{
			choices.add(new GameIO.ContextChoice("spell", spell,
					"cast " + spell.toLowerCase(Locale.ROOT), null));
		}
		// Skye at the gate: person + buyback rows (kind "buyback",
		// command is the typed 'buy <item>').
		if (town().skyeHere(tile.id))
		{
			choices.add(new GameIO.ContextChoice("npc", TownNpc.SKYE.fullName(),
					"talk to skye", Town.opinionLabel(town().opinion(TownNpc.SKYE))));
			for (Map.Entry<String, Integer> entry : town().skyeStockGrouped().entrySet())
			{
				Item item = Items.byName(entry.getKey());
				if (item != null)
				{
					List<String> sources = town().skyeStockSourcesFor(item.name);
					choices.add(new GameIO.ContextChoice("buyback",
							item.name + (entry.getValue() > 1
									? " x" + entry.getValue() : ""),
							"buy " + item.name.toLowerCase(Locale.ROOT),
							(town().skyeEffectivePriceCopper(item) == 0 ? "FREE" : Money.describeCopper(town().skyePriceCopper(item)) + " each")
									+ (sources.isEmpty() ? ""
											: " -- recovered from "
													+ String.join(", ", sources))));
				}
			}
		}
		// Bounty board + quest journal (kind "quest"): postings at
		// the gate accept by number; completed quests turn in at
		// their giver; the log is reachable everywhere.
		Quests.refreshProgress(town(), this.character);
		if ("gate".equals(tile.id))
		{
			Quests.ensureBoard(town());
			for (int i = 0; i < town().questBoard.size(); i++)
			{
				Quests.Quest quest = town().questBoard.get(i);
				choices.add(new GameIO.ContextChoice("quest",
						quest.title + " (" + quest.giver + ")",
						"accept " + (i + 1),
						quest.progressText() + "; reward "
								+ Money.describeCopper(quest.rewardCopper)));
			}
		}
		for (Quests.Quest quest : town().activeQuests)
		{
			if (quest.complete() && quest.acceptedBy.equals(this.character.name)
					&& questGiverHere(quest, tile))
			{
				choices.add(new GameIO.ContextChoice("quest",
						"Turn in: " + quest.title,
						"turn in " + quest.title.toLowerCase(Locale.ROOT),
						"to " + quest.giver));
			}
		}
		if (Quests.catHere(town(), this.character, tile.id))
		{
			Quests.Quest catQuest = Quests.catQuest(town(), this.character);
			choices.add(new GameIO.ContextChoice("quest",
					"Coax " + catQuest.target + " the cat", "coax cat",
					catQuest.catColor + ", answers to nothing"));
		}
		choices.add(new GameIO.ContextChoice("quest", "Quest log", "quests",
				town().activeQuests.size() + " active"));
		io.setContextChoices(choices);
	}

	/** Is this quest's giver standing on this tile (Lamp/Skye rules)? */
	private boolean questGiverHere(Quests.Quest quest, TownMap.Tile tile)
	{
		TownNpc giver = quest.giverNpc();
		if (giver == null)
		{
			return "gate".equals(tile.id);
		}
		if (!town().alive(giver))
		{
			return "gate".equals(tile.id); // Board pays out for the dead.
		}
		if (giver == TownNpc.LAMP)
		{
			return town().lampHere(tile.id);
		}
		if (giver == TownNpc.SKYE)
		{
			return town().skyeHere(tile.id);
		}
		return tile.npc == giver;
	}

	/**
	 * Describe a town tile at its dynamic-text tier: first visit at
	 * base speed, repeat visits faster, looked-around/examined
	 * tiles fastest (the expanded description is the big one).
	 * Familiarity is per character on the .char save.
	 */
	private void describeTile(TownMap.Tile tile, com.rohzek.rpg.game.dungeon.Direction enteredFrom,
			boolean full)
	{
		DynamicText.Tier tier = DynamicText.townTier(
				this.character.visitedTiles.contains(tile.id),
				this.character.lookedTiles.contains(tile.id),
				this.character.examinedTiles.contains(tile.id));
		if (!this.character.visitedTiles.contains(tile.id))
		{
			this.character.visitedTiles.add(tile.id);
			saveCharacter();
		}
		Typewriter.pushDelay(DynamicText.delayMs(tier));
		try
		{
			describeTileBody(tile, enteredFrom, full);
		} finally
		{
			Typewriter.popDelay();
		}
	}

	private void describeTileBody(TownMap.Tile tile,
			com.rohzek.rpg.game.dungeon.Direction enteredFrom, boolean full)
	{
		if (tile == TownMap.INN_ROOM)
		{
			describeInnRoom(full);
			return;
		}
		io.setTitle("RPG " + RPGGame.VERSION + " -- " + town.name + ": " + tile.name + " -- "
				+ this.character.name + " HP: " + this.character.health.current + "/"
				+ this.character.health.max);
		Typewriter.Type("\n=== " + tile.name + " -- " + town.name + " ===", Style.TITLE);
		Descriptions.TownState descriptionState = townDescriptionState(tile);
		Typewriter.Type(tile.describe(town()) + " "
				+ Descriptions.townConcise(descriptionState));
		if (full || this.character.lookedTiles.contains(tile.id))
		{
			Typewriter.Type(tile.describeLook(town()) + " "
					+ Descriptions.townLook(descriptionState));
			if (tile.id.equals("graveyard") && town().newestMemorial() != null)
			{
				Typewriter.Type("The newest stone is fresh: "
						+ town().newestMemorial().name() + ". "
						+ town().newestMemorial().epitaph(), Style.NPC);
			}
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
		if (town().lampHere(tile.id))
		{
			Typewriter.Type(town().lampPresenceLine(), Style.NPC);
		}
		if (town().skyeHere(tile.id))
		{
			Typewriter.Type("Skye the Recovery Broker keeps a blanket stall by the stairs"
					+ (town().skyeStock.isEmpty() ? " -- bare just now."
							: " -- " + town().skyeStock.size()
									+ " recovered item(s) on it, priced at a markup.")
					+ " Opinion of you: " + Town.opinionLabel(town().opinion(TownNpc.SKYE))
					+ ". ('buyback' to browse, 'talk to Skye' to talk.)", Style.NPC);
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
		// Exits in chat only when the map is hidden; the map panel /
		// ASCII map carries them otherwise.
		if (!Settings.showMap)
		{
			Typewriter.Type("Exits: " + String.join(", ", exits) + ".", Style.EXIT);
		}
		if (io.printsCharacterHeader())
		{
			Typewriter.Type(this.character.name + " -- HP " + this.character.health.current + "/"
					+ this.character.health.max + ", AC " + this.character.recalculateAC()
					+ ", purse " + Money.describe(this.character.inventory));
		}
		List<String> actions = new ArrayList<>();
		actions.add("walk <direction>");
		if (enteredFrom != null)
		{
			actions.add("back");
		}
		actions.add("look around");
		actions.add("examine <thing>");
		if (tile.npc == TownNpc.ROSE && town().alive(TownNpc.ROSE))
		{
			actions.add("shop");
			actions.add("talk");
		}
		if (tile.npc == TownNpc.ELIOR && town().alive(TownNpc.ELIOR))
		{
			actions.add("bank");
			if (!this.character.bankAccess)
			{
				actions.add("open account");
			} else
			{
				actions.add("deposit all");
				actions.add("withdraw all");
			}
			actions.add("convert all");
			actions.add("talk");
		}
		if (tile.npc == TownNpc.ERIKA && town().alive(TownNpc.ERIKA))
		{
			actions.add("inn");
			actions.add("enter room");
			actions.add("rest");
			actions.add("talk");
		}
		if (tile == TownMap.INN && !town().alive(TownNpc.ERIKA))
		{
			// The room door is still here: paid access enters even
			// with Erika gone; without access it explains the lock.
			actions.add("enter room");
		}
		if (tile.npc == TownNpc.ALI && town().alive(TownNpc.ALI))
		{
			actions.add("spells");
			actions.add("talk");
		}
		if (tile.npc == TownNpc.MOUSEY && town().alive(TownNpc.MOUSEY))
		{
			actions.add("church");
			actions.add("heal");
			actions.add("talk");
		}
		if (town().lampHere(tile.id))
		{
			if (!actions.contains("talk"))
			{
				actions.add("talk");
			}
			actions.add("give coin");
		}
		if (tile.feature != null)
		{
			actions.add(tile.feature.equals("well") ? "drink" : "read " + tile.feature);
		}
		if ("gate".equals(tile.id))
		{
			actions.add("accept <posting>");
			if (town().skyeHere(tile.id))
			{
				actions.add("buyback");
				actions.add("talk to Skye");
			}
		}
		if (tile.npc == TownNpc.MOUSEY && town().alive(TownNpc.MOUSEY))
		{
			actions.add("donate <coins>");
		}
		if ((tile.npc != null && town().alive(tile.npc)) || town().lampHere(tile.id)
				|| town().skyeHere(tile.id))
		{
			actions.add("tip");
		}
		if (Quests.catHere(town(), this.character, tile.id))
		{
			actions.add("coax cat");
		}
		actions.add("quests");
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
		printActionOptions("[" + String.join(" / ", actions) + "]");
		printTownMapIfShown();
		emitTownContext(tile);
	}

	/** ASCII discovered-places map under the scene, while show_map is on. */
	private void printTownMapIfShown()
	{
		if (Settings.showMap)
		{
			Typewriter.TypeInstant(MapView.ascii(MapView.town(town().name,
					this.character.visitedTiles, this.character.townTile)),
					Style.EXIT);
		}
	}

	/**
	 * The rented room upstairs, its own tile. No inn services, no
	 * Erika, no Lamp: stored items and pack side by side, and the
	 * way back downstairs.
	 */
	private void describeInnRoom(boolean full)
	{
		TownMap.Tile tile = TownMap.INN_ROOM;
		io.setTitle("RPG " + RPGGame.VERSION + " -- " + town().name + ": " + tile.name
				+ " -- " + this.character.name + " HP: " + this.character.health.current
				+ "/" + this.character.health.max);
		Typewriter.Type("\n=== " + tile.name + " -- " + town().name + " ===", Style.TITLE);
		Descriptions.TownState descriptionState = townDescriptionState(tile);
		Typewriter.Type(tile.describe(town()) + " "
				+ Descriptions.townConcise(descriptionState));
		if (full || this.character.lookedTiles.contains(tile.id))
		{
			Typewriter.Type(tile.describeLook(town()) + " "
					+ Descriptions.townLook(descriptionState));
		}
		Typewriter.TypeInstant("Stored in the chest: "
				+ (town().innStorage.isEmpty() ? "nothing yet"
						: String.join(", ", town().innStorage)) + ".", Style.ITEM);
		List<String> pack = new ArrayList<>();
		for (Item item : this.character.inventory.items)
		{
			pack.add(item.name);
		}
		Typewriter.TypeInstant("In your pack: "
				+ (pack.isEmpty() ? "nothing" : String.join(", ", pack)) + ".",
				Style.ITEM);
		if (!Settings.showMap)
		{
			Typewriter.Type("Exits: south to Erika's Inn (downstairs, the way back).",
					Style.EXIT);
		}
		if (io.printsCharacterHeader())
		{
			Typewriter.Type(this.character.name + " -- HP " + this.character.health.current
					+ "/" + this.character.health.max + ", AC "
					+ this.character.recalculateAC() + ", purse "
					+ Money.describe(this.character.inventory));
		}
		printActionOptions("[store <item> / retrieve <item> / inventory / equip / rest / "
				+ "look around / examine <thing> / back / save and quit]");
		printTownMapIfShown();
		// Context: examinables plus chest/pack items for popups.
		List<GameIO.ContextChoice> choices = new ArrayList<>();
		for (Examine.Target target : townExaminables(tile))
		{
			choices.add(new GameIO.ContextChoice("examinable", target.name(),
					"examine " + target.name().toLowerCase(Locale.ROOT), null));
		}
		for (String stored : town().innStorage)
		{
			choices.add(new GameIO.ContextChoice("item", stored,
					"retrieve " + stored.toLowerCase(Locale.ROOT), "in the chest"));
		}
		for (Item item : this.character.inventory.items)
		{
			choices.add(new GameIO.ContextChoice("item", item.name,
					"store " + item.name.toLowerCase(Locale.ROOT), "in your pack"));
		}
		io.setContextChoices(choices);
	}


	/** "examine X" / "x X" / "look at X" / "look X"; null if not examine. */
	private String examineArgument(String choice)
	{
		if (choice.startsWith("examine "))
		{
			return choice.substring("examine ".length()).trim();
		}
		if (choice.startsWith("x "))
		{
			return choice.substring(2).trim();
		}
		if (choice.startsWith("look at "))
		{
			return choice.substring("look at ".length()).trim();
		}
		if (choice.startsWith("look ") && !choice.equals("look around"))
		{
			return choice.substring("look ".length()).trim();
		}
		return null;
	}

	private void examineTown(TownMap.Tile tile, String query)
	{
		List<Examine.Target> targets = townExaminables(tile);
		Examine.Result result = Examine.match(targets, query);
		switch (result.kind())
		{
		case FOUND -> {
			Typewriter.Type("\n" + result.target().text()
					+ Descriptions.examineDetail(town().name + "|" + tile.id,
							result.target().name(), result.target().text()));
			// Examining something makes the tile familiar:
			// its description types fastest from now on.
			if (!this.character.examinedTiles.contains(tile.id))
			{
				this.character.examinedTiles.add(tile.id);
				saveCharacter();
			}
		}
		case AMBIGUOUS -> {
			List<String> names = new ArrayList<>();
			for (Examine.Target candidate : result.candidates())
			{
				names.add(candidate.name());
			}
			Typewriter.Type("Which do you mean: " + String.join(", ", names)
					+ "? Examine one by its fuller name.", Style.WARNING);
		}
		default -> {
			List<String> names = new ArrayList<>();
			for (Examine.Target target : targets)
			{
				names.add(target.name());
			}
			Typewriter.Type("You don't see \"" + query + "\" here. Try 'look around', "
					+ "or examine: " + String.join(", ", names) + ".", Style.WARNING);
		}
		}
	}

	/** Everything examinable on a town tile, dynamic bits current. */
	private List<Examine.Target> townExaminables(TownMap.Tile tile)
	{
		List<Examine.Target> targets = new ArrayList<>();
		boolean npcAlive = tile.npc != null && town().alive(tile.npc);
		boolean npcDead = tile.npc != null && !npcAlive;
		switch (tile.id)
		{
		case "inn-room" -> {
			targets.add(new Examine.Target("bed", List.of("cot"),
					"A narrow, honest bed. 'rest' here restores spell slots, Lay on "
					+ "Hands, and features -- wounds are still Mousey's department."));
			targets.add(new Examine.Target("chest",
					List.of("storage", "stored items", "trunk"),
					"The storage chest. Stored there: "
					+ (town().innStorage.isEmpty() ? "nothing yet"
							: String.join(", ", town().innStorage))
					+ ". 'store <item>' and 'retrieve <item>' move things "
					+ "between chest and pack. What stays here outlives you."));
			targets.add(new Examine.Target("door", List.of("stairs", "downstairs"),
					"The door down to the common room. 'back' or 'leave' "
					+ "returns to the inn tile; Erika and the inn services "
					+ "are downstairs, never up here."));
			targets.add(new Examine.Target("window", List.of("windows"),
					"A small window over North Street: flower boxes, crooked "
					+ "chimneys, and the dog asleep in the road."));
		}
		case "shop" -> {
			targets.add(new Examine.Target("Rose's shop",
					List.of("shop", "store", "general store", "building"),
					npcDead ? "Rose's general store stands abandoned: shelves picked over, "
							+ "counter bare, no merchant anymore. The sign has fallen face-down."
							: "Rose's general store -- adventuring supplies for people who "
							+ "go downstairs professionally: weapons, armor, shields, and "
							+ "potions, all finite stock. When something sells, it's gone."));
			targets.add(new Examine.Target("sign", List.of("shop sign"),
					npcDead ? "The fallen sign reads, in cheerful paint: ROSE'S -- "
							+ "WEAPONS, ARMOR, POTIONS. NO CREDIT. NO REFUNDS. NO EXCEPTIONS."
							: "A hand-painted sign: ROSE'S -- WEAPONS, ARMOR, POTIONS. "
							+ "NO CREDIT. NO REFUNDS. NO EXCEPTIONS."));
			targets.add(new Examine.Target("window", List.of("window display", "display"),
					npcDead ? "The window display is empty but for dust outlines where "
							+ "the good stock used to sit."
							: "In the window, Rose's current highlights: " + stockHighlights()
							+ ". She rotates them like she rotates opinions."));
			for (String item : town().stockNames())
			{
				targets.add(new Examine.Target(item, List.of(),
						item + " " + town().stockNotation(item) + " on Rose's shelves. "
						+ "Finite, like everything here. 'shop' to buy."));
			}
		}
		case "spell-shop" -> {
			targets.add(new Examine.Target("Ali's spell shop",
					List.of("spell shop", "shop", "building"),
					npcDead ? "Ali's spell shop stands abandoned, pigeonholes empty. "
							+ "No one left to teach the words."
							: "Ali's spell shop: scrolls and tomes, spells taught permanently "
							+ "for coin to casters whose class and level allow. Narrow, tall, "
							+ "smelling of ozone and old paper."));
			targets.add(new Examine.Target("sign", List.of("shop sign"),
					"A sign in precise lettering: ALI -- SPELLS TAUGHT. SCROLLS SOLD. "
					+ "NO REFUNDS ON EXPLOSIONS."));
			targets.add(new Examine.Target("tomes", List.of("tome", "scrolls", "scroll", "books", "window"),
					npcDead ? "Empty pigeonholes and a smell of old paper. The tomes are gone."
							: "Scrolls in pigeonholes, catalogued by school and by trouble. "
							+ "Currently teachable: " + aliHighlights() + ". 'spells' to learn."));
		}
		case "bank" -> {
			targets.add(new Examine.Target("Elior's bank", List.of("bank", "building"),
					npcDead ? "The bank stands abandoned, great door hanging open, dust "
							+ "on the ledger. No one keeps the town's money now."
							: "Elior's bank: deposits and withdrawals for account holders, "
							+ "and exact coin conversion for anyone. Squat stone, door like a shield."));
			targets.add(new Examine.Target("sign", List.of("bank sign"),
					"A painted sign: ELIOR'S BANK -- DEPOSITS, WITHDRAWALS, CONVERSION. "
					+ "EVERY COIN ACCOUNTED FOR TWICE."));
			targets.add(new Examine.Target("vault door", List.of("vault", "door"),
					npcDead ? "The vault door hangs open on a heavy, empty room."
							: "The vault door is iron-banded and smug about it. Elior opens "
							+ "it the way other people blink: without thinking, and often."));
			targets.add(new Examine.Target("ledger", List.of("book"),
					"Elior's ledger: a page for every name the town has ever known, "
					+ "including several that never opened an account."));
			targets.add(new Examine.Target("window", List.of("windows"),
					"Barred windows, thick glass. The bank does not trust the street, "
					+ "and says so architecturally."));
		}
		case "inn" -> {
			targets.add(new Examine.Target("Erika's inn", List.of("inn", "building"),
					npcDead ? "The inn stands abandoned, hearth cold, sign creaking. "
							+ "No one rents the room upstairs anymore."
							: "Erika's inn: a warm common room, long rest for the weary, and "
							+ "a room upstairs where adventurers store what they can't bear "
							+ "to lose -- it outlives them, if it comes to that."));
			targets.add(new Examine.Target("sign", List.of("inn sign"),
					"The sign just says INN, as if daring you to argue."));
			targets.add(new Examine.Target("hearth", List.of("fireplace", "fire"),
					npcDead ? "The hearth is cold ash and older ash."
							: "A generous hearth, stew-scented and woodsmoke-warm. "
							+ "Resting here restores spells and pools; wounds are Mousey's department."));
			targets.add(new Examine.Target("room door",
					List.of("door", "upstairs", "room", "stairs"),
					npcDead ? (this.character.innRoomAccess
							? "The door to your room upstairs. You paid for it; "
									+ "it still opens for you. 'enter room'."
							: "The door to the room upstairs, locked. No one is "
									+ "left to rent it to you, and whatever was "
									+ "stored there was left here in the common room.")
							: "The door to the room upstairs: two gold a lifetime, "
									+ "storage that outlives guests. 'enter room'."));
			targets.add(new Examine.Target("guest book", List.of("book"),
					"A guest book full of names in many handwritings. Some names appear "
					+ "more than once, in different hands. Erika doesn't comment."));
			targets.add(new Examine.Target("window", List.of("windows"),
					npcDead ? "Dark windows. No warm light anymore."
							: "Warm light, condensation, the silhouettes of people being "
							+ "temporarily safe."));
		}
		case "church" -> {
			targets.add(new Examine.Target("the church", List.of("church", "building"),
					npcDead ? "The church stands abandoned and cold. No Mousey, no "
							+ "church healing."
							: "A small stone church. Mousey the Cleric heals wounds here "
							+ "for a small sum -- the dungeon doesn't patch you up for free."));
			targets.add(new Examine.Target("altar", List.of(),
					"A plain altar, candles, and a donation box. The candles are lit "
					+ "for delvers, mostly. Some have been burning a long time."));
			targets.add(new Examine.Target("window", List.of("windows", "stained glass"),
					"Warm stained glass: a hero descending stairs, halo optional, "
					+ "torch mandatory."));
			targets.add(new Examine.Target("sign", List.of("church sign"),
					"A small sign: HEALING INSIDE. SMALL SUM. NO JUDGMENT."));
			targets.add(new Examine.Target("side gate", List.of("gate", "graveyard gate"),
					"An iron side gate north into the church graveyard, where "
					+ town().name + " buries its delvers. 'walk north' through it."));
		}
		case "gate" -> {
			targets.add(new Examine.Target("gate", List.of("town gate"),
					"More symbol than defense. The sign over it reads WELCOME TO "
					+ town().name + ", in letters repainted often enough to have strata."));
			targets.add(new Examine.Target("dungeon entrance",
					List.of("entrance", "stairs", "stair", "dungeon"),
					"A staircase going down into the dark, sealed by old stone and older "
					+ "warnings. 'enter dungeon' when you're ready. Leaving needs a dead boss."));
			targets.add(new Examine.Target("notice board", List.of("board", "notices"),
					"Bounty postings from everyone in " + town().name
					+ ", lost cats, and names crossed out in a careful hand. "
					+ "'read notice board' for the current crop; 'accept <number>' to take work."));
			if (town().skyeHere(tile.id))
			{
				targets.add(new Examine.Target(TownNpc.SKYE.fullName(),
						List.of("Skye", "broker", "recovery broker"),
						TownNpc.SKYE.sheet(town().state(TownNpc.SKYE).currentHp,
								town().opinion(TownNpc.SKYE))));
				targets.add(new Examine.Target("blanket", List.of("stall", "buyback"),
						town().skyeStock.isEmpty()
								? "Skye's blanket, bare just now. A new run restocks their one potion."
								: "On Skye's blanket: " + town().skyeStockSummary()
									+ ". Finite as everything here; 'buyback' to browse."));
			}
			targets.add(new Examine.Target("sign", List.of("welcome sign"),
					"WELCOME TO " + town().name + ". Underneath, smaller: MIND THE STAIRS."));
		}
		case "well" -> targets.add(new Examine.Target("well", List.of("bucket", "rope"),
				"Rope, bucket, and a rim polished by a thousand hands. Coins glint at "
				+ "the bottom -- wishes, mostly copper, one suspicious electrum. "
				+ "Initials carved into the rim, same handwriting, different ages."));
		case "graveyard" -> {
			List<String> stoneNames = new ArrayList<>();
			for (Town.Gravestone stone : town().gravestones)
			{
				stoneNames.add(stone.name() + (stone.memorial() ? " (fresh)" : ""));
			}
			targets.add(new Examine.Target("gravestones",
					List.of("gravestone", "stones", "graves", "markers"),
					"Stones here: " + String.join(", ", stoneNames)
					+ ". Examine one by name to read its epitaph. Someone leaves "
					+ "flowers. Someone always leaves flowers."));
			for (Town.Gravestone stone : town().gravestones)
			{
				targets.add(new Examine.Target(stone.name(),
						List.of(stone.name().split(" ")[0], "stone"),
						stone.name() + ". " + stone.epitaph()));
			}
			targets.add(new Examine.Target("side gate", List.of("gate", "church gate"),
					"The iron side gate back south into the church. The graveyard "
					+ "has no other way in or out."));
		}
		case "square" -> {
			targets.add(new Examine.Target("fountain", List.of("statue"),
					"A fountain that mostly works, and a hero statue whose name has "
					+ "worn off the plaque. The pigeons know. They aren't telling."));
			targets.add(new Examine.Target("benches", List.of("bench"),
					"Benches positioned for optimal people-watching. The town square "
					+ "runs on it."));
		}
		case "market" -> targets.add(new Examine.Target("market stalls",
				List.of("stalls", "stall", "crates", "scale"),
				"Shuttered stalls, empty crates, a scale with one pan missing, price "
				+ "tags from seasons past. Whoever runs these, it isn't anyone you've met."));
		case "alley" -> {
			targets.add(new Examine.Target("crates", List.of("crate", "barrel", "rain barrel"),
					"Crates and a rain barrel. The walls are scratched with tallies -- "
					+ "someone counting something, or someone."));
			targets.add(new Examine.Target("cat", List.of(),
					"A cat that watches you with professional interest. It has seen "
					+ "characters come and go. It remains."));
		}
		case "north-street" -> targets.add(new Examine.Target("dog", List.of(),
				"A dog asleep in the exact middle of the street, traffic be damned. "
				+ "Flower boxes and crooked chimneys keep watch over it."));
		case "south-street" -> targets.add(new Examine.Target("hopscotch",
				List.of("chalk", "grid", "laundry"),
				"A chalked hopscotch grid, and beside it, thinking better of it, a "
				+ "chalked warning sign. Laundry hangs overhead like flags."));
		default -> {
		}
		}
		if (tile.npc != null)
		{
			String first = tile.npc.name;
			targets.add(new Examine.Target(tile.npc.fullName(),
					List.of(first, tile.npc.title.replace("the ", "")),
					npcAlive ? tile.npc.sheet(town().state(tile.npc).currentHp, town().opinion(tile.npc))
							: first + " is gone. The building remembers; the town does too."));
		}
		if (town().lampHere(tile.id))
		{
			targets.add(new Examine.Target(TownNpc.LAMP.fullName(),
					List.of("Lamp", "drunk", "bard"),
					TownNpc.LAMP.sheet(town().state(TownNpc.LAMP).currentHp,
							town().opinion(TownNpc.LAMP))));
		}
		Town.LootPool pool = town().lootPools.get(tile.id);
		if (pool != null)
		{
			for (String item : pool.items)
			{
				targets.add(new Examine.Target(item, List.of("loot"),
						item + ", lying here unclaimed. 'take " + item.toLowerCase(Locale.ROOT)
						+ "' to claim it."));
			}
			if (!pool.coins.isEmpty())
			{
				targets.add(new Examine.Target("coins", List.of("coin", "loot"),
						pool.coins.describe() + " in coins, unclaimed. 'take coins'."));
			}
		}
		for (Map.Entry<com.rohzek.rpg.game.dungeon.Direction, TownMap.Tile> exit
				: TownMap.exits(tile).entrySet())
		{
			targets.add(new Examine.Target(exit.getKey().label + " exit",
					List.of(exit.getKey().label, "door", "exit"),
					"To the " + exit.getKey().label + ": " + exit.getValue().name + "."));
		}
		return targets;
	}

	private String stockHighlights()
	{
		List<String> names = town().stockNames();
		if (names.isEmpty())
		{
			return "bare shelves (Rose is sold out of everything)";
		}
		List<String> highlights = new ArrayList<>();
		for (String name : names.subList(0, Math.min(4, names.size())))
		{
			highlights.add(name + " " + town().stockNotation(name));
		}
		return String.join(", ", highlights);
	}

	private String aliHighlights()
	{
		List<String> spells = new ArrayList<>();
		for (Map.Entry<String, Integer> entry : town().aliStock.entrySet())
		{
			if (entry.getValue() > 0)
			{
				spells.add(entry.getKey());
			}
		}
		return spells.isEmpty() ? "nothing right now" : String.join(", ",
				spells.subList(0, Math.min(5, spells.size())));
	}

	private void townLoop()
	{
		if (!this.greetedCharacter.equals(this.character.name))
		{
			this.greetedCharacter = this.character.name;
			this.knownFace = town().noteCharacterSeen(this.character.name);
			if (this.knownFace && town().bankAccountOpen
					&& !this.character.bankAccess)
			{
				// Migration: faces Elior already knew when access was
				// once-ever keep their access; new faces pay 5 gp.
				this.character.bankAccess = true;
			}
			if (!this.knownFace && this.character.isFallenPaladin()
					&& town().alive(TownNpc.ERIKA))
			{
				// Erika is Lawful Good. She can tell, and it costs you.
				town().adjustOpinion(TownNpc.ERIKA, -5);
			}
			printBankInterestNotice();
			boolean shipmentNote = town().noteBossesBeaten(this.character.bossesBeaten)
					&& town().alive(TownNpc.ROSE);
			if (shipmentNote)
			{
				Typewriter.Type("A shipment has arrived at Rose's shop since the last boss fell.",
						Style.ITEM);
			}
			town().save();
			if (shipmentNote)
			{
				pauseAndClear();
			}
		}
		// Never spawn inside a dead NPC's building -- but walking into
		// one deliberately (abandoned text, loot pool) is fine.
		TownMap.Tile spawn = currentTile();
		if (spawn.npc != null && !town().alive(spawn.npc))
		{
			this.character.townTile = TownMap.GATE.id;
		}
		// Saved inside the inn room: resume there while access is
		// paid (even if Erika has since died -- the room is yours).
		// Without access the save cannot be honored; wake downstairs.
		// Old saves have no "inn-room" town_tile and never land here.
		if (currentTile() == TownMap.INN_ROOM && !this.character.innRoomAccess)
		{
			this.character.townTile = TownMap.INN.id;
		}
		com.rohzek.rpg.game.dungeon.Direction enteredFrom =
				currentTile() == TownMap.INN_ROOM
						? com.rohzek.rpg.game.dungeon.Direction.SOUTH : null;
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

			if (SettingsMenu.isSettingsCommand(choice))
			{
				if (!SettingsMenu.open(io, choice))
				{
					saveCharacter();
					town().save();
					return;
				}
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}

			// Inside the inn room: its own command set. No inn
			// services, no Erika, no Lamp, no steal/attack.
			if (tile == TownMap.INN_ROOM)
			{
				int roomResult = handleInnRoomCommand(choice, enteredFrom);
				if (roomResult == 2)
				{
					return;
				}
				if (roomResult == 1)
				{
					enteredFrom = null;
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

			// Movement: walk/go/move <dir>, a bare direction, or
			// back/go back/return/leave for the way you came.
			// (Service menus keep their own leave/back = exit menu;
			// this is free exploration only.)
			boolean goBack = choice.equals("back") || choice.equals("go back")
					|| choice.equals("walk back") || choice.equals("return")
					|| choice.equals("leave");
			com.rohzek.rpg.game.dungeon.Direction move = goBack ? enteredFrom
					: parseDirection(choice);
			if (goBack && move == null)
			{
				Typewriter.Type("There's no way back from here -- this is "
						+ "where you started. Walk a direction first.",
						Style.WARNING);
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}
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
					// Lamp drifts as you do.
					town().wanderLamp();
					saveCharacter();
					town().save();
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
				if (!this.character.lookedTiles.contains(tile.id))
				{
					this.character.lookedTiles.add(tile.id);
					saveCharacter();
				}
				io.clearScreen();
				describeTile(tile, enteredFrom, true);
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}

			String examineTarget = examineArgument(choice);
			if (examineTarget != null)
			{
				examineTown(tile, examineTarget);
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

			if (choice.equals("recover") || choice.equals("arcane recovery"))
			{
				int recovered = this.character.arcaneRecovery();
				Typewriter.Type(recovered < 0
						? "Arcane Recovery is a Wizard feature, once per long rest."
						: recovered == 0 ? "No spent slots to recover."
								: "Arcane Recovery: " + recovered + " slot(s) restored from your spellbook.",
						Style.XP);
				saveCharacter();
				if (!pauseAndClear()) { return; }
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

			if (choice.equals("map"))
			{
				io.clearScreen();
				// Explicit request prints even while show_map is off.
				Typewriter.TypeInstant(MapView.ascii(MapView.town(town().name,
						this.character.visitedTiles, this.character.townTile)),
						Style.EXIT);
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}
			Dialogue.Ask ask = Dialogue.parseAsk(choice, TownConversation.npcNames());
			if (ask != null)
			{
				String service = askTown(tile, ask);
				if (service != null)
				{
					openTownService(service, tile);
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
			if (isTalkCommand(choice) && !choice.equals("talk"))
			{
				String service = talkByName(tile, talkTarget(choice), null, null, null);
				if (service != null)
				{
					openTownService(service, tile);
				}
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice.equals("lamp"))
			{
				if (town().lampHere(tile.id))
				{
					String service = talkToNpc(TownNpc.LAMP);
					if (service != null)
					{
						openTownService(service, tile);
					}
				} else
				{
					Typewriter.Type("Lamp isn't here. He wanders -- try the inn, "
							+ "the square, the alley, the well.", Style.WARNING);
				}
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}
			// Bank service shortcuts work right on Elior's tile, the
			// same commands as inside the bank menu (tap buttons).
			if (choice.equals("open account") || choice.equals("account")
					|| choice.startsWith("deposit") || choice.startsWith("withdraw")
					|| choice.startsWith("convert") || choice.startsWith("break "))
			{
				if (tile.npc == TownNpc.ELIOR && town().alive(TownNpc.ELIOR))
				{
					if (choice.startsWith("deposit"))
					{
						bankDeposit(choice.substring("deposit".length()).trim());
					} else if (choice.startsWith("withdraw"))
					{
						bankWithdraw(choice.substring("withdraw".length()).trim());
					} else if (choice.startsWith("convert")
							|| choice.startsWith("break "))
					{
						bankConvert(choice);
					} else
					{
						openBankAccount();
					}
				} else
				{
					Typewriter.Type("Elior's bank is east of the town gate. "
							+ "Walk there first.", Style.WARNING);
				}
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice.startsWith("store ") || choice.startsWith("retrieve "))
			{
				Typewriter.Type(tile == TownMap.INN
						? "Storage is upstairs in your room -- 'enter room' first."
						: "Storage is in your room at Erika's inn, northeast. "
								+ "Walk there and 'enter room'.", Style.WARNING);
				if (!pauseAndClear())
				{
					saveCharacter();
					return;
				}
				continue;
			}
			if (choice.equals("give coin") || choice.equals("give lamp coin")
					|| choice.equals("give lamp a coin") || choice.equals("coin"))
			{
				giveLampCoin(tile);
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}

			if (handleQuestCommand(choice, tile))
			{
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice.equals("buyback") || choice.equals("skye")
					|| choice.equals("blanket") || choice.startsWith("buy "))
			{
				if ("gate".equals(tile.id))
				{
					if (choice.startsWith("buy "))
					{
						buyFromSkye(choice.substring(4).replaceFirst("^the ", "").trim());
					} else
					{
						skyeScreen();
					}
				} else
				{
					Typewriter.Type("Skye's blanket is at the town gate, by the dungeon "
							+ "stairs. Walk there first.", Style.WARNING);
				}
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice.equals("donate") || choice.startsWith("donate "))
			{
				if (tile.npc == TownNpc.MOUSEY && town().alive(TownNpc.MOUSEY))
				{
					donateAtChurch(choice.substring("donate".length()).trim());
				} else
				{
					Typewriter.Type("Donations go in Mousey's box at the church, east "
							+ "of the market. Walk there first.", Style.WARNING);
				}
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice.equals("tip") || choice.startsWith("tip "))
			{
				tipNpc(tile, choice.substring(3).trim());
				saveCharacter();
				town().save();
				if (!pauseAndClear())
				{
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
				if (tile == TownMap.INN)
				{
					innScreen();
				} else
				{
					Typewriter.Type("Erika's inn is on North Street, east end. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "room":
			case "enter room":
			case "enter inn room":
			case "upstairs":
			case "go upstairs":
				if (tile == TownMap.INN)
				{
					if (enterInnRoom())
					{
						enteredFrom = com.rohzek.rpg.game.dungeon.Direction.SOUTH;
					}
				} else
				{
					Typewriter.Type("Your room is upstairs at Erika's inn, "
							+ "northeast. Walk there first.", Style.WARNING);
				}
				break;
			case "spells":
			case "spell shop":
			case "ali":
			case "learn":
				if (tile.npc == TownNpc.ALI)
				{
					spellShopScreen();
				} else
				{
					Typewriter.Type("Ali's spell shop is west of the alley. Walk there first.",
							Style.WARNING);
				}
				break;
			case "church":
			case "mousey":
			case "heal":
			case "healing":
				if (tile.npc == TownNpc.MOUSEY)
				{
					churchScreen();
				} else
				{
					Typewriter.Type("The church is east of the market stalls, and Mousey "
							+ "does the healing there. Walk there first.", Style.WARNING);
				}
				break;
			case "rest":
			case "long rest":
				if (tile == TownMap.INN)
				{
					restAtInn();
				} else
				{
					Typewriter.Type("Resting needs Erika's inn room (northeast).",
							Style.WARNING);
				}
				break;
			case "talk":
				if (town().skyeHere(tile.id) && !town().lampHere(tile.id))
				{
					String service = talkToNpc(TownNpc.SKYE);
					if (service != null)
					{
						openTownService(service, tile);
					}
				} else if (tile.npc != null && town().alive(tile.npc))
				{
					String service = talkToNpc(tile.npc);
					if (service != null)
					{
						openTownService(service, tile);
					}
				} else if (town().lampHere(tile.id))
				{
					String service = talkToNpc(TownNpc.LAMP);
					if (service != null)
					{
						openTownService(service, tile);
					}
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
			case "examine":
			case "sheet":
				if (town().skyeHere(tile.id) && !town().lampHere(tile.id))
				{
					printNpcSheet(TownNpc.SKYE);
				} else if (tile.npc != null && town().alive(tile.npc))
				{
					printNpcSheet(tile.npc);
				} else if (town().lampHere(tile.id))
				{
					printNpcSheet(TownNpc.LAMP);
				} else if (tile.npc != null)
				{
					Typewriter.Type(TownDialogue.line(tile.npc,
							TownDialogue.Situation.DEAD_PLACE, town(), this.character.name),
							Style.NPC);
				} else
				{
					Typewriter.Type("No one here to look over.", Style.WARNING);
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
				io.clearScreen();
				Exploration.printInventory(this.character);
				break;
			case "character":
			case "stats":
				io.clearScreen();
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
				// Farewell stays readable before the title clears it.
				pauseAndClear();
				return;
			case "help":
				io.clearScreen();
				Typewriter.Type("Walk with walk/go/north/south/east/west (or n/s/e/w); "
						+ "back (or leave) returns the way you came. "
						+ "Rose southwest, Elior by the gate, Erika northeast, Ali west of "
						+ "the alley, Mousey's church east of the market. Dungeon: the gate. "
						+ "HP does not refill by leaving -- Mousey heals for a sum; inn rest "
						+ "restores slots/pool, not HP. 'enter room' at the inn goes "
						+ "upstairs to your storage; 'talk' opens a conversation "
						+ "('ask Rose about dungeon' jumps to a topic); the gate board posts "
						+ "quests ('read notice board', 'accept 1', 'quests', 'turn in <quest>'); "
						+ "Skye at the gate buys back what the dead carried ('buyback'); "
						+ "'map' shows discovered places "
						+ "('map off' hides it).",
						Style.COMMAND);
				Typewriter.Type(com.rohzek.rpg.game.character.classes.Proficiencies
						.describe(this.character.className())
						+ " (5e rules. A Paladin outside Lawful Good/Neutral is a "
						+ "Fallen Paladin.)", Style.COMMAND);
				break;
			default:
				Typewriter.Type("Try: walk north, look around, talk, shop/bank/inn on "
						+ "their tiles, equip, inventory, character, help, save and quit.",
						Style.WARNING);
				break;
			}
			// Lamp drifts while you act, too.
			town().wanderLamp();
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


	/** Print quest progress/completion updates. */
	private void printQuestMessages(List<String> messages)
	{
		for (String message : messages)
		{
			Typewriter.Type(message, Style.XP);
		}
	}

	/**
	 * Bounty-board commands, anywhere in town: 'quests'/'journal',
	 * 'accept <n/name>' (board at the gate only), 'abandon <quest>',
	 * 'turn in <quest>' (to the giver in person; the board pays
	 * coins only when the giver is dead). True when handled.
	 */
	private boolean handleQuestCommand(String choice, TownMap.Tile tile)
	{
		if (choice.equals("coax") || choice.equals("coax cat")
				|| choice.equals("call cat") || choice.equals("pick up cat")
				|| choice.equals("carry cat")
				|| choice.startsWith("coax "))
		{
			Typewriter.Type(Quests.coaxCat(town(), this.character, tile.id,
					Rng.roll("d20")), Style.NPC);
			town().save();
			return true;
		}
		if (choice.equals("quests") || choice.equals("journal")
				|| choice.equals("quest log") || choice.equals("quest"))
		{
			for (String line : Quests.journalLines(town(), this.character))
			{
				Typewriter.TypeInstant(line, Style.ITEM);
			}
			return true;
		}
		if (choice.equals("accept") || choice.startsWith("accept "))
		{
			if (!"gate".equals(tile.id))
			{
				Typewriter.Type("Postings are accepted at the notice board, at the "
						+ "town gate. Walk there first.", Style.WARNING);
				return true;
			}
			Typewriter.Type(Quests.accept(town(), this.character,
					choice.substring("accept".length()).trim()), Style.XP);
			return true;
		}
		if (choice.equals("abandon") || choice.startsWith("abandon "))
		{
			Typewriter.Type(Quests.abandon(town(), this.character,
					choice.substring("abandon".length()).trim()), Style.WARNING);
			return true;
		}
		if (choice.equals("turn in") || choice.startsWith("turn in ")
				|| choice.equals("turnin") || choice.startsWith("turnin "))
		{
			String query = choice.replaceFirst("^turn ?in\\s*", "").trim();
			Quests.Quest quest = Quests.match(town().activeQuests, query);
			if (quest == null && query.isEmpty())
			{
				for (Quests.Quest active : town().activeQuests)
				{
					if (active.complete() && active.acceptedBy.equals(this.character.name)
							&& questGiverHere(active, tile))
					{
						quest = active;
						break;
					}
				}
			}
			if (quest == null)
			{
				Typewriter.Type(town().activeQuests.isEmpty()
						? "No active quests. The board at the gate posts work."
						: "Turn in which quest? 'quests' lists them.", Style.WARNING);
				return true;
			}
			if (!questGiverHere(quest, tile))
			{
				Typewriter.Type("\"" + quest.title + "\" turns in to " + quest.giver
						+ " in person"
						+ (quest.giverNpc() != null && !town().alive(quest.giverNpc())
								? " -- or to the board at the gate, now that they are gone."
								: ". Find them first."), Style.WARNING);
				return true;
			}
			boolean atBoard = quest.giverNpc() == null || !town().alive(quest.giverNpc());
			Typewriter.Type(Quests.turnIn(town(), this.character, quest, atBoard),
					Style.XP);
			return true;
		}
		return false;
	}

	/** Buy one item back from Skye's blanket by name or number. */
	private void buyFromSkye(String wanted)
	{
		if (!town().alive(TownNpc.SKYE))
		{
			Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name),
					Style.NPC);
			return;
		}
		// Numbered as the grouped blanket listing shows them.
		List<Item> stock = new ArrayList<>();
		for (String name : town().skyeStockGrouped().keySet())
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
			Typewriter.Type(town().buyFromSkye(this.character, item), Style.ITEM);
		} else if (match != null && !match.ambiguous.isEmpty())
		{
			Typewriter.Type("\"Which one, " + this.character.name + "? "
					+ namesOf(match.ambiguous) + " -- buy the number.\"", Style.WARNING);
		} else
		{
			Typewriter.Type("\"Not on the blanket, " + this.character.name
					+ ". What you see is what came back up.\"", Style.WARNING);
		}
	}

	/** Skye's blanket stall at the gate: buyback, finite stock. */
	private void skyeScreen()
	{
		io.clearScreen();
		if (!town().alive(TownNpc.SKYE))
		{
			Typewriter.Type("\n" + TownDialogue.line(TownNpc.SKYE,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name),
					Style.NPC);
			return;
		}
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.SKYE,
				TownDialogue.greeting(TownNpc.SKYE, town(), this.knownFace), town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!town().alive(TownNpc.SKYE) || this.character.health.current < 1)
			{
				return;
			}
			Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (town().skyeStock.isEmpty())
			{
				Typewriter.TypeInstant("The blanket is bare. \"One potion restocks when "
						+ "somebody delves again, " + this.character.name
						+ ". The rest restocks the sad way.\"", Style.WARNING);
			} else
			{
				if (town().skyeFreeCount() > 0)
				{
					Typewriter.TypeInstant(town().skyeGenerosityLine(), Style.NPC);
				}
				Typewriter.TypeInstant("On the blanket, at a markup "
						+ "(150% of value, opinion-adjusted; price is each):",
						Style.TITLE);
				int listing = 0;
				for (Map.Entry<String, Integer> entry : town().skyeStockGrouped()
						.entrySet())
				{
					Item item = Items.byName(entry.getKey());
					if (item != null)
					{
						listing++;
						List<String> sources = town().skyeStockSourcesFor(item.name);
						Typewriter.TypeInstant("  " + listing + ". " + item.name
								+ (entry.getValue() > 1
										? " x" + entry.getValue() : "")
								+ " -- "
								+ (town().skyeEffectivePriceCopper(item) == 0 ? "FREE" : Money.describeCopper(town().skyePriceCopper(item)) + " each")
								+ (sources.isEmpty() ? ""
										: " (from " + String.join(", ", sources) + ")"),
								Style.PRICE);
					}
				}
			}
			printActionOptions("[buy <name or number> / talk / quests / leave]");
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
			if (handleQuestCommand(text, TownMap.GATE))
			{
				// Quest log / turn-in at the blanket.
			} else if (handleTownNpcCommand(text, TownMap.GATE))
			{
				// Steal/attack resolved (or combat happened).
			} else if (isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) != null)
			{
				talkInService(TownNpc.SKYE, text);
			} else if (text.equals("examine") || text.equals("sheet"))
			{
				printNpcSheet(TownNpc.SKYE);
			} else if (text.startsWith("buy "))
			{
				buyFromSkye(text.substring(4).replaceFirst("^the ", "").trim());
			} else if (text.equals("tip") || text.startsWith("tip "))
			{
				tipNpc(TownMap.GATE, text.substring(3).trim());
			} else
			{
				Typewriter.Type("Try: buy lesser potion of healing, buy 1, talk, leave.",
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

	/** Donate exact coins at Mousey's church: quest + capped opinion. */
	private void donateAtChurch(String argument)
	{
		Coins purse = this.character.inventory.coins();
		// Bare 'donate' is 5 gp (the board amount, and the button).
		Coins donation = argument.equals("all") ? purse.copy()
				: argument.isBlank() ? Coins.canonical(500) : parseCoins(argument);
		if (donation == null || donation.isEmpty())
		{
			Typewriter.Type("Donate what? Try: donate 5 gp, donate 2 ep 3 sp.",
					Style.WARNING);
			return;
		}
		if (!purse.subtractAll(donation))
		{
			Typewriter.Type("\"You don't have those exact coins, " + this.character.name
					+ ". The box takes what is, not what should be.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		town().churchTill.addAll(donation);
		int copper = donation.totalCopper();
		Typewriter.Type("You donate " + donation.describe() + " to the church. Mousey "
				+ "nods like it matters, because it does.", Style.HEALING);
		if (copper >= 100 && Quests.smallOpinion(town(), TownNpc.MOUSEY,
				this.character.name, "donate", 3) > 0)
		{
			Typewriter.Type("(Mousey's opinion of " + this.character.name + ": "
					+ Town.opinionLabel(town().opinion(TownNpc.MOUSEY)) + ".)", Style.ITEM);
		}
		printQuestMessages(Quests.event(town(), this.character, Quests.Kind.DONATE, "",
				copper));
	}

	/**
	 * Tip the NPC here 1 gp (or 'tip <coins>'): small opinion gain,
	 * capped per character per NPC. Lamp's coin is its own thing.
	 */
	private void tipNpc(TownMap.Tile tile, String argument)
	{
		TownNpc npc = tile.npc;
		if (npc == null && town().skyeHere(tile.id))
		{
			npc = TownNpc.SKYE;
		}
		if (npc == null || !town().alive(npc))
		{
			Typewriter.Type(town().lampHere(tile.id)
					? "Lamp takes coins, not tips -- 'give coin'."
					: "No one here to tip.", Style.WARNING);
			return;
		}
		Coins purse = this.character.inventory.coins();
		Coins tip = argument.isBlank() ? null : parseCoins(argument);
		int amount = tip == null ? 100 : tip.totalCopper();
		if (amount <= 0)
		{
			Typewriter.Type("Tip what? 'tip' is 1 gp; 'tip 5 sp' works too.",
					Style.WARNING);
			return;
		}
		Coins till = switch (npc)
		{
		case ROSE -> town().roseTill;
		case ELIOR -> town().bankReserve;
		case ERIKA -> town().innTill;
		case ALI -> town().aliTill;
		case MOUSEY -> town().churchTill;
		case SKYE -> town().skyeTill;
		case LAMP -> town().lampCoins;
		};
		Coins.Transaction transaction = Coins.pay(purse, till, amount);
		if (transaction == null)
		{
			Typewriter.Type("Your purse can't make that tip, " + this.character.name
					+ " -- or they can't make change.", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		Typewriter.Type("You tip " + npc.name + " " + Money.describeCopper(amount) + ". "
				+ transaction.describe("You hand over"), Style.CURRENCY);
		if (amount >= 100 && Quests.smallOpinion(town(), npc, this.character.name,
				"tip", 2) > 0)
		{
			Typewriter.Type("(" + npc.name + "'s opinion of " + this.character.name
					+ ": " + Town.opinionLabel(town().opinion(npc)) + ".)", Style.ITEM);
		}
	}

	private void readNoticeBoard()
	{
		Typewriter.Type("The notice board:", Style.TITLE);
		for (String line : Quests.boardLines(town(), this.character))
		{
			Typewriter.TypeInstant(line, Style.ITEM);
		}
		Typewriter.Type("- Lost: one cat. Answers to nothing. -- the alley");
		Typewriter.Type("- Bank balances outlive account holders. Access is five gold a face. -- E.");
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
		// NO insta-heal: HP and resources persist as-is. Healing costs
		// (Mousey/potions/spells); slots/pool restore by inn long rest.
		if (this.character.health.current < this.character.health.max)
		{
			Typewriter.Type("You enter at " + this.character.health.current + "/"
					+ this.character.health.max + " HP. Mousey at the church could fix "
					+ "that, for a small sum.", Style.WARNING);
		}
		// A new run restocks Skye's single starter potion if the
		// blanket is empty (death stock never restocks piecemeal).
		town().ensureSkyePotion();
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
		Exploration exploration = new Exploration(io, this.character, dungeon);
		exploration.setTown(town());
		Exploration.Result result = exploration.run();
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

	/** "talk", "talk to Rose", "speak with Lamp", "chat Elior", ... */
	private static boolean isTalkCommand(String choice)
	{
		return choice.equals("talk") || choice.startsWith("talk ")
				|| choice.equals("speak") || choice.startsWith("speak ")
				|| choice.equals("chat") || choice.startsWith("chat ");
	}

	/** Who a talk command names ("" for bare talk). */
	private static String talkTarget(String choice)
	{
		String rest = choice.replaceFirst("^(talk|speak|chat)\\s+", "").trim();
		rest = rest.replaceFirst("^(to|with)\\s+", "").trim();
		return rest.equals(choice) ? "" : rest;
	}

	/**
	 * Talk to a named person on this tile: the tile's NPC, or Lamp
	 * if he's here. Naming someone elsewhere says where they are
	 * instead of silently refreshing the scene.
	 */
	private String talkByName(TownMap.Tile tile, String target,
			Dialogue.Topic topic, String other, String rawTopic)
	{
		TownNpc named = null;
		for (TownNpc npc : TownNpc.values())
		{
			if (npc.name.equalsIgnoreCase(target))
			{
				named = npc;
			}
		}
		if (named == null)
		{
			Typewriter.Type("No one called \"" + target + "\" here. "
					+ (tile.npc != null && town().alive(tile.npc)
							? tile.npc.name + " is here -- just 'talk'."
							: town().lampHere(tile.id)
									? "Lamp is here -- just 'talk'."
									: "No one here to talk to."),
					Style.WARNING);
			return null;
		}
		if (named == TownNpc.SKYE)
		{
			if (town().skyeHere(tile.id))
			{
				return talkToNpc(TownNpc.SKYE, topic, other, rawTopic);
			}
			if (!town().alive(TownNpc.SKYE))
			{
				Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
						TownDialogue.Situation.DEAD_PLACE, town(), this.character.name),
						Style.NPC);
				return null;
			}
			Typewriter.Type("Skye isn't here. Their blanket is at the town gate, "
					+ "by the dungeon stairs. Walk there first.", Style.WARNING);
			return null;
		}
		if (named == TownNpc.LAMP)
		{
			if (town().lampHere(tile.id))
			{
				return talkToNpc(TownNpc.LAMP, topic, other, rawTopic);
			}
			Typewriter.Type("Lamp isn't here. He wanders -- try the inn, "
					+ "the square, the alley, the well.", Style.WARNING);
			return null;
		}
		if (tile.npc == named)
		{
			if (town().alive(named))
			{
				return talkToNpc(named, topic, other, rawTopic);
			} else
			{
				Typewriter.Type(TownDialogue.line(named,
						TownDialogue.Situation.DEAD_PLACE, town(),
						this.character.name), Style.NPC);
			}
			return null;
		}
		String where = switch (named)
		{
		case ROSE -> "Rose's shop is on South Street, west end.";
		case ELIOR -> "Elior's bank is east of the town gate.";
		case ERIKA -> "Erika's inn is on North Street, east end.";
		case ALI -> "Ali's spell shop is west of the alley.";
		case MOUSEY -> "Mousey's church is east of the market stalls.";
		case SKYE -> "Skye's blanket is at the town gate, by the dungeon stairs.";
		default -> "";
		};
		Typewriter.Type(named.name + " isn't here. " + where + " Walk there first.",
				Style.WARNING);
		return null;
	}

	/** 'ask Rose about dungeon' on a tile: named, or whoever is here. */
	private String askTown(TownMap.Tile tile, Dialogue.Ask ask)
	{
		if (!ask.target().isEmpty())
		{
			return talkByName(tile, ask.target(), ask.topic(), ask.other(),
					ask.rawTopic());
		}
		if (tile.npc != null && town().alive(tile.npc))
		{
			return talkToNpc(tile.npc, ask.topic(), ask.other(), ask.rawTopic());
		}
		if (town().lampHere(tile.id))
		{
			return talkToNpc(TownNpc.LAMP, ask.topic(), ask.other(), ask.rawTopic());
		}
		if (town().skyeHere(tile.id))
		{
			return talkToNpc(TownNpc.SKYE, ask.topic(), ask.other(), ask.rawTopic());
		}
		if (tile.npc != null)
		{
			Typewriter.Type(TownDialogue.line(tile.npc,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name),
					Style.NPC);
		} else
		{
			Typewriter.Type("No one here to ask.", Style.WARNING);
		}
		return null;
	}

	/** Talk/ask inside a service menu; naming someone else points there. */
	private void talkInService(TownNpc npc, String text)
	{
		Dialogue.Ask ask = Dialogue.parseAsk(text, TownConversation.npcNames());
		if (ask != null && !ask.target().isEmpty()
				&& !ask.target().equalsIgnoreCase(npc.name))
		{
			TownNpc named = TownConversation.byName(ask.target());
			if (named == TownNpc.LAMP)
			{
				Typewriter.Type("Lamp isn't in here. He wanders -- try the inn, "
						+ "the square, the alley, the well.", Style.WARNING);
			} else if (named != null)
			{
				Typewriter.Type(named.name + " isn't here. Finish here, then "
						+ "walk over and ask in person.", Style.WARNING);
			}
			return;
		}
		if (ask != null)
		{
			talkToNpc(npc, ask.topic(), ask.other(), ask.rawTopic());
		} else
		{
			String target = talkTarget(text);
			if (!target.isEmpty() && !target.equalsIgnoreCase(npc.name)
					&& TownConversation.byName(target) != null)
			{
				Typewriter.Type(TownConversation.byName(target).name
						+ " isn't here. " + npc.name + " is.", Style.WARNING);
				return;
			}
			talkToNpc(npc);
		}
	}

	/** Open the service a conversation shortcut asked for, on this tile. */
	private void openTownService(String service, TownMap.Tile tile)
	{
		switch (service)
		{
		case "shop" -> merchantScreen();
		case "bank" -> bankScreen();
		case "inn" -> innScreen();
		case "spells" -> spellShopScreen();
		case "church" -> churchScreen();
		case "give coin" -> giveLampCoin(tile);
		case "buyback" -> skyeScreen();
		default -> { }
		}
	}

	private void printNpcSheet(TownNpc npc)
	{
		Typewriter.Type("\n" + npc.sheet(town().state(npc).currentHp,
				town().opinion(npc)), Style.NPC);
	}

	/**
	 * A real conversation: greeting that knows the visit count,
	 * opinion, wounds, gear, level, race, class, alignment and a
	 * fallen paladin; numbered topics (or typed keywords / 'ask
	 * about ...'); follow-ups to ask deeper or answer kind, neutral
	 * or rude (small, capped, once-per-topic opinion effects -- see
	 * Dialogue). Returns the service command chosen from inside the
	 * conversation ("shop", "bank", ..., "give coin" for Lamp), or
	 * null when it simply ends. Dead NPCs never talk. EOF ends it
	 * cleanly; the caller's next read sees EOF and saves/quits.
	 */
	private String talkToNpc(TownNpc npc)
	{
		return talkToNpc(npc, null, null, null);
	}

	private String talkToNpc(TownNpc npc, Dialogue.Topic initialTopic,
			String initialOther, String rawTopic)
	{
		if (!town().alive(npc))
		{
			Typewriter.Type(TownDialogue.line(npc,
					TownDialogue.Situation.DEAD_PLACE, town(),
					this.character.name), Style.NPC);
			return null;
		}
		int visits = town().noteDialogueVisit(npc, this.character.name);
		town().save();
		sayNpc(npc, TownConversation.greeting(npc, town(), this.character,
				visits, this.knownFace));
		Dialogue.Topic pending = initialTopic;
		String pendingOther = initialOther;
		if (pending == null && rawTopic != null && !rawTopic.isEmpty())
		{
			Typewriter.Type(npc.name + " considers that. \"Ask me about "
					+ "myself, trade, gossip, the dungeon, the others, or "
					+ "recent events, " + this.character.name + ".\"",
					Style.WARNING);
		}
		while (true)
		{
			if (pending != null)
			{
				Dialogue.Topic topic = pending;
				String other = pendingOther;
				pending = null;
				pendingOther = null;
				if (topic == Dialogue.Topic.GOODBYE)
				{
					sayNpc(npc, TownConversation.goodbyeLine(npc, town(),
							this.character));
					return null;
				}
				if (topic == Dialogue.Topic.SHEET)
				{
					printNpcSheet(npc);
					continue;
				}
				String outcome = discussTownTopic(npc, topic, other);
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
					sayNpc(npc, TownConversation.goodbyeLine(npc, town(),
							this.character));
					return null;
				}
				return outcome.isEmpty() ? null : outcome;
			}
			printTownTopicMenu(npc);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return null;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.isEmpty())
			{
				continue;
			}
			if (Dialogue.isGoodbye(text))
			{
				sayNpc(npc, TownConversation.goodbyeLine(npc, town(),
						this.character));
				return null;
			}
			String service = conversationService(npc, text);
			if (service != null && !service.isEmpty())
			{
				return service;
			}
			if (service != null)
			{
				continue;
			}
			Dialogue.Ask ask = Dialogue.parseAsk(text,
					TownConversation.npcNames());
			if (ask != null && !ask.target().isEmpty()
					&& !ask.target().equalsIgnoreCase(npc.name))
			{
				Typewriter.Type("That is a question for " + ask.target()
						+ ", not " + npc.name + ".", Style.WARNING);
				continue;
			}
			Dialogue.Topic topic = Dialogue.parseTopicChoice(text,
					TownConversation.MENU, TownConversation.npcNames());
			if (topic == null)
			{
				Typewriter.Type("Pick a number, or ask about: yourself, "
						+ "trade, gossip, dungeon, others, recent events. "
						+ "'" + TownConversation.serviceCommand(npc)
						+ "' for service, 'goodbye' to leave.",
						Style.WARNING);
				continue;
			}
			pending = topic;
			pendingOther = ask != null ? ask.other()
					: Dialogue.otherNamed(text, TownConversation.npcNames());
		}
	}

	/** One topic plus its follow-up branch; outcome codes as above. */
	private String discussTownTopic(TownNpc npc, Dialogue.Topic topic,
			String other)
	{
		Town.NpcState state = town().state(npc);
		Dialogue.noteTopic(state.dialogueTopicsDone, this.character.name, topic);
		TownNpc otherNpc = other == null ? null
				: TownConversation.byName(other);
		sayNpc(npc, TownConversation.topicLine(npc, topic, town(),
				this.character, otherNpc));
		town().save();
		while (true)
		{
			printFollowUpMenu(npc);
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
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
			String service = conversationService(npc, text);
			if (service != null && !service.isEmpty())
			{
				return service;
			}
			if (service != null)
			{
				continue;
			}
			Dialogue.Tone tone = Dialogue.parseTone(text);
			if (tone == Dialogue.Tone.DEEPER)
			{
				sayNpc(npc, TownConversation.deeperLine(npc, topic, town(),
						this.character));
				continue;
			}
			if (tone != null)
			{
				boolean repeat = (tone == Dialogue.Tone.KIND
						|| tone == Dialogue.Tone.RUDE)
						&& Dialogue.toneAlreadyUsed(state.dialogueOpinionSeen,
								this.character.name, topic, tone);
				sayNpc(npc, TownConversation.toneLine(npc, tone, town(),
						this.character));
				int delta = Dialogue.applyToneOpinion(
						state.dialogueOpinionSeen, this.character.name, topic,
						tone, town().opinion(npc));
				if (delta != 0)
				{
					town().adjustOpinion(npc, delta);
					Typewriter.Type("(" + npc.name + "'s opinion of "
							+ this.character.name + ": "
							+ Town.opinionLabel(town().opinion(npc)) + ".)",
							Style.ITEM);
				} else if (repeat)
				{
					Typewriter.Type("(" + npc.name + " has heard that from "
							+ this.character.name
							+ " before; opinion unchanged.)", Style.ITEM);
				}
				town().save();
				return null;
			}
			Dialogue.Topic next = Dialogue.parseTopicChoice(text,
					TownConversation.MENU, TownConversation.npcNames());
			if (next != null && next != Dialogue.Topic.GOODBYE)
			{
				return "topic:" + next.name();
			}
			Typewriter.Type("1 ask deeper, 2 kind, 3 neutral, 4 rude, "
					+ "5 back to topics, 6 goodbye -- or type a topic.",
					Style.WARNING);
		}
	}

	/** Colored speaker name, quoted line: NPCs address the character. */
	private void sayNpc(TownNpc npc, String line)
	{
		Typewriter.Type("\n" + npc.name + ": \"" + line + "\"", Style.NPC);
	}

	private void printTownTopicMenu(TownNpc npc)
	{
		StringBuilder menu = new StringBuilder("\nTalking with ")
				.append(npc.fullName()).append(" (")
				.append(Town.opinionLabel(town().opinion(npc))).append("):");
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
				.append(" ('").append(TownConversation.serviceCommand(npc))
				.append("')");
		choices.add(new GameIO.ContextChoice("service",
				TownConversation.serviceLabel(npc),
				TownConversation.serviceCommand(npc), null));
		io.setContextChoices(choices);
		Typewriter.TypeInstant(menu.toString(), Style.COMMAND);
		printActionOptions("[number or keyword / ask about <topic> / "
				+ TownConversation.serviceCommand(npc) + " / goodbye]");
	}

	private void printFollowUpMenu(TownNpc npc)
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
		choices.add(new GameIO.ContextChoice("service",
				TownConversation.serviceLabel(npc),
				TownConversation.serviceCommand(npc), null));
		io.setContextChoices(choices);
		Typewriter.TypeInstant("\n  1. Ask deeper\n  2. Say something kind"
				+ "\n  3. Keep it neutral\n  4. Say something rude"
				+ "\n  5. Back to topics\n  6. Say goodbye",
				Style.COMMAND);
		printActionOptions("[1-6 / deeper / kind / neutral / rude / "
				+ TownConversation.serviceCommand(npc) + " / goodbye]");
	}

	/**
	 * The service shortcut typed inside a conversation, or null.
	 * Another NPC's service is pointed out, not silently opened.
	 */
	private String conversationService(TownNpc npc, String text)
	{
		String own = TownConversation.serviceCommand(npc);
		if (text.equals(own))
		{
			return own;
		}
		String wanted = switch (text)
		{
		case "merchant", "buy", "sell" -> "shop";
		case "banker" -> "bank";
		case "innkeeper", "room", "rest" -> "inn";
		case "learn", "spell shop" -> "spells";
		case "heal", "healing" -> "church";
		case "coin", "give lamp coin", "give lamp a coin" -> "give coin";
		case "skye", "blanket", "recovery" -> "buyback";
		case "shop", "bank", "inn", "spells", "church", "give coin", "buyback" -> text;
		default -> null;
		};
		if (wanted == null)
		{
			return null;
		}
		if (wanted.equals(own))
		{
			return own;
		}
		Typewriter.Type(npc.name + " cannot do that here, "
				+ this.character.name + ". That is another door in town.",
				Style.WARNING);
		return "";
	}

	/** Give Lamp a coin: opinion up, sometimes a rumor or a saved potion. */
	private void giveLampCoin(TownMap.Tile tile)
	{
		if (!town().lampHere(tile.id))
		{
			Typewriter.Type("Lamp isn't here to give a coin to. He wanders.",
					Style.WARNING);
			return;
		}
		com.rohzek.rpg.game.character.Coins purse = this.character.inventory.coins();
		int denom = -1;
		for (int candidate : new int[] { com.rohzek.rpg.game.character.Coins.SP,
				com.rohzek.rpg.game.character.Coins.CP,
				com.rohzek.rpg.game.character.Coins.EP,
				com.rohzek.rpg.game.character.Coins.GP,
				com.rohzek.rpg.game.character.Coins.PP })
		{
			if (purse.get(candidate) > 0)
			{
				denom = candidate;
				break;
			}
		}
		if (denom < 0)
		{
			Typewriter.Type("\"Empty purse, {name}? Join the club. We meet by "
					+ "the well.\"" .replace("{name}", this.character.name), Style.NPC);
			return;
		}
		purse.add(denom, -1);
		this.character.inventory.setCoins(purse);
		town().lampCoins.add(denom, 1);
		town().lampGifts++;
		Quests.lampCoinOpinion(town(), this.character.name);
		Typewriter.Type("You give Lamp a "
				+ com.rohzek.rpg.game.character.Coins.NAMES[denom]
				+ " coin. He salutes you with the bottle. \"You're alright, "
				+ this.character.name + ". The others never-- well. You're alright.\"",
				Style.NPC);
		printQuestMessages(Quests.event(town(), this.character, Quests.Kind.GIVE_COIN,
				"", 1));
		int roll = Rng.nextInt(100);
		if (roll < 15)
		{
			this.character.inventory.items
					.add(Items.byName("Lesser Potion of Healing").copy());
			Typewriter.Type("Lamp presses a Lesser Potion of Healing on you. "
					+ "\"Was saving it. You need it more, {name}.\""
							.replace("{name}", this.character.name),
					Style.ITEM);
		} else if (roll < 55)
		{
			String[] rumors = {
					"\"Word is the boss keeps the good stuff on its person, {name}. "
							+ "Kill it, take it, leave rich.\"",
					"\"Erika used to delve, {name}. Ask her about the oath sometime. "
							+ "Bring tissues.\"",
					"\"Elior's vault could buy this town twice, {name}. He counts "
							+ "it nightly. I count sheep. We all have hobbies.\"",
					"\"Graveyard's got your predecessors in it, {name}. Read the "
							+ "stones. Learn the local history.\"" };
			Typewriter.Type(rumors[Rng.nextInt(rumors.length)]
					.replace("{name}", this.character.name), Style.NPC);
		}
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
		TownNpc npc = tile.npc;
		if (npc == null && town().lampHere(tile.id)
				&& (choice.contains("lamp") || !town().skyeHere(tile.id)))
		{
			npc = TownNpc.LAMP;
		}
		if (npc == null && town().skyeHere(tile.id))
		{
			npc = TownNpc.SKYE;
		}
		if (npc == null)
		{
			Typewriter.Type("No one here to " + (steal ? "steal from" : "attack") + ".",
					Style.WARNING);
			return true;
		}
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
			Typewriter.Type("You draw on " + npc.fullName()
					+ (npc == TownNpc.LAMP ? " in the street"
							: npc == TownNpc.SKYE ? " at their blanket by the stairs"
									: " in their own "
											+ (npc == TownNpc.ROSE ? "shop"
													: npc == TownNpc.ELIOR ? "bank"
															: npc == TownNpc.ALI ? "spell shop"
																	: npc == TownNpc.MOUSEY ? "church"
																			: "inn"))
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
		case ALI:
			loot = stealCoins(town().aliTill, purse, 100 + Rng.nextInt(200));
			break;
		case MOUSEY:
			loot = stealCoins(town().churchTill, purse, 50 + Rng.nextInt(150));
			break;
		case LAMP:
			loot = stealCoins(town().lampCoins, purse, 10 + Rng.nextInt(40));
			break;
		case SKYE:
			if (!town().skyeStock.isEmpty() && Rng.nextInt(100) < 50)
			{
				String name = town().skyeStock.remove(Rng.nextInt(town().skyeStock.size()));
				this.character.inventory.items.add(Items.byName(name).copy());
				loot = "the " + name + " off Skye's blanket";
			} else
			{
				loot = stealCoins(town().skyeTill, purse, 100 + Rng.nextInt(200));
			}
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
			this.character.deathCause = npc.fullName() + ", in " + town().name;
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
		town().addMemorial(npc.fullName(), "Level " + npc.level + " " + npc.race
				+ " " + npc.characterClass + ". Killed in " + town().name
				+ " by " + this.character.name + ". The town remembers.");
		state.currentHp = 0;
		// Lamp dies where he stands; his loot pool is that tile's.
		// Skye's blanket is at the gate; stock and till pool there.
		TownMap.Tile tile = npc == TownNpc.LAMP ? TownMap.byId(town().lampTileId)
				: npc == TownNpc.SKYE ? TownMap.GATE : TownMap.tileForNpc(npc);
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
		case ALI:
			// Scrolls become loot items by spell name? No: they burn
			// with the shop's magic. Till + gear are the reward, and
			// spell learning is gone with Ali.
			pool.coins.addAll(town().aliTill);
			town().aliTill.clear();
			town().aliStock.clear();
			break;
		case MOUSEY:
			pool.coins.addAll(town().churchTill);
			town().churchTill.clear();
			break;
		case LAMP:
			pool.coins.addAll(town().lampCoins);
			town().lampCoins.clear();
			break;
		case SKYE:
			pool.items.addAll(town().skyeStock);
			town().skyeStock.clear();
			town().skyeStockSources.clear();
			town().skyeStockFrom = "";
			pool.coins.addAll(town().skyeTill);
			town().skyeTill.clear();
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
				+ (npc == TownNpc.ROSE ? "merchant" : npc == TownNpc.ELIOR ? "banker"
						: npc == TownNpc.ALI ? "spell merchant"
								: npc == TownNpc.MOUSEY ? "cleric (no church healing now)"
										: npc == TownNpc.LAMP ? "wandering drunk"
												: npc == TownNpc.SKYE
														? "recovery broker (no buyback now)"
														: "innkeeper")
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
			List<String> stockNames = town().stockListings();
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
				Typewriter.TypeInstant("  " + (i + 1) + ". " + item.name + " "
						+ town().stockNotation(item.name) + " -- "
						+ Money.describeCopper(town().buyPriceCopper(item)) + " each",
						Style.PRICE);
			}
			if (!this.character.inventory.items.isEmpty())
			{
				List<String> sellable = new ArrayList<>();
				for (Item item : this.character.inventory.items)
				{
					sellable.add(item.name + " (" + Money.describeCopper(town().sellPriceCopper(item))
							+ " each)");
				}
				Typewriter.TypeInstant("In your pack (Rose buys): " + String.join(", ", sellable),
						Style.ITEM);
			}
			printActionOptions("[buy <name or number> / sell <name> / talk / leave]");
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
			if (handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ROSE)))
			{
				// Quest log / turn-in inside the service menu.
			} else if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ROSE)))
			{
				// Steal/attack resolved (or combat happened).
			} else if (isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) != null)
			{
				talkInService(TownNpc.ROSE, text);
			} else if (text.equals("examine") || text.equals("sheet"))
			{
				printNpcSheet(TownNpc.ROSE);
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
					int sellPrice = town().sellPriceCopper(match.item);
					String sold = town().sellToRose(this.character, match.item);
					Typewriter.Type(sold, Style.CURRENCY);
					if (sold.startsWith("You sell"))
					{
						printQuestMessages(Quests.event(town(), this.character,
								Quests.Kind.SELL, "", sellPrice));
					}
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
			if (this.character.bankAccess)
			{
				Typewriter.TypeInstant("Account balance: " + town().bankBalance.describe()
						+ " (" + town().bankBalance.describeWeight() + ")", Style.CURRENCY);
			} else
			{
				Typewriter.TypeInstant((town().bankAccountOpen
						? "The vault holds what earlier faces stored, "
								+ this.character.name + ". Access for a new face costs "
						: "No account yet. Opening one costs ")
						+ Money.describeCopper(town().feeCopper(TownNpc.ELIOR,
								Town.BANK_ACCOUNT_FEE_COPPER))
						+ " -- per character, like Erika's room. "
						+ "The balance itself outlives characters.", Style.PRICE);
			}
			printActionOptions(this.character.bankAccess
					? "[deposit <coins|all> / withdraw <coins|all> / convert all / "
							+ "convert <coins> to <unit> / talk / leave]"
					: "[open account / convert all / convert <coins> to <unit> / "
							+ "talk / leave]");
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
			if (handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ELIOR)))
			{
				// Quest log / turn-in inside the service menu.
			} else if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ELIOR)))
			{
				// Resolved.
			} else if (isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) != null)
			{
				talkInService(TownNpc.ELIOR, text);
			} else if (text.equals("examine") || text.equals("sheet"))
			{
				printNpcSheet(TownNpc.ELIOR);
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
		if (this.character.bankAccess)
		{
			Typewriter.Type("\"You already have access, " + this.character.name
					+ ". Your fee is paid; the balance is yours to use.\"", Style.NPC);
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
		this.character.bankAccess = true;
		town().bankAccountOpen = true;
		Typewriter.Type("Bank access granted for " + Money.describeCopper(fee) + ". "
				+ transaction.describe("You hand over")
				+ " Whatever you store here survives you, " + this.character.name + ".",
				Style.CURRENCY);
	}

	private void bankDeposit(String argument)
	{
		if (!this.character.bankAccess)
		{
			Typewriter.Type("\"No access, no deposits, " + this.character.name
					+ ". Five gold for your face; the balance keeps. "
					+ "Conversion is free either way.\"", Style.WARNING);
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
		printQuestMessages(Quests.refreshProgress(town(), this.character));
	}

	private void bankWithdraw(String argument)
	{
		if (!this.character.bankAccess)
		{
			Typewriter.Type("\"No access, nothing to withdraw, " + this.character.name
					+ ". Five gold opens the vault to you.\"",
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
			printActionOptions(this.character.innRoomAccess
					? "[enter room / rest / talk / leave]"
					: "[enter room / rent room / rest / talk / leave]");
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
			if (handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ERIKA)))
			{
				// Quest log / turn-in inside the service menu.
			} else if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ERIKA)))
			{
				// Resolved.
			} else if (isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) != null)
			{
				talkInService(TownNpc.ERIKA, text);
			} else if (text.equals("examine") || text.equals("sheet"))
			{
				printNpcSheet(TownNpc.ERIKA);
			} else if (text.equals("rest") || text.equals("long rest") || text.equals("sleep"))
			{
				restAtInn();
			} else if (text.equals("rent room") || text.equals("rent")
					|| text.equals("pay"))
			{
				rentInnRoom();
			} else if (text.equals("room") || text.equals("enter room")
					|| text.equals("enter inn room") || text.equals("upstairs")
					|| text.equals("go upstairs"))
			{
				if (enterInnRoom())
				{
					saveCharacter();
					town().save();
					return;
				}
			} else if (text.startsWith("store ") || text.startsWith("retrieve ")
					|| text.startsWith("take "))
			{
				Typewriter.Type("\"Storage is upstairs in your room, "
						+ this.character.name + ". 'enter room' and sort it there.\"",
						Style.WARNING);
			} else
			{
				Typewriter.Type("Try: enter room, rent room, rest, talk, leave.",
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

	/**
	 * Go upstairs to the inn room tile from the inn tile. Access is
	 * the existing 2 gp per character lifetime: paid access enters
	 * even if Erika is dead (the room is yours; storage works).
	 * No access and Erika alive: prompt and pay at the door. No
	 * access and Erika dead: locked forever for this character --
	 * there is no one to pay, and whatever a previous guest stored
	 * was left in the common room loot pool when she died, so
	 * nothing is trapped behind the door. True if now inside.
	 */
	private boolean enterInnRoom()
	{
		if (!this.character.innRoomAccess)
		{
			if (!town().alive(TownNpc.ERIKA))
			{
				Typewriter.Type("The door to the room upstairs is locked. Erika "
						+ "is gone, and no one is left to rent it to you -- "
						+ "whatever was stored there was left here in the "
						+ "common room.", Style.WARNING);
				return false;
			}
			int fee = town().feeCopper(TownNpc.ERIKA, Town.INN_ROOM_FEE_COPPER);
			Typewriter.Type("\"The room upstairs, " + this.character.name + "? "
					+ Money.describeCopper(fee) + " for your lifetime -- stored "
					+ "things outlive guests; access doesn't. Rent it? [yes / no]\"",
					Style.NPC);
			String answer = readLine();
			if (answer == null || !answer.trim().toLowerCase(Locale.ROOT)
					.startsWith("y"))
			{
				Typewriter.Type("\"Suit yourself, " + this.character.name
						+ ". The door will keep.\"", Style.NPC);
				return false;
			}
			rentInnRoom();
			if (!this.character.innRoomAccess)
			{
				return false;
			}
		}
		this.character.townTile = TownMap.INN_ROOM.id;
		if (!this.character.visitedTiles.contains(TownMap.INN_ROOM.id))
		{
			this.character.visitedTiles.add(TownMap.INN_ROOM.id);
		}
		saveCharacter();
		Typewriter.Type("You go upstairs and unlock your room. The common room "
				+ "murmur fades below; up here it is just you, the bed, and "
				+ "the chest.", Style.ITEM);
		return true;
	}

	/**
	 * One command inside the inn room. 0 = stay, 1 = went back
	 * downstairs to the inn tile, 2 = leave the town loop
	 * (save and quit). Inn services, talk, steal, and attack do
	 * not exist up here; Erika and Lamp never wander in.
	 */
	private int handleInnRoomCommand(String choice,
			com.rohzek.rpg.game.dungeon.Direction enteredFrom)
	{
		TownMap.Tile tile = TownMap.INN_ROOM;
		if (choice.equals("back") || choice.equals("leave") || choice.equals("exit")
				|| choice.equals("downstairs") || choice.equals("go downstairs")
				|| choice.equals("south") || choice.equals("walk south")
				|| choice.equals("go south") || choice.equals("return"))
		{
			this.character.townTile = TownMap.INN.id;
			Typewriter.Type("You lock up and head back downstairs to the inn.");
			return 1;
		}
		if (choice.equals("look") || choice.equals("look around")
				|| choice.equals("l"))
		{
			if (!this.character.lookedTiles.contains(tile.id))
			{
				this.character.lookedTiles.add(tile.id);
				saveCharacter();
			}
			io.clearScreen();
			describeTile(tile, enteredFrom, true);
			return 0;
		}
		String examineTarget = examineArgument(choice);
		if (examineTarget != null)
		{
			examineTown(tile, examineTarget);
			return 0;
		}
		if (choice.equals("map"))
		{
			io.clearScreen();
			Typewriter.TypeInstant(MapView.ascii(MapView.town(town().name,
					this.character.visitedTiles, this.character.townTile)),
					Style.EXIT);
			return 0;
		}
		if (choice.equals("quests") || choice.equals("journal")
				|| choice.equals("abandon") || choice.startsWith("abandon "))
		{
			handleQuestCommand(choice, tile);
			return 0;
		}
		if (choice.startsWith("store "))
		{
			storeAtInn(choice.substring(6).replaceFirst("^the ", "").trim());
			return 0;
		}
		if (choice.equals("store") || choice.equals("retrieve"))
		{
			Typewriter.Type("Store or retrieve what? 'store <item>' moves pack "
					+ "to chest; 'retrieve <item>' moves chest to pack.",
					Style.WARNING);
			return 0;
		}
		if (choice.startsWith("retrieve ") || choice.startsWith("take "))
		{
			retrieveFromInn(choice.replaceFirst("^(retrieve|take)\\s+", "")
					.replaceFirst("^the ", "").trim());
			return 0;
		}
		if (choice.equals("inventory") || choice.equals("inv")
				|| choice.equals("i"))
		{
			io.clearScreen();
			Exploration.printInventory(this.character);
			return 0;
		}
		if (choice.equals("character") || choice.equals("stats"))
		{
			io.clearScreen();
			Exploration.printCharacter(this.character);
			return 0;
		}
		if (choice.equals("equip") || choice.equals("gear"))
		{
			equipScreen();
			return 0;
		}
		if (choice.startsWith("equip ") || choice.startsWith("unequip "))
		{
			equipDirect(choice);
			return 0;
		}
		if (choice.equals("rest") || choice.equals("long rest")
				|| choice.equals("sleep"))
		{
			restAtInn();
			return 0;
		}
		if (choice.equals("save") || choice.equals("save and quit")
				|| choice.equals("quit"))
		{
			saveCharacter();
			town().save();
			Typewriter.Type("Saved. See you next time, " + this.character.name + ".");
			pauseAndClear();
			return 2;
		}
		if (isTalkCommand(choice)
				|| Dialogue.parseAsk(choice, TownConversation.npcNames()) != null
				|| choice.equals("give coin")
				|| choice.equals("coin"))
		{
			Typewriter.Type("No one up here but you. Erika -- and Lamp, when "
					+ "he drifts by -- are downstairs.", Style.WARNING);
			return 0;
		}
		if (choice.equals("steal") || choice.startsWith("steal ")
				|| choice.equals("attack") || choice.startsWith("attack ")
				|| choice.equals("fight") || choice.equals("pickpocket"))
		{
			Typewriter.Type("There's no one up here to "
					+ (choice.startsWith("attack") || choice.equals("fight")
							? "attack" : "steal from")
					+ ". The room, and everything in it, is yours.",
					Style.WARNING);
			return 0;
		}
		if (choice.equals("inn") || choice.equals("shop") || choice.equals("bank")
				|| choice.equals("spells") || choice.equals("church")
				|| choice.equals("heal") || choice.equals("rent room"))
		{
			Typewriter.Type("That's downstairs (or across town). 'back' "
					+ "returns to the inn tile.", Style.WARNING);
			return 0;
		}
		if (choice.equals("help"))
		{
			io.clearScreen();
			Typewriter.Type("Your room: store/retrieve move items between pack "
					+ "and chest, inventory/equip sort your gear, rest restores "
					+ "slots/pool (not HP), back goes downstairs. 'map' shows "
					+ "discovered places.", Style.COMMAND);
			return 0;
		}
		com.rohzek.rpg.game.dungeon.Direction move = parseDirection(choice);
		if (move != null)
		{
			Typewriter.Type("The only way out is south, downstairs. 'back' "
					+ "works too.", Style.WARNING);
			return 0;
		}
		Typewriter.Type("Try: store <item>, retrieve <item>, inventory, equip, "
				+ "rest, look around, examine chest, back, save and quit.",
				Style.WARNING);
		return 0;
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
			Typewriter.Type(town().alive(TownNpc.ERIKA)
					? "\"Rent the room first, " + this.character.name
							+ ". Two gold, your lifetime.\""
					: "The room is locked, and no one is left to rent it to you.",
					Style.WARNING);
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
			Typewriter.Type(town().alive(TownNpc.ERIKA)
					? "\"Rent the room first, " + this.character.name
							+ ". Two gold, your lifetime. What's stored stays "
							+ "stored until then.\""
					: "The room is locked, and no one is left to rent it to you. "
							+ "What was stored was left in the common room.",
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

	/** Long rest in the inn room: slots/pool/features back, HP unchanged. */
	private void restAtInn()
	{
		if (!this.character.innRoomAccess)
		{
			Typewriter.Type(town().alive(TownNpc.ERIKA)
					? "\"Rent the room first, " + this.character.name
							+ ". Two gold, your lifetime -- then rest whenever.\""
					: "The room upstairs is locked, and no one is left to rent "
							+ "it to you. No rest to be had here.",
					Style.WARNING);
			return;
		}
		this.character.longRest();
		Typewriter.Type("You rest upstairs. Spell slots, Lay on Hands, and features are "
				+ "restored. HP stays " + this.character.health.current + "/"
				+ this.character.health.max + " -- Mousey heals wounds, for a sum.",
				Style.HEALING);
		saveCharacter();
	}

	/** Ali's spell shop: finite scrolls, learn permanently if allowed. */
	private void spellShopScreen()
	{
		io.clearScreen();
		if (!town().alive(TownNpc.ALI))
		{
			Typewriter.Type("\n" + TownDialogue.line(TownNpc.ALI,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name), Style.NPC);
			return;
		}
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.ALI,
				TownDialogue.greeting(TownNpc.ALI, town(), this.knownFace), town(),
				this.character.name), Style.NPC);
		if (!this.character.isCaster())
		{
			Typewriter.Type("\"A " + this.character.className() + ", " + this.character.name
					+ "? Browse all you like. The words won't stick without the gift.\"",
					Style.NPC);
		}
		while (true)
		{
			if (!town().alive(TownNpc.ALI) || this.character.health.current < 1)
			{
				return;
			}
			Typewriter.TypeInstant("\nScrolls (finite):", Style.TITLE);
			for (Map.Entry<String, Integer> entry : town().aliStock.entrySet())
			{
				com.rohzek.rpg.game.magic.Spells.Spell spell =
						com.rohzek.rpg.game.magic.Spells.byName(entry.getKey());
				if (spell == null)
				{
					continue;
				}
				boolean known = this.character.knownSpells.contains(spell.name());
				boolean allowed = spell.onList(this.character.className())
						&& (spell.level() == 0
								|| this.character.spellSlotsMax()[spell.level() - 1] > 0);
				Typewriter.TypeInstant("  " + spell.name() + " ("
						+ (spell.level() == 0 ? "cantrip" : "level " + spell.level()) + ") "
						+ town().aliStockNotation(spell.name()) + " -- "
						+ Money.describeCopper(town().feeCopper(TownNpc.ALI, spell.priceCopper()))
						+ " each"
						+ (known ? " [known]" : allowed ? "" : " [not for your class/level]")
						+ " " + spell.description(), Style.ITEM);
			}
			Typewriter.TypeInstant("Known: " + (this.character.knownSpells.isEmpty() ? "none"
					: String.join(", ", this.character.knownSpells)), Style.COMMAND);
			Typewriter.TypeInstant("Your purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			printActionOptions("[learn <spell> / talk / leave]");
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done"))
			{
				saveCharacter();
				town().save();
				return;
			}
			if (handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ALI)))
			{
				// Quest log / turn-in inside the service menu.
			} else if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ALI)))
			{
				// Resolved.
			} else if (isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) != null)
			{
				talkInService(TownNpc.ALI, text);
			} else if (text.equals("examine") || text.equals("sheet"))
			{
				printNpcSheet(TownNpc.ALI);
			} else if (text.startsWith("learn ") || text.startsWith("buy "))
			{
				learnSpell(text.replaceFirst("^(learn|buy)\\s+", "").trim());
			} else
			{
				Typewriter.Type("Try: learn fire bolt, talk, leave.", Style.WARNING);
			}
			saveCharacter();
			town().save();
			if (!pauseAndClear())
			{
				return;
			}
		}
	}

	private void learnSpell(String wanted)
	{
		com.rohzek.rpg.game.magic.Spells.Spell spell = null;
		for (String name : town().aliStock.keySet())
		{
			if (name.equalsIgnoreCase(wanted) && town().aliStock.get(name) > 0)
			{
				spell = com.rohzek.rpg.game.magic.Spells.byName(name);
			}
		}
		if (spell == null)
		{
			Typewriter.Type("\"No scroll by that name, " + this.character.name
					+ ". Finite stock, remember.\"", Style.WARNING);
			return;
		}
		if (this.character.knownSpells.contains(spell.name()))
		{
			Typewriter.Type("\"You already know " + spell.name() + ", "
					+ this.character.name + ".\"", Style.WARNING);
			return;
		}
		if (!spell.onList(this.character.className()))
		{
			Typewriter.Type("\"" + spell.name() + " isn't on the " + this.character.className()
					+ " list, " + this.character.name + ". I won't sell you words that "
					+ "won't stick.\"", Style.WARNING);
			return;
		}
		if (spell.level() > 0 && this.character.spellSlotsMax()[spell.level() - 1] <= 0)
		{
			Typewriter.Type("\"Level " + spell.level() + " magic is beyond you yet, "
					+ this.character.name + ". Come back stronger.\"", Style.WARNING);
			return;
		}
		int price = town().feeCopper(TownNpc.ALI, spell.priceCopper());
		Coins purse = this.character.inventory.coins();
		Coins.Transaction transaction = Coins.pay(purse, town().aliTill, price);
		if (transaction == null)
		{
			Typewriter.Type("\"" + Money.describeCopper(price) + ", " + this.character.name
					+ ". Knowledge has a price.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		town().aliStock.merge(spell.name(), -1, Integer::sum);
		this.character.knownSpells.add(spell.name());
		Typewriter.Type("You study the scroll until the words settle. Learned "
				+ spell.name() + " permanently. " + transaction.describe("You hand over"),
				Style.XP);
		printQuestMessages(Quests.refreshProgress(town(), this.character));
	}

	/** Mousey's church: healing for a small sum, exact coins. */
	private void churchScreen()
	{
		io.clearScreen();
		if (!town().alive(TownNpc.MOUSEY))
		{
			Typewriter.Type("\n" + TownDialogue.line(TownNpc.MOUSEY,
					TownDialogue.Situation.DEAD_PLACE, town(), this.character.name), Style.NPC);
			Typewriter.Type("No church healing without Mousey. Potions and your own "
					+ "spells will have to do.", Style.WARNING);
			return;
		}
		Typewriter.Type("\n" + TownDialogue.line(TownNpc.MOUSEY,
				TownDialogue.greeting(TownNpc.MOUSEY, town(), this.knownFace), town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!town().alive(TownNpc.MOUSEY) || this.character.health.current < 1)
			{
				return;
			}
			int missing = this.character.health.max - this.character.health.current;
			int perHp = town().feeCopper(TownNpc.MOUSEY, 10); // 1 sp per HP, opinion-adjusted
			Typewriter.TypeInstant("\nYou are at " + this.character.health.current + "/"
					+ this.character.health.max + " HP. Healing: "
					+ Money.describeCopper(perHp) + " per HP (full heal "
					+ Money.describeCopper(perHp * Math.max(0, missing)) + ").", Style.HEALING);
			Typewriter.TypeInstant("Your purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			printActionOptions("[heal / heal <hp> / donate <coins> / talk / leave]");
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				town().save();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done"))
			{
				saveCharacter();
				town().save();
				return;
			}
			if (handleQuestCommand(text, TownMap.tileForNpc(TownNpc.MOUSEY)))
			{
				// Quest log / turn-in inside the service menu.
			} else if (handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.MOUSEY)))
			{
				// Resolved.
			} else if (isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) != null)
			{
				talkInService(TownNpc.MOUSEY, text);
			} else if (text.equals("examine") || text.equals("sheet"))
			{
				printNpcSheet(TownNpc.MOUSEY);
			} else if (text.equals("donate") || text.startsWith("donate "))
			{
				donateAtChurch(text.substring("donate".length()).trim());
			} else if (text.equals("heal") || text.startsWith("heal "))
			{
				int amount = missing;
				if (text.startsWith("heal "))
				{
					try
					{
						amount = Integer.parseInt(text.substring(5).trim());
					} catch (NumberFormatException e)
					{
						Typewriter.Type("Heal how many HP?", Style.WARNING);
						continue;
					}
				}
				churchHeal(amount);
			} else
			{
				Typewriter.Type("Try: heal, heal 10, donate 5 gp, talk, leave.",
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

	private void churchHeal(int amount)
	{
		int missing = this.character.health.max - this.character.health.current;
		int heal = Math.max(0, Math.min(amount, missing));
		if (heal <= 0)
		{
			Typewriter.Type("\"You're whole already, " + this.character.name
					+ ". Save your coin.\"", Style.NPC);
			return;
		}
		int price = town().feeCopper(TownNpc.MOUSEY, 10) * heal;
		Coins purse = this.character.inventory.coins();
		Coins.Transaction transaction = Coins.pay(purse, town().churchTill, price);
		if (transaction == null)
		{
			Typewriter.Type("\"That would be " + Money.describeCopper(price) + ", "
					+ this.character.name + ". Heal fewer HP, or come back richer.\"",
					Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.character.health.Restore(heal);
		Typewriter.Type("Mousey's hands glow; wounds close. +" + heal + " HP ("
				+ this.character.health.current + "/" + this.character.health.max + "). "
				+ transaction.describe("You donate"), Style.HEALING);
	}

	private void equipScreen()
	{
		io.clearScreen();
		while (true)
		{
			Exploration.printInventory(this.character);
			printActionOptions("[equip <item> / equip <item> off hand / unequip <item> / back]");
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

	/** "random" typed (or tapped) means leave it blank, as prompts say. */
	private static String randomAsBlank(String input)
	{
		return input != null && input.trim().equalsIgnoreCase("random") ? "" : input;
	}

	// Character creation (original prompts preserved)
	public boolean GenerateCharacter()
	{
		while (true)
		{
			this.character = new Character();
			String halfElfBonus = null;

			Typewriter.Type("\nWhat is your character's gender?");
			Typewriter.Type("[1. Female / 2. Male / 3. Non-Binary / leave blank for random / or type your own]");
			String gender = readLine();
			if (gender == null)
			{
				return false;
			}
			this.character.ChooseGender(randomAsBlank(gender));

			Typewriter.Type("\nWhat is your character's name? (Leave blank for random name)");
			String name = readLine();
			if (name == null)
			{
				return false;
			}
			this.character.ChooseName(randomAsBlank(name));

			Typewriter.Type("\nWhat is your character's race? (Leave blank for random race)");
			Typewriter.Type(Races.RACES.toString());
			String race = readLine();
			if (race == null)
			{
				return false;
			}
			this.character.ChooseRace(race);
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
				this.character.AddLanguage(randomAsBlank(language));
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
				halfElfBonus = randomAsBlank(bonusStats);
			}

			Typewriter.Type("\nWhat is your character's class? (Leave blank for random class)");
			Typewriter.Type(Classes.CLASSES.toString());
			String characterClass = readLine();
			if (characterClass == null)
			{
				return false;
			}
			this.character.ChooseClass(characterClass);
			if (!chooseStats())
			{
				return false;
			}
			// Racial bonuses land after the scores are placed, and are shown.
			String beforeRacial = statLine();
			this.character.AddRacialStats(this.character.race);
			if (halfElfBonus != null)
			{
				this.character.AddBonusStats(halfElfBonus);
			}
			this.character.refreshAfterRacialBonuses();
			if (!statLine().equals(beforeRacial))
			{
				Typewriter.Type("\nWith " + this.character.race.name + " bonuses: " + statLine());
			}
			if (!chooseStartingSpells())
			{
				return false;
			}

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
			printActionOptions("[yes/no]");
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
				// Intro stays readable before arriving in town clears it.
				pauseAndClear();
				return true;
			}
		}
	}


	private String statLine()
	{
		com.rohzek.rpg.game.character.stats.Core c = this.character.stats.core;
		int[] values = { c.strength, c.dexterity, c.constitution, c.intelligence, c.wisdom, c.charisma };
		StringBuilder line = new StringBuilder();
		for (int i = 0; i < 6; i++)
		{
			if (i > 0) line.append("  ");
			line.append(StatAssignment.SHORT[i]).append(' ').append(values[i])
					.append(" (").append(StatAssignment.modifierText(values[i])).append(')');
		}
		return line.toString();
	}

	/**
	 * Customizable ability scores. Rolled uses the game's original dice
	 * (straight d20s) -- placement is new, power is not. NPCs never come
	 * through here; they stay randomly rolled.
	 */
	private boolean chooseStats()
	{
		String className = this.character.className();
		while (true)
		{
			Typewriter.Type("\nHow do you want your ability scores?");
			Typewriter.Type("1) Rolled array -- roll six d20s (the game's classic dice) and place them yourself [default]");
			Typewriter.Type("2) Standard array -- 15, 14, 13, 12, 10, 8, placed by you");
			Typewriter.Type("3) Point buy -- 27 points, scores 8-15");
			Typewriter.Type("4) Classic -- fully random, in order, no choosing");
			String mode = readLine();
			if (mode == null)
			{
				return false;
			}
			mode = mode.trim().toLowerCase(java.util.Locale.ROOT);
			if (mode.isEmpty() || mode.equals("1") || mode.startsWith("roll"))
			{
				java.util.List<Integer> scores = StatAssignment.rollArray();
				Typewriter.Type("\nYou rolled: " + StatAssignment.describeArray(scores));
				if (assignArray(scores, className)) return true;
				if (lastInputWasEof) return false;
			}
			else if (mode.equals("2") || mode.startsWith("standard"))
			{
				java.util.List<Integer> scores = StatAssignment.standardArray();
				Typewriter.Type("\nStandard array: " + StatAssignment.describeArray(scores));
				if (assignArray(scores, className)) return true;
				if (lastInputWasEof) return false;
			}
			else if (mode.equals("3") || mode.startsWith("point"))
			{
				if (pointBuy(className)) return true;
				if (lastInputWasEof) return false;
			}
			else if (mode.equals("4") || mode.startsWith("classic") || mode.startsWith("random"))
			{
				this.character.GenerateStats();
				Typewriter.Type("\nThe dice decide: " + statLine());
				return true;
			}
			else
			{
				Typewriter.Type("Please enter 1, 2, 3, or 4.", Style.WARNING);
			}
		}
	}

	private boolean lastInputWasEof = false;

	/** Assign each array score to a stat; undo/restart/auto supported. */
	private boolean assignArray(java.util.List<Integer> scores, String className)
	{
		while (true)
		{
			java.util.List<Integer> remaining = new java.util.ArrayList<>(scores);
			java.util.Map<String, Integer> assigned = new java.util.LinkedHashMap<>();
			java.util.List<String> order = new java.util.ArrayList<>();
			boolean restart = false;
			Typewriter.Type("A " + className + " usually wants their best scores in "
					+ StatAssignment.SHORT[StatAssignment.priorityFor(className)[0]] + " and "
					+ StatAssignment.SHORT[StatAssignment.priorityFor(className)[1]]
					+ ". Type 'auto' for a sensible placement.");
			while (assigned.size() < 6)
			{
				Typewriter.Type("\nRemaining scores: " + StatAssignment.describeArray(remaining));
				if (!assigned.isEmpty())
				{
					StringBuilder soFar = new StringBuilder("Placed: ");
					for (int i = 0; i < 6; i++)
					{
						Integer v = assigned.get(StatAssignment.STATS[i]);
						if (v != null) soFar.append(StatAssignment.SHORT[i]).append(' ').append(v).append("  ");
					}
					Typewriter.Type(soFar.toString().trim());
				}
				Typewriter.Type("Which stat gets which score? e.g. 'str 15' -- or 'auto', 'undo', 'restart'.");
				String input = readLine();
				if (input == null)
				{
					lastInputWasEof = true;
					return false;
				}
				input = input.trim().toLowerCase(java.util.Locale.ROOT);
				if (input.equals("auto"))
				{
					assigned = StatAssignment.autoAssign(className, scores);
					break;
				}
				if (input.equals("restart"))
				{
					restart = true;
					break;
				}
				if (input.equals("undo"))
				{
					if (order.isEmpty())
					{
						Typewriter.Type("Nothing to undo yet.", Style.WARNING);
					}
					else
					{
						String stat = order.remove(order.size() - 1);
						remaining.add(assigned.remove(stat));
					}
					continue;
				}
				String[] parts = input.split("\\s+");
				int statIdx = parts.length == 2 ? StatAssignment.statIndex(parts[0]) : -1;
				Integer value = null;
				if (parts.length == 2)
				{
					try { value = Integer.valueOf(parts[1]); } catch (NumberFormatException e) { value = null; }
				}
				if (statIdx < 0 || value == null)
				{
					Typewriter.Type("Try e.g. 'dex 14', 'auto', 'undo', or 'restart'.", Style.WARNING);
					continue;
				}
				String stat = StatAssignment.STATS[statIdx];
				if (assigned.containsKey(stat))
				{
					Typewriter.Type(StatAssignment.SHORT[statIdx] + " already has " + assigned.get(stat)
							+ ". Undo first if you want to change it.", Style.WARNING);
					continue;
				}
				if (!remaining.remove(value))
				{
					Typewriter.Type(value + " is not among your remaining scores.", Style.WARNING);
					continue;
				}
				assigned.put(stat, value);
				order.add(stat);
			}
			if (restart)
			{
				continue;
			}
			this.character.applyAssignedStats(assigned);
			Typewriter.Type("\nPlaced: " + statLine());
			return true;
		}
	}

	private boolean pointBuy(String className)
	{
		while (true)
		{
			int[] scores = { 8, 8, 8, 8, 8, 8 };
			boolean restart = false;
			Typewriter.Type("Point buy: 27 points. Costs: 9=1, 10=2, 11=3, 12=4, 13=5, 14=7, 15=9. "
					+ "Type e.g. 'str 15', 'auto' for a sensible spread, 'done' when happy, 'restart'.");
			while (true)
			{
				int spent = StatAssignment.pointBuyTotal(scores);
				StringBuilder line = new StringBuilder();
				for (int i = 0; i < 6; i++)
				{
					if (i > 0) line.append("  ");
					line.append(StatAssignment.SHORT[i]).append(' ').append(scores[i]);
				}
				Typewriter.Type("\n" + line + "   (" + (StatAssignment.POINT_BUY_BUDGET - spent) + " points left)");
				String input = readLine();
				if (input == null)
				{
					lastInputWasEof = true;
					return false;
				}
				input = input.trim().toLowerCase(java.util.Locale.ROOT);
				if (input.equals("restart"))
				{
					restart = true;
					break;
				}
				if (input.equals("auto"))
				{
					// 15/14/13/12/10/8 costs exactly 27.
					java.util.Map<String, Integer> assigned =
							StatAssignment.autoAssign(className, StatAssignment.standardArray());
					for (int i = 0; i < 6; i++) scores[i] = assigned.get(StatAssignment.STATS[i]);
					continue;
				}
				if (input.equals("done") || input.isEmpty())
				{
					if (spent < StatAssignment.POINT_BUY_BUDGET)
					{
						Typewriter.Type("You still have " + (StatAssignment.POINT_BUY_BUDGET - spent)
								+ " unspent points. Type 'done' again to keep them unspent, or spend them.");
						String confirm = readLine();
						if (confirm == null) { lastInputWasEof = true; return false; }
						if (!confirm.trim().equalsIgnoreCase("done")) continue;
					}
					java.util.Map<String, Integer> assigned = new java.util.LinkedHashMap<>();
					for (int i = 0; i < 6; i++) assigned.put(StatAssignment.STATS[i], scores[i]);
					this.character.applyAssignedStats(assigned);
					Typewriter.Type("\nBought: " + statLine());
					return true;
				}
				String[] parts = input.split("\\s+");
				int statIdx = parts.length == 2 ? StatAssignment.statIndex(parts[0]) : -1;
				Integer value = null;
				if (parts.length == 2)
				{
					try { value = Integer.valueOf(parts[1]); } catch (NumberFormatException e) { value = null; }
				}
				if (statIdx < 0 || value == null || StatAssignment.pointBuyCost(value) < 0)
				{
					Typewriter.Type("Try e.g. 'wis 14' (scores 8-15), 'auto', 'done', or 'restart'.", Style.WARNING);
					continue;
				}
				int[] trial = scores.clone();
				trial[statIdx] = value;
				if (!StatAssignment.pointBuyValid(trial))
				{
					Typewriter.Type("That would cost " + StatAssignment.pointBuyTotal(trial)
							+ " of 27 points. Lower something else first.", Style.WARNING);
					continue;
				}
				scores = trial;
			}
			if (!restart) return false;
		}
	}

	/** Casters pick starting spells from their class list (or keep defaults). */
	private boolean chooseStartingSpells()
	{
		String className = this.character.className();
		java.util.List<String> defaults = com.rohzek.rpg.game.magic.Spells.startingKnown(className);
		if (defaults.isEmpty())
		{
			return true;
		}
		java.util.List<String> options = new java.util.ArrayList<>();
		for (com.rohzek.rpg.game.magic.Spells.Spell spell : com.rohzek.rpg.game.magic.Spells.forClass(className))
		{
			if (spell.level() <= 1)
			{
				options.add(spell.name());
			}
		}
		Typewriter.Type("\nAs a " + className + " you start knowing " + defaults.size() + " spells: "
				+ String.join(", ", defaults) + ".");
		Typewriter.Type("Press enter to keep those, or type 'choose' to pick your own from: "
				+ String.join(", ", options) + ".");
		String input = readLine();
		if (input == null)
		{
			return false;
		}
		if (!input.trim().equalsIgnoreCase("choose"))
		{
			// Keeping the defaults must actually grant them now, so the
			// confirmation screen (which prints before the starting
			// loadout) shows them instead of "none".
			this.character.knownSpells = new java.util.ArrayList<>(defaults);
			return true;
		}
		java.util.List<String> picked = new java.util.ArrayList<>();
		while (picked.size() < defaults.size())
		{
			Typewriter.Type("Pick spell " + (picked.size() + 1) + " of " + defaults.size()
					+ " (name, or 'undo'):");
			String pick = readLine();
			if (pick == null)
			{
				return false;
			}
			pick = pick.trim();
			if (pick.equalsIgnoreCase("undo"))
			{
				if (!picked.isEmpty()) picked.remove(picked.size() - 1);
				continue;
			}
			String match = null;
			for (String option : options)
			{
				if (option.equalsIgnoreCase(pick)) match = option;
			}
			if (match == null)
			{
				Typewriter.Type("That is not on the " + className + " list above.", Style.WARNING);
				continue;
			}
			if (picked.contains(match))
			{
				Typewriter.Type("You already picked " + match + ".", Style.WARNING);
				continue;
			}
			picked.add(match);
		}
		this.character.knownSpells = picked;
		Typewriter.Type("You know: " + String.join(", ", picked) + ". Ali in town can teach you more.");
		return true;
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
