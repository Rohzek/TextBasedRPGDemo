# The town (0.2.0-alpha)

The town is a persistent mini-dungeon of eleven tiles, saved in
`town.json` next to the jar. It survives characters, runs, and deaths.
Deleting `town.json` resets it completely — stock, bank, inn storage,
opinions, loot pools, and any NPC who died. That is the only way they
come back. A corrupt `town.json` is backed up to `town.json.corrupt`
and a fresh town starts; it is never silently wiped.

```
  Graveyard --- North Street --- Erika's Inn
      |              |               |
    Alley ------ Town Square --- Market Stalls
      |              |               |
  Rose's Shop -- South Street ---- Well
                     |               |
                  Town Gate ----- Elior's Bank
```

Walk with `walk north` / `go` / bare directions / `n s e w`. Entry
descriptions are concise; `look around` is richer. Each tile says which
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

Finite stock, forever. Buying depletes quantities; selling adds to
them — across characters. Opening stock is basics (10 lesser potions of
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
- **Account**: 5 gp, **once ever** (not per character). `deposit 10 gp`,
  `deposit all`, `withdraw 5 ep`, `withdraw all`. The balance is
  individual coins, survives death, and future characters can withdraw
  it. Withdrawing denominations the balance doesn't hold pays the same
  value, breaking coins against the reserve.

## Erika the Innkeeper (northeast)

The room upstairs costs **2 gp per character**, for that character's
lifetime (flag on the `.char`; future characters pay again). `store
<item>` / `retrieve <item>` move pack items (unequip first). Stored
items persist across characters, runs, and permadeath — a new character
who rents the room inherits whatever the last one left.

## The NPCs

Each has a real character sheet (`talk` / `examine` shows it): Rose,
level 5 Half-Elf Rogue, shortsword; Elior, level 6 Dwarf Fighter, mace;
Erika, level 5 Human Barbarian, quarterstaff. One weapon each, like
every enemy.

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
