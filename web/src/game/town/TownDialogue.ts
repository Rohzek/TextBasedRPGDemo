import { Rng } from "../../util/Rng.js";
import type { Town } from "./Town.js";
import { TownNpc } from "./TownNpc.js";

/**
 * What Rose, Elior, and Erika say. Tongue-in-cheek fourth-wall
 * energy: they clearly know it's the same player behind every new
 * character -- they remember prior characters' deeds, deaths, and
 * debts -- but they NEVER reference the player directly. Every line
 * addresses the current character by the character's own name
 * ({name}), and prior characters are spoken of as other people
 * ({lastDeath}, {lastCharacter}).
 */

/** Java enum TownDialogue.Situation; declaration order is the ordinal. */
export class Situation {
  static readonly FIRST_MEET = new Situation(0, "FIRST_MEET");
  static readonly NEW_FACE_AFTER_DEATH = new Situation(1, "NEW_FACE_AFTER_DEATH");
  static readonly RETURNING = new Situation(2, "RETURNING");
  static readonly LOW_OPINION = new Situation(3, "LOW_OPINION");
  static readonly TALK = new Situation(4, "TALK");
  static readonly CAUGHT_STEALING = new Situation(5, "CAUGHT_STEALING");
  static readonly DEFUSED = new Situation(6, "DEFUSED");
  static readonly TRANSACTION = new Situation(7, "TRANSACTION");
  static readonly DEAD_PLACE = new Situation(8, "DEAD_PLACE");
  static readonly FALLEN_PALADIN = new Situation(9, "FALLEN_PALADIN");

  private static readonly VALUES: Situation[] = [
    Situation.FIRST_MEET, Situation.NEW_FACE_AFTER_DEATH, Situation.RETURNING,
    Situation.LOW_OPINION, Situation.TALK, Situation.CAUGHT_STEALING,
    Situation.DEFUSED, Situation.TRANSACTION, Situation.DEAD_PLACE,
    Situation.FALLEN_PALADIN,
  ];

