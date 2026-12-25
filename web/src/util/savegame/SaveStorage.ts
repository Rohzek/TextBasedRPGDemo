/**
 * The save-management seam behind the title screen's "Manage saves"
 * menu: list/delete characters, clear dungeon run saves, reset the
 * persistent town. The menu logic talks only to this interface, so
 * the web port implements the same menu over browser storage where
 * players can't delete app storage by hand. See docs/WEB_PORT.md.
 *
 * Web port (per CONTRACT.md): this interface is the Java methods
 * PLUS document methods for every JSON document the game persists
 * (character/run/town/npc), because in Java that IO was scattered
 * through Save/Load/RunSave/Town/NpcRegistry file code. ALL ported
 * code reads/writes documents ONLY through {@link Storage.current};
 * AppPaths is not ported (no filesystem).
 *
 * Keys (both implementations, so behavior is identical):
 * `rpg:char:<base>`, `rpg:run:<base>`, `rpg:town`, `rpg:settings`,
 * `rpg:npc:<id>`, `rpg:backup:<kind>:<name>`, where `<base>` is the
 * character name sanitized exactly like Java's RunSave.fileBase
 * (so "A B" is stored/listed as "A_B", as the .char file was), and
 * `<id>` is sanitized like Java's NpcRegistry.fileFor.
 */
export interface SaveStorage
{
	/** Saved character names, for listing. */
	characterNames(): string[];

	/** Names of characters with a dungeon run in progress. */
	charactersWithRuns(): string[];

	characterExists(name: string): boolean;

	runExists(name: string): boolean;

	/** Delete a character and their run. True if a character was deleted. */
	deleteCharacter(name: string): boolean;

	/** Clear one character's dungeon run save (character stays). */
	clearRun(name: string): boolean;

	/** Clear every dungeon run save. Returns how many were cleared. */
	clearAllRuns(): number;

	townExists(): boolean;

	/** Reset the persistent town (deletes the town document). */
	resetTown(): boolean;

	/** NPC sheets in the registry. */
	npcRegistryCount(): number;

	/** Clear the NPC registry. Returns sheets deleted. Town itself unaffected. */
	clearNpcRegistry(): number;

	/** Settings JSON, or null if none stored yet. */
	readSettings(): string | null;

	/** Persist settings JSON, same shape as settings.json. */
	writeSettings(json: string): void;

	// ------------------------------------------------------------------
	// Document methods (web port addition; same JSON shapes as files)
	// ------------------------------------------------------------------

	/** Character .char JSON for `name`, or null if none stored. */
	readCharacter(name: string): string | null;

	writeCharacter(name: string, json: string): void;

	/** Dungeon run .run JSON for `name`, or null if none stored. */
	readRun(name: string): string | null;

	writeRun(name: string, json: string): void;

	/** Delete one run document. True if one existed. */
	deleteRun(name: string): boolean;

	/** Town JSON, or null if no town stored yet. */
	readTown(): string | null;

	writeTown(json: string): void;

	/**
	 * Narrator description cache JSON (0.7.1): scene key -> the
	 * generated text, so a place re-reads in the same words on
	 * every revisit, across sessions. Part of the save (syncs and
	 * exports with it); null if nothing cached yet.
	 */
	readNarratorCache(): string | null;

	writeNarratorCache(json: string): void;

	/** NPC registry sheet JSON for `id`, or null if none stored. */
	readNpc(id: string): string | null;

	writeNpc(id: string, json: string): void;

	/** Ids of every NPC sheet in the registry, sorted. */
	npcIds(): string[];

	/** Delete one NPC sheet. True if one existed. */
	deleteNpc(id: string): boolean;

	/**
	 * Keep a copy of a corrupt document instead of wiping it (Java
	 * backs up e.g. town.json to town.json.corrupt). Stored under a
	 * `rpg:backup:...` key; a later backup of the same kind/name
	 * overwrites, as the .corrupt file did.
	 */
	backupCorrupt(kind: string, name: string | null, json: string): void;
}

/**
 * File-safe base name for a character: "Erika" -> "Erika".
 * Identical to Java RunSave.fileBase; lives here so storage keys
 * and RunSave share one sanitization without an import cycle.
 */
export function saveFileBase(characterName: string | null): string
{
	let base = characterName == null ? "" : characterName.replace(/[^A-Za-z0-9._-]/g, "_");
	base = base.replace(/^\.+/, "").replace("..", "_");
	return base.trim().length === 0 ? "character" : base;
}

/** NPC id sanitization, identical to Java NpcRegistry.fileFor. */
function npcSafeId(id: string | null): string
{
	return id == null ? "unknown" : id.replace(/[^A-Za-z0-9._-]/g, "_");
}

const CHAR_PREFIX = "rpg:char:";
const RUN_PREFIX = "rpg:run:";
const NPC_PREFIX = "rpg:npc:";
const TOWN_KEY = "rpg:town";
const SETTINGS_KEY = "rpg:settings";
const NARRATOR_CACHE_KEY = "rpg:narrator-cache";

/** The slice of the Web Storage API the localStorage backing needs. */
export interface KeyValueBacking
{
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
	key(index: number): string | null;
	readonly length: number;
}

/**
 * Shared SaveStorage behavior over a flat key/value store, so the
 * memory and localStorage implementations cannot drift apart.
 */
export abstract class KeyValueSaveStorage implements SaveStorage
{
	protected abstract get(key: string): string | null;
	protected abstract set(key: string, value: string): void;
	protected abstract remove(key: string): void;
	protected abstract keys(): string[];

	private namesWithPrefix(prefix: string): string[]
	{
		return this.keys()
			.filter((key) => key.startsWith(prefix))
			.map((key) => key.slice(prefix.length))
			.sort();
	}

