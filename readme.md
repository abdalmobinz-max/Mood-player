# Mood Player

> **Your music, your atmosphere.**

Mood Player is a single-file, atmospheric Spotify web player designed around customizable aesthetics, rich real-time listening analytics, and a completely self-managed playback queue. Built with pure vanilla JavaScript, CSS, and HTML—requiring zero build tools or external bundlers.

---

## ✨ Key Features

### 🎨 Atmosphere & Customization
* **6 Curated Themes:** Switch seamlessly between **Glass** (cool neutral), **Burgundy** (deep wine), **Yellow** (warm amber), **AOT** (muted military), **Night** (deep blue), and **Dark Cinematic** (near black).
* **Frosted Glass UI:** Toggleable backdrop-blur translucency (`Glass effect`) with automatic fallback to solid surfaces when disabled.
* **Dynamic Full-Screen Backgrounds:**
  * **Modes:** Choose between *No background*, *Custom image*, *Album artwork*, or *Custom only*.
  * **Custom Wallpapers:** Upload up to **12 custom images** (automatically resized and optimized on the client). Images persist locally via **IndexedDB** and sync across devices when signed in with Google (via Firebase Storage).
  * **Background Slideshow:** Optional automatic rotation through your custom wallpapers every 60 seconds.
* **Motion Controls:** Customize crossfade transitions (`Artwork transition`), subtle ambient background movement (`Background scrolling`), or enable `Reduce motion` (which also respects OS-level `prefers-reduced-motion`).
* **Layout Preferences:** Toggle a slimmer `Compact player` bar, a floating `Now playing widget` next to the header, and cover thumbnails in tracklists.

### 🎧 Playback & App-Managed Queue
* **Spotify Web Playback SDK Integration:** Stream full tracks directly in the browser (requires a Spotify Premium account) with Media Session API support for OS lock-screen and media-key controls, plus automatic Screen Wake Lock while playing.
* **Full Queue Ownership:** Because Spotify's Web API restricts queue manipulation, Mood Player maintains its own internal queue engine:
  * **Drag-and-Drop Reordering:** Reorder upcoming tracks using the drag handle (mouse, touch, or pen) or keyboard shortcuts (`Alt + Up/Down`).
  * **Touch Gestures:** Swipe left on a queued track to remove it, or swipe right to insert an immediate repeat right after it.
  * **Priority Manual Queueing:** Manually queued tracks stay ahead of playlist-generated tracks.
* **Auto-Continue:** Optionally keep the music going by automatically appending tailored recommendations when your queue nears its end.
* **Non-Destructive "Surprise Me" Shuffle:** Performs an unbiased Fisher–Yates shuffle on the active playlist for the current session without ever altering your actual Spotify playlist order. Includes a one-click **Undo shuffle** button.

### 🎤 Real-Time Synced Lyrics
* **LRCLIB Integration:** Automatically fetches time-synced (`.lrc`) or plain-text lyrics for the currently playing song.
* **Interactive Seeking:** Click or tap any synced lyric line to jump straight to that timestamp in the track.
* **Smart Auto-Scroll:** Smoothly centers the active line while automatically pausing auto-scroll when you scroll manually.

### 🧭 Discovery & Track Insights
* **Smart Recommendation Engine:** Generates personalized picks for both the sidebar (based on the current track, active playlist, and recent/top listening history) and the queue drawer (tailored specifically to upcoming queued tracks).
* **In-Place Track Information View:** Inspect release dates, popularity, explicit flags, featured artists, artist genres/followers, album details, and audio features (Tempo, Key, Time Signature, Loudness, Energy, Danceability, Valence, etc.).
* **Liked Songs Integration:** Save or remove tracks directly to/from your Spotify **Liked Songs** library.
* **Discovered Artists Log:** Automatically records a permanent milestone the first time you save a track from a new artist to your Liked Songs, preserving the exact discovery date and track.

