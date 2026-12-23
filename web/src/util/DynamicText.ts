import { Settings } from "./Settings.js";

/**
 * How well the player knows the place being described.
 * (Java nested enum `DynamicText.Tier`; also exported top-level.)
 */
export const Tier = {
	/** Never described to this character/run before. */
	FIRST: "FIRST",
	/** Described before, but not studied. */
	REPEAT: "REPEAT",
	/** Looked around or examined something here. */
	FAMILIAR: "FAMILIAR",
} as const;

export type Tier = (typeof Tier)[keyof typeof Tier];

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
 * front end via GameIO.printAtSpeed; the web port mirrors
 * this class and applies the same numbers to its own renderer.
 */
export class DynamicText
{
	/** Java nested enum access: DynamicText.Tier.FIRST etc. */
	static readonly Tier = Tier;

	private constructor()
	{
	}

	/** Delay for a description at the current settings. */
	static delayMs(tier: Tier): number;
	/**
	 * Pure tier math, split out for tests. First visit = base speed
	 * (the slowest tier, but never slower than the player chose),
	 * repeat = base/4, familiar = base/10 (near-instant at normal
	 * speed: 20 -> 5 -> 2 ms per character). Disabled dynamic
	 * text and an instant base both collapse to the base speed.
	 */
	static delayMs(baseMs: number, tier: Tier | null, enabled: boolean): number;
	static delayMs(baseOrTier: number | Tier, tier?: Tier | null, enabled?: boolean): number
	{
		if (typeof baseOrTier !== "number")
		{
			return DynamicText.delayMs(Settings.typeSpeed, baseOrTier, Settings.dynamicText);
		}
		const baseMs = baseOrTier;
		if (!enabled || baseMs <= 0 || tier === null || tier === undefined)
		{
			return Math.max(0, baseMs);
		}
		switch (tier)
		{
		case Tier.FIRST:
			return baseMs;
		case Tier.REPEAT:
			// Java long division truncates toward zero.
			return Math.trunc(baseMs / 4);
		case Tier.FAMILIAR:
			return Math.trunc(baseMs / 10);
		}
	}

	/**
	 * Town tier for a tile: familiar once looked around or examined,
	 * repeat once visited, first before that. Familiarity is per
	 * character, so a new character sees the town fresh.
	 */
	static townTier(visited: boolean, looked: boolean, examined: boolean): Tier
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
	static roomTier(descriptionsShown: number, looked: boolean, examined: boolean): Tier
	{
		if (looked || examined)
		{
			return Tier.FAMILIAR;
		}
		return descriptionsShown > 0 ? Tier.REPEAT : Tier.FIRST;
	}
}

export namespace DynamicText
{
	export type Tier = (typeof Tier)[keyof typeof Tier];
}
