import type { Character } from "../character/Character.js";
import { Dialogue, Topic, Tone } from "../npc/Dialogue.js";
import { Rng } from "../../util/Rng.js";
import { Town } from "./Town.js";
import { TownNpc } from "./TownNpc.js";

/**
 * Town conversation content: what Rose, Elior, Erika, Ali, Mousey,
 * and Lamp say when a character actually talks with them, beyond
 * the one-line greetings in TownDialogue (which still serve the
 * service screens). Personalities: Rose shrewd and warm, Elior dry,
 * Erika a paladin innkeeper, Ali scholarly, Mousey gentle, Lamp a
 * rambling drunk whose hints are true.
 *
 * Every line addresses the current character by name and never
 * references the player; prior characters are other people. Variant
 * picks consume exactly one Rng draw each (greeting base, greeting
 * reaction, topic, deeper/tone, goodbye) so seeded Java/TypeScript
 * runs stay in parity. Placeholders: {name} {town} {lastDeath}
 * {lastCharacter} {race} {class} {alignment} {level} {hp} {maxHp}
 * {weapon} {bosses} {townBosses} {shipments} {lampGifts} {deaths}
 * {memorial} {deadNpc} {opinionLabel} {other} {deepest}.
 */
export class TownConversation {
	/** Topics on the town conversation menu, in menu order. */
	static readonly MENU: Topic[] = [
		Topic.SELF, Topic.SERVICE, Topic.GOSSIP, Topic.DUNGEON,
		Topic.OTHERS, Topic.EVENTS, Topic.SHEET, Topic.GOODBYE,
	];

