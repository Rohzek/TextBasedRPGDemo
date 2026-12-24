import { Character } from "../../game/character/Character.js";
import { Direction } from "../../game/dungeon/Direction.js";
import { Dungeon } from "../../game/dungeon/Dungeon.js";
import { Room } from "../../game/dungeon/Room.js";
import { DroppedItems } from "../../game/items/DroppedItems.js";
import { NpcSheet } from "../../game/npc/NpcSheet.js";
import { JavaRandom } from "../JavaRandom.js";
import { Load } from "./Load.js";
import { Save } from "./Save.js";
import { Storage, saveFileBase } from "./SaveStorage.js";
import { TownCoinsJson } from "./TownCoinsJson.js";

type JsonObject = Record<string, unknown>;

/**
 * A dungeon run in progress, saved as plain JSON `.run` beside the
 * `.char`: seed, floor, the full room graph with contents/state,
 * player position, and a character snapshot (same JSON shape as the
 * .char, embedded). Autosaved on room entry. Leaving after the boss
 * banks the snapshot into the .char and deletes the .run; death deletes
 * both -- permadeath.
 *
 * Web port: documents live in {@link Storage.current} under the
 * character's sanitized name (see SaveStorage); there are no file
 * paths. `seed` is a number (contract: bigint only inside
 * Rng/JavaRandom/SeedHash), so a seed past 2^53 would lose integer
 * precision in JSON exactly as it would in any JSON number.
 */
export class RunSave
{
	public static readonly VERSION = 1;

	public seed = 0;
	public floor = 0;
	public bossDefeated = false;
	/**
	 * Run committed (left the floor-1 entrance room; door
	 * slammed). Absent in older run saves: migrated true unless
	 * still standing uncommitted in the entrance.
	 */
	public committed = false;
	public currentRoomId = 0;
	public previousRoomId = 0;
	/** Direction the player entered the current room from, or null. */
	public enteredFrom: Direction | null = null;
	public character!: Character;
	public dungeon!: Dungeon;

	private constructor()
	{
	}

	public static of(character: Character, dungeon: Dungeon, currentRoomId: number,
		previousRoomId: number, bossDefeated: boolean,
		enteredFrom: Direction | null = null,
		committed = false): RunSave
	{
		const run = new RunSave();
		run.seed = dungeon.seed;
		run.floor = dungeon.floor;
		run.bossDefeated = bossDefeated;
		run.currentRoomId = currentRoomId;
		run.previousRoomId = previousRoomId;
		run.enteredFrom = enteredFrom;
		run.committed = committed || dungeon.floor > 1;
		run.character = character;
		run.dungeon = dungeon;
		return run;
	}

	// ------------------------------------------------------------------
	// Document locations (scoped by sanitized character name)
	// ------------------------------------------------------------------

	/** File-safe base name for a character: "Erika" -> "Erika". */
	public static fileBase(characterName: string | null): string
	{
		return saveFileBase(characterName);
	}

	public static runExists(characterName: string): boolean
	{
		return Storage.current.runExists(characterName);
	}

	public write(): void
	{
		Storage.current.writeRun(this.character.name, this.toJson());
	}

	public static read(characterName: string): RunSave | null
	{
		const text = Storage.current.readRun(characterName);
		return text == null ? null : RunSave.fromJson(text);
	}

	public static deleteRun(characterName: string): void
	{
		Storage.current.deleteRun(characterName);
	}

	/**
	 * Permadeath: delete the character and run saves, nothing else.
	 * Returns true if a character document was actually deleted.
	 */
	public static deleteCharacterAndRun(characterName: string): boolean
	{
		return Storage.current.deleteCharacter(characterName);
	}

	// ------------------------------------------------------------------
	// JSON
	// ------------------------------------------------------------------

	public toJson(): string
	{
		const json = {
			version: RunSave.VERSION,
			seed: this.seed,
			floor: this.floor,
			boss_defeated: this.bossDefeated,
			committed: this.committed,
			current_room: this.currentRoomId,
			previous_room: this.previousRoomId,
			entered_from: this.enteredFrom == null ? null : enumName(this.enteredFrom),
			character: JSON.parse(Save.toJson(this.character)) as unknown,
			dungeon: RunSave.dungeonToJson(this.dungeon),
		};
		return JSON.stringify(json, null, 2);
	}

