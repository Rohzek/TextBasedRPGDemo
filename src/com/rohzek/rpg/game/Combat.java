package com.rohzek.rpg.game;

import java.util.Iterator;
import java.util.Scanner;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.dice.Dice;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.WindowTitle;
import com.rohzek.rpg.util.savegame.Save;

@SuppressWarnings("rawtypes")
public class Combat
{
	Scanner scanner = null;
	Dice dice = null;
	Character character = null;
	Enemy enemy = null;

	public Combat(Character character)
	{
		this.scanner = RPGGame.scanner;
		this.dice = RPGGame.dice;
		this.character = character;
	}

	public void Encounter(Enemy enemy)
	{
		this.enemy = enemy;
		this.InitiativePhase();
		if (this.character.stats.core.initiative > enemy.stats.initiative)
		{
			this.PlayerStart();
		} else
		{
			this.EnemyStart();
		}

	}

	private void InitiativePhase()
	{
		Typewriter.Type("\nRolling for " + this.character.name + "'s initiative.");
		this.character.stats.core.initiative = this.character.stats.core.GetInitiative();
		Typewriter.Type("Got: " + this.character.stats.core.initiative + "\n");
		Typewriter.Type("Rolling for " + this.enemy.name + "'s initiative.");
		this.enemy.stats.initiative = this.enemy.stats.GetInitiative();
		Typewriter.Type("Got: " + this.enemy.stats.initiative + "\n");
		Typewriter.Type("\n\nPress Enter to start...");
		this.scanner.nextLine();
		RPGGame.clrscr();
	}

	private void PlayerStart()
	{
		this.UpdateTitleWindow();

		while (this.character.health.current > 0 && this.enemy.hp > 0)
		{
			this.PlayerTurn();
			if (this.enemy.hp > 0)
			{
				this.EnemyTurn();
				Typewriter.Type("\n\nPress Enter to continue...");
				this.scanner.nextLine();
				RPGGame.clrscr();
			}
		}

	}

	private void EnemyStart()
	{
		this.UpdateTitleWindow();

		while (this.enemy.hp > 0 && this.character.health.current > 0)
		{
			this.EnemyTurn();
			if (this.character.health.current > 0)
			{
				this.PlayerTurn();
				Typewriter.Type("\n\nPress Enter to continue...");
				this.scanner.nextLine();
				RPGGame.clrscr();
			}
		}

	}

	private void PlayerTurn()
	{
		this.UpdateTitleWindow();
		Typewriter.Type("\nWhat would you like to do?");
		Typewriter.Type("[Attack, Heal, Run]");
		String pi = this.scanner.nextLine().trim().toLowerCase();
		boolean temp = true;

		while (true)
		{
			while (temp)
			{
				if (!"attack".equals(pi) && !"heal".equals(pi) && !"run".equals(pi))
				{
					Typewriter.Type("\nInvalid action. Try again.");
					Typewriter.Type("What would you like to do?");
					Typewriter.Type("[Attack, Heal, Run]");
					pi = this.scanner.nextLine().trim().toLowerCase();
				} else
				{
					temp = false;
				}
			}

			if ("attack".equals(pi))
			{
				Typewriter.Type("\nRolling for attack.");
				int roll = this.character.stats.core.GetAttackRoll();
				Typewriter.Type("Got: " + roll);
				if (roll >= this.enemy.ac)
				{
					Typewriter.Type("\nAttacking " + this.enemy.name + " with " + Items.LONGSWORD);
					Typewriter.Type("Rolling for damage");
					roll = this.dice.Roll(Items.LONGSWORD.damage);
					Typewriter.Type("Hit " + this.enemy.name + " for " + roll + " damage");
					Enemy var10000 = this.enemy;
					var10000.hp -= roll;
					this.CheckEnemyHP();
				} else
				{
					Typewriter.Type("\nYou missed with " + Items.LONGSWORD.name);
				}
			}

			if ("heal".equals(pi))
			{
				this.character.health.Restore(this.dice.Roll(Items.LESSER_POTION_OF_HEALING.level.getValue()));
			}

			if ("run".equals(pi))
			{
				this.enemy.hp = 0;
				Save.Write(this.character, this.character.name + ".char");
			}

			return;
		}
	}

	private void EnemyTurn()
	{
		this.UpdateTitleWindow();
		EAction act = (EAction) this.enemy.actions.get(RPGGame.random.nextInt(this.enemy.actions.size()));
		Typewriter.Type("\n" + this.enemy.name + " readies to use " + act.name);
		Typewriter.Type("\nRolling for attack.");
		int roll = this.dice.Roll(act.hit);
		Typewriter.Type("Got: " + roll);
		if (roll >= this.character.ac)
		{
			Typewriter.Type("\n" + this.enemy.name + " attacks with " + act.name);
			this.character.health.Remove(roll);
			Typewriter.Type("Hits you for " + roll);
			this.CheckPlayerHP();
		} else
		{
			Typewriter.Type("\n" + this.enemy.name + " misses with " + act.name);
		}

	}

	private void CheckPlayerHP()
	{
		if (this.character.health.current < 1)
		{
			Typewriter.Type("\nYou have died.");
		} else
		{
			Typewriter.Type("\nYou have " + this.character.health.current + " HP left.");
		}

	}

	private void CheckEnemyHP()
	{
		if (this.enemy.hp < 1)
		{
			this.enemy.hp = 0;
			Typewriter.Type("\nEnemy has died.");
			this.character.GainEXP(this.enemy.xp);
			this.LootDrops();
			++this.character.battles;
			Save.Write(this.character, this.character.name + ".char");
		} else
		{
			Typewriter.Type("\nEnemy has " + this.enemy.hp + " HP left.");
		}

	}

	private void LootDrops()
	{
		Typewriter.Type("\nSearching enemy inventory.\n");
		this.enemy.RandomizeInventory();
		Iterator var2 = this.enemy.inventory.items.iterator();

		while (var2.hasNext())
		{
			Item item = (Item) var2.next();
			this.character.inventory.items.add(item.copy());
			Typewriter.Type("Found " + item.name);
		}

		Inventory var10000;
		if (this.enemy.inventory.platinum > 0)
		{
			var10000 = this.character.inventory;
			var10000.platinum += this.enemy.inventory.platinum;
			Typewriter.Type("Found " + this.enemy.inventory.platinum + " platinum!");
		}

		if (this.enemy.inventory.gold > 0)
		{
			var10000 = this.character.inventory;
			var10000.gold += this.enemy.inventory.gold;
			Typewriter.Type("Found " + this.enemy.inventory.gold + " gold!");
		}

		if (this.enemy.inventory.silver > 0)
		{
			var10000 = this.character.inventory;
			var10000.silver += this.enemy.inventory.silver;
			Typewriter.Type("Found " + this.enemy.inventory.silver + " silver!");
		}

		if (this.enemy.inventory.copper > 0)
		{
			var10000 = this.character.inventory;
			var10000.copper += this.enemy.inventory.copper;
			Typewriter.Type("Found " + this.enemy.inventory.copper + " copper!");
		}

		Typewriter.Type("\nPress Enter to continue...\n");
		this.scanner.nextLine();
	}

	private void UpdateTitleWindow()
	{
		WindowTitle.Set(this.character.name + " HP: " + this.character.health.current + "  " + this.enemy.name + " HP: "
				+ this.enemy.hp + "\n");
	}
}
