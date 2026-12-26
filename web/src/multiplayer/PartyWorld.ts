/**
 * Host-authoritative party world layer (0.9.0-alpha): independent
 * movement on top of the single-character engine.
 *
 * The host character keeps running the real engine (town loop,
 * dungeon exploration, combat). Every guest is a real Character
 * object on the host, loaded from the save JSON they brought, with
 * their own position:
 *
 * - Town: free independent movement tile to tile, per-player
 *   descriptions (authored text, narrator re-voiced when the host
 *   has it on), party markers on each guest's own map.
 * - Dungeon: guests follow the host room to room by default.
 *   Splitting off needs a party vote (host yes required); a split
 *   guest moves room to room on the same dungeon graph and gets
 *   their own room descriptions. Rejoining the host is free.
 * - Shops/NPCs: guest buy/sell/talk run synchronously on the host
 *   against the real finite stock and tills, serialized by the
 *   host command queue, with opinion tracked per character
 *   (Town.withOpinionFor). First come, first served: the last
 *   potion really is gone for the second buyer.
 * - Combat: guests in the same tile/room as the host join the
 *   initiative order (Combat.partyProvider); see Combat.ts.
 * - Writeback: after anything that changes a guest character
 *   (shopping, combat, healing, XP, leaving), the host sends the
 *   updated save JSON home and the guest client writes it over
 *   their own save. The visit changes your character for real.
 */

import type { Character } from "../game/character/Character.js";
import { Money } from "../game/character/Money.js";
import { Direction } from "../game/dungeon/Direction.js";
import { Items } from "../game/items/Items.js";
import { MapView } from "../game/MapView.js";
import { narrate } from "../game/narrator/Narrator.js";
import { Settings } from "../util/Settings.js";
import { Load } from "../util/savegame/Load.js";
import { Save } from "../util/savegame/Save.js";
import { Town } from "../game/town/Town.js";
import { TownMap } from "../game/town/TownMap.js";
import { TownNpc } from "../game/town/TownNpc.js";
import type { GuestCharacter, PlayerView } from "./Protocol.js";
import type { HostPartySession } from "./PartySession.js";
import type { PartyCombatant } from "../game/Combat.js";

export type PartyZone = "town" | "dungeon" | "woods";

/** Max time a guest view waits on the host narrator (see viewFor). */
export const GUEST_NARRATOR_WAIT_MS = 3500;

export interface PartyPosition {
	zone: PartyZone;
	/** Town tile id, or dungeon room id as string. */
	tileId: string;
	/** Dungeon floor when zone is dungeon. */
	floor?: number;
}

export interface PartyWorldHooks {
	/** Host character (the engine's character). */
	hostCharacter(): Character;
	/** Host's current town tile id. */
	hostTileId(): string;
	/** Queue a command into the host engine (major actions). */
	queueHostCommand(command: string): void;
	/** Save host town + character after guest-caused changes. */
	persistHost(): void;
}

/** Dungeon room facts the exploration loop shares with the party. */
export interface DungeonRoomInfo {
	roomId: number;
	floor: number;
	title: string;
	description: string;
	exits: { direction: string; toRoomId: number; toTitle: string }[];
	enemyName: string | null;
}

const DIRECTIONS: Record<string, Direction> = {
	north: Direction.NORTH, n: Direction.NORTH,
	south: Direction.SOUTH, s: Direction.SOUTH,
	east: Direction.EAST, e: Direction.EAST,
	west: Direction.WEST, w: Direction.WEST,
};

export class PartyWorld {
	private readonly town: Town;
	private readonly session: HostPartySession;
	private readonly hooks: PartyWorldHooks;
	readonly guestCharacters = new Map<string, Character>();
	readonly positions = new Map<string, PartyPosition>();
	private readonly previousTile = new Map<string, string>();
	/** Guests following the host (dungeon default; town free). */
	readonly following = new Set<string>();
	/** Serializes guest commands: shops/combat never interleave. */
	private queue: Promise<void> = Promise.resolve();
	/** Current dungeon graph, set by Exploration through Game. */
	dungeonRooms = new Map<number, DungeonRoomInfo>();
	dungeonFloor = 0;
	hostRoomId: number | null = null;

	constructor(town: Town, session: HostPartySession, hooks: PartyWorldHooks) {
		this.town = town;
		this.session = session;
		this.hooks = hooks;
		this.positions.set("host", { zone: "town", tileId: hooks.hostTileId() });
	}

	// --------------------------------------------------------------
	// Membership
	// --------------------------------------------------------------