  static values(): Situation[] {
    return [...Situation.VALUES];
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

export class TownDialogue {
  // Re-exported so Java's TownDialogue.Situation spelling works.
  static readonly Situation = Situation;

  private static readonly LINES: string[][][] = [
    // ROSE
    [
      // FIRST_MEET
      ["\"New face. {name}, is it? I'm Rose. Everything on the shelves is everything "
        + "there is, so if you want it, buy it before someone braver does.\"",
        "\"{name}. Hmm. You have the look of someone about to spend a starting purse. "
        + "I'm Rose. Daggers are that way, regrets are free.\""],
      // NEW_FACE_AFTER_DEATH
      ["\"Well. {name}. Funny -- {lastDeath} had exactly your taste in starting "
        + "equipment. And your timing. Shame about {lastDeath}.\"",
        "\"Another new face. {name}, was it? I sold {lastDeath} a perfectly good "
        + "breastplate once. It's down there now. Everything of {lastDeath}'s is.\"",
        "\"{name}. Right. I'll just... update the ledger. Same handwriting, somehow. "
        + "What are you buying this time?\""],
      // RETURNING
      ["\"{name}. Still alive, then. The shelves missed you. Well, the empty spots did.\"",
        "\"Back again, {name}? Buy something sharp. The dungeon's been asking about you.\""],
      // LOW_OPINION
      ["\"{name}. Prices went up. Funny how that happens after certain... incidents.\"",
        "\"Oh, it's you, {name}. Everything costs extra now. Consider it a character tax.\""],
      // TALK
      ["\"Stock's finite, {name}. One longsword in the world, far as my shelves know, "
        + "and when it's gone it's gone unless someone sells me another.\"",
        "\"Electrum? Half a gold, five silver. Elior will break coins for you if "
        + "you're carrying a purse full of copper like a dragon with a budget.\"",
        "\"Fifty coins to the pound, {name}. Remember that when you're deciding "
        + "whether the loot is worth carrying home.\"",
        "\"Kill a boss and I'll order better stock. That's the deal. It's always "
        + "been the deal. For everyone.\""],
      // CAUGHT_STEALING
      ["\"Hands where I can see them, {name}! I count my stock. I count everything.\"",
        "\"Oh, {name}. {name}, {name}. That was a mistake with a price tag.\""],
      // DEFUSED
      ["\"Fine. FINE. Put it away, {name}. But everything costs more now. "
        + "That's the price of my forgiveness, and it's non-negotiable.\"",
        "\"...Alright, {name}. We never speak of this. My prices, however, will.\""],
      // TRANSACTION
      ["\"Pleasure doing business, {name}. Try to bring it back in one piece. "
        + "Both of you.\"",
        "\"There you go, {name}. Spend it well, die somewhere recoverable.\""],
      // DEAD_PLACE
      ["The shop stands empty, shelves picked over. Rose is gone, and the town "
        + "has no merchant anymore."],
      // FALLEN_PALADIN (only Erika has lines; unused for Rose)
      ["\"Fallen paladin, {name}? Erika's going to have opinions. Loud ones.\""],
    ],
    // ELIOR
    [
      ["\"{name}. I am Elior. I convert coin, and for five gold, once, I will keep "
        + "an account that outlives... well. That outlives most arrangements.\"",
        "\"Sit, {name}. Ten copper to the silver, ten silver to the gold, ten gold "
        + "to the platinum, twenty electrum to the platinum. I do not round. "
        + "I never round.\""],
      ["\"{name}. A new account holder, potentially. {lastDeath} never opened one. "
        + "Everything {lastDeath} carried is still down there, accruing nothing.\"",
        "\"Ah, {name}. The account, if there is one, remembers. Accounts are good "
        + "that way. People come and go; balances persist.\"",
        "\"{name}, is it. I shall not ask after {lastDeath}. The ledger already knows.\""],
      ["\"{name}. Your balance is exactly where you left it. I checked twice. "
        + "Habit.\"",
        "\"Back, {name}. Coin to convert, or coin to keep safe from your next "
        + "adventure?\""],
      ["\"{name}. Fees have been adjusted. Trust is a currency too, and yours "
        + "is... depreciated.\"",
        "\"I will still do business with you, {name}. I simply charge what the "
        + "risk is worth now.\""],
      ["\"Deposit what you cannot afford to lose, {name}. The dungeon is a poor "
        + "bank. It charges everything, eventually.\"",
        "\"Electrum is the honest coin, {name}. Half a gold. No one can pretend "
        + "not to know what it's worth.\"",
        "\"I convert without an account, {name}. Breaking a platinum into electrum "
        + "is a public service. Storing your fortune is the paid one.\"",
        "\"Fifty coins to the pound. A thousand copper is twenty pounds of regret, "
        + "{name}. Convert before you delve.\""],
      ["\"{name}. My hand was already on the ledger. And the mace. In that order, "
        + "barely.\"",
        "\"Theft, {name}? From a bank? The vault keeps accounts. So do I.\""],
      ["\"...Very well, {name}. The account stands. The fees, however, have "
        + "been revised upward. Permanently.\"",
        "\"Put the weapon away, {name}. We will call this a withdrawal of goodwill.\""],
      ["\"Recorded, {name}. Every coin accounted for. It is a pleasure.\"",
        "\"There, {name}. Exact change, exact record. As it should be.\""],
      ["The bank is dark, the vault door hanging open. Elior is gone, and there "
        + "is no one left to keep the town's money."],
      // FALLEN_PALADIN (only Erika has lines; unused for Elior)
      ["\"An oathbreaker, {name}. I keep accounts, not oaths. Erika keeps both.\""],
    ],
    // ERIKA
    [
      ["\"{name}! Come in, come in. I'm Erika. Two gold gets you the room upstairs "
        + "for as long as you're... around. Store what you can't carry. "
        + "It'll be here when you get back. If you get back.\"",
        "\"New guest! {name}, right? I keep a room for adventurers. Two gold, "
        + "your things stay safe even if you don't. Especially if you don't.\""],
      ["\"{name}. Hmm. You remind me of {lastDeath}. Same walk. Same way of "
        + "looking at the stairs. {lastDeath}'s things are still in the room, "
        + "you know. If you pay for it, they're... yours to sort through.\"",
        "\"Oh. {name}. I was just thinking about {lastDeath}. I do that a lot. "
        + "Room's two gold, same as always. Same as it was for {lastDeath}.\"",
        "\"Welcome back-- I mean, welcome, {name}. Sorry. You all blur together "
        + "after a while. No offense. Some offense.\"",
      ],
      ["\"{name}! Still breathing! Room's just as you left it. I dusted. "
        + "Don't tell anyone I dusted.\"",
        "\"There's my favorite guest. {name}, sit. You look like a dungeon "
        + "happened to you.\""],
      ["\"{name}. Room costs more now. Funny how trouble follows you in and "
        + "rent follows trouble.\"",
        "\"I'll still rent to you, {name}. I'm not a monster. But it's going "
        + "to cost you.\""],
      ["\"Store the good stuff before you delve, {name}. If the dungeon keeps "
        + "you, the room keeps your things. Next guest can... inherit. "
        + "Happens more than you'd think.\"",
        "\"Rose's stock is finite, Elior's vault is forever, and my room is "
        + "two gold a lifetime. Yours, specifically. Each of you pays.\"",
        "\"I remember every guest, {name}. Every single one. It's a gift. "
        + "It's a curse. It's mostly a gift.\"",
        "\"If you die down there, {name}, I'll keep your things safe and your "
        + "name in the book. That's the deal. That's always been the deal.\"",
        "\"Yes, the holy symbol is real, {name}. Paladin first, innkeeper "
        + "second -- the oath just happens to cover keeping guests' "
        + "belongings safe. And guests. Mostly.\""],
      ["\"{name}! Hands off my guests' things! And my till! Especially my till!\"",
        "\"Oh no you don't, {name}. I have a sword, a shield, and an oath, "
        + "and I know how to use all three.\""],
      ["\"Alright, alright, {name}. Sword's down -- the oath prefers mercy "
        + "anyway. But rent just went up, "
        + "and I am telling Rose and Elior everything.\"",
        "\"...Fine, {name}. We pretend this never happened. My prices won't "
        + "pretend, but I will.\""],
      ["\"There you go, {name}. Sleep well, delve well, come back well. "
        + "In that order.\"",
        "\"All set, {name}. Your things are safe with me. Safer than you are, "
        + "probably.\""],
      ["The inn is quiet, the hearth cold. Erika is gone, and no one keeps "
        + "the room upstairs anymore."],
      // FALLEN_PALADIN: Erika is Lawful Good; she can tell.
      ["\"{name}. I can see the tarnish from here. An oath isn't a "
        + "suggestion, and yours is... broken. The room is still two "
        + "gold. Mercy is part of the oath. So is honesty.\"",
        "\"A fallen paladin at my inn. {name}, I will feed you, house you, "
        + "and keep your things safe. I will not pretend I don't "
        + "know what you are. Neither should you.\"",
        "\"{name}. Whatever you swore, and whatever you did instead -- "
        + "the symbol remembers. So do I. Rent's the same. "
        + "My opinion isn't.\""],
    ],
  ];

  private constructor() {
  }

  /** Pick a line for the situation, addressed to the character by name. */
  static line(npc: TownNpc, situation: Situation, town: Town, characterName: string): string {
    if (npc.ordinal() >= TownDialogue.LINES.length) {
      // Ali, Mousey, Lamp, Skye, Liefling, Ben, Wickhin, Lawrence,
      // Holo: fourth-wall aware, by name.
      let text: string;
      switch (npc) {
        case TownNpc.ALI:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Hands off the scrolls, {name}. I have a Fire Bolt "
                + "memorized and excellent aim.\"";
              break;
            case Situation.DEFUSED:
              text = "\"Fine, {name}. But spell prices just went up. Knowledge "
                + "remembers.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The spell shop is dark. Ali is gone.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. Prices reflect... recent events.\"";
              break;
            default:
              text = "\"{name}. Spells for sale, finite scrolls, no refunds on "
                + "enlightenment. What does your class list allow?\"";
              break;
          }
          break;
        case TownNpc.MOUSEY:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Oh, {name}. The donation box? Really?\"";
              break;
            case Situation.DEFUSED:
              text = "\"Alright, {name}. We forgive here. The price list "
                + "forgives a little less.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The church is quiet. Mousey is gone.";
              break;
            case Situation.LOW_OPINION:
              text = "\"Come in, {name}. Healing costs a bit more for you "
                + "just now.\"";
              break;
            default:
              text = "\"Welcome to {town}, {name}. Hurt? Healing is a small sum -- "
                + "the dungeon doesn't patch anyone up for free. The graveyard "
                + "through the side gate has enough company, including {lastDeath}.\"";
              break;
          }
          break;
        case TownNpc.LAMP:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Oi! {name}! I may be drunk, but I count my "
                + "coppers. Both of them!\"";
              break;
            case Situation.DEFUSED:
              text = "\"Alright, alright, {name}. Put it away. Buy me a "
                + "drink sometime and we're square. Squarer.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The bench is empty. Lamp is gone.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. Hmph. I remember you. The bottle "
                + "remembers you too.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"Well now. {name}. You walk like "
                + "{lastDeath} did, bless 'em. Same boots, almost. Spare a coin "
                + "for a song?\"";
              break;
            default:
              text = "\"{name}! Sit, sit. Mind the bottle. I was a bard once, "
                + "you know. Still am, on the good nights. Spare a coin, and "
                + "I'll tell you something true.\"";
              break;
          }
          break;
        case TownNpc.SKYE:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Hands off the blanket, {name}. I inventory "
                + "corpses for a living. I will notice a thief.\"";
              break;
            case Situation.DEFUSED:
              text = "\"Fine, {name}. Scimitar down. Prices up. "
                + "The ledger records both.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The blanket at the gate is empty. Skye is gone, "
                + "and nobody recovers the fallen anymore.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. Prices reflect recent events. "
                + "Recovery is risky; so is trusting you.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"Well, {name}. {lastDeath} came down "
                + "these stairs with a full pack. Some of it came back up. "
                + "It's on the blanket, priced.\"";
              break;
            default:
              text = "\"{name}. Skye. I keep the blanket by the stairs -- "
                + "what comes back up, and what it costs to have it back.\"";
              break;
          }
          break;
        case TownNpc.LIEFLING:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Hands where I can see them, {name}. I govern this "
                + "town; I also count its silverware.\"";
              break;
            case Situation.DEFUSED:
              text = "\"...Very well, {name}. The charter prefers mercy. "
                + "My prices for deeds and upgrades, however, have opinions.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The mayor's hall is quiet. Liefling is gone.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. The town remembers, and so do I. "
                + "Business is business, but it will cost you.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"{name}, is it? Welcome to {town}. I knew {lastDeath}. "
                + "I keep the register; every name, spelled right.\"";
              break;
            case Situation.TRANSACTION:
              text = "\"Recorded, {name}. The deed, the upgrade, the town "
                + "itself -- all in order. Pleasure doing civic business.\"";
              break;
            default:
              text = "\"{name}. Mayor Liefling, at your service. I sell "
                + "the house plot, arrange upgrades, and I can move the "
                + "whole town to a new layout -- free, any time, same name.\"";
              break;
          }
          break;
        case TownNpc.BEN:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Hands off the rack, {name}. I count my iron "
                + "the way Elior counts coin, and the hammer is already in my hand.\"";
              break;
            case Situation.DEFUSED:
              text = "\"...Alright, {name}. Hammer down. Prices up. "
                + "Lugnut saw everything and he is not talking.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The forge is cold. Ben is gone.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. Iron costs extra for you now. "
                + "Funny how that happens after certain incidents.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"{name}, is it. I worked on {lastDeath}'s gear "
                + "once. Good steel. Shame it is down there with the rest. "
                + "Yours, I can refine -- for coin.\"";
              break;
            case Situation.TRANSACTION:
              text = "\"There, {name}. Honest iron, honest price. "
                + "Bring it back in one piece and I will buy it back.\"";
              break;
            default:
              text = "\"{name}. Ben. Iron gear always in stock, metal "
                + "bought back fair, refining up to +3 if your purse "
                + "can stand it. Mind the cat; he supervises.\"";
              break;
          }
          break;
        case TownNpc.WICKHIN:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Hands off the banners, {name}. I re-thread "
                + "lives; I can also re-thread yours into a cautionary tale.\"";
              break;
            case Situation.DEFUSED:
              text = "\"...Very well, {name}. The needle stays down. "
                + "My fee, however, has opinions now.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "The banners hang still. Wickhin is gone, and "
                + "nobody re-threads lives anymore.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. Retraining costs a little more for "
                + "you just now. The coat remembers the hands.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"{name}. New face, same walk as {lastDeath}. "
                + "I can change the road, if this one does not fit. "
                + "Your health stays exactly as it is -- that part "
                + "is yours, and I do not touch it.\"";
              break;
            case Situation.TRANSACTION:
              text = "\"There, {name}. Same person, new road. "
                + "Health, level, gear, purse -- all walked out with "
                + "you, exactly as promised.\"";
              break;
            default:
              text = "\"{name}. Wickhin. I change classes and shuffle "
                + "abilities for a couple of gold. Hear the intention "
                + "plainly: your level, XP, items, and money stay "
                + "yours, and your health stays EXACTLY as it is -- "
                + "I do not heal you, harm you, or recalculate you. "
                + "I re-cut the coat; I never touch the miles.\"";
              break;
          }
          break;
        case TownNpc.LAWRENCE:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Oi, {name}! I count in four currencies and "
                + "I noticed in all of them.\"";
              break;
            case Situation.DEFUSED:
              text = "\"Alright, {name}. Prices up, grudges down. "
                + "Holo writes both in the book.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "Lawrence's stall is shuttered for good. "
                + "The market is quieter, and Rose is smugger.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. For you, the Lumione rate just "
                + "got worse. Funny how markets move.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"{name}! New face. {lastDeath} owed the "
                + "road money, probably. You, I will sell to cheap.\"";
              break;
            case Situation.TRANSACTION:
              text = "\"Pleasure, {name}. Tell Rose. She loves "
                + "hearing about our prices.\"";
              break;
            default:
              text = "\"{name}! Lawrence. Cheap goods, finer than "
                + "Rose's shelves this week -- I quote in Lumione "
                + "and Limar and take your coin gladly. Holo keeps "
                + "the books; I keep the patter.\"";
              break;
          }
          break;
        case TownNpc.HOLO:
          switch (situation) {
            case Situation.CAUGHT_STEALING:
              text = "\"Hands where I can see them, {name}. "
                + "The ledger has a column for this.\"";
              break;
            case Situation.DEFUSED:
              text = "\"Fine, {name}. The book notes mercy, "
                + "and the prices note the rest.\"";
              break;
            case Situation.DEAD_PLACE:
              text = "Holo's side of the stall is empty. "
                + "The books are closed.";
              break;
            case Situation.LOW_OPINION:
              text = "\"{name}. Your Trenni rate is poor today. "
                + "Earn a better one.\"";
              break;
            case Situation.NEW_FACE_AFTER_DEATH:
              text = "\"{name}. I knew {lastDeath}'s purse "
                + "better than their face. Yours, I will learn "
                + "honestly -- cheap goods, fair counting.\"";
              break;
            case Situation.TRANSACTION:
              text = "\"Counted and closed, {name}. Ben will "
                + "complain about the price. He always does.\"";
              break;
            default:
              text = "\"{name}. Holo. I keep the duo's books, "
                + "the good stock, and the last word on price -- "
                + "counted in Trenni and Trie, paid in your coin. "
                + "Lawrence talks; I decide.\"";
              break;
          }
          break;
        default:
          text = "\"{name}.\"";
          break;
      }
      return text.replaceAll("{name}", characterName).replaceAll("{town}", town.name)
        .replaceAll("{lastDeath}",
          town.lastDeathName === "" ? "the last one" : town.lastDeathName);
    }
    const pool = TownDialogue.LINES[npc.ordinal()][situation.ordinal()];
    const text = pool[Rng.nextInt(pool.length)];
    return text.replaceAll("{name}", characterName)
      .replaceAll("{town}", town.name)
      .replaceAll("{lastDeath}", town.lastDeathName === "" ? "the last one" : town.lastDeathName)
      .replaceAll("{lastCharacter}",
        town.lastCharacterName === "" ? "the last guest" : town.lastCharacterName);
  }

  /** Greeting situation for a character arriving at an NPC. */
  static greeting(npc: TownNpc, town: Town, knownFace: boolean): Situation {
    if (!town.alive(npc)) {
      return Situation.DEAD_PLACE;
    }
    if (town.opinion(npc) < 0) {
      return Situation.LOW_OPINION;
    }
    if (knownFace) {
      return Situation.RETURNING;
    }
    if (town.deaths > 0) {
      return Situation.NEW_FACE_AFTER_DEATH;
    }
    return Situation.FIRST_MEET;
  }
}

// Java nested-type spelling for importers: TownDialogue.Situation
export namespace TownDialogue {
  export type Situation = import("./TownDialogue.js").Situation;
}
