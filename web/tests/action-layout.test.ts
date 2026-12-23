import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { CharacterSnapshot } from "../src/game/CharacterSnapshot.js";
import {
	actionContextFromEngineChoices,
	directionForAction,
	parseScreenContext,
	planActions,
	popupFreeTextCommand,
} from "../src/ui/ActionLayout.js";

/**
 * Stable button layout (web only): direction pad, fixed core grid,
 * canonical secondary strip, top-bar validity, and context-popup
 * choices. Pure planning tests -- no DOM.
 */

const CORE_IDS = [
	"look", "examine", "search", "talk", "use", "cast",
	"take", "give", "fight", "heal", "rest", "leave",
];

function snapshot(overrides: Partial<CharacterSnapshot> = {}): CharacterSnapshot {
	return {
		pack: [
			{ name: "Lesser Health Potion", kind: "potion", detail: "lesser health potion (1d4+1)" },
			{ name: "Longsword", kind: "weapon", detail: "1d8 slashing" },
		],
		knownSpells: [
			{ name: "Fire Bolt", level: 0, description: "", dice: "1d10" },
			{ name: "Magic Missile", level: 1, description: "", dice: "3d4+3" },
		],
		...overrides,
	} as CharacterSnapshot;
}

const TOWN = [
	"north", "east", "back", "look around", "shop", "talk",
	"equip", "inventory", "character", "save and quit",
];
const DUNGEON = [
	"north", "west", "back", "look around", "search", "fight",
	"examine feature", "take all", "inventory", "character",
	"help", "save", "quit",
];
const COMBAT = ["attack", "heal", "cast", "run"];
const TITLE = ["new", "load", "manage saves", "settings", "quit"];

describe("direction pad planning", () => {
	test("directions/back come only from the action list, exact commands kept", () => {
		const plan = planActions({ actions: ["walk north", "e", "back", "look around"] });
		assert.deepEqual(plan.directions.north, { enabled: true, command: "walk north" });
		assert.deepEqual(plan.directions.east, { enabled: true, command: "e" });
		assert.equal(plan.directions.south.enabled, false);
		assert.equal(plan.directions.west.enabled, false);
		assert.deepEqual(plan.back, { enabled: true, command: "back" });
		assert.equal(directionForAction("go south"), "south");
		assert.equal(directionForAction("talk"), null);
	});

	test("title/combat grey the whole pad; directions leave the button rows", () => {
		for (const actions of [TITLE, COMBAT]) {
			const plan = planActions({ actions, snapshot: snapshot() });
			assert.ok(Object.values(plan.directions).every((d) => !d.enabled));
			assert.equal(plan.back.enabled, false);
		}
		const town = planActions({ actions: TOWN });
		const labels = [...town.core, ...town.secondary].map((b) => b.label);
		for (const gone of ["north", "east", "back", "character", "inventory", "equip", "save and quit"]) {
			assert.ok(!labels.includes(gone), gone);
		}
	});
});

