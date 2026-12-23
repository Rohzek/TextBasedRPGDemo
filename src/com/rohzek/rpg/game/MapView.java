package com.rohzek.rpg.game;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.rohzek.rpg.game.dungeon.Direction;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.town.TownMap;

/**
 * Discovered-places map data, shared shape with the web port's
 * MapState (see web/src/util/GameIO.ts): cells are ONLY places the
 * character has actually visited -- town tiles from the .char
 * visited_tiles, dungeon rooms from the .run visited flag -- so the
 * map never spoils unexplored layout. Town landmarks are labeled;
 * dungeon start/boss are labeled only because their cells exist
 * only once discovered (the current room always counts).
 *
 * The downloadable app renders this as ASCII ("map" command, and
 * under scene descriptions while show_map is on); the web front end
 * renders the same cells as a panel.
 */
public final class MapView
{
	/** One discovered cell; exits are direction labels. */
	public record Cell(int x, int y, String label, String icon, boolean current,
			String kind, List<String> exits)
	{
	}

	/** kind is "town" or "dungeon". */
	public record State(String kind, String title, List<Cell> cells)
	{
	}

	private MapView()
	{
	}

	private static String townIcon(String tileId)
	{
		return switch (tileId)
		{
		case "gate" -> "G";
		case "bank" -> "B";
		case "shop" -> "S";
		case "inn" -> "I";
		case "inn-room" -> "R";
		case "spell-shop" -> "*";
		case "church" -> "+";
		case "graveyard" -> "t";
		case "square" -> "o";
		case "market" -> "M";
		case "well" -> "W";
		case "alley" -> "a";
		default -> ".";
		};
	}

	/** Town map: visited tiles only, landmarks labeled, @ is you. */
	public static State town(String townName, Collection<String> visitedTileIds,
			String currentTileId)
	{
		List<Cell> cells = new ArrayList<>();
		for (TownMap.Tile tile : TownMap.TILES)
		{
			boolean current = tile.id.equals(currentTileId);
			if (!current && !visitedTileIds.contains(tile.id))
			{
				continue;
			}
			List<String> exits = new ArrayList<>();
			for (Direction direction : TownMap.exits(tile).keySet())
			{
				exits.add(direction.label);
			}
			// The inn room door is an exit from the inn tile even
			// though walking north never reaches it.
			if (tile == TownMap.INN && visitedTileIds.contains(TownMap.INN_ROOM.id))
			{
				exits.add(0, Direction.NORTH.label);
			}
			cells.add(new Cell(tile.x, tile.y, tile.name, townIcon(tile.id), current,
					tile.id, exits));
		}
		return new State("town", townName, cells);
	}

	/** Dungeon map: visited rooms only; start/boss labeled if found. */
	public static State dungeon(Dungeon dungeon, int currentRoomId)
	{
		List<Cell> cells = new ArrayList<>();
		for (Room room : dungeon.rooms)
		{
			boolean current = room.id == currentRoomId;
			if (!current && !room.visited)
			{
				continue;
			}
			String label = null;
			String icon = ".";
			if (room.id == dungeon.startId)
			{
				label = "Start";
				icon = "S";
			} else if (room.id == dungeon.bossId)
			{
				label = "Boss";
				icon = "B";
			} else if (room.npcPresent())
			{
				icon = "N";
			} else if (room.hasLiveEnemy())
			{
				icon = "E";
			}
			List<String> exits = new ArrayList<>();
			for (Direction direction : Direction.values())
			{
				if (room.exits.contains(direction))
				{
					exits.add(direction.label);
				}
			}
			cells.add(new Cell(room.x, room.y, label, icon, current,
					room.kind.name().toLowerCase(java.util.Locale.ROOT), exits));
		}
		return new State("dungeon", "Dungeon floor " + dungeon.floor, cells);
	}

	/**
	 * ASCII rendering: one character per discovered cell (@ = you),
	 * '-' / '|' connectors where a discovered cell exits into
	 * another discovered cell, blanks everywhere undiscovered.
	 * North is up. A legend names the labeled cells.
	 */
	public static String ascii(State state)
	{
		StringBuilder out = new StringBuilder();
		out.append("Map -- ").append(state.title()).append(" (discovered places only)");
		if (state.cells().isEmpty())
		{
			out.append("\n  (nowhere discovered yet)");
			return out.toString();
		}
		int minX = Integer.MAX_VALUE;
		int maxX = Integer.MIN_VALUE;
		int minY = Integer.MAX_VALUE;
		int maxY = Integer.MIN_VALUE;
		Map<String, Cell> byPos = new LinkedHashMap<>();
		for (Cell cell : state.cells())
		{
			minX = Math.min(minX, cell.x());
			maxX = Math.max(maxX, cell.x());
			minY = Math.min(minY, cell.y());
			maxY = Math.max(maxY, cell.y());
			byPos.put(cell.x() + "," + cell.y(), cell);
		}
		int width = (maxX - minX) * 2 + 1;
		int height = (maxY - minY) * 2 + 1;
		char[][] canvas = new char[height][width];
		for (char[] row : canvas)
		{
			java.util.Arrays.fill(row, ' ');
		}
		for (Cell cell : state.cells())
		{
			int cx = (cell.x() - minX) * 2;
			int cy = (cell.y() - minY) * 2;
			canvas[cy][cx] = cell.current() ? '@'
					: cell.icon() == null || cell.icon().isEmpty() ? '.'
							: cell.icon().charAt(0);
			if (cell.exits().contains("east")
					&& byPos.containsKey((cell.x() + 1) + "," + cell.y()))
			{
				canvas[cy][cx + 1] = '-';
			}
			if (cell.exits().contains("south")
					&& byPos.containsKey(cell.x() + "," + (cell.y() + 1)))
			{
				canvas[cy + 1][cx] = '|';
			}
		}
		for (char[] row : canvas)
		{
			out.append("\n  ").append(new String(row).stripTrailing());
		}
		List<String> legend = new ArrayList<>();
		legend.add("@ you");
		for (Cell cell : state.cells())
		{
			if (cell.label() != null && cell.icon() != null
					&& !cell.icon().equals("."))
			{
				String entry = cell.icon() + " " + cell.label();
				if (!legend.contains(entry))
				{
					legend.add(entry);
				}
			}
		}
		out.append("\n  ").append(String.join("  ", legend));
		return out.toString();
	}
}
