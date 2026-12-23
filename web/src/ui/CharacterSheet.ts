import type {
	CharacterSnapshot,
	ItemSnapshot,
} from "../game/CharacterSnapshot.js";

/**
 * Paper character sheet + inventory cut-out panel (web only).
 *
 * Pure helpers (isSheetCommand, collapseActions, sheetSlots,
 * formatModifier) are exported for tests; the DOM builders render a
 * CharacterSnapshot as a hand-drawn paper sheet in Erika's
 * handwriting font (see the @font-face in rpg.css and the font note
 * in web/README.md). TerminalIO owns when these appear: the modal
 * overlay, the persistent Sheet button, typed character/sheet/class
 * interception, and swapping the map panel for the inventory paper
 * panel on the equip screen.
 *
 * Glyph note: ErikasHandwriting has digits, Latin letters and common
 * punctuation, but no ♥ ★ ⚔-style symbols. Symbols therefore render
 * in .sheet-symbol spans with a non-handwriting fallback stack, and
 * the figure's sword/shield are drawn SVG, never font glyphs.
 */

/** Typed commands that open the sheet modal instead of printing. */
const SHEET_COMMANDS: ReadonlySet<string> = new Set([
	"character",
	"sheet",
	"class",
	"stats",
	"status",
]);

/**
 * True when a typed line is exactly a sheet command (the existing
 * character/stats/status/sheet aliases, plus "class"). TerminalIO
 * intercepts these only while a character snapshot exists, so
 * creation/title prompts (where "class" etc. may be answers) and
 * the Java app's printed sheet are untouched.
 */
export function isSheetCommand(text: string): boolean {
	return SHEET_COMMANDS.has(text.trim().toLowerCase());
}

/** One action button: what it says, and the command it submits. */
export interface ActionButton {
	label: string;
	command: string;
}

/**
 * Collapse a scene's action buttons for the web shell: the separate
 * "inventory" and "equip" buttons become one "inventory / equip"
 * button (it submits "equip", whose screen lists the pack in the
 * terminal with equip/unequip rows below), and the "character"
 * button goes away because the persistent Sheet button + modal
 * replace it.
 *
 * Only scene action sets are touched -- recognized by their
 * companions ("save and quit" in town/inn, help+save+quit in the
 * dungeon) -- so a save list containing characters literally named
 * "Inventory" or "Character" keeps its buttons. Typed commands are
 * unaffected either way.
 */
export function collapseActions(actions: string[]): ActionButton[] {
	const isScene =
		actions.includes("save and quit") ||
		(actions.includes("help") &&
			actions.includes("save") &&
			actions.includes("quit"));
	if (!isScene) {
		return actions.map((action) => ({ label: action, command: action }));
	}
	const buttons: ActionButton[] = [];
	let combinedPlaced = false;
	for (const action of actions) {
		if (action === "character") {
			continue;
		}
		if (action === "inventory" || action === "equip") {
			if (!combinedPlaced) {
				buttons.push({ label: "inventory / equip", command: "equip" });
				combinedPlaced = true;
			}
			continue;
		}
		buttons.push({ label: action, command: action });
	}
	return buttons;
}

/** Armor slots in head-to-toe sheet order (Armor.ArmorSlot values). */
export const ARMOR_SLOT_ORDER: readonly string[] = [
	"HEAD",
	"SHOULDERS",
	"CHEST",
	"ARMS",
	"WRISTS",
	"HANDS",
	"LEGS",
	"FEET",
];

const SLOT_LABELS: Readonly<Record<string, string>> = {
	HEAD: "Head",
	SHOULDERS: "Shoulders",
	CHEST: "Chest",
	ARMS: "Arms",
	WRISTS: "Wrists",
	HANDS: "Hands",
	LEGS: "Legs",
	FEET: "Feet",
	MAIN_HAND: "Main hand",
	OFF_HAND: "Off hand",
};

/** One equipment slot on the sheet; item null = empty. */
export interface SheetSlot {
	key: string;
	label: string;
	item: ItemSnapshot | null;
}

