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
2, studded 3, iron 5), other pieces +1 each up to +3 (plus capped
refinement), and a shield adds its effective AC in full. Shield
tiers (0.6.0, Erika): material always matters -- buckler wooden
+1 / leather +2 / iron +3, heater 2/3/4, kite 3/4/5, greatshield
4/5/6 (bulk compressed in the catalog; no hidden halving, the
sheet shows the effective bonus). Ben's +N adds its tier on top.
Full current-best plain set is roughly AC 22-24, not 26-31;
town NPCs with shields got the same +1/+2, so they are harder
to hit too.

`--combat-test` uses the same enemy formulas (the old model was the
bug, not a feature to preserve); its test loadout AC is computed
with the current armor formula (full leather + iron kite shield,
20 + Dex mod).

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

## Enemy tiers, NPC scaling, attack chest (0.5.0, Part C)

### Enemy tiers

Floor 1 is untouched: same pool (kobold 55 / goblin 35 / hobgoblin
10), same boss (Gribnak), same formulas, so early balance and
seeded floor-1 dungeons do not move. From floor 2 the roster
widens: bandit/skeleton/zombie/orc/giant spider (2),
bugbear/ghoul/ogre/gelatinous cube (3), wight/owlbear/minotaur/
manticore (4), troll/hill giant (5), wraith/chimera/young red
dragon (6, dragon boss on 7). Each creature's authored stats are
its DEBUT-floor stats; scaling is by depth past debut
(+3 HP/depth, +1 attack and +1 AC per two depths, AC capped +2,
+1 damage per three depths, XP x(1+depth/2)). The old roster
debuts on floor 1, so its scaling is the old formulas exactly.
Bosses are authored per floor: Gribnak, Mawra, Brog the Ogre
Chieftain, Old Scarfeather the Owlbear Matriarch, Gharzug the
Troll King, the Pale Prior (wraith), Vexalia the Young Red
Dragon; past 7 the dragon continues at +10 HP/+500 XP per floor.
Guaranteed boss loot steps up (+2 weapons floor 4-6, +3 from 7).
Coin/potion loot follows a loot tier 0-5; tiers 0-1 pay exactly
what kobold/goblin and hobgoblin/gnoll always paid. Mimic XP now
grows with depth (was flat 450). Every instance still carries
exactly one weapon; natural weapons (bite/claws) never drop,
catalog weapons (greataxe, longsword...) can.

Stats start from 5e and tune down where 5e assumes a party.
Notable: ogre HP 6d10+12 (5e 7d10+21), owlbear 6d10+18, minotaur
greataxe 1d12+4 (5e 2d12+4), troll 6d10+24 with regeneration
3/round (5e 8d10+40, regen 10), hill giant 6d12+24, wraith
7d8+21, young red dragon 8d10+32 and NO breath weapon or
multiattack -- the one-weapon rule holds; the bite is the whole
argument (veto point). Wight/manticore/ghoul attack bonuses are
raised above 5e (+6/+6/+5) because at 5e values they were a
resource tax of ~15 HP and a 100% win rate.

Simulated (20k trials, generic melee profile per floor: level
~floor+1, AC 17->20, 3 potions, heal at <=35%, initiative coin
flip; class abilities/spells not modeled, so real characters do
better): floor-1 boss 50% modest / 93% best (unchanged from the
table above). Orc 93%, bugbear 87% (19 dmg taken), ogre 50%,
Brog 46%, owlbear 71%, minotaur 69%, Scarfeather 54%, troll 25%
modest / 67% good-gear, hill giant 50%, Gharzug 16% / 56%,
wraith 95% (44 dmg), chimera 93% (51 dmg), Pale Prior 84%,
young dragon 37-41% modest / 75-81% good-gear, Vexalia 32% /
75%. Read: regulars are a resource tax with occasional walls
(ogre, troll, dragon) that are meant to be fled or out-geared;
bosses sit near a coin flip for a prepared character. The troll
floor is the steepest step; if it feels like a wall rather than
a warning, cut troll HP before touching regeneration.

### Town NPC level scaling

Town regulars (base 5-6) stay ahead of the player:
effective = clamp(max(base, playerLevel + 3), base, 20).
Player 5 -> NPC 8, player 6 -> NPC 9, player 10 -> NPC 13.
Lamp (base 2) does not scale, by design. Per level gained: HP
+(hit-die average + Con mod) on the authored max, ability
increases at 8/12/16/19 (+2 primary, cap 20), weapon enchantment
+1 at effective 8 / +2 at 9 / +3 at 13 (only if the catalog
variant exists and is class-legal), carried potion upgrades,
XP proportional, steal DC +1 per two levels; class abilities
derive from level (sneak 4d6 at 8, smites 5 at 9, Lay on Hands
5xlevel, Second Wind, spell uses/cantrips at 11/17). Scaling is
DERIVED from the current character's level every time the NPC is
shown or fought; town saves keep base-level HP/resources and
nothing new is persisted, so a fresh character meets base-level
NPCs in the same town.

Simulated vs the L5 good profile above (3 medium potions):
Rose base 86% -> scaled L8 17%; Elior 69% -> 20%; Erika 66% ->
10%; Skye 95% -> 26%; Mousey 98% -> 56%; Ali 100% -> 89%
(cantrips not modeled; she is softer than the others and always
was). At player 6 vs scaled L9 the rates hold roughly flat --
that is the point: the challenge is preserved instead of being
out-leveled. Veto point: +3 makes town NPCs near-unwinnable for
a generic build at any level; +2 (player 5 -> NPC 7) would land
roughly 30-40%. The sheet and a dialogue line state the scaled
level openly; it is not a hidden buff.

### Attack the chest

"attack chest" (typed: attack/hit/strike/kill chest; button
beside "open chest") strikes before opening. Mimic: free
surprise damage roll (equipped weapon die + Strength mod, no
attack roll), mimic revealed, fight starts with it wounded; a
surprise kill pays XP/loot/quest credit with hidden chest loot
still hidden for searching. Real chest: it dents. No benefit,
no penalty, lock and loot untouched, repeatable for flavor.
Bare "fight" does not attack furniture -- opt-in only.
