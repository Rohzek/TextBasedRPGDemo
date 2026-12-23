package com.rohzek.rpg.util;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Scanner;
import java.util.function.BiConsumer;

/**
 * Console front end for the downloadable app.
 *
 * Three modes, picked once at startup:
 *
 * <ul>
 * <li>{@link Mode#ANSI} — Windows Terminal, ConEmu/ANSICON, Linux, and
 * Raspberry Pi terminals. ANSI escape sequences clear the screen and set
 * the window title.</li>
 * <li>{@link Mode#WINDOWS_LEGACY} — legacy Windows {@code cmd.exe} /
 * conhost, which does not process VT escape sequences unless virtual
 * terminal processing has been enabled. Sending it escapes prints them
 * literally (and the OSC title terminator beeps), so this mode goes back
 * to the original mechanisms: {@code cmd /c cls} to clear and
 * {@code cmd /c title} to set the title, both sharing this console.</li>
 * <li>{@link Mode#NON_INTERACTIVE} — piped input/output or tests. No
 * escape sequences, no spawned commands, no typewriter delay, so
 * scripted runs stay fast and clean.</li>
 * </ul>
 */
public class ConsoleIO implements GameIO
{
	enum Mode
	{
		NON_INTERACTIVE,
		ANSI,
		WINDOWS_LEGACY
	}

	// Passed to the child cmd via its environment so the title text never
	// goes through cmd's argument quoting (which would add stray quotes)
	// or its command-line parser (which would treat & | etc. as syntax).
	private static final String TITLE_ENV_VAR = "RPG_CONSOLE_TITLE";

	private final Scanner scanner;
	/** Raw stdin for the real console; null in Scanner test mode. */
	private final InputStream in;
	/** Bytes read ahead by discardQueuedInput (partial line tail). */
	private final ByteArrayOutputStream pending = new ByteArrayOutputStream();
	private final PrintStream out;
	private final Mode mode;
	private final BiConsumer<List<String>, Map<String, String>> commandRunner;
	/** NO_COLOR present in the environment: never emit color codes. */
	private final boolean noColorEnv;
	private String lastTitle;

	public ConsoleIO()
	{
		this(System.in, System.out,
				detectMode(System.console() != null, System.getProperty("os.name", ""), System.getenv()),
				ConsoleIO::runCommand, System.getenv().containsKey("NO_COLOR"));
	}

	ConsoleIO(Scanner scanner, PrintStream out, Mode mode,
			BiConsumer<List<String>, Map<String, String>> commandRunner)
	{
		this(scanner, out, mode, commandRunner, false);
	}

	private ConsoleIO(InputStream in, PrintStream out, Mode mode,
			BiConsumer<List<String>, Map<String, String>> commandRunner,
			boolean noColorEnv)
	{
		this.scanner = null;
		this.in = in;
		this.out = out;
		this.mode = mode;
		this.commandRunner = commandRunner;
		this.noColorEnv = noColorEnv;
	}

	ConsoleIO(Scanner scanner, PrintStream out, Mode mode,
			BiConsumer<List<String>, Map<String, String>> commandRunner, boolean noColorEnv)
	{
		this.scanner = scanner;
		this.in = null;
		this.out = out;
		this.mode = mode;
		this.commandRunner = commandRunner;
		this.noColorEnv = noColorEnv;
	}

	/**
	 * Color only where escape sequences are safe: VT-capable terminals
	 * (ANSI mode), unless NO_COLOR is set or the player turned color
	 * off in settings. Legacy cmd.exe and piped output stay plain --
	 * zero escape bytes, same rule as clear/title.
	 */
	boolean colorEnabled()
	{
		return mode == Mode.ANSI && !noColorEnv && Settings.color;
	}

