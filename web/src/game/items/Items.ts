import { Armor } from "./Armor.js";
import { Item } from "./Item.js";
import { ItemPotion } from "./ItemPotion.js";
import { Shield } from "./Shield.js";
import { Weapon } from "./Weapon.js";

export class Items
{
	static readonly LEATHER_HELMET: Armor = new Armor("Leather Helmet", 3.0, 2.0, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.HEAD);
	static readonly LEATHER_PAULDRONS: Armor = new Armor("Leather Pauldrons", 3.0, 2.0, 2, Armor.ArmorMaterial.LEATHER,
					Armor.ArmorSlot.SHOULDERS);
	static readonly LEATHER_BREASTPLATE: Armor = new Armor("Leather Breastplate", 8.0, 10.0, 2, Armor.ArmorMaterial.LEATHER,
					Armor.ArmorSlot.CHEST);
	static readonly LEATHER_COUTER: Armor = new Armor("Leather Couter", 3.0, 2.0, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.ARMS);
	static readonly LEATHER_BRACERS: Armor = new Armor("Leather Bracers", 3.0, 1.0, 2, Armor.ArmorMaterial.LEATHER,
					Armor.ArmorSlot.WRISTS);
	static readonly LEATHER_GLOVES: Armor = new Armor("Leather Gloves", 3.0, 1.0, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.HANDS);
	static readonly LEATHER_GREAVES: Armor = new Armor("Leather Greaves", 6.0, 5.0, 2, Armor.ArmorMaterial.LEATHER,
					Armor.ArmorSlot.LEGS);
	static readonly LEATHER_BOOTS: Armor = new Armor("Leather Boots", 3.0, 2.0, 2, Armor.ArmorMaterial.LEATHER, Armor.ArmorSlot.FEET);
	static readonly LEATHER_SET: Armor[] = [Items.LEATHER_HELMET, Items.LEATHER_PAULDRONS, Items.LEATHER_BREASTPLATE, Items.LEATHER_COUTER,
					Items.LEATHER_BRACERS, Items.LEATHER_GLOVES, Items.LEATHER_GREAVES, Items.LEATHER_BOOTS];
	static readonly ARMORS: Armor[] = [Items.LEATHER_HELMET, Items.LEATHER_PAULDRONS, Items.LEATHER_BREASTPLATE, Items.LEATHER_COUTER, Items.LEATHER_BRACERS,
					Items.LEATHER_GLOVES, Items.LEATHER_GREAVES, Items.LEATHER_BOOTS];
	static readonly NOTHING: Weapon = new Weapon("", 0.0, 0.0, "", Weapon.DamageType.NONE, Weapon.Enchantment.NONE, 1, true);
		// The starting weapon: every new character begins with just this
		// and a randomized purse (see Character.grantStartingLoadout).
	static readonly DAGGER: Weapon = new Weapon("Dagger", 2.0, 1.0, "d4", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
					true);
	static readonly SHORTSWORD: Weapon = new Weapon("Shortsword", 10.0, 2.0, "d6", Weapon.DamageType.PIERCING,
					Weapon.Enchantment.NONE, 1, true);
	static readonly LONGSWORD: Weapon = new Weapon("Longsword", 15.0, 3.0, "d8", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 1,
					true);
	static readonly LONGSWORD_1: Weapon = new Weapon("Longsword+1", 20.0, 3.0, "d8+1", Weapon.DamageType.SLASHING,
					Weapon.Enchantment.NONE, 1, true);
	static readonly LONGSWORD_2: Weapon = new Weapon("Longsword+2", 25.0, 3.0, "d8+2", Weapon.DamageType.SLASHING,
					Weapon.Enchantment.NONE, 1, true);
	static readonly LONGSWORD_3: Weapon = new Weapon("Longsword+3", 30.0, 3.0, "d8+3", Weapon.DamageType.SLASHING,
					Weapon.Enchantment.NONE, 1, true);
	// Shields (0.6.0 tiers): armorClass is the EFFECTIVE AC
	// bonus, shown as-is on the sheet -- material always matters
	// (wooden < leather < iron by +1) and each size step is +1,
	// with the greatshield compressed (4/5/6, not 6/7/8) so bulk
	// diminishes. Prices rise with effective AC; lighter shields
	// carry a premium at the same bonus. +N variants below add
	// their tier to both value (doubling) and effective AC.
	static readonly IRON_BUCKLER: Shield = new Shield("Iron Buckler", 12.0, 8.0, Shield.ShieldMaterial.IRON, 3);
	static readonly LEATHER_BUCKLER: Shield = new Shield("Leather Buckler", 6.0, 6.0, Shield.ShieldMaterial.LEATHER, 2);
	static readonly WOODEN_BUCKLER: Shield = new Shield("Wooden Buckler", 2.0, 4.0, Shield.ShieldMaterial.WOODEN, 1);
	static readonly IRON_HEATER: Shield = new Shield("Iron Heater Shield", 18.0, 15.0, Shield.ShieldMaterial.IRON, 4);
	static readonly LEATHER_HEATER: Shield = new Shield("Leather Heater Shield", 10.0, 9.0, Shield.ShieldMaterial.LEATHER, 3);
	static readonly WOODEN_HEATER: Shield = new Shield("Wooden Heater Shield", 5.0, 10.0, Shield.ShieldMaterial.WOODEN, 2);
	static readonly IRON_KITE: Shield = new Shield("Iron Kite Shield", 28.0, 20.0, Shield.ShieldMaterial.IRON, 5);
	static readonly LEATHER_KITE: Shield = new Shield("Leather Kite Shield", 16.0, 14.0, Shield.ShieldMaterial.LEATHER, 4);
	static readonly WOODEN_KITE: Shield = new Shield("Wooden Kite Shield", 9.0, 15.0, Shield.ShieldMaterial.WOODEN, 3);
	static readonly IRON_GREATSHIELD: Shield = new Shield("Iron Greatshield", 60.0, 25.0, Shield.ShieldMaterial.IRON, 6);
	static readonly LEATHER_GREATSHIELD: Shield = new Shield("Leather Greatshield", 35.0, 15.0, Shield.ShieldMaterial.LEATHER, 5);
	static readonly WOODEN_GREATSHIELD: Shield = new Shield("Wooden Greatshield", 20.0, 20.0, Shield.ShieldMaterial.WOODEN, 4);
	static readonly BUCKLER_SET: Shield[] = [Items.IRON_BUCKLER, Items.LEATHER_BUCKLER, Items.WOODEN_BUCKLER];
	static readonly HEATER_SET: Shield[] = [Items.IRON_HEATER, Items.LEATHER_HEATER, Items.WOODEN_HEATER];
	static readonly KITE_SET: Shield[] = [Items.IRON_KITE, Items.LEATHER_KITE, Items.WOODEN_KITE];
	static readonly GREATSHIELD_SET: Shield[] = [Items.IRON_GREATSHIELD, Items.LEATHER_GREATSHIELD, Items.WOODEN_GREATSHIELD];
	static readonly LESSER_POTION_OF_HEALING: ItemPotion = new ItemPotion("Lesser Potion of Healing", 3.0, 1.0,
					ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.LESSER);
	static readonly SMALL_POTION_OF_HEALING: ItemPotion = new ItemPotion("Small Potion of Healing", 6.0, 1.0,
					ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.SMALL);
	static readonly POTION_OF_HEALING: ItemPotion = new ItemPotion("Potion of Healing", 12.0, 1.0, ItemPotion.PotionType.HEALTH_POTION,
					ItemPotion.PotionLevel.MEDIUM);
	static readonly LARGE_POTION_OF_HEALING: ItemPotion = new ItemPotion("Large Potion of Healing", 25.0, 1.0,
					ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.LARGE);
	static readonly GREATER_POTION_OF_HEALING: ItemPotion = new ItemPotion("Greater Potion of Healing", 50.0, 1.0,
					ItemPotion.PotionType.HEALTH_POTION, ItemPotion.PotionLevel.GREATER);
	static readonly LESSER_POTION_OF_MANA: ItemPotion = new ItemPotion("Lesser Potion of Mana", 3.0, 1.0, ItemPotion.PotionType.MANA_POTION,
					ItemPotion.PotionLevel.LESSER);
	static readonly SMALL_POTION_OF_MANA: ItemPotion = new ItemPotion("Small Potion of Mana", 6.0, 1.0, ItemPotion.PotionType.MANA_POTION,
					ItemPotion.PotionLevel.SMALL);
	static readonly POTION_OF_MANA: ItemPotion = new ItemPotion("Potion of Mana", 12.0, 1.0, ItemPotion.PotionType.MANA_POTION,
					ItemPotion.PotionLevel.MEDIUM);
	static readonly LARGE_POTION_OF_MANA: ItemPotion = new ItemPotion("Large Potion of Mana", 25.0, 1.0, ItemPotion.PotionType.MANA_POTION,
					ItemPotion.PotionLevel.LARGE);
	static readonly GREATER_POTION_OF_MANA: ItemPotion = new ItemPotion("Greater Potion of Mana", 50.0, 1.0, ItemPotion.PotionType.MANA_POTION,
					ItemPotion.PotionLevel.GREATER);
				// Enemy weapons: an enemy carries exactly one weapon, and
				// these exist so its loot can be that weapon.
				// Innkeeper Erika's, worn openly: she is a paladin, and
				// the symbol is part of the reward for anyone foolish
				// enough to take it off her.
				// Lamp the wandering drunk's whole estate, roughly.
	static readonly ITEMS: Item[] = [Items.DAGGER, Items.SHORTSWORD, Items.LEATHER_HELMET, Items.LEATHER_PAULDRONS, Items.LEATHER_BREASTPLATE, Items.LEATHER_COUTER, Items.LEATHER_BRACERS, Items.LEATHER_GLOVES,
					Items.LEATHER_GREAVES, Items.LEATHER_BOOTS, Items.LONGSWORD, Items.LONGSWORD_1, Items.LONGSWORD_2, Items.LONGSWORD_3, Items.IRON_BUCKLER,
					Items.LEATHER_BUCKLER, Items.WOODEN_BUCKLER, Items.IRON_HEATER, Items.LEATHER_HEATER, Items.WOODEN_HEATER, Items.IRON_KITE, Items.LEATHER_KITE,
					Items.WOODEN_KITE, Items.IRON_GREATSHIELD, Items.LEATHER_GREATSHIELD, Items.WOODEN_GREATSHIELD, Items.LESSER_POTION_OF_HEALING,
					Items.SMALL_POTION_OF_HEALING, Items.POTION_OF_HEALING, Items.LARGE_POTION_OF_HEALING, Items.GREATER_POTION_OF_HEALING,
					Items.LESSER_POTION_OF_MANA, Items.SMALL_POTION_OF_MANA, Items.POTION_OF_MANA, Items.LARGE_POTION_OF_MANA,
					Items.GREATER_POTION_OF_MANA,
					new Armor("Studded Leather Helmet", 6.0, 3.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.HEAD),
					new Armor("Studded Leather Pauldrons", 6.0, 3.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.SHOULDERS),
					new Armor("Studded Leather Breastplate", 16.0, 16.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.CHEST),
					new Armor("Studded Leather Couter", 6.0, 3.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.ARMS),
					new Armor("Studded Leather Bracers", 6.0, 2.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.WRISTS),
					new Armor("Studded Leather Gloves", 6.0, 2.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.HANDS),
					new Armor("Studded Leather Greaves", 12.0, 8.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.LEGS),
					new Armor("Studded Leather Boots", 6.0, 3.0, 3, Armor.ArmorMaterial.LEATHER_STUDDED,
							Armor.ArmorSlot.FEET),
					new Armor("Iron Helmet", 12.0, 5.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.HEAD),
					new Armor("Iron Pauldrons", 12.0, 5.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.SHOULDERS),
					new Armor("Iron Breastplate", 32.0, 20.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.CHEST),
					new Armor("Iron Couter", 12.0, 5.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.ARMS),
					new Armor("Iron Bracers", 12.0, 3.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.WRISTS),
					new Armor("Iron Gauntlets", 12.0, 3.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.HANDS),
					new Armor("Iron Greaves", 24.0, 10.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.LEGS),
					new Armor("Iron Sabaton", 12.0, 5.0, 5, Armor.ArmorMaterial.IRON, Armor.ArmorSlot.FEET),
					new Weapon("Shortsword+1", 12.0, 2.0, "d6+1", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
							true),
					new Weapon("Shortsword+2", 14.0, 2.0, "d6+2", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
							true),
					new Weapon("Shortsword+3", 18.0, 2.0, "d6+3", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1,
							true),
					new Weapon("Greatsword", 50.0, 6.0, "2d6", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 2,
							false),
					new Weapon("Greatsword+1", 75.0, 6.0, "2d6+1", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 2,
							false),
					new Weapon("Greatsword+2", 100.0, 6.0, "2d6+2", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE,
							2, false),
					new Weapon("Greatsword+3", 150.0, 6.0, "2d6+3", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE,
							2, false),
					new Weapon("Quarterstaff", 2.0, 6.0, "1d6", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 2,
							false),
					new Weapon("Quarterstaff+1", 5.0, 6.0, "1d6+1", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 2, false),
					new Weapon("Quarterstaff+2", 10.0, 6.0, "1d6+2", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 2, false),
					new Weapon("Quarterstaff+3", 15.0, 6.0, "1d6+3", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 2, false),
					new Weapon("Mace", 5.0, 4.0, "1d6", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1, false),
					new Weapon("Mace+1", 7.0, 4.0, "1d6+1", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
							false),
					new Weapon("Mace+2", 10.0, 4.0, "1d6+2", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
							false),
					new Weapon("Mace+3", 15.0, 4.0, "1d6+3", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
							false),
					new Weapon("Light Hammer", 2.0, 2.0, "1d4", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1,
							false),
					new Weapon("Light Hammer+1", 4.0, 2.0, "1d4+1", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Light Hammer+2", 6.0, 2.0, "1d4+2", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Light Hammer+3", 8.0, 2.0, "1d4+3", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Warhammer", 2.0, 2.0, "1d8", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 2,
							false),
					new Weapon("Warhammer+1", 4.0, 2.0, "1d8+1", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE,
							2, false),
					new Weapon("Warhammer+2", 6.0, 2.0, "1d8+2", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE,
							2, false),
					new Weapon("Warhammer+3", 8.0, 2.0, "1d8+3", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE,
							2, false),
					// Enemy weapons: an enemy carries exactly one weapon, and
					// these exist so its loot can be that weapon.
					new Weapon("Sling", 1.0, 1.0, "1d4", Weapon.DamageType.BLUDGEONING, Weapon.Enchantment.NONE, 1, false),
					new Weapon("Scimitar", 25.0, 3.0, "1d6", Weapon.DamageType.SLASHING, Weapon.Enchantment.NONE, 1, false),
					new Weapon("Short Bow", 25.0, 2.0, "1d6", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 2, false),
					new Weapon("Longbow", 50.0, 2.0, "1d8", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 2, false),
					new Weapon("Spear", 1.0, 3.0, "1d6", Weapon.DamageType.PIERCING, Weapon.Enchantment.NONE, 1, false),
					// Innkeeper Erika's, worn openly: she is a paladin, and
					// the symbol is part of the reward for anyone foolish
					// enough to take it off her.
					new Item("Holy Symbol", 25.0, 1.0),
					new Item("Spellbook", 50.0, 3.0),
					new Item("Arcane Focus", 10.0, 1.0),
					new Item("Lute", 35.0, 2.0),
					// Lamp the wandering drunk's whole estate, roughly.
					new Item("Cracked Lute", 6.0, 2.0),
					new Item("Bottle of Cheap Wine", 1.0, 1.0),
					// Skye the Recovery Broker's ledger of the fallen.
					new Item("Ledger of the Fallen", 10.0, 2.0),
					// Quest items (bounty board): guaranteed dungeon spawns
					// while their quest is active; Rose refuses to buy them
					// and Skye never stocks them (see game/quest/Quests).
					new Item("Gleaming Ore", 8.0, 2.0),
					new Item("Stolen Coin Pouch", 5.0, 1.0),
					new Item("Sealed Scroll", 10.0, 1.0),
					new Item("Dusty Tome", 15.0, 3.0),
					new Item("Lute String", 2.0, 0.1),
					new Item("Torn Ledger Page", 1.0, 0.1),
					// Adventuring gear (SRD equipment, economy-scaled
					// prices; behavior table in items/Gear.ts, notes in
					// docs/ITEMS.md). Food heals less than potions and
					// costs far less; every row has a wired use.
					new Item("Rations", 0.5, 2.0),
					new Item("Hearty Stew", 0.3, 1.0),
					new Item("Meat Pie", 0.2, 0.5),
					new Item("Cheese Wedge", 0.1, 0.5),
					new Item("Dried Fruit", 0.1, 0.5),
					new Item("Fresh Fish", 0.2, 1.0),
					new Item("Tankard of Ale", 0.05, 1.0),
					new Item("Waterskin", 0.2, 5.0, 3),
					new Item("Bedroll", 1.0, 7.0),
					new Item("Tent", 2.0, 20.0),
					new Item("Torch", 0.05, 1.0),
					new Item("Candle", 0.02, 0.1),
					new Item("Hooded Lantern", 5.0, 2.0),
					new Item("Oil Flask", 0.1, 1.0),
					new Item("Tinderbox", 0.5, 1.0, 5),
					new Item("Hempen Rope", 1.0, 10.0),
					new Item("Grappling Hook", 2.0, 4.0),
					new Item("Thieves' Tools", 10.0, 1.0),
					new Item("Crowbar", 2.0, 5.0),
					new Item("Steel Mirror", 5.0, 0.5),
					new Item("Chalk", 0.01, 0.1, 10),
					new Item("Healer's Kit", 5.0, 3.0, 5),
					new Item("Herbalism Kit", 5.0, 3.0),
					new Item("Navigator's Tools", 10.0, 2.0),
					new Item("Fishing Tackle", 1.0, 4.0),
					// Whittled in the woods from a good stick (Woods.search);
					// worthless to sell, and it may snap. Never vendor/loot
					// stock (Gear.vendorGear/lootGear exclude it by name).
					new Item("Improvised Fishing Rod", 0.0, 1.0),
					new Item("Antitoxin", 15.0, 0.5),
					new Item("Holy Water", 8.0, 1.0),
					new Item("Acid Vial", 8.0, 1.0),
					new Item("Alchemist's Fire", 12.0, 1.0),
					new Item("Ball Bearings", 1.0, 2.0),
					new Item("Caltrops", 1.0, 2.0),
					new Item("Net", 1.0, 3.0),
					new Item("Hunting Trap", 5.0, 25.0),
					new Item("Basic Poison", 20.0, 0.5),
					new Weapon("Club", 0.1, 2.0, "1d4", Weapon.DamageType.BLUDGEONING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Javelin", 0.5, 2.0, "1d6", Weapon.DamageType.PIERCING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Handaxe", 5.0, 2.0, "1d6", Weapon.DamageType.SLASHING,
							Weapon.Enchantment.NONE, 1, true),
					new Weapon("Battleaxe", 10.0, 4.0, "1d8", Weapon.DamageType.SLASHING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Rapier", 25.0, 2.0, "1d8", Weapon.DamageType.PIERCING,
							Weapon.Enchantment.NONE, 1, false),
					new Weapon("Greataxe", 30.0, 7.0, "1d12", Weapon.DamageType.SLASHING,
							Weapon.Enchantment.NONE, 2, false),
					new Weapon("Light Crossbow", 25.0, 5.0, "1d8", Weapon.DamageType.PIERCING,
							Weapon.Enchantment.NONE, 2, false),
					// Woods + cooking (0.5.0 part B; behavior in items/Gear.ts,
					// recipes in game/cooking/Cooking.ts, foraging/hunting in
					// game/woods/). Catalog rows must live here or saves drop
					// them (Load rebuilds the pack by exact name). Values are
					// in gp like everything else: produce is copper-cheap,
					// pelts are the woods' real income, dishes stay under a
					// Lesser Potion of Healing (3 gp) so cooking supplements
					// potions instead of replacing them.
					// Ingredients (foraged in the woods; Erika's inn and Rose
					// stock some -- see Gear.INN_FOOD / Gear.vendorGear).
					new Item("Bell Pepper", 0.05, 0.3),
					new Item("Onion", 0.03, 0.3),
					new Item("Tomato", 0.04, 0.3),
					new Item("Wild Berries", 0.05, 0.2),
					new Item("Crisp Apple", 0.04, 0.3),
					new Item("Wild Herbs", 0.08, 0.1),
					new Item("Wild Mushrooms", 0.06, 0.3),
					new Item("Honeycomb", 0.15, 0.5),
					new Item("Duck Egg", 0.05, 0.2),
					new Item("Sack of Flour", 0.1, 2.0),
					// Spice Kit: charge-based like the Healer's Kit (10 uses);
					// one charge seasons one dish that calls for spice.
					new Item("Spice Kit", 1.5, 1.0, 10),
					// A found/bought card teaches one unknown recipe when used
					// (Cooking.useRecipeCard); specific recipes are also taught
					// by conversation or bought by name -- see INTEGRATION-B.md.
					new Item("Weathered Recipe Card", 0.5, 0.1),
					// Raw meat (hunted; cook it or sell it -- Rose buys it).
					new Item("Rabbit Meat", 0.3, 1.0),
					new Item("Venison", 0.8, 3.0),
					new Item("Boar Meat", 0.7, 3.0),
					new Item("Fox Meat", 0.2, 1.0),
					new Item("Bear Meat", 1.2, 4.0),
					new Item("Wolf Meat", 0.4, 2.0),
					new Item("Duck Meat", 0.4, 1.0),
					new Item("Pheasant Meat", 0.5, 1.0),
					new Item("Squirrel Meat", 0.15, 0.5),
					new Item("Raccoon Meat", 0.25, 1.0),
					// Pelts/hides/feathers (hunted; Rose buys them -- the
					// woods' steady income, deliberately below dungeon loot).
					new Item("Rabbit Pelt", 0.5, 0.5),
					new Item("Deer Hide", 2.0, 3.0),
					new Item("Boar Hide", 1.5, 3.0),
					new Item("Fox Pelt", 3.0, 1.0),
					new Item("Bear Pelt", 8.0, 6.0),
					new Item("Wolf Pelt", 4.0, 2.0),
					new Item("Duck Feathers", 0.4, 0.3),
					new Item("Pheasant Feathers", 0.8, 0.3),
					new Item("Squirrel Pelt", 0.4, 0.3),
					new Item("Raccoon Pelt", 1.2, 1.0),
					// Cooked dishes (game/cooking/Cooking.ts RECIPES): eat to
					// heal plus a small timed buff. Not vendor/loot stock.
					new Item("Special Sauce", 1.2, 1.0),
					new Item("Campfire Roast", 0.6, 1.0),
					new Item("Hunter's Stew", 0.9, 1.5),
					new Item("Roast Venison", 1.4, 2.0),
					new Item("Pepper Skillet", 0.7, 1.0),
					new Item("Berry Honey Cake", 0.8, 1.0),
					new Item("Mushroom Omelette", 0.7, 0.8),
					new Item("Herb-Glazed Duck", 1.0, 1.2),
					new Item("Tomato Herb Soup", 0.5, 1.0),
					// Revive item (0.6.0, the only one): carry one; at
					// 0 HP it breaks and revives in place at 25% max HP
					// (Gear "revive" kind). Mousey grants one for a
					// 100 gp donation once per character; Skye restocks
					// a single expensive one. Never Rose, never loot.
					// Catalog value 100 gp anchors sell-back below both.
					new Item("Second-Chance Charm", 100.0, 0.1)];

