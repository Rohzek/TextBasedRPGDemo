package com.rohzek.rpg.game;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.ItemPotion;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Weapon;
import com.rohzek.rpg.game.magic.Spells;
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
	private int shieldBonus;
	private String markDice;
	private boolean inspirationPending;
	private boolean wildShape;
	private int wildShapeHpBefore;
	private boolean enemyHeld;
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
		this.shieldBonus = 0;
		this.markDice = null;
		this.inspirationPending = false;
		this.wildShape = false;
		this.wildShapeHpBefore = -1;
		this.enemyHeld = false;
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
		endWildShape();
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
		// Fresh Enter only: a queued one must not clear the round.
		io.discardQueuedInput();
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
			if (this.character.isCaster() && !this.character.knownSpells.isEmpty())
			{
				options.append(", Cast <spell>");
			}
			String feature = featureOption();
			if (feature != null)
			{
				options.append(", ").append(feature);
			}
			if (this.defuseHandler != null)
			{
				options.append(", Defuse");
			}
			options.append(", Run]");
			if (io.printsActionOptions())
			{
				Typewriter.Type(options.toString());
			}
			emitHealContext();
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
			if (playerInput.equals("heal") || playerInput.equals("h")
					|| playerInput.startsWith("heal ")
					|| playerInput.startsWith("drink "))
			{
				String named = playerInput.replaceFirst("^(heal|drink)\\s+", "").trim();
				if (Heal(named.equals("heal") || named.equals("h") ? "" : named))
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
			if (playerInput.equals("cast") || playerInput.startsWith("cast "))
			{
				if (Cast(playerInput.substring(4).trim()))
				{
					return true;
				}
				continue;
			}
			if (playerInput.equals("inspire") || playerInput.equals("channel")
					|| playerInput.equals("turn") || playerInput.equals("wild shape")
					|| playerInput.equals("shape"))
			{
				if (UseFeature(playerInput))
				{
					return true;
				}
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

	private String featureOption()
	{
		if (this.character.featureUsesRemaining() <= 0)
		{
			return null;
		}
		return switch (this.character.className())
		{
		case "Bard" -> "Inspire (" + this.character.featureUsesRemaining() + ")";
		case "Cleric" -> "Channel (" + this.character.featureUsesRemaining() + ")";
		case "Druid" -> this.wildShape ? null
				: "Wild Shape (" + this.character.featureUsesRemaining() + ")";
		default -> null;
		};
	}

	/** Signature features: Bard inspiration, Cleric channel, Druid wild shape. */
	private boolean UseFeature(String input)
	{
		String cls = this.character.className();
		if (input.equals("inspire") && cls.equals("Bard") && this.character.spendFeatureUse())
		{
			this.inspirationPending = true;
			Typewriter.Type("\nYou inspire yourself with a cutting verse. +1d6 to your next "
					+ "attack roll.", Style.XP);
			return false; // free-ish: still take your turn
		}
		if ((input.equals("channel") || input.equals("turn")) && cls.equals("Cleric")
				&& this.character.spendFeatureUse())
		{
			String foe = this.enemy.name.toLowerCase();
			boolean undead = foe.contains("ghost") || foe.contains("skeleton")
					|| foe.contains("zombie");
			int damage = Rng.roll("2d6") + this.character.castingMod();
			if (undead)
			{
				this.enemy.hp -= damage;
				this.damageDealt += damage;
				Typewriter.Type("\nChannel Divinity! Radiant power sears the undead for "
						+ damage + ".", Style.XP);
				CheckEnemyHP();
			} else
			{
				int heal = Math.max(1, damage);
				this.character.health.Restore(heal);
				Typewriter.Type("\nChannel Divinity: preserving life, you recover " + heal
						+ " HP.", Style.HEALING);
			}
			return true;
		}
		if ((input.equals("wild shape") || input.equals("shape")) && cls.equals("Druid")
				&& !this.wildShape && this.character.spendFeatureUse())
		{
			this.wildShape = true;
			this.wildShapeHpBefore = this.character.health.current;
			int temp = 10 + this.character.level;
			this.character.health.current += temp;
			Typewriter.Type("\nWild Shape! You become a bear (+"
					+ temp + " HP for this fight, claws 1d8+Str). The extra HP fades after.",
					Style.XP);
			return true;
		}
		Typewriter.Type("\nYou can't do that.", Style.WARNING);
		return false;
	}

	/** Bear HP is temporary: whatever of it remains fades at fight's end. */
	private void endWildShape()
	{
		if (this.wildShape && this.wildShapeHpBefore >= 0
				&& this.character.health.current > this.wildShapeHpBefore)
		{
			this.character.health.current = this.wildShapeHpBefore;
			Typewriter.Type("\nYour bear shape fades; the borrowed HP goes with it.", Style.XP);
		}
		this.wildShape = false;
	}

	/** Cast a known spell. False = no turn spent (unknown/no slot). */
	private boolean Cast(String argument)
	{
		boolean empowered = argument.startsWith("empowered ");
		if (empowered)
		{
			argument = argument.substring("empowered ".length()).trim();
		}
		if (argument.isEmpty())
		{
			Typewriter.Type("\nKnown spells: " + String.join(", ", this.character.knownSpells)
					+ "\nCast which? (cast <spell>)", Style.COMMAND);
			String input = io.readLine();
			if (input == null || input.isBlank())
			{
				return false;
			}
			argument = input.trim().toLowerCase();
		}
		com.rohzek.rpg.game.magic.Spells.Spell spell = null;
		for (String known : this.character.knownSpells)
		{
			if (known.equalsIgnoreCase(argument))
			{
				spell = com.rohzek.rpg.game.magic.Spells.byName(known);
			}
		}
		if (spell == null)
		{
			Typewriter.Type("\nYou don't know that spell. Known: "
					+ String.join(", ", this.character.knownSpells), Style.WARNING);
			return false;
		}
		if (spell.level() > 0 && this.character.slotsRemaining(spell.level()) <= 0)
		{
			Typewriter.Type("\nNo level " + spell.level() + " slots left. Rest at the inn.",
					Style.WARNING);
			return false;
		}
		if (empowered && !this.character.className().equals("Sorcerer"))
		{
			Typewriter.Type("\nOnly sorcerers empower spells.", Style.WARNING);
			return false;
		}
		if (empowered && !this.character.spendFeatureUse())
		{
			Typewriter.Type("\nNo sorcery points left.", Style.WARNING);
			return false;
		}
		this.character.spendSlot(spell.level());
		int mod = this.character.castingMod();
		switch (spell.kind())
		{
		case HEAL ->
		{
			int heal = Math.max(1, Rng.roll(spell.dice()) + mod
					+ (spell.name().equals("Mass Healing Word") ? this.character.level : 0));
			this.character.health.Restore(heal);
			Typewriter.Type("\nYou cast " + spell.name() + " and recover " + heal + " HP.",
					Style.HEALING);
		}
		case SHIELD ->
		{
			this.shieldBonus = 5;
			Typewriter.Type("\nShield! +5 AC until your next turn.", Style.XP);
		}
		case MAGE_ARMOR ->
		{
			this.character.mageArmor = true;
			this.character.recalculateAC();
			Typewriter.Type("\nMage Armor settles over you. AC " + this.character.ac + ".",
					Style.XP);
		}
		case MARK ->
		{
			this.markDice = spell.dice();
			Typewriter.Type("\nYou cast " + spell.name() + ". Your hits bite deeper.",
					Style.XP);
		}
		case HOLD ->
		{
			int save = Rng.roll("d20") + 2;
			if (save >= this.character.spellSaveDc())
			{
				Typewriter.Type("\n" + this.enemy.name + " shrugs off Hold Person.",
						Style.WARNING);
			} else
			{
				this.enemyHeld = true;
				Typewriter.Type("\nHold Person! " + this.enemy.name + " freezes.", Style.XP);
			}
		}
		case UTILITY ->
			Typewriter.Type("\nLight blooms. The dark thinks better of it.", Style.XP);
		default ->
		{
			boolean autoHit = spell.name().equals("Magic Missile");
			int attack = Rng.roll("d20") + this.character.spellAttackBonus();
			if (!autoHit && !spell.saveForHalf() && attack < this.enemy.ac)
			{
				Typewriter.Type("\nYour " + spell.name() + " misses " + this.enemy.name + ".",
						Style.WARNING);
				break;
			}
			String dice = spell.dice();
			if (spell.name().equals("Eldritch Blast") && this.character.level >= 5)
			{
				dice = "2d10";
			}
			int damage = Math.max(1, Rng.roll(dice)
					+ (spell.level() == 0 ? mod : 0) + (empowered ? Math.max(1, mod) : 0));
			if (spell.saveForHalf())
			{
				int save = Rng.roll("d20") + 2;
				if (save >= this.character.spellSaveDc())
				{
					damage = Math.max(1, damage / 2);
					Typewriter.Type(this.enemy.name + " saves for half.", Style.WARNING);
				}
			}
			if (this.enemy.rageActive && damage > 1)
			{
				damage = Math.max(1, damage / 2);
			}
			this.enemy.hp -= damage;
			this.damageDealt += damage;
			Typewriter.Type("\n" + spell.name() + " hits " + this.enemy.name + " for "
					+ damage + " damage.", Style.DAMAGE_DEALT);
			CheckEnemyHP();
		}
		}
		return true;
	}

	private void Attack()
	{
		Weapon weapon = combatTestMode ? Items.LONGSWORD : this.character.inventory.mainHandWeapon();
		String weaponName = weapon == null ? "fists" : weapon.name;
		String damageDice = this.wildShape ? "1d8" : weapon == null ? "1d2" : weapon.damage;
		if (this.wildShape)
		{
			weaponName = "bear claws";
		}

		Typewriter.Type("\nRolling for attack.");
		int roll = this.character.stats.core.GetAttackRoll();
		if (this.inspirationPending)
		{
			this.inspirationPending = false;
			int inspiration = Rng.roll("1d6");
			roll += inspiration;
			Typewriter.Type("Bardic Inspiration adds +" + inspiration + ".");
		}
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
			if (this.markDice != null)
			{
				int mark = Rng.roll(this.markDice);
				roll += mark;
				Typewriter.Type("Your mark bites for +" + mark + " damage.", Style.XP);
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

	/**
	 * Healing choices for the web heal popup, emitted every player
	 * turn: each health potion owned (grouped, with its heal dice),
	 * Lay on Hands with the pool remaining, and known healing spells
	 * with their dice and slots left (greyed when out of slots).
	 * Commands are the exact typed equivalents: "heal <potion>",
	 * "lay on hands", "cast <spell>". With nothing available, one
	 * disabled placeholder carries the reason so the heal button can
	 * grey out with it instead of wasting a turn. The console
	 * ignores context choices; this keeps the engines in parity.
	 */
	private void emitHealContext()
	{
		java.util.List<GameIO.ContextChoice> choices = new java.util.ArrayList<>();
		if (combatTestMode)
		{
			choices.add(new GameIO.ContextChoice("item",
					Items.LESSER_POTION_OF_HEALING.name,
					"heal " + Items.LESSER_POTION_OF_HEALING.name.toLowerCase(),
					"heals " + Items.LESSER_POTION_OF_HEALING.level.getValue()
						+ " HP \u00b7 combat-test supply"));
		}
		else
		{
			java.util.Map<String, ItemPotion> owned = new java.util.LinkedHashMap<>();
			java.util.Map<String, Integer> counts = new java.util.LinkedHashMap<>();
			for (Item item : this.character.inventory.items)
			{
				if (item instanceof ItemPotion potion
						&& potion.type == ItemPotion.PotionType.HEALTH_POTION)
				{
					owned.putIfAbsent(potion.name, potion);
					counts.merge(potion.name, 1, Integer::sum);
				}
			}
			for (ItemPotion potion : owned.values())
			{
				int count = counts.get(potion.name);
				choices.add(new GameIO.ContextChoice("item",
						count > 1 ? potion.name + " \u00d7" + count : potion.name,
						"heal " + potion.name.toLowerCase(),
						"heals " + potion.level.getValue() + " HP \u00b7 "
							+ count + " owned"));
			}
		}
		if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0)
		{
			choices.add(new GameIO.ContextChoice("spell", "Lay on Hands",
					"lay on hands",
					"pool " + this.character.layOnHandsRemaining()
						+ " HP remaining"));
		}
		for (String known : this.character.knownSpells)
		{
			Spells.Spell spell = Spells.byName(known);
			if (spell == null || spell.kind() != Spells.Kind.HEAL)
			{
				continue;
			}
			int level = spell.level();
			int slots = level == 0 ? Integer.MAX_VALUE
					: this.character.slotsRemaining(level);
			int mod = this.character.castingMod();
			choices.add(new GameIO.ContextChoice("spell", spell.name(),
					"cast " + spell.name().toLowerCase(),
					"heals " + spell.dice()
						+ (mod != 0 ? (mod > 0 ? "+" : "") + mod : "")
						+ " HP \u00b7 level " + level + " \u00b7 "
						+ (level == 0 ? "cantrip"
								: slots + (slots == 1 ? " slot" : " slots") + " left"),
					slots <= 0,
					slots <= 0 ? "No level " + level + " slots left" : null));
		}
		if (choices.stream().noneMatch(choice -> !choice.disabled()))
		{
			choices.add(new GameIO.ContextChoice("item", "No healing available",
					"heal", "No potions or healing magic available", true,
					"No potions or healing magic available"));
		}
		io.setContextChoices(choices);
	}

	/**
	 * Drink a healing potion: bare "heal" takes the weakest, "heal
	 * <potion name>" (the heal popup's exact command) the named one.
	 * Returns false when there's no such potion to drink.
	 */
	private boolean Heal(String named)
	{
		if (combatTestMode)
		{
			this.character.health.Restore(Rng.roll(Items.LESSER_POTION_OF_HEALING.level.getValue()));
			Typewriter.Type("\nYou have " + this.character.health.current + " HP left.");
			return true;
		}
		ItemPotion potion = named.isEmpty() ? weakestHealingPotion()
				: namedHealingPotion(named);
		if (potion == null)
		{
			Typewriter.Type(named.isEmpty()
					? "\nYou have no healing potion to drink!"
					: "\nYou have no " + named + " to drink!", Style.WARNING);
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

	/** Weakest owned health potion whose name matches (exact, then partial). */
	private ItemPotion namedHealingPotion(String named)
	{
		ItemPotion partial = null;
		for (Item item : this.character.inventory.items)
		{
			if (item instanceof ItemPotion potion
					&& potion.type == ItemPotion.PotionType.HEALTH_POTION)
			{
				if (potion.name.toLowerCase().equals(named))
				{
					return potion;
				}
				if (potion.name.toLowerCase().contains(named)
						&& (partial == null
							|| potion.level.ordinal() < partial.level.ordinal()))
				{
					partial = potion;
				}
			}
		}
		return partial;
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
		if (this.enemyHeld)
		{
			this.enemyHeld = false;
			Typewriter.Type("\n" + this.enemy.name + " is held fast and loses its turn.",
					Style.XP);
			this.shieldBonus = 0;
			return;
		}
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
		// Caster NPCs: heal when hurt, else cantrip sometimes.
		if (this.enemy.healSpellDice != null && this.enemy.spellUses > 0
				&& this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.spellUses--;
			int heal = Math.max(1, Rng.roll(this.enemy.healSpellDice) + 3);
			this.enemy.hp += heal;
			Typewriter.Type("\n" + this.enemy.name + " casts Cure Wounds and recovers "
					+ heal + " HP.", Style.HEALING);
			this.shieldBonus = 0;
			return;
		}
		if (this.enemy.cantripDice != null && Rng.nextInt(100) < 45)
		{
			Typewriter.Type("\n" + this.enemy.name + " casts " + this.enemy.cantripName + ".",
					Style.ENEMY);
			int attack = Rng.roll("d20") + this.enemy.spellAttackBonus;
			if (attack >= this.character.ac + this.shieldBonus)
			{
				int damage = Math.max(1, Rng.roll(this.enemy.cantripDice) + 2);
				this.character.health.Remove(damage);
				Typewriter.Type("It hits you for " + damage + ".", Style.DAMAGE_TAKEN);
			} else
			{
				Typewriter.Type("It misses you.");
			}
			this.shieldBonus = 0;
			CheckPlayerHP();
			return;
		}
		EAction act = this.enemy.actions.get(Rng.nextInt(this.enemy.actions.size()));
		Typewriter.Type("\n" + this.enemy.name + " readies to use " + act.name, Style.ENEMY);
		Typewriter.Type("\nRolling for attack.");
		int roll = Rng.roll("d20") + this.enemy.attackBonus;
		Typewriter.Type("Got: " + roll);
		if (roll >= this.character.ac + this.shieldBonus)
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
			Typewriter.Type("\n" + this.enemy.name + " misses with " + act.name
					+ (this.shieldBonus > 0 ? " -- your Shield turns it aside." : ""));
		}
		this.shieldBonus = 0;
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
