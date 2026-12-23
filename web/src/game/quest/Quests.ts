import { Coins } from "../character/Coins.js";
import { Money } from "../character/Money.js";
import type { Character } from "../character/Character.js";
import type { Dungeon } from "../dungeon/Dungeon.js";
import { Room } from "../dungeon/Room.js";
import { Items } from "../items/Items.js";
import { TownMap } from "../town/TownMap.js";
import { TownNpc } from "../town/TownNpc.js";
import type { Town } from "../town/Town.js";

/**
 * Bounty-board quests + capped small opinion gains. TypeScript
 * mirror of the Java reference (quest/Quests.java); board
 * generation is seeded identically in both engines. See
 * docs/QUESTS.md for the rules and veto points.
 */
export namespace Quests {
  export type Kind = "SLAY" | "BOSS" | "DEPTH" | "EXPLORE" | "RETRIEVE"
    | "BRING" | "SELL" | "DEPOSIT" | "LEARN" | "HEAL" | "DONATE" | "GIVE_COIN" | "CAT";

  export class Quest {
    id = "";
    template = "";
    giver = "";
    kind: Kind = "SLAY";
    title = "";
    blurb = "";
    target = "";
    goal = 1;
    progress = 0;
    baseline = 0;
    rewardCopper = 0;
    rewardItem: string | null = null;
    opinion = 5;
    acceptedBy = "";
    /** CAT quests: coat color, hiding tile id, carried home. */
    catColor = "";
    catTile = "";
    catCarried = false;
    /**
     * CAT clue narrowing (v7): 0 none, 1 region, 2 area,
     * 3 exact tile/roof. Sources already used (NPC names,
     * "pawprints") cannot raise it again; a flee resets it.
     */
    catClueLevel = 0;
    catClueSources: string[] = [];
    catLastClue = "";

    giverNpc(): TownNpc | null {
      for (const npc of TownNpc.values()) {
        if (npc.name === this.giver) {
          return npc;
        }
      }
      return null;
    }

    complete(): boolean {
      return this.progress >= this.goal;
    }

    progressText(): string {
      switch (this.kind) {
        case "SLAY":
          return this.progress + "/" + this.goal + " "
            + plural(this.target, this.goal);
        case "BOSS": return this.progress + "/" + this.goal + " boss";
        case "DEPTH": return "floor " + this.progress + "/" + this.goal;
        case "EXPLORE": return this.progress + "/" + this.goal + " new rooms";
        case "RETRIEVE": case "BRING":
          return this.progress + "/" + this.goal + " " + this.target;
        case "SELL": case "DONATE": case "DEPOSIT":
          return Money.describeCopper(this.progress) + " / "
            + Money.describeCopper(this.goal);
        case "LEARN": return this.progress + "/" + this.goal + " spells learned";
        case "HEAL": return this.progress + "/" + this.goal + " wounded healed";
        case "GIVE_COIN": return this.progress + "/" + this.goal + " coins given";
        case "CAT":
          return this.catCarried
            ? this.target + " in your arms -- return to Mousey"
            : "find " + this.target + " (" + this.catColor + ")"
              + (this.catClueLevel > 0 && this.catLastClue !== ""
                ? "; last sign: " + this.catLastClue : "");
      }
    }

    describe(): string {
      const reward = Money.describeCopper(this.rewardCopper)
        + (this.rewardItem == null ? "" : " + " + this.rewardItem);
      return "\"" + this.title + "\" -- " + this.giver + ". " + this.blurb
        + " (" + this.progressText() + "; reward " + reward + ")";
    }
  }

  function plural(name: string, goal: number): string {
    const lower = name.toLowerCase();
    return goal === 1 ? lower : lower + "s";
  }

  class Template {
    constructor(readonly id: string, readonly giver: TownNpc,
      readonly kind: Kind, readonly target: string, readonly goal: number,
      readonly rewardCopper: number, readonly rewardItem: string | null,
      readonly opinion: number, readonly title: string,
      readonly blurb: string) {
    }
  }

