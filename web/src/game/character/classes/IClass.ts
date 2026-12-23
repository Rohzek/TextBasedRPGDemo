import type { Alignment } from "../alignment/Alignment.js";
import type { God } from "../religion/God.js";

export interface IClass
{
	getName(): string;

	getDescription(): string;

	setDescription(description: string): void;

	getGod(): God | null;

	setGod(god: God | null): void;

	getAlignment(): Alignment | null;

	setAlignment(alignment: Alignment | null): void;

	getHitDice(): string;

	getManaDice(): string;

	getBaseHP(): number;

	getBaseMP(): number;

	copy(): IClass;
}
