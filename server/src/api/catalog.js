import { Router } from "express";
import { z } from "zod";
import { AppError } from "../services/ports.js";
import { asyncHandler } from "./helpers.js";

const SEEDED_TEMPLATE_SLUG = "c2-tram-quan-trac-moi-truong";

function sanitizeDeviceList(items = []) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    deviceType: item?.deviceType ?? null,
    label: String(item?.label ?? ""),
    qty: Number(item?.qty ?? 1) || 1,
    signal: String(item?.signal ?? "")
  }));
}

function serializeTemplateDetail(tpl) {
  if (!tpl) return tpl;
  const { estimatedCostVnd: _omittedCost, ...rest } = tpl;
  return {
    ...rest,
    bom: sanitizeDeviceList(tpl.bom)
  };
}

export function createCatalogRouter({ prisma }) {
  const templatesRouter = Router();
  const scenariosRouter = Router();
  const topicsRouter = Router();

  // ---- /api/templates ----
  templatesRouter.get(
    "/",
    asyncHandler(async (req, res) => {
      const where = req.query.level ? { level: String(req.query.level) } : {};
      const templates = await prisma.dioramaTemplate.findMany({
        where,
        orderBy: { createdAt: "asc" },
        include: { scenarios: { select: { id: true, slug: true, title: true } } }
      });

      res.json({
        data: templates.map((t) => {
          const deviceCount = (t.blueprint?.gateways ?? []).reduce(
            (sum, g) => sum + (g.devices?.length ?? 0),
            0
          );
          return {
            id: t.id,
            slug: t.slug,
            name: t.name,
            level: t.level,
            subject: t.subject,
            boardMode: t.boardMode,
            proceduralKey: t.proceduralKey,
            deviceCount,
            scenario: t.scenarios[0] ?? null
          };
        })
      });
    })
  );

  templatesRouter.get(
    "/:slugOrId",
    asyncHandler(async (req, res) => {
      const key = req.params.slugOrId;
      const tpl = await prisma.dioramaTemplate.findFirst({
        where: { OR: [{ id: key }, { slug: key }] },
        include: { scenarios: { select: { id: true, slug: true, title: true, durationS: true } } }
      });
      if (!tpl) {
        throw new AppError(404, "NOT_FOUND", `Không tìm thấy sa bàn mẫu ${key}`);
      }
      res.json(serializeTemplateDetail(tpl));
    })
  );

  templatesRouter.post(
    "/",
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          slug: z.string().trim().min(1).optional(),
          name: z.string().trim().min(1),
          level: z.enum(["PRIMARY", "SECONDARY", "HIGH"]).default("SECONDARY"),
          subject: z.string().trim().min(1),
          boardMode: z.enum(["ESP32_8DI8DO"]).default("ESP32_8DI8DO"),
          proceduralKey: z.string().trim().default("weather_station"),
          bom: z.array(z.any()).default([]),
          blueprint: z.record(z.any()),
          notes: z.string().optional().nullable()
        })
        .parse(req.body);

      const slug = body.slug ?? `custom-${Date.now()}`;
      const tpl = await prisma.dioramaTemplate.create({
        data: {
          ...body,
          slug,
          estimatedCostVnd: 0,
          bom: sanitizeDeviceList(body.bom)
        }
      });
      res.status(201).json(serializeTemplateDetail(tpl));
    })
  );

  templatesRouter.put(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.dioramaTemplate.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", `Không tìm thấy mẫu ${req.params.id}`);
      const body = z
        .object({
          name: z.string().trim().min(1),
          subject: z.string().trim().min(1).optional(),
          bom: z.array(z.any()).optional(),
          blueprint: z.record(z.any()).optional(),
          notes: z.string().optional().nullable()
        })
        .parse(req.body);

      const updated = await prisma.dioramaTemplate.update({
        where: { id: existing.id },
        data: {
          ...body,
          ...(body.bom !== undefined ? { bom: sanitizeDeviceList(body.bom) } : {})
        }
      });
      res.json(serializeTemplateDetail(updated));
    })
  );

  templatesRouter.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.dioramaTemplate.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", `Không tìm thấy mẫu ${req.params.id}`);

      if (existing.slug === SEEDED_TEMPLATE_SLUG && req.query.force !== "true") {
        throw new AppError(
          409,
          "PROTECTED_SEED",
          "Không thể xoá sa bàn mẫu mặc định nếu không có ?force=true."
        );
      }

      await prisma.dioramaTemplate.delete({ where: { id: existing.id } });
      res.status(204).end();
    })
  );

  // ---- /api/scenarios ----
  scenariosRouter.get(
    "/",
    asyncHandler(async (req, res) => {
      const where = req.query.templateId ? { templateId: String(req.query.templateId) } : {};
      const scenarios = await prisma.automationScenario.findMany({
        where,
        include: { template: { select: { level: true, name: true, slug: true } } }
      });
      res.json({
        data: scenarios.map((s) => ({
          id: s.id,
          slug: s.slug,
          title: s.title,
          level: s.template.level,
          durationS: s.durationS,
          objectiveCount: Array.isArray(s.objectives) ? s.objectives.length : 0
        }))
      });
    })
  );

  scenariosRouter.get(
    "/:slugOrId",
    asyncHandler(async (req, res) => {
      const key = req.params.slugOrId;
      const scenario = await prisma.automationScenario.findFirst({
        where: { OR: [{ id: key }, { slug: key }] },
        include: { template: true }
      });
      if (!scenario) throw new AppError(404, "NOT_FOUND", `Không tìm thấy kịch bản ${key}`);
      res.json(scenario);
    })
  );

  scenariosRouter.put(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.automationScenario.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", `Không tìm thấy kịch bản ${req.params.id}`);

      const body = z
        .object({
          title: z.string().trim().min(1).optional(),
          durationS: z.number().int().positive().optional(),
          rules: z.record(z.any()).optional(),
          objectives: z.array(z.any()).optional()
        })
        .parse(req.body);

      const updated = await prisma.automationScenario.update({
        where: { id: existing.id },
        data: body
      });
      res.json(updated);
    })
  );

  scenariosRouter.post(
    "/:id/runs",
    asyncHandler(async (req, res) => {
      const key = req.params.id;
      const scenario = await prisma.automationScenario.findFirst({
        where: { OR: [{ id: key }, { slug: key }] }
      });
      if (!scenario) throw new AppError(404, "NOT_FOUND", `Không tìm thấy kịch bản ${key}`);

      const body = z
        .object({
          dioramaId: z.string().trim().nullable().optional(),
          source: z.enum(["SIMULATION", "LIVE"]).default("SIMULATION"),
          passed: z.boolean().optional(),
          score: z.number().int().min(0).max(100).optional(),
          result: z.record(z.any()).optional()
        })
        .parse(req.body);

      const run = await prisma.scenarioRun.create({
        data: {
          scenarioId: scenario.id,
          dioramaId: body.dioramaId ?? null,
          source: body.source,
          finishedAt: new Date(),
          passed: body.passed ?? null,
          score: body.score ?? null,
          result: body.result ?? null
        }
      });
      res.status(201).json(run);
    })
  );

  scenariosRouter.get(
    "/:id/runs",
    asyncHandler(async (req, res) => {
      const key = req.params.id;
      const scenario = await prisma.automationScenario.findFirst({
        where: { OR: [{ id: key }, { slug: key }] },
        select: { id: true }
      });
      if (!scenario) throw new AppError(404, "NOT_FOUND", `Không tìm thấy kịch bản ${key}`);

      const runs = await prisma.scenarioRun.findMany({
        where: { scenarioId: scenario.id },
        orderBy: { startedAt: "desc" },
        take: 50
      });
      res.json({ data: runs });
    })
  );

  // ---- /api/learning-topics ----
  topicsRouter.get(
    "/",
    asyncHandler(async (_req, res) => {
      const topics = await prisma.learningTopic.findMany({
        orderBy: { createdAt: "asc" },
        include: { components: { orderBy: { sortOrder: "asc" } } }
      });
      res.json({ data: topics });
    })
  );

  topicsRouter.get(
    "/:id",
    asyncHandler(async (req, res) => {
      const topic = await prisma.learningTopic.findFirst({
        where: { OR: [{ id: req.params.id }, { slug: req.params.id }] },
        include: { components: { orderBy: { sortOrder: "asc" } } }
      });
      if (!topic) throw new AppError(404, "NOT_FOUND", `Không tìm thấy chủ đề ${req.params.id}`);
      res.json(topic);
    })
  );

  topicsRouter.post(
    "/",
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          slug: z.string().trim().min(1).optional(),
          title: z.string().trim().min(1),
          summary: z.string().optional().nullable(),
          structure: z.string().optional().nullable(),
          principle: z.string().optional().nullable(),
          components: z
            .array(
              z.object({
                name: z.string().trim().min(1),
                description: z.string().optional().nullable(),
                imageUrl: z.string().optional().nullable(),
                modelUrl: z.string().optional().nullable()
              })
            )
            .default([])
        })
        .parse(req.body);

      const topic = await prisma.learningTopic.create({
        data: {
          slug: body.slug ?? `topic-${Date.now()}`,
          title: body.title,
          summary: body.summary ?? null,
          structure: body.structure ?? null,
          principle: body.principle ?? null,
          components: {
            create: body.components.map((c, idx) => ({ ...c, sortOrder: idx + 1 }))
          }
        },
        include: { components: true }
      });
      res.status(201).json(topic);
    })
  );

  topicsRouter.put(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.learningTopic.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", `Không tìm thấy chủ đề ${req.params.id}`);

      const body = z
        .object({
          title: z.string().trim().min(1).optional(),
          summary: z.string().optional().nullable(),
          structure: z.string().optional().nullable(),
          principle: z.string().optional().nullable()
        })
        .parse(req.body);

      const updated = await prisma.learningTopic.update({
        where: { id: existing.id },
        data: body,
        include: { components: true }
      });
      res.json(updated);
    })
  );

  topicsRouter.delete(
    "/:id",
    asyncHandler(async (req, res) => {
      const existing = await prisma.learningTopic.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, "NOT_FOUND", `Không tìm thấy chủ đề ${req.params.id}`);
      await prisma.learningTopic.delete({ where: { id: existing.id } });
      res.status(204).end();
    })
  );

  return { templatesRouter, scenariosRouter, topicsRouter };
}