	public static fromJson(text: string): RunSave | null
	{
		try
		{
			const json = asObject(JSON.parse(text));
			const run = new RunSave();
			run.seed = getLong(json, "seed");
			run.floor = getInt(json, "floor");
			run.bossDefeated = asBoolean(json["boss_defeated"]);
			run.currentRoomId = getInt(json, "current_room");
			run.previousRoomId = getInt(json, "previous_room");
			const entered = getNullableString(json, "entered_from");
			run.enteredFrom = entered == null ? null : directionValueOf(entered);
			run.character = Load.fromJson(JSON.stringify(json["character"]))!;
			run.dungeon = RunSave.dungeonFromJson(asObject(json["dungeon"]));
			run.committed = has(json, "committed")
				? asBoolean(json["committed"])
				: run.floor > 1 || run.currentRoomId !== run.dungeon.startId
					|| run.dungeon.rooms.some((room) => room.visited
						&& room.id !== run.dungeon.startId);
			if (run.character == null || run.dungeon == null
				|| run.dungeon.room(run.currentRoomId) == null)
			{
				return null;
			}
			return run;
		} catch (e)
		{
			console.error(e);
			return null;
		}
	}

	private static dungeonToJson(dungeon: Dungeon): object
	{
		const rooms: object[] = [];
		for (const room of dungeon.rooms)
		{
			rooms.push(RunSave.roomToJson(room));
		}
		return {
			bedroll_used: dungeon.bedrollUsed,
			tent_used: dungeon.tentUsed,
		// 0.6.0: carried torch/lantern light + wounded-ally.
		// Absent in older .run saves (defaults null on load).
		carried_light: dungeon.carriedLight === null ? null : {
			kind: dungeon.carriedLight.kind,
			rooms_left: dungeon.carriedLight.roomsLeft,
		},
		ally: dungeon.ally === null ? null : {
			name: dungeon.ally.name,
			race: dungeon.ally.race,
			class_name: dungeon.ally.className,
			level: dungeon.ally.level,
			hp: dungeon.ally.hp,
			max_hp: dungeon.ally.maxHp,
			ac: dungeon.ally.ac,
			dex_mod: dungeon.ally.dexMod,
			weapon: dungeon.ally.weapon,
			weapon_damage: dungeon.ally.weaponDamage,
			attack_bonus: dungeon.ally.attackBonus,
			damage_bonus: dungeon.ally.damageBonus,
			from_room_id: dungeon.ally.fromRoomId,
			down: dungeon.ally.down,
		},
			width: dungeon.width,
			height: dungeon.height,
			floor: dungeon.floor,
			seed: dungeon.seed,
			start_id: dungeon.startId,
			boss_id: dungeon.bossId,
			rooms,
		};
	}

	private static dungeonFromJson(json: JsonObject): Dungeon
	{
		const dungeon = new Dungeon();
		dungeon.bedrollUsed = has(json, "bedroll_used")
			&& asBoolean(json["bedroll_used"]);
		// 0.6.0: tent rest is its own once-per-run use; older
		// saves have no tent_used and default to unused.
		dungeon.tentUsed = has(json, "tent_used")
			&& asBoolean(json["tent_used"]);
		// 0.6.0 carried light / ally (absent in older saves).
		if (has(json, "carried_light") && json["carried_light"] != null
			&& typeof json["carried_light"] === "object")
		{
			const light = json["carried_light"] as JsonObject;
			if (light["kind"] === "torch" || light["kind"] === "lantern")
			{
				dungeon.carriedLight = {
					kind: light["kind"],
					roomsLeft: Math.max(1, has(light, "rooms_left")
						? getInt(light, "rooms_left") : 1),
				};
			}
		}
		if (has(json, "ally") && json["ally"] != null
			&& typeof json["ally"] === "object")
		{
			const ally = json["ally"] as JsonObject;
			if (typeof ally["name"] === "string" && ally["name"] !== "")
			{
				const intOr = (key: string, fallback: number): number =>
					has(ally, key) ? getInt(ally, key) : fallback;
				dungeon.ally = {
					name: getNullableString(ally, "name") ?? "",
					race: getNullableString(ally, "race") ?? "",
					className: getNullableString(ally, "class_name") ?? "",
					level: Math.max(1, intOr("level", 1)),
					hp: intOr("hp", 1),
					maxHp: Math.max(1, intOr("max_hp", 1)),
					ac: intOr("ac", 10),
					dexMod: intOr("dex_mod", 0),
					weapon: getNullableString(ally, "weapon") ?? "",
					weaponDamage: getNullableString(ally, "weapon_damage") || "1d6",
					attackBonus: intOr("attack_bonus", 0),
					damageBonus: intOr("damage_bonus", 0),
					fromRoomId: intOr("from_room_id", -1),
					down: has(ally, "down") && asBoolean(ally["down"]),
				};
			}
		}
		dungeon.width = getInt(json, "width");
		dungeon.height = getInt(json, "height");
		dungeon.floor = getInt(json, "floor");
		dungeon.seed = getLong(json, "seed");
		dungeon.startId = getInt(json, "start_id");
		dungeon.bossId = getInt(json, "boss_id");
		for (const element of asArray(json["rooms"]))
		{
			dungeon.rooms.push(RunSave.roomFromJson(asObject(element)));
		}
		return dungeon;
	}

