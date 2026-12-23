package com.rohzek.rpg.game.npc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;
import java.util.Random;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Exploration;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownConversation;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.savegame.RunSave;

/**
 * NPC conversations: typed/numbered topic routing, follow-up
 * branches, capped anti-farm opinion, greeting variation,
 * returning dungeon memory, dead NPCs, dialogue persistence and
 * old-save migration, and seeded parity fixtures shared with the
 * web port (web/tests/dialogue.test.ts asserts the same strings).
 */
class DialogueTest
{
	@TempDir
	Path home;

	private String oldHome;

	@BeforeEach
	void useTempHome()
	{
		oldHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
	}

	@AfterEach
	void restoreHome()
	{
		if (oldHome == null)
		{
			System.clearProperty("rpg.home");
		} else
		{
			System.setProperty("rpg.home", oldHome);
		}
	}

	private Character character(String className, String alignment)
	{
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass(className);
		character.setAlignment(alignment);
		character.GenerateStats();
		character.setGod("Pelor");
		character.grantStartingLoadout();
		character.level = 1;
		character.health.max = 20;
		character.health.current = 20;
		return character;
	}

	@Test
	void typedAskRouting()
	{
		List<String> names = TownConversation.npcNames();
		Dialogue.Ask ask = Dialogue.parseAsk("ask Rose about dungeon", names);
		assertNotNull(ask);
		assertEquals("Rose", ask.target());
		assertEquals(Dialogue.Topic.DUNGEON, ask.topic());

		ask = Dialogue.parseAsk("talk to Elior about bank", names);
		assertEquals("Elior", ask.target());
		assertEquals(Dialogue.Topic.SERVICE, ask.topic());

		ask = Dialogue.parseAsk("talk to Elior about trade", names);
		assertEquals(Dialogue.Topic.SERVICE, ask.topic());

		ask = Dialogue.parseAsk("ask Rose about Elior", names);
		assertEquals(Dialogue.Topic.OTHERS, ask.topic());
		assertEquals("Elior", ask.other());

		ask = Dialogue.parseAsk("ask about gossip", names);
		assertEquals("", ask.target());
		assertEquals(Dialogue.Topic.GOSSIP, ask.topic());

		ask = Dialogue.parseAsk("chat with Mousey about healing", names);
		assertEquals("Mousey", ask.target());
		assertEquals(Dialogue.Topic.SERVICE, ask.topic());

		// Bare talk is a plain conversation, not an ask.
		assertNull(Dialogue.parseAsk("talk", names));
		assertNull(Dialogue.parseAsk("talk to Rose", names));

		// Unknown topics keep their words for a helpful refusal.
		ask = Dialogue.parseAsk("ask Rose about weather", names);
		assertNotNull(ask);
		assertNull(ask.topic());
		assertEquals("weather", ask.rawTopic());
	}

	@Test
	void numberedAndKeywordTopicRouting()
	{
		List<String> names = TownConversation.npcNames();
		assertEquals(Dialogue.Topic.SELF, Dialogue.parseTopicChoice("1",
				TownConversation.MENU, names));
		assertEquals(Dialogue.Topic.DUNGEON, Dialogue.parseTopicChoice("4",
				TownConversation.MENU, names));
		assertEquals(Dialogue.Topic.GOODBYE, Dialogue.parseTopicChoice("8",
				TownConversation.MENU, names));
		assertEquals(Dialogue.Topic.GOSSIP, Dialogue.parseTopicChoice(
				"gossip", TownConversation.MENU, names));
		assertEquals(Dialogue.Topic.EVENTS, Dialogue.parseTopicChoice(
				"ask about recent events", TownConversation.MENU, names));
		assertEquals(Dialogue.Topic.OTHERS, Dialogue.parseTopicChoice(
				"Elior", TownConversation.MENU, names));
		assertNull(Dialogue.parseTopicChoice("99", TownConversation.MENU,
				names));
		assertNull(Dialogue.parseTopicChoice("xyzzy", TownConversation.MENU,
				names));

		// Dungeon menu numbers and town-word aliases.
		assertEquals(Dialogue.Topic.WHY, Dialogue.parseTopicChoice("1",
				DungeonDialogue.MENU, List.of("Tamsin", "wounded")));
		assertEquals(Dialogue.Topic.SEEN, Dialogue.parseTopicChoice(
				"dungeon", DungeonDialogue.MENU, List.of("Tamsin", "wounded")));
		assertEquals(Dialogue.Topic.MEMORY, Dialogue.parseTopicChoice(
				"memory", DungeonDialogue.MENU, List.of("Tamsin", "wounded")));

		assertEquals(Dialogue.Tone.DEEPER, Dialogue.parseTone("1"));
		assertEquals(Dialogue.Tone.KIND, Dialogue.parseTone("kind"));
		assertEquals(Dialogue.Tone.NEUTRAL, Dialogue.parseTone("3"));
		assertEquals(Dialogue.Tone.RUDE, Dialogue.parseTone("insult"));
		assertTrue(Dialogue.isGoodbye("goodbye"));
		assertTrue(Dialogue.isGoodbye("0"));
	}

