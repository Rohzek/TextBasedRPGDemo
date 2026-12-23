package com.rohzek.rpg.game.town;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayDeque;
import java.util.List;
import java.util.Queue;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.Combat;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.classes.Proficiencies;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;

/**
 * Geared town NPCs (Erika the Paladin), 5e class proficiencies for
 * players, fallen paladins, and town-save migration from the
 * 0.2.0-alpha format.
 */
class TownNpcGearTest
{
	private Character character(String className)
	{
		Character character = new Character();
		character.ChooseGender("female");
		character.ChooseName("Testa");
		character.ChooseRace("Human");
		character.ChooseClass(className);
		character.GenerateStats();
		character.grantStartingLoadout();
		return character;
	}

	// ------------------------------------------------------------------
	// NPC gear and derived stats
	// ------------------------------------------------------------------

	@Test
	void erikaIsALawfulGoodPaladinWithGear()
	{
		assertEquals("Paladin", TownNpc.ERIKA.characterClass);
		assertEquals("Lawful Good", TownNpc.ERIKA.alignment());
		assertTrue(TownNpc.ERIKA.gearNames().contains("Holy Symbol"));
		assertTrue(TownNpc.ERIKA.gearNames().contains("Longsword+1"));
		assertNotNull(TownNpc.ERIKA.shield());
		String sheet = TownNpc.ERIKA.sheet(TownNpc.ERIKA.maxHp, 0);
		assertTrue(sheet.contains("Paladin"), sheet);
		assertTrue(sheet.contains("Lawful Good"), sheet);
		assertTrue(sheet.contains("Holy Symbol"), sheet);
		assertTrue(sheet.contains("Divine Smite"), sheet);
		assertTrue(sheet.contains("Lay on Hands"), sheet);
	}

	@Test
	void roseHasNoShield()
	{
		// Rogues don't use shields: Dex + studded leather only.
		assertEquals(null, TownNpc.ROSE.shieldName);
		assertEquals(null, TownNpc.ROSE.shield());
		assertTrue(!TownNpc.ROSE.sheet(TownNpc.ROSE.maxHp, 0).contains("no shield"));
		assertNotNull(TownNpc.ELIOR.shield());
	}

	@Test
	void sheetsAndProficienciesDescribeWhatIsThere()
	{
		// Positive-only descriptors: gear lists and proficiency lines say
		// what a character has/trains with, never what they lack.
		for (TownNpc npc : TownNpc.values())
		{
			String sheet = npc.sheet(npc.maxHp, 0);
			assertFalse(sheet.contains("no shield"), sheet);
			assertFalse(sheet.contains("don't use"), sheet);
		}
		for (String cls : new String[] { "Barbarian", "Bard", "Cleric", "Druid",
				"Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer",
				"Warlock", "Wizard" })
		{
			String line = Proficiencies.describe(cls);
			assertFalse(line.contains("no shield"), line);
			assertFalse(line.contains("no armor"), line);
		}
	}

	@Test
	void npcStatsDeriveFromGearStatsAndLevel()
	{
		// AC 18 across the board by construction (see docs/BALANCE.md):
		// Rose 10+3 Dex+3 studded chest+2 other pieces, no shield.
		// Elior 10+0+5 iron chest+1 greaves+2 heater.
		// Erika 10+0+5 iron chest+1 greaves+2 kite.
		for (TownNpc npc : TownNpc.values())
		{
			if (npc.ordinal() < 3)
			{
				assertEquals(18, npc.ac(), npc.name);
			}
			Enemy enemy = npc.toEnemy(npc.maxHp);
			assertEquals(npc.ac(), enemy.ac);
			assertEquals(npc.attackBonus(), enemy.attackBonus);
			assertEquals(npc.abilityMod(), enemy.damageBonus);
			assertEquals(1, enemy.actions.size(), "one weapon each");
			// Every gear name resolves in the catalog (loot pool safe).
			for (String gear : npc.gearNames())
			{
				assertNotNull(Items.byName(gear), npc.name + " gear " + gear);
			}
			if (npc == TownNpc.LAMP)
			{
				// Lamp is the exception: modest worn gear, shameful reward.
				assertTrue(npc.gearValueGold() < 40, "Lamp gear " + npc.gearValueGold());
				assertEquals(2, npc.level);
				assertEquals("Bard", npc.characterClass);
			} else
			{
				// Major reward: gear alone is worth more than a starting purse.
				assertTrue(npc.gearValueGold() >= 40, npc.name + " gear " + npc.gearValueGold());
			}
		}
		assertEquals(5, TownNpc.ROSE.attackBonus()); // prof 2 + Dex 3
		assertEquals(6, TownNpc.ELIOR.attackBonus()); // prof 3 + Str 3
		assertEquals(5, TownNpc.ERIKA.attackBonus()); // prof 2 + Str 3
	}

