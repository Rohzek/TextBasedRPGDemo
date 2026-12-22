package com.rohzek.rpg.game;

import java.nio.file.Path;
import java.util.List;
import java.util.stream.Collectors;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.alignment.Alignments;
import com.rohzek.rpg.game.character.classes.Classes;
import com.rohzek.rpg.game.character.language.Languages;
import com.rohzek.rpg.game.character.race.Races;
import com.rohzek.rpg.game.character.religion.Gods;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.enemies.Enemies;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Game flow: load or generate a character, generate a dungeon, then run
 * the combat test loop. Dungeon exploration is still the next phase; the
 * dungeon is generated but not yet walked through.
 *
 * All input comes through {@link GameIO} and all output through
 * {@link Typewriter}, which is what makes a web front end possible later.
 */
public class Game
{
	private final GameIO io;
	private final List<Path> saves;
	Character character;
	Dungeon dungeon;
	Combat combat;

	public Game(GameIO io, List<Path> saves)
	{
		this.io = io;
		this.saves = saves;
	}

	/** Next line of input, or null if the player quit / input ended. */
	private String readLine()
	{
		return io.readLine();
	}

	public void StartGame()
	{
		Typewriter.Type("Hello, and welcome to " + RPGGame.GAME_NAME);
		Typewriter.Type(RPGGame.GAME_NAME + " is a fantasy RPG dungeon crawler.");
		if (!saves.isEmpty())
		{
			Typewriter.Type("\nI notice you have a character saved. Would you like to load it?");
			Typewriter.Type("[yes/no]");
			String loadResponse = readLine();
			if (loadResponse == null)
			{
				return;
			}
			if (loadResponse.toLowerCase().contains("yes"))
			{
				Typewriter.Type("\nWhich game would you like to load?");
				Typewriter.Type(saves.stream().map(path -> path.getFileName().toString())
						.collect(Collectors.toList()).toString());
				String saveToLoad = readLine();
				if (saveToLoad == null)
				{
					return;
				}
				for (Path save : saves)
				{
					String fileName = save.getFileName().toString();
					if (fileName.toLowerCase().contains(saveToLoad.toLowerCase()))
					{
						Typewriter.Type("\nLoading " + fileName + "\n");
						this.character = Load.read(save);
						break;
					}
				}

				if (this.character == null)
				{
					Typewriter.Type("\nLoad character failed! Loading character generation...");
					if (!GenerateCharacter())
					{
						return;
					}
				}
			} else if (!GenerateCharacter())
			{
				return;
			}
		} else
		{
			Typewriter.Type("\nNo saved characters found. Generating a new one.");
			if (!GenerateCharacter())
			{
				return;
			}
		}

		this.GenerateDungeon();
		this.RunGame();
	}

	/** Returns false if input ended before a character was accepted. */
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
				Save.Write(this.character, this.character.name + ".char");
				return true;
			}
		}
	}

	public void GenerateDungeon()
	{
		this.dungeon = new Dungeon(10);
		this.dungeon.Generate();
	}

	public void RunGame()
	{
		this.combat = new Combat(io, this.character);
		this.CombatTest();
	}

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
			enemyName = enemyName.trim().toLowerCase();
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
				enemyName = enemyName.trim().toLowerCase();
				if (enemyName.equals("quit") || enemyName.equals("exit"))
				{
					return;
				}
			}

			Enemy enemy = null;
			for (Enemy candidate : Enemies.ENEMIES)
			{
				if (candidate.name.toLowerCase().equals(enemyName))
				{
					enemy = candidate.copy();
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
			if (!this.combat.Encounter(enemy))
			{
				return;
			}
		}
	}

	public void DungeonExplorationTest()
	{
		// Next phase: walk the generated dungeon. See docs/WEB_PORT.md and
		// the known dungeon bugs listed there before implementing.
	}
}
