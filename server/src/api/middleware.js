import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "./helpers.js";

const portPatchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  physicalPort: z.string().min(1).max(40).optional(),
  topic: z.string().min(1).max(160).optional(),
  key: z.string().min(1).max(40).optional()
});

const batchPortsSchema = z.object({
  ports: z
    .array(
      portPatchSchema.extend({
        port: z.number().int().min(1).max(8)
      })
    )
    .min(1)
    .max(8)
});

const brokerPatchSchema = z.object({
  protocol: z.enum(["mqtt", "mqtts"]).default("mqtt"),
  host: z.string().min(1).max(160),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(120).optional().default(""),
  password: z.string().max(200).optional(),
  clientId: z.string().min(1).max(80),
  keepaliveS: z.number().int().min(5).max(300).optional().default(30)
});

const runtimePatchSchema = z.object({
  gatewayId: z.string().min(2).max(64).optional(),
  intervalS: z.number().int().min(1).max(300).optional(),
  lcdGreet: z.string().max(16).optional(),
  calib: z
    .record(z.string(), z.tuple([z.number(), z.number(), z.number(), z.number()]))
    .optional()
});

const testActionSchema = z.object({
  action: z.enum(["state", "notif", "set", "set_batch", "infor", "scan"]),
  port: z.number().int().min(0).max(8).optional(),
  value: z.union([z.number(), z.string(), z.boolean()]).optional()
});

export function createMiddlewareRouter({ companyAdapter }) {
  const router = Router();

  router.get(
    "/config",
    asyncHandler(async (_req, res) => {
      res.json({ data: companyAdapter.getConfigSnapshot() });
    })
  );

  router.patch(
    "/config/broker",
    asyncHandler(async (req, res) => {
      const patch = brokerPatchSchema.parse(req.body);
      const result = await companyAdapter.updateBroker(patch);
      res.json({ data: result.config });
    })
  );

  router.put(
    "/config/ports/:port",
    asyncHandler(async (req, res) => {
      const patch = portPatchSchema.parse(req.body);
      const result = companyAdapter.updateSinglePort(Number(req.params.port), patch, {
        fromMw: false
      });
      res.json({ data: result.config, published: result.published });
    })
  );

  router.put(
    "/config/ports",
    asyncHandler(async (req, res) => {
      const { ports } = batchPortsSchema.parse(req.body);
      const result = companyAdapter.updateAllPorts(ports, { fromMw: false });
      res.json({ data: result.config, published: result.published });
    })
  );

  router.patch(
    "/config/runtime",
    asyncHandler(async (req, res) => {
      const patch = runtimePatchSchema.parse(req.body);
      const result = companyAdapter.updateRuntime(patch);
      res.json({ data: result.config, published: result.published });
    })
  );

  router.post(
    "/config/reset",
    asyncHandler(async (_req, res) => {
      const result = companyAdapter.resetToDefault();
      res.json({ data: result.config, published: result.published });
    })
  );

  router.post(
    "/test",
    asyncHandler(async (req, res) => {
      const { action, port, value } = testActionSchema.parse(req.body);
      const result = companyAdapter.runProtocolTest(action, { port, value });
      res.json({ data: result, config: companyAdapter.getConfigSnapshot() });
    })
  );

  return router;
}
