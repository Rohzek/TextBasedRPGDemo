import {
	MemorySaveStorage,
	type KeyValueBacking,
	type SaveStorage,
} from "../util/savegame/SaveStorage.js";
import {
	applyEntries,
	bundleExportedAt,
	bundleToEntries,
	collectEntries,
	entriesEqual,
	entriesToBundle,
	hashEntries,
	summarizeEntries,
	type SaveEntries,
	type SaveSummary,
} from "./bundle.js";

/**
 * Account save sync for the web RPG (rohzek.com).
 *
 * Guests play local-first exactly as before: `rpg:`
 * localStorage entries are the live save. Once a logged-in
 * save is confirmed synced with the account database
 * (server revision acknowledged, no conflict/offline queue),
 * the live entries move to memory and every `rpg:` save key
 * is cleared from localStorage - only the map-collapsed UI
 * preference (`rpg:ui:map-collapsed`, not a save), the SPA
 * login keys, and sync metadata stay. Writes then go to
 * memory and autosync to the database; export reads memory.
 * Offline/conflict/auth failure before that confirmation
 * keeps the local save untouched. Logout/401 drops the
 * in-memory account save and reverts to guest local play
 * without resurrecting the cleared entries. When the player is logged into
 * rohzek.com on this browser (the SPA stores `rohzek.apiKey` /
 * `rohzek.username` / `rohzek.userRole` in same-origin
 * localStorage; /rpg/ is same-origin, so the game can read
 * them), the export bundle is synced to
 * `GET|PUT /api/v1/rpg-save` with `Authorization: Bearer
 * <apiKey>` - the same own-account auth as notifications. The
 * session token (`rohzek.sessionId`) is NOT the credential
 * here; BearerAuth resolves the api_key server-side and the
 * account id in responses is the server's, never client-sent.
 *
 * Reconciliation (start(), before the game reads saves):
 *  - guest / logged out: do nothing, local save is the save.
 *  - only one side has a save: use it (download, or first
 *    upload claiming a guest save into the account).
 *  - both sides identical: adopt the account revision.
 *  - one side changed since the last sync (tracked by the
 *    meta hash + revision below): take the changed side.
 *  - both changed, no sync history to prove a base, or the
 *    local save was last synced to a DIFFERENT account:
 *    conflict. Nothing is uploaded or overwritten until the
 *    player chooses via onConflict / resolveConflict().
 * Timestamps never decide a conflict by themselves (device
 * clocks lie); they are only shown in the summaries.
 *
 * Autosync: wrap the SaveStorage with wrapSaveStorage() (or
 * call notifyLocalChange() after direct backing writes);
 * changes debounce ~2 s, then PUT with the known revision.
 * A 409 becomes the same conflict flow. Offline/5xx keeps the
 * local save and retries on the next change, the browser
 * `online` event, or flush() - never a tight retry loop.
 *
 * Account switch / logout: meta records the last synced user
 * id. A different account logging in on this browser never
 * silently uploads the previous account's local save (it is a
 * conflict, even when the new account has no save yet), and
 * stop()/refreshAuth() after logout stops syncing while the
 * local guest save remains playable. Every PUT re-reads the
 * stored apiKey first, so a logout in another tab cannot be
 * raced into uploading under the old account.
 *
 * Known limits (deliberate, see INTEGRATION.md): deleting
 * every `rpg:` entry locally does not delete the account save
 * (no delete endpoint; the next start() downloads it back),
 * and settings (`rpg:settings`) sync as part of the bundle,
 * exactly as export/import carries them.
 */

/** SPA localStorage keys (auth-service.ts). Read-only here. */
export const AUTH_API_KEY_KEY = "rohzek.apiKey";
export const AUTH_USERNAME_KEY = "rohzek.username";
export const AUTH_USER_ROLE_KEY = "rohzek.userRole";

/**
 * Sync bookkeeping. Deliberately NOT `rpg:`-prefixed: export
 * must not carry it, import/apply must not wipe it, and the
 * server bundle validator rejects non-`rpg:` save keys.
 */
export const SYNC_META_KEY = "rohzek-rpg-sync:meta";

export type SyncState =
	| "guest"
	| "syncing"
	| "synced"
	| "pending"
	| "offline"
	| "conflict"
	| "unavailable"
	| "error";

export interface SyncStatus
{
	state: SyncState;
	/** Player-facing one-liner for a status indicator. */
	message: string;
	username: string | null;
	revision: number | null;
	lastSyncedAt: string | null;
}

