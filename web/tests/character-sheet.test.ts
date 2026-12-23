import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { characterSnapshot } from "../src/game/CharacterSnapshot.js";
import type { CharacterSnapshot } from "../src/game/CharacterSnapshot.js";
import { Character } from "../src/game/character/Character.js";
import { Items } from "../src/game/items/Items.js";
import { Rng } from "../src/util/Rng.js";
import { Settings } from "../src/util/Settings.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";

/**
 * Regression (Erika): the 'character' option dumped the sheet onto
 * the scene behind it instead of starting on a cleared screen.
 * Info screens (character, inventory, help, map, settings; equip
 * already did) clear first, then the existing press-Enter pause
 * clears again and the scene redraws -- town and dungeon. FakeIO
 * records clears as "[clear]" lines.
 *
 * Also pins the CharacterSnapshot shape the sheet/inventory modal
 * codes against, and the GameIO.setCharacterSnapshot push hook.
 */
class FakeIO
{
	public lines: string[] = [];
	public snapshots: (CharacterSnapshot | null)[] = [];
	private inputs: string[];
	private readonly isInteractive: boolean;

	public constructor(inputs: string[], interactive: boolean)
	{
		this.inputs = [...inputs];
		this.isInteractive = interactive;
	}

	public async print(message: string): Promise<void>
	{
		this.lines.push(message);
	}

	public async readLine(): Promise<string | null>
	{
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}

	public clearScreen(): void
	{
		this.lines.push("[clear]");
	}

	public setTitle(_title: string): void
	{
	}

	public interactive(): boolean
	{
		return this.isInteractive;
	}

	public discardQueuedInput(): void
	{
	}

	public setCharacterSnapshot(snapshot: CharacterSnapshot | null): void
	{
		this.snapshots.push(snapshot);
	}

	public transcript(): string
	{
		return this.lines.join("\n");
	}
}

async function run(inputs: string[], interactive: boolean): Promise<FakeIO>
{
	Storage.current = new MemorySaveStorage();
	Settings.showMap = true;
	const io = new FakeIO(inputs, interactive);
	RPGGame.setIO(io);
	await RPGGame.main({ seed: "42" });
	return io;
}

const CREATE = ["new", "female", "SheetTest", "Human", "30", "Common",
	"Cleric", "4", "", "", "", "yes"];

test("town and dungeon info screens start cleared, pause, redraw", async () =>
{
	const io = await run([
		"", // welcome pause
		...CREATE,
		"", // intro pause before town
		"character", "",
		"inventory", "",
		"help", "",
		"map", "",
		"settings", "back", "",
		"equip", "back", "",
		"enter dungeon", "", // descent pause
		"character", "",
		"inventory", "",
		"help", "",
		"map", "",
		"quit", "", // camp farewell pause
		"quit",
	], true);
	const out = io.transcript();

	// Town sheet (after the creation summary's copy): clear right
	// before it, pause after it, tile redraws.
	const sheet = out.indexOf("Name: SheetTest", out.indexOf("Town Gate"));
	assert.ok(sheet > 0, out);
	assert.ok(out.substring(0, sheet).endsWith("[clear]\n\n"),
		"sheet must start on a cleared screen:\n" + out);
	const sheetPause = out.indexOf("Press Enter to continue", sheet);
	const tileRedraw = out.indexOf("Town Gate", sheetPause);
	assert.ok(sheetPause > sheet && tileRedraw > sheetPause, out);

	assert.ok(out.includes("[clear]\n\nPurse:"), out);
	assert.ok(out.includes("[clear]\nWalk with walk/go"), out);
	assert.ok(out.includes("[clear]\nMap -- "), out);
	assert.ok(out.includes("[clear]\n\n=== Settings ==="), out);

	// Dungeon sheet: same flow against the room scene.
	const dungeonSheet = out.indexOf("Name: SheetTest",
		out.indexOf("-- Floor "));
	assert.ok(dungeonSheet > sheet, out);
	assert.ok(out.substring(0, dungeonSheet).endsWith("[clear]\n\n"),
		"dungeon sheet must start on a cleared screen:\n" + out);
	const dungeonPause = out.indexOf("Press Enter to continue", dungeonSheet);
	const roomRedraw = out.indexOf("-- Floor ", dungeonPause);
	assert.ok(dungeonPause > dungeonSheet && roomRedraw > dungeonPause, out);
	assert.ok(out.includes("[clear]\n\nCommands:"), out);

	// Snapshot hook: null at title, live snapshot in town/dungeon.
	assert.equal(io.snapshots[0], null);
	const live = io.snapshots.filter(s => s !== null) as CharacterSnapshot[];
	assert.ok(live.length > 0, "expected snapshot pushes");
	assert.equal(live[live.length - 1].name, "SheetTest");
	assert.equal(live[live.length - 1].className, "Cleric");
});

