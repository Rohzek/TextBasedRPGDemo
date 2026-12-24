import { Coins } from "../character/Coins.js";
import type { Dungeon } from "../dungeon/Dungeon.js";
import type { Room } from "../dungeon/Room.js";
import { Spells } from "../magic/Spells.js";
import { Storage } from "../../util/savegame/SaveStorage.js";
import type { JavaRandom } from "../../util/JavaRandom.js";
import { Dialogue } from "./Dialogue.js";
import { NpcSheet } from "./NpcSheet.js";

/**
 * Persistent NPC registry: one human-readable JSON sheet per
 * generated NPC -- town and dungeon alike. Stable unique ID, full
 * sheet (race, class, level, alignment, stats, HP, gear, coins,
 * opinion), history flags (helped / healed / robbed / attacked /
 * harmed), alive/dead, last seen, and who they last met.
 *
 * Authority: town.json remains authoritative for town services,
 * stock, bank, inn storage, and town NPC state; the town sheets in
 * the registry are synced mirrors written on town load/save.
 * Dungeon NPC sheets are authoritative for identity and memory
 * between runs: when a floor is generated, each NPC room has a
 * chance to draw a returning living dungeon NPC from the registry
 * (helped/healed NPCs weighted likelier and friendly; robbed or
 * attacked ones return wary) instead of generating someone new.
 * Dead NPCs never return; their sheet is marked deceased. Within a
 * run, the .run save carries the live state; updates write back to
 * the sheet as they happen.
 *
 * Manage saves can clear the registry (all sheets). Town sheets are
 * recreated on next town load/save; dungeon NPCs are forgotten and
 * will never return. Resetting the town separately revives town
 * NPCs and rewrites their sheets, but does not erase dungeon NPC
 * memory.
 *
 * Web port: documents live behind the SaveStorage seam
 * (Storage.current readNpc/writeNpc/npcIds/deleteNpc); the JSON
 * sheet shape is identical to the downloadable game's .npc files.
 */
export class NpcRegistry
{
	private constructor()
	{
	}

	/** Chance an NPC room draws a returning NPC instead of someone new. */
	public static readonly RETURN_CHANCE_PERCENT = 35;

