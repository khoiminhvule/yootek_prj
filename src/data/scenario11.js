/**
 * Shared hardware catalog, BOM, port validator, AQI calculation, and starter code
 * for Scenario #11 (c2-tram-quan-trac-moi-truong — Trạm quan trắc môi trường, THCS KHTN 6–9).
 */

export const SCENARIO_11_SLUG = "c2-tram-quan-trac-moi-truong";

export const CONTROLLERS = [
  {
    id: "WAVESHARE_S3_8DI_8RO",
    name: "ESP32 + Board mở rộng 8DI/8DO/4AI",
    capabilities: { DI: 8, DO: 8, AI: 4, PWM: 2, I2C: true, ONEWIRE: true, SPI: true }
  },
  {
    id: "ESP32_DEVKIT_V1",
    name: "ESP32 DevKit + Shield mở rộng 8DI/8DO/4AI",
    capabilities: { DI: 8, DO: 8, AI: 4, PWM: 2, I2C: true, ONEWIRE: true, SPI: true }
  }
];

export function formatBoardModel(boardModel) {
  if (boardModel === "WAVESHARE_S3_8DI_8RO") return "ESP32 Board 8DI/8DO/4AI";
  if (boardModel === "ESP32_DEVKIT_V1") return "ESP32 DevKit + Shield 8DI/8DO/4AI";
  return boardModel || "ESP32 Board";
}

export const DEVICE_TYPE_META = {
  DUST_PM25: {
    label: "Cảm biến bụi mịn PM2.5",
    kind: "SENSOR",
    icon: "🌫",
    allowedPortKinds: ["AI", "DI"],
    allowedAttrs: ["value", "status"],
    unit: "µg/m³"
  },
  CO2_SENSOR: {
    label: "Cảm biến khí CO₂",
    kind: "SENSOR",
    icon: "🫧",
    allowedPortKinds: ["AI", "DI"],
    allowedAttrs: ["value", "status"],
    unit: "ppm"
  },
  TEMP_HUMIDITY: {
    label: "Cảm biến Nhiệt độ - Độ ẩm",
    kind: "SENSOR",
    icon: "🌡",
    allowedPortKinds: ["AI", "ONEWIRE", "I2C"],
    allowedAttrs: ["temp", "humidity", "value"],
    unit: "°C / %RH"
  },
  BUTTON: {
    label: "Nút nhấn kiểm tra / Chuyển trang LCD",
    kind: "SENSOR",
    icon: "🔘",
    allowedPortKinds: ["DI"],
    allowedAttrs: ["status"],
    unit: ""
  },
  LCD_1602: {
    label: "Màn hình LCD 1602 I2C",
    kind: "ACTUATOR",
    icon: "📟",
    allowedPortKinds: ["I2C", "SPI"],
    allowedAttrs: ["display", "status"],
    unit: ""
  },
  FAN: {
    label: "Quạt lọc không khí / Thông gió",
    kind: "ACTUATOR",
    icon: "🌀",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status", "maxSpeed"],
    unit: ""
  },
  LED: {
    label: "Đèn LED cảnh báo AQI",
    kind: "ACTUATOR",
    icon: "🚨",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"],
    unit: ""
  },
  BUZZER: {
    label: "Còi chíp báo động ô nhiễm",
    kind: "ACTUATOR",
    icon: "🔊",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"],
    unit: ""
  },
  LIGHT: {
    label: "Đèn chiếu sáng",
    kind: "ACTUATOR",
    icon: "💡",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status", "brightness"],
    unit: ""
  },
  SCREEN: {
    label: "Màn hình hiển thị",
    kind: "ACTUATOR",
    icon: "🖥",
    allowedPortKinds: ["I2C", "SPI", "DO"],
    allowedAttrs: ["display", "status"],
    unit: ""
  },
  PUMP: {
    label: "Máy bơm nước",
    kind: "ACTUATOR",
    icon: "💧",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"],
    unit: ""
  },
  MIST: {
    label: "Phun sương",
    kind: "ACTUATOR",
    icon: "🌫",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"],
    unit: ""
  },
  SOLAR: {
    label: "Pin mặt trời",
    kind: "ACTUATOR",
    icon: "☀",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"],
    unit: ""
  },
  WIND: {
    label: "Cảm biến / Nguồn gió",
    kind: "ACTUATOR",
    icon: "🌬",
    allowedPortKinds: ["DO", "PWM"],
    allowedAttrs: ["status"],
    unit: ""
  }
};

