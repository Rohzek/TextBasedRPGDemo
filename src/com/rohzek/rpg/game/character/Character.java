package com.rohzek.rpg.game.character;

import java.util.List;

import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.alignment.Alignments;
import com.rohzek.rpg.game.character.classes.Classes;
import com.rohzek.rpg.game.character.classes.IClass;
import com.rohzek.rpg.game.character.classes.Proficiencies;
import com.rohzek.rpg.game.character.health.Health;
import com.rohzek.rpg.game.character.language.Languages;
import com.rohzek.rpg.game.character.mana.Mana;
import com.rohzek.rpg.game.character.race.Race;
import com.rohzek.rpg.game.character.race.Races;
import com.rohzek.rpg.game.character.religion.God;
import com.rohzek.rpg.game.character.religion.Gods;
import com.rohzek.rpg.game.character.stats.Stats;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Shield;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Typewriter;

public class Character
{
	public String name = "";
	public String gender = "";
	public Health health;
	public Mana mana;
	public int ac = 0;
	public int level = 0;
	public int experience = 0;
	public Stats stats;
	public Race race;
	public IClass character_class;
	public List<Magic> magicks;
	public Inventory inventory;
	public int battles = 0;
	/** Deepest dungeon floor reached (0 = never entered). */
	public int deepestFloor = 0;
	/** Bosses beaten, ever. Rose's shipments improve as this grows. */
	public int bossesBeaten = 0;
	/**
	 * Paid Erika 2 gp for the inn room: access for THIS character's
	 * lifetime. The stored items persist in the town save across
	 * characters, but each new character pays again.
	 */
	public boolean innRoomAccess = false;
	/** Where in town this character is standing (TownMap tile id). */
	public String townTile = "gate";
	/**
	 * One-time notices from loading this save (e.g. gear unequipped
	 * by class-proficiency migration). Shown once, never saved.
	 */
	public final java.util.List<String> loadNotices = new java.util.ArrayList<>();
	/**
	 * Paladin resources remaining. -1 means "full" (new character or
	 * pre-ability save); spend/restore materializes the number.
	 * Persisted in .char and run saves.
	 */
	public int layOnHandsPool = -1;
	public int smiteUses = -1;
	public int greaterSmiteUses = -1;

	public Character()
	{
		this.stats = new Stats(this);
		this.health = new Health();
		this.mana = new Mana();
		this.race = null;
		this.inventory = new Inventory();
	}

	public Character(String name, String gender, Health health, Mana mana, int ac, int level, int experience,
			Stats stats, Race race, IClass character_class, List<Magic> magicks, Inventory inventory, int battles)
	{
		this.name = name;
		this.gender = gender;
		this.health = health;
		this.ac = ac;
		this.mana = mana;
		this.level = level;
		this.experience = experience;
		this.stats = stats;
		this.race = race;
		this.character_class = character_class;
		this.magicks = magicks;
		this.inventory = inventory;
		this.battles = battles;
	}

	public Character copy()
	{
		Character copied = new Character(this.name, this.gender, this.health.copy(), this.mana.copy(), this.ac,
				this.level, this.experience, this.stats, this.race, this.character_class, this.magicks,
				this.inventory.copy(), this.battles);
		copied.deepestFloor = this.deepestFloor;
		copied.bossesBeaten = this.bossesBeaten;
		copied.innRoomAccess = this.innRoomAccess;
		copied.townTile = this.townTile;
		copied.layOnHandsPool = this.layOnHandsPool;
		copied.smiteUses = this.smiteUses;
		copied.greaterSmiteUses = this.greaterSmiteUses;
		return copied;
	}

