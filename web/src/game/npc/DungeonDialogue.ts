import { Dialogue, Topic, Tone } from "./Dialogue.js";

/**
 * Dungeon conversation content: prisoner, pilgrim, ghost, rival,
 * wounded adventurer, and anyone else the registry sends back.
 * Generated personality traits (Dialogue.traitsFor) and a home town
 * make each generated NPC a specific person; returning NPCs greet
 * and answer from remembered helped/healed/robbed/attacked history.
 * They are fourth-wall aware like the town -- they remember prior
 * characters -- but address only the current character by name.
 *
 * Variant picks consume exactly one Rng draw each, mirroring the
 * Java engine for seeded parity.
 */

/** Everything a dungeon line can reference, plain data. */
export interface DungeonContext {
	characterName: string;
	kind: string;
	npcName: string;
	race: string;
	className: string;
	alignment: string;
	level: number;
	weapon: string;
	floor: number;
	hint: string;
	traits: string[];
	home: string;
	opinion: number;
	returning: boolean;
	helped: boolean;
	healed: boolean;
	robbed: boolean;
	attacked: boolean;
	harmed: boolean;
	timesMet: number;
	visits: number;
	charRace: string;
	charClass: string;
	charAlignment: string;
	fallen: boolean;
	charHp: number;
	charMaxHp: number;
	charLevel: number;
}

export class DungeonDialogue {
	static readonly MENU: Topic[] = [
		Topic.WHY, Topic.SEEN, Topic.HOME, Topic.WARNING,
		Topic.SELF, Topic.MEMORY, Topic.SHEET, Topic.GOODBYE,
	];

