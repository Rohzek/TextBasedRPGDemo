package com.rohzek.rpg.game;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Richer place descriptions, derived at display time so no save
 * format changes and no generation RNG is consumed: the same town
 * (by name) and the same room (by its stored seeded description)
 * always read the same, in both engines. The TypeScript mirror
 * (web/src/game/Descriptions.ts) carries identical tables and the
 * identical FNV-1a pick, pinned by tests on both sides.
 *
 * Tiers: concise entry adds ONE seeded sensory sentence
 * (architecture / light / smell / sound); "look around" adds a
 * landmark detail, a second sense, and a state sentence woven
 * from who/what is actually here now (living or dead NPC, Lamp's
 * mood, unclaimed or picked-clean loot, feature resolved or not,
 * boss dead). State text never claims a dead NPC is active or
 * that taken loot is still lying there.
 */
public final class Descriptions
{
	/** Town tile state the description must stay consistent with. */
	public record TownState(String townName, String tileId, String npcName,
			boolean npcAlive, boolean lampHere, int lampMood, String lootState,
			String feature)
	{
	}

	/** Dungeon room state; keyText is the room's stored seeded text. */
	public record DungeonState(String keyText, int floor, int roomId, String kind,
			String feature, boolean featureResolved, boolean enemyAlive,
			boolean boss, boolean bossDefeated, boolean mimic, String npcKind,
			boolean npcPresent, boolean lootPresent, boolean searched)
	{
	}

	private Descriptions()
	{
	}