### 📊 Listener Info & Chronological Timeline
* **Local Listening History:** Tracks genuine plays locally in IndexedDB (filtering out quick skips—requiring at least 30 seconds or 50% of a track to count).
* **Comprehensive Analytics:** View total listening time, daily averages, active streaks, listening sessions, peak hours, top genres, top artists, top tracks, and top albums across *Today*, *This week*, *This month*, *This year*, *All time*, or a *Custom date range*.
* **Period Comparison:** Compare your current listening habits against the immediately preceding period to see percentage shifts in genres, time-of-day habits, and volume.
* **Proportional Music Timeline:** An interactive horizontal timeline strip where each segment's width represents your actual listening duration, marked with `★` stars whenever you discovered a new artist. Click any segment to inspect exact timestamps and playback details.

### 🔍 Search & Playlist Management
* **Instant Spotify Search:** Search tracks with debounced queries and paginated results.
* **Playlist Editing:** Add any track to your existing editable/collaborative playlists, create brand-new private playlists on the fly, or remove tracks from your own playlists.
* **Recently Played:** View your last 30 played tracks on Spotify from the Account settings panel.

---

## 🛠️ Tech Stack & Architecture

* **Architecture:** Single-file (`index.html`) zero-dependency architecture—all HTML, CSS, and ES2022+ JavaScript live in one self-contained file.
* **Authentication:**
  * **Spotify OAuth 2.0 with PKCE:** Client-side Proof Key for Code Exchange flow (no backend or client secret required).
  * **Firebase Auth (Optional):** Google Sign-In for syncing user preferences and custom backgrounds across devices.
* **Storage:**
  * `localStorage`: Player settings, volume, and Spotify OAuth tokens.
  * `IndexedDB` (`mood_player`): Local custom background blobs, verified play history (`plays`), and artist discovery milestones (`discoveries`).
  * `Firebase Firestore & Storage` (Optional): Cloud backup for settings and custom wallpapers.
* **External APIs:**
  * [Spotify Web API](https://developer.spotify.com/documentation/web-api) & [Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk)
  * [LRCLIB API](https://lrclib.net/) (Synced & plain lyrics)

---

## 🚀 Setup & Running Locally

Because Mood Player uses the Spotify PKCE OAuth flow and ES module imports, it must be served over HTTP/HTTPS (rather than opened directly via `file://`).

1. **Clone or download** the repository containing `index.html` (and optional `favicon.png`).
2. **Configure Spotify Developer App:**
   * Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app.
   * Add your local or hosted URL (e.g., `http://localhost:5500/` or `https://yourdomain.com/`) to the **Redirect URIs** in your app settings.
   * Update `CLIENT_ID` in `index.html` if using your own Spotify Client ID.
3. **Configure Firebase (Optional):**
   * If you want Google Sign-In and cloud syncing for themes/wallpapers, replace `FB_CONFIG` in `index.html` with your own Firebase project credentials. *(Note: The app works completely standalone without Firebase.)*
4. **Serve the app:**
   ```bash
   # Using Python
   python3 -m http.server 5500

   # Or using Node.js (npx)
   npx serve -p 5500
   ```
5. Open `http://localhost:5500/` in a modern browser, click **Connect Spotify**, and choose a playlist.

---

## 📱 Responsive Design

* **Desktop & Tablet:** Two-column glassmorphic layout featuring a persistent playlist/recommendation sidebar, main track/lyrics/info viewport, slide-over queue drawer, and full bottom playback bar.
* **Mobile (`≤ 850px`):** Adapts into a mobile-first layout with a 3-button bottom navigation bar (**Home**, **Queue**, **Menu**), a slide-up account & search drawer, horizontal playlist scrollers, and touch-friendly queue gestures.

---

## 📄 Privacy & Data

* Your Spotify tokens, listening analytics (`plays`), and artist discovery history (`discoveries`) stay strictly on your device in `localStorage` and `IndexedDB`.
* Cloud sync via Firebase is completely opt-in and only stores your visual/player settings and custom background images when you choose to sign in with Google.
