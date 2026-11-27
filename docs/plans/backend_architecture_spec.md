# Backend Architecture Specification — Scenario #11 (`Trạm quan trắc môi trường`)
**Unified Backend for `/dioramas` (Diorama & Device Web) and `/simulation` (3D Simulation Web)**

> [!NOTE]
> **Architecture Overview:** Implemented as a unified Express + Prisma + PostgreSQL + Embedded Aedes MQTT + Vite/Three.js platform under [`implementation_plan.md`](./implementation_plan.md).

**Locked-In Scope & Architecture Decisions:**
1. **Single Scenario Scope**: **Scenario #11 (`c2-tram-quan-trac-moi-truong` — Trạm quan trắc môi trường)**, THCS *KHTN 6–9; Giáo dục địa phương*.
2. **Unified Two-Web Project**: One Express/Prisma/MQTT server powering both `/dioramas` and `/simulation`.
3. **Persistence**: Local PostgreSQL (configured via `.env`, cluster data persisted in `server/data/pgdata/`) + Prisma ORM (`>= 6.5.0`, native `enum` and `Json` support).
4. **IoT Bridge**: Embedded Aedes MQTT Broker (`tcp://0.0.0.0:1883`) + built-in **Virtual ESP32 Gateway** (`STEM-ENV-01`) + **Server-Sent Events (`GET /api/devices/events`)**.

> [!NOTE]
> **REST JSON API + SSE:** The backend exposes clean **REST JSON endpoints + SSE `/api/devices/events`** so both `/dioramas`, `/simulation`, automated `supertest` suites, and ESP32 gateways communicate cleanly while preserving state transitions (`"Đang gửi..."` → `"Chờ thiết bị..."` 8 s wait; `"Cấu hình port"` 30 s gateway ACK wait).

---

## 0. Conventions & Runtime Rules

| Aspect | Specification |
| :--- | :--- |
| **Primary Keys** | 25-char CUID (`@id @default(cuid())`). |
| **Timestamps** | UTC ISO-8601 in REST & SSE JSON; Prisma `DateTime` in PostgreSQL; optional `ts` epoch ms in MQTT telemetry. |
| **Validation** | Strict Zod schemas at every REST boundary and inbound MQTT topic; invalid MQTT frames are dropped and written to `EventLog`. |
| **Persistent Storage** | PostgreSQL cluster stored at `server/data/pgdata/`; uploaded `.glb` and image files stored at `server/uploads/`. Seeding MUST be idempotent (`upsert`), per `.agents/rules/rule.md`. |
| **Language** | API identifiers in English (`deviceType`, `macAddress`, `attributes`); UI labels and STEM content in Vietnamese. |

---

## 1. Detailed Prisma Schema Definitions

### 1.1 Datasource & Generator

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

### 1.2 Enums (Focused on Scenario #11)

```prisma
/// Covers every sensor, display, and actuator in Scenario #11 (Trạm quan trắc môi trường)
enum DeviceType {
  // --- Scenario #11 Sensors ---
  DUST_PM25      // Cảm biến bụi mịn PM2.5 (AI1, 0–500 µg/m³)
  CO2_SENSOR     // Cảm biến khí CO₂ (AI2, 400–5000 ppm)
  TEMP_HUMIDITY  // Cảm biến Nhiệt độ & Độ ẩm DHT11/22 (AI3 / ONEWIRE)
  BUTTON         // Nút nhấn kiểm tra / Chuyển trang LCD (DI1, 0 | 1)

  // --- Scenario #11 Display & Actuators ---
  LCD_1602       // Màn hình LCD 1602 I2C 0x27 (Bus I2C)
  FAN            // Quạt lọc khí / thông gió (DO1, attributes: status, maxSpeed)
  LED            // Đèn LED cảnh báo AQI (DO2, attributes: status)
  BUZZER         // Còi chíp báo động 5V (DO3, attributes: status)
  LIGHT          // Đèn chiếu sáng điều chỉnh độ sáng (status, brightness)
  SCREEN         // Màn hình hiển thị mở rộng
  PUMP           // Bơm nước
  MIST           // Phun sương
  SOLAR          // Pin mặt trời
  WIND           // Cảm biến / nguồn gió
}

enum DeviceKind {
  SENSOR
  ACTUATOR
}

enum PortKind {
  DI
  DO
  AI
  PWM
  I2C
  SPI
  ONEWIRE
}

enum BoardMode {
  ESP32_8DI8DO    // ESP32 + Board mở rộng 8DI/8DO/4AI
}

enum AnimationTrigger {
  WHILE_ON
  ON_TURN_ON
  ON_TURN_OFF
}

enum SchoolLevel {
  PRIMARY
  SECONDARY       // THCS (Cấp 2) — Scenario #11
  HIGH
}

enum ScenarioRunSource {
  SIMULATION      // Web Worker (simWorker.js in /simulation)
  LIVE            // Live MQTT / Virtual ESP32 (/dioramas or Live mode)
}

enum CommandStatus {
  PENDING
  ACKED
  TIMEOUT
  FAILED
}
```

### 1.3 Core Models

