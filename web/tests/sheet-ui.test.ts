import assert from "node:assert";
import { describe, test } from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { characterSnapshot } from "../src/game/CharacterSnapshot.js";
import { Character } from "../src/game/character/Character.js";
import { Items } from "../src/game/items/Items.js";
import { Rng } from "../src/util/Rng.js";
import { Settings } from "../src/util/Settings.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import {
	collapseActions,
	figureGear,
	formatModifier,
	isSheetCommand,
	sheetSlots,
} from "../src/ui/CharacterSheet.js";
import { figureSvg, figureVariant } from "../src/ui/FigureArt.js";

/**
 * Paper sheet / combined inventory-equip button (web only): the
 * pure UI logic TerminalIO renders with, plus the engine hooks
 * (setInventoryPanel around the equip screens, bare "equip" in the
 * dungeon) that drive the map-panel swap.
 */

describe("isSheetCommand", () => {
	test("character/sheet/class and existing aliases open the modal", () => {
		for (const command of ["character", "sheet", "class", "stats", "status"]) {
			assert.equal(isSheetCommand(command), true, command);
			assert.equal(isSheetCommand(`  ${command.toUpperCase()} `), true, command);
		}
	});

	test("other commands still go to the engine", () => {
		for (const command of ["inventory", "equip", "equip dagger", "talk",
			"sheet music", "classy", "", "character sheet"]) {
			assert.equal(isSheetCommand(command), false, command);
		}
	});
});

describe("collapseActions", () => {
	test("town: inventory+equip merge, character button drops", () => {
		const buttons = collapseActions([
			"north", "talk", "equip", "inventory", "character", "save and quit",
		]);
		assert.deepEqual(buttons, [
			{ label: "north", command: "north" },
			{ label: "talk", command: "talk" },
			{ label: "inventory / equip", command: "equip" },
			{ label: "save and quit", command: "save and quit" },
		]);
	});

	test("inn room: same merge in place", () => {
		const buttons = collapseActions([
			"back", "look around", "inventory", "equip", "rest", "save and quit",
		]);
		assert.deepEqual(
			buttons.map((b) => b.label),
			["back", "look around", "inventory / equip", "rest", "save and quit"],
		);
		assert.equal(buttons[2].command, "equip");
	});

	test("dungeon: lone inventory becomes the combined button", () => {
		const buttons = collapseActions([
			"north", "look around", "inventory", "character", "help", "save", "quit",
		]);
		assert.deepEqual(
			buttons.map((b) => b.label),
			["north", "look around", "inventory / equip", "help", "save", "quit"],
		);
		assert.equal(buttons[2].command, "equip");
	});

	test("save lists are untouched, even with odd character names", () => {
		const saves = ["Inventory", "Character", "Equip", "back"];
		assert.deepEqual(
			collapseActions(saves),
			saves.map((label) => ({ label, command: label })),
		);
		assert.deepEqual(collapseActions(["yes", "no"]), [
			{ label: "yes", command: "yes" },
			{ label: "no", command: "no" },
		]);
	});
});

describe("sheet model", () => {
	test("slots are head-to-toe plus hands, empties kept", () => {
		Rng.seed(7);
		const character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Snap");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		character.inventory.main_hand = Items.LONGSWORD.copy();
		character.inventory.off_hand = Items.WOODEN_BUCKLER.copy();
		character.inventory.armor = [Items.LEATHER_BREASTPLATE.copy()];

		const snapshot = characterSnapshot(character);
		const slots = sheetSlots(snapshot);
		assert.deepEqual(
			slots.map((s) => s.key),
			["HEAD", "SHOULDERS", "CHEST", "ARMS", "WRISTS", "HANDS",
				"LEGS", "FEET", "MAIN_HAND", "OFF_HAND"],
		);
		assert.equal(slots.find((s) => s.key === "CHEST")?.item?.name,
			"Leather Breastplate");
		assert.equal(slots.find((s) => s.key === "HEAD")?.item, null);
		assert.equal(slots.find((s) => s.key === "MAIN_HAND")?.item?.name,
			"Longsword");
		assert.deepEqual(figureGear(snapshot), {
			sword: true, shield: true, helm: false, chest: true, boots: false,
		});
	});

	test("formatModifier signs", () => {
		assert.equal(formatModifier(2), "+2");
		assert.equal(formatModifier(0), "+0");
		assert.equal(formatModifier(-1), "-1");
	});
});

class FakeIO {
	public lines: string[] = [];
	public inventoryPanel: boolean[] = [];
	public clickableTitles: string[] = [];
	private inputs: string[];

	public constructor(inputs: string[]) {
		this.inputs = [...inputs];
	}

	public async print(message: string): Promise<void> {
		this.lines.push(message);
	}

	public async readLine(): Promise<string | null> {
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}

	public clearScreen(): void {
		this.lines.push("[clear]");
	}

	public setTitle(_title: string): void {}

	public interactive(): boolean {
		return true;
	}

	public discardQueuedInput(): void {}

	public setInventoryPanel(active: boolean): void {
		this.inventoryPanel.push(active);
	}

	public setClickableItems(title: string, items: unknown): void {
		if (items !== null) {
			this.clickableTitles.push(title);
		}
	}

	public transcript(): string {
		return this.lines.join("\n");
	}
}

const CREATE = ["new", "female", "SheetTest", "Human", "30", "Common",
	"Cleric", "4", "", "", "", "yes"];

async function run(inputs: string[]): Promise<FakeIO> {
	Storage.current = new MemorySaveStorage();
	Settings.showMap = true;
	const io = new FakeIO(inputs);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	return io;
}

