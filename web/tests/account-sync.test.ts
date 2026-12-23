import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
	AccountSync,
	SYNC_BACKUP_KEY,
	SYNC_META_KEY,
	wrapSaveStorage,
	type SyncConflict,
	type SyncStatus,
} from "../src/sync/accountSync.js";
import {
	collectEntries,
	conflictScaleWarning,
	entriesToBundle,
	isMeaningfulSave,
	hashEntries,
	summarizeEntries,
	type SaveEntries,
} from "../src/sync/bundle.js";
import {
	LocalStorageSaveStorage,
	MemorySaveStorage,
	type KeyValueBacking,
} from "../src/util/savegame/SaveStorage.js";

// Account sync tests: fake backing + a fake server implementing
// the GET/PUT /api/v1/rpg-save contract (revision-checked PUT,
// 404-none, 409-with-current). No DOM, no network.

class FakeBacking implements KeyValueBacking
{
	public readonly map = new Map<string, string>();

	getItem(key: string): string | null
	{
		return this.map.get(key) ?? null;
	}

	setItem(key: string, value: string): void
	{
		this.map.set(key, value);
	}

	removeItem(key: string): void
	{
		this.map.delete(key);
	}

	key(index: number): string | null
	{
		return [...this.map.keys()][index] ?? null;
	}

	get length(): number
	{
		return this.map.size;
	}
}

interface ServerSave
{
	saveJson: string;
	revision: number;
	updatedAt: string;
}

/** In-memory stand-in for the backend contract. */
class FakeServer
{
	public readonly users = new Map<string, { userId: number; username: string }>([
		["key-erika", { userId: 1, username: "erika" }],
		["key-amy", { userId: 2, username: "amy" }],
	]);
	public readonly saves = new Map<number, ServerSave>();
	public offline = false;
	public unavailable = false;
	public requests: string[] = [];
	public inits: { method: string; keepalive: boolean }[] = [];

	seed(userId: number, entries: SaveEntries, revision = 1): void
	{
		this.saves.set(userId, {
			saveJson: entriesToBundle(entries, "2026-12-22T20:00:00.000Z"),
			revision,
			updatedAt: "2026-12-22T20:00:00.000Z",
		});
	}

	entries(userId: number): SaveEntries | null
	{
		const save = this.saves.get(userId);
		if (save === undefined)
		{
			return null;
		}
		return (JSON.parse(save.saveJson) as { saves: SaveEntries }).saves;
	}

	fetch = async (
		url: string,
		init?: {
			method?: string;
			headers?: Record<string, string>;
			body?: string;
			keepalive?: boolean;
		},
	): Promise<Response> =>
	{
		this.requests.push(`${init?.method ?? "GET"} ${url}`);
		this.inits.push({
			method: init?.method ?? "GET",
			keepalive: init?.keepalive === true,
		});
		if (this.offline)
		{
			throw new Error("network down");
		}
		if (this.unavailable)
		{
			return jsonResponse(503, { Code: 503, Name: "Service Unavailable" });
		}
		const key = (init?.headers?.["Authorization"] ?? "")
			.replace(/^Bearer /, "");
		const user = this.users.get(key);
		if (user === undefined)
		{
			return jsonResponse(401, { Code: 401, Name: "Unauthorized" });
		}
		const current = this.saves.get(user.userId);
		const shape = (save: ServerSave | undefined) => ({
			HasSave: save !== undefined,
			UserId: user.userId,
			Username: user.username,
			Revision: save?.revision ?? 0,
			UpdatedAt: save?.updatedAt ?? null,
			SaveJson: save?.saveJson ?? null,
		});
		if ((init?.method ?? "GET") === "GET")
		{
			return current === undefined
				? jsonResponse(404, { ...shape(undefined), Code: 404 })
				: jsonResponse(200, shape(current));
		}
		const body = JSON.parse(init?.body ?? "{}") as {
			SaveJson: string;
			Revision: number;
		};
		if ((current?.revision ?? 0) !== body.Revision)
		{
			return jsonResponse(409, { ...shape(current), Code: 409 });
		}
		const next: ServerSave = {
			saveJson: body.SaveJson,
			revision: body.Revision + 1,
			updatedAt: "2026-12-22T23:00:00.000Z",
		};
		this.saves.set(user.userId, next);
		return jsonResponse(200, { ...shape(next), SaveJson: null });
	};
}

function jsonResponse(status: number, body: unknown): Response
{
	return {
		status,
		text: async () => JSON.stringify(body),
	} as Response;
}

function saveEntries(town: string, name = "Erika", level = 3): SaveEntries
{
	return {
		"rpg:town": JSON.stringify({ name: town }),
		[`rpg:char:${name}`]: JSON.stringify({ name, level }),
		"rpg:settings": "{}",
	};
}

