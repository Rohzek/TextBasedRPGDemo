package com.rohzek.rpg.game.character.classes;

import java.util.Arrays;
import java.util.List;

public class Classes
{
	public static IClass BARBARIAN = new ClassBarbarian("Barbarian", "d12", 12, "d4", 4, "");
	public static IClass FIGHTER = new ClassFighter("Fighter", "d10", 10, "d6", 6, "");
	public static IClass MONK = new ClassMonk("Monk", "d8", 8, "d6", 6, "");
	public static IClass PALADIN = new ClassPaladin("Paladin", "d10", 10, "d10", 10, "");
	public static IClass ROGUE = new ClassRogue("Rogue", "d8", 8, "d8", 8, "");
	private static IClass[] classes;
	public static List<IClass> CLASSES;

	static
	{
		classes = new IClass[]
		{ BARBARIAN, FIGHTER, MONK, PALADIN, ROGUE };
		CLASSES = Arrays.asList(classes);
	}
}
