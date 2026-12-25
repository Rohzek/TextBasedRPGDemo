import { Settings } from "../util/Settings.js";
import { Units } from "../util/Units.js";
import type { Character } from "./character/Character.js";
import { Proficiencies } from "./character/classes/Proficiencies.js";
import { Armor } from "./items/Armor.js";
import type { Item } from "./items/Item.js";
import { ItemPotion } from "./items/ItemPotion.js";
import { Shield } from "./items/Shield.js";
import { Weapon } from "./items/Weapon.js";
import { groupItems } from "./items/ItemGroups.js";
import { Items } from "./items/Items.js";
import { Spells } from "./magic/Spells.js";

/**
 * Structured, read-only snapshot of the player character for the
 * web front end's paper character-sheet modal and inventory panel
 * (web only; the Java engine keeps the typed 'character' /
 * 'inventory' screens).
 *
 * Plain JSON-safe data: no class instances, no live references --
 * mutating a snapshot never touches the character, and a snapshot
 * never changes under the UI. Call {@link characterSnapshot} (or
 * `Game.characterSnapshot()`) again for fresh values. The engine
 * also pushes one through the optional
 * `GameIO.setCharacterSnapshot` hook whenever it emits the town /
 * dungeon map panel, and pushes null where it clears panels
 * (title, creation), so a modal button always has current data
 * without holding a Game reference.
 *
 * Display strings (height, weight, carryingWeight, coin and item
 * details, classInfo, spellText, paladinText) follow the player's
 * current settings and the typed sheet's wording, so the modal
 * and the typed 'character' screen agree.
 */
export interface CharacterSnapshot
{
	name: string;
	gender: string;
	/** Race name, or null before creation assigns one. */
	race: string | null;
	/** Base class name ("Paladin"); "" before creation assigns one. */
	className: string;
	/** Class as shown on sheets ("Fallen Paladin (Oathbreaker)"). */
	classTitle: string;
	alignment: string | null;
	god: string | null;
	age: number | null;
	/** Display height per units setting, e.g. `5'7"` or "170 cm". */
	height: string | null;
	/** Display body weight per units setting, e.g. "150 lb". */
	weight: string | null;
	languages: string[];
	level: number;
	experience: number;
	/** Total XP at which the next level is gained. */
	experienceForNextLevel: number;
	/** XP still needed for the next level (never negative). */
	experienceToNextLevel: number;
	proficiencyBonus: number;
	hp: { current: number; max: number };
	/** Mana ("MP" on the typed sheet). */
	mp: { current: number; max: number };
	/** Current AC, recalculated from equipped gear. */
	armorClass: number;
	isCaster: boolean;
	/** One entry per spell level 1..3, including max 0 levels. */
	spellSlots: { level: number; remaining: number; max: number }[];
	/** Null for non-casters. */
	spellAttackBonus: number | null;
	/** Null for non-casters. */
	spellSaveDc: number | null;
	/** Signature feature uses (inspiration/channel/...); null if none. */
	featureUses: { remaining: number; max: number } | null;
	/** Paladin resources; null for other classes. */
	paladin: {
		fallen: boolean;
		layOnHands: { remaining: number; max: number };
		smite: { remaining: number; max: number };
		greaterSmite: { remaining: number; max: number };
	} | null;
	/** Six ability scores in sheet order: STR, DEX, CON, INT, WIS, CHA. */
	stats: AbilitySnapshot[];
	abilities: { firstAid: number };
	/** Racial traits. */
	traits: { name: string; description: string }[];
	coins: {
		platinum: number;
		gold: number;
		electrum: number;
		silver: number;
		copper: number;
		/** Total purse value in copper (denominations preserved above). */
		totalCopper: number;
		coinCount: number;
		/** Typed-sheet purse line, e.g. "45 gp, 3 sp (48 coins, 0.96 lb)". */
		description: string;
	};
	carryingWeightPounds: number;
	/** Capacity in pounds: Strength x 15 (0.7.1). */
	carryCapacityPounds: number;
	/** Display carrying weight per units setting, e.g. "12.5 lb". */
	carryingWeight: string;
	/** Display capacity, e.g. "150 lb". */
	carryCapacity: string;
	equipped: {
		/** Null = empty hand (fists). */
		mainHand: ItemSnapshot | null;
		/** Null = empty hand. */
		offHand: ItemSnapshot | null;
		/** Worn armor pieces; each carries its slot. */
		armor: ItemSnapshot[];
	};
	/**
	 * Backpack contents condensed into identical stacks
	 * ("Name x#", charges distinct), first-seen order.
	 * Equipped gear is not repeated here.
	 */
	pack: ItemSnapshot[];
	knownSpells: SpellSnapshot[];
	/** One-line proficiency/feature summary, as on the typed sheet. */
	classInfo: string;
	/** Class flavor description; may be "". */
	classDescription: string;
	/** Typed-sheet spell lines; "" for non-casters. */
	spellText: string;
	/** Typed-sheet paladin resource line; "" for other classes. */
	paladinText: string;
	deepestFloor: number;
	bossesBeaten: number;
	battles: number;
}