	onGuestJoined(guestId: string, brought: GuestCharacter): void {
		let character: Character | null = null;
		if (brought.characterJson) {
			try {
				character = Load.fromJson(brought.characterJson);
			} catch {
				character = null;
			}
		}
		if (character === null) {
			this.session.sendPrivate(guestId,
				"Your character could not travel whole (old client?). "
				+ "You are present as a guest spirit: chat and votes work, "
				+ "independent movement needs the updated game.");
			this.positions.set(guestId, { zone: "town", tileId: "gate" });
			return;
		}
		// Clamp to the validated snapshot bounds.
		character.level = Math.min(20, Math.max(1, character.level));
		character.health.max = Math.min(500, Math.max(1, character.health.max));
		character.health.current = Math.min(character.health.current,
			character.health.max);
		this.guestCharacters.set(guestId, character);
		const hostPos = this.positions.get("host");
		const start: PartyPosition = hostPos?.zone === "dungeon"
			? { ...hostPos }
			: { zone: "town", tileId: this.hooks.hostTileId() };
		this.positions.set(guestId, start);
		this.following.add(guestId);
		if (!character.visitedTiles.includes(start.tileId)) {
			character.visitedTiles.push(start.tileId);
		}
		this.session.party.setPosition(guestId, start.zone, start.tileId);
		this.session.broadcastLog("Party", character.name + " arrives in "
			+ this.town.name + " at " + this.placeName(start) + ".");
		void this.sendView(guestId);
		this.broadcastPositions();
	}

	onGuestLeft(guestId: string): void {
		this.guestCharacters.delete(guestId);
		this.positions.delete(guestId);
		this.following.delete(guestId);
		this.broadcastPositions();
	}

	/** Send the guest's updated save home. */
	writeback(guestId: string, note: string): void {
		const character = this.guestCharacters.get(guestId);
		if (!character) return;
		const pos = this.positions.get(guestId);
		if (pos?.zone === "town") character.townTile = pos.tileId;
		this.session.sendWriteback(guestId, Save.toJson(character), note);
	}

	writebackAll(note: string): void {
		for (const guestId of this.guestCharacters.keys()) {
			this.writeback(guestId, note);
		}
	}

	// --------------------------------------------------------------
	// Positions / views
	// --------------------------------------------------------------

	placeName(pos: PartyPosition): string {
		if (pos.zone === "dungeon") {
			return this.dungeonRooms.get(Number(pos.tileId))?.title
				?? ("dungeon floor " + (pos.floor ?? 1));
		}
		if (pos.zone === "woods") return "the enchanted woods";
		return TownMap.byId(pos.tileId).name;
	}

	private membersAt(pos: PartyPosition, exceptId: string): string[] {
		const names: string[] = [];
		for (const [id, other] of this.positions) {
			if (id === exceptId) continue;
			if (other.zone === pos.zone && other.tileId === pos.tileId) {
				const member = this.session.party.member(id);
				if (member) names.push(member.name);
			}
		}
		return names;
	}

	broadcastPositions(): void {
		const positions = [...this.positions.entries()].map(([id, pos]) => ({
			id,
			name: this.session.party.member(id)?.name ?? id,
			zone: pos.zone,
			tileId: pos.tileId,
			place: this.placeName(pos),
		}));
		this.session.broadcastPositions(positions);
		// Markers move on guest maps even when the guest is
		// standing still (host walked away): push each guest a
		// fresh map panel, no screen text, no scene clear.
		for (const guestId of this.guestCharacters.keys()) {
			const map = this.mapFor(guestId);
			if (map !== null) this.session.sendMap(guestId, map);
		}
	}

	/** Host moved (town tile or dungeon room): followers come along. */
	syncHostPosition(pos: PartyPosition): void {
		const before = this.positions.get("host");
		this.positions.set("host", pos);
		this.session.party.setPosition("host", pos.zone, pos.tileId);
		let changed = before?.zone !== pos.zone || before?.tileId !== pos.tileId;
		for (const guestId of this.following) {
			const guestPos = this.positions.get(guestId);
			if (!guestPos) continue;
			// Town is free movement: following only binds in the
			// dungeon/woods, and when the host leaves them.
			if (pos.zone === "town" && guestPos.zone === "town") continue;
			if (guestPos.zone !== pos.zone || guestPos.tileId !== pos.tileId) {
				this.positions.set(guestId, { ...pos });
				this.session.party.setPosition(guestId, pos.zone, pos.tileId);
				changed = true;
				void this.sendView(guestId);
			}
		}
		if (changed) this.broadcastPositions();
	}