	private static readonly GREET: string[][][] = [
  [
    [
      "New face, {name}. I'm Rose. Everything on the shelves is everything there is, so buy it before someone braver does.",
      "{name}, is it? You have the look of a starting purse about to become equipment. I'm Rose. Daggers that way, regrets free."
    ],
    [
      "Well, {name}. Funny -- {lastDeath} had exactly your taste in starting equipment. Shame about {lastDeath}. The shelves remember.",
      "Another new face. {name}. I sold {lastDeath} a perfectly good breastplate once. It is down there now. Everything of {lastDeath}'s is."
    ],
    [
      "{name}. Still alive, then. The empty spots on the shelves missed you.",
      "Back again, {name}? Buy something sharp. The dungeon has been asking about you by description."
    ],
    [
      "{name}, again. At this point I should charge you rent for standing in the good light.",
      "You know where everything is, {name}. That either makes you a regular or a warning to the stock."
    ],
    [
      "{name}. My favorite kind of customer: breathing, solvent, and back for more.",
      "There you are, {name}. I kept the good shelf dusted. Do not tell Elior I play favorites; he will invoice me for it."
    ],
    [
      "{name}. Prices went up. Funny how that happens after certain incidents.",
      "Oh, it is you, {name}. Everything costs extra now. Consider it a character tax."
    ],
    [
      "{name}. Buy, sell, or leave. My hand stays where you can see it; yours had better do the same.",
      "Still trading, {name}, because coin is coin. Do not mistake that for forgiveness."
    ],
    [
      "{name}. One wrong move and we finish what you started. State your business.",
      "I have not forgotten, {name}. Neither has the till. Neither, I suspect, has the dungeon."
    ]
  ],
  [
    [
      "{name}. I am Elior. I convert coin, and for five gold I will grant you access to the account -- the balance outlives most arrangements; each new face pays its own fee.",
      "Sit, {name}. Ten copper to the silver, ten silver to the gold, ten gold to the platinum, twenty electrum to the platinum. I do not round. I never round."
    ],
    [
      "{name}. A new account holder, potentially. {lastDeath} never opened one. Everything {lastDeath} carried is still down there, accruing nothing.",
      "Ah, {name}. The account, if there is one, remembers. Accounts are good that way. People come and go; balances persist."
    ],
    [
      "{name}. Your balance is exactly where you left it. I checked twice. Habit.",
      "Back, {name}. Coin to convert, or coin to keep safe from your next adventure?"
    ],
    [
      "{name}. You know the procedure. That saves us both the fiction of small talk.",
      "Again, {name}. The ledger has a page with your name and, unusually, a future."
    ],
    [
      "{name}. A pleasure, in the restrained sense. Your account and I have been expecting you.",
      "Sit, {name}. Trust, once earned, compounds. Yours has."
    ],
    [
      "{name}. Fees have been adjusted. Trust is a currency too, and yours is depreciated.",
      "I will still do business with you, {name}. I simply charge what the risk is worth now."
    ],
    [
      "{name}. State your transaction. Nothing else is on offer.",
      "The vault is closed to you in every way that matters, {name}. Coin conversion only, and briefly."
    ],
    [
      "{name}. I keep accounts, not grudges, but the distinction has worn thin. Speak and go.",
      "One transaction, {name}, conducted at arm's length. Do not test the length."
    ]
  ],
  [
    [
      "{name}! Come in, come in. I'm Erika. Two gold gets you the room upstairs for as long as you're around. Store what you can't carry; it'll be here when you get back. If you get back.",
      "New guest! {name}, right? I keep a room for adventurers. Two gold, your things stay safe even if you don't. Especially if you don't."
    ],
    [
      "{name}. Hmm. You remind me of {lastDeath}. Same walk, same way of looking at the stairs. {lastDeath}'s things are still in the room, you know.",
      "Oh. {name}. I was just thinking about {lastDeath}. I do that a lot. Room's two gold, same as always. Same as it was for {lastDeath}."
    ],
    [
      "{name}! Still breathing! Room's just as you left it. I dusted. Don't tell anyone I dusted.",
      "There's my guest. {name}, sit. You look like a dungeon happened to you."
    ],
    [
      "{name}, again! At this point the stairs know your boots. Come in before Lamp starts a verse about you.",
      "You know where the hearth is, {name}. Sit. I'll pretend I wasn't watching the door."
    ],
    [
      "{name}! My favorite returning guest. Don't tell the others; they haunt competitively.",
      "There you are, {name}. Alive, upright, and welcome. Two of those are negotiable; the welcome isn't."
    ],
    [
      "{name}. Room costs more now. Funny how trouble follows you in and rent follows trouble.",
      "I'll still rent to you, {name}. I'm not a monster. But it's going to cost you."
    ],
    [
      "{name}. You'll get a room and a fair price, because the oath says so. Warmth is extra, and you're short on credit.",
      "State your business, {name}. The sword stays sheathed unless you give it a reason."
    ],
    [
      "{name}. I have not forgotten, and neither has the oath. Room, rest, or leave.",
      "Mercy is part of the oath, {name}. So is memory. Choose carefully."
    ]
  ],
  [
    [
      "{name}. Spells for sale, finite scrolls, no refunds on enlightenment. What does your class list allow?",
      "Ah, {name}. Mind the scrolls, mind your handwriting, and we shall get along. I am Ali."
    ],
    [
      "{name}. A new student, potentially. {lastDeath} had a spellbook once. The dungeon has it now, presumably mis-shelved.",
      "Well. {name}. The catalogue updates itself again. {lastDeath} is a footnote now; try to be a chapter."
    ],
    [
      "{name}. Back for more knowledge, or merely to admire the shelving?",
      "Return noted, {name}. Your previous selections suggest either planning or optimism."
    ],
    [
      "{name}, again. At this rate I shall assign you a shelf mark.",
      "You know the catalogue, {name}. That makes you either educated or dangerous."
    ],
    [
      "{name}. A pleasure. Your questions have improved, which is rarer than your loot.",
      "Sit, {name}. Tea is not offered; precision is."
    ],
    [
      "{name}. Prices reflect recent events. Knowledge remembers, even when I am polite.",
      "Still trading, {name}. Scrolls for coin, and no credit for character."
    ],
    [
      "{name}. State the spell. Nothing else is available to you here.",
      "Hands visible, {name}. The scrolls are warded and so is my patience."
    ],
    [
      "{name}. One transaction, conducted precisely. Do not improvise.",
      "I have catalogued your behavior, {name}. It is filed under warnings."
    ]
  ],
  [
    [
      "Welcome to {town}, {name}. Hurt? Healing is a small sum -- the dungeon doesn't patch anyone up for free. The graveyard through the side gate has enough company.",
      "Come in, {name}. I'm Mousey. Sit where it's warm. Bandages first, questions after."
    ],
    [
      "Oh, {name}. A new face. {lastDeath} sat right there once. The graveyard has {lastDeath} now, and fresh flowers. Sit anyway; the living need chairs too.",
      "Well, {name}. You remind me of {lastDeath} in the way that matters: still hoping. Let's keep you that way."
    ],
    [
      "{name}. Back again, and mostly in one piece. My favorite kind of visit.",
      "There you are, {name}. Sit. Let me look at you before you tell me you're fine."
    ],
    [
      "{name}, again. The herb pot by the door knows your boots by now.",
      "You know where the bandages are, {name}. That means either trust or habit. Both are fine."
    ],
    [
      "{name}. Come in, come in. Your visits make the church feel less like a waiting room.",
      "There you are, {name}. Alive and welcome. I keep both lists; you're on the good one."
    ],
    [
      "Come in, {name}. Healing costs a bit more for you just now. The door still opens; that part doesn't change.",
      "{name}. I'll patch you up. Prices remember what my heart tries not to."
    ],
    [
      "{name}. Sit, state where it hurts, and keep your hands where I can see them.",
      "I'll heal you, {name}, because that's the work. Don't mistake it for trust."
    ],
    [
      "{name}. One healing, conducted carefully. Then you go, and we both think about why.",
      "Mercy is real here, {name}. So is memory. Choose which one you feed."
    ]
  ],
  [
    [
      "{name}! Sit, sit. Mind the bottle. I was a bard once, you know. Still am, on the good nights. Spare a coin, and I'll tell you something true.",
      "Well now, {name}. New face, old boots -- no offense. I'm Lamp. The town keeps me like the well: mostly by not thinking about it."
    ],
    [
      "Well now. {name}. You walk like {lastDeath} did, bless 'em. Same boots, almost. Spare a coin for a song?",
      "{name}. Huh. {lastDeath} sat here once. Graveyard's got 'em now. You sit better. No offense to the dead."
    ],
    [
      "{name}! Still alive! The bottle and I had a bet. I owe the bottle.",
      "Back again, {name}? Sit. The bench missed you. I missed you. One of those is true and it's the bench."
    ],
    [
      "{name}, again! At this point you're furniture with a sword. Good furniture.",
      "You know the bench, {name}. That makes you local. Condolences and congratulations."
    ],
    [
      "{name}! My favorite giver of coins and listener of verses. Sit, sit.",
      "There you are, {name}. The day improves. The bottle agrees, which is rare."
    ],
    [
      "{name}. Hmph. I remember you. The bottle remembers you too.",
      "Oh, it's you, {name}. Coin first, conversation second. New policy."
    ],
    [
      "{name}. Sit far, speak short, and keep your hands off my coppers. Both of them.",
      "Still talking to you, {name}, because the bench is public. Don't make it a habit."
    ],
    [
      "{name}. One verse, one rumor, and then you go. That's the whole of my mercy today.",
      "I haven't forgotten, {name}. Drunks remember the important things and invent the rest."
    ]
  ],
  [
    [
      "{name}. Skye. I keep the blanket by the stairs -- what comes back up, and what it costs to have it back.",
      "New face, {name}. I'm Skye. I recover what the dungeon keeps. Mind the ledger; names in it are spelled right."
    ],
    [
      "{name}. Hmm. {lastDeath} came down these stairs with a full pack. Some of it came back up. It's on the blanket, priced.",
      "Well, {name}. The ledger has a fresh page for {lastDeath}. Whatever they carried is mine to sell now -- that was always the arrangement."
    ],
    [
      "{name}. Still carrying your own gear, I see. Best outcome. The blanket missed you anyway.",
      "Back up the stairs, {name}. Alive suits you. Browse if you like; everything here has a story and a markup."
    ],
    [
      "{name}, again. At this point I could price your pack from memory. I try not to. Professional courtesy.",
      "You know the blanket, {name}. You know the prices. One day I hope to sell you nothing at all."
    ],
    [
      "{name}. My favorite kind of visitor: breathing, solvent, and not in the ledger.",
      "There you are, {name}. I kept the good corner of the blanket clear. Don't tell Rose I play favorites; she'll want a cut."
    ],
    [
      "{name}. Prices reflect recent events. Recovery is risky work; so, apparently, is trusting you.",
      "Oh, it's you, {name}. Everything costs extra now. Consider it a handling fee for history."
    ],
    [
      "{name}. Buy, or move along. My hand stays near the scimitar; yours had better stay visible.",
      "Still trading, {name}, because coin is coin. Don't mistake that for forgiveness. The ledger has a column for this."
    ],
    [
      "{name}. One wrong move and you become a recovery job. State your business.",
      "I have not forgotten, {name}. Neither has the blanket. Neither, I suspect, has the dungeon."
    ]
  ]
];
	private static readonly REACT: string[][][] = [
  [
    [
      "Fallen paladin, {name}? Erika is going to have opinions. Loud, well-armored opinions.",
      "That tarnish suits nobody, {name}. Still, coin spends the same and mercy is Erika's department."
    ],
    [
      "You are bleeding on my floorboards, {name}. Mousey first, shopping second -- dead customers have terrible credit.",
      "{hp} of {maxHp}, {name}? That is not a delve plan, that is a clearance sale on you."
    ],
    [
      "That gear, {name}. I have seen better armor on a scarecrow with ambitions.",
      "A {weapon} and hope, {name}? Hope is not on my shelves because it never sells twice."
    ],
    [
      "Now that is proper kit, {name}. Careful -- looking expensive attracts expensive problems.",
      "{weapon}, well kept. Someone taught you maintenance, or the dungeon did."
    ],
    [
      "Level {level}, {name}. Look at you, practically a local landmark with a weapon.",
      "You walk like the stairs owe you money now, {name}. Level {level} will do that."
    ],
    [
      "Fresh as paint, {name}. The dungeon loves new paint. Buy a potion before it starts peeling.",
      "Level {level} and already shopping like a survivor. Good instinct. Keep it."
    ],
    [
      "A fellow {class}, {name}? Then you know the first rule: never stand where the trap expects you.",
      "{class} hands, {class} eyes. I recognize the type, {name}. I price accordingly -- respectfully."
    ],
    [
      "{race} in {town}, {name}. We get all kinds; the dungeon sorts them rudely.",
      "Another {race} face at my counter, {name}. Half my family would approve; the other half would haggle."
    ],
    [
      "{alignment}, {name}? Keep the villainy outside. In here we only rob people with prices.",
      "That {alignment} streak shows, {name}. Fine. The shelves do not judge; they just charge."
    ]
  ],
  [
    [
      "An oathbreaker, {name}. I keep accounts, not oaths. Erika keeps both.",
      "Fallen, {name}. Your coin is still coin. Your credit, in every sense, is another matter."
    ],
    [
      "You are injured, {name}. Mousey heals; I merely note that dead account holders make no deposits.",
      "{hp} of {maxHp}. A poor balance, {name}. Correct it at the church."
    ],
    [
      "Your equipment is inadequate, {name}. Rose sells remedies for that, at her usual margin.",
      "A {weapon} and optimism. Optimism is not legal tender downstairs."
    ],
    [
      "Properly equipped, {name}. Capital, correctly allocated.",
      "{weapon}, maintained. Maintenance is a virtue I recognize."
    ],
    [
      "Level {level}, {name}. Your risk profile has improved. Marginally.",
      "Experience noted, {name}. It does not exempt you from arithmetic."
    ],
    [
      "Level {level}. Deposit what you cannot afford to lose, which at your stage is nearly everything.",
      "New, {name}. The dungeon charges tuition in full, in advance."
    ],
    [
      "A {class}, {name}. Then you understand discipline, or at least its costume.",
      "{class}. Hm. Every profession has its ledger, {name}."
    ],
    [
      "{race}, {name}. Dwarves respect exactness in all peoples. Eventually.",
      "A {race} at my counter. Coin first, ancestry second, as it should be."
    ],
    [
      "{alignment}, {name}. The vault does not care. I do, slightly, and charge accordingly.",
      "Your alignment is your affair, {name}, until it becomes my loss."
    ]
  ],
  [
    [
      "{name}. I can see the tarnish from here. An oath isn't a suggestion, and yours is broken. The room is still two gold. Mercy is part of the oath. So is honesty.",
      "A fallen paladin at my inn. {name}, I will feed you, house you, and keep your things safe. I will not pretend I don't know what you are. Neither should you."
    ],
    [
      "{name}, you're hurt. Sit down before you fall down. Mousey heals properly; I do soup and stern looks.",
      "{hp} of {maxHp}, {name}? That's not brave, that's unfinished. Church first, dungeon later."
    ],
    [
      "That gear, {name}. I've seen better armor on a training dummy, and the dummy had excuses.",
      "A {weapon} and a prayer, {name}? I respect the prayer. Buy the armor anyway."
    ],
    [
      "Now that's kit that says you plan to come back, {name}. I approve of plans.",
      "{weapon}, well kept. An oath-keeper's habits, or a survivor's. Either way, good."
    ],
    [
      "Level {level}, {name}. Look at you. The dungeon hasn't managed to keep you and it's had chances.",
      "You carry yourself differently now, {name}. Level {level} looks like responsibility."
    ],
    [
      "Fresh and level {level}, {name}. Everyone starts somewhere. Mine started with a sword too big for me.",
      "New guests get the same advice, {name}: store the good stuff, carry potions, come back."
    ],
    [
      "A fellow {class}, {name}? Then you know service isn't softness. Sit, tell me how the road treated you.",
      "{class} to {class}, {name}: the work matters even when nobody claps. Especially then."
    ],
    [
      "{race} in {town}, {name}. The inn takes all kinds; the oath insists on it.",
      "Another {race} guest, {name}. The room doesn't care. Neither do I, except to feed you."
    ],
    [
      "{alignment}, {name}. I won't pretend that doesn't matter to me. It also doesn't change the room price. Much.",
      "That {alignment} road you're on, {name} -- walk it honestly, at least. The inn will be here either way."
    ]
  ],
  [
    [
      "Fallen paladin, {name}. Erika will have opinions; I have observations. The tarnish is, magically speaking, loud.",
      "An oathbreaker with a spell list, {name}? Fascinating. Also concerning. Both can be true."
    ],
    [
      "You are wounded, {name}. Mousey heals; I merely annotate. {hp} of {maxHp} is a poor thesis.",
      "Bleeding near the scrolls, {name}. Church first. Blood is a terrible bookmark."
    ],
    [
      "Your equipment is inadequate for your ambitions, {name}. Rose sells the mundane half of survival.",
      "A {weapon} and no armor to speak of. Bold. The dungeon grades bold harshly."
    ],
    [
      "Properly equipped, {name}. Preparation is a spell anyone can learn.",
      "{weapon}, maintained. Even non-magical tools deserve respect."
    ],
    [
      "Level {level}, {name}. Your capacity for higher magic grows. So does the dungeon's interest.",
      "Experience noted. Level {level} opens doors and, occasionally, mouths in walls."
    ],
    [
      "Level {level}. Cantrips first, {name}. Ambition without foundation is just falling with style.",
      "New, {name}. Learn what your class allows before envying what it doesn't."
    ],
    [
      "A fellow {class}, {name}. Then you understand that knowledge is a discipline, not a decoration.",
      "{class}. Hm. Every tradition has its rigor, {name}, and its blind spots."
    ],
    [
      "{race}, {name}. Elves live long enough to see patterns; other peoples live fast enough to make them.",
      "A {race} student. The catalogue is impartial, {name}, even when I am not."
    ],
    [
      "{alignment}, {name}. Magic does not care. Casters should.",
      "Your alignment colors your magic, {name}, whether you annotate it or not."
    ]
  ],
  [
    [
      "Fallen paladin, {name}. Erika will say it louder, but I'll say it softer: the tarnish isn't the whole story unless you let it be.",
      "Oh, {name}. An oath broken is a wound too. I can patch the other kind; that one needs honesty."
    ],
    [
      "You're hurt, {name}. Sit down. {hp} of {maxHp} is not a number to take downstairs.",
      "Let me see that wound, {name}. Healing is a silver a hit point, and cheaper than the alternative."
    ],
    [
      "That gear is thin, {name}. Rose can help, and I'd rather she did before I have to.",
      "A {weapon} and hope, {name}. Hope is lovely. Armor is lovelier."
    ],
    [
      "Proper kit, {name}. Prevention is my favorite medicine.",
      "{weapon}, well kept. Care shows, {name}."
    ],
    [
      "Level {level}, {name}. You've survived enough to know better, which is its own kind of grace.",
      "Look at you, {name}. Level {level} and still coming back to be patched. Good."
    ],
    [
      "Level {level}, {name}. Everyone starts fragile. The trick is staying kind about it.",
      "New, {name}. Carry potions, mind the stairs, and come back. That's the whole sermon."
    ],
    [
      "A fellow {class}, {name}. Then you know healing is work, not magic tricks. Well -- also magic tricks.",
      "{class} hands, {name}. Gentle ones, I hope. The dungeon tests that."
    ],
    [
      "{race} in {town}, {name}. The church takes all kinds; the graveyard too, sadly.",
      "Another {race} face, {name}. Sit. The kettle doesn't care about ancestry."
    ],
    [
      "{alignment}, {name}. I'll heal you either way. I'd rather heal you toward something better.",
      "That {alignment} road, {name} -- mind where it leads. The door here stays open."
    ]
  ],
  [
    [
      "Fallen paladin, {name}? Erika's going to have a sermon with your name in it. Sit anyway. Outcasts know benches.",
      "Tarnished oath, {name}. I know tarnish. Mine's mostly bottle-shaped."
    ],
    [
      "You're bleeding, {name}. Mousey patches for silver. Cheaper than dying. I should know, I owe her for both.",
      "{hp} of {maxHp}, {name}? That's not a delve, that's a verse ending early. Church. Go."
    ],
    [
      "That gear, {name}. I've seen better armor on the alley cat, and the cat has claws.",
      "A {weapon} and hope. Hope's a fine song and a poor shield."
    ],
    [
      "Now that's kit, {name}. You look like a ballad that might survive the third verse.",
      "{weapon}, well kept. Someone's planning to come back."
    ],
    [
      "Level {level}, {name}! Look at you, practically a chorus now.",
      "You walk like the stairs owe you money, {name}. They owe me too. Join the queue."
    ],
    [
      "Level {level} and fresh, {name}. The dungeon loves new verses. Carry a potion.",
      "New face, new song, {name}. Try to make it a long one."
    ],
    [
      "A fellow {class}, {name}? Then you know the road eats the proud first.",
      "{class} hands, {name}. I recognize the type. I was the type, once, with better shoes."
    ],
    [
      "{race} in {town}, {name}. The bench takes all kinds. So does the graveyard, mind.",
      "Another {race} face, {name}. Sit. The bottle doesn't judge ancestry."
    ],
    [
      "{alignment}, {name}? Keep the villainy off my bench. In {town} we only rob people with prices and verses.",
      "That {alignment} streak, {name}. Fine. Sit anyway. Songs are for everyone."
    ]
  ],
  [
    [
      "Fallen paladin, {name}? Erika will have words. I just have prices. The ledger doesn't judge; it records.",
      "Tarnished oath, {name}. I've recovered holier gear than yours. Sit anyway."
    ],
    [
      "You're bleeding, {name}. Mousey patches for silver. Cheaper than becoming stock.",
      "{hp} of {maxHp}, {name}? That's not a delve, that's a pending entry. Church. Go."
    ],
    [
      "That gear, {name}. I've sold better off the blanket. No offense intended; some taken anyway.",
      "A {weapon} and hope. Hope doesn't resell, {name}. Armor does."
    ],
    [
      "Now that's kit, {name}. Well kept. Someone plans to come back up.",
      "{weapon}, maintained. I approve. My whole business is other people's neglect."
    ],
    [
      "Level {level}, {name}. The stairs respect you a little now. So do I.",
      "You walk like the dungeon owes you money, {name}. It owes everyone. I collect."
    ],
    [
      "Level {level} and fresh, {name}. Carry a potion. I sell exactly one, and I'd rather you bought it than became it.",
      "New face, new page, {name}. Make it a long one."
    ],
    [
      "A fellow {class}, {name}? Then you know the entrance is where the careful ones pause.",
      "{class} hands, {name}. I recognize the type. I am the type, with a blanket."
    ],
    [
      "{race} in {town}, {name}. The blanket takes all kinds. So does the ledger, mind.",
      "Another {race} face, {name}. Half my recoveries had your ears. The other half, your luck."
    ],
    [
      "{alignment}, {name}? Keep the villainy off my blanket. In {town} we rob people with prices, openly.",
      "That {alignment} streak, {name}. Fine. Buy something. The ledger is neutral even when I'm not."
    ]
  ]
];
	private static readonly TOPIC: string[][][] = [
  [
    [
      "I came to {town} with a pack, a shortsword, and a talent for leaving rooms before questions ripened. The shop was supposed to be temporary. Then people kept needing things, and I kept being the one who had them.",
      "Merchant, rogue, occasional fence in my misspent youth -- retired, {name}, before you ask. Now I sell honest goods at honest markups to dishonest odds.",
      "Half-elf, half patience, entirely done with adventuring. I did my delving. The shelves are my dungeon now, and the traps are mostly arithmetic.",
      "Temporary became twenty years, {name}. That is how towns get you: one useful day at a time.",
      "I keep the only shop for miles because nobody else wanted the risk. Finite stock, finite patience, infinite memory.",
      "Ask anyone: Rose knows what everything costs. Fewer ask why. The why is that I have buried customers who guessed.",
      "I like {town}. It is small enough to know and stubborn enough to stay. Do not quote me; I have a reputation for mystery to maintain."
    ],
    [
      "Stock is finite, {name}. One longsword in the world, far as my shelves know, and when it is gone it is gone unless someone sells me another. I buy at half value, opinion permitting, and sell at list.",
      "Buy what you need before you need it. Potions, blades, armor -- quantities on the shelf are real, and dead heroes do not restock me.",
      "Kill bosses and better shipments arrive: small potions and a longsword after the first, studded leather after the second, iron and a Longsword+1 after the third. That is the deal.",
      "Exact coins, exact change, {name}. If my till cannot make change, Elior can break your coins first.",
      "Sell me your spare gear and it goes back on the shelf for the next poor soul. Waste not, {name}.",
      "Opinion moves my prices, {name}. Fond customers pay less; thieves pay tuition."
    ],
    [
      "Lamp was singing to the well again. The well, to its credit, did not sing back.",
      "Erika dusts that inn room like the guest is coming back. Sometimes one does, wearing a new name. She never says a word. I respect that.",
      "Elior counts the vault nightly. I count stock. Mousey counts bandages. Ali counts scrolls. {town} runs on counting and pretending not to worry.",
      "The market stalls stay shuttered and still people browse them. Hope is a local industry, {name}.",
      "Someone left flowers at the graveyard again. Someone always does. That is the whole town in one sentence.",
      "The alley cat has adopted the crates and half the town feeds it. It has better security than my shop and worse manners."
    ],
    [
      "Search the dead ends, {name}. Best loot hides where the path gives up.",
      "The boss keeps the good stuff on its person and the way out behind its corpse. Kill it, take it, leave rich -- or do not leave at all.",
      "Wounded folk down there remember help, and remember robbery louder. Choose which memory you are buying.",
      "Potions are cheaper than funerals, {name}. Carry more than your pride says you need.",
      "Cracked walls and chests: look before you touch, and touch like it bites, because sometimes it does.",
      "If a room feels like a gift, check the ceiling, the floor, and your exit. Dungeons give with one hand."
    ]
  ],
  [
    [
      "I am a dwarf, a fighter by training, and a banker by preference. The mace is not decoration; neither is the ledger. Both settle disputes.",
      "I came to {town} because it needed someone who counts correctly under pressure. It still does. I remain.",
      "My clan kept accounts in stone. I keep them in ink. Progress, of a sort.",
      "Fifty years of other people's money teaches a person one lesson: everyone believes they are the exception. No one is.",
      "I do not round because rounding is where trust goes to die, {name}. Small thefts, politely dressed.",
      "The vault could buy this town twice, Lamp says. Lamp exaggerates. Once, comfortably.",
      "I like exact things in an inexact world. Coin, weight, a door that locks. {town} provides all three, mostly."
    ],
    [
      "Conversion needs no account: convert all, convert 1 pp to ep, break 1 gp into sp. Exact swaps against my reserve. I do not round.",
      "Access is five gold per character, like Erika's room. The balance itself survives death and keeps earning interest; each new face pays to draw on it.",
      "Stored coin earns interest, {name}: two percent each time a floor below is cleared, exact coins, capped per clear. Delve, and the ledger provides.",
      "Deposit what you cannot afford to lose, {name}. The dungeon is a poor bank. It charges everything, eventually.",
      "Electrum is the honest coin: half a gold, five silver. No one can pretend not to know what it is worth.",
      "Fifty coins to the pound. A thousand copper is twenty pounds of regret. Convert before you delve.",
      "Fees follow opinion, {name}. Conversion is free unless you have made an enemy of the bank, in which case it is not."
    ],
    [
      "Rose counts stock, Erika counts guests, Mousey counts bandages, Ali counts scrolls. I count coin. {town} is a well-kept set of books with roofs.",
      "Lamp sings to the well. The well has not filed a complaint. I respect its restraint.",
      "The notice board accumulates bounties, lost cats, and memorials. A complete town record, if one reads it correctly.",
      "Market stalls shuttered, graveyard tended, inn warm. The town persists by small, repeated acts of maintenance.",
      "Someone leaves flowers on new stones. I do not know who. I have not investigated. Some accounts are not mine.",
      "The alley cat receives regular donations of food. Unrecorded. I disapprove on principle and approve in fact."
    ],
    [
      "The boss is the exit fee, {name}. Everything before it is negotiation.",
      "Dead ends conceal loot because the impatient walk past them. Patience is a form of capital.",
      "Search thoroughly, carry potions, and do not confuse a chest with a gift. Mimics exist. So do traps.",
      "Wounded strangers down there repay help and remember harm. Both are investments; choose the yield you want.",
      "Leave only through a dead boss. The stairs, I am told, have opinions about cowards.",
      "Coins weigh fifty to the pound. Loot you cannot carry home is a story, not an asset."
    ]
  ],
  [
    [
      "Paladin first, innkeeper second -- the oath just happens to cover keeping guests' belongings safe. And guests. Mostly.",
      "I delved, once. I came back with a sword, a symbol, and a decision: somebody should keep the door open for the ones still down there.",
      "I remember every guest, {name}. Every single one. It's a gift. It's a curse. It's mostly a gift.",
      "The inn is my post now. Hearth, room, storage chest, and a longsword by the door. It isn't retirement; it's a different kind of watch.",
      "Yes, the holy symbol is real. No, I don't do blessings on demand. Soup, however, is frequently available.",
      "People think an oath makes you rigid. Mine mostly makes me stay. Staying is harder than charging, some days.",
      "I like {town} because it keeps trying. Shuttered stalls, fresh flowers, Lamp singing. Trying counts, {name}."
    ],
    [
      "Room upstairs: two gold per character, for that character's lifetime. Store what you can't carry; stored things persist even if you don't.",
      "Rest here restores spell slots, Lay on Hands, features, and mana -- not HP. HP is Mousey, potions, or your own magic. I keep the rules honest.",
      "If you die down there, {name}, I'll keep your things safe and your name in the book. That's the deal. That's always been the deal.",
      "Rose's stock is finite, Elior's vault is forever, and my room is two gold a lifetime. Yours, specifically. Each of you pays.",
      "Store the good stuff before you delve. The next guest can inherit what's left. Happens more than you'd think.",
      "Rent follows opinion, {name}. Kindness is cheaper than trouble, in every currency."
    ],
    [
      "Rose pretends not to play favorites and keeps the good shelf dusted for regulars. I pretend not to notice. We're both terrible liars.",
      "Elior counts the vault nightly and worries in exact figures. Mousey waters herbs like patients. Ali lectures scrolls. Lamp sings to the well. {town}, {name}.",
      "Someone leaves flowers at the graveyard for every new stone. I won't say who. Some kindnesses keep their privacy.",
      "The alley cat has three names and four feeders. It runs this town more honestly than most councils.",
      "Lawrence and Holo come every couple of days, and Rose and Ben complain every single time. Hope has habits.",
      "Mousey sets bandages in a neat row, hopeful and realistic. I set out cups the same way."
    ],
    [
      "Search dead ends, {name}. The path giving up doesn't mean the loot did.",
      "The boss is the way out. Prepare for it like it's the whole point, because the stairs think it is.",
      "Heal the wounded down there if you can. Mercy travels, {name}; so does its opposite.",
      "Potions. Always potions. Pride is not a healing item.",
      "Chests and cracked walls: look first, touch second, regret never if you can help it.",
      "Come back and tell me. That's the whole strategy, {name}: come back."
    ]
  ],
  [
    [
      "Elf, wizard, spell merchant. I sell finite scrolls at exact prices and give opinions about handwriting for free.",
      "I studied longer than most towns exist, {name}. {town} is a brief, interesting paragraph. I find I like it.",
      "Knowledge should be earned, but it may also be purchased, provided the purchaser can actually use it. Hence my questions.",
      "I came because the dungeon below is an archive that bites. Someone should catalogue what comes out of it, and sell countermeasures.",
      "My quarterstaff is for walking and emphasis. My spellbook is the actual weapon, and it is not for sale.",
      "Elves are patient, {name}. I am patient with everything except sloppy thinking.",
      "I like {town} because it is small enough to observe completely. A controlled experiment with a graveyard."
    ],
    [
      "Finite scrolls, {name}: cantrips five gold, first level ten, second twenty-five, third fifty, opinion-adjusted. Learning is permanent and decrements stock.",
      "I refuse spells not on your class list or above your slot level. No consumable scroll-casting; learning only. Standards, {name}.",
      "Better shipments arrive at boss thresholds: second-level magic after the first boss, fireball and lightning after the second. Earn the catalogue.",
      "Exact coins and exact change from my till, {name}. Elior breaks coins if your purse is a geology exhibit.",
      "A spell you cannot cast yet is a debt, not an asset. Buy for the caster you are.",
      "Opinion moves prices. Knowledge remembers, as I believe I mentioned."
    ],
    [
      "Rose counts stock, Elior counts coin, Erika counts guests, Mousey counts bandages. I count scrolls. {town} is an abacus with weather.",
      "Lamp sings to the well in a meter that should not work and does. I have stopped trying to notate it.",
      "The graveyard flowers appear without a donor on record. A kind mystery. I leave it unsolved on purpose.",
      "The alley cat has acquired three names and a territory. Taxonomy is humbling.",
      "Market stalls shuttered, inn warm, church tended. Small systems, maintained daily. That is civilization, {name}.",
      "Erika dusts a room for guests who may never return. Sentiment, or faith. The distinction is academic."
    ],
    [
      "Dead ends conceal loot because delvers mistake a full stop for an ending. Search them.",
      "The boss guards the exit and the best loot. Prepare spells for a single, decisive problem.",
      "Wounded strangers repay help and remember harm. Social magic, {name}, and it always lands.",
      "Potions are stored healing with no slot cost. Carry them. Even wizards. Especially wizards.",
      "Chests bite, walls crack, rooms lie. Examine before you interact; the dungeon respects the order of operations.",
      "Light is a cantrip and a confession: corners tell the truth when illuminated."
    ]
  ],
  [
    [
      "Halfling, cleric, keeper of this church and its donation box. I patch adventurers and water herbs like both might recover.",
      "I came to {town} because it needed someone gentle who could also hold a mace. It still does. I stay.",
      "My holy symbol is real, my price list is gentle, and my forgiveness is genuine. The price list forgives a little less.",
      "Healing is work: bandages in a neat row, hopeful and realistic in equal measure. I learned both halves the hard way.",
      "I keep the graveyard tended. Names matter, {name}. Stones are just how we hold them.",
      "Small people notice small hurts before they become big ones. That's most of my theology.",
      "I like {town} because it keeps trying, even with a dungeon under it. Trying is a kind of prayer."
    ],
    [
      "Church healing is one silver per hit point, opinion-adjusted, paid in exact coins into the donation box. Heal, or heal a number.",
      "Leaving the dungeon doesn't heal you anymore, {name}. I do, potions do, your own magic does. The inn rest restores resources, not wounds.",
      "The graveyard is through the side gate. Read the stones sometime; learn the local history before adding to it.",
      "Exact coins, please. Elior breaks them if your purse is all copper and optimism.",
      "I heal enemies and friends at the same base price. Opinion adjusts it; mercy doesn't cancel it.",
      "Come before you descend, not after you collapse. Prevention, {name}."
    ],
    [
      "Rose keeps the good shelf dusted for regulars and pretends she doesn't. Erika dusts a room for guests who may not return. {town} loves in maintenance.",
      "Elior counts the vault, Ali counts scrolls, Lamp sings to the well. I count bandages. We all keep the town by counting something.",
      "Someone leaves flowers on every new stone. I won't say who. Some kindnesses are private.",
      "The alley cat gets fed by half the town and thanks none of us. A perfect parishioner.",
      "Market stalls shuttered, inn warm, church open. Small systems, tended daily.",
      "Erika's soup could raise the dead, almost. I handle the almost part."
    ],
    [
      "Search dead ends, {name}. Loot hides where the path gives up, and so do some of the wounded.",
      "The boss is the way out. Go prepared, or don't go yet. There's no shame in yet.",
      "Heal the wounded down there if you can. They remember. So does everyone, eventually.",
      "Potions, {name}. Always potions. Pride doesn't restore hit points.",
      "Chests bite and walls crack. Look first, touch gently, live longer.",
      "Come back to me in one piece. That's the whole plan, {name}."
    ]
  ],
  [
    [
      "I was a bard once, {name}. Still am, on the good nights. The cracked lute remembers more songs than I do, and it's kinder about it.",
      "Lamp's the name because I used to light rooms. Now I mostly dim them, but the rumors stay bright and true.",
      "I wander {town} -- inn door, square bench, alley crates, well. The shop and bank shoo me out. Even I respect the graveyard.",
      "I owe everyone money and everyone forgives me. That's either charm or a town-wide accounting error, and Elior has opinions.",
      "Coins given to me come back as true rumors, sometimes a potion I was saving. Fair trade, drunk's honor.",
      "I sing to the well. The well hasn't complained. Best audience in {town}.",
      "I like {town} because it keeps me. Not everyone would. I try to repay in truth, since coin's in short supply."
    ],
    [
      "No shop, no bank, no room, {name}. Just a bench, a bottle, and true rumors. Give a coin and I'll tell you something true.",
      "Give coin, get a rumor, sometimes a potion I was saving. That's the whole business model. Elior calls it an economy. He hates that it works.",
      "My hints are true, {name}. Timing's a crime, meter's impossible, but the facts hold. Ask anyone. Ask Ali; she verified and resented it.",
      "I don't sell, I don't store, I don't heal. Rose, Elior, Erika, Ali, Mousey -- that's the town. I'm the commentary.",
      "A coin buys a verse or a warning. Both are worth more downstairs than up here.",
      "Opinion matters even with me, {name}. Kind givers get better rumors."
    ],
    [
      "Rose keeps the good shelf dusted for regulars. Erika dusts a room for the maybe-returning. Mousey dusts bandages into a row. {town} loves by dusting.",
      "Elior counts the vault nightly. Ali counts scrolls. I count coppers. Both of them. We're all accountants here.",
      "Someone leaves flowers on every new graveyard stone. I won't say who. Some verses keep their singer private.",
      "The alley cat has three names and four feeders. It runs {town} and I am its court bard.",
      "Market stalls shuttered and people browse anyway. Hope has habits, {name}. So do I. Mine's a bottle.",
      "Erika's soup could raise the dead, almost. Mousey handles the almost."
    ],
    [
      "Search the dead ends, {name}. Best loot hides where the path gives up. Drunk's honor.",
      "Boss keeps the good stuff on its person and the way out behind its corpse. Kill it, take it, leave rich.",
      "The wounded ones down there -- heal 'em and they remember. Rob 'em and they remember louder.",
      "Potions, {name}. Always potions. Pride's a poor healer and worse company.",
      "Chests bite, walls crack, rooms lie. Look first, touch second, sing later.",
      "Leave only through a dead boss. The stairs have opinions about cowards. So do I, and I'm one."
    ]
  ],
  [
    [
      "I go down after the fighting stops, {name}, and bring back what the dead were carrying. Then I sell it to whoever comes next. It's not grave robbing. The graves are Mousey's department; I just handle the luggage.",
      "Half-elf, ranger, recovery broker. I tracked game once. Now I track packs, weapons, and the exact spot where somebody's luck ran out.",
      "They/them, since you'll hear it around town. Skye, since you'll need a name for the ledger. Now -- buying, or just browsing the recently deceased?"
    ,
      "I was a ranger before I was a broker, {name}. Tracking is tracking: game, people, packs. The dungeon just makes the trails end sadder.",
      "People ask if I rob graves. Graves are in the churchyard, with stones and flowers. I work the stairs, where the luggage is.",
      "The ledger is the job, honestly. Anyone can carry a sword up. Spelling the name right is the part that stays done."
    ],
    [
      "The blanket holds whatever the last death left behind -- pack, weapon, armor, all of it -- at half again its value, opinion permitting. Before anyone dies, it's one lesser potion. One. I am not Rose.",
      "Coins the dead carried are my finder's fee. Bank money and inn storage aren't mine to touch; Elior and Erika keep those. What you carry down is what I can bring back up.",
      "New stock replaces old stock when somebody dies. Unsold pieces go... elsewhere. Don't ask. Buy it while the story's fresh, {name}."
    ,
      "Buyback is half again value, {name}. Rose sells new at list; I sell recovered at markup because recovery is the expensive part.",
      "One potion on the blanket before anybody dies, and it restocks when somebody delves again. After a death, the blanket is the dead person's pack, priced.",
      "Turn in my board work here or at the gate, {name}. The entrance room counts. It always counted; now it's official."
    ],
    [
      "Rose thinks I undercut her. I don't; I charge more. She just hates that my stock has better stories.",
      "Lamp owes me three verses and a bottle. He pays in songs about people in my ledger. Some of them are even accurate.",
      "Erika leaves flowers at the graveyard and pretends not to check my blanket for familiar gear. She always checks."
    ,
      "Elior counts coins nightly. I count packs. Between us the town's arithmetic is covered and slightly morbid.",
      "Ali leaves sealed things sealed. I respect that more than most virtues. Curiosity is how names get into ledgers.",
      "The alley cat watches me work. Professional respect. It has seen characters come and go too."
    ],
    [
      "The entrance room is mine as much as the gate is, {name}. Come back up to it mid-run -- talk, buy a potion, catch your breath. It doesn't end the run. The boss still waits.",
      "Bosses keep the good loot on their persons and the bad decisions in their chambers. Dead ends hide the rest. I know; I inventory both.",
      "Wounded adventurers down there are worth healing, {name}. Cheaper than my markup, and they remember faces."
    ,
      "Dead ends hide the good recoveries, {name}. Boss rooms hide the loud ones. Entrance rooms hide me, selling potions.",
      "Kobolds nest near the entrance and pick at my stock. That's board work, if you're looking. Discourage them.",
      "If you die down there, {name}, I will bring your things up and spell your name right. That's not a threat. It's the service."
    ]
  ]
];
	private static readonly DEEPER: string[][][] = [
  [
    [
      "I left the road because I got tired of being the story other people told in taverns. Here, I am the woman who sells the sword. It is quieter. Mostly.",
      "The shortsword+1? Earned, {name}, not bought. That is all the biography you get before lunch."
    ],
    [
      "Finite stock is honesty, {name}. I will not pretend a warehouse exists behind a curtain. What you see is what the world has left here.",
      "Sell-backs matter. Your spare dagger might be the next beginner's whole plan."
    ],
    [
      "Gossip is just inventory for people, {name}. I keep track because trouble announces itself in small talk first.",
      "The cat's name is none of your business. It has three, depending on who is feeding it."
    ],
    [
      "Dead ends hide loot because delvers hurry past disappointment. Slow down where the path stops.",
      "A boss room is a locked door with teeth. Prepare like the teeth are the point, because they are."
    ],
    [
      "Opinions are prices with feelings attached, {name}. I keep both current.",
      "I judge people by what they do when nobody is buying. That is most of my ledger."
    ],
    [
      "Recent events are just history that has not cooled yet, {name}. Mind you do not become one.",
      "I write it all down. Memory is stock too, and mine does not spoil."
    ]
  ],
  [
    [
      "I fought, once, in places where counting came after. Banking is fighting with better lighting and fewer funerals.",
      "The mace+1 is a reminder that a vault is only as honest as its keeper's ability to defend it."
    ],
    [
      "An account outliving its holder is not morbid, {name}. It is the point. What you store here survives what you carry there.",
      "Conversion is a public service. Storage is the paid one. The distinction is principled."
    ],
    [
      "Gossip, properly filtered, is early warning. I filter it through three questions: who, what, and what does it cost.",
      "The cat is not in my books. The cat, I suspect, prefers it that way."
    ],
    [
      "A dead end is unexamined inventory. Examine it.",
      "Boss loot is concentrated value. Concentrated value attracts concentrated risk. Plan accordingly."
    ],
    [
      "I judge the others by their books and their behavior when the books are closed.",
      "Opinions in {town} are earned slowly and spent quickly. Like coin."
    ],
    [
      "Recent events alter risk, {name}. I update my figures. You should update your plans.",
      "History is a ledger nobody audits until it is too late. I audit mine."
    ]
  ],
  [
    [
      "I stopped delving when I realized the ones who came back needed somewhere to land. And the ones who didn't needed someone to remember accurately.",
      "The longsword+1 stays by the door. An oath with a handle, {name}."
    ],
    [
      "Storage persisting across guests isn't morbid; it's mercy with a chest. What you leave might save the next name in the book.",
      "Rest restores resources, not wounds. Honest rules keep guests alive longer than kind lies."
    ],
    [
      "Gossip at an inn is just care with its boots off, {name}. I listen because people tell the hearth what they won't tell a ledger.",
      "The flowers at the graveyard: ask me no names. Ask me if it matters. It does."
    ],
    [
      "Dead ends: I found my best loot and my worst scare in one. Both lessons stuck.",
      "A boss room is a door that fights back. Bring potions, bring patience, bring an exit plan that isn't hope."
    ],
    [
      "I judge people by how they treat the ones who can't pay them back. Lamp, Mousey, the cat. It sorts quickly.",
      "Opinions here are earned at the hearth, not the counter."
    ],
    [
      "Recent events sit heavy some nights, {name}. The book helps. Writing it down is a kind of carrying.",
      "History in {town} is names, not dates. I keep the names."
    ]
  ],
  [
    [
      "I left the academy because theory without a biting archive grows smug. {town} keeps my scholarship honest.",
      "The spellbook is not for sale because some knowledge is a life, not a product. Even I have a line."
    ],
    [
      "Finite scrolls are honesty, {name}. I will not pretend an infinite library stands behind a curtain.",
      "Class lists exist because magic has shapes. Forcing the wrong shape breaks the caster, not the spell."
    ],
    [
      "Gossip, filtered, is field data. I filter rigorously and still learn things.",
      "The cat's taxonomy remains unresolved. I have made peace with it. Mostly."
    ],
    [
      "Dead ends are punctuation, {name}. Read to the end of the sentence.",
      "A boss is a single problem with hit points. Prepare single-problem answers."
    ],
    [
      "I judge people by their questions. The others ask good ones, in their dialects.",
      "Opinions here are peer review with feelings. I participate despite myself."
    ],
    [
      "Recent events alter the catalogue, {name}. I update my notes. You should update your preparations.",
      "History is a text the town keeps revising. I keep the errata."
    ]
  ],
  [
    [
      "I learned healing in a place with more wounded than bandages. {town} is quieter. I keep the row neat anyway, just in case.",
      "The mace+1 is for when gentleness needs a guard. It happens less than you'd think, and more than I'd like."
    ],
    [
      "A silver a hit point keeps the church open and the healing honest. Free would close us; dearer would shame us.",
      "The donation box isn't a till, exactly. It's how the town pays for mercy in advance."
    ],
    [
      "Gossip at a church is just care with its boots off, {name}. I listen because people tell the quiet things here.",
      "The flowers: ask me no names. Ask me if it matters. It does."
    ],
    [
      "Dead ends hide loot and sometimes people. Search like both matter.",
      "A boss room is a door that fights back. Bring potions, bring patience, bring a way home."
    ],
    [
      "I judge people by how they treat the ones who can't pay them back. Lamp, the cat, the wounded. It sorts quickly.",
      "Opinions here are earned gently and lost loudly. I try to reverse that."
    ],
    [
      "Recent events sit heavy some nights, {name}. Tending stones helps. So does tea.",
      "History in {town} is names. I keep them spoken."
    ]
  ],
  [
    [
      "I left the road when the songs started costing more than they paid. {town} let me stay. That's the whole ballad; the rest is verses.",
      "The cracked lute? Earned, lost, found, cracked. Like its owner, it still plays true."
    ],
    [
      "A coin for a true rumor is the fairest trade in {town}, {name}. Elior audited it and hated the result.",
      "Sometimes I give back a potion I was saving. You need it more. That's not business; that's bench law."
    ],
    [
      "Gossip's just inventory for people, {name}. I keep track because trouble announces itself in small talk.",
      "The cat's names are none of your business. It has three, depending on who's feeding it."
    ],
    [
      "Dead ends hide loot because delvers hurry past disappointment. Slow down where the path stops.",
      "A boss room is a locked door with teeth. Prepare like the teeth are the point."
    ],
    [
      "I judge people by what they do for the ones who can't pay back. It sorts the town quickly.",
      "Opinions here are earned on benches and at hearths, {name}."
    ],
    [
      "Recent events are history that hasn't cooled, {name}. Mind you don't become a verse.",
      "I remember it all, mostly. The bottle edits, but the facts hold."
    ]
  ],
  [
    [
      "The ledger started as names. Then names needed prices, and prices needed columns. Now it's a book. I keep it spelled right. That's the whole religion.",
      "I used to delve. Then I carried a friend's pack up the stairs and understood the job nobody was doing."
    ],
    [
      "Markup is half again the value, {name}, because going down after a corpse is not a stroll. Opinion moves it, same as everywhere in {town}. Fond customers pay less. Thieves pay tuition.",
      "If I die, the blanket's stock lies at the gate for whoever takes it, and nobody recovers the next fool. Think about that before drawing on me."
    ],
    [
      "The town keeps its dead in the graveyard and its secrets in my ledger. Ask Mousey about flowers. Ask me about what people carried.",
      "Gossip is just inventory with the prices filed off, {name}. I deal in the unfiled kind."
    ],
    [
      "Stairs, entrance room, then dark. I work the first two. Everything past that is your risk and, eventually, possibly my stock.",
      "If you find a torn ledger page down there, that's board work -- my posting. Names matter, {name}. Bring it back."
    ],
    [
      "They each think they're the town's memory. Rose has shelves, Elior has accounts, Erika has the guest book, Mousey has stones. I have the blanket. We are all correct, which is the problem.",
      "Ask them about me sometime. They'll use the right pronouns and the wrong prices."
    ],
    [
      "Recent events are my whole trade, {name}. A death is a restock. A boss is a shipment for Rose and a rumor for everyone. A quiet week is a holiday I don't trust.",
      "The board by the gate posts work from all of us. Mine's honest: recover, discourage kobolds, get paid."
    ]
  ]
];
	private static readonly TONE: string[][][] = [
  [
    [
      "Careful, {name}, kindness at my counter usually means a discount request is coming. ...Thank you. It lands.",
      "Well. That was decent of you, {name}. I will pretend not to be pleased and fail a little.",
      "You say that like you mean it. Fine. Warmth noted, ledger updated."
    ],
    [
      "Charming, {name}. Prices just learned a new word: yours.",
      "Say that again slower, {name}. I want to enjoy deciding what it costs you.",
      "Insults are free here. Everything else just got more expensive."
    ],
    [
      "Mm. Fair enough, {name}. Neutral is a currency I accept.",
      "Noted, {name}. No charge for honesty.",
      "That is the most sensible thing said in this shop today. Low bar, but still."
    ]
  ],
  [
    [
      "...Thank you, {name}. Kindness, correctly denominated, is noted.",
      "That was decently said. I shall not round it down.",
      "Hm. You may sit a moment longer, {name}. That is not nothing."
    ],
    [
      "Noted, {name}. Fees will reflect the conversation.",
      "Insult is a withdrawal of goodwill. Your balance was not large.",
      "Continue and I shall close this interview, {name}."
    ],
    [
      "Acceptable, {name}. Neutrality, honestly stated, has value.",
      "Mm. Precisely put. Continue.",
      "No objection. That is high praise, in this room."
    ]
  ],
  [
    [
      "Oh, {name}. Thank you. Innkeepers hear complaints professionally; kindness still surprises.",
      "That's kindly said, {name}. Sit nearer the hearth. You've earned the warm seat.",
      "You mean that, don't you? Then it counts double here."
    ],
    [
      "{name}. The oath prefers mercy, but my patience has a price list too.",
      "Say that at my hearth again and you'll say the next thing outside.",
      "Rudeness noted, {name}. Rent heard it too."
    ],
    [
      "Fair enough, {name}. Honest and plain. I can work with that.",
      "Mm. No embroidery. The oath approves.",
      "Noted, {name}. Soup's still soup either way."
    ]
  ],
  [
    [
      "...Thank you, {name}. Kindness, precisely expressed, is noted in the margin.",
      "That was well said. I shall pretend it was merely accurate.",
      "Hm. You may browse a moment longer, {name}."
    ],
    [
      "Noted, {name}. Prices will reflect the seminar.",
      "Insult is poor scholarship and worse strategy.",
      "Continue, {name}, and this interview concludes."
    ],
    [
      "Acceptable, {name}. Plain statement, no ornament. Continue.",
      "Mm. Precisely put. A rare pleasure.",
      "No objection. That is high praise in this shop."
    ]
  ],
  [
    [
      "Oh, {name}. Thank you. Kindness in a church is never wasted.",
      "That's kindly said, {name}. Sit nearer the warm side.",
      "You mean that, don't you? Then it counts."
    ],
    [
      "{name}. I'll heal you anyway. The price list heard that, though.",
      "Say that again and you'll say the next thing outside, {name}. Gently.",
      "Rudeness noted. Mercy remains; warmth adjusts."
    ],
    [
      "Fair enough, {name}. Plain and honest. I can work with that.",
      "Mm. No embroidery. Good.",
      "Noted, {name}. Tea's still tea."
    ]
  ],
  [
    [
      "Careful, {name}, kindness on my bench usually means a coin's coming. ...Thank you. It lands.",
      "Well. That was decent. I'll pretend not to be pleased and fail a little.",
      "You say that like you mean it. Warmth noted, verse pending."
    ],
    [
      "Charming, {name}. Rumors just learned a new word: yours.",
      "Say that again slower. I want to enjoy deciding what it costs you.",
      "Insults are free here. Everything else just got dearer."
    ],
    [
      "Mm. Fair enough, {name}. Neutral's a currency I accept.",
      "Noted. No charge for honesty.",
      "Sensible. Low bar on this bench, but still."
    ]
  ],
  [
    [
      "Kind of you, {name}. The ledger has a column for that too. It's a short column; you're in it now.",
      "Well. Thank you. People usually save the warmth for after they've haggled."
    ],
    [
      "Careful, {name}. I price things for a living, including attitudes. Yours just went up.",
      "Rude. Noted, spelled right, and remembered at markup time."
    ],
    [
      "Neutral. Fine. The blanket respects neutral; most of its stock was.",
      "Mm. Business it is, then, {name}."
    ]
  ]
];
	private static readonly GOODBYE: string[][][] = [
  [
    [
      "Go on, {name}. Spend it well, die somewhere recoverable.",
      "Off with you. Bring back loot, not excuses.",
      "Mind the stairs, {name}. Both sets."
    ],
    [
      "Come back breathing, {name}. I will keep a shelf warm.",
      "You are good company for a customer, {name}. Do not spread that around."
    ],
    [
      "We are done, {name}. The door works both ways; use the outward one.",
      "Goodbye, {name}. Try not to make the prices worse."
    ]
  ],
  [
    [
      "Recorded, {name}. Every coin accounted for.",
      "Good day, {name}. Deposit before you delve.",
      "Exact change, exact record. As it should be."
    ],
    [
      "Return safely, {name}. Your account will be here. So will I.",
      "A pleasure, {name}, in the restrained sense. Again."
    ],
    [
      "We are concluded, {name}.",
      "Goodbye. Fees remain as stated."
    ]
  ],
  [
    [
      "Sleep well, delve well, come back well. In that order, {name}.",
      "Off you go. Your things are safe with me. Safer than you are, probably.",
      "Mind the stairs, {name}, and come back up them."
    ],
    [
      "Come back breathing, {name}. I'll keep the light on.",
      "You're good company, {name}. The inn's warmer for it."
    ],
    [
      "Goodbye, {name}. The room's yours; the welcome is thinner than it was.",
      "Go on, then. Try to earn a better welcome next time."
    ]
  ],
  [
    [
      "Study well, {name}. Die somewhere recoverable, if you must.",
      "Good day. Mind your slots and your handwriting.",
      "Off you go. Knowledge is heavy; carry it carefully."
    ],
    [
      "Return with questions, {name}. Good ones, preferably.",
      "A pleasure, {name}. Your curiosity is improving."
    ],
    [
      "We are concluded, {name}.",
      "Goodbye. Prices remain as stated."
    ]
  ],
  [
    [
      "Go carefully, {name}. Come back in one piece.",
      "Off you go. Mind the stairs, both sets.",
      "Be well, {name}. The door's open when you return."
    ],
    [
      "Come back breathing, {name}. I'll keep the bandages neat.",
      "You're good company, {name}. The church is warmer for it."
    ],
    [
      "Goodbye, {name}. Try to earn a warmer welcome.",
      "Go on, then. Mercy travels with you anyway."
    ]
  ],
  [
    [
      "Go on, {name}. Spend it well, die somewhere recoverable.",
      "Off with you. Bring back loot, not excuses.",
      "Mind the stairs, {name}. Both sets."
    ],
    [
      "Come back breathing, {name}. I'll keep a verse warm.",
      "You're good company for a delver, {name}. Don't spread that around."
    ],
    [
      "We are done, {name}. The bench works both ways; use the outward side.",
      "Goodbye, {name}. Try not to make the rumors worse."
    ]
  ],
  [
    [
      "Mind the stairs, {name}. Come back up carrying your own things.",
      "Go well, {name}. I'd rather sell you a potion than your own sword."
    ],
    [
      "Stay breathing, {name}. My favorite customers never become stock.",
      "Until next time, {name}. The blanket will keep. You do the same."
    ],
    [
      "Go on, then, {name}. Prices remember, even when I wave.",
      "Mind yourself, {name}. The ledger is patient. I am learning."
    ]
  ]
];
	private static readonly EVENTS: string[][][] = [
  [
    [
      "Newest stone is {memorial}, {name}. Fresh flowers already. {town} grieves efficiently and sincerely.",
      "{memorial} is in the graveyard now. I remember what they bought. I remember what they did not."
    ],
    [
      "{deaths} names crossed out in my ledger, {name}. Yours is written in pencil. Prove the pencil wrong.",
      "The town has buried or remembered {deaths} adventurers. I sold most of them something. That never gets ordinary."
    ],
    [
      "{townBosses} boss down by the town's count, {name}. The shelves noticed before I did.",
      "Bosses beaten: {bosses} by you, {townBosses} best the town has seen. Better stock follows better news."
    ],
    [
      "Shipment tier {shipments} is on the shelves, {name}. Finite, like everything I love.",
      "Last shipment made the shop look almost respectable. Do not get used to abundance; it spoils people."
    ],
    [
      "Lamp has had {lampGifts} coins given to him over time, {name}. He remembers every giver. So do I.",
      "People keep feeding Lamp coins and he keeps paying in true rumors. Best exchange rate in town."
    ],
    [
      "My opinion of you is {opinionLabel}, {name}. Prices already told you, but there it is in words.",
      "We stand at {opinionLabel}, {name}. That is not small talk; that is accounting."
    ],
    [
      "{deadNpc} is gone, {name}. The town is smaller and meaner for it. I keep their shelf space empty a while.",
      "Since {deadNpc} died, {town} feels like a coat missing a button. Everything still works. Nothing sits right."
    ],
    [
      "Quiet lately, {name}. In {town} that means either peace or the dungeon is loading.",
      "Nothing new but dust and Lamp. Enjoy it. Quiet is a limited stock too."
    ]
  ],
  [
    [
      "The newest stone is {memorial}. The account, if any, remains. That is the arrangement.",
      "{memorial} has been entered in the graveyard ledger. I dislike that ledger. I keep it accurately anyway."
    ],
    [
      "{deaths} deaths recorded, {name}. Each one a closed account and an open one, somehow.",
      "The town has lost {deaths} adventurers. The balances persist. The people, regrettably, do not."
    ],
    [
      "{townBosses} bosses beaten by the town's best count. Shipments improve; so does my opinion of the local economy.",
      "Your bosses: {bosses}. Town best: {townBosses}. Figures I can respect."
    ],
    [
      "Rose's shipment tier stands at {shipments}. Ali's scrolls improve in parallel. Commerce follows courage, at a distance.",
      "Shipments delivered: {shipments}. Finite stock, replenished by other people's risk."
    ],
    [
      "Lamp has received {lampGifts} coins in gifts. He repays in accurate rumors. An unusual but solvent arrangement.",
      "{lampGifts} coins to Lamp, over time. I have audited the return. It is, annoyingly, positive."
    ],
    [
      "My opinion of you is {opinionLabel}, {name}. Fees reflect it precisely.",
      "We stand at {opinionLabel}. I do not adjust such figures sentimentally."
    ],
    [
      "{deadNpc} is gone. The town's books have a column that will not balance again.",
      "Since {deadNpc} died, certain services no longer exist. Permanence is not always a virtue."
    ],
    [
      "No recent events of note, {name}. Quiet is undervalued.",
      "The town is quiet. I have checked the vault twice. Habit, not anxiety."
    ]
  ],
  [
    [
      "Newest stone is {memorial}, {name}. I put the name in the book too. Both records matter.",
      "{memorial} is remembered in the graveyard now. Sit a moment, if you need to. The hearth doesn't rush anyone."
    ],
    [
      "{deaths} names in my book crossed out, {name}. I read them sometimes. Somebody should.",
      "The town has buried or remembered {deaths} adventurers. Each one had a favorite chair here."
    ],
    [
      "{townBosses} bosses down by the town's count. Rose orders better stock; I order more cups. Optimism, {name}.",
      "Your bosses: {bosses}. I'm proud and worried in equal measure, which is my whole job."
    ],
    [
      "Shipment tier {shipments} at Rose's, and Ali's scrolls improving too. The town breathes easier when shelves fill.",
      "New stock arrived, {name}. Finite, but fresh. Like hope with a price tag."
    ],
    [
      "Lamp's had {lampGifts} coins given over time. He pays in true rumors and terrible verses. Fair trade.",
      "People keep giving Lamp coins, {name}. He remembers every giver. So do I."
    ],
    [
      "My opinion of you is {opinionLabel}, {name}. The oath makes me honest about it.",
      "We stand at {opinionLabel}. Rent and warmth both know it."
    ],
    [
      "{deadNpc} is gone, {name}. I keep setting a place in my head for them. Grief has habits.",
      "Since {deadNpc} died, {town} is smaller. We carry on anyway. That's not the same as fine."
    ],
    [
      "Quiet lately, {name}. I'll take it. Quiet means everyone's still here.",
      "Nothing new but hearth-smoke and Lamp. Enjoy the ordinary, {name}. It's rarer than loot."
    ]
  ],
  [
    [
      "The newest stone is {memorial}. A closed volume, {name}. The catalogue of the town grows sadder and more complete.",
      "{memorial} is in the graveyard. I note the name precisely. Precision is a form of respect."
    ],
    [
      "{deaths} deaths recorded. Each a data point nobody wanted.",
      "The town has lost {deaths} adventurers. I refuse to call that a rate. They were people."
    ],
    [
      "{townBosses} bosses by the town's best count. My shipments improve accordingly; knowledge follows courage.",
      "Your bosses: {bosses}. Town best: {townBosses}. A satisfactory progression."
    ],
    [
      "Scroll shipment tier {shipments}, {name}. Higher magic, finite copies. Choose as if it matters, because it does.",
      "New scrolls arrived with tier {shipments}. The shelves are briefly less finite."
    ],
    [
      "Lamp has received {lampGifts} coins and repaid in accurate rumors. An information economy, functioning.",
      "{lampGifts} coins to Lamp. His hints remain true. I have verified this and resent the methodology."
    ],
    [
      "My opinion of you is {opinionLabel}, {name}. Prices have already informed you.",
      "We stand at {opinionLabel}. I do not grade sentimentally."
    ],
    [
      "{deadNpc} is gone. A shelf in the town's catalogue stands empty.",
      "Since {deadNpc} died, {town} has fewer services and more silence. Both are losses."
    ],
    [
      "No recent events of note. Quiet is a control condition, {name}. Enjoy it.",
      "The town is quiet. I am using it to re-shelve."
    ]
  ],
  [
    [
      "The newest stone is {memorial}, {name}. Fresh flowers already. Sit a while if you need to.",
      "{memorial} rests in the graveyard now. I tend the stone. Names matter."
    ],
    [
      "{deaths} adventurers buried or remembered, {name}. I know every name. That's the job nobody applied for.",
      "The town has lost {deaths}. Each one sat where you're sitting. Be careful, please."
    ],
    [
      "{townBosses} bosses down by the town's count. Fewer funerals, better stock. I'll take both.",
      "Your bosses: {bosses}. I'm grateful and worried, in that order today."
    ],
    [
      "Shipment tier {shipments} at Rose's, and Ali's scrolls too. Better gear means fewer bandages. Good trade.",
      "New stock arrived, {name}. Finite, but fresh. Like hope with a shelf."
    ],
    [
      "Lamp's had {lampGifts} coins given over time. He pays in true rumors. I patch him up and call it even.",
      "People keep giving Lamp coins, {name}. He remembers every giver. So do I."
    ],
    [
      "My opinion of you is {opinionLabel}, {name}. The price list already said it gently.",
      "We stand at {opinionLabel}. The door still opens."
    ],
    [
      "{deadNpc} is gone, {name}. I tend their stone too. The town is smaller and sadder.",
      "Since {deadNpc} died, {town} grieves in small ways daily. So do I."
    ],
    [
      "Quiet lately, {name}. I'll take it. Quiet means everyone's still here.",
      "Nothing new but herbs and Lamp. Enjoy the ordinary, {name}."
    ]
  ],
  [
    [
      "Newest stone is {memorial}, {name}. Fresh flowers. I sang quiet near it. Seemed right.",
      "{memorial}'s in the graveyard now. I remember the walk, the boots, the way they sat."
    ],
    [
      "{deaths} names crossed out, {name}. I knew most of the walks. Yours is written in pencil. Prove it wrong.",
      "The town's buried or remembered {deaths}. I sing for them sometimes. The well listens."
    ],
    [
      "{townBosses} bosses down by the town's count, {name}. Shelves improve, scrolls improve, I improve my verses.",
      "Your bosses: {bosses}. Town best: {townBosses}. That's a chorus, {name}."
    ],
    [
      "Shipment tier {shipments} at Rose's, {name}. Finite stock, fresh hope. Buy before you need it.",
      "New stock arrived. When the longsword's gone, it's gone. I keep saying it because it's true."
    ],
    [
      "{lampGifts} coins given to me over time, {name}. I remember every giver. Every one.",
      "People keep feeding me coins and I keep paying in truth. Best exchange rate in {town}."
    ],
    [
      "My opinion of you is {opinionLabel}, {name}. The bottle concurs.",
      "We stand at {opinionLabel}. Rumors adjust accordingly."
    ],
    [
      "{deadNpc} is gone, {name}. Bench feels bigger and colder for it.",
      "Since {deadNpc} died, {town} misses a verse. I sing around the gap."
    ],
    [
      "Quiet lately, {name}. In {town} that means peace or the dungeon's loading. Enjoy the peace.",
      "Nothing new but dust and me. Quiet's a limited stock too."
    ]
  ],
  [
    [
      "{memorial} has a stone now. I recovered what I could. The flowers are Mousey's doing; the blanket was mine.",
      "Fresh stone for {memorial}. I spelled the name right in the ledger. It's the least and the most I do."
    ],
    [
      "{deaths} death(s) in {town} that the town counts. My ledger counts the packs. Similar numbers, different columns.",
      "{lastDeath} was the last one. Their gear priced, their coins my fee, their name spelled right."
    ],
    [
      "{townBosses} boss(es) down, by the town's count. Rose gets shipments; I get quieter stairs. Everyone wins except the boss.",
      "Bosses beaten: {bosses}, by your count, {name}. Keep it rising and my blanket stays boring."
    ],
    [
      "Shipments in: {shipments}. Rose orders new stock; mine arrives the sad way. Hers has better packaging.",
      "Rose's shelves refill by wagon. Mine refill by tragedy. Guess which of us the town toasts."
    ],
    [
      "Lamp's had {lampGifts} coin(s) off people. He sings about the ledger sometimes. Accurate verses, mostly.",
      "Give Lamp a coin and he'll sing. Give me one and I'll write your name down correctly. Different services."
    ],
    [
      "My opinion of you, {name}: {opinionLabel}. It moves prices, same as everyone's. Deeds move it most.",
      "You're filed under {opinionLabel}, {name}. Board work and fair dealing move the filing."
    ],
    [
      "{deadNpc} is gone. The town has a hole in it now, and my blanket can't fill that kind. Nobody recovers the recoverers.",
      "Since {deadNpc} died, the stairs feel longer. Permanence is the one price I can't mark down."
    ],
    [
      "Quiet lately, {name}. No deaths, no restock, one potion on the blanket. I almost trust it.",
      "Nothing to report, which in my trade is the best report there is."
    ]
  ]
];
	private static readonly COND: string[][][] = [
  [
    [
      "Next boss you kill, I order better stock. That has always been the deal.",
      "One more boss and the shelves improve, {name}. Incentive, gift-wrapped."
    ],
    [
      "And heal before you descend. Mousey at the church is cheaper than a memorial.",
      "You are hurt, {name}. Shop after Mousey, or buy a potion and use it like you mean it."
    ],
    [
      "You have no healing potion I can see, {name}. Fix that here, while fixing is cheap.",
      "No potion in the pack? Bold. The dungeon collects on bold."
    ],
    [
      "Your armor is thin for what lives down there. Leather now beats iron later, if later never comes.",
      "Upgrade something, {name}. Even a buckler changes the arithmetic of dying."
    ],
    [
      "You know the stairs by now, {name}. Still: dead ends, boss loot, no greed past your exit.",
      "Deepest floor {deepest}, and still breathing. Do not let familiarity do the dungeon's work."
    ]
  ],
  [
    [
      "Another boss improves Rose's and Ali's shipments. A material incentive, {name}.",
      "Kill the next boss and commerce improves. Even I find that elegant."
    ],
    [
      "You are wounded. Mousey, at the church. Silver per hit point, before opinion.",
      "Heal first, {name}. A corpse makes no withdrawals."
    ],
    [
      "No healing potion. Rose stocks them. This is not a suggestion.",
      "Carry a potion, {name}. Liquidity, in liquid form."
    ],
    [
      "Your armor is insufficient. Rose can correct that; I can finance it, indirectly.",
      "Equipment is capital protection. Yours is underfunded."
    ],
    [
      "Deepest floor {deepest}. Experience is an asset; overconfidence is a liability.",
      "You know the route, {name}. The boss remains the fee."
    ]
  ],
  [
    [
      "Next boss down, Rose and Ali get better shipments. Another reason to come back, {name}.",
      "One more boss and the town's shelves improve. Come back and see it."
    ],
    [
      "And you're hurt, {name}. Mousey first. I'll keep the hearth warm.",
      "Heal before you descend. Rest here won't mend HP and I won't lie about it."
    ],
    [
      "No healing potion, {name}? Rose's shop, southwest. That's an innkeeper's order.",
      "Carry a potion. For me, if not for you."
    ],
    [
      "Your armor's thin, {name}. Rose can fix that before the dungeon tests it.",
      "Upgrade something. I keep rooms for the living, preferably."
    ],
    [
      "Deepest floor {deepest}, {name}. Familiarity is not armor. Mind the dead ends anyway.",
      "You know the stairs. Come back up them. That's the part I care about."
    ]
  ],
  [
    [
      "Another boss unlocks better scroll shipments. A material incentive to study survival.",
      "Kill the next boss and my catalogue improves, {name}."
    ],
    [
      "You are wounded. Mousey, at the church. Healing is her discipline.",
      "Heal first. A dead caster learns nothing further."
    ],
    [
      "No healing potion. Rose stocks them. Slots are not the only resource.",
      "Carry a potion, {name}. Stored magic, no concentration required."
    ],
    [
      "Your armor is thin. Rose sells the mundane countermeasure.",
      "Equipment is applied theory, {name}. Yours is under-applied."
    ],
    [
      "Deepest floor {deepest}. Familiarity breeds errors; annotate anyway.",
      "You know the dungeon's habits, {name}. It is learning yours."
    ]
  ],
  [
    [
      "Next boss down, Rose and Ali get better shipments. Come back and see the shelves fill.",
      "One more boss and the town breathes easier, {name}."
    ],
    [
      "And you're hurt, {name}. Heal here before you descend. Please.",
      "You're wounded. Sit. We'll fix the number first."
    ],
    [
      "No healing potion, {name}? Rose's shop, southwest. That's a cleric's order, gently given.",
      "Carry a potion. For the version of you that's bleeding downstairs."
    ],
    [
      "Your armor's thin, {name}. Rose can fix that before I have to fix you.",
      "Upgrade something. Prevention is my favorite medicine."
    ],
    [
      "Deepest floor {deepest}, {name}. Familiarity isn't armor. Mind the dead ends.",
      "You know the stairs. Come back up them."
    ]
  ],
  [
    [
      "Next boss you kill, Rose and Ali order better stock. Incentive, gift-wrapped in teeth.",
      "One more boss and the shelves improve, {name}."
    ],
    [
      "And heal before you descend. Mousey's east of the market, silver a hit point, cheaper than a memorial.",
      "You're hurt, {name}. Church first. Bench second. Dungeon third."
    ],
    [
      "No potion in the pack? Bold. The dungeon collects on bold.",
      "Carry a potion, {name}. For the verse where you're bleeding."
    ],
    [
      "Your armor's thin for downstairs. Rose can fix that; I can only sing about it.",
      "Upgrade something, {name}. Even a buckler changes the song."
    ],
    [
      "Deepest floor {deepest}, and still breathing. Don't let familiarity do the dungeon's work.",
      "You know the stairs, {name}. Dead ends, boss loot, no greed past your exit."
    ]
  ],
  [
    [
      "Kill a boss and Rose orders better stock. My stock improves only when somebody doesn't come back. Prefer her method, {name}.",
      "The next boss is the next shipment, the next rumor, and possibly my next restock. Make it the first two."
    ],
    [
      "You're hurt, {name}. Mousey heals for silver at the church; I sell one potion here. Either beats becoming inventory.",
      "Wounded delvers are my best customers and worst outcomes. Patch up before you go deeper."
    ],
    [
      "No healing potion on you, {name}? I keep exactly one on the blanket for a reason. Buy it before the dark does the arithmetic.",
      "Carry a potion. Rose sells them by the shelf; I sell the one that matters at the stairs."
    ],
    [
      "That gear won't stop much, {name}. Rose's shelves, or my blanket -- dead people's armor still works. That's the pitch and the warning.",
      "Under-equipped is how names get into my ledger. Fix it at Rose's, or here, at markup."
    ],
    [
      "Deep floors, deep pockets, deep trouble. Come back up to the entrance room when you need me; it doesn't end the run.",
      "You've seen the dark, {name}. The entrance room is still yours to retreat to. Talk, buy, breathe."
    ]
  ]
];
	private static readonly OTHERS: string[][][] = [
  [
    [],
    [
      "Elior is dry as old parchment and twice as reliable. He does not round, he does not forget, and he pretends not to care in a very caring way.",
      "Elior? Best banker alive, worst small talk in {town}. I trust him with coin and almost with secrets."
    ],
    [
      "Erika is a paladin running an inn, which tells you everything: oath first, hospitality second, sword within reach. She remembers every guest. Every one.",
      "Erika would feed a fallen paladin and lecture them over soup. Mercy with a spine, {name}."
    ],
    [
      "Ali is scholarly, precise, and allergic to sloppy handwriting. Her scrolls are finite, her opinions are not.",
      "Ali sells enlightenment by the scroll and gives the lectures free. Bargain, if you like lectures."
    ],
    [
      "Mousey is gentle in a way that makes the rest of us look hasty. She patches heroes and waters herbs like both might recover.",
      "Mousey charges silver for healing and somehow makes it feel like a favor she is doing you. Because it is."
    ],
    [
      "Lamp is a drunk, a bard, and the most honest rumor mill in {town}. His hints are true. His timing is a crime.",
      "Lamp owes everyone money and everyone forgives him. That is either charm or a town-wide accounting error."
    ]
  ,
    [
      "Skye? They charge half again value for dead people's gear and call it recovery. It is recovery. I hate that it's also good business.",
      "They keep a ledger of the fallen and spell every name right. I respect that. I do not respect their markup, and they know it."
    ]
  ],
  [
    [
      "Rose is shrewd, warm beneath the pricing, and the finest merchant this town could support. Her stock is finite because she refuses to lie about it.",
      "Rose counts everything. I approve. Her markup is honest because she announces it."
    ],
    [],
    [
      "Erika keeps an oath and an inn with equal seriousness. A paladin's mercy, an innkeeper's memory. Formidable combination.",
      "Erika remembers every guest. I remember every balance. Between us, {town} forgets nothing."
    ],
    [
      "Ali is precise, scholarly, and correct about handwriting. Her scrolls are finite; her standards are not.",
      "Ali and I agree on exactness and disagree on whether it requires footnotes."
    ],
    [
      "Mousey heals for silver and forgives for free. The second service is underpriced.",
      "Mousey is gentle, competent, and quietly immovable. Do not mistake softness for weakness, {name}."
    ],
    [
      "Lamp is a drunk bard whose rumors are accurate and whose finances are a cautionary tale. I keep his gifts tallied. He keeps everyone else honest.",
      "Lamp owes the town money and the town owes Lamp attention. The accounts, somehow, balance."
    ]
  ,
    [
      "Skye's accounts are... informal. Their finder's fee is the dead's coin, which is theft with paperwork. The paperwork is, admittedly, excellent.",
      "They never touch bank money. I checked. Twice. Their ledger balances, which is more than I expected."
    ]
  ],
  [
    [
      "Rose is shrewd and warm and prices like she knows she's the only shop for miles -- because she is. Her memory is longer than her shelves.",
      "Rose would sell a hero their last potion and remember their name forever. Both are forms of care, with her."
    ],
    [
      "Elior is dry as parchment and twice as reliable. He doesn't round, doesn't forget, and worries in exact figures.",
      "Elior keeps the town's money and pretends that's all he keeps. I've seen him check the graveyard flowers."
    ],
    [],
    [
      "Ali is scholarly, precise, and kind in footnotes. Her scrolls are finite; her standards aren't.",
      "Ali lectures like breathing, {name}. Underneath it, she wants you to survive your own spellbook."
    ],
    [
      "Mousey is gentle and immovable, like a river with a price list. She patches heroes and herbs with the same hands.",
      "Mousey forgives faster than anyone I know, and charges silver anyway. Both are honest."
    ],
    [
      "Lamp is a drunk bard with a true rumor for every coin and a verse for every occasion. The town keeps him; he keeps the town honest.",
      "Lamp owes everyone money and everyone forgives him. I feed him soup and call it accounting."
    ]
  ,
    [
      "Skye brings back what my guests carried. I check the blanket for familiar gear and pretend I don't. They pretend not to notice. We are both kind liars.",
      "They spell the names right, every one. When a guest doesn't come back, that matters more than the markup."
    ]
  ],
  [
    [
      "Rose is shrewd, warm, and exact about finite things. A merchant after my own heart, with better jokes.",
      "Rose counts stock the way I count scrolls. We understand each other."
    ],
    [
      "Elior is precise, dry, and correct about electrum. We disagree only on footnotes.",
      "Elior does not round. I respect a man with a principle that costs him goodwill."
    ],
    [
      "Erika is a paladin innkeeper: oath, hearth, longsword. A coherent thesis of a person.",
      "Erika remembers every guest. I remember every scroll. Between us, nothing is lost."
    ],
    [],
    [
      "Mousey is gentle, competent, and quietly immovable. Healing is a discipline; she practices it properly.",
      "Mousey forgives freely and charges silver. Both are principled."
    ],
    [
      "Lamp is a drunk bard whose rumors verify. I have checked. It remains methodologically infuriating.",
      "Lamp's hints are true and his meter is impossible. {town} contains multitudes."
    ]
  ,
    [
      "Skye catalogues the fallen the way I catalogue scrolls. Their margins are cleaner than most wizards'. I have told them so; they charged me for the compliment.",
      "They recover tomes sometimes. Sealed things, they leave sealed. A professional."
    ]
  ],
  [
    [
      "Rose is shrewd and warm and prices like she knows she's the only shop for miles. Her memory is longer than her shelves.",
      "Rose would sell you your last potion and remember your name forever. Both are care, with her."
    ],
    [
      "Elior is dry and reliable and worries in exact figures. He checks the graveyard flowers when he thinks nobody sees.",
      "Elior doesn't round and doesn't forget. Underneath, he cares in arithmetic."
    ],
    [
      "Erika is a paladin innkeeper: oath, hearth, longsword. She remembers every guest and feeds most of them.",
      "Erika's mercy has a spine, {name}. I admire it enormously."
    ],
    [
      "Ali is scholarly and precise and kind in footnotes. Her lectures are long; her standards are real.",
      "Ali wants you to survive your own spellbook, {name}. Listen to the footnotes."
    ],
    [],
    [
      "Lamp is a drunk bard with true rumors and terrible verses. I patch him up; he keeps the town honest.",
      "Lamp owes everyone money and everyone forgives him. I call it a parish."
    ]
  ,
    [
      "Skye and I divide the work: I keep the stones, they keep the luggage. They spell the names right. I leave the flowers. It helps, somehow.",
      "They are gentler than their prices, {name}. Don't tell them I said so; they'll add it to the ledger."
    ]
  ],
  [
    [
      "Rose is shrewd and warm and prices like she knows she's the only shop for miles. Her stock's finite, her memory isn't.",
      "Rose would sell a hero their last potion and remember their name forever. Both are care, with her."
    ],
    [
      "Elior's dry as parchment and twice as reliable. He counts the vault nightly. I count sheep. We all have hobbies.",
      "Elior doesn't round, doesn't forget, and worries in exact figures. I respect it from a safe distance."
    ],
    [
      "Erika used to delve, {name}. Ask her about the oath sometime. Bring tissues. She remembers every guest.",
      "Erika's a paladin innkeeper: oath, hearth, longsword. Mercy with a spine."
    ],
    [
      "Ali teaches spells for coin, but only ones your class can hold. She checked mine once. Rude. Accurate, but rude.",
      "Ali's scholarly, precise, and allergic to sloppy handwriting. Her footnotes have footnotes."
    ],
    [
      "Mousey patches you for silver, {name}. Cheaper than dying. I should know; I owe her for both.",
      "Mousey's gentle and immovable, like a river with a price list. She forgives me regularly."
    ],
    []
  ,
    [
      "Skye! They price my verses, you know. Three coins a song, and they still owe me a bottle. Or I owe them. The ledger knows.",
      "They carried my lute up once, years back. Charged me half again. Worth it. Don't tell them."
    ]
  ],
  [
    [
      "Rose sells new gear at list; I sell recovered gear at markup. She calls me morbid. I call her shelves a waiting room for my blanket.",
      "Rose knows what everything costs. I know what everything cost somebody. We get along fine."
    ],
    [
      "Elior keeps the money that outlives people. I keep the things. Between us, a death is fully accounted for. He hates that sentence.",
      "Elior checked twice that I never touch bank coin. I never do. His trust is a column I keep balanced."
    ],
    [
      "Erika rents rooms to people I may later inventory. She checks my blanket for familiar gear and pretends not to. I pretend not to notice. Kindness, both ways.",
      "Erika's guest book and my ledger have too many names in common. She dusts the room anyway. So do I, in my way."
    ],
    [
      "Ali leaves sealed things sealed and so do I. Professional courtesy. Her scrolls, my recoveries, nobody reads aloud.",
      "Ali annotated my ledger once. In pencil. I charged her for the compliment and she paid. Scholars."
    ],
    [
      "Mousey keeps the stones; I keep the luggage. She leaves flowers. I spell names right. It is a division of grief that works.",
      "Mousey patches people for silver so they don't become my stock. Best business arrangement in {town}, and I lose money on it gladly."
    ],
    [
      "Lamp sings about people in my ledger. Accurate verses, mostly. He owes me a bottle; I owe him three songs. The ledger knows which.",
      "Lamp was a bard once and still is on good nights. I carried his lute up once. Charged half again. He paid in verse."
    ],
    [
    ]
  ]
];


