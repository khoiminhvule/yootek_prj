import "dotenv/config";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { ensurePostgresRunning } from "../src/db/postgresServer.js";

const STARTER_PYTHON = `# Kịch bản #11: Trạm quan trắc môi trường (KHTN 6-9)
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
    else:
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

const STARTER_BLOCKS = {
  blocks: [
    {
      type: "loop_forever_duration",
      durationS: 60,
      stepS: 0.5,
      body: [
        { type: "read_env_sensors", channels: { pm25: "AI1", co2: "AI2", dht: "AI3" } },
        {
          type: "if_threshold",
          condition: "pm25 > 100 || co2 > 1000 || temp > 32",
          then: [
            { type: "write_do", port: 1, value: true },
            { type: "write_do", port: 2, value: true }
          ],
          else: [
            { type: "write_do", port: 1, value: false },
            { type: "write_do", port: 2, value: false }
          ]
        },
        {
          type: "if_threshold",
          condition: "pm25 > 150 || co2 > 1500",
          then: [{ type: "write_do", port: 3, value: true }],
          else: [{ type: "write_do", port: 3, value: false }]
        },
        { type: "lcd_print_metrics", addr: "0x27" }
      ]
    }
  ]
};

/**
 * Idempotent seed for Scenario #11 (Trạm quan trắc môi trường).
 * Safe to invoke repeatedly without wiping existing user changes.
 */
export async function seedDatabase(prisma) {
  const bom = [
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

  const blueprint = {
    gateways: [
      {
        name: "Bộ điều khiển Trạm quan trắc",
        boardModel: "WAVESHARE_S3_8DI_8RO",
        devices: [
          {
            slug: "env-dust-pm25",
            name: "Cảm biến bụi mịn PM2.5",
            deviceType: "DUST_PM25",
            kind: "SENSOR",
            ports: [{ attrKey: "value", portKind: "AI", portIndex: 1, mode: "analog_12bit" }]
          },
          {
            slug: "env-co2",
            name: "Cảm biến khí CO₂",
            deviceType: "CO2_SENSOR",
            kind: "SENSOR",
            ports: [{ attrKey: "value", portKind: "AI", portIndex: 2, mode: "analog_12bit" }]
          },
          {
            slug: "env-dht11",
            name: "Cảm biến Nhiệt độ - Độ ẩm",
            deviceType: "TEMP_HUMIDITY",
            kind: "SENSOR",
            ports: [
              { attrKey: "temp", portKind: "AI", portIndex: 3, mode: "analog_12bit" },
              { attrKey: "humidity", portKind: "ONEWIRE", portIndex: 0, busAddress: "GPIO4", mode: "onewire_dht" }
            ]
          },
          {
            slug: "env-btn-lcd",
            name: "Nút nhấn kiểm tra LCD",
            deviceType: "BUTTON",
            kind: "SENSOR",
            ports: [{ attrKey: "status", portKind: "DI", portIndex: 1, mode: "input_pullup" }]
          },
          {
            slug: "env-lcd-1602",
            name: "Màn hình LCD 1602 I2C",
            deviceType: "LCD_1602",
            kind: "ACTUATOR",
            ports: [{ attrKey: "display", portKind: "I2C", portIndex: 0, busAddress: "0x27", mode: "i2c_lcd" }]
          },
          {
            slug: "env-fan-purifier",
            name: "Quạt lọc không khí",
            deviceType: "FAN",
            kind: "ACTUATOR",
            ports: [{ attrKey: "status", portKind: "DO", portIndex: 1, mode: "relay_active_low" }]
          },
          {
            slug: "env-led-aqi",
            name: "Đèn cảnh báo AQI",
            deviceType: "LED",
            kind: "ACTUATOR",
            ports: [{ attrKey: "status", portKind: "DO", portIndex: 2, mode: "relay_active_low" }]
          },
          {
            slug: "env-buzzer-alarm",
            name: "Còi báo ô nhiễm",
            deviceType: "BUZZER",
            kind: "ACTUATOR",
            ports: [{ attrKey: "status", portKind: "DO", portIndex: 3, mode: "relay_active_low" }]
          }
        ]
      }
    ]
  };

  // 1. DioramaTemplate (Scenario #11)
  const template = await prisma.dioramaTemplate.upsert({
    where: { slug: "c2-tram-quan-trac-moi-truong" },
    update: {
      name: "Trạm quan trắc môi trường",
      level: "SECONDARY",
      subject: "KHTN 6–9; Giáo dục địa phương",
      boardMode: "ESP32_8DI8DO",
      proceduralKey: "weather_station",
      estimatedCostVnd: 0,
      bom,
      blueprint,
      notes: "Kịch bản #11 (THCS): Danh sách thiết bị Trạm quan trắc môi trường — hỗ trợ dựng sa bàn trống tự động để học sinh tự đấu nối."
    },
    create: {
      slug: "c2-tram-quan-trac-moi-truong",
      name: "Trạm quan trắc môi trường",
      level: "SECONDARY",
      subject: "KHTN 6–9; Giáo dục địa phương",
      boardMode: "ESP32_8DI8DO",
      proceduralKey: "weather_station",
      estimatedCostVnd: 0,
      bom,
      blueprint,
      notes: "Kịch bản #11 (THCS): Danh sách thiết bị Trạm quan trắc môi trường — hỗ trợ dựng sa bàn trống tự động để học sinh tự đấu nối."
    }
  });

  // 2. AutomationScenario (Scenario #11)
  const rules = {
    version: 1,
    rules: [
      {
        id: "air-purifier-on",
        priority: 10,
        when: {
          op: "OR",
          any: [
            { sensor: "DUST_PM25", attr: "value", cmp: ">", value: 100, hysteresis: 15 },
            { sensor: "CO2_SENSOR", attr: "value", cmp: ">", value: 1000, hysteresis: 100 },
            { sensor: "TEMP_HUMIDITY", attr: "temp", cmp: ">", value: 32, hysteresis: 2 }
          ]
        },
        then: [{ actuator: "FAN", attr: "status", set: true }],
        else: [{ actuator: "FAN", attr: "status", set: false }],
        debounceMs: 300
      },
      {
        id: "aqi-led-warn",
        priority: 10,
        when: {
          op: "OR",
          any: [
            { sensor: "DUST_PM25", attr: "value", cmp: ">", value: 100, hysteresis: 15 },
            { sensor: "CO2_SENSOR", attr: "value", cmp: ">", value: 1000, hysteresis: 100 }
          ]
        },
        then: [{ actuator: "LED", attr: "status", set: true }],
        else: [{ actuator: "LED", attr: "status", set: false }],
        debounceMs: 300
      },
      {
        id: "pollution-alarm-buzzer",
        priority: 20,
        when: {
          op: "OR",
          any: [
            { sensor: "DUST_PM25", attr: "value", cmp: ">", value: 150, hysteresis: 15 },
            { sensor: "CO2_SENSOR", attr: "value", cmp: ">", value: 1500, hysteresis: 100 }
          ]
        },
        then: [{ actuator: "BUZZER", attr: "status", set: true }],
        else: [{ actuator: "BUZZER", attr: "status", set: false }],
        debounceMs: 300
      }
    ]
  };

  const stimuli = [
    { id: "pm25", label: "Bụi mịn PM2.5 (µg/m³)", deviceType: "DUST_PM25", kind: "slider", min: 0, max: 500, unit: "µg/m³", defaultValue: 35 },
    { id: "co2", label: "Nồng độ CO₂ (ppm)", deviceType: "CO2_SENSOR", kind: "slider", min: 400, max: 5000, unit: "ppm", defaultValue: 520 },
    { id: "temp", label: "Nhiệt độ (°C)", deviceType: "TEMP_HUMIDITY", kind: "slider", min: 0, max: 50, unit: "°C", defaultValue: 28 },
    { id: "humidity", label: "Độ ẩm (%RH)", deviceType: "TEMP_HUMIDITY", kind: "slider", min: 20, max: 100, unit: "%RH", defaultValue: 64 },
    { id: "button-page", label: "Nhấn nút chuyển trang LCD (DI1)", deviceType: "BUTTON", kind: "pulse" }
  ];

  const objectives = [
    {
      id: "o1",
      description: "Đọc đúng giá trị PM2.5, CO₂, Nhiệt độ/Độ ẩm và cập nhật lên màn hình LCD 1602 (I2C 0x27)",
      check: { type: "lcd_updated", minUpdates: 1 }
    },
    {
      id: "o2",
      description: "Bật Quạt lọc khí (DO1) và Đèn cảnh báo AQI (DO2) khi PM2.5 > 100 µg/m³ hoặc CO₂ > 1000 ppm",
      check: { given: { "DUST_PM25.value": 125, "CO2_SENSOR.value": 600, "TEMP_HUMIDITY.temp": 28 }, expect: { "FAN.status": true, "LED.status": true, "BUZZER.status": false } }
    },
    {
      id: "o3",
      description: "Kích hoạt Còi báo ô nhiễm nguy hại (DO3) khi PM2.5 > 150 µg/m³ hoặc CO₂ > 1500 ppm",
      check: { given: { "DUST_PM25.value": 185, "CO2_SENSOR.value": 1650, "TEMP_HUMIDITY.temp": 30 }, expect: { "FAN.status": true, "LED.status": true, "BUZZER.status": true } }
    },
    {
      id: "o4",
      description: "Tắt Quạt, Đèn và Còi an toàn khi không khí trở lại ngưỡng sạch (PM2.5 < 85, CO₂ < 900, T < 30°C)",
      check: { given: { "DUST_PM25.value": 45, "CO2_SENSOR.value": 550, "TEMP_HUMIDITY.temp": 27 }, expect: { "FAN.status": false, "LED.status": false, "BUZZER.status": false } }
    }
  ];

  const scenario = await prisma.automationScenario.upsert({
    where: { slug: "c2-tram-quan-trac-moi-truong" },
    update: {
      templateId: template.id,
      title: "Trạm quan trắc môi trường — Cảnh báo bụi mịn PM2.5 & CO₂",
      learningStory: "Cảm biến bụi mịn, CO₂, nhiệt độ, độ ẩm; hiển thị thông số và chuỗi CONFIG lên LCD 1602, ghi dữ liệu đồ thị và tự động bật quạt lọc khí, đèn và còi cảnh báo theo mức độ ô nhiễm.",
      tasks: "ESP32 + Board DI, DO: Đấu nối đúng chân AI1 (PM2.5), AI2 (CO₂), AI3/OneWire (DHT11), DI1 (Nút nhấn), I2C 0x27 (LCD 1602), DO1..DO3 (Quạt, Đèn, Còi) và lập trình kiểm soát AQI.",
      durationS: 60,
      rules,
      stimuli,
      objectives,
      starterPython: STARTER_PYTHON,
      starterBlocks: STARTER_BLOCKS
    },
    create: {
      slug: "c2-tram-quan-trac-moi-truong",
      templateId: template.id,
      title: "Trạm quan trắc môi trường — Cảnh báo bụi mịn PM2.5 & CO₂",
      learningStory: "Cảm biến bụi mịn, CO₂, nhiệt độ, độ ẩm; hiển thị thông số và chuỗi CONFIG lên LCD 1602, ghi dữ liệu đồ thị và tự động bật quạt lọc khí, đèn và còi cảnh báo theo mức độ ô nhiễm.",
      tasks: "ESP32 + Board DI, DO: Đấu nối đúng chân AI1 (PM2.5), AI2 (CO₂), AI3/OneWire (DHT11), DI1 (Nút nhấn), I2C 0x27 (LCD 1602), DO1..DO3 (Quạt, Đèn, Còi) và lập trình kiểm soát AQI.",
      durationS: 60,
      rules,
      stimuli,
      objectives,
      starterPython: STARTER_PYTHON,
      starterBlocks: STARTER_BLOCKS
    }
  });

  // 3. Active Demo Diorama (idempotently migrate legacy greeting without wiping custom changes)
  const existingDiorama = await prisma.diorama.findUnique({
    where: { slug: "tram-quan-trac-thcs-demo" }
  });
  const diorama = await prisma.diorama.upsert({
    where: { slug: "tram-quan-trac-thcs-demo" },
    update: {
      templateId: template.id,
      scenarioId: scenario.id,
      proceduralKey: "weather_station",
      ...(existingDiorama?.lcdGreeting === "YooLab KHTN 6-9" ? { lcdGreeting: "Tram Quan Trac" } : {})
    },
    create: {
      slug: "tram-quan-trac-thcs-demo",
      name: "Trạm quan trắc môi trường THCS",
      description: "Sa bàn thực hành KHTN 6–9 theo dõi bụi mịn PM2.5, khí CO₂, nhiệt độ, độ ẩm qua ESP32 + 8DI/8DO/4AI.",
      sceneType: "procedural",
      proceduralKey: "weather_station",
      templateId: template.id,
      scenarioId: scenario.id,
      lcdGreeting: "Tram Quan Trac"
    }
  });

  // 4. Virtual ESP32 Gateway
  const gatewayConfig = {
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

  // Migrate legacy MAC address if present on an existing local database
  const [legacyGateway, currentGateway] = await Promise.all([
    prisma.gateway.findUnique({ where: { macAddress: "YOOSTEM-ENV-01" } }),
    prisma.gateway.findUnique({ where: { macAddress: "STEM-ENV-01" } })
  ]);
  if (legacyGateway && !currentGateway) {
    await prisma.gateway.update({
      where: { id: legacyGateway.id },
      data: { macAddress: "STEM-ENV-01", ipAddress: null }
    });
  }

  const gateway = await prisma.gateway.upsert({
    where: { macAddress: "STEM-ENV-01" },
    update: {
      dioramaId: diorama.id,
      isVirtual: true,
      boardModel: "WAVESHARE_S3_8DI_8RO",
      firmware: "1.2.0",
      ipAddress: null,
      config: gatewayConfig
    },
    create: {
      name: "Bộ điều khiển Trạm quan trắc",
      macAddress: "STEM-ENV-01",
      boardModel: "WAVESHARE_S3_8DI_8RO",
      isVirtual: true,
      config: gatewayConfig,
      configScannedAt: new Date(),
      online: true,
      lastSeenAt: new Date(),
      firmware: "1.2.0",
      ipAddress: null,
      dioramaId: diorama.id
    }
  });

  // 5. Seed the 8 Scenario #11 Devices & 9 PortAssignments
  const deviceDefs = [
    {
      slug: "env-dust-pm25",
      name: "Cảm biến bụi mịn PM2.5",
      description: "Đo nồng độ bụi mịn PM2.5 ngoài trời (0–500 µg/m³) qua kênh Analog AI1.",
      deviceType: "DUST_PM25",
      kind: "SENSOR",
      attributes: { value: 38.5, volts: 0.25, unit: "µg/m³", aqiLevel: "Tốt" },
      attributeMapping: { value: "AI1" },
      ports: [{ attrKey: "value", portKind: "AI", portIndex: 1, busAddress: null, mode: "analog_12bit", acked: true }]
    },
    {
      slug: "env-co2",
      name: "Cảm biến khí CO₂",
      description: "Đo nồng độ khí CO₂ (400–5000 ppm) qua kênh Analog AI2.",
      deviceType: "CO2_SENSOR",
      kind: "SENSOR",
      attributes: { value: 520, volts: 0.09, unit: "ppm" },
      attributeMapping: { value: "AI2" },
      ports: [{ attrKey: "value", portKind: "AI", portIndex: 2, busAddress: null, mode: "analog_12bit", acked: true }]
    },
    {
      slug: "env-dht11",
      name: "Cảm biến Nhiệt độ - Độ ẩm",
      description: "Giám sát nhiệt độ (°C) và độ ẩm không khí (%RH).",
      deviceType: "TEMP_HUMIDITY",
      kind: "SENSOR",
      attributes: { temp: 27.8, humidity: 64.0, volts: 1.83, unitTemp: "°C", unitHum: "%RH" },
      attributeMapping: { temp: "AI3", humidity: "ONEWIRE:GPIO4" },
      ports: [
        { attrKey: "temp", portKind: "AI", portIndex: 3, busAddress: null, mode: "analog_12bit", acked: true },
        { attrKey: "humidity", portKind: "ONEWIRE", portIndex: 0, busAddress: "GPIO4", mode: "onewire_dht", acked: true }
      ]
    },
    {
      slug: "env-btn-lcd",
      name: "Nút nhấn kiểm tra LCD",
      description: "Nút nhấn chuyển trang hiển thị LCD / kiểm tra cảnh báo trên chân DI1.",
      deviceType: "BUTTON",
      kind: "SENSOR",
      attributes: { status: false },
      attributeMapping: { status: "DI1" },
      ports: [{ attrKey: "status", portKind: "DI", portIndex: 1, busAddress: null, mode: "input_pullup", acked: true }]
    },
    {
      slug: "env-lcd-1602",
      name: "Màn hình LCD 1602 I2C",
      description: "Hiển thị lời chào và giá trị PM2.5, CO₂, Nhiệt độ, Độ ẩm qua I2C (0x27).",
      deviceType: "LCD_1602",
      kind: "ACTUATOR",
      attributes: { status: true, line1: "Tram Quan Trac  ", line2: "PM:38.5 CO2:520 " },
      attributeMapping: { display: "I2C:0x27" },
      ports: [{ attrKey: "display", portKind: "I2C", portIndex: 0, busAddress: "0x27", mode: "i2c_lcd", acked: true }]
    },
    {
      slug: "env-fan-purifier",
      name: "Quạt lọc không khí",
      description: "Quạt hút lọc bụi & thông gió trạm quan trắc trên kênh Relay DO1.",
      deviceType: "FAN",
      kind: "ACTUATOR",
      attributes: { status: false },
      attributeMapping: { status: "DO1" },
      ports: [{ attrKey: "status", portKind: "DO", portIndex: 1, busAddress: null, mode: "relay_active_low", acked: true }]
    },
    {
      slug: "env-led-aqi",
      name: "Đèn cảnh báo AQI",
      description: "Đèn LED báo hiệu chất lượng không khí kém/xấu trên kênh Relay DO2.",
      deviceType: "LED",
      kind: "ACTUATOR",
      attributes: { status: false },
      attributeMapping: { status: "DO2" },
      ports: [{ attrKey: "status", portKind: "DO", portIndex: 2, busAddress: null, mode: "relay_active_low", acked: true }]
    },
    {
      slug: "env-buzzer-alarm",
      name: "Còi báo ô nhiễm",
      description: "Còi chíp cảnh báo mức ô nhiễm nguy hại trên kênh Relay DO3.",
      deviceType: "BUZZER",
      kind: "ACTUATOR",
      attributes: { status: false },
      attributeMapping: { status: "DO3" },
      ports: [{ attrKey: "status", portKind: "DO", portIndex: 3, busAddress: null, mode: "relay_active_low", acked: true }]
    }
  ];

  const deviceBySlug = new Map();
  for (const def of deviceDefs) {
    const existingDevice = await prisma.device.findUnique({ where: { slug: def.slug } });
    const migratedAttrs =
      def.slug === "env-lcd-1602" &&
      typeof existingDevice?.attributes?.line1 === "string" &&
      existingDevice.attributes.line1.includes("YooLab")
        ? { ...existingDevice.attributes, line1: "Tram Quan Trac  " }
        : undefined;

    const dev = await prisma.device.upsert({
      where: { slug: def.slug },
      update: {
        name: def.name,
        description: def.description,
        deviceType: def.deviceType,
        kind: def.kind,
        gatewayId: gateway.id,
        ...(migratedAttrs ? { attributes: migratedAttrs } : {})
      },
      create: {
        slug: def.slug,
        name: def.name,
        description: def.description,
        deviceType: def.deviceType,
        kind: def.kind,
        gatewayId: gateway.id,
        attributes: def.attributes,
        attributeMapping: def.attributeMapping,
        lastActive: new Date()
      }
    });
    deviceBySlug.set(def.slug, dev);

    for (const p of def.ports) {
      await prisma.portAssignment.upsert({
        where: {
          deviceId_attrKey: { deviceId: dev.id, attrKey: p.attrKey }
        },
        update: {
          gatewayId: gateway.id,
          portKind: p.portKind,
          portIndex: p.portIndex,
          busAddress: p.busAddress,
          mode: p.mode,
          acked: p.acked
        },
        create: {
          gatewayId: gateway.id,
          deviceId: dev.id,
          attrKey: p.attrKey,
          portKind: p.portKind,
          portIndex: p.portIndex,
          busAddress: p.busAddress,
          mode: p.mode,
          acked: p.acked
        }
      });
    }
  }

  // 6. 3D Object & Animation Bindings
  const objectBindings = [
    ["Station_DustSensor", "env-dust-pm25"],
    ["Station_CO2Sensor", "env-co2"],
    ["Station_DHT11", "env-dht11"],
    ["Station_Button", "env-btn-lcd"],
    ["Station_LCD1602", "env-lcd-1602"],
    ["Station_PurifierFan", "env-fan-purifier"],
    ["Station_AlertLED", "env-led-aqi"],
    ["Station_Buzzer", "env-buzzer-alarm"]
  ];

  for (const [objectName, devSlug] of objectBindings) {
    const dev = deviceBySlug.get(devSlug);
    await prisma.dioramaObjectBinding.upsert({
      where: { dioramaId_objectName: { dioramaId: diorama.id, objectName } },
      update: { deviceId: dev.id },
      create: { dioramaId: diorama.id, objectName, deviceId: dev.id }
    });
  }

  const animationBindings = [
    ["Fan_Spin", "env-fan-purifier", "WHILE_ON"],
    ["AlertLED_Glow", "env-led-aqi", "WHILE_ON"],
    ["Buzzer_Ring", "env-buzzer-alarm", "WHILE_ON"],
    ["LCD_Update", "env-lcd-1602", "WHILE_ON"]
  ];

  for (const [clipName, devSlug, trigger] of animationBindings) {
    const dev = deviceBySlug.get(devSlug);
    await prisma.dioramaAnimationBinding.upsert({
      where: { dioramaId_clipName: { dioramaId: diorama.id, clipName } },
      update: { deviceId: dev.id, trigger },
      create: { dioramaId: diorama.id, clipName, deviceId: dev.id, trigger }
    });
  }

  // 7. 5 STEM Learning Topics & Object-Topic Links (THCS student-friendly)
  const topics = [
    {
      slug: "topic-pm25",
      title: "Cảm biến bụi mịn PM2.5",
      summary: "Giúp đo lượng hạt bụi siêu nhỏ bay lơ lửng trong không khí mà mắt thường khó nhìn thấy.",
      structure: "Trên cảm biến có khe nhỏ để không khí đi qua và đèn báo nguồn.\nTrên sa bàn, thiết bị này nối vào cổng AI1.",
      principle: "Giống như khi ánh nắng chiếu xiên qua phòng tối ta thấy rõ hạt bụi bay, cảm biến chiếu tia sáng nhỏ qua khe hở để đếm xem không khí có nhiều bụi hay không và gửi con số từ 0 đến 500 µg/m³ về trạm. Khi vượt 100, trạm sẽ bật quạt lọc bụi giúp không khí sạch hơn.",
      deviceType: "DUST_PM25",
      objectName: "Station_DustSensor",
      components: [
        { name: "Khe lấy không khí", description: "Nơi không khí bên ngoài đi vào để cảm biến kiểm tra độ sạch hay bụi.", sortOrder: 1 },
        { name: "Đầu nối tín hiệu AI1", description: "Gửi chỉ số bụi mịn về bộ điều khiển trung tâm.", sortOrder: 2 }
      ]
    },
    {
      slug: "topic-co2",
      title: "Cảm biến khí CO₂",
      summary: "Kiểm tra xem không khí trong phòng hay ngoài trời có bị ngột ngạt, nhiều khí cacbonic (CO₂) hay không.",
      structure: "Gồm đầu thu khí có lưới bảo vệ chống bụi ở mặt trên và giắc cắm tín hiệu.\nTrên sa bàn, cảm biến nối vào cổng AI2.",
      principle: "Khi có nhiều người thở trong phòng kín hoặc có khói xe, lượng khí CO₂ sẽ tăng cao (trên 1000 ppm gây mệt mỏi, buồn ngủ). Cảm biến giúp phát hiện sớm tình trạng bí khí để trạm bật quạt thông gió và đèn nhắc mở cửa.",
      deviceType: "CO2_SENSOR",
      objectName: "Station_CO2Sensor",
      components: [
        { name: "Lưới thu khí mặt trên", description: "Cho luồng khí đi qua nhẹ nhàng đồng thời chắn bụi lớn và côn trùng.", sortOrder: 1 }
      ]
    },
    {
      slug: "topic-dht11",
      title: "Cảm biến Nhiệt độ – Độ ẩm",
      summary: "Đo xem thời tiết đang nóng hay mát (°C) và không khí đang khô hay ẩm (%RH).",
      structure: "Vỏ nhựa nhỏ màu xanh/trắng có nhiều ô thoáng để cảm nhận không khí.\nTrên sa bàn, nhiệt độ nối cổng AI3 và độ ẩm nối cổng ONEWIRE GPIO4.",
      principle: "Giống như một nhiệt kế và ẩm kế điện tử thu nhỏ, cảm biến liên tục cập nhật nhiệt độ và độ ẩm xung quanh để hiển thị lên màn hình, giúp trạm bật quạt làm mát khi trời quá nóng (trên 32°C).",
      deviceType: "TEMP_HUMIDITY",
      objectName: "Station_DHT11",
      components: [
        { name: "Vỏ lưới thoáng khí", description: "Giúp không khí chạm trực tiếp vào đầu đo mà vẫn bảo vệ cảm biến.", sortOrder: 1 }
      ]
    },
    {
      slug: "topic-lcd1602",
      title: "Màn hình LCD 1602",
      summary: "Hiển thị lời chào và các chỉ số môi trường (PM2.5, CO₂, Nhiệt độ, Độ ẩm) thành 2 dòng chữ dễ đọc.",
      structure: "Gồm màn hình xanh chữ sáng hiển thị tối đa 16 ký tự mỗi dòng và cụm 4 chân cắm gọn gàng phía sau.\nTrên sa bàn, màn hình nối vào cổng I2C (0x27).",
      principle: "Đóng vai trò như bảng thông báo mini của trạm quan trắc: học sinh có thể tự đổi dòng chữ lời chào trên web và nhấn nút DI1 để chuyển qua lại giữa trang bụi/CO₂ và trang nhiệt độ/độ ẩm.",
      deviceType: "LCD_1602",
      objectName: "Station_LCD1602",
      components: [
        { name: "Màn hình 2 dòng × 16 ký tự", description: "Hiển thị rõ chỉ số môi trường và mức đánh giá chất lượng không khí (AQI).", sortOrder: 1 }
      ]
    },
    {
      slug: "topic-esp32-8di8do",
      title: "Bộ điều khiển trung tâm ESP32",
      summary: "Là \"bộ não\" tiếp nhận số liệu từ mọi cảm biến rồi tự động bật/tắt quạt, đèn và còi báo.",
      structure: "Gồm chip xử lý Wi-Fi ở giữa cùng các hàng cổng cắm được đánh dấu rõ: AI (đọc cảm biến), DI (nút nhấn) và DO (bật tắt quạt, đèn, còi).\nKết nối toàn bộ trạm qua mã thiết bị STEM-ENV-01.",
      principle: "Bộ điều khiển đọc liên tục kết quả từ các cảm biến, gửi lên màn hình theo dõi trực tiếp và thực hiện đúng luật em đã lập trình: không khí kém thì bật quạt & đèn DO1/DO2, nguy hại thì hú còi DO3.",
      deviceType: null,
      objectName: "Station_PurifierFan",
      components: [
        { name: "Nhóm cổng cảm biến (AI & DI)", description: "Nhận số liệu bụi mịn, CO₂, nhiệt độ, độ ẩm và tín hiệu từ nút nhấn.", sortOrder: 1 },
        { name: "Nhóm cổng điều khiển (DO1–DO8)", description: "Đóng ngắt an toàn quạt lọc khí (DO1), đèn cảnh báo (DO2) và còi báo động (DO3).", sortOrder: 2 }
      ]
    }
  ];

  for (const t of topics) {
    const topic = await prisma.learningTopic.upsert({
      where: { slug: t.slug },
      update: {
        title: t.title,
        summary: t.summary,
        structure: t.structure,
        principle: t.principle,
        deviceType: t.deviceType
      },
      create: {
        slug: t.slug,
        title: t.title,
        summary: t.summary,
        structure: t.structure,
        principle: t.principle,
        deviceType: t.deviceType
      }
    });

    await prisma.learningTopicComponent.deleteMany({
      where: { topicId: topic.id }
    });
    for (const comp of t.components) {
      await prisma.learningTopicComponent.create({
        data: {
          topicId: topic.id,
          name: comp.name,
          description: comp.description,
          sortOrder: comp.sortOrder
        }
      });
    }

    if (t.objectName) {
      await prisma.dioramaObjectTopic.upsert({
        where: { dioramaId_objectName: { dioramaId: diorama.id, objectName: t.objectName } },
        update: { topicId: topic.id },
        create: { dioramaId: diorama.id, objectName: t.objectName, topicId: topic.id }
      });
    }
  }

  return { template, scenario, diorama, gateway, deviceCount: deviceBySlug.size };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  let prisma;
  ensurePostgresRunning()
    .then(async () => {
      prisma = new PrismaClient();
      await prisma.$connect();
      const summary = await seedDatabase(prisma);
      console.log("[seed] Completed Scenario #11 seed:", {
        template: summary.template.slug,
        scenario: summary.scenario.slug,
        diorama: summary.diorama.name,
        gateway: summary.gateway.macAddress,
        deviceCount: summary.deviceCount
      });
    })
    .catch((err) => {
      console.error("[seed] Failed:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma?.$disconnect();
    });
}