/**
 * Every equipment slot in display order: armor head-to-toe, then
 * main/off hand. Empty slots stay in the list (the sheet shows the
 * whole paper doll, not just what's worn).
 */
export function sheetSlots(snapshot: CharacterSnapshot): SheetSlot[] {
	const bySlot = new Map<string, ItemSnapshot>();
	for (const item of snapshot.equipped.armor) {
		if (item.slot !== null) {
			bySlot.set(item.slot, item);
		}
	}
	const slots: SheetSlot[] = ARMOR_SLOT_ORDER.map((key) => ({
		key,
		label: SLOT_LABELS[key] ?? key,
		item: bySlot.get(key) ?? null,
	}));
	slots.push({
		key: "MAIN_HAND",
		label: SLOT_LABELS.MAIN_HAND,
		item: snapshot.equipped.mainHand,
	});
	slots.push({
		key: "OFF_HAND",
		label: SLOT_LABELS.OFF_HAND,
		item: snapshot.equipped.offHand,
	});
	return slots;
}

/** Ability modifier as signed text: "+2", "+0", "-1". */
export function formatModifier(modifier: number): string {
	return modifier >= 0 ? `+${modifier}` : `${modifier}`;
}

/** Which drawn gear the paper figure wears (from equipped items). */
export interface FigureGear {
	sword: boolean;
	shield: boolean;
	helm: boolean;
	chest: boolean;
	boots: boolean;
}

export function figureGear(snapshot: CharacterSnapshot): FigureGear {
	const worn = new Set(
		snapshot.equipped.armor
			.map((item) => item.slot)
			.filter((slot): slot is string => slot !== null),
	);
	return {
		sword: snapshot.equipped.mainHand?.kind === "weapon",
		shield: snapshot.equipped.offHand?.kind === "shield",
		helm: worn.has("HEAD"),
		chest: worn.has("CHEST"),
		boots: worn.has("FEET"),
	};
}

// -- DOM builders -------------------------------------------------------

function el(
	tag: string,
	className: string,
	text?: string,
): HTMLElement {
	const node = document.createElement(tag);
	node.className = className;
	if (text !== undefined) {
		node.textContent = text;
	}
	return node;
}

/** A symbol in the fallback font (handwriting has no ♥/★ glyphs). */
function symbol(char: string): HTMLElement {
	const span = el("span", "sheet-symbol", char);
	span.setAttribute("aria-hidden", "true");
	return span;
}

function tape(): HTMLElement {
	const node = el("div", "paper-tape");
	node.setAttribute("aria-hidden", "true");
	return node;
}

/**
 * The paper cut-out figure: a hand-drawn-stroke SVG person inside a
 * dashed "cut here" outline, with sword/shield/helm/chest/boots
 * drawn when those slots are filled. Static markup only -- no
 * snapshot text is interpolated into it.
 */