	// [architecture, light, smell, sound] x variants.
	private static final String[][] TOWN_SENSORY = {
			{ "Old stone and newer timber share the work of holding this place up, neither quite trusting the other.", "The buildings lean in like neighbors sharing a secret they have kept for years.", "Repairs show in layers here: fresh nails, older boards, and stone that predates both.", "Nothing here was built all at once, and the seams tell the town's whole history." },
			{ "Light pools in the worn places and leaves the corners to their own business.", "Shadows here are soft-edged and familiar, more furniture than threat.", "The light catches dust, edges, and small bright things nobody meant to leave shining.", "Sun and lamplight argue gently over this spot, and neither wins for long." },
			{ "It smells of woodsmoke, rain-wet earth, and somebody's cooking two doors away.", "The air carries bread, leather, and the faint iron tang that drifts up from below town.", "A clean smell of stone and herbs hangs here, undercut by something older and earthier.", "You can smell the town working: timber, coin-metal, stew, and wet rope." },
			{ "Somewhere nearby, a hinge complains and is ignored with long practice.", "The town's small sounds reach here softened: voices, crockery, a distant hammer.", "Birdsong and boot-leather keep time here, neither hurrying the other.", "It is quiet in the way of places where people are busy just out of sight." }
	};
	private static final Map<String, String[]> TOWN_LANDMARK = Map.ofEntries(
			Map.entry("gate", new String[] { "The gateposts are carved with tally marks, one for every delver who came back up; the unmarked space is the point.", "A bell hangs by the gate, green with age. Nobody rings it for departures. For returns, sometimes." }),
			Map.entry("bank", new String[] { "The bank's stonework is the newest in town and still looks like it is bracing for an argument.", "A narrow slot in the bank wall takes deposits after hours. It has never once been robbed, which Elior mentions often." }),
			Map.entry("south-street", new String[] { "The cobbles here are worn into a shallow channel where rain runs toward the gate, as if the street itself drains downhill to the dungeon.", "A painted line on the wall marks how high the water rose one bad spring; children measure themselves against it." }),
			Map.entry("shop", new String[] { "Rose's window display is arranged like a dare: the good blade where the light hits it, the potions where your hand lands.", "A bell over the shop door rings in two tones, one for customers and one, Rose insists, for thieves." }),
			Map.entry("well", new String[] { "The well's crank is wrapped in cloth where a thousand palms wore the iron bright.", "Moss rings the well's shaded side in a perfect green collar, trimmed by nobody." }),
			Map.entry("alley", new String[] { "The alley walls carry generations of chalk: arrows, initials, one very confident map of somewhere else.", "A drain grate here sings faintly when the wind is right, a note nobody can quite place." }),
			Map.entry("square", new String[] { "The fountain's basin is ringed with worn stone where generations have sat to watch the town go by.", "Benches face inward here, arranged for conversation and the gentle sport of noticing strangers." }),
			Map.entry("market", new String[] { "The stall frames are numbered in faded paint, some numbers twice, as if the market outgrew its own counting.", "Canvas patches in three colors shade the stalls; each patch, locals claim, marks a different storm." }),
			Map.entry("graveyard", new String[] { "The oldest stones lean at matching angles, as if listening to the same underground conversation.", "A low iron fence keeps the graveyard tidy; its gate latch is polished bright by careful hands." }),
			Map.entry("north-street", new String[] { "Flower boxes crowd the windows here, each one a small argument that the town is winning.", "The chimneys lean at companionable angles, and every roof wears its repairs like medals." }),
			Map.entry("inn", new String[] { "The inn's porch boards are worn smooth in the exact shape of people deciding whether to stay another night.", "A row of hooks by the inn door holds cloaks, hats, and one sword nobody has claimed in years." }),
			Map.entry("spell-shop", new String[] { "The spell shop's upper windows glow at odd hours in colors that have no business being candlelight.", "Runes are chalked on the spell shop step, refreshed often enough that the chalk never quite fades." }),
			Map.entry("church", new String[] { "The church bell rope is frayed where hands have pulled it for weddings, warnings, and one memorable flood.", "Stained glass throws colored light across the church steps, moving slow as the day." }),
			Map.entry("inn-room", new String[] { "The room's floorboards creak in a pattern you could learn like a song, if you stayed long enough.", "Someone has scratched a tiny map of the town into the windowsill, gate and all." }));
	private static final Map<String, String[]> NPC_ACTIVITY = Map.ofEntries(
			Map.entry("Rose", new String[] { "Rose is re-pricing something that was already priced, purely to watch you notice.", "Rose counts stock under her breath, eyes on you, arithmetic flawless." }),
			Map.entry("Elior", new String[] { "Elior turns a ledger page, then turns it back, satisfied by both.", "Elior weighs a coin in his palm without looking at it, the way other people breathe." }),
			Map.entry("Erika", new String[] { "Erika wipes a table that is already clean, listening to the room the way innkeepers do.", "Erika hums while she works, a tune with more verses than anyone remembers teaching her." }),
			Map.entry("Ali", new String[] { "Ali annotates a margin, frowns, and annotates the annotation.", "Ali holds a scroll to the light, reading something that is not on the page." }),
			Map.entry("Mousey", new String[] { "Mousey sets out bandages in a neat row, hopeful and realistic in equal measure.", "Mousey waters a small herb pot by the door, talking to it like a patient." }));
	private static final Map<String, String> LAMP_ACTIVITY = Map.ofEntries(
			Map.entry("0", "Lamp is mid-monologue to an audience of one pigeon, who is winning."),
			Map.entry("1", "Lamp snores in a rhythm the whole street has learned to sleep through."),
			Map.entry("2", "Lamp's song has verses about the dungeon, the well, and a woman named Prudence, in that order."));
	private static final String[][] DUNGEON_SENSORY = {
			{ "The stonework changes character here: older blocks below, hurried repairs above, as if two ages disagreed about this room.", "Arches carry the ceiling in uneven spans, and the floor slopes almost imperceptibly toward the dark.", "Tool marks score the walls in overlapping generations, none of them finishing the job.", "The room was squared by someone careful and then altered by someone in a hurry." },
			{ "Your light finds the far corners last, and gives them back reluctantly.", "A thin gleam runs along wet stone, drawing the room's edges in silver.", "The dark here is not empty so much as unlit, and it knows the difference.", "Light clings to dust and damp, leaving the ceiling to guesswork." },
			{ "The air tastes of iron, wet earth, and a sweetness that does not belong underground.", "A smell of old smoke and older water settles at the back of your throat.", "Damp stone, rotted leather, and something faintly floral argue in the still air.", "It smells like a cellar that has been keeping secrets professionally." },
			{ "Water ticks somewhere out of sight, counting in no hurry at all.", "Your breathing sounds borrowed here, returned to you a half-beat late by the stone.", "A faint settling creak travels through the walls and thinks better of it.", "The silence has texture: drips, grit underfoot, and distance." }
	};
	private static final Map<String, String[]> DUNGEON_LANDMARK = Map.ofEntries(
			Map.entry("START", new String[] { "The stairwell breathes daylight down in a slow column of dust.", "Old chalk arrows near the stairs point both ways, some of them confident." }),
			Map.entry("BOSS", new String[] { "Scuffed arcs on the floor mark where challengers have circled, and where some stopped circling.", "The banners stir without wind, or with a wind that comes from somewhere worse." }),
			Map.entry("COMBAT", new String[] { "Claw and blade marks cross here at heights that tell an unpleasant story.", "The floor is scuffed in the pattern of things that pace and wait." }),
			Map.entry("EMPTY", new String[] { "A shallow niche in one wall holds nothing but a cleaner patch of stone, souvenir-shaped.", "Someone once camped here: a ring of stones, cold ash, and a spoon left behind." }),
			Map.entry("LOOT", new String[] { "The dust is disturbed in a deliberate pattern, as if valuables were arranged to be found.", "A flat stone serves as a plinth here, worn smooth by things set down and taken up." }),
			Map.entry("HIDDEN", new String[] { "One stretch of wall is a shade too clean, the way a secret keeps house.", "The floor's grit lies thinner in one patch, swept by hands that meant to return." }),
			Map.entry("FEATURE", new String[] { "The room seems arranged around its feature, the way a sentence arranges around a verb.", "Wear on the floor curves toward the feature and away again, a path of many intentions." }),
			Map.entry("NPC", new String[] { "Signs of a temporary camp soften the room: a bedroll's ghost in the dust, a cup ring, patience.", "Someone has made this corner almost habitable, which down here counts as architecture." }));
	private static final Map<String, String> FEATURE_DETAIL = Map.ofEntries(
			Map.entry("cracked wall", "The crack breathes cold air in slow pulses, and loose grit ticks down whenever the dungeon settles."),
			Map.entry("rubble pile", "Between the stones: splintered wood, a bent nail, and gaps that go deeper than the pile should allow."),
			Map.entry("statue", "Offerings have worn a bright spot on the statue's foot; somebody down here still believes in luck."),
			Map.entry("fountain", "The fountain's basin holds dark water and a reflection that lags a moment behind your light."),
			Map.entry("altar", "Candle stubs ring the altar in a careful circle, every one burned to a different height."),
			Map.entry("shelves", "Jar labels survive in a cramped hand: dates, warnings, and one that only says 'again'."),
			Map.entry("bones", "The bones are arranged by scavengers and time into something almost like a diagram."),
			Map.entry("chest", "The chest's hinges are oiled, its corners reinforced, its patience absolute."));
	private static final Map<String, String> NPC_KIND_ACTIVITY = Map.ofEntries(
			Map.entry("wounded", "Their breathing is shallow but steady, and they keep one hand near their weapon even hurt."),
			Map.entry("prisoner", "The shackles are old iron, newer than the wall ring they hang from."),
			Map.entry("pilgrim", "The pilgrim's pack is mostly shrine offerings and very little food, which explains a lot."),
			Map.entry("ghost", "The ghost's outline thins where your light is strongest, like breath on cold glass."),
			Map.entry("rival", "The rival's gear is laid out in the order of someone who expects to leave quickly."));
	private static final Map<String, String[]> EXAMINE_DETAIL = Map.ofEntries(
			Map.entry("exit", new String[] { "The passage beyond breathes a different temperature than this room, which is its own kind of signpost.", "Wear at the threshold is deepest in the middle, where generations of boots agreed on the path." }),
			Map.entry("door", new String[] { "The hinges are older than the door, and the door is older than it admits.", "Scratches at handle height record every hand that hesitated here." }),
			Map.entry("wall", new String[] { "The mortar holds fingerprints, pressed in when it was wet by someone whose name is gone.", "Up close the stone is layered like pages, each stratum a different century's weather." }),
			Map.entry("chest", new String[] { "The wood is dark with handling; the lock, by contrast, looks almost new.", "Scratches around the latch say it has been opened carefully, and once, not carefully." }),
			Map.entry("statue", new String[] { "The stone is smoother where hands have touched it for luck, a shine no chisel made.", "One eye is carved open, the other closed; the sculptor left no explanation." }),
			Map.entry("fountain", new String[] { "Mineral crust rings the basin at heights that record wetter years.", "The water is cold enough to ache, and clearer than it has any right to be." }),
			Map.entry("altar", new String[] { "The offering bowl's polish is brightest at the rim, where hopeful fingers have rested.", "Old wax has built small stalagmites in the altar's shadowed corners." }),
			Map.entry("shelves", new String[] { "The shelf boards sag in curves that remember every jar's weight.", "Dust outlines mark where things stood for years, then suddenly did not." }),
			Map.entry("bones", new String[] { "Some of the bones are animal, some are not, and the sorting was done by hunger, not malice.", "A tooth mark here, a clean cut there: the room's history written small." }),
			Map.entry("well", new String[] { "The rope is spliced in three places, each splice a story the town tells differently.", "The bucket's rim is dented in a pattern that matches the well's stones exactly." }),
			Map.entry("sign", new String[] { "The paint is layered: new letters over old, and the old ones showing through like memory.", "Someone has corrected the spelling twice, in two different hands." }),
			Map.entry("board", new String[] { "Pin holes outnumber the notices a hundred to one; the board remembers every errand.", "The oldest notice is faded to a ghost of handwriting, still pinned like it matters." }),
			Map.entry("bed", new String[] { "The blanket is mended in thread that almost matches, by someone who cared almost enough.", "The mattress holds the shape of a hundred tired travelers and keeps every secret." }),
			Map.entry("window", new String[] { "The glass is wavy with age, bending the street into a softer version of itself.", "Condensation ghosts the corners where warm room meets cold morning." }),
			Map.entry("coins", new String[] { "The coins are mixed ages and mints, a pocketful of the town's whole economy.", "One coin is bent, one is bitten, and one is far too clean for where it lay." }),
			Map.entry("gravestone", new String[] { "The carving is deepest where the name is, as if the mason wanted that part to last longest.", "Lichen has colonized the letters it likes and left the rest to weather." }),
			Map.entry("fountain-town", new String[] { "Coins glint under the fountain water, wishes in copper and one in electrum.", "The statue's plaque is worn smooth where thumbs have rubbed for luck." }),
			Map.entry("generic", new String[] { "Up close it has the worn, specific look of a thing that has been used, kept, and used again.", "Details reward the look: repairs, wear, and one small mark somebody left on purpose.", "It is ordinary in the way only well-kept things are, which down here is its own statement.", "The closer you look, the more hands it seems to have passed through." }));

