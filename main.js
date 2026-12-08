"use strict";

const { app, BrowserWindow, ipcMain, safeStorage, shell, Tray, Menu, nativeImage } = require("electron");
const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

const HOST = "127.0.0.1";
const PORT = 43821;
const APP_ORIGIN = `http://${HOST}:${PORT}`;
const PROTOCOL = "moodplayer";

const ALLOWED_TOKEN_KEYS = new Set([
  "sp_access_token",
  "sp_refresh_token",
  "sp_expires_at",
  "sp_scope",
  "sp_verifier",
  "sp_state"
]);

const STATIC_FILES = new Map([
  ["/", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/favicon.png", { file: "favicon.png", type: "image/png" }],
  ["/manifest.json", { file: "manifest.json", type: "application/manifest+json; charset=utf-8" }]
]);

let mainWindow = null;
let server = null;
let pendingOAuth = null;
let pendingGoogle = null;
let pendingExternalOAuth = null;
let pendingExternalGoogle = null;
let activeGoogleState = "";
let browserChild = null;
let browserAppPath = null;
let browserAppMode = false;
let tray = null;
let isQuitting = false;

// Prevent Chromium from pausing Web Playback SDK timers or requiring gesture on track advance.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

function findBrowserApp() {
  if (process.platform === "darwin") {
    const macCandidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      path.join(process.env.HOME || "", "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"),
      path.join(process.env.HOME || "", "Applications", "Brave Browser.app", "Contents", "MacOS", "Brave Browser"),
      path.join(process.env.HOME || "", "Applications", "Microsoft Edge.app", "Contents", "MacOS", "Microsoft Edge")
    ];
    for (const full of macCandidates) {
      try {
        if (full && fs.existsSync(full)) return full;
      } catch {}
    }
    return null;
  }
  if (process.platform !== "win32") return null;
  const roots = [
    process.env.PROGRAMFILES,
    process.env["PROGRAMFILES(X86)"],
    process.env.LOCALAPPDATA
  ].filter(Boolean);
  const candidates = [
    path.join("Google", "Chrome", "Application", "chrome.exe"),
    path.join("Microsoft", "Edge", "Application", "msedge.exe"),
    path.join("BraveSoftware", "Brave-Browser", "Application", "brave.exe")
  ];
  for (const rel of candidates) {
    for (const root of roots) {
      const full = path.join(root, rel);
      try {
        if (fs.existsSync(full)) return full;
      } catch {}
    }
  }
  return null;
}

function browserAppArgs() {
  const profileDir = path.join(app.getPath("userData"), "BrowserProfile");
  fs.mkdirSync(profileDir, { recursive: true });
  return [
    `--app=${APP_ORIGIN}/index.html`,
    `--user-data-dir=${profileDir}`,
    "--window-size=1280,820",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-mode",
    "--autoplay-policy=no-user-gesture-required"
  ];
}

function cleanupAndQuit() {
  if (isQuitting) return;
  isQuitting = true;
  if (tray) {
    try { tray.destroy(); } catch {}
    tray = null;
  }
  if (server) {
    try { server.close(); } catch {}
    server = null;
  }
  app.quit();
}

function createTray() {
  if (tray) return;
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, "favicon.png"));
    tray = new Tray(icon.isEmpty() ? path.join(__dirname, "favicon.png") : icon);
    tray.setToolTip("Mood Player v1.0.1");
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Mood Player", click: () => launchBrowserApp() },
      { type: "separator" },
      {
        label: "Quit Mood Player",
        click: () => {
          if (browserChild && !browserChild.killed) {
            try { browserChild.kill(); } catch {}
          }
          cleanupAndQuit();
        }
      }
    ]));
    tray.on("click", () => launchBrowserApp());
  } catch (err) {
    console.warn("Could not create tray icon:", err.message);
  }
}

function launchBrowserApp() {
  if (!browserAppPath) return false;
  try {
    const launchedAt = Date.now();
    const child = spawn(browserAppPath, browserAppArgs(), {
      detached: false,
      windowsHide: false,
      stdio: "ignore"
    });
    browserChild = child;
    browserAppMode = true;
    createTray();
    child.on("exit", () => {
      if (browserChild === child) browserChild = null;
      if (!isQuitting && Date.now() - launchedAt > 1500) {
        cleanupAndQuit();
      }
    });
    child.on("error", (err) => {
      console.warn("Browser app launch failed, falling back to Electron window:", err.message);
      browserAppMode = false;
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
    });
    return true;
  } catch (err) {
    console.warn("Could not launch browser app window:", err.message);
    browserAppMode = false;
    return false;
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0);
}

