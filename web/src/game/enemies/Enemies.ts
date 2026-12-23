import { Inventory } from "../character/Inventory.js";
import { Alignments } from "../character/alignment/Alignments.js";
import { Enemy } from "./Enemy.js";
import { EActions } from "./actions/EActions.js";

export class Enemies
{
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

	// Attack bonuses for the d20-vs-AC roll (damage is the action
	// die). Tuned hard; see docs/BALANCE.md for the simulations.
	static
	{
		Enemies.KOBOLD.attackBonus = 2;
		Enemies.GOBLIN.attackBonus = 3;
		Enemies.HOBGOBLIN.attackBonus = 3;
		Enemies.GNOLL.attackBonus = 4;
		Enemies.MIMIC.attackBonus = 4;
	}

	static readonly ENEMIES: Enemy[] = [Enemies.KOBOLD, Enemies.GOBLIN, Enemies.HOBGOBLIN,
		Enemies.GNOLL, Enemies.MIMIC];

	private constructor()
	{
	}
}
