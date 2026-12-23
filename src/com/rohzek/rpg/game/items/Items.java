package com.rohzek.rpg.game.items;

import java.util.Arrays;
import java.util.List;

public class Items
{
	public static final Armor LEATHER_HELMET;
	public static final Armor LEATHER_PAULDRONS;
	public static final Armor LEATHER_BREASTPLATE;
	public static final Armor LEATHER_COUTER;
	public static final Armor LEATHER_BRACERS;
	public static final Armor LEATHER_GLOVES;
	public static final Armor LEATHER_GREAVES;
	public static final Armor LEATHER_BOOTS;
	public static final List<Armor> LEATHER_SET;
	public static final List<Armor> ARMORS;
	public static final Weapon NOTHING;
	public static final Weapon DAGGER;
	public static final Weapon SHORTSWORD;
	public static final Weapon LONGSWORD;
	public static final Weapon LONGSWORD_1;
	public static final Weapon LONGSWORD_2;
	public static final Weapon LONGSWORD_3;
	public static final Shield IRON_BUCKLER;
	public static final Shield LEATHER_BUCKLER;
	public static final Shield WOODEN_BUCKLER;
	public static final Shield IRON_HEATER;
	public static final Shield LEATHER_HEATER;
	public static final Shield WOODEN_HEATER;
	public static final Shield IRON_KITE;
	public static final Shield LEATHER_KITE;
	public static final Shield WOODEN_KITE;
	public static final Shield IRON_GREATSHIELD;
	public static final Shield LEATHER_GREATSHIELD;
	public static final Shield WOODEN_GREATSHIELD;
	public static final List<Shield> BUCKLER_SET;
	public static final List<Shield> HEATER_SET;
	public static final List<Shield> KITE_SET;
	public static final List<Shield> GREATSHIELD_SET;
	public static final ItemPotion LESSER_POTION_OF_HEALING;
	public static final ItemPotion SMALL_POTION_OF_HEALING;
	public static final ItemPotion POTION_OF_HEALING;
	public static final ItemPotion LARGE_POTION_OF_HEALING;
	public static final ItemPotion GREATER_POTION_OF_HEALING;
	public static final ItemPotion LESSER_POTION_OF_MANA;
	public static final ItemPotion SMALL_POTION_OF_MANA;
	public static final ItemPotion POTION_OF_MANA;
	public static final ItemPotion LARGE_POTION_OF_MANA;
	public static final ItemPotion GREATER_POTION_OF_MANA;
	public static final List<Item> ITEMS;

