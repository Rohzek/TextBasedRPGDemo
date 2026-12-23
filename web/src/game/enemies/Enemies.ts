import { Inventory } from "../character/Inventory.js";
import { Alignments } from "../character/alignment/Alignments.js";
import { Enemy } from "./Enemy.js";
import { EActions } from "./actions/EActions.js";

/**
 * The dungeon roster, tiered by debut floor (0.5.0). Authored stats
 * are the enemy's stats ON its debut floor (minFloor); EnemyFactory
 * scales by depth past debut. Floor 1 is exactly the pre-0.5.0
 * roster and pool -- kobold/goblin with a rare hobgoblin -- so early
 * balance and seeded floor-1 dungeons do not move.
 *
 * Stats start from the D&D 5e creature and are tuned DOWN where 5e
 * assumes a party: this is one character, ~1d8+mod damage a round,
 * potions as the difficulty knob. Tuned values (HP dice, damage
 * dice) are called out in docs/BALANCE.md with simulations.
 * Every enemy carries exactly ONE weapon/action per instance,
 * picked at spawn from the roster actions below.
 */
export class Enemies
{
	// -- Floor 1 (unchanged) --------------------------------------
	static readonly KOBOLD = new Enemy("Kobold", Enemy.EnemyType.KOBOLD,
		Alignments.LAWFUL_EVIL, "2d6-2", 12, 25, [7, 15, 9, 8, 7, 8], 30, new Inventory(),
		[EActions.DAGGER, EActions.SLING]);
	static readonly GOBLIN = new Enemy("Goblin", Enemy.EnemyType.GOBLINOID,
		Alignments.NEUTRAL_EVIL, "2d6", 15, 50, [8, 14, 10, 10, 8, 8], 30, new Inventory(),
		[EActions.SCIMITAR, EActions.SHORT_BOW]);
	static readonly HOBGOBLIN = new Enemy("Hobgoblin", Enemy.EnemyType.GOBLINOID,
		Alignments.LAWFUL_EVIL, "2d8+2", 18, 100, [13, 12, 12, 10, 10, 9], 30, new Inventory(),
		[EActions.LONGSWORD, EActions.LONG_BOW]);
	static readonly GNOLL = new Enemy("Gnoll", Enemy.EnemyType.GNOLL,
		Alignments.CHAOTIC_EVIL, "5d8", 15, 100, [14, 12, 11, 6, 10, 7], 30, new Inventory(),
		[EActions.BITE, EActions.SPEAR, EActions.LONG_BOW]);
	static readonly MIMIC = new Enemy("Treasure Chest", Enemy.EnemyType.SHAPECHANGER,
		Alignments.NEUTRAL_NEUTRAL, "9d8+18", 12, 450, [17, 12, 15, 5, 13, 8], 15,
		new Inventory(), [EActions.BITE, EActions.PSEUDOPOD]);

	// -- Floor 2 ---------------------------------------------------
	static readonly BANDIT = new Enemy("Bandit", Enemy.EnemyType.HUMANOID,
		Alignments.CHAOTIC_NEUTRAL, "2d8+2", 12, 50, [11, 12, 12, 10, 10, 10], 30,
		new Inventory(), [EActions.SCIMITAR_BANDIT, EActions.LIGHT_CROSSBOW]);
	static readonly SKELETON = new Enemy("Skeleton", Enemy.EnemyType.UNDEAD,
		Alignments.LAWFUL_EVIL, "2d8+4", 13, 75, [10, 14, 15, 6, 8, 5], 30,
		new Inventory(), [EActions.SHORTSWORD, EActions.SHORT_BOW]);
	static readonly ZOMBIE = new Enemy("Zombie", Enemy.EnemyType.UNDEAD,
		Alignments.NEUTRAL_NEUTRAL, "3d8+9", 8, 75, [13, 6, 16, 3, 6, 5], 20,
		new Inventory(), [EActions.SLAM]);
	static readonly ORC = new Enemy("Orc", Enemy.EnemyType.HUMANOID,
		Alignments.CHAOTIC_EVIL, "2d8+6", 13, 100, [16, 12, 16, 7, 11, 10], 30,
		new Inventory(), [EActions.GREATAXE_ORC, EActions.JAVELIN_ORC]);
	static readonly GIANT_SPIDER = new Enemy("Giant Spider", Enemy.EnemyType.BEAST,
		Alignments.NEUTRAL_NEUTRAL, "3d8+3", 14, 100, [14, 16, 12, 2, 11, 4], 30,
		new Inventory(), [EActions.BITE_SPIDER]);

