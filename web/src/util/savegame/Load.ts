import { Cooking } from "../../game/cooking/Cooking.js";
import { Character } from "../../game/character/Character.js";
import { Inventory } from "../../game/character/Inventory.js";
import { Magic } from "../../game/character/Magic.js";
import { Alignment } from "../../game/character/alignment/Alignment.js";
import { Alignments } from "../../game/character/alignment/Alignments.js";
import { Classes } from "../../game/character/classes/Classes.js";
import { IClass } from "../../game/character/classes/IClass.js";
import { Health } from "../../game/character/health/Health.js";
import { Mana } from "../../game/character/mana/Mana.js";
import { Race } from "../../game/character/race/Race.js";
import { Races } from "../../game/character/race/Races.js";
import { God } from "../../game/character/religion/God.js";
import { Gods } from "../../game/character/religion/Gods.js";
import { Abilities } from "../../game/character/stats/Abilities.js";
import { Core } from "../../game/character/stats/Core.js";
import { Stats } from "../../game/character/stats/Stats.js";
import { Trait } from "../../game/character/traits/Trait.js";
import { Traits } from "../../game/character/traits/Traits.js";
import { Armor } from "../../game/items/Armor.js";
import { Item } from "../../game/items/Item.js";
import { Items } from "../../game/items/Items.js";
import { Spells } from "../../game/magic/Spells.js";
import { Storage } from "./SaveStorage.js";

type JsonObject = Record<string, unknown>;

/**
 * Reads `.char` JSON saves (see {@link Save}). {@link Load.fromJson}
 * is the storage-free core the web version reuses; documents come
 * from {@link Storage.current}. Returns null when a save can't be
 * read, so the game can fall back to character generation
 * (the original returned a blank character, which then crashed combat).
 */
export class Load
{
	/**
	 * Load under the given character name. Java took a file name
	 * ("Testa.char"); a trailing ".char" is stripped so either form
	 * reads the same document.
	 */
	public static Read(fileName: string): Character | null
	{
		return Load.read(fileName.replace(/\.char$/, ""));
	}

	/** Load the character document stored under `name`, or null. */
	public static read(name: string): Character | null
	{
		const text = Storage.current.readCharacter(name);
		return text == null ? null : Load.fromJson(text);
	}

