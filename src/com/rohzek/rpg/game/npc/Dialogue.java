package com.rohzek.rpg.game.npc;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.rohzek.rpg.util.Rng;

/**
 * Shared conversation rules for town and dungeon NPCs: topics,
 * follow-up tones, typed "ask X about Y" parsing, anti-farm opinion
 * effects, and deterministic personality traits for generated NPCs.
 * Content lives in TownConversation (town) and DungeonDialogue
 * (dungeon); this class is the identical logic both engines share.
 *
 * Opinion from conversation is deliberately small and bounded:
 * a kind follow-up is +1 and a rude one is -2, each only the first
 * time a given character chooses that topic+tone with that NPC
 * (the seen-list is persisted with the NPC), kind effects stop at
 * opinion +10 and rude effects stop at -20. Conversation alone can
 * warm a stranger or sour a welcome; it cannot farm anyone to fond
 * (that takes deeds: gifts, help, trade) or to furious (that takes
 * theft and violence). Deeper/neutral follow-ups never move opinion.
 */
public final class Dialogue
{
	private Dialogue()
	{
	}

	/** Conversation topics. Town uses SELF..EVENTS; dungeon WHY..MEMORY. */
	public enum Topic
	{
		SELF, SERVICE, GOSSIP, DUNGEON, OTHERS, EVENTS,
		WHY, SEEN, HOME, WARNING, MEMORY, SHEET, GOODBYE
	}

	/** Follow-up response tones after a topic line. */
	public enum Tone
	{
		DEEPER, KIND, NEUTRAL, RUDE
	}

	/**
	 * A parsed "ask Rose about dungeon" / "talk to Elior about bank":
	 * who was named ("" = whoever is here), the topic (null = named
	 * but unrecognized, rawTopic keeps their words), and for OTHERS
	 * the person asked about ("" = dealer's choice).
	 */
	public record Ask(String target, Topic topic, String other, String rawTopic)
	{
	}

	/** Kind follow-up opinion gain and the ceiling it stops at. */
	public static final int KIND_DELTA = 1;
	public static final int KIND_CEILING = 10;
	/** Rude follow-up opinion loss and the floor it stops at. */
	public static final int RUDE_DELTA = -2;
	public static final int RUDE_FLOOR = -20;

	/** Seeded pick from a variant pool (parity: one Rng draw). */
	public static String pick(String[] pool)
	{
		return pool[Rng.nextInt(pool.length)];
	}

	/** Persisted anti-farm key: one topic+tone per character per NPC. */
	public static String opinionKey(String characterName, Topic topic, Tone tone)
	{
		return characterName + "|" + topic.name() + "|" + tone.name();
	}

	/** Persisted topics-done key: one topic per character per NPC. */
	public static String topicKey(String characterName, Topic topic)
	{
		return characterName + "|" + topic.name();
	}

	/**
	 * Apply a kind/rude follow-up's opinion effect, anti-farm: the
	 * first time this character picks this topic+tone with this NPC
	 * it moves opinion by the bounded delta and records the key in
	 * {@code seen}; repeats (and deeper/neutral) move nothing.
	 * Returns the delta actually applied (0 when farmed/capped).
	 */
	public static int applyToneOpinion(List<String> seen, String characterName,
			Topic topic, Tone tone, int currentOpinion)
	{
		if (tone != Tone.KIND && tone != Tone.RUDE)
		{
			return 0;
		}
		String key = opinionKey(characterName, topic, tone);
		if (seen.contains(key))
		{
			return 0;
		}
		seen.add(key);
		if (tone == Tone.KIND)
		{
			return currentOpinion >= KIND_CEILING ? 0
					: Math.min(KIND_DELTA, KIND_CEILING - currentOpinion);
		}
		return currentOpinion <= RUDE_FLOOR ? 0
				: Math.max(RUDE_DELTA, RUDE_FLOOR - currentOpinion);
	}

	/** True when this character already used this topic+tone here. */
	public static boolean toneAlreadyUsed(List<String> seen, String characterName,
			Topic topic, Tone tone)
	{
		return seen.contains(opinionKey(characterName, topic, tone));
	}

