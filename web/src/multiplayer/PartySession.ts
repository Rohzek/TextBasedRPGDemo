/**
 * Host/guest party sessions over PeerChannels (0.8.0-alpha).
 *
 * The host session owns the authoritative Party, validates guest
 * characters, routes guest commands into the host engine (through
 * the onGuestCommand callback -- the engine decides what runs and
 * when a vote is needed), and broadcasts the shared transcript,
 * party list, and state summaries. Guests send chat/commands/votes
 * and render what the host broadcasts; their own engine never runs
 * the world.
 *
 * Transport-agnostic on purpose: tests drive it with loopback
 * channels, the browser drives it with WebRTC data channels.
 */

import { Party } from "./Party.js";
import type { PartySnapshot } from "./Party.js";
import { PROTOCOL_VERSION, isMajorAction, parsePartyMessage } from "./Protocol.js";
import type {
	GuestCharacter, PartyMessage, PartyPosition, PlayerView,
} from "./Protocol.js";
import type { PeerChannel } from "./Transport.js";
import { Style } from "../util/Style.js";

export interface HostHooks {
	/** Print a line on the host screen. */
	print(text: string): void;
	/**
	 * A guest wants to do something. The engine runs it (for that
	 * guest, under independent movement) or starts a vote first
	 * when `major` is true. Return false to refuse outright.
	 * `guestId` is the session id ("guest-1", ...) for replying
	 * with sendView/sendPrivate/etc.; older implementers that
	 * declare only the first three parameters still satisfy this.
	 */
	onGuestCommand(guestName: string, command: string, major: boolean,
		guestId: string): boolean;
	/** A guest voted; the engine may be awaiting the outcome. */
	onVote?(guestName: string, yes: boolean): void;
	/**
	 * A guest finished joining (welcome already sent, so sendView
	 * from here arrives after it). `character` is the validated
	 * snapshot, including characterJson when the guest sent one.
	 */
	onGuestJoined?(guestId: string, character: GuestCharacter): void;
	/** A guest left or disconnected (called once per guest). */
	onGuestLeft?(guestId: string): void;
}

export class HostPartySession {
	readonly party: Party;
	private readonly hooks: HostHooks;
	private readonly townName: string;
	private readonly channels = new Map<string, PeerChannel>();
	private guestSeq = 0;
	/** Approved major commands waiting to be recognised by the engine. */
	private approvedMajor = new Set<string>();
	/** Guests the engine is awaiting a combat command from. */
	private readonly pendingActions = new Map<string, {
		resolve: (command: string) => void;
		timer: ReturnType<typeof setTimeout>;
	}>();

	constructor(hostCharacter: GuestCharacter, townName: string, hooks: HostHooks) {
		this.party = new Party({
			id: "host",
			name: hostCharacter.name,
			level: hostCharacter.level,
			className: hostCharacter.className,
			race: hostCharacter.race,
			hp: hostCharacter.hp,
			maxHp: hostCharacter.maxHp,
		});
		this.townName = townName;
		this.hooks = hooks;
	}

	guestCount(): number {
		return this.party.members.filter(m => !m.isHost && m.connected).length;
	}

	/** Wire a freshly opened guest channel into the session. */
	acceptGuest(channel: PeerChannel): void {
		const guestId = "guest-" + (++this.guestSeq);
		let welcomed = false;
		channel.onMessage = (text) => {
			const message = parsePartyMessage(text);
			if (message === null) return;
			if (!welcomed) {
				if (message.type !== "hello") {
					this.send(channel, { type: "rejected",
						reason: "Say hello first (protocol mismatch?)." });
					channel.close();
					return;
				}
				const error = this.party.addGuest({
					id: guestId,
					name: message.character.name,
					level: message.character.level,
					className: message.character.className,
					race: message.character.race,
					hp: message.character.hp,
					maxHp: message.character.maxHp,
				});
				if (error !== null) {
					this.send(channel, { type: "rejected", reason: error });
					channel.close();
					return;
				}
				welcomed = true;
				this.channels.set(guestId, channel);
				this.send(channel, { type: "welcome", guestId,
					townName: this.townName, party: this.party.snapshot() });
				this.broadcastLog("Party", message.character.name
					+ " (level " + message.character.level + " "
					+ message.character.className + ") has joined the party in "
					+ this.townName + ".");
				this.broadcastParty();
				this.hooks.onGuestJoined?.(guestId, message.character);
				return;
			}
			this.handleGuestMessage(guestId, message);
		};
		channel.onClose = () => {
			const member = this.party.member(guestId);
			this.channels.delete(guestId);
			// Only a still-connected member is a fresh departure; a
			// guest who already sent "leave" was reported then.
			if (member !== null && member.connected) {
				this.party.setConnected(guestId, false);
				this.settlePendingAction(guestId, "attack");
				this.broadcastLog("Party", member.name + " disconnected.");
				this.broadcastParty();
				this.hooks.onGuestLeft?.(guestId);
			}
		};
	}