	private static readonly KINDS: string[] = [
		"prisoner", "pilgrim", "ghost", "rival", "wounded", "default", "merchant",
	];
	private static readonly GREET: string[][] = [
  [
    "Please -- {name}, is it? I'm {npc}. The boss keeps the keys. {hint}",
    "Chains first, introductions second: {npc}, {race} {class}, and very tired of this room, {name}.",
    "You are not the boss, {name}, which makes you my favorite person today. I'm {npc}."
  ],
  [
    "The deep places test us all, {name}. I'm {npc}, {race} {class}, walking a hard road on purpose.",
    "Blessings, {name}. {npc} is my name; the dark is my chapel just now.",
    "You walk with purpose, {name}. So do I. The dungeon dislikes both of us for it."
  ],
  [
    "I died down here, you know, {name}. {npc}, formerly {race} {class}, currently an cautionary tale.",
    "Oh. A living one. {name}, I'm {npc}. Mind the cold spot; that's me.",
    "Don't make my mistake, {name}: potions, friend. Always potions. I'm {npc}, and I am the evidence."
  ],
  [
    "Race you to the boss, {name}. {npc}, {race} {class}, and already ahead in spirit.",
    "Well, {name}. Competition. I'm {npc}. Try to keep up and try not to die; both ruin the race.",
    "Another delver! {name}, I'm {npc}. The boss is mine, but I'll share the warning."
  ],
  [
    "Bit off more than I could chew, {name}. {npc}, {race} {class}, currently leaking. Heal me, spare a potion, or leave me -- I'll still be here if you come back.",
    "{name}. I'm {npc}. Clutching a wound is my whole introduction today; the rest of me is better company.",
    "An oath doesn't stop bleeding, apparently, {name}. I'm {npc}. My own hands are spent; yours aren't."
  ],
  [
    "{name}. I'm {npc}, {race} {class}. The dark makes neighbors of strangers.",
    "Well met, {name}, insofar as down here allows. {npc}, at your service and my own.",
    "You look like a person with an exit plan, {name}. I'm {npc}. Share the optimism."
  ],
  [
    "Trade, {name}? I'm {npc}, {race} {class} -- pack open, prices honest-ish, potions cold. 'trade' to browse.",
    "{name}. {npc}. I sell to delvers because the boss never tips. Buy, sell, or talk; all three are commerce.",
    "Down here everything has a price, {name}. Mine are merely written down. I'm {npc}; 'trade' when ready."
  ]
];
	private static readonly RETURNING: string[][] = [
  [
    "You again -- well, {name}, this time. You helped me once. I don't forget that.",
    "{name}. Funny how the dungeon keeps seating us together. I owe you; I remember the amount.",
    "Back again, {name}. Last time you were kind. That travels further down here than light."
  ],
  [
    "I remember you, whatever name you're wearing, {name}. Keep your hands where I can see them.",
    "You. {name}, is it now. My pockets remember you even if the name changed.",
    "Step back, {name}. We have history, and none of it is the friendly kind."
  ],
  [
    "We keep meeting down here, {name}. Funny, that.",
    "{name}. Again. The dungeon has a small cast and a long memory.",
    "Back again, {name}. At this rate we should exchange forwarding addresses. The boss's door, presumably."
  ],
  [
    "Walk away, {name}. Or speak quickly and prove the last meeting wrong.",
    "{name}. My opinion of you arrived before you did. It isn't warm.",
    "Keep your distance, {name}. Conversation is a privilege you spent."
  ]
];
	private static readonly REACT: string[][] = [
  [
    "Fallen paladin, {name}? The tarnish shows even down here. Mercy still counts, if you do.",
    "An oathbreaker with kind hands would be a story, {name}. Choose the story."
  ],
  [
    "You're hurt too, {name}. We make a fine pair of warnings.",
    "{hp} of {maxHp}, {name}. Potions, friend. I say it as a professional."
  ],
  [
    "A fellow {charClass}, {name}. Then you know the discipline, or the costume.",
    "{charClass} to {charClass}, {name}: the work matters in the dark too."
  ],
  [
    "{charRace} down here, {name}. The dungeon sorts all peoples rudely.",
    "Another {charRace} face. Home feels briefly closer, {name}."
  ],
  [
    "{charAlignment}, {name}. The dark approves of you. I am deciding.",
    "That {charAlignment} streak shows, {name}. Mind it doesn't spend you."
  ]
];
	private static readonly TOPIC: string[][][] = [
  [
    [
      "I came for loot like everyone, {name}. The boss's people collected me instead. Now I'm inventory with opinions.",
      "Debt, {name}. The kind that sends a {class} downstairs with a {weapon} and poor arithmetic.",
      "I followed a rumor about dead-end treasure. The treasure was real. So was the trap."
    ],
    [
      "I've seen the boss's people come and go. {hint} That's the useful part; the rest is chains.",
      "Dead ends hide loot, {name}. I heard them stash it. Search where the path gives up.",
      "Chests bite, walls crack, and the boss keeps the keys and the exit. I've had time to catalogue."
    ],
    [
      "Home is {home}, {name}. I think about its door a lot from this side of chains.",
      "{home}. Small, stubborn, and currently very far away. I intend to argue with it again in person.",
      "I left {home} owing money and pride. I'd settle for owing only money now."
    ],
    [
      "Warning, {name}: the boss keeps keys, loot, and the exit. Prepare for one decisive fight. {hint}",
      "Don't trust a quiet room. Quiet down here is just teeth holding still.",
      "Carry potions. Chains teach you what helpless costs."
    ],
    [
      "{npc}, {race} {class}, {alignment}. {trait}. {habit}. Currently: chained, which concentrates the personality.",
      "I'm {trait}, {name}, and I {value}. The chains are new; the rest is original.",
      "Level {level} {class} with a {weapon} I can't reach. Biography in one sentence, {name}."
    ]
  ],
  [
    [
      "Pilgrimage, {name}. The deep places strip a person to the honest parts. I came to meet mine.",
      "My faith sent me down to carry light where it is scarce. The dungeon is testing the carrying.",
      "I walk for the dead who never came up, {name}. Someone should say their names below."
    ],
    [
      "I have seen shrines scratched in walls and names carved by the dying. {hint}",
      "The dark is honest about hunger, {name}. Boss, loot, exit: it keeps all three together.",
      "Wounded strangers remember help. I have seen mercy travel further than torchlight."
    ],
    [
      "Home is {home}, {name}, though the road is a kind of home too. A colder one.",
      "{home} sent me with prayers and a packed lunch. The prayers lasted longer.",
      "I will return to {home} changed, or be remembered there kindly. Both are acceptable pilgrimages."
    ],
    [
      "Warning, {name}: pride descends faster than people. Mind yours on the stairs. {hint}",
      "The dungeon tests the honest parts. Bring potions for the rest.",
      "Help the wounded. Harm travels; so does mercy. Choose your echo."
    ],
    [
      "{npc}, {race} {class}, {alignment}. {trait}. {habit}. The road made the rest.",
      "I'm {trait}, {name}. I {value}. Pilgrimage is just biography with walking.",
      "Level {level}, {class}, carrying light and a {weapon}. Both get heavy."
    ]
  ],
  [
    [
      "I came for glory, {name}, which is loot with better PR. The dungeon kept the glory and me.",
      "I followed a rival, a rumor, and my own pride, in that order. Pride was the fatal one.",
      "Treasure, {name}. Dead ends hide it. So do bosses. I learned both lessons once, permanently."
    ],
    [
      "I've seen my own mistake from every angle, {name}. {hint} Don't repeat the composition.",
      "Dead ends, boss loot, biting chests. I know the catalogue; I am an entry in it.",
      "Potions, friend. I have seen the alternative. I am the alternative."
    ],
    [
      "Home was {home}, {name}. I haunt the dungeon, but I dream of that door.",
      "{home}. I left it chasing glory. Tell it I learned, if you ever pass through.",
      "My people in {home} think I'm missing. They're half right, which is the worst fraction."
    ],
    [
      "Warning from the evidence, {name}: potions, dead ends searched slowly, boss prepared for. {hint}",
      "Don't chase glory past your exit. I did. I'm the tour guide now.",
      "Chests bite. Walls crack. Rooms lie. Examine first, {name}."
    ],
    [
      "{npc}, formerly {race} {class}, {alignment}. {trait} in life; {habit} in death, out of habit.",
      "I'm {trait}, {name}, even now. I {value}. Death edits less than you'd think.",
      "Level {level} when I died. The dungeon kept the sheet and the story."
    ]
  ],
  [
    [
      "To beat the boss first, {name}. Glory, loot, and the look on other delvers' faces. In that order, mostly.",
      "Someone bet I couldn't. Down here, that's practically a summons.",
      "The boss has the good stuff and the way out. I want both before you do. Friendly, of course."
    ],
    [
      "I've scouted ahead, {name}. {hint} You're welcome; try not to waste it.",
      "Dead ends first, boss second, glory third. That's the order that keeps you alive to brag.",
      "The boss keeps the best loot on its person. Race you to the taking."
    ],
    [
      "{home}, {name}. They'll hear about the boss from me, firsthand and exaggerated.",
      "Home is {home}. I left to become a story there. Working on the ending.",
      "{home} bet against me, {name}. I collect on bets."
    ],
    [
      "Warning, {name}: I'll beat you to the boss, but I won't watch you die stupidly. Potions. {hint}",
      "Dead ends first, boss second. Greed past your exit is how rivals become ghosts.",
      "The boss hits like a door closing. Prepare single-problem answers."
    ],
    [
      "{npc}, {race} {class}, {alignment}. {trait}. {habit}. Faster than you, probably.",
      "I'm {trait}, {name}, and I {value}. Rivalry is just admiration with a stopwatch.",
      "Level {level} {class}, {weapon} ready. Biography and threat in one."
    ]
  ],
  [
    [
      "Loot, duty, pride -- pick one, {name}, I was carrying all three when it bit me.",
      "I came to prove something. The dungeon graded it in blood. Currently: incomplete.",
      "A rumor about dead-end treasure, {name}. True rumor. Expensive verification."
    ],
    [
      "I saw what bit me, {name}, briefly and from underneath. {hint}",
      "Dead ends hide loot and teeth. Search slowly; I searched at a run.",
      "The boss is the exit fee. Everything before it is negotiation with claws."
    ],
    [
      "{home}, {name}. I'd like to see it again with all my blood inside me, ideally.",
      "Home is {home}. Small door, warm hearth, no teeth. I miss the no-teeth part.",
      "I left {home} proud. I'll return grateful, if I return."
    ],
    [
      "Warning, {name}: what bit me is still down here. Search slowly, heal early. {hint}",
      "Don't run wounded. I did. The dungeon grades that in blood.",
      "Carry more potions than pride says. Pride is a poor healer."
    ],
    [
      "{npc}, {race} {class}, {alignment}. {trait}. {habit}. Currently leaking, which is not my best trait.",
      "I'm {trait}, {name}. I {value}. The wound is temporary; the rest is me.",
      "Level {level} {class} with a {weapon} and a new respect for potions."
    ]
  ],
  [
    [
      "Loot, duty, or curiosity, {name} -- down here they all wear the same boots.",
      "I came because the stairs were there and home was not enough. It sounded better above ground.",
      "Treasure and a way out, {name}. Same as you, unless you're lying beautifully."
    ],
    [
      "I've seen enough to respect dead ends and fear chests, {name}. {hint}",
      "Boss, loot, exit, all in one room. The dungeon economizes.",
      "Wounded folk remember help and harm in equal detail. Choose your entry."
    ],
    [
      "Home is {home}, {name}. Far enough to miss, near enough to aim for.",
      "{home}. I left it for reasons that sounded better above ground.",
      "I think about {home} when the dark gets loud. It helps."
    ],
    [
      "Warning, {name}: boss is the exit, dead ends hide loot, chests bite. {hint}",
      "Potions, patience, and an exit plan that isn't hope.",
      "Help or harm, the wounded remember. So will you, eventually."
    ],
    [
      "{npc}, {race} {class}, {alignment}. {trait}. {habit}.",
      "I'm {trait}, {name}, and I {value}. The dark hasn't edited that yet.",
      "Level {level} {class}, {weapon} in hand. Biography enough for down here."
    ]
  ],
  [
    [
      "Why down here, {name}? Delvers carry gold and need potions. I am the meeting point, with a pack.",
      "The dungeon is a market with teeth. I price the teeth in, {name}.",
      "I followed the money, {name}. It led downstairs and started bleeding. So: potions."
    ],
    [
      "Seen: bosses hoard, chests bite, and nobody packs enough torches. {hint}",
      "I've seen delvers sell their last potion and buy it back at my markup. Plan better, {name}.",
      "Dead ends hide loot, {name}. Also me, occasionally. Both are worth the walk."
    ],
    [
      "Home is {home}, {name}. I send coin back and keep the road. It balances, mostly.",
      "{home} has a shop with a roof. I chose this. The ledger and I have discussed it.",
      "I think about {home} when business is slow. Then someone bleeds nearby and business resumes."
    ],
    [
      "Warning, {name}: my prices rise when you are rude and fall when you are kind. Opinion is currency. {hint}",
      "Never sell your last light source, {name}. I will buy it. That is not the same as advice.",
      "Boss is the exit, {name}. Stock up before, not during. I cannot follow you in. Well. I choose not to."
    ],
    [
      "{npc}, {race} {class}, {alignment}. {trait}. {habit}. The pack is the biography.",
      "I'm {trait}, {name}, and I {value}. Merchant is a life, not a class you pick -- remember that in town.",
      "Level {level} {class}, {weapon} for disagreements. Mostly I disagree about prices."
    ]
  ]
];
	private static readonly MEMORY: string[][] = [
  [
    "You helped me once, {name}. I remember the kindness in detail; down here, detail is survival.",
    "Helped, healed, remembered. That's my whole ledger with you, {name}, and it's a good one.",
    "Last time you chose mercy. I have been carrying that further than my {weapon}."
  ],
  [
    "You robbed me once, {name}. Pockets remember. So do I, in detail.",
    "Robbed, and not forgotten. If we trade words now, keep your hands visible.",
    "Last time you took. This time, prove the story can change."
  ],
  [
    "You attacked me once, {name}. The scar remembers the argument.",
    "Attacked, harmed, remembered. Conversation now is you spending credit you haven't earned.",
    "We have fought, {name}. I'd rather not add a verse."
  ],
  [
    "We've met {timesMet} times by my count, {name}. The dungeon keeps seating us together.",
    "Returning faces are rare down here. Yours is one of mine now, {name}.",
    "I remember you, {name}, whatever name the stairs gave you this time."
  ],
  [
    "No history between us yet, {name}. Down here, that's a clean page. Mind what you write.",
    "First meeting, {name}. The dungeon will remember it even if we don't.",
    "We start neutral, {name}. That's rarer than loot."
  ]
];
	private static readonly DEEPER: string[][] = [
  [
    "The long version has debts, pride, and a door I shouldn't have opened. The short version got me here.",
    "Ask me above ground sometime, {name}. Down here, reasons get edited by teeth."
  ],
  [
    "I've seen names carved where people stopped. Read them slowly; they're warnings with handwriting.",
    "The boss room is a locked door with teeth. Everything else is rehearsal."
  ],
  [
    "{home} has a door that sticks in winter. I think about that door more than treasure.",
    "Home is where they know your name without the dungeon's edits, {name}."
  ],
  [
    "Potions, patience, dead ends searched slowly. That's the whole catechism.",
    "Greed past your exit is how delvers become decor. Mind the line."
  ],
  [
    "{trait}, {habit}, and I {value}. That's the honest sheet, {name}.",
    "Biography down here is mostly what you do when hurt. Watch, and you'll know me."
  ],
  [
    "Memory is the only loot nobody can take, {name}. I keep mine exact.",
    "The dungeon remembers faces. So do I. It's a survival skill with feelings."
  ]
];
	private static readonly TONE: string[][] = [
  [
    "...Thank you, {name}. Kindness down here is a light source.",
    "That was decently said. I shall carry it a while.",
    "You mean that. Then it counts double in the dark."
  ],
  [
    "Noted, {name}. The dungeon just learned your name in a worse tone.",
    "Insult is a poor weapon and I've seen better.",
    "Continue, {name}, and this conversation ends."
  ],
  [
    "Fair enough, {name}. Plain and honest. Continue.",
    "Mm. No embroidery. The dark approves.",
    "Noted. Neutral is a currency I accept."
  ]
];
	private static readonly GOODBYE: string[][] = [
  [
    "Go, {name}. Kill the boss, keep the keys, remember the chained.",
    "Mind the stairs, {name}. Come back with keys or not at all -- preferably keys."
  ],
  [
    "Walk well, {name}. Light travels with the kind.",
    "Go with blessings, {name}, and potions. Both."
  ],
  [
    "Go live, {name}. It's a better story than mine.",
    "Mind the dead ends, {name}. Don't join the catalogue."
  ],
  [
    "Race you, {name}. Try to keep up and stay alive; both matter.",
    "Go on. Boss first, bragging after."
  ],
  [
    "Go carefully, {name}. I'll be here, or better, I won't need to be.",
    "Mind what bit me, {name}. Heal early."
  ],
  [
    "Go carefully, {name}. The dark is listening.",
    "Mind the stairs, {name}. Come back up them."
  ],
  [
    "Spend well, {name}. Come back rich or come back bleeding -- I stock for both.",
    "Good trading, {name}. Mind the boss; he never pays his tab."
  ]
];

