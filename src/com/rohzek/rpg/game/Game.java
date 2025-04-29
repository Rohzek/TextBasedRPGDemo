package com.rohzek.rpg.game;

import java.io.File;
import java.util.Iterator;
import java.util.Scanner;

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
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.Save;

@SuppressWarnings("rawtypes")
public class Game
{
	Scanner scanner;
	Character character;
	Dungeon dungeon;
	Combat combat;

	public Game()
	{
		this.scanner = RPGGame.scanner;
		this.character = RPGGame.character;
		this.dungeon = RPGGame.dungeon;
		this.combat = RPGGame.combat;
		this.StartGame();
	}

	public void StartGame()
	{
		Typewriter.Type("Hello, and welcome to " + RPGGame.game_name);
		Typewriter.Type(RPGGame.game_name + " is a fantasy RPG dungeon crawler.");
		if (RPGGame.saves.size() > 0)
		{
			Typewriter.Type("\nI notice you have a character saved. Would you like to load it?");
			Typewriter.Type("[yes/no]");
			String loadresponse = this.scanner.nextLine();
			if (loadresponse.toLowerCase().contains("yes"))
			{
				Typewriter.Type("\nWhich game would you like to load?");
				Typewriter.Type(RPGGame.saves.toString());
				String saveToLoad = this.scanner.nextLine();
				Iterator var4 = RPGGame.saves.iterator();

				while (var4.hasNext())
				{
					File name = (File) var4.next();
					if (name.getName().toLowerCase().contains(saveToLoad.toLowerCase()))
					{
						Typewriter.Type("\nLoading " + name.getName() + "\n");
						this.character = Load.Read(name.getName());
						break;
					}
				}

				if (this.character == null)
				{
					Typewriter.Type("\nLoad character failed! Loading character generation...");
					this.GenerateCharacter();
				}
			} else
			{
				this.GenerateCharacter();
			}
		} else
		{
			Typewriter.Type("\nNo saved characters found. Generating a new one.");
			this.GenerateCharacter();
		}

		this.GenerateDungeon();
		this.RunGame();
	}

	public void GenerateCharacter()
	{
		for (boolean genChar = true; genChar; RPGGame.clrscr())
		{
			this.character = new Character();
			Typewriter.Type("\nWhat is your character's gender? (Leave blank for random gender)");
			this.character.ChooseGender(this.scanner.nextLine());
			Typewriter.Type("\nWhat is your character's name? (Leave blank for random name)");
			this.character.ChooseName(this.scanner.nextLine());
			Typewriter.Type("\nWhat is your character's race? (Leave blank for random race)");
			Typewriter.Type(Races.RACES.toString());
			this.character.ChooseRace(this.scanner.nextLine());
			this.character.AddRacialStats(this.character.race);
			if (this.character.race.name.toLowerCase().equals("human")
					|| this.character.race.name.toLowerCase().equals("half-elf")
					|| this.character.race.name.toLowerCase().equals("half elf"))
			{
				Typewriter.Type("\nAs a " + this.character.race.name
						+ " you get a language selection. What language would you like? (Leave blank for random language)");
				Typewriter.Type(Languages.LANGUAGES.toString());
				Typewriter.Type("(Please keep in mind that you already speak: " + this.character.race.languages + ")");
				this.character.AddLanguage(this.scanner.nextLine());
			}

			if (this.character.race.name.toLowerCase().equals("half-elf")
					|| this.character.race.name.toLowerCase().equals("half elf"))
			{
				Typewriter.Type("\nAs a " + this.character.race.name
						+ " you get a +1 to two ability scores. Which two would you like? (Leave blank for random selection)");
				Typewriter.Type(this.character.stats.core.STATS.toString());
				Typewriter.Type("(Please separate your choices with a space)");
				this.character.AddBonusStats(this.scanner.nextLine());
			}

			Typewriter.Type("\nWhat is your character's class? (Leave blank for random class)");
			Typewriter.Type(Classes.CLASSES.toString());
			this.character.ChooseClass(this.scanner.nextLine());
			this.character.GenerateStats();
			Typewriter.Type("\nWhat is your character's god or goddess? (Leave blank for random god)");
			Typewriter.Type(Gods.GODS.toString());
			this.character.setGod(this.scanner.nextLine());
			Typewriter.Type("\nWhat is your character's alignment? (Leave blank for random alignment)");
			Typewriter.Type(Alignments.ALIGNMENTS.toString());
			this.character.setAlignment(this.scanner.nextLine());
			RPGGame.clrscr();
			Typewriter.Type("\nCharacter Information:");
			Typewriter.Type(this.character.toString());
			Typewriter.Type("\nStart game with this character?");
			Typewriter.Type("[yes/no]");
			boolean acceptCharacter = this.scanner.nextLine().toLowerCase().contains("yes");
			if (acceptCharacter)
			{
				genChar = false;
				Save.Write(this.character, this.character.name + ".char");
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
		this.combat = new Combat(this.character);
		this.CombatTest();
	}

	public void CombatTest()
	{
		boolean runTest = true;

		while (runTest)
		{
			RPGGame.clrscr();
			Typewriter.Type("Combat Test 0.0.6-alpha");
			Typewriter.Type("Which enemy would you like to spawn?");
			Typewriter.Type(Enemies.ENEMIES.toString());
			String enemyName = this.scanner.nextLine().trim().toLowerCase();
			Enemy enemy = null;
			boolean temp = true;

			while (true)
			{
				while (temp)
				{
					if (!"kobold".equals(enemyName) && !"goblin".equals(enemyName) && !"hobgoblin".equals(enemyName)
							&& !"gnoll".equals(enemyName) && !"treasure chest".equals(enemyName))
					{
						Typewriter.Type("\nEnemy type not found. Please try again.\n");
						Typewriter.Type("\nWhich enemy would you like to spawn?");
						Typewriter.Type(Enemies.ENEMIES.toString());
						enemyName = this.scanner.nextLine().trim().toLowerCase();
					} else
					{
						temp = false;
					}
				}

				Iterator var6 = Enemies.ENEMIES.iterator();

				while (var6.hasNext())
				{
					Enemy e = (Enemy) var6.next();
					if (e.name.toLowerCase().equals(enemyName))
					{
						enemy = e.copy();
					}
				}

				int ac = 0;

				Armor armor;
				for (Iterator var7 = Items.LEATHER_SET.iterator(); var7.hasNext(); ac += armor.armorClass)
				{
					armor = (Armor) var7.next();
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
				this.scanner.nextLine();
				RPGGame.clrscr();
				this.combat.Encounter(enemy);
				break;
			}
		}

	}

	public void DungeonExplorationTest()
	{
	}
}