	// Ben the Blacksmith's refinement variants: every armor piece
	// and shield gains +1/+2/+3 forms (AC +tier, value doubling
	// per tier). Generated so no piece can be forgotten; saves
	// rebuild by exact name, so these must exist in the catalog.
	static {
		const base = [...Items.ITEMS];
		for (const item of base) {
			if (item.name.includes("+")) continue;
			for (let tier = 1; tier <= 3; tier++) {
				const value = item.value * Math.pow(2, tier);
				if (item instanceof Armor) {
					Items.ITEMS.push(new Armor(item.name + "+" + tier, value,
						item.weight, item.armorClass + tier, item.material, item.slot));
				} else if (item instanceof Weapon && item.damage !== "") {
					// Weapons that lacked authored +N forms (club,
					// spear, rapier...) gain them too: damage die
					// plus tier, same type/handedness.
					if (Items.byName(item.name + "+" + tier) == null) {
						const dmg = item.damage.replace(/\+(\d+)$/,
							(_m, n) => "+" + (parseInt(n, 10) + tier));
						Items.ITEMS.push(new Weapon(item.name + "+" + tier, value,
							item.weight, dmg.includes("+") ? dmg : dmg + "+" + tier,
							item.type, item.enchantment, item.handedness, item.offhand));
					}
				} else if (item instanceof Shield) {
					Items.ITEMS.push(new Shield(item.name + "+" + tier, value,
						item.weight, item.type, item.armorClass + tier));
				}
			}
		}
			// Ali's elemental enchants (0.6.0): every weapon (plain or
		// +1/+2/+3) gains Flaming/Frost/Storm/Acid forms so the
		// enchantment survives name-only saves/stores. Value adds a
		// flat 100 gp of magic on top of the weapon's own value.
		const elements: [string, Weapon.Enchantment][] = [
			["Flaming", Weapon.Enchantment.FLAMING],
			["Frost", Weapon.Enchantment.FROST],
			["Storm", Weapon.Enchantment.STORM],
			["Acid", Weapon.Enchantment.ACID],
		];
		for (const item of [...Items.ITEMS]) {
			if (!(item instanceof Weapon) || item.damage === "") continue;
			for (const [prefix, enchantment] of elements) {
				Items.ITEMS.push(new Weapon(prefix + " " + item.name,
					item.value + 100.0, item.weight, item.damage, item.type,
					enchantment, item.handedness, item.offhand));
			}
		}
	}