function seedLocal(backing: FakeBacking, entries: SaveEntries): void
{
	for (const [key, value] of Object.entries(entries))
	{
		backing.setItem(key, value);
	}
}

function login(
	backing: FakeBacking,
	username = "erika",
	apiKey = "key-erika",
	role = "User",
): void
{
	backing.setItem("rohzek.username", username);
	backing.setItem("rohzek.apiKey", apiKey);
	backing.setItem("rohzek.userRole", role);
	backing.setItem("rohzek.sessionId", "session-token-not-the-credential");
}

interface Harness
{
	backing: FakeBacking;
	server: FakeServer;
	sync: AccountSync;
	statuses: SyncStatus[];
	conflicts: SyncConflict[];
	applied: string[];
	online: () => void;
	timers: { fire: () => void; pending: () => number };
}

function harness(options: {
	choice?: "local" | "account";
	debounceMs?: number;
} = {}): Harness
{
	const backing = new FakeBacking();
	const server = new FakeServer();
	const statuses: SyncStatus[] = [];
	const conflicts: SyncConflict[] = [];
	const applied: string[] = [];
	let onlineCallback: (() => void) | null = null;
	const timerCallbacks = new Map<number, () => void>();
	let nextTimer = 1;
	const sync = new AccountSync({
		backing,
		fetchFn: server.fetch as typeof fetch,
		debounceMs: options.debounceMs ?? 2000,
		now: () => new Date("2026-12-22T23:00:00.000Z"),
		onStatus: (status) => statuses.push(status),
		onConflict: (conflict) =>
		{
			conflicts.push(conflict);
			return options.choice;
		},
		onAccountSaveApplied: (context) => applied.push(context),
		addOnlineListener: (cb) => { onlineCallback = cb; },
		setTimeoutFn: (cb) =>
		{
			const id = nextTimer++;
			timerCallbacks.set(id, cb);
			return id;
		},
		clearTimeoutFn: (handle) =>
		{
			timerCallbacks.delete(handle as number);
		},
	});
	return {
		backing,
		server,
		sync,
		statuses,
		conflicts,
		applied,
		online: () => onlineCallback?.(),
		timers: {
			fire: () =>
			{
				const callbacks = [...timerCallbacks.values()];
				timerCallbacks.clear();
				for (const cb of callbacks)
				{
					cb();
				}
			},
			pending: () => timerCallbacks.size,
		},
	};
}

/** Let queued microtasks (flush after a fired timer) settle. */
async function settle(): Promise<void>
{
	for (let i = 0; i < 10; i++)
	{
		await Promise.resolve();
	}
}

