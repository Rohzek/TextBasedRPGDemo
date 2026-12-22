package com.rohzek.rpg.game.character.language;

import java.util.Arrays;
import java.util.List;

public class Languages
{
	public static final String COMMON = "Common";
	public static final String DRACONIC = "Draconic";
	public static final String DWARVISH = "Dwarvish";
	public static final String ELVISH = "Elvish";
	public static final String GNOMISH = "Gnomish";
	public static final String HALFLING = "Halfling";
	public static final String ORC = "Orc";
	public static final String INFERNAL = "Infernal";
	public static final List<String> LANGUAGES;

	static
	{
		LANGUAGES = Arrays.asList(COMMON, DRACONIC, DWARVISH, ELVISH, GNOMISH, HALFLING, ORC, INFERNAL);
	}
}
