# Multiplayer (0.9.0-alpha): independent movement

Friends-only peer-to-peer party play. The host's browser is
authoritative: it runs the world and rolls the dice. Guests bring
their whole character (the real save, validated and clamped
host-side) into the host's town and walk it independently.

## How to play

- Host: title screen -> **host party** -> pick your character. You
  get an invite code (`ABCD-EFGH`) and an invite link
  (`/rpg/?party=ABCDEFGH`). Then you play in your town as normal;
  guests can join while you play.
- Guest: title screen -> **join party** -> pick the character who
  travels -> enter the code (or open the invite link). You arrive
  where the host is, with your own position from then on.
- Guest commands: `north/south/east/west` (or `walk north`), `back`,
  `climb up/down`, `look`, `examine <thing>`, `shop`, `buy <item>`,
  `sell <item>`, `talk [to <npc>]`, `inventory`, `sheet`, `party`,
  `where`, `follow`, `split`, `join host`, `enter dungeon`,
  `revive <name>`, `use <potion>`, `equip <item>`, `save`,
  `say <chat>`, `vote yes/no`, `leave`, `help`.
- In combat, guests in the same tile/room as the host are prompted
  on their own initiative turn: `attack`, `heal`, `revive <name>`,
  `run` (withdraw). No answer in 90 seconds defaults to attack.

## Independent movement

- **Town is free.** Every player has their own tile, their own
  description (authored text, narrator re-voiced when the host has
  the AI narrator on), and their own discovered map with party
  markers showing where everyone is. The host sees guest markers
  and "Party here with you" lines too.
- **Dungeon is group movement by default.** Guests follow the host
  room to room. `split` asks for a party vote (host yes required);
  a split guest moves room to room alone with their own room
  descriptions. `join host` / `follow` rejoins for free.
- **Woods** guests follow the host (no independent woods wandering
  yet).

## Shared world, serialized

- Guest buy/sell/talk run on the host against the real finite
  stock, tills, and NPCs, one command at a time. If Rose has one
  potion left, the first buyer gets it and the second is told it
  sold out.
- **Opinion is per character.** Rose can be fond of the host and
  wary of a guest; prices follow the character at the counter.
  Guest opinions persist in the host's town save.
- **Writeback:** shopping, combat, healing, and leaving send the
  guest's updated save home, where their client writes it over
  their own character. Loot, wounds, purchases, and XP earned
  visiting are real. Death by failed death saves is real too.

## Rules (Erika's design)

- **Downed, not dead.** In a party, dropping to 0 HP downs you --
  host and guests alike, in town, woods, and dungeon combat.
  Death saves: d20, 10+ success, below failure, natural 20 revives
  at 1 HP, natural 1 is two failures. Three successes stabilise;
  three failures kill. Any healing revives. True death only on
  failed saves or a party wipe.
- **Major actions vote.** Moving the town, attacking/stealing from
  someone, entering the dungeon, splitting in the dungeon,
  deleting/resetting, and abandoning a run need a party vote. A
  vote only passes if the host votes yes; a host "no" vetoes
  immediately. The proposer counts as yes; otherwise yes must beat
  no (ties fail); votes time out after 60 seconds.

## Transport

WebRTC data channels, host <-> each guest (star). Signaling
(offer/answer/ICE exchange) uses the rohzek.com backend
(`POST/GET /api/v1/rpg-party/...`, in-memory rooms that expire, no
database table). Game traffic itself never touches the server.

Standalone uses the same short codes: it bounces signaling through
`https://rohzek.com/api` (CORS is enabled for Tauri origins on the
party endpoints only). If signaling is unreachable (backend not
deployed yet, offline), hosting falls back to manual copy-paste
invite codes, with copy buttons: host sends an invite code, guest
replies with a reply code, host pastes it. One guest per code;
repeat to add more.

STUN only, no TURN relay: some strict-NAT pairs may fail to
connect. The UI says so instead of pretending.

## Honest limits

- Guest town interactions cover movement, look/examine, Rose/Ben/
  market shopping, talk greetings, inventory/sheet, equip, potions,
  revive. Deeper services (Ali spell teaching, Elior banking,
  Mousey healing, inn rooms/storage, quests, cooking, retraining,
  refining, enchanting) are host-character only for now; guests
  can watch the shared transcript and chat.
- Guest combat turns are attack/heal/revive/run with their real
  weapon and AC. Guest spells, class features, throwables, and
  dice-popup rolls are not wired yet; the host rolls for guests.
- XP and loot from a fight land on the host character; guests keep
  their wounds, purchases, and anything they bought or used.
- A split guest who meets an enemy alone does not start their own
  fight yet (the room warns them; rejoin the party to fight).
- Host disconnect ends the party (no host migration). Rooms expire
  after 30 minutes of signaling inactivity; established data
  channels are unaffected.
- Friends-only trust: snapshots are clamped (level/HP), but a
  tampered client could still bring edited gear. Invite people
  you trust, same as a tabletop table.
