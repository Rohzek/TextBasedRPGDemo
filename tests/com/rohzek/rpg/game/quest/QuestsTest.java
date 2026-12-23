package com.rohzek.rpg.game.quest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.dungeon.Dungeon;
import com.rohzek.rpg.game.dungeon.Exploration;
import com.rohzek.rpg.game.dungeon.Room;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.npc.Dialogue;
import com.rohzek.rpg.game.town.Town;
import com.rohzek.rpg.game.town.TownConversation;
import com.rohzek.rpg.game.town.TownDialogue;
import com.rohzek.rpg.game.town.TownNpc;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;

/**
 * Bounty-board quests, capped small opinion, and Skye the Recovery
 * Broker (buyback of the fallen). Rules in docs/QUESTS.md.
 */
class QuestsTest
{
	private Character character(String name)
	{
		Rng.seed(11);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName(name);
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		character.setGod("Pelor");
		character.setAlignment("Lawful Good");
		character.grantStartingLoadout();
		return character;
	}

	/** A town whose board is exactly the wanted template posting. */
	private Town townWithPosting(String template)
	{
		for (int i = 0; i < 200; i++)
		{
			Town town = new Town();
			town.name = "Questwick" + i;
			town.questBoard.clear();
			town.questSerial = i;
			Quests.ensureBoard(town);
			for (Quests.Quest quest : town.questBoard)
			{
				if (quest.template.equals(template))
				{
					return town;
				}
			}
		}
		throw new IllegalStateException("no board with " + template);
	}

	@Test
	void boardIsSeededDeterministicAndCoversGivers()
	{
		Town first = new Town();
		first.name = "Meadowhelm";
		first.questBoard.clear();
		first.questSerial = 0;
		Quests.ensureBoard(first);
		Town second = new Town();
		second.name = "Meadowhelm";
		second.questBoard.clear();
		second.questSerial = 0;
		Quests.ensureBoard(second);
		assertEquals(Quests.BOARD_SIZE, first.questBoard.size());
		for (int i = 0; i < first.questBoard.size(); i++)
		{
			assertEquals(first.questBoard.get(i).template,
					second.questBoard.get(i).template);
			assertEquals(first.questBoard.get(i).id, second.questBoard.get(i).id);
		}
		// Parity vector with the TypeScript port (same seed inputs).
		assertEquals(List.of("rose-sell", "mousey-donate", "ali-scroll", "elior-depth"),
				first.questBoard.stream().map(q -> q.template).toList());
		// Distinct givers preferred on a fresh board.
		long givers = first.questBoard.stream().map(q -> q.giver).distinct().count();
		assertEquals(first.questBoard.size(), givers);
	}

	@Test
	void acceptProgressTurnInLifecycle()
	{
		Town town = townWithPosting("lamp-wine");
		Character testa = character("Testa");
		testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
		String accepted = Quests.accept(town, testa, "lamp-wine");
		assertTrue(accepted.startsWith("Accepted:"), accepted);
		assertEquals(1, town.activeQuests.size());
		Quests.Quest quest = town.activeQuests.get(0);
		assertFalse(quest.complete());
		// Buy the wine from Rose (tier-1 stock), progress recounts.
		Item wine = Items.byName("Bottle of Cheap Wine");
		assertNotNull(wine);
		assertTrue(town.stockQuantity("Bottle of Cheap Wine") > 0);
		String bought = town.buyFromRose(testa, wine);
		assertTrue(bought.startsWith("You buy"), bought);
		List<String> messages = Quests.refreshProgress(town, testa);
		assertTrue(quest.complete(), messages.toString());
		int coinsBefore = testa.inventory.coins().totalCopper();
		int opinionBefore = town.opinion(TownNpc.LAMP);
		String turned = Quests.turnIn(town, testa, quest, false);
		assertTrue(turned.contains("Reward:"), turned);
		assertEquals(coinsBefore + quest.rewardCopper,
				testa.inventory.coins().totalCopper());
		assertEquals(opinionBefore + quest.opinion, town.opinion(TownNpc.LAMP));
		assertTrue(town.activeQuests.isEmpty());
		assertEquals(1, town.questCompletions.get("lamp-wine"));
		// Wine handed over; board refilled.
		assertTrue(testa.inventory.items.stream()
				.noneMatch(item -> item.name.equals("Bottle of Cheap Wine")));
		assertEquals(Quests.BOARD_SIZE, town.questBoard.size());
	}

