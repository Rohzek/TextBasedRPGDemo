/**
 * Title-screen party flows (0.8.0-alpha): "host party" and
 * "join party". Kept out of Game.ts; the engine supplies character
 * loading/snapshots and the guest-command queue through PartyUIHost.
 *
 * Hosting tries the rohzek.com signaling backend first (short room
 * code + invite link; standalone bounces through rohzek.com too).
 * If that is unreachable -- backend not deployed yet, offline --
 * it falls back to manual copy-paste invite codes, with a copy
 * button, and says so plainly.
 */

import { GuestPartySession, HostPartySession } from "./PartySession.js";
import { formatRoomCode, inviteLink, normalizeRoomCode } from "./Protocol.js";
import type { GuestCharacter } from "./Protocol.js";
import { GuestTransport, HostTransport, ManualGuestPeer, ManualHostPeer, webRtcAvailable } from "./Transport.js";
import { isStandalone } from "../util/Standalone.js";
import { Style } from "../util/Style.js";

export interface PartyUIHost {
	/** Print a line; style defaults to party magenta (Style.NPC). */
	print(text: string, style?: Style): Promise<void>;
	/** Clear the terminal for a fresh scene (guest view refresh). */
	clearScreen?(): void;
	readLine(): Promise<string | null>;
	setActions(actions: string[]): void;
	/** Copy text to clipboard; false if unavailable. */
	copyText?(text: string): Promise<boolean>;
	saves(): string[];
	/** Load a saved character as the host's character. */
	loadCharacter(name: string): Promise<boolean>;
	/** Snapshot of the loaded host character. */
	hostCharacter(): GuestCharacter | null;
	/** Snapshot of a saved character to bring as a guest (not loaded). */
	guestCharacter(name: string): Promise<GuestCharacter | null>;
	townName(): string;
	/** Hand the live host session to the engine. */
	onHostSession(session: HostPartySession, stopTransport: () => void): void;
	/** Route a guest command into the party world (0.9.0). */
	queueGuestCommand(guestId: string, guestName: string,
		command: string, major: boolean): void;
	onGuestJoined(guestId: string, character: GuestCharacter): void;
	onGuestLeft(guestId: string): void;
	/** Guest side: render the party map panel. */
	setMap?(map: unknown): void;
	/** Guest side: write a returned character save home. */
	writebackCharacter?(characterJson: string): boolean;
}

function partyCodeFromUrl(): string | null {
	try {
		const params = new URLSearchParams(window.location.search);
		const raw = params.get("party");
		return raw === null ? null : normalizeRoomCode(raw);
	} catch {
		return null;
	}
}

async function pickCharacter(ui: PartyUIHost, prompt: string): Promise<string | null> {
	const saves = ui.saves();
	if (saves.length === 0) {
		await ui.print("No saved characters yet. Create one first ('new'), "
			+ "then host or join a party with them.");
		return null;
	}
	await ui.print(prompt + " " + saves.join(", "));
	ui.setActions([...saves, "cancel"]);
	const name = await ui.readLine();
	if (name === null || name.trim().toLowerCase() === "cancel") return null;
	const match = saves.find(s => s.toLowerCase() === name.trim().toLowerCase());
	if (match === undefined) {
		await ui.print("No save by that name.");
		return null;
	}
	return match;
}

/**
 * Host flow. Returns true when a character is loaded and the party
 * is open (engine proceeds into town); false to stay on the title.
 */