	private static roomToJson(room: Room): object
	{
		const exits: string[] = [];
		for (const direction of room.exits)
		{
			exits.push(enumName(direction));
		}
		return {
			id: room.id,
			x: room.x,
			y: room.y,
			exits,
			kind: enumName(room.kind),
			feature: room.feature,
			description: room.description,
			look_description: room.lookDescription,
			enemy_name: room.enemyName,
			enemy_base_name: room.enemyBaseName,
			boss: room.boss,
			mimic: room.mimic,
			enemy_hp: room.enemyHp,
			enemy_max_hp: room.enemyMaxHp,
			enemy_ac: room.enemyAc,
			enemy_xp: room.enemyXp,
			enemy_attack_bonus: room.enemyAttackBonus,
			enemy_actions: stringArray(room.enemyActions),
			enemy_loot_items: stringArray(room.enemyLootItems),
			enemy_loot_coins: TownCoinsJson.of(room.enemyLootCoins),
			loot_items: stringArray(room.lootItems),
			loot_coins: TownCoinsJson.of(room.lootCoins),
			hidden_items: stringArray(room.hiddenItems),
			hidden_coins: TownCoinsJson.of(room.hiddenCoins),
			npc_name: room.npcName,
			npc_kind: room.npcKind,
			visited: room.visited,
			looked_around: room.lookedAround,
			examined: room.examined,
			descriptions_shown: room.descriptionsShown,
			searched: room.searched,
			lit: room.lit,
			illuminated: room.illuminated,
			// 0.6.0 room state (absent in older saves).
			placed_light: room.placedLight,
			carried_lit: room.carriedLit,
			fountain_refills: room.fountainRefills,
			dropped_items: room.droppedItems.map(
				(d) => DroppedItems.toJson(d)),
			marked: room.marked,
			feature_locked: room.featureLocked,
			hazard: room.hazard,
			foraged: room.foraged,
			dark: room.dark,
			feature_resolved: room.featureResolved,
			npc_talked: room.npcTalked,
			npc_hp: room.npcHp,
			npc_max_hp: room.npcMaxHp,
			npc_resolved: room.npcResolved,
			npc_partial_reward: room.npcPartialReward,
			npc_reward_item: room.npcRewardItem,
			npc_reward_coins: TownCoinsJson.of(room.npcRewardCoins),
			npc_id: room.npcId,
			npc_personal_name: room.npcPersonalName,
			npc_race: room.npcRace,
			npc_class: room.npcClass,
			npc_level: room.npcLevel,
			npc_alignment: room.npcAlignment,
			npc_stats: [...room.npcStats],
			npc_weapon: room.npcWeapon,
			npc_armor: stringArray(room.npcArmor),
			npc_shield: room.npcShield,
			npc_carried: stringArray(room.npcCarried),
			npc_stock: stringArray(room.npcStock),
			npc_coins: TownCoinsJson.of(room.npcCoins),
			npc_opinion: room.npcOpinion,
			npc_steal_dc: room.npcStealDc,
			npc_dead: room.npcDead,
			npc_returning: room.npcReturning,
			npc_helped: room.npcHelped,
			npc_healed_flag: room.npcHealedFlag,
			npc_robbed: room.npcRobbed,
			npc_attacked: room.npcAttacked,
			npc_harmed: room.npcHarmed,
			npc_times_met: room.npcTimesMet,
			npc_lay_pool: room.npcLayPool,
			npc_smites: room.npcSmites,
			npc_greater_smites: room.npcGreaterSmites,
			npc_second_wind_used: room.npcSecondWindUsed,
			npc_personality: stringArray(room.npcPersonality),
			npc_dialogue_visits: room.npcDialogueVisits,
			npc_dialogue_visits_by: Object.fromEntries(room.npcDialogueVisitsBy),
			npc_dialogue_topics_done: stringArray(room.npcDialogueTopicsDone),
			npc_dialogue_opinion_seen: stringArray(room.npcDialogueOpinionSeen),
		};
	}