	private constructor() {
	}

	private static kindIndex(kind: string): number {
		const index = DungeonDialogue.KINDS.indexOf(kind);
		return index < 0 ? DungeonDialogue.KINDS.indexOf("default") : index;
	}

	static topicLabel(topic: Topic, npcName: string): string {
		switch (topic) {
		case Topic.WHY: return "Ask why they are down here";
		case Topic.SEEN: return "Ask what they have seen";
		case Topic.HOME: return "Ask about home";
		case Topic.WARNING: return "Ask for a warning";
		case Topic.SELF: return "Ask about " + npcName;
		case Topic.MEMORY: return "Ask what they remember";
		case Topic.SHEET: return "Look " + npcName + " over (sheet)";
		case Topic.GOODBYE: return "Say goodbye";
		default: return "Ask";
		}
	}

	static topicCommand(topic: Topic): string {
		switch (topic) {
		case Topic.WHY: return "ask about why";
		case Topic.SEEN: return "ask about seen";
		case Topic.HOME: return "ask about home";
		case Topic.WARNING: return "ask about warning";
		case Topic.SELF: return "ask about yourself";
		case Topic.MEMORY: return "ask about memory";
		case Topic.SHEET: return "sheet";
		case Topic.GOODBYE: return "goodbye";
		default: return "ask";
		}
	}

