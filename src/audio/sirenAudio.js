const STORAGE_MUTED_KEY = "stem_siren_muted";
const STORAGE_VOLUME_KEY = "stem_siren_volume";
const SIREN_URL = "/sounds/siren.wav";

function readStoredMuted() {
  try {
    return window.localStorage.getItem(STORAGE_MUTED_KEY) === "true";
  } catch {
    return false;
  }
}

function readStoredVolume() {
  try {
    const raw = window.localStorage.getItem(STORAGE_VOLUME_KEY);
    if (raw == null) return 0.65;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.65;
  } catch {
    return 0.65;
  }
}

function writeStored(key, val) {
  try {
    window.localStorage.setItem(key, String(val));
  } catch {
    // ignore storage errors
  }
}

/**
 * Shared siren audio manager for both /dioramas/:id/view and /simulation.
 * Handles preloading, first-user-interaction autoplay unlock (Chrome/Safari/iOS),
 * continuous loop while buzzer is ON, gentle fade-out on OFF, mute toggle, and volume.
 */
class SirenAudioController {
  constructor() {
    this.muted = readStoredMuted();
    this.volume = readStoredVolume();
    this.buzzerOn = false;
    this.isPlaying = false;

    this.audioCtx = null;
    this.decodedBuffer = null;
    this.rawArrayBuffer = null;
    this.loadingPromise = null;
    this.unlockBound = false;

    this.activeSource = null;
    this.activeGain = null;
    this.fallbackEl = null;
    this.fadeOutTimer = null;
  }

  getState() {
    return {
      muted: this.muted,
      volume: this.volume,
      volumePct: Math.round(this.volume * 100),
      buzzerOn: this.buzzerOn,
      playing: this.isPlaying && !this.muted
    };
  }

