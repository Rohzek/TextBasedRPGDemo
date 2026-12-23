package com.rohzek.rpg.game.town;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Shield;
import com.rohzek.rpg.game.items.Weapon;
import com.rohzek.rpg.game.npc.NpcSheet;

/**
 * The three people who ARE the town. Each has a real character sheet
 * (race, class, level, stats, HP, one weapon -- the same one-weapon
 * rule as dungeon enemies) and wears decent gear, because a player
 * can try to steal from them, attack them, talk them down, or kill
 * them. Fighting one is meant to be a major challenge with a major
 * reward: their gear is better than anything on Rose's opening
 * shelves, lands in the tile loot pool if they die, and still leaves
 * headroom for stronger and magic gear later.
 *
 * AC, attack bonus, and damage are DERIVED from gear + stats +
 * level, the same math players use: AC = 10 + Dex mod + armor bonus
 * (chest full, other pieces +1 up to +3, shield half rounded up);
 * attack = proficiency + ability mod (Dex for Rose's finesse
 * shortsword, Str for the others); damage = weapon die + ability
 * mod. Class flavor abilities, kept small and principled (no magic
 * system): Rose's first landed hit each fight is a sneak attack
 * (+1d6), Erika the Paladin smites once per fight (+2d8 radiant on
 * her first landed hit) and can lay on hands once per fight
 * (heals 10, costs her turn).
 *
 * Rogues don't use shields: Rose's AC is Dex + studded leather, no
 * shield. Elior (Fighter) and Erika (Paladin) keep theirs.
 *
 * They are named for people Erika knows; keep them playful and
 * capable, never mocking. Their dialogue (see {@link TownDialogue})
 * has a tongue-in-cheek fourth-wall energy: they clearly know it's
 * the same player behind every new character, but they only ever
 * address the character by the character's own name.
 */
public enum TownNpc
{
	ROSE("Rose", "the Merchant", "she", "her", "her", "herself", "Half-Elf", "Rogue", 5, 42, 250, "Shortsword+1",
			new String[] { "Studded Leather Breastplate", "Studded Leather Greaves",
					"Studded Leather Boots" },
			null, new String[] { "Small Potion of Healing" },
			new int[] { 12, 17, 13, 14, 15, 16 }, 14,
			"Rose keeps the only shop for miles and prices like she knows it. "
					+ "Her stock is finite, her memory is not."),
	ELIOR("Elior", "the Banker", "he", "him", "his", "himself", "Dwarf", "Fighter", 6, 52, 300, "Mace+1",
			new String[] { "Iron Breastplate", "Iron Greaves" }, "Leather Heater Shield",
			new String[] { "Potion of Healing" },
			new int[] { 16, 11, 17, 15, 14, 12 }, 13,
			"Elior counts coins the way other people breathe. The vault behind "
					+ "him holds whatever the town has trusted him with."),
	ERIKA("Erika", "the Innkeeper", "she", "her", "her", "herself", "Human", "Paladin", 5, 44, 300, "Longsword+1",
			new String[] { "Iron Breastplate", "Iron Greaves" }, "Leather Kite Shield",
			new String[] { "Holy Symbol", "Potion of Healing" },
			new int[] { 16, 11, 15, 11, 14, 16 }, 12,
			"Erika runs the inn, remembers every guest, and keeps an oath the "
					+ "way other people keep a ledger. The holy symbol is not decoration."),
	ALI("Ali", "the Spell Merchant", "she", "her", "her", "herself", "Elf", "Wizard", 6, 32, 350, "Quarterstaff",
			new String[] {}, null, new String[] { "Spellbook", "Potion of Healing" },
			new int[] { 8, 14, 12, 18, 13, 12 }, 13,
			"Ali sells spells the way Rose sells swords: finite scrolls, exact prices, "
					+ "and she has opinions about your handwriting."),
	MOUSEY("Mousey", "the Cleric", "she", "her", "her", "herself", "Halfling", "Cleric", 5, 38, 300, "Mace+1",
			new String[] { "Studded Leather Breastplate", "Leather Greaves" },
			"Leather Heater Shield", new String[] { "Holy Symbol", "Potion of Healing" },
			new int[] { 12, 12, 14, 11, 17, 15 }, 12,
			"Mousey keeps the church, the donation box, and a very gentle price list "
					+ "for putting adventurers back together."),
	// Lamp has no building: he wanders the town (see Town.wanderLamp).
	// A Bard 2 fallen on hard times -- dangerous-ish to a fresh
	// character, a shameful errand for a mid-level one.
	LAMP("Lamp", "the Drunk", "he", "him", "his", "himself", "Human", "Bard", 2, 18, 50, "Dagger",
			new String[] { "Leather Boots" }, null,
			new String[] { "Cracked Lute", "Bottle of Cheap Wine" },
			new int[] { 11, 13, 12, 10, 9, 15 }, 9,
			"Lamp was a bard once, and on good nights still is. The town "
					+ "keeps him the way it keeps the well: mostly by not "
					+ "thinking about it."),
	// Skye has no building either: they keep a blanket stall at the
	// town gate, beside the dungeon stairs, and -- mid-run -- at the
	// dungeon entrance room, where returning to them never ends the
	// run. They recover what dead characters carried and sell it
	// back to whoever comes next. They/them, always.
	SKYE("Skye", "the Recovery Broker", "they", "them", "their", "themselves", "Half-Elf", "Ranger", 5, 40, 300, "Scimitar",
			new String[] { "Studded Leather Breastplate", "Studded Leather Greaves",
					"Studded Leather Boots" },
			"Leather Buckler", new String[] { "Ledger of the Fallen", "Small Potion of Healing" },
			new int[] { 13, 17, 14, 13, 16, 14 }, 15,
			"Skye goes down after the fighting stops and brings back what "
					+ "the dead were carrying. They keep a ledger of the fallen, "
					+ "price everything at a markup, and never, ever guess at a name.");

