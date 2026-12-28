import { GameIO, printsActionOptions } from "../util/GameIO.js";
import { Settings } from "../util/Settings.js";
import { Style } from "../util/Style.js";
import { Typewriter } from "../util/Typewriter.js";
import { isStandalone } from "../util/Standalone.js";
import { settingsMenuPage } from "../ui/MenuPage.js";

/**
 * In-game settings screen: text speed, dynamic text, units, color,
 * and the discovered-places map ("map on/off/toggle", unlisted in
 * exploration action lists; bare "map" shows the map instead).
 * Listed on the title menu and reachable unlisted during
 * exploration ("settings", "text speed", "speed fast",
 * "dynamic off", ...), because web players can't edit
 * settings.json by hand. Changes apply immediately and persist via
 * the SaveStorage seam (see Settings).
 */
export class SettingsMenu {
  private constructor() {
  }

  /** True if the input is a settings command (any exploration). */
  static isSettingsCommand(choice: string): boolean {
    return choice === "settings" || choice === "options"
      || choice === "text speed" || choice === "textspeed"
      || choice === "speed" || choice.startsWith("speed ")
      || choice.startsWith("text speed ")
      || choice === "units" || choice.startsWith("units ")
      || choice === "metric" || choice === "imperial"
      || choice === "dynamic" || choice.startsWith("dynamic ")
      || choice === "dynamic text"
      || choice.startsWith("dynamic text ")
      || choice === "map on" || choice === "map off"
      || choice === "map toggle"
      || choice === "show map" || choice.startsWith("show map ")
      || choice.startsWith("narrator") || choice.startsWith("ai narrator")
      || choice === "dice" || choice.startsWith("dice ")
      || choice.startsWith("dice popup") || choice.startsWith("dice color");
  }

  /** Narrator line, truthful per platform: standalone bundles
   * the model (nothing downloads); web downloads it once. */
  static narratorLine(): string {
    return "AI narrator (experimental): "
      + (Settings.aiNarrator ? "on" : "off")
      + (isStandalone()
        ? " (bundled local model; nothing to download; mistakes can happen, authored text is fallback)"
        : " (opt-in; downloads ~1.8 GB model to your device once, runs locally; mistakes can happen, authored text is fallback)");
  }

  private static showPage(io: GameIO): void {
    io.setMenuPage?.(settingsMenuPage({
      speedName: Settings.speedName(),
      typeSpeed: Settings.typeSpeed,
      measurements: Settings.measurements,
      color: Settings.color,
      dynamicText: Settings.dynamicText,
      showMap: Settings.showMap,
      aiNarrator: Settings.aiNarrator,
      dicePopup: Settings.dicePopup,
      diceColor: Settings.diceColor,
      diceColors: Settings.DICE_COLORS,
      standalone: isStandalone(),
    }));
  }

  /** Graphical settings page; same commands, clean menu. */
  private static async openGraphical(
      io: GameIO, initialCommand: string | null): Promise<boolean> {
    if (initialCommand != null
        && initialCommand.trim().toLowerCase() !== "settings"
        && initialCommand.trim().toLowerCase() !== "options") {
      await SettingsMenu.apply(initialCommand.trim().toLowerCase());
    }
    try {
      while (true) {
        SettingsMenu.showPage(io);
        const input = await io.readLine();
        if (input == null) return false;
        const choice = input.trim().toLowerCase();
        if (choice === "back" || choice === "leave"
            || choice === "done" || choice === "exit"
            || choice === "quit" || choice === "") {
          return true;
        }
        if (choice === "narrator on" || choice === "ai narrator on") {
          if (isStandalone()) {
            // Bundled model: enabling downloads nothing.
            Settings.aiNarrator = true;
            Settings.Save();
            continue;
          }
          io.setMenuPage?.({
            title: "AI Narrator (experimental)",
            escapeCommand: "no",
            info: ["This downloads the Llama 3.2 3B model (~1.8 GB) "
              + "to your device once and runs it locally in your "
              + "browser. It re-voices room descriptions; the game "
              + "stays in charge of facts and authored text is the "
              + "fallback. Mistakes can happen."],
            sections: [{ heading: "", buttons: [
              { label: "Download and Enable", command: "yes" },
            ] }],
            footerButtons: [{ label: "No, Keep It Off",
              command: "no", secondary: true }],
          });
          const ans = await io.readLine();
          if (ans == null) return false;
          if (["yes", "y"].includes(ans.trim().toLowerCase())) {
            Settings.aiNarrator = true;
            Settings.Save();
          }
          continue;
        }
        await SettingsMenu.apply(choice);
      }
    } finally {
      io.setMenuPage?.(null);
    }
  }