	public static fromJson(text: string): Character | null
	{
		try
		{
			const json = asObject(JSON.parse(text));
			const name = getString(json, "name");
			const gender = getString(json, "gender");
			const health = Load.health(asObject(json["health"]));
			const mana = Load.mana(asObject(json["mana"]));
			const ac = getInt(json, "ac");
			const level = getInt(json, "level");
			const experience = getInt(json, "experience");
			const stats = Load.stats(asObject(json["stats"]));
			const race = Load.race(asObject(json["race"]));
			const characterClass = Load.characterClass(asObject(json["class"]));
			const magicks = Load.magicks(asArray(json["magicks"]));
			const inventory = Load.inventory(asObject(json["inventory"]));
			const battles = getInt(json, "battles");

			if (race == null || characterClass == null)
			{
				return null;
			}
			const character = new Character(name, gender, health, mana, ac, level, experience,
				stats, race, characterClass, magicks, inventory, battles);
			// Older saves predate dungeon floors; absent means never entered.
			character.deepestFloor = has(json, "deepest_floor") ? getInt(json, "deepest_floor") : 0;
			character.bossesBeaten = has(json, "bosses_beaten") ? getInt(json, "bosses_beaten") : 0;
			// Deepest cleared floor (starting-floor choice). Older
			// saves migrate conservatively: reaching floor N+1
			// proves floor N was cleared; a boss beaten without
			// descending proves floor 1. Never guess deeper.
			character.deepestClearedFloor = has(json, "deepest_cleared_floor")
				? Math.max(0, getInt(json, "deepest_cleared_floor"))
				: character.deepestFloor > 1 ? character.deepestFloor - 1
					: character.bossesBeaten > 0 ? 1 : 0;
			// Inn room access is per character; old saves never paid.
			character.innRoomAccess = has(json, "inn_room_access")
				&& asBoolean(json["inn_room_access"]);
			// Bank access is per character too; migration for known
			// faces happens when they next enter town.
			character.bankAccess = has(json, "bank_access")
				&& asBoolean(json["bank_access"]);
			// Town position; old saves start at the gate.
			character.townTile = has(json, "town_tile") ? getString(json, "town_tile") : "gate";
			if (has(json, "looked_tiles") && Array.isArray(json["looked_tiles"]))
			{
				for (const element of json["looked_tiles"] as unknown[])
				{
					character.lookedTiles.push(asString(element));
				}
			}
			// Dynamic-text familiarity; absent in old saves (looked
			// tiles still count as familiar, the rest start fresh).
			if (has(json, "visited_tiles") && Array.isArray(json["visited_tiles"]))
			{
				for (const element of json["visited_tiles"] as unknown[])
				{
					character.visitedTiles.push(asString(element));
				}
			}
			if (has(json, "examined_tiles") && Array.isArray(json["examined_tiles"]))
			{
				for (const element of json["examined_tiles"] as unknown[])
				{
					character.examinedTiles.push(asString(element));
				}
			}
			// Paladin resources; absent (old save) means full.
			character.layOnHandsPool = has(json, "lay_on_hands_pool")
				? getInt(json, "lay_on_hands_pool") : -1;
			character.smiteUses = has(json, "smite_uses") ? getInt(json, "smite_uses") : -1;
			character.greaterSmiteUses = has(json, "greater_smite_uses")
				? getInt(json, "greater_smite_uses") : -1;
			// Spells; old saves get the class starting set.
			if (has(json, "known_spells") && Array.isArray(json["known_spells"]))
			{
				for (const element of json["known_spells"] as unknown[])
				{
					character.knownSpells.push(asString(element));
				}
			} else
			{
				character.knownSpells.push(...Spells.startingKnown(character.className()));
			}
			if (has(json, "spell_slots_remaining")
				&& Array.isArray(json["spell_slots_remaining"]))
			{
				let i = 0;
				for (const element of json["spell_slots_remaining"] as unknown[])
				{
					if (i < 3)
					{
						character.spellSlotsRemaining[i++] = asInt(element);
					}
				}
			}
			character.featureUses = has(json, "feature_uses") ? getInt(json, "feature_uses") : -1;
			character.arcaneRecoveryUsed = has(json, "arcane_recovery_used")
				&& asBoolean(json["arcane_recovery_used"]);
			character.mageArmor = has(json, "mage_armor")
				&& asBoolean(json["mage_armor"]);
			character.poisoned = has(json, "poisoned")
				&& asBoolean(json["poisoned"]);
			character.poisonGuard = has(json, "poison_guard")
				&& asBoolean(json["poison_guard"]);
			character.poisonedWeapon = has(json, "poisoned_weapon")
				&& asBoolean(json["poisoned_weapon"]);
			character.mouseyCharmClaimed = has(json, "mousey_charm_claimed")
				&& asBoolean(json["mousey_charm_claimed"]);
			const cookingState = Cooking.deserialize({ known_recipes: json["known_recipes"], dish_buff: json["dish_buff"] });
			character.knownRecipes = cookingState.knownRecipes;
			character.dishBuff = cookingState.buff;
			// Class-proficiency migration: gear this class may not use
			// (equipped before restrictions existed) returns to the
			// pack with a notice; items are never deleted.
			character.unequipIllegalGear();
			character.recalculateAC();
			return character;
		} catch (e)
		{
			console.error(e);
			return null;
		}
	}

	private static health(json: JsonObject): Health
	{
		return new Health(getInt(json, "current"), getInt(json, "max"));
	}

	private static mana(json: JsonObject): Mana
	{
		return new Mana(getInt(json, "current"), getInt(json, "max"));
	}

	private static stats(json: JsonObject): Stats
	{
		return new Stats(Load.core(asObject(json["core"])),
			Load.abilities(asObject(json["abilities"])));
	}

	private static core(json: JsonObject): Core
	{
		const core = new Core(getInt(json, "strength"), getInt(json, "dexterity"),
			getInt(json, "constitution"), getInt(json, "intelligence"), getInt(json, "wisdom"),
			getInt(json, "charisma"));
		core.initiative = getInt(json, "initiative");
		return core;
	}

	private static abilities(json: JsonObject): Abilities
	{
		return new Abilities(getInt(json, "firstAid"));
	}

	private static race(json: JsonObject): Race | null
	{
		let race: Race | null = null;
		const name = getString(json, "name");
		for (const candidate of Races.RACES)
		{
			if (candidate.name.toLowerCase() === name.toLowerCase())
			{
				race = candidate.copy();
			}
		}
		if (race == null)
		{
			return null;
		}

		race.age = getInt(json, "age");
		race.weight = asNumber(json["weight"]);
		race.heightCentimeters = asNumber(json["heightCentimeters"]);
		race.centimetersToFeetInches(race.heightCentimeters);

		const traits: Trait[] = [];
		for (const element of asArray(json["traits"]))
		{
			const traitName = asString(element);
			for (const trait of Traits.TRAITS)
			{
				if (trait.name.toLowerCase() === traitName.toLowerCase())
				{
					traits.push(trait);
				}
			}
		}

		const languages: string[] = [];
		for (const element of asArray(json["languages"]))
		{
			languages.push(asString(element));
		}

		race.traits = traits;
		race.languages = languages;
		return race;
	}

