/**
 * Domain service for physical ESP32 8DI-8DO-4AI port validation,
 * conflict detection, and Device.attributeMapping synchronization.
 */

export class AppError extends Error {
  constructor(statusCode, code, message, details = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const BOARD_CAPABILITIES = {
  WAVESHARE_S3_8DI_8RO: {
    DI: 8,
    DO: 8,
    AI: 4,
    PWM: 2,
    I2C: true,
    ONEWIRE: true,
    SPI: true
  },
  ESP32_DEVKIT_V1: {
    DI: 8,
    DO: 8,
    AI: 4,
    PWM: 2,
    I2C: true,
    ONEWIRE: true,
    SPI: true
  }
};

export const DEVICE_TYPE_SPECS = {
  DUST_PM25: {
    kind: "SENSOR",
    allowedPortKinds: ["AI", "DI"],
    allowedAttrs: ["value", "status"]
  },
  CO2_SENSOR: {
    kind: "SENSOR",
    allowedPortKinds: ["AI", "DI"],
    allowedAttrs: ["value", "status"]
  },
  TEMP_HUMIDITY: {
    kind: "SENSOR",
    allowedPortKinds: ["AI", "ONEWIRE", "I2C"],
    allowedAttrs: ["temp", "humidity", "value"]
  },
  BUTTON: {
    kind: "SENSOR",
    allowedPortKinds: ["DI"],
    allowedAttrs: ["status"]
  },
  LCD_1602: {
    kind: "ACTUATOR",
    allowedPortKinds: ["I2C", "SPI"],
    allowedAttrs: ["display", "status"]
  },
  SCREEN: {
    kind: "ACTUATOR",
    allowedPortKinds: ["I2C", "SPI", "DO"],
    allowedAttrs: ["display", "status"]
  },
  FAN: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status", "maxSpeed"]
  },
  LED: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"]
  },
  BUZZER: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"]
  },
  LIGHT: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status", "brightness"]
  },
  PUMP: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"]
  },
  MIST: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"]
  },
  SOLAR: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"]
  },
  WIND: {
    kind: "ACTUATOR",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"]
  }
};

export const EXCLUSIVE_PORT_KINDS = new Set(["DI", "DO", "AI", "PWM"]);
export const SHARED_BUS_PORT_KINDS = new Set(["I2C", "ONEWIRE", "SPI"]);

/**
 * Formats a port assignment into a readable badge label (e.g., "DO1", "AI2", "I2C:0x27").
 */
export function formatPortLabel({ portKind, portIndex, busAddress = null }) {
  if (SHARED_BUS_PORT_KINDS.has(portKind)) {
    return busAddress ? `${portKind}:${busAddress}` : portKind;
  }
  return `${portKind}${portIndex}`;
}

/**
 * Validates port kind compatibility, attribute support, and board channel bounds.
 */
