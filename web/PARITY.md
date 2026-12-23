# Parity checklist (Java 0.3.0-alpha @ PR #11 -> web)

> **2026-12-23:** `main` is web-only. The Java version is frozen on the
> `java_version` branch; this document is kept as architecture/save-format
> history. New features land in the TypeScript web version only.

Feature freeze: the web port matches the downloadable game, plus word
seeds in both. Java is the reference implementation.

## Evidence
- 96/96 web tests (`cd web && npm test`): JavaRandom seeded vectors
  generated from OpenJDK 17, SeedHash FNV-1a vectors, dungeon
  generation properties over 1000 seeds, currency exactness/change,
  save/load + run/town/registry roundtrips with exact JSON shapes,
  combat transcripts, town finite stock/opinion/Lamp wander seeded
  vs Java, dynamic text tiers, units, UI helpers, scripted
  create -> town -> quit and manage-saves flows.
- Seeded dungeon generation byte-identical to Java for seeds
  0/42/123456789/-7/20261222 (rooms, exits, contents, descriptions).
- Golden transcript: same scripted inputs, `--seed 42` Java jar vs
  TS engine (create classic dwarf fighter -> town -> look around ->
  north -> back -> save and quit -> quit): identical text except
  blank lines (Java prints extra empty Type() lines).
- Browser (headless Chromium, desktop 1280 + mobile 390):
  `?seed=Meadowhelm` create -> town (Pinestead), look/north/back/
  examine, enter dungeon, direction tap-buttons, quit mid-run,
  reload -> load character (localStorage persistence). No page
  errors (favicon 404 standalone only).
- Bundle: rpg.js 313 KB minified, ~95 KB gzip. Static files only.

## Parity
- Creation: rolled array/standard/point buy/classic, age choice,
  racial bonuses, half-elf prompts, starting spells, fallen-paladin
  warning, dagger + randomized currency, summary accept/reject.
- Classes/spells: all 12, proficiencies, simplified spellcasting,
  signature features, paladin pool/smites.
- Town: 13 tiles, Rose/Ali finite stock + shipments, Elior bank,
  Erika inn storage/rest, Mousey healing (no insta-heal), Lamp
  wandering/gifts/hints, opinion/markup, steal/attack/defuse,
  NPC conversations (greeting by visits/opinion/wounds/gear/level/
  race/class/alignment/fallen; topics + deeper/kind/neutral/rude
  follow-ups; capped anti-farm opinion; ask-popup topic buttons;
  service shortcuts; dialogue state persisted + migrated),
  kill = permanent + tile loot pool + gravestone, church graveyard
  with memorials, examine scenery, back shortcut, notice board.
- Dungeon: seeded winding generation, dead ends, weighted contents,
  features, NPC encounters (conversation topics: why/seen/home/
  warning/self/memory, generated traits, returning helped/robbed/
  attacked memory, heal/steal/defuse), combat (enemy d20 model,
  armor stacking), boss,
  descend (25% rest) or leave, permadeath deletes character+run,
  run save/resume/abandon.
- Settings: text speed presets/custom, color, imperial/metric,
  dynamic text tiers; main-menu + unlisted commands; persisted.
- Manage saves: delete character, clear run(s), reset town, clear
  NPC registry, typed confirmations.
- Presentation: semantic styles as CSS, typewriter, press-enter
  pauses (Continue button), screen clears, tap buttons for
  menus/directions/services/combat, mobile layout, aria-live.
- Seeds: numeric and word seeds, `?seed=` shareable link + copy
  button; identical hash + Random sequence as Java. A word seed
  also names a brand-new town (fresh/reset only, never renames an
  existing town, numeric keeps generated), identical
  sanitize/capitalize vectors in both test suites.
- Saves: same JSON shapes as .char/.run/town.json/npcs/settings in
  localStorage (`rpg:` keys); export/import bundle in toolbar.

## Known gaps / later phases
- Account (rohzek.com login) database saves: not yet; guests only.
  SaveStorage seam is ready for it.
- Run `seed` stored as JSON number: seeds beyond 2^53 lose integer
  precision in the .run document (gameplay RNG itself is exact
  64-bit; only the stored copy is rounded).
- Combat-test mode reachable via `?combat-test` (no menu entry,
  same as the jar flag).
- Blank-line differences vs console transcript (cosmetic).
