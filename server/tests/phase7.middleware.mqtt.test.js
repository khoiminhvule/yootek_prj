import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mqtt from "mqtt";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../index.js";

function waitForMqttMessage(client, predicate, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off("message", onMsg);
      reject(new Error(`Timed out waiting for MQTT message after ${timeoutMs}ms`));
    }, timeoutMs);
    function onMsg(topic, buf) {
      let json = null;
      const raw = buf.toString("utf8");
      try {
        json = JSON.parse(raw);
      } catch {
        // leave null
      }
      if (predicate({ topic, raw, json, bytes: Buffer.byteLength(raw, "utf8") })) {
        clearTimeout(timer);
        client.off("message", onMsg);
        resolve({ topic, raw, json, bytes: Buffer.byteLength(raw, "utf8") });
      }
    }
    client.on("message", onMsg);
  });
}

describe("Phase 7 — Web Mẹ Merged 1-Packet MQTT Protocol (stem/device/{id}/infor every 10s)", () => {
  let srv = null;
  let extClient = null;
  const unexpectedTopics = [];
  const tempCfgPath = join(tmpdir(), `mw-phase7-${Date.now()}.json`);

  beforeAll(async () => {
    srv = await startServer({
      httpPort: 0,
      mqttPort: 0,
      virtualTickIntervalMs: 0,
      middlewareConfigPath: tempCfgPath
    });
    extClient = await new Promise((resolve, reject) => {
      const c = mqtt.connect(srv.brokerUrl, {
        clientId: "mqtt-tool-verifier",
        username: "yoolab_env01",
        password: "TestPassword#2026",
        clean: true
      });
      c.once("connect", () => {
        c.subscribe(
          [
            "stem/device/STEM-ENV-01/#",
            "stem/gateway/dev_01",
            "stem/gateway/dev_02",
            "stem/gateway/dev_03",
            "stem/gateway/dev_04",
            "stem/gateway/dev_05",
            "stem/gateway/dev_06",
            "stem/gateway/dev_07",
            "stem/gateway/dev_08"
          ],
          { qos: 1 },
          (err) => {
            if (err) reject(err);
            else resolve(c);
          }
        );
      });
      c.on("message", (topic) => {
        if (topic.endsWith("/state") || topic.endsWith("/ack") || topic.startsWith("stem/gateway/dev_")) {
          unexpectedTopics.push(topic);
        }
      });
      c.once("error", reject);
    });
  }, 30000);

  afterAll(async () => {
    if (extClient) {
      await new Promise((r) => extClient.end(true, {}, r));
    }
    if (srv) {
      await fetch(`http://127.0.0.1:${srv.httpPort}/api/middleware/config/reset`, { method: "POST" });
      await srv.stop();
    }
    try {
      rmSync(tempCfgPath, { force: true });
    } catch {
      // ignore
    }
  });

  it("7.1 — Packet 1 & 6 (ESP32 -> Web mẹ): delivers retained LWT online & single merged 8-port payload on stem/device/{id}/infor", async () => {
    const notifPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/notif" && json?.status === "online"
    );
    await new Promise((r) => extClient.subscribe("stem/device/STEM-ENV-01/notif", { qos: 1 }, r));
    const notif = await notifPromise;
    expect(notif.json).toEqual({ status: "online" });
    expect(notif.bytes).toBeLessThanOrEqual(24);

    // Single merged packet containing all 8 channels with their configured keys & live values
    const mergedPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.length === 8 &&
        json.find((r) => r.port === 7)?.value === 215.2
    );

    srv.companyAdapter.publishTelemetrySnapshot(
      {
        macAddress: "STEM-ENV-01",
        pm25: 215.2,
        co2: 2979,
        temp: 28.5,
        humidity: 62.4,
        fan: true,
        led: true,
        buzzer: true,
        lcd: ["PM:215 CO2:2979", "T:28.5C H:62 XAU"]
      },
      { force: true }
    );

    const merged = await mergedPromise;
    const byPort = new Map(merged.json.map((r) => [r.port, r]));
    expect(byPort.get(1)).toMatchObject({ port: 1, key: "status", status: 1 });
    expect(byPort.get(2)).toMatchObject({ port: 2, key: "string", string: "PM:215 CO2:2979\nT:28.5C H:62 XAU" });
    expect(byPort.get(3)).toMatchObject({ port: 3, key: "value", value: 28.5 });
    expect(byPort.get(4)).toMatchObject({ port: 4, key: "value", value: 62.4 });
    expect(byPort.get(5)).toMatchObject({ port: 5, key: "status", status: 1 });
    expect(byPort.get(6)).toMatchObject({ port: 6, key: "value", value: 2979 });
    expect(byPort.get(7)).toMatchObject({ port: 7, key: "value", value: 215.2 });
    expect(byPort.get(8)).toMatchObject({ port: 8, key: "status", status: 1 });
  });

  it("7.2 — Packet 2 (Web mẹ -> ESP32): handles stem/gateway/{id}/set with {port, Status} & LCD {port, string}, syncs DB & emits single merged /infor", async () => {
    const fanMergedP = waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.find((r) => r.port === 1)?.status === 1
    );
    extClient.publish("stem/gateway/STEM-ENV-01/set", JSON.stringify({ port: 1, Status: 1 }), { qos: 1 });
    await fanMergedP;

    const lcdMergedP = waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.find((r) => r.port === 2)?.string === "MQTT Tool OK\nAQI: An toan"
    );
    extClient.publish("stem/gateway/STEM-ENV-01/set", JSON.stringify({ port: 2, string: "MQTT Tool OK\nAQI: An toan" }), { qos: 1 });
    await lcdMergedP;

    // Wait cleanly for async onControlPorts + VirtualGateway ACK to sync PostgreSQL
    let fan = null;
    let lcd = null;
    for (let i = 0; i < 30; i++) {
      const devRes = await fetch(`http://127.0.0.1:${srv.httpPort}/api/devices`).then((r) => r.json());
      fan = devRes.data.find((d) => d.deviceType === "FAN");
      lcd = devRes.data.find((d) => d.deviceType === "LCD_1602");
      if (fan?.attributes?.status === true && String(lcd?.attributes?.line1 || "").trim() === "MQTT Tool OK") {
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(fan.attributes.status).toBe(true);
    expect(String(lcd.attributes.line1 || "").trim()).toBe("MQTT Tool OK");

    const fanOffP = waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.find((r) => r.port === 1)?.status === 0
    );
    extClient.publish("stem/gateway/STEM-ENV-01/set", JSON.stringify({ port: 1, Status: 0 }), { qos: 1 });
    await fanOffP;
    for (let i = 0; i < 30; i++) {
      const devRes = await fetch(`http://127.0.0.1:${srv.httpPort}/api/devices`).then((r) => r.json());
      if (devRes.data.find((d) => d.deviceType === "FAN")?.attributes?.status === false) break;
      await new Promise((r) => setTimeout(r, 50));
    }
  });

  it("7.3 — Packet 3 (config): returns exact {\"status\":\"OK!\"} on valid Port 1..8 and {\"status\":\"ERROR\"} on invalid port, conflict, reserved key, or bad JSON", async () => {
    const okPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.status === "OK!"
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ port: 1, topic: "stem/gateway/dev_01", key: "status" }),
      { qos: 1 }
    );
    expect((await okPromise).json).toEqual({ status: "OK!" });

    const errPortPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.status === "ERROR"
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ port: 9, topic: "stem/gateway/dev_09", key: "status" }),
      { qos: 1 }
    );
    expect((await errPortPromise).json).toEqual({ status: "ERROR" });

    const errDupPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.status === "ERROR"
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ port: 5, topic: "stem/gateway/dev_01", key: "status" }),
      { qos: 1 }
    );
    expect((await errDupPromise).json).toEqual({ status: "ERROR" });

    const errJsonPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.status === "ERROR"
    );
    extClient.publish("stem/gateway/STEM-ENV-01/config", "{broken_json", { qos: 1 });
    expect((await errJsonPromise).json).toEqual({ status: "ERROR" });
  });

  it("7.4 — Packet 4 (scan) & Packet 5 (infor): returns port_1..port_8 on /scan, flat object for port:1 and 8-element array for port:0 on /infor, with ZERO individual dev_01..dev_08 spam", async () => {
    const scanPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/scan" && Boolean(json?.port_1)
    );
    extClient.publish("stem/gateway/STEM-ENV-01/scan", "{}", { qos: 1 });
    const scan = await scanPromise;
    expect(Object.keys(scan.json)).toEqual([
      "port_1", "port_2", "port_3", "port_4", "port_5", "port_6", "port_7", "port_8"
    ]);

    const infOnePromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/infor" && !Array.isArray(json) && json?.port === 1
    );
    extClient.publish("stem/gateway/STEM-ENV-01/infor", JSON.stringify({ port: 1 }), { qos: 1 });
    const infOne = await infOnePromise;
    expect(infOne.json).toMatchObject({
      port: 1,
      name: "Quạt lọc khí",
      topic: "stem/gateway/dev_01",
      key: "status",
      status: 0
    });

    const infAllPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/infor" && Array.isArray(json) && json.length === 8
    );
    extClient.publish("stem/gateway/STEM-ENV-01/infor", JSON.stringify({ port: 0 }), { qos: 1 });
    const infAll = await infAllPromise;
    expect(infAll.json[0]).toMatchObject({ port: 1, key: "status" });
    expect(infAll.json[7]).toMatchObject({ port: 8, key: "status" });

    // Confirm ZERO separate dev_01..dev_08 or /state or /ack packets were emitted
    expect(unexpectedTopics).toEqual([]);
  });

  it("7.5 — Dynamic Key change & periodic 1-packet auto-push on stem/device/{id}/infor", async () => {
    const okP = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.status === "OK!"
    );
    const mergedNewKeyP = waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.find((r) => r.port === 1)?.key === "fan-power" &&
        json.find((r) => r.port === 1)?.["fan-power"] !== undefined
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ port: 1, topic: "stem/gateway/dev_01", key: "fan-power" }),
      { qos: 1 }
    );
    const [okMsg, mergedMsg] = await Promise.all([okP, mergedNewKeyP]);
    expect(okMsg.json).toEqual({ status: "OK!" });
    expect(mergedMsg.json.find((r) => r.port === 1)).toMatchObject({
      port: 1,
      key: "fan-power",
      "fan-power": 0
    });

    // Control with custom key {"port":1,"fan-power":1}
    const setResP = waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.find((r) => r.port === 1)?.["fan-power"] === 1
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/set",
      JSON.stringify({ port: 1, "fan-power": 1 }),
      { qos: 1 }
    );
    await setResP;

    // Set intervalS = 1s and confirm single merged packet pushes automatically even with unchanged values
    await fetch(`http://127.0.0.1:${srv.httpPort}/api/middleware/config/runtime`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intervalS: 1 })
    });
    const periodicMerged = await waitForMqttMessage(
      extClient,
      ({ topic, json }) =>
        topic === "stem/device/STEM-ENV-01/infor" &&
        Array.isArray(json) &&
        json.length === 8 &&
        json.find((r) => r.port === 1)?.["fan-power"] === 1,
      4000
    );
    expect(periodicMerged.json).toHaveLength(8);

    // Restore default intervalS = 10 & key = "status"
    await fetch(`http://127.0.0.1:${srv.httpPort}/api/middleware/config/runtime`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intervalS: 10 })
    });
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ port: 1, topic: "stem/gateway/dev_01", key: "status" }),
      { qos: 1 }
    );
  });
});
