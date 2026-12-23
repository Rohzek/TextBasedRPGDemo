package com.rohzek.rpg.game.town;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Coins;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.dungeon.Direction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.savegame.Load;
import com.rohzek.rpg.util.savegame.Save;

/**
 * Town overhaul: currency with electrum and no condensing, finite
 * persistent stock, bank vs inn fees, opinions, loot pools, and the
 * tile map.
 */
class TownTest
{
	private Character characterWith(Coins purse)
	{
		Rng.seed(11);
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass("Fighter");
		character.GenerateStats();
		character.setGod("Pelor");
		character.setAlignment("Lawful Good");
		character.inventory.setCoins(purse);
		return character;
	}

	// ------------------------------------------------------------------
	// Currency
	// ------------------------------------------------------------------

	@Test
	void denominationRatiosIncludingElectrum()
	{
		assertEquals(10, new Coins(0, 1, 0, 0, 0).totalCopper());
		assertEquals(50, new Coins(0, 0, 1, 0, 0).totalCopper());
		assertEquals(100, new Coins(0, 0, 0, 1, 0).totalCopper());
		assertEquals(1000, new Coins(0, 0, 0, 0, 1).totalCopper());
		// Erika's spec: 1 pp = 10 gp = 20 ep = 100 sp = 1000 cp.
		assertEquals(new Coins(0, 0, 0, 10, 0).totalCopper(),
				new Coins(0, 0, 0, 0, 1).totalCopper());
		assertEquals(new Coins(0, 0, 20, 0, 0).totalCopper(),
				new Coins(0, 0, 0, 0, 1).totalCopper());
		assertEquals(new Coins(0, 100, 0, 0, 0).totalCopper(),
				new Coins(0, 0, 0, 0, 1).totalCopper());
		assertEquals(new Coins(1000, 0, 0, 0, 0).totalCopper(),
				new Coins(0, 0, 0, 0, 1).totalCopper());
		// 1 gp = 2 ep, 1 ep = 5 sp.
		assertEquals(2, Coins.canonical(100).get(Coins.GP) == 1
				? 100 / Coins.VALUES[Coins.EP] : -1);
		assertEquals(50, 5 * Coins.VALUES[Coins.SP]);
	}

	@Test
	void coinWeightIsFiftyPerPound()
	{
		assertEquals(1.0, new Coins(50, 0, 0, 0, 0).weightPounds(), 0.001);
		assertEquals(1.0, new Coins(0, 0, 0, 0, 50).weightPounds(), 0.001);
		assertEquals(0.5, new Coins(10, 10, 5, 0, 0).weightPounds(), 0.001);
		Character character = characterWith(new Coins(100, 0, 0, 0, 0));
		assertTrue(character.inventory.totalWeightPounds() >= 2.0);
		assertTrue(Money.describePurse(character.inventory).contains("100 coins"));
	}

	@Test
	void paymentMakesChangeAndConservesValue()
	{
		// Pay 5 gp from a single platinum: change comes back as coins,
		// nothing condenses, total value across purse+till conserved.
		Coins purse = new Coins(0, 0, 0, 0, 1);
		Coins till = new Coins(100, 50, 10, 20, 0);
		int before = purse.totalCopper() + till.totalCopper();
		Coins.Transaction transaction = Coins.pay(purse, till, 500);
		assertNotNull(transaction);
		assertEquals(500, purse.totalCopper());
		assertEquals(before, purse.totalCopper() + till.totalCopper());
		assertEquals(1, transaction.handed.get(Coins.PP));
		assertEquals(500, transaction.change.totalCopper());

		// Exact payment spends smallest coins first and takes no change.
		Coins purse2 = new Coins(30, 5, 2, 3, 0);
		Coins till2 = new Coins();
		int before2 = purse2.totalCopper() + till2.totalCopper();
		Coins.Transaction exact = Coins.pay(purse2, till2, 137);
		assertNotNull(exact);
		assertTrue(exact.change.isEmpty());
		assertEquals(before2, purse2.totalCopper() + till2.totalCopper());
		// The 2 ep were NOT broken or condensed away.
		assertEquals(2, purse2.get(Coins.EP));
	}

