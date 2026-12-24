# Items, food, gear, and Rose's restock (web)

Web-only feature set. Every item below has a wired use — typed
(`use`/`eat`/`drink`/`throw`/`light`/`mark`/`rest`) and clickable
where the screen offers rows (dungeon room choices, combat heal
popup, Rose's shop, Erika's inn menu, equip screen). Behavior
metadata lives in `web/src/game/items/Gear.ts`; prices/weights in
`web/src/game/items/Items.ts`.

Prices are SRD-inspired but scaled to this game's economy (a Lesser
Potion of Healing, 1d4+1, is 3 gp). Notable deviations: thieves'
tools 10 gp (SRD 25), antitoxin 15 gp (SRD 50), holy water / acid
8 gp (SRD 25), alchemist's fire 12 gp (SRD 50), basic poison 20 gp
(SRD 100), tinderbox has 5 charges, holy water splashes non-undead
for 1d4 instead of doing nothing.

## Food and drink (heal less than potions, cost far less)

| Item | Price | Heal | Notes |
| --- | --- | --- | --- |
| Cheese Wedge / Dried Fruit | 0.1 gp | 1d2 | |
| Tankard of Ale | 0.05 gp | 1d2 | drink |
| Meat Pie | 0.2 gp | 1d2+1 | inn staple |
| Fresh Fish | 0.2 gp | 1d4 | caught at fountains; not stocked |
| Hearty Stew | 0.3 gp | 1d4 | inn staple |
| Waterskin | 0.2 gp | 1d2 | 3 charges; stays in pack at 0/3; fountains refill twice (0.6.0) |
| Rations | 0.5 gp | 1d4 | Rose always restocks these |
| Bottle of Cheap Wine | 1 gp | 1d3 | pre-existing item, now drinkable |

Food/drink appear in the combat heal popup (`heal rations` etc.).
Bare `heal` still prefers the weakest potion, then weakest food.
Carrying a Herbalism Kit adds +2 to food healing. Food can be
shared with a wounded dungeon NPC (auto-shared when you are at
full HP, or via `give potion` fallback / `use <food> on wounded`).

Erika's inn sells a finite kitchen menu (Hearty Stew and Meat Pie
always; other dishes 65% each, 2–5 servings), refreshed whenever
Rose restocks. Rose also stocks food in her shuffled shelves.

## Rest

- **Bedroll** (1 gp, tier 1): `rest`/`camp`/`use bedroll` in a
  dungeon room with no live enemy heals 60% of max HP (rounded
  up) and cures poison. Once per **run** (not per floor — the
  spent flag carries down the stairs and persists in the run
  save), not consumed, resets next run. Refused at full HP so it
  is never wasted.
- **Tent** (2 gp, tier 2): 75% of max HP. Tent and bedroll are
  **separate** once-per-run rests (0.6.0): carrying both means
  two dungeon rests, neither consumed. Bare `rest` picks the
  best unspent one; `rest tent` / `rest bedroll` name one.
  Either rest passes half a day of town time and burns carried
  light down (torch out, lantern −2 cycles).

## Shields (effective AC tiers, 0.6.0)

A shield's catalog AC **is** its effective bonus -- no hidden
halving; the character sheet shows e.g. `+2 AC (leather
shield)`. Material always matters (+1 per step) and each size
step is +1, with greatshield bulk compressed:

| Shield | Wooden | Leather | Iron |
| --- | --- | --- | --- |
| Buckler | +1 (2 gp) | +2 (6 gp) | +3 (12 gp) |
| Heater | +2 (5 gp) | +3 (10 gp) | +4 (18 gp) |
| Kite | +3 (9 gp) | +4 (16 gp) | +5 (28 gp) |
| Greatshield | +4 (20 gp) | +5 (35 gp) | +6 (60 gp) |

Ben's +1/+2/+3 refinement adds its tier to effective AC (value
doubles per tier). Ali's elemental enchants are weapons-only --
shields cannot be enchanted.

## Light and marking

- Light progression (0.6.0, docs/V060.md): **Candle**
  (0.02 gp) is placed light — lit forever in its room, never
  travels. **Torch** (0.05 gp) is carried light for 1–2
  room-cycles. **Hooded Lantern** (5 gp) on one **Oil Flask**
  (0.1 gp) is carried light for 3–5 cycles. **Tinderbox**
  (0.5 gp, 5 charges) and the Light spell place permanent
  room light.
- Lit rooms (`room.lit`, persisted in the run save) get a more
  detailed description, +15% hidden-loot search chance, and
  +10% mimic-spotting.
- **Chalk** (0.01 gp, 10 charges): `mark` marks the room; marked
  rooms show an `x` on the map. Persisted in the run save.

## Tools

- **Thieves' Tools** (10 gp, tier 2): +2 to steal rolls (dungeon,
  Skye, town); opens locked chests (~35% of non-mimic chests are
  locked; otherwise Strength DC 13 or a crowbar, which is loud —
  20% wandering-enemy chance).
- **Crowbar** (2 gp): +5% search; pries locked chests, cracked
  walls (70% vs 45% weapon), rubble/bones/shelves (85% vs 70%),
  statues (60% vs 35%).
- **Hempen Rope** (1 gp) / **Grappling Hook** (2 gp, tier 2):
  escape a live enemy back to the previous room (rope: Dex check
  DC 10; hook: automatic, 25% chance left behind), climb cracked
  walls (60%, quiet), dig rubble (85%).
- **Steel Mirror** (5 gp, tier 2): peek at every exit's next room
  without entering; +5% search, +15% mimic-spotting, 75% dig.
