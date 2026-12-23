package com.rohzek.rpg.game.enemies;

import java.util.Arrays;
import java.util.List;

import com.rohzek.rpg.game.character.Inventory;
import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.stats.Core;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.Rng;

public class Enemy
{
	public String name = "";
	/** Roster name this enemy was scaled from (bosses get display names). */
	public String baseName = "";
	public EnemyType type;
	Alignment alignment;
	public int hp = 0;
	public int maxHp = 0;
	public String hitDie = "";
	public int ac = 0;
	public int xp = 0;
	/** Bonus on the d20 attack roll against the character's AC. */
	public int attackBonus = 2;
	/**
	 * Town NPCs: combat drops no random loot. Their possessions and
	 * store are looted by the town code only if they actually die, so
	 * defusing or fleeing never duplicates anything.
	 */
	public boolean fixedLoot = false;
	/** Ability modifier added to weapon damage (town NPCs; dungeon enemies 0). */
	public int damageBonus = 0;
	/** Rogue sneak attack: bonus dice on the first landed hit, then spent. */
	public String sneakAttackDice = null;
	/** Paladin divine smite: bonus radiant dice, {@link #smitesLeft} times. */
	public String smiteDice = null;
	public int smitesLeft = 0;
	/**
	 * Paladin lay on hands pool remaining (same 5 x level rule as
	 * players). Erika spends at most 10 of it per fight -- merciful
	 * AI, documented in docs/BALANCE.md -- and the pool persists in
	 * the town save across fights until she rests.
	 */
	public int layOnHandsPool = 0;
	public boolean layOnHandsUsed = false;
	public int greaterSmitesLeft = 0;
	/** NPC AI restraint: at most one smite per fight, pool persists. */
	public boolean smiteUsedThisFight = false;
	/** NPC class abilities (see game.npc.NpcSheet); null/false for monsters. */
	public String npcClass = null;
	public boolean smiteNecrotic = false;
	public boolean canRage = false;
	public boolean rageActive = false;
	public String secondWindDice = null;
	public boolean secondWindUsed = false;
	public boolean canFlurry = false;
	public boolean flurryUsed = false;
	public java.util.List<String> knownSpells = new java.util.ArrayList<>();
	public String cantripName = null;
	public String cantripDice = null;
	public String healSpellDice = null;
	public int spellAttackBonus = 2;
	public int spellUses = 0;
	public Core stats;
	public int speed = 30;
	public List<EAction> actions;
	public Inventory inventory;

	public Enemy(String name, EnemyType type, Alignment alignment, String hp, int ac, int xp, int[] stats,
			int speed, Inventory inventory, EAction[] actions)
	{
		this(name, type, alignment, hp, ac, xp, new Core(stats), speed, inventory, Arrays.asList(actions));
	}

	public Enemy(String name, EnemyType type, Alignment alignment, String hp, int ac, int xp, Core stats,
			int speed, Inventory inventory, List<EAction> actions)
	{
		this.name = name;
		this.baseName = name;
		this.type = type;
		this.alignment = alignment;
		this.hitDie = hp;
		while (this.hp < 1)
		{
			this.hp = Rng.roll(this.hitDie);
		}
		this.ac = ac;
		this.xp = xp;
		this.stats = stats;
		this.speed = speed;
		this.inventory = inventory;
		this.actions = actions;
	}

	public Enemy copy()
	{
		Enemy copied = new Enemy(this.name, this.type, this.alignment, this.hitDie, this.ac, this.xp,
				this.stats.copy(), this.speed, this.inventory.copy(), this.actions);
		copied.baseName = this.baseName;
		copied.hp = this.hp;
		copied.maxHp = this.maxHp;
		copied.attackBonus = this.attackBonus;
		copied.damageBonus = this.damageBonus;
		copied.fixedLoot = this.fixedLoot;
		copied.sneakAttackDice = this.sneakAttackDice;
		copied.smiteDice = this.smiteDice;
		copied.smitesLeft = this.smitesLeft;
		copied.greaterSmitesLeft = this.greaterSmitesLeft;
		copied.layOnHandsPool = this.layOnHandsPool;
		copied.npcClass = this.npcClass;
		copied.smiteNecrotic = this.smiteNecrotic;
		copied.canRage = this.canRage;
		copied.secondWindDice = this.secondWindDice;
		copied.secondWindUsed = this.secondWindUsed;
		copied.canFlurry = this.canFlurry;
		copied.knownSpells = new java.util.ArrayList<>(this.knownSpells);
		copied.cantripName = this.cantripName;
		copied.cantripDice = this.cantripDice;
		copied.healSpellDice = this.healSpellDice;
		copied.spellAttackBonus = this.spellAttackBonus;
		copied.spellUses = this.spellUses;
		return copied;
	}

	/**
	 * Roll this enemy's drops. An enemy carries exactly one weapon
	 * (its single action), and that weapon may drop; the rest is
	 * coin and the odd potion. Bosses keep their guaranteed loot,
	 * which is already in the inventory before this is called.
	 */
	public void RandomizeInventory()
	{
		String base = this.baseName == null ? this.name : this.baseName;
		if (base.equalsIgnoreCase("treasure chest"))
		{
			this.inventory.platinum += Rng.nextInt(1);
			this.inventory.gold += Rng.nextInt(10);
			this.inventory.electrum += Rng.nextInt(10);
			this.inventory.silver += Rng.nextInt(200);
			this.inventory.copper += Rng.nextInt(300);
			this.inventory.items.add(Items.ITEMS.get(Rng.nextInt(Items.ITEMS.size())).copy());
		} else if (base.equalsIgnoreCase("hobgoblin") || base.equalsIgnoreCase("gnoll"))
		{
			this.inventory.electrum += Rng.nextInt(6);
			this.inventory.silver += Rng.nextInt(200);
			this.inventory.copper += Rng.nextInt(300);
		} else if (base.equalsIgnoreCase("kobold") || base.equalsIgnoreCase("goblin"))
		{
			this.inventory.electrum += Rng.nextInt(3);
			this.inventory.silver += Rng.nextInt(50);
			this.inventory.copper += Rng.nextInt(100);
		}

		// The one weapon it was actually wielding may drop.
		if (!this.actions.isEmpty() && Rng.nextInt(100) < 35)
		{
			com.rohzek.rpg.game.items.Item weapon = Items.byName(this.actions.get(0).name);
			if (weapon != null && weapon.name.length() > 0)
			{
				this.inventory.items.add(weapon.copy());
			}
		}

		if (Rng.nextInt(100) < 40)
		{
			this.inventory.items.add(Items.LESSER_POTION_OF_HEALING.copy());
		}
	}

	public String toString()
	{
		return this.name;
	}

	public enum EnemyType
	{
		SHAPECHANGER, GOBLINOID, KOBOLD, GNOLL, HUMANOID
	}
}