	@Test
	void paymentRefusedWhenChangeImpossible()
	{
		// Purse has only a platinum, till is empty: no way to make
		// change for a 3 gp item, so nothing moves.
		Coins purse = new Coins(0, 0, 0, 0, 1);
		Coins till = new Coins();
		assertNull(Coins.pay(purse, till, 300));
		assertEquals(1, purse.get(Coins.PP));
		assertTrue(till.isEmpty());
		// Can't afford it at all.
		assertNull(Coins.pay(new Coins(0, 0, 0, 1, 0), new Coins(100, 0, 0, 0, 0), 101));
	}

	@Test
	void payoutConservesValueAndUsesRealCoins()
	{
		Coins till = new Coins(100, 50, 10, 20, 0);
		Coins purse = new Coins(7, 0, 0, 0, 0);
		int before = till.totalCopper() + purse.totalCopper();
		// Sell-back of a longsword: 750 cp.
		Coins.Transaction transaction = Coins.payout(till, purse, 750);
		assertNotNull(transaction);
		assertEquals(before, till.totalCopper() + purse.totalCopper());
		assertEquals(757, purse.totalCopper());
		// Till too poor: refused, nothing moves.
		Coins poorTill = new Coins(0, 0, 0, 1, 0);
		Coins purse2 = new Coins();
		assertNull(Coins.payout(poorTill, purse2, 500));
		assertEquals(100, poorTill.totalCopper());
		assertTrue(purse2.isEmpty());
	}

	@Test
	void lootCoinsAreNeverCondensed()
	{
		Character character = characterWith(new Coins(0, 0, 0, 5, 0));
		character.inventory.addCoins(new Coins(37, 4, 1, 0, 0));
		Coins purse = character.inventory.coins();
		assertEquals(37, purse.get(Coins.CP));
		assertEquals(4, purse.get(Coins.SP));
		assertEquals(1, purse.get(Coins.EP));
		assertEquals(5, purse.get(Coins.GP));
	}

	// ------------------------------------------------------------------
	// Rose: finite stock, buy/sell
	// ------------------------------------------------------------------

	@Test
	void buyDepletesFiniteStockAndSellRestocks()
	{
		Town town = new Town();
		Character character = characterWith(new Coins(0, 0, 0, 50, 0));
		Item breastplate = Items.byName("Leather Breastplate");
		assertEquals(1, town.stockQuantity("Leather Breastplate"));
		int tillBefore = town.roseTill.totalCopper();
		town.buyFromRose(character, breastplate);
		assertEquals(0, town.stockQuantity("Leather Breastplate"));
		assertFalse(town.stockNames().contains("Leather Breastplate"));
		assertEquals(1, character.inventory.items.size());
		// 8 gp moved purse -> till, exactly.
		assertEquals(tillBefore + 800, town.roseTill.totalCopper());
		assertEquals(4200, Money.totalCopper(character.inventory));
		// Sold out: buying again changes nothing.
		town.buyFromRose(character, breastplate);
		assertEquals(1, character.inventory.items.size());
		// Sell it back at half: stock returns, till pays real coins.
		town.sellToRose(character, character.inventory.items.get(0));
		assertEquals(1, town.stockQuantity("Leather Breastplate"));
		assertTrue(character.inventory.items.isEmpty());
		assertEquals(4600, Money.totalCopper(character.inventory));
	}