	// Mayor Liefling (0.5.0): compact tables with the same shapes
	// as the per-NPC arrays above (greet 8, react 9, topic 4,
	// deeper 6, tone 3, goodbye 3, events 8, cond 5). He/him.
	private static readonly MAYOR_GREET: string[][] = [
		["{name}, is it? Mayor Liefling. Welcome to {town}. House deeds, upgrades, and moving the whole town -- that is my office, and the door is open.",
		 "{name}. New resident, potentially. I am Liefling, mayor. I keep the register, the charter, and a house plot with your name penciled near it."],
		["{name}. Hmm. I knew {lastDeath}; the register has the page. New face, same welcome. The town remembers, and so do I.",
		 "Well, {name}. {lastDeath} stood where you are standing. The charter says welcome anyway. The charter and I agree."],
		["{name}. Back again. The town is exactly where you left it -- unless you would like me to move it. Free, any time, same name.",
		 "There you are, {name}. Resident, returner, or prospective homeowner? All three are my favorite."],
		["{name}, again. At this point you are practically on the council. Do not tell the council.",
		 "You know where the hall is, {name}. That makes you local. The register approves."],
		["{name}! My favorite resident. The town runs better with you in it, and I have the minutes to prove it.",
		 "There you are, {name}. Come in. Civic business or just visiting your mayor? Both are official."],
		["{name}. Business is business, but after recent events it will cost you. The charter is fair; my memory is exact.",
		 "Oh, it is you, {name}. Deeds and upgrades still available. Warmth, however, is under review."],
		["{name}. State your business and keep your hands visible. The hall is open; my trust is not.",
		 "Still trading, {name}, because the town needs a mayor more than it needs my pride. Briefly."],
		["{name}. One wrong move and we finish what you started. The charter has a page for that too.",
		 "I have not forgotten, {name}. Neither has the register. Speak, then go."],
	];
	private static readonly MAYOR_REACT: string[][] = [
		["A fallen paladin, {name}. The charter does not judge oaths; Erika might. The house plot is still for sale either way."],
		["You are hurt, {name}. Mousey first, paperwork after. Mayor's orders."],
		["That gear has seen things, {name}. Rose can help; a house to store the better set in can too."],
		["Fine equipment, {name}. The town notices. So does the tax ledger, hypothetically."],
		["A seasoned delver, {name}. The town is safer with you in it, and the minutes will say so."],
		["New to delving, {name}? Then hear a mayor: deposit coin, store gear, and come back up."],
		["Same trade as mine, {name} -- whatever this town dealt me. We understand each other."],
		["Kin, of a sort, {name}. The register has a column for that. It is a good column."],
		["The town watches you carefully, {name}. Give it reasons to relax."],
	];
	private static readonly MAYOR_TOPIC: string[][] = [
		["I am Liefling, mayor of {town}. Race and class are whatever the town dealt me this time; the office, the memory, and the pronouns -- he/him -- stay. I remember every resident, {name}, including new faces.",
		 "Mayor, registrar, keeper of the charter. I was dealt this sheet when the town was founded, and I will be redealt if we move. The opinion I hold of you, {name}, carries over.",
		 "Liefling, mayor, he/him. The town dealt me this race and class at founding, {name}; move us and it redeals. The register, the charter, and my opinion of you are the constants.",
		 "I keep office at the hall, {name}, and rounds at dawn. A mayor should know his streets, his residents, and which cat owns which alley. Major. The alley. Settled law.",
		 "Before the office I was whatever this sheet says, {name}. Now I am the person who sells deeds, arranges upgrades, and moves towns for free. It suits me.",
		 "Mayor is not a title I hide behind, {name}. Steal from me, fight me, talk me down -- the charter covers all of it, and so do I."],
		["Services, {name}: the house plot for about 500 gold, upgrades after -- bed, hearth, storage, garden, orchard, porch, furnishings -- and moving the whole town to a new layout, free, any time, same name. Stock, bank, storage, graveyard, and home all come with us.",
		 "Buy the plot, furnish it through me, or move {town} itself. Moving rerolls the streets and my own race and class, {name}, but nobody's memory, stock, bank, storage, graveyard, or home is touched.",
		 "Posted prices, {name}: house plot about 500 gold, upgrades after, moving town free. Opinion moves prices, as with everyone here. Mine is recorded like yours.",
		 "A bed heals and refreshes spells, {name}; a hearth lets you cook; storage keeps what you cannot lose; garden beds and orchard trees grow food free. All through my office.",
		 "Moving town, {name}: free, any time, same name. Streets and descriptions reroll, my race and class redeal, and memory, stock, bank, storage, graveyard, home, and quests all come with us.",
		 "Old town, new features, {name}? The main menu holds the one-time update. Ignore it as long as you like; it only touches layout, descriptions, and new places."],
		["Gossip, {name}? Major owns the alley and Mousey feeds him; Lamp knows everything and sings half; Rose counts stock, Elior counts coin, and I count residents. We are a complete set.",
		 "The flower garden by the square is the town's pride, the woods edge is its mystery, and the back alleys are where deliveries and secrets change hands.",
		 "Skye's blanket, Rose's shelves, Elior's ledger, Erika's guest book, Ali's catalogue, Mousey's register of stones, Lamp's songs -- and my register, {name}. Everyone here keeps a list. Mine is the town.",
		 "The back alleys behind the shops are where deliveries and secrets trade, {name}. The flower garden is where the bees hold council. I attend neither. Officially.",
		 "Major has four feeders and one alley, {name}. Feed him and Mousey approves -- in moderation, like everything she approves.",
		 "Visitors ask if the town ever closes, {name}. It does not. Dawn, noon, dusk, night -- every door opens. The lamps just change the mood."],
		["The dungeon under the gate, {name}: Skye recovers what it keeps, Mousey patches who it returns, and I keep the register of names. Come back up and I will keep yours in the living column.",
		 "Bosses beaten bring better stock, {name}. The town grows when delvers do. I record both columns.",
		 "Skye goes down after the fighting and brings back what the dead carried, {name}. Buy it back at her blanket; she spells every name right.",
		 "Mousey patches, Erika shelters, Rose equips, Ali teaches, Elior keeps coin, Lamp sings, Skye recovers, {name}. I keep the town they come home to.",
		 "Rest before you delve, {name}: inn room, or your own bed once the house is yours. Spells refresh, wounds close, dawn comes either way.",
		 "The stairs under the gate have taken residents and returned legends, {name}. I would prefer you in the second column and the living one both."],
	];
	private static readonly MAYOR_DEEPER: string[][] = [
		["Deeper, {name}? Every founding and every move redeals my race and class. The name Liefling, the office, and what I think of you persist. The town insists. So do I."],
		["The plot is about 500 gold because a home should be earned and then be yours forever, {name}. Upgrades after, at posted prices. Your storage there outlives you, like the inn room."],
		["More gossip: the graveyard moves with the church when the town moves, {name}. Stones, memorials, all of it. Nobody gets left behind in a move. That is the rule."],
		["Deeper on the dungeon: bosses beaten bring better stock to Rose and Ali. The town grows when you do, {name}. It is in the charter, roughly."],
		["About the others: ask me by name and I will tell you. I keep the register; I know them all, and they know me."],
		["Recent events are in the minutes, {name}. Deaths, bosses, restocks -- the town writes it down so nobody has to carry it alone."],
	];
	private static readonly MAYOR_TONE: string[][] = [
		["Kindly said, {name}. The register notes it. So do I."],
		["Rude, {name}. The charter survives it. My opinion files it under weather."],
		["Noted, {name}. Civic and brief. The minutes approve."],
	];
	private static readonly MAYOR_GOODBYE: string[][] = [
		["Goodbye, {name}. The hall door stays open. So does the house plot, for now."],
		["Until next time, {name}. Favorite resident. It is in the minutes now; no take-backs."],
		["Go on, then, {name}. The town will be here. Unless you ask me to move it."],
	];
	private static readonly MAYOR_EVENTS: string[][] = [
		["We keep the memorials, {name}. {memorial} is in the register and the graveyard both. Moving town never leaves a stone behind."],
		["{deaths} deaths in the register, {name}. I read the names at council. It keeps us honest."],
		["Bosses beaten: the town's best is {townBosses}, {name}. Rose and Ali stock better for it. Civic pride, with shelves."],
		["Shipments delivered, shelves turned over -- the town provides, {name}. Rose restocks every few days now -- caravans, not corpses."],
		["Lamp has been given {lampGifts} coins over the years, {name}. The town keeps him; he keeps our songs."],
		["My opinion of you stands at {opinionLabel}, {name}. It is recorded, and it moves with the town."],
		["{deadNpc} is gone, {name}. The register has a black border on that page. Services end; memory does not."],
		["Quiet times, {name}. The garden blooms, Major reigns, and the dungeon waits. A mayor could ask for no better report."],
	];
	private static readonly MAYOR_COND: string[][] = [
		["No bosses yet, {name}. The top shelf and the deep floors wait. The town believes in you, officially."],
		["You are hurt, {name}. Mousey, then rest. A bed of your own heals better, when you are ready."],
		["No healing potions, {name}? Rose stocks them; the garden at home grows food, once it is yours."],
		["That gear, {name}. Rose first, dungeon after. Mayor's advice, free like the move."],
		["Seasoned, {name}. The deep floors know your name now. So does the register -- living column."],
	];
	private static readonly MAYOR_OTHERS: string[] = [
		"{other} keeps this town running in their own way, {name}. Ask them; the register only holds so much.",
		"About {other}: a resident in good standing, mostly, and entirely themselves. The town would be less without them.",
	];

