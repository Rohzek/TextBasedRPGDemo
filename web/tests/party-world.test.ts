import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Items } from "../src/game/items/Items.js";
import { Town } from "../src/game/town/Town.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { TownNpc } from "../src/game/town/TownNpc.js";
import { dealMayor } from "../src/game/town/Mayor.js";
import {
  foundingSeed, generateLayout,
} from "../src/game/town/TownLayout.js";
import { Rng } from "../src/util/Rng.js";
import { Save } from "../src/util/savegame/Save.js";
import { HostPartySession } from "../src/multiplayer/PartySession.js";
import { PartyWorld } from "../src/multiplayer/PartyWorld.js";
import type { PeerChannel } from "../src/multiplayer/Transport.js";

// 0.9.0-alpha independent movement: per-player town positions and
// views, serialized shared shops with per-character opinion,
// dungeon follow/split, guest writeback.

function hero(name: string, gold = 100): Character {
  Rng.seed(41);
  const character = new Character();
  character.ChooseGender("female");
  character.ChooseName(name);
  character.ChooseRace("Human");
  character.ChooseClass("Fighter");
  character.GenerateStats();
  character.setAlignment("Neutral Good");
  character.setGod("Pelor");
  character.inventory.setCoins(new Coins(0, 0, 0, gold, 0));
  return character;
}

function namedTown(name: string): Town {
  const town = new Town();
  town.name = name;
  town.layout = generateLayout(foundingSeed(name), 0);
  town.mayorProfile = dealMayor(name + "|0");
  town.featuresUpdated = true;
  town.applyLayoutAndMayor();
  town.ensureAnimals();
  return town;
}

interface Harness {
  town: Town;
  host: Character;
  session: HostPartySession;
  world: PartyWorld;
  sent: { to: string; message: any }[];
  queued: string[];
  join(name: string, gold?: number): Promise<string>;
}

function harness(): Harness {
  const town = namedTown("Partyton");
  const host = hero("Hosty");
  host.townTile = "gate";
  const sent: { to: string; message: any }[] = [];
  const queued: string[] = [];
  let world: PartyWorld;
  const session = new HostPartySession(
    { name: "Hosty", level: 1, className: "Fighter", race: "Human",
      gender: "female", hp: host.health.current,
      maxHp: host.health.max, armorClass: 10 },
    town.name,
    {
      print: () => undefined,
      onGuestCommand: (guestName, command, major, guestId) => {
        void world.handleGuestCommand(guestId ?? "", command, major);
        return true;
      },
      onGuestJoined: (guestId, character) =>
        world.onGuestJoined(guestId, character),
      onGuestLeft: (guestId) => world.onGuestLeft(guestId),
    });
  world = new PartyWorld(town, session, {
    hostCharacter: () => host,
    hostTileId: () => host.townTile,
    queueHostCommand: (command) => { queued.push(command); },
    persistHost: () => undefined,
  });
  let seq = 0;
  async function join(name: string, gold = 100): Promise<string> {
    const character = hero(name, gold);
    const id = "guest-" + (++seq);
    const channel: PeerChannel = {
      onMessage: null,
      onClose: null,
      send: (text: string) => sent.push({ to: id, message: JSON.parse(text) }),
      close: () => undefined,
    };
    session.acceptGuest(channel);
    channel.onMessage?.(JSON.stringify({
      type: "hello", protocol: 2,
      character: {
        name, level: 1, className: "Fighter", race: "Human",
        gender: "female", hp: character.health.current,
        maxHp: character.health.max, armorClass: 10,
        characterJson: Save.toJson(character),
      },
    }));
    // acceptGuest assigns its own id; find it by name.
    const member = session.party.memberByName(name);
    assert.ok(member, name + " joined");
    return member.id;
  }
  return { town, host, session, world, sent, queued, join };
}

