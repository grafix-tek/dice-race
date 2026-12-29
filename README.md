# Dice Race

Dice Race is a static, browser-based dice game with two separate play modes:

1. **Multiplayer** is the primary experience and opens at the site root.
2. **Standalone Game** is the original digital scorecard, preserved at `standalone/` and reached from the hamburger menu.

The frontend is plain HTML, CSS and JavaScript. It has no build step, package manager, framework, or application server. GitHub Pages serves the files. Multiplayer game state is owned by the Cloudflare Worker and Durable Objects.

**Frontend version source:** `index.html` (`DRVersion.version`)  
**Backend version source:** live `/api/health` response  
**Production site:** https://dicerace.grafixtek.com/  
**Backend API:** https://dice-race-api.grafixtek001.workers.dev

This builds on the coordinated 2.1.0 gameplay release. It preserves the standalone scorecard and introduces immediate advancement previews, Tie handling, creator progress corrections, and a collapsible leaderboard. Real-device gameplay remains the acceptance path.

---

## 1. Repository layout

```text
dice-race/
│
├── index.html
├── CNAME
├── _headers             # Cloudflare development-only network policy
├── README.md
│
├── css/
│   ├── app.css
│   └── Casino-polish.css   # Experimental visual layer; optional HTML resource entry
│
├── js/
│   ├── app.js
│   ├── api.js
│   ├── environment.js  # Live-backend origin allowlist
│   ├── multiplayer.js
│   ├── simulator.js   # Isolated Development Environment game engine
│   ├── rulebook.js       # Dormant data-driven themed rulebook extension point
│   └── storage.js
│
├── assets/
│   └── images/
│       ├── dice-race-logo-transparent.webp  # Approved transparent master logo
│       ├── favicon-32.png
│       ├── apple-touch-icon.png
│       ├── golden-raceway-arena.svg
│       ├── golden-raceway-platform.svg  # Existing bulbs and animated gold rim
│       ├── golden-raceway-foreground.webp  # Approved bottom foreground artwork
│       ├── golden-raceway-arena-gold-edge-mask.png
│       ├── golden-raceway-foreground-gold-edge-mask.png
│       ├── icon-192.png
│       ├── icon-512.png
│       ├── icon-maskable-512.png
│       └── countdown/
│           ├── countdown-1.png through countdown-5.png
│           ├── countdown-orbit.png
│           └── countdown-sparkle.png
├── manifest.webmanifest
│
└── standalone/
    ├── index.html
    ├── css/
    │   └── style.css
    ├── js/
    │   ├── game.js
    │   ├── rounds.js
    │   └── storage.js
    └── assets/
        ├── share-qr.png
        └── dice-race-original.png (archival master; never referenced or modified)
```

### File responsibilities

| File | Responsibility |
|---|---|
| `index.html` | Multiplayer application shell and screens |
| `css/app.css` | Responsive multiplayer styling |
| `css/Casino-polish.css` | Casino styling and the approved blue countdown orbit; no global interaction sparkles |
| `js/app.js` | Screen rendering, forms, menus, confirmations, browser interactions and viewport-anchored countdown positioning |
| `js/api.js` | HTTP client for the Cloudflare Worker API; live origin only |
| `js/environment.js` | Shared fail-closed production origin policy, used by both entry pages |
| `_headers` | Cloudflare Pages response-header policy blocking external network requests in development |
| `js/multiplayer.js` | Session credentials, snapshots, actions, polling, reconnect and replay transfer recovery |
| `js/simulator.js` | Isolated Development Environment game engine; never calls the Worker or Durable Objects |
| `js/rulebook.js` | Dormant data-driven extension point for future themed Rules & Consent to Play editions |
| `js/storage.js` | Shared local browser storage and legacy migration |
| `assets/images/dice-race-logo-transparent.webp` | Approved transparent Dice Race master logo used in the multiplayer interface |
| `assets/images/favicon-32.png` | Browser tab/bookmark icon |
| `assets/images/apple-touch-icon.png` | iOS home-screen icon |
| `assets/images/icon-192.png`, `icon-512.png` | Android/Chrome install icons |
| `assets/images/icon-maskable-512.png` | Android adaptive/maskable install icon |
| `assets/images/golden-raceway-foreground.webp` | Approved lower foreground scene, including the original dice and illuminated floor ribbons |
| `assets/images/golden-raceway-arena-gold-edge-mask.png` | Gold-edge mask derived from the approved arena artwork for traveling contour highlights |
| `assets/images/golden-raceway-foreground-gold-edge-mask.png` | Gold-edge mask derived from the approved foreground ribbons for traveling contour highlights |
| `assets/images/golden-raceway-platform.svg` | Existing dice-platform artwork, including animated marquee bulbs and traveling rim glints |
| `assets/images/countdown/` | Gold countdown numerals, approved blue orbital energy texture, and restored sparkle/glint artwork |
| `manifest.webmanifest` | Web app identity, launch behavior, and install icons |
| `standalone/index.html` | Original standalone scorecard page |
| `standalone/css/style.css` | Standalone scorecard styling |
| `standalone/js/game.js` | Standalone gameplay and interface behavior |
| `standalone/js/rounds.js` | Original 31-round definitions |
| `standalone/js/storage.js` | Standalone progress and color persistence, with shared-key safeguards |
| `standalone/assets/share-qr.png` | Generic website QR code used by the standalone scorecard |
| `CNAME` | GitHub Pages custom domain |


