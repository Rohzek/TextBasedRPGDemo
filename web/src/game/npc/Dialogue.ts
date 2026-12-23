import { Rng } from "../../util/Rng.js";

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

/** Java enum Dialogue.Topic; declaration order is the ordinal. */
export class Topic {
	static readonly SELF = new Topic(0, "SELF");
	static readonly SERVICE = new Topic(1, "SERVICE");
	static readonly GOSSIP = new Topic(2, "GOSSIP");
	static readonly DUNGEON = new Topic(3, "DUNGEON");
	static readonly OTHERS = new Topic(4, "OTHERS");
	static readonly EVENTS = new Topic(5, "EVENTS");
	static readonly WHY = new Topic(6, "WHY");
	static readonly SEEN = new Topic(7, "SEEN");
	static readonly HOME = new Topic(8, "HOME");
	static readonly WARNING = new Topic(9, "WARNING");
	static readonly MEMORY = new Topic(10, "MEMORY");
	static readonly SHEET = new Topic(11, "SHEET");
	static readonly GOODBYE = new Topic(12, "GOODBYE");

	private static readonly VALUES: Topic[] = [
		Topic.SELF, Topic.SERVICE, Topic.GOSSIP, Topic.DUNGEON, Topic.OTHERS,
		Topic.EVENTS, Topic.WHY, Topic.SEEN, Topic.HOME, Topic.WARNING,
		Topic.MEMORY, Topic.SHEET, Topic.GOODBYE,
	];

	static values(): Topic[] {
		return [...Topic.VALUES];
	}

	private readonly ordinalValue: number;
	readonly name: string;

	private constructor(ordinalValue: number, name: string) {
		this.ordinalValue = ordinalValue;
		this.name = name;
	}

	ordinal(): number {
		return this.ordinalValue;
	}
}

/** Java enum Dialogue.Tone; declaration order is the ordinal. */
export class Tone {
	static readonly DEEPER = new Tone(0, "DEEPER");
	static readonly KIND = new Tone(1, "KIND");
	static readonly NEUTRAL = new Tone(2, "NEUTRAL");
	static readonly RUDE = new Tone(3, "RUDE");

	private static readonly VALUES: Tone[] = [
		Tone.DEEPER, Tone.KIND, Tone.NEUTRAL, Tone.RUDE,
	];

	static values(): Tone[] {
		return [...Tone.VALUES];
	}

	private readonly ordinalValue: number;
	readonly name: string;

	private constructor(ordinalValue: number, name: string) {
		this.ordinalValue = ordinalValue;
		this.name = name;
	}

	ordinal(): number {
		return this.ordinalValue;
	}
}

/**
 * A parsed "ask Rose about dungeon" / "talk to Elior about bank":
 * who was named ("" = whoever is here), the topic (null = named
 * but unrecognized, rawTopic keeps their words), and for OTHERS
 * the person asked about ("" = dealer's choice).
 */
export interface Ask {
	target: string;
	topic: Topic | null;
	other: string;
	rawTopic: string;
}

export class Dialogue {
	static readonly Topic = Topic;
	static readonly Tone = Tone;

	/** Kind follow-up opinion gain and the ceiling it stops at. */
	static readonly KIND_DELTA = 1;
	static readonly KIND_CEILING = 10;
	/** Rude follow-up opinion loss and the floor it stops at. */
	static readonly RUDE_DELTA = -2;
	static readonly RUDE_FLOOR = -20;

	private constructor() {
	}

	/** Seeded pick from a variant pool (parity: one Rng draw). */
	static pick(pool: string[]): string {
		return pool[Rng.nextInt(pool.length)];
	}

	/** Persisted anti-farm key: one topic+tone per character per NPC. */
	static opinionKey(characterName: string, topic: Topic, tone: Tone): string {
		return characterName + "|" + topic.name + "|" + tone.name;
	}

	/** Persisted topics-done key: one topic per character per NPC. */
	static topicKey(characterName: string, topic: Topic): string {
		return characterName + "|" + topic.name;
	}

