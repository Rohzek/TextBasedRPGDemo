import assert from "node:assert";
import { describe, test } from "node:test";

import { Party } from "../src/multiplayer/Party.js";
import {
  MAX_CHARACTER_JSON, PROTOCOL_VERSION,
  decodeManualSignal, encodeManualSignal, formatRoomCode,
  inviteLink, isMajorAction, normalizeRoomCode,
  parsePartyMessage, validateGuestCharacter,
} from "../src/multiplayer/Protocol.js";
import type { PlayerView } from "../src/multiplayer/Protocol.js";
import { GuestPartySession, HostPartySession } from "../src/multiplayer/PartySession.js";
import { SignalingClient } from "../src/multiplayer/Signaling.js";
import type { PeerChannel } from "../src/multiplayer/Transport.js";
import { IceCandidateQueue, SignalOrder, freshMessages }
  from "../src/multiplayer/Transport.js";

// 0.8.0-alpha multiplayer prototype: party/vote/downed state
// machine, wire protocol validation, manual invite codes,
// host/guest sessions over loopback channels, signaling client.

function party(): Party {
  const p = new Party({ id: "host", name: "Hosty", level: 3,
    className: "Paladin", race: "Human", hp: 20, maxHp: 20 });
  assert.equal(p.addGuest({ id: "g1", name: "Guesty", level: 2,
    className: "Rogue", race: "Elf", hp: 12, maxHp: 12 }), null);
  return p;
}

test("downed instead of death, heal revives, saves clear", () => {
  const p = party();
  const lines = p.applyDamage("g1", 99);
  assert.match(lines.join(" "), /DOWNED/);
  assert.equal(p.member("g1")?.status, "downed");
  assert.equal(p.member("g1")?.hp, 0);
  p.deathSave("g1", 5);
  assert.equal(p.member("g1")?.saveFailures, 1);
  p.applyHealing("g1", 4);
  assert.equal(p.member("g1")?.status, "conscious");
  assert.equal(p.member("g1")?.hp, 4);
  assert.equal(p.member("g1")?.saveFailures, 0);
});

test("death saves: nat20 revives, nat1 double fail, 3 fails kill, 3 successes stabilise", () => {
  const p = party();
  p.applyDamage("g1", 99);
  p.deathSave("g1", 20);
  assert.equal(p.member("g1")?.status, "conscious");
  assert.equal(p.member("g1")?.hp, 1);

  p.applyDamage("g1", 99);
  p.deathSave("g1", 1);
  assert.equal(p.member("g1")?.saveFailures, 2);
  p.deathSave("g1", 3);
  assert.equal(p.member("g1")?.status, "dead");

  const p2 = party();
  p2.applyDamage("host", 99);
  p2.deathSave("host", 10);
  p2.deathSave("host", 15);
  p2.deathSave("host", 12);
  assert.equal(p2.member("host")?.status, "stable");
});

test("damage while downed adds failures; wipe detection", () => {
  const p = party();
  p.applyDamage("g1", 99);
  p.applyDamage("g1", 3, true);
  assert.equal(p.member("g1")?.saveFailures, 2);
  assert.equal(p.isWipe(), false);
  p.applyDamage("host", 99);
  assert.equal(p.isWipe(), true);
  assert.equal(p.hasConsciousAlly("host"), false);
});

test("vote passes only with host yes; host no vetoes immediately", () => {
  const p = party();
  // Guest proposes, guest yes (proposer), host no -> veto.
  let vote = p.startVote("move town", "g1", 1000);
  assert.ok(vote);
  const resolved = p.castVote("host", false, 1001);
  assert.equal(resolved?.passed, false);
  assert.match(resolved?.reason ?? "", /Vetoed/);

  // Guest proposes, host yes -> passes 2-0.
  const p2 = party();
  vote = p2.startVote("enter dungeon", "g1", 1000);
  assert.equal(p2.castVote("host", true, 1001)?.passed, true);

  // Host proposes (host yes recorded), guest no -> tie fails.
  const p3 = party();
  vote = p3.startVote("attack Rose", "host", 1000);
  assert.equal(p3.castVote("g1", false, 1001)?.passed, false);

  // Timeout without host yes -> cannot pass.
  const p4 = party();
  vote = p4.startVote("move town", "g1", 1000, 5000);
  assert.equal(p4.tickVote(7000)?.passed, false);
  assert.match(vote?.reason ?? "", /host did not vote yes/);
});

