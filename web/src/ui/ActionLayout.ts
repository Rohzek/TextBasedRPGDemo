import type { CharacterSnapshot } from "../game/CharacterSnapshot.js";
import type {
	ClickableItem,
	ContextChoice as EngineContextChoice,
} from "../util/GameIO.js";

/**
 * Stable web button layout + context-popup planning (pure, no DOM).
 *
 * TerminalIO renders exactly what {@link planActions} returns:
 *
 * - A direction pad that is always on screen (right rail on desktop,
 *   bottom-right beside the action grid on phones). Directions and
 *   "back" live only on the pad; unavailable directions are greyed,
 *   never removed, so the pad never moves or changes shape.
 * - A fixed 12-slot core verb grid (look / examine / search / talk /
 *   use / cast / take / give / fight / heal / rest / leave). A verb
 *   that is not valid on the current screen keeps its slot as a
 *   disabled placeholder instead of letting its neighbours jump.
 * - A secondary strip for place-specific and menu choices (shop,
 *   bank, enter dungeon, title/creation/settings choices, ...),
 *   sorted by a canonical catalogue rather than engine order, so the
 *   same choice always lands in the same relative slot.
 * - Top-bar Sheet / quests / inventory / save & quit live in
 *   index.html / TerminalIO, always in that order and always
 *   present (greyed when invalid), so no neighbour ever shifts.
 *   The quests button is the stable quest slot: it opens the quest
 *   popup (board postings to accept at the current board, completed quests
 *   to turn in at their giver, and the quest log) instead of
 *   taking a core-grid slot or appearing/disappearing in the
 *   secondary strip. This module decides whether quests /
 *   inventory / save & quit are valid right now.
 *
 * Context popups: examine / use / cast / take / give / store /
 * retrieve / buy / sell / quest (and talk, when more than one
 * person is present) open a popup of tappable choices plus a
 * free-text
 * Inside an NPC conversation the core talk button
 * opens the ask popup instead: the engine's topic / response /
 * service choices, each submitting its exact typed command.
 * fallback. Choices come, in order of authority, from:
 *
 * 1. The engine's `setContextChoices` hook (util/GameIO.ts):
 *    TerminalIO adapts its flat kind/label/command list into an
 *    {@link ActionContext} via {@link actionContextFromEngineChoices}
 *    and pushes it through {@link ActionContextGameIO}. Exact
 *    engine choices win per verb; verbs the engine said nothing
 *    about keep their derived choices below.
 * 2. The engine's clickable-item rows (buy/sell/store/retrieve are
 *    already exact commands with prices/reasons; those rows are
 *    converted into popup choices and the row panel is suppressed
 *    when it contains nothing else).
 * 3. The character snapshot (known spells for cast, pack contents
 *    for use/give/store).
 * 4. Best-effort parsing of the recent terminal text (who is here,
 *    loot lying here, the room feature, exits). This is deliberately
 *    conservative: it only surfaces things the screen actually
 *    named, and the free-text fallback always remains.
 *
 * Unlisted commands stay unlisted: "steal"/"pickpocket" never get a
 * button or popup, and "attack" is only rendered where the engine
 * itself lists it as a combat choice (alongside "run"); the dungeon
 * verb is "fight".
 */

export type DirectionName = "north" | "south" | "east" | "west";

export type ContextVerb =
	| "quest"
	| "heal"
	| "examine"
	| "talk"
	| "ask"
	| "use"
	| "cast"
	| "take"
	| "give"
	| "store"
	| "retrieve"
	| "buy"
	| "sell";

/** One tappable popup choice; command is the exact typed equivalent. */
export interface ContextChoice {
	label: string;
	detail?: string;
	command: string;
	disabled?: boolean;
	disabledReason?: string;
}

/**
 * Optional engine-supplied popup context. Either exact choices per
 * verb, or plain name lists the UI turns into `verb + name`
 * commands ("talk" becomes "talk to <name>"). `scene` overrides the
 * UI's scene inference when the engine knows better.
 */
export interface ActionContext {
	scene?: string;
	choices?: Partial<Record<ContextVerb, readonly ContextChoice[]>>;
	examinables?: readonly string[];
	npcs?: readonly string[];
	usableItems?: readonly string[];
	spells?: readonly string[];
	takeables?: readonly string[];
	giveables?: readonly string[];
	storable?: readonly string[];
	retrievable?: readonly string[];
	buyable?: readonly string[];
	sellable?: readonly string[];
	healing?: readonly string[];
	/** Conversation topic/response commands for the ask popup. */
	topics?: readonly string[];
	/** Exact quest commands (accept/turn in/quests) for the popup. */
	questCommands?: readonly string[];
}

/**
 * The optional GameIO hook the engine worker can adopt. Defined here
 * (ui layer) so the engine only needs one import + one optional
 * member on GameIO; TerminalIO implements it today.
 */
export interface ActionContextGameIO {
	setActionContext?(context: ActionContext | null): void;
}

const CONTEXT_VERBS: readonly ContextVerb[] = [
	"quest", "heal", "examine", "talk", "ask", "use", "cast", "take",
	"give", "store", "retrieve", "buy", "sell",
];

