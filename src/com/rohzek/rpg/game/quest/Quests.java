package com.rohzek.rpg.game.quest;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownNpc;

/**
 * Bounty-board quests: the notice board at the town gate posts work
 * from every town NPC (Rose, Elior, Erika, Ali, Mousey, Lamp, and
 * Skye), and finishing work is how opinion climbs past what kind
 * conversation alone can reach (dialogue caps at +10; fond is +20).
 *
 * Design defaults (veto points, see docs/QUESTS.md): four postings
 * on the board, at most three quests active at once, accept at the
 * board, abandon anywhere (the posting goes back up, progress
 * reset), turn in to the giver in person (Lamp wherever he is
 * standing, Skye at the gate or the dungeon entrance) -- the board
 * itself only pays out when the giver is dead, and then coins only,
 * no opinion. Rewards are exact coins from the board's bounty
 * escrow (canonical denominations, never condensed from a purse),
 * sized against shop prices (a lesser potion is 3 gp, gear is tens
 * of gold): a few gold for errands, up to about 9 gp for the hard
 * ones, sometimes a potion on top. Opinion is +5..+8 per quest,
 * diminishing by 1 per previous completion of the same template
 * (floor +1), so fond is two or three honest jobs away but repeats
 * do not farm it fast.
 *
 * State lives in town.json (v5): board postings, active quests with
 * progress, per-template completion counts, and the small-opinion
 * anti-farm record. Death returns the dead character's active
 * quests to the board uncompleted; completed quests stay completed.
 * Quest items spawn guaranteed in the dungeon while their quest is
 * active (a dead end, or the boss room when there is no dead end),
 * cannot be sold to Rose, and are never stocked by Skye.
 *
 * Board generation is seeded and deterministic (town name + board
 * serial + boss count) with the same 32-bit hash/LCG in Java and
 * TypeScript, so both engines post the same board for the same
 * town. The board refills on completion and rerolls its unaccepted
 * postings when the town's boss count crosses a milestone.
 */
public final class Quests
{
	public enum Kind
	{
		SLAY, BOSS, DEPTH, EXPLORE, RETRIEVE, BRING, SELL, DEPOSIT, LEARN, HEAL, DONATE,
		GIVE_COIN, CAT
	}

	/** One posting / active quest. Plain fields; town.json mirrors them. */
	public static class Quest
	{
		public String id = "";
		public String template = "";
		public String giver = "";
		public Kind kind = Kind.SLAY;
		public String title = "";
		public String blurb = "";
		/** Enemy base name, item name, or "" by kind. */
		public String target = "";
		public int goal = 1;
		public int progress = 0;
		/** State at accept time (spells known, for LEARN). */
		public int baseline = 0;
		public int rewardCopper = 0;
		public String rewardItem = null;
		public int opinion = 5;
		/** Character who accepted it; "" while it is only posted. */
		public String acceptedBy = "";
		/** CAT quests: coat color, hiding tile id, carried home. */
		public String catColor = "";
		public String catTile = "";
		public boolean catCarried = false;

		public Quest copy()
		{
			Quest quest = new Quest();
			quest.id = this.id;
			quest.template = this.template;
			quest.giver = this.giver;
			quest.kind = this.kind;
			quest.title = this.title;
			quest.blurb = this.blurb;
			quest.target = this.target;
			quest.goal = this.goal;
			quest.progress = this.progress;
			quest.baseline = this.baseline;
			quest.rewardCopper = this.rewardCopper;
			quest.rewardItem = this.rewardItem;
			quest.opinion = this.opinion;
			quest.acceptedBy = this.acceptedBy;
			quest.catColor = this.catColor;
			quest.catTile = this.catTile;
			quest.catCarried = this.catCarried;
			return quest;
		}

		public TownNpc giverNpc()
		{
			for (TownNpc npc : TownNpc.values())
			{
				if (npc.name.equals(this.giver))
				{
					return npc;
				}
			}
			return null;
		}

		public boolean complete()
		{
			return this.progress >= this.goal;
		}

		/** "2/3 goblins", "1/1 Sealed Scroll", amounts in coin. */
		public String progressText()
		{
			return switch (this.kind)
			{
			case SLAY -> this.progress + "/" + this.goal + " " + plural(this.target, this.goal);
			case BOSS -> this.progress + "/" + this.goal + " boss";
			case DEPTH -> "floor " + this.progress + "/" + this.goal;
			case EXPLORE -> this.progress + "/" + this.goal + " new rooms";
			case RETRIEVE, BRING -> this.progress + "/" + this.goal + " " + this.target;
			case SELL, DONATE, DEPOSIT -> Money.describeCopper(this.progress) + " / "
					+ Money.describeCopper(this.goal);
			case LEARN -> this.progress + "/" + this.goal + " spells learned";
			case HEAL -> this.progress + "/" + this.goal + " wounded healed";
			case GIVE_COIN -> this.progress + "/" + this.goal + " coins given";
			case CAT -> this.catCarried
					? this.target + " in your arms -- return to Mousey"
					: "find " + this.target + " (" + this.catColor + ")";
			};
		}

