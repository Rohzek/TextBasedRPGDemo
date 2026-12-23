package com.rohzek.rpg.game.npc;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.util.AppPaths;

/**
 * Persistent NPC registry: {@code npcs/} in the game home, one
 * human-readable JSON sheet ({@code <id>.npc}) per generated NPC --
 * town and dungeon alike. Stable unique ID, full sheet (race, class,
 * level, alignment, stats, HP, gear, coins, opinion), history flags
 * (helped / healed / robbed / attacked / harmed), alive/dead, last
 * seen, and who they last met.
 *
 * <p>Authority: {@code town.json} remains authoritative for town
 * services, stock, bank, inn storage, and town NPC state; the town
 * sheets in {@code npcs/} are synced mirrors written on town
 * load/save. Dungeon NPC sheets are authoritative for identity and
 * memory between runs: when a floor is generated, each NPC room has
 * a chance to draw a returning living dungeon NPC from the registry
 * (helped/healed NPCs weighted likelier and friendly; robbed or
 * attacked ones return wary) instead of generating someone new.
 * Dead NPCs never return; their sheet is marked deceased. Within a
 * run, the .run save carries the live state; updates write back to
 * the sheet file as they happen.
 *
 * <p>Manage saves can clear the registry (all .npc sheets). Town
 * sheets are recreated on next town load/save; dungeon NPCs are
 * forgotten and will never return. Resetting the town separately
 * revives town NPCs and rewrites their sheets, but does not erase
 * dungeon NPC memory.
 *
 * <p>Web port: this is the file implementation behind the
 * SaveStorage seam; the same records map to browser/site storage.
 */
public final class NpcRegistry
{
	private NpcRegistry()
	{
	}

	/** Chance an NPC room draws a returning NPC instead of someone new. */
	public static final int RETURN_CHANCE_PERCENT = 35;

	public static class Record
	{
		public String id;
		public String origin; // "town" or "dungeon"
		public NpcSheet sheet = new NpcSheet();
		public int currentHp;
		public Coins coins = new Coins();
		public int opinion;
		public boolean alive = true;
		public boolean helped;
		public boolean healed;
		public boolean robbed;
		public boolean attacked;
		public boolean harmed;
		public int timesMet;
		/** Generated personality traits (dungeon NPCs); see Dialogue. */
		public List<String> personality = new ArrayList<>();
		/** Conversation state: visits, per-character visits, topics, anti-farm keys. */
		public int dialogueVisits;
		public Map<String, Integer> dialogueVisitsBy = new LinkedHashMap<>();
		public List<String> dialogueTopicsDone = new ArrayList<>();
		public List<String> dialogueOpinionSeen = new ArrayList<>();
		public String lastSeen = "";
		public String lastCharacter = "";
	}

	public static Path dir()
	{
		return AppPaths.baseDir().resolve("npcs");
	}

	public static Path fileFor(String id)
	{
		String safe = id == null ? "unknown" : id.replaceAll("[^A-Za-z0-9._-]", "_");
		return dir().resolve(safe + ".npc");
	}

	public static String newId()
	{
		return "npc-" + UUID.randomUUID().toString().substring(0, 8);
	}

	public static List<Record> all()
	{
		List<Record> records = new ArrayList<>();
		if (!Files.isDirectory(dir()))
		{
			return records;
		}
		try (Stream<Path> files = Files.list(dir()))
		{
			files.filter(path -> path.getFileName().toString().endsWith(".npc")).sorted()
					.forEach(path ->
					{
						Record record = read(path);
						if (record != null)
						{
							records.add(record);
						}
					});
		} catch (IOException e)
		{
			e.printStackTrace();
		}
		return records;
	}

	public static Record byId(String id)
	{
		if (id == null)
		{
			return null;
		}
		Path file = fileFor(id);
		return Files.exists(file) ? read(file) : null;
	}

	public static int count()
	{
		return all().size();
	}

	/** Delete every .npc sheet in npcs/ (scoped; nothing else). Returns count. */
	public static int clear()
	{
		int cleared = 0;
		if (!Files.isDirectory(dir()))
		{
			return 0;
		}
		try (Stream<Path> files = Files.list(dir()))
		{
			for (Path path : files.filter(p -> p.getFileName().toString().endsWith(".npc"))
					.toList())
			{
				if (Files.deleteIfExists(path))
				{
					cleared++;
				}
			}
		} catch (IOException e)
		{
			e.printStackTrace();
		}
		return cleared;
	}