export function buildFigure(snapshot: CharacterSnapshot): HTMLElement {
	const gear = figureGear(snapshot);
	const wrap = el("div", "sheet-figure");
	wrap.setAttribute("aria-hidden", "true");
	wrap.innerHTML = `
<svg viewBox="0 0 160 220" role="img" aria-label="">
	<path class="cut-line" d="M18 14 C60 6 104 8 142 13 C148 70 147 150 141 206 C100 213 58 212 19 207 C12 145 13 72 18 14 Z"/>
	<circle class="fig-skin" cx="80" cy="42" r="17"/>
	<path class="fig-hair" d="M63 40 C62 24 74 18 81 19 C94 20 99 29 97 42 C92 33 86 30 79 31 C71 32 66 35 63 40 Z"/>
	${gear.helm ? '<path class="fig-gear" d="M61 38 C63 22 74 15 80 15 C89 15 98 23 99 38 L92 34 C86 30 74 30 68 34 Z"/>' : ""}
	<circle class="fig-eye" cx="74" cy="43" r="1.6"/>
	<circle class="fig-eye" cx="87" cy="43" r="1.6"/>
	<path class="fig-line" d="M75 52 C78 54 83 54 86 52"/>
	<path class="${gear.chest ? "fig-gear" : "fig-cloth"}" d="M64 62 C72 58 89 58 97 62 L100 108 C88 113 73 113 61 108 Z"/>
	<path class="fig-line" d="M80 62 L80 110"/>
	<path class="fig-line" d="M64 66 C52 76 44 90 40 104"/>
	<path class="fig-line" d="M97 66 C108 75 116 88 121 101"/>
	<circle class="fig-skin" cx="39" cy="107" r="5"/>
	<circle class="fig-skin" cx="122" cy="104" r="5"/>
	${gear.shield ? '<path class="fig-gear" d="M24 88 C32 84 44 84 51 88 L50 116 C44 126 36 131 37 131 C33 128 26 121 25 114 Z"/><path class="fig-line" d="M37 90 L37 126"/>' : ""}
	${gear.sword ? '<path class="fig-blade" d="M124 100 L142 58 L147 52 L146 66 L131 104 Z"/><path class="fig-line" d="M116 108 L130 98"/>' : ""}
	<path class="fig-cloth" d="M63 110 L60 152 L74 152 L79 122 L84 152 L99 152 L97 110 C86 114 74 114 63 110 Z"/>
	<path class="fig-line" d="M66 152 L65 182"/>
	<path class="fig-line" d="M93 152 L94 182"/>
	<path class="${gear.boots ? "fig-gear" : "fig-line"}" d="M56 184 C64 181 72 182 74 186 L74 191 L55 191 Z"/>
	<path class="${gear.boots ? "fig-gear" : "fig-line"}" d="M86 186 C88 182 97 181 104 184 L105 191 L86 191 Z"/>
</svg>`;
	return wrap;
}

function slotBox(slot: SheetSlot): HTMLElement {
	const box = el("div", `sheet-slot${slot.item === null ? " sheet-slot-empty" : ""}`);
	box.appendChild(el("div", "sheet-slot-label", slot.label));
	if (slot.item === null) {
		box.appendChild(el("div", "sheet-slot-item", "—"));
	} else {
		box.appendChild(el("div", "sheet-slot-item", slot.item.name));
		if (slot.item.detail !== "") {
			box.appendChild(el("div", "sheet-slot-detail", slot.item.detail));
		}
	}
	return box;
}

/** Figure with equipment slots arranged around it (two columns). */
function buildDoll(snapshot: CharacterSnapshot): HTMLElement {
	const doll = el("div", "sheet-doll");
	const slots = sheetSlots(snapshot);
	const left = el("div", "sheet-slots");
	const right = el("div", "sheet-slots");
	// Alternate down the sides so hands land near the figure's hands.
	slots.forEach((slot, index) => {
		(index % 2 === 0 ? left : right).appendChild(slotBox(slot));
	});
	doll.append(left, buildFigure(snapshot), right);
	return doll;
}

function vital(
	symbolChar: string | null,
	label: string,
	value: string,
): HTMLElement {
	const box = el("div", "sheet-vital");
	const head = el("div", "sheet-vital-label");
	if (symbolChar !== null) {
		head.appendChild(symbol(symbolChar));
	}
	head.appendChild(document.createTextNode(label));
	box.append(head, el("div", "sheet-vital-value", value));
	return box;
}

function buildVitals(snapshot: CharacterSnapshot): HTMLElement {
	const row = el("div", "sheet-vitals");
	row.append(
		vital("♥", "HP", `${snapshot.hp.current} / ${snapshot.hp.max}`),
		vital("★", "MP", `${snapshot.mp.current} / ${snapshot.mp.max}`),
		vital(null, "AC", `${snapshot.armorClass}`),
		vital(
			null,
			"XP",
			`${snapshot.experience} / ${snapshot.experienceForNextLevel}`,
		),
		vital(null, "Prof.", formatModifier(snapshot.proficiencyBonus)),
	);
	return row;
}