	/** FNV-1a 64 pick, identical to the TypeScript mirror. */
	static int pick(String key, String salt, int count)
	{
		long hash = 0xcbf29ce484222325L;
		for (byte b : (key + "|" + salt).getBytes(StandardCharsets.UTF_8))
		{
			hash ^= b & 0xffL;
			hash *= 0x100000001b3L;
		}
		// fmix64 avalanche: FNV low bits alone pick poorly mod small
		// counts (every tile landed on the same few sentences).
		hash ^= hash >>> 33;
		hash *= 0xff51afd7ed558ccdL;
		hash ^= hash >>> 33;
		hash *= 0xc4ceb9fe1a85ec53L;
		hash ^= hash >>> 33;
		return (int) Long.remainderUnsigned(hash, count);
	}

	private static String sensory(String[][] table, String key, String salt)
	{
		int category = pick(key, salt + "-cat", table.length);
		return table[category][pick(key, salt + category, table[category].length)];
	}

	private static String otherSensory(String[][] table, String key, String salt)
	{
		int first = pick(key, salt + "-cat", table.length);
		int category = (first + 1 + pick(key, salt + "-other", table.length - 1))
				% table.length;
		return table[category][pick(key, salt + "-look" + category,
				table[category].length)];
	}

	private static String townKey(TownState state)
	{
		return state.townName() + "|" + state.tileId();
	}