	async viewFor(guestId: string, full = false): Promise<PlayerView | null> {
		const character = this.guestCharacters.get(guestId);
		const pos = this.positions.get(guestId);
		if (!character || !pos) return null;
		const present = this.membersAt(pos, guestId);
		if (pos.zone === "dungeon") {
			const room = this.dungeonRooms.get(Number(pos.tileId));
			const title = room?.title ?? "Dungeon";
			let description = room?.description
				?? "Stone, dark, and the sound of your party breathing.";
			if (room?.enemyName) {
				description += "\n" + room.enemyName + " is here!";
			}
			if (present.length > 0) {
				description += "\nWith you: " + present.join(", ") + ".";
			}
			return {
				zone: pos.zone, tileId: pos.tileId, title,
				description,
				exits: (room?.exits ?? []).map(e => ({
					direction: e.direction, to: e.toTitle })),
				present,
				actions: ["look", "party", "say", "follow", "split", "help"],
				hp: character.health.current, maxHp: character.health.max,
				map: this.mapFor(guestId),
			};
		}
		const tile = TownMap.byId(pos.tileId);
		let canned = tile.describe(this.town) ?? tile.name + ".";
		if (full || character.lookedTiles.includes(tile.id)) {
			const look = tile.describeLook(this.town);
			if (look) canned += " " + look;
		}
		let description = canned;
		if (Settings.aiNarrator) {
			// Never let narration lock guest movement: guest
			// commands are serialized, and a slow/busy narrator
			// (host tile + guest view competing for one model)
			// used to stall every later command for 30-180s.
			// Wait briefly for the re-voiced text; on timeout use
			// authored text now (generation continues and caches,
			// so the next visit gets the narrated version).
			description = await Promise.race([
				narrate({
				key: this.town.name + "|town|" + tile.id
					+ (full ? "|look" : "|entry") + "|"
					+ this.town.clock.sceneKey(),
				place: tile.name + ", " + this.town.name,
				kind: full ? "town look around" : "town tile",
				canned,
				exits: [...TownMap.exits(tile).keys()].map(d => d.label),
				present: [
					...(tile.npc && this.town.alive(tile.npc)
						? [tile.npc.fullName()] : []),
					...present.map(n => n + " (a fellow party member)"),
				],
				absent: [], items: [],
				features: tile.feature ? [tile.feature] : [],
				light: "lit",
				time: this.town.clock.phase(),
				calendar: this.town.clock.dateLabel(),
				season: this.town.clock.season(),
				weather: this.town.clock.weather(),
				full,
				}),
				new Promise<string>(resolve =>
					setTimeout(() => resolve(canned), GUEST_NARRATOR_WAIT_MS)),
			]);
		}
		const lines = [description];
		if (tile.npc && this.town.alive(tile.npc)) {
			lines.push(tile.npc.fullName() + " is here. Opinion of you: "
				+ this.opinionLabel(tile.npc, character.name) + ".");
		}
		if (present.length > 0) {
			lines.push("With you: " + present.join(", ") + ".");
		}
		lines.push("You are " + character.name + " -- HP "
			+ character.health.current + "/" + character.health.max
			+ ", purse " + Money.describe(character.inventory) + ".");
		const exits = [...TownMap.exits(tile).entries()].map(([dir, to]) => ({
			direction: dir.label, to: to.name }));
		if (TownMap.roofFor(tile)) exits.push({ direction: "up", to: "rooftop" });
		if (TownMap.isRoof(tile)) exits.push({ direction: "down", to: "street" });
		return {
			zone: pos.zone, tileId: pos.tileId,
			title: tile.name + " -- " + this.town.name,
			description: lines.join("\n"),
			exits, present,
			actions: this.actionsFor(tile),
			hp: character.health.current, maxHp: character.health.max,
			map: this.mapFor(guestId),
		};
	}

	private actionsFor(tile: TownMap.Tile): string[] {
		const actions = ["look", "party", "say", "help"];
		for (const dir of TownMap.exits(tile).keys()) {
			actions.push(dir.label);
		}
		if (tile.npc === TownNpc.ROSE) actions.push("shop", "talk");
		if (tile.npc === TownNpc.BEN) actions.push("shop", "talk");
		if (tile.id === "market") actions.push("shop", "talk");
		if (tile.npc) actions.push("talk");
		if (tile.id === "gate") actions.push("enter dungeon");
		return [...new Set(actions)];
	}

	/** Guest's own discovered map + party markers. */
	mapFor(guestId: string): unknown {
		const character = this.guestCharacters.get(guestId);
		const pos = this.positions.get(guestId);
		if (!character || !pos) return null;
		if (pos.zone !== "town") {
			// Dungeon map: rooms the party has revealed, markers on top.
			const cells = [...this.dungeonRooms.values()].map(room => ({
				x: room.roomId % 10, y: Math.floor(room.roomId / 10),
				label: room.title, icon: ".",
				current: String(room.roomId) === pos.tileId,
				kind: "dungeon", exits: room.exits.map(e => e.direction),
			}));
			return { kind: "dungeon", title: "Dungeon floor "
				+ (pos.floor ?? 1),
				cells: this.withMarkers(cells, pos, guestId) };
		}
		const map = MapView.town(this.town.name, character.visitedTiles,
			pos.tileId);
		return { ...map, cells: this.withMarkers(map.cells, pos, guestId) };
	}

	private withMarkers<T extends { x: number; y: number; label?: string;
			icon?: string; current?: boolean; kind?: string }>(
			cells: T[], viewerPos: PartyPosition,
			viewerId?: string): T[] {
		const out = cells.map(cell => ({ ...cell }));
		for (const [id, pos] of this.positions) {
			if (pos.zone !== viewerPos.zone) continue;
			// The viewer's own cell already says "you are here";
			// a marker for themselves only buried it.
			if (id === viewerId) continue;
			const member = this.session.party.member(id);
			if (!member) continue;
			const tile = pos.zone === "town" ? TownMap.byId(pos.tileId) : null;
			const x = tile ? tile.x : Number(pos.tileId) % 10;
			const y = tile ? tile.y : Math.floor(Number(pos.tileId) / 10);
			const existing = out.find(cell => cell.x === x && cell.y === y);
			if (existing) {
				// Same tile as a discovered place (often the
				// viewer's own): merge into its label instead of
				// stacking a second cell on the coordinate, which
				// overwrote the current-tile highlight/exits in
				// the guest map grid.
				const note = member.name + " is here";
				existing.label = existing.label
					? existing.label + " -- " + note : note;
				continue;
			}
			out.push({
				x, y,
				label: member.name + " (" + this.placeName(pos) + ")",
				icon: member.name.charAt(0).toUpperCase(),
				current: false, kind: "party",
			} as T);
		}
		return out;
	}

