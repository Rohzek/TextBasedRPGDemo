package com.rohzek.rpg.game.magic;

import java.util.List;
import java.util.Set;

/**
 * Simplified-but-real 5e spellcasting: a small curated list that fits
 * text combat/exploration. Cantrips at-will, leveled spells spend
 * slots (tables in Character), spell attack/DC from casting stat.
 * Ali the spell merchant sells learning for spells on your class
 * list; known spells persist in the .char.
 */
public final class Spells
{
	private Spells()
	{
	}

	public enum Kind
	{
		DAMAGE, HEAL, SHIELD, MAGE_ARMOR, HOLD, MARK, UTILITY
	}

	public record Spell(String name, int level, Set<String> classes, Kind kind, String dice,
			boolean saveForHalf, String description)
	{
		public int priceCopper()
		{
			return switch (level)
			{
			case 0 -> 500;
			case 1 -> 1000;
			case 2 -> 2500;
			default -> 5000;
			};
		}

		public boolean onList(String className)
		{
			return classes.contains(className);
		}
	}

	private static Set<String> of(String... classes)
	{
		return Set.of(classes);
	}

	public static final List<Spell> ALL = List.of(
			// Cantrips
			new Spell("Fire Bolt", 0, of("Wizard", "Sorcerer"), Kind.DAMAGE, "1d10", false,
					"A mote of fire. Spell attack."),
			new Spell("Eldritch Blast", 0, of("Warlock"), Kind.DAMAGE, "1d10", false,
					"Crackling force. The warlock classic; +1d10 at level 5."),
			new Spell("Sacred Flame", 0, of("Cleric"), Kind.DAMAGE, "1d8", true,
					"Radiant flame. Save for half."),
			new Spell("Produce Flame", 0, of("Druid"), Kind.DAMAGE, "1d8", false,
					"Flame in hand, thrown. Spell attack."),
			new Spell("Vicious Mockery", 0, of("Bard"), Kind.DAMAGE, "1d4", true,
					"A cutting insult that actually cuts. Save for half."),
			new Spell("Ray of Frost", 0, of("Wizard", "Sorcerer"), Kind.DAMAGE, "1d8", false,
					"Freezing ray. Spell attack."),
			new Spell("Light", 0, of("Bard", "Cleric", "Sorcerer", "Wizard"), Kind.UTILITY, "",
					false, "Bright light. Exploration flavor, hints in dark rooms."),
			// 1st level
			new Spell("Cure Wounds", 1, of("Bard", "Cleric", "Druid", "Paladin", "Ranger"),
					Kind.HEAL, "1d8", false, "Heal 1d8 + casting mod. Works on wounded NPCs."),
			new Spell("Healing Word", 1, of("Bard", "Cleric", "Druid"), Kind.HEAL, "1d4", false,
					"Heal 1d4 + casting mod at range."),
			new Spell("Magic Missile", 1, of("Wizard", "Sorcerer"), Kind.DAMAGE, "3d4+3", false,
					"Three darts, never miss."),
			new Spell("Shield", 1, of("Wizard", "Sorcerer"), Kind.SHIELD, "", false,
					"+5 AC until your next turn."),
			new Spell("Mage Armor", 1, of("Wizard", "Sorcerer"), Kind.MAGE_ARMOR, "", false,
					"AC 13 + Dex in traveling clothes, for the fight/floor."),
			new Spell("Guiding Bolt", 1, of("Cleric"), Kind.DAMAGE, "4d6", false,
					"Radiant bolt. Spell attack."),
			new Spell("Thunderwave", 1, of("Bard", "Druid", "Sorcerer", "Wizard"), Kind.DAMAGE,
					"2d8", true, "Booming wave. Save for half."),
			new Spell("Hunter's Mark", 1, of("Ranger"), Kind.MARK, "1d6", false,
					"Mark prey: +1d6 on your weapon hits this fight."),
			new Spell("Hex", 1, of("Warlock"), Kind.MARK, "1d6", false,
					"Curse: +1d6 on your hits this fight."),
			// 2nd level
			new Spell("Scorching Ray", 2, of("Sorcerer", "Wizard"), Kind.DAMAGE, "6d6", false,
					"Three rays of fire (rolled together). Spell attack."),
			new Spell("Hold Person", 2, of("Bard", "Cleric", "Druid", "Sorcerer", "Warlock",
					"Wizard"), Kind.HOLD, "", true, "Paralyze: enemy loses its next turn. Save negates."),
			new Spell("Prayer of Healing", 2, of("Cleric"), Kind.HEAL, "2d8", false,
					"Slow, strong healing. Out of combat friendly."),
			new Spell("Moonbeam", 2, of("Druid"), Kind.DAMAGE, "2d10", true,
					"A beam of moonlight. Save for half."),
			// 3rd level
			new Spell("Fireball", 3, of("Sorcerer", "Wizard"), Kind.DAMAGE, "8d6", true,
					"The classic. Save for half. Mind the furniture."),
			new Spell("Lightning Bolt", 3, of("Sorcerer", "Wizard"), Kind.DAMAGE, "8d6", true,
					"A line of lightning. Save for half."),
			new Spell("Mass Healing Word", 3, of("Cleric"), Kind.HEAL, "1d4", false,
					"Healing for you and, in spirit, everyone. 1d4 + mod + level."));

	public static Spell byName(String name)
	{
		if (name == null)
		{
			return null;
		}
		for (Spell spell : ALL)
		{
			if (spell.name().equalsIgnoreCase(name.trim()))
			{
				return spell;
			}
		}
		return null;
	}

	public static List<Spell> forClass(String className)
	{
		return ALL.stream().filter(spell -> spell.onList(className)).toList();
	}

	/** Starting known set: signature cantrip + two 1st-level (half-casters less). */
	public static List<String> startingKnown(String className)
	{
		return switch (className)
		{
		case "Wizard" -> List.of("Fire Bolt", "Light", "Magic Missile", "Mage Armor");
		case "Sorcerer" -> List.of("Fire Bolt", "Ray of Frost", "Magic Missile", "Shield");
		case "Warlock" -> List.of("Eldritch Blast", "Hex");
		case "Cleric" -> List.of("Sacred Flame", "Light", "Cure Wounds", "Guiding Bolt");
		case "Druid" -> List.of("Produce Flame", "Cure Wounds", "Thunderwave");
		case "Bard" -> List.of("Vicious Mockery", "Light", "Cure Wounds", "Healing Word");
		case "Ranger" -> List.of("Hunter's Mark", "Cure Wounds");
		case "Paladin" -> List.of("Cure Wounds");
		default -> List.of();
		};
	}

	public static boolean isCaster(String className)
	{
		return switch (className)
		{
		case "Bard", "Cleric", "Druid", "Ranger", "Sorcerer", "Warlock", "Wizard", "Paladin" -> true;
		default -> false;
		};
	}

	/** Casting ability name, or null for non-casters. */
	public static String castingAbility(String className)
	{
		return switch (className)
		{
		case "Wizard" -> "Intelligence";
		case "Cleric", "Druid", "Ranger" -> "Wisdom";
		case "Bard", "Sorcerer", "Warlock", "Paladin" -> "Charisma";
		default -> null;
		};
	}
}