	@Test
	void opinionAntiFarmAndCaps()
	{
		List<String> seen = new ArrayList<>();
		// First kind on a topic: +1. Repeat: nothing.
		assertEquals(1, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.GOSSIP, Dialogue.Tone.KIND, 0));
		assertEquals(0, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.GOSSIP, Dialogue.Tone.KIND, 1));
		// A different topic, and a different character, can apply.
		assertEquals(1, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.DUNGEON, Dialogue.Tone.KIND, 1));
		assertEquals(1, Dialogue.applyToneOpinion(seen, "Othera",
				Dialogue.Topic.GOSSIP, Dialogue.Tone.KIND, 2));
		// Kind stops at the +10 ceiling (never farms to fond).
		assertEquals(0, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.SELF, Dialogue.Tone.KIND, 10));
		assertEquals(1, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.SERVICE, Dialogue.Tone.KIND, 9));
		// Rude is -2, once per topic, stopping at -20.
		assertEquals(-2, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.GOSSIP, Dialogue.Tone.RUDE, 0));
		assertEquals(0, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.GOSSIP, Dialogue.Tone.RUDE, -2));
		assertEquals(0, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.SELF, Dialogue.Tone.RUDE, -20));
		assertEquals(-1, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.SERVICE, Dialogue.Tone.RUDE, -19));
		// Deeper/neutral never move opinion.
		assertEquals(0, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.EVENTS, Dialogue.Tone.DEEPER, 0));
		assertEquals(0, Dialogue.applyToneOpinion(seen, "Testa",
				Dialogue.Topic.EVENTS, Dialogue.Tone.NEUTRAL, 0));
	}

	@Test
	void greetingVariesByVisitsOpinionAndState()
	{
		Town town = new Town();
		town.name = "Ashthorpe";
		Character testa = character("Cleric", "Lawful Good");

		Rng.seed(42);
		String first = TownConversation.greeting(TownNpc.ROSE, town, testa,
				1, false);
		Rng.seed(42);
		String returning = TownConversation.greeting(TownNpc.ROSE, town,
				testa, 2, true);
		Rng.seed(42);
		String frequent = TownConversation.greeting(TownNpc.ROSE, town,
				testa, 5, true);
		assertNotEquals(first, returning);
		assertNotEquals(returning, frequent);
		assertTrue(first.contains("Testa"), first);

		town.adjustOpinion(TownNpc.ROSE, 25);
		Rng.seed(42);
		String fond = TownConversation.greeting(TownNpc.ROSE, town, testa,
				2, true);
		assertNotEquals(returning, fond);
		town.adjustOpinion(TownNpc.ROSE, -40);
		Rng.seed(42);
		String wary = TownConversation.greeting(TownNpc.ROSE, town, testa,
				2, true);
		assertNotEquals(fond, wary);
		town.adjustOpinion(TownNpc.ROSE, -20);
		Rng.seed(42);
		String hostile = TownConversation.greeting(TownNpc.ROSE, town,
				testa, 2, true);
		assertNotEquals(wary, hostile);
		town.adjustOpinion(TownNpc.ROSE, -30);
		Rng.seed(42);
		String furious = TownConversation.greeting(TownNpc.ROSE, town,
				testa, 2, true);
		assertNotEquals(hostile, furious);

		// Wounded reaction beats the plain greeting.
		Town fresh = new Town();
		testa.health.current = 4;
		Rng.seed(42);
		String wounded = TownConversation.greeting(TownNpc.MOUSEY, fresh,
				testa, 2, true);
		testa.health.current = 20;
		Rng.seed(42);
		String whole = TownConversation.greeting(TownNpc.MOUSEY, fresh,
				testa, 2, true);
		assertNotEquals(wounded, whole);

		// Fallen paladin reaction.
		Character fallen = character("Paladin", "Chaotic Evil");
		assertTrue(fallen.isFallenPaladin());
		Rng.seed(42);
		String fallenLine = TownConversation.greeting(TownNpc.ERIKA, fresh,
				fallen, 2, true);
		Character oath = character("Paladin", "Lawful Good");
		Rng.seed(42);
		String oathLine = TownConversation.greeting(TownNpc.ERIKA, fresh,
				oath, 2, true);
		assertNotEquals(fallenLine, oathLine);
	}

	@Test
	void everyTownNpcHasDeepTopicPools()
	{
		for (TownNpc npc : TownNpc.values())
		{
			for (Dialogue.Topic topic : List.of(Dialogue.Topic.SELF,
					Dialogue.Topic.SERVICE, Dialogue.Topic.GOSSIP,
					Dialogue.Topic.DUNGEON))
			{
				assertTrue(TownConversation.variantCount(npc, topic) >= 6,
						npc + " " + topic);
			}
		}
		for (String kind : List.of("prisoner", "pilgrim", "ghost", "rival",
				"wounded"))
		{
			for (Dialogue.Topic topic : List.of(Dialogue.Topic.WHY,
					Dialogue.Topic.SEEN, Dialogue.Topic.HOME,
					Dialogue.Topic.WARNING, Dialogue.Topic.SELF))
			{
				assertTrue(DungeonDialogue.variantCount(kind, topic) >= 3,
						kind + " " + topic);
			}
		}
	}

	@Test
	void seededParityFixtures()
	{
		// Same values asserted in web/tests/dialogue.test.ts.
		assertEquals(List.of("superstitious",
				"counts exits under their breath",
				"think courage is mostly preparation"),
				Dialogue.traitsFor("npc-1234abcd"));
		assertEquals("Thornwick", Dialogue.homeFor("npc-1234abcd"));

		Town town = new Town();
		town.name = "Ashthorpe";
		Character testa = character("Cleric", "Lawful Good");
		Rng.seed(42);
		assertEquals("Testa, is it? You have the look of a starting purse "
				+ "about to become equipment. I'm Rose. Daggers that way, "
				+ "regrets free. That gear, Testa. I have seen better armor "
				+ "on a scarecrow with ambitions.",
				TownConversation.greeting(TownNpc.ROSE, town, testa, 1,
						false));
		Rng.seed(42);
		assertEquals("Search thoroughly, carry potions, and do not confuse "
				+ "a chest with a gift. Mimics exist. So do traps. Your "
				+ "armor is insufficient. Rose can correct that; I can "
				+ "finance it, indirectly.",
				TownConversation.topicLine(TownNpc.ELIOR,
						Dialogue.Topic.DUNGEON, town, testa, null));
	}

	@Test
	void dialogueStatePersistsAndOldTownMigrates()
	{
		Town town = new Town();
		Town.NpcState rose = town.state(TownNpc.ROSE);
		rose.dialogueVisits = 3;
		rose.dialogueVisitsBy.put("Testa", 2);
		rose.dialogueTopicsDone.add("Testa|GOSSIP");
		rose.dialogueOpinionSeen.add("Testa|GOSSIP|KIND");
		Town loaded = Town.fromJson(town.toJson());
		Town.NpcState loadedRose = loaded.state(TownNpc.ROSE);
		assertEquals(3, loadedRose.dialogueVisits);
		assertEquals(2, loaded.dialogueVisitsFor(TownNpc.ROSE, "Testa"));
		assertEquals(List.of("Testa|GOSSIP"), loadedRose.dialogueTopicsDone);
		assertEquals(List.of("Testa|GOSSIP|KIND"),
				loadedRose.dialogueOpinionSeen);

		// A v3 town (no dialogue keys) migrates with defaults and
		// keeps its dead, opinions, and history.
		Town old = new Town();
		old.name = "Oldtown";
		old.deaths = 2;
		old.state(TownNpc.ROSE).alive = false;
		old.state(TownNpc.ROSE).opinion = -33;
		old.state(TownNpc.ROSE).currentHp = 0;
		old.state(TownNpc.ELIOR).opinion = 7;
		com.google.gson.JsonObject json = com.google.gson.JsonParser
				.parseString(old.toJson()).getAsJsonObject();
		json.addProperty("version", 3);
		for (com.google.gson.JsonElement npc : json.getAsJsonObject("npcs")
				.entrySet().stream().map(java.util.Map.Entry::getValue)
				.toList())
		{
			com.google.gson.JsonObject npcJson = npc.getAsJsonObject();
			npcJson.remove("dialogue_visits");
			npcJson.remove("dialogue_visits_by");
			npcJson.remove("dialogue_topics_done");
			npcJson.remove("dialogue_opinion_seen");
		}
		String v3 = json.toString();
		Town migrated = Town.fromJson(v3);
		assertFalse(migrated.alive(TownNpc.ROSE));
		assertEquals(-33, migrated.opinion(TownNpc.ROSE));
		assertEquals(7, migrated.opinion(TownNpc.ELIOR));
		assertEquals(2, migrated.deaths);
		assertEquals(0, migrated.state(TownNpc.ELIOR).dialogueVisits);
		assertTrue(migrated.state(TownNpc.ELIOR).dialogueTopicsDone
				.isEmpty());
		assertEquals(1, migrated.noteDialogueVisit(TownNpc.ELIOR, "Testa"));
		assertEquals(2, migrated.noteDialogueVisit(TownNpc.ELIOR, "Testa"));
		assertEquals(1, migrated.noteDialogueVisit(TownNpc.ELIOR, "Othera"));
	}

	@Test
	void registryDialoguePersistsAndOldSheetMigrates() throws Exception
	{
		NpcRegistry.Record record = new NpcRegistry.Record();
		record.id = "npc-dialogue1";
		record.origin = "dungeon";
		record.sheet.name = "Tamsin";
		record.sheet.race = "Human";
		record.sheet.className = "Fighter";
		record.sheet.alignment = "Neutral Good";
		record.currentHp = 9;
		record.personality = Dialogue.traitsFor(record.id);
		record.dialogueVisits = 4;
		record.dialogueVisitsBy.put("Testa", 3);
		record.dialogueTopicsDone.add("Testa|HOME");
		record.dialogueOpinionSeen.add("Testa|HOME|RUDE");
		NpcRegistry.write(record);
		NpcRegistry.Record loaded = NpcRegistry.byId(record.id);
		assertNotNull(loaded);
		assertEquals(record.personality, loaded.personality);
		assertEquals(4, loaded.dialogueVisits);
		assertEquals(3, loaded.dialogueVisitsBy.get("Testa"));
		assertEquals(List.of("Testa|HOME"), loaded.dialogueTopicsDone);
		assertEquals(List.of("Testa|HOME|RUDE"), loaded.dialogueOpinionSeen);

		// An old sheet without personality/dialogue derives traits
		// from its stable id and defaults the rest.
		String old = """
				{"id": "npc-oldsheet", "origin": "dungeon", "name": "Olda",
				 "race": "Elf", "class": "Wizard", "level": 2,
				 "alignment": "Neutral", "hp": 5, "max_hp": 8,
				 "opinion": -5, "alive": true,
				 "history": {"helped": true, "times_met": 2}}
				""";
		Files.createDirectories(NpcRegistry.dir());
		Files.writeString(NpcRegistry.fileFor("npc-oldsheet"), old);
		NpcRegistry.Record migrated = NpcRegistry.byId("npc-oldsheet");
		assertNotNull(migrated);
		assertEquals(Dialogue.traitsFor("npc-oldsheet"),
				migrated.personality);
		assertEquals(0, migrated.dialogueVisits);
		assertTrue(migrated.helped);
		assertEquals(2, migrated.timesMet);
	}

	@Test
	void scriptedTownConversationAndServiceShortcut()
	{
		List<String> inputs = new ArrayList<>(List.of(
				"new", "female", "Feed", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"east",
				"ask Elior about bank",   // opens at SERVICE topic
				"1",                      // ask deeper
				"2",                      // kind -> back to topics
				"4",                      // numbered: dungeon rumors
				"3",                      // neutral
				"8",                      // goodbye
				"talk to Elior",          // plain conversation
				"bank",                   // service shortcut from inside
				"leave",                  // leave the bank menu
				"save and quit", "quit"));
		ScriptedIO io = new ScriptedIO(inputs);
		RPGGame.setIO(io);
		Rng.seed(42);
		RPGGame.main(new String[] {});
		String out = io.output();
		assertTrue(out.contains("Talking with Elior the Banker"), out);
		assertTrue(out.contains("Ask about the bank and coins"), out);
		assertTrue(out.contains("1. Ask deeper"), out);
		assertTrue(out.contains("Your purse:"), out);
		assertFalse(out.contains(""), "no ESC in scripted output");
		assertFalse(out.contains(""), "no BEL in scripted output");
		// Dialogue state was persisted to the town.
		Town town = Town.load();
		assertEquals(2, town.dialogueVisitsFor(TownNpc.ELIOR, "Feed"));
		assertTrue(town.state(TownNpc.ELIOR).dialogueTopicsDone
				.contains("Feed|SERVICE"));
		assertTrue(town.state(TownNpc.ELIOR).dialogueTopicsDone
				.contains("Feed|DUNGEON"));
		assertTrue(town.state(TownNpc.ELIOR).dialogueOpinionSeen
				.contains("Feed|SERVICE|KIND"));
	}

	@Test
	void deadTownNpcDoesNotTalk()
	{
		Town town = new Town();
		town.state(TownNpc.ELIOR).alive = false;
		town.state(TownNpc.ELIOR).currentHp = 0;
		town.save();
		List<String> inputs = new ArrayList<>(List.of(
				"new", "female", "Feed", "Human", "30", "Common",
				"Cleric", "4", "", "", "", "yes",
				"east", "talk to Elior", "ask Elior about bank",
				"save and quit", "quit"));
		ScriptedIO io = new ScriptedIO(inputs);
		RPGGame.setIO(io);
		Rng.seed(42);
		RPGGame.main(new String[] {});
		String out = io.output();
		assertFalse(out.contains("Talking with Elior"), out);
		assertEquals(0, Town.load().dialogueVisitsFor(TownNpc.ELIOR, "Feed"));
	}

	private Room npcRoom(Dungeon dungeon)
	{
		for (Room room : dungeon.rooms)
		{
			if (room.npcKind != null)
			{
				return room;
			}
		}
		return null;
	}

	private Dungeon dungeonWithNpc()
	{
		for (long seed = 1; seed < 500; seed++)
		{
			Dungeon dungeon = Dungeon.generate(seed, 1);
			if (npcRoom(dungeon) != null)
			{
				return dungeon;
			}
		}
		throw new AssertionError("no dungeon with an npc");
	}

	private String runDungeon(Room room, Dungeon dungeon,
			Character character, List<String> inputs)
	{
		ScriptedIO io = new ScriptedIO(inputs);
		RPGGame.setIO(io);
		Rng.seed(3);
		new Exploration(io, character, dungeon, room.id, room.id, false)
				.run();
		return io.output();
	}

	@Test
	void returningDungeonNpcRemembersHelpAndRobbery()
	{
		Character testa = character("Fighter", "Neutral Good");

		Dungeon dungeon = dungeonWithNpc();
		Room room = npcRoom(dungeon);
		NpcRegistry.adoptDungeon(dungeon, testa.name, new Random(1));
		room.npcReturning = true;
		room.npcHelped = true;
		room.npcTimesMet = 2;
		String out = runDungeon(room, dungeon, testa,
				List.of("talk", "6", "3", "goodbye", "quit"));
		assertTrue(out.contains("Talking with " + room.npcPersonalName), out);
		assertTrue(out.toLowerCase().contains("remember")
				|| out.toLowerCase().contains("owe")
				|| out.toLowerCase().contains("kind"), out);
		assertFalse(room.npcPersonality.isEmpty());
		assertTrue(room.npcDialogueTopicsDone.contains("Testa|MEMORY"));

		Dungeon dungeon2 = dungeonWithNpc();
		Room room2 = npcRoom(dungeon2);
		NpcRegistry.adoptDungeon(dungeon2, testa.name, new Random(1));
		room2.npcReturning = true;
		room2.npcHelped = false;
		room2.npcHealedFlag = false;
		room2.npcRobbed = true;
		room2.npcDialogueVisitsBy.clear();
		room2.npcTalked = true; // no first-talk benefit flipping helped
		room2.npcTimesMet = 2;
		room2.npcOpinion = 0;
		String out2 = runDungeon(room2, dungeon2, testa,
				List.of("ask about memory", "5", "goodbye", "quit"));
		assertTrue(out2.toLowerCase().contains("robbed")
				|| out2.toLowerCase().contains("pockets")
				|| out2.toLowerCase().contains("hands")
				|| out2.toLowerCase().contains("took"), out2);
	}

	@Test
	void deadDungeonNpcDoesNotTalk()
	{
		Character testa = character("Fighter", "Neutral Good");
		Dungeon dungeon = dungeonWithNpc();
		Room room = npcRoom(dungeon);
		NpcRegistry.adoptDungeon(dungeon, testa.name, new Random(1));
		room.npcDead = true;
		String out = runDungeon(room, dungeon, testa,
				List.of("talk", "quit"));
		assertTrue(out.contains("do not converse"), out);
		assertFalse(out.contains("Talking with"), out);
	}

	@Test
	void runSaveDialogueRoundTripAndOldRunMigrates()
	{
		Character testa = character("Fighter", "Neutral Good");
		Dungeon dungeon = dungeonWithNpc();
		Room room = npcRoom(dungeon);
		NpcRegistry.adoptDungeon(dungeon, testa.name, new Random(1));
		room.npcPersonality = Dialogue.traitsFor(room.npcId);
		room.npcDialogueVisits = 2;
		room.npcDialogueVisitsBy.put("Testa", 2);
		room.npcDialogueTopicsDone.add("Testa|WHY");
		room.npcDialogueOpinionSeen.add("Testa|WHY|KIND");
		String json = RunSave.of(testa, dungeon, room.id, room.id, false)
				.toJson();
		Room loaded = npcRoom(RunSave.fromJson(json).dungeon);
		assertEquals(room.npcPersonality, loaded.npcPersonality);
		assertEquals(2, loaded.npcDialogueVisits);
		assertEquals(2, loaded.npcDialogueVisitsBy.get("Testa"));
		assertEquals(List.of("Testa|WHY"), loaded.npcDialogueTopicsDone);
		assertEquals(List.of("Testa|WHY|KIND"),
				loaded.npcDialogueOpinionSeen);

		// An old run save without dialogue keys loads with defaults.
		com.google.gson.JsonObject old = com.google.gson.JsonParser
				.parseString(json).getAsJsonObject();
		for (com.google.gson.JsonElement element : old.getAsJsonObject("dungeon")
				.getAsJsonArray("rooms"))
		{
			com.google.gson.JsonObject roomJson = element.getAsJsonObject();
			roomJson.remove("npc_personality");
			roomJson.remove("npc_dialogue_visits");
			roomJson.remove("npc_dialogue_visits_by");
			roomJson.remove("npc_dialogue_topics_done");
			roomJson.remove("npc_dialogue_opinion_seen");
		}
		Room migrated = npcRoom(RunSave.fromJson(old.toString()).dungeon);
		assertEquals(0, migrated.npcDialogueVisits);
		assertTrue(migrated.npcDialogueTopicsDone.isEmpty());
		assertTrue(migrated.npcPersonality.isEmpty());
	}

	static class ScriptedIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();

		ScriptedIO(List<String> lines)
		{
			this.lines.addAll(lines);
		}

		@Override
		public void print(String message)
		{
			out.append(message).append('\n');
		}

		@Override
		public String readLine()
		{
			return lines.poll();
		}

		@Override
		public void clearScreen()
		{
			out.append("[clear]\n");
		}

		@Override
		public void setTitle(String title)
		{
		}

		@Override
		public boolean interactive()
		{
			return false;
		}

		String output()
		{
			return out.toString();
		}
	}
}