test("party size, duplicate names rejected", () => {
  const p = party();
  assert.match(p.addGuest({ id: "g2", name: "Guesty", level: 1,
    className: "Bard", race: null, hp: 8, maxHp: 8 }) ?? "", /already/);
});

test("guest character validation clamps tampered snapshots", () => {
  const ok = validateGuestCharacter({ name: "Evil", level: 9999,
    className: "Rogue", race: "Elf", gender: "female",
    hp: 100000, maxHp: 100000, armorClass: 999 });
  assert.equal(ok?.level, 20);
  assert.equal(ok?.maxHp, 500);
  assert.equal(ok?.hp, 500);
  assert.equal(ok?.armorClass, 30);
  assert.equal(validateGuestCharacter({ name: "" }), null);
  assert.equal(validateGuestCharacter("nope"), null);
  assert.equal(validateGuestCharacter(null), null);
});

test("wire messages validated; junk dropped", () => {
  assert.equal(parsePartyMessage("not json"), null);
  assert.equal(parsePartyMessage({ type: "command", text: "look" })?.type, "command");
  assert.equal(parsePartyMessage({ type: "command", text: "" }), null);
  assert.equal(parsePartyMessage({ type: "vote", yes: "yes" }), null);
  assert.equal(parsePartyMessage({ type: "hello", protocol: 99,
    character: {} }), null);
});

test("major action classifier", () => {
  for (const c of ["move town", "yes move town", "enter dungeon",
      "attack Rose", "steal from Ben", "delete character", "abandon"]) {
    assert.equal(isMajorAction(c), true, c);
  }
  for (const c of ["walk north", "talk", "shop", "look", "buy potion",
      "say hello", "party"]) {
    assert.equal(isMajorAction(c), false, c);
  }
});

test("room codes and manual invite codes round-trip", () => {
  assert.equal(normalizeRoomCode("abcd-efgh"), "ABCDEFGH");
  assert.equal(normalizeRoomCode("ABCD-EFG0"), null); // 0 not in alphabet
  assert.equal(normalizeRoomCode("short"), null);
  assert.equal(formatRoomCode("ABCDEFGH"), "ABCD-EFGH");
  assert.match(inviteLink("https://rohzek.com/rpg/", "ABCDEFGH"),
    /party=ABCDEFGH/);
  const encoded = encodeManualSignal({ kind: "offer", sdp: "v=0 fake sdp" });
  assert.deepEqual(decodeManualSignal(encoded),
    { kind: "offer", sdp: "v=0 fake sdp" });
  assert.equal(decodeManualSignal("garbage"), null);
});

// Loopback channel pair for session tests.
function loopback(): [PeerChannel, PeerChannel] {
  const a: PeerChannel = { onMessage: null, onClose: null,
    send(text) { queueMicrotask(() => b.onMessage?.(text)); },
    close() { queueMicrotask(() => b.onClose?.()); } };
  const b: PeerChannel = { onMessage: null, onClose: null,
    send(text) { queueMicrotask(() => a.onMessage?.(text)); },
    close() { queueMicrotask(() => a.onClose?.()); } };
  return [a, b];
}

const flush = () => new Promise(resolve => setTimeout(resolve, 10));