export type ConflictKind =
	/** Both sides changed since the last sync. */
	| "both-changed"
	/** Both sides have different saves, no sync history. */
	| "unknown-base"
	/** Local save was last synced to a different account. */
	| "account-switch"
	/** A PUT raced another device and got a 409. */
	| "concurrent";

export interface SyncConflict
{
	kind: ConflictKind;
	username: string;
	accountRevision: number;
	local: SaveSummary;
	/** Null when the account has no save (account-switch). */
	account: SaveSummary | null;
}

export type ConflictChoice = "local" | "account";

export type StartOutcome =
	| "guest"
	| "synced"
	| "uploaded"
	| "downloaded"
	| "conflict"
	| "offline"
	| "unavailable"
	| "error";

export interface AccountSyncDeps
{
	/** localStorage in the browser; injected fake in tests. */
	backing: KeyValueBacking;
	fetchFn?: typeof fetch;
	/** API base, SPA-style. Default "/api" (same origin). */
	apiBase?: string;
	debounceMs?: number;
	now?: () => Date;
	onStatus?: (status: SyncStatus) => void;
	/**
	 * Conflict dialog seam (UI worker owns the dialog).
	 * Return the player's choice, or void/undefined to leave
	 * the conflict pending for resolveConflict() later.
	 * Choosing "account" when account is null clears the
	 * local save (fresh start for this account) - label it
	 * that way. With no handler, conflicts simply pause
	 * sync; nothing is overwritten or uploaded.
	 */
	onConflict?: (
		conflict: SyncConflict,
	) => Promise<ConflictChoice | void> | ConflictChoice | void;
	/**
	 * The account save replaced the local entries. At start()
	 * time (before the game boots) nothing else is needed;
	 * mid-session the integration should reload the page so
	 * the running game re-reads its saves, like import does.
	 */
	onAccountSaveApplied?: (context: "start" | "conflict") => void;
	/** Subscribe to connectivity returning. Default: window. */
	addOnlineListener?: (callback: () => void) => void;
	setTimeoutFn?: (callback: () => void, ms: number) => unknown;
	clearTimeoutFn?: (handle: unknown) => void;
}

interface SyncMeta
{
	userId: number | null;
	username: string | null;
	revision: number;
	/** hashEntries() of the entries as last synced. */
	hash: string | null;
	lastSyncedAt: string | null;
	/** Last observed local change, for conflict summaries. */
	localUpdatedAt: string | null;
}

interface AccountSaveResponse
{
	hasSave: boolean;
	userId: number;
	username: string;
	revision: number;
	updatedAt: string | null;
	saveJson: string | null;
}

const EMPTY_META: SyncMeta = {
	userId: null,
	username: null,
	revision: 0,
	hash: null,
	lastSyncedAt: null,
	localUpdatedAt: null,
};

export class AccountSync
{
	private readonly backing: KeyValueBacking;
	private readonly fetchFn: typeof fetch;
	private readonly apiBase: string;
	private readonly debounceMs: number;
	private readonly now: () => Date;
	private readonly onStatus: ((status: SyncStatus) => void) | null;
	private readonly onConflict: NonNullable<AccountSyncDeps["onConflict"]> | null;
	private readonly onAccountSaveApplied:
		NonNullable<AccountSyncDeps["onAccountSaveApplied"]> | null;
	private readonly setTimeoutFn: (cb: () => void, ms: number) => unknown;
	private readonly clearTimeoutFn: (handle: unknown) => void;

	private status: SyncStatus = {
		state: "guest",
		message: "Playing locally. Log in on rohzek.com to sync your save.",
		username: null,
		revision: null,
		lastSyncedAt: null,
	};
	/** apiKey start() authenticated with; PUTs re-check it. */
	private activeApiKey: string | null = null;
	private identity: { userId: number; username: string } | null = null;
	private knownRevision = 0;
	private pendingConflict: {
		conflict: SyncConflict;
		accountEntries: SaveEntries | null;
	} | null = null;
	private debounceHandle: unknown = null;
	private flushInFlight: Promise<void> | null = null;
	private changeDuringFlush = false;
	private stopped = false;
	/** True once the account DB holds the save: live entries
	 * are in memoryStorage and localStorage save keys cleared. */
	private accountMode = false;
	/** In-memory live save while accountMode (wrapSaveStorage
	 * delegates here instead of the localStorage backing). */
	readonly memoryStorage = new MemorySaveStorage();