describe("account sync start()", () =>
{
	test("guest: no requests, local save untouched", async () =>
	{
		const h = harness();
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "guest");
		assert.equal(h.server.requests.length, 0);
		assert.equal(h.sync.getStatus().state, "guest");
		assert.deepEqual(collectEntries(h.backing), saveEntries("Meadowhelm"));
	});

	test("guest role with a key is still guest", async () =>
	{
		const h = harness();
		login(h.backing, "guest", "key-guest", "Guest");
		assert.equal(await h.sync.start(), "guest");
		assert.equal(h.server.requests.length, 0);
	});

	test("first upload claims the local guest save", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "uploaded");
		assert.deepEqual(h.server.entries(1), saveEntries("Meadowhelm"));
		assert.equal(h.server.saves.get(1)?.revision, 1);
		assert.equal(h.sync.getStatus().state, "synced");
		const meta = JSON.parse(h.backing.getItem(SYNC_META_KEY) ?? "{}");
		assert.equal(meta.userId, 1);
		assert.equal(meta.revision, 1);
		// Meta is not part of the export set.
		assert.equal(collectEntries(h.backing)[SYNC_META_KEY], undefined);
	});

	test("download when only the account has a save", async () =>
	{
		const h = harness();
		login(h.backing);
		h.server.seed(1, saveEntries("Meadowhelm", "Erika", 5), 4);
		assert.equal(await h.sync.start(), "downloaded");
		// Confirmed account save: localStorage cleared, live in memory.
		assert.deepEqual(collectEntries(h.backing), {});
		assert.deepEqual(h.sync.currentEntries(),
			saveEntries("Meadowhelm", "Erika", 5));
		assert.deepEqual(h.applied, ["start"]);
		assert.equal(h.sync.getStatus().revision, 4);
	});

	test("identical saves adopt the account revision", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		h.server.seed(1, saveEntries("Meadowhelm"), 7);
		assert.equal(await h.sync.start(), "synced");
		assert.equal(h.sync.getStatus().revision, 7);
		assert.equal(h.server.requests.filter((r) => r.startsWith("PUT")).length, 0);
	});

	test("neither side has a save: synced, nothing uploaded", async () =>
	{
		const h = harness();
		login(h.backing);
		assert.equal(await h.sync.start(), "synced");
		assert.equal(h.server.saves.size, 0);
	});

	test("only account changed since last sync: download", async () =>
	{
		const h = harness();
		login(h.backing);
		const base = saveEntries("Meadowhelm", "Erika", 3);
		seedLocal(h.backing, base);
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 2,
			hash: hashEntries(base), lastSyncedAt: null, localUpdatedAt: null,
		}));
		h.server.seed(1, saveEntries("Meadowhelm", "Erika", 6), 3);
		assert.equal(await h.sync.start(), "downloaded");
		assert.equal(h.sync.currentEntries()["rpg:char:Erika"],
			JSON.stringify({ name: "Erika", level: 6 }));
		assert.deepEqual(collectEntries(h.backing), {});
	});

	test("only local changed since last sync: upload", async () =>
	{
		const h = harness();
		login(h.backing);
		const base = saveEntries("Meadowhelm", "Erika", 3);
		h.server.seed(1, base, 2);
		seedLocal(h.backing, saveEntries("Meadowhelm", "Erika", 4));
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 2,
			hash: hashEntries(base), lastSyncedAt: null, localUpdatedAt: null,
		}));
		assert.equal(await h.sync.start(), "uploaded");
		assert.equal(h.server.saves.get(1)?.revision, 3);
	});

	test("both changed: conflict, nothing overwritten, summaries given", async () =>
	{
		const h = harness();
		login(h.backing);
		const base = saveEntries("Meadowhelm", "Erika", 3);
		seedLocal(h.backing, saveEntries("LocalTown", "Erika", 4));
		h.server.seed(1, saveEntries("AccountTown", "Erika", 6), 3);
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 2,
			hash: hashEntries(base), lastSyncedAt: null,
			localUpdatedAt: "2026-12-22T22:00:00.000Z",
		}));
		assert.equal(await h.sync.start(), "conflict");
		assert.equal(h.conflicts.length, 1);
		assert.equal(h.conflicts[0]?.kind, "both-changed");
		assert.equal(h.conflicts[0]?.local.townName, "LocalTown");
		assert.equal(h.conflicts[0]?.local.characterLevel, 4);
		assert.equal(h.conflicts[0]?.account?.townName, "AccountTown");
		assert.equal(h.conflicts[0]?.account?.characterLevel, 6);
		// Neither side moved.
		assert.equal(collectEntries(h.backing)["rpg:town"],
			JSON.stringify({ name: "LocalTown" }));
		assert.equal(h.server.saves.get(1)?.revision, 3);
		// Autosync is paused while the conflict is pending.
		h.sync.notifyLocalChange();
		assert.equal(h.timers.pending(), 0);
		// Player keeps the account save.
		assert.equal(await h.sync.resolveConflict("account"), true);
		assert.equal(h.sync.currentEntries()["rpg:town"],
			JSON.stringify({ name: "AccountTown" }));
		assert.deepEqual(collectEntries(h.backing), {},
			"local cleared once account save confirmed");
		assert.deepEqual(h.applied, ["conflict"]);
		assert.equal(h.sync.getStatus().state, "synced");
	});

	test("conflict resolved for local uploads over the account save", async () =>
	{
		const h = harness({ choice: "local" });
		login(h.backing);
		seedLocal(h.backing, saveEntries("LocalTown"));
		h.server.seed(1, saveEntries("AccountTown"), 3);
		assert.equal(await h.sync.start(), "conflict");
		assert.equal(h.conflicts[0]?.kind, "unknown-base");
		assert.deepEqual(h.server.entries(1), saveEntries("LocalTown"));
		assert.equal(h.server.saves.get(1)?.revision, 4);
		assert.equal(h.sync.getStatus().state, "synced");
	});

	test("offline at start keeps local, online event reconciles", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		h.server.offline = true;
		assert.equal(await h.sync.start(), "offline");
		assert.deepEqual(collectEntries(h.backing), saveEntries("Meadowhelm"));
		h.server.offline = false;
		h.online();
		await settle();
		assert.deepEqual(h.server.entries(1), saveEntries("Meadowhelm"));
		assert.equal(h.sync.getStatus().state, "synced");
	});

	test("503 (table not created yet) plays locally", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		h.server.unavailable = true;
		assert.equal(await h.sync.start(), "unavailable");
		assert.deepEqual(collectEntries(h.backing), saveEntries("Meadowhelm"));
	});

	test("stale api key: error status, local kept, keys not cleared", async () =>
	{
		const h = harness();
		login(h.backing, "erika", "key-revoked");
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "error");
		assert.equal(h.backing.getItem("rohzek.apiKey"), "key-revoked");
		assert.deepEqual(collectEntries(h.backing), saveEntries("Meadowhelm"));
	});
});

