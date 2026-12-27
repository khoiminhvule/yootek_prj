import { dioramasApi, sseClient } from "../api/client.js";
import { computeAqi, formatLcd1602Lines } from "../data/scenario11.js";
import { F, FRAME_STRIDE } from "./frameLayout.js";

/**
 * Sandboxed Web Worker simulation runner streaming 60 Hz Float32Array frames.
 */
export class WorkerSimRun {
  constructor({ onFrames, onSerial, onEvent, onLine, onTrace, onDone, onError }) {
    this.onFrames = onFrames;
    this.onSerial = onSerial;
    this.onEvent = onEvent;
    this.onLine = onLine;
    this.onTrace = onTrace;
    this.onDone = onDone;
    this.onError = onError;
    this.worker = null;
    this.frames = [];
    this.lcdHistory = [];
  }

  start({ source, cfg, speed = 1, traceLines = false }) {
    this.stop();
    this.frames = [];
    this.lcdHistory = [];

    this.worker = new Worker(new URL("./simWorker.js", import.meta.url), { type: "module" });
    this.worker.onmessage = (evt) => {
      const msg = evt.data || {};
      if (msg.type === "frames") {
        const view = new Float32Array(msg.buffer);
        for (let i = 0; i < msg.count; i++) {
          const slice = view.slice(i * FRAME_STRIDE, (i + 1) * FRAME_STRIDE);
          this.frames.push(slice);
          this.lcdHistory.push(msg.lcdLines || ["Tram Quan Trac  ", "                "]);
        }
        this.onFrames?.(view, msg.count, msg.lcdLines);
      } else if (msg.type === "trace") {
        this.onTrace?.(msg.blockId, msg.t);
      } else if (msg.type === "line") {
        this.onLine?.(msg.lineNo, msg.t);
      } else if (msg.type === "event") {
        this.onEvent?.(msg.event);
      } else if (msg.type === "serial") {
        this.onSerial?.(msg.t, msg.text);
      } else if (msg.type === "done") {
        this.onDone?.(msg.summary);
      } else if (msg.type === "error") {
        this.onError?.(msg.message, {
          lineNo: msg.lineNo ?? null,
          blockId: msg.blockId ?? null
        });
      }
    };

    this.worker.onerror = (err) => {
      this.onError?.(err?.message || "Lỗi Web Worker mô phỏng.", { lineNo: null, blockId: null });
    };

    this.worker.postMessage({ type: "run", source, cfg, speed, traceLines: Boolean(traceLines) });
  }

  setPaused(paused) {
    this.worker?.postMessage({ type: "pause", paused: Boolean(paused) });
  }

  setSpeed(speed) {
    this.worker?.postMessage({ type: "speed", speed: Number(speed) });
  }

  injectStimuli(data) {
    this.worker?.postMessage({ type: "stimuli", data });
  }

  getFrameAt(index) {
    if (this.frames.length === 0) return null;
    const idx = Math.max(0, Math.min(this.frames.length - 1, index));
    return {
      frame: this.frames[idx],
      lcdLines: this.lcdHistory[idx] || ["Tram Quan Trac  ", "                "]
    };
  }

  stop() {
    if (this.worker) {
      this.worker.postMessage({ type: "stop" });
      this.worker.terminate();
      this.worker = null;
    }
  }
}

/**
 * Live MQTT / Virtual ESP32 runner backed by Node.js REST + /api/devices/events SSE.
 */
export class LiveMqttRun {
  constructor({ dioramaId, scenarioId, onFrames, onSerial, onError }) {
    this.dioramaId = dioramaId;
    this.scenarioId = scenarioId;
    this.onFrames = onFrames;
    this.onSerial = onSerial;
    this.onError = onError;
    this.unsubs = [];
    this.stopped = false;
    this.allowedGatewayIds = new Set();
    this.allowedDeviceIds = new Set();
    this.startTs = Date.now();
    this.latest = {
      pm25: 38.5,
      co2: 520,
      temp: 27.8,
      humidity: 64,
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      lcdLines: ["Tram Quan Trac  ", "PM:38 CO2:520   "]
    };
  }