	/** Record a topic as discussed by this character (once). */
	public static void noteTopic(List<String> topicsDone, String characterName, Topic topic)
	{
		String key = topicKey(characterName, topic);
		if (!topicsDone.contains(key))
		{
			topicsDone.add(key);
		}
	}

	private static String normalize(String text)
	{
		return text == null ? "" : text.trim().toLowerCase(Locale.ROOT)
				.replaceAll("[?.!,]+$", "").trim();
	}

	/**
	 * Topic keyword routing, shared by typed commands and in-
	 * conversation choices. {@code names} are people who can be
	 * asked about (town NPCs); naming one routes to OTHERS.
	 * Returns null when nothing matches.
	 */
	public static Topic topicFor(String words, List<String> names)
	{
		String text = " " + normalize(words) + " ";
		for (String name : names)
		{
			if (text.contains(" " + name.toLowerCase(Locale.ROOT) + " "))
			{
				return Topic.OTHERS;
			}
		}
		if (containsAny(text, "yourself", "about you", "who are you", "backstory",
				"your story", "your past", "history of you", "oath", "yourself?"))
		{
			return Topic.SELF;
		}
		if (containsAny(text, "dungeon", "below", "downstairs", "delve", "boss",
				"rumor", "rumour", "hint", "stairs", "dead end", "loot"))
		{
			// "boss" alone is a dungeon rumor in town; events phrases
			// below are checked first by callers via longer phrases.
			if (containsAny(text, "bosses beaten", "boss beaten", "recent", "lately"))
			{
				return Topic.EVENTS;
			}
			return Topic.DUNGEON;
		}
		if (containsAny(text, "gossip", "town", "news", "people", "cat", "well",
				"market", "alley"))
		{
			return Topic.GOSSIP;
		}
		if (containsAny(text, "recent", "events", "lately", "memorial", "graveyard",
				"death", "deaths", "died", "shipment", "shipments", "gift", "gifts",
				"opinion of me", "what happened"))
		{
			return Topic.EVENTS;
		}
		if (containsAny(text, "others", "other people", "opinion of", "think of",
				"neighbors", "neighbours"))
		{
			return Topic.OTHERS;
		}
		if (containsAny(text, "service", "trade", "shop", "bank", "account", "convert",
				"coin", "coins", "inn", "room", "storage", "rest", "spell", "spells",
				"scroll", "heal", "healing", "church", "buy", "sell", "price", "prices",
				"stock", "deposit", "withdraw", "rent"))
		{
			return Topic.SERVICE;
		}
		if (containsAny(text, "why", "down here", "here for", "came here"))
		{
			return Topic.WHY;
		}
		if (containsAny(text, "seen", "saw", "what is down", "what's down"))
		{
			return Topic.SEEN;
		}
		if (containsAny(text, "home", "from", "family", "where from"))
		{
			return Topic.HOME;
		}
		if (containsAny(text, "warning", "warn", "danger", "careful", "advice"))
		{
			return Topic.WARNING;
		}
		if (containsAny(text, "remember", "memory", "met before", "last time",
				"helped", "robbed", "attacked"))
		{
			return Topic.MEMORY;
		}
		if (containsAny(text, "sheet", "examine", "look you over", "stats", "gear"))
		{
			return Topic.SHEET;
		}
		if (containsAny(text, "goodbye", "bye", "leave", "farewell"))
		{
			return Topic.GOODBYE;
		}
		return null;
	}

	private static boolean containsAny(String paddedText, String... phrases)
	{
		for (String phrase : phrases)
		{
			if (paddedText.contains(" " + phrase + " ")
					|| paddedText.contains(" " + phrase + "s "))
			{
				return true;
			}
		}
		return false;
	}