	/**
	 * Apply a kind/rude follow-up's opinion effect, anti-farm: the
	 * first time this character picks this topic+tone with this NPC
	 * it moves opinion by the bounded delta and records the key in
	 * `seen`; repeats (and deeper/neutral) move nothing.
	 * Returns the delta actually applied (0 when farmed/capped).
	 */
	static applyToneOpinion(seen: string[], characterName: string,
			topic: Topic, tone: Tone, currentOpinion: number): number {
		if (tone !== Tone.KIND && tone !== Tone.RUDE) {
			return 0;
		}
		const key = Dialogue.opinionKey(characterName, topic, tone);
		if (seen.includes(key)) {
			return 0;
		}
		seen.push(key);
		if (tone === Tone.KIND) {
			return currentOpinion >= Dialogue.KIND_CEILING ? 0
				: Math.min(Dialogue.KIND_DELTA, Dialogue.KIND_CEILING - currentOpinion);
		}
		return currentOpinion <= Dialogue.RUDE_FLOOR ? 0
			: Math.max(Dialogue.RUDE_DELTA, Dialogue.RUDE_FLOOR - currentOpinion);
	}

	/** True when this character already used this topic+tone here. */
	static toneAlreadyUsed(seen: string[], characterName: string,
			topic: Topic, tone: Tone): boolean {
		return seen.includes(Dialogue.opinionKey(characterName, topic, tone));
	}

	/** Record a topic as discussed by this character (once). */
	static noteTopic(topicsDone: string[], characterName: string, topic: Topic): void {
		const key = Dialogue.topicKey(characterName, topic);
		if (!topicsDone.includes(key)) {
			topicsDone.push(key);
		}
	}

	private static normalize(text: string | null | undefined): string {
		return (text ?? "").trim().toLowerCase().replace(/[?.!,]+$/, "").trim();
	}

	/**
	 * Topic keyword routing, shared by typed commands and in-
	 * conversation choices. `names` are people who can be
	 * asked about (town NPCs); naming one routes to OTHERS.
	 * Returns null when nothing matches.
	 */
	static topicFor(words: string, names: string[]): Topic | null {
		const text = " " + Dialogue.normalize(words) + " ";
		for (const name of names) {
			if (text.includes(" " + name.toLowerCase() + " ")) {
				return Topic.OTHERS;
			}
		}
		if (Dialogue.containsAny(text, "yourself", "about you", "who are you", "backstory",
				"your story", "your past", "history of you", "oath", "yourself?")) {
			return Topic.SELF;
		}
		if (Dialogue.containsAny(text, "dungeon", "below", "downstairs", "delve", "boss",
				"rumor", "rumour", "hint", "stairs", "dead end", "loot")) {
			if (Dialogue.containsAny(text, "bosses beaten", "boss beaten", "recent", "lately")) {
				return Topic.EVENTS;
			}
			return Topic.DUNGEON;
		}
		if (Dialogue.containsAny(text, "gossip", "town", "news", "people", "cat", "well",
				"market", "alley")) {
			return Topic.GOSSIP;
		}
		if (Dialogue.containsAny(text, "recent", "events", "lately", "memorial", "graveyard",
				"death", "deaths", "died", "shipment", "shipments", "gift", "gifts",
				"opinion of me", "what happened")) {
			return Topic.EVENTS;
		}
		if (Dialogue.containsAny(text, "others", "other people", "opinion of", "think of",
				"neighbors", "neighbours")) {
			return Topic.OTHERS;
		}
		if (Dialogue.containsAny(text, "service", "trade", "shop", "bank", "account", "convert",
				"coin", "coins", "inn", "room", "storage", "rest", "spell", "spells",
				"scroll", "heal", "healing", "church", "buy", "sell", "price", "prices",
				"stock", "deposit", "withdraw", "rent")) {
			return Topic.SERVICE;
		}
		if (Dialogue.containsAny(text, "why", "down here", "here for", "came here")) {
			return Topic.WHY;
		}
		if (Dialogue.containsAny(text, "seen", "saw", "what is down", "what's down")) {
			return Topic.SEEN;
		}
		if (Dialogue.containsAny(text, "home", "from", "family", "where from")) {
			return Topic.HOME;
		}
		if (Dialogue.containsAny(text, "warning", "warn", "danger", "careful", "advice")) {
			return Topic.WARNING;
		}
		if (Dialogue.containsAny(text, "remember", "memory", "met before", "last time",
				"helped", "robbed", "attacked")) {
			return Topic.MEMORY;
		}
		if (Dialogue.containsAny(text, "sheet", "examine", "look you over", "stats", "gear")) {
			return Topic.SHEET;
		}
		if (Dialogue.containsAny(text, "goodbye", "bye", "leave", "farewell")) {
			return Topic.GOODBYE;
		}
		return null;
	}

