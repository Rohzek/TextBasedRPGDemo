package com.rohzek.rpg.util.savegame;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.dungeon.Direction;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.util.AppPaths;

/**
 * A dungeon run in progress, saved as plain JSON {@code .run} beside the
 * {@code .char}: seed, floor, the full room graph with contents/state,
 * player position, and a character snapshot (same JSON shape as the
 * .char, embedded). Autosaved on room entry. Leaving after the boss
 * banks the snapshot into the .char and deletes the .run; death deletes
 * both -- permadeath.
 *
 * All file operations are scoped to the characters directory under the
 * game home ({@code --home}/{@code RPG_HOME} respected via AppPaths),
 * and character names are sanitized before they become file names.
 */
public final class RunSave
{
	public static final int VERSION = 1;

	public long seed;
	public int floor;
	public boolean bossDefeated;
	public int currentRoomId;
	public int previousRoomId;
	/** Direction the player entered the current room from, or null. */
	public Direction enteredFrom;
	public Character character;
	public Dungeon dungeon;

	private RunSave()
	{
	}

	public static RunSave of(Character character, Dungeon dungeon, int currentRoomId, int previousRoomId,
			boolean bossDefeated)
	{
		return of(character, dungeon, currentRoomId, previousRoomId, bossDefeated, null);
	}

	public static RunSave of(Character character, Dungeon dungeon, int currentRoomId, int previousRoomId,
			boolean bossDefeated, Direction enteredFrom)
	{
		RunSave run = new RunSave();
		run.seed = dungeon.seed;
		run.floor = dungeon.floor;
		run.bossDefeated = bossDefeated;
		run.currentRoomId = currentRoomId;
		run.previousRoomId = previousRoomId;
		run.enteredFrom = enteredFrom;
		run.character = character;
		run.dungeon = dungeon;
		return run;
	}

	// ------------------------------------------------------------------
	// File locations (scoped to the characters dir)
	// ------------------------------------------------------------------

	/** File-safe base name for a character: "Erika" -> "Erika". */
	public static String fileBase(String characterName)
	{
		String base = characterName == null ? "" : characterName.replaceAll("[^A-Za-z0-9._-]", "_");
		base = base.replaceAll("^\\.+", "").replace("..", "_");
		return base.isBlank() ? "character" : base;
	}

	public static Path charFile(String characterName)
	{
		return scoped(AppPaths.charactersDir(), fileBase(characterName) + ".char");
	}

	public static Path runFile(String characterName)
	{
		return scoped(AppPaths.charactersDir(), fileBase(characterName) + ".run");
	}

	/** Resolve inside a directory, refusing anything that escapes it. */
	static Path scoped(Path directory, String fileName)
	{
		Path base = directory.toAbsolutePath().normalize();
		Path resolved = base.resolve(fileName).normalize();
		if (!resolved.getParent().equals(base))
		{
			throw new IllegalArgumentException("Refusing path outside characters dir: " + fileName);
		}
		return resolved;
	}

	public static boolean runExists(String characterName)
	{
		return Files.exists(runFile(characterName));
	}

	public void write()
	{
		write(runFile(this.character.name));
	}

	public void write(Path file)
	{
		try
		{
			Files.createDirectories(file.getParent());
			Files.writeString(file, toJson(), StandardCharsets.UTF_8);
		} catch (IOException e)
		{
			e.printStackTrace();
		}
	}

	public static RunSave read(String characterName)
	{
		return read(runFile(characterName));
	}

	public static RunSave read(Path file)
	{
		try
		{
			return fromJson(Files.readString(file, StandardCharsets.UTF_8));
		} catch (IOException e)
		{
			e.printStackTrace();
			return null;
		}
	}

	public static void deleteRun(String characterName)
	{
		deleteQuietly(runFile(characterName));
	}

	/**
	 * Permadeath: delete the character and run saves, nothing else.
	 * Returns true if a character file was actually deleted.
	 */
	public static boolean deleteCharacterAndRun(String characterName)
	{
		boolean deletedChar = deleteQuietly(charFile(characterName));
		deleteQuietly(runFile(characterName));
		return deletedChar;
	}

