import assert from "node:assert/strict";
import { test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import type { Room } from "../src/game/dungeon/Room.js";
import { Dialogue, Topic, Tone } from "../src/game/npc/Dialogue.js";
import { DungeonDialogue } from "../src/game/npc/DungeonDialogue.js";
import { NpcRegistry } from "../src/game/npc/NpcRegistry.js";
import { Town } from "../src/game/town/Town.js";
import { TownConversation } from "../src/game/town/TownConversation.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import {
	actionContextFromEngineChoices,
	planActions,
} from "../src/ui/ActionLayout.js";
import { JavaRandom } from "../src/util/JavaRandom.js";
import { Rng } from "../src/util/Rng.js";
import { Settings } from "../src/util/Settings.js";
import { RunSave } from "../src/util/savegame/RunSave.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import type { ContextChoice } from "../src/util/GameIO.js";

/**
 * NPC conversations (web): typed/numbered topic routing, follow-up
 * branches, capped anti-farm opinion, greeting variation,
 * returning dungeon memory, dead NPCs, dialogue persistence and
 * old-save migration, ask-popup buttons, and seeded parity
 * fixtures shared with Java (DialogueTest asserts the same).
 */

/**
 * Scripted navigation for the seed-dealt town layout: a queued
 * "@goto:<tile-id>" input is never sent to the game. Instead,
 * each readLine returns the next BFS direction (over
 * TownMap.exits, so whatever layout this town was dealt) from
 * the tile whose header was printed last, until arrival; then
 * the token is dropped and the real next input is returned.
 * Fixed legacy walks (gate -east-> bank, north/west -> shop)
 * no longer hold, so scripted town tests navigate this way.
 */
function townGotoStep(fromId: string, toId: string): string {
	const queue: [string, string][] = [[fromId, ""]];
	const seen = new Set<string>([fromId]);
	while (queue.length > 0) {
		const [id, first] = queue.shift() as [string, string];
		for (const [direction, next] of TownMap.exits(TownMap.byId(id))) {
			// House garden/orchard/interior are gated until bought;
			// never route through them.
			if (next.id !== toId && next.id.startsWith("home-")) {
				continue;
			}
			const step = first === "" ? direction.label : first;
			if (next.id === toId) {
				return step;
			}
			if (!seen.has(next.id)) {
				seen.add(next.id);
				queue.push([next.id, step]);
			}
		}
	}
	throw new Error("no town path " + fromId + " -> " + toId);
}

class FakeIO {
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	public contextSeen: (ContextChoice[] | null)[] = [];
	private inputs: string[];

	public constructor(inputs: string[]) {
		this.inputs = [...inputs];
	}

	public async print(message: string): Promise<void> {
		this.lines.push(message);
	}

	private gotoSteps = 0;

	public async readLine(): Promise<string | null> {
		while (this.inputs.length > 0 && this.inputs[0].startsWith("@goto:")) {
			const target = this.inputs[0].slice("@goto:".length);
			const current = this.currentTownTileId();
			if (current === target) {
				this.inputs.shift();
				this.gotoSteps = 0;
				continue;
			}
			if (++this.gotoSteps > 40) {
				throw new Error("@goto:" + target + " stuck at " + current);
			}
			return townGotoStep(current, target);
		}
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}

	/** Tile id from the last printed "=== <tile> -- <town> ===" header. */
	private currentTownTileId(): string {
		for (let i = this.lines.length - 1; i >= 0; i--) {
			const match = this.lines[i].match(/=== (.+) -- [^=]+ ===/);
			const tile = match === null ? undefined
				: TownMap.TILES.find((t) => t.name === match[1]);
			if (tile !== undefined) {
				return tile.id;
			}
		}
		return "gate";
	}

	public clearScreen(): void {
	}

	public setTitle(_title: string): void {
	}

	public interactive(): boolean {
		return false;
	}

	public setActions(actions: string[]): void {
		this.actionsSeen.push([...actions]);
	}

	public setContextChoices(choices: ContextChoice[] | null): void {
		this.contextSeen.push(choices === null ? null : [...choices]);
	}

	public discardQueuedInput(): void {
	}

	public transcript(): string {
		return this.lines.join("\n");
	}
}

function character(className: string, alignment: string): Character {
	const c = new Character();
	c.ChooseGender("female");
	c.ChooseName("Testa");
	c.ChooseRace("Human");
	c.ChooseClass(className);
	c.setAlignment(alignment);
	c.GenerateStats();
	c.setGod("Pelor");
	c.grantStartingLoadout();
	c.level = 1;
	c.health.max = 20;
	c.health.current = 20;
	return c;
}

