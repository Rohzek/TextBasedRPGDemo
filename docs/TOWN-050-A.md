# Town 0.5.0 (part A): layout, mayor, house, time, Major

## Major and the guests

Major the alley cat is anchored in the alley — always present,
pettable, and feedable there, never wandering, never duplicated,
and not part of the rotating guest pool. One or two guest animals
wander the rest of town (never the alley, never interiors),
rotating on runs, new characters, and passing town time.

Feeding (`feed major`, `feed cat rations`, button): consumes one
rations/food item from your pack. Affection rises at most once
per animal per character per rotation (separate from petting, so
pet + feed can each count once), capped at 12. Mousey, who feeds
Major herself, approves: her opinion +1 at most once per
character per rotation, and at most +10 per character ever from
feeding. Feeding again in the same rotation still consumes food
and reads warmly, but gains nothing.

## Seed-randomized layout

The skeleton (gate, streets, square, alley, market, well, flower
garden, woods edge) keeps its shape; the seed deals Rose's shop,
Elior's bank, Erika's inn, Ali's spell shop, and Mousey's church
onto five building plots, picks spots for the mayor's hall and
house plot, tucks the graveyard beside the church (reachable
only through it), puts back alleys behind the two shops, and
picks description variants. No two NPC buildings share a wall.
The gate is always the dungeon entrance; roofs follow their
buildings. Layout is generated once from the town name and
persisted in the town save (v8 `layout`).

New tiles: `mayor-hall`, `flower-garden`, `woods-edge`,
`house-plot`, `home-garden`, `home-orchard`, `home-interior`,
`shop-back-alley`, `spell-shop-back-alley`.

## Mayor Liefling

He/him, always. His race and class are dealt fresh at town
founding and redealt on every move; name, office, memory, and
opinion persist. Full town-NPC treatment: sheet, opinion,
steal, attack, defuse, dialogue/conversation. Services at the
hall: buy the house plot (~500 gp, opinion-scaled), buy
upgrades, and move town — **free, any time, same town name**.
Moving rerolls only layout/descriptions and the mayor's
race/class; NPC memory/opinion/life, stock, bank, storages,
graveyard, home, quests, animals, loot, and time are preserved.

## House

The plot is visitable/examinable before purchase; garden,
orchard, and interior open once owned. Ownership, upgrades,
storage, and crops persist in the town save and outlive
characters. Upgrades (mayor, coin costs): bed (50/150 gp),
kitchen hearth (75, cooking flag), storage (100/250, chest
20→50→120), garden beds (60/140, 4→8), orchard trees (90/200,
3→6), porch (40), furnishings (80). Resting heals by bed level
(floor 25%, bed half, feather bed full), a real bed refreshes
spells, and time advances to dawn. Planting is free once
beds/trees exist; crops grow with town time (berries 18 ticks,
grain 24, herbs 12, apples/pears 36) and harvest free.

## Soft time

Phases dawn → morning → noon → afternoon → dusk → night, six
town actions per phase. Moving around town ticks it, a dungeon
run advances half a day, resting at home advances to dawn.
Phases flavor descriptions, NPCs, and animals. **Nothing ever
closes.**

## Migration (pre-0.5.0 saves)

Town save v8 stamps `features_updated`. A pre-0.5.0 town loads
exactly as it was — legacy layout, new tiles unreachable,
everything preserved — and the **main menu** (non-blocking,
ignorable, old saves only) offers the one-time "update town
features" soft regeneration. Accepting touches only layout,
descriptions, and the new tiles; it does not touch NPC
memory/opinion, stock, bank, any storage, graveyard, or home.
Fresh towns are born updated and never see the option.