	constructor(deps: AccountSyncDeps)
	{
		this.backing = deps.backing;
		this.fetchFn = deps.fetchFn
			?? ((...args: Parameters<typeof fetch>) => fetch(...args));
		this.apiBase = (deps.apiBase ?? "/api").replace(/\/$/, "");
		this.debounceMs = deps.debounceMs ?? 2000;
		this.now = deps.now ?? (() => new Date());
		this.onStatus = deps.onStatus ?? null;
		this.onConflict = deps.onConflict ?? null;
		this.onAccountSaveApplied = deps.onAccountSaveApplied ?? null;
		this.setTimeoutFn = deps.setTimeoutFn
			?? ((cb, ms) => setTimeout(cb, ms));
		this.clearTimeoutFn = deps.clearTimeoutFn
			?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

		const addOnline = deps.addOnlineListener ?? ((cb: () => void) =>
		{
			if (typeof window !== "undefined")
			{
				window.addEventListener("online", cb);
			}
		});
		addOnline(() =>
		{
			if (this.stopped || this.pendingConflict !== null)
			{
				return;
			}
			if (this.status.state !== "offline"
				&& this.status.state !== "pending"
				&& this.status.state !== "error"
				&& this.status.state !== "unavailable")
			{
				return;
			}
			// Known account: retry the upload. Start-up GET
			// never landed (offline at load): reconcile now.
			// A download here fires onAccountSaveApplied, so
			// the integration reloads if the game is running.
			if (this.identity !== null)
			{
				void this.flush();
			}
			else if (this.readAuth() !== null)
			{
				void this.start();
			}
		});
	}

	getStatus(): SyncStatus
	{
		return { ...this.status };
	}

	get pendingConflictInfo(): SyncConflict | null
	{
		return this.pendingConflict?.conflict ?? null;
	}

	/** True when the confirmed account save lives in memory
	 * and localStorage save keys have been cleared. */
	isAccountMode(): boolean
	{
		return this.accountMode;
	}

	/** Live save entries wherever they currently live
	 * (memory in account mode, localStorage otherwise).
	 * Export reads through here. */
	currentEntries(): SaveEntries
	{
		if (!this.accountMode)
		{
			return collectEntries(this.backing);
		}
		const entries: SaveEntries = {};
		for (const [key, value] of this.memoryStorage.backing)
		{
			entries[key] = value;
		}
		return entries;
	}

	/**
	 * Replace the live save (import). In account mode the
	 * entries land in memory and autosync uploads them;
	 * the caller should flush() before reloading. Guest /
	 * unsynced: written to localStorage as before.
	 */
	/**
	 * Entries for export. Guest/unsynced: the local save.
	 * Account mode: pull the CURRENT server bundle (the
	 * database is the save); if the server cannot be reached
	 * or has moved on, fall back to the in-memory entries
	 * and say so via `source`.
	 */
	async exportEntries(): Promise<{
		entries: SaveEntries;
		source: "server" | "memory" | "local";
	}>
	{
		if (!this.accountMode || this.identity === null)
		{
			return { entries: this.currentEntries(), source: "local" };
		}
		const auth = this.readAuth();
		if (auth === null || auth.apiKey !== this.activeApiKey)
		{
			return { entries: this.currentEntries(), source: "memory" };
		}
		try
		{
			const result = await this.request("GET", auth.apiKey);
			if (result.kind === "ok" && result.body.hasSave
				&& result.body.saveJson !== null)
			{
				return {
					entries: bundleToEntries(result.body.saveJson),
					source: "server",
				};
			}
		}
		catch
		{
			// fall through to memory
		}
		return { entries: this.currentEntries(), source: "memory" };
	}

	replaceEntries(entries: SaveEntries): void
	{
		if (this.accountMode)
		{
			this.setMemoryEntries(entries);
		}
		else
		{
			applyEntries(this.backing, entries);
		}
		this.notifyLocalChange();
	}

	private setMemoryEntries(entries: SaveEntries): void
	{
		this.memoryStorage.backing.clear();
		for (const [key, value] of Object.entries(entries))
		{
			this.memoryStorage.backing.set(key, value);
		}
	}

	/**
	 * Server has acknowledged this save (download, upload,
	 * or identical): keep it in memory and clear every
	 * `rpg:` save key from localStorage. The map-collapsed
	 * UI preference is not a save and stays; SPA login keys
	 * and sync metadata are not `rpg:` and stay.
	 */
	private enterAccountMode(entries: SaveEntries): void
	{
		this.setMemoryEntries(entries);
		this.accountMode = true;
		const existing: string[] = [];
		for (let i = 0; i < this.backing.length; i++)
		{
			const key = this.backing.key(i);
			if (key !== null && key.startsWith("rpg:")
				&& key !== "rpg:ui:map-collapsed")
			{
				existing.push(key);
			}
		}
		for (const key of existing)
		{
			this.backing.removeItem(key);
		}
	}

