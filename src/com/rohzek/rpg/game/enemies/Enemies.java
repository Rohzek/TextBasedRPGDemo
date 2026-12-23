package com.rohzek.rpg.game.enemies;

import java.util.Arrays;
import java.util.List;

import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.character.alignment.Alignments;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.enemies.actions.EActions;

public class Enemies
{
	public static final Enemy KOBOLD;
	public static final Enemy GOBLIN;
	public static final Enemy HOBGOBLIN;
	public static final Enemy GNOLL;
	public static final Enemy MIMIC;
	public static final List<Enemy> ENEMIES;

	static
	{
		KOBOLD = new Enemy("Kobold", Enemy.EnemyType.KOBOLD, Alignments.LAWFUL_EVIL, "2d6-2", 12, 25, new int[]
		{ 7, 15, 9, 8, 7, 8 }, 30, new Inventory(), new EAction[]
		{ EActions.DAGGER, EActions.SLING });
		GOBLIN = new Enemy("Goblin", Enemy.EnemyType.GOBLINOID, Alignments.NEUTRAL_EVIL, "2d6", 15, 50, new int[]
		{ 8, 14, 10, 10, 8, 8 }, 30, new Inventory(), new EAction[]
		{ EActions.SCIMITAR, EActions.SHORT_BOW });
		HOBGOBLIN = new Enemy("Hobgoblin", Enemy.EnemyType.GOBLINOID, Alignments.LAWFUL_EVIL, "2d8+2", 18, 100,
				new int[]
				{ 13, 12, 12, 10, 10, 9 }, 30, new Inventory(), new EAction[]
				{ EActions.LONGSWORD, EActions.LONG_BOW });
		GNOLL = new Enemy("Gnoll", Enemy.EnemyType.GNOLL, Alignments.CHAOTIC_EVIL, "5d8", 15, 100, new int[]
		{ 14, 12, 11, 6, 10, 7 }, 30, new Inventory(), new EAction[]
		{ EActions.BITE, EActions.SPEAR, EActions.LONG_BOW });
		MIMIC = new Enemy("Treasure Chest", Enemy.EnemyType.SHAPECHANGER, Alignments.NEUTRAL_NEUTRAL, "9d8+18", 12, 450,
				new int[]
				{ 17, 12, 15, 5, 13, 8 }, 15, new Inventory(), new EAction[]
				{ EActions.BITE, EActions.PSEUDOPOD });
		// Attack bonuses for the d20-vs-AC roll (damage is the action
		// die). Tuned hard; see docs/BALANCE.md for the simulations.
		KOBOLD.attackBonus = 2;
		GOBLIN.attackBonus = 3;
		HOBGOBLIN.attackBonus = 3;
		GNOLL.attackBonus = 4;
		MIMIC.attackBonus = 4;
		ENEMIES = Arrays.asList(KOBOLD, GOBLIN, HOBGOBLIN, GNOLL, MIMIC);
	}
}
