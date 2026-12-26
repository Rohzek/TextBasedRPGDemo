/**
 * Wire protocol for the multiplayer prototype (0.8.0-alpha).
 *
 * Everything a guest sends is untrusted: the host validates the
 * character snapshot's basic shape and clamps it to sane bounds
 * before it enters the party. Friends-only by design (invite code),
 * but a tampered client still cannot hand the host a level-9999
 * character with a million HP.
 */

import type { PartySnapshot } from "./Party.js";

export const PROTOCOL_VERSION = 2;

/** Cap on a guest's full character save JSON travelling in hello/writeback. */
export const MAX_CHARACTER_JSON = 200_000;

/** What a guest's character looks like when it travels to the host. */
export interface GuestCharacter {
	name: string;
	level: number;
	className: string;
	race: string | null;
	gender: string;
	hp: number;
	maxHp: number;
	armorClass: number;
	/**
	 * Full `.char` save JSON (protocol v2), so the host can rebuild
	 * the guest's real character (Load.fromJson) for independent
	 * movement/combat instead of just the display snapshot above.
	 * Optional: older/snapshot-only guests omit it. Dropped (not
	 * truncated -- truncated JSON is useless) when oversized.
	 */
	characterJson?: string;
}

/**
 * What one player currently sees (protocol v2, host -> guest).
 * Each guest gets their own view of wherever they are standing;
 * `map` is the MapState-shaped plain JSON the guest UI renders.
 */
export interface PlayerView {
	zone: string;
	tileId: string;
	title: string;
	description: string;
	exits: { direction: string; to: string }[];
	/** Names of party members / NPCs present on this tile. */
	present: string[];
	/** Suggested action labels for this tile. */
	actions: string[];
	hp: number;
	maxHp: number;
	/** MapState-shaped plain JSON; the guest UI knows the shape. */
	map: unknown;
}

/** Where one party member is standing (protocol v2). */
export interface PartyPosition {
	id: string;
	name: string;
	zone: string;
	tileId: string;
	/** Human-readable place name, when the host provides one. */
	place?: string;
}

export type PartyMessage =
	| { type: "hello"; protocol: number; character: GuestCharacter }
	| { type: "welcome"; guestId: string; townName: string; party: PartySnapshot }
	| { type: "rejected"; reason: string }
	| { type: "party"; party: PartySnapshot }
	| { type: "log"; from: string; text: string }
	| { type: "chat"; text: string }
	| { type: "command"; text: string }
	| { type: "vote"; yes: boolean }
	| { type: "vote-started"; action: string; proposerName: string }
	| { type: "vote-result"; action: string; passed: boolean; reason: string }
	| { type: "state"; summary: string }
	| { type: "leave" }
	// Protocol v2, host -> guest (independent movement):
	/** This guest's own view of where they are standing. */
	| { type: "view"; view: PlayerView }
	/** Fresh map panel only (party markers moved); no screen text. */
	| { type: "map"; map: unknown }
	/** Text for this guest only (not broadcast). */
	| { type: "private"; text: string }
	/** Combat prompt: reply with a normal "command" message. */
	| { type: "your-turn"; prompt: string; options: string[] }
	/** Guest's updated character save, to write back locally. */
	| { type: "writeback"; characterJson: string; note: string }
	/** Where everyone in the party is standing. */
	| { type: "party-positions"; positions: PartyPosition[] };

const MAX_NAME = 40;
const MAX_TEXT = 500;

function cleanText(value: unknown, max: number): string | null {
	if (typeof value !== "string") return null;
	// Strip control characters; keep ordinary punctuation/spaces.
	const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
	if (cleaned.length === 0 || cleaned.length > max) return null;
	return cleaned;
}