  // Built lazily: Town -> Quests -> TownNpc -> Town is a module
  // cycle, and TownNpc values do not exist yet at module init.
  let templatesCache: Template[] | null = null;
  function templates(): Template[] {
    if (templatesCache == null) {
      templatesCache = [
  new Template("rose-ore", TownNpc.ROSE, "RETRIEVE", "Gleaming Ore", 1, 800, null, 6, "A Gleaming Find", "Something down there glints like money. Bring me a chunk of gleaming ore."),
  new Template("rose-sell", TownNpc.ROSE, "SELL", "", 1500, 500, null, 5, "Move Some Merchandise", "Sell me 15 gp worth of finds. Good stock in, good coin out."),
  new Template("rose-slay", TownNpc.ROSE, "SLAY", "Goblin", 3, 600, null, 5, "Goblins in the Stockroom", "Goblins keep slipping up the stairs to eye my shelves. Thin them out."),
  new Template("elior-deposit", TownNpc.ELIOR, "DEPOSIT", "", 2000, 400, null, 5, "A Respectable Balance", "Hold 20 gp in the account. Or deposit 10 gp more, whichever is the larger ask."),
  new Template("elior-coins", TownNpc.ELIOR, "RETRIEVE", "Stolen Coin Pouch", 1, 700, null, 7, "The Stolen Pouch", "A pouch of the bank's coin was carried downstairs. Recover it, unopened."),
  new Template("elior-depth", TownNpc.ELIOR, "DEPTH", "", 2, 600, null, 5, "Deeper Ledgers", "Reach deeper floors and report what the dark is worth."),
  new Template("erika-boss", TownNpc.ERIKA, "BOSS", "", 1, 900, null, 7, "Clear the Floor", "Kill the boss of a floor. Guests sleep better. So do I."),
  new Template("erika-supplies", TownNpc.ERIKA, "BRING", "Lesser Potion of Healing", 2, 500, null, 5, "Restock the Inn", "Bring me two lesser healing potions for the common-room shelf."),
  new Template("erika-explore", TownNpc.ERIKA, "EXPLORE", "", 12, 500, null, 5, "Know the Dark", "Explore new rooms down there. Come back knowing more than you did."),
  new Template("ali-scroll", TownNpc.ALI, "RETRIEVE", "Sealed Scroll", 1, 800, null, 7, "A Sealed Scroll", "A sealed scroll was lost below. Do not open it. Especially do not read it aloud."),
  new Template("ali-learn", TownNpc.ALI, "LEARN", "", 2, 600, null, 6, "Apt Pupil", "Learn two new spells. Knowledge, applied, is a kind of armor."),
  new Template("ali-tome", TownNpc.ALI, "RETRIEVE", "Dusty Tome", 1, 900, "Small Potion of Mana", 7, "The Dusty Tome", "Retrieve the dusty tome from below. Mind the margins; they mind back."),
  new Template("mousey-heal", TownNpc.MOUSEY, "HEAL", "", 1, 500, "Small Potion of Healing", 8, "Mercy, Delivered", "Heal a wounded adventurer down there, all the way back to standing."),
  new Template("mousey-donate", TownNpc.MOUSEY, "DONATE", "", 500, 300, null, 5, "The Donation Box", "Donate 5 gp at the church. It patches people you will never meet."),
  new Template("mousey-slay", TownNpc.MOUSEY, "SLAY", "Gnoll", 2, 700, null, 6, "Gnolls at the Door", "Gnolls have been testing the stairs. The graveyard is full enough."),
  // The lost-cat poster, made real: name/coat/hiding place rolled per posting.
  new Template("mousey-cat", TownNpc.MOUSEY, "CAT", "", 1, 500, null, 7, "Lost: One Cat", "Answers to nothing. Bring them home to Mousey."),
  new Template("lamp-wine", TownNpc.LAMP, "BRING", "Bottle of Cheap Wine", 1, 300, null, 6, "A Bottle for Lamp", "One bottle of the cheap stuff. Rose stocks it. For morale. Mine."),
  new Template("lamp-coins", TownNpc.LAMP, "GIVE_COIN", "", 3, 200, null, 5, "Three Coins for a Song", "Three coins, three verses. That is the whole contract."),
  new Template("lamp-string", TownNpc.LAMP, "RETRIEVE", "Lute String", 1, 500, null, 7, "The Lost String", "Lost a lute string down there years ago. It still hums, probably."),
  new Template("skye-ledger", TownNpc.SKYE, "RETRIEVE", "Torn Ledger Page", 1, 700, null, 7, "A Page for the Ledger", "A page of my ledger is down there somewhere. Names matter. Bring it back."),
  new Template("skye-slay", TownNpc.SKYE, "SLAY", "Kobold", 3, 600, null, 6, "Keep the Stairs Clear", "Kobolds nest near the entrance and pick at my recoveries. Discourage them."),
      ];
    }
    return templatesCache;
  }

  export const BOARD_SIZE = 4;
  export const BOARD_MAX = 5;
  export const MAX_ACTIVE = 3;
  export const SMALL_OPINION_CEILING = 15;

  export function isQuestItem(itemName: string | null): boolean {
    switch (itemName ?? "") {
      case "Gleaming Ore": case "Stolen Coin Pouch": case "Sealed Scroll":
      case "Dusty Tome": case "Lute String": case "Torn Ledger Page":
        return true;
      default:
        return false;
    }
  }

