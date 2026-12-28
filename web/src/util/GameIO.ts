import type { CharacterSnapshot } from "../game/CharacterSnapshot.js";
import type { Style } from "./Style.js";

/**
 * The seam between the game and whatever front end is presenting it.
 *
 * The downloadable app uses ConsoleIO. The web version implements
 * the same idea in TypeScript: the engine emits lines of text and
 * asks for a line of input, and the page renders that as a terminal.
 * Game logic should talk to this interface (via Typewriter for
 * output) instead of reaching for the DOM directly.
 *
 * Async transform (see CONTRACT.md): print methods return
 * `Promise<void>` because typewriter rendering is async in the
 * browser, and `readLine` resolves when the player submits a line.
 * Every engine function that prints or reads is async and awaits.
 *
 * `printInstant`, `printAtSpeed`, and `interactive` were Java
 * default methods; they are optional here, and Typewriter falls
 * back exactly like the Java defaults when a front end omits them.
 */
export interface GameIO
{
	/** Print one message (a line, possibly containing newlines). */
	print(message: string, style?: Style): Promise<void>;

	/**
	 * Print immediately, skipping any typewriter effect. For lists the
	 * player scans (merchant stock), where per-character delay is pain.
	 * Default (in Typewriter): same as print.
	 */
	printInstant?(message: string, style?: Style): Promise<void>;

	/**
	 * Print with an explicit per-character typewriter delay (0 =
	 * instant), overriding the base speed setting for this block.
	 * The engine uses it for dynamic text speed on descriptions
	 * (see DynamicText); the front end just renders at the
	 * delay it is handed, which is the whole web-port contract.
	 * Default (in Typewriter): same as print.
	 */
	printAtSpeed?(message: string, style: Style, delayMs: number): Promise<void>;

	/** Read one line of input, or resolve null on end-of-input. */
	readLine(): Promise<string | null>;

	/** Clear the display, if the front end supports it. */
	clearScreen(): void | Promise<void>;

	/** Set the window/tab title, if the front end supports it. */
	setTitle(title: string): void | Promise<void>;

	/**
	 * True when a human is at a terminal. Scene pauses ("press Enter")
	 * are skipped for piped/scripted input so scripts don't need blank
	 * lines; interactive players always get them. Default: true.
	 */
	interactive?(): boolean;

	/**
	 * Optional tap-button row (web only): the engine sets the current
	 * action commands, and buttons submit that exact command string.
	 * Front ends without buttons simply omit this; text input still
	 * works everywhere.
	 */
	setActions?(actions: string[]): void;

	/**
	 * Optional clickable item list (web only): shop stock, spells,
	 * heal amounts, inn-room storage/pack. Each item submits its
	 * exact typed command; disabled items render unclickable with
	 * their reason. Null clears the list when leaving the context.
	 */
	setClickableItems?(title: string, items: ClickableItem[] | null): void;

	/**
	 * Optional discovered-places map (web only), emitted whenever
	 * the player is in town or the dungeon and show_map is on;
	 * null otherwise (title, creation, map off). Cells are
	 * discovered places only -- never undiscovered rooms/tiles.
	 */
	setMap?(state: MapState | null): void;

	/**
	 * Optional character-sheet snapshot (web only), pushed whenever
	 * the engine emits the town/dungeon map panel and null where it
	 * clears panels (title, creation). Front ends with a sheet /
	 * inventory modal keep the latest value; see
	 * game/CharacterSnapshot.ts for the shape. Plain data, fresh
	 * object each push.
	 */
	setCharacterSnapshot?(snapshot: CharacterSnapshot | null): void;

	/**
	 * Optional inventory/equip paper panel (web only): true while
	 * the equip screen is open, so the front end can swap its map
	 * panel for the paper cut-out panel (current HP/AC/gear from
	 * the latest snapshot) and restore the map afterwards.
	 */
	setInventoryPanel?(active: boolean): void;

	/**
	 * Optional combat panel (web only, 0.7.1): true for the whole
	 * encounter -- including a free pre-combat throw -- so the
	 * front end deliberately swaps its map panel for the character
	 * sheet (live HP/AC/gear) and swaps back when combat ends.
	 * The stored map state is untouched either way.
	 */
	setCombatPanel?(active: boolean): void;

	/**
	 * Optional: drop lines submitted before the engine asked for
	 * one (type-ahead / an Enter pressed while text was still
	 * typing). The engine calls this right before a "Press Enter
	 * to continue..." pause so a stale queued Enter cannot clear
	 * dialogue the player never got to read. Front ends with an
	 * input queue should clear it here.
	 */
	discardQueuedInput?(): void;

	/**
	 * Capability: print the character name/stats header line in the
	 * chat (town/dungeon pages). Web pages show stats in the sheet
	 * panel instead, so the engine treats an omitted flag as false
	 * here (the Java console default is true); combat keeps its own
	 * status lines either way. Return true to restore the line.
	 */
	printsCharacterHeader?(): boolean;

	/**
	 * Capability: print action-options lists ("[shop / talk / ...]",
	 * "Actions: ...") in the chat. Web pages render buttons instead,
	 * so the engine treats an omitted flag as false here (the Java
	 * console default is true). Typed "help" still lists commands,
	 * and setActions still receives every list either way.
	 */
	printsActionOptions?(): boolean;

