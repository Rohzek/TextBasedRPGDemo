package com.rohzek.rpg.game.character.language;

import java.util.Arrays;
import java.util.List;

public class Languages
{
	public static String COMMON = "Common";
	public static String DRACONIC = "Draconic";
	public static String DWARVISH = "Dwarvish";
	public static String ELVISH = "Elvish";
	public static String GNOMISH = "Gnomish";
	public static String HALFLING = "Halfling";
	public static String ORC = "Orc";
	public static String INFERNAL = "Infernal";
	private static String[] languages;
	public static List<String> LANGUAGES;

	static
	{
		languages = new String[]
		{ COMMON, DRACONIC, DWARVISH, ELVISH, GNOMISH, HALFLING, ORC, INFERNAL };
		LANGUAGES = Arrays.asList(languages);
	}
}
