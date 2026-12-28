import { Cooking } from "../cooking/Cooking.js";
import { RPGGame } from "../../RPGGame.js";
import { DynamicText } from "../../util/DynamicText.js";
import { GameIO, printsActionOptions } from "../../util/GameIO.js";
import type { ContextChoice } from "../../util/GameIO.js";
import { Descriptions } from "../Descriptions.js";
import { narrate } from "../narrator/Narrator.js";
import type { LightMode } from "../narrator/Narrator.js";
import type { DungeonDescriptionState } from "../Descriptions.js";
import { JavaRandom } from "../../util/JavaRandom.js";
import { Rng } from "../../util/Rng.js";
import { playerRoll } from "../../util/DiceRoll.js";
import { Style } from "../../util/Style.js";
import { Typewriter } from "../../util/Typewriter.js";
import { RunSave } from "../../util/savegame/RunSave.js";
import { characterSnapshot } from "../CharacterSnapshot.js";
import { Combat } from "../Combat.js";
import { Examine } from "../Examine.js";
import { SettingsMenu } from "../SettingsMenu.js";
import { Settings } from "../../util/Settings.js";
import { MapView } from "../MapView.js";
import { Character } from "../character/Character.js";
import { Coins } from "../character/Coins.js";
import { Inventory } from "../character/Inventory.js";
import { Money } from "../character/Money.js";
import { Enemies } from "../enemies/Enemies.js";
import { Enemy } from "../enemies/Enemy.js";
import { EnemyFactory } from "../enemies/EnemyFactory.js";
import { EAction } from "../enemies/actions/EAction.js";
import { DroppedItems } from "../items/DroppedItems.js";
import { Gear } from "../items/Gear.js";
import { Item } from "../items/Item.js";
import { ItemPotion } from "../items/ItemPotion.js";
import { Items } from "../items/Items.js";
import { groupItems, groupNames, itemListText, nameListText } from "../items/ItemGroups.js";
import { Weapon } from "../items/Weapon.js";
import { Spells } from "../magic/Spells.js";
import { Dialogue, Topic, Tone } from "../npc/Dialogue.js";
import { DungeonDialogue } from "../npc/DungeonDialogue.js";
import type { DungeonContext } from "../npc/DungeonDialogue.js";
import { NpcRegistry } from "../npc/NpcRegistry.js";
import { Town } from "../town/Town.js";
import { TownConversation } from "../town/TownConversation.js";
import { TownDialogue } from "../town/TownDialogue.js";
import { TownNpc } from "../town/TownNpc.js";
import { Quests } from "../quest/Quests.js";
import { Units } from "../../util/Units.js";
import { CommandParser } from "./CommandParser.js";
import { Direction } from "./Direction.js";
import { Dungeon } from "./Dungeon.js";
import { Room } from "./Room.js";

/**
 * Zork-style dungeon exploration: detailed room descriptions, a
 * contextual action list, and free-text commands (see CommandParser).
 * All state lives in the Dungeon rooms plus the character, autosaved
 * to the run save on every change, so quitting or EOF mid-run resumes
 * exactly here.
 *
 * Async transform: every method that prints or reads (transitively)
 * is async and awaited, per the web-port contract. Pure helpers
 * (actionList, exitLabels, bossHint, reconstructEnemy, joinNames,
 * matchCarried, markHelped, spendLayOnHandsForOther, autosave) stay
 * sync. Tap buttons are offered via the optional GameIO.setActions
 * extension wherever the action list is shown.
 */
export class Exploration {
  private readonly io: GameIO;
  private readonly character: Character;
  private dungeonField: Dungeon;
  private currentRoomId: number;
  private previousRoomId: number;
  private bossDefeatedField: boolean;
  /** Direction the player entered the current room from (way back). */
  private enteredFromField: Direction | null;
  /**
   * The run is committed once you leave the floor-1 entrance
   * room for the dungeon proper: the door slams then, and only
   * then. Before that, back/leave in the entrance room returns
   * to town and discards the run. Returning to the entrance
   * mid-run (Skye's blanket) never un-commits it.
   */
  private committedField: boolean;
  /**
   * The persistent town, for quests and Skye at the entrance.
   * Null in isolated tests: quest/Skye hooks simply stay quiet.
   */
  private townField: Town | null = null;
  /** Multiplayer (0.9.0): party room sync, set by Game when hosting. */
  onPartySync: ((rooms: import("../../multiplayer/PartyWorld.js").DungeonRoomInfo[],
    currentRoomId: number, floor: number) => void) | null = null;

  constructor(
    io: GameIO,
    character: Character,
    dungeon: Dungeon,
    currentRoomId: number = dungeon.startId,
    previousRoomId: number = dungeon.startId,
    bossDefeated = false,
    enteredFrom: Direction | null = null,
    committed = false,
  ) {
    this.io = io;
    this.character = character;
    this.dungeonField = dungeon;
    this.currentRoomId = currentRoomId;
    this.previousRoomId = previousRoomId;
    this.bossDefeatedField = bossDefeated;
    this.enteredFromField = enteredFrom;
    // Deeper floors are committed by definition.
    this.committedField = committed || dungeon.floor > 1;
  }

  committed(): boolean {
    return this.committedField;
  }

  /** Floor-1 entrance, not yet committed: back/leave exits to town. */
  private canBackOut(room: Room): boolean {
    return !this.committedField && this.dungeonField.floor === 1
      && room.kind === Room.Kind.START;
  }

  enteredFrom(): Direction | null {
    return this.enteredFromField;
  }

  /** Attach the town (quests, Skye). Call before run(). */
  setTown(town: Town): void {
    this.townField = town;
  }

  /** Skye stands in the entrance room of every floor, alive permitting. */
  private skyeHere(room: Room): boolean {
    return this.townField != null && this.townField.alive(TownNpc.SKYE)
      && room.kind === Room.Kind.START;
  }

  private async printQuestMessages(messages: string[]): Promise<void> {
    for (const message of messages) {
      await Typewriter.Type(message, Style.XP);
    }
  }

  dungeon(): Dungeon {
    return this.dungeonField;
  }

  bossDefeated(): boolean {
    return this.bossDefeatedField;
  }

  private current(): Room {
    return this.dungeonField.room(this.currentRoomId) as Room;
  }

  /** Press-Enter pause + clear; skipped for non-terminal input. */
  private async pauseAndClear(): Promise<boolean> {
    // GameIO.interactive is optional; omitted means interactive (Java default).
    if (this.io.interactive != null && !this.io.interactive()) {
      return true;
    }
    // Fresh Enter only (see Game.pauseAndClear): queued input from
    // while dialogue typed must not clear it unread.
    this.io.setClickableItems?.("", null);
    this.io.discardQueuedInput?.();
    await Typewriter.Type("\nPress Enter to continue...", Style.COMMAND);
    this.io.setActions?.([""]);
    while (true) {
      const started = Date.now();
      const line = await this.io.readLine();
      if (line == null) {
        return false;
      }
      if (this.io.discardQueuedInput == null && Date.now() - started < 200) {
        this.io.setActions?.([""]);
        continue;
      }
      break;
    }
    this.io.clearScreen();
    return true;
  }

  /** Dungeon map panel while exploring and show_map is on, else null. */
  private emitMap(): void {
    // Sky icon only in the uncommitted entrance room: you can
    // still look out the door. Past it, no idea what time it is.
    const room = this.current();
    this.io.setTimeOfDay?.(this.canBackOut(room) && this.townField != null
      ? { phase: this.townField.clock.phase(), label: this.townField.clock.label() }
      : null);
    this.io.setMap?.(
      Settings.showMap
        ? MapView.dungeon(this.dungeonField, this.currentRoomId)
        : null,
    );
    this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
    if (this.onPartySync !== null) {
      const rooms = this.dungeonField.rooms.map((r) => ({
        roomId: r.id,
        floor: this.dungeonField.floor,
        title: r.kind === Room.Kind.START ? "Dungeon Entrance"
          : r.boss ? "Boss Room" : "Dungeon Room",
        description: r.darkUnlit()
          ? "Pitch dark. Shapes, smells, and the party breathing."
          : (r.description || "A dungeon room."),
        exits: [...r.exits].flatMap((direction) => {
          const next = this.dungeonField.neighbor(r, direction);
          return next === null ? [] : [{
            direction: direction.label,
            toRoomId: next.id,
            toTitle: next.visited ? "a room you know" : "unexplored dark",
          }];
        }),
        enemyName: r.hasLiveEnemy() ? r.enemyName : null,
      }));
      this.onPartySync(rooms, this.currentRoomId, this.dungeonField.floor);
    }
  }

  private autosave(): void {
    RunSave.of(
      this.character,
      this.dungeonField,
      this.currentRoomId,
      this.previousRoomId,
      this.bossDefeatedField,
      this.enteredFromField,
      this.committedField,
    ).write();
  }