	/** Logout/401: drop the in-memory account save; guest
	 * play writes fresh local entries, cleared save stays
	 * only in the account database. */
	private exitAccountMode(): void
	{
		this.accountMode = false;
		this.memoryStorage.backing.clear();
	}

	/**
	 * Reconcile local vs account save. Await this BEFORE the
	 * game reads its saves; a download then needs no reload.
	 * Never throws: every failure leaves the local save in
	 * charge and reports through the status callback.
	 */
	async start(): Promise<StartOutcome>
	{
		this.stopped = false;
		const auth = this.readAuth();
		if (auth === null)
		{
			this.exitAccountMode();
			this.identity = null;
			this.activeApiKey = null;
			this.setStatus("guest",
				"Playing locally. Log in on rohzek.com to sync your save.");
			return "guest";
		}
		this.activeApiKey = auth.apiKey;
		this.setStatus("syncing", "Checking your account save…", auth.username);

		let account: AccountSaveResponse;
		try
		{
			const result = await this.request("GET", auth.apiKey);
			if (result.kind === "auth")
			{
				return this.authFailed(auth.username);
			}
			if (result.kind === "unavailable")
			{
				this.setStatus("unavailable",
					"Account sync is not available yet; playing locally.",
					auth.username);
				return "unavailable";
			}
			if (result.kind !== "ok" && result.kind !== "none")
			{
				this.setStatus("offline",
					"Could not reach rohzek.com; playing locally for now.",
					auth.username);
				return "offline";
			}
			account = result.body;
		}
		catch
		{
			this.setStatus("offline",
				"Could not reach rohzek.com; playing locally for now.",
				auth.username);
			return "offline";
		}

		this.identity = { userId: account.userId, username: account.username };
		this.knownRevision = account.revision;
		const meta = this.readMeta();
		const local = this.currentEntries();
		const localHash = hashEntries(local);
		const hasLocal = Object.keys(local).length > 0;

		let accountEntries: SaveEntries | null = null;
		if (account.hasSave && account.saveJson !== null)
		{
			try
			{
				accountEntries = bundleToEntries(account.saveJson);
			}
			catch
			{
				// A bundle the game itself would reject on
				// import must not replace the local save.
				this.setStatus("error",
					"Your account save could not be read; playing locally.",
					account.username);
				return "error";
			}
		}

		const sameAccount = meta.userId === account.userId;
		const switchedAccount = meta.userId !== null && !sameAccount;

		// Identical on both sides: adopt, whoever synced last.
		if (hasLocal && accountEntries !== null
			&& entriesEqual(local, accountEntries))
		{
			this.writeMeta({
				userId: account.userId,
				username: account.username,
				revision: account.revision,
				hash: localHash,
				lastSyncedAt: this.now().toISOString(),
				localUpdatedAt: meta.localUpdatedAt,
			});
			this.enterAccountMode(local);
			this.setSynced(account.username, account.revision);
			return "synced";
		}

		if (switchedAccount && hasLocal)
		{
			// Never silently upload the previous account's
			// local save into this account, and never silently
			// overwrite it with this account's save.
			return this.raiseConflict(
				"account-switch", account, accountEntries, local, meta);
		}

		if (!account.hasSave)
		{
			if (!hasLocal)
			{
				this.writeMeta({
					userId: account.userId,
					username: account.username,
					revision: 0,
					hash: null,
					lastSyncedAt: null,
					localUpdatedAt: meta.localUpdatedAt,
				});
				this.enterAccountMode({});
				this.setSynced(account.username, 0);
				return "synced";
			}
			// First upload: claim the local (guest) save.
			const uploaded = await this.upload(local, 0);
			return uploaded ? "uploaded" : this.uploadFailedOutcome();
		}

		// Account save exists from here on.
		if (!hasLocal)
		{
			this.applyAccount(account, accountEntries!, "start");
			return "downloaded";
		}

		if (sameAccount && meta.hash !== null)
		{
			const localChanged = localHash !== meta.hash;
			const accountChanged = account.revision !== meta.revision;
			if (!localChanged && accountChanged)
			{
				this.applyAccount(account, accountEntries!, "start");
				return "downloaded";
			}
			if (localChanged && !accountChanged)
			{
				const uploaded = await this.upload(local, account.revision);
				return uploaded ? "uploaded" : this.uploadFailedOutcome();
			}
			// Both changed (or neither, yet they differ - the
			// account bundle was replaced outside sync).
			return this.raiseConflict(
				"both-changed", account, accountEntries, local, meta);
		}

		// Different saves and no history proving a common base.
		return this.raiseConflict(
			"unknown-base", account, accountEntries, local, meta);
	}