function identityLine(snapshot: CharacterSnapshot): string {
	const bits: string[] = [];
	if (snapshot.race !== null) bits.push(snapshot.race);
	if (snapshot.classTitle !== "") bits.push(snapshot.classTitle);
	bits.push(`Level ${snapshot.level}`);
	return bits.join(" · ");
}

function detailLine(snapshot: CharacterSnapshot): string {
	const bits: string[] = [];
	if (snapshot.alignment !== null) bits.push(snapshot.alignment);
	if (snapshot.god !== null && snapshot.god !== "None") {
		bits.push(`follows ${snapshot.god}`);
	}
	if (snapshot.age !== null) bits.push(`age ${snapshot.age}`);
	if (snapshot.height !== null) bits.push(snapshot.height);
	if (snapshot.weight !== null) bits.push(roundWeight(snapshot.weight));
	if (snapshot.gender !== "") bits.push(snapshot.gender);
	if (snapshot.languages.length > 0) {
		bits.push(`speaks ${snapshot.languages.join(", ")}`);
	}
	return bits.join(" · ");
}

/** "138.84 lb" -> "139 lb" for the paper sheet (typed sheet keeps
 * the precise figure). Non-numeric weights pass through. */
function roundWeight(weight: string): string {
	const match = /^(\d+(?:\.\d+)?)\s+(lb|kg)$/.exec(weight.trim());
	return match === null
		? weight
		: `${Math.round(Number(match[1]))} ${match[2]}`;
}

function section(title: string): HTMLElement {
	const node = el("section", "sheet-section");
	node.appendChild(el("h3", "sheet-section-title", title));
	return node;
}

function textLine(text: string, className = "sheet-line"): HTMLElement {
	return el("p", className, text);
}

/**
 * The full paper character sheet for the modal. One paper box:
 * identity, vitals, paper doll with slots, abilities, purse/pack,
 * spells & abilities, class notes, records.
 */
