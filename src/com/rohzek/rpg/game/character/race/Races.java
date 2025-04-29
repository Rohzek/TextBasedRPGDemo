package com.rohzek.rpg.game.character.race;

import java.util.Arrays;
import java.util.List;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.language.Languages;
import com.rohzek.rpg.game.character.traits.Traits;

public class Races
{
	public static Race DRAGONBORN;
	public static Race DWARF;
	public static Race ELF;
	public static Race GNOME;
	public static Race HALF_ELF;
	public static Race HALFLING;
	public static Race HALF_ORC;
	public static Race HUMAN;
	public static Race TIEFLING;
	private static Race[] races;
	public static List<Race> RACES;

	static
	{
		DRAGONBORN = new Race("Dragonborn", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 30,
				Arrays.asList(Traits.DRACONIC_ANCESTRY, Traits.BREATH_WEAPON, Traits.DAMAGE_RESISTANCE),
				Arrays.asList(Languages.COMMON, Languages.DRACONIC));
		DWARF = new Race("Dwarf", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 25,
				Arrays.asList(Traits.DARKVISION, Traits.DWARVEN_COMBAT_TRAINING, Traits.DWARVEN_RESILIENCE),
				Arrays.asList(Languages.COMMON, Languages.DWARVISH));
		ELF = new Race("Elf", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 30,
				Arrays.asList(Traits.DARKVISION, Traits.KEEN_SENSES, Traits.FEY_ANCESTORY, Traits.TRANCE),
				Arrays.asList(Languages.COMMON, Languages.ELVISH));
		GNOME = new Race("Gnome", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 25,
				Arrays.asList(Traits.DARKVISION, Traits.GNOME_CUNNING),
				Arrays.asList(Languages.COMMON, Languages.GNOMISH));
		HALF_ELF = new Race("Half-Elf", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 30,
				Arrays.asList(Traits.DARKVISION, Traits.FEY_ANCESTORY, Traits.SKILL_VERSATILITY),
				Arrays.asList(Languages.COMMON, Languages.ELVISH));
		HALFLING = new Race("Halfling", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 25,
				Arrays.asList(Traits.LUCKY, Traits.BRAVE, Traits.HALFLING_NIMBLENESS),
				Arrays.asList(Languages.COMMON, Languages.HALFLING));
		HALF_ORC = new Race("Half-Orc", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 30,
				Arrays.asList(Traits.DARKVISION, Traits.MENACING, Traits.RELENTLESS_ENDURANCE, Traits.SAVAGE_ATTACKS),
				Arrays.asList(Languages.COMMON, Languages.ORC));
		HUMAN = new Race("Human", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 0, Arrays.asList(),
				Arrays.asList(Languages.COMMON));
		TIEFLING = new Race("Tiefling", 0, 0.0F, "", Race.RaceSize.MEDIUM, 0.0F, 30,
				Arrays.asList(Traits.DARKVISION, Traits.HELLISH_RESISTANCE, Traits.INFERNAL_LEGACY),
				Arrays.asList(Languages.COMMON, Languages.INFERNAL));
		races = new Race[]
		{ DRAGONBORN, DWARF, ELF, GNOME, HALF_ELF, HALFLING, HALF_ORC, HUMAN, TIEFLING };
		RACES = Arrays.asList(races);
	}

	public static void GeneratePhysicalProperties(Race race)
	{
		label47:
		{
			float minimum;
			float maximum;
			byte aMin;
			int aMax;
			String var5;
			switch ((var5 = race.name.toLowerCase()).hashCode())
			{
			case -607930404:
				if (var5.equals("dragonborn"))
				{
					minimum = 198.12F;
					maximum = 274.32F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 200.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 13;
					aMax = 25 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case -55606478:
				if (var5.equals("half elf"))
				{
					minimum = 152.4F;
					maximum = 182.88F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 90.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 18;
					aMax = 35 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case -55596685:
				if (var5.equals("half orc"))
				{
					minimum = 152.4F;
					maximum = 250.0F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 150.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 12;
					aMax = 27 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case -53338455:
				if (var5.equals("halfling"))
				{
					minimum = 76.2F;
					maximum = 106.68F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					race.size = Race.RaceSize.SMALL;
					minimum = 15.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 18;
					aMax = 100 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case 100511:
				if (var5.equals("elf"))
				{
					minimum = 137.16F;
					maximum = 198.12F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 100.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 18;
					aMax = 135 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case 95994082:
				if (var5.equals("dwarf"))
				{
					minimum = 121.92F;
					maximum = 152.4F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 100.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 18;
					aMax = 75 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case 98509824:
				if (var5.equals("gnome"))
				{
					minimum = 91.44F;
					maximum = 121.92F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					race.size = Race.RaceSize.SMALL;
					minimum = 15.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 18;
					aMax = 170 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case 99639597:
				if (var5.equals("human"))
				{
					minimum = 152.4F;
					maximum = 182.88F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 90.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 16;
					aMax = 35 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
				break;
			case 1990207180:
				if (var5.equals("tiefling"))
				{
					minimum = 152.4F;
					maximum = 182.88F - minimum;
					race.heightCentimeters = Generate(minimum, maximum);
					minimum = 90.0F;
					maximum = 250.0F - minimum;
					race.weight = Generate(minimum, maximum);
					aMin = 16;
					aMax = 35 - aMin;
					race.age = RPGGame.random.nextInt(aMax) + aMin;
					break label47;
				}
			}

			minimum = 152.4F;
			maximum = 182.88F - minimum;
			race.heightCentimeters = Generate(minimum, maximum);
			minimum = 90.0F;
			maximum = 250.0F - minimum;
			race.weight = Generate(minimum, maximum);
			aMin = 16;
			aMax = 35 - aMin;
			race.age = RPGGame.random.nextInt(aMax) + aMin;
		}

		race.centimetersToFeetInches(race.heightCentimeters);
	}

	public static float Generate(float minimum, float maximum)
	{
		return Float.valueOf(RPGGame.random.nextInt((int) maximum) + (int) minimum + "." + RPGGame.random.nextInt(100));
	}
}
