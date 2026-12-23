package com.rohzek.rpg.game.character.classes;

import java.util.Locale;
import java.util.Set;

import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Shield;
import com.rohzek.rpg.game.items.Weapon;

/**
 * D&amp;D 5e-style class proficiencies (Erika's call: player
 * characters are limited by class restrictions generally, not just
 * "rogues don't use shields"). Buying, looting, and storing gear is
 * unrestricted -- Rose warns when you buy something your class can't
 * use -- but equipping is gated here.
 *
 * <p>Category mapping for the existing item tables (documented in
 * docs/TOWN.md, veto-able):
 * <ul>
 * <li>Weapons, simple: dagger, quarterstaff, mace, light hammer,
 * spear, sling, short bow. Martial: shortsword, longsword,
 * greatsword, warhammer, scimitar, longbow. (+1/+2/+3 variants
 * inherit their base weapon's category.)</li>
 * <li>Armor: leather and studded leather are light; iron is heavy
 * (a full iron set is plate by another name). No medium armor
 * exists in the tables yet -- chain/scale will slot in there, which
 * is why Barbarians (light/medium) can't wear the iron set.</li>
 * <li>Shields: Barbarian, Fighter, Paladin only. Rogues and Monks
 * never.</li>
 * </ul>
 *
 * <p>Class rules: Barbarian light/medium armor + shields, simple +
 * martial weapons. Fighter and Paladin everything. Monk no armor,
 * no shield, simple weapons + shortsword, unarmored AC
 * 10 + Dex + Wis. Rogue light armor, no shield, simple weapons +
 * longsword + shortsword (5e also lists hand crossbow and rapier;
 * neither exists in the tables yet).
 *
 * <p>Alignment: 5e rules, no restrictions for any class -- a
 * chaotic evil paladin and a lawful barbarian are both legal.
 * Erika's one house rule: a Paladin who is not Lawful Good or
 * Lawful Neutral is a Fallen Paladin / Oathbreaker (title, sheet,
 * and innkeeper Erika's opinion reflect it; see
 * Character.isFallenPaladin).
 */
public final class Proficiencies
{
	private Proficiencies()
	{
	}

	public enum WeaponCategory
	{
		SIMPLE, MARTIAL
	}

	public enum ArmorCategory
	{
		LIGHT, MEDIUM, HEAVY
	}

	private static final Set<String> SIMPLE_WEAPONS = Set.of("dagger", "quarterstaff", "mace",
			"light hammer", "spear", "sling", "short bow");
	private static final Set<String> MARTIAL_WEAPONS = Set.of("shortsword", "longsword",
			"greatsword", "warhammer", "scimitar", "longbow");
	/** Martial weapons Rogues are also proficient with (5e list, existing tables). */
	private static final Set<String> ROGUE_WEAPONS = Set.of("longsword", "shortsword");

	/** Base weapon name without the +N suffix, lower-case. */
	public static String baseWeaponName(String name)
	{
		return name.toLowerCase(Locale.ROOT).replaceAll("\\+\\d+$", "").trim();
	}

	/** Category of a weapon, or null for non-weapons/unknown names. */
	public static WeaponCategory weaponCategory(Item item)
	{
		if (!(item instanceof Weapon) || item.name.isEmpty())
		{
			return null;
		}
		String base = baseWeaponName(item.name);
		if (SIMPLE_WEAPONS.contains(base))
		{
			return WeaponCategory.SIMPLE;
		}
		if (MARTIAL_WEAPONS.contains(base))
		{
			return WeaponCategory.MARTIAL;
		}
		return null;
	}

	/** Category of an armor piece by material, or null for non-armor. */
	public static ArmorCategory armorCategory(Item item)
	{
		if (!(item instanceof Armor armor))
		{
			return null;
		}
		return switch (armor.material)
		{
		case LEATHER, LEATHER_STUDDED -> ArmorCategory.LIGHT;
		case IRON -> ArmorCategory.HEAVY;
		};
	}

	public static boolean canUseShield(String className)
	{
		return switch (normalize(className))
		{
		case "barbarian", "fighter", "paladin" -> true;
		default -> false;
		};
	}