	async sendView(guestId: string, full = false): Promise<void> {
		const view = await this.viewFor(guestId, full);
		if (view) this.session.sendView(guestId, view);
	}

	private opinionLabel(npc: TownNpc, characterName: string): string {
		return Town.opinionLabel(this.town.opinionFor(npc, characterName));
	}

	// --------------------------------------------------------------
	// Guest commands (serialized)
	// --------------------------------------------------------------

	/** Queue a guest command; resolves when handled. */
	handleGuestCommand(guestId: string, command: string,
			major: boolean): Promise<boolean> {
		const run = async (): Promise<boolean> => {
			try {
				return await this.handleGuestCommandNow(guestId, command, major);
			} catch (error) {
				// A failed command must never silently lock the
				// guest: tell them, log it on the host, move on.
				console.error("[party] guest command failed: " + command, error);
				this.session.sendPrivate(guestId,
					"That command hit a snag on the host (\"" + command
					+ "\"). You can keep moving -- try 'look' to see "
					+ "where you stand.");
				return true;
			}
		};
		// Vote waits (split / enter dungeon / major actions) run
		// outside the serialized queue: a 60s vote must not freeze
		// everyone's movement and shopping behind it.
		const normalized = command.trim().toLowerCase();
		if (major || normalized === "split" || normalized === "split party"
				|| normalized === "enter dungeon"
				|| normalized === "enter the dungeon") {
			return run();
		}
		const queued = this.queue.then(run);
		this.queue = queued.then(() => undefined, () => undefined);
		return queued;
	}

