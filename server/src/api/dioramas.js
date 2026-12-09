import { Router } from "express";
import { mkdirSync, unlinkSync } from "node:fs";
import { extname, resolve } from "node:path";
import multer from "multer";
import { z } from "zod";
import {
  AppError,
  formatPortLabel,
  syncDeviceAttributeMapping
} from "../services/ports.js";
import {
  calibrateDeviceAttributes,
  computeAqi,
  pm25ToVolts,
  co2ToVolts,
  tempCToVolts
} from "../services/calibration.js";
import {
  evaluateScenarioRules,
  formatScenario11LcdLines
} from "../rules/engine.js";
import {
  asyncHandler,
  defaultAttributesForType,
  generateMacAddress
} from "./helpers.js";

const CreateDioramaSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().optional().nullable(),
  proceduralKey: z.string().trim().optional().nullable(),
  lcdGreeting: z.string().trim().max(32).optional()
});

const FromTemplateSchema = z.object({
  templateSlug: z.string().trim().min(1),
  name: z.string().trim().min(1).optional(),
  mode: z.enum(["prewired", "blank"]).default("prewired"),
  virtual: z.boolean().default(true)
});

const PatchDioramaSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().optional().nullable(),
  lcdGreeting: z.string().trim().max(32).optional(),
  scenarioId: z.string().trim().nullable().optional()
});

const StimulusSchema = z.object({
  pm25: z.number().min(0).max(500).optional(),
  co2: z.number().min(400).max(5000).optional(),
  temp: z.number().min(0).max(50).optional(),
  humidity: z.number().min(20).max(100).optional(),
  buttonPress: z.boolean().optional(),
  dragging: z.boolean().optional()
});