  /** FNV-1a 32-bit, identical in both engines. */
  export function hash32(text: string): number {
    let hash = 0x811c9dc5 | 0;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash;
  }

  class Lcg {
    private state: number;
    constructor(seed: number) {
      this.state = seed === 0 ? 0x2545f491 : seed;
    }
    nextInt(bound: number): number {
      this.state = (Math.imul(this.state, 1664525) + 1013904223) | 0;
      return (this.state >>> 16) % bound;
    }
  }

  export function ensureBoard(town: Town): void {
    for (let i = town.questBoard.length - 1; i >= 0; i--) {
      const giver = town.questBoard[i].giverNpc();
      if (giver == null || !town.alive(giver)) {
        town.questBoard.splice(i, 1);
      }
    }
    while (town.questBoard.length < BOARD_SIZE) {
      const quest = nextPosting(town);
      if (quest == null) {
        return;
      }
      town.questBoard.push(quest);
    }
  }

  export function refreshBoard(town: Town): void {
    town.questBoard.length = 0;
    town.questSerial++;
    ensureBoard(town);
  }

  function nextPosting(town: Town): Quest | null {
    const shuffled = [...templates()];
    const random = new Lcg(hash32(town.name + "|" + town.questSerial + "|"
      + town.townBossesBeaten + "|" + town.questBoard.length + "|"
      + town.activeQuests.length));
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = random.nextInt(i + 1);
      const swap = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = swap;
    }
    let chosen: Template | null = null;
    for (let pass = 0; pass < 2 && chosen == null; pass++) {
      for (const template of shuffled) {
        if (!town.alive(template.giver) || templateInUse(town, template.id)) {
          continue;
        }
        if (pass === 0 && giverInUse(town, template.giver)) {
          continue;
        }
        chosen = template;
        break;
      }
    }
    if (chosen == null) {
      return null;
    }
    town.questSerial++;
    const quest = new Quest();
    quest.id = chosen.id + "#" + town.questSerial;
    quest.template = chosen.id;
    quest.giver = chosen.giver.name;
    quest.kind = chosen.kind;
    quest.title = chosen.title;
    quest.blurb = chosen.blurb;
    quest.target = chosen.target;
    quest.goal = scaledGoal(chosen, town.townBossesBeaten);
    quest.rewardCopper = chosen.rewardCopper
      + Math.min(300, town.townBossesBeaten * 100);
    quest.rewardItem = chosen.rewardItem;
    quest.opinion = chosen.opinion;
    if (quest.kind === "CAT") {
      dressCatQuest(quest, town);
    }
    return quest;
  }

  function scaledGoal(template: Template, bosses: number): number {
    switch (template.kind) {
      case "SLAY": return template.goal + bosses;
      case "EXPLORE": return template.goal + bosses * 2;
      case "DEPTH": return template.goal + bosses;
      default: return template.goal;
    }
  }

  function templateInUse(town: Town, templateId: string): boolean {
    return town.questBoard.some((q) => q.template === templateId)
      || town.activeQuests.some((q) => q.template === templateId);
  }

  function giverInUse(town: Town, giver: TownNpc): boolean {
    return town.questBoard.some((q) => q.giver === giver.name)
      || town.activeQuests.some((q) => q.giver === giver.name);
  }

  export function match(quests: Quest[], query: string | null): Quest | null {
    const wanted = (query ?? "").trim().toLowerCase()
      .replace(/^the /, "").replace(/^"|"$/g, "");
    if (wanted === "") {
      return null;
    }
    if (/^-?\d+$/.test(wanted)) {
      const index = parseInt(wanted, 10) - 1;
      if (index >= 0 && index < quests.length) {
        return quests[index];
      }
    }
    let found: Quest | null = null;
    for (const quest of quests) {
      const title = quest.title.toLowerCase();
      if (title === wanted || quest.template === wanted
        || quest.giver.toLowerCase() === wanted
        || title.includes(wanted) || wanted.includes(title)) {
        if (found != null && found !== quest) {
          return null;
        }
        found = quest;
      }
    }
    return found;
  }

  export function accept(town: Town, character: Character,
    query: string): string {
    ensureBoard(town);
    if (town.activeQuests.length >= MAX_ACTIVE) {
      return "Your journal is full (" + MAX_ACTIVE
        + " quests). Finish or abandon one first.";
    }
    const quest = match(town.questBoard, query);
    if (quest == null) {
      return query == null || query.trim() === ""
        ? "Accept which posting? 'accept <number>' from the board."
        : "No posting matches \"" + query + "\". 'read notice board' lists them.";
    }
    town.questBoard.splice(town.questBoard.indexOf(quest), 1);
    quest.acceptedBy = character.name;
    quest.progress = 0;
    quest.baseline = character.knownSpells.length;
    if (quest.kind === "DEPOSIT") {
      quest.goal = Math.max(quest.goal, (character.bankAccess ? town.bankBalance.totalCopper() : 0) + 1000);
    }
    if (quest.kind === "CAT") {
      quest.catTile = catHidingTile(quest);
      quest.catCarried = false;
      quest.catClueLevel = 0;
      quest.catClueSources = [];
      quest.catLastClue = "";
    }
    if (quest.kind === "DEPTH" && character.deepestFloor >= quest.goal) {
      quest.goal = character.deepestFloor + 1;
    }
    town.activeQuests.push(quest);
    refreshProgress(town, character);
    return "Accepted: " + quest.describe() + " Turn in to " + quest.giver
      + " when it is done. ('quests' shows your journal.)";
  }

  export function abandon(town: Town, character: Character,
    query: string): string {
    let quest = match(town.activeQuests, query);
    if (quest == null && (query == null || query.trim() === "")
      && town.activeQuests.length === 1) {
      quest = town.activeQuests[0];
    }
    if (quest == null) {
      return town.activeQuests.length === 0
        ? "You have no active quests to abandon."
        : "Abandon which quest? 'quests' lists them; 'abandon <number or name>'.";
    }
    if (quest.acceptedBy !== character.name) {
      return "\"" + quest.title + "\" was taken by " + quest.acceptedBy
        + ", not " + character.name + ".";
    }
    town.activeQuests.splice(town.activeQuests.indexOf(quest), 1);
    returnToBoard(town, quest);
    return "Abandoned \"" + quest.title
      + "\". The posting goes back on the board, progress and all reset.";
  }

  function returnToBoard(town: Town, quest: Quest): void {
    quest.acceptedBy = "";
    quest.progress = 0;
    quest.baseline = 0;
    quest.catTile = "";
    quest.catCarried = false;
    quest.catClueLevel = 0;
    quest.catClueSources = [];
    quest.catLastClue = "";
    const giver = quest.giverNpc();
    if (giver != null && town.alive(giver)
      && town.questBoard.length < BOARD_MAX
      && !templateInUse(town, quest.template)) {
      town.questBoard.push(quest);
    }
    ensureBoard(town);
  }

  export function onDeath(town: Town, deadName: string): void {
    const returning = town.activeQuests.filter((q) => q.acceptedBy === deadName);
    for (const quest of returning) {
      town.activeQuests.splice(town.activeQuests.indexOf(quest), 1);
    }
    for (const quest of returning) {
      returnToBoard(town, quest);
    }
  }

  export function opinionGain(town: Town, quest: Quest): number {
    const done = town.questCompletions.get(quest.template) ?? 0;
    return Math.max(1, quest.opinion - done);
  }

  export function turnIn(town: Town, character: Character, quest: Quest,
    atBoard: boolean): string {
    refreshProgress(town, character);
    if (quest.acceptedBy !== character.name) {
      return "\"" + quest.title + "\" was taken by " + quest.acceptedBy
        + ", not " + character.name + ".";
    }
    if (!quest.complete()) {
      return "\"" + quest.title + "\" is not done yet: "
        + quest.progressText() + ".";
    }
    if (quest.kind === "BRING" || quest.kind === "RETRIEVE") {
      let toTake = quest.goal;
      for (let i = character.inventory.items.length - 1; i >= 0 && toTake > 0; i--) {
        if (character.inventory.items[i].name === quest.target) {
          character.inventory.items.splice(i, 1);
          toTake--;
        }
      }
    }
    town.activeQuests.splice(town.activeQuests.indexOf(quest), 1);
    town.questCompletions.set(quest.template,
      (town.questCompletions.get(quest.template) ?? 0) + 1);
    const reward = Coins.canonical(quest.rewardCopper);
    character.inventory.addCoins(reward);
    let message = turnInLine(quest, character.name, atBoard)
      + " Reward: " + reward.describe() + " in exact coins";
    if (quest.rewardItem != null) {
      const item = Items.byName(quest.rewardItem);
      if (item != null) {
        character.inventory.items.push(item.copy());
        message += ", plus a " + quest.rewardItem;
      }
    }
    message += ".";
    const giver = quest.giverNpc();
    if (!atBoard && giver != null && town.alive(giver)) {
      const gain = opinionGainBeforeCompletion(town, quest);
      town.adjustOpinion(giver, gain);
      message += " (" + giver.name + "'s opinion of " + character.name + ": "
        + townOpinionLabel(town.opinion(giver)) + ".)";
    }
    town.questSerial++;
    ensureBoard(town);
    return message;
  }

  function opinionGainBeforeCompletion(town: Town, quest: Quest): number {
    const done = (town.questCompletions.get(quest.template) ?? 1) - 1;
    return Math.max(1, quest.opinion - Math.max(0, done));
  }

  // Town.opinionLabel, duplicated to keep the import type-only.
  function townOpinionLabel(opinion: number): string {
    if (opinion >= 20) return "fond of you";
    if (opinion >= 0) return "neutral";
    if (opinion >= -19) return "wary of you";
    if (opinion >= -49) return "hostile to you";
    return "furious with you";
  }

  export function turnInLine(quest: Quest, characterName: string,
    atBoard: boolean): string {
    if (atBoard) {
      return "The board pays out for \"" + quest.title
        + "\" in a careful hand. " + quest.giver
        + " would have wanted it honored, " + characterName + ".";
    }
    if (quest.kind === "CAT") {
      return "\"" + quest.target + "! Oh, you found them, " + characterName
        + ". Look at that purr. The church is whole again.\"";
    }
    switch (quest.giver) {
      case "Rose":
        return "\"Done, " + characterName + "? Done. Coin where coin is due -- "
          + "and my shelves notice who delivers.\"";
      case "Elior":
        return "\"Verified, " + characterName + ". The ledger balances, "
          + "which is my highest praise.\"";
      case "Erika":
        return "\"You did it, " + characterName + "! Sit. Eat something. "
          + "The inn remembers who shows up.\"";
      case "Ali":
        return "\"Precisely as specified, " + characterName + ". "
          + "I shall annotate the catalogue in your favor.\"";
      case "Mousey":
        return "\"Oh, well done, " + characterName + ". "
          + "That helps more people than you know.\"";
      case "Lamp":
        return "\"Ha! " + characterName + ", you beautiful contract-keeper. "
          + "Verse two is yours.\"";
      case "Skye":
        return "\"Recovered and recorded, " + characterName + ". "
          + "The ledger thanks you. So do I.\"";
      default:
        return "\"Done, " + characterName + ".\"";
    }
  }

  export function boardLines(town: Town, character: Character): string[] {
    ensureBoard(town);
    refreshProgress(town, character);
    const lines: string[] = ["Bounty board -- 'accept <number or name>' at the gate, "
      + "'quests' for your journal, turn in to the giver:"];
    if (town.questBoard.length === 0) {
      lines.push("  (No postings. The town is, briefly, content.)");
    }
    town.questBoard.forEach((quest, i) => {
      lines.push("  " + (i + 1) + ". " + quest.describe());
    });
    return lines;
  }

  export function journalLines(town: Town, character: Character): string[] {
    refreshProgress(town, character);
    const lines: string[] = ["Quest journal (" + town.activeQuests.length
      + "/" + MAX_ACTIVE + " active):"];
    if (town.activeQuests.length === 0) {
      lines.push("  No active quests. The notice board at the town gate posts work.");
    }
    town.activeQuests.forEach((quest, i) => {
      const state = quest.complete()
        ? " -- COMPLETE, turn in to " + quest.giver : "";
      const whose = quest.acceptedBy === character.name
        ? "" : " (taken by " + quest.acceptedBy + ")";
      lines.push("  " + (i + 1) + ". " + quest.describe() + state + whose);
    });
    return lines;
  }

  export function refreshProgress(town: Town,
    character: Character): string[] {
    const messages: string[] = [];
    for (const quest of town.activeQuests) {
      if (quest.acceptedBy !== character.name) {
        continue;
      }
      let counted: number;
      switch (quest.kind) {
        case "BRING": case "RETRIEVE":
          counted = countInPack(character, quest.target); break;
        case "DEPOSIT":
          counted = character.bankAccess ? town.bankBalance.totalCopper() : 0; break;
        case "LEARN":
          counted = Math.max(0, character.knownSpells.length - quest.baseline);
          break;
        case "DEPTH":
          counted = Math.max(quest.progress, character.deepestFloor); break;
        default:
          counted = quest.progress; break;
      }
      noteProgress(quest, counted, messages);
    }
    return messages;
  }

  function countInPack(character: Character, itemName: string): number {
    return character.inventory.items.filter((i) => i.name === itemName).length;
  }

  function noteProgress(quest: Quest, counted: number,
    messages: string[]): void {
    const capped = Math.min(counted, quest.goal);
    if (capped > quest.progress) {
      const wasComplete = quest.complete();
      quest.progress = capped;
      messages.push(quest.complete() && !wasComplete
        ? "(Quest complete: \"" + quest.title + "\" -- turn in to "
          + quest.giver + ".)"
        : "(Quest updated: \"" + quest.title + "\" " + quest.progressText()
          + ".)");
    } else if (capped < quest.progress
      && (quest.kind === "BRING" || quest.kind === "RETRIEVE"
        || quest.kind === "DEPOSIT")) {
      quest.progress = capped;
    }
  }

  export function event(town: Town, character: Character, kind: Kind,
    target: string, amount: number): string[] {
    const messages: string[] = [];
    for (const quest of town.activeQuests) {
      if (quest.acceptedBy !== character.name || quest.kind !== kind) {
        continue;
      }
      if (kind === "SLAY"
        && quest.target.toLowerCase() !== (target ?? "").toLowerCase()) {
        continue;
      }
      noteProgress(quest, quest.progress + Math.max(0, amount), messages);
    }
    messages.push(...refreshProgress(town, character));
    return messages;
  }

  export function placeQuestItems(town: Town, dungeon: Dungeon,
    character: Character): void {
    for (const quest of town.activeQuests) {
      if (quest.kind !== "RETRIEVE" || quest.acceptedBy !== character.name) {
        continue;
      }
      if (countInPack(character, quest.target) > 0) {
        continue;
      }
      const placed = dungeon.rooms.some((room) =>
        room.lootItems.includes(quest.target)
        || room.hiddenItems.includes(quest.target));
      if (placed) {
        continue;
      }
      const deadEnds = dungeon.rooms.filter((room) => room.isDeadEnd()
        && room.kind !== Room.Kind.START && room.kind !== Room.Kind.BOSS);
      let chosen: Room | null;
      if (deadEnds.length === 0) {
        chosen = dungeon.bossRoom();
      } else {
        const random = new Lcg(hash32(dungeon.seed + "|" + dungeon.floor
          + "|" + quest.id));
        chosen = deadEnds[random.nextInt(deadEnds.length)];
      }
      if (chosen != null && !chosen.lootItems.includes(quest.target)) {
        chosen.lootItems.push(quest.target);
      }
    }
  }

  export function smallOpinion(town: Town, npc: TownNpc,
    characterName: string, source: string, capPerCharacter: number): number {
    if (!town.alive(npc) || town.opinion(npc) >= SMALL_OPINION_CEILING) {
      return 0;
    }
    const key = source + "|" + npc.name + "|" + characterName;
    const used = town.smallOpinionSeen.filter((seen) => seen === key).length;
    if (used >= capPerCharacter) {
      return 0;
    }
    town.smallOpinionSeen.push(key);
    town.adjustOpinion(npc, 1);
    return 1;
  }

  export function lampCoinOpinion(town: Town, characterName: string): number {
    const key = "lamp-coin|Lamp|" + characterName;
    const used = town.smallOpinionSeen.filter((seen) => seen === key).length;
    if (used >= 4 || town.opinion(TownNpc.LAMP) >= 20) {
      return 0;
    }
    town.smallOpinionSeen.push(key);
    let delta = used === 0 ? 5 : 1;
    delta = Math.min(delta, 20 - town.opinion(TownNpc.LAMP));
    town.adjustOpinion(TownNpc.LAMP, delta);
    return delta;
  }

  // ------------------------------------------------------------------
  // The missing cat (the poster's cat, made real)
  // ------------------------------------------------------------------

  const CAT_NAMES = ["Biscuit", "Miso", "Pepper", "Waffles",
    "Nimbus", "Pickle", "Sable", "Mochi"];
  const CAT_COLORS = ["orange tabby", "grey", "black",
    "calico", "cream", "tuxedo", "ginger-and-white", "smoke-grey"];
  // Ground corners and rooftops alike -- cats keep their own
  // hours, and half of them are vertical. Never the church
  // (Mousey would have found them) and never its steep roof.
  const CAT_TILES = ["alley", "market", "well", "square",
    "north-street", "south-street", "graveyard",
    "shop-roof", "inn-roof", "bank-roof", "spell-shop-roof",
    "market-roof"];

  function dressCatQuest(quest: Quest, town: Town): void {
    const random = new Lcg(hash32(town.name + "|cat|" + quest.id));
    quest.target = CAT_NAMES[random.nextInt(CAT_NAMES.length)];
    quest.catColor = CAT_COLORS[random.nextInt(CAT_COLORS.length)];
    quest.title = "Lost: " + quest.target + " the Cat";
    quest.blurb = quest.target + ", a " + quest.catColor
      + " church cat, slipped out and answers to nothing. "
      + "Coax them gently ('coax cat' where you find them) "
      + "and carry them home to Mousey.";
  }

  function catHidingTile(quest: Quest): string {
    const random = new Lcg(hash32("cat-tile|" + quest.id));
    return CAT_TILES[random.nextInt(CAT_TILES.length)];
  }

  export function catQuest(town: Town, character: Character): Quest | null {
    for (const quest of town.activeQuests) {
      if (quest.kind === "CAT" && quest.acceptedBy === character.name) {
        return quest;
      }
    }
    return null;
  }

  export function catHere(town: Town, character: Character,
    tileId: string): boolean {
    const quest = catQuest(town, character);
    return quest != null && !quest.catCarried && quest.catTile === tileId;
  }

  export function catLine(town: Town, character: Character,
    tileId: string): string | null {
    const quest = catQuest(town, character);
    if (quest == null) {
      return null;
    }
    if (quest.catCarried) {
      return quest.target + " the " + quest.catColor
        + " cat rides in your arms, purring like a small engine. "
        + "Mousey is waiting at the church.";
    }
    if (quest.catTile === tileId) {
      const majorHere = town.animalsHere(tileId)
        .some(({ def }) => def.id === "major");
      return "A " + quest.catColor + " cat watches you from the shadows -- "
        + quest.target + ", surely. ('coax cat' to win them over.)"
        + (majorHere
          ? " Major the alley cat is here too, pointedly not the same cat."
          : "");
    }
    return null;
  }

  export function coaxCat(town: Town, character: Character,
    tileId: string, roll: number): string {
    const quest = catQuest(town, character);
    if (quest == null) {
      return "No missing cat is yours to find. The board at the gate posts work.";
    }
    if (quest.catCarried) {
      return quest.target + " is already in your arms, purring. "
        + "Carry them home to Mousey at the church.";
    }
    if (quest.catTile !== tileId) {
      return "No sign of " + quest.target + " here. Cats keep their own hours; "
        + "check the quiet corners and the rooftops ('climb up' at the "
        + "shop, inn, bank, spell shop, or market). 'search' for pawprints, "
        + "or ask around -- Lamp sees everything from street level.";
    }
    const bonus = Math.max(character.stats.core.GetCharismaMod(),
      character.stats.core.GetWisdomMod());
    const total = roll + bonus;
    if (total >= 10) {
      quest.catCarried = true;
      quest.progress = 1;
      return "You crouch, look away, and let " + quest.target
        + " decide. A headbutt. A purr. (coax " + total + " vs DC 10) "
        + quest.target + " settles into your arms like they pay rent there. "
        + "Carry them home to Mousey at the church. (Quest complete: \""
        + quest.title + "\" -- turn in to Mousey.)";
    }
    if (total <= 5) {
      const random = new Lcg(hash32("cat-flee|" + quest.id + "|" + roll + "|"
        + town.questSerial));
      let next = quest.catTile;
      while (next === quest.catTile) {
        next = CAT_TILES[random.nextInt(CAT_TILES.length)];
      }
      quest.catTile = next;
      // A flee scrambles the trail: region knowledge survives,
      // exact knowledge does not, and sources can be asked again.
      quest.catClueLevel = Math.min(quest.catClueLevel, 1);
      quest.catClueSources = [];
      quest.catLastClue = quest.catClueLevel > 0
        ? catClueText(quest, quest.catClueLevel) : "";
      return quest.target + " considers you, unimpressed, and slips away "
        + "over the rooftops. (coax " + total + " vs DC 10) "
        + "They will surface in another quiet corner.";
    }
    return quest.target + " watches your hand like it owes them money. "
      + "(coax " + total + " vs DC 10) Not yet. Try again, slower.";
  }


  // ------------------------------------------------------------------
  // Cat clues: pawprints, asking around, Lamp, quest-log narrowing
  // ------------------------------------------------------------------

  function catRegion(tileId: string): string {
    if (tileId.endsWith("-roof")) {
      return "up high -- rooftops, gutters, and chimneys";
    }
    switch (tileId) {
      case "alley": case "spell-shop": return "the west side, among leaning walls";
      case "inn": case "north-street": case "graveyard":
        return "the north end of town";
      case "market": case "church": case "well": return "the east side";
      case "gate": case "bank": case "south-street": return "the south end, near the gate";
      default: return "the middle of town";
    }
  }

  function catArea(tileId: string): string {
    const tile = TownMap.byId(tileId);
    if (tile.roofOf != null) {
      return "above " + TownMap.byId(tile.roofOf).name
        + " -- climb up and look along the ridge";
    }
    switch (tileId) {
      case "alley": return "among the alley crates (Major's territory -- not Major)";
      case "market": return "under and around the market stalls";
      case "well": return "around the well and its sunny rim";
      case "square": return "around the square benches and fountain";
      case "north-street": return "along North Street's flower boxes";
      case "south-street": return "along South Street's laundry lines";
      case "graveyard": return "among the graveyard stones, respectfully";
      default: return "around " + tile.name;
    }
  }

  /** Clue text at a narrowing level (1 region, 2 area, 3 exact). */
  export function catClueText(quest: Quest, level: number): string {
    if (level >= 3) {
      const tile = TownMap.byId(quest.catTile);
      return quest.target + " is at " + tile.name
        + (tile.roofOf != null ? " ('climb down' after, arms full)" : "")
        + " -- coax gently";
    }
    if (level === 2) {
      return quest.target + " has been seen " + catArea(quest.catTile);
    }
    return quest.target + " slipped toward " + catRegion(quest.catTile);
  }

  function grantCatClue(quest: Quest, source: string,
      minLevel: number): boolean {
    if (quest.catClueSources.includes(source)) {
      return false;
    }
    quest.catClueSources.push(source);
    const next = Math.min(3, Math.max(quest.catClueLevel + 1, minLevel));
    const gained = next > quest.catClueLevel;
    quest.catClueLevel = next;
    quest.catLastClue = catClueText(quest, quest.catClueLevel);
    return gained;
  }

  /**
   * Ask a town NPC about the missing cat. Whoever is near the
   * hiding place knows more; Lamp, who watches the rooftops
   * from below, knows most; Mousey knows the cat. Each source
   * narrows the journal clue once (again after a flee).
   */
  export function catClueFromNpc(town: Town, character: Character,
      npcName: string, npcTileId: string): string | null {
    const quest = catQuest(town, character);
    if (quest == null || quest.catCarried) {
      return null;
    }
    const catTile = TownMap.byId(quest.catTile);
    const near = npcTileId === quest.catTile
      || TownMap.neighbors(TownMap.byId(npcTileId)).includes(catTile);
    const minLevel = npcName === "Lamp" && catTile.roofOf != null ? 2
      : near ? 2 : 1;
    const gained = grantCatClue(quest, "ask:" + npcName, minLevel);
    const voice: Record<string, string> = {
      Rose: "\"Cats? Major runs the alley and pays no rent. Yours, though -- \"",
      Elior: "\"I keep accounts, not cats. Still, the ledger of small things says: \"",
      Erika: "\"Oh, that cat. Winnie's seen them, which means I've heard about it: \"",
      Ali: "\"A cat is a small, furry theorem. The evidence suggests: \"",
      Mousey: "\"Please find them. They slipped out toward -- well. \"",
      Lamp: "\"I see everything from down here, friend. Everything. \"",
      Skye: "\"Cats come and go past my blanket like weather. Last I saw: \"",
    };
    const prefix = voice[npcName] ?? "\"About that cat: \"";
    return prefix + quest.catLastClue + ".\""
      + (gained ? " (Quest log updated: " + quest.progressText() + ".)"
        : " (No new sign since you last asked " + npcName + ".)");
  }

  /**
   * 'search' for pawprints where you stand. On or beside the
   * hiding tile the trail is fresh (area-level); in the right
   * region it is faint (region-level); elsewhere, nothing --
   * except the alley, where Major's prints are a decoy with a
   * name on them.
   */
  export function catPawprintClue(town: Town, character: Character,
      tileId: string): string | null {
    const quest = catQuest(town, character);
    if (quest == null || quest.catCarried) {
      return null;
    }
    const here = TownMap.byId(tileId);
    const catTile = TownMap.byId(quest.catTile);
    const fresh = tileId === quest.catTile
      || TownMap.neighbors(here).includes(catTile);
    const sameRegion = catRegion(tileId) === catRegion(quest.catTile)
      || (catTile.roofOf != null && tileId === catTile.roofOf);
    if (!fresh && !sameRegion) {
      return tileId === "alley"
        ? "Pawprints everywhere -- all Major's, each one signed with "
          + "confidence. None of them are " + quest.target + "'s."
        : "No pawprints here but the town's usual traffic. "
          + quest.target + " has not passed this way lately.";
    }
    const gained = grantCatClue(quest, "pawprints", fresh ? 2 : 1);
    return (fresh
      ? "Fresh pawprints in the dust, " + quest.catColor + " hairs on the "
        + "edge of things: "
      : "Faint pawprints, half-swept away: ")
      + quest.catLastClue + "."
      + (gained ? " (Quest log updated.)" : "");
  }
}
