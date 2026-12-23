package com.rohzek.rpg.util.savegame;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.rohzek.rpg.game.character.Coins;

/**
 * Coin piles in JSON: exact denominations. Old run saves stored a
 * single copper amount; those migrate to the highest-denomination
 * breakdown of the same value (the denominations were never recorded,
 * so nothing is lost that was ever there).
 */
final class TownCoinsJson
{
	private TownCoinsJson()
	{
	}

	static JsonObject of(Coins coins)
	{
		JsonObject json = new JsonObject();
		json.addProperty("copper", coins.get(Coins.CP));
		json.addProperty("silver", coins.get(Coins.SP));
		json.addProperty("electrum", coins.get(Coins.EP));
		json.addProperty("gold", coins.get(Coins.GP));
		json.addProperty("platinum", coins.get(Coins.PP));
		return json;
	}

	static Coins read(JsonObject json, String coinsKey, String legacyCopperKey)
	{
		JsonElement element = json.get(coinsKey);
		if (element != null && element.isJsonObject())
		{
			JsonObject coins = element.getAsJsonObject();
			return new Coins(getOrZero(coins, "copper"), getOrZero(coins, "silver"),
					getOrZero(coins, "electrum"), getOrZero(coins, "gold"),
					getOrZero(coins, "platinum"));
		}
		JsonElement legacy = json.get(legacyCopperKey);
		return legacy == null ? new Coins() : Coins.canonical(legacy.getAsInt());
	}

	private static int getOrZero(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element == null ? 0 : element.getAsInt();
	}
}
