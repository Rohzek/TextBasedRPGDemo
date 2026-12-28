import { Settings } from "../util/Settings.js";
import { Style } from "../util/Style.js";
import type {
	ClickableItem,
	DiceRequest,
	DiceResult,
	ContextChoice as EngineContextChoice,
	GameIO,
	MainMenuState,
	MenuPageState,
	MapCell,
	MapState,
} from "../util/GameIO.js";
import {
	mainMenuButtons,
	mainMenuHeading,
	pickMenuBackground,
	type MainMenuView,
	type MenuBackground,
} from "./MainMenu.js";
import type { CharacterSnapshot } from "../game/CharacterSnapshot.js";
import {
	buildInventoryPaper,
	buildSheetPaper,
	isSheetCommand,
} from "./CharacterSheet.js";
import {
	actionContextFromEngineChoices,
	planActions,
	popupFreeTextCommand,
	type ActionContext,
	type ActionContextGameIO,
	type ActionPlan,
	type ContextVerb,
	screenModeFor,
	type PlannedButton,
	type ScreenMode,
} from "./ActionLayout.js";
import { refreshSyncVisibility } from "./SyncUI.js";
import { normalizeTimePhase, timeIconSvg } from "./TimeIcon.js";
import { normalizeSeedInput } from "../util/SeedHash.js";
import { onNarratorStatus, onNarratorWriting } from "../game/narrator/Narrator.js";

export type { ActionContext, ActionContextGameIO } from "./ActionLayout.js";

export type { ClickableItem, MapCell, MapState };

/**
 * Browser front end: a Night City terminal implementing {@link GameIO}.
 *
 * The engine emits styled lines and asks for lines of input; this class
 * renders them with a typewriter effect at the player's Settings speed,
 * maps semantic {@link Style}s to CSS classes (see rpg.css), offers tap
 * buttons for the current action hints, and turns "Press Enter..."
 * pauses into a big Continue button for touch players.
 *
 * DOM contract (index.html): #terminal (output log), #actions (the
 * stable core-verb grid + secondary strip), #direction-pad (always
 * present, right rail / bottom-right on phones), the top-bar trio
 * #sheet-button / #quests-button / #inventory-button /
 * #save-quit-button (fixed positions in that order, always
 * present, disabled when invalid -- the quests button is the
 * stable quest slot and opens the quest popup: board postings,
 * turn-ins, quest log), #input-form with
 * #command-input, plus #clickable-panel and #map-panel. The
 * time-of-day icon (#time-icon, setTimeOfDay) is an overlay in
 * the terminal's own #stage grid cell -- outside #terminal, so
 * clearScreen never removes it, and it displaces nothing. Button
 * planning itself is pure and lives in ui/ActionLayout.ts; this
 * class only renders the plan and owns popup/sheet overlays. Any
 * element may also be handed in via the constructor; missing ones
 * are created on the fly if an older index.html lacks them.
 *
 * Button lifecycle (the rules that keep buttons from going missing
 * or swallowing commands):
 * - setActions / setClickableItems may be called before readLine();
 *   the buttons render at once but stay disabled until a read is
 *   actually pending, so an early tap can never queue a command
 *   that a later "Press Enter" pause would silently consume.
 * - A "Press Enter" pause shows Continue *instead of* any action /
 *   clickable buttons, and answering it does not clear buttons the
 *   engine already set for the prompt after the pause.
 * - Answering a normal prompt clears that prompt's buttons, unless
 *   the engine replaced them while the read was pending (the newer
 *   set belongs to the next prompt and is kept).
 * - The paper character sheet (ui/CharacterSheet.ts) is an overlay:
 *   the persistent Sheet button, or typing character/sheet/class
 *   (aliases stats/status) while a snapshot exists, opens it without
 *   submitting anything to the engine -- the pending read, queued
 *   lines, and typewriter underneath are untouched, and closing
 *   (X / Esc / backdrop) returns to exactly that prompt. On the
 *   equip screen the engine's setInventoryPanel swaps the map panel
 *   for the paper cut-out panel; the map returns on leaving. Hiding
 *   the map (Hide map toggle / "map off", persisted show_map) puts
 *   that same tiny paper sheet in the map's slot full-time, with a
 *   Show map toggle to swap back instantly; typed "map" peeks.
 * - Button/clickable taps are accepted only while a read is pending
 *   and only once per prompt: after a submit, further taps are
 *   ignored until the next readLine(), so a double-tap cannot buy
 *   twice. Typed lines may still type ahead, but a queued non-empty
 *   line is held across a pause instead of being eaten by it, and
 *   queued blank lines are dropped rather than skipping a pause.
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
	clickablePanel?: HTMLElement;
	mapPanel?: HTMLElement;
	sheetButton?: HTMLButtonElement;
	questsButton?: HTMLButtonElement;
	inventoryButton?: HTMLButtonElement;
	saveQuitButton?: HTMLButtonElement;
	directionPad?: HTMLElement;
	timeIcon?: HTMLElement;
	narratorBadge?: HTMLElement;
	popupRoot?: HTMLElement;
	sheetModalRoot?: HTMLElement;
	mainMenu?: HTMLElement;
}

/** localStorage key for the player's map collapsed/expanded choice. */
export const MAP_COLLAPSED_PREF_KEY = "rpg:ui:map-collapsed";

// Only the engine's actual scene pauses ("Press Enter to
// continue/start..."). "Press enter to keep those, or type
// 'choose'..." (spell choice) is a real prompt with a typed
// alternative; treating it as a pause held the typed answer
// across it and fed it to the next prompt.
const PRESS_ENTER_PATTERN = /press\s+enter\s+to\s+(?:continue|start)\b/i;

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

export class TerminalIO implements GameIO, ActionContextGameIO {
	private readonly terminal: HTMLElement;
	private readonly actionsRow: HTMLElement;
	private readonly form: HTMLFormElement;
	private readonly input: HTMLInputElement;
	private readonly clickablePanel: HTMLElement;
	private readonly mapPanel: HTMLElement;
	private readonly sheetButton: HTMLButtonElement;
	private readonly questsButton: HTMLButtonElement;
	private readonly inventoryButton: HTMLButtonElement;
	private readonly saveQuitButton: HTMLButtonElement;
	private readonly directionPad: HTMLElement;
	private readonly timeIcon: HTMLElement;
	private readonly narratorBadge: HTMLElement;
	private narratorBadgeTimer: ReturnType<typeof setTimeout> | null = null;
	private readonly popupRoot: HTMLElement;
	private readonly sheetModalRoot: HTMLElement;
	/** Graphical main menu overlay (ui/MainMenu.ts model). */
	private readonly mainMenuEl: HTMLElement;
	/** Backdrop picked once at startup, kept for the session. */
	private readonly menuBackground: MenuBackground = pickMenuBackground();
	private mainMenuState: MainMenuState | null = null;
	private mainMenuView: MainMenuView = "main";
	/** Graphical sub-menu page (Settings / Manage Saves), if any. */
	private menuPageState: MenuPageState | null = null;

	/** Serializes prints so lines never interleave mid-typewriter. */
	private printChain: Promise<void> = Promise.resolve();
	/** Bumped by clearScreen; queued prints from before it are dropped. */
	private printGeneration = 0;
	/** Set by tapping the terminal: finish the current line at once. */
	private skipCurrentLine = false;
	/** Last line printed; used to spot "Press Enter..." pauses. */
	private lastPrinted = "";
	/** Action hints from the engine, rendered as tap buttons. */
	private actions: string[] = [];
	/** Optional engine popup context (see ActionLayout.ts). */
	private actionContext: ActionContext | null = null;
	private actionContextGeneration = 0;
	private presentedContextGeneration = -1;
	/** Printed lines since the last clear, for popup choices. */
	private recentLines: string[] = [];
	/** Open context popup overlay + its invoking button, if any. */
	private popupOverlay: HTMLElement | null = null;
	private popupReturnFocus: HTMLElement | null = null;
	private popupActionsGeneration = -1;
	/** Title vs in-game, for export/import + sync chrome visibility. */
	private screenMode: ScreenMode = "title";
	/** Bumped on every setActions; see the lifecycle note above. */
	private actionsGeneration = 0;
	/** Tappable list from the engine (store/storage/...), if any. */
	private clickableTitle = "";
	private clickableItems: ClickableItem[] | null = null;
	/** Bumped on every setClickableItems, like actionsGeneration. */
	private clickableGeneration = 0;
	/** Visual map state from the engine, if any. */
	private mapState: MapState | null = null;
	private mapViewport: HTMLElement | null = null;
	private mapGrid: HTMLElement | null = null;
	/** Player-dragged map pan; null = camera centered on player. */
	private mapPan: { x: number; y: number } | null = null;
	/** Identity of the tile the camera last centered on. */
	private mapCameraKey = "";
	private mapResizeObserver: ResizeObserver | null = null;
	/** Latest character snapshot; null at title/creation. */
	private snapshot: CharacterSnapshot | null = null;
	/** True on the equip screen: paper panel replaces the map. */
	private inventoryPanelActive = false;
	/** True during combat: sheet replaces the map (0.7.1). */
	private combatPanelActive = false;
	/** Sheet modal overlay element while open, else null. */
	private sheetOverlay: HTMLElement | null = null;
	/** Element to refocus when the sheet modal closes. */
	private sheetReturnFocus: HTMLElement | null = null;
	/**
	 * One-off map peek: the engine emitted a map while show_map
	 * is off (typed "map"), so show it until the next scene
	 * re-emits per the setting and the paper sheet returns.
	 */
	private mapPeek = false;
	/** Resolver for the readLine() currently waiting, if any. */
	private pendingRead: ((line: string | null) => void) | null = null;
	/** Whether the pending read is a "Press Enter" pause. */
	private pendingIsPause = false;
	/** Button generations as presented to the pending read. */
	private presentedActionsGeneration = -1;
	private presentedClickableGeneration = -1;
	/**
	 * True between a button/clickable submit and the next readLine():
	 * repeat taps in that window are ignored (no double-buy).
	 */
	private tapLock = false;
	/** Typed lines submitted before the engine asked (type-ahead). */
	private queuedLines: string[] = [];

