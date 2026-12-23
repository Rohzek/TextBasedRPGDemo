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
}