	/**
	 * AC is 10 + Dexterity modifier plus equipped armor/shield, with
	 * diminishing stacking (see Inventory.armorClassBonus). Monks
	 * wearing no armor and no shield instead get unarmored defense:
	 * 10 + Dexterity + Wisdom (5e). Called whenever equipment changes.
	 */
	public int recalculateAC()
	{
		if (isMonk() && this.inventory.armor.isEmpty()
				&& !(this.inventory.off_hand instanceof Shield))
		{
			this.ac = 10 + this.stats.core.GetDexterityMod()
					+ this.stats.core.GetWisdomMod();
			return this.ac;
		}
		this.ac = 10 + this.stats.core.GetDexterityMod() + this.inventory.armorClassBonus();
		return this.ac;
	}

	public boolean isMonk()
	{
		return this.character_class != null
				&& this.character_class.getName().equalsIgnoreCase("monk");
	}

	public String className()
	{
		return this.character_class == null ? "" : this.character_class.getName();
	}

	/**
	 * House rule (Erika): 5e has no alignment restrictions -- a
	 * chaotic evil paladin is legal -- but any Paladin who is not
	 * Lawful Good or Lawful Neutral is a Fallen Paladin /
	 * Oathbreaker. Derived from class + alignment, so no save
	 * migration: the flag follows the alignment wherever it goes.
	 * Player paladin abilities don't exist yet; when they land,
	 * fallen paladins keep the same numbers with dark flavor
	 * (necrotic smite, no lay on hands, tarnished holy symbol) --
	 * documented in docs/TOWN.md as a veto point.
	 */
	public boolean isFallenPaladin()
	{
		if (!className().equalsIgnoreCase("paladin") || this.character_class.getAlignment() == null)
		{
			return false;
		}
		String alignment = this.character_class.getAlignment().name;
		return !alignment.equalsIgnoreCase("Lawful Good")
				&& !alignment.equalsIgnoreCase("Lawful Neutral");
	}

	/** Class as shown on sheets: fallen paladins are named as such. */
	public String classTitle()
	{
		return isFallenPaladin() ? "Fallen Paladin (Oathbreaker)" : className();
	}

	public boolean isPaladin()
	{
		return className().equalsIgnoreCase("paladin");
	}

	// ------------------------------------------------------------------
	// Paladin abilities (5e-flavored; innkeeper Erika uses the same
	// rules at her level). Lay on Hands from level 1, Divine Smite
	// from level 2. Resources restore on a long rest = returning to
	// town (leaving the dungeon / resting before a run). The descend
	// rest heal does NOT restore them. Fallen paladins: same numbers,
	// dark flavor -- necrotic smite, and lay on hands still works
	// (oathbreaker mercy is still mercy; veto point in docs).
	// ------------------------------------------------------------------

	/** Lay on Hands pool maximum: 5 x paladin level (level 1+). */
	public int layOnHandsMax()
	{
		return isPaladin() ? 5 * Math.max(1, this.level) : 0;
	}

	public int layOnHandsRemaining()
	{
		if (!isPaladin())
		{
			return 0;
		}
		return this.layOnHandsPool < 0 ? layOnHandsMax()
				: Math.min(this.layOnHandsPool, layOnHandsMax());
	}

	/** Divine Smite uses by level, approximating 5e spell slots. */
	public int smiteMax()
	{
		if (!isPaladin() || this.level < 2)
		{
			return 0;
		}
		return switch (this.level)
		{
		case 2 -> 2;
		case 3, 4 -> 3;
		default -> 4;
		};
	}

	/** Greater smites (+1d8, 2nd-level slots) from level 5. */
	public int greaterSmiteMax()
	{
		return isPaladin() && this.level >= 5 ? 2 : 0;
	}

	public int smiteRemaining()
	{
		return this.smiteUses < 0 ? smiteMax() : Math.min(this.smiteUses, smiteMax());
	}

	public int greaterSmiteRemaining()
	{
		return this.greaterSmiteUses < 0 ? greaterSmiteMax()
				: Math.min(this.greaterSmiteUses, greaterSmiteMax());
	}