	constructor(elements: TerminalIOElements = {}) {
		this.terminal = elements.terminal ?? requireElement("terminal");
		this.actionsRow = elements.actions ?? requireElement("actions");
		this.form =
			elements.form ?? (requireElement("input-form") as HTMLFormElement);
		this.input =
			elements.input ?? (requireElement("command-input") as HTMLInputElement);
		this.clickablePanel =
			elements.clickablePanel ??
			ensurePanel("clickable-panel", this.actionsRow, "before");
		this.mapPanel =
			elements.mapPanel ?? ensurePanel("map-panel", this.terminal, "after");
		this.sheetButton =
			elements.sheetButton ?? ensureTopButton("sheet-button", "Sheet", "sheet-button");
		this.questsButton =
			elements.questsButton ??
			ensureTopButton("quests-button", "quests", "quests-button",
				"inventory-button");
		this.inventoryButton =
			elements.inventoryButton ??
			ensureTopButton("inventory-button", "inventory", "inventory-button");
		this.saveQuitButton =
			elements.saveQuitButton ??
			ensureTopButton("save-quit-button", "save & quit", "save-quit-button");
		this.directionPad = elements.directionPad ?? ensureDirectionPad(this.actionsRow);
		this.timeIcon = ensureTimeIcon(this.terminal, elements.timeIcon);
		this.narratorBadge = ensureNarratorBadge(this.terminal, elements.narratorBadge);
		onNarratorWriting((state) => this.showNarratorBadge(state));
		this.popupRoot = elements.popupRoot ?? ensurePopupRoot();
		this.sheetModalRoot =
			elements.sheetModalRoot ?? ensureSheetModalRoot();
		this.mainMenuEl = elements.mainMenu ?? ensureMainMenu();
		// Narrator status line on the menu stays live while the
		// model prepares behind it (quiet, bottom of the menu).
		onNarratorStatus((st) => {
			if (this.mainMenuState === null
				|| this.mainMenuState.narratorStatus === null) {
				return;
			}
			const pct = st.state === "preparing"
				? " (" + Math.round(st.progress * 100) + "%)" : "";
			this.mainMenuState = {
				...this.mainMenuState,
				narratorStatus: "AI narrator (experimental): "
					+ st.state + pct + " -- " + st.message,
			};
			this.renderMainMenu(false);
		});
		this.sheetButton.addEventListener("click", () => this.openSheet());
		this.questsButton.addEventListener("click", () => {
			if (this.currentPlan().top.quests.enabled) {
				this.openPopup("quest", this.questsButton);
			}
		});
		this.inventoryButton.addEventListener("click", () => {
			const plan = this.currentPlan();
			if (plan.top.inventory.enabled) {
				this.submitLine(plan.top.inventory.command, "tap");
			}
		});
		this.saveQuitButton.addEventListener("click", () => {
			const plan = this.currentPlan();
			if (plan.top.saveQuit.enabled) {
				this.submitLine(plan.top.saveQuit.command, "tap");
			}
		});
		this.renderSheetButton();

		this.form.addEventListener("submit", (event) => {
			event.preventDefault();
			const value = this.input.value;
			this.input.value = "";
			this.submitLine(value, "typed");
		});
		// Tapping/clicking the output finishes the line being typed,
		// the terminal equivalent of mashing Enter to hurry text along.
		this.terminal.addEventListener("pointerdown", () => {
			this.skipCurrentLine = true;
		});
		this.renderControls();
		this.renderMap();
		// Escape backs out of graphical menu pages / sub-views
		// even though focus sits in the (covered) command input.
		document.addEventListener("keydown", (event) => {
			if (event.key !== "Escape") return;
			if (this.menuPageState?.escapeCommand !== undefined) {
				event.preventDefault();
				this.submitLine(this.menuPageState.escapeCommand, "tap");
			} else if (this.mainMenuState !== null
					&& this.mainMenuView !== "main") {
				event.preventDefault();
				this.mainMenuView = "main";
				this.renderMainMenu(true);
			}
		});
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
		this.tapLock = false;
		const isPause = isPressEnterPrompt(this.lastPrinted);
		// Queued blank lines never answer anything: a stray Enter
		// while text was printing must not skip the next pause.
		while (
			this.queuedLines.length > 0 &&
			this.queuedLines[0].trim() === ""
		) {
			this.queuedLines.shift();
		}
		if (!isPause) {
			const queued = this.queuedLines.shift();
			if (queued !== undefined) {
				this.beginRead(isPause);
				this.finishRead(queued);
				return Promise.resolve(queued);
			}
		}
		// A pause waits for a real Continue/Enter even if a typed
		// command is queued; the command answers the next prompt
		// instead of being silently eaten by the pause.
		return new Promise<string | null>((resolve) => {
			this.pendingRead = resolve;
			this.beginRead(isPause);
			this.renderControls();
			this.focusInput();
			this.scrollToBottom();
		});
	}

	/** Snapshot which button sets this read is being presented with. */
	private beginRead(isPause: boolean): void {
		this.pendingIsPause = isPause;
		this.presentedActionsGeneration = this.actionsGeneration;
		this.presentedClickableGeneration = this.clickableGeneration;
		this.presentedContextGeneration = this.actionContextGeneration;
	}

	/** Drop type-ahead lines (engine calls this before pauses). */
	discardQueuedInput(): void {
		this.queuedLines = [];
	}

	/**
	 * Optional GameIO extension: the engine's current action hints.
	 * Each becomes a tap button that submits that exact command string.
	 * May be called before readLine(); buttons enable once a read is
	 * pending and clear when that prompt is answered.
	 */
	setActions(actions: string[]): void {
		this.actions = actions.filter((action) => action.trim() !== "");
		this.actionsGeneration++;
		this.renderControls();
	}

	/**
	 * Engine hook (util/GameIO.ts): the flat context choices for the
	 * current screen (examinables / NPCs / loot / spells / service
	 * rows), adapted into per-verb popup choices. Null clears.
	 */
	setContextChoices(choices: EngineContextChoice[] | null): void {
		this.setActionContext(actionContextFromEngineChoices(choices));
	}

	/**
	 * Optional engine hook (ui/ActionLayout.ts): exact popup choices
	 * for the current screen. Choices for verbs the engine said
	 * nothing about are derived from clickable rows, the snapshot,
	 * and screen text.
	 */
	setActionContext(context: ActionContext | null): void {
		this.actionContext = context;
		this.actionContextGeneration++;
		this.renderControls();
	}

	/**
	 * Tappable store/storage/spell/heal list: each item is a row
	 * button submitting its exact command once. `title` distinguishes
	 * e.g. "Rose's Shop -- buy" from "Inn storage -- retrieve".
	 * Pass null to clear/hide; an empty array shows the title with a
	 * "Nothing here." row. Disabled items render greyed with their
	 * disabledReason (sold out, can't afford, already known, ...).
	 */
	setClickableItems(title: string, items: ClickableItem[] | null): void {
		this.clickableTitle = title;
		this.clickableItems =
			items === null ? null : items.filter((item) => item.label.trim() !== "");
		this.clickableGeneration++;
		this.renderControls();
	}

	/**
	 * Visual map panel (town or dungeon floor). Pass null to hide.
	 * The map survives clearScreen(); the engine owns when it goes
	 * away, exactly like it owns when it appears.
	 */
	setMap(state: MapState | null): void {
		if (state !== null) {
			this.mapState = state;
			// A map emitted while hidden is the typed "map" peek.
			this.mapPeek = !Settings.showMap;
		} else if (Settings.showMap) {
			// Genuine no-map scene (title/creation).
			this.mapState = null;
			this.mapPeek = false;
		} else {
			// Map hidden by setting: keep the last state so the
			// Show-map toggle restores it instantly, and end any
			// one-off peek so the paper sheet takes the slot.
			this.mapPeek = false;
		}
		this.renderMap();
	}

	/**
	 * Latest character snapshot from the engine (null at title /
	 * creation). Drives the persistent Sheet button (hidden with no
	 * character), the sheet modal contents, and the inventory paper
	 * panel; re-rendered in place when a fresh snapshot arrives
	 * while either is showing (e.g. AC after equipping).
	 */
	setCharacterSnapshot(snapshot: CharacterSnapshot | null): void {
		this.snapshot = snapshot;
		this.renderSheetButton();
		this.renderControls();
		if (snapshot === null) {
			this.closeSheet();
		} else if (this.sheetOverlay !== null) {
			this.renderSheetModal();
		}
		// Live HP/AC/gear: the paper panel (equip screen, or
		// full-time while the map is hidden) re-renders in place.
		this.renderMap();
	}

	/**
	 * Equip screen on/off: while on, the paper cut-out panel
	 * replaces the map panel; the stored map state is untouched, so
	 * the map returns exactly as it was when the screen closes.
	 */
	setInventoryPanel(active: boolean): void {
		this.inventoryPanelActive = active;
		this.renderMap();
		this.renderControls();
	}

	/**
	 * Combat on/off (0.7.1): while fighting, the character sheet
	 * deliberately replaces the map panel; the stored map state is
	 * untouched, so the map returns exactly as it was afterwards.
	 */
	setCombatPanel(active: boolean): void {
		this.combatPanelActive = active;
		this.renderMap();
		this.renderControls();
	}

	/**
	 * Time-of-day overlay icon (util/GameIO.ts): a small sun/moon
	 * badge over the terminal's top-right corner. Null hides it
	 * (title/creation). Hover shows the label as a tooltip
	 * (title); tap/click toggles the tiny label pill beside the
	 * icon for touch. Display only -- it submits nothing, and
	 * as a #stage grid overlay it displaces no other UI.
	 */
	setTimeOfDay(info: { phase: string; label: string } | null): void {
		const icon = this.timeIcon;
		const art = icon.querySelector<HTMLElement>(".time-icon-art");
		const labelSpan = icon.querySelector<HTMLElement>(".time-icon-label");
		if (info === null) {
			icon.hidden = true;
			icon.removeAttribute("title");
			icon.removeAttribute("aria-label");
			icon.setAttribute("aria-expanded", "false");
			icon.classList.remove("time-icon-label-open");
			delete icon.dataset.phase;
			if (labelSpan !== null) {
				labelSpan.hidden = true;
				labelSpan.textContent = "";
			}
			return;
		}
		const phase = normalizeTimePhase(info.phase);
		const label = info.label.trim() !== "" ? info.label.trim() : phase;
		icon.dataset.phase = phase;
		icon.title = label;
		icon.setAttribute("aria-label", label);
		if (art !== null && art.dataset.phase !== phase) {
			art.dataset.phase = phase;
			art.innerHTML = timeIconSvg(phase);
		}
		if (labelSpan !== null) {
			// Keep an open label pill open across phase changes,
			// just with the fresh text.
			labelSpan.textContent = label;
		}
		icon.hidden = false;
	}