	/**
	 * A local save document changed (via wrapSaveStorage or
	 * directly). Records the change time and, when logged in
	 * and not conflict-paused, debounces an autosync upload.
	 */
	notifyLocalChange(): void
	{
		const meta = this.readMeta();
		meta.localUpdatedAt = this.now().toISOString();
		this.writeMeta(meta);

		if (this.stopped || this.identity === null
			|| this.pendingConflict !== null)
		{
			return;
		}
		if (this.readAuth()?.apiKey !== this.activeApiKey)
		{
			// Logged out (or switched) in another tab.
			void this.refreshAuth();
			return;
		}
		this.setStatus("pending", "Save changes waiting to sync…",
			this.identity.username, this.knownRevision);
		this.scheduleFlush();
	}

	/** Upload now if there is anything to upload. Never throws. */
	async flush(): Promise<void>
	{
		if (this.flushInFlight !== null)
		{
			this.changeDuringFlush = true;
			return this.flushInFlight;
		}
		if (this.stopped || this.identity === null
			|| this.pendingConflict !== null)
		{
			return;
		}
		this.cancelScheduledFlush();
		const run = (async () =>
		{
			const local = this.currentEntries();
			if (Object.keys(local).length === 0)
			{
				// Nothing to upload; an empty bundle is not a
				// save and the server rejects it. (Deleting
				// every entry does not delete the account
				// save - see the class docs.)
				return;
			}
			const meta = this.readMeta();
			if (meta.userId === this.identity!.userId
				&& meta.hash === hashEntries(local)
				&& meta.revision === this.knownRevision)
			{
				this.setSynced(this.identity!.username, this.knownRevision);
				return;
			}
			await this.upload(local, this.knownRevision);
		})();
		this.flushInFlight = run;
		try
		{
			await run;
		}
		finally
		{
			this.flushInFlight = null;
			if (this.changeDuringFlush)
			{
				this.changeDuringFlush = false;
				this.scheduleFlush();
			}
		}
	}

	/**
	 * Resolve a pending conflict with the player's choice.
	 * "local" uploads the local save over the account one
	 * (at the account's current revision); "account" applies
	 * the account save locally (clearing local entries when
	 * the account has none). Returns false when there is no
	 * pending conflict or the upload could not complete
	 * (the conflict stays pending for a retry).
	 */
	async resolveConflict(choice: ConflictChoice): Promise<boolean>
	{
		const pending = this.pendingConflict;
		if (pending === null || this.identity === null)
		{
			return false;
		}
		if (choice === "account")
		{
			const account: AccountSaveResponse = {
				hasSave: pending.accountEntries !== null,
				userId: this.identity.userId,
				username: this.identity.username,
				revision: pending.conflict.accountRevision,
				updatedAt: pending.conflict.account?.updatedAt ?? null,
				saveJson: null,
			};
			this.pendingConflict = null;
			this.applyAccount(account, pending.accountEntries, "conflict");
			return true;
		}
		const local = this.currentEntries();
		if (Object.keys(local).length === 0)
		{
			return false;
		}
		this.knownRevision = pending.conflict.accountRevision;
		const uploaded = await this.upload(
			local, pending.conflict.accountRevision);
		if (uploaded)
		{
			this.pendingConflict = null;
		}
		return uploaded;
	}

	/**
	 * Re-read the SPA login (call on `storage` events and
	 * after in-page login/logout). Logout stops syncing and
	 * keeps the local save; a different account re-runs the
	 * start() reconciliation, account-switch guard included.
	 */
	async refreshAuth(): Promise<StartOutcome | "unchanged">
	{
		const auth = this.readAuth();
		if (auth === null)
		{
			this.stop();
			this.setStatus("guest",
				"Playing locally. Log in on rohzek.com to sync your save.");
			return "guest";
		}
		if (auth.apiKey === this.activeApiKey && this.identity !== null)
		{
			return "unchanged";
		}
		this.cancelScheduledFlush();
		this.pendingConflict = null;
		this.identity = null;
		return this.start();
	}