		private static String plural(String name, int goal)
		{
			String lower = name.toLowerCase(Locale.ROOT);
			return goal == 1 ? lower : lower + "s";
		}

		/** One board/log line: title, giver, task, reward. */
		public String describe()
		{
			String reward = Money.describeCopper(this.rewardCopper)
					+ (this.rewardItem == null ? "" : " + " + this.rewardItem);
			return "\"" + this.title + "\" -- " + this.giver + ". " + this.blurb
					+ " (" + progressText() + "; reward " + reward + ")";
		}
	}

	private record Template(String id, TownNpc giver, Kind kind, String target, int goal,
			int rewardCopper, String rewardItem, int opinion, String title, String blurb)
	{
	}

	/**
	 * Every NPC has work on the board, so every NPC has a fondness
	 * path. Generic shapes (slay, boss, depth, explore, retrieve)
	 * are spread across givers with their own flavor.
	 */
	private static final List<Template> TEMPLATES = List.of(
			new Template("rose-ore", TownNpc.ROSE, Kind.RETRIEVE, "Gleaming Ore", 1, 800, null, 6,
					"A Gleaming Find",
					"Something down there glints like money. Bring me a chunk of gleaming ore."),
			new Template("rose-sell", TownNpc.ROSE, Kind.SELL, "", 1500, 500, null, 5,
					"Move Some Merchandise",
					"Sell me 15 gp worth of finds. Good stock in, good coin out."),
			new Template("rose-slay", TownNpc.ROSE, Kind.SLAY, "Goblin", 3, 600, null, 5,
					"Goblins in the Stockroom",
					"Goblins keep slipping up the stairs to eye my shelves. Thin them out."),
			new Template("elior-deposit", TownNpc.ELIOR, Kind.DEPOSIT, "", 2000, 400, null, 5,
					"A Respectable Balance",
					"Hold 20 gp in the account. Or deposit 10 gp more, whichever is the larger ask."),
			new Template("elior-coins", TownNpc.ELIOR, Kind.RETRIEVE, "Stolen Coin Pouch", 1, 700,
					null, 7, "The Stolen Pouch",
					"A pouch of the bank's coin was carried downstairs. Recover it, unopened."),
			new Template("elior-depth", TownNpc.ELIOR, Kind.DEPTH, "", 2, 600, null, 5,
					"Deeper Ledgers",
					"Reach deeper floors and report what the dark is worth."),
			new Template("erika-boss", TownNpc.ERIKA, Kind.BOSS, "", 1, 900, null, 7,
					"Clear the Floor",
					"Kill the boss of a floor. Guests sleep better. So do I."),
			new Template("erika-supplies", TownNpc.ERIKA, Kind.BRING, "Lesser Potion of Healing",
					2, 500, null, 5, "Restock the Inn",
					"Bring me two lesser healing potions for the common-room shelf."),
			new Template("erika-explore", TownNpc.ERIKA, Kind.EXPLORE, "", 12, 500, null, 5,
					"Know the Dark",
					"Explore new rooms down there. Come back knowing more than you did."),
			new Template("ali-scroll", TownNpc.ALI, Kind.RETRIEVE, "Sealed Scroll", 1, 800, null, 7,
					"A Sealed Scroll",
					"A sealed scroll was lost below. Do not open it. Especially do not read it aloud."),
			new Template("ali-learn", TownNpc.ALI, Kind.LEARN, "", 2, 600, null, 6,
					"Apt Pupil", "Learn two new spells. Knowledge, applied, is a kind of armor."),
			new Template("ali-tome", TownNpc.ALI, Kind.RETRIEVE, "Dusty Tome", 1, 900,
					"Small Potion of Mana", 7, "The Dusty Tome",
					"Retrieve the dusty tome from below. Mind the margins; they mind back."),
			new Template("mousey-heal", TownNpc.MOUSEY, Kind.HEAL, "", 1, 500,
					"Small Potion of Healing", 8, "Mercy, Delivered",
					"Heal a wounded adventurer down there, all the way back to standing."),
			new Template("mousey-donate", TownNpc.MOUSEY, Kind.DONATE, "", 500, 300, null, 5,
					"The Donation Box",
					"Donate 5 gp at the church. It patches people you will never meet."),
			new Template("mousey-slay", TownNpc.MOUSEY, Kind.SLAY, "Gnoll", 2, 700, null, 6,
					"Gnolls at the Door",
					"Gnolls have been testing the stairs. The graveyard is full enough."),
			// The lost-cat poster, made real: name/coat/hiding place
			// are rolled per posting (see dressCatQuest).
			new Template("mousey-cat", TownNpc.MOUSEY, Kind.CAT, "", 1, 500, null, 7,
					"Lost: One Cat",
					"Answers to nothing. Bring them home to Mousey."),
			new Template("lamp-wine", TownNpc.LAMP, Kind.BRING, "Bottle of Cheap Wine", 1, 300,
					null, 6, "A Bottle for Lamp",
					"One bottle of the cheap stuff. Rose stocks it. For morale. Mine."),
			new Template("lamp-coins", TownNpc.LAMP, Kind.GIVE_COIN, "", 3, 200, null, 5,
					"Three Coins for a Song",
					"Three coins, three verses. That is the whole contract."),
			new Template("lamp-string", TownNpc.LAMP, Kind.RETRIEVE, "Lute String", 1, 500, null,
					7, "The Lost String",
					"Lost a lute string down there years ago. It still hums, probably."),
			new Template("skye-ledger", TownNpc.SKYE, Kind.RETRIEVE, "Torn Ledger Page", 1, 700,
					null, 7, "A Page for the Ledger",
					"A page of my ledger is down there somewhere. Names matter. Bring it back."),
			new Template("skye-slay", TownNpc.SKYE, Kind.SLAY, "Kobold", 3, 600, null, 6,
					"Keep the Stairs Clear",
					"Kobolds nest near the entrance and pick at my recoveries. Discourage them."));

