package com.rohzek.rpg.game.npc;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.character.classes.Proficiencies;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Armor;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Shield;
import com.rohzek.rpg.game.items.Weapon;

/**
 * One NPC ruleset for town and dungeon alike (Erika: dungeon NPCs
 * follow the same class, skillset, and hidden rules as town NPCs).
 * Every NPC has a real class from the five player classes, a level,
 * stats, alignment, class-legal gear (rogues/monk: no shield; monk:
 * no armor, unarmored AC), exactly one weapon, and class abilities
 * in combat:
 * <ul>
 * <li>Barbarian: rage at half HP (+2 damage, incoming weapon damage
 * halved) for the rest of the fight.</li>
 * <li>Fighter: Second Wind once per fight at half HP (1d10+level).</li>
 * <li>Monk: unarmored AC 10+Dex+Wis; Flurry of Blows once per fight
 * (an extra unarmed strike after a landed hit).</li>
 * <li>Paladin: Lay on Hands pool 5 x level and Divine Smite uses on
 * the player table (L2:2, L3-4:3, L5+:4 + 2 greater); AI spends at
 * most one smite and 10 pool per fight, remainders persist. Fallen
 * paladins (not Lawful Good/Neutral) smite necrotic.</li>
 * <li>Rogue: sneak attack on first landed hit, dice scale with
 * level (1d6, 2d6 at 3, 3d6 at 5).</li>
 * </ul>
 * Town NPCs are the persistent special case (fixed sheets in
 * TownNpc, town.json); dungeon NPCs are generated per floor and
 * persist in the .run save for that run.
 */
public class NpcSheet
{
	public String name;
	public String race;
	public String className;
	public int level;
	public int maxHp;
	public int xp;
	public String weaponName;
	public List<String> armorNames = new ArrayList<>();
	public String shieldName;
	public List<String> carriedNames = new ArrayList<>();
	/** STR DEX CON INT WIS CHA */
	public int[] stats = new int[6];
	public String alignment;
	public int stealDc;
	public String blurb = "";

	public static final String[] CLASSES = { "Barbarian", "Bard", "Cleric", "Druid", "Fighter",
			"Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard" };
	private static final String[] RACES =
	{ "Human", "Half-Elf", "Dwarf", "Elf", "Halfling", "Half-Orc", "Gnome", "Tiefling" };
	private static final String[] ALIGNMENTS =
	{ "Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral",
			"Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil" };
	private static final String[] NAMES =
	{ "Bram", "Sella", "Tomas", "Ivy", "Corin", "Maren", "Joss", "Alba", "Fenwick", "Odette",
			"Rurik", "Tamsin", "Hollis", "Petra", "Silas", "Wren" };

	/** Seeded dungeon NPC: class uniform over the five, level scales with floor. */
	public static NpcSheet generate(int floor, Random random)
	{
		NpcSheet sheet = new NpcSheet();
		sheet.name = NAMES[random.nextInt(NAMES.length)];
		sheet.race = RACES[random.nextInt(RACES.length)];
		sheet.className = CLASSES[random.nextInt(CLASSES.length)];
		sheet.level = Math.min(8, Math.max(1, floor + random.nextInt(3)));
		sheet.alignment = ALIGNMENTS[random.nextInt(ALIGNMENTS.length)];
		// Standard array, primary/secondary by class, rest shuffled.
		int[] array = { 15, 14, 13, 12, 10, 8 };
		int primary = switch (sheet.className)
		{
		case "Rogue", "Monk", "Ranger" -> 1;
		case "Wizard" -> 3;
		case "Cleric", "Druid" -> 4;
		case "Bard", "Sorcerer", "Warlock" -> 5;
		default -> 0;
		};
		int secondary = switch (sheet.className)
		{
		case "Monk", "Ranger" -> 4;
		case "Paladin" -> 5;
		case "Wizard", "Sorcerer", "Warlock", "Bard" -> 1;
		default -> 2;
		};
		List<Integer> rest = new ArrayList<>(List.of(0, 1, 2, 3, 4, 5));
		rest.remove(Integer.valueOf(primary));
		rest.remove(Integer.valueOf(secondary));
		sheet.stats[primary] = array[0] + Math.min(2, floor - 1);
		sheet.stats[secondary] = array[1];
		for (int i = 0; i < rest.size(); i++)
		{
			sheet.stats[rest.get(i)] = array[2 + i];
		}
		if (sheet.className.equals("Monk"))
		{
			sheet.stats[1] = Math.max(sheet.stats[1], 15);
			sheet.stats[4] = Math.max(sheet.stats[4], 14);
		}
		int conMod = mod(sheet.stats[2]);
		int hitDie = switch (sheet.className)
		{
		case "Barbarian" -> 12;
		case "Fighter", "Paladin", "Ranger" -> 10;
		case "Sorcerer", "Wizard" -> 6;
		default -> 8;
		};
		sheet.maxHp = hitDie + conMod + (sheet.level - 1) * (hitDie / 2 + 1 + conMod);
		sheet.xp = 25 * sheet.level + 10 * floor;
		gearFor(sheet, floor, random);
		sheet.stealDc = 11 + mod(sheet.stats[1]) + sheet.level / 2;
		return sheet;
	}

