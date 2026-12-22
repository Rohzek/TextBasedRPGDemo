# Web port plan

Goal: the same game, playable in the browser on rohzek.com, **in addition
to** the downloadable Java app — not instead of it. The Java version is the
reference implementation; the web version is a TypeScript port of the engine
with a terminal-style page around it. No Java runs on the server.

## What the cleanup already set up for this

- **Input/output seam** — `util/GameIO.java`: the engine emits lines of text
  and asks for one line back. `ConsoleIO` is the terminal implementation;
  the web page implements the same contract (render lines, collect a line).
  Game logic never touches `System.out` or a `Scanner` directly. Output
  from engine classes goes through the `Typewriter` facade, which delegates
  to the active `GameIO`.
- **Seedable randomness** — `util/Rng.java` is the only place randomness
  comes from, and `--seed` makes runs reproducible. The port mirrors the
  dice notation (`game/dice/`) so rolls behave identically, and seeded runs
  can be compared between Java and TypeScript.
- **Plain-JSON saves** — `Save.toJson()` / `Load.fromJson()` are storage-free.
  The downloadable writes `.char` files; the web version keeps the exact
  same JSON in `localStorage` for guests, or in the site database tied to
  the player's rohzek.com account when logged in. A save should be portable
  between the two.
- **Data tables are plain data** — races, classes, gods, alignments,
  languages, traits, enemies, enemy actions, and items are static tables
  with no platform dependencies; they port mechanically.

## Port order

1. Finish the dungeon in Java first (generation fixes + exploration), so
   the port copies finished behavior instead of a moving target.
2. Port data tables and dice; verify with seeded comparisons.
3. Port character generation and combat behind the same line-in/line-out
   contract; reuse the `.char` JSON shape exactly.
4. Wrap it in a Night City terminal UI on the Coding page, linked from the
   project card, with tap-friendly buttons for movement/combat choices so
   it plays well on mobile, not just typed commands.
5. Guest saves in `localStorage`; account saves in the database when logged
   in.

## Known dungeon bugs to fix in the Java phase

- `Dungeon.MakePath` stair-steps south on every step toward the boss
  column: it can run off the bottom of the 10×10 grid (crash) or overshoot
  the boss row and never connect.
- The straight-line path sections link rooms to themselves
  (`current.west = current`, etc.), so movement would loop in place.
- Grid size 10 is hard-coded in `ConnectRoomsSE` (and it loops `j < x`
  where `y` was meant).
- Rooms carry no contents yet: no enemies, loot, descriptions, or visited
  state. Exploration needs that design, not just movement wiring.
- `Game.DungeonExplorationTest()` is an empty stub marking where it goes.