/**
 * Adapt the engine's flat `setContextChoices` list (kind / label /
 * exact command / detail) into per-verb popup choices. The command's
 * first word picks the verb, so examinables land under examine, loot
 * under take, spells under cast, and service-screen rows under
 * buy/sell/store/retrieve. Combat healing lands under heal: potion
 * rows ("heal <potion>"), Lay on Hands, and healing spells (a cast
 * whose detail starts "heals ...", so damage spells stay under
 * cast). Commands with no popup verb (learn, equip, ...) are
 * skipped: their clickable rows already carry
 * them, and setting an empty verb here would wrongly override the
 * derived choices. Only verbs the engine actually named are set.
 *
 * Several people present all arrive with the bare command "talk";
 * those become "talk to <first name>" (which the town parser
 * resolves per person) so the popup can offer each of them instead
 * of deduping down to one. A lone person keeps bare "talk", which
 * also keeps dungeon/service talk exact.
 */
export function actionContextFromEngineChoices(
	choices: readonly EngineContextChoice[] | null,
): ActionContext | null {
	if (choices === null) {
		return null;
	}
	const talkCount = choices.filter(
		(choice) => choice.kind === "npc" &&
			choice.command.trim().toLowerCase() === "talk",
	).length;
	const byVerb: Partial<Record<ContextVerb, ContextChoice[]>> = {};
	for (const choice of choices) {
		const command = choice.command.trim();
		const firstWord = command.split(/\s+/)[0]?.toLowerCase() ?? "";
		// Conversation choices (topics, follow-up responses, and the
		// service shortcut) all land in the ask popup, whatever their
		// exact command starts with ("ask about ...", "kind", "shop").
		// Quest rows keep their exact accept/turn-in/quests command
		// under the quest popup; Skye buyback rows are buy rows.
		const verb: ContextVerb =
			choice.kind === "quest"
				? "quest"
				: choice.kind === "buyback"
					? "buy"
					: choice.kind === "topic" || choice.kind === "response" ||
						choice.kind === "service"
						? "ask"
				: firstWord === "drink" || command.toLowerCase() === "lay on hands" ||
					(firstWord === "cast" && /^heals?\b/i.test(choice.detail ?? ""))
					? "heal"
					: firstWord as ContextVerb;
		if (!CONTEXT_VERBS.includes(verb)) {
			continue;
		}
		let exactCommand = command;
		if (verb === "talk" && command.toLowerCase() === "talk" && talkCount > 1) {
			const firstName = choice.label.trim().split(/\s+/)[0] ?? "";
			if (firstName !== "") {
				exactCommand = `talk to ${firstName.toLowerCase()}`;
			}
		}
		// Service rows arrive labelled "Buy dagger" / "Store rope";
		// the popup already says the verb, so strip the prefix.
		const label = verb === "ask" || verb === "quest"
			? choice.label
			: choice.label.replace(new RegExp(`^${verb}\\s+`, "i"), "").trim();
		(byVerb[verb] ??= []).push({
			label: label === "" ? choice.label : label,
			detail: choice.detail,
			command: exactCommand,
			disabled: choice.disabled,
			disabledReason: choice.disabledReason,
		});
	}
	return { choices: byVerb };
}

export type SceneKind =
	| "town"
	| "dungeon"
	| "combat"
	| "shop"
	| "submenu"
	| "menu"
	| "unknown";

/** One rendered button in the core grid or secondary strip. */
export interface PlannedButton {
	/** Stable slot id ("look", "examine", a secondary command, ...). */
	id: string;
	label: string;
	/** Exact command to submit; absent for popup buttons. */
	command?: string;
	/** Popup verb to open; absent for direct buttons. */
	popup?: ContextVerb;
	/** Semantically valid on this screen (DOM also gates on waiting). */
	enabled: boolean;
	title?: string;
}

export interface DirectionSlot {
	enabled: boolean;
	command: string;
}

export interface ActionPlan {
	scene: SceneKind;
	directions: Record<DirectionName, DirectionSlot>;
	back: DirectionSlot;
	core: PlannedButton[];
	secondary: PlannedButton[];
	top: {
		/** Stable quest-popup slot; enabled when quest rows/log apply. */
		quests: { enabled: boolean };
		inventory: { enabled: boolean; command: string };
		saveQuit: { enabled: boolean; command: string };
	};
	choices: Record<ContextVerb, ContextChoice[]>;
	/** True when clickable rows were fully converted to popups. */
	suppressClickablePanel: boolean;
}

export interface PlanInput {
	actions: readonly string[];
	clickableItems?: readonly ClickableItem[] | null;
	clickableTitle?: string;
	snapshot?: CharacterSnapshot | null;
	/** Recent printed lines since the last clearScreen, oldest first. */
	recentLines?: readonly string[];
	context?: ActionContext | null;
	/** Current map cell label, when the map panel knows it. */
	currentPlace?: string | null;
	inventoryPanelActive?: boolean;
}

const DIRECTIONS: readonly DirectionName[] = ["north", "south", "east", "west"];

