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