	@Test
	void abandonReturnsPostingWithProgressReset()
	{
		Town town = townWithPosting("rose-slay");
		Character testa = character("Testa");
		Quests.accept(town, testa, "rose-slay");
		Quests.event(town, testa, Quests.Kind.SLAY, "Goblin", 2);
		assertEquals(2, town.activeQuests.get(0).progress);
		String abandoned = Quests.abandon(town, testa, "rose-slay");
		assertTrue(abandoned.startsWith("Abandoned"), abandoned);
		assertTrue(town.activeQuests.isEmpty());
		Quests.Quest back = Quests.match(town.questBoard, "rose-slay");
		assertNotNull(back);
		assertEquals(0, back.progress);
		assertEquals("", back.acceptedBy);
	}

	@Test
	void deathReturnsActiveQuestCompletedStaysCompleted()
	{
		Town town = townWithPosting("mousey-donate");
		Character testa = character("Testa");
		Quests.accept(town, testa, "mousey-donate");
		Quests.event(town, testa, Quests.Kind.DONATE, "", 500);
		Quests.Quest done = town.activeQuests.get(0);
		Quests.turnIn(town, testa, done, false);
		assertEquals(1, town.questCompletions.get("mousey-donate"));
		// A second quest, then death: it returns uncompleted.
		Quests.ensureBoard(town);
		Quests.Quest second = town.questBoard.get(0);
		Quests.accept(town, testa, "1");
		assertEquals(1, town.activeQuests.size());
		Quests.onDeath(town, "Testa");
		assertTrue(town.activeQuests.isEmpty());
		assertNotNull(Quests.match(town.questBoard, second.template));
		assertEquals(1, town.questCompletions.get("mousey-donate"));
	}

	@Test
	void opinionDiminishesOnRepeatCompletions()
	{
		Town town = townWithPosting("lamp-wine");
		Character testa = character("Testa");
		Quests.accept(town, testa, "lamp-wine");
		Quests.Quest quest = town.activeQuests.get(0);
		assertEquals(quest.opinion, Quests.opinionGain(town, quest));
		town.questCompletions.put("lamp-wine", 2);
		assertEquals(quest.opinion - 2, Quests.opinionGain(town, quest));
		town.questCompletions.put("lamp-wine", 99);
		assertEquals(1, Quests.opinionGain(town, quest));
	}

	@Test
	void smallOpinionCapsAndCeiling()
	{
		Town town = new Town();
		assertEquals(1, Quests.smallOpinion(town, TownNpc.ROSE, "Testa", "sell-rare", 3));
		assertEquals(1, Quests.smallOpinion(town, TownNpc.ROSE, "Testa", "sell-rare", 3));
		assertEquals(1, Quests.smallOpinion(town, TownNpc.ROSE, "Testa", "sell-rare", 3));
		assertEquals(0, Quests.smallOpinion(town, TownNpc.ROSE, "Testa", "sell-rare", 3));
		assertEquals(3, town.opinion(TownNpc.ROSE));
		// Ceiling: small gains stop at +15, below fond (+20).
		town.adjustOpinion(TownNpc.ROSE, 12);
		assertEquals(15, town.opinion(TownNpc.ROSE));
		assertEquals(0, Quests.smallOpinion(town, TownNpc.ROSE, "Other", "sell-rare", 3));
	}

	@Test
	void lampCoinOpinionIsCapped()
	{
		Town town = new Town();
		assertEquals(5, Quests.lampCoinOpinion(town, "Testa"));
		assertEquals(1, Quests.lampCoinOpinion(town, "Testa"));
		assertEquals(1, Quests.lampCoinOpinion(town, "Testa"));
		assertEquals(1, Quests.lampCoinOpinion(town, "Testa"));
		assertEquals(0, Quests.lampCoinOpinion(town, "Testa"));
		assertEquals(8, town.opinion(TownNpc.LAMP));
		// Coins alone never pass +20.
		town.adjustOpinion(TownNpc.LAMP, 12);
		assertEquals(20, town.opinion(TownNpc.LAMP));
		assertEquals(0, Quests.lampCoinOpinion(town, "Other"));
	}

