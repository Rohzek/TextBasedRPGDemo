package com.rohzek.rpg.game.dungeon;

import com.rohzek.rpg.RPGGame;

public class Room
{
	int id;
	int x;
	int y;
	int active;
	Room north;
	Room south;
	Room east;
	Room west;

	public Room(int id, int x, int y)
	{
		this.id = id;
		this.x = x;
		this.y = y;
		this.Generate();
	}

	private void Generate()
	{
		int number = RPGGame.random.nextInt(100) + 1;
		if (number < 65)
		{
			this.active = 1;
		} else
		{
			this.active = 0;
		}

	}

	public String toString()
	{
		return String.valueOf(this.active);
	}
}