	// -- Floor 3 ---------------------------------------------------
	static readonly BUGBEAR = new Enemy("Bugbear", Enemy.EnemyType.GOBLINOID,
		Alignments.CHAOTIC_EVIL, "4d8+4", 16, 200, [15, 14, 13, 8, 11, 9], 30,
		new Inventory(), [EActions.MORNINGSTAR, EActions.JAVELIN_BUGBEAR]);
	static readonly GHOUL = new Enemy("Ghoul", Enemy.EnemyType.UNDEAD,
		Alignments.CHAOTIC_EVIL, "5d8", 12, 200, [13, 15, 10, 7, 10, 6], 30,
		new Inventory(), [EActions.CLAWS_GHOUL, EActions.BITE_GHOUL]);
	static readonly OGRE = new Enemy("Ogre", Enemy.EnemyType.GIANT,
		Alignments.CHAOTIC_EVIL, "6d10+12", 11, 450, [19, 8, 16, 5, 7, 7], 40,
		new Inventory(), [EActions.GREATCLUB_OGRE, EActions.JAVELIN_OGRE]);
	static readonly GELATINOUS_CUBE = new Enemy("Gelatinous Cube", Enemy.EnemyType.OOZE,
		Alignments.NEUTRAL_NEUTRAL, "6d10+24", 6, 450, [14, 3, 20, 1, 6, 1], 15,
		new Inventory(), [EActions.PSEUDOPOD_CUBE]);

	// -- Floor 4 ---------------------------------------------------
	static readonly WIGHT = new Enemy("Wight", Enemy.EnemyType.UNDEAD,
		Alignments.NEUTRAL_EVIL, "6d8+18", 14, 700, [15, 14, 16, 10, 13, 15], 30,
		new Inventory(), [EActions.LONGSWORD_WIGHT, EActions.LONG_BOW_WIGHT]);
	static readonly OWLBEAR = new Enemy("Owlbear", Enemy.EnemyType.MONSTROSITY,
		Alignments.NEUTRAL_NEUTRAL, "6d10+18", 13, 700, [20, 12, 17, 3, 12, 7], 40,
		new Inventory(), [EActions.BEAK, EActions.CLAWS_OWLBEAR]);
	static readonly MINOTAUR = new Enemy("Minotaur", Enemy.EnemyType.MONSTROSITY,
		Alignments.CHAOTIC_EVIL, "7d10+21", 14, 700, [18, 11, 16, 6, 16, 9], 40,
		new Inventory(), [EActions.GREATAXE_MINOTAUR, EActions.GORE]);
	static readonly MANTICORE = new Enemy("Manticore", Enemy.EnemyType.MONSTROSITY,
		Alignments.LAWFUL_EVIL, "6d10+18", 14, 700, [17, 16, 17, 7, 12, 8], 30,
		new Inventory(), [EActions.TAIL_SPIKES, EActions.BITE_MANTICORE]);

	// -- Floor 5 ---------------------------------------------------
	static readonly TROLL = new Enemy("Troll", Enemy.EnemyType.GIANT,
		Alignments.CHAOTIC_EVIL, "6d10+24", 15, 1100, [18, 13, 20, 7, 9, 7], 30,
		new Inventory(), [EActions.CLAWS_TROLL, EActions.BITE_TROLL]);
	static readonly HILL_GIANT = new Enemy("Hill Giant", Enemy.EnemyType.GIANT,
		Alignments.CHAOTIC_EVIL, "6d12+24", 13, 1800, [21, 8, 19, 5, 9, 6], 40,
		new Inventory(), [EActions.GREATCLUB_GIANT, EActions.ROCK]);