	public static final int BOARD_SIZE = 4;
	public static final int BOARD_MAX = 5;
	public static final int MAX_ACTIVE = 3;
	/** Small (non-quest) opinion gains stop here; quests go further. */
	public static final int SMALL_OPINION_CEILING = 15;

	private Quests()
	{
	}

	/** Quest items: unsellable, never Skye stock, guaranteed spawns. */
	public static boolean isQuestItem(String itemName)
	{
		return switch (itemName == null ? "" : itemName)
		{
		case "Gleaming Ore", "Stolen Coin Pouch", "Sealed Scroll", "Dusty Tome", "Lute String",
				"Torn Ledger Page" -> true;
		default -> false;
		};
	}

	// ------------------------------------------------------------------
	// Board generation (seeded, deterministic, Java/TypeScript parity)
	// ------------------------------------------------------------------

	/** FNV-1a 32-bit, identical in both engines. */
	static int hash32(String text)
	{
		int hash = 0x811c9dc5;
		for (int i = 0; i < text.length(); i++)
		{
			hash ^= text.charAt(i);
			hash *= 0x01000193;
		}
		return hash;
	}

	/** Tiny LCG; int overflow is the same in Java and TypeScript. */
	static final class Lcg
	{
		private int state;

		Lcg(int seed)
		{
			this.state = seed == 0 ? 0x2545F491 : seed;
		}

		int nextInt(int bound)
		{
			this.state = this.state * 1664525 + 1013904223;
			return (this.state >>> 16) % bound;
		}
	}

	/**
	 * Top the board up to BOARD_SIZE postings from living givers,
	 * preferring givers and templates not already posted or active.
	 * Postings from dead givers are struck first.
	 */
	public static void ensureBoard(Town town)
	{
		town.questBoard.removeIf(quest -> quest.giverNpc() == null
				|| !town.alive(quest.giverNpc()));
		while (town.questBoard.size() < BOARD_SIZE)
		{
			Quest quest = nextPosting(town);
			if (quest == null)
			{
				return;
			}
			town.questBoard.add(quest);
		}
	}

	/** Boss milestone: unaccepted postings reroll, seeded afresh. */
	public static void refreshBoard(Town town)
	{
		town.questBoard.clear();
		town.questSerial++;
		ensureBoard(town);
	}

