import assert from "node:assert";
import test from "node:test";

import { RPGGame } from "../src/RPGGame.js";
import { Character } from "../src/game/character/Character.js";
import { CommandParser } from "../src/game/dungeon/CommandParser.js";
import { Dungeon } from "../src/game/dungeon/Dungeon.js";
import { Exploration } from "../src/game/dungeon/Exploration.js";
import { Room } from "../src/game/dungeon/Room.js";
import { Enemies } from "../src/game/enemies/Enemies.js";
import { EnemyFactory } from "../src/game/enemies/EnemyFactory.js";
import { NpcSheet } from "../src/game/npc/NpcSheet.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { JavaRandom } from "../src/util/JavaRandom.js";
import { Rng } from "../src/util/Rng.js";
import { MemorySaveStorage, Storage } from "../src/util/savegame/SaveStorage.js";
import type { ClickableItem, ContextChoice, MapState } from "../src/util/GameIO.js";

/**
 * Part C of 0.5.0: expanded enemy tiers, player-relative town NPC
 * scaling, attack-the-chest. Defaults/veto points in
 * docs/BALANCE.md and INTEGRATION-C.md.
 */

// ------------------------------------------------------------------
// Enemy tiers
// ------------------------------------------------------------------

test("tiers: floor 1 pool and boss are the pre-0.5.0 ones", () => {
	assert.deepEqual(
		EnemyFactory.poolForFloor(1).map(([e, w]) => [e.name, w]),
		[["Kobold", 55], ["Goblin", 35], ["Hobgoblin", 10]]);
	assert.equal(EnemyFactory.bossNameForFloor(1), "Gribnak, Hobgoblin Warlord");
	assert.equal(EnemyFactory.bossNameForFloor(2), "Mawra the Gnoll Matriarch");
	for (let seed = 0; seed < 50; seed++) {
		const boss = EnemyFactory.boss(1, new JavaRandom(seed));
		assert.equal(boss.baseName, "Hobgoblin");
		assert.ok(boss.hp >= 14 && boss.hp <= 19, "boss hp " + boss.hp);
		assert.equal(boss.ac, 14);
		assert.equal(boss.xp, 300);
		assert.equal(boss.actions.length, 1);
		assert.ok(boss.inventory.items.length >= 1, "guaranteed loot");
	}
});

test("tiers: pools sum to 100, debut floors respected, variety grows", () => {
	const seenByFloor = new Map<number, Set<string>>();
	for (let floor = 1; floor <= 10; floor++) {
		const pool = EnemyFactory.poolForFloor(floor);
		assert.equal(pool.reduce((sum, [, w]) => sum + w, 0), 100,
			"floor " + floor + " weights");
		for (const [enemy] of pool) {
			assert.ok(enemy.minFloor <= floor,
				enemy.name + " debuts " + enemy.minFloor + " on floor " + floor);
		}
		seenByFloor.set(floor, new Set(pool.map(([e]) => e.name)));
	}
	// The named scope creatures all exist and debut deeper than 1.
	for (const name of ["Bugbear", "Ogre", "Wight", "Owlbear", "Minotaur",
		"Troll", "Manticore", "Wraith", "Young Red Dragon"]) {
		const enemy = Enemies.byBaseName(name);
		assert.ok(enemy !== null, name + " in roster");
		assert.ok((enemy as NonNullable<typeof enemy>).minFloor >= 3, name);
		assert.ok(!seenByFloor.get(1)!.has(name), name + " not on floor 1");
	}
	assert.ok(seenByFloor.get(7)!.size >= 8, "deep variety");
	assert.ok(Enemies.ENEMIES.length >= 20, "wide roster");
});

test("tiers: debut stats authored, depth scaling past debut only", () => {
	// Bugbear debuts floor 3: authored AC/attack/XP there.
	const debut = EnemyFactory.scaled(Enemies.BUGBEAR, 3, false, new JavaRandom(7));
	assert.equal(debut.ac, 16);
	assert.equal(debut.attackBonus, 4);
	assert.equal(debut.xp, 200);
	assert.equal(debut.actions.length, 1, "exactly one weapon");
	// Two floors deeper: +6 HP band, +1 attack, +1 AC, XP x2.
	const deeper = EnemyFactory.scaled(Enemies.BUGBEAR, 5, false, new JavaRandom(7));
	assert.equal(deeper.attackBonus, 5);
	assert.equal(deeper.ac, 17);
	assert.equal(deeper.xp, 400);
	// Old roster scaling unchanged: goblin floor 4 = depth 3.
	const goblin = EnemyFactory.scaled(Enemies.GOBLIN, 4, false, new JavaRandom(7));
	assert.equal(goblin.attackBonus, 3 + 1);
	assert.equal(goblin.ac, 15 + 1);
	assert.equal(goblin.xp, 125);
	// Troll carries regeneration through copy/scaling.
	const troll = EnemyFactory.scaled(Enemies.TROLL, 5, false, new JavaRandom(7));
	assert.equal(troll.regenPerTurn, 3);
	assert.equal(troll.copy().regenPerTurn, 3);
	// Mimic XP grows with depth now.
	assert.equal(EnemyFactory.mimic(1, new JavaRandom(7)).xp, 450);
	assert.ok(EnemyFactory.mimic(5, new JavaRandom(7)).xp > 450);
});