	public static void write(Record record)
	{
		if (record == null || record.id == null)
		{
			return;
		}
		record.lastSeen = Instant.now().toString();
		try
		{
			Files.createDirectories(dir());
			Path file = fileFor(record.id);
			Path temp = file.resolveSibling(file.getFileName() + ".tmp");
			Files.writeString(temp, toJson(record), StandardCharsets.UTF_8);
			try
			{
				Files.move(temp, file, java.nio.file.StandardCopyOption.ATOMIC_MOVE,
						java.nio.file.StandardCopyOption.REPLACE_EXISTING);
			} catch (IOException notAtomic)
			{
				Files.move(temp, file, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
			}
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	/**
	 * Adopt a freshly generated floor's NPCs into the registry:
	 * returning draw or new sheet per NPC room. Idempotent for rooms
	 * that already carry an ID (resumed runs never re-draw).
	 */
	public static void adoptDungeon(Dungeon dungeon, String characterName, Random random)
	{
		Set<String> used = new HashSet<>();
		for (Room room : dungeon.rooms)
		{
			if (room.npcKind == null || room.npcId != null)
			{
				continue;
			}
			Record returning = null;
			if (random.nextInt(100) < RETURN_CHANCE_PERCENT)
			{
				returning = drawReturning(used, random);
			}
			if (returning != null)
			{
				used.add(returning.id);
				room.applyNpcRecord(returning, true);
				returning.timesMet++;
				returning.lastCharacter = characterName;
				// They have rested since last time; wounded rooms re-injure.
				returning.currentHp = room.npcHp;
				write(returning);
			} else
			{
				Record record = room.toNpcRecord();
				record.id = newId();
				record.origin = "dungeon";
				record.personality = Dialogue.traitsFor(record.id);
				room.npcPersonality = new ArrayList<>(record.personality);
				record.timesMet = 1;
				record.lastCharacter = characterName;
				room.npcId = record.id;
				used.add(record.id);
				write(record);
			}
		}
	}

	/** Weighted draw of a living dungeon NPC; dead never return. */
	static Record drawReturning(Set<String> excludeIds, Random random)
	{
		List<Record> candidates = new ArrayList<>();
		List<Integer> weights = new ArrayList<>();
		int total = 0;
		for (Record record : all())
		{
			if (!record.alive || !"dungeon".equals(record.origin)
					|| excludeIds.contains(record.id))
			{
				continue;
			}
			// Helped/healed likelier to show back up friendly;
			// robbed/attacked still return, just warier (opinion
			// already carries that) and a little less often.
			int weight = (record.helped || record.healed) ? 3
					: (record.robbed || record.attacked || record.harmed) ? 1 : 2;
			candidates.add(record);
			weights.add(weight);
			total += weight;
		}
		if (candidates.isEmpty())
		{
			return null;
		}
		int pick = random.nextInt(total);
		for (int i = 0; i < candidates.size(); i++)
		{
			pick -= weights.get(i);
			if (pick < 0)
			{
				return candidates.get(i);
			}
		}
		return candidates.get(candidates.size() - 1);
	}

	/** Write a dungeon room's live NPC state back to its sheet file. */
	public static void updateFromRoom(Room room, String characterName)
	{
		if (room.npcId == null)
		{
			return;
		}
		Record existing = byId(room.npcId);
		Record record = room.toNpcRecord();
		record.id = room.npcId;
		record.origin = existing != null && existing.origin != null ? existing.origin : "dungeon";
		if (existing != null)
		{
			record.helped |= existing.helped;
			record.healed |= existing.healed;
			record.robbed |= existing.robbed;
			record.attacked |= existing.attacked;
			record.harmed |= existing.harmed;
			record.timesMet = Math.max(existing.timesMet, record.timesMet);
			if (record.personality.isEmpty())
			{
				record.personality = new ArrayList<>(existing.personality);
			}
			record.dialogueVisits = Math.max(existing.dialogueVisits,
					record.dialogueVisits);
			for (Map.Entry<String, Integer> entry : existing.dialogueVisitsBy.entrySet())
			{
				record.dialogueVisitsBy.merge(entry.getKey(), entry.getValue(), Math::max);
			}
			for (String key : existing.dialogueTopicsDone)
			{
				if (!record.dialogueTopicsDone.contains(key))
				{
					record.dialogueTopicsDone.add(key);
				}
			}
			for (String key : existing.dialogueOpinionSeen)
			{
				if (!record.dialogueOpinionSeen.contains(key))
				{
					record.dialogueOpinionSeen.add(key);
				}
			}
			record.alive = record.alive && existing.alive || !room.npcDead;
			if (room.npcDead)
			{
				record.alive = false;
			}
		}
		record.lastCharacter = characterName;
		write(record);
	}

	// ------------------------------------------------------------------
	// JSON sheet format (human-readable, stable keys)
	// ------------------------------------------------------------------

	static String toJson(Record record)
	{
		NpcSheet sheet = record.sheet;
		JsonObject json = new JsonObject();
		json.addProperty("id", record.id);
		json.addProperty("name", sheet.name);
		json.addProperty("origin", record.origin);
		json.addProperty("race", sheet.race);
		json.addProperty("class", sheet.className);
		json.addProperty("class_title", sheet.classTitle());
		json.addProperty("level", sheet.level);
		json.addProperty("alignment", sheet.alignment);
		json.addProperty("pronouns", sheet.pronouns);
		JsonObject stats = new JsonObject();
		String[] labels = { "strength", "dexterity", "constitution", "intelligence", "wisdom",
				"charisma" };
		for (int i = 0; i < labels.length; i++)
		{
			stats.addProperty(labels[i], sheet.stats[i]);
		}
		json.add("stats", stats);
		json.addProperty("hp", record.currentHp);
		json.addProperty("max_hp", sheet.maxHp);
		json.addProperty("ac", sheet.ac());
		json.addProperty("xp", sheet.xp);
		json.addProperty("weapon", sheet.weaponName);
		json.add("armor", stringArray(sheet.armorNames));
		json.addProperty("shield", sheet.shieldName);
		json.add("carried", stringArray(sheet.carriedNames));
		json.add("known_spells", stringArray(
				com.rohzek.rpg.game.magic.Spells.startingKnown(sheet.className)));
		json.addProperty("abilities", sheet.abilitiesText());
		json.add("coins", coinsJson(record.coins));
		json.addProperty("opinion", record.opinion);
		json.addProperty("alive", record.alive);
		if (!record.alive)
		{
			json.addProperty("status", "deceased");
		}
		JsonObject history = new JsonObject();
		history.addProperty("helped", record.helped);
		history.addProperty("healed", record.healed);
		history.addProperty("robbed", record.robbed);
		history.addProperty("attacked", record.attacked);
		history.addProperty("harmed", record.harmed);
		history.addProperty("times_met", record.timesMet);
		json.add("history", history);
		json.add("personality", stringArray(record.personality));
		JsonObject dialogue = new JsonObject();
		dialogue.addProperty("visits", record.dialogueVisits);
		JsonObject visitsBy = new JsonObject();
		for (Map.Entry<String, Integer> entry : record.dialogueVisitsBy.entrySet())
		{
			visitsBy.addProperty(entry.getKey(), entry.getValue());
		}
		dialogue.add("visits_by", visitsBy);
		dialogue.add("topics_done", stringArray(record.dialogueTopicsDone));
		dialogue.add("opinion_seen", stringArray(record.dialogueOpinionSeen));
		json.add("dialogue", dialogue);
		json.addProperty("last_seen", record.lastSeen);
		json.addProperty("last_character", record.lastCharacter);
		json.addProperty("steal_dc", sheet.stealDc);
		json.addProperty("blurb", sheet.blurb);
		return new GsonBuilder().setPrettyPrinting().create().toJson(json) + "\n";
	}

	static Record read(Path file)
	{
		try
		{
			JsonObject json = JsonParser.parseString(Files.readString(file, StandardCharsets.UTF_8))
					.getAsJsonObject();
			Record record = new Record();
			NpcSheet sheet = record.sheet;
			record.id = str(json, "id");
			record.origin = str(json, "origin");
			sheet.name = str(json, "name");
			sheet.race = str(json, "race");
			sheet.className = str(json, "class");
			sheet.level = integer(json, "level", 1);
			sheet.alignment = str(json, "alignment");
		sheet.pronouns = str(json, "pronouns") == null ? "" : str(json, "pronouns");
			if (json.has("stats") && json.get("stats").isJsonObject())
			{
				JsonObject stats = json.getAsJsonObject("stats");
				String[] labels = { "strength", "dexterity", "constitution", "intelligence",
						"wisdom", "charisma" };
				for (int i = 0; i < labels.length; i++)
				{
					sheet.stats[i] = integer(stats, labels[i], 10);
				}
			}
			record.currentHp = integer(json, "hp", 1);
			sheet.maxHp = integer(json, "max_hp", Math.max(1, record.currentHp));
			sheet.xp = integer(json, "xp", 0);
			sheet.weaponName = str(json, "weapon");
			sheet.armorNames = stringList(json, "armor");
			sheet.shieldName = str(json, "shield");
			sheet.carriedNames = stringList(json, "carried");
			record.coins = readCoins(json);
			record.opinion = integer(json, "opinion", 0);
			record.alive = !json.has("alive") || json.get("alive").getAsBoolean();
			if (json.has("history") && json.get("history").isJsonObject())
			{
				JsonObject history = json.getAsJsonObject("history");
				record.helped = bool(history, "helped");
				record.healed = bool(history, "healed");
				record.robbed = bool(history, "robbed");
				record.attacked = bool(history, "attacked");
				record.harmed = bool(history, "harmed");
				record.timesMet = integer(history, "times_met", 0);
			}
			record.personality = stringList(json, "personality");
			if (json.has("dialogue") && json.get("dialogue").isJsonObject())
			{
				JsonObject dialogue = json.getAsJsonObject("dialogue");
				record.dialogueVisits = integer(dialogue, "visits", 0);
				if (dialogue.has("visits_by") && dialogue.get("visits_by").isJsonObject())
				{
					for (Map.Entry<String, JsonElement> entry : dialogue
							.getAsJsonObject("visits_by").entrySet())
					{
						record.dialogueVisitsBy.put(entry.getKey(),
								entry.getValue().getAsInt());
					}
				}
				record.dialogueTopicsDone = stringList(dialogue, "topics_done");
				record.dialogueOpinionSeen = stringList(dialogue, "opinion_seen");
			}
			// Older sheets have no personality: derive the same traits
			// the NPC would have been generated with, from the stable id.
			if (record.personality.isEmpty() && "dungeon".equals(record.origin)
					&& record.id != null)
			{
				record.personality = Dialogue.traitsFor(record.id);
			}
			record.lastSeen = str(json, "last_seen");
			record.lastCharacter = str(json, "last_character");
			sheet.stealDc = integer(json, "steal_dc", 12);
			sheet.blurb = str(json, "blurb") == null ? "" : str(json, "blurb");
			return record.id == null ? null : record;
		} catch (IOException | RuntimeException e)
		{
			System.err.println("NPC sheet " + file + " could not be read: " + e.getMessage());
			return null;
		}
	}

	private static JsonArray stringArray(List<String> values)
	{
		JsonArray array = new JsonArray();
		for (String value : values)
		{
			array.add(value);
		}
		return array;
	}

	private static List<String> stringList(JsonObject json, String key)
	{
		List<String> values = new ArrayList<>();
		if (json.has(key) && json.get(key).isJsonArray())
		{
			for (JsonElement element : json.getAsJsonArray(key))
			{
				values.add(element.getAsString());
			}
		}
		return values;
	}

	private static JsonObject coinsJson(Coins coins)
	{
		JsonObject json = new JsonObject();
		json.addProperty("copper", coins.get(Coins.CP));
		json.addProperty("silver", coins.get(Coins.SP));
		json.addProperty("electrum", coins.get(Coins.EP));
		json.addProperty("gold", coins.get(Coins.GP));
		json.addProperty("platinum", coins.get(Coins.PP));
		return json;
	}

	private static Coins readCoins(JsonObject json)
	{
		if (!json.has("coins") || !json.get("coins").isJsonObject())
		{
			return new Coins();
		}
		JsonObject coins = json.getAsJsonObject("coins");
		return new Coins(integer(coins, "copper", 0), integer(coins, "silver", 0),
				integer(coins, "electrum", 0), integer(coins, "gold", 0),
				integer(coins, "platinum", 0));
	}

	private static String str(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element == null || element.isJsonNull() ? null : element.getAsString();
	}

	private static int integer(JsonObject json, String key, int fallback)
	{
		JsonElement element = json.get(key);
		return element == null || element.isJsonNull() ? fallback : element.getAsInt();
	}

	private static boolean bool(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element != null && !element.isJsonNull() && element.getAsBoolean();
	}
}