	private async handleGuestCommandNow(guestId: string, raw: string,
			major: boolean): Promise<boolean> {
		const character = this.guestCharacters.get(guestId);
		const pos = this.positions.get(guestId);
		const member = this.session.party.member(guestId);
		if (!member) return false;
		const command = raw.trim().toLowerCase();
		const reply = (text: string) => this.session.sendPrivate(guestId, text);

		if (!character || !pos) {
			reply("You are a guest spirit here; chat ('say ...') and "
				+ "votes still work.");
			return true;
		}
		if (member.status === "downed" || member.status === "stable") {
			reply("You are down. Death saves and your party are your "
				+ "whole world right now. ('say ...' still works.)");
			return true;
		}

		// Movement.
		const moveMatch = command.match(/^(?:walk|go|move)\s+(\w+)$/)
			?? command.match(/^(north|south|east|west|n|s|e|w)$/);
		if (moveMatch) {
			return this.moveGuest(guestId, moveMatch[1]);
		}
		if (command === "back") {
			const prev = this.previousTile.get(guestId);
			if (pos.zone === "town" && prev) {
				return this.setGuestTile(guestId, prev);
			}
			reply("No way back recorded.");
			return true;
		}
		if (command === "climb up" || command === "up") {
			if (pos.zone === "town") {
				const roof = TownMap.roofFor(TownMap.byId(pos.tileId));
				if (roof) return this.setGuestTile(guestId, roof.id);
			}
			reply("Nothing to climb here.");
			return true;
		}
		if (command === "climb down" || command === "down") {
			if (pos.zone === "town") {
				const building = TownMap.buildingFor(TownMap.byId(pos.tileId));
				if (building) return this.setGuestTile(guestId, building.id);
			}
			reply("You are already at street level.");
			return true;
		}

		if (command === "look" || command === "look around" || command === "l") {
			await this.sendView(guestId, command !== "l");
			return true;
		}
		if (command === "where" || command === "party" || command === "party list") {
			const lines = [this.session.party.partyListText()];
			for (const [id, p] of this.positions) {
				const m = this.session.party.member(id);
				if (m) lines.push("  " + m.name + " is at "
					+ this.placeName(p) + (this.following.has(id)
						? " (following)" : "") + ".");
			}
			reply(lines.join("\n"));
			return true;
		}
		if (command === "inventory" || command === "i" || command === "pack") {
			const items = character.inventory.items.map(i => i.name);
			reply("Pack: " + (items.length ? items.join(", ") : "empty")
				+ "\nPurse: " + Money.describe(character.inventory)
				+ "\nWielding: " + character.inventory.main_hand.name
				+ ", AC " + character.recalculateAC() + ".");
			return true;
		}
		if (command === "sheet" || command === "character") {
			reply(character.name + " -- level " + character.level + " "
				+ (character.race?.name ?? "") + " " + character.className()
				+ ", HP " + character.health.current + "/"
				+ character.health.max + ", AC " + character.recalculateAC()
				+ ", XP " + character.experience + ".");
			return true;
		}
		if (command === "say" || command.startsWith("say ")) {
			// Chat normally never reaches the host engine (the
			// guest client sends it as chat); a bare 'say' from
			// the action button explains itself instead of
			// reading as an unknown command.
			reply("Chat is 'say <message>' -- for example 'say hi'.");
			return true;
		}
		if (command === "help" || command === "?") {
			reply("Party commands: walk <direction> (or n/s/e/w), back, "
				+ "climb up/down, look, examine <thing>, shop, buy <item>, "
				+ "sell <item>, talk [to <npc>], inventory, sheet, party, "
				+ "where, follow, split, join host, enter dungeon, "
				+ "revive <name>, use <potion>, equip <item>, save, "
				+ "say <chat>, vote yes/no, leave. In combat: attack, "
				+ "heal, revive <name>, run.");
			return true;
		}
		if (command === "save") {
			this.writeback(guestId, "Saved home from the party.");
			reply("Your character was saved home exactly as they stand.");
			return true;
		}
		if (command === "follow") {
			this.following.add(guestId);
			reply("You follow the party. In the dungeon you move with "
				+ "the host; in town you still wander freely.");
			const hostPos = this.positions.get("host");
			if (hostPos && hostPos.zone !== "town") {
				this.positions.set(guestId, { ...hostPos });
				await this.sendView(guestId);
			}
			this.broadcastPositions();
			return true;
		}
		if (command === "split" || command === "split party") {
			if (pos.zone !== "dungeon") {
				reply("In town you are already free to wander. "
					+ "Splitting matters in the dungeon.");
				return true;
			}
			const passed = await this.session.runVote(
				character.name + " splits from the party in the dungeon",
				guestId);
			if (passed) {
				this.following.delete(guestId);
				reply("You split off. Your own rooms, your own risks. "
					+ "'join host' rejoins, 'follow' resumes following.");
				this.broadcastPositions();
			} else {
				reply("The party stays together.");
			}
			return true;
		}
		if (command === "join host" || command === "rejoin") {
			const hostPos = this.positions.get("host");
			if (!hostPos) return true;
			this.following.add(guestId);
			this.positions.set(guestId, { ...hostPos });
			this.session.party.setPosition(guestId, hostPos.zone, hostPos.tileId);
			reply("You catch up with the party at "
				+ this.placeName(hostPos) + ".");
			await this.sendView(guestId);
			this.broadcastPositions();
			return true;
		}
		if (command === "enter dungeon" || command === "enter the dungeon") {
			if (pos.zone === "dungeon") {
				reply("You are already in the dungeon.");
				return true;
			}
			if (pos.tileId !== "gate") {
				reply("The dungeon entrance is at the Town Gate. "
					+ "Walk there first (or 'join host').");
				return true;
			}
			const passed = await this.session.runVote("enter dungeon", guestId);
			if (!passed) {
				reply("The party voted not to descend.");
				return true;
			}
			this.following.add(guestId);
			this.session.broadcastLog("Party", character.name
				+ " is ready at the gate. The party descends together.");
			// Host engine performs the descent (floor choice etc.);
			// followers are pulled in by syncHostPosition.
			this.hooks.queueHostCommand("enter dungeon");
			return true;
		}

		// Shops / NPCs (serialized, per-character opinion).
		if (command === "shop" || command === "list" || command === "browse"
				|| command === "stock") {
			reply(this.shopListing(guestId));
			return true;
		}
		if (command.startsWith("buy ")) {
			reply(this.buy(guestId, command.slice(4).trim()));
			this.afterGuestChange(guestId);
			return true;
		}
		if (command.startsWith("sell ")) {
			reply(this.sell(guestId, command.slice(5).trim()));
			this.afterGuestChange(guestId);
			return true;
		}
		if (command === "talk" || command.startsWith("talk ")
				|| command.startsWith("talk to ")) {
			reply(this.talk(guestId, command));
			this.afterGuestChange(guestId);
			return true;
		}
		if (command.startsWith("examine ") || command.startsWith("x ")) {
			reply(this.examine(guestId, command.replace(/^(examine|x)\s+/, "")));
			return true;
		}
		if (command.startsWith("equip ")) {
			const wanted = command.slice(6).trim();
			const item = Items.findIn(character.inventory.items, wanted);
			if (!item) {
				reply("No " + wanted + " in your pack.");
			} else {
				reply(character.equipItem(item, false));
				this.afterGuestChange(guestId);
			}
			return true;
		}
		if (command.startsWith("use ") || command.startsWith("drink ")
				|| command === "heal") {
			reply(this.useItem(guestId, command));
			this.afterGuestChange(guestId);
			return true;
		}
		if (command.startsWith("revive ") || command.startsWith("stabilize ")) {
			const targetName = command.replace(/^(revive|stabilize)\s+/, "");
			reply(this.revive(guestId, targetName));
			return true;
		}

		if (major) {
			const passed = await this.session.runVote(command, guestId);
			if (!passed) {
				reply("The party voted no.");
				return true;
			}
			// Approved major actions run on the host engine.
			this.hooks.queueHostCommand(command);
			reply("Approved. The host carries it out.");
			return true;
		}

		reply("The party does not know '" + raw.trim() + "'. Type 'help' "
			+ "for party commands, or 'say ...' to chat.");
		return true;
	}