export function buildSheetPaper(snapshot: CharacterSnapshot): HTMLElement {
	const paper = el("div", "paper sheet-paper");
	paper.appendChild(tape());

	const header = el("div", "sheet-header");
	header.appendChild(el("h2", "sheet-name", snapshot.name));
	header.appendChild(el("div", "sheet-identity", identityLine(snapshot)));
	const details = detailLine(snapshot);
	if (details !== "") {
		header.appendChild(el("div", "sheet-details", details));
	}
	paper.appendChild(header);
	paper.appendChild(buildVitals(snapshot));
	paper.appendChild(buildDoll(snapshot));

	const abilities = section("Ability scores");
	const grid = el("div", "sheet-abilities");
	for (const stat of snapshot.stats) {
		const box = el("div", "sheet-ability");
		box.append(
			el("div", "sheet-ability-label", stat.short),
			el("div", "sheet-ability-score", `${stat.score}`),
			el("div", "sheet-ability-mod", formatModifier(stat.modifier)),
		);
		box.setAttribute(
			"aria-label",
			`${stat.label} ${stat.score}, modifier ${formatModifier(stat.modifier)}`,
		);
		grid.appendChild(box);
	}
	abilities.appendChild(grid);
	paper.appendChild(abilities);

	const purse = section("Purse & pack");
	purse.appendChild(textLine(`Coins: ${snapshot.coins.description}`));
	purse.appendChild(
		textLine(`Carrying: ${snapshot.carryingWeight} total`),
	);
	purse.appendChild(
		textLine(
			snapshot.pack.length === 0
				? "Pack: empty"
				: `Pack: ${snapshot.pack.map((item) => item.name).join(", ")}`,
		),
	);
	paper.appendChild(purse);

	const spells = section("Spells & abilities");
	let wroteSpells = false;
	if (snapshot.isCaster) {
		const slots = snapshot.spellSlots
			.filter((slot) => slot.max > 0)
			.map((slot) => `level ${slot.level}: ${slot.remaining}/${slot.max}`)
			.join(", ");
		if (slots !== "") {
			spells.appendChild(textLine(`Spell slots — ${slots}`));
			wroteSpells = true;
		}
		if (snapshot.spellAttackBonus !== null && snapshot.spellSaveDc !== null) {
			spells.appendChild(
				textLine(
					`Spell attack ${formatModifier(snapshot.spellAttackBonus)} · save DC ${snapshot.spellSaveDc}`,
				),
			);
			wroteSpells = true;
		}
	}
	for (const spell of snapshot.knownSpells) {
		const kind = spell.level === 0 ? "cantrip" : `level ${spell.level}`;
		const dice = spell.dice !== "" ? ` (${spell.dice})` : "";
		spells.appendChild(
			textLine(`${spell.name} — ${kind}${dice}: ${spell.description}`),
		);
		wroteSpells = true;
	}
	if (snapshot.paladinText !== "") {
		spells.appendChild(textLine(snapshot.paladinText));
		wroteSpells = true;
	} else if (snapshot.featureUses !== null) {
		spells.appendChild(
			textLine(
				`Feature uses: ${snapshot.featureUses.remaining}/${snapshot.featureUses.max}`,
			),
		);
		wroteSpells = true;
	}
	if (snapshot.abilities.firstAid > 0) {
		spells.appendChild(
			textLine(`First aid: ${snapshot.abilities.firstAid}`),
		);
		wroteSpells = true;
	}
	for (const trait of snapshot.traits) {
		spells.appendChild(textLine(`${trait.name}: ${trait.description}`));
		wroteSpells = true;
	}
	if (!wroteSpells) {
		spells.appendChild(textLine("Nothing yet — just determination."));
	}
	paper.appendChild(spells);

	if (snapshot.classInfo !== "" || snapshot.classDescription !== "") {
		const classNotes = section(
			snapshot.className !== "" ? `Class notes — ${snapshot.className}` : "Class notes",
		);
		if (snapshot.classDescription !== "") {
			classNotes.appendChild(textLine(snapshot.classDescription));
		}
		if (snapshot.classInfo !== "") {
			classNotes.appendChild(textLine(snapshot.classInfo));
		}
		paper.appendChild(classNotes);
	}

	const records = el(
		"div",
		"sheet-records",
		`Deepest floor ${snapshot.deepestFloor} · bosses beaten ${snapshot.bossesBeaten} · battles ${snapshot.battles}`,
	);
	paper.appendChild(records);
	return paper;
}

/**
 * Compact paper cut-out panel shown instead of the map on the
 * inventory/equip screen: who, current HP/MP/AC/XP, the figure,
 * equipped slots, purse. Refreshes from each snapshot push, so
 * equipping updates AC/gear in place.
 */
export function buildInventoryPaper(
	snapshot: CharacterSnapshot,
): HTMLElement {
	const paper = el("div", "paper inventory-paper");
	paper.appendChild(tape());
	paper.appendChild(el("div", "inventory-name", snapshot.name));
	paper.appendChild(el("div", "inventory-identity", identityLine(snapshot)));
	paper.appendChild(buildVitals(snapshot));
	paper.appendChild(buildFigure(snapshot));

	const slots = el("div", "inventory-slots");
	for (const slot of sheetSlots(snapshot)) {
		const row = el(
			"div",
			`inventory-slot${slot.item === null ? " sheet-slot-empty" : ""}`,
		);
		row.append(
			el("span", "inventory-slot-label", `${slot.label}:`),
			el(
				"span",
				"inventory-slot-item",
				slot.item === null ? "—" : slot.item.name,
			),
		);
		slots.appendChild(row);
	}
	paper.appendChild(slots);
	paper.appendChild(
		el("div", "inventory-purse", `Coins: ${snapshot.coins.description}`),
	);
	paper.appendChild(
		el("div", "inventory-purse", `Carrying: ${snapshot.carryingWeight}`),
	);
	return paper;
}