	@Test
	void paladinAbilitiesTriggerInCombat()
	{
		// Tanky target dummy so the fight lasts; Erika starts at half
		// HP so lay on hands fires, then smite on her first landed hit.
		Character target = character("Fighter");
		target.health.max = 500;
		target.health.current = 500;
		target.stats.core.dexterity = 1; // AC 5: she will hit
		target.recalculateAC();
		Enemy erika = TownNpc.ERIKA.toEnemy(TownNpc.ERIKA.maxHp / 2);
		ScriptedIO io = new ScriptedIO(List.of("attack", "attack", "attack", "attack",
				"attack", "attack", "attack", "attack", "run"));
		RPGGame.setIO(io);
		Rng.seed(7);
		Combat.Outcome outcome = new Combat(io, target).Encounter(erika);
		String out = io.output();
		assertTrue(out.contains("Lay on hands"), out);
		assertTrue(out.contains("Divine smite"), out);
		assertTrue(erika.layOnHandsUsed);
		assertEquals(3, erika.smitesLeft); // 4 at level 5, one spent
		assertEquals(15, erika.layOnHandsPool); // 25 pool, 10 spent
		assertTrue(outcome == Combat.Outcome.FLED || outcome == Combat.Outcome.VICTORY
				|| outcome == Combat.Outcome.DEFEAT, String.valueOf(outcome));
	}

	@Test
	void roseSneakAttackTriggersOnce()
	{
		Character target = character("Fighter");
		target.health.max = 500;
		target.health.current = 500;
		target.stats.core.dexterity = 1;
		target.recalculateAC();
		Enemy rose = TownNpc.ROSE.toEnemy(TownNpc.ROSE.maxHp);
		ScriptedIO io = new ScriptedIO(List.of("attack", "attack", "attack", "attack",
				"attack", "attack", "run"));
		RPGGame.setIO(io);
		Rng.seed(11);
		new Combat(io, target).Encounter(rose);
		String out = io.output();
		assertTrue(out.contains("Sneak attack"), out);
		assertEquals(1, out.split("Sneak attack").length - 1, out);
		assertEquals(null, rose.sneakAttackDice);
	}

	// ------------------------------------------------------------------
	// Town save migration (0.2.0-alpha / v1 fixture)
	// ------------------------------------------------------------------

