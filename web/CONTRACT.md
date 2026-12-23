# Web port contract (all porting agents read this first)

Source of truth: Java in `../src/com/rohzek/rpg/**` (main @ PR #11 merged).
Feature freeze: port exactly, same text strings, same numbers, same JSON
save shapes. Word seeds are the one addition (see SeedHash below).

## Layout / naming
- TS mirrors Java packages: `web/src/<same relative path>.ts`
  e.g. `src/com/rohzek/rpg/game/Combat.java` -> `web/src/game/Combat.ts`,
  `src/com/rohzek/rpg/util/Rng.java` -> `web/src/util/Rng.ts`,
  `src/com/rohzek/rpg/RPGGame.java` -> `web/src/RPGGame.ts`.
- Keep class names, method names (including PascalCase like `Type`, `Roll`),
  field names, and enum member names identical to Java.
- Imports use explicit `.js` extension (NodeNext): `import { Rng } from "../util/Rng.js";`
- Named exports only. One Java file = one TS file, same basename.
- Java `enum` -> TS string enum or const object + type; member access `Style.TITLE` must work.
- Java static fields/methods -> TS static. Java `List<T>` -> `T[]`, `Map` -> `Map`,
  `Set` -> `Set`. Java `long` that can exceed 2^53 (seeds) -> `bigint` ONLY in
  Rng/JavaRandom/SeedHash internals; everywhere else `number`.
- Gson JSON: plain objects; preserve exact key names and value shapes from
  Save/Load/RunSave/Town/NpcRegistry/Settings Java code. `JSON.parse/stringify`.

## Async IO (the big transform)
- `GameIO.readLine(): Promise<string | null>`; print methods return `Promise<void>`
  (typewriter rendering is async in browser).
- `Typewriter.Type(...)`, `TypeInstant`, `TypeAtSpeed` etc: `async`, return Promise<void>.
- EVERY function that (transitively) prints or reads becomes `async` and callers `await`.
  Pure logic (dice, generation, currency math, parsers, data tables) stays sync.
- When unsure: if a Java method calls Typewriter/GameIO/SettingsMenu/Combat/Game
  scene methods, it is async in TS. Mark it async even if your file's callers are
  in another agent's file — contract is: IO-touching = async.
- Pauses: Java `pause()`-style helpers await readLine when interactive.

## Randomness parity
- `util/JavaRandom.ts` replicates java.util.Random exactly (48-bit LCG,
  next(bits), nextInt(bound) incl. power-of-two fast path and rejection loop,
  nextInt(), nextLong(), nextDouble(), nextBoolean()). BigInt internally.
- `Rng` mirrors Java Rng API: `seed(n: number|bigint)`, `random()`, `dice()`,
  `nextInt(bound)`, `roll(notation)`. Dice/Die port from Java but draw from JavaRandom.
- Seeded Java vs TS must produce identical sequences. This is tested.

## SeedHash (word seeds, new in both versions)
- `util/SeedHash.ts` + Java `util/SeedHash.java`, identical algorithm:
  FNV-1a 64-bit over UTF-8 bytes of the trimmed string.
  offset basis 14695981039346656037 (0xcbf29ce484222325), prime 1099511628211
  (0x100000001b3), result interpreted as signed 64-bit.
  TS: `seedFromString(s: string): bigint`. Java: `SeedHash.fromString(String): long`.
- Numeric seed strings that parse as Java long keep numeric value (incl. negative);
  anything else (words, huge numbers) hashes. Empty -> friendly error, no crash.

## Storage seam
- Java SaveStorage only covers manage-saves + settings; character/run/town/npc
  document IO is scattered through Save/Load/RunSave/Town/NpcRegistry file code.
  TS `util/savegame/SaveStorage.ts` interface = Java methods PLUS document methods:
  `readCharacter(name): string|null`, `writeCharacter(name, json)`,
  `readRun(name): string|null`, `writeRun(name, json)`, `deleteRun(name): boolean`,
  `readTown(): string|null`, `writeTown(json)`,
  `readNpc(id): string|null`, `writeNpc(id, json)`, `npcIds(): string[]`,
  `deleteNpc(id): boolean`, `backupCorrupt(kind, name, json): void` (Java backs up
  corrupt town etc; web keeps a `rpg:backup:...` key).
  Singleton: `export const Storage = { current: SaveStorage }` in SaveStorage.ts;
  default MemorySaveStorage; main.ts swaps in LocalStorageSaveStorage.
  ALL ported code reads/writes documents ONLY through Storage.current.
  AppPaths.java is NOT ported (no filesystem); replace its uses with Storage.
- Implementations: `LocalStorageSaveStorage` (browser, keys prefixed `rpg:`),
  `MemorySaveStorage` (tests). Same JSON document shapes as files.

## UI
- `src/main.ts` entry: reads `?seed=` query (word or numeric), wires TerminalIO.
- `src/ui/TerminalIO.ts` implements GameIO: typewriter per Settings speed,
  semantic Style -> CSS class `style-title` etc, clearScreen, setTitle -> document.title,
  readLine resolves on Enter / button tap; press-enter pause = Continue button + Enter.
- Tap buttons: engine exposes current action hints? Keep simple: TerminalIO renders
  a button row the Game/Exploration/Town code can set via optional GameIO extension
  `setActions?(actions: string[])` — buttons submit that exact command string.
  Where Java prints action lists, also call setActions with the commands.
  (If a subsystem doesn't wire buttons, text input still works; wire the obvious ones:
  directions/back/look/search in exploration+towm, combat choices, menu numbers.)
- No inline scripts/styles in index.html (CSP); external rpg.js + rpg.css only.

## Tests
- `web/tests/*.test.ts` using node:test + node:assert, compiled by tsc, run `npm test`.
- Port relevant Java tests; add seeded parity vectors (JavaRandom sequence for
  seed 42 etc — generate expected values by running Java, hardcode them).

## Rules for agents
- Only write files in your assigned set. If you need a type from another file,
  import it per this contract (it will exist); note assumptions in your report.
- `cd web && npx tsc -p tsconfig.json --noEmit` will fail until all files land;
  check your own files with `npx tsc --noEmit --strict --target es2022 --module nodenext --moduleResolution nodenext --lib es2022,dom <your files>` and report remaining cross-file errors separately from your own.
- No new runtime dependencies. DevDeps only typescript+esbuild (already installed).
- Preserve Erika's text verbatim, including punctuation and :3 where present.
