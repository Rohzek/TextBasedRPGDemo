/**
 * Richer place descriptions, derived at display time so seeded
 * generation RNG is never consumed: the same town (by name + tile)
 * and the same room (by floor + id + kind + its stored seeded
 * description) always read the same, visit after visit and after
 * reload, while different places draw different sentences from the
 * tables below. Web-only overhaul: the Java mirror no longer
 * carries identical tables.
 *
 * Tiers (added on top of the tile's / room's own stored text):
 * - concise entry: 2-4 sentences -- a place-specific detail, one
 *   sensory layer, and a state sentence woven from who/what is
 *   actually here now.
 * - "look around": a rich multi-sentence paragraph -- landmark
 *   detail, two further sensory layers (different senses, never
 *   repeating the concise tier), every applicable state sentence
 *   (NPC alive/dead, Lamp's mood, quest cat, Skye, loot present or
 *   picked clean, feature resolved or not, searched, boss dead),
 *   and a seeded closing line.
 * - dark dungeon rooms (dark && !lit): terse, non-visual only --
 *   smell, sound, touch, and whatever breathes nearby -- until
 *   lit (the Light cantrip sets room.lit; see Exploration), after
 *   which the full detailed tiers above apply.
 *
 * Dynamic text speed is untouched: callers still wrap these in
 * their DynamicText tier delay, so familiar places type fastest
 * however long the paragraph is.
 */
export interface TownDescriptionState {
	townName: string;
	tileId: string;
	npcName: string | null;
	npcAlive: boolean;
	lampHere: boolean;
	lampMood: number;
	/** "present" | "empty" | "none" */
	lootState: string;
	feature: string | null;
	/** Quest cat: "here" | "carried" | "none" (absent = none). */
	catState?: string;
	catName?: string | null;
	catColor?: string | null;
	skyeHere?: boolean;
}

export interface DungeonDescriptionState {
	/** The room's stored seeded description + look text. */
	keyText: string;
	floor: number;
	roomId: number;
	kind: string;
	feature: string | null;
	featureResolved: boolean;
	enemyAlive: boolean;
	boss: boolean;
	bossDefeated: boolean;
	mimic: boolean;
	npcKind: string | null;
	npcPresent: boolean;
	lootPresent: boolean;
	searched: boolean;
	/** Room illuminated by player light (Room.lit); optional for old callers. */
	lit?: boolean;
	/** Dark room: terse until lit. Absent = lit, detailed. */
	dark?: boolean;
	npcDead?: boolean;
	enemyName?: string | null;
	/** Player knows Light, so the dark text can hint at it. */
	canLight?: boolean;
	/** Player has Darkvision: dark rooms read dim, not pitch black. */
	darkvision?: boolean;
}

export class Descriptions {
	private constructor() {}