/** Normalize an action to a direction ("n", "walk north", ...). */
export function directionForAction(action: string): DirectionName | null {
	const text = action.trim().toLowerCase().replace(/^(walk|go|move|head)\s+/, "");
	switch (text) {
		case "north":
		case "n":
			return "north";
		case "south":
		case "s":
			return "south";
		case "east":
		case "e":
			return "east";
		case "west":
		case "w":
			return "west";
		default:
			return null;
	}
}

export function isBackAction(action: string): boolean {
	const text = action.trim().toLowerCase();
	return text === "back" || text === "go back" || text === "return";
}

/** Never rendered as buttons/popups, even if an action list leaks them. */
function isUnlisted(action: string): boolean {
	const text = action.trim().toLowerCase();
	return text === "steal" || text === "pickpocket" || text.startsWith("steal ");
}

/**
 * Canonical secondary-strip order. Place services first (so shop /
 * bank / inn / spells / church share the first slot across tiles),
 * then entrances, feature interactions, money, class features,
 * popup commerce, and finally menu/system choices. Anything not in
 * the catalogue (save names, races, settings toggles, spell names in
 * a sub-prompt) keeps engine order after the catalogued choices.
 */
const SECONDARY_ORDER: readonly string[] = [
	"shop", "bank", "inn", "spells", "church",
	"enter dungeon", "enter room", "rent room", "descend",
	"climb up", "climb down", "search",
	"stay and explore", "open chest", "drink",
	"open account", "deposit all", "withdraw all", "convert all",
	"donate", "tip", "buyback",
	"lay on hands", "smite", "greater smite", "inspire", "channel",
	"wild shape", "defuse", "recover", "arcane recovery",
	"buy", "sell", "store", "retrieve",
	"new", "load", "manage saves", "settings",
	"resume", "abandon", "help", "save", "quit",
	"yes", "no", "cancel", "done", "random",
];

function secondaryRank(command: string): number {
	const text = command.trim().toLowerCase();
	if (text.startsWith("read ")) {
		return SECONDARY_ORDER.indexOf("drink") + 0.5;
	}
	const index = SECONDARY_ORDER.indexOf(text);
	return index === -1 ? SECONDARY_ORDER.length : index;
}

/** Infer which screen the action list belongs to. */
export function inferScene(
	actions: readonly string[],
	clickableItems: readonly ClickableItem[] | null | undefined,
	context?: ActionContext | null,
): SceneKind {
	const hinted = context?.scene?.trim().toLowerCase();
	if (
		hinted === "town" || hinted === "dungeon" || hinted === "combat" ||
		hinted === "shop" || hinted === "submenu" || hinted === "menu"
	) {
		return hinted;
	}
	const set = new Set(actions.map((a) => a.trim().toLowerCase()));
	const clickable = clickableItems ?? [];
	if (set.has("attack") && set.has("run")) {
		return "combat";
	}
	if (set.has("search") && set.has("help") && set.has("save") && set.has("quit")) {
		return "dungeon";
	}
	if (clickable.some((item) => item.command.trim().toLowerCase().startsWith("buy "))) {
		return "shop";
	}
	if (set.has("save and quit")) {
		return "town";
	}
	if (set.has("talk") && set.has("leave")) {
		return "submenu";
	}
	if (set.has("new") && set.has("load")) {
		return "menu";
	}
	if (actions.length > 0) {
		return "menu";
	}
	return "unknown";
}

// -- Screen-text parsing (best effort; see header) ---------------------

export interface ScreenContext {
	npcs: string[];
	loot: string[];
	lootCoins: boolean;
	feature: string | null;
	enemy: string | null;
	place: string | null;
	exits: string[];
	stored: string[];
	pack: string[];
	stock: string[];
}

const KNOWN_NPCS: readonly string[] = [
	"Rose", "Elior", "Erika", "Ali", "Mousey", "Lamp", "Skye",
];

function splitList(text: string): string[] {
	return text
		.split(",")
		.map((part) => part.trim().replace(/\.$/, "").trim())
		.filter((part) => part !== "" && part.toLowerCase() !== "nothing" &&
			part.toLowerCase() !== "nothing yet");
}

/**
 * Strip counts/charges for commands, keeping labels readable:
 * "2x dagger", "Dagger x2", "Healer's Kit (4 charges) x2"
 * all command as the bare item name.
 */
function stripCount(name: string): string {
	return name.replace(/^\d+x\s+/i, "")
		.replace(/\s+x\d+$/i, "")
		.replace(/\s+\(\d+ charges?\)$/i, "")
		.trim();
}

/**
 * Pull named things out of the recent terminal text. Only lines the
 * engine actually prints in a stable shape are read; anything else
 * is left to the free-text fallback / engine hook.
 */