	public static boolean canWearArmor(String className, ArmorCategory category)
	{
		return switch (normalize(className))
		{
		case "fighter", "paladin" -> true;
		case "barbarian" -> category != ArmorCategory.HEAVY;
		case "rogue" -> category == ArmorCategory.LIGHT;
		default -> false; // Monk: no armor at all.
		};
	}

	public static boolean canWieldWeapon(String className, Weapon weapon)
	{
		WeaponCategory category = weaponCategory(weapon);
		if (category == null)
		{
			return true; // Unknown/future weapon: don't gate what we can't classify.
		}
		String base = baseWeaponName(weapon.name);
		return switch (normalize(className))
		{
		case "barbarian", "fighter", "paladin" -> true;
		case "monk" -> category == WeaponCategory.SIMPLE || base.equals("shortsword");
		case "rogue" -> category == WeaponCategory.SIMPLE || ROGUE_WEAPONS.contains(base);
		default -> category == WeaponCategory.SIMPLE;
		};
	}

	/** True when the class may equip this item (non-gear always may). */
	public static boolean canEquip(String className, Item item)
	{
		if (item instanceof Shield)
		{
			return canUseShield(className);
		}
		if (item instanceof Armor)
		{
			return canWearArmor(className, armorCategory(item));
		}
		if (item instanceof Weapon weapon && !weapon.name.isEmpty())
		{
			return canWieldWeapon(className, weapon);
		}
		return true;
	}

	/**
	 * Why the class can't equip this, in plain words naming the
	 * restriction, or null when they can.
	 */
	public static String refusalReason(String className, Item item)
	{
		if (canEquip(className, item))
		{
			return null;
		}
		String cls = className == null ? "Your class" : className;
		if (item instanceof Shield)
		{
			return cls + "s don't use shields -- the " + item.name
					+ " would only slow you down. (Class restriction: no shield proficiency.)";
		}
		if (item instanceof Armor)
		{
			ArmorCategory category = armorCategory(item);
			String kind = category.name().toLowerCase(Locale.ROOT);
			if (normalize(className).equals("monk"))
			{
				return "Monks wear no armor -- your training is your armor. The "
						+ item.name + " stays in your pack. (Class restriction: unarmored.)";
			}
			return cls + "s aren't proficient with " + kind + " armor like the "
					+ item.name + ". (Class restriction: " + armorProficiencyText(className)
					+ " armor only.)";
		}
		if (item instanceof Weapon)
		{
			return cls + "s aren't proficient with the " + item.name
					+ ". (Class restriction: " + weaponProficiencyText(className) + ".)";
		}
		return cls + "s can't use the " + item.name + ".";
	}

	private static String armorProficiencyText(String className)
	{
		return switch (normalize(className))
		{
		case "barbarian" -> "light/medium";
		case "rogue" -> "light";
		case "monk" -> "no";
		default -> "all";
		};
	}

	private static String weaponProficiencyText(String className)
	{
		return switch (normalize(className))
		{
		case "monk" -> "simple weapons and shortswords";
		case "rogue" -> "simple weapons, longswords, and shortswords";
		default -> "simple and martial weapons";
		};
	}

	/** One-line proficiency summary for character sheets and help. */
	public static String describe(String className)
	{
		return switch (normalize(className))
		{
		case "barbarian" -> "Proficiencies: light/medium armor, shields, simple + martial weapons.";
		case "fighter" -> "Proficiencies: all armor, shields, simple + martial weapons.";
		case "monk" -> "Proficiencies: no armor or shield (unarmored AC 10 + Dex + Wis), "
				+ "simple weapons + shortsword.";
		case "paladin" -> "Proficiencies: all armor, shields, simple + martial weapons.";
		case "rogue" -> "Proficiencies: light armor, no shield, simple weapons + "
				+ "longsword/shortsword.";
		default -> "Proficiencies: simple weapons.";
		};
	}

	private static String normalize(String className)
	{
		return className == null ? "" : className.trim().toLowerCase(Locale.ROOT);
	}
}
