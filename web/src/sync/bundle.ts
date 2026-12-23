import {
	SAVE_KEY_PREFIX,
	buildSaveBundle,
	parseSaveBundle,
} from "../ui/TerminalIO.js";
import type { KeyValueBacking } from "../util/savegame/SaveStorage.js";

/**
 * Save-bundle helpers for account sync. The bundle is EXACTLY the
 * export/import document ({ app, version, exportedAt, saves }) -
 * buildSaveBundle/parseSaveBundle from TerminalIO are reused so
 * the synced shape can never drift from the file shape. Sync
 * metadata lives under a non-`rpg:` key (see accountSync.ts), so
 * export/import never carries it and applying a bundle never
 * wipes it.
 */

export type SaveEntries = Record<string, string>;

/**
 * A save worth protecting: it has the persistent town or at
 * least one character. Settings / NPC sheets / UI preferences /
 * run-or-backup leftovers alone are what a fresh browser (e.g.
 * the phone's standalone app before first login) accumulates
 * without ever starting a game - "fresh", never a save that may
 * replace a real one. Town alone or a character alone still
 * counts: deleting every character (town remains) or resetting
 * the town (characters remain) is a real, syncable state.
 */
export function isMeaningfulSave(entries: SaveEntries): boolean
{
	return "rpg:town" in entries
		|| Object.keys(entries).some(
			(key) => key.startsWith("rpg:char:")
				&& key.length > "rpg:char:".length);
}

/** Every `rpg:` entry currently in the backing (the export set). */
export function collectEntries(backing: KeyValueBacking): SaveEntries
{
	const entries: SaveEntries = {};
	for (let i = 0; i < backing.length; i++)
	{
		const key = backing.key(i);
		if (key !== null && key.startsWith(SAVE_KEY_PREFIX))
		{
			entries[key] = backing.getItem(key) ?? "";
		}
	}
	return entries;
}

/**
 * Replace every `rpg:` entry in the backing with `entries`
 * (the import operation, minus the confirm/reload). Non-`rpg:`
 * keys - the rohzek.com login, sync metadata - are untouched.
 */
export function applyEntries(backing: KeyValueBacking, entries: SaveEntries): void
{
	const existing: string[] = [];
	for (let i = 0; i < backing.length; i++)
	{
		const key = backing.key(i);
		if (key !== null && key.startsWith(SAVE_KEY_PREFIX))
		{
			existing.push(key);
		}
	}
	for (const key of existing)
	{
		backing.removeItem(key);
	}
	for (const [key, value] of Object.entries(entries))
	{
		if (key.startsWith(SAVE_KEY_PREFIX))
		{
			backing.setItem(key, value);
		}
	}
}

/** Bundle JSON string for these entries, as export writes it. */
export function entriesToBundle(entries: SaveEntries, exportedAt: string): string
{
	return buildSaveBundle(entries, exportedAt);
}

/**
 * Entries from a bundle JSON string, validated exactly like an
 * imported file. Throws (player-friendly message) on anything
 * that is not a bundle this game exported.
 */
export function bundleToEntries(bundleJson: string): SaveEntries
{
	return parseSaveBundle(bundleJson);
}

/** exportedAt from a bundle, or null when absent/unparseable. */
export function bundleExportedAt(bundleJson: string): string | null
{
	try
	{
		const parsed = JSON.parse(bundleJson) as { exportedAt?: unknown };
		return typeof parsed.exportedAt === "string" ? parsed.exportedAt : null;
	}
	catch
	{
		return null;
	}
}

/**
 * Stable fingerprint of a set of entries (cyrb53 over the
 * canonical sorted-key JSON). Used only to tell "local changed
 * since last sync" from "only the account changed" - the server
 * revision is the real concurrency guard, so a fast non-crypto
 * hash is the right tool. exportedAt is not part of the entries,
 * so re-exporting the same save hashes identically.
 */
