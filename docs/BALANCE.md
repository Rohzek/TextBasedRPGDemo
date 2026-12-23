# Balance notes

Erika's direction (2026-12-22 playtest): **combat should be hard**, and
current gear must not be endgame -- there has to be headroom for
stronger armor/weapons, magic, and magic enhancements later.

## What changed and why

The original enemy model rolled the enemy's damage die against the
character's AC and dealt the roll as damage. With armor pieces
stacking at full value (full leather + kite shield = AC 26+), the
die's maximum (1d8+3 = 11) could never reach a geared character:
literally unhittable, 100% boss wins taking 0 damage. No amount of
enemy stat tuning fixes that shape -- raising the die just makes
every hit a one-shot.

Two principled changes, both mirroring how the player already worked:

1. **Enemies roll d20 + attackBonus vs AC, then deal their action
   die as damage.** Attack bonuses: kobold +2, goblin +3, hobgoblin
   +3, gnoll +4, mimic +4, boss +1 more; +1 per two floors deeper.
   Damage dice gain +1 per three floors (bosses per two).
2. **Player weapon damage adds the Strength modifier** (minimum 1),
   as in the tabletop rules this is modeled on. Without it, modest
   gear could not kill a boss before running out of HP/potions.

And armor stacking now diminishes: chest piece full value (leather
2, studded 3, iron 5), other pieces +1 each up to +3, shield half
its value rounded up (wooden buckler +1, iron greatshield +4).
Full current-best set is roughly AC 20-22, not 26-31.

`--combat-test` uses the same enemy formulas (the old model was the
bug, not a feature to preserve); its test loadout AC is now computed
with the current armor formula (18 + Dex mod).

## Simulated win rates

Profiles: HP 13, attack +3 (Str 14 + proficiency), damage +2 Str.
Modest = shortsword, AC 17 (leather breastplate + 2 pieces + wooden
buckler + Dex), 3 lesser potions, heal at <=6 HP. Best = longsword,
AC 20, HP 16, attack +4, 3 small potions. 30k trials each.

Floor 1, before (old model) vs after:

| Fight | Dagger-only AC 11 | Modest AC 17 | Best AC 20 |
|---|---|---|---|
| Boss, OLD | 24% win | 100%, 0 dmg | 100%, 0 dmg |
| Boss, NEW | 11% win | 55%, ~14 dmg taken | 94%, ~7 dmg taken |
| Kobold | 88% | 99% | 100% |
| Goblin | 53% | 84% | 99% |
| Hobgoblin | 18% | 57% | 95% |

Floor 3 (enemies scaled, same player profiles -- a real character
would have leveled and geared up by then):

| Fight | Modest | Best |
|---|---|---|
| Hobgoblin | 24% | 82% |
| Gnoll | 14% | 80% |
| Boss | 10% | 63% |

Boss stats: HP 10 + 3*floor + 1d6, AC min(roster AC, 13 + floor).
The dungeon mimic is scaled down from the roster's 9d8+18 to
10 + 2*floor + 1d8 -- a scary surprise, not a guaranteed kill.

Regular encounters are meant to be fled from sometimes: a floor-1
hobgoblin is a coin flip at modest gear. Potions and the merchant
are the difficulty knobs.

## Headroom for later

- **Armor materials**: chest value is the lever (leather 2, studded
  3, iron 5). Steel/mithril/dragonhide slot in at 6-9 without
  breaking the curve; enemy attack bonuses scale with floor to match.
- **Weapons**: damage dice + enchantment. `Weapon.Enchantment`
  exists (only NONE so far); +1 weapons already in the catalog and
  Rose's top shipment tier. Magic weapons can add dice/effects on top.
- **Magic**: `Character.magicks` and mana potions exist; spells can
  add attack/damage/healing that gear can't, priced against the
  same enemy attack/AC curve.
- **Merchant tiers** (by bosses beaten) gate current gear; the top
  tier (iron, longsword+1) is deliberately not the ceiling.