	public final String name;
	public final String title;
	/** Canonical pronouns: Rose/Ali/Erika/Mousey she/her, Elior/Lamp he/him, Skye they/them. */
	public final String subjectPronoun;
	public final String objectPronoun;
	public final String possessivePronoun;
	public final String reflexivePronoun;
	public final String race;
	public final String characterClass;
	public final int level;
	public final int maxHp;
	public final int xp;
	public final String weaponName;
	/** Worn armor pieces, by catalog name. */
	public final String[] armorNames;
	/** Shield by catalog name, or null (Rose: rogues don't use shields). */
	public final String shieldName;
	/** Other carried gear (holy symbol, potions), by catalog name. */
	public final String[] carriedNames;
	/** Strength, Dexterity, Constitution, Intelligence, Wisdom, Charisma. */
	public final int[] stats;
	/** Base difficulty of stealing from them, before opinion. */
	public final int stealDc;
	public final String blurb;

	TownNpc(String name, String title, String subjectPronoun, String objectPronoun,
			String possessivePronoun, String reflexivePronoun, String race,
			String characterClass, int level, int maxHp,
			int xp, String weaponName, String[] armorNames, String shieldName,
			String[] carriedNames, int[] stats, int stealDc, String blurb)
	{
		this.name = name;
		this.title = title;
		this.subjectPronoun = subjectPronoun;
		this.objectPronoun = objectPronoun;
		this.possessivePronoun = possessivePronoun;
		this.reflexivePronoun = reflexivePronoun;
		this.race = race;
		this.characterClass = characterClass;
		this.level = level;
		this.maxHp = maxHp;
		this.xp = xp;
		this.weaponName = weaponName;
		this.armorNames = armorNames;
		this.shieldName = shieldName;
		this.carriedNames = carriedNames;
		this.stats = stats;
		this.stealDc = stealDc;
		this.blurb = blurb;
	}

	public String fullName()
	{
		return name + " " + title;
	}

	/** Pronouns, for sheets and dialogue. Skye is they/them, always. */
	public String pronouns()
	{
		return subjectPronoun + "/" + objectPronoun;
	}

	/** 5e alignment. Erika is Lawful Good -- a paladin whose oath holds. */
	public String alignment()
	{
		return switch (this)
		{
		case ROSE -> "Chaotic Neutral";
		case ELIOR -> "Lawful Neutral";
		case ERIKA -> "Lawful Good";
		case ALI -> "Neutral Good";
		case MOUSEY -> "Lawful Good";
		case LAMP -> "Chaotic Neutral";
		case SKYE -> "True Neutral";
		};
	}

	public Weapon weapon()
	{
		return (Weapon) Items.byName(weaponName);
	}

	public List<Armor> armorPieces()
	{
		List<Armor> pieces = new ArrayList<>();
		for (String armorName : armorNames)
		{
			pieces.add((Armor) Items.byName(armorName));
		}
		return pieces;
	}

	public Shield shield()
	{
		return shieldName == null ? null : (Shield) Items.byName(shieldName);
	}

	/** Everything they wear and carry, weapon first. Loot pool on death. */
	public List<String> gearNames()
	{
		List<String> gear = new ArrayList<>();
		gear.add(weaponName);
		gear.addAll(List.of(armorNames));
		if (shieldName != null)
		{
			gear.add(shieldName);
		}
		gear.addAll(List.of(carriedNames));
		return gear;
	}

	/** Total catalog value of their gear, in gold -- the size of the reward. */
	public double gearValueGold()
	{
		double total = 0;
		for (String gearName : gearNames())
		{
			Item item = Items.byName(gearName);
			if (item != null)
			{
				total += item.value;
			}
		}
		return total;
	}

