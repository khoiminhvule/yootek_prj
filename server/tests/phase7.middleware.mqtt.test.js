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

describe("Phase 7 — Real-Device 3-Group Compact MQTT Middleware (STT 1–3)", () => {
  let srv = null;
  let extClient = null;
  const tempCfgPath = join(tmpdir(), `mw-test-${Date.now()}.json`);

  beforeAll(async () => {
    srv = await startServer({ httpPort: 0, mqttPort: 0, virtualTickIntervalMs: 0 });
    // Connect an external MQTT client (simulating MQTTX / parent MW broker tool)
    extClient = await new Promise((resolve, reject) => {
      const c = mqtt.connect(srv.brokerUrl, {
        clientId: "mqtt-tool-verifier",
        username: "yoolab_env01",
        password: "TestPassword#2026",
        clean: true
      });
      c.once("connect", () => {
        c.subscribe("stem/device/STEM-ENV-01/#", { qos: 1 }, (err) => {
          if (err) reject(err);
          else resolve(c);
        });
      });
      c.once("error", reject);
    });
  }, 30000);

  afterAll(async () => {
    if (extClient) {
      await new Promise((r) => extClient.end(true, {}, r));
    }
    // Restore original seeded states & port config cleanly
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

  it("7.1 — Group 1 (ESP32 -> MW): delivers retained LWT online & single compact 8-port batch state (<150 B)", async () => {
    // Re-subscribe to notif to confirm retained LWT payload is compact {"status":"online"}
    const notifPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/notif" && json?.status === "online"
    );
    await new Promise((r) => extClient.subscribe("stem/device/STEM-ENV-01/notif", { qos: 1 }, r));
    const notif = await notifPromise;
    expect(notif.json).toEqual({ status: "online" });
    expect(notif.bytes).toBeLessThanOrEqual(24);
    expect(notif.json).not.toHaveProperty("online");
    expect(notif.json).not.toHaveProperty("fw");
    expect(notif.json).not.toHaveProperty("rssi");

    // Step the gateway once -> bridge triggers companyAdapter compact batch state
    const statePromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/state" && json?.p && Object.keys(json.p).length === 8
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
    const batch = await statePromise;
    expect(batch.bytes).toBeLessThan(150);
    expect(batch.json.p["1"]).toBe(1);
    expect(batch.json.p["7"]).toBe(215.2);
    expect(batch.json.p["6"]).toBe(2979);
    expect(batch.json).not.toHaveProperty("v");
    expect(batch.json).not.toHaveProperty("src");
    expect(batch.json).not.toHaveProperty("ai");
  });

  it("7.2 — Group 2 (MW -> ESP32 -> ACK): executes batch & single set over MQTT, syncs real DB devices, enforces error & loop guard", async () => {
    const cid = `t_set_${Date.now()}`;
    const ackPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/ack" && json?.cid === cid
    );
    const deltaPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/state" && json?.p?.["2"]?.includes("MQTT Tool OK")
    );

    extClient.publish(
      "stem/gateway/STEM-ENV-01/set",
      JSON.stringify({ cid, p: { 1: 1, 5: 1, 8: 1, 2: "MQTT Tool OK\nPM:215 CO2:2979" } }),
      { qos: 1 }
    );

    const [ack, delta] = await Promise.all([ackPromise, deltaPromise]);
    expect(ack.json).toEqual({ cid, ok: 1 });
    expect(ack.bytes).toBeLessThan(40);
    expect(delta.json.p).toEqual({ 1: 1, 5: 1, 8: 1, 2: "MQTT Tool OK\nPM:215 CO2:2979" });

    // Confirm real PostgreSQL devices updated via onControlPorts
    await new Promise((r) => setTimeout(r, 250));
    const devRes = await fetch(`http://127.0.0.1:${srv.httpPort}/api/devices`).then((r) => r.json());
    const fan = devRes.data.find((d) => d.deviceType === "FAN");
    const lcd = devRes.data.find((d) => d.deviceType === "LCD_1602");
    expect(fan.attributes.status).toBe(true);
    expect(String(lcd.attributes.line1 || "").trim()).toBe("MQTT Tool OK");

    // Out-of-range port must return compact error ACK on /ack
    const errCid = `t_err_${Date.now()}`;
    const errAckPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/ack" && json?.cid === errCid
    );
    extClient.publish("stem/gateway/STEM-ENV-01/set", JSON.stringify({ cid: errCid, p: { 9: 1 } }), { qos: 1 });
    const errAck = await errAckPromise;
    expect(errAck.json).toEqual({ cid: errCid, ok: 0, err: "PORT_OUT_OF_RANGE" });

    // Malformed JSON on /set must return INVALID_JSON on /ack (not /config)
    const badJsonPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/ack" && json?.err === "INVALID_JSON"
    );
    extClient.publish("stem/gateway/STEM-ENV-01/set", "{broken_json", { qos: 1 });
    const badJsonAck = await badJsonPromise;
    expect(badJsonAck.json.ok).toBe(0);

    // Restore Fan/LED/Buzzer OFF via batch set
    const offCid = `t_off_${Date.now()}`;
    const offAck = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/ack" && json?.cid === offCid
    );
    extClient.publish("stem/gateway/STEM-ENV-01/set", JSON.stringify({ cid: offCid, p: { 1: 0, 5: 0, 8: 0 } }), {
      qos: 1
    });
    expect((await offAck).json.ok).toBe(1);
  });

  it("7.3 — Group 3 (MW <-> ESP32): syncs compact tuple infor, batch/runtime config ACKs, and blocks TOPIC_KEY_CONFLICT", async () => {
    // 3A. infor (port: 0 -> 8 compact tuples)
    const infCid = `t_inf_${Date.now()}`;
    const infPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/infor" && json?.cid === infCid
    );
    extClient.publish("stem/gateway/STEM-ENV-01/infor", JSON.stringify({ cid: infCid, port: 0 }), { qos: 1 });
    const inf = await infPromise;
    expect(Array.isArray(inf.json.ports)).toBe(true);
    expect(inf.json.ports).toHaveLength(8);
    expect(Array.isArray(inf.json.ports[0])).toBe(true);
    expect(inf.json.ports[0][0]).toBe(1);
    expect(inf.bytes).toBeLessThan(520);

    // 3B. Batch port + runtime config over MQTT
    const cfgCid = `t_cfg_${Date.now()}`;
    const cfgAckPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.cid === cfgCid
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({
        cid: cfgCid,
        intervalS: 12,
        ports: [[1, "Quat loc khi MQTT", "stem/gateway/dev_01", "status"]]
      }),
      { qos: 1 }
    );
    const cfgAck = await cfgAckPromise;
    expect(cfgAck.json.ok).toBe(1);
    expect(typeof cfgAck.json.ver).toBe("number");

    // 3C. Runtime-only config over MQTT must reply ACK on stem/device/.../config (no echo!)
    const rtCid = `t_rt_${Date.now()}`;
    const rtAckPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.cid === rtCid
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ cid: rtCid, intervalS: 10, lcdGreet: "Tram KHTN 8" }),
      { qos: 1 }
    );
    const rtAck = await rtAckPromise;
    expect(rtAck.json.ok).toBe(1);

    // 3D. Duplicate (topic, key) must be rejected with TOPIC_KEY_CONFLICT
    const dupCid = `t_dup_${Date.now()}`;
    const dupAckPromise = waitForMqttMessage(
      extClient,
      ({ topic, json }) => topic === "stem/device/STEM-ENV-01/config" && json?.cid === dupCid
    );
    extClient.publish(
      "stem/gateway/STEM-ENV-01/config",
      JSON.stringify({ cid: dupCid, port: 5, topic: "stem/gateway/dev_01", key: "status" }),
      { qos: 1 }
    );
    const dupAck = await dupAckPromise;
    expect(dupAck.json).toEqual({ cid: dupCid, ok: 0, err: "TOPIC_KEY_CONFLICT" });
  });
});