### Frontend asset cache revisions

`index.html` owns the frontend asset URL helper (`DRVersion.asset(path)`) and the independent `cacheRevisions` counters. The helper identifies each resource category from its file path and adds only that category's revision to the URL. The frontend version (`DRVersion.version`) is displayed in the interface; it is deliberately not used as a global cache-busting value.

| Revision key | Automatically selected for | Bump this key when |
|---|---|---|
| `css` | `.css` files | Any frontend stylesheet changes |
| `js` | `.js` files | Any frontend JavaScript changes |
| `images` | General image files such as logos and icons | A general image asset changes |
| `countdown` | Files under `assets/images/countdown/` | Countdown artwork changes |
| `audio` | `.ogg`, `.mp3`, `.wav`, `.m4a` and `.aac` files | Sound assets change |
| `manifest` | `manifest.webmanifest` | The web app manifest changes |
| `other` | Any unclassified resource path | A resource type not covered above changes |

**Current revisions:** `css: "19"`, `js: "16"`, `images: "10"`, `countdown: "3"`, `audio: "1"`, `manifest: "1"`, `other: "1"`.

**Update procedure:** In `index.html`, increment only the relevant value in `cacheRevisions` (for example, change `css: "4"` to `css: "5"` after the next stylesheet edit). Leave every other category unchanged. Each category has its own counter; never alternate between old values or reuse a previous value. If a new asset type is introduced, add its extension/path detection and its own revision key. Load frontend files through `DRVersion.asset(path)` so the correct category is applied automatically.

A revision change takes effect when a device loads the updated `index.html`. Already-open pages do not update themselves; they must reload or reopen. The new category-specific URL makes the browser fetch that category again without needlessly invalidating unrelated categories.

### Three-dimensional countdown orbit

The approved Dec 25, 2026 visual reference is a glossy gold number with a steep electric-blue ellipse wrapping around its lower portion. Keep the orbit fixed across all five numerals, with its left side lower and its right side higher. The foreground crosses the gold where it naturally intersects; part of each wider numeral should extend below the arc. A narrow 1 may have little overlap; do not reposition the orbit for individual digits.

The countdown stage in `index.html` contains two copies of the existing blue energy texture in separate rear and front layers, plus a continuous blue ellipse beneath them to fill the texture's transparent breaks. `css/Casino-polish.css` projects the shared plane into an ellipse at −34 degrees and overlaps the rear/front clipping boundaries slightly so they cannot expose a dark seam, with the number sandwiched between the two halves. Only the energy texture rotates; the plane stays fixed. Pass 11 restores the six animated sparkle particles and three orbit glints around the blue ellipse; Pass 12 preserves them. During the countdown, `js/app.js` promotes the overlay to a direct child of `body` and positions it over the live dice-stage center. Its maximum stacking order keeps the number, orbit and sparkles above the Readiness panel, dice and other application UI on phones and desktops. The server still owns the countdown deadline; only its visual presentation and placement are changed.

### Golden Raceway animation architecture (current after Pass 12)

Random interaction sparkles and floating level-up particles remain removed. The countdown has its restored rotating orbit, six sparkle particles and three orbit glints; the continuous underlay and overlapping rear/front clips prevent dark seams. The platform SVG animates its original eleven bulbs in alternating on/off phases and carries three traveling rim glints. Narrow, low-glow artwork-derived highlights remain on the actual gold arena architecture and lower foreground swooshes; the checkerboard floor is excluded. The Level, Round, Readiness and Ready controls have no animated contour overlays. The winner screen uses falling gold confetti behind its text and controls; the trophy remains continuously visible and the approved winner screen is locked. No broad radial starburst or winner-ray layer remains.


Do not add `node_modules`, a Node/package-manager manifest (`package.json`), a build system, test harnesses, Wrangler configuration, Cloudflare credentials, or local-development scaffolding to this frontend repository. The static `manifest.webmanifest` is required for browser installation icons and is not a package-manager manifest.

The backend has its own repository and deployment. Do not copy backend source files into this frontend repository.

---

## 2. Product and navigation rules

### Primary landing screen

The site root is the multiplayer landing page. Its prominent actions are:

- **Create Game**
- **Join Game**

Do not put Standalone Game on the landing screen as a competing primary action.

### Standalone access

The hamburger menu contains **Play Standalone Game**. This opens `standalone/index.html`.

The standalone scorecard remains a separate application and does not require Cloudflare, an active multiplayer session, or an internet connection after the files have loaded. Keep it available as a fallback and preserve its independent gameplay. Its hamburger menu includes a Back to Multiplayer link to return to the site root.

### Multiplayer invitation

A session invitation contains only the public six-digit session ID:

```text
https://dicerace.grafixtek.com/?session=123456
```

