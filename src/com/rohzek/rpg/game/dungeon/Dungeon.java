package com.rohzek.rpg.game.dungeon;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.EnemyFactory;
import com.rohzek.rpg.game.dungeon.Room.Kind;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.npc.NpcSheet;

/**
 * A generated dungeon floor. Replaces the recovered 2018 generator,
 * whose MakePath stair-stepped south every step (running off the grid
 * or overshooting the boss) and linked rooms to themselves.
 *
 * Generation, all from one seed so a floor is reproducible:
 * <ol>
 * <li>Start and boss rooms are placed far apart.</li>
 * <li>A winding path between them is carved by randomized DFS with a
 * minimum length and at least two direction changes -- guaranteed
 * connected, never a straight line.</li>
 * <li>Random branch walks grow dead ends off the path (better loot
 * odds out there), and sometimes an extra connection makes a loop.</li>
 * <li>Contents are assigned by weight with placement rules, and each
 * room gets a seeded template description.</li>
 * <li>BFS verifies start reaches boss before the floor is accepted.</li>
 * </ol>
 */
public class Dungeon
{
	public int width;
	public int height;
	public int floor;
	public long seed;
	public List<Room> rooms = new ArrayList<>();
	public int startId;
	public int bossId;

	/** For save/load reconstruction; generation fills the fields in. */
	public Dungeon()
	{
	}

	public Room room(int id)
	{
		for (Room room : this.rooms)
		{
			if (room.id == id)
			{
				return room;
			}
		}
		return null;
	}

	public Room roomAt(int x, int y)
	{
		for (Room room : this.rooms)
		{
			if (room.x == x && room.y == y)
			{
				return room;
			}
		}
		return null;
	}

	public Room start()
	{
		return room(this.startId);
	}

	public Room bossRoom()
	{
		return room(this.bossId);
	}

	/** The room through an exit, or null if there's no exit that way. */
	public Room neighbor(Room from, Direction direction)
	{
		if (!from.exits.contains(direction))
		{
			return null;
		}
		return roomAt(from.x + direction.dx, from.y + direction.dy);
	}

	/** BFS shortest path of room ids from start to boss, or empty if none. */
	public List<Integer> shortestPath()
	{
		Map<Integer, Integer> cameFrom = new HashMap<>();
		ArrayDeque<Integer> queue = new ArrayDeque<>();
		queue.add(this.startId);
		cameFrom.put(this.startId, -1);
		while (!queue.isEmpty())
		{
			int current = queue.remove();
			if (current == this.bossId)
			{
				break;
			}
			Room room = room(current);
			for (Direction direction : room.exits)
			{
				Room next = neighbor(room, direction);
				if (next != null && !cameFrom.containsKey(next.id))
				{
					cameFrom.put(next.id, current);
					queue.add(next.id);
				}
			}
		}
		List<Integer> path = new ArrayList<>();
		if (!cameFrom.containsKey(this.bossId))
		{
			return path;
		}
		for (int at = this.bossId; at != -1; at = cameFrom.get(at))
		{
			path.add(at);
		}
		Collections.reverse(path);
		return path;
	}

	/**
	 * The guaranteed winding route, checked on the shortest path so a
	 * loop connection can never shortcut it into a straight line:
	 * at least 7 + floor steps and at least two direction changes.
	 */
	public boolean meetsPathMinimums()
	{
		List<Integer> path = shortestPath();
		if (path.isEmpty() || path.size() - 1 < 7 + this.floor)
		{
			return false;
		}
		return pathDirectionChanges(path) >= 2;
	}

	/** Direction changes along a room-id path. */
	public int pathDirectionChanges(List<Integer> path)
	{
		int changes = 0;
		Direction previous = null;
		for (int i = 0; i + 1 < path.size(); i++)
		{
			Room from = room(path.get(i));
			Room to = room(path.get(i + 1));
			Direction direction = null;
			for (Direction candidate : Direction.values())
			{
				if (from.x + candidate.dx == to.x && from.y + candidate.dy == to.y)
				{
					direction = candidate;
				}
			}
			if (previous != null && direction != previous)
			{
				changes++;
			}
			previous = direction;
		}
		return changes;
	}

