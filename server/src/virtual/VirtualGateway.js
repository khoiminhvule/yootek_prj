import mqtt from "mqtt";
import {
  parseTopic,
  topicUpStatus,
  topicUpTelemetry,
  topicUpAck,
  topicUpConfig,
  topicUpEvent
} from "../mqtt/topics.js";
import { createEnvironmentModel } from "./environment.js";

/**
 * Software-emulated ESP32 8DI-8DO-4AI board that communicates with the server
 * exclusively via MQTT topics, validating the exact wire protocol expected by physical firmware.
 */
export class VirtualGateway {
  constructor({
    macAddress,
    brokerUrl,
    boardModel = "WAVESHARE_S3_8DI_8RO",
    firmware = "1.2.0",
    portsConfig = {},
    lcdGreeting = "Tram Quan Trac",
    ackDelayMs = 20,
    tickIntervalMs = 0
  }) {
    this.macAddress = macAddress;
    this.brokerUrl = brokerUrl;
    this.boardModel = boardModel;
    this.firmware = firmware;
    this.portsConfig = {
      AI1: "Cb bụi mịn PM2.5",
      AI2: "Cb khí CO₂",
      AI3: "Cb Nhiệt độ (Analog)",
      DI1: "Nút nhấn LCD",
      DO1: "Quạt lọc khí",
      DO2: "Đèn cảnh báo AQI",
      DO3: "Còi báo ô nhiễm",
      I2C: "LCD 1602 (0x27)",
      ONEWIRE: "DHT11/22 Độ ẩm (GPIO4)",
      ...portsConfig
    };
    this.lcdGreeting = lcdGreeting;
    this.ackDelayMs = ackDelayMs;
    this.tickIntervalMs = tickIntervalMs;
    this.faultMode = "none"; // "none" | "drop_ack" | "offline"

    this.env = createEnvironmentModel();
    this.seenCids = new Map();
    this.client = null;
    this.tickTimer = null;
    this.buttonReleaseTimer = null;
    this.pendingTimers = new Set();
    this.telemetryDebounceTimer = null;
    this.lastTelemetryTs = 0;
  }

  scheduleTimer(fn, delayMs) {
    const handle = setTimeout(() => {
      this.pendingTimers.delete(handle);
      fn();
    }, delayMs);
    handle.unref?.();
    this.pendingTimers.add(handle);
    return handle;
  }

  async connect() {
    if (this.client?.connected) return;

    await new Promise((resolve, reject) => {
      const client = mqtt.connect(this.brokerUrl, {
        clientId: `vesp-${this.macAddress}`,
        clean: true,
        reconnectPeriod: 1000,
        will: {
          topic: topicUpStatus(this.macAddress),
          payload: JSON.stringify({ v: 1, online: false }),
          qos: 1,
          retain: true
        }
      });

      this.client = client;
      let settled = false;

      const onError = (err) => {
        if (!settled) {
          settled = true;
          client.off("connect", onConnect);
          reject(err);
        }
        // Keep persistent error listener attached post-connect so transient socket errors never crash the process
      };

      const onConnect = () => {
        client.subscribe(`stem/${this.macAddress}/down/#`, { qos: 1 }, (err) => {
          if (err) {
            if (!settled) {
              settled = true;
              reject(err);
            }
            return;
          }
          this.publishStatus(true);
          this.publishConfig();
          if (!settled) {
            settled = true;
            resolve();
          }
        });
      };

      client.on("error", onError);
      client.on("connect", onConnect);
      client.on("message", (topic, buf) => this.handleMessage(topic, buf));
    });

    if (this.tickIntervalMs > 0 && !this.tickTimer) {
      this.tickTimer = setInterval(() => {
        if (this.faultMode !== "offline") {
          const dt = Math.max(0.25, (this.tickIntervalMs / 1000) * 0.7);
          this.stepEnvironment({ dt });
        }
      }, this.tickIntervalMs);
      this.tickTimer.unref?.();
    }
  }

  publishJson(topic, payload, { qos = 0, retain = false } = {}) {
    if (!this.client?.connected) return;
    this.client.publish(topic, JSON.stringify(payload), { qos, retain });
  }

