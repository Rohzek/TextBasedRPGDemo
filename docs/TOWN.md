# The town (0.4.1-alpha)

The town is a persistent mini-dungeon of eleven tiles, saved in
`town.json` next to the jar. It survives characters, runs, and deaths.
Deleting `town.json` resets it completely — stock, bank, inn storage,
opinions, loot pools, and any NPC who died. That is the only way they
come back. A corrupt `town.json` is backed up to `town.json.corrupt`
and a fresh town starts; it is never silently wiped.

```
               North Street --- Erika's Inn   Graveyard
                    |               |            |
  Ali's Shop --- Alley ------ Town Square --- Market --- Church
                                      |          |
  Rose's Shop -- South Street ---- Well
                     |
                  Town Gate ----- Elior's Bank
```

The graveyard sits beside the church and is entered only through the
church side gate (north from the church). Its random old stones are
generated once per town; every fallen character — and every town NPC
killed — gets a memorial stone with name, class, cause, and record.
`examine gravestones` lists them; `examine <name>` reads an epitaph.
Town reset clears memorials and regenerates the random stones.

Walk with `walk north` / `go` / bare directions / `n s e w`; `back` /
`go back` / `return` / `leave` returns to the last tile (service menus
keep `leave`/`back` as exit-menu). Repeating `back` toggles between
two tiles. At spawn there is no way back yet. Entry
descriptions are concise and say what each place is (Rose's is a
general store: weapons, armor, potions); `look around` is richer and
**persists per character** — once looked at, a tile shows its expanded
description on entry, with dynamic bits (NPC alive/dead, loot, stock)
still current. `examine <thing>` / `x <thing>` / `look at <thing>`
inspects buildings, signs, windows (Rose's shows current stock
highlights), NPCs, features, loot, and exits, in town and dungeon. Each tile says which
direction you came from (the way back) and lists contextual actions.
The dungeon entrance is the town gate tile; a finished run lands you
back there. Your town position persists on the character save
(`town_tile`); new characters, old saves, and anyone who would spawn
inside a dead NPC's building start at the gate.

## Currency

Five denominations, individual coins, **never condensed automatically**:

| coin | value |
|---|---|
| copper (cp) | 1 |
| silver (sp) | 10 cp |
| electrum (ep) | 50 cp = 5 sp |
| gold (gp) | 100 cp = 2 ep |
| platinum (pp) | 1000 cp = 10 gp = 20 ep |

Loot, starting purses, change, and withdrawals keep their exact coins
until a banker converts them. Merchants give accurate change: payment
uses exact coins smallest-first when possible, otherwise breaks the
smallest sufficient higher coin and makes change from the till. The
till is real persistent coins — if it can't make exact change or cover
a sell-back, the transaction is refused in character rather than
creating or destroying value. Every transaction conserves total value
(unit-tested).

**Weight:** 50 coins of any denomination = 1 pound. Inventory shows
purse coin count/weight and total carried weight. (No encumbrance
penalties; there never were any.)

Old saves migrate losslessly: `electrum` defaults to 0, old run-save
coin amounts become the highest-denomination breakdown of the same
value.

## Rose the Merchant (southwest)

Finite stock. Buying depletes quantities; selling adds to
them — across characters. Every **2 completed runs or 2 new
characters** (counters in the town save; a death counts as a run)
Rose turns her shelves over: all old stock is cleared — including
anything sold to her — and replaced with all-new finite stock
shuffled from her tier-unlocked pool, gear/food/consumables
included; her till is preserved and Erika's inn menu refreshes at
the same moment. See docs/ITEMS.md. Opening stock is basics (10 lesser potions of
each kind, 3 daggers, 2 shortswords, single leather pieces, 2 wooden
bucklers). Better stock arrives as **one-time shipments** when the
town's best-ever boss count crosses thresholds (the old merchant tiers,
made persistent and finite): after boss 1, small potions and exactly
**one longsword**; after boss 2, studded leather and an iron buckler;
after boss 3, iron and a Longsword+1. When it's sold, it's gone unless
someone sells Rose another. She buys at 50% of value (opinion-adjusted)
and sells at value (opinion-adjusted), paid in real till coins.

