package com.rohzek.rpg.util;

import java.util.ArrayDeque;
import java.util.Deque;

import com.rohzek.rpg.RPGGame;

/**
 * Output facade kept from the original code. Engine classes (character
 * level-ups, combat narration) print through here, and it delegates to
 * whichever {@link GameIO} front end is active, so the game logic itself
 * never touches System.out. The typewriter effect lives in ConsoleIO.
 *
 * Description rendering can push a per-block delay override (dynamic
 * text speed, see {@link DynamicText}): while pushed, every
 * {@link #Type} in the block renders at that delay via
 * {@link GameIO#printAtSpeed}. Push/pop in a try/finally pair.
 * {@link #TypeInstant} ignores the override and stays instant.
 */
public class Typewriter
{
	private static final Deque<Long> DELAY_OVERRIDES = new ArrayDeque<>();

	/** Render the following block at this per-character delay. */
	public static void pushDelay(long delayMs)
	{
		DELAY_OVERRIDES.push(Math.max(0L, delayMs));
	}

	/** End a {@link #pushDelay} block, restoring the outer delay. */
	public static void popDelay()
	{
		DELAY_OVERRIDES.poll();
	}

	public static void Type()
	{
		Type("");
	}

	public static void Type(String message)
	{
		Type(message, Style.DEFAULT);
	}

	/** Print with a semantic color style (see {@link Style}). */
	public static void Type(String message, Style style)
	{
		Long override = DELAY_OVERRIDES.peek();
		if (override != null)
		{
			RPGGame.io().printAtSpeed(message, style, override);
		} else
		{
			RPGGame.io().print(message, style);
		}
	}

	/**
	 * Print at an explicit per-character delay (dynamic text speed
	 * on tile/room descriptions; see {@link DynamicText}).
	 */
	public static void TypeAtSpeed(String message, Style style, long delayMs)
	{
		RPGGame.io().printAtSpeed(message, style, delayMs);
	}

	/** Print at once, no typewriter delay (lists, stock screens). */
	public static void TypeInstant(String message, Style style)
	{
		RPGGame.io().printInstant(message, style);
	}
}