	public int deadEndCount()
	{
		int count = 0;
		for (Room room : this.rooms)
		{
			if (room.isDeadEnd())
			{
				count++;
			}
		}
		return count;
	}

	// ------------------------------------------------------------------
	// Generation
	// ------------------------------------------------------------------

	public static Dungeon generate(long seed, int floor)
	{
		Random random = new Random(seed);
		for (int attempt = 0; attempt < 200; attempt++)
		{
			Dungeon dungeon = tryGenerate(seed, floor, random);
			if (dungeon != null && dungeon.meetsPathMinimums())
			{
				return dungeon;
			}
		}
		// Practically unreachable; the property tests cover 1000+ seeds.
		throw new IllegalStateException("Could not generate a solvable dungeon for seed " + seed);
	}

	private static Dungeon tryGenerate(long seed, int floor, Random random)
	{
		Dungeon dungeon = new Dungeon();
		dungeon.seed = seed;
		dungeon.floor = floor;
		int size = 7 + Math.min(3, (floor - 1) / 2);
		dungeon.width = size;
		dungeon.height = size;

		int minSteps = 7 + floor;
		int maxSteps = minSteps + 6;

		// Place start and boss far apart.
		int[] start = null;
		int[] boss = null;
		for (int i = 0; i < 200 && boss == null; i++)
		{
			int[] candidateStart = { random.nextInt(size), random.nextInt(size) };
			int[] candidateBoss = { random.nextInt(size), random.nextInt(size) };
			int manhattan = Math.abs(candidateStart[0] - candidateBoss[0])
					+ Math.abs(candidateStart[1] - candidateBoss[1]);
			if (manhattan >= Math.max(6, minSteps - 3))
			{
				start = candidateStart;
				boss = candidateBoss;
			}
		}
		if (boss == null)
		{
			return null;
		}

		List<int[]> path = carvePath(size, start, boss, minSteps, maxSteps, random);
		if (path == null)
		{
			return null;
		}

		Map<String, Room> byCell = new HashMap<>();
		int nextId = 0;
		for (int[] cell : path)
		{
			Room room = new Room(nextId++, cell[0], cell[1]);
			dungeon.rooms.add(room);
			byCell.put(cellKey(cell[0], cell[1]), room);
		}
		for (int i = 0; i + 1 < path.size(); i++)
		{
			connect(byCell.get(cellKey(path.get(i)[0], path.get(i)[1])),
					byCell.get(cellKey(path.get(i + 1)[0], path.get(i + 1)[1])));
		}
		dungeon.startId = byCell.get(cellKey(start[0], start[1])).id;
		dungeon.bossId = byCell.get(cellKey(boss[0], boss[1])).id;

		// Grow dead-end branches off the main path.
		int targetRooms = path.size() + 4 + floor + random.nextInt(4);
		int guard = 0;
		while (dungeon.rooms.size() < targetRooms && guard++ < 300)
		{
			Room from = dungeon.rooms.get(random.nextInt(dungeon.rooms.size()));
			int branchLength = 1 + random.nextInt(3);
			Room current = from;
			for (int step = 0; step < branchLength && dungeon.rooms.size() < targetRooms; step++)
			{
				List<Direction> options = new ArrayList<>();
				for (Direction direction : Direction.values())
				{
					int nx = current.x + direction.dx;
					int ny = current.y + direction.dy;
					if (nx >= 0 && ny >= 0 && nx < size && ny < size && !byCell.containsKey(cellKey(nx, ny)))
					{
						options.add(direction);
					}
				}
				if (options.isEmpty())
				{
					break;
				}
				Direction direction = options.get(random.nextInt(options.size()));
				Room next = new Room(nextId++, current.x + direction.dx, current.y + direction.dy);
				dungeon.rooms.add(next);
				byCell.put(cellKey(next.x, next.y), next);
				connect(current, next);
				current = next;
			}
		}

		// Sometimes add one loop connection between adjacent rooms, as
		// long as real dead ends survive.
		if (random.nextInt(100) < 35)
		{
			List<Room[]> candidates = new ArrayList<>();
			for (Room room : dungeon.rooms)
			{
				for (Direction direction : new Direction[] { Direction.EAST, Direction.SOUTH })
				{
					Room other = byCell.get(cellKey(room.x + direction.dx, room.y + direction.dy));
					if (other != null && !room.exits.contains(direction))
					{
						candidates.add(new Room[] { room, other });
					}
				}
			}
			if (!candidates.isEmpty() && dungeon.deadEndCount() >= 3)
			{
				Room[] pair = candidates.get(random.nextInt(candidates.size()));
				connect(pair[0], pair[1]);
			}
		}

		assignContents(dungeon, random);
		return dungeon;
	}

