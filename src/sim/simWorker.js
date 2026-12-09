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
let paused = false;
let currentSpeed = 1;
let activeWorld = null;
let lastTracePostMs = 0;
let lastLinePostMs = 0;

self.onmessage = async (evt) => {
  const msg = evt.data || {};

  if (msg.type === "stop") {
    aborted = true;
    paused = false;
    return;
  }

  if (msg.type === "pause") {
    paused = Boolean(msg.paused);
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
    paused = false;
    currentSpeed = msg.speed !== undefined ? Number(msg.speed) : 1;
    activeWorld = null;
    lastTracePostMs = 0;
    lastLinePostMs = 0;

    await runStudentProgram({
      source: msg.source || "",
      cfg: msg.cfg || {},
      traceLines: Boolean(msg.traceLines),
      getSpeed: () => currentSpeed,
      isAborted: () => aborted,
      isPaused: () => paused,
      worldRef: (w) => {
        activeWorld = w;
      },
      onFrames: (buffer, count, lcdLines) => {
        self.postMessage({ type: "frames", buffer, count, lcdLines }, [buffer]);
      },
      onTrace: (blockId, t) => {
        if (!blockId) return;
        const now = performance.now();
        if (paused || now - lastTracePostMs >= 38) {
          lastTracePostMs = now;
          self.postMessage({ type: "trace", blockId, t });
        }
      },
      onLine: (lineNo, t) => {
        if (!lineNo) return;
        const now = performance.now();
        if (paused || now - lastLinePostMs >= 45) {
          lastLinePostMs = now;
          self.postMessage({ type: "line", lineNo, t });
        }
      },
      onEvent: (event) => {
        if (event) {
          self.postMessage({ type: "event", event });
        }
      },
      onSerial: (t, text) => {
        self.postMessage({ type: "serial", t, text });
      },
      onDone: (summary) => {
        self.postMessage({ type: "done", summary });
      },
      onError: (message, meta) => {
        self.postMessage({
          type: "error",
          message,
          lineNo: meta?.lineNo ?? null,
          blockId: meta?.blockId ?? null
        });
      }
    });
  }
};
