import { Game } from "./game/Game.js";
import { Town } from "./game/town/Town.js";
import type { GameIO } from "./util/GameIO.js";
import { Rng } from "./util/Rng.js";
import { SeedHash } from "./util/SeedHash.js";
import { Settings } from "./util/Settings.js";
import { Style } from "./util/Style.js";
import { Typewriter } from "./util/Typewriter.js";
import { Storage } from "./util/savegame/SaveStorage.js";

/**
 * Entry point for the web version. The game itself lives in Game;
 * this class only wires up the front end, settings, save discovery,
 * and options. main.ts reads ?seed= / combat-test from the page and
 * calls main(); there is no process/argv in the browser.
 */
export class RPGGame {
	public static readonly GAME_NAME = "Coin, Grave & Dungeon";
	public static readonly VERSION = "0.10.2-alpha";

	private static currentIO: GameIO | null = null;

	public static io(): GameIO {
		if (RPGGame.currentIO === null) {
			throw new Error("RPGGame.setIO() must be called before io()");
		}
		return RPGGame.currentIO;
	}

	public static setIO(newIO: GameIO): void {
		RPGGame.currentIO = newIO;
	}

	/** True when the game ran and the player quit (web: go home);
	 *  false when it never started (empty seed). */
	public static async main(opts?: { seed?: string; combatTest?: boolean }): Promise<boolean> {
		if (opts?.seed !== undefined) {
			const seed = SeedHash.parseSeed(opts.seed);
			if (seed === null) {
				await Typewriter.Type("That seed is empty -- pick a word or a number, or leave it off.");
				return false;
			}
			Rng.seed(seed);
			// A word seed also names a brand-new town
			// (?seed=Meadowhelm); an existing town is never
			// renamed. Numeric seeds clear it.
			Town.setSeedTownName(SeedHash.townNameFromSeed(opts.seed));
		}

		const io = RPGGame.io();
		io.setTitle(RPGGame.GAME_NAME + " " + RPGGame.VERSION);
		Settings.Check();

		const saves = Storage.current.characterNames();

		io.clearScreen();
		await new Game(io, saves, opts?.combatTest ?? false).StartGame();
		await RPGGame.farewell(io);
		return true;
	}

	/**
	 * Final farewell. Pauses for Enter on interactive front ends so
	 * the text can be read; scripted input auto-skips.
	 */
	public static async farewell(io: GameIO): Promise<void> {
		await Typewriter.Type("\nThanks for playing!");
		if (io.interactive?.() ?? true) {
			await Typewriter.Type("Press Enter to continue...", Style.COMMAND);
			await io.readLine();
		}
	}

	public static DeleteSave(character: string): void {
		Storage.current.deleteCharacter(character);
	}

	public static clrscr(): void {
		RPGGame.io().clearScreen();
	}
}
