import "dotenv/config";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { ensurePostgresRunning } from "./src/db/postgresServer.js";
import { seedDatabase } from "./prisma/seed.js";
import { createSseHub } from "./src/sse/hub.js";
import { startEmbeddedBroker } from "./src/mqtt/broker.js";
import { createMqttBridge } from "./src/mqtt/bridge.js";
import { createApp } from "./src/app.js";

/**
 * Starts the unified Trạm Quan Trắc STEM backend (PostgreSQL/Prisma + Embedded Aedes MQTT
 * + Virtual ESP32 fleet + Express REST/SSE API).
 */
export async function startServer({
  httpPort = Number(process.env.PORT ?? 3001),
  mqttPort = Number(process.env.MQTT_PORT ?? 1883),
  mqttBrokerUrl = process.env.MQTT_BROKER_URL || null,
  virtualTickIntervalMs = 2000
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

  const app = createApp({
    prisma,
    sseHub,
    mqttAdapter: mqttBridge,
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
    await mqttBridge.close();
    if (broker) await broker.close();
    await new Promise((r) => httpServer.close(r));
    await prisma.$disconnect();
  }

  return { app, httpServer, httpPort: actualHttpPort, broker, brokerUrl, mqttBridge, sseHub, prisma, stop };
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