```prisma
model Diorama {
  id            String   @id @default(cuid())
  slug          String?  @unique
  name          String
  description   String?
  sceneType     String   @default("procedural") // "procedural" | "glb"
  proceduralKey String?  @default("weather_station")
  modelUrl      String?                         // Path/URL to uploaded .glb when sceneType = "glb"
  templateId    String?
  scenarioId    String?
  lcdGreeting   String   @default("Tram Quan Trac") // Custom greeting string from CONFIG
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  template          DioramaTemplate?          @relation(fields: [templateId], references: [id], onDelete: SetNull)
  scenario          AutomationScenario?       @relation(fields: [scenarioId], references: [id], onDelete: SetNull)
  gateways          Gateway[]
  objectBindings    DioramaObjectBinding[]
  animationBindings DioramaAnimationBinding[]
  objectTopics      DioramaObjectTopic[]
  scenarioRuns      ScenarioRun[]

  @@index([templateId])
  @@index([scenarioId])
}

model Gateway {
  id              String    @id @default(cuid())
  name            String
  macAddress      String    @unique                // e.g. "STEM-ENV-01" (MQTT topic key)
  boardModel      String    @default("WAVESHARE_S3_8DI_8RO") // "ESP32_DEVKIT_V1" | "WAVESHARE_S3_8DI_8RO"
  isVirtual       Boolean   @default(true)         // true -> controlled by built-in VirtualGateway MQTT client
  config          Json?                            // Scanned hardware port labels from up/config
  configScannedAt DateTime?
  online          Boolean   @default(false)
  lastSeenAt      DateTime?
  firmware        String?
  ipAddress       String?
  dioramaId       String?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  diorama  Diorama?         @relation(fields: [dioramaId], references: [id], onDelete: SetNull)
  devices  Device[]
  ports    PortAssignment[]
  commands CommandLog[]

  @@index([dioramaId])
}

model Device {
  id               String     @id @default(cuid())
  slug             String?    @unique
  name             String
  description      String?
  deviceType       DeviceType
  kind             DeviceKind
  ipAddress        String?
  gatewayId        String?
  /// Live reported state:
  /// - DUST_PM25:     { "value": 38.5, "volts": 0.25, "unit": "µg/m³", "aqiLevel": "Tốt" }
  /// - CO2_SENSOR:    { "value": 520,  "volts": 0.09, "unit": "ppm" }
  /// - TEMP_HUMIDITY: { "temp": 27.8, "humidity": 64.0, "volts": 1.83, "unitTemp": "°C", "unitHum": "%RH" }
  /// - BUTTON:        { "status": false }
  /// - LCD_1602:      { "status": true, "line1": "Tram Quan Trac", "line2": "PM25:38 CO2:520" }
  /// - FAN/LED/BUZZER:{ "status": false }
  attributes       Json       @default("{}")
  /// Denormalized cache of PortAssignment:
  /// e.g. { "value": "AI1" } | { "temp": "AI3", "humidity": "ONEWIRE" } | { "status": "DO1" } | { "display": "I2C:0x27" }
  attributeMapping Json       @default("{}")
  lastActive       DateTime?
  createdAt        DateTime   @default(now())
  updatedAt        DateTime   @updatedAt

  gateway           Gateway?                  @relation(fields: [gatewayId], references: [id], onDelete: Restrict)
  ports             PortAssignment[]
  objectBindings    DioramaObjectBinding[]
  animationBindings DioramaAnimationBinding[]
  commands          CommandLog[]
  telemetry         TelemetrySample[]

  @@index([gatewayId])
  @@index([deviceType])
}

model PortAssignment {
  id         String   @id @default(cuid())
  gatewayId  String
  deviceId   String
  attrKey    String   // "status" | "brightness" | "maxSpeed" | "value" | "temp" | "humidity" | "display"
  portKind   PortKind
  portIndex  Int      // DI1..8, DO1..8, AI1..4, PWM1..2; 0 for shared buses (I2C, ONEWIRE, SPI)
  busAddress String?  // e.g. "0x27" for LCD 1602 I2C, "GPIO4" for OneWire DHT11
  mode       String?  // "relay_active_low" | "analog_12bit" | "input_pullup" | "i2c_lcd" | "onewire_dht"
  acked      Boolean  @default(false)
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  gateway Gateway @relation(fields: [gatewayId], references: [id], onDelete: Cascade)
  device  Device  @relation(fields: [deviceId], references: [id], onDelete: Cascade)

  @@unique([deviceId, attrKey])
  @@unique([gatewayId, portKind, portIndex, busAddress])
  @@index([gatewayId])
}
```

> [!NOTE]
> Because PostgreSQL treats `NULL` values as distinct inside default composite `UNIQUE` indexes, exclusivity for physical non-bus channels (`DI1..8`, `DO1..8`, `AI1..4`, `PWM1..2`, where `busAddress IS NULL`) is enforced deterministically in `server/src/services/ports.js` (`assertPortFree`) inside a Prisma `$transaction`.

### 1.4 3D Diorama Bindings

```prisma
model DioramaObjectBinding {
  id         String  @id @default(cuid())
  dioramaId  String
  objectName String  // 3D mesh node name in .glb or procedural station object ID
  deviceId   String

  diorama Diorama @relation(fields: [dioramaId], references: [id], onDelete: Cascade)
  device  Device  @relation(fields: [deviceId], references: [id], onDelete: Cascade)

  @@unique([dioramaId, objectName])
  @@index([deviceId])
}

model DioramaAnimationBinding {
  id        String           @id @default(cuid())
  dioramaId String
  clipName  String           // GLTF AnimationClip name (e.g. "Fan_Spin", "Alarm_Flash", "Buzzer_Pulse")
  deviceId  String
  trigger   AnimationTrigger @default(WHILE_ON)

  diorama Diorama @relation(fields: [dioramaId], references: [id], onDelete: Cascade)
  device  Device  @relation(fields: [deviceId], references: [id], onDelete: Cascade)

  @@unique([dioramaId, clipName])
  @@index([deviceId])
}

model DioramaObjectTopic {
  id         String @id @default(cuid())
  dioramaId  String
  objectName String
  topicId    String

  diorama Diorama       @relation(fields: [dioramaId], references: [id], onDelete: Cascade)
  topic   LearningTopic @relation(fields: [topicId], references: [id], onDelete: Cascade)

  @@unique([dioramaId, objectName])
  @@index([topicId])
}
```

