# Focused Implementation Plan — Scenario #11 (`Trạm quan trắc môi trường`)
**Unified Project: 1 Dioramas Web (`/dioramas`) + 1 Simulation Web (`/simulation`)**

---

## Goal Description

Build a focused, production-clean STEM IoT web project at the workspace root dedicated to **Scenario #11 (`c2-tram-quan-trac-moi-truong` — Trạm quan trắc môi trường)** (THCS **KHTN 6–9; Giáo dục địa phương**).

This single repository integrates **two specialized web subsystems** sharing **one Node.js + PostgreSQL/Prisma + Embedded MQTT + Virtual ESP32 backend**:

1. **Web 1 — Dioramas & Device Management Web (`/dioramas`)**:
   - Complete CRUD & live hardware management for **Sa bàn (`Diorama`)**, **Gateway (`ESP32 + 8DI/8DO/4AI`)**, **Thiết bị (`Device`)**, **Sa bàn mẫu (`DioramaTemplate`)**, and **Thư viện kiến thức (`LearningTopic`)**.
   - Supports physical port mapping (`AI1..AI4`, `DI1..DI8`, `DO1..DO8`, `I2C`) with 30 s gateway ACK, MQTT gateway scanning (`Quét cấu hình` / `Quét lại`), live device toggling (`"Bật"`/`"Tắt"` → `"Đang gửi..."` → `"Chờ thiết bị..."` 8 s wait), custom `.glb` upload OR built-in procedural 3D Environmental Monitoring Station, 3D mesh emissive highlighting, GLTF `AnimationMixer` bindings (`WHILE_ON`, `ON_TURN_ON`, `ON_TURN_OFF`), custom `lcdGreeting` configuration, and real-time Server-Sent Events (`GET /api/devices/events`).
2. **Web 2 — 3D Simulation & Coding Studio Web (`/simulation`)**:
   - 3-column interactive STEM coding and physics workspace built specifically for **Trạm quan trắc môi trường**:
     - **Left Panel**: Mission brief (*KHTN 6–9; Giáo dục địa phương*), learning story, 4 automated grading objectives, and 1-click navigation to `/dioramas`.
     - **Center 3D Viewport**: Procedural Three.js Environmental Monitoring Station (`THREE.WebGLRenderer`) with animated PM2.5 smog/dust particle haze, CO₂ exhaust plume, station shelter & rooftop solar/sensor mast, spinning intake/purifier fan (`DO1`), AQI warning beacon (`DO2`), buzzer sound-wave rings (`DO3`), 3D `ESP32 + 8DI/8DO + 4AI` board with status LEDs, a live 2×16 `I2C LCD 1602` canvas texture, and interactive environmental sliders & numeric inputs (`PM2.5 µg/m³`, `CO₂ ppm`, `Nhiệt độ °C`, `Độ ẩm %RH`, `Nút nhấn DI1`).
     - **Right Panel (5 Tabs)**: Wiring & Device List (`AI1..AI3 / DI / DO / I2C`), Blockly ↔ Python Code Editor, AQI Thresholds & LCD Config, `print()` Serial Console & 4-Channel Real-Time Oscilloscope Charts, and Automated Grading Results.
     - **Dual Execution Engine**: Runs offline in a sandboxed browser Web Worker (`simWorker.js`) streaming **16-float `Float32Array` batches at 60 Hz**, with an optional **"Chạy trực tiếp trên Sa bàn MQTT"** mode that pushes student logic / commands directly to the Node.js + Virtual/Physical ESP32 MQTT bridge.

---

## User Review Required

> [!IMPORTANT]
> **Scope Locked to Scenario #11 (`Trạm quan trắc môi trường`), 1 Simulation Web & 1 Dioramas Web**
> Per your confirmation:
> 1. Only **Scenario #11 (`c2-tram-quan-trac-moi-truong` — Trạm quan trắc môi trường)** is implemented and seeded.
> 2. Both web modules live in a single project under `/dioramas` and `/simulation`, backed by a unified **Node.js + PostgreSQL + Prisma ORM + Embedded Aedes MQTT Broker + Virtual ESP32** server (`server/`).
> 3. Architecture details are documented in [backend_architecture_spec.md](./backend_architecture_spec.md).

---

## Hardware & I/O Specification — Scenario #11 (`Trạm quan trắc môi trường`)

