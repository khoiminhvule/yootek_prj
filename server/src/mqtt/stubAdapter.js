import { AppError } from "../services/ports.js";

/**
 * In-memory stub hardware adapter used in Phase 3 API testing prior to wiring
 * the live Aedes MQTT broker + Virtual ESP32 gateway in Phases 4 & 5.
 */
export function createStubMqttAdapter({ prisma, sseHub }) {
  let faultMode = "none"; // "none" | "timeout"
  const pendingTimers = new Set();
  let closed = false;

  function setFaultMode(mode) {
    faultMode = mode;
  }

  function getHealth() {
    return { broker: "stub", clients: 0, faultMode };
  }

  async function probeGateway(macAddress) {
    if (faultMode === "timeout") {
      throw new AppError(
        504,
        "GATEWAY_TIMEOUT",
        `Gateway ${macAddress} không phản hồi quét cấu hình (quá 5 giây).`,
        { macAddress }
      );
    }

    return {
      board: "WAVESHARE_S3_8DI_8RO",
      fw: "1.2.0",
      capabilities: { di: 8, do: 8, ai: 4, pwm: 2, i2c: true, onewire: true },
      ports: {
        AI1: "Cb bụi mịn PM2.5",
        AI2: "Cb khí CO₂",
        AI3: "Cb Nhiệt độ (Analog)",
        DI1: "Nút nhấn LCD",
        DO1: "Quạt lọc khí",
        DO2: "Đèn cảnh báo AQI",
        DO3: "Còi báo ô nhiễm",
        I2C: "LCD 1602 (0x27)",
        ONEWIRE: "DHT11/22 Độ ẩm (GPIO4)"
      },
      lcd: { greeting: "Tram Quan Trac" }
    };
  }

  async function assignPort({ gateway, portKind, portIndex }) {
    if (faultMode === "timeout") {
      throw new AppError(
        504,
        "GATEWAY_TIMEOUT",
        `Gateway ${gateway.macAddress} không phản hồi xác nhận port ${portKind}${portIndex} trong 30 giây.`,
        { macAddress: gateway.macAddress, portKind, portIndex }
      );
    }
    return { acked: true, ackMs: 12 };
  }

  async function clearPort() {
    return { acked: true };
  }

  async function sendCommand({ gateway, device, commandLog, op, attrKey, value }) {
    if (closed) return;
    const timer = setTimeout(async () => {
      pendingTimers.delete(timer);
      if (closed) return;
      try {
        const now = new Date();
        const currentAttrs = typeof device.attributes === "object" && device.attributes ? { ...device.attributes } : {};
        let nextAttrs = { ...currentAttrs };

        if (op === "toggle") {
          nextAttrs.status = !Boolean(currentAttrs.status);
        } else if (op === "set" && attrKey) {
          nextAttrs[attrKey] = value;
        } else if (op === "lcd" && value?.lines) {
          nextAttrs.line1 = String(value.lines[0] ?? "").slice(0, 16);
          nextAttrs.line2 = String(value.lines[1] ?? "").slice(0, 16);
        }

        await prisma.commandLog.update({
          where: { id: commandLog.id },
          data: { status: "ACKED", ackedAt: now }
        });

        await prisma.device.update({
          where: { id: device.id },
          data: { attributes: nextAttrs, lastActive: now }
        });

        await prisma.gateway.update({
          where: { id: gateway.id },
          data: { lastSeenAt: now }
        });

        sseHub?.emit("command.updated", {
          commandId: commandLog.id,
          cid: commandLog.correlationId,
          status: "ACKED"
        });

        sseHub?.emit("device.updated", {
          id: device.id,
          attributes: nextAttrs,
          lastActive: now.toISOString()
        });
      } catch {
        // Ignore teardown errors if test DB closed mid-tick
      }
    }, 5);
    timer.unref?.();
    pendingTimers.add(timer);
  }

  function close() {
    closed = true;
    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }
    pendingTimers.clear();
  }

  return {
    setFaultMode,
    getHealth,
    probeGateway,
    assignPort,
    clearPort,
    sendCommand,
    close
  };
}