	/**
	 * Parse an ask/talk-about command. Recognizes:
	 * "ask Rose about dungeon", "ask rose dungeon", "ask about gossip",
	 * "talk to Elior about bank", "talk about trade", "chat with
	 * Mousey about healing", "ask Rose about Elior" (OTHERS).
	 * Bare "talk"/"talk to Rose" return null (plain conversation).
	 * {@code names} are the people who can be named here or asked about.
	 */
	public static Ask parseAsk(String choice, List<String> names)
	{
		String text = normalize(choice);
		String rest = null;
		for (String verb : new String[] { "ask ", "talk ", "speak ", "chat " })
		{
			if (text.startsWith(verb))
			{
				rest = text.substring(verb.length()).trim();
				break;
			}
		}
		if (rest == null || rest.isEmpty())
		{
			return null;
		}
		rest = stripLeading(rest, "to ");
		rest = stripLeading(rest, "with ");
		String target = "";
		for (String name : names)
		{
			String lower = name.toLowerCase(Locale.ROOT);
			if (rest.equals(lower))
			{
				return null; // "talk to Rose": plain conversation.
			}
			if (rest.startsWith(lower + " "))
			{
				target = name;
				rest = rest.substring(lower.length()).trim();
				break;
			}
		}
		if (rest.startsWith("about "))
		{
			rest = rest.substring("about ".length()).trim();
		} else if (target.isEmpty() && !rest.startsWith("about"))
		{
			// "talk dungeon" / "talk nonsense" without about/target is
			// not an ask; the caller reports the unknown name instead.
			// "ask dungeon" is an ask (verb carries it).
			if (!text.startsWith("ask "))
			{
				return null;
			}
		}
		if (rest.isEmpty())
		{
			return null;
		}
		String other = "";
		for (String name : names)
		{
			if (rest.equals(name.toLowerCase(Locale.ROOT))
					|| rest.startsWith(name.toLowerCase(Locale.ROOT) + " "))
			{
				other = name;
				break;
			}
		}
		Topic topic = topicFor(rest, names);
		return new Ask(target, topic, other, rest);
	}

	private static String stripLeading(String text, String prefix)
	{
		return text.startsWith(prefix) ? text.substring(prefix.length()).trim() : text;
	}

	/**
	 * In-conversation topic choice: a menu number (1-based into
	 * {@code menu}), a topic keyword, a person's name, or an
	 * "ask about ..." phrase. Null when unrecognized.
	 */
	public static Topic parseTopicChoice(String choice, List<Topic> menu, List<String> names)
	{
		String text = normalize(choice);
		try
		{
			int number = Integer.parseInt(text);
			if (number >= 1 && number <= menu.size())
			{
				return menu.get(number - 1);
			}
			return null;
		} catch (NumberFormatException notANumber)
		{
			// Keyword routing below.
		}
		String words = stripLeading(text, "ask ");
		words = stripLeading(words, "about ");
		Topic topic = topicFor(words, names);
		if (topic == null)
		{
			return null;
		}
		// Dungeon aliases: town-flavored keywords land on the nearest
		// dungeon topic when the town topic is not on this menu.
		if (!menu.contains(topic))
		{
			topic = switch (topic)
			{
			case DUNGEON -> menu.contains(Topic.SEEN) ? Topic.SEEN : topic;
			case GOSSIP, EVENTS -> menu.contains(Topic.MEMORY) ? Topic.MEMORY : topic;
			case SERVICE -> menu.contains(Topic.WARNING) ? Topic.WARNING : topic;
			case WHY, SEEN, HOME, WARNING, MEMORY -> menu.contains(Topic.DUNGEON)
					? Topic.DUNGEON : topic;
			default -> topic;
			};
		}
		return menu.contains(topic) || topic == Topic.GOODBYE || topic == Topic.SHEET
				? topic : null;
	}

	/** The person named in a topic choice ("Elior", "ask about Elior"), or "". */
	public static String otherNamed(String choice, List<String> names)
	{
		String text = " " + normalize(choice) + " ";
		for (String name : names)
		{
			if (text.contains(" " + name.toLowerCase(Locale.ROOT) + " "))
			{
				return name;
			}
		}
		return "";
	}