test("host/guest session: hello, welcome, chat, command routing, vote", async () => {
  const hostLines: string[] = [];
  const guestLines: string[] = [];
  const commands: Array<[string, string, boolean]> = [];
  const host = new HostPartySession(
    { name: "Hosty", level: 3, className: "Paladin", race: "Human",
      gender: "female", hp: 20, maxHp: 20, armorClass: 16 },
    "Meadowhelm",
    {
      print: (t) => hostLines.push(t),
      onGuestCommand: (name, command, major) => {
        commands.push([name, command, major]);
        return true;
      },
    });
  const [hostSide, guestSide] = loopback();
  host.acceptGuest(hostSide);
  const guest = new GuestPartySession(guestSide,
    { print: (t) => guestLines.push(t) });
  guest.hello({ name: "Guesty", level: 2, className: "Rogue",
    race: "Elf", gender: "female", hp: 12, maxHp: 12, armorClass: 14 });
  await flush();
  assert.equal(host.guestCount(), 1);
  assert.equal(guest.townName, "Meadowhelm");
  assert.match(guestLines.join("\n"), /joined the party|Joined the party/);

  guest.chat("hi party");
  guest.command("walk north");
  guest.command("move town");
  await flush();
  assert.deepEqual(commands, [
    ["Guesty", "walk north", false],
    ["Guesty", "move town", true],
  ]);
  assert.match(hostLines.join("\n"), /Guesty: hi party/);

  // Vote: guest proposes, host must vote yes.
  const votePromise = host.runVote("move town", "guest-1");
  await flush();
  assert.match(guestLines.join("\n"), /VOTE/);
  host.hostVote(true);
  assert.equal(await votePromise, true);
  assert.equal(host.consumeApproval("move town"), true);
  assert.equal(host.consumeApproval("yes move town"), true);

  guest.leave();
  await flush();
  assert.equal(host.guestCount(), 0);
});

test("signaling client speaks the backend contract", async () => {
  const calls: Array<[string, string, any]> = [];
  const fetchFn = async (url: any, init: any) => {
    calls.push([init.method, String(url),
      init.body ? JSON.parse(init.body) : null]);
    const body = String(url).endsWith("/rooms")
      ? { Code: "ABCDEFGH", HostToken: "ht", ExpiresAt: "soon" }
      : String(url).includes("/join")
        ? { GuestId: "g1", GuestToken: "gt", HostName: "Hosty" }
        : String(url).includes("after=")
          ? { Messages: [{ Seq: 1, From: "g1", Kind: "join", Payload: "" }],
              Next: 1 }
          : {};
    return { ok: true, status: 200, json: async () => body };
  };
  const client = new SignalingClient({ fetchFn: fetchFn as any });
  const room = await client.createRoom("Hosty");
  assert.equal(room.code, "ABCDEFGH");
  const joined = await client.joinRoom("ABCDEFGH", "Guesty");
  assert.equal(joined.hostName, "Hosty");
  const polled = await client.pollSignals("ABCDEFGH", "ht", 0);
  assert.equal(polled.messages[0].kind, "join");
  assert.equal(calls[0][1], "/api/v1/rpg-party/rooms");
  const standalone = new SignalingClient({ fetchFn: fetchFn as any, standalone: true });
  await standalone.createRoom("Hosty");
  assert.equal(calls.at(-1)?.[1],
    "https://rohzek.com/api/v1/rpg-party/rooms");
});

// ------------------------------------------------------------------
// Protocol v2: independent movement (characterJson, per-guest views,
// private lines, combat prompts, writeback, party positions).
// ------------------------------------------------------------------

