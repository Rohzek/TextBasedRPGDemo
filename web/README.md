# TextBasedRPGDemo — web version

The browser port of the text RPG: same engine, same text, same saves
shapes as the downloadable Java app, rendered as a Night City terminal.
It runs entirely client-side; there is no server component and no
account. Saves live in the browser's `localStorage` under `rpg:` keys.

## Play / deploy

```sh
npm install
npm run build   # typechecks, bundles to dist/rpg.js, copies index.html + rpg.css
npm test        # node:test suite (engine parity + UI pure logic)
```

Serve the three files in `dist/` (`index.html`, `rpg.js`, `rpg.css`)
from any static host or subfolder. Paths are relative, so
`example.com/rpg/` works as-is. There are no inline scripts or styles,
so a strict CSP such as the following works:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:
```

## URL parameters

- `?seed=<word or number>` — reproducible run. Word seeds are hashed
  (FNV-1a 64, see `src/util/SeedHash.ts`); numeric seeds keep their
  value, matching `--seed` in the downloadable app. When a seed is in
  the URL, the toolbar shows it with a **Copy seed link** button for
  sharing that exact run. No seed parameter means an unseeded run,
  same as launching the jar without `--seed`. A word seed also names
  a brand-new town: `?seed=Meadowhelm` founds Meadowhelm (existing
  stored town keeps its name; resetting the town lets the seed name
  the new one; numeric seeds keep the generated name).
- `?combat-test` — the original spawn-any-enemy combat test loop,
  same as `--combat-test`.

## Saves: export / import

Because saves are per-browser `localStorage`, the toolbar has:

- **Export saves** — downloads `text-based-rpg-saves.json`, a bundle
  of every `rpg:` entry (characters, runs, town, NPCs, settings).
- **Import saves** — pick a bundle file; after a confirmation it
  replaces all current `rpg:` entries and reloads. Files that are not
  bundles this game exported (wrong shape, foreign keys, non-text
  values) are rejected with a message and nothing is touched.

Export before clearing browser data, and to move a character between
phone and desktop.

## Controls

- Type commands and press Enter (or Send), or tap the action buttons
  the game offers for the current scene. Buttons submit the exact
  command string, so typed and tapped play are identical.
- "Press Enter to continue..." pauses get a big **Continue** button.
- Tap/click the terminal text to finish the line being typed.
- Text speed, color, dynamic text, and units are the in-game settings
  (`settings` command), same as the downloadable app. Color off
  renders all text in the default color; meaning is never carried by
  color alone.

## Layout of the shell

- `index.html` — static page shell: toolbar, terminal log
  (`role="log"`, `aria-live="polite"`), action-button row, command
  form. No inline script/style.
- `src/main.ts` — entry point: parses `?seed=` / `?combat-test`,
  swaps in `LocalStorageSaveStorage`, wires `TerminalIO` into
  `RPGGame`, and owns the toolbar (seed link, export/import) so
  browser chrome stays out of the engine.
- `src/ui/TerminalIO.ts` — the `GameIO` implementation: typewriter
  rendering at the Settings speed, semantic `Style` → CSS class
  mapping, tap buttons via the optional `setActions` extension,
  Continue button for press-enter pauses, input echo, auto-scroll.
  Also exports the pure helpers `main.ts` and `tests/ui.test.ts` use
  (style mapping, launch params, save-bundle encode/decode).
- `src/ui/rpg.css` — Night City terminal theme: dark background,
  cyan/magenta neon, monospace, big touch targets, 16px input text
  (no iOS focus zoom), responsive down to phone widths.

See `CONTRACT.md` for the port-wide rules (async IO, seed hashing,
storage seam) the rest of `src/` follows.