	private static roomFromJson(json: JsonObject): Room
	{
		const room = new Room(getInt(json, "id"), getInt(json, "x"), getInt(json, "y"));
		room.exits = new Set<Direction>();
		for (const element of asArray(json["exits"]))
		{
			room.exits.add(directionValueOf(asString(element)));
		}
		room.kind = roomKindValueOf(asString(json["kind"]));
		room.feature = getNullableString(json, "feature");
		room.description = getNullableString(json, "description")!;
		const look = getNullableString(json, "look_description");
		room.lookDescription = look == null ? "" : look;
		room.enemyName = getNullableString(json, "enemy_name");
		room.enemyBaseName = getNullableString(json, "enemy_base_name");
		room.boss = asBoolean(json["boss"]);
		room.mimic = asBoolean(json["mimic"]);
		room.enemyHp = getInt(json, "enemy_hp");
		room.enemyMaxHp = getInt(json, "enemy_max_hp");
		room.enemyAc = getInt(json, "enemy_ac");
		room.enemyXp = getInt(json, "enemy_xp");
		room.enemyAttackBonus = has(json, "enemy_attack_bonus")
			? getInt(json, "enemy_attack_bonus") : 2;
		room.enemyActions = stringList(asArray(json["enemy_actions"]));
		room.enemyLootItems = stringList(asArray(json["enemy_loot_items"]));
		room.enemyLootCoins = TownCoinsJson.read(json, "enemy_loot_coins", "enemy_loot_copper");
		room.lootItems = stringList(asArray(json["loot_items"]));
		room.lootCoins = TownCoinsJson.read(json, "loot_coins", "loot_copper");
		room.hiddenItems = stringList(asArray(json["hidden_items"]));
		room.hiddenCoins = TownCoinsJson.read(json, "hidden_coins", "hidden_copper");
		room.npcName = getNullableString(json, "npc_name");
		room.npcKind = getNullableString(json, "npc_kind");
		room.lookedAround = has(json, "looked_around") && asBoolean(json["looked_around"]);
		room.examined = has(json, "examined") && asBoolean(json["examined"]);
		// Map discovery persists per room in "visited". Old run
		// saves without it migrate: a room already described /
		// looked at / examined was plainly visited; the current
		// room is re-marked visited on resume either way.
		room.visited = has(json, "visited") ? asBoolean(json["visited"])
			: room.lookedAround || room.examined
				|| (has(json, "descriptions_shown")
					&& getInt(json, "descriptions_shown") > 0);
		// Old run saves: a visited room was already described, so
		// resuming it is a repeat visit, not a first.
		room.descriptionsShown = has(json, "descriptions_shown")
			? getInt(json, "descriptions_shown") : (room.visited ? 1 : 0);
		room.searched = asBoolean(json["searched"]);
		room.lit = has(json, "lit") && asBoolean(json["lit"]);
		room.marked = has(json, "marked") && asBoolean(json["marked"]);
		room.featureLocked = has(json, "feature_locked")
			&& asBoolean(json["feature_locked"]);
		room.hazard = getNullableString(json, "hazard");
		room.foraged = has(json, "foraged") && asBoolean(json["foraged"]);
		// Dark/lit: old run saves predate dark rooms, so their
		// rooms are simply lit and detailed as before.
		room.illuminated = has(json, "illuminated") && asBoolean(json["illuminated"]);
		room.dark = has(json, "dark") && asBoolean(json["dark"]);
		room.lit = has(json, "lit") ? asBoolean(json["lit"]) : !room.dark;
		// 0.6.0 room state; older saves default to none/0/empty.
		room.placedLight = has(json, "placed_light")
			? getNullableString(json, "placed_light") : null;
		room.carriedLit = has(json, "carried_lit")
			&& asBoolean(json["carried_lit"]);
		room.fountainRefills = has(json, "fountain_refills")
			? Math.max(0, getInt(json, "fountain_refills")) : 0;
		room.droppedItems = has(json, "dropped_items")
			? DroppedItems.listFromJson(json["dropped_items"]) : [];
		room.featureResolved = asBoolean(json["feature_resolved"]);
		room.npcTalked = asBoolean(json["npc_talked"]);
		room.npcHp = has(json, "npc_hp") ? getInt(json, "npc_hp") : 0;
		room.npcMaxHp = has(json, "npc_max_hp") ? getInt(json, "npc_max_hp") : 0;
		room.npcResolved = has(json, "npc_resolved") && asBoolean(json["npc_resolved"]);
		room.npcPartialReward = has(json, "npc_partial_reward")
			&& asBoolean(json["npc_partial_reward"]);
		room.npcRewardItem = getNullableString(json, "npc_reward_item");
		room.npcRewardCoins = TownCoinsJson.read(json, "npc_reward_coins", null);
		room.npcId = getNullableString(json, "npc_id");
		room.npcPersonalName = getNullableString(json, "npc_personal_name");
		room.npcRace = getNullableString(json, "npc_race");
		room.npcClass = getNullableString(json, "npc_class");
		room.npcLevel = has(json, "npc_level") ? getInt(json, "npc_level") : 0;
		room.npcAlignment = getNullableString(json, "npc_alignment");
		if (has(json, "npc_stats") && Array.isArray(json["npc_stats"]))
		{
			for (const element of json["npc_stats"] as unknown[])
			{
				room.npcStats.push(asInt(element));
			}
		}
		room.npcWeapon = getNullableString(json, "npc_weapon");
		if (has(json, "npc_armor"))
		{
			room.npcArmor = stringList(asArray(json["npc_armor"]));
		}
		room.npcShield = getNullableString(json, "npc_shield");
		if (has(json, "npc_carried"))
		{
			room.npcCarried = stringList(asArray(json["npc_carried"]));
		}
		if (has(json, "npc_stock"))
		{
			room.npcStock = stringList(asArray(json["npc_stock"]));
		}
		room.npcCoins = TownCoinsJson.read(json, "npc_coins", null);
		room.npcOpinion = has(json, "npc_opinion") ? getInt(json, "npc_opinion") : 0;
		room.npcStealDc = has(json, "npc_steal_dc") ? getInt(json, "npc_steal_dc") : 12;
		room.npcDead = has(json, "npc_dead") && asBoolean(json["npc_dead"]);
		room.npcReturning = has(json, "npc_returning") && asBoolean(json["npc_returning"]);
		room.npcHelped = has(json, "npc_helped") && asBoolean(json["npc_helped"]);
		room.npcHealedFlag = has(json, "npc_healed_flag")
			&& asBoolean(json["npc_healed_flag"]);
		room.npcRobbed = has(json, "npc_robbed") && asBoolean(json["npc_robbed"]);
		room.npcAttacked = has(json, "npc_attacked") && asBoolean(json["npc_attacked"]);
		room.npcHarmed = has(json, "npc_harmed") && asBoolean(json["npc_harmed"]);
		room.npcTimesMet = has(json, "npc_times_met") ? getInt(json, "npc_times_met") : 0;
		room.npcLayPool = has(json, "npc_lay_pool") ? getInt(json, "npc_lay_pool") : -1;
		room.npcSmites = has(json, "npc_smites") ? getInt(json, "npc_smites") : -1;
		room.npcGreaterSmites = has(json, "npc_greater_smites")
			? getInt(json, "npc_greater_smites") : -1;
		room.npcSecondWindUsed = has(json, "npc_second_wind_used")
			&& asBoolean(json["npc_second_wind_used"]);
		// Conversation state; absent in older run saves (migration).
		if (has(json, "npc_personality") && Array.isArray(json["npc_personality"])) {
			room.npcPersonality = stringList(asArray(json["npc_personality"]));
		}
		room.npcDialogueVisits = has(json, "npc_dialogue_visits")
			? getInt(json, "npc_dialogue_visits") : 0;
		if (has(json, "npc_dialogue_visits_by")
				&& typeof json["npc_dialogue_visits_by"] === "object"
				&& json["npc_dialogue_visits_by"] !== null) {
			for (const [name, count] of Object.entries(
					json["npc_dialogue_visits_by"] as JsonObject)) {
				room.npcDialogueVisitsBy.set(name, asInt(count));
			}
		}
		if (has(json, "npc_dialogue_topics_done")
				&& Array.isArray(json["npc_dialogue_topics_done"])) {
			room.npcDialogueTopicsDone = stringList(asArray(json["npc_dialogue_topics_done"]));
		}
		if (has(json, "npc_dialogue_opinion_seen")
				&& Array.isArray(json["npc_dialogue_opinion_seen"])) {
			room.npcDialogueOpinionSeen = stringList(asArray(json["npc_dialogue_opinion_seen"]));
		}
		if (room.npcKind != null && room.npcClass == null)
		{
			// Run save from before dungeon NPC sheets: give them one,
			// deterministically from the room, preserving wounds.
			const hp = room.npcHp;
			const maxHp = room.npcMaxHp;
			const sheet = NpcSheet.generate(1, new JavaRandom(room.id * 31 + 7));
			room.applyNpcSheet(sheet);
			if (maxHp > 0)
			{
				room.npcMaxHp = Math.max(maxHp, sheet.maxHp);
			}
			room.npcHp = hp > 0 ? Math.min(hp, room.npcMaxHp) : room.npcMaxHp;
		}
		return room;
	}
}

