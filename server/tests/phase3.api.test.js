import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import request from "supertest";
import { seedDatabase } from "../prisma/seed.js";
import { createSseHub } from "../src/sse/hub.js";
import { createStubMqttAdapter } from "../src/mqtt/stubAdapter.js";
import { createApp } from "../src/app.js";
import { setupTestSchema, teardownTestSchema } from "./postgresTestUtils.js";

const TEST_SCHEMA = "test_phase3";
const tmpDir = resolve("server/data/tmp_test");
const testUploadDir = resolve(tmpDir, "uploads_p3");

let prisma;
let sseHub;
let mqttAdapter;
let app;

describe("Phase 3 — REST API & SSE Contract (Scenario #11)", () => {
  beforeAll(async () => {
    mkdirSync(testUploadDir, { recursive: true });
    ({ prisma } = await setupTestSchema(TEST_SCHEMA));
    await seedDatabase(prisma);

    sseHub = createSseHub({ heartbeatMs: 80 });
    mqttAdapter = createStubMqttAdapter({ prisma, sseHub });
    app = createApp({ prisma, sseHub, mqttAdapter, uploadDir: testUploadDir });
  }, 30000);

  afterAll(async () => {
    mqttAdapter?.close?.();
    sseHub?.closeAll();
    await teardownTestSchema(prisma, TEST_SCHEMA);
    try {
      if (existsSync(tmpDir)) rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows handle release timing
    }
  });

  it("3.1 — serves health, meta, sanitized 8-device templates (no CSV/pricing), scenarios, topics, and prewired/blank instantiation", async () => {
    const health = await request(app).get("/api/health").expect(200);
    expect(health.body).toMatchObject({ ok: true, db: "ok", virtualGateways: 1 });
    expect(health.body.mqtt?.broker).toBe("stub");

    const meta = await request(app).get("/api/meta").expect(200);
    expect(meta.body.deviceTypes).toContain("DUST_PM25");
    expect(meta.body.attributeKeys.LCD_1602).toContain("display");
    expect(meta.body.portCapabilities.WAVESHARE_S3_8DI_8RO.DO).toBe(8);

    const templates = await request(app).get("/api/templates").expect(200);
    expect(templates.body.data).toHaveLength(1);
    expect(templates.body.data[0].estimatedCostVnd).toBeUndefined();
    const tplId = templates.body.data[0].id;

    const tplDetail = await request(app).get(`/api/templates/${tplId}`).expect(200);
    expect(tplDetail.body.estimatedCostVnd).toBeUndefined();
    expect(tplDetail.body.bom).toHaveLength(8);
    for (const item of tplDetail.body.bom) {
      expect(item.priceVnd).toBeUndefined();
      expect(item.store).toBeUndefined();
      expect(item.url).toBeUndefined();
    }

    // Legacy CSV price export endpoint must be disabled (404)
    await request(app).get(`/api/templates/${tplId}/bom.csv`).expect(404);

    const topics = await request(app).get("/api/learning-topics").expect(200);
    expect(topics.body.data).toHaveLength(5);

    const scenarios = await request(app).get("/api/scenarios").expect(200);
    expect(scenarios.body.data).toHaveLength(1);
    const scenarioId = scenarios.body.data[0].id;

    // 1. Instantiate prewired template -> 1 gateway, 8 devices, 9 PortAssignment rows
    const prewiredRes = await request(app)
      .post("/api/dioramas/from-template")
      .send({
        templateSlug: "c2-tram-quan-trac-moi-truong",
        name: "Sa bàn Nhóm A (Prewired)",
        mode: "prewired",
        virtual: true
      })
      .expect(201);

    expect(prewiredRes.body.gateways).toHaveLength(1);
    expect(prewiredRes.body.devices).toHaveLength(8);
    const prewiredPortCount = await prisma.portAssignment.count({
      where: { gatewayId: prewiredRes.body.gateways[0].id }
    });
    expect(prewiredPortCount).toBe(9);

    // 2. Instantiate blank template -> 1 gateway, 8 devices, 0 PortAssignment rows (student self-wires)
    const blankRes = await request(app)
      .post("/api/dioramas/from-template")
      .send({
        templateSlug: "c2-tram-quan-trac-moi-truong",
        name: "Sa bàn Nhóm B (Blank)",
        mode: "blank",
        virtual: true
      })
      .expect(201);

    expect(blankRes.body.gateways).toHaveLength(1);
    expect(blankRes.body.devices).toHaveLength(8);
    const blankPortCount = await prisma.portAssignment.count({
      where: { gatewayId: blankRes.body.gateways[0].id }
    });
    expect(blankPortCount).toBe(0);

    // Toggle an unconfigured device fails cleanly with 422 PORT_NOT_CONFIGURED
    const blankFan = blankRes.body.devices.find((d) => d.deviceType === "FAN");
    const unconfiguredToggle = await request(app)
      .post(`/api/devices/${blankFan.id}/toggle`)
      .send({})
      .expect(422);
    expect(unconfiguredToggle.body.error.code).toBe("PORT_NOT_CONFIGURED");

    // Assign DO1 to blankFan, then toggle succeeds (202) and async updates to ACKED
    await request(app)
      .put(`/api/devices/${blankFan.id}/ports/status`)
      .send({ portKind: "DO", portIndex: 1, mode: "relay_active_low" })
      .expect(200);

    const toggleRes = await request(app)
      .post(`/api/devices/${blankFan.id}/toggle`)
      .send({})
      .expect(202);
    expect(toggleRes.body).toMatchObject({ expectedOn: true, timeoutMs: 8000 });

    await new Promise((r) => setTimeout(r, 30));
    const fanAfterToggle = await request(app).get(`/api/devices/${blankFan.id}`).expect(200);
    expect(fanAfterToggle.body.attributes.status).toBe(true);

    // Inject Scenario #11 pollution stimulus -> triggers Fan, LED, Buzzer, and LCD update
    const stimRes = await request(app)
      .post(`/api/dioramas/${prewiredRes.body.diorama.id}/stimuli`)
      .send({ pm25: 185, co2: 1650, temp: 30, humidity: 70 })
      .expect(202);
    expect(stimRes.body.aqi.label).toBe("Nguy hại");
    expect(stimRes.body.actuators).toMatchObject({
      "FAN.status": true,
      "LED.status": true,
      "BUZZER.status": true
    });

    // Save a ScenarioRun record & verify slug lookup + 404 on unknown scenario (B10)
    const runRes = await request(app)
      .post(`/api/scenarios/${scenarioId}/runs`)
      .send({
        dioramaId: prewiredRes.body.diorama.id,
        source: "SIMULATION",
        passed: true,
        score: 100,
        result: { objectives: [{ id: "o1", passed: true }] }
      })
      .expect(201);
    expect(runRes.body.score).toBe(100);

    const runsBySlug = await request(app)
      .get("/api/scenarios/c2-tram-quan-trac-moi-truong/runs")
      .expect(200);
    expect(runsBySlug.body.data.some((r) => r.id === runRes.body.id)).toBe(true);

    await request(app).get("/api/scenarios/nonexistent-slug/runs").expect(404);

    // Verify gateway usedPorts includes both deviceName and label (B1), and hides ipAddress
    const gwDetail = await request(app).get(`/api/gateways/${prewiredRes.body.gateways[0].id}`).expect(200);
    expect(gwDetail.body.usedPorts.DO1.deviceName).toBe("Quạt lọc không khí");
    expect(gwDetail.body.usedPorts.DO1.label).toBe("Quạt lọc không khí");
    expect(gwDetail.body.ipAddress).toBeUndefined();
  });

  it("3.2 — enforces conflict guards, gateway timeouts, and .glb model upload / deletion cascade", async () => {
    const demo = await prisma.diorama.findUniqueOrThrow({ where: { slug: "tram-quan-trac-thcs-demo" } });
    const gw = await prisma.gateway.findUniqueOrThrow({ where: { macAddress: "STEM-ENV-01" } });
    const led = await prisma.device.findUniqueOrThrow({ where: { slug: "env-led-aqi" } });
    const dust = await prisma.device.findUniqueOrThrow({ where: { slug: "env-dust-pm25" } });

    // Duplicate MAC -> 409 MAC_EXISTS
    const dupGw = await request(app)
      .post("/api/gateways")
      .send({ name: "Dup", macAddress: "STEM-ENV-01" })
      .expect(409);
    expect(dupGw.body.error.code).toBe("MAC_EXISTS");

    // Delete Gateway with devices -> 409 HAS_DEPENDENTS
    const delGw = await request(app).delete(`/api/gateways/${gw.id}`).expect(409);
    expect(delGw.body.error.code).toBe("HAS_DEPENDENTS");

    // Assign LED onto DO1 (held by FAN) -> 409 PORT_CONFLICT
    const portConflict = await request(app)
      .put(`/api/devices/${led.id}/ports/status`)
      .send({ portKind: "DO", portIndex: 1 })
      .expect(409);
    expect(portConflict.body.error.code).toBe("PORT_CONFLICT");

    // Assign DUST_PM25 sensor onto DO4 -> 422 PORT_KIND_MISMATCH
    const portMismatch = await request(app)
      .put(`/api/devices/${dust.id}/ports/value`)
      .send({ portKind: "DO", portIndex: 4 })
      .expect(422);
    expect(portMismatch.body.error.code).toBe("PORT_KIND_MISMATCH");

    // Simulate gateway timeout -> 504 GATEWAY_TIMEOUT on probe and port assign
    mqttAdapter.setFaultMode("timeout");
    const probeTimeout = await request(app)
      .post("/api/gateways/probe")
      .send({ macAddress: gw.macAddress })
      .expect(504);
    expect(probeTimeout.body.error.code).toBe("GATEWAY_TIMEOUT");

    const assignTimeout = await request(app)
      .put(`/api/devices/${led.id}/ports/status`)
      .send({ portKind: "DO", portIndex: 6 })
      .expect(504);
    expect(assignTimeout.body.error.code).toBe("GATEWAY_TIMEOUT");
    mqttAdapter.setFaultMode("none");

    // Probe succeeds when healthy
    const probeOk = await request(app)
      .post("/api/gateways/probe")
      .send({ macAddress: gw.macAddress })
      .expect(200);
    expect(probeOk.body.config.ports.AI1).toBeDefined();

    // Reject non-.glb extension (400)
    const badExt = await request(app)
      .post(`/api/dioramas/${demo.id}/model`)
      .attach("file", Buffer.from("not a glb"), "notes.txt")
      .expect(400);
    expect(badExt.body.error.code).toBe("VALIDATION_ERROR");

    // Reject > 50 MB .glb upload (413 FILE_TOO_LARGE)
    const oversized = Buffer.alloc(50 * 1024 * 1024 + 512, 0x20);
    const tooLarge = await request(app)
      .post(`/api/dioramas/${demo.id}/model`)
      .attach("file", oversized, "too_big.glb")
      .expect(413);
    expect(tooLarge.body.error.code).toBe("FILE_TOO_LARGE");

    // Valid .glb upload sets sceneType="glb" and exposes /uploads/...
    const uploadOk = await request(app)
      .post(`/api/dioramas/${demo.id}/model`)
      .attach("file", Buffer.from("glTF\x02\x00\x00\x00"), "station.glb")
      .expect(200);
    expect(uploadOk.body.sceneType).toBe("glb");
    expect(uploadOk.body.modelUrl).toMatch(/^\/uploads\/.*station\.glb$/);
    const firstFile = resolve(testUploadDir, uploadOk.body.modelUrl.replace("/uploads/", ""));
    expect(existsSync(firstFile)).toBe(true);

    // Uploading a replacement .glb removes the orphaned previous file (B13a)
    const uploadReplace = await request(app)
      .post(`/api/dioramas/${demo.id}/model`)
      .attach("file", Buffer.from("glTF\x02\x00\x00\x00"), "station_v2.glb")
      .expect(200);
    expect(uploadReplace.body.modelUrl).toMatch(/^\/uploads\/.*station_v2\.glb$/);
    expect(existsSync(firstFile)).toBe(false);

    // Reject unsafe JSON modelUrl (B13b)
    await request(app)
      .post(`/api/dioramas/${demo.id}/model`)
      .send({ modelUrl: "javascript:alert(1)" })
      .expect(400);

    // Reject binding with nonexistent deviceId -> 404 instead of 500 (B13c)
    await request(app)
      .put(`/api/dioramas/${demo.id}/bindings/Bad_Mesh`)
      .send({ deviceId: "nonexistent-device-id" })
      .expect(404);

    // Reject toggling SENSOR device (BUTTON) with 422 NOT_CONTROLLABLE (B11a)
    const btn = await prisma.device.findUniqueOrThrow({ where: { slug: "env-btn-lcd" } });
    const sensorToggle = await request(app).post(`/api/devices/${btn.id}/toggle`).send({}).expect(422);
    expect(sensorToggle.body.error.code).toBe("NOT_CONTROLLABLE");

    // Changing deviceType clears incompatible ports (B11b)
    const tempDev = await request(app)
      .post("/api/devices")
      .send({ name: "Temp Switchable", deviceType: "FAN", gatewayId: gw.id })
      .expect(201);
    await request(app)
      .put(`/api/devices/${tempDev.body.id}/ports/status`)
      .send({ portKind: "DO", portIndex: 7 })
      .expect(200);
    const changedDev = await request(app)
      .patch(`/api/devices/${tempDev.body.id}`)
      .send({ deviceType: "DUST_PM25" })
      .expect(200);
    expect(changedDev.body.attributeMapping).toEqual({});
    await request(app).delete(`/api/devices/${tempDev.body.id}`).expect(204);

    // Verify 3D object & animation bindings appear on /view
    await request(app)
      .put(`/api/dioramas/${demo.id}/bindings/Custom_Fan_Mesh`)
      .send({ deviceId: led.id })
      .expect(200);
    await request(app)
      .put(`/api/dioramas/${demo.id}/animations/Custom_Clip`)
      .send({ deviceId: led.id, trigger: "ON_TURN_ON" })
      .expect(200);

    const viewBeforeDelete = await request(app).get(`/api/dioramas/${demo.id}/view`).expect(200);
    expect(viewBeforeDelete.body.sceneType).toBe("glb");
    expect(viewBeforeDelete.body.bindings.some((b) => b.objectName === "Custom_Fan_Mesh")).toBe(true);
    expect(viewBeforeDelete.body.animationBindings.some((a) => a.clipName === "Custom_Clip")).toBe(true);

    // Deleting model deletes GLB object/animation bindings and restores procedural weather_station
    const delModel = await request(app).delete(`/api/dioramas/${demo.id}/model`).expect(200);
    expect(delModel.body.modelUrl).toBeNull();
    expect(delModel.body.sceneType).toBe("procedural");

    const viewAfterDelete = await request(app).get(`/api/dioramas/${demo.id}/view`).expect(200);
    expect(viewAfterDelete.body.bindings).toHaveLength(0);
    expect(viewAfterDelete.body.animationBindings).toHaveLength(0);
  });

  it("3.3 — streams live heartbeat, diorama.updated, and device.updated events on GET /api/devices/events", async () => {
    const server = app.listen(0);
    await new Promise((resolveListen) => server.once("listening", resolveListen));
    const { port } = server.address();

    const controller = new AbortController();
    let receivedText = "";

    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/devices/events`, {
        signal: controller.signal
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/event-stream");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      const pumpPromise = (async () => {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          receivedText += decoder.decode(value, { stream: true });
          if (
            receivedText.includes(": heartbeat") &&
            receivedText.includes("event: diorama.updated") &&
            receivedText.includes("event: device.updated")
          ) {
            controller.abort();
            break;
          }
        }
      })().catch(() => {});

      // Wait briefly to capture heartbeat & trigger mutations
      await new Promise((r) => setTimeout(r, 120));

      const demo = await prisma.diorama.findUniqueOrThrow({ where: { slug: "tram-quan-trac-thcs-demo" } });
      const fan = await prisma.device.findUniqueOrThrow({ where: { slug: "env-fan-purifier" } });

      await request(app)
        .patch(`/api/dioramas/${demo.id}`)
        .send({ lcdGreeting: "Lop 8A KHTN!" })
        .expect(200);

      await request(app)
        .post(`/api/devices/${fan.id}/toggle`)
        .send({})
        .expect(202);

      await Promise.race([
        pumpPromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`SSE timeout. Received:\n${receivedText}`)), 3000)
        )
      ]);

      expect(receivedText).toContain(": connected");
      expect(receivedText).toContain(": heartbeat");
      expect(receivedText).toContain("event: diorama.updated");
      expect(receivedText).toContain("event: device.updated");
    } finally {
      controller.abort();
      sseHub.closeAll();
      await new Promise((r) => server.close(r));
    }
  });
});