	private static Quest nextPosting(Town town)
	{
		List<Template> shuffled = new ArrayList<>(TEMPLATES);
		Lcg random = new Lcg(hash32(town.name + "|" + town.questSerial + "|"
				+ town.townBossesBeaten + "|" + town.questBoard.size() + "|"
				+ town.activeQuests.size()));
		for (int i = shuffled.size() - 1; i > 0; i--)
		{
			int j = random.nextInt(i + 1);
			Template swap = shuffled.get(i);
			shuffled.set(i, shuffled.get(j));
			shuffled.set(j, swap);
		}
		Template chosen = null;
		for (int pass = 0; pass < 2 && chosen == null; pass++)
		{
			for (Template template : shuffled)
			{
				if (!town.alive(template.giver()) || templateInUse(town, template.id()))
				{
					continue;
				}
				if (pass == 0 && giverInUse(town, template.giver()))
				{
					continue;
				}
				chosen = template;
				break;
			}
		}
		if (chosen == null)
		{
			return null;
		}
		town.questSerial++;
		Quest quest = new Quest();
		quest.id = chosen.id() + "#" + town.questSerial;
		quest.template = chosen.id();
		quest.giver = chosen.giver().name;
		quest.kind = chosen.kind();
		quest.title = chosen.title();
		quest.blurb = chosen.blurb();
		quest.target = chosen.target();
		quest.goal = scaledGoal(chosen, town.townBossesBeaten);
		quest.rewardCopper = chosen.rewardCopper()
				+ Math.min(300, town.townBossesBeaten * 100);
		quest.rewardItem = chosen.rewardItem();
		quest.opinion = chosen.opinion();
		if (quest.kind == Kind.CAT)
		{
			dressCatQuest(quest, town);
		}
		return quest;
	}

	private static int scaledGoal(Template template, int bosses)
	{
		return switch (template.kind())
		{
		case SLAY -> template.goal() + bosses;
		case EXPLORE -> template.goal() + bosses * 2;
		case DEPTH -> template.goal() + bosses;
		default -> template.goal();
		};
	}

	private static boolean templateInUse(Town town, String templateId)
	{
		for (Quest quest : town.questBoard)
		{
			if (quest.template.equals(templateId))
			{
				return true;
			}
		}
		for (Quest quest : town.activeQuests)
		{
			if (quest.template.equals(templateId))
			{
				return true;
			}
		}
		return false;
	}

	private static boolean giverInUse(Town town, TownNpc giver)
	{
		for (Quest quest : town.questBoard)
		{
			if (quest.giver.equals(giver.name))
			{
				return true;
			}
		}
		for (Quest quest : town.activeQuests)
		{
			if (quest.giver.equals(giver.name))
			{
				return true;
			}
		}
		return false;
	}

	// ------------------------------------------------------------------
	// Accept / abandon / turn in / log
	// ------------------------------------------------------------------

	/** Match by 1-based number, title words, giver name, or template. */
	public static Quest match(List<Quest> quests, String query)
	{
		String wanted = query == null ? "" : query.trim().toLowerCase(Locale.ROOT)
				.replaceFirst("^the ", "").replaceAll("^\"|\"$", "");
		if (wanted.isEmpty())
		{
			return null;
		}
		try
		{
			int index = Integer.parseInt(wanted) - 1;
			if (index >= 0 && index < quests.size())
			{
				return quests.get(index);
			}
		} catch (NumberFormatException notANumber)
		{
			// Fall through to name matching.
		}
		Quest found = null;
		for (Quest quest : quests)
		{
			String title = quest.title.toLowerCase(Locale.ROOT);
			if (title.equals(wanted) || quest.template.equals(wanted)
					|| quest.giver.equalsIgnoreCase(wanted)
					|| title.contains(wanted) || wanted.contains(title))
			{
				if (found != null && found != quest)
				{
					return null; // Ambiguous; caller asks for a number.
				}
				found = quest;
			}
		}
		return found;
	}

	/** Accept a posting at the board. Returns the player message. */
	public static String accept(Town town, Character character, String query)
	{
		ensureBoard(town);
		if (town.activeQuests.size() >= MAX_ACTIVE)
		{
			return "Your journal is full (" + MAX_ACTIVE + " quests). Finish or abandon one first.";
		}
		Quest quest = match(town.questBoard, query);
		if (quest == null)
		{
			return query == null || query.isBlank()
					? "Accept which posting? 'accept <number>' from the board."
					: "No posting matches \"" + query + "\". 'read notice board' lists them.";
		}
		town.questBoard.remove(quest);
		quest.acceptedBy = character.name;
		quest.progress = 0;
		quest.baseline = character.knownSpells.size();
		if (quest.kind == Kind.DEPOSIT)
		{
			// The larger ask: 20 gp held, or 10 gp more than now.
			quest.goal = Math.max(quest.goal,
					(character.bankAccess ? town.bankBalance.totalCopper() : 0) + 1000);
		}
		if (quest.kind == Kind.CAT)
		{
			quest.catTile = catHidingTile(quest);
			quest.catCarried = false;
		}
		if (quest.kind == Kind.DEPTH && character.deepestFloor >= quest.goal)
		{
			quest.goal = character.deepestFloor + 1;
		}
		town.activeQuests.add(quest);
		refreshProgress(town, character);
		return "Accepted: " + quest.describe() + " Turn in to " + quest.giver
				+ " when it is done. ('quests' shows your journal.)";
	}