	/** Stop syncing (logout). The local save stays playable. */
	stop(): void
	{
		this.exitAccountMode();
		this.stopped = true;
		this.cancelScheduledFlush();
		this.identity = null;
		this.activeApiKey = null;
		this.pendingConflict = null;
	}

	// ---- internals ----------------------------------------

	private readAuth(): { apiKey: string; username: string } | null
	{
		const apiKey = this.backing.getItem(AUTH_API_KEY_KEY);
		const username = this.backing.getItem(AUTH_USERNAME_KEY);
		const role = this.backing.getItem(AUTH_USER_ROLE_KEY);
		if (!apiKey || !username || role === "Guest")
		{
			return null;
		}
		return { apiKey, username };
	}

	private readMeta(): SyncMeta
	{
		try
		{
			const raw = this.backing.getItem(SYNC_META_KEY);
			if (raw === null)
			{
				return { ...EMPTY_META };
			}
			const parsed = JSON.parse(raw) as Partial<SyncMeta>;
			return {
				userId: typeof parsed.userId === "number" ? parsed.userId : null,
				username: typeof parsed.username === "string"
					? parsed.username : null,
				revision: typeof parsed.revision === "number"
					? parsed.revision : 0,
				hash: typeof parsed.hash === "string" ? parsed.hash : null,
				lastSyncedAt: typeof parsed.lastSyncedAt === "string"
					? parsed.lastSyncedAt : null,
				localUpdatedAt: typeof parsed.localUpdatedAt === "string"
					? parsed.localUpdatedAt : null,
			};
		}
		catch
		{
			return { ...EMPTY_META };
		}
	}

	private writeMeta(meta: SyncMeta): void
	{
		try
		{
			this.backing.setItem(SYNC_META_KEY, JSON.stringify(meta));
		}
		catch
		{
			// Quota/private-mode: sync still works this
			// session; the next start() may ask about a
			// conflict it could otherwise have resolved.
		}
	}

	private setStatus(
		state: SyncState,
		message: string,
		username: string | null = this.identity?.username ?? null,
		revision: number | null = this.identity === null
			? null : this.knownRevision,
	): void
	{
		this.status = {
			state,
			message,
			username,
			revision,
			lastSyncedAt: this.readMeta().lastSyncedAt,
		};
		this.onStatus?.({ ...this.status });
	}

	private setSynced(username: string, revision: number): void
	{
		this.knownRevision = revision;
		this.setStatus("synced",
			`Save synced to your rohzek.com account (${username}).`,
			username, revision);
	}

	private authFailed(username: string): StartOutcome
	{
		// Stale/revoked key. Do not clear the SPA's keys -
		// session restore owns that - just stop syncing.
		this.exitAccountMode();
		this.identity = null;
		this.activeApiKey = null;
		this.setStatus("error",
			"Your rohzek.com login needs refreshing; playing locally.",
			username, null);
		return "error";
	}

	private uploadFailedOutcome(): StartOutcome
	{
		return this.pendingConflict !== null
			? "conflict"
			: this.status.state === "unavailable"
				? "unavailable"
				: this.status.state === "error" ? "error" : "offline";
	}

	private applyAccount(
		account: AccountSaveResponse,
		entries: SaveEntries | null,
		context: "start" | "conflict",
	): void
	{
		this.enterAccountMode(entries ?? {});
		const meta = this.readMeta();
		this.writeMeta({
			userId: account.userId,
			username: account.username,
			revision: account.revision,
			hash: entries === null ? null : hashEntries(entries),
			lastSyncedAt: this.now().toISOString(),
			localUpdatedAt: meta.localUpdatedAt,
		});
		this.setSynced(account.username, account.revision);
		this.onAccountSaveApplied?.(context);
	}

	private async raiseConflict(
		kind: ConflictKind,
		account: AccountSaveResponse,
		accountEntries: SaveEntries | null,
		local: SaveEntries,
		meta: SyncMeta,
	): Promise<StartOutcome>
	{
		const conflict: SyncConflict = {
			kind,
			username: account.username,
			accountRevision: account.revision,
			local: summarizeEntries(local, meta.localUpdatedAt),
			account: accountEntries === null
				? null
				: summarizeEntries(accountEntries,
					account.updatedAt
						?? (account.saveJson === null
							? null : bundleExportedAt(account.saveJson))),
		};
		this.pendingConflict = { conflict, accountEntries };
		this.setStatus("conflict",
			"Your local save and account save differ - choose which to keep.",
			account.username, account.revision);
		if (this.onConflict !== null)
		{
			const choice = await this.onConflict(conflict);
			if (choice === "local" || choice === "account")
			{
				await this.resolveConflict(choice);
			}
		}
		return "conflict";
	}

