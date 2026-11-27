import { describe, it, expect, beforeAll, afterAll } from "vitest";
import mqtt from "mqtt";
import request from "supertest";
import { seedDatabase } from "../prisma/seed.js";
import { createSseHub } from "../src/sse/hub.js";
import { startEmbeddedBroker } from "../src/mqtt/broker.js";
import { createMqttBridge } from "../src/mqtt/bridge.js";
import { createApp } from "../src/app.js";
import { setupTestSchema, teardownTestSchema } from "./postgresTestUtils.js";

const TEST_SCHEMA = "test_phase45";

let prisma;
let sseHub;
let broker;
let mqttBridge;
let app;

async function waitFor(predicate, timeoutMs = 4000, intervalMs = 30) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

describe("Phase 4 & 5 — Embedded Aedes MQTT Broker & Virtual ESP32 Fleet (Scenario #11)", () => {
  beforeAll(async () => {
    ({ prisma } = await setupTestSchema(TEST_SCHEMA));
    await seedDatabase(prisma);

    sseHub = createSseHub({ heartbeatMs: 15000 });
    broker = await startEmbeddedBroker({ port: 0, host: "127.0.0.1" });
    mqttBridge = createMqttBridge({
      prisma,
      sseHub,
      brokerUrl: broker.url,
      toggleTimeoutMs: 250,
      portAckTimeoutMs: 300,
      scanTimeoutMs: 400,
      virtualAckDelayMs: 15,
      virtualTickIntervalMs: 0
    });

    await mqttBridge.connect();
    await mqttBridge.bootVirtualGateways();

    app = createApp({ prisma, sseHub, mqttAdapter: mqttBridge });
  }, 30000);

  afterAll(async () => {
    sseHub?.closeAll();
    if (mqttBridge) await mqttBridge.close();
    if (broker) await broker.close();
    await teardownTestSchema(prisma, TEST_SCHEMA);
  });

  it("4.1 — verifies broker connection, retained up/status, MQTT probe scan, and malformed payload EventLog guard", async () => {
    expect(broker.port).toBeGreaterThan(0);
    expect(broker.clientCount()).toBeGreaterThanOrEqual(2); // server bridge + STEM-ENV-01

    const health = await request(app).get("/api/health").expect(200);
    expect(health.body.mqtt?.broker).toBe("embedded");

    const gw = await waitFor(async () => {
      const g = await prisma.gateway.findUnique({ where: { macAddress: "STEM-ENV-01" } });
      return g?.online ? g : null;
    });
    expect(gw.online).toBe(true);

    // Probe gateway over real MQTT (down/scan -> VirtualGateway -> up/config)
    const probeRes = await request(app)
      .post("/api/gateways/probe")
      .send({ macAddress: "STEM-ENV-01" })
      .expect(200);
    expect(probeRes.body.config.board).toBe("WAVESHARE_S3_8DI_8RO");
    expect(probeRes.body.config.ports.AI1).toContain("PM2.5");
    expect(probeRes.body.config.ports.I2C).toContain("LCD 1602");

    // Publish malformed JSON & schema-invalid packet -> logged safely to EventLog
    const rawClient = mqtt.connect(broker.url, { clientId: "malformed-tester" });
    await new Promise((r) => rawClient.once("connect", r));
    await Promise.all([
      new Promise((res, rej) =>
        rawClient.publish("stem/STEM-ENV-01/up/telemetry", "{not-json", { qos: 1 }, (e) => (e ? rej(e) : res()))
      ),
      new Promise((res, rej) =>
        rawClient.publish(
          "stem/STEM-ENV-01/up/telemetry",
          JSON.stringify({ v: 99, bad: true }),
          { qos: 1 },
          (e) => (e ? rej(e) : res())
        )
      )
    ]);
    await new Promise((r) => rawClient.end(false, r));

    const warnLogs = await waitFor(async () => {
      const logs = await prisma.eventLog.findMany({
        where: { level: "warn", source: "mqtt" }
      });
      return logs.length >= 2 ? logs : null;
    });
    expect(warnLogs.length).toBeGreaterThanOrEqual(2);
  });

  it("4.2 — executes device toggle + SSE delivery and enforces ACK wait & drop_ack timeouts over real MQTT", async () => {
    const fan = await prisma.device.findUniqueOrThrow({ where: { slug: "env-fan-purifier" } });
    const led = await prisma.device.findUniqueOrThrow({ where: { slug: "env-led-aqi" } });

    const server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address();
    const controller = new AbortController();
    let sseBuffer = "";

    try {
      const sseRes = await fetch(`http://127.0.0.1:${port}/api/devices/events`, { signal: controller.signal });
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      const pump = (async () => {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
        }
      })().catch(() => {});

      // Toggle FAN (DO1) via REST -> 202 -> MQTT down/cmd -> VirtualGateway up/ack + up/telemetry -> DB + SSE
      const toggleRes = await request(app).post(`/api/devices/${fan.id}/toggle`).send({}).expect(202);
      expect(toggleRes.body.expectedOn).toBe(true);

      const cmdDone = await waitFor(async () => {
        const log = await prisma.commandLog.findUnique({ where: { id: toggleRes.body.commandId } });
        return log?.status === "ACKED" ? log : null;
      });
      expect(cmdDone.status).toBe("ACKED");

      const updatedFan = await waitFor(async () => {
        const d = await prisma.device.findUnique({ where: { id: fan.id } });
        return d?.attributes?.status === true ? d : null;
      });
      expect(updatedFan.attributes.status).toBe(true);

      await waitFor(() => sseBuffer.includes("event: device.updated") && sseBuffer.includes("event: command.updated"));

      // Assign LED port from DO2 to DO5 with real MQTT ACK
      const portOk = await request(app)
        .put(`/api/devices/${led.id}/ports/status`)
        .send({ portKind: "DO", portIndex: 5, mode: "relay_active_low" })
        .expect(200);
      expect(portOk.body.acked).toBe(true);
      expect(portOk.body.attributeMapping).toEqual({ status: "DO5" });

      // Enable drop_ack fault -> PUT /ports timed out with 504 GATEWAY_TIMEOUT, toggle logs TIMEOUT
      await request(app)
        .post("/api/virtual/STEM-ENV-01/fault")
        .send({ mode: "drop_ack" })
        .expect(200);

      const portTimeout = await request(app)
        .put(`/api/devices/${led.id}/ports/status`)
        .send({ portKind: "DO", portIndex: 6 })
        .expect(504);
      expect(portTimeout.body.error.code).toBe("GATEWAY_TIMEOUT");

      const toggleTimeoutRes = await request(app).post(`/api/devices/${fan.id}/toggle`).send({}).expect(202);
      const timedOutLog = await waitFor(async () => {
        const log = await prisma.commandLog.findUnique({ where: { id: toggleTimeoutRes.body.commandId } });
        return log?.status === "TIMEOUT" ? log : null;
      });
      expect(timedOutLog.status).toBe("TIMEOUT");

      await request(app)
        .post("/api/virtual/STEM-ENV-01/fault")
        .send({ mode: "none" })
        .expect(200);

      controller.abort();
      await pump;
    } finally {
      controller.abort();
      sseHub.closeAll();
      await new Promise((r) => server.close(r));
    }
  });

  it("4.3 — runs Scenario #11 closed-loop MQTT soak test: pollution spike -> DO1/DO2/DO3 ON & LCD update -> fan scrubbing recovery -> OFF", async () => {
    const demo = await prisma.diorama.findUniqueOrThrow({ where: { slug: "tram-quan-trac-thcs-demo" } });
    const scenario = await prisma.automationScenario.findUniqueOrThrow({ where: { slug: "c2-tram-quan-trac-moi-truong" } });

    await request(app)
      .post(`/api/dioramas/${demo.id}/scenario/activate`)
      .send({ scenarioId: scenario.id, mode: "autonomous" })
      .expect(200);

    // 1. Inject hazardous pollution spike via REST -> down/sim MQTT -> Virtual ESP32 up/telemetry -> autonomous down/cmd
    await request(app)
      .post(`/api/dioramas/${demo.id}/stimuli`)
      .send({ pm25: 185, co2: 1650, temp: 33, humidity: 70 })
      .expect(202);

    // Wait for Virtual ESP32 to receive rule-driven down/cmd and publish updated DO bits + LCD lines
    await waitFor(async () => {
      const devices = await prisma.device.findMany({ where: { gateway: { macAddress: "STEM-ENV-01" } } });
      const bySlug = Object.fromEntries(devices.map((d) => [d.slug, d]));
      return (
        bySlug["env-fan-purifier"]?.attributes?.status === true &&
        bySlug["env-led-aqi"]?.attributes?.status === true &&
        bySlug["env-buzzer-alarm"]?.attributes?.status === true &&
        String(bySlug["env-lcd-1602"]?.attributes?.line2 ?? "").includes("PM:185")
      );
    });

    // 2. Step Virtual ESP32 environment ticks while Purifier Fan (DO1) is ON -> PM2.5 & CO2 scrub down cleanly
    for (let i = 0; i < 8; i++) {
      await request(app).post("/api/virtual/STEM-ENV-01/step").send({}).expect(200);
      await new Promise((r) => setTimeout(r, 35));
    }

    // Verify sensor values scrubbed below hysteresis recovery thresholds (PM2.5 < 85, CO2 < 900)
    // and autonomous rules turned FAN, LED, and BUZZER back OFF over MQTT
    const recoveredDevices = await waitFor(async () => {
      const devices = await prisma.device.findMany({ where: { gateway: { macAddress: "STEM-ENV-01" } } });
      const bySlug = Object.fromEntries(devices.map((d) => [d.slug, d]));
      const ok =
        Number(bySlug["env-dust-pm25"]?.attributes?.value ?? 999) < 85 &&
        Number(bySlug["env-co2"]?.attributes?.value ?? 9999) < 900 &&
        bySlug["env-fan-purifier"]?.attributes?.status === false &&
        bySlug["env-led-aqi"]?.attributes?.status === false &&
        bySlug["env-buzzer-alarm"]?.attributes?.status === false;
      return ok ? bySlug : null;
    }, 5000);

    expect(recoveredDevices["env-dust-pm25"].attributes.value).toBeLessThan(85);
    expect(recoveredDevices["env-co2"].attributes.value).toBeLessThan(900);
    expect(recoveredDevices["env-fan-purifier"].attributes.status).toBe(false);
    expect(recoveredDevices["env-led-aqi"].attributes.status).toBe(false);
    expect(recoveredDevices["env-buzzer-alarm"].attributes.status).toBe(false);
  });

  it("4.4 — verifies persistent /simulate, manual LCD override, DI1 button auto-release, PWM command ACK, and virtual MAC rename", async () => {
    const demo = await prisma.diorama.findUniqueOrThrow({ where: { slug: "tram-quan-trac-thcs-demo" } });
    const dust = await prisma.device.findUniqueOrThrow({ where: { slug: "env-dust-pm25" } });
    const lcd = await prisma.device.findUniqueOrThrow({ where: { slug: "env-lcd-1602" } });
    const btn = await prisma.device.findUniqueOrThrow({ where: { slug: "env-btn-lcd" } });

    // B3: /simulate pushes value to VirtualGateway so subsequent step preserves it (without fan scrubbing below 80)
    await request(app).post(`/api/devices/${dust.id}/simulate`).send({ attrs: { value: 78 } }).expect(202);
    await new Promise((r) => setTimeout(r, 40));
    const stepSnap = await request(app).post("/api/virtual/STEM-ENV-01/step").send({}).expect(200);
    expect(stepSnap.body.pm25).toBeCloseTo(78, 0);

    // B4: Manual LCD message survives autonomous telemetry ticks
    await request(app)
      .post(`/api/devices/${lcd.id}/lcd`)
      .send({ lines: ["Custom LCD Msg", "Hold This Line"] })
      .expect(202);
    await waitFor(async () => {
      const d = await prisma.device.findUnique({ where: { id: lcd.id } });
      return String(d?.attributes?.line1 ?? "").includes("Custom LCD Msg");
    });
    await request(app).post("/api/virtual/STEM-ENV-01/step").send({}).expect(200);
    await new Promise((r) => setTimeout(r, 60));
    const lcdAfterStep = await prisma.device.findUniqueOrThrow({ where: { id: lcd.id } });
    expect(String(lcdAfterStep.attributes.line1)).toContain("Custom LCD Msg");

    // B6: DI1 button pulse triggers ON then auto-releases back to OFF
    await request(app).post(`/api/dioramas/${demo.id}/stimuli`).send({ buttonPress: true }).expect(202);
    await waitFor(async () => {
      const d = await prisma.device.findUnique({ where: { id: btn.id } });
      return d?.attributes?.status === true;
    });
    await waitFor(async () => {
      const d = await prisma.device.findUnique({ where: { id: btn.id } });
      return d?.attributes?.status === false;
    }, 2500);

    // B11c: PWM actuator command ACKs on VirtualGateway
    const gw = await prisma.gateway.findUniqueOrThrow({ where: { macAddress: "STEM-ENV-01" } });
    const pwmLight = await request(app)
      .post("/api/devices")
      .send({ name: "Đèn PWM thử nghiệm", deviceType: "LIGHT", gatewayId: gw.id })
      .expect(201);
    await request(app)
      .put(`/api/devices/${pwmLight.body.id}/ports/brightness`)
      .send({ portKind: "PWM", portIndex: 1 })
      .expect(200);
    const pwmSet = await request(app)
      .post(`/api/devices/${pwmLight.body.id}/set`)
      .send({ attr: "brightness", value: 75 })
      .expect(202);
    await waitFor(async () => {
      const log = await prisma.commandLog.findUnique({ where: { id: pwmSet.body.commandId } });
      return log?.status === "ACKED";
    });
    await waitFor(async () => {
      const d = await prisma.device.findUnique({ where: { id: pwmLight.body.id } });
      return d?.attributes?.brightness === 75 && d?.attributes?.status === true;
    });
    await request(app).delete(`/api/devices/${pwmLight.body.id}`).expect(204);

    // B9: PATCH /api/gateways/:id renaming MAC on a virtual gateway restarts VirtualGateway under new MAC
    const tmpGw = await request(app)
      .post("/api/gateways")
      .send({ name: "Temp Virtual GW", macAddress: "STEM-TMP-01", isVirtual: true })
      .expect(201);
    await request(app)
      .patch(`/api/gateways/${tmpGw.body.id}`)
      .send({ macAddress: "STEM-TMP-02" })
      .expect(200);
    const probeRenamed = await request(app)
      .post("/api/gateways/probe")
      .send({ macAddress: "STEM-TMP-02" })
      .expect(200);
    expect(probeRenamed.body.config.board).toBe("WAVESHARE_S3_8DI_8RO");
    await request(app).delete(`/api/gateways/${tmpGw.body.id}`).expect(204);
  });
});