describe("protocol v2", () => {
  const baseCharacter = { name: "Guesty", level: 2, className: "Rogue",
    race: "Elf", gender: "female", hp: 12, maxHp: 12, armorClass: 14 };

  test("version is 2; characterJson passes through, oversized dropped", () => {
    assert.equal(PROTOCOL_VERSION, 2);
    const save = JSON.stringify({ name: "Guesty", hp: 12 });
    assert.equal(validateGuestCharacter(
      { ...baseCharacter, characterJson: save })?.characterJson, save);
    // Oversized or non-string: field dropped, character still valid.
    const oversized = validateGuestCharacter({ ...baseCharacter,
      characterJson: "x".repeat(MAX_CHARACTER_JSON + 1) });
    assert.ok(oversized);
    assert.equal(oversized.characterJson, undefined);
    assert.equal(validateGuestCharacter(
      { ...baseCharacter, characterJson: 42 })?.characterJson, undefined);
    assert.equal(validateGuestCharacter(baseCharacter)?.characterJson,
      undefined);
  });

  test("hello carries characterJson; v1 hello and huge raw rejected", () => {
    const save = "x".repeat(150_000); // > old 64k raw cap, < new caps
    const hello = parsePartyMessage(JSON.stringify({
      type: "hello", protocol: 2,
      character: { ...baseCharacter, characterJson: save } }));
    assert.equal(hello?.type, "hello");
    if (hello?.type === "hello") {
      assert.equal(hello.character.characterJson, save);
    }
    assert.equal(parsePartyMessage(JSON.stringify({
      type: "hello", protocol: 1, character: baseCharacter })), null);
    assert.equal(parsePartyMessage("x".repeat(300_001)), null);
    // Command/chat caps unchanged.
    assert.equal(parsePartyMessage(
      { type: "command", text: "x".repeat(501) }), null);
  });

  test("new host->guest messages validated lightly", () => {
    const view: PlayerView = { zone: "town", tileId: "inn",
      title: "The Inn", description: "Warm.\nVery warm.",
      exits: [{ direction: "north", to: "Square" }],
      present: ["Rose"], actions: ["look", "north"],
      hp: 9, maxHp: 12, map: { kind: "town", cells: [] } };
    const parsedView = parsePartyMessage(
      JSON.stringify({ type: "view", view }));
    assert.equal(parsedView?.type, "view");
    if (parsedView?.type === "view") {
      assert.equal(parsedView.view.description, "Warm.\nVery warm.");
      assert.deepEqual(parsedView.view.exits, view.exits);
      assert.deepEqual(parsedView.view.map, view.map);
    }
    assert.equal(parsePartyMessage({ type: "view", view: { zone: "town" } }),
      null);
    assert.equal(parsePartyMessage(
      { type: "private", text: "just for you" })?.type, "private");
    assert.equal(parsePartyMessage({ type: "private", text: "" }), null);
    const turn = parsePartyMessage({ type: "your-turn",
      prompt: "Your move.", options: ["attack", "flee"] });
    assert.equal(turn?.type, "your-turn");
    assert.equal(parsePartyMessage(
      { type: "your-turn", prompt: "?", options: "attack" }), null);
    assert.equal(parsePartyMessage({ type: "writeback",
      characterJson: "{}", note: "saved" })?.type, "writeback");
    assert.equal(parsePartyMessage({ type: "writeback",
      characterJson: "x".repeat(MAX_CHARACTER_JSON + 1), note: "" }), null);
    const positions = parsePartyMessage({ type: "party-positions",
      positions: [
        { id: "host", name: "Hosty", zone: "town", tileId: "inn",
          place: "The Inn" },
        { id: 7, name: "Junk" },
      ] });
    assert.equal(positions?.type, "party-positions");
    if (positions?.type === "party-positions") {
      assert.deepEqual(positions.positions, [
        { id: "host", name: "Hosty", zone: "town", tileId: "inn",
          place: "The Inn" }]);
    }
    assert.equal(parsePartyMessage(
      { type: "party-positions", positions: "nope" }), null);
  });

  test("party member position in snapshot and list text", () => {
    const p = party();
    assert.doesNotMatch(p.partyListText(), /at town/);
    p.setPosition("g1", "town", "inn");
    p.setPosition("nobody", "town", "inn"); // no-op, no throw
    assert.equal(p.member("g1")?.zone, "town");
    assert.equal(p.member("g1")?.tileId, "inn");
    assert.match(p.partyListText(), /Guesty.*at town\/inn/);
    const snapshotMember = p.snapshot().members.find(m => m.id === "g1");
    assert.equal(snapshotMember?.zone, "town");
    assert.equal(snapshotMember?.tileId, "inn");
  });

  test("session v2: joined/left hooks, guestId, per-guest sends", async () => {
    const joined: Array<[string, string | undefined]> = [];
    const left: string[] = [];
    const commands: Array<[string, string, boolean, string]> = [];
    const host = new HostPartySession(
      { name: "Hosty", level: 3, className: "Paladin", race: "Human",
        gender: "female", hp: 20, maxHp: 20, armorClass: 16 },
      "Meadowhelm",
      {
        print: () => {},
        onGuestCommand: (name, command, major, guestId) => {
          commands.push([name, command, major, guestId]);
          return true;
        },
        onGuestJoined: (guestId, character) => {
          joined.push([guestId, character.characterJson]);
        },
        onGuestLeft: (guestId) => left.push(guestId),
      });

    // Guest 1: hooks for everything. Guest 2: print-only fallback.
    const views: PlayerView[] = [];
    const writebacks: Array<[string, string]> = [];
    const turns: Array<[string, string[]]> = [];
    const seenPositions: string[][] = [];
    const guest1Lines: string[] = [];
    const guest2Lines: string[] = [];
    const [hostSide1, guestSide1] = loopback();
    const [hostSide2, guestSide2] = loopback();
    host.acceptGuest(hostSide1);
    host.acceptGuest(hostSide2);
    const guest1 = new GuestPartySession(guestSide1, {
      print: (t) => guest1Lines.push(t),
      onView: (view) => views.push(view),
      onWriteback: (json, note) => writebacks.push([json, note]),
      onYourTurn: (prompt, options) => turns.push([prompt, options]),
      onPositions: (positions) =>
        seenPositions.push(positions.map(p => p.id + "@" + p.tileId)),
    });
    const guest2 = new GuestPartySession(guestSide2,
      { print: (t) => guest2Lines.push(t) });
    guest1.hello({ ...baseCharacter, characterJson: "{\"name\":\"Guesty\"}" });
    guest2.hello({ ...baseCharacter, name: "Other" });
    await flush();
    assert.deepEqual(joined, [
      ["guest-1", "{\"name\":\"Guesty\"}"],
      ["guest-2", undefined],
    ]);
    assert.equal(guest1.guestId, "guest-1");

    // Private text reaches only its guest.
    assert.equal(host.sendPrivate("guest-1", "a secret for Guesty"), true);
    assert.equal(host.sendPrivate("guest-99", "nobody"), false);
    await flush();
    assert.match(guest1Lines.join("\n"), /a secret for Guesty/);
    assert.doesNotMatch(guest2Lines.join("\n"), /a secret/);

    // View: hook for guest 1, printed block for guest 2; host
    // party position recorded either way.
    const view: PlayerView = { zone: "town", tileId: "inn",
      title: "The Inn", description: "Warm and loud.",
      exits: [{ direction: "north", to: "Square" }],
      present: ["Rose"], actions: ["look"], hp: 9, maxHp: 12, map: null };
    assert.equal(host.sendView("guest-1", view), true);
    assert.equal(host.sendView("guest-2", { ...view, tileId: "square",
      title: "The Square" }), true);
    await flush();
    assert.equal(views.length, 1);
    assert.equal(views[0].title, "The Inn");
    assert.equal(guest1.lastView?.tileId, "inn");
    assert.match(guest2Lines.join("\n"),
      /The Square[\s\S]*Exits: north \(to Square\)[\s\S]*Present: Rose/);
    assert.equal(host.party.member("guest-1")?.tileId, "inn");
    assert.equal(host.party.member("guest-2")?.tileId, "square");

    // Positions broadcast reaches hooks and updates the party.
    host.broadcastPositions([
      { id: "host", name: "Hosty", zone: "town", tileId: "inn" },
      { id: "guest-1", name: "Guesty", zone: "dungeon", tileId: "3" },
    ]);
    await flush();
    assert.deepEqual(seenPositions, [["host@inn", "guest-1@3"]]);
    assert.equal(guest2.positions.length, 2);
    assert.equal(host.party.member("guest-1")?.zone, "dungeon");

    // Writeback: hook gets the save, note is printed.
    assert.equal(host.sendWriteback("guest-1", "{\"hp\":9}",
      "Your character was saved."), true);
    await flush();
    assert.deepEqual(writebacks, [["{\"hp\":9}", "Your character was saved."]]);
    assert.match(guest1Lines.join("\n"), /Your character was saved\./);

    // Combat prompt: next command is consumed, not routed.
    const actionPromise = host.requestGuestAction("guest-1",
      "A goblin lunges! Your move.", ["attack", "flee"], 5_000);
    await flush();
    assert.deepEqual(turns, [["A goblin lunges! Your move.",
      ["attack", "flee"]]]);
    assert.match(guest1Lines.join("\n"), /Options: attack, flee/);
    guest1.command("flee");
    assert.equal(await actionPromise, "flee");
    assert.deepEqual(commands, []);

    // Ordinary commands still route, with the guestId attached.
    guest1.command("walk north");
    await flush();
    assert.deepEqual(commands, [["Guesty", "walk north", false, "guest-1"]]);

    // Timeout and unknown guest both default to "attack".
    assert.equal(await host.requestGuestAction("guest-1",
      "Again!", ["attack"], 20), "attack");
    assert.equal(await host.requestGuestAction("guest-99",
      "Anyone?", ["attack"], 20), "attack");
    // A command after the timeout routes normally again.
    guest1.command("look");
    await flush();
    assert.equal(commands.length, 2);

    // Leaving mid-prompt resolves it and reports the departure once.
    const pendingPromise = host.requestGuestAction("guest-2",
      "Your move.", ["attack"], 5_000);
    await flush();
    guest2.leave();
    assert.equal(await pendingPromise, "attack");
    await flush();
    assert.deepEqual(left, ["guest-2"]);

    guest1.leave();
    await flush();
    assert.deepEqual(left, ["guest-2", "guest-1"]);
    assert.equal(host.guestCount(), 0);
  });
});


