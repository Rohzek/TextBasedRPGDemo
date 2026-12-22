# TextBasedRPGDemo

A text-based fantasy RPG dungeon crawler in Java, originally written around
2018. The original source was lost; the jar was later rediscovered on an old
Raspberry Pi and decompiled to recover this code. It has since been cleaned
up (decompiler artifacts removed, proper build, cross-platform) with two
homes in mind:

1. **A downloadable app** — this Java version, runnable anywhere with Java 17+.
2. **A web version** — planned as a TypeScript port playable in the browser
   on [rohzek.com](https://rohzek.com). See [docs/WEB_PORT.md](docs/WEB_PORT.md).

Right now the game has character generation (race, class, god, alignment,
languages, stats) and a combat test loop. Dungeon generation exists but
exploration was never finished — that's the next phase.

## Play (downloadable)

You need Java 17 or newer. Then:

```
java -jar TextBasedRPGDemo.jar
```

Options:

```
java -jar TextBasedRPGDemo.jar --seed 42        reproducible randomness
java -jar TextBasedRPGDemo.jar --home <path>    where saves/settings live
java -jar TextBasedRPGDemo.jar --help
```

Type `quit` at the enemy prompt to exit.

### Launcher scripts

`run.bat` (Windows) and `run.sh` (Linux/Raspberry Pi) ship alongside the
jar for double-click convenience:

- **Windows:** double-click `run.bat`. It opens the game in Windows
  Terminal when that's available (the tab stays open after you quit), and
  falls back to the current console otherwise.
- **Linux/Pi:** `./run.sh` (run `chmod +x run.sh` first if your unzip
  didn't preserve the executable bit).

Both look for `TextBasedRPGDemo.jar` next to the script first, then in
`build/libs/` (so they also work from a dev checkout after
`./gradlew jar`), then in `lib/` (the `distZip` layout). Extra arguments
pass straight through, e.g. `run.bat --seed 42` or `./run.sh --seed 42`.
If Java isn't on your PATH, they say so instead of failing silently.

Works in Windows Terminal, legacy `cmd.exe`, Linux, and Raspberry Pi
terminals; the game detects which kind of console it's in and uses the
right clear-screen/title mechanism for each (legacy cmd doesn't understand
ANSI escapes, so it gets `cls`/`title` instead).

### Saves and settings

Portable by default: a `characters/` folder (one JSON `.char` file per
character) and a `settings/` folder (`settings.json`) are created **next to
the jar**, so the whole game can live on a USB stick or a Pi SD card. Use
`--home`, `-Drpg.home=<path>`, or the `RPG_HOME` environment variable to put
them somewhere else.

`settings.json` looks like:

```json
{
  "measurements": "imperial",
  "type_speed": 20
}
```

`measurements` is `imperial` or `metric` (height/weight display).
`type_speed` is the typewriter delay in milliseconds per character; set it
to `0` for instant text. An example save and settings file are in
[`examples/`](examples/) — copy `Erika.char` into your `characters/` folder
to load that character.

## Build from source

```
./gradlew jar        # build/libs/TextBasedRPGDemo.jar (self-contained)
./gradlew test       # unit tests
./gradlew run        # run from source
./gradlew distZip    # application distribution, incl. run.bat/run.sh
```

On Windows use `gradlew.bat` instead of `./gradlew`. The only runtime
dependency is Gson (save/settings JSON); everything else is the JDK.

## Project layout

```
src/com/rohzek/rpg/          game code (recovered Eclipse layout, kept on purpose)
  RPGGame.java               entry point: options, wiring, save discovery
  game/                      Game flow, Combat, character, dice, dungeon,
                             enemies, items (data tables live here)
  util/                      GameIO/ConsoleIO front-end seam, Rng, AppPaths,
                             Settings, savegame Save/Load
tests/                       JUnit tests (dice, save/load, settings, character gen)
examples/                    recovered example save + settings
docs/WEB_PORT.md             how the browser version will reuse this code
```

The engine talks to the player through `GameIO` (lines out, a line in) and
rolls through `Rng` (seedable), and saves are plain JSON — those three seams
are what make the web port a port instead of a rewrite.

## Known issues / next phases

1. **Finish the dungeon** in Java as the reference version: fix generation
   (`MakePath` can run off the grid or overshoot the boss room, straight
   sections link rooms to themselves, size 10 is hard-coded in places),
   give rooms contents, and implement exploration around the existing combat.
2. **Port the engine to TypeScript** for rohzek.com (see docs/WEB_PORT.md).
3. Smaller known quirks, preserved on purpose during cleanup because fixing
   them changes game balance: racial stat bonuses currently have no effect
   (identity comparison against a copied race, then stats are re-rolled),
   and Half-Elf/Half-Orc physical generation falls through to the default
   ranges (the switch cases use spaces, the race names use hyphens).
