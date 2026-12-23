# Web port plan

> **2026-12-23:** `main` is web-only. The Java version is frozen on the
> `java_version` branch; this document is kept as architecture/save-format
> history. New features land in the TypeScript web version only.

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

## Dungeon phase 1 (done in Java, 0.1.0-alpha)

- **Generation** (`game/dungeon/Dungeon.java`) is seeded and pure:
  `Dungeon.generate(seed, floor)` returns a room graph with contents.
  Start/boss far apart, shortest path guaranteed winding (>= 7+floor
  steps, >= 2 direction changes -- loops can't shortcut it), dead-end
  branches, weighted room contents, seeded template descriptions stored
  on each room so they are stable on revisit/reload. Ports as a pure
  function; the 1000-seed property tests port with it.
- **Exploration** (`game/dungeon/Exploration.java` + `CommandParser.java`)
  is line-in/line-out behind `GameIO`, same as combat. The parser is
  stateless (verb + synonyms -> command + argument/target), so the web UI
  can offer buttons that emit the same command strings.
- **Run saves** (`util/savegame/RunSave.java`) are plain JSON like `.char`:
  version, seed, floor, boss-defeated flag, current/previous room, the
  full room graph with state, and the character snapshot embedded in the
  exact `.char` shape. In the browser this is one more localStorage /
  database JSON document; permadeath is deleting both documents.
- **Town/merchant** (`game/town/Merchant.java`, `game/character/Money.java`)
  is logic-only: stock list, buy at value, sell at 50%, currency
  conversion/change-making in copper. UI screens live in `Game.java`.
- **Combat wiring**: `Combat.Encounter` returns an outcome
  (victory/defeat/fled/input-ended); mechanics are unchanged from the
  tested original. Equipped weapon/armor/potions feed in through
  `Inventory`; `--combat-test` preserves the old loop.

## Port order

1. ~~Finish the dungeon in Java first~~ -- done (phase 1 above); phase 2
   content can land in both versions as data.
2. Port data tables and dice; verify with seeded comparisons.
3. Port character generation and combat behind the same line-in/line-out
   contract; reuse the `.char` JSON shape exactly.
4. Wrap it in a Night City terminal UI on the Coding page, linked from the
   project card, with tap-friendly buttons for movement/combat choices so
   it plays well on mobile, not just typed commands.
5. Guest saves in `localStorage`; account saves in the database when logged
   in.

## Known dungeon bugs (fixed in phase 1)

The recovered generator's bugs -- `MakePath` stair-stepping off the grid,
straight sections linking rooms to themselves, hard-coded size 10, rooms
with no contents -- were fixed by replacing generation and `Room`
wholesale in phase 1. The old code is in git history if ever needed.

## Playtest fixes (0.1.1-alpha)

- **Semantic styles**: output lines carry a `util/Style` (title, exit,
  item, currency, enemy, npc, damage taken/dealt, healing, xp,
  command, warning, price). The web terminal maps styles to CSS
  classes; ConsoleIO maps them to ANSI only on VT-capable terminals.
  Meaning is never color-only.
- **Scene flow**: pauses/clears are driven by `GameIO.interactive()`
  and `clearScreen()`; the web UI can render a "continue" affordance
  or auto-advance. Piped input skips pauses entirely.
- **State additions** (all backward-compatible JSON): `bosses_beaten`
  in the .char (merchant tiers), `entered_from` and per-room
  `look_description` / `enemy_attack_bonus` in the .run. Enemies
  store exactly one action (their one weapon).
- **Balance** is documented in docs/BALANCE.md; the port must match
  the enemy d20-attack model and diminishing armor stacking.

## Town overhaul (0.2.0-alpha)

- **Persistent town** is one JSON document (`town.json`): Rose's finite
  stock/till and shipment tier, Elior's account/balance/reserve,
  Erika's inn storage/till, NPC alive/opinion/current HP, per-tile loot
  pools, and town history. The web port stores the same JSON shape in
  localStorage (guest) or the site database (account). See docs/TOWN.md.
- **Currency** is individual coins in five denominations (cp/sp/ep/gp/pp,
  ep = 50 cp), never condensed; transactions move real coins with
  change-making and value conservation (`character/Coins`). Coin piles
  in saves are `{copper, silver, electrum, gold, platinum}` objects.
- **Town map** is hand-authored tile data (`town/TownMap`) reusing
  dungeon movement conventions; character position is `town_tile` in
  the .char. NPC dialogue (`town/TownDialogue`) is data, addressed to
  the character by name only.
- **Manage saves** (title screen: delete character, clear dungeon
  run(s), reset town) talks only to the `savegame/SaveStorage`
  interface. The web port implements that interface over browser
  storage so players get the same menu without deleting app storage
  by hand. Confirmations and warnings live in the menu logic, shared
  by both front ends.


## NPCs, paladins, registry (0.2.1-alpha)

- One NPC ruleset (`game/npc/NpcSheet`): class/level/stats/alignment/
  class-legal gear/one weapon/derived AC-attack-damage/class
  abilities (rage, Second Wind, flurry, paladin pool/smites, sneak
  scaling). Town NPCs are fixed sheets + town.json state; dungeon
  NPCs are seeded per floor, state denormalized into the .run room
  (`npc_*` fields), opinion/history included.
- Registry: `npcs/<id>.npc` JSON sheets (see docs/TOWN.md). Web:
  same records in browser/site storage behind SaveStorage
  (`npcRegistryCount`/`clearNpcRegistry`); returning-NPC draw
  (35%, helped weighted) happens at floor generation/adoption.
- Player paladin resources in .char/run snapshot:
  `lay_on_hands_pool`, `smite_uses`, `greater_smite_uses`
  (-1 = full; old saves default full). Restore on town long rest,
  not on descend. Fallen paladin is derived from alignment.
- Proficiencies (`character/classes/Proficiencies`): 5e gates on
  equip only; illegal equipped gear unequips to pack on load with a
  notice, never deleted. Combat-test loadout is computed, not
  equipped, so restrictions don't apply there.

## Twelve classes, Ali/Mousey, creation, town name (0.3.0-alpha)

Character save gains known_spells, spell_slots_remaining,
feature_uses, arcane_recovery_used, mage_armor (all default-safe
for old saves). Slot tables live in Character.spellSlotsMax; spell
definitions/class lists in magic/Spells.java -- port both as data.
Town save v3 adds ali_stock/ali_till/ali_shipments_delivered,
church_till, and name. Registry sheets gain known_spells and
abilities. Creation stat modes are pure logic in
creation/StatAssignment.java (array consumption, point-buy costs,
auto-assign priorities) with UI in Game; NPC generation is
untouched random. Rest model: inn long rest restores slots/pool/
features/mana, not HP; church healing 1 sp/HP; descend rest heals
HP and refreshes Warlock pact slots only.

## Web port (done)

The TypeScript port lives in `web/` and mirrors the Java packages file
for file. Guest saves are the same JSON documents in `localStorage`
(`rpg:` keys) behind the SaveStorage seam; account/database saves are a
later phase. Word seeds (`?seed=Meadowhelm`) hash identically in both
versions (FNV-1a 64, `util/SeedHash`), and a word seed also names a
brand-new town (`SeedHash.townNameFromSeed`, identical
sanitize/capitalize rules both sides, vectors in the tests): fresh
town or post-reset only, an existing town is never renamed, and
numeric seeds keep the generated name. See `web/README.md` for build
and deploy, `web/PARITY.md` for the parity checklist and evidence.
