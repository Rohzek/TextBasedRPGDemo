import { Armor } from "../../items/Armor.js";
import type { Item } from "../../items/Item.js";
import { Shield } from "../../items/Shield.js";
import { Weapon } from "../../items/Weapon.js";

/** Java nested enum `Proficiencies.WeaponCategory`; also top-level. */
export const WeaponCategory = {
	SIMPLE: "SIMPLE",
	MARTIAL: "MARTIAL",
} as const;
export type WeaponCategory = (typeof WeaponCategory)[keyof typeof WeaponCategory];

/** Java nested enum `Proficiencies.ArmorCategory`; also top-level. */
export const ArmorCategory = {
	LIGHT: "LIGHT",
	MEDIUM: "MEDIUM",
	HEAVY: "HEAVY",
} as const;
export type ArmorCategory = (typeof ArmorCategory)[keyof typeof ArmorCategory];

/**
 * D&D 5e-style class proficiencies (Erika's call: player
 * characters are limited by class restrictions generally, not just
 * "rogues don't use shields"). Buying, looting, and storing gear is
 * unrestricted -- Rose warns when you buy something your class can't
 * use -- but equipping is gated here.
 *
 * Category mapping for the existing item tables (documented in
 * docs/TOWN.md, veto-able):
 * - Weapons, simple: dagger, quarterstaff, mace, light hammer,
 *   spear, sling, short bow. Martial: shortsword, longsword,
 *   greatsword, warhammer, scimitar, longbow. (+1/+2/+3 variants
 *   inherit their base weapon's category.)
 * - Armor: leather and studded leather are light; iron is heavy
 *   (a full iron set is plate by another name). No medium armor
 *   exists in the tables yet -- chain/scale will slot in there, which
 *   is why Barbarians (light/medium) can't wear the iron set.
 * - Shields: Barbarian, Fighter, Paladin only. Rogues and Monks
 *   never.
 *
 * Class rules: Barbarian light/medium armor + shields, simple +
 * martial weapons. Fighter and Paladin everything. Monk no armor,
 * no shield, simple weapons + shortsword, unarmored AC
 * 10 + Dex + Wis. Rogue light armor, no shield, simple weapons +
 * longsword + shortsword (5e also lists hand crossbow and rapier;
 * neither exists in the tables yet).
 *
 * Alignment: 5e rules, no restrictions for any class -- a
 * chaotic evil paladin and a lawful barbarian are both legal.
 * Erika's one house rule: a Paladin who is not Lawful Good or
 * Lawful Neutral is a Fallen Paladin / Oathbreaker (title, sheet,
 * and innkeeper Erika's opinion reflect it; see
 * Character.isFallenPaladin).
 */
export class Proficiencies
{
	static readonly WeaponCategory = WeaponCategory;
	static readonly ArmorCategory = ArmorCategory;

	private static readonly SIMPLE_WEAPONS = new Set(["dagger", "quarterstaff", "mace",
		"light hammer", "spear", "sling", "short bow",
		"club", "javelin", "handaxe", "light crossbow"]);
	private static readonly MARTIAL_WEAPONS = new Set(["shortsword", "longsword",
		"greatsword", "warhammer", "scimitar", "longbow",
		"battleaxe", "rapier", "greataxe"]);
	/** Martial weapons Rogues are also proficient with (5e list). */
	private static readonly ROGUE_WEAPONS = new Set(["longsword", "shortsword",
		"rapier"]);

	private constructor()
	{
	}

	/**
	 * Base weapon name without the +N suffix or an elemental
	 * enchant prefix (Flaming/Frost/Storm/Acid, 0.6.0), lower-case:
	 * an enchanted weapon keeps its underlying category.
	 */
	static baseWeaponName(name: string): string
	{
		return name.toLowerCase()
			.replace(/^(flaming|frost|storm|acid)\s+/, "")
			.replace(/\+\d+$/, "").trim();
	}

	/** Category of a weapon, or null for non-weapons/unknown names. */
	static weaponCategory(item: Item): WeaponCategory | null
	{
		if (!(item instanceof Weapon) || item.name === "")
		{
			return null;
		}
		const base = Proficiencies.baseWeaponName(item.name);
		if (Proficiencies.SIMPLE_WEAPONS.has(base))
		{
			return WeaponCategory.SIMPLE;
		}
		if (Proficiencies.MARTIAL_WEAPONS.has(base))
		{
			return WeaponCategory.MARTIAL;
		}
		return null;
	}