export async function hostPartyFlow(ui: PartyUIHost): Promise<boolean> {
	if (!webRtcAvailable()) {
		await ui.print("This browser has no WebRTC, so party play is not "
			+ "available here. Solo play is unaffected.");
		return false;
	}
	await ui.print("=== Host a party (experimental) ===");
	await ui.print("Friends join YOUR world with their characters and "
		+ "walk it independently: their own tiles, shops, and combat "
		+ "turns, in your town. Your browser runs the world and rolls "
		+ "the dice. Dropping to 0 HP downs you instead of killing you, "
		+ "major actions need a party vote that only passes if you vote "
		+ "yes, and guests take their changes home with them.");
	const name = await pickCharacter(ui, "Which character hosts?");
	if (name === null) return false;
	if (!await ui.loadCharacter(name)) {
		await ui.print("Could not load " + name + ".");
		return false;
	}
	const hostCharacter = ui.hostCharacter();
	if (hostCharacter === null) return false;

	const session = new HostPartySession(hostCharacter, ui.townName(), {
		print: (text) => { void ui.print(text); },
		onGuestCommand: (guestName, command, major, guestId) => {
			ui.queueGuestCommand(guestId ?? "", guestName, command, major);
			return true;
		},
		onGuestJoined: (guestId, character) => ui.onGuestJoined(guestId, character),
		onGuestLeft: (guestId) => ui.onGuestLeft(guestId),
	});

	const transport = new HostTransport();
	transport.onGuestChannel = (_guestId, channel) => session.acceptGuest(channel);
	transport.onGuestJoining = (_guestId, guestName) => {
		void ui.print("[Party] " + guestName + " is joining...");
	};
	transport.onGuestFailed = (_guestId, guestName) => {
		void ui.print("[Party] " + guestName + "'s connection failed "
			+ "before it opened (usually a router/NAT issue). They can "
			+ "try again, or use a manual invite code.");
	};
	transport.onError = (message) => { void ui.print("[Party] " + message); };
	try {
		const code = await transport.start(hostCharacter.name);
		ui.onHostSession(session, () => transport.stop());
		await ui.print("Party open! Invite code: " + formatRoomCode(code));
		try {
			await ui.print("Invite link: "
				+ inviteLink(isStandalone() ? "https://rohzek.com/rpg/"
					: window.location.origin + window.location.pathname, code));
		} catch { /* non-browser front end */ }
		await ui.print("Friends pick 'join party' on the title screen and "
			+ "enter the code. The room stays open while you play; guests "
			+ "can join in town.");
		// Pause on the invite screen so the code can actually be
		// read/copied before town text scrolls it away.
		if (await ui.copyText?.(formatRoomCode(code))) {
			await ui.print("Invite code copied to your clipboard.");
		}
		while (true) {
			ui.setActions(["copy invite code", "continue"]);
			const choice = await ui.readLine();
			if (choice?.trim().toLowerCase() !== "copy invite code") break;
			await ui.print(await ui.copyText?.(formatRoomCode(code))
				? "Invite code copied."
				: "Copy failed -- the code is " + formatRoomCode(code) + ".");
		}
		await ui.print("Heading into " + ui.townName() + "...");
		return true;
	} catch (error) {
		await ui.print("Signaling backend unreachable ("
			+ (error instanceof Error ? error.message : String(error))
			+ "). Falling back to manual invite codes.");
		return manualHostFlow(ui, session);
	}
}

async function manualHostFlow(ui: PartyUIHost,
		session: HostPartySession): Promise<boolean> {
	const peers: ManualHostPeer[] = [];
	ui.onHostSession(session, () => { for (const p of peers) p.close(); });
	while (true) {
		const peer = new ManualHostPeer();
		peers.push(peer);
		const invite = await peer.inviteCode();
		await ui.print("Send this invite code to ONE friend (it works once):");
		await ui.print(invite);
		await ui.print("Paste their reply code here, or type 'done' to head "
			+ "into town with whoever has joined.");
		let reply: string | null;
		while (true) {
			ui.setActions(["copy invite code", "done"]);
			reply = await ui.readLine();
			if (reply?.trim().toLowerCase() !== "copy invite code") break;
			await ui.print(await ui.copyText?.(invite)
				? "Invite code copied."
				: "Copy failed -- select the code above manually.");
		}
		if (reply === null || reply.trim().toLowerCase() === "done") {
			return true;
		}
		try {
			const channel = await peer.acceptReply(reply.trim());
			// Manual channels may still be connecting; hello arrives
			// once the data channel opens.
			session.acceptGuest(channel);
			await ui.print("Reply accepted -- connecting. Add another friend, "
				+ "or type 'done' at the next prompt.");
		} catch (error) {
			await ui.print(error instanceof Error ? error.message : String(error));
			return true;
		}
	}
}

/**
 * Guest flow: connect, then a shared-transcript loop. Typed lines
 * are party commands for the host engine, except 'say ...' (chat),
 * 'vote yes/no', 'party' (list), and 'leave'. Always returns false
 * (back to title) when the visit ends.
 */
