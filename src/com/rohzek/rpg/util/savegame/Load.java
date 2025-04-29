package com.rohzek.rpg.util.savegame;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import com.rohzek.rpg.RPGGame;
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

@SuppressWarnings({ "rawtypes", "unchecked" })
public class Load
{
	public static Character Read(String path)
	{
		Character character = new Character();
		path = RPGGame.directory + "\\" + path;

		try
		{
			String text = new String(Files.readAllBytes(Paths.get(path)), StandardCharsets.UTF_8);
			JSONObject json = new JSONObject(text);
			String name = json.getString("name");
			String gender = json.getString("gender");
			Health health = health(json.getJSONObject("health"));
			Mana mana = mana(json.getJSONObject("mana"));
			int ac = json.getInt("ac");
			int level = json.getInt("level");
			int experience = json.getInt("experience");
			Stats stats = stats(json.getJSONObject("stats"));
			Race race = race(json.getJSONObject("race"));
			IClass character_class = classs(json.getJSONObject("class"));
			List<Magic> magicks = magicks(json.getJSONArray("magicks"));
			Inventory inventory = inventory(json.getJSONObject("inventory"));
			int battles = json.getInt("battles");
			character = new Character(name, gender, health, mana, ac, level, experience, stats, race, character_class,
					magicks, inventory, battles);
		} catch (JSONException | IOException var17)
		{
			var17.printStackTrace();
		}

		return character;
	}

	private static Health health(JSONObject json) throws JSONException
	{
		int current = json.getInt("current");
		int max = json.getInt("max");
		return new Health(current, max);
	}

	private static Mana mana(JSONObject json) throws JSONException
	{
		int current = json.getInt("current");
		int max = json.getInt("max");
		return new Mana(current, max);
	}

	private static Stats stats(JSONObject json) throws JSONException
	{
		return new Stats(core(json.getJSONObject("core")), abilities(json.getJSONObject("abilities")));
	}

	private static Core core(JSONObject json) throws JSONException
	{
		Core core = new Core(json.getInt("strength"), json.getInt("dexterity"), json.getInt("constitution"),
				json.getInt("intelligence"), json.getInt("wisdom"), json.getInt("charisma"));
		core.initiative = json.getInt("initiative");
		return core;
	}

	private static Abilities abilities(JSONObject json) throws JSONException
	{
		return new Abilities(json.getInt("firstAid"));
	}

	private static Race race(JSONObject json) throws JSONException
	{
		Race race = null;
		String name = json.getString("name");
		Iterator var4 = Races.RACES.iterator();

		while (var4.hasNext())
		{
			Race rce = (Race) var4.next();
			if (rce.name.toLowerCase().equals(name.toLowerCase()))
			{
				race = rce.copy();
			}
		}

		race.age = json.getInt("age");
		race.weight = (float) json.getDouble("weight");
		race.heightCentimeters = (float) json.getDouble("heightCentimeters");
		race.centimetersToFeetInches(race.heightCentimeters);
		JSONArray traitz = json.getJSONArray("traits");
		List<Trait> traits = new ArrayList();

		for (int i = 0; i < traitz.length(); ++i)
		{
			Iterator var7 = Traits.TRAITS.iterator();

			while (var7.hasNext())
			{
				Trait trait = (Trait) var7.next();
				if (trait.name.toLowerCase().equals(traitz.getString(i).toLowerCase()))
				{
					traits.add(trait);
				}
			}
		}

		JSONArray lang = json.getJSONArray("languages");
		ArrayList<String> languages = new ArrayList();

		for (int i = 0; i < lang.length(); ++i)
		{
			languages.add(lang.getString(i));
		}

		race.traits = traits;
		race.languages = languages;
		return race;
	}

	private static IClass classs(JSONObject json) throws JSONException
	{
		IClass character_class = null;
		String name = json.getString("name");
		Iterator var4 = Classes.CLASSES.iterator();

		while (var4.hasNext())
		{
			IClass c = (IClass) var4.next();
			if (c.getName().toLowerCase().equals(name.toLowerCase()))
			{
				character_class = c.copy();
			}
		}

		God god = null;
		String godn = json.getString("god");
		Iterator var6 = Gods.GODS.iterator();

		while (var6.hasNext())
		{
			God g = (God) var6.next();
			if (g.name.toLowerCase().equals(godn.toLowerCase()))
			{
				god = g.copy();
			}
		}

		Alignment alignment = null;
		String align = json.getString("alignment");
		Iterator var8 = Alignments.ALIGNMENTS.iterator();

		while (var8.hasNext())
		{
			Alignment a = (Alignment) var8.next();
			if (a.name.toLowerCase().equals(align.toLowerCase()))
			{
				alignment = a.copy();
			}
		}

		character_class.setGod(god);
		character_class.setAlignment(alignment);
		return character_class;
	}

	private static List<Magic> magicks(JSONArray json)
	{
		List<Magic> magicks = new ArrayList();
		return magicks;
	}

	private static Inventory inventory(JSONObject json) throws JSONException
	{
		int platinum = json.getInt("platinum");
		int gold = json.getInt("gold");
		int silver = json.getInt("silver");
		int copper = json.getInt("copper");
		JSONArray itms = json.getJSONArray("items");
		List<Item> items = new ArrayList();

		for (int i = 0; i < itms.length(); ++i)
		{
			Iterator var9 = Items.ITEMS.iterator();

			while (var9.hasNext())
			{
				Item item = (Item) var9.next();
				if (item.name.toLowerCase().equals(itms.getString(i).toLowerCase()))
				{
					items.add(item);
				}
			}
		}

		String main_hand_name = json.getString("main_hand");
		Item main_hand = Items.NOTHING;
		Iterator var10 = Items.ITEMS.iterator();

		while (var10.hasNext())
		{
			Item item = (Item) var10.next();
			if (item.name.toLowerCase().equals(main_hand_name.toLowerCase()))
			{
				main_hand = item;
			}
		}

		String off_hand_name = json.getString("off_hand");
		Item off_hand = Items.NOTHING;
		Iterator var12 = Items.ITEMS.iterator();

		while (var12.hasNext())
		{
			Item item = (Item) var12.next();
			if (item.name.toLowerCase().equals(off_hand_name.toLowerCase()))
			{
				off_hand = item;
			}
		}

		JSONArray armr = json.getJSONArray("armor");
		List<Armor> armors = new ArrayList();

		for (int i = 0; i < armr.length(); ++i)
		{
			Iterator var15 = Items.ARMORS.iterator();

			while (var15.hasNext())
			{
				Armor armor = (Armor) var15.next();
				if (armr.getString(i).toLowerCase().equals(armor.name.toLowerCase()))
				{
					armors.add(armor);
				}
			}
		}

		return new Inventory(platinum, gold, silver, copper, items, (Item) main_hand, (Item) off_hand, armors);
	}
}
