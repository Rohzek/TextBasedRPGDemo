import { RPGGame } from "./RPGGame.js";
import {
	LocalStorageSaveStorage,
	Storage,
} from "./util/savegame/SaveStorage.js";
import {
	TerminalIO,
	buildSaveBundle,
	parseLaunchParams,
	parseSaveBundle,
	shareLinkForSeed,
} from "./ui/TerminalIO.js";
import { setSyncStatus, showSyncConflict, syncActionsSlot } from "./ui/SyncUI.js";
import { initPwaChrome } from "./ui/PwaUI.js";
import { isStandalone, nativeInvoke } from "./util/Standalone.js";
import type { SyncStatusTone } from "./ui/SyncUI.js";
import {
	AccountSync,
	conflictScaleWarning,
	isMeaningfulSave,
	wrapSaveStorage,
} from "./sync/index.js";
import type { SaveSummary, SyncConflict, SyncState } from "./sync/index.js";

/**
 * Browser entry point. Wires the terminal front end and localStorage
 * saves into the engine, reads ?seed= / ?combat-test from the URL, and
 * owns the toolbar (seed share link, save export/import, account-sync status/conflict) so none of
 * that browser chrome leaks into the game code.
 *
 * No ?seed= means an unseeded run, exactly like the downloadable app
 * without --seed; the seed display and copy-link button only appear
 * when a seed was actually given.
 */

async function start(): Promise<void> {
	const { seed, combatTest } = parseLaunchParams(window.location.search);

	let gameStarted = false;
	let refreshSyncActions: (() => void) | null = null;
	const sync = new AccountSync({
		backing: window.localStorage,
		onStatus: (status) => {
			setSyncStatus(status.message, toneFor(status.state));
			refreshSyncActions?.();
		},
		onConflict: async (conflict) => {
			const choice = await showSyncConflict(conflictOptions(conflict));
			// Dismissed (Esc/backdrop) chooses nothing: the
			// conflict stays pending, both saves intact, and
			// the title screen offers to re-open the choice.
			return choice === "dismissed"
				? undefined
				: choice === "mine" ? "local" : "account";
		},
		onAccountSaveApplied: () => {
			if (gameStarted) window.location.reload();
		},
	});
	Storage.current = wrapSaveStorage(new LocalStorageSaveStorage(), sync);
	const io = new TerminalIO();
	RPGGame.setIO(io);

	initPwaChrome();
	refreshSyncActions = wireToolbar(seed, sync);
	// Unload flush: a save-&-quit (or any change) inside the
	// autosync debounce must not die with the page. Keepalive
	// PUT + local backup snapshot; the wipe guard still
	// applies, and guest play needs none of this (localStorage
	// already persists).
	window.addEventListener("pagehide", () => {
		void sync.flushOnUnload();
	});
	window.addEventListener("beforeunload", () => {
		void sync.flushOnUnload();
	});
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") {
			void sync.flushOnUnload();
		}
	});
	window.addEventListener("storage", (event) => {
		if (event.key === "rohzek.apiKey" || event.key === "rohzek.username") {
			void sync.refreshAuth();
		}
	});
	await sync.start();
	gameStarted = true;

	const played = await RPGGame.main({
		seed: seed ?? undefined,
		combatTest,
	});
	if (played)
	{
		// Quitting at the main menu leaves the game: back to the
		// site home page (this page lives at /rpg/). The farewell
		// pause already let "Thanks for playing!" be read.
		// Flush first and await it: save-&-quit dungeon changes
		// inside the autosync debounce must reach the account
		// (or at least the local backup snapshot) before the
		// in-memory account save is navigated away from.
		await sync.flushOnUnload();
		// Standalone has no site home to return to; stay put.
		if (!isStandalone())
		{
			window.location.assign("../");
		}
	}
}

function toneFor(state: SyncState): SyncStatusTone {
	switch (state) {
		case "syncing": case "pending": return "syncing";
		case "synced": return "ok";
		case "guest": return "guest";
		case "conflict": return "conflict";
		case "offline": case "unavailable": case "error": return "error";
		default: return "idle";
	}
}

function summaryDetail(label: string, s: SaveSummary | null): string {
	if (s === null) return `${label}: no save yet`;
	if (!s.meaningful) {
		return `${label}: no town or character `
			+ `(settings/preferences only, ${s.entryCount} `
			+ `${s.entryCount === 1 ? "entry" : "entries"})`;
	}
	const characters = s.characters.map((c) =>
		`${c.name}${c.level === null ? "" : ` (level ${c.level})`}`);
	const bits = [s.townName,
		characters.length > 0 ? characters.join(", ") : null,
		s.runCount > 0
			? `${s.runCount} dungeon ${s.runCount === 1 ? "run" : "runs"}`
			: null,
		s.updatedAt === null ? null : `updated ${s.updatedAt}`]
		.filter((b): b is string => b !== null && b !== "");
	return `${label}: ${bits.length > 0 ? bits.join(", ") : "save present"}`;
}

