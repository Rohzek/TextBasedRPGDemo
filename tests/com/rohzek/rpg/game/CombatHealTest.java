package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;

/** Combat heal popup context (parity with web combat-heal.test.ts). */
class CombatHealTest
{
	static class ScriptedIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();
		final List<List<GameIO.ContextChoice>> contextSeen = new ArrayList<>();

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

		@Override
		public void setContextChoices(List<GameIO.ContextChoice> choices)
		{
			contextSeen.add(choices);
		}

		String output()
		{
			return out.toString();
		}
	}

	private Character character(String className, int level)
	{
		Rng.seed(11);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass(className);
		character.setAlignment("Lawful Good");
		character.GenerateStats();
		character.setGod("Pelor");
		character.grantStartingLoadout();
		character.level = level;
		character.health.max = 60;
		character.health.current = 20;
		return character;
	}

	@Test
	void healContextPotionsLayOnHandsAndSpells()
	{
		Character paladin = character("Paladin", 3);
		paladin.inventory.items = new ArrayList<>(List.of(
				Items.LESSER_POTION_OF_HEALING.copy(),
				Items.LESSER_POTION_OF_HEALING.copy(),
				Items.GREATER_POTION_OF_HEALING.copy(),
				Items.LESSER_POTION_OF_MANA.copy()));
		paladin.knownSpells = new ArrayList<>(List.of("Cure Wounds", "Fire Bolt"));
		ScriptedIO io = new ScriptedIO(List.of("heal greater potion of healing", "run"));
		RPGGame.setIO(io);
		Rng.seed(31);
		new Combat(io, paladin).Encounter(TownNpc.ELIOR.toEnemy(52));

		List<GameIO.ContextChoice> first = io.contextSeen.get(0);
		assertTrue(first.stream().anyMatch(c ->
				c.command().equals("heal lesser potion of healing")
				&& c.label().equals("Lesser Potion of Healing \u00d72")
				&& c.detail().contains("heals 1d4+1 HP")), first.toString());
		assertTrue(first.stream().anyMatch(c ->
				c.command().equals("heal greater potion of healing")
				&& c.detail().contains("heals 10d4+20 HP")), first.toString());
		assertFalse(first.stream().anyMatch(c -> c.command().contains("mana")));
		assertTrue(first.stream().anyMatch(c ->
				c.command().equals("lay on hands")
				&& c.detail().contains("pool ")), first.toString());
		assertTrue(first.stream().anyMatch(c ->
				c.command().equals("cast cure wounds")
				&& c.detail().contains("level 1")
				&& c.detail().contains("left")), first.toString());
		assertFalse(first.stream().anyMatch(c -> c.command().equals("cast fire bolt")));
		// The popup's exact command drank the named (greater) potion.
		assertTrue(io.output().contains("You drink the Greater Potion of Healing"),
				io.output());
		assertEquals(0, paladin.inventory.items.stream()
				.filter(i -> i.name.equals("Greater Potion of Healing")).count());
		assertEquals(2, paladin.inventory.items.stream()
				.filter(i -> i.name.equals("Lesser Potion of Healing")).count());
	}

	@Test
	void healContextNothingAvailable()
	{
		Character fighter = character("Fighter", 1);
		fighter.inventory.items = new ArrayList<>();
		fighter.knownSpells = new ArrayList<>();
		ScriptedIO io = new ScriptedIO(List.of("run"));
		RPGGame.setIO(io);
		Rng.seed(32);
		new Combat(io, fighter).Encounter(TownNpc.ELIOR.toEnemy(52));

		List<GameIO.ContextChoice> first = io.contextSeen.get(0);
		assertEquals(1, first.size(), first.toString());
		assertTrue(first.get(0).disabled());
		assertEquals("No potions or healing magic available",
				first.get(0).disabledReason());
	}
}
