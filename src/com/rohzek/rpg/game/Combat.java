package com.rohzek.rpg.game;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.ItemPotion;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Weapon;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Turn-based combat encounters. The mechanics are the original tested
 * ones -- same initiative, same attack roll against AC, same enemy hit
 * dice rolled against the character's AC for damage, same narration.
 * What changed for the dungeon is only the wiring: attacks use the
 * equipped weapon instead of a hardcoded longsword, AC comes from
 * equipped armor/shield, Heal consumes a real potion, fleeing leaves
 * the enemy alive, and {@link #Encounter} reports an {@link Outcome}
 * so exploration can react (victory, defeat/permadeath, fled, EOF).
 *
 * In combat-test mode ({@code --combat-test}) the old behavior is kept:
 * test loadout longsword, endless lesser-potion healing, save on victory
 * and on run, so the tested loop still exists exactly as before.
 */
public class Combat
{
	public enum Outcome
	{
		VICTORY, DEFEAT, FLED, INPUT_ENDED
	}

	private final GameIO io;
	private final boolean combatTestMode;
	Character character;
	Enemy enemy;
	private boolean fled;

	public Combat(GameIO io, Character character)
	{
		this(io, character, false);
	}

	public Combat(GameIO io, Character character, boolean combatTestMode)
	{
		this.io = io;
		this.character = character;
		this.combatTestMode = combatTestMode;
	}

	public Outcome Encounter(Enemy enemy)
	{
		this.enemy = enemy;
		this.fled = false;
		if (!combatTestMode)
		{
			this.character.recalculateAC();
		}
		if (!InitiativePhase())
		{
			return Outcome.INPUT_ENDED;
		}
		Outcome outcome = this.character.stats.core.initiative > enemy.stats.initiative ? PlayerStart()
				: EnemyStart();
		if (outcome != null)
		{
			return outcome;
		}
		if (this.fled)
		{
			return Outcome.FLED;
		}
		return this.character.health.current < 1 ? Outcome.DEFEAT : Outcome.VICTORY;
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

	/** Returns INPUT_ENDED, or null when the fight resolved normally. */
	private Outcome PlayerStart()
	{
		UpdateTitleWindow();

		while (this.character.health.current > 0 && this.enemy.hp > 0 && !this.fled)
		{
			if (!PlayerTurn())
			{
				return Outcome.INPUT_ENDED;
			}
			if (this.enemy.hp > 0 && !this.fled)
			{
				EnemyTurn();
				Typewriter.Type("\n\nPress Enter to continue...");
				if (io.readLine() == null)
				{
					return Outcome.INPUT_ENDED;
				}
				RPGGame.clrscr();
			}
		}
		return null;
	}

	/** Returns INPUT_ENDED, or null when the fight resolved normally. */
	private Outcome EnemyStart()
	{
		UpdateTitleWindow();

		while (this.enemy.hp > 0 && this.character.health.current > 0 && !this.fled)
		{
			EnemyTurn();
			if (this.character.health.current > 0)
			{
				if (!PlayerTurn())
				{
					return Outcome.INPUT_ENDED;
				}
				if (!this.fled && this.enemy.hp > 0)
				{
					Typewriter.Type("\n\nPress Enter to continue...");
					if (io.readLine() == null)
					{
						return Outcome.INPUT_ENDED;
					}
					RPGGame.clrscr();
				}
			}
		}
		return null;
	}

	/** Returns false only when input ended. */
	private boolean PlayerTurn()
	{
		UpdateTitleWindow();
		while (true)
		{
			Typewriter.Type("\nWhat would you like to do?");
			Typewriter.Type("[Attack, Heal, Run]");
			String playerInput = io.readLine();
			if (playerInput == null)
			{
				return false;
			}
			playerInput = playerInput.trim().toLowerCase();

			if (playerInput.equals("attack") || playerInput.equals("a"))
			{
				Attack();
				return true;
			}
			if (playerInput.equals("heal") || playerInput.equals("h"))
			{
				if (Heal())
				{
					return true;
				}
				// No potion: don't waste the turn, ask again.
				continue;
			}
			if (playerInput.equals("run") || playerInput.equals("r") || playerInput.equals("flee"))
			{
				Run();
				return true;
			}
			Typewriter.Type("\nInvalid action. Try again.");
		}
	}

	private void Attack()
	{
		Weapon weapon = combatTestMode ? Items.LONGSWORD : this.character.inventory.mainHandWeapon();
		String weaponName = weapon == null ? "fists" : weapon.name;
		String damageDice = weapon == null ? "1d2" : weapon.damage;

		Typewriter.Type("\nRolling for attack.");
		int roll = this.character.stats.core.GetAttackRoll();
		Typewriter.Type("Got: " + roll);
		if (roll >= this.enemy.ac)
		{
			Typewriter.Type("\nAttacking " + this.enemy.name + " with " + weaponName);
			Typewriter.Type("Rolling for damage");
			roll = Rng.roll(damageDice);
			Typewriter.Type("Hit " + this.enemy.name + " for " + roll + " damage");
			this.enemy.hp -= roll;
			CheckEnemyHP();
		} else
		{
			Typewriter.Type("\nYou missed with " + weaponName);
		}
	}

	/** Returns false when there's no healing potion to drink. */
	private boolean Heal()
	{
		if (combatTestMode)
		{
			this.character.health.Restore(Rng.roll(Items.LESSER_POTION_OF_HEALING.level.getValue()));
			Typewriter.Type("\nYou have " + this.character.health.current + " HP left.");
			return true;
		}
		ItemPotion potion = weakestHealingPotion();
		if (potion == null)
		{
			Typewriter.Type("\nYou have no healing potion to drink!");
			return false;
		}
		this.character.inventory.items.remove(potion);
		int before = this.character.health.current;
		potion.onUse(this.character);
		Typewriter.Type("\nYou drink the " + potion.name + " and recover "
				+ (this.character.health.current - before) + " HP.");
		Typewriter.Type("You have " + this.character.health.current + " HP left.");
		return true;
	}

	/** Weakest healing potion in the backpack, so big ones are saved for later. */
	private ItemPotion weakestHealingPotion()
	{
		ItemPotion weakest = null;
		for (Item item : this.character.inventory.items)
		{
			if (item instanceof ItemPotion potion
					&& potion.type == ItemPotion.PotionType.HEALTH_POTION)
			{
				if (weakest == null || potion.level.ordinal() < weakest.level.ordinal())
				{
					weakest = potion;
				}
			}
		}
		return weakest;
	}

	private void Run()
	{
		if (combatTestMode)
		{
			// Original combat-test behavior.
			this.enemy.hp = 0;
			Save.Write(this.character, this.character.name + ".char");
		}
		this.fled = true;
		Typewriter.Type("\nYou run away!");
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
			if (combatTestMode)
			{
				Save.Write(this.character, this.character.name + ".char");
			}
			// In the dungeon, banking happens when you leave after the
			// boss; the run save (not the .char) tracks progress meanwhile.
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