describe("core grid stability", () => {
	test("same 12 slots in the same order on every screen", () => {
		for (const actions of [TOWN, DUNGEON, COMBAT, TITLE, []]) {
			const plan = planActions({ actions, snapshot: snapshot() });
			assert.deepEqual(plan.core.map((b) => b.id), CORE_IDS);
		}
	});

	test("invalid verbs are disabled placeholders, valid ones submit exactly", () => {
		const town = planActions({
			actions: TOWN,
			recentLines: ["Rose the Merchant is here. Opinion of you: neutral."],
		});
		const byId = new Map(town.core.map((b) => [b.id, b]));
		assert.equal(byId.get("look")?.command, "look around");
		assert.equal(byId.get("look")?.enabled, true);
		assert.equal(byId.get("examine")?.popup, "examine");
		assert.equal(byId.get("examine")?.enabled, true);
		assert.equal(byId.get("search")?.enabled, false);
		assert.equal(byId.get("talk")?.command, "talk");
		assert.equal(byId.get("use")?.enabled, false);
		assert.equal(byId.get("cast")?.enabled, false);
		assert.equal(byId.get("fight")?.enabled, false);

		const combat = planActions({ actions: COMBAT, snapshot: snapshot() });
		const combatById = new Map(combat.core.map((b) => [b.id, b]));
		assert.equal(combatById.get("fight")?.label, "attack");
		assert.equal(combatById.get("fight")?.command, "attack");
		assert.equal(combatById.get("cast")?.popup, "cast");
		assert.equal(combatById.get("cast")?.enabled, true);
		assert.equal(combatById.get("leave")?.label, "run");
		assert.equal(combatById.get("examine")?.enabled, false);
	});

	test("secondary strip uses canonical order, not engine order", () => {
		const plan = planActions({
			actions: ["quit", "help", "enter dungeon", "bank", "look around", "save and quit"],
		});
		assert.deepEqual(
			plan.secondary.map((b) => b.label),
			["bank", "enter dungeon", "help", "quit"],
		);
		const title = planActions({ actions: TITLE });
		assert.deepEqual(
			title.secondary.map((b) => b.label),
			["new", "load", "manage saves", "settings", "quit"],
		);
	});
});

describe("top bar validity", () => {
	test("inventory submits equip; save & quit submits the scene command", () => {
		const town = planActions({ actions: TOWN });
		assert.deepEqual(town.top.inventory, { enabled: true, command: "equip" });
		assert.deepEqual(town.top.saveQuit, { enabled: true, command: "save and quit" });

		const dungeon = planActions({ actions: DUNGEON });
		assert.deepEqual(dungeon.top.inventory, { enabled: true, command: "equip" });
		// Dungeon quit autosaves the run; save/quit leave the strip.
		assert.deepEqual(dungeon.top.saveQuit, { enabled: true, command: "quit" });
		assert.ok(!dungeon.secondary.some((b) => b.label === "save" || b.label === "quit"));
	});

	test("combat/title disable both; equip screen disables inventory", () => {
		for (const actions of [COMBAT, TITLE]) {
			const plan = planActions({ actions, snapshot: snapshot() });
			assert.equal(plan.top.inventory.enabled, false);
			assert.equal(plan.top.saveQuit.enabled, false);
		}
		const equip = planActions({ actions: ["back"], inventoryPanelActive: true });
		assert.equal(equip.top.inventory.enabled, false);
	});
});

