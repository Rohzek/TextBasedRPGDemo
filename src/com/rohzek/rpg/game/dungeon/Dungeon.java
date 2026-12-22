package com.rohzek.rpg.game.dungeon;

import java.util.Arrays;

import com.rohzek.rpg.util.Rng;

/**
 * Dungeon generation, as recovered. Known bugs, deliberately NOT fixed in
 * the cleanup pass (fixing them is the next phase, with exploration):
 * MakePath stair-steps south on every step toward the boss column, so it
 * can run off the bottom of the grid or overshoot the boss row and never
 * connect; the straight-line sections link rooms to themselves
 * (current.west = current); the size 10 is hard-coded in ConnectRoomsSE;
 * rooms have no contents yet (enemies, loot, descriptions, visited).
 */
public class Dungeon
{
	int x;
	int y;
	int id = 0;
	Room[][] layout;
	Room start;
	Room boss;

	public Dungeon(int size)
	{
		this.x = size;
		this.y = size;
		this.layout = new Room[this.x][this.y];
	}

	public Dungeon(int x, int y)
	{
		this.x = x;
		this.y = y;
		this.layout = new Room[this.x][this.y];
	}

	public void Generate()
	{
		this.GenerateLayout();
		this.ConnectRooms();
		this.boss = this.ChooseBossRoom();
		this.start = this.ChooseStartingRoom();
		this.MakePath(this.start, this.boss);
	}

	private Room[][] GenerateLayout()
	{
		for (int i = 0; i < this.x; ++i)
		{
			for (int j = 0; j < this.y; ++j)
			{
				this.layout[i][j] = new Room(this.id, j, i);
				++this.id;
			}
		}

		return this.layout;
	}

	private Room[][] ConnectRooms()
	{
		this.ConnectRoomsSE();
		this.ConnectRoomsNW();
		return this.layout;
	}

	private Room[][] ConnectRoomsSE()
	{
		for (int i = 0; i < this.x; ++i)
		{
			for (int j = 0; j < this.x; ++j)
			{
				Room current = this.layout[i][j];
				if (current.active == 1)
				{
					Room neighbor;
					if (j < 9)
					{
						neighbor = this.layout[i][j + 1];
						if (neighbor.active == 1)
						{
							current.east = neighbor;
						}
					}

					if (i < 9)
					{
						neighbor = this.layout[i + 1][j];
						if (neighbor.active == 1)
						{
							current.south = neighbor;
						}
					}
				}
			}
		}

		return this.layout;
	}

	private Room[][] ConnectRoomsNW()
	{
		for (int i = this.x - 1; i >= 0; --i)
		{
			for (int j = this.y - 1; j >= 0; --j)
			{
				Room current = this.layout[i][j];
				if (current.active == 1)
				{
					Room neighbor;
					if (j > 0)
					{
						neighbor = this.layout[i][j - 1];
						if (neighbor.active == 1)
						{
							current.west = neighbor;
						}
					}

					if (i > 0)
					{
						neighbor = this.layout[i - 1][j];
						if (neighbor.active == 1)
						{
							current.north = neighbor;
						}
					}
				}
			}
		}

		return this.layout;
	}

	private Room ChooseBossRoom()
	{
		int minimum = this.id - this.id / 3;
		int maximum = this.id - minimum;
		boolean bossChosen = false;
		Room bossRoom = null;

		while (!bossChosen)
		{
			int bossRoomNumber = Rng.nextInt(maximum) + minimum;

			for (int i = this.x - 1; i > 0; --i)
			{
				for (int j = this.y - 1; j > 0; --j)
				{
					Room current = this.layout[i][j];
					if (current.id == bossRoomNumber && current.active == 1)
					{
						current.active = 2;
						bossChosen = true;
						bossRoom = current;
					}
				}
			}
		}

		return bossRoom;
	}

	private Room ChooseStartingRoom()
	{
		int minimum = 0;
		int maximum = this.id / 4;
		boolean chosen = false;
		Room start = null;

		while (!chosen)
		{
			int startRoomNumber = Rng.nextInt(maximum) + minimum;

			for (int i = 0; i < this.x; ++i)
			{
				for (int j = 0; j < this.y; ++j)
				{
					Room current = this.layout[i][j];
					if (current.id == startRoomNumber && current.active == 1)
					{
						current.active = 3;
						chosen = true;
						start = current;
					}
				}
			}
		}

		return start;
	}

	private Room[][] MakePath(Room start, Room boss)
	{
		Room current = null;
		Room last = null;
		Room next = null;
		if (start.x < boss.x)
		{
			for (current = this.layout[start.y][start.x]; current.x < boss.x; next.active = 1)
			{
				next = this.layout[current.y + 1][current.x];
				current.south = next;
				last = current;
				current = next;
				next.north = last;
				next.active = 1;
				next = this.layout[next.y][next.x + 1];
				current.east = next;
				last = current;
				current = next;
				next.west = last;
			}
		}

		if (start.x > boss.x)
		{
			for (current = this.layout[start.y][start.x]; current.x > boss.x; next.active = 1)
			{
				next = this.layout[current.y + 1][current.x];
				current.south = next;
				last = current;
				current = next;
				next.north = last;
				next.active = 1;
				next = this.layout[next.y][next.x - 1];
				current.west = next;
				last = current;
				current = next;
				next.east = last;
			}
		}

		if (current == null)
		{
			current = this.layout[start.y][start.x];
		}

		int i;
		if (current.y == boss.y)
		{
			if (current.x < boss.x)
			{
				for (i = current.x; i < boss.x; ++i)
				{
					current = this.layout[current.y][i];
					next = this.layout[current.y][i + 1];
					current.east = next;
					current.west = current;
					if (next.active == 0)
					{
						next.active = 1;
					}
				}
			}

			if (current.x > boss.x)
			{
				for (i = current.x; i > boss.x; --i)
				{
					current = this.layout[current.y][i];
					next = this.layout[current.y][i - 1];
					current.west = next;
					current.east = current;
					if (next.active == 0)
					{
						next.active = 1;
					}
				}
			}
		}

		if (current.x == boss.x)
		{
			for (i = current.y; i < boss.y; ++i)
			{
				current = this.layout[i][current.x];
				next = this.layout[i + 1][current.x];
				current.south = next;
				current.north = current;
				if (next.active == 0)
				{
					next.active = 1;
				}
			}
		}

		return this.layout;
	}

	String FormatPrint()
	{
		String output = "\n";
		output = output + Arrays.deepToString(this.layout).replace("[", "");
		output = output.replace("], ", "\n");
		output = output.replace("]]", "\n");
		return output;
	}
}
