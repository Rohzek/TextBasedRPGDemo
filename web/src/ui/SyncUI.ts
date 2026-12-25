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
 * put its own button(s) into, e.g. "Sync now" / "Sign in"), plus a
 * #sync-error-dot span. Export / Import save buttons live beside it.
 *
 * Cleaner in-game chrome (Erika's call): the sync text/actions and
 * export/import show only at the main menu/title
 * (body[data-screen="title"], owned by TerminalIO). In game the
 * sync still runs in the background and the conflict dialog still
 * appears when needed; the only in-game trace is a tiny dot, shown
 * only while the latest status is a failure (error/conflict tone),
 * with the full message in its tooltip/aria-label. Returning to
 * the title reveals the full status text again. Guests at the
 * title instead see a red prompt to make an account (linking the
 * site's clean relative /signup and /login routes); logged-in
 * players see their synced status. Neither shows in game.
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
 *   //         | "dismissed" (Esc/backdrop: chooses NOTHING -
 *   //         sync stays paused with the conflict pending,
 *   //         because either copy overwriting the other is
 *   //         destructive and must be an explicit click)
 *
 *   syncActionsSlot()?.appendChild(mySyncButton);      // optional
 */

import { isStandalone } from "../util/Standalone.js";

export type SyncStatusTone = "idle" | "syncing" | "ok" | "error" | "conflict" | "guest";

export type SyncConflictChoice = "mine" | "account" | "dismissed";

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
	/**
	 * Focus "Use account" first instead of "Keep mine" - set
	 * when the account save is plainly the substantial one, so
	 * an Enter keypress cannot erase it with a fresh save.
	 */
	focusAccount?: boolean;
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
let lastSyncText = "";
let lastSyncTone: SyncStatusTone = "idle";

/**
 * Pure visibility rule (unit-tested): full sync chrome only at the
 * title; in game, only the tiny failure dot. Default chosen with
 * Erika's request: error/conflict tones count as failure, every
 * other state (syncing/ok/idle) shows nothing in game.
 */
export function syncVisibility(
	screen: string | null | undefined,
	text: string,
	tone: SyncStatusTone,
): { areaHidden: boolean; dotHidden: boolean } {
	const inGame = screen === "game";
	const failure = text.trim() !== "" && (tone === "error" || tone === "conflict");
	return {
		areaHidden: inGame,
		dotHidden: !(inGame && failure),
	};
}

/**
 * True for the account-sync guest status. main.ts currently maps
 * the engine's "guest" state to the idle tone, so the message is
 * the signal; a future explicit "guest" tone also counts.
 */
export function isGuestSyncStatus(text: string, tone: SyncStatusTone): boolean {
	return tone === "guest" ||
		/^playing locally\. log in on rohzek\.com/i.test(text.trim());
}

/** Guest prompt shown (title only) instead of the raw guest status. */
export const GUEST_SYNC_PROMPT =
	"Make an account to sync your save to the server";

export function setSyncStatus(
	text: string | null,
	tone: SyncStatusTone = "idle",
): void {
	ensureSyncArea();
	// Standalone (0.7.1): no account, no server, no banner. The
	// "make an account to sync" prompt is web-only; export/import
	// files are how saves move there.
	if (isStandalone() && isGuestSyncStatus(text?.trim() ?? "", tone)) {
		lastSyncText = "";
		lastSyncTone = "idle";
		const status = document.getElementById("sync-status");
		if (status !== null) {
			status.hidden = true;
			status.textContent = "";
		}
		refreshSyncVisibility();
		return;
	}
	lastSyncText = text?.trim() ?? "";
	const guest = lastSyncText !== "" && isGuestSyncStatus(lastSyncText, tone);
	lastSyncTone = guest ? "guest" : tone;
	const status = document.getElementById("sync-status");
	if (status !== null) {
		status.dataset.tone = lastSyncTone;
		status.hidden = lastSyncText === "";
		if (guest) {
			// Red prompt + clean relative site routes. The sync
			// area itself is title-only, so this never shows in game.
			status.textContent = "";
			const prompt = document.createElement("span");
			prompt.textContent = `${GUEST_SYNC_PROMPT} — `;
			const signup = document.createElement("a");
			signup.href = "/signup";
			signup.textContent = "sign up";
			const or = document.createElement("span");
			or.textContent = " or ";
			const login = document.createElement("a");
			login.href = "/login";
			login.textContent = "log in";
			const period = document.createElement("span");
			period.textContent = ".";
			status.append(prompt, signup, or, login, period);
		} else {
			status.textContent = lastSyncText;
		}
	}
	refreshSyncVisibility();
}

/**
 * Re-apply title-vs-game visibility after TerminalIO changes
 * body[data-screen]. Sync itself is untouched; this only shows or
 * hides chrome, and never suppresses the conflict dialog.
 */
export function refreshSyncVisibility(): void {
	ensureSyncArea();
	const { areaHidden, dotHidden } = syncVisibility(
		document.body?.dataset.screen,
		lastSyncText,
		lastSyncTone,
	);
	const area = document.getElementById("sync-area");
	if (area !== null) {
		area.hidden = areaHidden;
	}
	const dot = document.getElementById("sync-error-dot");
	if (dot !== null) {
		dot.hidden = dotHidden;
		dot.dataset.tone = lastSyncTone;
		dot.title = dotHidden ? "" : `Save sync problem: ${lastSyncText}`;
		dot.setAttribute(
			"aria-label",
			dotHidden ? "" : `Save sync problem: ${lastSyncText}`,
		);
	}
}

/** Current status text ("" when cleared); mainly for tests/debugging. */
export function getSyncStatus(): string {
	return document.getElementById("sync-status")?.textContent ?? "";
}

/** Create #sync-area in the toolbar if index.html predates it. */
function ensureSyncArea(): void {
	const toolbar = document.getElementById("toolbar");
	if (toolbar === null) {
		return;
	}
	if (document.getElementById("sync-error-dot") === null) {
		const dot = document.createElement("span");
		dot.id = "sync-error-dot";
		dot.hidden = true;
		dot.setAttribute("role", "status");
		const controls = document.getElementById("game-controls");
		if (controls !== null && controls.parentElement === toolbar) {
			controls.after(dot);
		} else {
			toolbar.appendChild(dot);
		}
	}
	if (document.getElementById("sync-status") !== null) {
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
 * Ask which save copy wins. Resolves "mine", "account", or
 * "dismissed" exactly once; Esc/backdrop dismissal resolves
 * "dismissed" and chooses nothing (see module doc).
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
		// Esc/backdrop: choose nothing. The conflict stays
		// pending (sync paused, both copies intact) and can be
		// re-opened from the title screen; an accidental
		// dismissal must never overwrite either save.
		dialog.addEventListener("cancel", (event) => {
			event.preventDefault();
			finish("dismissed");
		});
		dialog.addEventListener("click", (event) => {
			if (event.target === dialog) {
				finish("dismissed");
			}
		});

		if (typeof dialog.showModal === "function") {
			dialog.showModal();
		} else {
			dialog.setAttribute("open", "");
		}
		// Focus the safer-looking choice first (account when
		// the caller flags it as the substantial save).
		(options.focusAccount === true ? useAccount : keepMine)
			.focus({ preventScroll: true });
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