	/** Abandon an active quest; the posting goes back on the board. */
	public static String abandon(Town town, Character character, String query)
	{
		Quest quest = match(town.activeQuests, query);
		if (quest == null && (query == null || query.isBlank())
				&& town.activeQuests.size() == 1)
		{
			quest = town.activeQuests.get(0);
		}
		if (quest == null)
		{
			return town.activeQuests.isEmpty() ? "You have no active quests to abandon."
					: "Abandon which quest? 'quests' lists them; 'abandon <number or name>'.";
		}
		if (!quest.acceptedBy.equals(character.name))
		{
			return "\"" + quest.title + "\" was taken by " + quest.acceptedBy + ", not "
					+ character.name + ".";
		}
		town.activeQuests.remove(quest);
		returnToBoard(town, quest);
		return "Abandoned \"" + quest.title + "\". The posting goes back on the board, "
				+ "progress and all reset.";
	}

	private static void returnToBoard(Town town, Quest quest)
	{
		quest.acceptedBy = "";
		quest.progress = 0;
		quest.baseline = 0;
		quest.catTile = "";
		quest.catCarried = false;
		if (quest.giverNpc() != null && town.alive(quest.giverNpc())
				&& town.questBoard.size() < BOARD_MAX
				&& !templateInUse(town, quest.template))
		{
			town.questBoard.add(quest);
		}
		ensureBoard(town);
	}

	/**
	 * Death: the dead character's active quests return to the board
	 * uncompleted. Completed quests stay completed.
	 */
	public static void onDeath(Town town, String deadName)
	{
		List<Quest> returning = new ArrayList<>();
		for (Quest quest : town.activeQuests)
		{
			if (quest.acceptedBy.equals(deadName))
			{
				returning.add(quest);
			}
		}
		town.activeQuests.removeAll(returning);
		for (Quest quest : returning)
		{
			returnToBoard(town, quest);
		}
	}

	/** Opinion for finishing this quest now, diminishing on repeats. */
	public static int opinionGain(Town town, Quest quest)
	{
		int done = town.questCompletions.getOrDefault(quest.template, 0);
		return Math.max(1, quest.opinion - done);
	}

	/**
	 * Turn a completed quest in. Location is the caller's check
	 * (giver present, or the board when the giver is dead);
	 * {@code atBoard} pays coins only, no opinion.
	 */
	public static String turnIn(Town town, Character character, Quest quest, boolean atBoard)
	{
		refreshProgress(town, character);
		if (!quest.acceptedBy.equals(character.name))
		{
			return "\"" + quest.title + "\" was taken by " + quest.acceptedBy + ", not "
					+ character.name + ".";
		}
		if (!quest.complete())
		{
			return "\"" + quest.title + "\" is not done yet: " + quest.progressText() + ".";
		}
		// Hand over what the quest asked for.
		if (quest.kind == Kind.BRING || quest.kind == Kind.RETRIEVE)
		{
			int toTake = quest.goal;
			List<Item> taken = new ArrayList<>();
			for (Item item : character.inventory.items)
			{
				if (toTake > 0 && item.name.equals(quest.target))
				{
					taken.add(item);
					toTake--;
				}
			}
			character.inventory.items.removeAll(taken);
		}
		town.activeQuests.remove(quest);
		town.questCompletions.merge(quest.template, 1, Integer::sum);
		Coins reward = Coins.canonical(quest.rewardCopper);
		character.inventory.addCoins(reward);
		StringBuilder message = new StringBuilder();
		message.append(turnInLine(quest, character.name, atBoard));
		message.append(" Reward: ").append(reward.describe()).append(" in exact coins");
		if (quest.rewardItem != null)
		{
			Item item = Items.byName(quest.rewardItem);
			if (item != null)
			{
				character.inventory.items.add(item.copy());
				message.append(", plus a ").append(quest.rewardItem);
			}
		}
		message.append(".");
		TownNpc giver = quest.giverNpc();
		if (!atBoard && giver != null && town.alive(giver))
		{
			int gain = opinionGainBeforeCompletion(town, quest);
			town.adjustOpinion(giver, gain);
			message.append(" (").append(giver.name).append("'s opinion of ")
					.append(character.name).append(": ")
					.append(Town.opinionLabel(town.opinion(giver))).append(".)");
		}
		town.questSerial++;
		ensureBoard(town);
		return message.toString();
	}

	/** Diminishing uses completions before this one. */
	private static int opinionGainBeforeCompletion(Town town, Quest quest)
	{
		int done = town.questCompletions.getOrDefault(quest.template, 1) - 1;
		return Math.max(1, quest.opinion - Math.max(0, done));
	}