	private scheduleFlush(): void
	{
		this.cancelScheduledFlush();
		this.debounceHandle = this.setTimeoutFn(() =>
		{
			this.debounceHandle = null;
			void this.flush();
		}, this.debounceMs);
	}

	private cancelScheduledFlush(): void
	{
		if (this.debounceHandle !== null)
		{
			this.clearTimeoutFn(this.debounceHandle);
			this.debounceHandle = null;
		}
	}

	/**
	 * PUT the local entries at `revision`. True on success.
	 * On 409 the conflict flow takes over (unless the account
	 * bundle turns out identical, which just adopts its
	 * revision). Every other failure keeps local + pending.
	 */
	private async upload(
		local: SaveEntries,
		revision: number,
	): Promise<boolean>
	{
		if (this.identity === null)
		{
			return false;
		}
		// Re-read the login: a logout/account switch in
		// another tab must not upload under the old account.
		const auth = this.readAuth();
		if (auth === null || auth.apiKey !== this.activeApiKey)
		{
			await this.refreshAuth();
			return false;
		}
		this.setStatus("syncing", "Syncing your save…",
			this.identity.username, revision);
		const sentHash = hashEntries(local);
		let result: RequestResult;
		try
		{
			result = await this.request("PUT", auth.apiKey, {
				SaveJson: entriesToBundle(local, this.now().toISOString()),
				Revision: revision,
			});
		}
		catch
		{
			this.setStatus("offline",
				"Offline - your save will sync when you reconnect.",
				this.identity.username, revision);
			return false;
		}

		if (result.kind === "ok")
		{
			const body = result.body;
			const meta = this.readMeta();
			this.writeMeta({
				userId: body.userId,
				username: body.username,
				revision: body.revision,
				hash: sentHash,
				lastSyncedAt: this.now().toISOString(),
				localUpdatedAt: meta.localUpdatedAt,
			});
			this.enterAccountMode(this.currentEntries());
			this.setSynced(body.username, body.revision);
			// Changed again while the PUT was in flight?
			if (hashEntries(this.currentEntries()) !== sentHash)
			{
				this.setStatus("pending",
					"Save changes waiting to sync…",
					body.username, body.revision);
				this.scheduleFlush();
			}
			return true;
		}
		if (result.kind === "conflict")
		{
			const account = result.body;
			this.knownRevision = account.revision;
			let accountEntries: SaveEntries | null = null;
			if (account.hasSave && account.saveJson !== null)
			{
				try
				{
					accountEntries = bundleToEntries(account.saveJson);
				}
				catch
				{
					accountEntries = null;
				}
			}
			if (accountEntries !== null
				&& entriesEqual(local, accountEntries))
			{
				const meta = this.readMeta();
				this.writeMeta({
					userId: account.userId,
					username: account.username,
					revision: account.revision,
					hash: sentHash,
					lastSyncedAt: this.now().toISOString(),
					localUpdatedAt: meta.localUpdatedAt,
				});
				this.enterAccountMode(local);
				this.setSynced(account.username, account.revision);
				return true;
			}
			await this.raiseConflict(
				"concurrent", account, accountEntries,
				this.currentEntries(), this.readMeta());
			return false;
		}
		if (result.kind === "auth")
		{
			this.authFailed(this.identity.username);
			return false;
		}
		if (result.kind === "unavailable")
		{
			this.setStatus("unavailable",
				"Account sync is not available yet; playing locally.",
				this.identity.username, revision);
			return false;
		}
		if (result.kind === "too-large")
		{
			this.setStatus("error",
				"Your save is too large to sync; export/import still works.",
				this.identity.username, revision);
			return false;
		}
		this.setStatus("offline",
			"Could not sync just now; your local save is safe and will retry.",
			this.identity.username, revision);
		return false;
	}

