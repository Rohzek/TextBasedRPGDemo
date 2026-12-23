# The Woods + Cooking (0.5.0 part B)

Web-only feature set. The woods are the gentle overworld beside
town: forage, hunt, solve the standing-stones puzzle, and cook
what you bring back. Loot is deliberately weaker than the
dungeon — the woods pay in lunches, pelts, and pocket change;
the dungeon still pays in treasure. Wiring: `INTEGRATION-B.md`.
Code: `web/src/game/woods/`, `web/src/game/cooking/`, catalog in
`web/src/game/items/Items.ts` + `Gear.ts`.

## The woods

- Entered from the woods-edge town tile. **Generated fresh on
  every entry** (7×7 tiles): the woods are enchanted and the
  trees move when nobody is looking, and the entry text says so.
  No layout to memorize, nothing saved between visits.
- **Leave any time from any tile** (`leave woods`): the paths
  fold back to town. Quitting mid-woods wakes you at the edge
  with your pack as-is. No boss gate, no run save.
- Tile kinds: edge, clearing, grove, thicket, stream, pond,
  meadow, ruin, hollow, mushroom ring, standing stones, old
  camp — each with vivid descriptions, contents signposted in
  the text and as buttons (every button is a typeable command).
- Contents per visit (quotas): 8–12 forage tiles, 3–5 lost-coin
  tiles (search to find; under 2 gp each), exactly 1 dropped
  weak weapon (visible), 6–9 huntable animals, exactly 1 puzzle
  chest, 1 escaped kobold, 60% a gnoll/goblin prowler.
- Forage: bell pepper, onion, tomato, wild berries, crisp apple,
  wild herbs, wild mushrooms, honeycomb, duck egg — by habitat
  (eggs at ponds, mushrooms in groves/rings, produce in
  meadows/thickets). Fruit/honeycomb eat raw (1d2/1d3); the rest
  are cooking ingredients. Herbalism Kit: 40% a second helping.
- Map shows discovered tiles only, like town/dungeon.

### The escaped kobold + prowler

- The kobold wanders to a different tile every few steps
  (nearby sign is announced). Entering its tile starts combat
  (floor-1 roster kobold, display name "Escaped Kobold").
- Killed: another escaped kobold slips in on a **different tile
  after 8–14 steps** of woods time, announced by sign — kobold
  kill-quests can progress without re-entering. Driven off
  (you flee): it relocates immediately.
- Kills feed `Quests.event(..., "SLAY", baseName, 1)` exactly
  like dungeon kills, so kobold/gnoll/goblin board quests count
  in the woods.

### Puzzle chest (standing stones)

One per visit, three kinds, all solvable typed **or** by button
(button labels are valid typed answers):

- **Riddle** — carved question, typed answer or 3 choices.
- **Levers** — three sigil levers (sun/moon/star/leaf/wave),
  inscription gives the order; wrong pull resets.
- **Statue** — turn the statue to face dawn/dusk/north-star/
  warm-wind (east/west/north/south).

No punishment for wrong answers. Reward: ~1–3 gp in mixed coin
plus one of Weathered Recipe Card (weighted), Spice Kit, Lesser
Potion of Healing, Honeycomb. Modest by dungeon standards.

## Hunting

10 animals: rabbit, squirrel, duck, pheasant, raccoon, fox,
deer, boar, wolf, bear. Each yields a pelt/hide/feathers item
(Rose buys them) plus meat (cook it or sell it).

- Check: d20 + better of Dexterity/Wisdom, + proficiency for
  Rangers/Druids, +1 with a Hunting Trap. DCs 10 (rabbit/duck)
  to 15 (bear).
- Small game: success = clean harvest; failure = it flees
  (gone from the tile; 50% it slips to another tile this visit).
- **Boar, bear, wolf are dangerous**: a good check only wounds
  and angers them — real combat via the existing Enemy/Combat
  path (fixed loot = exactly pelt+meat, XP granted). Only a
  superb check (DC+8 or natural 20) drops one cleanly. Fleeing
  combat leaves the animal on its tile, wary.
- Values (gp): pelts 0.4 (squirrel/duck feathers) to 8 (bear);
  meat 0.15 (squirrel) to 1.2 (bear). A good woods trip is a
  few gold and a full pack — income, not a dungeon replacement.