	private static String cellKey(int x, int y)
	{
		return x + "," + y;
	}

	private static void connect(Room a, Room b)
	{
		for (Direction direction : Direction.values())
		{
			if (a.x + direction.dx == b.x && a.y + direction.dy == b.y)
			{
				a.exits.add(direction);
				b.exits.add(direction.opposite());
			}
		}
	}

	/**
	 * Randomized DFS for a self-avoiding path from start to boss with
	 * length in [minSteps, maxSteps] and at least two direction changes.
	 * Neighbors are tried in an order biased toward the boss but shuffled,
	 * so paths wind instead of beelining.
	 */
	private static List<int[]> carvePath(int size, int[] start, int[] boss, int minSteps, int maxSteps,
			Random random)
	{
		List<int[]> path = new ArrayList<>();
		Set<String> visited = new HashSet<>();
		path.add(start);
		visited.add(cellKey(start[0], start[1]));
		int[] budget = { 20000 };
		return dfsPath(size, boss, minSteps, maxSteps, random, path, visited, budget) ? path : null;
	}

	private static boolean dfsPath(int size, int[] boss, int minSteps, int maxSteps, Random random,
			List<int[]> path, Set<String> visited, int[] budget)
	{
		if (budget[0]-- <= 0)
		{
			return false;
		}
		int[] current = path.get(path.size() - 1);
		int steps = path.size() - 1;
		if (current[0] == boss[0] && current[1] == boss[1])
		{
			return steps >= minSteps && directionChanges(path) >= 2;
		}
		if (steps >= maxSteps)
		{
			return false;
		}
		int manhattan = Math.abs(current[0] - boss[0]) + Math.abs(current[1] - boss[1]);
		if (manhattan > maxSteps - steps)
		{
			return false;
		}

		List<Direction> directions = new ArrayList<>(List.of(Direction.values()));
		Collections.shuffle(directions, random);
		// Bias toward the boss, but keep the shuffle's influence so the
		// path meanders: sort by distance plus a random jitter.
		Map<Direction, Integer> score = new EnumMap<>(Direction.class);
		for (Direction direction : directions)
		{
			int nx = current[0] + direction.dx;
			int ny = current[1] + direction.dy;
			score.put(direction, Math.abs(nx - boss[0]) + Math.abs(ny - boss[1]) + random.nextInt(4));
		}
		directions.sort((a, b) -> Integer.compare(score.get(a), score.get(b)));

		for (Direction direction : directions)
		{
			int nx = current[0] + direction.dx;
			int ny = current[1] + direction.dy;
			if (nx < 0 || ny < 0 || nx >= size || ny >= size || visited.contains(cellKey(nx, ny)))
			{
				continue;
			}
			path.add(new int[] { nx, ny });
			visited.add(cellKey(nx, ny));
			if (dfsPath(size, boss, minSteps, maxSteps, random, path, visited, budget))
			{
				return true;
			}
			path.remove(path.size() - 1);
			visited.remove(cellKey(nx, ny));
		}
		return false;
	}