### 1.5 Template, AutomationScenario, ScenarioRun & LearningTopic

```prisma
model DioramaTemplate {
  id               String      @id @default(cuid())
  slug             String      @unique // "c2-tram-quan-trac-moi-truong"
  name             String
  level            SchoolLevel
  subject          String
  boardMode        BoardMode
  proceduralKey    String
  estimatedCostVnd Int
  /// Array of device list rows (no price or supplier info):
  /// [{ deviceType, label, qty, signal }]
  bom              Json
  /// { gateways: [{ name, boardModel, devices: [{ slug, name, deviceType, kind, ports: [...] }] }] }
  blueprint        Json
  notes            String?
  createdAt        DateTime    @default(now())
  updatedAt        DateTime    @updatedAt

  dioramas  Diorama[]
  scenarios AutomationScenario[]
}

model AutomationScenario {
  id            String   @id @default(cuid())
  slug          String   @unique // "c2-tram-quan-trac-moi-truong"
  templateId    String
  title         String
  learningStory String
  tasks         String
  durationS     Int      @default(60)
  /// Declarative JSON rule list evaluated by both server rule engine and simWorker.js
  rules         Json
  /// Interactive stimuli under the 3D view (PM2.5, CO2, Temp, Humidity, Button DI1)
  stimuli       Json
  /// 4 grading criteria verified during simulation & live runs
  objectives    Json
  starterPython String
  starterBlocks Json
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt

  template DioramaTemplate @relation(fields: [templateId], references: [id], onDelete: Cascade)
  dioramas Diorama[]
  runs     ScenarioRun[]

  @@index([templateId])
}

model ScenarioRun {
  id         String            @id @default(cuid())
  scenarioId String
  dioramaId  String?
  source     ScenarioRunSource
  startedAt  DateTime          @default(now())
  finishedAt DateTime?
  passed     Boolean?
  score      Int?
  result     Json?             // { objectives: [{ id, passed, detail }], kpis: { peakPm25, peakCo2, maxAqi, fanDutyPct } }

  scenario AutomationScenario @relation(fields: [scenarioId], references: [id], onDelete: Cascade)
  diorama  Diorama?           @relation(fields: [dioramaId], references: [id], onDelete: SetNull)

  @@index([scenarioId])
  @@index([dioramaId])
}

model LearningTopic {
  id         String      @id @default(cuid())
  slug       String      @unique
  title      String
  summary    String?
  structure  String?     // Cấu tạo & vị trí trên sa bàn (thân thiện với học sinh THCS)
  principle  String?     // Vai trò & giải thích nhanh dễ hiểu (tuỳ chọn)
  deviceType DeviceType?
  createdAt  DateTime    @default(now())
  updatedAt  DateTime    @updatedAt

  components   LearningTopicComponent[]
  objectTopics DioramaObjectTopic[]
}

model LearningTopicComponent {
  id          String  @id @default(cuid())
  topicId     String
  name        String
  description String?
  imageUrl    String?
  modelUrl    String?
  sortOrder   Int     @default(0)

  topic LearningTopic @relation(fields: [topicId], references: [id], onDelete: Cascade)

  @@index([topicId])
}

model CommandLog {
  id            String        @id @default(cuid())
  correlationId String        @unique
  gatewayId     String
  deviceId      String?
  type          String        // "toggle" | "set" | "lcd" | "port.assign" | "port.clear" | "scan"
  payload       Json
  status        CommandStatus @default(PENDING)
  error         String?
  sentAt        DateTime      @default(now())
  ackedAt       DateTime?

  gateway Gateway @relation(fields: [gatewayId], references: [id], onDelete: Cascade)
  device  Device? @relation(fields: [deviceId], references: [id], onDelete: SetNull)

  @@index([gatewayId, sentAt])
}

model TelemetrySample {
  id       String   @id @default(cuid())
  deviceId String
  ts       DateTime @default(now())
  attrKey  String
  numValue Float?
  strValue String?

  device Device @relation(fields: [deviceId], references: [id], onDelete: Cascade)

  @@index([deviceId, ts])
}

model EventLog {
  id      String   @id @default(cuid())
  ts      DateTime @default(now())
  level   String   // "info" | "warn" | "error"
  source  String   // "mqtt" | "api" | "rules" | "virtual"
  message String
  data    Json?
}
```

### 1.6 Exact Seeded Dataset for Scenario #11 (`c2-tram-quan-trac-moi-truong`)

`prisma/seed.js` uses idempotent `upsert` operations to seed:

1. **`DioramaTemplate` (`slug: "c2-tram-quan-trac-moi-truong"`)**:
   - `name`: `"Trạm quan trắc môi trường"`
   - `level`: `SECONDARY` (*THCS*)
   - `subject`: `"KHTN 6–9; Giáo dục địa phương"`
   - `boardMode`: `ESP32_8DI8DO`
   - `proceduralKey`: `"weather_station"`
   - `bom`: 8-device Scenario #11 hardware list (`label`, `qty`, `signal` only — no prices or supplier info)