test("typed ask routing", () => {
	const names = TownConversation.npcNames();
	let ask = Dialogue.parseAsk("ask Rose about dungeon", names);
	assert.equal(ask?.target, "Rose");
	assert.equal(ask?.topic, Topic.DUNGEON);

	ask = Dialogue.parseAsk("talk to Elior about bank", names);
	assert.equal(ask?.target, "Elior");
	assert.equal(ask?.topic, Topic.SERVICE);

	ask = Dialogue.parseAsk("talk to Elior about trade", names);
	assert.equal(ask?.topic, Topic.SERVICE);

	ask = Dialogue.parseAsk("ask Rose about Elior", names);
	assert.equal(ask?.topic, Topic.OTHERS);
	assert.equal(ask?.other, "Elior");

	ask = Dialogue.parseAsk("ask about gossip", names);
	assert.equal(ask?.target, "");
	assert.equal(ask?.topic, Topic.GOSSIP);

	assert.equal(Dialogue.parseAsk("talk", names), null);
	assert.equal(Dialogue.parseAsk("talk to Rose", names), null);

	ask = Dialogue.parseAsk("ask Rose about weather", names);
	assert.equal(ask?.topic, null);
	assert.equal(ask?.rawTopic, "weather");
});

test("numbered and keyword topic routing", () => {
	const names = TownConversation.npcNames();
	assert.equal(Dialogue.parseTopicChoice("1", TownConversation.MENU, names), Topic.SELF);
	assert.equal(Dialogue.parseTopicChoice("4", TownConversation.MENU, names), Topic.DUNGEON);
	assert.equal(Dialogue.parseTopicChoice("8", TownConversation.MENU, names), Topic.GOODBYE);
	assert.equal(Dialogue.parseTopicChoice("gossip", TownConversation.MENU, names), Topic.GOSSIP);
	assert.equal(Dialogue.parseTopicChoice("ask about recent events", TownConversation.MENU, names), Topic.EVENTS);
	assert.equal(Dialogue.parseTopicChoice("Elior", TownConversation.MENU, names), Topic.OTHERS);
	assert.equal(Dialogue.parseTopicChoice("99", TownConversation.MENU, names), null);

	assert.equal(Dialogue.parseTopicChoice("1", DungeonDialogue.MENU, ["Tamsin", "wounded"]), Topic.WHY);
	assert.equal(Dialogue.parseTopicChoice("dungeon", DungeonDialogue.MENU, ["Tamsin", "wounded"]), Topic.SEEN);
	assert.equal(Dialogue.parseTopicChoice("memory", DungeonDialogue.MENU, ["Tamsin", "wounded"]), Topic.MEMORY);

	assert.equal(Dialogue.parseTone("1"), Tone.DEEPER);
	assert.equal(Dialogue.parseTone("kind"), Tone.KIND);
	assert.equal(Dialogue.parseTone("3"), Tone.NEUTRAL);
	assert.equal(Dialogue.parseTone("insult"), Tone.RUDE);
	assert.equal(Dialogue.isGoodbye("goodbye"), true);
});

test("opinion anti-farm and caps", () => {
	const seen: string[] = [];
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.GOSSIP, Tone.KIND, 0), 1);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.GOSSIP, Tone.KIND, 1), 0);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.DUNGEON, Tone.KIND, 1), 1);
	assert.equal(Dialogue.applyToneOpinion(seen, "Othera", Topic.GOSSIP, Tone.KIND, 2), 1);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.SELF, Tone.KIND, 10), 0);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.SERVICE, Tone.KIND, 9), 1);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.GOSSIP, Tone.RUDE, 0), -2);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.GOSSIP, Tone.RUDE, -2), 0);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.SELF, Tone.RUDE, -20), 0);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.SERVICE, Tone.RUDE, -19), -1);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.EVENTS, Tone.DEEPER, 0), 0);
	assert.equal(Dialogue.applyToneOpinion(seen, "Testa", Topic.EVENTS, Tone.NEUTRAL, 0), 0);
});

