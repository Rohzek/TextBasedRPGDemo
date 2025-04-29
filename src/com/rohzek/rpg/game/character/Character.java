package com.rohzek.rpg.game.character;

import java.util.Iterator;
import java.util.List;

import com.rohzek.rpg.RPGGame;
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
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.character.stats.Stats;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Typewriter;

@SuppressWarnings("rawtypes")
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
		return new Character(this.name, this.gender, this.health, this.mana, this.ac, this.level, this.experience,
				this.stats, this.race, this.character_class, this.magicks, this.inventory, this.battles);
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
		return (int) ((double) scale * Math.pow((double) (this.level + 1), 2.0D) - (double) (scale * (this.level + 1)));
	}

	public void LevelUp()
	{
		++this.level;
		int increase = RPGGame.dice.Roll(this.character_class.getHitDice());
		Health var10000 = this.health;
		var10000.max += increase;
		this.health.Restore(increase);
		Typewriter.Type(this.name + " has leveled up!");
		Typewriter.Type(this.name + " is now level " + this.level);
	}

	public int CalculateProficiency()
	{
		return (int) Math.floor(2.0D + 0.25D * (double) (this.level - 2));
	}

	public void CalculateBaseAC()
	{
		this.ac = 10 + this.stats.core.GetDexterityMod();
	}

	public void ChooseClass(String className)
	{
		Iterator var3 = Classes.CLASSES.iterator();

		while (var3.hasNext())
		{
			IClass cls = (IClass) var3.next();
			if (cls.getName().toLowerCase().equals(className.toLowerCase()))
			{
				this.character_class = cls;
				return;
			}
		}

		this.character_class = (IClass) Classes.CLASSES.get(RPGGame.random.nextInt(Classes.CLASSES.size()));
	}

	public void ChooseName(String name)
	{
		if (name.length() < 1)
		{
			String[] randomMaleNames = new String[]
			{ "Alexandre", "Rey", "Kyle", "Normas", "Gunter", "Guy", "Conrad", "Gilbert", "Chad", "Jean" };
			String[] randomFemaleNames = new String[]
			{ "Heather", "Oriel", "Katherine", "Juliana", "Eloise", "Eleanor", "Griella", "Emma", "Eva", "Elizabeth" };
			if (this.gender.toLowerCase().equals("male"))
			{
				this.name = randomMaleNames[RPGGame.random.nextInt(randomMaleNames.length)];
			} else if (this.gender.toLowerCase().equals("female"))
			{
				this.name = randomFemaleNames[RPGGame.random.nextInt(randomFemaleNames.length)];
			} else
			{
				int ran = RPGGame.random.nextInt(100) + 1;
				if (ran > 51)
				{
					this.name = randomMaleNames[RPGGame.random.nextInt(randomMaleNames.length)];
				} else
				{
					this.name = randomFemaleNames[RPGGame.random.nextInt(randomFemaleNames.length)];
				}
			}
		} else
		{
			this.name = name;
		}

	}

	public void ChooseGender(String name)
	{
		int number;
		if (name.length() < 1)
		{
			number = RPGGame.random.nextInt(100) + 1;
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
			number = RPGGame.random.nextInt(100) + 1;
			String g;
			if (number < 51)
			{
				g = "Female";
			} else
			{
				g = "Male";
			}

			g = "Non-Binary";
			
			this.gender = g;
		}

	}

	public void ChooseRace(String name)
	{
		Iterator var3 = Races.RACES.iterator();

		Race race;
		do
		{
			if (!var3.hasNext())
			{
				this.GenerateRandomRace();
				return;
			}

			race = (Race) var3.next();
		} while ((!name.toLowerCase().equals("half elf") || !race.name.toLowerCase().equals("half-elf"))
				&& (!name.toLowerCase().equals("half orc") || !race.name.toLowerCase().equals("half-orc"))
				&& !race.name.toLowerCase().equals(name.toLowerCase()));

		this.race = race.copy();
		Races.GeneratePhysicalProperties(this.race);
	}

	public void AddRacialStats(Race race)
	{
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
		Iterator var3 = Languages.LANGUAGES.iterator();

		String language;
		do
		{
			if (!var3.hasNext())
			{
				this.GenerateRandomLanguage();
				return;
			}

			language = (String) var3.next();
			Iterator var5 = this.race.languages.iterator();

			while (var5.hasNext())
			{
				String lng = (String) var5.next();
				if (lng.toLowerCase().equals(name.toLowerCase()))
				{
					this.GenerateRandomLanguage();
					return;
				}
			}
		} while (!language.toLowerCase().equals(name.toLowerCase()));

		this.race.languages.add(language);
	}

	public void AddBonusStats(String names)
	{
		String[] statList = names.toLowerCase().split("\\s+");
		String[] var6 = statList;
		int var5 = statList.length;

		for (int var4 = 0; var4 < var5; ++var4)
		{
			String stat = var6[var4];
			switch (stat.hashCode())
			{
			case -1405564421:
				if (stat.equals("constitution"))
				{
					++this.stats.core.constitution;
				}
				break;
			case -787603007:
				if (stat.equals("wisdom"))
				{
					++this.stats.core.wisdom;
				}
				break;
			case 797998783:
				if (stat.equals("intelligence"))
				{
					++this.stats.core.intelligence;
				}
				break;
			case 1436184724:
				if (stat.equals("charisma"))
				{
					++this.stats.core.charisma;
				}
				break;
			case 1791316033:
				if (stat.equals("strength"))
				{
					++this.stats.core.strength;
				}
				break;
			case 2117382084:
				if (stat.equals("dexterity"))
				{
					++this.stats.core.dexterity;
				}
			}
		}

	}

	public void AddBonusStats(String names, int amount)
	{
		String[] statList = names.toLowerCase().split("\\s+");
		String[] var7 = statList;
		int var6 = statList.length;

		for (int var5 = 0; var5 < var6; ++var5)
		{
			String stat = var7[var5];
			Core var10000;
			switch (stat.hashCode())
			{
			case -1405564421:
				if (stat.equals("constitution"))
				{
					var10000 = this.stats.core;
					var10000.constitution += amount;
				}
				break;
			case -787603007:
				if (stat.equals("wisdom"))
				{
					var10000 = this.stats.core;
					var10000.wisdom += amount;
				}
				break;
			case 797998783:
				if (stat.equals("intelligence"))
				{
					var10000 = this.stats.core;
					var10000.intelligence += amount;
				}
				break;
			case 1436184724:
				if (stat.equals("charisma"))
				{
					var10000 = this.stats.core;
					var10000.charisma += amount;
				}
				break;
			case 1791316033:
				if (stat.equals("strength"))
				{
					var10000 = this.stats.core;
					var10000.strength += amount;
				}
				break;
			case 2117382084:
				if (stat.equals("dexterity"))
				{
					var10000 = this.stats.core;
					var10000.dexterity += amount;
				}
			}
		}

	}

	public void setGod(String name)
	{
		Iterator var3 = Gods.GODS.iterator();

		while (var3.hasNext())
		{
			God god = (God) var3.next();
			if (god.name.toLowerCase().equals(name.toLowerCase()))
			{
				this.character_class.setGod(god);
				return;
			}
		}

		this.GenerateRandomGod();
	}

	public void setAlignment(String name)
	{
		Iterator var3 = Alignments.ALIGNMENTS.iterator();

		while (var3.hasNext())
		{
			Alignment alignment = (Alignment) var3.next();
			if (alignment.name.toLowerCase().equals(name.toLowerCase()))
			{
				this.character_class.setAlignment(alignment);
				return;
			}
		}

		this.GenerateRandomAlignment();
	}

	private void GenerateRandomGod()
	{
		if (this.character_class.getName().toLowerCase().equals("paladin"))
		{
			int number = RPGGame.random.nextInt(100) + 1;
			if (number >= 50)
			{
				this.character_class.setGod(Gods.PELOR);
			} else
			{
				this.character_class.setGod(Gods.WEE_JAS);
			}
		} else
		{
			this.character_class.setGod((God) Gods.GODS.get(RPGGame.random.nextInt(Gods.GODS.size())));
		}

	}

	private void GenerateRandomAlignment()
	{
		if (this.character_class.getName().toLowerCase().equals("paladin"))
		{
			this.character_class.setAlignment(Alignments.LAWFUL_GOOD);
		} else
		{
			this.character_class.setAlignment(
					(Alignment) Alignments.ALIGNMENTS.get(RPGGame.random.nextInt(Alignments.ALIGNMENTS.size())));
		}

	}

	private void GenerateRandomRace()
	{
		this.race = ((Race) Races.RACES.get(RPGGame.random.nextInt(Races.RACES.size()))).copy();
		Races.GeneratePhysicalProperties(this.race);
	}

	public void GenerateRandomLanguage()
	{
		String language = (String) Languages.LANGUAGES.get(RPGGame.random.nextInt(Languages.LANGUAGES.size()));
		Iterator var3 = this.race.languages.iterator();

		while (true)
		{
			String lang;
			do
			{
				if (!var3.hasNext())
				{
					this.race.languages.add(language);
					return;
				}

				lang = (String) var3.next();
			} while (language != lang);

			while (language == lang)
			{
				language = (String) Languages.LANGUAGES.get(RPGGame.random.nextInt(Languages.LANGUAGES.size()));
			}
		}
	}

	public void GenerateStats()
	{
		this.level = 1;
		this.experience = 0;
		this.stats.core.strength = RPGGame.dice.Roll("d20");
		this.stats.core.dexterity = RPGGame.dice.Roll("d20");
		this.stats.core.constitution = RPGGame.dice.Roll("d20");
		this.stats.core.intelligence = RPGGame.dice.Roll("d20");
		this.stats.core.wisdom = RPGGame.dice.Roll("d20");
		this.stats.core.charisma = RPGGame.dice.Roll("d20");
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
		String output = "\nName: " + this.name + '\n' + "Gender: " + this.gender + '\n' + "Race: " + this.race + '\n'
				+ "Class: " + this.character_class + "\n" + "Age: " + this.race.age + "\n" + "Height: "
				+ this.race.getHeight(Settings.measurements) + "\n" + "Weight: "
				+ this.race.getWeight(Settings.measurements) + "\n" + "\n" + "Languages: " + this.race.languages + "\n"
				+ "HP: " + this.health.current + "\n" + "MP: " + this.mana.current + "\n" + "Level: " + this.level
				+ "\n" + "Experience: " + this.experience + "\n" + this.stats;
		return output;
	}
}
