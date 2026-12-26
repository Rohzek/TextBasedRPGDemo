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

export const PROTOCOL_VERSION = 1;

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
	| { type: "leave" };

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
	return {
		name,
		level,
		className,
		race: cleanText(r.race, MAX_NAME),
		gender: cleanText(r.gender, MAX_NAME) ?? "",
		hp: Math.min(hp, maxHp),
		maxHp,
		armorClass: boundedInt(r.armorClass, 0, 30) ?? 10,
	};
}

/** Validate an inbound wire message; null = drop it. */
export function parsePartyMessage(raw: unknown): PartyMessage | null {
	let value = raw;
	if (typeof raw === "string") {
		if (raw.length > 64_000) return null;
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