	/** Direction changes along a carved path (also used by tests via shortestPath). */
	static int directionChanges(List<int[]> path)
	{
		int changes = 0;
		for (int i = 2; i < path.size(); i++)
		{
			int dx1 = path.get(i - 1)[0] - path.get(i - 2)[0];
			int dy1 = path.get(i - 1)[1] - path.get(i - 2)[1];
			int dx2 = path.get(i)[0] - path.get(i - 1)[0];
			int dy2 = path.get(i)[1] - path.get(i - 1)[1];
			if (dx1 != dx2 || dy1 != dy2)
			{
				changes++;
			}
		}
		return changes;
	}

	// ------------------------------------------------------------------
	// Contents
	// ------------------------------------------------------------------

	private static final String[] FEATURES =
	{ "cracked wall", "rubble pile", "statue", "fountain", "altar", "shelves", "bones", "chest" };

	private static final String[][] NPCS =
	{
			{ "a shackled prisoner", "prisoner" },
			{ "a wandering pilgrim", "pilgrim" },
			{ "the ghost of an old adventurer", "ghost" },
			{ "a rival adventurer, resting", "rival" },
			{ "a wounded adventurer", "wounded" },
			{ "a wounded adventurer", "wounded" },
	};

	private static final String[] WOUNDED_NAMES =
	{ "Bram", "Sella", "Tomas", "Ivy", "Corin", "Maren", "Joss", "Alba" };

	private static void assignContents(Dungeon dungeon, Random random)
	{
		Room start = dungeon.start();
		Room bossRoom = dungeon.bossRoom();
		start.kind = Kind.START;
		bossRoom.kind = Kind.BOSS;
		placeEnemy(bossRoom, EnemyFactory.boss(dungeon.floor, random), true);

		Set<Integer> nextToStart = new HashSet<>();
		for (Direction direction : start.exits)
		{
			Room neighbor = dungeon.neighbor(start, direction);
			if (neighbor != null)
			{
				nextToStart.add(neighbor.id);
			}
		}

		int npcCount = 0;
		for (Room room : dungeon.rooms)
		{
			if (room.kind == Kind.START || room.kind == Kind.BOSS)
			{
				room.description = describe(room, dungeon.floor, random);
				room.lookDescription = describeLook(room, random);
				continue;
			}
			boolean gentle = nextToStart.contains(room.id);
			boolean deadEnd = room.isDeadEnd();
			Kind kind = rollKind(random, gentle, deadEnd, npcCount);
			if (kind == Kind.NPC)
			{
				npcCount++;
			}
			room.kind = kind;
			switch (kind)
			{
			case COMBAT:
				placeEnemy(room, EnemyFactory.randomEnemy(dungeon.floor, random), false);
				break;
			case LOOT:
				room.lootItems.add(rollLootItem(dungeon.floor, random, false));
				room.lootCoins = rollCurrency(dungeon.floor, random);
				break;
			case HIDDEN:
				room.hiddenItems.add(rollLootItem(dungeon.floor, random, true));
				room.hiddenCoins = rollCurrency(dungeon.floor, random);
				break;
			case FEATURE:
				room.feature = FEATURES[random.nextInt(FEATURES.length)];
				room.hiddenItems.add(rollLootItem(dungeon.floor, random, true));
				room.hiddenCoins = rollCurrency(dungeon.floor, random);
				if (room.feature.equals("chest") && random.nextInt(100) < 25)
				{
					room.mimic = true;
					placeEnemy(room, EnemyFactory.mimic(dungeon.floor, random), false);
				}
				break;
			case NPC:
			{
				String[] npc = NPCS[random.nextInt(NPCS.length)];
				room.npcKind = npc[1];
				// Every dungeon NPC is a real character: seeded class
				// from the five, level scaled to floor, class-legal
				// gear, one weapon (NpcSheet). Registry adoption at
				// run start may swap in a returning NPC instead.
				NpcSheet sheet = NpcSheet.generate(dungeon.floor, random);
				room.applyNpcSheet(sheet);
				room.npcCoins = rollCurrency(dungeon.floor, random);
				room.npcHp = room.npcMaxHp;
				String descriptor = switch (room.npcKind)
				{
				case "wounded" -> "the wounded adventurer";
				case "prisoner" -> "a shackled prisoner";
				case "pilgrim" -> "a wandering pilgrim";
				case "ghost" -> "an old adventurer's ghost";
				case "rival" -> "a rival adventurer";
				default -> "an adventurer";
				};
				room.npcName = sheet.name + ", " + descriptor;
				if (room.npcKind.equals("wounded"))
				{
					// Injury to heal, seeded gratitude reward.
					room.npcHp = Math.max(1, room.npcMaxHp - (6 + random.nextInt(9)));
					room.npcRewardCoins = rollCurrency(dungeon.floor, random);
					room.npcRewardItem = random.nextInt(100) < 60
							? rollLootItem(dungeon.floor, random, true) : null;
				}
				break;
			}
			default:
				break;
			}
			room.description = describe(room, dungeon.floor, random);
			room.lookDescription = describeLook(room, random);
		}
	}