## Cooking

Known recipes only — never guessed. Everyone starts knowing
**Campfire Roast**. The other eight are learned by conversation
(Erika: special sauce, pepper skillet, tomato herb soup; Rose:
hunter's stew; Mousey: berry honey cake), bought by name
(1–2.5 gp; special sauce is taught, not sold), or found on a
Weathered Recipe Card (woods chest / Rose's shelves; teaches a
random unknown recipe).

Cook at a hearth only: Erika's inn kitchen or the rented inn
room's stove. Ingredients are consumed (cheapest meat first, so
venison survives a stew); spiced dishes spend 1 Spice Kit
charge (kit = 10 charges, 1.5 gp at Rose's). Any raw meat fills
a recipe's meat slot unless the recipe names one (venison,
duck). Erika's inn sells bell pepper/onion/tomato/flour; Rose
stocks ingredients, spice kits, and cards. Rose buys meat and
pelts but stocks neither fresh, and never stocks dishes.

| Dish | Ingredients | Eat |
|---|---|---|
| Special Sauce | meat + bell pepper + onion + tomato + spice | 2d4+2 HP, +1 attack & 5 temp HP |
| Campfire Roast | meat + spice | 1d6+1 HP, 2 temp HP |
| Hunter's Stew | meat + onion + wild mushrooms | 1d6+2 HP, 3 temp HP |
| Roast Venison | venison + wild herbs + spice | 2d4 HP, 4 temp HP |
| Pepper Skillet | bell pepper + onion + tomato + cheese wedge | 1d6 HP, +1 attack |
| Berry Honey Cake | wild berries + honeycomb + sack of flour | 1d6+1 HP, +4 mana |
| Mushroom Omelette | duck egg + wild mushrooms + cheese wedge | 1d6 HP, +1 AC |
| Herb-Glazed Duck | duck meat + honeycomb + wild herbs | 2d4 HP, +1 attack |
| Tomato Herb Soup | tomato + onion + wild herbs | 1d4+2 HP, 2 temp HP |

Special Sauce is Erika's — meat, pepper, onion, and tomato
cooked down with spice, good with almost anything. She cooks
hers by vibes and experience; the amounts above are the game's.

Buffs last 30 steps (moves/combat rounds), one at a time (a new
dish replaces; temp HP never drops from re-eating). Temp HP
absorbs damage first. Buffs clear on long rest/death. Dish
healing beats plain food and stays under potions (best dish
2d4+2 vs Lesser Potion 1d4+1 at 3 gp — dishes cost a trip, a
hunt, and a hearth, potions cost coin; Herbalism Kit +2 food
applies to dishes too).

## Save compatibility

- Known recipes + dish buff: proposed per-character `.char`
  fields `known_recipes` / `dish_buff`, versioned and defaulted
  (old saves: campfire roast, no buff). Unknown recipe ids are
  dropped on load; buff numbers clamped.
- Woods visits are not saved (fresh each entry by design).
- New items load by exact catalog name like everything else;
  spice kit charges persist per-instance.

## Veto points (defaults chosen; Erika/coordinator may flip)

1. Woods size 7×7, all tiles walkable (no walls/thicket blocks).
2. Leave from anywhere (vs. must return to edge tile).
3. Kobold respawn 8–14 steps; wander every 3 steps; prowler 60%.
4. Hunt DCs 10–15; dangerous = boar/bear/wolf only (fox/deer flee).
5. Superb check (DC+8/nat 20) clean-kills dangerous animals.
6. Pelt/meat/dish values as tabled; chest ~1–3 gp + item.
7. Starting recipe: campfire roast only. Special sauce taught
   by Erika (free vs. opinion-gated — coordinator's call), not sold.
8. Buff duration 30 steps; one buff at a time; temp HP max-keeps.
9. Cooking only at inn/inn-room hearths (no campfire cooking in
   the woods — old-camp tiles exist if that should change).
10. Rose stocks ingredients/spice/cards; inn sells 4 ingredients.
11. Recipe card teaches a *random* unknown recipe.
12. No woods run-save; quit mid-woods = wake at edge.