	private static void gearFor(NpcSheet sheet, int floor, Random random)
	{
		boolean deep = floor >= 3;
		boolean mid = floor >= 2;
		switch (sheet.className)
		{
		case "Barbarian" ->
		{
			sheet.weaponName = deep ? "Greatsword+1" : "Greatsword";
			sheet.armorNames = new ArrayList<>(List.of(
					mid ? "Studded Leather Breastplate" : "Leather Breastplate",
					"Leather Greaves"));
			// Two-handed weapon: no shield, by choice not restriction.
		}
		case "Fighter" ->
		{
			sheet.weaponName = deep ? "Longsword+1" : "Longsword";
			sheet.armorNames = new ArrayList<>(List.of(
					deep ? "Iron Breastplate" : mid ? "Studded Leather Breastplate"
							: "Leather Breastplate",
					deep ? "Iron Greaves" : "Leather Greaves"));
			sheet.shieldName = deep ? "Leather Kite Shield" : "Leather Heater Shield";
		}
		case "Monk" ->
		{
			sheet.weaponName = random.nextBoolean() ? "Quarterstaff" : "Shortsword";
			if (deep && sheet.weaponName.equals("Quarterstaff"))
			{
				sheet.weaponName = "Quarterstaff+1";
			}
			// No armor, no shield: unarmored defense is the armor.
		}
		case "Paladin" ->
		{
			sheet.weaponName = deep ? "Longsword+1" : "Longsword";
			sheet.armorNames = new ArrayList<>(List.of(
					deep ? "Iron Breastplate" : mid ? "Studded Leather Breastplate"
							: "Leather Breastplate",
					deep ? "Iron Greaves" : "Leather Greaves"));
			sheet.shieldName = deep ? "Leather Kite Shield" : "Leather Heater Shield";
			sheet.carriedNames.add("Holy Symbol");
		}
		case "Bard" ->
		{
			sheet.weaponName = deep ? "Shortsword+1" : "Shortsword";
			sheet.armorNames = new ArrayList<>(List.of("Leather Breastplate", "Leather Boots"));
		}
		case "Cleric" ->
		{
			sheet.weaponName = deep ? "Mace+1" : "Mace";
			sheet.armorNames = new ArrayList<>(List.of(
					mid ? "Studded Leather Breastplate" : "Leather Breastplate",
					"Leather Greaves"));
			sheet.shieldName = "Leather Heater Shield";
			sheet.carriedNames.add("Holy Symbol");
		}
		case "Druid" ->
		{
			sheet.weaponName = "Quarterstaff";
			sheet.armorNames = new ArrayList<>(List.of("Leather Breastplate", "Leather Greaves"));
			sheet.shieldName = "Wooden Buckler"; // non-metal
		}
		case "Ranger" ->
		{
			sheet.weaponName = deep ? "Longsword+1" : "Longsword";
			sheet.armorNames = new ArrayList<>(List.of(
					mid ? "Studded Leather Breastplate" : "Leather Breastplate",
					"Leather Greaves", "Leather Boots"));
		}
		case "Sorcerer", "Wizard" ->
		{
			sheet.weaponName = "Quarterstaff";
			// No armor, no shield.
			sheet.carriedNames.add(sheet.className.equals("Wizard") ? "Spellbook" : "Arcane Focus");
		}
		case "Warlock" ->
		{
			sheet.weaponName = "Dagger";
			sheet.armorNames = new ArrayList<>(List.of("Leather Breastplate"));
			sheet.carriedNames.add("Arcane Focus");
		}
		default -> // Rogue: light armor, never a shield.
		{
			sheet.weaponName = deep ? "Shortsword+1" : "Shortsword";
			sheet.armorNames = new ArrayList<>(List.of(
					mid ? "Studded Leather Breastplate" : "Leather Breastplate",
					mid ? "Studded Leather Greaves" : "Leather Greaves",
					"Leather Boots"));
		}
		}
		sheet.carriedNames.add(mid ? "Small Potion of Healing" : "Lesser Potion of Healing");
	}

	public static int mod(int stat)
	{
		return Math.floorDiv(stat - 10, 2);
	}

