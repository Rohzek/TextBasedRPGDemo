package com.rohzek.rpg.game.town;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.character.classes.Proficiencies;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.npc.NpcRegistry;
import com.rohzek.rpg.game.quest.Quests;
import com.rohzek.rpg.util.AppPaths;
import com.rohzek.rpg.util.Rng;

/**
 * The town, persistent across characters and runs. One JSON file
 * ({@code town.json} in the game home) holds everything that outlives
 * a character:
 *
 * <ul>
 * <li>Rose's finite stock and till. Buying depletes, selling adds --
 * forever, across characters. Better stock arrives as one-time
 * shipments when the town's best-ever boss count crosses thresholds
 * (the old per-character merchant tiers, made persistent), then is
 * finite like everything else. There is exactly one longsword in
 * her shop unless somebody sells her another.</li>
 * <li>Elior's bank: 5 gp access per character (flag on the .char,
 * like the inn room), the stored balance as individual coins
 * persisting across characters, and his
 * conversion reserve. Conversion itself needs no account.</li>
 * <li>Erika's inn room storage. Access is 2 gp per character for
 * that character's lifetime (flag on the .char); the stored items
 * themselves persist across deaths.</li>
 * <li>Each NPC's life, current HP, and opinion of "you" -- opinion
 * persists across characters, because they know. Low opinion means
 * higher prices and fees and worse sell-back.</li>
 * <li>Town history: who has been seen, who died, how many bosses
 * the town has watched fall. Fuel for fourth-wall dialogue.</li>
 * </ul>
 *
 * Killing an NPC is permanent: their services and store are gone
 * until the player deletes town.json (documented in the README --
 * that file IS the town). A corrupt town.json is backed up to
 * town.json.corrupt and a fresh town starts, never silently wiped.
 */
public class Town
{
	/**
	 * Save format version. v2: NPC class/gear upgrade (Erika the
	 * Paladin, geared NPCs). Class and gear live in the TownNpc enum,
	 * not the save, so a v1 town migrates by simply loading: stock,
	 * opinions, deaths, and loot pools are untouched, dead NPCs stay
	 * dead, and living NPCs pick up the new sheet (current HP clamped
	 * to the new maximum). v4: dialogue state. v5: bounty-board
	 * quests (postings, active quests with progress, completion
	 * counts, small-opinion record) and Skye the Recovery Broker
	 * (buyback stock, till, whose loot it is). Older towns migrate
	 * in place: a fresh board is posted and Skye's blanket holds
	 * one lesser potion until somebody dies.
	 */
	public static final int VERSION = 5;
	public static final int BANK_ACCOUNT_FEE_COPPER = 500; // 5 gp access, per character
	public static final int INN_ROOM_FEE_COPPER = 200; // 2 gp, per character

	/** Shipments by tier: item name -> quantity delivered, once. */
	private static final Object[][][] SHIPMENTS =
	{
			// Tier 1: opening stock. Basics, finite.
			{ { "Lesser Potion of Healing", 10 }, { "Lesser Potion of Mana", 10 },
					{ "Dagger", 3 }, { "Shortsword", 2 }, { "Leather Breastplate", 1 },
					{ "Leather Greaves", 1 }, { "Leather Helmet", 1 }, { "Wooden Buckler", 2 },
					{ "Bottle of Cheap Wine", 3 } },
			// Tier 2: after the town's first boss falls.
			{ { "Small Potion of Healing", 10 }, { "Lesser Potion of Healing", 10 },
					{ "Small Potion of Mana", 5 }, { "Longsword", 1 }, { "Mace", 1 },
					{ "Leather Pauldrons", 1 }, { "Leather Gloves", 1 }, { "Leather Boots", 1 },
					{ "Leather Buckler", 1 } },
			// Tier 3: after the second boss.
			{ { "Potion of Healing", 5 }, { "Small Potion of Healing", 5 },
					{ "Studded Leather Breastplate", 1 }, { "Studded Leather Greaves", 1 },
					{ "Studded Leather Helmet", 1 }, { "Iron Buckler", 1 },
					{ "Wooden Kite Shield", 1 }, { "Light Hammer", 1 }, { "Quarterstaff", 1 } },
			// Tier 4: after the third boss. Still not endgame.
			{ { "Large Potion of Healing", 5 }, { "Potion of Healing", 5 },
					{ "Longsword+1", 1 }, { "Iron Breastplate", 1 }, { "Iron Greaves", 1 },
					{ "Iron Helmet", 1 }, { "Leather Kite Shield", 1 },
					{ "Studded Leather Boots", 1 } },
	};
	public static final int MAX_TIER = SHIPMENTS.length;

	private static final String[] TIER_HINTS =
	{
			"\"That's the lot, {name}. Everything on these shelves is everything there is. "
					+ "Kill a boss down there and I'll order in the good stock.\"",
			"\"Better, eh, {name}? One boss down. Another and I'll show you what I keep in the back.\"",
			"\"One more boss, {name}, and you get the top shelf. Mind you don't die first. "
					+ "Again.\"",
			"\"Top shelf, {name}. Anything finer than this, you'll have to pry off something dead.\"",
	};

	/**
	 * Town name a word seed asked for ({@code --seed Meadowhelm}),
	 * set by the entry point before the town first loads. Used only
	 * when a fresh town is created -- no town.json yet, or right
	 * after a town reset deletes it. An existing town keeps its
	 * name forever; a seed never renames it. Null (the default, and
	 * every numeric seed) means the generated name stands.
	 */
	private static String seedTownName;

	/** Record (or clear, with null) the word seed's town name. */
	public static void setSeedTownName(String name)
	{
		seedTownName = name;
	}

	/**
	 * Chosen once at town creation -- the word seed's name when one
	 * was given, otherwise generated; persisted, never renamed.
	 */
	public String name = seedTownName != null
			? seedTownName : TownName.generate();

	// Rose's shop.
	public final Map<String, Integer> roseStock = new LinkedHashMap<>();
	/**
	 * Most of each listing Rose has ever held at once (the denominator
	 * in "(7/10 in stock)"). Shipments and sell-backs raise it when
	 * stock passes the old peak, so the fraction never exceeds 1.
	 */
	public final Map<String, Integer> roseStockMax = new LinkedHashMap<>();
	public Coins roseTill = new Coins(100, 50, 10, 20, 0);
	/** Highest shipment tier delivered (1-based). */
	public int shipmentsDelivered = 0;

	// Elior's bank.
	public boolean bankAccountOpen = false;
	public Coins bankBalance = new Coins();
	/**
	 * Bank interest paid while delving, not yet announced on return
	 * to town (copper). Persisted so a death or quit cannot lose
	 * or double the notice; the interest itself is already in the
	 * balance. See docs/QUESTS.md.
	 */
	public int pendingBankInterestCopper = 0;
	/** Elior's own coin stock, swapped against for conversions/change. */
	public Coins bankReserve = new Coins(500, 200, 50, 50, 5);

	// Erika's inn.
	public final List<String> innStorage = new ArrayList<>();
	public Coins innTill = new Coins(50, 20, 4, 5, 0);
	/** Ali's finite spell scrolls (spell name -> count) and till. */
	public final Map<String, Integer> aliStock = new LinkedHashMap<>();
	/** Ali's version of roseStockMax, per spell scroll. */
	public final Map<String, Integer> aliStockMax = new LinkedHashMap<>();
	public Coins aliTill = new Coins(50, 30, 5, 10, 0);
	public int aliShipmentsDelivered = 0;
	/** Mousey's donation box: church healing payments land here. */
	public Coins churchTill = new Coins(100, 40, 5, 5, 0);

	/**
	 * Lamp the wandering drunk: where he is, what he's doing, and the
	 * few coins to his name. All persist across characters and
	 * deaths, like everything else in town.json.
	 */
	public String lampTileId = "square";
	/** 0 mumbling, 1 asleep, 2 singing. Rerolled when he moves. */
	public int lampMood = 0;
	public Coins lampCoins = new Coins(23, 4, 0, 0, 0);
	/** Coins players have given Lamp, ever. He remembers. */
	public int lampGifts = 0;