	// -- Floor 6 ---------------------------------------------------
	static readonly WRAITH = new Enemy("Wraith", Enemy.EnemyType.UNDEAD,
		Alignments.NEUTRAL_EVIL, "7d8+21", 14, 1800, [6, 16, 16, 12, 14, 15], 60,
		new Inventory(), [EActions.LIFE_DRAIN]);
	static readonly CHIMERA = new Enemy("Chimera", Enemy.EnemyType.MONSTROSITY,
		Alignments.CHAOTIC_EVIL, "7d10+28", 14, 2300, [19, 11, 19, 3, 14, 10], 30,
		new Inventory(), [EActions.BITE_CHIMERA, EActions.RAM]);

	// -- Floor 6 (rare) / boss of floor 7 -------------------------
	// No breath weapon / multiattack: the one-weapon rule holds even
	// here. The bite is the whole argument. Veto point in BALANCE.md.
	static readonly YOUNG_RED_DRAGON = new Enemy("Young Red Dragon", Enemy.EnemyType.DRAGON,
		Alignments.CHAOTIC_EVIL, "8d10+32", 18, 2300, [23, 10, 21, 14, 11, 19], 40,
		new Inventory(), [EActions.BITE_DRAGON, EActions.CLAWS_DRAGON]);

	// Attack bonus (d20 vs AC), debut floor, loot tier. Tuned hard;
	// see docs/BALANCE.md for the simulations.
	static
	{
		const tune = (enemy: Enemy, attackBonus: number, minFloor: number,
			lootTier: number): void =>
		{
			enemy.attackBonus = attackBonus;
			enemy.minFloor = minFloor;
			enemy.lootTier = lootTier;
		};
		tune(Enemies.KOBOLD, 2, 1, 0);
		tune(Enemies.GOBLIN, 3, 1, 0);
		tune(Enemies.HOBGOBLIN, 3, 1, 1);
		tune(Enemies.GNOLL, 4, 1, 1);
		tune(Enemies.MIMIC, 4, 1, 3);
		tune(Enemies.BANDIT, 3, 2, 0);
		tune(Enemies.SKELETON, 4, 2, 1);
		tune(Enemies.ZOMBIE, 3, 2, 1);
		tune(Enemies.ORC, 5, 2, 1);
		tune(Enemies.GIANT_SPIDER, 5, 2, 1);
		tune(Enemies.BUGBEAR, 4, 3, 2);
		tune(Enemies.GHOUL, 5, 3, 2);
		tune(Enemies.OGRE, 6, 3, 2);
		tune(Enemies.GELATINOUS_CUBE, 4, 3, 2);
		tune(Enemies.WIGHT, 6, 4, 3);
		tune(Enemies.OWLBEAR, 7, 4, 3);
		tune(Enemies.MINOTAUR, 6, 4, 3);
		tune(Enemies.MANTICORE, 6, 4, 3);
		tune(Enemies.TROLL, 7, 5, 4);
		tune(Enemies.HILL_GIANT, 8, 5, 4);
		tune(Enemies.WRAITH, 7, 6, 5);
		tune(Enemies.CHIMERA, 7, 6, 5);
		tune(Enemies.YOUNG_RED_DRAGON, 8, 6, 5);
		// 5e regeneration is 10/round; 3 keeps it a race, not a wall.
		Enemies.TROLL.regenPerTurn = 3;
	}

	static readonly ENEMIES: Enemy[] = [Enemies.KOBOLD, Enemies.GOBLIN, Enemies.HOBGOBLIN,
		Enemies.GNOLL, Enemies.MIMIC, Enemies.BANDIT, Enemies.SKELETON, Enemies.ZOMBIE,
		Enemies.ORC, Enemies.GIANT_SPIDER, Enemies.BUGBEAR, Enemies.GHOUL, Enemies.OGRE,
		Enemies.GELATINOUS_CUBE, Enemies.WIGHT, Enemies.OWLBEAR, Enemies.MINOTAUR,
		Enemies.MANTICORE, Enemies.TROLL, Enemies.HILL_GIANT, Enemies.WRAITH,
		Enemies.CHIMERA, Enemies.YOUNG_RED_DRAGON];

	/** Roster lookup by base name (save reconstruction); null if unknown. */
	static byBaseName(name: string | null): Enemy | null
	{
		if (name === null)
		{
			return null;
		}
		for (const candidate of Enemies.ENEMIES)
		{
			if (candidate.name.toLowerCase() === name.toLowerCase())
			{
				return candidate;
			}
		}
		return null;
	}

	private constructor()
	{
	}
}