	private handleGuestMessage(guestId: string, message: PartyMessage): void {
		const member = this.party.member(guestId);
		if (member === null) return;
		switch (message.type) {
			case "chat":
				this.broadcastLog(member.name, message.text);
				break;
			case "command": {
				// A guest the engine is awaiting a combat action from
				// answers with a plain command; consume it here instead
				// of routing it as a fresh party command.
				if (this.settlePendingAction(guestId, message.text)) break;
				const major = isMajorAction(message.text);
				this.broadcastLog(member.name, "> " + message.text
					+ (major ? "  (major action -- needs a party vote)" : ""));
				if (!this.hooks.onGuestCommand(member.name, message.text, major, guestId)) {
					this.broadcastLog("Party", "The host declined that command.");
				}
				break;
			}
			case "vote": {
				this.broadcastLog(member.name,
					"votes " + (message.yes ? "YES" : "NO") + ".");
				const resolved = this.party.castVote(guestId, message.yes);
				this.hooks.onVote?.(member.name, message.yes);
				if (resolved !== null) this.announceVoteResult();
				this.broadcastParty();
				break;
			}
			case "leave": {
				const wasConnected = member.connected;
				this.party.setConnected(guestId, false);
				this.settlePendingAction(guestId, "attack");
				this.broadcastLog("Party", member.name + " left the party.");
				this.channels.get(guestId)?.close();
				this.channels.delete(guestId);
				this.broadcastParty();
				if (wasConnected) this.hooks.onGuestLeft?.(guestId);
				break;
			}
			default:
				break;
		}
	}

	// --------------------------------------------------------------
	// Host-initiated broadcasts + votes
	// --------------------------------------------------------------

	private send(channel: PeerChannel, message: PartyMessage): void {
		channel.send(JSON.stringify(message));
	}

	broadcast(message: PartyMessage): void {
		for (const channel of this.channels.values()) this.send(channel, message);
	}

	/** Shared transcript line: host screen + every guest. */
	broadcastLog(from: string, text: string): void {
		this.hooks.print(from === "Party" ? "[Party] " + text : from + ": " + text);
		this.broadcast({ type: "log", from, text });
	}

	/** Engine transcript line (already printed on the host). */
	broadcastTranscript(text: string): void {
		if (text.trim() === "") return;
		this.broadcast({ type: "log", from: "", text });
	}

	broadcastParty(): void {
		this.broadcast({ type: "party", party: this.party.snapshot() });
	}

	broadcastState(summary: string): void {
		this.broadcast({ type: "state", summary });
	}

	// --------------------------------------------------------------
	// Per-guest sends + combat prompts (protocol v2)
	// --------------------------------------------------------------

	/** Send to one guest; false when that guest is not connected. */
	private sendToGuest(guestId: string, message: PartyMessage): boolean {
		const channel = this.channels.get(guestId);
		if (channel === undefined) return false;
		this.send(channel, message);
		return true;
	}

	/** Text for one guest only (their private narration/results). */
	sendPrivate(guestId: string, text: string): boolean {
		return this.sendToGuest(guestId, { type: "private", text });
	}

	/** One guest's view of where they stand; also records position. */
	sendView(guestId: string, view: PlayerView): boolean {
		this.party.setPosition(guestId, view.zone, view.tileId);
		return this.sendToGuest(guestId, { type: "view", view });
	}

	/** Fresh map panel for one guest (markers moved, screen untouched). */
	sendMap(guestId: string, map: unknown): boolean {
		return this.sendToGuest(guestId, { type: "map", map });
	}

	/** Return a guest's updated character save for local writeback. */
	sendWriteback(guestId: string, characterJson: string, note: string): boolean {
		return this.sendToGuest(guestId, { type: "writeback", characterJson, note });
	}

	/** Tell every guest where everyone stands; also records positions. */
	broadcastPositions(positions: PartyPosition[]): void {
		for (const position of positions) {
			this.party.setPosition(position.id, position.zone, position.tileId);
		}
		this.broadcast({ type: "party-positions", positions });
	}

