package com.rohzek.rpg;

import java.io.File;
import java.io.IOException;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.Scanner;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.Combat;
import com.rohzek.rpg.game.Game;
import com.rohzek.rpg.game.dice.Dice;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.util.Settings;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.WindowTitle;

public class RPGGame
{
	public static Scanner scanner;
	public static Random random;
	public static Dice dice;
	public static String game_name;
	public static File directory;
	public static List<File> saves;
	public static Character character = null;
	public static Dungeon dungeon;
	public static Combat combat;

	@SuppressWarnings({ "rawtypes", "unchecked" })
	public static void main(String[] args) throws URISyntaxException
	{
		WindowTitle.Set("RPG Combat Test 0.0.6-alpha");
		scanner = new Scanner(System.in);
		random = new Random();
		dice = new Dice();
		game_name = "RPG";
		File jarFile = new File(RPGGame.class.getProtectionDomain().getCodeSource().getLocation().toURI().getPath());
		directory = new File(jarFile.getParent() + "\\settings");
		Settings.Check();
		directory = new File(jarFile.getParent() + "\\characters");
		if (!directory.exists())
		{
			directory.mkdirs();
		}

		saves = new ArrayList();
		String[] contents = directory.list();
		String[] var6 = contents;
		int var5 = contents.length;

		for (int var4 = 0; var4 < var5; ++var4)
		{
			String entry = var6[var4];
			if (entry.contains(".char"))
			{
				saves.add(new File(entry));
			}
		}

		clrscr();
		new Game();
		Typewriter.Type("\nThanks for playing!");
	}

	public static void DeleteSave(String character)
	{
		File save = new File(directory + "\\" + character + ".char");
		if (save.exists())
		{
			save.delete();
		}

	}

	public static void clrscr()
	{
		Typewriter.Type("\n");

		try
		{
			if (System.getProperty("os.name").contains("Windows"))
			{
				(new ProcessBuilder(new String[]
				{ "cmd", "/c", "cls" })).inheritIO().start().waitFor();
			} else
			{
				Runtime.getRuntime().exec("clear");
			}
		} catch (InterruptedException | IOException var1)
		{
		}

	}
}