	@Test
	void stockNotationReadsAsAvailability()
	{
		Town town = new Town();
		Character character = characterWith(new Coins(0, 0, 0, 100, 0));
		// Fresh listing: current over most-ever-held.
		assertEquals("(10/10 in stock)", town.stockNotation("Lesser Potion of Healing"));
		assertEquals("(1/1 in stock)", town.aliStockNotation("Fire Bolt"));
		// Buying drops the numerator only.
		town.buyFromRose(character, Items.byName("Lesser Potion of Healing"));
		assertEquals("(9/10 in stock)", town.stockNotation("Lesser Potion of Healing"));
		// Depleted: sold out, denominator remembered, listing retained.
		town.buyFromRose(character, Items.byName("Leather Breastplate"));
		assertEquals("(0/1 in stock -- sold out)", town.stockNotation("Leather Breastplate"));
		assertTrue(town.stockListings().contains("Leather Breastplate"));
		// Sell-backs above the original peak raise the denominator,
		// so the fraction never exceeds 1: 1 breastplate in stock,
		// sell a second (looted) one -> (2/2 in stock).
		town.sellToRose(character, character.inventory.items.get(1));
		assertEquals("(1/1 in stock)", town.stockNotation("Leather Breastplate"));
		character.inventory.items.add(Items.byName("Leather Breastplate").copy());
		town.sellToRose(character,
				character.inventory.items.get(character.inventory.items.size() - 1));
		assertEquals("(2/2 in stock)", town.stockNotation("Leather Breastplate"));
		// Ali scrolls deplete the same way.
		town.aliStock.merge("Fire Bolt", -1, Integer::sum);
		assertEquals("(0/1 in stock -- sold out)", town.aliStockNotation("Fire Bolt"));
		// Peaks persist through save/load.
		Town reloaded = Town.fromJson(town.toJson());
		assertEquals("(2/2 in stock)", reloaded.stockNotation("Leather Breastplate"));
		assertEquals("(9/10 in stock)", reloaded.stockNotation("Lesser Potion of Healing"));
		// Pre-notation saves rebuild denominators from shipments.
		String oldJson = town.toJson().replaceAll("(?s),\s*\"rose_stock_max\": \\{.*?\\}", "")
				.replaceAll("(?s),\s*\"ali_stock_max\": \\{.*?\\}", "");
		Town migrated = Town.fromJson(oldJson);
		assertEquals("(9/10 in stock)", migrated.stockNotation("Lesser Potion of Healing"));
		assertEquals("(0/1 in stock -- sold out)", migrated.aliStockNotation("Fire Bolt"));
	}

	@Test
	void lampWandersPersistsAndDiesPermanently()
	{
		Rng.seed(42);
		Town town = new Town();
		assertTrue(town.alive(TownNpc.LAMP));
		assertTrue(town.lampHere(town.lampTileId));
		assertTrue(town.lampPresenceLine().contains("Lamp"));
		// Seeded random walk: he changes tile over repeated moves and
		// only ever lands on Lamp tiles (never dungeon/graveyard/shops).
		java.util.Set<String> visited = new java.util.HashSet<>();
		visited.add(town.lampTileId);
		for (int i = 0; i < 200; i++)
		{
			town.wanderLamp();
			visited.add(town.lampTileId);
			assertFalse(java.util.Set.of("graveyard", "bank", "shop", "spell-shop")
					.contains(town.lampTileId), town.lampTileId);
		}
		assertTrue(visited.size() >= 3, visited.toString());
		// Position, mood, coins, gifts, and opinion persist.
		town.lampTileId = "well";
		town.lampMood = 1;
		town.lampCoins.add(Coins.SP, 1);
		town.lampGifts = 3;
		town.adjustOpinion(TownNpc.LAMP, 15);
		Town reloaded = Town.fromJson(town.toJson());
		assertEquals("well", reloaded.lampTileId);
		assertEquals(1, reloaded.lampMood);
		assertEquals(3, reloaded.lampGifts);
		assertEquals(15, reloaded.opinion(TownNpc.LAMP));
		assertTrue(reloaded.lampPresenceLine().contains("asleep against the well"),
				reloaded.lampPresenceLine());
		// Sheet is real: Bard 2, bottle and lute in the gear list.
		String sheet = TownNpc.LAMP.sheet(TownNpc.LAMP.maxHp, 0);
		assertTrue(sheet.contains("level 2"), sheet);
		assertTrue(sheet.contains("Bard"), sheet);
		assertTrue(sheet.contains("Bottle of Cheap Wine"), sheet);
		assertTrue(TownNpc.LAMP.toSheet().gearIsClassLegal());
		// Death is permanent across save/load and he stops wandering.
		reloaded.state(TownNpc.LAMP).alive = false;
		Town afterDeath = Town.fromJson(reloaded.toJson());
		assertFalse(afterDeath.alive(TownNpc.LAMP));
		assertFalse(afterDeath.lampHere(afterDeath.lampTileId));
		String where = afterDeath.lampTileId;
		for (int i = 0; i < 50; i++)
		{
			assertFalse(afterDeath.wanderLamp());
		}
		assertEquals(where, afterDeath.lampTileId);
	}

