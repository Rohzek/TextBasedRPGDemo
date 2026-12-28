import type { MainMenuState } from "../util/GameIO.js";

/**
 * Pure main-menu model: which backdrop, which buttons, and the
 * exact typed command each button submits. TerminalIO renders
 * this; keeping it pure makes the menu testable without a DOM
 * and guarantees every button is a command the text title
 * already understood (typed input keeps working everywhere).
 *
 * Backdrops: three Velior paintings (web/assets/menu-*.webp,
 * copied to dist/assets/ by tools/build.mjs). One is picked at
 * random on startup and kept for the session, so returning to
 * the title after save & quit shows the same Velior you left.
 */
export const MENU_BACKGROUNDS = [
	{ id: "hill", className: "menu-bg-hill", label: "Velior from the hill at dusk" },
	{ id: "street", className: "menu-bg-street", label: "A lamplit Velior street at night" },
	{ id: "valley", className: "menu-bg-valley", label: "Velior in its valley at twilight" },
] as const;

export type MenuBackground = (typeof MENU_BACKGROUNDS)[number];

/** Pick one backdrop; random is injectable for tests. */
export function pickMenuBackground(
	random: () => number = Math.random,
): MenuBackground {
	const roll = Math.min(0.999999, Math.max(0, random()));
	return MENU_BACKGROUNDS[Math.floor(roll * MENU_BACKGROUNDS.length)];
}

export type MainMenuView = "main" | "continue" | "multiplayer";

export interface MainMenuButton {
	label: string;
	/** Typed command submitted, or null for in-menu navigation. */
	command: string | null;
	/** In-menu view to switch to when command is null. */
	view?: MainMenuView;
	disabled?: boolean;
	/** Small print under the label (e.g. who Continue loads). */
	detail?: string;
	/** Quiet secondary row (manage saves / quit). */
	secondary?: boolean;
}

/**
 * Buttons for one menu view. Continue with one save loads that
 * character directly (submitting their name, exactly like typing
 * it at the old title); with several it opens the picker view;
 * with none it is present but disabled, so the menu shape never
 * jumps between visits.
 */
export function mainMenuButtons(
	state: MainMenuState,
	view: MainMenuView,
): MainMenuButton[] {
	if (view === "continue") {
		return [
			...state.savedCharacters.map((name) => ({
				label: name,
				command: name,
			})),
			{ label: "Back", command: null, view: "main" as const, secondary: true },
		];
	}
	if (view === "multiplayer") {
		return [
			{ label: "Host Party", command: "host party",
				detail: "Friends join with a short invite code" },
			{ label: "Join Party", command: "join party",
				detail: "Enter a friend's invite code" },
			{ label: "Back", command: null, view: "main" as const, secondary: true },
		];
	}
	const saves = state.savedCharacters;
	const buttons: MainMenuButton[] = [
		saves.length === 0
			? { label: "Continue", command: null, disabled: true,
				detail: "No saved characters yet" }
			: saves.length === 1
				? { label: "Continue", command: saves[0], detail: saves[0] }
				: { label: "Continue", command: null, view: "continue",
					detail: saves.join(", ") },
		{ label: "New Character", command: "new" },
		{ label: "Multiplayer", command: null, view: "multiplayer",
			detail: "Host or join a party (experimental)" },
		{ label: "Settings", command: "settings" },
	];
	if (state.townFeatureUpdate) {
		buttons.push({ label: "Update Town Features",
			command: "update town features", secondary: true });
	}
	buttons.push({ label: "Manage Saves", command: "manage saves",
		secondary: true });
	// Quit everywhere: web returns home, standalone invokes the
	// native quit command so llama-server cleanup runs first.
	buttons.push({ label: "Quit", command: "quit", secondary: true });
	return buttons;
}

/** Heading shown over the buttons for each view. */
export function mainMenuHeading(view: MainMenuView): string {
	switch (view) {
		case "continue": return "Continue as...";
		case "multiplayer": return "Multiplayer";
		default: return "";
	}
}