	// Sensory layers, by sense: architecture, light, smell, sound,
	// ground/touch, air/weather. Picks choose distinct senses.
	private static readonly TOWN_SENSORY: string[][] = [
		["Old stone and newer timber share the work of holding this place up, neither quite trusting the other.", "The buildings lean in like neighbors sharing a secret they have kept for years.", "Repairs show in layers here: fresh nails, older boards, and stone that predates both.", "Nothing here was built all at once, and the seams tell the town's whole history.", "Every roofline disagrees slightly with the next, and somehow the argument looks like harmony.", "Whitewash, tar, and honest bare wood divide the walls between them like a treaty."],
		["Light pools in the worn places and leaves the corners to their own business.", "Shadows here are soft-edged and familiar, more furniture than threat.", "The light catches dust, edges, and small bright things nobody meant to leave shining.", "Sun and lamplight argue gently over this spot, and neither wins for long.", "Window-glass throws back the sky in wavy pieces, none of them quite the right blue.", "The brightest thing here is whatever someone polished without thinking about it."],
		["It smells of woodsmoke, rain-wet earth, and somebody's cooking two doors away.", "The air carries bread, leather, and the faint iron tang that drifts up from below town.", "A clean smell of stone and herbs hangs here, undercut by something older and earthier.", "You can smell the town working: timber, coin-metal, stew, and wet rope.", "Lamp oil and crushed green things sweeten the air where the path narrows.", "Somewhere a kettle, somewhere a stable, and the wind cannot decide which to bring you."],
		["Somewhere nearby, a hinge complains and is ignored with long practice.", "The town's small sounds reach here softened: voices, crockery, a distant hammer.", "Birdsong and boot-leather keep time here, neither hurrying the other.", "It is quiet in the way of places where people are busy just out of sight.", "A bucket clanks, a shutter taps twice, and the town carries on being a town.", "Laughter arrives from somewhere you cannot see and leaves before you can place it."],
		["The ground here is worn smooth where feet have agreed, over years, on the best way through.", "Cobble and packed earth trade places underfoot, each patched with the other.", "A shallow groove in the stones marks where carts, barrels, and generations have rolled.", "Your boots find the dry stones by habit the town has taught the street itself.", "Moss keeps to the edges here, where nobody's errand ever quite reaches.", "The step up, the step down, the worn threshold: the ground keeps the town's diary."],
		["The air moves through here on its way somewhere else, carrying the town with it in pieces.", "A breeze worries at loose canvas, loose paper, and loose thoughts alike.", "Warmth gathers against the sunward walls and lends itself to whoever passes.", "The weather here feels borrowed from the fields beyond the roofs, green and patient.", "Dust turns in a slow column where the air cannot make up its mind.", "It is the kind of air that makes a deep breath feel like a small decision well made."]
	];
	private static readonly TOWN_LANDMARK: Record<string, string[]> = {
		"gate": ["The gateposts are carved with tally marks, one for every delver who came back up; the unmarked space is the point.", "A bell hangs by the gate, green with age. Nobody rings it for departures. For returns, sometimes.", "The stair mouth exhales cold air at ankle height, steady as something breathing in its sleep.", "Old warning signs layer the gatepost, each generation's handwriting sterner than the last."],
		"bank": ["The bank's stonework is the newest in town and still looks like it is bracing for an argument.", "A narrow slot in the bank wall takes deposits after hours. It has never once been robbed, which Elior mentions often.", "The bank step is worn in two places: where depositors stand, and where they hesitate.", "Iron bars shadow the bank windows in stripes, and every stripe is polished where hands test it."],
		"south-street": ["The cobbles here are worn into a shallow channel where rain runs toward the gate, as if the street itself drains downhill to the dungeon.", "A painted line on the wall marks how high the water rose one bad spring; children measure themselves against it.", "Doors along the street wear their numbers in different centuries of paint.", "A bench nobody owns faces the street here, and somebody always seems to have just left it."],
		"shop": ["Rose's window display is arranged like a dare: the good blade where the light hits it, the potions where your hand lands.", "A bell over the shop door rings in two tones, one for customers and one, Rose insists, for thieves.", "Price tags in the window are written, crossed out, and rewritten in a hand that enjoys itself.", "The counter's edge is notched where a thousand bargains were tapped out for emphasis."],
		"well": ["The well's crank is wrapped in cloth where a thousand palms wore the iron bright.", "Moss rings the well's shaded side in a perfect green collar, trimmed by nobody.", "The bucket comes up singing against the stones, a note the whole street knows.", "Initials crowd the well rim in overlapping generations, some carved over older, fainter ones."],
		"alley": ["The alley walls carry generations of chalk: arrows, initials, one very confident map of somewhere else.", "A drain grate here sings faintly when the wind is right, a note nobody can quite place.", "Crates stack into a staircase to nowhere, rearranged by hands that never sign their work.", "The rain barrel wears a lid, a brick, and a cat-shaped dent in the dust beside it", "The alley walls, scratched with tallies and generations of chalk, seem to whisper stories to the darkness."],
		"square": ["The fountain's basin is ringed with worn stone where generations have sat to watch the town go by.", "Benches face inward here, arranged for conversation and the gentle sport of noticing strangers.", "The fountain statue's plaque has worn to a shine where thumbs rub it for luck.", "Pigeons hold parliament on the fountain rim, adjourning only for thrown crumbs", "Pigeons strut about on the statue's shoulders, engaged in their nightly parliament."],
		"market": ["The stall frames are numbered in faded paint, some numbers twice, as if the market outgrew its own counting.", "Canvas patches in three colors shade the stalls; each patch, locals claim, marks a different storm.", "The scale with one pan missing still gets used, its owner weighing by memory and confidence.", "Crates bear the names of towns you have never heard of, in stencils older than the stalls."],
		"graveyard": ["The oldest stones lean at matching angles, as if listening to the same underground conversation.", "A low iron fence keeps the graveyard tidy; its gate latch is polished bright by careful hands.", "Flowers appear on the newest stones and the oldest alike; the town does not rank its remembering.", "A path worn between the rows shows which names still get visitors, and how often", "The gravestones, some old and weathered, others fresh, seem to hold a quiet, unspoken conversation."],
		"north-street": ["Flower boxes crowd the windows here, each one a small argument that the town is winning.", "The chimneys lean at companionable angles, and every roof wears its repairs like medals.", "Awnings stripe the street with shade, each shopkeeper's pattern a small flag of pride.", "A worn hollow in the dust mid-street is shaped exactly like a sleeping dog, whoever's turn it is to escape."],
		"inn": ["The inn's porch boards are worn smooth in the exact shape of people deciding whether to stay another night.", "A row of hooks by the inn door holds cloaks, hats, and one sword nobody has claimed in years.", "The guest book's ribbon marker has been moved so often its silk is worn to thread.", "Stew steam fogs the inn windows from inside, writing and erasing the common room all evening."],
		"spell-shop": ["The spell shop's upper windows glow at odd hours in colors that have no business being candlelight.", "Runes are chalked on the spell shop step, refreshed often enough that the chalk never quite fades.", "Scroll tubes in the window are labeled by school and, in smaller script, by trouble.", "A smell of ozone and old paper leaks under the door like the shop is thinking aloud", "The spell shop walls, whitewash, tar, and honest bare wood, seem to be holding a quiet conversation with each other."],
		"church": ["The church bell rope is frayed where hands have pulled it for weddings, warnings, and one memorable flood.", "Stained glass throws colored light across the church steps, moving slow as the day.", "The donation box is worn bright at the slot, generosity's small, repeated friction.", "Candle stubs in the window niche stand at heights that measure a hundred private hopes."],
		"shop-roof": ["Pigeons hold parliament on Rose's ridge, adjourning only for thrown crumbs and approaching boots.", "A weather vane over the shop points at the dungeon more often than chance allows."],
		"inn-roof": ["Chimney smoke rises past the inn roof in a column you could follow home from anywhere.", "Smooth pebbles line the inn ridge smallest to largest, a tiny staircase for birds."],
		"bank-roof": ["Every bank roof slab is numbered in faded paint, because Elior accounts for roofs too.", "A pigeon nest in the one unnumbered corner is lined with ledger ribbon."],
		"spell-shop-roof": ["Chalk runes ring Ali's chimney, refreshed often enough that the chalk never fades.", "The book-shaped weather vane turns pages in the wind, reading the sky."],
		"market-roof": ["Canvas awnings drum underfoot, holding rainwater in bright pockets between market days.", "Price tags from seasons past flutter from the stall frames, still advertising peaches."],
		"blacksmith": ["The forge's anvil is scarred bright where ten thousand honest blows landed; the quench barrel steams beside it.", "Racks of iron gear line the forge walls, every piece replaceable because Ben makes more.", "Lugnut the grey workshop cat supervises the forge from its warmest spot, inspecting boots for grease.", "The coal-bright hearth breathes with the bellows, and hammer-sound carries from the forge across town."],
		"blacksmith-roof": ["Heat shimmers off the forge roof tiles in a column you could steer by.", "Bent nails line the forge ridge, sorted by how badly they bent."],
		"mayor-hall": ["The mayor's hall flag snaps over flower boxes and a door that is always, pointedly, open.", "A charter under glass and a civic notice board anchor the mayor's hall."],
		"flower-garden": ["Raised beds and a worn bench anchor the flower garden; bees work the blooms like it is their job.", "A small sign in the flower garden reads: PLEASE ENJOY. THE BEES INSIST."],
		"woods-edge": ["The woods notice board is nailed to a post where town stops pretending it is in charge.", "Mushrooms ring a stump at the woods edge, and the trees get serious quickly."],
		"house-plot": ["A fence, good soil, and a FOR SALE sign mark the house plot.", "The house plot catches the morning sun like it was saving it for you."],
		"home-garden": ["Your garden beds wait in honest dirt and sun.", "Whatever you planted in your garden grows with the town's days."],
		"home-orchard": ["Young fruit trees stand in your orchard, taking their time.", "Your orchard grass grows long between the trees."],
		"home-interior": ["Your house holds its quiet the way a chest holds what you cannot bear to lose.", "The hearth, the bed, the locking door: your house, yours."],
		"shop-back-alley": ["Crates and barrels crowd the back alley behind Rose's shop; deliveries come this way.", "A cat-sized gap in the fence behind Rose's shop is worn smooth."],
		"spell-shop-back-alley": ["Chalk runes ring the back step behind Ali's spell shop, one just saying NO.", "The back alley behind Ali's shop hums faintly of ozone and old paper."],
		"retrain-shop": ["Twelve class banners hang at exactly the same height in Wickhin's retraining shop.", "Mirrors in Wickhin's shop show you a half-step to the left of yourself."],
		"retrain-shop-roof": ["Twelve small weather vanes on Wickhin's roof point twelve slightly different ways.", "A chalked practice sigil by Wickhin's chimney has a thoughtful line through it."],
		"inn-room": ["The room's floorboards creak in a pattern you could learn like a song, if you stayed long enough.", "Someone has scratched a tiny map of the town into the windowsill, gate and all.", "The chest's lid bears ring-marks from cups set down by travelers planning tomorrow.", "Through the floor comes the common room's murmur, muffled into something almost like weather."]
	};
	/** Short place-specific detail for the concise tier. */
	private static readonly TOWN_CONCISE_DETAIL: Record<string, string[]> = {
		"gate": ["The stairs below breathe cold up through the gate stones.", "Every road in town, followed honestly, ends at this gate."],
		"bank": ["Coin-sound carries through the bank walls, muffled and constant.", "The bank door could stop a siege or a sales pitch, whichever came first."],
		"south-street": ["The street slopes almost imperceptibly toward the dungeon, as if listening.", "Shutters along the street open in sequence as the town wakes", "Laundry hangs overhead like flags of a very small, very clean nation."],
		"shop": ["Something in the window catches your eye and holds it a moment too long.", "The shop smells of leather, oil, and profitable decisions."],
		"well": ["The well water below holds a coin-bright darkness.", "Rope, bucket, and patience: the town's oldest machine."],
		"alley": ["The alley keeps its own counsel and most of the town's shortcuts.", "Rain finds this place first and leaves it last."],
		"square": ["Everyone crosses the square eventually; the benches know it.", "The fountain mostly works, which the town counts as character."],
		"market": ["Between market days the stalls dream of crowds.", "Canvas, crates, and the ghosts of a hundred prices."],
		"graveyard": ["The graveyard is small, kept, and not nearly as quiet as it looks.", "Fresh flowers argue gently with old stone here."],
		"north-street": ["North Street wears its flower boxes like a festival that stayed.", "Inn-sign creak carries the length of the street."],
		"inn": ["Warmth and stew-smell spill from the inn door in equal measure.", "The inn sign says INN, as if daring the street to argue."],
		"spell-shop": ["The spell shop hums at a pitch you feel in your teeth.", "Ozone and old paper: learning has a smell, and this is it."],
		"church": ["Candlelight and sweeping: the church keeps its own hours.", "The church steps are worn by weddings, warnings, and worry."],
		"shop-roof": ["Warm shingles, chimney smoke, and the whole street below.", "The pigeons own this ridge and are letting you visit."],
		"inn-roof": ["The common room murmurs through the shingles below you.", "North Street unrolls below, flower boxes and all."],
		"bank-roof": ["Flat stone, iron railings, and a view of the dungeon stairs.", "Birds do not respect ledgers, whatever Elior says."],
		"spell-shop-roof": ["The roof hums faintly, and ozone tickles your nose.", "Runes ring the chimney in Ali's precise hand."],
		"market-roof": ["Canvas drum-tight under your boots, square laid out below.", "Between market days, the awnings dream of crowds."],
		"blacksmith": ["Hammer, hearth, and Lugnut supervising: the forge at work.", "Iron on the racks, coal in the hearth, Ben appraising your gear."],
		"blacksmith-roof": ["Warm tiles over the hearth's breath, whole town below.", "Everything up here is either hot or Lugnut's."],
		"mayor-hall": ["Flag, flower boxes, and a door pointedly open.", "Deeds, upgrades, and town-moving, all from one tidy hall."],
		"flower-garden": ["Bees, blooms, and a bench facing the flowers.", "The garden is tended with love and a very small trowel."],
		"woods-edge": ["Shade, birdsong, and a path that thinks about continuing.", "Town sounds reach the woods edge softened to a murmur."],
		"house-plot": ["Good soil, a fence, and a house that could be yours.", "Room for a garden, an orchard, and a porch."],
		"home-garden": ["Soil, sun, and whatever you planted.", "Your garden grows while you are away."],
		"home-orchard": ["Young trees and future fruit.", "The orchard takes its time, then gives generously."],
		"home-interior": ["Your floor, your walls, your locking door.", "Home, with storage that outlives you."],
		"shop-back-alley": ["Deliveries come this way; gossip leaves.", "Crates, barrels, and Rose's honest back door."],
		"spell-shop-back-alley": ["Chalk runes and a faint hum behind Ali's shop.", "One rune just says NO, in three alphabets."],
		"retrain-shop": ["Same person, new road, health untouched.", "Twelve banners, one tailor's dummy, three professions", "A sign in Wickhin's careful hand: 'I re-cut the coat, I do not touch the miles.'"],
		"retrain-shop-roof": ["Twelve vanes, twelve directions, one town deciding.", "Every roof looks like a choice somebody made."],
		"inn-room": ["Your room holds its quiet the way the chest holds your things.", "Downstairs murmurs; up here, the lock clicks and the day lets go."]
	};
	private static readonly TOWN_CLOSING: string[] = [
		"It is a small place, and it has decided, on balance, to keep going.",
		"Nothing here is grand, and almost everything here is kept.",
		"The town goes on around this spot, practiced and unhurried.",
		"You could learn this place by heart, given a season of evenings.",
		"For a town built over a dungeon, it spends a remarkable amount of effort on being ordinary.",
		"Somewhere below, the dark waits; up here, somebody is sweeping a step.",
		"It asks nothing of you but that you notice it, which feels like the town's whole philosophy.",
		"Delvers come and go; this corner of town remains, mending itself."
	];
	private static readonly NPC_ACTIVITY: Record<string, string[]> = {
		"Rose": ["Rose is re-pricing something that was already priced, purely to watch you notice.", "Rose counts stock under her breath, eyes on you, arithmetic flawless.", "Rose polishes a blade that is already sold in her mind, to you, at a price she is enjoying."],
		"Elior": ["Elior turns a ledger page, then turns it back, satisfied by both.", "Elior weighs a coin in his palm without looking at it, the way other people breathe.", "Elior aligns three stacks of coin by denomination, then by height, then by principle."],
		"Erika": ["Erika wipes a table that is already clean, listening to the room the way innkeepers do.", "Erika hums while she works, a tune with more verses than anyone remembers teaching her.", "Erika carries two bowls and a conversation at once, and drops neither."],
		"Ali": ["Ali annotates a margin, frowns, and annotates the annotation.", "Ali holds a scroll to the light, reading something that is not on the page.", "Ali sorts scrolls by trouble, murmuring the names like a roll call of old friends."],
		"Mousey": ["Mousey sets out bandages in a neat row, hopeful and realistic in equal measure.", "Mousey waters a small herb pot by the door, talking to it like a patient.", "Mousey sweeps the steps in short, thorough strokes, holy symbol catching the light."],
		"Ben": ["Ben looks up from the work, hammer paused, appraising your gear the way Rose appraises your purse.", "Ben quenches a blade and watches the steam like it owes him an answer.", "Ben scratches Lugnut behind one ear without looking, a treaty renewed daily."],
		"Liefling": ["Mayor Liefling knows every resident by name, including the ones who arrive with new faces.", "Liefling aligns the civic notice board's corners, satisfied by both."],
		"Wickhin": ["Wickhin looks up from a ledger of lives re-threaded.", "Wickhin measures you for a profession the way tailors measure shoulders."],
		"Skye": ["Skye arranges the blanket stall by value and by story, in that order.", "Skye turns a recovered trinket over once, pricing the memory as well as the metal."]
	};
	private static readonly NPC_DEAD: Record<string, string[]> = {
		"Rose": ["The shop bell still rings for customers; nobody answers it now.", "Dust outlines on the shelves remember every item Rose ever priced."],
		"Elior": ["The ledger lies open where Elior left it, the last column unfinished.", "Coin-sound no longer carries through these walls."],
		"Erika": ["The hearth is cold, and the common room holds its breath without her.", "The guest book lies closed; no new names will be welcomed here."],
		"Ali": ["The pigeonholes stand empty, and the ozone smell is fading from the step.", "Chalk runes on the step are weathering away, unrefreshed."],
		"Mousey": ["The herb pot by the door is dry, and the bandages are no longer laid out.", "No humming comes from the church steps anymore."],
		"Ben": ["The forge is cold and Lugnut's warm spot by the hearth is empty.", "No hammer sounds from the forge anymore."],
		"Liefling": ["The mayor's hall flag hangs at half-mast.", "Nobody is left to sell deeds or move the town."],
		"Wickhin": ["The banners hang still and the mirrors show only you.", "The class you have is the class you keep now."],
		"Skye": ["The blanket stall is gone from the gate, and what the dead carried stays lost."]
	};
	private static readonly LAMP_ACTIVITY: Record<string, string[]> = {
		"0": ["Lamp is mid-monologue to an audience of one pigeon, who is winning.", "Lamp gestures at the dungeon stairs like a tour guide for the damned.", "Lamp is explaining the town to nobody in particular, accurately."],
		"1": ["Lamp snores in a rhythm the whole street has learned to sleep through.", "Lamp sleeps with his hat over his face and one boot off, a professional at rest.", "Lamp's snoring rises and falls like a tide the town sets its clocks by."],
		"2": ["Lamp's song has verses about the dungeon, the well, and a woman named Prudence, in that order.", "Lamp sings to the fountain statue, who has heard it before and stays anyway.", "Lamp's latest verse is about you, and it is not entirely unflattering."]
	};
	private static readonly TOWN_LOOT_PRESENT: string[] = [
		"What lies unclaimed here has been left in plain sight, and the town is politely not touching it.",
		"Unclaimed things rest here under the town's unwritten law: finders, keepers, witnesses.",
		"Someone left valuables in the open here, and the town has agreed to pretend not to see them until you do."
	];
	private static readonly TOWN_LOOT_EMPTY: string[] = [
		"Whatever was left here has been picked clean; even the dust looks accounted for.",
		"The spot where things lay is bare now, swept by thorough hands.",
		"Nothing unclaimed remains here but the outline where it used to be."
	];