	/** Long rest: pool and smite uses back to full. */
	public void restorePaladinResources()
	{
		this.layOnHandsPool = -1;
		this.smiteUses = -1;
		this.greaterSmiteUses = -1;
	}

	/**
	 * Spend Lay on Hands pool to heal. Amount is clamped to pool and
	 * missing HP. Returns HP actually restored (0 = can't/won't).
	 */
	public int layOnHands(int amount)
	{
		int heal = Math.min(amount,
				Math.min(layOnHandsRemaining(), this.health.max - this.health.current));
		if (heal <= 0)
		{
			return 0;
		}
		this.layOnHandsPool = layOnHandsRemaining() - heal;
		this.health.Restore(heal);
		return heal;
	}

	/** Spend pool on someone else (wounded NPC). Returns HP worth spent. */
	public int spendLayOnHands(int amount)
	{
		int spent = Math.max(0, Math.min(amount, layOnHandsRemaining()));
		if (spent > 0)
		{
			this.layOnHandsPool = layOnHandsRemaining() - spent;
		}
		return spent;
	}

	/** Spend one smite use (greater first when asked). False when none left. */
	public boolean spendSmite(boolean greater)
	{
		if (greater)
		{
			if (greaterSmiteRemaining() <= 0)
			{
				return false;
			}
			this.greaterSmiteUses = greaterSmiteRemaining() - 1;
			return true;
		}
		if (smiteRemaining() <= 0)
		{
			return false;
		}
		this.smiteUses = smiteRemaining() - 1;
		return true;
	}

	/** Sheet line for paladin resources, or empty for other classes. */
	public String paladinResourcesText()
	{
		if (!isPaladin())
		{
			return "";
		}
		StringBuilder text = new StringBuilder();
		text.append("Lay on Hands pool: ").append(layOnHandsRemaining()).append('/')
				.append(layOnHandsMax());
		if (this.level >= 2)
		{
			text.append("  Divine Smite uses: ").append(smiteRemaining()).append('/')
					.append(smiteMax());
			if (greaterSmiteMax() > 0)
			{
				text.append(" (+").append(greaterSmiteRemaining()).append(" greater)");
			}
			text.append(isFallenPaladin() ? " (necrotic)" : " (radiant)");
		}
		return text.toString();
	}

	/**
	 * Equip a backpack item, enforcing class proficiencies (see
	 * {@link Proficiencies}). Refusals name the restriction and
	 * change nothing. {@code offHand} forces the off-hand slot.
	 */
	public String equipItem(Item item, boolean offHand)
	{
		String refusal = Proficiencies.refusalReason(className(), item);
		if (refusal != null)
		{
			return refusal;
		}
		String message = offHand ? this.inventory.EquipOffHand(item)
				: this.inventory.equip(item);
		this.recalculateAC();
		return message;
	}

	/**
	 * Migration for saves from before class restrictions: anything
	 * equipped that this class may not use goes back in the pack
	 * (never deleted), with a notice for the player. Returns the
	 * notices (also kept in {@link #loadNotices}).
	 */
	public java.util.List<String> unequipIllegalGear()
	{
		java.util.List<String> notices = new java.util.ArrayList<>();
		if (!this.inventory.main_hand.name.isEmpty()
				&& !Proficiencies.canEquip(className(), this.inventory.main_hand))
		{
			notices.add("Your " + this.inventory.main_hand.name + " goes back in your pack -- "
					+ Proficiencies.refusalReason(className(), this.inventory.main_hand));
			this.inventory.items.add(this.inventory.main_hand);
			this.inventory.main_hand = Items.NOTHING;
		}
		if (!this.inventory.off_hand.name.isEmpty()
				&& !Proficiencies.canEquip(className(), this.inventory.off_hand))
		{
			notices.add("Your " + this.inventory.off_hand.name + " goes back in your pack -- "
					+ Proficiencies.refusalReason(className(), this.inventory.off_hand));
			this.inventory.items.add(this.inventory.off_hand);
			this.inventory.off_hand = Items.NOTHING;
		}
		java.util.Iterator<com.rohzek.rpg.game.items.Armor> worn = this.inventory.armor
				.iterator();
		while (worn.hasNext())
		{
			com.rohzek.rpg.game.items.Armor piece = worn.next();
			if (!Proficiencies.canEquip(className(), piece))
			{
				notices.add("Your " + piece.name + " goes back in your pack -- "
						+ Proficiencies.refusalReason(className(), piece));
				this.inventory.items.add(piece);
				worn.remove();
			}
		}
		this.loadNotices.addAll(notices);
		this.recalculateAC();
		return notices;
	}

