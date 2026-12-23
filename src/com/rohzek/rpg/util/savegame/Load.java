package com.rohzek.rpg.util.savegame;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.character.Magic;
import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.alignment.Alignments;
import com.rohzek.rpg.game.character.classes.Classes;
import com.rohzek.rpg.game.character.classes.IClass;
import com.rohzek.rpg.game.character.health.Health;
import com.rohzek.rpg.game.character.mana.Mana;
import com.rohzek.rpg.game.character.race.Race;
import com.rohzek.rpg.game.character.race.Races;
import com.rohzek.rpg.game.character.religion.God;
import com.rohzek.rpg.game.character.religion.Gods;
import com.rohzek.rpg.game.character.stats.Abilities;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.character.stats.Stats;
import com.rohzek.rpg.game.character.traits.Trait;
import com.rohzek.rpg.game.character.traits.Traits;
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.AppPaths;

/**
 * Reads {@code .char} JSON saves (see {@link Save}). {@link #fromJson} is
 * the storage-free core the web version will reuse. Returns null when a
 * save can't be read, so the game can fall back to character generation
 * (the original returned a blank character, which then crashed combat).
 */
public class Load
{
	/** Load from the characters folder under the given file name. */
	public static Character Read(String fileName)
	{
		return read(AppPaths.charactersDir().resolve(fileName));
	}

	public static Character read(Path file)
	{
		try
		{
			return fromJson(Files.readString(file, StandardCharsets.UTF_8));
		} catch (IOException e)
		{
			e.printStackTrace();
			return null;
		}
	}

	public static Character fromJson(String text)
	{
		try
		{
			JsonObject json = JsonParser.parseString(text).getAsJsonObject();
			String name = getString(json, "name");
			String gender = getString(json, "gender");
			Health health = health(json.getAsJsonObject("health"));
			Mana mana = mana(json.getAsJsonObject("mana"));
			int ac = getInt(json, "ac");
			int level = getInt(json, "level");
			int experience = getInt(json, "experience");
			Stats stats = stats(json.getAsJsonObject("stats"));
			Race race = race(json.getAsJsonObject("race"));
			IClass characterClass = characterClass(json.getAsJsonObject("class"));
			List<Magic> magicks = magicks(json.getAsJsonArray("magicks"));
			Inventory inventory = inventory(json.getAsJsonObject("inventory"));
			int battles = getInt(json, "battles");

			if (race == null || characterClass == null)
			{
				return null;
			}
			Character character = new Character(name, gender, health, mana, ac, level, experience, stats, race,
					characterClass, magicks, inventory, battles);
			// Older saves predate dungeon floors; absent means never entered.
			character.deepestFloor = json.has("deepest_floor") ? getInt(json, "deepest_floor") : 0;
		character.bossesBeaten = json.has("bosses_beaten") ? getInt(json, "bosses_beaten") : 0;
			// Inn room access is per character; old saves never paid.
			character.innRoomAccess = json.has("inn_room_access")
					&& json.get("inn_room_access").getAsBoolean();
			character.bankAccess = json.has("bank_access")
					&& json.get("bank_access").getAsBoolean();
			// Town position; old saves start at the gate.
			character.townTile = json.has("town_tile") ? getString(json, "town_tile") : "gate";
			if (json.has("looked_tiles") && json.get("looked_tiles").isJsonArray())
			{
				for (com.google.gson.JsonElement element : json.getAsJsonArray("looked_tiles"))
				{
					character.lookedTiles.add(element.getAsString());
				}
			}
			// Dynamic-text familiarity; absent in old saves (looked
			// tiles still count as familiar, the rest start fresh).
			if (json.has("visited_tiles") && json.get("visited_tiles").isJsonArray())
			{
				for (com.google.gson.JsonElement element : json.getAsJsonArray("visited_tiles"))
				{
					character.visitedTiles.add(element.getAsString());
				}
			}
			if (json.has("examined_tiles") && json.get("examined_tiles").isJsonArray())
			{
				for (com.google.gson.JsonElement element : json.getAsJsonArray("examined_tiles"))
				{
					character.examinedTiles.add(element.getAsString());
				}
			}
			// Paladin resources; absent (old save) means full.
			character.layOnHandsPool = json.has("lay_on_hands_pool")
					? getInt(json, "lay_on_hands_pool") : -1;
			character.smiteUses = json.has("smite_uses") ? getInt(json, "smite_uses") : -1;
			character.greaterSmiteUses = json.has("greater_smite_uses")
					? getInt(json, "greater_smite_uses") : -1;
			// Spells; old saves get the class starting set.
			if (json.has("known_spells") && json.get("known_spells").isJsonArray())
			{
				for (com.google.gson.JsonElement element : json.getAsJsonArray("known_spells"))
				{
					character.knownSpells.add(element.getAsString());
				}
			} else
			{
				character.knownSpells.addAll(
						com.rohzek.rpg.game.magic.Spells.startingKnown(character.className()));
			}
			if (json.has("spell_slots_remaining")
					&& json.get("spell_slots_remaining").isJsonArray())
			{
				int i = 0;
				for (com.google.gson.JsonElement element : json
						.getAsJsonArray("spell_slots_remaining"))
				{
					if (i < 3)
					{
						character.spellSlotsRemaining[i++] = element.getAsInt();
					}
				}
			}
			character.featureUses = json.has("feature_uses") ? getInt(json, "feature_uses") : -1;
			character.arcaneRecoveryUsed = json.has("arcane_recovery_used")
					&& json.get("arcane_recovery_used").getAsBoolean();
			character.mageArmor = json.has("mage_armor")
					&& json.get("mage_armor").getAsBoolean();
			// Class-proficiency migration: gear this class may not use
			// (equipped before restrictions existed) returns to the
			// pack with a notice; items are never deleted.
			character.unequipIllegalGear();
			character.recalculateAC();
			return character;
		} catch (RuntimeException e)
		{
			e.printStackTrace();
			return null;
		}
	}

