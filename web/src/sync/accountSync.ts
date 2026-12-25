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
	isMeaningfulSave,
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
 * Reconciliation (start(), before the game reads saves).
 * A "meaningful" save has a town or a character
 * (isMeaningfulSave); settings/NPC/UI entries alone are what a
 * fresh browser accumulates before ever playing, and must
 * never replace a real save:
 *  - guest / logged out: do nothing, local save is the save.
 *  - local non-meaningful + account meaningful: download
 *    silently - never a conflict, never an upload. (The phone
 *    standalone app starts with its own empty storage; logging
 *    in there must fetch the account save, not offer to erase
 *    it with fresh settings.)
 *  - local meaningful + account non-meaningful/none: upload
 *    the local save (first claim, or recovery if the account
 *    bundle was wiped down to settings) - unless the local
 *    save was last synced to a DIFFERENT account, which is
 *    still an explicit conflict, never a silent upload.
 *  - both non-meaningful: no junk upload when the account has
 *    no save yet, and no conflict over settings alone.
 *  - both meaningful and identical: adopt the revision.
 *  - both meaningful, one side changed since the last sync
 *    (meta hash + revision): take the changed side.
 *  - both meaningful and both changed, or no sync history to
 *    prove a base: conflict. Nothing is uploaded or
 *    overwritten until the player explicitly chooses via
 *    onConflict / resolveConflict() (dismissing the dialog
 *    chooses nothing).
 * Timestamps never decide a conflict by themselves (device
 * clocks lie); they are only shown in the summaries.
 *
 * Autosync: wrap the SaveStorage with wrapSaveStorage() (or
 * call notifyLocalChange() after direct backing writes);
 * changes debounce ~2 s, then PUT with the known revision.
 * A 409 becomes the same conflict flow (or, when one side is
 * non-meaningful, the same silent download/recovery as
 * start()). Offline/5xx keeps the local save and retries on
 * the next change, the browser `online` event, or flush() -
 * never a tight retry loop. flushOnUnload() (pagehide /
 * beforeunload / visibility-hidden, and before quit-to-home
 * navigation) flushes immediately with fetch keepalive so a
 * save-&-quit inside the debounce window is not lost.
 *
 * Wipe guard: a non-meaningful bundle is never PUT over a
 * known meaningful account save (tracked in sync meta) unless
 * the player explicitly chose it - conflict choice "local" or
 * a confirmed import are the only explicit paths. A blocked
 * upload warns in the status and keeps local/memory intact.
 * So deleting every character AND resetting the town in
 * Manage saves does not silently erase the account save:
 * sync pauses with a warning and the next visit downloads it
 * back. Town alone or a character alone is still meaningful,
 * so deleting all characters (town remains) or resetting the
 * town (characters remain) DOES sync, as before. The last
 * meaningful synced/downloaded bundle is also kept in a local
 * backup snapshot (SYNC_BACKUP_KEY, not an `rpg:` key) that
 * the title screen can export for recovery.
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
 * exactly as export/import carries them - except that a
 * settings-only bundle is never uploaded to an account with
 * no save yet (no junk saves); the settings ride along once
 * a town/character exists.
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

/**
 * Local backup snapshot of the last meaningful bundle that was
 * synced to / downloaded from the account (or flushed on
 * unload). Also NOT `rpg:`-prefixed: export/import and the
 * account-mode localStorage clear never touch it, so it
 * survives exactly the accidents it exists for. Read it via
 * AccountSync.getBackupSnapshot() (title-screen export).
 */
export const SYNC_BACKUP_KEY = "rohzek-rpg-sync:last-meaningful-backup";

/** Recovery snapshot returned by getBackupSnapshot(). */
export interface SaveBackupSnapshot
{
	entries: SaveEntries;
	savedAt: string | null;
	username: string | null;
	revision: number | null;
	summary: SaveSummary;
}

