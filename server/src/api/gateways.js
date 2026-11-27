import { Router } from "express";
import { z } from "zod";
import { AppError } from "../services/ports.js";
import { asyncHandler, buildUsedPortsMap } from "./helpers.js";

const ProbeSchema = z.object({
  macAddress: z.string().trim().min(1)
});

const CreateGatewaySchema = z.object({
  name: z.string().trim().min(1),
  macAddress: z.string().trim().min(1),
  boardModel: z.enum(["WAVESHARE_S3_8DI_8RO", "ESP32_DEVKIT_V1"]).default("WAVESHARE_S3_8DI_8RO"),
  isVirtual: z.boolean().default(true),
  config: z.any().optional(),
  dioramaId: z.string().trim().nullable().optional()
});

const PatchGatewaySchema = z.object({
  name: z.string().trim().min(1).optional(),
  macAddress: z.string().trim().min(1).optional(),
  dioramaId: z.string().trim().nullable().optional()
});

export function createGatewaysRouter({ prisma, sseHub, mqttAdapter }) {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const gateways = await prisma.gateway.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { devices: true } } }
      });

      res.json({
        data: gateways.map((g) => ({
          id: g.id,
          name: g.name,
          macAddress: g.macAddress,
          boardModel: g.boardModel,
          isVirtual: g.isVirtual,
          online: g.online,
          lastSeenAt: g.lastSeenAt,
          dioramaId: g.dioramaId,
          deviceCount: g._count.devices,
          scanned: Boolean(g.configScannedAt),
          config: g.config
        }))
      });
    })
  );

  router.post(
    "/probe",
    asyncHandler(async (req, res) => {
      const { macAddress } = ProbeSchema.parse(req.body);
      const config = await mqttAdapter.probeGateway(macAddress);
      res.json({ macAddress, config });
    })
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
      const body = CreateGatewaySchema.parse(req.body);
      const exists = await prisma.gateway.findUnique({ where: { macAddress: body.macAddress } });
      if (exists) {
        throw new AppError(409, "MAC_EXISTS", `Địa chỉ MAC "${body.macAddress}" đã tồn tại trên hệ thống.`);
      }

      const gateway = await prisma.gateway.create({
        data: {
          name: body.name,
          macAddress: body.macAddress,
          boardModel: body.boardModel,
          isVirtual: body.isVirtual,
          online: body.isVirtual,
          lastSeenAt: body.isVirtual ? new Date() : null,
          config: body.config ?? null,
          configScannedAt: body.config ? new Date() : null,
          dioramaId: body.dioramaId ?? null
        }
      });

      if (gateway.isVirtual && mqttAdapter?.registerVirtualGateway) {
        await mqttAdapter.registerVirtualGateway(gateway);
      }

      sseHub?.emit("gateway.updated", { id: gateway.id, online: gateway.online });
      res.status(201).json(gateway);
    })
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const gateway = await prisma.gateway.findUnique({
        where: { id: req.params.id },
        include: {
          diorama: { select: { id: true, name: true } },
          devices: { include: { ports: true }, orderBy: { createdAt: "asc" } },
          ports: { include: { device: { select: { name: true } } } }
        }
      });
      if (!gateway) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${req.params.id}`);
      }

      const { ipAddress: _omittedIp, ...safeGateway } = gateway;
      res.json({
        ...safeGateway,
        usedPorts: buildUsedPortsMap(gateway.ports)
      });
    })
  );

  router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      const body = PatchGatewaySchema.parse(req.body);
      const existing = await prisma.gateway.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${req.params.id}`);
      }

      if (body.macAddress && body.macAddress !== existing.macAddress) {
        const dup = await prisma.gateway.findUnique({ where: { macAddress: body.macAddress } });
        if (dup) {
          throw new AppError(409, "MAC_EXISTS", `Địa chỉ MAC "${body.macAddress}" đã tồn tại.`);
        }
      }

      const updated = await prisma.gateway.update({
        where: { id: existing.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.macAddress !== undefined ? { macAddress: body.macAddress } : {}),
          ...(body.dioramaId !== undefined ? { dioramaId: body.dioramaId } : {})
        },
        include: { diorama: { select: { lcdGreeting: true } } }
      });

      if (existing.isVirtual && body.macAddress && body.macAddress !== existing.macAddress) {
        if (mqttAdapter?.unregisterVirtualGateway) {
          await mqttAdapter.unregisterVirtualGateway(existing.macAddress);
        }
        if (mqttAdapter?.registerVirtualGateway) {
          await mqttAdapter.registerVirtualGateway(updated);
        }
      }

      sseHub?.emit("gateway.updated", { id: updated.id, dioramaId: updated.dioramaId });
      res.json(updated);
    })
  );

  router.post(
    "/:id/rescan",
    asyncHandler(async (req, res) => {
      const existing = await prisma.gateway.findUnique({ where: { id: req.params.id } });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${req.params.id}`);
      }

      const config = await mqttAdapter.probeGateway(existing.macAddress);
      const now = new Date();
      const updated = await prisma.gateway.update({
        where: { id: existing.id },
        data: { config, configScannedAt: now, online: true, lastSeenAt: now }
      });

      sseHub?.emit("gateway.updated", { id: updated.id, online: true, lastSeenAt: now.toISOString() });
      res.json(updated);
    })
  );

  router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.gateway.findUnique({
        where: { id: req.params.id },
        include: { _count: { select: { devices: true } } }
      });
      if (!existing) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${req.params.id}`);
      }

      if (existing._count.devices > 0) {
        throw new AppError(
          409,
          "HAS_DEPENDENTS",
          `Gateway "${existing.name}" đang có ${existing._count.devices} thiết bị. Cần xoá hoặc tách các thiết bị trước.`,
          { deviceCount: existing._count.devices }
        );
      }

      if (existing.isVirtual && mqttAdapter?.unregisterVirtualGateway) {
        await mqttAdapter.unregisterVirtualGateway(existing.macAddress);
      }

      await prisma.gateway.delete({ where: { id: existing.id } });
      sseHub?.emit("gateway.updated", { id: existing.id, deleted: true });
      res.status(204).end();
    })
  );

  return router;
}