	// Dungeon sensory layers, by sense: architecture, light, smell,
	// sound, ground/touch, air. Picks choose distinct senses.
	private static readonly DUNGEON_SENSORY: string[][] = [
		["The stonework changes character here: older blocks below, hurried repairs above, as if two ages disagreed about this room.", "Arches carry the ceiling in uneven spans, and the floor slopes almost imperceptibly toward the dark.", "Tool marks score the walls in overlapping generations, none of them finishing the job.", "The room was squared by someone careful and then altered by someone in a hurry.", "A doorway has been bricked up, un-bricked, and bricked again, each time worse.", "The ceiling vaults where it can and sags where it must, negotiating with gravity."],
		["Your light finds the far corners last, and gives them back reluctantly.", "A thin gleam runs along wet stone, drawing the room's edges in silver.", "The dark here is not empty so much as unlit, and it knows the difference.", "Light clings to dust and damp, leaving the ceiling to guesswork.", "Shadows stack in the corners like stored furniture nobody claims.", "Every edge throws two shadows here, as if the room were lit from somewhere else as well."],
		["The air tastes of iron, wet earth, and a sweetness that does not belong underground.", "A smell of old smoke and older water settles at the back of your throat.", "Damp stone, rotted leather, and something faintly floral argue in the still air.", "It smells like a cellar that has been keeping secrets professionally.", "Mineral water and old ash share the air with something animal and long gone.", "A green smell rises from the cracks, moss and deep water conspiring."],
		["Water ticks somewhere out of sight, counting in no hurry at all.", "Your breathing sounds borrowed here, returned to you a half-beat late by the stone.", "A faint settling creak travels through the walls and thinks better of it.", "The silence has texture: drips, grit underfoot, and distance.", "Somewhere far off, stone shifts against stone, once, like a sleeper turning.", "Your heartbeat is audible here in a way it never is above ground."],
		["Grit and cold come up through your boots; the floor has opinions about temperature.", "The stone underfoot is worn into shallow dishes where feet have stood and waited.", "Damp slicks one patch of floor to a polish that reflects your light back at you.", "Loose grit shifts under your weight with a sound like distant applause.", "The wall, where your hand brushes it, is cold in layers: surface, then older cold beneath.", "A ridge of worn stone crosses the floor, the ghost of a threshold long removed."],
		["The air here is still in the way of sealed jars and held breath.", "A slow draft finds your neck, carrying a temperature from somewhere deeper.", "Dust hangs without settling, as if the room had forgotten how gravity finishes.", "The air pressure changes subtly at the doorway, a membrane between two depths.", "Cold pools at ankle height and warm stone breathes faintly above it.", "Each breath tastes of the room's whole history, distilled and unfiltered."]
	];
	private static readonly DUNGEON_LANDMARK: Record<string, string[]> = {
		"START": ["The stairwell breathes daylight down in a slow column of dust.", "Old chalk arrows near the stairs point both ways, some of them confident.", "Boot prints in the dust go in. Fewer, and more carefully, come back out.", "The seal-stone's warnings are carved in three hands, each less hopeful than the last."],
		"BOSS": ["Scuffed arcs on the floor mark where challengers have circled, and where some stopped circling.", "The banners stir without wind, or with a wind that comes from somewhere worse.", "Trophies line the walls: bent shields, a snapped spear, helmets with the dents still in them.", "The floor is swept clean in a wide circle, like a dueling ring that expects use."],
		"COMBAT": ["Claw and blade marks cross here at heights that tell an unpleasant story.", "The floor is scuffed in the pattern of things that pace and wait.", "A dark stain has soaked the stone in a shape nobody wants to measure.", "Broken furniture, or what the dungeon uses instead, is piled where something threw it."],
		"EMPTY": ["A shallow niche in one wall holds nothing but a cleaner patch of stone, souvenir-shaped.", "Someone once camped here: a ring of stones, cold ash, and a spoon left behind.", "The emptiness here feels curated, as if the room were emptied on purpose and recently.", "A single chalk tally stops at eleven, and the chalk itself is gone."],
		"LOOT": ["The dust is disturbed in a deliberate pattern, as if valuables were arranged to be found.", "A flat stone serves as a plinth here, worn smooth by things set down and taken up.", "Glints in the grit suggest the floor has been keeping small change for years.", "The room's best light falls exactly where the valuables are, which feels like a trap or a gift."],
		"HIDDEN": ["One stretch of wall is a shade too clean, the way a secret keeps house.", "The floor's grit lies thinner in one patch, swept by hands that meant to return.", "The mortar is newer in one place, repaired in a hurry by someone with something to hide.", "A draft where no draft should be worries the dust along one seam."],
		"FEATURE": ["The room seems arranged around its feature, the way a sentence arranges around a verb.", "Wear on the floor curves toward the feature and away again, a path of many intentions.", "Everything here points, subtly, at one thing, and the room knows you have noticed.", "Old offerings, old marks, old caution: the feature has a history of visitors."],
		"NPC": ["Signs of a temporary camp soften the room: a bedroll's ghost in the dust, a cup ring, patience.", "Someone has made this corner almost habitable, which down here counts as architecture.", "A small, defended patch of order holds against the dungeon's general entropy.", "Chalk marks near the camp count days, or visits, or something less comforting."]
	};
	/** Short room-kind detail for the concise tier. */
	private static readonly DUNGEON_KIND_CONCISE: Record<string, string[]> = {
		"START": ["Daylight feels far away already, though the stairs are right there.", "The entrance room holds its breath between two worlds."],
		"BOSS": ["The chamber is built for an audience, and the audience is you.", "Everything here is arranged around a ruler's idea of itself."],
		"COMBAT": ["Something has claimed this room and marked it thoroughly.", "The room's exits feel watched, even the one you came through."],
		"EMPTY": ["Emptiness, down here, is never quite a promise.", "The room offers nothing, which the dungeon rarely does for free."],
		"LOOT": ["Valuables in the open, in a place like this, are a kind of statement.", "The room glitters at the edges of your light."],
		"HIDDEN": ["The room feels like a held secret, seams and all.", "Something about the walls invites a second, slower look."],
		"FEATURE": ["One feature dominates the room and your attention with it.", "The room waits to see what you will do about its centerpiece."],
		"NPC": ["A lived-in corner, impossibly, in the middle of the dark.", "Someone else's survival has left marks here."]
	};
	private static readonly DUNGEON_CLOSING: string[] = [
		"Below the town's notice, this room keeps its own counsel.",
		"The dungeon does not explain itself; it only accumulates.",
		"Whatever this place was for, it has outlived the explanation.",
		"You are the newest thing here by several centuries.",
		"The stone will remember your passing no longer than it remembers anyone's.",
		"Somewhere above, a town sweeps its steps and does not think of this room at all.",
		"It is beautiful, in the way of things that were never meant to be seen again.",
		"The dark beyond your light is patient, and it can afford to be."
	];
	private static readonly FEATURE_DETAIL: Record<string, string[]> = {
		"cracked wall": ["The crack breathes cold air in slow pulses, and loose grit ticks down whenever the dungeon settles.", "Stones around the crack sound hollow, and the darkness inside it is a shade deeper than the room's.", "Dust has been disturbed at the crack's base in a pattern shaped like reaching."],
		"rubble pile": ["Between the stones: splintered wood, a bent nail, and gaps that go deeper than the pile should allow.", "A few stones look stacked rather than fallen, as if someone buried something and meant to return.", "The rubble's dust is undisturbed on top and scuffed at the edges, an invitation with a warning."],
		"statue": ["Offerings have worn a bright spot on the statue's foot; somebody down here still believes in luck.", "One eye is carved open, the other closed, and the base crack is newer than the statue.", "The face is worn smooth by centuries of hands touching it for luck, a shine no chisel made."],
		"fountain": ["The fountain's basin holds dark water and a reflection that lags a moment behind your light.", "Coins glint at the bottom, green with age, and the water smells of copper and rain.", "Mineral crust rings the basin at heights that record wetter years."],
		"altar": ["Candle stubs ring the altar in a careful circle, every one burned to a different height.", "The offering bowl is empty but polished by use; whatever answers here has been fed before.", "Old wax has built small stalagmites in the altar's shadowed corners."],
		"shelves": ["Jar labels survive in a cramped hand: dates, warnings, and one that only says 'again'.", "Most jars are empty or worse, but the shelves are deep and the back row hides in shadow.", "Dust outlines mark where things stood for years, then suddenly did not."],
		"bones": ["The bones are arranged by scavengers and time into something almost like a diagram.", "One skeleton still wears a belt, and belts have pouches.", "Some bones are animal, some are not, and the sorting was done by hunger, not malice."],
		"chest": ["The chest's hinges are oiled, its corners reinforced, its patience absolute.", "The lock is clean and the iron bands maintained -- someone tends it, or something pretends to be tended.", "Scratches around the latch say it has been opened carefully, and once, not carefully."]
	};
	private static readonly FEATURE_RESOLVED: Record<string, string> = {
		"cracked wall": "The crack has given up what it was hiding; only cold air moves in it now.",
		"rubble pile": "The rubble has been turned over thoroughly, its secret spent.",
		"statue": "The statue's base stands open and empty, its luck already collected.",
		"fountain": "The fountain basin has been fished clean of everything but water and wishes.",
		"altar": "The altar's bowl sits empty, its bargain already struck.",
		"shelves": "The shelves have been searched to the back row; only labels and dust remain.",
		"bones": "The bones have been picked over; even the belt pouch is empty now.",
		"chest": "The chest stands open, its secrets already given up."
	};
	private static readonly NPC_KIND_ACTIVITY: Record<string, string[]> = {
		"wounded": ["Their breathing is shallow but steady, and they keep one hand near their weapon even hurt.", "Blood has dried in a careful arc where they dragged themselves to this corner."],
		"prisoner": ["The shackles are old iron, newer than the wall ring they hang from.", "They watch your hands first, then your face, the way the chained learn to."],
		"pilgrim": ["The pilgrim's pack is mostly shrine offerings and very little food, which explains a lot.", "Prayer beads move through their fingers without their eyes ever leaving you."],
		"ghost": ["The ghost's outline thins where your light is strongest, like breath on cold glass.", "Cold gathers around the ghost in a shape the room's air cannot explain."],
		"merchant": ["The merchant's pack is open in careful rows, priced in a hand like a fence. Everything is finite, including patience.", "Coins move through their fingers while they watch you decide. The ledger is already open."],
		"rival": ["The rival's gear is laid out in the order of someone who expects to leave quickly.", "The rival sizes up your pack the way Rose sizes up a purse, professionally."]
	};
	private static readonly DARK_TOUCH: string[] = [
		"It is pitch dark, stone cold under your hand and grit shifting where you stand.",
		"Darkness, complete and close: fingers find a wall, boots find uneven stone.",
		"No light reaches here at all, and the room is a shape your hands and ears must guess at.",
		"Black, wall to wall, navigable only by touch, breath, and memory of the doorway."
	];
	private static readonly DARK_SENSE: string[] = [
		"Wet stone, iron, and old ash smell stronger without sight to argue with them.",
		"Water ticks somewhere in the black, and the drips measure a room you cannot see.",
		"A slow draft crosses your face, carrying cold from somewhere deeper in.",
		"Your own breathing comes back off unseen walls, a half-beat late.",
		"Dust and damp coat your tongue; the air has been sealed in here a long time.",
		"Somewhere, grit settles with a sound like a held breath letting go."
	];
	// Darkvision dim tier: shapes and outlines in grey, no color,
	// no fine detail (5e). Seeded per room like the dark tier.
	private static readonly DIM_SHAPE: string[] = [
		"Darkvision turns the black to grey: walls, floor, and the room's rough shape, all outline and no detail.",
		"In darkvision the room is a grey sketch of itself -- edges and masses, nothing fine enough to read by.",
		"Your darkvision finds the room's shape in shades of grey: where the walls run, where the floor dips, nothing more.",
		"Grey on grey, the room resolves into outlines. Color and detail stay with whatever light you bring."
	];
	private static readonly DIM_SENSE: string[] = [
		"Stone, damp, and old air smell the same whether you can see their shapes or not.",
		"Water ticks somewhere in the grey, and the drips agree with the outlines.",
		"A slow draft crosses the room, carrying cold from somewhere deeper in.",
		"Dust hangs undisturbed in the dim; nothing here has moved in a long while."
	];
	private static readonly EXAMINE_DETAIL: Record<string, string[]> = {
		"exit": ["The passage beyond breathes a different temperature than this room, which is its own kind of signpost.", "Wear at the threshold is deepest in the middle, where generations of boots agreed on the path."],
		"door": ["The hinges are older than the door, and the door is older than it admits.", "Scratches at handle height record every hand that hesitated here."],
		"wall": ["The mortar holds fingerprints, pressed in when it was wet by someone whose name is gone.", "Up close the stone is layered like pages, each stratum a different century's weather."],
		"chest": ["The wood is dark with handling; the lock, by contrast, looks almost new.", "Scratches around the latch say it has been opened carefully, and once, not carefully."],
		"statue": ["The stone is smoother where hands have touched it for luck, a shine no chisel made.", "One eye is carved open, the other closed; the sculptor left no explanation."],
		"fountain": ["Mineral crust rings the basin at heights that record wetter years.", "The water is cold enough to ache, and clearer than it has any right to be."],
		"altar": ["The offering bowl's polish is brightest at the rim, where hopeful fingers have rested.", "Old wax has built small stalagmites in the altar's shadowed corners."],
		"shelves": ["The shelf boards sag in curves that remember every jar's weight.", "Dust outlines mark where things stood for years, then suddenly did not."],
		"bones": ["Some of the bones are animal, some are not, and the sorting was done by hunger, not malice.", "A tooth mark here, a clean cut there: the room's history written small."],
		"well": ["The rope is spliced in three places, each splice a story the town tells differently.", "The bucket's rim is dented in a pattern that matches the well's stones exactly."],
		"sign": ["The paint is layered: new letters over old, and the old ones showing through like memory.", "Someone has corrected the spelling twice, in two different hands."],
		"board": ["Pin holes outnumber the notices a hundred to one; the board remembers every errand.", "The oldest notice is faded to a ghost of handwriting, still pinned like it matters."],
		"bed": ["The blanket is mended in thread that almost matches, by someone who cared almost enough.", "The mattress holds the shape of a hundred tired travelers and keeps every secret."],
		"window": ["The glass is wavy with age, bending the street into a softer version of itself.", "Condensation ghosts the corners where warm room meets cold morning."],
		"coins": ["The coins are mixed ages and mints, a pocketful of the town's whole economy.", "One coin is bent, one is bitten, and one is far too clean for where it lay."],
		"gravestone": ["The carving is deepest where the name is, as if the mason wanted that part to last longest.", "Lichen has colonized the letters it likes and left the rest to weather."],
		"cat": ["The cat's eyes take your measure and file it under 'probably harmless, possibly useful'.", "Whiskers forward, tail still: you are being assessed by an expert."],
		"fountain-town": ["Coins glint under the fountain water, wishes in copper and one in electrum.", "The statue's plaque is worn smooth where thumbs have rubbed for luck."],
		"generic": ["Up close it has the worn, specific look of a thing that has been used, kept, and used again.", "Details reward the look: repairs, wear, and one small mark somebody left on purpose.", "It is ordinary in the way only well-kept things are, which down here is its own statement.", "The closer you look, the more hands it seems to have passed through."]
	};