## Elior the Banker (southeast, by the gate)

- **Conversion** needs no account: `convert all` turns your whole purse
  into highest denominations; `convert 1 pp to ep`, `convert 100 sp to
  gp`, `break 1 gp into sp` do exact swaps against his reserve. He does
  not round. If his reserve is short on a denomination, he says so.
- **Account access**: 5 gp **per character** (like Erika's inn room;
  flag on the .char). `deposit 10 gp`, `deposit all`, `withdraw 5 ep`,
  `withdraw all`. The balance is individual coins, survives death, and
  keeps earning interest regardless -- but each new face pays Elior
  the 5 gp access fee before drawing on what earlier faces stored.
  Characters Elior already knew before this rule keep their access. Withdrawing denominations the balance doesn't hold pays the same
  value, breaking coins against the reserve.
- **Interest**: the stored balance earns **2% per boss floor
  cleared** (paid when you descend or leave after the boss;
  exact coins rounded down, min 1 cp at a 50 cp balance, capped
  5 gp per clear). The transaction prints when paid and Elior
  leaves a note with the delve's total on your return. See
  docs/QUESTS.md.

## Erika the Innkeeper (northeast)

The room upstairs costs **2 gp per character**, for that character's
lifetime (flag on the `.char`; future characters pay again). `store
<item>` / `retrieve <item>` move pack items (unequip first). Stored
items persist across characters, runs, and permadeath — a new character
who rents the room inherits whatever the last one left.

## The NPCs

Each has a real character sheet (`examine` / `sheet` shows it; `talk`
opens a conversation, below), wears
decent gear, and fights like it -- major challenge, major reward
(gear lands in the tile loot pool on death). AC/attack/damage derive
from gear + stats + level, player formulas. One weapon each.

| NPC | Sheet | Gear | AC/Atk/Dmg | Gear value |
|---|---|---|---|---|
| Rose | L5 Half-Elf Rogue, Chaotic Neutral, HP 42 | Shortsword+1, studded leather breastplate/greaves/boots, small potion | 18 / +5 / 1d6+1+3, sneak +3d6 first hit | 52 gp |
| Elior | L6 Dwarf Fighter, Lawful Neutral, HP 52 | Mace+1, iron breastplate/greaves, leather heater shield, potion | 18 / +6 / 1d6+1+3, Second Wind 1d10+6 | 85 gp |
| Erika | L5 Human **Paladin**, Lawful Good, HP 44 | Longsword+1, iron breastplate/greaves, leather kite shield, holy symbol, potion | 18 / +5 / 1d8+1+3, smite +2d8, Lay on Hands pool 25 | 128 gp |

Erika uses the same paladin rules as player paladins at level 5
(pool 25, 4 smites + 2 greater); her AI spends at most one smite and
10 pool per fight, remainders persist in town.json until she rests
(run ends / character death also restores NPC HP). Chip damage and
resource drain persist within a town stay. A Fallen Paladin player
gets specific dialogue from Erika and -5 opinion on first sight.

Town saves migrate: v1 (0.2.0) town.json loads without reset --
stock/opinions/deaths/loot pools untouched, dead stay dead, living
NPCs get the new sheet/gear, current HP clamped to the new max.
Dialogue state (v4: per-NPC visits, topics discussed, and the
kind/rude anti-farm record) defaults empty on older towns; registry
sheets and run saves likewise default it, and older dungeon sheets
derive their personality traits from their stable ID.

## Conversations