	private constructor()
	{
	}

	static Get(name: string): Item | null
	{
		for (const item of Items.ITEMS)
		{
			if (item.name.toLowerCase().includes(name))
			{
				return item;
			}
		}

		return null;
	}

	/** Exact-name lookup (case-insensitive), for save files and loot tables. */
	static byName(name: string | null): Item | null
	{
		if (name === null || name === "")
		{
			return Items.NOTHING;
		}
		for (const item of Items.ITEMS)
		{
			if (item.name.toLowerCase() === name.toLowerCase())
			{
				return item;
			}
		}
		return null;
	}

	/**
	 * What an item is actually worth in gold, for pricing (0.7.1).
	 * Catalog `value` for refined (+1/+2/+3) gear is a token bump
	 * (Longsword+1 = 20 gp) while Ben charges 150 gp to refine one
	 * -- so Rose stocked a +1 for 2 pp and refining was a trap.
	 * Effective value = unrefined base + the cumulative refine
	 * costs Ben would charge (first step max(100 gp, 10x base),
	 * tripling per step: Longsword+1 = 15+150 = 165 gp, +2 = 615,
	 * +3 = 1965), plus Ali's flat 100 gp for an elemental enchant.
	 * Plain items keep their catalog value exactly. Every shop
	 * prices off this (Money.priceCopper); Lawrence/Holo stay the
	 * cheap source at their usual 70% of it.
	 */
	static effectiveValueGp(item: Item): number
	{
		const enchant = /^(Flaming|Frost|Storm|Acid) /.exec(item.name);
		const plain = enchant === null ? item.name
			: item.name.slice(enchant[0].length);
		const tierMatch = /\+([123])$/.exec(plain);
		if (tierMatch === null && enchant === null)
		{
			return item.value;
		}
		const tier = tierMatch === null ? 0 : parseInt(tierMatch[1], 10);
		const baseName = plain.replace(/\+[123]$/, "");
		const base = Items.byName(baseName);
		const baseGp = base !== null && base.name !== ""
			? base.value : item.value;
		const firstStepGp = Math.max(100, baseGp * 10);
		let refineGp = 0;
		for (let step = 0; step < tier; step++)
		{
			refineGp += firstStepGp * Math.pow(3, step);
		}
		return baseGp + refineGp + (enchant === null ? 0 : 100);
	}