	/**
	 * Optional context choices for UI popups: examinables, NPCs,
	 * items, and spells on the current screen, each with the exact
	 * typed command a tap should submit. Null clears. Populated at
	 * town tiles, the inn room, dungeon rooms, and service screens
	 * (shop/bank/inn/spell shop/church/equip).
	 */
	setContextChoices?(choices: ContextChoice[] | null): void;

	/**
	 * Optional time-of-day indicator (web only): the engine pushes
	 * the current phase ("dawn" / "morning" / "noon" / "afternoon"
	 * / "dusk" / "night") with a human label ("dusk, day 3") and
	 * the front end shows a small overlay icon for it; null hides
	 * the icon (title, creation, no clock running). Purely a
	 * display seam -- it never submits input or displaces layout.
	 */
	setTimeOfDay?(info: { phase: string; label: string } | null): void;

	/**
	 * Optional dice popup (web only): show the die/dice for a
	 * player roll, wait for the player's click to roll (calling
	 * request.roll() exactly once at that click), animate, show
	 * the exact faces/total, then a Continue button resolves
	 * with that same result. Front ends without it omit this
	 * and rolls resolve instantly as before.
	 */
	rollDice?(request: DiceRequest): Promise<DiceResult>;

	/**
	 * Optional real main-menu screen (web/standalone): the engine
	 * hands the front end the title state and the front end renders
	 * a proper menu (art, Continue / New / Multiplayer / Settings)
	 * whose buttons submit the same typed commands the text title
	 * always accepted ("new", a character name, "host party",
	 * "join party", "settings", "manage saves", "quit"). Null
	 * hides it when leaving the title for a submenu or the game.
	 * Front ends without it omit this and get the text title.
	 */
	setMainMenu?(state: MainMenuState | null): void;

	/**
	 * Optional clean graphical sub-menu page (Settings, Manage
	 * Saves) over the same backdrop as the main menu. Buttons
	 * submit the exact typed commands the text screens accept.
	 * Null hides the page. Front ends without it omit this and
	 * the engine renders the classic text screens instead.
	 */
	setMenuPage?(state: MenuPageState | null): void;
}

/** Title-screen state for a graphical main menu (see GameIO). */
export interface MainMenuState {
	version: string;
	/** Saved character names, in save order. */
	savedCharacters: string[];
	/** Quiet narrator status line, or null when narrator is off. */
	narratorStatus: string | null;
	/** Standalone has no quit button (window close is the exit). */
	standalone: boolean;
	/** Town feature update is waiting on the title screen. */
	townFeatureUpdate: boolean;
}

/** One rolled die set: individual faces plus modified total. */
export interface DiceResult {
	faces: number[]; raw: number; total: number; count: number; size: number;
}

/** A player roll the front end may present as a popup. */
export interface DiceRequest {
	label: string;
	notation: string;
	count: number;
	size: number;
	color: string;
	roll: () => DiceResult;
}

/** One popup choice; kind is examinable/npc/item/spell. */
export interface ContextChoice { kind: string; label: string; command: string; detail?: string; disabled?: boolean; disabledReason?: string; }

/** Web default: no stats header line in chat (see GameIO). */
export function printsCharacterHeader(io: GameIO): boolean {
	return io.printsCharacterHeader?.() ?? false;
}

/** Web default: no action-options lists in chat (see GameIO). */
export function printsActionOptions(io: GameIO): boolean {
	return io.printsActionOptions?.() ?? false;
}

/** One clickable row; command is the exact typed equivalent. */
export interface ClickableItem { label: string; detail?: string; command: string; disabled?: boolean; disabledReason?: string; }

/** One discovered map cell. exits are direction labels ("north"...). */
/** enemyState (0.6.0): live enemy = red, dead enemy = blue. */
export interface MapCell { x: number; y: number; label?: string; icon?: string; current?: boolean; kind?: string; exits?: string[]; enemyState?: 'live'|'dead'; }

/** Discovered-only map for the town or the current dungeon floor. */
export interface MapState { kind: 'town'|'dungeon'|'woods'; title: string; cells: MapCell[]; }

/** One button on a graphical sub-menu page (see GameIO). */
export interface MenuPageButton {
	label: string;
	/** Typed command submitted on click. */
	command: string;
	detail?: string;
	disabled?: boolean;
	/** Current value of a setting (highlighted). */
	selected?: boolean;
	secondary?: boolean;
	/** Destructive confirmation (red). */
	danger?: boolean;
}

export interface MenuPageSection {
	heading: string;
	detail?: string;
	buttons: MenuPageButton[];
}

/** Graphical sub-menu page state (see GameIO.setMenuPage). */
export interface MenuPageState {
	title: string;
	/** Plain information lines above the sections. */
	info?: string[];
	/** Result of the last action, shown above the sections. */
	notice?: string | null;
	sections: MenuPageSection[];
	footerButtons?: MenuPageButton[];
	/** Command Escape submits (usually "back" / "cancel"). */
	escapeCommand?: string;
}
