import type { MenuPageButton, MenuPageState } from "../util/GameIO.js";

/**
 * Pure models for the clean graphical sub-menu pages (Settings,
 * Manage Saves) that share the main menu's Velior backdrop.
 * Buttons submit the exact typed commands the text screens
 * always accepted, so typed input keeps working everywhere and
 * the engine loops do not fork. TerminalIO renders these.
 */

export interface SettingsSnapshot {
	speedName: string;
	typeSpeed: number;
	measurements: string;
	color: boolean;
	dynamicText: boolean;
	showMap: boolean;
	aiNarrator: boolean;
	dicePopup: boolean;
	diceColor: string;
	diceColors: readonly string[];
	standalone: boolean;
}

function choice(label: string, command: string, selected: boolean,
		detail?: string): MenuPageButton {
	return { label, command, selected, detail };
}

function onOff(commandBase: string, on: boolean): MenuPageButton[] {
	return [
		choice("On", commandBase + " on", on),
		choice("Off", commandBase + " off", !on),
	];
}

export function settingsMenuPage(s: SettingsSnapshot): MenuPageState {
	const narratorDetail = s.standalone
		? "Bundled local model; nothing to download. "
			+ "Mistakes can happen, authored text is fallback."
		: "Experimental; downloads ~1.8 GB once, runs locally. "
			+ "Mistakes can happen, authored text is fallback.";
	return {
		title: "Settings",
		escapeCommand: "back",
		sections: [
			{ heading: "Text speed", detail: s.speedName + " ("
					+ s.typeSpeed + " ms per character)",
				buttons: ["instant", "fast", "normal", "slow"].map((name) =>
					choice(name[0].toUpperCase() + name.slice(1),
						"speed " + name, s.speedName === name)) },
			{ heading: "Units", detail: "Height/weight display only",
				buttons: [
					choice("Imperial", "units imperial",
						s.measurements === "imperial"),
					choice("Metric", "units metric",
						s.measurements === "metric"),
				] },
			{ heading: "Dynamic text",
				detail: "Known places describe faster",
				buttons: onOff("dynamic", s.dynamicText) },
			{ heading: "Color", buttons: onOff("color", s.color) },
			{ heading: "Map", detail: "Discovered places only",
				buttons: onOff("map", s.showMap) },
			{ heading: "AI narrator (experimental)",
				detail: narratorDetail,
				buttons: onOff("narrator", s.aiNarrator) },
			{ heading: "Dice popup",
				detail: "Click to roll your own dice",
				buttons: onOff("dice", s.dicePopup) },
			{ heading: "Dice color",
				buttons: s.diceColors.map((color) =>
					choice(color[0].toUpperCase() + color.slice(1),
						"dice color " + color, s.diceColor === color)) },
		],
		footerButtons: [{ label: "Back", command: "back", secondary: true }],
	};
}

export interface ManageSavesSnapshot {
	characters: string[];
	runs: string[];
	townExists: boolean;
	npcRegistryCount: number;
	notice?: string | null;
}

export function manageSavesMenuPage(s: ManageSavesSnapshot): MenuPageState {
	return {
		title: "Manage Saves",
		escapeCommand: "back",
		info: [
			"Characters: " + (s.characters.length === 0
				? "none" : s.characters.join(", ")),
			"Dungeon runs in progress: " + (s.runs.length === 0
				? "none" : s.runs.join(", ")),
			"Persistent town: " + (s.townExists ? "saved" : "not saved yet"),
			"NPC registry: " + s.npcRegistryCount + " NPC(s)",
		],
		notice: s.notice ?? null,
		sections: [{
			heading: "",
			buttons: [
				{ label: "Delete Character", command: "delete character",
					disabled: s.characters.length === 0,
					detail: s.characters.length === 0
						? "No characters to delete" : undefined },
				{ label: "Clear Dungeon Run", command: "clear dungeon",
					disabled: s.runs.length === 0,
					detail: s.runs.length === 0
						? "No runs in progress" : undefined },
				{ label: "Reset Town", command: "reset town",
					disabled: !s.townExists,
					detail: s.townExists ? undefined : "No town save yet" },
				{ label: "Clear NPC Registry",
					command: "clear npc registry",
					disabled: s.npcRegistryCount === 0,
					detail: s.npcRegistryCount === 0
						? "Registry is empty" : undefined },
			],
		}],
		footerButtons: [{ label: "Back", command: "back", secondary: true }],
	};
}

/** Pick-one page (which character / which run); cancel is Escape. */
export function pickMenuPage(title: string, names: string[]): MenuPageState {
	return {
		title,
		escapeCommand: "cancel",
		sections: [{
			heading: "",
			buttons: names.map((name) => ({ label: name, command: name })),
		}],
		footerButtons: [{ label: "Cancel", command: "cancel",
			secondary: true }],
	};
}

/** Destructive confirmation page; the danger button is explicit. */
export function confirmMenuPage(title: string, warning: string,
		confirmLabel: string, confirmCommand: string): MenuPageState {
	return {
		title,
		escapeCommand: "cancel",
		info: [warning],
		sections: [{
			heading: "",
			buttons: [{ label: confirmLabel, command: confirmCommand,
				danger: true }],
		}],
		footerButtons: [{ label: "Cancel", command: "cancel",
			secondary: true }],
	};
}