	/** FNV-1a 64 pick with fmix64 avalanche; stable across runs. */
	static pick(key: string, salt: string, count: number): number {
		let hash = 0xcbf29ce484222325n;
		for (const byte of new TextEncoder().encode(key + "|" + salt)) {
			hash ^= BigInt(byte);
			hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
		}
		hash ^= hash >> 33n;
		hash = (hash * 0xff51afd7ed558ccdn) & 0xffffffffffffffffn;
		hash ^= hash >> 33n;
		hash = (hash * 0xc4ceb9fe1a85ec53n) & 0xffffffffffffffffn;
		hash ^= hash >> 33n;
		return Number(hash % BigInt(count));
	}

	private static from(key: string, salt: string, options: string[]): string {
		return options[Descriptions.pick(key, salt, options.length)];
	}

	/** Like from(), but look-tier picks rotate one option on, so a
	 * state sentence never repeats the concise tier verbatim. */
	private static fromTier(key: string, salt: string, options: string[],
			look: boolean): string {
		const index = (Descriptions.pick(key, salt, options.length)
			+ (look ? 1 : 0)) % options.length;
		return options[index];
	}

	/**
	 * `count` sensory sentences from distinct senses, seeded by
	 * key+salt, never repeating a sentence in `exclude` (used so the
	 * look tier never echoes the concise tier verbatim).
	 */
	private static sensoryLayers(table: string[][], key: string, salt: string,
			count: number, exclude: Set<string>): string[] {
		const order = table.map((_, i) => i).sort((a, b) =>
			Descriptions.pick(key, salt + "-sense" + a, 1000003)
			- Descriptions.pick(key, salt + "-sense" + b, 1000003));
		const out: string[] = [];
		for (const category of order) {
			if (out.length >= count) {
				break;
			}
			const options = table[category];
			let index = Descriptions.pick(key, salt + "-line" + category, options.length);
			for (let tries = 0; tries < options.length
					&& (exclude.has(options[index]) || out.includes(options[index])); tries++) {
				index = (index + 1) % options.length;
			}
			if (!exclude.has(options[index]) && !out.includes(options[index])) {
				out.push(options[index]);
			}
		}
		return out;
	}