describe("context popup choices", () => {
	test("examine/talk/take derive from screen text (town, Lamp present)", () => {
		const plan = planActions({
			actions: [...TOWN, "give coin", "take coins", "take all"],
			recentLines: [
				"=== Rose's Shop -- Meadowhelm ===",
				"Rose the Merchant is here. Opinion of you: neutral.",
				"Lamp the Drunk is mumbling against a street wall.",
				"Lying here, unclaimed: 2x Dagger, 10 gp in coins.",
				"Exits: north to North Street, east to Market (back).",
			],
		});
		// Two people -> talk opens a popup instead of submitting bare.
		const talk = plan.core.find((b) => b.id === "talk");
		assert.equal(talk?.popup, "talk");
		assert.deepEqual(
			plan.choices.talk.map((c) => c.command),
			["talk to rose", "talk to lamp"],
		);
		assert.ok(plan.choices.examine.some((c) => c.command === "examine rose"));
		assert.ok(plan.choices.examine.some((c) => c.command === "examine dagger"));
		assert.deepEqual(
			plan.choices.take.map((c) => c.command),
			["take all", "take coins", "take dagger"],
		);
		assert.deepEqual(plan.choices.give.map((c) => c.command), ["give coin"]);
	});

	test("dungeon use/cast choices come from snapshot + room feature", () => {
		const plan = planActions({
			actions: DUNGEON,
			snapshot: snapshot(),
			recentLines: [
				"You can see: Ruby, 5 gp in loose coins.",
				"Actions: look around, examine <thing>, search, use <item> on cracked wall, cast <spell>",
			],
		});
		assert.equal(plan.core.find((b) => b.id === "use")?.enabled, true);
		assert.ok(plan.choices.use.some((c) => c.command === "use lesser health potion"));
		assert.ok(plan.choices.use.some((c) => c.command === "use longsword on cracked wall"));
		assert.ok(plan.choices.use.some((c) => c.command === "use cracked wall"));
		assert.equal(plan.core.find((b) => b.id === "cast")?.enabled, true);
		assert.deepEqual(
			plan.choices.cast.map((c) => c.command),
			["cast fire bolt", "cast magic missile"],
		);
		assert.ok(plan.choices.examine.some((c) => c.command === "examine cracked wall"));
		assert.ok(plan.choices.take.some((c) => c.command === "take ruby"));
	});

	test("buy/sell clickable rows become popups and suppress the panel", () => {
		const plan = planActions({
			actions: ["talk", "leave"],
			clickableItems: [
				{ label: "Buy Dagger", detail: "x3 -- 2 gp", command: "buy dagger" },
				{
					label: "Buy Longsword", detail: "sold out", command: "buy longsword",
					disabled: true, disabledReason: "sold out",
				},
				{ label: "Sell Rope", detail: "Rose pays 5 sp", command: "sell rope" },
			],
		});
		assert.equal(plan.scene, "shop");
		assert.equal(plan.suppressClickablePanel, true);
		assert.deepEqual(plan.choices.buy.map((c) => c.label), ["Dagger", "Longsword"]);
		assert.equal(plan.choices.buy[1].disabled, true);
		assert.equal(plan.choices.buy[1].disabledReason, "sold out");
		assert.deepEqual(plan.choices.sell.map((c) => c.command), ["sell rope"]);
		assert.deepEqual(
			plan.secondary.filter((b) => b.popup).map((b) => b.label),
			["buy", "sell"],
		);
		// Examine targets are not valid inside the shop submenu.
		assert.equal(plan.core.find((b) => b.id === "examine")?.enabled, false);
	});

	test("store/retrieve rows become popups in the inn room", () => {
		const plan = planActions({
			actions: ["back", "look around", "inventory", "equip", "rest", "save and quit"],
			clickableItems: [
				{ label: "Retrieve Ruby", detail: "in the chest", command: "retrieve ruby" },
				{ label: "Store Rope", detail: "in your pack", command: "store rope" },
			],
			recentLines: ["Stored in the chest: Ruby.", "In your pack: Rope."],
		});
		assert.equal(plan.suppressClickablePanel, true);
		assert.deepEqual(plan.choices.retrieve.map((c) => c.command), ["retrieve ruby"]);
		assert.deepEqual(plan.choices.store.map((c) => c.command), ["store rope"]);
		assert.equal(plan.back.enabled, true);
	});

	test("gear/spell clickable panels are not suppressed", () => {
		const plan = planActions({
			actions: ["back"],
			clickableItems: [
				{ label: "Equip Dagger", command: "equip dagger" },
			],
		});
		assert.equal(plan.suppressClickablePanel, false);
	});

	test("engine context hook overrides derived choices", () => {
		const plan = planActions({
			actions: TOWN,
			recentLines: ["Rose the Merchant is here. Opinion of you: neutral."],
			context: {
				examinables: ["notice board", "well"],
				choices: {
					talk: [
						{ label: "Rose", command: "talk to rose" },
						{ label: "Lamp", command: "talk to lamp" },
					],
				},
			},
		});
		assert.deepEqual(
			plan.choices.examine.map((c) => c.command),
			["examine notice board", "examine well"],
		);
		assert.equal(plan.core.find((b) => b.id === "talk")?.popup, "talk");
	});

	test("engine setContextChoices adapt into per-verb popup choices", () => {
		const context = actionContextFromEngineChoices([
			{ kind: "examinable", label: "notice board", command: "examine notice board" },
			{ kind: "npc", label: "Rose the Merchant", command: "talk", detail: "neutral" },
			{ kind: "npc", label: "Lamp the Drunk", command: "talk", detail: "friendly" },
			{ kind: "item", label: "dagger", command: "take dagger", detail: "unclaimed here" },
			{ kind: "item", label: "coins", command: "take coins", detail: "3 gold" },
			{ kind: "spell", label: "Fire Bolt", command: "cast fire bolt" },
			{ kind: "item", label: "Buy rope", command: "buy rope", detail: "1 gold" },
			{ kind: "item", label: "Store rope", command: "store rope" },
			// No popup verb: clickable rows carry these, and they must
			// not override derived choices with an empty verb.
			{ kind: "spell", label: "Learn Fire Bolt", command: "learn fire bolt" },
			{ kind: "item", label: "Heal 10 HP", command: "heal 10" },
		]);
		assert.deepEqual(context?.choices?.examine, [
			{ label: "notice board", detail: undefined, command: "examine notice board", disabled: undefined, disabledReason: undefined },
		]);
		// Two people, both bare "talk" from the engine: each gets a
		// distinct talk-to command instead of deduping to one.
		assert.deepEqual(context?.choices?.talk?.map((c) => c.command),
			["talk to rose", "talk to lamp"]);
		assert.deepEqual(context?.choices?.take?.map((c) => c.command),
			["take dagger", "take coins"]);
		assert.deepEqual(context?.choices?.cast?.map((c) => c.command),
			["cast fire bolt"]);
		assert.deepEqual(context?.choices?.buy,
			[{ label: "rope", detail: "1 gold", command: "buy rope",
				disabled: undefined, disabledReason: undefined }]);
		assert.deepEqual(context?.choices?.store?.map((c) => c.label), ["rope"]);
		assert.equal(context?.choices?.sell, undefined);
		assert.equal(actionContextFromEngineChoices(null), null);

		// Through the planner: examine/talk become popups carrying
		// the engine's exact choices, not screen-text guesses.
		const plan = planActions({
			actions: TOWN,
			recentLines: ["Rose the Merchant is here. Opinion of you: neutral."],
			context,
		});
		assert.equal(plan.core.find((b) => b.id === "examine")?.popup, "examine");
		assert.deepEqual(plan.choices.examine.map((c) => c.command),
			["examine notice board"]);
		assert.equal(plan.core.find((b) => b.id === "talk")?.popup, "talk");
		assert.deepEqual(plan.choices.talk.map((c) => c.label),
			["Rose the Merchant", "Lamp the Drunk"]);
	});

	test("a lone engine NPC keeps bare talk (dungeon/service exact)", () => {
		const context = actionContextFromEngineChoices([
			{ kind: "npc", label: "Mousey the Healer", command: "talk" },
		]);
		assert.deepEqual(context?.choices?.talk?.map((c) => c.command), ["talk"]);
	});

	test("combat heal button opens the healing popup in its core slot", () => {
		const context = actionContextFromEngineChoices([
			{ kind: "item", label: "Lesser Potion of Healing x2",
				command: "heal lesser potion of healing",
				detail: "heals 1d4+1 HP \u00b7 2 owned" },
			{ kind: "spell", label: "Lay on Hands", command: "lay on hands",
				detail: "pool 15 HP remaining" },
			{ kind: "spell", label: "Cure Wounds", command: "cast cure wounds",
				detail: "heals 1d8+2 HP \u00b7 level 1 \u00b7 2 slots left" },
			{ kind: "spell", label: "Fire Bolt", command: "cast fire bolt" },
		]);
		// Healing spell -> heal popup; damage spell stays under cast.
		assert.deepEqual(context?.choices?.heal?.map((c) => c.command), [
			"heal lesser potion of healing", "lay on hands", "cast cure wounds",
		]);
		assert.deepEqual(context?.choices?.cast?.map((c) => c.command),
			["cast fire bolt"]);
		const plan = planActions({
			actions: ["attack", "heal", "lay on hands", "cast", "run"],
			context,
		});
		const heal = plan.core.find((b) => b.id === "heal");
		assert.equal(heal?.enabled, true);
		assert.equal(heal?.popup, "heal");
		// Same slot as every other screen; no duplicate strip button.
		assert.deepEqual(plan.core.map((b) => b.id), CORE_IDS);
		assert.ok(!plan.secondary.some((b) => b.label === "lay on hands"));
	});

	test("combat heal greys out with the reason when nothing can heal", () => {
		const context = actionContextFromEngineChoices([
			{ kind: "spell", label: "Cure Wounds", command: "cast cure wounds",
				detail: "heals 1d8+2 HP \u00b7 level 1 \u00b7 0 slots left",
				disabled: true, disabledReason: "No level 1 slots left" },
			{ kind: "item", label: "No healing available", command: "heal",
				detail: "No potions, food, or healing magic available",
				disabled: true,
				disabledReason: "No potions, food, or healing magic available" },
		]);
		const plan = planActions({ actions: COMBAT, context });
		const heal = plan.core.find((b) => b.id === "heal");
		assert.equal(heal?.enabled, false);
		assert.equal(heal?.popup, "heal");
		assert.match(heal?.title ?? "", /No potions, food, or healing magic/);
		// No engine context at all: snapshot fallback / generic reason.
		const bare = planActions({ actions: COMBAT, snapshot: snapshot() });
		assert.equal(bare.core.find((b) => b.id === "heal")?.enabled, true,
			"snapshot potion fallback");
		const empty = planActions({
			actions: COMBAT,
			snapshot: snapshot({ pack: [], paladin: null } as never),
		});
		assert.equal(empty.core.find((b) => b.id === "heal")?.enabled, false);
		assert.match(empty.core.find((b) => b.id === "heal")?.title ?? "",
			/No potions, food, or healing magic/);
	});

	test("free-text fallback prefixes the verb, full commands pass through", () => {
		assert.equal(popupFreeTextCommand("examine", "notice board"), "examine notice board");
		assert.equal(popupFreeTextCommand("examine", "examine well"), "examine well");
		assert.equal(popupFreeTextCommand("talk", "Lamp"), "talk to Lamp");
		assert.equal(popupFreeTextCommand("buy", "3"), "buy 3");
		assert.equal(popupFreeTextCommand("cast", "  "), "");
	});
});