	/**
	 * A new character starts with nothing but a dagger and a randomized
	 * purse: (2d6+2) x 5 gold, plus a little silver and copper. The
	 * merchant outside the dungeon is where a lucky roll turns into gear.
	 * Returns a line describing the roll, for character creation.
	 */
	public String grantStartingLoadout()
	{
		this.inventory = new Inventory();
		this.inventory.main_hand = Items.DAGGER.copy();
		int goldRoll = Rng.roll("2d6") + 2;
		this.inventory.gold = goldRoll * 5;
		this.inventory.silver = Rng.roll("1d10");
		this.inventory.copper = Rng.roll("1d20");
		this.recalculateAC();
		return "You start with a dagger and a purse of " + Money.describe(this.inventory)
				+ " (rolled " + goldRoll + " on 2d6+2, times 5 gold).";
	}

	public void GainEXP(int xp)
	{
		this.experience += xp;
		if (this.experience >= this.CalculateExperience())
		{
			this.LevelUp();
		}
	}

	private int CalculateExperience()
	{
		int scale = 150;
		return (int) (scale * Math.pow(this.level + 1, 2.0) - scale * (this.level + 1));
	}

	public void LevelUp()
	{
		this.level++;
		int increase = Rng.roll(this.character_class.getHitDice());
		this.health.max += increase;
		this.health.Restore(increase);
		Typewriter.Type(this.name + " has leveled up!", Style.XP);
		Typewriter.Type(this.name + " is now level " + this.level, Style.XP);
	}

	public int CalculateProficiency()
	{
		return (int) Math.floor(2.0 + 0.25 * (this.level - 2));
	}

	public void CalculateBaseAC()
	{
		this.recalculateAC();
	}

	public void ChooseClass(String className)
	{
		for (IClass cls : Classes.CLASSES)
		{
			if (cls.getName().equalsIgnoreCase(className))
			{
				this.character_class = cls;
				return;
			}
		}

		this.character_class = Classes.CLASSES.get(Rng.nextInt(Classes.CLASSES.size()));
	}

	public void ChooseName(String name)
	{
		if (name.length() < 1)
		{
			String[] randomMaleNames = { "Alexandre", "Rey", "Kyle", "Normas", "Gunter", "Guy", "Conrad", "Gilbert",
					"Chad", "Jean" };
			String[] randomFemaleNames = { "Heather", "Oriel", "Katherine", "Juliana", "Eloise", "Eleanor",
					"Griella", "Emma", "Eva", "Elizabeth" };
			if (this.gender.equalsIgnoreCase("male"))
			{
				this.name = randomMaleNames[Rng.nextInt(randomMaleNames.length)];
			} else if (this.gender.equalsIgnoreCase("female"))
			{
				this.name = randomFemaleNames[Rng.nextInt(randomFemaleNames.length)];
			} else
			{
				int ran = Rng.nextInt(100) + 1;
				if (ran > 51)
				{
					this.name = randomMaleNames[Rng.nextInt(randomMaleNames.length)];
				} else
				{
					this.name = randomFemaleNames[Rng.nextInt(randomFemaleNames.length)];
				}
			}
		} else
		{
			this.name = name;
		}
	}