	/**
	 * Prompt one guest for their combat action and await their next
	 * command (consumed by the session, not routed to
	 * onGuestCommand). Resolves "attack" on timeout, if the guest
	 * is not connected, or if they leave/disconnect while awaited,
	 * so combat never hangs on a silent guest.
	 */
	requestGuestAction(guestId: string, prompt: string, options: string[],
			timeoutMs = 90_000): Promise<string> {
		if (!this.channels.has(guestId)) return Promise.resolve("attack");
		// A second prompt supersedes a still-pending one.
		this.settlePendingAction(guestId, "attack");
		return new Promise<string>((resolve) => {
			const timer = setTimeout(() => {
				this.pendingActions.delete(guestId);
				resolve("attack");
			}, timeoutMs);
			// Do not keep a Node process alive just for this wait.
			(timer as { unref?: () => void }).unref?.();
			this.pendingActions.set(guestId, { resolve, timer });
			this.sendToGuest(guestId, { type: "your-turn", prompt, options });
		});
	}

	/** Resolve a pending combat prompt; true when one was pending. */
	private settlePendingAction(guestId: string, command: string): boolean {
		const pending = this.pendingActions.get(guestId);
		if (pending === undefined) return false;
		this.pendingActions.delete(guestId);
		clearTimeout(pending.timer);
		pending.resolve(command);
		return true;
	}

	/**
	 * Start a vote for a major action and wait for it to resolve
	 * (all votes in, host veto, or timeout). The proposer counts as
	 * yes. With no guests connected there is nobody to vote with,
	 * so it passes immediately.
	 */
	async runVote(action: string, proposerId = "host"): Promise<boolean> {
		if (this.guestCount() === 0) return true;
		const vote = this.party.startVote(action, proposerId);
		if (vote === null) {
			this.broadcastLog("Party", "A vote is already running; wait for it.");
			return false;
		}
		const proposer = this.party.member(proposerId);
		this.broadcastLog("Party", "VOTE: " + (proposer?.name ?? "Someone")
			+ " proposes: " + action
			+ ". Type 'vote yes' or 'vote no'. It only passes if the host votes yes.");
		this.broadcast({ type: "vote-started", action,
			proposerName: proposer?.name ?? "" });
		this.broadcastParty();
		while (!vote.resolved) {
			await new Promise(resolve => setTimeout(resolve, 250));
			if (this.party.tickVote() !== null) break;
		}
		this.announceVoteResult();
		this.broadcastParty();
		if (vote.passed) {
			this.approvedMajor.add(action.trim().toLowerCase());
			// 'move town' asks for a typed confirmation next; the
			// vote already covered it, do not vote twice.
			if (action.trim().toLowerCase() === "move town") {
				this.approvedMajor.add("yes move town");
			}
		}
		return vote.passed;
	}

	private announceVoteResult(): void {
		const vote = this.party.activeVote;
		if (vote === null || !vote.resolved) return;
		this.broadcastLog("Party", "Vote on '" + vote.action + "': "
			+ (vote.passed ? "PASSED" : "FAILED") + ". " + vote.reason);
		this.broadcast({ type: "vote-result", action: vote.action,
			passed: vote.passed, reason: vote.reason });
	}

	/** Host typed a vote (or a guest command needs the host's vote). */
	hostVote(yes: boolean): void {
		this.broadcastLog(this.party.host().name, "votes " + (yes ? "YES" : "NO") + ".");
		const resolved = this.party.castVote("host", yes);
		if (resolved !== null) this.announceVoteResult();
		this.broadcastParty();
	}

	/** Consume a one-time approval for a major command. */
	consumeApproval(command: string): boolean {
		const key = command.trim().toLowerCase();
		if (!this.approvedMajor.has(key)) return false;
		this.approvedMajor.delete(key);
		return true;
	}

	close(): void {
		for (const guestId of [...this.pendingActions.keys()]) {
			this.settlePendingAction(guestId, "attack");
		}
		for (const channel of this.channels.values()) channel.close();
		this.channels.clear();
	}
}

// ------------------------------------------------------------------

export interface GuestHooks {
	/**
	 * Print a line on the guest screen. Style is semantic (see
	 * util/Style): party chat/log lines arrive as Style.NPC
	 * (magenta), the guest's own narration/private results as
	 * Style.DEFAULT, votes as Style.WARNING. Rendering every
	 * guest line magenta was the 2026-12-26 playtest bug.
	 */
	print(text: string, style?: Style): void;
	/** Fresh map panel arrived (party markers moved). */
	onMap?(map: unknown): void;
	onParty?(party: PartySnapshot): void;
	/**
	 * This guest's own view arrived (protocol v2). When provided,
	 * the hook renders it; otherwise the session prints a plain
	 * title/description/exits/present block.
	 */
	onView?(view: PlayerView): void;
	/** Updated character save to write back locally, with a note. */
	onWriteback?(characterJson: string, note: string): void;
	/** Combat prompt; answer with command(...) as usual. */
	onYourTurn?(prompt: string, options: string[]): void;
	/** Where everyone in the party is standing. */
	onPositions?(positions: PartyPosition[]): void;
}

