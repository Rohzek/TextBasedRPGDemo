# Account sync integration (coordinator / UI worker)

`src/sync/` is self-contained and unit-tested
(`tests/account-sync.test.ts`) and is wired into `src/main.ts`
(status/conflict via `src/ui/SyncUI.ts`). Export/import are
untouched and stay. The wiring below is what main.ts does.

## Wiring (main.ts, ~15 lines)

```ts
import { AccountSync, wrapSaveStorage } from "./sync/index.js";

// in start(), replacing the plain LocalStorageSaveStorage line:
const sync = new AccountSync({
	backing: window.localStorage,
	onStatus: (status) => {
		// UI: small toolbar indicator, e.g. reuse
		// #toolbar-status or a dedicated span.
		// status.state: guest|syncing|synced|pending|
		//   offline|conflict|unavailable|error
		// status.message is player-facing.
	},
	onConflict: async (conflict) => {
		// UI dialog (below). Return "local" | "account",
		// or undefined to decide later via
		// sync.resolveConflict(choice).
	},
	onAccountSaveApplied: (context) => {
		// "start" fires before RPGGame.main below, so no
		// reload is needed then. If it ever fires while
		// the game is running (conflict resolution, or a
		// reconnect reconcile), reload like import does:
		if (gameStarted) window.location.reload();
	},
});
Storage.current = wrapSaveStorage(new LocalStorageSaveStorage(), sync);
await sync.start();          // BEFORE RPGGame.main(...)
wireToolbar(seed);           // unchanged; export/import stay
window.addEventListener("storage", (event) => {
	if (event.key === "rohzek.apiKey"
		|| event.key === "rohzek.username") {
		void sync.refreshAuth();   // login/logout in another tab
	}
});
```

Notes:

- `start()` must be awaited before the game reads saves, so a
  download needs no reload. It never throws and never blocks
  play for long: guest = instant, offline = one failed fetch.
  If the UI prefers not to wait on a slow network, race it
  against a short timeout and treat a late download as
  reload-worthy via `onAccountSaveApplied` — but the simple
  await is the safe default (a save appearing under a running
  game is worse than a brief "Checking your account save…").
- Auth is read from the SPA's same-origin localStorage keys
  (`rohzek.apiKey` is the Bearer credential; `rohzek.sessionId`
  is not used). No login UI in the game: guests see the
  "log in on rohzek.com" status and play locally as before.
- Import replaces `rpg:` entries and reloads; the next
  `start()` sees local-changed/account-unchanged and uploads
  the imported save automatically. Export is unchanged (sync
  metadata is under `rohzek-rpg-sync:meta`, not `rpg:`, so it
  is never exported).

## Conflict dialog contract

`onConflict(conflict)` receives:

```ts
{
  kind: "both-changed" | "unknown-base" | "account-switch" | "concurrent",
  username: string,
  accountRevision: number,
  local:   { townName, characterName, characterLevel,
             characters: [{name, level}], runCount,
             entryCount, updatedAt },
  account: same | null,   // null: account has no save yet
}
```

Wording guidance:

- `both-changed` / `unknown-base` / `concurrent`: "This
  browser's save and your account save are different. Which
  do you want to keep?" Buttons: "Keep this browser's save"
  (`"local"`, uploads over the account save) / "Use my
  account save" (`"account"`, replaces this browser's save).
  Show town, character name/level, and updated times from
  the summaries.
- `account-switch`: the local save was last synced to a
  different account. Say so plainly: "This browser's save
  belongs to a different account. Upload it to
  {username}'s account, or start fresh here?" When
  `account` is null, `"account"` **clears the local save** —
  label that button "Start fresh (clear this browser's
  save)", never just "Use account save".
- Dismissing without choosing is safe: sync pauses, play
  continues locally, and the dialog can be re-offered from
  `sync.pendingConflictInfo` + `sync.resolveConflict()`.

## Defaults chosen (veto points for Erika)

1. First login with a local save and no account save uploads
   it automatically (claiming the guest save). If sync
   metadata names a *different* account, it conflicts
   instead — never a silent upload.
2. Different saves with no sync history conflict; timestamps
   never auto-decide.
3. Settings (`rpg:settings`) sync inside the bundle, exactly
   as export/import carries them.
4. Deleting every local entry does not delete the account
   save (no delete endpoint); it downloads back next visit.
   Deleting characters/town in-game still syncs, because
   other entries remain.
5. Autosync debounce 2 s; offline retries on reconnect, next
   change, or `sync.flush()` — no polling.
6. Bundle cap 512 KiB server-side (413); the status line
   then points at export/import, which still works.

## Save-loss safeguards (meaningful vs fresh)

A save is **meaningful** when it has `rpg:town` or any
`rpg:char:*` entry (`isMeaningfulSave`). Settings
(`rpg:settings`), NPC sheets, UI preferences, runs/backups
alone are a fresh browser, not a save. Town alone or a
character alone is still meaningful.

- `start()`: local non-meaningful + account meaningful
  downloads silently (phone standalone fresh storage logging
  in can never offer/erase the account save). Local meaningful
  + account non-meaningful/none uploads (first claim or
  recovery of a wiped account bundle), except account-switch,
  which stays an explicit conflict. Settings-only local + no
  account save creates no junk upload; settings ride along
  with the first meaningful bundle. Both meaningful still
  conflict explicitly when both changed / no common base
  (e.g. a fresh guest character vs a full account save).
  Dismissing the conflict dialog chooses nothing; the title
  screen shows "Resolve save conflict" to re-open it, and
  saves that differ hugely in progress/size get a warning
  line plus focus on the substantial side.
- Wipe guard: autosync/`flush()`/`flushOnUnload()` never PUT
  a non-meaningful bundle over a known meaningful account
  save (tracked as `lastSyncedMeaningful` in sync meta)
  without an explicit flag. The only explicit paths are
  conflict choice "local" and a confirmed import
  (`replaceEntries(entries, { explicitOverwrite: true })` +
  `flush({ explicitOverwrite: true })`, with a stronger
  confirm when the file has no town/character). Blocked
  uploads set a warning status and keep local/memory intact.
- Manage saves total wipe: deleting every character **and**
  resetting the town therefore does not silently sync - sync
  pauses with a warning and the next visit downloads the
  account save back. Deleting all characters while the town
  remains, or resetting the town while characters remain, is
  still meaningful and syncs as before. There is deliberately
  no silent "erase my account save" path; an explicit
  settings-only import is the way to replace it.
- Backup snapshot: the last meaningful synced/downloaded
  bundle (or the meaningful bundle flushed on unload) is kept
  under `rohzek-rpg-sync:last-meaningful-backup` (non-`rpg:`,
  so export/import/account-mode clearing never touch it).
  `sync.getBackupSnapshot()` returns entries/summary for
  recovery; the title screen shows "Export backup" only when
  a snapshot exists. A non-meaningful explicit overwrite never
  replaces the snapshot.
- Unload: `main.ts` calls `sync.flushOnUnload()` on
  `pagehide`, `beforeunload`, and visibility-hidden, and
  awaits it before quit-to-home navigation. The PUT uses
  fetch `keepalive` (with a plain-fetch fallback for bodies
  over the browser keepalive limit) and bypasses the debounce,
  so save-&-quit dungeon changes are not lost in the timer.
