import { RPGGame } from "../RPGGame.js";
import { Character } from "./character/Character.js";
import { Coins } from "./character/Coins.js";
import { Inventory } from "./character/Inventory.js";
import { Money } from "./character/Money.js";
import { Alignments } from "./character/alignment/Alignments.js";
import { Classes } from "./character/classes/Classes.js";
import { Proficiencies } from "./character/classes/Proficiencies.js";
import { Languages } from "./character/language/Languages.js";
import { Races } from "./character/race/Races.js";
import { Gods } from "./character/religion/Gods.js";
import { Core } from "./character/stats/Core.js";
import { StatAssignment } from "./creation/StatAssignment.js";
import { Direction } from "./dungeon/Direction.js";
import { Dungeon } from "./dungeon/Dungeon.js";
import { Exploration } from "./dungeon/Exploration.js";
import { Enemies } from "./enemies/Enemies.js";
import { Enemy } from "./enemies/Enemy.js";
import { DroppedItems } from "./items/DroppedItems.js";
import { Gear } from "./items/Gear.js";
import { Item } from "./items/Item.js";
import { ItemPotion } from "./items/ItemPotion.js";
import { Items } from "./items/Items.js";
import { Enchantments } from "./items/Enchantments.js";
import { Weapon } from "./items/Weapon.js";
import { groupItems, groupNames, itemListText, nameListText } from "./items/ItemGroups.js";
import { Spells } from "./magic/Spells.js";
import { Dialogue, Topic, Tone } from "./npc/Dialogue.js";
import { NpcRegistry } from "./npc/NpcRegistry.js";
import { Town } from "./town/Town.js";
import { Blacksmith } from "./town/Blacksmith.js";
import { TownConversation } from "./town/TownConversation.js";
import { TownDialogue } from "./town/TownDialogue.js";
import { TownMap } from "./town/TownMap.js";
import { TownNpc } from "./town/TownNpc.js";
import { Quests } from "./quest/Quests.js";
import { Woods } from "./woods/Woods.js";
import { Cooking } from "./cooking/Cooking.js";
import { NpcSheet } from "./npc/NpcSheet.js";
import { characterSnapshot } from "./CharacterSnapshot.js";
import type { CharacterSnapshot } from "./CharacterSnapshot.js";
import { Combat } from "./Combat.js";
import { Descriptions } from "./Descriptions.js";
import { narrate, narratorStatus, onNarratorStatus, prepareNarrator, npcFact, NAMED_ANIMALS } from "./narrator/Narrator.js";
import type { TownDescriptionState } from "./Descriptions.js";
import { Examine } from "./Examine.js";
import { SettingsMenu } from "./SettingsMenu.js";
import {
	confirmMenuPage,
	manageSavesMenuPage,
	pickMenuPage,
} from "../ui/MenuPage.js";
import { DynamicText } from "../util/DynamicText.js";
import type { ClickableItem, ContextChoice, GameIO } from "../util/GameIO.js";
import { printsActionOptions, printsCharacterHeader } from "../util/GameIO.js";
import { Settings } from "../util/Settings.js";
import { isStandalone } from "../util/Standalone.js";
import { MapView } from "./MapView.js";
import { Rng } from "../util/Rng.js";
import { playerRoll, registerPlayerRollIo } from "../util/DiceRoll.js";
import { Style } from "../util/Style.js";
import { Typewriter } from "../util/Typewriter.js";
import { Load } from "../util/savegame/Load.js";
import { RunSave } from "../util/savegame/RunSave.js";
import { Save } from "../util/savegame/Save.js";
import { Storage } from "../util/savegame/SaveStorage.js";
import { hostPartyFlow, joinPartyFlow } from "../multiplayer/PartyUI.js";
import type { PartyUIHost } from "../multiplayer/PartyUI.js";
import type { HostPartySession } from "../multiplayer/PartySession.js";
import { PartyWorld } from "../multiplayer/PartyWorld.js";
import { isMajorAction } from "../multiplayer/Protocol.js";
import type { GuestCharacter } from "../multiplayer/Protocol.js";
import type { SaveStorage } from "../util/savegame/SaveStorage.js";

/** Java Integer.parseInt: the whole string must be an integer. */
function parseIntStrict(text: string): number {
	if (!/^[+-]?\d+$/.test(text)) {
		throw new Error("NumberFormatException: " + text);
	}
	return parseInt(text, 10);
}

/** Java List.remove(value): remove the first equal element, if any. */
function removeValue<T>(list: T[], value: T): boolean {
	const index = list.indexOf(value);
	if (index < 0) {
		return false;
	}
	list.splice(index, 1);
	return true;
}

/**
 * Game flow: title (new / load), then the town loop -- merchant, equip,
 * enter the dungeon, save & quit. A character with a run in progress
 * is offered resume; abandoning it is permadeath (no free escape with
 * the loot). Combat-test mode keeps the original spawn-any-enemy
 * loop with its test loadout.
 *
 * All input comes through GameIO and all output through Typewriter,
 * which is what makes the web front end possible. Save slots are
 * character names here (the Java Path list); documents live behind
 * Storage.current.
 */
export class Game {
	private io: GameIO;
	private saves: string[];
	private combatTestMode: boolean;
	character!: Character;
	/** The persistent town (town.json): Rose, Elior, Erika, and history. */
	private townCache: Town | null = null;
	/** Whether the town already knew this character's face on arrival. */
	private knownFace = false;
	private narratorPlayNow=false;
	private greetedCharacter: string = "";
	/** Multiplayer prototype (0.8.0): live host session, if hosting. */
	private partySession: HostPartySession | null = null;
	private partyWorld: PartyWorld | null = null;
	private stopPartyTransport: (() => void) | null = null;
	/** Guest commands queued as party input for the host engine. */
	private injectedInputs: string[] = [];
	/** Suppresses transcript mirroring for party's own host prints. */
	private partyPrintDepth = 0;



	constructor(io: GameIO, saves: string[], combatTestMode = false) {
		registerPlayerRollIo(io);
		this.io = io;
		this.saves = [...saves];
		this.combatTestMode = combatTestMode;
	}

	/** Tap-button hints for the web front end; text input always works. */
	private setActions(actions: string[]): void {
		this.io.setActions?.(actions);
	}

	/**
	 * Print an action-options list in chat only if the front end
	 * asks for it (web default: buttons carry the list instead;
	 * setActions still receives it). Typed "help" always lists.
	 */
	private async printActionOptions(options: string): Promise<void> {
		if (printsActionOptions(this.io)) {
			await Typewriter.Type(options, Style.COMMAND);
		}
	}

	/** Description state for a tile: who/what is here right now. */
	private townDescriptionState(tile: TownMap.Tile): TownDescriptionState {
		const pool = this.town().lootPools.get(tile.id) ?? null;
		const catQuest = Quests.catQuest(this.town(), this.character);
		return {
			townName: this.town().name,
			tileId: tile.id,
			npcName: tile.npc == null ? null : tile.npc.name,
			npcAlive: tile.npc != null && this.town().alive(tile.npc),
			lampHere: this.town().lampHere(tile.id),
			lampMood: this.town().lampMood,
			lootState: pool == null ? "none" : pool.isEmpty() ? "empty" : "present",
			feature: tile.feature,
			catState: catQuest == null ? "none"
				: catQuest.catCarried ? "carried"
				: catQuest.catTile === tile.id ? "here" : "none",
			catName: catQuest == null ? null : catQuest.target,
			catColor: catQuest == null ? null : catQuest.catColor,
			skyeHere: this.town().skyeHere(tile.id),
		};
	}

	/**
	 * Context choices for UI popups: examinables, the tile NPC
	 * (and Lamp), unclaimed loot, and known spells.
	 */
	private emitTownContext(tile: TownMap.Tile): void {
		const choices: ContextChoice[] = [];
		for (const target of this.townExaminables(tile)) {
			choices.push({ kind: "examinable", label: target.name(),
				command: "examine " + target.name().toLowerCase() });
		}
		if (tile.npc != null && this.town().alive(tile.npc)) {
			choices.push({ kind: "npc", label: tile.npc.fullName(), command: "talk",
				detail: Town.opinionLabel(this.town().opinion(tile.npc)) });
		}
		if (this.town().lampHere(tile.id)) {
			choices.push({ kind: "npc", label: TownNpc.LAMP.fullName(), command: "talk",
				detail: Town.opinionLabel(this.town().opinion(TownNpc.LAMP)) });
		}
		const pool = this.town().lootPools.get(tile.id) ?? null;
		for (const dropped of this.town().townDrops(tile.id)) {
			choices.push({ kind: "item", label: DroppedItems.label(dropped),
				command: "take " + dropped.name.toLowerCase(),
				detail: "discarded here"
					+ (dropped.source !== "" ? " by " + dropped.source : "") });
		}
		if (pool != null) {
			for (const group of groupNames(pool.items)) {
				choices.push({ kind: "item", label: group.label,
					command: "take " + group.name.toLowerCase(),
					detail: "unclaimed here" });
			}
			if (!pool.coins.isEmpty()) {
				choices.push({ kind: "item", label: "coins", command: "take coins",
					detail: pool.coins.describe() });
			}
		}
		for (const spell of this.character.knownSpells) {
			choices.push({ kind: "spell", label: spell,
				command: "cast " + spell.toLowerCase() });
		}
		// Skye at the gate: person + buyback rows (kind "buyback",
		// command is the typed 'buy <item>').
		if (this.town().skyeHere(tile.id)) {
			choices.push({ kind: "npc", label: TownNpc.SKYE.fullName(),
				command: "talk to skye",
				detail: Town.opinionLabel(this.town().opinion(TownNpc.SKYE)) });
			for (const [name, count] of this.town().skyeStockGrouped()) {
				const item = Items.byName(name);
				if (item != null) {
					const price = this.town().skyeEffectivePriceCopper(item);
					const afford =
						this.character.inventory.coins().totalCopper() >= price;
					const sources = this.town().skyeStockSourcesFor(item.name);
					choices.push({ kind: "buyback",
						label: item.name + (count > 1 ? " x" + count : ""),
						command: "buy " + item.name.toLowerCase(),
						detail: (price === 0 ? "FREE" : Money.describeCopper(price) + " each")
							+ (sources.length === 0 ? ""
								: " -- recovered from " + sources.join(", ")),
						disabled: !afford,
						disabledReason: afford ? undefined : "can't afford it" });
				}
			}
		}
		// Bounty board + quest journal (kind "quest"): postings at
		// the current board accept by number; completed quests turn in at
		// their giver; the log is reachable everywhere.
		choices.push(...this.questBoardChoices(tile));
		if (Quests.catHere(this.town(), this.character, tile.id)) {
			const catQuest = Quests.catQuest(this.town(), this.character)!;
			choices.push({ kind: "quest",
				label: "Coax " + catQuest.target + " the cat", command: "coax cat",
				detail: catQuest.catColor + ", answers to nothing" });
		}
		choices.push({ kind: "quest", label: "Quest log", command: "quests",
			detail: this.town().activeQuests.length + " active" });
		// Animals here are pettable; rooftops are climbable.
		for (const { def } of this.town().animalsHere(tile.id)) {
			choices.push({ kind: "animal",
				label: "Pet " + def.name + " the " + def.species,
				command: "pet " + def.name.toLowerCase(),
				detail: def.personality });
			choices.push({ kind: "animal",
				label: "Feed " + def.name,
				command: "feed " + def.name.toLowerCase(),
				detail: "rations or food from your pack" });
		}
		if (tile.id === "woods-edge") choices.push({kind:"woods",label:"Enter the woods",command:"enter woods",detail:"enchanted, leave anytime"});
		if (tile.id === "mayor-hall" && this.town().mayorServicesAvailable()) choices.push({kind:"mayor",label:"Mayor: house, upgrades, move town",command:"mayor",detail:"Liefling's desk"});
		if (tile.id === "blacksmith" && this.town().benServicesAvailable()) choices.push({kind:"forge",label:"Ben's forge: buy, sell, refine gear",command:"forge",detail:"refine to +3"});
		if (tile.id === "retrain-shop" && this.town().wickhinServicesAvailable()) choices.push({kind:"retrain",label:"Wickhin: change class / shuffle abilities",command:"retrain",detail:"a couple of gold; health untouched"});
		if (this.town().marketDuoHere(tile.id)) {
			for (const npc of [TownNpc.LAWRENCE, TownNpc.HOLO]) {
				if (this.town().alive(npc)) choices.push({ kind: "npc", label: npc.fullName(), command: "talk to " + npc.name.toLowerCase(), detail: Town.opinionLabel(this.town().opinion(npc)) });
			}
			choices.push({kind:"market",label:"Lawrence & Holo: browse the stalls",command:"market",detail:"cheap goods, foreign coin talk"});
		}
		if (tile.id === "inn" || tile.id === "home-interior") choices.push({kind:"cook",label:"Cook / recipes",command:"recipes",detail:"known recipes at this hearth"});
		if (TownMap.isRoof(tile)) {
			choices.push({ kind: "climb", label: "Climb down",
				command: "climb down", detail: "back to street level" });
			choices.push({ kind: "climb", label: "Search the rooftop",
				command: "search", detail: "gutters, nests, forgotten things" });
		} else if (TownMap.roofFor(tile) != null) {
			choices.push({ kind: "climb",
				label: "Climb up to the rooftop", command: "climb up",
				detail: TownMap.roofFor(tile)!.name });
		}
		this.io.setContextChoices?.(choices);
	}

	/**
	 * Quest-popup rows for the board on this tile (if any):
	 * its postings accept by scoped number, completed quests
	 * turn in here when the giver (or, if dead, this board) is
	 * here. Shared by the town tile, Skye's blanket, and the
	 * mayor's desk so every board screen offers its own work.
	 */
	private questBoardChoices(tile: TownMap.Tile): ContextChoice[] {
		const choices: ContextChoice[] = [];
		Quests.refreshProgress(this.town(), this.character);
		const boardHere = Quests.boardForTile(tile.id);
		if (boardHere !== null) {
			Quests.postings(this.town(), boardHere).forEach((quest, i) => {
				choices.push({ kind: "quest",
					label: quest.title + " (" + quest.giver + ")",
					command: "accept " + (i + 1),
					detail: Quests.boardLabel(boardHere) + "; "
						+ quest.progressText() + "; reward "
						+ Money.describeCopper(quest.rewardCopper) });
			});
		}
		for (const quest of this.town().activeQuests) {
			if (quest.complete() && quest.acceptedBy === this.character.name
				&& this.questGiverHere(quest, tile)) {
				choices.push({ kind: "quest", label: "Turn in: " + quest.title,
					command: "turn in " + quest.title.toLowerCase(),
					detail: "to " + quest.giver });
			}
		}
		return choices;
	}

	/** Is this quest's giver standing on this tile (Lamp/Skye rules)? */
	private questGiverHere(quest: Quests.Quest, tile: TownMap.Tile): boolean {
		const giver = quest.giverNpc();
		if (giver == null || !this.town().alive(giver)) {
			// The board that posted it pays out for the dead.
			return Quests.boardForTile(tile.id) === quest.board;
		}
		if (giver === TownNpc.LAMP) {
			return this.town().lampHere(tile.id);
		}
		if (giver === TownNpc.SKYE) {
			return this.town().skyeHere(tile.id);
		}
		if (giver === TownNpc.LAWRENCE || giver === TownNpc.HOLO) {
			return this.town().marketDuoHere(tile.id);
		}
		return tile.npc === giver;
	}

	/**
	 * Service-screen context choices: the keeper NPC plus the
	 * screen's clickable items/spells (same typed commands), and
	 * quest rows -- turn-ins to this keeper and the quest log --
	 * since handleQuestCommand accepts them at the counter too.
	 * The equip screen passes no NPC and gets no quest rows (it
	 * does not accept quest commands).
	 */
	private emitServiceContext(npc: TownNpc | null, items: ClickableItem[]): void {
		const choices: ContextChoice[] = [];
		if (npc != null && this.town().alive(npc)) {
			choices.push({ kind: "npc", label: npc.fullName(), command: "talk",
				detail: Town.opinionLabel(this.town().opinion(npc)) });
		}
		for (const item of items) {
			choices.push({
				kind: item.command.startsWith("learn ") ? "spell" : "item",
				label: item.label, command: item.command, detail: item.detail,
				disabled: item.disabled, disabledReason: item.disabledReason,
			});
		}
		if (npc != null && this.town().alive(npc)) {
			Quests.refreshProgress(this.town(), this.character);
			for (const quest of this.town().activeQuests) {
				if (quest.complete() && quest.acceptedBy === this.character.name
						&& quest.giverNpc() === npc) {
					choices.push({ kind: "quest",
						label: "Turn in: " + quest.title,
						command: "turn in " + quest.title.toLowerCase(),
						detail: "to " + quest.giver });
				}
			}
			choices.push({ kind: "quest", label: "Quest log", command: "quests",
				detail: this.town().activeQuests.length + " active" });
		}
		this.io.setContextChoices?.(choices);
	}

	/** Clickable item list for the current context (null clears). */
	private setClickable(title: string, items: ClickableItem[] | null): void {
		this.io.setClickableItems?.(title, items);
	}

	/**
	 * Fresh structured snapshot of the player character for the
	 * front end's sheet/inventory modal (see CharacterSnapshot.ts),
	 * or null before a character exists (title/creation). Also
	 * pushed via GameIO.setCharacterSnapshot with the map panel.
	 */
	public characterSnapshot(): CharacterSnapshot | null {
		return this.character == null ? null : characterSnapshot(this.character);
	}

	/** Town map panel while in town and show_map is on, else null. */
	/** Sky icon: town/home/woods show the phase; elsewhere hidden. */
	private emitTimeOfDay(show = true): void {
		this.io.setTimeOfDay?.(show
			? { phase: this.town().clock.phase(), label: this.town().clock.label() }
			: null);
	}

	private emitTownMap(): void {
		this.emitTimeOfDay(true);
		this.partyWorld?.syncHostPosition(
			{ zone: "town", tileId: this.character.townTile });
		const map = MapView.town(this.town().name, this.character.visitedTiles,
			this.character.townTile);
		if (this.partyWorld !== null) {
			for (const [id, pos] of this.partyWorld.positions) {
				if (id === "host" || pos.zone !== "town") continue;
				const member = this.partySession?.party.member(id);
				const tile = TownMap.byId(pos.tileId);
				const existing = map.cells.find(
					cell => cell.x === tile.x && cell.y === tile.y);
				if (existing) {
					// Merge into the tile's label; a stacked marker
					// cell buried the current-tile highlight.
					const note = (member?.name ?? id) + " is here";
					existing.label = existing.label
						? existing.label + " -- " + note : note;
					continue;
				}
				map.cells.push({ x: tile.x, y: tile.y,
					label: (member?.name ?? id) + " (" + tile.name + ")",
					icon: (member?.name ?? "?").charAt(0).toUpperCase(),
					current: false, kind: "party", exits: [] });
			}
		}
		this.io.setMap?.(Settings.showMap ? map : null);
		this.io.setCharacterSnapshot?.(this.characterSnapshot());
	}

	/** No map/clickables/sheet outside town/dungeon contexts. */
	private clearPanels(): void {
		this.emitTimeOfDay(false);
		this.io.setMap?.(null);
		this.io.setClickableItems?.("", null);
		this.io.setCharacterSnapshot?.(null);
		this.io.setContextChoices?.(null);
	}

	private async readLine(allowInjected = true): Promise<string | null> {
		if (allowInjected && this.injectedInputs.length > 0) {
			return this.injectedInputs.shift() as string;
		}
		return this.io.readLine();
	}

	// ------------------------------------------------------------------
	// Multiplayer party (prototype): host session glue. The party
	// layer lives in src/multiplayer/; the engine only supplies
	// character snapshots, a guest-command queue, vote gating for
	// major actions, and downed-instead-of-death (see permadeath).
	// ------------------------------------------------------------------

	private guestCharacterOf(character: Character): GuestCharacter {
		const snap = characterSnapshot(character);
		return {
			name: snap.name,
			level: snap.level,
			className: snap.className === "" ? "Adventurer" : snap.className,
			race: snap.race,
			gender: snap.gender,
			hp: snap.hp.current,
			maxHp: snap.hp.max,
			armorClass: snap.armorClass,
			characterJson: Save.toJson(character),
		};
	}

	private partyUIHost(): PartyUIHost {
		return {
			print: async (text, style) => {
				this.partyPrintDepth++;
				try { await Typewriter.Type(text, style ?? Style.NPC); }
				finally { this.partyPrintDepth--; }
			},
			clearScreen: () => { this.io.clearScreen(); },
			readLine: () => this.io.readLine(),
			setActions: (actions) => this.setActions(actions),
			copyText: async (text) => {
				try {
					await navigator.clipboard.writeText(text);
					return true;
				} catch { return false; }
			},
			saves: () => [...this.saves],
			loadCharacter: (name) => this.loadByName(name),
			hostCharacter: () => this.character == null
				? null : this.guestCharacterOf(this.character),
			guestCharacter: async (name) => {
				const loaded = await Load.read(name);
				return loaded === null ? null : this.guestCharacterOf(loaded);
			},
			townName: () => this.town().name,
			onHostSession: (session, stopTransport) => {
				this.partySession = session;
				this.stopPartyTransport = stopTransport;
				this.partyWorld = new PartyWorld(this.town(), session, {
					hostCharacter: () => this.character,
					hostTileId: () => this.character.townTile,
					queueHostCommand: (command) => {
						this.injectedInputs.push(command);
					},
					persistHost: () => {
						void this.town().save();
						void this.saveCharacter();
					},
				});
				Combat.partyProvider = () =>
					this.partyWorld?.combatants() ?? [];
				// Shared narration only while a party fight runs:
				// guests standing in the fight hear it. Mirroring
				// every host line flooded guests with the host's
				// tile descriptions under their own view, all
				// queued at typewriter speed (2026-12-26). Town
				// events reach guests via broadcastLog instead.
				Typewriter.onPrint = (message) => {
					if (this.partyPrintDepth === 0
							&& Combat.partyNarrationActive) {
						session.broadcastTranscript(message);
					}
				};
			},
			queueGuestCommand: (guestId, _guestName, command, major) => {
				if (this.partyWorld !== null) {
					void this.partyWorld.handleGuestCommand(guestId, command, major);
				} else {
					this.injectedInputs.push(command);
				}
			},
			onGuestJoined: (guestId, character) => {
				this.partyWorld?.onGuestJoined(guestId, character);
			},
			onGuestLeft: (guestId) => {
				this.partyWorld?.onGuestLeft(guestId);
			},
			setMap: (map) => {
				this.io.setMap?.(map as never);
			},
			writebackCharacter: (characterJson) => {
				let character: Character | null = null;
				try {
					character = Load.fromJson(characterJson);
				} catch {
					return false;
				}
				if (character === null) return false;
				Save.write(character);
				if (!this.saves.includes(character.name)) {
					this.saves.push(character.name);
				}
				return true;
			},
		};
	}

	/**
	 * Town party commands + major-action vote gate. Returns true
	 * when the command was handled here (town loop continues).
	 */
	private async handlePartyCommand(choice: string): Promise<boolean> {
		const session = this.partySession;
		if (session === null) return false;
		if (choice === "party" || choice === "party list") {
			session.broadcastLog("Party", "\n" + session.party.partyListText());
			session.broadcastState(this.character.name + " is in "
				+ this.town().name + " (" + this.currentTile().id + "), "
				+ this.character.health.current + "/" + this.character.health.max + " HP.");
			return true;
		}
		if (choice.startsWith("say ")) {
			session.broadcastLog(this.character.name, choice.slice(4));
			return true;
		}
		if (choice === "vote yes" || choice === "vote no") {
			if (session.party.activeVote === null
					|| session.party.activeVote.resolved) {
				await Typewriter.Type("No vote is running.", Style.WARNING);
			} else {
				session.hostVote(choice === "vote yes");
			}
			return true;
		}
		if (choice.startsWith("revive ") || choice.startsWith("stabilize ")) {
			const targetName = choice.replace(/^(revive|stabilize) /, "");
			const target = session.party.memberByName(targetName);
			if (target === null) {
				await Typewriter.Type("No party member named " + targetName + ".", Style.WARNING);
			} else if (target.status !== "downed") {
				await Typewriter.Type(target.name + " is not downed.", Style.WARNING);
			} else {
				// Medicine check, host-rolled: 10+ stabilises, and a
				// strong roll (15+) gets them up at 1 HP.
				const roll = Rng.roll("d20");
				if (roll >= 15) {
					for (const line of session.party.applyHealing(target.id, 1)) {
						session.broadcastLog("Party", this.character.name
							+ " tends to " + target.name + " (medicine " + roll + "). " + line);
					}
					if (target.isHost) this.character.health.current = Math.max(1, target.hp);
				} else if (roll >= 10) {
					for (const line of session.party.stabilize(target.id)) {
						session.broadcastLog("Party", this.character.name
							+ " tends to " + target.name + " (medicine " + roll + "). " + line);
					}
				} else {
					session.broadcastLog("Party", this.character.name
						+ " tries to help " + target.name + " (medicine " + roll
						+ ") but cannot stabilise them yet.");
				}
				session.broadcastParty();
			}
			return true;
		}
		if (isMajorAction(choice) && session.guestCount() > 0
				&& !session.consumeApproval(choice)) {
			const passed = await session.runVote(choice, "host");
			if (!passed) return true; // voted down: do not run it
			session.consumeApproval(choice);
		}
		return false;
	}

	/** Dungeon party sync: room graph + host room to the party world. */
	private wirePartyExploration(exploration: Exploration): void {
		if (this.partyWorld === null) return;
		exploration.onPartySync = (rooms, currentRoomId, floor) => {
			const world = this.partyWorld;
			if (world === null) return;
			world.dungeonRooms = new Map(rooms.map(r => [r.roomId, r]));
			world.dungeonFloor = floor;
			world.hostRoomId = currentRoomId;
			world.syncHostPosition({ zone: "dungeon",
				tileId: String(currentRoomId), floor });
		};
	}

	/**
	 * Scene flow: result stays readable until Enter, then clear.
	 * Skipped entirely for piped/scripted input. False on EOF.
	 */
	private async pauseAndClear(): Promise<boolean> {
		if (!(this.io.interactive?.() ?? true))
		{
			return true;
		}
		// Fresh Enter only: input queued while the result (say,
		// NPC dialogue) was still typing must not satisfy this
		// pause and clear the scene unread -- that was the "talk
		// only refreshes the scene" bug. Front ends with a queue
		// drop it via discardQueuedInput; without one, a line
		// resolving implausibly fast (<200ms, before a human could
		// react to the prompt) is treated as stale and re-waited.
		this.io.setClickableItems?.("", null);
		this.io.discardQueuedInput?.();
		await Typewriter.Type("\nPress Enter to continue...", Style.COMMAND);
		this.setActions([""]);
		while (true)
		{
			let started = Date.now();
			let line = await this.readLine(false);
			if (line === null)
			{
				return false;
			}
			if (this.io.discardQueuedInput == null
				&& Date.now() - started < 200)
			{
				this.setActions([""]);
				continue;
			}
			break;
		}
		this.io.clearScreen();
		return true;
	}

	public async StartGame(): Promise<void> {
		if (this.io.setMainMenu === undefined)
		{
			await Typewriter.Type("Hello, and welcome to " + RPGGame.GAME_NAME);
			await Typewriter.Type(RPGGame.GAME_NAME + " is a fantasy RPG dungeon crawler.");
			// The title screen clears immediately; let the welcome be read.
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
		// With a graphical main menu, the menu itself is the
		// welcome: no text gate in front of the front door.
		while (true)
		{
			if (!await this.titleScreen())
			{
				return;
			}
			if (this.combatTestMode)
			{
				await this.CombatTest();
				return;
			}
			if (await this.resumeOrAbandon())
			{
				await this.townLoop();
			}
			// Back to title after save & quit, permadeath, or abandoning.
		}
	}

	// ------------------------------------------------------------------
	// Title
	// ------------------------------------------------------------------

	/** True when a character is ready; false to exit. */
	private async printNarratorStatus(): Promise<void> {
		if (!Settings.aiNarrator) return;
		const st = narratorStatus();
		const pct = st.state === "preparing" ? " (" + Math.round(st.progress * 100) + "%)" : "";
		await Typewriter.Type("AI narrator (experimental): " + st.state + pct + " -- " + st.message, Style.COMMAND);
	}
	/** Only for opted-in players: wait for model or play authored now. */
	private async narratorGate(): Promise<void> {
		if (!Settings.aiNarrator || this.narratorPlayNow) return;
		if (narratorStatus().state === "ready") return;
		await this.printNarratorStatus();
		await Typewriter.Type("Wait here until the narrator is ready, or play now with authored descriptions while it prepares in the background? [wait / play now]", Style.WARNING);
		this.setActions(["wait", "play now"]);
		let ans = await this.readLine();
		if (ans !== null && ans.trim().toLowerCase().startsWith("wait")) {
			let last = -1;
			const drawBar = (progress: number): void => {
				const filled = Math.round(Math.min(1, Math.max(0, progress)) * 20);
				const bar = "[" + "\u2588".repeat(filled) + "\u2591".repeat(20 - filled) + "] "
					+ Math.round(Math.min(1, Math.max(0, progress)) * 100) + "%";
				this.io.clearScreen();
				void Typewriter.TypeInstant((isStandalone()
					? "AI narrator (experimental): loading local model\n\n"
					: "AI narrator (experimental): downloading / loading model\n\n")
					+ bar + (isStandalone()
					? "\n\nLoading the bundled local model."
					: "\n\nOne-time download; later visits load from cache."), Style.COMMAND);
			};
			last = Math.floor(narratorStatus().progress * 20);
			drawBar(narratorStatus().progress);
			const off = onNarratorStatus((st) => {
				const pct = Math.floor(st.progress * 20);
				if (pct !== last) { last = pct; drawBar(st.progress); }
			});
			const ok = await prepareNarrator();
			off();
			await Typewriter.Type(ok ? "AI narrator ready." : "AI narrator could not load; authored descriptions will be used.", Style.COMMAND);
			await this.pauseAndClear();
		} else {
			this.narratorPlayNow = true;
			void prepareNarrator();
		}
	}
	/**
	 * Title menu actions (typed commands; the graphical main menu
	 * submits these same strings). Standalone has no quit:
	 * quitting there landed on a dead screen (no site home to
	 * return to, app still open), so the window's close button is
	 * the exit and the menu does not offer a button that does
	 * nothing.
	 */
	private titleActions(): string[] {
		const actions = ["continue", "new", "multiplayer",
			"host party", "join party", "load",
			"manage saves", "settings"];
		if (!isStandalone()) actions.push("quit");
		return actions;
	}

	private titleOptionsText(): string {
		return "[" + this.titleActions().join(" / ") + "]";
	}

	/** Quiet one-line narrator status for the main menu, or null. */
	private narratorStatusLine(): string | null {
		if (!Settings.aiNarrator) return null;
		const st = narratorStatus();
		const pct = st.state === "preparing"
			? " (" + Math.round(st.progress * 100) + "%)" : "";
		return "AI narrator (experimental): " + st.state + pct
			+ " -- " + st.message;
	}

	/**
	 * Show the title: graphical main menu when the front end
	 * offers one, the classic text title otherwise. Called at
	 * the top of every title-loop pass, so returning from
	 * settings / manage saves / a party flow lands back on a
	 * fresh menu with current saves and narrator status.
	 */
	private async showTitle(): Promise<void> {
		// Standalone bundles the model: start loading it behind
		// the menu so the status line tells the truth (preparing
		// -> ready (native), or unavailable if the model file is
		// missing) instead of sitting at the web "not downloaded
		// yet" until the first description.
		if (isStandalone() && Settings.aiNarrator) {
			void prepareNarrator();
		}
		this.clearPanels();
		this.io.clearScreen();
		this.io.setTitle("RPG " + RPGGame.VERSION);
		if (this.io.setMainMenu !== undefined) {
			this.io.setMainMenu({
				version: RPGGame.VERSION,
				savedCharacters: [...this.saves],
				narratorStatus: this.narratorStatusLine(),
				standalone: isStandalone(),
				townFeatureUpdate: this.town().needsFeatureUpdate(),
			});
			return;
		}
		await Typewriter.Type("\n=== Coin, Grave & Dungeon " + RPGGame.VERSION + " ===", Style.TITLE);
		await this.printNarratorStatus();
		if (this.saves.length !== 0)
		{
			await Typewriter.Type("Saved characters: " + this.saveNames());
		}
		await this.printActionOptions(this.titleOptionsText());
	}

	/** Hide the graphical menu before a submenu or the game. */
	private hideMainMenu(): void {
		this.io.setMainMenu?.(null);
	}

	private async titleScreen(): Promise<boolean> {
		while (true)
		{
			await this.showTitle();
			const titleActions = this.titleActions();
			if (this.town().needsFeatureUpdate()) titleActions.splice(2, 0, "update town features");
			this.setActions(titleActions);
			let input: string | null = await this.readLine();
			if (input === null)
			{
				this.hideMainMenu();
				return false;
			}
			let choice: string = input.trim().toLowerCase();
			if (choice === "quit" || choice === "exit" || choice === "q")
			{
				if (isStandalone())
				{
					this.hideMainMenu();
					await Typewriter.Type("Close the window to exit the game.",
						Style.COMMAND);
					await this.pauseAndClear();
					continue;
				}
				this.hideMainMenu();
				return false;
			}
			if (choice === "update town features" && this.town().needsFeatureUpdate())
			{
				this.hideMainMenu();
				await Typewriter.Type(Town.FEATURE_UPDATE_TEXT, Style.NPC);
				this.setActions(["yes update town", "cancel"]);
				let confirm: string | null = await this.readLine();
				if (confirm !== null && confirm.trim().toLowerCase().startsWith("yes"))
				{
					await Typewriter.Type(this.town().updateTownFeatures(), Style.NPC);
					await this.town().save();
				} else {
					await Typewriter.Type("No change. The option stays on the main menu whenever you want it.");
				}
				await this.pauseAndClear();
				continue;
			}
			if (choice === "new" || choice === "new character" || choice === "create")
			{
				this.hideMainMenu();
				await this.narratorGate();
				return await this.GenerateCharacter();
			}
			if (choice === "continue")
			{
				if (this.saves.length === 0)
				{
					this.hideMainMenu();
					await Typewriter.Type("No saved characters yet. Type 'new' to create one.");
					await this.pauseAndClear();
					continue;
				}
				if (this.saves.length === 1
					&& await this.loadByName(this.saves[0]))
				{
					this.hideMainMenu();
					await this.narratorGate();
					return true;
				}
				// Several saves: fall through to the picker below.
				choice = "load";
			}
			if (choice === "multiplayer")
			{
				this.hideMainMenu();
				await Typewriter.Type("Multiplayer (experimental): 'host party' to host with an invite code, 'join party' to join a friend.", Style.COMMAND);
				this.setActions(["host party", "join party", "back"]);
				let sub: string | null = await this.readLine();
				if (sub === null)
				{
					return false;
				}
				choice = sub.trim().toLowerCase();
				if (choice === "back" || choice === "cancel")
				{
					continue;
				}
				// host/join handled by their branches below; the
				// menu is already hidden for them.
			}
			if (SettingsMenu.isSettingsCommand(choice))
			{
				this.hideMainMenu();
				if (!await SettingsMenu.open(this.io, choice))
				{
					return false;
				}
				continue;
			}
			if (choice === "manage saves" || choice === "manage"
					|| choice === "saves")
			{
				this.hideMainMenu();
				if (!await this.manageSavesMenu())
				{
					return false;
				}
				continue;
			}
			if (choice === "host party" || choice === "host")
			{
				this.hideMainMenu();
				if (await hostPartyFlow(this.partyUIHost()))
				{
					return true;
				}
				continue;
			}
			if (choice === "join party" || choice === "join")
			{
				this.hideMainMenu();
				await joinPartyFlow(this.partyUIHost());
				continue;
			}
			if (choice === "load")
			{
				this.hideMainMenu();
				if (this.saves.length === 0)
				{
					await Typewriter.Type("No saved characters yet. Type 'new' to create one.");
					await this.pauseAndClear();
					continue;
				}
				await Typewriter.Type("Which character? " + this.saveNames());
				this.setActions([...this.saves, "back"]);
				let name: string | null = await this.readLine();
				if (name === null)
				{
					return false;
				}
				if (name.trim().toLowerCase() !== "back"
					&& await this.loadByName(name.trim()))
				{
					await this.narratorGate();
					return true;
				}
				if (name.trim().toLowerCase() !== "back")
				{
					await Typewriter.Type("No save by that name.");
					await this.pauseAndClear();
				}
				continue;
			}
			if (await this.loadByName(input.trim()))
			{
				this.hideMainMenu();
				await this.narratorGate();
				return true;
			}
			this.hideMainMenu();
			await Typewriter.Type("Type 'continue' to keep playing, 'new' to create a character, "
					+ "'multiplayer' to host or join a party (experimental), "
					+ "'manage saves' to delete saves" + (isStandalone() ? ", or 'settings'." : ", 'settings', or 'quit'."));
			await this.pauseAndClear();
		}
	}


	// ------------------------------------------------------------------
	// Manage saves (title screen): delete characters, clear dungeon
	// runs, reset the persistent town. Every destructive action warns
	// exactly what is lost, requires confirmation, and can be
	// cancelled. Storage goes through SaveStorage so the web port can
	// offer the same menu over browser storage.
	// ------------------------------------------------------------------

	/**
	 * Graphical Manage Saves: clean menu page, pick pages, and
	 * explicit danger-button confirmations (two deliberate
	 * clicks, warning stated in full). Same storage operations
	 * and warnings as the text menu below. False only on EOF.
	 */
	private async manageSavesGraphical(): Promise<boolean> {
		const storage: SaveStorage = Storage.current;
		let notice: string | null = null;
		try {
			while (true) {
				this.clearPanels();
				this.io.setMenuPage?.(manageSavesMenuPage({
					characters: storage.characterNames(),
					runs: storage.charactersWithRuns(),
					townExists: storage.townExists(),
					npcRegistryCount: storage.npcRegistryCount(),
					notice,
				}));
				notice = null;
				const input = await this.readLine();
				if (input === null) return false;
				const choice = input.trim().toLowerCase();
				if (choice === "back" || choice === "cancel"
						|| choice === "done") {
					return true;
				}
				if (choice.startsWith("delete")) {
					const names = storage.characterNames();
					if (names.length === 0) {
						notice = "No characters to delete.";
						continue;
					}
					this.io.setMenuPage?.(pickMenuPage(
						"Delete Which Character?", names));
					const pick = await this.readLine();
					if (pick === null) return false;
					const name = names.find((n) =>
						n.toLowerCase() === pick.trim().toLowerCase());
					if (name === undefined) {
						notice = "Cancelled. Nothing deleted.";
						continue;
					}
					this.io.setMenuPage?.(confirmMenuPage(
						"Delete " + name + "?",
						"WARNING: this permanently deletes " + name
							+ " -- the character, everything they carry, "
							+ "and any dungeon run in progress. The town "
							+ "(bank, inn storage, Rose's stock) is NOT "
							+ "affected. This cannot be undone.",
						"Permanently Delete " + name, "confirm delete"));
					const confirm = await this.readLine();
					if (confirm === null) return false;
					if (confirm.trim().toLowerCase() !== "confirm delete") {
						notice = "Cancelled. " + name + " is safe.";
						continue;
					}
					const deleted = storage.deleteCharacter(name);
					this.saves = this.saves.filter((save) =>
						save.toLowerCase() !== name.toLowerCase());
					notice = deleted ? name + " deleted."
						: "Could not delete " + name + ".";
				} else if (choice.includes("npc")
						|| choice.includes("registry")) {
					const count = storage.npcRegistryCount();
					if (count === 0) {
						notice = "NPC registry is empty -- no sheets to clear.";
						continue;
					}
					this.io.setMenuPage?.(confirmMenuPage(
						"Clear NPC Registry?",
						"WARNING: this deletes every NPC sheet in npcs/ ("
							+ count + " NPC(s)). Dungeon NPCs will be "
							+ "forgotten and never return; their opinions "
							+ "and history are gone. Town NPC sheets are "
							+ "recreated from town.json on next town "
							+ "load/save -- clearing the registry does NOT "
							+ "reset the town, its stock, bank, or inn "
							+ "storage. Characters and runs are NOT "
							+ "affected. This cannot be undone.",
						"Clear NPC Registry", "confirm clear npc registry"));
					const confirm = await this.readLine();
					if (confirm === null) return false;
					notice = confirm.trim().toLowerCase()
							=== "confirm clear npc registry"
						? "Cleared " + storage.clearNpcRegistry()
							+ " NPC sheet(s)."
						: "Cancelled. Everyone remembers everything, as usual.";
				} else if (choice.startsWith("clear")) {
					const runs = storage.charactersWithRuns();
					if (runs.length === 0) {
						notice = "No dungeon runs in progress to clear.";
						continue;
					}
					const options = [...runs, "ALL runs"];
					this.io.setMenuPage?.(pickMenuPage(
						"Clear Which Dungeon Run?", options));
					const pickInput = await this.readLine();
					if (pickInput === null) return false;
					const pick = options.find((n) =>
						n.toLowerCase() === pickInput.trim().toLowerCase());
					if (pick === undefined) {
						notice = "Cancelled. Nothing cleared.";
						continue;
					}
					const all = pick === "ALL runs";
					this.io.setMenuPage?.(confirmMenuPage(
						"Clear Dungeon Run?",
						"WARNING: this clears "
							+ (all ? "every dungeon run in progress"
								: pick + "'s dungeon run")
							+ ". The character(s) stay, exactly as last "
							+ "saved in town, but everything found since "
							+ "entering the dungeon is lost. This cannot "
							+ "be undone.",
						all ? "Clear Every Run" : "Clear " + pick + "'s Run",
						"confirm clear dungeon"));
					const confirm = await this.readLine();
					if (confirm === null) return false;
					if (confirm.trim().toLowerCase()
							!== "confirm clear dungeon") {
						notice = "Cancelled. Nothing cleared.";
						continue;
					}
					notice = all
						? "Cleared " + storage.clearAllRuns()
							+ " dungeon run(s)."
						: storage.clearRun(pick)
							? pick + "'s run cleared."
							: "No run found for " + pick + ".";
				} else if (choice.startsWith("reset")) {
					if (!storage.townExists()) {
						notice = "No town save yet -- nothing to reset.";
						continue;
					}
					this.io.setMenuPage?.(confirmMenuPage(
						"Reset Town?",
						"WARNING: this resets the persistent town "
							+ "completely. Rose's stock and till, Elior's "
							+ "bank account and balance, Erika's inn "
							+ "storage, NPC opinions, loot pools, town "
							+ "history, and graveyard memorials all reset "
							+ "-- and any NPC who died comes back. "
							+ "Characters and dungeon runs are NOT "
							+ "affected. This cannot be undone.",
						"Reset Town", "confirm reset town"));
					const confirm = await this.readLine();
					if (confirm === null) return false;
					if (confirm.trim().toLowerCase()
							!== "confirm reset town") {
						notice = "Cancelled. The town remembers "
							+ "everything, as usual.";
						continue;
					}
					const reset = storage.resetTown();
					this.townCache = null;
					this.greetedCharacter = "";
					notice = reset
						? "Town reset. Rose, Elior, and Erika are... "
							+ "themselves again."
						: "Could not reset the town.";
				} else {
					notice = "Try: delete character, clear dungeon, "
						+ "reset town, clear npc registry, or back.";
				}
			}
		} finally {
			this.io.setMenuPage?.(null);
		}
	}

	/** False only on EOF (exit the game). */
	private async manageSavesMenu(): Promise<boolean> {
		if (this.io.setMenuPage !== undefined) {
			return this.manageSavesGraphical();
		}
		let storage: SaveStorage = Storage.current;
		while (true)
		{
			this.clearPanels();
			this.io.clearScreen();
			await Typewriter.Type("\n=== Manage saves ===", Style.TITLE);
			let names: string[] = storage.characterNames();
			await Typewriter.Type("Characters: " + (names.length === 0 ? "none" : names.join(", ")));
			let runs: string[] = storage.charactersWithRuns();
			await Typewriter.Type("Dungeon runs in progress: "
					+ (runs.length === 0 ? "none" : runs.join(", ")));
			await Typewriter.Type("Persistent town: " + (storage.townExists() ? "saved" : "not saved yet"));
			await Typewriter.Type("NPC registry (npcs/ sheets): " + storage.npcRegistryCount() + " NPC(s)");
			await this.printActionOptions("[delete character / clear dungeon / reset town / clear npc registry / back]");
			this.setActions(["delete character", "clear dungeon", "reset town", "clear npc registry", "back"]);
			let input: string | null = await this.readLine();
			if (input === null)
			{
				return false;
			}
			let choice: string = input.trim().toLowerCase();
			if (choice === "back" || choice === "cancel" || choice === "done")
			{
				return true;
			}
			let keepGoing: boolean;
			if (choice.startsWith("delete"))
			{
				keepGoing = await this.deleteCharacterMenu(storage, names);
			} else if (choice.includes("npc") || choice.includes("registry"))
			{
				// Before the generic "clear" branch: "clear npc registry"
				// also starts with "clear" and must not route to dungeon runs.
				keepGoing = await this.clearNpcRegistryMenu(storage);
			} else if (choice.startsWith("clear"))
			{
				keepGoing = await this.clearDungeonMenu(storage, runs);
			} else if (choice.startsWith("reset"))
			{
				keepGoing = await this.resetTownMenu(storage);
			} else
			{
				await Typewriter.Type("Try: delete character, clear dungeon, reset town, "
						+ "clear npc registry, or back.",
						Style.WARNING);
				keepGoing = true;
			}
			if (!keepGoing)
			{
				return false;
			}
			if (!await this.pauseAndClear())
			{
				return false;
			}
		}
	}

	/** Pick a name from a list by typing it or its number; null = cancel. */
	private async pickName(names: string[], prompt: string): Promise<string | null> {
		for (let i = 0; i < names.length; i++)
		{
			await Typewriter.Type("  " + (i + 1) + ". " + names[i]);
		}
		await Typewriter.Type(prompt + " (or 'cancel')", Style.COMMAND);
		this.setActions([...names, "cancel"]);
		let input: string | null = await this.readLine();
		if (input === null)
		{
			return null;
		}
		let text: string = input.trim();
		if (text.toLowerCase() === ("cancel").toLowerCase() || text.length === 0)
		{
			return null;
		}
		try
		{
			let index: number = parseIntStrict(text) - 1;
			if (index >= 0 && index < names.length)
			{
				return names[index];
			}
		} catch
		{
			for (const name of names)
			{
				if (name.toLowerCase() === (text).toLowerCase())
				{
					return name;
				}
			}
		}
		await Typewriter.Type("No save by that name. Nothing changed.", Style.WARNING);
		return null;
	}

	private async deleteCharacterMenu(storage: SaveStorage, names: string[]): Promise<boolean> {
		if (names.length === 0)
		{
			await Typewriter.Type("No characters to delete.");
			return true;
		}
		let name: string | null = await this.pickName(names, "Delete which character?");
		if (name === null)
		{
			await Typewriter.Type("Cancelled. Nothing deleted.");
			return true;
		}
		await Typewriter.Type("\nWARNING: this permanently deletes " + name
				+ " -- the character, everything they carry, and any dungeon run in "
				+ "progress. The town (bank, inn storage, Rose's stock) is NOT affected. "
				+ "This cannot be undone.", Style.WARNING);
		await Typewriter.Type("Type the character's name to confirm, or 'cancel':", Style.COMMAND);
		this.setActions([name, "cancel"]);
		let confirm: string | null = await this.readLine();
		if (confirm === null)
		{
			return false;
		}
		if (confirm.trim().toLowerCase() !== (name).toLowerCase())
		{
			await Typewriter.Type("Cancelled. " + name + " is safe.");
			return true;
		}
		let deleted: boolean = storage.deleteCharacter(name);
		this.saves = this.saves.filter(save => save.toLowerCase() !== name.toLowerCase());
		await Typewriter.Type(deleted ? name + " deleted." : "Could not delete " + name + ".",
				Style.WARNING);
		return true;
	}

	private async clearDungeonMenu(storage: SaveStorage, runs: string[]): Promise<boolean> {
		if (runs.length === 0)
		{
			await Typewriter.Type("No dungeon runs in progress to clear.");
			return true;
		}
		let options: string[] = [...runs];
		options.push("ALL runs");
		let pick: string | null = await this.pickName(options, "Clear which dungeon run?");
		if (pick === null)
		{
			await Typewriter.Type("Cancelled. Nothing cleared.");
			return true;
		}
		let all: boolean = pick === "ALL runs";
		await Typewriter.Type("\nWARNING: this clears "
				+ (all ? "every dungeon run in progress" : pick + "'s dungeon run")
				+ ". The character(s) stay, exactly as last saved in town, but everything "
				+ "found since entering the dungeon is lost. This cannot be undone.",
				Style.WARNING);
		await Typewriter.Type("Type 'yes' to confirm, or 'cancel':", Style.COMMAND);
		this.setActions(["yes", "cancel"]);
		let confirm: string | null = await this.readLine();
		if (confirm === null)
		{
			return false;
		}
		if (confirm.trim().toLowerCase() !== ("yes").toLowerCase())
		{
			await Typewriter.Type("Cancelled. Nothing cleared.");
			return true;
		}
		if (all)
		{
			await Typewriter.Type("Cleared " + storage.clearAllRuns() + " dungeon run(s).",
					Style.WARNING);
		} else
		{
			await Typewriter.Type(storage.clearRun(pick) ? pick + "'s run cleared."
					: "No run found for " + pick + ".", Style.WARNING);
		}
		return true;
	}

	private async resetTownMenu(storage: SaveStorage): Promise<boolean> {
		if (!storage.townExists())
		{
			await Typewriter.Type("No town save yet -- nothing to reset.");
			return true;
		}
		await Typewriter.Type("\nWARNING: this resets the persistent town completely. Rose's "
				+ "stock and till, Elior's bank account and balance, Erika's inn storage, "
				+ "NPC opinions, loot pools, town history, and graveyard memorials all " + "reset -- and any NPC who "
				+ "died comes back. Characters and dungeon runs are NOT affected. "
				+ "This cannot be undone.", Style.WARNING);
		await Typewriter.Type("Type 'reset town' to confirm, or 'cancel':", Style.COMMAND);
		this.setActions(["reset town", "cancel"]);
		let confirm: string | null = await this.readLine();
		if (confirm === null)
		{
			return false;
		}
		if (confirm.trim().toLowerCase() !== ("reset town").toLowerCase())
		{
			await Typewriter.Type("Cancelled. The town remembers everything, as usual.");
			return true;
		}
		let reset: boolean = storage.resetTown();
		this.townCache = null;
		this.greetedCharacter = "";
		await Typewriter.Type(reset ? "Town reset. Rose, Elior, and Erika are... themselves again."
				: "Could not reset the town.", Style.WARNING);
		return true;
	}

	private async clearNpcRegistryMenu(storage: SaveStorage): Promise<boolean> {
		let count: number = storage.npcRegistryCount();
		if (count === 0)
		{
			await Typewriter.Type("NPC registry is empty -- no sheets to clear.");
			return true;
		}
		await Typewriter.Type("\nWARNING: this deletes every NPC sheet in npcs/ (" + count
				+ " NPC(s)). Dungeon NPCs will be forgotten and never return; their opinions "
				+ "and history are gone. Town NPC sheets (Rose, Elior, Erika, Ali, "
				+ "Mousey, Lamp, Skye) are recreated from "
				+ "town.json on next town load/save -- clearing the registry does NOT reset "
				+ "the town, its stock, bank, or inn storage. Characters and runs are NOT "
				+ "affected. This cannot be undone.", Style.WARNING);
		await Typewriter.Type("Type 'clear npc registry' to confirm, or 'cancel':", Style.COMMAND);
		this.setActions(["clear npc registry", "cancel"]);
		let confirm: string | null = await this.readLine();
		if (confirm === null)
		{
			return false;
		}
		if (confirm.trim().toLowerCase() !== ("clear npc registry").toLowerCase())
		{
			await Typewriter.Type("Cancelled. Everyone remembers everything, as usual.");
			return true;
		}
		await Typewriter.Type("Cleared " + storage.clearNpcRegistry() + " NPC sheet(s).",
				Style.WARNING);
		return true;
	}

	private saveNames(): string {
		let names: string[] = [];
		for (const save of this.saves)
		{
			names.push(save);
		}
		return names.join(", ");
	}

	private async loadByName(name: string): Promise<boolean> {
		for (const save of this.saves)
		{
			if (save.toLowerCase() === name.toLowerCase())
			{
				let loaded: Character | null = await Load.read(save);
				if (loaded === null)
				{
					return false;
				}
				this.character = loaded;
				await Typewriter.Type("\nWelcome back, " + this.character.name + ".");
				for (const notice of this.character.loadNotices)
				{
					await Typewriter.Type(notice, Style.WARNING);
				}
				this.character.loadNotices.length = 0;
				this.character.recalculateAC();
				// Welcome-back + notices stay readable before town clears.
				await this.pauseAndClear();
				return true;
			}
		}
		return false;
	}

	private async saveCharacter(): Promise<void> {
		await Save.write(this.character, this.character.name);
		await this.refreshSaves(this.character.name);
	}

	private async refreshSaves(name: string): Promise<void> {
		for (const save of this.saves)
		{
			if (save === name)
			{
				return;
			}
		}
		this.saves.push(name);
	}

	// ------------------------------------------------------------------
	// Resume / abandon / permadeath
	// ------------------------------------------------------------------

	/** True to continue into town; false back to title. */
	private async resumeOrAbandon(): Promise<boolean> {
		if (!await RunSave.runExists(this.character.name))
		{
			return true;
		}
		let run: RunSave | null = await RunSave.read(this.character.name);
		if (run === null)
		{
			await Typewriter.Type("Your saved run could not be read and has been cleared.");
			await RunSave.deleteRun(this.character.name);
			await this.pauseAndClear();
			return true;
		}
		await Typewriter.Type("\n" + this.character.name + " is mid-run on floor " + run.floor
				+ " of the dungeon. [resume / abandon]");
		while (true)
		{
			this.clearPanels();
			this.setActions(["resume", "abandon"]);
			let input: string | null = await this.readLine();
			if (input === null)
			{
				return false;
			}
			let choice: string = input.trim().toLowerCase();
			if (choice.startsWith("resume") || choice === "r" || choice === "yes")
			{
				this.character = run.character;
				for (const notice of this.character.loadNotices)
				{
					await Typewriter.Type(notice, Style.WARNING);
				}
				let hadNotices: boolean = this.character.loadNotices.length !== 0;
				this.character.loadNotices.length = 0;
				if (hadNotices)
				{
					await this.pauseAndClear();
				}
				const exploration = new Exploration(this.io, this.character, run.dungeon,
						run.currentRoomId, run.previousRoomId, run.bossDefeated, run.enteredFrom,
						run.committed);
				exploration.setTown(this.town());
				this.wirePartyExploration(exploration);
				let result: Exploration.Result = await exploration.run();
				return await this.afterRun(result);
			}
			if (choice.startsWith("abandon"))
			{
				await Typewriter.Type("Abandoning the run means " + this.character.name
						+ " never comes back. This deletes the character forever. [yes / no]");
				this.setActions(["yes", "no"]);
				let confirm: string | null = await this.readLine();
				if (confirm !== null && confirm.trim().toLowerCase() === ("yes").toLowerCase())
				{
					// Skye gathers valuable discards left below.
					for (const room of run.dungeon.rooms) {
						this.town().gatherDungeonDiscards(room.droppedItems,
							this.character.name);
					}
					// Voluntary abandon: no revive trigger (0.6.0).
					await this.permadeath(" never returned from the dungeon.", true);
					return false;
				}
				await Typewriter.Type("Then resume, when you're ready. [resume / abandon]");
				continue;
			}
			await this.printActionOptions("[resume / abandon]");
			this.setActions(["resume", "abandon"]);
		}
	}

	/** Handle a finished run. True = back to town, false = to title. */
	private async afterRun(result: Exploration.Result): Promise<boolean> {
		if (this.partyWorld !== null
				&& result !== Exploration.Result.DIED) {
			this.character.townTile = TownMap.GATE.id;
			this.partyWorld.syncHostPosition({ zone: "town", tileId: "gate" });
			this.partyWorld.afterCombat();
			this.partyWorld.writebackAll("Dungeon run saved home.");
		}
		switch (result)
		{
		case Exploration.Result.LEFT:
			await this.saveCharacter();
			await RunSave.deleteRun(this.character.name);
			let shipment: boolean = this.town().noteBossesBeaten(this.character.bossesBeaten);
			let restocked: boolean = this.town().noteRunEnded();
			await this.town().save();
			await Typewriter.Type("\nYou emerge into daylight at " + this.character.health.current
					+ "/" + this.character.health.max + " HP -- no free patch-up. "
					+ "Mousey's church heals for a small sum; "
					+ "inn rest restores slots/pool. Loot banked and character saved. "
					+ (this.town().alive(TownNpc.ROSE) ? "Rose is already eyeing your pack."
							: "The town is quieter than you left it."),
					Style.XP);
			if (shipment && this.town().alive(TownNpc.ROSE))
			{
				await Typewriter.Type("A shipment has arrived at Rose's shop -- new stock on the shelves.",
						Style.ITEM);
			}
			if (restocked && this.town().pendingRestockNotice)
			{
				this.town().pendingRestockNotice = false;
				await Typewriter.Type("Rose has turned her shelves over -- "
						+ "all-new stock, and Erika's inn menu is fresh too. "
						+ this.town().restockAnnouncement(this.character.name),
						Style.ITEM);
				await this.town().save();
			}
			await this.printQuestMessages(Quests.refreshProgress(this.town(), this.character));
			await this.printBankInterestNotice();
			// Emerge text stays readable before the town tile clears it.
			await this.pauseAndClear();
			return true;
		case Exploration.Result.BACKED_OUT:
			// Never committed: discard the run, no restock tick,
			// no loot banking. Whatever you bought from Skye in
			// the entrance room stays bought.
			await this.saveCharacter();
			await RunSave.deleteRun(this.character.name);
			await this.town().save();
			await this.pauseAndClear();
			return true;
		case Exploration.Result.DIED:
			return await this.permadeath(" has died in the dungeon.");
		default:
			// Quit saved mid-run: back to title, run resumes later.
			return false;
		}
	}

	/**
	 * Elior's interest notice on return to town: the total paid
	 * while delving, shown once and cleared (persisted pending
	 * amount, so death/quit cannot lose or repeat it).
	 */
	private async printBankInterestNotice(): Promise<void> {
		let pending: number = this.town().pendingBankInterestCopper;
		if (pending <= 0)
		{
			return;
		}
		this.town().pendingBankInterestCopper = 0;
		await this.town().save();
		if (this.town().alive(TownNpc.ELIOR))
		{
			await Typewriter.Type("A note from Elior, in a careful hand: \"Interest on your "
					+ "stored balance while you were below, " + this.character.name
					+ ": +" + Money.describeCopper(pending) + " in exact coins. "
					+ "Balance: " + this.town().bankBalance.describe()
					+ ". Two percent per floor cleared; the ledger provides.\"",
					Style.CURRENCY);
		} else
		{
			await Typewriter.Type("(Bank interest of +" + Money.describeCopper(pending)
					+ " was credited to the stored balance while you were below. "
					+ "Balance: " + this.town().bankBalance.describe() + ".)",
					Style.CURRENCY);
		}
	}

	/**
	 * Downed instead of dead (multiplayer): death saves, ally
	 * medicine checks, and guest 'revive <name>' commands queued
	 * while the host is down. True = back on their feet (or stable
	 * and carried out at 1 HP); false = really dead, permadeath
	 * proceeds. Host rolls all dice.
	 */
	private async partyDownedSequence(): Promise<boolean> {
		const session = this.partySession as HostPartySession;
		const me = session.party.host();
		me.hp = 0;
		if (me.status === "conscious") {
			me.status = "downed";
			me.saveSuccesses = 0;
			me.saveFailures = 0;
		}
		session.broadcastLog("Party", me.name + " is DOWNED -- not dead. "
			+ "Death saves begin. Party: 'revive " + me.name + "' to help.");
		session.broadcastParty();
		if (!session.party.hasConsciousAlly(me.id)) {
			session.broadcastLog("Party", "Nobody is left standing. Party wipe -- "
				+ "this death is real.");
			return false;
		}
		for (let round = 0; round < 12 && me.status === "downed"; round++) {
			const queued = this.injectedInputs.splice(0);
			for (const command of queued) {
				const lower = command.trim().toLowerCase();
				if (lower.startsWith("revive ") || lower.startsWith("stabilize ")
						|| lower.startsWith("heal ")) {
					const roll = Rng.roll("d20");
					if (roll >= 15) {
						for (const line of session.party.applyHealing(me.id, 1)) {
							session.broadcastLog("Party", "A party member tends to "
								+ me.name + " (medicine " + roll + "). " + line);
						}
					} else if (roll >= 10) {
						for (const line of session.party.stabilize(me.id)) {
							session.broadcastLog("Party", "A party member tends to "
								+ me.name + " (medicine " + roll + "). " + line);
						}
					} else {
						session.broadcastLog("Party", "A party member tries to help "
							+ me.name + " (medicine " + roll + ") -- not yet.");
					}
				} else {
					this.injectedInputs.push(command);
				}
			}
			if (me.status !== "downed") break;
			await Typewriter.Type(me.name + " is downed (saves "
				+ me.saveSuccesses + " ok / " + me.saveFailures + " failed). "
				+ "Press Enter to roll a death save, or type 'help' for a "
				+ "conscious ally to attempt medicine first.", Style.WARNING);
			this.setActions(["", "help"]);
			const answer = await this.readLine(false);
			if (answer !== null && answer.trim().toLowerCase() === "help") {
				const roll = Rng.roll("d20");
				if (roll >= 15) {
					for (const line of session.party.applyHealing(me.id, 1)) {
						session.broadcastLog("Party", "An ally tends to " + me.name
							+ " (medicine " + roll + "). " + line);
					}
				} else if (roll >= 10) {
					for (const line of session.party.stabilize(me.id)) {
						session.broadcastLog("Party", "An ally tends to " + me.name
							+ " (medicine " + roll + "). " + line);
					}
				} else {
					session.broadcastLog("Party", "An ally tries to help " + me.name
						+ " (medicine " + roll + ") -- not yet.");
				}
				session.broadcastParty();
				if (me.status !== "downed") break;
				continue;
			}
			const roll = Rng.roll("d20");
			for (const line of session.party.deathSave(me.id, roll)) {
				session.broadcastLog("Party", line);
			}
			session.broadcastParty();
		}
		if ((me.status as string) === "conscious") {
			this.character.health.current = Math.max(1, me.hp);
			session.broadcastParty();
			return true;
		}
		if (me.status === "stable") {
			this.character.health.current = 1;
			me.hp = 1;
			me.status = "conscious";
			session.broadcastLog("Party", me.name + " is carried back to safety "
				+ "and wakes at 1 HP. The party saved them.");
			session.broadcastParty();
			return true;
		}
		return false;
	}
	/**
	 * Permadeath. Always returns false (to title): the
	 * Second-Chance Charm never fires here. Every real death
	 * path (combat, poison, statue, fountain, resuming or
	 * entering at 0 HP) already consumed a carried charm and
	 * revived the character in place at 25% HP before reaching
	 * this point, so arriving here means no charm was carried --
	 * or the player voluntarily abandoned the run
	 * (`voluntaryAbandon`), which never triggers a charm.
	 */
	private async permadeath(fate: string,
		voluntaryAbandon = false): Promise<boolean> {
		// Multiplayer downed rules: with a party present, dropping
		// to 0 HP downs you instead of killing you. True death only
		// on failed death saves or a party wipe. Voluntary abandon
		// is never rescued (no free escape).
		if (!voluntaryAbandon && this.partySession !== null
				&& this.partySession.guestCount() > 0) {
			const revived = await this.partyDownedSequence();
			if (revived) {
				await this.saveCharacter();
				return true;
			}
		}
		void voluntaryAbandon; // documented above; no revive here
		let name: string = this.character.name;
		// Active quests return to the board uncompleted; what the
		// dead carried becomes Skye's buyback stock (quest items
		// excluded). Bank and inn storage are never touched.
		Quests.onDeath(this.town(), name);
		this.town().stockSkyeFromDeath(this.character);
		// A death is a completed run for Rose's restock cadence;
		// the announcement waits for whoever comes next.
		this.town().noteRunEnded();
		// The town persists: it remembers the death, and everything
		// stored with Elior and Erika stays stored.
		this.town().noteDeath(name);
		let cause: string = this.character.deathCause === null
				|| this.character.deathCause.trim().length === 0 ? fate.trim()
						: "Killed by " + this.character.deathCause + ".";
		this.town().addMemorial(name, "Level " + this.character.level + " "
				+ (this.character.race === null ? "" : this.character.race.name + " ")
				+ this.character.className() + ". " + cause + " Deepest floor "
				+ Math.max(1, this.character.deepestFloor) + ", "
				+ this.character.bossesBeaten + " boss"
				+ (this.character.bossesBeaten === 1 ? "" : "es") + " beaten.");
		await this.town().save();
		await RunSave.deleteCharacterAndRun(name);
		this.saves = this.saves.filter(save => save !== name);
		await Typewriter.Type("\n*** GAME OVER ***", Style.ENEMY);
		await Typewriter.Type(name + fate);
		if (this.character.deathCause !== null && this.character.deathCause.trim().length !== 0)
		{
			await Typewriter.Type("Killed by " + this.character.deathCause + ".");
		}
		await Typewriter.Type(name + " was level " + this.character.level + ", reached floor "
				+ Math.max(1, this.character.deepestFloor) + ", and beat "
				+ this.character.bossesBeaten + " boss"
				+ (this.character.bossesBeaten === 1 ? "" : "es") + ".");
		await Typewriter.Type("Death is permanent: the character is gone. " + name
				+ " is buried in the " + this.town().name
				+ " church graveyard, under a fresh stone."
				+ (this.town().alive(TownNpc.SKYE)
						? " Skye recovered what " + name + " carried; it is on their "
								+ "blanket at the gate, at a markup, for whoever comes next."
						: " Everything they carried is gone with them."));
		// Let them read it. Interactive only -- piped/scripted input
		// skips like every other pause, and this is the single pause
		// on every death path (combat returns straight here).
		await this.pauseAndClear();
		return false;
	}

	// ------------------------------------------------------------------
	// Town
	// ------------------------------------------------------------------

	private town(): Town {
		if (this.townCache === null)
		{
			this.townCache = Town.load();
		}
		return this.townCache;
	}

	private currentTile(): TownMap.Tile {
		return TownMap.byId(this.character.townTile);
	}

	/**
	 * Describe a town tile at its dynamic-text tier: first visit at
	 * base speed, repeat visits faster, looked-around/examined
	 * tiles fastest (the expanded description is the big one).
	 * Familiarity is per character on the .char save.
	 */
	private async describeTile(tile: TownMap.Tile, enteredFrom: Direction | null, full: boolean): Promise<void> {
		let tier: DynamicText.Tier = DynamicText.townTier(
				this.character.visitedTiles.includes(tile.id),
				this.character.lookedTiles.includes(tile.id),
				this.character.examinedTiles.includes(tile.id));
		if (!this.character.visitedTiles.includes(tile.id))
		{
			this.character.visitedTiles.push(tile.id);
			await this.saveCharacter();
		}
		await Typewriter.pushDelay(DynamicText.delayMs(tier));
		try
		{
			await this.describeTileBody(tile, enteredFrom, full);
		} finally
		{
			await Typewriter.popDelay();
		}
	}

	/** Present people/animals for narrator scene facts: personhood,
	 *  role, and canonical pronouns explicit (2026-12-25 fencing:
	 *  Lamp was narrated as furniture, Wickhin misgendered). */
	private narratorPresent(tile: TownMap.Tile): string[] {
		const out: string[] = [];
		if (tile.npc !== null && this.town().alive(tile.npc)) out.push(npcFact(tile.npc.name));
		if (this.town().lampHere(tile.id)) out.push(npcFact(TownNpc.LAMP.name));
		if (this.town().skyeHere(tile.id)) out.push(npcFact(TownNpc.SKYE.name));
		if (this.town().marketDuoHere(tile.id)) {
			for (const npc of [TownNpc.LAWRENCE, TownNpc.HOLO]) {
				if (this.town().alive(npc)) out.push(npcFact(npc.name));
			}
		}
		for (const { def } of this.town().animalsHere(tile.id)) {
			out.push(def.name + " the " + def.species + " (an animal, here on this tile)");
		}
		return out;
	}
	/** Named regulars NOT here, so the narrator cannot relocate
	 *  them (Major on square patrol, 2026-12-25 playtest). */
	private narratorAbsent(tile: TownMap.Tile): string[] {
		const here = new Set(this.town().animalsHere(tile.id).map(({ def }) => def.name));
		return Object.entries(NAMED_ANIMALS)
			.filter(([name]) => !here.has(name))
			.map(([name, where]) => name + " (" + where + ")");
	}
	private async describeTileBody(tile: TownMap.Tile, enteredFrom: Direction | null, full: boolean): Promise<void> {
		if (tile === TownMap.INN_ROOM)
		{
			await this.describeInnRoom(full);
			return;
		}
		this.setClickable("", null);
		this.io.setTitle("RPG " + RPGGame.VERSION + " -- " + this.town().name + ": " + tile.name + " -- "
				+ this.character.name + " HP: " + this.character.health.current + "/"
				+ this.character.health.max);
		await Typewriter.Type("\n=== " + tile.name + " -- " + this.town().name + " ===", Style.TITLE);
		const descriptionState = this.townDescriptionState(tile);
		const showLook = full || this.character.lookedTiles.includes(tile.id);
		if (Settings.aiNarrator)
		{
			// Narrator on: ONE description. Entry+look canned text is
			// combined into a single scene for the narrator to
			// re-voice (or fall back to, whole); printing both tiers
			// back to back doubled every tile (2026-12-25 playtest).
			const canned = (tile.describe(this.town()) ?? "") + " " + Descriptions.townConcise(descriptionState)
				+ (showLook ? " " + (tile.describeLook(this.town()) ?? "") + " " + Descriptions.townLook(descriptionState) : "");
			await Typewriter.Type(await narrate({key:this.town().name+"|town|"+tile.id+(showLook?"|look":"|entry")+"|"+this.town().clock.sceneKey(),place:tile.name+", "+this.town().name,kind:showLook?"town look around":"town tile",canned,exits:[...TownMap.exits(tile).keys()].map(d=>d.label),present:this.narratorPresent(tile),absent:this.narratorAbsent(tile),items:[],features:tile.feature!=null?[tile.feature]:[],light:"lit",time:this.town().clock.phase(),calendar:this.town().clock.dateLabel(),season:this.town().clock.season(),weather:this.town().clock.weather(),full:showLook}));
		}
		else
		{
			await Typewriter.Type((tile.describe(this.town()) ?? "") + " " + Descriptions.townConcise(descriptionState));
			if (showLook)
			{
				await Typewriter.Type((tile.describeLook(this.town()) ?? "") + " " + Descriptions.townLook(descriptionState));
			}
		}
		if (showLook)
		{
			if (tile.id === "graveyard" && this.town().newestMemorial() !== null)
			{
				await Typewriter.Type("The newest stone is fresh: "
						+ this.town().newestMemorial()!.name + ". "
						+ this.town().newestMemorial()!.epitaph, Style.NPC);
			}
		}
		if (enteredFrom !== null)
		{
			await Typewriter.Type("You came from the " + enteredFrom.label + " (the way back).",
					Style.EXIT);
		}
		if (tile.npc !== null && this.town().alive(tile.npc))
		{
			await Typewriter.Type(tile.npc.fullName() + " is here. Opinion of you: "
					+ Town.opinionLabel(this.town().opinion(tile.npc)) + ".", Style.NPC);
		}
		if (this.town().lampHere(tile.id))
		{
			await Typewriter.Type(this.town().lampPresenceLine(), Style.NPC);
		}
		if (this.town().skyeHere(tile.id))
		{
			await Typewriter.Type("Skye the Recovery Broker keeps a blanket stall by the stairs"
					+ (this.town().skyeStock.length === 0 ? " -- bare just now."
							: " -- " + this.town().skyeStock.length
								+ " recovered item(s) on it, priced at a markup.")
					+ " Opinion of you: " + Town.opinionLabel(this.town().opinion(TownNpc.SKYE))
					+ ". ('buyback' to browse, 'talk to Skye' to talk.)", Style.NPC);
		}
		if (this.town().marketDuoHere(tile.id)) {
			for (const npc of [TownNpc.LAWRENCE, TownNpc.HOLO]) {
				if (this.town().alive(npc)) {
					await Typewriter.Type(npc.fullName() + " is here. Opinion of you: "
						+ Town.opinionLabel(this.town().opinion(npc)) + ".", Style.NPC);
				}
			}
			await Typewriter.Type("Market day: the stalls are open and cheap, and "
				+ "Rose and Ben are both pretending not to mind. ('market' to browse, "
				+ "'talk to Lawrence' / 'talk to Holo' to talk.)", Style.NPC);
		} else if (tile.id === "market") {
			await Typewriter.Type("The stalls are shuttered. Lawrence and Holo come "
				+ "every couple of days -- try tomorrow.", Style.NPC);
		}
		const catLine = Quests.catLine(this.town(), this.character, tile.id);
		if (catLine != null)
		{
			await Typewriter.Type(catLine, Style.NPC);
		}
		for (const { def } of this.town().animalsHere(tile.id))
		{
			await Typewriter.Type(this.town().animalPresenceLine(def,
					this.character.name), Style.NPC);
		}
		let pool: Town.LootPool | null = (this.town().lootPools.get(tile.id) ?? null);
		const townDrops = this.town().townDrops(tile.id);
		if ((pool !== null && !pool.isEmpty()) || townDrops.length > 0)
		{
			let visible: string[] = pool === null ? []
				: groupNames(pool.items).map((group) => group.label);
			for (const dropped of townDrops) {
				visible.push(DroppedItems.label(dropped) + " (discarded"
					+ (dropped.source !== "" ? " by " + dropped.source : "") + ")");
			}
			if (pool !== null && !pool.coins.isEmpty())
			{
				visible.push(pool.coins.describe() + " in coins");
			}
			await Typewriter.Type("Lying here, unclaimed: " + visible.join(", ") + ".",
					Style.ITEM);
		}
		let exits: string[] = [];
		for (const exit of TownMap
				.exits(tile).entries())
		{
			exits.push(exit[0].label + " to " + exit[1].name
					+ (enteredFrom === exit[0] ? " (back)" : ""));
		}
		// Exits in chat only when the map is hidden; the map panel
		// carries them otherwise.
		if (TownMap.isRoof(tile))
		{
			exits.push("climb down to " + TownMap.buildingFor(tile)!.name);
		} else if (TownMap.roofFor(tile) != null)
		{
			exits.push("climb up to " + TownMap.roofFor(tile)!.name);
		}
		if (!Settings.showMap) {
			await Typewriter.Type("Exits: " + exits.join(", ") + ".", Style.EXIT);
		}
		if (printsCharacterHeader(this.io)) {
			await Typewriter.Type(this.character.name + " -- HP " + this.character.health.current + "/"
					+ this.character.health.max + ", AC " + this.character.recalculateAC()
					+ ", purse " + Money.describe(this.character.inventory));
		}
		let actions: string[] = [];
		if (TownMap.exits(tile).size > 0)
		{
			actions.push("walk <direction>");
		}
		if (enteredFrom !== null)
		{
			actions.push("back");
		}
		actions.push("look around");
		actions.push("examine <thing>");
		if (TownMap.isRoof(tile))
		{
			actions.push("climb down");
			actions.push("search");
		} else if (TownMap.roofFor(tile) != null)
		{
			actions.push("climb up");
		}
		for (const { def } of this.town().animalsHere(tile.id))
		{
			actions.push("pet " + def.name.toLowerCase());
			actions.push("feed " + def.name.toLowerCase());
		}
		if (tile.id === "woods-edge") actions.push("enter woods");
		if (tile.id === "mayor-hall" && this.town().mayorServicesAvailable()) { actions.push("mayor"); actions.push("talk"); }
		if (tile.id === "blacksmith" && this.town().benServicesAvailable()) { actions.push("forge"); actions.push("talk"); }
		if (tile.id === "retrain-shop" && this.town().wickhinServicesAvailable()) { actions.push("retrain"); actions.push("talk"); }
		if (this.town().marketDuoHere(tile.id)) { actions.push("market"); actions.push("talk to Lawrence"); actions.push("talk to Holo"); }
		if (tile.id === "inn" || tile.id === "home-interior") actions.push("recipes");
		if (tile.id === "home-interior") { actions.push("rest"); actions.push("cook"); }
		if (tile.id === "home-garden" || tile.id === "home-orchard") { actions.push("plant"); actions.push("harvest"); }
		if (tile.npc === TownNpc.ROSE && this.town().alive(TownNpc.ROSE))
		{
			actions.push("shop");
			actions.push("talk");
		}
		if (tile.npc === TownNpc.ELIOR && this.town().alive(TownNpc.ELIOR))
		{
			actions.push("bank");
			if (!this.character.bankAccess)
			{
				actions.push("open account");
			} else
			{
				actions.push("deposit all");
				actions.push("withdraw all");
			}
			actions.push("convert all");
			actions.push("talk");
		}
		if (tile.npc === TownNpc.ERIKA && this.town().alive(TownNpc.ERIKA))
		{
			actions.push("inn");
			actions.push("enter room");
			actions.push("rest");
			actions.push("talk");
		}
		if (tile === TownMap.INN && !this.town().alive(TownNpc.ERIKA))
		{
			// The room door is still here: paid access enters even
			// with Erika gone; without access it explains the lock.
			actions.push("enter room");
		}
		if (tile.npc === TownNpc.ALI && this.town().alive(TownNpc.ALI))
		{
			actions.push("spells");
			actions.push("enchant");
			actions.push("talk");
		}
		if (tile.npc === TownNpc.MOUSEY && this.town().alive(TownNpc.MOUSEY))
		{
			actions.push("church");
			actions.push("heal");
			actions.push("talk");
		}
		if (this.town().lampHere(tile.id))
		{
			if (!actions.includes("talk"))
			{
				actions.push("talk");
			}
			actions.push("give coin");
		}
		const featureAction = TownMap.featureAction(tile.feature);
		if (featureAction !== null) actions.push(featureAction);
		if (tile.id === "gate")
		{
			if (this.town().skyeHere(tile.id))
			{
				actions.push("buyback");
				actions.push("talk to Skye");
			}
		}
		if (tile.npc === TownNpc.MOUSEY && this.town().alive(TownNpc.MOUSEY))
		{
			actions.push("donate");
			if (!this.character.mouseyCharmClaimed) actions.push("donate for charm");
		}
		if ((tile.npc !== null && this.town().alive(tile.npc)) || this.town().lampHere(tile.id)
				|| this.town().skyeHere(tile.id) || this.town().marketDuoHere(tile.id))
		{
			actions.push("tip");
		}
		if (Quests.catHere(this.town(), this.character, tile.id))
		{
			actions.push("coax cat");
		}
		actions.push("quests");
		let actionPool: Town.LootPool | null = (this.town().lootPools.get(tile.id) ?? null);
		if ((actionPool !== null && !actionPool.isEmpty())
				|| this.town().townDrops(tile.id).length > 0)
		{
			actions.push("take <item>");
			actions.push("take coins");
			actions.push("take all");
		}
		if (tile.dungeonEntrance)
		{
			actions.push("enter dungeon");
		}
		actions.push("equip");
		actions.push("inventory");
		actions.push("character");
		actions.push("save and quit");
		await this.printActionOptions("[" + actions.join(" / ") + "]");
		// Buttons submit exact commands: placeholders become real
		// direction buttons; examine/take-item need a typed target.
		let buttons: string[] = [];
		for (const action of actions)
		{
			if (action === "walk <direction>")
			{
				for (const exit of TownMap.exits(tile).keys())
				{
					buttons.push(exit.label);
				}
			}
			else if (action !== "examine <thing>" && action !== "take <item>")
			{
				buttons.push(action);
			}
		}
		this.setActions(buttons);
		this.emitTownMap();
		this.emitTownContext(tile);
	}

	/**
	 * The rented room upstairs, its own tile. No inn services, no
	 * Erika, no Lamp: stored items and pack side by side (both
	 * clickable), and the way back downstairs.
	 */
	private async describeInnRoom(full: boolean): Promise<void> {
		let tile: TownMap.Tile = TownMap.INN_ROOM;
		this.io.setTitle("RPG " + RPGGame.VERSION + " -- " + this.town().name + ": " + tile.name
				+ " -- " + this.character.name + " HP: " + this.character.health.current
				+ "/" + this.character.health.max);
		await Typewriter.Type("\n=== " + tile.name + " -- " + this.town().name + " ===", Style.TITLE);
		const descriptionState = this.townDescriptionState(tile);
		await Typewriter.Type((tile.describe(this.town()) ?? "") + " "
			+ Descriptions.townConcise(descriptionState));
		if (full || this.character.lookedTiles.includes(tile.id))
		{
			await Typewriter.Type((tile.describeLook(this.town()) ?? "") + " "
				+ Descriptions.townLook(descriptionState));
		}
		await Typewriter.TypeInstant("Stored in the chest: "
				+ (this.town().innStorage.length === 0 ? "nothing yet"
						: nameListText(this.town().innStorage)) + ".", Style.ITEM);
		await Typewriter.TypeInstant("In your pack: "
				+ (this.character.inventory.items.length === 0 ? "nothing"
						: itemListText(this.character.inventory.items)) + ".",
				Style.ITEM);
		if (!Settings.showMap) {
			await Typewriter.Type("Exits: south to Erika's Inn (downstairs, the way back).",
					Style.EXIT);
		}
		if (printsCharacterHeader(this.io)) {
			await Typewriter.Type(this.character.name + " -- HP " + this.character.health.current
					+ "/" + this.character.health.max + ", AC "
					+ this.character.recalculateAC() + ", purse "
					+ Money.describe(this.character.inventory));
		}
		await this.printActionOptions("[store <item> / retrieve <item> / inventory / equip / rest / "
				+ "look around / examine <thing> / back / save and quit]");
		this.setActions(["back", "look around", "inventory", "equip", "rest",
			"save and quit"]);
		let items: ClickableItem[] = [];
		for (const group of groupNames(this.town().innStorage))
		{
			items.push({ label: "Retrieve " + group.label, detail: "in the chest",
				command: "retrieve " + group.name.toLowerCase() });
		}
		for (const group of groupItems(this.character.inventory.items))
		{
			items.push({ label: "Store " + group.label, detail: "in your pack",
				command: "store " + group.item.name.toLowerCase() });
		}
		this.setClickable("Your room -- chest and pack", items);
		this.emitTownMap();
		const choices: ContextChoice[] = this.townExaminables(tile).map(target => ({
			kind: "examinable", label: target.name(),
			command: "examine " + target.name().toLowerCase(),
		}));
		for (const item of items) {
			choices.push({ kind: "item", label: item.label,
				command: item.command, detail: item.detail });
		}
		// The journal is readable upstairs (handleQuestCommand).
		choices.push({ kind: "quest", label: "Quest log", command: "quests",
			detail: this.town().activeQuests.length + " active" });
		this.io.setContextChoices?.(choices);
	}


	/** "examine X" / "x X" / "look at X" / "look X"; null if not examine. */
	private examineArgument(choice: string): string | null {
		if (choice.startsWith("examine "))
		{
			return choice.substring("examine ".length).trim();
		}
		if (choice.startsWith("x "))
		{
			return choice.substring(2).trim();
		}
		if (choice.startsWith("look at "))
		{
			return choice.substring("look at ".length).trim();
		}
		if (choice.startsWith("look ") && choice !== "look around")
		{
			return choice.substring("look ".length).trim();
		}
		return null;
	}

	private async examineTown(tile: TownMap.Tile, query: string): Promise<void> {
		let targets: Examine.Target[] = this.townExaminables(tile);
		let result: Examine.Result = Examine.match(targets, query);
		switch (result.kind())
		{
		case Examine.Kind.FOUND: {
			await Typewriter.Type("\n" + await narrate({key:this.town().name+"|examine|"+tile.id+"|"+result.target()!.name()+"|"+this.town().clock.sceneKey(),place:tile.name,kind:"examine",canned:result.target()!.text(),exits:[],present:[],items:[result.target()!.name()],time:this.town().clock.phase(),calendar:this.town().clock.dateLabel(),season:this.town().clock.season(),weather:this.town().clock.weather()})
				+ Descriptions.examineDetail(this.town().name + "|" + tile.id,
					result.target()!.name(), result.target()!.text()));
			// Examining something makes the tile familiar:
			// its description types fastest from now on.
			if (!this.character.examinedTiles.includes(tile.id))
			{
				this.character.examinedTiles.push(tile.id);
				await this.saveCharacter();
			}
		}
			break;
		case Examine.Kind.AMBIGUOUS: {
			let names: string[] = [];
			for (const candidate of result.candidates())
			{
				names.push(candidate.name());
			}
			await Typewriter.Type("Which do you mean: " + names.join(", ")
					+ "? Examine one by its fuller name.", Style.WARNING);
		}
			break;
		default: {
			let names: string[] = [];
			for (const target of targets)
			{
				names.push(target.name());
			}
			await Typewriter.Type("You don't see \"" + query + "\" here. Try 'look around', "
					+ "or examine: " + names.join(", ") + ".", Style.WARNING);
		}
			break;
		}
	}

	/** Everything examinable on a town tile, dynamic bits current. */
	private townExaminables(tile: TownMap.Tile): Examine.Target[] {
		let targets: Examine.Target[] = [];
		let npcAlive: boolean = tile.npc !== null && this.town().alive(tile.npc);
		let npcDead: boolean = tile.npc !== null && !npcAlive;
		switch (tile.id)
		{
		case "inn-room": {
			targets.push(new Examine.Target("bed", ["cot"],
					"A narrow, honest bed. 'rest' here restores spell slots, Lay on "
					+ "Hands, and features -- wounds are still Mousey's department."));
			targets.push(new Examine.Target("chest",
					["storage", "stored items", "trunk"],
					"The storage chest. Stored there: "
					+ (this.town().innStorage.length === 0 ? "nothing yet"
							: nameListText(this.town().innStorage))
					+ ". 'store <item>' and 'retrieve <item>' move things "
					+ "between chest and pack. What stays here outlives you."));
			targets.push(new Examine.Target("door", ["stairs", "downstairs"],
					"The door down to the common room. 'back' or 'leave' "
					+ "returns to the inn tile; Erika and the inn services "
					+ "are downstairs, never up here."));
			targets.push(new Examine.Target("window", ["windows"],
					"A small window over North Street: flower boxes, crooked "
					+ "chimneys, and the dog asleep in the road."));
			break;
		}
		case "shop": {
			targets.push(new Examine.Target("Rose's shop",
					["shop", "store", "general store", "building"],
					npcDead ? "Rose's general store stands abandoned: shelves picked over, "
							+ "counter bare, no merchant anymore. The sign has fallen face-down."
							: "Rose's general store -- adventuring supplies for people who "
							+ "go downstairs professionally: weapons, armor, shields, and "
							+ "potions, all finite stock. When something sells, it's gone."));
			targets.push(new Examine.Target("sign", ["shop sign"],
					npcDead ? "The fallen sign reads, in cheerful paint: ROSE'S -- "
							+ "WEAPONS, ARMOR, POTIONS. NO CREDIT. NO REFUNDS. NO EXCEPTIONS."
							: "A hand-painted sign: ROSE'S -- WEAPONS, ARMOR, POTIONS. "
							+ "NO CREDIT. NO REFUNDS. NO EXCEPTIONS."));
			targets.push(new Examine.Target("window", ["window display", "display"],
					npcDead ? "The window display is empty but for dust outlines where "
							+ "the good stock used to sit."
							: "In the window, Rose's current highlights: " + this.stockHighlights()
							+ ". She rotates them like she rotates opinions."));
			for (const item of this.town().stockNames())
			{
				targets.push(new Examine.Target(item, [],
						item + " " + this.town().stockNotation(item) + " on Rose's shelves. "
						+ "Finite, like everything here. 'shop' to buy."));
			}
		}
			break;
		case "spell-shop": {
			targets.push(new Examine.Target("Ali's spell shop",
					["spell shop", "shop", "building"],
					npcDead ? "Ali's spell shop stands abandoned, pigeonholes empty. "
							+ "No one left to teach the words."
							: "Ali's spell shop: scrolls and tomes, spells taught permanently "
							+ "for coin to casters whose class and level allow. Narrow, tall, "
							+ "smelling of ozone and old paper."));
			targets.push(new Examine.Target("sign", ["shop sign"],
					"A sign in precise lettering: ALI -- SPELLS TAUGHT. SCROLLS SOLD. "
					+ "NO REFUNDS ON EXPLOSIONS."));
			targets.push(new Examine.Target("tomes", ["tome", "scrolls", "scroll", "books", "window"],
					npcDead ? "Empty pigeonholes and a smell of old paper. The tomes are gone."
							: "Scrolls in pigeonholes, catalogued by school and by trouble. "
							+ "Currently teachable: " + this.aliHighlights() + ". 'spells' to learn."));
		}
			break;
		case "bank": {
			targets.push(new Examine.Target("Elior's bank", ["bank", "building"],
					npcDead ? "The bank stands abandoned, great door hanging open, dust "
							+ "on the ledger. No one keeps the town's money now."
							: "Elior's bank: deposits and withdrawals for account holders, "
							+ "and exact coin conversion for anyone. Squat stone, door like a shield."));
			targets.push(new Examine.Target("sign", ["bank sign"],
					"A painted sign: ELIOR'S BANK -- DEPOSITS, WITHDRAWALS, CONVERSION. "
					+ "EVERY COIN ACCOUNTED FOR TWICE."));
			targets.push(new Examine.Target("vault door", ["vault", "door"],
					npcDead ? "The vault door hangs open on a heavy, empty room."
							: "The vault door is iron-banded and smug about it. Elior opens "
							+ "it the way other people blink: without thinking, and often."));
			targets.push(new Examine.Target("ledger", ["book"],
					"Elior's ledger: a page for every name the town has ever known, "
					+ "including several that never opened an account."));
			targets.push(new Examine.Target("window", ["windows"],
					"Barred windows, thick glass. The bank does not trust the street, "
					+ "and says so architecturally."));
		}
			break;
		case "inn": {
			targets.push(new Examine.Target("Erika's inn", ["inn", "building"],
					npcDead ? "The inn stands abandoned, hearth cold, sign creaking. "
							+ "No one rents the room upstairs anymore."
							: "Erika's inn: a warm common room, long rest for the weary, and "
							+ "a room upstairs where adventurers store what they can't bear "
							+ "to lose -- it outlives them, if it comes to that."));
			targets.push(new Examine.Target("sign", ["inn sign"],
					"The sign just says INN, as if daring you to argue."));
			targets.push(new Examine.Target("hearth", ["fireplace", "fire"],
					npcDead ? "The hearth is cold ash and older ash."
							: "A generous hearth, stew-scented and woodsmoke-warm. "
							+ "Resting here restores spells and pools; wounds are Mousey's department."));
			targets.push(new Examine.Target("room door",
					["door", "upstairs", "room", "stairs"],
					npcDead ? (this.character.innRoomAccess
							? "The door to your room upstairs. You paid for it; "
									+ "it still opens for you. 'enter room'."
							: "The door to the room upstairs, locked. No one is "
									+ "left to rent it to you, and whatever was "
									+ "stored there was left here in the common room.")
							: "The door to the room upstairs: two gold a lifetime, "
									+ "storage that outlives guests. 'enter room'."));
			targets.push(new Examine.Target("guest book", ["book"],
					"A guest book full of names in many handwritings. Some names appear "
					+ "more than once, in different hands. Erika doesn't comment."));
			targets.push(new Examine.Target("window", ["windows"],
					npcDead ? "Dark windows. No warm light anymore."
							: "Warm light, condensation, the silhouettes of people being "
							+ "temporarily safe."));
		}
			break;
		case "church": {
			targets.push(new Examine.Target("the church", ["church", "building"],
					npcDead ? "The church stands abandoned and cold. No Mousey, no "
							+ "church healing."
							: "A small stone church. Mousey the Cleric heals wounds here "
							+ "for a small sum -- the dungeon doesn't patch you up for free."));
			targets.push(new Examine.Target("altar", [],
					"A plain altar, candles, and a donation box. The candles are lit "
					+ "for delvers, mostly. Some have been burning a long time."));
			targets.push(new Examine.Target("window", ["windows", "stained glass"],
					"Warm stained glass: a hero descending stairs, halo optional, "
					+ "torch mandatory."));
			targets.push(new Examine.Target("sign", ["church sign"],
					"A small sign: HEALING INSIDE. SMALL SUM. NO JUDGMENT."));
			targets.push(new Examine.Target("church roof", ["roof", "spire"],
					"Steep slate, a spire, and pigeons with altitude sickness. "
					+ "Nobody climbs the church roof. Mousey would have words, "
					+ "and gravity would have the last one."));
			targets.push(new Examine.Target("side gate", ["gate", "graveyard gate"],
					"An iron side gate north into the church graveyard, where "
					+ this.town().name + " buries its delvers. 'walk north' through it."));
		}
			break;
		case "gate": {
			targets.push(new Examine.Target("gate", ["town gate"],
					"More symbol than defense. The sign over it reads WELCOME TO "
					+ this.town().name + ", in letters repainted often enough to have strata."));
			targets.push(new Examine.Target("dungeon entrance",
					["entrance", "stairs", "stair", "dungeon"],
					"A staircase going down into the dark, sealed by old stone and older "
					+ "warnings. 'enter dungeon' when you're ready. Leaving needs a dead boss."));
			targets.push(new Examine.Target("notice board", ["board", "notices"],
					"The dungeon board at the gate: delving work, bounties, and names "
					+ "crossed out in a careful hand. 'read notice board' for dungeon "
					+ "work; woods work is at the woods edge, civic work at the mayor's hall."));
			if (this.town().skyeHere(tile.id))
			{
				targets.push(new Examine.Target(TownNpc.SKYE.fullName(),
						["Skye", "broker", "recovery broker"],
						this.scaledSheetText(TownNpc.SKYE)));
				targets.push(new Examine.Target("blanket", ["stall", "buyback"],
						this.town().skyeStock.length === 0
								? "Skye's blanket, bare just now. Time restocks their one potion; "
									+ "a Second-Chance Charm turns up there, expensively, now and then."
								: "On Skye's blanket: " + this.town().skyeStockSummary()
									+ ". Finite as everything here; 'buyback' to browse."));
			}
			targets.push(new Examine.Target("sign", ["welcome sign"],
					"WELCOME TO " + this.town().name + ". Underneath, smaller: MIND THE STAIRS."));
		}
			break;
		case "well": targets.push(new Examine.Target("well", ["bucket", "rope"],
				"Rope, bucket, and a rim polished by a thousand hands. Coins glint at "
				+ "the bottom -- wishes, mostly copper, one suspicious electrum. "
				+ "Initials carved into the rim, same handwriting, different ages."));
			break;
		case "graveyard": {
			let stoneNames: string[] = [];
			for (const stone of this.town().gravestones)
			{
				stoneNames.push(stone.name + (stone.memorial ? " (fresh)" : ""));
			}
			targets.push(new Examine.Target("gravestones",
					["gravestone", "stones", "graves", "markers"],
					"Stones here: " + stoneNames.join(", ")
					+ ". Examine one by name to read its epitaph. Someone leaves "
					+ "flowers. Someone always leaves flowers."));
			for (const stone of this.town().gravestones)
			{
				targets.push(new Examine.Target(stone.name,
						[stone.name.split(" ")[0], "stone"],
						stone.name + ". " + stone.epitaph));
			}
			targets.push(new Examine.Target("side gate", ["gate", "church gate"],
					"The iron side gate back south into the church. The graveyard "
					+ "has no other way in or out."));
		}
			break;
		case "square": {
			targets.push(new Examine.Target("fountain", ["statue"],
					"A fountain that mostly works, and a hero statue whose name has "
					+ "worn off the plaque. The pigeons know. They aren't telling."));
			targets.push(new Examine.Target("benches", ["bench"],
					"Benches positioned for optimal people-watching. The town square "
					+ "runs on it."));
		}
			break;
		case "retrain-shop": {
			targets.push(new Examine.Target("Wickhin's retraining shop",
					["retrain shop", "shop", "building", "banners"],
					npcDead ? "The banners hang still. Wickhin is gone, and nobody "
							+ "left in town re-threads lives."
						: "Banners in every class color, a tailor's mirror, and a "
							+ "sign: CLASS CHANGED, ABILITIES SHUFFLED, A COUPLE OF GOLD. "
							+ "HEALTH EXACTLY AS IT WAS -- THAT IS THE POINT. 'retrain' "
							+ "to begin; Wickhin (they/them) does the rest."));
			targets.push(new Examine.Target("sign", ["shop sign"],
					"A painted sign: WICKHIN -- RETRAINING. I CHANGE THE SHAPE "
					+ "OF THE ROAD, NEVER THE MILES."));
			targets.push(new Examine.Target("mirror", ["tailor's mirror"],
					"A tall mirror that shows you in other classes' coats. "
					+ "Your face, your scars, your health -- unchanged in every one."));
		}
			break;
		case "market": {
			if (this.town().marketDuoHere(tile.id)) {
				targets.push(new Examine.Target("market stalls",
						["stalls", "stall", "crates", "scale"],
						"Lawrence and Holo's stalls, open and cheap: goods a tier "
							+ "above Rose's shelves, priced in Lumione, Limar, Trenni, "
							+ "and Trie, paid in local coin. 'market' to browse. Rose "
							+ "and Ben complain about them constantly."));
				for (const npc of [TownNpc.LAWRENCE, TownNpc.HOLO]) {
					if (this.town().alive(npc)) {
						targets.push(new Examine.Target(npc.fullName(),
								[npc.name, "merchant", "trader"],
								this.scaledSheetText(npc)));
					}
				}
				for (const name of this.town().marketStockNames()) {
					targets.push(new Examine.Target(name, [],
							name + " " + this.town().marketStockNotation(name)
							+ " on the duo's stalls. 'market' to buy."));
				}
			} else {
				targets.push(new Examine.Target("market stalls",
						["stalls", "stall", "crates", "scale"],
						"Shuttered stalls, empty crates, a scale with one pan "
							+ "missing. Lawrence and Holo come every couple of days; "
							+ "today is not their day. Try tomorrow."));
			}
		}
			break;
		case "alley": {
			targets.push(new Examine.Target("crates", ["crate", "barrel", "rain barrel"],
					"Crates and a rain barrel. The walls are scratched with tallies -- "
					+ "someone counting something, or someone. The crates also "
					+ "make a staircase of sorts, if a cat is showing the way."));
			targets.push(new Examine.Target("Major", ["cat", "alley cat"],
					"Major the alley cat: scar-eared, grey, professional. He has "
					+ "three names, four feeders, and a territory. He is not "
					+ "anybody's lost cat -- he is the town's cat, and he remains. "
					+ "'pet major' if he allows it."));
		}
			break;
		case "shop-roof":
		case "inn-roof":
		case "bank-roof":
		case "spell-shop-roof":
		case "retrain-shop-roof":
		case "blacksmith-roof":
		case "market-roof": {
			let building = TownMap.buildingFor(tile)!;
			targets.push(new Examine.Target("rooftop",
					["roof", "shingles", "ridge", "gutters", "gutter"],
					"The roof of " + building.name + ": shingles, gutters, and "
					+ "whatever birds drop and children forget. 'search' to "
					+ "check; 'climb down' to return to " + building.name + "."));
			targets.push(new Examine.Target("chimney", ["chimneys", "smoke"],
					"A chimney breathing woodsmoke, warm as a cat's favorite "
					+ "chair. Cats know. Kids hiding treasure know too."));
			targets.push(new Examine.Target("view", ["town", "roofline"],
					"The whole town from above: roofline and chimney smoke, "
					+ "the gate and its stairs, the church spire steep as a "
					+ "sermon. Everyone looks smaller and kinder from here."));
			targets.push(new Examine.Target("pigeons", ["pigeon", "birds", "nest"],
					"Pigeons own the ridge and collect small bright things in "
					+ "the gutters. Their savings account is coins, mostly."));
		}
			break;
		case "north-street": targets.push(new Examine.Target("dog hollow",
				["hollow", "dog"],
				"A worn hollow in the dust mid-street, shaped exactly like a "
				+ "sleeping dog. Whoever's turn it is to escape, this is "
				+ "their spot. Flower boxes keep watch over it."));
			break;
		case "south-street": targets.push(new Examine.Target("hopscotch",
				["chalk", "grid", "laundry"],
				"A chalked hopscotch grid, and beside it, thinking better of it, a "
				+ "chalked warning sign. Laundry hangs overhead like flags."));
			break;
		case "woods-edge": {
			targets.push(new Examine.Target("trees", ["tree", "woods", "path"],
					"The trees start politely and get serious quickly. 'enter woods' "
					+ "takes the path in; the woods rearrange themselves, and you can "
					+ "leave from anywhere inside."));
			targets.push(new Examine.Target("notice board", ["board", "notices", "woods board"],
					"The woods board: forage, pelts, herbs, and one escaped kobold. "
					+ "'read notice board' for woods work; dungeon work is at the gate, "
					+ "civic work at the mayor's hall."));
			targets.push(new Examine.Target("mushroom ring", ["mushrooms", "stump"],
					"Mushrooms ring a stump in a near-perfect circle. Squirrels conduct "
					+ "surveillance from the branches and find you wanting."));
		}
			break;
		case "flower-garden": {
			targets.push(new Examine.Target("flowers", ["flower", "beds", "garden", "bees"],
					"Raised beds, marigolds, lavender, one defiant rose bush, and bees "
					+ "working the blooms like it is their job. It is. A sign reads: "
					+ "PLEASE ENJOY. THE BEES INSIST."));
			targets.push(new Examine.Target("bench", ["sign"],
					"A bench faces the flowers, for sitting and being improved by them."));
		}
			break;
		case "mayor-hall": {
			targets.push(new Examine.Target("notice board", ["board", "notices", "civic board"],
					"The civic board: town work, lost cats, donations, and Liefling's "
					+ "solvency campaigns. 'read notice board' here; dungeon work is at "
					+ "the gate, woods work at the woods edge."));
			targets.push(new Examine.Target("charter", ["map", "desk", "flag"],
					"A charter under glass, a big desk, and a bigger map of "
					+ this.town().name + " that never quite matches the streets."));
		}
			break;
		case "house-plot": {
			targets.push(new Examine.Target("sign", ["for sale sign", "plot", "house"],
					"A sign reads: FOR SALE -- SEE MAYOR LIEFLING. Good soil, a fence "
					+ "that mostly fences, and room for a garden, an orchard, and a life."));
		}
			break;
		case "home-garden":
			targets.push(new Examine.Target("garden beds", ["beds", "garden", "crops"],
					"Your beds, your soil, your future harvests. 'plant' and 'harvest' here."));
			break;
		case "home-orchard":
			targets.push(new Examine.Target("fruit trees", ["trees", "orchard", "fruit"],
					"Your trees take their time and then give generously. 'plant' and 'harvest' here."));
			break;
		case "home-interior":
			targets.push(new Examine.Target("hearth", ["fireplace", "bed", "chest"],
					"Your hearth, your bed, your chest. Resting here heals and refreshes "
					+ "spells; cooking happens at the hearth once the kitchen is in."));
			break;
		default: {
		}
			break;
		}
		if (tile.npc !== null)
		{
			let first: string = tile.npc.name;
			targets.push(new Examine.Target(tile.npc.fullName(),
					[first, tile.npc.title.replaceAll("the ", "")],
					npcAlive ? this.scaledSheetText(tile.npc)
							: first + " is gone. The building remembers; the town does too."));
		}
		if (this.town().lampHere(tile.id))
		{
			targets.push(new Examine.Target(TownNpc.LAMP.fullName(),
					["Lamp", "drunk", "bard"],
					TownNpc.LAMP.sheet(this.town().state(TownNpc.LAMP).currentHp,
							this.town().opinion(TownNpc.LAMP))));
		}
		for (const { def } of this.town().animalsHere(tile.id))
		{
			targets.push(new Examine.Target(def.name,
					[def.species, "animal"],
					def.name + " the " + def.species + ", " + def.look + ". "
					+ def.personality.charAt(0).toUpperCase()
					+ def.personality.slice(1) + ". Owner: " + def.owner
					+ ". Favorite spots: "
					+ def.favorites.map((spot) => TownMap.byId(spot).name)
						.join(", ")
					+ ". 'pet " + def.name.toLowerCase() + "'."));
		}
		if (Quests.catQuest(this.town(), this.character) !== null)
		{
			targets.push(new Examine.Target("pawprints",
					["pawprint", "prints", "tracks"],
					"Small prints in the dust. 'search' reads the trail -- "
					+ "fresh near the hiding place, faint in the right "
					+ "region, and in the alley, mostly Major's."));
		}
		let pool: Town.LootPool | null = (this.town().lootPools.get(tile.id) ?? null);
		if (pool !== null)
		{
			for (const group of groupNames(pool.items))
			{
				targets.push(new Examine.Target(group.name, ["loot"],
						group.label + ", lying here unclaimed. 'take "
						+ group.name.toLowerCase() + "' to claim one."));
			}
			if (!pool.coins.isEmpty())
			{
				targets.push(new Examine.Target("coins", ["coin", "loot"],
						pool.coins.describe() + " in coins, unclaimed. 'take coins'."));
			}
		}
		for (const exit of TownMap.exits(tile).entries())
		{
			targets.push(new Examine.Target(exit[0].label + " exit",
					[exit[0].label, "door", "exit"],
					"To the " + exit[0].label + ": " + exit[1].name + "."));
		}
		return targets;
	}

	private stockHighlights(): string {
		let names: string[] = this.town().stockNames();
		if (names.length === 0)
		{
			return "bare shelves (Rose is sold out of everything)";
		}
		let highlights: string[] = [];
		for (const name of names.slice(0, Math.min(4, names.length)))
		{
			highlights.push(name + " " + this.town().stockNotation(name));
		}
		return highlights.join(", ");
	}

	private aliHighlights(): string {
		let spells: string[] = [];
		for (const entry of this.town().aliStock.entries())
		{
			if (entry[1] > 0)
			{
				spells.push(entry[0]);
			}
		}
		return spells.length === 0 ? "nothing right now"
				: spells.slice(0, Math.min(5, spells.length)).join(", ");
	}

	private async townLoop(): Promise<void> {
		if (this.greetedCharacter !== this.character.name)
		{
			this.greetedCharacter = this.character.name;
			this.knownFace = this.town().noteCharacterSeen(this.character.name);
			if (this.knownFace && this.town().bankAccountOpen
					&& !this.character.bankAccess)
			{
				// Migration: known faces keep once-ever access.
				this.character.bankAccess = true;
			}
			if (!this.knownFace && this.character.isFallenPaladin()
					&& this.town().alive(TownNpc.ERIKA))
			{
				// Erika is Lawful Good. She can tell, and it costs you.
				this.town().adjustOpinion(TownNpc.ERIKA, -5);
			}
			await this.printBankInterestNotice();
			if (this.town().pendingForgeNotice)
			{
				this.town().pendingForgeNotice = false;
				if (!this.character.visitedTiles.includes("blacksmith"))
				{
					this.character.visitedTiles.push("blacksmith");
				}
				await this.town().save();
				await Typewriter.Type("Word in town: Ben the Blacksmith has opened his forge. "
					+ "Iron gear on the rack, fair prices for your metal, and he can "
					+ "refine weapons, armor, and shields -- for a price. Check the map.",
					Style.ITEM);
				await this.town().save();
				await this.pauseAndClear();
			}
			if (this.town().pendingRetrainNotice)
			{
				this.town().pendingRetrainNotice = false;
				if (!this.character.visitedTiles.includes("retrain-shop"))
				{
					this.character.visitedTiles.push("retrain-shop");
				}
				await this.town().save();
				await Typewriter.Type("Word in town: Wickhin (they/them) has opened a "
						+ "retraining shop. Class changed or abilities shuffled for a "
						+ "couple of gold -- level, XP, gear, purse, and health exactly "
						+ "as they were. That is the point, they say. Check the map.",
						Style.ITEM);
				await this.town().save();
				await this.pauseAndClear();
			}
			if (this.town().pendingMarketNotice)
			{
				this.town().pendingMarketNotice = false;
				await this.town().save();
				await Typewriter.Type("Word in town: Lawrence and Holo have opened "
						+ "their market stalls -- cheap goods, foreign coin talk "
						+ "(Lumione, Limar, Trenni, Trie), and Rose and Ben already "
						+ "complaining. They come every couple of days.",
						Style.ITEM);
				await this.town().save();
				await this.pauseAndClear();
			}
			if (this.town().pendingRestockNotice)
			{
				this.town().pendingRestockNotice = false;
				await this.town().save();
				await Typewriter.Type("Word in town: Rose has turned her "
						+ "shelves over -- all-new stock, and Erika's inn menu "
						+ "is fresh too. "
						+ this.town().restockAnnouncement(this.character.name),
						Style.ITEM);
				await this.pauseAndClear();
			}
			let shipmentNote: boolean = this.town().noteBossesBeaten(this.character.bossesBeaten)
					&& this.town().alive(TownNpc.ROSE);
			if (shipmentNote)
			{
				await Typewriter.Type("A shipment has arrived at Rose's shop since the last boss fell.",
						Style.ITEM);
			}
			await this.town().save();
			if (shipmentNote)
			{
				await this.pauseAndClear();
			}
		}
		// Never spawn inside a dead NPC's building -- but walking into
		// one deliberately (abandoned text, loot pool) is fine.
		let spawn: TownMap.Tile = this.currentTile();
		if (spawn.npc !== null && !this.town().alive(spawn.npc))
		{
			this.character.townTile = TownMap.GATE.id;
		}
		// Saved inside the inn room: resume there while access is
		// paid (even if Erika has since died -- the room is yours).
		// Without access the save cannot be honored; wake downstairs.
		// Old saves have no "inn-room" town_tile and never land here.
		if (this.currentTile() === TownMap.INN_ROOM && !this.character.innRoomAccess)
		{
			this.character.townTile = TownMap.INN.id;
		}
		let enteredFrom: Direction | null =
				this.currentTile() === TownMap.INN_ROOM ? Direction.SOUTH : null;
		while (true)
		{
			// Animal rotation news rides along with the tile
			// description -- no extra pause eating an input.
			let animalNotice: string = this.town().pendingAnimalNotice;
			if (animalNotice !== "")
			{
				this.town().pendingAnimalNotice = "";
				await this.town().save();
			}
			let tile: TownMap.Tile = this.currentTile();
			this.io.clearScreen();
			await this.describeTile(tile, enteredFrom, false);
			if (animalNotice !== "")
			{
				await Typewriter.Type("\n" + animalNotice, Style.NPC);
			}
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let choice: string = input.trim().toLowerCase();

			if (SettingsMenu.isSettingsCommand(choice))
			{
				if (!await SettingsMenu.open(this.io, choice))
				{
					await this.saveCharacter();
					await this.town().save();
					return;
				}
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			// Party commands + major-action vote gate (multiplayer).
			if (await this.handlePartyCommand(choice))
			{
				continue;
			}

			// Inside the inn room: its own command set. No inn
			// services, no Erika, no Lamp, no steal/attack.
			if (tile === TownMap.INN_ROOM)
			{
				let roomResult: number = await this.handleInnRoomCommand(choice, enteredFrom);
				if (roomResult === 2)
				{
					return;
				}
				if (roomResult === 1)
				{
					enteredFrom = null;
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			// Rooftops: climb up/down (buttons submit these exact
			// commands). The church roof refuses, in flavor.
			if (choice === "climb" || choice === "climb up"
					|| choice === "climb roof" || choice === "climb rooftop"
					|| choice === "roof" || choice === "rooftop"
					|| choice === "go up" || choice === "up")
			{
				if (TownMap.isRoof(tile))
				{
					await Typewriter.Type("You're already on the roof. The "
							+ "pigeons are impressed. 'climb down' when ready.",
							Style.WARNING);
				} else if (tile === TownMap.CHURCH)
				{
					await Typewriter.Type("You look up at the church roof: steep "
							+ "slate, a spire, and Mousey watching you look. "
							+ "\"No,\" she says, kindly and completely. Some "
							+ "roofs are for pigeons and sermons.", Style.NPC);
				} else if (TownMap.roofFor(tile) !== null)
				{
					let roof: TownMap.Tile = TownMap.roofFor(tile)!;
					this.character.townTile = roof.id;
					if (!this.character.visitedTiles.includes(roof.id))
					{
						this.character.visitedTiles.push(roof.id);
					}
					enteredFrom = null;
					await Typewriter.Type("You climb up -- crates, drainpipe, "
							+ "shingles -- onto " + roof.name + ".", Style.EXIT);
					this.town().tickAnimals();
					await this.saveCharacter();
					await this.town().save();
				} else
				{
					await Typewriter.Type("Nothing climbable here. Rooftops: "
							+ "Rose's shop, Erika's inn, Elior's bank, Ali's "
							+ "spell shop, and the market awnings. Not the church.",
							Style.WARNING);
				}
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}
			if (choice === "climb down" || choice === "down from roof"
					|| (TownMap.isRoof(tile) && (choice === "back"
						|| choice === "leave" || choice === "down")))
			{
				if (TownMap.isRoof(tile))
				{
					let building: TownMap.Tile = TownMap.buildingFor(tile)!;
					this.character.townTile = building.id;
					enteredFrom = null;
					await Typewriter.Type("You climb down to " + building.name
							+ ", street level and ordinary gravity.", Style.EXIT);
					this.town().tickAnimals();
					await this.saveCharacter();
					await this.town().save();
				} else
				{
					await Typewriter.Type("You're already at street level.",
							Style.WARNING);
				}
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}
// 0.5.0: feed animals, mayor, home, woods, cooking.
			if (choice === "feed" || choice.startsWith("feed "))
			{
				const parts = choice.substring(4).trim().split(/\s+/).filter(Boolean);
				await Typewriter.Type(this.town().feedAnimal(this.character, parts[0] ?? "", tile.id, parts.slice(1).join(" ") || undefined), Style.NPC);
				await this.saveCharacter(); await this.town().save();
				if (!await this.pauseAndClear()) return;
				continue;
			}
			if (choice === "enter woods" || choice === "woods")
			{
				if (tile.id !== "woods-edge") { await Typewriter.Type("The woods begin at the woods edge of town.", Style.WARNING); }
				else if (!await this.enterWoods()) return;
				enteredFrom = null;
				if (!await this.pauseAndClear()) return;
				continue;
			}
			if (choice === "mayor" || choice === "buy house" || choice.startsWith("upgrade ") || choice === "move town")
			{
				if (!await this.mayorCommand(choice, tile)) return;
				if (!await this.pauseAndClear()) return;
				continue;
			}
			if (choice === "recipes" || choice === "cook" || choice.startsWith("cook ") || choice.startsWith("learn recipe"))
			{
				if (!await this.cookingCommand(choice, tile)) return;
				if (!await this.pauseAndClear()) return;
				continue;
			}
			if ((tile.id.startsWith("home-") || tile.id === "house-plot") &&
				(choice === "rest" || choice === "sleep" || choice.startsWith("plant") || choice.startsWith("harvest") || choice.startsWith("store ") || choice.startsWith("take ")))
			{
				if (!await this.homeCommand(choice, tile)) return;
				if (!await this.pauseAndClear()) return;
				continue;
			}
			// Pet the town animals (button: "pet <name>").
			if (choice === "pet" || choice.startsWith("pet "))
			{
				await Typewriter.Type(this.town().petAnimal(this.character.name,
						choice.substring(3).trim(), tile.id), Style.NPC);
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			// Search: rooftops yield finite finds; anywhere, a
			// missing-cat trail can be read in the pawprints.
			if (choice === "search" || choice === "search rooftop"
					|| choice === "search roof" || choice === "search gutters")
			{
				if (TownMap.isRoof(tile))
				{
					await Typewriter.Type(this.town().searchRooftop(tile.id,
							this.character), Style.ITEM);
					let pawprints: string | null = Quests.catPawprintClue(
							this.town(), this.character, tile.id);
					if (pawprints !== null)
					{
						await Typewriter.Type(pawprints, Style.NPC);
					}
				} else
				{
					let pawprints: string | null = Quests.catPawprintClue(
							this.town(), this.character, tile.id);
					await Typewriter.Type(pawprints !== null ? pawprints
							: "You search " + tile.name + ": dust, cobbles, "
								+ "town business. Nothing hidden -- rooftops "
								+ "and dungeons keep the secrets here.",
							Style.ITEM);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			// Ask about the missing cat: anyone here may know a sign.
			if ((choice.startsWith("ask") || choice.startsWith("talk"))
					&& (choice.includes("cat")
						|| (Quests.catQuest(this.town(), this.character) !== null
							&& choice.includes(Quests.catQuest(this.town(),
								this.character)!.target.toLowerCase()))))
			{
				let npc: TownNpc | null = null;
				for (const candidate of TownNpc.values())
				{
					if (choice.includes(candidate.name.toLowerCase())
							&& this.town().alive(candidate))
					{
						npc = candidate;
					}
				}
				if (npc !== null && !this.questGiverHere(
						{ giverNpc: () => npc } as Quests.Quest, tile))
				{
					// Named someone who is not here: say so instead
					// of putting words in a bystander's mouth.
					await Typewriter.Type(npc.name + " isn't here to ask. "
							+ "Ask whoever is here, or find Lamp -- he sees "
							+ "everything from street level.", Style.WARNING);
					if (!await this.pauseAndClear())
					{
						return;
					}
					continue;
				}
				if (npc === null)
				{
					npc = tile.npc !== null && this.town().alive(tile.npc)
							? tile.npc
							: this.town().lampHere(tile.id) ? TownNpc.LAMP
							: this.town().skyeHere(tile.id) ? TownNpc.SKYE
							: null;
				}
				if (npc === null)
				{
					await Typewriter.Type("Nobody here to ask. Lamp sees "
							+ "everything from street level; Mousey knows the cat.",
							Style.WARNING);
				} else
				{
					let clue: string | null = Quests.catClueFromNpc(this.town(),
							this.character, npc.name, tile.id);
					await Typewriter.Type(clue !== null ? clue
							: npc.name + " has no missing cat to report. Major, "
								+ "in the alley, is accounted for and smug about it.",
							Style.NPC);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}

			// Movement: walk/go/move <dir>, a bare direction, or
			// back/go back/return/leave for the way you came.
			// (Service menus keep their own leave/back = exit menu;
			// this is free exploration only.)
			let goBack: boolean = choice === "back" || choice === "go back"
					|| choice === "walk back" || choice === "return"
					|| choice === "leave";
			let move: Direction | null = goBack ? enteredFrom
					: this.parseDirection(choice);
			if (goBack && move === null)
			{
				await Typewriter.Type("There's no way back from here -- this is "
						+ "where you started. Walk a direction first.",
						Style.WARNING);
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}
			if (move !== null)
			{
				let next: TownMap.Tile | null = (TownMap.exits(tile).get(move) ?? null);
				if (next !== null && !this.town().canEnterTile(next.id))
				{
					await Typewriter.Type(this.town().enterRefusal(next.id), Style.WARNING);
				} else if (next === null)
				{
					await Typewriter.Type("You can't go " + move.label + " from here.", Style.WARNING);
				} else
				{
					this.character.townTile = next.id;
					enteredFrom = move.opposite();
					// Lamp drifts as you do; animals too, and
					// time passing rotates the guest eventually.
					this.town().wanderLamp();
					this.town().tickAnimals();
					await this.saveCharacter();
					await this.town().save();
				}
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			if (choice === "look" || choice === "look around" || choice === "l")
			{
				if (!this.character.lookedTiles.includes(tile.id))
				{
					this.character.lookedTiles.push(tile.id);
					await this.saveCharacter();
				}
				this.io.clearScreen();
				await this.describeTile(tile, enteredFrom, true);
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			let examineTarget: string | null = this.examineArgument(choice);
			if (examineTarget !== null)
			{
				await this.examineTown(tile, examineTarget);
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			if (choice.startsWith("read ")
					&& choice !== "read notice board"
					&& choice !== "read gravestones")
			{
				// Typed "read trees/flowers/..." reads the scenery itself:
				// examine-flavor, never the generic command hint.
				await this.examineTown(tile,
					choice.substring("read ".length).replace(/^the /, "").trim());
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			if (choice === "lay on hands" || choice.startsWith("lay on hands "))
			{
				await this.layOnHandsTown(choice.substring("lay on hands".length).trim());
				await this.saveCharacter();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}

			if (choice === "recover" || choice === "arcane recovery")
			{
				let recovered: number = this.character.arcaneRecovery();
				await Typewriter.Type(recovered < 0
						? "Arcane Recovery is a Wizard feature, once per long rest."
						: recovered === 0 ? "No spent slots to recover."
								: "Arcane Recovery: " + recovered + " slot(s) restored from your spellbook.",
						Style.XP);
				await this.saveCharacter();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}

			if (choice === "recharge" || choice.startsWith("recharge "))
			{
				await this.rechargeTown(choice.substring(8).trim());
				await this.saveCharacter();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}

			if (choice.startsWith("discard ") || choice.startsWith("drop "))
			{
				await this.discardItem(choice.replace(/^(discard|drop) /, ""));
				await this.saveCharacter();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}

			if (choice.startsWith("equip ") || choice.startsWith("unequip "))
			{
				await this.equipDirect(choice);
				await this.saveCharacter();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}

			// Unlisted steal/attack, only on the NPC's own tile.
			if (await this.handleTownNpcCommand(choice, tile))
			{
				if (this.character.health.current < 1)
				{
					return; // Died in town; permadeath already handled.
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			if (choice === "take" || choice.startsWith("take "))
			{
				await this.takeFromLootPool(tile, choice.substring(4).trim());
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}

			if (choice === "map")
			{
				this.io.clearScreen();
				// Explicit request shows the map even while show_map
				// is off: emit it once; the next scene re-emits per
				// the setting.
				this.io.setMap?.(MapView.town(this.town().name,
					this.character.visitedTiles, this.character.townTile));
				await Typewriter.TypeInstant(MapView.ascii(MapView.town(
					this.town().name, this.character.visitedTiles,
					this.character.townTile)), Style.EXIT);
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}
			let ask = Dialogue.parseAsk(choice, TownConversation.npcNames());
			if (ask !== null)
			{
				let service: string | null = await this.askTown(tile, ask);
				if (service !== null)
				{
					await this.openTownService(service, tile);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (Game.isTalkCommand(choice) && choice !== "talk")
			{
				let service: string | null = await this.talkByName(tile,
						Game.talkTarget(choice), null, "", "");
				if (service !== null)
				{
					await this.openTownService(service, tile);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice === "lamp")
			{
				if (this.town().lampHere(tile.id))
				{
					let service: string | null = await this.talkToNpc(TownNpc.LAMP);
					if (service !== null)
					{
						await this.openTownService(service, tile);
					}
				} else
				{
					await Typewriter.Type("Lamp isn't here. He wanders -- try the inn, "
							+ "the square, the alley, the well.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			// Bank service shortcuts work right on Elior's tile, the
			// same commands as inside the bank menu (tap buttons).
			if (choice === "open account" || choice === "account"
					|| choice.startsWith("deposit") || choice.startsWith("withdraw")
					|| choice.startsWith("convert") || choice.startsWith("break "))
			{
				if (tile.npc === TownNpc.ELIOR && this.town().alive(TownNpc.ELIOR))
				{
					if (choice.startsWith("deposit"))
					{
						await this.bankDeposit(choice.substring("deposit".length).trim());
					} else if (choice.startsWith("withdraw"))
					{
						await this.bankWithdraw(choice.substring("withdraw".length).trim());
					} else if (choice.startsWith("convert")
							|| choice.startsWith("break "))
					{
						await this.bankConvert(choice);
					} else
					{
						await this.openBankAccount();
					}
				} else
				{
					await Typewriter.Type("Elior's bank is in town -- check the map. "
							+ "Walk there first.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice.startsWith("store ") || choice.startsWith("retrieve "))
			{
				await Typewriter.Type(tile === TownMap.INN
						? "Storage is upstairs in your room -- 'enter room' first."
						: "Storage is in your room at Erika's inn. "
								+ "Walk there and 'enter room'.", Style.WARNING);
				if (!await this.pauseAndClear())
				{
					await this.saveCharacter();
					return;
				}
				continue;
			}
			if (choice === "give coin" || choice === "give lamp coin"
					|| choice === "give lamp a coin" || choice === "coin")
			{
				await this.giveLampCoin(tile);
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}

			if (choice.startsWith("use ") || choice.startsWith("eat")
					|| choice.startsWith("drink "))
			{
				let wanted: string = choice.replace(/^(use|eat|drink)\s+/, "")
						.replace(/^the /, "").trim();
				await this.useTownItem(wanted);
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (await this.handleQuestCommand(choice, tile))
			{
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			// 0.6.0 direct commands: retrain / market trade / enchant /
			// charm donation, typed parity with the service screens.
			if (choice === "retrain" || choice === "wickhin"
					|| choice.startsWith("change class")
					|| choice.startsWith("retrain to ")
					|| choice === "shuffle abilities"
					|| choice === "shuffle" || choice === "shuffle stats")
			{
				if (tile.id === "retrain-shop"
						&& this.town().wickhinServicesAvailable())
				{
					if (choice.startsWith("change class")
							|| choice.startsWith("retrain to "))
					{
						const wanted = choice.replace(/^(change class( to)?|retrain to)\s*/, "").trim();
						await Typewriter.Type(wanted === ""
							? "\"Change to which class, " + this.character.name + "? "
								+ Town.retrainableClasses().join(", ") + ".\""
							: this.town().retrainClass(this.character, wanted), Style.ITEM);
					} else if (choice.startsWith("shuffle"))
					{
						await Typewriter.Type(this.town().shuffleAbilities(this.character), Style.ITEM);
					} else
					{
						await this.retrainScreen();
					}
				} else if (!this.town().wickhinServicesAvailable()
						&& !this.town().featuresUpdated)
				{
					await Typewriter.Type("There is no retraining shop in town yet. "
							+ "(Main menu: 'update town features' adds Wickhin's shop.)", Style.WARNING);
				} else
				{
					await Typewriter.Type("Wickhin's retraining shop is in town -- check "
							+ "the map. Walk there first.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}
			if ((choice.startsWith("buy ") || choice.startsWith("sell "))
					&& tile.id === "market")
			{
				if (this.town().marketDuoPresent())
				{
					await this.marketTrade(choice);
				} else
				{
					await Typewriter.Type("The stalls are shuttered. Lawrence and Holo "
							+ "come every couple of days -- try tomorrow. Rose, across "
							+ "town, would want you to know her shop is open.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}
			if (choice === "enchant" || choice.startsWith("enchant "))
			{
				if (tile.npc === TownNpc.ALI && this.town().alive(TownNpc.ALI))
				{
					await this.enchantWithAli(choice.substring("enchant".length).trim());
				} else
				{
					await Typewriter.Type("Ali enchants weapons at her spell shop -- "
							+ "check the map. Walk there first.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}
			if (choice === "donate for charm" || choice === "buy charm"
					|| choice === "second-chance charm"
					|| choice === "donate 100 gp for charm")
			{
				if (tile.npc === TownNpc.MOUSEY && this.town().alive(TownNpc.MOUSEY))
				{
					await Typewriter.Type(this.town().donateForCharm(this.character), Style.HEALING);
				} else
				{
					await Typewriter.Type("Mousey's church is in town -- check the map. "
							+ "The Second-Chance Charm blessing is hers to give, once "
							+ "per character, for a 100 gp donation.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear()) { return; }
				continue;
			}
			if (choice === "buyback" || choice === "skye"
					|| choice === "blanket" || choice.startsWith("buy "))
			{
				if (tile.id === "gate")
				{
					if (choice.startsWith("buy "))
					{
						await this.buyFromSkye(choice.substring(4).replace(/^the /, "").trim());
					} else
					{
						await this.skyeScreen();
					}
				} else
				{
					await Typewriter.Type("Skye's blanket is at the town gate, by the dungeon "
							+ "stairs. Walk there first.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice === "donate" || choice.startsWith("donate "))
			{
				if (tile.npc === TownNpc.MOUSEY && this.town().alive(TownNpc.MOUSEY))
				{
					await this.donateAtChurch(choice.substring("donate".length).trim());
				} else
				{
					await Typewriter.Type("Donations go in Mousey's box at the church, east "
							+ "of the market. Walk there first.", Style.WARNING);
				}
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}
			if (choice === "tip" || choice.startsWith("tip "))
			{
				await this.tipNpc(tile, choice.substring(3).trim());
				await this.saveCharacter();
				await this.town().save();
				if (!await this.pauseAndClear())
				{
					return;
				}
				continue;
			}

			switch (choice)
			{
			case "shop":
			case "merchant":
			case "rose":
			case "buy":
			case "sell":
				if (this.town().marketDuoHere(tile.id) && choice !== "rose")
				{
					await this.marketScreen();
				} else if (tile.npc === TownNpc.ROSE)
				{
					await this.merchantScreen();
				} else
				{
					await Typewriter.Type("Rose's shop is in town -- check the map. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "forge":
			case "blacksmith":
			case "ben":
			case "refine":
				if (tile.npc === TownNpc.BEN)
				{
					await this.forgeScreen();
				} else
				{
					await Typewriter.Type("Ben's forge is in town -- check the map. "
						+ "Walk there first.", Style.WARNING);
				}
				break;
			case "retrain":
			case "wickhin":
				if (tile.id === "retrain-shop"
						&& this.town().wickhinServicesAvailable())
				{
					await this.retrainScreen();
				} else
				{
					await Typewriter.Type(this.town().featuresUpdated
							? "Wickhin's retraining shop is in town -- check the map. Walk there first."
							: "There is no retraining shop in town yet. (Main menu: 'update town features' adds it.)",
							Style.WARNING);
				}
				break;
			case "market":
			case "lawrence":
			case "holo":
				if (tile.id === "market")
				{
					await this.marketScreen();
				} else
				{
					await Typewriter.Type("The market stalls are in town -- check the map. "
							+ "Lawrence and Holo open them every couple of days.", Style.WARNING);
				}
				break;
			case "bank":
			case "banker":
			case "elior":
				if (tile.npc === TownNpc.ELIOR)
				{
					await this.bankScreen();
				} else
				{
					await Typewriter.Type("Elior's bank is in town -- check the map. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "inn":
			case "innkeeper":
			case "erika":
				if (tile === TownMap.INN)
				{
					await this.innScreen();
				} else
				{
					await Typewriter.Type("Erika's inn is in town -- check the map. "
							+ "Walk there first.", Style.WARNING);
				}
				break;
			case "room":
			case "enter room":
			case "enter inn room":
			case "upstairs":
			case "go upstairs":
				if (tile === TownMap.INN)
				{
					if (await this.enterInnRoom())
					{
						enteredFrom = Direction.SOUTH;
					}
				} else
				{
					await Typewriter.Type("Your room is upstairs at Erika's inn, "
							+ "northeast. Walk there first.", Style.WARNING);
				}
				break;
			case "spells":
			case "spell shop":
			case "ali":
			case "learn":
				if (tile.npc === TownNpc.ALI)
				{
					await this.spellShopScreen();
				} else
				{
					await Typewriter.Type("Ali's spell shop is in town -- check the map. Walk there first.",
							Style.WARNING);
				}
				break;
			case "church":
			case "mousey":
			case "heal":
			case "healing":
				if (tile.npc === TownNpc.MOUSEY)
				{
					await this.churchScreen();
				} else
				{
					await Typewriter.Type("The church is in town, and Mousey "
							+ "does the healing there. Walk there first.", Style.WARNING);
				}
				break;
			case "rest":
			case "long rest":
				if (tile === TownMap.INN)
				{
					await this.restAtInn();
				} else
				{
					await Typewriter.Type("Resting needs Erika's inn room.",
							Style.WARNING);
				}
				break;
			case "talk":
				if (this.town().marketDuoHere(tile.id))
				{
					const duo = this.town().alive(TownNpc.LAWRENCE)
						? TownNpc.LAWRENCE : TownNpc.HOLO;
					let service: string | null = await this.talkToNpc(duo);
					if (service !== null)
					{
						await this.openTownService(service, tile);
					}
				} else if (this.town().skyeHere(tile.id) && !this.town().lampHere(tile.id))
				{
					let service: string | null = await this.talkToNpc(TownNpc.SKYE);
					if (service !== null)
					{
						await this.openTownService(service, tile);
					}
				} else if (tile.npc !== null && this.town().alive(tile.npc))
				{
					let service: string | null = await this.talkToNpc(tile.npc);
					if (service !== null)
					{
						await this.openTownService(service, tile);
					}
				} else if (this.town().lampHere(tile.id))
				{
					let service: string | null = await this.talkToNpc(TownNpc.LAMP);
					if (service !== null)
					{
						await this.openTownService(service, tile);
					}
				} else if (tile.npc !== null)
				{
					await Typewriter.Type(TownDialogue.line(tile.npc,
							TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name),
							Style.NPC);
				} else
				{
					await Typewriter.Type("No one here to talk to.", Style.WARNING);
				}
				break;
			case "examine":
			case "sheet":
				if (this.town().marketDuoHere(tile.id))
				{
					await this.printNpcSheet(this.town().alive(TownNpc.LAWRENCE)
						? TownNpc.LAWRENCE : TownNpc.HOLO);
				} else if (this.town().skyeHere(tile.id) && !this.town().lampHere(tile.id))
				{
					await this.printNpcSheet(TownNpc.SKYE);
				} else if (tile.npc !== null && this.town().alive(tile.npc))
				{
					await this.printNpcSheet(tile.npc);
				} else if (this.town().lampHere(tile.id))
				{
					await this.printNpcSheet(TownNpc.LAMP);
				} else if (tile.npc !== null)
				{
					await Typewriter.Type(TownDialogue.line(tile.npc,
							TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name),
							Style.NPC);
				} else
				{
					await Typewriter.Type("No one here to look over.", Style.WARNING);
				}
				break;
			case "read":
			case "read notice board":
			case "notice board":
			case "board":
				if ("notice board" === tile.feature)
				{
					await this.readNoticeBoard(tile);
				} else
				{
					await Typewriter.Type("Nothing to read here.", Style.WARNING);
				}
				break;
			case "drink":
			case "well":
				if ("well" === tile.feature)
				{
					await Typewriter.Type("Cold, clean water. It tastes faintly of copper and "
							+ "other people's wishes.");
				} else
				{
					await Typewriter.Type("Nothing to drink here.", Style.WARNING);
				}
				break;
			case "read gravestones":
			case "gravestones":
			case "graves":
				if ("gravestones" === tile.feature)
				{
					await this.readGravestones();
				} else
				{
					await Typewriter.Type("No gravestones here.", Style.WARNING);
				}
				break;
			case "market stalls":
			case "stalls":
			case "browse":
				if ("market stalls" === tile.feature)
				{
					if (this.town().marketDuoPresent())
					{
						await this.marketScreen();
					} else
					{
						await Typewriter.Type("Shuttered stalls and empty crates. Lawrence "
								+ "and Holo come every couple of days -- try tomorrow. Rose, "
								+ "across town, would want you to know her shop is open.");
					}
				} else
				{
					await Typewriter.Type("No stalls here.", Style.WARNING);
				}
				break;
			case "equip":
			case "gear":
				await this.equipScreen();
				break;
			case "inventory":
			case "inv":
			case "i":
				this.io.clearScreen();
				await Exploration.printInventory(this.character);
				break;
			case "character":
			case "stats":
				this.io.clearScreen();
				await Exploration.printCharacter(this.character);
				break;
			case "dungeon":
			case "enter":
			case "enter dungeon":
			case "delve":
				if (!tile.dungeonEntrance)
				{
					await Typewriter.Type("The dungeon entrance is at the town gate, "
							+ "south end of town. Walk there first.", Style.WARNING);
					break;
				}
				if (!await this.enterDungeon())
				{
					return;
				}
				enteredFrom = null;
				break;
			case "save":
			case "save and quit":
			case "quit":
			case "exit":
				await this.saveCharacter();
				await this.town().save();
				await Typewriter.Type("Saved. See you next time, " + this.character.name + ".");
				// Farewell stays readable before the title clears it.
				await this.pauseAndClear();
				return;
			case "help":
				this.io.clearScreen();
				await Typewriter.Type("Walk with walk/go/north/south/east/west (or n/s/e/w); "
						+ "back (or leave) returns the way you came. "
						+ "Shops and services are dealt around town each founding -- the map knows where. Dungeon: the gate. Woods: the woods edge. Mayor Liefling: the mayor's hall. "
						+ "HP does not refill by leaving -- Mousey heals for a sum; inn rest "
						+ "restores slots/pool, not HP. 'enter room' at the inn goes "
						+ "upstairs to your storage; 'talk' opens a conversation "
						+ "('ask Rose about dungeon' jumps to a topic); three boards post "
						+ "different quests -- dungeon at the gate, woods at the woods edge, "
						+ "civic at the mayor's hall ('read notice board', 'accept 1', 'quests', "
						+ "'turn in <quest>'; three active across all boards); "
						+ "Skye at the gate buys back what the dead carried ('buyback'); "
						+ "Wickhin retrains class/abilities for a couple of gold, health "
						+ "untouched ('retrain'); Lawrence & Holo open the market stalls "
						+ "every couple of days, cheap ('market'); Ali enchants weapons "
						+ "('enchant <weapon> fire'); Mousey's 100 gp charm blessing is "
						+ "once per character ('donate for charm'); "
						+ "'map' shows discovered places "
						+ "('map off' swaps it for your paper sheet). 'climb up' at the shop/inn/bank/"
						+ "spell shop/market reaches the rooftop ('search' there, "
						+ "'climb down' back; the church roof is too steep). "
						+ "Town animals rotate as owners reclaim escapees -- "
						+ "'pet <name>' when you meet one; Major the alley cat "
						+ "is a regular, never the lost cat.",
						Style.COMMAND);
				await Typewriter.Type(Proficiencies
						.describe(this.character.className())
						+ " (5e rules. A Paladin outside Lawful Good/Neutral is a "
						+ "Fallen Paladin.)", Style.COMMAND);
				break;
			default:
				await Typewriter.Type("Try: walk north, look around, talk, shop/bank/inn on "
						+ "their tiles, equip, inventory, character, help, save and quit.",
						Style.WARNING);
				break;
			}
			// Lamp drifts while you act, too.
			this.town().wanderLamp();
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				await this.saveCharacter();
				return;
			}
		}
	}

	private scaledSheetText(npc: TownNpc): string {
		const base = npc.toSheet();
		return base.scaledForPlayer(this.character.level).sheet(
			base.scaledCurrentHp(this.town().state(npc).currentHp, this.character.level),
			this.town().opinion(npc));
	}
	private cookingState(): Cooking.CookingState {
		return { version: 1 as const, knownRecipes: this.character.knownRecipes, buff: this.character.dishBuff };
	}
	private storeCooking(state: Cooking.CookingState): void {
		this.character.knownRecipes = state.knownRecipes;
		this.character.dishBuff = state.buff;
	}

	private async mayorCommand(choice: string, tile: TownMap.Tile): Promise<boolean> {
		if (!this.town().mayorServicesAvailable()) {
			await Typewriter.Type("Mayor Liefling's hall isn't part of this town yet. (Main menu: 'update town features' for old saves.)", Style.WARNING);
			return true;
		}
		if (tile.id !== "mayor-hall") {
			await Typewriter.Type("Mayor Liefling holds court at the mayor's hall. Walk there first.", Style.WARNING);
			return true;
		}
		if (choice === "buy house") {
			await Typewriter.Type(this.town().buyHouse(this.character), Style.NPC);
		} else if (choice.startsWith("upgrade ")) {
			await Typewriter.Type(this.town().buyHomeUpgrade(this.character, choice.substring(8).trim()), Style.NPC);
		} else if (choice === "move town") {
			await Typewriter.Type("Move " + this.town().name + "? Free, same name. Layout and descriptions reroll; NPC memory, stock, bank, storage, graveyard, and home are preserved. Type 'yes move town' to confirm.", Style.NPC);
			this.setActions(["yes move town", "cancel"]);
			const confirm = await this.readLine();
			if (confirm !== null && confirm.trim().toLowerCase().startsWith("yes")) {
				await Typewriter.Type(this.town().moveTown(), Style.NPC);
				this.character.townTile = "mayor-hall";
				this.character.visitedTiles = ["mayor-hall"];
				this.character.lookedTiles = [];
			} else {
				await Typewriter.Type("The town stays where it is. Liefling shrugs, unbothered either way.");
			}
		} else {
			await Typewriter.Type("Mayor Liefling, " + this.town().mayorProfile.race + " " + this.town().mayorProfile.characterClass + ", looks up from a map that is mostly doodles. 'House, upgrades, or a whole new layout for " + this.town().name + " -- same name, free move, everything that matters travels.'", Style.NPC);
			const rows = this.town().mayorServiceRows();
			this.setClickable("Mayor Liefling", rows.map((r) => ({ label: r.label, command: r.command })));
			this.io.setContextChoices?.([
				{ kind: "npc", label: TownNpc.LIEFLING.fullName(), command: "talk",
					detail: Town.opinionLabel(this.town().opinion(TownNpc.LIEFLING)) },
				...this.questBoardChoices(tile),
				{ kind: "quest", label: "Quest log", command: "quests",
					detail: this.town().activeQuests.length + " active" },
			]);
			this.setActions(rows.map((r) => r.command).concat(["talk", "back"]));
			await this.printActionOptions("[" + rows.map((r) => r.command).join(" / ") + " / talk]");
			const input = await this.readLine();
			if (input === null) return false;
			const next = input.trim().toLowerCase();
			if (next !== "back" && next !== "cancel" && next !== "") {
				if (await this.handleQuestCommand(next, tile)) {
					// Civic board / journal / turn-in at Liefling's desk.
				} else if (next === "talk") {
					const service = await this.talkToNpc(TownNpc.LIEFLING);
					if (service !== null) await this.openTownService(service, tile);
				} else {
					return await this.mayorCommand(next, tile);
				}
			}
		}
		await this.saveCharacter(); await this.town().save();
		return true;
	}

	private async homeCommand(choice: string, tile: TownMap.Tile): Promise<boolean> {
		if (choice === "rest" || choice === "sleep") {
			const rested = this.town().restAtHome(this.character);
			await Typewriter.Type(rested.text, Style.HEALING);
			if (rested.ok) { const cs = this.cookingState(); Cooking.clearBuff(cs); this.storeCooking(cs); }
		} else if (choice.startsWith("plant")) {
			const crop = choice.substring(5).trim();
			if (crop === "") {
				await Typewriter.Type("Plant what? berries, grain, herbs (garden); apples, pears (orchard). Planting and harvest are free.", Style.COMMAND);
				this.setActions(["plant berries", "plant grain", "plant herbs", "plant apples", "plant pears", "back"]);
				const input = await this.readLine();
				if (input === null) return false;
				return await this.homeCommand(input.trim().toLowerCase(), tile);
			}
			await Typewriter.Type(this.town().plantCrop(crop), Style.ITEM);
		} else if (choice.startsWith("harvest")) {
			await Typewriter.Type(this.town().harvestCrops(this.character, choice.substring(7).trim()), Style.ITEM);
		} else if (choice.startsWith("store ")) {
			await Typewriter.Type(this.town().homeStore(this.character, choice.substring(6).trim()), Style.ITEM);
		} else if (choice.startsWith("take ")) {
			await Typewriter.Type(this.town().homeTake(this.character, choice.substring(5).trim()), Style.ITEM);
		}
		await this.saveCharacter(); await this.town().save();
		return true;
	}

	private async cookingCommand(choice: string, tile: TownMap.Tile): Promise<boolean> {
		const hearth: Cooking.Hearth = tile.id === "inn" ? "inn"
			: tile.id === "home-interior" && this.town().homeCanCook() ? "home" : null;
		const state = this.cookingState();
		if (choice.startsWith("learn recipe")) {
			const wanted = choice.substring("learn recipe".length).trim();
			const recipe = Cooking.matchRecipe(wanted);
			if (recipe === null) {
				await Typewriter.Type("Learn which recipe? " + Cooking.RECIPES.map((r) => r.dish).join(", ") + ".", Style.WARNING);
			} else if (recipe.priceCopper == null || recipe.priceCopper <= 0) {
				await Typewriter.Type(recipe.dish + " isn't sold. " + (recipe.teacher ? recipe.teacher + " teaches it -- ask about cooking." : "Find a recipe card."), Style.NPC);
			} else {
				const price = Math.round(recipe.priceCopper * this.town().priceMultiplier(TownNpc.ROSE));
				if (this.character.inventory.coins().totalCopper() < price) {
					await Typewriter.Type("That recipe knowledge costs " + Money.describeCopper(price) + ".", Style.WARNING);
				} else {
					Coins.pay(this.character.inventory.coins(), this.town().roseTill, price);
					await Typewriter.Type(Cooking.learnRecipe(state, recipe.id, "Rose writes it down in a hand like a fence.").message, Style.ITEM);
				}
			}
			this.storeCooking(state);
			await this.saveCharacter(); await this.town().save();
			return true;
		}
		if (choice === "recipes" || choice === "cook") {
			for (const line of Cooking.journalLines(state)) await Typewriter.Type(line, Style.COMMAND);
			const rows = Cooking.recipeRows(this.character, state, hearth);
			this.setClickable("Recipes" + (hearth === null ? " (need inn/home hearth)" : ""), rows.map((r) => ({ label: r.dish, command: r.command, detail: r.detail, disabled: !r.canCookNow })));
			this.setActions(rows.filter((r) => r.canCookNow).map((r) => r.command).concat(["back"]));
			const input = await this.readLine();
			if (input === null) return false;
			const next = input.trim().toLowerCase();
			if (next.startsWith("cook ")) return await this.cookingCommand(next, tile);
			return true;
		}
		const recipe = Cooking.matchRecipe(choice.substring(4).trim());
		if (recipe === null) {
			await Typewriter.Type("Cook what? 'recipes' lists what you know.", Style.WARNING);
		} else {
			await Typewriter.Type(Cooking.cook(this.character, state, recipe.id, hearth).message, Style.ITEM);
			this.storeCooking(state);
		}
		await this.saveCharacter(); await this.town().save();
		return true;
	}

	private async enterWoods(): Promise<boolean> {
		const woods = Woods.generate();
		// Dropped things persist a full day even though the woods
		// rearrange: re-seed live discards onto matching tiles.
		Woods.seedDropped(woods, this.town().liveWoodsDropped());
		await Typewriter.Type("You step past the last fence and the trees close politely behind you. The woods are enchanted: different every visit, and 'leave woods' works from anywhere.", Style.EXIT);
		while (true) {
			this.io.clearScreen();
			await Typewriter.Type(await narrate({key:"woods|"+Woods.currentTile(woods).x+","+Woods.currentTile(woods).y+"|entry|"+this.town().clock.sceneKey(),place:"the enchanted woods",kind:"woods tile",canned:Woods.describeTile(woods, undefined, this.character)+" "+this.town().clock.weatherLine()+" "+this.town().clock.seasonLine(),exits:Woods.exits(woods).map(d=>d.label),present:[],items:[],time:this.town().clock.phase(),calendar:this.town().clock.dateLabel(),season:this.town().clock.season(),weather:this.town().clock.weather()}), Style.EXIT);
			this.setActions(Woods.actions(woods, this.character));
			this.emitTimeOfDay(true);
			this.io.setContextChoices?.(Woods.examinables(woods, this.character).map(t => ({
				kind: "examinable", label: t.name(),
				command: "examine " + t.name().toLowerCase() })));
			this.io.setMap?.(Settings.showMap ? Woods.mapState(woods, this.town().name + " Woods") as never : null);
			this.io.setCharacterSnapshot?.(this.characterSnapshot());
			const input = await this.readLine();
			if (input === null) { await this.saveCharacter(); return false; }
			const choice = input.trim().toLowerCase();
			if (choice === "leave woods" || choice === "leave" || choice === "back" || choice === "exit") {
				await Typewriter.Type(Woods.leaveSummary(woods), Style.EXIT);
				this.character.townTile = "woods-edge";
				await this.saveCharacter(); await this.town().save();
				return true;
			}
			const dir = Direction.parse(choice.replace(/^(walk|go|move) /, ""));
			if (dir !== null && ["north","south","east","west","n","s","e","w"].includes(choice.replace(/^(walk|go|move) /, ""))) {
				const moved = Woods.move(woods, dir);
				for (const m of moved.messages) await Typewriter.Type(m, Style.NPC);
				const cs = this.cookingState(); const fade = Cooking.tickBuff(cs); this.storeCooking(cs);
				if (fade) await Typewriter.Type(fade, Style.ITEM);
				if (moved.encounter !== null) {
					if (!await this.woodsCombat(woods, moved.encounter)) return this.character.health.current >= 1;
				}
			} else if (choice === "forage") {
				await Typewriter.Type(Woods.forage(woods, this.character).message, Style.ITEM);
			} else if (choice === "search") {
				await Typewriter.Type(Woods.search(woods, this.character).message, Style.ITEM);
			} else if (choice.startsWith("take ")) {
				const wantedTake = choice.substring(5).replace(/^the /, "").trim();
				const tileNow = Woods.currentTile(woods);
				const dropMatch = Items.matchIn(tileNow.droppedItems
					.map((d) => DroppedItems.toItem(d))
					.filter((item): item is Item => item !== null), wantedTake);
				if (dropMatch.item !== null) {
					const at = tileNow.droppedItems.findIndex(
						(d) => d.name === dropMatch.item?.name);
					const dropped = tileNow.droppedItems[at];
					const item = DroppedItems.toItem(dropped) as Item;
					if (Gear.isRevive(item) && this.character.carriesRevive()) {
						await Typewriter.Type("One charm to a soul -- the "
							+ item.name + " stays in the leaf litter.", Style.WARNING);
					} else {
						tileNow.droppedItems.splice(at, 1);
						const stored = this.town().woodsDropped.findIndex(
							(entry) => entry.dropped === dropped);
						if (stored >= 0) this.town().woodsDropped.splice(stored, 1);
						this.character.inventory.items.push(item);
						await Typewriter.Type("Taken: " + Gear.displayName(item), Style.ITEM);
					}
				} else {
					await Typewriter.Type(Woods.takeLoot(woods, this.character).message, Style.ITEM);
				}
			} else if (choice === "hunt" || choice.startsWith("hunt ")) {
				const result = Woods.huntHere(woods, this.character, Woods.currentTile(woods).animalId != null ? await playerRoll(this.io, "Hunt", "d20") : undefined);
				await Typewriter.Type(result.message, Style.ITEM);
				if (result.outcome === "combat" && result.enemy != null) {
					const outcome = await new Combat(this.io, this.character).Encounter(result.enemy);
					if (outcome === Combat.Outcome.VICTORY) {
						Woods.onAnimalDefeated(woods);
						const target = Woods.slayQuestTarget(result.enemy);
						if (target !== null) await this.printQuestMessages(Quests.event(this.town(), this.character, "SLAY", target, 1));
					} else if (outcome === Combat.Outcome.FLED) {
						await Typewriter.Type(Woods.onAnimalEscaped(woods), Style.WARNING);
					} else if (outcome === Combat.Outcome.DEFEAT) {
						this.character.deathCause = result.enemy.name + ", in the woods";
						const revived = await this.permadeath(" was killed by " + result.enemy.name + " in the woods.");
						return revived;
					}
				}
			} else if (choice === "look" || choice === "look around" || choice === "l") {
				await Typewriter.Type(await narrate({key:"woods|"+Woods.currentTile(woods).x+","+Woods.currentTile(woods).y+"|look|"+this.town().clock.sceneKey(),place:"the enchanted woods",kind:"woods look",canned:Woods.look(woods, this.character)+" "+this.town().clock.weatherLine()+" "+this.town().clock.seasonLine(),exits:Woods.exits(woods).map(d=>d.label),present:[],items:[],time:this.town().clock.phase(),calendar:this.town().clock.dateLabel(),season:this.town().clock.season(),weather:this.town().clock.weather(),full:true}), Style.EXIT);
			} else if (choice === "fish" || choice.startsWith("fish ")
					|| choice === "use fishing tackle" || choice === "use improvised fishing rod"
					|| choice.startsWith("use fishing tackle on ")
					|| choice.startsWith("use improvised fishing rod on ")) {
				const fishTile = Woods.currentTile(woods);
				const fishRoll = (fishTile.kind === "stream" || fishTile.kind === "pond") && fishTile.waterDepth > 0 && fishTile.fishStock > 0
					? await playerRoll(this.io, "Fishing", "d20") : undefined;
				await Typewriter.Type(Woods.fish(woods, this.character, fishRoll).message, Style.ITEM);
				const cs2 = this.cookingState(); const fade2 = Cooking.tickBuff(cs2); this.storeCooking(cs2);
				if (fade2) await Typewriter.Type(fade2, Style.ITEM);
			} else if (choice === "recharge" || choice.startsWith("recharge ")) {
				await this.rechargeTown(choice.substring(8).trim());
			} else if (choice.startsWith("discard ") || choice.startsWith("drop ")) {
				await this.discardItem(choice.replace(/^(discard|drop) /, ""), woods);
			} else if (this.examineArgument(choice) !== null) {
				const query = this.examineArgument(choice)!;
				if (["stones","puzzle","chest","standing stones"].includes(query)) {
					await Typewriter.Type(Woods.examinePuzzle(woods), Style.NPC);
				} else {
					const text = Woods.examine(woods, query, this.character);
					await Typewriter.Type(text ?? ("You don't see \"" + query + "\" here. Try 'look around'."), Style.EXIT);
				}
			} else if (choice.startsWith("eat ") || choice.startsWith("use ")) {
				await this.useTownItem(choice.replace(/^(eat|use) /, ""));
			} else if (choice === "map") {
				await Typewriter.Type(Woods.asciiMap(woods), Style.COMMAND);
			} else if (choice === "inventory" || choice === "inv") {
				await Exploration.printInventory(this.character);
			} else if (choice === "character" || choice === "stats") {
				await Exploration.printCharacter(this.character);
			} else if (Woods.currentTile(woods).puzzle) {
				const puzzle = Woods.attemptPuzzle(woods, this.character, choice);
				await Typewriter.Type(puzzle.message, Style.NPC);
			} else {
				await Typewriter.Type("Try: a direction, look around, examine <thing>, forage, search, fish, hunt, leave woods.", Style.WARNING);
			}
			await this.saveCharacter(); await this.town().save();
			if (!await this.pauseAndClear()) { await this.saveCharacter(); return false; }
		}
	}

	private async woodsCombat(woods: Woods.WoodsState, encounter: "kobold" | "prowler"): Promise<boolean> {
		const enemy = Woods.encounterEnemy(woods, encounter);
		if (enemy === null) return true;
		const outcome = await new Combat(this.io, this.character).Encounter(enemy);
		if (outcome === Combat.Outcome.VICTORY) {
			const target = Woods.slayQuestTarget(enemy);
			if (target !== null) await this.printQuestMessages(Quests.event(this.town(), this.character, "SLAY", target, 1));
			if (encounter === "kobold") await Typewriter.Type(Woods.onKoboldDefeated(woods), Style.NPC);
			else Woods.onProwlerDefeated(woods);
		} else if (outcome === Combat.Outcome.FLED) {
			await Typewriter.Type(encounter === "kobold" ? Woods.onKoboldEscaped(woods) : Woods.onProwlerEscaped(woods), Style.WARNING);
		} else if (outcome === Combat.Outcome.DEFEAT) {
			this.character.deathCause = enemy.name + ", in the woods";
			const revived = await this.permadeath(" was killed by " + enemy.name + " in the woods.");
			if (!revived) {
				// Truly dead: do not re-save the deleted character.
				await this.town().save();
				return false;
			}
			// Charm revived them at the gate; leave the woods.
			await this.saveCharacter(); await this.town().save();
			return false;
		}
		await this.saveCharacter(); await this.town().save();
		return true;
	}

	private parseDirection(choice: string): Direction | null {
		let text: string = choice;
		for (const verb of [ "walk ", "go ", "move ", "head " ])
		{
			if (text.startsWith(verb))
			{
				text = text.substring(verb.length).trim();
				break;
			}
		}
		switch (text)
		{
		case "north":
		case "n":
			return Direction.NORTH;
		case "south":
		case "s":
			return Direction.SOUTH;
		case "east":
		case "e":
			return Direction.EAST;
		case "west":
		case "w":
			return Direction.WEST;
		default:
			return null;
		}
	}


	/** Print quest progress/completion updates. */
	private async printQuestMessages(messages: string[]): Promise<void> {
		for (const message of messages)
		{
			await Typewriter.Type(message, Style.XP);
		}
	}

	/**
	 * Bounty-board commands, anywhere in town: 'quests'/'journal',
	 * 'accept <n/name>' at the current board, 'abandon <quest>',
	 * 'turn in <quest>' (to the giver in person; the board pays
	 * coins only when the giver is dead). True when handled.
	 */
	private async handleQuestCommand(choice: string,
			tile: TownMap.Tile): Promise<boolean> {
		if (choice === "coax" || choice === "coax cat"
				|| choice === "call cat" || choice === "pick up cat"
				|| choice === "carry cat" || choice.startsWith("coax "))
		{
			await Typewriter.Type(Quests.coaxCat(this.town(), this.character,
					tile.id, await playerRoll(this.io, "Coax the cat", "d20")), Style.NPC);
			this.town().save();
			return true;
		}
		if (choice === "board" || choice === "notice board"
				|| choice === "read board" || choice === "read notice board"
				|| choice === "dungeon board" || choice === "woods board"
				|| choice === "civic board" || choice === "read dungeon board"
				|| choice === "read woods board" || choice === "read civic board")
		{
			const boardHere = Quests.boardForTile(tile.id);
			if (boardHere === null)
			{
				await Typewriter.Type("No notice board here. Boards post work at "
						+ "the town gate (dungeon), woods edge (woods), and "
						+ "mayor's hall (civic). Walk to one first.", Style.WARNING);
			} else
			{
				await this.readNoticeBoard(tile);
			}
			return true;
		}
		if (choice === "quests" || choice === "journal"
				|| choice === "quest log" || choice === "quest")
		{
			for (const line of Quests.journalLines(this.town(), this.character))
			{
				await Typewriter.TypeInstant(line, Style.ITEM);
			}
			return true;
		}
		if (choice === "accept" || choice.startsWith("accept "))
		{
			const boardHere = Quests.boardForTile(tile.id);
			if (boardHere === null)
			{
				await Typewriter.Type("Postings are accepted at a notice board: "
						+ "dungeon work at the town gate, woods work at the "
						+ "woods edge, civic work at the mayor's hall. "
						+ "Walk to one first.", Style.WARNING);
				return true;
			}
			await Typewriter.Type(Quests.accept(this.town(), this.character,
					choice.substring("accept".length).trim(), boardHere), Style.XP);
			return true;
		}
		if (choice === "abandon" || choice.startsWith("abandon "))
		{
			await Typewriter.Type(Quests.abandon(this.town(), this.character,
					choice.substring("abandon".length).trim()), Style.WARNING);
			return true;
		}
		if (choice === "turn in" || choice.startsWith("turn in ")
				|| choice === "turnin" || choice.startsWith("turnin "))
		{
			let query: string = choice.replace(/^turn ?in\s*/, "").trim();
			let quest: Quests.Quest | null = Quests.match(this.town().activeQuests, query);
			if (quest === null && query === "")
			{
				for (const active of this.town().activeQuests)
				{
					if (active.complete() && active.acceptedBy === this.character.name
							&& this.questGiverHere(active, tile))
					{
						quest = active;
						break;
					}
				}
			}
			if (quest === null)
			{
				await Typewriter.Type(this.town().activeQuests.length === 0
						? "No active quests. Boards post work at the gate, woods edge, and mayor's hall."
						: "Turn in which quest? 'quests' lists them.", Style.WARNING);
				return true;
			}
			if (!this.questGiverHere(quest, tile))
			{
				const giver = quest.giverNpc();
				await Typewriter.Type("\"" + quest.title + "\" turns in to " + quest.giver
						+ " in person"
						+ (giver !== null && !this.town().alive(giver)
								? " -- or to the " + Quests.boardLabel(quest.board) + ", now that they are gone."
								: ". Find them first."), Style.WARNING);
				return true;
			}
			const giver = quest.giverNpc();
			let atBoard: boolean = giver === null || !this.town().alive(giver);
			await Typewriter.Type(await Quests.turnIn(this.town(), this.character, quest, atBoard),
					Style.XP);
			return true;
		}
		return false;
	}

	/** Buy one item back from Skye's blanket by name or number. */
	private async buyFromSkye(wanted: string): Promise<void> {
		if (!this.town().alive(TownNpc.SKYE))
		{
			await Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name),
					Style.NPC);
			return;
		}
		// Numbered as the grouped blanket listing shows them.
		let stock: Item[] = [];
		for (const name of this.town().skyeStockGrouped().keys())
		{
			let item: Item | null = Items.byName(name);
			if (item !== null)
			{
				stock.push(item);
			}
		}
		let item: Item | null = null;
		let match: Items.Match | null = null;
		if (/^-?\d+$/.test(wanted))
		{
			let index: number = parseInt(wanted, 10) - 1;
			if (index >= 0 && index < stock.length)
			{
				item = stock[index];
			}
		} else
		{
			match = Items.matchIn(stock, wanted);
			item = match.item;
		}
		if (item !== null)
		{
			await Typewriter.Type(this.town().buyFromSkye(this.character, item), Style.ITEM);
			await this.printQuestMessages(Quests.refreshProgress(this.town(), this.character));
		} else if (match !== null && match.ambiguous.length !== 0)
		{
			await Typewriter.Type("\"Which one, " + this.character.name + "? "
					+ Game.namesOf(match.ambiguous) + " -- buy the number.\"", Style.WARNING);
		} else
		{
			await Typewriter.Type("\"Not on the blanket, " + this.character.name
					+ ". What you see is what came back up.\"", Style.WARNING);
		}
	}

	/** Skye's blanket stall at the gate: buyback, finite stock. */
	private async skyeScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().alive(TownNpc.SKYE))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.SKYE,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name),
					Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.SKYE,
				TownDialogue.greeting(TownNpc.SKYE, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!this.town().alive(TownNpc.SKYE) || this.character.health.current < 1)
			{
				return;
			}
			await Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (this.town().skyeStock.length === 0)
			{
				await Typewriter.TypeInstant("The blanket is bare. \"One potion restocks when "
						+ "somebody delves again, " + this.character.name
						+ ". The rest restocks the sad way.\"", Style.WARNING);
			} else
			{
				if (this.town().skyeFreeCount() > 0)
				{
					await Typewriter.TypeInstant(this.town().skyeGenerosityLine(), Style.NPC);
				}
				await Typewriter.TypeInstant("On the blanket, market-priced "
						+ "(cheaper than new when in stock elsewhere; rare, quest, "
						+ "and unavailable things gouged, capped vs replacement; "
						+ "opinion-adjusted; price is each):",
						Style.TITLE);
				let listing = 0;
				for (const [name, count] of this.town().skyeStockGrouped())
				{
					let item: Item | null = Items.byName(name);
					if (item !== null)
					{
						listing++;
						const sources = this.town().skyeStockSourcesFor(item.name);
						await Typewriter.TypeInstant("  " + listing + ". " + item.name
								+ (count > 1 ? " x" + count : "") + " -- "
								+ (this.town().skyeEffectivePriceCopper(item) === 0 ? "FREE" : Money.describeCopper(this.town().skyePriceCopper(item)) + " each")
								+ (sources.length === 0 ? ""
									: " (from " + sources.join(", ") + ")"),
								Style.PRICE);
					}
				}
			}
			await this.printActionOptions("[buy <name or number> / talk / quests / leave]");
			this.setActions(["talk", "quests", "leave"]);
			let buyItems: ClickableItem[] = [];
			let purseCopper: number = this.character.inventory.coins().totalCopper();
			for (const [name, count] of this.town().skyeStockGrouped())
			{
				let item: Item | null = Items.byName(name);
				if (item !== null)
				{
					let price: number = this.town().skyeEffectivePriceCopper(item);
					const sources = this.town().skyeStockSourcesFor(item.name);
					buyItems.push({
						label: "Buy " + item.name + (count > 1 ? " x" + count : ""),
						detail: (price === 0 ? "FREE" : Money.describeCopper(price) + " each")
							+ (sources.length === 0 ? ""
								: " -- recovered from " + sources.join(", ")),
						command: "buy " + item.name.toLowerCase(),
						disabled: purseCopper < price,
						disabledReason: purseCopper < price ? "can't afford it" : undefined,
					});
				}
			}
			this.setClickable("Skye's blanket -- buyback", buyItems);
			const choices: ContextChoice[] = [{
				kind: "npc", label: TownNpc.SKYE.fullName(), command: "talk",
				detail: Town.opinionLabel(this.town().opinion(TownNpc.SKYE)),
			}];
			for (const item of buyItems) {
				choices.push({ kind: "buyback", label: item.label,
					command: item.command, detail: item.detail,
					disabled: item.disabled,
					disabledReason: item.disabledReason });
			}
			choices.push(...this.questBoardChoices(TownMap.GATE));
			choices.push({ kind: "quest", label: "Quest log", command: "quests",
				detail: this.town().activeQuests.length + " active" });
			this.io.setContextChoices?.(choices);
			this.emitTownMap();
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done"
					|| text === "exit")
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			if (await this.handleQuestCommand(text, TownMap.GATE))
			{
				// Quest log / turn-in at the blanket.
			} else if (await this.handleTownNpcCommand(text, TownMap.GATE))
			{
				// Steal/attack resolved (or combat happened).
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.SKYE, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.SKYE);
			} else if (text.startsWith("buy "))
			{
				await this.buyFromSkye(text.substring(4).replace(/^the /, "").trim());
			} else if (text === "tip" || text.startsWith("tip "))
			{
				await this.tipNpc(TownMap.GATE, text.substring(3).trim());
			} else
			{
				await Typewriter.Type("Try: buy lesser potion of healing, buy 1, talk, leave.",
						Style.WARNING);
			}
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
	}

	/** Donate exact coins at Mousey's church: quest + capped opinion. */
	private async donateAtChurch(argument: string): Promise<void> {
		let purse: Coins = this.character.inventory.coins();
		// Bare 'donate' is 5 gp (the board amount, and the button).
		let donation: Coins | null = argument === "all" ? purse.copy()
				: argument.trim() === "" ? Coins.canonical(500) : this.parseCoins(argument);
		if (donation === null || donation.isEmpty())
		{
			await Typewriter.Type("Donate what? Try: donate 5 gp, donate 2 ep 3 sp.",
					Style.WARNING);
			return;
		}
		if (!purse.subtractAll(donation))
		{
			await Typewriter.Type("\"You don't have those exact coins, " + this.character.name
					+ ". The box takes what is, not what should be.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.town().churchTill.addAll(donation);
		let copper: number = donation.totalCopper();
		await Typewriter.Type("You donate " + donation.describe() + " to the church. Mousey "
				+ "nods like it matters, because it does.", Style.HEALING);
		if (copper >= 100 && Quests.smallOpinion(this.town(), TownNpc.MOUSEY,
				this.character.name, "donate", 3) > 0)
		{
			await Typewriter.Type("(Mousey's opinion of " + this.character.name + ": "
					+ Town.opinionLabel(this.town().opinion(TownNpc.MOUSEY)) + ".)", Style.ITEM);
		}
		await this.printQuestMessages(Quests.event(this.town(), this.character, "DONATE", "",
				copper));
	}

	/**
	 * Tip the NPC here 1 gp (or 'tip <coins>'): small opinion gain,
	 * capped per character per NPC. Lamp's coin is its own thing.
	 */
	private async tipNpc(tile: TownMap.Tile, argument: string): Promise<void> {
		let npc: TownNpc | null = tile.npc;
		if (npc === null && this.town().marketDuoHere(tile.id))
		{
			npc = argument.includes("holo") && this.town().alive(TownNpc.HOLO)
					? TownNpc.HOLO
					: this.town().alive(TownNpc.LAWRENCE) ? TownNpc.LAWRENCE : TownNpc.HOLO;
			argument = argument.replace(/lawrence|holo/g, "").trim();
		}
		if (npc === null && this.town().skyeHere(tile.id))
		{
			npc = TownNpc.SKYE;
		}
		if (npc === null || !this.town().alive(npc))
		{
			await Typewriter.Type(this.town().lampHere(tile.id)
					? "Lamp takes coins, not tips -- 'give coin'."
					: "No one here to tip.", Style.WARNING);
			return;
		}
		let purse: Coins = this.character.inventory.coins();
		let tip: Coins | null = argument.trim() === "" ? null : this.parseCoins(argument);
		let amount: number = tip === null ? 100 : tip.totalCopper();
		if (amount <= 0)
		{
			await Typewriter.Type("Tip what? 'tip' is 1 gp; 'tip 5 sp' works too.",
					Style.WARNING);
			return;
		}
		let till: Coins;
		switch (npc)
		{
		case TownNpc.ROSE: till = this.town().roseTill; break;
		case TownNpc.ELIOR: till = this.town().bankReserve; break;
		case TownNpc.ERIKA: till = this.town().innTill; break;
		case TownNpc.ALI: till = this.town().aliTill; break;
		case TownNpc.MOUSEY: till = this.town().churchTill; break;
		case TownNpc.SKYE: till = this.town().skyeTill; break;
		case TownNpc.BEN: till = this.town().benTill; break;
		case TownNpc.WICKHIN: till = this.town().wickhinTill; break;
		case TownNpc.LAWRENCE: case TownNpc.HOLO: till = this.town().marketTill; break;
		default: till = this.town().lampCoins; break;
		}
		let transaction: Coins.Transaction | null = Coins.pay(purse, till, amount);
		if (transaction === null)
		{
			await Typewriter.Type("Your purse can't make that tip, " + this.character.name
					+ " -- or they can't make change.", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		await Typewriter.Type("You tip " + npc.name + " " + Money.describeCopper(amount) + ". "
				+ transaction.describe("You hand over"), Style.CURRENCY);
		if (amount >= 100 && Quests.smallOpinion(this.town(), npc, this.character.name,
				"tip", 2) > 0)
		{
			await Typewriter.Type("(" + npc.name + "'s opinion of " + this.character.name
					+ ": " + Town.opinionLabel(this.town().opinion(npc)) + ".)", Style.ITEM);
		}
	}

	private async readNoticeBoard(tile: TownMap.Tile): Promise<void> {
		const board = Quests.boardForTile(tile.id) ?? "dungeon";
		await Typewriter.Type("The " + Quests.boardLabel(board) + ":", Style.TITLE);
		for (const line of Quests.boardLines(this.town(), this.character, board))
		{
			await Typewriter.TypeInstant(line, Style.ITEM);
		}
		await Typewriter.Type("- Lost: one cat. Answers to nothing. -- the alley");
		await Typewriter.Type("- Bank balances outlive account holders. Access is five gold a face. -- E.");
		if (this.town().deaths > 0)
		{
			await Typewriter.Type("- In memory of " + this.town().lastDeathName + ". "
					+ this.town().deaths + " name(s) crossed out so far. -- the town");
		}
	}

	private async readGravestones(): Promise<void> {
		if (this.town().deaths === 0)
		{
			await Typewriter.Type("Old stones, older names. None of them are yours. Yet.");
			return;
		}
		await Typewriter.Type("Among the stones, a newer one: " + this.town().lastDeathName + ". "
				+ this.town().deaths + " adventurer(s) the town has buried or remembered. "
				+ "The flowers are fresh. Someone always leaves flowers.", Style.NPC);
	}

	/** Paladin Lay on Hands in town (also in dungeon/combat). */
	private async layOnHandsTown(argument: string): Promise<void> {
		if (!this.character.isPaladin())
		{
			await Typewriter.Type("Only paladins can lay on hands.", Style.WARNING);
			return;
		}
		let missing: number = this.character.health.max - this.character.health.current;
		let amount: number = Math.min(this.character.layOnHandsRemaining(), missing);
		if (argument.trim().length !== 0)
		{
			try
			{
				amount = parseIntStrict(argument);
			} catch
			{
				await Typewriter.Type("Heal how much? lay on hands <amount>", Style.WARNING);
				return;
			}
		}
		let healed: number = this.character.layOnHands(amount);
		if (healed <= 0)
		{
			await Typewriter.Type(this.character.layOnHandsRemaining() <= 0
					? "Your lay on hands pool is empty. Rest before a run to restore it."
					: "You're already at full health.", Style.WARNING);
			return;
		}
		await Typewriter.Type("You lay a " + (this.character.isFallenPaladin() ? "cold, dark" : "glowing")
				+ " hand on your wounds and recover " + healed + " HP. (Pool left: "
				+ this.character.layOnHandsRemaining() + ")", Style.HEALING);
	}

	/** Discard a worthless scavenged item (e.g. improvised rod). */
	/** Instant MP class-feature recharge, town/woods typed form. */
	private async rechargeTown(argument: string): Promise<void> {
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
				this.setActions(options.map((o) => "recharge "
					+ (o.kind === "lay" ? "lay on hands"
						: o.kind === "greater" ? "greater smite" : o.kind)));
			}
			return;
		}
		const result = this.character.rechargeWithMana(kind);
		await Typewriter.Type(result.message,
			result.ok ? Style.XP : Style.WARNING);
	}

	/**
	 * Discard any pack item (0.6.0): it lands on the ground where
	 * you stand -- town tile or woods tile -- charges intact,
	 * and persists at least one full day cycle (36 town ticks).
	 * `woods` is the live woods state when discarding there; the
	 * record is shared with Town storage so it re-seeds on the
	 * next visit even though the woods rearrange.
	 */
	private async discardItem(wantedRaw: string,
			woods: Woods.WoodsState | null = null): Promise<void> {
		const wanted = wantedRaw.replace(/^the /, "").trim();
		const match = Items.matchIn(this.character.inventory.items, wanted);
		if (match.item === null) {
			await Typewriter.Type(match.ambiguous.length === 0
				? "Nothing by that name in your pack."
				: "Which one? " + Game.namesOf(match.ambiguous) + " -- be more specific.", Style.WARNING);
			return;
		}
		const idx = this.character.inventory.items.indexOf(match.item);
		this.character.inventory.items.splice(idx, 1);
		if (woods !== null) {
			const tile = Woods.currentTile(woods);
			const dropped = this.town().dropInWoods(match.item, tile.kind,
				this.character.name);
			tile.droppedItems.push(dropped);
			await Typewriter.Type("You discard the "
				+ Gear.displayName(match.item).toLowerCase()
				+ " in the leaf litter. The woods rearrange, but dropped "
				+ "things stay findable for a full day -- 'take "
				+ match.item.name.toLowerCase() + "' picks it back up.",
				Style.ITEM);
		} else {
			this.town().dropInTown(this.character.townTile, match.item,
				this.character.name);
			await Typewriter.Type("You discard the "
				+ Gear.displayName(match.item).toLowerCase()
				+ ". It lies here on the ground; it will keep for a full "
				+ "day -- 'take " + match.item.name.toLowerCase()
				+ "' picks it back up.", Style.ITEM);
		}
		await this.town().save();
	}

	private async equipDirect(choice: string): Promise<void> {
		let unequip: boolean = choice.startsWith("unequip ");
		let wanted: string = choice.substring(unequip ? 8 : 6).replace(/^the /, "").trim();
		if (unequip)
		{
			await Typewriter.Type(this.character.inventory.unequip(wanted));
			this.character.recalculateAC();
			return;
		}
		let offHand: boolean = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
		if (offHand)
		{
			wanted = wanted.replace(/ off ?hand$/, "").trim();
		}
		let match: Items.Match = Items.matchIn(this.character.inventory.items, wanted);
		if (match.item === null)
		{
			await Typewriter.Type(match.ambiguous.length === 0
					? "You don't have \"" + wanted + "\" in your pack."
					: "Which one? " + Game.namesOf(match.ambiguous) + " -- be more specific.",
					Style.WARNING);
		} else
		{
			let message: string = this.character.equipItem(match.item, offHand);
			await Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")",
					Style.ITEM);
		}
	}

	private static namesOf(items: Item[]): string {
		return itemListText(items);
	}

	/** True = back to town, false = leave town loop (death/quit mid-run). */
	private async enterDungeon(): Promise<boolean> {
		// NO insta-heal: HP persists as-is. Healing costs
		// (Mousey/potions/spells). Spell slots, though, are
		// charged fresh for a new run (0.6.0 default): whatever
		// the last run left spent, you descend with a full set.
		// MP and paladin/feature resources still restore by inn
		// long rest (or MP recharge).
		if (this.character.health.current < 1) {
			if (this.character.tryRevive()) {
				await Typewriter.Type("The Second-Chance Charm breaks instead of you -- "
					+ "and you gasp back to life with "
					+ this.character.health.current + " HP!", Style.HEALING);
			} else {
				await this.permadeath(" has died.");
				return false;
			}
		}
		if (this.character.health.current < this.character.health.max)
		{
			await Typewriter.Type("You enter at " + this.character.health.current + "/"
					+ this.character.health.max + " HP. Mousey at the church could fix "
					+ "that, for a small sum.", Style.WARNING);
		}
		// Starting-floor choice (0.6.0): any floor up to the
		// deepest cleared. Blank = floor 1.
		let startFloor = 1;
		const deepestCleared = this.character.deepestClearedFloor;
		if (deepestCleared > 1) {
			while (true) {
				await Typewriter.Type("\nYou have cleared down to floor "
					+ deepestCleared + ". Start on which floor? (1-"
					+ deepestCleared + ", blank for floor 1, 'back' to stay in town)",
					Style.COMMAND);
				const buttons: string[] = [];
				for (let f = 1; f <= deepestCleared; f++) {
					buttons.push("floor " + f);
				}
				buttons.push("back");
				this.setActions(buttons);
				const input = await this.readLine();
				if (input === null) {
					await this.saveCharacter();
					return false;
				}
				const choice = input.trim().toLowerCase();
				if (choice === "back" || choice === "cancel") {
					return true;
				}
				if (choice === "") {
					startFloor = 1;
					break;
				}
				const match = choice.match(/^(?:floor\s*)?(\d+)$/);
				const picked = match === null ? NaN : Number(match[1]);
				if (Number.isInteger(picked) && picked >= 1
						&& picked <= deepestCleared) {
					startFloor = picked;
					break;
				}
				await Typewriter.Type("Choose a floor from 1 to "
					+ deepestCleared + " -- deeper than that is not cleared yet.",
					Style.WARNING);
			}
		}
		this.character.spellSlotsRemaining = [-1, -1, -1];
		// A new run restocks Skye's single starter potion if the
		// blanket is empty (death stock never restocks piecemeal).
		this.town().ensureSkyePotion();
		let seed: bigint = Rng.random().nextLong();
		let dungeon: Dungeon = Dungeon.generate(seed, startFloor);
		NpcRegistry.adoptDungeon(dungeon, this.character.name,
				Rng.random());
		this.character.deepestFloor = Math.max(this.character.deepestFloor,
			startFloor);
		await Typewriter.Type(startFloor === 1
			? "\nYou descend to the entrance room. Skye keeps "
				+ "their blanket by the stairs. The way back up is still open -- "
				+ "'back' or 'leave' returns to town. Step deeper and the "
				+ "entrance door slams: then only the boss lets you out, and "
				+ "death is permanent. Your spell slots are charged fresh."
			: "\nSkye waves you past the upper floors. You descend straight "
				+ "to floor " + startFloor + "'s entrance room, spell slots "
				+ "charged fresh. The door seals behind you -- only this "
				+ "floor's boss lets you out, and death is permanent.",
			Style.WARNING);
		if (!await this.pauseAndClear())
		{
			await this.saveCharacter();
			return false;
		}
		const exploration = new Exploration(this.io, this.character, dungeon);
		exploration.setTown(this.town());
				this.wirePartyExploration(exploration);
		let result: Exploration.Result = await exploration.run();
		// However the run ends, the town gate is where you surface.
		this.character.townTile = TownMap.GATE.id;
		return await this.afterRun(result);
	}

	// ------------------------------------------------------------------
	// Town screens and equip
	// ------------------------------------------------------------------

	// ------------------------------------------------------------------
	// Town NPCs: talk, steal, attack, defuse, kill
	// ------------------------------------------------------------------

	/** "talk", "talk to Rose", "speak with Lamp", "chat Elior", ... */
	private static isTalkCommand(choice: string): boolean {
		return choice === "talk" || choice.startsWith("talk ")
				|| choice === "speak" || choice.startsWith("speak ")
				|| choice === "chat" || choice.startsWith("chat ");
	}

	/** Who a talk command names ("" for bare talk). */
	private static talkTarget(choice: string): string {
		let rest: string = choice.replace(/^(talk|speak|chat)\s+/, "").trim();
		rest = rest.replace(/^(to|with)\s+/, "").trim();
		return rest === choice ? "" : rest;
	}

	/**
	 * Talk to a named person on this tile: the tile's NPC, or Lamp
	 * if he's here. Naming someone elsewhere says where they are
	 * instead of silently refreshing the scene.
	 */
	private async talkByName(tile: TownMap.Tile, target: string,
			topic: Topic | null, other: string, rawTopic: string): Promise<string | null> {
		let named: TownNpc | null = null;
		for (const npc of TownNpc.values())
		{
			if (npc.name.toLowerCase() === target.toLowerCase())
			{
				named = npc;
			}
		}
		if (named === null)
		{
			await Typewriter.Type("No one called \"" + target + "\" here. "
					+ (tile.npc !== null && this.town().alive(tile.npc)
							? tile.npc.name + " is here -- just 'talk'."
							: this.town().lampHere(tile.id)
									? "Lamp is here -- just 'talk'."
										: "No one here to talk to."),
					Style.WARNING);
			return null;
		}
		if (named === TownNpc.SKYE)
		{
			if (this.town().skyeHere(tile.id))
			{
				return await this.talkToNpc(TownNpc.SKYE, topic, other, rawTopic);
			}
			if (!this.town().alive(TownNpc.SKYE))
			{
				await Typewriter.Type(TownDialogue.line(TownNpc.SKYE,
						TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name),
						Style.NPC);
				return null;
			}
			await Typewriter.Type("Skye isn't here. Their blanket is at the town gate, "
					+ "by the dungeon stairs. Walk there first.", Style.WARNING);
			return null;
		}
		if (named === TownNpc.LAMP)
		{
			if (this.town().lampHere(tile.id))
			{
				return await this.talkToNpc(TownNpc.LAMP, topic, other, rawTopic);
			}
			await Typewriter.Type("Lamp isn't here. He wanders -- try the inn, "
						+ "the square, the alley, the well.", Style.WARNING);
			return null;
		}
		if (named === TownNpc.LAWRENCE || named === TownNpc.HOLO)
		{
			if (this.town().marketDuoHere(tile.id) && this.town().alive(named))
			{
				return await this.talkToNpc(named, topic, other, rawTopic);
			}
			if (!this.town().alive(named))
			{
				await Typewriter.Type(TownDialogue.line(named,
						TownDialogue.Situation.DEAD_PLACE, this.town(),
						this.character.name), Style.NPC);
				return null;
			}
			await Typewriter.Type(named.name + " isn't here. Lawrence and Holo "
					+ "open the market stalls every couple of days"
					+ (this.town().marketDuoPresent() ? " -- today, at the market."
							: " -- try tomorrow at the market.")
					+ " Walk there first.", Style.WARNING);
			return null;
		}
		if (tile.npc === named)
		{
			if (this.town().alive(named))
			{
				return await this.talkToNpc(named, topic, other, rawTopic);
			} else
			{
				await Typewriter.Type(TownDialogue.line(named,
						TownDialogue.Situation.DEAD_PLACE, this.town(),
						this.character.name), Style.NPC);
			}
			return null;
		}
		let where: string;
		switch (named)
		{
		case TownNpc.ROSE: where = "Rose's shop is in town -- check the map."; break;
		case TownNpc.ELIOR: where = "Elior's bank is in town -- check the map."; break;
		case TownNpc.ERIKA: where = "Erika's inn is in town -- check the map."; break;
		case TownNpc.ALI: where = "Ali's spell shop is in town -- check the map."; break;
		case TownNpc.MOUSEY: where = "Mousey's church is in town -- check the map."; break;
		case TownNpc.LIEFLING: where = "Mayor Liefling is at the mayor's hall."; break;
		case TownNpc.SKYE: where = "Skye's blanket is at the town gate, by the dungeon stairs."; break;
		case TownNpc.BEN: where = "Ben's forge is in town -- check the map."; break;
		case TownNpc.WICKHIN: where = this.town().featuresUpdated ? "Wickhin's retraining shop is in town -- check the map." : "There is no retraining shop yet. (Main menu: 'update town features'.)"; break;
		case TownNpc.LAWRENCE: case TownNpc.HOLO: where = "Lawrence and Holo open the market stalls every couple of days."; break;
		default: where = ""; break;
		}
		await Typewriter.Type(named.name + " isn't here. " + where + " Walk there first.",
				Style.WARNING);
		return null;
	}

	/** 'ask Rose about dungeon' on a tile: named, or whoever is here. */
	private async askTown(tile: TownMap.Tile,
			ask: { target: string; topic: Topic | null; other: string;
					rawTopic: string }): Promise<string | null> {
		if (ask.target !== "") {
			return await this.talkByName(tile, ask.target, ask.topic,
					ask.other, ask.rawTopic);
		}
		if (tile.npc !== null && this.town().alive(tile.npc)) {
			return await this.talkToNpc(tile.npc, ask.topic, ask.other,
					ask.rawTopic);
		}
		if (this.town().marketDuoHere(tile.id)) {
			return await this.talkToNpc(this.town().alive(TownNpc.LAWRENCE)
					? TownNpc.LAWRENCE : TownNpc.HOLO, ask.topic, ask.other,
					ask.rawTopic);
		}
		if (this.town().lampHere(tile.id)) {
			return await this.talkToNpc(TownNpc.LAMP, ask.topic, ask.other,
					ask.rawTopic);
		}
		if (this.town().skyeHere(tile.id)) {
			return await this.talkToNpc(TownNpc.SKYE, ask.topic, ask.other,
					ask.rawTopic);
		}
		if (tile.npc !== null) {
			await Typewriter.Type(TownDialogue.line(tile.npc,
					TownDialogue.Situation.DEAD_PLACE, this.town(),
					this.character.name), Style.NPC);
		} else {
			await Typewriter.Type("No one here to ask.", Style.WARNING);
		}
		return null;
	}

	/** Talk/ask inside a service menu; naming someone else points there. */
	private async talkInService(npc: TownNpc, text: string): Promise<void> {
		let ask = Dialogue.parseAsk(text, TownConversation.npcNames());
		if (ask !== null && ask.target !== ""
				&& ask.target.toLowerCase() !== npc.name.toLowerCase()) {
			let named: TownNpc | null = TownConversation.byName(ask.target);
			if (named === TownNpc.LAMP) {
				await Typewriter.Type("Lamp isn't in here. He wanders -- try the inn, "
						+ "the square, the alley, the well.", Style.WARNING);
			} else if (named !== null) {
				await Typewriter.Type(named.name + " isn't here. Finish here, then "
						+ "walk over and ask in person.", Style.WARNING);
			}
			return;
		}
		if (ask !== null) {
			await this.talkToNpc(npc, ask.topic, ask.other, ask.rawTopic);
		} else {
			let target: string = Game.talkTarget(text);
			if (target !== "" && target.toLowerCase() !== npc.name.toLowerCase()
					&& TownConversation.byName(target) !== null) {
				await Typewriter.Type(TownConversation.byName(target)!.name
						+ " isn't here. " + npc.name + " is.", Style.WARNING);
				return;
			}
			await this.talkToNpc(npc);
		}
	}

	/** Open the service a conversation shortcut asked for, on this tile. */
	private async openTownService(service: string,
			tile: TownMap.Tile): Promise<void> {
		switch (service) {
		case "shop": await this.merchantScreen(); break;
		case "bank": await this.bankScreen(); break;
		case "inn": await this.innScreen(); break;
		case "spells": await this.spellShopScreen(); break;
		case "church": await this.churchScreen(); break;
		case "give coin": await this.giveLampCoin(tile); break;
		case "buyback": await this.skyeScreen(); break;
		case "mayor": await this.mayorCommand("mayor", tile); break;
		case "forge": await this.forgeScreen(); break;
		case "retrain": await this.retrainScreen(); break;
		case "market": await this.marketScreen(); break;
		default: break;
		}
	}

	private async printNpcSheet(npc: TownNpc): Promise<void> {
		const sheet0 = npc.toSheet();
		await Typewriter.Type("\n" + sheet0.scaledForPlayer(this.character.level).sheet(sheet0.scaledCurrentHp(this.town().state(npc).currentHp, this.character.level), this.town().opinion(npc)), Style.NPC);
	}

	/**
	 * A real conversation: greeting that knows the visit count,
	 * opinion, wounds, gear, level, race, class, alignment and a
	 * fallen paladin; topic buttons/popups (or typed keywords /
	 * 'ask about ...'); follow-ups to ask deeper or answer kind,
	 * neutral or rude (small, capped, once-per-topic opinion
	 * effects -- see Dialogue). Returns the service command chosen
	 * from inside the conversation ("shop", "bank", ..., "give
	 * coin" for Lamp), or null when it simply ends. Dead NPCs
	 * never talk. EOF ends it cleanly.
	 */
	private async talkToNpc(npc: TownNpc,
			initialTopic: Topic | null = null, initialOther: string = "",
			rawTopic: string = ""): Promise<string | null> {
		if (!this.town().alive(npc)) {
			await Typewriter.Type(TownDialogue.line(npc,
					TownDialogue.Situation.DEAD_PLACE, this.town(),
					this.character.name), Style.NPC);
			return null;
		}
		let visits: number = this.town().noteDialogueVisit(npc,
				this.character.name);
		this.town().save();
		await this.sayNpc(npc, TownConversation.greeting(npc, this.town(),
				this.character, visits, this.knownFace));
		let pending: Topic | null = initialTopic;
		let pendingOther: string = initialOther;
		if (pending === null && rawTopic !== "") {
			await Typewriter.Type(npc.name + " considers that. \"Ask me about "
					+ "myself, trade, gossip, the dungeon, the others, or "
					+ "recent events, " + this.character.name + ".\"",
					Style.WARNING);
		}
		while (true) {
			if (pending !== null) {
				let topic: Topic = pending;
				let other: string = pendingOther;
				pending = null;
				pendingOther = "";
				if (topic === Topic.GOODBYE) {
					await this.sayNpc(npc, TownConversation.goodbyeLine(npc,
							this.town(), this.character));
					return null;
				}
				if (topic === Topic.SHEET) {
					await this.printNpcSheet(npc);
					continue;
				}
				let outcome: string | null = await this.discussTownTopic(npc,
						topic, other);
				if (outcome === null) {
					continue;
				}
				if (outcome.startsWith("topic:")) {
					pending = Topic.values().find(
							(t) => t.name === outcome.substring(6)) ?? null;
					continue;
				}
				if (outcome === "goodbye") {
					await this.sayNpc(npc, TownConversation.goodbyeLine(npc,
							this.town(), this.character));
					return null;
				}
				return outcome === "" ? null : outcome;
			}
			await this.printTownTopicMenu(npc);
			let input: string | null = await this.readLine();
			if (input === null) {
				await this.saveCharacter();
				this.town().save();
				return null;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "") {
				continue;
			}
			if (Dialogue.isGoodbye(text)) {
				await this.sayNpc(npc, TownConversation.goodbyeLine(npc,
						this.town(), this.character));
				return null;
			}
			let service: string | null = await this.conversationService(npc, text);
			if (service !== null && service !== "") {
				return service;
			}
			if (service !== null) {
				continue;
			}
			let ask = Dialogue.parseAsk(text, TownConversation.npcNames());
			if (ask !== null && ask.target !== ""
					&& ask.target.toLowerCase() !== npc.name.toLowerCase()) {
				await Typewriter.Type("That is a question for " + ask.target
						+ ", not " + npc.name + ".", Style.WARNING);
				continue;
			}
			let topic: Topic | null = Dialogue.parseTopicChoice(text,
					TownConversation.MENU, TownConversation.npcNames());
			if (topic === null) {
				await Typewriter.Type("Pick a number, or ask about: yourself, "
						+ "trade, gossip, dungeon, others, recent events. "
						+ "'" + TownConversation.serviceCommand(npc)
						+ "' for service, 'goodbye' to leave.",
						Style.WARNING);
				continue;
			}
			pending = topic;
			pendingOther = ask !== null ? ask.other
					: Dialogue.otherNamed(text, TownConversation.npcNames());
		}
	}

	/** One topic plus its follow-up branch; outcome codes as above. */
	private async discussTownTopic(npc: TownNpc, topic: Topic,
			other: string): Promise<string | null> {
		let state = this.town().state(npc);
		Dialogue.noteTopic(state.dialogueTopicsDone, this.character.name, topic);
		let otherNpc: TownNpc | null = other === "" ? null
				: TownConversation.byName(other);
		await this.sayNpc(npc, TownConversation.topicLine(npc, topic,
				this.town(), this.character, otherNpc));
		this.town().save();
		while (true) {
			await this.printFollowUpMenu(npc);
			let input: string | null = await this.readLine();
			if (input === null) {
				await this.saveCharacter();
				this.town().save();
				return "";
			}
			let text: string = input.trim().toLowerCase();
			if (text === "") {
				continue;
			}
			if (Dialogue.isGoodbye(text) || text === "6") {
				return "goodbye";
			}
			if (text === "5" || text === "topics"
					|| text === "back to topics" || text === "menu") {
				return null;
			}
			let service: string | null = await this.conversationService(npc, text);
			if (service !== null && service !== "") {
				return service;
			}
			if (service !== null) {
				continue;
			}
			let tone: Tone | null = Dialogue.parseTone(text);
			if (tone === Tone.DEEPER) {
				await this.sayNpc(npc, TownConversation.deeperLine(npc, topic,
						this.town(), this.character));
				continue;
			}
			if (tone !== null) {
				let repeat: boolean = (tone === Tone.KIND || tone === Tone.RUDE)
						&& Dialogue.toneAlreadyUsed(state.dialogueOpinionSeen,
								this.character.name, topic, tone);
				await this.sayNpc(npc, TownConversation.toneLine(npc, tone,
						this.town(), this.character));
				let delta: number = Dialogue.applyToneOpinion(
						state.dialogueOpinionSeen, this.character.name, topic,
						tone, this.town().opinion(npc));
				if (delta !== 0) {
					this.town().adjustOpinion(npc, delta);
					await Typewriter.Type("(" + npc.name + "'s opinion of "
							+ this.character.name + ": "
							+ Town.opinionLabel(this.town().opinion(npc)) + ".)",
							Style.ITEM);
				} else if (repeat) {
					await Typewriter.Type("(" + npc.name + " has heard that from "
							+ this.character.name
							+ " before; opinion unchanged.)", Style.ITEM);
				}
				this.town().save();
				return null;
			}
			let next: Topic | null = Dialogue.parseTopicChoice(text,
					TownConversation.MENU, TownConversation.npcNames());
			if (next !== null && next !== Topic.GOODBYE) {
				return "topic:" + next.name;
			}
			await Typewriter.Type("1 ask deeper, 2 kind, 3 neutral, 4 rude, "
					+ "5 back to topics, 6 goodbye -- or type a topic.",
					Style.WARNING);
		}
	}

	/** Colored speaker name, quoted line: NPCs address the character. */
	private async sayNpc(npc: TownNpc, line: string): Promise<void> {
		await Typewriter.Type("\n" + npc.name + ": \"" + line + "\"", Style.NPC);
	}

	private async printTownTopicMenu(npc: TownNpc): Promise<void> {
		let menu: string = "\nTalking with " + npc.fullName() + " ("
				+ Town.opinionLabel(this.town().opinion(npc)) + "):";
		let choices: ContextChoice[] = [];
		let actions: string[] = [];
		for (let i = 0; i < TownConversation.MENU.length; i++) {
			let topic: Topic = TownConversation.MENU[i];
			menu += "\n  " + (i + 1) + ". "
					+ TownConversation.topicLabel(npc, topic);
			choices.push({ kind: "topic",
					label: TownConversation.topicLabel(npc, topic),
					command: TownConversation.topicCommand(topic) });
			actions.push(TownConversation.topicCommand(topic));
		}
		menu += "\n  " + TownConversation.serviceLabel(npc)
				+ " ('" + TownConversation.serviceCommand(npc) + "')";
		choices.push({ kind: "service",
				label: TownConversation.serviceLabel(npc),
				command: TownConversation.serviceCommand(npc) });
		actions.push(TownConversation.serviceCommand(npc));
		this.io.setContextChoices?.(choices);
		this.setActions(actions);
		await Typewriter.TypeInstant(menu, Style.COMMAND);
		await this.printActionOptions("[number or keyword / ask about <topic> / "
				+ TownConversation.serviceCommand(npc) + " / goodbye]");
	}

	private async printFollowUpMenu(npc: TownNpc): Promise<void> {
		let choices: ContextChoice[] = [
			{ kind: "response", label: "Ask deeper", command: "ask deeper" },
			{ kind: "response", label: "Say something kind", command: "kind" },
			{ kind: "response", label: "Keep it neutral", command: "neutral" },
			{ kind: "response", label: "Say something rude", command: "rude" },
			{ kind: "response", label: "Back to topics", command: "topics" },
			{ kind: "response", label: "Say goodbye", command: "goodbye" },
			{ kind: "service", label: TownConversation.serviceLabel(npc),
					command: TownConversation.serviceCommand(npc) },
		];
		this.io.setContextChoices?.(choices);
		this.setActions(["ask deeper", "kind", "neutral", "rude", "topics",
				"goodbye", TownConversation.serviceCommand(npc)]);
		await Typewriter.TypeInstant("\n  1. Ask deeper\n  2. Say something kind"
				+ "\n  3. Keep it neutral\n  4. Say something rude"
				+ "\n  5. Back to topics\n  6. Say goodbye",
				Style.COMMAND);
		await this.printActionOptions("[1-6 / deeper / kind / neutral / rude / "
				+ TownConversation.serviceCommand(npc) + " / goodbye]");
	}

	/**
	 * The service shortcut typed inside a conversation, or null.
	 * Another NPC's service is pointed out, not silently opened.
	 */
	private async conversationService(npc: TownNpc,
			text: string): Promise<string | null> {
		let own: string = TownConversation.serviceCommand(npc);
		if (text === own) {
			return own;
		}
		let wanted: string | null;
		switch (text) {
		case "merchant": case "buy": case "sell": wanted = "shop"; break;
		case "banker": wanted = "bank"; break;
		case "innkeeper": case "room": case "rest": wanted = "inn"; break;
		case "learn": case "spell shop": wanted = "spells"; break;
		case "heal": case "healing": wanted = "church"; break;
		case "coin": case "give lamp coin": case "give lamp a coin":
			wanted = "give coin"; break;
		case "skye": case "blanket": case "recovery": wanted = "buyback"; break;
		case "blacksmith": case "refine": wanted = "forge"; break;
		case "wickhin": case "shuffle abilities": wanted = "retrain"; break;
		case "lawrence": case "holo": case "stalls": case "browse": wanted = "market"; break;
		case "shop": case "bank": case "inn": case "spells": case "church":
		case "give coin": case "buyback": case "forge": case "retrain": case "market": wanted = text; break;
		default: wanted = null; break;
		}
		if (wanted === null) {
			return null;
		}
		if (wanted === own) {
			return own;
		}
		await Typewriter.Type(npc.name + " cannot do that here, "
				+ this.character.name + ". That is another door in town.",
				Style.WARNING);
		return "";
	}

	/** Give Lamp a coin: opinion up, sometimes a rumor or a saved potion. */
	private async giveLampCoin(tile: TownMap.Tile): Promise<void> {
		if (!this.town().lampHere(tile.id))
		{
			await Typewriter.Type("Lamp isn't here to give a coin to. He wanders.",
					Style.WARNING);
			return;
		}
		let purse: Coins = this.character.inventory.coins();
		let denom: number = -1;
		for (const candidate of [Coins.SP, Coins.CP, Coins.EP, Coins.GP, Coins.PP])
		{
			if (purse.get(candidate) > 0)
			{
				denom = candidate;
				break;
			}
		}
		if (denom < 0)
		{
			await Typewriter.Type("\"Empty purse, {name}? Join the club. We meet by "
					+ "the well.\"" .replaceAll("{name}", () => this.character.name), Style.NPC);
			return;
		}
		purse.add(denom, -1);
		this.character.inventory.setCoins(purse);
		this.town().lampCoins.add(denom, 1);
		this.town().lampGifts++;
		Quests.lampCoinOpinion(this.town(), this.character.name);
		await Typewriter.Type("You give Lamp a "
				+ Coins.NAMES[denom]
				+ " coin. He salutes you with the bottle. \"You're alright, "
				+ this.character.name + ". The others never-- well. You're alright.\"",
				Style.NPC);
		await this.printQuestMessages(Quests.event(this.town(), this.character, "GIVE_COIN",
				"", 1));
		let roll: number = Rng.nextInt(100);
		if (roll < 15)
		{
			this.character.inventory.items.push(Items.byName("Lesser Potion of Healing")!.copy());
			await Typewriter.Type("Lamp presses a Lesser Potion of Healing on you. "
					+ "\"Was saving it. You need it more, {name}.\""
							.replaceAll("{name}", () => this.character.name),
					Style.ITEM);
		} else if (roll < 55)
		{
			let rumors: string[] = [
					"\"Word is the boss keeps the good stuff on its person, {name}. "
							+ "Kill it, take it, leave rich.\"",
					"\"Erika used to delve, {name}. Ask her about the oath sometime. "
							+ "Bring tissues.\"",
					"\"Elior's vault could buy this town twice, {name}. He counts "
							+ "it nightly. I count sheep. We all have hobbies.\"",
					"\"Graveyard's got your predecessors in it, {name}. Read the "
							+ "stones. Learn the local history.\"" ];
			await Typewriter.Type(rumors[Rng.nextInt(rumors.length)]
					.replaceAll("{name}", () => this.character.name), Style.NPC);
		}
	}

	/**
	 * Unlisted commands: steal / attack, only on the NPC's own tile.
	 * True when the command was one of those (handled, for better or
	 * worse).
	 */
	private async handleTownNpcCommand(choice: string, tile: TownMap.Tile): Promise<boolean> {
		let steal: boolean = choice === "steal" || choice.startsWith("steal from")
				|| choice === "pickpocket" || choice.startsWith("pickpocket");
		let attack: boolean = choice === "attack" || choice.startsWith("attack ")
				|| choice === "fight";
		if (!steal && !attack)
		{
			return false;
		}
		let npc: TownNpc | null = tile.npc;
		if (npc === null && this.town().marketDuoHere(tile.id))
		{
			npc = choice.includes("holo") && this.town().alive(TownNpc.HOLO)
					? TownNpc.HOLO
					: choice.includes("lawrence") && this.town().alive(TownNpc.LAWRENCE)
						? TownNpc.LAWRENCE
						: this.town().alive(TownNpc.LAWRENCE) ? TownNpc.LAWRENCE : TownNpc.HOLO;
		}
		if (npc === null && this.town().lampHere(tile.id)
				&& (choice.includes("lamp") || !this.town().skyeHere(tile.id)))
		{
			npc = TownNpc.LAMP;
		}
		if (npc === null && this.town().skyeHere(tile.id))
		{
			npc = TownNpc.SKYE;
		}
		if (npc === null)
		{
			await Typewriter.Type("No one here to " + (steal ? "steal from" : "attack") + ".",
					Style.WARNING);
			return true;
		}
		if (!this.town().alive(npc))
		{
			await Typewriter.Type(npc.name + " is gone. There's nothing left to take.",
					Style.WARNING);
			return true;
		}
		if (steal)
		{
			await this.stealFrom(npc);
		} else
		{
			this.town().adjustOpinion(npc, -30);
			await Typewriter.Type("You draw on " + npc.fullName()
					+ (npc === TownNpc.LAMP ? " in the street"
							: npc === TownNpc.SKYE ? " at their blanket by the stairs"
									: " in their own "
									+ (npc === TownNpc.ROSE ? "shop"
											: npc === TownNpc.ELIOR ? "bank"
													: npc === TownNpc.ALI ? "spell shop"
															: npc === TownNpc.MOUSEY ? "church"
																	: npc === TownNpc.BEN ? "forge"
																	: npc === TownNpc.WICKHIN ? "retraining shop"
																	: npc === TownNpc.LAWRENCE || npc === TownNpc.HOLO ? "market stall"
																	: "inn"))
					+ ". The town will remember this, " + this.character.name + ".",
					Style.ENEMY);
			await this.npcCombat(npc);
		}
		return true;
	}

	/**
	 * Stock names a steal may take: a Second-Chance Charm is
	 * never stolen by someone already carrying one (carry-one,
	 * 0.6.0) -- it stays where it lies and the steal finds
	 * something else (or coins).
	 */
	private stealableNames(names: string[]): string[] {
		if (!this.character.carriesRevive()) {
			return names;
		}
		return names.filter((name) => {
			const item = Items.byName(name);
			return item === null || !Gear.isRevive(item);
		});
	}

	private async stealFrom(npc: TownNpc): Promise<void> {
		let dc: number = npc.toSheet().scaledForPlayer(this.character.level).stealDc + Math.max(0, Math.trunc(-this.town().opinion(npc) / 10));
		let bonus: number = this.character.stats.core.GetDexterityMod()
				+ (this.character.character_class!.getName().toLowerCase() === ("rogue").toLowerCase()
						? this.character.CalculateProficiency() : 0)
				+ Gear.stealBonus(this.character.inventory.items);
		let roll: number = await playerRoll(this.io, "Stealth (steal)", "d20") + bonus;
		await Typewriter.Type("You try to steal from " + npc.fullName() + "... (stealth "
				+ roll + " vs DC " + dc + ")");
		if (roll < dc)
		{
			this.town().adjustOpinion(npc, -20);
			await Typewriter.Type(TownDialogue.line(npc, TownDialogue.Situation.CAUGHT_STEALING,
					this.town(), this.character.name), Style.ENEMY);
			await this.npcCombat(npc);
			return;
		}
		// Success: real coins or a real item, from real stock.
		let loot: string | null = null;
		let purse: Coins = this.character.inventory.coins();
		switch (npc)
		{
		case TownNpc.ROSE:
			if (this.stealableNames(this.town().stockNames()).length !== 0 && Rng.nextInt(100) < 50)
			{
				let names: string[] = this.stealableNames(this.town().stockNames());
				let name: string = names[Rng.nextInt(names.length)];
				this.town().roseStock.set(name, (this.town().roseStock.get(name) ?? 0) + (-1));
				this.character.inventory.items.push(Items.byName(name)!.copy());
				loot = "the " + name + " off Rose's shelf";
			} else
			{
				loot = await this.stealCoins(this.town().roseTill, purse, 100 + Rng.nextInt(200));
			}
			break;
		case TownNpc.ELIOR:
			let vault: Coins = this.town().bankBalance.totalCopper() > 0 ? this.town().bankBalance
					: this.town().bankReserve;
			loot = await this.stealCoins(vault, purse, 200 + Rng.nextInt(300));
			break;
		case TownNpc.ALI:
			loot = await this.stealCoins(this.town().aliTill, purse, 100 + Rng.nextInt(200));
			break;
		case TownNpc.MOUSEY:
			loot = await this.stealCoins(this.town().churchTill, purse, 50 + Rng.nextInt(150));
			break;
		case TownNpc.LAMP:
			loot = await this.stealCoins(this.town().lampCoins, purse, 10 + Rng.nextInt(40));
			break;
		case TownNpc.SKYE:
			if (this.stealableNames(this.town().skyeStock).length !== 0 && Rng.nextInt(100) < 50)
			{
				let stealable: string[] = this.stealableNames(this.town().skyeStock);
				let name: string = stealable[Rng.nextInt(stealable.length)];
				this.town().skyeStock.splice(this.town().skyeStock.indexOf(name), 1);
				this.character.inventory.items.push(Items.byName(name)!.copy());
				loot = "the " + name + " off Skye's blanket";
			} else
			{
				loot = await this.stealCoins(this.town().skyeTill, purse, 100 + Rng.nextInt(200));
			}
			break;
		case TownNpc.BEN:
			loot = await this.stealCoins(this.town().benTill, purse, 100 + Rng.nextInt(200));
			break;
		case TownNpc.WICKHIN:
			loot = await this.stealCoins(this.town().wickhinTill, purse, 50 + Rng.nextInt(150));
			break;
		case TownNpc.LAWRENCE:
		case TownNpc.HOLO:
			if (this.stealableNames(this.town().marketStockNames()).length !== 0 && Rng.nextInt(100) < 50)
			{
				let names: string[] = this.stealableNames(this.town().marketStockNames());
				let name: string = names[Rng.nextInt(names.length)];
				this.town().marketStock.set(name, (this.town().marketStock.get(name) ?? 0) - 1);
				this.character.inventory.items.push(Items.byName(name)!.copy());
				loot = "the " + name + " off the duo's stall";
			} else
			{
				loot = await this.stealCoins(this.town().marketTill, purse, 100 + Rng.nextInt(200));
			}
			break;
		case TownNpc.ERIKA:
			if (this.stealableNames(this.town().innStorage).length !== 0 && Rng.nextInt(100) < 60)
			{
				let stealable: string[] = this.stealableNames(this.town().innStorage);
				let name: string = stealable[Rng.nextInt(stealable.length)];
				this.town().innStorage.splice(this.town().innStorage.indexOf(name), 1);
				this.character.inventory.items.push(Items.byName(name)!.copy());
				loot = "the " + name + " from the inn room";
			} else
			{
				loot = await this.stealCoins(this.town().innTill, purse, 100 + Rng.nextInt(150));
			}
			break;
		}
		this.character.inventory.setCoins(purse);
		// They notice eventually. Opinion drops even on success.
		this.town().adjustOpinion(npc, -10);
		await Typewriter.Type("You get away with " + (loot === null ? "nothing but a racing heart" : loot)
				+ ". " + npc.name + " will notice. They always notice.", Style.ITEM);
	}

	/** Move up to {@code amount} copper of real coins; describe, or null. */
	private async stealCoins(from: Coins, purse: Coins, amount: number): Promise<string | null> {
		let take: number = Math.min(amount, from.totalCopper());
		if (take <= 0)
		{
			return null;
		}
		let transaction: Coins.Transaction | null = Coins.payout(from, purse, take);
		if (transaction === null)
		{
			// Take whatever single coins are there, smallest first.
			let exact: Coins | null = Coins.exactFrom(from, take, true);
			if (exact === null)
			{
				return null;
			}
			from.subtractAll(exact);
			purse.addAll(exact);
			return exact.describe();
		}
		return transaction.handed.describe();
	}

	/** Combat with a town NPC, including the Defuse option. */
	private async npcCombat(npc: TownNpc): Promise<void> {
		let state: Town.NpcState = this.town().state(npc);
		const baseSheet = npc.toSheet();
		const scaledSheet = baseSheet.scaledForPlayer(this.character.level);
		let enemy: Enemy = scaledSheet.toEnemy(baseSheet.scaledCurrentHp(state.currentHp, this.character.level),
				NpcSheet.scaleResource(state.layOnHandsPool < 0 ? baseSheet.layOnHandsMax() : state.layOnHandsPool, baseSheet.layOnHandsMax(), scaledSheet.layOnHandsMax()),
				NpcSheet.scaleResource(state.smiteUses < 0 ? baseSheet.smiteMax() : state.smiteUses, baseSheet.smiteMax(), scaledSheet.smiteMax()),
				NpcSheet.scaleResource(state.greaterSmiteUses < 0 ? baseSheet.greaterSmiteMax() : state.greaterSmiteUses, baseSheet.greaterSmiteMax(), scaledSheet.greaterSmiteMax()), false);
		let combat: Combat = new Combat(this.io, this.character);
		let attempts: number[] = [0];
		combat.setDefuseHandler({ attempt: async (fight, foe) =>
		{
			let dc: number = 12 + Math.max(0, Math.trunc(-this.town().opinion(npc) / 10)) + Math.trunc(fight.damageDealt / 10)
					+ attempts[0] * 2;
			attempts[0]++;
			let roll: number = await playerRoll(this.io, "Persuasion (defuse)", "d20") + this.character.stats.core.GetCharismaMod()
					+ this.character.CalculateProficiency();
			await Typewriter.Type("\nYou lower your weapon and talk fast. (persuasion " + roll
					+ " vs DC " + dc + ")");
			if (roll >= dc)
			{
				this.town().adjustOpinion(npc, -15);
				await Typewriter.Type(TownDialogue.line(npc, TownDialogue.Situation.DEFUSED,
						this.town(), this.character.name), Style.NPC);
				return true;
			}
			this.town().adjustOpinion(npc, -2);
			await Typewriter.Type(npc.name + " is not listening, " + this.character.name + ".",
					Style.ENEMY);
			return false;
		} });
		let outcome: Combat.Outcome = await combat.Encounter(enemy);
		// Erika's spent pool/smites persist until she rests.
		state.layOnHandsPool = NpcSheet.unscaleResource(enemy.layOnHandsPool, baseSheet.layOnHandsMax(), scaledSheet.layOnHandsMax());
		state.smiteUses = NpcSheet.unscaleResource(enemy.smitesLeft, baseSheet.smiteMax(), scaledSheet.smiteMax());
		state.greaterSmiteUses = NpcSheet.unscaleResource(enemy.greaterSmitesLeft, baseSheet.greaterSmiteMax(), scaledSheet.greaterSmiteMax());
		switch (outcome)
		{
		case Combat.Outcome.VICTORY:
			await this.killNpc(npc);
			break;
		case Combat.Outcome.DEFEAT:
			state.currentHp = baseSheet.unscaledCurrentHp(Math.max(1, enemy.hp), this.character.level);
			await this.town().save();
			this.character.deathCause = npc.fullName() + ", in " + this.town().name;
			await this.permadeath(" was killed by " + npc.fullName() + " in town.");
			break;
		case Combat.Outcome.FLED:
			state.currentHp = baseSheet.unscaledCurrentHp(Math.max(1, enemy.hp), this.character.level);
			this.town().adjustOpinion(npc, -10);
			await Typewriter.Type(npc.name + " lets you run, " + this.character.name
					+ ". They will remember. Their prices already do.", Style.WARNING);
			break;
		case Combat.Outcome.DEFUSED:
			state.currentHp = baseSheet.unscaledCurrentHp(Math.max(1, enemy.hp), this.character.level);
			break;
		default:
			state.currentHp = baseSheet.unscaledCurrentHp(Math.max(1, enemy.hp), this.character.level);
			break;
		}
		if (this.character.health.current >= 1) {
			await this.saveCharacter();
		}
		await this.town().save();
	}

	/**
	 * Killing a town NPC is permanent. Nothing is auto-looted:
	 * everything they had -- gear, coins, store stock and till, vault
	 * contents including the stored bank balance, inn storage -- goes
	 * into that tile's persistent loot pool, where it stays across
	 * characters and deaths until someone chooses to take it piece by
	 * piece. Their services are gone until town.json is deleted.
	 */
	private async killNpc(npc: TownNpc): Promise<void> {
		let state: Town.NpcState = this.town().state(npc);
		state.alive = false;
		this.town().addMemorial(npc.fullName(), "Level " + npc.level + " " + npc.race
				+ " " + npc.characterClass + ". Killed in " + this.town().name
				+ " by " + this.character.name + ". The town remembers.");
		state.currentHp = 0;
		// Lamp dies where he stands; his loot pool is that tile's.
		// Skye's blanket is at the gate; stock and till pool there.
		let tile: TownMap.Tile = npc === TownNpc.LAMP ? TownMap.byId(this.town().lampTileId)
				: npc === TownNpc.SKYE ? TownMap.GATE
				: npc === TownNpc.LAWRENCE || npc === TownNpc.HOLO ? TownMap.byId("market")
				: TownMap.tileForNpc(npc)!;
		let pool: Town.LootPool = this.town().lootPool(tile.id);
		switch (npc)
		{
		case TownNpc.ROSE:
			for (const entry of this.town().roseStock.entries())
			{
				for (let i = 0; i < entry[1]; i++)
				{
					pool.items.push(entry[0]);
				}
			}
			this.town().roseStock.clear();
			pool.coins.addAll(this.town().roseTill);
			this.town().roseTill.clear();
			break;
		case TownNpc.ELIOR:
			pool.coins.addAll(this.town().bankBalance);
			this.town().bankBalance.clear();
			pool.coins.addAll(this.town().bankReserve);
			this.town().bankReserve.clear();
			this.town().bankAccountOpen = false;
			break;
		case TownNpc.ALI:
			// Scrolls become loot items by spell name? No: they burn
			// with the shop's magic. Till + gear are the reward, and
			// spell learning is gone with Ali.
			pool.coins.addAll(this.town().aliTill);
			this.town().aliTill.clear();
			this.town().aliStock.clear();
			break;
		case TownNpc.MOUSEY:
			pool.coins.addAll(this.town().churchTill);
			this.town().churchTill.clear();
			break;
		case TownNpc.LAMP:
			pool.coins.addAll(this.town().lampCoins);
			this.town().lampCoins.clear();
			break;
		case TownNpc.SKYE:
			pool.items.push(...this.town().skyeStock);
			this.town().skyeStock.length = 0;
			this.town().skyeStockSources.length = 0;
			this.town().skyeStockFrom = "";
			pool.coins.addAll(this.town().skyeTill);
			this.town().skyeTill.clear();
			break;
		case TownNpc.LIEFLING:
			pool.coins.addAll(this.town().mayorTill);
			this.town().mayorTill.clear();
			break;
		case TownNpc.BEN:
			pool.coins.addAll(this.town().benTill);
			this.town().benTill.clear();
			break;
		case TownNpc.WICKHIN:
			pool.coins.addAll(this.town().wickhinTill);
			this.town().wickhinTill.clear();
			break;
		case TownNpc.LAWRENCE:
		case TownNpc.HOLO:
			// The survivor keeps trading; stock/till pool only when
			// both are gone.
			if (!this.town().alive(TownNpc.LAWRENCE)
					&& !this.town().alive(TownNpc.HOLO))
			{
				for (const entry of this.town().marketStock.entries())
				{
					for (let i = 0; i < entry[1]; i++) pool.items.push(entry[0]);
				}
				this.town().marketStock.clear();
				pool.coins.addAll(this.town().marketTill);
				this.town().marketTill.clear();
			}
			break;
		case TownNpc.ERIKA:
			pool.items.push(...this.town().innStorage);
			this.town().innStorage.length = 0;
			pool.coins.addAll(this.town().innTill);
			this.town().innTill.clear();
			break;
		}
		// Everything they wore and carried -- weapon, armor, shield,
		// holy symbol, potions -- joins the pool. The major reward.
		pool.items.push(...npc.toSheet().scaledForPlayer(this.character.level).gearNames());
		await Typewriter.Type("\n" + npc.fullName() + " is dead. Permanently. The town has no "
				+ (npc === TownNpc.ROSE ? "merchant" : npc === TownNpc.ELIOR ? "banker"
						: npc === TownNpc.ALI ? "spell merchant"
								: npc === TownNpc.MOUSEY ? "cleric (no church healing now)"
										: npc === TownNpc.LAMP ? "wandering drunk"
												: npc === TownNpc.SKYE
														? "recovery broker (no buyback now)"
														: npc === TownNpc.LIEFLING ? "mayor (no house sales or moving now)"
													: npc === TownNpc.BEN ? "blacksmith (no forge now)"
													: npc === TownNpc.WICKHIN ? "retrainer (no class changes now)"
													: npc === TownNpc.LAWRENCE || npc === TownNpc.HOLO ? "market trader"
													: "innkeeper")
				+ " anymore, " + this.character.name + ".", Style.ENEMY);
		await Typewriter.Type("Everything they had lies here, unclaimed -- take what you choose, "
				+ "leave what you don't. It will keep. It always keeps.", Style.ITEM);
	}

	/** Take from a tile's loot pool: an item, the coins, or everything. */
	private async takeFromLootPool(tile: TownMap.Tile, wanted: string): Promise<void> {
		let pool: Town.LootPool | null = (this.town().lootPools.get(tile.id) ?? null);
		const drops = this.town().townDrops(tile.id);
		if ((pool === null || pool.isEmpty()) && drops.length === 0)
		{
			await Typewriter.Type("Nothing here to take.", Style.WARNING);
			return;
		}
		let text: string = wanted.replace(/^the /, "").trim();
		if (text.length === 0 || text === "all" || text === "everything")
		{
			if (pool !== null) {
				for (const name of pool.items)
				{
					const item = Items.byName(name)!;
					if (!(Gear.isRevive(item) && this.character.carriesRevive())) {
						this.character.inventory.items.push(item.copy());
					}
				}
				for (const group of groupNames(pool.items))
				{
					await Typewriter.Type("Taken: " + group.label, Style.ITEM);
				}
				for (let i = pool.items.length - 1; i >= 0; i--) {
					const item = Items.byName(pool.items[i]);
					if (!(item !== null && Gear.isRevive(item)
						&& this.character.carriesRevive())) {
						pool.items.splice(i, 1);
					}
				}
				if (!pool.coins.isEmpty())
				{
					this.character.inventory.addCoins(pool.coins);
					await Typewriter.Type("Taken: " + pool.coins.describe() + " in coins.", Style.CURRENCY);
					pool.coins.clear();
				}
			}
			const remaining = [];
			for (const dropped of drops) {
				const item = DroppedItems.toItem(dropped);
				if (item === null) continue;
				if (Gear.isRevive(item) && this.character.carriesRevive()) {
					remaining.push(dropped);
					await Typewriter.Type("Left: " + dropped.name
						+ " -- one charm to a soul.", Style.WARNING);
					continue;
				}
				this.character.inventory.items.push(item);
				await Typewriter.Type("Taken: " + Gear.displayName(item), Style.ITEM);
			}
			this.town().droppedByTile.set(tile.id, remaining);
			return;
		}
		const dropMatch = Items.matchIn(drops
			.map((d) => DroppedItems.toItem(d))
			.filter((item): item is Item => item !== null), text);
		if (dropMatch.item !== null) {
			const at = drops.findIndex((d) => d.name === dropMatch.item?.name);
			const item = DroppedItems.toItem(drops[at]) as Item;
			if (Gear.isRevive(item) && this.character.carriesRevive()) {
				await Typewriter.Type("One charm to a soul -- the "
					+ item.name + " stays on the ground.", Style.WARNING);
				return;
			}
			drops.splice(at, 1);
			this.character.inventory.items.push(item);
			await Typewriter.Type("Taken: " + Gear.displayName(item), Style.ITEM);
			return;
		}
		if (pool === null) {
			await Typewriter.Type("Nothing called \"" + text + "\" lying here.",
				Style.WARNING);
			return;
		}
		if (text.includes("coin") || text.includes("money") || text === "gold"
				|| text === "purse")
		{
			if (pool.coins.isEmpty())
			{
				await Typewriter.Type("No coins lying here.", Style.WARNING);
				return;
			}
			this.character.inventory.addCoins(pool.coins);
			await Typewriter.Type("Taken: " + pool.coins.describe() + " in coins. Purse: "
					+ Money.describePurse(this.character.inventory) + ".", Style.CURRENCY);
			pool.coins.clear();
			return;
		}
		let visible: Item[] = [];
		for (const name of pool.items)
		{
			visible.push(Items.byName(name)!);
		}
		let match: Items.Match = Items.matchIn(visible, text);
		if (match.item === null)
		{
			await Typewriter.Type(match.ambiguous.length === 0
					? "Nothing called \"" + text + "\" lying here."
					: "Which one? " + Game.namesOf(match.ambiguous) + " -- be more specific.",
					Style.WARNING);
			return;
		}
		if (Gear.isRevive(match.item) && this.character.carriesRevive()) {
			await Typewriter.Type("One charm to a soul -- the "
				+ match.item.name + " stays where it lies.", Style.WARNING);
			return;
		}
		removeValue(pool.items, match.item.name);
		this.character.inventory.items.push(match.item.copy());
		await Typewriter.Type("Taken: " + match.item.name
				+ (pool.isEmpty() ? ". That's everything." : ". The rest stays where it lies."),
				Style.ITEM);
	}

	/**
	 * "use/eat/drink <item>" in town: food, drink, potions, healer's
	 * kit, antitoxin, and poison application work anywhere; dungeon
	 * gear (torch, bedroll, chalk...) explains itself instead.
	 */
	private async useTownItem(wanted: string): Promise<void> {
		let pack: Item[] = this.character.inventory.items;
		let item: Item | null = null;
		if (wanted === "" || wanted === "eat") {
			item = pack.find((candidate) => Gear.isFood(candidate)) ?? null;
			if (item === null) {
				await Typewriter.Type("Nothing edible in your pack. "
						+ "Erika's inn and Rose both sell food.", Style.WARNING);
				return;
			}
		} else {
			let match: Items.Match = Items.matchIn(pack, wanted);
			if (match.item === null) {
				await Typewriter.Type(match.ambiguous.length === 0
						? "Nothing by that name in your pack."
						: "Which one? " + Game.namesOf(match.ambiguous)
								+ " -- be more specific.", Style.WARNING);
				return;
			}
			item = match.item;
		}
		let before: number = this.character.health.current;
		if (item instanceof ItemPotion) {
			removeValue(pack, item);
			item.onUseRolled(this.character, await playerRoll(this.io, item.name, item.level.getValue()));
			await Typewriter.Type("You drink the " + item.name + " and recover "
					+ (this.character.health.current - before) + " HP. ("
					+ this.character.health.current + "/"
					+ this.character.health.max + ")", Style.HEALING);
			return;
		}
		let def: Gear.Def | null = Gear.def(item.name);
		if (def === null) {
			await Typewriter.Type("You can't think of a use for the "
					+ item.name + " here.", Style.WARNING);
			return;
		}
		switch (def.kind) {
		case "dish": {
			const cs = { version: 1 as const, knownRecipes: this.character.knownRecipes, buff: this.character.dishBuff };
			const eaten = Cooking.eatDish(this.character, cs, item, await playerRoll(this.io, item.name, Gear.def(item.name)?.heal ?? "1d4"));
			this.character.dishBuff = cs.buff;
			await Typewriter.Type(eaten?.message ?? "Nothing happens.", Style.HEALING);
			return;
		}
		case "recipe": {
			const cs = { version: 1 as const, knownRecipes: this.character.knownRecipes, buff: this.character.dishBuff };
			const learned = Cooking.useRecipeCard(this.character, cs);
			this.character.knownRecipes = cs.knownRecipes;
			await Typewriter.Type(learned.message, Style.ITEM);
			return;
		}
		case "food":
		case "drink": {
			if ((item.charges ?? 1) <= 0) {
				await Typewriter.Type("The " + item.name.toLowerCase()
					+ " is empty (0/" + (Gear.fullCharges(item.name) ?? 0)
					+ "). Refill it at a dungeon fountain.", Style.WARNING);
				return;
			}
			let bonus: number = def.kind === "food" ? Gear.foodBonus(pack) : 0;
			this.character.health.Restore(await playerRoll(this.io, item.name, def.heal as string) + bonus);
			if (Gear.spendCharge(item) !== "spent") {
				removeValue(pack, item);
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
					+ this.character.health.current + "/"
					+ this.character.health.max + ")", Style.HEALING);
			return;
		}
		case "healer":
			this.character.health.Restore(await playerRoll(this.io, "Healer's kit", "1d4+1"));
			if (Gear.spendCharge(item) === "empty") {
				removeValue(pack, item);
			}
			await Typewriter.Type("You patch yourself up with the healer's kit "
					+ "and recover " + (this.character.health.current - before)
					+ " HP. (" + (item.charges ?? 0) + " charges left)",
					Style.HEALING);
			return;
		case "antitoxin":
			removeValue(pack, item);
			if (this.character.poisoned) {
				this.character.poisoned = false;
				await Typewriter.Type("You take the antitoxin. The poison "
						+ "loosens its grip and lets go.", Style.HEALING);
			} else {
				this.character.poisonGuard = true;
				await Typewriter.Type("You take the antitoxin. The next "
						+ "poisoning will find no purchase.", Style.HEALING);
			}
			return;
		case "poison":
			if (this.character.poisonedWeapon) {
				await Typewriter.Type("Your weapon is already poisoned.",
						Style.WARNING);
				return;
			}
			removeValue(pack, item);
			this.character.poisonedWeapon = true;
			await Typewriter.Type("You coat your weapon with basic poison. "
					+ "The next landed hit deals +2d4 poison damage.",
					Style.ITEM);
			return;
		default:
			await Typewriter.Type(def.detail
					+ " -- that's dungeon work, not town work.", Style.WARNING);
			return;
		}
	}

	// ------------------------------------------------------------------
	// Rose's shop
	// ------------------------------------------------------------------


	/** Wickhin's retraining shop: class change + ability shuffle. */
	private async retrainScreen(): Promise<void> {
		if (!this.town().wickhinServicesAvailable())
		{
			await Typewriter.Type("\n" + (this.town().featuresUpdated
					? TownDialogue.line(TownNpc.WICKHIN,
						TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name)
					: "There is no retraining shop in town yet. (Main menu: "
						+ "'update town features' adds Wickhin's shop.)"), Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.WICKHIN,
				TownDialogue.greeting(TownNpc.WICKHIN, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		await Typewriter.Type("\"I change the shape of the road, never the miles, "
				+ this.character.name + ". Level, XP, gear, and purse stay; your "
				+ "health stays exactly as it is -- I do not heal it, harm it, or "
				+ "recalculate it from the new class. That is the intention.\"",
				Style.NPC);
		while (true)
		{
			if (!this.town().wickhinServicesAvailable() || this.character.health.current < 1)
			{
				return;
			}
			const fee = this.town().retrainFeeCopper();
			const purseCopper = this.character.inventory.coins().totalCopper();
			await Typewriter.TypeInstant("\nYou are a level " + this.character.level + " "
					+ this.character.className() + " at " + this.character.health.current
					+ "/" + this.character.health.max + " HP. Purse: "
					+ Money.describePurse(this.character.inventory)
					+ ". Retraining: " + Money.describeCopper(fee) + " a change.",
					Style.CURRENCY);
			const rows: ClickableItem[] = [];
			for (const className of Town.retrainableClasses())
			{
				const current = className.toLowerCase()
						=== this.character.className().toLowerCase();
				rows.push({ label: "Become a " + className,
					detail: current ? "your current class"
							: Money.describeCopper(fee) + "; health exactly as it is",
					command: "change class " + className.toLowerCase(),
					disabled: current || purseCopper < fee,
					disabledReason: current ? "already that class"
							: purseCopper < fee ? "can't afford it" : undefined });
			}
			rows.push({ label: "Shuffle abilities",
				detail: Money.describeCopper(fee) + "; same six scores, new homes",
				command: "shuffle abilities",
				disabled: purseCopper < fee,
				disabledReason: purseCopper < fee ? "can't afford it" : undefined });
			await this.printActionOptions("[change class <class> / shuffle abilities / talk / leave]");
			this.setActions(["talk", "leave"]);
			this.setClickable("Wickhin -- retraining (health untouched)", rows);
			this.emitServiceContext(TownNpc.WICKHIN, rows);
			this.emitTownMap();
			const input = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter(); await this.town().save(); return;
			}
			const text = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done" || text === "exit")
			{
				await this.saveCharacter(); await this.town().save(); return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.WICKHIN)!))
			{
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.WICKHIN)!))
			{
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.WICKHIN, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.WICKHIN);
			} else if (text.startsWith("change class") || text.startsWith("retrain to "))
			{
				const wanted = text.replace(/^(change class( to)?|retrain to)\s*/, "").trim();
				await Typewriter.Type(wanted === ""
						? "\"Change to which class, " + this.character.name + "? "
							+ Town.retrainableClasses().join(", ") + ".\""
						: this.town().retrainClass(this.character, wanted), Style.ITEM);
			} else if (text === "shuffle abilities" || text === "shuffle"
					|| text === "shuffle stats")
			{
				await Typewriter.Type(this.town().shuffleAbilities(this.character), Style.ITEM);
			} else
			{
				await Typewriter.Type("Try: change class wizard, shuffle abilities, talk, or leave.", Style.WARNING);
			}
			await this.saveCharacter(); await this.town().save();
			if (!await this.pauseAndClear()) { return; }
		}
	}

	/** Lawrence & Holo's market stalls, every couple of days. */
	private async marketScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().marketDuoPresent())
		{
			await Typewriter.Type("\nShuttered stalls and empty crates. Lawrence and "
					+ "Holo come every couple of days -- try tomorrow. Rose, across "
					+ "town, would want you to know her shop is open.", Style.NPC);
			return;
		}
		const greeter = this.town().alive(TownNpc.LAWRENCE)
				? TownNpc.LAWRENCE : TownNpc.HOLO;
		await Typewriter.Type("\n" + TownDialogue.line(greeter,
				TownDialogue.greeting(greeter, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!this.town().marketDuoPresent() || this.character.health.current < 1)
			{
				return;
			}
			this.town().ensureMarketStock();
			const stockNames = this.town().marketStockNames();
			await Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (stockNames.length === 0)
			{
				await Typewriter.TypeInstant("The stalls are picked clean. The road giveth, "
						+ "the road selleth out.", Style.WARNING);
			}
			for (let i = 0; i < stockNames.length; i++)
			{
				const item = Items.byName(stockNames[i])!;
				await Typewriter.TypeInstant("  " + (i + 1) + ". " + item.name + " "
						+ this.town().marketStockNotation(item.name) + " -- "
						+ Money.describeCopper(this.town().marketPriceCopper(item))
						+ " each (" + this.town().foreignPriceFlavor(item) + ")",
						Style.PRICE);
			}
			if (this.character.inventory.items.length !== 0)
			{
				const sellable = groupItems(this.character.inventory.items).map((g) =>
						g.label + " (" + Money.describeCopper(
							this.town().marketBuyPriceCopper(g.item)) + " each)");
				await Typewriter.TypeInstant("In your pack (the duo buys): "
						+ sellable.join(", "), Style.ITEM);
			}
			await this.printActionOptions("[buy <name or number> / sell <name> / talk to Lawrence / talk to Holo / leave]");
			this.setActions(["talk to Lawrence", "talk to Holo", "leave"]);
			const purseCopper = this.character.inventory.coins().totalCopper();
			const rows: ClickableItem[] = [];
			for (const name of stockNames)
			{
				const item = Items.byName(name)!;
				const price = this.town().marketPriceCopper(item);
				const stock = this.town().marketStockQuantity(name);
				rows.push({ label: "Buy " + item.name,
					detail: this.town().marketStockNotation(name) + " -- "
							+ Money.describeCopper(price) + " ("
							+ this.town().foreignPriceFlavor(item) + ")",
					command: "buy " + item.name.toLowerCase(),
					disabled: stock <= 0 || purseCopper < price,
					disabledReason: stock <= 0 ? "sold out"
							: purseCopper < price ? "can't afford it" : undefined });
			}
			for (const group of groupItems(this.character.inventory.items))
			{
				rows.push({ label: "Sell " + group.label,
					detail: "the duo pays " + Money.describeCopper(
							this.town().marketBuyPriceCopper(group.item)) + " each",
					command: "sell " + group.item.name.toLowerCase() });
			}
			this.setClickable("Lawrence & Holo -- market stalls (cheap)", rows);
			this.emitServiceContext(greeter, rows);
			this.emitTownMap();
			const input = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter(); await this.town().save(); return;
			}
			const text = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done" || text === "exit")
			{
				await this.saveCharacter(); await this.town().save(); return;
			}
			if (await this.handleQuestCommand(text, TownMap.byId("market")))
			{
			} else if (await this.handleTownNpcCommand(text, TownMap.byId("market")))
			{
			} else if (text.includes("holo") && (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null))
			{
				if (this.town().alive(TownNpc.HOLO))
				{
					const ask = Dialogue.parseAsk(text, TownConversation.npcNames());
					await this.talkToNpc(TownNpc.HOLO, ask?.topic ?? null,
							ask?.other ?? "", ask?.rawTopic ?? "");
				} else
				{
					await Typewriter.Type(TownDialogue.line(TownNpc.HOLO,
							TownDialogue.Situation.DEAD_PLACE, this.town(),
							this.character.name), Style.NPC);
				}
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(greeter, text);
			} else if (text === "examine" || text === "sheet"
					|| text === "examine lawrence" || text === "sheet lawrence")
			{
				await this.printNpcSheet(TownNpc.LAWRENCE);
			} else if (text === "examine holo" || text === "sheet holo")
			{
				await this.printNpcSheet(TownNpc.HOLO);
			} else if (text.startsWith("buy ") || text.startsWith("sell "))
			{
				await this.marketTrade(text);
			} else
			{
				await Typewriter.Type("Try: buy rations, buy 3, sell dagger, talk to Holo, or leave.", Style.WARNING);
			}
			await this.saveCharacter(); await this.town().save();
			if (!await this.pauseAndClear()) { return; }
		}
	}

	/** One buy/sell against the duo, shared by tile and screen. */
	private async marketTrade(text: string): Promise<void> {
		if (text.startsWith("buy "))
		{
			const wanted = text.substring(4).replace(/^the /, "").trim();
			const stock: Item[] = [];
			for (const name of this.town().marketStockNames())
			{
				stock.push(Items.byName(name)!);
			}
			let item: Item | null = null;
			let match: Items.Match | null = null;
			try
			{
				const index = parseIntStrict(wanted) - 1;
				if (index >= 0 && index < stock.length) item = stock[index];
			} catch
			{
				match = Items.matchIn(stock, wanted);
				item = match.item;
			}
			if (item !== null)
			{
				await Typewriter.Type(this.town().buyFromMarket(this.character, item), Style.ITEM);
			} else if (match !== null && match.ambiguous.length !== 0)
			{
				await Typewriter.Type("\"Which one, " + this.character.name + "? "
						+ Game.namesOf(match.ambiguous) + " -- buy the number.\"", Style.WARNING);
			} else
			{
				await Typewriter.Type("\"Not on the stalls today, " + this.character.name
						+ ",\" Holo says. \"Tomorrow the road deals again.\"", Style.WARNING);
			}
		} else if (text.startsWith("sell "))
		{
			const wanted = text.substring(5).replace(/^the /, "").trim();
			const match = Items.matchIn(this.character.inventory.items, wanted);
			if (match.item !== null)
			{
				const sellPrice = this.town().marketBuyPriceCopper(match.item);
				const sold = this.town().sellToMarket(this.character, match.item);
				await Typewriter.Type(sold, Style.CURRENCY);
				if (sold.startsWith("You sell"))
				{
					await this.printQuestMessages(Quests.event(this.town(), this.character,
							"SELL", "", sellPrice));
				}
			} else if (match.ambiguous.length !== 0)
			{
				await Typewriter.Type("\"Which one, " + this.character.name + "? "
						+ Game.namesOf(match.ambiguous) + " -- be more specific.\"", Style.WARNING);
			} else
			{
				await Typewriter.Type("\"Nothing by that name in your pack, "
						+ this.character.name + ". Unequip it first if you're wearing it.\"",
						Style.WARNING);
			}
		}
	}

	/** Ali's elemental enchant: 'enchant <weapon> <element>'. */
	private async enchantWithAli(argument: string): Promise<void> {
		const candidates = [...this.character.inventory.items,
				...this.character.inventory.equipped()]
				.filter((item) => item instanceof Weapon && item.damage !== "");
		const words = argument.trim().toLowerCase().split(/\s+/).filter(Boolean);
		let elementText = "";
		let weaponText = argument.trim().toLowerCase();
		if (words.length >= 2 && Enchantments.elementFor(words[words.length - 1]) !== null)
		{
			elementText = words[words.length - 1];
			weaponText = words.slice(0, -1).join(" ");
		} else if (words.length >= 2 && Enchantments.elementFor(words[0]) !== null)
		{
			elementText = words[0];
			weaponText = words.slice(1).join(" ");
		}
		if (elementText === "" || weaponText === "")
		{
			await Typewriter.Type("\"Elements, " + this.character.name + ": fire, frost, "
					+ "storm, or acid -- on any weapon, whatever its plus. "
					+ (candidates.length === 0 ? "Bring me a weapon first.\""
							: "Try: enchant " + candidates[0].name.toLowerCase() + " fire. "
								+ "Prices are Ben-like: " + candidates.map((item) =>
									item.name + " " + Money.describeCopper(
										Enchantments.costCopper(item) ?? 0)).join(", ") + ".\""),
					Style.NPC);
			return;
		}
		const match = Items.matchIn(candidates, weaponText.replace(/^the /, ""));
		if (match.item === null)
		{
			await Typewriter.Type(match.ambiguous.length === 0
					? "\"You don't have that weapon, " + this.character.name + ".\""
					: "\"Which one? " + Game.namesOf(match.ambiguous) + "\"", Style.WARNING);
			return;
		}
		await Typewriter.Type(this.town().enchantWithAli(this.character, match.item,
				elementText), Style.ITEM);
	}

	/** Ben's forge: buy basic metal gear, sell metal gear, refine. */
	private async forgeScreen(): Promise<void> {
		if (!this.town().alive(TownNpc.BEN))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.BEN,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name), Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.BEN,
				TownDialogue.greeting(TownNpc.BEN, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		if (this.town().marketDuoPresent())
		{
			await Typewriter.Type("Ben glares toward the market. \"Lawrence and Holo "
					+ "are undercutting honest iron again, " + this.character.name
					+ ". Cheap today, snapped tomorrow. My rack is still here.\"", Style.NPC);
		}
		while (true)
		{
			if (!this.town().alive(TownNpc.BEN) || this.character.health.current < 1)
			{
				return;
			}
			await Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			const stock = Blacksmith.stockItems();
			for (let i = 0; i < stock.length; i++)
			{
				await Typewriter.TypeInstant("  " + (i + 1) + ". " + stock[i].name + " -- "
						+ Money.describeCopper(this.town().benSellPriceCopper(stock[i])) + " each",
						Style.PRICE);
			}
			const packGear = this.character.inventory.items.filter(
				(item) => Blacksmith.isForgeGear(item));
			const equippedGear = this.character.inventory.equipped().filter(
				(item) => Blacksmith.isForgeGear(item));
			if (packGear.length !== 0)
			{
				await Typewriter.TypeInstant("In your pack (Ben buys metal): "
					+ groupItems(packGear).map((g) => g.label + " ("
						+ Money.describeCopper(this.town().benBuyPriceCopper(g.item) ?? 0)
						+ " each)").join(", "), Style.ITEM);
			}
			const refinable = [...packGear, ...equippedGear].filter(
				(item) => Blacksmith.canRefine(item));
			if (refinable.length !== 0)
			{
				await Typewriter.TypeInstant("Refinable: " + refinable.map((item) =>
					item.name + " -> " + Blacksmith.refinedName(item) + " ("
					+ Money.describeCopper(Blacksmith.refineCost(item) ?? 0) + ")").join(", "),
					Style.ITEM);
			}
			await this.printActionOptions("[buy <name or number> / sell <name> / refine <name> / talk / leave]");
			this.setActions(["talk", "leave"]);
			const purseCopper = this.character.inventory.coins().totalCopper();
			const rows: ClickableItem[] = [];
			for (const item of stock)
			{
				const price = this.town().benSellPriceCopper(item);
				rows.push({ label: "Buy " + item.name,
					detail: Money.describeCopper(price),
					command: "buy " + item.name.toLowerCase(),
					disabled: purseCopper < price,
					disabledReason: purseCopper < price ? "can't afford it" : undefined });
			}
			for (const group of groupItems(packGear))
			{
				rows.push({ label: "Sell " + group.label,
					detail: "Ben pays " + Money.describeCopper(
						this.town().benBuyPriceCopper(group.item) ?? 0) + " each",
					command: "sell " + group.item.name.toLowerCase() });
			}
			for (const item of refinable)
			{
				const cost = Blacksmith.refineCost(item) ?? 0;
				rows.push({ label: "Refine " + item.name + " -> " + Blacksmith.refinedName(item),
					detail: Money.describeCopper(cost),
					command: "refine " + item.name.toLowerCase(),
					disabled: purseCopper < cost,
					disabledReason: purseCopper < cost ? "can't afford it" : undefined });
			}
			this.setClickable("Ben's forge -- buy / sell / refine", rows);
			this.emitServiceContext(TownNpc.BEN, rows);
			this.emitTownMap();
			const input = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter(); await this.town().save(); return;
			}
			const text = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done" || text === "exit")
			{
				await this.saveCharacter(); await this.town().save(); return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.BEN)!))
			{
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.BEN)!))
			{
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.BEN, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.BEN);
			} else if (text.startsWith("buy "))
			{
				const wanted = text.substring(4).replace(/^the /, "").trim();
				let item: Item | null = null;
				const index = parseInt(wanted, 10) - 1;
				if (!Number.isNaN(index) && index >= 0 && index < stock.length
						&& String(index + 1) === wanted)
				{
					item = stock[index];
				} else
				{
					item = Items.matchIn(stock, wanted).item;
				}
				await Typewriter.Type(item !== null
					? this.town().buyFromBen(this.character, item)
					: "\"Not on my rack, " + this.character.name + ".\"", Style.ITEM);
			} else if (text.startsWith("sell "))
			{
				const wanted = text.substring(5).replace(/^the /, "").trim();
				const match = Items.matchIn(this.character.inventory.items, wanted);
				await Typewriter.Type(match.item !== null
					? this.town().sellToBen(this.character, match.item)
					: "\"Nothing by that name in your pack, " + this.character.name
						+ ". Unequip it first if you're wearing it.\"", Style.CURRENCY);
			} else if (text.startsWith("refine "))
			{
				const wanted = text.substring(7).replace(/^the /, "").trim();
				const candidates = [...this.character.inventory.items,
					...this.character.inventory.equipped()];
				const match = Items.matchIn(candidates, wanted);
				if (match.item !== null)
				{
					await Typewriter.Type(this.town().refineWithBen(this.character, match.item), Style.ITEM);
					this.character.recalculateAC();
				} else
				{
					await Typewriter.Type(match.ambiguous.length === 0
						? "\"You don't have that, " + this.character.name + ".\""
						: "\"Which one? " + Game.namesOf(match.ambiguous) + "\"", Style.WARNING);
				}
			} else
			{
				await Typewriter.Type("Try: buy longsword, sell dagger, refine longsword, talk, or leave.", Style.WARNING);
			}
			await this.saveCharacter(); await this.town().save();
			if (!await this.pauseAndClear()) { return; }
		}
	}

	private async merchantScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().alive(TownNpc.ROSE))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ROSE,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name), Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ROSE,
				TownDialogue.greeting(TownNpc.ROSE, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		await Typewriter.Type(this.town().tierHint(this.character), Style.NPC);
		if (this.town().marketDuoPresent())
		{
			await Typewriter.Type("Rose nods toward the market, tight-lipped. \"Lawrence "
					+ "and Holo are back, " + this.character.name + ", selling a tier "
					+ "above my shelves for pocket change and foreign coin talk. "
					+ "Buy cheap if you like. I will still be here when they are gone.\"", Style.NPC);
		}
		if (this.town().pendingRestockNotice)
		{
			this.town().pendingRestockNotice = false;
			await Typewriter.Type(this.town().restockAnnouncement(this.character.name),
					Style.NPC);
			await this.town().save();
		}
		while (true)
		{
			if (!this.town().alive(TownNpc.ROSE) || this.character.health.current < 1)
			{
				return;
			}
			let stockNames: string[] = this.town().stockListings();
			// The stock list prints instantly -- no typewriter crawl.
			await Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (stockNames.length === 0)
			{
				await Typewriter.TypeInstant("The shelves are bare. Everything there was, is sold.",
						Style.WARNING);
			}
			for (let i = 0; i < stockNames.length; i++)
			{
				let item: Item = Items.byName(stockNames[i])!;
				await Typewriter.TypeInstant("  " + (i + 1) + ". " + item.name + " "
						+ this.town().stockNotation(item.name) + " -- "
						+ Money.describeCopper(this.town().buyPriceCopper(item)) + " each",
						Style.PRICE);
			}
			if (this.character.inventory.items.length !== 0)
			{
				let sellable: string[] = [];
				for (const group of groupItems(this.character.inventory.items))
				{
					sellable.push(group.label + " (" + Money.describeCopper(
							this.town().sellPriceCopper(group.item)) + " each)");
				}
				await Typewriter.TypeInstant("In your pack (Rose buys): " + sellable.join(", "),
						Style.ITEM);
			}
			await this.printActionOptions("[buy <name or number> / sell <name> / talk / leave]");
			this.setActions(["talk", "leave"]);
			let shopItems: ClickableItem[] = [];
			let purseCopper: number = this.character.inventory.coins().totalCopper();
			for (const name of this.town().stockListings())
			{
				let item: Item = Items.byName(name)!;
				let price: number = this.town().buyPriceCopper(item);
				let stock: number = this.town().stockQuantity(name);
				shopItems.push({
					label: "Buy " + item.name,
					detail: this.town().stockNotation(name) + " -- "
						+ Money.describeCopper(price)
						+ (Gear.def(item.name) === null ? "" : " \u00b7 " + (Gear.def(item.name) as Gear.Def).detail),
					command: "buy " + item.name.toLowerCase(),
					disabled: stock <= 0 || purseCopper < price,
					disabledReason: stock <= 0 ? "sold out"
						: purseCopper < price ? "can't afford it" : undefined,
				});
			}
			for (const group of groupItems(this.character.inventory.items))
			{
				shopItems.push({
					label: "Sell " + group.label,
					detail: "Rose pays " + Money.describeCopper(
						this.town().sellPriceCopper(group.item)) + " each",
					command: "sell " + group.item.name.toLowerCase(),
				});
			}
			this.setClickable("Rose's shop -- buy / sell from pack", shopItems);
			this.emitServiceContext(TownNpc.ROSE, shopItems);
			this.emitTownMap();
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done"
					|| text === "exit")
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ROSE)!))
			{
				// Quest log / turn-in inside the service menu.
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ROSE)!))
			{
				// Steal/attack resolved (or combat happened).
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.ROSE, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.ROSE);
			} else if (text.startsWith("buy "))
			{
				let wanted: string = text.substring(4).replace(/^the /, "").trim();
				let item: Item | null = null;
				let match: Items.Match | null = null;
				let stock: Item[] = [];
				for (const name of stockNames)
				{
					stock.push(Items.byName(name)!);
				}
				try
				{
					let index: number = parseIntStrict(wanted) - 1;
					if (index >= 0 && index < stock.length)
					{
						item = stock[index];
					}
				} catch
				{
					match = Items.matchIn(stock, wanted);
					item = match.item;
				}
				if (item !== null)
				{
					await Typewriter.Type(this.town().buyFromRose(this.character, item), Style.ITEM);
				} else if (match !== null && match.ambiguous.length !== 0)
				{
					let options: string[] = [];
					for (const candidate of match.ambiguous)
					{
						options.push((stock.indexOf(candidate) + 1) + ". " + candidate.name);
					}
					await Typewriter.Type("\"Which one, " + this.character.name + "? "
							+ options.join(", ") + " -- buy the number.\"", Style.WARNING);
				} else
				{
					await Typewriter.Type("\"I don't stock that, " + this.character.name
							+ ". What you see is what exists.\"", Style.WARNING);
				}
			} else if (text.startsWith("sell "))
			{
				let wanted: string = text.substring(5).replace(/^the /, "").trim();
				let match: Items.Match = Items.matchIn(this.character.inventory.items, wanted);
				if (match.item !== null)
				{
					let sellPrice: number = this.town().sellPriceCopper(match.item);
					let sold: string = this.town().sellToRose(this.character, match.item);
					await Typewriter.Type(sold, Style.CURRENCY);
					if (sold.startsWith("You sell"))
					{
						await this.printQuestMessages(Quests.event(this.town(), this.character,
								"SELL", "", sellPrice));
					}
				} else if (match.ambiguous.length !== 0)
				{
					await Typewriter.Type("\"Which one, " + this.character.name + "? "
							+ Game.namesOf(match.ambiguous) + " -- be more specific.\"", Style.WARNING);
				} else
				{
					await Typewriter.Type("\"Nothing by that name in your pack, " + this.character.name
							+ ". Unequip it first if you're wearing it.\"", Style.WARNING);
				}
			} else
			{
				await Typewriter.Type("Try: buy leather breastplate, buy 3, sell dagger, talk, or leave.",
						Style.WARNING);
			}
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
	}

	// ------------------------------------------------------------------
	// Elior's bank
	// ------------------------------------------------------------------

	/** Parse "10 gp", "5 ep 3 sp", "100 copper" into exact coins, or null. */
	private parseCoins(text: string): Coins | null {
		let parts: string[] = text.trim().toLowerCase().split(/\s+/);
		if (parts.length === 0 || parts.length % 2 !== 0)
		{
			return null;
		}
		let coins: Coins = new Coins();
		for (let i = 0; i < parts.length; i += 2)
		{
			let amount: number;
			try
			{
				amount = parseIntStrict(parts[i]);
			} catch
			{
				return null;
			}
			let denom: number = Coins.denomination(parts[i + 1]);
			if (amount < 0 || denom < 0)
			{
				return null;
			}
			coins.add(denom, amount);
		}
		return coins;
	}

	private async bankScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().alive(TownNpc.ELIOR))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ELIOR,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name), Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ELIOR,
				TownDialogue.greeting(TownNpc.ELIOR, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!this.town().alive(TownNpc.ELIOR) || this.character.health.current < 1)
			{
				return;
			}
			await Typewriter.TypeInstant("\nYour purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			if (this.character.bankAccess)
			{
				await Typewriter.TypeInstant("Account balance: " + this.town().bankBalance.describe()
						+ " (" + this.town().bankBalance.describeWeight() + ")", Style.CURRENCY);
			} else
			{
				await Typewriter.TypeInstant((this.town().bankAccountOpen
						? "The vault holds what earlier faces stored, "
								+ this.character.name + ". Access for a new face costs "
						: "No account yet. Opening one costs ")
						+ Money.describeCopper(this.town().feeCopper(TownNpc.ELIOR,
								Town.BANK_ACCOUNT_FEE_COPPER))
						+ " -- per character, like Erika's room. "
						+ "The balance itself outlives characters.", Style.PRICE);
			}
			await this.printActionOptions(this.character.bankAccess
					? "[deposit <coins|all> / withdraw <coins|all> / convert all / "
						+ "convert <coins> to <unit> / talk / leave]"
					: "[open account / convert all / convert <coins> to <unit> / "
						+ "talk / leave]");
			// Re-set every loop: buttons must survive every bank
			// action (open/deposit/withdraw/convert/talk/invalid).
			this.setActions(this.character.bankAccess
				? ["deposit all", "withdraw all", "convert all", "talk", "leave"]
				: ["open account", "convert all", "talk", "leave"]);
			this.setClickable("", null);
			this.emitServiceContext(TownNpc.ELIOR, []);
			this.emitTownMap();
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done"
					|| text === "exit")
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ELIOR)!))
			{
				// Quest log / turn-in inside the service menu.
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ELIOR)!))
			{
				// Resolved.
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.ELIOR, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.ELIOR);
			} else if (text === "open account" || text === "account"
					|| text === "open")
			{
				await this.openBankAccount();
			} else if (text.startsWith("deposit"))
			{
				await this.bankDeposit(text.substring("deposit".length).trim());
			} else if (text.startsWith("withdraw"))
			{
				await this.bankWithdraw(text.substring("withdraw".length).trim());
			} else if (text.startsWith("convert") || text.startsWith("break"))
			{
				await this.bankConvert(text);
			} else
			{
				await Typewriter.Type("Try: open account, deposit 10 gp, deposit all, withdraw 5 ep, "
						+ "convert all, convert 1 pp to ep, talk, leave.", Style.WARNING);
			}
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
	}

	private async openBankAccount(): Promise<void> {
		if (this.character.bankAccess)
		{
			await Typewriter.Type("\"You already have access, " + this.character.name
					+ ". Your fee is paid; the balance is yours to use.\"", Style.NPC);
			return;
		}
		let fee: number = this.town().feeCopper(TownNpc.ELIOR, Town.BANK_ACCOUNT_FEE_COPPER);
		let purse: Coins = this.character.inventory.coins();
		let transaction: Coins.Transaction | null = Coins.pay(purse, this.town().bankReserve, fee);
		if (transaction === null)
		{
			await Typewriter.Type("\"" + Money.describeCopper(fee) + ", " + this.character.name
					+ ". Your purse, or my ability to make change, says otherwise.\"",
					Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.character.bankAccess = true;
		this.town().bankAccountOpen = true;
		await Typewriter.Type("Bank access granted for " + Money.describeCopper(fee) + ". "
				+ transaction.describe("You hand over")
				+ " Whatever you store here survives you, " + this.character.name + ".",
				Style.CURRENCY);
	}

	private async bankDeposit(argument: string): Promise<void> {
		if (!this.character.bankAccess)
		{
			await Typewriter.Type("\"No access, no deposits, " + this.character.name
					+ ". Five gold for your face; the balance keeps. "
					+ "Conversion is free either way.\"", Style.WARNING);
			return;
		}
		let purse: Coins = this.character.inventory.coins();
		let deposit: Coins | null = argument === "all" ? purse.copy() : this.parseCoins(argument);
		if (deposit === null || deposit.isEmpty())
		{
			await Typewriter.Type("Deposit what? Try: deposit 10 gp, deposit 5 ep 3 sp, deposit all.",
					Style.WARNING);
			return;
		}
		if (!purse.subtractAll(deposit))
		{
			await Typewriter.Type("\"You don't have those exact coins, " + this.character.name
					+ ". I count what is, not what should be.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.town().bankBalance.addAll(deposit);
		await Typewriter.Type("Deposited " + deposit.describe() + ". Balance: "
				+ this.town().bankBalance.describe() + ".", Style.CURRENCY);
		await this.printQuestMessages(Quests.refreshProgress(this.town(), this.character));
	}

	private async bankWithdraw(argument: string): Promise<void> {
		if (!this.character.bankAccess)
		{
			await Typewriter.Type("\"No access, nothing to withdraw, " + this.character.name
					+ ". Five gold opens the vault to you.\"",
					Style.WARNING);
			return;
		}
		let purse: Coins = this.character.inventory.coins();
		if (argument === "all")
		{
			let all: Coins = this.town().bankBalance.copy();
			purse.addAll(all);
			this.town().bankBalance.clear();
			this.character.inventory.setCoins(purse);
			await Typewriter.Type("Withdrew everything: " + all.describe() + ". Purse: "
					+ Money.describePurse(this.character.inventory) + ".", Style.CURRENCY);
			return;
		}
		let wanted: Coins | null = this.parseCoins(argument);
		if (wanted === null || wanted.isEmpty())
		{
			await Typewriter.Type("Withdraw what? Try: withdraw 10 gp, withdraw 5 ep, withdraw all.",
					Style.WARNING);
			return;
		}
		if (this.town().bankBalance.subtractAll(wanted))
		{
			purse.addAll(wanted);
			this.character.inventory.setCoins(purse);
			await Typewriter.Type("Withdrew " + wanted.describe() + ". Balance: "
					+ this.town().bankBalance.describe() + ".", Style.CURRENCY);
			return;
		}
		// Exact denominations not in the balance: pay the value out of
		// the balance, breaking coins against Elior's reserve.
		let amount: number = wanted.totalCopper();
		let balance: Coins = this.town().bankBalance;
		let exact: Coins | null = Coins.exactFrom(balance, amount, false);
		if (exact !== null)
		{
			balance.subtractAll(exact);
			purse.addAll(exact);
			this.character.inventory.setCoins(purse);
			await Typewriter.Type("Withdrew " + exact.describe() + " (same value, "
					+ this.character.name + "). Balance: " + balance.describe() + ".",
					Style.CURRENCY);
			return;
		}
		// Simulate first: value moves balance -> reserve (with change),
		// then canonical coins reserve -> player. Refuse before touching
		// anything if the reserve can't supply them.
		let received: Coins = Coins.canonical(amount);
		let reserveProbe: Coins = this.town().bankReserve.copy();
		let balanceProbe: Coins = balance.copy();
		if (Coins.payout(balanceProbe, reserveProbe, amount) === null
				|| !reserveProbe.subtractAll(received))
		{
			await Typewriter.Type("\"I cannot break that cleanly today, " + this.character.name
					+ ". Withdraw exact coins instead.\"", Style.WARNING);
			return;
		}
		Coins.payout(balance, this.town().bankReserve, amount);
		this.town().bankReserve.subtractAll(received);
		purse.addAll(received);
		this.character.inventory.setCoins(purse);
		await Typewriter.Type("Withdrew " + received.describe() + ". Balance: "
				+ this.town().bankBalance.describe() + ".", Style.CURRENCY);
	}

	private async bankConvert(text: string): Promise<void> {
		let purse: Coins = this.character.inventory.coins();
		let argument: string = text.replace(/^(convert|break)\s*/, "").trim();
		if (argument === "all" || argument.length === 0)
		{
			// Whole purse to highest denominations, swapped with reserve.
			let value: number = purse.totalCopper();
			let fee: number = this.town().opinion(TownNpc.ELIOR) <= -20 ? Math.max(1, Math.trunc(value / 20)) : 0;
			let received: Coins = Coins.canonical(value - fee);
			if (!this.town().bankReserve.subtractAll(received))
			{
				await Typewriter.Type("\"My reserve can't cover that conversion today, "
						+ this.character.name + ". Smaller amounts.\"", Style.WARNING);
				return;
			}
			this.town().bankReserve.addAll(purse);
			this.character.inventory.setCoins(received);
			await Typewriter.Type("Elior counts, swaps, counts again. Your purse is now "
					+ received.describe() + " (" + received.describeWeight() + ")"
					+ (fee > 0 ? ", less a " + Money.describeCopper(fee) + " fee." : "."),
					Style.CURRENCY);
			return;
		}
		// convert <coins> to <unit>  /  break <coins> into <unit>
		let sides: string[] = argument.split(/\s+(?:to|into)\s+/);
		if (sides.length !== 2)
		{
			await Typewriter.Type("Try: convert all, convert 1 pp to ep, convert 100 sp to gp, "
					+ "break 1 gp into sp.", Style.WARNING);
			return;
		}
		let given: Coins | null = this.parseCoins(sides[0]);
		let target: number = Coins.denomination(sides[1].trim());
		if (given === null || given.isEmpty() || target < 0)
		{
			await Typewriter.Type("Try: convert 1 pp to ep, convert 100 sp to gp.", Style.WARNING);
			return;
		}
		let value: number = given.totalCopper();
		if (value % Coins.VALUES[target] !== 0)
		{
			await Typewriter.Type("\"" + given.describe() + " doesn't divide evenly into "
					+ Coins.NAMES[target] + ", " + this.character.name
					+ ". I do not round. I never round.\"", Style.WARNING);
			return;
		}
		let received: Coins = new Coins();
		received.set(target, Math.trunc(value / Coins.VALUES[target]));
		if (!purse.subtractAll(given))
		{
			await Typewriter.Type("\"You don't have those exact coins, " + this.character.name + ".\"",
					Style.WARNING);
			return;
		}
		if (!this.town().bankReserve.subtractAll(received))
		{
			await Typewriter.Type("\"My reserve is short on " + Coins.NAMES[target] + " today, "
					+ this.character.name + ".\"", Style.WARNING);
			return;
		}
		this.town().bankReserve.addAll(given);
		purse.addAll(received);
		this.character.inventory.setCoins(purse);
		await Typewriter.Type("Converted " + given.describe() + " into " + received.describe()
				+ ". Purse: " + Money.describePurse(this.character.inventory) + ".",
				Style.CURRENCY);
	}

	// ------------------------------------------------------------------
	// Erika's inn
	// ------------------------------------------------------------------

	private async innScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().alive(TownNpc.ERIKA))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ERIKA,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name), Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ERIKA,
				this.character.isFallenPaladin() ? TownDialogue.Situation.FALLEN_PALADIN
						: TownDialogue.greeting(TownNpc.ERIKA, this.town(), this.knownFace),
				this.town(), this.character.name), Style.NPC);
		while (true)
		{
			if (!this.town().alive(TownNpc.ERIKA) || this.character.health.current < 1)
			{
				return;
			}
			if (this.character.innRoomAccess)
			{
				await Typewriter.TypeInstant("\nThe room upstairs is yours, " + this.character.name
						+ ". Stored there: "
						+ (this.town().innStorage.length === 0 ? "nothing yet"
								: nameListText(this.town().innStorage))
						+ ".", Style.ITEM);
			} else
			{
				await Typewriter.TypeInstant("\nThe room upstairs costs "
						+ Money.describeCopper(this.town().feeCopper(TownNpc.ERIKA,
								Town.INN_ROOM_FEE_COPPER))
						+ " for your lifetime, " + this.character.name
						+ ". Stored things outlive guests; access doesn't.", Style.PRICE);
			}
			await Typewriter.TypeInstant("Your purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			// Erika's menu: finite food/drink, refreshed whenever
			// Rose restocks. Food heals less than potions, costs
			// far less, and travels in the pack.
			let menuNames: string[] = [...this.town().innFoodStock.keys()];
			await Typewriter.TypeInstant("\"Kitchen's open, " + this.character.name
					+ ". Eat here or take it downstairs with you.\"",
					Style.NPC);
			for (let i = 0; i < menuNames.length; i++)
			{
				let dish: Item = Items.byName(menuNames[i])!;
				let def: Gear.Def | null = Gear.def(dish.name);
				await Typewriter.TypeInstant("  " + (i + 1) + ". " + dish.name
						+ " " + this.town().innFoodNotation(dish.name) + " -- "
						+ Money.describeCopper(this.town().innFoodPriceCopper(dish))
						+ (def === null ? "" : " (" + def.detail + ")"),
						Style.PRICE);
			}
			await this.printActionOptions(this.character.innRoomAccess
					? "[buy <food> / eat <food> / enter room / rest / talk / leave]"
					: "[buy <food> / eat <food> / enter room / rent room / rest / talk / leave]");
			this.setActions(this.character.innRoomAccess
					? ["enter room", "rest", "talk", "leave"]
					: ["enter room", "rent room", "rest", "talk", "leave"]);
			let innItems: ClickableItem[] = [];
			let innPurse: number = this.character.inventory.coins().totalCopper();
			for (const name of menuNames)
			{
				let dish: Item = Items.byName(name)!;
				let price: number = this.town().innFoodPriceCopper(dish);
				let stock: number = this.town().innFoodQuantity(name);
				let def: Gear.Def | null = Gear.def(name);
				innItems.push({
					label: "Buy " + dish.name,
					detail: this.town().innFoodNotation(name) + " -- "
							+ Money.describeCopper(price)
							+ (def === null ? "" : " \u00b7 " + def.detail),
					command: "buy " + dish.name.toLowerCase(),
					disabled: stock <= 0 || innPurse < price,
					disabledReason: stock <= 0 ? "sold out"
							: innPurse < price ? "can't afford it" : undefined,
				});
			}
			for (const group of groupItems(this.character.inventory.items))
			{
				if (Gear.isFood(group.item))
				{
					innItems.push({
						label: "Eat " + group.label,
						detail: "in your pack \u00b7 "
								+ (Gear.def(group.item.name)?.detail ?? ""),
						command: "eat " + group.item.name.toLowerCase(),
					});
				}
			}
			this.setClickable("Erika's inn -- kitchen menu", innItems);
			this.emitServiceContext(TownNpc.ERIKA, innItems);
			this.emitTownMap();
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done"
					|| text === "exit")
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ERIKA)!))
			{
				// Quest log / turn-in inside the service menu.
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ERIKA)!))
			{
				// Resolved.
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.ERIKA, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.ERIKA);
			} else if (text.startsWith("buy "))
			{
				let wanted: string = text.substring(4).replace(/^the /, "").trim();
				let menu: Item[] = [...this.town().innFoodStock.keys()]
						.map((name) => Items.byName(name)!);
				let dish: Item | null = null;
				try
				{
					let index: number = parseIntStrict(wanted) - 1;
					if (index >= 0 && index < menu.length)
					{
						dish = menu[index];
					}
				} catch
				{
					dish = Items.matchIn(menu, wanted).item;
				}
				if (dish !== null)
				{
					await Typewriter.Type(this.town().buyFromInn(this.character, dish),
							Style.ITEM);
				} else
				{
					await Typewriter.Type("\"Not on the menu, " + this.character.name
							+ ". What you see is what the pot holds.\"",
							Style.WARNING);
				}
			} else if (text.startsWith("eat") || text.startsWith("use ")
					|| text.startsWith("drink "))
			{
				await this.useTownItem(text.replace(/^(eat|use|drink)\s+/, "")
						.replace(/^the /, "").trim());
			} else if (text === "rest" || text === "long rest" || text === "sleep")
			{
				await this.restAtInn();
			} else if (text === "room" || text === "enter room"
					|| text === "enter inn room" || text === "upstairs"
					|| text === "go upstairs")
			{
				// Upstairs is its own tile: leave the inn menu for it.
				if (await this.enterInnRoom())
				{
					await this.saveCharacter();
					await this.town().save();
					return;
				}
			} else if (text === "rent room" || text === "rent" || text === "pay")
			{
				await this.rentInnRoom();
			} else if (text.startsWith("store") || text.startsWith("retrieve")
					|| text.startsWith("take "))
			{
				await Typewriter.Type("\"Storage is upstairs in your room, "
						+ this.character.name + " -- 'enter room'.\"", Style.WARNING);
			} else
			{
				await Typewriter.Type("Try: buy hearty stew, eat rations, enter room, rent room, rest, talk, leave.",
						Style.WARNING);
			}
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
	}

	/**
	 * Go upstairs to the inn room tile. Paid access always enters --
	 * even if Erika is dead, the room was bought for your lifetime.
	 * Without access: Erika alive prompts at the door (pay the
	 * lifetime fee, then enter); Erika dead means the room is
	 * locked forever for this character (no one left to pay), and
	 * anything stored there was already left in the common room
	 * when she died, so nothing is trapped.
	 */
	private async enterInnRoom(): Promise<boolean> {
		if (!this.character.innRoomAccess)
		{
			if (!this.town().alive(TownNpc.ERIKA))
			{
				await Typewriter.Type("The door upstairs is locked. No one is left "
						+ "to rent the room to you -- and whatever was stored "
						+ "there was left here in the common room when Erika "
						+ "died.", Style.WARNING);
				return false;
			}
			let fee: number = this.town().feeCopper(TownNpc.ERIKA,
				Town.INN_ROOM_FEE_COPPER);
			await Typewriter.Type("\"The room upstairs is " + Money.describeCopper(fee)
					+ " for your lifetime, " + this.character.name
					+ ". Storage that outlives guests. Pay and go up? "
					+ "[yes / no]\"" , Style.NPC);
			this.setActions(["yes", "no"]);
			let answer: string | null = await this.readLine();
			if (answer === null
					|| !(answer.trim().toLowerCase() === "yes"
						|| answer.trim().toLowerCase() === "y"))
			{
				await Typewriter.Type("\"Suit yourself. The common room's warm "
						+ "enough.\"", Style.NPC);
				return false;
			}
			await this.rentInnRoom();
			if (!this.character.innRoomAccess)
			{
				return false; // couldn't pay
			}
		}
		this.character.townTile = TownMap.INN_ROOM.id;
		if (!this.character.visitedTiles.includes(TownMap.INN_ROOM.id))
		{
			this.character.visitedTiles.push(TownMap.INN_ROOM.id);
		}
		return true;
	}

	/**
	 * Commands inside the inn room tile. 0 = stay, 1 = went back
	 * downstairs, 2 = saved and quit. No inn services, no Erika, no
	 * Lamp, no steal/attack up here -- just storage, pack, rest.
	 */
	private async handleInnRoomCommand(choice: string,
			enteredFrom: Direction | null): Promise<number> {
		if (choice === "back" || choice === "leave" || choice === "exit"
				|| choice === "downstairs" || choice === "go downstairs"
				|| choice === "south" || choice === "walk south"
				|| choice === "go south" || choice === "return")
		{
			this.character.townTile = TownMap.INN.id;
			this.setClickable("", null);
			return 1;
		}
		if (choice === "look" || choice === "look around" || choice === "l")
		{
			if (!this.character.lookedTiles.includes(TownMap.INN_ROOM.id))
			{
				this.character.lookedTiles.push(TownMap.INN_ROOM.id);
			}
			await this.describeTile(TownMap.INN_ROOM, enteredFrom, true);
			return 0;
		}
		if (choice.startsWith("examine ") || choice.startsWith("x ")
				|| choice.startsWith("inspect "))
		{
			let target: string = choice.replace(/^(examine|x|inspect)\s+/, "")
					.replace(/^the /, "").trim();
			await this.examineTown(TownMap.INN_ROOM, target);
			return 0;
		}
		if (choice === "examine" || choice === "x")
		{
			await Typewriter.Type("Examine what? The bed, the chest, the door, "
					+ "the window.", Style.WARNING);
			return 0;
		}
		if (choice === "map")
		{
			this.io.clearScreen();
			this.io.setMap?.(MapView.town(this.town().name,
				this.character.visitedTiles, this.character.townTile));
			await Typewriter.TypeInstant(MapView.ascii(MapView.town(
				this.town().name, this.character.visitedTiles,
				this.character.townTile)), Style.EXIT);
			return 0;
		}
		if (choice === "quests" || choice === "journal"
				|| choice === "abandon" || choice.startsWith("abandon "))
		{
			await this.handleQuestCommand(choice, TownMap.INN_ROOM);
			return 0;
		}
		if (choice.startsWith("store "))
		{
			await this.storeAtInn(choice.substring(6).replace(/^the /, "").trim());
			return 0;
		}
		if (choice === "store")
		{
			await Typewriter.Type("Store what? 'store <item>' -- or tap one in "
					+ "your pack list.", Style.WARNING);
			return 0;
		}
		if (choice.startsWith("retrieve ") || choice.startsWith("take "))
		{
			await this.retrieveFromInn(choice.replace(/^(retrieve|take)\s+/, "")
					.replace(/^the /, "").trim());
			return 0;
		}
		if (choice === "retrieve" || choice === "take")
		{
			await Typewriter.Type("Retrieve what? 'retrieve <item>' -- or tap one "
					+ "in the chest list.", Style.WARNING);
			return 0;
		}
		if (choice === "inventory" || choice === "inv" || choice === "i")
		{
			this.io.clearScreen();
			await Exploration.printInventory(this.character);
			return 0;
		}
		if (choice === "character" || choice === "stats" || choice === "sheet")
		{
			this.io.clearScreen();
			await Exploration.printCharacter(this.character);
			return 0;
		}
		if (choice === "equip" || choice === "equipment" || choice === "gear")
		{
			await this.equipScreen();
			return 0;
		}
		if (choice.startsWith("equip ") || choice.startsWith("unequip "))
		{
			if (choice.startsWith("unequip "))
			{
				await Typewriter.Type(this.character.inventory.unequip(
					choice.substring(8).replace(/^the /, "").trim()),
					Style.ITEM);
			} else
			{
				let wanted: string = choice.substring(6)
					.replace(/^the /, "").trim();
				let offHand: boolean = wanted.endsWith(" off hand");
				if (offHand)
				{
					wanted = wanted.substring(0, wanted.length - 9).trim();
				}
				let match: Items.Match = Items.matchIn(
					this.character.inventory.items, wanted);
				if (match.item !== null)
				{
					await Typewriter.Type(offHand
						? this.character.inventory.EquipOffHand(match.item)
						: this.character.inventory.equip(match.item),
						Style.ITEM);
				} else
				{
					await Typewriter.Type(match.ambiguous.length === 0
						? "Nothing by that name in your pack."
						: "Which one? " + Game.namesOf(match.ambiguous)
							+ " -- be more specific.", Style.WARNING);
				}
			}
			this.character.recalculateAC();
			return 0;
		}
		if (choice === "rest" || choice === "long rest" || choice === "sleep")
		{
			await this.restAtInn();
			return 0;
		}
		if (choice === "save" || choice === "save and quit" || choice === "quit"
				|| choice === "exit game")
		{
			await this.saveCharacter();
			await this.town().save();
			await Typewriter.Type("\nSaved in your room at the inn. See you soon, "
					+ this.character.name + ".");
			this.clearPanels();
			return 2;
		}
		if (Game.isTalkCommand(choice)
				|| Dialogue.parseAsk(choice, TownConversation.npcNames()) !== null
				|| choice.startsWith("give coin")
				|| choice === "lamp" || choice === "erika")
		{
			await Typewriter.Type("No one is up here but you. Erika and Lamp stay "
					+ "downstairs -- 'back' to the common room.", Style.WARNING);
			return 0;
		}
		if (choice.startsWith("steal") || choice.startsWith("attack")
				|| choice.startsWith("kill") || choice.startsWith("fight"))
		{
			await Typewriter.Type("No one to steal from or fight up here -- the "
					+ "room and everything in it is yours.", Style.WARNING);
			return 0;
		}
		if (choice === "inn" || choice === "innkeeper" || choice === "rent room"
				|| choice === "rent" || choice === "shop" || choice === "bank"
				|| choice === "spells" || choice === "spell shop"
				|| choice === "church" || choice === "heal"
				|| choice === "enter room" || choice === "room"
				|| choice === "upstairs")
		{
			await Typewriter.Type("That's downstairs (or across town). 'back' to "
					+ "the inn's common room first.", Style.WARNING);
			return 0;
		}
		if (choice === "help" || choice === "?")
		{
			this.io.clearScreen();
			await Typewriter.Type("Your room: 'store <item>' / 'retrieve <item>' "
					+ "move things between pack and chest, 'inventory', "
					+ "'equip', 'rest' restores slots/pool (not HP), "
					+ "'look around', 'examine <thing>', 'map', and 'back' "
					+ "returns downstairs to the inn.");
			return 0;
		}
		if (choice === "north" || choice === "east" || choice === "west"
				|| choice.startsWith("walk ") || choice.startsWith("go "))
		{
			await Typewriter.Type("The only way out is south, downstairs -- "
					+ "'back' or 'leave'.", Style.WARNING);
			return 0;
		}
		await Typewriter.Type("Try: store <item>, retrieve <item>, inventory, "
				+ "equip, rest, look around, or back.", Style.WARNING);
		return 0;
	}

	private async rentInnRoom(): Promise<void> {
		if (this.character.innRoomAccess)
		{
			await Typewriter.Type("\"Already yours, " + this.character.name
					+ ". For as long as you're you.\"", Style.NPC);
			return;
		}
		let fee: number = this.town().feeCopper(TownNpc.ERIKA, Town.INN_ROOM_FEE_COPPER);
		let purse: Coins = this.character.inventory.coins();
		let transaction: Coins.Transaction | null = Coins.pay(purse, this.town().innTill, fee);
		if (transaction === null)
		{
			await Typewriter.Type("\"" + Money.describeCopper(fee) + ", " + this.character.name
					+ ". Come back when your purse agrees.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.character.innRoomAccess = true;
		await Typewriter.Type("The room upstairs is yours, " + this.character.name + ". "
				+ transaction.describe("You hand over")
				+ " Whatever you store there stays, whatever happens to you.", Style.ITEM);
	}

	private async storeAtInn(wanted: string): Promise<void> {
		if (!this.character.innRoomAccess)
		{
			await Typewriter.Type(this.town().alive(TownNpc.ERIKA)
					? "\"Rent the room first, " + this.character.name
							+ ". Two gold, your lifetime.\""
					: "The room upstairs is locked, and no one is left to rent "
							+ "it to you.", Style.WARNING);
			return;
		}
		let match: Items.Match = Items.matchIn(this.character.inventory.items, wanted);
		if (match.item === null)
		{
			await Typewriter.Type(match.ambiguous.length === 0
					? "\"Nothing by that name in your pack, " + this.character.name
							+ ". Unequip it first if you're wearing it.\""
					: "\"Which one, " + this.character.name + "? " + Game.namesOf(match.ambiguous)
							+ " -- be more specific.\"",
					Style.WARNING);
			return;
		}
		removeValue(this.character.inventory.items, match.item);
		this.town().innStorage.push(match.item.name);
		await Typewriter.Type("Stored the " + match.item.name + " in your room. It'll be here, "
				+ this.character.name + ". Even if you aren't.", Style.ITEM);
	}

	private async retrieveFromInn(wanted: string): Promise<void> {
		if (!this.character.innRoomAccess)
		{
			await Typewriter.Type(this.town().alive(TownNpc.ERIKA)
					? "\"Rent the room first, " + this.character.name
							+ ". Two gold, your lifetime. What's stored stays "
							+ "stored until then.\""
					: "The room upstairs is locked, and no one is left to rent "
							+ "it to you. What was stored there was left here in "
							+ "the common room.", Style.WARNING);
			return;
		}
		let stored: Item[] = [];
		for (const name of this.town().innStorage)
		{
			stored.push(Items.byName(name)!);
		}
		let match: Items.Match = Items.matchIn(stored, wanted);
		if (match.item === null)
		{
			await Typewriter.Type(match.ambiguous.length === 0
					? "\"Nothing by that name in the room, " + this.character.name + ".\""
					: "\"Which one, " + this.character.name + "? " + Game.namesOf(match.ambiguous)
							+ " -- be more specific.\"",
					Style.WARNING);
			return;
		}
		if (Gear.isRevive(match.item) && this.character.carriesRevive()) {
			await Typewriter.Type("\"One charm to a soul, "
				+ this.character.name + " -- the stored one stays stored.\"",
				Style.WARNING);
			return;
		}
		removeValue(this.town().innStorage, match.item.name);
		this.character.inventory.items.push(match.item.copy());
		await Typewriter.Type("Retrieved the " + match.item.name + " from your room.", Style.ITEM);
	}

	/**
	 * Long rest in the inn room: slots/pool/features back, HP
	 * unchanged, and time passes to next dawn -- restock, market
	 * duo, garden, and every other clock system fire while you
	 * sleep (Town.sleepToDawn).
	 */
	private async restAtInn(): Promise<void> {
		if (!this.character.innRoomAccess)
		{
			// Paid access rests even if Erika is gone; without access
			// there is no one left to sell it once she's dead.
			await Typewriter.Type(this.town().alive(TownNpc.ERIKA)
					? "\"Rent the room first, " + this.character.name
							+ ". Two gold, your lifetime -- then rest whenever.\""
					: "The room upstairs is locked, and no one is left to rent "
							+ "it to you. No rest to be had here.", Style.WARNING);
			return;
		}
		let wasPoisoned: boolean = this.character.poisoned;
		this.character.longRest();
		this.town().sleepToDawn();
		await Typewriter.Type("You sleep upstairs and wake at dawn (" + this.town().timeLabel()
				+ "). Spell slots, Lay on Hands, and features are "
				+ (wasPoisoned ? "restored, and the poison sweats out of you" : "restored")
				+ ". HP stays " + this.character.health.current + "/"
				+ this.character.health.max + " -- Mousey heals wounds, for a sum. "
				+ "While you slept, town time passed: caravans, market stalls, "
				+ "and gardens kept their own schedules.",
				Style.HEALING);
		await this.saveCharacter();
		await this.town().save();
	}

	/** Ali's spell shop: finite scrolls, learn permanently if allowed. */
	private async spellShopScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().alive(TownNpc.ALI))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ALI,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name), Style.NPC);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.ALI,
				TownDialogue.greeting(TownNpc.ALI, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		if (!this.character.isCaster())
		{
			await Typewriter.Type("\"A " + this.character.className() + ", " + this.character.name
					+ "? Browse all you like. The words won't stick without the gift.\"",
					Style.NPC);
		}
		while (true)
		{
			if (!this.town().alive(TownNpc.ALI) || this.character.health.current < 1)
			{
				return;
			}
			await Typewriter.TypeInstant("\nScrolls (finite):", Style.TITLE);
			for (const entry of this.town().aliStock.entries())
			{
				let spell: Spells.Spell | null = Spells.byName(entry[0]);
				if (spell === null)
				{
					continue;
				}
				let known: boolean = this.character.knownSpells.includes(spell.name());
				let allowed: boolean = spell.onList(this.character.className())
						&& (spell.level() === 0
								|| this.character.spellSlotsMax()[spell.level() - 1] > 0);
				await Typewriter.TypeInstant("  " + spell.name() + " ("
						+ (spell.level() === 0 ? "cantrip" : "level " + spell.level()) + ") "
						+ this.town().aliStockNotation(spell.name()) + " -- "
						+ Money.describeCopper(this.town().feeCopper(TownNpc.ALI, spell.priceCopper()))
						+ " each"
						+ (known ? " [known]" : allowed ? "" : " [not for your class/level]")
						+ " " + spell.description(), Style.ITEM);
			}
			const enchantable = [...this.character.inventory.items,
					...this.character.inventory.equipped()]
					.filter((item) => item instanceof Weapon && item.damage !== "");
			if (enchantable.length !== 0)
			{
				await Typewriter.TypeInstant("Elemental enchants (fire/frost/storm/acid, "
						+ "any +N, +1d6 on a landed hit): " + enchantable.map((item) =>
							item.name + " " + Money.describeCopper(
								Enchantments.costCopper(item) ?? 0)).join(", ")
						+ ". 'enchant <weapon> fire'.", Style.ITEM);
			}
			await Typewriter.TypeInstant("Known: " + (this.character.knownSpells.length === 0 ? "none"
					: this.character.knownSpells.join(", ")), Style.COMMAND);
			await Typewriter.TypeInstant("Your purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			await this.printActionOptions("[learn <spell> / enchant <weapon> <element> / talk / leave]");
			this.setActions(["talk", "leave"]);
			let spellItems: ClickableItem[] = [];
			let purseCopper: number = this.character.inventory.coins().totalCopper();
			for (const entry of this.town().aliStock.entries())
			{
				let spell: Spells.Spell | null = Spells.byName(entry[0]);
				if (spell === null)
				{
					continue;
				}
				let price: number = this.town().feeCopper(TownNpc.ALI,
					spell.priceCopper());
				let known: boolean = this.character.knownSpells.includes(spell.name());
				let wrongClass: boolean = !spell.onList(this.character.className());
				let tooHigh: boolean = spell.level() > 0
					&& this.character.spellSlotsMax()[spell.level() - 1] <= 0;
				let soldOut: boolean = entry[1] <= 0;
				let cantAfford: boolean = purseCopper < price;
				spellItems.push({
					label: "Learn " + spell.name(),
					detail: (spell.level() === 0 ? "cantrip" : "level " + spell.level())
						+ " " + this.town().aliStockNotation(spell.name())
						+ " -- " + Money.describeCopper(price),
					command: "learn " + spell.name().toLowerCase(),
					disabled: soldOut || known || wrongClass || tooHigh || cantAfford,
					disabledReason: soldOut ? "sold out"
						: known ? "already known"
						: wrongClass ? "not on your class list"
						: tooHigh ? "beyond your level for now"
						: cantAfford ? "can't afford it" : undefined,
				});
			}
			for (const item of enchantable)
			{
				const cost = Enchantments.costCopper(item) ?? 0;
				for (const element of Enchantments.ELEMENTS)
				{
					const word = element.word === "Flaming" ? "fire"
							: element.word.toLowerCase();
					const already = Enchantments.of(item)?.word === element.word;
					spellItems.push({
						label: "Enchant " + item.name + " (" + word + ")",
						detail: Money.describeCopper(cost) + " -- +1d6 "
								+ element.damageType + " on a landed hit",
						command: "enchant " + item.name.toLowerCase() + " " + word,
						disabled: already || purseCopper < cost,
						disabledReason: already ? "already that element"
							: purseCopper < cost ? "can't afford it" : undefined,
					});
				}
			}
			this.setClickable("Ali's scrolls -- learn / enchant", spellItems);
			this.emitServiceContext(TownNpc.ALI, spellItems);
			this.emitTownMap();
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done")
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.ALI)!))
			{
				// Quest log / turn-in inside the service menu.
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.ALI)!))
			{
				// Resolved.
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.ALI, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.ALI);
			} else if (text === "enchant" || text.startsWith("enchant "))
			{
				await this.enchantWithAli(text.substring("enchant".length).trim());
			} else if (text.startsWith("learn ") || text.startsWith("buy "))
			{
				await this.learnSpell(text.replace(/^(learn|buy)\s+/, "").trim());
			} else
			{
				await Typewriter.Type("Try: learn fire bolt, enchant longsword fire, talk, leave.", Style.WARNING);
			}
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
	}

	private async learnSpell(wanted: string): Promise<void> {
		let spell: Spells.Spell | null = null;
		for (const name of this.town().aliStock.keys())
		{
			if (name.toLowerCase() === (wanted).toLowerCase() && (this.town().aliStock.get(name) ?? 0) > 0)
			{
				spell = Spells.byName(name);
			}
		}
		if (spell === null)
		{
			await Typewriter.Type("\"No scroll by that name, " + this.character.name
					+ ". Finite stock, remember.\"", Style.WARNING);
			return;
		}
		if (this.character.knownSpells.includes(spell.name()))
		{
			await Typewriter.Type("\"You already know " + spell.name() + ", "
					+ this.character.name + ".\"", Style.WARNING);
			return;
		}
		if (!spell.onList(this.character.className()))
		{
			await Typewriter.Type("\"" + spell.name() + " isn't on the " + this.character.className()
					+ " list, " + this.character.name + ". I won't sell you words that "
					+ "won't stick.\"", Style.WARNING);
			return;
		}
		if (spell.level() > 0 && this.character.spellSlotsMax()[spell.level() - 1] <= 0)
		{
			await Typewriter.Type("\"Level " + spell.level() + " magic is beyond you yet, "
					+ this.character.name + ". Come back stronger.\"", Style.WARNING);
			return;
		}
		let price: number = this.town().feeCopper(TownNpc.ALI, spell.priceCopper());
		let purse: Coins = this.character.inventory.coins();
		let transaction: Coins.Transaction | null = Coins.pay(purse, this.town().aliTill, price);
		if (transaction === null)
		{
			await Typewriter.Type("\"" + Money.describeCopper(price) + ", " + this.character.name
					+ ". Knowledge has a price.\"", Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.town().aliStock.set(spell.name(), (this.town().aliStock.get(spell.name()) ?? 0) + (-1));
		this.character.knownSpells.push(spell.name());
		await Typewriter.Type("You study the scroll until the words settle. Learned "
				+ spell.name() + " permanently. " + transaction.describe("You hand over"),
				Style.XP);
		await this.printQuestMessages(Quests.refreshProgress(this.town(), this.character));
	}

	/** Mousey's church: healing for a small sum, exact coins. */
	private async churchScreen(): Promise<void> {
		this.io.clearScreen();
		if (!this.town().alive(TownNpc.MOUSEY))
		{
			await Typewriter.Type("\n" + TownDialogue.line(TownNpc.MOUSEY,
					TownDialogue.Situation.DEAD_PLACE, this.town(), this.character.name), Style.NPC);
			await Typewriter.Type("No church healing without Mousey. Potions and your own "
					+ "spells will have to do.", Style.WARNING);
			return;
		}
		await Typewriter.Type("\n" + TownDialogue.line(TownNpc.MOUSEY,
				TownDialogue.greeting(TownNpc.MOUSEY, this.town(), this.knownFace), this.town(),
				this.character.name), Style.NPC);
		while (true)
		{
			if (!this.town().alive(TownNpc.MOUSEY) || this.character.health.current < 1)
			{
				return;
			}
			let missing: number = this.character.health.max - this.character.health.current;
			let perHp: number = this.town().feeCopper(TownNpc.MOUSEY, 10); // 1 sp per HP, opinion-adjusted
			await Typewriter.TypeInstant("\nYou are at " + this.character.health.current + "/"
					+ this.character.health.max + " HP. Healing: "
					+ Money.describeCopper(perHp) + " per HP (full heal "
					+ Money.describeCopper(perHp * Math.max(0, missing)) + ").", Style.HEALING);
			await Typewriter.TypeInstant("Your purse: " + Money.describePurse(this.character.inventory),
					Style.CURRENCY);
			await Typewriter.TypeInstant(this.character.mouseyCharmClaimed
					? "The Second-Chance Charm blessing was given once already; "
						+ "Skye sometimes has one, for a price."
					: "Mousey's blessing: donate 100 gp, once per character, and "
						+ "receive a Second-Chance Charm -- it breaks instead of you, "
						+ "once. 'donate for charm'.", Style.HEALING);
			await this.printActionOptions("[heal / heal <hp> / donate <coins> / donate for charm / talk / leave]");
			this.setActions(["heal", "talk", "leave"]);
			let healItems: ClickableItem[] = [];
			let purseCopper: number = this.character.inventory.coins().totalCopper();
			let amounts: number[] = [];
			for (const amount of [1, 5, 10, 25, missing])
			{
				if (amount > 0 && amount <= missing && !amounts.includes(amount))
				{
					amounts.push(amount);
				}
			}
			amounts.sort((a, b) => a - b);
			if (amounts.length === 0)
			{
				healItems.push({ label: "Heal", detail: "you're whole already",
					command: "heal", disabled: true,
					disabledReason: "already at full HP" });
			}
			for (const amount of amounts)
			{
				let price: number = perHp * amount;
				healItems.push({
					label: "Heal " + amount + " HP"
						+ (amount === missing ? " (full)" : ""),
					detail: Money.describeCopper(price) + " ("
						+ Money.describeCopper(perHp) + " per HP)",
					command: "heal " + amount,
					disabled: purseCopper < price,
					disabledReason: purseCopper < price
						? "can't afford it" : undefined,
				});
			}
			const carriesCharm = this.character.inventory.items
					.some((item) => item.name === Town.CHARM_NAME);
			healItems.push({ label: "Donate 100 gp for a Second-Chance Charm",
				detail: this.character.mouseyCharmClaimed ? "once per character -- already given"
						: carriesCharm ? "you already carry one"
						: "breaks instead of you, once",
				command: "donate for charm",
				disabled: this.character.mouseyCharmClaimed || carriesCharm
						|| purseCopper < Town.CHARM_DONATION_COPPER,
				disabledReason: this.character.mouseyCharmClaimed ? "already claimed"
						: carriesCharm ? "already carrying one"
						: purseCopper < Town.CHARM_DONATION_COPPER ? "can't afford it" : undefined });
			this.setClickable("Mousey's healing", healItems);
			this.emitServiceContext(TownNpc.MOUSEY, healItems);
			this.emitTownMap();
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "leave" || text === "back" || text === "done")
			{
				await this.saveCharacter();
				await this.town().save();
				return;
			}
			if (await this.handleQuestCommand(text, TownMap.tileForNpc(TownNpc.MOUSEY)!))
			{
				// Quest log / turn-in inside the service menu.
			} else if (await this.handleTownNpcCommand(text, TownMap.tileForNpc(TownNpc.MOUSEY)!))
			{
				// Resolved.
			} else if (Game.isTalkCommand(text)
					|| Dialogue.parseAsk(text, TownConversation.npcNames()) !== null)
			{
				await this.talkInService(TownNpc.MOUSEY, text);
			} else if (text === "examine" || text === "sheet")
			{
				await this.printNpcSheet(TownNpc.MOUSEY);
			} else if (text === "donate for charm" || text === "buy charm"
					|| text === "second-chance charm")
			{
				await Typewriter.Type(this.town().donateForCharm(this.character), Style.HEALING);
			} else if (text === "donate" || text.startsWith("donate "))
			{
				await this.donateAtChurch(text.substring("donate".length).trim());
			} else if (text === "heal" || text.startsWith("heal "))
			{
				let amount: number = missing;
				if (text.startsWith("heal "))
				{
					try
					{
						amount = parseIntStrict(text.substring(5).trim());
					} catch
					{
						await Typewriter.Type("Heal how many HP?", Style.WARNING);
						continue;
					}
				}
				await this.churchHeal(amount);
			} else
			{
				await Typewriter.Type("Try: heal, heal 10, donate 5 gp, donate for charm, talk, leave.", Style.WARNING);
			}
			await this.saveCharacter();
			await this.town().save();
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
	}

	private async churchHeal(amount: number): Promise<void> {
		let missing: number = this.character.health.max - this.character.health.current;
		let heal: number = Math.max(0, Math.min(amount, missing));
		if (heal <= 0 && this.character.poisoned)
		{
			// Whole but poisoned: Mousey purges it for 5 sp.
			heal = 0;
			let purgePrice: number = this.town().feeCopper(TownNpc.MOUSEY, 50);
			let purgePurse: Coins = this.character.inventory.coins();
			let purge: Coins.Transaction | null = Coins.pay(purgePurse,
					this.town().churchTill, purgePrice);
			if (purge === null)
			{
				await Typewriter.Type("\"That poison wants purging, "
						+ this.character.name + " -- " + Money.describeCopper(purgePrice)
						+ ". Antitoxin or a long rest would also do.\"", Style.WARNING);
				return;
			}
			this.character.inventory.setCoins(purgePurse);
			this.character.poisoned = false;
			await Typewriter.Type("Mousey's hands glow; the poison leaves "
					+ "you in a rush of clean sweat. Cured. "
					+ purge.describe("You donate"), Style.HEALING);
			return;
		}
		if (heal <= 0)
		{
			await Typewriter.Type("\"You're whole already, " + this.character.name
					+ ". Save your coin.\"", Style.NPC);
			return;
		}
		let price: number = this.town().feeCopper(TownNpc.MOUSEY, 10) * heal;
		let purse: Coins = this.character.inventory.coins();
		let transaction: Coins.Transaction | null = Coins.pay(purse, this.town().churchTill, price);
		if (transaction === null)
		{
			await Typewriter.Type("\"That would be " + Money.describeCopper(price) + ", "
					+ this.character.name + ". Heal fewer HP, or come back richer.\"",
					Style.WARNING);
			return;
		}
		this.character.inventory.setCoins(purse);
		this.character.health.Restore(heal);
		let curedPoison: boolean = this.character.poisoned;
		this.character.poisoned = false;
		await Typewriter.Type("Mousey's hands glow; wounds close"
				+ (curedPoison ? " and the poison leaves you" : "") + ". +" + heal + " HP ("
				+ this.character.health.current + "/" + this.character.health.max + "). "
				+ transaction.describe("You donate"), Style.HEALING);
	}

	private async equipScreen(): Promise<void> {
		this.io.clearScreen();
		// Web: paper cut-out panel replaces the map on this screen
		// only; snapshot pushes keep its HP/AC/gear current.
		this.io.setInventoryPanel?.(true);
		this.io.setCharacterSnapshot?.(this.characterSnapshot());
		try
		{
		while (true)
		{
			this.io.setCharacterSnapshot?.(this.characterSnapshot());
			await Exploration.printInventory(this.character);
			await this.printActionOptions("[equip <item> / equip <item> off hand / unequip <item> / use <item> / back]");
			this.setActions(["back"]);
			let gearItems: ClickableItem[] = [];
			for (const group of groupItems(this.character.inventory.items))
			{
				let item: Item = group.item;
				let def: Gear.Def | null = Gear.def(item.name);
				if (def !== null || item instanceof ItemPotion)
				{
					gearItems.push({ label: (def !== null && def.kind === "food"
							? "Eat " : "Use ") + group.label,
						detail: def === null ? "potion" : def.detail,
						command: "use " + item.name.toLowerCase() });
				} else
				{
					gearItems.push({ label: "Equip " + group.label,
						detail: "in your pack",
						command: "equip " + item.name.toLowerCase() });
				}
			}
			for (const group of groupItems(this.character.inventory.items))
			{
				gearItems.push({ label: "Discard " + group.label,
					detail: "drop it here; it stays on the ground a full day",
					command: "discard " + group.item.name.toLowerCase() });
			}
			for (const item of this.character.inventory.equipped())
			{
				gearItems.push({ label: "Unequip " + item.name,
					detail: "equipped",
					command: "unequip " + item.name.toLowerCase() });
			}
			this.setClickable("Your gear -- equip / unequip", gearItems);
			this.emitServiceContext(null, gearItems);
			let input: string | null = await this.readLine();
			if (input === null)
			{
				await this.saveCharacter();
				return;
			}
			let text: string = input.trim().toLowerCase();
			if (text === "back" || text === "done" || text === "leave" || text === "exit")
			{
				await this.saveCharacter();
				return;
			}
			if (text.startsWith("equip "))
			{
				let wanted: string = text.substring(6).replace(/^the /, "").trim();
				let offHand: boolean = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
				if (offHand)
				{
					wanted = wanted.replace(/ off ?hand$/, "").trim();
				}
				let match: Items.Match = Items.matchIn(this.character.inventory.items, wanted);
				if (match.item === null)
				{
					await Typewriter.Type(match.ambiguous.length === 0
							? "You don't have \"" + wanted + "\" in your pack."
							: "Which one? " + Game.namesOf(match.ambiguous) + " -- be more specific.",
							Style.WARNING);
				} else
				{
					let message: string = this.character.equipItem(match.item, offHand);
					await Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")",
							Style.ITEM);
				}
			}
			else if (text.startsWith("unequip "))
			{
				let wanted: string = text.substring(8).trim();
				await Typewriter.Type(this.character.inventory.unequip(wanted), Style.ITEM);
				this.character.recalculateAC();
			} else if (text.startsWith("discard ") || text.startsWith("drop "))
			{
				// The rod bug: discard rows existed but this screen
				// never handled the command. It does now.
				await this.discardItem(text.replace(/^(discard|drop) /, ""));
				await this.town().save();
			} else if (text.startsWith("use ") || text.startsWith("eat")
					|| text.startsWith("drink "))
			{
				await this.useTownItem(text.replace(/^(use|eat|drink)\s+/, "")
						.replace(/^the /, "").trim());
			} else
			{
				await Typewriter.Type("Try: equip shortsword, equip wooden buckler off hand, unequip dagger, use rations, back.",
						Style.WARNING);
			}
			await this.saveCharacter();
			this.io.setCharacterSnapshot?.(this.characterSnapshot());
			if (!await this.pauseAndClear())
			{
				return;
			}
		}
		}
		finally
		{
			this.io.setInventoryPanel?.(false);
		}
	}

	/**
	 * Age choice: type an age in the race's range, or blank/"random"
	 * to keep the rolled age. Out-of-range and non-numeric answers
	 * reprompt with the range shown. False on EOF.
	 */
	private async chooseAge(): Promise<boolean> {
		let range: number[] = Races.ageRange(this.character.race!.name);
		while (true)
		{
			await Typewriter.Type("\nHow old is your character? " + this.character.race!.name
					+ "s here are " + range[0] + " to " + range[1]
					+ " years old. (Leave blank for random age: "
					+ this.character.race!.age + ")");
			this.setActions(["random"]);
			let input: string | null = await this.readLine();
			if (input === null)
			{
				return false;
			}
			let text: string = input.trim().toLowerCase();
			if (text.length === 0 || text === "random")
			{
				if (this.character.race!.age < range[0] || this.character.race!.age > range[1])
				{
					this.character.race!.age = Races.rollAge(this.character.race!.name);
				}
				return true;
			}
			try
			{
				let age: number = parseIntStrict(text);
				if (age >= range[0] && age <= range[1])
				{
					this.character.race!.age = age;
					return true;
				}
				await Typewriter.Type("Age must be between " + range[0] + " and " + range[1]
						+ " for a " + this.character.race!.name + ".", Style.WARNING);
			} catch
			{
				await Typewriter.Type("Please type an age between " + range[0] + " and " + range[1]
						+ ", or leave blank for random.", Style.WARNING);
			}
		}
	}

	/** "random" at a blank-for-random prompt means blank. */
	private static randomAsBlank(input: string): string {
		return input.trim().toLowerCase() === "random" ? "" : input;
	}

	/**
	 * Half-Elf ability choice (5e): +2 Charisma is fixed (in
	 * AddRacialStats); pick two OTHER scores for +1 each,
	 * distinct. Buttons toggle one score at a time and show
	 * the running count - a single tap must never submit the
	 * whole choice and move on to class. Typed parity: one
	 * score toggles it, two scores ("dexterity wisdom", short
	 * forms fine) choose both at once, "confirm" finishes a
	 * button selection, blank/"random" picks two at random.
	 * Charisma, duplicates, a third score, and unknown words
	 * reprompt without losing the current selection.
	 * Returns the two score names, or null on EOF.
	 */
	private async chooseHalfElfBonus(): Promise<string | null> {
		const options: string[] = StatAssignment.STATS.slice(0, 5);
		const selected: string[] = [];
		await Typewriter.Type("\nAs a " + this.character.race!.name
				+ " you get +2 Charisma and a +1 to two other ability scores. "
				+ "Tap two to select them (tap again to unselect), then confirm. "
				+ "Or type two, e.g. 'dexterity wisdom'. "
				+ "(Leave blank for random selection)");
		await Typewriter.Type("[Strength, Dexterity, Constitution, Intelligence, Wisdom]"
				+ " (Charisma already gets +2)");
		while (true)
		{
			await Typewriter.Type("Selected (" + selected.length + "/2): "
					+ (selected.length === 0 ? "none yet"
						: selected.map((stat) => stat[0].toUpperCase()
							+ stat.slice(1)).join(", ")));
			this.setActions([
				...options.map((stat) => selected.includes(stat)
					? "\u2713 " + stat : stat),
				"confirm (" + selected.length + "/2)",
				"random",
			]);
			let input: string | null = await this.readLine();
			if (input === null)
			{
				return null;
			}
			let text: string = input.trim().toLowerCase()
				.replace(/^\u2713\s*/, "");
			if (text.length === 0 || text === "random")
			{
				const pool: string[] = [...options];
				const picked: string[] = [];
				while (picked.length < 2)
				{
					picked.push(pool.splice(Rng.nextInt(pool.length), 1)[0]);
				}
				await Typewriter.Type("Random selection: "
						+ picked.join(" and ") + " (+1 each).");
				return picked.join(" ");
			}
			if (text.startsWith("confirm") || text === "done" || text === "yes")
			{
				if (selected.length === 2)
				{
					return selected.join(" ");
				}
				await Typewriter.Type("Choose two ability scores first ("
						+ selected.length + "/2 selected).", Style.WARNING);
				continue;
			}
			let tokens: string[] = text.split(/[\s,]+/)
				.filter((token) => token.length > 0);
			let indexes: number[] = tokens.map(
				(token) => StatAssignment.statIndex(token));
			if (indexes.some((index) => index < 0))
			{
				await Typewriter.Type("Please choose from: "
						+ options.join(", ") + ".", Style.WARNING);
				continue;
			}
			if (indexes.some((index) => index === 5))
			{
				await Typewriter.Type("Charisma already gets +2 as a "
						+ "Half-Elf; pick two other ability scores.",
					Style.WARNING);
				continue;
			}
			let stats: string[] = indexes.map(
				(index) => StatAssignment.STATS[index]);
			if (new Set(stats).size !== stats.length)
			{
				await Typewriter.Type("The two +1s must go to two "
						+ "different ability scores.", Style.WARNING);
				continue;
			}
			if (stats.length > 2)
			{
				await Typewriter.Type("Choose exactly two ability "
						+ "scores for the +1s.", Style.WARNING);
				continue;
			}
			if (stats.length === 2)
			{
				// Typed pair is a complete answer, as before.
				return stats.join(" ");
			}
			let stat: string = stats[0];
			let at: number = selected.indexOf(stat);
			if (at >= 0)
			{
				selected.splice(at, 1);
			}
			else if (selected.length >= 2)
			{
				await Typewriter.Type("Already two selected ("
						+ selected.join(", ") + "). Tap one to "
						+ "unselect it first, or confirm.", Style.WARNING);
			}
			else
			{
				selected.push(stat);
			}
		}
	}

	// Character creation (original prompts preserved)
	public async GenerateCharacter(): Promise<boolean> {
		this.clearPanels();
		while (true)
		{
			this.character = new Character();
			let halfElfBonus: string | null = null;

			await Typewriter.Type("\nWhat is your character's gender? (Tap one, leave blank for random, or type your own)");
			this.setActions(["female", "male", "non-binary", "random"]);
			let gender: string | null = await this.readLine();
			if (gender === null)
			{
				return false;
			}
			this.character.ChooseGender(Game.randomAsBlank(gender));

			await Typewriter.Type("\nWhat is your character's name? (Leave blank for random name)");
			this.setActions(["random"]);
			let name: string | null = await this.readLine();
			if (name === null)
			{
				return false;
			}
			this.character.ChooseName(Game.randomAsBlank(name));

			await Typewriter.Type("\nWhat is your character's race? (Leave blank for random race)");
			await Typewriter.Type("[" + Races.RACES.join(", ") + "]");
			this.setActions([...Races.RACES.map(r => String(r).toLowerCase()), "random"]);
			let race: string | null = await this.readLine();
			if (race === null)
			{
				return false;
			}
			this.character.ChooseRace(race);
			if (!await this.chooseAge())
			{
				return false;
			}

			let raceName: string = this.character.race!.name.toLowerCase();
			if (raceName === "human" || raceName === "half-elf" || raceName === "half elf")
			{
				await Typewriter.Type("\nAs a " + this.character.race!.name
						+ " you get a language selection. What language would you like? (Leave blank for random language)");
				await Typewriter.Type("[" + Languages.LANGUAGES.join(", ") + "]");
				await Typewriter.Type("(Please keep in mind that you already speak: " + "[" + this.character.race!.languages.join(", ") + "]" + ")");
				this.setActions([...Languages.LANGUAGES.map(l => l.toLowerCase()), "random"]);
				let language: string | null = await this.readLine();
				if (language === null)
				{
					return false;
				}
				this.character.AddLanguage(Game.randomAsBlank(language));
			}

			if (raceName === "half-elf" || raceName === "half elf")
			{
				halfElfBonus = await this.chooseHalfElfBonus();
				if (halfElfBonus === null)
				{
					return false;
				}
			}

			await Typewriter.Type("\nWhat is your character's class? (Leave blank for random class)");
			await Typewriter.Type("[" + Classes.CLASSES.join(", ") + "]");
			this.setActions([...Classes.CLASSES.map(c => String(c).toLowerCase()), "random"]);
			let characterClass: string | null = await this.readLine();
			if (characterClass === null)
			{
				return false;
			}
			this.character.ChooseClass(characterClass);
			if (!await this.chooseStats())
			{
				return false;
			}
			// Racial bonuses land after the scores are placed, and are shown.
			let beforeRacial: string = this.statLine();
			this.character.AddRacialStats(this.character.race!);
			if (halfElfBonus !== null)
			{
				this.character.AddBonusStats(halfElfBonus);
			}
			this.character.refreshAfterRacialBonuses();
			if (this.statLine() !== beforeRacial)
			{
				await Typewriter.Type("\nWith " + this.character.race!.name + " bonuses: " + this.statLine());
			}
			if (!await this.chooseStartingSpells())
			{
				return false;
			}

			await Typewriter.Type("\nWhat is your character's god or goddess? (Leave blank for random god)");
			await Typewriter.Type("[" + Gods.GODS.join(", ") + "]");
			this.setActions([...Gods.GODS.map(g => String(g).toLowerCase()), "random"]);
			let god: string | null = await this.readLine();
			if (god === null)
			{
				return false;
			}
			this.character.setGod(god);

			await Typewriter.Type("\nWhat is your character's alignment? (Leave blank for random alignment)");
			await Typewriter.Type("[" + Alignments.ALIGNMENTS.join(", ") + "]");
			this.setActions([...Alignments.ALIGNMENTS.map(a => String(a).toLowerCase()), "random"]);
			let alignment: string | null = await this.readLine();
			if (alignment === null)
			{
				return false;
			}
			this.character.setAlignment(alignment);
			if (this.character.isFallenPaladin())
			{
				// House rule, allowed but named: 5e has no alignment
				// restrictions, but this paladin's oath is broken.
				await Typewriter.Type("\nWarning: a Paladin who is not Lawful Good or Lawful "
						+ "Neutral is a Fallen Paladin -- an Oathbreaker. You may proceed; "
						+ "the title, and Erika at the inn, will know.", Style.WARNING);
			}

			this.io.clearScreen();
			await Typewriter.Type("\nCharacter Information:");
			await Typewriter.Type(this.character.toString());
			await Typewriter.Type("\nStart game with this character?");
			await this.printActionOptions("[yes/no]");
			this.setActions(["yes", "no"]);
			let accept: string | null = await this.readLine();
			if (accept === null)
			{
				return false;
			}
			this.io.clearScreen();
			if (accept.toLowerCase().includes("yes"))
			{
				let loadout: string = this.character.grantStartingLoadout();
				await Typewriter.Type("\n" + loadout);
				await Typewriter.Type("Rose the Merchant waits in town if you'd like to spend it first. Elior the Banker and Erika the Innkeeper are there too.");
				await this.saveCharacter();
				// Intro stays readable before arriving in town clears it.
				await this.pauseAndClear();
				return true;
			}
		}
	}


	private statLine(): string {
		let c: Core = this.character.stats.core;
		let values: number[] = [c.strength, c.dexterity, c.constitution, c.intelligence, c.wisdom, c.charisma];
		let line = '';
		for (let i = 0; i < 6; i++)
		{
			if (i > 0) line += "  ";
			line += StatAssignment.SHORT[i] + " " + values[i]
					+ " (" + StatAssignment.modifierText(values[i]) + ")";
		}
		return line;
	}

	/**
	 * Customizable ability scores. Rolled uses the game's original dice
	 * (straight d20s) -- placement is new, power is not. NPCs never come
	 * through here; they stay randomly rolled.
	 */
	private async chooseStats(): Promise<boolean> {
		let className: string = this.character.className();
		while (true)
		{
			await Typewriter.Type("\nHow do you want your ability scores?");
			await Typewriter.Type("1) Rolled array -- roll six d20s (the game's classic dice) and place them yourself [default]");
			await Typewriter.Type("2) Standard array -- 15, 14, 13, 12, 10, 8, placed by you");
			await Typewriter.Type("3) Point buy -- 27 points, scores 8-15");
			await Typewriter.Type("4) Classic -- fully random, in order, no choosing");
			this.setActions(["1", "2", "3", "4"]);
			let mode: string | null = await this.readLine();
			if (mode === null)
			{
				return false;
			}
			mode = mode.trim().toLowerCase();
			if (mode.length === 0 || mode === "1" || mode.startsWith("roll"))
			{
				let scores: number[] = [];
				for (let i = 0; i < 6; i++) {
					scores.push(await playerRoll(this.io, "Ability score " + (i + 1) + " of 6", "d20"));
				}
				await Typewriter.Type("\nYou rolled: " + StatAssignment.describeArray(scores));
				if (await this.assignArray(scores, className)) return true;
				if (this.lastInputWasEof) return false;
			}
			else if (mode === "2" || mode.startsWith("standard"))
			{
				let scores: number[] = StatAssignment.standardArray();
				await Typewriter.Type("\nStandard array: " + StatAssignment.describeArray(scores));
				if (await this.assignArray(scores, className)) return true;
				if (this.lastInputWasEof) return false;
			}
			else if (mode === "3" || mode.startsWith("point"))
			{
				if (await this.pointBuy(className)) return true;
				if (this.lastInputWasEof) return false;
			}
			else if (mode === "4" || mode.startsWith("classic") || mode.startsWith("random"))
			{
				this.character.GenerateStats();
				await Typewriter.Type("\nThe dice decide: " + this.statLine());
				return true;
			}
			else
			{
				await Typewriter.Type("Please enter 1, 2, 3, or 4.", Style.WARNING);
			}
		}
	}

	private lastInputWasEof = false;

	/** Assign each array score to a stat; undo/restart/auto supported. */
	private async assignArray(scores: number[], className: string): Promise<boolean> {
		while (true)
		{
			let remaining: number[] = [...scores];
			let assigned: Map<string, number> = new Map();
			let order: string[] = [];
			let restart: boolean = false;
			await Typewriter.Type("A " + className + " usually wants their best scores in "
					+ StatAssignment.SHORT[StatAssignment.priorityFor(className)[0]] + " and "
					+ StatAssignment.SHORT[StatAssignment.priorityFor(className)[1]]
					+ ". Type 'auto' for a sensible placement.");
			while (assigned.size < 6)
			{
				await Typewriter.Type("\nRemaining scores: " + StatAssignment.describeArray(remaining));
				if (assigned.size !== 0)
				{
					let soFar = "Placed: ";
					for (let i = 0; i < 6; i++)
					{
						let v: number | null = (assigned.get(StatAssignment.STATS[i]) ?? null);
						if (v !== null) soFar += StatAssignment.SHORT[i] + " " + v + "  ";
					}
					await Typewriter.Type(soFar.trim());
				}
				await Typewriter.Type("Which stat gets which score? e.g. 'str 15' -- or 'auto', 'undo', 'restart'.");
				this.setActions(["auto", "undo", "restart"]);
				let input: string | null = await this.readLine();
				if (input === null)
				{
					this.lastInputWasEof = true;
					return false;
				}
				input = input.trim().toLowerCase();
				if (input === "auto")
				{
					assigned = StatAssignment.autoAssign(className, scores);
					break;
				}
				if (input === "restart")
				{
					restart = true;
					break;
				}
				if (input === "undo")
				{
					if (order.length === 0)
					{
						await Typewriter.Type("Nothing to undo yet.", Style.WARNING);
					}
					else
					{
						let stat: string = order.pop()!;
						remaining.push(assigned.get(stat)!);
						assigned.delete(stat);
					}
					continue;
				}
				let parts: string[] = input.split(/\s+/);
				let statIdx: number = parts.length === 2 ? StatAssignment.statIndex(parts[0]) : -1;
				let value: number | null = null;
				if (parts.length === 2)
				{
					try { value = parseIntStrict(parts[1]); } catch { value = null; }
				}
				if (statIdx < 0 || value === null)
				{
					await Typewriter.Type("Try e.g. 'dex 14', 'auto', 'undo', or 'restart'.", Style.WARNING);
					continue;
				}
				let stat: string = StatAssignment.STATS[statIdx];
				if (assigned.has(stat))
				{
					await Typewriter.Type(StatAssignment.SHORT[statIdx] + " already has " + (assigned.get(stat) ?? null)
							+ ". Undo first if you want to change it.", Style.WARNING);
					continue;
				}
				if (!removeValue(remaining, value))
				{
					await Typewriter.Type(value + " is not among your remaining scores.", Style.WARNING);
					continue;
				}
				assigned.set(stat, value);
				order.push(stat);
			}
			if (restart)
			{
				continue;
			}
			this.character.applyAssignedStats(assigned);
			await Typewriter.Type("\nPlaced: " + this.statLine());
			return true;
		}
	}

	private async pointBuy(className: string): Promise<boolean> {
		while (true)
		{
			let scores: number[] = [8, 8, 8, 8, 8, 8];
			let restart: boolean = false;
			await Typewriter.Type("Point buy: 27 points. Costs: 9=1, 10=2, 11=3, 12=4, 13=5, 14=7, 15=9. "
					+ "Type e.g. 'str 15', 'auto' for a sensible spread, 'done' when happy, 'restart'.");
			while (true)
			{
				let spent: number = StatAssignment.pointBuyTotal(scores);
				let line = '';
				for (let i = 0; i < 6; i++)
				{
					if (i > 0) line += "  ";
					line += StatAssignment.SHORT[i] + " " + scores[i];
				}
				await Typewriter.Type("\n" + line + "   (" + (StatAssignment.POINT_BUY_BUDGET - spent) + " points left)");
				this.setActions(["auto", "done", "restart"]);
				let input: string | null = await this.readLine();
				if (input === null)
				{
					this.lastInputWasEof = true;
					return false;
				}
				input = input.trim().toLowerCase();
				if (input === "restart")
				{
					restart = true;
					break;
				}
				if (input === "auto")
				{
					// 15/14/13/12/10/8 costs exactly 27.
					let assigned: Map<string, number> =
							StatAssignment.autoAssign(className, StatAssignment.standardArray());
					for (let i = 0; i < 6; i++) scores[i] = assigned.get(StatAssignment.STATS[i])!;
					continue;
				}
				if (input === "done" || input.length === 0)
				{
					if (spent < StatAssignment.POINT_BUY_BUDGET)
					{
						await Typewriter.Type("You still have " + (StatAssignment.POINT_BUY_BUDGET - spent)
								+ " unspent points. Type 'done' again to keep them unspent, or spend them.");
						this.setActions(["done"]);
						let confirm: string | null = await this.readLine();
						if (confirm === null) { this.lastInputWasEof = true; return false; }
						if (confirm.trim().toLowerCase() !== ("done").toLowerCase()) continue;
					}
					let assigned: Map<string, number> = new Map();
					for (let i = 0; i < 6; i++) assigned.set(StatAssignment.STATS[i], scores[i]);
					this.character.applyAssignedStats(assigned);
					await Typewriter.Type("\nBought: " + this.statLine());
					return true;
				}
				let parts: string[] = input.split(/\s+/);
				let statIdx: number = parts.length === 2 ? StatAssignment.statIndex(parts[0]) : -1;
				let value: number | null = null;
				if (parts.length === 2)
				{
					try { value = parseIntStrict(parts[1]); } catch { value = null; }
				}
				if (statIdx < 0 || value === null || StatAssignment.pointBuyCost(value) < 0)
				{
					await Typewriter.Type("Try e.g. 'wis 14' (scores 8-15), 'auto', 'done', or 'restart'.", Style.WARNING);
					continue;
				}
				let trial: number[] = [...scores];
				trial[statIdx] = value;
				if (!StatAssignment.pointBuyValid(trial))
				{
					await Typewriter.Type("That would cost " + StatAssignment.pointBuyTotal(trial)
							+ " of 27 points. Lower something else first.", Style.WARNING);
					continue;
				}
				scores = trial;
			}
			if (!restart) return false;
		}
	}

	/** Casters pick starting spells from their class list (or keep defaults). */
	private async chooseStartingSpells(): Promise<boolean> {
		let className: string = this.character.className();
		let defaults: string[] = Spells.startingKnown(className);
		if (defaults.length === 0)
		{
			return true;
		}
		let options: string[] = [];
		for (const spell of Spells.forClass(className))
		{
			if (spell.level() <= 1)
			{
				options.push(spell.name());
			}
		}
		await Typewriter.Type("\nAs a " + className + " you start knowing " + defaults.length + " spells: "
				+ defaults.join(", ") + ".");
		await Typewriter.Type("Press enter to keep those, or type 'choose' to pick your own from: "
				+ options.join(", ") + ".");
		this.setActions(["", "choose"]);
		let input: string | null = await this.readLine();
		if (input === null)
		{
			return false;
		}
		if (input.trim().toLowerCase() !== ("choose").toLowerCase())
		{
			// Keeping the defaults must actually grant them now, so the
			// confirmation screen (which prints before the starting
			// loadout) shows them instead of "none".
			this.character.knownSpells = [...defaults];
			return true;
		}
		let picked: string[] = [];
		while (picked.length < defaults.length)
		{
			await Typewriter.Type("Pick spell " + (picked.length + 1) + " of " + defaults.length
					+ " (name, or 'undo'):");
			this.setActions([...options.map(o => o.toLowerCase()), "undo"]);
			let pick: string | null = await this.readLine();
			if (pick === null)
			{
				return false;
			}
			pick = pick.trim();
			if (pick.toLowerCase() === ("undo").toLowerCase())
			{
				if (picked.length !== 0) picked.splice(picked.length - 1, 1);
				continue;
			}
			let match: string | null = null;
			for (const option of options)
			{
				if (option.toLowerCase() === (pick).toLowerCase()) match = option;
			}
			if (match === null)
			{
				await Typewriter.Type("That is not on the " + className + " list above.", Style.WARNING);
				continue;
			}
			if (picked.includes(match))
			{
				await Typewriter.Type("You already picked " + match + ".", Style.WARNING);
				continue;
			}
			picked.push(match);
		}
		this.character.knownSpells = picked;
		await Typewriter.Type("You know: " + picked.join(", ") + ". Ali in town can teach you more.");
		return true;
	}

	// ------------------------------------------------------------------
	// Combat test (the original tested loop, preserved)
	// ------------------------------------------------------------------

	public async CombatTest(): Promise<void> {
		while (true)
		{
			this.io.clearScreen();
			await Typewriter.Type("Combat Test " + RPGGame.VERSION);
			await Typewriter.Type("Which enemy would you like to spawn? (or type quit to exit)");
			await Typewriter.Type("[" + Enemies.ENEMIES.join(", ") + "]");
			this.setActions(["kobold", "goblin", "hobgoblin", "gnoll", "treasure chest", "quit"]);
			let enemyName: string | null = await this.readLine();
			if (enemyName === null)
			{
				return;
			}
			enemyName = enemyName.trim().toLowerCase();
			if (enemyName === "quit" || enemyName === "exit")
			{
				return;
			}

			while (enemyName !== "kobold" && enemyName !== "goblin" && enemyName !== "hobgoblin"
					&& enemyName !== "gnoll" && enemyName !== "treasure chest")
			{
				await Typewriter.Type("\nEnemy type not found. Please try again.\n");
				await Typewriter.Type("\nWhich enemy would you like to spawn? (or type quit to exit)");
				await Typewriter.Type("[" + Enemies.ENEMIES.join(", ") + "]");
			this.setActions(["kobold", "goblin", "hobgoblin", "gnoll", "treasure chest", "quit"]);
				enemyName = await this.readLine();
				if (enemyName === null)
				{
					return;
				}
				enemyName = enemyName.trim().toLowerCase();
				if (enemyName === "quit" || enemyName === "exit")
				{
					return;
				}
			}

			let enemy: Enemy | null = null;
			for (const candidate of Enemies.ENEMIES)
			{
				if (candidate.name.toLowerCase() === enemyName)
				{
					enemy = candidate.copy();
					enemy.hp = Math.max(1, Rng.roll(candidate.hitDie));
					// One weapon per enemy, here too.
					enemy.actions = [candidate.actions[Rng.nextInt(candidate.actions.length)].copy()];
				}
			}

			// Test loadout AC under the current armor formula:
			// 10 + Dex + full leather set + iron kite shield.
			let ac: number = 10 + this.character.stats.core.GetDexterityMod()
					+ Inventory.armorClassBonusOf(
							Items.LEATHER_SET, Items.IRON_KITE);

			this.io.clearScreen();
			this.character.ac = ac;
			await Typewriter.Type("\nCharacter information:");
			await Typewriter.Type("Name: " + this.character.name);
			await Typewriter.Type("HP: " + this.character.health.current);
			await Typewriter.Type("AC: " + this.character.ac);
			await Typewriter.Type("Weapon: " + Items.LONGSWORD.name);
			await Typewriter.Type("Shield: " + Items.IRON_KITE.name);
			await Typewriter.Type("Armor: " + "[" + Items.LEATHER_SET.join(", ") + "]" + "\n");
			await Typewriter.Type("\nEnemy information:");
			await Typewriter.Type("Name: " + enemy!.name);
			await Typewriter.Type("HP: " + enemy!.hp);
			await Typewriter.Type("AC: " + enemy!.ac);
			await Typewriter.Type("Actions: " + "[" + enemy!.actions.join(", ") + "]" + "\n");
			if (!await this.pauseAndClear())
			{
				return;
			}
			this.io.clearScreen();
			let outcome: Combat.Outcome = await new Combat(this.io, this.character, true).Encounter(enemy!);
			if (outcome === Combat.Outcome.DEFEAT || outcome === Combat.Outcome.INPUT_ENDED)
			{
				return;
			}
			this.character.health.Restore(this.character.health.max);
		}
	}
}
