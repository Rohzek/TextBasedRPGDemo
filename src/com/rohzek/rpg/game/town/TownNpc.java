package com.rohzek.rpg.game.town;

import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Weapon;

/**
 * The three people who ARE the town. Each has a real character sheet
 * (race, class, level, stats, HP, AC, one weapon -- the same
 * one-weapon rule as dungeon enemies) because a player can try to
 * steal from them, attack them, talk them down, or kill them.
 *
 * They are named for people Erika knows; keep them playful and
 * capable, never mocking. Their dialogue (see {@link TownDialogue})
 * has a tongue-in-cheek fourth-wall energy: they clearly know it's
 * the same player behind every new character, but they only ever
 * address the character by the character's own name.
 */
public enum TownNpc
{
	ROSE("Rose", "the Merchant", "Half-Elf", "Rogue", 5, 38, 15, 5, 200, "Shortsword",
			new int[] { 12, 17, 13, 14, 15, 16 }, 14,
			"Rose keeps the only shop for miles and prices like she knows it. "
					+ "Her stock is finite, her memory is not."),
	ELIOR("Elior", "the Banker", "Dwarf", "Fighter", 6, 55, 17, 6, 250, "Mace",
			new int[] { 16, 11, 17, 15, 14, 12 }, 13,
			"Elior counts coins the way other people breathe. The vault behind "
					+ "him holds whatever the town has trusted him with."),
	ERIKA("Erika", "the Innkeeper", "Human", "Barbarian", 5, 60, 14, 6, 250, "Quarterstaff",
			new int[] { 17, 13, 16, 12, 14, 15 }, 12,
			"Erika runs the inn, remembers every guest, and has heard every "
					+ "excuse for why the last one never came back.");

	public final String name;
	public final String title;
	public final String race;
	public final String characterClass;
	public final int level;
	public final int maxHp;
	public final int ac;
	public final int attackBonus;
	public final int xp;
	public final String weaponName;
	/** Strength, Dexterity, Constitution, Intelligence, Wisdom, Charisma. */
	public final int[] stats;
	/** Base difficulty of stealing from them, before opinion. */
	public final int stealDc;
	public final String blurb;

	TownNpc(String name, String title, String race, String characterClass, int level, int maxHp,
			int ac, int attackBonus, int xp, String weaponName, int[] stats, int stealDc, String blurb)
	{
		this.name = name;
		this.title = title;
		this.race = race;
		this.characterClass = characterClass;
		this.level = level;
		this.maxHp = maxHp;
		this.ac = ac;
		this.attackBonus = attackBonus;
		this.xp = xp;
		this.weaponName = weaponName;
		this.stats = stats;
		this.stealDc = stealDc;
		this.blurb = blurb;
	}

	public String fullName()
	{
		return name + " " + title;
	}

	public Weapon weapon()
	{
		return (Weapon) Items.byName(weaponName);
	}

	/** Their character sheet, as shown by talk/examine. */
	public String sheet(int currentHp, int opinion)
	{
		String[] labels = { "STR", "DEX", "CON", "INT", "WIS", "CHA" };
		StringBuilder sheet = new StringBuilder();
		sheet.append(fullName()).append(" -- level ").append(level).append(' ').append(race)
				.append(' ').append(characterClass).append('\n');
		sheet.append("HP ").append(currentHp).append('/').append(maxHp).append("  AC ").append(ac)
				.append("  Weapon: ").append(weaponName).append(" (").append(weapon().damage)
				.append(")\n");
		for (int i = 0; i < labels.length; i++)
		{
			if (i > 0)
			{
				sheet.append("  ");
			}
			sheet.append(labels[i]).append(' ').append(stats[i]);
		}
		sheet.append("\nOpinion of you: ").append(Town.opinionLabel(opinion));
		sheet.append("\n").append(blurb);
		return sheet.toString();
	}

	/**
	 * Build the combat opponent for this NPC at their current HP.
	 * Fixed loot: combat itself drops nothing random -- whatever they
	 * carry (and whatever their store holds) is looted by the town
	 * code if they die, so a defused or fled fight duplicates nothing.
	 */
	public Enemy toEnemy(int currentHp)
	{
		Weapon weapon = weapon();
		EAction action = new EAction(weapon.name, weapon.damage,
				EAction.ActionType.MELEE_WEAPON_ATTACK, weapon.type, 5, 1);
		Enemy enemy = new Enemy(name, Enemy.EnemyType.HUMANOID, null, "1d1", ac, xp,
				new Core(stats[0], stats[1], stats[2], stats[3], stats[4], stats[5]), 30,
				new com.rohzek.rpg.game.character.Inventory(), java.util.List.of(action));
		enemy.hp = Math.max(1, currentHp);
		enemy.attackBonus = attackBonus;
		enemy.fixedLoot = true;
		return enemy;
	}

	public static TownNpc byName(String text)
	{
		String wanted = text == null ? "" : text.trim().toLowerCase();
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
