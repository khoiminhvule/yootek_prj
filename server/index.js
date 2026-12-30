import "dotenv/config";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { ensurePostgresRunning } from "./src/db/postgresServer.js";
import { seedDatabase } from "./prisma/seed.js";
import { createSseHub } from "./src/sse/hub.js";
import { startEmbeddedBroker } from "./src/mqtt/broker.js";
import { createMqttBridge } from "./src/mqtt/bridge.js";
import { createCompanyAdapter } from "./src/mqtt/companyAdapter.js";
import { createApp } from "./src/app.js";

/**
 * Starts the unified Trạm Quan Trắc STEM backend (PostgreSQL/Prisma + Embedded Aedes MQTT
 * + Virtual ESP32 fleet + Express REST/SSE API).
 */
export async function startServer({
  httpPort = Number(process.env.PORT ?? 3001),
  mqttPort = Number(process.env.MQTT_PORT ?? 1883),
  mqttBrokerUrl = process.env.MQTT_BROKER_URL || null,
  virtualTickIntervalMs = 1000,
  middlewareConfigPath = undefined
} = {}) {
  await ensurePostgresRunning();
  const prisma = new PrismaClient();
  await prisma.$connect();

  // Safe idempotent startup seeding per .agents/rules/rule.md
  await seedDatabase(prisma);

  const sseHub = createSseHub({ heartbeatMs: 15000 });
  const broker = mqttBrokerUrl ? null : await startEmbeddedBroker({ port: mqttPort, host: "0.0.0.0" });
  const brokerUrl = mqttBrokerUrl ?? broker.url;

  const mqttBridge = createMqttBridge({
    prisma,
    sseHub,
    brokerUrl,
    virtualTickIntervalMs
  });

  await mqttBridge.connect();
  const virtualCount = await mqttBridge.bootVirtualGateways();

  const companyAdapter = createCompanyAdapter({
    brokerUrl,
    sseHub,
    ...(middlewareConfigPath ? { configPath: middlewareConfigPath } : {}),
    onControlPorts: async (gwId, updates) => {
      const gateway = await prisma.gateway.findUnique({
        where: { macAddress: gwId },
        include: { devices: { include: { ports: true } } }
      });
      if (!gateway) return;

      await Promise.all(
        updates.map(async ({ row, val }) => {
          const dev = gateway.devices.find((d) => d.deviceType === row.deviceType);
          if (!dev) return;

          if (dev.deviceType === "LCD_1602") {
            const rawLines = String(val ?? "").split(/\r?\n/);
            const lines = [
              String(rawLines[0] ?? "").slice(0, 16).padEnd(16, " "),
              String(rawLines[1] ?? "").slice(0, 16).padEnd(16, " ")
            ];
            const cid = `mwlcd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            const cmdLog = await prisma.commandLog.create({
              data: {
                correlationId: cid,
                gatewayId: gateway.id,
                deviceId: dev.id,
                type: "lcd",
                payload: { lines, source: "mw" },
                status: "PENDING"
              }
            });
            await mqttBridge.sendCommand({
              gateway,
              device: dev,
              commandLog: cmdLog,
              op: "lcd",
              target: { kind: "I2C", addr: "0x27" },
              value: { lines }
            });
            const curAttrs = dev.attributes ?? {};
            const nextAttrs = { ...curAttrs, status: true, line1: lines[0], line2: lines[1] };
            if (curAttrs.status !== true || curAttrs.line1 !== lines[0] || curAttrs.line2 !== lines[1]) {
              await prisma.device.update({ where: { id: dev.id }, data: { attributes: nextAttrs, lastActive: new Date() } });
              sseHub.emit("device.updated", { id: dev.id, attributes: nextAttrs });
            }
          } else if (["FAN", "LED", "BUZZER"].includes(dev.deviceType)) {
            const desired = Boolean(val && val !== "0" && val !== "false");
            const doPort = dev.ports.find((p) => p.portKind === "DO");
            if (!doPort) return;
            const cid = `mwset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            const cmdLog = await prisma.commandLog.create({
              data: {
                correlationId: cid,
                gatewayId: gateway.id,
                deviceId: dev.id,
                type: "set",
                payload: { attr: "status", value: desired, source: "mw" },
                status: "PENDING"
              }
            });
            await mqttBridge.sendCommand({
              gateway,
              device: dev,
              commandLog: cmdLog,
              op: "set",
              target: { kind: "DO", index: doPort.portIndex },
              value: desired
            });
            const curAttrs = dev.attributes ?? {};
            const nextAttrs = { ...curAttrs, status: desired };
            if (Boolean(curAttrs.status) !== desired) {
              await prisma.device.update({ where: { id: dev.id }, data: { attributes: nextAttrs, lastActive: new Date() } });
              sseHub.emit("device.updated", { id: dev.id, attributes: nextAttrs });
            }
          }
        })
      );
    }
  });
  mqttBridge.setTelemetrySnapshotListener((snap) => companyAdapter.publishTelemetrySnapshot(snap));
  await companyAdapter.connect();

  const app = createApp({
    prisma,
    sseHub,
    mqttAdapter: mqttBridge,
    companyAdapter,
    uploadDir: resolve("server/uploads")
  });

  const httpServer = await new Promise((resolveListen) => {
    const srv = app.listen(httpPort, () => resolveListen(srv));
  });

  const addr = httpServer.address();
  const actualHttpPort = typeof addr === "object" && addr ? addr.port : httpPort;

  console.log(
    `[server] HTTP/SSE ready at http://localhost:${actualHttpPort} | MQTT at ${brokerUrl} | Virtual ESP32 gateways: ${virtualCount}`
  );

  async function stop() {
    sseHub.closeAll();
    await companyAdapter.close();
    await mqttBridge.close();
    if (broker) await broker.close();
    await new Promise((r) => httpServer.close(r));
    await prisma.$disconnect();
  }

  return { app, httpServer, httpPort: actualHttpPort, broker, brokerUrl, mqttBridge, companyAdapter, sseHub, prisma, stop };
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  let instance = null;
  startServer().then((srv) => {
    instance = srv;
  }).catch((err) => {
    console.error("[server] Fatal startup error:", err);
    process.exit(1);
  });

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, async () => {
      if (instance) await instance.stop();
      process.exit(0);
    });
  }
}