function boundedInt(value: unknown, min: number, max: number): number | null {
	if (typeof value !== "number" || !Number.isFinite(value)) return null;
	return Math.min(max, Math.max(min, Math.floor(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Like cleanText but for host narration (view descriptions, private
 * lines, combat prompts): newlines/tabs survive, other control
 * characters are stripped. Null when not a string or over `max`;
 * empty is allowed only when `allowEmpty`.
 */
function cleanLongText(value: unknown, max: number, allowEmpty = false): string | null {
	if (typeof value !== "string") return null;
	const cleaned = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
	if (cleaned.length > max) return null;
	if (cleaned.length === 0 && !allowEmpty) return null;
	return cleaned;
}

/** String list with per-item/total caps; junk entries are dropped. */
function cleanStringList(value: unknown, maxItems: number, maxLen: number): string[] | null {
	if (!Array.isArray(value)) return null;
	const out: string[] = [];
	for (const item of value) {
		if (out.length >= maxItems) break;
		const cleaned = cleanText(item, maxLen);
		if (cleaned !== null) out.push(cleaned);
	}
	return out;
}

/**
 * A character save JSON string within the size cap, else undefined.
 * Passed through byte-for-byte (the host's loader parses it); an
 * oversized or non-string value is dropped, never truncated.
 */
function cleanCharacterJson(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	if (value.length === 0 || value.length > MAX_CHARACTER_JSON) return undefined;
	return value;
}

/** Light shape check for a host-sent PlayerView; null = drop it. */
function validatePlayerView(raw: unknown): PlayerView | null {
	if (!isRecord(raw)) return null;
	const zone = cleanText(raw.zone, 200);
	const tileId = cleanText(raw.tileId, 200);
	const title = cleanLongText(raw.title, 500, true);
	const description = cleanLongText(raw.description, 20_000, true);
	const present = cleanStringList(raw.present, 100, MAX_NAME * 2);
	const actions = cleanStringList(raw.actions, 100, MAX_TEXT);
	const hp = boundedInt(raw.hp, 0, 10_000);
	const maxHp = boundedInt(raw.maxHp, 0, 10_000);
	if (zone === null || tileId === null || title === null
			|| description === null || present === null || actions === null
			|| hp === null || maxHp === null || !Array.isArray(raw.exits)) {
		return null;
	}
	const exits: PlayerView["exits"] = [];
	for (const exit of raw.exits) {
		if (exits.length >= 50) break;
		if (!isRecord(exit)) continue;
		const direction = cleanText(exit.direction, 100);
		const to = cleanText(exit.to, 200);
		if (direction !== null && to !== null) exits.push({ direction, to });
	}
	return {
		zone, tileId, title, description, exits, present, actions,
		hp, maxHp,
		// MapState-shaped plain JSON (or null); primitives become null.
		map: raw.map !== null && typeof raw.map === "object" ? raw.map : null,
	};
}

/** Light shape check for party positions; junk entries are dropped. */
function validatePartyPositions(raw: unknown): PartyPosition[] | null {
	if (!Array.isArray(raw)) return null;
	const positions: PartyPosition[] = [];
	for (const entry of raw) {
		if (positions.length >= 20) break;
		if (!isRecord(entry)) continue;
		const id = cleanText(entry.id, 100);
		const name = cleanText(entry.name, MAX_NAME);
		const zone = cleanText(entry.zone, 200);
		const tileId = cleanText(entry.tileId, 200);
		if (id !== null && name !== null && zone !== null && tileId !== null) {
			const position: PartyPosition = { id, name, zone, tileId };
			const place = cleanText(entry.place, 200);
			if (place !== null) position.place = place;
			positions.push(position);
		}
	}
	return positions;
}

/**
 * Validate + clamp a guest character snapshot. Returns null when the
 * shape is not recognisably a character at all.
 */
export function validateGuestCharacter(raw: unknown): GuestCharacter | null {
	if (raw === null || typeof raw !== "object") return null;
	const r = raw as Record<string, unknown>;
	const name = cleanText(r.name, MAX_NAME);
	const className = cleanText(r.className, MAX_NAME);
	const level = boundedInt(r.level, 1, 20);
	const maxHp = boundedInt(r.maxHp, 1, 500);
	const hp = boundedInt(r.hp, 0, 500);
	if (name === null || className === null || level === null
			|| maxHp === null || hp === null) {
		return null;
	}
	const character: GuestCharacter = {
		name,
		level,
		className,
		race: cleanText(r.race, MAX_NAME),
		gender: cleanText(r.gender, MAX_NAME) ?? "",
		hp: Math.min(hp, maxHp),
		maxHp,
		armorClass: boundedInt(r.armorClass, 0, 30) ?? 10,
	};
	const characterJson = cleanCharacterJson(r.characterJson);
	if (characterJson !== undefined) character.characterJson = characterJson;
	return character;
}

/** Validate an inbound wire message; null = drop it. */
export function parsePartyMessage(raw: unknown): PartyMessage | null {
	let value = raw;
	if (typeof raw === "string") {
		// Room for a hello/writeback carrying a full character save
		// (MAX_CHARACTER_JSON) plus the rest of the message.
		if (raw.length > 300_000) return null;
		try { value = JSON.parse(raw); } catch { return null; }
	}
	if (value === null || typeof value !== "object") return null;
	const m = value as Record<string, unknown>;
	switch (m.type) {
		case "hello": {
			const character = validateGuestCharacter(m.character);
			if (character === null || m.protocol !== PROTOCOL_VERSION) return null;
			return { type: "hello", protocol: PROTOCOL_VERSION, character };
		}
		case "chat":
		case "command": {
			const text = cleanText(m.text, MAX_TEXT);
			return text === null ? null : { type: m.type, text };
		}
		case "vote":
			return typeof m.yes === "boolean" ? { type: "vote", yes: m.yes } : null;
		case "leave":
			return { type: "leave" };
		case "view": {
			const view = validatePlayerView(m.view);
			return view === null ? null : { type: "view", view };
		}
		case "map":
			return { type: "map",
				map: m.map !== null && typeof m.map === "object" ? m.map : null };
		case "private": {
			const text = cleanLongText(m.text, 20_000);
			return text === null ? null : { type: "private", text };
		}
		case "your-turn": {
			const prompt = cleanLongText(m.prompt, 2_000);
			const options = cleanStringList(m.options, 50, MAX_TEXT);
			return prompt === null || options === null
				? null : { type: "your-turn", prompt, options };
		}
		case "writeback": {
			const characterJson = cleanCharacterJson(m.characterJson);
			const note = cleanLongText(m.note, 2_000, true);
			return characterJson === undefined || note === null
				? null : { type: "writeback", characterJson, note };
		}
		case "party-positions": {
			const positions = validatePartyPositions(m.positions);
			return positions === null ? null : { type: "party-positions", positions };
		}
		case "welcome":
		case "rejected":
		case "party":
		case "log":
		case "vote-started":
		case "vote-result":
		case "state":
			// Host -> guest messages; shape-checked lightly here, the
			// guest renders them as text only.
			return value as PartyMessage;
		default:
			return null;
	}
}

/**
 * Major unrecoverable actions that need a party vote before the host
 * engine runs them (Erika's design). Deliberately conservative:
 * moving the town, attacking/stealing from a named NPC, entering the
 * dungeon (permadeath territory), deleting/resetting anything.
 * Ordinary movement, talking, shopping, and looking never vote.
 */
export function isMajorAction(command: string): boolean {
	const c = command.trim().toLowerCase();
	if (c === "move town" || c === "yes move town") return true;
	if (c === "enter dungeon" || c === "enter the dungeon") return true;
	if (/^(attack|kill|steal from|steal|rob)\b/.test(c)) return true;
	if (/^(delete|reset|clear)\b.*\b(character|save|town|dungeon|registry)\b/.test(c)) return true;
	if (c === "abandon" || c === "abandon run") return true;
	return false;
}

// ------------------------------------------------------------------
// Room codes + manual (copy-paste) invite codes
// ------------------------------------------------------------------

/** Unambiguous alphabet: no 0/O, 1/I/L confusion when read aloud. */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 8;

export function normalizeRoomCode(raw: string): string | null {
	const code = raw.trim().toUpperCase().replace(/[\s-]/g, "");
	if (code.length !== ROOM_CODE_LENGTH) return null;
	for (const ch of code) {
		if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
	}
	return code;
}

export function formatRoomCode(code: string): string {
	return code.slice(0, 4) + "-" + code.slice(4);
}

/** Invite link for the hosted game; ?party=CODE pre-fills join. */
export function inviteLink(baseUrl: string, code: string): string {
	const sep = baseUrl.includes("?") ? "&" : "?";
	return baseUrl + sep + "party=" + encodeURIComponent(code);
}

/**
 * Manual signaling fallback: one copy-paste blob carrying an SDP
 * description (offer or answer) when the rohzek signaling backend
 * is unreachable (standalone build, backend not deployed yet).
 * ICE candidates are gathered before encoding (non-trickle), so a
 * single blob each way is enough.
 */
export interface ManualSignal {
	kind: "offer" | "answer";
	sdp: string;
}

export function encodeManualSignal(signal: ManualSignal): string {
	const json = JSON.stringify(signal);
	const bytes = new TextEncoder().encode(json);
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	return "RPGPARTY1." + btoa(binary)
		.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeManualSignal(text: string): ManualSignal | null {
	const trimmed = text.trim();
	if (!trimmed.startsWith("RPGPARTY1.")) return null;
	try {
		const b64 = trimmed.slice("RPGPARTY1.".length)
			.replace(/-/g, "+").replace(/_/g, "/");
		const binary = atob(b64);
		const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
		const parsed = JSON.parse(new TextDecoder().decode(bytes)) as ManualSignal;
		if ((parsed.kind !== "offer" && parsed.kind !== "answer")
				|| typeof parsed.sdp !== "string" || parsed.sdp.length > 100_000) {
			return null;
		}
		return parsed;
	} catch {
		return null;
	}
}