	private static characterClass(json: JsonObject): IClass | null
	{
		let characterClass: IClass | null = null;
		const name = getString(json, "name");
		for (const candidate of Classes.CLASSES)
		{
			if (candidate.getName().toLowerCase() === name.toLowerCase())
			{
				characterClass = candidate.copy();
			}
		}
		if (characterClass == null)
		{
			return null;
		}

		let god: God | null = null;
		const godName = getString(json, "god");
		for (const candidate of Gods.GODS)
		{
			if (candidate.name.toLowerCase() === godName.toLowerCase())
			{
				god = candidate.copy();
			}
		}

		let alignment: Alignment | null = null;
		const alignmentName = getString(json, "alignment");
		for (const candidate of Alignments.ALIGNMENTS)
		{
			if (candidate.name.toLowerCase() === alignmentName.toLowerCase())
			{
				alignment = candidate.copy();
			}
		}

		characterClass.setGod(god);
		characterClass.setAlignment(alignment);
		return characterClass;
	}

	private static magicks(_json: unknown[]): Magic[]
	{
		// Magic was never implemented; the field stays for save compatibility.
		return [];
	}

	private static inventory(json: JsonObject): Inventory
	{
		const platinum = getInt(json, "platinum");
		const gold = getInt(json, "gold");
		// Electrum is new; older saves simply have none.
		const electrum = has(json, "electrum") ? getInt(json, "electrum") : 0;
		const silver = getInt(json, "silver");
		const copper = getInt(json, "copper");

		const items: Item[] = [];
		for (const element of asArray(json["items"]))
		{
			// "Name" (old saves) or {name, charges} for gear.
			let name: string;
			let charges: number | undefined = undefined;
			if (typeof element === "object" && element !== null
				&& !Array.isArray(element))
			{
				const entry = element as JsonObject;
				name = asString(entry["name"]);
				if (typeof entry["charges"] === "number")
				{
					charges = Math.max(0, Math.trunc(entry["charges"]));
				}
			} else
			{
				name = asString(element);
			}
			const item = Items.byName(name);
			if (item != null && item !== Items.NOTHING)
			{
				const copy = item.copy();
				if (charges !== undefined && copy.charges != null)
				{
					copy.charges = charges;
				}
				items.push(copy);
			}
		}

		const mainHand = Load.findItem(getString(json, "main_hand"));
		const offHand = Load.findItem(getString(json, "off_hand"));

		const armors: Armor[] = [];
		for (const element of asArray(json["armor"]))
		{
			// Search the whole item table, not just the leather set, so
			// studded/iron pieces survive a reload too.
			const item = Items.byName(asString(element));
			if (item instanceof Armor)
			{
				armors.push(item.copy());
			}
		}

		const inventory = new Inventory(platinum, gold, silver, copper, items, mainHand, offHand,
			armors);
		inventory.electrum = electrum;
		return inventory;
	}

	private static findItem(name: string): Item
	{
		const found = Items.byName(name);
		return found == null ? Items.NOTHING : found.copy();
	}
}

// Gson-style strict accessors: a missing or wrong-typed required
// field throws, and fromJson turns that into null, as in Java.

function has(json: JsonObject, key: string): boolean
{
	return Object.prototype.hasOwnProperty.call(json, key);
}

function asObject(element: unknown): JsonObject
{
	if (element == null || typeof element !== "object" || Array.isArray(element))
	{
		throw new Error("Expected a JSON object");
	}
	return element as JsonObject;
}

function asArray(element: unknown): unknown[]
{
	if (!Array.isArray(element))
	{
		throw new Error("Expected a JSON array");
	}
	return element;
}

function asString(element: unknown): string
{
	if (typeof element !== "string")
	{
		throw new Error("Expected a JSON string");
	}
	return element;
}

function asNumber(element: unknown): number
{
	if (typeof element !== "number")
	{
		throw new Error("Expected a JSON number");
	}
	return element;
}

function asInt(element: unknown): number
{
	return Math.trunc(asNumber(element));
}

function asBoolean(element: unknown): boolean
{
	if (typeof element !== "boolean")
	{
		throw new Error("Expected a JSON boolean");
	}
	return element;
}

function getString(json: JsonObject, key: string): string
{
	return asString(json[key]);
}

function getInt(json: JsonObject, key: string): number
{
	return asInt(json[key]);
}