	public characterNames(): string[]
	{
		return this.namesWithPrefix(CHAR_PREFIX);
	}

	public charactersWithRuns(): string[]
	{
		const names: string[] = [];
		for (const name of this.characterNames())
		{
			if (this.runExists(name))
			{
				names.push(name);
			}
		}
		return names;
	}

	public characterExists(name: string): boolean
	{
		return this.get(CHAR_PREFIX + saveFileBase(name)) != null;
	}

	public runExists(name: string): boolean
	{
		return this.get(RUN_PREFIX + saveFileBase(name)) != null;
	}

	public deleteCharacter(name: string): boolean
	{
		const deletedChar = this.characterExists(name);
		this.remove(CHAR_PREFIX + saveFileBase(name));
		this.remove(RUN_PREFIX + saveFileBase(name));
		return deletedChar;
	}

	public clearRun(name: string): boolean
	{
		const existed = this.runExists(name);
		this.remove(RUN_PREFIX + saveFileBase(name));
		return existed;
	}

	public clearAllRuns(): number
	{
		let cleared = 0;
		for (const name of this.charactersWithRuns())
		{
			if (this.clearRun(name))
			{
				cleared++;
			}
		}
		return cleared;
	}

	public townExists(): boolean
	{
		return this.get(TOWN_KEY) != null;
	}

	public resetTown(): boolean
	{
		const existed = this.townExists();
		this.remove(TOWN_KEY);
		return existed;
	}

	public npcRegistryCount(): number
	{
		return this.npcIds().length;
	}

	public clearNpcRegistry(): number
	{
		let cleared = 0;
		for (const id of this.npcIds())
		{
			this.remove(NPC_PREFIX + id);
			cleared++;
		}
		return cleared;
	}

	public readSettings(): string | null
	{
		return this.get(SETTINGS_KEY);
	}

	public writeSettings(json: string): void
	{
		this.set(SETTINGS_KEY, json);
	}

	public readNarratorCache(): string | null
	{
		return this.get(NARRATOR_CACHE_KEY);
	}

	public writeNarratorCache(json: string): void
	{
		this.set(NARRATOR_CACHE_KEY, json);
	}

	public readCharacter(name: string): string | null
	{
		return this.get(CHAR_PREFIX + saveFileBase(name));
	}

	public writeCharacter(name: string, json: string): void
	{
		this.set(CHAR_PREFIX + saveFileBase(name), json);
	}

	public readRun(name: string): string | null
	{
		return this.get(RUN_PREFIX + saveFileBase(name));
	}

	public writeRun(name: string, json: string): void
	{
		this.set(RUN_PREFIX + saveFileBase(name), json);
	}

	public deleteRun(name: string): boolean
	{
		const existed = this.runExists(name);
		this.remove(RUN_PREFIX + saveFileBase(name));
		return existed;
	}

	public readTown(): string | null
	{
		return this.get(TOWN_KEY);
	}

	public writeTown(json: string): void
	{
		this.set(TOWN_KEY, json);
	}

	public readNpc(id: string): string | null
	{
		return this.get(NPC_PREFIX + npcSafeId(id));
	}

	public writeNpc(id: string, json: string): void
	{
		this.set(NPC_PREFIX + npcSafeId(id), json);
	}

	public npcIds(): string[]
	{
		return this.namesWithPrefix(NPC_PREFIX);
	}

	public deleteNpc(id: string): boolean
	{
		const existed = this.readNpc(id) != null;
		this.remove(NPC_PREFIX + npcSafeId(id));
		return existed;
	}

	public backupCorrupt(kind: string, name: string | null, json: string): void
	{
		const safeKind = kind.replace(/[^A-Za-z0-9._-]/g, "_");
		const safeName = name == null ? "" : saveFileBase(name);
		this.set("rpg:backup:" + safeKind + ":" + safeName, json);
	}
}

/** In-memory storage: the default, and what tests use. */
export class MemorySaveStorage extends KeyValueSaveStorage
{
	/** The flat key/value documents, exposed for tests/inspection. */
	public readonly backing: Map<string, string>;

	constructor(backing: Map<string, string> = new Map())
	{
		super();
		this.backing = backing;
	}

	protected get(key: string): string | null
	{
		return this.backing.get(key) ?? null;
	}

	protected set(key: string, value: string): void
	{
		this.backing.set(key, value);
	}

	protected remove(key: string): void
	{
		this.backing.delete(key);
	}

	protected keys(): string[]
	{
		return [...this.backing.keys()];
	}
}

/**
 * Browser storage: documents in localStorage under `rpg:` keys.
 * A backing can be injected for tests; by default the global
 * localStorage is resolved lazily on each operation.
 */
export class LocalStorageSaveStorage extends KeyValueSaveStorage
{
	private readonly injected: KeyValueBacking | null;

	constructor(backing: KeyValueBacking | null = null)
	{
		super();
		this.injected = backing;
	}

	private backing(): KeyValueBacking
	{
		return this.injected ?? globalThis.localStorage;
	}

	protected get(key: string): string | null
	{
		return this.backing().getItem(key);
	}

	protected set(key: string, value: string): void
	{
		this.backing().setItem(key, value);
	}

	protected remove(key: string): void
	{
		this.backing().removeItem(key);
	}

	protected keys(): string[]
	{
		const backing = this.backing();
		const keys: string[] = [];
		for (let i = 0; i < backing.length; i++)
		{
			const key = backing.key(i);
			if (key != null)
			{
				keys.push(key);
			}
		}
		return keys;
	}
}

/**
 * The active storage. Defaults to memory; main.ts swaps in
 * LocalStorageSaveStorage. All ported code goes through here.
 */
export const Storage: { current: SaveStorage } = { current: new MemorySaveStorage() };