  publishStatus(online) {
    this.publishJson(
      topicUpStatus(this.macAddress),
      {
        v: 1,
        ts: Date.now(),
        online,
        fw: this.firmware,
        board: this.boardModel,
        rssi: -48
      },
      { qos: 1, retain: true }
    );
  }

  publishConfig(cid) {
    this.publishJson(
      topicUpConfig(this.macAddress),
      {
        v: 1,
        ...(cid ? { cid } : {}),
        ts: Date.now(),
        board: this.boardModel,
        fw: this.firmware,
        capabilities: { di: 8, do: 8, ai: 4, pwm: 2, i2c: true, onewire: true },
        ports: this.portsConfig,
        lcd: { greeting: this.lcdGreeting }
      },
      { qos: 1, retain: true }
    );
  }

  publishTelemetry() {
    if (this.faultMode === "offline") return;
    if (this.telemetryDebounceTimer) {
      clearTimeout(this.telemetryDebounceTimer);
      this.pendingTimers.delete(this.telemetryDebounceTimer);
      this.telemetryDebounceTimer = null;
    }
    this.lastTelemetryTs = Date.now();
    this.publishJson(topicUpTelemetry(this.macAddress), this.env.toTelemetryPayload(), { qos: 0 });
  }

  scheduleCoalescedTelemetry({ stateChanged = true } = {}) {
    if (this.faultMode === "offline") return;
    const now = Date.now();
    if (!stateChanged && now - this.lastTelemetryTs < 150) {
      return;
    }
    if (this.telemetryDebounceTimer) return;
    const delayMs = now - this.lastTelemetryTs < 150 ? 45 : 35;
    this.telemetryDebounceTimer = this.scheduleTimer(() => {
      this.telemetryDebounceTimer = null;
      this.publishTelemetry();
    }, delayMs);
  }

  stepEnvironment(opts = {}) {
    this.env.step(opts);
    this.publishTelemetry();
    return this.env.getState();
  }

  async setFault({ mode = "none", ackDelayMs } = {}) {
    this.faultMode = mode;
    if (typeof ackDelayMs === "number") {
      this.ackDelayMs = ackDelayMs;
    }
    if (mode === "offline") {
      this.publishStatus(false);
    } else if (mode === "none") {
      this.publishStatus(true);
    }
  }

  isDuplicateCid(cid) {
    if (!cid) return false;
    const now = Date.now();
    for (const [key, exp] of this.seenCids.entries()) {
      if (exp < now) this.seenCids.delete(key);
    }
    if (this.seenCids.has(cid)) return true;
    this.seenCids.set(cid, now + 60_000);
    while (this.seenCids.size > 500) {
      const oldest = this.seenCids.keys().next().value;
      this.seenCids.delete(oldest);
    }
    return false;
  }