/**
 * Java Enum.name(): the member name ("NORTH", "BOSS", ...). Works
 * whether the ported enum is a string enum, a const object, or a
 * class with static instances carrying name/label fields
 * (Direction has dx/dy/label, so it cannot be a plain string enum).
 */
function enumName(value: unknown): string
{
	if (typeof value === "string")
	{
		return value;
	}
	if (value != null && typeof value === "object")
	{
		const fields = value as { name?: unknown; label?: unknown };
		if (typeof fields.name === "string")
		{
			return fields.name;
		}
		if (typeof fields.label === "string")
		{
			return fields.label.toUpperCase();
		}
	}
	return String(value);
}

/**
 * Direction.valueOf: members are reachable as Direction.NORTH etc,
 * per the contract, whatever the enum representation.
 */
function directionValueOf(name: string): Direction
{
	const direction = (Direction as unknown as Record<string, Direction>)[name];
	if (direction === undefined)
	{
		throw new Error("No Direction named " + name);
	}
	return direction;
}

/** Room.Kind.valueOf, same enum convention as Direction. */
function roomKindValueOf(name: string): Room["kind"]
{
	const kinds = (Room as unknown as { Kind: Record<string, Room["kind"]> }).Kind;
	const kind = kinds[name];
	if (kind === undefined)
	{
		throw new Error("No Room.Kind named " + name);
	}
	return kind;
}