`talk` (or `talk to Rose`, `speak with Lamp`, ...) opens a real
conversation instead of a one-liner. The greeting knows the visit
count for this character, the opinion tier, whether the face is new
after a death, and reacts to wounds, gear, level, race/class
kinship, alignment, and a fallen paladin. Topics, by number or
keyword (`ask Rose about dungeon`, `talk to Elior about bank`,
`ask about gossip`): themselves, their service/trade, town gossip,
dungeon rumors (with a true, state-tied hint -- next shipment,
wounds, potions, gear), opinions of the other NPCs (`ask about
Elior`), recent events (memorials, deaths, bosses, shipments, Lamp
gifts, opinion), their sheet, and goodbye. Every topic branches:
ask deeper, answer kind, keep it neutral, or answer rude. Kind is
+1 opinion and rude is -2, each only once per character per NPC per
topic and bounded (kind stops at +10, rude at -20), so conversation
warms or sours but cannot farm fond/furious -- deeds do that.
Services stay reachable from inside the conversation (`shop`,
`bank`, `inn`, `spells`, `church`, `give coin` for Lamp) and from
their menus unchanged; `talk` inside a service menu converses and
returns there. On the web, topics and responses are the talk
button's ask popup; in Java they are numbered. Dead NPCs never
talk. Unlisted `steal`/`attack`/defuse are unchanged and get no
buttons.

Dungeon NPCs converse too: generated personality traits (temperament,
habit, values, shown on their sheet) and a home town, topics for why
they are down here, what they have seen (the true boss hint), home,
a warning, themselves, and what they remember. Returning NPCs greet
and answer from remembered helped/healed, robbed, or attacked
history. First-talk benefits (prisoner potion, pilgrim water, ghost
XP, rival coins, wounded heal/give-potion options) fire exactly
once on opening, as before; hostile NPCs still refuse.

## NPC registry (npcs/)

Every generated NPC gets a human-readable JSON sheet in `npcs/`
(`town-rose.npc`, `town-elior.npc`, `town-erika.npc`, `npc-<id>.npc`
for dungeon NPCs): stable ID, race/class/level/alignment/stats/HP/
gear/coins/opinion, history flags (helped/healed/robbed/attacked/
harmed), alive/deceased, last seen, last character met. `town.json`
remains authoritative for town services/state; town sheets are
synced mirrors on load/save. Dungeon NPC sheets are authoritative
for identity/memory between runs (see below). Manage saves ->
**clear npc registry** deletes all sheets (warned/confirmed): dungeon
NPCs are forgotten forever; town sheets recreate from town.json;
the town itself is not reset. Resetting the town revives town NPCs
and rewrites their sheets but keeps dungeon NPC memory.

## Dungeon NPCs: same rules

Dungeon NPCs (prisoner, pilgrim, ghost, rival, wounded adventurer)
each get a seeded class from the five, level scaled to floor, stats,
alignment, class-legal gear,
one weapon, purse, opinion, and class abilities in combat:
Barbarian rage at half HP (+2 damage, weapon damage halved),
Fighter Second Wind, Monk Flurry of Blows, Paladin Lay on Hands/
Divine Smite parity (fallen = necrotic), Rogue sneak attack scaling
with level. `talk` opens a conversation (above); its sheet topic
shows the sheet. Unlisted `steal`
and `attack` work exactly as in town; defuse in combat costs
opinion; opinion gates their help/rewards/dialogue. Death puts gear
+ purse (+ wounded reward) in the room loot pool, never auto-taken,
and marks the registry sheet deceased -- dead NPCs never return.

On floor generation each NPC room has a 35% chance to draw a
returning living dungeon NPC from the registry instead of someone
new: helped/healed NPCs are weighted likelier and friendly,
robbed/attacked ones return wary. They remember opinion and
history, are fourth-wall aware, and address the character by name.
State persists in the .run during the run and writes back to the
sheet file as it changes.