	private static boolean deleteQuietly(Path file)
	{
		try
		{
			return Files.deleteIfExists(file);
		} catch (IOException e)
		{
			e.printStackTrace();
			return false;
		}
	}

	// ------------------------------------------------------------------
	// JSON
	// ------------------------------------------------------------------

	public String toJson()
	{
		JsonObject json = new JsonObject();
		json.addProperty("version", VERSION);
		json.addProperty("seed", this.seed);
		json.addProperty("floor", this.floor);
		json.addProperty("boss_defeated", this.bossDefeated);
		json.addProperty("current_room", this.currentRoomId);
		json.addProperty("previous_room", this.previousRoomId);
		json.addProperty("entered_from", this.enteredFrom == null ? null : this.enteredFrom.name());
		json.add("character", JsonParser.parseString(Save.toJson(this.character)));
		json.add("dungeon", dungeonToJson(this.dungeon));
		Gson gson = new GsonBuilder().serializeNulls().setPrettyPrinting().create();
		return gson.toJson(json);
	}

	public static RunSave fromJson(String text)
	{
		try
		{
			JsonObject json = JsonParser.parseString(text).getAsJsonObject();
			RunSave run = new RunSave();
			run.seed = json.get("seed").getAsLong();
			run.floor = json.get("floor").getAsInt();
			run.bossDefeated = json.get("boss_defeated").getAsBoolean();
			run.currentRoomId = json.get("current_room").getAsInt();
			run.previousRoomId = json.get("previous_room").getAsInt();
			String entered = getNullableString(json, "entered_from");
			run.enteredFrom = entered == null ? null : Direction.valueOf(entered);
			run.character = Load.fromJson(json.getAsJsonObject("character").toString());
			run.dungeon = dungeonFromJson(json.getAsJsonObject("dungeon"));
			if (run.character == null || run.dungeon == null || run.dungeon.room(run.currentRoomId) == null)
			{
				return null;
			}
			return run;
		} catch (RuntimeException e)
		{
			e.printStackTrace();
			return null;
		}
	}

	private static JsonObject dungeonToJson(Dungeon dungeon)
	{
		JsonObject json = new JsonObject();
		json.addProperty("width", dungeon.width);
		json.addProperty("height", dungeon.height);
		json.addProperty("floor", dungeon.floor);
		json.addProperty("seed", dungeon.seed);
		json.addProperty("start_id", dungeon.startId);
		json.addProperty("boss_id", dungeon.bossId);
		JsonArray rooms = new JsonArray();
		for (Room room : dungeon.rooms)
		{
			rooms.add(roomToJson(room));
		}
		json.add("rooms", rooms);
		return json;
	}

	private static Dungeon dungeonFromJson(JsonObject json)
	{
		Dungeon dungeon = new Dungeon();
		dungeon.width = json.get("width").getAsInt();
		dungeon.height = json.get("height").getAsInt();
		dungeon.floor = json.get("floor").getAsInt();
		dungeon.seed = json.get("seed").getAsLong();
		dungeon.startId = json.get("start_id").getAsInt();
		dungeon.bossId = json.get("boss_id").getAsInt();
		for (JsonElement element : json.getAsJsonArray("rooms"))
		{
			dungeon.rooms.add(roomFromJson(element.getAsJsonObject()));
		}
		return dungeon;
	}