  /**
   * Tap buttons mirroring the printed action list: exits, back,
   * look/search, and the contextual fight/talk/take/descend/leave.
   * Buttons submit the exact command string, so text input and taps
   * take the identical path through CommandParser.
   */
  private setActionButtons(room: Room): void {
    if (this.io.setActions == null) {
      return;
    }
    const actions: string[] = [];
    for (const direction of Direction.values()) {
      if (room.exits.has(direction)) {
        actions.push(direction.label);
      }
    }
    if (this.canBackOut(room)) {
      actions.push("back");
      actions.push("leave");
    } else if (this.enteredFromField != null && room.exits.has(this.enteredFromField)) {
      actions.push("back");
    }
    actions.push("look around");
    actions.push("search");
    if (room.hasLiveEnemy() && !room.mimic) {
      actions.push("fight");
    }
    if (room.feature != null && !room.featureResolved) {
      actions.push(room.feature === "chest" ? "open chest" : "examine feature");
      if (room.feature === "chest") {
        actions.push("attack chest");
      }
    }
    if (room.npcPresent()) {
      actions.push("talk");
      if (room.npcKind === "wounded") {
        actions.push("heal");
        actions.push("give potion");
      }
      if (room.npcKind === "merchant") {
        actions.push("trade");
      }
    }
    if (room.lootItems.length > 0 || !room.lootCoins.isEmpty()
      || room.droppedItems.length > 0) {
      actions.push("take all");
    }
    if (this.skyeHere(room)) {
      actions.push("talk to Skye");
      actions.push("buyback");
    }
    if (this.townField != null) {
      actions.push("quests");
    }
    if (this.bossDefeatedField && room.kind === Room.Kind.BOSS) {
      actions.push("descend");
      actions.push("leave");
    }
    if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0) {
      actions.push("lay on hands");
    }
    // Usable gear shortcuts (typed equivalents: use <item>).
    const pack = this.character.inventory.items;
    if (!room.hasLiveEnemy()
      && ((!this.dungeonField.bedrollUsed && Gear.has(pack, "Bedroll"))
        || (!this.dungeonField.tentUsed && Gear.has(pack, "Tent")))) {
      actions.push("rest");
    }
    if (this.dungeonField.carriedLight === null && !room.illuminated
      && (Gear.has(pack, "Torch") || Gear.has(pack, "Candle")
      || Gear.has(pack, "Tinderbox")
      || (Gear.has(pack, "Hooded Lantern") && Gear.has(pack, "Oil Flask")))) {
      actions.push(Gear.has(pack, "Torch") ? "light torch"
        : Gear.has(pack, "Hooded Lantern") && Gear.has(pack, "Oil Flask")
          ? "light lantern" : Gear.has(pack, "Candle") ? "light candle"
            : "use tinderbox");
    }
    if (!room.marked && Gear.has(pack, "Chalk")) {
      actions.push("mark");
    }
    if (pack.some((item) => Gear.isFood(item))) {
      actions.push("eat");
    }
    actions.push("inventory");
    actions.push("character");
    actions.push("help");
    actions.push("save");
    actions.push("quit");
    this.io.setActions(actions);
    this.io.setClickableItems?.("", null);
    this.emitMap();
  }

  /**
   * Instant MP class-feature recharge (0.6.0), typed
   * "recharge lay on hands / smite / greater smite / feature".
   * Bare "recharge" lists options with costs. Costs live in
   * Character.rechargeWithMana.
   */
  private async recharge(argument: string): Promise<void> {
    const t = argument.trim().toLowerCase();
    const kind = t === "lay" || t === "lay on hands" || t === "hands"
      || t === "pool" ? "lay"
      : t === "smite" || t === "divine smite" ? "smite"
      : t === "greater" || t === "greater smite" ? "greater"
      : ["feature", "inspiration", "bardic inspiration", "channel",
        "channel divinity", "wild shape", "sorcery", "sorcery point"]
        .includes(t) ? "feature" : null;
    if (kind === null) {
      const options = this.character.rechargeOptions();
      await Typewriter.Type(options.length === 0
        ? "Nothing to recharge: your class features are full (or you have none)."
        : "Recharge what with MP? (you have " + this.character.mana.current
          + " MP) " + options.map((o) => o.label + " -- " + o.cost + " MP")
            .join("; ")
          + ". Type 'recharge lay on hands', 'recharge smite', "
          + "'recharge greater smite', or 'recharge feature'.",
        Style.COMMAND);
      if (options.length > 0) {
        this.io.setActions?.(options.map((o) => "recharge "
          + (o.kind === "lay" ? "lay on hands"
            : o.kind === "greater" ? "greater smite" : o.kind)));
        this.io.setContextChoices?.(options.map((o) => ({
          kind: "recharge", label: o.label,
          command: "recharge " + (o.kind === "lay" ? "lay on hands"
            : o.kind === "greater" ? "greater smite" : o.kind),
          detail: o.cost + " MP, instant",
          disabled: this.character.mana.current < o.cost && o.kind !== "lay",
          disabledReason: "needs " + o.cost + " MP",
        })));
      }
      return;
    }
    const result = this.character.rechargeWithMana(kind);
    await Typewriter.Type(result.message,
      result.ok ? Style.XP : Style.WARNING);
  }

  /**
   * Death check (0.6.0): true when the player is dead for real
   * (0 HP, no revive item). A carried Second-Chance Charm breaks
   * instead and play continues. Every dungeon death path --
   * poison, statue, fountain, combat -- routes through here.
   */
  private async checkDeath(cause: string): Promise<boolean> {
    if (this.character.health.current >= 1) {
      return false;
    }
    if (this.character.tryRevive()) {
      await Typewriter.Type("The Second-Chance Charm breaks instead of you -- "
        + "and you gasp back to life with " + this.character.health.current
        + " HP!", Style.HEALING);
      this.autosave();
      return false;
    }
    this.character.deathCause = cause;
    return true;
  }

  /**
   * Skye gathers this floor's dungeon discards (0.6.0): valuable
   * floor items land on her blanket, worthless ones stay. Called
   * on descend, leave, back-out, and death (Game also sweeps on
   * permadeath). Clears the gathered records.
   */
  gatherDiscardsForSkye(): number {
    if (this.townField == null) {
      return 0;
    }
    let gathered = 0;
    for (const room of this.dungeonField.rooms) {
      if (room.droppedItems.length === 0) {
        continue;
      }
      gathered += this.townField.gatherDungeonDiscards(
        room.droppedItems, this.character.name);
      room.droppedItems = room.droppedItems.filter(
        (d) => DroppedItems.isWorthless(d.name)
          || Quests.isQuestItem(d.name));
    }
    if (gathered > 0) {
      this.townField.save();
    }
    return gathered;
  }

  async run(): Promise<Exploration.Result> {
    // Death bug fix: resuming/entering at 0 HP ends the
    // character unless a revive item burns.
    if (await this.checkDeath("your wounds, on floor "
      + this.dungeonField.floor)) {
      return Exploration.Result.DIED;
    }
    const room = this.current();
    const firstEntry = !room.visited;
    room.visited = true;
    this.character.deepestFloor = Math.max(this.character.deepestFloor, this.dungeonField.floor);
    if (this.townField != null) {
      Quests.placeQuestItems(this.townField, this.dungeonField, this.character);
      if (firstEntry) {
        await this.printQuestMessages(Quests.event(this.townField, this.character,
          "EXPLORE", "", 1));
      }
      await this.printQuestMessages(Quests.refreshProgress(this.townField, this.character));
    }
    this.autosave();
    this.io.clearScreen();
    await this.describeRoom(room, true);

    while (true) {
      await Typewriter.Type("\nWhat would you like to do?", Style.COMMAND);
      const input = await this.io.readLine();
      if (input == null) {
        this.autosave();
        return Exploration.Result.QUIT_SAVED;
      }
      const command = CommandParser.parse(input);
      if (command.type === CommandParser.Type.EMPTY) {
        continue;
      }
      const result = await this.handle(command);
      if (result != null) {
        return result;
      }
      // Scene flow: the command's result stays readable until
      // Enter, then the screen clears and the room is
      // re-described fresh. Pauses are skipped for piped input.
      if (!(await this.pauseAndClear())) {
        this.autosave();
        return Exploration.Result.QUIT_SAVED;
      }
      await this.describeRoom(this.current(), true);
    }
  }

  /** Returns a Result when the run ends, else null to keep exploring. */
  private async handle(
    command: CommandParser.Command,
  ): Promise<Exploration.Result | null> {
    const room = this.current();
    switch (command.type) {
      case CommandParser.Type.EMPTY:
        return null;
      case CommandParser.Type.LOOK:
        if (command.argument.trim() === "" || command.argument === "around") {
          await this.lookAround(room);
          this.autosave();
        } else {
          await this.examine(room, command.argument);
          this.autosave();
        }
        return null;
      case CommandParser.Type.SEARCH:
        return this.search(room);
      case CommandParser.Type.WALK:
        return this.walk(command.argument);
      case CommandParser.Type.TAKE:
        await this.take(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.USE:
        return this.use(room, command);
      case CommandParser.Type.TALK:
        await this.talk(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.FIGHT:
        return this.fight(room, command.argument);
      case CommandParser.Type.INVENTORY:
        this.io.clearScreen();
        await Exploration.printInventory(this.character);
        return null;
      case CommandParser.Type.CHARACTER:
        this.io.clearScreen();
        await Exploration.printCharacter(this.character);
        return null;
      case CommandParser.Type.EQUIP:
        if (command.argument.trim() === "") {
          // Bare "equip" (the web inventory/equip button): the
          // equip screen, same as town. "equip <item>" below is
          // unchanged.
          await this.equipScreen();
        } else {
          await this.equip(command.argument);
        }
        this.autosave();
        return null;
      case CommandParser.Type.DISCARD: {
        // Discard anything (0.6.0): it lands on this room's
        // floor, charges intact, takeable again. Valuable
        // discards are gathered by Skye when the run ends or
        // descends; worthless ones (the improvised rod) stay.
        const wanted = command.argument.replace(/^the /, "").trim();
        const match = Items.matchIn(this.character.inventory.items, wanted);
        if (match.item === null) {
          await Typewriter.Type(match.ambiguous.length > 0
            ? "Which one? " + Exploration.joinNames(match.ambiguous)
              + " -- be more specific."
            : "Nothing by that name in your pack.", Style.WARNING);
        } else {
          this.character.inventory.items.splice(
            this.character.inventory.items.indexOf(match.item), 1);
          room.droppedItems.push(DroppedItems.of(match.item,
            this.townField?.clock.ticks ?? 0, this.character.name));
          await Typewriter.Type("You discard the "
            + Gear.displayName(match.item).toLowerCase()
            + ". It lies on the floor here; 'take "
            + match.item.name.toLowerCase() + "' picks it back up.",
            Style.ITEM);
        }
        this.autosave();
        return null;
      }
      case CommandParser.Type.RECHARGE: {
        await this.recharge(command.argument);
        this.autosave();
        return null;
      }
      case CommandParser.Type.UNEQUIP:
        await Typewriter.Type(this.character.inventory.unequip(command.argument));
        this.character.recalculateAC();
        this.autosave();
        return null;
      case CommandParser.Type.LAY_ON_HANDS:
        await this.layOnHands(command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.RECOVER: {
        const recovered = this.character.arcaneRecovery();
        await Typewriter.Type(
          recovered < 0
            ? "Arcane Recovery is a Wizard feature, once per long rest."
            : recovered === 0
              ? "No spent slots to recover."
              : "Arcane Recovery: " + recovered + " slot(s) restored from your spellbook.",
        );
        this.autosave();
        return null;
      }
      case CommandParser.Type.STEAL: {
        const stealResult = await this.stealFromNpc(room);
        this.autosave();
        return stealResult;
      }
      case CommandParser.Type.GIVE:
        await this.givePotion(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.HEAL:
        await this.healWounded(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.CAST:
        await this.castExploration(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.QUESTS:
        await this.questCommand(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.BUY:
        if (this.merchantHere(room) && !this.skyeHere(room)) {
          await this.merchantTrade(room, command.argument);
          this.autosave();
          return null;
        }
        return this.buyFromSkye(room, command.argument);
      case CommandParser.Type.TRADE:
        await this.merchantTrade(room, command.argument);
        this.autosave();
        return null;
      case CommandParser.Type.MAP:
        this.io.clearScreen();
        // Explicit request shows the map even while show_map is off.
        this.io.setMap?.(MapView.dungeon(this.dungeonField, this.currentRoomId));
        await Typewriter.TypeInstant(
          MapView.ascii(MapView.dungeon(this.dungeonField, this.currentRoomId)),
          Style.EXIT,
        );
        return null;
      case CommandParser.Type.HELP:
        this.io.clearScreen();
        await this.printHelp();
        return null;
      case CommandParser.Type.SAVE:
        this.autosave();
        await Typewriter.Type("Run saved. You can quit and resume this dungeon later.");
        return null;
      case CommandParser.Type.QUIT:
        this.autosave();
        await Typewriter.Type(
          "You make camp in the dark and rest. (Run saved; resume it from the title.)",
        );
        // Farewell pause before the title screen clears it.
        await this.pauseAndClear();
        return Exploration.Result.QUIT_SAVED;
      case CommandParser.Type.DESCEND:
        return this.descend(room);
      case CommandParser.Type.SETTINGS:
        if (!(await SettingsMenu.open(this.io, command.argument))) {
          this.autosave();
          return Exploration.Result.QUIT_SAVED;
        }
        return null;
      case CommandParser.Type.BACK:
        return this.goBack(room);
      case CommandParser.Type.LEAVE:
        // "leave" banks loot only in the defeated boss's chamber
        // (and at the descend/leave prompt). In the uncommitted
        // entrance room it backs out to town. In free exploration
        // it is a back shortcut -- including leaving a wounded
        // NPC be, which is just walking back the way you came.
        if (this.canBackOut(room)) {
          return this.backOut();
        }
        if (this.bossDefeatedField && room.kind === Room.Kind.BOSS) {
          return this.leave(room);
        }
        return this.goBack(room);
      default:
        await Typewriter.Type(
          'I don\'t understand "' + command.argument + '". Try one of these: ' + this.actionList(room),
          Style.WARNING,
        );
        return null;
    }
  }

  // ------------------------------------------------------------------
  // Room presentation
  // ------------------------------------------------------------------

  /**
   * Describe a room at its dynamic-text tier: first description
   * at base speed, re-descriptions/revisits faster, looked-around
   * or examined rooms fastest. Per run, in the .run save.
   */
  /** Description state for a room: who/what is here right now. */
  private dungeonDescriptionState(room: Room): DungeonDescriptionState {
    return {
      keyText: room.description + "|" + room.lookDescription,
      floor: this.dungeonField.floor,
      roomId: room.id,
      kind: room.kind,
      feature: room.feature,
      featureResolved: room.featureResolved,
      enemyAlive: room.hasLiveEnemy(),
      boss: room.boss,
      bossDefeated: this.bossDefeatedField,
      mimic: room.mimic,
      npcKind: room.npcKind,
      npcPresent: room.npcPresent(),
      lootPresent: room.lootItems.length > 0 || !room.lootCoins.isEmpty(),
      searched: room.searched,
      lit: room.lit,
      dark: room.dark,
      npcDead: room.npcDead,
      enemyName: room.enemyName,
      canLight: this.character.knownSpells.some(
        spell => spell.toLowerCase() === "light"),
      darkvision: this.character.hasDarkvision(),
    };
  }

  /** Authored light tier here: lit / dim (darkvision) / pitch. */
  private lightTier(room: Room): "lit" | "dim" | "pitch" {
    return Descriptions.lightMode(this.dungeonDescriptionState(room));
  }

  /** Narrator-facing light mode for this room. */
  private narratorLight(room: Room): LightMode {
    const tier = this.lightTier(room);
    return tier === "pitch" ? "pitch-black"
      : tier === "dim" ? "darkvision-dim" : "lit";
  }

  /** Real interactables here, for narrator fencing. */
  private roomFeatures(room: Room): string[] {
    return room.feature != null ? [room.feature] : [];
  }

  /**
   * Context choices for UI popups: examinables, the room NPC,
   * visible loot, and known spells.
   */
  private emitRoomContext(room: Room): void {
    const choices: ContextChoice[] = [];
    // Pitch black: clickable rows must not leak names the player
    // cannot see (loot, enemy, feature). Exits/walls are touchable;
    // dim (darkvision) sees shapes, so rows stay.
    const pitch = this.lightTier(room) === "pitch";
    for (const target of this.roomExaminables(room)) {
      if (pitch && !/exit|walls/i.test(target.name())) {
        continue;
      }
      choices.push({ kind: "examinable", label: target.name(),
        command: "examine " + target.name().toLowerCase() });
    }
    if (room.npcPresent()) {
      choices.push({ kind: "npc", label: room.npcName as string,
        command: "talk", detail: room.npcKind ?? undefined });
      if (room.npcKind === "merchant") {
        choices.push({ kind: "service", label: "Trade with " + room.npcPersonalName,
          command: "trade", detail: "finite stock, dungeon prices" });
        for (const stockName of room.npcStock) {
          const item = Items.byName(stockName);
          if (item != null) {
            const price = this.merchantPriceCopper(room, item);
            const afford = this.character.inventory.coins().totalCopper() >= price;
            choices.push({ kind: "item", label: "Buy " + item.name,
              command: "buy " + item.name.toLowerCase(),
              detail: Money.describeCopper(price),
              disabled: !afford,
              disabledReason: afford ? undefined : "can't afford it" });
          }
        }
      }
    }
    for (const group of pitch ? [] : groupNames(room.lootItems)) {
      choices.push({ kind: "item", label: group.label,
        command: "take " + group.name.toLowerCase(),
        detail: "lying in the open" });
    }
    for (const dropped of pitch ? [] : room.droppedItems) {
      choices.push({ kind: "item", label: DroppedItems.label(dropped),
        command: "take " + dropped.name.toLowerCase(),
        detail: "discarded here"
          + (dropped.source !== "" ? " by " + dropped.source : "") });
    }
    if (!pitch && !room.lootCoins.isEmpty()) {
      choices.push({ kind: "item", label: "coins", command: "take coins",
        detail: room.lootCoins.describe() });
    }
    for (const spell of this.character.knownSpells) {
      choices.push({ kind: "spell", label: spell,
        command: "cast " + spell.toLowerCase() });
    }
    // Clickable use rows for carried gear (typed: use <item>),
    // one row per identical stack (charges distinct).
    for (const group of groupItems(this.character.inventory.items)) {
      const item = group.item;
      const def = Gear.def(item.name);
      if (item instanceof ItemPotion) {
        choices.push({ kind: "item", label: "Use " + group.label,
          command: "use " + item.name.toLowerCase(),
          detail: (item.type === ItemPotion.PotionType.HEALTH_POTION
            ? "heals " : "restores ") + item.level.getValue() });
        continue;
      }
      if (def == null || def.kind === "weapon") {
        continue;
      }
      const freeThrow = Gear.isThrowable(item)
        && room.hasLiveEnemy() && !room.mimic;
      choices.push({ kind: "item",
        label: freeThrow ? "Throw " + group.label + " (free)"
          : "Use " + group.label,
        command: freeThrow
          ? "throw " + item.name.toLowerCase()
          : "use " + item.name.toLowerCase(),
        detail: freeThrow
          ? "free throw before combat starts; " + def.detail
          : def.detail });
    }
    if (this.skyeHere(room) && this.townField != null) {
      choices.push({ kind: "npc", label: TownNpc.SKYE.fullName(),
        command: "talk to skye",
        detail: Town.opinionLabel(this.townField.opinion(TownNpc.SKYE)) });
      for (const [name, count] of this.townField.skyeStockGrouped()) {
        const item = Items.byName(name);
        if (item != null) {
          const price = this.townField.skyeEffectivePriceCopper(item);
          const afford =
            this.character.inventory.coins().totalCopper() >= price;
          choices.push({ kind: "buyback",
            label: item.name + (count > 1 ? " x" + count : ""),
            command: "buy " + item.name.toLowerCase(),
            detail: (price === 0 ? "FREE" : Money.describeCopper(price)),
            disabled: !afford,
            disabledReason: afford ? undefined : "can't afford it" });
        }
      }
      for (const quest of this.townField.activeQuests) {
        if (quest.complete() && quest.giver === TownNpc.SKYE.name
          && quest.acceptedBy === this.character.name) {
          choices.push({ kind: "quest", label: "Turn in: " + quest.title,
            command: "turn in " + quest.title.toLowerCase(), detail: "to Skye" });
        }
      }
    }
    if (this.townField != null) {
      choices.push({ kind: "quest", label: "Quest log", command: "quests",
        detail: this.townField.activeQuests.length + " active" });
    }
    this.io.setContextChoices?.(choices);
  }

  private async describeRoom(room: Room, full: boolean): Promise<void> {
    const tier = DynamicText.roomTier(room.descriptionsShown, room.lookedAround, room.examined);
    room.descriptionsShown++;
    Typewriter.pushDelay(DynamicText.delayMs(tier));
    try {
      await this.describeRoomBody(room, full);
    } finally {
      Typewriter.popDelay();
    }
  }

  private async describeRoomBody(room: Room, full: boolean): Promise<void> {
    this.io.setTitle(
      RPGGame.GAME_NAME + " " +
        RPGGame.VERSION +
        " -- Floor " +
        this.dungeonField.floor +
        " -- " +
        this.character.name +
        " HP: " +
        this.character.health.current +
        "/" +
        this.character.health.max,
    );
    await Typewriter.Type("\n-- Floor " + this.dungeonField.floor + " --", Style.TITLE);
    const descriptionState = this.dungeonDescriptionState(room);
    const tier = Descriptions.lightMode(descriptionState);
    if (tier !== "lit") {
      // Dark until lit, three tiers (0.7.1): pitch black is terse
      // and non-visual; darkvision dim gives shapes/outlines so
      // you can navigate and spot enemies, but search/loot detail
      // still needs real light. The narrator is told the light
      // mode and fenced against inventing light sources.
      const canned = tier === "dim"
        ? Descriptions.dungeonDim(descriptionState)
        : Descriptions.dungeonDark(descriptionState);
      await Typewriter.Type(await narrate({key:"dungeon|"+this.dungeonField.floor+"|"+room.x+","+room.y+"|entry|"+tier,place:"dungeon floor "+this.dungeonField.floor,kind:"dungeon room",canned,exits:[...room.exits.keys()].map(d=>d.label),present:room.hasLiveEnemy()&&!room.mimic?[room.enemyName as string]:[],items:[...room.lootItems],features:this.roomFeatures(room),light:this.narratorLight(room)}));
    } else {
      const entry = Descriptions.dungeonEntryOverride(descriptionState);
      const showLook = room.lookedAround && room.lookDescription != null && room.lookDescription.trim() !== "";
      if (Settings.aiNarrator) {
        // One combined scene, as in town: entry+look tiers printed
        // back to back doubled every room under the narrator.
        const canned = (entry ?? room.description) + " " + Descriptions.dungeonConcise(descriptionState)
          + (showLook ? " " + room.lookDescription + " " + Descriptions.dungeonLook(descriptionState) : "");
        await Typewriter.Type(await narrate({key:"dungeon|"+this.dungeonField.floor+"|"+room.x+","+room.y+(showLook?"|look":"|entry")+"|lit",place:"dungeon floor "+this.dungeonField.floor,kind:showLook?"dungeon look around":"dungeon room",canned,exits:[...room.exits.keys()].map(d=>d.label),present:room.hasLiveEnemy()?[room.enemyName as string]:[],items:[...room.lootItems],features:this.roomFeatures(room),light:"lit",full:showLook}));
      } else {
        await Typewriter.Type((entry ?? room.description) + " " + Descriptions.dungeonConcise(descriptionState));
        if (showLook) {
          await Typewriter.Type(room.lookDescription + " " + Descriptions.dungeonLook(descriptionState));
        }
      }
    }
    if (this.enteredFromField != null && room.exits.has(this.enteredFromField)) {
      await Typewriter.Type(
        "You entered from the " + this.enteredFromField.label + " (the way back).",
        Style.EXIT,
      );
    }
    if (room.hasLiveEnemy() && !room.mimic) {
      const weapon =
        room.enemyActions.length === 0
          ? ""
          : " It carries a " + room.enemyActions[0].split("|")[0].toLowerCase() + ".";
      await Typewriter.Type(
        tier === "pitch"
          ? "Something breathes in the dark with you, slow and "
            + "deliberate. It knows you are here. ('fight' to engage, "
            + "or bring light to see what it is.)"
          : tier === "dim"
            ? "Darkvision picks out a " + (room.enemyName as string).toLowerCase()
              + " in the grey, watching you. Its weapon is only a shape."
            : room.boss
              ? room.enemyName + " rises to meet you!" + weapon
              : "A " + (room.enemyName as string).toLowerCase() + " lurks here, watching you." + weapon,
        Style.ENEMY,
      );
    }
    if (room.npcPresent() && tier !== "lit") {
      await Typewriter.Type(
        tier === "pitch"
          ? "Someone is here in the black with you; you can hear "
            + "them shift, waiting. ('talk' to address them.)"
          : "A person's outline waits in the grey. Darkvision "
            + "cannot name them; 'talk' can.",
        Style.NPC,
      );
    } else if (room.npcPresent()) {
      await Typewriter.Type(
        "Here you see " +
          room.npcName +
          " (level " +
          room.npcLevel +
          " " +
          room.npcSheet().classTitle() +
          ")" +
          (room.npcReturning ? " -- you have met before." : "") +
          ".",
        Style.NPC,
      );
      if ("merchant" === room.npcKind) {
        await Typewriter.Type(
          "A dungeon merchant, pack open: finite stock at dungeon prices. "
            + "'trade' to browse, 'buy <item>', 'sell <item>'.",
          Style.NPC,
        );
      }
      if ("wounded" === room.npcKind) {
        await Typewriter.Type(
          "They are hurt: " +
            room.npcHp +
            "/" +
            room.npcMaxHp +
            " HP. Talk to them, heal them, give a potion, or leave them be.",
          Style.WARNING,
        );
      }
    }
    if (this.skyeHere(room) && this.townField != null) {
      await Typewriter.Type("Skye the Recovery Broker is here by the stairs, blanket "
        + "spread" + (this.townField.skyeStock.length === 0 ? " and bare."
            : ": " + this.townField.skyeStockSummary() + ".")
        + " Returning here to talk or buy does not end the run. "
        + "('talk to Skye', 'buy <item>')", Style.NPC);
    }
    if (room.kind === Room.Kind.START && this.dungeonField.floor === 1) {
      await Typewriter.Type(this.canBackOut(room)
        ? "The stairs up are still open behind you. 'back' or 'leave' "
          + "returns to town and discards this run; step deeper and the "
          + "entrance door slams shut -- then only the boss lets you out."
        : "The entrance door is sealed behind you. Skye keeps this room; "
          + "leaving the dungeon still means beating the boss.",
        Style.WARNING);
    }
    if (room.placedLight === "candle") {
      await Typewriter.Type("Your candle burns here, steady and patient; "
        + "it will still be burning whenever you return to this room.",
        Style.ITEM);
    } else if (room.illuminated) {
      const carried = this.dungeonField.carriedLight;
      await Typewriter.Type(carried !== null && room.carriedLit
        ? "Your " + carried.kind + " light fills this room ("
          + carried.roomsLeft + " room"
          + (carried.roomsLeft === 1 ? "" : "s") + " of light left); "
          + "every corner is accounted for."
        : "Your light fills this room; every corner is accounted for.",
        Style.ITEM);
    }
    if (this.dungeonField.ally !== null && !this.dungeonField.ally.down
      && room.kind === Room.Kind.BOSS && room.hasLiveEnemy()) {
      await Typewriter.Type(this.dungeonField.ally.name
        + " is here, weapon ready, watching the boss. "
        + "\"Together, then.\"", Style.NPC);
    }
    if (room.marked) {
      await Typewriter.Type("Your chalk mark is on the wall here.", Style.ITEM);
    }
    if (room.hazard != null) {
      await Typewriter.Type("Your scattered " + room.hazard.toLowerCase()
        + " wait for unwary feet.", Style.ITEM);
    }
    if (this.character.poisoned) {
      await Typewriter.Type("Poison burns in your veins. Antitoxin, rest, "
        + "or Mousey can cure it.", Style.WARNING);
    }
    if (room.lootItems.length > 0 || !room.lootCoins.isEmpty()
      || room.droppedItems.length > 0) {
      const visible: string[] = groupNames(room.lootItems)
        .map((group) => group.label);
      for (const dropped of room.droppedItems) {
        visible.push(DroppedItems.label(dropped) + " (discarded"
          + (dropped.source !== "" ? " by " + dropped.source : "") + ")");
      }
      if (!room.lootCoins.isEmpty()) {
        visible.push(room.lootCoins.describe() + " in loose coins");
      }
      if (tier === "pitch") {
        await Typewriter.Type("Your boot nudges something on the "
          + "floor. In pitch black you cannot tell what it is; "
          + "bring light, or feel for it with 'take all'.", Style.ITEM);
      } else if (tier === "dim") {
        await Typewriter.Type("Darkvision shows shapes on the floor: "
          + visible.join(", ") + ". (Outlines only -- real light "
          + "would name them properly.)", Style.ITEM);
      } else {
        await Typewriter.Type("You can see: " + visible.join(", ") + ".", Style.ITEM);
      }
    }
    const exits: string[] = [];
    for (const direction of Direction.values()) {
      if (room.exits.has(direction)) {
        exits.push(direction.label + (direction === this.enteredFromField ? " (back)" : ""));
      }
    }
    // Exits in chat only when the map is hidden; the map panel
    // carries them otherwise.
    if (!Settings.showMap) {
      await Typewriter.Type("Exits: " + exits.join(", ") + ".", Style.EXIT);
    }
    if (full) {
      if (printsActionOptions(this.io)) {
        await Typewriter.Type("Actions: " + this.actionList(room), Style.COMMAND);
      }
      this.setActionButtons(room);
      this.emitRoomContext(room);
    }
  }

  /**
   * "look around": the detailed version. Seeded room detail plus
   * dynamic close-ups -- feature, enemy weapon, NPC, a hint that
   * something hidden might be here (without giving it away), and
   * what each exit feels like.
   */
  private async lookAround(room: Room): Promise<void> {
    room.lookedAround = true;
    // The expanded description is the big one: familiar tier.
    Typewriter.pushDelay(DynamicText.delayMs(DynamicText.Tier.FAMILIAR));
    try {
      await this.lookAroundBody(room);
    } finally {
      Typewriter.popDelay();
    }
  }

  private async lookAroundBody(room: Room): Promise<void> {
    await Typewriter.Type("\nYou look around carefully.", Style.TITLE);
    if (this.character.className() === "Ranger") {
      await Typewriter.Type(
        "Tracking: " +
          this.bossHint(room, this.dungeonField.bossRoom()) +
          " Favored prey sign is fresh here.",
        Style.XP,
      );
    }
    const descriptionState = this.dungeonDescriptionState(room);
    const tier = Descriptions.lightMode(descriptionState);
    if (tier !== "lit") {
      // Looking around unlit: pitch = senses other than sight;
      // dim = grey shapes. Detail/searching wait for real light.
      const canned = tier === "dim"
        ? Descriptions.dungeonDim(descriptionState, true)
        : Descriptions.dungeonDark(descriptionState, true);
      await Typewriter.Type(await narrate({key:"dungeon|"+this.dungeonField.floor+"|"+room.x+","+room.y+"|look|"+tier,place:"dungeon floor "+this.dungeonField.floor,kind:"dungeon look around",canned,exits:[...room.exits.keys()].map(d=>d.label),present:room.hasLiveEnemy()&&!room.mimic?[room.enemyName as string]:[],items:[...room.lootItems],features:this.roomFeatures(room),light:this.narratorLight(room),full:true}));
    } else if (room.lookDescription != null && room.lookDescription.trim() !== "") {
      await Typewriter.Type(await narrate({key:"dungeon|"+this.dungeonField.floor+"|"+room.x+","+room.y+"|look|lit",place:"dungeon floor "+this.dungeonField.floor,kind:"dungeon look around",canned:room.lookDescription + " " + Descriptions.dungeonLook(descriptionState),exits:[...room.exits.keys()].map(d=>d.label),present:[],items:[...room.lootItems],features:this.roomFeatures(room),light:"lit",full:true}));
    } else {
      // Run saves from before look descriptions existed.
      const entry = Descriptions.dungeonEntryOverride(descriptionState);
      await Typewriter.Type((entry ?? room.description) + " "
        + Descriptions.dungeonLook(descriptionState));
    }
    if (tier === "lit" && room.hasLiveEnemy() && !room.mimic) {
      const weapon =
        room.enemyActions.length === 0
          ? "its claws"
          : "a " + room.enemyActions[0].split("|")[0].toLowerCase();
      await Typewriter.Type(
        "The " +
          (room.enemyName as string).toLowerCase() +
          " is armed with " +
          weapon +
          " -- only that, but it looks practiced. (" +
          room.enemyHp +
          " HP)",
        Style.ENEMY,
      );
    }
    if (room.npcPresent() && tier !== "lit") {
      await Typewriter.Type(
        tier === "pitch"
          ? "By ear: someone breathing, shifting their weight, "
            + "waiting to see what you'll do."
          : "Up close, darkvision still only gives you an outline; "
            + "talk to them for the rest.",
        Style.NPC,
      );
    } else if (room.npcPresent()) {
      await Typewriter.Type(
        "Up close: " +
          room.npcName +
          (room.npcTalked ? ", already spoken with." : ", waiting to see what you'll do."),
        Style.NPC,
      );
      await Typewriter.Type(room.npcSheet().sheet(room.npcHp, room.npcOpinion), Style.NPC);
    }
    const hiddenHere = room.hiddenItems.length > 0 || !room.hiddenCoins.isEmpty();
    if (tier === "lit" && hiddenHere && !(room.feature != null && room.feature === "chest")) {
      await Typewriter.Type(
        room.searched
          ? "Something about this room still feels unfinished, as if you missed a spot."
          : "One patch of floor/wall/shadow looks subtly wrong, as if disturbed long ago. " +
              "Searching might turn something up.",
        Style.WARNING,
      );
    } else if (room.searched) {
      await Typewriter.Type("You've already searched here thoroughly.");
    }
    for (const direction of Direction.values()) {
      if (room.exits.has(direction)) {
        const next = this.dungeonField.neighbor(room, direction);
        const feel = next != null && next.visited ? "a way you've been"
          : tier === "pitch" ? "a draft in the black"
          : tier === "dim" ? "a grey opening, unexplored"
          : "unexplored dark";
        const back = direction === this.enteredFromField ? " (the way back)" : "";
        await Typewriter.Type("To the " + direction.label + ": " + feel + back + ".", Style.EXIT);
      }
    }
  }

  /** Everything examinable in a room, dynamic bits current. */
  private roomExaminables(room: Room): Examine.Target[] {
    const targets: Examine.Target[] = [];
    if (room.feature != null) {
      targets.push(
        new Examine.Target(
          room.feature,
          ["feature"],
          room.featureResolved
            ? "The " + room.feature + " has given up its secrets."
            : "The " +
                room.feature +
                " invites interaction: " +
                (room.feature === "chest"
                  ? "'open chest' -- carefully."
                  : "'use <item> on " + room.feature + "'."),
        ),
      );
    }
    if (room.hasLiveEnemy()) {
      const weapon =
        room.enemyActions.length === 0
          ? "its claws"
          : "a " + room.enemyActions[0].split("|")[0].toLowerCase();
      targets.push(
        new Examine.Target(
          room.enemyName as string,
          ["enemy", "monster", room.boss ? "boss" : "creature"],
          room.mimic
            ? "It looks like a treasure chest. It is doing a very good job of that."
            : "The " +
                (room.enemyName as string).toLowerCase() +
                ", armed with " +
                weapon +
                " -- only that, but practiced. " +
                room.enemyHp +
                "/" +
                room.enemyMaxHp +
                " HP. 'fight' to engage.",
        ),
      );
    }
    if (room.npcPresent()) {
      targets.push(
        new Examine.Target(
          room.npcName as string,
          [room.npcPersonalName == null ? "adventurer" : room.npcPersonalName, "adventurer", "npc",
            ...(room.npcKind === "merchant" ? ["merchant", "trader"] : [])],
          room.npcSheet().sheet(room.npcHp, room.npcOpinion),
        ),
      );
    }
    if (room.npcPresent() && room.npcKind === "merchant") {
      targets.push(new Examine.Target("merchant's pack", ["pack", "stock", "wares"],
        room.npcStock.length === 0 ? "The pack is empty. Sold out, down here, of all places."
          : "On offer: " + room.npcStock.join(", ") + ". 'trade' for prices."));
    }
    if (this.skyeHere(room) && this.townField != null) {
      targets.push(
        new Examine.Target(
          TownNpc.SKYE.fullName(),
          ["Skye", "broker", "recovery broker", "blanket"],
          TownNpc.SKYE.sheet(this.townField.state(TownNpc.SKYE).currentHp,
            this.townField.opinion(TownNpc.SKYE)),
        ),
      );
    }
    for (const group of groupNames(room.lootItems)) {
      targets.push(
        new Examine.Target(
          group.name,
          ["loot"],
          group.label + ", lying in the open. 'take "
            + group.name.toLowerCase() + "' for one.",
        ),
      );
    }
    if (!room.lootCoins.isEmpty()) {
      targets.push(
        new Examine.Target(
          "coins",
          ["coin", "loot"],
          room.lootCoins.describe() + " in loose coins. 'take coins'.",
        ),
      );
    }
    for (const direction of Direction.values()) {
      if (room.exits.has(direction)) {
        const next = this.dungeonField.neighbor(room, direction);
        targets.push(
          new Examine.Target(
            direction.label + " exit",
            [direction.label, "door", "exit", "passage"],
            "To the " +
              direction.label +
              ": " +
              (next != null && next.visited ? "a way you've been." : "unexplored dark.") +
              (direction === this.enteredFromField ? " (the way back)" : ""),
          ),
        );
      }
    }
    targets.push(
      new Examine.Target(
        "walls",
        ["wall", "floor", "shadow", "ceiling", "room"],
        room.searched
          ? "You've already searched here thoroughly."
          : "Old stone, older damp. 'search' might turn something up.",
      ),
    );
    return targets;
  }

  /** "examine X": feature, enemy, NPC, loot, exits, scenery. */
  private async examine(room: Room, query: string): Promise<void> {
    const q = Examine.normalize(query.startsWith("at ") ? query.substring(3) : query);
    const targets = this.roomExaminables(room);
    const result = Examine.match(targets, q);
    switch (result.kind()) {
      case Examine.Kind.FOUND: {
        const target = result.target() as Examine.Target;
        const tier = this.lightTier(room);
        const touchable = /exit|wall/i.test(target.name());
        if (tier === "pitch" && !touchable) {
          await Typewriter.Type("\nPitch black: you cannot make out "
            + "the " + target.name().toLowerCase() + " at all. "
            + "Sound and touch are all you have here; bring light "
            + "for detail.", Style.WARNING);
        } else if (tier === "dim" && !touchable) {
          await Typewriter.Type("\nDarkvision gives you the outline "
            + "of the " + target.name().toLowerCase() + " and no "
            + "more: grey shape, no color, no fine detail. Real "
            + "light would tell you the rest.");
        } else {
          await Typewriter.Type("\n" + target.text()
            // Close-look detail only with real light.
            + (tier !== "lit" ? "" : Descriptions.examineDetail(
              this.dungeonField.floor + "|" + room.id + "|" + room.description,
              target.name(), target.text())));
        }
        // Examining something makes the room familiar:
        // its description types fastest from now on.
        room.examined = true;
        break;
      }
      case Examine.Kind.AMBIGUOUS: {
        const names: string[] = [];
        for (const candidate of result.candidates()) {
          names.push(candidate.name());
        }
        await Typewriter.Type(
          "Which do you mean: " + names.join(", ") + "? Examine one by its fuller name.",
          Style.WARNING,
        );
        break;
      }
      default: {
        const names: string[] = [];
        for (const target of targets) {
          names.push(target.name());
        }
        await Typewriter.Type(
          'You don\'t see "' +
            query +
            '" here. Try \'look around\', or examine: ' +
            names.join(", ") +
            ".",
          Style.WARNING,
        );
        break;
      }
    }
  }

  private actionList(room: Room): string {
    const actions: string[] = [];
    actions.push("look around");
    actions.push("examine <thing>");
    actions.push("search");
    if (room.hasLiveEnemy() && !room.mimic) {
      actions.push("fight");
    }
    if (room.feature != null && !room.featureResolved) {
      actions.push(room.feature === "chest" ? "open chest" : "use <item> on " + room.feature);
      if (room.feature === "chest") {
        actions.push("attack chest");
      }
    }
    if (room.npcPresent()) {
      actions.push("talk");
      if ("wounded" === room.npcKind) {
        actions.push("heal");
        actions.push("give potion");
      }
      if ("merchant" === room.npcKind) {
        actions.push("trade");
        actions.push("buy <item>");
        actions.push("sell <item>");
      }
    }
    if (room.lootItems.length > 0 || !room.lootCoins.isEmpty()
      || room.droppedItems.length > 0) {
      actions.push("take <item>");
    }
    const exits: string[] = [];
    for (const direction of Direction.values()) {
      if (room.exits.has(direction)) {
        exits.push(direction.label);
      }
    }
    actions.push("walk " + exits.join("/"));
    if (this.canBackOut(room)) {
      actions.push("back (to town)");
      actions.push("leave (to town)");
    } else if (this.enteredFromField != null && room.exits.has(this.enteredFromField)) {
      actions.push("back");
    }
    if (this.bossDefeatedField && room.kind === Room.Kind.BOSS) {
      actions.push("descend");
      actions.push("leave");
    }
    if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0) {
      actions.push("lay on hands");
    }
    if (this.character.isCaster() && this.character.knownSpells.length > 0) {
      actions.push("cast <spell>");
    }
    if (this.skyeHere(room)) {
      actions.push("talk to Skye");
      actions.push("buy <item>");
    }
    actions.push("quests");
    actions.push("inventory");
    actions.push("help");
    actions.push("save");
    actions.push("quit");
    return actions.join(", ");
  }

  /** Paladin Lay on Hands out of combat. Blank amount = as much as helps. */
  private async layOnHands(argument: string): Promise<void> {
    const room = this.current();
    if (room.npcPresent() && "wounded" === room.npcKind) {
      await this.healWounded(room, argument);
      return;
    }
    if (!this.character.isPaladin()) {
      await Typewriter.Type("Only paladins can lay on hands.", Style.WARNING);
      return;
    }
    const missing = this.character.health.max - this.character.health.current;
    let amount = Math.min(this.character.layOnHandsRemaining(), missing);
    if (argument != null && argument.trim() !== "") {
      const parsed = Exploration.parseJavaInt(argument.trim());
      if (parsed == null) {
        await Typewriter.Type("Heal how much? lay on hands <amount>", Style.WARNING);
        return;
      }
      amount = parsed;
    }
    const healed = this.character.layOnHands(amount);
    if (healed <= 0) {
      await Typewriter.Type(
        this.character.layOnHandsRemaining() <= 0
          ? "Your lay on hands pool is empty. Rest in town to restore it."
          : "You're already at full health.",
        Style.WARNING,
      );
      return;
    }
    await Typewriter.Type(
      "You lay a " +
        (this.character.isFallenPaladin() ? "cold, dark" : "glowing") +
        " hand on your wounds and recover " +
        healed +
        " HP. (Pool left: " +
        this.character.layOnHandsRemaining() +
        ")",
      Style.HEALING,
    );
  }

  /** Java Integer.parseInt: optional sign + digits only, else null. */
  private static parseJavaInt(text: string): number | null {
    if (!/^[+-]?\d+$/.test(text)) {
      return null;
    }
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : null;
  }

  private async printHelp(): Promise<void> {
    await Typewriter.Type("\nCommands:", Style.TITLE);
    await Typewriter.Type("  look / look around     describe the room again (expanded once looked)");
    await Typewriter.Type("  examine <thing>        look closely (x <thing>, look at <thing>)");
    await Typewriter.Type("  search                 hunt for hidden loot or secrets");
    await Typewriter.Type("  walk north (or n)      move; go/move and bare directions work too");
    await Typewriter.Type("  back / go back         return the way you came (leave works too,");
    await Typewriter.Type("                         except in the boss chamber, where it banks loot;");
    await Typewriter.Type("                         in the entrance room before you commit,");
    await Typewriter.Type("                         back/leave returns to town instead)");
    await Typewriter.Type("  take <item>            pick up visible loot (take all works)");
    await Typewriter.Type("  use <item>             drink a potion, eat food, light a torch, etc.");
    await Typewriter.Type("  rest / mark / throw <item>  bedroll and tent rest (once each per run), chalk-mark, throw a vial (free before combat)");
    await Typewriter.Type("  eat / light torch      food and light shortcuts (lit rooms search better)");
    await Typewriter.Type("  use <item> on <thing>  interact with a room feature");
    await Typewriter.Type("  open chest             ...carefully. Some chests bite.");
    await Typewriter.Type("  attack chest           strike first, in case it bites. A real chest just dents.");
    await Typewriter.Type("  talk                   converse with whoever is here (ask <name> about home/seen/warning)");
    await Typewriter.Type("  heal / give potion     help a wounded adventurer");
    await Typewriter.Type("  fight                  start combat with the room's enemy");
    await Typewriter.Type("  inventory / character  your pack, purse, and stats");
    await Typewriter.Type("  equip <item>           wield/wear something from your pack");
    await Typewriter.Type("  unequip <item>         put it back in your pack");
    await Typewriter.Type("  lay on hands [amount]  paladin healing pool (restores at inn rest)");
    await Typewriter.Type("  cast <spell>           cast a known spell (heals work on wounded NPCs)");
    await Typewriter.Type("  descend / leave        after the boss: go deeper, or bank your loot");
    await Typewriter.Type("  quests / journal       bounty-board quest log (accept at a town notice board)");
    await Typewriter.Type("  buy <item>             at the entrance room, buy back from Skye");
    await Typewriter.Type("  trade / buy / sell     with a dungeon merchant, when one is here");
    await Typewriter.Type("  map                    discovered rooms only ('map off' swaps in your paper sheet)");
    await Typewriter.Type("  save / quit            save the run and stop; resume later");
    await Typewriter.Type("  settings               text speed, dynamic text, units, color");
    await Typewriter.Type("                         (known rooms describe faster; 'dynamic off' stops that)");
    await Typewriter.Type("\nDeath is permanent. Once you leave the entrance room,");
    await Typewriter.Type("the door slams and leaving means beating the boss.");
  }

  // ------------------------------------------------------------------
  // Movement and combat
  // ------------------------------------------------------------------

  private async walk(argument: string): Promise<Exploration.Result | null> {
    const direction = Direction.parse(argument.replace("the ", "").trim());
    if (direction == null) {
      await Typewriter.Type(
        "Walk which way? (" + this.exitLabels(this.current()) + ")",
        Style.WARNING,
      );
      return null;
    }
    const next = this.dungeonField.neighbor(this.current(), direction);
    if (next == null) {
      await Typewriter.Type("There's no exit to the " + direction.label + ".", Style.WARNING);
      return null;
    }
    const committing = this.canBackOut(this.current());
    const leavingRoom = this.current();
    this.previousRoomId = this.currentRoomId;
    this.currentRoomId = next.id;
    // Carried light (0.6.0): entering a room spends a cycle;
    // the room left behind goes dark again unless a placed
    // light (candle/tinderbox/spell) holds it.
    const carried = this.dungeonField.carriedLight;
    if (carried !== null) {
      if (leavingRoom.carriedLit && leavingRoom.placedLight === null
        && leavingRoom.dark) {
        leavingRoom.lit = false;
        leavingRoom.illuminated = false;
      }
      leavingRoom.carriedLit = false;
      carried.roomsLeft--;
      if (carried.roomsLeft < 1) {
        this.dungeonField.carriedLight = null;
        await Typewriter.Type("Your " + carried.kind
          + " gutters and goes out.", Style.WARNING);
      } else {
        next.lit = true;
        next.illuminated = true;
        next.carriedLit = next.placedLight === null;
      }
    }
    this.enteredFromField = direction.opposite();
    if (committing) {
      // Leaving the entrance room commits the run: only now
      // does the door slam.
      this.committedField = true;
      await Typewriter.Type(
        "Behind you, the entrance door slams shut and seals. "
        + "The only way out now is through the boss. Death is permanent.",
        Style.WARNING,
      );
    }
    const firstVisit = !next.visited;
    next.visited = true;
    if (this.character.poisoned) {
      const tick = Rng.roll("1d2");
      this.character.health.Remove(tick);
      await Typewriter.Type("Poison burns as you walk: " + tick
        + " damage. (" + this.character.health.current + "/"
        + this.character.health.max + " HP)", Style.WARNING);
      if (await this.checkDeath("poison, on floor "
        + this.dungeonField.floor)) {
        this.autosave();
        return Exploration.Result.DIED;
      }
    }
    if (firstVisit && this.townField != null) {
      await this.printQuestMessages(Quests.event(this.townField, this.character,
        "EXPLORE", "", 1));
    }
    this.autosave();
    return null;
  }

  /**
   * "back" / "go back" / "return" (and "leave" outside the boss
   * chamber): move through the entered-from exit. Repeating it
   * toggles between the two rooms, since each move re-aims the
   * way back. Counts as a normal move.
   */
  private async goBack(room: Room): Promise<Exploration.Result | null> {
    if (this.canBackOut(room)) {
      return this.backOut();
    }
    if (
      this.enteredFromField == null ||
      !room.exits.has(this.enteredFromField) ||
      this.dungeonField.neighbor(room, this.enteredFromField) == null
    ) {
      await Typewriter.Type(
        room.kind === Room.Kind.START && this.committedField
          ? "The entrance door is sealed. Skye's blanket is here, but "
            + "the way out is through the boss."
          : "There's no way back from here -- this is where you came in. Exits: " +
            this.exitLabels(room) +
            ".",
        Style.WARNING,
      );
      return null;
    }
    return this.walk(this.enteredFromField.label);
  }

  /**
   * Back out of the uncommitted entrance room: return to town,
   * run discarded by the caller (no restock tick, no loot
   * banking -- nothing was risked yet). Once committed, this
   * is unreachable: returning to the entrance mid-run finds
   * Skye, and leaving again means the boss.
   */
  private async backOut(): Promise<Exploration.Result> {
    this.gatherDiscardsForSkye();
    await Typewriter.Type(
      "You climb back up the stairs into daylight, uncommitted. "
      + "The dungeon keeps its secrets; the town keeps you.",
      Style.EXIT,
    );
    return Exploration.Result.BACKED_OUT;
  }

  private exitLabels(room: Room): string {
    const exits: string[] = [];
    for (const direction of Direction.values()) {
      if (room.exits.has(direction)) {
        exits.push(direction.label);
      }
    }
    return exits.join(", ");
  }

  private async fight(room: Room, argument = ""): Promise<Exploration.Result | null> {
    if (argument.replace(/^the /, "").trim() === "chest") {
      return this.attackChest(room);
    }
    if (room.hasLiveEnemy() && !room.mimic) {
      return this.combat(room);
    }
    if (this.skyeHere(room) && this.townField != null) {
      this.townField.adjustOpinion(TownNpc.SKYE, -30);
      await Typewriter.Type("You draw on Skye the Recovery Broker at their own blanket. "
        + "The town will remember this, " + this.character.name + ".",
        Style.ENEMY);
      return this.skyeCombat(room);
    }
    if (room.npcPresent()) {
      // Unlisted attack, same hidden rule as town NPCs.
      room.npcAttacked = true;
      room.npcHarmed = true;
      room.npcOpinion = Math.max(-100, room.npcOpinion - 30);
      await Typewriter.Type(
        "You draw on " +
          room.npcName +
          ". They remember faces, " +
          this.character.name +
          " -- and the hand behind them.",
        Style.ENEMY,
      );
      return this.npcCombat(room);
    }
    await Typewriter.Type("There's nothing here to fight.");
    return null;
  }

  /**
   * "attack chest" (typed or button, 0.5.0): strike the chest
   * before opening it. If it is a mimic, the blow lands as a free
   * surprise damage roll -- equipped weapon die + Strength mod,
   * the same damage Combat.Attack rolls, no attack roll -- then
   * the mimic is revealed and the fight starts with it already
   * wounded. If it is a real chest, it dents: no benefit, no
   * penalty, lock and loot exactly as they were. Bare "fight"
   * deliberately does not do this; attacking furniture is opt-in.
   */
  private async attackChest(room: Room): Promise<Exploration.Result | null> {
    if (room.feature !== "chest" || room.featureResolved) {
      await Typewriter.Type("There's no chest here to attack.");
      return null;
    }
    const weapon = this.character.inventory.mainHandWeapon();
    const weaponName = weapon === null ? "fists" : weapon.name;
    const damageDice = weapon === null ? "1d2" : weapon.damage;
    const damage = Math.max(1,
      await playerRoll(this.io, weaponName + " damage (chest)", damageDice) + this.character.stats.core.GetStrengthMod());
    if (room.mimic && room.hasLiveEnemy()) {
      room.mimic = false;
      room.featureResolved = true;
      room.enemyHp = Math.max(0, room.enemyHp - damage);
      await Typewriter.Type(
        "You strike the chest with your " + weaponName + " -- and it "
        + "shrieks. Teeth snap open along the lid: it's a mimic! "
        + "Your surprise blow deals " + damage + " damage before it "
        + "can react.", Style.DAMAGE_DEALT);
      if (room.enemyHp <= 0) {
        return this.surpriseKillMimic(room);
      }
      this.autosave();
      return this.combat(room);
    }
    // A real chest. Dent, no benefit, loot intact.
    if (room.chestDented) {
      await Typewriter.Type(
        "You hit the chest again. It is, stubbornly, still a chest. "
        + "The dent deepens; nothing else changes.");
    } else {
      room.chestDented = true;
      await Typewriter.Type(
        "You strike the chest with your " + weaponName + ". "
        + "Wood splinters, iron bands ring -- and nothing bites back. "
        + "It's a real chest, now with a dent. Whatever is inside "
        + "is unharmed; you'll still have to open it.");
    }
    this.autosave();
    return null;
  }

  /**
   * The surprise blow killed the mimic outright: same XP, loot,
   * and quest credit as a combat victory, without a fight. The
   * chest's hidden feature loot stays hidden for searching, exactly
   * as after a normal mimic kill -- loot intact either way.
   */
  private async surpriseKillMimic(room: Room): Promise<Exploration.Result | null> {
    const enemy = Exploration.reconstructEnemy(room);
    await Typewriter.Type(
      "\nThe mimic collapses back into splintered boards. It never "
      + "got its teeth into you.", Style.XP);
    await Typewriter.Type("Gained " + enemy.xp + " XP.", Style.XP);
    await this.character.GainEXP(enemy.xp);
    this.character.battles++;
    enemy.RandomizeInventory();
    await Typewriter.Type("\nSearching enemy inventory.\n");
    for (const item of enemy.inventory.items) {
      if (Gear.isRevive(item) && this.character.carriesRevive()) {
        await Typewriter.Type("Found " + item.name
          + " -- but one charm to a soul; it crumbles unclaimed.",
          Style.WARNING);
        continue;
      }
      this.character.inventory.items.push(item.copy());
      await Typewriter.Type("Found " + item.name, Style.ITEM);
    }
    const coins: [number, string][] = [
      [enemy.inventory.platinum, "platinum"],
      [enemy.inventory.gold, "gold"],
      [enemy.inventory.electrum, "electrum"],
      [enemy.inventory.silver, "silver"],
      [enemy.inventory.copper, "copper"],
    ];
    for (const [amount, label] of coins) {
      if (amount > 0) {
        await Typewriter.Type("Found " + amount + " " + label + "!",
          Style.CURRENCY);
      }
    }
    this.character.inventory.platinum += enemy.inventory.platinum;
    this.character.inventory.gold += enemy.inventory.gold;
    this.character.inventory.electrum += enemy.inventory.electrum;
    this.character.inventory.silver += enemy.inventory.silver;
    this.character.inventory.copper += enemy.inventory.copper;
    if (this.townField != null) {
      await this.printQuestMessages(Quests.event(this.townField,
        this.character, "SLAY", enemy.baseName, 1));
    }
    this.autosave();
    return null;
  }

  private async combat(room: Room): Promise<Exploration.Result | null> {
    const enemy = Exploration.reconstructEnemy(room);
    const fight = new Combat(this.io, this.character);
    // The fully-healed wounded ally meets you at the boss
    // (0.6.0): initiative, own turns, boss aggro. Boss only.
    if (room.boss && this.dungeonField.ally !== null) {
      fight.setAlly(this.dungeonField.ally);
    }
    if (room.hazard != null) {
      fight.roomHazard = room.hazard;
      room.hazard = null;
    }
    const outcome = await fight.Encounter(enemy);
    room.enemyHp = Math.max(0, enemy.hp);
    switch (outcome) {
      case Combat.Outcome.VICTORY:
        room.enemyHp = 0;
        if (this.townField != null) {
          await this.printQuestMessages(Quests.event(this.townField, this.character,
            "SLAY", enemy.baseName, 1));
          if (room.boss) {
            await this.printQuestMessages(Quests.event(this.townField, this.character,
              "BOSS", "", 1));
          }
        }
        if (room.boss) {
          if (!this.bossDefeatedField) {
            this.character.bossesBeaten++;
          }
          this.character.deepestClearedFloor = Math.max(
            this.character.deepestClearedFloor, this.dungeonField.floor);
          this.bossDefeatedField = true;
          this.autosave();
          if (!(await this.pauseAndClear())) {
            this.autosave();
            return Exploration.Result.QUIT_SAVED;
          }
          return this.bossChoice(room);
        }
        this.autosave();
        return null;
      case Combat.Outcome.DEFEAT:
        // Boss damage persists (room.enemyHp above) even here;
        // Skye gathers valuable discards from the floor.
        this.gatherDiscardsForSkye();
        this.character.deathCause =
          (room.boss ? "the boss, " : "") + enemy.name + ", on floor " + this.dungeonField.floor;
        return Exploration.Result.DIED;
      case Combat.Outcome.FLED:
        this.autosave();
        if (this.previousRoomId !== this.currentRoomId) {
          const from = this.current();
          const fledFrom = this.currentRoomId;
          this.currentRoomId = this.previousRoomId;
          this.previousRoomId = fledFrom;
          // The way back is the direction we just fled through.
          for (const direction of Direction.values()) {
            if (
              this.current().x + direction.dx === from.x &&
              this.current().y + direction.dy === from.y
            ) {
              this.enteredFromField = direction;
            }
          }
          this.current().visited = true;
          // Fleeing is movement: carried light spends a cycle.
          const carried = this.dungeonField.carriedLight;
          if (carried !== null) {
            if (room.carriedLit && room.placedLight === null && room.dark) {
              room.lit = false;
              room.illuminated = false;
            }
            room.carriedLit = false;
            carried.roomsLeft--;
            if (carried.roomsLeft < 1) {
              this.dungeonField.carriedLight = null;
            } else {
              this.current().lit = true;
              this.current().illuminated = true;
              this.current().carriedLit =
                this.current().placedLight === null;
            }
          }
          this.autosave();
          await Typewriter.Type(
            "You flee back the way you came. The " +
              (room.enemyName as string).toLowerCase() +
              " remains behind you.",
            Style.WARNING,
          );
        } else {
          await Typewriter.Type("There's nowhere to flee to!", Style.WARNING);
        }
        return null;
      default:
        this.autosave();
        return Exploration.Result.QUIT_SAVED;
    }
  }

  /** Rebuild the live Enemy from the room's stored state. */
  static reconstructEnemy(room: Room): Enemy {
    // Unknown base name (old/foreign save): kobold stats as the
    // safe default, stored fields below still override.
    const base = Enemies.byBaseName(room.enemyBaseName) ?? Enemies.KOBOLD;
    const enemy = base.copy();
    enemy.name = room.enemyName as string;
    enemy.baseName = room.enemyBaseName as string;
    enemy.hp = room.enemyHp;
    enemy.maxHp = Math.max(room.enemyMaxHp, room.enemyHp);
    enemy.ac = room.enemyAc;
    enemy.xp = room.enemyXp;
    enemy.attackBonus = room.enemyAttackBonus;
    enemy.actions = [];
    for (const entry of room.enemyActions) {
      const parts = entry.split("|");
      const stored = base.actions.find((action) => action.name === parts[0]);
      if (stored !== undefined) {
        const copy = stored.copy();
        copy.hit = parts.length > 1 ? parts.slice(1).join("|") : stored.hit;
        enemy.actions.push(copy);
      } else if (parts.length > 1) {
        // Action the roster no longer lists (save from another
        // version): keep the stored name and dice rather than
        // silently swapping in a different weapon.
        enemy.actions.push(new EAction(parts[0], parts.slice(1).join("|"),
          EAction.ActionType.MELEE_WEAPON_ATTACK,
          Weapon.DamageType.BLUDGEONING, 5, 1));
      }
    }
    if (enemy.actions.length === 0) {
      // Old run saves could store several actions; an enemy
      // carries one weapon, so keep the first.
      enemy.actions = [base.actions[0].copy()];
    }
    if (enemy.actions.length > 1) {
      enemy.actions = [enemy.actions[0]];
    }
    enemy.inventory = new Inventory();
    for (const itemName of room.enemyLootItems) {
      const item = Items.byName(itemName);
      if (item != null) {
        enemy.inventory.items.push(item.copy());
      }
    }
    enemy.inventory.setCoins(room.enemyLootCoins.copy());
    return enemy;
  }

  private async bossChoice(room: Room): Promise<Exploration.Result | null> {
    while (true) {
      await Typewriter.Type(
        "\nThe boss is dead. The way deeper yawns open, and the way out is yours.",
      );
      if (printsActionOptions(this.io)) {
        await Typewriter.Type("[descend / leave / stay and explore]", Style.COMMAND);
      }
      this.io.setActions?.(["descend", "leave", "stay and explore"]);
      this.io.setClickableItems?.("", null);
      this.emitMap();
      const input = await this.io.readLine();
      if (input == null) {
        this.autosave();
        return Exploration.Result.QUIT_SAVED;
      }
      const choice = input.trim().toLowerCase();
      if (choice.startsWith("descend") || choice === "down" || choice === "deeper") {
        return this.descend(room);
      }
      if (choice.startsWith("leave") || choice === "out" || choice === "exit") {
        return this.leave(room);
      }
      if (choice.startsWith("stay") || choice.startsWith("explore") || choice === "look") {
        return null;
      }
      await Typewriter.Type("Descend, leave, or stay and explore?");
    }
  }

  private async descend(room: Room): Promise<Exploration.Result | null> {
    if (!this.bossDefeatedField || room.kind !== Room.Kind.BOSS) {
      await Typewriter.Type("The way deeper is sealed until the boss of this floor is dead.");
      return null;
    }
    await this.payBankInterest("floor " + this.dungeonField.floor + " cleared");
    const nextFloor = this.dungeonField.floor + 1;
    this.character.shortRest(); // Warlock pact slots return.
    const heal = Math.max(1, Math.trunc(this.character.health.max / 4));
    const before = this.character.health.current;
    this.character.health.Restore(heal);
    await Typewriter.Type(
      "\nYou rest a moment on the stairs, recovering " +
        (this.character.health.current - before) +
        " HP, then descend to floor " +
        nextFloor +
        ".",
    );
    // Java long arithmetic (wrapping): seed * 31 + nextFloor * 1000003.
    const nextSeed = BigInt.asIntN(
      64,
      BigInt(Math.trunc(this.dungeonField.seed)) * 31n + BigInt(nextFloor) * 1000003n,
    );
    // Skye sweeps this floor's valuable discards as you descend.
    this.gatherDiscardsForSkye();
    const bedrollSpent = this.dungeonField.bedrollUsed;
    const tentSpent = this.dungeonField.tentUsed;
    const carriedLight = this.dungeonField.carriedLight;
    const ally = this.dungeonField.ally;
    this.dungeonField = Dungeon.generate(nextSeed, nextFloor);
    // Once per run, not per floor: bedroll/tent rests stay spent.
    this.dungeonField.bedrollUsed = bedrollSpent;
    this.dungeonField.tentUsed = tentSpent;
    // Carried light and the ally travel with you.
    this.dungeonField.carriedLight = carriedLight;
    this.dungeonField.ally = ally;
    if (carriedLight !== null) {
      const start = this.dungeonField.room(this.dungeonField.startId);
      if (start != null) {
        start.lit = true;
        start.illuminated = true;
        start.carriedLit = start.placedLight === null;
      }
    }
    NpcRegistry.adoptDungeon(this.dungeonField, this.character.name, Rng.random());
    this.currentRoomId = this.dungeonField.startId;
    this.previousRoomId = this.dungeonField.startId;
    this.enteredFromField = null;
    this.bossDefeatedField = false;
    this.committedField = true;
    this.character.deepestFloor = Math.max(this.character.deepestFloor, nextFloor);
    this.current().visited = true;
    if (this.townField != null) {
      Quests.placeQuestItems(this.townField, this.dungeonField, this.character);
      await this.printQuestMessages(Quests.event(this.townField, this.character,
        "EXPLORE", "", 1));
      await this.printQuestMessages(Quests.refreshProgress(this.townField, this.character));
    }
    this.autosave();
    return null;
  }

  private async leave(room: Room): Promise<Exploration.Result | null> {
    if (!this.bossDefeatedField) {
      await Typewriter.Type("The entrance sealed behind you. The only way out is through the boss.");
      return null;
    }
    if (room.kind !== Room.Kind.BOSS) {
      await Typewriter.Type("The way out is through the boss chamber.");
      return null;
    }
    await this.payBankInterest("floor " + this.dungeonField.floor + " cleared");
    const gathered = this.gatherDiscardsForSkye();
    if (gathered > 0) {
      await Typewriter.Type("Skye sweeps the floor behind you: " + gathered
        + " discarded item" + (gathered === 1 ? "" : "s")
        + " gathered onto the blanket.", Style.NPC);
    }
    return Exploration.Result.LEFT;
  }

  /**
   * One floor-clear's bank interest (2%, capped; see Town).
   * Shown as a transaction now; Elior announces the total on
   * return to town. Descend/leave are the once-per-clear gate.
   */
  private async payBankInterest(reason: string): Promise<void> {
    if (this.townField == null) {
      return;
    }
    const paid = this.townField.payBankInterest();
    if (paid > 0) {
      await Typewriter.Type("(Bank interest: +" + Money.describeCopper(paid)
        + " on your stored balance, " + reason + ". Balance: "
        + this.townField.bankBalance.describe() + ".)", Style.CURRENCY);
      this.townField.save();
    }
  }

  // ------------------------------------------------------------------
  // Searching, taking, using
  // ------------------------------------------------------------------

  private async search(room: Room): Promise<Exploration.Result | null> {
    const tier = this.lightTier(room);
    if (tier !== "lit") {
      // Searching is fine-detail work (0.7.1): darkvision keeps
      // you oriented and shows enemies, but hidden things stay
      // hidden until real light. Not marked searched, so lighting
      // the room and searching again works at full chance.
      await Typewriter.Type(
        tier === "pitch"
          ? "You grope along the walls and find nothing you can "
            + "identify. Searching needs real light -- a torch, "
            + "lantern, candle, or the Light cantrip."
          : "Darkvision shows you the room's shape, but searching "
            + "is fine-detail work: cracks, seams, and small things "
            + "need real light. Bring a torch, lantern, candle, or "
            + "the Light cantrip, then search again.",
        Style.WARNING,
      );
      return null;
    }
    if (room.feature != null && room.feature === "chest" && room.mimic && !room.featureResolved) {
      const spotChance = 50
        + (Gear.has(this.character.inventory.items, "Thieves' Tools") ? 25 : 0)
        + (Gear.has(this.character.inventory.items, "Steel Mirror") ? 15 : 0)
        + (room.illuminated ? 10 : 0);
      if (Rng.nextInt(100) < spotChance) {
        await Typewriter.Type(
          "You peer at the chest... and notice teeth along the lid's edge. " +
            "That is not a chest.",
        );
      } else {
        await Typewriter.Type("The chest looks ordinary. Probably.");
      }
      room.searched = true;
      this.autosave();
      return null;
    }
    const hasHidden = room.hiddenItems.length > 0 || !room.hiddenCoins.isEmpty();
    let chance = 65 + this.character.stats.core.GetWisdomMod() * 5 - (room.searched ? 20 : 0)
      + (room.illuminated ? 15 : 0)
      + Gear.searchBonus(this.character.inventory.items);
    chance = Math.max(20, Math.min(95, chance));
    room.searched = true;
    if (hasHidden && Rng.nextInt(100) < chance) {
      await this.revealHidden(room, "Searching carefully, you find:");
    } else if (hasHidden) {
      await Typewriter.Type(
        "You search the room but find nothing. (Something might still be here...)",
      );
    } else if (!this.canBackOut(room) && Rng.nextInt(100) < 15) {
      // (No coin finds in the uncommitted entrance: backing out
      // and re-entering must not farm the cracks.)
      const foundCoins = new Coins(
        10 + Rng.nextInt(40),
        Rng.nextInt(5 * this.dungeonField.floor),
        0,
        0,
        0,
      );
      room.lootCoins.addAll(foundCoins);
      await Typewriter.Type(
        "Tucked in a crack, you find " + foundCoins.describe() + " in old coins.",
      );
    } else {
      await Typewriter.Type("You search the room and find nothing of value.");
    }
    this.autosave();
    return null;
  }

  private async revealHidden(room: Room, intro: string): Promise<void> {
    const found: string[] = groupNames(room.hiddenItems)
      .map((group) => group.label);
    room.lootItems.push(...room.hiddenItems);
    room.hiddenItems.length = 0;
    if (!room.hiddenCoins.isEmpty()) {
      found.push(room.hiddenCoins.describe() + " in coins");
      room.lootCoins.addAll(room.hiddenCoins);
      room.hiddenCoins.clear();
    }
    await Typewriter.Type(intro + " " + found.join(", ") + ".");
  }

  private async take(room: Room, argument: string): Promise<void> {
    const wanted = argument.replace(/^the /, "").trim();
    if (room.lootItems.length === 0 && room.lootCoins.isEmpty()
      && room.droppedItems.length === 0) {
      await Typewriter.Type("There's nothing here to take.");
      return;
    }
    if (wanted === "" || wanted === "all" || wanted === "everything") {
      // Encumbrance (0.7.1): take what fits, leave the rest lying
      // here with a clear reason. No slowdown, just the cap.
      const takenNames: string[] = [];
      const leftNames: string[] = [];
      for (const itemName of room.lootItems) {
        const item = Items.byName(itemName);
        if (item == null || (Gear.isRevive(item)
          && this.character.carriesRevive())) {
          leftNames.push(itemName);
          continue;
        }
        if (!this.character.canCarry(item.weight)) {
          leftNames.push(itemName);
          await Typewriter.Type("Left: " + item.name + " -- "
            + this.character.carryRefusal(item.name, item.weight),
            Style.WARNING);
          continue;
        }
        this.character.inventory.items.push(item.copy());
        takenNames.push(itemName);
      }
      for (const group of groupNames(takenNames)) {
        await Typewriter.Type("Taken: " + group.label, Style.ITEM);
      }
      room.lootItems = leftNames;
      // Discarded floor items, charges intact; a second charm
      // Charm stays on the floor (carry-one).
      const remainingDrops = [];
      for (const dropped of room.droppedItems) {
        const item = DroppedItems.toItem(dropped);
        if (item === null) {
          continue;
        }
        if (Gear.isRevive(item) && this.character.carriesRevive()) {
          remainingDrops.push(dropped);
          await Typewriter.Type("Left: " + dropped.name
            + " -- one charm to a soul.", Style.WARNING);
          continue;
        }
        if (!this.character.canCarry(item.weight)) {
          remainingDrops.push(dropped);
          await Typewriter.Type("Left: " + dropped.name + " -- "
            + this.character.carryRefusal(item.name, item.weight),
            Style.WARNING);
          continue;
        }
        this.character.inventory.items.push(item);
        await Typewriter.Type("Taken: " + Gear.displayName(item), Style.ITEM);
      }
      room.droppedItems = remainingDrops;
      if (!room.lootCoins.isEmpty()) {
        if (this.character.canCarry(room.lootCoins.weightPounds())) {
          this.character.inventory.addCoins(room.lootCoins);
          await Typewriter.Type("Taken: " + room.lootCoins.describe() + ".");
          room.lootCoins.clear();
        } else {
          await Typewriter.Type("Left: the coins -- "
            + this.character.carryRefusal("coins",
              room.lootCoins.weightPounds()), Style.WARNING);
        }
      }
      if (this.townField != null) {
        await this.printQuestMessages(Quests.refreshProgress(this.townField, this.character));
      }
      return;
    }
    if (
      (wanted.includes("coin") || wanted.includes("gold") || wanted.includes("money")) &&
      !room.lootCoins.isEmpty()
    ) {
      if (!this.character.canCarry(room.lootCoins.weightPounds())) {
        await Typewriter.Type(this.character.carryRefusal("coins",
          room.lootCoins.weightPounds()) as string, Style.WARNING);
        return;
      }
      this.character.inventory.addCoins(room.lootCoins);
      await Typewriter.Type("Taken: " + room.lootCoins.describe() + ".");
      room.lootCoins.clear();
      return;
    }
    const droppedMatch = Items.matchIn(
      room.droppedItems
        .map((d) => DroppedItems.toItem(d))
        .filter((item): item is Item => item !== null), wanted);
    if (droppedMatch.item !== null) {
      const index = room.droppedItems.findIndex(
        (d) => d.name === droppedMatch.item?.name);
      const dropped = room.droppedItems[index];
      const item = DroppedItems.toItem(dropped) as Item;
      if (Gear.isRevive(item) && this.character.carriesRevive()) {
        await Typewriter.Type("One charm to a soul -- the "
          + item.name + " stays on the floor.", Style.WARNING);
        return;
      }
      if (!this.character.canCarry(item.weight)) {
        await Typewriter.Type(this.character.carryRefusal(item.name,
          item.weight) as string, Style.WARNING);
        return;
      }
      room.droppedItems.splice(index, 1);
      this.character.inventory.items.push(item);
      await Typewriter.Type("Taken: " + Gear.displayName(item), Style.ITEM);
      if (this.townField != null) {
        await this.printQuestMessages(
          Quests.refreshProgress(this.townField, this.character));
      }
      return;
    }
    const visible: Item[] = [];
    for (const itemName of room.lootItems) {
      const item = Items.byName(itemName);
      if (item != null) {
        visible.push(item);
      }
    }
    const match = Items.matchIn(visible, wanted);
    const found = match.item;
    if (found == null) {
      if (match.ambiguous.length > 0) {
        await Typewriter.Type(
          "Which one? " + Exploration.joinNames(match.ambiguous) + " -- be more specific.",
          Style.WARNING,
        );
      } else {
        await Typewriter.Type(
          'You don\'t see "' + argument + '" here. Visible: ' + nameListText(room.lootItems) + ".",
          Style.WARNING,
        );
      }
      return;
    }
    if (Gear.isRevive(found) && this.character.carriesRevive()) {
      await Typewriter.Type("One charm to a soul -- the "
        + found.name + " stays where it lies.", Style.WARNING);
      return;
    }
    if (!this.character.canCarry(found.weight)) {
      await Typewriter.Type(this.character.carryRefusal(found.name,
        found.weight) as string, Style.WARNING);
      return;
    }
    const lootIndex = room.lootItems.indexOf(found.name);
    if (lootIndex >= 0) {
      room.lootItems.splice(lootIndex, 1);
    }
    this.character.inventory.items.push(found.copy());
    await Typewriter.Type("Taken: " + found.name, Style.ITEM);
    if (this.townField != null) {
      await this.printQuestMessages(Quests.refreshProgress(this.townField, this.character));
    }
  }

  /**
   * Feature interactions are data-driven in spirit: feature + item kind
   * maps to weighted outcomes (treasure / nothing / noise / harm), so
   * new interactions are content, and they port cleanly.
   */
  private async use(
    room: Room,
    command: CommandParser.Command,
  ): Promise<Exploration.Result | null> {
    const itemName = command.argument.replace(/^the /, "").trim();
    const target =
      command.target == null ? null : command.target.replace(/^the /, "").trim();

    // "throw <item>": at the room's enemy, or scattered as a hazard.
    if (target === "enemy") {
      const item = await this.findCarried(itemName);
      if (item == null) {
        await Typewriter.Type('You aren\'t carrying "' + command.argument + '".');
        return null;
      }
      return this.useGear(room, item);
    }
    // "use healer's kit on wounded" and friends.
    if (target != null && room.npcPresent()
      && (target.includes("wounded") || target.includes("adventurer")
        || (room.npcPersonalName != null
          && target.includes(room.npcPersonalName.toLowerCase())))) {
      const item = await this.findCarried(itemName);
      if (item == null) {
        await Typewriter.Type('You aren\'t carrying "' + command.argument + '".');
        return null;
      }
      return this.useGear(room, item);
    }
    // Using a feature directly: "use fountain", "open chest".
    // Bare "eat" (the action button) with food carried eats instead.
    if (target == null && itemName === ""
      && this.character.inventory.items.some((item) => Gear.isFood(item))
      && (room.feature == null || room.featureResolved)) {
      const food = this.character.inventory.items
        .find((item) => Gear.isFood(item)) as Item;
      return this.useGear(room, food);
    }
    if (target == null && room.feature != null && (itemName === room.feature || itemName === "")) {
      return this.useFeature(room, null);
    }
    if (target != null && room.feature != null && target.includes(room.feature)) {
      const item = await this.findCarried(itemName);
      if (item == null && itemName !== "") {
        await Typewriter.Type('You aren\'t carrying "' + command.argument + '".');
        return null;
      }
      return this.useFeature(room, item);
    }
    if (target != null) {
      await Typewriter.Type("There's no " + target + " here to use anything on.");
      return null;
    }

    // Plain "use <item>": potions and adventuring gear. Bare
    // "rest" arrives as itemName "rest": pick the best unspent
    // rest gear instead of a named item.
    let item = itemName === "rest"
      ? this.gearFallback("bedroll")
      : await this.findCarried(itemName);
    if (item == null && itemName !== "rest") {
      item = this.gearFallback(itemName);
    }
    if (item == null && itemName === "rest") {
      await Typewriter.Type("You carry no bedroll or tent to rest in.",
        Style.WARNING);
      return null;
    }
    if (item == null) {
      await Typewriter.Type('You aren\'t carrying "' + command.argument + '".');
      return null;
    }
    if (item instanceof ItemPotion) {
      const potion = item;
      const potionIndex = this.character.inventory.items.indexOf(potion);
      if (potionIndex >= 0) {
        this.character.inventory.items.splice(potionIndex, 1);
      }
      const hpBefore = this.character.health.current;
      const mpBefore = this.character.mana.current;
      potion.onUseRolled(this.character, await playerRoll(this.io, potion.name, potion.level.getValue()));
      if (potion.type === ItemPotion.PotionType.HEALTH_POTION) {
        await Typewriter.Type(
          "You drink the " +
            potion.name +
            " and recover " +
            (this.character.health.current - hpBefore) +
            " HP. (" +
            this.character.health.current +
            "/" +
            this.character.health.max +
            ")",
        );
      } else {
        await Typewriter.Type(
          "You drink the " +
            potion.name +
            " and recover " +
            (this.character.mana.current - mpBefore) +
            " MP. (" +
            this.character.mana.current +
            "/" +
            this.character.mana.max +
            ")",
        );
      }
      this.autosave();
      return null;
    }
    if (Gear.isGear(item)) {
      return this.useGear(room, item);
    }
    await Typewriter.Type(
      "You can't think of a use for the " +
        item.name +
        " right now. " +
        (room.feature != null
          ? "Try: use " + item.name.toLowerCase() + " on " + room.feature
          : ""),
    );
    return null;
  }

  /**
   * "rest" with only a tent, "light torch" with only a candle:
   * fall back to the carried equivalent instead of dead-ending.
   */
  private gearFallback(itemName: string): Item | null {
    const pack = this.character.inventory.items;
    const find = (name: string): Item | null =>
      pack.find((item) => item.name === name) ?? null;
    if (itemName === "bedroll" || itemName === "tent") {
      // Separate once-per-run uses (0.6.0): prefer whichever
      // rest is still unspent (tent first -- it heals more).
      if (!this.dungeonField.tentUsed && find("Tent") != null) {
        return find("Tent");
      }
      if (!this.dungeonField.bedrollUsed && find("Bedroll") != null) {
        return find("Bedroll");
      }
      return find("Tent") ?? find("Bedroll");
    }
    if (["torch", "candle", "lantern", "hooded lantern", "tinderbox"]
      .includes(itemName)) {
      return find("Torch") ?? find("Candle") ?? find("Tinderbox")
        ?? (find("Hooded Lantern") != null && find("Oil Flask") != null
          ? find("Hooded Lantern") : null);
    }
    return null;
  }

  private removeCarried(item: Item): void {
    const index = this.character.inventory.items.indexOf(item);
    if (index >= 0) {
      this.character.inventory.items.splice(index, 1);
    }
  }

  /**
   * Adventuring gear uses (items/Gear.ts is the catalog). Every
   * kind lands somewhere real: food heals, light flags room.lit,
   * bedroll/tent rest once per run, rope/grapple escape or climb,
   * thrown items open combat, hindrances scatter as room hazards.
   */
  private async useGear(
    room: Room,
    item: Item,
  ): Promise<Exploration.Result | null> {
    const def = Gear.def(item.name) as Gear.Def;
    const pack = this.character.inventory.items;
    switch (def.kind) {
      case "food":
      case "drink": {
        if ((item.charges ?? 1) <= 0) {
          await Typewriter.Type("The " + item.name.toLowerCase()
            + " is empty (0/" + (Gear.fullCharges(item.name) ?? 0)
            + "). Refill it at a fountain: 'use waterskin on fountain'.",
            Style.WARNING);
          return null;
        }
        // Feeding the wounded adventurer instead of yourself.
        if (room.npcPresent() && room.npcKind === "wounded"
          && room.npcHp < room.npcMaxHp
          && this.character.health.current >= this.character.health.max) {
          const healed = Math.min(room.npcMaxHp - room.npcHp,
            await playerRoll(this.io, item.name, def.heal as string));
          if (Gear.spendCharge(item) !== "spent") {
            this.removeCarried(item);
          }
          await Typewriter.Type("You share your " + item.name + " with "
            + room.npcPersonalName + ". +" + healed + " HP.", Style.HEALING);
          await this.afterWoundedHealed(room, healed);
          this.autosave();
          return null;
        }
        const before = this.character.health.current;
        const bonus = def.kind === "food" ? Gear.foodBonus(pack) : 0;
        this.character.health.Restore(await playerRoll(this.io, item.name, def.heal as string) + bonus);
        if (Gear.spendCharge(item) !== "spent") {
          this.removeCarried(item);
        }
        await Typewriter.Type("You " + (def.kind === "drink" ? "drink" : "eat")
          + " the " + item.name
          + (Gear.keepsWhenEmpty(item)
            ? " (" + (item.charges ?? 0) + "/"
              + (Gear.fullCharges(item.name) ?? 0) + " left"
              + ((item.charges ?? 0) <= 0
                ? "; the empty skin stays in your pack" : "") + ")"
            : "")
          + " and recover "
          + (this.character.health.current - before) + " HP. ("
          + this.character.health.current + "/" + this.character.health.max
          + ")", Style.HEALING);
        this.autosave();
        return null;
      }
      case "dish": {
        const cs = { version: 1 as const, knownRecipes: this.character.knownRecipes, buff: this.character.dishBuff };
        const eaten = Cooking.eatDish(this.character, cs, item);
        this.character.dishBuff = cs.buff;
        await Typewriter.Type(eaten?.message ?? 'Nothing happens.', Style.HEALING);
        this.autosave();
        return null;
      }
      case "recipe": {
        const cs = { version: 1 as const, knownRecipes: this.character.knownRecipes, buff: this.character.dishBuff };
        const learned = Cooking.useRecipeCard(this.character, cs);
        this.character.knownRecipes = cs.knownRecipes;
        await Typewriter.Type(learned.message, Style.ITEM);
        this.autosave();
        return null;
      }
      case "bedroll":
      case "tent": {
        if (room.hasLiveEnemy()) {
          await Typewriter.Type("Rest here? With that watching you? "
            + "Clear the room first -- a safe room has no live enemy.",
            Style.WARNING);
          return null;
        }
        const restSpent = def.kind === "tent"
          ? this.dungeonField.tentUsed : this.dungeonField.bedrollUsed;
        if (restSpent) {
          const other = def.kind === "tent" ? "Bedroll" : "Tent";
          const otherUnused = def.kind === "tent"
            ? !this.dungeonField.bedrollUsed : !this.dungeonField.tentUsed;
          await Typewriter.Type("You've already had your "
            + item.name.toLowerCase() + " rest this run. The "
            + item.name.toLowerCase()
            + " stays rolled until the next run."
            + (otherUnused && Gear.has(pack, other)
              ? " (Your " + other.toLowerCase()
                + " rest is still unspent: 'rest "
                + other.toLowerCase() + "'.)" : ""), Style.WARNING);
          return null;
        }
        if (this.character.health.current >= this.character.health.max
          && !this.character.poisoned) {
          await Typewriter.Type("You're unhurt. Save the rest for when "
            + "it counts -- it only works once per run.", Style.WARNING);
          return null;
        }
        if (def.kind === "tent") {
          this.dungeonField.tentUsed = true;
        } else {
          this.dungeonField.bedrollUsed = true;
        }
        // Sleeping underground passes time above ground too:
        // half a day (12 ticks) through the town clock funnel, so
        // restock / market duo / garden / charm / discard-expiry
        // systems fire (Town.onTimeAdvanced).
        if (this.townField != null) {
          this.townField.advanceTime(12);
          this.townField.save();
        }
        // Light burn (0.6.0): half a day asleep burns carried
        // light down -- a torch (1-2 room-cycles) gutters out,
        // a lantern loses 2 cycles. Placed candle/tinderbox/
        // spell light is permanent and unaffected.
        let lightNote = "";
        const carried = this.dungeonField.carriedLight;
        if (carried !== null) {
          carried.roomsLeft -= carried.kind === "torch"
            ? carried.roomsLeft : 2;
          if (carried.roomsLeft < 1) {
            this.dungeonField.carriedLight = null;
            if (room.carriedLit && room.placedLight === null
              && room.dark) {
              room.lit = false;
              room.illuminated = false;
            }
            room.carriedLit = false;
            lightNote = " Your " + carried.kind
              + " burned down while you slept and went out.";
          } else {
            lightNote = " Your lantern burned lower while you "
              + "slept (" + carried.roomsLeft + " room"
              + (carried.roomsLeft === 1 ? "" : "s")
              + " of light left).";
          }
        }
        const fraction = def.kind === "tent" ? 0.75 : 0.6;
        const before = this.character.health.current;
        this.character.health.Restore(
          Math.ceil(this.character.health.max * fraction));
        const cured = this.character.poisoned;
        this.character.poisoned = false;
        await Typewriter.Type("You make camp in the " + item.name.toLowerCase()
          + " and rest properly. +" + (this.character.health.current - before)
          + " HP (" + this.character.health.current + "/"
          + this.character.health.max + ")"
          + (cured ? "; the poison sweats out as you sleep" : "")
          + ". The " + item.name.toLowerCase()
          + " is not consumed, but this run's "
          + item.name.toLowerCase() + " rest is spent. "
          + "Half a day passes above ground while you sleep."
          + lightNote,
          Style.HEALING);
        this.autosave();
        return null;
      }
      case "light":
      case "lantern":
      case "tinderbox": {
        // Light progression (0.6.0): a candle stays lit forever
        // but is stuck in the room where it was placed; a torch
        // is carried light for 1-2 room-cycles; a hooded lantern
        // on one oil flask is carried light for 3-5 cycles.
        // Tinderbox sparks place a permanent room light, like a
        // candle. A cycle counts the room it is lit in; entering
        // another room spends one, and a dark room left behind
        // goes dark again (placed lights never do).
        const isTorch = item.name === "Torch";
        const isCandle = item.name === "Candle";
        if (isCandle && room.placedLight === "candle") {
          await Typewriter.Type("Your candle already burns here, "
            + "and it is not going out. Save this one for another room.");
          return null;
        }
        if ((isTorch || def.kind === "lantern")
          && this.dungeonField.carriedLight !== null) {
          const carried = this.dungeonField.carriedLight;
          await Typewriter.Type("Your " + carried.kind + " already lights "
            + "the way (" + carried.roomsLeft + " room"
            + (carried.roomsLeft === 1 ? "" : "s") + " of light left). "
            + "Save this for when it gutters out.");
          return null;
        }
        if (room.illuminated && !isTorch && def.kind !== "lantern") {
          await Typewriter.Type("This room is already lit. Save your "
            + item.name.toLowerCase() + " for darker places.");
          return null;
        }
        if (def.kind === "lantern") {
          const oil = pack.find((other) => other.name === "Oil Flask");
          if (oil == null) {
            await Typewriter.Type("The lantern needs an Oil Flask to burn. "
              + "Rose and the dungeon both provide, occasionally.",
              Style.WARNING);
            return null;
          }
          this.removeCarried(oil);
          const cycles = 3 + Rng.nextInt(3); // 3-5 room-cycles
          this.dungeonField.carriedLight = { kind: "lantern", roomsLeft: cycles };
          await Typewriter.Type("You fill and light the hooded lantern. "
            + "Steady carried light -- it will see you through about "
            + cycles + " rooms, corners and better searching (+15) "
            + "included.", Style.ITEM);
        } else if (def.kind === "tinderbox") {
          if (Gear.spendCharge(item) === "empty") {
            this.removeCarried(item);
          }
          room.placedLight = "tinderbox";
          await Typewriter.Type("Sparks from the tinderbox catch and "
            + "settle into a steady glow. This room stays lit -- "
            + "details, corners, and better searching (+15). ("
            + (item.charges ?? 0) + " sparks left)", Style.ITEM);
        } else if (isTorch) {
          this.removeCarried(item);
          const cycles = 1 + Rng.nextInt(2); // 1-2 room-cycles
          this.dungeonField.carriedLight = { kind: "torch", roomsLeft: cycles };
          await Typewriter.Type("You light the torch and carry it high. "
            + "It will burn for about " + cycles + " room"
            + (cycles === 1 ? "" : "s")
            + " -- details, corners, and better searching (+15) "
            + "while it lasts.", Style.ITEM);
        } else {
          // Candle: placed, permanent, stuck in this room.
          this.removeCarried(item);
          room.placedLight = "candle";
          await Typewriter.Type("You light the candle and set it where "
            + "it does the most good. It stays here, burning steady "
            + "forever -- this room will always be lit when you "
            + "return, but the candle does not travel. Better "
            + "searching (+15) here.", Style.ITEM);
        }
        room.lit = true;
        room.illuminated = true;
        room.carriedLit = isTorch || def.kind === "lantern"
          ? room.placedLight === null : false;
        room.lookedAround = true;
        this.autosave();
        return null;
      }
      case "chalk": {
        if (room.marked) {
          await Typewriter.Type("Your chalk mark is already on this wall.");
          return null;
        }
        room.marked = true;
        if (Gear.spendCharge(item) === "empty") {
          this.removeCarried(item);
        }
        await Typewriter.Type("You chalk a bold mark on the wall. "
          + "It shows on your map as x. (" + (item.charges ?? 0)
          + " marks left)", Style.ITEM);
        this.autosave();
        return null;
      }
      case "mirror": {
        const lines: string[] = [];
        for (const direction of Direction.values()) {
          if (!room.exits.has(direction)) {
            continue;
          }
          const next = this.dungeonField.neighbor(room, direction);
          if (next == null) {
            continue;
          }
          const what = next.hasLiveEnemy()
            ? "something alive waits (" + (next.enemyName as string).toLowerCase() + ")"
            : next.npcPresent() ? "someone is there"
              : next.lootItems.length > 0 ? "loot lies in the open"
                : next.feature != null ? "a " + next.feature
                  : next.visited ? "a room you know" : "quiet dark";
          lines.push("To the " + direction.label + ": " + what + ".");
        }
        await Typewriter.Type("Steel mirror at the corner, angled just so:\n"
          + lines.join("\n"), Style.ITEM);
        this.autosave();
        return null;
      }
      case "navigator": {
        const boss = this.dungeonField.bossRoom();
        const distance = Math.abs(boss.x - room.x) + Math.abs(boss.y - room.y);
        await Typewriter.Type("Compass, charts, and dead reckoning: "
          + this.bossHint(room, boss) + " Roughly " + distance
          + " room(s) away as the crow flies.", Style.ITEM);
        return null;
      }
      case "herbalism": {
        if (room.foraged) {
          await Typewriter.Type("You've already picked this room over "
            + "for herbs. Food still heals +2 while you carry the kit.");
          return null;
        }
        room.foraged = true;
        if (Rng.nextInt(100) < 50) {
          const fruit = Items.byName("Dried Fruit") as Item;
          pack.push(fruit.copy());
          await Typewriter.Type("You forage the cracks and corners and "
            + "come up with Dried Fruit. (Food heals +2 while you "
            + "carry the kit.)", Style.ITEM);
        } else {
          await Typewriter.Type("Nothing edible grows here. The kit "
            + "still makes food heal +2 while you carry it.");
        }
        this.autosave();
        return null;
      }
      case "fishing": {
        if (room.feature !== "fountain") {
          await Typewriter.Type("Fishing tackle wants water -- a fountain, "
            + "ideally. 'use fishing tackle on fountain'.", Style.WARNING);
          return null;
        }
        return this.useFeature(room, item);
      }
      case "healer": {
        if (room.npcPresent() && room.npcKind === "wounded"
          && room.npcHp < room.npcMaxHp) {
          const healed = Math.min(room.npcMaxHp - room.npcHp, await playerRoll(this.io, "Healer's kit", "1d4+2"));
          if (Gear.spendCharge(item) === "empty") {
            this.removeCarried(item);
          }
          await Typewriter.Type("You clean and bind " + room.npcPersonalName
            + "'s wounds with the healer's kit. +" + healed + " HP. ("
            + (item.charges ?? 0) + " charges left)", Style.HEALING);
          await this.afterWoundedHealed(room, healed);
          this.autosave();
          return null;
        }
        const before = this.character.health.current;
        this.character.health.Restore(await playerRoll(this.io, "Healing", "1d4+1"));
        if (Gear.spendCharge(item) === "empty") {
          this.removeCarried(item);
        }
        await Typewriter.Type("You patch yourself up with the healer's kit "
          + "and recover " + (this.character.health.current - before)
          + " HP. (" + (item.charges ?? 0) + " charges left)",
          Style.HEALING);
        this.autosave();
        return null;
      }
      case "antitoxin": {
        this.removeCarried(item);
        if (this.character.poisoned) {
          this.character.poisoned = false;
          await Typewriter.Type("You take the antitoxin. The poison "
            + "loosens its grip and lets go.", Style.HEALING);
        } else {
          this.character.poisonGuard = true;
          await Typewriter.Type("You take the antitoxin. The next "
            + "poisoning will find no purchase.", Style.HEALING);
        }
        this.autosave();
        return null;
      }
      case "poison": {
        if (this.character.poisonedWeapon) {
          await Typewriter.Type("Your weapon is already poisoned. "
            + "Save the vial.", Style.WARNING);
          return null;
        }
        this.removeCarried(item);
        this.character.poisonedWeapon = true;
        await Typewriter.Type("You coat your weapon with basic poison. "
          + "The next landed hit deals +2d4 poison damage.", Style.ITEM);
        this.autosave();
        return null;
      }
      case "rope":
      case "grapple": {
        if (room.hasLiveEnemy() && !room.mimic) {
          return this.ropeEscape(room, item);
        }
        if (room.feature != null && !room.featureResolved) {
          return this.useFeature(room, item);
        }
        await Typewriter.Type("The " + item.name.toLowerCase()
          + " wants a climb, a feature, or something to escape from. "
          + "Try it on a cracked wall, or when something has you cornered.");
        return null;
      }
      case "thieves":
      case "crowbar": {
        if (room.feature != null && !room.featureResolved) {
          return this.useFeature(room, item);
        }
        await Typewriter.Type(def.kind === "thieves"
          ? "Thieves' tools: +2 to steal, locked chests open, mimics "
            + "are easier to spot. Nothing here needs picking."
          : "The crowbar pries features and adds +5 to searching "
            + "while carried. Nothing here needs prying.");
        return null;
      }
      case "thrown":
      case "net": {
        if (room.hasLiveEnemy() && !room.mimic) {
          return this.openCombatWithThrow(room, item);
        }
        await Typewriter.Type("Save the " + item.name.toLowerCase()
          + " for something alive. ('throw " + item.name.toLowerCase()
          + "' in a fight, or with an enemy in the room.)", Style.WARNING);
        return null;
      }
      case "hindrance":
      case "trap":
      case "oil": {
        if (room.hasLiveEnemy() && !room.mimic) {
          return this.openCombatWithThrow(room, item);
        }
        if (room.hazard != null) {
          await Typewriter.Type("Your " + room.hazard.toLowerCase()
            + " are already scattered here. One hazard per room.");
          return null;
        }
        this.removeCarried(item);
        room.hazard = item.name;
        await Typewriter.Type("You scatter the " + item.name.toLowerCase()
          + " across the floor. Whatever fights you here will regret "
          + "its footing.", Style.ITEM);
        this.autosave();
        return null;
      }
      default:
        await Typewriter.Type(def.detail + ". ('equip "
          + item.name.toLowerCase() + "' to wield it.)");
        return null;
    }
  }

  /** Rope/grappling-hook escape from a live enemy, pre-combat. */
  private async ropeEscape(
    room: Room,
    item: Item,
  ): Promise<Exploration.Result | null> {
    if (this.previousRoomId === this.currentRoomId) {
      await Typewriter.Type("There's nowhere to escape to -- this is "
        + "where you came in.", Style.WARNING);
      return null;
    }
    const grapple = item.name === "Grappling Hook";
    if (!grapple) {
      const roll = await playerRoll(this.io, "Rope escape (Dexterity)", "d20")
        + this.character.stats.core.GetDexterityMod();
      if (roll < 10) {
        await Typewriter.Type("You scramble for the rope and fumble it. "
          + "(Dexterity " + roll + " vs 10) The "
          + (room.enemyName as string).toLowerCase() + " is still here.",
          Style.WARNING);
        this.autosave();
        return null;
      }
    }
    const from = room;
    const fledFrom = this.currentRoomId;
    this.currentRoomId = this.previousRoomId;
    this.previousRoomId = fledFrom;
    for (const direction of Direction.values()) {
      if (this.current().x + direction.dx === from.x
        && this.current().y + direction.dy === from.y) {
        this.enteredFromField = direction;
      }
    }
    this.current().visited = true;
    let lost = "";
    if (grapple && Rng.nextInt(100) < 25) {
      this.removeCarried(item);
      from.lootItems.push(item.name);
      lost = " The hook stays behind, snagged where you left it.";
    }
    await Typewriter.Type("Rope out, up and over -- you escape back the "
      + "way you came. The " + (from.enemyName as string).toLowerCase()
      + " remains behind you." + lost, Style.WARNING);
    this.autosave();
    return null;
  }

  /**
   * Open combat with one FREE throwable use (0.6.0): typed
   * "throw <item>" / "use <item>" or the UI throw row, only
   * with a live (non-mimic) enemy present pre-combat. The throw
   * resolves before initiative and spends no turn -- the
   * player's initiative advantage, like the mimic surprise
   * blow. Boss fights keep the wounded ally and room hazard,
   * exactly as a plain "fight" would.
   */
  private async openCombatWithThrow(
    room: Room,
    item: Item,
  ): Promise<Exploration.Result | null> {
    const enemy = Exploration.reconstructEnemy(room);
    const fight = new Combat(this.io, this.character);
    fight.queuedThrow = item.name.toLowerCase();
    if (room.boss && this.dungeonField.ally !== null) {
      fight.setAlly(this.dungeonField.ally);
    }
    if (room.hazard != null) {
      fight.roomHazard = room.hazard;
      room.hazard = null;
    }
    const outcome = await fight.Encounter(enemy);
    room.enemyHp = Math.max(0, enemy.hp);
    return this.afterGearCombat(room, outcome);
  }

  /** Shared outcome handling for gear-opened combat. */
  private async afterGearCombat(
    room: Room,
    outcome: Combat.Outcome,
  ): Promise<Exploration.Result | null> {
    switch (outcome) {
      case Combat.Outcome.VICTORY:
        room.enemyHp = 0;
        if (this.townField != null) {
          await this.printQuestMessages(Quests.event(this.townField,
            this.character, "SLAY", room.enemyBaseName ?? "", 1));
          if (room.boss) {
            await this.printQuestMessages(Quests.event(this.townField,
              this.character, "BOSS", "", 1));
          }
        }
        if (room.boss) {
          if (!this.bossDefeatedField) {
            this.character.bossesBeaten++;
          }
          this.character.deepestClearedFloor = Math.max(
            this.character.deepestClearedFloor, this.dungeonField.floor);
          this.bossDefeatedField = true;
          this.autosave();
          if (!(await this.pauseAndClear())) {
            this.autosave();
            return Exploration.Result.QUIT_SAVED;
          }
          return this.bossChoice(room);
        }
        this.autosave();
        return null;
      case Combat.Outcome.DEFEAT:
        this.character.deathCause = (room.boss ? "the boss, " : "")
          + room.enemyName + ", on floor " + this.dungeonField.floor;
        return Exploration.Result.DIED;
      case Combat.Outcome.FLED:
        if (this.previousRoomId !== this.currentRoomId) {
          const from = this.current();
          const fledFrom = this.currentRoomId;
          this.currentRoomId = this.previousRoomId;
          this.previousRoomId = fledFrom;
          for (const direction of Direction.values()) {
            if (this.current().x + direction.dx === from.x
              && this.current().y + direction.dy === from.y) {
              this.enteredFromField = direction;
            }
          }
          this.current().visited = true;
          await Typewriter.Type("You flee back the way you came.",
            Style.WARNING);
        }
        this.autosave();
        return null;
      default:
        this.autosave();
        return Exploration.Result.QUIT_SAVED;
    }
  }

  private async findCarried(name: string): Promise<Item | null> {
    const match = this.matchCarried(name);
    if (match.item == null && match.ambiguous.length > 0) {
      await Typewriter.Type(
        "Which one? " + Exploration.joinNames(match.ambiguous) + " -- be more specific.",
        Style.WARNING,
      );
    }
    return match.item;
  }

  private matchCarried(name: string): Items.Match {
    if (name == null || name.trim() === "") {
      return Items.matchIn([], name);
    }
    const inPack = Items.matchIn(this.character.inventory.items, name);
    if (inPack.found() || inPack.ambiguous.length > 0) {
      return inPack;
    }
    return Items.matchIn(this.character.inventory.equipped(), name);
  }

  private async useFeature(
    room: Room,
    item: Item | null,
  ): Promise<Exploration.Result | null> {
    const feature = room.feature;
    if (feature == null) {
      await Typewriter.Type("There's nothing special here to interact with.");
      return null;
    }
    if (room.featureResolved) {
      await Typewriter.Type("You've already dealt with the " + feature + ".");
      return null;
    }
    const weapon = item instanceof Weapon;
    const roll = Rng.nextInt(100);
    const gearKind = item == null ? null : Gear.def(item.name)?.kind ?? null;
    const pack = this.character.inventory.items;
    const consumeItem = (): void => {
      if (item != null) {
        this.removeCarried(item);
      }
    };

    switch (feature) {
      case "chest": {
        if (room.mimic && room.hasLiveEnemy()) {
          room.featureResolved = true;
          await Typewriter.Type("The chest lunges at you, lid snapping like jaws. It's a mimic!");
          room.mimic = false;
          return this.combat(room);
        }
        if (room.featureLocked) {
          const tools = gearKind === "thieves"
            || Gear.has(pack, "Thieves' Tools");
          const crowbar = gearKind === "crowbar"
            || Gear.has(pack, "Crowbar");
          if (tools) {
            room.featureLocked = false;
            await Typewriter.Type("Thieves' tools, a patient minute, "
              + "and the lock clicks open.", Style.ITEM);
          } else if (crowbar) {
            room.featureLocked = false;
            await Typewriter.Type("The crowbar persuades the lock, "
              + "loudly. Somewhere, something may have heard that.",
              Style.ITEM);
            if (Rng.nextInt(100) < 20) {
              room.featureResolved = true;
              await this.revealHidden(room, "Inside, quickly:");
              this.autosave();
              return this.wanderingEnemy(room);
            }
          } else {
            const strength = await playerRoll(this.io, "Force the lock (Strength)", "d20")
              + this.character.stats.core.GetStrengthMod();
            if (strength < 13) {
              await Typewriter.Type("Locked. The lid won't budge "
                + "(Strength " + strength + " vs 13). Thieves' tools "
                + "or a crowbar would do it.", Style.WARNING);
              this.autosave();
              return null;
            }
            room.featureLocked = false;
            await Typewriter.Type("You wrench the lock open by main "
              + "strength. (Strength " + strength + " vs 13)", Style.ITEM);
          }
        }
        room.featureResolved = true;
        await Typewriter.Type("You open the chest.");
        if (room.hiddenItems.length > 0 || !room.hiddenCoins.isEmpty()) {
          await this.revealHidden(room, "Inside:");
        } else {
          await Typewriter.Type("Empty, except for dust and disappointment.");
        }
        break;
      }
      case "cracked wall": {
        const climb = gearKind === "rope" || gearKind === "grapple";
        const dissolve = item != null
          && (item.name === "Acid Vial" || item.name === "Alchemist's Fire"
            || item.name === "Oil Flask");
        if (!weapon && gearKind !== "crowbar" && !climb && !dissolve) {
          await Typewriter.Type(
            "The crack is too narrow for fingers. A weapon, crowbar, "
              + "rope, or acid might widen it: use <item> on cracked wall.",
          );
          return null;
        }
        const wallChance = dissolve ? 85
          : gearKind === "crowbar" ? 70 : climb ? 60 : 45;
        if (roll < wallChance) {
          if (dissolve) {
            consumeItem();
          }
          room.featureResolved = true;
          await Typewriter.Type(
            "Your " +
              (item as Item).name +
              " strikes the crack and a stone clatters loose, " +
              "exposing a hollow behind the wall.",
          );
          await this.revealHidden(room, "Hidden in the hollow:");
        } else if (roll < 80 || climb || dissolve) {
          if (dissolve) {
            consumeItem();
          }
          await Typewriter.Type(climb
            ? "You climb partway into the crack and find only more crack. This time."
            : "You chip at the crack. Stone dust, nothing more. This time.");
        } else {
          await Typewriter.Type("The blow rings through the dungeon like a bell...");
          this.autosave();
          return this.wanderingEnemy(room);
        }
        break;
      }
      case "rubble pile":
      case "bones":
      case "shelves": {
        const burn = item != null
          && (item.name === "Oil Flask" || item.name === "Alchemist's Fire");
        const digChance = burn ? 80
          : gearKind === "crowbar" || gearKind === "rope"
            || gearKind === "grapple" ? 85
            : gearKind === "mirror" ? 75 : 70;
        if (roll < digChance) {
          if (burn) {
            consumeItem();
          }
          room.featureResolved = true;
          await Typewriter.Type("You dig through the " + feature + ".");
          if (room.hiddenItems.length > 0 || !room.hiddenCoins.isEmpty()) {
            await this.revealHidden(room, "Buried there:");
          } else {
            await Typewriter.Type("Nothing but dust and old sorrow.");
          }
        } else {
          if (burn) {
            consumeItem();
          }
          await Typewriter.Type("You sift the " + feature + " and find nothing. Yet.");
        }
        break;
      }
      case "statue":
        if (item != null && item.name === "Holy Water") {
          consumeItem();
          room.featureResolved = true;
          const before = this.character.health.current;
          this.character.health.Restore(await playerRoll(this.io, "Healing", "1d4+1"));
          await Typewriter.Type("Holy water over the statue's feet. "
            + "The stone face seems, briefly, grateful. +"
            + (this.character.health.current - before) + " HP.",
            Style.HEALING);
          if (room.hiddenItems.length > 0 || !room.hiddenCoins.isEmpty()) {
            await this.revealHidden(room, "At its base:");
          }
        } else if ((weapon && roll < 35)
          || (gearKind === "crowbar" && roll < 60)) {
          room.featureResolved = true;
          await Typewriter.Type("Your blow cracks the statue's base, and something glints inside.");
          await this.revealHidden(room, "Inside the base:");
        } else if (roll < 55) {
          const damage = Rng.roll("1d4");
          this.character.health.Remove(damage);
          await Typewriter.Type(
            "A cold pressure fills the room. The god, or whatever it was, " +
              "does not approve. You take " +
              damage +
              " damage. (" +
              this.character.health.current +
              "/" +
              this.character.health.max +
              " HP)",
          );
          if (await this.checkDeath("a statue's curse, on floor "
            + this.dungeonField.floor)) {
            return Exploration.Result.DIED;
          }
        } else {
          await Typewriter.Type("The statue watches. Nothing happens.");
        }
        break;
      case "fountain": {
        if (item != null && item.name === "Waterskin") {
          // A fountain refills a waterskin only a couple of
          // times before it runs too low (0.6.0). Topping up an
          // already-full skin does not count.
          if ((item.charges ?? 0) >= (Gear.fullCharges("Waterskin") ?? 3)) {
            await Typewriter.Type("Your waterskin is already full (3/3). "
              + "The fountain keeps its water.", Style.ITEM);
            break;
          }
          if (room.fountainRefills >= 2) {
            await Typewriter.Type("The fountain has run too low to fill "
              + "a waterskin -- a couple of refills was all it had. "
              + "Find another fountain.", Style.WARNING);
            break;
          }
          room.fountainRefills++;
          item.charges = Gear.fullCharges("Waterskin");
          await Typewriter.Type("You refill the waterskin at the fountain. "
            + "(3/3 drinks; the fountain looks lower"
            + (room.fountainRefills >= 2
              ? " -- that was its last refill" : "") + ")", Style.ITEM);
          break;
        }
        if (gearKind === "fishing") {
          if (room.foraged) {
            await Typewriter.Type("The fountain's fish have learned. "
              + "Nothing bites.");
            break;
          }
          room.foraged = true;
          if (Rng.nextInt(100) < 65) {
            pack.push((Items.byName("Fresh Fish") as Item).copy());
            await Typewriter.Type("A pale cave fish takes the bait. "
              + "Fresh Fish, added to your pack.", Style.ITEM);
          } else {
            await Typewriter.Type("You fish the fountain. The fountain "
              + "keeps its fish.");
          }
          break;
        }
        if (item != null && item.name === "Holy Water") {
          consumeItem();
          room.featureResolved = true;
          const before = this.character.health.current;
          this.character.health.Restore(await playerRoll(this.io, "Fountain blessing", "1d6+1"));
          await Typewriter.Type("Holy water blesses the fountain; you "
            + "drink deep and recover "
            + (this.character.health.current - before) + " HP.",
            Style.HEALING);
          break;
        }
        if (item != null && item.name === "Antitoxin") {
          consumeItem();
          room.featureResolved = true;
          const before = this.character.health.current;
          this.character.health.Restore(await playerRoll(this.io, "Purified fountain", "1d6+2"));
          await Typewriter.Type("Antitoxin purifies the fountain water. "
            + "Cold, sweet, safe: +" + (this.character.health.current - before)
            + " HP.", Style.HEALING);
          break;
        }
        room.featureResolved = true;
        if (roll < 70) {
          const before = this.character.health.current;
          this.character.health.Restore(await playerRoll(this.io, "Fountain drink", "1d6+2"));
          await Typewriter.Type(
            "You drink from the fountain. The water is cold and sweet; you recover " +
              (this.character.health.current - before) +
              " HP.",
          );
        } else {
          const damage = Rng.roll("1d4");
          this.character.health.Remove(damage);
          await Typewriter.Type(
            "The water is foul. You retch and take " +
              damage +
              " damage. (" +
              this.character.health.current +
              "/" +
              this.character.health.max +
              " HP)",
          );
          if (await this.checkDeath("foul fountain water, on floor "
            + this.dungeonField.floor)) {
            return Exploration.Result.DIED;
          }
          if (!this.character.poisoned && Rng.nextInt(100) < 50) {
            if (this.character.poisonGuard) {
              this.character.poisonGuard = false;
              await Typewriter.Type("The foulness slides off -- your "
                + "antitoxin holds.", Style.HEALING);
            } else {
              this.character.poisoned = true;
              await Typewriter.Type("Something in the water takes hold. "
                + "You are POISONED.", Style.WARNING);
            }
          }
        }
        break;
      }
      case "altar":
        if (item != null && item.name === "Holy Water") {
          consumeItem();
          room.featureResolved = true;
          const before = this.character.health.current;
          this.character.health.Restore(
            Math.max(1, Math.trunc(this.character.health.max / 4)));
          await Typewriter.Type("Holy water on the altar instead of gold. "
            + "Warmth spreads through you; you recover "
            + (this.character.health.current - before) + " HP.",
            Style.HEALING);
        } else if (Money.totalCopper(this.character.inventory) >= 1000) {
          Money.payOffering(this.character.inventory, 1000);
          room.featureResolved = true;
          const before = this.character.health.current;
          this.character.health.Restore(Math.max(1, Math.trunc(this.character.health.max / 4)));
          await Typewriter.Type(
            "You leave 10 gp on the altar. Warmth spreads through you; you recover " +
              (this.character.health.current - before) +
              " HP.",
          );
        } else {
          await Typewriter.Type("The altar expects an offering of 10 gp. Your purse is too light.");
        }
        break;
      default:
        await Typewriter.Type("Nothing happens.");
        break;
    }
    this.autosave();
    return null;
  }

  /** Noise attracted something. It fights in this room, then it's gone. */
  private async wanderingEnemy(room: Room): Promise<Exploration.Result | null> {
    const enemy = EnemyFactory.randomEnemy(
      this.dungeonField.floor,
      new JavaRandom(Rng.random().nextLong()),
    );
    await Typewriter.Type(
      "Something heard that. A " + enemy.name.toLowerCase() + " comes to investigate!",
    );
    const ambush = new Room(-1, room.x, room.y);
    ambush.enemyName = enemy.name;
    ambush.enemyBaseName = enemy.baseName;
    ambush.enemyHp = enemy.hp;
    ambush.enemyMaxHp = enemy.hp;
    ambush.enemyAc = enemy.ac;
    ambush.enemyXp = enemy.xp;
    ambush.enemyAttackBonus = enemy.attackBonus;
    for (const action of enemy.actions) {
      ambush.enemyActions.push(action.name + "|" + action.hit);
    }
    const ambushFight = new Combat(this.io, this.character);
    if (room.hazard != null) {
      ambushFight.roomHazard = room.hazard;
      room.hazard = null;
    }
    const outcome = await ambushFight.Encounter(enemy);
    if (outcome === Combat.Outcome.DEFEAT) {
      this.character.deathCause =
        enemy.name + " (a chest mimic ambush), on floor " + this.dungeonField.floor;
      return Exploration.Result.DIED;
    }
    if (outcome === Combat.Outcome.INPUT_ENDED) {
      this.autosave();
      return Exploration.Result.QUIT_SAVED;
    }
    if (outcome === Combat.Outcome.FLED) {
      await Typewriter.Type("You slip away into the dark.");
    }
    this.autosave();
    return null;
  }

  // ------------------------------------------------------------------
  // NPCs
  // ------------------------------------------------------------------

  /** Exploration casting: heals (self or wounded NPC), mage armor, light, recovery. */
  private async castExploration(room: Room, argument: string): Promise<void> {
    // Optional MP spend on healing spells (0.6.0): "cast cure
    // wounds +2" / "mp 2" = +1 healing per MP, typed here; the
    // combat prompt covers in-fight casting.
    let mpSpend = 0;
    const mpMatch = argument.match(
      /\s+(?:\+\s*(\d+)|mp\s*(\d+)|with\s+(\d+)\s*mp)\s*$/i);
    if (mpMatch !== null) {
      mpSpend = Math.trunc(Number(mpMatch[1] ?? mpMatch[2] ?? mpMatch[3]));
      argument = argument.substring(0, mpMatch.index).trim();
    }
    if (!this.character.isCaster() || this.character.knownSpells.length === 0) {
      await Typewriter.Type("You know no spells. Ali in town sells learning.", Style.WARNING);
      return;
    }
    if (argument == null || argument.trim() === "") {
      await Typewriter.Type(
        "Known spells: " + this.character.knownSpells.join(", ") + ". Cast which?",
        Style.COMMAND,
      );
      return;
    }
    let spell: Spells.Spell | null = null;
    for (const known of this.character.knownSpells) {
      if (known.toLowerCase() === argument.trim().toLowerCase()) {
        spell = Spells.byName(known);
      }
    }
    if (spell == null) {
      await Typewriter.Type("You don't know that spell.", Style.WARNING);
      return;
    }
    if (spell.level() > 0 && this.character.slotsRemaining(spell.level()) <= 0) {
      await Typewriter.Type(
        "No level " + spell.level() + " slots left. Rest at the inn.",
        Style.WARNING,
      );
      return;
    }
    switch (spell.kind()) {
      case Spells.Kind.HEAL: {
        this.character.spendSlot(spell.level());
        const mpBonus = mpSpend > 0
          ? this.character.spendManaForDamage(mpSpend) : 0;
        if (mpBonus > 0) {
          await Typewriter.Type("You pour " + mpBonus + " MP into the spell (+"
            + mpBonus + " healing).", Style.XP);
        }
        const heal = Math.max(1, await playerRoll(this.io, spell.name() + " healing", spell.dice())
          + this.character.castingMod() + mpBonus);
        if (room.npcPresent() && "wounded" === room.npcKind) {
          const applied = Math.min(heal, room.npcMaxHp - room.npcHp);
          await Typewriter.Type(
            "You cast " + spell.name() + " on " + room.npcPersonalName + ". +" + applied + " HP.",
            Style.HEALING,
          );
          await this.afterWoundedHealed(room, applied);
        } else {
          this.character.health.Restore(heal);
          await Typewriter.Type(
            "You cast " + spell.name() + " and recover " + heal + " HP.",
            Style.HEALING,
          );
        }
        break;
      }
      case Spells.Kind.MAGE_ARMOR: {
        this.character.spendSlot(spell.level());
        this.character.mageArmor = true;
        await Typewriter.Type(
          "Mage Armor settles over you. AC " + this.character.recalculateAC() + ".",
          Style.XP,
        );
        break;
      }
      case Spells.Kind.UTILITY:
      case Spells.Kind.UTILITY: {
        // Light (the only utility cantrip): a dark room stays lit
        // from now on (room.lit persists in the run save, which
        // the CAST handler autosaves), so its full detailed
        // description shows on the re-describe after this cast.
        const wasDark = room.darkUnlit();
        room.lit = true;
        room.illuminated = true;
        room.placedLight = "spell";
        room.carriedLit = false;
        await Typewriter.Type(
          (wasDark
            ? "Light blooms, and the dark room gives up its shape at last. "
            : "Light blooms, and the room's corners confess their contents. ") +
            this.bossHint(room, this.dungeonField.bossRoom()),
          Style.XP,
        );
        break;
      }
      default:
        await Typewriter.Type(spell.name() + " is for combat. Save the slot.", Style.WARNING);
        break;
    }
  }

  /**
   * A real conversation with whoever is here: generated traits and
   * a home town, returning memory (helped/healed, robbed,
   * attacked) in the greeting and the memory topic, topic
   * buttons/popups or typed keywords (why / seen / home / warning
   * / themselves / memory / sheet / goodbye), and
   * deeper/kind/neutral/rude follow-ups with the same capped
   * anti-farm opinion rules as town (see Dialogue). First-talk
   * benefits (prisoner potion, pilgrim water, ghost XP, rival
   * coins, wounded options) fire exactly once, on opening, as
   * before; hostile NPCs still refuse. Dead or resolved NPCs
   * never talk.
   */
  private async talk(room: Room, argument: string): Promise<void> {
    if (this.skyeHere(room) && !room.npcPresent()) {
      await this.talkToSkye(room);
      return;
    }
    if (!room.npcPresent()) {
      if (room.npcDead && room.npcPersonalName !== null) {
        await Typewriter.Type(
          room.npcPersonalName + " is gone. The dead do not converse.",
          Style.WARNING,
        );
      } else {
        await Typewriter.Type("There's no one here to talk to.");
      }
      return;
    }
    const name = room.npcPersonalName as string;
    const hostile = room.npcOpinion <= -30;
    const cold = room.npcOpinion < -10;
    const firstTalk = !room.npcTalked;
    room.npcDialogueVisits++;
    const visits = (room.npcDialogueVisitsBy.get(this.character.name) ?? 0) + 1;
    room.npcDialogueVisitsBy.set(this.character.name, visits);
    if (room.npcPersonality.length === 0) {
      room.npcPersonality = Dialogue.traitsFor(this.npcDialogueKey(room));
    }
    if (hostile) {
      await Typewriter.Type(
        name + ' wants nothing to do with you. "Walk away, ' + this.character.name + '."',
        Style.NPC,
      );
      room.npcTalked = true;
      NpcRegistry.updateFromRoom(room, this.character.name);
      return;
    }
    await this.sayDungeonNpc(room, DungeonDialogue.greeting(this.dungeonContext(room, visits)));
    if (firstTalk && !cold) {
      switch (room.npcKind) {
        case "wounded":
          await Typewriter.Type(
            "Options: heal (paladin Lay on Hands), give potion, " +
              "or walk away and return later.",
            Style.COMMAND,
          );
          break;
        case "prisoner":
          this.character.inventory.items.push(Items.LESSER_POTION_OF_HEALING.copy());
          await Typewriter.Type("Received: Lesser Potion of Healing.");
          this.markHelped(room);
          break;
        case "pilgrim": {
          const before = this.character.health.current;
          this.character.health.Restore(Rng.roll("1d6+2"));
          await Typewriter.Type(
            "They share blessed water; you recover " +
              (this.character.health.current - before) +
              " HP.",
          );
          this.markHelped(room);
          break;
        }
        case "ghost":
          await this.character.GainEXP(10 * this.dungeonField.floor);
          await Typewriter.Type(
            "Their story teaches you something. (+" + 10 * this.dungeonField.floor + " XP)",
          );
          this.markHelped(room);
          break;
        case "merchant":
          await Typewriter.Type(
            "Options: trade (buy/sell), talk, or walk away and return later. "
              + "The pack stays open.",
            Style.COMMAND,
          );
          break;
        case "rival":
          if (!room.npcCoins.isEmpty()) {
            const gift = room.npcCoins.copy();
            room.npcCoins.clear();
            this.character.inventory.addCoins(gift);
            await Typewriter.Type("Received: " + gift.describe() + ".");
            this.markHelped(room);
          }
          break;
        default:
          break;
      }
    } else if (firstTalk && cold) {
      await Typewriter.Type(
        name + " helps no further. Opinion matters, even down here.",
        Style.WARNING,
      );
    }
    room.npcTalked = true;
    NpcRegistry.updateFromRoom(room, this.character.name);
    this.autosave();

    const ask = Dialogue.parseAsk(argument ?? "", [name, room.npcKind as string]);
    let pending: Topic | null = ask === null ? null : Exploration.mapDungeonTopic(ask.topic);
    if (pending === null && ask !== null && ask.rawTopic !== "") {
      await Typewriter.Type(
        name + " shakes their head. \"Ask why I'm here, what I've seen, " +
          "about home, for a warning, or what I remember, " +
          this.character.name + ".\"",
        Style.WARNING,
      );
    }
    while (true) {
      if (!room.npcPresent()) {
        return;
      }
      if (pending !== null) {
        const topic = pending;
        pending = null;
        if (topic === Topic.GOODBYE) {
          await this.sayDungeonNpc(room, DungeonDialogue.goodbyeLine(this.dungeonContext(room, visits)));
          return;
        }
        if (topic === Topic.SHEET) {
          await Typewriter.Type("\n" + room.npcSheet().sheet(room.npcHp, room.npcOpinion), Style.NPC);
          continue;
        }
        const outcome = await this.discussDungeonTopic(room, topic, visits);
        if (outcome === null) {
          continue;
        }
        if (outcome.startsWith("topic:")) {
          pending = Topic.values().find((t) => t.name === outcome.substring(6)) ?? null;
          continue;
        }
        if (outcome === "goodbye") {
          await this.sayDungeonNpc(room, DungeonDialogue.goodbyeLine(this.dungeonContext(room, visits)));
        }
        return;
      }
      await this.printDungeonTopicMenu(room);
      const input = await this.io.readLine();
      if (input === null) {
        this.autosave();
        return;
      }
      const text = input.trim().toLowerCase();
      if (text === "") {
        continue;
      }
      if (Dialogue.isGoodbye(text)) {
        await this.sayDungeonNpc(room, DungeonDialogue.goodbyeLine(this.dungeonContext(room, visits)));
        return;
      }
      if (room.npcKind === "wounded" && (text === "heal" || text.startsWith("heal "))) {
        await this.healWounded(room, text.substring(4).trim());
        this.autosave();
        return;
      }
      if (room.npcKind === "wounded" && text.startsWith("give")) {
        await this.givePotion(room, text.substring(4).trim());
        this.autosave();
        return;
      }
      if (room.npcKind === "merchant" && (text === "trade" || text === "browse"
          || text.startsWith("buy ") || text.startsWith("sell "))) {
        await this.merchantTrade(room, text);
        this.autosave();
        continue;
      }
      const topic = Dialogue.parseTopicChoice(text, DungeonDialogue.MENU,
        [name, room.npcKind as string]);
      if (topic === null) {
        await Typewriter.Type(
          "Pick a number, or ask about: why, seen, home, warning, " +
            "yourself, memory. 'goodbye' to leave.",
          Style.WARNING,
        );
        continue;
      }
      pending = topic;
    }
  }

  /** One dungeon topic plus follow-ups; outcome codes as in town. */
  private async discussDungeonTopic(room: Room, topic: Topic,
      visits: number): Promise<string | null> {
    Dialogue.noteTopic(room.npcDialogueTopicsDone, this.character.name, topic);
    await this.sayDungeonNpc(room, DungeonDialogue.topicLine(topic, this.dungeonContext(room, visits)));
    NpcRegistry.updateFromRoom(room, this.character.name);
    this.autosave();
    while (true) {
      await this.printDungeonFollowUpMenu(room);
      const input = await this.io.readLine();
      if (input === null) {
        this.autosave();
        return "";
      }
      const text = input.trim().toLowerCase();
      if (text === "") {
        continue;
      }
      if (Dialogue.isGoodbye(text) || text === "6") {
        return "goodbye";
      }
      if (text === "5" || text === "topics" || text === "back to topics" || text === "menu") {
        return null;
      }
      if (room.npcKind === "wounded" && (text === "heal" || text.startsWith("heal "))) {
        await this.healWounded(room, text.substring(4).trim());
        this.autosave();
        return "";
      }
      if (room.npcKind === "wounded" && text.startsWith("give")) {
        await this.givePotion(room, text.substring(4).trim());
        this.autosave();
        return "";
      }
      if (room.npcKind === "merchant" && (text === "trade" || text === "browse"
          || text.startsWith("buy ") || text.startsWith("sell "))) {
        await this.merchantTrade(room, text);
        this.autosave();
        continue;
      }
      const tone: Tone | null = Dialogue.parseTone(text);
      if (tone === Tone.DEEPER) {
        await this.sayDungeonNpc(room, DungeonDialogue.deeperLine(topic, this.dungeonContext(room, visits)));
        continue;
      }
      if (tone !== null) {
        const repeat = (tone === Tone.KIND || tone === Tone.RUDE) &&
          Dialogue.toneAlreadyUsed(room.npcDialogueOpinionSeen,
            this.character.name, topic, tone);
        await this.sayDungeonNpc(room, DungeonDialogue.toneLine(tone, this.dungeonContext(room, visits)));
        const delta = Dialogue.applyToneOpinion(room.npcDialogueOpinionSeen,
          this.character.name, topic, tone, room.npcOpinion);
        if (delta !== 0) {
          room.npcOpinion = Math.max(-100, Math.min(100, room.npcOpinion + delta));
          await Typewriter.Type(
            "(" + room.npcPersonalName + "'s opinion of " + this.character.name +
              ": " + Town.opinionLabel(room.npcOpinion) + ".)",
            Style.ITEM,
          );
        } else if (repeat) {
          await Typewriter.Type(
            "(" + room.npcPersonalName + " has heard that from " +
              this.character.name + " before; opinion unchanged.)",
            Style.ITEM,
          );
        }
        NpcRegistry.updateFromRoom(room, this.character.name);
        this.autosave();
        return null;
      }
      const next = Dialogue.parseTopicChoice(text, DungeonDialogue.MENU,
        [room.npcPersonalName as string, room.npcKind as string]);
      if (next !== null && next !== Topic.GOODBYE) {
        return "topic:" + next.name;
      }
      await Typewriter.Type(
        "1 ask deeper, 2 kind, 3 neutral, 4 rude, 5 back to topics, " +
          "6 goodbye -- or type a topic.",
        Style.WARNING,
      );
    }
  }

  private npcDialogueKey(room: Room): string {
    return room.npcId !== null ? room.npcId
      : room.npcPersonalName + "|" + room.npcKind;
  }

  private dungeonContext(room: Room, visits: number): DungeonContext {
    const alignment = this.character.character_class?.getAlignment()?.name ?? "";
    return {
      characterName: this.character.name,
      kind: room.npcKind as string,
      npcName: room.npcPersonalName as string,
      race: room.npcRace as string,
      className: room.npcClass as string,
      alignment: room.npcAlignment as string,
      level: room.npcLevel,
      weapon: room.npcWeapon as string,
      floor: this.dungeonField.floor,
      hint: this.bossHint(room, this.dungeonField.bossRoom()),
      traits: room.npcPersonality,
      home: Dialogue.homeFor(this.npcDialogueKey(room)),
      opinion: room.npcOpinion,
      returning: room.npcReturning,
      helped: room.npcHelped,
      healed: room.npcHealedFlag,
      robbed: room.npcRobbed,
      attacked: room.npcAttacked,
      harmed: room.npcHarmed,
      timesMet: room.npcTimesMet,
      visits,
      charRace: this.character.race?.name ?? "",
      charClass: this.character.className(),
      charAlignment: alignment,
      fallen: this.character.isFallenPaladin(),
      charHp: this.character.health.current,
      charMaxHp: this.character.health.max,
      charLevel: this.character.level,
    };
  }

  /** Town topic words heard down here map to dungeon topics. */
  private static mapDungeonTopic(topic: Topic | null): Topic | null {
    if (topic === null) {
      return null;
    }
    switch (topic) {
      case Topic.SERVICE: return Topic.WARNING;
      case Topic.GOSSIP: case Topic.EVENTS: case Topic.OTHERS: return Topic.MEMORY;
      case Topic.DUNGEON: return Topic.SEEN;
      default: return topic;
    }
  }

  private async sayDungeonNpc(room: Room, line: string): Promise<void> {
    await Typewriter.Type("\n" + room.npcPersonalName + ": \"" + line + "\"", Style.NPC);
  }

  private async printDungeonTopicMenu(room: Room): Promise<void> {
    let menu = "\nTalking with " + room.npcPersonalName + " (" + room.npcKind + "):";
    const choices: ContextChoice[] = [];
    const actions: string[] = [];
    for (let i = 0; i < DungeonDialogue.MENU.length; i++) {
      const topic = DungeonDialogue.MENU[i];
      menu += "\n  " + (i + 1) + ". " +
        DungeonDialogue.topicLabel(topic, room.npcPersonalName as string);
      choices.push({ kind: "topic",
        label: DungeonDialogue.topicLabel(topic, room.npcPersonalName as string),
        command: DungeonDialogue.topicCommand(topic) });
      actions.push(DungeonDialogue.topicCommand(topic));
    }
    if (room.npcKind === "merchant") {
      menu += "\n  trade / buy <item> / sell <item> -- the pack is open";
      choices.push({ kind: "service", label: "Trade", command: "trade" });
      actions.push("trade");
    }
    if (room.npcKind === "wounded") {
      menu += "\n  heal / give potion -- help them, then step back";
      choices.push({ kind: "service", label: "Heal them", command: "heal" });
      choices.push({ kind: "service", label: "Give a potion", command: "give potion" });
      actions.push("heal", "give potion");
    }
    this.io.setContextChoices?.(choices);
    this.io.setActions?.(actions);
    await Typewriter.TypeInstant(menu, Style.COMMAND);
    if (printsActionOptions(this.io)) {
      await Typewriter.TypeInstant("[number or keyword / ask about <topic> / goodbye]", Style.COMMAND);
    }
  }

  private async printDungeonFollowUpMenu(room: Room): Promise<void> {
    const choices: ContextChoice[] = [
      { kind: "response", label: "Ask deeper", command: "ask deeper" },
      { kind: "response", label: "Say something kind", command: "kind" },
      { kind: "response", label: "Keep it neutral", command: "neutral" },
      { kind: "response", label: "Say something rude", command: "rude" },
      { kind: "response", label: "Back to topics", command: "topics" },
      { kind: "response", label: "Say goodbye", command: "goodbye" },
    ];
    this.io.setContextChoices?.(choices);
    this.io.setActions?.(["ask deeper", "kind", "neutral", "rude", "topics", "goodbye"]);
    await Typewriter.TypeInstant(
      "\n  1. Ask deeper\n  2. Say something kind\n  3. Keep it neutral" +
        "\n  4. Say something rude\n  5. Back to topics\n  6. Say goodbye",
      Style.COMMAND,
    );
    if (printsActionOptions(this.io)) {
      await Typewriter.TypeInstant("[1-6 / deeper / kind / neutral / rude / goodbye]", Style.COMMAND);
    }
  }

  private markHelped(room: Room): void {
    room.npcHelped = true;
    room.npcOpinion = Math.min(100, room.npcOpinion + 5);
  }

  /** Heal the wounded NPC with Lay on Hands (paladins only). */
  private async healWounded(room: Room, argument: string): Promise<void> {
    if (!room.npcPresent() || !("wounded" === room.npcKind)) {
      await Typewriter.Type("No wounded adventurer here to heal.", Style.WARNING);
      return;
    }
    if (!this.character.isPaladin()) {
      const kit = this.character.inventory.items
        .find((item) => item.name === "Healer's Kit");
      if (kit != null) {
        await this.useGear(room, kit);
        return;
      }
      await Typewriter.Type(
        "Only paladins can lay on hands. A healer's kit, food, or a "
          + "potion would help instead.",
        Style.WARNING,
      );
      return;
    }
    const missing = room.npcMaxHp - room.npcHp;
    let amount = Math.min(this.character.layOnHandsRemaining(), missing);
    if (argument != null && argument.trim() !== "") {
      const parsed = Exploration.parseJavaInt(argument.trim());
      if (parsed == null) {
        await Typewriter.Type("Heal how much? heal <amount>", Style.WARNING);
        return;
      }
      amount = parsed;
    }
    // Spend from the pool without healing the player: layOnHands()
    // heals self, so spend via a temporary full-health trick is
    // wrong -- use the pool directly through healAmount below.
    const healed = this.spendLayOnHandsForOther(amount, missing);
    if (healed <= 0) {
      await Typewriter.Type(
        this.character.layOnHandsRemaining() <= 0
          ? "Your lay on hands pool is empty. Rest in town to restore it."
          : "They don't need healing.",
        Style.WARNING,
      );
      return;
    }
    const fallen = this.character.isFallenPaladin();
    await Typewriter.Type(
      "You lay a " +
        (fallen ? "cold, dark" : "glowing") +
        " hand on " +
        room.npcPersonalName +
        "'s wound. +" +
        healed +
        " HP. (Pool left: " +
        this.character.layOnHandsRemaining() +
        ")",
      Style.HEALING,
    );
    if ("Paladin" === room.npcClass) {
      await Typewriter.Type(
        room.npcPersonalName +
          " stares at " +
          (fallen
            ? 'the dark light. "...An oathbreaker with mercy. Huh."'
            : 'the light. "An oath kept. Thank you."'),
        Style.NPC,
      );
    }
    await this.afterWoundedHealed(room, healed);
  }

  /** Spend Lay on Hands pool on someone else; returns HP restored. */
  private spendLayOnHandsForOther(amount: number, missing: number): number {
    const healed = Math.max(
      0,
      Math.min(amount, Math.min(this.character.layOnHandsRemaining(), missing)),
    );
    if (healed > 0) {
      this.character.spendLayOnHands(healed);
    }
    return healed;
  }

  /** Give the wounded NPC your weakest healing potion. */
  private async givePotion(room: Room, argument: string): Promise<void> {
    void argument;
    if (!room.npcPresent() || !("wounded" === room.npcKind)) {
      await Typewriter.Type("No wounded adventurer here to give a potion to.", Style.WARNING);
      return;
    }
    // Java compares PotionLevel ordinals; index into declaration order
    // works whatever the enum representation is.
    const levelOrder = [
      ItemPotion.PotionLevel.LESSER,
      ItemPotion.PotionLevel.SMALL,
      ItemPotion.PotionLevel.MEDIUM,
      ItemPotion.PotionLevel.LARGE,
      ItemPotion.PotionLevel.GREATER,
    ];
    let weakest: ItemPotion | null = null;
    for (const item of this.character.inventory.items) {
      if (item instanceof ItemPotion && item.type === ItemPotion.PotionType.HEALTH_POTION) {
        const potion = item;
        if (
          weakest == null ||
          levelOrder.indexOf(potion.level) < levelOrder.indexOf(weakest.level)
        ) {
          weakest = potion;
        }
      }
    }
    if (weakest == null) {
      // No potion: a healer's kit charge or shared food still helps.
      const kit = this.character.inventory.items
        .find((item) => item.name === "Healer's Kit");
      if (kit != null) {
        await this.useGear(room, kit);
        return;
      }
      const food = this.character.inventory.items
        .find((item) => Gear.isFood(item));
      if (food != null) {
        const def = Gear.def(food.name) as Gear.Def;
        const healedFood = Math.min(room.npcMaxHp - room.npcHp,
          await playerRoll(this.io, food.name, def.heal as string));
        if (Gear.spendCharge(food) !== "spent") {
          this.removeCarried(food);
        }
        await Typewriter.Type("You share your " + food.name + " with "
          + room.npcPersonalName + ". +" + healedFood + " HP.",
          Style.HEALING);
        await this.afterWoundedHealed(room, healedFood);
        return;
      }
      await Typewriter.Type("You have no healing potion, kit, or food to give.",
        Style.WARNING);
      return;
    }
    const weakestIndex = this.character.inventory.items.indexOf(weakest);
    if (weakestIndex >= 0) {
      this.character.inventory.items.splice(weakestIndex, 1);
    }
    const healed = Math.min(room.npcMaxHp - room.npcHp, await playerRoll(this.io, weakest.name, weakest.level.getValue()));
    await Typewriter.Type(
      "You give " + room.npcPersonalName + " your " + weakest.name + ". +" + healed + " HP.",
      Style.HEALING,
    );
    await this.afterWoundedHealed(room, healed);
  }

  /** Shared wounded resolution: partial stabilizes, full heals + reward + departs. */
  private async afterWoundedHealed(room: Room, healed: number): Promise<void> {
    room.npcHp += healed;
    room.npcHealedFlag = true;
    room.npcHelped = true;
    room.npcOpinion = Math.min(100, room.npcOpinion + (room.npcHp >= room.npcMaxHp ? 25 : 10));
    const hint = this.bossHint(room, this.dungeonField.bossRoom());
    if (room.npcHp >= room.npcMaxHp) {
      room.npcResolved = true;
      await Typewriter.Type(
        room.npcPersonalName +
          ' stands, steadier. "I owe you, ' +
          this.character.name +
          ". " +
          hint +
          '"',
        Style.NPC,
      );
      if (!room.npcRewardCoins.isEmpty()) {
        this.character.inventory.addCoins(room.npcRewardCoins);
        await Typewriter.Type(
          "Received: " + room.npcRewardCoins.describe() + " in coins.",
          Style.CURRENCY,
        );
        room.npcRewardCoins.clear();
      }
      if (room.npcRewardItem != null) {
        const reward = (Items.byName(room.npcRewardItem) as Item).copy();
        if (!(Gear.isRevive(reward) && this.character.carriesRevive())) {
          this.character.inventory.items.push(reward);
        }
        await Typewriter.Type("Received: " + room.npcRewardItem + ".", Style.ITEM);
        room.npcRewardItem = null;
      }
      if (this.townField != null) {
        await this.printQuestMessages(Quests.event(this.townField, this.character,
          "HEAL", "", 1));
      }
      const xp = 25 * this.dungeonField.floor;
      await this.character.GainEXP(xp);
      // Fully healed = ally (0.6.0): they follow at a distance
      // and meet you at the boss, weapon ready. One ally per
      // run; a second fully-healed adventurer heads for the
      // entrance instead (the first keeps the promise).
      if (this.dungeonField.ally === null) {
        const sheet = room.npcSheet();
        const weapon = Items.byName(sheet.weaponName);
        this.dungeonField.ally = {
          name: room.npcPersonalName as string,
          race: sheet.race,
          className: sheet.className,
          level: sheet.level,
          hp: room.npcMaxHp,
          maxHp: room.npcMaxHp,
          ac: sheet.ac(),
          dexMod: Math.floor(((sheet.stats[1] ?? 10) - 10) / 2),
          weapon: sheet.weaponName || "Dagger",
          weaponDamage: weapon instanceof Weapon ? weapon.damage : "1d6",
          attackBonus: sheet.attackBonus(),
          damageBonus: sheet.abilityMod(),
          fromRoomId: room.id,
          down: false,
        };
        await Typewriter.Type(
          "Kindness teaches something too. (+" + xp + " XP) "
            + room.npcPersonalName + " rolls their shoulders, checks "
            + "their weapon, and falls in behind you. \"You pulled me "
            + "out of this room. When you face the boss, I'll be there.\"",
          Style.XP,
        );
      } else {
        await Typewriter.Type(
          "Kindness teaches something too. (+" +
            xp +
            " XP) " +
            room.npcPersonalName +
            " limps off toward the entrance -- you may meet again.",
          Style.XP,
        );
      }
    } else {
      await Typewriter.Type(
        room.npcPersonalName +
          " breathes easier (" +
          room.npcHp +
          "/" +
          room.npcMaxHp +
          ' HP). "Stabilized, at least. ' +
          hint +
          '"',
        Style.NPC,
      );
      if (!room.npcPartialReward && !room.npcRewardCoins.isEmpty()) {
        // Lesser reward: half the coins (exact coins, smallest first).
        const half = Math.max(1, Math.trunc(room.npcRewardCoins.totalCopper() / 2));
        const part = Coins.exactFrom(room.npcRewardCoins, half, true);
        if (part != null) {
          room.npcRewardCoins.subtractAll(part);
          this.character.inventory.addCoins(part);
          await Typewriter.Type("Received: " + part.describe() + " in coins.", Style.CURRENCY);
        }
        room.npcPartialReward = true;
      }
      await Typewriter.Type("They remain here. Heal them fully, or come back later.", Style.COMMAND);
    }
    NpcRegistry.updateFromRoom(room, this.character.name);
  }

  /** Unlisted steal, same hidden rule as town. Caught = combat. */
  /** Dungeon merchant present and willing to trade. */
  private merchantHere(room: Room): boolean {
    return room.npcPresent() && room.npcKind === "merchant";
  }

  /** Opinion multiplier, mirroring town shop pricing. */
  private static opinionMultiplier(opinion: number): number {
    if (opinion >= 20) return 0.95;
    if (opinion >= 0) return 1.0;
    if (opinion >= -19) return 1.10;
    if (opinion >= -49) return 1.25;
    return 1.5;
  }

  /** Buy price: 125% of catalog (dungeon markup), opinion-adjusted. */
  merchantPriceCopper(room: Room, item: Item): number {
    return Math.max(1, Math.ceil(Money.priceCopper(item) * 1.25
      * Exploration.opinionMultiplier(room.npcOpinion) - 1e-9));
  }

  /** Sell price: 50% of catalog, opinion-adjusted like town. */
  merchantBuyPriceCopper(room: Room, item: Item): number {
    const fraction = room.npcOpinion >= 20 ? 0.55
      : room.npcOpinion >= 0 ? 0.50
      : room.npcOpinion >= -19 ? 0.45
      : room.npcOpinion >= -49 ? 0.35 : 0.25;
    return Math.max(1, Math.floor(Money.priceCopper(item) * fraction + 1e-9));
  }

  /**
   * Trade with the dungeon merchant: 'trade' lists finite stock,
   * 'buy <name or number>' buys, 'sell <name>' sells from pack.
   * Stock and till live on the room (npcStock/npcCoins), persist
   * in the run save, and pool as loot if the merchant dies.
   */
  async merchantTrade(room: Room, text: string): Promise<void> {
    if (!this.merchantHere(room)) {
      await Typewriter.Type("No merchant here to trade with. "
        + "Lawrence and Holo work the town market; down here, keep walking.",
        Style.WARNING);
      return;
    }
    const name = room.npcPersonalName as string;
    if (room.npcOpinion <= -30) {
      await Typewriter.Type(name + " folds their arms. \"No trade, "
        + this.character.name + ". Not after last time.\"", Style.NPC);
      return;
    }
    const clean = text.trim().toLowerCase();
    if (clean.startsWith("buy ")) {
      const wanted = clean.substring(4).replace(/^the /, "").trim();
      const stock: Item[] = [];
      for (const stockName of room.npcStock) {
        const item = Items.byName(stockName);
        if (item != null) stock.push(item);
      }
      let item: Item | null = null;
      let match: Items.Match | null = null;
      const index = Exploration.parseJavaInt(wanted);
      if (index != null) {
        if (index - 1 >= 0 && index - 1 < stock.length) item = stock[index - 1];
      } else {
        match = Items.matchIn(stock, wanted);
        item = match.item;
      }
      if (item === null) {
        await Typewriter.Type(match !== null && match.ambiguous.length !== 0
          ? "\"Which one, " + this.character.name + "? "
            + match.ambiguous.map((c) => c.name).join(", ") + " -- buy the number.\""
          : "\"Not in the pack, " + this.character.name
            + ",\" " + name + " says. \"'trade' shows what is.\"", Style.WARNING);
        return;
      }
      if (Gear.isRevive(item) && this.character.carriesRevive()) {
        await Typewriter.Type("\"One charm to a soul, "
          + this.character.name + ",\" " + name
          + " says. \"Yours is already spoken for.\"", Style.WARNING);
        return;
      }
      const heavy = this.character.carryRefusal(item.name, item.weight);
      if (heavy != null) {
        await Typewriter.Type("\"" + heavy + "\"", Style.WARNING);
        return;
      }
      const price = this.merchantPriceCopper(room, item);
      const purse = this.character.inventory.coins();
      if (purse.totalCopper() < price) {
        await Typewriter.Type("\"" + Money.describeCopper(price) + ", "
          + this.character.name + ". Dungeon prices. The stairs charge more.\"",
          Style.WARNING);
        return;
      }
      const transaction = Coins.pay(purse, room.npcCoins, price);
      if (transaction === null) {
        await Typewriter.Type("\"Change,\" " + name + " says, \"is a town custom. "
          + "Smaller coins, " + this.character.name + ".\"", Style.WARNING);
        return;
      }
      this.character.inventory.setCoins(purse);
      room.npcStock.splice(room.npcStock.indexOf(item.name), 1);
      this.character.inventory.items.push(item.copy());
      room.npcOpinion = Math.min(100, room.npcOpinion + 1);
      await Typewriter.Type("You buy the " + item.name + " from " + name
        + " for " + Money.describeCopper(price) + ". "
        + transaction.describe("You hand over") + " Purse: "
        + Money.describePurse(this.character.inventory) + ".", Style.ITEM);
      NpcRegistry.updateFromRoom(room, this.character.name);
      this.autosave();
      return;
    }
    if (clean.startsWith("sell ")) {
      const wanted = clean.substring(5).replace(/^the /, "").trim();
      const match = Items.matchIn(this.character.inventory.items, wanted);
      if (match.item === null) {
        await Typewriter.Type(match.ambiguous.length !== 0
          ? "\"Which one, " + this.character.name + "? "
            + match.ambiguous.map((c) => c.name).join(", ") + "\""
          : "\"Nothing by that name in your pack, " + this.character.name
            + ". Unequip it first if you're wearing it.\"", Style.WARNING);
        return;
      }
      if (Quests.isQuestItem(match.item.name)) {
        await Typewriter.Type("\"Board work,\" " + name
          + " says, hands up. \"Even down here. Especially down here.\"",
          Style.WARNING);
        return;
      }
      const price = this.merchantBuyPriceCopper(room, match.item);
      const purse = this.character.inventory.coins();
      const transaction = Coins.payout(room.npcCoins, purse, price);
      if (transaction === null) {
        await Typewriter.Type("\"Till's light, " + this.character.name
          + ",\" " + name + " says. \"Buy something, or try Rose in town.\"",
          Style.WARNING);
        return;
      }
      this.character.inventory.setCoins(purse);
      this.character.inventory.items.splice(
        this.character.inventory.items.indexOf(match.item), 1);
      room.npcStock.push(match.item.name);
      room.npcOpinion = Math.min(100, room.npcOpinion + 1);
      await Typewriter.Type("You sell the " + match.item.name + " to " + name
        + " for " + Money.describeCopper(price) + ". "
        + transaction.describe(name + " pays") + " Purse: "
        + Money.describePurse(this.character.inventory) + ".", Style.CURRENCY);
      if (this.townField != null) {
        await this.printQuestMessages(Quests.event(this.townField,
          this.character, "SELL", "", price));
      }
      NpcRegistry.updateFromRoom(room, this.character.name);
      this.autosave();
      return;
    }
    // Bare trade/browse: list finite stock and pack sell prices.
    await Typewriter.Type(name + " opens the pack. \"Dungeon prices, "
      + this.character.name + " -- 125% of town catalog, opinion permitting. "
      + "I buy at half. 'buy <name or number>', 'sell <name>'.\"", Style.NPC);
    await Typewriter.TypeInstant("Your purse: "
      + Money.describePurse(this.character.inventory), Style.CURRENCY);
    if (room.npcStock.length === 0) {
      await Typewriter.TypeInstant("The pack is empty. Sold out, down here, "
        + "of all places.", Style.WARNING);
    }
    room.npcStock.forEach((stockName, i) => {
      const item = Items.byName(stockName);
      if (item != null) {
        void Typewriter.TypeInstant("  " + (i + 1) + ". " + item.name
          + " -- " + Money.describeCopper(this.merchantPriceCopper(room, item))
          + " each", Style.PRICE);
      }
    });
    if (this.character.inventory.items.length !== 0) {
      const sellable = groupItems(this.character.inventory.items).map((g) =>
        g.label + " (" + Money.describeCopper(
          this.merchantBuyPriceCopper(room, g.item)) + " each)");
      await Typewriter.TypeInstant("In your pack (" + name + " buys): "
        + sellable.join(", "), Style.ITEM);
    }
  }

  private async stealFromNpc(room: Room): Promise<Exploration.Result | null> {
    if (this.skyeHere(room) && !room.npcPresent()) {
      return this.stealFromSkye(room);
    }
    if (!room.npcPresent()) {
      await Typewriter.Type("No one here to steal from.", Style.WARNING);
      return null;
    }
    const dc = room.npcStealDc + Math.max(0, Math.trunc(-room.npcOpinion / 10));
    const bonus =
      this.character.stats.core.GetDexterityMod() +
      (this.character.className().toLowerCase() === "rogue"
        ? this.character.CalculateProficiency()
        : 0) + Gear.stealBonus(this.character.inventory.items);
    const roll = await playerRoll(this.io, "Stealth (steal)", "d20") + bonus;
    await Typewriter.Type(
      "You try to steal from " + room.npcName + "... (stealth " + roll + " vs DC " + dc + ")",
    );
    if (roll < dc) {
      room.npcRobbed = true;
      room.npcHarmed = true;
      room.npcOpinion = Math.max(-100, room.npcOpinion - 20);
      await Typewriter.Type(
        room.npcPersonalName + ' catches your wrist. "Really, ' + this.character.name + '?"',
        Style.ENEMY,
      );
      return this.npcCombat(room);
    }
    room.npcRobbed = true;
    room.npcOpinion = Math.max(-100, room.npcOpinion - 10);
    // Carry-one (0.6.0): a second charm is never stolen; it
    // stays in the pack/pocket and the steal finds other loot.
    const stealable = (names: string[]): string[] =>
      this.character.carriesRevive()
        ? names.filter((n) => {
            const it = Items.byName(n);
            return it === null || !Gear.isRevive(it);
          })
        : names;
    let loot: string | null = null;
    if (room.npcKind === "merchant"
        && stealable(room.npcStock).length > 0
        && Rng.nextInt(100) < 50) {
      const pool = stealable(room.npcStock);
      const name = pool[Rng.nextInt(pool.length)];
      room.npcStock.splice(room.npcStock.indexOf(name), 1);
      this.character.inventory.items.push((Items.byName(name) as Item).copy());
      loot = "the " + name + " from the merchant's pack";
    } else if (stealable(room.npcCarried).length > 0
        && Rng.nextInt(100) < 50) {
      const pool = stealable(room.npcCarried);
      const picked = pool[Rng.nextInt(pool.length)];
      const name = room.npcCarried.splice(
        room.npcCarried.indexOf(picked), 1)[0];
      this.character.inventory.items.push((Items.byName(name) as Item).copy());
      loot = "the " + name;
    } else if (!room.npcCoins.isEmpty()) {
      const take = Math.min(room.npcCoins.totalCopper(), 50 + Rng.nextInt(150));
      const exact = Coins.exactFrom(room.npcCoins, take, true);
      if (exact != null) {
        room.npcCoins.subtractAll(exact);
        this.character.inventory.addCoins(exact);
        loot = exact.describe() + " in coins";
      }
    }
    await Typewriter.Type(
      "You get away with " +
        (loot == null ? "nothing but a racing heart" : loot) +
        ". " +
        room.npcPersonalName +
        " will notice. They always notice.",
      Style.ITEM,
    );
    NpcRegistry.updateFromRoom(room, this.character.name);
    return null;
  }

  /** Combat with a dungeon NPC: defuse allowed, death -> room loot pool. */
  private async npcCombat(room: Room): Promise<Exploration.Result | null> {
    const sheet = room.npcSheet();
    const enemy = sheet.toEnemy(
      room.npcHp,
      room.npcLayPool < 0 ? sheet.layOnHandsMax() : room.npcLayPool,
      room.npcSmites < 0 ? sheet.smiteMax() : room.npcSmites,
      room.npcGreaterSmites < 0 ? sheet.greaterSmiteMax() : room.npcGreaterSmites,
      room.npcSecondWindUsed,
    );
    const combat = new Combat(this.io, this.character);
    if (room.hazard != null) {
      combat.roomHazard = room.hazard;
      room.hazard = null;
    }
    const attempts = [0];
    combat.setDefuseHandler({
      attempt: async (fight, foe) => {
      void foe;
      const dc =
        12 +
        Math.max(0, Math.trunc(-room.npcOpinion / 10)) +
        Math.trunc(fight.damageDealt / 10) +
        attempts[0] * 2;
      attempts[0]++;
      const roll =
        await playerRoll(this.io, "Persuasion (defuse)", "d20") +
        this.character.stats.core.GetCharismaMod() +
        this.character.CalculateProficiency();
      await Typewriter.Type(
        "\nYou lower your weapon and talk fast. (persuasion " + roll + " vs DC " + dc + ")",
      );
      if (roll >= dc) {
        room.npcOpinion = Math.max(-100, room.npcOpinion - 15);
        await Typewriter.Type(
          room.npcPersonalName +
            " lowers their " +
            room.npcWeapon +
            '. "Fine. Walk away, ' +
            this.character.name +
            ". We're not done, you and I.\"",
          Style.NPC,
        );
        return true;
      }
      room.npcOpinion = Math.max(-100, room.npcOpinion - 2);
      await Typewriter.Type(
        room.npcPersonalName + " is not listening, " + this.character.name + ".",
        Style.ENEMY,
      );
        return false;
      },
    });
    const outcome = await combat.Encounter(enemy);
    room.npcHp = Math.max(0, enemy.hp);
    room.npcLayPool = enemy.layOnHandsPool;
    room.npcSmites = enemy.smitesLeft;
    room.npcGreaterSmites = enemy.greaterSmitesLeft;
    room.npcSecondWindUsed = enemy.secondWindUsed;
    switch (outcome) {
      case Combat.Outcome.VICTORY:
        room.npcDead = true;
        room.npcHp = 0;
        // Nothing auto-taken: gear, purse, and any wounded reward
        // land in the room loot pool, piece by piece.
        room.lootItems.push(...sheet.gearNames());
        if (room.npcStock.length > 0) {
          room.lootItems.push(...room.npcStock);
          room.npcStock = [];
        }
        if (room.npcRewardItem != null) {
          room.lootItems.push(room.npcRewardItem);
          room.npcRewardItem = null;
        }
        room.lootCoins.addAll(room.npcCoins);
        room.lootCoins.addAll(room.npcRewardCoins);
        room.npcCoins.clear();
        room.npcRewardCoins.clear();
        await Typewriter.Type(
          "\n" +
            room.npcName +
            " is dead. Their gear and coins lie here, " +
            "unclaimed -- take what you choose.",
          Style.ITEM,
        );
        break;
      case Combat.Outcome.DEFEAT:
        this.character.deathCause = room.npcName + ", on floor " + this.dungeonField.floor;
        NpcRegistry.updateFromRoom(room, this.character.name);
        this.autosave();
        return Exploration.Result.DIED;
      case Combat.Outcome.FLED:
        room.npcOpinion = Math.max(-100, room.npcOpinion - 10);
        await Typewriter.Type(
          room.npcPersonalName +
            " lets you run, " +
            this.character.name +
            ". They will remember.",
          Style.WARNING,
        );
        break;
      case Combat.Outcome.DEFUSED:
        break;
      default:
        NpcRegistry.updateFromRoom(room, this.character.name);
        this.autosave();
        return Exploration.Result.QUIT_SAVED;
    }
    NpcRegistry.updateFromRoom(room, this.character.name);
    this.autosave();
    return null;
  }


  // ------------------------------------------------------------------
  // Quests + Skye at the dungeon entrance (returning never ends the run)
  // ------------------------------------------------------------------

  /** 'quests' / 'abandon' / 'turn in' (Skye) / 'accept' (town only). */
  private async questCommand(room: Room, text: string): Promise<void> {
    if (this.townField == null) {
      await Typewriter.Type("No quest journal down here.", Style.WARNING);
      return;
    }
    const town = this.townField;
    if (text === "quests" || text === "journal"
      || text === "quest log" || text === "quest") {
      for (const line of Quests.journalLines(town, this.character)) {
        await Typewriter.TypeInstant(line, Style.ITEM);
      }
      return;
    }
    if (text.startsWith("accept")) {
      await Typewriter.Type("Postings are accepted at the notice boards in town -- dungeon at the gate, woods at the woods edge, civic at the mayor's hall. "
        + "Skye can sell you a potion, though.", Style.WARNING);
      return;
    }
    if (text.startsWith("abandon")) {
      await Typewriter.Type(Quests.abandon(town, this.character,
        text.substring("abandon".length).trim()), Style.WARNING);
      town.save();
      return;
    }
    // turn in: only Skye receives work down here.
    const query = text.replace(/^turn ?in\s*/, "").trim();
    let quest = Quests.match(town.activeQuests, query);
    if (quest == null && query === "") {
      for (const active of town.activeQuests) {
        if (active.complete() && active.giver === TownNpc.SKYE.name) {
          quest = active;
          break;
        }
      }
    }
    if (quest == null) {
      await Typewriter.Type("Turn in which quest? 'quests' lists them.", Style.WARNING);
      return;
    }
    if (quest.giver !== TownNpc.SKYE.name || !this.skyeHere(room)) {
      await Typewriter.Type("\"" + quest.title + "\" turns in to " + quest.giver
        + " in person, in town"
        + (quest.giver === TownNpc.SKYE.name
            ? " -- or here at the entrance room." : "."), Style.WARNING);
      return;
    }
    await Typewriter.Type(await Quests.turnIn(town, this.character, quest, false), Style.XP);
    town.save();
  }

  /** 'buy <item>' / 'buyback' / 'skye' at the entrance room. */
  private async buyFromSkye(room: Room,
    text: string): Promise<Exploration.Result | null> {
    if (!this.skyeHere(room) || this.townField == null) {
      await Typewriter.Type(this.townField != null && !this.townField.alive(TownNpc.SKYE)
        ? "Skye is gone. Nobody recovers the fallen anymore."
        : "Skye keeps the entrance room. Head back to the stairs to buy.",
        Style.WARNING);
      return null;
    }
    if (text === "buyback" || text === "skye" || text === "buy") {
      await this.skyeBuyScreen(room);
      return null;
    }
    const wanted = text.substring(4).replace(/^the /, "").trim();
    await this.buySkyeItem(wanted);
    this.autosave();
    return null;
  }

  private async buySkyeItem(wanted: string): Promise<void> {
    const town = this.townField as Town;
    const stock: Item[] = [];
    // Numbered as the grouped blanket listing shows them.
    for (const name of town.skyeStockGrouped().keys()) {
      const item = Items.byName(name);
      if (item != null) {
        stock.push(item);
      }
    }
    let item: Item | null = null;
    let match: Items.Match | null = null;
    if (/^-?\d+$/.test(wanted)) {
      const index = parseInt(wanted, 10) - 1;
      if (index >= 0 && index < stock.length) {
        item = stock[index];
      }
    } else {
      match = Items.matchIn(stock, wanted);
      item = match.item;
    }
    if (item != null) {
      await Typewriter.Type(town.buyFromSkye(this.character, item), Style.ITEM);
      await this.printQuestMessages(Quests.refreshProgress(town, this.character));
    } else if (match != null && match.ambiguous.length > 0) {
      await Typewriter.Type("\"Which one, " + this.character.name + "? "
        + Exploration.joinNames(match.ambiguous) + " -- buy the number.\"", Style.WARNING);
    } else {
      await Typewriter.Type("\"Not on the blanket, " + this.character.name
        + ". What you see is what came back up.\"", Style.WARNING);
    }
    town.save();
  }

  /** Skye's blanket, mid-run: browse and buy; the run goes on. */
  private async skyeBuyScreen(room: Room): Promise<void> {
    const town = this.townField as Town;
    await Typewriter.Type("\n" + TownDialogue.line(TownNpc.SKYE,
      TownDialogue.greeting(TownNpc.SKYE, town,
        town.charactersSeen.includes(this.character.name)),
      town, this.character.name), Style.NPC);
    while (true) {
      if (!this.skyeHere(room) || this.character.health.current < 1) {
        return;
      }
      await Typewriter.TypeInstant("\nYour purse: "
        + Money.describePurse(this.character.inventory), Style.CURRENCY);
      if (town.skyeStock.length === 0) {
        await Typewriter.TypeInstant("The blanket is bare. \"One potion restocks when "
          + "somebody delves again, " + this.character.name + ".\"",
          Style.WARNING);
      } else {
        let listing = 0;
        for (const [name, count] of town.skyeStockGrouped()) {
          const item = Items.byName(name);
          if (item != null) {
            listing++;
            await Typewriter.TypeInstant("  " + listing + ". " + item.name
              + (count > 1 ? " x" + count : "") + " -- "
              + (town.skyeEffectivePriceCopper(item) === 0 ? "FREE" : Money.describeCopper(town.skyePriceCopper(item)) + " each"), Style.PRICE);
          }
        }
      }
      if (printsActionOptions(this.io)) {
        await Typewriter.Type("[buy <name or number> / talk / leave]", Style.COMMAND);
      }
      this.io.setActions?.(["talk", "leave"]);
      const purseCopper = this.character.inventory.coins().totalCopper();
      const buyItems = [...town.skyeStockGrouped().entries()]
        .map(([name, count]) => ({ item: Items.byName(name), count }))
        .filter((entry): entry is { item: Item; count: number } =>
          entry.item != null)
        .map(({ item, count }) => {
          const price = town.skyeEffectivePriceCopper(item);
          return {
            label: "Buy " + item.name + (count > 1 ? " x" + count : ""),
            detail: (price === 0 ? "FREE" : Money.describeCopper(price) + " each"),
            command: "buy " + item.name.toLowerCase(),
            disabled: purseCopper < price,
            disabledReason: purseCopper < price
              ? "can't afford it" : undefined,
          };
        });
      this.io.setClickableItems?.("Skye's blanket -- buyback", buyItems);
      const choices: ContextChoice[] = [{
        kind: "npc", label: TownNpc.SKYE.fullName(), command: "talk",
        detail: Town.opinionLabel(town.opinion(TownNpc.SKYE)),
      }];
      for (const item of buyItems) {
        choices.push({ kind: "buyback", label: item.label,
          command: item.command, detail: item.detail,
          disabled: item.disabled,
          disabledReason: item.disabledReason });
      }
      choices.push({ kind: "quest", label: "Quest log", command: "quests",
        detail: town.activeQuests.length + " active" });
      this.io.setContextChoices?.(choices);
      const input = await this.io.readLine();
      if (input == null) {
        this.autosave();
        return;
      }
      const text = input.trim().toLowerCase();
      if (text === "leave" || text === "back" || text === "done"
        || text === "exit") {
        return;
      }
      if (text.startsWith("buy ")) {
        await this.buySkyeItem(text.substring(4).replace(/^the /, "").trim());
      } else if (text === "talk" || text.startsWith("talk")
        || text.startsWith("ask")) {
        await this.talkToSkye(room);
        return;
      } else if (text === "quests" || text === "journal") {
        await this.questCommand(room, text);
      } else {
        await Typewriter.Type("Try: buy lesser potion of healing, buy 1, talk, leave.",
          Style.WARNING);
      }
      this.autosave();
      if (!(await this.pauseAndClear())) {
        this.autosave();
        return;
      }
    }
  }

  /**
   * A real conversation with Skye at the entrance, same topics,
   * follow-ups, and capped opinion rules as in town. The buyback
   * service opens from inside; leaving it returns to the run.
   */
  private async talkToSkye(room: Room): Promise<void> {
    const town = this.townField as Town;
    const npc = TownNpc.SKYE;
    const visits = town.noteDialogueVisit(npc, this.character.name);
    town.save();
    const knownFace = town.charactersSeen.includes(this.character.name);
    await Typewriter.Type("\nSkye: \"" + TownConversation.greeting(npc, town,
      this.character, visits, knownFace) + "\"", Style.NPC);
    while (true) {
      let menu = "\nTalking with " + npc.fullName() + " ("
        + Town.opinionLabel(town.opinion(npc)) + "):";
      const choices: ContextChoice[] = [];
      TownConversation.MENU.forEach((topic, i) => {
        menu += "\n  " + (i + 1) + ". " + TownConversation.topicLabel(npc, topic);
        choices.push({ kind: "topic", label: TownConversation.topicLabel(npc, topic),
          command: TownConversation.topicCommand(topic) });
      });
      menu += "\n  " + TownConversation.serviceLabel(npc) + " ('buyback')";
      choices.push({ kind: "service", label: TownConversation.serviceLabel(npc),
        command: "buyback" });
      this.io.setContextChoices?.(choices);
      await Typewriter.TypeInstant(menu, Style.COMMAND);
      const input = await this.io.readLine();
      if (input == null) {
        this.autosave();
        return;
      }
      const text = input.trim().toLowerCase();
      if (text === "") {
        continue;
      }
      if (Dialogue.isGoodbye(text)) {
        await Typewriter.Type("\nSkye: \"" + TownConversation.goodbyeLine(npc,
          town, this.character) + "\"", Style.NPC);
        return;
      }
      if (text === "buyback" || text === "skye" || text === "buy"
        || text.startsWith("buy ")) {
        if (text.startsWith("buy ")) {
          await this.buySkyeItem(text.substring(4).replace(/^the /, "").trim());
        } else {
          await this.skyeBuyScreen(room);
        }
        return;
      }
      const ask = Dialogue.parseAsk(text, TownConversation.npcNames());
      const topic = Dialogue.parseTopicChoice(text,
        TownConversation.MENU, TownConversation.npcNames());
      if (topic == null) {
        await Typewriter.Type("Pick a number, or ask about: yourself, trade, gossip, "
          + "dungeon, others, recent events. 'buyback' for the blanket, "
          + "'goodbye' to leave.", Style.WARNING);
        continue;
      }
      if (topic === Topic.GOODBYE) {
        await Typewriter.Type("\nSkye: \"" + TownConversation.goodbyeLine(npc,
          town, this.character) + "\"", Style.NPC);
        return;
      }
      if (topic === Topic.SHEET) {
        await Typewriter.Type("\n" + npc.sheet(town.state(npc).currentHp,
          town.opinion(npc)), Style.NPC);
        continue;
      }
      const other = ask != null ? ask.other
        : Dialogue.otherNamed(text, TownConversation.npcNames());
      if (!(await this.discussSkyeTopic(topic, other))) {
        return;
      }
    }
  }

  /** One Skye topic plus follow-ups; false when the talk ends. */
  private async discussSkyeTopic(topic: Topic, other: string): Promise<boolean> {
    const town = this.townField as Town;
    const npc = TownNpc.SKYE;
    const state = town.state(npc);
    Dialogue.noteTopic(state.dialogueTopicsDone, this.character.name, topic);
    const otherNpc = other === "" ? null : TownConversation.byName(other);
    await Typewriter.Type("\nSkye: \"" + TownConversation.topicLine(npc, topic, town,
      this.character, otherNpc) + "\"", Style.NPC);
    town.save();
    while (true) {
      const choices: ContextChoice[] = [
        { kind: "response", label: "Ask deeper", command: "ask deeper" },
        { kind: "response", label: "Say something kind", command: "kind" },
        { kind: "response", label: "Keep it neutral", command: "neutral" },
        { kind: "response", label: "Say something rude", command: "rude" },
        { kind: "response", label: "Back to topics", command: "topics" },
        { kind: "response", label: "Say goodbye", command: "goodbye" },
        { kind: "service", label: TownConversation.serviceLabel(npc),
          command: "buyback" },
      ];
      this.io.setContextChoices?.(choices);
      await Typewriter.TypeInstant("\n  1. Ask deeper\n  2. Say something kind"
        + "\n  3. Keep it neutral\n  4. Say something rude"
        + "\n  5. Back to topics\n  6. Say goodbye", Style.COMMAND);
      const input = await this.io.readLine();
      if (input == null) {
        this.autosave();
        return false;
      }
      const text = input.trim().toLowerCase();
      if (text === "") {
        continue;
      }
      if (Dialogue.isGoodbye(text) || text === "6") {
        await Typewriter.Type("\nSkye: \"" + TownConversation.goodbyeLine(npc,
          town, this.character) + "\"", Style.NPC);
        return false;
      }
      if (text === "5" || text === "topics" || text === "menu") {
        return true;
      }
      const tone = Dialogue.parseTone(text);
      if (tone === Tone.DEEPER) {
        await Typewriter.Type("\nSkye: \"" + TownConversation.deeperLine(npc, topic,
          town, this.character) + "\"", Style.NPC);
        continue;
      }
      if (tone != null) {
        const repeat = (tone === Tone.KIND || tone === Tone.RUDE)
          && Dialogue.toneAlreadyUsed(state.dialogueOpinionSeen,
            this.character.name, topic, tone);
        await Typewriter.Type("\nSkye: \"" + TownConversation.toneLine(npc, tone,
          town, this.character) + "\"", Style.NPC);
        const delta = Dialogue.applyToneOpinion(state.dialogueOpinionSeen,
          this.character.name, topic, tone, town.opinion(npc));
        if (delta !== 0) {
          town.adjustOpinion(npc, delta);
          await Typewriter.Type("(Skye's opinion of " + this.character.name + ": "
            + Town.opinionLabel(town.opinion(npc)) + ".)", Style.ITEM);
        } else if (repeat) {
          await Typewriter.Type("(Skye has heard that from " + this.character.name
            + " before; opinion unchanged.)", Style.ITEM);
        }
        town.save();
        return true;
      }
      await Typewriter.Type("1 ask deeper, 2 kind, 3 neutral, 4 rude, "
        + "5 back to topics, 6 goodbye.", Style.WARNING);
    }
  }

  /** Unlisted steal from Skye at the entrance; caught = combat. */
  private async stealFromSkye(room: Room): Promise<Exploration.Result | null> {
    const town = this.townField as Town;
    const dc = TownNpc.SKYE.stealDc
      + Math.max(0, Math.trunc(-town.opinion(TownNpc.SKYE) / 10));
    const bonus = this.character.stats.core.GetDexterityMod()
      + (this.character.className().toLowerCase() === "rogue"
        ? this.character.CalculateProficiency() : 0)
      + Gear.stealBonus(this.character.inventory.items);
    const roll = await playerRoll(this.io, "Stealth (steal)", "d20") + bonus;
    await Typewriter.Type("You try to steal from Skye the Recovery Broker... (stealth "
      + roll + " vs DC " + dc + ")");
    if (roll < dc) {
      town.adjustOpinion(TownNpc.SKYE, -20);
      await Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
        TownDialogue.Situation.CAUGHT_STEALING, town, this.character.name), Style.ENEMY);
      town.save();
      return this.skyeCombat(room);
    }
    let loot: string | null = null;
    const stealableSkye = this.character.carriesRevive()
      ? town.skyeStock.filter((n) => {
          const it = Items.byName(n);
          return it === null || !Gear.isRevive(it);
        })
      : town.skyeStock;
    if (stealableSkye.length > 0 && Rng.nextInt(100) < 50) {
      const picked = stealableSkye[Rng.nextInt(stealableSkye.length)];
      const name = town.skyeStock.splice(
        town.skyeStock.indexOf(picked), 1)[0];
      this.character.inventory.items.push((Items.byName(name) as Item).copy());
      loot = "the " + name + " off Skye's blanket";
    } else if (!town.skyeTill.isEmpty()) {
      const take = Math.min(town.skyeTill.totalCopper(), 100 + Rng.nextInt(200));
      const exact = Coins.exactFrom(town.skyeTill, take, true);
      if (exact != null) {
        town.skyeTill.subtractAll(exact);
        this.character.inventory.addCoins(exact);
        loot = exact.describe() + " in coins";
      }
    }
    town.adjustOpinion(TownNpc.SKYE, -10);
    await Typewriter.Type("You get away with "
      + (loot == null ? "nothing but a racing heart" : loot)
      + ". Skye will notice. They always notice.", Style.ITEM);
    town.save();
    this.autosave();
    return null;
  }

  /** Combat with Skye: defuse allowed; death pools stock at the gate. */
  private async skyeCombat(room: Room): Promise<Exploration.Result | null> {
    void room;
    const town = this.townField as Town;
    const state = town.state(TownNpc.SKYE);
    // Player-relative scaling (0.5.0): Skye keeps ahead of the
    // character here too. Town state stays base-level; HP is
    // converted back before every write below.
    const skyeSheet = TownNpc.SKYE.toSheet();
    const scaledSkye = skyeSheet.scaledForPlayer(this.character.level);
    const enemy = scaledSkye.toEnemy(
      skyeSheet.scaledCurrentHp(state.currentHp, this.character.level),
      0, 0, 0, false);
    const combat = new Combat(this.io, this.character);
    if (room.hazard != null) {
      combat.roomHazard = room.hazard;
      room.hazard = null;
    }
    const attempts = [0];
    combat.setDefuseHandler({
      attempt: async (fight, foe) => {
        void foe;
        const dc = 12 + Math.max(0, Math.trunc(-town.opinion(TownNpc.SKYE) / 10))
          + Math.trunc(fight.damageDealt / 10) + attempts[0] * 2;
        attempts[0]++;
        const roll = await playerRoll(this.io, "Persuasion (defuse)", "d20") + this.character.stats.core.GetCharismaMod()
          + this.character.CalculateProficiency();
        await Typewriter.Type("\nYou lower your weapon and talk fast. (persuasion "
          + roll + " vs DC " + dc + ")");
        if (roll >= dc) {
          town.adjustOpinion(TownNpc.SKYE, -15);
          await Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
            TownDialogue.Situation.DEFUSED, town, this.character.name), Style.NPC);
          return true;
        }
        town.adjustOpinion(TownNpc.SKYE, -2);
        await Typewriter.Type("Skye is not listening, " + this.character.name + ".",
          Style.ENEMY);
        return false;
      },
    });
    const outcome = await combat.Encounter(enemy);
    switch (outcome) {
      case Combat.Outcome.VICTORY: {
        state.alive = false;
        state.currentHp = 0;
        town.addMemorial(TownNpc.SKYE.fullName(),
          "Level " + TownNpc.SKYE.level + " " + TownNpc.SKYE.race + " "
            + TownNpc.SKYE.characterClass + ". Killed in " + town.name
            + " by " + this.character.name + ". The town remembers.");
        const pool = town.lootPool("gate");
        pool.items.push(...town.skyeStock);
        town.skyeStock.length = 0;
        town.skyeStockSources.length = 0;
        town.skyeStockFrom = "";
        pool.coins.addAll(town.skyeTill);
        town.skyeTill.clear();
        pool.items.push(...scaledSkye.gearNames());
        await Typewriter.Type("\nSkye the Recovery Broker is dead. Permanently. The town "
          + "has no recovery broker (no buyback now) anymore, "
          + this.character.name + ". Everything they had lies at the town "
          + "gate, unclaimed.", Style.ENEMY);
        break;
      }
      case Combat.Outcome.DEFEAT:
        state.currentHp = skyeSheet.unscaledCurrentHp(
          Math.max(1, enemy.hp), this.character.level);
        town.save();
        this.character.deathCause = TownNpc.SKYE.fullName() + ", on floor "
          + this.dungeonField.floor;
        this.autosave();
        return Exploration.Result.DIED;
      case Combat.Outcome.FLED:
        state.currentHp = skyeSheet.unscaledCurrentHp(
          Math.max(1, enemy.hp), this.character.level);
        town.adjustOpinion(TownNpc.SKYE, -10);
        await Typewriter.Type("Skye lets you run, " + this.character.name
          + ". They will remember. Their prices already do.", Style.WARNING);
        break;
      default:
        state.currentHp = skyeSheet.unscaledCurrentHp(
          Math.max(1, enemy.hp), this.character.level);
        break;
    }
    town.save();
    this.autosave();
    return null;
  }

  private bossHint(from: Room, boss: Room): string {
    const dx = boss.x - from.x;
    const dy = boss.y - from.y;
    if (dx === 0 && dy === 0) {
      return "The boss is right here!";
    }
    let hint = "The boss's chamber lies ";
    if (dy < 0) {
      hint += "north";
    } else if (dy > 0) {
      hint += "south";
    }
    if (dx !== 0) {
      if (dy !== 0) {
        hint += " and ";
      }
      hint += dx > 0 ? "east" : "west";
    }
    hint += " of here, as the crow flies.";
    return hint;
  }

  // ------------------------------------------------------------------
  // Shared displays (also used by the town menu)
  // ------------------------------------------------------------------

  static async printInventory(character: Character): Promise<void> {
    await Typewriter.Type("\nPurse: " + Money.describePurse(character.inventory), Style.CURRENCY);
    await Typewriter.Type(
      "Carrying: " +
        Units.weight(character.inventory.totalWeightPounds()) +
        " / " + Units.weight(character.carryCapacityPounds()) +
        " limit (" +
        Units.coinNote() +
        ")",
      Style.ITEM,
    );
    const equipped = character.inventory.equipped();
    await Typewriter.Type(
      "Equipped: " +
        (equipped.length === 0 ? "nothing" : Exploration.joinNames(equipped)) +
        "  (AC " +
        character.recalculateAC() +
        ")",
      Style.ITEM,
    );
    await Typewriter.Type(
      "Pack: " +
        (character.inventory.items.length === 0
          ? "empty"
          : itemListText(character.inventory.items)),
      Style.ITEM,
    );
  }

  static async printCharacter(character: Character): Promise<void> {
    await Typewriter.Type(character.toString());
    await Typewriter.Type(
      "AC: " +
        character.recalculateAC() +
        "  Weapon: " +
        (character.inventory.mainHandWeapon() == null
          ? "fists"
          : (character.inventory.mainHandWeapon() as Weapon).name) +
        "  Deepest floor: " +
        character.deepestFloor,
    );
    await Exploration.printInventory(character);
  }

  private static joinNames(items: Item[]): string {
    return itemListText(items);
  }

  /**
   * Dungeon equip screen (bare "equip"): lists the pack in the
   * terminal with equip/unequip clickable rows, mirroring town's
   * Game.equipScreen. Web front ends swap the map panel for the
   * paper cut-out panel while it is open (setInventoryPanel).
   */
  private async equipScreen(): Promise<void> {
    this.io.clearScreen();
    this.io.setInventoryPanel?.(true);
    this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
    try {
      while (true) {
        this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
        await Exploration.printInventory(this.character);
        if (printsActionOptions(this.io)) {
          await Typewriter.Type("[equip <item> / equip <item> off hand / unequip <item> / back]", Style.COMMAND);
        }
        this.io.setActions?.(["back"]);
        const gearItems: { label: string; detail: string; command: string }[] = [];
        for (const group of groupItems(this.character.inventory.items)) {
          const item = group.item;
          const def = Gear.def(item.name);
          if (def != null || item instanceof ItemPotion) {
            gearItems.push({
              label: (def != null && def.kind === "food" ? "Eat " : "Use ")
                + group.label,
              detail: def == null ? "potion" : def.detail,
              command: "use " + item.name.toLowerCase(),
            });
          } else {
            gearItems.push({
              label: "Equip " + group.label,
              detail: "in your pack",
              command: "equip " + item.name.toLowerCase(),
            });
          }
        }
        for (const group of groupItems(this.character.inventory.items)) {
          gearItems.push({
            label: "Discard " + group.label,
            detail: "drop it on this room's floor",
            command: "discard " + group.item.name.toLowerCase(),
          });
        }
        for (const item of this.character.inventory.equipped()) {
          gearItems.push({
            label: "Unequip " + item.name,
            detail: "equipped",
            command: "unequip " + item.name.toLowerCase(),
          });
        }
        this.io.setClickableItems?.("Your gear -- equip / unequip", gearItems);
        const input = await this.io.readLine();
        if (input == null) {
          this.autosave();
          return;
        }
        const text = input.trim().toLowerCase();
        if (text === "back" || text === "done" || text === "leave" || text === "exit") {
          this.autosave();
          return;
        }
        if (text.startsWith("use ") || text.startsWith("eat")
            || text.startsWith("drink ")) {
          const result = await this.use(this.current(),
            CommandParser.parse(text));
          if (result != null) {
            return;
          }
        } else if (text.startsWith("equip ")) {
          await this.equip(text.substring(6).trim());
        } else if (text.startsWith("unequip ")) {
          await Typewriter.Type(
            this.character.inventory.unequip(text.substring(8).trim()),
            Style.ITEM,
          );
          this.character.recalculateAC();
        } else if (text.startsWith("discard ") || text.startsWith("drop ")) {
          await this.handle(CommandParser.parse(text));
        } else {
          await Typewriter.Type(
            "Try: equip shortsword, equip wooden buckler off hand, unequip dagger, back.",
            Style.WARNING,
          );
        }
        this.autosave();
        this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
        if (!(await this.pauseAndClear())) {
          return;
        }
      }
    } finally {
      this.io.setInventoryPanel?.(false);
    }
  }

  private async equip(argument: string): Promise<void> {
    let wanted = argument.replace(/^the /, "").trim();
    // "equip dagger off hand" / "equip shield offhand"
    const offHand = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
    if (offHand) {
      wanted = wanted.replace(/ off ?hand$/, "").trim();
    }
    const match = Items.matchIn(this.character.inventory.items, wanted);
    const item = match.item;
    if (item == null) {
      if (match.ambiguous.length > 0) {
        await Typewriter.Type(
          "Which one? " + Exploration.joinNames(match.ambiguous) + " -- be more specific.",
          Style.WARNING,
        );
      } else {
        await Typewriter.Type(
          'You don\'t have "' + argument + '" in your pack.',
          Style.WARNING,
        );
      }
      return;
    }
    const message = this.character.equipItem(item, offHand);
    await Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")");
  }
}

export namespace Exploration {
  export enum Result {
    /** Beat the boss and left; loot banked by the caller. */
    LEFT = "LEFT",
    /** Permadeath; caller deletes the saves. */
    DIED = "DIED",
    /** Save-and-quit (or EOF); run save is current. */
    QUIT_SAVED = "QUIT_SAVED",
    /**
     * Backed out of the uncommitted floor-1 entrance room:
     * caller discards the run, no restock tick, back to town.
     */
    BACKED_OUT = "BACKED_OUT",
  }
}