	private static readonly SYNONYMS = new Map<string, string>([
		["plate", "breastplate"],
		["chestplate", "breastplate"], ["chest", "breastplate"],
		["helm", "helmet"], ["cap", "helmet"],
		["gauntlets", "gloves"], ["gauntlet", "gloves"],
		["heal", "healing"], ["health", "healing"],
		["mp", "mana"],
		["ration", "rations"], ["rope", "hempen"], ["lantern", "hooded"],
		["oil", "flask"],
		["bearings", "ball"], ["fire", "alchemist"], ["ale", "tankard"],
	]);

	/** Normalize a typed or catalog name into comparable tokens. */
	static nameTokens(name: string): string[]
	{
		const cleaned = name.toLowerCase()
			.replace(/\s*\+\s*/g, "+")
			.replace(/[^a-z0-9+ ]/g, " ")
			.trim().replace(/\s+/g, " ");
		const tokens: string[] = [];
		for (const token of cleaned.split(" "))
		{
			if (token === "" || token === "the" || token === "of" || token === "a")
			{
				continue;
			}
			// "breast plate" typed as two words means breastplate.
			if (token === "breast")
			{
				tokens.push("breastplate");
				continue;
			}
			if (token === "plate" && tokens.includes("breastplate"))
			{
				continue;
			}
			tokens.push(Items.SYNONYMS.get(token) ?? token);
		}
		return tokens;
	}