	@Test
	void questItemSpawnGuaranteedAndRoseRefusesIt()
	{
		Town town = townWithPosting("ali-scroll");
		Character testa = character("Testa");
		Quests.accept(town, testa, "ali-scroll");
		Dungeon dungeon = Dungeon.generate(4242L, 1);
		Quests.placeQuestItems(town, dungeon, testa);
		boolean placed = dungeon.rooms.stream()
				.anyMatch(room -> room.lootItems.contains("Sealed Scroll"));
		assertTrue(placed, "quest item must spawn on the floor");
		// Idempotent on resume: no duplicate.
		Quests.placeQuestItems(town, dungeon, testa);
		long count = dungeon.rooms.stream()
				.flatMap(room -> room.lootItems.stream())
				.filter("Sealed Scroll"::equals).count();
		assertEquals(1, count);
		// Rose refuses to buy it.
		Item scroll = Items.byName("Sealed Scroll").copy();
		testa.inventory.items.add(scroll);
		String refused = town.sellToRose(testa, scroll);
		assertTrue(refused.contains("board work"), refused);
		assertTrue(testa.inventory.items.contains(scroll));
	}

	@Test
	void boardRefreshOnBossMilestone()
	{
		Town town = new Town();
		town.name = "Meadowhelm";
		List<String> before = town.questBoard.stream().map(q -> q.id).toList();
		int serialBefore = town.questSerial;
		town.noteBossesBeaten(1);
		assertTrue(town.questSerial > serialBefore);
		assertEquals(Quests.BOARD_SIZE, town.questBoard.size());
		List<String> after = town.questBoard.stream().map(q -> q.id).toList();
		assertFalse(before.equals(after));
	}

	@Test
	void saveMigrationAndRoundtrip()
	{
		// A v4-shaped document: take a fresh v5 save and strip v5 keys.
		Town fresh = new Town();
		fresh.name = "Meadowhelm";
		String v5 = fresh.toJson();
		assertTrue(v5.contains("\"version\": 5"), v5);
		String v4 = v5.replaceAll("(?s),\\s*\"quest_board\":.*?\"skye_till\": \\{[^}]*\\}", "")
				.replace("\"version\": 5", "\"version\": 4");
		// Also drop Skye from npcs, as a v4 town never knew them.
		v4 = v4.replaceAll("(?s),\\s*\"SKYE\": \\{.*?\\n    \\}", "");
		Town migrated = Town.fromJson(v4);
		assertEquals("Meadowhelm", migrated.name);
		assertTrue(migrated.alive(TownNpc.SKYE));
		assertEquals(List.of("Lesser Potion of Healing"), migrated.skyeStock);
		assertEquals(Quests.BOARD_SIZE, migrated.questBoard.size());
		assertTrue(migrated.stockQuantity("Bottle of Cheap Wine") > 0);

		// v5 roundtrip preserves quest + Skye state.
		Town town = townWithPosting("skye-slay");
		Character testa = character("Testa");
		Quests.accept(town, testa, "skye-slay");
		Quests.event(town, testa, Quests.Kind.SLAY, "Kobold", 2);
		town.skyeStock.clear();
		town.skyeStock.add("Longsword");
		town.skyeStockFrom = "Testa";
		town.skyeTill.addAll(new Coins(1, 2, 3, 4, 0));
		town.smallOpinionSeen.add("tip|Skye|Testa");
		Town reloaded = Town.fromJson(town.toJson());
		assertEquals(1, reloaded.activeQuests.size());
		assertEquals(2, reloaded.activeQuests.get(0).progress);
		assertEquals("Testa", reloaded.activeQuests.get(0).acceptedBy);
		assertEquals(List.of("Longsword"), reloaded.skyeStock);
		assertEquals("Testa", reloaded.skyeStockFrom);
		assertEquals(town.skyeTill.totalCopper(), reloaded.skyeTill.totalCopper());
		assertTrue(reloaded.smallOpinionSeen.contains("tip|Skye|Testa"));
		assertEquals(town.toJson(), reloaded.toJson());
	}

	@Test
	void skyeSinglePotionFiniteAndRestocksOnNewRun()
	{
		Town town = new Town();
		assertEquals(List.of("Lesser Potion of Healing"), town.skyeStock);
		Character testa = character("Testa");
		testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
		Item potion = Items.byName("Lesser Potion of Healing");
		String bought = town.buyFromSkye(testa, potion);
		assertTrue(bought.startsWith("You buy back"), bought);
		assertTrue(town.skyeStock.isEmpty());
		// Finite: no second potion until a new run restocks it.
		String again = town.buyFromSkye(testa, potion);
		assertTrue(again.contains("Not on the blanket"), again);
		town.ensureSkyePotion();
		assertEquals(List.of("Lesser Potion of Healing"), town.skyeStock);
		// Restock does not top up a non-empty blanket.
		town.ensureSkyePotion();
		assertEquals(1, town.skyeStock.size());
	}