test("greeting varies by visits, opinion, and state", () => {
	const town = new Town();
	town.name = "Ashthorpe";
	const testa = character("Cleric", "Lawful Good");

	Rng.seed(42);
	const first = TownConversation.greeting(TownNpc.ROSE, town, testa, 1, false);
	Rng.seed(42);
	const returning = TownConversation.greeting(TownNpc.ROSE, town, testa, 2, true);
	Rng.seed(42);
	const frequent = TownConversation.greeting(TownNpc.ROSE, town, testa, 5, true);
	assert.notEqual(first, returning);
	assert.notEqual(returning, frequent);
	assert.match(first, /Testa/);

	town.adjustOpinion(TownNpc.ROSE, 25);
	Rng.seed(42);
	const fond = TownConversation.greeting(TownNpc.ROSE, town, testa, 2, true);
	assert.notEqual(returning, fond);
	town.adjustOpinion(TownNpc.ROSE, -40);
	Rng.seed(42);
	const wary = TownConversation.greeting(TownNpc.ROSE, town, testa, 2, true);
	assert.notEqual(fond, wary);
	town.adjustOpinion(TownNpc.ROSE, -20);
	Rng.seed(42);
	const hostile = TownConversation.greeting(TownNpc.ROSE, town, testa, 2, true);
	assert.notEqual(wary, hostile);
	town.adjustOpinion(TownNpc.ROSE, -30);
	Rng.seed(42);
	const furious = TownConversation.greeting(TownNpc.ROSE, town, testa, 2, true);
	assert.notEqual(hostile, furious);

	const fresh = new Town();
	testa.health.current = 4;
	Rng.seed(42);
	const wounded = TownConversation.greeting(TownNpc.MOUSEY, fresh, testa, 2, true);
	testa.health.current = 20;
	Rng.seed(42);
	const whole = TownConversation.greeting(TownNpc.MOUSEY, fresh, testa, 2, true);
	assert.notEqual(wounded, whole);

	const fallen = character("Paladin", "Chaotic Evil");
	assert.equal(fallen.isFallenPaladin(), true);
	Rng.seed(42);
	const fallenLine = TownConversation.greeting(TownNpc.ERIKA, fresh, fallen, 2, true);
	const oath = character("Paladin", "Lawful Good");
	Rng.seed(42);
	const oathLine = TownConversation.greeting(TownNpc.ERIKA, fresh, oath, 2, true);
	assert.notEqual(fallenLine, oathLine);
});

test("every town NPC has deep topic pools", () => {
	for (const npc of TownNpc.values()) {
		for (const topic of [Topic.SELF, Topic.SERVICE, Topic.GOSSIP, Topic.DUNGEON]) {
			assert.ok(TownConversation.variantCount(npc, topic) >= 6,
				npc.name + " " + topic.name);
		}
	}
	for (const kind of ["prisoner", "pilgrim", "ghost", "rival", "wounded"]) {
		for (const topic of [Topic.WHY, Topic.SEEN, Topic.HOME, Topic.WARNING, Topic.SELF]) {
			assert.ok(DungeonDialogue.variantCount(kind, topic) >= 3,
				kind + " " + topic.name);
		}
	}
});

test("seeded parity fixtures match Java", () => {
	assert.deepEqual(Dialogue.traitsFor("npc-1234abcd"), [
		"superstitious",
		"counts exits under their breath",
		"think courage is mostly preparation",
	]);
	assert.equal(Dialogue.homeFor("npc-1234abcd"), "Thornwick");

	const town = new Town();
	town.name = "Ashthorpe";
	const testa = character("Cleric", "Lawful Good");
	Rng.seed(42);
	assert.equal(
		TownConversation.greeting(TownNpc.ROSE, town, testa, 1, false),
		"Testa, is it? You have the look of a starting purse about to "
			+ "become equipment. I'm Rose. Daggers that way, regrets free. "
			+ "That gear, Testa. I have seen better armor on a scarecrow "
			+ "with ambitions.");
	Rng.seed(42);
	assert.equal(
		TownConversation.topicLine(TownNpc.ELIOR, Topic.DUNGEON, town, testa, null),
		"Search thoroughly, carry potions, and do not confuse a chest "
			+ "with a gift. Mimics exist. So do traps. Your armor is "
			+ "insufficient. Rose can correct that; I can finance it, "
			+ "indirectly.");
});

