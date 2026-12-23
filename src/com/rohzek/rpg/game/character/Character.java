package com.rohzek.rpg.game.character;

import java.util.List;

import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.alignment.Alignments;
import com.rohzek.rpg.game.character.classes.Classes;
import com.rohzek.rpg.game.character.classes.IClass;
import com.rohzek.rpg.game.character.health.Health;
import com.rohzek.rpg.game.character.language.Languages;
import com.rohzek.rpg.game.character.mana.Mana;
import com.rohzek.rpg.game.character.race.Race;
import com.rohzek.rpg.game.character.race.Races;
import com.rohzek.rpg.game.character.religion.God;
import com.rohzek.rpg.game.character.religion.Gods;
import com.rohzek.rpg.game.character.stats.Stats;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Typewriter;

public class Character
{
	public String name = "";
	public String gender = "";
	public Health health;
	public Mana mana;
	public int ac = 0;
	public int level = 0;
	public int experience = 0;
	public Stats stats;
	public Race race;
	public IClass character_class;
	public List<Magic> magicks;
	public Inventory inventory;
	public int battles = 0;
	/** Deepest dungeon floor reached (0 = never entered). */
	public int deepestFloor = 0;
	/** Bosses beaten, ever. Rose's shipments improve as this grows. */
	public int bossesBeaten = 0;
	/**
	 * Paid Erika 2 gp for the inn room: access for THIS character's
	 * lifetime. The stored items persist in the town save across
	 * characters, but each new character pays again.
	 */
	public boolean innRoomAccess = false;
	/** Where in town this character is standing (TownMap tile id). */
	public String townTile = "gate";

	public Character()
	{
		this.stats = new Stats(this);
		this.health = new Health();
		this.mana = new Mana();
		this.race = null;
		this.inventory = new Inventory();
	}

	public Character(String name, String gender, Health health, Mana mana, int ac, int level, int experience,
			Stats stats, Race race, IClass character_class, List<Magic> magicks, Inventory inventory, int battles)
	{
		this.name = name;
		this.gender = gender;
		this.health = health;
		this.ac = ac;
		this.mana = mana;
		this.level = level;
		this.experience = experience;
		this.stats = stats;
		this.race = race;
		this.character_class = character_class;
		this.magicks = magicks;
		this.inventory = inventory;
		this.battles = battles;
	}

	public Character copy()
	{
		Character copied = new Character(this.name, this.gender, this.health.copy(), this.mana.copy(), this.ac,
				this.level, this.experience, this.stats, this.race, this.character_class, this.magicks,
				this.inventory.copy(), this.battles);
		copied.deepestFloor = this.deepestFloor;
		copied.bossesBeaten = this.bossesBeaten;
		copied.innRoomAccess = this.innRoomAccess;
		copied.townTile = this.townTile;
		return copied;
	}

	/**
	 * AC is 10 + Dexterity modifier plus equipped armor/shield, with
	 * diminishing stacking (see Inventory.armorClassBonus). Called
	 * whenever equipment changes.
	 */
	public int recalculateAC()
	{
		this.ac = 10 + this.stats.core.GetDexterityMod() + this.inventory.armorClassBonus();
		return this.ac;
	}

	/**
	 * A new character starts with nothing but a dagger and a randomized
	 * purse: (2d6+2) x 5 gold, plus a little silver and copper. The
	 * merchant outside the dungeon is where a lucky roll turns into gear.
	 * Returns a line describing the roll, for character creation.
	 */
	public String grantStartingLoadout()
	{
		this.inventory = new Inventory();
		this.inventory.main_hand = Items.DAGGER.copy();
		int goldRoll = Rng.roll("2d6") + 2;
		this.inventory.gold = goldRoll * 5;
		this.inventory.silver = Rng.roll("1d10");
		this.inventory.copper = Rng.roll("1d20");
		this.recalculateAC();
		return "You start with a dagger and a purse of " + Money.describe(this.inventory)
				+ " (rolled " + goldRoll + " on 2d6+2, times 5 gold).";
	}

	public void GainEXP(int xp)
	{
		this.experience += xp;
		if (this.experience >= this.CalculateExperience())
		{
			this.LevelUp();
		}
	}

	private int CalculateExperience()
	{
		int scale = 150;
		return (int) (scale * Math.pow(this.level + 1, 2.0) - scale * (this.level + 1));
	}

	public void LevelUp()
	{
		this.level++;
		int increase = Rng.roll(this.character_class.getHitDice());
		this.health.max += increase;
		this.health.Restore(increase);
		Typewriter.Type(this.name + " has leveled up!", Style.XP);
		Typewriter.Type(this.name + " is now level " + this.level, Style.XP);
	}

