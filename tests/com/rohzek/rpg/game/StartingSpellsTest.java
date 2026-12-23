package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.savegame.Load;

/**
 * Regression: creation mentioned Cure Wounds but the "Start game with
 * this character?" screen said "Spells known: none" -- keeping the
 * defaults never assigned them before the summary printed, and the
 * starting loadout then overwrote custom picks with the defaults.
 */
class StartingSpellsTest
{
	@Test
	void clericKeepingDefaultsSeesAndSavesCureWounds(@TempDir Path home) throws Exception
	{
		ScriptedIO io = runCreation(home, List.of(
				"new", "female", "ClericTest", "Human", "30", "Common",
				"Cleric", "4",
				"", // keep default starting spells
				"", "", "yes", "save and quit", "quit"));
		assertTrue(io.output().contains(
				"Spells known: Sacred Flame, Light, Cure Wounds, Guiding Bolt"),
				io.output());
		assertFalse(io.output().contains("Spells known: none"), io.output());
		Character loaded = Load.read(home.resolve("characters").resolve("ClericTest.char"));
		assertNotNull(loaded);
		assertEquals(List.of("Sacred Flame", "Light", "Cure Wounds", "Guiding Bolt"),
				loaded.knownSpells);
		assertTrue(loaded.toString().contains("Cure Wounds"), loaded.toString());
	}

	@Test
	void wizardCustomPicksSurviveSummaryAndSave(@TempDir Path home) throws Exception
	{
		ScriptedIO io = runCreation(home, List.of(
				"new", "female", "WizardTest", "Human", "30", "Common",
				"Wizard", "4",
				"choose", "Shield", "Magic Missile", "Light", "Fire Bolt",
				"", "", "yes", "save and quit", "quit"));
		assertTrue(io.output().contains(
				"Spells known: Shield, Magic Missile, Light, Fire Bolt"),
				io.output());
		Character loaded = Load.read(home.resolve("characters").resolve("WizardTest.char"));
		assertNotNull(loaded);
		// The picked set, not the Wizard defaults (no Mage Armor).
		assertEquals(List.of("Shield", "Magic Missile", "Light", "Fire Bolt"),
				loaded.knownSpells);
	}

	private ScriptedIO runCreation(Path home, List<String> lines)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			ScriptedIO io = new ScriptedIO(lines);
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

	/** Line-fed GameIO for scripted flows; non-interactive (no pauses). */
	static class ScriptedIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();

		ScriptedIO(List<String> lines)
		{
			this.lines.addAll(lines);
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
		}

		@Override
		public void setTitle(String title)
		{
		}

		@Override
		public boolean interactive()
		{
			return false;
		}

		String output()
		{
			return out.toString();
		}
	}
}