	private afterGuestChange(guestId: string): void {
		this.hooks.persistHost();
		this.writeback(guestId, "Party visit saved home.");
		const member = this.session.party.member(guestId);
		const character = this.guestCharacters.get(guestId);
		if (member && character) {
			member.hp = character.health.current;
			member.maxHp = character.health.max;
			member.level = character.level;
		}
		this.session.broadcastParty();
	}

	private async moveGuest(guestId: string, dirWord: string): Promise<boolean> {
		const pos = this.positions.get(guestId) as PartyPosition;
		const character = this.guestCharacters.get(guestId) as Character;
		const direction = DIRECTIONS[dirWord];
		const reply = (t: string) => this.session.sendPrivate(guestId, t);
		if (!direction) {
			reply("Walk which way? north, south, east, west.");
			return true;
		}
		if (pos.zone === "dungeon") {
			if (this.following.has(guestId)) {
				reply("You are following the host in the dungeon. "
					+ "'split' (party vote) to wander alone, or stay close.");
				return true;
			}
			const room = this.dungeonRooms.get(Number(pos.tileId));
			const exit = room?.exits.find(e => e.direction === direction.label);
			if (!exit) {
				reply("No exit " + direction.label + " from here.");
				return true;
			}
			this.previousTile.set(guestId, pos.tileId);
			const next: PartyPosition = { zone: "dungeon",
				tileId: String(exit.toRoomId), floor: pos.floor };
			this.positions.set(guestId, next);
			this.session.party.setPosition(guestId, next.zone, next.tileId);
			this.session.broadcastLog("Party", character.name + " slips "
				+ direction.label + " to " + exit.toTitle + ".");
			await this.sendView(guestId);
			this.broadcastPositions();
			return true;
		}
		if (pos.zone !== "town") {
			reply("You follow the party here; independent wandering "
				+ "is a town (and split-dungeon) thing.");
			return true;
		}
		const tile = TownMap.byId(pos.tileId);
		const next = TownMap.exits(tile).get(direction);
		if (!next) {
			reply("No exit " + direction.label + " from " + tile.name + ".");
			return true;
		}
		return this.setGuestTile(guestId, next.id);
	}

	private async setGuestTile(guestId: string, tileId: string): Promise<boolean> {
		const pos = this.positions.get(guestId) as PartyPosition;
		const character = this.guestCharacters.get(guestId) as Character;
		this.previousTile.set(guestId, pos.tileId);
		const next: PartyPosition = { zone: "town", tileId };
		this.positions.set(guestId, next);
		this.session.party.setPosition(guestId, next.zone, next.tileId);
		if (!character.visitedTiles.includes(tileId)) {
			character.visitedTiles.push(tileId);
		}
		character.townTile = tileId;
		const here = this.membersAt(next, guestId);
		if (here.length > 0) {
			this.session.broadcastLog("Party", character.name + " arrives at "
				+ this.placeName(next) + " where " + here.join(", ")
				+ " already " + (here.length === 1 ? "is" : "are") + ".");
		}
		await this.sendView(guestId);
		this.broadcastPositions();
		return true;
	}

	// --------------------------------------------------------------
	// Shops and talk
	// --------------------------------------------------------------

	private shopkeeperAt(guestId: string): TownNpc | null {
		const pos = this.positions.get(guestId);
		if (!pos || pos.zone !== "town") return null;
		const tile = TownMap.byId(pos.tileId);
		if (tile.npc === TownNpc.ROSE || tile.npc === TownNpc.BEN) {
			return tile.npc;
		}
		if (tile.id === "market" && this.town.marketDuoHere(tile.id)) {
			return TownNpc.LAWRENCE;
		}
		return null;
	}

	private shopListing(guestId: string): string {
		const character = this.guestCharacters.get(guestId) as Character;
		const keeper = this.shopkeeperAt(guestId);
		if (!keeper) {
			return "No shop here. Rose (shop), Ben (forge), and the "
				+ "market duo on market days sell goods.";
		}
		if (!this.town.alive(keeper)) return keeper.name + " is gone.";
		return this.town.withOpinionFor(keeper, character.name, () => {
			const names = keeper === TownNpc.ROSE ? this.town.stockNames()
				: keeper === TownNpc.BEN ? this.town.benStockNames()
				: this.town.marketStockNames();
			if (names.length === 0) return keeper.name + "'s shelves are bare.";
			const lines = [keeper.fullName() + "'s stock (opinion of you: "
				+ this.opinionLabel(keeper, character.name)
				+ "). 'buy <item>', 'sell <item>':"];
			for (const name of names) {
				const item = Items.byName(name);
				if (!item) continue;
				const price = keeper === TownNpc.ROSE
					? this.town.buyPriceCopper(item)
					: keeper === TownNpc.BEN
						? this.town.benSellPriceCopper(item)
						: this.town.marketPriceCopper(item);
				const qty = keeper === TownNpc.ROSE
					? " " + this.town.stockNotation(name)
					: keeper === TownNpc.LAWRENCE
						? " (" + this.town.marketStockQuantity(name) + " in stock)"
						: "";
				lines.push("  " + name + " -- " + Money.describeCopper(price) + qty);
			}
			return lines.join("\n");
		});
	}

