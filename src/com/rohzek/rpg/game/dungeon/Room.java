package com.rohzek.rpg.game.dungeon;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

import com.rohzek.rpg.game.character.Coins;

/**
 * One dungeon room: grid position, exits, contents, and the state that
 * changes as the player explores (visited, searched, looted, enemy
 * alive). Everything here is plain data so a run save is just JSON and
 * the TypeScript port can mirror the shape exactly.
 *
 * Enemy state is stored denormalized (name, AC, XP, action hit dice,
 * preset loot) so a fled-from enemy keeps its wounds and a boss keeps
 * its guaranteed loot across save/load.
 */
public class Room
{
	public enum Kind
	{
		START, BOSS, COMBAT, EMPTY, LOOT, HIDDEN, FEATURE, NPC
	}

	public int id;
	public int x;
	public int y;
	public EnumSet<Direction> exits = EnumSet.noneOf(Direction.class);
	public Kind kind = Kind.EMPTY;
	/** Feature key for FEATURE rooms ("cracked wall", "chest", ...), else null. */
	public String feature;
	/** Seeded template description; stable on revisit and after reload. */
	public String description = "";
	/** Extra seeded detail shown only by "look around". */
	public String lookDescription = "";

	// Enemy (COMBAT, BOSS, or a mimic hiding in a chest feature).
	public String enemyName;
	public String enemyBaseName;
	public boolean boss;
	public boolean mimic;
	public int enemyHp;
	public int enemyMaxHp;
	public int enemyAc;
	public int enemyXp;
	public int enemyAttackBonus;
	/** "ActionName|hitDice" entries, already floor-scaled. */
	public List<String> enemyActions = new ArrayList<>();
	public List<String> enemyLootItems = new ArrayList<>();
	/** Exact coins the enemy carries; never condensed. */
	public Coins enemyLootCoins = new Coins();

	// Loot lying in the open vs. hidden until searched/interacted.
	public List<String> lootItems = new ArrayList<>();
	/** Exact loose coins in the open / hidden; never condensed. */
	public Coins lootCoins = new Coins();
	public List<String> hiddenItems = new ArrayList<>();
	public Coins hiddenCoins = new Coins();

	// NPC (kind NPC): display name and flavor key.
	public String npcName;
	public String npcKind;

	// Exploration state.
	public boolean visited;
	public boolean searched;
	public boolean featureResolved;
	public boolean npcTalked;

	public Room(int id, int x, int y)
	{
		this.id = id;
		this.x = x;
		this.y = y;
	}

	public boolean hasLiveEnemy()
	{
		return this.enemyName != null && this.enemyHp > 0;
	}

	public boolean isDeadEnd()
	{
		return this.exits.size() == 1 && this.kind != Kind.START && this.kind != Kind.BOSS;
	}

	public String toString()
	{
		return "Room " + this.id + " (" + this.x + "," + this.y + ") " + this.kind + " exits=" + this.exits;
	}
}