  preload() {
    this.#bindUnlockListeners();
    if (!this.loadingPromise && typeof fetch === "function") {
      this.loadingPromise = fetch(SIREN_URL)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          this.rawArrayBuffer = buf;
          if (buf && this.audioCtx) {
            return this.#decodeIntoCtx();
          }
          return null;
        })
        .catch(() => null);
    }
    if (!this.fallbackEl && typeof Audio !== "undefined") {
      try {
        const el = new Audio(SIREN_URL);
        el.preload = "auto";
        el.loop = true;
        el.volume = this.muted ? 0 : this.volume;
        this.fallbackEl = el;
      } catch {
        // ignore headless audio unavailability
      }
    }
  }

  unlock() {
    this.preload();
    const Ctx = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (Ctx && !this.audioCtx) {
      try {
        this.audioCtx = new Ctx();
      } catch {
        this.audioCtx = null;
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume().catch(() => {});
    }
    if (this.audioCtx && this.rawArrayBuffer && !this.decodedBuffer) {
      this.#decodeIntoCtx().then(() => {
        if (this.buzzerOn && !this.muted && !this.isPlaying) {
          this.#startLoop();
        }
      });
    } else if (this.buzzerOn && !this.muted && !this.isPlaying) {
      this.#startLoop();
    }
  }

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted);
    writeStored(STORAGE_MUTED_KEY, this.muted);
    if (this.muted) {
      this.#stopFadeOut();
    } else if (this.buzzerOn) {
      this.unlock();
      this.#startLoop();
    }
    return this.getState();
  }

  toggleMuted() {
    return this.setMuted(!this.muted);
  }

  setVolume(vol0to1) {
    const n = Number(vol0to1);
    this.volume = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.65;
    writeStored(STORAGE_VOLUME_KEY, this.volume);
    if (!this.muted && this.isPlaying) {
      if (this.activeGain && this.audioCtx) {
        try {
          const now = this.audioCtx.currentTime;
          this.activeGain.gain.cancelScheduledValues(now);
          this.activeGain.gain.setTargetAtTime(Math.max(0.0001, this.volume * 0.45), now, 0.03);
        } catch {
          // ignore
        }
      }
      if (this.fallbackEl) {
        this.fallbackEl.volume = this.volume;
      }
    }
    return this.getState();
  }

  setBuzzerActive(on) {
    const next = Boolean(on);
    if (next === this.buzzerOn) {
      if (next && !this.muted && !this.isPlaying) {
        this.#startLoop();
      }
      return;
    }
    this.buzzerOn = next;
    if (next) {
      if (!this.muted) {
        this.#startLoop();
      }
    } else {
      this.#stopFadeOut();
    }
  }

  stopImmediate() {
    this.buzzerOn = false;
    this.isPlaying = false;
    if (this.fadeOutTimer) {
      clearTimeout(this.fadeOutTimer);
      this.fadeOutTimer = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.stop();
      } catch {
        // ignore
      }
      this.activeSource = null;
      this.activeGain = null;
    }
    if (this.fallbackEl) {
      try {
        this.fallbackEl.pause();
        this.fallbackEl.currentTime = 0;
      } catch {
        // ignore
      }
    }
  }

  #bindUnlockListeners() {
    if (this.unlockBound || typeof window === "undefined") return;
    this.unlockBound = true;
    const onGesture = () => {
      this.unlock();
    };
    for (const evt of ["pointerdown", "touchstart", "keydown", "click"]) {
      window.addEventListener(evt, onGesture, { passive: true, capture: true });
    }
  }

  async #decodeIntoCtx() {
    if (!this.audioCtx || !this.rawArrayBuffer || this.decodedBuffer) return this.decodedBuffer;
    try {
      const copy = this.rawArrayBuffer.slice(0);
      this.decodedBuffer = await this.audioCtx.decodeAudioData(copy);
    } catch {
      this.decodedBuffer = null;
    }
    return this.decodedBuffer;
  }

  #startLoop() {
    if (this.muted || this.isPlaying) return;
    this.preload();

    if (this.fadeOutTimer) {
      clearTimeout(this.fadeOutTimer);
      this.fadeOutTimer = null;
    }

    if (this.audioCtx && this.decodedBuffer) {
      try {
        if (this.audioCtx.state === "suspended") {
          this.audioCtx.resume().catch(() => {});
        }
        if (this.activeSource) {
          try {
            this.activeSource.stop();
          } catch {
            // ignore
          }
        }
        const src = this.audioCtx.createBufferSource();
        src.buffer = this.decodedBuffer;
        src.loop = true;
        const gain = this.audioCtx.createGain();
        const now = this.audioCtx.currentTime;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(Math.max(0.01, this.volume * 0.45), now + 0.08);
        src.connect(gain);
        gain.connect(this.audioCtx.destination);
        src.start(now);
        this.activeSource = src;
        this.activeGain = gain;
        this.isPlaying = true;
        return;
      } catch {
        // fall through to HTMLAudioElement
      }
    }

    if (this.fallbackEl) {
      try {
        this.fallbackEl.volume = this.volume;
        const p = this.fallbackEl.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            this.isPlaying = true;
          }).catch(() => {});
        } else {
          this.isPlaying = true;
        }
      } catch {
        // autoplay blocked until next gesture
      }
    }
  }

  #stopFadeOut() {
    if (!this.isPlaying && !this.activeSource) {
      if (this.fallbackEl) {
        try {
          this.fallbackEl.pause();
          this.fallbackEl.currentTime = 0;
        } catch {
          // ignore
        }
      }
      return;
    }
    this.isPlaying = false;

    if (this.activeGain && this.activeSource && this.audioCtx) {
      try {
        const src = this.activeSource;
        const gain = this.activeGain;
        const now = this.audioCtx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        this.activeSource = null;
        this.activeGain = null;
        this.fadeOutTimer = setTimeout(() => {
          this.fadeOutTimer = null;
          try {
            src.stop();
          } catch {
            // ignore
          }
        }, 200);
        return;
      } catch {
        // fall through
      }
    }

    if (this.fallbackEl) {
      const el = this.fallbackEl;
      const startVol = el.volume;
      let step = 0;
      const fadeStep = () => {
        step++;
        if (this.buzzerOn && !this.muted) return;
        if (step >= 5) {
          try {
            el.pause();
            el.currentTime = 0;
            el.volume = this.volume;
          } catch {
            // ignore
          }
          return;
        }
        el.volume = Math.max(0, startVol * (1 - step / 5));
        this.fadeOutTimer = setTimeout(fadeStep, 36);
      };
      fadeStep();
    }
  }
}

export const sirenAudio = new SirenAudioController();