/** One ability score with its modifier. */
export interface AbilitySnapshot
{
	/** "strength" | "dexterity" | "constitution" | "intelligence" | "wisdom" | "charisma" */
	key: string;
	/** "Strength" etc. */
	label: string;
	/** "STR" etc. */
	short: string;
	score: number;
	modifier: number;
}

/** One item, equipped or in the pack. Kind-specific fields are null otherwise. */
export interface ItemSnapshot
{
	name: string;
	/** Stack size in the pack (1 for equipped / singletons). */
	count: number;
	/** Remaining charges, or null for non-charge items. */
	charges: number | null;
	/** Display label: "Name", "Name x3", "Name (4 charges) x2". */
	displayName: string;
	kind: "weapon" | "armor" | "shield" | "potion" | "item";
	/** Armor slot ("HEAD".."FEET") for armor; null otherwise. */
	slot: string | null;
	/** Value in gold pieces, as in the item tables. */
	valueGold: number;
	weightPounds: number;
	/**
	 * Human detail line: weapon "1d8 slashing, two-handed",
	 * armor "AC 5 (iron, chest)", shield "+2 AC (leather shield)"
	 * (the effective bonus it actually gives, 0.6.0 tiers),
	 * potion "lesser health potion (1d4+1)", plain item "".
	 */
	detail: string;
	/** Weapon damage dice, e.g. "1d8"; null for non-weapons. */
	damage: string | null;
	/** "SLASHING" etc.; null for non-weapons. */
	damageType: string | null;
	/** 1 or 2; null for non-weapons. */
	handedness: number | null;
	/** True if the weapon may go in the off hand; null for non-weapons. */
	offhand: boolean | null;
	/** Armor armor class / shield EFFECTIVE AC bonus; null otherwise. */
	armorClass: number | null;
	/** Armor material ("LEATHER"/"LEATHER_STUDDED"/"IRON") or shield
	 * material ("WOODEN"/"LEATHER"/"IRON"); null otherwise. */
	material: string | null;
	/** "HEALTH_POTION" / "MANA_POTION"; null for non-potions. */
	potionType: string | null;
	/** "LESSER".."GREATER"; null for non-potions. */
	potionLevel: string | null;
}

/** One known spell. */
export interface SpellSnapshot
{
	name: string;
	/** 0 = cantrip. */
	level: number;
	description: string;
	/** Effect dice, e.g. "1d10"; may be "" for utility spells. */
	dice: string;
}

/** Build a fresh {@link CharacterSnapshot} from a character. */
export function characterSnapshot(character: Character): CharacterSnapshot
{
	const race = character.race;
	const characterClass = character.character_class;
	const alignment = characterClass?.getAlignment() ?? null;
	const god = characterClass?.getGod() ?? null;
	const core = character.stats.core;
	const purse = character.inventory.coins();
	const slotsMax = character.spellSlotsMax();
	const caster = character.isCaster();
	const experienceForNextLevel = character.experienceForNextLevel();

	return {
		name: character.name,
		gender: character.gender,
		race: race == null ? null : race.name,
		className: character.className(),
		classTitle: character.classTitle(),
		alignment: alignment == null ? null : alignment.name,
		god: god == null ? null : god.name,
		age: race == null ? null : race.age,
		height: race == null ? null : race.getHeight(Settings.measurements),
		weight: race == null ? null : race.getWeight(Settings.measurements),
		languages: race == null ? [] : [...race.languages],
		level: character.level,
		experience: character.experience,
		experienceForNextLevel,
		experienceToNextLevel: Math.max(0,
			experienceForNextLevel - character.experience),
		proficiencyBonus: character.CalculateProficiency(),
		hp: { current: character.health.current, max: character.health.max },
		mp: { current: character.mana.current, max: character.mana.max },
		armorClass: character.recalculateAC(),
		isCaster: caster,
		spellSlots: slotsMax.map((max, index) => ({
			level: index + 1,
			remaining: character.slotsRemaining(index + 1),
			max,
		})),
		spellAttackBonus: caster ? character.spellAttackBonus() : null,
		spellSaveDc: caster ? character.spellSaveDc() : null,
		featureUses: character.featureUsesMax() > 0
			? { remaining: character.featureUsesRemaining(),
				max: character.featureUsesMax() }
			: null,
		paladin: character.isPaladin()
			? {
				fallen: character.isFallenPaladin(),
				layOnHands: { remaining: character.layOnHandsRemaining(),
					max: character.layOnHandsMax() },
				smite: { remaining: character.smiteRemaining(),
					max: character.smiteMax() },
				greaterSmite: { remaining: character.greaterSmiteRemaining(),
					max: character.greaterSmiteMax() },
			}
			: null,
		stats: [
			ability("strength", "Strength", "STR", core.strength,
				core.GetStrengthMod()),
			ability("dexterity", "Dexterity", "DEX", core.dexterity,
				core.GetDexterityMod()),
			ability("constitution", "Constitution", "CON", core.constitution,
				core.GetConstitutionMod()),
			ability("intelligence", "Intelligence", "INT", core.intelligence,
				core.GetIntelligenceMod()),
			ability("wisdom", "Wisdom", "WIS", core.wisdom,
				core.GetWisdomMod()),
			ability("charisma", "Charisma", "CHA", core.charisma,
				core.GetCharismaMod()),
		],
		abilities: { firstAid: character.stats.abilities.firstAid },
		traits: race == null ? []
			: race.traits.map(trait => ({
				name: trait.name, description: trait.description })),
		coins: {
			platinum: character.inventory.platinum,
			gold: character.inventory.gold,
			electrum: character.inventory.electrum,
			silver: character.inventory.silver,
			copper: character.inventory.copper,
			totalCopper: purse.totalCopper(),
			coinCount: purse.coinCount(),
			description: purse.describe() + " (" + purse.describeWeight() + ")",
		},
		carryingWeightPounds: character.inventory.totalWeightPounds(),
		carryCapacityPounds: character.carryCapacityPounds(),
		carryingWeight: Units.weight(character.inventory.totalWeightPounds()),
		carryCapacity: Units.weight(character.carryCapacityPounds()),
		equipped: {
			mainHand: handSnapshot(character.inventory.main_hand),
			offHand: handSnapshot(character.inventory.off_hand),
			armor: character.inventory.armor.map((piece) => itemSnapshot(piece)),
		},
		pack: groupItems(character.inventory.items).map((group) =>
			itemSnapshot(group.item, group.count, group.label)),
		knownSpells: character.knownSpells.map(spellSnapshot),
		classInfo: Proficiencies.describe(character.className()),
		classDescription: characterClass == null ? ""
			: characterClass.getDescription(),
		spellText: character.spellText(),
		paladinText: character.paladinResourcesText(),
		deepestFloor: character.deepestFloor,
		bossesBeaten: character.bossesBeaten,
		battles: character.battles,
	};
}