A player can join by:

- Opening a session-specific QR code with the phone's camera.
- Opening a shared session URL.
- Entering the six-digit session ID manually.

The generic standalone QR image is not a multiplayer invitation. A multiplayer QR is generated for the current session only. It contains no player token.

The current implementation requests a QR image from `api.qrserver.com`. The encoded value is only the public join URL/session ID. If that service is unavailable, the six-digit number and copyable invitation URL remain available.

---

## 3. Multiplayer rules and authoritative state

The frontend is a client. The backend is authoritative.

- One game is one temporary GameSession Durable Object.
- A game supports 2–20 active players.
- Each player uses their own device and private player token.
- The backend controls cycles, round values, Done/Tie state, winner selection, creator corrections, departure handling, replay and history archival.
- The browser must not independently decide that a round advanced or that a player won.
- Do not add WebSockets unless the backend architecture is deliberately changed and approved. The initial integration uses HTTP polling.

### Session phases

The frontend recognizes these backend phases:

| Phase | Frontend behavior |
|---|---|
| `lobby` | Show invitation, roster, creator Start, player removal and creator Destroy |
| `playing` | Show the player's current combination or immediate next-round preview, leaderboard, Done, and eligible Tie |
| `finished` | Show normal or incomplete winner and replay/acknowledgement choices |
| `transfer_pending` | Show the Play Again connection screen while the replacement session activates |

The backend snapshot includes each active player's `currentRound`, `diceValues`, `done`, `tie`, `previewRound`, `previewDiceValues`, `outcome`, and `replayChoice`.

### Done, Tie, and immediate advancement

The first N−1 active players to submit Done advance. Each player immediately sees their next-round preview while the remaining player(s) finish. Once N−1 Done submissions are accepted, the backend atomically advances the shared cycle. There is no separate Ready action, inter-round results screen, or countdown. The non-advancing player repeats their current round.

Tie is available only to the final two unfinished players, and not when either is on their final winning round. Both must submit Tie for every active player to advance. If one player has submitted Tie and the other presses Done, the backend returns a confirmation requirement so the second player can choose Done or Tie. The first accepted Done on a player's Round 31 declares the winner immediately.

The creator can adjust any active player's individual progress one round forward or backward during play. These changes are server-authorized and immediately synchronized.

### Leave and removal

- Every active player has a visible **Leave Game** action.
- A creator can remove another active player.
- A creator cannot remove themselves; they use Leave Game.
- If the creator leaves, the backend transfers creator status to the earliest remaining active player.
- A removed player's credentials are revoked. The player remains in the permanent history roster with their departure status and round.
- If only one active player remains after a departure/removal, that player is declared the incomplete winner at their actual current round. The game is archived as incomplete, offers no replay, and closes after acknowledgement/timeout.
- The creator can destroy the session for everyone.

The frontend should confirm destructive actions and explain that removal preserves the player's participation in the eventual history record.

### Replay / Play Again

Normal completed games offer each player an independent Continue/Leave choice. At least two players must choose Continue. The replay decision window is 15 minutes from winner declaration.

The backend deliberately creates a new session for replay. It does not reset or reuse the old Durable Object.

The replay ticket is private and contains:

- `transferId`
- `candidateSessionIds`
- `nextPlayerToken`
- `recoveryDeadline`

Mandatory client behavior:

1. Receive the authenticated `replayTicket` from the finished-game snapshot.
2. Before submitting Continue, persist the ticket and continuation intent locally.
3. Submit `{ "choice": "continue", "transferId": "..." }` with the original player token.
4. Keep the ticket and old credentials until the destination is recovered.
5. Continue polling the source while other players are deciding.
6. When the source reports transfer pending or disappears, authenticate against the known destination/candidate IDs using `nextPlayerToken`.
7. Treat a destination `202` as pending activation, not failure.
8. Save the new session ID/token only after a valid authenticated destination response.
9. Clear old credentials and replay ticket only after the replacement is recovered.
10. Do not expose the ticket or either player token in a URL, QR code, log, visible diagnostic, or source control.

A 401/404 for one candidate is not proof that the whole transfer failed. A 404 can mean that the authorized destination has not yet been allocated. Retry with backoff and respect `recoveryDeadline`. Avoid continuous candidate sweeps.

Incomplete games do not offer Play Again. Their remaining winner acknowledges the incomplete result and returns to the menu.

---

## 4. HTTP API contract

Base URL:

```text
https://dice-race-api.grafixtek001.workers.dev
```

Protected requests use:

```http
Authorization: Bearer <playerToken>
```

The frontend currently uses these routes:

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Service health/version |
| POST | `/api/sessions` | Create a lobby |
| GET | `/api/sessions/{S}` | Public summary or authenticated snapshot |
| POST | `/api/sessions/{S}/join` | Join a lobby |
| POST | `/api/sessions/{S}/reconnect` | Reconnect with saved token in JSON body |
| POST | `/api/sessions/{S}/start` | Creator starts the game |
| POST | `/api/sessions/{S}/done` | Mark current cycle Done |
| POST | `/api/sessions/{S}/tie` | Submit a tie for the current cycle |
| POST | `/api/sessions/{S}/adjust-player-progress` | Creator adjusts one player by one round |
| POST | `/api/sessions/{S}/leave` | Voluntarily leave or acknowledge an incomplete result |
| POST | `/api/sessions/{S}/remove-player` | Creator removes another active player |
| POST | `/api/sessions/{S}/destroy` | Creator destroys the session |
| POST | `/api/sessions/{S}/play-again` | Record Continue/Leave replay choice |