	static
	{
		LEATHER_HELMET = new Armor("Leather Helmet", 3.0D, 2.0F, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.HEAD);
		LEATHER_PAULDRONS = new Armor("Leather Pauldrons", 3.0D, 2.0F, 2, Armor.ArmorMaterial.LEATHER,
				Armor.ArmorSlot.SHOULDERS);
		LEATHER_BREASTPLATE = new Armor("Leather Breastplate", 8.0D, 10.0F, 2, Armor.ArmorMaterial.LEATHER,
				Armor.ArmorSlot.CHEST);
		LEATHER_COUTER = new Armor("Leather Couter", 3.0D, 2.0F, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.ARMS);
		LEATHER_BRACERS = new Armor("Leather Bracers", 3.0D, 1.0F, 2, Armor.ArmorMaterial.LEATHER,
				Armor.ArmorSlot.WRISTS);
		LEATHER_GLOVES = new Armor("Leather Gloves", 3.0D, 1.0F, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.HANDS);
		LEATHER_GREAVES = new Armor("Leather Greaves", 6.0D, 5.0F, 2, Armor.ArmorMaterial.LEATHER,
				Armor.ArmorSlot.LEGS);
		LEATHER_BOOTS = new Armor("Leather Boots", 3.0D, 2.0F, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.FEET);
		LEATHER_SET = Arrays.asList(LEATHER_HELMET, LEATHER_PAULDRONS, LEATHER_BREASTPLATE, LEATHER_COUTER,
				LEATHER_BRACERS, LEATHER_GLOVES, LEATHER_GREAVES, LEATHER_BOOTS);
		ARMORS = Arrays.asList(LEATHER_HELMET, LEATHER_PAULDRONS, LEATHER_BREASTPLATE, LEATHER_COUTER, LEATHER_BRACERS,
				LEATHER_GLOVES, LEATHER_GREAVES, LEATHER_BOOTS);
		NOTHING = new Weapon("", 0.0D, 0.0F, "", Weapon.DamageType.NONE, Weapon.Enchantment.NONE, 1, true);
		// The starting weapon: every new character begins with just this
		// and a randomized purse (see Character.grantStartingLoadout).
		DAGGER = new Weapon("Dagger", 2.0D, 1.0F, "d4", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
				true);
		SHORTSWORD = new Weapon("Shortsword", 10.0D, 2.0F, "d6", Weapon.DamageType.PIERCING,
				Weapon.Enchantment.NONE, 1, true);
		LONGSWORD = new Weapon("Longsword", 15.0D, 3.0F, "d8", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 1,
				true);
		LONGSWORD_1 = new Weapon("Longsword+1", 20.0D, 3.0F, "d8+1", Weapon.DamageType.SLASHING,
				Weapon.Enchantment.NONE, 1, true);
		LONGSWORD_2 = new Weapon("Longsword+2", 25.0D, 3.0F, "d8+2", Weapon.DamageType.SLASHING,
				Weapon.Enchantment.NONE, 1, true);
		LONGSWORD_3 = new Weapon("Longsword+3", 30.0D, 3.0F, "d8+3", Weapon.DamageType.SLASHING,
				Weapon.Enchantment.NONE, 1, true);
		IRON_BUCKLER = new Shield("Iron Buckler", 10.0D, 8.0F, Shield.ShieldMaterial.IRON, 3);
		LEATHER_BUCKLER = new Shield("Leather Buckler", 5.0D, 6.0F, Shield.ShieldMaterial.LEATHER, 2);
		WOODEN_BUCKLER = new Shield("Wooden Buckler", 2.0D, 4.0F, Shield.ShieldMaterial.WOODEN, 1);
		IRON_HEATER = new Shield("Iron Heater Shield", 15.0D, 15.0F, Shield.ShieldMaterial.IRON, 4);
		LEATHER_HEATER = new Shield("Leather Heater Shield", 10.0D, 9.0F, Shield.ShieldMaterial.LEATHER, 3);
		WOODEN_HEATER = new Shield("Wooden Heater Shield", 8.0D, 10.0F, Shield.ShieldMaterial.WOODEN, 2);
		IRON_KITE = new Shield("Iron Kite Shield", 20.0D, 20.0F, Shield.ShieldMaterial.IRON, 5);
		LEATHER_KITE = new Shield("Leather Kite Shield", 15.0D, 14.0F, Shield.ShieldMaterial.LEATHER, 4);
		WOODEN_KITE = new Shield("Wooden Kite Shield", 10.0D, 15.0F, Shield.ShieldMaterial.WOODEN, 3);
		IRON_GREATSHIELD = new Shield("Iron Greatshield", 50.0D, 25.0F, Shield.ShieldMaterial.IRON, 8);
		LEATHER_GREATSHIELD = new Shield("Leather Greatshield", 45.0D, 15.0F, Shield.ShieldMaterial.LEATHER, 7);
		WOODEN_GREATSHIELD = new Shield("Wooden Greatshield", 40.0D, 20.0F, Shield.ShieldMaterial.WOODEN, 6);
		BUCKLER_SET = Arrays.asList(IRON_BUCKLER, LEATHER_BUCKLER, WOODEN_BUCKLER);
		HEATER_SET = Arrays.asList(IRON_HEATER, LEATHER_HEATER, WOODEN_HEATER);
		KITE_SET = Arrays.asList(IRON_KITE, LEATHER_KITE, WOODEN_KITE);
		GREATSHIELD_SET = Arrays.asList(IRON_GREATSHIELD, LEATHER_GREATSHIELD, WOODEN_GREATSHIELD);
		LESSER_POTION_OF_HEALING = new ItemPotion("Lesser Potion of Healing", 3.0D, 1.0F,
				ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.LESSER);
		SMALL_POTION_OF_HEALING = new ItemPotion("Small Potion of Healing", 6.0D, 1.0F,
				ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.SMALL);
		POTION_OF_HEALING = new ItemPotion("Potion of Healing", 12.0D, 1.0F, ItemPotion.PotionType.HEALTH_POTION,
				ItemPotion.PotionLevel.MEDIUM);
		LARGE_POTION_OF_HEALING = new ItemPotion("Large Potion of Healing", 25.0D, 1.0F,
				ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.LARGE);
		GREATER_POTION_OF_HEALING = new ItemPotion("Greater Potion of Healing", 50.0D, 1.0F,
				ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.GREATER);
		LESSER_POTION_OF_MANA = new ItemPotion("Lesser Potion of Mana", 3.0D, 1.0F, ItemPotion.PotionType.MANA_POTION,
				ItemPotion.PotionLevel.LESSER);
		SMALL_POTION_OF_MANA = new ItemPotion("Small Potion of Mana", 6.0D, 1.0F, ItemPotion.PotionType.MANA_POTION,
				ItemPotion.PotionLevel.SMALL);
		POTION_OF_MANA = new ItemPotion("Potion of Mana", 12.0D, 1.0F, ItemPotion.PotionType.MANA_POTION,
				ItemPotion.PotionLevel.MEDIUM);
		LARGE_POTION_OF_MANA = new ItemPotion("Large Potion of Mana", 25.0D, 1.0F, ItemPotion.PotionType.MANA_POTION,
				ItemPotion.PotionLevel.LARGE);
		GREATER_POTION_OF_MANA = new ItemPotion("Greater Potion of Mana", 50.0D, 1.0F, ItemPotion.PotionType.MANA_POTION,
				ItemPotion.PotionLevel.GREATER);
		ITEMS = Arrays.asList(DAGGER, SHORTSWORD, LEATHER_HELMET, LEATHER_PAULDRONS, LEATHER_BREASTPLATE, LEATHER_COUTER, LEATHER_BRACERS, LEATHER_GLOVES,
				LEATHER_GREAVES, LEATHER_BOOTS, LONGSWORD, LONGSWORD_1, LONGSWORD_2, LONGSWORD_3, IRON_BUCKLER,
				LEATHER_BUCKLER, WOODEN_BUCKLER, IRON_HEATER, LEATHER_HEATER, WOODEN_HEATER, IRON_KITE, LEATHER_KITE,
				WOODEN_KITE, IRON_GREATSHIELD, LEATHER_GREATSHIELD, WOODEN_GREATSHIELD, LESSER_POTION_OF_HEALING,
				SMALL_POTION_OF_HEALING, POTION_OF_HEALING, LARGE_POTION_OF_HEALING, GREATER_POTION_OF_HEALING,
				LESSER_POTION_OF_MANA, SMALL_POTION_OF_MANA, POTION_OF_MANA, LARGE_POTION_OF_MANA,
				GREATER_POTION_OF_MANA,
				new Armor("Studded Leather Helmet", 6.0D, 3.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.HEAD),
				new Armor("Studded Leather Pauldrons", 6.0D, 3.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.SHOULDERS),
				new Armor("Studded Leather Breastplate", 16.0D, 16.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.CHEST),
				new Armor("Studded Leather Couter", 6.0D, 3.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.ARMS),
				new Armor("Studded Leather Bracers", 6.0D, 2.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.WRISTS),
				new Armor("Studded Leather Gloves", 6.0D, 2.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.HANDS),
				new Armor("Studded Leather Greaves", 12.0D, 8.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.LEGS),
				new Armor("Studded Leather Boots", 6.0D, 3.0F, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
						Armor.ArmorSlot.FEET),
				new Armor("Iron Helmet", 12.0D, 5.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.HEAD),
				new Armor("Iron Pauldrons", 12.0D, 5.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.SHOULDERS),
				new Armor("Iron Breastplate", 32.0D, 20.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.CHEST),
				new Armor("Iron Couter", 12.0D, 5.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.ARMS),
				new Armor("Iron Bracers", 12.0D, 3.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.WRISTS),
				new Armor("Iron Gauntlets", 12.0D, 3.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.HANDS),
				new Armor("Iron Greaves", 24.0D, 10.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.LEGS),
				new Armor("Iron Sabaton", 12.0D, 5.0F, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.FEET),
				new Weapon("Shortsword+1", 12.0D, 2.0F, "d6+1", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
						true),
				new Weapon("Shortsword+2", 14.0D, 2.0F, "d6+2", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
						true),
				new Weapon("Shortsword+3", 18.0D, 2.0F, "d6+3", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
						true),
				new Weapon("Greatsword", 50.0D, 6.0F, "2d6", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 2,
						false),
				new Weapon("Greatsword+1", 75.0D, 6.0F, "2d6+1", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 2,
						false),
				new Weapon("Greatsword+2", 100.0D, 6.0F, "2d6+2", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE,
						2, false),
				new Weapon("Greatsword+3", 150.0D, 6.0F, "2d6+3", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE,
						2, false),
				new Weapon("Quarterstaff", 2.0D, 6.0F, "1d6", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 2,
						false),
				new Weapon("Quarterstaff+1", 5.0D, 6.0F, "1d6+1", Weapon.DamageType.BLUDGEONING,
						Weapon.Enchantment.NONE, 2, false),
				new Weapon("Quarterstaff+2", 10.0D, 6.0F, "1d6+2", Weapon.DamageType.BLUDGEONING,
						Weapon.Enchantment.NONE, 2, false),
				new Weapon("Quarterstaff+3", 15.0D, 6.0F, "1d6+3", Weapon.DamageType.BLUDGEONING,
						Weapon.Enchantment.NONE, 2, false),
				new Weapon("Mace", 5.0D, 4.0F, "1d6", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1, false),
				new Weapon("Mace+1", 7.0D, 4.0F, "1d6+1", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
						false),
				new Weapon("Mace+2", 10.0D, 4.0F, "1d6+2", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
						false),
				new Weapon("Mace+3", 15.0D, 4.0F, "1d6+3", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
						false),
				new Weapon("Light Hammer", 2.0D, 2.0F, "1d4", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
						false),
				new Weapon("Light Hammer+1", 4.0D, 2.0F, "1d4+1", Weapon.DamageType.BLUDGEONING,
						Weapon.Enchantment.NONE, 1, false),
				new Weapon("Light Hammer+2", 6.0D, 2.0F, "1d4+2", Weapon.DamageType.BLUDGEONING,
						Weapon.Enchantment.NONE, 1, false),
				new Weapon("Light Hammer+3", 8.0D, 2.0F, "1d4+3", Weapon.DamageType.BLUDGEONING,
						Weapon.Enchantment.NONE, 1, false),
				new Weapon("Warhammer", 2.0D, 2.0F, "1d8", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 2,
						false),
				new Weapon("Warhammer+1", 4.0D, 2.0F, "1d8+1", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE,
						2, false),
				new Weapon("Warhammer+2", 6.0D, 2.0F, "1d8+2", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE,
						2, false),
				new Weapon("Warhammer+3", 8.0D, 2.0F, "1d8+3", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE,
						2, false),
				// Enemy weapons: an enemy carries exactly one weapon, and
				// these exist so its loot can be that weapon.
				new Weapon("Sling", 1.0D, 1.0F, "1d4", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1, false),
				new Weapon("Scimitar", 25.0D, 3.0F, "1d6", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 1, false),
				new Weapon("Short Bow", 25.0D, 2.0F, "1d6", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 2, false),
				new Weapon("Longbow", 50.0D, 2.0F, "1d8", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 2, false),
				new Weapon("Spear", 1.0D, 3.0F, "1d6", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1, false),
				// Innkeeper Erika's, worn openly: she is a paladin, and
				// the symbol is part of the reward for anyone foolish
				// enough to take it off her.
				new Item("Holy Symbol", 25.0D, 1.0F),
				new Item("Spellbook", 50.0D, 3.0F),
				new Item("Arcane Focus", 10.0D, 1.0F),
				new Item("Lute", 35.0D, 2.0F),
				// Lamp the wandering drunk's whole estate, roughly.
				new Item("Cracked Lute", 6.0D, 2.0F),
				new Item("Bottle of Cheap Wine", 1.0D, 1.0F),
				// Skye the Recovery Broker's ledger of the fallen.
				new Item("Ledger of the Fallen", 10.0D, 2.0F),
				// Quest items (bounty board): guaranteed dungeon spawns
				// while their quest is active; Rose refuses to buy them
				// and Skye never stocks them (see game/quest/Quests).
				new Item("Gleaming Ore", 8.0D, 2.0F),
				new Item("Stolen Coin Pouch", 5.0D, 1.0F),
				new Item("Sealed Scroll", 10.0D, 1.0F),
				new Item("Dusty Tome", 15.0D, 3.0F),
				new Item("Lute String", 2.0D, 0.1F),
				new Item("Torn Ledger Page", 1.0D, 0.1F));

	}

