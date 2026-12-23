package com.rohzek.rpg.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Scanner;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.util.ConsoleIO.Mode;

class ConsoleIOTest
{
	@Test
	void legacyWindowsCmdIsDetected()
	{
		// Plain cmd.exe/conhost: no terminal hints in the environment.
		assertEquals(Mode.WINDOWS_LEGACY,
				ConsoleIO.detectMode(true, "Windows 11", Map.of("ComSpec", "C:\\Windows\\system32\\cmd.exe")));
		assertEquals(Mode.WINDOWS_LEGACY, ConsoleIO.detectMode(true, "Windows 10", Map.of()));
		// A dumb TERM doesn't count as VT-capable.
		assertEquals(Mode.WINDOWS_LEGACY, ConsoleIO.detectMode(true, "Windows 11", Map.of("TERM", "dumb")));
	}

	@Test
	void vtCapableWindowsTerminalsGetAnsi()
	{
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Windows 11", Map.of("WT_SESSION", "abc-123")));
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Windows 11", Map.of("ANSICON", "1")));
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Windows 11", Map.of("ConEmuANSI", "ON")));
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Windows 11", Map.of("TERM_PROGRAM", "vscode")));
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Windows 11", Map.of("TERM", "xterm-256color")));
		// ConEmu with ANSI explicitly off is not VT-capable.
		assertEquals(Mode.WINDOWS_LEGACY, ConsoleIO.detectMode(true, "Windows 11", Map.of("ConEmuANSI", "OFF")));
	}

	@Test
	void nonWindowsTerminalsGetAnsi()
	{
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Linux", Map.of()));
		assertEquals(Mode.ANSI, ConsoleIO.detectMode(true, "Mac OS X", Map.of()));
	}

	@Test
	void nonInteractiveNeverGetsEscapes()
	{
		assertEquals(Mode.NON_INTERACTIVE, ConsoleIO.detectMode(false, "Windows 11", Map.of()));
		assertEquals(Mode.NON_INTERACTIVE, ConsoleIO.detectMode(false, "Linux", Map.of("WT_SESSION", "x")));
	}

	@Test
	void titleSanitizationStripsCmdMetacharacters()
	{
		assertEquals("Bob del * HP: 12", ConsoleIO.sanitizeTitle("Bob & del * HP: 12"));
		assertEquals("a b c d e f g h", ConsoleIO.sanitizeTitle("a|b^c%d<e>f\"g`h"));
		assertEquals("Erika HP: 12 Kobold HP: 8", ConsoleIO.sanitizeTitle("Erika HP: 12  Kobold HP: 8\n"));
		assertEquals("", ConsoleIO.sanitizeTitle(null));
		assertEquals("", ConsoleIO.sanitizeTitle(" \n\t "));
	}

	@Test
	void titleSanitizationStripsControlCharacters()
	{
		String cleaned = ConsoleIO.sanitizeTitle("\033]0;evil\007Title\u0001");
		assertFalse(cleaned.contains("\033"));
		assertFalse(cleaned.contains("\007"));
		assertEquals("]0;evil Title", cleaned);
	}

	@Test
	void ansiTitleKeepsTextButStripsControls()
	{
		assertEquals("Tom & Jerry HP: 9", ConsoleIO.sanitizeAnsiTitle("Tom & Jerry HP: 9\n"));
		assertFalse(ConsoleIO.sanitizeAnsiTitle("\033]0;x\007").contains("\033"));
	}

	@Test
	void nonInteractiveModeEmitsNoEscapeOrBell()
	{
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		List<List<String>> commands = new ArrayList<>();
		ConsoleIO io = new ConsoleIO(new Scanner(""), new PrintStream(bytes, true, StandardCharsets.UTF_8),
				Mode.NON_INTERACTIVE, (command, env) -> commands.add(command));

		io.setTitle("Erika HP: 12  Kobold HP: 8\n");
		io.clearScreen();
		io.print("Hello");

		String output = bytes.toString(StandardCharsets.UTF_8);
		assertFalse(output.contains("\033"), "no ESC in piped output");
		assertFalse(output.contains("\007"), "no BEL in piped output");
		assertTrue(commands.isEmpty(), "no console commands spawned when piped");
		assertTrue(output.contains("Hello"));
	}