function conflictOptions(conflict: SyncConflict) {
	const warning = conflictScaleWarning(conflict.local, conflict.account);
	const warn = warning === null ? "" : ` ${warning}`;
	// Focus the substantial side so Enter cannot erase it.
	const accountBigger = conflict.account !== null
		&& conflict.account.meaningful
		&& ((conflict.account.characterLevel ?? 0)
				> (conflict.local.characterLevel ?? 0)
			|| conflict.account.characters.length
				> conflict.local.characters.length
			|| !conflict.local.meaningful);
	if (conflict.kind === "account-switch") {
		return {
			message: `This browser's save belongs to a different account. `
				+ `Upload it to ${conflict.username}'s account, or start fresh here?${warn}`,
			mineDetail: summaryDetail("This browser", conflict.local),
			accountDetail: summaryDetail("Your account", conflict.account),
			mineLabel: `Upload to ${conflict.username}`,
			accountLabel: conflict.account === null
				? "Start fresh (clear this browser's save)" : "Use my account save",
			focusAccount: accountBigger,
		};
	}
	return {
		message: "This browser's save and your account save are different. "
			+ `Which do you want to keep? Keeping one replaces the other.${warn}`,
		mineDetail: summaryDetail("This browser", conflict.local),
		accountDetail: summaryDetail("Your account", conflict.account),
		mineLabel: "Keep this browser's save",
		accountLabel: "Use my account save",
		focusAccount: accountBigger,
	};
}