export class GuestPartySession {
	private readonly channel: PeerChannel;
	private readonly hooks: GuestHooks;
	guestId = "";
	townName = "";
	party: PartySnapshot | null = null;
	/** Most recent view the host sent this guest (protocol v2). */
	lastView: PlayerView | null = null;
	/** Most recent party positions the host broadcast. */
	positions: PartyPosition[] = [];

	constructor(channel: PeerChannel, hooks: GuestHooks) {
		this.channel = channel;
		this.hooks = hooks;
		channel.onMessage = (text) => {
			const message = parsePartyMessage(text);
			if (message === null) return;
			switch (message.type) {
				case "welcome":
					this.guestId = message.guestId;
					this.townName = message.townName;
					this.party = message.party;
					this.hooks.print("Joined the party in " + message.townName
						+ ". The host's world, the host's dice -- you are visiting.",
						Style.NPC);
					this.hooks.onParty?.(message.party);
					break;
				case "rejected":
					this.hooks.print("The host turned you away: " + message.reason,
						Style.WARNING);
					break;
				case "party":
					this.party = message.party;
					this.hooks.onParty?.(message.party);
					break;
				case "log":
					// Shared party lines (chat, arrivals, votes) are
					// magenta; mirrored combat narration (from "")
					// is ordinary narration in the default color.
					this.hooks.print(message.from === ""
						? message.text
						: (message.from === "Party" ? "[Party] " : message.from + ": ")
							+ message.text,
						message.from === "" ? Style.DEFAULT : Style.NPC);
					break;
				case "state":
					this.hooks.print(message.summary, Style.NPC);
					break;
				case "vote-started":
					this.hooks.print("[Party] VOTE: " + message.proposerName
						+ " proposes: " + message.action
						+ ". Type 'vote yes' or 'vote no'.", Style.WARNING);
					break;
				case "vote-result":
					this.hooks.print("[Party] Vote on '" + message.action + "': "
						+ (message.passed ? "PASSED" : "FAILED") + ". " + message.reason,
						Style.WARNING);
					break;
				case "map":
					this.hooks.onMap?.(message.map);
					break;
				case "view":
					this.lastView = message.view;
					if (this.hooks.onView !== undefined) {
						this.hooks.onView(message.view);
					} else {
						this.printView(message.view);
					}
					break;
				case "private":
					this.hooks.print(message.text, Style.DEFAULT);
					break;
				case "your-turn":
					this.hooks.print(message.prompt
						+ (message.options.length > 0
							? "\nOptions: " + message.options.join(", ")
							: ""), Style.COMMAND);
					this.hooks.onYourTurn?.(message.prompt, message.options);
					break;
				case "writeback":
					this.hooks.onWriteback?.(message.characterJson, message.note);
					if (message.note !== "") this.hooks.print(message.note, Style.NPC);
					break;
				case "party-positions":
					this.positions = message.positions;
					this.hooks.onPositions?.(message.positions);
					break;
				default:
					break;
			}
		};
		channel.onClose = () => {
			this.hooks.print("[Party] Connection to the host closed.",
				Style.WARNING);
		};
	}

	/** Plain-text fallback rendering when no onView hook is set. */
	private printView(view: PlayerView): void {
		const lines: string[] = [];
		if (view.title !== "") lines.push(view.title);
		if (view.description !== "") lines.push(view.description);
		if (view.exits.length > 0) {
			lines.push("Exits: " + view.exits
				.map(exit => exit.direction + " (to " + exit.to + ")")
				.join(", "));
		}
		if (view.present.length > 0) {
			lines.push("Present: " + view.present.join(", "));
		}
		lines.push("HP " + view.hp + "/" + view.maxHp);
		this.hooks.print(lines.join("\n"), Style.DEFAULT);
	}

	hello(character: GuestCharacter): void {
		this.channel.send(JSON.stringify(
			{ type: "hello", protocol: PROTOCOL_VERSION, character }));
	}

	chat(text: string): void {
		this.channel.send(JSON.stringify({ type: "chat", text }));
	}

	command(text: string): void {
		this.channel.send(JSON.stringify({ type: "command", text }));
	}

	vote(yes: boolean): void {
		this.channel.send(JSON.stringify({ type: "vote", yes }));
	}

	leave(): void {
		this.channel.send(JSON.stringify({ type: "leave" }));
		this.channel.close();
	}
}
