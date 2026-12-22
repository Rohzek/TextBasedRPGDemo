package com.rohzek.rpg.game;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Turn-based combat encounters. Narration and prompts go through
 * {@link Typewriter} / {@link GameIO} so a web front end can present the
 * same fight. Returns false from {@link #Encounter} if input ended.
 */
public class Combat
{
	private final GameIO io;
	Character character;
	Enemy enemy;

	public Combat(GameIO io, Character character)
	{
		this.io = io;
		this.character = character;
	}

	public boolean Encounter(Enemy enemy)
	{
		this.enemy = enemy;
		if (!InitiativePhase())
		{
			return false;
		}
		if (this.character.stats.core.initiative > enemy.stats.initiative)
		{
			return PlayerStart();
		} else
		{
			return EnemyStart();
		}
	}

	private boolean InitiativePhase()
	{
		Typewriter.Type("\nRolling for " + this.character.name + "'s initiative.");
		this.character.stats.core.initiative = this.character.stats.core.GetInitiative();
		Typewriter.Type("Got: " + this.character.stats.core.initiative + "\n");
		Typewriter.Type("Rolling for " + this.enemy.name + "'s initiative.");
		this.enemy.stats.initiative = this.enemy.stats.GetInitiative();
		Typewriter.Type("Got: " + this.enemy.stats.initiative + "\n");
		Typewriter.Type("\n\nPress Enter to start...");
		if (io.readLine() == null)
		{
			return false;
		}
		RPGGame.clrscr();
		return true;
	}

	private boolean PlayerStart()
	{
		UpdateTitleWindow();

		while (this.character.health.current > 0 && this.enemy.hp > 0)
		{
			if (!PlayerTurn())
			{
				return false;
			}
			if (this.enemy.hp > 0)
			{
				EnemyTurn();
				Typewriter.Type("\n\nPress Enter to continue...");
				if (io.readLine() == null)
				{
					return false;
				}
				RPGGame.clrscr();
			}
		}
		return true;
	}

	private boolean EnemyStart()
	{
		UpdateTitleWindow();

		while (this.enemy.hp > 0 && this.character.health.current > 0)
		{
			EnemyTurn();
			if (this.character.health.current > 0)
			{
				if (!PlayerTurn())
				{
					return false;
				}
				Typewriter.Type("\n\nPress Enter to continue...");
				if (io.readLine() == null)
				{
					return false;
				}
				RPGGame.clrscr();
			}
		}
		return true;
	}

	private boolean PlayerTurn()
	{
		UpdateTitleWindow();
		Typewriter.Type("\nWhat would you like to do?");
		Typewriter.Type("[Attack, Heal, Run]");
		String playerInput = io.readLine();
		if (playerInput == null)
		{
			return false;
		}
		playerInput = playerInput.trim().toLowerCase();

		while (!playerInput.equals("attack") && !playerInput.equals("heal") && !playerInput.equals("run"))
		{
			Typewriter.Type("\nInvalid action. Try again.");
			Typewriter.Type("What would you like to do?");
			Typewriter.Type("[Attack, Heal, Run]");
			playerInput = io.readLine();
			if (playerInput == null)
			{
				return false;
			}
			playerInput = playerInput.trim().toLowerCase();
		}

		if (playerInput.equals("attack"))
		{
			Typewriter.Type("\nRolling for attack.");
			int roll = this.character.stats.core.GetAttackRoll();
			Typewriter.Type("Got: " + roll);
			if (roll >= this.enemy.ac)
			{
				Typewriter.Type("\nAttacking " + this.enemy.name + " with " + Items.LONGSWORD);
				Typewriter.Type("Rolling for damage");
				roll = Rng.roll(Items.LONGSWORD.damage);
				Typewriter.Type("Hit " + this.enemy.name + " for " + roll + " damage");
				this.enemy.hp -= roll;
				CheckEnemyHP();
			} else
			{
				Typewriter.Type("\nYou missed with " + Items.LONGSWORD.name);
			}
		}

		if (playerInput.equals("heal"))
		{
			this.character.health.Restore(Rng.roll(Items.LESSER_POTION_OF_HEALING.level.getValue()));
		}

		if (playerInput.equals("run"))
		{
			this.enemy.hp = 0;
			Save.Write(this.character, this.character.name + ".char");
		}

		return true;
	}

	private void EnemyTurn()
	{
		UpdateTitleWindow();
		EAction act = this.enemy.actions.get(Rng.nextInt(this.enemy.actions.size()));
		Typewriter.Type("\n" + this.enemy.name + " readies to use " + act.name);
		Typewriter.Type("\nRolling for attack.");
		int roll = Rng.roll(act.hit);
		Typewriter.Type("Got: " + roll);
		if (roll >= this.character.ac)
		{
			Typewriter.Type("\n" + this.enemy.name + " attacks with " + act.name);
			this.character.health.Remove(roll);
			Typewriter.Type("Hits you for " + roll);
			CheckPlayerHP();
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
			LootDrops();
			this.character.battles++;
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
		for (Item item : this.enemy.inventory.items)
		{
			this.character.inventory.items.add(item.copy());
			Typewriter.Type("Found " + item.name);
		}

		if (this.enemy.inventory.platinum > 0)
		{
			this.character.inventory.platinum += this.enemy.inventory.platinum;
			Typewriter.Type("Found " + this.enemy.inventory.platinum + " platinum!");
		}

		if (this.enemy.inventory.gold > 0)
		{
			this.character.inventory.gold += this.enemy.inventory.gold;
			Typewriter.Type("Found " + this.enemy.inventory.gold + " gold!");
		}

		if (this.enemy.inventory.silver > 0)
		{
			this.character.inventory.silver += this.enemy.inventory.silver;
			Typewriter.Type("Found " + this.enemy.inventory.silver + " silver!");
		}

		if (this.enemy.inventory.copper > 0)
		{
			this.character.inventory.copper += this.enemy.inventory.copper;
			Typewriter.Type("Found " + this.enemy.inventory.copper + " copper!");
		}

		Typewriter.Type("\nPress Enter to continue...\n");
		io.readLine();
	}

	private void UpdateTitleWindow()
	{
		io.setTitle(this.character.name + " HP: " + this.character.health.current + "  " + this.enemy.name + " HP: "
				+ this.enemy.hp + "\n");
	}
}
