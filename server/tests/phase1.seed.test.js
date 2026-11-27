import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { z } from "zod";
import { seedDatabase } from "../prisma/seed.js";
import { setupTestSchema, teardownTestSchema } from "./postgresTestUtils.js";

const TEST_SCHEMA = "test_phase1";
let prisma;

const RuleConditionLeaf = z.object({
  sensor: z.string().min(1),
  attr: z.string().min(1),
  cmp: z.enum(["<", "<=", ">", ">=", "==", "!=", "edge_rise", "edge_fall"]),
  value: z.union([z.number(), z.boolean(), z.string()]),
  hysteresis: z.number().optional()
});

const RuleExpr = z.lazy(() =>
  z.union([
    RuleConditionLeaf,
    z.object({
      op: z.enum(["AND", "OR", "NOT"]),
      all: z.array(RuleExpr).optional(),
      any: z.array(RuleExpr).optional()
    })
  ])
);

const RuleSchema = z.object({
  version: z.literal(1),
  rules: z.array(
    z.object({
      id: z.string().min(1),
      priority: z.number().int(),
      when: RuleExpr,
      then: z.array(z.record(z.any())).min(1),
      else: z.array(z.record(z.any())).optional(),
      debounceMs: z.number().int().nonnegative().optional()
    })
  ).min(1)
});

const ObjectiveSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  check: z.record(z.any())
});

describe("Phase 1 — Prisma Schema, Migrations & Scenario #11 Idempotent Seeding", () => {
  beforeAll(async () => {
    ({ prisma } = await setupTestSchema(TEST_SCHEMA));
  }, 30000);

  afterAll(async () => {
    await teardownTestSchema(prisma, TEST_SCHEMA);
  });

  it("1.3 — seeds Scenario #11 idempotently across repeated executions", async () => {
    await seedDatabase(prisma);
    await seedDatabase(prisma);

    const [
      templates,
      scenarios,
      dioramas,
      gateways,
      devices,
      ports,
      objBindings,
      animBindings,
      topics,
      objTopics
    ] = await Promise.all([
      prisma.dioramaTemplate.count(),
      prisma.automationScenario.count(),
      prisma.diorama.count(),
      prisma.gateway.count(),
      prisma.device.count(),
      prisma.portAssignment.count(),
      prisma.dioramaObjectBinding.count(),
      prisma.dioramaAnimationBinding.count(),
      prisma.learningTopic.count(),
      prisma.dioramaObjectTopic.count()
    ]);

    expect(templates).toBe(1);
    expect(scenarios).toBe(1);
    expect(dioramas).toBe(1);
    expect(gateways).toBe(1);
    expect(devices).toBe(8);
    expect(ports).toBe(9); // 8 devices, DHT11 maps temp(AI3) + humidity(ONEWIRE)
    expect(objBindings).toBe(8);
    expect(animBindings).toBe(4);
    expect(topics).toBe(5);
    expect(objTopics).toBe(5);

    const demoDiorama = await prisma.diorama.findUnique({ where: { slug: "tram-quan-trac-thcs-demo" } });
    expect(demoDiorama?.id).toMatch(/^cm/); // CUID format parity
  });

  it("1.4 — validates Scenario #11 8-device list (no pricing/suppliers), rules Zod schema, and board port bounds", async () => {
    const template = await prisma.dioramaTemplate.findUniqueOrThrow({
      where: { slug: "c2-tram-quan-trac-moi-truong" }
    });
    expect(template.estimatedCostVnd).toBe(0);
    expect(Array.isArray(template.bom)).toBe(true);
    expect(template.bom).toHaveLength(8);
    expect(template.bom.map((item) => item.deviceType)).toEqual([
      "DUST_PM25",
      "CO2_SENSOR",
      "TEMP_HUMIDITY",
      "BUTTON",
      "LCD_1602",
      "FAN",
      "LED",
      "BUZZER"
    ]);
    for (const item of template.bom) {
      expect(item.priceVnd).toBeUndefined();
      expect(item.store).toBeUndefined();
      expect(item.url).toBeUndefined();
    }

    const topics = await prisma.learningTopic.findMany();
    expect(topics).toHaveLength(5);
    for (const t of topics) {
      expect(t.principle || "").not.toMatch(/ADC|NDIR|PCF8574|40 bit/i);
    }

    const scenario = await prisma.automationScenario.findUniqueOrThrow({
      where: { slug: "c2-tram-quan-trac-moi-truong" }
    });
    const parsedRules = RuleSchema.parse(scenario.rules);
    expect(parsedRules.rules.map((r) => r.id)).toEqual([
      "air-purifier-on",
      "aqi-led-warn",
      "pollution-alarm-buzzer"
    ]);

    const parsedObjectives = z.array(ObjectiveSchema).parse(scenario.objectives);
    expect(parsedObjectives.map((o) => o.id)).toEqual(["o1", "o2", "o3", "o4"]);

    const ports = await prisma.portAssignment.findMany();
    for (const p of ports) {
      if (p.portKind === "DI") expect(p.portIndex).toBeGreaterThanOrEqual(1), expect(p.portIndex).toBeLessThanOrEqual(8);
      if (p.portKind === "DO") expect(p.portIndex).toBeGreaterThanOrEqual(1), expect(p.portIndex).toBeLessThanOrEqual(8);
      if (p.portKind === "AI") expect(p.portIndex).toBeGreaterThanOrEqual(1), expect(p.portIndex).toBeLessThanOrEqual(4);
      if (p.portKind === "PWM") expect(p.portIndex).toBeGreaterThanOrEqual(1), expect(p.portIndex).toBeLessThanOrEqual(2);
      if (["I2C", "ONEWIRE", "SPI"].includes(p.portKind)) expect(p.portIndex).toBe(0);
    }
  });

  it("1.2 — enforces unique constraints, gateway Restrict delete guard, and diorama Cascade bindings", async () => {
    const gw = await prisma.gateway.findUniqueOrThrow({ where: { macAddress: "STEM-ENV-01" } });

    // Duplicate MAC address must fail
    await expect(
      prisma.gateway.create({
        data: { name: "Duplicate GW", macAddress: "STEM-ENV-01" }
      })
    ).rejects.toThrow();

    // Duplicate (deviceId, attrKey) on PortAssignment must fail
    const fan = await prisma.device.findUniqueOrThrow({ where: { slug: "env-fan-purifier" } });
    await expect(
      prisma.portAssignment.create({
        data: {
          gatewayId: gw.id,
          deviceId: fan.id,
          attrKey: "status",
          portKind: "DO",
          portIndex: 8
        }
      })
    ).rejects.toThrow();

    // Deleting a Gateway while Devices are attached must fail (onDelete: Restrict)
    await expect(
      prisma.gateway.delete({ where: { id: gw.id } })
    ).rejects.toThrow();

    // Deleting a Diorama cascades DioramaObjectBinding rows without affecting seeded diorama
    const tempDiorama = await prisma.diorama.create({
      data: { name: "Temp Cascade Test" }
    });
    await prisma.dioramaObjectBinding.create({
      data: { dioramaId: tempDiorama.id, objectName: "TempNode", deviceId: fan.id }
    });
    await prisma.diorama.delete({ where: { id: tempDiorama.id } });

    const remainingBinding = await prisma.dioramaObjectBinding.findFirst({
      where: { dioramaId: tempDiorama.id }
    });
    expect(remainingBinding).toBeNull();
    expect(await prisma.diorama.count()).toBe(1);
  });
});