`S` is the six-digit session ID.

Every POST action sends a JSON object, including actions with no fields (`{}`).

Done and Tie require:

```json
{
  "gameId": "the-game-id-from-the-visible-snapshot",
  "cycle": 1
}
```

The frontend does not call internal transfer or history endpoints. Those are private Durable Object binding operations. Tie uses the same visible `gameId` and `cycle` fields as Done. A Done request may include `confirmTieConflict: true` after the pending-Tie choice dialog. Creator progress correction sends `{ "playerId": "<target UUID>", "direction": 1 }` or `-1`.

### Polling

The first implementation uses one authenticated GET snapshot poll. It does not send separate presence requests.

Current client intervals:

| Phase | Poll interval |
|---|---:|
| Lobby | 4 seconds |
| Playing | 1.8 seconds |
| Finished | 3 seconds |
| Transfer recovery | Exponential retry, capped at 12 seconds |

The leaderboard remains collapsed by default, remembers its local state during a round, and automatically collapses when the backend advances the shared cycle.

---

## 5. Browser storage, migration and credentials

The shared canonical localStorage key is:

```text
dice-race
```

The legacy key is:

```text
dice-race:v1
```

The JSON schema version remains `1` so the original standalone v1.1.2 scorecard can continue reading its saved progress and color preferences.

The shared record contains the standalone fields:

- `schemaVersion`
- `round`
- `started`
- `remember`
- `primaryColor`
- `secondaryColor`

It can also contain managed-game fields:

```json
{
  "managed": {
    "sessionId": "123456",
    "playerToken": "64-character-private-token"
  },
  "pendingReplay": {
    "sourceSessionId": "123456",
    "ticket": {},
    "choice": "continue",
    "knownDestinationId": null,
    "savedAt": 0
  }
}
```

The example values are illustrative only. Never hardcode them.

### Storage rules

- Keep the canonical key `dice-race`.
- Migrate `dice-race:v1` only after writing and reading back a verified canonical value.
- A valid canonical value takes precedence over legacy values.
- Do not overwrite an unknown/newer schema automatically.
- Standalone writes must preserve managed fields it does not own.
- Managed-game writes must preserve standalone progress and color preferences.
- When a session genuinely ends, clear managed credentials only. Preserve standalone preferences and progress.
- Before Delete All Stored Data clears the shared key, best-effort send authenticated Leave. The local clear must still work if the API is offline.
- Never put tokens in URLs, QR codes, logs, HTML attributes, or source control.

The standalone storage adapter was adjusted only to preserve unknown/shared fields during its normal saves and to make Delete All Stored Data best-effort leave a managed session before clearing. The original standalone game behavior remains separate.

---

## 6. Standalone scorecard preservation

The standalone app was supplied in the repository snapshot with an old README label of v1.1.1, while its actual `index.html` and game script identify the corrected v1.1.2 baseline. The code itself is the source of truth for the preserved application.

The standalone application is kept under `standalone/` with its existing HTML, game logic, round definitions, CSS and QR asset, organized into dedicated `js/`, `css/` and `assets/` folders.

The site uses a transparent 640 px WebP logo for in-page display, with a subtle white outline around the rounded-square artwork for contrast on dark backgrounds. The web app manifest supplies standard 192 px and 512 px Android/Chrome icons plus a maskable icon. The root page also declares a 32 px favicon and 180 px Apple touch icon. The original high-resolution dice-race-original.png is retained under standalone/assets/ as an archival master only; it must never be resized, optimized, referenced by the application, or overwritten. Chrome on Android can use the manifest artwork when the user adds/installs the site on the home screen; ordinary browser bookmarks use the favicon.

Preserved behavior:

- 31 rounds and ten dice per round.
- Manual Next/Back progression.
- New Game and Continue Game.
- Saved progress and Remember Progress.
- Dice color preferences and live preview.
- Corrected face-value color rule: rounds 1–6 are all primary; afterward 6/4/2 are primary and 5/3/1 are secondary.
- The two selected colors cannot match.
- Printed paper scorecard remains neutral white/gray regardless of screen colors.
- Fullscreen, screen wake lock, portrait/landscape layouts and QR sharing.
- Delete All Stored Data confirmation and app-specific local data cleanup.

The standalone route does not load the multiplayer JavaScript or require the backend.

Do not merge the standalone round controls into the multiplayer state machine. They are intentionally independent modes.

---

## 7. Permanent game history

The backend's separate `GameHistory` Durable Object stores completed and incomplete game records in its stable history namespace.

The frontend does not expose a public history endpoint or history-management screen. This is intentional. History remains backend-owned and survives temporary GameSession destruction.