	// Ben the Blacksmith (v9): compact tables, same shapes as
	// the mayor's (greet 8, react 9, topic 4x6, deeper 6, tone 3,
	// goodbye 3, events 8, cond 5), plus per-NPC others lines
	// indexed by the chosen NPC's ordinal. He/him; his cat is
	// Lugnut, the grey workshop cat he begged someone to take
	// and then kept.
	private static readonly BEN_GREET: string[][] = [
		["{name}, is it? Ben. Forge is hot, rack is full, cat is Lugnut and he supervises. Iron gear, metal bought back, refining if your purse can stand it.",
		 "{name}. New face, same stairs. I'm Ben, I work iron. Everything on the rack is in stock because I make more. That is the whole pitch."],
		["{name}. Hmm. {lastDeath} had gear I worked on once. It is down there now, with the rest. Yours, I can refine. For coin, {name}, always for coin.",
		 "Well, {name}. {lastDeath} stood there too, asking about prices. The forge remembers. So does Lugnut, and he liked {lastDeath}."],
		["{name}. Back again, and breathing. Gear holding up? Bring me metal or bring me coin; both keep the forge lit.",
		 "There you are, {name}. Rack's full, hearth's hot. What are we fixing, buying, or selling today?"],
		["{name}, again. At this point Lugnut has a spot picked out for you. The warm one. Do not tell him I told you.",
		 "You know where the anvil is, {name}. Regulars get the honest prices. Everyone gets the honest prices. You get them with conversation."],
		["{name}! My favorite customer. The good steel is out today, and Lugnut chirped when you came in. That is practically a parade.",
		 "There you are, {name}. Come in, mind the quench barrel. Anything you need worked, it gets worked first."],
		["{name}. Prices went up. Funny how that happens after certain incidents at my forge.",
		 "Oh, it is you, {name}. Iron still for sale. Warmth is out of stock. Lugnut is judging you; so am I."],
		["{name}. Buy, sell, refine, or leave. Hands where I can see them; the hammer stays where you can see it.",
		 "Still trading, {name}, because iron is iron. Do not mistake that for forgiveness."],
		["{name}. One wrong move and we finish what you started, anvil and all. Speak, then go.",
		 "I have not forgotten, {name}. Neither has Lugnut, and he forgets nothing with grease on it. State your business."],
	];
	private static readonly BEN_REACT: string[][] = [
		["A fallen paladin, {name}. Erika will have opinions. Me, I will still refine your gear. Steel does not judge; it just needs paying for."],
		["You are hurt, {name}. Mousey first, forge after. Bleeding on the iron helps nobody."],
		["That gear, {name}. I have seen better armor on a scarecrow with ambitions. The rack is right there; Rose's shelves too, if coin is short."],
		["Fine equipment, {name}. Someone worked that properly. Bring it to me when you want it finer; refining is my whole sermon."],
		["A seasoned delver, {name}. Deep floors need deep gear. +2, +3 -- you know where the forge is."],
		["New to delving, {name}? Then hear a smith: buy iron you can afford, sell me what you find, and come back up. Dead customers refine nothing."],
		["Same trade in the blood, {name}. You know what good steel feels like. I respect that; Lugnut respects it more."],
		["Kin, of a sort, {name}. Humans built this forge. Well. This human did. Close enough."],
		["The town watches you carefully, {name}. I watch your hands. Give us both reasons to relax."],
	];
	private static readonly BEN_TOPIC: string[][] = [
		["Ben, blacksmith of {town}, he/him. I keep the forge, the rack, and a cat named Lugnut who showed up at the shop, stayed for weeks, and got kept after I begged someone to take him. We do not discuss it.",
		 "I was a fighter once, {name}. Still am, when the town needs one. Mostly now I make sure other people's steel comes back up the stairs with them attached.",
		 "The hammer, the anvil, the quench barrel, the cat. That is the whole biography, {name}. The rest is work, and the work is honest.",
		 "Lugnut supervises every repair. Grey cat, workshop dust on his paws, mechanical-minded. He chirps when a piece is right. He has never once been wrong.",
		 "I remember every piece I have refined and most of the faces that carried them, {name}. New faces included. Especially new faces with old walks.",
		 "Steal from me, fight me, talk me down -- it is all covered, {name}. The forge has seen worse than you. It has also seen better. Aim for better."],
		["Services, {name}: iron weapons, armor, and shields always in stock -- I make more, so the rack never empties -- at a markup over Rose. She is finite and cheaper; I am neither.",
		 "I buy weapons, armor, and shields back at sixty percent of value, {name}, better coin than Rose pays. Potions, food, and fishing rods are her department. Metal is mine.",
		 "Refining: one step at a time, up to +3. A hundred gold minimum, ten times the piece's worth if that is more, and it triples every step. Serious coin, serious edge.",
		 "Bring me a longsword and a hundred fifty gold and it comes back +1, {name}. Bring me a dagger and it is a hundred flat -- the floor is the floor, even for small steel.",
		 "Opinion moves my prices like everyone's, {name}. Fond gets a break, furious gets a surcharge. The iron does not care. I do, a little.",
		 "Equipped or in your pack, either way I can refine it, {name}. Hand it over, pay the coin, mind the edge when it comes back. Lugnut supervises the quench."],
		["Gossip, {name}? Rose counts stock, Elior counts coin, I count hammer blows, and Lugnut counts all of us. Major owns the alley. That is the town, complete.",
		 "Rose and I have an arrangement: she sells finite and cheap, I sell always and dear, and we both buy what the dungeon gives up. She wins on price. I win on Tuesdays.",
		 "The mayor moved the whole town once and my forge landed somewhere new, chimney and all. Liefling swears it is normal. Lugnut slept through it. Cats.",
		 "Lamp sings outside the forge sometimes. The iron rings along if the night is right. I pretend not to listen. The bellows keep time anyway.",
		 "Mousey patches people, Erika shelters them, Ali teaches them, Skye brings back their things, and I make the things worth bringing back. We are a system, {name}.",
		 "Visitors ask if the forge ever closes. It does not, {name}. Dawn, noon, dusk, night -- the hearth is hot and so am I. The cat naps in shifts."],
		["The dungeon under the gate eats gear, {name}. Kobolds eye my tools, goblins eye Rose's shelves, and everything down there eyes you. Go down in iron, come up in one piece.",
		 "Bosses beaten bring better stock to Rose and Ali. Me, I just refine what you already trust. A +1 you know beats a mystery blade every time.",
		 "Gleaming ore from below makes the best steel, {name}. Bring me a chunk and the civic board pays you for the errand. Rose wants it too. We compete. Politely.",
		 "Skye goes down after the fighting and brings back what the dead carried. Half of it crosses my anvil eventually. I spell no names; that is her ledger. I just fix edges.",
		 "Rest before you delve, {name}, and check your straps. More delvers die of loose buckles than of dragons. There are no dragons. There are buckles.",
		 "The stairs have taken residents and returned legends, {name}. I would prefer you in the second column, carrying something I refined."],
	];
	private static readonly BEN_DEEPER: string[][] = [
		["Deeper, {name}? Lugnut showed up at the shop one day and stayed for weeks. I begged someone to take him. Then I kept him. He chirps at good steel. That is the whole story and it is enough."],
		["The refining prices are steep because the work is, {name}. Each step is harder than the last and the steel remembers every blow. +3 is the ceiling of my hammer. Beyond that is magic, and Ali."],
		["More gossip: Rose sends me customers whose purses are too heavy and I send her customers whose needs are too specific. Neither of us admits it. The town runs on it anyway."],
		["Deeper on the dungeon: bring me ore, bring me kobold trouble ended, bring me gear that survived. The forge grows when delvers do, {name}, same as the town."],
		["About the others: ask me by name and I will tell you straight. I work beside them all, and Lugnut has opinions about each. His are final."],
		["Recent events are in the hammer marks, {name}. Deaths, bosses, restocks -- the town writes it down so nobody carries it alone. I just keep the iron ready."],
	];
	private static readonly BEN_TONE: string[][] = [
		["Kindly said, {name}. The forge notes it. Lugnut chirped, which settles it."],
		["Rude, {name}. The anvil has heard worse. My opinion files it under slag."],
		["Noted, {name}. Brief and to the point, like a good nail."],
	];
	private static readonly BEN_GOODBYE: string[][] = [
		["Goodbye, {name}. Forge stays hot, rack stays full. Mind the cat on your way out; he minds you."],
		["Until next time, {name}. Favorite customer. Lugnut has your spot warm. No take-backs."],
		["Go on, then, {name}. The iron will be here. Try to be here too, next time."],
	];
	private static readonly BEN_EVENTS: string[][] = [
		["We keep the memorials, {name}. {memorial} is in the graveyard and in my memory both. I worked their gear once, maybe. The forge remembers."],
		["{deaths} deaths, {name}. I read no register; I count the pieces that never came back across the anvil. It keeps me honest."],
		["Bosses beaten: the town's best is {townBosses}, {name}. Rose and Ali stock better for it. I refine better for it. Civic pride, with sparks."],
		["Shipments delivered, shelves turned over -- the town provides, {name}. My rack never empties either way. That is the point of a forge."],
		["Lamp has been given {lampGifts} coins over the years, {name}. The town keeps him; he keeps our songs. Sometimes he sings to the iron."],
		["My opinion of you stands at {opinionLabel}, {name}. It moves my prices, same as everyone's. Earned either way."],
		["{deadNpc} is gone, {name}. The town is smaller for it. Services end; memory does not. Lugnut still looks for them."],
		["Quiet times, {name}. The hearth is hot, the cat is asleep in the warm spot, and the dungeon waits. A smith could ask for no better report."],
	];
	private static readonly BEN_COND: string[][] = [
		["No bosses yet, {name}. The deep floors wait, and so does +2. Start with iron you trust."],
		["You are hurt, {name}. Mousey, then rest, then forge. In that order, and I will check your straps myself."],
		["No healing potions, {name}? Rose stocks them. Iron is my department; not dying is yours."],
		["That gear, {name}. My rack first, dungeon after. Smith's advice, free with the conversation."],
		["Seasoned, {name}. The deep floors know your name. Make sure your edge does too -- refining is right here."],
	];
	/** Ben on each other NPC, indexed by their ordinal. */
	private static readonly BEN_OTHERS: string[][] = [
		["Rose? Finite shelves, exact prices, memory like a ledger. She sells cheaper than me and buys worse, {name}, and we both know it. Best merchant I ever argued with."],
		["Elior counts coin the way I count hammer blows, {name}: exactly, and twice. The vault, the ledger, the mace -- all accounted for. Trust him with money. I do."],
		["Erika keeps the inn, the room, and an oath, {name}. Paladin first, innkeeper second. If your gear comes back from the dungeon without you, she kept your things safe."],
		["Ali sells spells the way I sell iron, {name}: finite, exact, opinions included. Magic past +3 is her department. We stay out of each other's smoke."],
		["Mousey patches people up and feeds Major, {name}. Gentle prices, gentle everything. Lugnut approves of her, which in this town is a character reference."],
		["Lamp was a bard once and still is on good nights, {name}. He sings outside the forge and the iron rings along. Spare him a coin; he knows true things."],
		["Skye recovers what the dead carried and sells it back, {name}, names spelled right. Half of it crosses my anvil. They do the stairs so the rest of us do not have to."],
		["Mayor Liefling sells the house plot, arranges upgrades, and can move the whole town free under the same name, {name}. My forge landed somewhere new once. He remembers everyone."],
		["Me? Ben. Forge, rack, cat. Ask about the refining if you want the sermon, {name}."],
		["Wickhin re-threads lives for a couple of gold, {name}, health untouched. They/them. Sends me customers whose new class needs iron. I send them customers whose gear is fine and whose road is not. Fair trade."],
		["Lawrence? Cheap goods a tier above Rose's shelves, quoting Lumione and Limar, undercutting honest iron at seventy percent, {name}. I complain every market day because it is true. Holo decides the price; he just talks."],
		["Holo keeps their books in Trenni and Trie and the last word on price, {name}. She/her. Rose complains, I complain louder, and the town buys cheap. Lugnut remains neutral. Traitor."],
	];
	/** What each other NPC says about Ben, by speaker ordinal. */
	private static readonly ABOUT_BEN: string[] = [
		"Ben? Always in stock and priced like it, {name}. He buys metal better than I do and refines to +3. We compete politely. His cat Lugnut runs the forge, whatever Ben says.",
		"Ben the Blacksmith. Exact prices, honest iron, a till I have never had to correct, {name}. He buys metal at sixty percent. I have done the arithmetic. So has he.",
		"Ben keeps the forge and Lugnut keeps Ben, {name}. He begged someone to take that cat once, then kept him. Good steel, good heart, gruff packaging.",
		"Ben refines steel to +3, {name}, which is where my department begins. A precise man, for a hammer. His cat supervises. Cats understand supervision.",
		"Ben is kind under the soot, {name}. He keeps the forge hot for everyone and Lugnut warm beside it. If your gear breaks, he is who you want.",
		"Ben! I sing outside his forge and the iron rings along, {name}. He pretends not to listen. Lugnut chirps in key. True things, both.",
		"Ben buys metal back fair and refines what survives, {name}. Half my blanket crosses his anvil eventually. He spells no names. I do that part.",
	];
	/** The mayor on Ben (his ordinal has no ABOUT_BEN row). */
	private static readonly MAYOR_ABOUT_BEN =
		"Ben the Blacksmith? A resident in excellent standing, {name}. Iron always in stock, metal bought back fair, refining to +3 -- and Lugnut, who supervises the forge and, by extension, the town.";

