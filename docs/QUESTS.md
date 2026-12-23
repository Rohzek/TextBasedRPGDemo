# Bounty-board quests, opinion, and Skye the Recovery Broker

Worker A update (Java reference + TypeScript web parity) plus
Worker B web UI + packaging. Everything below is a **design
default chosen to be vetoed** — the veto points are collected at
the end. Erika merges/deploys.

## The board

- The notice board at the town gate is the bounty board.
  `read notice board` (or `board`) lists the postings plus the old
  flavor notices.
- The board normally posts **4** quests (it can hold **5** after
  abandon/death returns). A character may hold **3 active quests**.
- `accept <number|title|giver|template>` — at the gate only.
  Typed names match flexibly (substring, case-insensitive); an
  ambiguous match asks for the number.
- `abandon <quest>` — anywhere. The posting returns to the board
  with progress reset.
- `quests` / `journal` / `quest log` — the journal, anywhere in
  town, in service menus, upstairs at the inn, and in the dungeon.
- `turn in <quest>` — to the giver **in person**: Rose/Elior/Erika/
  Ali/Mousey on their tiles, Lamp wherever he is standing, Skye at
  the gate **or in the dungeon entrance room**. If the giver is
  dead, the board at the gate pays the coins only (no opinion).
- Board generation is seeded and deterministic (FNV-1a + a small
  LCG, identical in Java and TypeScript; seed inputs are town name,
  quest serial, town boss count, board size, active count). It
  prefers distinct givers and templates not already posted/active,
  and only posts work from living givers.
- Completing a quest refills the board. A boss milestone
  (`noteBossesBeaten`) rerolls all unaccepted postings at the new
  scale. Accepting leaves three postings up until turn-in/abandon.
- Goals scale with the town's boss count: slay +1 per boss, explore
  +2 rooms per boss, depth +1 floor per boss. Rewards gain up to
  +3 gp with boss milestones.

## Quest types (21 templates, every NPC has work)

| Giver | Work |
|---|---|
| Rose | Retrieve Gleaming Ore; sell 15 gp of merchandise; slay goblins |
| Elior | Hold the larger of a 20 gp balance or +10 gp deposited; retrieve the Stolen Coin Pouch; reach a deeper floor |
| Erika | Defeat a boss; bring 2 Lesser Potions of Healing; explore new rooms |
| Ali | Retrieve a Sealed Scroll; learn 2 spells; retrieve the Dusty Tome (potion reward) |
| Mousey | Fully heal a wounded adventurer (+8 opinion, potion reward); donate 5 gp; slay gnolls; **find the missing cat** |
| Lamp | Bring a Bottle of Cheap Wine; give 3 coins; retrieve the Lute String |
| Skye | Retrieve a Torn Ledger Page; slay kobolds |

Progress is auto-tracked: kills (by enemy base name), boss kills,
deepest floor, newly entered rooms, wounded adventurers fully
healed (partial stabilization does not count), merchandise sold to
Rose (by sell price), donations, Lamp coins, and recounts of pack
items / bank balance / spells known. Updates print as
`(Quest updated: ...)` / `(Quest complete: ... -- turn in to X.)`.

## Rewards and opinion

- Exact canonical coins (never condensed from a purse): base
  **2–9 gp** by template, + up to 3 gp at boss milestones.
  Potions are ~3 gp and gear is tens of gp, so a quest is a
  meaningful top-up, not a gear shortcut. Three templates also pay
  a potion.
- Giver opinion **+5 to +8** on first completion, **diminishing by
  1 per previous completion of the same template**, floor +1.
  Fond is +20, so a few quests for the same person (plus kind
  dialogue) reaches fond in reasonable play; repeats cannot farm it
  fast. Completion counts persist across characters and deaths.
- Each giver has a turn-in line, by character name.

## Quest items

- Gleaming Ore, Stolen Coin Pouch, Sealed Scroll, Dusty Tome,
  Lute String, Torn Ledger Page.
- While a retrieve quest is active, its item is **guaranteed** on
  every floor: a seeded dead-end room if one exists, otherwise the
  boss room. Skipped if already carried or already on the floor
  (resumed runs never duplicate it).
- Rose refuses to buy quest items ("That's board work..."). They
  are handed over at turn-in, excluded from Skye's stock, and
  never sellable by accident.
- Bring quests (wine, potions) consume the items at turn-in.
  Rose's tier-1 stock now includes 3 Bottles of Cheap Wine so
  Lamp's quest is obtainable; pre-existing towns get the listing
  once on migration (a sold-out listing stays sold out).

## Death

- A dead character's active quests return to the board
  uncompleted, progress reset. Completed quests stay completed and
  their diminishing-opinion counts persist.
- This applies to dungeon death, town NPC death, and abandoned
  runs (all permadeath paths).

## Small non-quest opinion (capped, anti-farm)

All small gains stop at opinion **+15**, so they alone can never
reach fond (+20); quests and conversation do the rest.

- Sell Rose a rare find (catalog value ≥ 10 gp): +1, cap 3 per
  character.