  handleMessage(topicStr, buf) {
    if (this.faultMode === "offline") return;
    const parsedTopic = parseTopic(topicStr);
    if (!parsedTopic || parsedTopic.direction !== "down") return;

    let msg;
    try {
      msg = JSON.parse(buf.toString("utf8"));
    } catch {
      return;
    }

    const channel = parsedTopic.channel;

    if (channel === "scan") {
      if (this.faultMode === "drop_ack") return;
      this.scheduleTimer(() => this.publishConfig(msg.cid), this.ackDelayMs);
      return;
    }

    if (channel === "sim") {
      const inject = msg.inject ?? {};
      this.env.inject(inject);
      const hasTelemetryChange =
        typeof inject.pm25 === "number" ||
        typeof inject.ai1Volts === "number" ||
        typeof inject.co2 === "number" ||
        typeof inject.ai2Volts === "number" ||
        typeof inject.temp === "number" ||
        typeof inject.ai3Volts === "number" ||
        typeof inject.humidity === "number" ||
        Boolean(inject.ai) ||
        Boolean(inject.bus) ||
        Boolean(inject.di);
      if (inject.buttonPress || inject.di?.["1"] === 1) {
        this.publishJson(
          topicUpEvent(this.macAddress),
          { v: 1, ts: Date.now(), type: "di_edge", data: { index: 1, edge: "rise" } },
          { qos: 1 }
        );
        if (this.buttonReleaseTimer) clearTimeout(this.buttonReleaseTimer);
        this.buttonReleaseTimer = setTimeout(() => {
          this.buttonReleaseTimer = null;
          this.env.setDiBit(1, false);
          this.publishTelemetry();
        }, 450);
        this.buttonReleaseTimer.unref?.();
      }
      if (hasTelemetryChange || inject.dragging === undefined) {
        this.publishTelemetry();
      }
      return;
    }

    if (msg.cid && this.isDuplicateCid(msg.cid)) return;
    if (this.faultMode === "drop_ack") return;

    if (channel === "port") {
      const { kind, index } = msg.port ?? {};
      const key = ["I2C", "ONEWIRE", "SPI"].includes(kind) ? kind : `${kind}${index}`;
      if (msg.action === "clear") {
        delete this.portsConfig[key];
      } else if (msg.label) {
        this.portsConfig[key] = msg.label;
      }

      this.scheduleTimer(() => {
        this.publishJson(
          topicUpAck(this.macAddress),
          { v: 1, cid: msg.cid, ts: Date.now(), ok: true, applied: msg.port ?? {} },
          { qos: 1 }
        );
      }, this.ackDelayMs);
      return;
    }

    if (channel === "cmd") {
      const target = msg.target ?? {};
      let appliedValue = msg.value;
      let stateChanged = false;
      const isLcdCmd = msg.op === "lcd" || target.kind === "I2C";

      if (target.kind === "DO" && Number.isInteger(target.index) && target.index >= 1 && target.index <= 8) {
        const prevBit = this.env.getDoBit(target.index);
        if (msg.op === "toggle") {
          appliedValue = !prevBit;
        } else {
          appliedValue = Boolean(msg.value);
        }
        stateChanged = prevBit !== appliedValue;
        this.env.setDoBit(target.index, appliedValue);
      } else if (target.kind === "PWM" && Number.isInteger(target.index) && target.index >= 1 && target.index <= 2) {
        const prevPwm = this.env.getPwm(target.index);
        if (msg.op === "toggle") {
          appliedValue = prevPwm > 0 ? 0 : 100;
        } else if (typeof msg.value === "boolean") {
          appliedValue = msg.value ? 100 : 0;
        } else {
          appliedValue = Math.max(0, Math.min(100, Number(msg.value) || 0));
        }
        stateChanged = prevPwm !== appliedValue;
        this.env.setPwm(target.index, appliedValue);
      } else if (isLcdCmd) {
        const prevLines = this.env.getState().bus?.i2c?.["0x27"]?.lines ?? ["", ""];
        this.env.setLcdLines(msg.value?.lines ?? []);
        const nextLines = this.env.getState().bus?.i2c?.["0x27"]?.lines ?? ["", ""];
        stateChanged = prevLines[0] !== nextLines[0] || prevLines[1] !== nextLines[1];
      } else {
        this.publishJson(
          topicUpAck(this.macAddress),
          { v: 1, cid: msg.cid, ts: Date.now(), ok: false, err: "UNSUPPORTED" },
          { qos: 1 }
        );
        return;
      }

      this.scheduleTimer(() => {
        this.publishJson(
          topicUpAck(this.macAddress),
          {
            v: 1,
            cid: msg.cid,
            ts: Date.now(),
            ok: true,
            applied: { ...target, value: appliedValue }
          },
          { qos: 1 }
        );
        if (isLcdCmd && !stateChanged) {
          return;
        }
        this.scheduleCoalescedTelemetry({ stateChanged });
      }, this.ackDelayMs);
    }
  }

  async close() {
    if (this.buttonReleaseTimer) {
      clearTimeout(this.buttonReleaseTimer);
      this.buttonReleaseTimer = null;
    }
    if (this.telemetryDebounceTimer) {
      clearTimeout(this.telemetryDebounceTimer);
      this.telemetryDebounceTimer = null;
    }
    for (const handle of this.pendingTimers) {
      clearTimeout(handle);
    }
    this.pendingTimers.clear();
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (!this.client) return;
    if (this.client.connected) {
      this.publishStatus(false);
    }
    await new Promise((resolve) => {
      this.client.end(true, () => resolve());
    });
    this.client = null;
  }
}