	/**
	 * Loot pools by tile id: everything a dead NPC had -- gear, coins,
	 * store stock and till, vault contents, inn storage -- lands here
	 * and stays, across characters and deaths, until a player chooses
	 * to take it piece by piece. Nothing is auto-looted.
	 */
	public final Map<String, LootPool> lootPools = new LinkedHashMap<>();

	public static class LootPool
	{
		public final List<String> items = new ArrayList<>();
		public Coins coins = new Coins();

		public boolean isEmpty()
		{
			return items.isEmpty() && coins.isEmpty();
		}
	}

	public LootPool lootPool(String tileId)
	{
		return this.lootPools.computeIfAbsent(tileId, id -> new LootPool());
	}

	// NPC state, keyed by TownNpc name.
	public final Map<String, NpcState> npcs = new LinkedHashMap<>();

	// History the town remembers.
	public final List<String> charactersSeen = new ArrayList<>();
	public String lastCharacterName = "";
	public String lastDeathName = "";
	public int deaths = 0;

	/** One gravestone: random old stones + memorials for the fallen. */
	public record Gravestone(String name, String epitaph, boolean memorial)
	{
	}

	/**
	 * Church graveyard stones, persisted in town.json. Random stones
	 * are generated once per town; every permadeath (and every town
	 * NPC killed) appends a memorial stone. Town reset clears both
	 * and regenerates the random set.
	 */
	public final List<Gravestone> gravestones = new ArrayList<>();
	/** Best bosses-beaten count of any character the town has seen. */
	public int townBossesBeaten = 0;

	// Bounty board (v5): postings, active quests, completion counts
	// (opinion diminishing), board serial (seeded generation), and
	// the small-opinion anti-farm record. See game/quest/Quests.
	public final List<Quests.Quest> questBoard = new ArrayList<>();
	public final List<Quests.Quest> activeQuests = new ArrayList<>();
	public final Map<String, Integer> questCompletions = new LinkedHashMap<>();
	public int questSerial = 0;
	public final List<String> smallOpinionSeen = new ArrayList<>();

	/**
	 * Skye the Recovery Broker (v5): finite buyback stock -- before
	 * any death, a single lesser potion; after each death, whatever
	 * that character carried (pack + equipped, quest items excluded)
	 * ACCUMULATES on the blanket: unsold stock from earlier deaths
	 * stays available, each item remembering whose it was
	 * (skyeStockSources, parallel to skyeStock). The dead
	 * character's coins are Skye's finder's fee, into the till.
	 * Inn storage and the bank are never touched.
	 */
	public final List<String> skyeStock = new ArrayList<>(List.of("Lesser Potion of Healing"));
	/** Parallel provenance: who each stock item was recovered from ("" = Skye's own). */
	public final List<String> skyeStockSources = new ArrayList<>(List.of(""));
	/** Most recent death stocked; kept for old saves/display. */
	public String skyeStockFrom = "";
	public Coins skyeTill = new Coins(50, 30, 5, 10, 0);

	public static class NpcState
	{
		public boolean alive = true;
		public int opinion = 0;
		public int currentHp;
		/**
		 * Erika's paladin resources remaining (-1 = full). Same rules
		 * as player paladins; persist across fights, restore when she
		 * rests (run ends / character death, like her HP).
		 */
		public int layOnHandsPool = -1;
		public int smiteUses = -1;
		public int greaterSmiteUses = -1;
		/**
		 * Conversation state (v4): total talks, talks per character
		 * name, topics discussed ("character|TOPIC") and kind/rude
		 * follow-ups already used ("character|TOPIC|TONE", the
		 * anti-farm record). Absent in older towns; defaults empty.
		 */
		public int dialogueVisits = 0;
		public final Map<String, Integer> dialogueVisitsBy = new LinkedHashMap<>();
		public final List<String> dialogueTopicsDone = new ArrayList<>();
		public final List<String> dialogueOpinionSeen = new ArrayList<>();

		NpcState(int maxHp)
		{
			this.currentHp = maxHp;
		}
	}

	public Town()
	{
		for (TownNpc npc : TownNpc.values())
		{
			this.npcs.put(npc.name, new NpcState(npc.maxHp));
		}
		deliverShipmentsUpTo(1);
		deliverAliShipmentsUpTo(1);
		this.gravestones.addAll(randomGravestones(this.name));
		Quests.ensureBoard(this);
	}

	/** Seeded random old stones for a fresh town. */
	static List<Gravestone> randomGravestones(String townName)
	{
		String[] first = { "Bram", "Odessa", "Fenwick", "Marla", "Tobias", "Ines",
				"Corin", "Alba", "Rurik", "Selma", "Hob", "Verity" };
		String[] last = { "Thistledown", "Marsh", "Underbough", "Fenner", "Galloway",
				"Rook", "Holloway", "Bramble", "Sorn", "Millow" };
		String[] epitaphs = {
				"Went downstairs. Came back up. Mostly.",
				"Beloved. Stubborn. Right about the well.",
				"She kept the gate. The gate keeps her.",
				"Third time lucky was not.",
				"He owed everyone money and everyone forgave him.",
				"Resting. Do not knock.",
				"She read the warnings. All of them. Twice.",
				"A good neighbor, a terrible delver.",
				"The dungeon sends its regards.",
				"Gone to see what's down there." };
		java.util.Random random = new java.util.Random(townName.hashCode() * 31L + 7);
		List<Gravestone> stones = new ArrayList<>();
		java.util.Set<String> used = new java.util.HashSet<>();
		while (stones.size() < 6)
		{
			String name = first[random.nextInt(first.length)] + " "
					+ last[random.nextInt(last.length)];
			if (used.add(name))
			{
				stones.add(new Gravestone(name,
						epitaphs[random.nextInt(epitaphs.length)], false));
			}
		}
		return stones;
	}

	/** Append a memorial stone for a fallen character or town NPC. */
	public void addMemorial(String name, String epitaph)
	{
		this.gravestones.add(new Gravestone(name, epitaph, true));
	}

	/** Most recent memorial stone, or null. */
	public Gravestone newestMemorial()
	{
		for (int i = this.gravestones.size() - 1; i >= 0; i--)
		{
			if (this.gravestones.get(i).memorial())
			{
				return this.gravestones.get(i);
			}
		}
		return null;
	}

	// ------------------------------------------------------------------
	// NPC state and opinion
	// ------------------------------------------------------------------

	public NpcState state(TownNpc npc)
	{
		return this.npcs.get(npc.name);
	}

	public boolean alive(TownNpc npc)
	{
		return state(npc).alive;
	}

	public int opinion(TownNpc npc)
	{
		return state(npc).opinion;
	}

	/** Record a conversation opening; returns this character's visit count. */
	public int noteDialogueVisit(TownNpc npc, String characterName)
	{
		NpcState state = state(npc);
		state.dialogueVisits++;
		int visits = state.dialogueVisitsBy.getOrDefault(characterName, 0) + 1;
		state.dialogueVisitsBy.put(characterName, visits);
		return visits;
	}

	/** Conversations this character has had with this NPC. */
	public int dialogueVisitsFor(TownNpc npc, String characterName)
	{
		return state(npc).dialogueVisitsBy.getOrDefault(characterName, 0);
	}

	public void adjustOpinion(TownNpc npc, int delta)
	{
		NpcState state = state(npc);
		state.opinion = Math.max(-100, Math.min(100, state.opinion + delta));
	}

	public static String opinionLabel(int opinion)
	{
		if (opinion >= 20)
		{
			return "fond of you";
		}
		if (opinion >= 0)
		{
			return "neutral";
		}
		if (opinion >= -19)
		{
			return "wary of you";
		}
		if (opinion >= -49)
		{
			return "hostile to you";
		}
		return "furious with you";
	}