export const SCENARIO_11_BOM = [
  {
    deviceType: "DUST_PM25",
    label: "Cảm biến bụi mịn PM2.5",
    qty: 1,
    signal: "AI1"
  },
  {
    deviceType: "CO2_SENSOR",
    label: "Cảm biến khí CO₂",
    qty: 1,
    signal: "AI2"
  },
  {
    deviceType: "TEMP_HUMIDITY",
    label: "Cảm biến Nhiệt độ - Độ ẩm (DHT11 / DHT22)",
    qty: 1,
    signal: "AI3 / ONEWIRE GPIO4"
  },
  {
    deviceType: "BUTTON",
    label: "Nút nhấn kiểm tra / Chuyển trang LCD",
    qty: 1,
    signal: "DI1"
  },
  {
    deviceType: "LCD_1602",
    label: "Màn hình LCD 1602 I2C",
    qty: 1,
    signal: "I2C (0x27)"
  },
  {
    deviceType: "FAN",
    label: "Quạt lọc không khí",
    qty: 1,
    signal: "DO1"
  },
  {
    deviceType: "LED",
    label: "Đèn LED cảnh báo AQI",
    qty: 1,
    signal: "DO2"
  },
  {
    deviceType: "BUZZER",
    label: "Còi báo ô nhiễm",
    qty: 1,
    signal: "DO3"
  }
];

export const SCENARIO_11_DEVICES = SCENARIO_11_BOM;

export const WIRING_SLOTS = [
  { key: "pm25", label: "Cảm biến bụi mịn PM2.5", requiredKind: "AI", options: ["AI1", "AI2", "AI3", "AI4"], defaultPort: "AI1" },
  { key: "co2", label: "Cảm biến khí CO₂", requiredKind: "AI", options: ["AI1", "AI2", "AI3", "AI4"], defaultPort: "AI2" },
  { key: "temp", label: "Cảm biến Nhiệt độ (DHT11/22)", requiredKind: "AI", options: ["AI1", "AI2", "AI3", "AI4", "ONEWIRE:GPIO4"], defaultPort: "AI3" },
  { key: "humidity", label: "Cảm biến Độ ẩm (DHT11/22)", requiredKind: "ONEWIRE", options: ["ONEWIRE:GPIO4", "I2C:0x27"], defaultPort: "ONEWIRE:GPIO4" },
  { key: "button", label: "Nút nhấn chuyển trang LCD", requiredKind: "DI", options: ["DI1", "DI2", "DI3", "DI4"], defaultPort: "DI1" },
  { key: "lcd", label: "Màn hình LCD 1602 I2C", requiredKind: "I2C", options: ["I2C:0x27", "I2C:0x3F"], defaultPort: "I2C:0x27" },
  { key: "fan", label: "Quạt lọc không khí (Relay)", requiredKind: "DO", options: ["DO1", "DO2", "DO3", "DO4", "DO5", "DO6", "DO7", "DO8"], defaultPort: "DO1" },
  { key: "led", label: "Đèn LED cảnh báo AQI", requiredKind: "DO", options: ["DO1", "DO2", "DO3", "DO4", "DO5", "DO6", "DO7", "DO8"], defaultPort: "DO2" },
  { key: "buzzer", label: "Còi chíp báo động ô nhiễm", requiredKind: "DO", options: ["DO1", "DO2", "DO3", "DO4", "DO5", "DO6", "DO7", "DO8"], defaultPort: "DO3" }
];

export const DEFAULT_WIRING = Object.fromEntries(WIRING_SLOTS.map((s) => [s.key, s.defaultPort]));

const EXCLUSIVE_PORT_REGEX = /^(AI|DI|DO|PWM)(\d+)$/;

