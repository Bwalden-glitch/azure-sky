# Azure Sky

Brennan Walden's iPhone player for Logic Pro bounces. Free, installable web app (PWA), no build step, no analytics.

## Sources
- **Dropbox `/Logic Bounces`** – off until `DROPBOX_APP_KEY` is set in `config.js`. Logic bounces into `~/Dropbox/Logic Bounces` on the iMac, the Dropbox app uploads it, the phone lists it (newest first, subfolders included) and streams via a temporary link. Played tracks are saved on the phone (IndexedDB) for offline.
- **Add from this iPhone** – pick audio from Files / iCloud Drive / Dropbox; saved in IndexedDB on the phone.

Supported: mp3, wav, aif/aiff, m4a. **No audio is ever stored in this repo.**

## Turning on Dropbox (later, with Brennan's OK)
1. dropbox.com/developers/apps → Create app → Scoped access → **Full Dropbox** (not App folder, which would live in /Apps/…).
2. Permissions: `files.metadata.read`, `files.content.read` only.
3. OAuth 2 redirect URI: the live site URL, e.g. `https://bwalden-glitch.github.io/azure-sky/`. Allow public clients (PKCE).
4. Paste the **App key** (not the secret) into `config.js`, bump `CACHE` in `sw.js`.
Sign-in uses PKCE; tokens live only in the phone's browser storage.

## Icons
`icons/` = Retro Cover (default). `icons/alt/` = Profile Pic set; copy over `icons/` to switch.