export function parseScreenContext(lines: readonly string[]): ScreenContext {
	const screen: ScreenContext = {
		npcs: [], loot: [], lootCoins: false, feature: null, enemy: null,
		place: null, exits: [], stored: [], pack: [], stock: [],
	};
	for (const raw of lines) {
		const line = raw.trim();
		if (line === "") {
			continue;
		}
		let match: RegExpMatchArray | null;
		if ((match = line.match(/^===\s*(.+?)\s*--/)) !== null) {
			screen.place = match[1].trim();
		} else if ((match = line.match(/^(.+?) is here\. Opinion of you:/)) !== null) {
			// "Rose the Merchant is here." -> talk/examine by first name.
			screen.npcs.push(match[1].trim().split(/\s+/)[0]);
		} else if (/^Lamp the Drunk is (asleep|singing|mumbling)\b/.test(line)) {
			screen.npcs.push("Lamp");
		} else if ((match = line.match(/^Here you see (.+?) \(level \d+/)) !== null) {
			screen.npcs.push(match[1].trim());
		} else if ((match = line.match(/^Lying here, unclaimed: (.+)$/)) !== null) {
			for (const part of splitList(match[1])) {
				if (/in coins$/i.test(part)) {
					screen.lootCoins = true;
				} else {
					screen.loot.push(part);
				}
			}
		} else if ((match = line.match(/^You can see: (.+)$/)) !== null) {
			for (const part of splitList(match[1])) {
				if (/in loose coins$/i.test(part)) {
					screen.lootCoins = true;
				} else {
					screen.loot.push(part);
				}
			}
		} else if ((match = line.match(/^Stored in the chest: (.+)$/)) !== null) {
			screen.stored = splitList(match[1]);
		} else if ((match = line.match(/^In your pack: (.+)$/)) !== null) {
			screen.pack = splitList(match[1]);
		} else if ((match = line.match(/^Exits: (.+)$/)) !== null) {
			for (const part of splitList(match[1])) {
				// "north to South Street (back)" / "north (back)" / "north"
				const exit = part.match(/^(north|south|east|west)(?:\s+to\s+(.+?))?(?:\s*\(back\))?$/i);
				if (exit !== null) {
					screen.exits.push(
						exit[2] !== undefined
							? `${exit[1].toLowerCase()} to ${exit[2].trim()}`
							: exit[1].toLowerCase(),
					);
				}
			}
		} else if ((match = line.match(/^Actions: (.+)$/)) !== null) {
			const feature = match[1].match(/use <item> on ([^,]+)/i);
			if (feature !== null) {
				screen.feature = feature[1].trim();
			} else if (/\bopen chest\b/i.test(match[1])) {
				screen.feature = "chest";
			}
		} else if ((match = line.match(/^A (.+?) lurks here, watching you\./)) !== null) {
			screen.enemy = match[1].trim();
		} else if ((match = line.match(/^(.+?) rises to meet you!$/)) !== null) {
			screen.enemy = match[1].trim();
		} else if ((match = line.match(/^\d+\.\s+(.+?)\s+(?:\(|--)/)) !== null) {
			screen.stock.push(match[1].trim());
		}
	}
	screen.npcs = dedupeNames(screen.npcs);
	screen.loot = dedupeNames(screen.loot);
	return screen;
}

function dedupeNames(names: readonly string[]): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const name of names) {
		const key = name.trim().toLowerCase();
		if (key !== "" && !seen.has(key)) {
			seen.add(key);
			out.push(name.trim());
		}
	}
	return out;
}

function dedupeChoices(choices: readonly ContextChoice[]): ContextChoice[] {
	const seen = new Set<string>();
	const out: ContextChoice[] = [];
	for (const choice of choices) {
		const key = choice.command.trim().toLowerCase();
		if (key !== "" && !seen.has(key)) {
			seen.add(key);
			out.push(choice);
		}
	}
	return out;
}

function nameChoices(
	verb: ContextVerb,
	names: readonly string[],
): ContextChoice[] {
	return names.map((name) => ({
		label: name,
		command: verb === "quest"
			? name.toLowerCase()
			: verb === "talk"
			? `talk to ${name.toLowerCase()}`
			: verb === "ask"
				? name.toLowerCase()
				: `${verb} ${stripCount(name).toLowerCase()}`,
	}));
}

/** Clickable rows for one commerce verb, as popup choices. */
function clickableChoices(
	verb: ContextVerb,
	items: readonly ClickableItem[],
): ContextChoice[] {
	const choices: ContextChoice[] = [];
	for (const item of items) {
		const command = item.command.trim();
		if (!command.toLowerCase().startsWith(`${verb} `)) {
			continue;
		}
		const label = item.label.replace(new RegExp(`^${verb}\\s+`, "i"), "").trim();
		choices.push({
			label: label === "" ? item.label : label,
			detail: item.detail,
			command,
			disabled: item.disabled,
			disabledReason: item.disabledReason,
		});
	}
	return choices;
}

const CONTEXT_NAME_LISTS: Record<ContextVerb, keyof ActionContext> = {
	quest: "questCommands",
	heal: "healing",
	examine: "examinables",
	talk: "npcs",
	ask: "topics",
	use: "usableItems",
	cast: "spells",
	take: "takeables",
	give: "giveables",
	store: "storable",
	retrieve: "retrievable",
	buy: "buyable",
	sell: "sellable",
};

/**
 * Popup choices for every verb, from engine context first, then
 * clickable rows / snapshot / screen text. Exported for tests.
 */