function getNullableString(json: JsonObject, key: string): string | null
{
	const element = json[key];
	return element == null ? null : asString(element);
}

function stringArray(values: string[]): string[]
{
	return [...values];
}

function stringList(array: unknown[]): string[]
{
	const values: string[] = [];
	for (const element of array)
	{
		values.push(asString(element));
	}
	return values;
}

// Gson-style strict accessors: a missing or wrong-typed required
// field throws, and fromJson turns that into null, as in Java.

function has(json: JsonObject, key: string): boolean
{
	return Object.prototype.hasOwnProperty.call(json, key);
}

function asObject(element: unknown): JsonObject
{
	if (element == null || typeof element !== "object" || Array.isArray(element))
	{
		throw new Error("Expected a JSON object");
	}
	return element as JsonObject;
}

function asArray(element: unknown): unknown[]
{
	if (!Array.isArray(element))
	{
		throw new Error("Expected a JSON array");
	}
	return element;
}

function asString(element: unknown): string
{
	if (typeof element !== "string")
	{
		throw new Error("Expected a JSON string");
	}
	return element;
}

function asNumber(element: unknown): number
{
	if (typeof element !== "number")
	{
		throw new Error("Expected a JSON number");
	}
	return element;
}

function asInt(element: unknown): number
{
	return Math.trunc(asNumber(element));
}

function asBoolean(element: unknown): boolean
{
	if (typeof element !== "boolean")
	{
		throw new Error("Expected a JSON boolean");
	}
	return element;
}

function getInt(json: JsonObject, key: string): number
{
	return asInt(json[key]);
}

/** Java long seed, held in a JS number (see class comment). */
function getLong(json: JsonObject, key: string): number
{
	return asNumber(json[key]);
}