	/**
	 * Dice popup (util/GameIO.ts rollDice): modal with the
	 * player's chosen-color die/dice. Click to roll calls the
	 * engine roll exactly once, tumbles briefly, lands on the
	 * exact faces/total, and Continue resolves with that result.
	 * No backdrop/Esc dismissal: a roll in progress must land.
	 */
	rollDice(request: DiceRequest): Promise<DiceResult> {
		return new Promise<DiceResult>((resolve) => {
			const overlay = document.createElement("div");
			overlay.className = "dice-overlay";
			const dialog = document.createElement("div");
			dialog.className = "dice-dialog";
			dialog.setAttribute("role", "dialog");
			dialog.setAttribute("aria-modal", "true");
			dialog.setAttribute("aria-label", request.label);
			const title = document.createElement("h2");
			title.className = "dice-title";
			title.textContent = request.label + " (" + request.notation + ")";
			const tray = document.createElement("div");
			tray.className = "dice-tray";
			const dice: HTMLElement[] = [];
			for (let i = 0; i < Math.max(1, request.count); i++) {
				const die = document.createElement("div");
				die.className = "dice-die dice-" + request.color;
				die.dataset.sides = String(request.size);
				die.textContent = "d" + request.size;
				tray.appendChild(die);
				dice.push(die);
			}
			const status = document.createElement("p");
			status.className = "dice-status";
			status.setAttribute("aria-live", "polite");
			status.textContent = "Click to roll";
			const button = document.createElement("button");
			button.type = "button";
			button.className = "dice-button";
			button.textContent = "Click to roll";
			let result: DiceResult | null = null;
			button.addEventListener("click", () => {
				if (result === null) {
					result = request.roll();
					button.disabled = true;
					status.textContent = "Rolling...";
					dice.forEach((die, i) => {
						die.classList.add("dice-rolling");
						let flips = 0;
						const timer = setInterval(() => {
							flips++;
							die.textContent = String(
								1 + Math.floor(Math.random() * request.size));
							if (flips >= 9) {
								clearInterval(timer);
								die.classList.remove("dice-rolling");
								die.classList.add("dice-landed");
								die.textContent = String(result!.faces[i] ?? result!.total);
							}
						}, 70);
					});
					setTimeout(() => {
						const faces = result!.faces.join(" + ");
						status.textContent = result!.faces.length > 1
							? faces + " = " + result!.total
							: "Rolled " + result!.total;
						button.textContent = "Continue";
						button.disabled = false;
						button.focus();
					}, 700);
				} else {
					overlay.remove();
					resolve(result);
					this.focusInput();
				}
			});
			dialog.append(title, tray, status, button);
			overlay.appendChild(dialog);
			this.popupRoot.appendChild(overlay);
			button.focus();
		});
	}

	/**
	 * Narrator writing overlay: top-left corner pill (time icon
	 * owns top-right), grid overlay so it displaces nothing.
	 * Hourglass spins while the model writes; then a green check
	 * (AI text used) or red X (authored fallback) lingers ~2s.
	 */
	private showNarratorBadge(state: "writing" | "used" | "fallback"): void {
		const badge = this.narratorBadge;
		if (this.narratorBadgeTimer !== null) {
			clearTimeout(this.narratorBadgeTimer);
			this.narratorBadgeTimer = null;
		}
		badge.dataset.state = state;
		badge.hidden = false;
		badge.classList.remove("narrator-badge-fade");
		const icon = badge.querySelector<HTMLElement>(".narrator-badge-icon");
		const label = badge.querySelector<HTMLElement>(".narrator-badge-label");
		if (icon !== null) {
			icon.textContent = state === "writing" ? "\u23F3" : state === "used" ? "\u2713" : "\u2717";
			icon.classList.toggle("narrator-badge-spin", state === "writing");
		}
		if (label !== null) {
			label.textContent = state === "writing" ? "Narrator Writing Scene"
				: state === "used" ? "Narrator" : "Authored text";
		}
		badge.setAttribute("aria-label", label?.textContent ?? "Narrator");
		if (state !== "writing") {
			this.narratorBadgeTimer = setTimeout(() => {
				badge.classList.add("narrator-badge-fade");
				this.narratorBadgeTimer = setTimeout(() => { badge.hidden = true; }, 400);
			}, 2000);
		}
	}

	private renderSheetButton(): void {
		const snapshot = this.snapshot;
		// Always visible in its fixed top-bar slot; greyed with no
		// character (title/creation) instead of disappearing.
		this.sheetButton.hidden = false;
		this.sheetButton.disabled = snapshot === null;
		if (snapshot !== null) {
			this.sheetButton.setAttribute(
				"aria-label",
				`Open character sheet for ${snapshot.name}`,
			);
		}
	}

	/** Open the paper sheet overlay; a no-op without a character. */
	private openSheet(): void {
		if (this.snapshot === null || this.sheetOverlay !== null) {
			return;
		}
		this.sheetReturnFocus =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: this.input;
		const overlay = document.createElement("div");
		overlay.className = "sheet-overlay";
		overlay.addEventListener("pointerdown", (event) => {
			if (event.target === overlay) {
				this.closeSheet();
			}
		});
		overlay.addEventListener("keydown", (event) => {
			if (event.key === "Escape") {
				event.preventDefault();
				this.closeSheet();
			} else if (event.key === "Tab") {
				this.trapSheetFocus(event);
			}
		});
		this.sheetOverlay = overlay;
		this.sheetModalRoot.appendChild(overlay);
		this.renderSheetModal();
		overlay
			.querySelector<HTMLButtonElement>(".sheet-close")
			?.focus({ preventScroll: true });
	}

	private renderSheetModal(): void {
		const overlay = this.sheetOverlay;
		if (overlay === null || this.snapshot === null) {
			return;
		}
		const scrollTop =
			overlay.querySelector(".sheet-scroll")?.scrollTop ?? 0;
		overlay.textContent = "";
		const dialog = document.createElement("div");
		dialog.className = "sheet-dialog";
		dialog.setAttribute("role", "dialog");
		dialog.setAttribute("aria-modal", "true");
		dialog.setAttribute(
			"aria-label",
			`Character sheet for ${this.snapshot.name}`,
		);
		const close = document.createElement("button");
		close.type = "button";
		close.className = "sheet-close";
		close.textContent = "×";
		close.setAttribute("aria-label", "Close character sheet");
		close.addEventListener("click", () => this.closeSheet());
		const scroll = document.createElement("div");
		scroll.className = "sheet-scroll";
		scroll.appendChild(buildSheetPaper(this.snapshot));
		dialog.append(close, scroll);
		overlay.appendChild(dialog);
		scroll.scrollTop = scrollTop;
	}

	private closeSheet(): void {
		if (this.sheetOverlay === null) {
			return;
		}
		this.sheetOverlay.remove();
		this.sheetOverlay = null;
		const target = this.sheetReturnFocus;
		this.sheetReturnFocus = null;
		if (target !== null && target.isConnected && !target.hidden) {
			target.focus({ preventScroll: true });
		} else {
			this.focusInput();
		}
	}

	/** Keep Tab inside the sheet dialog while it is open. */
	private trapSheetFocus(event: KeyboardEvent): void {
		if (this.sheetOverlay === null) {
			return;
		}
		const focusable = Array.from(
			this.sheetOverlay.querySelectorAll<HTMLElement>(
				'button, [href], input, [tabindex]:not([tabindex="-1"])',
			),
		).filter((node) => !node.hidden);
		if (focusable.length === 0) {
			event.preventDefault();
			return;
		}
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	/**
	 * Graphical main menu (GameIO.setMainMenu): a real menu
	 * screen over a Velior backdrop picked at random on startup.
	 * Buttons submit the same typed commands as the old text
	 * title; Continue/Multiplayer open in-menu sub-views. Null
	 * hides it (submenu, creation, or the game itself).
	 */
	setMainMenu(state: MainMenuState | null): void {
		this.mainMenuState = state;
		this.mainMenuView = "main";
		if (state !== null) this.menuPageState = null;
		if (this.menuPageState !== null) {
			this.renderMenuPage();
		} else {
			this.renderMainMenu(true);
		}
	}

	/**
	 * Graphical sub-menu page (Settings / Manage Saves) over the
	 * same backdrop; buttons submit typed commands. Null hides.
	 */
	setMenuPage(state: MenuPageState | null): void {
		this.menuPageState = state;
		if (state !== null) this.mainMenuState = null;
		if (state !== null) {
			this.renderMenuPage();
		} else if (this.mainMenuState !== null) {
			this.renderMainMenu(true);
		} else {
			const el = this.mainMenuEl;
			el.hidden = true;
			el.textContent = "";
			el.className = "";
		}
	}

	private renderMenuPage(): void {
		const state = this.menuPageState;
		const el = this.mainMenuEl;
		if (state === null) return;
		el.hidden = false;
		el.className = "main-menu menu-page " + this.menuBackground.className;
		el.setAttribute("aria-label", state.title + ". "
			+ this.menuBackground.label);
		el.textContent = "";

		const panel = document.createElement("div");
		panel.className = "menu-panel menu-page-panel";
		const title = document.createElement("h1");
		title.className = "menu-title menu-page-title";
		title.textContent = state.title;
		panel.appendChild(title);

		if (state.notice) {
			const notice = document.createElement("div");
			notice.className = "menu-page-notice";
			notice.setAttribute("role", "status");
			notice.textContent = state.notice;
			panel.appendChild(notice);
		}
		for (const line of state.info ?? []) {
			const info = document.createElement("div");
			info.className = "menu-page-info";
			info.textContent = line;
			panel.appendChild(info);
		}

		const makeButton = (button: NonNullable<MenuPageState["footerButtons"]>[number]) => {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "menu-button menu-page-button"
				+ (button.secondary === true ? " menu-button-secondary" : "")
				+ (button.selected === true ? " menu-page-selected" : "")
				+ (button.danger === true ? " menu-page-danger" : "");
			b.disabled = button.disabled === true;
			if (button.selected === true) {
				b.setAttribute("aria-pressed", "true");
			}
			const label = document.createElement("span");
			label.className = "menu-button-label";
			label.textContent = button.label;
			b.appendChild(label);
			if (button.detail !== undefined) {
				const detail = document.createElement("span");
				detail.className = "menu-button-detail";
				detail.textContent = button.detail;
				b.appendChild(detail);
			}
			b.addEventListener("click", () => {
				this.submitLine(button.command, "tap");
			});
			return b;
		};

		for (const section of state.sections) {
			const wrap = document.createElement("section");
			wrap.className = "menu-page-section";
			if (section.heading !== "") {
				const h = document.createElement("h2");
				h.className = "menu-page-heading";
				h.textContent = section.heading;
				wrap.appendChild(h);
				if (section.detail !== undefined) {
					const d = document.createElement("div");
					d.className = "menu-page-detail";
					d.textContent = section.detail;
					wrap.appendChild(d);
				}
			}
			const row = document.createElement("div");
			row.className = "menu-page-buttons";
			for (const button of section.buttons) {
				row.appendChild(makeButton(button));
			}
			wrap.appendChild(row);
			panel.appendChild(wrap);
		}
		if ((state.footerButtons ?? []).length > 0) {
			const footer = document.createElement("nav");
			footer.className = "menu-buttons menu-page-footer";
			footer.setAttribute("aria-label", state.title);
			for (const button of state.footerButtons ?? []) {
				footer.appendChild(makeButton(button));
			}
			panel.appendChild(footer);
		}
		// Arrow keys walk every button; Escape goes back/cancels.
		panel.addEventListener("keydown", (event) => {
			const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>(
				".menu-button:not(:disabled)"));
			const index = buttons.indexOf(
				document.activeElement as HTMLButtonElement);
			if (event.key === "ArrowDown" || event.key === "ArrowUp"
					|| event.key === "ArrowRight" || event.key === "ArrowLeft") {
				event.preventDefault();
				const forward = event.key === "ArrowDown"
					|| event.key === "ArrowRight";
				const next = forward
					? buttons[(index + 1) % buttons.length]
					: buttons[(index - 1 + buttons.length) % buttons.length];
				next?.focus({ preventScroll: true });
			} else if (event.key === "Escape"
					&& state.escapeCommand !== undefined) {
				event.preventDefault();
				this.submitLine(state.escapeCommand, "tap");
			}
		});
		el.appendChild(panel);
		this.focusInput();
	}

