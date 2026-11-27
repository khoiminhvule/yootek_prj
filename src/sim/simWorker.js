import { runStudentProgram } from "./pythonEngine.js";

// Sandbox Web Worker: disable network & browser storage APIs
for (const apiName of ["fetch", "XMLHttpRequest", "WebSocket", "importScripts", "indexedDB", "caches"]) {
  try {
    Object.defineProperty(self, apiName, {
      value: undefined,
      writable: false,
      configurable: false
    });
  } catch {
    try {
      self[apiName] = undefined;
    } catch {
      // ignore non-configurable globals
    }
  }
}

let aborted = false;
let currentSpeed = 1;
let activeWorld = null;

self.onmessage = async (evt) => {
  const msg = evt.data || {};

  if (msg.type === "stop") {
    aborted = true;
    return;
  }

  if (msg.type === "speed") {
    currentSpeed = Number(msg.speed ?? 1);
    return;
  }

  if (msg.type === "stimuli") {
    activeWorld?.injectStimuli(msg.data || {});
    return;
  }

  if (msg.type === "run") {
    aborted = false;
    currentSpeed = msg.speed !== undefined ? Number(msg.speed) : 1;
    activeWorld = null;

    await runStudentProgram({
      source: msg.source || "",
      cfg: msg.cfg || {},
      getSpeed: () => currentSpeed,
      isAborted: () => aborted,
      worldRef: (w) => {
        activeWorld = w;
      },
      onFrames: (buffer, count, lcdLines) => {
        self.postMessage({ type: "frames", buffer, count, lcdLines }, [buffer]);
      },
      onSerial: (t, text) => {
        self.postMessage({ type: "serial", t, text });
      },
      onDone: (summary) => {
        self.postMessage({ type: "done", summary });
      },
      onError: (message) => {
        self.postMessage({ type: "error", message });
      }
    });
  }
};
