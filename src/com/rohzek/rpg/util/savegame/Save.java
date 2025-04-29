package com.rohzek.rpg.util.savegame;

import java.io.FileWriter;
import java.io.IOException;
import java.util.Iterator;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonIOException;
import com.google.gson.JsonObject;
import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.race.Race;
import com.rohzek.rpg.game.character.stats.Abilities;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.character.traits.Trait;
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;

@SuppressWarnings("rawtypes")
public class Save
{
	public static void Write(Character character, String path)
	{
		path = RPGGame.directory + "\\" + path;
		Gson gson = (new GsonBuilder()).serializeNulls().setPrettyPrinting().create();
		JsonObject json = new JsonObject();
		json.addProperty("name", character.name);
		json.addProperty("gender", character.gender);
		json.add("health", health(character));
		json.add("mana", mana(character));
		json.addProperty("ac", (Number) character.ac);
		json.addProperty("level", (Number) character.level);
		json.addProperty("experience", (Number) character.experience);
		json.add("stats", stats(character));
		json.add("race", race(character));
		json.add("class", classs(character));
		json.add("magicks", magicks(character));
		json.add("inventory", inventory(character));
		json.addProperty("battles", (Number) character.battles);

		try
		{
			FileWriter writer = new FileWriter(path, false);
			gson.toJson((JsonElement) json, (Appendable) writer);
			writer.flush();
			writer.close();
		} catch (IOException | JsonIOException var6)
		{
			var6.printStackTrace();
		}

	}

	private static JsonObject health(Character character)
	{
		JsonObject health = new JsonObject();
		health.addProperty("current", (Number) character.health.current);
		health.addProperty("max", (Number) character.health.max);
		return health;
	}

	private static JsonObject mana(Character character)
	{
		JsonObject mana = new JsonObject();
		mana.addProperty("current", (Number) character.health.current);
		mana.addProperty("max", (Number) character.health.max);
		return mana;
	}

	private static JsonObject stats(Character character)
	{
		JsonObject stats = new JsonObject();
		stats.add("core", core(character.stats.core));
		stats.add("abilities", abilites(character.stats.abilities));
		return stats;
	}

	private static JsonObject core(Core core)
	{
		JsonObject coreObj = new JsonObject();
		coreObj.addProperty("strength", (Number) core.strength);
		coreObj.addProperty("dexterity", (Number) core.dexterity);
		coreObj.addProperty("constitution", (Number) core.constitution);
		coreObj.addProperty("intelligence", (Number) core.intelligence);
		coreObj.addProperty("wisdom", (Number) core.wisdom);
		coreObj.addProperty("charisma", (Number) core.charisma);
		coreObj.addProperty("initiative", (Number) core.initiative);
		return coreObj;
	}

	private static JsonObject abilites(Abilities abilities)
	{
		JsonObject abilitiesObj = new JsonObject();
		abilitiesObj.addProperty("firstAid", (Number) abilities.firstAid);
		return abilitiesObj;
	}

	private static JsonObject race(Character character)
	{
		JsonObject race = new JsonObject();
		race.addProperty("name", character.race.name);
		race.addProperty("age", (Number) character.race.age);
		race.addProperty("weight", (Number) character.race.weight);
		race.addProperty("heightCentimeters", (Number) character.race.heightCentimeters);
		race.add("traits", traits(character.race));
		race.add("languages", languages(character.race));
		return race;
	}

	private static JsonArray traits(Race race)
	{
		JsonArray traits = new JsonArray();
		Iterator var3 = race.traits.iterator();

		while (var3.hasNext())
		{
			Trait trait = (Trait) var3.next();
			traits.add(trait.name);
		}

		return traits;
	}

	private static JsonArray languages(Race race)
	{
		JsonArray languages = new JsonArray();
		Iterator var3 = race.languages.iterator();

		while (var3.hasNext())
		{
			String l = (String) var3.next();
			languages.add(l);
		}

		return languages;
	}

	private static JsonObject classs(Character character)
	{
		JsonObject classs = new JsonObject();
		classs.addProperty("name", character.character_class.getName());
		classs.addProperty("god", character.character_class.getGod().name);
		classs.addProperty("alignment", character.character_class.getAlignment().name);
		return classs;
	}

	private static JsonArray magicks(Character character)
	{
		JsonArray magicks = new JsonArray();
		return magicks;
	}

	private static JsonObject inventory(Character character)
	{
		JsonObject inventory = new JsonObject();
		inventory.addProperty("platinum", (Number) character.inventory.platinum);
		inventory.addProperty("gold", (Number) character.inventory.gold);
		inventory.addProperty("silver", (Number) character.inventory.silver);
		inventory.addProperty("copper", (Number) character.inventory.copper);
		JsonArray items = new JsonArray();
		Iterator var4 = character.inventory.items.iterator();

		while (var4.hasNext())
		{
			Item item = (Item) var4.next();
			items.add(item.name);
		}

		inventory.add("items", items);
		inventory.addProperty("main_hand", character.inventory.main_hand.name);
		inventory.addProperty("off_hand", character.inventory.off_hand.name);
		JsonArray armors = new JsonArray();
		Iterator var5 = character.inventory.armor.iterator();

		while (var5.hasNext())
		{
			Armor item = (Armor) var5.next();
			armors.add(item.name);
		}

		inventory.add("armor", armors);
		return inventory;
	}
}