	private static JsonObject roomToJson(Room room)
	{
		JsonObject json = new JsonObject();
		json.addProperty("id", room.id);
		json.addProperty("x", room.x);
		json.addProperty("y", room.y);
		JsonArray exits = new JsonArray();
		for (Direction direction : room.exits)
		{
			exits.add(direction.name());
		}
		json.add("exits", exits);
		json.addProperty("kind", room.kind.name());
		json.addProperty("feature", room.feature);
		json.addProperty("description", room.description);
		json.addProperty("look_description", room.lookDescription);
		json.addProperty("enemy_name", room.enemyName);
		json.addProperty("enemy_base_name", room.enemyBaseName);
		json.addProperty("boss", room.boss);
		json.addProperty("mimic", room.mimic);
		json.addProperty("enemy_hp", room.enemyHp);
		json.addProperty("enemy_max_hp", room.enemyMaxHp);
		json.addProperty("enemy_ac", room.enemyAc);
		json.addProperty("enemy_xp", room.enemyXp);
		json.addProperty("enemy_attack_bonus", room.enemyAttackBonus);
		json.add("enemy_actions", stringArray(room.enemyActions));
		json.add("enemy_loot_items", stringArray(room.enemyLootItems));
		json.add("enemy_loot_coins", TownCoinsJson.of(room.enemyLootCoins));
		json.add("loot_items", stringArray(room.lootItems));
		json.add("loot_coins", TownCoinsJson.of(room.lootCoins));
		json.add("hidden_items", stringArray(room.hiddenItems));
		json.add("hidden_coins", TownCoinsJson.of(room.hiddenCoins));
		json.addProperty("npc_name", room.npcName);
		json.addProperty("npc_kind", room.npcKind);
		json.addProperty("visited", room.visited);
		json.addProperty("searched", room.searched);
		json.addProperty("feature_resolved", room.featureResolved);
		json.addProperty("npc_talked", room.npcTalked);
		return json;
	}

	private static Room roomFromJson(JsonObject json)
	{
		Room room = new Room(json.get("id").getAsInt(), json.get("x").getAsInt(), json.get("y").getAsInt());
		room.exits = EnumSet.noneOf(Direction.class);
		for (JsonElement element : json.getAsJsonArray("exits"))
		{
			room.exits.add(Direction.valueOf(element.getAsString()));
		}
		room.kind = Room.Kind.valueOf(json.get("kind").getAsString());
		room.feature = getNullableString(json, "feature");
		room.description = getNullableString(json, "description");
		String look = getNullableString(json, "look_description");
		room.lookDescription = look == null ? "" : look;
		room.enemyName = getNullableString(json, "enemy_name");
		room.enemyBaseName = getNullableString(json, "enemy_base_name");
		room.boss = json.get("boss").getAsBoolean();
		room.mimic = json.get("mimic").getAsBoolean();
		room.enemyHp = json.get("enemy_hp").getAsInt();
		room.enemyMaxHp = json.get("enemy_max_hp").getAsInt();
		room.enemyAc = json.get("enemy_ac").getAsInt();
		room.enemyXp = json.get("enemy_xp").getAsInt();
		room.enemyAttackBonus = json.has("enemy_attack_bonus") ? json.get("enemy_attack_bonus").getAsInt() : 2;
		room.enemyActions = stringList(json.getAsJsonArray("enemy_actions"));
		room.enemyLootItems = stringList(json.getAsJsonArray("enemy_loot_items"));
		room.enemyLootCoins = TownCoinsJson.read(json, "enemy_loot_coins", "enemy_loot_copper");
		room.lootItems = stringList(json.getAsJsonArray("loot_items"));
		room.lootCoins = TownCoinsJson.read(json, "loot_coins", "loot_copper");
		room.hiddenItems = stringList(json.getAsJsonArray("hidden_items"));
		room.hiddenCoins = TownCoinsJson.read(json, "hidden_coins", "hidden_copper");
		room.npcName = getNullableString(json, "npc_name");
		room.npcKind = getNullableString(json, "npc_kind");
		room.visited = json.get("visited").getAsBoolean();
		room.searched = json.get("searched").getAsBoolean();
		room.featureResolved = json.get("feature_resolved").getAsBoolean();
		room.npcTalked = json.get("npc_talked").getAsBoolean();
		return room;
	}

	private static String getNullableString(JsonObject json, String key)
	{
		JsonElement element = json.get(key);
		return element == null || element.isJsonNull() ? null : element.getAsString();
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

	private static List<String> stringList(JsonArray array)
	{
		List<String> values = new ArrayList<>();
		for (JsonElement element : array)
		{
			values.add(element.getAsString());
		}
		return values;
	}
}
