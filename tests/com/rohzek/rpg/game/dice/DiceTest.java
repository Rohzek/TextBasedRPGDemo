package com.rohzek.rpg.game.dice;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Random;

import org.junit.jupiter.api.Test;

class DiceTest
{
	@Test
	void rollsStayInRange()
	{
		Dice dice = new Dice(new Random(42));
		for (int i = 0; i < 500; i++)
		{
			int d20 = dice.Roll("d20");
			assertTrue(d20 >= 1 && d20 <= 20, "d20 out of range: " + d20);
			int koboldHp = dice.Roll("2d6-2");
			assertTrue(koboldHp >= 0 && koboldHp <= 10, "2d6-2 out of range: " + koboldHp);
			int bite = dice.Roll("1d8+3");
			assertTrue(bite >= 4 && bite <= 11, "1d8+3 out of range: " + bite);
		}
	}

	@Test
	void seededRollsAreReproducible()
	{
		Dice first = new Dice(new Random(1234));
		Dice second = new Dice(new Random(1234));
		for (int i = 0; i < 20; i++)
		{
			assertEquals(first.Roll("2d6"), second.Roll("2d6"));
		}
	}
}