	public static Item Get(String name)
	{
		for (Item item : ITEMS)
		{
			if (item.name.toLowerCase().contains(name))
			{
				return item;
			}
		}

		return null;
	}

	/** Exact-name lookup (case-insensitive), for save files and loot tables. */
	public static Item byName(String name)
	{
		if (name == null || name.isEmpty())
		{
			return NOTHING;
		}
		for (Item item : ITEMS)
		{
			if (item.name.equalsIgnoreCase(name))
			{
				return item;
			}
		}
		return null;
	}

	/** Result of a player-typed lookup: one item, several, or none. */
	public static class Match
	{
		/** The unique match, or null when ambiguous/none. */
		public final Item item;
		/** Distinct candidate items when the typed name is ambiguous. */
		public final java.util.List<Item> ambiguous;

		Match(Item item, java.util.List<Item> ambiguous)
		{
			this.item = item;
			this.ambiguous = ambiguous;
		}

		public boolean found()
		{
			return this.item != null;
		}
	}

	private static final java.util.Map<String, String> SYNONYMS = java.util.Map.ofEntries(
			java.util.Map.entry("plate", "breastplate"),
			java.util.Map.entry("chestplate", "breastplate"), java.util.Map.entry("chest", "breastplate"),
			java.util.Map.entry("helm", "helmet"), java.util.Map.entry("cap", "helmet"),
			java.util.Map.entry("gauntlets", "gloves"), java.util.Map.entry("gauntlet", "gloves"),
			java.util.Map.entry("heal", "healing"), java.util.Map.entry("health", "healing"),
			java.util.Map.entry("mp", "mana"));