	static greeting(context: DungeonContext): string {
		let line: string;
		if (context.returning && context.visits <= 1) {
			const category = (context.helped || context.healed) ? 0
				: (context.robbed || context.attacked || context.harmed) ? 1 : 2;
			line = Dialogue.pick(DungeonDialogue.RETURNING[category]);
		} else if (context.opinion < -10) {
			line = Dialogue.pick(DungeonDialogue.RETURNING[3]);
		} else {
			line = Dialogue.pick(DungeonDialogue.GREET[DungeonDialogue.kindIndex(context.kind)]);
		}
		const reaction = DungeonDialogue.reactionCategory(context);
		if (reaction >= 0) {
			line += " " + Dialogue.pick(DungeonDialogue.REACT[reaction]);
		}
		return DungeonDialogue.fill(line, context);
	}

	private static reactionCategory(context: DungeonContext): number {
		if (context.fallen) {
			return 0;
		}
		if (context.charHp * 5 <= Math.max(1, context.charMaxHp) * 3) {
			return 1;
		}
		if (context.charClass === context.className) {
			return 2;
		}
		if (context.charRace === context.race) {
			return 3;
		}
		if (context.charAlignment.includes("Evil")) {
			return 4;
		}
		return -1;
	}

	static topicLine(topic: Topic, context: DungeonContext): string {
		let line: string;
		if (topic === Topic.MEMORY) {
			const category = (context.helped || context.healed) ? 0
				: context.robbed ? 1
				: (context.attacked || context.harmed) ? 2
				: (context.returning || context.timesMet > 1) ? 3 : 4;
			line = Dialogue.pick(DungeonDialogue.MEMORY[category]);
		} else {
			let topicIndex: number;
			switch (topic) {
			case Topic.WHY: topicIndex = 0; break;
			case Topic.SEEN: topicIndex = 1; break;
			case Topic.HOME: topicIndex = 2; break;
			case Topic.WARNING: topicIndex = 3; break;
			default: topicIndex = 4; break;
			}
			line = Dialogue.pick(
				DungeonDialogue.TOPIC[DungeonDialogue.kindIndex(context.kind)][topicIndex]);
		}
		return DungeonDialogue.fill(line, context);
	}