test("equip screens bracket the inventory panel hook (town + dungeon)", async () => {
	const io = await run([
		"", // welcome pause
		...CREATE,
		"", // intro pause before town
		"equip", "back", "", // town equip screen, then scene pause
		"enter dungeon", "", // descent pause
		"equip", "back", "", // dungeon bare equip screen, scene pause
		"quit", "", // camp farewell pause
		"quit",
	]);
	// Panel on for each equip screen, off again on leaving it.
	assert.deepEqual(io.inventoryPanel, [true, false, true, false]);
	// Both screens offered equip/unequip rows and listed the pack.
	assert.deepEqual(io.clickableTitles, [
		"Your gear -- equip / unequip",
		"Your gear -- equip / unequip",
	]);
	assert.match(io.transcript(), /Pack:/);
});

test("typed inventory/equip <item> behavior is unchanged", async () => {
	const io = await run([
		"",
		...CREATE,
		"",
		"inventory", "", // lists, no panel
		"equip nothinghere", "", // direct equip attempt, no screen
		"save and quit", "",
		"quit",
	]);
	assert.deepEqual(io.inventoryPanel, []);
	assert.match(io.transcript(), /Purse:/);
});

describe("figure variants", () => {
	function snap(gender: string, race: string, cls: string) {
		Rng.seed(11);
		const character = new Character();
		character.ChooseGender(gender);
		character.ChooseName("Fig");
		character.ChooseRace(race);
		character.ChooseClass(cls);
		character.GenerateStats();
		return characterSnapshot(character);
	}

	test("gender maps to hairstyle", () => {
		assert.equal(figureVariant(snap("female", "Human", "Fighter")).hair, "long");
		assert.equal(figureVariant(snap("male", "Human", "Fighter")).hair, "short");
		assert.equal(figureVariant(snap("non-binary", "Human", "Fighter")).hair, "mid");
		const blank = snap("female", "Human", "Fighter");
		blank.gender = "";
		assert.equal(figureVariant(blank).hair, "mid");
	});

	test("gender maps to subtle silhouette; composes with race build", () => {
		const f = figureVariant(snap("female", "Human", "Fighter"));
		const m = figureVariant(snap("male", "Human", "Fighter"));
		const n = figureVariant(snap("non-binary", "Human", "Fighter"));
		assert.equal(f.silhouette, "female");
		assert.equal(m.silhouette, "male");
		assert.equal(n.silhouette, "neutral");
		// Female: narrower shoulders, defined waist, wider hips.
		assert.ok(f.dims.shoulder < n.dims.shoulder);
		assert.ok(n.dims.shoulder < m.dims.shoulder);
		assert.ok(f.dims.waist < n.dims.waist);
		assert.ok(n.dims.waist < m.dims.waist);
		assert.ok(f.dims.hip > m.dims.hip);
		assert.ok(f.dims.hip - f.dims.waist > m.dims.hip - m.dims.waist);
		const blank = snap("female", "Human", "Fighter");
		blank.gender = "";
		assert.equal(figureVariant(blank).silhouette, "neutral");
		// Race build scaling still applies on top of silhouette.
		const dwarfF = figureVariant(snap("female", "Dwarf", "Fighter"));
		assert.equal(dwarfF.build, "broad");
		assert.equal(dwarfF.silhouette, "female");
		assert.ok(figureSvg(snap("female", "Dwarf", "Fighter"))
			.includes("scale(1.1 0.95)"));
		const halflingF = figureVariant(snap("female", "Halfling", "Rogue"));
		assert.equal(halflingF.build, "small");
		assert.equal(halflingF.silhouette, "female");
		assert.ok(figureSvg(snap("female", "Halfling", "Rogue"))
			.includes("scale(0.84)"));
		// Same hair forced equal, silhouette alone changes the drawing.
		const a = snap("female", "Dragonborn", "Paladin");
		const b = snap("male", "Dragonborn", "Paladin");
		assert.notEqual(figureSvg(a), figureSvg(b));
	});

	test("every race and class is recognized; builds scale", () => {
		for (const race of ["Dragonborn", "Dwarf", "Elf", "Gnome", "Half-Elf",
			"Halfling", "Half-Orc", "Human", "Tiefling"]) {
			assert.equal(figureVariant(snap("female", race, "Wizard")).race,
				race.toLowerCase(), race);
		}
		for (const cls of ["Barbarian", "Bard", "Cleric", "Druid", "Fighter",
			"Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"]) {
			assert.equal(figureVariant(snap("male", "Human", cls)).className,
				cls.toLowerCase(), cls);
		}
		assert.equal(figureVariant(snap("female", "Halfling", "Rogue")).build, "small");
		assert.equal(figureVariant(snap("male", "Dwarf", "Fighter")).build, "broad");
		assert.equal(figureVariant(snap("male", "Human", "Fighter")).build, "normal");
	});

	test("svg differs by gender, class, and race; no name interpolated", () => {
		const base = figureSvg(snap("female", "Elf", "Wizard"));
		assert.notEqual(base, figureSvg(snap("male", "Elf", "Wizard")));
		assert.notEqual(base, figureSvg(snap("female", "Elf", "Paladin")));
		assert.notEqual(base, figureSvg(snap("female", "Tiefling", "Wizard")));
		assert.ok(!base.includes("Fig"));
		assert.ok(base.includes("cut-line"));
	});

	test("weapon type follows equipped main hand", () => {
		const character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Fig");
		character.ChooseRace("Human");
		character.ChooseClass("Ranger");
		character.GenerateStats();
		character.inventory.main_hand = Items.DAGGER.copy();
		const variant = figureVariant(characterSnapshot(character));
		assert.ok(["dagger"].includes(variant.weapon));
	});
});