  /**
   * Open the settings screen. An initial command like "speed fast"
   * or "text speed instant" applies first, then the screen shows.
   * False only on EOF.
   */
  static async open(io: GameIO, initialCommand: string | null): Promise<boolean> {
    // A screen like the shops: start cleared, not on the scene.
    io.clearScreen();
    if (io.setMenuPage !== undefined) {
      return SettingsMenu.openGraphical(io, initialCommand);
    }
    if (initialCommand != null) {
      await SettingsMenu.apply(initialCommand.trim().toLowerCase());
    }
    while (true) {
      await Typewriter.Type("\n=== Settings ===", Style.TITLE);
      await Typewriter.Type("Text speed: " + Settings.speedName()
        + " (" + Settings.typeSpeed + " ms per character)");
      await Typewriter.Type("Units: " + Settings.measurements
        + " (height/weight display only)");
      await Typewriter.Type("Color: " + (Settings.color ? "on" : "off")
        + " (VT terminals only; NO_COLOR still wins)");
      await Typewriter.Type("Dynamic text: " + (Settings.dynamicText ? "on" : "off")
        + " (known places describe faster; first visits at base speed)");
      await Typewriter.Type(SettingsMenu.narratorLine());
      await Typewriter.Type("Dice popup: " + (Settings.dicePopup ? "on" : "off")
        + " (click to roll your own dice; color: " + Settings.diceColor
        + " -- dice color " + Settings.DICE_COLORS.join("/") + ")");
      await Typewriter.Type("Map: " + (Settings.showMap ? "on" : "off")
        + " (discovered places only; 'map' shows it, 'map off' swaps it for your paper sheet)");
      if (printsActionOptions(io)) {
        await Typewriter.Type("[speed instant/fast/normal/slow, speed <0-200 ms>, "
          + "dynamic on/off, units imperial/metric, color on/off, "
          + "map on/off, back]",
          Style.COMMAND);
      }
      io.setClickableItems?.("Settings", null);
      io.setActions?.(["speed instant", "speed fast", "speed normal", "speed slow",
        "dynamic on", "dynamic off", "units imperial", "units metric",
        "color on", "color off", "map on", "map off", "narrator on", "narrator off", "dice on", "dice off", ...Settings.DICE_COLORS.map((c) => "dice color " + c), "back"]);
      const input = await io.readLine();
      if (input == null) {
        return false;
      }
      const choice = input.trim().toLowerCase();
      if (choice === "back" || choice === "leave"
        || choice === "done" || choice === "exit"
        || choice === "quit" || choice === "") {
        return true;
      }
      if (choice === "narrator on" || choice === "ai narrator on") {
        if (isStandalone()) {
          Settings.aiNarrator = true; Settings.Save();
          await Typewriter.Type("AI narrator on. The bundled local model loads on your next description.", Style.COMMAND);
          continue;
        }
        await Typewriter.Type("Experimental AI narrator: this downloads the Llama 3.2 3B model (~1.8 GB) to your device once and runs it locally in your browser. It re-voices room descriptions; the game stays in charge of facts and authored text is the fallback. Mistakes can happen. Download and enable? [yes / no]", Style.WARNING);
        io.setActions?.(["yes", "no"]);
        const ans = await io.readLine();
        if (ans != null && ["yes","y"].includes(ans.trim().toLowerCase())) { Settings.aiNarrator = true; Settings.Save(); await Typewriter.Type("AI narrator on. The model downloads on your next description.", Style.COMMAND); }
        else await Typewriter.Type("AI narrator stays off. Nothing downloaded.", Style.COMMAND);
        continue;
      }
      if (!await SettingsMenu.apply(choice)) {
        await Typewriter.Type("Try: speed instant, speed fast, speed normal, "
          + "speed slow, speed 10, units metric, units imperial, "
          + "color on, color off, map on, map off, dice on, dice off, "
          + "dice color pink, back.",
          Style.WARNING);
      }
    }
  }