test("dialogue state persists and old town migrates", () => {
	const town = new Town();
	const rose = town.state(TownNpc.ROSE);
	rose.dialogueVisits = 3;
	rose.dialogueVisitsBy.set("Testa", 2);
	rose.dialogueTopicsDone.push("Testa|GOSSIP");
	rose.dialogueOpinionSeen.push("Testa|GOSSIP|KIND");
	const loaded = Town.fromJson(town.toJson());
	assert.equal(loaded.state(TownNpc.ROSE).dialogueVisits, 3);
	assert.equal(loaded.dialogueVisitsFor(TownNpc.ROSE, "Testa"), 2);
	assert.deepEqual(loaded.state(TownNpc.ROSE).dialogueTopicsDone, ["Testa|GOSSIP"]);
	assert.deepEqual(loaded.state(TownNpc.ROSE).dialogueOpinionSeen, ["Testa|GOSSIP|KIND"]);

	const old = new Town();
	old.name = "Oldtown";
	old.deaths = 2;
	old.state(TownNpc.ROSE).alive = false;
	old.state(TownNpc.ROSE).opinion = -33;
	old.state(TownNpc.ROSE).currentHp = 0;
	old.state(TownNpc.ELIOR).opinion = 7;
	const json = JSON.parse(old.toJson()) as Record<string, unknown>;
	json["version"] = 3;
	const npcs = json["npcs"] as Record<string, Record<string, unknown>>;
	for (const npc of Object.values(npcs)) {
		delete npc["dialogue_visits"];
		delete npc["dialogue_visits_by"];
		delete npc["dialogue_topics_done"];
		delete npc["dialogue_opinion_seen"];
	}
	const migrated = Town.fromJson(JSON.stringify(json));
	assert.equal(migrated.alive(TownNpc.ROSE), false);
	assert.equal(migrated.opinion(TownNpc.ROSE), -33);
	assert.equal(migrated.opinion(TownNpc.ELIOR), 7);
	assert.equal(migrated.deaths, 2);
	assert.equal(migrated.state(TownNpc.ELIOR).dialogueVisits, 0);
	assert.deepEqual(migrated.state(TownNpc.ELIOR).dialogueTopicsDone, []);
	assert.equal(migrated.noteDialogueVisit(TownNpc.ELIOR, "Testa"), 1);
	assert.equal(migrated.noteDialogueVisit(TownNpc.ELIOR, "Testa"), 2);
	assert.equal(migrated.noteDialogueVisit(TownNpc.ELIOR, "Othera"), 1);
});

test("registry dialogue persists and old sheet migrates", () => {
	Storage.current = new MemorySaveStorage();
	const record = new NpcRegistry.Record();
	record.id = "npc-dialogue1";
	record.origin = "dungeon";
	record.sheet.name = "Tamsin";
	record.sheet.race = "Human";
	record.sheet.className = "Fighter";
	record.sheet.alignment = "Neutral Good";
	record.currentHp = 9;
	record.personality = Dialogue.traitsFor(record.id);
	record.dialogueVisits = 4;
	record.dialogueVisitsBy.set("Testa", 3);
	record.dialogueTopicsDone.push("Testa|HOME");
	record.dialogueOpinionSeen.push("Testa|HOME|RUDE");
	NpcRegistry.write(record);
	const loaded = NpcRegistry.byId(record.id);
	assert.ok(loaded !== null);
	assert.deepEqual(loaded.personality, record.personality);
	assert.equal(loaded.dialogueVisits, 4);
	assert.equal(loaded.dialogueVisitsBy.get("Testa"), 3);
	assert.deepEqual(loaded.dialogueTopicsDone, ["Testa|HOME"]);
	assert.deepEqual(loaded.dialogueOpinionSeen, ["Testa|HOME|RUDE"]);

	Storage.current.writeNpc("npc-oldsheet", JSON.stringify({
		id: "npc-oldsheet", origin: "dungeon", name: "Olda",
		race: "Elf", class: "Wizard", level: 2, alignment: "Neutral",
		hp: 5, max_hp: 8, opinion: -5, alive: true,
		history: { helped: true, times_met: 2 },
	}));
	const migrated = NpcRegistry.byId("npc-oldsheet");
	assert.ok(migrated !== null);
	assert.deepEqual(migrated.personality, Dialogue.traitsFor("npc-oldsheet"));
	assert.equal(migrated.dialogueVisits, 0);
	assert.equal(migrated.helped, true);
	assert.equal(migrated.timesMet, 2);
});

const CREATE = ["new", "female", "Feed", "Human", "30", "Common",
	"Cleric", "4", "", "", "", "yes"];

