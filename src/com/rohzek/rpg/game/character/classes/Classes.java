package com.rohzek.rpg.game.character.classes;

import java.util.Arrays;
import java.util.List;

public class Classes
{
	public static final IClass BARBARIAN = new ClassBarbarian("Barbarian", "d12", 12, "d4", 4, "");
	public static final IClass FIGHTER = new ClassFighter("Fighter", "d10", 10, "d6", 6, "");
	public static final IClass MONK = new ClassMonk("Monk", "d8", 8, "d6", 6, "");
	public static final IClass PALADIN = new ClassPaladin("Paladin", "d10", 10, "d10", 10, "");
	public static final IClass ROGUE = new ClassRogue("Rogue", "d8", 8, "d8", 8, "");
	public static final List<IClass> CLASSES;

	static
	{
		CLASSES = Arrays.asList(BARBARIAN, FIGHTER, MONK, PALADIN, ROGUE);
	}
}
