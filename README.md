# TextBasedRPGDemo

A text-based fantasy RPG dungeon crawler in Java, originally written around
2018. The original source was lost; the jar was later rediscovered on an old
Raspberry Pi and decompiled to recover this code. It has since been cleaned
up (decompiler artifacts removed, proper build, cross-platform) with two
homes in mind:

1. **A downloadable app** — this Java version, runnable anywhere with Java 17+.
2. **A web version** — planned as a TypeScript port playable in the browser
   on [rohzek.com](https://rohzek.com). See [docs/WEB_PORT.md](docs/WEB_PORT.md).

As of 0.4.0-alpha the dungeon is playable: character generation (race, age,
any of the twelve 5e classes, god, alignment, languages, and ability
scores you place yourself), a persistent town with its own generated
name that you walk around tile by tile (Rose the Merchant, Elior the
Banker, Erika the Innkeeper, Ali the Spell Merchant, and Mousey the
Cleric, Lamp the Drunk, and Skye the Recovery Broker -- who remember
every character you've ever been), bounty-board quests at the town
gate, bank interest per floor cleared, and randomly
generated dungeon floors you explore Zork-style -- rooms with
descriptions, hidden loot, feature interactions, NPCs, and a boss guarding
the way out. The original combat test loop is still there behind
`--combat-test`. See [docs/TOWN.md](docs/TOWN.md) for the town, currency,
and NPC rules, and [docs/QUESTS.md](docs/QUESTS.md) for quests, Skye,
and bank interest.

## Play (downloadable)

You need Java 17 or newer. Then:

```
java -jar TextBasedRPGDemo.jar
```

Options:

```
java -jar TextBasedRPGDemo.jar --seed 42        reproducible randomness
java -jar TextBasedRPGDemo.jar --seed Meadowhelm  word seeds work too
java -jar TextBasedRPGDemo.jar --home <path>    where saves/settings live
java -jar TextBasedRPGDemo.jar --combat-test    original spawn-any-enemy loop
java -jar TextBasedRPGDemo.jar --help
```

`--seed` takes a number or a word: numeric seeds keep their value
(`--seed 42` is seed 42, negatives included), and any other text is
hashed into a seed, so `--seed Meadowhelm` always makes the same run
-- here and in the web version, which hashes words the same way.
Share the word, share the run. A word seed also names a brand-new
town: `--seed Meadowhelm` founds Meadowhelm, `--seed "Ember Fall"`
founds Ember Fall. An existing town keeps its name (a seed never
renames it), resetting the town lets the seed name the new one, and
numeric seeds keep the generated name.

## How to play

A new character starts with **a dagger and a randomized purse**
((2d6+2) x 5 gold, plus a little silver and copper -- the roll is shown at
creation), in traveling clothes. Spend the purse at Rose the
Merchant in town first if the roll was kind; if it wasn't, the dagger and
your wits will have to do.

The loop: **walk the town** (Rose's shop southwest, Elior's bank by the
gate, Erika's inn northeast, Ali's spell shop west, Mousey's church
east; equip/unequip gear; rest) -> **enter the
dungeon at the town gate** -> explore -> **kill the boss** -> choose to
**descend** to a harder floor (small rest heal) or **leave** and bank your
loot, money, and XP in town. Rose's stock is finite -- ten potions, one
longsword, ever, unless someone sells her more -- and better stock
arrives as one-time shipments when bosses fall. Elior converts coin and,
for a one-time 5 gp, keeps an account that outlives your characters.
Erika rents the inn room for 2 gp per character; what's stored there
outlives you too. The room is its own place upstairs -- `enter room`
(or `room`) at the inn goes up (paying at the door if you haven't
rented yet), `back`/`leave` comes back down. Inside you can `store` /
`retrieve` items, check `inventory`, `equip`, and `rest`; the inn
services stay downstairs. Paid access keeps working even if Erika
dies; without access her death locks the room for that character
(anything stored there is left in the common room). The town persists across characters and deaths: stock
depletes, opinions sour, and the NPCs remember. They always remember.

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

In town you walk tile to tile (`walk north`, `n`, `look around`; `back`/
`go back`/`return`/`leave` returns to the last tile); each
tile lists its actions. Services live on their tiles: `shop` at Rose's,
`bank` at Elior's, `inn` at Erika's, `enter dungeon` at the gate.
`talk` (or `talk to Rose`, `speak with Lamp`, ...) opens a
conversation: topics by number or keyword (`ask Rose about
dungeon`, `talk to Elior about bank`) -- themselves, trade, gossip,
dungeon rumors with true hints, the other NPCs, recent events --
each with ask-deeper / kind / neutral / rude follow-ups. Kind and
rude answers move opinion a little, once per topic per character,
within caps. Services (`shop`/`bank`/`inn`/`spells`/`church`) work
from inside the conversation and from their menus as before;
`examine` shows an NPC's character sheet. `map` shows a discovered-places-only map of the town
or dungeon floor -- it never reveals anywhere you haven't been. There may be other things you can
try typing near an NPC. The game won't list them.

Rules are D&D 5e-flavored. All twelve classes are playable --
Barbarian, Bard, Cleric, Druid, Fighter, Monk, Paladin, Ranger,
Rogue, Sorcerer, Warlock, Wizard -- with 5e proficiencies enforced
when equipping (Wizards and Sorcerers fight in traveling clothes;
Druids wear light/medium non-metal armor and shields, and iron is
metal; Rogues wear light armor; Monks use monk defense, AC
10+Dex+Wis). Alignment is the player's choice for every class. One house rule: a Paladin who is not
Lawful Good or Lawful Neutral is a Fallen Paladin (Oathbreaker).

Ability scores at creation are yours to place: rolled array (six
straight d20s, the game's classic dice -- placement is new, power is
not), standard array (15/14/13/12/10/8), 27-point buy, or classic
fully-random. Racial bonuses apply after placement and are shown.
(NPCs stay randomly rolled, always.)

Casters get simplified-but-real spellcasting: cantrips at will,
leveled spells on 5e-shaped slot tables (Warlock pact slots refresh
on the descend short rest; everyone else's on a town long rest),
spell attack/DC from the casting ability, and a curated spell list
(Fire Bolt, Eldritch Blast, Cure Wounds, Magic Missile, Shield,
Mage Armor, Fireball, and friends). Signature features are in:
Bard inspiration, Cleric channel divinity, Druid wild shape, Ranger
tracking hints, Sorcerer empowered casting, Wizard Arcane Recovery
(`recover`). Ali sells permanent spell learning from finite scroll
stock; casters also choose their starting spells at creation.

**Healing costs.** Leaving the dungeon does not patch you up, and
the inn long rest restores slots/pool/features but not HP. HP comes
back via Mousey's church healing (1 sp per HP, opinion-adjusted),
potions, healing spells, Lay on Hands (pool 5 x level; Divine Smite
from level 2, +2d8 radiant, necrotic if fallen), or the descend
rest. If Mousey dies, church healing is gone for good.

Every NPC -- town and dungeon -- is a real character with a class,
level, stats, class-legal gear, one weapon, class abilities, opinion,
and a sheet file in `npcs/` in the game home. Dungeon NPCs can show
back up in later runs, remembering how you treated them; dead ones
never return. Wounded adventurers in the dungeon can be healed with
Lay on Hands, a healing spell, or a potion, or left and revisited.

In the dungeon (each room lists its actions; `help` shows all):

```
look / look around     a closer, more detailed look at the room
search                 hunt for hidden loot or secrets
walk north (or n)      move; go/move and bare directions work too
back / go back         return the way you came (leave too, except in
                       the boss chamber where leave banks your loot)
take <item>            pick up visible loot (take all works)
use <item>             drink a potion, etc.
use <item> on <thing>  interact with a room feature (outcomes vary!)
open chest             ...carefully. Some chests bite.
talk                   converse with whoever is here (ask <name> about home/seen/warning)
fight                  start combat with the room's enemy
inventory / character  your pack, purse, and stats
equip <item>           wield/wear something from your pack
unequip <item>         put it back in your pack
descend / leave        after the boss: go deeper, or bank your loot
save / quit            save the run and stop; resume later
```

Combat (Attack / Heal / Run) is tuned **hard**: attacks use your equipped
weapon (damage adds your Strength modifier), AC comes from equipped armor
and shield (10 + Dex modifier in traveling clothes; pieces stack with diminishing
returns), enemies roll d20 + their attack bonus against your AC and deal
their weapon's damage, Heal drinks your weakest healing potion, and Run
flees to the previous room with the enemy still alive. Every enemy
carries exactly one weapon. See [docs/BALANCE.md](docs/BALANCE.md) for
the numbers and the headroom left for stronger gear and magic.

Scenes pause for Enter and clear between rooms, town, merchant, and
combat, and each room tells you which direction you entered from (the
way back). Item names are forgiving: `buy leather breastplate`,
`buy breast plate`, and `buy 3` all work, and ambiguous names ask
which one you meant.

### Color

Text is color-coded by meaning on terminals that support it (Windows
Terminal, Linux, Pi): titles bold cyan, exits bold green, loot yellow,
money/prices gold, enemies bold red, NPCs magenta, damage taken red vs
dealt green, healing bold green, XP bright magenta, commands cyan,
warnings bold yellow. Body text stays default, and meaning is never
carried by color alone. Legacy `cmd.exe` and piped output get no escape
codes at all. Set `"color": false` in settings.json or the `NO_COLOR`
environment variable to turn it off.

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
pass straight through, e.g. `run.bat --seed Meadowhelm` or
`./run.sh --seed 42`.
If Java isn't on your PATH, they say so instead of failing silently.

Works in Windows Terminal, legacy `cmd.exe`, Linux, and Raspberry Pi
terminals; the game detects which kind of console it's in and uses the
right clear-screen/title mechanism for each (legacy cmd doesn't understand
ANSI escapes, so it gets `cls`/`title` instead).

### Saves and settings

Portable by default: a `characters/` folder (one JSON `.char` file per
character, plus a `.run` file while a dungeon run is in progress -- seed,
floor, room graph, position, and a character snapshot), a `town.json`
file (the persistent town: Rose's stock and till, Elior's bank, Erika's
inn storage, NPC opinions and lives, loot pools, town history), and a
`settings/` folder (`settings.json`) are created **next to the jar**, so the whole game can live on a USB stick or a Pi SD card. Use
`--home`, `-Drpg.home=<path>`, or the `RPG_HOME` environment variable to put
them somewhere else.

`settings.json` looks like:

```json
{
  "measurements": "imperial",
  "type_speed": 20,
  "color": true,
  "dynamic_text": true,
  "show_map": true
}
```

`measurements` is `imperial` or `metric` (height/weight display).
`type_speed` is the typewriter delay in milliseconds per character; set it
to `0` for instant text. `dynamic_text` (default on) makes tile/room
descriptions type at your base speed the first time you visit a place,
about 4x faster on repeat visits, and about 10x faster once you know a
place well (looked around or examined something there, when the larger
expanded description shows). It never types slower than your base speed,
and combat/dialogue/menus always use the base speed. Toggle it in game
with `dynamic on` / `dynamic off`. `color` toggles semantic text color (default on
where the terminal supports it; `NO_COLOR` in the environment wins).
You don't need to edit the file: `settings` on the title menu (or typed
unlisted during exploration, e.g. `speed fast`, `text speed instant`,
`speed 10`) opens an in-game screen for text speed
(instant/fast/normal/slow or custom ms), dynamic text on/off, and
color on/off. Changes apply
immediately and persist -- important for web players, who can't reach
the file. Merchant/stock lists always print instantly; piped input too.
The same screen (or `units metric` / `units imperial` typed anywhere)
switches height/weight display between imperial and metric -- display
only, internal values unchanged. `show_map` (default on) keeps the
discovered-only map visible in town and the dungeon; `map off` /
`map on` / `map toggle` typed anywhere (or the settings screen)
changes it, and bare `map` always shows it once.
Older settings files without a key keep the default. Deleting
`town.json` resets the town completely -- stock, bank, inn storage,
opinions, and any NPC who died. That is the only way they come back. An example save and settings file are in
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
  util/                      GameIO/ConsoleIO front-end seam, Rng, SeedHash
                             (word seeds), AppPaths, Settings, savegame Save/Load
tests/                       JUnit tests (dice, save/load, settings, character gen)
examples/                    recovered example save + settings
docs/WEB_PORT.md             how the browser version will reuse this code
```

The engine talks to the player through `GameIO` (lines out, a line in) and
rolls through `Rng` (seedable), and saves are plain JSON — those three seams
are what make the web port a port instead of a rewrite.

## Known issues / next phases

1. **Dungeon phase 2**: deeper NPCs, more feature interactions and room
   content, stronger gear/magic tiers, balance tuning from playtesting.
2. **Port the engine to TypeScript** for rohzek.com (see docs/WEB_PORT.md).
3. Smaller known quirks, preserved on purpose during cleanup because fixing
   them changes game balance: racial stat bonuses currently have no effect
   (identity comparison against a copied race, then stats are re-rolled),
   and Half-Elf/Half-Orc physical generation falls through to the default
   ranges (the switch cases use spaces, the race names use hyphens).