	private renderMainMenu(focus: boolean): void {
		const state = this.mainMenuState;
		const el = this.mainMenuEl;
		if (state === null) {
			el.hidden = true;
			el.textContent = "";
			el.className = "";
			return;
		}
		el.hidden = false;
		el.className = "main-menu " + this.menuBackground.className;
		el.setAttribute("aria-label",
			"Main menu. " + this.menuBackground.label);
		el.textContent = "";

		const panel = document.createElement("div");
		panel.className = "menu-panel";

		const title = document.createElement("h1");
		title.className = "menu-title";
		title.textContent = "Coin, Grave & Dungeon";
		const version = document.createElement("div");
		version.className = "menu-version";
		version.textContent = state.version;
		panel.append(title, version);

		const heading = mainMenuHeading(this.mainMenuView);
		if (heading !== "") {
			const h = document.createElement("h2");
			h.className = "menu-heading";
			h.textContent = heading;
			panel.appendChild(h);
		}

		const nav = document.createElement("nav");
		nav.className = "menu-buttons";
		nav.setAttribute("aria-label", heading || "Main menu");
		for (const button of mainMenuButtons(state, this.mainMenuView)) {
			const b = document.createElement("button");
			b.type = "button";
			b.className = "menu-button"
				+ (button.secondary === true ? " menu-button-secondary" : "");
			b.disabled = button.disabled === true;
			const label = document.createElement("span");
			label.className = "menu-button-label";
			label.textContent = button.label;
			b.appendChild(label);
			if (button.detail !== undefined) {
				const detail = document.createElement("span");
				detail.className = "menu-button-detail";
				detail.textContent = button.detail;
				b.appendChild(detail);
			}
			b.addEventListener("click", () => {
				if (button.command !== null) {
					this.submitLine(button.command, "tap");
				} else if (button.view !== undefined) {
					this.mainMenuView = button.view;
					this.renderMainMenu(true);
				}
			});
			nav.appendChild(b);
		}
		// Arrow keys walk the menu; Escape backs out of a sub-view.
		nav.addEventListener("keydown", (event) => {
			const buttons = Array.from(
				nav.querySelectorAll<HTMLButtonElement>(
					".menu-button:not(:disabled)"));
			const index = buttons.indexOf(
				document.activeElement as HTMLButtonElement);
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				const next = event.key === "ArrowDown"
					? buttons[(index + 1) % buttons.length]
					: buttons[(index - 1 + buttons.length) % buttons.length];
				next?.focus({ preventScroll: true });
			} else if (event.key === "Escape"
				&& this.mainMenuView !== "main") {
				event.preventDefault();
				this.mainMenuView = "main";
				this.renderMainMenu(true);
			}
		});
		panel.appendChild(nav);