	/** Normalize a typed or catalog name into comparable tokens. */
	static java.util.List<String> nameTokens(String name)
	{
		String cleaned = name.toLowerCase(java.util.Locale.ROOT)
				.replaceAll("\\s*\\+\\s*", "+")
				.replaceAll("[^a-z0-9+ ]", " ")
				.trim().replaceAll("\\s+", " ");
		java.util.List<String> tokens = new java.util.ArrayList<>();
		for (String token : cleaned.split(" "))
		{
			if (token.isEmpty() || token.equals("the") || token.equals("of") || token.equals("a"))
			{
				continue;
			}
			// "breast plate" typed as two words means breastplate.
			if (token.equals("breast"))
			{
				tokens.add("breastplate");
				continue;
			}
			if (token.equals("plate") && tokens.contains("breastplate"))
			{
				continue;
			}
			tokens.add(SYNONYMS.getOrDefault(token, token));
		}
		return tokens;
	}

	private static boolean tokensMatch(java.util.List<String> wanted, java.util.List<String> name)
	{
		if (wanted.isEmpty())
		{
			return false;
		}
		// Every typed word must match a name word (equal or prefix),
		// in any order: "breastplate leather" finds Leather Breastplate.
		for (String word : wanted)
		{
			boolean matched = false;
			for (String nameWord : name)
			{
				if (nameWord.equals(word) || nameWord.startsWith(word) || nameWord.endsWith(word)
						|| word.startsWith(nameWord))
				{
					matched = true;
					break;
				}
			}
			if (!matched)
			{
				return false;
			}
		}
		return true;
	}