	private static Kind rollKind(Random random, boolean gentle, boolean deadEnd, int npcCount)
	{
		// Weights: combat, empty, open loot, hidden loot, feature, npc.
		int[] weights = gentle ? new int[] { 0, 40, 25, 15, 15, 5 }
				: deadEnd ? new int[] { 20, 15, 20, 20, 20, 5 }
						: new int[] { 32, 22, 12, 12, 14, 8 };
		if (npcCount >= 2)
		{
			weights[5] = 0;
		}
		Kind[] kinds = { Kind.COMBAT, Kind.EMPTY, Kind.LOOT, Kind.HIDDEN, Kind.FEATURE, Kind.NPC };
		int total = 0;
		for (int weight : weights)
		{
			total += weight;
		}
		int pick = random.nextInt(total);
		for (int i = 0; i < kinds.length; i++)
		{
			pick -= weights[i];
			if (pick < 0)
			{
				return kinds[i];
			}
		}
		return Kind.EMPTY;
	}

	private static void placeEnemy(Room room, Enemy enemy, boolean boss)
	{
		room.enemyName = enemy.name;
		room.enemyBaseName = enemy.baseName;
		room.boss = boss;
		room.enemyHp = enemy.hp;
		room.enemyMaxHp = enemy.hp;
		room.enemyAc = enemy.ac;
		room.enemyXp = enemy.xp;
		room.enemyAttackBonus = enemy.attackBonus;
		room.enemyActions = new ArrayList<>();
		for (EAction action : enemy.actions)
		{
			room.enemyActions.add(action.name + "|" + action.hit);
		}
		room.enemyLootItems = new ArrayList<>();
		for (com.rohzek.rpg.game.items.Item item : enemy.inventory.items)
		{
			room.enemyLootItems.add(item.name);
		}
		room.enemyLootCoins = enemy.inventory.coins();
	}


	/** Loot item names by floor tier; hidden loot skews a tier better. */
	static String rollLootItem(int floor, Random random, boolean hidden)
	{
		int tier = Math.min(3, floor + (hidden && random.nextInt(100) < 40 ? 1 : 0));
		String[] table;
		switch (tier)
		{
		case 1:
			table = new String[] { "Lesser Potion of Healing", "Lesser Potion of Healing",
					"Lesser Potion of Mana", "Dagger", "Wooden Buckler", "Leather Gloves",
					"Leather Boots", "Leather Helmet" };
			break;
		case 2:
			table = new String[] { "Small Potion of Healing", "Lesser Potion of Healing", "Shortsword",
					"Leather Breastplate", "Leather Greaves", "Leather Buckler",
					"Studded Leather Gloves", "Studded Leather Boots" };
			break;
		default:
			table = new String[] { "Potion of Healing", "Small Potion of Healing", "Longsword",
					"Studded Leather Breastplate", "Iron Buckler", "Leather Kite Shield",
					"Shortsword+1", "Iron Helmet" };
			break;
		}
		return table[random.nextInt(table.length)];
	}