	@Test
	void deathStocksSkyePackEquippedCoinsFeeQuestItemsExcluded()
	{
		Town town = new Town();
		Character dead = character("Deadpan");
		dead.inventory.items.clear();
		dead.inventory.main_hand = Items.NOTHING;
		dead.inventory.off_hand = Items.NOTHING;
		dead.inventory.armor.clear();
		dead.inventory.items.add(Items.byName("Dagger").copy());
		dead.inventory.items.add(Items.byName("Sealed Scroll").copy());
		Item sword = Items.byName("Longsword").copy();
		dead.inventory.items.add(sword);
		dead.equipItem(sword, false);
		dead.inventory.setCoins(new Coins(10, 5, 1, 7, 0));
		int tillBefore = town.skyeTill.totalCopper();
		town.stockSkyeFromDeath(dead);
		assertTrue(town.skyeStock.contains("Dagger"), town.skyeStock.toString());
		assertTrue(town.skyeStock.contains("Longsword"), town.skyeStock.toString());
		assertFalse(town.skyeStock.contains("Sealed Scroll"));
		// Exactly one potion kept on the blanket.
		assertEquals(1, town.skyeStockGrouped()
				.getOrDefault("Lesser Potion of Healing", 0).intValue());
		assertEquals("Deadpan", town.skyeStockFrom);
		// Coins are the finder's fee, into the till.
		assertEquals(tillBefore + new Coins(10, 5, 1, 7, 0).totalCopper(),
				town.skyeTill.totalCopper());
		// Stock ACCUMULATES across deaths (Erika): unsold prior
		// stock remains alongside the new recovery.
		Character second = character("Second");
		second.inventory.items.clear();
		second.inventory.main_hand = Items.NOTHING;
		second.inventory.off_hand = Items.NOTHING;
		second.inventory.armor.clear();
		second.inventory.items.add(Items.byName("Mace").copy());
		second.inventory.items.add(Items.byName("Dagger").copy());
		town.stockSkyeFromDeath(second);
		assertTrue(town.skyeStock.contains("Dagger"));
		assertTrue(town.skyeStock.contains("Longsword"));
		assertTrue(town.skyeStock.contains("Mace"));
		assertEquals("Second", town.skyeStockFrom);
		// Grouped display: two daggers, provenance from both.
		assertEquals(2, town.skyeStockGrouped().get("Dagger").intValue());
		assertTrue(town.skyeStockSummary().contains("Dagger x2 (from Deadpan, Second)"),
				town.skyeStockSummary());
		// Still exactly one potion; buying one dagger leaves one.
		assertEquals(1, town.skyeStockGrouped()
				.getOrDefault("Lesser Potion of Healing", 0).intValue());
		Character buyer = character("Buyer");
		buyer.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
		town.buyFromSkye(buyer, Items.byName("Dagger"));
		assertEquals(1, town.skyeStockGrouped().get("Dagger").intValue());
		// Save/load keeps accumulation + provenance; old saves
		// (single skye_stock_from, no sources) migrate.
		Town reloaded = Town.fromJson(town.toJson());
		assertEquals(town.skyeStock, reloaded.skyeStock);
		assertEquals(town.skyeStockSources, reloaded.skyeStockSources);
		String oldSave = town.toJson().replaceAll(
				"(?s),\\s*\"skye_stock_sources\": \\[.*?\\]", "");
		Town migrated = Town.fromJson(oldSave);
		assertEquals(town.skyeStock, migrated.skyeStock);
		assertEquals(town.skyeStock.size(), migrated.skyeStockSources.size());
	}