test("tiers: bosses are named per floor and grow past the table", () => {
	const names = [1, 2, 3, 4, 5, 6, 7].map((f) => EnemyFactory.bossNameForFloor(f));
	assert.equal(new Set(names).size, 7, "distinct bosses");
	assert.match(names[6], /Dragon/);
	const deep = EnemyFactory.boss(9, new JavaRandom(3));
	const table = EnemyFactory.boss(7, new JavaRandom(3));
	assert.ok(deep.hp > table.hp, "floor 9 boss tougher than floor 7");
	assert.ok(deep.xp > table.xp);
	assert.equal(deep.baseName, "Young Red Dragon");
	for (let floor = 1; floor <= 9; floor++) {
		const boss = EnemyFactory.boss(floor, new JavaRandom(floor));
		assert.equal(boss.actions.length, 1);
		assert.ok(boss.inventory.gold > 0, "boss gold floor " + floor);
		assert.ok(boss.inventory.items.length >= 1, "boss loot floor " + floor);
	}
});

test("tiers: generated deep floors contain the new creatures", () => {
	const names = new Set<string>();
	for (let seed = 0; seed < 40; seed++) {
		const dungeon = Dungeon.generate(seed * 31 + 5, 5);
		for (const room of dungeon.rooms) {
			if (room.enemyBaseName !== null) {
				names.add(room.enemyBaseName);
				// Reconstruction round-trips every generated enemy.
				const enemy = Exploration.reconstructEnemy(room);
				assert.equal(enemy.baseName, room.enemyBaseName);
				assert.equal(enemy.actions.length, 1);
				assert.equal(enemy.maxHp, Math.max(room.enemyMaxHp, room.enemyHp));
			}
		}
	}
	assert.ok([...names].some((n) => ["Troll", "Wight", "Owlbear",
		"Minotaur", "Manticore", "Hill Giant"].includes(n)),
		"deep creatures generated: " + [...names].join(","));
});

test("loot: deeper tiers pay more; weapon drop is the wielded one", () => {
	Rng.seed(99);
	let deepGold = 0;
	let shallowGold = 0;
	for (let i = 0; i < 200; i++) {
		const dragon = Enemies.YOUNG_RED_DRAGON.copy();
		dragon.actions = [dragon.actions[0].copy()];
		dragon.RandomizeInventory();
		deepGold += dragon.inventory.gold + dragon.inventory.platinum * 10;
		// Natural weapons never drop as catalog items.
		assert.ok(!dragon.inventory.items.some((item) => item.name === "Bite"));
		const kobold = Enemies.KOBOLD.copy();
		kobold.actions = [kobold.actions[0].copy()];
		kobold.RandomizeInventory();
		shallowGold += kobold.inventory.gold;
	}
	assert.ok(deepGold > shallowGold + 1000, "dragon hoard > kobold purse");
});

// ------------------------------------------------------------------
// NPC level scaling
// ------------------------------------------------------------------

test("npc scaling: formula base 5-6, player 5-6 -> NPC 8-9, cap 20", () => {
	assert.equal(NpcSheet.effectiveLevel(5, 1), 5);
	assert.equal(NpcSheet.effectiveLevel(6, 2), 6);
	assert.equal(NpcSheet.effectiveLevel(5, 5), 8);
	assert.equal(NpcSheet.effectiveLevel(6, 5), 8);
	assert.equal(NpcSheet.effectiveLevel(5, 6), 9);
	assert.equal(NpcSheet.effectiveLevel(6, 6), 9);
	assert.equal(NpcSheet.effectiveLevel(5, 10), 13);
	assert.equal(NpcSheet.effectiveLevel(5, 30), 20, "cap");
	// Lamp (base 2) never scales.
	assert.equal(NpcSheet.effectiveLevel(2, 10), 2);
});

