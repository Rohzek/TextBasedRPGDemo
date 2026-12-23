import { Settings } from "../util/Settings.js";
import { Style } from "../util/Style.js";
import type { GameIO } from "../util/GameIO.js";

/**
 * Browser front end: a Night City terminal implementing {@link GameIO}.
 *
 * The engine emits styled lines and asks for lines of input; this class
 * renders them with a typewriter effect at the player's Settings speed,
 * maps semantic {@link Style}s to CSS classes (see rpg.css), offers tap
 * buttons for the current action hints, and turns "Press Enter..."
 * pauses into a big Continue button for touch players.
 *
 * DOM contract (index.html): #terminal (output log), #actions (button
 * row), #input-form with #command-input and a submit button. Any of
 * those elements may also be handed in explicitly via the constructor.
 *
 * The pure helpers at the bottom of this file (style mapping, save
 * bundle encode/decode, launch-parameter parsing) are exported for
 * main.ts and for tests; they touch no DOM.
 */

export interface TerminalIOElements {
	terminal?: HTMLElement;
	actions?: HTMLElement;
	form?: HTMLFormElement;
	input?: HTMLInputElement;
}

const PRESS_ENTER_PATTERN = /press\s+enter/i;

/** True when a printed line is a "Press Enter to continue..." pause. */
export function isPressEnterPrompt(message: string): boolean {
	return PRESS_ENTER_PATTERN.test(message);
}