	@Test
	void buyRefusedWhenBrokeOrTillCannotChange()
	{
		Town town = new Town();
		Character broke = characterWith(new Coins(0, 0, 0, 1, 0));
		town.buyFromRose(broke, Items.byName("Shortsword"));
		assertTrue(broke.inventory.items.isEmpty());
		assertEquals(100, Money.totalCopper(broke.inventory));
		// Only a platinum piece and an emptied till: no change possible.
		town.roseTill.clear();
		Character rich = characterWith(new Coins(0, 0, 0, 0, 1));
		town.buyFromRose(rich, Items.byName("Dagger"));
		assertTrue(rich.inventory.items.isEmpty());
		assertEquals(1, rich.inventory.platinum);
	}

	// ------------------------------------------------------------------
	// Persistence across death
	// ------------------------------------------------------------------

	@Test
	void townPersistsAcrossCharacterDeath(@TempDir Path home) throws Exception
	{
		Path file = home.resolve("town.json");
		Town town = new Town();
		Character first = characterWith(new Coins(0, 0, 0, 50, 0));
		town.buyFromRose(first, Items.byName("Leather Breastplate"));
		town.bankAccountOpen = true;
		town.bankBalance.addAll(new Coins(5, 5, 2, 10, 0));
		town.innStorage.add("Longsword");
		town.adjustOpinion(TownNpc.ROSE, -25);
		town.noteCharacterSeen("Testa");
		town.noteDeath("Testa");
		town.save(file);
		assertTrue(Files.exists(file));

		// A brand-new character, after the death, sees the same town.
		Town reloaded = Town.load(file);
		assertEquals(0, reloaded.stockQuantity("Leather Breastplate"));
		assertTrue(reloaded.bankAccountOpen);
		assertEquals(new Coins(5, 5, 2, 10, 0).totalCopper(),
				reloaded.bankBalance.totalCopper());
		assertEquals(List.of("Longsword"), reloaded.innStorage);
		assertEquals(-25, reloaded.opinion(TownNpc.ROSE));
		assertEquals(1, reloaded.deaths);
		assertEquals("Testa", reloaded.lastDeathName);
		// JSON round-trip is stable.
		assertEquals(reloaded.toJson(), Town.fromJson(reloaded.toJson()).toJson());
	}

	@Test
	void corruptTownFileIsBackedUpNotWiped(@TempDir Path home) throws Exception
	{
		Path file = home.resolve("town.json");
		Files.writeString(file, "this is not json");
		Town town = Town.load(file);
		assertNotNull(town);
		assertTrue(Files.exists(home.resolve("town.json.corrupt")));
		assertEquals("this is not json",
				Files.readString(home.resolve("town.json.corrupt")));
	}

	// ------------------------------------------------------------------
	// Bank vs inn fees, opinion markup
	// ------------------------------------------------------------------

	@Test
	void bankFeeOnceInnFeePerCharacter()
	{
		// Bank: one-time flag on the town. Inn: flag on the character.
		Town town = new Town();
		assertFalse(town.bankAccountOpen);
		Character first = characterWith(new Coins(0, 0, 0, 20, 0));
		assertFalse(first.innRoomAccess);
		first.innRoomAccess = true;
		Character second = characterWith(new Coins(0, 0, 0, 20, 0));
		assertFalse(second.innRoomAccess, "future characters pay for the inn again");
		// Inn access persists on the .char; old saves default to false.
		Character loaded = Load.fromJson(Save.toJson(first));
		assertNotNull(loaded);
		assertTrue(loaded.innRoomAccess);
		String oldJson = Save.toJson(first).replaceAll(",\\s*\"inn_room_access\": true", "");
		Character oldLoaded = Load.fromJson(oldJson);
		assertNotNull(oldLoaded);
		assertFalse(oldLoaded.innRoomAccess);
		assertEquals(500, Town.BANK_ACCOUNT_FEE_COPPER);
		assertEquals(200, Town.INN_ROOM_FEE_COPPER);
	}