test("npc scaling: town regulars scale gear/HP/abilities, sheet shows it", () => {
	const rose = TownNpc.ROSE.toSheet();
	const scaled = rose.scaledForPlayer(5);
	assert.equal(scaled.level, 8);
	assert.equal(scaled.baseLevel, 5);
	assert.ok(scaled.maxHp > rose.maxHp, "HP scales");
	assert.equal(scaled.sneakDice(), "4d6");
	assert.ok(scaled.attackBonus() >= rose.attackBonus());
	assert.match(scaled.sheet(scaled.maxHp, 0), /level 8/);
	assert.match(scaled.sheet(scaled.maxHp, 0), /scaled to 8/);
	assert.match(rose.scalingLine(5), /level 8/);
	assert.equal(rose.scalingLine(1), "");
	// Authored sheet untouched; low-level player sees base sheet.
	assert.equal(rose.level, 5);
	assert.equal(rose.scaledForPlayer(1).level, 5);
	assert.equal(rose.scaledForPlayer(1).maxHp, rose.maxHp);
	// Player 6 -> level 9, weapon enchantment steps up.
	const rose9 = rose.scaledForPlayer(6);
	assert.equal(rose9.level, 9);
	assert.equal(rose9.weaponName, "Shortsword+2");
	// Erika: Lay on Hands pool and smites follow level.
	const erika = TownNpc.ERIKA.toSheet().scaledForPlayer(6);
	assert.equal(erika.level, 9);
	assert.equal(erika.layOnHandsMax(), 45);
	assert.equal(erika.smiteMax(), 5);
	// Ali's plain quarterstaff gains +1 at effective 8.
	assert.equal(TownNpc.ALI.toSheet().scaledForPlayer(5).weaponName,
		"Quarterstaff+1");
	// Skye's scimitar gained +N catalog variants in 0.5.1 (Ben's
	// refinement forms), so scaling now enchants it like the rest.
	assert.equal(TownNpc.SKYE.toSheet().scaledForPlayer(6).weaponName, "Scimitar+2");
	// Lamp stays Lamp.
	assert.equal(TownNpc.LAMP.toSheet().scaledForPlayer(10).level, 2);
	// Scaled sheets stay class-legal.
	for (const npc of TownNpc.values()) {
		assert.ok(npc.toSheet().scaledForPlayer(6).gearIsClassLegal(),
			npc.name + " scaled gear legal");
	}
});

test("npc scaling: derived current HP and resources, no persistence", () => {
	const rose = TownNpc.ROSE.toSheet();
	assert.equal(rose.scaledCurrentHp(rose.maxHp, 5),
		rose.scaledForPlayer(5).maxHp, "full stays full");
	assert.equal(rose.scaledCurrentHp(0, 5), 0, "dead stays dead");
	const half = rose.scaledCurrentHp(Math.floor(rose.maxHp / 2), 5);
	assert.ok(half > Math.floor(rose.maxHp / 2), "wounded keeps fraction");
	assert.ok(half < rose.scaledForPlayer(5).maxHp);
	assert.equal(NpcSheet.scaleResource(25, 25, 45), 45, "full pool scales");
	assert.equal(NpcSheet.scaleResource(10, 25, 45), 10, "spent stays spent");
	// Write-back conversion round-trips and never exceeds base max.
	const scaledHp = rose.scaledCurrentHp(21, 5);
	assert.ok(rose.unscaledCurrentHp(scaledHp, 5) <= rose.maxHp);
	assert.equal(rose.unscaledCurrentHp(9999, 5), rose.maxHp);
	assert.equal(rose.unscaledCurrentHp(0, 5), 0);
	assert.equal(NpcSheet.unscaleResource(35, 25, 45), 15,
		"10 spent of scaled pool = 10 spent of base pool");
	// Combat opponent from a scaled sheet carries the scaled numbers.
	const enemy = rose.scaledForPlayer(5).toEnemy(60, 0, 0, 0, false);
	assert.equal(enemy.sneakAttackDice, "4d6");
	assert.equal(enemy.maxHp, rose.scaledForPlayer(5).maxHp);
});

test("npc scaling: mayor sheet is ready and scales like a regular", () => {
	const mayor = NpcSheet.mayor();
	assert.equal(mayor.level, 6);
	assert.ok(mayor.gearIsClassLegal());
	assert.equal(mayor.scaledForPlayer(6).level, 9);
	assert.equal(NpcSheet.mayor("Ada").name, "Ada");
});

// ------------------------------------------------------------------
// Attack the chest
// ------------------------------------------------------------------

class FakeIO {
	public lines: string[] = [];
	public actionsSeen: string[][] = [];
	private inputs: string[];
	public constructor(inputs: string[]) { this.inputs = [...inputs]; }
	public async print(message: string): Promise<void> { this.lines.push(message); }
	public async readLine(): Promise<string | null> {
		return this.inputs.length > 0 ? (this.inputs.shift() as string) : null;
	}
	public clearScreen(): void {}
	public setTitle(_title: string): void {}
	public interactive(): boolean { return false; }
	public setActions(actions: string[]): void { this.actionsSeen.push([...actions]); }
	public setClickableItems(_t: string, _i: ClickableItem[] | null): void {}
	public setContextChoices(_c: ContextChoice[] | null): void {}
	public setMap(_s: MapState | null): void {}
	public discardQueuedInput(): void {}
	public transcript(): string { return this.lines.join("\n"); }
}

