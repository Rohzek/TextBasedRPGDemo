import { Rng } from "../../../util/Rng.js";
import { Languages } from "../language/Languages.js";
import { Traits } from "../traits/Traits.js";
import { Race } from "./Race.js";

export class Races
{
	static readonly DRAGONBORN = new Race("Dragonborn", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 30,
		[Traits.DRACONIC_ANCESTRY, Traits.BREATH_WEAPON, Traits.DAMAGE_RESISTANCE],
		[Languages.COMMON, Languages.DRACONIC]);
	static readonly DWARF = new Race("Dwarf", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 25,
		[Traits.DARKVISION, Traits.DWARVEN_COMBAT_TRAINING, Traits.DWARVEN_RESILIENCE],
		[Languages.COMMON, Languages.DWARVISH]);
	static readonly ELF = new Race("Elf", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 30,
		[Traits.DARKVISION, Traits.KEEN_SENSES, Traits.FEY_ANCESTORY, Traits.TRANCE],
		[Languages.COMMON, Languages.ELVISH]);
	static readonly GNOME = new Race("Gnome", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 25,
		[Traits.DARKVISION, Traits.GNOME_CUNNING],
		[Languages.COMMON, Languages.GNOMISH]);
	static readonly HALF_ELF = new Race("Half-Elf", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 30,
		[Traits.DARKVISION, Traits.FEY_ANCESTORY, Traits.SKILL_VERSATILITY],
		[Languages.COMMON, Languages.ELVISH]);
	static readonly HALFLING = new Race("Halfling", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 25,
		[Traits.LUCKY, Traits.BRAVE, Traits.HALFLING_NIMBLENESS],
		[Languages.COMMON, Languages.HALFLING]);
	static readonly HALF_ORC = new Race("Half-Orc", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 30,
		[Traits.DARKVISION, Traits.MENACING, Traits.RELENTLESS_ENDURANCE, Traits.SAVAGE_ATTACKS],
		[Languages.COMMON, Languages.ORC]);
	static readonly HUMAN = new Race("Human", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 0, [],
		[Languages.COMMON]);
	static readonly TIEFLING = new Race("Tiefling", 0, 0.0, "", Race.RaceSize.MEDIUM, 0.0, 30,
		[Traits.DARKVISION, Traits.HELLISH_RESISTANCE, Traits.INFERNAL_LEGACY],
		[Languages.COMMON, Languages.INFERNAL]);
	static readonly RACES: Race[] = [Races.DRAGONBORN, Races.DWARF, Races.ELF, Races.GNOME,
		Races.HALF_ELF, Races.HALFLING, Races.HALF_ORC, Races.HUMAN, Races.TIEFLING];

	private constructor()
	{
	}

	/**
	 * The age range for a race as the code defines it: {min, max},
	 * inclusive for choosing. Random generation rolls
	 * `min <= age < max` as it always has.
	 *
	 * NOTE (known quirk, preserved and flagged): "Half-Elf" and
	 * "Half-Orc" don't match the "half elf"/"half orc" cases in
	 * GeneratePhysicalProperties, so they use the default 16-35
	 * range here too, not the unreachable 18-35 / 12-27 written
	 * there. Changing that is Erika's call, not a silent fix.
	 */
	static ageRange(raceName: string): [number, number]
	{
		switch (raceName.toLowerCase())
		{
		case "dragonborn":
			return [13, 25];
		case "halfling":
			return [18, 100];
		case "elf":
			return [18, 135];
		case "dwarf":
			return [18, 75];
		case "gnome":
			return [18, 170];
		default:
			// Human, Tiefling, and (quirk) Half-Elf / Half-Orc.
			return [16, 35];
		}
	}

	/** Roll a random age in the race's range, as generation always has. */
	static rollAge(raceName: string): number
	{
		const range = Races.ageRange(raceName);
		return Rng.nextInt(range[1] - range[0]) + range[0];
	}

	static GeneratePhysicalProperties(race: Race): void
	{
		// NOTE (known quirk, intentionally preserved): the "half elf" and
		// "half orc" cases use spaces, but the race names are "Half-Elf" and
		// "Half-Orc", so those two races fall through to the default ranges.
		switch (race.name.toLowerCase())
		{
		case "dragonborn":
			Races.generate(race, 198.12, 274.32, 200.0, 250.0, 13, 25);
			break;
		case "half elf":
			Races.generate(race, 152.4, 182.88, 90.0, 250.0, 18, 35);
			break;
		case "half orc":
			Races.generate(race, 152.4, 250.0, 150.0, 250.0, 12, 27);
			break;
		case "halfling":
			race.size = Race.RaceSize.SMALL;
			Races.generate(race, 76.2, 106.68, 15.0, 250.0, 18, 100);
			break;
		case "elf":
			Races.generate(race, 137.16, 198.12, 100.0, 250.0, 18, 135);
			break;
		case "dwarf":
			Races.generate(race, 121.92, 152.4, 100.0, 250.0, 18, 75);
			break;
		case "gnome":
			race.size = Race.RaceSize.SMALL;
			Races.generate(race, 91.44, 121.92, 15.0, 250.0, 18, 170);
			break;
		case "human":
			Races.generate(race, 152.4, 182.88, 90.0, 250.0, 16, 35);
			break;
		case "tiefling":
			Races.generate(race, 152.4, 182.88, 90.0, 250.0, 16, 35);
			break;
		default:
			Races.generate(race, 152.4, 182.88, 90.0, 250.0, 16, 35);
			break;
		}

		race.centimetersToFeetInches(race.heightCentimeters);
	}

	private static generate(race: Race, heightMin: number, heightMax: number,
		weightMin: number, weightMax: number, ageMin: number, ageMax: number): void
	{
		race.heightCentimeters = Races.Generate(heightMin, heightMax - heightMin);
		race.weight = Races.Generate(weightMin, weightMax - weightMin);
		race.age = Rng.nextInt(ageMax - ageMin) + ageMin;
	}

	static Generate(minimum: number, maximum: number): number
	{
		// Java: Float.valueOf(nextInt((int) maximum) + (int) minimum
		// + "." + nextInt(100)) -- string-built decimal, quirk and all
		// (a fractional roll of 5 means ".5", not ".05").
		return Math.fround(parseFloat(
			Rng.nextInt(Math.trunc(maximum)) + Math.trunc(minimum) + "." + Rng.nextInt(100)));
	}
}
