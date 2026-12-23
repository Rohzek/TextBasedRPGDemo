package com.rohzek.rpg.game.character.race;

import java.util.Arrays;
import java.util.List;

import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.game.character.language.Languages;
import com.rohzek.rpg.game.character.traits.Traits;

public class Races
{
	public static final Race DRAGONBORN;
	public static final Race DWARF;
	public static final Race ELF;
	public static final Race GNOME;
	public static final Race HALF_ELF;
	public static final Race HALFLING;
	public static final Race HALF_ORC;
	public static final Race HUMAN;
	public static final Race TIEFLING;
	public static final List<Race> RACES;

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
		RACES = Arrays.asList(DRAGONBORN, DWARF, ELF, GNOME, HALF_ELF, HALFLING, HALF_ORC, HUMAN, TIEFLING);
	}

	/**
	 * The age range for a race as the code defines it: {min, max},
	 * inclusive for choosing. Random generation rolls
	 * {@code min <= age < max} as it always has.
	 *
	 * NOTE (known quirk, preserved and flagged): "Half-Elf" and
	 * "Half-Orc" don't match the "half elf"/"half orc" cases in
	 * GeneratePhysicalProperties, so they use the default 16-35
	 * range here too, not the unreachable 18-35 / 12-27 written
	 * there. Changing that is Erika's call, not a silent fix.
	 */
	public static int[] ageRange(String raceName)
	{
		switch (raceName.toLowerCase())
		{
		case "dragonborn":
			return new int[] { 13, 25 };
		case "halfling":
			return new int[] { 18, 100 };
		case "elf":
			return new int[] { 18, 135 };
		case "dwarf":
			return new int[] { 18, 75 };
		case "gnome":
			return new int[] { 18, 170 };
		default:
			// Human, Tiefling, and (quirk) Half-Elf / Half-Orc.
			return new int[] { 16, 35 };
		}
	}

	/** Roll a random age in the race's range, as generation always has. */
	public static int rollAge(String raceName)
	{
		int[] range = ageRange(raceName);
		return Rng.nextInt(range[1] - range[0]) + range[0];
	}

	public static void GeneratePhysicalProperties(Race race)
	{
		// NOTE (known quirk, intentionally preserved): the "half elf" and
		// "half orc" cases use spaces, but the race names are "Half-Elf" and
		// "Half-Orc", so those two races fall through to the default ranges.
		switch (race.name.toLowerCase())
		{
		case "dragonborn":
			generate(race, 198.12F, 274.32F, 200.0F, 250.0F, 13, 25);
			break;
		case "half elf":
			generate(race, 152.4F, 182.88F, 90.0F, 250.0F, 18, 35);
			break;
		case "half orc":
			generate(race, 152.4F, 250.0F, 150.0F, 250.0F, 12, 27);
			break;
		case "halfling":
			race.size = Race.RaceSize.SMALL;
			generate(race, 76.2F, 106.68F, 15.0F, 250.0F, 18, 100);
			break;
		case "elf":
			generate(race, 137.16F, 198.12F, 100.0F, 250.0F, 18, 135);
			break;
		case "dwarf":
			generate(race, 121.92F, 152.4F, 100.0F, 250.0F, 18, 75);
			break;
		case "gnome":
			race.size = Race.RaceSize.SMALL;
			generate(race, 91.44F, 121.92F, 15.0F, 250.0F, 18, 170);
			break;
		case "human":
			generate(race, 152.4F, 182.88F, 90.0F, 250.0F, 16, 35);
			break;
		case "tiefling":
			generate(race, 152.4F, 182.88F, 90.0F, 250.0F, 16, 35);
			break;
		default:
			generate(race, 152.4F, 182.88F, 90.0F, 250.0F, 16, 35);
			break;
		}

		race.centimetersToFeetInches(race.heightCentimeters);
	}

	private static void generate(Race race, float heightMin, float heightMax, float weightMin, float weightMax,
			int ageMin, int ageMax)
	{
		race.heightCentimeters = Generate(heightMin, heightMax - heightMin);
		race.weight = Generate(weightMin, weightMax - weightMin);
		race.age = Rng.nextInt(ageMax - ageMin) + ageMin;
	}

	public static float Generate(float minimum, float maximum)
	{
		return Float.valueOf(Rng.nextInt((int) maximum) + (int) minimum + "." + Rng.nextInt(100));
	}
}
