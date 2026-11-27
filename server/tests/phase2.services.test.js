import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { seedDatabase } from "../prisma/seed.js";
import { setupTestSchema, teardownTestSchema } from "./postgresTestUtils.js";
import {
  AppError,
  assertPortFree,
  assignPortInDb,
  formatPortLabel
} from "../src/services/ports.js";
import {
  voltsToPm25,
  pm25ToVolts,
  voltsToCo2,
  co2ToVolts,
  voltsToTempC,
  tempCToVolts,
  computeAqi,
  calibrateDeviceAttributes
} from "../src/services/calibration.js";
import {
  evaluateScenarioRules,
  formatScenario11LcdLines,
  verifyScenarioObjectives
} from "../src/rules/engine.js";

const TEST_SCHEMA = "test_phase2";
let prisma;

describe("Phase 2 — Domain Services (ports, calibration, rule engine)", () => {
  beforeAll(async () => {
    ({ prisma } = await setupTestSchema(TEST_SCHEMA));
    await seedDatabase(prisma);
  }, 30000);

  afterAll(async () => {
    await teardownTestSchema(prisma, TEST_SCHEMA);
  });

  it("2.1 — enforces port conflict, kind mismatch, board bounds, shared buses, and attributeMapping sync", async () => {
    const gw = await prisma.gateway.findUniqueOrThrow({ where: { macAddress: "STEM-ENV-01" } });
    const fan = await prisma.device.findUniqueOrThrow({ where: { slug: "env-fan-purifier" } });
    const led = await prisma.device.findUniqueOrThrow({ where: { slug: "env-led-aqi" } });
    const dust = await prisma.device.findUniqueOrThrow({ where: { slug: "env-dust-pm25" } });
    const lcd = await prisma.device.findUniqueOrThrow({ where: { slug: "env-lcd-1602" } });

    // Re-assigning DO1 to its own current device + attrKey is idempotent (not a conflict)
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: fan.id,
        attrKey: "status",
        portKind: "DO",
        portIndex: 1,
        deviceType: fan.deviceType
      })
    ).resolves.toMatchObject({ portKind: "DO", portIndex: 1 });

    // Assigning DO1 (already held by FAN) to LED must fail with 409 PORT_CONFLICT
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: led.id,
        attrKey: "status",
        portKind: "DO",
        portIndex: 1,
        deviceType: led.deviceType
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "PORT_CONFLICT",
      details: expect.objectContaining({ port: "DO1", usedBy: fan.id })
    });

    // Assigning DUST_PM25 sensor onto DO4 must fail with 422 PORT_KIND_MISMATCH
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: dust.id,
        attrKey: "value",
        portKind: "DO",
        portIndex: 4,
        deviceType: dust.deviceType
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "PORT_KIND_MISMATCH" });

    // Assigning FAN actuator onto AI4 must fail with 422 PORT_KIND_MISMATCH
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: fan.id,
        attrKey: "status",
        portKind: "AI",
        portIndex: 4,
        deviceType: fan.deviceType
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "PORT_KIND_MISMATCH" });

    // Invalid attrKey throws 422 ATTR_NOT_SUPPORTED
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: dust.id,
        attrKey: "brightness",
        portKind: "AI",
        portIndex: 4,
        deviceType: dust.deviceType
      })
    ).rejects.toBeInstanceOf(AppError);

    // Out-of-range DO9 throws 400 VALIDATION_ERROR
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: led.id,
        attrKey: "status",
        portKind: "DO",
        portIndex: 9,
        deviceType: led.deviceType
      })
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    // Shared I2C bus can attach multiple TEMP_HUMIDITY / SCREEN attributes safely
    const extraTemp = await prisma.device.create({
      data: {
        name: "Cảm biến I2C SHT30 dự phòng",
        deviceType: "TEMP_HUMIDITY",
        kind: "SENSOR",
        gatewayId: gw.id,
        attributes: {},
        attributeMapping: {}
      }
    });
    const res = await assignPortInDb(prisma, {
      gatewayId: gw.id,
      deviceId: extraTemp.id,
      attrKey: "value",
      portKind: "I2C",
      portIndex: 0,
      busAddress: "0x44",
      mode: "i2c_sht30",
      acked: true
    });
    expect(res.attributeMapping).toEqual({ value: "I2C:0x44" });
    expect(formatPortLabel({ portKind: "I2C", portIndex: 0, busAddress: "0x27" })).toBe("I2C:0x27");

    // Moving LED from DO2 to free DO5 updates Device.attributeMapping atomically
    const moved = await assignPortInDb(prisma, {
      gatewayId: gw.id,
      deviceId: led.id,
      attrKey: "status",
      portKind: "DO",
      portIndex: 5,
      mode: "relay_active_low",
      acked: true
    });
    expect(moved.attributeMapping).toEqual({ status: "DO5" });
    const updatedLed = await prisma.device.findUniqueOrThrow({ where: { id: led.id } });
    expect(updatedLed.attributeMapping).toEqual({ status: "DO5" });

    // LCD remains cleanly bound on I2C:0x27
    expect(lcd.attributeMapping).toEqual({ display: "I2C:0x27" });

    // Assigning another device to the exact same non-null I2C address 0x27 must throw 409 PORT_CONFLICT (B12)
    await expect(
      assertPortFree(prisma, {
        gatewayId: gw.id,
        deviceId: extraTemp.id,
        attrKey: "temp",
        portKind: "I2C",
        portIndex: 0,
        busAddress: "0x27",
        deviceType: extraTemp.deviceType
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "PORT_CONFLICT" });
  });

  it("2.2 — calibrates 0–3.3 V ADC readings accurately for PM2.5, CO₂, Temp/Humidity, and AQI bands", () => {
    expect(voltsToPm25(0)).toBe(0);
    expect(voltsToPm25(0.66)).toBe(100);
    expect(voltsToPm25(0.99)).toBe(150);
    expect(voltsToPm25(3.3)).toBe(500);
    expect(pm25ToVolts(250)).toBe(1.65);

    expect(voltsToCo2(0)).toBe(400);
    expect(voltsToCo2(1.65)).toBe(2700);
    expect(voltsToCo2(3.3)).toBe(5000);
    expect(co2ToVolts(2700)).toBe(1.65);

    expect(voltsToTempC(0)).toBe(0);
    expect(voltsToTempC(1.65)).toBe(25);
    expect(voltsToTempC(3.3)).toBe(50);
    expect(tempCToVolts(25)).toBe(1.65);

    expect(computeAqi(35, 520).label).toBe("Tốt");
    expect(computeAqi(75, 700).label).toBe("Trung bình");
    expect(computeAqi(125, 800).label).toBe("Kém");
    expect(computeAqi(180, 1650).label).toBe("Nguy hại");

    const dustAttrs = calibrateDeviceAttributes("DUST_PM25", { volts: 1.32, co2Context: 600 });
    expect(dustAttrs).toMatchObject({ value: 200, volts: 1.32, unit: "µg/m³", aqiLevel: "Nguy hại" });

    const dhtAttrs = calibrateDeviceAttributes("TEMP_HUMIDITY", {
      volts: 1.98,
      onewire: { tempC: 31.2, humPct: 71.5 }
    });
    expect(dhtAttrs).toMatchObject({ temp: 31.2, humidity: 71.5, unitTemp: "°C", unitHum: "%RH" });
  });

  it("2.3 — evaluates Scenario #11 hysteresis, debounce, LCD lines, and passes all 4 objectives", async () => {
    const scenario = await prisma.automationScenario.findUniqueOrThrow({
      where: { slug: "c2-tram-quan-trac-moi-truong" }
    });

    const memory = {};

    // Clean air baseline -> all actuators OFF
    let step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 40, "CO2_SENSOR.value": 500, "TEMP_HUMIDITY.temp": 26 },
      memory,
      { nowMs: 1000, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": false, "LED.status": false, "BUZZER.status": false });

    // Onset of alert tier (PM2.5 = 120 > 100) holds until debounceMs (300ms) elapses
    step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 120, "CO2_SENSOR.value": 600, "TEMP_HUMIDITY.temp": 28 },
      memory,
      { nowMs: 1500, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": false, "LED.status": false, "BUZZER.status": false });

    // Sustained reading after 350ms (>= 300ms debounceMs) -> FAN=true, LED=true, BUZZER=false
    step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 120, "CO2_SENSOR.value": 600, "TEMP_HUMIDITY.temp": 28 },
      memory,
      { nowMs: 1850, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": true, "LED.status": true, "BUZZER.status": false });

    // Inside hysteresis band (drops from 120 to 90 >= 100 - 15 = 85) -> FAN and LED remain ON
    step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 90, "CO2_SENSOR.value": 600, "TEMP_HUMIDITY.temp": 28 },
      memory,
      { nowMs: 2500, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": true, "LED.status": true, "BUZZER.status": false });

    // Danger tier (CO2 = 1650 > 1500) onset + sustained >= 300ms -> BUZZER=true as well
    evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 180, "CO2_SENSOR.value": 1650, "TEMP_HUMIDITY.temp": 30 },
      memory,
      { nowMs: 3100, respectDebounce: true }
    );
    step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 180, "CO2_SENSOR.value": 1650, "TEMP_HUMIDITY.temp": 30 },
      memory,
      { nowMs: 3500, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": true, "LED.status": true, "BUZZER.status": true });

    // Debounce guard: transient clean reading for 100ms (< 300ms debounceMs) holds active alarms
    evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 40, "CO2_SENSOR.value": 500, "TEMP_HUMIDITY.temp": 26 },
      memory,
      { nowMs: 3600, respectDebounce: true }
    );
    step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 40, "CO2_SENSOR.value": 500, "TEMP_HUMIDITY.temp": 26 },
      memory,
      { nowMs: 3750, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": true, "LED.status": true, "BUZZER.status": true });

    // Sustained clean recovery after debounce window (4200 - 3600 = 600ms >= 300ms) -> all OFF
    step = evaluateScenarioRules(
      scenario.rules,
      { "DUST_PM25.value": 40, "CO2_SENSOR.value": 500, "TEMP_HUMIDITY.temp": 26 },
      memory,
      { nowMs: 4200, respectDebounce: true }
    );
    expect(step.flatActuatorState).toEqual({ "FAN.status": false, "LED.status": false, "BUZZER.status": false });

    // LCD formatting checks (Page 0 greeting + metrics, Page 1 Temp/Hum + AQI)
    const [p0l1, p0l2] = formatScenario11LcdLines({ lcdGreeting: "Xin chao STEM!", pm25: 139.4, co2: 1488, page: 0 });
    expect(p0l1).toHaveLength(16);
    expect(p0l2).toHaveLength(16);
    expect(p0l1.trim()).toBe("Xin chao STEM!");
    expect(p0l2.trim()).toBe("PM:139 CO2:1488");

    const [p1l1, p1l2] = formatScenario11LcdLines({ temp: 29.5, humidity: 68, pm25: 139.4, co2: 1488, page: 1 });
    expect(p1l1.trim()).toBe("T:29.5C H:68%");
    expect(p1l2.trim()).toContain("AQI:");

    // Verify all 4 seeded objectives pass 100%
    const verification = verifyScenarioObjectives(scenario.objectives, scenario.rules);
    expect(verification.passed).toBe(true);
    expect(verification.score).toBe(100);
    expect(verification.results).toHaveLength(4);
  });
});