2. **`AutomationScenario` (`slug: "c2-tram-quan-trac-moi-truong"`)**:
   - `rules` (AQI banding, LCD formatting with `lcdGreeting`, automatic DO control):
     - **AQI Banding & LCD Format**: Computes `aqi` from `PM2.5` and `CO₂`; updates `LCD_1602` lines every cycle (`line1`: `lcdGreeting` or `"PM2.5:<v> CO2:<v>"`, `line2`: `"T:<t>C H:<h>% <AQI>"`, toggled when `BUTTON DI1` is pressed).
     - **Rule 1 (`air-purifier-on`)**: When `PM2.5 > 100 µg/m³` *(hysteresis 15)* OR `CO2 > 1000 ppm` *(hysteresis 100)* OR `Temp > 32 °C` → `FAN (DO1) = true`. Else `FAN (DO1) = false`.
     - **Rule 2 (`aqi-led-warn`)**: When `PM2.5 > 100 µg/m³` OR `CO2 > 1000 ppm` → `LED (DO2) = true`. Else `LED (DO2) = false`.
     - **Rule 3 (`pollution-alarm-buzzer`)**: When `PM2.5 > 150 µg/m³` OR `CO2 > 1500 ppm` → `BUZZER (DO3) = true`. Else `BUZZER (DO3) = false`.
   - `stimuli` (sliders & pulse rendered below the 3D scene):
     - `pm25`: `0–500 µg/m³` (`DUST_PM25`)
     - `co2`: `400–5000 ppm` (`CO2_SENSOR`)
     - `temp`: `0–50 °C` (`TEMP_HUMIDITY`)
     - `humidity`: `20–100 %RH` (`TEMP_HUMIDITY`)
     - `button-page`: `pulse` (`BUTTON`, `DI1`)
   - `objectives` (4 automated checks):
     - `o1`: Read valid PM2.5, CO₂, Temperature, and Humidity values and print/update LCD 1602 (`LCD_1602`).
     - `o2`: Turn ON air purifier fan (`FAN` on `DO1`) and warning LED (`LED` on `DO2`) when `PM2.5 > 100 µg/m³` or `CO₂ > 1000 ppm`.
     - `o3`: Activate pollution alarm buzzer (`BUZZER` on `DO3`) when `PM2.5 > 150 µg/m³` or `CO₂ > 1500 ppm`.
     - `o4`: Return fan/LED/buzzer safely to OFF once air quality recovers below hysteresis threshold (`PM2.5 < 85`, `CO₂ < 900`).
3. **Active Demo `Diorama` (`"Trạm quan trắc môi trường THCS"`)**:
   - Linked to **1 Virtual `Gateway`**: `"Bộ điều khiển Trạm quan trắc"` (`macAddress: "STEM-ENV-01"`, `boardModel: "WAVESHARE_S3_8DI_8RO"`, `isVirtual: true`).
   - Pre-seeded **8 `Device` records & `PortAssignment` rows**:
     1. `Cảm biến bụi mịn PM2.5` (`DUST_PM25`, `SENSOR`, `AI1` attr `value`)
     2. `Cảm biến khí CO₂` (`CO2_SENSOR`, `SENSOR`, `AI2` attr `value`)
     3. `Cảm biến Nhiệt độ - Độ ẩm` (`TEMP_HUMIDITY`, `SENSOR`, `AI3` attr `temp` + `ONEWIRE:GPIO4` attr `humidity`)
     4. `Nút nhấn kiểm tra LCD` (`BUTTON`, `SENSOR`, `DI1` attr `status`)
     5. `Màn hình LCD 1602 I2C` (`LCD_1602`, `ACTUATOR`, `I2C:0x27` attr `display`)
     6. `Quạt lọc không khí` (`FAN`, `ACTUATOR`, `DO1` attr `status`)
     7. `Đèn cảnh báo AQI` (`LED`, `ACTUATOR`, `DO2` attr `status`)
     8. `Còi báo ô nhiễm` (`BUZZER`, `ACTUATOR`, `DO3` attr `status`)
   - **3D Bindings**: `DioramaObjectBinding` (`Station_DustSensor`, `Station_CO2Sensor`, `Station_DHT11`, `Station_Button`, `Station_LCD1602`, `Station_PurifierFan`, `Station_AlertLED`, `Station_Buzzer`), `DioramaAnimationBinding` (`Fan_Spin`, `AlertLED_Glow`, `Buzzer_Ring`, `LCD_Update`), and `DioramaObjectTopic` linked to **5 `LearningTopic` entries**:
     1. `Cảm biến bụi mịn PM2.5` (`DUST_PM25`)
     2. `Cảm biến khí CO₂` (`CO2_SENSOR`)
     3. `Cảm biến Nhiệt độ – Độ ẩm DHT11/22` (`TEMP_HUMIDITY`)
     4. `Màn hình LCD 1602 giao tiếp I2C` (`LCD_1602`)
     5. `Bo mạch ESP32 & Mở rộng công nghiệp 8DI/8DO/4AI` (`null`)

---

## 2. MQTT Broker & Telemetry Topic Design

### 2.1 Embedded Broker Architecture

| Component | Configuration |
| :--- | :--- |
| **Broker Engine** | **Aedes** running inside the Express Node.js process (`server/src/mqtt/broker.js`) |
| **Listeners** | `tcp://0.0.0.0:1883` (physical ESP32 & local tests); optional `ws://0.0.0.0:8883/mqtt` for CLI/MQTTX debugging (browser UI uses **SSE**, never direct MQTT). |
| **External Broker Override** | Set `MQTT_BROKER_URL=mqtt://...` to bypass embedded Aedes and connect as a standard `mqtt` client. |
| **Gateway Clients** | Server backend connects with clientId `stem-server-*`. Each virtual gateway (`Gateway.isVirtual = true`) runs its own isolated `mqtt` client `vesp-<macAddress>` communicating strictly over MQTT topics so virtual and real ESP32 boards share 100% of the same server bridge code. |