	private static containsAny(paddedText: string, ...phrases: string[]): boolean {
		for (const phrase of phrases) {
			if (paddedText.includes(" " + phrase + " ")
					|| paddedText.includes(" " + phrase + "s ")) {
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
	 * `names` are the people who can be named here or asked about.
	 */
	static parseAsk(choice: string, names: string[]): Ask | null {
		const text = Dialogue.normalize(choice);
		let rest: string | null = null;
		for (const verb of ["ask ", "talk ", "speak ", "chat "]) {
			if (text.startsWith(verb)) {
				rest = text.substring(verb.length).trim();
				break;
			}
		}
		if (rest === null || rest === "") {
			return null;
		}
		rest = Dialogue.stripLeading(rest, "to ");
		rest = Dialogue.stripLeading(rest, "with ");
		let target = "";
		for (const name of names) {
			const lower = name.toLowerCase();
			if (rest === lower) {
				return null;
			}
			if (rest.startsWith(lower + " ")) {
				target = name;
				rest = rest.substring(lower.length).trim();
				break;
			}
		}
		if (rest.startsWith("about ")) {
			rest = rest.substring("about ".length).trim();
		} else if (target === "" && !rest.startsWith("about")) {
			if (!text.startsWith("ask ")) {
				return null;
			}
		}
		if (rest === "") {
			return null;
		}
		let other = "";
		for (const name of names) {
			if (rest === name.toLowerCase()
					|| rest.startsWith(name.toLowerCase() + " ")) {
				other = name;
				break;
			}
		}
		const topic = Dialogue.topicFor(rest, names);
		return { target, topic, other, rawTopic: rest };
	}

	private static stripLeading(text: string, prefix: string): string {
		return text.startsWith(prefix) ? text.substring(prefix.length).trim() : text;
	}

	/**
	 * In-conversation topic choice: a menu number (1-based into
	 * `menu`), a topic keyword, a person's name, or an
	 * "ask about ..." phrase. Null when unrecognized.
	 */
	static parseTopicChoice(choice: string, menu: Topic[], names: string[]): Topic | null {
		const text = Dialogue.normalize(choice);
		if (/^-?\d+$/.test(text)) {
			const number = parseInt(text, 10);
			if (number >= 1 && number <= menu.length) {
				return menu[number - 1];
			}
			return null;
		}
		let words = Dialogue.stripLeading(text, "ask ");
		words = Dialogue.stripLeading(words, "about ");
		let topic = Dialogue.topicFor(words, names);
		if (topic === null) {
			return null;
		}
		if (!menu.includes(topic)) {
			switch (topic) {
			case Topic.DUNGEON:
				topic = menu.includes(Topic.SEEN) ? Topic.SEEN : topic;
				break;
			case Topic.GOSSIP:
			case Topic.EVENTS:
				topic = menu.includes(Topic.MEMORY) ? Topic.MEMORY : topic;
				break;
			case Topic.SERVICE:
				topic = menu.includes(Topic.WARNING) ? Topic.WARNING : topic;
				break;
			case Topic.WHY:
			case Topic.SEEN:
			case Topic.HOME:
			case Topic.WARNING:
			case Topic.MEMORY:
				topic = menu.includes(Topic.DUNGEON) ? Topic.DUNGEON : topic;
				break;
			default:
				break;
			}
		}
		return menu.includes(topic) || topic === Topic.GOODBYE || topic === Topic.SHEET
			? topic : null;
	}

	/** The person named in a topic choice ("Elior", "ask about Elior"), or "". */
	static otherNamed(choice: string, names: string[]): string {
		const text = " " + Dialogue.normalize(choice) + " ";
		for (const name of names) {
			if (text.includes(" " + name.toLowerCase() + " ")) {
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
	static parseTone(choice: string): Tone | null {
		const text = Dialogue.normalize(choice);
		switch (text) {
		case "1": case "deeper": case "ask deeper": case "more":
		case "tell me more": case "go on": case "and then": case "why":
			return Tone.DEEPER;
		case "2": case "kind": case "say something kind": case "nice":
		case "thank": case "thanks": case "thank you": case "compliment":
		case "praise": case "warm":
			return Tone.KIND;
		case "3": case "neutral": case "keep it neutral": case "okay":
		case "ok": case "hmm": case "fair": case "i see": case "noted":
			return Tone.NEUTRAL;
		case "4": case "rude": case "say something rude": case "insult":
		case "mock": case "sneer": case "mean": case "cruel":
			return Tone.RUDE;
		default:
			if (text.startsWith("thank") || text.includes(" kind")) {
				return Tone.KIND;
			}
			if (text.includes("rude") || text.includes("insult")) {
				return Tone.RUDE;
			}
			if (text.includes("deeper") || text.includes("more")) {
				return Tone.DEEPER;
			}
			if (text.includes("neutral")) {
				return Tone.NEUTRAL;
			}
			return null;
		}
	}

	/** Exit words shared by every conversation menu. */
	static isGoodbye(choice: string): boolean {
		const text = Dialogue.normalize(choice);
		return text === "goodbye" || text === "bye" || text === "leave"
			|| text === "back" || text === "done" || text === "exit"
			|| text === "farewell" || text === "0";
	}

	private static readonly TEMPERAMENTS: string[] = [
		"dry-humored", "soft-spoken", "superstitious", "blunt",
		"cheerful under pressure", "watchful", "proud", "homesick",
		"curious", "cautious", "warm", "sarcastic",
	];
	private static readonly HABITS: string[] = [
		"counts exits under their breath", "taps their weapon when thinking",
		"hums when nervous",
		"keeps a lucky coin turning over their knuckles",
		"checks the ceiling before sitting",
		"names every door they pass",
		"saves string, wax, and other people's leavings",
		"prays before meals, even bad ones",
	];
	private static readonly VALUES: string[] = [
		"believe debts should be named plainly",
		"think courage is mostly preparation",
		"trust people who share food", "hate being pitied",
		"would rather be owed than owing", "keep promises literally",
		"forgive faster than they forget",
		"measure wealth in safe nights",
	];
	private static readonly HOMES: string[] = [
		"Meadowhelm", "Thornwick", "Emberfall", "Millow", "Fenner Hollow",
		"Galloway", "Rook's Landing", "Underbough", "Sorn", "Albaford",
	];

	/** Java String.hashCode, spelled out so TypeScript matches exactly. */
	static stableHash(key: string | null | undefined): number {
		let hash = 0;
		const text = key ?? "";
		for (let i = 0; i < text.length; i++) {
			hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
		}
		return hash;
	}

	private static traitFrom(pool: string[], hash: number, salt: number): string {
		let mixed = (hash ^ Math.imul(salt, 0x9e3779b9)) | 0;
		mixed ^= mixed >>> 16;
		const index = ((mixed % pool.length) + pool.length) % pool.length;
		return pool[index];
	}

	/** [temperament, habit, value] for a generated NPC. */
	static traitsFor(key: string): string[] {
		const hash = Dialogue.stableHash(key);
		return [
			Dialogue.traitFrom(Dialogue.TEMPERAMENTS, hash, 1),
			Dialogue.traitFrom(Dialogue.HABITS, hash, 2),
			Dialogue.traitFrom(Dialogue.VALUES, hash, 3),
		];
	}

	/** The home town a generated NPC talks about. */
	static homeFor(key: string): string {
		return Dialogue.traitFrom(Dialogue.HOMES, Dialogue.stableHash(key), 4);
	}
}

// Java nested-type spellings for importers.
export namespace Dialogue {
	export type Topic = import("./Dialogue.js").Topic;
	export type Tone = import("./Dialogue.js").Tone;
	export type Ask = import("./Dialogue.js").Ask;
}
