package com.rohzek.rpg.util.savegame;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.race.Race;
import com.rohzek.rpg.game.character.stats.Abilities;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.character.traits.Trait;
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.util.AppPaths;

/**
 * Writes characters as plain JSON {@code .char} files, the same format the
 * original game used (an old save like examples/Erika.char still loads).
 * {@link #toJson} is the storage-free core: the web version will keep the
 * same JSON in localStorage or the site database instead of a file.
 */
public class Save
{
	/** Save into the characters folder under the given file name. */
	public static void Write(Character character, String fileName)
	{
		write(character, AppPaths.charactersDir().resolve(fileName));
	}

	public static void write(Character character, Path file)
	{
		try
		{
			Files.createDirectories(file.getParent());
			Files.writeString(file, toJson(character), StandardCharsets.UTF_8);
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	public static String toJson(Character character)
	{
		JsonObject json = new JsonObject();
		json.addProperty("name", character.name);
		json.addProperty("gender", character.gender);
		json.add("health", health(character));
		json.add("mana", mana(character));
		json.addProperty("ac", character.ac);
		json.addProperty("level", character.level);
		json.addProperty("experience", character.experience);
		json.add("stats", stats(character));
		json.add("race", race(character));
		json.add("class", characterClass(character));
		json.add("magicks", magicks(character));
		json.add("inventory", inventory(character));
		json.addProperty("battles", character.battles);
		json.addProperty("deepest_floor", character.deepestFloor);
		json.addProperty("bosses_beaten", character.bossesBeaten);
		json.addProperty("inn_room_access", character.innRoomAccess);
		json.addProperty("bank_access", character.bankAccess);
		json.addProperty("town_tile", character.townTile);
		JsonArray lookedTiles = new JsonArray();
		for (String tile : character.lookedTiles)
		{
			lookedTiles.add(tile);
		}
		json.add("looked_tiles", lookedTiles);
		JsonArray visitedTiles = new JsonArray();
		for (String tile : character.visitedTiles)
		{
			visitedTiles.add(tile);
		}
		json.add("visited_tiles", visitedTiles);
		JsonArray examinedTiles = new JsonArray();
		for (String tile : character.examinedTiles)
		{
			examinedTiles.add(tile);
		}
		json.add("examined_tiles", examinedTiles);
		// Paladin resources remaining (-1 = full; absent in old saves).
		json.addProperty("lay_on_hands_pool", character.layOnHandsPool);
		json.addProperty("smite_uses", character.smiteUses);
		json.addProperty("greater_smite_uses", character.greaterSmiteUses);
		JsonArray knownSpells = new JsonArray();
		for (String spell : character.knownSpells)
		{
			knownSpells.add(spell);
		}
		json.add("known_spells", knownSpells);
		JsonArray slots = new JsonArray();
		for (int remaining : character.spellSlotsRemaining)
		{
			slots.add(remaining);
		}
		json.add("spell_slots_remaining", slots);
		json.addProperty("feature_uses", character.featureUses);
		json.addProperty("arcane_recovery_used", character.arcaneRecoveryUsed);
		json.addProperty("mage_armor", character.mageArmor);

		Gson gson = new GsonBuilder().serializeNulls().setPrettyPrinting().create();
		return gson.toJson(json);
	}

	private static JsonObject health(Character character)
	{
		JsonObject health = new JsonObject();
		health.addProperty("current", character.health.current);
		health.addProperty("max", character.health.max);
		return health;
	}

	private static JsonObject mana(Character character)
	{
		// Bug fix: this used to write the health values into the mana fields.
		JsonObject mana = new JsonObject();
		mana.addProperty("current", character.mana.current);
		mana.addProperty("max", character.mana.max);
		return mana;
	}

	private static JsonObject stats(Character character)
	{
		JsonObject stats = new JsonObject();
		stats.add("core", core(character.stats.core));
		stats.add("abilities", abilities(character.stats.abilities));
		return stats;
	}

	private static JsonObject core(Core core)
	{
		JsonObject coreObj = new JsonObject();
		coreObj.addProperty("strength", core.strength);
		coreObj.addProperty("dexterity", core.dexterity);
		coreObj.addProperty("constitution", core.constitution);
		coreObj.addProperty("intelligence", core.intelligence);
		coreObj.addProperty("wisdom", core.wisdom);
		coreObj.addProperty("charisma", core.charisma);
		coreObj.addProperty("initiative", core.initiative);
		return coreObj;
	}

	private static JsonObject abilities(Abilities abilities)
	{
		JsonObject abilitiesObj = new JsonObject();
		abilitiesObj.addProperty("firstAid", abilities.firstAid);
		return abilitiesObj;
	}

	private static JsonObject race(Character character)
	{
		JsonObject race = new JsonObject();
		race.addProperty("name", character.race.name);
		race.addProperty("age", character.race.age);
		race.addProperty("weight", character.race.weight);
		race.addProperty("heightCentimeters", character.race.heightCentimeters);
		race.add("traits", traits(character.race));
		race.add("languages", languages(character.race));
		return race;
	}

	private static JsonArray traits(Race race)
	{
		JsonArray traits = new JsonArray();
		for (Trait trait : race.traits)
		{
			traits.add(trait.name);
		}
		return traits;
	}

	private static JsonArray languages(Race race)
	{
		JsonArray languages = new JsonArray();
		for (String language : race.languages)
		{
			languages.add(language);
		}
		return languages;
	}

	private static JsonObject characterClass(Character character)
	{
		JsonObject characterClass = new JsonObject();
		characterClass.addProperty("name", character.character_class.getName());
		characterClass.addProperty("god", character.character_class.getGod().name);
		characterClass.addProperty("alignment", character.character_class.getAlignment().name);
		return characterClass;
	}

	private static JsonArray magicks(Character character)
	{
		// Magic was never implemented; the field stays for save compatibility.
		return new JsonArray();
	}

	private static JsonObject inventory(Character character)
	{
		JsonObject inventory = new JsonObject();
		inventory.addProperty("platinum", character.inventory.platinum);
		inventory.addProperty("gold", character.inventory.gold);
		inventory.addProperty("electrum", character.inventory.electrum);
		inventory.addProperty("silver", character.inventory.silver);
		inventory.addProperty("copper", character.inventory.copper);

		JsonArray items = new JsonArray();
		for (Item item : character.inventory.items)
		{
			items.add(item.name);
		}
		inventory.add("items", items);

		inventory.addProperty("main_hand", character.inventory.main_hand.name);
		inventory.addProperty("off_hand", character.inventory.off_hand.name);

		JsonArray armors = new JsonArray();
		for (Armor armor : character.inventory.armor)
		{
			armors.add(armor.name);
		}
		inventory.add("armor", armors);
		return inventory;
	}
}
