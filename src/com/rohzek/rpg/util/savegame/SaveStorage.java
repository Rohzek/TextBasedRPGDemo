package com.rohzek.rpg.util.savegame;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import java.nio.charset.StandardCharsets;

import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.util.AppPaths;

/**
 * The save-management seam behind the title screen's "Manage saves"
 * menu: list/delete characters, clear dungeon run saves, reset the
 * persistent town. The menu logic talks only to this interface, so
 * the web port can implement the same menu over browser storage
 * (localStorage / site database) where players can't delete app
 * storage by hand. See docs/WEB_PORT.md.
 *
 * The file implementation is scoped strictly to the game home
 * ({@code --home}/{@code RPG_HOME} via {@link AppPaths}); character
 * names go through {@link RunSave}'s sanitization, so a crafted name
 * can never delete anything outside the characters folder.
 */
public interface SaveStorage
{
	/** Saved character names, for listing. */
	List<String> characterNames();

	/** Names of characters with a dungeon run in progress. */
	List<String> charactersWithRuns();

	boolean characterExists(String name);

	boolean runExists(String name);

	/** Delete a character and their run. True if a character was deleted. */
	boolean deleteCharacter(String name);

	/** Clear one character's dungeon run save (character stays). */
	boolean clearRun(String name);

	/** Clear every dungeon run save. Returns how many were cleared. */
	int clearAllRuns();

	boolean townExists();

	/** Reset the persistent town (deletes town.json). */
	boolean resetTown();

	/** NPC sheets in the registry (npcs/*.npc). */
	int npcRegistryCount();

	/** Clear the NPC registry. Returns sheets deleted. Town itself unaffected. */
	int clearNpcRegistry();

	/** Settings JSON (settings.json), or null if none stored yet. */
	String readSettings();

	/** Persist settings JSON. Web port: browser storage, same shape. */
	void writeSettings(String json);

	/** The downloadable game's file-backed storage. */
	static SaveStorage files()
	{
		return new FileSaveStorage();
	}

	class FileSaveStorage implements SaveStorage
	{
		@Override
		public List<String> characterNames()
		{
			List<String> names = new ArrayList<>();
			Path dir = AppPaths.charactersDir();
			if (Files.isDirectory(dir))
			{
				try (Stream<Path> files = Files.list(dir))
				{
					files.filter(path -> path.getFileName().toString().endsWith(".char"))
							.sorted()
							.forEach(path -> names.add(path.getFileName().toString()
									.replace(".char", "")));
				} catch (IOException e)
				{
					e.printStackTrace();
				}
			}
			return names;
		}

		@Override
		public List<String> charactersWithRuns()
		{
			List<String> names = new ArrayList<>();
			for (String name : characterNames())
			{
				if (runExists(name))
				{
					names.add(name);
				}
			}
			return names;
		}

		@Override
		public boolean characterExists(String name)
		{
			return Files.exists(RunSave.charFile(name));
		}

		@Override
		public boolean runExists(String name)
		{
			return RunSave.runExists(name);
		}

		@Override
		public boolean deleteCharacter(String name)
		{
			return RunSave.deleteCharacterAndRun(name);
		}

		@Override
		public boolean clearRun(String name)
		{
			boolean existed = runExists(name);
			RunSave.deleteRun(name);
			return existed;
		}

		@Override
		public int clearAllRuns()
		{
			int cleared = 0;
			for (String name : charactersWithRuns())
			{
				if (clearRun(name))
				{
					cleared++;
				}
			}
			return cleared;
		}

		@Override
		public boolean townExists()
		{
			return Files.exists(Town.townFile());
		}

		@Override
		public int npcRegistryCount()
		{
			return com.rohzek.rpg.game.npc.NpcRegistry.count();
		}

		@Override
		public int clearNpcRegistry()
		{
			return com.rohzek.rpg.game.npc.NpcRegistry.clear();
		}

		@Override
		public String readSettings()
		{
			Path file = AppPaths.settingsDir().resolve("settings.json");
			try
			{
				return Files.exists(file)
						? Files.readString(file, StandardCharsets.UTF_8) : null;
			} catch (IOException e)
			{
				e.printStackTrace();
				return null;
			}
		}

		@Override
		public void writeSettings(String json)
		{
			Path file = AppPaths.settingsDir().resolve("settings.json");
			try
			{
				Files.createDirectories(file.getParent());
				Files.writeString(file, json, StandardCharsets.UTF_8);
			} catch (IOException e)
			{
				e.printStackTrace();
			}
		}

		@Override
		public boolean resetTown()
		{
			try
			{
				return Files.deleteIfExists(Town.townFile());
			} catch (IOException e)
			{
				e.printStackTrace();
				return false;
			}
		}
	}
}