	/**
	 * Pure mode selection, split out for tests. On Windows, only terminals
	 * known to process VT sequences get ANSI; anything else is assumed to
	 * be legacy conhost, where escapes would print literally and beep.
	 */
	static Mode detectMode(boolean interactive, String osName, Map<String, String> env)
	{
		if (!interactive)
		{
			return Mode.NON_INTERACTIVE;
		}

		if (!osName.toLowerCase(Locale.ROOT).contains("win"))
		{
			return Mode.ANSI;
		}

		if (isSet(env, "WT_SESSION") || isSet(env, "ANSICON")
				|| "ON".equalsIgnoreCase(env.getOrDefault("ConEmuANSI", ""))
				|| isSet(env, "TERM_PROGRAM"))
		{
			return Mode.ANSI;
		}

		String term = env.getOrDefault("TERM", "").toLowerCase(Locale.ROOT);
		if (term.contains("xterm") || term.contains("screen") || term.contains("tmux")
				|| term.contains("cygwin") || term.contains("msys") || term.contains("ansi"))
		{
			return Mode.ANSI;
		}

		return Mode.WINDOWS_LEGACY;
	}

	private static boolean isSet(Map<String, String> env, String name)
	{
		String value = env.get(name);
		return value != null && !value.isBlank();
	}

	/**
	 * Makes a title safe to hand to {@code cmd}: strips control characters
	 * (including ESC and BEL) and cmd metacharacters, then collapses
	 * whitespace. Character names are user input, so a name like
	 * {@code Bob & del *} must stay inert text.
	 */
	static String sanitizeTitle(String title)
	{
		if (title == null)
		{
			return "";
		}

		StringBuilder cleaned = new StringBuilder(title.length());
		for (int i = 0; i < title.length(); i++)
		{
			char c = title.charAt(i);
			if (c < 0x20 || c == 0x7F || "&|^%<>\"`!".indexOf(c) >= 0)
			{
				cleaned.append(' ');
			} else
			{
				cleaned.append(c);
			}
		}
		return cleaned.toString().replaceAll("\\s+", " ").trim();
	}

	/** Title cleanup for ANSI mode: no control characters, text otherwise kept. */
	static String sanitizeAnsiTitle(String title)
	{
		if (title == null)
		{
			return "";
		}

		StringBuilder cleaned = new StringBuilder(title.length());
		for (int i = 0; i < title.length(); i++)
		{
			char c = title.charAt(i);
			cleaned.append(c < 0x20 || c == 0x7F ? ' ' : c);
		}
		return cleaned.toString().replaceAll("\\s+", " ").trim();
	}

	@Override
	public boolean interactive()
	{
		return mode != Mode.NON_INTERACTIVE;
	}

	@Override
	public void print(String message)
	{
		print(message, Style.DEFAULT);
	}

	@Override
	public void print(String message, Style style)
	{
		printStyled(message, style, Settings.typeSpeed);
	}

	@Override
	public void printInstant(String message, Style style)
	{
		printStyled(message, style, 0L);
	}

	@Override
	public void printAtSpeed(String message, Style style, long delayMs)
	{
		printStyled(message, style, Math.max(0L, delayMs));
	}

	/**
	 * The color code wraps the whole message -- emitted once before the
	 * first character, reset once after the last -- so the typewriter
	 * effect never breaks or resets color mid-line.
	 */
	private void printStyled(String message, Style style, long delayMs)
	{
		boolean colored = colorEnabled() && style != Style.DEFAULT && !style.ansi.isEmpty();
		if (colored)
		{
			out.print("\033[" + style.ansi + "m");
		}
		if (delayMs <= 0 || !interactive())
		{
			out.print(message);
		} else
		{
			for (int i = 0; i < message.length(); i++)
			{
				out.print(message.charAt(i));
				out.flush();
				try
				{
					Thread.sleep(delayMs);
				} catch (InterruptedException e)
				{
					Thread.currentThread().interrupt();
					out.print(message.substring(i + 1));
					break;
				}
			}
		}
		if (colored)
		{
			out.print("\033[0m");
		}
		out.println();
		out.flush();
	}