	/** Category of an armor piece by material, or null for non-armor. */
	static armorCategory(item: Item): ArmorCategory | null
	{
		if (!(item instanceof Armor))
		{
			return null;
		}
		switch (item.material)
		{
		case Armor.ArmorMaterial.LEATHER:
		case Armor.ArmorMaterial.LEATHER_STUDDED:
			return ArmorCategory.LIGHT;
		case Armor.ArmorMaterial.IRON:
			return ArmorCategory.HEAVY;
		}
	}

	static canUseShield(className: string | null): boolean
	{
		switch (Proficiencies.normalize(className))
		{
		case "barbarian":
		case "cleric":
		case "druid":
		case "fighter":
		case "paladin":
		case "ranger":
			return true;
		default:
			return false; // Merchant (NPC-only) included: no shield.
		}
	}

	static canWearArmor(className: string | null, category: ArmorCategory | null): boolean
	{
		switch (Proficiencies.normalize(className))
		{
		case "fighter":
		case "paladin":
			return true;
		case "barbarian":
		case "cleric":
		case "ranger":
			return category !== ArmorCategory.HEAVY;
		case "druid":
			return category !== ArmorCategory.HEAVY; // no metal armor (iron = metal)
		case "bard":
		case "rogue":
		case "warlock":
		case "merchant": // NPC-only class: light traveling clothes.
			return category === ArmorCategory.LIGHT;
		default:
			return false; // Monk, Sorcerer, Wizard: no armor.
		}
	}

	static canWieldWeapon(className: string | null, weapon: Weapon): boolean
	{
		const category = Proficiencies.weaponCategory(weapon);
		if (category === null)
		{
			return true; // Unknown/future weapon: don't gate what we can't classify.
		}
		const base = Proficiencies.baseWeaponName(weapon.name);
		switch (Proficiencies.normalize(className))
		{
		case "barbarian":
		case "fighter":
		case "paladin":
		case "ranger":
			return true;
		case "monk":
			return category === WeaponCategory.SIMPLE || base === "shortsword";
		case "rogue":
		case "bard":
			return category === WeaponCategory.SIMPLE || Proficiencies.ROGUE_WEAPONS.has(base);
		case "druid":
			return new Set(["dagger", "quarterstaff", "mace", "spear", "sling", "scimitar"])
				.has(base);
		case "wizard":
			return new Set(["dagger", "quarterstaff", "sling"]).has(base);
		case "merchant": // NPC-only: simple weapons + shortsword.
			return category === WeaponCategory.SIMPLE || base === "shortsword";
		default:
			return category === WeaponCategory.SIMPLE;
		}
	}

	/** True when the class may equip this item (non-gear always may). */
	static canEquip(className: string | null, item: Item): boolean
	{
		if (item instanceof Shield)
		{
			if (Proficiencies.normalize(className) === "druid"
				&& item.name.toLowerCase().includes("iron"))
			{
				return false; // Druids: no metal shields.
			}
			return Proficiencies.canUseShield(className);
		}
		if (item instanceof Armor)
		{
			return Proficiencies.canWearArmor(className, Proficiencies.armorCategory(item));
		}
		if (item instanceof Weapon && item.name !== "")
		{
			return Proficiencies.canWieldWeapon(className, item);
		}
		return true;
	}