describe("account switch and logout", () =>
{
	test("different account never silently uploads the local save", async () =>
	{
		const h = harness();
		// Local save was synced to Erika (user 1); Amy logs in.
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 2,
			hash: hashEntries(saveEntries("Meadowhelm")),
			lastSyncedAt: null, localUpdatedAt: null,
		}));
		login(h.backing, "amy", "key-amy", "Admin");
		assert.equal(await h.sync.start(), "conflict");
		assert.equal(h.conflicts[0]?.kind, "account-switch");
		assert.equal(h.conflicts[0]?.account, null);
		assert.equal(h.server.saves.has(2), false);
		assert.deepEqual(collectEntries(h.backing), saveEntries("Meadowhelm"));
		// Amy explicitly claims it: uploads to her account.
		assert.equal(await h.sync.resolveConflict("local"), true);
		assert.deepEqual(h.server.entries(2), saveEntries("Meadowhelm"));
	});

	test("account switch choosing account clears local for a fresh start", async () =>
	{
		const h = harness({ choice: "account" });
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 2,
			hash: hashEntries(saveEntries("Meadowhelm")),
			lastSyncedAt: null, localUpdatedAt: null,
		}));
		login(h.backing, "amy", "key-amy", "Admin");
		assert.equal(await h.sync.start(), "conflict");
		assert.deepEqual(collectEntries(h.backing), {});
		assert.equal(h.server.saves.has(2), false);
		// Login keys survive the clear.
		assert.equal(h.backing.getItem("rohzek.username"), "amy");
	});

	test("logout stops syncing; local guest save remains", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "uploaded");
		// SPA logout clears its keys.
		for (const key of ["rohzek.username", "rohzek.apiKey",
			"rohzek.userRole", "rohzek.sessionId"])
		{
			h.backing.removeItem(key);
		}
		assert.equal(await h.sync.refreshAuth(), "guest");
		seedLocal(h.backing, saveEntries("Meadowhelm", "Erika", 9));
		h.sync.notifyLocalChange();
		h.timers.fire();
		await settle();
		// Server still holds the pre-logout save.
		assert.deepEqual(h.server.entries(1), saveEntries("Meadowhelm"));
		assert.deepEqual(collectEntries(h.backing),
			saveEntries("Meadowhelm", "Erika", 9));
	});
});

describe("autosync", () =>
{
	test("wrapped storage writes debounce into one PUT", async () =>
	{
		const h = harness();
		login(h.backing);
		assert.equal(await h.sync.start(), "synced");
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storage.writeTown(JSON.stringify({ name: "Meadowhelm" }));
		storage.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 1 }));
		storage.writeSettings("{}");
		assert.equal(h.sync.getStatus().state, "pending");
		assert.equal(h.server.saves.size, 0);
		h.timers.fire();
		await settle();
		assert.equal(h.server.saves.get(1)?.revision, 1);
		assert.equal(h.sync.getStatus().state, "synced");
		// A further change uploads at the next revision.
		storage.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 2 }));
		h.timers.fire();
		await settle();
		assert.equal(h.server.saves.get(1)?.revision, 2);
	});

	test("clearing npc registry uploads a bundle without npc sheets", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, {
			...saveEntries("Meadowhelm"),
			"rpg:npc:town-rose": "{}",
			"rpg:npc:npc-1234": "{}",
		});
		assert.equal(await h.sync.start(), "uploaded");
		assert.equal(h.server.entries(1)?.["rpg:npc:town-rose"], "{}");
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		assert.equal(storage.clearNpcRegistry(), 2);
		assert.equal(storage.npcRegistryCount(), 0);
		h.timers.fire();
		await settle();
		const entries = h.server.entries(1) ?? {};
		assert.equal(Object.keys(entries).some((k) => k.startsWith("rpg:npc:")), false,
			"account bundle no longer carries cleared registry sheets");
	});

	test("409 during autosync becomes a conflict", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "uploaded");
		// Another device saves first.
		h.server.seed(1, saveEntries("OtherTown", "Erika", 8), 2);
		const storage409 = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storage409.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 4 }));
		h.timers.fire();
		await settle();
		assert.equal(h.sync.getStatus().state, "conflict");
		assert.equal(h.conflicts[0]?.kind, "concurrent");
		assert.equal(h.conflicts[0]?.account?.townName, "OtherTown");
		// In-memory save was not overwritten by the 409, and
		// localStorage stays cleared (account mode).
		assert.equal(h.sync.currentEntries()["rpg:town"],
			JSON.stringify({ name: "Meadowhelm" }));
		assert.deepEqual(collectEntries(h.backing), {});
		assert.equal(await h.sync.resolveConflict("local"), true);
		assert.equal(h.server.saves.get(1)?.revision, 3);
	});

	test("offline autosync retries on online, not in a loop", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "uploaded");
		h.server.offline = true;
		const storageOff = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storageOff.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 4 }));
		h.timers.fire();
		await settle();
		assert.equal(h.sync.getStatus().state, "offline");
		assert.equal(h.timers.pending(), 0);
		h.server.offline = false;
		h.online();
		await settle();
		assert.equal(h.server.saves.get(1)?.revision, 2);
		assert.equal(h.sync.getStatus().state, "synced");
	});

	test("flush with no changes does not PUT", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "uploaded");
		const puts = h.server.requests.filter((r) => r.startsWith("PUT")).length;
		await h.sync.flush();
		assert.equal(
			h.server.requests.filter((r) => r.startsWith("PUT")).length, puts);
	});

	test("memory storage wrap passes reads through", () =>
	{
		const h = harness();
		const inner = new MemorySaveStorage();
		const storage = wrapSaveStorage(inner, h.sync);
		storage.writeTown(JSON.stringify({ name: "Meadowhelm" }));
		assert.equal(storage.townExists(), true);
		assert.equal(storage.readTown(), JSON.stringify({ name: "Meadowhelm" }));
		assert.equal(storage.characterNames().length, 0);
	});
});

