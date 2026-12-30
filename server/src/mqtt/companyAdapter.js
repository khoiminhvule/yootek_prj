import mqtt from "mqtt";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, resolve } from "node:path";
import { AppError } from "../services/ports.js";

const DEFAULT_CONFIG_PATH = resolve("server/data/middleware_config.json");

export function detectLanIpv4() {
  try {
    const nets = networkInterfaces();
    const candidates = [];
    for (const [name, addrs] of Object.entries(nets)) {
      if (!Array.isArray(addrs)) continue;
      // Skip virtual WSL/Hyper-V/Docker adapters when a physical Wi-Fi/Ethernet LAN IP exists
      const isVirtual = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|Docker/i.test(name);
      for (const addr of addrs) {
        if (addr.family === "IPv4" && !addr.internal && addr.address) {
          const isPrivate =
            addr.address.startsWith("192.168.") ||
            addr.address.startsWith("10.") ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(addr.address);
          candidates.push({ address: addr.address, score: (isVirtual ? 0 : 10) + (isPrivate ? 5 : 1) });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.address || null;
  } catch {
    return null;
  }
}

export const PHYSICAL_PORT_OPTIONS = [
  "DO1",
  "DO2",
  "DO3",
  "DO4",
  "DO5",
  "DO6",
  "DO7",
  "DO8",
  "AI1",
  "AI2",
  "AI3",
  "AI4",
  "DI1",
  "DI2",
  "DI3",
  "DI4",
  "I2C (0x27)",
  "ONEWIRE (GPIO4)",
  "ONEWIRE (GPIO14)"
];

export function isSharedPhysicalPort(portStr) {
  const upper = String(portStr || "").toUpperCase();
  return upper.startsWith("I2C") || upper.startsWith("ONEWIRE") || upper.startsWith("SPI");
}

function parseBrokerUrl(urlStr) {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    return {
      protocol: u.protocol.replace(":", "") || "mqtt",
      host: u.hostname || "127.0.0.1",
      port: Number(u.port) || (u.protocol === "mqtts:" ? 8883 : 1883)
    };
  } catch {
    return null;
  }
}

export function buildDefaultBrokerConfig(brokerUrl = null) {
  const parsed = parseBrokerUrl(brokerUrl);
  const isLocalHost = !parsed || parsed.host === "127.0.0.1" || parsed.host === "localhost";
  return {
    protocol: parsed?.protocol === "mqtts" ? "mqtts" : "mqtt",
    host: parsed?.host || "127.0.0.1",
    port: isLocalHost ? 1883 : parsed.port || 1883,
    username: "yoolab_env01",
    password: "",
    clientId: "STEM-ENV-01",
    keepaliveS: 30
  };
}

export function buildDefaultMiddlewareConfig(brokerUrl = null) {
  return {
    gatewayId: "STEM-ENV-01",
    cfgVer: 4,
    updatedAt: new Date().toISOString(),
    broker: buildDefaultBrokerConfig(brokerUrl),
    runtime: {
      intervalS: 10,
      lcdGreet: "YooLab STEM #11",
      calib: {
        AI1: [0, 500, 0, 1],
        AI2: [400, 5000, 0, 1],
        AI3: [0, 50, -0.5, 1]
      }
    },
    ports: [
      {
        port: 1,
        name: "Quạt lọc khí",
        deviceType: "FAN",
        attrKey: "status",
        physicalPort: "DO1",
        topic: "stem/gateway/dev_01",
        key: "status",
        sampleValue: 1
      },
      {
        port: 2,
        name: "Màn hình LCD 1602",
        deviceType: "LCD_1602",
        attrKey: "lines",
        physicalPort: "I2C (0x27)",
        topic: "stem/gateway/dev_02",
        key: "string",
        sampleValue: "PM:215 CO2:2979\nT:28.5C H:62 XAU"
      },
      {
        port: 3,
        name: "Nhiệt độ",
        deviceType: "TEMP_HUMIDITY",
        attrKey: "temp",
        physicalPort: "ONEWIRE (GPIO4)",
        topic: "stem/gateway/dev_03",
        key: "value",
        sampleValue: 28.5
      },
      {
        port: 4,
        name: "Độ ẩm",
        deviceType: "TEMP_HUMIDITY",
        attrKey: "humidity",
        physicalPort: "ONEWIRE (GPIO4)",
        topic: "stem/gateway/dev_04",
        key: "value",
        sampleValue: 62.4
      },
      {
        port: 5,
        name: "Đèn cảnh báo AQI",
        deviceType: "LED",
        attrKey: "status",
        physicalPort: "DO2",
        topic: "stem/gateway/dev_05",
        key: "status",
        sampleValue: 1
      },
      {
        port: 6,
        name: "Cảm biến CO₂",
        deviceType: "CO2_SENSOR",
        attrKey: "value",
        physicalPort: "AI2",
        topic: "stem/gateway/dev_06",
        key: "value",
        sampleValue: 2979
      },
      {
        port: 7,
        name: "Cảm biến PM2.5",
        deviceType: "DUST_PM25",
        attrKey: "value",
        physicalPort: "AI1",
        topic: "stem/gateway/dev_07",
        key: "value",
        sampleValue: 215.2
      },
      {
        port: 8,
        name: "Còi báo ô nhiễm",
        deviceType: "BUZZER",
        attrKey: "status",
        physicalPort: "DO3",
        topic: "stem/gateway/dev_08",
        key: "status",
        sampleValue: 1
      }
    ]
  };
}

export function validateTopicString(topic) {
  const cleaned = String(topic ?? "").trim();
  if (!cleaned) {
    throw new AppError(400, "INVALID_TOPIC", "Topic MQTT không được để trống.");
  }
  if (cleaned.startsWith("/")) {
    throw new AppError(400, "INVALID_TOPIC", "Topic MQTT không được bắt đầu bằng dấu '/'.");
  }
  if (/[\s\r\n#+]/.test(cleaned)) {
    throw new AppError(
      400,
      "INVALID_TOPIC",
      "Topic MQTT không được chứa khoảng trắng, ký tự xuống dòng hoặc wildcard (#, +)."
    );
  }
  return cleaned;
}

const RESERVED_PORT_KEYS = new Set(["port", "name", "topic", "key"]);

export function validateKeyString(key) {
  const cleaned = String(key ?? "").trim();
  if (!cleaned || cleaned.length > 40 || !/^[A-Za-z0-9_.-]+$/.test(cleaned)) {
    throw new AppError(
      400,
      "INVALID_KEY",
      "Key JSON chỉ được gồm chữ cái, chữ số và ký tự '_', '-', '.' (tối đa 40 ký tự, không chứa khoảng trắng)."
    );
  }
  if (RESERVED_PORT_KEYS.has(cleaned)) {
    throw new AppError(
      400,
      "INVALID_KEY",
      "Key JSON không được trùng tên trường hệ thống (port, name, topic, key)."
    );
  }
  return cleaned;
}

/**
 * Build single-port status payload matching Web mẹ spec: { [key]: value }.
 */
export function buildPortStatePayload(row, overrideValue = undefined) {
  const val = overrideValue !== undefined ? overrideValue : row.sampleValue;
  return { [row.key]: val };
}

/**
 * Build flat scan response matching Web mẹ spec (IOT STEM.xlsx C52):
 * { "port_1": "...", "port_2": "...", ..., "port_8": "..." }
 */
export function buildScanResponse(ports) {
  const out = {};
  for (const row of ports) {
    out[`port_${row.port}`] = row.name;
  }
  return out;
}

/**
 * Build single-channel object or 8-channel merged array on stem/device/{id}/infor:
 * - port 1..8 -> { port, name, topic, key, [key]: sampleValue }
 * - port 0    -> [ { port, name, topic, key, [key]: sampleValue }, ... ]
 */
export function buildInforPayload(ports, portFilter = 0) {
  const pNum = Number(portFilter) || 0;
  const toEntry = (row) => ({
    port: row.port,
    name: row.name,
    topic: row.topic,
    key: row.key,
    [row.key]: row.sampleValue
  });
  if (pNum >= 1 && pNum <= 8) {
    const found = ports.find((r) => r.port === pNum);
    return found ? toEntry(found) : null;
  }
  return ports.map(toEntry);
}

/**
 * Web mẹ Protocol Spec — gộp toàn bộ 8 kênh vào 1 gói duy nhất trên stem/device/{id}/infor mỗi 10s.
 */
export function buildRealDeviceFlows(cfg) {
  const gw = cfg.gatewayId || "STEM-ENV-01";
  const p1 = cfg.ports[0];
  const lwtOnline = { status: "online" };
  const lwtOffline = { status: "offline" };
  const setPayload = { port: 1, Status: 1 };
  const cfgReqPayload = { port: p1.port, topic: p1.topic, key: p1.key };
  const cfgOkPayload = { status: "OK!" };
  const scanResPayload = buildScanResponse(cfg.ports);
  const inforOnePayload = buildInforPayload(cfg.ports, 1);
  const inforAllPayload = buildInforPayload(cfg.ports, 0);

  return [
    {
      stt: 1,
      group: "1. Cập nhật trạng thái gộp toàn trạm (8 kênh trong 1 bản tin, mỗi 10s)",
      direction: "ESP32 → Web mẹ",
      summary: "Gộp đủ 8 kênh (port, name, topic, key + giá trị theo key động) vào 1 bản tin JSON duy nhất trên stem/device/{id}/infor mỗi 10s và ngay khi chấp hành đổi trạng thái.",
      messages: [
        {
          label: "1A. Bản tin trạng thái gộp 8 Kênh (1 gói duy nhất)",
          topic: `stem/device/${gw}/infor`,
          direction: "ESP32 → Web mẹ",
          qos: 0,
          retain: false,
          payload: inforAllPayload,
          bytes: Buffer.byteLength(JSON.stringify(inforAllPayload), "utf8"),
          note: "Đẩy tự động mỗi 10s (intervalS) 1 gói duy nhất thay vì 8 gói rời; mỗi kênh mang đúng key động do người dùng cấu hình."
        }
      ]
    },
    {
      stt: 2,
      group: "2. Lệnh điều khiển theo Port",
      direction: "Web mẹ → ESP32",
      summary: "Web mẹ gửi lệnh điều khiển tới stem/gateway/{id}/set; thiết bị thực thi và cập nhật lại topic trạng thái của Port đó.",
      messages: [
        {
          label: "2A. Lệnh điều khiển Port",
          topic: `stem/gateway/${gw}/set`,
          direction: "Web mẹ → ESP32",
          qos: 1,
          retain: false,
          payload: setPayload,
          bytes: Buffer.byteLength(JSON.stringify(setPayload), "utf8"),
          note: "Hỗ trợ cả {\"port\":1,\"Status\":1}, {\"port\":1,\"status\":1} và key cấu hình riêng của Port (VD: string cho LCD)."
        }
      ]
    },
    {
      stt: 3,
      group: "3. Cấu hình thiết bị & Phản hồi cấu hình",
      direction: "Web mẹ ↔ ESP32",
      summary: "Cấu hình Topic/Key theo Port 1–8 và trả phản hồi JSON {\"status\":\"OK!\"} hoặc {\"status\":\"ERROR\"}.",
      messages: [
        {
          label: "3A. Cấu hình Port & Phản hồi",
          topic: `stem/gateway/${gw}/config  →  stem/device/${gw}/config`,
          direction: "Web mẹ ↔ ESP32",
          qos: 1,
          retain: false,
          requestPayload: cfgReqPayload,
          payload: cfgOkPayload,
          bytes: Buffer.byteLength(JSON.stringify(cfgOkPayload), "utf8"),
          note: "Hợp lệ (Port 1–8, không trùng Topic+Key): {\"status\":\"OK!\"}. Lỗi: {\"status\":\"ERROR\"}."
        }
      ]
    },
    {
      stt: 4,
      group: "4. Quét tên các kênh (scan)",
      direction: "Web mẹ ↔ ESP32",
      summary: "Web mẹ gửi {} lên stem/gateway/{id}/scan và nhận bảng tên port_1..port_8 trên stem/device/{id}/scan.",
      messages: [
        {
          label: "4A. Yêu cầu & Phản hồi scan",
          topic: `stem/gateway/${gw}/scan  →  stem/device/${gw}/scan`,
          direction: "Web mẹ ↔ ESP32",
          qos: 1,
          retain: false,
          requestPayload: {},
          payload: scanResPayload,
          bytes: Buffer.byteLength(JSON.stringify(scanResPayload), "utf8"),
          note: "Trả JSON phẳng gồm đủ 8 key port_1..port_8 theo tên kênh hiện tại."
        }
      ]
    },
    {
      stt: 5,
      group: "5. Hỏi thông tin cấu hình chi tiết (infor)",
      direction: "Web mẹ ↔ ESP32",
      summary: "port:1..8 trả object phẳng 1 kênh; port:0 trả mảng JSON đầy đủ 8 kênh (port, name, topic, key).",
      messages: [
        {
          label: "5A. Yêu cầu & Phản hồi infor",
          topic: `stem/gateway/${gw}/infor  →  stem/device/${gw}/infor`,
          direction: "Web mẹ ↔ ESP32",
          qos: 1,
          retain: false,
          requestPayload: { port: 0 },
          payload: inforAllPayload,
          singlePayload: inforOnePayload,
          bytes: Buffer.byteLength(JSON.stringify(inforAllPayload), "utf8"),
          note: "port:1 trả {\"port\":1,\"name\":\"...\",\"topic\":\"...\",\"key\":\"...\"}. port:0 trả mảng 8 object."
        }
      ]
    },
    {
      stt: 6,
      group: "6. Trạng thái trực tuyến & LWT (notif)",
      direction: "ESP32 / Broker → Web mẹ",
      summary: "Retain = 1 báo {\"status\":\"online\"} khi kết nối và Broker tự phát {\"status\":\"offline\"} khi mất kết nối.",
      messages: [
        {
          label: "6A. Bản tin Online / LWT Offline",
          topic: `stem/device/${gw}/notif`,
          direction: "ESP32 / Broker → Web mẹ",
          qos: 1,
          retain: true,
          payload: lwtOnline,
          altPayload: lwtOffline,
          bytes: Buffer.byteLength(JSON.stringify(lwtOnline), "utf8"),
          note: "Retain = 1, QoS 1 — khớp 100% chuẩn Web mẹ."
        }
      ]
    }
  ];
}

/**
 * Real-Device MQTT Middleware Adapter (Parent MW <-> YooLab Gateway <-> Real ESP32).
 * Implements compact 3-group protocol (STT 1-3) + persistent Broker & 8-Port config.
 */
export function createCompanyAdapter({
  brokerUrl = null,
  sseHub = null,
  configPath = DEFAULT_CONFIG_PATH,
  onControlPorts = null
} = {}) {
  const defaultLocalUrl = brokerUrl;
  let config = loadFromDisk();
  let client = null;
  let pendingClient = null;
  let reconnectGeneration = 0;
  let brokerError = null;
  let lastPeriodicPublishAt = 0;
  let lastSetPublishAt = 0;
  let periodicTimer = null;
  let lastPublishedMergedJson = "";
  const recentMessages = [];
  const seenCids = new Map(); // 60s Loop Guard dedup (bounded max 500)

  function stopPeriodicTimer() {
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
  }

  function publishAllPortsMerged({ reason = "periodic", qos = 0 } = {}) {
    if (!client || !client.connected) return null;
    lastPeriodicPublishAt = Date.now();
    const intervalS = Math.max(1, Number(config.runtime?.intervalS || 10));
    const mergedPayload = buildInforPayload(config.ports, 0);
    lastPublishedMergedJson = JSON.stringify(mergedPayload);
    return publishMqtt(`stem/device/${config.gatewayId}/infor`, mergedPayload, {
      qos,
      retain: false,
      group: 1,
      direction: "ESP32 → Web mẹ",
      note:
        reason === "periodic"
          ? `Đẩy gộp định kỳ ${intervalS}s · đủ 8 kênh trong 1 bản tin`
          : reason === "set"
            ? "Đẩy gộp 8 kênh ngay sau lệnh điều khiển /set"
            : reason === "config"
              ? "Đẩy gộp 8 kênh ngay sau khi cập nhật Topic/Key"
              : "Đẩy gộp 8 kênh trạng thái toàn trạm"
    });
  }

  function startPeriodicTimer() {
    stopPeriodicTimer();
    const intervalMs = Math.max(1000, Number(config.runtime?.intervalS || 10) * 1000);
    periodicTimer = setInterval(() => {
      try {
        publishAllPortsMerged({ reason: "periodic", qos: 0 });
      } catch {
        // keep periodic publisher resilient
      }
    }, intervalMs);
    periodicTimer.unref?.();
  }

  function normalizeLoadedConfig(raw) {
    const def = buildDefaultMiddlewareConfig(defaultLocalUrl);
    if (!raw || !Array.isArray(raw.ports) || raw.ports.length !== 8) {
      return def;
    }
    const mergedBroker = {
      ...def.broker,
      ...(raw.broker && typeof raw.broker === "object" ? raw.broker : {})
    };
    const rawCalib = raw.runtime?.calib && typeof raw.runtime.calib === "object" ? raw.runtime.calib : {};
    const sanitizedCalib = {};
    for (const [ch, defArr] of Object.entries(def.runtime.calib)) {
      const candidate = rawCalib[ch];
      const valid =
        Array.isArray(candidate) &&
        candidate.length === 4 &&
        candidate.every((n) => typeof n === "number" && Number.isFinite(n)) &&
        candidate[1] > candidate[0];
      sanitizedCalib[ch] = valid ? candidate : defArr;
    }
    const mergedRuntime = {
      ...def.runtime,
      ...(raw.runtime && typeof raw.runtime === "object" ? raw.runtime : {}),
      calib: sanitizedCalib
    };
    const LEGACY_ASCII_NAMES = new Map([
      ["Quat loc khi", "Quạt lọc khí"],
      ["Man hinh LCD 1602", "Màn hình LCD 1602"],
      ["Nhiet do", "Nhiệt độ"],
      ["Do am", "Độ ẩm"],
      ["Den canh bao AQI", "Đèn cảnh báo AQI"],
      ["Cam bien CO2", "Cảm biến CO₂"],
      ["Cam bien PM2.5", "Cảm biến PM2.5"],
      ["Coi bao o nhiem", "Còi báo ô nhiễm"]
    ]);
    const hadLegacyGpio21 = raw.ports.some(
      (x) => String(x.physicalPort || "").includes("GPIO21/4")
    );
    const mergedPorts = def.ports.map((dRow) => {
      const saved = raw.ports.find((x) => Number(x.port) === dRow.port) || {};
      const rawName = saved.name || dRow.name;
      const migratedName = LEGACY_ASCII_NAMES.get(rawName) || rawName;
      let phys = saved.physicalPort || dRow.physicalPort;
      if (String(phys).includes("GPIO21/4")) {
        phys = "ONEWIRE (GPIO4)";
      } else if (dRow.port === 3 && phys === "AI3" && hadLegacyGpio21) {
        phys = "ONEWIRE (GPIO4)";
      }
      return {
        port: dRow.port,
        name: migratedName,
        deviceType: saved.deviceType || dRow.deviceType,
        attrKey: saved.attrKey || dRow.attrKey,
        physicalPort: phys,
        topic: saved.topic || dRow.topic,
        key: saved.key || dRow.key,
        sampleValue: saved.sampleValue !== undefined ? saved.sampleValue : dRow.sampleValue
      };
    });
    return {
      gatewayId: raw.gatewayId || def.gatewayId,
      cfgVer: Number(raw.cfgVer || def.cfgVer),
      updatedAt: raw.updatedAt || def.updatedAt,
      broker: mergedBroker,
      runtime: mergedRuntime,
      ports: mergedPorts
    };
  }

  function loadFromDisk() {
    try {
      if (existsSync(configPath)) {
        const parsed = JSON.parse(readFileSync(configPath, "utf8"));
        const normalized = normalizeLoadedConfig(parsed);
        // Strip legacy redundant keys on disk cleanly
        saveToDisk(normalized);
        return normalized;
      }
    } catch {
      // fall back to default
    }
    const def = buildDefaultMiddlewareConfig(defaultLocalUrl);
    saveToDisk(def);
    return def;
  }

  function saveToDisk(nextCfg) {
    try {
      mkdirSync(dirname(configPath), { recursive: true });
      writeFileSync(configPath, JSON.stringify(nextCfg, null, 2), "utf8");
    } catch {
      // ignore disk write issues in read-only test sandboxes
    }
  }

  function resolveActiveBrokerUrl() {
    const b = config.broker || buildDefaultBrokerConfig(defaultLocalUrl);
    const proto = b.protocol === "mqtts" ? "mqtts" : "mqtt";
    const host = String(b.host || "127.0.0.1").trim();
    const port = Number(b.port) || (proto === "mqtts" ? 8883 : 1883);
    const lanIp = detectLanIpv4();
    // If embedded broker is running on ephemeral test port and user points to this machine (localhost or LAN IP) on 1883, connect directly
    if (defaultLocalUrl && (host === "127.0.0.1" || host === "localhost" || (lanIp && host === lanIp)) && port === 1883) {
      return defaultLocalUrl;
    }
    return `${proto}://${host}:${port}`;
  }

  function recordMessage(entry) {
    const payloadStr =
      typeof entry.payload === "string" ? entry.payload : JSON.stringify(entry.payload);
    const record = {
      id: `mw_${randomUUID().slice(0, 8)}`,
      ts: new Date().toISOString(),
      group: entry.group ?? null,
      direction: entry.direction || "ESP32 → MW",
      topic: entry.topic,
      qos: entry.qos ?? 1,
      retain: Boolean(entry.retain),
      payload: entry.payload,
      bytes: Buffer.byteLength(payloadStr, "utf8"),
      note: entry.note || ""
    };
    recentMessages.unshift(record);
    if (recentMessages.length > 40) recentMessages.length = 40;
    sseHub?.emit?.("middleware_event", record);
    return record;
  }

  function isDuplicateCid(cid) {
    if (!cid) return false;
    const now = Date.now();
    for (const [k, t] of seenCids.entries()) {
      if (now - t > 60000) seenCids.delete(k);
    }
    if (seenCids.has(cid)) return true;
    seenCids.set(cid, now);
    while (seenCids.size > 500) {
      const oldestKey = seenCids.keys().next().value;
      seenCids.delete(oldestKey);
    }
    return false;
  }

  function publishMqtt(
    topic,
    payload,
    { qos = 1, retain = false, direction = "ESP32 → MW", group = null, note = "" } = {}
  ) {
    const payloadStr = typeof payload === "string" ? payload : JSON.stringify(payload);
    if (client && client.connected) {
      client.publish(topic, payloadStr, { qos, retain });
    }
    return recordMessage({ direction, group, topic, qos, retain, payload, note });
  }

  function validatePortsTable(nextPorts) {
    const seenTopicKey = new Map();
    const seenExclusivePhys = new Map();

    for (const row of nextPorts) {
      const pNum = Number(row.port);
      if (!Number.isInteger(pNum) || pNum < 1 || pNum > 8) {
        throw new AppError(400, "PORT_OUT_OF_RANGE", "Port phải nằm trong khoảng 1..8.");
      }
      const topic = validateTopicString(row.topic);
      const key = validateKeyString(row.key);
      const tkKey = `${topic}::${key}`;
      if (seenTopicKey.has(tkKey)) {
        throw new AppError(
          409,
          "TOPIC_KEY_CONFLICT",
          `Trùng cặp Topic + Key (${topic} · ${key}) giữa Kênh ${seenTopicKey.get(tkKey)} và Kênh ${pNum}.`
        );
      }
      seenTopicKey.set(tkKey, pNum);

      const phys = String(row.physicalPort || "").trim();
      if (phys && !isSharedPhysicalPort(phys)) {
        if (seenExclusivePhys.has(phys)) {
          throw new AppError(
            409,
            "PORT_CONFLICT",
            `Chân ESP32 ${phys} đang được chọn cho cả Kênh ${seenExclusivePhys.get(phys)} và Kênh ${pNum}.`
          );
        }
        seenExclusivePhys.set(phys, pNum);
      }
    }
  }

  function getConfigSnapshot() {
    return {
      gatewayId: config.gatewayId,
      cfgVer: config.cfgVer,
      updatedAt: config.updatedAt,
      lanIp: detectLanIpv4(),
      broker: { ...config.broker },
      runtime: {
        ...config.runtime,
        calib: { ...config.runtime.calib }
      },
      ports: config.ports.map((p) => ({ ...p })),
      protocolFlows: buildRealDeviceFlows(config),
      physicalPortOptions: PHYSICAL_PORT_OPTIONS,
      recentMessages: recentMessages.slice(0, 25),
      mqttConnected: Boolean(client?.connected),
      brokerError
    };
  }

  function updateSinglePort(portNum, patch, { fromMw = false } = {}) {
    const p = Number(portNum);
    if (!Number.isInteger(p) || p < 1 || p > 8) {
      throw new AppError(400, "PORT_OUT_OF_RANGE", "Port must be 1..8");
    }
    const idx = config.ports.findIndex((r) => r.port === p);
    if (idx === -1) {
      throw new AppError(404, "PORT_NOT_FOUND", `Không tìm thấy Port ${p}.`);
    }

    const current = config.ports[idx];
    const nextRow = {
      ...current,
      name: patch.name !== undefined ? String(patch.name).trim() || current.name : current.name,
      physicalPort:
        patch.physicalPort !== undefined
          ? String(patch.physicalPort).trim() || current.physicalPort
          : current.physicalPort,
      topic: patch.topic !== undefined ? validateTopicString(patch.topic) : current.topic,
      key: patch.key !== undefined ? validateKeyString(patch.key) : current.key
    };

    const nextPorts = config.ports.map((r, i) => (i === idx ? nextRow : r));
    validatePortsTable(nextPorts);

    config = {
      ...config,
      cfgVer: Number(config.cfgVer || 0) + 1,
      updatedAt: new Date().toISOString(),
      ports: nextPorts
    };
    lastPublishedMergedJson = "";
    saveToDisk(config);

    let published = null;
    if (!fromMw) {
      // Đồng bộ gộp 8 kênh kèm giá trị & key mới lên stem/device/{id}/infor
      published = publishAllPortsMerged({ reason: "config", qos: 1 });
    } else {
      published = publishMqtt(
        `stem/device/${config.gatewayId}/config`,
        { status: "OK!" },
        {
          qos: 1,
          retain: false,
          group: 3,
          direction: "ESP32 → Web mẹ",
          note: `Phản hồi cấu hình Kênh ${nextRow.port}: OK!`
        }
      );
      if (nextRow.topic !== current.topic || nextRow.key !== current.key || nextRow.name !== current.name) {
        publishAllPortsMerged({ reason: "config", qos: 0 });
      }
    }

    const snap = getConfigSnapshot();
    sseHub?.emit?.("middleware.config.updated", snap);
    return { config: snap, published };
  }

  function updateAllPorts(portsInput, { fromMw = false } = {}) {
    if (!Array.isArray(portsInput) || portsInput.length === 0) {
      throw new AppError(400, "INVALID_PORTS", "Danh sách Port cần cập nhật không hợp lệ.");
    }
    const merged = config.ports.map((cur) => {
      const incoming = portsInput.find((x) => Number(x.port ?? x[0]) === cur.port);
      if (!incoming) return cur;
      const isTuple = Array.isArray(incoming);
      const nameVal = isTuple ? incoming[1] : incoming.name;
      const topicVal = isTuple ? incoming[2] : incoming.topic;
      const keyVal = isTuple ? incoming[3] : incoming.key;
      const physVal = isTuple ? undefined : incoming.physicalPort;
      return {
        ...cur,
        name: nameVal !== undefined ? String(nameVal).trim() || cur.name : cur.name,
        physicalPort: physVal !== undefined ? String(physVal).trim() || cur.physicalPort : cur.physicalPort,
        topic: topicVal !== undefined ? validateTopicString(topicVal) : cur.topic,
        key: keyVal !== undefined ? validateKeyString(keyVal) : cur.key
      };
    });

    validatePortsTable(merged);

    config = {
      ...config,
      cfgVer: Number(config.cfgVer || 0) + 1,
      updatedAt: new Date().toISOString(),
      ports: merged
    };
    lastPublishedMergedJson = "";
    saveToDisk(config);

    let published = null;
    if (fromMw) {
      published = publishMqtt(
        `stem/device/${config.gatewayId}/config`,
        { status: "OK!" },
        { qos: 1, group: 3, direction: "ESP32 → Web mẹ", note: "Phản hồi cấu hình: OK!" }
      );
      publishAllPortsMerged({ reason: "config", qos: 0 });
    } else {
      published = publishAllPortsMerged({ reason: "config", qos: 1 });
    }

    const snap = getConfigSnapshot();
    sseHub?.emit?.("middleware.config.updated", snap);
    return { config: snap, published };
  }

  function updateRuntime(patch, { fromMw = false } = {}) {
    const prevInterval = config.runtime.intervalS;
    const nextGwId =
      patch.gatewayId !== undefined
        ? String(patch.gatewayId).trim() || config.gatewayId
        : config.gatewayId;
    const nextInterval =
      patch.intervalS !== undefined
        ? Math.max(1, Math.min(300, Number(patch.intervalS) || 10))
        : config.runtime.intervalS;
    const nextGreet =
      patch.lcdGreet !== undefined
        ? String(patch.lcdGreet).slice(0, 16)
        : config.runtime.lcdGreet;
    const nextCalib = patch.calib ? { ...config.runtime.calib, ...patch.calib } : config.runtime.calib;

    config = {
      ...config,
      gatewayId: nextGwId,
      cfgVer: Number(config.cfgVer || 0) + 1,
      updatedAt: new Date().toISOString(),
      runtime: {
        intervalS: nextInterval,
        lcdGreet: nextGreet,
        calib: nextCalib
      }
    };
    saveToDisk(config);

    if (nextInterval !== prevInterval && client?.connected) {
      startPeriodicTimer();
    }

    const published = fromMw
      ? publishMqtt(
          `stem/device/${config.gatewayId}/config`,
          { status: "OK!" },
          {
            qos: 1,
            retain: false,
            group: 3,
            direction: "ESP32 → Web mẹ",
            note: "Phản hồi cấu hình vận hành: OK!"
          }
        )
      : null;

    const snap = getConfigSnapshot();
    sseHub?.emit?.("middleware.config.updated", snap);
    return { config: snap, published };
  }

  async function updateBroker(patch) {
    const current = config.broker || buildDefaultBrokerConfig(defaultLocalUrl);
    const nextBroker = {
      protocol: patch.protocol === "mqtts" ? "mqtts" : "mqtt",
      host: String(patch.host ?? current.host).trim() || "127.0.0.1",
      port: Math.max(1, Math.min(65535, Number(patch.port ?? current.port) || 1883)),
      username: String(patch.username ?? current.username).trim(),
      password: patch.password !== undefined ? String(patch.password) : current.password,
      clientId: String(patch.clientId ?? current.clientId).trim() || config.gatewayId,
      keepaliveS: Math.max(5, Math.min(300, Number(patch.keepaliveS ?? current.keepaliveS) || 30))
    };

    config = {
      ...config,
      gatewayId: nextBroker.clientId || config.gatewayId,
      updatedAt: new Date().toISOString(),
      broker: nextBroker
    };
    saveToDisk(config);

    // Reconnect MQTT client to newly configured broker (best-effort with 3.5s timeout)
    await reconnectBroker({ timeoutMs: 3500 });
    return { config: getConfigSnapshot() };
  }

  function resetToDefault() {
    const def = buildDefaultMiddlewareConfig(defaultLocalUrl);
    def.cfgVer = Number(config.cfgVer || 4) + 1;
    // Preserve user's configured broker credentials on port-table reset
    def.broker = { ...config.broker };
    config = def;
    lastPublishedMergedJson = "";
    saveToDisk(config);
    const published = publishMqtt(
      `stem/device/${config.gatewayId}/infor`,
      buildInforPayload(config.ports, 0),
      {
        qos: 1,
        retain: false,
        group: 5,
        direction: "ESP32 → Web mẹ",
        note: "Khôi phục bảng 8 Kênh mặc định & đồng bộ gộp lên Web mẹ"
      }
    );
    const snap = getConfigSnapshot();
    sseHub?.emit?.("middleware.config.updated", snap);
    return { config: snap, published };
  }

  function runProtocolTest(action, params = {}) {
    const gwId = config.gatewayId;

    // 1. Cập nhật trạng thái gộp toàn bộ 8 kênh trong 1 gói duy nhất trên stem/device/{id}/infor
    if (action === "state") {
      const pNum = Number(params.port ?? 0);
      const payload = buildInforPayload(config.ports, pNum);
      if (!payload) throw new AppError(400, "PORT_OUT_OF_RANGE", "Port must be 0..8");
      const published = publishMqtt(`stem/device/${gwId}/infor`, payload, {
        qos: 0,
        retain: false,
        group: 1,
        direction: "ESP32 → Web mẹ",
        note: pNum === 0 ? "Đẩy gộp đủ 8 kênh (1 bản tin duy nhất)" : `Đẩy trạng thái Kênh ${pNum}`
      });
      return { action, response: published };
    }

    // 6. Trạng thái Online / LWT Offline
    if (action === "notif") {
      const status = params.value === "offline" ? "offline" : "online";
      const published = publishMqtt(
        `stem/device/${gwId}/notif`,
        { status },
        {
          qos: 1,
          retain: true,
          group: 6,
          direction: "ESP32 → Web mẹ",
          note: `Trạng thái kết nối (${status})`
        }
      );
      return { action, response: published };
    }

    // 2. Lệnh điều khiển theo Port
    if (action === "set") {
      const port = Number(params.port ?? 1);
      const row = config.ports.find((p) => p.port === port);
      if (!row) throw new AppError(400, "PORT_OUT_OF_RANGE", "Port must be 1..8");
      const val = params.value !== undefined ? params.value : row.sampleValue;
      row.sampleValue = val;
      const reqPayload =
        row.key === "status" ? { port, Status: val } : { port, [row.key]: val };
      const reqMsg = publishMqtt(`stem/gateway/${gwId}/set`, reqPayload, {
        qos: 1,
        retain: false,
        group: 2,
        direction: "Web mẹ → ESP32",
        note: `Lệnh điều khiển Kênh ${port} (${row.name})`
      });
      const stateMsg = publishAllPortsMerged({ reason: "set", qos: 0 });
      return { action, request: reqMsg, response: stateMsg };
    }

    // 4. Quét tên các kênh (scan)
    if (action === "scan") {
      recordMessage({
        group: 4,
        direction: "Web mẹ → ESP32",
        topic: `stem/gateway/${gwId}/scan`,
        qos: 1,
        retain: false,
        payload: {},
        note: "Yêu cầu quét tên 8 kênh"
      });
      const published = publishMqtt(`stem/device/${gwId}/scan`, buildScanResponse(config.ports), {
        qos: 1,
        retain: false,
        group: 4,
        direction: "ESP32 → Web mẹ",
        note: "Phản hồi tên 8 kênh (port_1..port_8)"
      });
      return { action, response: published };
    }

    // 5. Hỏi thông tin cấu hình chi tiết (infor)
    if (action === "infor") {
      const port = Number(params.port ?? 0);
      recordMessage({
        group: 5,
        direction: "Web mẹ → ESP32",
        topic: `stem/gateway/${gwId}/infor`,
        qos: 1,
        retain: false,
        payload: { port },
        note: port === 0 ? "Yêu cầu thông tin cấu hình 8 kênh" : `Yêu cầu cấu hình Kênh ${port}`
      });
      const resp = buildInforPayload(config.ports, port);
      if (!resp) throw new AppError(400, "PORT_OUT_OF_RANGE", "Port must be 0..8");
      const published = publishMqtt(`stem/device/${gwId}/infor`, resp, {
        qos: 1,
        retain: false,
        group: 5,
        direction: "ESP32 → Web mẹ",
        note: port === 0 ? "Phản hồi mảng cấu hình 8 kênh" : `Phản hồi cấu hình Kênh ${port}`
      });
      return { action, response: published };
    }

    throw new AppError(400, "UNKNOWN_TEST_ACTION", `Không hỗ trợ hành động kiểm thử: ${action}`);
  }

  function publishTelemetrySnapshot(snapshot, { force = false } = {}) {
    if (!snapshot) return null;
    const gwId = snapshot.macAddress || config.gatewayId;
    if (gwId !== config.gatewayId) return null;

    const portUpdates = {
      1: snapshot.fan ? 1 : 0,
      2: Array.isArray(snapshot.lcd) ? snapshot.lcd.join("\n") : String(snapshot.lcd || ""),
      3: Number(Number(snapshot.temp ?? 0).toFixed(1)),
      4: Number(Number(snapshot.humidity ?? 0).toFixed(1)),
      5: snapshot.led ? 1 : 0,
      6: Math.round(Number(snapshot.co2 ?? 0)),
      7: Number(Number(snapshot.pm25 ?? 0).toFixed(1)),
      8: snapshot.buzzer ? 1 : 0
    };

    const changedActuatorRows = [];
    for (const row of config.ports) {
      const nextVal = portUpdates[row.port];
      if (nextVal !== undefined) {
        if ([1, 5, 8].includes(row.port) && Number(row.sampleValue) !== Number(nextVal)) {
          changedActuatorRows.push(row);
        } else if (row.port === 2 && String(row.sampleValue ?? "") !== String(nextVal)) {
          changedActuatorRows.push(row);
        }
        row.sampleValue = nextVal;
      }
    }

    if (force) {
      return publishAllPortsMerged({ reason: "force", qos: 0 });
    }

    const now = Date.now();
    const intervalMs = Math.max(1000, Number(config.runtime?.intervalS || 10) * 1000);

    // Nếu timer định kỳ chưa chạy (hoặc đã quá chu kỳ), đẩy 1 gói gộp đủ cả 8 kênh
    if (!periodicTimer && now - lastPeriodicPublishAt >= intervalMs) {
      return publishAllPortsMerged({ reason: "periodic", qos: 0 });
    }

    if (changedActuatorRows.length === 0) {
      return null;
    }
    if (now - lastSetPublishAt < 350) {
      return null;
    }

    const nextJson = JSON.stringify(buildInforPayload(config.ports, 0));
    if (nextJson === lastPublishedMergedJson) {
      return null;
    }
    return publishAllPortsMerged({ reason: "change", qos: 0 });
  }

  function handleInboundCompanyMqtt(rawTopic, buf) {
    const topic = String(rawTopic || "").trim();
    const m = /^stem\/gateway\/([^/]+)\/(config|scan|infor|set)$/.exec(topic);
    if (!m) return;
    const [, gwId, op] = m;
    if (gwId !== config.gatewayId) return;

    let payload = {};
    const rawStr = buf.toString("utf8").trim();
    if (rawStr) {
      try {
        payload = JSON.parse(rawStr);
      } catch {
        if (op === "config") {
          publishMqtt(
            `stem/device/${gwId}/config`,
            { status: "ERROR" },
            { qos: 1, group: 3, direction: "ESP32 → Web mẹ", note: "Lỗi cú pháp JSON cấu hình: ERROR" }
          );
        } else {
          recordMessage({
            group: op === "set" ? 2 : 4,
            direction: "Web mẹ → ESP32",
            topic,
            qos: 1,
            retain: false,
            payload: rawStr,
            note: `Bỏ qua gói ${op} sai cú pháp JSON`
          });
        }
        return;
      }
    }

    // Loop Guard: dedup optional cids within 60s
    if (payload.cid && isDuplicateCid(payload.cid)) return;

    const groupNum = op === "set" ? 2 : op === "config" ? 3 : op === "scan" ? 4 : 5;
    recordMessage({
      group: groupNum,
      direction: "Web mẹ → ESP32",
      topic,
      qos: 1,
      retain: false,
      payload,
      note: `Nhận lệnh ${op} từ Web mẹ`
    });

    if (op === "scan") {
      // 4. Phản hồi scan lên đúng topic stem/device/{id}/scan với {"port_1":"...", ..., "port_8":"..."}
      publishMqtt(`stem/device/${gwId}/scan`, buildScanResponse(config.ports), {
        qos: 1,
        group: 4,
        direction: "ESP32 → Web mẹ",
        note: "Phản hồi tên 8 kênh (scan)"
      });
    } else if (op === "infor") {
      // 5. Phản hồi infor: port=1..8 trả object phẳng; port=0 trả mảng 8 object
      const pNum = Number(payload.port ?? payload.Port ?? 0);
      if (!Number.isInteger(pNum) || pNum < 0 || pNum > 8) return;
      const resp = buildInforPayload(config.ports, pNum);
      if (!resp) return;
      publishMqtt(`stem/device/${gwId}/infor`, resp, {
        qos: 1,
        group: 5,
        direction: "ESP32 → Web mẹ",
        note: pNum === 0 ? "Phản hồi mảng cấu hình 8 kênh (infor)" : `Phản hồi cấu hình Kênh ${pNum} (infor)`
      });
    } else if (op === "config") {
      // 3. Cấu hình thiết bị -> phản hồi {"status":"OK!"} hoặc {"status":"ERROR"} trên stem/device/{id}/config
      try {
        if (Array.isArray(payload.ports) && payload.ports.length > 0) {
          if (payload.intervalS !== undefined || payload.lcdGreet !== undefined || payload.calib) {
            config = {
              ...config,
              runtime: {
                ...config.runtime,
                ...(payload.intervalS !== undefined
                  ? { intervalS: Math.max(1, Math.min(300, Number(payload.intervalS) || 10)) }
                  : {}),
                ...(payload.lcdGreet !== undefined
                  ? { lcdGreet: String(payload.lcdGreet).slice(0, 16) }
                  : {}),
                ...(payload.calib ? { calib: { ...config.runtime.calib, ...payload.calib } } : {})
              }
            };
          }
          updateAllPorts(payload.ports, { fromMw: true });
        } else if (payload.port !== undefined || payload.Port !== undefined) {
          updateSinglePort(
            payload.port ?? payload.Port,
            {
              name: payload.name ?? payload.Name,
              topic: payload.topic ?? payload.Topic,
              key: payload.key ?? payload.Key,
              physicalPort: payload.physicalPort
            },
            { fromMw: true }
          );
        } else if (
          payload.intervalS !== undefined ||
          payload.lcdGreet !== undefined ||
          payload.calib !== undefined
        ) {
          updateRuntime(
            {
              intervalS: payload.intervalS,
              lcdGreet: payload.lcdGreet,
              calib: payload.calib
            },
            { fromMw: true }
          );
        } else {
          throw new AppError(400, "PORT_OUT_OF_RANGE", "Missing port (1..8)");
        }
      } catch (err) {
        publishMqtt(
          `stem/device/${gwId}/config`,
          { status: "ERROR" },
          {
            qos: 1,
            group: 3,
            direction: "ESP32 → Web mẹ",
            note: `Từ chối cấu hình (${err.code || "ERROR"}): ERROR`
          }
        );
      }
    } else if (op === "set") {
      // 2. Lệnh điều khiển theo Port: {"port":1,"Status":1} / {"port":1,"status":1} / {"port":2,"string":"..."}
      const updates = [];
      if (payload.p && typeof payload.p === "object") {
        for (const [portKey, val] of Object.entries(payload.p)) {
          const pNum = Number(portKey);
          const row = config.ports.find((r) => r.port === pNum);
          if (!row) return;
          updates.push({ row, val });
        }
      } else if (payload.port !== undefined || payload.Port !== undefined) {
        const pNum = Number(payload.port ?? payload.Port);
        const row = config.ports.find((r) => r.port === pNum);
        if (!row) return;
        const val =
          payload[row.key] !== undefined
            ? payload[row.key]
            : payload.Status !== undefined
              ? payload.Status
              : payload.status;
        if (val !== undefined) {
          updates.push({ row, val });
        }
      }

      if (updates.length === 0) return;

      for (const { row, val } of updates) {
        row.sampleValue = val;
      }

      // Forward real control actions into hardware bridge / DB when wired
      if (typeof onControlPorts === "function") {
        Promise.resolve(onControlPorts(gwId, updates)).catch((err) => {
          console.error("[companyAdapter] onControlPorts error:", err?.message || err);
        });
      }

      // Phát ngay 1 bản tin gộp đủ 8 kênh lên stem/device/{id}/infor sau lệnh set
      lastSetPublishAt = Date.now();
      publishAllPortsMerged({ reason: "set", qos: 0 });
    }
  }

  function forceCloseClient(c) {
    if (!c) return Promise.resolve();
    return new Promise((resolveClose) => {
      try {
        c.end(true, {}, () => resolveClose());
      } catch {
        resolveClose();
      }
    });
  }

  async function reconnectBroker({ timeoutMs = 4000 } = {}) {
    stopPeriodicTimer();
    const gen = ++reconnectGeneration;
    const prevClient = client;
    const prevPending = pendingClient;
    client = null;
    pendingClient = null;
    await Promise.all([
      forceCloseClient(prevClient),
      prevPending && prevPending !== prevClient ? forceCloseClient(prevPending) : Promise.resolve()
    ]);

    if (gen !== reconnectGeneration) return;

    const targetUrl = resolveActiveBrokerUrl();
    if (!targetUrl) return;
    brokerError = null;

    await new Promise((resolveConn) => {
      const b = config.broker || {};
      const gwId = config.gatewayId || "STEM-ENV-01";
      const opts = {
        clientId: `${b.clientId || gwId}-mw-${randomUUID().slice(0, 6)}`,
        clean: true,
        keepalive: Number(b.keepaliveS) || 30,
        reconnectPeriod: 3000,
        connectTimeout: timeoutMs,
        will: {
          topic: `stem/device/${gwId}/notif`,
          payload: JSON.stringify({ status: "offline" }),
          qos: 1,
          retain: true
        }
      };
      if (b.username) opts.username = b.username;
      if (b.password) opts.password = b.password;

      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolveConn();
        }
      };

      const nextClient = mqtt.connect(targetUrl, opts);
      pendingClient = nextClient;
      client = nextClient;

      const timer = setTimeout(() => {
        if (gen !== reconnectGeneration || settled) return;
        brokerError = `Hết thời gian kết nối tới ${targetUrl}`;
        if (client === nextClient) client = null;
        if (pendingClient === nextClient) pendingClient = null;
        try {
          nextClient.end(true);
        } catch {
          // ignore
        }
        done();
      }, timeoutMs);
      timer.unref?.();

      nextClient.on("connect", () => {
        if (gen !== reconnectGeneration || client !== nextClient) {
          try {
            nextClient.end(true);
          } catch {
            // ignore
          }
          done();
          return;
        }
        if (pendingClient === nextClient) pendingClient = null;
        brokerError = null;
        nextClient.subscribe(
          [
            `stem/gateway/${gwId}/config`,
            `stem/gateway/${gwId}/scan`,
            `stem/gateway/${gwId}/infor`,
            `stem/gateway/${gwId}/set`
          ],
          { qos: 1 },
          () => {
            if (gen !== reconnectGeneration || client !== nextClient) {
              done();
              return;
            }
            nextClient.publish(
              `stem/device/${gwId}/notif`,
              JSON.stringify({ status: "online" }),
              { qos: 1, retain: true }
            );
            startPeriodicTimer();
            done();
          }
        );
      });

      nextClient.on("error", (err) => {
        if (gen !== reconnectGeneration || client !== nextClient) {
          try {
            nextClient.end(true);
          } catch {
            // ignore
          }
          done();
          return;
        }
        brokerError = err?.message || "Lỗi kết nối Broker MQTT";
        done();
      });

      nextClient.on("message", (topic, buf) => {
        if (gen !== reconnectGeneration || client !== nextClient) return;
        try {
          handleInboundCompanyMqtt(topic, buf);
        } catch {
          // keep adapter resilient
        }
      });
    });
  }

  async function connect() {
    if (!defaultLocalUrl && !config.broker?.host) return;
    await reconnectBroker({ timeoutMs: 4000 });
  }

  async function close() {
    stopPeriodicTimer();
    reconnectGeneration++;
    const c = client;
    const p = pendingClient;
    client = null;
    pendingClient = null;
    await Promise.all([
      forceCloseClient(c),
      p && p !== c ? forceCloseClient(p) : Promise.resolve()
    ]);
  }

  return {
    connect,
    close,
    getConfigSnapshot,
    publishTelemetrySnapshot,
    updateBroker,
    updateSinglePort,
    updateAllPorts,
    updateRuntime,
    resetToDefault,
    runProtocolTest
  };
}