export function deriveChoices(input: PlanInput, scene: SceneKind): Record<ContextVerb, ContextChoice[]> {
	const actions = input.actions.map((a) => a.trim().toLowerCase());
	const clickable = input.clickableItems ?? [];
	const snapshot = input.snapshot ?? null;
	const screen = parseScreenContext(input.recentLines ?? []);
	const context = input.context ?? null;

	const derived: Record<ContextVerb, ContextChoice[]> = {
		quest: [], heal: [], examine: [], talk: [], ask: [], use: [], cast: [],
		take: [], give: [], store: [], retrieve: [], buy: [], sell: [],
	};

	// quest: the log alone, derived only where the engine accepts
	// the typed command but emits no quest rows (service counters,
	// the inn room). Engine quest rows (board postings here,
	// turn-ins at the giver, log with its active count) override
	// this below. Combat/conversation/title get no derived log.
	if (actions.includes("quests") || scene === "town" ||
		scene === "shop" || scene === "submenu") {
		derived.quest = [{ label: "Quest log", command: "quests" }];
	}

	// heal (combat): engine context is authoritative (potions with
	// amounts, Lay on Hands pool, healing spells with slots). This
	// snapshot fallback only covers a combat prompt with no engine
	// context: health potions in the pack + the paladin pool.
	if (scene === "combat" && snapshot !== null) {
		const counts = new Map<string, { detail: string; count: number }>();
		for (const item of snapshot.pack) {
			if (item.potionType === "HEALTH_POTION" ||
				(item.kind === "potion" && item.potionType == null &&
					/health|healing/i.test(item.name))) {
				const entry = counts.get(item.name) ?? { detail: item.detail, count: 0 };
				entry.count += item.count ?? 1;
				counts.set(item.name, entry);
			}
		}
		for (const [name, entry] of counts) {
			derived.heal.push({
				label: entry.count > 1 ? `${name} x${entry.count}` : name,
				detail: entry.detail,
				command: `heal ${name.toLowerCase()}`,
			});
		}
		const pool = snapshot.paladin?.layOnHands.remaining ?? 0;
		if (pool > 0) {
			derived.heal.push({
				label: "Lay on Hands",
				detail: `pool ${pool} HP remaining`,
				command: "lay on hands",
			});
		}
	}

	// examine: place, people, feature/enemy, loot, service building,
	// chest contents, exits. Only things the screen named.
	{
		const names: string[] = [];
		const place = screen.place ?? input.currentPlace ?? null;
		if (place !== null && place.trim() !== "") {
			names.push(place.trim());
		}
		names.push(...screen.npcs);
		if (screen.feature !== null) {
			names.push(screen.feature);
		} else if (actions.includes("examine feature")) {
			names.push("feature");
		} else if (actions.includes("open chest")) {
			names.push("chest");
		}
		if (screen.enemy !== null) {
			names.push(screen.enemy);
		}
		names.push(...screen.loot);
		if (actions.includes("shop")) names.push("shop", "sign", "window");
		if (actions.includes("bank")) names.push("bank", "sign", "vault door", "ledger");
		if (actions.includes("inn")) names.push("inn", "sign", "hearth", "room door");
		if (actions.includes("spells")) names.push("spell shop", "sign", "tomes");
		if (actions.includes("church")) names.push("church", "altar", "sign");
		if (actions.includes("drink")) names.push("well");
		for (const action of actions) {
			if (action.startsWith("read ")) {
				names.push(action.substring("read ".length));
			}
		}
		if (screen.stored.length > 0 || clickable.some((i) => i.command.startsWith("retrieve "))) {
			names.push("chest", "bed", "door", "window");
		}
		names.push(...screen.stored);
		if (scene === "dungeon") {
			names.push("walls");
		}
		for (const exit of screen.exits) {
			names.push(exit.split(" to ")[0]);
		}
		derived.examine = nameChoices("examine", dedupeNames(names));
	}

	// talk: people the screen named. A lone bare "talk" with nobody
	// parsed stays a direct button (see planActions).
	derived.talk = nameChoices("talk", screen.npcs);

	// use: pack contents (potions first), aimed at the room feature
	// when there is one; the feature itself is a choice too.
	{
		const choices: ContextChoice[] = [];
		const feature = screen.feature ??
			(actions.includes("open chest") ? "chest" : null);
		if (feature !== null) {
			choices.push({
				label: feature,
				detail: feature === "chest" ? "open it" : "use it directly",
				command: feature === "chest" ? "open chest" : `use ${feature}`,
			});
		}
		const pack = snapshot?.pack ?? [];
		const ordered = [...pack].sort((a, b) =>
			Number(b.kind === "potion") - Number(a.kind === "potion"));
		for (const item of ordered) {
			if (item.kind === "potion") {
				choices.push({
					label: item.displayName ?? item.name,
					detail: item.detail === "" ? "drink" : item.detail,
					command: `use ${item.name.toLowerCase()}`,
				});
			} else if (feature !== null && feature !== "chest") {
				choices.push({
					label: `${item.displayName ?? item.name} on ${feature}`,
					detail: item.detail === "" ? undefined : item.detail,
					command: `use ${item.name.toLowerCase()} on ${feature}`,
				});
			} else {
				choices.push({
					label: item.displayName ?? item.name,
					detail: item.detail === "" ? undefined : item.detail,
					command: `use ${item.name.toLowerCase()}`,
				});
			}
		}
		derived.use = choices;
	}

	// cast: known spells from the snapshot, with level/dice detail.
	derived.cast = (snapshot?.knownSpells ?? []).map((spell) => ({
		label: spell.name,
		detail: [
			spell.level === 0 ? "cantrip" : `level ${spell.level}`,
			spell.dice,
		].filter((part) => part !== "").join(" · "),
		command: `cast ${spell.name.toLowerCase()}`,
	}));

	// take: everything / coins first, then each visible item.
	{
		const choices: ContextChoice[] = [];
		if (actions.includes("take all") || screen.loot.length > 0 || screen.lootCoins) {
			choices.push({ label: "take all", command: "take all" });
		}
		if (actions.includes("take coins") || screen.lootCoins) {
			choices.push({ label: "coins", command: "take coins" });
		}
		choices.push(...nameChoices("take", screen.loot));
		derived.take = choices;
	}

	// give: coin to Lamp, and/or a potion to the wounded.
	{
		const choices: ContextChoice[] = [];
		if (actions.includes("give coin")) {
			choices.push({
				label: "a coin to Lamp",
				command: "give coin",
			});
		}
		if (actions.includes("give potion")) {
			const potions = (snapshot?.pack ?? []).filter((i) => i.kind === "potion");
			if (potions.length === 0) {
				choices.push({ label: "a potion", command: "give potion" });
			}
			for (const potion of potions) {
				choices.push({
					label: potion.displayName ?? potion.name,
					detail: potion.detail === "" ? undefined : potion.detail,
					// The engine gives the weakest health potion for
					// any "give ..." argument; keep the exact verb.
					command: "give potion",
				});
			}
		}
		derived.give = choices;
	}

	// store/retrieve/buy/sell: clickable rows are authoritative;
	// snapshot/screen fallbacks cover a bare verb with no rows.
	derived.store = clickableChoices("store", clickable);
	if (derived.store.length === 0 && actions.includes("store")) {
		derived.store = nameChoices("store", (snapshot?.pack ?? []).map((i) => i.displayName ?? i.name));
	}
	derived.retrieve = clickableChoices("retrieve", clickable);
	if (derived.retrieve.length === 0 && actions.includes("retrieve")) {
		derived.retrieve = nameChoices("retrieve", screen.stored);
	}
	derived.buy = clickableChoices("buy", clickable);
	if (derived.buy.length === 0 && actions.includes("buy")) {
		derived.buy = nameChoices("buy", screen.stock);
	}
	derived.sell = clickableChoices("sell", clickable);
	if (derived.sell.length === 0 && actions.includes("sell")) {
		derived.sell = nameChoices("sell", (snapshot?.pack ?? []).map((i) => i.displayName ?? i.name));
	}

	// Engine context wins per verb when present. Clickable rows
	// still contribute their disabled state/reason by exact
	// command: service/Skye context rows drop it (unaffordable
	// buyback, sold-out stock), and a greyed row must stay greyed
	// in the popup instead of becoming tappable.
	const clickableByCommand = new Map(
		clickable.map((item) => [item.command.trim().toLowerCase(), item]));
	if (context !== null) {
		for (const verb of Object.keys(derived) as ContextVerb[]) {
			const exact = context.choices?.[verb];
			if (exact !== undefined) {
				derived[verb] = exact.map((choice) => {
					const row = clickableByCommand.get(
						choice.command.trim().toLowerCase());
					return row?.disabled === true && choice.disabled !== true
						? { ...choice, disabled: true,
							disabledReason: row.disabledReason }
						: choice;
				});
				continue;
			}
			const names = context[CONTEXT_NAME_LISTS[verb]] as readonly string[] | undefined;
			if (names !== undefined) {
				derived[verb] = nameChoices(verb, names);
			}
		}
	}

	// A quest popup always offers the log itself, even if the
	// engine rows for this screen were only postings/turn-ins.
	if (derived.quest.length > 0 &&
		!derived.quest.some((c) => c.command.trim().toLowerCase() === "quests")) {
		derived.quest = [...derived.quest,
			{ label: "Quest log", command: "quests" }];
	}

	for (const verb of Object.keys(derived) as ContextVerb[]) {
		derived[verb] = dedupeChoices(derived[verb])
			.filter((choice) => !isUnlisted(choice.command));
	}
	return derived;
}