  async start({ lcdGreeting = "Tram Quan Trac" } = {}) {
    if (!this.dioramaId) {
      this.onError?.("Chưa có sa bàn gắn với kịch bản để chạy trực tiếp MQTT.");
      return;
    }
    this.stop();
    this.stopped = false;
    this.startTs = Date.now();

    try {
      await dioramasApi.patch(this.dioramaId, { lcdGreeting });
      if (this.stopped) return;
      if (this.scenarioId) {
        await dioramasApi.activateScenario(this.dioramaId, this.scenarioId, "autonomous");
        if (this.stopped) return;
      }
      const view = await dioramasApi.getView(this.dioramaId);
      if (this.stopped) return;
      this.allowedGatewayIds = new Set([
        ...(view.gatewayIds || []),
        ...(view.devices || []).map((d) => d.gatewayId).filter(Boolean)
      ]);
      this.allowedDeviceIds = new Set((view.devices || []).map((d) => d.id));
      this.#syncFromDevices(view.devices || []);
      this.#emitCurrentFrame();
    } catch (err) {
      if (!this.stopped) {
        this.onError?.(err.message || "Không kết nối được Sa bàn MQTT.");
      }
      return;
    }

    if (this.stopped) return;

    const unsubTel = sseClient.on("telemetry", (p) => {
      if (this.stopped) return;
      if (p?.gatewayId && this.allowedGatewayIds.size > 0 && !this.allowedGatewayIds.has(p.gatewayId)) {
        return;
      }
      if (typeof p.pm25 === "number") this.latest.pm25 = p.pm25;
      if (typeof p.co2 === "number") this.latest.co2 = p.co2;
      if (typeof p.temp === "number") this.latest.temp = p.temp;
      if (typeof p.humidity === "number") this.latest.humidity = p.humidity;
      if (Array.isArray(p.do)) {
        this.latest.fanOn = Boolean(p.do[0]);
        this.latest.ledOn = Boolean(p.do[1]);
        this.latest.buzzerOn = Boolean(p.do[2]);
      }
      this.#emitCurrentFrame();
      this.onSerial?.(
        (Date.now() - this.startTs) / 1000,
        `[MQTT] PM2.5=${this.latest.pm25.toFixed(1)} CO2=${Math.round(this.latest.co2)} T=${this.latest.temp.toFixed(1)}C DO=[${this.latest.fanOn ? 1 : 0},${this.latest.ledOn ? 1 : 0},${this.latest.buzzerOn ? 1 : 0}]`
      );
    });

    const unsubDev = sseClient.on("device.updated", (p) => {
      if (this.stopped) return;
      if (p?.id && this.allowedDeviceIds.size > 0 && !this.allowedDeviceIds.has(p.id)) {
        return;
      }
      const attrs = p?.attributes || {};
      if (attrs.line1 !== undefined) {
        this.latest.lcdLines = [attrs.line1, attrs.line2 ?? ""];
      }
      this.#emitCurrentFrame();
    });

    this.unsubs.push(unsubTel, unsubDev);
  }

  #syncFromDevices(devices) {
    const byType = Object.fromEntries(devices.map((d) => [d.deviceType, d]));
    if (byType.DUST_PM25?.attributes?.value !== undefined) this.latest.pm25 = Number(byType.DUST_PM25.attributes.value);
    if (byType.CO2_SENSOR?.attributes?.value !== undefined) this.latest.co2 = Number(byType.CO2_SENSOR.attributes.value);
    if (byType.TEMP_HUMIDITY?.attributes?.temp !== undefined) this.latest.temp = Number(byType.TEMP_HUMIDITY.attributes.temp);
    if (byType.TEMP_HUMIDITY?.attributes?.humidity !== undefined) this.latest.humidity = Number(byType.TEMP_HUMIDITY.attributes.humidity);
    this.latest.fanOn = Boolean(byType.FAN?.attributes?.status);
    this.latest.ledOn = Boolean(byType.LED?.attributes?.status);
    this.latest.buzzerOn = Boolean(byType.BUZZER?.attributes?.status);
    if (byType.LCD_1602?.attributes?.line1) {
      this.latest.lcdLines = [byType.LCD_1602.attributes.line1, byType.LCD_1602.attributes.line2 ?? ""];
    } else {
      this.latest.lcdLines = formatLcd1602Lines(this.latest);
    }
  }

  #emitCurrentFrame() {
    const t = (Date.now() - this.startTs) / 1000;
    const aqi = computeAqi(this.latest.pm25, this.latest.co2).score;
    const f = new Float32Array(FRAME_STRIDE);
    f[F.T] = t;
    f[F.PM25] = this.latest.pm25;
    f[F.CO2] = this.latest.co2;
    f[F.TEMP_C] = this.latest.temp;
    f[F.HUM_PCT] = this.latest.humidity;
    f[F.AQI] = aqi;
    f[F.DO_MASK] = (this.latest.fanOn ? 1 : 0) | (this.latest.ledOn ? 2 : 0) | (this.latest.buzzerOn ? 4 : 0);
    f[F.AI1_V] = (this.latest.pm25 / 500) * 3.3;
    f[F.AI2_V] = ((this.latest.co2 - 400) / 4600) * 3.3;
    f[F.AI3_V] = (this.latest.temp / 50) * 3.3;
    f[F.FAN_SPEED] = this.latest.fanOn ? 1 : 0;
    f[F.LED_ON] = this.latest.ledOn ? 1 : 0;
    f[F.BUZZER_ON] = this.latest.buzzerOn ? 1 : 0;
    f[F.FAN_POWER_W] = 0.8 + (this.latest.fanOn ? 3.6 : 0) + (this.latest.ledOn ? 0.45 : 0) + (this.latest.buzzerOn ? 0.35 : 0);
    this.onFrames?.(f, 1, this.latest.lcdLines);
  }

  async injectStimuli(data) {
    if (!this.dioramaId) return;
    await dioramasApi.sendStimuli(this.dioramaId, data);
  }

  stop() {
    this.stopped = true;
    for (const u of this.unsubs) u();
    this.unsubs = [];
  }
}