	@Override
	public String readLine()
	{
		if (this.in == null)
		{
			return scanner.hasNextLine() ? scanner.nextLine() : null;
		}
		// Byte-wise so discardQueuedInput can peek at what the
		// terminal has already buffered without a Scanner eating
		// it first. Lines decode as UTF-8; a trailing CR is dropped.
		ByteArrayOutputStream line = new ByteArrayOutputStream();
		byte[] buffered = this.pending.toByteArray();
		this.pending.reset();
		int index = 0;
		try
		{
			while (true)
			{
				int b;
				if (index < buffered.length)
				{
					b = buffered[index++] & 0xFF;
				} else
				{
					b = this.in.read();
				}
				if (b < 0)
				{
					// EOF: a partial final line still counts.
					return line.size() == 0 && index == 0 ? null
							: stripCr(line.toString(StandardCharsets.UTF_8));
				}
				if (b == '\n')
				{
					if (index < buffered.length)
					{
						this.pending.write(buffered, index, buffered.length - index);
					}
					return stripCr(line.toString(StandardCharsets.UTF_8));
				}
				line.write(b);
			}
		} catch (IOException e)
		{
			return line.size() == 0 ? null
					: stripCr(line.toString(StandardCharsets.UTF_8));
		}
	}

	private static String stripCr(String line)
	{
		return line.endsWith("\r") ? line.substring(0, line.length() - 1) : line;
	}

	/**
	 * Drop complete lines already sitting in the terminal buffer --
	 * an Enter pressed while dialogue was still typing. Without
	 * this, that stale Enter is consumed by the next "Press Enter
	 * to continue..." pause and the scene clears before the player
	 * reads a word ("talk only refreshes the scene"). A partial
	 * line (typed, no Enter yet) is kept for the next readLine.
	 */
	@Override
	public void discardQueuedInput()
	{
		if (this.in == null || !interactive())
		{
			return;
		}
		try
		{
			int available = this.in.available();
			if (available <= 0)
			{
				return;
			}
			byte[] fresh = this.in.readNBytes(available);
			byte[] prior = this.pending.toByteArray();
			byte[] drained = new byte[prior.length + fresh.length];
			System.arraycopy(prior, 0, drained, 0, prior.length);
			System.arraycopy(fresh, 0, drained, prior.length, fresh.length);
			int lastNewline = -1;
			for (int i = drained.length - 1; i >= 0; i--)
			{
				if (drained[i] == '\n')
				{
					lastNewline = i;
					break;
				}
			}
			this.pending.reset();
			if (lastNewline >= 0 && lastNewline + 1 < drained.length)
			{
				this.pending.write(drained, lastNewline + 1,
						drained.length - lastNewline - 1);
			} else if (lastNewline < 0)
			{
				this.pending.write(drained, 0, drained.length);
			}
		} catch (IOException e)
		{
			// Draining is best-effort; never crash the game for it.
		}
	}

	@Override
	public void clearScreen()
	{
		print("");
		out.flush();
		switch (mode)
		{
			case ANSI:
				out.print("\033[H\033[2J");
				out.flush();
				break;
			case WINDOWS_LEGACY:
				commandRunner.accept(List.of("cmd", "/c", "cls"), Map.of());
				break;
			case NON_INTERACTIVE:
				break;
		}
	}

	@Override
	public void setTitle(String title)
	{
		switch (mode)
		{
			case ANSI:
			{
				String cleaned = sanitizeAnsiTitle(title);
				if (!cleaned.equals(lastTitle))
				{
					lastTitle = cleaned;
					// OSC 0: set icon name and window title.
					out.print("\033]0;" + cleaned + "\007");
					out.flush();
				}
				break;
			}
			case WINDOWS_LEGACY:
			{
				String cleaned = sanitizeTitle(title);
				if (!cleaned.isEmpty() && !cleaned.equals(lastTitle))
				{
					lastTitle = cleaned;
					out.flush();
					commandRunner.accept(List.of("cmd", "/c", "title %" + TITLE_ENV_VAR + "%"),
							Map.of(TITLE_ENV_VAR, cleaned));
				}
				break;
			}
			case NON_INTERACTIVE:
				break;
		}
	}

	/**
	 * Runs a console command (cls/title) attached to this process's
	 * console, so it acts on the window the player is looking at.
	 * Failures are ignored: a title that won't set must never crash the
	 * game.
	 */
	private static void runCommand(List<String> command, Map<String, String> extraEnv)
	{
		try
		{
			ProcessBuilder builder = new ProcessBuilder(command).inheritIO();
			builder.environment().putAll(extraEnv);
			builder.start().waitFor();
		} catch (IOException e)
		{
			// No cmd available; play on without clear/title.
		} catch (InterruptedException e)
		{
			Thread.currentThread().interrupt();
		}
	}
}