async function runGame(inputs: string[]): Promise<FakeIO> {
	Storage.current = new MemorySaveStorage();
	Settings.showMap = true;
	const io = new FakeIO(inputs);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	return io;
}

test("scripted town conversation, service shortcut, topic buttons", async () => {
	const io = await runGame([...CREATE,
		"@goto:bank",
		"ask Elior about bank",
		"1",
		"2",
		"4",
		"3",
		"8",
		"talk to Elior",
		"bank",
		"leave",
		"save and quit", "quit"]);
	const out = io.transcript();
	assert.match(out, /Talking with Elior the Banker/);
	assert.match(out, /Ask about the bank and coins/);
	assert.match(out, /1\. Ask deeper/);
	assert.match(out, /Your purse:/);
	assert.doesNotMatch(out, /\u001b/);
	assert.doesNotMatch(out, /\u0007/);
	// Topic/response buttons were offered as exact commands, with
	// no steal/attack/defuse anywhere.
	const allActions = io.actionsSeen.flat();
	assert.ok(allActions.includes("ask about dungeon"));
	assert.ok(allActions.includes("kind"));
	assert.ok(allActions.includes("goodbye"));
	assert.ok(!allActions.some((a) => /steal|attack|defuse/.test(a)));
	const topicChoices = io.contextSeen.flatMap((c) => c ?? [])
		.filter((c) => c.kind === "topic");
	assert.ok(topicChoices.length > 0);
	const town = Town.load();
	assert.equal(town.dialogueVisitsFor(TownNpc.ELIOR, "Feed"), 2);
	assert.ok(town.state(TownNpc.ELIOR).dialogueTopicsDone.includes("Feed|SERVICE"));
	assert.ok(town.state(TownNpc.ELIOR).dialogueTopicsDone.includes("Feed|DUNGEON"));
	assert.ok(town.state(TownNpc.ELIOR).dialogueOpinionSeen.includes("Feed|SERVICE|KIND"));
});

