const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mochiPet", {
  getBounds: () => ipcRenderer.invoke("pet:get-bounds"),

  setPosition: (x, y) => ipcRenderer.send("pet:set-position", x, y),

  // Call when a drag ends so she can fall onto a window or the ground.
  dropped: () => ipcRenderer.send("pet:dropped"),

  pauseMovement: (paused) => ipcRenderer.send("pet:pause-movement", paused),

  setState: (state) => ipcRenderer.send("pet:set-state", state),

  showContextMenu: () => ipcRenderer.send("pet:context-menu"),

  onCommand: (callback) => {
    // Avoid stacking duplicate listeners if called more than once.
    ipcRenderer.removeAllListeners("pet:command");
    ipcRenderer.on("pet:command", (_event, command) => callback(command));
  },

  micDenied: () => ipcRenderer.send("pet:mic-denied"),

  // Double-click: stops the weather effect / climbing that Momo is running.
  stopTasks: (opts) => ipcRenderer.send("pet:stop-tasks", opts),

  quit: () => ipcRenderer.send("pet:quit"),
});