### 2.2 Topic Structure (`<mac>` = `Gateway.macAddress`, e.g., `STEM-ENV-01`)

| Topic | Dir | QoS | Retain | Description |
| :--- | :-: | :-: | :-: | :--- |
| `stem/<mac>/up/status` | Board → Server | 1 | **Yes** | Online presence + LWT `{"v":1,"online":false}` |
| `stem/<mac>/up/telemetry` | Board → Server | 0 | No | Periodic sensor voltages (`ai[0..3]`), `bus` (`onewire`, `i2c`), `di`, `do` states |
| `stem/<mac>/up/ack` | Board → Server | 1 | No | Command or port-mapping acknowledgement correlated via `cid` |
| `stem/<mac>/up/config` | Board → Server | 1 | **Yes** | Board hardware capability & port label map (in response to `down/scan`) |
| `stem/<mac>/up/event` | Board → Server | 1 | No | Instant discrete events (`di_edge` for `BUTTON DI1`, `threshold_alert`, `fault`) |
| `stem/<mac>/down/cmd` | Server → Board | 1 | No | Toggle/set `DO1..8`, `PWM`, or `LCD 1602` text update |
| `stem/<mac>/down/port` | Server → Board | 1 | No | Assign/clear a physical channel mapping (`AI`, `DI`, `DO`, `I2C`, `ONEWIRE`) |
| `stem/<mac>/down/scan` | Server → Board | 1 | No | Request gateway configuration probe (`probeGatewayConfig` / `rescanGateway`) |
| `stem/<mac>/down/sim` | Server → Board | 1 | No | Inject synthetic sensor stimuli into the Virtual ESP32 (`pm25`, `co2`, `temp`, `humidity`, `di`) |

Server subscribes to `stem/+/up/#`. Each board subscribes to `stem/<mac>/down/#`.

### 2.3 Scenario #11 MQTT Payload Schemas

#### `stem/<mac>/up/telemetry` (Virtual ESP32 → Node.js Server, 1 Hz steady / instant on change)

```json
{
  "v": 1,
  "ts": 1795000000500,
  "di": { "mask": 0, "bits": [0, 0, 0, 0, 0, 0, 0, 0] },
  "do": { "mask": 3, "bits": [1, 1, 0, 0, 0, 0, 0, 0] },
  "ai": [0.92, 0.78, 1.91, 2.18],
  "bus": {
    "onewire": { "tempC": 29.0, "humPct": 66.0 },
    "i2c": {
      "0x27": {
        "lines": ["Tram Quan Trac  ", "PM:139 CO2:1488 "]
      }
    }
  }
}
```

#### Voltage-to-Engineering Calibration (`server/src/services/calibration.js`)

When `up/telemetry` arrives, the Node.js bridge translates raw `ai` voltages (`0.00–3.30 V`) assigned to `AI1`, `AI2`, `AI3` into engineering units before saving `Device.attributes` and emitting SSE:

| DeviceType | Default Channel | Formula (`V ∈ [0, 3.3]`) | Engineering Range | Safe / Alert / Danger |
| :--- | :--- | :--- | :--- | :--- |
| `DUST_PM25` | `AI1` (`ai[0]`) | `pm25 = round((V / 3.3) * 500, 1)` | `0.0 – 500.0 µg/m³` | `≤ 50` Tốt · `> 100` Kém (`LED+Fan`) · `> 150` Nguy hại (`Buzzer`) |
| `CO2_SENSOR` | `AI2` (`ai[1]`) | `co2 = round(400 + (V / 3.3) * 4600)` | `400 – 5000 ppm` | `≤ 800` Tốt · `> 1000` Kém (`LED+Fan`) · `> 1500` Nguy hại (`Buzzer`) |
| `TEMP_HUMIDITY` | `AI3` (`ai[2]`) / `ONEWIRE` | `tempC = round((V / 3.3) * 50, 1)` *(or direct `bus.onewire.tempC`)* | `0.0 – 50.0 °C`, `20 – 100 %RH` | Fan assists cooling when `> 32.0 °C` |

#### `stem/<mac>/down/cmd` & `up/ack`

```json
// Actuator DO Command (e.g., toggle Fan on DO1)
{
  "v": 1,
  "cid": "cmd_01JXYZ...",
  "ts": 1795000001000,
  "target": { "kind": "DO", "index": 1 },
  "op": "set",
  "value": true
}

// LCD 1602 I2C Command (Greeting or Live Metrics)
{
  "v": 1,
  "cid": "cmd_01JXYW...",
  "ts": 1795000002000,
  "target": { "kind": "I2C", "addr": "0x27" },
  "op": "lcd",
  "value": { "lines": ["Xin chao KHTN 8!", "PM:140 CO2:1490"] }
}

// Board ACK on up/ack
{
  "v": 1,
  "cid": "cmd_01JXYZ...",
  "ts": 1795000001180,
  "ok": true,
  "applied": { "kind": "DO", "index": 1, "value": true }
}
```

#### `stem/<mac>/down/port`, `down/scan` & `up/config`