export function createDioramasRouter({
  prisma,
  sseHub,
  mqttAdapter,
  uploadDir,
  maxModelBytes = 50 * 1024 * 1024
}) {
  const router = Router();
  mkdirSync(uploadDir, { recursive: true });

  // Per-diorama runtime state for autonomous scenario evaluation
  const scenarioRuntime = new Map();

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const base = file.originalname.replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.glb$/i, "");
      cb(null, `${Date.now()}-${base || "model"}.glb`);
    }
  });

  const upload = multer({
    storage,
    limits: { fileSize: maxModelBytes },
    fileFilter: (_req, file, cb) => {
      if (extname(file.originalname).toLowerCase() !== ".glb") {
        return cb(new AppError(400, "VALIDATION_ERROR", "Chỉ chấp nhận tệp mô hình 3D định dạng .glb."));
      }
      cb(null, true);
    }
  });

  function handleModelUpload(req, res, next) {
    if (!req.is("multipart/form-data")) {
      return next();
    }
    return upload.single("file")(req, res, next);
  }

  // GET /api/dioramas
  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const dioramas = await prisma.diorama.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          gateways: {
            include: { devices: { select: { id: true, kind: true, attributes: true } } }
          }
        }
      });

      const data = dioramas.map((d) => {
        const allDevices = d.gateways.flatMap((g) => g.devices);
        const onCount = allDevices.filter((dev) => Boolean(dev.attributes?.status)).length;
        return {
          id: d.id,
          slug: d.slug,
          name: d.name,
          description: d.description,
          sceneType: d.sceneType,
          proceduralKey: d.proceduralKey,
          modelUrl: d.modelUrl,
          templateId: d.templateId,
          scenarioId: d.scenarioId,
          lcdGreeting: d.lcdGreeting,
          gatewayCount: d.gateways.length,
          deviceCount: allDevices.length,
          onCount,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt
        };
      });

      res.json({ data });
    })
  );

  // POST /api/dioramas
  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const body = CreateDioramaSchema.parse(req.body);
      const diorama = await prisma.diorama.create({
        data: {
          name: body.name,
          description: body.description ?? null,
          proceduralKey: body.proceduralKey ?? "weather_station",
          lcdGreeting: body.lcdGreeting ?? "Tram Quan Trac"
        }
      });
      sseHub?.emit("diorama.updated", { id: diorama.id });
      res.status(201).json(diorama);
    })
  );

  // POST /api/dioramas/from-template
  router.post(
    "/from-template",
    asyncHandler(async (req, res) => {
      const body = FromTemplateSchema.parse(req.body);
      const template = await prisma.dioramaTemplate.findUnique({
        where: { slug: body.templateSlug },
        include: { scenarios: { take: 1 } }
      });
      if (!template) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn mẫu "${body.templateSlug}".`);
      }

      const linkedScenario = template.scenarios[0] ?? null;

      const created = await prisma.$transaction(async (tx) => {
        const diorama = await tx.diorama.create({
          data: {
            name: body.name ?? `${template.name} (${body.mode})`,
            description: template.notes ?? template.subject,
            sceneType: "procedural",
            proceduralKey: template.proceduralKey,
            templateId: template.id,
            scenarioId: linkedScenario?.id ?? null,
            lcdGreeting: "Tram Quan Trac"
          }
        });

        const gateways = [];
        const devices = [];
        const deviceBySlug = new Map();

        const blueprintGateways = template.blueprint?.gateways ?? [];
        for (const gwSpec of blueprintGateways) {
          let macAddress = generateMacAddress("STEM");
          while (await tx.gateway.findUnique({ where: { macAddress } })) {
            macAddress = generateMacAddress("STEM");
          }

          const gw = await tx.gateway.create({
            data: {
              name: gwSpec.name,
              macAddress,
              boardModel: gwSpec.boardModel ?? "WAVESHARE_S3_8DI_8RO",
              isVirtual: body.virtual,
              online: body.virtual,
              firmware: "1.2.0",
              lastSeenAt: body.virtual ? new Date() : null,
              configScannedAt: body.mode === "prewired" ? new Date() : null,
              dioramaId: diorama.id
            }
          });
          gateways.push(gw);

          for (const devSpec of gwSpec.devices ?? []) {
            const dev = await tx.device.create({
              data: {
                name: devSpec.name,
                deviceType: devSpec.deviceType,
                kind: devSpec.kind,
                gatewayId: gw.id,
                attributes: defaultAttributesForType(devSpec.deviceType, diorama.lcdGreeting),
                attributeMapping: {},
                lastActive: new Date()
              }
            });

            if (body.mode === "prewired") {
              for (const portSpec of devSpec.ports ?? []) {
                await tx.portAssignment.create({
                  data: {
                    gatewayId: gw.id,
                    deviceId: dev.id,
                    attrKey: portSpec.attrKey,
                    portKind: portSpec.portKind,
                    portIndex: portSpec.portIndex,
                    busAddress: portSpec.busAddress ?? null,
                    mode: portSpec.mode ?? null,
                    acked: true
                  }
                });
              }
              dev.attributeMapping = await syncDeviceAttributeMapping(tx, dev.id);
            }

            if (devSpec.slug) {
              deviceBySlug.set(devSpec.slug, dev);
            }
            devices.push(dev);
          }
        }

        // Default 3D object & animation bindings matching weather_station station3d scene
        const defaultObjBindings = [
          ["Station_DustSensor", "env-dust-pm25"],
          ["Station_CO2Sensor", "env-co2"],
          ["Station_DHT11", "env-dht11"],
          ["Station_Button", "env-btn-lcd"],
          ["Station_LCD1602", "env-lcd-1602"],
          ["Station_PurifierFan", "env-fan-purifier"],
          ["Station_AlertLED", "env-led-aqi"],
          ["Station_Buzzer", "env-buzzer-alarm"]
        ];
        for (const [objectName, slugKey] of defaultObjBindings) {
          const targetDev = deviceBySlug.get(slugKey);
          if (targetDev) {
            await tx.dioramaObjectBinding.create({
              data: { dioramaId: diorama.id, objectName, deviceId: targetDev.id }
            });
          }
        }

        const defaultAnimBindings = [
          ["Fan_Spin", "env-fan-purifier", "WHILE_ON"],
          ["AlertLED_Glow", "env-led-aqi", "WHILE_ON"],
          ["Buzzer_Ring", "env-buzzer-alarm", "WHILE_ON"],
          ["LCD_Update", "env-lcd-1602", "WHILE_ON"]
        ];
        for (const [clipName, slugKey, trigger] of defaultAnimBindings) {
          const targetDev = deviceBySlug.get(slugKey);
          if (targetDev) {
            await tx.dioramaAnimationBinding.create({
              data: { dioramaId: diorama.id, clipName, deviceId: targetDev.id, trigger }
            });
          }
        }

        return { diorama, gateways, devices };
      });

      for (const gw of created.gateways) {
        if (gw.isVirtual && mqttAdapter?.registerVirtualGateway) {
          await mqttAdapter.registerVirtualGateway({
            ...gw,
            lcdGreeting: created.diorama.lcdGreeting
          });
        }
      }

      sseHub?.emit("diorama.updated", { id: created.diorama.id });
      res.status(201).json(created);
    })
  );

  // GET /api/dioramas/:id
  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const diorama = await prisma.diorama.findUnique({
        where: { id: req.params.id },
        include: {
          scenario: true,
          template: true,
          gateways: {
            include: {
              devices: {
                include: { ports: true },
                orderBy: { createdAt: "asc" }
              }
            }
          }
        }
      });
      if (!diorama) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }
      res.json(diorama);
    })
  );

  // PATCH /api/dioramas/:id
  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const body = PatchDioramaSchema.parse(req.body);
      const existing = await prisma.diorama.findUnique({
        where: { id: req.params.id },
        include: { gateways: { include: { devices: true } } }
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }

      const updated = await prisma.diorama.update({
        where: { id: req.params.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.lcdGreeting !== undefined ? { lcdGreeting: body.lcdGreeting } : {}),
          ...(body.scenarioId !== undefined ? { scenarioId: body.scenarioId } : {})
        }
      });

      if (body.lcdGreeting !== undefined) {
        const lcdDevices = existing.gateways
          .flatMap((g) => g.devices.map((d) => ({ gateway: g, device: d })))
          .filter(({ device }) => device.deviceType === "LCD_1602");

        for (const { gateway, device } of lcdDevices) {
          const line1 = body.lcdGreeting.slice(0, 16).padEnd(16, " ");
          const line2 = device.attributes?.line2 ?? "PM:38.5 CO2:520 ";
          const nextAttrs = { ...device.attributes, line1, line2 };
          await prisma.device.update({
            where: { id: device.id },
            data: { attributes: nextAttrs, lastActive: new Date() }
          });
          sseHub?.emit("device.updated", {
            id: device.id,
            attributes: nextAttrs,
            lastActive: new Date().toISOString()
          });

          if (gateway.online && mqttAdapter?.sendCommand) {
            const cmd = await prisma.commandLog.create({
              data: {
                correlationId: `lcd_${Date.now()}_${device.id.slice(-4)}`,
                gatewayId: gateway.id,
                deviceId: device.id,
                type: "lcd",
                payload: { lines: [line1, line2] },
                status: "PENDING"
              }
            });
            await mqttAdapter.sendCommand({
              gateway,
              device,
              commandLog: cmd,
              target: { kind: "I2C", addr: "0x27" },
              op: "lcd",
              value: { lines: [line1, line2] }
            });
            mqttAdapter.clearManualOverride?.(existing.id, "LCD_1602");
            mqttAdapter.updateVirtualGreeting?.(gateway.macAddress, body.lcdGreeting);
          } else {
            mqttAdapter?.updateVirtualGreeting?.(gateway.macAddress, body.lcdGreeting);
          }
        }
      }

      sseHub?.emit("diorama.updated", { id: updated.id });
      res.json(updated);
    })
  );

  // DELETE /api/dioramas/:id
  router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.diorama.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }
      await prisma.diorama.delete({ where: { id: req.params.id } });
      sseHub?.emit("diorama.updated", { id: req.params.id, deleted: true });
      res.status(204).end();
    })
  );

  // PUT / DELETE /api/dioramas/:id/gateways/:gatewayId
  router.put(
    "/:id/gateways/:gatewayId",
    asyncHandler(async (req, res) => {
      const diorama = await prisma.diorama.findUnique({ where: { id: req.params.id } });
      if (!diorama) throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      const gw = await prisma.gateway.findUnique({ where: { id: req.params.gatewayId } });
      if (!gw) throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${req.params.gatewayId}`);

      const updated = await prisma.gateway.update({
        where: { id: gw.id },
        data: { dioramaId: diorama.id }
      });
      sseHub?.emit("diorama.updated", { id: diorama.id });
      sseHub?.emit("gateway.updated", { id: gw.id, dioramaId: diorama.id });
      res.json(updated);
    })
  );

  router.delete(
    "/:id/gateways/:gatewayId",
    asyncHandler(async (req, res) => {
      const gw = await prisma.gateway.findUnique({ where: { id: req.params.gatewayId } });
      if (!gw || gw.dioramaId !== req.params.id) {
        throw new AppError(404, "NOT_FOUND", "Gateway không thuộc sa bàn này.");
      }
      const updated = await prisma.gateway.update({
        where: { id: gw.id },
        data: { dioramaId: null }
      });
      sseHub?.emit("diorama.updated", { id: req.params.id });
      sseHub?.emit("gateway.updated", { id: gw.id, dioramaId: null });
      res.json(updated);
    })
  );

  // GET /api/dioramas/:id/view
  router.get(
    "/:id/view",
    asyncHandler(async (req, res) => {
      const diorama = await prisma.diorama.findUnique({
        where: { id: req.params.id },
        include: {
          scenario: true,
          gateways: {
            include: { devices: true }
          },
          objectBindings: true,
          animationBindings: true,
          objectTopics: {
            include: {
              topic: {
                include: { components: { orderBy: { sortOrder: "asc" } } }
              }
            }
          }
        }
      });
      if (!diorama) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }

      const devices = diorama.gateways.flatMap((g) =>
        g.devices.map((d) => ({
          id: d.id,
          slug: d.slug,
          name: d.name,
          deviceType: d.deviceType,
          kind: d.kind,
          gatewayId: g.id,
          gatewayName: g.name,
          status: Boolean(d.attributes?.status),
          attributes: d.attributes,
          attributeMapping: d.attributeMapping
        }))
      );

      const topicsMap = new Map();
      for (const ot of diorama.objectTopics) {
        if (ot.topic) topicsMap.set(ot.topic.id, ot.topic);
      }

      res.json({
        dioramaId: diorama.id,
        name: diorama.name,
        sceneType: diorama.sceneType,
        proceduralKey: diorama.proceduralKey,
        modelUrl: diorama.modelUrl,
        lcdGreeting: diorama.lcdGreeting,
        scenario: diorama.scenario,
        gatewayIds: diorama.gateways.map((g) => g.id),
        devices,
        bindings: diorama.objectBindings.map((b) => ({
          objectName: b.objectName,
          deviceId: b.deviceId
        })),
        animationBindings: diorama.animationBindings.map((a) => ({
          clipName: a.clipName,
          deviceId: a.deviceId,
          trigger: a.trigger
        })),
        objectTopics: diorama.objectTopics.map((ot) => ({
          objectName: ot.objectName,
          topicId: ot.topicId
        })),
        topics: [...topicsMap.values()]
      });
    })
  );

  // POST /api/dioramas/:id/model (multipart .glb OR JSON { modelUrl })
  router.post(
    "/:id/model",
    handleModelUpload,
    asyncHandler(async (req, res) => {
      const existing = await prisma.diorama.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        if (req.file?.path) {
          try { unlinkSync(req.file.path); } catch {}
        }
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }

      let modelUrl = null;
      if (req.file) {
        modelUrl = `/uploads/${req.file.filename}`;
      } else {
        const parsed = z.object({ modelUrl: z.string().trim().min(1) }).parse(req.body);
        const rawUrl = parsed.modelUrl;
        const isSafeUrl =
          (rawUrl.startsWith("/uploads/") || rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) &&
          /\.glb(?:[?#].*)?$/i.test(rawUrl);
        if (!isSafeUrl) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "modelUrl phải bắt đầu bằng /uploads/, http:// hoặc https:// và có phần mở rộng .glb."
          );
        }
        modelUrl = rawUrl;
      }

      if (existing.modelUrl?.startsWith("/uploads/") && existing.modelUrl !== modelUrl) {
        const oldLocalFile = resolve(uploadDir, existing.modelUrl.replace("/uploads/", ""));
        try { unlinkSync(oldLocalFile); } catch {}
      }

      const updated = await prisma.diorama.update({
        where: { id: existing.id },
        data: { modelUrl, sceneType: "glb" }
      });

      sseHub?.emit("diorama.updated", { id: updated.id });
      res.json({ id: updated.id, modelUrl: updated.modelUrl, sceneType: updated.sceneType });
    })
  );

  // DELETE /api/dioramas/:id/model
  router.delete(
    "/:id/model",
    asyncHandler(async (req, res) => {
      const existing = await prisma.diorama.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }

      if (existing.modelUrl?.startsWith("/uploads/")) {
        const localFile = resolve(uploadDir, existing.modelUrl.replace("/uploads/", ""));
        try { unlinkSync(localFile); } catch {}
      }

      const updated = await prisma.$transaction(async (tx) => {
        await tx.dioramaObjectBinding.deleteMany({ where: { dioramaId: existing.id } });
        await tx.dioramaAnimationBinding.deleteMany({ where: { dioramaId: existing.id } });
        return tx.diorama.update({
          where: { id: existing.id },
          data: {
            modelUrl: null,
            sceneType: "procedural",
            proceduralKey: existing.proceduralKey ?? "weather_station"
          }
        });
      });

      sseHub?.emit("diorama.updated", { id: updated.id });
      res.json({ id: updated.id, modelUrl: null, sceneType: updated.sceneType });
    })
  );

  // 3D Object Binding
  router.put(
    "/:id/bindings/:objectName",
    asyncHandler(async (req, res) => {
      const { deviceId } = z.object({ deviceId: z.string().trim().min(1) }).parse(req.body);
      const [dio, dev] = await Promise.all([
        prisma.diorama.findUnique({ where: { id: req.params.id }, select: { id: true } }),
        prisma.device.findUnique({ where: { id: deviceId }, select: { id: true } })
      ]);
      if (!dio) throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      if (!dev) throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${deviceId}`);

      const binding = await prisma.dioramaObjectBinding.upsert({
        where: {
          dioramaId_objectName: { dioramaId: req.params.id, objectName: req.params.objectName }
        },
        update: { deviceId },
        create: { dioramaId: req.params.id, objectName: req.params.objectName, deviceId }
      });
      sseHub?.emit("diorama.updated", { id: req.params.id });
      res.json(binding);
    })
  );

  router.delete(
    "/:id/bindings/:objectName",
    asyncHandler(async (req, res) => {
      await prisma.dioramaObjectBinding.deleteMany({
        where: { dioramaId: req.params.id, objectName: req.params.objectName }
      });
      sseHub?.emit("diorama.updated", { id: req.params.id });
      res.status(204).end();
    })
  );

  // 3D Animation Bindings
  router.put(
    "/:id/animations/:clipName",
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          deviceId: z.string().trim().min(1),
          trigger: z.enum(["WHILE_ON", "ON_TURN_ON", "ON_TURN_OFF"]).default("WHILE_ON")
        })
        .parse(req.body);

      const [dio, dev] = await Promise.all([
        prisma.diorama.findUnique({ where: { id: req.params.id }, select: { id: true } }),
        prisma.device.findUnique({ where: { id: body.deviceId }, select: { id: true } })
      ]);
      if (!dio) throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      if (!dev) throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${body.deviceId}`);

      const binding = await prisma.dioramaAnimationBinding.upsert({
        where: {
          dioramaId_clipName: { dioramaId: req.params.id, clipName: req.params.clipName }
        },
        update: { deviceId: body.deviceId, trigger: body.trigger },
        create: {
          dioramaId: req.params.id,
          clipName: req.params.clipName,
          deviceId: body.deviceId,
          trigger: body.trigger
        }
      });
      sseHub?.emit("diorama.updated", { id: req.params.id });
      res.json(binding);
    })
  );

  router.delete(
    "/:id/animations/:clipName",
    asyncHandler(async (req, res) => {
      await prisma.dioramaAnimationBinding.deleteMany({
        where: { dioramaId: req.params.id, clipName: req.params.clipName }
      });
      sseHub?.emit("diorama.updated", { id: req.params.id });
      res.status(204).end();
    })
  );

  router.post(
    "/:id/animations/batch",
    asyncHandler(async (req, res) => {
      const { suggestions } = z
        .object({
          suggestions: z.array(
            z.object({
              clipName: z.string().trim().min(1),
              deviceId: z.string().trim().min(1),
              trigger: z.enum(["WHILE_ON", "ON_TURN_ON", "ON_TURN_OFF"]).default("WHILE_ON")
            })
          )
        })
        .parse(req.body);

      const dio = await prisma.diorama.findUnique({ where: { id: req.params.id }, select: { id: true } });
      if (!dio) throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);

      const results = [];
      for (const s of suggestions) {
        const dev = await prisma.device.findUnique({ where: { id: s.deviceId }, select: { id: true } });
        if (!dev) throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${s.deviceId}`);
        const row = await prisma.dioramaAnimationBinding.upsert({
          where: {
            dioramaId_clipName: { dioramaId: req.params.id, clipName: s.clipName }
          },
          update: { deviceId: s.deviceId, trigger: s.trigger },
          create: {
            dioramaId: req.params.id,
            clipName: s.clipName,
            deviceId: s.deviceId,
            trigger: s.trigger
          }
        });
        results.push(row);
      }
      sseHub?.emit("diorama.updated", { id: req.params.id });
      res.json({ data: results });
    })
  );

  // 3D Learning Topic Binding
  router.put(
    "/:id/topics/:objectName",
    asyncHandler(async (req, res) => {
      const { topicId } = z.object({ topicId: z.string().trim().nullable() }).parse(req.body);
      const dio = await prisma.diorama.findUnique({ where: { id: req.params.id }, select: { id: true } });
      if (!dio) throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);

      if (topicId === null) {
        await prisma.dioramaObjectTopic.deleteMany({
          where: { dioramaId: req.params.id, objectName: req.params.objectName }
        });
        sseHub?.emit("diorama.updated", { id: req.params.id });
        return res.json({ objectName: req.params.objectName, topicId: null });
      }

      const topic = await prisma.learningTopic.findUnique({ where: { id: topicId }, select: { id: true } });
      if (!topic) throw new AppError(404, "NOT_FOUND", `Không tìm thấy chủ đề ${topicId}`);

      const binding = await prisma.dioramaObjectTopic.upsert({
        where: {
          dioramaId_objectName: { dioramaId: req.params.id, objectName: req.params.objectName }
        },
        update: { topicId },
        create: { dioramaId: req.params.id, objectName: req.params.objectName, topicId }
      });
      sseHub?.emit("diorama.updated", { id: req.params.id });
      return res.json(binding);
    })
  );

  // Scenario Activate / Deactivate / Stimuli Injection
  router.post(
    "/:id/scenario/activate",
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          scenarioId: z.string().trim().min(1),
          mode: z.enum(["autonomous", "manual"]).default("autonomous")
        })
        .parse(req.body);

      const diorama = await prisma.diorama.findUnique({ where: { id: req.params.id } });
      if (!diorama) throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);

      await prisma.diorama.update({
        where: { id: diorama.id },
        data: { scenarioId: body.scenarioId }
      });
      scenarioRuntime.set(diorama.id, {
        scenarioId: body.scenarioId,
        mode: body.mode,
        memory: {},
        lcdPage: 0
      });
      mqttAdapter?.setScenarioMode?.(diorama.id, {
        scenarioId: body.scenarioId,
        mode: body.mode
      });

      sseHub?.emit("diorama.updated", { id: diorama.id });
      res.json({ active: true, dioramaId: diorama.id, scenarioId: body.scenarioId, mode: body.mode });
    })
  );

  router.post(
    "/:id/scenario/deactivate",
    asyncHandler(async (req, res) => {
      scenarioRuntime.delete(req.params.id);
      mqttAdapter?.setScenarioMode?.(req.params.id, { scenarioId: null, mode: "manual" });
      res.json({ active: false, dioramaId: req.params.id });
    })
  );

  router.post(
    "/:id/stimuli",
    asyncHandler(async (req, res) => {
      const body = StimulusSchema.parse(req.body);
      const diorama = await prisma.diorama.findUnique({
        where: { id: req.params.id },
        include: {
          scenario: true,
          gateways: { include: { devices: { include: { ports: true } } } }
        }
      });
      if (!diorama) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn ${req.params.id}`);
      }

      const gateway = diorama.gateways[0];
      if (!gateway) {
        throw new AppError(409, "NO_GATEWAY", "Sa bàn chưa gắn gateway.");
      }

      // Live MQTT mode: inject strictly over down/sim so telemetry, calibration & DO commands flow over MQTT
      if (mqttAdapter?.isLiveMqtt && mqttAdapter?.sendStimulus) {
        await mqttAdapter.sendStimulus({
          gateway,
          inject: {
            ...(body.pm25 !== undefined ? { pm25: body.pm25, ai1Volts: pm25ToVolts(body.pm25) } : {}),
            ...(body.co2 !== undefined ? { co2: body.co2, ai2Volts: co2ToVolts(body.co2) } : {}),
            ...(body.temp !== undefined ? { temp: body.temp, ai3Volts: tempCToVolts(body.temp) } : {}),
            ...(body.humidity !== undefined ? { humidity: body.humidity } : {}),
            ...(body.buttonPress !== undefined ? { buttonPress: body.buttonPress } : {}),
            ...(body.dragging !== undefined ? { dragging: body.dragging } : {})
          }
        });
        return res.status(202).json({
          accepted: true,
          dioramaId: diorama.id,
          via: "mqtt"
        });
      }

      const state = scenarioRuntime.get(diorama.id) ?? {
        scenarioId: diorama.scenarioId,
        mode: "autonomous",
        memory: {},
        lcdPage: 0
      };
      if (body.buttonPress) {
        state.lcdPage = (state.lcdPage + 1) % 2;
      }
      scenarioRuntime.set(diorama.id, state);

      const devices = gateway.devices;
      const now = new Date();

      const byType = (t) => devices.find((d) => d.deviceType === t);
      const dustDev = byType("DUST_PM25");
      const co2Dev = byType("CO2_SENSOR");
      const dhtDev = byType("TEMP_HUMIDITY");
      const btnDev = byType("BUTTON");
      const lcdDev = byType("LCD_1602");

      const currentPm25 = body.pm25 ?? Number(dustDev?.attributes?.value ?? 38.5);
      const currentCo2 = body.co2 ?? Number(co2Dev?.attributes?.value ?? 520);
      const currentTemp = body.temp ?? Number(dhtDev?.attributes?.temp ?? 27.8);
      const currentHum = body.humidity ?? Number(dhtDev?.attributes?.humidity ?? 64);

      if (dustDev && body.pm25 !== undefined) {
        const nextAttrs = calibrateDeviceAttributes("DUST_PM25", {
          volts: pm25ToVolts(currentPm25),
          co2Context: currentCo2,
          currentAttrs: dustDev.attributes
        });
        nextAttrs.value = currentPm25;
        await prisma.device.update({ where: { id: dustDev.id }, data: { attributes: nextAttrs, lastActive: now } });
        sseHub?.emit("device.updated", { id: dustDev.id, attributes: nextAttrs, lastActive: now.toISOString() });
      }

      if (co2Dev && body.co2 !== undefined) {
        const nextAttrs = calibrateDeviceAttributes("CO2_SENSOR", {
          volts: co2ToVolts(currentCo2),
          currentAttrs: co2Dev.attributes
        });
        nextAttrs.value = currentCo2;
        await prisma.device.update({ where: { id: co2Dev.id }, data: { attributes: nextAttrs, lastActive: now } });
        sseHub?.emit("device.updated", { id: co2Dev.id, attributes: nextAttrs, lastActive: now.toISOString() });
      }

      if (dhtDev && (body.temp !== undefined || body.humidity !== undefined)) {
        const nextAttrs = calibrateDeviceAttributes("TEMP_HUMIDITY", {
          volts: tempCToVolts(currentTemp),
          onewire: { tempC: currentTemp, humPct: currentHum },
          currentAttrs: dhtDev.attributes
        });
        await prisma.device.update({ where: { id: dhtDev.id }, data: { attributes: nextAttrs, lastActive: now } });
        sseHub?.emit("device.updated", { id: dhtDev.id, attributes: nextAttrs, lastActive: now.toISOString() });
      }

      if (btnDev && body.buttonPress !== undefined) {
        const nextAttrs = { ...btnDev.attributes, status: body.buttonPress };
        await prisma.device.update({ where: { id: btnDev.id }, data: { attributes: nextAttrs, lastActive: now } });
        sseHub?.emit("device.updated", { id: btnDev.id, attributes: nextAttrs, lastActive: now.toISOString() });
      }

      // Autonomous Scenario #11 rule evaluation
      let ruleResult = null;
      if (state.mode === "autonomous" && diorama.scenario?.rules) {
        ruleResult = evaluateScenarioRules(
          diorama.scenario.rules,
          {
            "DUST_PM25.value": currentPm25,
            "CO2_SENSOR.value": currentCo2,
            "TEMP_HUMIDITY.temp": currentTemp,
            "TEMP_HUMIDITY.humidity": currentHum
          },
          state.memory
        );

        for (const [actType, actAttrs] of Object.entries(ruleResult.actuatorState)) {
          const actDev = byType(actType);
          if (!actDev) continue;
          const nextAttrs = { ...actDev.attributes, ...actAttrs };
          await prisma.device.update({ where: { id: actDev.id }, data: { attributes: nextAttrs, lastActive: now } });
          sseHub?.emit("device.updated", { id: actDev.id, attributes: nextAttrs, lastActive: now.toISOString() });
        }

        if (lcdDev) {
          const [line1, line2] = formatScenario11LcdLines({
            lcdGreeting: diorama.lcdGreeting,
            pm25: currentPm25,
            co2: currentCo2,
            temp: currentTemp,
            humidity: currentHum,
            page: state.lcdPage
          });
          const nextLcd = { ...lcdDev.attributes, status: true, line1, line2 };
          await prisma.device.update({ where: { id: lcdDev.id }, data: { attributes: nextLcd, lastActive: now } });
          sseHub?.emit("device.updated", { id: lcdDev.id, attributes: nextLcd, lastActive: now.toISOString() });
        }

        for (const f of ruleResult.firedRules) {
          if (f.branch === "then") {
            sseHub?.emit("scenario.event", { dioramaId: diorama.id, ruleId: f.id, fired: f.branch });
          }
        }
      }

      const aqi = computeAqi(currentPm25, currentCo2);
      sseHub?.emit("telemetry", {
        gatewayId: gateway.id,
        ts: now.getTime(),
        pm25: currentPm25,
        co2: currentCo2,
        temp: currentTemp,
        humidity: currentHum,
        aqi: aqi.score,
        aqiLabel: aqi.label
      });

      res.status(202).json({
        accepted: true,
        dioramaId: diorama.id,
        mode: state.mode,
        aqi,
        actuators: ruleResult?.flatActuatorState ?? null
      });
    })
  );

  return router;
}