	/**
	 * Price multiplier from opinion: fond -5%, neutral list price,
	 * wary +10%, hostile +25%, furious +50%. Applies to Rose's prices
	 * and to bank/inn fees.
	 */
	public double priceMultiplier(TownNpc npc)
	{
		int opinion = opinion(npc);
		if (opinion >= 20)
		{
			return 0.95;
		}
		if (opinion >= 0)
		{
			return 1.0;
		}
		if (opinion >= -19)
		{
			return 1.10;
		}
		if (opinion >= -49)
		{
			return 1.25;
		}
		return 1.50;
	}

	/** Sell-back fraction of value: 50% at neutral, worse when disliked. */
	public double sellFraction(TownNpc npc)
	{
		int opinion = opinion(npc);
		if (opinion >= 20)
		{
			return 0.55;
		}
		if (opinion >= 0)
		{
			return 0.50;
		}
		if (opinion >= -19)
		{
			return 0.45;
		}
		if (opinion >= -49)
		{
			return 0.35;
		}
		return 0.25;
	}

	public int buyPriceCopper(Item item)
	{
		return Math.max(1, (int) Math.ceil(Money.priceCopper(item) * priceMultiplier(TownNpc.ROSE) - 1e-9));
	}

	public int sellPriceCopper(Item item)
	{
		return Math.max(1, (int) Math.floor(Money.priceCopper(item) * sellFraction(TownNpc.ROSE) + 1e-9));
	}

	public int feeCopper(TownNpc npc, int baseCopper)
	{
		return Math.max(1, (int) Math.ceil(baseCopper * priceMultiplier(npc) - 1e-9));
	}

	// ------------------------------------------------------------------
	// Rose's finite stock and shipments
	// ------------------------------------------------------------------

	/** Deliver any shipments the town's boss count has earned. */
	public void deliverShipmentsUpTo(int tier)
	{
		int target = Math.max(1, Math.min(MAX_TIER, tier));
		while (this.shipmentsDelivered < target)
		{
			this.shipmentsDelivered++;
			for (Object[] entry : SHIPMENTS[this.shipmentsDelivered - 1])
			{
				String name = (String) entry[0];
				int quantity = (Integer) entry[1];
				this.roseStock.merge(name, quantity, Integer::sum);
				noteStockPeak(this.roseStock, this.roseStockMax, name);
			}
		}
	}

	private static final String[][] ALI_SHIPMENTS =
	{
			{ "Fire Bolt", "Eldritch Blast", "Sacred Flame", "Produce Flame", "Vicious Mockery",
					"Ray of Frost", "Light", "Cure Wounds", "Healing Word", "Magic Missile",
					"Shield", "Mage Armor", "Guiding Bolt", "Thunderwave", "Hunter's Mark",
					"Hex" },
			{ "Scorching Ray", "Hold Person", "Prayer of Healing", "Moonbeam", "Cure Wounds",
					"Magic Missile" },
			{ "Fireball", "Lightning Bolt", "Mass Healing Word" },
			{ "Fireball", "Hold Person", "Scorching Ray" },
	};

	public void deliverAliShipmentsUpTo(int tier)
	{
		int target = Math.max(1, Math.min(ALI_SHIPMENTS.length, tier));
		while (this.aliShipmentsDelivered < target)
		{
			this.aliShipmentsDelivered++;
			for (String spell : ALI_SHIPMENTS[this.aliShipmentsDelivered - 1])
			{
				this.aliStock.merge(spell, 1, Integer::sum);
				noteStockPeak(this.aliStock, this.aliStockMax, spell);
			}
		}
	}

	/** Note a character's progress; may trigger a shipment. True if one arrived. */
	public boolean noteBossesBeaten(int bossesBeaten)
	{
		if (bossesBeaten <= this.townBossesBeaten)
		{
			return false;
		}
		this.townBossesBeaten = bossesBeaten;
		int before = this.shipmentsDelivered;
		deliverShipmentsUpTo(1 + bossesBeaten);
		deliverAliShipmentsUpTo(1 + bossesBeaten);
		// Boss milestone: the board rerolls its unaccepted postings.
		Quests.refreshBoard(this);
		return this.shipmentsDelivered > before;
	}

	public String tierHint(Character character)
	{
		int tier = Math.max(1, Math.min(MAX_TIER, this.shipmentsDelivered));
		return TIER_HINTS[tier - 1].replace("{name}", character.name);
	}

	// ------------------------------------------------------------------
	// Lamp, wandering
	// ------------------------------------------------------------------

	/**
	 * Tiles Lamp drifts through, weighted: inn/square/alley most,
	 * streets/well/market often, gate and church porch rarely. The
	 * shop, bank, spell shop, and graveyard stay Lamp-free -- their
	 * keepers shoo him out, and even Lamp respects the graveyard.
	 * He never enters the dungeon.
	 */
	private static final Map<String, Integer> LAMP_TILES = Map.of(
			"inn", 3, "square", 3, "alley", 3, "well", 2, "market", 2,
			"north-street", 2, "south-street", 2, "gate", 1, "church", 1);

	public boolean lampHere(String tileId)
	{
		return alive(TownNpc.LAMP) && this.lampTileId.equals(tileId);
	}

	/**
	 * One step of Lamp's random walk, called as the player moves and
	 * acts around town. Usually he stays put; sometimes he ambles to
	 * an adjacent Lamp tile and his mood rerolls. True if he moved.
	 */
	public boolean wanderLamp()
	{
		if (!alive(TownNpc.LAMP) || Rng.nextInt(100) >= 55)
		{
			return false;
		}
		List<TownMap.Tile> options = new ArrayList<>();
		for (TownMap.Tile next : TownMap.exits(TownMap.byId(this.lampTileId)).values())
		{
			int weight = LAMP_TILES.getOrDefault(next.id, 0);
			for (int i = 0; i < weight; i++)
			{
				options.add(next);
			}
		}
		if (options.isEmpty())
		{
			return false;
		}
		this.lampTileId = options.get(Rng.nextInt(options.size())).id;
		int mood = Rng.nextInt(100);
		this.lampMood = mood < 30 ? 1 : mood < 50 ? 2 : 0;
		return true;
	}

	/** How Lamp presents on this tile, for the tile description. */
	public String lampPresenceLine()
	{
		String where = switch (this.lampTileId)
		{
		case "well" -> "against the well";
		case "inn" -> "by the inn door, where the warm air spills out";
		case "alley" -> "among the alley crates";
		case "market" -> "under a market stall awning";
		case "church" -> "on the church steps";
		case "gate" -> "by the gatepost, watching the stairs";
		case "square" -> "on a square bench";
		default -> "against a street wall";
		};
		return switch (this.lampMood)
		{
		case 1 -> "Lamp the Drunk is asleep " + where + ", bottle cradled like a lute.";
		case 2 -> "Lamp the Drunk is singing " + where
				+ ", cracked lute and all. It is almost in tune.";
		default -> "Lamp the Drunk is mumbling " + where
				+ ", mid-conversation with nobody. Opinion of you: "
				+ opinionLabel(opinion(TownNpc.LAMP)) + ".";
		};
	}

	/** Stock listings with quantity > 0, in shelf order. */
	public List<String> stockNames()
	{
		List<String> names = new ArrayList<>();
		for (Map.Entry<String, Integer> entry : this.roseStock.entrySet())
		{
			if (entry.getValue() > 0)
			{
				names.add(entry.getKey());
			}
		}
		return names;
	}

	public int stockQuantity(String itemName)
	{
		return this.roseStock.getOrDefault(itemName, 0);
	}

	/** Every Rose listing ever stocked, sold-out ones included. */
	public List<String> stockListings()
	{
		return new ArrayList<>(this.roseStock.keySet());
	}

	private static void noteStockPeak(Map<String, Integer> stock,
			Map<String, Integer> peaks, String name)
	{
		peaks.merge(name, stock.getOrDefault(name, 0), Math::max);
	}

	/**
	 * "(7/10 in stock)" -- current over most-ever-held, so a listing
	 * reads as availability, never as a quantity handed over. Sold
	 * out says so: "(0/10 in stock -- sold out)".
	 */
	public String stockNotation(String itemName)
	{
		return notation(stockQuantity(itemName),
				this.roseStockMax.getOrDefault(itemName, stockQuantity(itemName)));
	}