	@Test
	void opinionDrivesMarkupTiers()
	{
		Town town = new Town();
		Item longsword = Items.byName("Longsword");
		assertEquals(1500, town.buyPriceCopper(longsword));
		assertEquals(750, town.sellPriceCopper(longsword));
		town.adjustOpinion(TownNpc.ROSE, -10);
		assertEquals(1650, town.buyPriceCopper(longsword));
		assertEquals(675, town.sellPriceCopper(longsword));
		town.adjustOpinion(TownNpc.ROSE, -30);
		assertEquals(1875, town.buyPriceCopper(longsword));
		town.adjustOpinion(TownNpc.ROSE, -60);
		assertEquals(2250, town.buyPriceCopper(longsword));
		assertEquals(375, town.sellPriceCopper(longsword));
		// Fees scale too.
		assertEquals(750, town.feeCopper(TownNpc.ROSE, 500));
		Town friendly = new Town();
		friendly.adjustOpinion(TownNpc.ROSE, 25);
		assertEquals(1425, friendly.buyPriceCopper(longsword));
		assertEquals("furious with you", Town.opinionLabel(-60));
		assertEquals("neutral", Town.opinionLabel(0));
	}

	// ------------------------------------------------------------------
	// Loot pools and NPC death permanence
	// ------------------------------------------------------------------

	@Test
	void lootPoolPersistsAndPartialTakingLeavesRest(@TempDir Path home)
	{
		Path file = home.resolve("town.json");
		Town town = new Town();
		// Simulate killNpc's pool deposit for Rose.
		Town.LootPool pool = town.lootPool(TownMap.SHOP.id);
		pool.items.add("Shortsword");
		pool.items.add("Lesser Potion of Healing");
		pool.coins.addAll(new Coins(40, 10, 2, 5, 0));
		town.state(TownNpc.ROSE).alive = false;
		town.save(file);

		Town reloaded = Town.load(file);
		assertFalse(reloaded.alive(TownNpc.ROSE));
		Town.LootPool reloadedPool = reloaded.lootPools.get(TownMap.SHOP.id);
		assertNotNull(reloadedPool);
		assertEquals(2, reloadedPool.items.size());
		assertEquals(new Coins(40, 10, 2, 5, 0).totalCopper(),
				reloadedPool.coins.totalCopper());
		// Take one item; the rest stays after another save/reload.
		reloadedPool.items.remove("Shortsword");
		reloaded.save(file);
		Town again = Town.load(file);
		assertEquals(List.of("Lesser Potion of Healing"),
				again.lootPools.get(TownMap.SHOP.id).items);
		assertFalse(again.lootPools.get(TownMap.SHOP.id).coins.isEmpty());
		// Dead NPC tile description reads abandoned.
		assertTrue(TownMap.SHOP.describe(again).contains("empty"));
	}

	@Test
	void npcSheetsAreReal()
	{
		for (TownNpc npc : TownNpc.values())
		{
			String sheet = npc.sheet(npc.maxHp, 0);
			assertTrue(sheet.contains(npc.name), sheet);
			assertTrue(sheet.contains(npc.race), sheet);
			assertTrue(sheet.contains(npc.characterClass), sheet);
			assertTrue(sheet.contains(npc.weaponName), sheet);
			// Exactly one weapon in combat, fixed loot.
			assertEquals(1, npc.toEnemy(npc.maxHp).actions.size());
			assertTrue(npc.toEnemy(npc.maxHp).fixedLoot);
		}
		assertEquals("Rose", TownNpc.ROSE.name);
		assertEquals("Elior", TownNpc.ELIOR.name);
		assertEquals("Erika", TownNpc.ERIKA.name);
	}

	// ------------------------------------------------------------------
	// Town map
	// ------------------------------------------------------------------