	public void ChooseGender(String name)
	{
		if (name.length() < 1)
		{
			int number = Rng.nextInt(100) + 1;
			if (number < 51)
			{
				this.gender = "Female";
			} else
			{
				this.gender = "Male";
			}
		} else if (name.toLowerCase().contains("f"))
		{
			this.gender = "Female";
		} else if (name.toLowerCase().contains("m"))
		{
			this.gender = "Male";
		} else
		{
			this.gender = "Non-Binary";
		}
	}

	public void ChooseRace(String name)
	{
		for (Race race : Races.RACES)
		{
			boolean halfElfAlias = name.equalsIgnoreCase("half elf") && race.name.equalsIgnoreCase("half-elf");
			boolean halfOrcAlias = name.equalsIgnoreCase("half orc") && race.name.equalsIgnoreCase("half-orc");
			if (halfElfAlias || halfOrcAlias || race.name.equalsIgnoreCase(name))
			{
				this.race = race.copy();
				Races.GeneratePhysicalProperties(this.race);
				return;
			}
		}

		this.GenerateRandomRace();
	}

	public void AddRacialStats(Race race)
	{
		// NOTE (known bug, intentionally not fixed in the cleanup pass):
		// ChooseRace stores a copy, so these identity comparisons against
		// the Races table never match, and GenerateStats re-rolls every
		// stat afterwards anyway. Racial bonuses currently have no effect.
		// Fixing that changes game balance, so it belongs in its own change.
		if (race == Races.DRAGONBORN)
		{
			this.AddBonusStats("strength", 2);
			this.AddBonusStats("charisma", 1);
		}

		if (race == Races.DWARF)
		{
			this.AddBonusStats("constitution", 2);
		}

		if (race == Races.ELF || race == Races.HALFLING)
		{
			this.AddBonusStats("dexterity", 2);
		}

		if (race == Races.GNOME)
		{
			this.AddBonusStats("intelligence", 2);
		}

		if (race == Races.HALF_ORC)
		{
			this.AddBonusStats("strength", 2);
			this.AddBonusStats("constitution", 1);
		}

		if (race == Races.HUMAN)
		{
			this.AddBonusStats("strength", 1);
			this.AddBonusStats("dexterity", 1);
			this.AddBonusStats("constitution", 1);
			this.AddBonusStats("intelligence", 1);
			this.AddBonusStats("wisdom", 1);
			this.AddBonusStats("charisma", 1);
		}

		if (race == Races.TIEFLING)
		{
			this.AddBonusStats("charisma", 2);
			this.AddBonusStats("intelligence", 1);
		}
	}

	public void AddLanguage(String name)
	{
		for (String language : Languages.LANGUAGES)
		{
			for (String known : this.race.languages)
			{
				if (known.equalsIgnoreCase(name))
				{
					this.GenerateRandomLanguage();
					return;
				}
			}
			if (language.equalsIgnoreCase(name))
			{
				this.race.languages.add(language);
				return;
			}
		}

		this.GenerateRandomLanguage();
	}

	public void AddBonusStats(String names)
	{
		AddBonusStats(names, 1);
	}

	public void AddBonusStats(String names, int amount)
	{
		for (String stat : names.toLowerCase().split("\\s+"))
		{
			switch (stat)
			{
			case "constitution":
				this.stats.core.constitution += amount;
				break;
			case "wisdom":
				this.stats.core.wisdom += amount;
				break;
			case "intelligence":
				this.stats.core.intelligence += amount;
				break;
			case "charisma":
				this.stats.core.charisma += amount;
				break;
			case "strength":
				this.stats.core.strength += amount;
				break;
			case "dexterity":
				this.stats.core.dexterity += amount;
				break;
			default:
				break;
			}
		}
	}

	public void setGod(String name)
	{
		for (God god : Gods.GODS)
		{
			if (god.name.equalsIgnoreCase(name))
			{
				this.character_class.setGod(god);
				return;
			}
		}

		this.GenerateRandomGod();
	}

