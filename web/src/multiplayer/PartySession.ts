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
import type { GuestCharacter, PartyMessage } from "./Protocol.js";
import type { PeerChannel } from "./Transport.js";

export interface HostHooks {
	/** Print a line on the host screen. */
	print(text: string): void;
	/**
	 * A guest wants the party to do something. The engine runs it
	 * (queuing it as party input) or starts a vote first when
	 * `major` is true. Return false to refuse outright.
	 */
	onGuestCommand(guestName: string, command: string, major: boolean): boolean;
	/** A guest voted; the engine may be awaiting the outcome. */
	onVote?(guestName: string, yes: boolean): void;
}

export class HostPartySession {
	readonly party: Party;
	private readonly hooks: HostHooks;
	private readonly townName: string;
	private readonly channels = new Map<string, PeerChannel>();
	private guestSeq = 0;
	/** Approved major commands waiting to be recognised by the engine. */
	private approvedMajor = new Set<string>();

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
				return;
			}
			this.handleGuestMessage(guestId, message);
		};
		channel.onClose = () => {
			const member = this.party.member(guestId);
			this.channels.delete(guestId);
			if (member !== null && member.connected) {
				this.party.setConnected(guestId, false);
				this.broadcastLog("Party", member.name + " disconnected.");
				this.broadcastParty();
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
				const major = isMajorAction(message.text);
				this.broadcastLog(member.name, "> " + message.text
					+ (major ? "  (major action -- needs a party vote)" : ""));
				if (!this.hooks.onGuestCommand(member.name, message.text, major)) {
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
			case "leave":
				this.party.setConnected(guestId, false);
				this.broadcastLog("Party", member.name + " left the party.");
				this.channels.get(guestId)?.close();
				this.channels.delete(guestId);
				this.broadcastParty();
				break;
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
		for (const channel of this.channels.values()) channel.close();
		this.channels.clear();
	}
}

// ------------------------------------------------------------------

export interface GuestHooks {
	print(text: string): void;
	onParty?(party: PartySnapshot): void;
}

export class GuestPartySession {
	private readonly channel: PeerChannel;
	private readonly hooks: GuestHooks;
	guestId = "";
	townName = "";
	party: PartySnapshot | null = null;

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
						+ ". The host's world, the host's dice -- you are visiting.");
					this.hooks.onParty?.(message.party);
					break;
				case "rejected":
					this.hooks.print("The host turned you away: " + message.reason);
					break;
				case "party":
					this.party = message.party;
					this.hooks.onParty?.(message.party);
					break;
				case "log":
					this.hooks.print(message.from === ""
						? message.text
						: (message.from === "Party" ? "[Party] " : message.from + ": ")
							+ message.text);
					break;
				case "state":
					this.hooks.print(message.summary);
					break;
				case "vote-started":
					this.hooks.print("[Party] VOTE: " + message.proposerName
						+ " proposes: " + message.action
						+ ". Type 'vote yes' or 'vote no'.");
					break;
				case "vote-result":
					this.hooks.print("[Party] Vote on '" + message.action + "': "
						+ (message.passed ? "PASSED" : "FAILED") + ". " + message.reason);
					break;
				default:
					break;
			}
		};
		channel.onClose = () => {
			this.hooks.print("[Party] Connection to the host closed.");
		};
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