- Donate ≥ 1 gp at the church (`donate <coins>`; bare `donate`
  is 5 gp): +1, cap 3 per character. Donations also feed Mousey's
  donate quest. Exact coins move purse → church till.
- `tip` / `tip <coins>` (default 1 gp) to the NPC here: +1 if
  ≥ 1 gp, cap 2 per character per NPC. Lamp redirects to
  `give coin`.
- Lamp's coin: first coin from a character +5 (as it always was),
  later coins +1, at most 4 counted coins / +8 per character, and
  coins alone never raise Lamp past +20. (This replaces the old
  unlimited +5 per coin.)

Records persist in town state as `source|npc|character` strings.

## Skye the Recovery Broker

Non-binary, **they/them everywhere** (sheet, dialogue,
conversation, registry). Half-Elf Ranger, level 5, HP 40, True
Neutral, scimitar + studded leather + leather buckler, carrying
the Ledger of the Fallen and a Small Potion of Healing. Steal
DC 15. Wry corpse-recovery broker, fourth-wall aware, addresses
the current character by name, keeps a ledger of the fallen and
spells names correctly. Registry mirror: `npcs/town-skye.npc`.
The web figure variant for non-binary is the existing mid-hair /
neutral-silhouette mapping (no NPC figure UI exists yet; the sheet
shows pronouns).

### Where Skye is

- The town gate tile, blanket stall by the stairs.
- **The dungeon entrance/start room of every floor.** Returning
  there mid-run to talk, buy, or turn in Skye's quest does **not**
  end the run. The floor-1 entrance starts **uncommitted**:
  `back`/`leave` there returns to town and discards the run (no
  restock tick; anything bought from Skye stays bought). The
  door-slams text plays only when you leave the entrance room
  into the dungeon proper -- that step commits the run. Coming
  back to the entrance mid-run, Skye is still there, but the
  door is sealed: `back`/`leave` no longer exits, and leaving
  again means beating the boss, as before. The committed flag
  persists in the run save; older run saves infer it (committed
  unless still standing in the untouched entrance).
- Full conversation in both places (same topics/follow-ups/capped
  opinion as town), `buyback` / `buy <item>` / `buy <number>`,
  `examine Skye` sheet, steal/attack/defuse/flee with persistent
  opinion and HP. Killing Skye is permanent: stock, till, and gear
  land in the **gate** loot pool, and there is no buyback service
  until a town reset. Dying to Skye in the dungeon is permadeath
  like any other.

### Stock rules

- **Before any death: exactly one Lesser Potion of Healing.**
  Finite — buy it and the blanket is bare.
- **Restock:** when a new run begins and the blanket is empty, one
  lesser potion returns. It never restocks piecemeal mid-run, and
  never while death stock remains.
- **On permadeath** (dungeon, town, or abandoned run): the dead
  character's pack **plus equipped** weapon/off-hand/armor become
  Skye's stock. Quest items are excluded (their quests returned
  to the board). Stock **accumulates across deaths**: unsold items
  from earlier characters remain available alongside each new
  recovery, grouped by item with counts ("Dagger x2") and each
  item remembering whose it was. One Lesser Potion of Healing is
  kept on the blanket, topped up only when none remains.
- **Coins:** the dead character's coins go to Skye's till as a
  finder's fee (not a sellable purse item). Inn storage and bank
  balance are untouched, as always.
- If Skye is dead, there is no recovery and no stock.
- **Generosity:** when stock exceeds the threshold (6; **5** when
  Skye is fond of you, **8** when hostile), the excess — capped
  at 4 items — is **FREE** to claim, cheapest and most-duplicated
  first, marked FREE on the buy rows. It recalculates after every
  purchase and death, so claiming free items shrinks the free set;
  each free item is finite and claimed once.
- **Price: 150% of catalog value**, with the usual opinion tiers
  on top (fond −5%, neutral list, wary +10%, hostile +25%,
  furious +50%). Exact coins purse → Skye's till, change rules
  inherited from `Coins.pay`.

## Bank interest (per floor cleared)

Stored money earns interest when a boss floor is cleared:

- **2% of the stored balance** per floor cleared, paid at the
  moment you **descend or leave** after the boss (staying to
  explore first still pays once, when you finally go).
- Exact coins, rounded **down** to copper, minimum **1 cp** once
  the balance reaches 50 cp, **capped at 5 gp per clear**
  (anti-farm). Only with an account open and a positive balance.
  Interest lands in the balance as canonical coins; it is not
  drawn from Elior's conversion reserve.
- The transaction prints when paid ("Bank interest: +2 sp ..."),
  and on return to town Elior's note announces the total for the
  delve (shown once; the pending amount persists in the town
  save, so death or quit can neither lose nor repeat it).
- Once per floor-clear event: descending resets the boss flag
  and leaving ends the run, so save/resume cannot double-pay.

## Persistence (town save v5)