	/**
	 * Why the class can't equip this, in plain words naming the
	 * restriction, or null when they can.
	 */
	static refusalReason(className: string | null, item: Item): string | null
	{
		if (Proficiencies.canEquip(className, item))
		{
			return null;
		}
		const cls = className === null ? "Your class" : className;
		if (item instanceof Shield)
		{
			return "Your " + cls + " training keeps both hands free -- the " + item.name
				+ " would only slow you down. (Class restriction: shields sit outside "
				+ cls + " proficiency.)";
		}
		if (item instanceof Armor)
		{
			const category = Proficiencies.armorCategory(item);
			const kind = (category as string).toLowerCase();
			if (Proficiencies.normalize(className) === "monk")
			{
				return "Your training is your armor. The " + item.name
					+ " stays in your pack. (Class restriction: monk defense.)";
			}
			if (Proficiencies.armorProficiencyText(className) === "traveling clothes")
			{
				return cls + "s fight in their traveling clothes -- the " + item.name
					+ " stays in your pack. (Class restriction: armor sits outside "
					+ cls + " proficiency.)";
			}
			return cls + "s train in " + Proficiencies.armorProficiencyText(className)
				+ " armor -- the " + kind + " " + item.name
				+ " stays in your pack. (Class restriction.)";
		}
		if (item instanceof Weapon)
		{
			return cls + "s train with " + Proficiencies.weaponProficiencyText(className)
				+ " -- the " + item.name + " stays in your pack. (Class restriction.)";
		}
		return "The " + item.name + " sits outside " + cls + " training.";
	}

	private static armorProficiencyText(className: string | null): string
	{
		switch (Proficiencies.normalize(className))
		{
		case "barbarian":
		case "cleric":
		case "ranger":
			return "light/medium";
		case "druid":
			return "light/medium non-metal";
		case "bard":
		case "rogue":
		case "warlock":
		case "merchant":
			return "light";
		case "monk":
		case "sorcerer":
		case "wizard":
			return "traveling clothes";
		default:
			return "all";
		}
	}

	private static weaponProficiencyText(className: string | null): string
	{
		switch (Proficiencies.normalize(className))
		{
		case "monk":
		case "merchant":
			return "simple weapons and shortswords";
		case "rogue":
		case "bard":
			return "simple weapons, longswords, and shortswords";
		case "druid":
			return "daggers, quarterstaves, maces, spears, slings, scimitars";
		case "wizard":
			return "daggers, quarterstaves, slings";
		case "cleric":
		case "sorcerer":
		case "warlock":
			return "simple weapons";
		default:
			return "simple and martial weapons";
		}
	}

	/** One-line proficiency summary for character sheets and help. */
	static describe(className: string | null): string
	{
		switch (Proficiencies.normalize(className))
		{
		case "barbarian":
			return "Proficiencies: light/medium armor, shields, simple + martial weapons.";
		case "fighter":
			return "Proficiencies: all armor, shields, simple + martial weapons.";
		case "monk":
			return "Proficiencies: monk defense (AC 10 + Dex + Wis), "
				+ "simple weapons + shortsword.";
		case "paladin":
			return "Proficiencies: all armor, shields, simple + martial weapons.";
		case "merchant":
			return "Proficiencies: light armor, simple weapons + shortsword. "
				+ "(Merchant is an NPC-only class; players cannot take it.)";
		case "rogue":
			return "Proficiencies: light armor, simple weapons + "
				+ "longsword/shortsword.";
		case "bard":
			return "Proficiencies: light armor, simple weapons + "
				+ "longsword/shortsword. Charisma caster; Bardic Inspiration.";
		case "cleric":
			return "Proficiencies: light/medium armor, shields, simple weapons. "
				+ "Wisdom caster; Channel Divinity.";
		case "druid":
			return "Proficiencies: light/medium non-metal armor, non-metal shields, "
				+ "druid weapons. Wisdom caster; Wild Shape.";
		case "ranger":
			return "Proficiencies: light/medium armor, shields, simple + martial "
				+ "weapons. Wisdom half-caster from level 2; tracking.";
		case "sorcerer":
			return "Proficiencies: simple weapons. "
				+ "Charisma caster; sorcery points/metamagic.";
		case "warlock":
			return "Proficiencies: light armor, simple weapons. "
				+ "Charisma pact caster; Eldritch Blast, short-rest slots.";
		case "wizard":
			return "Proficiencies: dagger/quarterstaff/sling. "
				+ "Intelligence caster; spellbook, Arcane Recovery.";
		default:
			return "Proficiencies: simple weapons.";
		}
	}

	private static normalize(className: string | null): string
	{
		return className === null ? "" : className.trim().toLowerCase();
	}
}

export namespace Proficiencies
{
	export type WeaponCategory = (typeof WeaponCategory)[keyof typeof WeaponCategory];
	export type ArmorCategory = (typeof ArmorCategory)[keyof typeof ArmorCategory];
}
