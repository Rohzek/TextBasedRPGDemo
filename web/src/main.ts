import { RPGGame } from "./RPGGame.js";
import {
	LocalStorageSaveStorage,
	Storage,
} from "./util/savegame/SaveStorage.js";
import {
	SAVE_KEY_PREFIX,
	TerminalIO,
	buildSaveBundle,
	parseLaunchParams,
	parseSaveBundle,
	shareLinkForSeed,
} from "./ui/TerminalIO.js";

/**
 * Browser entry point. Wires the terminal front end and localStorage
 * saves into the engine, reads ?seed= / ?combat-test from the URL, and
 * owns the toolbar (seed share link, save export/import) so none of
 * that browser chrome leaks into the game code.
 *
 * No ?seed= means an unseeded run, exactly like the downloadable app
 * without --seed; the seed display and copy-link button only appear
 * when a seed was actually given.
 */

async function start(): Promise<void> {
	const { seed, combatTest } = parseLaunchParams(window.location.search);

	Storage.current = new LocalStorageSaveStorage();
	const io = new TerminalIO();
	RPGGame.setIO(io);

	wireToolbar(seed);

	await RPGGame.main({
		seed: seed ?? undefined,
		combatTest,
	});
}

function wireToolbar(seed: string | null): void {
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
		const entries: Record<string, string> = {};
		for (let i = 0; i < window.localStorage.length; i++) {
			const key = window.localStorage.key(i);
			if (key !== null && key.startsWith(SAVE_KEY_PREFIX)) {
				entries[key] = window.localStorage.getItem(key) ?? "";
			}
		}
		if (Object.keys(entries).length === 0) {
			say("No saves in this browser yet; play a little first, then export.");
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
		say("Saves exported. Import that file in another browser to pick up where you left off.");
	});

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
			.then((json) => {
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
				const existing: string[] = [];
				for (let i = 0; i < window.localStorage.length; i++) {
					const key = window.localStorage.key(i);
					if (key !== null && key.startsWith(SAVE_KEY_PREFIX)) {
						existing.push(key);
					}
				}
				for (const key of existing) {
					window.localStorage.removeItem(key);
				}
				for (const [key, value] of Object.entries(entries)) {
					window.localStorage.setItem(key, value);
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
