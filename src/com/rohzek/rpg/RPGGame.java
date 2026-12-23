package com.rohzek.rpg;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import com.rohzek.rpg.game.Game;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.util.AppPaths;
import com.rohzek.rpg.util.ConsoleIO;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.SeedHash;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Typewriter;

/**
 * Entry point for the downloadable app. The game itself lives in
 * {@link Game}; this class only wires up the console front end, settings,
 * save discovery, and command-line options:
 *
 * <pre>
 *   --seed &lt;seed&gt;     reproducible randomness (tests, bug reports);
 *                         a number, or a word hashed by SeedHash
 *                         (e.g. --seed 42, --seed Meadowhelm)
 *   --combat-test       the original spawn-any-enemy combat test loop
 *   --home &lt;path&gt;     where settings/ and characters/ live
 *                         (default: next to the jar, see AppPaths)
 *   --help              show usage
 * </pre>
 */
public class RPGGame
{
	public static final String GAME_NAME = "RPG";
	public static final String VERSION = "0.4.0-alpha";

	private static GameIO io = new ConsoleIO();

	public static GameIO io()
	{
		return io;
	}

	public static void setIO(GameIO newIO)
	{
		io = newIO;
	}

	public static void main(String[] args)
	{
		boolean combatTest = false;
		for (int i = 0; i < args.length; i++)
		{
			switch (args[i])
			{
			case "--seed":
				if (i + 1 >= args.length)
				{
					System.out.println("--seed needs a value: a number or a word,"
							+ " e.g. --seed 42 or --seed Meadowhelm (try --help)");
					return;
				}
				try
				{
					String seedText = args[++i];
					Rng.seed(SeedHash.parseSeed(seedText));
					// A word seed also names a brand-new town
					// (--seed Meadowhelm); an existing town is
					// never renamed. Numeric seeds clear it.
					Town.setSeedTownName(
							SeedHash.townNameFromSeed(seedText));
				} catch (IllegalArgumentException e)
				{
					System.out.println(e.getMessage() + " (try --help)");
					return;
				}
				break;
			case "--home":
				if (i + 1 < args.length)
				{
					System.setProperty("rpg.home", args[++i]);
				}
				break;
			case "--combat-test":
				combatTest = true;
				break;
			case "--help":
			case "-h":
				System.out.println("Usage: java -jar TextBasedRPGDemo.jar [--seed <seed>] [--home <path>] [--combat-test]");
				System.out.println("--seed takes a number (--seed 42) or a word (--seed Meadowhelm);");
				System.out.println("the same seed makes the same run, here and in the web version.");
				System.out.println("A word seed also names a brand-new town: --seed Meadowhelm");
				System.out.println("founds Meadowhelm (an existing town keeps its name).");
				System.out.println("Saves and settings live next to the jar unless --home says otherwise.");
				return;
			default:
				System.out.println("Unknown option: " + args[i] + " (try --help)");
				return;
			}
		}

		io.setTitle("RPG " + VERSION);
		Settings.Check();

		List<Path> saves = findSaves(AppPaths.charactersDir());

		io.clearScreen();
		new Game(io, saves, combatTest).StartGame();
		farewell(io);
	}

	/**
	 * Final farewell. Pauses for Enter on interactive consoles so a
	 * double-click launch doesn't close the window before the text
	 * can be read; piped input auto-skips.
	 */
	public static void farewell(GameIO io)
	{
		Typewriter.Type("\nThanks for playing!");
		if (io.interactive())
		{
			io.discardQueuedInput();
			Typewriter.Type("Press Enter to continue...",
					com.rohzek.rpg.util.Style.COMMAND);
			io.readLine();
		}
	}

	private static List<Path> findSaves(Path charactersDir)
	{
		List<Path> saves = new ArrayList<>();
		try
		{
			Files.createDirectories(charactersDir);
			try (Stream<Path> entries = Files.list(charactersDir))
			{
				entries.filter(path -> path.getFileName().toString().contains(".char")).sorted()
						.forEach(saves::add);
			}
		} catch (IOException e)
		{
			e.printStackTrace();
		}
		return saves;
	}

	public static void DeleteSave(String character)
	{
		try
		{
			Files.deleteIfExists(AppPaths.charactersDir().resolve(character + ".char"));
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	public static void clrscr()
	{
		io.clearScreen();
	}
}