  /** Apply one settings command; true if recognized. */
  static async apply(choice: string): Promise<boolean> {
    let value: string | null = null;
    if (choice.startsWith("text speed ")) {
      value = choice.substring("text speed ".length).trim();
    } else if (choice.startsWith("speed ")) {
      value = choice.substring("speed ".length).trim();
    } else if (choice === "instant" || choice === "fast"
      || choice === "normal" || choice === "slow") {
      value = choice;
    }
    if (value != null) {
      if (!Settings.setSpeed(value)) {
        await Typewriter.Type("Speed is instant, fast, normal, slow, "
          + "or 0-200 (ms per character).", Style.WARNING);
        return true;
      }
      await Typewriter.Type("Text speed: " + Settings.speedName()
        + " (" + Settings.typeSpeed + " ms per character).",
        Style.COMMAND);
      return true;
    }
    const units = choice.startsWith("units ")
      ? choice.substring("units ".length).trim()
      : choice === "metric" || choice === "imperial" ? choice : null;
    if (units != null) {
      if (!Settings.setUnits(units)) {
        await Typewriter.Type("Units are imperial or metric.", Style.WARNING);
        return true;
      }
      await Typewriter.Type("Units: " + Settings.measurements + ".", Style.COMMAND);
      return true;
    }
    const dynamic = choice.startsWith("dynamic text ")
      ? choice.substring("dynamic text ".length).trim()
      : choice.startsWith("dynamic ")
        ? choice.substring("dynamic ".length).trim() : null;
    if (dynamic != null) {
      if (!Settings.setDynamic(dynamic)) {
        await Typewriter.Type("Dynamic text is on or off.", Style.WARNING);
        return true;
      }
      await Typewriter.Type("Dynamic text: " + (Settings.dynamicText ? "on" : "off") + ".",
        Style.COMMAND);
      return true;
    }
    const map = choice.startsWith("show map ")
      ? choice.substring("show map ".length).trim()
      : choice.startsWith("map ")
        ? choice.substring("map ".length).trim() : null;
    if (map != null) {
      if (!Settings.setShowMap(map)) {
        await Typewriter.Type("Map is on or off (map on / map off / map toggle).",
          Style.WARNING);
        return true;
      }
      await Typewriter.Type(SettingsMenu.narratorLine());
      await Typewriter.Type("Map: " + (Settings.showMap ? "on" : "off") + ".",
        Style.COMMAND);
      return true;
    }
    if (choice === "color on" || choice === "color off"
      || choice === "color toggle" || choice === "color") {
      Settings.color = choice === "color on" ? true
        : choice === "color off" ? false : !Settings.color;
      Settings.Save();
      await Typewriter.Type("Color: " + (Settings.color ? "on" : "off") + ".",
        Style.COMMAND);
      return true;
    }
    if (choice.startsWith("dice color ")) {
      const color = choice.substring("dice color ".length).trim();
      if (!Settings.setDiceColor(color)) {
        await Typewriter.Type("Dice colors: " + Settings.DICE_COLORS.join(", ") + ".", Style.WARNING);
        return true;
      }
      await Typewriter.Type("Dice color: " + Settings.diceColor + ".", Style.COMMAND);
      return true;
    }
    if (choice === "dice on" || choice === "dice off" || choice === "dice toggle"
      || choice === "dice popup on" || choice === "dice popup off") {
      Settings.setDicePopup(choice.endsWith("on") ? "on" : choice.endsWith("off") ? "off" : "toggle");
      await Typewriter.Type("Dice popup: " + (Settings.dicePopup ? "on" : "off")
        + " (" + Settings.diceColor + " dice).", Style.COMMAND);
      return true;
    }
    if (choice === "narrator off" || choice === "ai narrator off") { Settings.aiNarrator=false; Settings.Save(); await Typewriter.Type("AI narrator: off.", Style.COMMAND); return true; }
    return choice === "settings" || choice === "options"
      || choice === "text speed" || choice === "speed"
      || choice === "units" || choice === "dynamic"
      || choice === "dynamic text" || choice === "show map"
      || choice === "dice";
  }
}