/**
 * Turn popup free text into a command: a full command passes
 * through, a bare target gets the verb (talk -> "talk to ...").
 */
export function popupFreeTextCommand(verb: ContextVerb, text: string): string {
	const trimmed = text.trim();
	if (trimmed === "") {
		return "";
	}
	const lower = trimmed.toLowerCase();
	if (lower === verb || lower.startsWith(`${verb} `)) {
		return trimmed;
	}
	if (verb === "talk") {
		return `talk to ${trimmed}`;
	}
	if (verb === "quest") {
		// Full quest commands pass through; a bare number/title is
		// a board posting to accept (the gate popup's main verb).
		if (/^(accept|turn ?in|abandon|quests?|journal)\b/i.test(trimmed)) {
			return trimmed;
		}
		return `accept ${trimmed}`;
	}
	return `${verb} ${trimmed}`;
}

function coreButton(
	id: string,
	label: string,
	enabled: boolean,
	extra: Partial<PlannedButton> = {},
): PlannedButton {
	return { id, label, enabled, ...extra };
}

/**
 * Plan every button for the current screen. Pure: same input, same
 * plan, so slot stability is unit-testable without a DOM.
 */
export function planActions(input: PlanInput): ActionPlan {
	const rawActions = input.actions.filter((a) => a.trim() !== "");
	const lower = rawActions.map((a) => a.trim().toLowerCase());
	const has = (command: string): boolean => lower.includes(command);
	const clickable = input.clickableItems ?? [];
	const scene = inferScene(rawActions, clickable, input.context);
	const choices = deriveChoices(input, scene);
	const snapshot = input.snapshot ?? null;

	// Direction pad + back (exact engine command strings preserved).
	const directions = {} as Record<DirectionName, DirectionSlot>;
	for (const direction of DIRECTIONS) {
		const index = rawActions.findIndex((a) => directionForAction(a) === direction);
		directions[direction] = {
			enabled: index !== -1,
			command: index === -1 ? direction : rawActions[index],
		};
	}
	const backIndex = rawActions.findIndex(isBackAction);
	const back: DirectionSlot = {
		enabled: backIndex !== -1,
		command: backIndex === -1 ? "back" : rawActions[backIndex],
	};

	// Top bar: inventory submits "equip" (its screen lists the pack);
	// save & quit submits the scene's exact save-and-leave command
	// (dungeon "quit" autosaves the run first).
	const inventoryValid =
		(has("inventory") || has("equip")) && input.inventoryPanelActive !== true;
	const saveQuitCommand = has("save and quit")
		? "save and quit"
		: scene === "dungeon" && has("save") && has("quit")
			? "quit"
			: null;

	// Core grid: fixed slots, disabled placeholders included.
	const examineValid =
		choices.examine.length > 0 &&
		(scene === "town" || scene === "dungeon" || has("examine") ||
			has("examine feature") || input.context?.choices?.examine !== undefined ||
			input.context?.examinables !== undefined);
	const talkValid = has("talk") || choices.talk.length > 0;
	const useValid =
		scene === "dungeon" || has("use") || choices.use.length > 0 && has("use <item>");
	const castValid =
		has("cast") ||
		((scene === "combat" || scene === "dungeon") && choices.cast.length > 0);
	const takeValid =
		has("take all") || has("take coins") || has("take") ||
		((scene === "town" || scene === "dungeon") && choices.take.length > 0);
	const giveValid = has("give coin") || has("give potion") || has("give") ||
		choices.give.length > 0 && (scene === "town" || scene === "dungeon");
	const fightCommand = has("attack") && scene === "combat"
		? "attack"
		: has("fight")
			? "fight"
			: null;
	const leaveCommand = has("leave") ? "leave" : has("run") ? "run" : null;

	const core: PlannedButton[] = [
		coreButton("look", "look", has("look around") || has("look"), {
			command: has("look around") ? "look around" : "look",
			title: "look around",
		}),
		coreButton("examine", "examine", examineValid, { popup: "examine" }),
		coreButton("search", "search", has("search"), { command: "search" }),
		choices.ask.length > 0
			? coreButton("talk", "talk", true, { popup: "ask" })
			: choices.talk.length > 1
				? coreButton("talk", "talk", talkValid, { popup: "talk" })
				: coreButton("talk", "talk", talkValid, {
				command: choices.talk.length === 1 && !has("talk")
					? choices.talk[0].command
					: "talk",
			}),
		coreButton("use", "use", useValid, { popup: "use" }),
		coreButton("cast", "cast", castValid, { popup: "cast" }),
		coreButton("take", "take", takeValid, { popup: "take" }),
		coreButton("give", "give", giveValid, { popup: "give" }),
		coreButton("fight", fightCommand ?? "fight", fightCommand !== null, {
			command: fightCommand ?? "fight",
		}),
		healButton(),
		coreButton("rest", "rest", has("rest"), { command: "rest" }),
		coreButton("leave", leaveCommand ?? "leave", leaveCommand !== null, {
			command: leaveCommand ?? "leave",
		}),
	];

	// Secondary strip: everything not owned by pad/top/core, in
	// canonical order. Commerce verbs become popup buttons when
	// clickable rows (or a bare verb) offer them.
	const consumed = new Set<string>([
		"look around", "look", "search", "talk", "use", "cast",
		"take", "take all", "take coins", "give", "give coin",
		"give potion", "fight", "attack", "heal", "rest", "leave", "run",
		"inventory", "equip", "character", "examine", "examine feature",
		// The top-bar quests button owns the quest popup/log; a
		// duplicate strip button would shift its neighbours.
		"quests",
		// Core talk already submits/pops up Skye when they are a
		// context choice; keep the strip copy only as a fallback.
		...(choices.talk.some(
			(c) => c.command.trim().toLowerCase() === "talk to skye")
			? ["talk to skye"] : []),
		// Lay on Hands lives in the combat heal popup, not the strip.
		...(scene === "combat" ? ["lay on hands"] : []),
		// Conversation topics/responses live in the ask popup.
		...choices.ask.map((choice) => choice.command.trim().toLowerCase()),
	]);
	if (saveQuitCommand !== null) {
		consumed.add("save and quit");
		if (scene === "dungeon") {
			consumed.add("save");
			consumed.add("quit");
		}
	}
	function healButton(): PlannedButton {
		// Combat: heal opens the healing popup (potions / Lay on
		// Hands / healing spells) in its stable core slot; with none
		// available it greys out with the reason as its title/aria.
		// Outside combat a bare engine "heal" (healer screen) keeps
		// its direct command.
		const healChoices = choices.heal;
		if (scene === "combat" || healChoices.length > 0) {
			const available = healChoices.some((c) => c.disabled !== true);
			const reason = healChoices.find(
				(c) => c.disabledReason?.startsWith("No potions"))?.disabledReason
				?? healChoices.find((c) => c.disabledReason)?.disabledReason
				?? "No potions, food, or healing magic available";
			return coreButton("heal", "heal", available, {
				popup: "heal",
				title: available ? "choose healing" : reason,
			});
		}
		return coreButton("heal", "heal", has("heal"), { command: "heal" });
	}

	const secondary: PlannedButton[] = [];
	const seenSecondary = new Set<string>();
	const pushSecondary = (button: PlannedButton): void => {
		const key = button.id.toLowerCase();
		if (!seenSecondary.has(key)) {
			seenSecondary.add(key);
			secondary.push(button);
		}
	};

	for (const verb of ["buy", "sell", "store", "retrieve"] as const) {
		if (choices[verb].length > 0 || has(verb)) {
			pushSecondary({
				id: verb, label: verb, popup: verb, enabled: true,
			});
		}
	}

	rawActions.forEach((action, index) => {
		const text = action.trim().toLowerCase();
		if (
			consumed.has(text) || isUnlisted(action) ||
			directionForAction(action) !== null || isBackAction(action) ||
			(text === "attack" && scene !== "combat") ||
			["buy", "sell", "store", "retrieve"].includes(text)
		) {
			return;
		}
		// Placeholder forms ("examine <thing>") are core popups, not
		// literal buttons.
		if (/^(examine|take|use|cast|walk) </.test(text)) {
			return;
		}
		pushSecondary({
			id: text,
			label: action.trim(),
			command: action,
			enabled: true,
			// Keep engine order among uncatalogued choices.
			title: undefined,
			...(secondaryRank(text) >= SECONDARY_ORDER.length
				? { id: `${text}\u0000${index}` }
				: {}),
		});
	});

	secondary.sort((a, b) => {
		const rankA = secondaryRank(a.command ?? a.id);
		const rankB = secondaryRank(b.command ?? b.id);
		if (rankA !== rankB) {
			return rankA - rankB;
		}
		return 0; // stable sort keeps engine order within a rank
	});
	for (const button of secondary) {
		button.id = button.id.split("\u0000")[0];
	}

	// Suppress the clickable row panel only when every row became a
	// popup choice (shop buy/sell, inn-room store/retrieve). Spell,
	// heal-amount, and gear rows keep their panel.
	const suppressClickablePanel =
		clickable.length > 0 &&
		clickable.every((item) =>
			/^(buy|sell|store|retrieve) /.test(item.command.trim().toLowerCase()));

	void snapshot;
	return {
		scene,
		directions,
		back,
		core,
		secondary,
		top: {
			quests: { enabled: choices.quest.length > 0 },
			inventory: { enabled: inventoryValid, command: "equip" },
			saveQuit: {
				enabled: saveQuitCommand !== null,
				command: saveQuitCommand ?? "save and quit",
			},
		},
		choices,
		suppressClickablePanel,
	};
}

/** Known NPC first names, for callers building talk context. */
export const KNOWN_TALK_NAMES: readonly string[] = KNOWN_NPCS;

/** Main-menu/title chrome (export/import, sync text) vs in-game. */
export type ScreenMode = "title" | "game";

/**
 * Sticky screen mode for toolbar chrome: export/import buttons and
 * the sync status text show only at the main menu/title. Any other
 * non-empty action list (creation, load list, settings, town,
 * dungeon, combat, submenus) is "in game" and hides them; an empty
 * list keeps the previous mode so transitions/pauses don't flash
 * the chrome back on. A character snapshot also means in game.
 */
export function screenModeFor(
	actions: readonly string[],
	hasSnapshot: boolean,
	previous: ScreenMode,
): ScreenMode {
	const set = new Set(actions.map((a) => a.trim().toLowerCase()));
	if ((set.has("new") && set.has("load"))
		|| (set.has("continue") && set.has("multiplayer"))) {
		return "title";
	}
	if (hasSnapshot || set.size > 0) {
		return "game";
	}
	return previous;
}