	/** Ali's scroll version of stockNotation. */
	public String aliStockNotation(String spellName)
	{
		int quantity = this.aliStock.getOrDefault(spellName, 0);
		return notation(quantity, this.aliStockMax.getOrDefault(spellName, quantity));
	}

	private static String notation(int quantity, int peak)
	{
		int max = Math.max(peak, quantity);
		return "(" + quantity + "/" + max + " in stock"
				+ (quantity <= 0 ? " -- sold out" : "") + ")";
	}

	/**
	 * Buy one of a stocked item. Real coins move purse -> till with
	 * accurate change; stock decrements. Returns a player message.
	 */
	public String buyFromRose(Character character, Item stockItem)
	{
		if (!alive(TownNpc.ROSE))
		{
			return "The shop is empty. Rose is gone.";
		}
		if (stockQuantity(stockItem.name) < 1)
		{
			return "\"Sold out, " + character.name + ". That was the last one there is.\"";
		}
		int price = buyPriceCopper(stockItem);
		Coins purse = character.inventory.coins();
		if (purse.totalCopper() < price)
		{
			return "\"That's " + Money.describeCopper(price) + ", " + character.name
					+ ", and your purse says otherwise.\"";
		}
		Coins.Transaction transaction = Coins.pay(purse, this.roseTill, price);
		if (transaction == null)
		{
			return "\"I can't make change for that, " + character.name
					+ ". Smaller coins, or see Elior about breaking them.\"";
		}
		character.inventory.setCoins(purse);
		character.inventory.items.add(stockItem.copy());
		this.roseStock.merge(stockItem.name, -1, Integer::sum);
		String message = "You buy the " + stockItem.name + " for " + Money.describeCopper(price)
				+ ". " + transaction.describe("You hand over") + " Purse: "
				+ Money.describePurse(character.inventory) + ".";
		// Buying is unrestricted; using it may not be. Rose says so.
		if (!Proficiencies.canEquip(character.className(), stockItem))
		{
			message += " Rose raises an eyebrow. \"You know a " + character.className()
					+ " can't actually use that, " + character.name
					+ "? Your coin, your pack, your problem.\"";
		}
		return message;
	}

	/**
	 * Sell a backpack item to Rose. Paid in real coins from her till;
	 * the item joins her finite stock for the next character.
	 */
	public String sellToRose(Character character, Item item)
	{
		if (!alive(TownNpc.ROSE))
		{
			return "The shop is empty. Rose is gone.";
		}
		if (!character.inventory.items.contains(item))
		{
			return "\"You'd have to unequip that first, " + character.name + ".\"";
		}
		if (Quests.isQuestItem(item.name))
		{
			return "\"That is spoken for, " + character.name + " -- board work. "
					+ "I don't buy quest items, and you don't want to explain selling one.\"";
		}
		int price = sellPriceCopper(item);
		Coins purse = character.inventory.coins();
		Coins.Transaction transaction = Coins.payout(this.roseTill, purse, price);
		if (transaction == null)
		{
			return "\"My till can't cover that right now, " + character.name
					+ " -- not in coin I can actually hand you. Try me after someone buys something.\"";
		}
		character.inventory.setCoins(purse);
		character.inventory.items.remove(item);
		this.roseStock.merge(item.name, 1, Integer::sum);
		noteStockPeak(this.roseStock, this.roseStockMax, item.name);
		String message = "You sell the " + item.name + " for " + Money.describeCopper(price)
				+ ". " + transaction.describe("Rose pays") + " Purse: "
				+ Money.describePurse(character.inventory) + ".";
		// A rare find (10 gp+) warms Rose, capped per character.
		if (item.value >= 10.0
				&& Quests.smallOpinion(this, TownNpc.ROSE, character.name, "sell-rare", 3) > 0)
		{
			message += " Rose turns it over twice. \"Now that is a find, " + character.name
					+ ".\" (Rose's opinion of " + character.name + ": "
					+ opinionLabel(opinion(TownNpc.ROSE)) + ".)";
		}
		return message;
	}

	// ------------------------------------------------------------------
	// Skye the Recovery Broker (buyback at the gate / dungeon entrance)
	// ------------------------------------------------------------------

	public boolean skyeHere(String tileId)
	{
		return alive(TownNpc.SKYE) && "gate".equals(tileId);
	}

	/** Buyback price: 150% of value, opinion-adjusted like any fee. */
	public int skyePriceCopper(Item item)
	{
		return Math.max(1, (int) Math.ceil(
				Money.priceCopper(item) * 1.5 * priceMultiplier(TownNpc.SKYE) - 1e-9));
	}


	/**
	 * Skye's generosity (Erika): when the blanket holds more than
	 * the threshold, the excess (capped at 4) is FREE to claim --
	 * cheapest and most-duplicated items first -- so stock stays
	 * low across many deaths. Fond opinion lowers the threshold
	 * to 5 (more free, sooner); hostile raises it to 8. Recalculated
	 * from current stock every time, so purchases and deaths move
	 * the free set naturally; each free item is finite, claimed once.
	 */
	public int skyeGenerosityThreshold()
	{
		int opinion = opinion(TownNpc.SKYE);
		return opinion >= 20 ? 5 : opinion <= -20 ? 8 : 6;
	}

	public int skyeFreeCount()
	{
		return Math.max(0, Math.min(4,
				this.skyeStock.size() - skyeGenerosityThreshold()));
	}

	/** Indexes into skyeStock currently free to claim. */
	public List<Integer> skyeFreeIndexes()
	{
		int free = skyeFreeCount();
		List<Integer> indexes = new ArrayList<>();
		if (free == 0)
		{
			return indexes;
		}
		Map<String, Integer> counts = skyeStockGrouped();
		List<Integer> order = new ArrayList<>();
		for (int i = 0; i < this.skyeStock.size(); i++)
		{
			order.add(i);
		}
		order.sort((a, b) -> {
			String nameA = this.skyeStock.get(a);
			String nameB = this.skyeStock.get(b);
			int byDuplicates = Integer.compare(
					counts.getOrDefault(nameB, 0), counts.getOrDefault(nameA, 0));
			if (byDuplicates != 0)
			{
				return byDuplicates;
			}
			Item itemA = Items.byName(nameA);
			Item itemB = Items.byName(nameB);
			int priceA = itemA == null ? Integer.MAX_VALUE : skyePriceCopper(itemA);
			int priceB = itemB == null ? Integer.MAX_VALUE : skyePriceCopper(itemB);
			int byPrice = Integer.compare(priceA, priceB);
			return byPrice != 0 ? byPrice : Integer.compare(a, b);
		});
		indexes.addAll(order.subList(0, free));
		return indexes;
	}

	public int skyeFreeCountFor(String itemName)
	{
		int count = 0;
		for (int index : skyeFreeIndexes())
		{
			if (this.skyeStock.get(index).equals(itemName))
			{
				count++;
			}
		}
		return count;
	}

	/** Price to claim one of this item now: 0 when a free one waits. */
	public int skyeEffectivePriceCopper(Item item)
	{
		return skyeFreeCountFor(item.name) > 0 ? 0 : skyePriceCopper(item);
	}

	public String skyeGenerosityLine()
	{
		int free = skyeFreeCount();
		if (free == 0)
		{
			return "";
		}
		return "\"Blanket's getting heavy, and I am not a warehouse. "
				+ free + " item(s) on it are free to a good home -- "
				+ "cheapest first, no catch but the carrying.\"";
	}

	/**
	 * Restock rule: the single starter potion returns when a new run
	 * begins and the blanket is empty. Death stock (with its own
	 * potion) does not restock piecemeal; the next death replaces it.
	 */
	public void ensureSkyePotion()
	{
		if (alive(TownNpc.SKYE) && this.skyeStock.isEmpty())
		{
			this.skyeStock.add("Lesser Potion of Healing");
			this.skyeStockSources.add("");
			this.skyeStockFrom = "";
		}
	}