	private static tokensMatch(wanted: string[], name: string[]): boolean
	{
		if (wanted.length === 0)
		{
			return false;
		}
		// Every typed word must match a name word (equal or prefix),
		// in any order: "breastplate leather" finds Leather Breastplate.
		for (const word of wanted)
		{
			let matched = false;
			for (const nameWord of name)
			{
				if (nameWord === word || nameWord.startsWith(word) || nameWord.endsWith(word)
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
	static matchIn(candidates: Item[], name: string | null): Items.Match
	{
		if (name === null || name.trim() === "")
		{
			return new Items.Match(null, []);
		}
		const wanted = name.trim();
		for (const item of candidates)
		{
			if (item.name.toLowerCase() === wanted.toLowerCase())
			{
				return new Items.Match(item, []);
			}
		}
		const wantedTokens = Items.nameTokens(wanted);
		const distinct = new Map<string, Item>();
		for (const item of candidates)
		{
			if (Items.tokensMatch(wantedTokens, Items.nameTokens(item.name)))
			{
				const key = item.name.toLowerCase();
				if (!distinct.has(key))
				{
					distinct.set(key, item);
				}
			}
		}
		if (distinct.size === 1)
		{
			return new Items.Match(distinct.values().next().value as Item, []);
		}
		return new Items.Match(null, [...distinct.values()]);
	}

	/** Unique match or null (ambiguous counts as null). Prefer matchIn. */
	static findIn(candidates: Item[], name: string | null): Item | null
	{
		return Items.matchIn(candidates, name).item;
	}
}

export namespace Items
{
	/** Result of a player-typed lookup: one item, several, or none. */
	export class Match
	{
		/** The unique match, or null when ambiguous/none. */
		public readonly item: Item | null;
		/** Distinct candidate items when the typed name is ambiguous. */
		public readonly ambiguous: Item[];

		constructor(item: Item | null, ambiguous: Item[])
		{
			this.item = item;
			this.ambiguous = ambiguous;
		}

		found(): boolean
		{
			return this.item !== null;
		}
	}
}