test("guest arrives with own position and view; moves independently", async () => {
  const h = harness();
  const guestId = await h.join("Amy");
  assert.equal(h.world.positions.get(guestId)?.tileId, "gate");
  const view = await h.world.viewFor(guestId);
  assert.ok(view);
  assert.match(view.title, /Town Gate/);
  assert.ok(view.exits.length > 0);
  assert.ok(view.present.includes("Hosty"));

  // Walk one exit; host stays at the gate.
  const gate = TownMap.byId("gate");
  const [dir, next] = [...TownMap.exits(gate).entries()][0];
  await h.world.handleGuestCommand(guestId, dir.label, false);
  assert.equal(h.world.positions.get(guestId)?.tileId, next.id);
  assert.equal(h.world.positions.get("host")?.tileId, "gate");
  const view2 = await h.world.viewFor(guestId);
  assert.ok(view2);
  assert.ok(!view2.present.includes("Hosty"));
  // Map marks the host (merged into a cell label or a party
  // marker cell) and never stacks cells on one coordinate; the
  // viewer's own current cell is not buried by a marker.
  const map = view2.map as any;
  assert.ok(map.cells.some((c: any) => /Hosty/.test(c.label ?? "")));
  const coords = map.cells.map((c: any) => c.x + "," + c.y);
  assert.equal(new Set(coords).size, coords.length);
  assert.equal(map.cells.filter((c: any) => c.current === true).length, 1);
});

test("shared shop is serialized: last item sells once, opinion per character", async () => {
  const h = harness();
  const a = await h.join("Amy");
  const b = await h.join("Beth");
  // Put both guests and exactly one potion in Rose's shop.
  h.town.roseStock.clear();
  h.town.roseStock.set("Lesser Potion of Healing", 1);
  for (const id of [a, b]) {
    h.world.positions.set(id, { zone: "town", tileId: "shop" });
  }
  // Rose adores Amy, dislikes Beth; host opinion untouched.
  h.town.adjustOpinionFor(TownNpc.ROSE, "Amy", 30);
  h.town.adjustOpinionFor(TownNpc.ROSE, "Beth", -30);
  const hostOpinion = h.town.opinion(TownNpc.ROSE);

  await Promise.all([
    h.world.handleGuestCommand(a, "buy lesser potion of healing", false),
    h.world.handleGuestCommand(b, "buy lesser potion of healing", false),
  ]);
  const amy = h.world.guestCharacters.get(a) as Character;
  const beth = h.world.guestCharacters.get(b) as Character;
  const amyHas = amy.inventory.items.some(i =>
    i.name === "Lesser Potion of Healing");
  const bethHas = beth.inventory.items.some(i =>
    i.name === "Lesser Potion of Healing");
  assert.ok(amyHas !== bethHas, "exactly one buyer got the last potion");
  assert.equal(h.town.stockQuantity("Lesser Potion of Healing"), 0);
  assert.equal(h.town.opinion(TownNpc.ROSE), hostOpinion);
  // Writebacks were sent home for both shoppers.
  const writebacks = h.sent.filter(s => s.message.type === "writeback");
  assert.ok(writebacks.length >= 2);
});

test("dungeon: followers move with host, split needs vote, split guest moves alone", async () => {
  const h = harness();
  const guestId = await h.join("Amy");
  h.world.dungeonRooms = new Map([
    [1, { roomId: 1, floor: 1, title: "Dungeon Entrance",
      description: "Stairs.", enemyName: null,
      exits: [{ direction: "north", toRoomId: 2, toTitle: "unexplored dark" }] }],
    [2, { roomId: 2, floor: 1, title: "Dungeon Room",
      description: "A room.", enemyName: null,
      exits: [{ direction: "south", toRoomId: 1, toTitle: "a room you know" },
        { direction: "east", toRoomId: 3, toTitle: "unexplored dark" }] }],
    [3, { roomId: 3, floor: 1, title: "Dungeon Room",
      description: "Another.", enemyName: "Kobold",
      exits: [{ direction: "west", toRoomId: 2, toTitle: "a room you know" }] }],
  ]);
  h.world.syncHostPosition({ zone: "dungeon", tileId: "1", floor: 1 });
  assert.equal(h.world.positions.get(guestId)?.tileId, "1");
  h.world.syncHostPosition({ zone: "dungeon", tileId: "2", floor: 1 });
  assert.equal(h.world.positions.get(guestId)?.tileId, "2");

  // Following guest cannot wander off.
  await h.world.handleGuestCommand(guestId, "east", false);
  assert.equal(h.world.positions.get(guestId)?.tileId, "2");

  // Split vote: guest proposes, host votes yes.
  const splitPromise = h.world.handleGuestCommand(guestId, "split", false);
  await new Promise(r => setTimeout(r, 50));
  h.session.hostVote(true);
  await splitPromise;
  assert.equal(h.world.following.has(guestId), false);

  await h.world.handleGuestCommand(guestId, "east", false);
  assert.equal(h.world.positions.get(guestId)?.tileId, "3");
  const view = await h.world.viewFor(guestId);
  assert.match(view?.description ?? "", /Kobold is here/);

  // Host moves; split guest stays. Rejoin is free.
  h.world.syncHostPosition({ zone: "dungeon", tileId: "1", floor: 1 });
  assert.equal(h.world.positions.get(guestId)?.tileId, "3");
  await h.world.handleGuestCommand(guestId, "join host", false);
  assert.equal(h.world.positions.get(guestId)?.tileId, "1");
});