describe("summaries", () =>
{
	test("town, headline character, runs, corrupt docs tolerated", () =>
	{
		const summary = summarizeEntries({
			"rpg:town": JSON.stringify({ name: "Meadowhelm" }),
			"rpg:char:Amy": JSON.stringify({ name: "Amy", level: 2 }),
			"rpg:char:Erika": JSON.stringify({ name: "Erika", level: 7 }),
			"rpg:run:Erika": "{}",
			"rpg:backup:town:": "{corrupt",
			"rpg:settings": "{}",
		}, "2026-12-22T23:00:00.000Z");
		assert.equal(summary.townName, "Meadowhelm");
		assert.equal(summary.characterName, "Erika");
		assert.equal(summary.characterLevel, 7);
		assert.equal(summary.characters.length, 2);
		assert.equal(summary.runCount, 1);
		assert.equal(summary.updatedAt, "2026-12-22T23:00:00.000Z");
	});
});

describe("account mode clears local storage", () =>
{
	test("logged-in upload clears rpg: keys, writes go to memory + DB", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		h.backing.setItem("rpg:ui:map-collapsed", "1");
		assert.equal(await h.sync.start(), "uploaded");
		assert.equal(h.sync.isAccountMode(), true);
		assert.deepEqual(collectEntries(h.backing),
			{ "rpg:ui:map-collapsed": "1" },
			"save keys cleared, UI preference kept");
		assert.deepEqual(h.sync.currentEntries(),
			{ ...saveEntries("Meadowhelm"), "rpg:ui:map-collapsed": "1" });
		// Game writes land in memory, never localStorage, and sync.
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storage.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 9 }));
		assert.deepEqual(collectEntries(h.backing),
			{ "rpg:ui:map-collapsed": "1" });
		h.timers.fire();
		await settle();
		assert.equal(h.server.entries(1)?.["rpg:char:Erika"],
			JSON.stringify({ name: "Erika", level: 9 }));
		assert.equal(h.server.saves.get(1)?.revision, 2);
	});

	test("offline/conflict before confirmation retains local save", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("LocalTown"));
		h.server.seed(1, saveEntries("AccountTown"), 3);
		assert.equal(await h.sync.start(), "conflict");
		assert.equal(h.sync.isAccountMode(), false);
		assert.deepEqual(collectEntries(h.backing), saveEntries("LocalTown"));
	});

	test("logout drops memory, guest writes local, no resurrection", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "uploaded");
		assert.deepEqual(collectEntries(h.backing), {});
		// Logout in another tab.
		h.backing.removeItem("rohzek.apiKey");
		h.backing.removeItem("rohzek.username");
		assert.equal(await h.sync.refreshAuth(), "guest");
		assert.equal(h.sync.isAccountMode(), false);
		assert.deepEqual(h.sync.currentEntries(), {},
			"cleared account save does not resurrect locally");
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storage.writeTown(JSON.stringify({ name: "GuestTown" }));
		assert.equal(collectEntries(h.backing)["rpg:town"],
			JSON.stringify({ name: "GuestTown" }),
			"guest play writes localStorage again");
		// Server copy untouched by guest play.
		assert.deepEqual(h.server.entries(1), saveEntries("Meadowhelm"));
	});

	test("export pulls current server bundle; import uploads new revision", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm", "Erika", 3));
		assert.equal(await h.sync.start(), "uploaded");
		// Another device moved the server save on.
		h.server.seed(1, saveEntries("ServerTown", "Erika", 8), 5);
		const exported = await h.sync.exportEntries();
		assert.equal(exported.source, "server");
		assert.deepEqual(exported.entries, saveEntries("ServerTown", "Erika", 8));
		// Import replaces the synced save at the known revision;
		// server is at 5 while we know 1, so this conflicts safely
		// instead of clobbering, and local storage stays cleared.
		h.sync.replaceEntries(saveEntries("ImportedTown", "Erika", 2));
		await h.sync.flush();
		assert.equal(h.sync.getStatus().state, "conflict");
		assert.deepEqual(collectEntries(h.backing), {});
		assert.equal(h.server.saves.get(1)?.revision, 5,
			"conflicting import did not overwrite the server");
		// Player keeps the import: uploads as the next revision.
		assert.equal(await h.sync.resolveConflict("local"), true);
		assert.deepEqual(h.server.entries(1),
			saveEntries("ImportedTown", "Erika", 2));
		assert.equal(h.server.saves.get(1)?.revision, 6);
		assert.deepEqual(collectEntries(h.backing), {},
			"local storage stays cleared after import");
	});

	test("guest export/import stay local", async () =>
	{
		const h = harness();
		seedLocal(h.backing, saveEntries("Meadowhelm"));
		assert.equal(await h.sync.start(), "guest");
		const exported = await h.sync.exportEntries();
		assert.equal(exported.source, "local");
		assert.deepEqual(exported.entries, saveEntries("Meadowhelm"));
		h.sync.replaceEntries(saveEntries("ImportedTown"));
		assert.deepEqual(collectEntries(h.backing), saveEntries("ImportedTown"));
		assert.equal(h.server.requests.length, 0);
	});
});