**Wounded adventurers** are a weighted NPC-room variant (never
start/boss): talk reveals the injury and its options; `heal`
(paladin Lay on Hands,
choose amount; fallen flavor differs), `give potion` (weakest
healing potion), or leave them and return later in the run. Full
heal: seeded reward (individual coins, often an item, boss hint),
+25 XP/floor, NPC departs and may return in a later run. Partial
heal stabilizes: half the coins + hint, they remain for more help.
Steal/attack/defuse apply as for any NPC.

They know. Their dialogue remembers prior characters' deaths, debts,
and habits — but they only ever address the current character by the
current character's name. Opinion of "you" persists across characters
and moves prices: fond (≥20) −5% prices / 55% sell-back; neutral list /
50%; wary (−1..−19) +10% / 45%; hostile (−20..−49) +25% / 35%; furious
(≤−50) +50% / 25%. Bank/inn fees scale the same way; conversion is free
unless opinion is −20 or worse (5% fee on `convert all`).

Unlisted options, discoverable by typing, only on their tile:

- **`steal`** — stealth check (d20 + Dex, rogues add proficiency) vs a
  per-NPC DC (Rose 14, Elior 13, Erika 12, +1 per 10 negative opinion).
  Success takes real coins and/or an item (Rose: till coins or shelf
  stock; Elior: vault/account coins; Erika: inn storage or till).
  They notice eventually: opinion −10 even on success. Failure:
  opinion −20 and combat.
- **`attack`** — outright. Opinion −30 and combat.
- **Defuse** (in NPC combat) — persuasion check (d20 + Cha +
  proficiency) vs DC 12 + negative-opinion and damage-dealt scaling,
  +2 per retry. Success ends the fight; opinion −15 and prices rise.
  Failure wastes the turn. Fleeing town combat: opinion −10, they
  remember, services continue at markup.
- **Killing** an NPC is permanent. Nothing is auto-looted: gear, coins,
  store stock and till, vault contents **including the stored bank
  balance**, and inn storage all go into that tile's persistent **loot
  pool**, shown in the tile description, staying across characters and
  deaths until taken piece by piece (`take <item>`, `take coins`,
  `take all`; name matcher applies). Their services are gone forever —
  empty shop, dark bank, quiet inn — until `town.json` is deleted.
- Dying to an NPC in town is permadeath like anywhere else. The town
  persists, notes the death, and NPC wounds heal while the next
  character is rolled up (also after a dungeon run ends).

Flavor tiles: read the notice board at the gate, drink at the well,
read the gravestones, browse the shuttered market stalls.

## The town has a name (0.3.0-alpha)

Every town is generated with a fantasy name (Thornwick, Emberfall
style, syllable-built, seeded) when it is created, persisted as
`name` in town.json, and shown in tile titles, the window title, the
gate sign ("WELCOME TO ..."), and NPC dialogue. Towns saved before
names existed get one generated on first load and keep it forever;
resetting the town makes a new town with a fresh name. The map is
now 13 tiles: Ali's Spell Shop west of the Alley, the Church east of
the Market Stalls. No NPC tile touches another NPC tile.

## Ali the Spell Merchant (west)

Elf Wizard 6, Neutral Good, HP 32, quarterstaff and spellbook, no
armor (AC 12 -- fragile, and the spellbook is the prize). `spells`
lists finite scroll stock, one per spell at first: cantrips 5 gp,
1st level 10 gp, 2nd 25 gp, 3rd 50 gp (opinion-adjusted, exact
coins/change from her till). Learning is permanent and decrements
stock; better shipments (2nd/3rd level, a few repeats) arrive at
the same boss thresholds as Rose's. She refuses spells not on your
class list or above your slot level; non-casters may browse. There
is no consumable scroll-casting -- learning only (veto point).
Killing Ali loots her till and gear; the scroll stock burns with
the shop's magic and does not drop as loot (veto point).

## Mousey the Cleric (east, the Church)

