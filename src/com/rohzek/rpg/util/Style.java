package com.rohzek.rpg.util;

/**
 * Semantic text styles. Game code says what a line *means* (danger,
 * loot, healing...); the front end decides how that looks. ConsoleIO
 * maps these to ANSI colors on VT-capable terminals only; legacy
 * cmd.exe, piped output, NO_COLOR, and the settings toggle all render
 * plain. Meaning is never carried by color alone -- the text says it
 * too, color just makes it scannable.
 */
public enum Style
{
	/** Body text; the terminal default. */
	DEFAULT(""),
	/** Scene/room titles: bold cyan. */
	TITLE("1;36"),
	/** Exits and directions: bold green. */
	EXIT("1;32"),
	/** Items and loot: yellow. */
	ITEM("33"),
	/** Money: bright yellow (gold). */
	CURRENCY("93"),
	/** Enemies and danger: bold red. */
	ENEMY("1;31"),
	/** NPCs: magenta. */
	NPC("35"),
	/** Damage you take: red. */
	DAMAGE_TAKEN("31"),
	/** Damage you deal: green. */
	DAMAGE_DEALT("32"),
	/** Healing: bold green. */
	HEALING("1;32"),
	/** XP and level-ups: bright magenta. */
	XP("95"),
	/** Commands and action lists: cyan. */
	COMMAND("36"),
	/** Warnings and errors: bold yellow. */
	WARNING("1;33"),
	/** Merchant prices: gold. */
	PRICE("93");

	/** ANSI SGR parameter string, e.g. "1;31" for bold red. */
	public final String ansi;

	Style(String ansi)
	{
		this.ansi = ansi;
	}
}
