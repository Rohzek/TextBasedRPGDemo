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
	/** Declared Divine Smite waiting for the next landed hit. */
	private boolean smiteDeclared;
	private boolean greaterSmiteDeclared;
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
		this.enemyStartHp = Math.max(enemy.hp, enemy.maxHp);
		this.fled = false;
		this.defused = false;
		this.damageDealt = 0;
		this.smiteDeclared = false;
		this.greaterSmiteDeclared = false;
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
			StringBuilder options = new StringBuilder("[Attack, Heal");
			if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0)
			{
				options.append(", Lay on Hands (").append(this.character.layOnHandsRemaining())
						.append(" pool)");
			}
			if (this.character.isPaladin() && this.character.level >= 2
					&& (this.character.smiteRemaining() > 0
							|| this.character.greaterSmiteRemaining() > 0)
					&& !this.smiteDeclared && !this.greaterSmiteDeclared)
			{
				options.append(", Smite (").append(this.character.smiteRemaining())
						.append(" uses");
				if (this.character.greaterSmiteRemaining() > 0)
				{
					options.append(", ").append(this.character.greaterSmiteRemaining())
							.append(" greater");
				}
				options.append(')');
			}
			if (this.defuseHandler != null)
			{
				options.append(", Defuse");
			}
			options.append(", Run]");
			Typewriter.Type(options.toString());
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
			if (playerInput.equals("lay on hands") || playerInput.equals("lay")
					|| playerInput.equals("hands"))
			{
				if (LayOnHands())
				{
					return true;
				}
				continue;
			}
			if (playerInput.equals("smite") || playerInput.equals("greater smite")
					|| playerInput.equals("divine smite"))
			{
				// Declaring is free; the use is spent when a hit lands.
				boolean greater = playerInput.startsWith("greater");
				if (greater && this.character.greaterSmiteRemaining() <= 0)
				{
					Typewriter.Type("\nNo greater smites left.", Style.WARNING);
					continue;
				}
				if (!greater && this.character.smiteRemaining() <= 0
						&& this.character.greaterSmiteRemaining() > 0)
				{
					greater = true;
				}
				if (!greater && this.character.smiteRemaining() <= 0)
				{
					Typewriter.Type("\nNo smite uses left. Rest in town to restore them.",
							Style.WARNING);
					continue;
				}
				this.smiteDeclared = !greater;
				this.greaterSmiteDeclared = greater;
				Typewriter.Type("\nYou ready a " + (greater ? "greater " : "")
						+ "divine smite. Your next landed hit will carry it.", Style.XP);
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
			if (this.smiteDeclared || this.greaterSmiteDeclared)
			{
				boolean greater = this.greaterSmiteDeclared;
				if (this.character.spendSmite(greater))
				{
					int smite = Rng.roll(greater ? "3d8" : "2d8");
					roll += smite;
					boolean fallen = this.character.isFallenPaladin();
					Typewriter.Type("Divine smite! Your blade flares with "
							+ (fallen ? "dark, necrotic" : "radiant") + " light. +" + smite
							+ " damage.", Style.XP);
				}
				this.smiteDeclared = false;
				this.greaterSmiteDeclared = false;
			}
			if (this.enemy.rageActive && roll > 1)
			{
				roll = Math.max(1, roll / 2);
				Typewriter.Type(this.enemy.name + "'s rage shrugs off half of it.", Style.ENEMY);
			}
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

	/**
	 * Paladin Lay on Hands in combat: choose an amount up to pool and
	 * missing HP (blank = as much as helps). False when unavailable,
	 * so the turn isn't wasted.
	 */
	private boolean LayOnHands()
	{
		if (!this.character.isPaladin() || this.character.layOnHandsRemaining() <= 0)
		{
			Typewriter.Type("\nNo lay on hands pool left. Rest in town to restore it.",
					Style.WARNING);
			return false;
		}
		int missing = this.character.health.max - this.character.health.current;
		if (missing <= 0)
		{
			Typewriter.Type("\nYou're already at full health.", Style.WARNING);
			return false;
		}
		int most = Math.min(this.character.layOnHandsRemaining(), missing);
		Typewriter.Type("\nHeal how much? (1-" + most + ", blank for " + most + ")");
		String input = io.readLine();
		if (input == null)
		{
			return false;
		}
		int amount = most;
		if (!input.isBlank())
		{
			try
			{
				amount = Integer.parseInt(input.trim());
			} catch (NumberFormatException e)
			{
				Typewriter.Type("\nThat's not a number.", Style.WARNING);
				return false;
			}
		}
		int healed = this.character.layOnHands(amount);
		if (healed <= 0)
		{
			return false;
		}
		boolean fallen = this.character.isFallenPaladin();
		Typewriter.Type("\nYou lay a " + (fallen ? "cold, dark" : "glowing")
				+ " hand on your wounds and recover " + healed + " HP. (Pool left: "
				+ this.character.layOnHandsRemaining() + ")", Style.HEALING);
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
		// Barbarian rage: once bloodied, for the rest of the fight.
		if (this.enemy.canRage && !this.enemy.rageActive && this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.rageActive = true;
			this.enemy.damageBonus += 2;
			Typewriter.Type("\n" + this.enemy.name + " ROARS. Rage! (+2 damage, weapon damage "
					+ "against them halved)", Style.ENEMY);
		}
		// Fighter Second Wind: once per fight, costs the turn.
		if (this.enemy.secondWindDice != null && !this.enemy.secondWindUsed
				&& this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.secondWindUsed = true;
			int heal = Rng.roll(this.enemy.secondWindDice);
			this.enemy.hp += heal;
			Typewriter.Type("\n" + this.enemy.name + " catches a second wind and recovers "
					+ heal + " HP.", Style.HEALING);
			Typewriter.Type("Enemy has " + this.enemy.hp + " HP left.");
			return;
		}
		// Paladin lay on hands: once per fight, when badly hurt, and
		// it costs her the turn. Clearly messaged, never silent.
		if (this.enemy.layOnHandsPool > 0 && !this.enemy.layOnHandsUsed
				&& this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.layOnHandsUsed = true;
			// Same pool rule as player paladins (5 x level), spent at
			// most 10 at a time: she is defending her inn, not
			// executing a guest. The rest of the pool persists.
			int heal = Math.min(10, this.enemy.layOnHandsPool);
			this.enemy.layOnHandsPool -= heal;
			this.enemy.hp += heal;
			Typewriter.Type("\n" + this.enemy.name
					+ " presses a glowing hand to her wounds. Lay on hands -- she recovers "
					+ heal + " HP.", Style.HEALING);
			Typewriter.Type("Enemy has " + this.enemy.hp + " HP left.");
			return;
		}
		EAction act = this.enemy.actions.get(Rng.nextInt(this.enemy.actions.size()));
		Typewriter.Type("\n" + this.enemy.name + " readies to use " + act.name, Style.ENEMY);
		Typewriter.Type("\nRolling for attack.");
		int roll = Rng.roll("d20") + this.enemy.attackBonus;
		Typewriter.Type("Got: " + roll);
		if (roll >= this.character.ac)
		{
			Typewriter.Type("\n" + this.enemy.name + " attacks with " + act.name, Style.ENEMY);
			int damage = Math.max(1, Rng.roll(act.hit) + this.enemy.damageBonus);
			if (this.enemy.sneakAttackDice != null)
			{
				int sneak = Rng.roll(this.enemy.sneakAttackDice);
				damage += sneak;
				this.enemy.sneakAttackDice = null;
				Typewriter.Type("Sneak attack! +" + sneak + " damage.", Style.ENEMY);
			}
			if (this.enemy.smiteDice != null && this.enemy.smitesLeft > 0
					&& !this.enemy.smiteUsedThisFight)
			{
				int smite = Rng.roll(this.enemy.smiteDice);
				damage += smite;
				this.enemy.smitesLeft--;
				this.enemy.smiteUsedThisFight = true;
				Typewriter.Type("Divine smite! " + this.enemy.name + "'s blade flares with "
						+ (this.enemy.smiteNecrotic ? "dark, necrotic" : "radiant") + " light. +"
						+ smite + " damage.", Style.ENEMY);
			}
			this.character.health.Remove(damage);
			Typewriter.Type("Hits you for " + damage, Style.DAMAGE_TAKEN);
			if (this.enemy.canFlurry && !this.enemy.flurryUsed && this.character.health.current > 0)
			{
				this.enemy.flurryUsed = true;
				int flurryRoll = Rng.roll("d20") + this.enemy.attackBonus;
				if (flurryRoll >= this.character.ac)
				{
					int flurry = Math.max(1, Rng.roll("1d4") + this.enemy.damageBonus);
					this.character.health.Remove(flurry);
					Typewriter.Type("Flurry of Blows! An extra strike hits you for " + flurry + ".",
							Style.ENEMY);
				} else
				{
					Typewriter.Type("Flurry of Blows! The extra strike whistles past you.",
							Style.ENEMY);
				}
			}
			CheckPlayerHP();
		} else
		{
			Typewriter.Type("\n" + this.enemy.name + " misses with " + act.name);
		}
	}

	/** HP the enemy started this fight with (lay on hands triggers at half). */
	private int enemyStartHp;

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
