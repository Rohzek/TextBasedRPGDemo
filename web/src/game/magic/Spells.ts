const SpellKind = {
	DAMAGE: "DAMAGE",
	HEAL: "HEAL",
	SHIELD: "SHIELD",
	MAGE_ARMOR: "MAGE_ARMOR",
	HOLD: "HOLD",
	MARK: "MARK",
	UTILITY: "UTILITY",
} as const;
type SpellKind = (typeof SpellKind)[keyof typeof SpellKind];

/**
 * Java record `Spell(String name, int level, Set<String> classes,
 * SpellKind kind, String dice, boolean saveForHalf, String description)`.
 * Record components keep their Java accessor-method spelling:
 * spell.name(), spell.level(), spell.dice(), and so on.
 */
class SpellRecord
{
	private readonly _name: string;
	private readonly _level: number;
	private readonly _classes: Set<string>;
	private readonly _kind: SpellKind;
	private readonly _dice: string;
	private readonly _saveForHalf: boolean;
	private readonly _description: string;

	constructor(name: string, level: number, classes: Set<string>, kind: SpellKind,
		dice: string, saveForHalf: boolean, description: string)
	{
		this._name = name;
		this._level = level;
		this._classes = classes;
		this._kind = kind;
		this._dice = dice;
		this._saveForHalf = saveForHalf;
		this._description = description;
	}

	name(): string
	{
		return this._name;
	}

	level(): number
	{
		return this._level;
	}

	classes(): Set<string>
	{
		return this._classes;
	}

	kind(): SpellKind
	{
		return this._kind;
	}

	dice(): string
	{
		return this._dice;
	}

	saveForHalf(): boolean
	{
		return this._saveForHalf;
	}

	description(): string
	{
		return this._description;
	}

	priceCopper(): number
	{
		switch (this._level)
		{
		case 0:
			return 500;
		case 1:
			return 1000;
		case 2:
			return 2500;
		default:
			return 5000;
		}
	}

	onList(className: string): boolean
	{
		return this._classes.has(className);
	}

	toString(): string
	{
		return this._name;
	}
}

/**
 * Simplified-but-real 5e spellcasting: a small curated list that fits
 * text combat/exploration. Cantrips at-will, leveled spells spend
 * slots (tables in Character), spell attack/DC from casting stat.
 * Ali the spell merchant sells learning for spells on your class
 * list; known spells persist in the .char.
 */
export class Spells
{
	private constructor()
	{
	}

	private static of(...classes: string[]): Set<string>
	{
		return new Set(classes);
	}