	/** One extra sentence for the concise entry tier. */
	public static String townConcise(TownState state)
	{
		return sensory(TOWN_SENSORY, townKey(state), "town");
	}

	/** Landmark + second sense + present-state sentence(s). */
	public static String townLook(TownState state)
	{
		String key = townKey(state);
		String[] landmark = TOWN_LANDMARK.get(state.tileId());
		String first = landmark != null
				? landmark[pick(key, "landmark", landmark.length)]
				: sensory(TOWN_SENSORY, key, "town-landmark");
		List<String> parts = new ArrayList<>();
		if (state.npcName() != null && state.npcAlive())
		{
			String[] activity = NPC_ACTIVITY.get(state.npcName());
			if (activity != null)
			{
				parts.add(activity[pick(key, "npc", activity.length)]);
			}
		} else if (state.npcName() != null)
		{
			parts.add("The absence is the loudest thing here now; " + state.npcName()
					+ " will not be coming back to this place.");
		}
		if (state.lampHere())
		{
			parts.add(LAMP_ACTIVITY.getOrDefault(
					Integer.toString(state.lampMood()), LAMP_ACTIVITY.get("0")));
		}
		if ("present".equals(state.lootState()))
		{
			parts.add("What lies unclaimed here has been left in plain sight, "
					+ "and the town is politely not touching it.");
		} else if ("empty".equals(state.lootState()) && state.npcName() != null
				&& !state.npcAlive())
		{
			parts.add("Whatever was left here has been picked clean; "
					+ "even the dust looks accounted for.");
		}
		if (parts.isEmpty() && state.feature() != null)
		{
			parts.add("The " + state.feature() + " draws the eye the way it "
					+ "draws everyone's, eventually.");
		}
		String other = otherSensory(TOWN_SENSORY, key, "town");
		String stateText = parts.isEmpty()
				? sensory(TOWN_SENSORY, key, "town-state")
				: String.join(" ", parts);
		if (stateText.equals(other))
		{
			stateText = sensory(TOWN_SENSORY, key, "town-state-alt");
		}
		return first + " " + other + " " + stateText;
	}

