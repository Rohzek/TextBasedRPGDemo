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
