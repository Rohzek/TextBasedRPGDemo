package com.rohzek.rpg.util;

/**
 * The seam between the game and whatever front end is presenting it.
 *
 * The downloadable app uses {@link ConsoleIO}. The planned web version will
 * implement the same idea in TypeScript: the engine emits lines of text and
 * asks for a line of input, and the page renders that as a terminal.
 * Game logic should talk to this interface (via {@link Typewriter} for
 * output) instead of reaching for System.out / a Scanner directly.
 */
public interface GameIO
{
	/** Print one message (a line, possibly containing newlines). */
	void print(String message);

	/** Read one line of input, or return null on end-of-input. */
	String readLine();

	/** Clear the display, if the front end supports it. */
	void clearScreen();

	/** Set the window/tab title, if the front end supports it. */
	void setTitle(String title);
}