		if (state.narratorStatus !== null) {
			const status = document.createElement("div");
			status.className = "menu-narrator-status";
			status.setAttribute("role", "status");
			status.textContent = state.narratorStatus;
			panel.appendChild(status);
		}
		el.appendChild(panel);
		if (focus) {
			this.focusInput();
		}
	}

	clearScreen(): void {
		// Drop the typewriter backlog too: lines queued before the
		// clear belong to the old scene and must not keep printing
		// into the new one (guest views arrived minutes behind a
		// mirrored-transcript backlog before this).
		this.printGeneration++;
		this.terminal.textContent = "";
		this.lastPrinted = "";
		this.recentLines = [];
		this.actionContext = null;
		this.actionContextGeneration++;
		this.closePopup(false);
		// A cleared scene's prompt buttons are stale; the map is not
		// (see setMap), neither is the time-of-day icon (it lives in
		// #stage, outside #terminal, so emptying the log above can
		// never remove it), and queued typed lines are the player's
		// words, kept for the next prompt.
		this.actions = [];
		this.actionsGeneration++;
		this.clickableItems = null;
		this.clickableTitle = "";
		this.clickableGeneration++;
		this.renderControls();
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
		const generation = this.printGeneration;
		const task = this.printChain.then(() =>
			generation === this.printGeneration
				? this.renderLine(message, style, delayMs)
				: undefined,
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
		for (const part of message.split("\n")) {
			if (part.trim() !== "") {
				this.recentLines.push(part);
			}
		}
		if (this.recentLines.length > 120) {
			this.recentLines.splice(0, this.recentLines.length - 120);
		}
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

	/**
	 * A line arrived from the input box ("typed") or a tap button /
	 * clickable row ("tap"). Taps are only accepted while a read is
	 * pending and only once per prompt; typed lines may type ahead.
	 */
	private submitLine(value: string, source: "typed" | "tap"): void {
		if (
			source === "typed" &&
			this.snapshot !== null &&
			isSheetCommand(value)
		) {
			// Paper sheet instead of a chatbox listing: open the
			// overlay and submit nothing -- the pending prompt (or
			// pause, or type-ahead queue) waits underneath exactly
			// as it was. No echo line either.
			this.openSheet();
			return;
		}
		if (this.pendingRead === null) {
			if (source === "tap") {
				// Buttons are disabled in this state; this guard is
				// for the tap that was already in flight. Never queue
				// a tap: a queued "talk"/"buy ..." could be consumed
				// by an intervening pause and vanish.
				return;
			}
			// Type-ahead: hold it for the next readLine() (held
			// across pauses; see readLine). Hurry the typewriter too.
			this.skipCurrentLine = true;
			if (value.trim() !== "") {
				this.queuedLines.push(value);
			}
			return;
		}
		if (source === "tap") {
			if (this.tapLock) {
				return;
			}
			this.tapLock = true;
		}
		const resolve = this.pendingRead;
		this.pendingRead = null;
		this.finishRead(value);
		resolve(value);
	}

	/** Echo the submitted line and retire that prompt's buttons. */
	private finishRead(value: string): void {
		if (value.trim() !== "") {
			const echo = document.createElement("div");
			echo.className = `line echo ${styleClassName(Style.COMMAND, settingsColorEnabled())}`;
			echo.textContent = `> ${value}`;
			this.terminal.appendChild(echo);
			this.scrollToBottom();
		}
		this.lastPrinted = "";
		if (!this.pendingIsPause) {
			// Clear only the sets presented to this prompt. A set the
			// engine replaced while we waited belongs to the next
			// prompt; clearing it is how buttons used to go missing
			// after submenus. A pause clears nothing at all: buttons
			// set before it are for the prompt after it.
			if (this.actionsGeneration === this.presentedActionsGeneration) {
				this.actions = [];
				this.actionsGeneration++;
			}
			if (this.clickableGeneration === this.presentedClickableGeneration) {
				this.clickableItems = null;
				this.clickableTitle = "";
				this.clickableGeneration++;
			}
		}
		if (!this.pendingIsPause &&
			this.actionContextGeneration === this.presentedContextGeneration) {
			this.actionContext = null;
			this.actionContextGeneration++;
		}
		this.pendingIsPause = false;
		this.closePopup(false);
		this.renderControls();
	}

	/** Current button plan (pure planning lives in ActionLayout.ts). */
	private currentPlan(): ActionPlan {
		const current = this.mapState?.cells.find((cell) => cell.current === true);
		return planActions({
			actions: this.actions,
			clickableItems: this.clickableItems,
			clickableTitle: this.clickableTitle,
			snapshot: this.snapshot,
			recentLines: this.recentLines,
			context: this.actionContext,
			currentPlace: current?.label ?? null,
			inventoryPanelActive: this.inventoryPanelActive,
		});
	}

	/** Render pad + top bar + core/secondary buttons + clickable rows. */
	private renderControls(): void {
		this.updateScreenChrome();
		const plan = this.currentPlan();
		this.renderDirectionPad(plan);
		this.renderTopBar(plan);
		this.renderActions(plan);
		this.renderClickableItems(plan);
	}

	/**
	 * Export/import + sync text only at the main menu/title; in
	 * game they hide (sync keeps running, conflict dialog still
	 * shows, and SyncUI leaves a tiny failure dot). See SyncUI.ts.
	 */
	private updateScreenChrome(): void {
		this.screenMode = screenModeFor(
			this.actions,
			this.snapshot !== null,
			this.screenMode,
		);
		if (document.body !== null) {
			document.body.dataset.screen = this.screenMode;
		}
		const atTitle = this.screenMode === "title";
		for (const id of ["export-saves", "import-saves"]) {
			const button = document.getElementById(id);
			if (button !== null) {
				button.hidden = !atTitle;
			}
		}
		refreshSyncVisibility();
	}

	private renderTopBar(plan: ActionPlan): void {
		const waiting = this.pendingRead !== null;
		const pauseShowing = waiting && isPressEnterPrompt(this.lastPrinted);
		const usable = waiting && !pauseShowing && !this.tapLock;
		this.questsButton.disabled = !usable || !plan.top.quests.enabled;
		this.questsButton.setAttribute("aria-haspopup", "dialog");
		this.questsButton.setAttribute(
			"aria-label",
			plan.top.quests.enabled
				? "Quests: board postings, turn-ins, and quest log"
				: "Quests (not available here)",
		);
		this.inventoryButton.disabled = !usable || !plan.top.inventory.enabled;
		this.inventoryButton.setAttribute(
			"aria-label",
			plan.top.inventory.enabled
				? "Open inventory (sends: equip)"
				: "Inventory (not available here)",
		);
		this.saveQuitButton.disabled = !usable || !plan.top.saveQuit.enabled;
		this.saveQuitButton.setAttribute(
			"aria-label",
			plan.top.saveQuit.enabled
				? `Save and quit (sends: ${plan.top.saveQuit.command})`
				: "Save and quit (not available here)",
		);
	}

	private renderDirectionPad(plan: ActionPlan): void {
		const pad = this.directionPad;
		pad.textContent = "";
		pad.hidden = false;
		const waiting = this.pendingRead !== null;
		const pauseShowing = waiting && isPressEnterPrompt(this.lastPrinted);
		const usable = waiting && !pauseShowing && !this.tapLock;
		const cells: Array<{
			slot: string;
			label: string;
			enabled: boolean;
			command: string;
			aria: string;
		} | null> = [
			null,
			{
				slot: "north", label: "↑ N",
				enabled: plan.directions.north.enabled,
				command: plan.directions.north.command,
				aria: plan.directions.north.enabled
					? `Go north (sends: ${plan.directions.north.command})`
					: "North (no exit)",
			},
			null,
			{
				slot: "west", label: "← W",
				enabled: plan.directions.west.enabled,
				command: plan.directions.west.command,
				aria: plan.directions.west.enabled
					? `Go west (sends: ${plan.directions.west.command})`
					: "West (no exit)",
			},
			{
				slot: "back",
				label: plan.back.enabled ? "back" : "@",
				enabled: plan.back.enabled,
				command: plan.back.command,
				aria: plan.back.enabled
					? `Go back (sends: ${plan.back.command})`
					: "You are here (no way back listed)",
			},
			{
				slot: "east", label: "E →",
				enabled: plan.directions.east.enabled,
				command: plan.directions.east.command,
				aria: plan.directions.east.enabled
					? `Go east (sends: ${plan.directions.east.command})`
					: "East (no exit)",
			},
			null,
			{
				slot: "south", label: "↓ S",
				enabled: plan.directions.south.enabled,
				command: plan.directions.south.command,
				aria: plan.directions.south.enabled
					? `Go south (sends: ${plan.directions.south.command})`
					: "South (no exit)",
			},
			null,
		];
		for (const cell of cells) {
			if (cell === null) {
				const spacer = document.createElement("span");
				spacer.className = "pad-spacer";
				spacer.setAttribute("aria-hidden", "true");
				pad.appendChild(spacer);
				continue;
			}
			const button = document.createElement("button");
			button.type = "button";
			button.className = `pad-button pad-${cell.slot}`;
			button.dataset.slot = cell.slot;
			button.textContent = cell.label;
			button.disabled = !usable || !cell.enabled;
			button.setAttribute("aria-label", cell.aria);
			button.addEventListener("click", () => {
				if (cell.enabled) {
					this.submitLine(cell.command, "tap");
				}
			});
			pad.appendChild(button);
		}
	}

	private renderActions(plan: ActionPlan): void {
		this.actionsRow.textContent = "";
		this.actionsRow.hidden = false;
		const waiting = this.pendingRead !== null;
		const pauseShowing = waiting && isPressEnterPrompt(this.lastPrinted);
		const usable = waiting && !pauseShowing && !this.tapLock;

		// Fixed core verb grid: disabled placeholders keep every
		// verb in its slot on every screen (title/combat included).
		const core = document.createElement("div");
		core.className = "core-actions";
		core.setAttribute("role", "group");
		core.setAttribute("aria-label", "Actions");
		for (const planned of plan.core) {
			core.appendChild(this.plannedButton(planned, usable, "core-button"));
		}
		this.actionsRow.appendChild(core);

		// Secondary strip: place/menu choices in canonical order.
		// During a pause, Continue takes this strip alone; the core
		// grid and pad stay put, greyed, so nothing jumps.
		const secondary = document.createElement("div");
		secondary.className = "context-actions";
		secondary.setAttribute("role", "group");
		secondary.setAttribute("aria-label", "More choices");
		if (pauseShowing) {
			secondary.appendChild(
				this.actionButton("Continue", "", "action-button continue-button"),
			);
		} else if (plan.secondary.length === 0) {
			const placeholder = document.createElement("button");
			placeholder.type = "button";
			placeholder.className = "action-button context-placeholder";
			placeholder.textContent = "—";
			placeholder.disabled = true;
			placeholder.setAttribute("aria-hidden", "true");
			placeholder.tabIndex = -1;
			secondary.appendChild(placeholder);
		} else {
			for (const planned of plan.secondary) {
				secondary.appendChild(
					this.plannedButton(planned, usable, "action-button"),
				);
			}
		}
		this.actionsRow.appendChild(secondary);
	}

	private plannedButton(
		planned: PlannedButton,
		usable: boolean,
		className: string,
	): HTMLButtonElement {
		const button = document.createElement("button");
		button.type = "button";
		button.className = `${className} slot-${planned.id.replace(/[^a-z0-9]+/gi, "-")}`;
		button.dataset.slot = planned.id;
		button.textContent = planned.label;
		button.disabled = !usable || !planned.enabled;
		if (planned.title !== undefined) {
			button.title = planned.title;
		}
		if (planned.popup !== undefined) {
			const verb = planned.popup;
			button.setAttribute("aria-haspopup", "dialog");
			button.setAttribute(
				"aria-label",
				planned.enabled
					? `${planned.label}: choose what to ${verb}`
					: planned.title !== undefined
						? `${planned.label} (not available: ${planned.title})`
						: `${planned.label} (not available here)`,
			);
			button.addEventListener("click", () => {
				if (planned.enabled) {
					this.openPopup(verb, button);
				}
			});
		} else {
			const command = planned.command ?? planned.label;
			button.setAttribute(
				"aria-label",
				planned.enabled
					? `Send command: ${command}`
					: `${planned.label} (not available here)`,
			);
			button.addEventListener("click", () => {
				if (planned.enabled) {
					this.submitLine(command, "tap");
				}
			});
		}
		return button;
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
		button.addEventListener("click", () => this.submitLine(submits, "tap"));
		return button;
	}

	// -- Context popups ---------------------------------------------------
	// Examine/use/cast/take/give/store/retrieve/buy/sell/quest (and talk
	// with several people present): tappable choices from the plan
	// plus a free-text fallback. Cancel / Esc / backdrop returns to
	// the exact prompt underneath, submitting nothing.

	private openPopup(verb: ContextVerb, invoker: HTMLElement): void {
		if (this.pendingRead === null || this.tapLock || this.popupOverlay !== null) {
			return;
		}
		const plan = this.currentPlan();
		const choices = plan.choices[verb];
		this.popupReturnFocus = invoker;
		this.popupActionsGeneration = this.actionsGeneration;

		const overlay = document.createElement("div");
		overlay.className = "popup-overlay";
		overlay.addEventListener("pointerdown", (event) => {
			if (event.target === overlay) {
				this.closePopup(true);
			}
		});
		overlay.addEventListener("keydown", (event) => {
			if (event.key === "Escape") {
				event.preventDefault();
				this.closePopup(true);
			} else if (event.key === "Tab") {
				this.trapPopupFocus(event);
			}
		});

		const dialog = document.createElement("div");
		dialog.className = "popup-dialog";
		dialog.setAttribute("role", "dialog");
		dialog.setAttribute("aria-modal", "true");
		const titleId = `popup-title-${verb}`;
		dialog.setAttribute("aria-labelledby", titleId);

		const heading = document.createElement("h2");
		heading.className = "popup-title";
		heading.id = titleId;
		heading.textContent = verb === "quest" ? "quests…" : `${verb}…`;
		dialog.appendChild(heading);

		const list = document.createElement("div");
		list.className = "popup-choices";
		if (choices.length === 0) {
			const empty = document.createElement("p");
			empty.className = "popup-empty";
			empty.textContent = "Nothing obvious here — type what you mean below.";
			list.appendChild(empty);
		}
		for (const choice of choices) {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "popup-choice";
			button.disabled = choice.disabled === true;
			const label = document.createElement("span");
			label.className = "popup-choice-label";
			label.textContent = choice.label;
			button.appendChild(label);
			const detailText = choice.disabled === true && choice.disabledReason
				? choice.disabledReason
				: choice.detail;
			if (detailText !== undefined && detailText.trim() !== "") {
				const detail = document.createElement("span");
				detail.className = "popup-choice-detail";
				detail.textContent = detailText;
				button.appendChild(detail);
			}
			button.setAttribute(
				"aria-label",
				choice.disabled === true
					? `${choice.label}, unavailable${choice.disabledReason ? `: ${choice.disabledReason}` : ""}`
					: `Send command: ${choice.command}`,
			);
			button.addEventListener("click", () => {
				if (choice.disabled === true) {
					return;
				}
				// Stale popup (engine moved on): never submit.
				if (this.actionsGeneration !== this.popupActionsGeneration) {
					this.closePopup(true);
					return;
				}
				this.closePopup(false);
				this.submitLine(choice.command, "tap");
			});
			list.appendChild(button);
		}
		dialog.appendChild(list);

		// Free-text fallback: a bare target or a full command.
		const freeRow = document.createElement("div");
		freeRow.className = "popup-free";
		const freeLabel = document.createElement("label");
		freeLabel.className = "visually-hidden";
		freeLabel.htmlFor = `popup-free-${verb}`;
		freeLabel.textContent = verb === "quest"
			? "Type a quest command"
			: `Type what to ${verb}`;
		const freeInput = document.createElement("input");
		freeInput.id = `popup-free-${verb}`;
		freeInput.className = "popup-free-input";
		freeInput.type = "text";
		freeInput.autocomplete = "off";
		freeInput.setAttribute("autocapitalize", "off");
		freeInput.setAttribute("autocorrect", "off");
		freeInput.spellcheck = false;
		freeInput.placeholder = verb === "talk"
			? "who?"
			: verb === "quest"
				? "accept #, turn in…, quests"
				: `${verb} what?`;
		const freeSend = document.createElement("button");
		freeSend.type = "button";
		freeSend.className = "popup-free-send";
		freeSend.textContent = verb === "quest" ? "send" : verb;
		const submitFree = (): void => {
			const command = popupFreeTextCommand(verb, freeInput.value);
			if (command === "") {
				freeInput.focus({ preventScroll: true });
				return;
			}
			if (this.actionsGeneration !== this.popupActionsGeneration) {
				this.closePopup(true);
				return;
			}
			this.closePopup(false);
			this.submitLine(command, "tap");
		};
		freeSend.addEventListener("click", submitFree);
		freeInput.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				submitFree();
			}
		});
		freeRow.append(freeLabel, freeInput, freeSend);
		dialog.appendChild(freeRow);

		const cancel = document.createElement("button");
		cancel.type = "button";
		cancel.className = "popup-cancel";
		cancel.textContent = "cancel";
		cancel.addEventListener("click", () => this.closePopup(true));
		dialog.appendChild(cancel);

		overlay.appendChild(dialog);
		this.popupOverlay = overlay;
		this.popupRoot.appendChild(overlay);
		const first = overlay.querySelector<HTMLButtonElement>(
			".popup-choice:not(:disabled)",
		);
		(first ?? freeInput).focus({ preventScroll: true });
	}

	private closePopup(refocus: boolean): void {
		if (this.popupOverlay === null) {
			return;
		}
		this.popupOverlay.remove();
		this.popupOverlay = null;
		const target = this.popupReturnFocus;
		this.popupReturnFocus = null;
		if (refocus && target !== null && target.isConnected && !target.hidden) {
			target.focus({ preventScroll: true });
		}
	}

	/** Keep Tab inside the popup dialog while it is open. */
	private trapPopupFocus(event: KeyboardEvent): void {
		if (this.popupOverlay === null) {
			return;
		}
		const focusable = Array.from(
			this.popupOverlay.querySelectorAll<HTMLElement>(
				'button:not(:disabled), input, [href], [tabindex]:not([tabindex="-1"])',
			),
		).filter((node) => !node.hidden);
		if (focusable.length === 0) {
			event.preventDefault();
			return;
		}
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	// -- Clickable lists ------------------------------------------------

	private renderClickableItems(plan?: ActionPlan): void {
		const panel = this.clickablePanel;
		panel.textContent = "";
		const items = this.clickableItems;
		const waiting = this.pendingRead !== null;
		const pauseShowing = waiting && isPressEnterPrompt(this.lastPrinted);
		if (items === null || pauseShowing || plan?.suppressClickablePanel === true) {
			// Buy/sell/store/retrieve rows became popup choices; the
			// panel only remains for spell/heal/gear lists.
			panel.hidden = true;
			return;
		}
		panel.hidden = false;
		panel.setAttribute(
			"aria-label",
			this.clickableTitle !== "" ? this.clickableTitle : "Choose an item",
		);

		const heading = document.createElement("div");
		heading.className = "clickable-heading";
		const title = document.createElement("span");
		title.className = "clickable-title";
		title.textContent = this.clickableTitle;
		heading.appendChild(title);
		if (items.length > 0) {
			const count = document.createElement("span");
			count.className = "clickable-count";
			count.textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
			heading.appendChild(count);
		}
		panel.appendChild(heading);

		if (items.length === 0) {
			const empty = document.createElement("div");
			empty.className = "clickable-empty";
			empty.textContent = "Nothing here.";
			panel.appendChild(empty);
			return;
		}

		const list = document.createElement("div");
		list.className = "clickable-list";
		for (const item of items) {
			list.appendChild(this.clickableRow(item, waiting));
		}
		panel.appendChild(list);
	}

	private clickableRow(item: ClickableItem, waiting: boolean): HTMLButtonElement {
		const row = document.createElement("button");
		row.type = "button";
		row.className = "clickable-row";
		const unavailable = item.disabled === true;
		// Disabled rows stay focusable-readable via aria-disabled
		// styling but use the real disabled attribute so keyboard /
		// touch cannot submit them; the reason is visible text.
		row.disabled = unavailable || !waiting;
		if (unavailable) {
			row.classList.add("clickable-row-disabled");
		}

		const label = document.createElement("span");
		label.className = "clickable-label";
		label.textContent = item.label;
		row.appendChild(label);

		if (item.detail !== undefined && item.detail.trim() !== "") {
			const detail = document.createElement("span");
			detail.className = "clickable-detail";
			detail.textContent = item.detail;
			row.appendChild(detail);
		}
		if (unavailable && item.disabledReason !== undefined && item.disabledReason.trim() !== "") {
			const reason = document.createElement("span");
			reason.className = "clickable-reason";
			reason.textContent = item.disabledReason;
			row.appendChild(reason);
		}

		const spoken = [
			item.label,
			item.detail?.trim() ? item.detail.trim() : "",
			unavailable
				? `unavailable${item.disabledReason?.trim() ? `: ${item.disabledReason.trim()}` : ""}`
				: "",
		]
			.filter((part) => part !== "")
			.join(", ");
		row.setAttribute("aria-label", unavailable ? spoken : `Send command: ${spoken}`);

		row.addEventListener("click", () => {
			if (unavailable || this.pendingRead === null || this.tapLock) {
				return;
			}
			// Freeze the whole list at once so a second tap lands on
			// a disabled row even before the re-render below.
			for (const other of this.clickablePanel.querySelectorAll("button")) {
				other.disabled = true;
			}
			row.classList.add("clickable-row-submitted");
			row.setAttribute("aria-busy", "true");
			this.submitLine(item.command, "tap");
		});
		return row;
	}

	// -- Visual map -------------------------------------------------------

	private renderMap(): void {
		const panel = this.mapPanel;
		panel.textContent = "";
		panel.classList.remove("map-collapsed");
		const sheetInstead = rightPanelMode(Settings.showMap, this.mapPeek,
			this.inventoryPanelActive, this.snapshot !== null,
			this.combatPanelActive) === "sheet";
		if (sheetInstead && this.snapshot !== null) {
			// Paper cut-out instead of the map: on the equip screen,
			// and full-time in the right column while the player
			// hides the map (show_map off). Same slot, so desktop
			// rail / mobile strip / landscape rail layout is the
			// map's own; the direction pad below never moves.
			panel.hidden = false;
			delete panel.dataset.kind;
			panel.classList.add("inventory-panel");
			panel.classList.toggle("sheet-panel",
				!this.inventoryPanelActive || this.combatPanelActive);
			panel.setAttribute(
				"aria-label",
				`Your gear: ${this.snapshot.name}`,
			);
			if (!this.inventoryPanelActive && !this.combatPanelActive) {
				panel.appendChild(this.mapToggleHeader("Show map", true));
			}
			panel.appendChild(buildInventoryPaper(this.snapshot));
			return;
		}
		panel.classList.remove("inventory-panel", "sheet-panel");
		const state = this.mapState;
		if (state === null) {
			panel.hidden = true;
			return;
		}
		panel.hidden = false;
		panel.dataset.kind = state.kind;
		panel.setAttribute("aria-label", `Map: ${state.title}`);
		panel.appendChild(this.mapToggleHeader(state.title, false));
		const viewport = document.createElement("div");
		viewport.className = "map-viewport";
		const grid = buildMapGrid(state);
		viewport.appendChild(grid);
		panel.appendChild(viewport);
		this.mapViewport = viewport;
		this.mapGrid = grid;
		// Auto-recenter whenever the player moves (or the world
		// changes): any manual pan is forgotten, camera back on
		// the player's tile.
		const cameraKey = `${state.kind}|${state.title}|`
			+ `${grid.dataset.currentCol ?? ""},${grid.dataset.currentRow ?? ""}`;
		if (cameraKey !== this.mapCameraKey) {
			this.mapCameraKey = cameraKey;
			this.mapPan = null;
		}
		this.attachMapDrag(viewport);
		this.fitMap();
		if (this.mapResizeObserver === null
				&& typeof ResizeObserver !== "undefined") {
			this.mapResizeObserver = new ResizeObserver(() => this.fitMap());
			this.mapResizeObserver.observe(panel);
		}

		const current = state.cells.find((cell) => cell.current === true);
		if (current?.label !== undefined && current.label.trim() !== "") {
			const here = document.createElement("div");
			here.className = "map-here";
			here.textContent = `You are here: ${current.label}`;
			panel.appendChild(here);
			this.fitMap();
		}
	}

	/**
	 * Map camera: zoom out to fit discovered bounds, but never
	 * below MAP_MIN_SCALE (readable floor) -- on a big floor the
	 * map instead centers on the player's tile and far tiles
	 * slide offscreen. Dragging pans (clamped); moving recenters.
	 */
	private fitMap(): void {
		const viewport = this.mapViewport;
		const grid = this.mapGrid;
		if (viewport === null || grid === null || !viewport.isConnected) {
			return;
		}
		const cols = Number(grid.dataset.cols ?? "0");
		const rows = Number(grid.dataset.rows ?? "0");
		if (cols <= 0 || rows <= 0) return;
		const panel = this.mapPanel;
		const header = panel.querySelector(".map-header");
		const here = panel.querySelector(".map-here");
		let availH = panel.clientHeight
			- (header?.getBoundingClientRect().height ?? 0)
			- (here?.getBoundingClientRect().height ?? 0) - 24;
		// Portrait phones: the strip is capped at 24dvh and its
		// height follows content, so fit against the cap itself.
		if (window.matchMedia("(max-width: 48rem) and (orientation: portrait)").matches) {
			availH = Math.min(availH > 0 ? availH : Infinity,
				window.innerHeight * 0.24 - 52);
		}
		const cam = mapCamera(cols, rows,
			Number(grid.dataset.currentCol ?? "0"),
			Number(grid.dataset.currentRow ?? "0"),
			viewport.clientWidth, availH > 40 ? availH : 0,
			this.mapPan);
		grid.style.setProperty("--map-scale", String(cam.scale));
		grid.style.setProperty("--map-x", cam.x + "px");
		grid.style.setProperty("--map-y", cam.y + "px");
		grid.classList.toggle("map-labels-compact", cam.labels === "compact");
		grid.classList.toggle("map-labels-icons", cam.labels === "icons");
		viewport.style.height = cam.viewHeight + "px";
		viewport.classList.toggle("map-pannable", cam.pannable);
		viewport.title = cam.pannable ? "Drag to pan the map" : "";
	}

	/** Drag/touch pan on the map viewport; clamped by mapCamera. */
	private attachMapDrag(viewport: HTMLElement): void {
		let startX = 0;
		let startY = 0;
		let baseX = 0;
		let baseY = 0;
		let dragging = false;
		viewport.addEventListener("pointerdown", (event) => {
			if (!viewport.classList.contains("map-pannable")) return;
			dragging = true;
			startX = event.clientX;
			startY = event.clientY;
			const grid = this.mapGrid;
			baseX = this.mapPan?.x
				?? parseFloat(grid?.style.getPropertyValue("--map-x") ?? "0");
			baseY = this.mapPan?.y
				?? parseFloat(grid?.style.getPropertyValue("--map-y") ?? "0");
			viewport.setPointerCapture(event.pointerId);
			viewport.classList.add("map-dragging");
		});
		viewport.addEventListener("pointermove", (event) => {
			if (!dragging) return;
			this.mapPan = {
				x: baseX + event.clientX - startX,
				y: baseY + event.clientY - startY,
			};
			this.fitMap();
		});
		const end = () => {
			dragging = false;
			viewport.classList.remove("map-dragging");
		};
		viewport.addEventListener("pointerup", end);
		viewport.addEventListener("pointercancel", end);
		// Double-click/tap snaps back to the player's tile.
		viewport.addEventListener("dblclick", () => {
			this.mapPan = null;
			this.fitMap();
		});
	}

	/**
	 * Header row for the right-column panel: map title + Hide map,
	 * or (paper sheet showing) just Show map. The toggle flips the
	 * persisted show_map setting and swaps panels instantly; the
	 * stored map state is kept, so showing restores it as-was.
	 */
	private mapToggleHeader(title: string, showingSheet: boolean): HTMLElement {
		const header = document.createElement("div");
		header.className = "map-header";
		if (!showingSheet) {
			const label = document.createElement("span");
			label.className = "map-title";
			label.textContent = title;
			header.appendChild(label);
		}
		const toggle = document.createElement("button");
		toggle.type = "button";
		toggle.className = "map-toggle";
		toggle.textContent = showingSheet ? "Show map" : "Hide map";
		toggle.setAttribute("aria-expanded", String(!showingSheet));
		toggle.setAttribute(
			"aria-label",
			showingSheet
				? "Show map instead of character sheet"
				: `Hide map: ${title} (shows character sheet)`,
		);
		toggle.addEventListener("click", () => {
			Settings.setShowMap(showingSheet ? "on" : "off");
			this.mapPeek = false;
			saveMapCollapsed(false);
			this.renderMap();
		});
		header.appendChild(toggle);
		return header;
	}

	private focusInput(): void {
		if (this.mainMenuState !== null) {
			// The menu covers the input row; focus its first
			// usable button so arrows + Enter work at once.
			if (window.matchMedia("(pointer: fine)").matches) {
				this.mainMenuEl
					.querySelector<HTMLButtonElement>(
						".menu-button:not(:disabled)")
					?.focus({ preventScroll: true });
			}
			return;
		}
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

/**
 * Top-bar trio button (Sheet / inventory / save & quit): from
 * index.html, or created inside #game-controls in the toolbar so
 * the trio keeps fixed positions even on an older page.
 */
function ensureTopButton(
	id: string,
	label: string,
	className: string,
	beforeId?: string,
): HTMLButtonElement {
	const existing = document.getElementById(id);
	if (existing instanceof HTMLButtonElement) {
		return existing;
	}
	const button = document.createElement("button");
	button.type = "button";
	button.id = id;
	button.className = `toolbar-button ${className}`;
	button.textContent = label;
	let controls = document.getElementById("game-controls");
	if (controls === null) {
		controls = document.createElement("span");
		controls.id = "game-controls";
		const toolbar = document.getElementById("toolbar");
		if (toolbar !== null) {
			toolbar.appendChild(controls);
		} else {
			document.body.appendChild(controls);
		}
	}
	// Stable slot even with an older index.html: quests lands
	// before inventory, never appended after save & quit.
	const before = beforeId === undefined
		? null
		: document.getElementById(beforeId);
	if (before !== null && before.parentElement === controls) {
		controls.insertBefore(button, before);
	} else {
		controls.appendChild(button);
	}
	return button;
}

/** Direction pad mount: from index.html, or created after #actions. */
function ensureDirectionPad(actionsRow: HTMLElement): HTMLElement {
	const existing = document.getElementById("direction-pad");
	if (existing !== null) {
		return existing;
	}
	const pad = document.createElement("nav");
	pad.id = "direction-pad";
	pad.setAttribute("aria-label", "Directions");
	actionsRow.after(pad);
	return pad;
}

/**
 * Time-of-day overlay mount: handed in, reused from index.html
 * (#time-icon), or created -- then (re)appended to #stage so
 * CSS can park it in the terminal's grid cell as an overlay
 * (grid-area: terminal; top-right; see rpg.css). Outside
 * #terminal on purpose: clearScreen empties the log and must
 * never take the icon with it. Starts hidden; setTimeOfDay
 * reveals it. Tap/click toggles the tiny label span (hover
 * gets the same text via the title tooltip); the toggle is
 * wired once, on the element itself, so reusing the element
 * can never double-toggle.
 */
function ensureTimeIcon(
	terminal: HTMLElement,
	handedIn?: HTMLElement,
): HTMLElement {
	let icon = handedIn ?? document.getElementById("time-icon");
	if (icon === null) {
		icon = document.createElement("button");
		icon.id = "time-icon";
	}
	if (icon instanceof HTMLButtonElement) {
		icon.type = "button";
	} else {
		// A handed-in / older-page non-button still needs to be
		// tappable and keyboard-operable like the button is.
		icon.setAttribute("role", "button");
		icon.tabIndex = 0;
	}
	icon.hidden = true;
	icon.setAttribute("aria-expanded", "false");
	let art = icon.querySelector<HTMLElement>(".time-icon-art");
	if (art === null) {
		art = document.createElement("span");
		art.className = "time-icon-art";
		art.setAttribute("aria-hidden", "true");
		icon.appendChild(art);
	}
	let label = icon.querySelector<HTMLElement>(".time-icon-label");
	if (label === null) {
		label = document.createElement("span");
		label.className = "time-icon-label";
		label.hidden = true;
		icon.appendChild(label);
	}
	if (icon.dataset.timeIconWired !== "1") {
		icon.dataset.timeIconWired = "1";
		const toggleLabel = (): void => {
			const span = icon.querySelector<HTMLElement>(".time-icon-label");
			if (span === null || icon.hidden) {
				return;
			}
			span.hidden = !span.hidden;
			icon.setAttribute("aria-expanded", String(!span.hidden));
			icon.classList.toggle("time-icon-label-open", !span.hidden);
		};
		icon.addEventListener("click", toggleLabel);
		if (!(icon instanceof HTMLButtonElement)) {
			icon.addEventListener("keydown", (event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					toggleLabel();
				}
			});
		}
	}
	const stage = document.getElementById("stage")
		?? terminal.parentElement
		?? document.body;
	stage.appendChild(icon);
	return icon;
}

/** Narrator badge mount: created/reused, parked in #stage like
 * the time icon (outside #terminal so clearScreen keeps it). */
function ensureNarratorBadge(
	terminal: HTMLElement,
	handedIn?: HTMLElement,
): HTMLElement {
	let badge = handedIn ?? document.getElementById("narrator-badge");
	if (badge === null) {
		badge = document.createElement("div");
		badge.id = "narrator-badge";
	}
	badge.hidden = true;
	badge.setAttribute("role", "status");
	if (badge.querySelector(".narrator-badge-icon") === null) {
		const icon = document.createElement("span");
		icon.className = "narrator-badge-icon";
		icon.setAttribute("aria-hidden", "true");
		badge.appendChild(icon);
	}
	if (badge.querySelector(".narrator-badge-label") === null) {
		const label = document.createElement("span");
		label.className = "narrator-badge-label";
		badge.appendChild(label);
	}
	const stage = document.getElementById("stage")
		?? terminal.parentElement
		?? document.body;
	stage.appendChild(badge);
	return badge;
}

/** Context-popup mount point: from index.html, or at body end. */
function ensureMainMenu(): HTMLElement {
	const existing = document.getElementById("main-menu");
	if (existing !== null) {
		return existing;
	}
	const el = document.createElement("section");
	el.id = "main-menu";
	el.hidden = true;
	document.body.appendChild(el);
	return el;
}

function ensurePopupRoot(): HTMLElement {
	const existing = document.getElementById("popup-root");
	if (existing !== null) {
		return existing;
	}
	const root = document.createElement("div");
	root.id = "popup-root";
	document.body.appendChild(root);
	return root;
}

/** Modal mount point: from index.html, or created at body end. */
function ensureSheetModalRoot(): HTMLElement {
	const existing = document.getElementById("sheet-modal-root");
	if (existing !== null) {
		return existing;
	}
	const root = document.createElement("div");
	root.id = "sheet-modal-root";
	document.body.appendChild(root);
	return root;
}

/** Find a panel by id, creating it beside its anchor if absent. */
function ensurePanel(
	id: string,
	anchor: HTMLElement,
	position: "before" | "after",
): HTMLElement {
	const existing = document.getElementById(id);
	if (existing !== null) {
		return existing;
	}
	const panel = document.createElement(id === "map-panel" ? "aside" : "section");
	panel.id = id;
	panel.hidden = true;
	if (position === "before") {
		anchor.before(panel);
	} else if (anchor.parentElement !== null && anchor.parentElement.id === "stage") {
		anchor.after(panel);
	} else {
		// No #stage wrapper (older index.html): put the map after the
		// terminal; CSS still lays it out as a strip/panel by id.
		anchor.after(panel);
	}
	return panel;
}

/**
 * What occupies the right column: the map, or the tiny paper
 * sheet (equip screen always; full-time while the map is hidden,
 * except a typed-"map" peek). No snapshot = no sheet to show.
 * Exported for tests.
 */
export function rightPanelMode(showMap: boolean, mapPeek: boolean,
	inventoryPanelActive: boolean, hasSnapshot: boolean,
	combatPanelActive = false): "map" | "sheet" {
	return hasSnapshot && (combatPanelActive || inventoryPanelActive
		|| (!showMap && !mapPeek))
		? "sheet" : "map";
}

/** Clear the legacy collapsed-map preference (superseded by show_map). */
function saveMapCollapsed(collapsed: boolean): void {
	try {
		window.localStorage.setItem(MAP_COLLAPSED_PREF_KEY, collapsed ? "1" : "0");
	} catch {
		// Preference just won't persist; the toggle still works.
	}
}

/** Normalize an exit name ("N", "north", "NORTH") to a direction. */
export function normalizeExit(exit: string): "north" | "south" | "east" | "west" | null {
	switch (exit.trim().toLowerCase()) {
		case "north":
		case "n":
			return "north";
		case "south":
		case "s":
			return "south";
		case "east":
		case "e":
			return "east";
		case "west":
		case "w":
			return "west";
		default:
			return null;
	}
}

/** Spoken description of one map cell, for aria-labels. */
export function describeMapCell(cell: MapCell): string {
	const parts: string[] = [];
	if (cell.current === true) {
		parts.push("You are here");
	}
	parts.push(
		cell.label?.trim() ? cell.label.trim() : cell.kind?.trim() ? cell.kind.trim() : "Discovered area",
	);
	if (cell.enemyState === "live") {
		parts.push("live enemy");
	} else if (cell.enemyState === "dead") {
		parts.push("dead enemy");
	}
	const exits = (cell.exits ?? [])
		.map(normalizeExit)
		.filter((exit): exit is NonNullable<typeof exit> => exit !== null);
	if (exits.length > 0) {
		parts.push(`exits ${[...new Set(exits)].join(", ")}`);
	}
	return parts.join(": ");
}

/**
 * Render discovered cells on their x/y grid (y southward, so rows
 * run north-to-south). Undiscovered space is blank spacers that keep
 * the geometry honest without inventing rooms. Connections: a cell
 * with `exits` gets edge ticks toward each exit; without exit data,
 * edges shared with a discovered neighbour are shaded as connected.
 */
/** Natural map cell size: identical at every zoom, every map. */
export const MAP_CELL_PX = 54;
export const MAP_GAP_PX = 3;

export interface MapFit {
	scale: number;
	width: number;
	height: number;
	labels: "full" | "compact" | "icons";
}

/**
 * Readable zoom floor: cells never render smaller than
 * 54 * 0.58 ~= 31px. Bigger maps pan instead of shrinking.
 */
export const MAP_MIN_SCALE = 0.58;

export interface MapCamera extends MapFit {
	/** Grid translate offsets inside the viewport, px. */
	x: number;
	y: number;
	/** Viewport height to reserve, px. */
	viewHeight: number;
	/** True when scaled bounds overflow the viewport. */
	pannable: boolean;
}

function clampPan(offset: number, scaled: number, avail: number): number {
	if (avail <= 0 || scaled <= avail) {
		// Whole axis fits: center it, ignore pan on that axis.
		return avail > 0 ? (avail - scaled) / 2 : 0;
	}
	// Overflow: never pan past either edge (no blank gutters
	// bigger than the overflow itself).
	return Math.min(0, Math.max(avail - scaled, offset));
}

/**
 * Camera for the fixed-cell map: uniform zoom-out fit with a
 * readable floor. When bounds fit, they center; when they do
 * not, scale stops at MAP_MIN_SCALE and the view centers on
 * the player's tile (currentCol/currentRow, 0-based in bounds),
 * clamped to the map edges. An explicit pan offset (drag)
 * overrides centering, still clamped.
 */
export function mapCamera(cols: number, rows: number,
	currentCol: number, currentRow: number,
	availW: number, availH: number,
	pan?: { x: number; y: number } | null): MapCamera {
	const naturalW = cols * MAP_CELL_PX + (cols - 1) * MAP_GAP_PX;
	const naturalH = rows * MAP_CELL_PX + (rows - 1) * MAP_GAP_PX;
	let scale = 1;
	if (availW > 0) scale = Math.min(scale, availW / naturalW);
	if (availH > 0) scale = Math.min(scale, availH / naturalH);
	scale = Math.max(MAP_MIN_SCALE, scale);
	const width = naturalW * scale;
	const height = naturalH * scale;
	const viewHeight = availH > 0 ? Math.min(availH, height) : height;
	// Player tile center in scaled grid coordinates.
	const cell = (MAP_CELL_PX + MAP_GAP_PX) * scale;
	const playerCx = currentCol * cell + MAP_CELL_PX * scale / 2;
	const playerCy = currentRow * cell + MAP_CELL_PX * scale / 2;
	const x = clampPan(pan?.x ?? availW / 2 - playerCx, width, availW);
	const y = clampPan(pan?.y ?? viewHeight / 2 - playerCy,
		height, viewHeight);
	return {
		scale,
		width,
		height,
		x,
		y,
		viewHeight,
		pannable: width > availW + 0.5 || height > viewHeight + 0.5,
		labels: scale >= 0.72 ? "full" : scale >= 0.5 ? "compact" : "icons",
	};
}

/** Back-compat fit summary (camera centered on bounds). */
export function mapFit(cols: number, rows: number,
	availW: number, availH: number): MapFit {
	const cam = mapCamera(cols, rows, (cols - 1) / 2, (rows - 1) / 2,
		availW, availH);
	return { scale: cam.scale, width: cam.width, height: cam.height,
		labels: cam.labels };
}

function buildMapGrid(state: MapState): HTMLElement {
	const grid = document.createElement("div");
	grid.className = "map-grid";
	grid.setAttribute("role", "img");
	const current = state.cells.find((cell) => cell.current === true);
	grid.setAttribute(
		"aria-label",
		`${state.title} map, ${state.cells.length} discovered ` +
			`${state.cells.length === 1 ? "place" : "places"}` +
			(current?.label ? `, you are at ${current.label}` : ""),
	);
	if (state.cells.length === 0) {
		const empty = document.createElement("div");
		empty.className = "map-empty";
		empty.textContent = "Nothing discovered yet.";
		grid.appendChild(empty);
		return grid;
	}

	const byCoord = new Map<string, MapCell>();
	for (const cell of state.cells) {
		const key = `${cell.x},${cell.y}`;
		const existing = byCoord.get(key);
		// A party marker sharing the player's tile must not bury
		// the current cell (its highlight/exits); markers merge
		// into labels host-side, this is the belt to that brace.
		if (existing?.current === true && cell.current !== true) continue;
		byCoord.set(key, cell);
	}
	const xs = state.cells.map((cell) => cell.x);
	const ys = state.cells.map((cell) => cell.y);
	const minX = Math.min(...xs);
	const maxX = Math.max(...xs);
	const minY = Math.min(...ys);
	const maxY = Math.max(...ys);
	grid.style.setProperty("--map-cols", String(maxX - minX + 1));
	grid.dataset.cols = String(maxX - minX + 1);
	grid.dataset.rows = String(maxY - minY + 1);
	if (current !== undefined) {
		grid.dataset.currentCol = String(current.x - minX);
		grid.dataset.currentRow = String(current.y - minY);
	}

	for (let y = minY; y <= maxY; y++) {
		for (let x = minX; x <= maxX; x++) {
			const cell = byCoord.get(`${x},${y}`);
			if (cell === undefined) {
				const spacer = document.createElement("div");
				spacer.className = "map-cell map-cell-empty";
				spacer.setAttribute("aria-hidden", "true");
				grid.appendChild(spacer);
				continue;
			}
			grid.appendChild(buildMapCell(cell, byCoord));
		}
	}
	return grid;
}

function buildMapCell(
	cell: MapCell,
	byCoord: ReadonlyMap<string, MapCell>,
): HTMLElement {
	const element = document.createElement("div");
	element.className = "map-cell";
	if (cell.kind !== undefined && cell.kind.trim() !== "") {
		element.classList.add(`map-kind-${slugifyKind(cell.kind)}`);
	}
	if (cell.current === true) {
		element.classList.add("map-cell-current");
	}
	if (cell.enemyState === "live" || cell.enemyState === "dead") {
		element.classList.add(`map-enemy-${cell.enemyState}`);
	}
	element.title = describeMapCell(cell);
	element.setAttribute("aria-label", describeMapCell(cell));

	// Connection edges: explicit exits win; else shade shared edges.
	const exits = new Set(
		(cell.exits ?? [])
			.map(normalizeExit)
			.filter((exit): exit is NonNullable<typeof exit> => exit !== null),
	);
	const neighbours: Array<["north" | "south" | "east" | "west", number, number]> = [
		["north", cell.x, cell.y - 1],
		["south", cell.x, cell.y + 1],
		["east", cell.x + 1, cell.y],
		["west", cell.x - 1, cell.y],
	];
	for (const [direction, nx, ny] of neighbours) {
		const connected =
			exits.size > 0 ? exits.has(direction) : byCoord.has(`${nx},${ny}`);
		if (connected) {
			element.classList.add(`map-exit-${direction}`);
		}
	}

	const icon = document.createElement("span");
	icon.className = "map-cell-icon";
	icon.setAttribute("aria-hidden", "true");
	icon.textContent =
		cell.current === true
			? "@"
			: cell.icon?.trim()
				? cell.icon.trim()
				: defaultMapIcon(cell);
	element.appendChild(icon);

	if (cell.label !== undefined && cell.label.trim() !== "") {
		const label = document.createElement("span");
		label.className = "map-cell-label";
		label.textContent = cell.label;
		element.appendChild(label);
	}
	return element;
}

function defaultMapIcon(cell: MapCell): string {
	switch (slugifyKind(cell.kind ?? "")) {
		case "shop":
		case "merchant":
			return "$";
		case "inn":
			return "⌂";
		case "bank":
			return "§";
		case "church":
		case "healer":
			return "+";
		case "dungeon":
		case "entrance":
		case "stairs":
		case "stairs-down":
			return "▼";
		case "stairs-up":
			return "▲";
		case "boss":
			return "☠";
		case "treasure":
		case "loot":
			return "◆";
		case "npc":
			return "☺";
		case "well":
			return "○";
		case "graveyard":
			return "†";
		case "gate":
			return "⌖";
		default:
			return "·";
	}
}

function slugifyKind(kind: string): string {
	return kind
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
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
	/**
	 * Normalized ?seed= value (word or numeric), or null when
	 * absent/empty. Trailing slashes and leftover percent-
	 * encoding are stripped (`?seed=Velior/` is "Velior"), so
	 * the hash, town name, seed display, and share link all
	 * agree on the same seed.
	 */
	seed: string | null;
	/** ?combat-test present (and not explicitly false/0). */
	combatTest: boolean;
}

/** Parse the page's query string: ?seed=<word|number>&combat-test */
export function parseLaunchParams(search: string): LaunchParams {
	const params = new URLSearchParams(search);
	const rawSeed = params.get("seed");
	const normalized = rawSeed === null ? "" : normalizeSeedInput(rawSeed);
	const seed = normalized !== "" ? normalized : null;
	const rawCombat = params.get("combat-test");
	const combatTest =
		rawCombat !== null && rawCombat !== "false" && rawCombat !== "0";
	return { seed, combatTest };
}

/**
 * Shareable URL for a seeded run, based on the current page
 * URL: canonical /rpg/ path (trailing slash), normalized seed
 * (`Velior/` shares as `?seed=Velior`), percent-encoded by
 * URLSearchParams, combat-test dropped.
 */
export function shareLinkForSeed(baseUrl: string, seed: string): string {
	const url = new URL(baseUrl);
	if (!url.pathname.endsWith("/")) {
		url.pathname += "/";
	}
	const normalized = normalizeSeedInput(seed);
	if (normalized === "") {
		url.searchParams.delete("seed");
	} else {
		url.searchParams.set("seed", normalized);
	}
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
		throw new Error("That file is not a Coin, Grave & Dungeon save bundle.");
	}
	const bundle = parsed as { app?: unknown; saves?: unknown };
	if (bundle.app !== "text-based-rpg" || typeof bundle.saves !== "object" || bundle.saves === null) {
		throw new Error("That file is not a Coin, Grave & Dungeon save bundle.");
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
