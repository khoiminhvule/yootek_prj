import mqtt from "mqtt";
import { randomUUID } from "node:crypto";
import { AppError } from "../services/ports.js";
import {
  calibrateDeviceAttributes,
  computeAqi
} from "../services/calibration.js";
import {
  evaluateScenarioRules,
  formatScenario11LcdLines
} from "../rules/engine.js";
import {
  PAYLOAD_SCHEMA_BY_CHANNEL,
  parseTopic,
  topicDownCmd,
  topicDownPort,
  topicDownScan,
  topicDownSim
} from "./topics.js";
import { VirtualGateway } from "../virtual/VirtualGateway.js";

function shallowEqualAttrs(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    const va = a[k];
    const vb = b[k];
    if (va !== vb) {
      if (va && vb && typeof va === "object" && typeof vb === "object") {
        if (JSON.stringify(va) !== JSON.stringify(vb)) return false;
      } else {
        return false;
      }
    }
  }
  return true;
}

/**
 * Live Node.js <-> MQTT Bridge connecting Aedes/external MQTT broker, Prisma/SQLite,
 * VirtualGateway instances, SSE hub, and Scenario #11 closed-loop automation.
 */
export function createMqttBridge({
  prisma,
  sseHub,
  brokerUrl,
  toggleTimeoutMs = 8000,
  portAckTimeoutMs = 30000,
  scanTimeoutMs = 5000,
  virtualAckDelayMs = 20,
  virtualTickIntervalMs = 0
}) {
  const pendingAcks = new Map();
  const pendingScans = new Map();
  const virtualGateways = new Map();
  const dioramaStates = new Map(); // dioramaId -> { mode: "autonomous"|"manual", memory: {}, lcdPage: 0, manualOverrides: Set, lastRuleBranches: Map }
  const lastSampleTsByDevice = new Map();
  const lastGatewaySeenUpdateMs = new Map();
  const lastAutoLcdSent = new Map(); // macAddress -> { linesKey, ts }
  const lastAutoCmdSent = new Map(); // `${macAddress}:${portIndex}` -> { desired, ts }
  let telemetrySnapshotListener = null;

  let client = null;
  let readyPromise = null;

  async function logEvent(level, message, data = null) {
    try {
      await prisma.eventLog.create({
        data: { level, source: "mqtt", message, data }
      });
    } catch {
      // ignore if DB already closed during shutdown
    }
  }

  function connect() {
    if (readyPromise) return readyPromise;
    readyPromise = new Promise((resolve, reject) => {
      const nextClient = mqtt.connect(brokerUrl, {
        clientId: `stem-server-${randomUUID().slice(0, 8)}`,
        clean: true,
        reconnectPeriod: 1000
      });
      client = nextClient;
      let settled = false;

      const onError = (err) => {
        if (!settled) {
          settled = true;
          readyPromise = null;
          nextClient.off("connect", onConnect);
          reject(err);
          return;
        }
        // Keep persistent error listener attached post-connect so transient socket errors never crash the process
        logEvent("warn", `MQTT client error: ${err?.message || "unknown"}`).catch(() => {});
      };

      const onConnect = () => {
        nextClient.subscribe("stem/+/up/#", { qos: 1 }, (err) => {
          if (err) {
            if (!settled) {
              settled = true;
              readyPromise = null;
              reject(err);
            }
            return;
          }
          if (!settled) {
            settled = true;
            resolve();
          }
        });
      };

      nextClient.on("error", onError);
      nextClient.on("connect", onConnect);
      nextClient.on("message", (topic, buf) => {
        handleInboundMessage(topic, buf).catch((err) => {
          logEvent("error", `Inbound MQTT handler error: ${err.message}`, { topic });
        });
      });
    });
    return readyPromise;
  }

  async function handleInboundMessage(topicStr, buf) {
    const parsed = parseTopic(topicStr);
    if (!parsed || parsed.direction !== "up") return;

    let rawJson;
    try {
      rawJson = JSON.parse(buf.toString("utf8"));
    } catch {
      await logEvent("warn", "Invalid MQTT JSON payload dropped", {
        topic: topicStr,
        raw: buf.toString("utf8").slice(0, 200)
      });
      return;
    }

    const schema = PAYLOAD_SCHEMA_BY_CHANNEL[parsed.channel];
    if (!schema) return;

    const validated = schema.safeParse(rawJson);
    if (!validated.success) {
      await logEvent("warn", "Malformed MQTT payload failed Zod validation", {
        topic: topicStr,
        issues: validated.error.issues
      });
      return;
    }

    const msg = validated.data;
    const { macAddress, channel } = parsed;

    if (channel === "status") {
      await handleUpStatus(macAddress, msg);
    } else if (channel === "config") {
      await handleUpConfig(macAddress, msg);
    } else if (channel === "ack") {
      await handleUpAck(msg);
    } else if (channel === "telemetry") {
      await handleUpTelemetry(macAddress, msg);
    } else if (channel === "event") {
      await handleUpEvent(macAddress, msg);
    }
  }

  async function handleUpStatus(macAddress, msg) {
    const gateway = await prisma.gateway.findUnique({ where: { macAddress } });
    if (!gateway) return;

    const now = new Date();
    await prisma.gateway.update({
      where: { id: gateway.id },
      data: {
        online: msg.online,
        lastSeenAt: msg.online ? now : gateway.lastSeenAt,
        ...(msg.fw ? { firmware: msg.fw } : {}),
        ...(msg.board ? { boardModel: msg.board } : {}),
        ...(msg.ip ? { ipAddress: msg.ip } : {})
      }
    });

    sseHub?.emit("gateway.updated", {
      id: gateway.id,
      macAddress,
      online: msg.online,
      lastSeenAt: now.toISOString()
    });
  }

  async function handleUpConfig(macAddress, msg) {
    const now = new Date();
    const config = {
      board: msg.board,
      fw: msg.fw,
      capabilities: msg.capabilities,
      ports: msg.ports,
      lcd: msg.lcd ?? {}
    };

    const gateway = await prisma.gateway.findUnique({ where: { macAddress } });
    if (gateway) {
      await prisma.gateway.update({
        where: { id: gateway.id },
        data: {
          config,
          configScannedAt: now,
          online: true,
          lastSeenAt: now,
          boardModel: msg.board,
          ...(msg.fw ? { firmware: msg.fw } : {})
        }
      });

      sseHub?.emit("gateway.updated", {
        id: gateway.id,
        online: true,
        configScannedAt: now.toISOString()
      });
    }

    const waiter = pendingScans.get(macAddress);
    if (waiter) {
      clearTimeout(waiter.timer);
      pendingScans.delete(macAddress);
      waiter.resolve(config);
    }
  }

  async function handleUpAck(msg) {
    const now = new Date();
    const existingLog = await prisma.commandLog.findUnique({
      where: { correlationId: msg.cid }
    });

    if (existingLog) {
      const status = msg.ok ? "ACKED" : "FAILED";
      await prisma.commandLog.update({
        where: { id: existingLog.id },
        data: {
          status,
          error: msg.err ?? null,
          ackedAt: now
        }
      });
      sseHub?.emit("command.updated", {
        commandId: existingLog.id,
        cid: msg.cid,
        status,
        error: msg.err ?? null
      });
    }

    const waiter = pendingAcks.get(msg.cid);
    if (waiter) {
      clearTimeout(waiter.timer);
      pendingAcks.delete(msg.cid);
      if (msg.ok) {
        waiter.resolve(msg);
      } else {
        waiter.reject(new AppError(422, "GATEWAY_REJECTED", msg.err ?? "Gateway từ chối lệnh."));
      }
    }
  }

  async function handleUpEvent(macAddress, msg) {
    const gateway = await prisma.gateway.findUnique({
      where: { macAddress },
      include: { diorama: true }
    });
    if (!gateway) return;

    await logEvent("info", `Gateway event: ${msg.type}`, { macAddress, data: msg.data ?? {} });

    if (msg.type === "di_edge" && msg.data?.index === 1 && msg.data?.edge === "rise" && gateway.dioramaId) {
      const dState = dioramaStates.get(gateway.dioramaId) ?? {
        mode: "autonomous",
        memory: {},
        lcdPage: 0,
        manualOverrides: new Set()
      };
      dState.lcdPage = (dState.lcdPage + 1) % 2;
      dioramaStates.set(gateway.dioramaId, dState);
    }
  }

  async function handleUpTelemetry(macAddress, msg) {
    const gateway = await prisma.gateway.findUnique({
      where: { macAddress },
      include: {
        diorama: { include: { scenario: true } },
        devices: { include: { ports: true } }
      }
    });
    if (!gateway) return;

    const now = new Date();
    const nowMs = now.getTime();
    const aiVolts = msg.ai ?? [];
    const diBits = msg.di?.bits ?? [];
    const doBits = msg.do?.bits ?? [];
    const pwmVals = msg.pwm ?? [];
    const onewire = msg.bus?.onewire ?? null;
    const lcdLines = msg.bus?.i2c?.["0x27"]?.lines ?? null;

    const lastSeenUpdate = lastGatewaySeenUpdateMs.get(gateway.id) ?? 0;
    if (!gateway.online || nowMs - lastSeenUpdate >= 5000) {
      lastGatewaySeenUpdateMs.set(gateway.id, nowMs);
      await prisma.gateway.update({
        where: { id: gateway.id },
        data: { online: true, lastSeenAt: now }
      });
    }

    // Calibrate CO2 first so PM2.5 AQI rating is accurate
    const co2Dev = gateway.devices.find((d) => d.deviceType === "CO2_SENSOR");
    let latestCo2 = Number(co2Dev?.attributes?.value ?? 520);
    if (co2Dev) {
      const aiPort = co2Dev.ports.find((p) => p.portKind === "AI");
      if (aiPort && aiVolts[aiPort.portIndex - 1] !== undefined) {
        latestCo2 = calibrateDeviceAttributes("CO2_SENSOR", {
          volts: aiVolts[aiPort.portIndex - 1]
        }).value;
      }
    }

    let latestPm25 = 38.5;
    let latestTemp = 27.8;
    let latestHum = 64.0;
    const doPortByDeviceType = new Map();
    const pendingSamples = [];

    for (const dev of gateway.devices) {
      let nextAttrs = { ...(dev.attributes ?? {}) };
      let hasReading = false;

      if (dev.deviceType === "DUST_PM25") {
        const aiPort = dev.ports.find((p) => p.portKind === "AI");
        if (aiPort && aiVolts[aiPort.portIndex - 1] !== undefined) {
          nextAttrs = calibrateDeviceAttributes("DUST_PM25", {
            volts: aiVolts[aiPort.portIndex - 1],
            co2Context: latestCo2,
            currentAttrs: nextAttrs
          });
          latestPm25 = nextAttrs.value;
          hasReading = true;
        }
      } else if (dev.deviceType === "CO2_SENSOR") {
        const aiPort = dev.ports.find((p) => p.portKind === "AI");
        if (aiPort && aiVolts[aiPort.portIndex - 1] !== undefined) {
          nextAttrs = calibrateDeviceAttributes("CO2_SENSOR", {
            volts: aiVolts[aiPort.portIndex - 1],
            currentAttrs: nextAttrs
          });
          latestCo2 = nextAttrs.value;
          hasReading = true;
        }
      } else if (dev.deviceType === "TEMP_HUMIDITY") {
        const aiPort = dev.ports.find((p) => p.portKind === "AI");
        const v = aiPort && aiVolts[aiPort.portIndex - 1] !== undefined ? aiVolts[aiPort.portIndex - 1] : nextAttrs.volts ?? 0;
        nextAttrs = calibrateDeviceAttributes("TEMP_HUMIDITY", {
          volts: v,
          onewire,
          currentAttrs: nextAttrs
        });
        latestTemp = nextAttrs.temp;
        latestHum = nextAttrs.humidity;
        hasReading = true;
      } else if (dev.deviceType === "BUTTON") {
        const diPort = dev.ports.find((p) => p.portKind === "DI");
        if (diPort && diBits[diPort.portIndex - 1] !== undefined) {
          nextAttrs.status = Boolean(diBits[diPort.portIndex - 1]);
          hasReading = true;
        }
      } else if (dev.deviceType === "LCD_1602") {
        if (Array.isArray(lcdLines) && lcdLines.length >= 2) {
          nextAttrs.status = true;
          nextAttrs.line1 = String(lcdLines[0]).slice(0, 16);
          nextAttrs.line2 = String(lcdLines[1]).slice(0, 16);
          hasReading = true;
        }
      } else if (dev.kind === "ACTUATOR") {
        const doPort = dev.ports.find((p) => p.portKind === "DO");
        const pwmPort = dev.ports.find((p) => p.portKind === "PWM");
        if (doPort) {
          doPortByDeviceType.set(dev.deviceType, { dev, portIndex: doPort.portIndex });
          if (doBits[doPort.portIndex - 1] !== undefined) {
            nextAttrs.status = Boolean(doBits[doPort.portIndex - 1]);
            hasReading = true;
          }
        } else if (pwmPort && pwmVals[pwmPort.portIndex - 1] !== undefined) {
          const val = Number(pwmVals[pwmPort.portIndex - 1]);
          nextAttrs.status = val > 0;
          if (dev.deviceType === "LIGHT") nextAttrs.brightness = val;
          else if (dev.deviceType === "FAN") nextAttrs.maxSpeed = val;
          hasReading = true;
        }
      }

      if (hasReading) {
        const attrsDiffer = !shallowEqualAttrs(dev.attributes ?? {}, nextAttrs);
        if (attrsDiffer) {
          await prisma.device.update({
            where: { id: dev.id },
            data: { attributes: nextAttrs, lastActive: now }
          });

          sseHub?.emit("device.updated", {
            id: dev.id,
            attributes: nextAttrs,
            lastActive: now.toISOString()
          });
        }

        // Down-sample TelemetrySample (at most once per 5s per sensor), batched via createMany
        if (dev.kind === "SENSOR") {
          const prevTs = lastSampleTsByDevice.get(dev.id) ?? 0;
          if (nowMs - prevTs >= 5000) {
            lastSampleTsByDevice.set(dev.id, nowMs);
            const val = nextAttrs.value ?? nextAttrs.temp ?? (nextAttrs.status ? 1 : 0);
            pendingSamples.push({
              deviceId: dev.id,
              ts: now,
              attrKey: nextAttrs.temp !== undefined ? "temp" : nextAttrs.value !== undefined ? "value" : "status",
              numValue: typeof val === "number" ? val : 0,
              strValue: String(val)
            });
          }
        }
      }
    }

    if (pendingSamples.length > 0) {
      await prisma.telemetrySample.createMany({ data: pendingSamples });
    }

    const aqi = computeAqi(latestPm25, latestCo2);
    sseHub?.emit("telemetry", {
      gatewayId: gateway.id,
      ts: now.getTime(),
      pm25: latestPm25,
      co2: latestCo2,
      temp: latestTemp,
      humidity: latestHum,
      aqi: aqi.score,
      aqiLabel: aqi.label,
      di: diBits,
      do: doBits
    });

    if (typeof telemetrySnapshotListener === "function") {
      try {
        const fanEntry = doPortByDeviceType.get("FAN");
        const ledEntry = doPortByDeviceType.get("LED");
        const buzEntry = doPortByDeviceType.get("BUZZER");
        telemetrySnapshotListener({
          macAddress,
          pm25: latestPm25,
          co2: latestCo2,
          temp: latestTemp,
          humidity: latestHum,
          fan: fanEntry ? Boolean(doBits[fanEntry.portIndex - 1]) : Boolean(doBits[0]),
          led: ledEntry ? Boolean(doBits[ledEntry.portIndex - 1]) : Boolean(doBits[1]),
          buzzer: buzEntry ? Boolean(doBits[buzEntry.portIndex - 1]) : Boolean(doBits[2]),
          lcd: Array.isArray(lcdLines) ? lcdLines : ["Tram Quan Trac", `PM:${Math.round(latestPm25)} CO2:${Math.round(latestCo2)}`]
        });
      } catch {
        // keep telemetry bridge resilient
      }
    }

    // Closed-loop Scenario #11 rule evaluation -> dispatch real MQTT down/cmd to DO1..DO3 & LCD
    const diorama = gateway.diorama;
    if (diorama?.scenario?.rules) {
      const dState = dioramaStates.get(diorama.id) ?? {
        mode: "autonomous",
        memory: {},
        lcdPage: 0,
        manualOverrides: new Set(),
        lastRuleBranches: new Map()
      };
      if (!dState.manualOverrides) dState.manualOverrides = new Set();
      if (!dState.lastRuleBranches) dState.lastRuleBranches = new Map();
      dioramaStates.set(diorama.id, dState);

      if (dState.mode === "autonomous") {
        const evalRes = evaluateScenarioRules(
          diorama.scenario.rules,
          {
            "DUST_PM25.value": latestPm25,
            "CO2_SENSOR.value": latestCo2,
            "TEMP_HUMIDITY.temp": latestTemp,
            "TEMP_HUMIDITY.humidity": latestHum
          },
          dState.memory
        );

        for (const [actType, targetAttrs] of Object.entries(evalRes.actuatorState)) {
          if (dState.manualOverrides?.has(actType)) continue;
          const entry = doPortByDeviceType.get(actType);
          if (!entry) continue;
          const currentHwBit = Boolean(doBits[entry.portIndex - 1]);
          const desired = Boolean(targetAttrs.status);
          if (desired !== currentHwBit) {
            const cmdKey = `${macAddress}:${entry.portIndex}`;
            const prevCmd = lastAutoCmdSent.get(cmdKey);
            if (prevCmd && prevCmd.desired === desired && nowMs - prevCmd.ts < 300) {
              continue;
            }
            lastAutoCmdSent.set(cmdKey, { desired, ts: nowMs });
            const cid = `auto_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
            await prisma.commandLog.create({
              data: {
                correlationId: cid,
                gatewayId: gateway.id,
                deviceId: entry.dev.id,
                type: "set",
                payload: { attr: "status", value: desired, autoRule: true },
                status: "PENDING"
              }
            });
            client.publish(
              topicDownCmd(macAddress),
              JSON.stringify({
                v: 1,
                cid,
                ts: Date.now(),
                target: { kind: "DO", index: entry.portIndex },
                op: "set",
                value: desired
              }),
              { qos: 1 }
            );
          }
        }

        const lcdDev = gateway.devices.find((d) => d.deviceType === "LCD_1602");
        if (lcdDev && !dState.manualOverrides?.has("LCD_1602")) {
          const desiredLines = formatScenario11LcdLines({
            lcdGreeting: diorama.lcdGreeting,
            pm25: latestPm25,
            co2: latestCo2,
            temp: latestTemp,
            humidity: latestHum,
            page: dState.lcdPage
          });
          const cur0 = lcdLines?.[0] ?? "";
          const cur1 = lcdLines?.[1] ?? "";
          const linesKey = `${desiredLines[0]}\n${desiredLines[1]}`;
          const prevLcd = lastAutoLcdSent.get(macAddress);
          if (
            (desiredLines[0] !== cur0 || desiredLines[1] !== cur1) &&
            (!prevLcd || prevLcd.linesKey !== linesKey || nowMs - prevLcd.ts >= 400)
          ) {
            lastAutoLcdSent.set(macAddress, { linesKey, ts: nowMs });
            const cid = `autolcd_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
            client.publish(
              topicDownCmd(macAddress),
              JSON.stringify({
                v: 1,
                cid,
                ts: Date.now(),
                target: { kind: "I2C", addr: "0x27" },
                op: "lcd",
                value: { lines: desiredLines }
              }),
              { qos: 1 }
            );
          }
        }

        for (const f of evalRes.firedRules) {
          const prevBranch = dState.lastRuleBranches.get(f.id);
          dState.lastRuleBranches.set(f.id, f.branch);
          if (f.branch === "then" && prevBranch !== "then") {
            sseHub?.emit("scenario.event", { dioramaId: diorama.id, ruleId: f.id, fired: f.branch });
          }
        }
      }
    }
  }

  async function probeGateway(macAddress) {
    await connect();
    const cid = `scn_${randomUUID().replace(/-/g, "").slice(0, 12)}`;

    const prevScan = pendingScans.get(macAddress);
    if (prevScan) {
      clearTimeout(prevScan.timer);
      pendingScans.delete(macAddress);
      prevScan.reject(
        new AppError(409, "SCAN_SUPERSEDED", `Yêu cầu quét ${macAddress} đã bị thay thế bởi yêu cầu mới hơn.`)
      );
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingScans.delete(macAddress);
        reject(
          new AppError(
            504,
            "GATEWAY_TIMEOUT",
            `Gateway ${macAddress} không phản hồi quét cấu hình trong ${scanTimeoutMs}ms.`,
            { macAddress }
          )
        );
      }, scanTimeoutMs);

      pendingScans.set(macAddress, { resolve, reject, timer });
      client.publish(topicDownScan(macAddress), JSON.stringify({ v: 1, cid, reason: "probe" }), { qos: 1 });
    });
  }

  async function assignPort({ gateway, device, attrKey, portKind, portIndex, busAddress = null, mode }) {
    await connect();
    const cid = `prt_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const startMs = Date.now();

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingAcks.delete(cid);
        reject(
          new AppError(
            504,
            "GATEWAY_TIMEOUT",
            `Gateway ${gateway.macAddress} không phản hồi xác nhận cấu hình port (quá ${portAckTimeoutMs}ms).`,
            { macAddress: gateway.macAddress, portKind, portIndex }
          )
        );
      }, portAckTimeoutMs);

      pendingAcks.set(cid, { resolve, reject, timer });
      client.publish(
        topicDownPort(gateway.macAddress),
        JSON.stringify({
          v: 1,
          cid,
          action: "assign",
          port: {
            kind: portKind,
            index: portIndex,
            ...(busAddress ? { busAddress } : {})
          },
          label: `${device.name} (${attrKey})`,
          mode: mode ?? undefined
        }),
        { qos: 1 }
      );
    });

    return { acked: true, ackMs: Date.now() - startMs };
  }

  async function clearPort({ gateway, attrKey, portKind, portIndex }) {
    await connect();
    const cid = `clr_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    client.publish(
      topicDownPort(gateway.macAddress),
      JSON.stringify({
        v: 1,
        cid,
        action: "clear",
        port: { kind: portKind, index: portIndex },
        attrKey
      }),
      { qos: 1 }
    );
    return { acked: true };
  }

  async function sendCommand({ gateway, device, commandLog, op, target, value }) {
    await connect();
    if (op === "lcd" && gateway?.macAddress) {
      lastAutoLcdSent.delete(gateway.macAddress);
    }
    if (device?.kind === "ACTUATOR" && gateway?.dioramaId) {
      const dState = dioramaStates.get(gateway.dioramaId) ?? {
        mode: "autonomous",
        memory: {},
        lcdPage: 0,
        manualOverrides: new Set()
      };
      if (!dState.manualOverrides) dState.manualOverrides = new Set();
      dState.manualOverrides.add(device.deviceType);
      dioramaStates.set(gateway.dioramaId, dState);
    }
    const cid = commandLog.correlationId;

    const timer = setTimeout(async () => {
      pendingAcks.delete(cid);
      try {
        const latest = await prisma.commandLog.findUnique({ where: { id: commandLog.id } });
        if (latest && latest.status === "PENDING") {
          await prisma.commandLog.update({
            where: { id: commandLog.id },
            data: { status: "TIMEOUT", error: `Gateway timeout (${toggleTimeoutMs}ms)` }
          });
          sseHub?.emit("command.updated", { commandId: commandLog.id, cid, status: "TIMEOUT" });
        }
      } catch {
        // ignore if DB disconnected during test teardown
      }
    }, toggleTimeoutMs);
    timer.unref?.();

    await new Promise((resolve) => {
      pendingAcks.set(cid, {
        resolve: () => resolve(),
        reject: () => resolve(),
        timer
      });

      client.publish(
        topicDownCmd(gateway.macAddress),
        JSON.stringify({
          v: 1,
          cid,
          ts: Date.now(),
          target,
          op,
          ...(value !== undefined ? { value } : {})
        }),
        { qos: 1 }
      );
      // HTTP /toggle returns 202 immediately; ACK completion flows via SSE
      resolve();
    });
  }

  async function sendStimulus({ gateway, inject }) {
    await connect();
    const hasSensorChange =
      inject &&
      Object.keys(inject).some((k) => k !== "dragging" && k !== "buttonPress");
    if (gateway?.dioramaId && hasSensorChange) {
      dioramaStates.get(gateway.dioramaId)?.manualOverrides?.clear();
    }
    const qos = inject?.dragging === true ? 0 : 1;
    client.publish(
      topicDownSim(gateway.macAddress),
      JSON.stringify({ v: 1, ts: Date.now(), inject }),
      { qos }
    );
  }

  async function registerVirtualGateway(gateway) {
    if (virtualGateways.has(gateway.macAddress)) {
      return virtualGateways.get(gateway.macAddress);
    }
    const vesp = new VirtualGateway({
      macAddress: gateway.macAddress,
      brokerUrl,
      boardModel: gateway.boardModel,
      lcdGreeting: gateway.diorama?.lcdGreeting ?? gateway.lcdGreeting ?? "Tram Quan Trac",
      ackDelayMs: virtualAckDelayMs,
      tickIntervalMs: virtualTickIntervalMs
    });
    await vesp.connect();
    virtualGateways.set(gateway.macAddress, vesp);
    return vesp;
  }

  async function unregisterVirtualGateway(macAddress) {
    const vesp = virtualGateways.get(macAddress);
    if (vesp) {
      await vesp.close();
      virtualGateways.delete(macAddress);
    }
  }

  async function bootVirtualGateways() {
    await connect();
    const gws = await prisma.gateway.findMany({
      where: { isVirtual: true },
      include: { diorama: { select: { lcdGreeting: true } } }
    });
    for (const gw of gws) {
      await registerVirtualGateway(gw);
    }
    return gws.length;
  }

  function updateVirtualGreeting(macAddress, greeting) {
    const vesp = virtualGateways.get(macAddress);
    if (vesp && typeof greeting === "string") {
      vesp.lcdGreeting = greeting;
    }
  }

  async function setVirtualFault(macAddress, faultOpts) {
    const vesp = virtualGateways.get(macAddress);
    if (!vesp) {
      throw new AppError(404, "NOT_FOUND", `Không tìm thấy Virtual Gateway ${macAddress}`);
    }
    await vesp.setFault(faultOpts);
    return { macAddress, faultMode: vesp.faultMode };
  }

  function stepVirtualGateway(macAddress) {
    const vesp = virtualGateways.get(macAddress);
    if (!vesp) {
      throw new AppError(404, "NOT_FOUND", `Không tìm thấy Virtual Gateway ${macAddress}`);
    }
    return vesp.stepEnvironment();
  }

  function clearManualOverride(dioramaId, deviceType) {
    if (!dioramaId) return;
    const dState = dioramaStates.get(dioramaId);
    if (!dState?.manualOverrides) return;
    if (deviceType) dState.manualOverrides.delete(deviceType);
    else dState.manualOverrides.clear();
  }

  function setScenarioMode(dioramaId, { scenarioId, mode }) {
    const existing = dioramaStates.get(dioramaId) ?? {
      memory: {},
      lcdPage: 0,
      manualOverrides: new Set(),
      lastRuleBranches: new Map()
    };
    existing.manualOverrides?.clear();
    existing.lastRuleBranches?.clear();
    dioramaStates.set(dioramaId, {
      ...existing,
      scenarioId,
      mode,
      manualOverrides: existing.manualOverrides ?? new Set(),
      lastRuleBranches: existing.lastRuleBranches ?? new Map()
    });
  }

  function getHealth() {
    return {
      broker: "embedded",
      connected: Boolean(client?.connected),
      virtualRunning: virtualGateways.size
    };
  }

  async function close() {
    for (const { timer } of pendingAcks.values()) clearTimeout(timer);
    for (const { timer } of pendingScans.values()) clearTimeout(timer);
    pendingAcks.clear();
    pendingScans.clear();
    lastGatewaySeenUpdateMs.clear();
    lastAutoLcdSent.clear();
    lastAutoCmdSent.clear();

    for (const vesp of virtualGateways.values()) {
      await vesp.close();
    }
    virtualGateways.clear();

    if (client) {
      await new Promise((resolve) => client.end(true, () => resolve()));
      client = null;
    }
    readyPromise = null;
  }

  return {
    isLiveMqtt: true,
    connect,
    bootVirtualGateways,
    registerVirtualGateway,
    unregisterVirtualGateway,
    updateVirtualGreeting,
    clearManualOverride,
    setVirtualFault,
    stepVirtualGateway,
    setScenarioMode,
    probeGateway,
    assignPort,
    clearPort,
    sendCommand,
    sendStimulus,
    setTelemetrySnapshotListener: (fn) => {
      telemetrySnapshotListener = typeof fn === "function" ? fn : null;
    },
    getHealth,
    close
  };
}
