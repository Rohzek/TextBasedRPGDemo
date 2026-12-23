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
	// The other seven 5e classes (0.3.0-alpha). Generic Class shell:
	// identity lives in name/hit die + Proficiencies + Spells.
	public static final IClass BARD = new Class("Bard", "d8", 8, "d8", 8, "");
	public static final IClass CLERIC = new Class("Cleric", "d8", 8, "d10", 10, "");
	public static final IClass DRUID = new Class("Druid", "d8", 8, "d10", 10, "");
	public static final IClass RANGER = new Class("Ranger", "d10", 10, "d6", 6, "");
	public static final IClass SORCERER = new Class("Sorcerer", "d6", 6, "d10", 10, "");
	public static final IClass WARLOCK = new Class("Warlock", "d8", 8, "d8", 8, "");
	public static final IClass WIZARD = new Class("Wizard", "d6", 6, "d10", 10, "");
	public static final List<IClass> CLASSES;

	static
	{
		CLASSES = Arrays.asList(BARBARIAN, BARD, CLERIC, DRUID, FIGHTER, MONK, PALADIN, RANGER,
				ROGUE, SORCERER, WARLOCK, WIZARD);
	}
}