	private Core core()
	{
		return new Core(stats[0], stats[1], stats[2], stats[3], stats[4], stats[5]);
	}

	/** Same proficiency curve as player characters. */
	public int proficiency()
	{
		return (int) Math.floor(2.0 + 0.25 * (level - 2));
	}

	/** Ability modifier behind their weapon: Dex (finesse) for Rose, Str otherwise. */
	public int abilityMod()
	{
		Core core = core();
		return toSheet().abilityMod();
	}

	public int attackBonus()
	{
		return proficiency() + abilityMod();
	}

	/** 10 + Dex mod + worn armor/shield bonus, player formula. */
	public int ac()
	{
		return 10 + core().GetDexterityMod()
				+ Inventory.armorClassBonusOf(armorPieces(), shield());
	}

	/** Class flavor abilities, for the sheet. Empty when none. */
	public String abilitiesText()
	{
		return toSheet().abilitiesText();
	}

	/** Their character sheet, as shown by talk/examine. Gear included. */
	public String sheet(int currentHp, int opinion)
	{
		String[] labels = { "STR", "DEX", "CON", "INT", "WIS", "CHA" };
		StringBuilder sheet = new StringBuilder();
		sheet.append(fullName()).append(" -- level ").append(level).append(' ').append(race)
				.append(' ').append(characterClass).append(", ").append(alignment()).append('\n');
		sheet.append("HP ").append(currentHp).append('/').append(maxHp).append("  AC ")
				.append(ac()).append("  Attack +").append(attackBonus()).append("  Damage ")
				.append(weapon().damage).append(abilityMod() >= 0 ? "+" : "")
				.append(abilityMod()).append('\n');
		for (int i = 0; i < labels.length; i++)
		{
			if (i > 0)
			{
				sheet.append("  ");
			}
			sheet.append(labels[i]).append(' ').append(stats[i]);
		}
		sheet.append("\nWearing: ").append(String.join(", ", gearNames()));
		sheet.append("\n").append(abilitiesText());
		sheet.append("\nPronouns: ").append(pronouns());
		sheet.append("\nOpinion of you: ").append(Town.opinionLabel(opinion));
		sheet.append("\n").append(blurb);
		return sheet.toString();
	}

	/** This NPC as a shared NpcSheet (registry mirror + combat). */
	public NpcSheet toSheet()
	{
		NpcSheet sheet = new NpcSheet();
		sheet.name = name;
		sheet.race = race;
		sheet.className = characterClass;
		sheet.level = level;
		sheet.maxHp = maxHp;
		sheet.xp = xp;
		sheet.weaponName = weaponName;
		sheet.armorNames = new ArrayList<>(List.of(armorNames));
		sheet.shieldName = shieldName;
		sheet.carriedNames = new ArrayList<>(List.of(carriedNames));
		sheet.stats = stats.clone();
		sheet.alignment = alignment();
		sheet.pronouns = pronouns();
		sheet.stealDc = stealDc;
		sheet.blurb = blurb;
		return sheet;
	}

	/**
	 * Build the combat opponent for this NPC at their current HP.
	 * Fixed loot: combat itself drops nothing random -- whatever they
	 * carry (and whatever their store holds) is looted by the town
	 * code if they die, so a defused or fled fight duplicates nothing.
	 */
	public Enemy toEnemy(int currentHp)
	{
		// Full paladin resources; Game passes persisted remainders.
		return toEnemy(currentHp, layOnHandsMax(), smiteMax(), greaterSmiteMax());
	}

	/** Lay on Hands pool maximum, same rule as player paladins. */
	public int layOnHandsMax()
	{
		return this == ERIKA ? 5 * level : 0;
	}

	public int smiteMax()
	{
		return this == ERIKA ? 4 : 0;
	}

	public int greaterSmiteMax()
	{
		return this == ERIKA ? 2 : 0;
	}

	public Enemy toEnemy(int currentHp, int layOnHandsPool, int smites, int greaterSmites)
	{
		// Same class abilities as every NPC (NpcSheet): Rose sneak
		// attack scaled by level, Elior Second Wind, Erika paladin
		// pool/smites with persisted remainders passed in.
		return toSheet().toEnemy(currentHp, layOnHandsPool, smites, greaterSmites, false);
	}

	public static TownNpc byName(String text)
	{
		String wanted = text == null ? "" : text.trim().toLowerCase(Locale.ROOT);
		for (TownNpc npc : values())
		{
			if (npc.name.equalsIgnoreCase(wanted)
					|| npc.title.replace("the ", "").equalsIgnoreCase(wanted))
			{
				return npc;
			}
		}
		return null;
	}
}
