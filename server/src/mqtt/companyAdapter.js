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

export function validateKeyString(key) {
  const cleaned = String(key ?? "").trim();
  if (!cleaned || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(cleaned)) {
    throw new AppError(
      400,
      "INVALID_KEY",
      "Key JSON chỉ được gồm chữ cái, chữ số và dấu gạch dưới (VD: status, value, string)."
    );
  }
  return cleaned;
}

/**
 * Compact merged batch payload for all 8 ports (1 MQTT message instead of 8+1).
 */
export function buildBatchStatePayload(ports) {
  const p = {};
  for (const row of ports) {
    p[String(row.port)] = row.sampleValue;
  }
  return { p };
}

/**
 * Compact tuple array for port configuration sync (saves ~55% RAM vs verbose object arrays).
 * Format per entry: [port, name, topic, key]
 */
export function buildCompactPortTuples(ports) {
  return ports.map((row) => [row.port, row.name, row.topic, row.key]);
}

/**
 * Real-Device 3-Group MQTT Protocol Spec (STT 1–3) — zero simulation packets, zero redundant keys.
 */
export function buildRealDeviceFlows(cfg) {
  const gw = cfg.gatewayId || "STEM-ENV-01";
  const batchPayload = buildBatchStatePayload(cfg.ports);
  const batchBytes = Buffer.byteLength(JSON.stringify(batchPayload), "utf8");
  const lwtOnline = { status: "online" };
  const lwtOffline = { status: "offline" };
  const setBatchPayload = {
    cid: "c1",
    p: {
      1: 1,
      5: 1,
      8: 1,
      2: cfg.ports.find((x) => x.port === 2)?.sampleValue ?? "PM:215 CO2:2979\nT:28.5C H:62 XAU"
    }
  };
  const ackOkPayload = { cid: "c1", ok: 1 };
  const inforReqPayload = { cid: "i1", port: 0 };
  const inforResPayload = {
    cid: "i1",
    ver: cfg.cfgVer,
    ports: buildCompactPortTuples(cfg.ports)
  };
  const cfgSetPayload = {
    cid: "k1",
    intervalS: cfg.runtime?.intervalS ?? 10,
    ports: [[cfg.ports[0].port, cfg.ports[0].name, cfg.ports[0].topic, cfg.ports[0].key]]
  };
  const cfgAckPayload = { cid: "k1", ok: 1, ver: Number(cfg.cfgVer || 4) + 1 };

  return [
    {
      stt: 1,
      group: "Nhóm 1 — Trạng thái & Kết nối thiết bị",
      direction: "ESP32 → MW",
      summary:
        "Gộp toàn bộ 8 kênh vào 1 gói JSON duy nhất mỗi chu kỳ thay vì 8–9 gói rời, tránh nghẽn hàng chờ Queue của MW. Cắt bỏ các trường trùng lặp (v, src, up, rssi, ai[], di[], do[]).",
      messages: [
        {
          label: "1A. Bản tin trạng thái gộp toàn trạm (Batch State)",
          topic: `stem/device/${gw}/state`,
          direction: "ESP32 → MW",
          qos: 0,
          retain: false,
          payload: batchPayload,
          bytes: batchBytes,
          note: "1 gói duy nhất chứa đủ 8 Port (p[\"1\"..\"8\"]) — giảm 89% số gói vào Queue MW."
        },
        {
          label: "1B. Trạng thái trực tuyến / LWT mất kết nối",
          topic: `stem/device/${gw}/notif`,
          direction: "ESP32 / Broker (LWT) → MW",
          qos: 1,
          retain: true,
          payload: lwtOnline,
          altPayload: lwtOffline,
          bytes: Buffer.byteLength(JSON.stringify(lwtOnline), "utf8"),
          note: "Cắt bỏ trường thừa (online, fw, rssi, ts). Broker tự phát status:offline khi mạch mất nguồn/Wi-Fi."
        }
      ]
    },
    {
      stt: 2,
      group: "Nhóm 2 — Điều khiển thiết bị & Phản hồi ACK",
      direction: "MW → ESP32 → MW",
      summary:
        "Cho phép gộp điều khiển 1 hoặc nhiều Port (Quạt, Đèn, Còi, LCD) trong cùng 1 gói lệnh và trả ACK tối giản 19 B (chỉ giữ cid & ok).",
      messages: [
        {
          label: "2A. Lệnh điều khiển gộp theo Port",
          topic: `stem/gateway/${gw}/set`,
          direction: "MW → ESP32",
          qos: 1,
          retain: false,
          payload: setBatchPayload,
          bytes: Buffer.byteLength(JSON.stringify(setBatchPayload), "utf8"),
          note: "Gộp nhiều lệnh vào trường p:{port:val} (vẫn tương thích lệnh đơn {cid,port,status}). Bỏ src/v/ts thừa."
        },
        {
          label: "2B. Phản hồi thực thi (ACK gọn)",
          topic: `stem/device/${gw}/ack`,
          direction: "ESP32 → MW",
          qos: 1,
          retain: false,
          payload: ackOkPayload,
          bytes: Buffer.byteLength(JSON.stringify(ackOkPayload), "utf8"),
          note: "Thành công: {cid, ok:1} (19 B). Lỗi: {cid, ok:0, err:\"...\"}. Bỏ cặp trùng status:\"OK\" + ok:true."
        }
      ]
    },
    {
      stt: 3,
      group: "Nhóm 3 — Cấu hình & Đồng bộ bảng Port 2 chiều",
      direction: "MW ↔ ESP32",
      summary:
        "Gộp luồng scan + infor thành 1 yêu cầu duy nhất dạng mảng tuple [port, name, topic, key], tiết kiệm ~58% RAM; cho phép cập nhật gộp nhiều Port + chu kỳ gửi trong 1 gói.",
      messages: [
        {
          label: "3A. Yêu cầu & Phản hồi đồng bộ bảng Port (Gộp scan + infor)",
          topic: `stem/gateway/${gw}/infor  →  stem/device/${gw}/infor`,
          direction: "MW ↔ ESP32",
          qos: 1,
          retain: false,
          requestPayload: inforReqPayload,
          payload: inforResPayload,
          bytes: Buffer.byteLength(JSON.stringify(inforResPayload), "utf8"),
          note: "port:0 lấy đủ 8 kênh, 1..8 lấy 1 kênh. Dạng tuple gọn giúp giảm từ ~917 B (scan+infor cũ) xuống ~380 B."
        },
        {
          label: "3B. Ghi cấu hình gộp (Port + Runtime) & ACK",
          topic: `stem/gateway/${gw}/config  →  stem/device/${gw}/config`,
          direction: "MW ↔ ESP32",
          qos: 1,
          retain: false,
          requestPayload: cfgSetPayload,
          payload: cfgAckPayload,
          bytes: Buffer.byteLength(JSON.stringify(cfgAckPayload), "utf8"),
          note: "Gộp cấu hình nhiều Port và chu kỳ gửi (intervalS) vào 1 bản tin, bỏ trường v/src/scope thừa."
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
  let lastBatchPublishedAt = 0;
  let lastSetDeltaAt = 0;
  let lastPublishedStateJson = "";
  const recentMessages = [];
  const seenCids = new Map(); // 60s Loop Guard dedup (bounded max 500)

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
    const batchPayload = buildBatchStatePayload(config.ports);
    const batchBytes = Buffer.byteLength(JSON.stringify(batchPayload), "utf8");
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
      batchPayload,
      batchBytes,
      protocolFlows: buildRealDeviceFlows(config),
      physicalPortOptions: PHYSICAL_PORT_OPTIONS,
      recentMessages: recentMessages.slice(0, 25),
      mqttConnected: Boolean(client?.connected),
      brokerError
    };
  }

  function updateSinglePort(portNum, patch, { fromMw = false, cid = null } = {}) {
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
    saveToDisk(config);

    let published = null;
    if (!fromMw) {
      // Nhóm 3: Đồng bộ gọn 1 port bằng tuple [port, name, topic, key]
      published = publishMqtt(
        `stem/device/${config.gatewayId}/infor`,
        {
          cid: cid || `s_${randomUUID().slice(0, 6)}`,
          ver: config.cfgVer,
          ports: buildCompactPortTuples([nextRow])
        },
        {
          qos: 1,
          retain: false,
          group: 3,
          direction: "ESP32 → MW",
          note: `Nhóm 3 · Đồng bộ gọn Port ${nextRow.port} (${nextRow.name})`
        }
      );
    } else {
      published = publishMqtt(
        `stem/device/${config.gatewayId}/config`,
        {
          cid: cid || `k_${randomUUID().slice(0, 6)}`,
          ok: 1,
          ver: config.cfgVer
        },
        {
          qos: 1,
          retain: false,
          group: 3,
          direction: "ESP32 → MW",
          note: `Nhóm 3 · ACK cấu hình Port ${nextRow.port}`
        }
      );
    }

    return { config: getConfigSnapshot(), published };
  }

  function updateAllPorts(portsInput, { fromMw = false, cid = null } = {}) {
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
    saveToDisk(config);

    const published = fromMw
      ? publishMqtt(
          `stem/device/${config.gatewayId}/config`,
          { cid: cid || `k_${randomUUID().slice(0, 6)}`, ok: 1, ver: config.cfgVer },
          { qos: 1, group: 3, direction: "ESP32 → MW", note: "Nhóm 3 · ACK cấu hình gộp từ MW" }
        )
      : publishMqtt(
          `stem/device/${config.gatewayId}/infor`,
          {
            cid: `s_${randomUUID().slice(0, 6)}`,
            ver: config.cfgVer,
            ports: buildCompactPortTuples(merged)
          },
          {
            qos: 1,
            retain: false,
            group: 3,
            direction: "ESP32 → MW",
            note: "Nhóm 3 · Đồng bộ gộp 8 Port dạng tuple lên MW"
          }
        );

    return { config: getConfigSnapshot(), published };
  }

  function updateRuntime(patch, { fromMw = false, cid = null } = {}) {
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

    // Nhóm 3: Nếu nhận từ MW qua MQTT thì trả ACK gọn; nếu lưu từ Web UI thì gửi config gọn
    const published = fromMw
      ? publishMqtt(
          `stem/device/${config.gatewayId}/config`,
          {
            cid: cid || `r_${randomUUID().slice(0, 6)}`,
            ok: 1,
            ver: config.cfgVer
          },
          {
            qos: 1,
            retain: false,
            group: 3,
            direction: "ESP32 → MW",
            note: "Nhóm 3 · ACK cấu hình vận hành từ MW"
          }
        )
      : publishMqtt(
          `stem/gateway/${config.gatewayId}/config`,
          {
            cid: `r_${randomUUID().slice(0, 6)}`,
            ver: config.cfgVer,
            intervalS: config.runtime.intervalS,
            lcdGreet: config.runtime.lcdGreet,
            calib: config.runtime.calib
          },
          {
            qos: 1,
            retain: false,
            group: 3,
            direction: "MW → ESP32",
            note: "Nhóm 3 · Ghi cấu hình chu kỳ, lời chào LCD & hiệu chuẩn ADC"
          }
        );

    return { config: getConfigSnapshot(), published };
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
    saveToDisk(config);
    const published = publishMqtt(
      `stem/device/${config.gatewayId}/infor`,
      {
        cid: `rst_${randomUUID().slice(0, 6)}`,
        ver: config.cfgVer,
        ports: buildCompactPortTuples(config.ports)
      },
      {
        qos: 1,
        retain: false,
        group: 3,
        direction: "ESP32 → MW",
        note: "Nhóm 3 · Khôi phục bảng 8 Port mặc định & đồng bộ tuple"
      }
    );
    return { config: getConfigSnapshot(), published };
  }

  function buildInforResponse(portFilter = 0, cid = `i_${randomUUID().slice(0, 6)}`) {
    const pNum = Number(portFilter) || 0;
    const list =
      pNum >= 1 && pNum <= 8
        ? config.ports.filter((p) => p.port === pNum)
        : config.ports;
    return {
      cid,
      ver: config.cfgVer,
      ports: buildCompactPortTuples(list)
    };
  }

  function runProtocolTest(action, params = {}) {
    const gwId = config.gatewayId;

    // Nhóm 1: Phát bản tin gộp toàn trạm (1 gói duy nhất) + LWT
    if (action === "state" || action === "batch_state") {
      const batch = buildBatchStatePayload(config.ports);
      const published = publishMqtt(`stem/device/${gwId}/state`, batch, {
        qos: 0,
        retain: false,
        group: 1,
        direction: "ESP32 → MW",
        note: "Nhóm 1 · Bản tin trạng thái gộp 8 Port (1 gói duy nhất, chống nghẽn Queue)"
      });
      return { action, response: published };
    }

    if (action === "notif") {
      const status = params.value === "offline" ? "offline" : "online";
      const published = publishMqtt(
        `stem/device/${gwId}/notif`,
        { status },
        {
          qos: 1,
          retain: true,
          group: 1,
          direction: "ESP32 → MW",
          note: `Nhóm 1 · Trạng thái LWT (${status})`
        }
      );
      return { action, response: published };
    }

    // Nhóm 2: Điều khiển gộp nhiều Port (hoặc 1 Port) + ACK gọn
    if (action === "set_batch") {
      const cid = `c_${randomUUID().slice(0, 6)}`;
      const batchCmd = {
        cid,
        p: {
          1: 1,
          5: 1,
          8: 1,
          2: config.ports.find((x) => x.port === 2)?.sampleValue ?? "PM:215 CO2:2979\nT:28.5C H:62 XAU"
        }
      };
      const reqMsg = publishMqtt(`stem/gateway/${gwId}/set`, batchCmd, {
        qos: 1,
        retain: false,
        group: 2,
        direction: "MW → ESP32",
        note: "Nhóm 2 · Gộp điều khiển 4 thiết bị (Quạt + Đèn + Còi + LCD) trong 1 bản tin"
      });
      const ackMsg = publishMqtt(
        `stem/device/${gwId}/ack`,
        { cid, ok: 1 },
        {
          qos: 1,
          retain: false,
          group: 2,
          direction: "ESP32 → MW",
          note: "Nhóm 2 · ACK gọn (19 B)"
        }
      );
      return { action, request: reqMsg, response: ackMsg };
    }

    if (action === "set") {
      const port = Number(params.port ?? 1);
      const row = config.ports.find((p) => p.port === port);
      if (!row) throw new AppError(400, "PORT_OUT_OF_RANGE", "Port must be 1..8");
      const cid = `c_${randomUUID().slice(0, 6)}`;
      const val = params.value !== undefined ? params.value : row.sampleValue;
      const reqPayload = { cid, p: { [String(port)]: val } };
      const reqMsg = publishMqtt(`stem/gateway/${gwId}/set`, reqPayload, {
        qos: 1,
        retain: false,
        group: 2,
        direction: "MW → ESP32",
        note: `Nhóm 2 · Lệnh điều khiển Port ${port} (${row.name} · ${row.physicalPort})`
      });
      const ackMsg = publishMqtt(
        `stem/device/${gwId}/ack`,
        { cid, ok: 1 },
        {
          qos: 1,
          retain: false,
          group: 2,
          direction: "ESP32 → MW",
          note: `Nhóm 2 · ACK thực thi Port ${port}`
        }
      );
      return { action, request: reqMsg, response: ackMsg };
    }

    // Nhóm 3: Đồng bộ / Đọc cấu hình gộp (infor + scan gộp làm 1)
    if (action === "infor" || action === "scan") {
      const port = Number(params.port ?? 0);
      const cid = `i_${randomUUID().slice(0, 6)}`;
      recordMessage({
        group: 3,
        direction: "MW → ESP32",
        topic: `stem/gateway/${gwId}/infor`,
        qos: 1,
        retain: false,
        payload: { cid, port },
        note: port === 0 ? "Nhóm 3 · Yêu cầu đọc cấu hình gộp 8 kênh" : `Nhóm 3 · Đọc cấu hình Port ${port}`
      });
      const resp = buildInforResponse(port, cid);
      const published = publishMqtt(`stem/device/${gwId}/infor`, resp, {
        qos: 1,
        retain: false,
        group: 3,
        direction: "ESP32 → MW",
        note: `Nhóm 3 · Phản hồi tuple gọn (${resp.ports.length} kênh)`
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

    let actuatorChanged = false;
    for (const row of config.ports) {
      const nextVal = portUpdates[row.port];
      if (nextVal !== undefined) {
        if ([1, 5, 8].includes(row.port) && Number(row.sampleValue) !== Number(nextVal)) {
          actuatorChanged = true;
        }
        row.sampleValue = nextVal;
      }
    }

    const now = Date.now();
    const intervalMs = Math.max(1000, Number(config.runtime?.intervalS || 10) * 1000);
    if (!force && !actuatorChanged && now - lastSetDeltaAt < 350) {
      return null;
    }
    if (!force && !actuatorChanged && now - lastBatchPublishedAt < intervalMs) {
      return null;
    }

    const batchPayload = buildBatchStatePayload(config.ports);
    const batchJson = JSON.stringify(batchPayload);
    if (!force && !actuatorChanged && batchJson === lastPublishedStateJson && now - lastBatchPublishedAt < intervalMs) {
      return null;
    }

    lastBatchPublishedAt = now;
    lastPublishedStateJson = batchJson;
    return publishMqtt(`stem/device/${config.gatewayId}/state`, batchPayload, {
      qos: 0,
      retain: false,
      group: 1,
      direction: "ESP32 → MW",
      note: "Nhóm 1 · Bản tin gộp 8 kênh đồng bộ từ thiết bị"
    });
  }

  function handleInboundCompanyMqtt(rawTopic, buf) {
    const topic = String(rawTopic || "").trim();
    const m = /^stem\/gateway\/([^/]+)\/(config|scan|infor|set)$/.exec(topic);
    if (!m) return;
    const [, gwId, op] = m;

    let payload = {};
    const rawStr = buf.toString("utf8").trim();
    if (rawStr) {
      try {
        payload = JSON.parse(rawStr);
      } catch {
        const errTopic = op === "set" ? `stem/device/${gwId}/ack` : `stem/device/${gwId}/config`;
        const errGroup = op === "set" ? 2 : 3;
        publishMqtt(
          errTopic,
          { cid: `e_${randomUUID().slice(0, 6)}`, ok: 0, err: "INVALID_JSON" },
          { qos: 1, group: errGroup, direction: "ESP32 → MW", note: "Lỗi cú pháp JSON từ MW" }
        );
        return;
      }
    }

    // Loop Guard: dedup cids within 60s
    if (payload.cid && isDuplicateCid(payload.cid)) return;

    const groupNum = op === "set" ? 2 : 3;
    recordMessage({
      group: groupNum,
      direction: "MW → ESP32",
      topic,
      qos: 1,
      retain: false,
      payload,
      note: `Nhóm ${groupNum} · Nhận lệnh ${op} từ MW`
    });

    if (op === "infor" || op === "scan") {
      publishMqtt(`stem/device/${gwId}/infor`, buildInforResponse(payload.port ?? 0, payload.cid), {
        qos: 1,
        group: 3,
        direction: "ESP32 → MW",
        note: "Nhóm 3 · Trả cấu hình tuple gọn (infor)"
      });
    } else if (op === "config") {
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
          updateAllPorts(payload.ports, { fromMw: true, cid: payload.cid });
        } else if (payload.port !== undefined) {
          updateSinglePort(
            payload.port,
            {
              name: payload.name,
              topic: payload.topic,
              key: payload.key,
              physicalPort: payload.physicalPort
            },
            { fromMw: true, cid: payload.cid }
          );
        } else {
          updateRuntime(
            {
              intervalS: payload.intervalS,
              lcdGreet: payload.lcdGreet,
              calib: payload.calib
            },
            { fromMw: true, cid: payload.cid }
          );
        }
      } catch (err) {
        publishMqtt(
          `stem/device/${gwId}/config`,
          {
            cid: payload.cid || `e_${randomUUID().slice(0, 6)}`,
            ok: 0,
            err: err.code || "CONFIG_ERROR"
          },
          { qos: 1, group: 3, direction: "ESP32 → MW", note: `Nhóm 3 · Từ chối cấu hình (${err.code || "ERROR"})` }
        );
      }
    } else if (op === "set") {
      const updates = [];
      if (payload.p && typeof payload.p === "object") {
        for (const [portKey, val] of Object.entries(payload.p)) {
          const pNum = Number(portKey);
          const row = config.ports.find((r) => r.port === pNum);
          if (!row) {
            publishMqtt(
              `stem/device/${gwId}/ack`,
              { cid: payload.cid || `e_${randomUUID().slice(0, 6)}`, ok: 0, err: "PORT_OUT_OF_RANGE" },
              { qos: 1, group: 2, direction: "ESP32 → MW", note: `Nhóm 2 · Port ${portKey} ngoài phạm vi 1..8` }
            );
            return;
          }
          updates.push({ row, val });
        }
      } else if (payload.port !== undefined) {
        const pNum = Number(payload.port);
        const row = config.ports.find((r) => r.port === pNum);
        if (!row) {
          publishMqtt(
            `stem/device/${gwId}/ack`,
            { cid: payload.cid || `e_${randomUUID().slice(0, 6)}`, ok: 0, err: "PORT_OUT_OF_RANGE" },
            { qos: 1, group: 2, direction: "ESP32 → MW", note: `Nhóm 2 · Port ${payload.port} ngoài phạm vi 1..8` }
          );
          return;
        }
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

      if (updates.length === 0) {
        publishMqtt(
          `stem/device/${gwId}/ack`,
          { cid: payload.cid || `e_${randomUUID().slice(0, 6)}`, ok: 0, err: "INVALID_PAYLOAD" },
          { qos: 1, group: 2, direction: "ESP32 → MW", note: "Nhóm 2 · Thiếu dữ liệu điều khiển" }
        );
        return;
      }

      const updatedMap = {};
      for (const { row, val } of updates) {
        row.sampleValue = val;
        updatedMap[String(row.port)] = val;
      }

      // Forward real control actions into hardware bridge / DB when wired
      if (typeof onControlPorts === "function") {
        Promise.resolve(onControlPorts(gwId, updates)).catch((err) => {
          console.error("[companyAdapter] onControlPorts error:", err?.message || err);
        });
      }

      publishMqtt(
        `stem/device/${gwId}/ack`,
        { cid: payload.cid || `c_${randomUUID().slice(0, 6)}`, ok: 1 },
        { qos: 1, group: 2, direction: "ESP32 → MW", note: "Nhóm 2 · ACK thực thi lệnh set" }
      );
      lastSetDeltaAt = Date.now();
      lastBatchPublishedAt = lastSetDeltaAt;
      publishMqtt(
        `stem/device/${gwId}/state`,
        { p: updatedMap },
        { qos: 0, group: 1, direction: "ESP32 → MW", note: "Nhóm 1 · Phát delta trạng thái sau lệnh set" }
      );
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
            "stem/gateway/+/config",
            "stem/gateway/+/scan",
            "stem/gateway/+/infor",
            "stem/gateway/+/set"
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