	private async request(
		method: "GET" | "PUT",
		apiKey: string,
		body?: { SaveJson: string; Revision: number },
	): Promise<RequestResult>
	{
		const response = await this.fetchFn(`${this.apiBase}/v1/rpg-save`, {
			method,
			headers: {
				Authorization: `Bearer ${apiKey}`,
				...(body === undefined
					? {}
					: { "Content-Type": "application/json" }),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		if (response.status === 401 || response.status === 403)
		{
			return { kind: "auth" };
		}
		if (response.status === 503)
		{
			return { kind: "unavailable" };
		}
		if (response.status === 413)
		{
			return { kind: "too-large" };
		}
		const text = await response.text();
		let parsed: unknown = null;
		try
		{
			parsed = text.trim() === "" ? null : JSON.parse(text);
		}
		catch
		{
			parsed = null;
		}
		const account = parseAccountResponse(parsed);
		if (response.status === 200 && account !== null)
		{
			return { kind: "ok", body: account };
		}
		if (response.status === 404 && account !== null && !account.hasSave)
		{
			return { kind: "none", body: account };
		}
		if (response.status === 409 && account !== null)
		{
			return { kind: "conflict", body: account };
		}
		return { kind: "failed", status: response.status };
	}
}

type RequestResult =
	| { kind: "ok"; body: AccountSaveResponse }
	| { kind: "none"; body: AccountSaveResponse }
	| { kind: "conflict"; body: AccountSaveResponse }
	| { kind: "auth" }
	| { kind: "unavailable" }
	| { kind: "too-large" }
	| { kind: "failed"; status: number };

/** PascalCase (house style) or camelCase, either is accepted. */
function parseAccountResponse(parsed: unknown): AccountSaveResponse | null
{
	if (typeof parsed !== "object" || parsed === null)
	{
		return null;
	}
	const row = parsed as Record<string, unknown>;
	const pick = (pascal: string, camel: string): unknown =>
		row[pascal] ?? row[camel];
	const userId = pick("UserId", "userId");
	const username = pick("Username", "username");
	const revision = pick("Revision", "revision");
	if (typeof userId !== "number" || typeof username !== "string"
		|| typeof revision !== "number")
	{
		return null;
	}
	const updatedAt = pick("UpdatedAt", "updatedAt");
	const saveJson = pick("SaveJson", "saveJson");
	return {
		hasSave: pick("HasSave", "hasSave") === true,
		userId,
		username,
		revision,
		updatedAt: typeof updatedAt === "string" ? updatedAt : null,
		saveJson: typeof saveJson === "string" ? saveJson : null,
	};
}

/**
 * Wrap a SaveStorage so every mutating call notifies sync
 * (autosync debounce). Reads pass through untouched. The
 * game keeps using Storage.current exactly as before; only
 * main.ts wiring changes (see INTEGRATION.md).
 */
export function wrapSaveStorage(
	inner: SaveStorage,
	sync: AccountSync,
): SaveStorage
{
	const changed = <T>(value: T): T =>
	{
		sync.notifyLocalChange();
		return value;
	};
	// Confirmed account save: live entries are in memory and
	// localStorage save keys are cleared, so every read/write
	// delegates to the in-memory storage. Guest/unsynced:
	// the localStorage backing, exactly as before.
	const target = (): SaveStorage =>
		sync.isAccountMode() ? sync.memoryStorage : inner;
	return {
		characterNames: () => target().characterNames(),
		charactersWithRuns: () => target().charactersWithRuns(),
		characterExists: (name) => target().characterExists(name),
		runExists: (name) => target().runExists(name),
		deleteCharacter: (name) => changed(target().deleteCharacter(name)),
		clearRun: (name) => changed(target().clearRun(name)),
		clearAllRuns: () => changed(target().clearAllRuns()),
		townExists: () => target().townExists(),
		resetTown: () => changed(target().resetTown()),
		npcRegistryCount: () => target().npcRegistryCount(),
		clearNpcRegistry: () => changed(target().clearNpcRegistry()),
		readSettings: () => target().readSettings(),
		writeSettings: (json) => changed(target().writeSettings(json)),
		readCharacter: (name) => target().readCharacter(name),
		writeCharacter: (name, json) =>
			changed(target().writeCharacter(name, json)),
		readRun: (name) => target().readRun(name),
		writeRun: (name, json) => changed(target().writeRun(name, json)),
		deleteRun: (name) => changed(target().deleteRun(name)),
		readTown: () => target().readTown(),
		writeTown: (json) => changed(target().writeTown(json)),
		readNpc: (id) => target().readNpc(id),
		writeNpc: (id, json) => changed(target().writeNpc(id, json)),
		npcIds: () => target().npcIds(),
		deleteNpc: (id) => changed(target().deleteNpc(id)),
		backupCorrupt: (kind, name, json) =>
			changed(target().backupCorrupt(kind, name, json)),
	};
}
