import { Class } from "./Class.js";
import { ClassBarbarian } from "./ClassBarbarian.js";
import { ClassFighter } from "./ClassFighter.js";
import { ClassMonk } from "./ClassMonk.js";
import { ClassPaladin } from "./ClassPaladin.js";
import { ClassRogue } from "./ClassRogue.js";
import type { IClass } from "./IClass.js";

export class Classes
{
	static readonly BARBARIAN: IClass = new ClassBarbarian("Barbarian", "d12", 12, "d4", 4, "");
	static readonly FIGHTER: IClass = new ClassFighter("Fighter", "d10", 10, "d6", 6, "");
	static readonly MONK: IClass = new ClassMonk("Monk", "d8", 8, "d6", 6, "");
	static readonly PALADIN: IClass = new ClassPaladin("Paladin", "d10", 10, "d10", 10, "");
	static readonly ROGUE: IClass = new ClassRogue("Rogue", "d8", 8, "d8", 8, "");
	// The other seven 5e classes (0.3.0-alpha). Generic Class shell:
	// identity lives in name/hit die + Proficiencies + Spells.
	static readonly BARD: IClass = new Class("Bard", "d8", 8, "d8", 8, "");
	static readonly CLERIC: IClass = new Class("Cleric", "d8", 8, "d10", 10, "");
	static readonly DRUID: IClass = new Class("Druid", "d8", 8, "d10", 10, "");
	static readonly RANGER: IClass = new Class("Ranger", "d10", 10, "d6", 6, "");
	static readonly SORCERER: IClass = new Class("Sorcerer", "d6", 6, "d10", 10, "");
	static readonly WARLOCK: IClass = new Class("Warlock", "d8", 8, "d8", 8, "");
	static readonly WIZARD: IClass = new Class("Wizard", "d6", 6, "d10", 10, "");
	static readonly CLASSES: IClass[] = [Classes.BARBARIAN, Classes.BARD, Classes.CLERIC,
		Classes.DRUID, Classes.FIGHTER, Classes.MONK, Classes.PALADIN, Classes.RANGER,
		Classes.ROGUE, Classes.SORCERER, Classes.WARLOCK, Classes.WIZARD];

	private constructor()
	{
	}
}