	@Test
	void versionOneTownSaveMigratesWithoutReset()
	{
		String v1 = """
				{
				  "version": 1,
				  "rose_stock": {"Dagger": 1, "Lesser Potion of Healing": 7},
				  "rose_till": {"copper": 10, "silver": 5, "electrum": 1, "gold": 3, "platinum": 0},
				  "shipments_delivered": 2,
				  "bank_account_open": true,
				  "bank_balance": {"copper": 0, "silver": 0, "electrum": 0, "gold": 12, "platinum": 0},
				  "bank_reserve": {"copper": 100, "silver": 50, "electrum": 10, "gold": 10, "platinum": 1},
				  "inn_storage": ["Longsword"],
				  "inn_till": {"copper": 5, "silver": 2, "electrum": 0, "gold": 1, "platinum": 0},
				  "npcs": {
				    "Rose": {"alive": false, "opinion": -80, "current_hp": 0},
				    "Elior": {"alive": true, "opinion": -25, "current_hp": 40},
				    "Erika": {"alive": true, "opinion": 15, "current_hp": 60}
				  },
				  "loot_pools": {
				    "shop": {"items": ["Shortsword"], "coins": {"copper": 3, "silver": 0, "electrum": 0, "gold": 1, "platinum": 0}}
				  },
				  "characters_seen": ["Olda"],
				  "last_character": "Olda",
				  "last_death": "Olda",
				  "deaths": 1,
				  "town_bosses_beaten": 1
				}
				""";
		Town town = Town.fromJson(v1);
		// Nothing reset: stock, bank, storage, opinions, deaths, pools.
		assertEquals(1, town.stockQuantity("Dagger"));
		assertEquals(7, town.stockQuantity("Lesser Potion of Healing"));
		assertTrue(town.bankAccountOpen);
		assertEquals(1200, town.bankBalance.totalCopper());
		assertEquals(List.of("Longsword"), town.innStorage);
		assertEquals(-25, town.opinion(TownNpc.ELIOR));
		assertEquals(15, town.opinion(TownNpc.ERIKA));
		assertEquals(1, town.deaths);
		assertEquals(List.of("Shortsword"), town.lootPools.get("shop").items);
		// Dead stays dead; living pick up the new sheet, HP clamped.
		assertFalse(town.alive(TownNpc.ROSE));
		assertTrue(town.alive(TownNpc.ERIKA));
		assertEquals(TownNpc.ERIKA.maxHp, town.state(TownNpc.ERIKA).currentHp);
		assertEquals(40, town.state(TownNpc.ELIOR).currentHp);
		assertEquals("Paladin", TownNpc.ERIKA.characterClass);
		// Round-trips as v5 (quests + Skye).
		assertTrue(town.toJson().contains("\"version\": 5"), town.toJson());
		assertTrue(town.toJson().contains("\"dialogue_visits\": 0"), town.toJson());
	}

	// ------------------------------------------------------------------
	// 5e class proficiencies (players)
	// ------------------------------------------------------------------

	@Test
	void proficiencyMatrixSpotChecks()
	{
		// Rogue: light armor + longsword/shortsword, no shield, no iron.
		assertTrue(Proficiencies.canEquip("Rogue", Items.byName("Studded Leather Breastplate")));
		assertTrue(Proficiencies.canEquip("Rogue", Items.LONGSWORD));
		assertFalse(Proficiencies.canEquip("Rogue", Items.WOODEN_BUCKLER));
		assertFalse(Proficiencies.canEquip("Rogue", Items.byName("Iron Breastplate")));
		assertFalse(Proficiencies.canEquip("Rogue", Items.byName("Greatsword")));
		// Barbarian: light/medium + shield + martial; iron is heavy, refused.
		assertTrue(Proficiencies.canEquip("Barbarian", Items.IRON_KITE));
		assertTrue(Proficiencies.canEquip("Barbarian", Items.byName("Greatsword")));
		assertFalse(Proficiencies.canEquip("Barbarian", Items.byName("Iron Breastplate")));
		// Fighter/Paladin: everything.
		for (String cls : List.of("Fighter", "Paladin"))
		{
			assertTrue(Proficiencies.canEquip(cls, Items.byName("Iron Breastplate")), cls);
			assertTrue(Proficiencies.canEquip(cls, Items.IRON_GREATSHIELD), cls);
			assertTrue(Proficiencies.canEquip(cls, Items.byName("Greatsword+3")), cls);
		}
		// Monk: no armor/shield, simple + shortsword only.
		assertFalse(Proficiencies.canEquip("Monk", Items.LEATHER_BREASTPLATE));
		assertFalse(Proficiencies.canEquip("Monk", Items.WOODEN_BUCKLER));
		assertTrue(Proficiencies.canEquip("Monk", Items.SHORTSWORD));
		assertTrue(Proficiencies.canEquip("Monk", Items.byName("Quarterstaff")));
		assertFalse(Proficiencies.canEquip("Monk", Items.LONGSWORD));
		// Starting dagger is legal for everyone.
		for (String cls : List.of("Barbarian", "Fighter", "Monk", "Paladin", "Rogue"))
		{
			assertTrue(Proficiencies.canEquip(cls, Items.DAGGER), cls);
		}
	}