	/** Loose currency in copper: a few silver's worth early, more deeper. */
	/**
	 * A loose pile of individual coins, mixed denominations -- mostly
	 * copper and silver, the odd electrum or gold on deeper floors.
	 * Picked up exactly as found; only a banker condenses it.
	 */
	static Coins rollCurrency(int floor, Random random)
	{
		Coins coins = new Coins();
		coins.add(Coins.CP, random.nextInt(40) + 5);
		coins.add(Coins.SP, random.nextInt(10 * floor));
		if (random.nextInt(100) < 25 + floor * 5)
		{
			coins.add(Coins.EP, 1 + random.nextInt(2 * floor));
		}
		if (floor >= 2 && random.nextInt(100) < 20 + floor * 5)
		{
			coins.add(Coins.GP, 1 + random.nextInt(floor));
		}
		return coins;
	}

	// ------------------------------------------------------------------
	// Descriptions (seeded templates; stable per room)
	// ------------------------------------------------------------------

	private static final String[] SHAPES =
	{ "a narrow", "a wide", "a round", "a square", "a low-ceilinged", "a vaulted", "an irregular" };
	private static final String[] MATERIALS =
	{ "rough-hewn stone", "damp brick", "cracked marble", "packed earth and timber",
			"blackened stone", "mossy flagstone" };
	private static final String[] LIGHTING =
	{ "Torchlight gutters in iron sconces.", "A shaft of pale light falls from a crack above.",
			"Glowing moss smears the walls with green light.",
			"Your light is the only light here, and the dark leans close.",
			"Embers smolder in a rusted brazier." };
	private static final String[] FLAVOR =
	{ "Old scorch marks streak one wall.", "Something small skitters away into a crack.",
			"The air smells of dust and old rain.", "Scratch marks score the floor by the doorway.",
			"A faded mural shows a hero you don't recognize, mid-swing.",
			"Water drips somewhere, slow and patient.", "The silence here has weight." };

	private static String describe(Room room, int floor, Random random)
	{
		StringBuilder text = new StringBuilder();
		if (room.kind == Kind.START)
		{
			text.append("The dungeon entrance. Stairs climb back to daylight behind you, "
					+ "and the dark ahead smells of stone and old secrets. "
					+ "Once you leave this room, the only way out is through the boss.");
			return text.toString();
		}
		if (room.kind == Kind.BOSS)
		{
			text.append("A great chamber, wider than the rest, its far wall hung with tattered banners. "
					+ "Something large has made this place its throne room, and it knows you're here.");
			return text.toString();
		}
		String shape = SHAPES[random.nextInt(SHAPES.length)];
		text.append(Character.toUpperCase(shape.charAt(0))).append(shape.substring(1));
		text.append(" chamber of ").append(MATERIALS[random.nextInt(MATERIALS.length)]).append(". ");
		text.append(LIGHTING[random.nextInt(LIGHTING.length)]).append(' ');
		if (room.feature != null)
		{
			text.append(featureSentence(room.feature)).append(' ');
		} else if (random.nextInt(100) < 60)
		{
			text.append(FLAVOR[random.nextInt(FLAVOR.length)]).append(' ');
		}
		return text.toString().trim();
	}