	private static joinUnique(parts: string[]): string {
		const seen = new Set<string>();
		const out: string[] = [];
		for (const part of parts) {
			const text = part.trim();
			if (text !== "" && !seen.has(text)) {
				seen.add(text);
				out.push(text);
			}
		}
		return out.join(" ");
	}

	/**
	 * Whether a generated room is dark: seeded by hash, never by
	 * generation RNG, so dungeon contents/parity are untouched.
	 * Entrance and boss rooms are never dark; roughly a quarter of
	 * the rest are.
	 */
	static darkForRoom(seed: number | bigint, floor: number, roomId: number,
			kind: string): boolean {
		if (kind === "START" || kind === "BOSS") {
			return false;
		}
		return Descriptions.pick(seed + "|" + floor + "|" + roomId + "|" + kind,
			"dark-room", 100) < 26;
	}

	static isDarkUnlit(state: DungeonDescriptionState): boolean {
		return state.dark === true && state.lit !== true;
	}

	/**
	 * The three authored light tiers (0.7.1): "lit" (full detail),
	 * "dim" (dark room + Darkvision: shapes/outlines, no color or
	 * fine detail), "pitch" (dark room, no Darkvision: terse
	 * non-visual only). Search/loot detail needs "lit" either way.
	 */
	static lightMode(state: DungeonDescriptionState):
			"lit" | "dim" | "pitch" {
		if (!Descriptions.isDarkUnlit(state)) {
			return "lit";
		}
		return state.darkvision === true ? "dim" : "pitch";
	}