	private static String dungeonKey(DungeonState state)
	{
		return state.floor() + "|" + state.roomId() + "|" + state.kind() + "|"
				+ state.keyText();
	}

	/**
	 * Replacement entry text when the stored seeded description no
	 * longer matches the room (boss dead), else null.
	 */
	public static String dungeonEntryOverride(DungeonState state)
	{
		if (state.boss() && (state.bossDefeated() || !state.enemyAlive()))
		{
			return "A great chamber, wider than the rest, its far wall hung with "
					+ "tattered banners. The throne room stands empty now, and the "
					+ "silence where its ruler was is the loudest thing in it.";
		}
		return null;
	}

	/** One extra sentence for the concise entry tier. */
	public static String dungeonConcise(DungeonState state)
	{
		String key = dungeonKey(state);
		if (state.boss() && (state.bossDefeated() || !state.enemyAlive()))
		{
			String[] dead = { "Scuffed arcs on the floor end where the fight did.",
					"Trophies watch an empty ring, waiting for a ruler who is not coming back." };
			return dead[pick(key, "boss-dead", dead.length)];
		}
		if (state.featureResolved() && "chest".equals(state.feature()))
		{
			return "The chest stands open, its secrets already given up.";
		}
		return sensory(DUNGEON_SENSORY, key, "dungeon");
	}

