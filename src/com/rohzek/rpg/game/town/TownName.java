package com.rohzek.rpg.game.town;

import java.util.Random;

/**
 * Fantasy town names from syllable parts: a evocative first element
 * joined to a settlement suffix (Thornwick, Emberfall style), or a
 * two-syllable coined name. Seeded, so a town's name is reproducible;
 * generated once when a town is created and persisted in town.json.
 */
public final class TownName
{
	private static final String[] FIRST =
	{
			"Thorn", "Ember", "Stone", "Raven", "Willow", "Ash", "Briar", "Cinder",
			"Dusk", "Elder", "Fen", "Glimmer", "Hallow", "Iron", "Juniper", "Kestrel",
			"Lark", "Mist", "Night", "Oaken", "Pale", "Quill", "Rowan", "Sable",
			"Tarn", "Umber", "Vale", "Winter", "Yarrow", "Zephyr", "Amber", "Bramble",
			"Copper", "Dawn", "Frost", "Gold", "Hazel", "Lantern", "Meadow", "North",
			"Opal", "Pine", "Reed", "Silver", "Thistle", "Wren"
	};
	private static final String[] SUFFIX =
	{
			"wick", "fall", "haven", "ford", "mere", "gate", "hollow", "reach",
			"spire", "watch", "brook", "crest", "dale", "fell", "gard", "helm",
			"keep", "marsh", "port", "ridge", "shaw", "stead", "thorpe", "vale",
			"wood", "bridge", "cliff", "field", "grove", "harbor"
	};
	private static final String[] ONSET =
	{
			"Ka", "Thae", "Mor", "Sel", "Va", "Lor", "Ael", "Bren", "Cor", "Dae",
			"Fen", "Gal", "Hel", "Ith", "Jor", "Kel", "Lys", "Mir", "Nor", "Ond",
			"Per", "Ryn", "Sar", "Tor", "Ul", "Ver", "Wyn", "Ysol", "Zel", "Ash"
	};
	private static final String[] CODA =
	{
			"dor", "mere", "thas", "wyn", "gard", "fell", "ris", "mund", "thar",
			"ven", "quil", "dun", "ara", "ion", "essa", "or", "ath", "il", "une", "or"
	};

	private TownName()
	{
	}

	public static String generate(long seed)
	{
		Random random = new Random(seed);
		if (random.nextInt(100) < 70)
		{
			return FIRST[random.nextInt(FIRST.length)] + SUFFIX[random.nextInt(SUFFIX.length)];
		}
		return ONSET[random.nextInt(ONSET.length)] + CODA[random.nextInt(CODA.length)];
	}

	/** Fresh name from the game's RNG (new town / town reset). */
	public static String generate()
	{
		return generate(com.rohzek.rpg.util.Rng.random().nextLong());
	}
}