	// Wickhin / Lawrence / Holo (0.6.0): compact tables, same shapes.
	private static readonly COMPACT: Record<string, {
		greet: string[][]; react: string[][]; topic: string[][];
		deeper: string[][]; tone: string[][]; goodbye: string[][];
		events: string[][]; cond: string[][];
		others: Record<string, string>;
	}> = {
		Wickhin: {
		"greet": [
				[
						"{name}, is it? Wickhin, they/them. I re-thread lives here: new class, shuffled gifts, same person. Your health stays exactly as it is -- that is the intention, stated before any coin moves."
				],
				[
						"{name}. New face, old walk -- {lastDeath} stood there too. If the road does not fit, I can re-cut it. Health untouched, always."
				],
				[
						"{name}. Back again. Still yourself, I see. Want to stay that way, or shall we look at the other banners?"
				],
				[
						"{name}, again. The mirrors know you now. That is either comfort or a warning, depending on the day."
				],
				[
						"{name}! Favorite coat to re-cut. Come in; the banners are all hung at the same height, as they should be."
				],
				[
						"{name}. The fee is a little higher for you just now. The coat remembers the hands, and so do I."
				],
				[
						"{name}. Retrain or leave; hands where I can see them. The needle is small and my opinions are not."
				],
				[
						"{name}. One wrong move and your next class is cautionary tale. Speak, then go."
				]
		],
		"react": [
				[
						"A fallen paladin, {name}. I could re-thread the oath into another road entirely. Or not. The choice, and the health, stay yours."
				],
				[
						"You are hurt, {name}. Mousey first. I change classes, not wounds -- your health stays exactly as it is here, hurt included."
				],
				[
						"That gear, {name}, and that class. Sometimes the road is fine and the coat is wrong. Sometimes it is the other way. We can look."
				],
				[
						"Fine equipment, {name}. If the class ever chafes, the banners are here. A couple of gold and a new shape."
				],
				[
						"Seasoned, {name}. Deep floors, deep levels -- and still, a new road is a couple of gold away. Level and XP come with you."
				],
				[
						"New to delving, {name}? Then hear it plainly: if your class feels wrong, it is not a life sentence. A couple of gold, health untouched."
				],
				[
						"Kin in the craft, {name}. Wizards re-thread the world; I just do it one person at a time."
				],
				[
						"Tiefling to tiefling, {name}: the horns are not the story. The road you choose is."
				],
				[
						"The town watches you carefully, {name}. I watch the seams. Give us both reasons to relax."
				]
		],
		"topic": [
				[
						"Wickhin, retrainer of {town}, they/them. Twelve banners, one needle, and a ledger of lives re-threaded -- never replaced. There is a difference and I keep it."
				,
						"I was a wizard who kept mending other people's coats, {name}. One day the mending became the trade. The magic helps; the listening helps more.",
						"They/them, tiefling, tailor of roads. If a pronoun or a class does not fit, we change the fit -- never the person wearing it, {name}.",
						"My ledger records every change and no reasons. Reasons are private, {name}. The banners are public enough.",
						"People ask if I miss delving. I delve in other people's turning points now, {name}. Quieter, mostly. Better lit.",
						"I keep twelve banners and no favorites. A road is not better for being mine, {name}; it is better for fitting you."
				],
				[
						"Services, {name}: class change or ability shuffle, a couple of gold each. Level, XP, items, and money stay yours; health stays EXACTLY as it is, current and maximum. That is the intention, every time.",
						"A shuffle deals your same six ability scores to new homes -- nothing rerolled from nothing, nothing lost. No refunds on fate. A class change keeps alignment and god, and if the new road casts and your mana is low, mana rerolls fuller.",
						"Merchant is not on my banners, {name}. That is a life, not a class -- ask Lawrence and Holo, who live it every market day."
				,
						"A couple of gold, {name}: class changed or abilities shuffled. Level, XP, gear, and purse stay. Health stays exactly as it is -- I do not heal, harm, or recalculate it. That is the intention.",
						"Shuffle means the same six scores dealt to new homes, {name}. Nothing rerolled from nothing, nothing lost. Fate, rearranged, for a couple of gold.",
						"If the new class casts and your mana is low, it rerolls with the road, {name}. Wounds do not. See Mousey for wounds; see me for shape.",
						"Gear the new class cannot use goes back in your pack, {name}, with a note. I re-thread lives, not inventories.",
						"Merchant is refused, {name}. That is a life, not a class -- ask Lawrence, who will charge you for the answer in foreign coin."
				],
				[
						"Gossip, {name}? Rose counts stock, Ben counts hammer blows, Lawrence counts in Lumione, and I count seams. That is the town, complete.",
						"Lawrence and Holo arrive every couple of days with cheap goods and foreign coin talk. Rose complains, Ben complains louder, and both send me their customers anyway."
				,
						"Rose thinks I steal her customers' identities, {name}. I steal nothing; people arrive already wanting a different coat.",
						"Ben refines steel, I refine direction. He respects it the way mountains respect weather, {name}: silently, from a distance.",
						"Lawrence tried to sell me a banner in Lumione once, {name}. Holo stopped him. She keeps their books and his conscience.",
						"Mousey sends me the ones healing cannot fix, {name}. Not wounds -- callings. We have an understanding and excellent tea.",
						"The mayor remembers everyone, {name}. I remember who they decided to become. Between us, nobody here is only one thing."
				],
				[
						"The dungeon eats gear and people, {name}, in that order on good days. Whatever class you take down, take health you have actually kept. Mine is not a healing shop."
				,
						"The dungeon sorts people by what they can survive, {name}. Come back and we will sort by what you want to be.",
						"Bosses do not care what class you are, {name}. They care that you are standing. Keep health sacred; I keep it untouched.",
						"If a delve teaches you the road is wrong, that is data, not failure, {name}. Bring it here for a couple of gold.",
						"Potions first, pride later, {name}. A new class will not refill your health -- by design. Mine, specifically.",
						"Dead ends hide loot and lessons, {name}. The lessons are the ones that follow you home and ask for a new banner."
				]
		],
		"deeper": [
				[
						"Deeper, {name}? Every banner hangs at the same height because no road is the real one. I have re-threaded paladins into rogues and rogues into paladins. Both wept. Both were right."
				],
				[
						"The fee is a couple of gold because it should be a choice, not a fortune, {name}. Opinion moves it a little. Fate, in the shuffle, moves the rest."
				],
				[
						"Gossip: Rose thinks I steal her customers. I send her everyone whose new class needs new gear. She has not thanked me. The ledger notes it."
				],
				[
						"The dungeon does not care what class you are, {name}, only whether you come back up. Pick the road you will actually walk."
				],
				[
						"About the others: ask by name. I have re-cut half their coats in my head. Their health, like yours, was never mine to touch."
				],
				[
						"Events go in the ledger: deaths, bosses, new faces with old walks. I keep the shape of the town so nobody carries it alone."
				]
		],
		"tone": [
				[
						"Kindly said, {name}. The needle notes it."
				],
				[
						"Rude, {name}. The banners have heard worse. My fee files it under alterations."
				],
				[
						"Noted, {name}. Brief as a chalk mark. Good."
				]
		],
		"goodbye": [
				[
						"Goodbye, {name}. Same person, whatever road. Health exactly as it is -- go keep it that way."
				],
				[
						"Until next time, {name}. Favorite coat. The warm mirror is yours."
				],
				[
						"Go on, then, {name}. The banners will be here. Try to be here too."
				]
		],
		"events": [
				[
						"We keep the memorials, {name}. {memorial} is in the graveyard and in my ledger both. Some roads end downstairs."
				],
				[
						"{deaths} deaths, {name}. I count the coats never claimed. It keeps the needle honest."
				],
				[
						"Bosses beaten: the town's best is {townBosses}, {name}. Better stock, better spells -- and still a couple of gold to change roads."
				],
				[
						"Caravans come, shelves turn over, Lawrence and Holo argue in four currencies. The town provides, {name}."
				],
				[
						"Lamp has been given {lampGifts} coins over the years, {name}. He was a bard, is a bard. Some coats fit forever."
				],
				[
						"My opinion of you stands at {opinionLabel}, {name}. It moves the fee a little, same as everyone's prices."
				],
				[
						"{deadNpc} is gone, {name}. The town is smaller for it. Services end; memory does not."
				],
				[
						"Quiet times, {name}. Banners still, mirrors kind, dungeon waiting. A retrainer could ask for no better report."
				]
		],
		"cond": [
				[
						"No bosses yet, {name}. The deep floors wait. Pick the road you will walk down there."
				],
				[
						"You are hurt, {name}. Mousey, then rest. I will not touch your health -- that is the whole intention."
				],
				[
						"No healing potions, {name}? Rose stocks them; the duo undercuts her on market days. Not dying is your department."
				],
				[
						"That gear, {name}, in that class. One of them is wrong. I can fix exactly one of those."
				],
				[
						"Seasoned, {name}. The deep floors know your name. Make sure your road still fits the person carrying it."
				]
		],
		"others": {
				"Rose": "Rose? Finite shelves, exact memory. She thinks retraining steals customers, {name}; I send her everyone whose new class needs gear. We compete politely.",
				"Elior": "Elior counts coin exactly, {name}. He has audited my fee twice. A couple of gold, both times. He approves, in his way.",
				"Erika": "Erika keeps the inn and an oath, {name}. Paladin first. If anyone's road fits them perfectly, it is hers.",
				"Ali": "Ali sells spells and now sets weapons alight with elements, {name}. Magic past +3 is her department. We stay out of each other's smoke.",
				"Mousey": "Mousey patches people up, {name}. She touches health; I never do. Between us, a person can be mended and re-threaded. Order matters.",
				"Lamp": "Lamp was a bard and is a bard, {name}. Some people need a new road. Lamp needs a coin and a listener. True things, both.",
				"Skye": "Skye recovers what the dead carried, {name}, names spelled right. They do the stairs so the rest of us do not have to.",
				"Liefling": "Mayor Liefling can move the whole town free under the same name, {name}. My shop landed somewhere new once. The banners did not move an inch relative to each other. I checked.",
				"Ben": "Ben refines steel to +3, {name}, and Lugnut supervises. He complains about Lawrence and Holo's prices the way I complain about nothing. Out loud, and often.",
				"Lawrence": "Lawrence quotes in Lumione and Limar and undercuts Rose for sport, {name}. He/him, all patter. Holo decides the actual price.",
				"Holo": "Holo keeps the duo's books in Trenni and Trie, {name}. She/her, last word on every price. Rose and Ben complain; she smiles and counts.",
				"Wickhin": "Me? Wickhin, they/them. Banners, needle, ledger. Ask about retraining if you want the sermon, {name}."
		}
},
		Lawrence: {
		"greet": [
				[
						"{name}! Lawrence, he/him. Cheap goods, finer than Rose's shelves this week, quoted in Lumione and Limar. Holo keeps the books; I keep the patter."
				],
				[
						"{name}. New face! {lastDeath} owed the road money, probably. You, I sell to cheap. Market day rules."
				],
				[
						"{name}. Back again! The stalls missed you. Rose did not, but that is her whole personality now."
				],
				[
						"{name}, again. Practically a local. Locals get the good prices and the better stories."
				],
				[
						"{name}! Favorite customer. Holo, write that down. In Trie, so it is official."
				],
				[
						"{name}. For you, the Lumione rate got worse. Funny how markets move after certain incidents."
				],
				[
						"{name}. Buy, sell, or move along. Hands visible; Holo counts in four currencies."
				],
				[
						"{name}. One wrong move and Holo closes the book on you. Speak, then shop."
				]
		],
		"react": [
				[
						"A fallen paladin, {name}. We sell to everyone. The road does not judge; it just charges."
				],
				[
						"You are hurt, {name}. Mousey first, market after. Bleeding on the goods is bad for business."
				],
				[
						"That gear, {name}. We have better, cheaper, today only -- well, every couple of days only."
				],
				[
						"Fine equipment, {name}. Someone sold you that properly. Was it us? It should have been us."
				],
				[
						"Seasoned delver, {name}. Deep floors need deep stock. Ours runs a tier above Rose's. Ask her. She loves that."
				],
				[
						"New to delving, {name}? Buy cheap, sell dear, come back up. Dead customers are terrible for repeat business."
				],
				[
						"A fellow talker, {name}. Merchant is a life, not a class -- but you have the gift. Holo, note the gift."
				],
				[
						"Kin, of a sort, {name}. Humans built these stalls. Well. This human did. Holo supervised."
				],
				[
						"The town watches you carefully, {name}. We watch the till. Give us both reasons to relax."
				]
		],
		"topic": [
				[
						"Lawrence, market trader, he/him. Half of a duo: I talk, Holo decides. We arrive every couple of days with goods Rose cannot match and prices Ben will not forgive."
				,
						"Lawrence, he/him, market trader. I talk, Holo decides, the road provides. Every couple of days we open the stalls, {name}.",
						"I have sold in four currencies and been cheated in six, {name}. Lumione, Limar, Trenni, Trie -- I quote them all and take local coin.",
						"Holo keeps the books, {name}. I keep the patter. Between us the duo has never once agreed on which is harder.",
						"Merchant is a life, {name}, not a class Wickhin can hand you. I was apprenticed to a cart and graduated to a stall.",
						"Rose calls me a peddler like it is an insult, {name}. Peddlers arrive. That is the whole advantage, and it is enough."
				],
				[
						"Services, {name}: cheap goods every couple of days, including stock a tier above Rose's shelves, at seventy percent of catalog. I quote in Lumione and Limar; Holo counts in Trenni and Trie; your coin settles it.",
						"We buy pack goods too, fair fraction, no board work. Quest items have paperwork and we do not touch paperwork."
				,
						"Cheap goods, higher tier than Rose's shelves, every couple of days, {name}. Finite stock -- the road deals, then the road leaves.",
						"Prices in local coin, quoted in Lumione or Limar for flavor, {name}. Holo does the arithmetic; I do the smiling.",
						"We buy pack goods too, {name}, at the standard fraction. Board work refused -- paperwork, you understand.",
						"Sell to Holo for the opinion, buy from me for the stories, {name}. The till is shared; the credit is negotiable.",
						"If the stalls are shuttered, try tomorrow, {name}. Every couple of days means exactly that, give or take a caravan."
				],
				[
						"Gossip, {name}? Rose complains, Ben complains louder, and the town buys cheap. That is not a scandal, that is a market.",
						"Wickhin sends us everyone whose new class needs gear. Rose sends us everyone whose purse is light. Neither admits it."
				,
						"Rose complains we undercut her, {name}. She is right, and her shelves are still there when we leave. Both things can be true.",
						"Ben says our iron snaps. Our iron has never met Ben, {name}, but it has heard the rumors and stands straighter.",
						"Wickhin could re-thread me into a wizard, {name}. Holo says the hat would not fit the ledger. She is probably right.",
						"Skye prices against us now, {name}. Market-aware, they call it. Flattering. Expensive for somebody, but flattering.",
						"The mayor lets us pitch the stalls because the town likes cheap potions, {name}. Democracy, with crates."
				],
				[
						"The dungeon gives up gear, {name}, and we buy what survives. Go down cheap, come up rich, sell to us. That is the whole road."
				,
						"Delvers sell us the strangest things, {name}. We resell most of it two towns over. The dungeon is a supply chain with teeth.",
						"Buy the potion before the boss, {name}, not after. After is Skye's department and Skye charges for the lesson.",
						"Higher-tier goods on our stalls are not a promise the dungeon is safe, {name}. They are a promise it is profitable.",
						"If you meet a merchant down there, {name}, be polite. Cousins of the road, all of us. Their markup has a reason: stairs.",
						"Dead ends, boss, exit -- in that order, {name}. And a torch. Always a torch. We sell torches."
				]
		],
		"deeper": [
				[
						"Deeper, {name}? The road provides what the town cannot: stock a tier up, prices a step down, and stories in four currencies."
				],
				[
						"Our prices are seventy percent of catalog because our overhead is a cart and our rent is gossip, {name}."
				],
				[
						"Gossip: Rose's shutters rattle when we open. Ben's hammer stops. Then both of them send us customers. The town runs on it."
				],
				[
						"The dungeon gives up gear, {name}, and we buy it fair. Bring us what survives; Holo counts, I compliment your taste."
				],
				[
						"About the others: ask by name. I have a price opinion on every one of them. Holo has the actual opinion."
				],
				[
						"Events: deaths, bosses, caravans. We hear it all at the stalls, {name}, usually before the mayor does."
				]
		],
		"tone": [
				[
						"Kindly said, {name}. Holo, write that down. In Limar."
				],
				[
						"Rude, {name}. The stalls have heard worse. Prices file it under weather."
				],
				[
						"Noted, {name}. Brief. Holo approves of brief."
				]
		],
		"goodbye": [
				[
						"Goodbye, {name}. Tell Rose about our prices. She loves hearing it."
				],
				[
						"Until next market day, {name}. Favorite customer. Holo has it in the book."
				],
				[
						"Go on, then, {name}. The stalls will be back in a couple of days. Be here too."
				]
		],
		"events": [
				[
						"We keep no memorials, {name}, but we hear the names. {memorial} is in the graveyard and in the market talk both."
				],
				[
						"{deaths} deaths, {name}. The road counts differently, but it counts."
				],
				[
						"Bosses beaten: town's best is {townBosses}, {name}. Rose stocks better for it. We stock better than that."
				],
				[
						"Caravans, restocks, market days -- the town provides, {name}, and we undercut the providing."
				],
				[
						"Lamp has been given {lampGifts} coins, {name}. We give him the dented fruit. He sings. Fair trade."
				],
				[
						"Our opinion of you stands at {opinionLabel}, {name}. It moves prices, same as everyone's."
				],
				[
						"{deadNpc} is gone, {name}. The market is smaller for it. Even Rose noticed."
				],
				[
						"Quiet times, {name}. Stalls full, road kind, dungeon waiting. A trader could ask for no better report."
				]
		],
		"cond": [
				[
						"No bosses yet, {name}. Buy cheap now; the deep floors charge more."
				],
				[
						"You are hurt, {name}. Mousey first. Then potions -- ours are cheaper."
				],
				[
						"No healing potions, {name}? We stock them under Rose's price. Market day rules."
				],
				[
						"That gear, {name}. Our stalls first, dungeon after. Trader's advice, free with the patter."
				],
				[
						"Seasoned, {name}. The deep floors know your name. Our top shelf knows it too."
				]
		],
		"others": {
				"Rose": "Rose? Finite shelves, exact prices, and a grudge against our stalls you could set a watch by, {name}. She complains every market day. Then her customers come to us. Best merchant I ever undercut.",
				"Elior": "Elior counts coin exactly, {name}, and has opinions about Lumione. All of them wrong, all of them confident. Trust him with money anyway.",
				"Erika": "Erika keeps the inn and an oath, {name}. She buys our fruit for the stew and pretends not to. Paladin first, customer second.",
				"Ali": "Ali sells spells and enchants weapons with elements now, {name}. Fire, frost, storm, acid. We sell the blade; she sells the weather.",
				"Mousey": "Mousey patches people and sells a second chance for a hundred gold donation, {name}. Once per character. Even we cannot undercut a blessing.",
				"Lamp": "Lamp sings for dented fruit, {name}. True things in the songs, too. The road respects Lamp.",
				"Skye": "Skye recovers the dead's gear and prices it by the whole market now, {name}. Cheaper than new when we stock it. We taught them that. Probably.",
				"Liefling": "Mayor Liefling lets us pitch the stalls and moves the town when he pleases, {name}. Our spot moves with it. The book notes the rent: gossip.",
				"Ben": "Ben? Honest iron, honest prices, and a complaint about ours every market day, {name}. He buys metal at sixty percent. We sell gear at seventy. The arithmetic offends him personally. Lugnut is neutral.",
				"Holo": "Holo keeps the books, the good stock, and the last word, {name}. She/her. I talk; she decides. Best arrangement on the road.",
				"Wickhin": "Wickhin re-threads lives for a couple of gold, {name}, health untouched. They/them. Even we cannot sell a new class. We checked.",
				"Lawrence": "Me? Lawrence, he/him. Stalls, patter, Lumione. Ask about the goods if you want the sermon, {name}."
		}
},
		Holo: {
		"greet": [
				[
						"{name}. Holo, she/her. I keep the duo's books, the good stock, and the last word on price -- counted in Trenni and Trie, paid in your coin."
				],
				[
						"{name}. New face. I knew {lastDeath}'s purse better than their face. Yours I will learn honestly: cheap goods, fair counting."
				],
				[
						"{name}. Back again. The book has your page. Lawrence has the patter; I have the prices."
				],
				[
						"{name}, again. Regulars get the good stock first. The book insists."
				],
				[
						"{name}. Favorite customer -- it is written down, in Trie, so it is official."
				],
				[
						"{name}. Your Trenni rate is poor today. Earn a better one."
				],
				[
						"{name}. Buy, sell, or move along. The ledger has a column for trouble."
				],
				[
						"{name}. One wrong move and the book closes on you. Speak, then shop."
				]
		],
		"react": [
				[
						"A fallen paladin, {name}. We sell to everyone. The book does not judge; it balances."
				],
				[
						"You are hurt, {name}. Mousey first, market after. Blood on the goods is a write-off."
				],
				[
						"That gear, {name}. Ours is better and cheaper. The book can prove both."
				],
				[
						"Fine equipment, {name}. Someone counted that sale properly. It should have been us."
				],
				[
						"Seasoned delver, {name}. Our stock runs a tier above Rose's. She complains. The book records the complaint and the sales."
				],
				[
						"New to delving, {name}? Buy cheap, come back up. Dead customers do not repeat."
				],
				[
						"A fellow counter, {name}. Merchant is a life, not a class -- but you have the eye. Noted."
				],
				[
						"Kin, of a sort, {name}. Half-elves keep books the way others keep grudges: exactly."
				],
				[
						"The town watches you carefully, {name}. I watch the ledger. Give us both reasons to relax."
				]
		],
		"topic": [
				[
						"Holo, market trader, she/her. Half of a duo: Lawrence talks, I decide. Every couple of days we open the stalls with goods Rose cannot match."
				,
						"Holo, she/her, market trader. Lawrence talks, I decide, the ledger remembers. Every couple of days, {name}.",
						"Half-elf, half of a duo, whole of the arithmetic, {name}. Lumione, Limar, Trenni, Trie -- I count them all without blinking.",
						"Lawrence calls it patter, {name}. I call it overhead. The stalls open anyway, cheap and finite.",
						"Merchant is a life, not a class, {name}. Wickhin refuses it for good reason: you cannot re-thread a ledger into a person.",
						"Rose thinks we are a weather event, {name}. We are a schedule. Every couple of days, whether she complains or not."
				],
				[
						"Services, {name}: cheap goods every couple of days, a tier above Rose's shelves, seventy percent of catalog. Lawrence quotes Lumione and Limar; I count Trenni and Trie; your coin settles it.",
						"We buy pack goods at a fair fraction. No quest items -- board work has paperwork."
				,
						"Seventy percent of catalog, opinion permitting, {name}. Higher-tier goods included. When it is gone, it is gone until the road deals again.",
						"We buy at the standard fraction, {name}. Quest items refused. Foreign coin quoted, local coin taken, change attempted.",
						"Buy from Lawrence for the opinion, sell to me for the books, {name}. Or either. The till does not care; I do.",
						"Shuttered means tomorrow, {name}. Every couple of days is a promise the road keeps better than most people.",
						"Skye undercuts us when we stock a thing, {name}. Market-aware pricing. I respect it and price accordingly."
				],
				[
						"Gossip, {name}? Rose complains, Ben complains louder, and the town buys cheap. That is a market, not a scandal.",
						"Wickhin sends us new-class customers; Rose sends us light purses. Neither admits it. The book knows."
				,
						"Ben complains our goods undercut his forge, {name}. His rack is always in stock; ours is a rumor with crates. Different trades.",
						"Rose's shelves turn over every few days now, {name}. Caravans, not corpses. She still glares at our stalls. Tradition.",
						"Wickhin keeps health exactly as it is, {name}. I keep prices exactly as written. Professionals recognize each other.",
						"Mousey's charm blessing is once per character, {name}. Ours is every couple of days. Different kinds of second chances.",
						"The mayor remembers everyone, {name}. I remember every price. Between us, this town cannot hide a thing."
				],
				[
						"The dungeon gives up gear, {name}. Go down cheap, come up rich, sell to us. That is the whole road."
				,
						"The dungeon pays in loot and charges in health, {name}. Stock up before the boss; the exit is through him.",
						"A merchant down there charges dungeon prices for dungeon reasons, {name}. Stairs, teeth, and no Rose to complain to.",
						"Sell the heavy stuff before you descend, {name}. Carrying capacity is a price too, and the boss collects.",
						"Potions, torches, rations -- boring goods, {name}, until the moment they are the whole story. We stock the story.",
						"If the road deals you a higher-tier blade cheap, {name}, take it. The dungeon will not offer the same courtesy."
				]
		],
		"deeper": [
				[
						"Deeper, {name}? The road provides stock a tier up and prices a step down. My job is making sure both survive Lawrence's patter."
				],
				[
						"Seventy percent of catalog, {name}, because our overhead is a cart and our rent is gossip. Opinion moves it, same as everywhere."
				],
				[
						"Gossip: Rose's shutters rattle, Ben's hammer stops, and then their customers arrive at our stalls. The town runs on it."
				],
				[
						"The dungeon gives up gear, {name}. We buy what survives, fair fraction, no board work. Paperwork is where profit goes to die."
				],
				[
						"About the others: ask by name. Lawrence has a story for each; I have the figures."
				],
				[
						"Events go in the book: deaths, bosses, caravans, market days. Nothing balances itself."
				]
		],
		"tone": [
				[
						"Kindly said, {name}. Noted, in Trie."
				],
				[
						"Rude, {name}. The book files it under weather. Prices may follow."
				],
				[
						"Noted, {name}. Brief. I approve of brief."
				]
		],
		"goodbye": [
				[
						"Goodbye, {name}. Counted and closed. Ben will complain about the price; he always does."
				],
				[
						"Until next market day, {name}. Favorite customer -- written down, official."
				],
				[
						"Go on, then, {name}. The stalls return in a couple of days. Be here too."
				]
		],
		"events": [
				[
						"The book keeps no memorials, {name}, but it keeps names. {memorial} is in the graveyard and in my margins both."
				],
				[
						"{deaths} deaths, {name}. The ledger counts differently, but it counts."
				],
				[
						"Bosses beaten: town's best is {townBosses}, {name}. Rose stocks better for it. We stock better than that."
				],
				[
						"Caravans, restocks, market days. The town provides, {name}; we undercut the providing."
				],
				[
						"Lamp has been given {lampGifts} coins, {name}. We give him dented fruit; he sings. Balanced."
				],
				[
						"Our opinion of you stands at {opinionLabel}, {name}. It moves prices, same as everyone's."
				],
				[
						"{deadNpc} is gone, {name}. The market is smaller for it. Even Rose noticed."
				],
				[
						"Quiet times, {name}. Stalls full, books balanced, dungeon waiting. A trader could ask for no better report."
				]
		],
		"cond": [
				[
						"No bosses yet, {name}. Buy cheap now; the deep floors charge more."
				],
				[
						"You are hurt, {name}. Mousey first. Then potions -- ours are cheaper."
				],
				[
						"No healing potions, {name}? We stock them under Rose's price."
				],
				[
						"That gear, {name}. Our stalls first, dungeon after. The book advises it."
				],
				[
						"Seasoned, {name}. The deep floors know your name. Our top shelf knows it too."
				]
		],
		"others": {
				"Rose": "Rose? Finite shelves, exact prices, and a complaint about our stalls every market day, {name}. She is the best merchant I ever undercut. The book says so.",
				"Elior": "Elior counts coin exactly and distrusts Trenni on principle, {name}. His arithmetic is sound; his exchange rate is fiction. Trust him with money anyway.",
				"Erika": "Erika keeps the inn and an oath, {name}. She buys our fruit for the stew. Paladin first, customer second, receipt always.",
				"Ali": "Ali sells spells and enchants weapons with elements, {name}. We sell the blade; she sells the weather. A fair division.",
				"Mousey": "Mousey sells a second chance for a hundred gold donation, once per character, {name}. Even we cannot undercut a blessing.",
				"Lamp": "Lamp sings for dented fruit, {name}. True things in the songs. The book respects Lamp.",
				"Skye": "Skye prices by the whole market now, {name}: cheaper than new when we stock it, gouging when nobody does. Sensible. I approve.",
				"Liefling": "Mayor Liefling pitches our stalls and moves the town when he pleases, {name}. Rent is gossip. The book balances it.",
				"Ben": "Ben? Honest iron, and a complaint about our prices every market day, {name}. He buys metal at sixty percent; we sell at seventy. The arithmetic offends him. Lugnut remains neutral, which I respect.",
				"Lawrence": "Lawrence talks, I decide, {name}. He/him, all patter, quotes in Lumione and Limar. Best arrangement on the road.",
				"Wickhin": "Wickhin re-threads lives for a couple of gold, health untouched, {name}. They/them. Even we cannot sell a new class. We checked. Twice.",
				"Holo": "Me? Holo, she/her. Books, stock, last word. Ask about prices if you want the figures, {name}."
		}
},
	};

