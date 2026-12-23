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
import { setSyncStatus, showSyncConflict } from "./ui/SyncUI.js";
import { initPwaChrome } from "./ui/PwaUI.js";
import type { SyncStatusTone } from "./ui/SyncUI.js";
import { AccountSync, wrapSaveStorage } from "./sync/index.js";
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
	const sync = new AccountSync({
		backing: window.localStorage,
		onStatus: (status) => setSyncStatus(status.message, toneFor(status.state)),
		onConflict: async (conflict) => {
			const choice = await showSyncConflict(conflictOptions(conflict));
			return choice === "mine" ? "local" : "account";
		},
		onAccountSaveApplied: () => {
			if (gameStarted) window.location.reload();
		},
	});
	Storage.current = wrapSaveStorage(new LocalStorageSaveStorage(), sync);
	const io = new TerminalIO();
	RPGGame.setIO(io);

	initPwaChrome();
	wireToolbar(seed, sync);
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
		window.location.assign("../");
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
	const bits = [s.townName, s.characterName === null ? null
		: `${s.characterName}${s.characterLevel === null ? "" : ` (level ${s.characterLevel})`}`,
		s.updatedAt === null ? null : `updated ${s.updatedAt}`]
		.filter((b): b is string => b !== null && b !== "");
	return `${label}: ${bits.length > 0 ? bits.join(", ") : "save present"}`;
}

function conflictOptions(conflict: SyncConflict) {
	if (conflict.kind === "account-switch") {
		return {
			message: `This browser's save belongs to a different account. `
				+ `Upload it to ${conflict.username}'s account, or start fresh here?`,
			mineDetail: summaryDetail("This browser", conflict.local),
			accountDetail: summaryDetail("Your account", conflict.account),
			mineLabel: `Upload to ${conflict.username}`,
			accountLabel: conflict.account === null
				? "Start fresh (clear this browser's save)" : "Use my account save",
		};
	}
	return {
		message: "This browser's save and your account save are different. Which do you want to keep?",
		mineDetail: summaryDetail("This browser", conflict.local),
		accountDetail: summaryDetail("Your account", conflict.account),
		mineLabel: "Keep this browser's save",
		accountLabel: "Use my account save",
	};
}

function wireToolbar(seed: string | null, sync: AccountSync): void {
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
		const blob = new Blob([buildSaveBundle(entries)], {
			type: "application/json",
		});
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = "text-based-rpg-saves.json";
		anchor.click();
		URL.revokeObjectURL(url);
		say(source === "server"
			? "Account save exported from the server. Import that file anywhere to pick up where you left off."
			: source === "memory"
				? "Exported the save in memory (server unreachable just now)."
				: "Saves exported. Import that file in another browser to pick up where you left off.");
	}

	const fileInput = element("import-file") as HTMLInputElement;
	element("import-saves").addEventListener("click", () => fileInput.click());
	fileInput.addEventListener("change", () => {
		const file = fileInput.files?.[0];
		fileInput.value = "";
		if (file === undefined) {
			return;
		}
		void file
			.text()
			.then(async (json) => {
				const entries = parseSaveBundle(json);
				const count = Object.keys(entries).length;
				const confirmed = window.confirm(
					`Import ${count} save ${count === 1 ? "entry" : "entries"}? ` +
						"This replaces every save currently in this browser, " +
						"and the game will reload.",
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
				sync.replaceEntries(entries);
				if (sync.isAccountMode()) {
					await sync.flush();
					if (sync.getStatus().state !== "synced") {
						say("Import is waiting to sync to your account; "
							+ "it will upload when the connection/conflict "
							+ "clears. Local storage stays cleared.");
						return;
					}
				}
				window.location.reload();
			})
			.catch((error: unknown) => {
				say(
					error instanceof Error
						? error.message
						: "That file could not be imported as saves.",
				);
			});
	});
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