test("piped input still clears sheet but skips pause", async () =>
{
	const io = await run([...CREATE, "character", "save and quit", "quit"],
		false);
	const out = io.transcript();
	const sheet = out.indexOf("Name: SheetTest", out.indexOf("Town Gate"));
	assert.ok(sheet > 0, out);
	assert.ok(out.substring(0, sheet).endsWith("[clear]\n\n"), out);
	assert.ok(!out.includes("Press Enter to continue"), out);
});

test("characterSnapshot exposes the full sheet as plain data", () =>
{
	Rng.seed(7);
	const character = new Character();
	character.ChooseGender("female");
	character.ChooseName("Snap");
	character.ChooseRace("Human");
	character.ChooseClass("Paladin");
	character.GenerateStats();
	character.setAlignment("Chaotic Good"); // fallen paladin
	character.experience = 120;
	character.inventory.gold = 45;
	character.inventory.silver = 3;
	character.inventory.electrum = 2;
	character.inventory.main_hand = Items.LONGSWORD.copy();
	character.inventory.off_hand = Items.WOODEN_BUCKLER.copy();
	character.inventory.armor = [Items.LEATHER_BREASTPLATE.copy()];
	character.inventory.items = [Items.DAGGER.copy()];
	character.knownSpells = ["Cure Wounds"];

	const snap = characterSnapshot(character);
	assert.equal(snap.name, "Snap");
	assert.equal(snap.race, "Human");
	assert.equal(snap.className, "Paladin");
	assert.equal(snap.classTitle, "Fallen Paladin (Oathbreaker)");
	assert.equal(snap.alignment, "Chaotic Good");
	assert.equal(snap.level, 1);
	assert.equal(snap.experience, 120);
	assert.equal(snap.experienceForNextLevel, 300);
	assert.equal(snap.experienceToNextLevel, 180);
	assert.ok(snap.hp.max > 0 && snap.hp.current === snap.hp.max);
	assert.ok(snap.armorClass >= 10);
	assert.equal(snap.stats.length, 6);
	assert.deepEqual(snap.stats.map(s => s.short),
		["STR", "DEX", "CON", "INT", "WIS", "CHA"]);
	for (const stat of snap.stats)
	{
		assert.equal(typeof stat.score, "number");
		assert.equal(typeof stat.modifier, "number");
	}
	assert.equal(snap.coins.gold, 45);
	assert.equal(snap.coins.electrum, 2);
	assert.equal(snap.coins.totalCopper, 45 * 100 + 2 * 50 + 3 * 10);
	assert.equal(snap.coins.coinCount, 50);
	assert.match(snap.coins.description, /45 gp/);
	assert.equal(snap.equipped.mainHand?.name, "Longsword");
	assert.equal(snap.equipped.mainHand?.kind, "weapon");
	assert.equal(snap.equipped.mainHand?.damage, "d8");
	assert.match(snap.equipped.mainHand?.detail ?? "", /d8 slashing/);
	assert.equal(snap.equipped.offHand?.kind, "shield");
	assert.equal(snap.equipped.armor.length, 1);
	assert.equal(snap.equipped.armor[0].slot, "CHEST");
	assert.equal(snap.pack.length, 1);
	assert.equal(snap.pack[0].name, "Dagger");
	assert.equal(snap.knownSpells.length, 1);
	assert.equal(snap.knownSpells[0].name, "Cure Wounds");
	assert.equal(snap.knownSpells[0].level, 1);
	assert.ok(snap.knownSpells[0].description.length > 0);
	assert.equal(snap.spellSlots.length, 3);
	assert.equal(snap.paladin?.fallen, true);
	assert.equal(snap.paladin?.layOnHands.max, 5);
	assert.match(snap.classInfo, /Proficiencies:/);
	assert.match(snap.paladinText, /Lay on Hands pool:/);
	assert.ok(snap.languages.length > 0);
	assert.ok(snap.age !== null && snap.height !== null);

	// Plain data: JSON round-trips, and mutating a snapshot does
	// not touch the character or the next snapshot.
	assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap);
	snap.name = "Mutated";
	snap.pack[0].name = "Mutated";
	const fresh = characterSnapshot(character);
	assert.equal(fresh.name, "Snap");
	assert.equal(fresh.pack[0].name, "Dagger");

	// Empty hands snapshot as null, not the NOTHING sentinel.
	character.inventory.main_hand = Items.NOTHING;
	character.inventory.off_hand = Items.NOTHING;
	const unarmed = characterSnapshot(character);
	assert.equal(unarmed.equipped.mainHand, null);
	assert.equal(unarmed.equipped.offHand, null);
});