	public boolean isFallenPaladin()
	{
		return className.equals("Paladin") && !alignment.equals("Lawful Good")
				&& !alignment.equals("Lawful Neutral");
	}

	public String classTitle()
	{
		return isFallenPaladin() ? "Fallen Paladin (Oathbreaker)" : className;
	}

	public Weapon weapon()
	{
		return (Weapon) Items.byName(weaponName);
	}

	public List<Armor> armorPieces()
	{
		List<Armor> pieces = new ArrayList<>();
		for (String name : armorNames)
		{
			pieces.add((Armor) Items.byName(name));
		}
		return pieces;
	}

	public Shield shield()
	{
		return shieldName == null ? null : (Shield) Items.byName(shieldName);
	}

	public List<String> gearNames()
	{
		List<String> gear = new ArrayList<>();
		gear.add(weaponName);
		gear.addAll(armorNames);
		if (shieldName != null)
		{
			gear.add(shieldName);
		}
		gear.addAll(carriedNames);
		return gear;
	}

	/** Every worn/wielded piece passes the same proficiency gate as players. */
	public boolean gearIsClassLegal()
	{
		for (String name : gearNames())
		{
			Item item = Items.byName(name);
			if (item == null || !Proficiencies.canEquip(className, item))
			{
				return false;
			}
		}
		return true;
	}

	public int proficiency()
	{
		return (int) Math.floor(2.0 + 0.25 * (level - 2));
	}

	public int abilityMod()
	{
		return switch (className)
		{
		case "Rogue", "Monk", "Ranger", "Bard" -> mod(stats[1]);
		case "Wizard" -> mod(stats[3]);
		case "Cleric", "Druid" -> mod(stats[4]);
		case "Sorcerer", "Warlock" -> mod(stats[5]);
		default -> mod(stats[0]);
		};
	}

	public int attackBonus()
	{
		return proficiency() + abilityMod();
	}

	public int ac()
	{
		if (className.equals("Monk") && armorNames.isEmpty() && shieldName == null)
		{
			return 10 + mod(stats[1]) + mod(stats[4]);
		}
		return 10 + mod(stats[1]) + Inventory.armorClassBonusOf(armorPieces(), shield());
	}

	public int layOnHandsMax()
	{
		return className.equals("Paladin") ? 5 * level : 0;
	}

	public int smiteMax()
	{
		if (!className.equals("Paladin") || level < 2)
		{
			return 0;
		}
		return level >= 5 ? 4 : level >= 3 ? 3 : 2;
	}

	public int greaterSmiteMax()
	{
		return className.equals("Paladin") && level >= 5 ? 2 : 0;
	}

	public String sneakDice()
	{
		return level >= 5 ? "3d6" : level >= 3 ? "2d6" : "1d6";
	}

	public String abilitiesText()
	{
		return switch (className)
		{
		case "Barbarian" -> "Rage: at half HP, +2 damage and weapon damage against them is halved.";
		case "Fighter" -> "Second Wind: once per fight at half HP, heals 1d10+" + level + ".";
		case "Monk" -> "Unarmored defense (AC 10+Dex+Wis). Flurry of Blows: one extra strike per fight.";
		case "Paladin" -> "Lay on Hands pool " + layOnHandsMax() + "; Divine Smite x" + smiteMax()
				+ (greaterSmiteMax() > 0 ? " (+" + greaterSmiteMax() + " greater)" : "")
				+ (level < 2 ? " (smite from level 2)" : "")
				+ (isFallenPaladin() ? ", necrotic -- the oath is broken." : ", radiant.");
		case "Bard" -> "Spellcasting (Cha) + Vicious Mockery; inspiration-flavored taunts.";
		case "Cleric" -> "Spellcasting (Wis); Sacred Flame, Cure Wounds, Channel Divinity.";
		case "Druid" -> "Spellcasting (Wis); Produce Flame, Cure Wounds, Wild Shape flavor.";
		case "Ranger" -> "Half-caster (Wis) from level 2; Hunter's Mark, tracking.";
		case "Sorcerer" -> "Spellcasting (Cha); Fire Bolt, sorcery points.";
		case "Warlock" -> "Pact magic (Cha); Eldritch Blast, Hex.";
		case "Wizard" -> "Spellcasting (Int); Fire Bolt, Magic Missile, spellbook.";
		default -> "Sneak attack: first landed hit each fight deals +" + sneakDice() + ".";
		};
	}