	static String featureSentence(String feature)
	{
		switch (feature)
		{
		case "cracked wall":
			return "One wall is split by a long crack, and loose stones litter its base.";
		case "rubble pile":
			return "A pile of rubble slumps in the corner, half-burying something.";
		case "statue":
			return "A weathered statue of a forgotten god watches the room with stone eyes.";
		case "fountain":
			return "A cracked fountain burbles dark water into a shallow basin.";
		case "altar":
			return "A squat altar stands here, its top stained and scratched with offerings past.";
		case "shelves":
			return "Rotting shelves line one wall, sagging under jars and mildewed books.";
		case "bones":
			return "Bones are scattered across the floor, picked clean long ago.";
		case "chest":
			return "An iron-bound chest sits against the far wall, lid shut tight.";
		default:
			return "Something here catches your eye.";
		}
	}

	private static final String[] LOOK_ATMOSPHERE =
	{ "Dust hangs in the air, undisturbed for years until you arrived.",
			"Your footsteps sound too loud here, and then too quiet.",
			"The stone is cold through your boots. Something lived here once, or died here.",
			"Faint scratches and old stains tell a story you'd rather not finish reading.",
			"The dark beyond your light feels occupied, even when it isn't.",
			"A smell of iron and wet earth clings to everything." };

	private static final String[] LOOK_DETAILS =
	{ "In one corner, a previous visitor's pack has rotted into the floorboards of history.",
			"Someone chalked a tally on the wall. It stops at eleven.",
			"A rusted sconce still holds the stub of a candle, burned to nothing.",
			"Mouse bones and a single lost coin sit in a crack by the wall.",
			"The mortar between the stones is newer in one patch, as if repaired in a hurry.",
			"Old boot prints cross the dust, none of them fresh." };

	/** The "look around" text: seeded, stable, more than entry gives. */
	static String describeLook(Room room, Random random)
	{
		StringBuilder text = new StringBuilder();
		if (room.kind == Kind.START)
		{
			text.append("Daylight falls down the stairs behind you, already feeling far away. "
					+ "Boot prints in the dust go in. Fewer come back out.");
			return text.toString();
		}
		if (room.kind == Kind.BOSS)
		{
			text.append("Trophies line the walls: bent shields, a snapped spear, helmets with "
					+ "the dents still in them. The floor is swept clean in a wide circle, "
					+ "like a dueling ring. Whatever rules here expects challengers.");
			return text.toString();
		}
		text.append(LOOK_ATMOSPHERE[random.nextInt(LOOK_ATMOSPHERE.length)]).append(' ');
		if (room.feature != null)
		{
			text.append(featureCloseUp(room.feature)).append(' ');
		}
		text.append(LOOK_DETAILS[random.nextInt(LOOK_DETAILS.length)]);
		return text.toString().trim();
	}

	static String featureCloseUp(String feature)
	{
		switch (feature)
		{
		case "cracked wall":
			return "Up close, the crack in the wall is deep and dark, and the stones around it "
					+ "sound hollow when you tap them. Something could be hidden back there.";
		case "rubble pile":
			return "The rubble is mostly fallen ceiling, but a few stones look stacked, "
					+ "as if someone buried something and meant to come back.";
		case "statue":
			return "The statue's face has been worn smooth by centuries of hands touching it "
					+ "for luck. Its base is cracked, and the crack is newer than the statue.";
		case "fountain":
			return "Coins glint at the bottom of the fountain basin, green with age. "
					+ "The water smells faintly of copper and rain.";
		case "altar":
			return "The altar's offering bowl is empty but polished by use. "
					+ "Whatever answers here, it has been fed before.";
		case "shelves":
			return "Most of the jars are empty or worse, but the shelves are deep, "
					+ "and the back row is hidden in shadow.";
		case "bones":
			return "The bones are old and gnawed. One skeleton still wears a belt, "
					+ "and belts have pouches.";
		case "chest":
			return "The chest's iron bands are oiled and its lock is clean -- "
					+ "someone maintains it, or something pretends to be maintained.";
		default:
			return "It rewards a closer look.";
		}
	}
}
