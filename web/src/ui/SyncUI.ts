/**
 * Account-sync UI hooks (toolbar status + save-conflict dialog).
 *
 * This module is deliberately engine- and transport-free: the sync
 * worker owns *when* to sync and what the two save copies contain, and
 * calls in here only to show status and to ask the player which copy
 * wins. Nothing here touches localStorage, the network, or game state.
 *
 * DOM contract (index.html): a #sync-area span in the toolbar holding
 * #sync-status (text) and #sync-actions (a slot the sync worker may
 * put its own button(s) into, e.g. "Sync now" / "Sign in"). Export /
 * Import save buttons live beside it and are untouched by this module.
 * If #sync-status is missing (older cached index.html), the status
 * setter creates the area in #toolbar, or no-ops if there is no
 * toolbar either -- status text must never break the game.
 *
 * API for the sync worker:
 *
 *   import { setSyncStatus, showSyncConflict, syncActionsSlot }
 *       from "./ui/SyncUI.js";            // (path from src/)
 *
 *   setSyncStatus("Syncing...");                       // tone: idle
 *   setSyncStatus("Synced 12:03", "ok");
 *   setSyncStatus("Sync failed; will retry", "error");
 *   setSyncStatus(null);                               // clear/hide
 *
 *   const choice = await showSyncConflict({
 *       message: "This browser and your account both changed...",
 *       mineDetail: "This browser: Meadowhelm, level 3, saved 12:01",
 *       accountDetail: "Account: Meadowhelm, level 2, saved 11:40",
 *   });
 *   // choice: "mine" (Keep mine) | "account" (Use account)
 *   // Esc / dismissing the dialog resolves "mine": keeping the local
 *   // copy is the non-destructive default, never silently overwrite.
 *
 *   syncActionsSlot()?.appendChild(mySyncButton);      // optional
 */

export type SyncStatusTone = "idle" | "syncing" | "ok" | "error" | "conflict";

export type SyncConflictChoice = "mine" | "account";

export interface SyncConflictOptions {
	/** Dialog heading. Default: "Save conflict". */
	title?: string;
	/** What happened, in player words. A sensible default is used. */
	message?: string;
	/** One-line summary of the local ("mine") copy, shown on its card. */
	mineDetail?: string;
	/** One-line summary of the account copy, shown on its card. */
	accountDetail?: string;
	/** Button label for keeping the local copy. Default "Keep mine". */
	mineLabel?: string;
	/** Button label for taking the account copy. Default "Use account". */
	accountLabel?: string;
}

const DEFAULT_MESSAGE =
	"Your saves in this browser and the saves on your account have " +
	"both changed since the last sync. Choose which copy to keep; " +
	"the other copy will be replaced.";

/** The toolbar slot the sync worker may add its own button(s) to. */
export function syncActionsSlot(): HTMLElement | null {
	ensureSyncArea();
	return document.getElementById("sync-actions");
}

/**
 * Show (or, with null/empty text, clear) the sync status in the
 * toolbar. Tone only changes color; the text is the message.
 */
export function setSyncStatus(
	text: string | null,
	tone: SyncStatusTone = "idle",
): void {
	ensureSyncArea();
	const status = document.getElementById("sync-status");
	if (status === null) {
		return;
	}
	const trimmed = text?.trim() ?? "";
	status.textContent = trimmed;
	status.dataset.tone = tone;
	status.hidden = trimmed === "";
}

/** Current status text ("" when cleared); mainly for tests/debugging. */
export function getSyncStatus(): string {
	return document.getElementById("sync-status")?.textContent ?? "";
}

/** Create #sync-area in the toolbar if index.html predates it. */
function ensureSyncArea(): void {
	if (document.getElementById("sync-status") !== null) {
		return;
	}
	const toolbar = document.getElementById("toolbar");
	if (toolbar === null) {
		return;
	}
	const area = document.createElement("span");
	area.id = "sync-area";
	const status = document.createElement("span");
	status.id = "sync-status";
	status.setAttribute("role", "status");
	status.setAttribute("aria-live", "polite");
	status.hidden = true;
	const actions = document.createElement("span");
	actions.id = "sync-actions";
	area.append(status, actions);
	// Before the export/import buttons if they exist, else at the end.
	const exportButton = document.getElementById("export-saves");
	if (exportButton !== null && exportButton.parentElement === toolbar) {
		toolbar.insertBefore(area, exportButton);
	} else {
		toolbar.appendChild(area);
	}
}