function wireToolbar(seed: string | null, sync: AccountSync): () => void {
	const status = element("toolbar-status");
	const say = (message: string): void => {
		status.textContent = message;
	};

	if (seed !== null) {
		element("seed-value").textContent = seed;
		element("seed-display").hidden = false;
		const copyButton = element("copy-seed-link") as HTMLButtonElement;
		copyButton.hidden = false;
		copyButton.addEventListener("click", () => {
			const link = shareLinkForSeed(window.location.href, seed);
			void copyText(link).then((copied) => {
				say(
					copied
						? "Seed link copied: anyone opening it gets this same run."
						: `Copy this seed link: ${link}`,
				);
			});
		});
	}

	element("export-saves").addEventListener("click", () => {
		void exportSaves(sync, say);
	});

	// Title-screen recovery/conflict affordances, shown only
	// when relevant so the toolbar stays uncluttered: export
	// the local backup snapshot of the last meaningful synced
	// save, and re-open a dismissed save-conflict choice.
	const actionsSlot = syncActionsSlot();
	const backupButton = document.createElement("button");
	backupButton.type = "button";
	backupButton.className = "toolbar-button";
	backupButton.textContent = "Export backup";
	backupButton.hidden = true;
	const conflictButton = document.createElement("button");
	conflictButton.type = "button";
	conflictButton.className = "toolbar-button";
	conflictButton.textContent = "Resolve save conflict";
	conflictButton.hidden = true;
	if (actionsSlot !== null) {
		actionsSlot.append(backupButton, conflictButton);
	}
	const refreshSyncActions = (): void => {
		const backup = sync.getBackupSnapshot();
		backupButton.hidden = backup === null;
		if (backup !== null) {
			const what = [backup.summary.townName,
				backup.summary.characterName]
				.filter((b): b is string => b !== null).join(", ");
			backupButton.title = "Download the local backup of your "
				+ `last synced save${what === "" ? "" : ` (${what})`}`
				+ `${backup.savedAt === null ? "" : `, kept ${backup.savedAt}`}`
				+ ". Import it to recover that save.";
		}
		conflictButton.hidden = sync.pendingConflictInfo === null;
	};
	backupButton.addEventListener("click", () => {
		const backup = sync.getBackupSnapshot();
		if (backup === null) {
			refreshSyncActions();
			say("No local backup snapshot is kept on this browser yet.");
			return;
		}
		void downloadBundle(backup.entries, "coin-grave-dungeon-backup.json")
			.then((saved) => say(saved
				? "Local backup exported. Import that file to recover "
					+ "the last synced save kept on this browser."
				: "Export cancelled; nothing was written."));
	});
	conflictButton.addEventListener("click", () => {
		const pending = sync.pendingConflictInfo;
		if (pending === null) {
			refreshSyncActions();
			return;
		}
		void showSyncConflict(conflictOptions(pending))
			.then(async (choice) => {
				if (choice === "dismissed") {
					say("Save conflict left undecided; both saves "
						+ "are intact and sync stays paused.");
					return;
				}
				await sync.resolveConflict(
					choice === "mine" ? "local" : "account");
				refreshSyncActions();
			});
	});
	refreshSyncActions();

	async function exportSaves(
		sync: AccountSync,
		say: (message: string) => void,
	): Promise<void> {
		// Logged in: export pulls the current server bundle.
		// Guest: the local save, unchanged.
		const { entries, source } = await sync.exportEntries();
		if (Object.keys(entries).length === 0) {
			say("No saves yet; play a little first, then export.");
			return;
		}
		const saved = await downloadBundle(entries,
			"coin-grave-dungeon-saves.json");
		if (!saved) {
			say("Export cancelled; nothing was written.");
			return;
		}
		say(source === "server"
			? "Account save exported from the server. Import that file anywhere to pick up where you left off."
			: source === "memory"
				? "Exported the save in memory (server unreachable just now)."
				: "Saves exported. Import that file in another browser to pick up where you left off.");
	}

	const fileInput = element("import-file") as HTMLInputElement;
	element("import-saves").addEventListener("click", () => {
		const invoke = nativeInvoke();
		if (invoke === null) {
			fileInput.click();
			return;
		}
		// Standalone: native file picker, same save JSON format.
		void invoke("open_file_dialog")
			.then((json) => {
				if (typeof json === "string" && json !== "") {
					return importJson(json);
				}
				say("Import cancelled; your current saves are untouched.");
			})
			.catch((error: unknown) => {
				say(error instanceof Error ? error.message
					: "That file could not be imported as saves.");
			});
	});
	fileInput.addEventListener("change", () => {
		const file = fileInput.files?.[0];
		fileInput.value = "";
		if (file === undefined) {
			return;
		}
		void file
			.text()
			.then((json) => importJson(json))
			.catch((error: unknown) => {
				say(
					error instanceof Error
						? error.message
						: "That file could not be imported as saves.",
				);
			});
	});

	async function importJson(json: string): Promise<void> {
		try {
				const entries = parseSaveBundle(json);
				const count = Object.keys(entries).length;
				const meaningful = isMeaningfulSave(entries);
				const confirmed = window.confirm(
					`Import ${count} save ${count === 1 ? "entry" : "entries"}? ` +
						"This replaces every save currently in this browser" +
						(sync.isAccountMode()
							? " and your account save" : "") +
						", and the game will reload." +
						(meaningful ? ""
							: "\n\nWARNING: this file has no town or "
								+ "character (settings/preferences only). "
								+ "Importing it will erase the current "
								+ "town and characters."),
				);
				if (!confirmed) {
					say("Import cancelled; your current saves are untouched.");
					return;
				}
				// Confirmation above already happened. Logged
				// in: import replaces the synced save - upload
				// a new revision (conflict-safe via the sync
				// dialog), local storage stays cleared, and
				// only reload once the server has it (memory
				// would die on reload). Guest: local, reload.
				// The confirm above is the explicit choice
				// that may overwrite a meaningful account
				// save even with a non-meaningful file.
				sync.replaceEntries(entries, { explicitOverwrite: true });
				if (sync.isAccountMode()) {
					await sync.flush({ explicitOverwrite: true });
					if (sync.getStatus().state !== "synced") {
						say("Import is waiting to sync to your account; "
							+ "it will upload when the connection/conflict "
							+ "clears. Local storage stays cleared.");
						return;
					}
				}
				window.location.reload();
		} catch (error) {
			say(
				error instanceof Error
					? error.message
					: "That file could not be imported as saves.",
			);
		}
	}
	return refreshSyncActions;
}

/**
 * Export a save bundle. Web: browser download. Standalone: the
 * native save picker (Tauri WebView silently ignores anchor
 * downloads, which made Export do nothing there). Same JSON
 * bundle format either way, so files move freely between them.
 */
async function downloadBundle(
	entries: Record<string, string>,
	filename: string,
): Promise<boolean> {
	const invoke = nativeInvoke();
	if (invoke !== null)
	{
		try
		{
			const saved = await invoke("save_file_dialog", {
				defaultName: filename,
				contents: buildSaveBundle(entries),
			});
			return saved === true;
		}
		catch (error)
		{
			console.error("native save dialog failed", error);
			return false;
		}
	}
	const blob = new Blob([buildSaveBundle(entries)], {
		type: "application/json",
	});
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	URL.revokeObjectURL(url);
	return true;
}

async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}

function element(id: string): HTMLElement {
	const found = document.getElementById(id);
	if (found === null) {
		throw new Error(`main: index.html is missing #${id}`);
	}
	return found;
}

void start().catch((error: unknown) => {
	// Last resort: say what happened in the terminal instead of a
	// silently blank page.
	const terminal = document.getElementById("terminal");
	const message =
		error instanceof Error ? error.message : "Something went wrong starting the game.";
	if (terminal !== null) {
		const line = document.createElement("div");
		line.className = "line style-warning";
		line.textContent = `The game could not start: ${message}`;
		terminal.appendChild(line);
	}
	console.error(error);
});