/** Strip control characters from a window title (names are user input). */
export function sanitizeTitle(title: string): string {
	return title
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * Map a semantic Style to its CSS class. Accepts the Style enum value
 * itself, its member name ("TITLE"), or its ANSI parameter string
 * ("1;36"), so it works however Style.ts represents the enum. When
 * color is off in Settings, everything renders as the default style,
 * matching ConsoleIO.
 */
export function styleClassName(
	style: Style | string | null | undefined,
	colorEnabled: boolean = true,
): string {
	if (!colorEnabled || style === null || style === undefined) {
		return "style-default";
	}
	const key = String(style);
	return STYLE_CLASSES.get(key) ?? "style-default";
}

const STYLE_CLASSES: ReadonlyMap<string, string> = buildStyleClasses();

function buildStyleClasses(): ReadonlyMap<string, string> {
	// [enum member, member name, ANSI params from Style.java, CSS class]
	const rows: Array<[Style, string, string, string]> = [
		[Style.DEFAULT, "DEFAULT", "", "style-default"],
		[Style.TITLE, "TITLE", "1;36", "style-title"],
		[Style.EXIT, "EXIT", "1;32", "style-exit"],
		[Style.ITEM, "ITEM", "33", "style-item"],
		[Style.CURRENCY, "CURRENCY", "93", "style-currency"],
		[Style.ENEMY, "ENEMY", "1;31", "style-enemy"],
		[Style.NPC, "NPC", "35", "style-npc"],
		[Style.DAMAGE_TAKEN, "DAMAGE_TAKEN", "31", "style-damage-taken"],
		[Style.DAMAGE_DEALT, "DAMAGE_DEALT", "32", "style-damage-dealt"],
		[Style.HEALING, "HEALING", "1;32", "style-healing"],
		[Style.XP, "XP", "95", "style-xp"],
		[Style.COMMAND, "COMMAND", "36", "style-command"],
		[Style.WARNING, "WARNING", "1;33", "style-warning"],
		[Style.PRICE, "PRICE", "93", "style-price"],
	];
	const map = new Map<string, string>();
	for (const [member, name, ansi, cssClass] of rows) {
		map.set(name, cssClass);
		// The enum value itself, unless it collides with an earlier
		// member's value (EXIT/HEALING share "1;32", CURRENCY/PRICE
		// share "93"): first member wins, and those pairs render the
		// same color anyway, exactly as on the console.
		if (!map.has(String(member))) {
			map.set(String(member), cssClass);
		}
		if (ansi !== "" && !map.has(ansi)) {
			map.set(ansi, cssClass);
		}
	}
	return map;
}

/** Current typewriter delay from Settings, with a sane fallback. */
function settingsDelayMs(): number {
	const raw = (Settings as { typeSpeed?: unknown }).typeSpeed;
	return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/** Whether semantic color is on in Settings (default on). */
function settingsColorEnabled(): boolean {
	const raw = (Settings as { color?: unknown }).color;
	return raw !== false;
}

export class TerminalIO implements GameIO {
	private readonly terminal: HTMLElement;
	private readonly actionsRow: HTMLElement;
	private readonly form: HTMLFormElement;
	private readonly input: HTMLInputElement;

	/** Serializes prints so lines never interleave mid-typewriter. */
	private printChain: Promise<void> = Promise.resolve();
	/** Set by tapping the terminal: finish the current line at once. */
	private skipCurrentLine = false;
	/** Last line printed; used to spot "Press Enter..." pauses. */
	private lastPrinted = "";
	/** Action hints from the engine, rendered as tap buttons. */
	private actions: string[] = [];
	/** Resolver for the readLine() currently waiting, if any. */
	private pendingRead: ((line: string | null) => void) | null = null;
	/** Lines submitted before the engine asked (type-ahead). */
	private queuedLines: string[] = [];

	constructor(elements: TerminalIOElements = {}) {
		this.terminal = elements.terminal ?? requireElement("terminal");
		this.actionsRow = elements.actions ?? requireElement("actions");
		this.form =
			elements.form ?? (requireElement("input-form") as HTMLFormElement);
		this.input =
			elements.input ?? (requireElement("command-input") as HTMLInputElement);

		this.form.addEventListener("submit", (event) => {
			event.preventDefault();
			const value = this.input.value;
			this.input.value = "";
			this.submitLine(value);
		});
		// Tapping/clicking the output finishes the line being typed,
		// the terminal equivalent of mashing Enter to hurry text along.
		this.terminal.addEventListener("pointerdown", () => {
			this.skipCurrentLine = true;
		});
		this.renderActions();
	}

	interactive(): boolean {
		return true;
	}

	print(message: string, style: Style = Style.DEFAULT): Promise<void> {
		return this.enqueuePrint(message, style, settingsDelayMs());
	}

	printInstant(message: string, style: Style = Style.DEFAULT): Promise<void> {
		return this.enqueuePrint(message, style, 0);
	}

	printAtSpeed(
		message: string,
		style: Style = Style.DEFAULT,
		delayMs: number = 0,
	): Promise<void> {
		return this.enqueuePrint(message, style, Math.max(0, delayMs));
	}

	readLine(): Promise<string | null> {
		const queued = this.queuedLines.shift();
		if (queued !== undefined) {
			this.finishRead(queued);
			return Promise.resolve(queued);
		}
		return new Promise<string | null>((resolve) => {
			this.pendingRead = resolve;
			this.renderActions();
			this.focusInput();
			this.scrollToBottom();
		});
	}

	/**
	 * Optional GameIO extension: the engine's current action hints.
	 * Each becomes a tap button that submits that exact command string.
	 * Buttons clear when the pending readLine() resolves.
	 */
	setActions(actions: string[]): void {
		this.actions = actions.filter((action) => action.trim() !== "");
		this.renderActions();
	}

	clearScreen(): void {
		this.terminal.textContent = "";
		this.lastPrinted = "";
		this.actions = [];
		this.renderActions();
		this.terminal.scrollTop = 0;
	}

	setTitle(title: string): void {
		const cleaned = sanitizeTitle(title);
		if (cleaned !== "") {
			document.title = cleaned;
		}
	}

	// -- internals ----------------------------------------------------

	private enqueuePrint(
		message: string,
		style: Style,
		delayMs: number,
	): Promise<void> {
		const task = this.printChain.then(() =>
			this.renderLine(message, style, delayMs),
		);
		// Keep the chain alive even if one render somehow fails.
		this.printChain = task.catch(() => undefined);
		return task;
	}

	private async renderLine(
		message: string,
		style: Style,
		delayMs: number,
	): Promise<void> {
		this.lastPrinted = message;
		const stickToBottom = this.isNearBottom();
		const line = document.createElement("div");
		line.className = `line ${styleClassName(style, settingsColorEnabled())}`;
		this.terminal.appendChild(line);

		const instant =
			delayMs <= 0 ||
			message.length === 0 ||
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (instant) {
			line.textContent = message;
		} else {
			this.skipCurrentLine = false;
			// Reveal in small chunks so fast speeds stay smooth without
			// thousands of timers on long descriptions.
			const charsPerTick = Math.max(1, Math.round(16 / delayMs));
			for (let i = 0; i < message.length; i += charsPerTick) {
				if (this.skipCurrentLine) {
					break;
				}
				line.textContent = message.slice(0, i + charsPerTick);
				if (stickToBottom) {
					this.scrollToBottom();
				}
				await sleep(delayMs * charsPerTick);
			}
			line.textContent = message;
		}
		if (stickToBottom) {
			this.scrollToBottom();
		}
	}

	/** A line arrived from the input box, Send, or a tap button. */
	private submitLine(value: string): void {
		if (this.pendingRead === null) {
			// Type-ahead: hold it for the next readLine(). A tap on the
			// terminal also hurries the typewriter, handled separately.
			this.skipCurrentLine = true;
			this.queuedLines.push(value);
			this.actions = [];
			this.renderActions();
			return;
		}
		const resolve = this.pendingRead;
		this.pendingRead = null;
		this.finishRead(value);
		resolve(value);
	}

	/** Echo the submitted line and clear the button row. */
	private finishRead(value: string): void {
		if (value.trim() !== "") {
			const echo = document.createElement("div");
			echo.className = `line echo ${styleClassName(Style.COMMAND, settingsColorEnabled())}`;
			echo.textContent = `> ${value}`;
			this.terminal.appendChild(echo);
			this.scrollToBottom();
		}
		this.lastPrinted = "";
		this.actions = [];
		this.renderActions();
	}

	private renderActions(): void {
		this.actionsRow.textContent = "";
		const waiting = this.pendingRead !== null;
		if (waiting && isPressEnterPrompt(this.lastPrinted)) {
			this.actionsRow.appendChild(
				this.actionButton("Continue", "", "action-button continue-button"),
			);
		}
		for (const action of this.actions) {
			this.actionsRow.appendChild(
				this.actionButton(action, action, "action-button"),
			);
		}
		this.actionsRow.hidden = this.actionsRow.childElementCount === 0;
	}

	private actionButton(
		label: string,
		submits: string,
		className: string,
	): HTMLButtonElement {
		const button = document.createElement("button");
		button.type = "button";
		button.className = className;
		button.textContent = label;
		button.setAttribute("aria-label", `Send command: ${label}`);
		button.addEventListener("click", () => this.submitLine(submits));
		return button;
	}

	private focusInput(): void {
		// On touch devices, focusing pops the keyboard over the buttons;
		// let the player tap the input themselves there.
		if (window.matchMedia("(pointer: fine)").matches) {
			this.input.focus({ preventScroll: true });
		}
	}

	private isNearBottom(): boolean {
		const gap =
			this.terminal.scrollHeight -
			this.terminal.scrollTop -
			this.terminal.clientHeight;
		return gap < 96;
	}

	private scrollToBottom(): void {
		this.terminal.scrollTop = this.terminal.scrollHeight;
	}
}

function requireElement(id: string): HTMLElement {
	const element = document.getElementById(id);
	if (element === null) {
		throw new Error(`TerminalIO: index.html is missing #${id}`);
	}
	return element;
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

// -- Pure helpers for main.ts (save bundles, launch params) -----------

/** localStorage key prefix for every save document (see CONTRACT.md). */
export const SAVE_KEY_PREFIX = "rpg:";

export interface LaunchParams {
	/** Raw ?seed= value (word or numeric), or null when absent/empty. */
	seed: string | null;
	/** ?combat-test present (and not explicitly false/0). */
	combatTest: boolean;
}

/** Parse the page's query string: ?seed=<word|number>&combat-test */
export function parseLaunchParams(search: string): LaunchParams {
	const params = new URLSearchParams(search);
	const rawSeed = params.get("seed");
	const seed = rawSeed !== null && rawSeed.trim() !== "" ? rawSeed.trim() : null;
	const rawCombat = params.get("combat-test");
	const combatTest =
		rawCombat !== null && rawCombat !== "false" && rawCombat !== "0";
	return { seed, combatTest };
}

/** Shareable URL for a seeded run, based on the current page URL. */
export function shareLinkForSeed(baseUrl: string, seed: string): string {
	const url = new URL(baseUrl);
	url.searchParams.set("seed", seed);
	url.searchParams.delete("combat-test");
	return url.toString();
}

/**
 * Bundle every rpg: localStorage entry into one JSON document the
 * player can download and re-import on another browser/device.
 */
export function buildSaveBundle(
	entries: Record<string, string>,
	exportedAt: string = new Date().toISOString(),
): string {
	const saves: Record<string, string> = {};
	for (const [key, value] of Object.entries(entries)) {
		if (key.startsWith(SAVE_KEY_PREFIX)) {
			saves[key] = value;
		}
	}
	return JSON.stringify(
		{ app: "text-based-rpg", version: 1, exportedAt, saves },
		null,
		2,
	);
}

/**
 * Validate an imported bundle and return its entries. Throws an Error
 * with a player-friendly message on anything that is not a bundle this
 * game exported: wrong shape, non-rpg: keys, or non-string values.
 */
export function parseSaveBundle(json: string): Record<string, string> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		throw new Error("That file is not valid JSON, so it cannot be a save bundle.");
	}
	if (typeof parsed !== "object" || parsed === null) {
		throw new Error("That file is not a TextBasedRPGDemo save bundle.");
	}
	const bundle = parsed as { app?: unknown; saves?: unknown };
	if (bundle.app !== "text-based-rpg" || typeof bundle.saves !== "object" || bundle.saves === null) {
		throw new Error("That file is not a TextBasedRPGDemo save bundle.");
	}
	const entries: Record<string, string> = {};
	for (const [key, value] of Object.entries(bundle.saves)) {
		if (!key.startsWith(SAVE_KEY_PREFIX) || key.length <= SAVE_KEY_PREFIX.length) {
			throw new Error(`Save bundle contains an unexpected key: ${key}`);
		}
		if (typeof value !== "string") {
			throw new Error(`Save bundle entry ${key} is not text and cannot be imported.`);
		}
		entries[key] = value;
	}
	if (Object.keys(entries).length === 0) {
		throw new Error("That save bundle is empty; there is nothing to import.");
	}
	return entries;
}