	public static newId(): string
	{
		const uuid = typeof globalThis.crypto?.randomUUID === "function"
			? globalThis.crypto.randomUUID()
			: "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) =>
			{
				const r = Math.trunc(Math.random() * 16);
				return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
			});
		return "npc-" + uuid.substring(0, 8);
	}

	public static all(): NpcRegistry.Record[]
	{
		const records: NpcRegistry.Record[] = [];
		for (const id of [...Storage.current.npcIds()].sort())
		{
			const record = NpcRegistry.byId(id);
			if (record !== null)
			{
				records.push(record);
			}
		}
		return records;
	}

	public static byId(id: string | null): NpcRegistry.Record | null
	{
		if (id === null)
		{
			return null;
		}
		const json = Storage.current.readNpc(id);
		return json === null ? null : NpcRegistry.parse(json, id);
	}

	public static count(): number
	{
		return NpcRegistry.all().length;
	}

	/** Delete every sheet in the registry (scoped; nothing else). Returns count. */
	public static clear(): number
	{
		let cleared = 0;
		for (const id of Storage.current.npcIds())
		{
			if (Storage.current.deleteNpc(id))
			{
				cleared++;
			}
		}
		return cleared;
	}

	public static write(record: NpcRegistry.Record): void
	{
		if (record === null || record === undefined || record.id === null)
		{
			return;
		}
		record.lastSeen = new Date().toISOString();
		Storage.current.writeNpc(record.id, NpcRegistry.toJson(record));
	}

	/**
	 * Adopt a freshly generated floor's NPCs into the registry:
	 * returning draw or new sheet per NPC room. Idempotent for rooms
	 * that already carry an ID (resumed runs never re-draw).
	 */
	public static adoptDungeon(dungeon: Dungeon, characterName: string, random: JavaRandom): void
	{
		const used = new Set<string>();
		for (const room of dungeon.rooms)
		{
			if (room.npcKind == null || room.npcId != null)
			{
				continue;
			}
			let returning: NpcRegistry.Record | null = null;
			if (random.nextInt(100) < NpcRegistry.RETURN_CHANCE_PERCENT)
			{
				returning = NpcRegistry.drawReturning(used, random,
						room.npcKind === "merchant");
			}
			if (returning !== null)
			{
				used.add(returning.id as string);
				room.applyNpcRecord(returning, true);
				returning.timesMet++;
				returning.lastCharacter = characterName;
				// They have rested since last time; wounded rooms re-injure.
				returning.currentHp = room.npcHp;
				NpcRegistry.write(returning);
			} else
			{
				const record = room.toNpcRecord();
				record.id = NpcRegistry.newId();
				record.origin = "dungeon";
				record.personality = Dialogue.traitsFor(record.id);
				room.npcPersonality = [...record.personality];
				record.timesMet = 1;
				record.lastCharacter = characterName;
				room.npcId = record.id;
				used.add(record.id);
				NpcRegistry.write(record);
			}
		}
	}

	/** Weighted draw of a living dungeon NPC; dead never return. */
	public static drawReturning(excludeIds: Set<string>, random: JavaRandom,
			merchantRoom = false): NpcRegistry.Record | null
	{
		const candidates: NpcRegistry.Record[] = [];
		const weights: number[] = [];
		let total = 0;
		for (const record of NpcRegistry.all())
		{
			if (!record.alive || record.origin !== "dungeon"
				|| excludeIds.has(record.id as string))
			{
				continue;
			}
			// Merchant rooms draw only Merchant-class returners;
			// other rooms never draw a Merchant out of trade.
			if ((record.sheet.className === "Merchant") !== merchantRoom)
			{
				continue;
			}
			// Helped/healed likelier to show back up friendly;
			// robbed/attacked still return, just warier (opinion
			// already carries that) and a little less often.
			const weight = (record.helped || record.healed) ? 3
				: (record.robbed || record.attacked || record.harmed) ? 1 : 2;
			candidates.push(record);
			weights.push(weight);
			total += weight;
		}
		if (candidates.length === 0)
		{
			return null;
		}
		let pick = random.nextInt(total);
		for (let i = 0; i < candidates.length; i++)
		{
			pick -= weights[i];
			if (pick < 0)
			{
				return candidates[i];
			}
		}
		return candidates[candidates.length - 1];
	}

	/** Write a dungeon room's live NPC state back to its sheet. */
	public static updateFromRoom(room: Room, characterName: string): void
	{
		if (room.npcId == null)
		{
			return;
		}
		const existing = NpcRegistry.byId(room.npcId);
		const record = room.toNpcRecord();
		record.id = room.npcId;
		record.origin = existing !== null && existing.origin !== null ? existing.origin : "dungeon";
		if (existing !== null)
		{
			record.helped = record.helped || existing.helped;
			record.healed = record.healed || existing.healed;
			record.robbed = record.robbed || existing.robbed;
			record.attacked = record.attacked || existing.attacked;
			record.harmed = record.harmed || existing.harmed;
			record.timesMet = Math.max(existing.timesMet, record.timesMet);
			if (record.personality.length === 0) {
				record.personality = [...existing.personality];
			}
			record.dialogueVisits = Math.max(existing.dialogueVisits, record.dialogueVisits);
			for (const [name, count] of existing.dialogueVisitsBy) {
				record.dialogueVisitsBy.set(name,
					Math.max(count, record.dialogueVisitsBy.get(name) ?? 0));
			}
			for (const key of existing.dialogueTopicsDone) {
				if (!record.dialogueTopicsDone.includes(key)) {
					record.dialogueTopicsDone.push(key);
				}
			}
			for (const key of existing.dialogueOpinionSeen) {
				if (!record.dialogueOpinionSeen.includes(key)) {
					record.dialogueOpinionSeen.push(key);
				}
			}
			record.alive = (record.alive && existing.alive) || !room.npcDead;
			if (room.npcDead)
			{
				record.alive = false;
			}
		}
		record.lastCharacter = characterName;
		NpcRegistry.write(record);
	}

	// ------------------------------------------------------------------
	// JSON sheet format (human-readable, stable keys)
	// ------------------------------------------------------------------

	public static toJson(record: NpcRegistry.Record): string
	{
		const sheet = record.sheet;
		const labels = ["strength", "dexterity", "constitution", "intelligence", "wisdom",
			"charisma"];
		const stats: Record<string, number> = {};
		for (let i = 0; i < labels.length; i++)
		{
			stats[labels[i]] = sheet.stats[i];
		}
		const json: Record<string, unknown> = {};
		json["id"] = record.id;
		json["name"] = sheet.name;
		json["origin"] = record.origin;
		json["race"] = sheet.race;
		json["class"] = sheet.className;
		json["class_title"] = sheet.classTitle();
		json["level"] = sheet.level;
		json["alignment"] = sheet.alignment;
		json["pronouns"] = sheet.pronouns;
		json["stats"] = stats;
		json["hp"] = record.currentHp;
		json["max_hp"] = sheet.maxHp;
		json["ac"] = sheet.ac();
		json["xp"] = sheet.xp;
		json["weapon"] = sheet.weaponName;
		json["armor"] = [...sheet.armorNames];
		json["shield"] = sheet.shieldName;
		json["carried"] = [...sheet.carriedNames];
		json["known_spells"] = [...Spells.startingKnown(sheet.className)];
		json["abilities"] = sheet.abilitiesText();
		json["coins"] = NpcRegistry.coinsJson(record.coins);
		json["opinion"] = record.opinion;
		json["alive"] = record.alive;
		if (!record.alive)
		{
			json["status"] = "deceased";
		}
		json["history"] = {
			helped: record.helped,
			healed: record.healed,
			robbed: record.robbed,
			attacked: record.attacked,
			harmed: record.harmed,
			times_met: record.timesMet,
		};
		json["personality"] = [...record.personality];
		const dialogueVisitsBy: Record<string, number> = {};
		for (const [name, count] of record.dialogueVisitsBy) {
			dialogueVisitsBy[name] = count;
		}
		json["dialogue"] = {
			visits: record.dialogueVisits,
			visits_by: dialogueVisitsBy,
			topics_done: [...record.dialogueTopicsDone],
			opinion_seen: [...record.dialogueOpinionSeen],
		};
		json["last_seen"] = record.lastSeen;
		json["last_character"] = record.lastCharacter;
		json["steal_dc"] = sheet.stealDc;
		json["blurb"] = sheet.blurb;
		return JSON.stringify(json, null, 2) + "\n";
	}

	private static parse(text: string, id: string): NpcRegistry.Record | null
	{
		try
		{
			const json = JSON.parse(text) as Record<string, unknown>;
			const record = new NpcRegistry.Record();
			const sheet = record.sheet;
			record.id = NpcRegistry.str(json, "id");
			record.origin = NpcRegistry.str(json, "origin");
			sheet.name = NpcRegistry.str(json, "name") as string;
			sheet.race = NpcRegistry.str(json, "race") as string;
			sheet.className = NpcRegistry.str(json, "class") as string;
			sheet.level = NpcRegistry.integer(json, "level", 1);
			sheet.alignment = NpcRegistry.str(json, "alignment") as string;
		sheet.pronouns = NpcRegistry.str(json, "pronouns") ?? "";
			if (typeof json["stats"] === "object" && json["stats"] !== null)
			{
				const stats = json["stats"] as Record<string, unknown>;
				const labels = ["strength", "dexterity", "constitution", "intelligence",
					"wisdom", "charisma"];
				for (let i = 0; i < labels.length; i++)
				{
					sheet.stats[i] = NpcRegistry.integer(stats, labels[i], 10);
				}
			}
			record.currentHp = NpcRegistry.integer(json, "hp", 1);
			sheet.maxHp = NpcRegistry.integer(json, "max_hp", Math.max(1, record.currentHp));
			sheet.xp = NpcRegistry.integer(json, "xp", 0);
			sheet.weaponName = NpcRegistry.str(json, "weapon") as string;
			sheet.armorNames = NpcRegistry.stringList(json, "armor");
			sheet.shieldName = NpcRegistry.str(json, "shield");
			sheet.carriedNames = NpcRegistry.stringList(json, "carried");
			record.coins = NpcRegistry.readCoins(json);
			record.opinion = NpcRegistry.integer(json, "opinion", 0);
			record.alive = !("alive" in json) || Boolean(json["alive"]);
			if (typeof json["history"] === "object" && json["history"] !== null)
			{
				const history = json["history"] as Record<string, unknown>;
				record.helped = NpcRegistry.bool(history, "helped");
				record.healed = NpcRegistry.bool(history, "healed");
				record.robbed = NpcRegistry.bool(history, "robbed");
				record.attacked = NpcRegistry.bool(history, "attacked");
				record.harmed = NpcRegistry.bool(history, "harmed");
				record.timesMet = NpcRegistry.integer(history, "times_met", 0);
			}
			record.personality = NpcRegistry.stringList(json, "personality");
			if (typeof json["dialogue"] === "object" && json["dialogue"] !== null) {
				const dialogue = json["dialogue"] as Record<string, unknown>;
				record.dialogueVisits = NpcRegistry.integer(dialogue, "visits", 0);
				if (typeof dialogue["visits_by"] === "object"
						&& dialogue["visits_by"] !== null) {
					for (const [name, count] of Object.entries(
							dialogue["visits_by"] as Record<string, unknown>)) {
						record.dialogueVisitsBy.set(name, Math.trunc(Number(count)));
					}
				}
				record.dialogueTopicsDone = NpcRegistry.stringList(dialogue, "topics_done");
				record.dialogueOpinionSeen = NpcRegistry.stringList(dialogue, "opinion_seen");
			}
			if (record.personality.length === 0 && record.origin === "dungeon"
					&& record.id !== null) {
				record.personality = Dialogue.traitsFor(record.id);
			}
			record.lastSeen = NpcRegistry.str(json, "last_seen") as string;
			record.lastCharacter = NpcRegistry.str(json, "last_character") as string;
			sheet.stealDc = NpcRegistry.integer(json, "steal_dc", 12);
			sheet.blurb = NpcRegistry.str(json, "blurb") ?? "";
			return record.id === null ? null : record;
		} catch (e)
		{
			console.error("NPC sheet " + id + " could not be read: "
				+ (e instanceof Error ? e.message : String(e)));
			Storage.current.backupCorrupt("npc", id, text);
			return null;
		}
	}

	private static stringList(json: Record<string, unknown>, key: string): string[]
	{
		const values: string[] = [];
		if (Array.isArray(json[key]))
		{
			for (const element of json[key] as unknown[])
			{
				values.push(String(element));
			}
		}
		return values;
	}

	private static coinsJson(coins: Coins): Record<string, number>
	{
		return {
			copper: coins.get(Coins.CP),
			silver: coins.get(Coins.SP),
			electrum: coins.get(Coins.EP),
			gold: coins.get(Coins.GP),
			platinum: coins.get(Coins.PP),
		};
	}

	private static readCoins(json: Record<string, unknown>): Coins
	{
		if (typeof json["coins"] !== "object" || json["coins"] === null)
		{
			return new Coins();
		}
		const coins = json["coins"] as Record<string, unknown>;
		return new Coins(NpcRegistry.integer(coins, "copper", 0),
			NpcRegistry.integer(coins, "silver", 0),
			NpcRegistry.integer(coins, "electrum", 0),
			NpcRegistry.integer(coins, "gold", 0),
			NpcRegistry.integer(coins, "platinum", 0));
	}

	private static str(json: Record<string, unknown>, key: string): string | null
	{
		const element = json[key];
		return element === undefined || element === null ? null : String(element);
	}

	private static integer(json: Record<string, unknown>, key: string, fallback: number): number
	{
		const element = json[key];
		return element === undefined || element === null ? fallback : Math.trunc(Number(element));
	}

	private static bool(json: Record<string, unknown>, key: string): boolean
	{
		const element = json[key];
		return element !== undefined && element !== null && Boolean(element);
	}
}

export namespace NpcRegistry
{
	export class Record
	{
		public id: string | null = null;
		public origin: string | null = null; // "town" or "dungeon"
		public sheet: NpcSheet = new NpcSheet();
		public currentHp = 0;
		public coins: Coins = new Coins();
		public opinion = 0;
		public alive = true;
		public helped = false;
		public healed = false;
		public robbed = false;
		public attacked = false;
		public harmed = false;
		public timesMet = 0;
		public personality: string[] = [];
		public dialogueVisits = 0;
		public dialogueVisitsBy: Map<string, number> = new Map();
		public dialogueTopicsDone: string[] = [];
		public dialogueOpinionSeen: string[] = [];
		public lastSeen = "";
		public lastCharacter = "";
	}
}