	/** The giver's turn-in line, by name, fourth-wall aware. */
	public static String turnInLine(Quest quest, String characterName, boolean atBoard)
	{
		if (atBoard)
		{
			return "The board pays out for \"" + quest.title + "\" in a careful hand. "
					+ quest.giver + " would have wanted it honored, " + characterName + ".";
		}
		if (quest.kind == Kind.CAT)
		{
			return "\"" + quest.target + "! Oh, you found them, " + characterName
					+ ". Look at that purr. The church is whole again.\"";
		}
		return switch (quest.giver)
		{
		case "Rose" -> "\"Done, " + characterName + "? Done. Coin where coin is due -- "
				+ "and my shelves notice who delivers.\"";
		case "Elior" -> "\"Verified, " + characterName + ". The ledger balances, "
				+ "which is my highest praise.\"";
		case "Erika" -> "\"You did it, " + characterName + "! Sit. Eat something. "
				+ "The inn remembers who shows up.\"";
		case "Ali" -> "\"Precisely as specified, " + characterName + ". "
				+ "I shall annotate the catalogue in your favor.\"";
		case "Mousey" -> "\"Oh, well done, " + characterName + ". "
				+ "That helps more people than you know.\"";
		case "Lamp" -> "\"Ha! " + characterName + ", you beautiful contract-keeper. "
				+ "Verse two is yours.\"";
		case "Skye" -> "\"Recovered and recorded, " + characterName + ". "
				+ "The ledger thanks you. So do I.\"";
		default -> "\"Done, " + characterName + ".\"";
		};
	}

	/** Board listing lines for 'read notice board'. */
	public static List<String> boardLines(Town town, Character character)
	{
		ensureBoard(town);
		refreshProgress(town, character);
		List<String> lines = new ArrayList<>();
		lines.add("Bounty board -- 'accept <number or name>' at the gate, "
				+ "'quests' for your journal, turn in to the giver:");
		if (town.questBoard.isEmpty())
		{
			lines.add("  (No postings. The town is, briefly, content.)");
		}
		for (int i = 0; i < town.questBoard.size(); i++)
		{
			lines.add("  " + (i + 1) + ". " + town.questBoard.get(i).describe());
		}
		return lines;
	}

	/** Quest journal lines for 'quests' / 'journal'. */
	public static List<String> journalLines(Town town, Character character)
	{
		refreshProgress(town, character);
		List<String> lines = new ArrayList<>();
		lines.add("Quest journal (" + town.activeQuests.size() + "/" + MAX_ACTIVE + " active):");
		if (town.activeQuests.isEmpty())
		{
			lines.add("  No active quests. The notice board at the town gate posts work.");
		}
		for (int i = 0; i < town.activeQuests.size(); i++)
		{
			Quest quest = town.activeQuests.get(i);
			String state = quest.complete() ? " -- COMPLETE, turn in to " + quest.giver
					: "";
			String whose = quest.acceptedBy.equals(character.name) ? ""
					: " (taken by " + quest.acceptedBy + ")";
			lines.add("  " + (i + 1) + ". " + quest.describe() + state + whose);
		}
		return lines;
	}

	// ------------------------------------------------------------------
	// Progress
	// ------------------------------------------------------------------

	/**
	 * Recount state-derived progress (pack items, bank balance,
	 * spells known, deepest floor). Returns update messages for
	 * quests whose progress rose or completed.
	 */
	public static List<String> refreshProgress(Town town, Character character)
	{
		List<String> messages = new ArrayList<>();
		for (Quest quest : town.activeQuests)
		{
			if (!quest.acceptedBy.equals(character.name))
			{
				continue;
			}
			int counted = switch (quest.kind)
			{
			case BRING, RETRIEVE -> countInPack(character, quest.target);
			case DEPOSIT -> character.bankAccess ? town.bankBalance.totalCopper() : 0;
			case LEARN -> Math.max(0, character.knownSpells.size() - quest.baseline);
			case DEPTH -> Math.max(quest.progress, character.deepestFloor);
			default -> quest.progress;
			};
			noteProgress(quest, counted, messages);
		}
		return messages;
	}

	private static int countInPack(Character character, String itemName)
	{
		int count = 0;
		for (Item item : character.inventory.items)
		{
			if (item.name.equals(itemName))
			{
				count++;
			}
		}
		return count;
	}

	private static void noteProgress(Quest quest, int counted, List<String> messages)
	{
		int capped = Math.min(counted, quest.goal);
		if (capped > quest.progress)
		{
			boolean wasComplete = quest.complete();
			quest.progress = capped;
			messages.add(quest.complete() && !wasComplete
					? "(Quest complete: \"" + quest.title + "\" -- turn in to "
							+ quest.giver + ".)"
					: "(Quest updated: \"" + quest.title + "\" " + quest.progressText() + ".)");
		} else if (capped < quest.progress
				&& (quest.kind == Kind.BRING || quest.kind == Kind.RETRIEVE
						|| quest.kind == Kind.DEPOSIT))
		{
			// Pack/balance state can go back down; the journal is honest.
			quest.progress = capped;
		}
	}