Departure/removal records include the player's status and round at departure. Do not clear or delete permanent history during ordinary session cleanup.

---

## 8. Deployment

The frontend is static. The live site deploys through GitHub Pages from `main`; the separate development site deploys through Cloudflare Pages from `development`. Both use the same repository and frontend source files.

- Repository: `grafix-tek/dice-race`
- Branch: `main`
- Custom domain file: `CNAME`
- Custom domain: `dicerace.grafixtek.com`
- No build command.
- No package install.
- No Cloudflare Worker deployment is triggered by this frontend repository.

The backend is deployed separately from `grafix-tek/dice-race-api`.

### Development environment and isolation (2026-12-27)

- Recovery checkpoint: tag `v2.2.5-2026-12-25-pre-casino-redesign`, commit `81982a4` (both branches started here).
- Cloudflare Pages project `dice-race-dev`: https://dice-race-dev.pages.dev/; primary branch `development`, automatic deployment enabled, other branch previews disabled. No build command, output at repository root, no additional DNS record.
- Commit development changes only to `development`; merge approved changes into `main` to release. GitHub Pages continues to serve the existing production CNAME. No backend deployment is required for this work.
- `js/environment.js` permits real backend requests only from the exact origin `https://dicerace.grafixtek.com`. Other origins (including all Pages deployment URLs, localhost, file URLs and unknown hosts) fail closed. `js/api.js`, `js/storage.js` and `standalone/js/storage.js` all enforce this before any real API request. Both HTML entry pages load the shared policy. Production's existing API endpoints and storage keys are unchanged.
- The Cloudflare Pages root `_headers` file adds a restrictive Content-Security-Policy to every static route: same-origin connections and assets, inline scripts/styles required by the existing frontend, no external forms, frames or objects. This independently blocks cross-origin backend requests even if a future caller forgets the JavaScript check. The external QR image service is also blocked in development; development lobbies hide invitation UI and never generate real invitation URLs. GitHub Pages does not interpret `_headers` as response headers. If production hosting ever moves to Cloudflare Pages, review the hosting-specific policy before moving it.
- Browser storage is separated by origin, so development and live sessions/preferences cannot share localStorage. Multiplayer and standalone still share their existing key within each individual origin. A development host must never read/copy production credentials.
- Non-production origins provide local player-count game setup instead of real Create/Join. The interface uses the same production-facing labels and contains no environment-only badges, notices, or explanatory messages. It ignores invitation session parameters and skips auto-reconnect. Standalone remains usable locally.
- `js/simulator.js` is loaded only when the current origin is not the exact production origin. The shared `js/app.js` and existing gameplay screens render its local session snapshots; the real `js/multiplayer.js` adapter remains selected only in Production. Choose 2–20 total players (including the local player); the remaining players receive unique fictional names and automatically Ready Up and play. Development players can be paused/resumed from the game menu. This engine does not call `fetch`, the Worker, Durable Objects, or persistent game-history endpoints, and it does not create real invitations or history records. If the Development Environment engine fails to load, the app fails visibly rather than falling back to the production backend.
- The initial pre-isolation Cloudflare deployment (`d5591e29`, commit `81982a4`) was deleted from this Pages project. A public Pages URL is not private; access restrictions are separate from request isolation. Browser-side restrictions prevent accidental calls from our frontend, not arbitrary third-party requests to a public API.
- `standalone/index.html` explicitly versions the shared `environment.js` script. When that file changes, increment its `?js=` revision there too. Other standalone resources keep their historical URLs unless they change.
- No production gameplay rules, backend API contract, countdown artwork, sparkle behavior, or displayed game version changed. The Development Environment uses the same gameplay state transitions as backend version 2.2.2: the initial round and every later round require every active player to Ready Up; only after all players are ready does the five-second countdown begin. Normal rounds resolve when N−1 players submit Done. Tie is available only to the final two unfinished players before Level 31; if both submit Tie, every player advances. A player at Level 31 wins immediately on Done. Pending Done does not advance a player's stored level until the round resolves, and creator corrections follow the backend's current/previous-round undo and progress-adjustment rules. Development opponents Ready Up automatically and then act automatically; the local player must still press Ready. The Development Environment is isolated from Production and keeps all game state in memory.

### Before replacing the repository

1. Extract the supplied frontend package completely.
2. Confirm that `index.html`, `CNAME`, `css/`, `js/`, `assets/` and `standalone/` are at the repository root level.
3. Preserve the existing repository's `CNAME` value `dicerace.grafixtek.com`.
4. Replace the old root standalone files with the new structure. The standalone copies now live under `standalone/`.
5. Remove obsolete root copies of `game.js`, `rounds.js`, `storage.js`, `style.css`, `share-qr.png`, and the short placeholder README. Do not delete the copies under `standalone/`.
6. Commit the replacement as one coherent change if using a web editor that can stage the whole tree before committing.

Do not upload the ZIP file itself as a site asset. GitHub Pages needs the extracted directory structure.

---

## 9. Live acceptance checklist