	/** What town regulars say about the 0.6.0 arrivals. */
	private static readonly ABOUT_NEW: Record<string, string> = {
		Wickhin: "Wickhin? They re-thread lives for a couple of gold, {name} -- new class, shuffled gifts, health exactly as it was. They/them, banners all one height. I send them customers and pretend I do not.",
		Lawrence: "Lawrence and Holo, {name}. Every couple of days, cheap goods a tier above my shelves, quoting Lumione and Limar like that settles it. I complain because it works and because it is true: they undercut me.",
		Holo: "Holo keeps their books in Trenni and Trie and the last word on every price, {name}. She/her. Lawrence talks, she decides, and my shutters rattle. I complain. It changes nothing.",
	};
	/** Rose, specifically, on the duo -- she has opinions. */
	private static readonly ROSE_ON_DUO =
		"Lawrence and Holo? Cheap goods, higher tier than my shelves, foreign coin patter -- Lumione, Limar, Trenni, Trie -- and prices at seventy percent like rent is a rumor, {name}. I complain every market day. Ben complains louder. And still the town buys cheap, because of course it does. Mind you buy from me between their visits; my shelves are finite and honest.";


	private constructor() {
	}

	/** Menu label for a topic, in this NPC's service words. */
	static topicLabel(npc: TownNpc, topic: Topic): string {
		switch (topic) {
		case Topic.SELF:
			return "Ask about " + npc.name;
		case Topic.SERVICE:
			switch (npc) {
			case TownNpc.ROSE: return "Ask about stock and trade";
			case TownNpc.ELIOR: return "Ask about the bank and coins";
			case TownNpc.ERIKA: return "Ask about the inn and room";
			case TownNpc.ALI: return "Ask about spells and scrolls";
			case TownNpc.MOUSEY: return "Ask about healing";
			case TownNpc.LAMP: return "Ask about rumors and coins";
			case TownNpc.SKYE: return "Ask about recovery and buyback";
			case TownNpc.LIEFLING: return "Ask about the house, upgrades, and moving town";
			case TownNpc.BEN: return "Ask about the forge and refining";
			case TownNpc.WICKHIN: return "Ask about retraining and shuffling";
			case TownNpc.LAWRENCE: return "Ask about the market stalls";
			case TownNpc.HOLO: return "Ask about prices and the books";
			default: return "Ask about trade";
			}
		case Topic.GOSSIP:
			return "Ask about town gossip";
		case Topic.DUNGEON:
			return "Ask about dungeon rumors";
		case Topic.OTHERS:
			return "Ask about the others";
		case Topic.EVENTS:
			return "Ask about recent events";
		case Topic.SHEET:
			return "Look " + npc.name + " over (sheet)";
		case Topic.GOODBYE:
			return "Say goodbye";
		default:
			return "Ask";
		}
	}