### 1. Controller & I/O Expansion Board

| ID | Tên thiết bị | Giao tiếp | Kênh hỗ trợ | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| `WAVESHARE_S3_8DI_8RO` | **ESP32** + Board mở rộng `8DI/8DO/4AI` | Wi-Fi / Ethernet / USB, ADC, GPIO, I2C, OneWire | `8 DI`, `8 DO`, `4 AI`, `2 PWM`, `I2C`, `ONEWIRE` | Bo mạch trung tâm kết nối MQTT |

### 2. Sensors (`Inputs`)

| STT | Kênh mặc định | Tên thiết bị | `DeviceType` | Phạm vi & Ngưỡng mô phỏng |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `AI1` | **Cảm biến bụi mịn PM2.5** (`Cb bụi mịn`) | `DUST_PM25` | `0–500 µg/m³` (`0.0–3.3 V`; cảnh báo `> 100 µg/m³`, nguy hại `> 150 µg/m³`) |
| 2 | `AI2` | **Cảm biến khí CO₂** (`Cb CO₂`) | `CO2_SENSOR` | `400–5000 ppm` (`0.0–3.3 V`; cảnh báo `> 1000 ppm`, nguy hại `> 1500 ppm`) |
| 3 | `AI3` *(hoặc `ONEWIRE`)* | **Cảm biến Nhiệt độ – Độ ẩm** (`DHT11 / DHT22`) | `TEMP_HUMIDITY` | `0–50 °C` & `20–100 %RH` (`AI3` analog hoặc `ONEWIRE` Bus) |
| 4 | `DI1` | **Nút nhấn kiểm tra / Chuyển trang LCD** | `BUTTON` | `0 \| 1` (`Digital Input` — chuyển chế độ hiển thị LCD hoặc test cảnh báo) |

### 3. Display & Actuators (`Outputs`)

| STT | Kênh mặc định | Tên thiết bị | `DeviceType` | Hành vi vật lý & Hiệu ứng 3D |
| :-: | :--- | :--- | :--- | :--- |
| 5 | `I2C` (`0x27`) | **Màn hình LCD 1602 kèm Module I2C** | `LCD_1602` | Hiển thị `lcdGreeting` + luân phiên `PM2.5`, `CO2`, `T/H`, mức `AQI` |
| 6 | `DO1` | **Quạt lọc không khí / Thông gió 5V** *(qua Relay 8DO)* | `FAN` | Tự bật khi `PM2.5 > 100 µg/m³` hoặc `CO₂ > 1000 ppm` hoặc `T > 32 °C`; làm giảm nồng độ bụi/CO₂ |
| 7 | `DO2` | **Đèn LED cảnh báo AQI** *(qua Relay 8DO)* | `LED` | Bật sáng cảnh báo khi chất lượng không khí vượt ngưỡng an toàn |
| 8 | `DO3` | **Còi chíp báo động ô nhiễm 5V** *(qua Relay 8DO)* | `BUZZER` | Phát còi + vòng sóng âm 3D khi `PM2.5 > 150 µg/m³` hoặc `CO₂ > 1500 ppm` |

---

## System Architecture Diagram