The frontend is not production-accepted until it has been deployed and tested on independent devices.

### Landing and navigation

- [ ] Root landing prominently offers Create Game and Join Game.
- [ ] Standalone Game is only available from the hamburger menu.
- [ ] Standalone opens and plays without backend connectivity.
- [ ] Existing standalone progress and colors survive deployment/migration.

### Create and join

- [ ] Create a lobby with a first name.
- [ ] Confirm six-digit session ID and session-specific QR.
- [ ] Copy the session number and invitation URL.
- [ ] Join from a second device by QR/link.
- [ ] Join from a third device by manually entering the number.
- [ ] Test duplicate names, invalid names, invalid IDs, full lobby and already-started lobby.

### Lobby and permissions

- [ ] Creator sees Start only when at least two active players exist.
- [ ] Noncreator cannot start or destroy.
- [ ] Creator can remove another player.
- [ ] Removed player is disconnected and cannot reconnect with the revoked token.
- [ ] Creator leaving transfers creator status to the next active player.
- [ ] Destroy Game disconnects all participants.

### Full game

- [x] Game begins immediately after creator starts it.
- [ ] Dice and round values match on every device.
- [ ] Done is disabled after the player's Done action.
- [ ] N−1 Done threshold resolves the round.
- [ ] Advanced players move forward; the non-Done player repeats.
- [x] N−1 Done submissions resolve the round without Ready or countdown.
- [ ] Round 31 first eligible Done declares the winner.
- [ ] Permanent history is archived.

### Departures and incomplete winner

- [ ] Voluntary Leave works during lobby and active play.
- [ ] Creator removal works during active play.
- [ ] Other players continue without waiting for the departed player.
- [ ] Departure details remain in permanent history.
- [ ] One remaining active player becomes incomplete winner at their actual round.
- [ ] Incomplete result offers acknowledgement, not Play Again.
- [ ] Acknowledgement ends the temporary session.

### Reconnect and replay

- [ ] Reload an active game on the same device and reconnect.
- [ ] Reconnect after temporary network loss.
- [ ] Each player can choose Continue or Leave independently after a normal win.
- [ ] Fewer than two continuing players does not create a replacement session.
- [ ] Continuing players reach one new session with fresh credentials.
- [ ] Refresh during replay decision and transfer recovers correctly.
- [ ] Old session lookup is rejected after source destruction.
- [ ] New session remains playable after transfer.
- [ ] Replay credentials never appear in the URL or QR.

### Cleanup and storage

- [ ] Leave and destroy clear local managed credentials.
- [ ] Standalone progress/preferences remain after a normal multiplayer session ends.
- [ ] Delete All Stored Data best-effort leaves, then clears the shared Dice Race storage keys.
- [ ] No test-only routes, tokens or helper files are deployed.

---

## 10. Maintenance boundaries

Do not change the following without an explicit design decision:

- The six-digit session ID format.
- The backend's authoritative Done/Tie, creator adjustment, and winner rules.
- The 15-minute replay decision window and bounded recovery deadline.
- The separate permanent GameHistory object.
- The shared `dice-race` localStorage key and verified legacy migration.
- The standalone scorecard's independent/offline behavior.
- The hamburger-menu-only location for Standalone Game.
- The lean static deployment architecture.

If the backend API changes, update this README and `js/multiplayer.js` together. The current visual update preserves the existing backend API contract.


## Release notes: 2.1.0

- Removed the separate Ready action, inter-round results screen, and synchronized countdown. Gameplay begins immediately after Start; each accepted Done previews the player's next combination, and the N−1 threshold advances the shared cycle atomically.
- Added the red Tie action, available only to the final two unfinished players and disabled for a final winning decision. A pending Tie followed by Done requires the second player to choose Done or Tie.
- Added creator-only progress adjustment controls, moving any active player one round forward or backward.
- Added a collapsible leaderboard that stays in its chosen state during the round and automatically collapses at the next shared cycle.
- Added `js/rulebook.js` as a dormant data-driven extension point for future themed Rules & Consent to Play editions. No editions or rulebook content are enabled in this release.
- Frontend and backend versions are synchronized at `2.1.0`.

## Release notes: 2.1.1

- Fixed overlapping multiplayer status messages by giving each message the full panel width.
- Removed the duplicate pending-Tie status message.
- Backend remains 2.1.0; no game rules or standalone changes.

## Visual feedback and version management

- Individual progression is called Level; shared progression is called Round. API fields retain their existing names.
- A confirmed increase in the displayed level triggers a golden full-screen starburst; a confirmed shared cycle increase triggers the blue perimeter and angled NEW ROUND announcement. Both may coexist; repeated snapshots do not replay effects, and initial/reconnected page loads establish a baseline. Reduced-motion settings use a gentler effect.
- Leaderboard progress uses the same font size as names.
- The single current frontend release value is in the inline `DRVersion` initializer in `index.html`. The entry page derives all versioned asset URLs and frontend version labels from that value. Update only that literal for subsequent frontend releases. The manifest itself is versioned by the entry page; unchanged manifest icon files use stable paths without separate release literals.
- About Dice Race fetches the actual backend version from `/api/health` when opened; an unsuccessful request displays Unavailable.
- For incremental ZIPs, copy individual files into their matching repository paths; never replace an entire folder with a partial update.
- No gameplay, standalone, or themed rulebook content changes.

