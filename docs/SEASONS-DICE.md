# Seasons, weather, calendar + dice popup (0.7.0-alpha)

Calendar: twelve 30-day months (Frostwane, Thawmere, Seedfall,
Bloomtide, Greenrise, Sunhigh, Emberfall, Harvestide, Goldleaf,
Mistfall, Hearthwane, Deepwinter), 360-day years, four seasons.
Derived from the existing persisted town tick count; existing
saves need no migration. The time-of-day label shows phase,
date, year, season, and weather.

Weather: deterministic per town name + date from seasonal tables
(clear/overcast/rain/storm/fog/snow/frost/heat/wind). Pure flavor:
authored outdoor town tiles, roofs, and woods descriptions carry
weather + season lines; narrator scene facts carry calendar,
season, and weather, cache keys include them, and validation
rejects narration describing contradictory weather/season.
Nothing mechanical reads weather; nothing closes.

Dice popup: Settings -> dice on/off (off by default), dice color
pink/blue/purple/green/red/gold/black/white (pink default).
When on, player rolls (initiative, attacks, damage, spells,
healing/food/potions, throwables, checks: steal/defuse/coax/
fishing/hunting/rope/lock, chest strike, creation ability
scores, level-up hit die) open a modal: click to roll, tumble
animation, exact faces/total shown, Continue returns that exact
total to the engine. Enemy/ally/world rolls never pop. With the
popup off, rolls use the identical generator sequence as before.