Halfling Cleric 5, Lawful Good, HP 38, mace+1, studded leather,
heater shield, holy symbol. **Leaving the dungeon no longer
insta-heals** and entering wounded warns you. Church healing is
1 sp per HP before opinion adjustment (`heal` or `heal <hp>`),
paid in exact coins into the donation box. The inn long rest
(room access required) restores spell slots, Lay on Hands pool,
smite uses, feature uses, and mana -- but not HP. HP returns via
Mousey, potions, healing spells, Lay on Hands, or the descend
rest heal. If Mousey dies, church healing is permanently gone
(veto point). Ali and Mousey follow every town NPC rule: sheets in
`npcs/`, unlisted steal/attack, defuse, opinion, permanent death,
tile loot pools, fourth-wall dialogue. Town save is v5 (see
below); older towns migrate in place (new tiles/NPCs/stock
appear, HP and everything else untouched).

## Skye the Recovery Broker (the gate) and the bounty board

Skye (non-binary, they/them) keeps a blanket stall at the town
gate and in the dungeon entrance room of every floor: returning
there mid-run to talk or buy does not end the run. Before anyone
has died they sell exactly one Lesser Potion of Healing (finite;
restocks when a new run begins and the blanket is bare). On
permadeath, what the dead character carried — pack plus equipped
gear, quest items excluded, plus one potion — becomes Skye's
finite stock at 150% of value (opinion tiers on top), replacing
any unsold prior stock; the dead character's coins are Skye's
finder's fee. Inn storage and bank balance are never touched.
Killing Skye pools stock, till, and gear at the gate and ends
buyback permanently.

The gate notice board is also the bounty board: 4 postings from
every NPC (Skye included), `accept` at the gate, `quests` for the
journal, `turn in` to the giver in person. Rewards are exact
coins plus diminishing opinion, so fond (+20) is reachable by
helping people, not by farming. Full rules and veto points:
[docs/QUESTS.md](QUESTS.md). Town save is v5; older towns migrate
in place (fresh board, Skye alive with one potion, everything
else untouched).

## Rooftops and town animals (town save v7)

Five buildings are climbable -- Rose's Shop, Erika's Inn,
Elior's Bank, Ali's Spell Shop, and the Market Stalls (their
awnings) -- via `climb up` / `climb down` typed commands or the
matching buttons. Each roof is its own tile sharing the
building's map cell: the map icon gains a `^` and an up/down
exit once discovered, and standing on a roof labels the cell
with the rooftop name. The church roof is steep slate under a
spire and cannot be climbed; trying gets a flavor refusal
(Mousey: "No."). Lamp stays at street level by design -- he
watches the rooftops from below and is the best cat-clue
source for a rooftop hiding spot.

`search` on a roof finds one finite, seeded thing per roof per
Rose-restock cycle: bird-dropped coins (3-18 cp, 0-2 sp, exact
denominations), a kid's forgotten small item (cheese, dried
fruit, chalk, candle, ball bearings, rations), or both.
Re-searching the same cycle finds pigeons; Rose's restock
(every 2 completed runs or 2 new characters) refreshes every
roof. Searched state persists in the town save (v7:
`rooftop_searched`); older towns migrate in place.

One or two named animals are out in town at a time. Major, the
grey tabby alley cat, is the permanent regular -- he is the
decoy alley cat, named, owned by nobody officially, and
explicitly not anybody's lost quest cat. One guest (Stella,
Winnie, Lugnut, Simba, Kovu, Biscuit, Captain -- cats and dogs
with personalities, owners, and favorite spots; cats include
rooftops, dogs stay street-level) rotates: owners reclaim
them, another escapes, on every completed run, every genuinely
new character, and every 18 town steps of passing time. The
pattern keeps 1-2 animals out and never repeats the same guest
twice in a row; rotation news rides along with the next tile
description. `pet <name>` (button or typed; bare `pet` and
species work too) raises affection at most once per animal per
character per rotation -- petting is for joy, not farming --
with lines that warm as affection grows. Animal state and
per-character affection persist in the town save (v7:
`animals`).
