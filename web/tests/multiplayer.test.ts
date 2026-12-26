import assert from "node:assert";
import { test } from "node:test";

import { Party } from "../src/multiplayer/Party.js";
import {
  decodeManualSignal, encodeManualSignal, formatRoomCode,
  inviteLink, isMajorAction, normalizeRoomCode,
  parsePartyMessage, validateGuestCharacter,
} from "../src/multiplayer/Protocol.js";
import { GuestPartySession, HostPartySession } from "../src/multiplayer/PartySession.js";
import { SignalingClient } from "../src/multiplayer/Signaling.js";
import type { PeerChannel } from "../src/multiplayer/Transport.js";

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
});