	/** Typed command a topic button submits. */
	static topicCommand(topic: Topic): string {
		switch (topic) {
		case Topic.SELF: return "ask about yourself";
		case Topic.SERVICE: return "ask about trade";
		case Topic.GOSSIP: return "ask about gossip";
		case Topic.DUNGEON: return "ask about dungeon";
		case Topic.OTHERS: return "ask about others";
		case Topic.EVENTS: return "ask about recent events";
		case Topic.SHEET: return "sheet";
		case Topic.GOODBYE: return "goodbye";
		default: return "ask";
		}
	}

	/** The service command reachable from this conversation. */
	static serviceCommand(npc: TownNpc): string {
		switch (npc) {
		case TownNpc.ROSE: return "shop";
		case TownNpc.ELIOR: return "bank";
		case TownNpc.ERIKA: return "inn";
		case TownNpc.ALI: return "spells";
		case TownNpc.MOUSEY: return "church";
		case TownNpc.LAMP: return "give coin";
		case TownNpc.SKYE: return "buyback";
		case TownNpc.LIEFLING: return "mayor";
		case TownNpc.BEN: return "forge";
		case TownNpc.WICKHIN: return "retrain";
		case TownNpc.LAWRENCE: return "market";
		case TownNpc.HOLO: return "market";
		default: return "talk";
		}
	}

	/** Button label for the service shortcut. */
	static serviceLabel(npc: TownNpc): string {
		switch (npc) {
		case TownNpc.ROSE: return "Shop with Rose";
		case TownNpc.ELIOR: return "Use Elior's bank";
		case TownNpc.ERIKA: return "Use Erika's inn";
		case TownNpc.ALI: return "Browse Ali's spells";
		case TownNpc.MOUSEY: return "Get healed by Mousey";
		case TownNpc.LAMP: return "Give Lamp a coin";
		case TownNpc.SKYE: return "Browse Skye's blanket (buyback)";
		case TownNpc.LIEFLING: return "Mayor Liefling: house, upgrades, move town";
		case TownNpc.BEN: return "Ben's forge: buy, sell, refine gear";
		case TownNpc.WICKHIN: return "Wickhin: change class / shuffle abilities";
		case TownNpc.LAWRENCE: return "Lawrence + Holo: market stalls";
		case TownNpc.HOLO: return "Holo + Lawrence: market stalls";
		default: return "Trade";
		}
	}

