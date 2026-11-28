DICE RACE v1.1.1 — standalone digital scorecard

DEPLOYMENT
Upload all seven files in this package to the root of the main branch of grafix-tek/dice-race. Replace the existing files of the same names. Keep GitHub's CNAME and README.md unchanged. No build, external library, account or database is required.

WHAT'S NEW IN v1.1.1
- The home screen always displays the existing sharing QR code, whether or not a saved game exists. New Game and Continue Game remain available as before.

PREVIOUS CHANGES IN v1.1.0
- Game Menu > Dice Colors: choose a primary and secondary color from 12 named swatches. The other selected color is disabled; the preview updates immediately. Blue and gold are defaults. Restore Default Colors affects only colors. Paper scorecards retain white and gray for printing.
- Storage adapter uses one permanent localStorage key: dice-race. JSON contains schemaVersion, round, started, remember, primaryColor and secondaryColor. The stored schema version is independent of the site version.
- On startup, a valid dice-race:v1 entry is migrated to dice-race, with progress preserved and default colors added. The new value is read back and verified before removing legacy keys. If a valid permanent entry already exists, it takes priority. Delete All Stored Data clears dice-race and all dice-race: prefixed legacy entries, leaving unrelated browser data alone. The app does not create a new entry until the player acts again.
- Remember Progress is enabled by default. Turning it off clears saved round progress (not the live round) but retains the preference and colors, so it stays off across reloads. Delete All Stored Data removes all these settings and restores defaults.
- Existing features: 31 rounds, Next/Back, continue/reset, full screen, screen wake lock, portrait/landscape layouts, print, QR sharing, finish screen. Browser support for full screen and wake lock varies; no real-device testing is claimed.