	@Test
	void skyeGenerosityFreesExcessStock()
	{
		Town town = new Town();
		town.skyeStock.clear();
		town.skyeStockSources.clear();
		// 6 items: nothing free. 9 items: 3 free, cheapest/duplicated first.
		for (int i = 0; i < 4; i++)
		{
			town.skyeStock.add("Dagger");
			town.skyeStockSources.add("Dead" + i);
		}
		town.skyeStock.add("Longsword");
		town.skyeStockSources.add("DeadA");
		town.skyeStock.add("Mace");
		town.skyeStockSources.add("DeadB");
		assertEquals(0, town.skyeFreeCount());
		town.skyeStock.add("Dagger");
		town.skyeStockSources.add("DeadC");
		town.skyeStock.add("Longsword");
		town.skyeStockSources.add("DeadD");
		town.skyeStock.add("Lesser Potion of Healing");
		town.skyeStockSources.add("");
		assertEquals(3, town.skyeFreeCount());
		assertEquals(3, town.skyeFreeCountFor("Dagger"));
		assertEquals(0, town.skyeEffectivePriceCopper(Items.byName("Dagger")));
		assertTrue(town.skyeEffectivePriceCopper(Items.byName("Longsword")) > 0);
		assertTrue(town.skyeStockSummary().contains("Dagger x5 (3 FREE)"),
				town.skyeStockSummary());
		assertTrue(town.skyeGenerosityLine().contains("3 item(s)"));
		// Claiming free shrinks stock and the free set recalculates.
		Character broke = character("Broke");
		broke.inventory.setCoins(new Coins(0, 0, 0, 0, 0));
		String claimed = town.buyFromSkye(broke, Items.byName("Dagger"));
		assertTrue(claimed.contains("Free"), claimed);
		assertEquals(8, town.skyeStock.size());
		assertEquals(2, town.skyeFreeCount());
		// Fond opinion lowers threshold: 8 stock, threshold 5 -> 3 free (cap 4).
		town.adjustOpinion(TownNpc.SKYE, 25);
		assertEquals(5, town.skyeGenerosityThreshold());
		assertEquals(3, town.skyeFreeCount());
		// Hostile raises it: threshold 8 -> none free at 8 stock.
		town.adjustOpinion(TownNpc.SKYE, -50);
		assertEquals(8, town.skyeGenerosityThreshold());
		assertEquals(0, town.skyeFreeCount());
	}

	@Test
	void buybackMarkupAndOpinionTiers()
	{
		Town town = new Town();
		Item potion = Items.byName("Lesser Potion of Healing");
		int value = Money.priceCopper(potion);
		// Neutral: 150% of value.
		assertEquals((int) Math.ceil(value * 1.5 - 1e-9), town.skyePriceCopper(potion));
		// Fond: -5% on top of the markup.
		town.adjustOpinion(TownNpc.SKYE, 25);
		assertEquals((int) Math.ceil(value * 1.5 * 0.95 - 1e-9),
				town.skyePriceCopper(potion));
		// Wary: +10%; hostile +25%; furious +50%.
		town.adjustOpinion(TownNpc.SKYE, -35);
		assertEquals((int) Math.ceil(value * 1.5 * 1.10 - 1e-9),
				town.skyePriceCopper(potion));
		town.adjustOpinion(TownNpc.SKYE, -30);
		assertEquals((int) Math.ceil(value * 1.5 * 1.25 - 1e-9),
				town.skyePriceCopper(potion));
		town.adjustOpinion(TownNpc.SKYE, -40);
		assertEquals((int) Math.ceil(value * 1.5 * 1.50 - 1e-9),
				town.skyePriceCopper(potion));
	}

	@Test
	void skyePronounsTheyThemEverywhere()
	{
		assertEquals("they/them", TownNpc.SKYE.pronouns());
		String sheet = TownNpc.SKYE.sheet(TownNpc.SKYE.maxHp, 0);
		assertTrue(sheet.contains("Pronouns: they/them"), sheet);
		assertTrue(sheet.contains("Ranger"), sheet);
		assertEquals("they/them", TownNpc.SKYE.toSheet().pronouns);
		// Dialogue + conversation pools never use he/she for Skye.
		Town town = new Town();
		Character testa = character("Testa");
		for (TownDialogue.Situation situation : TownDialogue.Situation.values())
		{
			String line = TownDialogue.line(TownNpc.SKYE, situation, town, "Testa");
			assertNoWrongPronouns(line);
		}
		for (int i = 0; i < 40; i++)
		{
			Rng.seed(i);
			assertNoWrongPronouns(TownConversation.greeting(TownNpc.SKYE, town, testa, 1, false));
			assertNoWrongPronouns(TownConversation.goodbyeLine(TownNpc.SKYE, town, testa));
			// GOSSIP/OTHERS lines may correctly pronoun other NPCs;
			// these pools are about Skye themself.
			for (Dialogue.Topic topic : List.of(Dialogue.Topic.SELF,
					Dialogue.Topic.SERVICE,
					Dialogue.Topic.DUNGEON, Dialogue.Topic.EVENTS))
			{
				assertNoWrongPronouns(TownConversation.topicLine(TownNpc.SKYE,
						topic, town, testa, null));
				assertNoWrongPronouns(TownConversation.deeperLine(TownNpc.SKYE,
						topic, town, testa));
			}
			for (Dialogue.Tone tone : Dialogue.Tone.values())
			{
				assertNoWrongPronouns(TownConversation.toneLine(TownNpc.SKYE,
						tone, town, testa));
			}
			// Everyone else talking about Skye uses they/them too.
			for (TownNpc npc : TownNpc.values())
			{
				if (npc != TownNpc.SKYE)
				{
					assertNoWrongPronouns(TownConversation.topicLine(npc,
							Dialogue.Topic.OTHERS, town, testa, TownNpc.SKYE));
				}
			}
		}
	}