- **Healer's Kit** (5 gp, tier 2, 5 charges): heal self 1d4+1,
  or a wounded NPC 1d4+2 (also via `heal wounded` / `give potion`
  fallbacks for non-paladins). In the combat heal popup.
- **Herbalism Kit** (5 gp, tier 2): +2 food healing; forage once
  per room (50% Dried Fruit).
- **Navigator's Tools** (10 gp, tier 3): direction + distance to
  the boss room.
- **Fishing Tackle** (1 gp, tier 2): fish a fountain once per
  room (65% Fresh Fish).

## Combat consumables

`throw <item>` in combat costs the turn. From exploration with
a live enemy in the room it is **one free throw before combat
starts** (resolves before initiative, spends no turn; UI row
"Throw … (free)"); `use <item>` on a live enemy does the same.
Thrown vials roll d20 + Dex + proficiency vs AC; a miss wastes
the item.

- **Second-Chance Charm** (100 gp catalog): the only revive
  item, carry one. At 0 HP it breaks and revives you in place
  at 25% max HP. Sources only: Mousey's 100 gp donation (once
  per character) and Skye's expensive restock. Rose never
  stocks, sells, or buys it; it never drops as loot.

- **Holy Water** (8 gp, tier 2): 2d6 vs undead (skeleton, zombie,
  ghost, vampire, wight, undead by name), else 1d4 splash. Also:
  cleanse a statue, bless a fountain, altar offering.
- **Acid Vial** (8 gp, tier 2): 2d6. Also dissolves cracked
  walls (85%).
- **Alchemist's Fire** (12 gp, tier 3): 1d4 + burning 1d4 for
  2 turns; +1d6 if the enemy is oiled. Burns rubble/walls open.
- **Ball Bearings** / **Caltrops** (1 gp): scatter in a room
  before a fight (`room.hazard`, persisted) or throw mid-fight.
  Enemy Dex save (d20+2 vs 12) or −3 to its next attack;
  caltrops also deal 1d4.
- **Net** (1 gp): save or the enemy loses its next turn.
- **Hunting Trap** (5 gp, tier 2): 1d6 and −2, no save.
- **Oil Flask** thrown/scattered: enemy oiled (−2 next attack,
  alchemist's fire bonus).
- **Basic Poison** (20 gp, tier 4): apply to your weapon; next
  landed hit +2d4. Persists in the character save.

## Poison and antitoxin

New status, persisted on the character. Sources: foul fountain
water (50% on the bad outcome), gnoll/mimic bites (25% on hit).
While poisoned: 1d4 at the start of each enemy turn in combat,
1d2 per room moved. Cures: **Antitoxin** (15 gp, tier 3 — taken
while healthy it instead negates the next poisoning), long rest
at the inn, Mousey's paid healing (or a 5 sp purge when whole),
bedroll/tent rest, antitoxin-purified fountain.

## Weapons added

Club 1d4 (0.1 gp), Javelin 1d6 (0.5 gp), Handaxe 1d6 (5 gp),
Battleaxe 1d8 (10 gp), Rapier 1d8 (25 gp, rogues proficient),
Greataxe 1d12 two-handed (30 gp), Light Crossbow 1d8 two-handed
(25 gp). Simple/martial proficiency lists updated.

## Charges and name-only stores

Charge items (waterskin 3, tinderbox 5, chalk 10, healer's kit 5)
persist per-instance charges in the character save as
`{name, charges}`; old string-only saves still load. Name-only
stores (inn storage, Skye's blanket, Rose's shelves) cannot hold
charges, so items retrieved from them come back at full charges —
a deliberate, documented default.

## Rose's restock and the inn menu

- Restock is by **in-game days** (0.6.0): every **2–4 days** on
  the town clock Rose turns her shelves over — sleeping, resting,
  delving, and dying all pass the time that fires it
  (`Town.onTimeAdvanced`). Runs and new characters no longer
  trigger it. The schedule persists in the town save (v10).
- Turnover clears **all** old stock — including anything sold
  to her that has not rotated out — and replaces it with all-new
  finite stock shuffled from the tier-unlocked pool (potions,
  weapons, armor, shields, and gear/food/consumables at or
  below her shipment tier; never the Second-Chance Charm).
  Healing potions (5–10, tier-appropriate), Rations (4–8), and
  Torches (3–6) are always stocked; plus 11 + 2×tier other
  distinct listings. Her till is preserved. Boss-tier shipments
  still unlock tiers and add their one-time stock on top.
- Items players sold Rose may **rotate out** before the
  turnover (1-in-8 per phase step of town time; her till gains
  the listed price).
- Erika's inn menu refreshes at the same moment. The turnover
  is announced on return to town / next arrival and in Rose's
  dialogue; if Rose is dead her shop is not resurrected (the
  schedule keeps its cadence, inn menu still refreshes).
- Loot pools mirror the tiers: floor-tier chest/hidden loot and
  a 30% enemy gear drop (tier 1–2 non-weapons) include the new
  items, so gear is findable as well as buyable.

## Condensed duplicate stacks

Everywhere items are listed -- pack, equip/use rows, Rose's
sell list, inn storage and pack, loot/take lists, Skye's
blanket, combat heal/throw rows, the character sheet -- exact
duplicates condense into one row/button labeled `Name x#`.
Stacks only merge when all state matches (charges, value,
weapon/armor/shield/potion stats): a 4-charge and a 2-charge
Healer's Kit stay separate rows (`Healer's Kit (4 charges) x2`
vs `Healer's Kit (2 charges)`), and equipped gear is never
merged into a pack stack. This is presentation only: saves
still store one entry per physical item, and typed commands
(`take candle`, `sell dagger`, `store dagger`) still act on
exactly one.