	/** Stock grouped by item name: name -> count, insertion order. */
	public Map<String, Integer> skyeStockGrouped()
	{
		Map<String, Integer> grouped = new LinkedHashMap<>();
		for (String name : this.skyeStock)
		{
			grouped.merge(name, 1, Integer::sum);
		}
		return grouped;
	}

	/** Whose recoveries of this item are on the blanket, distinct. */
	public List<String> skyeStockSourcesFor(String itemName)
	{
		List<String> sources = new ArrayList<>();
		for (int i = 0; i < this.skyeStock.size(); i++)
		{
			if (this.skyeStock.get(i).equals(itemName) && i < this.skyeStockSources.size())
			{
				String source = this.skyeStockSources.get(i);
				if (!source.isEmpty() && !sources.contains(source))
				{
					sources.add(source);
				}
			}
		}
		return sources;
	}

	/**
	 * A character died: Skye recovers what they carried -- pack and
	 * equipped, quest items excluded (those return to the board with
	 * their quest) -- and stocks it at a markup, accumulating
	 * with unsold stock from earlier deaths. One lesser potion is
	 * kept on the blanket (topped up only when none remains). Their coins are Skye's
	 * finder's fee. No Skye, no recovery: the loot is simply gone.
	 */
	public void stockSkyeFromDeath(Character dead)
	{
		if (!alive(TownNpc.SKYE))
		{
			return;
		}
		List<String> recovered = new ArrayList<>();
		for (Item item : dead.inventory.items)
		{
			if (!Quests.isQuestItem(item.name))
			{
				recovered.add(item.name);
			}
		}
		if (dead.inventory.main_hand != null && !dead.inventory.main_hand.name.isEmpty()
				&& !Quests.isQuestItem(dead.inventory.main_hand.name))
		{
			recovered.add(dead.inventory.main_hand.name);
		}
		if (dead.inventory.off_hand != null && !dead.inventory.off_hand.name.isEmpty()
				&& !Quests.isQuestItem(dead.inventory.off_hand.name))
		{
			recovered.add(dead.inventory.off_hand.name);
		}
		for (com.rohzek.rpg.game.items.Armor piece : dead.inventory.armor)
		{
			if (!Quests.isQuestItem(piece.name))
			{
				recovered.add(piece.name);
			}
		}
		this.skyeTill.addAll(dead.inventory.coins());
		for (String name : recovered)
		{
			this.skyeStock.add(name);
			this.skyeStockSources.add(dead.name);
		}
		if (!this.skyeStock.contains("Lesser Potion of Healing"))
		{
			this.skyeStock.add("Lesser Potion of Healing");
			this.skyeStockSources.add("");
		}
		this.skyeStockFrom = dead.name;
	}

	/** Grouped blanket listing: "Dagger x2 (from A, B), Potion". */
	public String skyeStockSummary()
	{
		List<String> parts = new ArrayList<>();
		for (Map.Entry<String, Integer> entry : skyeStockGrouped().entrySet())
		{
			List<String> sources = skyeStockSourcesFor(entry.getKey());
			int freeHere = skyeFreeCountFor(entry.getKey());
			parts.add(entry.getKey()
					+ (entry.getValue() > 1 ? " x" + entry.getValue() : "")
					+ (freeHere > 0 ? " (" + freeHere + " FREE)" : "")
					+ (sources.isEmpty() ? ""
							: " (from " + String.join(", ", sources) + ")"));
		}
		return String.join(", ", parts);
	}

	/** Buy one item back from Skye. Real coins purse -> till. */
	public String buyFromSkye(Character character, Item item)
	{
		if (!alive(TownNpc.SKYE))
		{
			return "The blanket at the gate is empty. Skye is gone, and so is the buyback.";
		}
		if (!this.skyeStock.contains(item.name))
		{
			return "\"Not on the blanket, " + character.name + ". What you see is what "
					+ "came back up.\"";
		}
		int price = skyeEffectivePriceCopper(item);
		Coins purse = character.inventory.coins();
		if (purse.totalCopper() < price)
		{
			return "\"That is " + Money.describeCopper(price) + ", " + character.name
					+ ". Recovery is not charity.\"";
		}
		Coins.Transaction transaction = Coins.pay(purse, this.skyeTill, price);
		if (transaction == null)
		{
			return "\"I cannot make change for that, " + character.name
					+ ". Smaller coins, or see Elior.\"";
		}
		character.inventory.setCoins(purse);
		// Claim a free instance first when one is marked free.
		int stockIndex = this.skyeStock.indexOf(item.name);
		for (int freeIndex : skyeFreeIndexes())
		{
			if (this.skyeStock.get(freeIndex).equals(item.name))
			{
				stockIndex = freeIndex;
				break;
			}
		}
		this.skyeStock.remove(stockIndex);
		if (stockIndex >= 0 && stockIndex < this.skyeStockSources.size())
		{
			this.skyeStockSources.remove(stockIndex);
		}
		character.inventory.items.add(item.copy());
		if (price == 0)
		{
			return "Skye waves the coins away. \"Free, " + character.name
					+ ". Blanket was getting heavy.\" You take the "
					+ item.name + ". Purse: "
					+ Money.describePurse(character.inventory) + ".";
		}
		return "You buy back the " + item.name + " for " + Money.describeCopper(price)
				+ ". " + transaction.describe("You hand over") + " Purse: "
				+ Money.describePurse(character.inventory) + ".";
	}

	// ------------------------------------------------------------------
	// Bank interest: 2% per boss floor cleared
	// ------------------------------------------------------------------

	/** Interest cap per floor cleared (anti-farm): 5 gp. */
	public static final int BANK_INTEREST_CAP_COPPER = 500;

	/**
	 * Interest for one cleared floor on a balance: 2%, rounded
	 * down to copper, minimum 1 cp once the balance reaches 50 cp,
	 * capped per clear. Pure math, identical in both engines.
	 */
	public static int bankInterestFor(int balanceCopper)
	{
		if (balanceCopper < 50)
		{
			return 0;
		}
		return Math.min(BANK_INTEREST_CAP_COPPER,
				Math.max(1, balanceCopper * 2 / 100));
	}

	/**
	 * Pay one floor-clear's interest into the stored balance as
	 * exact canonical coins. Only with an open account and a
	 * positive balance. Returns copper paid (0 = none). The caller
	 * (descend/leave after a boss) is the once-per-clear gate:
	 * descending resets the boss flag and leaving ends the run,
	 * so save/resume cannot double-pay a floor.
	 */
	public int payBankInterest()
	{
		if (!this.bankAccountOpen || this.bankBalance.totalCopper() <= 0)
		{
			return 0;
		}
		int amount = bankInterestFor(this.bankBalance.totalCopper());
		if (amount <= 0)
		{
			return 0;
		}
		this.bankBalance.addAll(Coins.canonical(amount));
		this.pendingBankInterestCopper += amount;
		return amount;
	}

	// ------------------------------------------------------------------
	// History
	// ------------------------------------------------------------------

	/** Record a character arriving in town. True if the town knows this face. */
	public boolean noteCharacterSeen(String name)
	{
		boolean known = this.charactersSeen.contains(name);
		if (!known)
		{
			this.charactersSeen.add(name);
		}
		this.lastCharacterName = name;
		return known;
	}

	public void noteDeath(String name)
	{
		this.deaths++;
		this.lastDeathName = name;
		// Time passes while the next character is rolled up: wounds close.
		for (TownNpc npc : TownNpc.values())
		{
			NpcState state = state(npc);
			if (state.alive)
			{
				state.currentHp = npc.maxHp;
				state.layOnHandsPool = -1;
				state.smiteUses = -1;
				state.greaterSmiteUses = -1;
			}
		}
	}

	/** A run ended (left the dungeon): NPCs rest and heal. */
	public void noteRunEnded()
	{
		for (TownNpc npc : TownNpc.values())
		{
			NpcState state = state(npc);
			if (state.alive)
			{
				state.currentHp = npc.maxHp;
				state.layOnHandsPool = -1;
				state.smiteUses = -1;
				state.greaterSmiteUses = -1;
			}
		}
	}

