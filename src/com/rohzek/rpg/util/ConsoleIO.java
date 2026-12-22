package com.rohzek.rpg.util;

import java.io.PrintStream;
import java.util.Scanner;

/**
 * Console front end for the downloadable app.
 *
 * Replaces the old Windows-only pieces: the JNA console-title call and the
 * {@code cmd /c cls} / {@code clear} process spawning. ANSI escape sequences
 * do both jobs on Windows Terminal, Linux, and Raspberry Pi terminals.
 * When output is not a real terminal (piped input/output, tests), the
 * typewriter delay and escape sequences are skipped so scripted runs are
 * fast and clean.
 */
public class ConsoleIO implements GameIO
{
	private final Scanner scanner;
	private final PrintStream out;
	private final boolean interactive;

	public ConsoleIO()
	{
		this.scanner = new Scanner(System.in);
		this.out = System.out;
		this.interactive = System.console() != null;
	}

	@Override
	public void print(String message)
	{
		if (!interactive || Settings.typeSpeed <= 0)
		{
			out.println(message);
			return;
		}

		for (int i = 0; i < message.length(); i++)
		{
			out.print(message.charAt(i));
			out.flush();
			try
			{
				Thread.sleep(Settings.typeSpeed);
			} catch (InterruptedException e)
			{
				Thread.currentThread().interrupt();
				out.print(message.substring(i + 1));
				break;
			}
		}
		out.println();
	}

	@Override
	public String readLine()
	{
		return scanner.hasNextLine() ? scanner.nextLine() : null;
	}

	@Override
	public void clearScreen()
	{
		print("");
		if (interactive)
		{
			out.print("\033[H\033[2J");
			out.flush();
		}
	}

	@Override
	public void setTitle(String title)
	{
		if (interactive)
		{
			// OSC 0: set icon name and window title. Strip newlines so a
			// title like "Name HP: 9  Kobold HP: 5\n" stays one sequence.
			out.print("\033]0;" + title.replaceAll("\\s+", " ").trim() + "\007");
			out.flush();
		}
	}
}
