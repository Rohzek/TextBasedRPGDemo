import assert from "node:assert";
import test from "node:test";

import {
	MENU_BACKGROUNDS,
	mainMenuButtons,
	mainMenuHeading,
	pickMenuBackground,
} from "../src/ui/MainMenu.js";
import type { MainMenuState } from "../src/util/GameIO.js";

function state(over: Partial<MainMenuState> = {}): MainMenuState {
	return {
		version: "0.9.0-alpha",
		savedCharacters: [],
		narratorStatus: null,
		standalone: false,
		townFeatureUpdate: false,
		...over,
	};
}

test("backdrop pick covers all three paintings, clamped", () => {
	assert.equal(MENU_BACKGROUNDS.length, 3);
	assert.equal(pickMenuBackground(() => 0).id, "hill");
	assert.equal(pickMenuBackground(() => 0.5).id, "street");
	assert.equal(pickMenuBackground(() => 0.99).id, "valley");
	assert.equal(pickMenuBackground(() => 1).id, "valley");
	assert.equal(pickMenuBackground(() => -1).id, "hill");
	for (const bg of MENU_BACKGROUNDS) {
		assert.match(bg.className, /^menu-bg-/);
	}
});

test("main view: Continue disabled with no saves, shape stable", () => {
	const buttons = mainMenuButtons(state(), "main");
	assert.deepEqual(buttons.map((b) => b.label),
		["Continue", "New Character", "Multiplayer", "Settings",
			"Manage Saves", "Quit"]);
	assert.equal(buttons[0].disabled, true);
	assert.equal(buttons[0].command, null);
	assert.equal(buttons[1].command, "new");
	assert.equal(buttons[2].view, "multiplayer");
	assert.equal(buttons[3].command, "settings");
});

test("Continue with one save loads them directly by name", () => {
	const buttons = mainMenuButtons(
		state({ savedCharacters: ["Erika"] }), "main");
	assert.equal(buttons[0].command, "Erika");
	assert.equal(buttons[0].detail, "Erika");
	assert.equal(buttons[0].disabled, undefined);
});

test("Continue with several saves opens the picker view", () => {
	const s = state({ savedCharacters: ["Erika", "Rose"] });
	const main = mainMenuButtons(s, "main");
	assert.equal(main[0].view, "continue");
	assert.equal(main[0].command, null);
	const picker = mainMenuButtons(s, "continue");
	assert.deepEqual(picker.map((b) => b.label), ["Erika", "Rose", "Back"]);
	assert.deepEqual(picker.map((b) => b.command), ["Erika", "Rose", null]);
	assert.equal(picker[2].view, "main");
	assert.equal(mainMenuHeading("continue"), "Continue as...");
});

test("multiplayer view submits the classic party commands", () => {
	const buttons = mainMenuButtons(state(), "multiplayer");
	assert.deepEqual(buttons.map((b) => b.command),
		["host party", "join party", null]);
	assert.equal(buttons[2].view, "main");
});

test("standalone menu has no quit; town update appears when waiting", () => {
	const buttons = mainMenuButtons(
		state({ standalone: true, townFeatureUpdate: true }), "main");
	const labels = buttons.map((b) => b.label);
	assert.ok(!labels.includes("Quit"));
	assert.ok(labels.includes("Update Town Features"));
	assert.equal(
		buttons.find((b) => b.label === "Update Town Features")?.command,
		"update town features");
});