### Gameplay presentation refinements

- Suppress obsolete create/join lobby announcements outside the lobby while retaining actual errors and gameplay notices.
- Give the angled NEW ROUND announcement a gold background with dark navy lettering; retain the existing blue perimeter and fade animation.
- Match the advancement-count message above the progress bar to the leaderboard player text size.

- Display the current shared Round number alongside the player count, independently of the individual Level.

### Gameplay status refinement

- Leave the personal status line blank during normal play while reserving one line of space. Retain advancement preview and pending-Tie messages at the same font size as the advancement count and leaderboard player text.

### Golden Raceway — artwork pass 01 (Development Environment)

Portrait-first arena artwork, gold-trimmed score and action controls, official transparent logo, and a decorative dice platform. The primary/secondary dice settings and existing countdown, overlays and game rules are retained. The brief round-opening dice movement is cosmetic only. Development indicators remain environment-controlled. CSS/JS/images cache revisions: 6/7/2. The prior commit is the full rollback point.


### Golden Raceway — artwork pass 03 (Development Environment)

Pass 02 was not deployed; this update replaces Pass 01 directly. The arena uses high-resolution raster artwork (an optimized WebP embedded inside the existing `golden-raceway-arena.svg` filename to avoid orphaned assets). The live controls and dice remain independent of the scene. A single portrait stage is used on phones, tablets, desktops and rotated screens, with blurred decorative side fill on wider displays. Smaller screens scroll instead of shrinking fonts. Fullscreen portrait lock is attempted only where supported by the browser; gameplay remains available if unsupported. Round announcements are anchored to the dice field and completion/round-over/countdown banners do not compete. Existing color settings, countdown timing, production backend selection, standalone and game rules are unchanged. CSS/JS/images cache revisions: 7/8/3.


### Golden Raceway — artwork pass 05 (Development Environment)

Supersedes deployed Pass 03 directly; no Pass 04 deployment. The approved raster scene is split into an upper arena and a separately anchored lower foreground strip (original dice, ribbons, sparkles and floor reflections). Both preserve their native aspect ratios. The foreground follows the stage bottom, with dynamic viewport minimum height and space reserved below controls; short viewports can scroll. Existing arena filename retained; one new foreground WebP is required. No gameplay, JavaScript, backend or standalone changes. CSS/images cache revisions: 8/4.


### Golden Raceway — artwork pass 06 (Development Environment)

Adds a slow gold-rim glow, staggered glints on the header, scoreboard, leaderboard, active action button, dice platform and existing foreground lights. CSS-only, non-interactive decorative layers; reduced-motion preferences disable the new effects. Pass 05 scene assets, layout, fonts, game logic, audio, backend and standalone remain unchanged. CSS cache revision: 9; all other cache categories unchanged.


Pass 06 revised adds subtle gold pulse/glint effects and a redesigned Golden Raceway winner celebration screen.


## Golden Raceway Pass 07

Pass 07 builds on the revised Pass 06 visual package. It adds a trophy-only winner mark with continuously rotating gold rays, a traveling glow that follows the lower foreground swooshes, a continuous header-line gleam, stronger ongoing gold trim pulses, and alternating bright/soft marquee lighting across the existing dice platform bulbs. These are decorative-only changes; game rules, player state, backend behavior, layout structure, and sound are unchanged. The CSS cache revision is incremented to 11.


## Golden Raceway Pass 08

- Stabilizes mobile menus and dialogs by preventing gameplay viewport fitting while a modal, dialog, or menu is open, then recalculating after it closes.
- Clips interaction sparkles to the visible viewport and keeps their scatter inside the screen edges so they cannot create horizontal page overflow.
- Replaces the approximate footer light strokes with a glow layer masked to the actual gold and blue ribbon pixels in the approved foreground artwork. The existing foreground image remains unchanged and keeps its filename.
- Replaces the rotating circular winner fan with irregular, varied gold beams and a soft central glow. The trophy remains visible and gently brightens without fading out.
- No game rules, backend behavior, player progress, or sound behavior changed.
- Pass 08 introduced `assets/images/golden-raceway-foreground-glow-mask.png` and `assets/images/golden-raceway-winner-rays.svg`; both experimental assets were retired in Pass 10 after the lighting and winner rays were rebuilt. The approved foreground image and its filename remain unchanged.


### Golden Raceway Pass 09 — stability

Based on the full deployed Pass 08 development archive. Countdown and Round Over are anchored to the dice stage with fixed numeral geometry. Removed per-render gameplay zoom and forced scrolling; unchanged screens and dice retain their DOM. Player administration rows reconcile by ID. Menu and dialog taps do not emit action sparkles; background lighting pauses while an overlay is open. No engine, backend, logo, artwork, sound or standalone changes. CSS revision 13, JS revision 10.


## Golden Raceway Pass 10