describe("save-loss safeguards", () =>
{
	test("meaningful = town or character; settings/npc/ui alone are fresh", () =>
	{
		assert.equal(isMeaningfulSave({ "rpg:town": "{}" }), true);
		assert.equal(isMeaningfulSave({ "rpg:char:Erika": "{}" }), true);
		assert.equal(isMeaningfulSave({
			"rpg:settings": "{}",
			"rpg:npc:town-rose": "{}",
			"rpg:ui:install-dismissed": "1",
			"rpg:run:Erika": "{}",
			"rpg:backup:town:": "{}",
		}), false);
		assert.equal(isMeaningfulSave({}), false);
	});

	test("phone fresh settings-only + full account save downloads silently", async () =>
	{
		// Even a player who would pick "local" is never asked:
		// there is no conflict to resolve the wrong way.
		const h = harness({ choice: "local" });
		login(h.backing);
		seedLocal(h.backing, {
			"rpg:settings": JSON.stringify({ fresh: true }),
			"rpg:npc:town-rose": "{}",
			"rpg:ui:install-dismissed": "1",
		});
		h.server.seed(1, saveEntries("Meadowhelm", "Erika", 7), 4);
		assert.equal(await h.sync.start(), "downloaded");
		assert.equal(h.conflicts.length, 0);
		assert.equal(
			h.server.requests.filter((r) => r.startsWith("PUT")).length, 0);
		assert.equal(h.server.saves.get(1)?.revision, 4);
		assert.deepEqual(h.server.entries(1),
			saveEntries("Meadowhelm", "Erika", 7));
		assert.equal(h.sync.currentEntries()["rpg:town"],
			JSON.stringify({ name: "Meadowhelm" }));
		assert.equal(h.sync.currentEntries()["rpg:char:Erika"],
			JSON.stringify({ name: "Erika", level: 7 }));
		// UI preference survives; save keys cleared from storage.
		assert.equal(h.backing.getItem("rpg:ui:install-dismissed"), "1");
		assert.equal(h.backing.getItem("rpg:settings"), null);
		// Backup snapshot kept under a non-rpg: key.
		assert.notEqual(h.backing.getItem(SYNC_BACKUP_KEY), null);
		const backup = h.sync.getBackupSnapshot();
		assert.equal(backup?.summary.townName, "Meadowhelm");
		assert.equal(backup?.summary.characterLevel, 7);
		assert.equal(backup?.revision, 4);
		const meta = JSON.parse(h.backing.getItem(SYNC_META_KEY) ?? "{}");
		assert.equal(meta.lastSyncedMeaningful, true);
	});

	test("account-switch with only settings local still downloads", async () =>
	{
		const h = harness();
		seedLocal(h.backing, { "rpg:settings": "{}" });
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 2, hash: "x",
			lastSyncedAt: null, localUpdatedAt: null,
			lastSyncedMeaningful: true,
		}));
		login(h.backing, "amy", "key-amy", "Admin");
		h.server.seed(2, saveEntries("AmyTown", "Amy", 2), 3);
		assert.equal(await h.sync.start(), "downloaded");
		assert.equal(h.conflicts.length, 0);
		assert.equal(h.sync.currentEntries()["rpg:town"],
			JSON.stringify({ name: "AmyTown" }));
	});

	test("local meaningful + account wiped to settings recovers by upload", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm", "Erika", 6));
		h.server.seed(1, { "rpg:settings": "{}" }, 5);
		h.backing.setItem(SYNC_META_KEY, JSON.stringify({
			userId: 1, username: "erika", revision: 4, hash: "old",
			lastSyncedAt: null, localUpdatedAt: null,
			lastSyncedMeaningful: true,
		}));
		assert.equal(await h.sync.start(), "uploaded");
		assert.equal(h.conflicts.length, 0);
		assert.deepEqual(h.server.entries(1),
			saveEntries("Meadowhelm", "Erika", 6));
		assert.equal(h.server.saves.get(1)?.revision, 6);
	});

	test("settings-only local + no account save creates no junk upload", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, { "rpg:settings": JSON.stringify({ a: 1 }) });
		assert.equal(await h.sync.start(), "synced");
		assert.equal(h.server.saves.size, 0);
		assert.equal(
			h.server.requests.filter((r) => r.startsWith("PUT")).length, 0);
		assert.equal(h.sync.currentEntries()["rpg:settings"],
			JSON.stringify({ a: 1 }));
		// Settings changes alone still upload nothing.
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storage.writeSettings(JSON.stringify({ a: 2 }));
		h.timers.fire();
		await settle();
		await h.sync.flush();
		assert.equal(h.server.saves.size, 0);
		// Once a town/character exists, settings ride along.
		storage.writeTown(JSON.stringify({ name: "Meadowhelm" }));
		storage.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 1 }));
		await h.sync.flush();
		assert.equal(h.server.saves.get(1)?.revision, 1);
		assert.equal(h.server.entries(1)?.["rpg:settings"],
			JSON.stringify({ a: 2 }));
	});

	test("settings against settings never conflicts", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, { "rpg:settings": JSON.stringify({ fresh: 1 }) });
		h.server.seed(1, { "rpg:settings": JSON.stringify({ kept: 1 }) }, 2);
		assert.equal(await h.sync.start(), "downloaded");
		assert.equal(h.conflicts.length, 0);
		assert.equal(h.sync.currentEntries()["rpg:settings"],
			JSON.stringify({ kept: 1 }));
	});

	test("fresh new character vs full account save still conflicts explicitly", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, {
			"rpg:char:Newbie": JSON.stringify({ name: "Newbie", level: 1 }),
			"rpg:settings": "{}",
		});
		h.server.seed(1, saveEntries("Meadowhelm", "Erika", 9), 6);
		assert.equal(await h.sync.start(), "conflict");
		assert.equal(h.conflicts.length, 1);
		assert.equal(h.conflicts[0]?.local.meaningful, true);
		assert.equal(h.conflicts[0]?.account?.meaningful, true);
		// Nothing moved until the player explicitly chooses.
		assert.equal(
			h.server.requests.filter((r) => r.startsWith("PUT")).length, 0);
		assert.deepEqual(h.server.entries(1),
			saveEntries("Meadowhelm", "Erika", 9));
		assert.notEqual(conflictScaleWarning(
			h.conflicts[0]!.local, h.conflicts[0]!.account), null,
			"hugely different saves get a warning line");
		assert.equal(await h.sync.resolveConflict("account"), true);
		assert.equal(h.sync.currentEntries()["rpg:char:Erika"],
			JSON.stringify({ name: "Erika", level: 9 }));
	});

	test("autosync total wipe is blocked; account save and backup survive", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm", "Erika", 5));
		assert.equal(await h.sync.start(), "uploaded");
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		// Manage saves: delete every character AND reset town.
		storage.deleteCharacter("Erika");
		storage.resetTown();
		assert.equal(h.sync.getStatus().state, "error");
		assert.match(h.sync.getStatus().message, /not overwritten/);
		h.timers.fire();
		await settle();
		await h.sync.flush();
		await h.sync.flushOnUnload();
		// Server still holds the meaningful save; local/memory
		// kept as-is (settings only), nothing silently synced.
		assert.deepEqual(h.server.entries(1),
			saveEntries("Meadowhelm", "Erika", 5));
		assert.equal(h.server.saves.get(1)?.revision, 1);
		assert.deepEqual(h.sync.currentEntries(), { "rpg:settings": "{}" });
		assert.equal(
			h.server.inits.filter((i) => i.method === "PUT").length, 1);
		// Recovery snapshot still has the real save.
		assert.equal(h.sync.getBackupSnapshot()?.summary.townName,
			"Meadowhelm");
		// Town alone is meaningful again and syncs normally.
		storage.writeTown(JSON.stringify({ name: "NewTown" }));
		await h.sync.flush();
		assert.equal(h.server.saves.get(1)?.revision, 2);
		assert.equal(h.server.entries(1)?.["rpg:town"],
			JSON.stringify({ name: "NewTown" }));
		assert.equal(h.server.entries(1)?.["rpg:char:Erika"], undefined);
	});

	test("non-explicit replace blocked; confirmed import explicit allowed", async () =>
	{
		const h = harness();
		login(h.backing);
		seedLocal(h.backing, saveEntries("Meadowhelm", "Erika", 5));
		assert.equal(await h.sync.start(), "uploaded");
		// Same settings-only bundle without the explicit flag:
		// blocked, account save intact.
		h.sync.replaceEntries({ "rpg:settings": "{}" });
		await h.sync.flush();
		assert.equal(h.sync.getStatus().state, "error");
		assert.deepEqual(h.server.entries(1),
			saveEntries("Meadowhelm", "Erika", 5));
		// Confirmed import arms the explicit overwrite.
		h.sync.replaceEntries({ "rpg:settings": "{}" },
			{ explicitOverwrite: true });
		await h.sync.flush({ explicitOverwrite: true });
		assert.deepEqual(h.server.entries(1), { "rpg:settings": "{}" });
		assert.equal(h.server.saves.get(1)?.revision, 2);
		// Backup still holds the pre-import meaningful save.
		assert.equal(h.sync.getBackupSnapshot()?.summary.townName,
			"Meadowhelm");
		// Later settings autosync is not re-blocked by the
		// retained backup: server is known non-meaningful now.
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		storage.writeSettings(JSON.stringify({ b: 1 }));
		h.timers.fire();
		await settle();
		assert.equal(h.server.saves.get(1)?.revision, 3);
		assert.equal(h.server.entries(1)?.["rpg:settings"],
			JSON.stringify({ b: 1 }));
	});

	test("unload flush bypasses debounce with keepalive", async () =>
	{
		const h = harness();
		login(h.backing);
		assert.equal(await h.sync.start(), "synced");
		const storage = wrapSaveStorage(
			new LocalStorageSaveStorage(h.backing), h.sync);
		// Save-&-quit dungeon writes inside the debounce window.
		storage.writeTown(JSON.stringify({ name: "Meadowhelm" }));
		storage.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 3 }));
		storage.writeRun("Erika", JSON.stringify({ floor: 2 }));
		assert.equal(h.timers.pending(), 1);
		assert.equal(h.server.saves.size, 0);
		await h.sync.flushOnUnload();
		assert.equal(h.timers.pending(), 0);
		assert.equal(h.server.saves.get(1)?.revision, 1);
		assert.equal(h.server.entries(1)?.["rpg:run:Erika"],
			JSON.stringify({ floor: 2 }));
		const puts = h.server.inits.filter((i) => i.method === "PUT");
		assert.equal(puts.length, 1);
		assert.equal(puts[0]?.keepalive, true);
		// A later change flushes on unload the same way.
		storage.writeCharacter("Erika",
			JSON.stringify({ name: "Erika", level: 4 }));
		await h.sync.flush({ keepalive: true });
		assert.equal(h.server.saves.get(1)?.revision, 2);
		assert.equal(
			h.server.inits.filter((i) => i.method === "PUT")
				.every((i) => i.keepalive), true);
	});

	test("backup snapshot is null until a meaningful save syncs", async () =>
	{
		const h = harness();
		assert.equal(h.sync.getBackupSnapshot(), null);
		seedLocal(h.backing, saveEntries("GuestTown"));
		assert.equal(await h.sync.start(), "guest");
		assert.equal(h.sync.getBackupSnapshot(), null);
	});

	test("conflict scale warning: comparable saves stay quiet", () =>
	{
		const a = summarizeEntries(saveEntries("Meadowhelm", "Erika", 5));
		const b = summarizeEntries(saveEntries("Meadowhelm", "Erika", 6));
		assert.equal(conflictScaleWarning(a, b), null);
		const fresh = summarizeEntries({ "rpg:settings": "{}" });
		assert.match(conflictScaleWarning(fresh, a) ?? "",
			/no town or character/);
		assert.equal(conflictScaleWarning(a, null), null);
	});
});