`Town.VERSION` 4 → **5**. New fields: `quest_board`,
`active_quests`, `quest_completions`, `quest_serial`,
`small_opinion_seen`, `skye_stock`, `skye_stock_from`, `skye_till`,
`bank_interest_pending` (absent in older saves = 0).
Older towns migrate by loading: fresh board posted, Skye alive
(absent NPC state defaults alive) with one potion, wine listing
added once, everything else untouched. A saved board loads
exactly as saved (no refill on load).

## Web UI (Worker B)

Engine context choices carry everything clickable, and the web UI
consumes them as follows:

- **Stable quest slot:** a `quests` button in the top bar, always
  present in the fixed order Sheet / quests / inventory /
  save & quit, greyed where the journal is not accepted (title,
  combat, conversations, equip screen). It opens the **quest
  popup**: kind **`quest`** rows -- board postings at the gate
  (`accept <n>`, detail = progress + reward), completed turn-ins
  at the giver (`turn in <title>`, including at their service
  counter), and `Quest log` (`quests`) in town, service menus,
  upstairs at the inn, Skye's screen, and the dungeon. The core
  12-verb grid is untouched and no strip button duplicates it, so
  nothing shifts when postings/turn-ins appear. Popup free text:
  a bare number/title accepts, full quest commands pass through.
- Kind **`buyback`** rows are buy-popup rows (`buy <item>`,
  detail = price and recovered-from) at the gate and in the
  dungeon entrance room, greyed with "can't afford it" when the
  purse cannot cover the price; inside Skye's screen the same
  rows ride the buy popup (clickable panel suppressed, as with
  Rose's shop). The `buyback` strip button still opens Skye's
  screen from the gate / entrance room.
- Kind **`npc`** for Skye (`talk to skye`, carried by the core
  talk button/popup), kind **`service`** for the conversation
  buyback shortcut (`buyback`), plus action buttons (`buyback`,
  `donate`, `tip`) in canonical strip order.

## Veto points

1. Board size 4 (max 5), 3 active quests, accept at gate only,
   turn-in in person (board pays coins only for a dead giver).
2. Reward scale 2–9 gp (+3 boss bonus), opinion +5..+8
   diminishing by 1 per repeat, floor +1.
3. Goal scaling per boss (slay +1, explore +2, depth +1) and
   board reroll on boss milestones.
4. Small-opinion ceiling +15 and caps (sell-rare 3, donate 3,
   tip 2 per character); Lamp coin +5 then +1, max +8/character,
   coins alone cap at +20.
5. Bare `donate` = 5 gp; bare `tip` = 1 gp.
6. Skye's sheet (Half-Elf Ranger 5, gear, DC 15) and personality.
7. Skye in the entrance room of every floor (vs gate-only or
   gate-reachable-from-start).
8. Single-potion stock, restock only on a new run when bare;
   death stock = pack + equipped + one potion, replacing prior
   stock; coins as finder's fee to the till.
9. Buyback at 150% of value, opinion tiers on top.
10. Wine added to Rose tier 1 (and once on migration).
11. Bank interest 2% per floor cleared, min 1 cp at 50 cp,
    cap 5 gp/clear, paid on descend/leave, minted as canonical
    coins (not from the reserve), Elior note on return.


## The missing cat

The poster's cat is real work now. Mousey's church cat slips out
under a fresh name and coat on every posting (Biscuit the orange
tabby, Miso the grey, ... -- eight names, eight coats, seeded).
Accepting hides the cat on a seeded quiet tile (alley, market,
well, square, streets, graveyard -- rooftops and corners, never
the church or gate). The tile names the cat when you arrive;
`coax cat` (or the clickable quest row) rolls d20 + the better of
Charisma/Wisdom vs DC 10. Success: the cat rides in your arms,
purring, and the quest completes -- carry them home and turn in
to Mousey for coins and opinion. A bad miss (total 5 or less)
sends the cat slipping to another corner. Death or abandon
returns the posting, cat un-carried, for the next character.

Canonical pronouns, for every writer after us: Rose, Ali, Mousey,
and Erika are she/her; Elior and Lamp are he/him; Skye is
they/them. They live as fields on the NPC definitions.

### Cat clues and rooftops

The missing cat can hide on, and flee to, any of the five
climbable rooftops (never the church). Three clue sources
narrow the quest journal (`last sign: ...`) from region, to
area, to exact tile; each source narrows once, and a failed
coax that sends the cat fleeing caps knowledge back to region
level and lets every source be asked/searched again:

- `search` for pawprints: fresh (area-level) on or beside the
  hiding tile, faint (region-level) in the right region. In
  the alley, far-trail prints are Major's -- the named decoy,
  not the quest cat.
- Asking any NPC (`ask Rose about the cat`, `talk to Lamp
  about the cat`, ...): whoever is near the hiding place knows
  area-level; Lamp knows area-level for a rooftop cat from
  street level; anyone else gives region-level. Naming someone
  who is not here says so rather than ventriloquizing a
  bystander. When Major and the quest cat share a tile, the
  tile text says they are pointedly not the same cat.

Clue level/sources/last clue persist with the quest in the
town save (v7 fields, defaulted on migration).