	static deeperLine(topic: Topic, context: DungeonContext): string {
		let topicIndex: number;
		switch (topic) {
		case Topic.WHY: topicIndex = 0; break;
		case Topic.SEEN: topicIndex = 1; break;
		case Topic.HOME: topicIndex = 2; break;
		case Topic.WARNING: topicIndex = 3; break;
		case Topic.MEMORY: topicIndex = 5; break;
		default: topicIndex = 4; break;
		}
		return DungeonDialogue.fill(Dialogue.pick(DungeonDialogue.DEEPER[topicIndex]), context);
	}

	static toneLine(tone: Tone, context: DungeonContext): string {
		const toneIndex = tone === Tone.KIND ? 0 : tone === Tone.RUDE ? 1 : 2;
		return DungeonDialogue.fill(Dialogue.pick(DungeonDialogue.TONE[toneIndex]), context);
	}

	static goodbyeLine(context: DungeonContext): string {
		return DungeonDialogue.fill(
			Dialogue.pick(DungeonDialogue.GOODBYE[DungeonDialogue.kindIndex(context.kind)]),
			context);
	}

	static variantCount(kind: string, topic: Topic): number {
		if (topic === Topic.MEMORY) {
			return DungeonDialogue.MEMORY[4].length;
		}
		let topicIndex: number;
		switch (topic) {
		case Topic.WHY: topicIndex = 0; break;
		case Topic.SEEN: topicIndex = 1; break;
		case Topic.HOME: topicIndex = 2; break;
		case Topic.WARNING: topicIndex = 3; break;
		case Topic.SELF: topicIndex = 4; break;
		default: topicIndex = -1; break;
		}
		return topicIndex < 0 ? 0
			: DungeonDialogue.TOPIC[DungeonDialogue.kindIndex(kind)][topicIndex].length;
	}

	private static fill(line: string, context: DungeonContext): string {
		const traits = context.traits;
		const trait = traits.length > 0 ? traits[0] : "watchful";
		const habit = traits.length > 1 ? traits[1] : "counts exits";
		const value = traits.length > 2 ? traits[2] : "keep promises";
		const habitSentence = habit === "" ? habit
			: habit.charAt(0).toUpperCase() + habit.substring(1);
		const values: Record<string, string> = {
			"{name}": context.characterName,
			"{npc}": context.npcName,
			"{race}": context.race,
			"{class}": context.className,
			"{alignment}": context.alignment,
			"{level}": String(context.level),
			"{weapon}": context.weapon ?? "weapon",
			"{floor}": String(context.floor),
			"{hint}": context.hint,
			"{trait}": trait,
			"{habit}": habitSentence,
			"{value}": value,
			"{home}": context.home,
			"{timesMet}": String(context.timesMet),
			"{charRace}": context.charRace,
			"{charClass}": context.charClass,
			"{charAlignment}": context.charAlignment,
			"{hp}": String(context.charHp),
			"{maxHp}": String(context.charMaxHp),
		};
		let out = line;
		for (const [key, val] of Object.entries(values)) {
			out = out.split(key).join(val);
		}
		return out;
	}
}