/**
 * Validates Scenario #11 port wiring configuration for exclusive-channel conflicts
 * and missing required connections while allowing shared buses (I2C, ONEWIRE).
 */
export function validateWiring(wiring = {}) {
  const issues = [];
  const usedExclusive = new Map();

  for (const slot of WIRING_SLOTS) {
    const val = String(wiring[slot.key] ?? "").trim();
    if (!val) {
      issues.push({ level: "error", key: slot.key, msg: `Chưa chọn cổng kết nối cho "${slot.label}".` });
      continue;
    }

    if (EXCLUSIVE_PORT_REGEX.test(val)) {
      if (usedExclusive.has(val)) {
        const prev = usedExclusive.get(val);
        issues.push({
          level: "error",
          key: slot.key,
          msg: `Xung đột cổng ${val}: đang được dùng chung bởi "${prev.label}" và "${slot.label}".`
        });
      } else {
        usedExclusive.set(val, slot);
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues
  };
}

export function clamp(val, min, max) {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function computeAqi(pm25 = 0, co2 = 400) {
  const pmAqi = Math.round(clamp(pm25, 0, 500));
  const c = Math.max(400, co2);
  const co2Aqi =
    c <= 1000
      ? Math.round(((c - 400) / 600) * 100)
      : Math.round(100 + ((c - 1000) / 500) * 50);

  const score = Math.max(pmAqi, co2Aqi);
  let label = "Tốt";
  if (score > 150) label = "Nguy hại";
  else if (score > 100) label = "Kém";
  else if (score > 50) label = "Trung bình";

  return { score, label, pmAqi, co2Aqi };
}

export function aqiBadgeMeta(score = 0) {
  if (score > 150) return { label: "Nguy hại", cls: "aqi-danger", color: "#ef4444" };
  if (score > 100) return { label: "Kém", cls: "aqi-warn", color: "#f97316" };
  if (score > 50) return { label: "Trung bình", cls: "aqi-mod", color: "#eab308" };
  return { label: "Tốt", cls: "aqi-good", color: "#10b981" };
}

function fit16(str) {
  return String(str ?? "").slice(0, 16).padEnd(16, " ");
}

export function formatLcd1602Lines({
  lcdGreeting = "Tram Quan Trac",
  pm25 = 0,
  co2 = 400,
  temp = 25,
  humidity = 60,
  page = 0
} = {}) {
  const aqi = computeAqi(pm25, co2);
  if (page % 2 === 0) {
    return [fit16(lcdGreeting || "Tram Quan Trac"), fit16(`PM:${Math.round(pm25)} CO2:${Math.round(co2)}`)];
  }
  return [fit16(`T:${Number(temp).toFixed(1)}C H:${Math.round(humidity)}%`), fit16(`AQI:${aqi.score} ${aqi.label}`)];
}

export const DEFAULT_STARTER_PYTHON = `# Kịch bản #11: Trạm quan trắc môi trường (KHTN 6-9)
# Đọc PM2.5 (AI1), CO2 (AI2), Nhiệt độ & Độ ẩm (AI3/OneWire), điều khiển DO1..DO3 & LCD 1602 (I2C)
greeting = get_config("lcdGreeting", "Tram Quan Trac")
page = 0

while get_time() < 60:
    pm25 = doc_pm25()
    co2 = doc_co2()
    t = nhiet_do()
    h = do_am()
    if doc_di(1) == 1:
        page = 1 - page

    aqi = tinh_aqi(pm25, co2)
    if pm25 > 100 or co2 > 1000 or t > 32:
        quat(True)           # DO1: Quạt lọc không khí
        den_canh_bao(True)   # DO2: Đèn cảnh báo AQI
    elif pm25 < 80 and co2 < 850 and t < 30:
        quat(False)
        den_canh_bao(False)

    if pm25 > 150 or co2 > 1500:
        coi(True)            # DO3: Còi báo ô nhiễm nguy hại
    else:
        coi(False)

    if page == 0:
        man_hinh(greeting[:16], f"PM:{int(pm25)} CO2:{int(co2)}")
    else:
        man_hinh(f"T:{t:.1f}C H:{int(h)}%", f"AQI:{aqi['label']}")

    print(f"t={get_time():.1f}s PM2.5={pm25:.1f} CO2={co2:.0f} T={t:.1f}C H={h:.0f}% AQI={aqi['score']}")
    cho(0.5)
`;

export const DEFAULT_STARTER_BLOCKS = {
  durationS: 60,
  stepS: 0.5,
  pmWarn: 100,
  co2Warn: 1000,
  tempWarn: 32,
  pmDanger: 150,
  co2Danger: 1500,
  enableFanOnWarn: true,
  enableLedOnWarn: true,
  enableBuzzerOnDanger: true,
  lcdShowGreeting: true
};

/**
 * Generates clean, runnable Scenario #11 Python source from Blockly visual block config.
 */
export function blocksToPython(blockCfg = {}, { lcdGreeting = "Tram Quan Trac", thresholds = {} } = {}) {
  const cfg = { ...DEFAULT_STARTER_BLOCKS, ...blockCfg };
  const pmWarn = Number(thresholds.pmWarn ?? cfg.pmWarn ?? 100);
  const co2Warn = Number(thresholds.co2Warn ?? cfg.co2Warn ?? 1000);
  const tempWarn = Number(thresholds.tempWarn ?? cfg.tempWarn ?? 32);
  const pmDanger = Number(thresholds.pmDanger ?? cfg.pmDanger ?? 150);
  const co2Danger = Number(thresholds.co2Danger ?? cfg.co2Danger ?? 1500);
  const durationS = Number(cfg.durationS ?? 60);
  const stepS = Number(cfg.stepS ?? 0.5);
  const safeGreeting = String(lcdGreeting || "Tram Quan Trac").replace(/"/g, '\\"');

  const warnThenLines = [];
  const warnElseLines = [];
  if (cfg.enableFanOnWarn !== false) {
    warnThenLines.push("        quat(True)");
    warnElseLines.push("        quat(False)");
  }
  if (cfg.enableLedOnWarn !== false) {
    warnThenLines.push("        den_canh_bao(True)");
    warnElseLines.push("        den_canh_bao(False)");
  }
  if (warnThenLines.length === 0) warnThenLines.push("        pass");
  if (warnElseLines.length === 0) warnElseLines.push("        pass");

  const dangerThen = cfg.enableBuzzerOnDanger !== false ? "        coi(True)" : "        pass";
  const dangerElse = "        coi(False)";
  const line1Expr = cfg.lcdShowGreeting !== false ? "greeting[:16]" : `f"T:{t:.1f}C H:{int(h)}%"`;

  const warnStopPm = Math.max(0, pmWarn - 20);
  const warnStopCo2 = Math.max(400, co2Warn - 150);
  const warnStopTemp = Math.max(0, tempWarn - 2);

  return `# Sinh tự động từ Trình soạn thảo Blockly — Kịch bản #11
greeting = get_config("lcdGreeting", "${safeGreeting}")
page = 0

while get_time() < ${durationS}:
    pm25 = doc_pm25()
    co2 = doc_co2()
    t = nhiet_do()
    h = do_am()
    if doc_di(1) == 1:
        page = 1 - page

    aqi = tinh_aqi(pm25, co2)
    if pm25 > ${pmWarn} or co2 > ${co2Warn} or t > ${tempWarn}:
${warnThenLines.join("\n")}
    elif pm25 < ${warnStopPm} and co2 < ${warnStopCo2} and t < ${warnStopTemp}:
${warnElseLines.join("\n")}

    if pm25 > ${pmDanger} or co2 > ${co2Danger}:
${dangerThen}
    else:
${dangerElse}

    if page == 0:
        man_hinh(${line1Expr}, f"PM:{int(pm25)} CO2:{int(co2)}")
    else:
        man_hinh(f"T:{t:.1f}C H:{int(h)}%", f"AQI:{aqi['label']}")

    print(f"t={get_time():.1f}s PM2.5={pm25:.1f} CO2={co2:.0f} T={t:.1f}C H={h:.0f}% AQI={aqi['score']}")
    cho(${stepS})
`;
}