	private static String getString(JsonObject json, String key)
	{
		return json.get(key).getAsString();
	}

	private static int getInt(JsonObject json, String key)
	{
		return json.get(key).getAsInt();
	}

	private static Health health(JsonObject json)
	{
		return new Health(getInt(json, "current"), getInt(json, "max"));
	}

	private static Mana mana(JsonObject json)
	{
		return new Mana(getInt(json, "current"), getInt(json, "max"));
	}

	private static Stats stats(JsonObject json)
	{
		return new Stats(core(json.getAsJsonObject("core")), abilities(json.getAsJsonObject("abilities")));
	}

	private static Core core(JsonObject json)
	{
		Core core = new Core(getInt(json, "strength"), getInt(json, "dexterity"), getInt(json, "constitution"),
				getInt(json, "intelligence"), getInt(json, "wisdom"), getInt(json, "charisma"));
		core.initiative = getInt(json, "initiative");
		return core;
	}

	private static Abilities abilities(JsonObject json)
	{
		return new Abilities(getInt(json, "firstAid"));
	}

	private static Race race(JsonObject json)
	{
		Race race = null;
		String name = getString(json, "name");
		for (Race candidate : Races.RACES)
		{
			if (candidate.name.equalsIgnoreCase(name))
			{
				race = candidate.copy();
			}
		}
		if (race == null)
		{
			return null;
		}

		race.age = getInt(json, "age");
		race.weight = json.get("weight").getAsFloat();
		race.heightCentimeters = json.get("heightCentimeters").getAsFloat();
		race.centimetersToFeetInches(race.heightCentimeters);

		List<Trait> traits = new ArrayList<>();
		for (JsonElement element : json.getAsJsonArray("traits"))
		{
			String traitName = element.getAsString();
			for (Trait trait : Traits.TRAITS)
			{
				if (trait.name.equalsIgnoreCase(traitName))
				{
					traits.add(trait);
				}
			}
		}

		ArrayList<String> languages = new ArrayList<>();
		for (JsonElement element : json.getAsJsonArray("languages"))
		{
			languages.add(element.getAsString());
		}

		race.traits = traits;
		race.languages = languages;
		return race;
	}

	private static IClass characterClass(JsonObject json)
	{
		IClass characterClass = null;
		String name = getString(json, "name");
		for (IClass candidate : Classes.CLASSES)
		{
			if (candidate.getName().equalsIgnoreCase(name))
			{
				characterClass = candidate.copy();
			}
		}
		if (characterClass == null)
		{
			return null;
		}

		God god = null;
		String godName = getString(json, "god");
		for (God candidate : Gods.GODS)
		{
			if (candidate.name.equalsIgnoreCase(godName))
			{
				god = candidate.copy();
			}
		}

		Alignment alignment = null;
		String alignmentName = getString(json, "alignment");
		for (Alignment candidate : Alignments.ALIGNMENTS)
		{
			if (candidate.name.equalsIgnoreCase(alignmentName))
			{
				alignment = candidate.copy();
			}
		}

		characterClass.setGod(god);
		characterClass.setAlignment(alignment);
		return characterClass;
	}

	private static List<Magic> magicks(JsonArray json)
	{
		// Magic was never implemented; the field stays for save compatibility.
		return new ArrayList<>();
	}

	private static Inventory inventory(JsonObject json)
	{
		int platinum = getInt(json, "platinum");
		int gold = getInt(json, "gold");
		// Electrum is new; older saves simply have none.
		int electrum = json.has("electrum") ? getInt(json, "electrum") : 0;
		int silver = getInt(json, "silver");
		int copper = getInt(json, "copper");

		List<Item> items = new ArrayList<>();
		for (JsonElement element : json.getAsJsonArray("items"))
		{
			Item item = Items.byName(element.getAsString());
			if (item != null && item != Items.NOTHING)
			{
				items.add(item.copy());
			}
		}

		Item mainHand = findItem(getString(json, "main_hand"));
		Item offHand = findItem(getString(json, "off_hand"));

		List<Armor> armors = new ArrayList<>();
		for (JsonElement element : json.getAsJsonArray("armor"))
		{
			// Search the whole item table, not just the leather set, so
			// studded/iron pieces survive a reload too.
			Item item = Items.byName(element.getAsString());
			if (item instanceof Armor armor)
			{
				armors.add(armor.copy());
			}
		}

		Inventory inventory = new Inventory(platinum, gold, silver, copper, items, mainHand, offHand,
				armors);
		inventory.electrum = electrum;
		return inventory;
	}

	private static Item findItem(String name)
	{
		Item found = Items.byName(name);
		return found == null ? Items.NOTHING : found.copy();
	}
}
