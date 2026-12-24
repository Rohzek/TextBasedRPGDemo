import { Character } from "../../game/character/Character.js";
import { Race } from "../../game/character/race/Race.js";
import { Abilities } from "../../game/character/stats/Abilities.js";
import { Core } from "../../game/character/stats/Core.js";
import { Storage } from "./SaveStorage.js";

/**
 * Writes characters as plain JSON `.char` documents, the same format
 * the original game used (an old save like examples/Erika.char still
 * loads). {@link Save.toJson} is the storage-free core; the document
 * itself lives in {@link Storage.current} (localStorage on the web)
 * instead of a file. Key names, order, and shapes are exactly the
 * Java Gson output (pretty-printed, nulls serialized).
 */
export class Save
{
	/**
	 * Save under the given character name. Java took a file name
	 * ("Testa.char"); a trailing ".char" is stripped so either form
	 * lands on the same document.
	 */
	public static Write(character: Character, fileName: string): void
	{
		Save.write(character, fileName.replace(/\.char$/, ""));
	}

	/** Save under `name` (default: the character's own name). */
	public static write(character: Character, name: string = character.name): void
	{
		Storage.current.writeCharacter(name, Save.toJson(character));
	}

	public static toJson(character: Character): string
	{
		const json = {
			name: character.name,
			gender: character.gender,
			health: Save.health(character),
			mana: Save.mana(character),
			ac: character.ac,
			level: character.level,
			experience: character.experience,
			stats: Save.stats(character),
			race: Save.race(character),
			class: Save.characterClass(character),
			magicks: Save.magicks(character),
			inventory: Save.inventory(character),
			battles: character.battles,
			deepest_floor: character.deepestFloor,
			deepest_cleared_floor: character.deepestClearedFloor,
			bosses_beaten: character.bossesBeaten,
			inn_room_access: character.innRoomAccess,
			bank_access: character.bankAccess,
			town_tile: character.townTile,
			looked_tiles: [...character.lookedTiles],
			visited_tiles: [...character.visitedTiles],
			examined_tiles: [...character.examinedTiles],
			// Paladin resources remaining (-1 = full; absent in old saves).
			lay_on_hands_pool: character.layOnHandsPool,
			smite_uses: character.smiteUses,
			greater_smite_uses: character.greaterSmiteUses,
			known_spells: [...character.knownSpells],
			spell_slots_remaining: [...character.spellSlotsRemaining],
			feature_uses: character.featureUses,
			arcane_recovery_used: character.arcaneRecoveryUsed,
			mage_armor: character.mageArmor,
			poisoned: character.poisoned,
			poison_guard: character.poisonGuard,
			poisoned_weapon: character.poisonedWeapon,
			mousey_charm_claimed: character.mouseyCharmClaimed,
			known_recipes: [...character.knownRecipes],
			dish_buff: character.dishBuff == null ? null : { ...character.dishBuff },
		};

		return JSON.stringify(json, null, 2);
	}

	private static health(character: Character): { current: number; max: number }
	{
		return {
			current: character.health.current,
			max: character.health.max,
		};
	}

	private static mana(character: Character): { current: number; max: number }
	{
		// Bug fix: this used to write the health values into the mana fields.
		return {
			current: character.mana.current,
			max: character.mana.max,
		};
	}

	private static stats(character: Character): object
	{
		return {
			core: Save.core(character.stats.core),
			abilities: Save.abilities(character.stats.abilities),
		};
	}

	private static core(core: Core): object
	{
		return {
			strength: core.strength,
			dexterity: core.dexterity,
			constitution: core.constitution,
			intelligence: core.intelligence,
			wisdom: core.wisdom,
			charisma: core.charisma,
			initiative: core.initiative,
		};
	}

	private static abilities(abilities: Abilities): object
	{
		return {
			firstAid: abilities.firstAid,
		};
	}

	private static race(character: Character): object
	{
		const race = character.race!;
		return {
			name: race.name,
			age: race.age,
			weight: race.weight,
			heightCentimeters: race.heightCentimeters,
			traits: Save.traits(race),
			languages: Save.languages(race),
		};
	}

	private static traits(race: Race): string[]
	{
		const traits: string[] = [];
		for (const trait of race.traits)
		{
			traits.push(trait.name);
		}
		return traits;
	}

	private static languages(race: Race): string[]
	{
		const languages: string[] = [];
		for (const language of race.languages)
		{
			languages.push(language);
		}
		return languages;
	}

	private static characterClass(character: Character): object
	{
		// Java dereferences god/alignment directly (and would throw if
		// either is null, as Load can produce for unknown names); the
		// port serializes null instead, matching Gson serializeNulls.
		return {
			name: character.character_class!.getName(),
			god: character.character_class!.getGod()?.name ?? null,
			alignment: character.character_class!.getAlignment()?.name ?? null,
		};
	}

	private static magicks(_character: Character): never[]
	{
		// Magic was never implemented; the field stays for save compatibility.
		return [];
	}

	private static inventory(character: Character): object
	{
		// Plain names, except charge-based gear which carries its
		// remaining charges as {name, charges}. Load accepts both,
		// so old saves (all names) still read exactly as before.
		const items: (string | { name: string; charges: number })[] = [];
		for (const item of character.inventory.items)
		{
			items.push(item.charges == null ? item.name
				: { name: item.name, charges: item.charges });
		}

		const armors: string[] = [];
		for (const armor of character.inventory.armor)
		{
			armors.push(armor.name);
		}

		return {
			platinum: character.inventory.platinum,
			gold: character.inventory.gold,
			electrum: character.inventory.electrum,
			silver: character.inventory.silver,
			copper: character.inventory.copper,
			items,
			main_hand: character.inventory.main_hand.name,
			off_hand: character.inventory.off_hand.name,
			armor: armors,
		};
	}
}