```json
// down/port (Server -> Board when user updates "Cấu hình port")
{
  "v": 1,
  "cid": "prt_01JX...",
  "action": "assign",
  "port": { "kind": "AI", "index": 1 },
  "label": "Cảm biến bụi mịn PM2.5 (value)",
  "mode": "analog_12bit"
}

// up/config (Board -> Server reply to down/scan)
{
  "v": 1,
  "cid": "scn_01JX...",
  "ts": 1795000003000,
  "board": "WAVESHARE_S3_8DI_8RO",
  "fw": "1.2.0",
  "capabilities": { "di": 8, "do": 8, "ai": 4, "pwm": 2, "i2c": true, "onewire": true },
  "ports": {
    "AI1": "Cb bụi mịn PM2.5",
    "AI2": "Cb khí CO2",
    "AI3": "Cb Nhiệt độ (Analog)",
    "DI1": "Nút nhấn kiểm tra",
    "DO1": "Quạt lọc khí",
    "DO2": "Đèn cảnh báo AQI",
    "DO3": "Còi báo ô nhiễm",
    "I2C": "LCD 1602 (0x27)",
    "ONEWIRE": "DHT11/22 Độ ẩm"
  },
  "lcd": { "greeting": "Tram Quan Trac" }
}
```

#### `stem/<mac>/down/sim` (Interactive Environmental Stimulus Injection)

```json
{
  "v": 1,
  "inject": {
    "ai": { "1": 1.25, "2": 1.40, "3": 2.24 },
    "bus": { "onewire": { "tempC": 34.0, "humPct": 72.0 } },
    "di": { "1": 1 }
  }
}
```

### 2.4 Timing & Virtual ESP32 Scrubbing Dynamics

- **Toggle / Set Timeout**: **8,000 ms** (`CommandLog` switches to `TIMEOUT` if no `up/ack` or `up/telemetry` confirms the new state).
- **Port Assign Timeout**: **30,000 ms** synchronous wait (`PUT /api/devices/:id/ports/:attrKey` holds HTTP until `up/ack` arrives, then commits `PortAssignment.acked = true`).
- **Virtual ESP32 Physics (`server/src/virtual/environment.js`)**: Runs in the `STEM-ENV-01` Virtual Gateway. When the purifier fan (`DO1`) is ON, simulated `PM2.5` and `CO₂` gradually decay toward healthy baseline levels; when pollution is injected via `/api/dioramas/:id/stimuli`, the server rule engine evaluates Scenario #11's AQI rules and publishes `DO1`/`DO2`/`DO3`/`LCD_1602` MQTT commands just like autonomous firmware.

---

## 3. REST API & SSE Contract Blueprint

Base URL: `/api` (`Content-Type: application/json`, except multipart uploads).

### 3.1 Real-Time SSE Endpoint

`GET /api/devices/events` → `text/event-stream` (`Cache-Control: no-cache`, 15 s `: heartbeat` keepalive).

Emits named JSON events consumed by `EventSource("/api/devices/events")` in both `/dioramas` and Live `/simulation`:
- `device.updated`: `{ "id": "cm...", "attributes": { ... }, "lastActive": "..." }`
- `gateway.updated`: `{ "id": "cm...", "online": true, "lastSeenAt": "..." }`
- `telemetry`: `{ "gatewayId": "cm...", "ts": 1795000000500, "pm25": 139.4, "co2": 1488, "temp": 29.0, "humidity": 66.0, "aqi": 192, "di": [...], "do": [...] }`
- `diorama.updated`: `{ "id": "cm..." }`
- `scenario.event`: `{ "dioramaId": "cm...", "ruleId": "pollution-alarm-buzzer", "fired": "then" }`

### 3.2 Core REST Endpoints