	public int CalculateProficiency()
	{
		return (int) Math.floor(2.0 + 0.25 * (this.level - 2));
	}

	public void CalculateBaseAC()
	{
		this.recalculateAC();
	}

	public void ChooseClass(String className)
	{
		for (IClass cls : Classes.CLASSES)
		{
			if (cls.getName().equalsIgnoreCase(className))
			{
				this.character_class = cls;
				return;
			}
		}

		this.character_class = Classes.CLASSES.get(Rng.nextInt(Classes.CLASSES.size()));
	}

	public void ChooseName(String name)
	{
		if (name.length() < 1)
		{
			String[] randomMaleNames = { "Alexandre", "Rey", "Kyle", "Normas", "Gunter", "Guy", "Conrad", "Gilbert",
					"Chad", "Jean" };
			String[] randomFemaleNames = { "Heather", "Oriel", "Katherine", "Juliana", "Eloise", "Eleanor",
					"Griella", "Emma", "Eva", "Elizabeth" };
			if (this.gender.equalsIgnoreCase("male"))
			{
				this.name = randomMaleNames[Rng.nextInt(randomMaleNames.length)];
			} else if (this.gender.equalsIgnoreCase("female"))
			{
				this.name = randomFemaleNames[Rng.nextInt(randomFemaleNames.length)];
			} else
			{
				int ran = Rng.nextInt(100) + 1;
				if (ran > 51)
				{
					this.name = randomMaleNames[Rng.nextInt(randomMaleNames.length)];
				} else
				{
					this.name = randomFemaleNames[Rng.nextInt(randomFemaleNames.length)];
				}
			}
		} else
		{
			this.name = name;
		}
	}

	public void ChooseGender(String name)
	{
		if (name.length() < 1)
		{
			int number = Rng.nextInt(100) + 1;
			if (number < 51)
			{
				this.gender = "Female";
			} else
			{
				this.gender = "Male";
			}
		} else if (name.toLowerCase().contains("f"))
		{
			this.gender = "Female";
		} else if (name.toLowerCase().contains("m"))
		{
			this.gender = "Male";
		} else
		{
			this.gender = "Non-Binary";
		}
	}

	public void ChooseRace(String name)
	{
		for (Race race : Races.RACES)
		{
			boolean halfElfAlias = name.equalsIgnoreCase("half elf") && race.name.equalsIgnoreCase("half-elf");
			boolean halfOrcAlias = name.equalsIgnoreCase("half orc") && race.name.equalsIgnoreCase("half-orc");
			if (halfElfAlias || halfOrcAlias || race.name.equalsIgnoreCase(name))
			{
				this.race = race.copy();
				Races.GeneratePhysicalProperties(this.race);
				return;
			}
		}

		this.GenerateRandomRace();
	}

	public void AddRacialStats(Race race)
	{
		// NOTE (known bug, intentionally not fixed in the cleanup pass):
		// ChooseRace stores a copy, so these identity comparisons against
		// the Races table never match, and GenerateStats re-rolls every
		// stat afterwards anyway. Racial bonuses currently have no effect.
		// Fixing that changes game balance, so it belongs in its own change.
		if (race == Races.DRAGONBORN)
		{
			this.AddBonusStats("strength", 2);
			this.AddBonusStats("charisma", 1);
		}

		if (race == Races.DWARF)
		{
			this.AddBonusStats("constitution", 2);
		}

		if (race == Races.ELF || race == Races.HALFLING)
		{
			this.AddBonusStats("dexterity", 2);
		}

		if (race == Races.GNOME)
		{
			this.AddBonusStats("intelligence", 2);
		}

		if (race == Races.HALF_ORC)
		{
			this.AddBonusStats("strength", 2);
			this.AddBonusStats("constitution", 1);
		}

		if (race == Races.HUMAN)
		{
			this.AddBonusStats("strength", 1);
			this.AddBonusStats("dexterity", 1);
			this.AddBonusStats("constitution", 1);
			this.AddBonusStats("intelligence", 1);
			this.AddBonusStats("wisdom", 1);
			this.AddBonusStats("charisma", 1);
		}

		if (race == Races.TIEFLING)
		{
			this.AddBonusStats("charisma", 2);
			this.AddBonusStats("intelligence", 1);
		}
	}

	public void AddLanguage(String name)
	{
		for (String language : Languages.LANGUAGES)
		{
			for (String known : this.race.languages)
			{
				if (known.equalsIgnoreCase(name))
				{
					this.GenerateRandomLanguage();
					return;
				}
			}
			if (language.equalsIgnoreCase(name))
			{
				this.race.languages.add(language);
				return;
			}
		}

		this.GenerateRandomLanguage();
	}