	public void setAlignment(String name)
	{
		for (Alignment alignment : Alignments.ALIGNMENTS)
		{
			if (alignment.name.equalsIgnoreCase(name))
			{
				this.character_class.setAlignment(alignment);
				return;
			}
		}

		this.GenerateRandomAlignment();
	}

	private void GenerateRandomGod()
	{
		if (this.character_class.getName().equalsIgnoreCase("paladin"))
		{
			int number = Rng.nextInt(100) + 1;
			if (number >= 50)
			{
				this.character_class.setGod(Gods.PELOR);
			} else
			{
				this.character_class.setGod(Gods.WEE_JAS);
			}
		} else
		{
			this.character_class.setGod(Gods.GODS.get(Rng.nextInt(Gods.GODS.size())));
		}
	}

	private void GenerateRandomAlignment()
	{
		if (this.character_class.getName().equalsIgnoreCase("paladin"))
		{
			this.character_class.setAlignment(Alignments.LAWFUL_GOOD);
		} else
		{
			this.character_class
					.setAlignment(Alignments.ALIGNMENTS.get(Rng.nextInt(Alignments.ALIGNMENTS.size())));
		}
	}

	private void GenerateRandomRace()
	{
		this.race = Races.RACES.get(Rng.nextInt(Races.RACES.size())).copy();
		Races.GeneratePhysicalProperties(this.race);
	}

	public void GenerateRandomLanguage()
	{
		String language = Languages.LANGUAGES.get(Rng.nextInt(Languages.LANGUAGES.size()));
		// Bug fix: this compared strings with ==, so it could hand out a
		// language the character already knew.
		while (this.race.languages.contains(language))
		{
			language = Languages.LANGUAGES.get(Rng.nextInt(Languages.LANGUAGES.size()));
		}
		this.race.languages.add(language);
	}

	public void GenerateStats()
	{
		this.level = 1;
		this.experience = 0;
		this.stats.core.strength = Rng.roll("d20");
		this.stats.core.dexterity = Rng.roll("d20");
		this.stats.core.constitution = Rng.roll("d20");
		this.stats.core.intelligence = Rng.roll("d20");
		this.stats.core.wisdom = Rng.roll("d20");
		this.stats.core.charisma = Rng.roll("d20");
		this.GenerateVitality();
		this.CalculateBaseAC();
	}

	public void GenerateVitality()
	{
		int value = this.character_class.getBaseHP() + this.stats.core.GetConstitutionMod();
		this.health.max = value < 1 ? 1 : value;
		this.health.current = this.health.max;
		value = this.character_class.getBaseMP() + this.stats.core.GetIntelligenceMod();
		this.mana.max = value < 1 ? 1 : value;
		this.mana.current = this.mana.max;
	}

	public String toString()
	{
		return "\nName: " + this.name + '\n' + "Gender: " + this.gender + '\n' + "Race: " + this.race + '\n'
				+ "Class: " + classTitle() + "\n" + "Alignment: "
				+ (this.character_class.getAlignment() == null ? "unknown"
						: this.character_class.getAlignment().name)
				+ (isFallenPaladin()
						? "\nThe oath is broken. Any holy symbol you carry looks tarnished."
						: "")
				+ "\n" + "Age: " + this.race.age + "\n" + "Height: "
				+ this.race.getHeight(Settings.measurements) + "\n" + "Weight: "
				+ this.race.getWeight(Settings.measurements) + "\n" + "\n" + "Languages: " + this.race.languages
				+ "\n" + "HP: " + this.health.current + "\n" + "MP: " + this.mana.current + "\n" + "Level: "
				+ this.level + "\n" + "Experience: " + this.experience + "\n"
				+ Proficiencies.describe(className()) + "\n"
				+ (paladinResourcesText().isEmpty() ? "" : paladinResourcesText() + "\n")
				+ this.stats;
	}
}