function hero(name: string): Character {
	Rng.seed(11);
	const made = new Character();
	made.ChooseGender("female");
	made.ChooseName(name);
	made.ChooseRace("Human");
	made.ChooseClass("Fighter");
	made.GenerateStats();
	made.setGod("Pelor");
	made.setAlignment("Lawful Good");
	made.grantStartingLoadout();
	return made;
}

function chestRoom(mimic: boolean, enemyHp: number): { dungeon: Dungeon; room: Room } {
	const dungeon = Dungeon.generate(777n, 1);
	const room = dungeon.rooms[dungeon.startId];
	room.kind = Room.Kind.FEATURE;
	room.feature = "chest";
	room.featureResolved = false;
	room.hiddenItems = ["Dagger"];
	room.mimic = mimic;
	if (mimic) {
		room.enemyName = "Treasure Chest";
		room.enemyBaseName = "Treasure Chest";
		room.enemyHp = enemyHp;
		room.enemyMaxHp = enemyHp;
		room.enemyAc = 12;
		room.enemyXp = 450;
		room.enemyAttackBonus = 4;
		room.enemyActions = ["Pseudopod|1d8+3"];
	}
	return { dungeon, room };
}

test("chest: parser routes attack/hit/strike chest to FIGHT", () => {
	for (const input of ["attack chest", "hit chest", "strike the chest",
		"kill chest"]) {
		const command = CommandParser.parse(input);
		assert.equal(command.type, CommandParser.Type.FIGHT, input);
		assert.equal(command.argument, "chest", input);
	}
	// Other feature hits still go through USE.
	assert.equal(CommandParser.parse("hit cracked wall with dagger").type,
		CommandParser.Type.USE);
	assert.equal(CommandParser.parse("open chest").type, CommandParser.Type.USE);
});

test("chest: real chest dents, no benefit, loot and lock intact", async () => {
	Storage.current = new MemorySaveStorage();
	const { dungeon, room } = chestRoom(false, 0);
	room.featureLocked = true;
	const io = new FakeIO(["attack chest", "attack chest", "quit"]);
	RPGGame.setIO(io);
	await new Exploration(io, hero("Denter"), dungeon).run();
	assert.match(io.transcript(), /real chest, now with a dent/);
	assert.match(io.transcript(), /still a chest/);
	assert.equal(room.chestDented, true);
	assert.equal(room.featureResolved, false, "not opened by hitting it");
	assert.equal(room.featureLocked, true, "lock untouched");
	assert.deepEqual(room.hiddenItems, ["Dagger"], "loot intact");
	// Button hook offered beside open chest.
	assert.ok(io.actionsSeen.some((a) => a.includes("attack chest")
		&& a.includes("open chest")), "attack chest button");
});

test("chest: mimic takes free surprise damage, then the fight starts", async () => {
	Storage.current = new MemorySaveStorage();
	const { dungeon, room } = chestRoom(true, 999);
	const io = new FakeIO(["attack chest", "run", "run", "run", "run", "run"]);
	RPGGame.setIO(io);
	const me = hero("Surpriser");
	await new Exploration(io, me, dungeon).run();
	assert.match(io.transcript(), /it's a mimic! Your surprise blow deals \d+ damage/);
	assert.equal(room.mimic, false, "revealed");
	assert.ok(room.enemyHp < 999, "surprise damage applied: " + room.enemyHp);
	assert.deepEqual(room.hiddenItems, ["Dagger"], "feature loot intact");
});

test("chest: surprise kill pays XP and loot, hidden loot stays hidden", async () => {
	Storage.current = new MemorySaveStorage();
	const { dungeon, room } = chestRoom(true, 1);
	const io = new FakeIO(["attack chest", "quit"]);
	RPGGame.setIO(io);
	const me = hero("OneHit");
	const xpBefore = me.experience;
	await new Exploration(io, me, dungeon).run();
	assert.match(io.transcript(), /never got its teeth into you/);
	assert.equal(room.enemyHp, 0);
	assert.ok(me.experience > xpBefore, "XP paid");
	assert.deepEqual(room.hiddenItems, ["Dagger"],
		"hidden chest loot still there to search for");
});

test("chest: attacking where no chest is does nothing harmful", async () => {
	Storage.current = new MemorySaveStorage();
	const dungeon = Dungeon.generate(777n, 1);
	const io = new FakeIO(["attack chest", "quit"]);
	RPGGame.setIO(io);
	await new Exploration(io, hero("Air"), dungeon).run();
	assert.match(io.transcript(), /no chest here to attack/);
});