describe("quest popup + Skye buyback (0.4.1-alpha)", () => {
	const GATE = [
		"north", "back", "look around", "read notice board", "buyback",
		"talk to Skye", "tip", "quests", "enter dungeon", "equip",
		"inventory", "character", "save and quit",
	];
	const gateContext = () => actionContextFromEngineChoices([
		{ kind: "npc", label: "Skye the Recovery Broker",
			command: "talk to skye", detail: "neutral" },
		{ kind: "buyback", label: "Lesser Potion of Healing",
			command: "buy lesser potion of healing", detail: "5 gp",
			disabled: true, disabledReason: "can't afford it" },
		{ kind: "quest", label: "Goblin Trouble (Rose)", command: "accept 1",
			detail: "0/3 slain; reward 4 gp" },
		{ kind: "quest", label: "Ore for Rose (Rose)", command: "accept 2",
			detail: "0/1 carried; reward 3 gp" },
		{ kind: "quest", label: "Quest log", command: "quests",
			detail: "1 active" },
	]);

	test("board postings accept and the log ride the quest popup", () => {
		const plan = planActions({ actions: GATE, context: gateContext() });
		assert.deepEqual(plan.choices.quest.map((c) => c.command),
			["accept 1", "accept 2", "quests"]);
		assert.equal(plan.choices.quest[0].label, "Goblin Trouble (Rose)");
		assert.match(plan.choices.quest[0].detail ?? "", /reward 4 gp/);
		// Stable top-bar slot on; no duplicate strip buttons, and
		// core talk already carries Skye so the strip copy is gone.
		assert.equal(plan.top.quests.enabled, true);
		const strip = plan.secondary.map((x) => x.label);
		assert.ok(!strip.includes("quests"));
		assert.ok(!strip.includes("talk to Skye"));
		assert.ok(strip.includes("buyback"));
		assert.ok(strip.includes("read notice board"));
		// Core grid is untouched: still the same 12 slots.
		assert.deepEqual(plan.core.map((x) => x.id), CORE_IDS);
	});

	test("turn-in rows at the giver; log appended if engine omitted it", () => {
		const context = actionContextFromEngineChoices([
			{ kind: "quest", label: "Turn in: Goblin Trouble",
				command: "turn in goblin trouble", detail: "to Rose" },
		]);
		const plan = planActions({ actions: TOWN, context });
		assert.deepEqual(plan.choices.quest.map((c) => c.command),
			["turn in goblin trouble", "quests"]);
		assert.equal(plan.top.quests.enabled, true);
	});

	test("buyback rows are buy-popup rows, greyed when unaffordable", () => {
		const plan = planActions({ actions: GATE, context: gateContext() });
		assert.deepEqual(plan.choices.buy.map((c) => c.command),
			["buy lesser potion of healing"]);
		assert.equal(plan.choices.buy[0].disabled, true);
		assert.equal(plan.choices.buy[0].disabledReason, "can't afford it");
		assert.ok(plan.secondary.some(
			(x) => x.id === "buy" && x.popup === "buy"));
		// Skye screen: clickable disabled state survives even when
		// the context row itself dropped it.
		const screen = planActions({
			actions: ["talk", "quests", "leave"],
			clickableItems: [{
				label: "Buy Lesser Potion of Healing", detail: "5 gp",
				command: "buy lesser potion of healing",
				disabled: true, disabledReason: "can't afford it",
			}],
			context: actionContextFromEngineChoices([
				{ kind: "buyback", label: "Buy Lesser Potion of Healing",
					command: "buy lesser potion of healing", detail: "5 gp" },
				{ kind: "quest", label: "Quest log", command: "quests" },
			]),
		});
		assert.equal(screen.choices.buy[0].label, "Lesser Potion of Healing");
		assert.equal(screen.choices.buy[0].disabled, true);
		assert.equal(screen.suppressClickablePanel, true);
		assert.equal(screen.top.quests.enabled, true);
	});

	test("dungeon entrance: buyback + Skye turn-in + log", () => {
		const plan = planActions({
			actions: [...DUNGEON, "talk to Skye", "buyback", "quests"],
			context: actionContextFromEngineChoices([
				{ kind: "npc", label: "Skye the Recovery Broker",
					command: "talk to skye" },
				{ kind: "buyback", label: "Dagger", command: "buy dagger",
					detail: "3 gp -- recovered from Wren" },
				{ kind: "quest", label: "Turn in: Ledger Page",
					command: "turn in ledger page", detail: "to Skye" },
				{ kind: "quest", label: "Quest log", command: "quests" },
			]),
		});
		assert.deepEqual(plan.choices.buy.map((c) => c.command), ["buy dagger"]);
		assert.deepEqual(plan.choices.quest.map((c) => c.command),
			["turn in ledger page", "quests"]);
		assert.equal(plan.top.quests.enabled, true);
		assert.ok(plan.secondary.some((x) => x.label === "buyback"));
	});

	test("quest slot greys where the log is not accepted", () => {
		for (const actions of [TITLE, COMBAT,
			["ask deeper", "kind", "neutral", "rude", "topics", "goodbye"],
			["back"]]) {
			const plan = planActions({ actions, snapshot: snapshot() });
			assert.equal(plan.top.quests.enabled, false, actions.join(","));
			assert.deepEqual(plan.choices.quest, []);
		}
		// Service counter / inn room: log derived, no engine rows.
		const shop = planActions({ actions: ["talk", "leave"],
			clickableItems: [{ label: "Buy Dagger", command: "buy dagger" }] });
		assert.deepEqual(shop.choices.quest.map((c) => c.command), ["quests"]);
		const innRoom = planActions({ actions: [
			"back", "look around", "inventory", "equip", "rest",
			"save and quit"] });
		assert.equal(innRoom.top.quests.enabled, true);
	});

	test("quest popup free text: number accepts, full commands pass", () => {
		assert.equal(popupFreeTextCommand("quest", "2"), "accept 2");
		assert.equal(popupFreeTextCommand("quest", "accept 2"), "accept 2");
		assert.equal(popupFreeTextCommand("quest", "turn in goblin trouble"),
			"turn in goblin trouble");
		assert.equal(popupFreeTextCommand("quest", "quests"), "quests");
		assert.equal(popupFreeTextCommand("quest", "abandon goblin trouble"),
			"abandon goblin trouble");
	});
});

