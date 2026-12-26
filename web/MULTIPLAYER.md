# Multiplayer prototype (0.8.0-alpha)

Friends-only peer-to-peer party play. The host's browser is
authoritative: it runs the world and rolls the dice. Guests bring
their character (name, level, class, race, HP, AC) into the host's
town, see the shared transcript, chat, and send commands that the
host engine runs as party input.

## How to play

- Host: title screen -> **host party** -> pick your character. You
  get an invite code (`ABCD-EFGH`) and an invite link
  (`/rpg/?party=ABCDEFGH`). Then you play in your town as normal;
  guests can join while you play.
- Guest: title screen -> **join party** -> pick the character who
  travels -> enter the code (or open the invite link). Your own
  save is never changed by visiting.
- In party: `party` lists members, `say ...` chats, `vote yes/no`
  votes, `revive <name>` tends a downed member (host-rolled
  medicine check). Guests type ordinary commands (`look`,
  `walk north`, `talk`) and they run on the host.

## Rules (Erika's design)

- **Downed, not dead.** In a party, dropping to 0 HP downs you.
  Death saves: d20, 10+ success, below failure, natural 20 revives
  at 1 HP, natural 1 is two failures. Three successes stabilise;
  three failures kill. Any healing revives. True death only on
  failed saves or a party wipe. This is wired into the host's
  permadeath path (dungeon, woods, town).
- **Major actions vote.** Moving the town, attacking/stealing from
  someone, entering the dungeon, deleting/resetting, and abandoning
  a run need a party vote. A vote only passes if the host votes
  yes; a host "no" vetoes immediately. The proposer counts as yes;
  otherwise yes must beat no (ties fail); votes time out after
  60 seconds, and a timeout without a host yes fails.

## Transport

WebRTC data channels, host <-> each guest (star). Signaling
(offer/answer/ICE exchange) uses the rohzek.com backend
(`POST/GET /api/v1/rpg-party/...`, in-memory rooms that expire, no
database table). Game traffic itself never touches the server.

If signaling is unreachable (standalone build, backend not deployed
yet), hosting falls back to manual copy-paste invite codes: host
sends an invite code, guest replies with a reply code, host pastes
it. One guest per code; repeat to add more.

STUN only, no TURN relay: some strict-NAT pairs may fail to
connect. The UI says so instead of pretending.

CSP: signaling is same-origin (`connect-src 'self'` already covers
it on rohzek.com). WebRTC itself is not governed by connect-src in
current browsers; no CSP change is needed for the prototype.

## Honest limits of the prototype

- Guests share the host character's viewpoint and commands: there
  is no separate avatar movement, per-guest position, or turn
  order. A guest character is present in the party (HP, downed,
  death saves tracked by the host) but does not independently
  walk, fight, or loot.
- Dungeon/woods co-op combat is not wired: guests see the shared
  transcript and can chat/vote, and the host's downed rules apply,
  but guests do not take combat turns. Guest commands queue as
  party input wherever the engine next reads a line in town;
  mid-combat guest commands wait.
- Guest HP/gear changes during a visit are not written back to the
  guest's save. The host validates and clamps guest snapshots
  (level 1-20, HP caps), but a friends-only prototype still trusts
  friends not to tamper.
- Host disconnect ends the party (no host migration). Rooms expire
  after 30 minutes of signaling inactivity; established data
  channels are unaffected.