	/** Landmark + second sense + present-state sentence(s). */
	public static String dungeonLook(DungeonState state)
	{
		String key = dungeonKey(state);
		String[] landmark = DUNGEON_LANDMARK.getOrDefault(state.kind(),
				DUNGEON_LANDMARK.get("EMPTY"));
		String first = landmark[pick(key, "landmark", landmark.length)];
		List<String> parts = new ArrayList<>();
		if (state.mimic() && state.enemyAlive())
		{
			parts.add("The chest is very still. Chests are good at that. "
					+ "This one is better.");
		} else if (state.enemyAlive())
		{
			parts.add(state.boss()
					? "It has arranged this room around itself, and you are now part of the arrangement."
					: "It has marked your light and is deciding what you are worth.");
		} else if (state.boss() && state.bossDefeated())
		{
			parts.add("Whatever ruled here expected challengers; it did not expect you.");
		}
		if (state.npcPresent() && state.npcKind() != null)
		{
			String activity = NPC_KIND_ACTIVITY.get(state.npcKind());
			if (activity != null)
			{
				parts.add(activity);
			}
		}
		if (parts.size() < 2 && state.feature() != null)
		{
			String detail = FEATURE_DETAIL.get(state.feature());
			if (detail != null)
			{
				parts.add(detail + (state.featureResolved()
						? " It has given up what it was hiding." : ""));
			}
		}
		if (parts.size() < 2 && state.lootPresent())
		{
			parts.add("What lies in the open has been left where a careful "
					+ "eye would find it first.");
		} else if (parts.size() < 2 && "LOOT".equals(state.kind())
				&& !state.lootPresent())
		{
			parts.add("The place where valuables lay is picked over; "
					+ "only the arrangement of dust remains.");
		} else if (parts.isEmpty() && state.searched())
		{
			parts.add("Your own search marks are the freshest writing here.");
		}
		String other = otherSensory(DUNGEON_SENSORY, key, "dungeon");
		String stateText = parts.isEmpty()
				? sensory(DUNGEON_SENSORY, key, "dungeon-state")
				: String.join(" ", parts);
		if (stateText.equals(other))
		{
			stateText = sensory(DUNGEON_SENSORY, key, "dungeon-state-alt");
		}
		return first + " " + other + " " + stateText;
	}

	/**
	 * One close-look sentence appended to a thin examine text;
	 * empty for already-rich text and NPC sheets.
	 */
	public static String examineDetail(String key, String targetName,
			String existingText)
	{
		if (existingText == null || existingText.length() > 300
				|| existingText.contains(" -- level "))
		{
			return "";
		}
		String target = targetName == null ? ""
				: targetName.toLowerCase(Locale.ROOT);
		String category = "generic";
		String[][] rules = {
				{ "gravestone", "memorial", "headstone" },
				{ "exit", "passage" }, { "door", "stairs", "gate" },
				{ "chest", "storage", "trunk" }, { "statue" },
				{ "fountain" }, { "altar" }, { "shelves", "shelf" },
				{ "bones", "skeleton" }, { "well" },
				{ "notice board", "board" }, { "sign" },
				{ "bed", "cot" }, { "window" },
				{ "coins", "coin" },
				{ "wall", "floor", "ceiling", "shadow", "room" } };
		String[] categories = { "gravestone", "exit", "door", "chest", "statue",
				"fountain", "altar", "shelves", "bones", "well", "board", "sign",
				"bed", "window", "coins", "wall" };
		outer:
		for (int i = 0; i < rules.length; i++)
		{
			for (String word : rules[i])
			{
				if (target.contains(word))
				{
					category = categories[i];
					break outer;
				}
			}
		}
		String[] options = EXAMINE_DETAIL.getOrDefault(category,
				EXAMINE_DETAIL.get("generic"));
		return " " + options[pick(key + "|" + target, "examine", options.length)];
	}
}
