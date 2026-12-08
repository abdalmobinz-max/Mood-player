# Mood Player

Atmospheric Spotify desktop & web player featuring Liquid Glass, Haze, solid dark/light surfaces, and the bold **Artistic** theme, plus synced color palettes, a dedicated Profile view, music quality settings, synced LRCLIB lyrics, smart discovery queue, and listening analytics.

## Repository Layout

```text
/
├── index.html                        # Core web/desktop UI & application logic
├── main.js                           # Desktop loopback server, Chrome/Edge/Brave --app window & auth relay
├── preload.js                        # Secure contextBridge (Electron fallback OS safeStorage bridge)
├── installer.nsh                     # Clean NSIS uninstaller script (full userData/cache/registry wipe option)
├── .github/workflows/
│   └── release-mac-arm64.yml         # GitHub Actions (macos-14) Apple Silicon .dmg & .pkg release workflow
├── package.json                      # Electron & electron-builder Win/Mac arm64 packaging config
├── package-lock.json
├── favicon.png                       # App icon & PWA icon
├── manifest.json                     # Web app manifest
├── .gitignore
├── README.md
└── release 1.0.1/                    # Local release outputs (git-ignored; upload via GitHub Releases)
    ├── Mood-Player-Setup-1.0.1.exe   # Windows desktop NSIS installer
    └── Mood-Player-Source-1.0.1.zip  # Clean "Build Your Own" source archive
```

## Spotify Developer Dashboard Setup

To sign in with Spotify (both desktop `.exe` and web dev modes), register **both** Redirect URIs in your Spotify Developer Dashboard app (`Client ID` in `index.html`):

1. **Desktop App — Windows & macOS (Loopback OAuth):**
   `http://127.0.0.1:43821/callback`
2. **Custom Protocol (optional Electron fallback):**
   `moodplayer://callback`
3. **Web / Local Dev Server (optional):**
   Your hosted HTTPS URL (e.g., `https://your-domain.example/index.html`) or local dev origin.

`Mood Player` automatically selects `http://127.0.0.1:43821/callback` when running on the desktop loopback origin (`127.0.0.1` / `localhost`) and `location.origin + location.pathname` when opened on a hosted web origin.

### Required Spotify API Scopes
The PKCE login requests:
- `streaming`, `user-read-email`, `user-read-private`
- `playlist-read-private`, `playlist-read-collaborative`, `playlist-modify-private`, `playlist-modify-public`
- `user-library-read`, `user-library-modify`, `user-read-recently-played`, `user-top-read`, `user-follow-read`
- `user-read-playback-state`, `user-modify-playback-state`, `user-read-currently-playing`

> Note: Spotify Premium is required for the Web Playback SDK audio stream.

## Firebase Cloud Sync (Optional)

By default, built-in themes, queue state, listening history, and custom background images work locally via `localStorage` and IndexedDB (`mood_player`). When signed in with Google via Firebase (supported on the free Spark plan):
- **Your palettes** are strictly per-Google-account (`users/{uid}/palettes/{id}` and `users/{uid}/settings/player`) and sync across devices when signed into Google.
- Discovered artists (`users/{uid}/discoveries/{artistId}`) and monthly listening buckets (`users/{uid}/play_buckets/YYYY-MM`) sync via Cloud Firestore.
- Custom background images (up to 20 images per account, up to 20 MB originals locally) try Firebase Storage first and automatically fall back to compact `<= 680 KB` JPEG copies in Cloud Firestore (`users/{uid}/backgrounds/{id}`) on free Spark plans.

Required Firestore Rule (`Firebase Console → Firestore → Rules`):
```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```
And ensure `127.0.0.1` is added under **Firebase Authentication → Settings → Authorised domains**.

## Build & Run from Source

### Prerequisites
- Windows 10/11 (`x64`) or macOS Apple Silicon (`arm64`)
- Google Chrome, Microsoft Edge, or Brave installed (used for the borderless `--app` window with certified Widevine DRM playback)
- Node.js 18+ (`node -v`) and npm

### Run in Development
```bash
npm install
npm start
```

### Build Installers

- **Windows Desktop Installer (`Mood-Player-Setup-1.0.1.exe`):**
  ```bash
  npm run dist:win
  ```
- **macOS Apple Silicon (`arm64` `.dmg` & `.pkg`, run on macOS / Apple Silicon):**
  ```bash
  npm run dist:mac
  ```
  Pushing a `v*` tag to GitHub also runs `.github/workflows/release-mac-arm64.yml` on `macos-14` (Apple Silicon) and attaches `Mood-Player-1.0.1-arm64.dmg` and `Mood-Player-1.0.1-arm64.pkg` to the GitHub Release.

Compiled release files stay out of git `main` (`release 1.0.1/` is in `.gitignore`) and are published via the GitHub **Releases** tab.

## Desktop Architecture, Security & Performance Notes
- **DRM-Compatible Desktop Window:** `main.js` starts a local loopback server on `127.0.0.1:43821` and opens the player in a standalone borderless Chrome/Edge/Brave `--app` window using an isolated app profile (`userData/BrowserProfile`) so Spotify Web Playback SDK runs with certified Widevine DRM.
- **Default-Browser Sign-In Relay:** Spotify and Google sign-ins open in your system's default browser (using your existing signed-in sessions), auto-close the callback tab, and sync credentials cleanly back to the Mood Player window.
- **Electron Fallback & Isolation:** If no supported Chromium browser is installed, Mood Player falls back to a sandboxed Electron `BrowserWindow` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `backgroundThrottling: false`) with OS-level `safeStorage` token encryption via `preload.js`.