| Group | Method & Path | Request Payload | Response (`200` / `201` / `202`) |
| :--- | :--- | :--- | :--- |
| **Health & Meta** | `GET /api/health` | — | `{ ok: true, db: "ok", mqtt: { broker: "embedded", port: 1883 }, virtualGateways: 1 }` |
| | `GET /api/meta` | — | `{ deviceTypes, attributeKeys, portCapabilities }` |
| **Dioramas** | `GET /api/dioramas` | — | `{ data: [{ id, name, templateId, gatewayCount, deviceCount, onCount, sceneType, lcdGreeting }] }` |
| | `POST /api/dioramas` | `{ name, description?, proceduralKey?, lcdGreeting? }` | `201 { id, name, ... }` |
| | `POST /api/dioramas/from-template` | `{ templateSlug: "c2-tram-quan-trac-moi-truong", name?, mode: "prewired"\|"blank", virtual?: true }` | `201 { diorama, gateways, devices }` |
| | `GET /api/dioramas/:id` | — | Full diorama + attached gateways + devices + ports + active scenario |
| | `PATCH /api/dioramas/:id` | `{ name?, lcdGreeting?, scenarioId? }` | Updated diorama (also sends updated greeting to bound `LCD_1602` over MQTT) |
| | `DELETE /api/dioramas/:id` | — | `204` (detaches gateways via `SetNull`) |
| | `GET /api/dioramas/:id/view` | — | `{ dioramaId, sceneType, proceduralKey, modelUrl, lcdGreeting, devices, bindings, animationBindings, objectTopics, topics }` |
| | `POST /api/dioramas/:id/model` | Multipart `file` (`.glb ≤ 50 MB`) OR JSON `{ modelUrl }` | `{ modelUrl: "/uploads/...", sceneType: "glb" }` |
| | `DELETE /api/dioramas/:id/model` | — | `200` (reverts to `proceduralKey: "weather_station"`, clears GLB bindings) |
| | `PUT / DELETE /api/dioramas/:id/bindings/:objectName` | `{ deviceId }` | Bound `DioramaObjectBinding` / `204` |
| | `PUT / DELETE /api/dioramas/:id/animations/:clipName` | `{ deviceId, trigger }` | Bound `DioramaAnimationBinding` / `204` |
| | `PUT /api/dioramas/:id/topics/:objectName` | `{ topicId \| null }` | Bound `DioramaObjectTopic` |
| **Gateways** | `GET /api/gateways` | — | `{ data: [{ id, name, macAddress, boardModel, online, lastSeenAt, dioramaId, deviceCount, scanned }] }` |
| | `POST /api/gateways/probe` | `{ macAddress }` | `200 { config: { ports, capabilities, lcd } }` or `504 GATEWAY_TIMEOUT` |
| | `POST /api/gateways` | `{ name, macAddress, boardModel?, isVirtual?, config?, dioramaId? }` | `201 { id, ... }` (spawns `VirtualGateway` if `isVirtual`) |
| | `GET /api/gateways/:id` | — | Gateway + devices + `usedPorts` map (`{ "DO1": { deviceId, label } }`) |
| | `PATCH /api/gateways/:id` | `{ name?, macAddress?, dioramaId? }` | Updated gateway |
| | `POST /api/gateways/:id/rescan` | `{}` | Updated gateway with fresh `config` and `configScannedAt` |
| | `DELETE /api/gateways/:id` | — | `204` or `409 HAS_DEPENDENTS` |
| **Devices** | `GET /api/devices` | Query: `gatewayId`, `dioramaId`, `type`, `kind` | `{ data: [...devices], summary: { total, on } }` |
| | `POST /api/devices` | `{ name, description?, deviceType, gatewayId? }` | `201 { id, ... }` |
| | `GET /api/devices/:id` | — | Device + `ports[]` + gateway `usedPorts` |
| | `PATCH /api/devices/:id` | `{ name?, description?, ipAddress?, deviceType? }` | Updated device |
| | `DELETE /api/devices/:id` | — | `204` |
| | `POST /api/devices/:id/toggle` | `{}` | `202 { commandId, cid, expectedOn, timeoutMs: 8000 }` |
| | `POST /api/devices/:id/set` | `{ attr: "status"\|"brightness"\|"maxSpeed"\|"line1", value }` | `202 { commandId, cid }` |
| | `POST /api/devices/:id/lcd` | `{ lines: [line1, line2] }` | `202 { commandId, cid }` |
| | `PUT /api/devices/:id/ports/:attrKey` | `{ portKind, portIndex, busAddress?, mode? }` | `200 { assignment, acked: true, ackMs }` (**blocks ≤ 30 s** for gateway ACK) or `409 PORT_CONFLICT` / `422 PORT_KIND_MISMATCH` / `504 GATEWAY_TIMEOUT` |
| | `DELETE /api/devices/:id/ports/:attrKey` | — | `200` (clears port on board + DB) |
| | `POST /api/devices/:id/simulate` | `{ attrs: { value?, temp?, humidity?, status? } }` | `202` (publishes `down/sim` on virtual gateway) |
| | `GET /api/devices/:id/telemetry` | Query: `from`, `to`, `attr`, `limit` | `{ samples: [{ ts, attrKey, numValue, strValue }] }` |
| **Templates, Scenarios & Topics** | `GET /api/templates` & `GET /api/templates/:slugOrId` | — | Scenario #11 template with sanitized 8-device list (`bom`), `blueprint`, linked scenario (no prices or suppliers) |
| | `GET /api/scenarios` & `GET /api/scenarios/:slugOrId` | — | Scenario #11 rules, stimuli, objectives, starterPython, starterBlocks |
| | `PUT /api/scenarios/:id` | `{ rules?, objectives?, durationS? }` | Updated scenario |
| | `POST /api/dioramas/:id/scenario/activate` | `{ scenarioId, mode: "autonomous"\|"manual" }` | `200 { active: true, mode }` |
| | `POST /api/dioramas/:id/stimuli` | `{ pm25?, co2?, temp?, humidity?, buttonPress? }` | `202` (updates virtual sensor inputs & triggers autonomous rules) |
| | `POST /api/scenarios/:id/runs` & `GET /api/scenarios/:id/runs` | `{ dioramaId?, source, passed, score, result }` | `201 ScenarioRun` / Run history list |
| | `GET /api/learning-topics` & `/api/learning-topics/:id` | — | 5 student-friendly STEM topics (PM2.5, CO₂, DHT11/22, LCD 1602, ESP32) |

---

## 4. Directory Structure

```text
<workspace-root>/
├── package.json
├── vite.config.js
├── vitest.config.js
├── index.html
├── server/
│   ├── index.js                      # Express + SSE + Aedes MQTT + Virtual ESP32 bootstrap
│   ├── data/                         # Persistent PostgreSQL cluster (pgdata/)
│   ├── uploads/                      # Uploaded .glb models & images
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── seed.js                   # Idempotent Scenario #11 seed
│   └── src/
│       ├── api/                      # dioramas, gateways, devices, templates, scenarios, topics
│       ├── mqtt/                     # Aedes broker, bridge, Zod schemas
│       ├── virtual/                  # VirtualGateway.js, environment.js (PM2.5/CO2/T/H physics)
│       ├── rules/                    # Declarative AQI rule engine (shared with simWorker)
│       ├── services/                 # ports.js (assertPortFree), calibration.js
│       └── sse/                      # hub.js (/api/devices/events)
└── src/
    ├── main.js                       # SPA Router: /dioramas/* & /simulation
    ├── style.css
    ├── data/scenario11.js            # Scenario #11 device list, port validator, Python/Blockly starters
    ├── scene/station3d.js            # Shared Three.js Environmental Station + .glb AnimationMixer
    ├── sim/                          # frameLayout.js, pythonEngine.js, simWorker.js, simClient.js
    ├── dioramas/                     # Web 1 UI views
    └── simulation/                   # Web 2 UI studio
```

---

## 5. Phase-by-Phase Testing Plan (Scenario #11 Focus)