describe("unlisted commands", () => {
	test("steal/pickpocket and non-combat attack never get buttons", () => {
		const plan = planActions({
			actions: [...TOWN, "steal", "pickpocket", "attack"],
			context: { choices: { give: [{ label: "x", command: "steal x" }] } },
		});
		const labels = [...plan.core, ...plan.secondary].map((b) => b.label);
		assert.ok(!labels.includes("steal"));
		assert.ok(!labels.includes("pickpocket"));
		assert.ok(!labels.includes("attack"));
		assert.equal(plan.core.find((b) => b.id === "fight")?.enabled, false);
		assert.deepEqual(plan.choices.give, []);
	});
});

describe("parseScreenContext", () => {
	test("reads dungeon room lines", () => {
		const screen = parseScreenContext([
			"A goblin lurks here, watching you.",
			"Here you see Wren (level 3 Fighter).",
			"You can see: Dagger, 5 gp in loose coins.",
			"Exits: north, west (back).",
			"Actions: look around, examine <thing>, use <item> on fountain",
		]);
		assert.equal(screen.enemy, "goblin");
		assert.deepEqual(screen.npcs, ["Wren"]);
		assert.deepEqual(screen.loot, ["Dagger"]);
		assert.equal(screen.lootCoins, true);
		assert.equal(screen.feature, "fountain");
		assert.deepEqual(screen.exits, ["north", "west"]);
	});
});