```mermaid
flowchart TB
    subgraph Browser["Frontend SPA (Vite + Vanilla ES Modules + Three.js)"]
        TopNav["Global Header Switcher<br/>#/dioramas (Quản lý Sa bàn & Thiết bị IoT)  |  #/simulation (Xưởng Lập trình & Mô phỏng 3D)"]

        subgraph Web1["Web 1: Dioramas & Device Management (/dioramas)"]
            D_Routes["Routes:<br/>/dioramas · /dioramas/:id · /dioramas/:id/model · /dioramas/:id/view<br/>/gateways · /gateways/:id · /devices · /devices/:id<br/>/diorama-templates · /learning-topics"]
            D_UI["• Toggle 'Bật/Tắt' ('Đang gửi...' -> 'Chờ thiết bị...' 8s)<br/>• Port Mapping UI (AI1..AI3, DI1, DO1..DO3, I2C 0x27) + 30s ACK<br/>• Hybrid 3D Viewer (.glb AnimationMixer OR Procedural Station)<br/>• Live PM2.5 / CO2 / Temp / Humidity Sliders & STEM Topic Cards"]
        end

        subgraph Web2["Web 2: Simulation & Coding Studio (/simulation)"]
            S_Left["Left: KHTN 6-9 Mission Brief<br/>• Scenario #11 Story & 4 Grading Objectives"]
            S_Center["Center: Three.js 3D Trạm Quan Trắc<br/>• Smog/PM2.5 Haze + CO2 Plume<br/>• Spinning Fan (DO1), AQI Beacon (DO2), Buzzer (DO3)<br/>• 3D ESP32 + 8DI/8DO + Live 2x16 LCD 1602 Texture"]
            S_Right["Right (5 Tabs):<br/>1. Đấu nối AI/DI/DO/I2C &amp; Danh sách thiết bị<br/>2. Blockly <-> Python Editor<br/>3. Ngưỡng AQI &amp; LCD Greeting Config<br/>4. Serial print() &amp; 4-Channel Charts<br/>5. Kết quả &amp; Chấm điểm"]
        end
    end

    subgraph Worker["Sandboxed Web Worker (src/sim/simWorker.js)"]
        PyEngine["Python-to-JS Transpiler + 100 Hz Air-Quality Physics<br/>Streams 16-float Float32Array batches @ 60 Hz"]
    end

    subgraph Backend["Shared Node.js Backend (server/index.js)"]
        API["Express REST API + Zod Validation + PostgreSQL/Prisma<br/>• Dioramas, Gateways, Devices, Templates, Scenarios, LearningTopics<br/>• POST /api/devices/:id/toggle &amp; PUT /api/devices/:id/ports/:attrKey<br/>• POST /api/dioramas/:id/model (.glb uploads)"]
        SSE["SSE Broadcaster<br/>GET /api/devices/events"]
        MQTT["Embedded Aedes MQTT Broker (TCP 1883)"]
        VESP["Virtual ESP32 Gateway (STEM-ENV-01)<br/>• Publishes AI1(PM2.5), AI2(CO2), AI3(Temp/Hum), DI1, LCD<br/>• Responds to down/cmd, down/port (ACK), down/scan, down/sim"]
    end

    S_Right -- "postMessage({type:'run', cfg, source})" --> PyEngine
    PyEngine -- "Float32Array(16*N) @ 60 Hz" --> S_Center
    PyEngine -- "Float32Array + Serial + KPIs" --> S_Right
    D_UI -- "REST Calls (Toggle / Port Map / Scan / Stimuli)" --> API
    S_Right -- "Optional 'Live MQTT Mode' Commands & Runs" --> API
    API -- "MQTT Publish (down/cmd, down/port, down/scan)" --> MQTT
    MQTT <--> VESP
    MQTT -- "up/telemetry, up/ack, up/config" --> API
    SSE -- "EventSource('/api/devices/events')" --> D_UI
```

---

## Proposed Changes & File Structure

All project files reside at the workspace root:

### 1. Project Configuration & Entry Shell

#### [package.json](../../package.json)
- Configures Vite (`dev`, `build`, `preview`), `three`, `express`, `cors`, `multer` (`.glb` upload up to 50 MB), `prisma`, `@prisma/client`, `aedes` + `mqtt`, `zod`, `vitest` + `supertest`, and `concurrently`.

#### [vite.config.js](../../vite.config.js)
- Proxies `/api/*` and `/uploads/*` to `http://127.0.0.1:3001` cleanly during development (preserving `/api/devices/events` SSE streaming without buffering).

#### [index.html](../../index.html) & [src/style.css](../../src/style.css)
- Shared application shell (`Be Vietnam Pro` + `JetBrains Mono`) with styling for both `/dioramas` and `/simulation`.

---

### 2. Shared Backend (`server/`)

*(Full details, exact Prisma models, MQTT topics, payloads, and REST contracts are specified in [backend_architecture_spec.md](./backend_architecture_spec.md)).*