We progress sequentially; Phase *N+1* only starts after Phase *N* passes all automated checks and your review.

### Phase 1 — Database Schema & Idempotent Seeding (`Trạm quan trắc môi trường`)
| # | Check | Pass Criteria |
| :-: | :--- | :--- |
| 1.1 | `npx prisma validate` & `npx prisma migrate dev --name init_postgres` | Migration creates schema tables & enums cleanly in `server/data/pgdata/` with zero warnings |
| 1.2 | Constraint & Cascade Tests (`vitest`) | Rejects duplicate `Gateway.macAddress`, duplicate `(deviceId, attrKey)`, and deleting `Gateway` with attached `Device` (`Restrict`); deleting `Diorama` cascades bindings |
| 1.3 | `npx prisma db seed` (run twice) | Idempotent; row counts match exactly: **1** `DioramaTemplate` (`c2-tram-quan-trac-moi-truong`), **1** `AutomationScenario`, **1** active `Diorama`, **1** Virtual `Gateway` (`STEM-ENV-01`), **8** `Device` rows, **9** `PortAssignment` rows (`AI3`+`ONEWIRE` for DHT11), **5** `LearningTopic` entries |
| 1.4 | Device List & Rule Validation | Template lists all **8** Scenario #11 devices without prices/suppliers; all 4 objectives & rules parse under Zod |

### Phase 2 — Core Domain Services (`ports.js`, `calibration.js`, `engine.js`)
| # | Check | Pass Criteria |
| :-: | :--- | :--- |
| 2.1 | Port Validation Unit Tests | Enforces conflict (`DO1` already assigned → `PORT_CONFLICT`), kind mismatch (`DUST_PM25` → `DO` rejected with `422 PORT_KIND_MISMATCH`), while permitting shared buses (`I2C` `0x27`, `ONEWIRE` `GPIO4`) |
| 2.2 | Calibration Golden Tests | Verifies `0.0–3.3 V` conversions for `DUST_PM25` (`0–500 µg/m³`), `CO2_SENSOR` (`400–5000 ppm`), and `TEMP_HUMIDITY` (`0–50 °C`) |
| 2.3 | AQI Rule Engine Tests | Given Scenario #11 threshold transitions (`PM2.5 = 120` → `FAN=true, LED=true, BUZZER=false`; `PM2.5 = 180` → `BUZZER=true`; recovery `< 85` → all `false`), all 4 grading objectives pass |

### Phase 3 — REST API & SSE Contract (`supertest` with mocked MQTT)
| # | Check | Pass Criteria |
| :-: | :--- | :--- |
| 3.1 | CRUD & `from-template` Tests | `POST /api/dioramas/from-template` works cleanly (`prewired` and `blank` automated empty kit); `/api/templates` omits pricing/vendor data |
| 3.2 | Conflict & `.glb` Upload Tests | Rejects `> 50 MB` uploads (`413`), invalid extensions (`400`), `MAC_EXISTS` (`409`); binding/unbinding 3D meshes and animation clips updates `/api/dioramas/:id/view` |
| 3.3 | SSE Stream Verification | Client subscribed to `GET /api/devices/events` receives `device.updated` and `diorama.updated` frames + 15 s heartbeat |

### Phase 4 & 5 — Embedded Aedes MQTT Broker & Virtual ESP32 (`STEM-ENV-01`)
| # | Check | Pass Criteria |
| :-: | :--- | :--- |
| 4.1 | MQTT Presence & Scan | Embedded Aedes listens on `1883`; `STEM-ENV-01` publishes retained `up/status`; `POST /api/gateways/probe` receives `up/config` within `< 1 s` |
| 4.2 | Device Toggle (`8 s` Wait) & Port Assign (`30 s` ACK) | `POST /api/devices/:id/toggle` returns `202`, publishes `down/cmd`, Virtual ESP32 ACKs + updates `up/telemetry`, SSE emits `device.updated`; `PUT /api/devices/:id/ports/:attrKey` blocks until ACK (`~300 ms`) and rejects with `504` when `drop_ack` fault is enabled |
| 4.3 | Environmental Soak Test | Injecting `pm25: 185, co2: 1650` via `POST /api/dioramas/:id/stimuli` triggers `DO1` (Fan), `DO2` (AQI LED), `DO3` (Buzzer), updates `LCD_1602`, and fan scrubbing reduces PM2.5/CO₂ back toward safe range |

### Phase 6 — Two-Web Frontend & End-to-End Verification (`/dioramas` & `/simulation`)
| # | Check | Pass Criteria |
| :-: | :--- | :--- |
| 6.1 | `npm run build` | Vite builds all modules + `simWorker.js` cleanly with 0 errors |
| 6.2 | Browser E2E: **Web 1 (`/dioramas`)** | Navigating `/dioramas` → `/dioramas/:id/view` → `/devices/:id` → `/diorama-templates` → `/learning-topics` verifies SSE toggles, 8-device blank-kit templates without prices/CSV, and 5 student-friendly topic cards |
| 6.3 | Browser E2E: **Web 2 (`/simulation`)** | Opening `/simulation`, testing manual random-number simulation without canned drift and 60s auto mode passing 100/100, hidden API helper box, 4-channel oscilloscope graphs, and custom `lcdGreeting` |
| 6.4 | Restart Persistence Check | Restarting `node server/index.js` preserves all PostgreSQL dioramas, port mappings, custom `.glb` models, and reconnects `STEM-ENV-01` automatically per `rule.md` |

---

> [!IMPORTANT]
> **Implementation Complete:** All phases for **Scenario #11 (`Trạm quan trắc môi trường`)** are verified and sanitized.