export function validatePortSpec({
  deviceType,
  attrKey,
  portKind,
  portIndex,
  busAddress = null,
  boardModel = "WAVESHARE_S3_8DI_8RO"
}) {
  const spec = DEVICE_TYPE_SPECS[deviceType];
  if (!spec) {
    throw new AppError(400, "VALIDATION_ERROR", `Loại thiết bị không hợp lệ: ${deviceType}`);
  }

  if (!spec.allowedAttrs.includes(attrKey)) {
    throw new AppError(
      422,
      "ATTR_NOT_SUPPORTED",
      `Thiết bị loại ${deviceType} không hỗ trợ thuộc tính "${attrKey}".`,
      { deviceType, attrKey, allowedAttrs: spec.allowedAttrs }
    );
  }

  if (!spec.allowedPortKinds.includes(portKind)) {
    throw new AppError(
      422,
      "PORT_KIND_MISMATCH",
      `Thuộc tính "${attrKey}" của thiết bị ${deviceType} (${spec.kind}) không thể gán vào chân ${portKind}.`,
      { deviceType, portKind, allowedPortKinds: spec.allowedPortKinds }
    );
  }

  const caps = BOARD_CAPABILITIES[boardModel] ?? BOARD_CAPABILITIES.WAVESHARE_S3_8DI_8RO;

  if (EXCLUSIVE_PORT_KINDS.has(portKind)) {
    const maxIndex = caps[portKind] ?? 0;
    if (!Number.isInteger(portIndex) || portIndex < 1 || portIndex > maxIndex) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Số hiệu chân ${portKind}${portIndex} nằm ngoài giới hạn phần cứng (1..${maxIndex}) của bo mạch ${boardModel}.`,
        { portKind, portIndex, min: 1, max: maxIndex, boardModel }
      );
    }
    return { portKind, portIndex, busAddress: null };
  }

  if (SHARED_BUS_PORT_KINDS.has(portKind)) {
    if (!caps[portKind]) {
      throw new AppError(
        422,
        "PORT_KIND_MISMATCH",
        `Bo mạch ${boardModel} không hỗ trợ bus ${portKind}.`,
        { portKind, boardModel }
      );
    }
    if (!Number.isInteger(portIndex) || portIndex !== 0) {
      throw new AppError(
        400,
        "VALIDATION_ERROR",
        `Kênh bus dùng chung ${portKind} yêu cầu portIndex = 0 (nhận ${portIndex}).`,
        { portKind, portIndex }
      );
    }
    return { portKind, portIndex: 0, busAddress: busAddress ?? null };
  }

  throw new AppError(400, "VALIDATION_ERROR", `Loại chân không được hỗ trợ: ${portKind}`);
}

/**
 * Checks hardware rules and verifies exclusive ports (DI/DO/AI/PWM) are not in use by another device/attr.
 * Shared buses (I2C, ONEWIRE, SPI) may be shared across multiple devices.
 */
export async function assertPortFree(
  prisma,
  {
    gatewayId,
    deviceId,
    attrKey,
    portKind,
    portIndex,
    busAddress = null,
    deviceType,
    boardModel = "WAVESHARE_S3_8DI_8RO"
  }
) {
  const normalized = validatePortSpec({
    deviceType,
    attrKey,
    portKind,
    portIndex,
    busAddress,
    boardModel
  });

  if (EXCLUSIVE_PORT_KINDS.has(normalized.portKind)) {
    const existing = await prisma.portAssignment.findFirst({
      where: {
        gatewayId,
        portKind: normalized.portKind,
        portIndex: normalized.portIndex
      },
      include: {
        device: { select: { name: true } }
      }
    });

    if (existing && !(existing.deviceId === deviceId && existing.attrKey === attrKey)) {
      const portLabel = formatPortLabel(normalized);
      throw new AppError(
        409,
        "PORT_CONFLICT",
        `Port ${portLabel} đang được dùng bởi thiết bị "${existing.device?.name ?? existing.deviceId}".`,
        {
          usedBy: existing.deviceId,
          usedByName: existing.device?.name ?? null,
          attrKey: existing.attrKey,
          port: portLabel
        }
      );
    }
  } else if (SHARED_BUS_PORT_KINDS.has(normalized.portKind) && normalized.busAddress) {
    const existingBus = await prisma.portAssignment.findFirst({
      where: {
        gatewayId,
        portKind: normalized.portKind,
        portIndex: normalized.portIndex,
        busAddress: normalized.busAddress
      },
      include: {
        device: { select: { name: true } }
      }
    });

    if (existingBus && !(existingBus.deviceId === deviceId && existingBus.attrKey === attrKey)) {
      const portLabel = formatPortLabel(normalized);
      throw new AppError(
        409,
        "PORT_CONFLICT",
        `Địa chỉ bus ${portLabel} đang được dùng bởi thiết bị "${existingBus.device?.name ?? existingBus.deviceId}".`,
        {
          usedBy: existingBus.deviceId,
          usedByName: existingBus.device?.name ?? null,
          attrKey: existingBus.attrKey,
          port: portLabel
        }
      );
    }
  }

  return normalized;
}

/**
 * Rebuilds and persists Device.attributeMapping from normalized PortAssignment rows.
 */
export async function syncDeviceAttributeMapping(prisma, deviceId) {
  const assignments = await prisma.portAssignment.findMany({
    where: { deviceId },
    orderBy: [{ portKind: "asc" }, { portIndex: "asc" }]
  });

  const mapping = {};
  for (const row of assignments) {
    mapping[row.attrKey] = formatPortLabel(row);
  }

  await prisma.device.update({
    where: { id: deviceId },
    data: { attributeMapping: mapping }
  });

  return mapping;
}

/**
 * Validates, assigns a physical port to a device attribute, and syncs Device.attributeMapping atomically.
 */
export async function assignPortInDb(
  prisma,
  { gatewayId, deviceId, attrKey, portKind, portIndex, busAddress = null, mode = null, acked = true }
) {
  return prisma.$transaction(async (tx) => {
    const device = await tx.device.findUnique({ where: { id: deviceId } });
    if (!device) {
      throw new AppError(404, "NOT_FOUND", `Không tìm thấy thiết bị ${deviceId}`);
    }

    const gateway = await tx.gateway.findUnique({ where: { id: gatewayId } });
    if (!gateway) {
      throw new AppError(404, "NOT_FOUND", `Không tìm thấy gateway ${gatewayId}`);
    }

    const normalized = await assertPortFree(tx, {
      gatewayId,
      deviceId,
      attrKey,
      portKind,
      portIndex,
      busAddress,
      deviceType: device.deviceType,
      boardModel: gateway.boardModel
    });

    const assignment = await tx.portAssignment.upsert({
      where: {
        deviceId_attrKey: { deviceId, attrKey }
      },
      update: {
        gatewayId,
        portKind: normalized.portKind,
        portIndex: normalized.portIndex,
        busAddress: normalized.busAddress,
        mode,
        acked
      },
      create: {
        gatewayId,
        deviceId,
        attrKey,
        portKind: normalized.portKind,
        portIndex: normalized.portIndex,
        busAddress: normalized.busAddress,
        mode,
        acked
      }
    });

    const mapping = await syncDeviceAttributeMapping(tx, deviceId);
    return { assignment, attributeMapping: mapping };
  });
}