	@Test
	void townMapIsConnectedWithSeparateNpcTiles()
	{
		assertTrue(TownMap.TILES.size() >= 9 && TownMap.TILES.size() <= 15);
		assertTrue(TownMap.allReachable());
		TownMap.Tile shop = TownMap.tileForNpc(TownNpc.ROSE);
		TownMap.Tile bank = TownMap.tileForNpc(TownNpc.ELIOR);
		TownMap.Tile inn = TownMap.tileForNpc(TownNpc.ERIKA);
		assertNotNull(shop);
		assertNotNull(bank);
		assertNotNull(inn);
		// Distinct and none adjacent to another.
		for (TownMap.Tile a : List.of(shop, bank, inn))
		{
			for (TownMap.Tile b : List.of(shop, bank, inn))
			{
				if (a != b)
				{
					assertFalse(TownMap.exits(a).containsValue(b),
							a.name + " adjacent to " + b.name);
				}
			}
		}
		// Dungeon entrance is the gate; movement is reversible.
		assertTrue(TownMap.GATE.dungeonEntrance);
		TownMap.Tile north = TownMap.exits(TownMap.GATE).get(Direction.NORTH);
		assertEquals(TownMap.SOUTH_STREET, north);
		assertEquals(TownMap.GATE, TownMap.exits(north).get(Direction.SOUTH));
		// Every tile has entry + look descriptions.
		Town town = new Town();
		for (TownMap.Tile tile : TownMap.TILES)
		{
			assertFalse(tile.describe(town).isBlank(), tile.name);
			assertFalse(tile.describeLook(town).isBlank(), tile.name);
			assertFalse(TownMap.exits(tile).isEmpty(), tile.name);
		}
	}

	@Test
	void oldSaveMigratesElectrumAndTownTile()
	{
		Character character = characterWith(new Coins(3, 2, 4, 5, 1));
		character.townTile = "square";
		Character loaded = Load.fromJson(Save.toJson(character));
		assertNotNull(loaded);
		assertEquals(4, loaded.inventory.electrum);
		assertEquals("square", loaded.townTile);
		// Strip the new fields: an old save loads with defaults.
		String oldJson = Save.toJson(character)
				.replaceAll(",\\s*\"electrum\": 4", "")
				.replaceAll(",\\s*\"town_tile\": \"square\"", "");
		Character oldLoaded = Load.fromJson(oldJson);
		assertNotNull(oldLoaded);
		assertEquals(0, oldLoaded.inventory.electrum);
		assertEquals("gate", oldLoaded.townTile);
		assertEquals(5, oldLoaded.inventory.gold);
	}

	@Test
	void saveStorageClearsAreScoped(@TempDir Path home) throws Exception
	{
		String previous = System.getProperty("rpg.home");
		System.setProperty("rpg.home", home.toString());
		try
		{
			java.nio.file.Files.createDirectories(home.resolve("characters"));
			java.nio.file.Files.writeString(home.resolve("characters/Alice.char"), "{}");
			java.nio.file.Files.writeString(home.resolve("characters/Alice.run"), "{}");
			java.nio.file.Files.writeString(home.resolve("characters/Bob.char"), "{}");
			java.nio.file.Files.writeString(home.resolve("characters/Bob.run"), "{}");
			java.nio.file.Files.writeString(home.resolve("town.json"), "{}");
			// Decoys that must survive everything.
			java.nio.file.Files.writeString(home.resolve("characters/keep.txt"), "keep");
			java.nio.file.Files.writeString(home.resolve("settings.json"), "keep");

			com.rohzek.rpg.util.savegame.SaveStorage storage =
					com.rohzek.rpg.util.savegame.SaveStorage.files();
			assertEquals(java.util.List.of("Alice", "Bob"), storage.characterNames());
			assertEquals(java.util.List.of("Alice", "Bob"), storage.charactersWithRuns());

			// Clear one run: character stays, other run stays.
			assertTrue(storage.clearRun("Alice"));
			assertTrue(storage.characterExists("Alice"));
			assertFalse(storage.runExists("Alice"));
			assertTrue(storage.runExists("Bob"));

			// Delete a character: char + run go, town and decoys stay.
			assertTrue(storage.deleteCharacter("Bob"));
			assertFalse(storage.characterExists("Bob"));
			assertFalse(storage.runExists("Bob"));
			assertTrue(storage.townExists());

			// Reset town: only town.json goes.
			assertTrue(storage.resetTown());
			assertFalse(storage.townExists());
			assertTrue(storage.characterExists("Alice"));
			assertTrue(java.nio.file.Files.exists(home.resolve("characters/keep.txt")));
			assertTrue(java.nio.file.Files.exists(home.resolve("settings.json")));

			// Crafted names cannot escape the characters folder.
			assertFalse(storage.deleteCharacter("../settings"));
			assertTrue(java.nio.file.Files.exists(home.resolve("settings.json")));
		} finally
		{
			if (previous == null)
			{
				System.clearProperty("rpg.home");
			} else
			{
				System.setProperty("rpg.home", previous);
			}
		}
	}
}