test("dead town NPC does not talk", async () => {
	Storage.current = new MemorySaveStorage();
	const town = new Town();
	town.state(TownNpc.ELIOR).alive = false;
	town.state(TownNpc.ELIOR).currentHp = 0;
	town.save();
	Settings.showMap = true;
	const io = new FakeIO([...CREATE,
		"@goto:bank", "talk to Elior", "ask Elior about bank",
		"save and quit", "quit"]);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	// Really standing in Elior's (empty) bank, not lost en route.
	assert.match(io.transcript(), /Elior's Bank/);
	assert.doesNotMatch(io.transcript(), /Talking with Elior/);
	assert.equal(Town.load().dialogueVisitsFor(TownNpc.ELIOR, "Feed"), 0);
});

test("ask popup planning: talk button opens topics, strip stays clean", () => {
	const context = actionContextFromEngineChoices([
		{ kind: "topic", label: "Ask about Rose", command: "ask about yourself" },
		{ kind: "topic", label: "Ask about dungeon rumors", command: "ask about dungeon" },
		{ kind: "topic", label: "Say goodbye", command: "goodbye" },
		{ kind: "service", label: "Shop with Rose", command: "shop" },
	]);
	assert.ok(context !== null);
	const plan = planActions({
		actions: ["ask about yourself", "ask about dungeon", "goodbye", "shop"],
		context,
	});
	const talk = plan.core.find((b) => b.id === "talk");
	assert.equal(talk?.popup, "ask");
	assert.equal(talk?.enabled, true);
	assert.deepEqual(plan.choices.ask.map((c) => c.command),
		["ask about yourself", "ask about dungeon", "goodbye", "shop"]);
	assert.deepEqual(plan.choices.ask.map((c) => c.label),
		["Ask about Rose", "Ask about dungeon rumors", "Say goodbye", "Shop with Rose"]);
	assert.ok(!plan.secondary.some((b) => (b.command ?? "").startsWith("ask")));
});

function npcRoom(dungeon: Dungeon): Room | null {
	for (const room of dungeon.rooms) {
		if (room.npcKind !== null) {
			return room;
		}
	}
	return null;
}

function dungeonWithNpc(): Dungeon {
	for (let seed = 1; seed < 500; seed++) {
		const dungeon = Dungeon.generate(seed, 1);
		if (npcRoom(dungeon) !== null) {
			return dungeon;
		}
	}
	throw new Error("no dungeon with an npc");
}

async function runDungeon(room: Room, dungeon: Dungeon,
		testa: Character, inputs: string[]): Promise<string> {
	const io = new FakeIO(inputs);
	RPGGame.setIO(io);
	Rng.seed(3);
	await new Exploration(io, testa, dungeon, room.id, room.id, false).run();
	return io.transcript();
}

test("returning dungeon NPC remembers help and robbery", async () => {
	Storage.current = new MemorySaveStorage();
	const testa = character("Fighter", "Neutral Good");

	const dungeon = dungeonWithNpc();
	const room = npcRoom(dungeon) as Room;
	NpcRegistry.adoptDungeon(dungeon, testa.name, new JavaRandom(1));
	room.npcReturning = true;
	room.npcHelped = true;
	room.npcTimesMet = 2;
	const out = await runDungeon(room, dungeon, testa,
		["talk", "6", "3", "goodbye", "quit"]);
	assert.match(out, new RegExp("Talking with " + room.npcPersonalName));
	assert.match(out.toLowerCase(), /remember|owe|kind/);
	assert.ok(room.npcPersonality.length > 0);
	assert.ok(room.npcDialogueTopicsDone.includes("Testa|MEMORY"));

	const dungeon2 = dungeonWithNpc();
	const room2 = npcRoom(dungeon2) as Room;
	NpcRegistry.adoptDungeon(dungeon2, testa.name, new JavaRandom(1));
	room2.npcReturning = true;
	room2.npcHelped = false;
	room2.npcHealedFlag = false;
	room2.npcRobbed = true;
	room2.npcDialogueVisitsBy.clear();
	room2.npcTalked = true;
	room2.npcTimesMet = 2;
	room2.npcOpinion = 0;
	const out2 = await runDungeon(room2, dungeon2, testa,
		["ask about memory", "5", "goodbye", "quit"]);
	assert.match(out2.toLowerCase(), /robbed|pockets|hands|took/);
});

test("dead dungeon NPC does not talk", async () => {
	Storage.current = new MemorySaveStorage();
	const testa = character("Fighter", "Neutral Good");
	const dungeon = dungeonWithNpc();
	const room = npcRoom(dungeon) as Room;
	NpcRegistry.adoptDungeon(dungeon, testa.name, new JavaRandom(1));
	room.npcDead = true;
	const out = await runDungeon(room, dungeon, testa, ["talk", "quit"]);
	assert.match(out, /do not converse/);
	assert.doesNotMatch(out, /Talking with/);
});

test("run save dialogue round trip and old run migrates", () => {
	Storage.current = new MemorySaveStorage();
	const testa = character("Fighter", "Neutral Good");
	const dungeon = dungeonWithNpc();
	const room = npcRoom(dungeon) as Room;
	NpcRegistry.adoptDungeon(dungeon, testa.name, new JavaRandom(1));
	room.npcPersonality = Dialogue.traitsFor(room.npcId as string);
	room.npcDialogueVisits = 2;
	room.npcDialogueVisitsBy.set("Testa", 2);
	room.npcDialogueTopicsDone.push("Testa|WHY");
	room.npcDialogueOpinionSeen.push("Testa|WHY|KIND");
	const json = RunSave.of(testa, dungeon, room.id, room.id, false).toJson();
	const loaded = npcRoom(RunSave.fromJson(json)!.dungeon) as Room;
	assert.deepEqual(loaded.npcPersonality, room.npcPersonality);
	assert.equal(loaded.npcDialogueVisits, 2);
	assert.equal(loaded.npcDialogueVisitsBy.get("Testa"), 2);
	assert.deepEqual(loaded.npcDialogueTopicsDone, ["Testa|WHY"]);
	assert.deepEqual(loaded.npcDialogueOpinionSeen, ["Testa|WHY|KIND"]);

	const old = JSON.parse(json) as Record<string, unknown>;
	for (const roomJson of (old["dungeon"] as Record<string, unknown>)["rooms"] as Record<string, unknown>[]) {
		delete roomJson["npc_personality"];
		delete roomJson["npc_dialogue_visits"];
		delete roomJson["npc_dialogue_visits_by"];
		delete roomJson["npc_dialogue_topics_done"];
		delete roomJson["npc_dialogue_opinion_seen"];
	}
	const migrated = npcRoom(RunSave.fromJson(JSON.stringify(old))!.dungeon) as Room;
	assert.equal(migrated.npcDialogueVisits, 0);
	assert.deepEqual(migrated.npcDialogueTopicsDone, []);
	assert.deepEqual(migrated.npcPersonality, []);
});
