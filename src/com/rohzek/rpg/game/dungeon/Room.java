package com.rohzek.rpg.game.dungeon;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.npc.NpcRegistry;
import com.rohzek.rpg.game.npc.NpcSheet;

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
	// Wounded adventurer (npcKind "wounded"): injury, seeded reward,
	// and resolution state. Persists in the .run save; leaving them
	// means they are still here when you return.
	public int npcHp;
	public int npcMaxHp;
	public boolean npcResolved;
	public boolean npcPartialReward;
	public String npcRewardItem;
	public Coins npcRewardCoins = new Coins();
	// Full NPC sheet (same rules as town NPCs) + registry memory.
	// Persists in .run; identity/opinion/history also write back to
	// the npcs/<id>.npc sheet file via NpcRegistry.
	public String npcId;
	public String npcPersonalName;
	public String npcRace;
	public String npcClass;
	public int npcLevel;
	public String npcAlignment;
	public List<Integer> npcStats = new ArrayList<>();
	public String npcWeapon;
	public List<String> npcArmor = new ArrayList<>();
	public String npcShield;
	public List<String> npcCarried = new ArrayList<>();
	public Coins npcCoins = new Coins();
	public int npcOpinion;
	public int npcStealDc = 12;
	public boolean npcDead;
	public boolean npcReturning;
	public boolean npcHelped;
	public boolean npcHealedFlag;
	public boolean npcRobbed;
	public boolean npcAttacked;
	public boolean npcHarmed;
	public int npcTimesMet;
	/** Generated personality traits + conversation state (registry/run). */
	public List<String> npcPersonality = new ArrayList<>();
	public int npcDialogueVisits;
	public java.util.Map<String, Integer> npcDialogueVisitsBy =
			new java.util.LinkedHashMap<>();
	public List<String> npcDialogueTopicsDone = new ArrayList<>();
	public List<String> npcDialogueOpinionSeen = new ArrayList<>();
	public int npcLayPool = -1;
	public int npcSmites = -1;
	public int npcGreaterSmites = -1;
	public boolean npcSecondWindUsed;

	// Exploration state.
	public boolean visited;
	/** Looked around: entry then shows the expanded description. */
	public boolean lookedAround;
	/** Examined something here (dynamic text: familiar, fastest). */
	public boolean examined;
	/**
	 * Times this room's description has been shown this run
	 * (dynamic text: 0 = first visit at base speed, then repeat).
	 */
	public int descriptionsShown;
	public boolean searched;
	public boolean featureResolved;
	public boolean npcTalked;

	public Room(int id, int x, int y)
	{
		this.id = id;
		this.x = x;
		this.y = y;
	}

	/** NPC present and interactable (not departed, not dead). */
	public boolean npcPresent()
	{
		return this.npcName != null && !this.npcResolved && !this.npcDead;
	}

	public NpcSheet npcSheet()
	{
		NpcSheet sheet = new NpcSheet();
		sheet.name = this.npcPersonalName;
		sheet.race = this.npcRace;
		sheet.className = this.npcClass;
		sheet.level = Math.max(1, this.npcLevel);
		sheet.maxHp = this.npcMaxHp;
		sheet.xp = 25 * sheet.level;
		sheet.weaponName = this.npcWeapon;
		sheet.armorNames = new ArrayList<>(this.npcArmor);
		sheet.shieldName = this.npcShield;
		sheet.carriedNames = new ArrayList<>(this.npcCarried);
		for (int i = 0; i < 6 && i < this.npcStats.size(); i++)
		{
			sheet.stats[i] = this.npcStats.get(i);
		}
		sheet.alignment = this.npcAlignment;
		sheet.stealDc = this.npcStealDc;
		if (!this.npcPersonality.isEmpty())
		{
			sheet.blurb = "Traits: " + String.join("; ", this.npcPersonality) + ".";
		}
		return sheet;
	}

	public void applyNpcSheet(NpcSheet sheet)
	{
		this.npcPersonalName = sheet.name;
		this.npcRace = sheet.race;
		this.npcClass = sheet.className;
		this.npcLevel = sheet.level;
		this.npcAlignment = sheet.alignment;
		this.npcStats = new ArrayList<>();
		for (int stat : sheet.stats)
		{
			this.npcStats.add(stat);
		}
		this.npcWeapon = sheet.weaponName;
		this.npcArmor = new ArrayList<>(sheet.armorNames);
		this.npcShield = sheet.shieldName;
		this.npcCarried = new ArrayList<>(sheet.carriedNames);
		this.npcMaxHp = sheet.maxHp;
		this.npcStealDc = sheet.stealDc;
		this.npcLayPool = -1;
		this.npcSmites = -1;
		this.npcGreaterSmites = -1;
		this.npcSecondWindUsed = false;
	}

	/** Returning NPC: identity/memory preserved, rested, re-injured if wounded room. */
	public void applyNpcRecord(NpcRegistry.Record record, boolean returning)
	{
		applyNpcSheet(record.sheet);
		this.npcId = record.id;
		this.npcOpinion = record.opinion;
		this.npcCoins = record.coins.copy();
		this.npcHelped = record.helped;
		this.npcHealedFlag = record.healed;
		this.npcRobbed = record.robbed;
		this.npcAttacked = record.attacked;
		this.npcHarmed = record.harmed;
		this.npcTimesMet = record.timesMet;
		this.npcPersonality = new ArrayList<>(record.personality);
		this.npcDialogueVisits = record.dialogueVisits;
		this.npcDialogueVisitsBy = new java.util.LinkedHashMap<>(record.dialogueVisitsBy);
		this.npcDialogueTopicsDone = new ArrayList<>(record.dialogueTopicsDone);
		this.npcDialogueOpinionSeen = new ArrayList<>(record.dialogueOpinionSeen);
		this.npcReturning = returning;
		this.npcDead = !record.alive;
		if ("wounded".equals(this.npcKind))
		{
			int missing = Math.max(4, this.npcMaxHp / 3);
			this.npcHp = Math.max(1, this.npcMaxHp - missing);
		} else
		{
			this.npcHp = this.npcMaxHp;
		}
		String descriptor = switch (this.npcKind == null ? "" : this.npcKind)
		{
		case "wounded" -> "the wounded adventurer";
		case "prisoner" -> "a shackled prisoner";
		case "pilgrim" -> "a wandering pilgrim";
		case "ghost" -> "an old adventurer's ghost";
		case "rival" -> "a rival adventurer";
		default -> "an adventurer";
		};
		this.npcName = record.sheet.name + ", " + descriptor;
	}

	public NpcRegistry.Record toNpcRecord()
	{
		NpcRegistry.Record record = new NpcRegistry.Record();
		record.id = this.npcId;
		record.origin = "dungeon";
		record.sheet = npcSheet();
		record.currentHp = this.npcHp;
		record.coins = this.npcCoins.copy();
		record.opinion = this.npcOpinion;
		record.alive = !this.npcDead;
		record.helped = this.npcHelped;
		record.healed = this.npcHealedFlag;
		record.robbed = this.npcRobbed;
		record.attacked = this.npcAttacked;
		record.harmed = this.npcHarmed;
		record.timesMet = this.npcTimesMet;
		record.personality = new ArrayList<>(this.npcPersonality);
		record.dialogueVisits = this.npcDialogueVisits;
		record.dialogueVisitsBy = new java.util.LinkedHashMap<>(this.npcDialogueVisitsBy);
		record.dialogueTopicsDone = new ArrayList<>(this.npcDialogueTopicsDone);
		record.dialogueOpinionSeen = new ArrayList<>(this.npcDialogueOpinionSeen);
		return record;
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
