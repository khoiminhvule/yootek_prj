import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  AppError,
  DEVICE_TYPE_SPECS,
  assignPortInDb,
  syncDeviceAttributeMapping
} from "../services/ports.js";
import { calibrateDeviceAttributes } from "../services/calibration.js";
import {
  asyncHandler,
  buildUsedPortsMap,
  defaultAttributesForType
} from "./helpers.js";

const DeviceTypeEnum = z.enum(Object.keys(DEVICE_TYPE_SPECS));

const CreateDeviceSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().optional().nullable(),
  deviceType: DeviceTypeEnum,
  gatewayId: z.string().trim().nullable().optional(),
  ipAddress: z.string().trim().nullable().optional()
});

const PatchDeviceSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().optional().nullable(),
  ipAddress: z.string().trim().optional().nullable(),
  deviceType: DeviceTypeEnum.optional()
});

const AssignPortSchema = z.object({
  portKind: z.enum(["DI", "DO", "AI", "PWM", "I2C", "SPI", "ONEWIRE"]),
  portIndex: z.number().int(),
  busAddress: z.string().trim().nullable().optional(),
  mode: z.string().trim().nullable().optional()
});

export function createDevicesRouter({ prisma, sseHub, mqttAdapter }) {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const { gatewayId, dioramaId, type, kind } = req.query;
      const where = {};
      if (gatewayId) where.gatewayId = String(gatewayId);
      if (type) where.deviceType = String(type);
      if (kind) where.kind = String(kind);
      if (dioramaId) {
        where.gateway = { dioramaId: String(dioramaId) };
      }

      const devices = await prisma.device.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: { gateway: { select: { id: true, name: true, macAddress: true, dioramaId: true } } }
      });

      const data = devices.map((d) => ({
        ...d,
        gatewayName: d.gateway?.name ?? null
      }));
      const onCount = data.filter((d) => Boolean(d.attributes?.status)).length;

      res.json({
        data,
        summary: { total: data.length, on: onCount }
      });
    })
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const body = CreateDeviceSchema.parse(req.body);
      const spec = DEVICE_TYPE_SPECS[body.deviceType];

      if (body.gatewayId) {
        const gw = await prisma.gateway.findUnique({ where: { id: body.gatewayId } });
        if (!gw) {
          throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${body.gatewayId}`);
        }
      }

      const device = await prisma.device.create({
        data: {
          name: body.name,
          description: body.description ?? null,
          deviceType: body.deviceType,
          kind: spec.kind,
          ipAddress: body.ipAddress ?? null,
          gatewayId: body.gatewayId ?? null,
          attributes: defaultAttributesForType(body.deviceType),
          attributeMapping: {},
          lastActive: new Date()
        }
      });

      sseHub?.emit("device.updated", { id: device.id, attributes: device.attributes });
      res.status(201).json(device);
    })
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const device = await prisma.device.findUnique({
        where: { id: req.params.id },
        include: {
          gateway: {
            include: {
              ports: { include: { device: { select: { name: true } } } }
            }
          },
          ports: true
        }
      });
      if (!device) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${req.params.id}`);
      }

      const { gateway, ...rest } = device;
      res.json({
        ...rest,
        gateway: gateway
          ? { id: gateway.id, name: gateway.name, macAddress: gateway.macAddress, online: gateway.online }
          : null,
        usedPorts: gateway ? buildUsedPortsMap(gateway.ports) : {}
      });
    })
  );

  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const body = PatchDeviceSchema.parse(req.body);
      const existing = await prisma.device.findUnique({
        where: { id: req.params.id },
        include: { ports: true }
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${req.params.id}`);
      }

      const nextType = body.deviceType ?? existing.deviceType;
      const nextSpec = DEVICE_TYPE_SPECS[nextType];
      const nextKind = nextSpec.kind;

      // Clear incompatible port assignments if deviceType changed
      let attributeMapping = existing.attributeMapping;
      if (nextType !== existing.deviceType && existing.ports.length > 0) {
        const incompatible = existing.ports.filter(
          (p) => !nextSpec.allowedPortKinds.includes(p.portKind) || !nextSpec.allowedAttrs.includes(p.attrKey)
        );
        if (incompatible.length > 0) {
          await prisma.portAssignment.deleteMany({
            where: { id: { in: incompatible.map((p) => p.id) } }
          });
          attributeMapping = await syncDeviceAttributeMapping(prisma, existing.id);
        }
      }

      const updated = await prisma.device.update({
        where: { id: existing.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.ipAddress !== undefined ? { ipAddress: body.ipAddress } : {}),
          deviceType: nextType,
          kind: nextKind,
          attributeMapping
        }
      });

      sseHub?.emit("device.updated", {
        id: updated.id,
        attributes: updated.attributes,
        attributeMapping: updated.attributeMapping
      });
      res.json(updated);
    })
  );

  router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.device.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${req.params.id}`);
      }
      await prisma.device.delete({ where: { id: existing.id } });
      sseHub?.emit("device.updated", { id: existing.id, deleted: true });
      res.setHeader("X-Port-Cleanup-Notice", "Gateway port configuration must be updated manually if needed");
      res.status(204).end();
    })
  );

  async function loadOnlineDeviceAndDispatch({ deviceId, type, op, attrKey, findPort, buildTarget, buildPayload, value }) {
    const device = await prisma.device.findUnique({
      where: { id: deviceId },
      include: { gateway: true, ports: true }
    });
    if (!device) throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${deviceId}`);
    if (!device.gateway) throw new AppError(409, "NO_GATEWAY", "Thiết bị chưa được gắn vào gateway.");
    if (!device.gateway.online) {
      throw new AppError(409, "GATEWAY_OFFLINE", `Gateway "${device.gateway.name}" đang ngoại tuyến.`);
    }

    const port = findPort(device);
    if (!port) {
      throw new AppError(422, "PORT_NOT_CONFIGURED", `Thiết bị chưa được cấu hình chân vật lý cho "${attrKey}".`);
    }

    const cid = `cmd_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const target = buildTarget(port);
    const commandLog = await prisma.commandLog.create({
      data: {
        correlationId: cid,
        gatewayId: device.gateway.id,
        deviceId: device.id,
        type,
        payload: buildPayload(port, device),
        status: "PENDING"
      }
    });

    await mqttAdapter.sendCommand({
      gateway: device.gateway,
      device,
      commandLog,
      op,
      attrKey,
      target,
      value
    });

    return { device, port, cid, commandLog };
  }

  // POST /api/devices/:id/toggle
  router.post(
    "/:id/toggle",
    asyncHandler(async (req, res) => {
      const { device, port, cid, commandLog } = await loadOnlineDeviceAndDispatch({
        deviceId: req.params.id,
        type: "toggle",
        op: "toggle",
        attrKey: "status",
        findPort: (d) => {
          if (d.kind !== "ACTUATOR") {
            throw new AppError(
              422,
              "NOT_CONTROLLABLE",
              `Thiết bị "${d.name}" là cảm biến (${d.deviceType}), không hỗ trợ lệnh bật/tắt.`
            );
          }
          return d.ports.find((p) => p.attrKey === "status");
        },
        buildTarget: (p) => ({ kind: p.portKind, index: p.portIndex }),
        buildPayload: (p, d) => ({
          port: { kind: p.portKind, index: p.portIndex },
          expectedOn: !Boolean(d.attributes?.status)
        }),
        value: undefined
      });

      res.status(202).json({
        commandId: commandLog.id,
        cid,
        gatewayId: device.gateway.id,
        port: { kind: port.portKind, index: port.portIndex },
        expectedOn: !Boolean(device.attributes?.status),
        timeoutMs: 8000
      });
    })
  );

  // POST /api/devices/:id/set
  router.post(
    "/:id/set",
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          attr: z.enum(["status", "brightness", "maxSpeed"]),
          value: z.union([z.boolean(), z.number()])
        })
        .parse(req.body);

      const { cid, commandLog } = await loadOnlineDeviceAndDispatch({
        deviceId: req.params.id,
        type: "set",
        op: "set",
        attrKey: body.attr,
        findPort: (d) => d.ports.find((p) => p.attrKey === body.attr) ?? d.ports[0],
        buildTarget: (p) => ({ kind: p.portKind, index: p.portIndex }),
        buildPayload: () => ({ attr: body.attr, value: body.value }),
        value: body.value
      });

      res.status(202).json({ commandId: commandLog.id, cid });
    })
  );

  // POST /api/devices/:id/lcd
  router.post(
    "/:id/lcd",
    asyncHandler(async (req, res) => {
      const { lines } = z
        .object({ lines: z.array(z.string().max(32)).min(1).max(2) })
        .parse(req.body);

      const { cid, commandLog } = await loadOnlineDeviceAndDispatch({
        deviceId: req.params.id,
        type: "lcd",
        op: "lcd",
        attrKey: "display",
        findPort: (d) => d.ports.find((p) => p.portKind === "I2C") ?? d.ports[0] ?? { busAddress: "0x27" },
        buildTarget: (p) => ({ kind: "I2C", addr: p.busAddress ?? "0x27" }),
        buildPayload: () => ({ lines }),
        value: { lines }
      });

      res.status(202).json({ commandId: commandLog.id, cid });
    })
  );

  // PUT /api/devices/:id/ports/:attrKey
  router.put(
    "/:id/ports/:attrKey",
    asyncHandler(async (req, res) => {
      const body = AssignPortSchema.parse(req.body);
      const { id: deviceId, attrKey } = req.params;

      const device = await prisma.device.findUnique({
        where: { id: deviceId },
        include: { gateway: true }
      });
      if (!device) throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${deviceId}`);
      if (!device.gateway) throw new AppError(409, "NO_GATEWAY", "Thiết bị chưa gắn vào gateway nào.");

      // Validate port conflict & kind compatibility BEFORE sending MQTT port assignment
      const { assertPortFree } = await import("../services/ports.js");
      await assertPortFree(prisma, {
        gatewayId: device.gateway.id,
        deviceId: device.id,
        attrKey,
        portKind: body.portKind,
        portIndex: body.portIndex,
        busAddress: body.busAddress ?? null,
        deviceType: device.deviceType,
        boardModel: device.gateway.boardModel
      });

      const ackResult = await mqttAdapter.assignPort({
        gateway: device.gateway,
        device,
        attrKey,
        portKind: body.portKind,
        portIndex: body.portIndex,
        busAddress: body.busAddress ?? null,
        mode: body.mode ?? null
      });

      const { assignment, attributeMapping } = await assignPortInDb(prisma, {
        gatewayId: device.gateway.id,
        deviceId: device.id,
        attrKey,
        portKind: body.portKind,
        portIndex: body.portIndex,
        busAddress: body.busAddress ?? null,
        mode: body.mode ?? null,
        acked: Boolean(ackResult.acked)
      });

      sseHub?.emit("device.updated", { id: device.id, attributeMapping });
      sseHub?.emit("gateway.updated", { id: device.gateway.id });

      res.json({
        assignment,
        attributeMapping,
        acked: Boolean(ackResult.acked),
        ackMs: ackResult.ackMs ?? 0
      });
    })
  );

  // DELETE /api/devices/:id/ports/:attrKey
  router.delete(
    "/:id/ports/:attrKey",
    asyncHandler(async (req, res) => {
      const { id: deviceId, attrKey } = req.params;
      const existing = await prisma.portAssignment.findUnique({
        where: { deviceId_attrKey: { deviceId, attrKey } },
        include: { gateway: true, device: true }
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy cấu hình port cho "${attrKey}".`);
      }

      if (mqttAdapter?.clearPort) {
        await mqttAdapter.clearPort({
          gateway: existing.gateway,
          device: existing.device,
          attrKey,
          portKind: existing.portKind,
          portIndex: existing.portIndex
        });
      }

      await prisma.portAssignment.delete({ where: { id: existing.id } });
      const attributeMapping = await syncDeviceAttributeMapping(prisma, deviceId);
      sseHub?.emit("device.updated", { id: deviceId, attributeMapping });
      res.json({ attributeMapping });
    })
  );

  // POST /api/devices/:id/simulate (Virtual gateway only)
  router.post(
    "/:id/simulate",
    asyncHandler(async (req, res) => {
      const { attrs } = z.object({ attrs: z.record(z.any()) }).parse(req.body);
      const device = await prisma.device.findUnique({
        where: { id: req.params.id },
        include: { gateway: true }
      });
      if (!device) throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${req.params.id}`);
      if (!device.gateway?.isVirtual) {
        throw new AppError(409, "NOT_VIRTUAL", "Chỉ hỗ trợ giả lập giá trị trên Virtual Gateway.");
      }

      let nextAttrs = { ...device.attributes, ...attrs };
      if (typeof attrs.volts === "number") {
        nextAttrs = calibrateDeviceAttributes(device.deviceType, {
          volts: attrs.volts,
          currentAttrs: nextAttrs
        });
      }

      const now = new Date();
      await prisma.device.update({
        where: { id: device.id },
        data: { attributes: nextAttrs, lastActive: now }
      });

      // Push simulated values to running VirtualGateway so subsequent 2s ticks preserve them
      if (mqttAdapter?.isLiveMqtt && mqttAdapter?.sendStimulus) {
        const inject = {};
        if (device.deviceType === "DUST_PM25" && typeof nextAttrs.value === "number") {
          inject.pm25 = nextAttrs.value;
        } else if (device.deviceType === "CO2_SENSOR" && typeof nextAttrs.value === "number") {
          inject.co2 = nextAttrs.value;
        } else if (device.deviceType === "TEMP_HUMIDITY") {
          if (typeof nextAttrs.temp === "number") inject.temp = nextAttrs.temp;
          if (typeof nextAttrs.humidity === "number") inject.humidity = nextAttrs.humidity;
        } else if (device.deviceType === "BUTTON" && nextAttrs.status !== undefined) {
          inject.buttonPress = Boolean(nextAttrs.status);
        }
        if (Object.keys(inject).length > 0) {
          await mqttAdapter.sendStimulus({ gateway: device.gateway, inject });
        }
      }

      const primaryKey = typeof nextAttrs.value === "number" ? "value" : typeof nextAttrs.temp === "number" ? "temp" : "status";
      await prisma.telemetrySample.create({
        data: {
          deviceId: device.id,
          ts: now,
          attrKey: primaryKey,
          numValue: typeof nextAttrs[primaryKey] === "number" ? nextAttrs[primaryKey] : nextAttrs[primaryKey] ? 1 : 0,
          strValue: String(nextAttrs[primaryKey] ?? "")
        }
      });

      sseHub?.emit("device.updated", {
        id: device.id,
        attributes: nextAttrs,
        lastActive: now.toISOString()
      });

      res.status(202).json({ id: device.id, attributes: nextAttrs });
    })
  );

  // GET /api/devices/:id/telemetry
  router.get(
    "/:id/telemetry",
    asyncHandler(async (req, res) => {
      const { attr, from, to, limit = "100" } = req.query;
      const where = { deviceId: req.params.id };
      if (attr) where.attrKey = String(attr);
      if (from || to) {
        where.ts = {};
        if (from) where.ts.gte = new Date(String(from));
        if (to) where.ts.lte = new Date(String(to));
      }

      const samples = await prisma.telemetrySample.findMany({
        where,
        orderBy: { ts: "desc" },
        take: Math.min(500, Math.max(1, Number(limit) || 100))
      });

      res.json({ samples });
    })
  );

  return router;
}
