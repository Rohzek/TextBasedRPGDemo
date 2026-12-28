# Coin, Grave & Dungeon — web version

> **2026-12-23:** `main` is web-only. The Java version is frozen on the
> `java_version` branch; this document is kept as architecture/save-format
> history. New features land in the TypeScript web version only.

The browser port of the text RPG: same engine, same text, same saves
shapes as the downloadable Java app, rendered as a Night City terminal.
It runs entirely client-side; there is no server component and no
account. Saves live in the browser's `localStorage` under `rpg:` keys.

## Play / deploy

```sh
npm install
npm run build   # typechecks, bundles to dist/rpg.js, copies index.html + rpg.css + font,
                # stamps ?v=<hash> cache-busting URLs into dist/index.html + rpg.css
npm test        # node:test suite (engine parity + UI pure logic)
```

Multiplayer prototype (0.9.0-alpha): see [MULTIPLAYER.md](MULTIPLAYER.md).

Serve the four files in `dist/` (`index.html`, `rpg.js`, `rpg.css`,
`ErikasHandwriting.woff2`) together, always from the same build:
the stamped `?v=` URLs in `index.html`/`rpg.css` are what stop a
browser pairing a fresh page with a stale cached `rpg.js`
from any static host or subfolder. Paths are relative, so
`example.com/rpg/` works as-is. There are no inline scripts or styles,
so a strict CSP such as the following works:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'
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

- **Export saves** — downloads `coin-grave-dungeon-saves.json`, a bundle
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
- **Sheet** (toolbar button, once a character exists) opens the paper
  character sheet as an overlay -- identity, HP/MP/AC/XP, ability
  scores, the paper cut-out figure with equipped gear in slots around
  it, purse/pack, spells, class notes. Typing `character`, `sheet`,
  or `class` (aliases `stats`/`status`) opens it too, instead of
  printing the sheet into the chatbox. It never consumes a turn or a
  prompt: close with the X, Esc, or tapping outside, and the game is
  exactly where you left it. (The downloadable app keeps the printed
  sheet; `talk` still shows an NPC's sheet in town.)
- Town/dungeon scenes have one combined **inventory / equip** button
  instead of separate inventory/equip (and no character button --
  that's the Sheet button now). It opens the equip screen: the pack
  listed in the terminal, equip/unequip rows below, and a paper
  cut-out panel with current HP/AC/gear where the map usually is;
  the map returns when you leave. Typed `inventory` still just lists,
  typed `equip <item>` / `unequip <item>` work as before, and bare
  typed `equip` opens the same screen in town and dungeon.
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
- `src/ui/CharacterSheet.ts` — the paper sheet modal contents and
  inventory cut-out panel (rendered from the engine's
  `CharacterSnapshot`), plus the pure button/command logic
  (`isSheetCommand`, `collapseActions`) its tests pin.
- `src/ui/ErikasHandwriting.woff2` — Erika's handwriting font, used
  only on the paper sheet/panel (see below).
- `src/ui/rpg.css` — Night City terminal theme: dark background,
  cyan/magenta neon, monospace, big touch targets, 16px input text
  (no iOS focus zoom), responsive down to phone widths.

See `CONTRACT.md` for the port-wide rules (async IO, seed hashing,
storage seam) the rest of `src/` follows.

## The handwriting font (swap point)

The paper sheet is set in Erika's own handwriting. Source:
`ErikasHandwriting.otf` (Fontself export, family "ErikasHandwriting",
200 codepoints: Latin letters, digits, common punctuation, Latin-1
accents, curly quotes/dashes). The shipped file is a woff2
conversion/subset made with fontTools, keeping every codepoint the
original has (58 KB OTF -> ~25 KB woff2):

```sh
python3 -m fontTools.subset ErikasHandwriting.otf \
  --output-file=src/ui/ErikasHandwriting.woff2 --flavor=woff2 \
  --unicodes="U+0000-00FF,U+0100-024F,U+2000-206F,U+20AC,U+2122,U+2212" \
  --layout-features='*' --name-IDs='*' \
  --notdef-glyph --notdef-outline --recommended-glyphs
```

To swap in a new version of her handwriting, re-run that conversion
over `src/ui/ErikasHandwriting.woff2` (the build copies it beside
`rpg.css` in `dist/`; `@font-face` in `rpg.css` references it by
relative same-origin URL, family name "Erikas Handwriting", with
cursive/handwriting fallbacks). Note the font has no symbol glyphs
(♥ ★ ⚔ etc.): the sheet renders those few symbols in a fallback
font stack (`.sheet-symbol`) and draws the figure's sword/shield as
SVG, so nothing shows as tofu. If a future export adds symbols,
they will simply start rendering in her handwriting where the
fallback stack is not applied -- check `.sheet-symbol` then.
