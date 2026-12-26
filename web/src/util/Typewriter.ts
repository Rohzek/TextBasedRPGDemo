import { RPGGame } from "../RPGGame.js";
import { Style } from "./Style.js";

/**
 * Output facade kept from the original code. Engine classes (character
 * level-ups, combat narration) print through here, and it delegates to
 * whichever GameIO front end is active, so the game logic itself
 * never touches the DOM. The typewriter effect lives in the front end.
 *
 * Description rendering can push a per-block delay override (dynamic
 * text speed, see DynamicText): while pushed, every Type in the block
 * renders at that delay via GameIO.printAtSpeed. Push/pop in a
 * try/finally pair. TypeInstant ignores the override and stays instant.
 *
 * Async transform: Type/TypeAtSpeed/TypeInstant return Promise<void>
 * and callers await them. The Typewriter -> RPGGame import cycle is
 * runtime-safe: RPGGame.io() is only called when printing, never at
 * module initialization.
 */
export class Typewriter
{
	private static readonly DELAY_OVERRIDES: number[] = [];

	/**
	 * Optional transcript listener (multiplayer prototype): the host
	 * mirrors every printed line to party guests as the shared log.
	 * Null in solo play; never set by guests.
	 */
	static onPrint: ((message: string) => void) | null = null;

	/** Render the following block at this per-character delay. */
	static pushDelay(delayMs: number): void
	{
		Typewriter.DELAY_OVERRIDES.push(Math.max(0, delayMs));
	}

	/** End a pushDelay block, restoring the outer delay. */
	static popDelay(): void
	{
		Typewriter.DELAY_OVERRIDES.pop();
	}

	static async Type(): Promise<void>;
	static async Type(message: string): Promise<void>;
	/** Print with a semantic color style (see Style). */
	static async Type(message: string, style: Style): Promise<void>;
	static async Type(message = "", style: Style = Style.DEFAULT): Promise<void>
	{
		Typewriter.onPrint?.(message);
		const io = RPGGame.io();
		const override = Typewriter.DELAY_OVERRIDES.length > 0
			? Typewriter.DELAY_OVERRIDES[Typewriter.DELAY_OVERRIDES.length - 1]
			: undefined;
		if (override !== undefined && io.printAtSpeed)
		{
			await io.printAtSpeed(message, style, override);
		} else
		{
			await io.print(message, style);
		}
	}

	/**
	 * Print at an explicit per-character delay (dynamic text speed
	 * on tile/room descriptions; see DynamicText).
	 */
	static async TypeAtSpeed(message: string, style: Style, delayMs: number): Promise<void>
	{
		Typewriter.onPrint?.(message);
		const io = RPGGame.io();
		if (io.printAtSpeed)
		{
			await io.printAtSpeed(message, style, delayMs);
		} else
		{
			// Java GameIO default: printAtSpeed falls back to print.
			await io.print(message, style);
		}
	}

	/** Print at once, no typewriter delay (lists, stock screens). */
	static async TypeInstant(message: string, style: Style): Promise<void>
	{
		Typewriter.onPrint?.(message);
		const io = RPGGame.io();
		if (io.printInstant)
		{
			await io.printInstant(message, style);
		} else
		{
			// Java GameIO default: printInstant falls back to print.
			await io.print(message, style);
		}
	}
}
