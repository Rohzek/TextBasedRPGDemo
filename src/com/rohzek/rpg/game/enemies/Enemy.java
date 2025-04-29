package com.rohzek.rpg.game.enemies;

import java.util.Arrays;
import java.util.List;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;

public class Enemy
{
	public String name = "";
	public Enemy.EnemyType type;
	Alignment alignment;
	public int hp = 0;
	public String hitDie = "";
	public int ac = 0;
	public int xp = 0;
	public Core stats;
	public int speed = 30;
	public List<EAction> actions;
	public Inventory inventory;

	public Enemy(String name, Enemy.EnemyType type, Alignment alignment, String hp, int ac, int xp, int[] stats,
			int speed, Inventory inventory, EAction[] actions)
	{
		this.name = name;
		this.type = type;
		this.alignment = alignment;

		for (this.hitDie = hp; this.hp < 1; this.hp = RPGGame.dice.Roll(this.hitDie))
		{
		}

		this.ac = ac;
		this.xp = xp;
		this.stats = new Core(stats);
		this.speed = speed;
		this.inventory = inventory;
		this.actions = Arrays.asList(actions);
	}

	public Enemy(String name, Enemy.EnemyType type, Alignment alignment, String hp, int ac, int xp, Core stats,
			int speed, Inventory inventory, List<EAction> actions)
	{
		this.name = name;
		this.type = type;
		this.alignment = alignment;

		for (this.hitDie = hp; this.hp < 1; this.hp = RPGGame.dice.Roll(this.hitDie))
		{
		}

		this.ac = ac;
		this.xp = xp;
		this.stats = stats;
		this.speed = speed;
		this.actions = actions;
		this.inventory = inventory;
		this.actions = actions;
	}

	public Enemy copy()
	{
		return new Enemy(this.name, this.type, this.alignment, this.hitDie, this.ac, this.xp, this.stats.copy(),
				this.speed, this.inventory.copy(), this.actions);
	}

	public void RandomizeInventory()
	{
		if (this.name.toLowerCase().equals("treasure chest"))
		{
			this.inventory.platinum = RPGGame.random.nextInt(1);
			this.inventory.gold = RPGGame.random.nextInt(10);
			this.inventory.silver = RPGGame.random.nextInt(200);
			this.inventory.copper = RPGGame.random.nextInt(300);
			this.inventory.items.add((Item) Items.ITEMS.get(RPGGame.random.nextInt(Items.ITEMS.size())));
		}

		if (this.name.toLowerCase().equals("hobgoblin") || this.name.toLowerCase().equals("gnoll"))
		{
			this.inventory.gold = RPGGame.random.nextInt(1);
			this.inventory.silver = RPGGame.random.nextInt(200);
			this.inventory.copper = RPGGame.random.nextInt(300);
			this.inventory.items.add((Item) Items.ITEMS.get(RPGGame.random.nextInt(Items.ITEMS.size())));
		}

		if (this.name.toLowerCase().equals("kobold") || this.name.toLowerCase().equals("goblin"))
		{
			this.inventory.silver = RPGGame.random.nextInt(50);
			this.inventory.copper = RPGGame.random.nextInt(100);
		}

		int r = RPGGame.random.nextInt(100);
		if (r < 50)
		{
			this.inventory.items.add(Items.LESSER_POTION_OF_HEALING);
		}

		if (r > 50)
		{
			this.inventory.items.add(Items.LESSER_POTION_OF_HEALING);
		}

	}

	public String toString()
	{
		return this.name;
	}

	public static enum EnemyType
	{
		SHAPECHANGER, GOBLINOID, KOBOLD, GNOLL;
	}
}