## Town NPC fights (0.2.1-alpha)

Geared NPCs (docs/TOWN.md table), simulated with Combat math,
20k trials: L1 modest (HP 11, AC 15, +2, 1d6+1, 2 lesser potions),
L4 good (HP 27, AC 18, +4, 1d8+1+2, 3 potions 2d4+2), L5 good
(HP 33, AC 19, +5, 1d8+1+3, 3 potions). Heal at <=35% HP.

| Player | Rose (sneak 3d6) | Elior (Second Wind) | Erika (smite/LoH) |
|---|---|---|---|
| L1 modest | 0.0% | 0.0% | 0.0% |
| L4 good | 23.8% | 11.2% | 10.5% |
| L5 good | 62.8% | 45.3% | 42.1% |

A level-5 player paladin (pool 25, 4+2 smites) does substantially
better than the generic L5 profile -- that is the class working as
intended, priced by town-rest-only restoration. NPC AI restraint
(one smite / 10 pool per fight for Erika, remainders persist) is a
veto point: unrestricted parity would push her far past these rates.

Proficiency mapping veto points: leather/studded = light, iron =
heavy, no medium armor exists yet (Barbarians can't wear iron);
simple/martial weapon lists in Proficiencies.java. Fallen paladins
keep Lay on Hands and smite numbers (flavor only) -- veto point.

## Casters and the healing economy (0.3.0-alpha)

Simulated vs a hypothetical floor-1 boss (HP 16, AC 14, attack +4,
damage 1d8+2), 20k trials: L1 Wizard (HP 7, AC 15 with Mage Armor,
2 Magic Missiles then Fire Bolt) wins 52.3%; an L1 Fighter
(HP 12, AC 16) wins 53.9% -- casters are fragile but competitive,
and their slots are precious now that HP and slots no longer
refill for free. Cantrip damage adds the casting modifier (a
simplification, veto point). Ali (AC 12, HP 32) is a soft target
with a spellbook reward; Mousey (AC ~17, HP 38, mace+1, healing
spell) fights like the other geared NPCs. Creation stat placement
(rolled d20 array / standard array / point buy) raises effective
power versus blind rolls because the best score lands in the
primary ability; the rolled array keeps the original straight-d20
dice rather than 4d6-drop-lowest (which would add ~1.7 per score)
to avoid silent power creep -- switching is Erika's call. Racial
bonuses now actually apply (they silently never did before), which
is a small real buff, documented here on purpose.

## Items, food, and restock (web)

Food is the cheap healing floor: 1d2-1d4 for 0.05-0.5 gp against
the Lesser Potion's 1d4+1 for 3 gp, so potions stay the in-combat
premium while food tops up between fights (both share the combat
heal popup; bare `heal` still spends the weakest potion first).
Herbalism +2 makes a 5 gp kit pay for itself after ~3 meals.

Bedroll (60% max HP) / tent (75%) once per run is the big lever:
roughly one extra boss attempt per run for 1-2 gp, gated by
needing a safe room and being spent across floors, so it rewards
retreating to cleared rooms instead of replacing potions. Veto
point: if runs feel too forgiving, drop bedroll to 50% before
touching potion prices.

Light is information, not power: +15% search / +10% mimic-spot
in lit rooms for a 0.05 gp torch makes searching without light
the deliberate risk. Thrown vials (2d6 for 8 gp, miss wastes)
sit below a smite but above a cantrip; hindrances (-3 next
attack, save negates) are worth ~15% of one enemy swing for
1 gp. Poison ticks (1d4/combat round, 1d2/room) make antitoxin
and retreat matter without a death spiral at low HP.

Restock cadence (2 runs or 2 new faces) keeps Rose finite and
shuffled while guaranteeing the basics (tier healing potion,
rations, torches) so a bad shuffle never soft-locks healing.
Clearing sold-to-Rose items is the cost of the turnover and is
announced in her dialogue; her till never resets.