import { screenModeFor } from "../src/ui/ActionLayout.js";
import { syncVisibility } from "../src/ui/SyncUI.js";

describe("title-only chrome (export/import + sync text)", () => {
	test("main menu is title; everything else is in game; empty is sticky", () => {
		assert.equal(screenModeFor(TITLE, false, "game"), "title");
		assert.equal(screenModeFor(TOWN, true, "title"), "game");
		assert.equal(screenModeFor(COMBAT, true, "title"), "game");
		// Creation / load list / settings are not the main menu.
		assert.equal(screenModeFor(["female", "male", "random"], false, "title"), "game");
		assert.equal(screenModeFor(["Erika", "back"], false, "title"), "game");
		assert.equal(screenModeFor([], false, "title"), "title");
		assert.equal(screenModeFor([], false, "game"), "game");
		assert.equal(screenModeFor([], true, "title"), "game");
	});

	test("sync text at title; in game only a failure dot", () => {
		assert.deepEqual(syncVisibility("title", "Save synced to your account.", "ok"),
			{ areaHidden: false, dotHidden: true });
		assert.deepEqual(syncVisibility("game", "Save synced to your account.", "ok"),
			{ areaHidden: true, dotHidden: true });
		assert.deepEqual(syncVisibility("game", "Syncing...", "syncing"),
			{ areaHidden: true, dotHidden: true });
		assert.deepEqual(syncVisibility("game", "Sync failed; will retry", "error"),
			{ areaHidden: true, dotHidden: false });
		assert.deepEqual(syncVisibility("game", "Save conflict", "conflict"),
			{ areaHidden: true, dotHidden: false });
		assert.deepEqual(syncVisibility("title", "Sync failed; will retry", "error"),
			{ areaHidden: false, dotHidden: true });
		assert.deepEqual(syncVisibility("game", "", "error"),
			{ areaHidden: true, dotHidden: true });
	});
});