	public String sheet(int currentHp, int opinion)
	{
		String[] labels = { "STR", "DEX", "CON", "INT", "WIS", "CHA" };
		StringBuilder sheet = new StringBuilder();
		sheet.append(name).append(" -- level ").append(level).append(' ').append(race).append(' ')
				.append(classTitle()).append(", ").append(alignment).append('\n');
		sheet.append("HP ").append(currentHp).append('/').append(maxHp).append("  AC ").append(ac())
				.append("  Attack +").append(attackBonus()).append("  Damage ")
				.append(weapon().damage).append(abilityMod() >= 0 ? "+" : "").append(abilityMod())
				.append('\n');
		for (int i = 0; i < labels.length; i++)
		{
			if (i > 0)
			{
				sheet.append("  ");
			}
			sheet.append(labels[i]).append(' ').append(stats[i]);
		}
		sheet.append("\nWearing: ").append(String.join(", ", gearNames()));
		if (shieldName == null && className.equals("Rogue"))
		{
			sheet.append(" (no shield -- rogues don't use them)");
		}
		if (className.equals("Monk"))
		{
			sheet.append(" (no armor or shield -- monks don't use them)");
		}
		sheet.append("\n").append(Proficiencies.describe(className));
		sheet.append("\n").append(abilitiesText());
		sheet.append("\nOpinion of you: ").append(opinionLabel(opinion));
		if (!blurb.isBlank())
		{
			sheet.append("\n").append(blurb);
		}
		return sheet.toString();
	}

	public static String opinionLabel(int opinion)
	{
		if (opinion >= 30)
		{
			return "grateful (" + opinion + ")";
		}
		if (opinion >= 10)
		{
			return "warm (" + opinion + ")";
		}
		if (opinion > -10)
		{
			return "neutral (" + opinion + ")";
		}
		if (opinion > -30)
		{
			return "cold (" + opinion + ")";
		}
		return "hostile (" + opinion + ")";
	}

	/**
	 * Combat opponent from this sheet. Fixed loot: death is handled by
	 * the caller putting gear/purse into the room/tile loot pool, so
	 * defusing or fleeing duplicates nothing.
	 */
	public Enemy toEnemy(int currentHp, int layPool, int smites, int greaterSmites,
			boolean secondWindUsed)
	{
		Weapon weapon = weapon();
		EAction action = new EAction(weapon.name, weapon.damage,
				EAction.ActionType.MELEE_WEAPON_ATTACK, weapon.type, 5, 1);
		Enemy enemy = new Enemy(name, Enemy.EnemyType.HUMANOID, null, "1d1", ac(), xp,
				new Core(stats[0], stats[1], stats[2], stats[3], stats[4], stats[5]), 30,
				new Inventory(), List.of(action));
		enemy.hp = Math.max(1, currentHp);
		enemy.maxHp = maxHp;
		enemy.attackBonus = attackBonus();
		enemy.damageBonus = abilityMod();
		enemy.fixedLoot = true;
		enemy.npcClass = className;
		switch (className)
		{
		case "Rogue" -> enemy.sneakAttackDice = sneakDice();
		case "Paladin" ->
		{
			enemy.smiteDice = "2d8";
			enemy.smitesLeft = smites;
			enemy.greaterSmitesLeft = greaterSmites;
			enemy.smiteNecrotic = isFallenPaladin();
			enemy.layOnHandsPool = layPool;
		}
		case "Barbarian" -> enemy.canRage = true;
		case "Fighter" ->
		{
			enemy.secondWindDice = "1d10+" + level;
			enemy.secondWindUsed = secondWindUsed;
		}
		case "Monk" -> enemy.canFlurry = true;
		case "Bard", "Cleric", "Druid", "Ranger", "Sorcerer", "Warlock", "Wizard" ->
		{
			java.util.List<String> known = com.rohzek.rpg.game.magic.Spells.startingKnown(className);
			enemy.knownSpells = new ArrayList<>(known);
			enemy.spellAttackBonus = proficiency() + abilityMod();
			enemy.spellUses = level >= 3 ? 3 : 2;
			for (String spellName : known)
			{
				com.rohzek.rpg.game.magic.Spells.Spell spell =
						com.rohzek.rpg.game.magic.Spells.byName(spellName);
				if (spell != null && spell.level() == 0
						&& spell.kind() == com.rohzek.rpg.game.magic.Spells.Kind.DAMAGE)
				{
					enemy.cantripName = spell.name();
					enemy.cantripDice = spell.name().equals("Eldritch Blast") && level >= 5
							? "2d10" : spell.dice();
				}
				if (spell != null
						&& spell.kind() == com.rohzek.rpg.game.magic.Spells.Kind.HEAL)
				{
					enemy.healSpellDice = spell.dice();
				}
			}
		}
		default ->
		{
		}
		}
		return enemy;
	}
}