/**
 * Ask which save copy wins. Resolves "mine" or "account" exactly
 * once; Esc/backdrop dismissal resolves "mine" (see module doc).
 * Only one conflict dialog at a time: a second call while one is open
 * returns the same pending promise rather than stacking dialogs.
 */
let pendingConflict: Promise<SyncConflictChoice> | null = null;

export function showSyncConflict(
	options: SyncConflictOptions = {},
): Promise<SyncConflictChoice> {
	if (pendingConflict !== null) {
		return pendingConflict;
	}
	pendingConflict = openConflictDialog(options).finally(() => {
		pendingConflict = null;
	});
	return pendingConflict;
}

function openConflictDialog(
	options: SyncConflictOptions,
): Promise<SyncConflictChoice> {
	return new Promise<SyncConflictChoice>((resolve) => {
		const previouslyFocused =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;

		const dialog = document.createElement("dialog");
		dialog.className = "sync-conflict-dialog";
		dialog.setAttribute("aria-labelledby", "sync-conflict-title");
		dialog.setAttribute("aria-describedby", "sync-conflict-message");

		const heading = document.createElement("h2");
		heading.id = "sync-conflict-title";
		heading.textContent = options.title ?? "Save conflict";

		const message = document.createElement("p");
		message.id = "sync-conflict-message";
		message.textContent = options.message ?? DEFAULT_MESSAGE;

		const cards = document.createElement("div");
		cards.className = "sync-conflict-cards";
		cards.append(
			conflictCard("This browser", options.mineDetail),
			conflictCard("Your account", options.accountDetail),
		);

		const buttons = document.createElement("div");
		buttons.className = "sync-conflict-buttons";
		const keepMine = document.createElement("button");
		keepMine.type = "button";
		keepMine.className = "sync-conflict-button sync-conflict-keep";
		keepMine.textContent = options.mineLabel ?? "Keep mine";
		const useAccount = document.createElement("button");
		useAccount.type = "button";
		useAccount.className = "sync-conflict-button sync-conflict-use";
		useAccount.textContent = options.accountLabel ?? "Use account";
		buttons.append(keepMine, useAccount);

		dialog.append(heading, message, cards, buttons);
		document.body.appendChild(dialog);

		let settled = false;
		const finish = (choice: SyncConflictChoice): void => {
			if (settled) {
				return;
			}
			settled = true;
			if (dialog.open) {
				dialog.close();
			}
			dialog.remove();
			previouslyFocused?.focus({ preventScroll: true });
			resolve(choice);
		};

		keepMine.addEventListener("click", () => finish("mine"));
		useAccount.addEventListener("click", () => finish("account"));
		// Esc: non-destructive default, documented above.
		dialog.addEventListener("cancel", (event) => {
			event.preventDefault();
			finish("mine");
		});
		// Backdrop click (target is the dialog itself): same default.
		dialog.addEventListener("click", (event) => {
			if (event.target === dialog) {
				finish("mine");
			}
		});

		if (typeof dialog.showModal === "function") {
			dialog.showModal();
		} else {
			dialog.setAttribute("open", "");
		}
		// Focus the non-destructive choice first.
		keepMine.focus({ preventScroll: true });
	});
}

function conflictCard(label: string, detail: string | undefined): HTMLElement {
	const card = document.createElement("div");
	card.className = "sync-conflict-card";
	const heading = document.createElement("div");
	heading.className = "sync-conflict-card-label";
	heading.textContent = label;
	card.appendChild(heading);
	if (detail !== undefined && detail.trim() !== "") {
		const body = document.createElement("div");
		body.className = "sync-conflict-card-detail";
		body.textContent = detail;
		card.appendChild(body);
	}
	return card;
}
