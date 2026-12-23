package com.rohzek.rpg.game;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import java.util.Set;

import org.junit.jupiter.api.Test;

/**
 * Richer descriptions: seeded/stable variety in both tiers,
 * state-consistent (dead NPC, Lamp mood, loot, boss dead), and
 * pinned strings the TypeScript mirror must reproduce exactly.
 */
class DescriptionsTest
{
	private static Descriptions.TownState town(String tile, String npc,
			boolean alive, boolean lamp, int mood, String loot, String feature)
	{
		return new Descriptions.TownState("Meadowhelm", tile, npc, alive, lamp,
				mood, loot, feature);
	}

	private static Descriptions.DungeonState room(String kind, String feature,
			boolean resolved, boolean enemyAlive, boolean boss,
			boolean bossDefeated, String npcKind, boolean npcPresent,
			boolean loot, boolean searched)
	{
		return new Descriptions.DungeonState(
				"A narrow chamber of damp brick. Torchlight gutters.|Dust hangs.",
				1, 3, kind, feature, resolved, enemyAlive, boss, bossDefeated,
				false, npcKind, npcPresent, loot, searched);
	}

	@Test
	void pinnedParityStrings()
	{
		Descriptions.TownState gate = town("gate", null, false, false, 0,
				"none", "notice board");
		assertEquals("Birdsong and boot-leather keep time here, neither "
				+ "hurrying the other.", Descriptions.townConcise(gate));
		assertEquals("The gateposts are carved with tally marks, one for every "
				+ "delver who came back up; the unmarked space is the point. "
				+ "The buildings lean in like neighbors sharing a secret they "
				+ "have kept for years. The notice board draws the eye the way "
				+ "it draws everyone's, eventually.",
				Descriptions.townLook(gate));
		Descriptions.DungeonState altar = room("FEATURE", "altar", false, false,
				false, false, null, false, false, false);
		assertEquals("Damp stone, rotted leather, and something faintly floral "
				+ "argue in the still air.",
				Descriptions.dungeonConcise(altar));
		assertTrue(Descriptions.dungeonLook(altar).contains("Candle stubs ring the altar"));
		assertEquals(" Pin holes outnumber the notices a hundred to one; "
				+ "the board remembers every errand.",
				Descriptions.examineDetail("Meadowhelm|gate", "notice board", "Notices."));
	}

	@Test
	void stableAndVariedAcrossPlaces()
	{
		Descriptions.TownState gate = town("gate", null, false, false, 0,
				"none", "notice board");
		assertEquals(Descriptions.townConcise(gate), Descriptions.townConcise(gate));
		assertEquals(Descriptions.townLook(gate), Descriptions.townLook(gate));
		Set<String> concise = new HashSet<>();
		Set<String> look = new HashSet<>();
		for (String tile : new String[] { "gate", "bank", "south-street", "shop",
				"well", "alley", "square", "market", "graveyard", "north-street",
				"inn", "spell-shop", "church", "inn-room" })
		{
			Descriptions.TownState state = town(tile, null, false, false, 0,
					"none", null);
			concise.add(Descriptions.townConcise(state));
			look.add(Descriptions.townLook(state));
			// Concise tier stays one short sentence.
			assertTrue(Descriptions.townConcise(state).length() < 160, tile);
			assertTrue(Descriptions.townLook(state).length()
					> Descriptions.townConcise(state).length(), tile);
		}
		assertTrue(concise.size() >= 6, "seeded variety: " + concise.size());
		assertEquals(14, look.size(), "every tile looks distinct");
		// A different town name re-seeds the same tile.
		Descriptions.TownState other = new Descriptions.TownState("Ember Fall",
				"gate", null, false, false, 0, "none", "notice board");
		assertFalse(Descriptions.townLook(other).equals(Descriptions.townLook(gate))
				&& Descriptions.townConcise(other)
						.equals(Descriptions.townConcise(gate)));
	}

	@Test
	void townStateConsistency()
	{
		String alive = Descriptions.townLook(
				town("shop", "Rose", true, false, 0, "none", null));
		assertTrue(alive.contains("Rose"), alive);
		String dead = Descriptions.townLook(
				town("shop", "Rose", false, false, 0, "empty", null));
		assertTrue(dead.contains("will not be coming back"), dead);
		assertTrue(dead.contains("picked clean"), dead);
		assertFalse(dead.contains("counts stock"), dead);
		String loot = Descriptions.townLook(
				town("shop", "Rose", false, false, 0, "present", null));
		assertTrue(loot.contains("unclaimed"), loot);
		assertTrue(Descriptions.townLook(town("square", null, false, true, 1,
				"none", null)).contains("snores"));
		assertTrue(Descriptions.townLook(town("square", null, false, true, 2,
				"none", null)).contains("Prudence"));
		assertTrue(Descriptions.townLook(town("square", null, false, true, 0,
				"none", null)).contains("pigeon"));
	}

	@Test
	void dungeonStateConsistency()
	{
		Descriptions.DungeonState bossAlive = room("BOSS", null, false, true,
				true, false, null, false, false, false);
		assertNull(Descriptions.dungeonEntryOverride(bossAlive));
		Descriptions.DungeonState bossDead = room("BOSS", null, false, false,
				true, true, null, false, false, false);
		assertNotNull(Descriptions.dungeonEntryOverride(bossDead));
		assertTrue(Descriptions.dungeonEntryOverride(bossDead)
				.contains("stands empty"));
		assertFalse(Descriptions.dungeonConcise(bossDead).contains("knows you're here"));
		assertTrue(Descriptions.dungeonLook(bossDead).contains("did not expect you"));
		Descriptions.DungeonState chestDone = room("FEATURE", "chest", true,
				false, false, false, null, false, false, false);
		assertTrue(Descriptions.dungeonConcise(chestDone).contains("stands open"));
		assertTrue(Descriptions.dungeonLook(chestDone)
				.contains("given up what it was hiding"));
		Descriptions.DungeonState looted = room("LOOT", null, false, false,
				false, false, null, false, false, true);
		assertTrue(Descriptions.dungeonLook(looted).contains("picked over"));
		Descriptions.DungeonState lootHere = room("LOOT", null, false, false,
				false, false, null, false, true, false);
		assertTrue(Descriptions.dungeonLook(lootHere).contains("careful"));
		Descriptions.DungeonState wounded = room("NPC", null, false, false,
				false, false, "wounded", true, false, false);
		assertTrue(Descriptions.dungeonLook(wounded).contains("breathing is shallow"));
		// Concise stays one short sentence in every kind.
		for (String kind : new String[] { "START", "BOSS", "COMBAT", "EMPTY",
				"LOOT", "HIDDEN", "FEATURE", "NPC" })
		{
			String text = Descriptions.dungeonConcise(room(kind, null, false,
					false, false, false, null, false, false, false));
			assertTrue(text.length() < 160, kind + ": " + text);
		}
	}

	@Test
	void examineDetailDeepensThinTextOnly()
	{
		assertFalse(Descriptions.examineDetail("k", "walls", "Old stone.").isEmpty());
		assertEquals("", Descriptions.examineDetail("k", "Rose",
				"Rose the Merchant -- level 5 Half-Elf Rogue"));
		assertEquals("", Descriptions.examineDetail("k", "walls", "x".repeat(301)));
		assertEquals(Descriptions.examineDetail("k", "well", "A well."),
				Descriptions.examineDetail("k", "well", "A well."));
	}
}