	/**
	 * A progress event: kills, boss, new room, wounded healed, coin
	 * given, merchandise sold, donation made. Amount is copper for
	 * SELL/DONATE, 1 otherwise. Returns update messages.
	 */
	public static List<String> event(Town town, Character character, Kind kind, String target,
			int amount)
	{
		List<String> messages = new ArrayList<>();
		for (Quest quest : town.activeQuests)
		{
			if (!quest.acceptedBy.equals(character.name) || quest.kind != kind)
			{
				continue;
			}
			if (kind == Kind.SLAY && !quest.target.equalsIgnoreCase(target == null ? "" : target))
			{
				continue;
			}
			noteProgress(quest, quest.progress + Math.max(0, amount), messages);
		}
		messages.addAll(refreshProgress(town, character));
		return messages;
	}

	// ------------------------------------------------------------------
	// Quest item spawns
	// ------------------------------------------------------------------

	/**
	 * Guarantee each active RETRIEVE quest's item is somewhere on
	 * this floor: a dead end if one exists (seeded pick), else the
	 * boss room. Skipped when the character already carries it or
	 * it is already lying on this floor (resumed runs).
	 */
	public static void placeQuestItems(Town town, Dungeon dungeon, Character character)
	{
		for (Quest quest : town.activeQuests)
		{
			if (quest.kind != Kind.RETRIEVE || !quest.acceptedBy.equals(character.name))
			{
				continue;
			}
			if (countInPack(character, quest.target) > 0)
			{
				continue;
			}
			boolean placed = false;
			for (Room room : dungeon.rooms)
			{
				if (room.lootItems.contains(quest.target)
						|| room.hiddenItems.contains(quest.target))
				{
					placed = true;
				}
			}
			if (placed)
			{
				continue;
			}
			List<Room> deadEnds = new ArrayList<>();
			for (Room room : dungeon.rooms)
			{
				if (room.isDeadEnd() && room.kind != Room.Kind.START
						&& room.kind != Room.Kind.BOSS)
				{
					deadEnds.add(room);
				}
			}
			Room chosen;
			if (deadEnds.isEmpty())
			{
				chosen = dungeon.bossRoom();
			} else
			{
				Lcg random = new Lcg(hash32(dungeon.seed + "|" + dungeon.floor + "|"
						+ quest.id));
				chosen = deadEnds.get(random.nextInt(deadEnds.size()));
			}
			if (chosen != null && !chosen.lootItems.contains(quest.target))
			{
				chosen.lootItems.add(quest.target);
			}
		}
	}


	// ------------------------------------------------------------------
	// The missing cat (the poster's cat, made real)
	// ------------------------------------------------------------------

	/** Repeatable variants: a new name and coat on every posting. */
	private static final String[] CAT_NAMES = { "Biscuit", "Miso", "Pepper", "Waffles",
			"Nimbus", "Pickle", "Sable", "Mochi" };
	private static final String[] CAT_COLORS = { "orange tabby", "grey", "black",
			"calico", "cream", "tuxedo", "ginger-and-white", "smoke-grey" };
	/** Rooftops and quiet corners; never the church (home) or gate. */
	private static final String[] CAT_TILES = { "alley", "market", "well", "square",
			"north-street", "south-street", "graveyard" };

	private static void dressCatQuest(Quest quest, Town town)
	{
		Lcg random = new Lcg(hash32(town.name + "|cat|" + quest.id));
		quest.target = CAT_NAMES[random.nextInt(CAT_NAMES.length)];
		quest.catColor = CAT_COLORS[random.nextInt(CAT_COLORS.length)];
		quest.title = "Lost: " + quest.target + " the Cat";
		quest.blurb = quest.target + ", a " + quest.catColor
				+ " church cat, slipped out and answers to nothing. "
				+ "Coax them gently ('coax cat' where you find them) "
				+ "and carry them home to Mousey.";
	}

	/** Where the cat hides once accepted (seeded by quest id). */
	private static String catHidingTile(Quest quest)
	{
		Lcg random = new Lcg(hash32("cat-tile|" + quest.id));
		return CAT_TILES[random.nextInt(CAT_TILES.length)];
	}

	/** The active cat quest this character is on, or null. */
	public static Quest catQuest(Town town, Character character)
	{
		for (Quest quest : town.activeQuests)
		{
			if (quest.kind == Kind.CAT && quest.acceptedBy.equals(character.name))
			{
				return quest;
			}
		}
		return null;
	}

	/** Is the missing cat on this tile, waiting to be coaxed? */
	public static boolean catHere(Town town, Character character, String tileId)
	{
		Quest quest = catQuest(town, character);
		return quest != null && !quest.catCarried && quest.catTile.equals(tileId);
	}