export async function joinPartyFlow(ui: PartyUIHost): Promise<boolean> {
	if (!webRtcAvailable()) {
		await ui.print("This browser has no WebRTC, so party play is not "
			+ "available here. Solo play is unaffected.");
		return false;
	}
	await ui.print("=== Join a party (experimental) ===", Style.TITLE);
	await ui.print("You visit the host's world with your character and "
		+ "walk it yourself: your own tiles, shops, and combat turns. "
		+ "The host's browser runs everything, and what happens to your "
		+ "character there (loot, wounds, purchases) is saved home.");
	const name = await pickCharacter(ui, "Which character travels?");
	if (name === null) return false;
	const character = await ui.guestCharacter(name);
	if (character === null) {
		await ui.print("Could not read " + name + "'s save.");
		return false;
	}

	const fromUrl = partyCodeFromUrl();
	await ui.print(fromUrl !== null
		? "Invite code from the link: " + formatRoomCode(fromUrl)
			+ ". Press Enter to use it, paste a different code, or paste "
			+ "a manual invite code."
		: "Enter the host's invite code (like ABCD-EFGH), or paste a "
			+ "manual invite code.");
	ui.setActions(fromUrl !== null ? ["", "cancel"] : ["cancel"]);
	const entered = await ui.readLine();
	if (entered === null || entered.trim().toLowerCase() === "cancel") return false;
	const text = entered.trim() === "" && fromUrl !== null ? fromUrl : entered.trim();

	let session: GuestPartySession;
	// The view currently on screen, so a duplicate view (host
	// resync, follower pull-in) does not print the same square
	// twice. Any other line landing after it re-arms the refresh.
	let viewSignature = "";
	let viewOnScreen = false;
	const hooks = {
		print: (line: string, style?: Style) => {
			viewOnScreen = false;
			void ui.print(line, style);
		},
		onMap: (map: unknown) => { ui.setMap?.(map); },
		onView: (view: import("./Protocol.js").PlayerView) => {
			const signature = [view.zone, view.tileId, view.title,
				view.description,
				view.exits.map(e => e.direction + ">" + e.to).join(","),
				view.present.join(",")].join("|");
			ui.setMap?.(view.map);
			ui.setActions(view.actions);
			if (signature === viewSignature && viewOnScreen) return;
			viewSignature = signature;
			viewOnScreen = true;
			// Scene refresh, like solo play: clear the old square
			// (and any queued backlog) instead of appending the
			// new description under everything since joining.
			ui.clearScreen?.();
			// clearScreen retires prompt buttons; restore this
			// view's actions after it.
			ui.setActions(view.actions);
			void ui.print(view.title, Style.TITLE);
			void ui.print(view.description, Style.DEFAULT);
			if (view.exits.length > 0) {
				void ui.print("Exits: " + view.exits.map(e =>
					e.direction + " to " + e.to).join(", ") + ".", Style.EXIT);
			}
		},
		onWriteback: (characterJson: string, _note: string) => {
			const ok = ui.writebackCharacter?.(characterJson) ?? false;
			if (!ok) void ui.print("[Party] Could not save your character home!",
				Style.WARNING);
		},
		onYourTurn: (_prompt: string, options: string[]) => {
			ui.setActions(options);
		},
	};
	if (text.startsWith("RPGPARTY1.")) {
		const peer = new ManualGuestPeer();
		try {
			const { code, channel } = await peer.replyCode(text);
			session = new GuestPartySession(channel, hooks);
			await ui.print("Send this reply code back to the host:");
			await ui.print(code);
			while (true) {
				ui.setActions(["copy reply code", "continue"]);
				const choice = await ui.readLine();
				if (choice?.trim().toLowerCase() !== "copy reply code") break;
				await ui.print(await ui.copyText?.(code)
					? "Reply code copied."
					: "Copy failed -- select the code above manually.");
			}
			await ui.print("Connecting... (the host pastes your reply, then "
				+ "the party opens)");
		} catch (error) {
			await ui.print(error instanceof Error ? error.message : String(error));
			return false;
		}
	} else {
		const code = normalizeRoomCode(text);
		if (code === null) {
			await ui.print("That is not a valid invite code.");
			return false;
		}
		const transport = new GuestTransport();
		try {
			await ui.print("Joining party " + formatRoomCode(code) + "...");
			const channel = await transport.join(code, character.name);
			session = new GuestPartySession(channel, hooks);
		} catch (error) {
			await ui.print(error instanceof Error ? error.message : String(error));
			return false;
		}
	}

	// Hello may need the channel open; WebRTC queues sends until
	// then in practice, but retry briefly to be safe.
	session.hello(character);
	await ui.print("In the party. Walk with 'north'/'south'/'east'/"
		+ "'west', 'look', 'shop', 'buy <item>', 'talk', 'party', "
		+ "'where', 'help' for everything, 'say ...' to chat, "
		+ "'vote yes/no' when asked, 'leave' to go home.");
	ui.setActions(["look", "north", "south", "east", "west", "party", "help"]);
	while (true) {
		const line = await ui.readLine();
		if (line === null) { session.leave(); return false; }
		const choice = line.trim();
		const lower = choice.toLowerCase();
		if (lower === "leave" || lower === "quit") {
			session.leave();
			await ui.print("You head home, changes and all.");
			return false;
		}
		if (lower === "party") {
			if (session.party === null) {
				await ui.print("Still connecting...");
			} else {
				for (const m of session.party.members) {
					await ui.print("  " + m.name + " -- level " + m.level + " "
						+ m.className + ", " + m.hp + "/" + m.maxHp + " HP"
						+ (m.isHost ? " (host)" : "")
						+ (m.status !== "conscious" ? " " + m.status.toUpperCase() : ""));
				}
			}
			continue;
		}
		if (lower === "vote yes" || lower === "vote no") {
			session.vote(lower === "vote yes");
			continue;
		}
		if (lower === "say") {
			// The 'say' action button lands here: ask for the
			// message instead of sending a bare 'say' the host
			// engine does not know.
			await ui.print("Say what to the party?", Style.COMMAND);
			ui.setActions(["cancel"]);
			const spoken = await ui.readLine();
			if (spoken !== null && spoken.trim() !== ""
					&& spoken.trim().toLowerCase() !== "cancel") {
				session.chat(spoken.trim());
			}
			continue;
		}
		if (lower.startsWith("say ")) {
			session.chat(choice.slice(4));
			continue;
		}
		if (choice !== "") session.command(choice);
	}
}
