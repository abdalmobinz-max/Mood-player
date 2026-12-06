"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("moodDesktop", {
  isDesktop: true,
  redirectUri: "http://127.0.0.1:43821/callback",
  openExternal(url) {
    return ipcRenderer.invoke("app:open-external", String(url || ""));
  },
  startGoogleAuth(state) {
    return ipcRenderer.invoke("app:start-google-auth", String(state || ""));
  },
  eraseAllLocalData() {
    return ipcRenderer.invoke("app:erase-local-data");
  },
  secureLoadSync() {
    return ipcRenderer.sendSync("secure:load-sync");
  },
  secureSetBulk(entries) {
    return ipcRenderer.invoke("secure:set-bulk", entries && typeof entries === "object" ? entries : {});
  },
  secureDeleteKeys(keys) {
    return ipcRenderer.invoke("secure:delete-keys", Array.isArray(keys) ? keys : []);
  },
  onOAuthCallback(cb) {
    if (typeof cb !== "function") return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on("oauth:callback", handler);
    return () => ipcRenderer.removeListener("oauth:callback", handler);
  },
  onGoogleCallback(cb) {
    if (typeof cb !== "function") return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on("oauth:google-callback", handler);
    return () => ipcRenderer.removeListener("oauth:google-callback", handler);
  }
});
