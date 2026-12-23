package com.rohzek.rpg.util;

/**
 * Dynamic text speed for tile/room descriptions: the first time a
 * place is described it types at the player's chosen base speed,
 * repeat visits type much faster, and a place the player knows well
 * (looked around, or examined something there, so the larger
 * expanded description is showing) types fastest of all.
 *
 * Everything is relative to the base speed setting, so the player's
 * choice stays the ceiling -- dynamic text never types slower than
 * the speed they picked, an instant base stays instant, and a slow
 * base scales down proportionally. Combat, dialogue, and menus keep
 * the base speed; only description rendering asks for a tier.
 *
 * The engine computes a per-character delay and hands it to the
 * front end via {@link GameIO#printAtSpeed}; the web port mirrors
 * this class and applies the same numbers to its own renderer.
 */
public final class DynamicText
{
	/** How well the player knows the place being described. */
	public enum Tier
	{
		/** Never described to this character/run before. */
		FIRST,
		/** Described before, but not studied. */
		REPEAT,
		/** Looked around or examined something here. */
		FAMILIAR
	}

	private DynamicText()
	{
	}

	/** Delay for a description at the current settings. */
	public static long delayMs(Tier tier)
	{
		return delayMs(Settings.typeSpeed, tier, Settings.dynamicText);
	}

	/**
	 * Pure tier math, split out for tests. First visit = base speed
	 * (the slowest tier, but never slower than the player chose),
	 * repeat = base/4, familiar = base/10 (near-instant at normal
	 * speed: 20 -&gt; 5 -&gt; 2 ms per character). Disabled dynamic
	 * text and an instant base both collapse to the base speed.
	 */
	public static long delayMs(long baseMs, Tier tier, boolean enabled)
	{
		if (!enabled || baseMs <= 0 || tier == null)
		{
			return Math.max(0L, baseMs);
		}
		return switch (tier)
		{
		case FIRST -> baseMs;
		case REPEAT -> baseMs / 4;
		case FAMILIAR -> baseMs / 10;
		};
	}

	/**
	 * Town tier for a tile: familiar once looked around or examined,
	 * repeat once visited, first before that. Familiarity is per
	 * character, so a new character sees the town fresh.
	 */
	public static Tier townTier(boolean visited, boolean looked, boolean examined)
	{
		if (looked || examined)
		{
			return Tier.FAMILIAR;
		}
		return visited ? Tier.REPEAT : Tier.FIRST;
	}

	/**
	 * Dungeon tier for a room: familiar once looked around or
	 * examined, repeat once its description has been shown, first
	 * before that. Per run, in the .run save.
	 */
	public static Tier roomTier(int descriptionsShown, boolean looked, boolean examined)
	{
		if (looked || examined)
		{
			return Tier.FAMILIAR;
		}
		return descriptionsShown > 0 ? Tier.REPEAT : Tier.FIRST;
	}
}