	private void assertNoWrongPronouns(String line)
	{
		String lower = " " + line.toLowerCase() + " ";
		for (String wrong : List.of(" he ", " she ", " him ", " her ", " his ",
				" hers ", " himself ", " herself "))
		{
			assertFalse(lower.contains(wrong), wrong + "in: " + line);
		}
	}

	/** Scripted IO capturing output and context choices. */
	static class ScriptedIO implements GameIO
	{
		private final Queue<String> lines = new ArrayDeque<>();
		private final StringBuilder out = new StringBuilder();
		final List<List<GameIO.ContextChoice>> contextSeen = new ArrayList<>();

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

		@Override
		public void setContextChoices(List<GameIO.ContextChoice> choices)
		{
			contextSeen.add(choices);
		}

		String output()
		{
			return out.toString();
		}
	}

	@Test
	void skyeEntranceAccessMidRunDoesNotEndRun(@TempDir Path home)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
		Town town = new Town();
		Character testa = character("Testa");
		testa.inventory.setCoins(new Coins(0, 0, 0, 50, 0));
		Dungeon dungeon = Dungeon.generate(777L, 1);
		ScriptedIO io = new ScriptedIO(List.of(
				"buy lesser potion of healing",
				"quests",
				"talk to skye",
				"goodbye",
				"quit"));
		RPGGame.setIO(io);
		Exploration exploration = new Exploration(io, testa, dungeon);
		exploration.setTown(town);
		Exploration.Result result = exploration.run();
		assertEquals(Exploration.Result.QUIT_SAVED, result);
		String out = io.output();
		assertTrue(out.contains("Skye the Recovery Broker is here"), out);
		assertTrue(out.contains("You buy back the Lesser Potion of Healing"), out);
		assertTrue(out.contains("Quest journal"), out);
		assertTrue(town.skyeStock.isEmpty());
		// Context choices carried buyback + quest kinds at the entrance.
		boolean sawBuyback = io.contextSeen.stream().flatMap(List::stream)
				.anyMatch(choice -> choice.kind().equals("buyback"));
		boolean sawQuest = io.contextSeen.stream().flatMap(List::stream)
				.anyMatch(choice -> choice.kind().equals("quest"));
		assertTrue(sawBuyback, io.contextSeen.toString());
		assertTrue(sawQuest, io.contextSeen.toString());
		} finally
		{
			restoreHome(previousHome);
		}
	}

	private static void restoreHome(String previousHome)
	{
		if (previousHome == null)
		{
			System.clearProperty("rpg.home");
		} else
		{
			System.setProperty("rpg.home", previousHome);
		}
	}

	@Test
	void killingSkyePoolsStockTillAndGearAtGate(@TempDir Path home)
	{
		String previousHome = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
		Town town = new Town();
		town.skyeStock.clear();
		town.skyeStock.add("Longsword");
		town.skyeStockFrom = "Deadpan";
		int till = town.skyeTill.totalCopper();
		town.state(TownNpc.SKYE).currentHp = 1;
		Character testa = character("Testa");
		testa.health.max = 500;
		testa.health.current = 500;
		testa.level = 10;
		testa.stats.core.strength = 30;
		testa.stats.core.dexterity = 30;
		Item blade = Items.byName("Longsword+1").copy();
		testa.inventory.items.add(blade);
		testa.equipItem(blade, false);
		Dungeon dungeon = Dungeon.generate(777L, 1);
		List<String> inputs = new ArrayList<>();
		inputs.add("attack");
		for (int i = 0; i < 30; i++)
		{
			inputs.add("attack");
		}
		inputs.add("quit");
		ScriptedIO io = new ScriptedIO(inputs);
		RPGGame.setIO(io);
		Exploration exploration = new Exploration(io, testa, dungeon);
		exploration.setTown(town);
		exploration.run();
		assertFalse(town.alive(TownNpc.SKYE), io.output());
		assertTrue(town.skyeStock.isEmpty());
		Town.LootPool pool = town.lootPools.get("gate");
		assertNotNull(pool);
		assertTrue(pool.items.contains("Longsword"), pool.items.toString());
		assertTrue(pool.items.contains("Ledger of the Fallen"), pool.items.toString());
		assertTrue(pool.items.contains("Scimitar"), pool.items.toString());
		assertEquals(till, pool.coins.totalCopper());
		// No buyback service without Skye.
		String gone = town.buyFromSkye(testa, Items.byName("Longsword"));
		assertTrue(gone.contains("Skye is gone"), gone);
		assertFalse(town.skyeHere("gate"));
		} finally
		{
			restoreHome(previousHome);
		}
	}

	@Test
	void bankInterestExactMathCapAndPending()
	{
		// 2% rounded down, minimum 1 cp at 50 cp, cap 5 gp.
		assertEquals(0, Town.bankInterestFor(0));
		assertEquals(0, Town.bankInterestFor(49));
		assertEquals(1, Town.bankInterestFor(50));
		assertEquals(1, Town.bankInterestFor(99));
		assertEquals(2, Town.bankInterestFor(100));
		assertEquals(20, Town.bankInterestFor(1000)); // 10 gp -> 20 cp
		assertEquals(33, Town.bankInterestFor(1666)); // floor, not round
		assertEquals(500, Town.bankInterestFor(25000));
		assertEquals(500, Town.bankInterestFor(1000000));

		Town town = new Town();
		town.bankBalance = Coins.canonical(1000);
		// No account open: nothing.
		assertEquals(0, town.payBankInterest());
		assertEquals(1000, town.bankBalance.totalCopper());

		town.bankAccountOpen = true;
		assertEquals(20, town.payBankInterest());
		assertEquals(1020, town.bankBalance.totalCopper());
		// Exact canonical coins: 2 silver added to 1 platinum.
		assertEquals(1, town.bankBalance.get(Coins.PP));
		assertEquals(2, town.bankBalance.get(Coins.SP));
		assertEquals(20, town.pendingBankInterestCopper);

		// Pending notice survives save/load (no lost/double notice);
		// interest itself is already in the balance, so a resume
		// cannot re-pay this floor.
		Town loaded = Town.fromJson(town.toJson());
		assertEquals(1020, loaded.bankBalance.totalCopper());
		assertEquals(20, loaded.pendingBankInterestCopper);

		// Empty balance pays nothing even with an account.
		loaded.bankBalance = new Coins();
		assertEquals(0, loaded.payBankInterest());

		// Cap: a huge balance still gains exactly 5 gp canonical.
		loaded.bankBalance = Coins.canonical(100000);
		assertEquals(500, loaded.payBankInterest());
		assertEquals(100500, loaded.bankBalance.totalCopper());
	}

	@Test
	void canonicalNpcPronouns()
	{
		assertEquals("she/her", TownNpc.ROSE.pronouns());
		assertEquals("she/her", TownNpc.ALI.pronouns());
		assertEquals("she/her", TownNpc.MOUSEY.pronouns());
		assertEquals("she/her", TownNpc.ERIKA.pronouns());
		assertEquals("he/him", TownNpc.ELIOR.pronouns());
		assertEquals("he/him", TownNpc.LAMP.pronouns());
		assertEquals("they/them", TownNpc.SKYE.pronouns());
		assertEquals("her", TownNpc.ALI.possessivePronoun);
		assertEquals("herself", TownNpc.ALI.reflexivePronoun);
		assertEquals("himself", TownNpc.LAMP.reflexivePronoun);
		assertEquals("themselves", TownNpc.SKYE.reflexivePronoun);
		for (TownNpc npc : TownNpc.values())
		{
			assertTrue(npc.sheet(npc.maxHp, 0).contains("Pronouns: " + npc.pronouns()));
			assertEquals(npc.pronouns(), npc.toSheet().pronouns);
		}
		// Nobody talks about Ali with he/him anymore.
		Town town = new Town();
		Character testa = character("Testa");
		for (TownNpc npc : TownNpc.values())
		{
			for (int i = 0; i < 30; i++)
			{
				Rng.seed(i);
				String line = TownConversation.topicLine(npc, Dialogue.Topic.OTHERS,
						town, testa, TownNpc.ALI);
				if (line != null && line.contains("Ali"))
				{
					assertFalse(line.matches(".*\\b(he|him|his|himself)\\b.*"), line);
				}
			}
		}
	}

	@Test
	void genderOptionsAreFirstClass()
	{
		Character c = new Character();
		c.ChooseGender("1");
		assertEquals("Female", c.gender);
		c.ChooseGender("2");
		assertEquals("Male", c.gender);
		c.ChooseGender("3");
		assertEquals("Non-Binary", c.gender);
		c.ChooseGender("non-binary");
		assertEquals("Non-Binary", c.gender);
		c.ChooseGender("agender");
		assertEquals("agender", c.gender);
	}

	@Test
	void missingCatQuestLifecycle()
	{
		Town town = townWithPosting("mousey-cat");
		Character testa = character("Testa");
		Quests.Quest posting = null;
		for (Quests.Quest quest : town.questBoard)
		{
			if (quest.template.equals("mousey-cat"))
			{
				posting = quest;
			}
		}
		assertNotNull(posting);
		assertTrue(posting.title.startsWith("Lost: "), posting.title);
		assertFalse(posting.target.isEmpty());
		assertFalse(posting.catColor.isEmpty());
		String accepted = Quests.accept(town, testa, "mousey-cat");
		assertTrue(accepted.contains("Accepted"), accepted);
		Quests.Quest quest = Quests.catQuest(town, testa);
		assertNotNull(quest);
		assertFalse(quest.catTile.isEmpty());
		assertTrue(Quests.catHere(town, testa, quest.catTile));
		assertTrue(Quests.catLine(town, testa, quest.catTile).contains(quest.target));
		// Gentle hands: a strong roll coaxes, cat rides home purring.
		String coaxed = Quests.coaxCat(town, testa, quest.catTile, 20);
		assertTrue(coaxed.contains("purr"), coaxed);
		assertTrue(quest.complete());
		assertTrue(Quests.catLine(town, testa, "church").contains("purring"));
		int opinionBefore = town.opinion(TownNpc.MOUSEY);
		int coinsBefore = testa.inventory.coins().totalCopper();
		String done = Quests.turnIn(town, testa, quest, false);
		assertTrue(done.contains("church is whole again"), done);
		assertTrue(town.opinion(TownNpc.MOUSEY) > opinionBefore);
		assertTrue(testa.inventory.coins().totalCopper() > coinsBefore);
		// Death returns an unfinished cat quest to the board.
		Town town2 = townWithPosting("mousey-cat");
		Quests.accept(town2, testa, "mousey-cat");
		Quests.onDeath(town2, testa.name);
		assertEquals(0, town2.activeQuests.size());
		assertTrue(town2.questBoard.stream()
				.anyMatch(q -> q.template.equals("mousey-cat") && !q.catCarried));
		// Save/load keeps the cat's hiding place.
		Town town3 = townWithPosting("mousey-cat");
		Quests.accept(town3, testa, "mousey-cat");
		String tile = Quests.catQuest(town3, testa).catTile;
		Town loaded = Town.fromJson(town3.toJson());
		assertEquals(tile, Quests.catQuest(loaded, testa).catTile);
	}
	@Test
	void bankAccessIsPerCharacterBalancePersists()
	{
		Town town = new Town();
		Character first = character("First");
		first.bankAccess = true;
		town.bankAccountOpen = true;
		town.bankBalance = Coins.canonical(3000);
		// Interest accrues on the balance regardless of who holds access.
		assertEquals(60, town.payBankInterest());
		// A second character has no access until they pay, but the
		// balance (plus interest) is intact.
		Character second = character("Second");
		assertFalse(second.bankAccess);
		assertEquals(3060, town.bankBalance.totalCopper());
		// Deposit quest progress requires this character's access.
		Town boardTown = townWithPosting("elior-deposit");
		boardTown.bankAccountOpen = true;
		boardTown.bankBalance = Coins.canonical(5000);
		Quests.accept(boardTown, second, "elior-deposit");
		Quests.refreshProgress(boardTown, second);
		Quests.Quest deposit = boardTown.activeQuests.get(0);
		assertEquals(0, deposit.progress);
		second.bankAccess = true;
		Quests.refreshProgress(boardTown, second);
		assertTrue(deposit.progress > 0);
		// Access flag round-trips on the character save shape.
		assertTrue(second.copy().bankAccess);
	}
}