- **`server/prisma/schema.prisma`**: PostgreSQL + Prisma schema (`Diorama`, `Gateway`, `Device`, `PortAssignment`, `DioramaObjectBinding`, `DioramaAnimationBinding`, `DioramaObjectTopic`, `DioramaTemplate`, `AutomationScenario`, `ScenarioRun`, `LearningTopic`, `LearningTopicComponent`, `CommandLog`, `TelemetrySample`, `EventLog`).
- **`server/prisma/seed.js`**: Idempotent seed (`upsert`) pre-populating **Scenario #11 (`c2-tram-quan-trac-moi-truong`)** (`DioramaTemplate` + `AutomationScenario` + active `Diorama` *"Trạm quan trắc môi trường THCS"* + Virtual `Gateway` `STEM-ENV-01` + 8 `Device` records + `PortAssignment` rows + 3D bindings + 5 student-friendly `LearningTopic` entries for PM2.5, CO₂, DHT11/22, LCD 1602, and ESP32).
- **`server/src/mqtt/` & `server/src/virtual/`**: Embedded Aedes MQTT broker (`1883`), server bridge with 8 s / 30 s ACK waiters & `0–3.3 V` engineering-unit calibration, and `VirtualGateway` simulator reproducing environmental PM2.5/CO₂/Temp/Humidity curves and fan scrubbing dynamics.
- **`server/src/rules/engine.js` & `server/src/sse/hub.js`**: Declarative AQI rule evaluator + `/api/devices/events` SSE hub.

---

### 3. Shared Data & 3D Three.js Environmental Monitoring Station (`src/`)

#### [src/data/scenario11.js](../../src/data/scenario11.js)
- Exports the client-side hardware catalog (`CONTROLLERS`, `SCENARIO_11_BOM`), AQI classification helper (`Tốt` 0–50, `Trung bình` 51–100, `Kém` 101–150, `Xấu / Nguy hại` > 150), wiring validator (`validateWiring(cfg)` checking `AI1..AI3`, `DI1`, `DO1..DO3`, `I2C`), and Scenario #11 starter Python & Blockly templates.

#### [src/scene/station3d.js](../../src/scene/station3d.js)
- Shared Three.js component (`StationScene3D`) used by **both** `/dioramas/:id/view` (or `/model`) and `/simulation`:
  - **Procedural Environmental Monitoring Station (`station`)**:
    - Weather-proof aluminum monitoring kiosk & louvered sensor housing with animated **PM2.5 dust/smog particle cloud** (`THREE.Points` density and color shifting from clear sky blue to amber/brown as PM2.5 rises) and rising **CO₂ gas plume** near the exhaust vent.
    - Rotating **Air Intake / Purifier Fan (`DO1`)** with spinning blades and air-flow stream lines when active.
    - Rooftop **AQI Warning Beacon (`DO2`)** (`THREE.PointLight` + emissive dome: green/yellow/orange/red).
    - **Active Buzzer (`DO3`)** with pulsing 3D sound-wave torus rings + optional WebAudio alert beep.
    - **Interactive Check Button (`DI1`)** on the enclosure side panel.
    - **3D ESP32 8DI/8DO/4AI Board** mounted beside the kiosk with glowing green `DI`, red `DO`, and amber `AI` indicator LEDs, plus a **3D `LCD 1602 I2C` Display** rendered with a crisp 2×16 canvas texture (`lcdLine1`, `lcdLine2`).
    - Camera presets: `🏠 Toàn cảnh Trạm quan trắc`, `🖥 Cận cảnh LCD 1602 & Cảm biến`, `🔌 Bo mạch ESP32 8DI/8DO/4AI`.
  - **Optional `.glb` Custom Model Mode (`GLTFLoader` + `THREE.AnimationMixer`)**:
    - Used in `/dioramas/:id/model` and `/dioramas/:id/view` when the user uploads a custom `.glb` file: supports node raycast selection, emissive highlight per bound device, `WHILE_ON` / `ON_TURN_ON` / `ON_TURN_OFF` clip triggers, and opening `LearningTopic` popovers on click.

---

### 4. Web 1 — Dioramas & Device Management UI (`src/dioramas/`)