	@Test
	void rogueShieldEquipRefusedWithReason()
	{
		Character rogue = character("Rogue");
		rogue.inventory.items.add(Items.WOODEN_BUCKLER.copy());
		String message = rogue.equipItem(rogue.inventory.items.get(0), true);
		assertTrue(message.contains("both hands free"), message);
		// Nothing changed: shield still in pack, off hand empty.
		assertEquals(1, rogue.inventory.items.size());
		assertTrue(rogue.inventory.off_hand.name.isEmpty());
	}

	@Test
	void monkUnarmoredDefense()
	{
		Character monk = character("Monk");
		monk.stats.core.dexterity = 16; // +3
		monk.stats.core.wisdom = 14; // +2
		assertEquals(15, monk.recalculateAC());
		// Armor is refused, so the bonus can't be stacked away.
		monk.inventory.items.add(Items.LEATHER_BREASTPLATE.copy());
		String message = monk.equipItem(monk.inventory.items.get(0), false);
		assertTrue(message.contains("training is your armor"), message);
		assertEquals(15, monk.recalculateAC());
	}

	@Test
	void illegalEquippedGearUnequipsOnMigration()
	{
		Character rogue = character("Rogue");
		// Simulate a pre-restriction save: shield + iron equipped.
		rogue.inventory.off_hand = Items.IRON_KITE.copy();
		rogue.inventory.armor.add((com.rohzek.rpg.game.items.Armor) Items
				.byName("Iron Breastplate").copy());
		List<String> notices = rogue.unequipIllegalGear();
		assertEquals(2, notices.size(), notices.toString());
		assertTrue(rogue.inventory.off_hand.name.isEmpty());
		assertTrue(rogue.inventory.armor.isEmpty());
		// Items are in the pack, never deleted.
		assertTrue(rogue.inventory.items.stream()
				.anyMatch(item -> item.name.equals("Iron Kite Shield")));
		assertTrue(rogue.inventory.items.stream()
				.anyMatch(item -> item.name.equals("Iron Breastplate")));
	}

	@Test
	void roseWarnsWhenBuyingUnusableGear()
	{
		Town town = new Town();
		Character rogue = character("Rogue");
		rogue.inventory.gold = 100;
		String message = town.buyFromRose(rogue, Items.WOODEN_BUCKLER);
		assertTrue(message.contains("can't actually use that"), message);
		// Buying itself is unrestricted: the buckler is in the pack.
		assertTrue(rogue.inventory.items.stream()
				.anyMatch(item -> item.name.equals("Wooden Buckler")));
		// A fighter buying the same gets no warning.
		Town town2 = new Town();
		Character fighter = character("Fighter");
		fighter.inventory.gold = 100;
		assertFalse(town2.buyFromRose(fighter, Items.WOODEN_BUCKLER)
				.contains("can't actually use"));
	}

	// ------------------------------------------------------------------
	// Fallen paladins (house rule)
	// ------------------------------------------------------------------

	@Test
	void fallenPaladinDerivation()
	{
		for (String alignment : List.of("Lawful Good", "Lawful Neutral"))
		{
			Character paladin = character("Paladin");
			paladin.setAlignment(alignment);
			assertFalse(paladin.isFallenPaladin(), alignment);
			assertEquals("Paladin", paladin.classTitle());
		}
		for (String alignment : List.of("Lawful Evil", "Neutral Good", "Neutral",
				"Neutral Evil", "Chaotic Good", "Chaotic Neutral", "Chaotic Evil"))
		{
			Character paladin = character("Paladin");
			paladin.setAlignment(alignment);
			assertTrue(paladin.isFallenPaladin(), alignment);
			assertEquals("Fallen Paladin (Oathbreaker)", paladin.classTitle());
			assertTrue(paladin.toString().contains("Fallen Paladin"), paladin.toString());
		}
		// Other classes are never fallen, whatever the alignment.
		Character barbarian = character("Barbarian");
		barbarian.setAlignment("Lawful Good");
		assertFalse(barbarian.isFallenPaladin());
		Character fighter = character("Fighter");
		fighter.setAlignment("Chaotic Evil");
		assertFalse(fighter.isFallenPaladin());
	}

