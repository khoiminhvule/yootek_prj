import express from "express";
import cors from "cors";
import multer from "multer";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { ZodError, z } from "zod";
import {
  AppError,
  BOARD_CAPABILITIES,
  DEVICE_TYPE_SPECS
} from "./services/ports.js";
import { createDioramasRouter } from "./api/dioramas.js";
import { createGatewaysRouter } from "./api/gateways.js";
import { createDevicesRouter } from "./api/devices.js";
import { createCatalogRouter } from "./api/catalog.js";
import { createMiddlewareRouter } from "./api/middleware.js";
import { createCompanyAdapter } from "./mqtt/companyAdapter.js";
import { asyncHandler } from "./api/helpers.js";

/**
 * Builds the configured Express REST + SSE application without binding a TCP port,
 * enabling clean integration testing via supertest as well as production launch.
 */
export function createApp({
  prisma,
  sseHub,
  mqttAdapter,
  companyAdapter = null,
  uploadDir = resolve("server/uploads"),
  staticDir = resolve("dist"),
  maxModelBytes = 50 * 1024 * 1024
}) {
  const activeCompanyAdapter = companyAdapter || createCompanyAdapter({ sseHub });
  const app = express();
  mkdirSync(uploadDir, { recursive: true });

  app.use(cors());
  app.use(express.json({ limit: "2mb" }));
  app.use("/uploads", express.static(uploadDir));

  // Health & Meta
  app.get(
    "/api/health",
    asyncHandler(async (_req, res) => {
      await prisma.$queryRawUnsafe("SELECT 1");
      const virtualGateways = await prisma.gateway.count({ where: { isVirtual: true } });
      res.json({
        ok: true,
        db: "ok",
        mqtt: mqttAdapter?.getHealth?.() ?? { broker: "stub", clients: 0 },
        virtualGateways
      });
    })
  );

  app.get("/api/meta", (_req, res) => {
    const attributeKeys = Object.fromEntries(
      Object.entries(DEVICE_TYPE_SPECS).map(([type, spec]) => [type, spec.allowedAttrs])
    );
    res.json({
      deviceTypes: Object.keys(DEVICE_TYPE_SPECS),
      attributeKeys,
      portCapabilities: BOARD_CAPABILITIES
    });
  });

  // Real-time SSE stream for live device and telemetry updates
  app.get("/api/devices/events", (req, res) => sseHub.handler(req, res));

  // Domain Routers
  app.use(
    "/api/dioramas",
    createDioramasRouter({ prisma, sseHub, mqttAdapter, uploadDir, maxModelBytes })
  );
  app.use("/api/gateways", createGatewaysRouter({ prisma, sseHub, mqttAdapter }));
  app.use("/api/devices", createDevicesRouter({ prisma, sseHub, mqttAdapter }));

  const { templatesRouter, scenariosRouter, topicsRouter } = createCatalogRouter({ prisma });
  app.use("/api/templates", templatesRouter);
  app.use("/api/scenarios", scenariosRouter);
  app.use("/api/learning-topics", topicsRouter);
  app.use("/api/middleware", createMiddlewareRouter({ companyAdapter: activeCompanyAdapter }));

  // Dev/Test Virtual ESP32 hooks
  app.post(
    "/api/virtual/:mac/fault",
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          mode: z.enum(["none", "drop_ack", "offline"]).default("none"),
          ackDelayMs: z.number().int().nonnegative().optional()
        })
        .parse(req.body);
      if (!mqttAdapter?.setVirtualFault) {
        throw new AppError(400, "NOT_SUPPORTED", "MQTT bridge chưa được kích hoạt.");
      }
      const result = await mqttAdapter.setVirtualFault(req.params.mac, body);
      res.json(result);
    })
  );

  app.post(
    "/api/virtual/:mac/step",
    asyncHandler(async (req, res) => {
      if (!mqttAdapter?.stepVirtualGateway) {
        throw new AppError(400, "NOT_SUPPORTED", "MQTT bridge chưa được kích hoạt.");
      }
      const snapshot = mqttAdapter.stepVirtualGateway(req.params.mac);
      res.json(snapshot);
    })
  );

  // Fallback 404 for unknown API paths
  app.use("/api", (_req, res) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Endpoint API không tồn tại.", details: {} }
    });
  });

  // Production SPA serving when frontend build exists
  if (staticDir && existsSync(resolve(staticDir, "index.html"))) {
    app.use(express.static(staticDir));
    app.get(/^\/(?!api(?:\/|$)|uploads(?:\/|$)).*/, (_req, res) => {
      res.sendFile(resolve(staticDir, "index.html"));
    });
  }

  // Global error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: { code: err.code, message: err.message, details: err.details }
      });
    }

    if (err instanceof ZodError) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu đầu vào không hợp lệ.",
          details: err.flatten()
        }
      });
    }

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          error: {
            code: "FILE_TOO_LARGE",
            message: "Dung lượng tệp mô hình 3D vượt quá giới hạn 50 MB.",
            details: { maxBytes: maxModelBytes }
          }
        });
      }
      return res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: err.message, details: { code: err.code } }
      });
    }

    console.error("[api] Unhandled error:", err);
    return res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Lỗi máy chủ nội bộ.", details: {} }
    });
  });

  return app;
}