if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

function tokenStorePath() {
  return path.join(app.getPath("userData"), "secure-tokens.json");
}

function readSecureTokens() {
  const filePath = tokenStorePath();
  if (!fs.existsSync(filePath)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    let parsed = {};
    if (raw && raw.encrypted && typeof raw.data === "string") {
      if (!safeStorage.isEncryptionAvailable()) return {};
      const json = safeStorage.decryptString(Buffer.from(raw.data, "base64"));
      parsed = JSON.parse(json);
    } else if (raw && !raw.encrypted && raw.data && typeof raw.data === "object") {
      parsed = raw.data;
    }
    const clean = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (ALLOWED_TOKEN_KEYS.has(k)) clean[k] = v;
    }
    return clean;
  } catch (err) {
    console.warn("Could not read secure token store:", err.message);
    return {};
  }
}

function writeSecureTokens(nextMap) {
  const clean = {};
  for (const [k, v] of Object.entries(nextMap || {})) {
    if (ALLOWED_TOKEN_KEYS.has(k) && v !== undefined && v !== null) clean[k] = v;
  }
  const filePath = tokenStorePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let payload;
  if (safeStorage.isEncryptionAvailable()) {
    const encryptedBuf = safeStorage.encryptString(JSON.stringify(clean));
    payload = { encrypted: true, data: encryptedBuf.toString("base64") };
  } else {
    payload = { encrypted: false, data: clean };
  }
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload), { mode: 0o600, encoding: "utf8" });
  fs.renameSync(tmpPath, filePath);
}

function isTrustedSender(event) {
  const url = event?.senderFrame?.url || event?.sender?.getURL?.() || "";
  return url.startsWith(APP_ORIGIN);
}

function isAllowedAuthPopup(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    return (
      h === "accounts.google.com" ||
      h === "accounts.spotify.com" ||
      h.endsWith(".firebaseapp.com") ||
      h.endsWith(".web.app")
    );
  } catch {
    return false;
  }
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function deliverOAuthPayload(payload) {
  if (!payload || (!payload.code && !payload.error)) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send("oauth:callback", payload);
    focusMainWindow();
  } else {
    pendingOAuth = payload;
  }
}

function handleProtocolUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return;
  if (!rawUrl.toLowerCase().startsWith(`${PROTOCOL}://`)) return;
  try {
    const parsed = new URL(rawUrl);
    const code = parsed.searchParams.get("code") || "";
    const error = parsed.searchParams.get("error") || "";
    const state = parsed.searchParams.get("state") || "";
    if (code || error) deliverOAuthPayload({ code, error, state });
  } catch {}
}

function callbackHtml(ok, message, heading) {
  const safeMsg = String(message || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const safeHead = String(heading || (ok ? "Spotify Connected" : "Authorization Incomplete"))
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Mood Player — Authorization</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#0b0f16; color:#f4f6f8; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
  .card { max-width:420px; padding:28px 32px; border-radius:18px; background:rgba(23,31,46,.9); border:1px solid rgba(255,255,255,.12); text-align:center; }
  h1 { font-size:20px; margin:0 0 10px; }
  p { color:#9aa7b8; font-size:14px; line-height:1.5; margin:0; }
</style>
</head>
<body>
<div class="card">
  <h1>${safeHead}</h1>
  <p>${safeMsg}</p>
</div>
<script>setTimeout(() => { try { window.close(); } catch {} }, 1200);</script>
</body>
</html>`;
}

function readFirebaseConfig() {
  const fallback = {
    apiKey: "AIzaSyA6Y2TvWygBFhdvwP1fGFFCdWwvBDHtSVg",
    authDomain: "asthefy-3c59a.firebaseapp.com",
    projectId: "asthefy-3c59a",
    appId: "1:162748186313:web:0dd5780f0828b3311f1718"
  };
  try {
    const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
    const m = html.match(/const\s+FB_CONFIG\s*=\s*(\{[^;]+\})/);
    if (!m) return fallback;
    const raw = m[1];
    const pick = (k) => {
      const r = raw.match(new RegExp(`${k}\\s*:\\s*"([^"]+)"`));
      return r ? r[1] : fallback[k];
    };
    return {
      apiKey: pick("apiKey"),
      authDomain: pick("authDomain"),
      projectId: pick("projectId"),
      appId: pick("appId")
    };
  } catch {
    return fallback;
  }
}

