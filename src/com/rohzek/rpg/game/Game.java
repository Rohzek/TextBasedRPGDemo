package com.rohzek.rpg.game;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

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
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.town.Merchant;
import com.rohzek.rpg.util.GameIO;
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
		io.setTitle("RPG " + RPGGame.VERSION);
		Typewriter.Type("\n=== Text Based RPG " + RPGGame.VERSION + " ===");
		if (!this.saves.isEmpty())
		{
			Typewriter.Type("Saved characters: " + saveNames());
		}
		Typewriter.Type("[new / load / quit]");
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
				Typewriter.Type("No save by that name. [new / load / quit]");
				continue;
			}
			if (loadByName(input.trim()))
			{
				return true;
			}
			Typewriter.Type("Type 'new' to create a character, 'load' to load one, or 'quit'.");
		}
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
				Exploration.Result result = new Exploration(io, this.character, run.dungeon,
						run.currentRoomId, run.previousRoomId, run.bossDefeated).run();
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
			Typewriter.Type("\nYou emerge into daylight, loot banked and character saved. "
					+ "Marta is already eyeing your pack.");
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
		RunSave.deleteCharacterAndRun(name);
		this.saves.removeIf(save -> save.getFileName().toString()
				.equals(RunSave.charFile(name).getFileName().toString()));
		Typewriter.Type("\n*** GAME OVER ***");
		Typewriter.Type(name + fate + " Death is permanent: the character and everything "
				+ "they carried are gone.");
	}

	// ------------------------------------------------------------------
	// Town
	// ------------------------------------------------------------------

	private void townLoop()
	{
		while (true)
		{
			io.setTitle("RPG " + RPGGame.VERSION + " -- Town -- " + this.character.name
					+ " HP: " + this.character.health.current + "/" + this.character.health.max);
			Typewriter.Type("\n=== Town ===");
			Typewriter.Type(this.character.name + " -- HP " + this.character.health.current + "/"
					+ this.character.health.max + ", AC " + this.character.recalculateAC()
					+ ", purse " + Money.describe(this.character.inventory));
			Typewriter.Type("[merchant / equip / inventory / character / dungeon / save and quit]");
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				return;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.startsWith("equip ") || choice.startsWith("unequip "))
			{
				// Direct equip from town, without opening the screen.
				boolean unequip = choice.startsWith("unequip ");
				String wanted = choice.substring(unequip ? 8 : 6).replaceFirst("^the ", "").trim();
				if (unequip)
				{
					Typewriter.Type(this.character.inventory.unequip(wanted));
					this.character.recalculateAC();
				} else
				{
					boolean offHand = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
					if (offHand)
					{
						wanted = wanted.replaceAll(" off ?hand$", "").trim();
					}
					Item item = Items.findIn(this.character.inventory.items, wanted);
					if (item == null)
					{
						Typewriter.Type("You don't have \"" + wanted + "\" in your pack.");
					} else
					{
						String message = offHand ? this.character.inventory.EquipOffHand(item)
								: this.character.inventory.equip(item);
						Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")");
					}
				}
				saveCharacter();
				continue;
			}
			switch (choice)
			{
			case "merchant":
			case "shop":
			case "store":
			case "m":
				merchantScreen();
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
			case "sheet":
				Exploration.printCharacter(this.character);
				break;
			case "dungeon":
			case "enter":
			case "enter dungeon":
			case "delve":
				if (!enterDungeon())
				{
					return;
				}
				break;
			case "save":
			case "save and quit":
			case "quit":
			case "exit":
				saveCharacter();
				Typewriter.Type("Saved. See you next time, " + this.character.name + ".");
				return;
			default:
				Typewriter.Type("Commands: merchant, equip, inventory, character, dungeon, save and quit.");
				break;
			}
		}
	}

	/** True = back to town, false = leave town loop (death/quit mid-run). */
	private boolean enterDungeon()
	{
		// Resting in town between runs restores you.
		this.character.health.Restore(this.character.health.max);
		this.character.mana.Restore(this.character.mana.max);
		long seed = Rng.random().nextLong();
		Dungeon dungeon = Dungeon.generate(seed, 1);
		Typewriter.Type("\nYou descend into the dark. The entrance seals behind you -- "
				+ "the only way out is through the boss. Death is permanent.");
		Exploration.Result result = new Exploration(io, this.character, dungeon).run();
		return afterRun(result);
	}

	// ------------------------------------------------------------------
	// Merchant and equip screens
	// ------------------------------------------------------------------

	private void merchantScreen()
	{
		Merchant merchant = new Merchant();
		Typewriter.Type("\n" + Merchant.NAME + " grins. \"Going down again? "
				+ "Buy something sharp. I pay half value for loot.\"");
		while (true)
		{
			List<Item> stock = merchant.stock();
			Typewriter.Type("\nYour purse: " + Money.describe(this.character.inventory));
			for (int i = 0; i < stock.size(); i++)
			{
				Item item = stock.get(i);
				Typewriter.Type("  " + (i + 1) + ". " + item.name + " -- "
						+ Money.describeCopper(Money.priceCopper(item)));
			}
			if (!this.character.inventory.items.isEmpty())
			{
				List<String> sellable = new ArrayList<>();
				for (Item item : this.character.inventory.items)
				{
					sellable.add(item.name + " (" + Money.describeCopper(Money.sellPriceCopper(item)) + ")");
				}
				Typewriter.Type("In your pack (sell at half): " + String.join(", ", sellable));
			}
			Typewriter.Type("[buy <name or number> / sell <name> / leave]");
			String input = readLine();
			if (input == null)
			{
				saveCharacter();
				return;
			}
			String text = input.trim().toLowerCase(Locale.ROOT);
			if (text.equals("leave") || text.equals("back") || text.equals("done") || text.equals("exit"))
			{
				saveCharacter();
				return;
			}
			if (text.startsWith("buy "))
			{
				String wanted = text.substring(4).trim();
				Item item = null;
				try
				{
					int index = Integer.parseInt(wanted) - 1;
					if (index >= 0 && index < stock.size())
					{
						item = stock.get(index);
					}
				} catch (NumberFormatException notANumber)
				{
					item = Items.findIn(stock, wanted);
				}
				Typewriter.Type(item == null ? "\"I don't stock that.\""
						: merchant.buy(this.character, item));
				continue;
			}
			if (text.startsWith("sell "))
			{
				String wanted = text.substring(5).trim();
				Item item = Items.findIn(this.character.inventory.items, wanted);
				Typewriter.Type(item == null
						? "\"Nothing by that name in your pack. Unequip it first if you're wearing it.\""
						: merchant.sell(this.character, item));
				continue;
			}
			Typewriter.Type("Try: buy longsword, buy 3, sell dagger, or leave.");
		}
	}

	private void equipScreen()
	{
		while (true)
		{
			Exploration.printInventory(this.character);
			Typewriter.Type("[equip <item> / equip <item> off hand / unequip <item> / back]");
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
				Item item = Items.findIn(this.character.inventory.items, wanted);
				if (item == null)
				{
					Typewriter.Type("You don't have \"" + wanted + "\" in your pack.");
				} else
				{
					String message = offHand ? this.character.inventory.EquipOffHand(item)
							: this.character.inventory.equip(item);
					Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")");
				}
				continue;
			}
			if (text.startsWith("unequip "))
			{
				String wanted = text.substring(8).trim();
				Typewriter.Type(this.character.inventory.unequip(wanted));
				this.character.recalculateAC();
				continue;
			}
			Typewriter.Type("Try: equip longsword, equip wooden buckler off hand, unequip dagger, back.");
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
				Typewriter.Type("Marta the Merchant waits outside the dungeon if you'd like to spend it first.");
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
					enemy.hp = Rng.roll(candidate.hitDie);
				}
			}

			int ac = 0;
			for (Armor armor : Items.LEATHER_SET)
			{
				ac += armor.armorClass;
			}
			ac += Items.IRON_KITE.armorClass;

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
			Typewriter.Type("\nPress Enter to continue...\n");
			if (readLine() == null)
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