- **`src/dioramas/dioramaList.js` (`/dioramas`)**: Cards showing gateway count, device count, active (`Đang bật`) count, and buttons to instantiate or open *"Trạm quan trắc môi trường"*.
- **`src/dioramas/dioramaDetail.js` (`/dioramas/:id`)**: Attached gateways, device grid with inline `"Bật"`/`"Tắt"` toggle buttons (`"Đang gửi..."` → `"Chờ thiết bị..."` 8 s wait), LCD greeting editor, and quick links to `/model` and `/view`.
- **`src/dioramas/dioramaModelView.js` (`/dioramas/:id/model` & `/dioramas/:id/view`)**: Hybrid 3D config & live view with interactive sliders & STEM topic cards.
- **`src/dioramas/gatewaysView.js` (`/gateways` & `/gateways/:id`)**: Gateway table, `Quét cấu hình` / `Quét lại` MQTT scan modals, online badge, `lastSeenAt`, raw `config` JSON viewer, and `8DI / 8DO / 4AI / I2C` port table.
- **`src/dioramas/devicesView.js` (`/devices` & `/devices/:id`)**: Device cards with filters, MQTT control section, `Cấu hình port` form, LCD 1602 message sender, and live attribute card.
- **`src/dioramas/templatesAndTopics.js` (`/diorama-templates` & `/learning-topics`)**: Shows the **Trạm quan trắc môi trường** 8-device list with 1-click **Dựng sa bàn trống tự động**, and 5 THCS student-friendly STEM knowledge cards.

---

### 5. Web 2 — 3D Simulation & Coding Studio UI (`src/simulation/` & `src/sim/`)

- **`src/sim/frameLayout.js`**: **16-float `Float32Array` frame stride (`F`)** streamed from the Web Worker at 60 Hz.
- **`src/sim/simWorker.js` & `src/sim/pythonEngine.js`**: Sandboxed Web Worker (`fetch`/`XMLHttpRequest`/`WebSocket` disabled) running custom Python/Blockly code accurately in both **Interactive Custom Numbers (`envMode: "manual"`)** and **60s Auto Scenario (`envMode: "auto"`)**.
- **`src/sim/simClient.js`**: Manages `WorkerSimRun` (`new Worker(..., { type: 'module' })`) and `LiveMqttRun`.
- **`src/simulation/studioView.js` (`/simulation`)**: Renders the 3-column workspace (`#app`) with 5 right-side tabs (`Đấu nối & Thiết bị`, `Lập trình`, `Ngưỡng & LCD`, `Đồ thị & Serial`, `Kết quả`), replay scrubber, speed selector (`0.5×`–`4×`), random-number inputs/sliders, and `🎲 Ngẫu nhiên` trigger.

---

## Verification Plan

### Automated Tests (`vitest` + `supertest` + `mqtt`)
Detailed in Section 5 of [backend_architecture_spec.md](./backend_architecture_spec.md):
1. **Phase 1 — Database & Seeding**: `prisma validate`, `prisma migrate dev`, idempotent `prisma db seed` creating Scenario #11 template, scenario, active diorama, `STEM-ENV-01` virtual gateway, 8 devices, port assignments, and 5 learning topics.
2. **Phase 2 — Domain Services**: `assertPortFree` conflict & bus sharing checks, `0–3.3 V` calibration for PM2.5 / CO₂ / Temp / Humidity, and declarative AQI rule evaluation.
3. **Phase 3 — REST API & SSE**: Contract tests for `/dioramas`, `/gateways`, `/devices`, `/templates`, `/scenarios`, `/learning-topics`, `from-template` instantiation (`prewired` and `blank`), and `/api/devices/events` SSE stream.
4. **Phase 4 & 5 — Embedded MQTT & Virtual ESP32**: Aedes pub/sub, 8 s toggle timeout, 30 s port-ACK wait, `probe` config scan, `down/sim` sensor stimuli, and full Scenario #11 pass test.
5. **Phase 6 — Frontend Build & End-to-End Verification**:
   - Run `npm run build` to verify clean bundling of Vite + Three.js + `simWorker.js`.
   - Run browser E2E verification (`npm run test:e2e`) covering `/dioramas`, `/diorama-templates`, `/learning-topics`, and `/simulation`.

### Manual Verification
1. Open `/dioramas`: inspect *"Trạm quan trắc môi trường THCS"*, open `/dioramas/:id/view`, drag the **PM2.5** slider above `150 µg/m³`, and verify the Virtual ESP32 gateway automatically activates the purifier fan (`DO1`), AQI LED (`DO2`), buzzer (`DO3`), and updates the UI via SSE `/api/devices/events`.
2. Open `/simulation`: wire `AI1`/`AI2`/`AI3`/`I2C`/`DO1..DO3`, customize the `lcdGreeting` string, click **▶ Nạp chương trình & Chạy**, watch the 3D dust/CO₂ plume and LCD 1602 respond, and verify all 4 mission objectives pass.