	// ------------------------------------------------------------------
	// Persistence: town.json in the game home, atomic write
	// ------------------------------------------------------------------

	public static Path townFile()
	{
		return AppPaths.baseDir().resolve("town.json");
	}

	public static Town load()
	{
		Town town = load(townFile());
		town.syncNpcSheets();
		return town;
	}

	/**
	 * Mirror Rose/Elior/Erika into npcs/town-<name>.npc. town.json
	 * stays authoritative for town services/state; these sheets are
	 * the registry copies every generated NPC gets.
	 */
	public void syncNpcSheets()
	{
		for (TownNpc npc : TownNpc.values())
		{
			NpcRegistry.Record record = new NpcRegistry.Record();
			record.id = "town-" + npc.name.toLowerCase(java.util.Locale.ROOT);
			record.origin = "town";
			record.sheet = npc.toSheet();
			NpcState state = state(npc);
			record.currentHp = state.currentHp;
			record.opinion = state.opinion;
			record.alive = state.alive;
			// town.json is authoritative for town dialogue state.
			record.dialogueVisits = state.dialogueVisits;
			record.dialogueVisitsBy = new LinkedHashMap<>(state.dialogueVisitsBy);
			record.dialogueTopicsDone = new ArrayList<>(state.dialogueTopicsDone);
			record.dialogueOpinionSeen = new ArrayList<>(state.dialogueOpinionSeen);
			record.coins = switch (npc)
			{
			case ROSE -> this.roseTill.copy();
			case ELIOR -> this.bankReserve.copy();
			case ERIKA -> this.innTill.copy();
			case ALI -> this.aliTill.copy();
			case MOUSEY -> this.churchTill.copy();
			case LAMP -> this.lampCoins.copy();
			case SKYE -> this.skyeTill.copy();
			};
			NpcRegistry.Record existing = NpcRegistry.byId(record.id);
			if (existing != null)
			{
				record.helped = existing.helped;
				record.healed = existing.healed;
				record.robbed = existing.robbed;
				record.attacked = existing.attacked;
				record.harmed = existing.harmed;
				record.timesMet = existing.timesMet;
				record.lastCharacter = existing.lastCharacter;
			}
			NpcRegistry.write(record);
		}
	}

	public static Town load(Path file)
	{
		if (!Files.exists(file))
		{
			return new Town();
		}
		try
		{
			return fromJson(Files.readString(file, StandardCharsets.UTF_8));
		} catch (IOException | RuntimeException e)
		{
			// Never silently wipe the town: keep the corrupt file.
			try
			{
				Files.move(file, file.resolveSibling("town.json.corrupt"),
						StandardCopyOption.REPLACE_EXISTING);
			} catch (IOException ignored)
			{
				// Best effort; a fresh town still starts below.
			}
			System.err.println("town.json could not be read (" + e.getMessage()
					+ "); backed up to town.json.corrupt and a fresh town started.");
			return new Town();
		}
	}

	public void save()
	{
		save(townFile());
		syncNpcSheets();
	}