	private static townKey(state: TownDescriptionState): string {
		return state.townName + "|" + state.tileId;
	}

	private static catSentence(state: TownDescriptionState, look: boolean): string | null {
		const name = state.catName ?? "The cat";
		const color = state.catColor ?? "small";
		if (state.catState === "here") {
			return look
				? name + ", the " + color + " church cat, watches from the best hiding spot here, tail curled, answers to nothing."
				: "A " + color + " cat is hiding here, watching you decide what to do about it.";
		}
		if (state.catState === "carried") {
			return look
				? name + " rides in your arms through here, purring like a small engine and shedding on everything."
				: name + " the cat rides in your arms, purring.";
		}
		return null;
	}

	/** Every applicable town state sentence, most important first. */
	private static townStateSentences(state: TownDescriptionState,
			look: boolean): string[] {
		const key = Descriptions.townKey(state);
		const parts: string[] = [];
		const cat = Descriptions.catSentence(state, look);
		if (cat != null && state.catState === "here") {
			parts.push(cat);
		}
		if (state.npcName != null && !state.npcAlive) {
			const dead = Descriptions.NPC_DEAD[state.npcName];
			parts.push(dead != null
				? Descriptions.fromTier(key, "npc-dead", dead, look)
				: "The absence is the loudest thing here now; " + state.npcName
					+ " will not be coming back to this place.");
			if (look) {
				parts.push("The absence is the loudest thing here now; "
					+ state.npcName + " will not be coming back to this place.");
			}
		} else if (state.npcName != null) {
			const activity = Descriptions.NPC_ACTIVITY[state.npcName];
			if (activity != null) {
				parts.push(Descriptions.fromTier(key, "npc", activity, look));
			}
		}
		if (state.lampHere) {
			const lamp = Descriptions.LAMP_ACTIVITY[String(state.lampMood)]
				?? Descriptions.LAMP_ACTIVITY["0"];
			parts.push(Descriptions.fromTier(key, "lamp", lamp, look));
		}
		if (state.skyeHere) {
			parts.push(Descriptions.from(key, "skye", Descriptions.NPC_ACTIVITY["Skye"]));
		}
		if (cat != null && state.catState === "carried") {
			parts.push(cat);
		}
		if (state.lootState === "present") {
			parts.push(Descriptions.fromTier(key, "loot",
				Descriptions.TOWN_LOOT_PRESENT, look));
		} else if (state.lootState === "empty"
				&& ((state.npcName != null && !state.npcAlive) || look)) {
			parts.push(Descriptions.fromTier(key, "loot-empty",
				Descriptions.TOWN_LOOT_EMPTY, look));
		}
		if (parts.length === 0 && state.feature != null) {
			parts.push("The " + state.feature + " draws the eye the way it "
				+ "draws everyone's, eventually.");
		}
		return parts;
	}