function ability(key: string, label: string, short: string, score: number,
	modifier: number): AbilitySnapshot
{
	return { key, label, short, score, modifier };
}

/** Empty hands hold Items.NOTHING (name ""); those snapshot as null. */
function handSnapshot(item: Item): ItemSnapshot | null
{
	return item.name.length === 0 ? null : itemSnapshot(item);
}

function itemSnapshot(item: Item, count = 1, label?: string): ItemSnapshot
{
	const snapshot: ItemSnapshot = {
		name: item.name,
		count,
		charges: item.charges ?? null,
		displayName: label ?? item.name,
		kind: "item",
		slot: null,
		valueGold: Items.effectiveValueGp(item),
		weightPounds: item.weight,
		detail: "",
		damage: null,
		damageType: null,
		handedness: null,
		offhand: null,
		armorClass: null,
		material: null,
		potionType: null,
		potionLevel: null,
	};
	if (item instanceof Weapon)
	{
		snapshot.kind = "weapon";
		snapshot.damage = item.damage;
		snapshot.damageType = item.type;
		snapshot.handedness = item.handedness;
		snapshot.offhand = item.offhand;
		snapshot.detail = item.damage + " " + item.type.toLowerCase()
			+ (item.handedness >= 2 ? ", two-handed" : "")
			+ (item.offhand ? ", off-hand ok" : "");
	} else if (item instanceof Armor)
	{
		snapshot.kind = "armor";
		snapshot.slot = item.slot;
		snapshot.armorClass = item.armorClass;
		snapshot.material = item.material;
		snapshot.detail = "AC " + item.armorClass + " ("
			+ item.material.toLowerCase().replace(/_/g, " ") + ", "
			+ item.slot.toLowerCase() + ")";
	} else if (item instanceof Shield)
	{
		snapshot.kind = "shield";
		snapshot.armorClass = item.effectiveAc();
		snapshot.material = item.type;
		snapshot.detail = "+" + item.effectiveAc() + " AC ("
			+ item.type.toLowerCase() + " shield)";
	} else if (item instanceof ItemPotion)
	{
		snapshot.kind = "potion";
		snapshot.potionType = item.type;
		snapshot.potionLevel = item.level.name;
		snapshot.detail = item.level.name.toLowerCase() + " "
			+ (item.type === ItemPotion.PotionType.HEALTH_POTION
				? "health" : "mana")
			+ " potion (" + item.level.getValue() + ")";
	}
	return snapshot;
}

function spellSnapshot(name: string): SpellSnapshot
{
	const spell = Spells.byName(name);
	return spell == null
		? { name, level: 0, description: "", dice: "" }
		: { name: spell.name(), level: spell.level(),
			description: spell.description(), dice: spell.dice() };
}