	public void save(Path file)
	{
		try
		{
			Files.createDirectories(file.getParent());
			Path temp = file.resolveSibling(file.getFileName() + ".tmp");
			Files.writeString(temp, toJson(), StandardCharsets.UTF_8);
			try
			{
				Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE,
						StandardCopyOption.REPLACE_EXISTING);
			} catch (IOException notAtomic)
			{
				Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
			}
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	public String toJson()
	{
		JsonObject json = new JsonObject();
		json.addProperty("version", VERSION);
		json.addProperty("name", this.name);
		JsonObject stock = new JsonObject();
		for (Map.Entry<String, Integer> entry : this.roseStock.entrySet())
		{
			stock.addProperty(entry.getKey(), entry.getValue());
		}
		json.add("rose_stock", stock);
		JsonObject stockMax = new JsonObject();
		for (Map.Entry<String, Integer> entry : this.roseStockMax.entrySet())
		{
			stockMax.addProperty(entry.getKey(), entry.getValue());
		}
		json.add("rose_stock_max", stockMax);
		json.add("rose_till", coinsJson(this.roseTill));
		json.addProperty("shipments_delivered", this.shipmentsDelivered);
		json.addProperty("bank_account_open", this.bankAccountOpen);
		json.add("bank_balance", coinsJson(this.bankBalance));
		json.addProperty("bank_interest_pending", this.pendingBankInterestCopper);
		json.add("bank_reserve", coinsJson(this.bankReserve));
		JsonArray storage = new JsonArray();
		for (String name : this.innStorage)
		{
			storage.add(name);
		}
		json.add("inn_storage", storage);
		json.add("inn_till", coinsJson(this.innTill));
		JsonObject aliStockJson = new JsonObject();
		for (Map.Entry<String, Integer> entry : this.aliStock.entrySet())
		{
			aliStockJson.addProperty(entry.getKey(), entry.getValue());
		}
		json.add("ali_stock", aliStockJson);
		JsonObject aliStockMaxJson = new JsonObject();
		for (Map.Entry<String, Integer> entry : this.aliStockMax.entrySet())
		{
			aliStockMaxJson.addProperty(entry.getKey(), entry.getValue());
		}
		json.add("ali_stock_max", aliStockMaxJson);
		json.add("ali_till", coinsJson(this.aliTill));
		json.addProperty("ali_shipments_delivered", this.aliShipmentsDelivered);
		json.add("church_till", coinsJson(this.churchTill));
		json.addProperty("lamp_tile", this.lampTileId);
		json.addProperty("lamp_mood", this.lampMood);
		json.add("lamp_coins", coinsJson(this.lampCoins));
		json.addProperty("lamp_gifts", this.lampGifts);
		JsonObject npcsJson = new JsonObject();
		for (TownNpc npc : TownNpc.values())
		{
			NpcState state = state(npc);
			JsonObject npcJson = new JsonObject();
			npcJson.addProperty("alive", state.alive);
			npcJson.addProperty("opinion", state.opinion);
			npcJson.addProperty("current_hp", state.currentHp);
			npcJson.addProperty("lay_on_hands_pool", state.layOnHandsPool);
			npcJson.addProperty("smite_uses", state.smiteUses);
			npcJson.addProperty("greater_smite_uses", state.greaterSmiteUses);
			npcJson.addProperty("dialogue_visits", state.dialogueVisits);
			JsonObject visitsBy = new JsonObject();
			for (Map.Entry<String, Integer> entry : state.dialogueVisitsBy.entrySet())
			{
				visitsBy.addProperty(entry.getKey(), entry.getValue());
			}
			npcJson.add("dialogue_visits_by", visitsBy);
			JsonArray topicsDone = new JsonArray();
			for (String key : state.dialogueTopicsDone)
			{
				topicsDone.add(key);
			}
			npcJson.add("dialogue_topics_done", topicsDone);
			JsonArray opinionSeen = new JsonArray();
			for (String key : state.dialogueOpinionSeen)
			{
				opinionSeen.add(key);
			}
			npcJson.add("dialogue_opinion_seen", opinionSeen);
			npcsJson.add(npc.name, npcJson);
		}
		json.add("npcs", npcsJson);
		JsonObject pools = new JsonObject();
		for (Map.Entry<String, LootPool> entry : this.lootPools.entrySet())
		{
			JsonObject pool = new JsonObject();
			JsonArray poolItems = new JsonArray();
			for (String name : entry.getValue().items)
			{
				poolItems.add(name);
			}
			pool.add("items", poolItems);
			pool.add("coins", coinsJson(entry.getValue().coins));
			pools.add(entry.getKey(), pool);
		}
		json.add("loot_pools", pools);
		JsonArray seen = new JsonArray();
		for (String name : this.charactersSeen)
		{
			seen.add(name);
		}
		json.add("characters_seen", seen);
		json.addProperty("last_character", this.lastCharacterName);
		json.addProperty("last_death", this.lastDeathName);
		json.addProperty("deaths", this.deaths);
		json.addProperty("town_bosses_beaten", this.townBossesBeaten);
		JsonArray stones = new JsonArray();
		for (Gravestone stone : this.gravestones)
		{
			JsonObject stoneJson = new JsonObject();
			stoneJson.addProperty("name", stone.name());
			stoneJson.addProperty("epitaph", stone.epitaph());
			stoneJson.addProperty("memorial", stone.memorial());
			stones.add(stoneJson);
		}
		json.add("gravestones", stones);
		// v5: bounty board + Skye.
		json.add("quest_board", questsJson(this.questBoard));
		json.add("active_quests", questsJson(this.activeQuests));
		JsonObject completions = new JsonObject();
		for (Map.Entry<String, Integer> entry : this.questCompletions.entrySet())
		{
			completions.addProperty(entry.getKey(), entry.getValue());
		}
		json.add("quest_completions", completions);
		json.addProperty("quest_serial", this.questSerial);
		JsonArray smallOpinion = new JsonArray();
		for (String key : this.smallOpinionSeen)
		{
			smallOpinion.add(key);
		}
		json.add("small_opinion_seen", smallOpinion);
		JsonArray skyeStockJson = new JsonArray();
		for (String name : this.skyeStock)
		{
			skyeStockJson.add(name);
		}
		json.add("skye_stock", skyeStockJson);
		JsonArray skyeSourcesJson = new JsonArray();
		for (int i = 0; i < this.skyeStock.size(); i++)
		{
			skyeSourcesJson.add(i < this.skyeStockSources.size()
					? this.skyeStockSources.get(i) : "");
		}
		json.add("skye_stock_sources", skyeSourcesJson);
		json.addProperty("skye_stock_from", this.skyeStockFrom);
		json.add("skye_till", coinsJson(this.skyeTill));
		Gson gson = new GsonBuilder().setPrettyPrinting().create();
		return gson.toJson(json);
	}

	public static Town fromJson(String text)
	{
		JsonObject json = JsonParser.parseString(text).getAsJsonObject();
		Town town = new Town();
		// Migration: towns saved before names existed get one on first
		// load and keep it forever after (saved back on next save).
		town.name = json.has("name") && !json.get("name").getAsString().isBlank()
				? json.get("name").getAsString() : TownName.generate();
		town.roseStock.clear();
		JsonObject stock = json.getAsJsonObject("rose_stock");
		for (Map.Entry<String, JsonElement> entry : stock.entrySet())
		{
			town.roseStock.put(entry.getKey(), entry.getValue().getAsInt());
		}
		town.roseTill = coinsFromJson(json.getAsJsonObject("rose_till"));
		town.shipmentsDelivered = json.get("shipments_delivered").getAsInt();
		town.roseStockMax.clear();
		if (json.has("rose_stock_max"))
		{
			for (Map.Entry<String, JsonElement> entry : json.getAsJsonObject("rose_stock_max")
					.entrySet())
			{
				town.roseStockMax.put(entry.getKey(), entry.getValue().getAsInt());
			}
		} else
		{
			// Pre-notation save: rebuild peaks from every shipment the
			// town has received, so "(3/10 in stock)" keeps its 10.
			for (int tier = 0; tier < Math.min(town.shipmentsDelivered, SHIPMENTS.length); tier++)
			{
				for (Object[] entry : SHIPMENTS[tier])
				{
					town.roseStockMax.merge((String) entry[0], (Integer) entry[1],
							Integer::sum);
				}
			}
		}
		// v5 migration: cheap wine joined Rose's tier-1 stock (Lamp's
		// quest). Towns that predate it get the listing once; a
		// sold-out listing (quantity 0) is left sold out.
		if (!town.roseStock.containsKey("Bottle of Cheap Wine"))
		{
			town.roseStock.put("Bottle of Cheap Wine", 3);
		}
		for (String name : town.roseStock.keySet())
		{
			noteStockPeak(town.roseStock, town.roseStockMax, name);
		}
		town.bankAccountOpen = json.get("bank_account_open").getAsBoolean();
		town.bankBalance = coinsFromJson(json.getAsJsonObject("bank_balance"));
		town.pendingBankInterestCopper = getOrZero(json, "bank_interest_pending");
		town.bankReserve = coinsFromJson(json.getAsJsonObject("bank_reserve"));
		town.innStorage.clear();
		for (JsonElement element : json.getAsJsonArray("inn_storage"))
		{
			town.innStorage.add(element.getAsString());
		}
		town.innTill = coinsFromJson(json.getAsJsonObject("inn_till"));
		if (json.has("ali_stock"))
		{
			town.aliStock.clear();
			for (Map.Entry<String, JsonElement> entry : json.getAsJsonObject("ali_stock")
					.entrySet())
			{
				town.aliStock.put(entry.getKey(), entry.getValue().getAsInt());
			}
			town.aliTill = coinsFromJson(json.getAsJsonObject("ali_till"));
			town.aliShipmentsDelivered = json.has("ali_shipments_delivered")
					? json.get("ali_shipments_delivered").getAsInt() : 1;
			town.churchTill = coinsFromJson(json.getAsJsonObject("church_till"));
			town.aliStockMax.clear();
			if (json.has("ali_stock_max"))
			{
				for (Map.Entry<String, JsonElement> entry : json
						.getAsJsonObject("ali_stock_max").entrySet())
				{
					town.aliStockMax.put(entry.getKey(), entry.getValue().getAsInt());
				}
			} else
			{
				for (int tier = 0; tier < Math.min(town.aliShipmentsDelivered,
						ALI_SHIPMENTS.length); tier++)
				{
					for (String spell : ALI_SHIPMENTS[tier])
					{
						town.aliStockMax.merge(spell, 1, Integer::sum);
					}
				}
			}
			for (String spell : town.aliStock.keySet())
			{
				noteStockPeak(town.aliStock, town.aliStockMax, spell);
			}
		}
		if (json.has("lamp_tile"))
		{
			town.lampTileId = json.get("lamp_tile").getAsString();
			town.lampMood = json.has("lamp_mood") ? json.get("lamp_mood").getAsInt() : 0;
			if (json.has("lamp_coins"))
			{
				town.lampCoins = coinsFromJson(json.getAsJsonObject("lamp_coins"));
			}
			town.lampGifts = json.has("lamp_gifts") ? json.get("lamp_gifts").getAsInt() : 0;
		}
		JsonObject npcsJson = json.getAsJsonObject("npcs");
		for (TownNpc npc : TownNpc.values())
		{
			JsonObject npcJson = npcsJson.getAsJsonObject(npc.name);
			if (npcJson == null)
			{
				continue;
			}
			NpcState state = town.state(npc);
			state.alive = npcJson.get("alive").getAsBoolean();
			state.opinion = npcJson.get("opinion").getAsInt();
			// Clamp to the (possibly rebalanced) maximum; a v1 Erika
			// at 60 HP becomes a 44 HP paladin, not a 60 HP one.
			state.currentHp = Math.min(npcJson.get("current_hp").getAsInt(), npc.maxHp);
			state.layOnHandsPool = getOrMinusOne(npcJson, "lay_on_hands_pool");
			state.smiteUses = getOrMinusOne(npcJson, "smite_uses");
			state.greaterSmiteUses = getOrMinusOne(npcJson, "greater_smite_uses");
			// v4 dialogue state; absent in older towns (migration).
			state.dialogueVisits = getOrZero(npcJson, "dialogue_visits");
			if (npcJson.has("dialogue_visits_by")
					&& npcJson.get("dialogue_visits_by").isJsonObject())
			{
				for (Map.Entry<String, JsonElement> entry : npcJson
						.getAsJsonObject("dialogue_visits_by").entrySet())
				{
					state.dialogueVisitsBy.put(entry.getKey(), entry.getValue().getAsInt());
				}
			}
			if (npcJson.has("dialogue_topics_done")
					&& npcJson.get("dialogue_topics_done").isJsonArray())
			{
				for (JsonElement element : npcJson.getAsJsonArray("dialogue_topics_done"))
				{
					state.dialogueTopicsDone.add(element.getAsString());
				}
			}
			if (npcJson.has("dialogue_opinion_seen")
					&& npcJson.get("dialogue_opinion_seen").isJsonArray())
			{
				for (JsonElement element : npcJson.getAsJsonArray("dialogue_opinion_seen"))
				{
					state.dialogueOpinionSeen.add(element.getAsString());
				}
			}
		}
		town.lootPools.clear();
		if (json.has("loot_pools"))
		{
			JsonObject pools = json.getAsJsonObject("loot_pools");
			for (Map.Entry<String, JsonElement> entry : pools.entrySet())
			{
				LootPool pool = new LootPool();
				JsonObject poolJson = entry.getValue().getAsJsonObject();
				for (JsonElement element : poolJson.getAsJsonArray("items"))
				{
					pool.items.add(element.getAsString());
				}
				pool.coins = coinsFromJson(poolJson.getAsJsonObject("coins"));
				town.lootPools.put(entry.getKey(), pool);
			}
		}
		town.charactersSeen.clear();
		for (JsonElement element : json.getAsJsonArray("characters_seen"))
		{
			town.charactersSeen.add(element.getAsString());
		}
		town.lastCharacterName = json.get("last_character").getAsString();
		town.lastDeathName = json.get("last_death").getAsString();
		town.deaths = json.get("deaths").getAsInt();
		town.townBossesBeaten = json.get("town_bosses_beaten").getAsInt();
		// v5 migration: absent in older towns; defaults stand (fresh
		// board posted below, Skye's single potion on the blanket).
		town.questBoard.clear();
		town.questBoard.addAll(questsFromJson(json, "quest_board"));
		town.activeQuests.clear();
		town.activeQuests.addAll(questsFromJson(json, "active_quests"));
		if (json.has("quest_completions") && json.get("quest_completions").isJsonObject())
		{
			for (Map.Entry<String, JsonElement> entry : json
					.getAsJsonObject("quest_completions").entrySet())
			{
				town.questCompletions.put(entry.getKey(), entry.getValue().getAsInt());
			}
		}
		town.questSerial = getOrZero(json, "quest_serial");
		if (json.has("small_opinion_seen") && json.get("small_opinion_seen").isJsonArray())
		{
			for (JsonElement element : json.getAsJsonArray("small_opinion_seen"))
			{
				town.smallOpinionSeen.add(element.getAsString());
			}
		}
		if (json.has("skye_stock") && json.get("skye_stock").isJsonArray())
		{
			town.skyeStock.clear();
			for (JsonElement element : json.getAsJsonArray("skye_stock"))
			{
				town.skyeStock.add(element.getAsString());
			}
			town.skyeStockFrom = stringOrEmpty(json, "skye_stock_from");
			// Migration: old saves have one provenance for all stock.
			town.skyeStockSources.clear();
			if (json.has("skye_stock_sources") && json.get("skye_stock_sources").isJsonArray())
			{
				for (JsonElement element : json.getAsJsonArray("skye_stock_sources"))
				{
					town.skyeStockSources.add(element.getAsString());
				}
			}
			while (town.skyeStockSources.size() < town.skyeStock.size())
			{
				town.skyeStockSources.add(town.skyeStockFrom);
			}
			town.skyeTill = coinsFromJson(json.getAsJsonObject("skye_till"));
		}
		if (!json.has("quest_board"))
		{
			// Migration only: a saved board loads exactly as saved
			// (accepting a posting leaves three up until turn-in).
			Quests.ensureBoard(town);
		}
		if (json.has("gravestones") && json.get("gravestones").isJsonArray())
		{
			town.gravestones.clear();
			for (JsonElement element : json.getAsJsonArray("gravestones"))
			{
				JsonObject stoneJson = element.getAsJsonObject();
				town.gravestones.add(new Gravestone(
						stoneJson.get("name").getAsString(),
						stoneJson.get("epitaph").getAsString(),
						stoneJson.has("memorial")
								&& stoneJson.get("memorial").getAsBoolean()));
			}
		}
		return town;
	}

	private static JsonArray questsJson(List<Quests.Quest> quests)
	{
		JsonArray array = new JsonArray();
		for (Quests.Quest quest : quests)
		{
			JsonObject json = new JsonObject();
			json.addProperty("id", quest.id);
			json.addProperty("template", quest.template);
			json.addProperty("giver", quest.giver);
			json.addProperty("kind", quest.kind.name());
			json.addProperty("title", quest.title);
			json.addProperty("blurb", quest.blurb);
			json.addProperty("target", quest.target);
			json.addProperty("goal", quest.goal);
			json.addProperty("progress", quest.progress);
			json.addProperty("baseline", quest.baseline);
			json.addProperty("reward_copper", quest.rewardCopper);
			if (quest.rewardItem != null)
			{
				json.addProperty("reward_item", quest.rewardItem);
			}
			json.addProperty("opinion", quest.opinion);
			json.addProperty("accepted_by", quest.acceptedBy);
			json.addProperty("cat_color", quest.catColor);
			json.addProperty("cat_tile", quest.catTile);
			json.addProperty("cat_carried", quest.catCarried);
			array.add(json);
		}
		return array;
	}

	private static List<Quests.Quest> questsFromJson(JsonObject json, String key)
	{
		List<Quests.Quest> quests = new ArrayList<>();
		if (!json.has(key) || !json.get(key).isJsonArray())
		{
			return quests;
		}
		for (JsonElement element : json.getAsJsonArray(key))
		{
			JsonObject questJson = element.getAsJsonObject();
			Quests.Quest quest = new Quests.Quest();
			quest.id = stringOrEmpty(questJson, "id");
			quest.template = stringOrEmpty(questJson, "template");
			quest.giver = stringOrEmpty(questJson, "giver");
			try
			{
				quest.kind = Quests.Kind.valueOf(stringOrEmpty(questJson, "kind"));
			} catch (IllegalArgumentException unknownKind)
			{
				continue;
			}
			quest.title = stringOrEmpty(questJson, "title");
			quest.blurb = stringOrEmpty(questJson, "blurb");
			quest.target = stringOrEmpty(questJson, "target");
			quest.goal = Math.max(1, getOrZero(questJson, "goal"));
			quest.progress = getOrZero(questJson, "progress");
			quest.baseline = getOrZero(questJson, "baseline");
			quest.rewardCopper = getOrZero(questJson, "reward_copper");
			quest.rewardItem = questJson.has("reward_item")
					? questJson.get("reward_item").getAsString() : null;
			quest.opinion = getOrZero(questJson, "opinion");
			quest.acceptedBy = stringOrEmpty(questJson, "accepted_by");
			quest.catColor = stringOrEmpty(questJson, "cat_color");
			quest.catTile = stringOrEmpty(questJson, "cat_tile");
			quest.catCarried = questJson.has("cat_carried")
					&& questJson.get("cat_carried").getAsBoolean();
			quests.add(quest);
		}
		return quests;
	}

	private static String stringOrEmpty(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element == null || element.isJsonNull() ? "" : element.getAsString();
	}

	static JsonObject coinsJson(Coins coins)
	{
		JsonObject json = new JsonObject();
		json.addProperty("copper", coins.get(Coins.CP));
		json.addProperty("silver", coins.get(Coins.SP));
		json.addProperty("electrum", coins.get(Coins.EP));
		json.addProperty("gold", coins.get(Coins.GP));
		json.addProperty("platinum", coins.get(Coins.PP));
		return json;
	}

	static Coins coinsFromJson(JsonObject json)
	{
		if (json == null)
		{
			return new Coins();
		}
		return new Coins(getOrZero(json, "copper"), getOrZero(json, "silver"),
				getOrZero(json, "electrum"), getOrZero(json, "gold"), getOrZero(json, "platinum"));
	}

	private static int getOrMinusOne(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element == null ? -1 : element.getAsInt();
	}

	private static int getOrZero(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element == null ? 0 : element.getAsInt();
	}

	/** Resolve a stocked item name to the catalog item, or null. */
	public static Item catalogItem(String name)
	{
		return Items.byName(name);
	}
}