	/**
	 * Concise entry tier: 2-4 sentences (place detail, one sensory
	 * layer, the most important state sentence; a second state
	 * sentence joins when the place is crowded with story).
	 */
	static townConcise(state: TownDescriptionState): string {
		const key = Descriptions.townKey(state);
		const detail = Descriptions.TOWN_CONCISE_DETAIL[state.tileId];
		const parts: string[] = [];
		if (detail != null) {
			parts.push(Descriptions.from(key, "concise-detail", detail));
		}
		const stateParts = Descriptions.townStateSentences(state, false);
		parts.push(...Descriptions.sensoryLayers(Descriptions.TOWN_SENSORY,
			key, "town", stateParts.length > 0 ? 1 : 2, new Set(parts)));
		if (stateParts.length > 0) {
			parts.push(stateParts[0]);
			// A dead NPC or a hiding cat plus company earns a 4th.
			if (stateParts.length > 1 && (state.catState === "here"
					|| (state.npcName != null && !state.npcAlive))) {
				parts.push(stateParts[1]);
			}
		}
		return Descriptions.joinUnique(parts);
	}

	/** Look-around tier: landmark + three senses + all state + closing. */
	static townLook(state: TownDescriptionState): string {
		const key = Descriptions.townKey(state);
		const landmark = Descriptions.TOWN_LANDMARK[state.tileId];
		const parts: string[] = [];
		parts.push(landmark != null
			? Descriptions.from(key, "landmark", landmark)
			: Descriptions.sensoryLayers(Descriptions.TOWN_SENSORY, key,
				"town-landmark", 1, new Set())[0]);
		const concise = new Set(Descriptions.townConcise(state).split(". ")
			.map(s => s.endsWith(".") ? s : s + "."));
		parts.push(...Descriptions.sensoryLayers(Descriptions.TOWN_SENSORY,
			key, "town-look", 3, new Set([...concise, ...parts])));
		const stateParts = Descriptions.townStateSentences(state, true);
		if (stateParts.length > 0) {
			parts.push(...stateParts);
		} else if (state.feature != null) {
			parts.push("The " + state.feature + " rewards the slower look: "
				+ "worn, kept, and quietly central to how this place works.");
		}
		parts.push(Descriptions.from(key, "town-closing", Descriptions.TOWN_CLOSING));
		return Descriptions.joinUnique(parts);
	}

	private static dungeonKey(state: DungeonDescriptionState): string {
		return state.floor + "|" + state.roomId + "|" + state.kind + "|" + state.keyText;
	}

	/** Terse non-visual text for a dark, unlit room. */
	static dungeonDark(state: DungeonDescriptionState, look = false): string {
		const key = Descriptions.dungeonKey(state);
		const parts: string[] = [
			Descriptions.from(key, "dark-touch", Descriptions.DARK_TOUCH),
			Descriptions.from(key, "dark-sense", Descriptions.DARK_SENSE),
		];
		if (state.enemyAlive && !state.mimic) {
			parts.push("Something else breathes in the dark with you, "
				+ "slow and deliberate, and it knows you are here.");
		} else if (state.npcPresent) {
			parts.push("Someone is here in the black with you; "
				+ "you can hear them shift, waiting.");
		}
		if (look) {
			parts.push(state.canLight
				? "Your Light cantrip would tell you what this room actually holds."
				: "Without light, this room keeps everything but its smell and its sounds.");
		}
		return Descriptions.joinUnique(look ? parts : parts.slice(0, 2));
	}

	/**
	 * Darkvision dim text for a dark, unlit room: the room's shape,
	 * who/what is in it as outlines, and the honest limit -- fine
	 * detail, searching, and loot identification need real light.
	 */
	static dungeonDim(state: DungeonDescriptionState, look = false): string {
		const key = Descriptions.dungeonKey(state);
		const parts: string[] = [
			Descriptions.from(key, "dim-shape", Descriptions.DIM_SHAPE),
		];
		if (state.enemyAlive && !state.mimic) {
			parts.push(state.enemyName != null
				? "One outline is a " + state.enemyName.toLowerCase()
					+ ", grey and patient, watching you back."
				: "One outline in the grey is alive, and watching you back.");
		} else if (state.mimic && state.enemyAlive) {
			parts.push("A chest-shaped outline sits in the grey, "
				+ "very still. Darkvision cannot tell you more than that.");
		} else if (state.npcPresent) {
			parts.push("A person's outline waits in the grey, "
				+ "features lost to the dim.");
		}
		if (state.feature != null && !state.featureResolved
				&& !(state.mimic && state.feature === "chest")) {
			parts.push("The outline of a " + state.feature
				+ " breaks the room's grey; its details need real light.");
		}
		if (state.lootPresent) {
			parts.push("Small shapes lie on the floor -- loot, "
				+ "by their outlines; the dim keeps their fine detail.");
		}
		parts.push(Descriptions.from(key, "dim-sense",
			Descriptions.DIM_SENSE));
		if (look) {
			parts.push(state.canLight
				? "Searching and fine detail still want real light; "
					+ "your Light cantrip would provide it."
				: "Searching and fine detail still want real light; "
					+ "darkvision only keeps you from walking into walls.");
		}
		return Descriptions.joinUnique(look ? parts : parts.slice(0, 3));
	}

	/**
	 * Replacement entry text when the stored seeded description no
	 * longer matches the room (boss dead), else null. Dark unlit
	 * rooms get dungeonDark instead, from the caller.
	 */
	static dungeonEntryOverride(state: DungeonDescriptionState): string | null {
		if (Descriptions.lightMode(state) !== "lit") {
			return null;
		}
		if (state.boss && (state.bossDefeated || !state.enemyAlive)) {
			return "A great chamber, wider than the rest, its far wall hung with "
				+ "tattered banners. The throne room stands empty now, and the "
				+ "silence where its ruler was is the loudest thing in it. "
				+ "Trophies watch an empty ring, waiting for a ruler who is not coming back.";
		}
		return null;
	}