	@Test
	void legacyModeUsesCmdAndEmitsNoEscapeOrBell()
	{
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		List<List<String>> commands = new ArrayList<>();
		List<Map<String, String>> envs = new ArrayList<>();
		ConsoleIO io = new ConsoleIO(new Scanner(""), new PrintStream(bytes, true, StandardCharsets.UTF_8),
				Mode.WINDOWS_LEGACY, (command, env) ->
				{
					commands.add(command);
					envs.add(env);
				});

		io.setTitle("Erika & Co HP: 12  Kobold HP: 8\n");
		io.clearScreen();

		String output = bytes.toString(StandardCharsets.UTF_8);
		assertFalse(output.contains("\033"), "no ESC for legacy cmd");
		assertFalse(output.contains("\007"), "no BEL for legacy cmd");
		assertEquals(List.of("cmd", "/c", "title %RPG_CONSOLE_TITLE%"), commands.get(0));
		assertEquals("Erika Co HP: 12 Kobold HP: 8", envs.get(0).get("RPG_CONSOLE_TITLE"));
		assertEquals(List.of("cmd", "/c", "cls"), commands.get(1));
	}

	@Test
	void legacyModeSkipsDuplicateTitles()
	{
		List<List<String>> commands = new ArrayList<>();
		ConsoleIO io = new ConsoleIO(new Scanner(""),
				new PrintStream(new ByteArrayOutputStream(), true, StandardCharsets.UTF_8), Mode.WINDOWS_LEGACY,
				(command, env) -> commands.add(command));

		io.setTitle("Erika HP: 12");
		io.setTitle("Erika HP: 12");
		io.setTitle("Erika HP: 11");

		assertEquals(2, commands.size());
	}

	@Test
	void ansiModeEmitsOscTitleAndClear()
	{
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		ConsoleIO io = new ConsoleIO(new Scanner(""), new PrintStream(bytes, true, StandardCharsets.UTF_8),
				Mode.ANSI, (command, env) ->
				{
					throw new AssertionError("ANSI mode must not spawn commands");
				});

		io.setTitle("Erika HP: 12\n");
		io.clearScreen();

		String output = bytes.toString(StandardCharsets.UTF_8);
		assertTrue(output.contains("\033]0;Erika HP: 12\007"));
		assertTrue(output.contains("\033[H\033[2J"));
	}

	@Test
	void colorOnlyOnVtTerminals()
	{
		assertTrue(printWith(Mode.ANSI, false, true).contains("\033[1;31m"),
				"VT terminal gets color");
		assertFalse(printWith(Mode.WINDOWS_LEGACY, false, true).contains("\033"),
				"legacy cmd gets zero escapes");
		assertFalse(printWith(Mode.NON_INTERACTIVE, false, true).contains("\033"),
				"piped gets zero escapes");
		assertFalse(printWith(Mode.ANSI, true, true).contains("\033"),
				"NO_COLOR disables");
		assertFalse(printWith(Mode.ANSI, false, false).contains("\033"),
				"settings toggle disables");
		// Reset comes after the text, never mid-line (typewriter-safe).
		String colored = printWith(Mode.ANSI, false, true);
		assertTrue(colored.indexOf("danger") < colored.indexOf("\033[0m"));
	}

	private String printWith(Mode mode, boolean noColor, boolean setting)
	{
		boolean previous = Settings.color;
		long previousSpeed = Settings.typeSpeed;
		Settings.color = setting;
		Settings.typeSpeed = 0;
		try
		{
			ByteArrayOutputStream bytes = new ByteArrayOutputStream();
			ConsoleIO io = new ConsoleIO(new Scanner(""),
					new PrintStream(bytes, true, StandardCharsets.UTF_8), mode,
					(command, env) -> { }, noColor);
			io.print("danger", Style.ENEMY);
			return bytes.toString(StandardCharsets.UTF_8);
		} finally
		{
			Settings.color = previous;
			Settings.typeSpeed = previousSpeed;
		}
	}
}