export interface FlushOptions
{
	/**
	 * The player explicitly chose this bundle even if it has
	 * no town/character (confirmed import). Conflict choice
	 * "local" sets this internally. Nothing else may.
	 */
	explicitOverwrite?: boolean;
	/** fetch keepalive: the PUT outlives page unload. */
	keepalive?: boolean;
}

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
	/**
	 * Whether the account bundle at `revision` was meaningful
	 * (town/character) when last synced/downloaded. The wipe
	 * guard consults this before any non-meaningful PUT.
	 * Null in meta written before this field existed.
	 */
	lastSyncedMeaningful: boolean | null;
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
	lastSyncedMeaningful: null,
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
	private queuedFlushOptions: FlushOptions = {};
	/** Explicit overwrite armed by a confirmed import; consumed
	 * by the next successful upload, kept across retries. */
	private pendingExplicitOverwrite = false;
	/** Server bundle meaningful as last seen this session
	 * (meta persists it across visits). */
	private knownServerMeaningful = false;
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
	 * The local backup snapshot of the last meaningful synced/
	 * downloaded bundle, or null if none was ever kept (or it
	 * no longer parses / is not meaningful). Recovery path:
	 * export these entries and import the file. Reading it
	 * changes nothing.
	 */
	getBackupSnapshot(): SaveBackupSnapshot | null
	{
		try
		{
			const raw = this.backing.getItem(SYNC_BACKUP_KEY);
			if (raw === null)
			{
				return null;
			}
			const parsed = JSON.parse(raw) as {
				bundle?: unknown;
				savedAt?: unknown;
				username?: unknown;
				revision?: unknown;
				userId?: unknown;
			};
			if (typeof parsed.bundle !== "string")
			{
				return null;
			}
			const entries = bundleToEntries(parsed.bundle);
			if (!isMeaningfulSave(entries))
			{
				return null;
			}
			const savedAt = typeof parsed.savedAt === "string"
				? parsed.savedAt : null;
			return {
				entries,
				savedAt,
				username: typeof parsed.username === "string"
					? parsed.username : null,
				revision: typeof parsed.revision === "number"
					? parsed.revision : null,
				summary: summarizeEntries(entries, savedAt),
			};
		}
		catch
		{
			return null;
		}
	}

	/** Keep a meaningful bundle as the local backup snapshot.
	 * Non-meaningful bundles never replace it: after an
	 * explicit wipe/import, the snapshot is the recovery copy
	 * of what the account used to hold. */
	private rememberMeaningfulBackup(
		entries: SaveEntries,
		revision: number,
	): void
	{
		if (this.identity === null || !isMeaningfulSave(entries))
		{
			return;
		}
		try
		{
			const savedAt = this.now().toISOString();
			this.backing.setItem(SYNC_BACKUP_KEY, JSON.stringify({
				version: 1,
				savedAt,
				userId: this.identity.userId,
				username: this.identity.username,
				revision,
				bundle: entriesToBundle(entries, savedAt),
			}));
		}
		catch
		{
			// Quota/private-mode: the account save itself is
			// still the primary copy; backup is best-effort.
		}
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

	replaceEntries(
		entries: SaveEntries,
		options: { explicitOverwrite?: boolean } = {},
	): void
	{
		// Only a confirmed import may arm the explicit
		// overwrite the wipe guard otherwise blocks. A plain
		// replace (no flag) disarms any earlier arming.
		this.pendingExplicitOverwrite =
			options.explicitOverwrite === true;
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
	 * `rpg:` save key from localStorage. UI preferences
	 * (`rpg:ui:*`, e.g. map-collapsed, install-dismissed) are
	 * not saves and stay; SPA login keys, sync metadata, and
	 * the backup snapshot are not `rpg:` and stay.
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
				&& !key.startsWith("rpg:ui:"))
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
		const localMeaningful = isMeaningfulSave(local);
		const accountMeaningful = accountEntries !== null
			&& isMeaningfulSave(accountEntries);
		this.knownServerMeaningful = accountMeaningful;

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
				lastSyncedMeaningful: accountMeaningful,
			});
			this.enterAccountMode(local);
			this.rememberMeaningfulBackup(local, account.revision);
			this.setSynced(account.username, account.revision);
			return "synced";
		}

		// Fresh/non-meaningful local (settings/NPC/UI only, e.g.
		// the phone standalone app before first login) against a
		// real account save: download silently. Never a conflict
		// the player could resolve the wrong way, never an
		// upload of fresh settings over the account save. This
		// also means an intentional Manage-saves total wipe
		// downloads back on the next visit (see header docs).
		if (!localMeaningful && accountMeaningful)
		{
			this.applyAccount(account, accountEntries!, "start");
			return "downloaded";
		}

		if (switchedAccount && localMeaningful)
		{
			// Never silently upload the previous account's
			// local save into this account, and never silently
			// overwrite it with this account's save. (A merely
			// settings-only local has nothing to protect and
			// falls through to the cases below.)
			return this.raiseConflict(
				"account-switch", account, accountEntries, local, meta);
		}

		// Real local save, account side empty or wiped down to
		// settings/NPC/UI: upload the local save - first claim
		// of a guest save, or recovery of a wiped account
		// bundle. Nothing meaningful exists server-side to lose.
		if (localMeaningful && !accountMeaningful)
		{
			const uploaded = await this.upload(local, account.revision);
			return uploaded ? "uploaded" : this.uploadFailedOutcome();
		}

		// Neither side meaningful: never create a junk upload
		// for an account with no save, and never conflict over
		// settings alone.
		if (!localMeaningful && !accountMeaningful)
		{
			if (!account.hasSave)
			{
				this.writeMeta({
					userId: account.userId,
					username: account.username,
					revision: 0,
					hash: hasLocal ? localHash : null,
					lastSyncedAt: null,
					localUpdatedAt: meta.localUpdatedAt,
					lastSyncedMeaningful: false,
				});
				// Settings stay live in memory and ride along
				// with the first meaningful upload.
				this.enterAccountMode(local);
				this.setStatus("synced",
					`Logged in as ${account.username}. Your save `
					+ "will sync once you have a town or character.",
					account.username, 0);
				return "synced";
			}
			// Account holds a settings-only bundle. Only a
			// provably-local-only change uploads; every other
			// difference takes the account copy silently.
			if (sameAccount && meta.hash !== null
				&& localHash !== meta.hash
				&& account.revision === meta.revision)
			{
				const uploaded = await this.upload(local, account.revision);
				return uploaded ? "uploaded" : this.uploadFailedOutcome();
			}
			this.applyAccount(account, accountEntries!, "start");
			return "downloaded";
		}

		// Both sides meaningful from here on.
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

		// Different meaningful saves, no history proving a
		// common base (e.g. a fresh character made as guest on
		// this device against a full account save): explicit
		// player choice, nothing moves until they pick.
		return this.raiseConflict(
			"unknown-base", account, accountEntries, local, meta);
	}

	/** Is the account bundle known to hold a town/character?
	 * Session observation first, then persisted meta; the
	 * backup snapshot only counts when meta predates the
	 * meaningful flag (after an explicit wipe meta says false
	 * and the retained backup must not re-arm the guard). */
	private knownMeaningfulServer(): boolean
	{
		if (this.knownServerMeaningful)
		{
			return true;
		}
		if (this.identity === null)
		{
			return false;
		}
		const meta = this.readMeta();
		if (meta.userId === this.identity.userId)
		{
			if (meta.lastSyncedMeaningful !== null)
			{
				return meta.lastSyncedMeaningful;
			}
			const backup = this.getBackupSnapshot();
			return backup !== null
				&& backup.username === this.identity.username;
		}
		return false;
	}

	/** Wipe-guard block: warn, upload nothing, keep
	 * local/memory exactly as it is. */
	private blockedWipeWarning(): void
	{
		this.setStatus("error",
			"Sync paused to protect your account save: this "
			+ "browser has no town or character, so nothing was "
			+ "uploaded and your account save was not overwritten. "
			+ "Reload to restore it, or export the local backup "
			+ "from the title screen.",
			this.identity?.username ?? null, this.knownRevision);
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
		if (!this.pendingExplicitOverwrite
			&& !isMeaningfulSave(this.currentEntries()))
		{
			if (this.knownMeaningfulServer())
			{
				// Manage-saves total wipe (or any other loss
				// of town+characters): warn now, upload
				// nothing. Creating a town/character again
				// resumes normal autosync.
				this.cancelScheduledFlush();
				this.blockedWipeWarning();
				return;
			}
			if (this.knownRevision === 0)
			{
				// Settings-only, account has no save yet:
				// no junk upload; settings ride along with
				// the first meaningful bundle.
				this.cancelScheduledFlush();
				this.setStatus("synced",
					`Logged in as ${this.identity.username}. `
					+ "Your save will sync once you have a town "
					+ "or character.",
					this.identity.username, 0);
				return;
			}
		}
		this.setStatus("pending", "Save changes waiting to sync…",
			this.identity.username, this.knownRevision);
		this.scheduleFlush();
	}

	/**
	 * Upload now if there is anything to upload. Never throws.
	 * The wipe guard applies here exactly as in autosync: a
	 * non-meaningful bundle over a known meaningful account
	 * save is blocked (warning status, nothing uploaded)
	 * unless options.explicitOverwrite marks a confirmed
	 * import. keepalive makes the PUT outlive page unload.
	 */
	async flush(options: FlushOptions = {}): Promise<void>
	{
		if (options.explicitOverwrite === true)
		{
			this.pendingExplicitOverwrite = true;
		}
		if (options.keepalive === true
			&& !this.stopped && this.identity !== null
			&& this.pendingConflict === null)
		{
			// Synchronous local snapshot before unload: if the
			// keepalive PUT still dies (offline, oversized),
			// the latest meaningful bundle is recoverable
			// from the title-screen backup export instead of
			// dying with the in-memory account save.
			this.rememberMeaningfulBackup(
				this.currentEntries(), this.knownRevision);
		}
		if (this.flushInFlight !== null)
		{
			this.changeDuringFlush = true;
			this.queuedFlushOptions = {
				explicitOverwrite:
					this.queuedFlushOptions.explicitOverwrite
					|| options.explicitOverwrite,
				keepalive: this.queuedFlushOptions.keepalive
					|| options.keepalive,
			};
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
			if (Object.keys(local).length === 0
				&& !this.pendingExplicitOverwrite)
			{
				// Nothing to upload; an empty bundle is not a
				// save and the server rejects it. Over a known
				// meaningful account save that is a blocked
				// wipe, and the player is told so.
				if (this.knownMeaningfulServer())
				{
					this.blockedWipeWarning();
				}
				return;
			}
			const meta = this.readMeta();
			if (!this.pendingExplicitOverwrite
				&& meta.userId === this.identity!.userId
				&& meta.hash === hashEntries(local)
				&& meta.revision === this.knownRevision)
			{
				this.setSynced(this.identity!.username, this.knownRevision);
				return;
			}
			await this.upload(local, this.knownRevision, {
				explicitOverwrite: this.pendingExplicitOverwrite,
				keepalive: options.keepalive === true,
			});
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
				const queued = this.queuedFlushOptions;
				this.queuedFlushOptions = {};
				if (queued.keepalive === true
					|| queued.explicitOverwrite === true)
				{
					// Unload/import cannot wait out a debounce.
					void this.flush(queued);
				}
				else
				{
					this.scheduleFlush();
				}
			}
		}
	}

	/**
	 * Flush pending changes for page unload (pagehide /
	 * beforeunload / visibility-hidden) and before quit-to-home
	 * navigation: immediate, keepalive, debounce bypassed, so
	 * save-&-quit changes inside the debounce window survive.
	 * Never throws; the wipe guard still applies.
	 */
	async flushOnUnload(): Promise<void>
	{
		await this.flush({ keepalive: true });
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
			this.pendingExplicitOverwrite = false;
			this.applyAccount(account, pending.accountEntries, "conflict");
			return true;
		}
		const local = this.currentEntries();
		if (Object.keys(local).length === 0)
		{
			return false;
		}
		this.knownRevision = pending.conflict.accountRevision;
		// The player's explicit conflict choice is one of the
		// only two paths allowed to overwrite a meaningful
		// account save with a non-meaningful bundle.
		const uploaded = await this.upload(
			local, pending.conflict.accountRevision,
			{ explicitOverwrite: true });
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
		this.pendingExplicitOverwrite = false;
		this.knownServerMeaningful = false;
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
		this.pendingExplicitOverwrite = false;
		this.knownServerMeaningful = false;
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
				lastSyncedMeaningful:
					typeof parsed.lastSyncedMeaningful === "boolean"
						? parsed.lastSyncedMeaningful : null,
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
		this.pendingExplicitOverwrite = false;
		this.knownServerMeaningful = false;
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
		// Account copy wins; local UI preferences (and settings,
		// when the account bundle has none) fill gaps instead of
		// being erased by a silent download. Town/character/NPC
		// entries are never gap-filled from a discarded local.
		const merged: SaveEntries = {};
		for (const [key, value] of Object.entries(this.currentEntries()))
		{
			if ((key.startsWith("rpg:ui:") || key === "rpg:settings")
				&& (entries === null || !(key in entries)))
			{
				merged[key] = value;
			}
		}
		Object.assign(merged, entries ?? {});
		const meaningful = entries !== null && isMeaningfulSave(entries);
		this.knownServerMeaningful = meaningful;
		this.pendingExplicitOverwrite = false;
		this.enterAccountMode(merged);
		const meta = this.readMeta();
		this.writeMeta({
			userId: account.userId,
			username: account.username,
			revision: account.revision,
			hash: Object.keys(merged).length === 0
				? null : hashEntries(merged),
			lastSyncedAt: this.now().toISOString(),
			localUpdatedAt: meta.localUpdatedAt,
			lastSyncedMeaningful: meaningful,
		});
		this.rememberMeaningfulBackup(merged, account.revision);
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
	 * The wipe guard lives here so every path (start,
	 * autosync, flush, unload) is covered: a non-meaningful
	 * bundle never overwrites a known meaningful account save
	 * without explicitOverwrite (conflict choice "local" or a
	 * confirmed import only), and a settings-only bundle is
	 * never uploaded to an account with no save yet. Blocked
	 * uploads warn and keep local/memory untouched.
	 * On 409 the conflict flow takes over - unless one side is
	 * non-meaningful, which reconciles silently exactly like
	 * start() (download the meaningful account save, or retry
	 * the meaningful local save over a wiped account bundle),
	 * or the account bundle turns out identical, which just
	 * adopts its revision. Every other failure keeps local +
	 * pending.
	 */
	private async upload(
		local: SaveEntries,
		revision: number,
		options: FlushOptions & { isRetry?: boolean } = {},
	): Promise<boolean>
	{
		if (this.identity === null)
		{
			return false;
		}
		if (Object.keys(local).length === 0)
		{
			// An empty bundle is not a save; the server
			// rejects it and it must never act as a wipe.
			if (this.knownMeaningfulServer())
			{
				this.blockedWipeWarning();
			}
			return false;
		}
		if (!isMeaningfulSave(local)
			&& options.explicitOverwrite !== true)
		{
			if (this.knownMeaningfulServer())
			{
				this.blockedWipeWarning();
				return false;
			}
			if (revision === 0)
			{
				// No junk settings-only save for a fresh
				// account; settings ride along later.
				this.setStatus("synced",
					`Logged in as ${this.identity.username}. `
					+ "Your save will sync once you have a town "
					+ "or character.",
					this.identity.username, 0);
				return false;
			}
			// Server already holds a non-meaningful bundle:
			// updating its settings is harmless.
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
				// Server-side fresh-overwrite guard: only an
				// explicit player choice may replace a
				// meaningful account save with a fresh bundle.
				AllowReplaceWithFresh: options.explicitOverwrite === true,
			}, options.keepalive === true);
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
			const meaningful = isMeaningfulSave(local);
			this.knownServerMeaningful = meaningful;
			this.pendingExplicitOverwrite = false;
			this.writeMeta({
				userId: body.userId,
				username: body.username,
				revision: body.revision,
				hash: sentHash,
				lastSyncedAt: this.now().toISOString(),
				localUpdatedAt: meta.localUpdatedAt,
				lastSyncedMeaningful: meaningful,
			});
			// Backup keeps the last meaningful bundle even
			// when this upload was an explicit non-meaningful
			// overwrite: rememberMeaningfulBackup ignores
			// non-meaningful bundles.
			this.rememberMeaningfulBackup(local, body.revision);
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
				const meaningful = isMeaningfulSave(local);
				this.knownServerMeaningful = meaningful;
				this.pendingExplicitOverwrite = false;
				this.writeMeta({
					userId: account.userId,
					username: account.username,
					revision: account.revision,
					hash: sentHash,
					lastSyncedAt: this.now().toISOString(),
					localUpdatedAt: meta.localUpdatedAt,
					lastSyncedMeaningful: meaningful,
				});
				this.rememberMeaningfulBackup(local, account.revision);
				this.enterAccountMode(local);
				this.setSynced(account.username, account.revision);
				return true;
			}
			const accountMeaningful = accountEntries !== null
				&& isMeaningfulSave(accountEntries);
			if (options.explicitOverwrite !== true
				&& !isMeaningfulSave(local) && accountMeaningful)
			{
				// Another device created/restored the real
				// save while this side went non-meaningful:
				// download it, never offer the wipe as a
				// conflict choice.
				this.applyAccount(account, accountEntries, "conflict");
				return false;
			}
			if (options.isRetry !== true
				&& isMeaningfulSave(local) && !accountMeaningful)
			{
				// Account bundle was wiped to settings/none
				// under us: retry the meaningful local save
				// at the current revision (recovery).
				return this.upload(local, account.revision, {
					...options,
					isRetry: true,
				});
			}
			if (options.explicitOverwrite !== true
				&& !isMeaningfulSave(local) && !accountMeaningful
				&& accountEntries !== null)
			{
				// Settings against settings: take the
				// account copy, no conflict over preferences.
				this.applyAccount(account, accountEntries, "conflict");
				return false;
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
		body?: { SaveJson: string; Revision: number; AllowReplaceWithFresh?: boolean },
		keepalive = false,
	): Promise<RequestResult>
	{
		const init: RequestInit = {
			method,
			headers: {
				Authorization: `Bearer ${apiKey}`,
				...(body === undefined
					? {}
					: { "Content-Type": "application/json" }),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			...(keepalive ? { keepalive: true } : {}),
		};
		let response: Response;
		try
		{
			response = await this.fetchFn(
				`${this.apiBase}/v1/rpg-save`, init);
		}
		catch (error)
		{
			if (!keepalive)
			{
				throw error;
			}
			// Browsers reject keepalive bodies over ~64 KiB.
			// A plain fetch may still land (bfcache, quit
			// navigation we await), and the backup snapshot
			// already holds the bundle either way.
			response = await this.fetchFn(`${this.apiBase}/v1/rpg-save`, {
				...init,
				keepalive: false,
			});
		}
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
		readNarratorCache: () => target().readNarratorCache(),
		writeNarratorCache: (json) =>
			changed(target().writeNarratorCache(json)),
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