	/** Every applicable dungeon state sentence, most important first. */
	private static dungeonStateSentences(state: DungeonDescriptionState,
			look: boolean): string[] {
		const key = Descriptions.dungeonKey(state);
		const parts: string[] = [];
		if (state.boss && (state.bossDefeated || !state.enemyAlive)) {
			parts.push(Descriptions.fromTier(key, "boss-dead", [
				"Scuffed arcs on the floor end where the fight did.",
				"Whatever ruled here expected challengers; it did not expect you.",
				"The banners hang limp now, their audience gone."], look));
		} else if (state.mimic && state.enemyAlive) {
			parts.push("The chest is very still -- better at it than chests usually are.");
		} else if (state.enemyAlive) {
			parts.push(state.boss
				? "It has arranged this room around itself, and you are now part of the arrangement."
				: "It has marked your light and is deciding what you are worth.");
			if (look && state.enemyName != null) {
				parts.push("The " + state.enemyName.toLowerCase()
					+ " keeps the room's best ground and watches your hands, not your face.");
			}
		}
		if (state.npcPresent && state.npcKind != null) {
			const activity = Descriptions.NPC_KIND_ACTIVITY[state.npcKind];
			if (activity != null) {
				parts.push(Descriptions.fromTier(key, "npc", activity, look));
			}
		} else if (state.npcDead && state.npcKind != null) {
			parts.push("Whoever waited here is beyond waiting now; "
				+ "the room keeps their corner the way they left it.");
		}
		if (state.feature != null) {
			if (state.featureResolved) {
				parts.push(Descriptions.FEATURE_RESOLVED[state.feature]
					?? "The " + state.feature + " has given up what it was hiding.");
			} else {
				const detail = Descriptions.FEATURE_DETAIL[state.feature];
				if (detail != null) {
					parts.push(Descriptions.fromTier(key, "feature", detail, look));
				}
			}
		}
		if (state.dark && state.lit) {
			parts.push("Your light fills the room properly now: corners, "
				+ "cracks, and the small honest details the dark was keeping.");
		}
		if (state.lootPresent) {
			parts.push(Descriptions.fromTier(key, "loot", [
				"What lies in the open has been left where a careful eye would find it first.",
				"Valuables catch your light from the floor, unguarded and therefore suspicious.",
				"Something worth taking rests in plain sight, daring you to be quick about it."], look));
		} else if (state.kind === "LOOT" || (look && state.featureResolved)) {
			parts.push("The place where valuables lay is picked over; "
				+ "only the arrangement of dust remains.");
		}
		if (state.searched) {
			parts.push(Descriptions.fromTier(key, "searched", [
				"Your own search marks are the freshest writing here.",
				"Scuffed dust and turned stones record your earlier thoroughness.",
				"You have been over this room by hand; it shows, in the neatest places."], look));
		}
		return parts;
	}

	/**
	 * Concise entry tier: 2-4 sentences (room-kind detail, one
	 * sensory layer, the most important state sentence). Dark
	 * unlit rooms stay terse instead.
	 */
	static dungeonConcise(state: DungeonDescriptionState): string {
		if (Descriptions.lightMode(state) === "pitch") {
			return Descriptions.dungeonDark(state, false);
		}
		if (Descriptions.lightMode(state) === "dim") {
			return Descriptions.dungeonDim(state, false);
		}
		const key = Descriptions.dungeonKey(state);
		const parts: string[] = [];
		const kindDetail = Descriptions.DUNGEON_KIND_CONCISE[state.kind]
			?? Descriptions.DUNGEON_KIND_CONCISE["EMPTY"];
		parts.push(Descriptions.from(key, "kind-concise", kindDetail));
		const stateParts = Descriptions.dungeonStateSentences(state, false);
		parts.push(...Descriptions.sensoryLayers(Descriptions.DUNGEON_SENSORY,
			key, "dungeon", stateParts.length > 0 ? 1 : 2, new Set(parts)));
		if (stateParts.length > 0) {
			parts.push(stateParts[0]);
			if (stateParts.length > 1 && state.enemyAlive && state.npcPresent) {
				parts.push(stateParts[1]);
			}
		}
		return Descriptions.joinUnique(parts);
	}

	/** Look-around tier: landmark + three senses + all state + closing. */
	static dungeonLook(state: DungeonDescriptionState): string {
		if (Descriptions.lightMode(state) === "pitch") {
			return Descriptions.dungeonDark(state, true);
		}
		if (Descriptions.lightMode(state) === "dim") {
			return Descriptions.dungeonDim(state, true);
		}
		const key = Descriptions.dungeonKey(state);
		const landmark = Descriptions.DUNGEON_LANDMARK[state.kind]
			?? Descriptions.DUNGEON_LANDMARK["EMPTY"];
		const parts: string[] = [Descriptions.from(key, "landmark", landmark)];
		const concise = new Set(Descriptions.dungeonConcise(state).split(". ")
			.map(s => s.endsWith(".") ? s : s + "."));
		parts.push(...Descriptions.sensoryLayers(Descriptions.DUNGEON_SENSORY,
			key, "dungeon-look", 3, new Set([...concise, ...parts])));
		const stateParts = Descriptions.dungeonStateSentences(state, true);
		if (stateParts.length > 0) {
			parts.push(...stateParts);
		} else {
			const kindDetail = Descriptions.DUNGEON_KIND_CONCISE[state.kind]
				?? Descriptions.DUNGEON_KIND_CONCISE["EMPTY"];
			parts.push(Descriptions.from(key, "kind-look", kindDetail));
		}
		parts.push(Descriptions.from(key, "dungeon-closing",
			Descriptions.DUNGEON_CLOSING));
		return Descriptions.joinUnique(parts);
	}

	/**
	 * One close-look sentence appended to a thin examine text;
	 * empty for already-rich text and NPC sheets.
	 */
	static examineDetail(key: string, targetName: string, existingText: string): string {
		if (existingText == null || existingText.length > 300
			|| existingText.includes(" -- level ")) {
			return "";
		}
		const target = (targetName ?? "").toLowerCase();
		let category = "generic";
		const rules: string[][] = [
			["cat"], ["gravestone", "memorial", "headstone"],
			["exit", "passage"], ["door", "stairs", "gate"],
			["chest", "storage", "trunk"], ["statue"],
			["fountain"], ["altar"], ["shelves", "shelf"],
			["bones", "skeleton"], ["well"],
			["notice board", "board"], ["sign"],
			["bed", "cot"], ["window"],
			["coins", "coin"],
			["wall", "floor", "ceiling", "shadow", "room"]];
		const categories = ["cat", "gravestone", "exit", "door", "chest", "statue",
			"fountain", "altar", "shelves", "bones", "well", "board", "sign",
			"bed", "window", "coins", "wall"];
		outer:
		for (let i = 0; i < rules.length; i++) {
			for (const word of rules[i]) {
				if (target.includes(word)) {
					category = categories[i];
					break outer;
				}
			}
		}
		const options = Descriptions.EXAMINE_DETAIL[category]
			?? Descriptions.EXAMINE_DETAIL["generic"];
		return " " + options[Descriptions.pick(key + "|" + target, "examine", options.length)];
	}
}
