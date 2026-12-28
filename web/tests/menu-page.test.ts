import assert from "node:assert";
import test from "node:test";

import {
	confirmMenuPage,
	manageSavesMenuPage,
	pickMenuPage,
	settingsMenuPage,
	type SettingsSnapshot,
} from "../src/ui/MenuPage.js";
import { initialNarratorMessage } from "../src/game/narrator/Narrator.js";

function settings(over: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
	return {
		speedName: "normal", typeSpeed: 20, measurements: "imperial",
		color: true, dynamicText: true, showMap: true, aiNarrator: true,
		dicePopup: false, diceColor: "pink",
		diceColors: ["pink", "blue"], standalone: true, ...over,
	};
}

test("settings page: current values selected, classic commands", () => {
	const page = settingsMenuPage(settings());
	assert.equal(page.title, "Settings");
	assert.equal(page.escapeCommand, "back");
	const all = page.sections.flatMap((s) => s.buttons);
	const selected = all.filter((b) => b.selected).map((b) => b.command);
	assert.deepEqual(selected, [
		"speed normal", "units imperial", "dynamic on", "color on",
		"map on", "narrator on", "dice off", "dice color pink",
	]);
	assert.equal(page.footerButtons?.[0].command, "back");
});

test("settings page: standalone narrator never mentions download", () => {
	const standalone = settingsMenuPage(settings({ standalone: true }));
	const text = JSON.stringify(standalone);
	assert.match(text, /Bundled local model; nothing to download/);
	assert.doesNotMatch(text, /downloads ~1\.8 GB/);
	const web = settingsMenuPage(settings({ standalone: false }));
	assert.match(JSON.stringify(web), /downloads ~1\.8 GB/);
});

test("manage saves page: summary, disabled empties, notice", () => {
	const page = manageSavesMenuPage({
		characters: ["Erika"], runs: [], townExists: true,
		npcRegistryCount: 0, notice: "Erika deleted.",
	});
	assert.equal(page.notice, "Erika deleted.");
	assert.match(page.info?.[0] ?? "", /Characters: Erika/);
	const buttons = page.sections[0].buttons;
	assert.deepEqual(buttons.map((b) => [b.command, b.disabled ?? false]), [
		["delete character", false],
		["clear dungeon", true],
		["reset town", false],
		["clear npc registry", true],
	]);
});

test("pick and confirm pages: cancel escapes, danger explicit", () => {
	const pick = pickMenuPage("Delete Which Character?", ["Erika", "Rose"]);
	assert.deepEqual(pick.sections[0].buttons.map((b) => b.command),
		["Erika", "Rose"]);
	assert.equal(pick.escapeCommand, "cancel");
	const confirm = confirmMenuPage("Delete Erika?", "WARNING: ...",
		"Permanently Delete Erika", "confirm delete");
	assert.equal(confirm.sections[0].buttons[0].danger, true);
	assert.equal(confirm.sections[0].buttons[0].command, "confirm delete");
	assert.equal(confirm.footerButtons?.[0].command, "cancel");
});

test("narrator initial message: native bundled, web download", () => {
	assert.equal(initialNarratorMessage(true),
		"bundled local model, not loaded yet");
	assert.equal(initialNarratorMessage(false), "not downloaded yet");
});
