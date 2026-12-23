package com.rohzek.rpg.game.dungeon;

/** Cardinal directions on the dungeon grid. North decreases y. */
public enum Direction
{
	NORTH(0, -1, "north"), SOUTH(0, 1, "south"), EAST(1, 0, "east"), WEST(-1, 0, "west");

	public final int dx;
	public final int dy;
	public final String label;

	Direction(int dx, int dy, String label)
	{
		this.dx = dx;
		this.dy = dy;
		this.label = label;
	}

	public Direction opposite()
	{
		switch (this)
		{
		case NORTH:
			return SOUTH;
		case SOUTH:
			return NORTH;
		case EAST:
			return WEST;
		default:
			return EAST;
		}
	}

	/** Parse "north", "n", etc. Returns null for anything else. */
	public static Direction parse(String text)
	{
		if (text == null)
		{
			return null;
		}
		switch (text.trim().toLowerCase())
		{
		case "north":
		case "n":
			return NORTH;
		case "south":
		case "s":
			return SOUTH;
		case "east":
		case "e":
			return EAST;
		case "west":
		case "w":
			return WEST;
		default:
			return null;
		}
	}
}
