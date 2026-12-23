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
	/**
	 * One context choice for front-end popups (web): an examinable,
	 * NPC, item, or spell on the current screen. {@code command} is
	 * the exact typed equivalent a tap should submit; {@code kind}
	 * is "examinable", "npc", "item", or "spell".
	 */
	record ContextChoice(String kind, String label, String command, String detail,
			boolean disabled, String disabledReason)
	{
		public ContextChoice(String kind, String label, String command, String detail)
		{
			this(kind, label, command, detail, false, null);
		}
	}

	/**
	 * Capability: print the character name/stats header line in the
	 * transcript (town/dungeon pages). The console keeps it; the web
	 * front end shows stats in its sheet panel instead and opts out
	 * (combat keeps its own status lines either way).
	 */
	default boolean printsCharacterHeader()
	{
		return true;
	}

	/**
	 * Capability: print action-options lists ("[shop / talk / ...]",
	 * "Actions: ...") in the transcript. The console keeps them; the
	 * web front end renders buttons instead and opts out. Typed
	 * "help" still lists commands on every front end, and the action
	 * list is still sent to the UI layer (web setActions) either way.
	 */
	default boolean printsActionOptions()
	{
		return true;
	}

	/**
	 * Optional context choices for the current screen (web popups):
	 * examinables, NPCs, items, and spells with their typed
	 * commands. Null clears. Console front ends ignore this.
	 */
	default void setContextChoices(java.util.List<ContextChoice> choices)
	{
	}

	/** Print one message (a line, possibly containing newlines). */
	void print(String message);

	/** Print one message with a semantic {@link Style}. */
	default void print(String message, Style style)
	{
		print(message);
	}

	/**
	 * Print immediately, skipping any typewriter effect. For lists the
	 * player scans (merchant stock), where per-character delay is pain.
	 */
	default void printInstant(String message, Style style)
	{
		print(message, style);
	}

	/**
	 * Print with an explicit per-character typewriter delay (0 =
	 * instant), overriding the base speed setting for this block.
	 * The engine uses it for dynamic text speed on descriptions
	 * (see {@link DynamicText}); the front end just renders at the
	 * delay it is handed, which is the whole web-port contract.
	 */
	default void printAtSpeed(String message, Style style, long delayMs)
	{
		print(message, style);
	}

	/** Read one line of input, or return null on end-of-input. */
	String readLine();

	/** Clear the display, if the front end supports it. */
	void clearScreen();

	/** Set the window/tab title, if the front end supports it. */
	void setTitle(String title);

	/**
	 * True when a human is at a terminal. Scene pauses ("press Enter")
	 * are skipped for piped/scripted input so scripts don't need blank
	 * lines; interactive players always get them.
	 */
	default boolean interactive()
	{
		return true;
	}

	/**
	 * Drop lines submitted before the engine asked for one (an
	 * Enter pressed while text was still typing, buffered by the
	 * terminal). Called right before a "Press Enter to continue..."
	 * pause so a stale queued Enter cannot clear dialogue the
	 * player never got to read. Default: nothing queued.
	 */
	default void discardQueuedInput()
	{
	}
}