	// ------------------------------------------------------------------
	// Balance simulation (loose bounds; docs/BALANCE.md has the table)
	// ------------------------------------------------------------------

	@Test
	void npcFightBalanceTargets()
	{
		// Profiles: L1 modest purchases; L4/L5 good gear + potions.
		double[] l1 = winRates(11, 15, 2, "1d6", 1, 2, "1d4+1");
		double[] l4 = winRates(27, 18, 4, "1d8+1", 2, 3, "2d4+2");
		double[] l5 = winRates(33, 19, 5, "1d8+1", 3, 3, "2d4+2");
		for (int i = 0; i < 3; i++)
		{
			assertTrue(l1[i] < 0.05, TownNpc.values()[i].name + " vs L1: " + l1[i]);
			assertTrue(l4[i] > 0.02 && l4[i] < 0.60,
					TownNpc.values()[i].name + " vs L4: " + l4[i]);
			assertTrue(l5[i] > 0.15 && l5[i] < 0.90,
					TownNpc.values()[i].name + " vs L5: " + l5[i]);
		}
	}

	/** Simulated win rate vs Rose/Elior/Erika, mirroring Combat math. */
	private double[] winRates(int hp, int ac, int attack, String weaponDice, int damageMod,
			int potions, String potionDice)
	{
		double[] rates = new double[3];
		for (TownNpc npc : java.util.Arrays.copyOf(TownNpc.values(), 3))
		{
			Rng.seed(4242 + npc.ordinal());
			int trials = 4000;
			int wins = 0;
			for (int trial = 0; trial < trials; trial++)
			{
				int playerHp = hp;
				int npcHp = npc.maxHp;
				int potionsLeft = potions;
				boolean sneakLeft = npc == TownNpc.ROSE;
				int smitesLeft = npc == TownNpc.ERIKA ? 1 : 0;
				boolean layOnHandsLeft = npc == TownNpc.ERIKA;
				boolean secondWindLeft = npc == TownNpc.ELIOR;
				boolean playerTurn = Rng.nextInt(2) == 0;
				for (int round = 0; round < 100 && playerHp > 0 && npcHp > 0; round++)
				{
					if (playerTurn)
					{
						if (potionsLeft > 0 && playerHp <= hp * 0.35)
						{
							potionsLeft--;
							playerHp = Math.min(hp, playerHp + Rng.roll(potionDice));
						} else if (Rng.roll("d20") + attack >= npc.ac())
						{
							npcHp -= Math.max(1, Rng.roll(weaponDice) + damageMod);
						}
					} else if (secondWindLeft && npcHp * 2 <= npc.maxHp)
				{
					secondWindLeft = false;
					npcHp = Math.min(npc.maxHp, npcHp + Rng.roll("1d10+6"));
				} else if (layOnHandsLeft && npcHp * 2 <= npc.maxHp)
					{
						layOnHandsLeft = false;
						npcHp = Math.min(npc.maxHp, npcHp + 10);
					} else if (Rng.roll("d20") + npc.attackBonus() >= ac)
					{
						int damage = Math.max(1,
								Rng.roll(npc.weapon().damage) + npc.abilityMod());
						if (sneakLeft)
						{
							sneakLeft = false;
							damage += Rng.roll("3d6"); // Rose level 5 sneak
						}
						if (smitesLeft > 0)
						{
							smitesLeft--;
							damage += Rng.roll("2d8");
						}
						playerHp -= damage;
					}
					playerTurn = !playerTurn;
				}
				if (npcHp <= 0 && playerHp > 0)
				{
					wins++;
				}
			}
			rates[npc.ordinal()] = (double) wins / trials;
		}
		return rates;
	}

	/** Line-fed GameIO for scripted combat; non-interactive. */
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
