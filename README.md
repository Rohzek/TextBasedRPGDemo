# TextBasedRPGDemo

A text-based fantasy RPG dungeon crawler in Java, originally written around
2018. The original source was lost; the jar was later rediscovered on an old
Raspberry Pi and decompiled to recover this code. It has since been cleaned
up (decompiler artifacts removed, proper build, cross-platform) with two
homes in mind:

1. **A downloadable app** — this Java version, runnable anywhere with Java 17+.
2. **A web version** — planned as a TypeScript port playable in the browser
   on [rohzek.com](https://rohzek.com). See [docs/WEB_PORT.md](docs/WEB_PORT.md).

As of 0.1.0-alpha the dungeon is playable: character generation (race,
class, god, alignment, languages, stats), a town with a merchant, and
randomly generated dungeon floors you explore Zork-style -- rooms with
descriptions, hidden loot, feature interactions, NPCs, and a boss guarding
the way out. The original combat test loop is still there behind
`--combat-test`.

## Play (downloadable)

You need Java 17 or newer. Then:

```
java -jar TextBasedRPGDemo.jar
```

Options:

```
java -jar TextBasedRPGDemo.jar --seed 42        reproducible randomness
java -jar TextBasedRPGDemo.jar --home <path>    where saves/settings live
java -jar TextBasedRPGDemo.jar --combat-test    original spawn-any-enemy loop
java -jar TextBasedRPGDemo.jar --help
```

## How to play

A new character starts with **a dagger and a randomized purse**
((2d6+2) x 5 gold, plus a little silver and copper -- the roll is shown at
creation). No armor, no test loadout. Spend the purse at Marta the
Merchant in town first if the roll was kind; if it wasn't, the dagger and
your wits will have to do.

The loop: **town** (merchant buys at item value, sells your loot back at
half; equip/unequip gear; rest) -> **enter the dungeon** -> explore ->
**kill the boss** -> choose to **descend** to a harder floor (small rest
heal) or **leave** and bank your loot, money, and XP in town.

> **Death is permanent.** If your character dies in the dungeon, the
> character and everything they carried are deleted. Leaving is only
> possible after the boss -- but you can `save` and `quit` mid-run and
> resume the same dungeon later.

Each floor is randomly generated: a winding guaranteed path from entrance
to boss (never a straight line), dead ends with better loot, and rooms
that are not all fights -- empty rooms, open loot, hidden loot you have to
`search` for, features to interact with, and the occasional NPC. No two
runs are alike.

### Commands

In town: `merchant`, `equip`, `inventory`, `character`, `dungeon`,
`save and quit` (also `equip <item>` directly).

In the dungeon (each room lists its actions; `help` shows all):

```
look / look around     describe the room again
search                 hunt for hidden loot or secrets
walk north (or n)      move; go/move and bare directions work too
take <item>            pick up visible loot (take all works)
use <item>             drink a potion, etc.
use <item> on <thing>  interact with a room feature (outcomes vary!)
open chest             ...carefully. Some chests bite.
talk                   speak with whoever is here
fight                  start combat with the room's enemy
inventory / character  your pack, purse, and stats
equip <item>           wield/wear something from your pack
unequip <item>         put it back in your pack
descend / leave        after the boss: go deeper, or bank your loot
save / quit            save the run and stop; resume later
```

Combat is the original tested system (Attack / Heal / Run): attacks use
your equipped weapon, AC comes from equipped armor and shield (10 + Dex
modifier unarmored), Heal drinks your weakest healing potion, and Run
flees to the previous room with the enemy still alive.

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
character, plus a `.run` file while a dungeon run is in progress -- seed,
floor, room graph, position, and a character snapshot) and a `settings/`
folder (`settings.json`) are created **next to the jar**, so the whole game can live on a USB stick or a Pi SD card. Use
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

1. **Dungeon phase 2**: deeper NPCs, merchant stock tiers by deepest
   floor, more feature interactions and room content, balance tuning from
   playtesting.
2. **Port the engine to TypeScript** for rohzek.com (see docs/WEB_PORT.md).
3. Smaller known quirks, preserved on purpose during cleanup because fixing
   them changes game balance: racial stat bonuses currently have no effect
   (identity comparison against a copied race, then stats are re-rolled),
   and Half-Elf/Half-Orc physical generation falls through to the default
   ranges (the switch cases use spaces, the race names use hyphens).