	/** Tile presence line, or the purring passenger. */
	public static String catLine(Town town, Character character, String tileId)
	{
		Quest quest = catQuest(town, character);
		if (quest == null)
		{
			return null;
		}
		if (quest.catCarried)
		{
			return quest.target + " the " + quest.catColor
					+ " cat rides in your arms, purring like a small engine. "
					+ "Mousey is waiting at the church.";
		}
		if (quest.catTile.equals(tileId))
		{
			return "A " + quest.catColor + " cat watches you from the shadows -- "
					+ quest.target + ", surely. ('coax cat' to win them over.)";
		}
		return null;
	}

	/**
	 * Coax the cat: gentle hands win. Roll is d20 + the better of
	 * Charisma/Wisdom modifier vs DC 10; a bad miss (by 5+) sends
	 * the cat slipping to another corner of town.
	 */
	public static String coaxCat(Town town, Character character, String tileId, int roll)
	{
		Quest quest = catQuest(town, character);
		if (quest == null)
		{
			return "No missing cat is yours to find. The board at the gate posts work.";
		}
		if (quest.catCarried)
		{
			return quest.target + " is already in your arms, purring. "
					+ "Carry them home to Mousey at the church.";
		}
		if (!quest.catTile.equals(tileId))
		{
			return "No sign of " + quest.target + " here. Cats keep their own hours; "
					+ "check the quiet corners -- alley, market, well, rooftops.";
		}
		int bonus = Math.max(character.stats.core.GetCharismaMod(),
				character.stats.core.GetWisdomMod());
		int total = roll + bonus;
		if (total >= 10)
		{
			quest.catCarried = true;
			quest.progress = 1;
			return "You crouch, look away, and let " + quest.target
					+ " decide. A headbutt. A purr. (coax " + total + " vs DC 10) "
					+ quest.target + " settles into your arms like they pay rent there. "
					+ "Carry them home to Mousey at the church. (Quest complete: \""
					+ quest.title + "\" -- turn in to Mousey.)";
		}
		if (total <= 5)
		{
			Lcg random = new Lcg(hash32("cat-flee|" + quest.id + "|" + roll + "|"
					+ town.questSerial));
			String next = quest.catTile;
			while (next.equals(quest.catTile))
			{
				next = CAT_TILES[random.nextInt(CAT_TILES.length)];
			}
			quest.catTile = next;
			return quest.target + " considers you, unimpressed, and slips away "
					+ "over the rooftops. (coax " + total + " vs DC 10) "
					+ "They will surface in another quiet corner.";
		}
		return quest.target + " watches your hand like it owes them money. "
				+ "(coax " + total + " vs DC 10) Not yet. Try again, slower.";
	}

	// ------------------------------------------------------------------
	// Small non-quest opinion gains (capped, anti-farm)
	// ------------------------------------------------------------------

	/**
	 * A small opinion gain with a per-character cap and a ceiling:
	 * selling rare finds to Rose, donating at the church, tipping a
	 * service NPC. Returns the delta actually applied (0 or 1).
	 * Records live in town.smallOpinionSeen as "source|npc|character".
	 */
	public static int smallOpinion(Town town, TownNpc npc, String characterName, String source,
			int capPerCharacter)
	{
		if (!town.alive(npc) || town.opinion(npc) >= SMALL_OPINION_CEILING)
		{
			return 0;
		}
		String key = source + "|" + npc.name + "|" + characterName;
		int used = 0;
		for (String seen : town.smallOpinionSeen)
		{
			if (seen.equals(key))
			{
				used++;
			}
		}
		if (used >= capPerCharacter)
		{
			return 0;
		}
		town.smallOpinionSeen.add(key);
		town.adjustOpinion(npc, 1);
		return 1;
	}

	/**
	 * Lamp's coin: the first coin from a character is +5 (as it
	 * always was); after that +1, at most +8 total per character
	 * and never past +20 from coins alone, so a purse cannot buy
	 * fondness outright. Quests and conversation do the rest.
	 */
	public static int lampCoinOpinion(Town town, String characterName)
	{
		String key = "lamp-coin|Lamp|" + characterName;
		int used = 0;
		for (String seen : town.smallOpinionSeen)
		{
			if (seen.equals(key))
			{
				used++;
			}
		}
		if (used >= 4 || town.opinion(TownNpc.LAMP) >= 20)
		{
			return 0;
		}
		town.smallOpinionSeen.add(key);
		int delta = used == 0 ? 5 : 1;
		delta = Math.min(delta, 20 - town.opinion(TownNpc.LAMP));
		town.adjustOpinion(TownNpc.LAMP, delta);
		return delta;
	}
}
