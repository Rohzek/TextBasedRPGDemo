import { Coins } from "../../game/character/Coins.js";

/** Plain-object shape of a coin pile in JSON (see TownCoinsJson.of). */
export interface CoinsJson
{
	copper: number;
	silver: number;
	electrum: number;
	gold: number;
	platinum: number;
}

/**
 * Coin piles in JSON: exact denominations. Old run saves stored a
 * single copper amount; those migrate to the highest-denomination
 * breakdown of the same value (the denominations were never recorded,
 * so nothing is lost that was ever there).
 *
 * Package-private in Java; exported here because Town (another
 * package in TS terms) writes the same shape.
 */
export class TownCoinsJson
{
	private constructor()
	{
	}

	public static of(coins: Coins): CoinsJson
	{
		return {
			copper: coins.get(Coins.CP),
			silver: coins.get(Coins.SP),
			electrum: coins.get(Coins.EP),
			gold: coins.get(Coins.GP),
			platinum: coins.get(Coins.PP),
		};
	}

	public static read(json: Record<string, unknown>, coinsKey: string,
		legacyCopperKey: string | null): Coins
	{
		const element = json[coinsKey];
		if (element != null && typeof element === "object" && !Array.isArray(element))
		{
			const coins = element as Record<string, unknown>;
			return new Coins(getOrZero(coins, "copper"), getOrZero(coins, "silver"),
				getOrZero(coins, "electrum"), getOrZero(coins, "gold"),
				getOrZero(coins, "platinum"));
		}
		const legacy = legacyCopperKey == null ? null : json[legacyCopperKey];
		return legacy == null ? new Coins() : Coins.canonical(asInt(legacy));
	}
}

function getOrZero(json: Record<string, unknown>, key: string): number
{
	const element = json[key];
	return element == null ? 0 : asInt(element);
}

function asInt(element: unknown): number
{
	if (typeof element !== "number")
	{
		throw new Error("Expected a number, got " + typeof element);
	}
	return Math.trunc(element);
}