	/**
	 * Player-typed lookup within a candidate list. Case-insensitive,
	 * word-order independent, partial words and common synonyms work
	 * ("leather breastplate", "breast plate", "heal potion"). Exact
	 * name wins; several distinct matches come back as ambiguous so
	 * the caller can ask which one instead of guessing.
	 */
	public static Match matchIn(java.util.List<? extends Item> candidates, String name)
	{
		if (name == null || name.isBlank())
		{
			return new Match(null, java.util.List.of());
		}
		String wanted = name.trim();
		for (Item item : candidates)
		{
			if (item.name.equalsIgnoreCase(wanted))
			{
				return new Match(item, java.util.List.of());
			}
		}
		java.util.List<String> wantedTokens = nameTokens(wanted);
		java.util.Map<String, Item> distinct = new java.util.LinkedHashMap<>();
		for (Item item : candidates)
		{
			if (tokensMatch(wantedTokens, nameTokens(item.name)))
			{
				distinct.putIfAbsent(item.name.toLowerCase(java.util.Locale.ROOT), item);
			}
		}
		if (distinct.size() == 1)
		{
			return new Match(distinct.values().iterator().next(), java.util.List.of());
		}
		return new Match(null, new java.util.ArrayList<>(distinct.values()));
	}

	/** Unique match or null (ambiguous counts as null). Prefer matchIn. */
	public static Item findIn(java.util.List<? extends Item> candidates, String name)
	{
		return matchIn(candidates, name).item;
	}
}