Pass 10 preserves the Pass 09 stability baseline and changes only visual animation and asset organization. The countdown is moved to a body-level fixed overlay with the highest application stacking priority and is centered over the dice-stage rectangle. Random interaction sparkles and floating level-up sparkle particles are removed. Marquee lighting animates the platform's original bulbs in alternating hard on/off phases; the original gold platform rim carries three moving highlights. Gold-edge masks derived from the actual arena and foreground artwork power simultaneous contour sweeps. The winner screen uses independently animated irregular rays behind a trophy that remains visible. No game rules, backend behavior, player progress, sound behavior, or standalone gameplay changes. CSS revision 14, JS revision 11, images revision 6, countdown revision 2. See the separate Pass 10 asset audit for its image inventory and confirmed removals.

### Golden Raceway Pass 11

Pass 11 refines the Pass 10 lighting without changing the approved artwork or game rules. Arena and foreground gold-edge masks are narrowed to fine centerline traces; contour sweeps run at half speed with reduced glow and narrower highlight bands. Animated contours are removed from the Level, Round, Readiness and Ready controls. The original dice-platform marquee bulbs and rim glints remain unchanged. The countdown restores its rotating blue orbit, six traveling sparkles and three orbit glints while retaining the body-level, highest-priority overlay and dice-stage centering. The winner starburst is removed and replaced with independently falling gold confetti behind all winner text and controls. The unwanted Development start notice and Play Again decline notices are suppressed; no replacement messages are added. No backend API, gameplay rules, player progress, sound behavior, or standalone gameplay changes. CSS revision 15, JS revision 12, images revision 7, countdown revision 3.


### Golden Raceway Pass 12

Pass 12 refines only the Development Environment presentation. The game-screen “DEVELOPMENT · Isolated” badge and its spacing are removed; the redundant “Everyone must be ready.” helper line is removed and its empty space collapses. The gameplay dice pips are larger, use a 7×7 placement grid, and sit farther inward in conventional positions. At the transition from the five-second countdown to active play, the existing ten player-colored dice roll in together from the left, tumble into a compact cluster, bounce, and snap into the two-row formation over approximately 820 ms; no replacement dice artwork or external animation library is used. The countdown keeps its orbit rotation and sparkles; a continuous blue underlay fills the source texture's open section and a small rear/front clip overlap prevents dark joins. Gold contour highlights are narrowed and softened, and the arena mask is trimmed below the checkerboard-floor transition; the lower foreground swoosh contour remains. The approved winner page is unchanged. No backend, game rules, player state, sound, standalone gameplay, or Production Environment changes. CSS revision 16, JS revision 13, images revision 8, countdown revision 3.


### Golden Raceway Pass 13 — gameplay background and countdown cleanup

Pass 13 supersedes the Pass 12 dice entrance animation. The new-round dice toss/cluster animation is removed completely; the next hand remains visible continuously while players wait and through the countdown. The extra static blue countdown orbit underlay is removed. The original animated orbit and sparkles remain, with the lower-left and upper-right orbit glints repositioned to sit over the two visible seam locations. During active gameplay only, a CSS layer masks the fixed checkerboard floor embedded at the bottom of the main arena raster; the separate bottom-anchored foreground retains the only visible checkerboard floor, decorative dice, swooshes and sparkles. The winner screen and its approved trophy/confetti presentation are unchanged. No image assets were added, replaced, or deleted. No backend, game rules, player state, sound, standalone gameplay, or Production Environment changes. CSS revision 17, JS revision 14; image and countdown revisions unchanged.


### Golden Raceway Pass 14 — clean background and lobby hierarchy

Pass 14 starts from the freshly supplied repository archive. The duplicate checkerboard floor is removed directly from the embedded raster inside `assets/images/golden-raceway-arena.svg`; the separate sliding foreground remains the only checkerboard floor. The failed CSS floor-mask workaround is removed. All environment-only explanatory UI is removed from the home setup, lobby, About dialog, gameplay, and winner history status; local game setup and opponent controls use production-facing labels, and no simulation notices are emitted. The lobby heading is centered in the blue sky area, the separate player-count pill is removed, and the roster heading displays the current count (for example, “3 of 3 players”) centered over the player list. Round Over and Completed banners now share the same dimensions and are both centered over the actual 2×5 dice grid. No game rules, backend contract, player progress, sound, standalone gameplay, or approved winner artwork changed. Frontend version 2.2.6; CSS revision 18, JS revision 15, images revision 9.


### Golden Raceway Pass 15 — remove action helper messages and correct banner die

Pass 15 removes the entire helper-text element beneath the gameplay action buttons and its dynamic JavaScript messages, including the reserved layout space and all associated CSS. The Done/Tie controls retain their existing gameplay behavior. The right-side arena banner die is corrected inside the existing embedded artwork to a conventional rounded-square die, tilted slightly clockwise, with one centered pip; the left three-pip die and all other arena artwork remain unchanged. Frontend version 2.2.7; CSS revision 19, JS revision 16, images revision 10. No game rules, backend behavior, player progress, audio, standalone gameplay, or Production Environment changes.
