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
import com.rohzek.rpg.util.Style;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Turn-based combat encounters.
 *
 * Playtest balance change (Erika: combat should be HARD, with
 * headroom for stronger gear and magic later -- docs/BALANCE.md has
 * the simulations). Two formula changes, both mirroring how the
 * player already worked:
 * <ul>
 * <li>Enemies roll d20 + attackBonus against the character's AC,
 * then deal their action die as damage. The original rolled the
 * damage die against AC and dealt the roll, so armor stacked past
 * the die's maximum (AC 18+ vs 1d8+3) could never be hit at all.</li>
 * <li>Player weapon damage adds the Strength modifier (minimum 1),
 * as in the tabletop rules this is modeled on. Without it, boss
 * fights were unwinnable slogs at modest gear.</li>
 * </ul>
 * Initiative, player attack roll, flow, and narration are otherwise
 * the original tested ones. Attacks use the equipped weapon, AC
 * comes from equipped armor/shield (diminishing stacking), Heal
 * consumes a real potion, fleeing leaves the enemy alive, and
 * {@link #Encounter} reports an {@link Outcome}.
 *
 * Combat-test mode ({@code --combat-test}) keeps the old loop and
 * test loadout, but uses the same enemy attack/damage formulas --
 * the old enemy model is gone everywhere, since it was the bug.
 */
public class Combat
{
	public enum Outcome
	{
		VICTORY, DEFEAT, FLED, INPUT_ENDED,
		/** Talked a town NPC down; combat ends, opinion suffers. */
		DEFUSED
	}

	/**
	 * How a defuse attempt is judged, for town NPC combat. Returns
	 * true when the NPC stands down. The town owns the DC, opinion
	 * changes, and dialogue; combat owns the turn.
	 */
	public interface DefuseHandler
	{
		boolean attempt(Combat combat, Enemy enemy);
	}

	private final GameIO io;
	private final boolean combatTestMode;
	private DefuseHandler defuseHandler;
	private boolean defused;
	/** Damage the player has dealt this fight (defuse gets harder). */
	public int damageDealt;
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

	/** Town NPC combat: adds the Defuse option to the player's turn. */
	public void setDefuseHandler(DefuseHandler handler)
	{
		this.defuseHandler = handler;
	}

	public Outcome Encounter(Enemy enemy)
	{
		this.enemy = enemy;
		this.fled = false;
		this.defused = false;
		this.damageDealt = 0;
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
		if (this.defused)
		{
			return Outcome.DEFUSED;
		}
		if (this.fled)
		{
			return Outcome.FLED;
		}
		return this.character.health.current < 1 ? Outcome.DEFEAT : Outcome.VICTORY;
	}

	/**
	 * "Press Enter" scene pause + clear. Skipped when input isn't a
	 * terminal so scripted runs don't need blank lines. False on EOF.
	 */
	private boolean pauseAndClear(String prompt)
	{
		if (!io.interactive())
		{
			return true;
		}
		Typewriter.Type(prompt);
		if (io.readLine() == null)
		{
			return false;
		}
		RPGGame.clrscr();
		return true;
	}

	private boolean InitiativePhase()
	{
		Typewriter.Type("\nRolling for " + this.character.name + "'s initiative.");
		this.character.stats.core.initiative = this.character.stats.core.GetInitiative();
		Typewriter.Type("Got: " + this.character.stats.core.initiative + "\n");
		Typewriter.Type("Rolling for " + this.enemy.name + "'s initiative.");
		this.enemy.stats.initiative = this.enemy.stats.GetInitiative();
		Typewriter.Type("Got: " + this.enemy.stats.initiative + "\n");
		return pauseAndClear("\n\nPress Enter to start...");
	}

	/** Returns INPUT_ENDED, or null when the fight resolved normally. */
	private Outcome PlayerStart()
	{
		UpdateTitleWindow();

		while (this.character.health.current > 0 && this.enemy.hp > 0 && !this.fled && !this.defused)
		{
			if (!PlayerTurn())
			{
				return Outcome.INPUT_ENDED;
			}
			if (this.enemy.hp > 0 && !this.fled && !this.defused)
			{
				EnemyTurn();
				if (!pauseAndClear("\n\nPress Enter to continue..."))
				{
					return Outcome.INPUT_ENDED;
				}
			}
		}
		return null;
	}

	/** Returns INPUT_ENDED, or null when the fight resolved normally. */
	private Outcome EnemyStart()
	{
		UpdateTitleWindow();

		while (this.enemy.hp > 0 && this.character.health.current > 0 && !this.fled && !this.defused)
		{
			EnemyTurn();
			if (this.character.health.current > 0)
			{
				if (!PlayerTurn())
				{
					return Outcome.INPUT_ENDED;
				}
				if (!this.fled && !this.defused && this.enemy.hp > 0
						&& !pauseAndClear("\n\nPress Enter to continue..."))
				{
					return Outcome.INPUT_ENDED;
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
			Typewriter.Type(this.defuseHandler != null ? "[Attack, Heal, Defuse, Run]"
					: "[Attack, Heal, Run]");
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
			if (this.defuseHandler != null && (playerInput.equals("defuse")
					|| playerInput.equals("talk") || playerInput.equals("d")))
			{
				// Success ends the fight; failure wastes the turn.
				this.defused = this.defuseHandler.attempt(this, this.enemy);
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
			roll = Math.max(1, Rng.roll(damageDice) + this.character.stats.core.GetStrengthMod());
			Typewriter.Type("Hit " + this.enemy.name + " for " + roll + " damage", Style.DAMAGE_DEALT);
			this.enemy.hp -= roll;
			this.damageDealt += roll;
			CheckEnemyHP();
		} else
		{
			Typewriter.Type("\nYou missed with " + weaponName, Style.WARNING);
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
			Typewriter.Type("\nYou have no healing potion to drink!", Style.WARNING);
			return false;
		}
		this.character.inventory.items.remove(potion);
		int before = this.character.health.current;
		potion.onUse(this.character);
		Typewriter.Type("\nYou drink the " + potion.name + " and recover "
				+ (this.character.health.current - before) + " HP.", Style.HEALING);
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
		Typewriter.Type("\n" + this.enemy.name + " readies to use " + act.name, Style.ENEMY);
		Typewriter.Type("\nRolling for attack.");
		int roll = Rng.roll("d20") + this.enemy.attackBonus;
		Typewriter.Type("Got: " + roll);
		if (roll >= this.character.ac)
		{
			Typewriter.Type("\n" + this.enemy.name + " attacks with " + act.name, Style.ENEMY);
			int damage = Math.max(1, Rng.roll(act.hit));
			this.character.health.Remove(damage);
			Typewriter.Type("Hits you for " + damage, Style.DAMAGE_TAKEN);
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
			Typewriter.Type("\nYou have died.", Style.ENEMY);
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
			Typewriter.Type("\nEnemy has died.", Style.XP);
			Typewriter.Type("Gained " + this.enemy.xp + " XP.", Style.XP);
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
		if (!this.enemy.fixedLoot)
		{
			this.enemy.RandomizeInventory();
		}
		for (Item item : this.enemy.inventory.items)
		{
			this.character.inventory.items.add(item.copy());
			Typewriter.Type("Found " + item.name, Style.ITEM);
		}

		if (this.enemy.inventory.platinum > 0)
		{
			this.character.inventory.platinum += this.enemy.inventory.platinum;
			Typewriter.Type("Found " + this.enemy.inventory.platinum + " platinum!", Style.CURRENCY);
		}

		if (this.enemy.inventory.gold > 0)
		{
			this.character.inventory.gold += this.enemy.inventory.gold;
			Typewriter.Type("Found " + this.enemy.inventory.gold + " gold!", Style.CURRENCY);
		}

		if (this.enemy.inventory.electrum > 0)
		{
			this.character.inventory.electrum += this.enemy.inventory.electrum;
			Typewriter.Type("Found " + this.enemy.inventory.electrum + " electrum!", Style.CURRENCY);
		}

		if (this.enemy.inventory.silver > 0)
		{
			this.character.inventory.silver += this.enemy.inventory.silver;
			Typewriter.Type("Found " + this.enemy.inventory.silver + " silver!", Style.CURRENCY);
		}

		if (this.enemy.inventory.copper > 0)
		{
			this.character.inventory.copper += this.enemy.inventory.copper;
			Typewriter.Type("Found " + this.enemy.inventory.copper + " copper!", Style.CURRENCY);
		}

	}

	private void UpdateTitleWindow()
	{
		io.setTitle(this.character.name + " HP: " + this.character.health.current + "  " + this.enemy.name + " HP: "
				+ this.enemy.hp + "\n");
	}
}
