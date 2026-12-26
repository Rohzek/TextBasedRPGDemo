import assert from "node:assert";
import { test } from "node:test";

import { Character } from "../src/game/character/Character.js";
import { Coins } from "../src/game/character/Coins.js";
import { Town } from "../src/game/town/Town.js";
import { TownMap } from "../src/game/town/TownMap.js";
import { dealMayor } from "../src/game/town/Mayor.js";
import {
  foundingSeed, generateLayout,
} from "../src/game/town/TownLayout.js";
import { Rng } from "../src/util/Rng.js";
import { Save } from "../src/util/savegame/Save.js";
import { Style } from "../src/util/Style.js";
import {
  GuestPartySession, HostPartySession,
} from "../src/multiplayer/PartySession.js";
import { PartyWorld } from "../src/multiplayer/PartyWorld.js";
import { parsePartyMessage } from "../src/multiplayer/Protocol.js";
import type { PeerChannel } from "../src/multiplayer/Transport.js";

// 2026-12-26 guest-view playtest (Amy): screen never refreshed,
// every line magenta, host descriptions under her own, map
// current-tile buried by party markers, bare 'say' unknown.

function hero(name: string): Character {
  Rng.seed(41);
  const character = new Character();
  character.ChooseGender("female");
  character.ChooseName(name);
  character.ChooseRace("Human");
  character.ChooseClass("Fighter");
  character.GenerateStats();
  character.setAlignment("Neutral Good");
  character.setGod("Pelor");
  character.inventory.setCoins(new Coins(0, 0, 0, 100, 0));
  return character;
}

function loopback() {
  const sent: string[] = [];
  const channel: PeerChannel = {
    onMessage: null,
    onClose: null,
    send: (text: string) => { sent.push(text); },
    close: () => undefined,
  };
  return { channel, sent };
}

test("guest lines carry semantic styles, not all magenta", () => {
  const { channel } = loopback();
  const lines: { text: string; style?: Style }[] = [];
  const maps: unknown[] = [];
  new GuestPartySession(channel, {
    print: (text, style) => { lines.push({ text, style }); },
    onMap: (map) => { maps.push(map); },
  });
  const feed = (message: unknown) =>
    channel.onMessage?.(JSON.stringify(message));
  feed({ type: "log", from: "Erika", text: "hi" });
  feed({ type: "log", from: "", text: "The goblin swings." });
  feed({ type: "private", text: "You bought a potion." });
  feed({ type: "vote-started", action: "enter dungeon",
    proposerName: "Erika" });
  feed({ type: "map", map: { kind: "town", title: "Velior", cells: [] } });
  assert.equal(lines[0].style, Style.NPC);
  assert.equal(lines[1].style, Style.DEFAULT);
  assert.equal(lines[2].style, Style.DEFAULT);
  assert.equal(lines[3].style, Style.WARNING);
  assert.equal(maps.length, 1);
  assert.ok(parsePartyMessage(JSON.stringify(
    { type: "map", map: { cells: [] } })));
});

function worldHarness() {
  const town = new Town();
  town.name = "Partyton";
  town.layout = generateLayout(foundingSeed(town.name), 0);
  town.mayorProfile = dealMayor(town.name + "|0");
  town.featuresUpdated = true;
  town.applyLayoutAndMayor();
  town.ensureAnimals();
  const host = hero("Hosty");
  host.townTile = "gate";
  const sent: { to: string; message: any }[] = [];
  let world: PartyWorld;
  const session = new HostPartySession(
    { name: "Hosty", level: 1, className: "Fighter", race: "Human",
      gender: "female", hp: host.health.current,
      maxHp: host.health.max, armorClass: 10 },
    town.name,
    {
      print: () => undefined,
      onGuestCommand: (_n, command, major, guestId) => {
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
    queueHostCommand: () => undefined,
    persistHost: () => undefined,
  });
  async function join(name: string): Promise<string> {
    const character = hero(name);
    const channel: PeerChannel = {
      onMessage: null,
      onClose: null,
      send: (text: string) =>
        sent.push({ to: name, message: JSON.parse(text) }),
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
    const member = session.party.memberByName(name);
    assert.ok(member);
    return member.id;
  }
  return { town, host, session, world, sent, join };
}

test("guest map: current cell survives party markers, no duplicates", async () => {
  const h = worldHarness();
  const guestId = await h.join("Amy");
  // Host and guest share the gate tile.
  const view = await h.world.viewFor(guestId);
  assert.ok(view);
  const map = view.map as any;
  const coords = map.cells.map((c: any) => c.x + "," + c.y);
  assert.equal(new Set(coords).size, coords.length,
    "no stacked cells on one coordinate");
  const current = map.cells.filter((c: any) => c.current === true);
  assert.equal(current.length, 1);
  assert.match(current[0].label, /Hosty is here/);
  assert.ok(current[0].exits.length > 0, "current cell keeps exits");
  // No marker cell for the viewer themselves.
  assert.ok(!map.cells.some((c: any) =>
    c.kind === "party" && /Amy/.test(c.label ?? "")));
});

test("host moving pushes a fresh guest map without a view", async () => {
  const h = worldHarness();
  const guestId = await h.join("Amy");
  h.sent.length = 0;
  const gate = TownMap.byId("gate");
  const [, next] = [...TownMap.exits(gate).entries()][0];
  h.world.syncHostPosition({ zone: "town", tileId: next.id });
  const maps = h.sent.filter(s => s.message.type === "map");
  const views = h.sent.filter(s => s.message.type === "view");
  assert.ok(maps.length >= 1, "map update sent");
  assert.equal(views.length, 0, "no scene-clearing view for host move");
  const cells = maps[maps.length - 1].message.map.cells;
  assert.ok(cells.some((c: any) => /Hosty/.test(c.label ?? "")));
  assert.equal(h.world.positions.get(guestId)?.tileId, "gate");
});

test("bare say explains itself instead of unknown command", async () => {
  const h = worldHarness();
  const guestId = await h.join("Amy");
  h.sent.length = 0;
  await h.world.handleGuestCommand(guestId, "say", false);
  const privates = h.sent.filter(s => s.message.type === "private")
    .map(s => s.message.text as string);
  assert.ok(privates.some(t => /say <message>/.test(t)), privates.join("|"));
  assert.ok(!privates.some(t => /does not know/.test(t)));
});
