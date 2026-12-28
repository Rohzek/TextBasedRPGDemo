# Coin, Grave & Dungeon

A text-based fantasy RPG dungeon crawler, originally written in Java around
2018, lost, rediscovered on an old Raspberry Pi, and decompiled back to life.
It is now a **web game**: TypeScript in [`web/`](web/), playable in the
browser on [rohzek.com/rpg/](https://rohzek.com/rpg/).

> **The Java version lives on the `java_version` branch**, frozen as the
> downloadable reference implementation (Java 17+, jar + launchers).
> `main` is web-only going forward; new features land in the TypeScript
> version.

As of 0.7.0-alpha the dungeon is playable: character generation (race, age,
gender including Non-Binary, any of the twelve 5e classes, god, alignment,
languages, and ability scores you place yourself), a persistent town with
its own generated name that you walk around tile by tile (Rose the Merchant,
Elior the Banker, Erika the Innkeeper, Ali the Spell Merchant, Mousey the
Cleric, Lamp the Drunk, Skye the Recovery Broker, Mayor Liefling (house sales, upgrades, free town moves), and Ben the Blacksmith (weapon/armor/shield refinement) -- who remember every
character you've ever been), bounty-board quests at the town gate, bank
interest per floor cleared, and randomly generated dungeon floors you explore
Zork-style -- vivid room descriptions (dark rooms stay terse until lit),
hidden loot, feature interactions, NPCs, and a boss guarding the way out.
Permadeath is real: your character dies, the town remembers, and Skye sells
their gear back to your next character.

0.6.0 adds Wickhin the Retrainer (change class or shuffle abilities,
health untouched), Lawrence and Holo's market duo every other day,
restocking by in-game days, market-aware Skye pricing, Ali's elemental
weapon enchants, dungeon merchants, light progression (placed candles,
carried torches and lanterns), MP spell-boosting and feature recharge,
a wounded ally who meets you at the boss, starting-floor choice,
discard-anything with floor persistence, and Mousey's Second-Chance
Charm: carry one, and at 0 HP it breaks instead of you, reviving you
in place at 25% HP (100 gp donation once per character; Skye restocks
one expensively). Tent and bedroll each rest once per run, one free
throwable opens combat, and sleeping passes real town time. See
[docs/V060.md](docs/V060.md) for the design defaults.

0.5.1 adds Ben the Blacksmith and his forge (refine weapons, armor, and
shields to +3; basic metal gear at specialist prices), a forest that rolls
its size (4x4 to 11x11) with impassable thickets and boulders, fishing by
hand, scavenged stick rod, or tackle at deep-enough water, look/examine and
ruin/campsite loot in the woods, and a sun/moon time-of-day icon (hidden
once you commit to the dungeon).

0.5.0 adds seed-randomized town layouts, soft time of day, a purchasable
home plot (garden/orchard/interior, ~500 gp), enchanted woods to hunt and
forage in, known-recipe cooking, deeper enemy tiers, NPCs who level ahead
of you, and Major the alley cat -- always in his alley, always pettable.

See [docs/TOWN.md](docs/TOWN.md) for town/currency/NPC rules,
[docs/QUESTS.md](docs/QUESTS.md) for quests, Skye, and bank interest, and
[docs/ITEMS.md](docs/ITEMS.md) for the item catalog and Rose's restocking.

## Play

Open [rohzek.com/rpg/](https://rohzek.com/rpg/) -- optionally with a word
seed, e.g. `?seed=Meadowhelm`, which also names a fresh town. Guest saves
live in the browser; logged-in rohzek.com accounts sync saves to the server.

## Develop

```
cd web
npm install
npm test          # typecheck + full test suite
npm run build     # dist/ bundle (rpg.js, rpg.css, index.html, font)
```

The bundle is static and CSP-clean; the website copies `web/dist/` into
`Frontend/public/rpg/`. See [web/README.md](web/README.md) and
[docs/WEB_PORT.md](docs/WEB_PORT.md) for architecture and save format.