	/**
	 * Follow-up choice: number (1 deeper, 2 kind, 3 neutral, 4 rude)
	 * or keyword. Null when it is not a tone (caller then tries
	 * topic/service/exit routing).
	 */
	public static Tone parseTone(String choice)
	{
		String text = normalize(choice);
		switch (text)
		{
		case "1", "deeper", "ask deeper", "more", "tell me more", "go on",
				"and then", "why" -> {
			return Tone.DEEPER;
		}
		case "2", "kind", "say something kind", "nice", "thank", "thanks",
				"thank you", "compliment", "praise", "warm" -> {
			return Tone.KIND;
		}
		case "3", "neutral", "keep it neutral", "okay", "ok", "hmm", "fair",
				"i see", "noted" -> {
			return Tone.NEUTRAL;
		}
		case "4", "rude", "say something rude", "insult", "mock", "sneer",
				"mean", "cruel" -> {
			return Tone.RUDE;
		}
		default -> {
			if (text.startsWith("thank") || text.contains(" kind"))
			{
				return Tone.KIND;
			}
			if (text.contains("rude") || text.contains("insult"))
			{
				return Tone.RUDE;
			}
			if (text.contains("deeper") || text.contains("more"))
			{
				return Tone.DEEPER;
			}
			if (text.contains("neutral"))
			{
				return Tone.NEUTRAL;
			}
			return null;
		}
		}
	}

	/** Exit words shared by every conversation menu. */
	public static boolean isGoodbye(String choice)
	{
		String text = normalize(choice);
		return text.equals("goodbye") || text.equals("bye") || text.equals("leave")
				|| text.equals("back") || text.equals("done") || text.equals("exit")
				|| text.equals("farewell") || text.equals("0");
	}

	// ------------------------------------------------------------------
	// Generated personality (dungeon NPCs): deterministic from a stable
	// key (registry id, or name+kind before adoption), so a returning
	// NPC is the same person with the same traits every time. No RNG
	// state is consumed, keeping seeded runs in parity.
	// ------------------------------------------------------------------

	private static final String[] TEMPERAMENTS =
	{ "dry-humored", "soft-spoken", "superstitious", "blunt",
			"cheerful under pressure", "watchful", "proud", "homesick",
			"curious", "cautious", "warm", "sarcastic" };
	private static final String[] HABITS =
	{ "counts exits under their breath", "taps their weapon when thinking",
			"hums when nervous",
			"keeps a lucky coin turning over their knuckles",
			"checks the ceiling before sitting",
			"names every door they pass",
			"saves string, wax, and other people's leavings",
			"prays before meals, even bad ones" };
	private static final String[] VALUES =
	{ "believe debts should be named plainly",
			"think courage is mostly preparation",
			"trust people who share food", "hate being pitied",
			"would rather be owed than owing", "keep promises literally",
			"forgive faster than they forget",
			"measure wealth in safe nights" };
	private static final String[] HOMES =
	{ "Meadowhelm", "Thornwick", "Emberfall", "Millow", "Fenner Hollow",
			"Galloway", "Rook's Landing", "Underbough", "Sorn", "Albaford" };

	/** Java String.hashCode, spelled out so TypeScript matches exactly. */
	public static int stableHash(String key)
	{
		int hash = 0;
		String text = key == null ? "" : key;
		for (int i = 0; i < text.length(); i++)
		{
			hash = 31 * hash + text.charAt(i);
		}
		return hash;
	}

	private static String traitFrom(String[] pool, int hash, int salt)
	{
		int mixed = hash ^ (salt * -1640531527); // 0x9e3779b9 as int
		mixed ^= mixed >>> 16;
		return pool[Math.floorMod(mixed, pool.length)];
	}

	/** [temperament, habit, value] for a generated NPC. */
	public static List<String> traitsFor(String key)
	{
		int hash = stableHash(key);
		List<String> traits = new ArrayList<>();
		traits.add(traitFrom(TEMPERAMENTS, hash, 1));
		traits.add(traitFrom(HABITS, hash, 2));
		traits.add(traitFrom(VALUES, hash, 3));
		return traits;
	}

	/** The home town a generated NPC talks about. */
	public static String homeFor(String key)
	{
		return traitFrom(HOMES, stableHash(key), 4);
	}
}