	private buy(guestId: string, wanted: string): string {
		const character = this.guestCharacters.get(guestId) as Character;
		const keeper = this.shopkeeperAt(guestId);
		if (!keeper) return "No shop here to buy from.";
		if (!this.town.alive(keeper)) return keeper.name + " is gone.";
		const names = keeper === TownNpc.ROSE ? this.town.stockNames()
			: keeper === TownNpc.BEN ? this.town.benStockNames()
			: this.town.marketStockNames();
		const match = names.find(n => n.toLowerCase() === wanted)
			?? names.find(n => n.toLowerCase().includes(wanted));
		if (!match) return keeper.name + " does not stock '" + wanted + "'.";
		const item = Items.byName(match);
		if (!item) return "That listing is broken; tell the host.";
		const message = this.town.withOpinionFor(keeper, character.name, () =>
			keeper === TownNpc.ROSE ? this.town.buyFromRose(character, item)
			: keeper === TownNpc.BEN ? this.town.buyFromBen(character, item)
			: this.town.buyFromMarket(character, item));
		this.session.broadcastLog("Party", character.name + " shops with "
			+ keeper.name + ": " + match + ".");
		return message;
	}

	private sell(guestId: string, wanted: string): string {
		const character = this.guestCharacters.get(guestId) as Character;
		const keeper = this.shopkeeperAt(guestId);
		if (!keeper) return "No shop here to sell to.";
		if (!this.town.alive(keeper)) return keeper.name + " is gone.";
		const item = Items.findIn(character.inventory.items, wanted);
		if (!item) return "No " + wanted + " in your pack to sell.";
		const message = this.town.withOpinionFor(keeper, character.name, () =>
			keeper === TownNpc.ROSE ? this.town.sellToRose(character, item)
			: keeper === TownNpc.BEN ? this.town.sellToBen(character, item)
			: this.town.sellToMarket(character, item));
		this.session.broadcastLog("Party", character.name + " sells to "
			+ keeper.name + ": " + item.name + ".");
		return message;
	}

	private talk(guestId: string, command: string): string {
		const character = this.guestCharacters.get(guestId) as Character;
		const pos = this.positions.get(guestId) as PartyPosition;
		if (pos.zone !== "town") return "Nobody to talk to here but the party.";
		const tile = TownMap.byId(pos.tileId);
		let npc: TownNpc | null = tile.npc;
		const named = command.replace(/^talk\s*(to\s*)?/, "").trim();
		if (named) {
			npc = TownNpc.values().find(n =>
				n.name.toLowerCase() === named) ?? npc;
			if (npc && TownMap.tileForNpc(npc)?.id !== tile.id
					&& !(tile.id === "market"
						&& (npc === TownNpc.LAWRENCE || npc === TownNpc.HOLO))) {
				return npc.name + " is not here. They are at "
					+ (TownMap.tileForNpc(npc)?.name ?? "somewhere else") + ".";
			}
		}
		if (!npc) return "Nobody here to talk to but the party. ('say ...')";
		if (!this.town.alive(npc)) return npc.name + " is gone.";
		const visits = this.town.noteDialogueVisit(npc, character.name);
		const opinion = this.town.opinionFor(npc, character.name);
		// A first real conversation warms a new face slightly.
		if (visits === 1) this.town.adjustOpinionFor(npc, character.name, 2);
		const greeting = visits === 1
			? npc.name + " looks you over. \"New face. " + character.name
				+ ", is it? The town will remember you.\""
			: opinion >= 20
				? npc.name + " brightens. \"" + character.name
					+ "! Good to see you.\""
				: opinion < 0
					? npc.name + " gives you a wary nod. \"" + character.name + ".\""
					: npc.name + " nods. \"" + character.name
						+ ". What can I do for you?\"";
		return greeting + "\n(" + npc.fullName() + ", opinion of you: "
			+ this.opinionLabel(npc, character.name)
			+ ". 'shop' to trade where they sell, 'say ...' for party chat.)";
	}

	private examine(guestId: string, wanted: string): string {
		const pos = this.positions.get(guestId) as PartyPosition;
		const member = this.session.party.memberByName(wanted);
		if (member) {
			const mPos = this.positions.get(member.id);
			return member.name + " -- level " + member.level + " "
				+ member.className + ", " + member.hp + "/" + member.maxHp
				+ " HP, at " + (mPos ? this.placeName(mPos) : "unknown") + ".";
		}
		if (pos.zone === "town") {
			const tile = TownMap.byId(pos.tileId);
			if (tile.npc && tile.npc.name.toLowerCase() === wanted) {
				const character = this.guestCharacters.get(guestId) as Character;
				return tile.npc.fullName() + " is here. Opinion of you: "
					+ this.opinionLabel(tile.npc, character.name) + ".";
			}
			const look = tile.describeLook(this.town);
			if (look) return look;
		}
		return "Nothing special about the " + wanted + " from here.";
	}