	static readonly ALL: SpellRecord[] = [
		// Cantrips
		new SpellRecord("Fire Bolt", 0, Spells.of("Wizard", "Sorcerer"), SpellKind.DAMAGE, "1d10", false,
			"A mote of fire. SpellRecord attack."),
		new SpellRecord("Eldritch Blast", 0, Spells.of("Warlock"), SpellKind.DAMAGE, "1d10", false,
			"Crackling force. The warlock classic; +1d10 at level 5."),
		new SpellRecord("Sacred Flame", 0, Spells.of("Cleric"), SpellKind.DAMAGE, "1d8", true,
			"Radiant flame. Save for half."),
		new SpellRecord("Produce Flame", 0, Spells.of("Druid"), SpellKind.DAMAGE, "1d8", false,
			"Flame in hand, thrown. SpellRecord attack."),
		new SpellRecord("Vicious Mockery", 0, Spells.of("Bard"), SpellKind.DAMAGE, "1d4", true,
			"A cutting insult that actually cuts. Save for half."),
		new SpellRecord("Ray of Frost", 0, Spells.of("Wizard", "Sorcerer"), SpellKind.DAMAGE, "1d8", false,
			"Freezing ray. SpellRecord attack."),
		new SpellRecord("Light", 0, Spells.of("Bard", "Cleric", "Sorcerer", "Wizard"), SpellKind.UTILITY, "", false,
			"Bright light. Exploration flavor, hints in dark rooms."),
		// 1st level
		new SpellRecord("Cure Wounds", 1, Spells.of("Bard", "Cleric", "Druid", "Paladin", "Ranger"), SpellKind.HEAL, "1d8", false,
			"Heal 1d8 + casting mod. Works on wounded NPCs."),
		new SpellRecord("Healing Word", 1, Spells.of("Bard", "Cleric", "Druid"), SpellKind.HEAL, "1d4", false,
			"Heal 1d4 + casting mod at range."),
		new SpellRecord("Magic Missile", 1, Spells.of("Wizard", "Sorcerer"), SpellKind.DAMAGE, "3d4+3", false,
			"Three darts, never miss."),
		new SpellRecord("Shield", 1, Spells.of("Wizard", "Sorcerer"), SpellKind.SHIELD, "", false,
			"+5 AC until your next turn."),
		new SpellRecord("Mage Armor", 1, Spells.of("Wizard", "Sorcerer"), SpellKind.MAGE_ARMOR, "", false,
			"AC 13 + Dex in traveling clothes, for the fight/floor."),
		new SpellRecord("Guiding Bolt", 1, Spells.of("Cleric"), SpellKind.DAMAGE, "4d6", false,
			"Radiant bolt. SpellRecord attack."),
		new SpellRecord("Thunderwave", 1, Spells.of("Bard", "Druid", "Sorcerer", "Wizard"), SpellKind.DAMAGE, "2d8", true,
			"Booming wave. Save for half."),
		new SpellRecord("Hunter's Mark", 1, Spells.of("Ranger"), SpellKind.MARK, "1d6", false,
			"Mark prey: +1d6 on your weapon hits this fight."),
		new SpellRecord("Hex", 1, Spells.of("Warlock"), SpellKind.MARK, "1d6", false,
			"Curse: +1d6 on your hits this fight."),
		// 2nd level
		new SpellRecord("Scorching Ray", 2, Spells.of("Sorcerer", "Wizard"), SpellKind.DAMAGE, "6d6", false,
			"Three rays of fire (rolled together). SpellRecord attack."),
		new SpellRecord("Hold Person", 2, Spells.of("Bard", "Cleric", "Druid", "Sorcerer", "Warlock", "Wizard"), SpellKind.HOLD, "", true,
			"Paralyze: enemy loses its next turn. Save negates."),
		new SpellRecord("Prayer of Healing", 2, Spells.of("Cleric"), SpellKind.HEAL, "2d8", false,
			"Slow, strong healing. Out of combat friendly."),
		new SpellRecord("Moonbeam", 2, Spells.of("Druid"), SpellKind.DAMAGE, "2d10", true,
			"A beam of moonlight. Save for half."),
		// 3rd level
		new SpellRecord("Fireball", 3, Spells.of("Sorcerer", "Wizard"), SpellKind.DAMAGE, "8d6", true,
			"The classic. Save for half. Mind the furniture."),
		new SpellRecord("Lightning Bolt", 3, Spells.of("Sorcerer", "Wizard"), SpellKind.DAMAGE, "8d6", true,
			"A line of lightning. Save for half."),
		new SpellRecord("Mass Healing Word", 3, Spells.of("Cleric"), SpellKind.HEAL, "1d4", false,
			"Healing for you and, in spirit, everyone. 1d4 + mod + level."),
	];

	static byName(name: string | null): SpellRecord | null
	{
		if (name === null)
		{
			return null;
		}
		for (const spell of Spells.ALL)
		{
			if (spell.name().toLowerCase() === name.trim().toLowerCase())
			{
				return spell;
			}
		}
		return null;
	}

	static forClass(className: string): SpellRecord[]
	{
		return Spells.ALL.filter((spell) => spell.onList(className));
	}

	/** Starting known set: signature cantrip + two 1st-level (half-casters less). */
	static startingKnown(className: string): string[]
	{
		switch (className)
		{
		case "Wizard":
			return ["Fire Bolt", "Light", "Magic Missile", "Mage Armor"];
		case "Sorcerer":
			return ["Fire Bolt", "Ray of Frost", "Magic Missile", "Shield"];
		case "Warlock":
			return ["Eldritch Blast", "Hex"];
		case "Cleric":
			return ["Sacred Flame", "Light", "Cure Wounds", "Guiding Bolt"];
		case "Druid":
			return ["Produce Flame", "Cure Wounds", "Thunderwave"];
		case "Bard":
			return ["Vicious Mockery", "Light", "Cure Wounds", "Healing Word"];
		case "Ranger":
			return ["Hunter's Mark", "Cure Wounds"];
		case "Paladin":
			return ["Cure Wounds"];
		default:
			return [];
		}
	}

	static isCaster(className: string): boolean
	{
		switch (className)
		{
		case "Bard":
		case "Cleric":
		case "Druid":
		case "Ranger":
		case "Sorcerer":
		case "Warlock":
		case "Wizard":
		case "Paladin":
			return true;
		default:
			return false;
		}
	}

	/** Casting ability name, or null for non-casters. */
	static castingAbility(className: string): string | null
	{
		switch (className)
		{
		case "Wizard":
			return "Intelligence";
		case "Cleric":
		case "Druid":
		case "Ranger":
			return "Wisdom";
		case "Bard":
		case "Sorcerer":
		case "Warlock":
		case "Paladin":
			return "Charisma";
		default:
			return null;
		}
	}
}

/** Top-level aliases for the Java nested types Spells.Kind / Spells.Spell. */
export const Kind = SpellKind;
export type Kind = SpellKind;
export const Spell = SpellRecord;
export type Spell = SpellRecord;

export namespace Spells
{
	export const Kind = SpellKind;
	export type Kind = SpellKind;
	export const Spell = SpellRecord;
	export type Spell = SpellRecord;
}