export function hashEntries(entries: SaveEntries): string
{
	const canonical = JSON.stringify(
		Object.keys(entries).sort().map((key) => [key, entries[key]]),
	);
	let h1 = 0xdeadbeef;
	let h2 = 0x41c6ce57;
	for (let i = 0; i < canonical.length; i++)
	{
		const ch = canonical.charCodeAt(i);
		h1 = Math.imul(h1 ^ ch, 2654435761);
		h2 = Math.imul(h2 ^ ch, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
		^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
		^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return (h2 >>> 0).toString(16).padStart(8, "0")
		+ (h1 >>> 0).toString(16).padStart(8, "0");
}

export function entriesEqual(a: SaveEntries, b: SaveEntries): boolean
{
	return hashEntries(a) === hashEntries(b)
		&& Object.keys(a).length === Object.keys(b).length;
}

export interface CharacterSummary
{
	name: string;
	level: number | null;
}

/** What the conflict dialog shows for one side of a conflict. */
export interface SaveSummary
{
	townName: string | null;
	/** Highest-level character (the headline), or null if none. */
	characterName: string | null;
	characterLevel: number | null;
	characters: CharacterSummary[];
	runCount: number;
	entryCount: number;
	/** Has a town or a character (see isMeaningfulSave). */
	meaningful: boolean;
	/** ISO time this side was last updated, when known. */
	updatedAt: string | null;
}

function parseDocument(json: string | undefined): Record<string, unknown> | null
{
	if (json === undefined)
	{
		return null;
	}
	try
	{
		const parsed: unknown = JSON.parse(json);
		return typeof parsed === "object" && parsed !== null
			? parsed as Record<string, unknown>
			: null;
	}
	catch
	{
		return null;
	}
}

/**
 * Town/character headline for a set of entries. Best-effort:
 * corrupt or missing documents simply contribute nothing (the
 * summary is for a human choosing between saves, never for
 * deciding by itself).
 */
export function summarizeEntries(
	entries: SaveEntries,
	updatedAt: string | null = null,
): SaveSummary
{
	const town = parseDocument(entries["rpg:town"]);
	const townName = typeof town?.["name"] === "string"
		&& (town["name"] as string).trim() !== ""
		? town["name"] as string
		: null;

	const characters: CharacterSummary[] = [];
	let runCount = 0;
	for (const key of Object.keys(entries).sort())
	{
		if (key.startsWith("rpg:char:"))
		{
			const doc = parseDocument(entries[key]);
			const name = typeof doc?.["name"] === "string"
				&& (doc["name"] as string).trim() !== ""
				? doc["name"] as string
				: key.slice("rpg:char:".length);
			const level = typeof doc?.["level"] === "number"
				? doc["level"] as number
				: null;
			characters.push({ name, level });
		}
		else if (key.startsWith("rpg:run:"))
		{
			runCount++;
		}
	}

	const headline = characters.length === 0
		? null
		: [...characters].sort(
			(a, b) => (b.level ?? 0) - (a.level ?? 0),
		)[0] ?? null;

	return {
		townName,
		characterName: headline?.name ?? null,
		characterLevel: headline?.level ?? null,
		characters,
		runCount,
		entryCount: Object.keys(entries).length,
		meaningful: isMeaningfulSave(entries),
		updatedAt,
	};
}

/**
 * Extra conflict-dialog warning when the two sides differ so
 * much that one is probably not the save the player thinks it
 * is (a brand-new character against a long-running account
 * save, say). Null when they look comparable. Purely wording:
 * the choice stays the player's, and timestamps never decide.
 */
export function conflictScaleWarning(
	local: SaveSummary,
	account: SaveSummary | null,
): string | null
{
	if (account === null)
	{
		return null;
	}
	if (local.meaningful !== account.meaningful)
	{
		const empty = local.meaningful ? "account" : "browser";
		return `Warning: the ${empty} side has no town or character `
			+ "at all, while the other side does. Keeping the empty "
			+ "side would erase the real save.";
	}
	const levelGap = Math.abs(
		(local.characterLevel ?? 0) - (account.characterLevel ?? 0));
	const characterGap = Math.abs(
		local.characters.length - account.characters.length);
	const entryGap = Math.abs(local.entryCount - account.entryCount);
	const entryRatio = Math.max(local.entryCount, account.entryCount)
		/ Math.max(1, Math.min(local.entryCount, account.entryCount));
	if (levelGap >= 5 || characterGap >= 3
		|| (entryGap >= 8 && entryRatio >= 3))
	{
		return "Warning: these saves differ a lot in progress/size. "
			+ "Double-check the town, characters, and dates below - "
			+ "keeping one side replaces the other completely.";
	}
	return null;
}
