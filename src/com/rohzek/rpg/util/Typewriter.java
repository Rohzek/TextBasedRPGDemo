package com.rohzek.rpg.util;

import com.rohzek.rpg.RPGGame;

/**
 * Output facade kept from the original code. Engine classes (character
 * level-ups, combat narration) print through here, and it delegates to
 * whichever {@link GameIO} front end is active, so the game logic itself
 * never touches System.out. The typewriter effect lives in ConsoleIO.
 */
public class Typewriter
{
	public static void Type()
	{
		RPGGame.io().print("");
	}

	public static void Type(String message)
	{
		RPGGame.io().print(message);
	}
}