	private useItem(guestId: string, command: string): string {
		const character = this.guestCharacters.get(guestId) as Character;
		const wanted = command.replace(/^(use|drink)\s+/, "").trim();
		const item = character.inventory.items.find(i =>
			/potion|elixir/i.test(i.name)
			&& (wanted === "heal" || wanted === ""
				|| i.name.toLowerCase().includes(wanted)));
		if (!item) return "No healing potion in your pack.";
		const heal = /greater|large/i.test(item.name) ? 14
			: /lesser|small|minor/i.test(item.name) ? 5 : 9;
		character.inventory.items.splice(
			character.inventory.items.indexOf(item), 1);
		character.health.current = Math.min(character.health.max,
			character.health.current + heal);
		const member = this.session.party.member(guestId);
		if (member) {
			for (const line of this.session.party.applyHealing(guestId, heal)) {
				this.session.broadcastLog("Party", line);
			}
		}
		return "You drink the " + item.name + " and recover to "
			+ character.health.current + "/" + character.health.max + " HP.";
	}

	private revive(guestId: string, targetName: string): string {
		const character = this.guestCharacters.get(guestId) as Character;
		const target = this.session.party.memberByName(targetName);
		if (!target) return "No party member named " + targetName + ".";
		if (target.status !== "downed") return target.name + " is not downed.";
		const myPos = this.positions.get(guestId);
		const theirPos = this.positions.get(target.id);
		if (!myPos || !theirPos || myPos.zone !== theirPos.zone
				|| myPos.tileId !== theirPos.tileId) {
			return target.name + " is at "
				+ (theirPos ? this.placeName(theirPos) : "unknown")
				+ " -- you have to be there to help.";
		}
		const roll = 1 + Math.floor(Math.random() * 20);
		if (roll >= 15) {
			for (const line of this.session.party.applyHealing(target.id, 1)) {
				this.session.broadcastLog("Party", character.name + " tends to "
					+ target.name + " (medicine " + roll + "). " + line);
			}
			const targetChar = this.guestCharacters.get(target.id);
			if (targetChar) {
				targetChar.health.current = Math.max(1, target.hp);
				this.writeback(target.id, "Revived in the party; saved home.");
			}
			if (target.isHost) {
				this.hooks.hostCharacter().health.current = Math.max(1, target.hp);
			}
		} else if (roll >= 10) {
			for (const line of this.session.party.stabilize(target.id)) {
				this.session.broadcastLog("Party", character.name + " tends to "
					+ target.name + " (medicine " + roll + "). " + line);
			}
		} else {
			this.session.broadcastLog("Party", character.name + " tries to help "
				+ target.name + " (medicine " + roll + ") but cannot "
				+ "stabilise them yet.");
		}
		this.session.broadcastParty();
		return "Medicine roll: " + roll + ".";
	}

	// --------------------------------------------------------------
	// Combat
	// --------------------------------------------------------------

	/**
	 * Guests sharing the host's tile/room join the fight. Combat
	 * pulls these through Combat.partyProvider.
	 */
	combatants(): PartyCombatant[] {
		const hostPos = this.positions.get("host");
		if (!hostPos) return [];
		const out: PartyCombatant[] = [];
		for (const [guestId, character] of this.guestCharacters) {
			const pos = this.positions.get(guestId);
			const member = this.session.party.member(guestId);
			if (!pos || !member || !member.connected) continue;
			if (pos.zone !== hostPos.zone || pos.tileId !== hostPos.tileId) {
				continue;
			}
			out.push({
				id: guestId,
				name: character.name,
				character,
				requestAction: (prompt: string) =>
					this.session.requestGuestAction(guestId, prompt,
						["attack", "heal", "revive", "run"]),
				notify: (text: string) =>
					this.session.sendPrivate(guestId, text),
				onHpChange: (hp: number, maxHp: number) => {
					member.hp = hp;
					member.maxHp = maxHp;
					if (hp <= 0 && member.status === "conscious") {
						member.status = "downed";
						member.saveSuccesses = 0;
						member.saveFailures = 0;
					} else if (hp > 0 && member.status !== "conscious") {
						member.status = "conscious";
						member.saveSuccesses = 0;
						member.saveFailures = 0;
					}
					this.session.broadcastParty();
					this.writeback(guestId, "Party combat saved home.");
				},
			});
		}
		return out;
	}

	/** After a fight: sync HP/status, write everyone home. */
	afterCombat(): void {
		for (const [guestId, character] of this.guestCharacters) {
			const member = this.session.party.member(guestId);
			if (member) {
				member.hp = character.health.current;
				member.maxHp = character.health.max;
				member.level = character.level;
				if (character.health.current > 0) member.status = "conscious";
			}
			this.writeback(guestId, "Party combat saved home.");
			void this.sendView(guestId);
		}
		this.session.broadcastParty();
		this.hooks.persistHost();
	}
}