	static greeting(npc: TownNpc, town: Town, character: Character,
			visits: number, knownFace: boolean): string {
		const opinion = town.opinion(npc);
		let category: number;
		if (opinion <= -50) {
			category = 7;
		} else if (opinion <= -20) {
			category = 6;
		} else if (opinion < 0) {
			category = 5;
		} else if (opinion >= 20) {
			category = 4;
		} else if (visits <= 1) {
			category = town.deaths > 0 && !knownFace ? 1 : 0;
		} else if (visits >= 4) {
			category = 3;
		} else {
			category = 2;
		}
		const mayor = npc === TownNpc.LIEFLING;
		const ben = npc === TownNpc.BEN;
		const compact = TownConversation.COMPACT[npc.name];
		let line = Dialogue.pick(compact !== undefined
			? compact.greet[category]
			: ben
				? TownConversation.BEN_GREET[category]
				: mayor
					? TownConversation.MAYOR_GREET[category]
					: TownConversation.GREET[npc.ordinal()][category]);
		const reaction = TownConversation.reactionCategory(npc, character);
		if (reaction >= 0) {
			line += " " + Dialogue.pick(compact !== undefined
				? compact.react[reaction]
				: ben
					? TownConversation.BEN_REACT[reaction]
					: mayor
						? TownConversation.MAYOR_REACT[reaction]
						: TownConversation.REACT[npc.ordinal()][reaction]);
		}
		return TownConversation.fill(line, npc, town, character, null);
	}

	private static reactionCategory(npc: TownNpc, character: Character): number {
		if (character.isFallenPaladin()) {
			return 0;
		}
		const hp = character.health.current;
		const max = Math.max(1, character.health.max);
		if (hp * 5 <= max * 3 || (npc === TownNpc.MOUSEY && hp < max)) {
			return 1;
		}
		if (TownConversation.poorGear(character)) {
			return 2;
		}
		if (character.level >= 5) {
			return 4;
		}
		if (TownConversation.classKin(npc, character.className())) {
			return 6;
		}
		if (TownConversation.raceKin(npc, character.race == null ? "" : character.race.name)) {
			return 7;
		}
		if (TownConversation.alignmentOf(character).includes("Evil")) {
			return 8;
		}
		if (character.level <= 1) {
			return 5;
		}
		const weapon = TownConversation.weaponName(character);
		if (weapon.includes("+1") || character.inventory.armor.length >= 2) {
			return 3;
		}
		return -1;
	}

	private static poorGear(character: Character): boolean {
		const cls = character.className();
		const unarmoredByTrade = cls === "Monk" || cls === "Wizard" || cls === "Sorcerer";
		return TownConversation.weaponName(character) === "bare hands"
			|| (character.inventory.armor.length === 0 && !unarmoredByTrade);
	}

	private static classKin(npc: TownNpc, className: string): boolean {
		if (npc === TownNpc.BEN) {
			return className === "Fighter" || className === "Barbarian"
				|| className === "Paladin";
		}
		if (npc === TownNpc.LIEFLING) {
			return className === npc.characterClass;
		}
		switch (npc) {
		case TownNpc.ROSE:
			return className === "Rogue" || className === "Ranger" || className === "Bard";
		case TownNpc.ELIOR:
			return className === "Fighter" || className === "Barbarian";
		case TownNpc.ERIKA:
			return className === "Paladin" || className === "Cleric";
		case TownNpc.ALI:
			return className === "Wizard" || className === "Sorcerer" || className === "Warlock";
		case TownNpc.MOUSEY:
			return className === "Cleric" || className === "Druid" || className === "Paladin";
		case TownNpc.LAMP:
			return className === "Bard" || className === "Rogue";
		case TownNpc.SKYE:
			return className === "Ranger" || className === "Rogue" || className === "Druid";
		case TownNpc.WICKHIN:
			return className === "Wizard" || className === "Sorcerer" || className === "Bard";
		case TownNpc.LAWRENCE:
		case TownNpc.HOLO:
			return className === "Rogue" || className === "Bard";
		default:
			return false;
		}
	}

	private static raceKin(npc: TownNpc, race: string): boolean {
		if (npc === TownNpc.BEN) {
			return race === "Human" || race === "Dwarf";
		}
		if (npc === TownNpc.LIEFLING) {
			return race === npc.race;
		}
		switch (npc) {
		case TownNpc.ROSE:
			return race === "Half-Elf" || race === "Elf" || race === "Human";
		case TownNpc.ELIOR:
			return race === "Dwarf";
		case TownNpc.ERIKA:
		case TownNpc.LAMP:
			return race === "Human";
		case TownNpc.ALI:
			return race === "Elf" || race === "Half-Elf";
		case TownNpc.MOUSEY:
			return race === "Halfling" || race === "Gnome";
		case TownNpc.SKYE:
			return race === "Half-Elf" || race === "Elf" || race === "Human";
		case TownNpc.WICKHIN:
			return race === "Tiefling";
		case TownNpc.LAWRENCE:
			return race === "Human";
		case TownNpc.HOLO:
			return race === "Half-Elf" || race === "Elf";
		default:
			return false;
		}
	}

	static topicLine(npc: TownNpc, topic: Topic, town: Town,
			character: Character, other: TownNpc | null): string {
		if (npc === TownNpc.LIEFLING) {
			return TownConversation.mayorTopicLine(topic, town, character, other);
		}
		if (npc === TownNpc.BEN) {
			return TownConversation.benTopicLine(topic, town, character, other);
		}
		if (TownConversation.COMPACT[npc.name] !== undefined) {
			return TownConversation.compactTopicLine(npc, topic, town,
				character, other);
		}
		const index = npc.ordinal();
		let line: string;
		switch (topic) {
		case Topic.SELF:
		case Topic.SERVICE:
		case Topic.GOSSIP:
			line = Dialogue.pick(TownConversation.TOPIC[index][topic.ordinal()]);
			break;
		case Topic.DUNGEON:
			line = Dialogue.pick(TownConversation.TOPIC[index][3]);
			line += " " + Dialogue.pick(TownConversation.COND[index][
				TownConversation.condCategory(npc, town, character)]);
			break;
		case Topic.OTHERS: {
			let chosen = other;
			if (chosen === null || chosen === npc) {
				const candidates = TownNpc.values().filter((c) => c !== npc);
				chosen = candidates[Rng.nextInt(candidates.length)];
			}
			line = chosen === TownNpc.LIEFLING
				? "Mayor Liefling? He sells the house plot, arranges upgrades, and can move the whole town for free under the same name. He remembers everyone, {name}. Everyone."
				: chosen === TownNpc.BEN
					? TownConversation.ABOUT_BEN[index]
					: TownConversation.COMPACT[chosen.name] !== undefined
						? (npc === TownNpc.ROSE
								&& chosen !== TownNpc.WICKHIN
								? TownConversation.ROSE_ON_DUO
								: TownConversation.ABOUT_NEW[chosen.name])
						: Dialogue.pick(TownConversation.OTHERS[index][chosen.ordinal()]);
			return TownConversation.fill(line, npc, town, character, chosen);
		}
		case Topic.EVENTS: {
			const applicable: number[] = [];
			if (town.newestMemorial() !== null) applicable.push(0);
			if (town.deaths > 0) applicable.push(1);
			if (town.townBossesBeaten > 0 || character.bossesBeaten > 0) applicable.push(2);
			if (town.shipmentsDelivered > 1 || town.aliShipmentsDelivered > 1) applicable.push(3);
			if (town.lampGifts > 0) applicable.push(4);
			if (town.opinion(npc) !== 0) applicable.push(5);
			if (TownConversation.deadNpcName(npc, town) !== null) applicable.push(6);
			if (applicable.length === 0) applicable.push(7);
			const category = applicable[Rng.nextInt(applicable.length)];
			line = Dialogue.pick(TownConversation.EVENTS[index][category]);
			break;
		}
		default:
			line = Dialogue.pick(TownConversation.TOPIC[index][0]);
			break;
		}
		return TownConversation.fill(line, npc, town, character, other);
	}

	private static condCategory(npc: TownNpc, town: Town, character: Character): number {
		if (character.health.current < character.health.max) {
			return 1;
		}
		if (TownConversation.poorGear(character)) {
			return 3;
		}
		if (TownConversation.healingPotions(character) === 0) {
			return 2;
		}
		if (town.townBossesBeaten < 3) {
			return 0;
		}
		return 4;
	}

	private static healingPotions(character: Character): number {
		let count = 0;
		for (const item of character.inventory.items) {
			if (item.name.includes("Potion of Healing")) {
				count++;
			}
		}
		return count;
	}


	private static mayorTopicLine(topic: Topic, town: Town,
		character: Character, other: TownNpc | null): string {
		const npc = TownNpc.LIEFLING;
		let line: string;
		switch (topic) {
		case Topic.SELF:
		case Topic.SERVICE:
		case Topic.GOSSIP:
			line = Dialogue.pick(TownConversation.MAYOR_TOPIC[topic.ordinal()]);
			break;
		case Topic.DUNGEON:
			line = Dialogue.pick(TownConversation.MAYOR_TOPIC[3]);
			line += " " + Dialogue.pick(TownConversation.MAYOR_COND[
				TownConversation.condCategory(npc, town, character)]);
			break;
		case Topic.OTHERS: {
			let chosen = other;
			if (chosen === null || chosen === npc) {
				const candidates = TownNpc.values().filter((c) => c !== npc);
				chosen = candidates[Rng.nextInt(candidates.length)];
			}
			line = chosen === TownNpc.BEN
				? TownConversation.MAYOR_ABOUT_BEN
				: Dialogue.pick(TownConversation.MAYOR_OTHERS);
			return TownConversation.fill(line, npc, town, character, chosen);
		}
		case Topic.EVENTS: {
			const applicable: number[] = [];
			if (town.newestMemorial() !== null) applicable.push(0);
			if (town.deaths > 0) applicable.push(1);
			if (town.townBossesBeaten > 0 || character.bossesBeaten > 0) applicable.push(2);
			if (town.shipmentsDelivered > 1 || town.aliShipmentsDelivered > 1) applicable.push(3);
			if (town.lampGifts > 0) applicable.push(4);
			if (town.opinion(npc) !== 0) applicable.push(5);
			if (TownConversation.deadNpcName(npc, town) !== null) applicable.push(6);
			if (applicable.length === 0) applicable.push(7);
			const category = applicable[Rng.nextInt(applicable.length)];
			line = Dialogue.pick(TownConversation.MAYOR_EVENTS[category]);
			break;
		}
		default:
			line = Dialogue.pick(TownConversation.MAYOR_TOPIC[0]);
			break;
		}
		return TownConversation.fill(line, npc, town, character, other);
	}

	private static benTopicLine(topic: Topic, town: Town,
			character: Character, other: TownNpc | null): string {
		const npc = TownNpc.BEN;
		let line: string;
		switch (topic) {
		case Topic.SELF:
		case Topic.SERVICE:
		case Topic.GOSSIP:
			line = Dialogue.pick(TownConversation.BEN_TOPIC[topic.ordinal()]);
			break;
		case Topic.DUNGEON:
			line = Dialogue.pick(TownConversation.BEN_TOPIC[3]);
			line += " " + Dialogue.pick(TownConversation.BEN_COND[
				TownConversation.condCategory(npc, town, character)]);
			break;
		case Topic.OTHERS: {
			let chosen = other;
			if (chosen === null || chosen === npc) {
				const candidates = TownNpc.values().filter((c) => c !== npc);
				chosen = candidates[Rng.nextInt(candidates.length)];
			}
			line = Dialogue.pick(
				TownConversation.BEN_OTHERS[chosen.ordinal()]);
			return TownConversation.fill(line, npc, town, character, chosen);
		}
		case Topic.EVENTS: {
			const applicable: number[] = [];
			if (town.newestMemorial() !== null) applicable.push(0);
			if (town.deaths > 0) applicable.push(1);
			if (town.townBossesBeaten > 0 || character.bossesBeaten > 0) applicable.push(2);
			if (town.shipmentsDelivered > 1 || town.aliShipmentsDelivered > 1) applicable.push(3);
			if (town.lampGifts > 0) applicable.push(4);
			if (town.opinion(npc) !== 0) applicable.push(5);
			if (TownConversation.deadNpcName(npc, town) !== null) applicable.push(6);
			if (applicable.length === 0) applicable.push(7);
			const category = applicable[Rng.nextInt(applicable.length)];
			line = Dialogue.pick(TownConversation.BEN_EVENTS[category]);
			break;
		}
		default:
			line = Dialogue.pick(TownConversation.BEN_TOPIC[0]);
			break;
		}
		return TownConversation.fill(line, npc, town, character, other);
	}

	private static compactTopicLine(npc: TownNpc, topic: Topic,
			town: Town, character: Character, other: TownNpc | null): string {
		const compact = TownConversation.COMPACT[npc.name];
		let line: string;
		switch (topic) {
		case Topic.SELF:
		case Topic.SERVICE:
		case Topic.GOSSIP:
			line = Dialogue.pick(compact.topic[topic.ordinal()]);
			break;
		case Topic.DUNGEON:
			line = Dialogue.pick(compact.topic[3]);
			line += " " + Dialogue.pick(compact.cond[
				TownConversation.condCategory(npc, town, character)]);
			break;
		case Topic.OTHERS: {
			let chosen = other;
			if (chosen === null || chosen === npc) {
				const candidates = TownNpc.values().filter((c) => c !== npc);
				chosen = candidates[Rng.nextInt(candidates.length)];
			}
			line = compact.others[chosen.name]
				?? "{other}? The town keeps them, {name}, and they keep the town.";
			return TownConversation.fill(line, npc, town, character, chosen);
		}
		case Topic.EVENTS: {
			const applicable: number[] = [];
			if (town.newestMemorial() !== null) applicable.push(0);
			if (town.deaths > 0) applicable.push(1);
			if (town.townBossesBeaten > 0 || character.bossesBeaten > 0) applicable.push(2);
			if (town.shipmentsDelivered > 1 || town.aliShipmentsDelivered > 1) applicable.push(3);
			if (town.lampGifts > 0) applicable.push(4);
			if (town.opinion(npc) !== 0) applicable.push(5);
			if (TownConversation.deadNpcName(npc, town) !== null) applicable.push(6);
			if (applicable.length === 0) applicable.push(7);
			const category = applicable[Rng.nextInt(applicable.length)];
			line = Dialogue.pick(compact.events[category]);
			break;
		}
		default:
			line = Dialogue.pick(compact.topic[0]);
			break;
		}
		return TownConversation.fill(line, npc, town, character, other);
	}

	static deeperLine(npc: TownNpc, topic: Topic, town: Town, character: Character): string {
		const topicIndex = Math.max(0, Math.min(5, topic.ordinal()));
		const compact = TownConversation.COMPACT[npc.name];
		return TownConversation.fill(
			Dialogue.pick(compact !== undefined
				? compact.deeper[topicIndex]
				: npc === TownNpc.BEN
					? TownConversation.BEN_DEEPER[topicIndex]
				: npc === TownNpc.LIEFLING
					? TownConversation.MAYOR_DEEPER[topicIndex]
					: TownConversation.DEEPER[npc.ordinal()][topicIndex]),
			npc, town, character, null);
	}

	static toneLine(npc: TownNpc, tone: Tone, town: Town, character: Character): string {
		const toneIndex = tone === Tone.KIND ? 0 : tone === Tone.RUDE ? 1 : 2;
		const compact = TownConversation.COMPACT[npc.name];
		return TownConversation.fill(
			Dialogue.pick(compact !== undefined
				? compact.tone[toneIndex]
				: npc === TownNpc.BEN
					? TownConversation.BEN_TONE[toneIndex]
				: npc === TownNpc.LIEFLING
					? TownConversation.MAYOR_TONE[toneIndex]
					: TownConversation.TONE[npc.ordinal()][toneIndex]),
			npc, town, character, null);
	}

	static goodbyeLine(npc: TownNpc, town: Town, character: Character): string {
		const opinion = town.opinion(npc);
		const category = opinion >= 20 ? 1 : opinion < 0 ? 2 : 0;
		const compact = TownConversation.COMPACT[npc.name];
		return TownConversation.fill(
			Dialogue.pick(compact !== undefined
				? compact.goodbye[category]
				: npc === TownNpc.BEN
					? TownConversation.BEN_GOODBYE[category]
				: npc === TownNpc.LIEFLING
					? TownConversation.MAYOR_GOODBYE[category]
					: TownConversation.GOODBYE[npc.ordinal()][category]),
			npc, town, character, null);
	}

	static variantCount(npc: TownNpc, topic: Topic): number {
		const compact = TownConversation.COMPACT[npc.name];
		if (compact !== undefined) {
			switch (topic) {
			case Topic.SELF:
			case Topic.SERVICE:
			case Topic.GOSSIP:
			case Topic.DUNGEON:
				return compact.topic[topic.ordinal()].length;
			case Topic.OTHERS:
				return 1;
			case Topic.EVENTS:
				return compact.events[7].length;
			default:
				return 0;
			}
		}
		if (npc === TownNpc.BEN) {
			switch (topic) {
			case Topic.SELF:
			case Topic.SERVICE:
			case Topic.GOSSIP:
			case Topic.DUNGEON:
				return TownConversation.BEN_TOPIC[topic.ordinal()].length;
			case Topic.OTHERS:
				return TownConversation.BEN_OTHERS[0].length;
			case Topic.EVENTS:
				return TownConversation.BEN_EVENTS[7].length;
			default:
				return 0;
			}
		}
		if (npc === TownNpc.LIEFLING) {
			switch (topic) {
			case Topic.SELF:
			case Topic.SERVICE:
			case Topic.GOSSIP:
			case Topic.DUNGEON:
				return TownConversation.MAYOR_TOPIC[topic.ordinal()].length;
			case Topic.OTHERS:
				return TownConversation.MAYOR_OTHERS.length;
			case Topic.EVENTS:
				return TownConversation.MAYOR_EVENTS[7].length;
			default:
				return 0;
			}
		}
		const index = npc.ordinal();
		switch (topic) {
		case Topic.SELF:
		case Topic.SERVICE:
		case Topic.GOSSIP:
		case Topic.DUNGEON:
			return TownConversation.TOPIC[index][topic.ordinal()].length;
		case Topic.OTHERS:
			return TownConversation.OTHERS[index][(index + 1) % TownConversation.OTHERS[index].length].length;
		case Topic.EVENTS:
			return TownConversation.EVENTS[index][7].length;
		default:
			return 0;
		}
	}

	private static weaponName(character: Character): string {
		const name = character.inventory.main_hand == null ? ""
			: character.inventory.main_hand.name;
		return name === "" ? "bare hands" : name;
	}

	private static alignmentOf(character: Character): string {
		if (character.character_class == null
				|| character.character_class.getAlignment() == null) {
			return "unaligned";
		}
		return character.character_class.getAlignment()!.name;
	}

	private static deadNpcName(npc: TownNpc, town: Town): string | null {
		for (const candidate of TownNpc.values()) {
			if (candidate !== npc && !town.alive(candidate)) {
				return candidate.name;
			}
		}
		return null;
	}

	private static fill(line: string, npc: TownNpc, town: Town,
			character: Character, other: TownNpc | null): string {
		const memorial = town.newestMemorial() === null
			? (town.lastDeathName === "" ? "the old stones" : town.lastDeathName)
			: town.newestMemorial()!.name;
		const dead = TownConversation.deadNpcName(npc, town);
		const values: Record<string, string> = {
			"{name}": character.name,
			"{town}": town.name,
			"{lastDeath}": town.lastDeathName === "" ? "the last one" : town.lastDeathName,
			"{lastCharacter}": town.lastCharacterName === "" ? "the last guest" : town.lastCharacterName,
			"{race}": character.race == null ? "traveler" : character.race.name,
			"{class}": character.className() === "" ? "adventurer" : character.className(),
			"{alignment}": TownConversation.alignmentOf(character),
			"{level}": String(character.level),
			"{hp}": String(character.health.current),
			"{maxHp}": String(character.health.max),
			"{weapon}": TownConversation.weaponName(character),
			"{bosses}": String(character.bossesBeaten),
			"{townBosses}": String(town.townBossesBeaten),
			"{shipments}": String(town.shipmentsDelivered),
			"{lampGifts}": String(town.lampGifts),
			"{deaths}": String(town.deaths),
			"{memorial}": memorial,
			"{deadNpc}": dead === null ? "no one" : dead,
			"{opinionLabel}": Town.opinionLabel(town.opinion(npc)),
			"{other}": other === null ? "them" : other.name,
			"{deepest}": String(character.deepestFloor),
		};
		let out = line;
		for (const [key, value] of Object.entries(values)) {
			out = out.split(key).join(value);
		}
		return out;
	}

	static npcNames(): string[] {
		return TownNpc.values().map((npc) => npc.name);
	}

	static byName(name: string): TownNpc | null {
		for (const npc of TownNpc.values()) {
			if (npc.name.toLowerCase() === (name ?? "").trim().toLowerCase()) {
				return npc;
			}
		}
		return null;
	}
}