import { isGuestSyncStatus } from "../src/ui/SyncUI.js";

describe("guest sync prompt", () => {
	test("guest status is recognized by message or tone, never a failure dot", () => {
		assert.equal(isGuestSyncStatus(
			"Playing locally. Log in on rohzek.com to sync your save.", "idle"), true);
		assert.equal(isGuestSyncStatus("anything", "guest"), true);
		assert.equal(isGuestSyncStatus(
			"Save synced to your rohzek.com account (rohzek).", "ok"), false);
		// Title-only area, no in-game dot for guests.
		assert.deepEqual(syncVisibility("title", "Playing locally.", "guest"),
			{ areaHidden: false, dotHidden: true });
		assert.deepEqual(syncVisibility("game", "Playing locally.", "guest"),
			{ areaHidden: true, dotHidden: true });
	});
});

describe("map camera (fixed cells, readable floor, player-centered)", () => {
	test("few tiles natural size; town bounds uniform scale to fit", async () => {
		const { mapFit, MAP_CELL_PX } = await import("../src/ui/TerminalIO.js");
		let fit = mapFit(1, 1, 280, 400);
		assert.equal(fit.scale, 1);
		assert.equal(fit.width, MAP_CELL_PX);
		assert.equal(fit.labels, "full");
		fit = mapFit(7, 7, 280, 400);
		assert.ok(fit.scale < 1 && fit.width <= 280 && fit.height <= 400);
		assert.ok(Math.abs(fit.width - fit.height) < 0.001, "square stays square");
	});
	test("big floor: zoom stops at readable floor, player centered, pan clamped", async () => {
		const { mapCamera, MAP_MIN_SCALE, MAP_CELL_PX, MAP_GAP_PX } =
			await import("../src/ui/TerminalIO.js");
		// 10x10 dungeon in a desktop rail: would fit at ~0.49,
		// floor holds 0.58 and the view centers the player.
		const cam = mapCamera(10, 10, 9, 5, 280, 400);
		assert.equal(cam.scale, MAP_MIN_SCALE);
		assert.ok(MAP_CELL_PX * cam.scale >= 31, "cells stay readable");
		assert.equal(cam.pannable, true);
		// Player tile (col 9) center lands mid-viewport, clamped
		// so no blank gutter past the right edge.
		const cell = (MAP_CELL_PX + MAP_GAP_PX) * cam.scale;
		const playerCx = 9 * cell + MAP_CELL_PX * cam.scale / 2 + cam.x;
		assert.ok(playerCx <= 280 && playerCx > 140, "player visible, right side");
		assert.ok(cam.x + cam.width >= 280 - 0.001, "no right gutter");
		assert.ok(cam.x <= 0, "no left gutter");
		// Dragging far past edges clamps to the same bounds.
		const dragged = mapCamera(10, 10, 9, 5, 280, 400, { x: 9999, y: -9999 });
		assert.equal(dragged.x, 0);
		assert.equal(dragged.y, cam.viewHeight - dragged.height);
		// Player at origin corner: clamped to top-left, visible.
		const corner = mapCamera(10, 10, 0, 0, 280, 400);
		assert.equal(corner.x, 0);
		assert.equal(corner.y, 0);
		// Phone strip: height caps, still floor scale + pannable.
		const phone = mapCamera(10, 10, 5, 5, 360, 150);
		assert.equal(phone.scale, MAP_MIN_SCALE);
		assert.equal(phone.viewHeight, 150);
		assert.equal(phone.pannable, true);
		// Small map that fits: centered, not pannable, pan ignored.
		const small = mapCamera(3, 3, 0, 0, 280, 400, { x: 999, y: 999 });
		assert.equal(small.pannable, false);
		assert.ok(Math.abs(small.x - (280 - small.width) / 2) < 0.001);
	});
});