	public void AddBonusStats(String names)
	{
		AddBonusStats(names, 1);
	}

	public void AddBonusStats(String names, int amount)
	{
		for (String stat : names.toLowerCase().split("\\s+"))
		{
			switch (stat)
			{
			case "constitution":
				this.stats.core.constitution += amount;
				break;
			case "wisdom":
				this.stats.core.wisdom += amount;
				break;
			case "intelligence":
				this.stats.core.intelligence += amount;
				break;
			case "charisma":
				this.stats.core.charisma += amount;
				break;
			case "strength":
				this.stats.core.strength += amount;
				break;
			case "dexterity":
				this.stats.core.dexterity += amount;
				break;
			default:
				break;
			}
		}
	}

	public void setGod(String name)
	{
		for (God god : Gods.GODS)
		{
			if (god.name.equalsIgnoreCase(name))
			{
				this.character_class.setGod(god);
				return;
			}
		}

		this.GenerateRandomGod();
	}

	public void setAlignment(String name)
	{
		for (Alignment alignment : Alignments.ALIGNMENTS)
		{
			if (alignment.name.equalsIgnoreCase(name))
			{
				this.character_class.setAlignment(alignment);
				return;
			}
		}

		this.GenerateRandomAlignment();
	}

	private void GenerateRandomGod()
	{
		if (this.character_class.getName().equalsIgnoreCase("paladin"))
		{
			int number = Rng.nextInt(100) + 1;
			if (number >= 50)
			{
				this.character_class.setGod(Gods.PELOR);
			} else
			{
				this.character_class.setGod(Gods.WEE_JAS);
			}
		} else
		{
			this.character_class.setGod(Gods.GODS.get(Rng.nextInt(Gods.GODS.size())));
		}
	}

	private void GenerateRandomAlignment()
	{
		if (this.character_class.getName().equalsIgnoreCase("paladin"))
		{
			this.character_class.setAlignment(Alignments.LAWFUL_GOOD);
		} else
		{
			this.character_class
					.setAlignment(Alignments.ALIGNMENTS.get(Rng.nextInt(Alignments.ALIGNMENTS.size())));
		}
	}

	private void GenerateRandomRace()
	{
		this.race = Races.RACES.get(Rng.nextInt(Races.RACES.size())).copy();
		Races.GeneratePhysicalProperties(this.race);
	}

	public void GenerateRandomLanguage()
	{
		String language = Languages.LANGUAGES.get(Rng.nextInt(Languages.LANGUAGES.size()));
		// Bug fix: this compared strings with ==, so it could hand out a
		// language the character already knew.
		while (this.race.languages.contains(language))
		{
			language = Languages.LANGUAGES.get(Rng.nextInt(Languages.LANGUAGES.size()));
		}
		this.race.languages.add(language);
	}

	public void GenerateStats()
	{
		this.level = 1;
		this.experience = 0;
		this.stats.core.strength = Rng.roll("d20");
		this.stats.core.dexterity = Rng.roll("d20");
		this.stats.core.constitution = Rng.roll("d20");
		this.stats.core.intelligence = Rng.roll("d20");
		this.stats.core.wisdom = Rng.roll("d20");
		this.stats.core.charisma = Rng.roll("d20");
		this.GenerateVitality();
		this.CalculateBaseAC();
	}

	public void GenerateVitality()
	{
		int value = this.character_class.getBaseHP() + this.stats.core.GetConstitutionMod();
		this.health.max = value < 1 ? 1 : value;
		this.health.current = this.health.max;
		value = this.character_class.getBaseMP() + this.stats.core.GetIntelligenceMod();
		this.mana.max = value < 1 ? 1 : value;
		this.mana.current = this.mana.max;
	}

	public String toString()
	{
		return "\nName: " + this.name + '\n' + "Gender: " + this.gender + '\n' + "Race: " + this.race + '\n'
				+ "Class: " + this.character_class + "\n" + "Age: " + this.race.age + "\n" + "Height: "
				+ this.race.getHeight(Settings.measurements) + "\n" + "Weight: "
				+ this.race.getWeight(Settings.measurements) + "\n" + "\n" + "Languages: " + this.race.languages
				+ "\n" + "HP: " + this.health.current + "\n" + "MP: " + this.mana.current + "\n" + "Level: "
				+ this.level + "\n" + "Experience: " + this.experience + "\n" + this.stats;
	}
}