test("join hardening: early ICE queued, deduped, flushed in order", async () => {
  const applied: string[] = [];
  const queue = new IceCandidateQueue(async (c) => {
    applied.push(String(c.candidate));
  });
  await queue.add({ candidate: "a" });
  await queue.add({ candidate: "b" });
  await queue.add({ candidate: "a" }); // duplicate delivery
  assert.deepEqual(applied, []);
  assert.equal(queue.queuedCount, 2);
  await queue.markRemoteReady();
  assert.deepEqual(applied, ["a", "b"]);
  await queue.add({ candidate: "c" }); // after ready: immediate
  assert.deepEqual(applied, ["a", "b", "c"]);
});

test("join hardening: outbound signals keep order despite latency", async () => {
  const order = new SignalOrder();
  const sent: string[] = [];
  const slow = order.run(async () => {
    await new Promise(r => setTimeout(r, 20));
    sent.push("offer");
  });
  const fast = order.run(async () => { sent.push("ice"); });
  await Promise.all([slow, fast]);
  assert.deepEqual(sent, ["offer", "ice"]);
  // A failed send does not poison the chain.
  await assert.rejects(order.run(async () => { throw new Error("x"); }));
  await order.run(async () => { sent.push("answer"); });
  assert.deepEqual(sent, ["offer", "ice", "answer"]);
});

test("join hardening: freshMessages dedupes and orders by seq", () => {
  const msg = (seq: number) => ({ seq, from: "g", kind: "ice" as const,
    payload: "" });
  assert.deepEqual(
    freshMessages([msg(3), msg(1), msg(3), msg(2)], 1).map(m => m.seq),
    [2, 3]);
  assert.deepEqual(freshMessages([msg(1)], 1), []);
});