function googleAuthHtml(fbCfg, state) {
  const safeCfg = JSON.stringify(fbCfg).replace(/</g, "\\u003c");
  const safeState = JSON.stringify(String(state || "")).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Mood Player — Sign in with Google</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#0b0f16; color:#f4f6f8; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
  .card { max-width:440px; width:calc(100% - 32px); padding:30px 32px; border-radius:20px; background:rgba(23,31,46,.92); border:1px solid rgba(255,255,255,.14); text-align:center; box-sizing:border-box; }
  h1 { font-size:21px; margin:0 0 8px; }
  p { color:#9aa7b8; font-size:14px; line-height:1.5; margin:0 0 20px; }
  button { border:0; border-radius:999px; padding:12px 24px; font:inherit; font-size:14px; font-weight:600; background:#cfe3f5; color:#0b1118; cursor:pointer; }
  button:hover { filter:brightness(1.06); }
  button:disabled { opacity:.6; cursor:default; }
  .err { color:#ff8fab; font-size:13px; margin-top:14px; min-height:18px; }
</style>
</head>
<body>
<div class="card">
  <h1>Sign in to Mood Player</h1>
  <p id="msg">Opening Google Sign-In in your browser…</p>
  <button id="goBtn" type="button">Continue with Google</button>
  <div class="err" id="err"></div>
</div>
<script type="module">
  import { initializeApp } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-app.js";
  import { getAuth, GoogleAuthProvider, signInWithPopup } from "https://www.gstatic.com/firebasejs/12.3.0/firebase-auth.js";

  const FB_CFG = ${safeCfg};
  const STATE = ${safeState};
  const btn = document.getElementById("goBtn");
  const msg = document.getElementById("msg");
  const errEl = document.getElementById("err");

  const app = initializeApp(FB_CFG);
  const auth = getAuth(app);
  let busy = false;

  async function finish(payload) {
    await fetch("/google-callback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, state: STATE })
    });
  }

  async function runPopup(isAuto) {
    if (busy) return;
    busy = true;
    btn.disabled = true;
    errEl.textContent = "";
    msg.textContent = "Select your Google account in the popup window…";
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const res = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(res);
      if (!cred || (!cred.idToken && !cred.accessToken)) {
        throw new Error("Google did not return an auth credential.");
      }
      await finish({ idToken: cred.idToken || "", accessToken: cred.accessToken || "", error: "" });
      btn.hidden = true;
      msg.textContent = "Google Connected! You can close this tab and return to Mood Player.";
      setTimeout(() => { try { window.close(); } catch {} }, 1200);
    } catch (e) {
      busy = false;
      btn.disabled = false;
      if (isAuto && (e?.code === "auth/popup-blocked" || e?.code === "auth/cancelled-popup-request")) {
        msg.textContent = "Click the button below to choose your Google account.";
        return;
      }
      if (e?.code === "auth/popup-closed-by-user") {
        msg.textContent = "Sign-in was closed. Click below to try again.";
        return;
      }
      msg.textContent = "Could not finish Google sign-in automatically.";
      errEl.textContent = e?.message || String(e);
    }
  }

  btn.addEventListener("click", () => runPopup(false));
  runPopup(true);
</script>
</body>
</html>`;
}

function startLoopbackServer() {
  if (server) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", APP_ORIGIN);
        if (reqUrl.pathname === "/callback") {
          const code = reqUrl.searchParams.get("code") || "";
          const error = reqUrl.searchParams.get("error") || "";
          const state = reqUrl.searchParams.get("state") || "";
          if (browserAppMode) {
            if (code || error) pendingExternalOAuth = { code, error, state };
          } else if (code || error) {
            deliverOAuthPayload({ code, error, state });
          }
          if (code || error) {
            deliverOAuthPayload({ code, error, state });
          }
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
          });
          res.end(
            callbackHtml(
              !error && !!code,
              error
                ? `Spotify returned an error (${error}). You can close this tab and return to Mood Player.`
                : "You can close this browser tab and return to Mood Player."
            )
          );
          return;
        }

        if (reqUrl.pathname === "/google-auth" && req.method === "GET") {
          const st = reqUrl.searchParams.get("state") || "";
          if (!activeGoogleState || st !== activeGoogleState) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
            res.end(callbackHtml(false, "Sign-in session expired. Please click Continue with Google inside Mood Player again.", "Session Expired"));
            return;
          }
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
          });
          res.end(googleAuthHtml(readFirebaseConfig(), st));
          return;
        }

        if (reqUrl.pathname === "/google-callback" && req.method === "POST") {
          let body = "";
          let tooBig = false;
          req.on("data", (chunk) => {
            body += chunk;
            if (body.length > 65536) {
              tooBig = true;
              req.destroy();
            }
          });
          req.on("end", () => {
            if (tooBig) {
              res.writeHead(413, { "Content-Type": "application/json" });
              res.end('{"error":"Payload too large"}');
              return;
            }
            try {
              const data = JSON.parse(body || "{}");
              if (!activeGoogleState || data.state !== activeGoogleState) {
                res.writeHead(403, { "Content-Type": "application/json" });
                res.end('{"error":"Invalid state"}');
                return;
              }
              activeGoogleState = "";
              const payload = {
                idToken: typeof data.idToken === "string" ? data.idToken : "",
                accessToken: typeof data.accessToken === "string" ? data.accessToken : "",
                state: data.state,
                error: typeof data.error === "string" ? data.error : ""
              };
              if (browserAppMode) {
                pendingExternalGoogle = payload;
              } else if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
                mainWindow.webContents.send("oauth:google-callback", payload);
                focusMainWindow();
              } else {
                pendingGoogle = payload;
              }
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end('{"ok":true}');
            } catch {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end('{"error":"Invalid JSON"}');
            }
          });
          return;
        }

        if (reqUrl.pathname === "/desktop/poll-auth" && req.method === "GET") {
          const out = {
            oauth: pendingExternalOAuth,
            google: pendingExternalGoogle
          };
          pendingExternalOAuth = null;
          pendingExternalGoogle = null;
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store"
          });
          res.end(JSON.stringify(out));
          return;
        }

        if (reqUrl.pathname === "/desktop/open-external" && req.method === "POST") {
          let body = "";
          let tooBig = false;
          req.on("data", (chunk) => {
            body += chunk;
            if (body.length > 16384) { tooBig = true; req.destroy(); }
          });
          req.on("end", async () => {
            if (tooBig) { res.writeHead(413); res.end(); return; }
            try {
              const data = JSON.parse(body || "{}");
              const parsed = new URL(String(data.url || ""));
              if (parsed.protocol !== "https:") throw new Error("Invalid protocol");
              await shell.openExternal(parsed.toString());
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end('{"ok":true}');
            } catch {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end('{"ok":false}');
            }
          });
          return;
        }

        if (reqUrl.pathname === "/desktop/start-google" && req.method === "POST") {
          let body = "";
          let tooBig = false;
          req.on("data", (chunk) => {
            body += chunk;
            if (body.length > 4096) { tooBig = true; req.destroy(); }
          });
          req.on("end", async () => {
            if (tooBig) { res.writeHead(413); res.end(); return; }
            try {
              const data = JSON.parse(body || "{}");
              const st = String(data.state || "").trim();
              if (!st || st.length > 128) throw new Error("Invalid state");
              activeGoogleState = st;
              await shell.openExternal(`${APP_ORIGIN}/google-auth?state=${encodeURIComponent(st)}`);
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end('{"ok":true}');
            } catch {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end('{"ok":false}');
            }
          });
          return;
        }

        const entry = STATIC_FILES.get(reqUrl.pathname);
        if (!entry) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not found");
          return;
        }

        const fullPath = path.join(__dirname, entry.file);
        fs.readFile(fullPath, (err, buf) => {
          if (err) {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Read error");
            return;
          }
          res.writeHead(200, {
            "Content-Type": entry.type,
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff"
          });
          res.end(buf);
        });
      } catch {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Bad request");
      }
    });

    server.on("error", reject);
    server.listen(PORT, HOST, () => resolve());
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    title: "Mood Player v1.0.1",
    icon: path.join(__dirname, "favicon.png"),
    autoHideMenuBar: true,
    backgroundColor: "#0b0f16",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (pendingOAuth) {
      const payload = pendingOAuth;
      pendingOAuth = null;
      mainWindow.webContents.send("oauth:callback", payload);
    }
    if (pendingGoogle) {
      const gPayload = pendingGoogle;
      pendingGoogle = null;
      mainWindow.webContents.send("oauth:google-callback", gPayload);
    }
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (pendingOAuth) {
      const payload = pendingOAuth;
      pendingOAuth = null;
      mainWindow.webContents.send("oauth:callback", payload);
    }
    if (pendingGoogle) {
      const gPayload = pendingGoogle;
      pendingGoogle = null;
      mainWindow.webContents.send("oauth:google-callback", gPayload);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopup(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          parent: mainWindow,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") {
        shell.openExternal(parsed.toString());
      }
    } catch {}
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(APP_ORIGIN)) return;
    event.preventDefault();
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") {
        shell.openExternal(parsed.toString());
      }
    } catch {}
  });

  mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
}

ipcMain.on("secure:load-sync", (event) => {
  if (!isTrustedSender(event)) {
    event.returnValue = {};
    return;
  }
  event.returnValue = readSecureTokens();
});

ipcMain.handle("secure:set-bulk", (event, entries) => {
  if (!isTrustedSender(event)) return false;
  const current = readSecureTokens();
  for (const [k, v] of Object.entries(entries || {})) {
    if (!ALLOWED_TOKEN_KEYS.has(k)) continue;
    if (v === undefined || v === null || v === "") {
      delete current[k];
    } else {
      current[k] = v;
    }
  }
  writeSecureTokens(current);
  return true;
});

ipcMain.handle("secure:delete-keys", (event, keys) => {
  if (!isTrustedSender(event)) return false;
  const current = readSecureTokens();
  for (const k of Array.isArray(keys) ? keys : []) {
    if (ALLOWED_TOKEN_KEYS.has(k)) delete current[k];
  }
  writeSecureTokens(current);
  return true;
});

ipcMain.handle("app:open-external", async (event, rawUrl) => {
  if (!isTrustedSender(event)) return false;
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "https:") return false;
    await shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("app:start-google-auth", async (event, state) => {
  if (!isTrustedSender(event)) return false;
  const st = String(state || "").trim();
  if (!st || st.length > 128) return false;
  activeGoogleState = st;
  await shell.openExternal(`${APP_ORIGIN}/google-auth?state=${encodeURIComponent(st)}`);
  return true;
});

ipcMain.handle("app:erase-local-data", async (event) => {
  if (!isTrustedSender(event)) return false;
  try {
    const tokFile = tokenStorePath();
    if (fs.existsSync(tokFile)) fs.unlinkSync(tokFile);
    if (mainWindow && !mainWindow.isDestroyed()) {
      const ses = mainWindow.webContents.session;
      await ses.clearStorageData();
      await ses.clearCache();
    }
    app.removeAsDefaultProtocolClient(PROTOCOL);
    return true;
  } catch (err) {
    console.warn("Could not erase all local data:", err);
    return false;
  }
});

app.on("second-instance", (_event, argv) => {
  const protoArg = (argv || []).find((a) => String(a).toLowerCase().startsWith(`${PROTOCOL}://`));
  if (protoArg) handleProtocolUrl(protoArg);
  if (browserAppMode) launchBrowserApp();
  else focusMainWindow();
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleProtocolUrl(url);
});

app.whenReady().then(async () => {
  const initialProto = (process.argv || []).find((a) => String(a).toLowerCase().startsWith(`${PROTOCOL}://`));
  if (initialProto) handleProtocolUrl(initialProto);
  try {
    await startLoopbackServer();
  } catch (err) {
    console.error("Failed to start local loopback server on 127.0.0.1:43821:", err);
    app.quit();
    return;
  }
  browserAppPath = findBrowserApp();
  if (browserAppPath && launchBrowserApp()) return;
  createWindow();
  app.on("activate", () => {
    if (browserAppMode) {
      launchBrowserApp();
    } else if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
  if (process.platform === "darwin" && app.dock) {
    try { app.dock.setIcon(path.join(__dirname, "favicon.png")); } catch {}
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  if (tray) {
    try { tray.destroy(); } catch {}
    tray = null;
  }
  if (server) {
    try { server.close(); } catch {}
    server = null;
  }
});

app.on("window-all-closed", () => {
  if (browserAppMode) return;
  if (server) {
    try { server.close(); } catch {}
    server = null;
  }
  if (process.platform !== "darwin") app.quit();
});