test("combatants only include guests sharing the host tile", async () => {
  const h = harness();
  const a = await h.join("Amy");
  const b = await h.join("Beth");
  h.world.positions.set(b, { zone: "town", tileId: "square" });
  const combatants = h.world.combatants();
  assert.deepEqual(combatants.map(c => c.id), [a]);
  assert.equal(combatants[0].character.name, "Amy");
});

test("guest talk builds per-character opinion, host opinion untouched", async () => {
  const h = harness();
  const guestId = await h.join("Amy");
  h.world.positions.set(guestId, { zone: "town", tileId: "shop" });
  const hostOpinion = h.town.opinion(TownNpc.ROSE);
  await h.world.handleGuestCommand(guestId, "talk", false);
  assert.equal(h.town.opinionFor(TownNpc.ROSE, "Amy"), 2);
  assert.equal(h.town.opinion(TownNpc.ROSE), hostOpinion);
  // Opinion persists through town save/load shape.
  const reloaded = Town.fromJson(h.town.toJson());
  assert.equal(reloaded.opinionFor(TownNpc.ROSE, "Amy"), 2);
});

test("movement lock: a pending vote does not block guest commands", async () => {
  const h = harness();
  const guestId = await h.join("Amy");
  h.world.dungeonRooms = new Map([
    [1, { roomId: 1, floor: 1, title: "Dungeon Entrance",
      description: "Stairs.", enemyName: null, exits: [] }],
  ]);
  h.world.syncHostPosition({ zone: "dungeon", tileId: "1", floor: 1 });
  // Split starts a vote that nobody answers yet...
  const splitPromise = h.world.handleGuestCommand(guestId, "split", false);
  await new Promise(r => setTimeout(r, 50));
  // ...but ordinary commands still run instead of queueing behind it.
  const look = await Promise.race([
    h.world.handleGuestCommand(guestId, "where", false),
    new Promise<string>(r => setTimeout(() => r("blocked"), 1000)),
  ]);
  assert.notEqual(look, "blocked");
  h.session.hostVote(false);
  await splitPromise;
});

test("movement lock: a throwing command replies and guest can move after", async () => {
  const h = harness();
  const guestId = await h.join("Amy");
  const world = h.world as any;
  const realViewFor = world.viewFor.bind(h.world);
  let failOnce = true;
  world.viewFor = async (...args: any[]) => {
    if (failOnce) { failOnce = false; throw new Error("boom"); }
    return realViewFor(...args);
  };
  const gate = TownMap.byId("gate");
  const [dir, next] = [...TownMap.exits(gate).entries()][0];
  await h.world.handleGuestCommand(guestId, dir.label, false);
  const snag = h.sent.filter(s => s.to === guestId
    && JSON.stringify(s.message).includes("hit a snag"));
  assert.equal(snag.length, 1);
  // Next move works: the queue is not poisoned.
  world.viewFor = realViewFor;
  const back = [...TownMap.exits(next).entries()]
    .find(([, t]) => t.id === "gate");
  assert.ok(back);
  await h.world.handleGuestCommand(guestId, back[0].label, false);
  assert.equal(h.world.positions.get(guestId)?.tileId, "gate");
});
