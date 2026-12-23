package com.rohzek.rpg;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import com.rohzek.rpg.game.Game;
import com.rohzek.rpg.util.AppPaths;
import com.rohzek.rpg.util.ConsoleIO;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Typewriter;

/**
 * Entry point for the downloadable app. The game itself lives in
 * {@link Game}; this class only wires up the console front end, settings,
 * save discovery, and command-line options:
 *
 * <pre>
 *   --seed &lt;number&gt;   reproducible randomness (tests, bug reports)
 *   --combat-test       the original spawn-any-enemy combat test loop
 *   --home &lt;path&gt;     where settings/ and characters/ live
 *                         (default: next to the jar, see AppPaths)
 *   --help              show usage
 * </pre>
 */
public class RPGGame
{
	public static final String GAME_NAME = "RPG";
	public static final String VERSION = "0.3.0-alpha";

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
				if (i + 1 < args.length)
				{
					Rng.seed(Long.parseLong(args[++i]));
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
				System.out.println("Usage: java -jar TextBasedRPGDemo.jar [--seed <number>] [--home <path>] [--combat-test]");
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
		Typewriter.Type("\nThanks for playing!");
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
