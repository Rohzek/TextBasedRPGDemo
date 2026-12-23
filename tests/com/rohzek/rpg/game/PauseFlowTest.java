package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.util.GameIO;

/**
 * Regression: narrative screens between accepting a character and
 * arriving in town (and the opening welcome) auto-skipped -- the next
 * screen cleared them with no press-enter pause. Interactive mode must
 * pause; piped/scripted input must still auto-skip.
 */
class PauseFlowTest
{
	@Test
	void interactiveWelcomeAndIntroPauseBeforeClearing(@TempDir Path home)
	{
		FakeIO io = run(home, true, List.of(
				"", // welcome pause
				"new", "female", "PauseTest", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"", // intro pause before town
				"save and quit", "quit"));
		String out = io.output();
		int welcome = out.indexOf("welcome to");
		int firstPause = out.indexOf("Press Enter to continue");
		int title = out.indexOf("=== Text Based RPG");
		assertTrue(welcome >= 0 && firstPause > welcome && title > firstPause, out);
		int intro = out.indexOf("Rose the Merchant waits in town");
		int introPause = out.indexOf("Press Enter to continue", intro);
		int town = out.indexOf("Town Gate", intro);
		assertTrue(intro >= 0 && introPause > intro && town > introPause, out);
	}

	@Test
	void pipedInputStillAutoSkipsPauses(@TempDir Path home)
	{
		FakeIO io = run(home, false, List.of(
				"new", "female", "PipeTest", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"save and quit", "quit"));
		assertFalse(io.output().contains("Press Enter to continue"), io.output());
		assertTrue(io.output().contains("Town Gate"), io.output());
	}

	private FakeIO run(Path home, boolean interactive, List<String> lines)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			FakeIO io = new FakeIO(lines, interactive);
			RPGGame.setIO(io);
			new Game(io, List.of()).StartGame();
			return io;
		} finally
		{
			if (previousHome == null)
			{
				System.clearProperty("rpg.home");
			} else
			{
				System.setProperty("rpg.home", previousHome);
			}
		}
	}

	static class FakeIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();
		private final boolean interactive;

		FakeIO(List<String> lines, boolean interactive)
		{
			this.lines.addAll(lines);
			this.interactive = interactive;
		}

		@Override
		public void print(String message)
		{
			out.append(message).append('\n');
		}

		@Override
		public String readLine()
		{
			return lines.poll();
		}

		@Override
		public void clearScreen()
		{
			out.append("[clear]\n");
		}

		@Override
		public void setTitle(String title)
		{
		}

		@Override
		public boolean interactive()
		{
			return interactive;
		}

		String output()
		{
			return out.toString();
		}
	}
}
