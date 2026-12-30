<div align="center">

# 🌿 STEM Environmental Monitoring & IoT Platform

**An interactive 3D Digital Twin, Scratch-style visual coding studio, and embedded MQTT IoT simulator tailored for middle-school (Grades 6–9) STEM classrooms.**

Students inspect a virtual 3D environmental station, program real-time air-quality control logic in Scratch blocks or Python inside a closed-loop physics sandbox, trace execution via a shared live Console drawer, analyze 4-channel oscilloscope waveforms, and control a real-time MQTT/SSE hardware twin with zero physical equipment required.

<p>
  <img src="https://img.shields.io/badge/version-0.1.0-0284c7?style=flat-square" alt="Version 0.1.0" />
  <img src="https://img.shields.io/badge/tests-25%2F25%20passing-10b981?style=flat-square" alt="25/25 Tests Passing" />
  <img src="https://img.shields.io/badge/E2E%20%26%20Benchmark-Verified-10b981?style=flat-square" alt="E2E & Benchmark Verified" />
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-18.6%20%2B%20Prisma-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Three.js-0.187-000000?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/Blockly-13.5%20(Zelos)-FFAB19?style=flat-square" alt="Blockly" />
  <img src="https://img.shields.io/badge/MQTT-Aedes%20%2B%20HiveMQ-660066?style=flat-square" alt="MQTT" />
</p>

<br />

<img src="./docs/images/banner.png" width="900" alt="STEM Environmental Monitoring & IoT Platform — Hero Banner" />

<br />
<sub><em>Closed-loop 3D Environmental Monitoring Studio (<code>/simulation</code>): high-PM2.5 stimulus drives real-time fan scrubbing, dust dispersion, BẬT/TẮT actuator chips, Scratch Zelos blocks, and live Console device logs.</em></sub>

</div>

---

## 📑 Table of Contents

- [Overview & Implemented Features](#-overview--implemented-features)
- [Screenshots & Live Demo](#-screenshots--live-demo)
- [System Architecture & Tech Stack](#-system-architecture--tech-stack)
- [Testing & Quality Assurance](#-testing--quality-assurance)
- [Getting Started](#-getting-started)
- [Current Limitations & Future Roadmap](#-current-limitations--future-roadmap)

---

## ✨ Overview & Implemented Features

Hands-on IoT education is often blocked by fragile breadboard wiring, missing sensors, and complex embedded toolchains. This platform solves that by pairing a **full-stack PostgreSQL + MQTT digital twin** with a **closed-loop browser simulation sandbox**, enabling a 30-student classroom to explore, code, debug, and grade an **Environmental Monitoring Station (Scenario #11)** measuring **PM2.5**, **CO₂**, **Temperature**, and **Humidity**.

### 3D Digital Twin & Hardware Management (`/dioramas`)
- [x] **Embedded-Ready YooLab Branding & Global Theme**: Features the shared **YooLab** navbar logo (`public/yoolab-logo.svg` — `#195658` teal in Light Mode, auto-inverted white in Dark Mode), a custom monitoring-station favicon (`public/favicon.svg`), Open Graph metadata (`index.html`), and a global **Light / Dark Theme** toggle (`src/theme.js`) across the entire web application.
- [x] **Clean Student Station Hub (`/dioramas`)**: Streamlined landing dashboard with 3 quick-launch action cards and live SSE station telemetry overview.
- [x] **Minimalist 3D Station Explorer & 3-Step Learning Loop (`/dioramas/:id/view`, `/model`)**: Distraction-free Three.js weather station on a high-contrast dark-slate workbench base with interactive component inspection hotspots, smooth progress tracking, and a seamless 3-step learning loop (`Trạm 3D → Thực hành & Lập trình → Kiến thức STEM → Trạm 3D`), plus full `.glb` model support and vivid radial PM2.5 / CO₂ particles in both Light and Dark modes.
- [x] **Live MQTT + SSE Synchronization**: Environmental stimuli and manual actuator toggles (`DO1` Fan, `DO2` LED, `DO3` Buzzer) flow through an embedded Aedes MQTT broker and stream to browsers in real time via Server-Sent Events (`/api/devices/events`).
- [x] **Automated Blank-Kit Template Builder (`/diorama-templates`)**: Lists the standardized 8-device Scenario #11 hardware specification (zero pricing or supplier clutter) and provisions virtual blank stations with one click.
- [x] **THCS Natural Sciences Knowledge Hub & Quick Quiz (`/learning-topics`)**: 4 single-row middle-school KHTN science cards (*What is PM2.5?* with hair-size comparison, *CO₂ in Closed Classrooms*, *4-Color AQI Scale*, *Temp/Humidity & Smart Fan Hysteresis*) featuring uniform expanded card heights without stretching collapsed siblings, paired with 4 interactive prediction/multiple-choice quiz questions with instant Vietnamese explanations and score tracking.
- [x] **Unified Parent-Web ↔ Station MQTT Sync Bridge (`/middleware`, `/devices`, `/gateways`)**: Consolidates broker connection (supporting embedded Aedes, LAN IP, or HiveMQ Public Broker with Wi-Fi-style password toggle), Channels 1–8 mapping grouped into *Sensors* and *Outputs* (sharing `ONEWIRE (GPIO4)` for DHT Temp/Humidity), hidden *Advanced Settings* (`Topic`, dynamic `Key`, 10s interval, ADC calibration), single sticky bottom Save/Cancel bar, and single-packet 10s JSON sync on `stem/device/{id}/infor`.

### Closed-Loop Blockly & Python Coding Studio (`/simulation`)
- [x] **Consolidated 4-Tab Workspace**: Minimal single-row tab navigation (`Wiring | Coding | Charts | Grading`) with green completion badges (`✓`), beginner-friendly **Wiring** summary (collapsing the advanced 8DI/8DO/4AI pin diagram into an optional accordion), and unified `[ Khối | Python ]` mode switching.
- [x] **Scratch Block Workspace (`Blockly 13.5` · `zelos` Renderer)**: 6-category Scratch palette (*Events*, *Control*, *Sensors*, *Operators*, *Display*, *Sound*) with hat blocks, nested C-blocks, hexagonal conditions, inline editable thresholds/LCD text, and auto-rescaling (`fitWorkspace`) when panels resize.
- [x] **Closed-Loop Physics & Unified Simulation Clock (`runStatus`)**: Both left and right **Run / Stop** controls share one `runStatus` (`idle | running | paused | error`) and one simulation clock (`0.5× / 1× / 2× / 5× / Tức thì`). Student programs read sensors and drive actuators (`quat`, `den_canh_bao`, `coi`, `man_hinh`, `print`); when the Fan turns ON, physics pulls PM2.5/CO₂/Temperature down smoothly on controlled sliders (`↓ đang giảm`, ~20 Hz DOM sync), while dragging a slider pauses physics on that variable without fighting the user.
- [x] **Unified 3-Tier Simulation Control Deck (`.studio-control-deck`)**: Consolidates playback, telemetry, and environment controls into one uniform-color panel divided cleanly into 3 horizontal sections:
  - *Tier 1 (Playback & Hardware)*: Primary `Chạy thử / Dừng` CTA, `Tạm dừng`, speed selector, compact `Đổi trang LCD` and `Âm còi` volume controls, plus the integrated `Tiến trình mô phỏng` scrubber.
  - *Tier 2 (Telemetry & Actuator Cluster)*: 16×2 LCD paired with 3 soft color-coded sensor cards (`PM2.5`, `CO₂`, `Temp / Humidity`), glowing LED status pills (`● Quạt`, `● Đèn`, `● Còi`), and a `tabular-nums` simulation clock pill.
  - *Tier 3 (Environment Controls)*: 4 smooth-animated quick presets (*Heavy Dust*, *Crowded Room*, *Severe Pollution*, *Clean Air*), compact *Reset*, and borderless 2×2 sensor sliders.
- [x] **Shared Docked Console Drawer (Blocks & Python)**: Collapsed to 1 line by default (`Console · 0 mục`), auto-expands on errors, caps at 500 entries with simulated timestamps `[t]`, displays student `print()` output, device state-change events, 10-second rapid Fan chatter warnings (`>= 6` toggles), system lifecycle events (*Started / Paused / Stopped*), and clickable Vietnamese syntax/runtime error lines (`Dòng X: ...`) that jump straight to the offending Python line or Blockly block while updating the line-by-line Vietnamese explainer.
- [x] **Inline Block Validation & Execution Highlight**: Flags `Danger <= Warning` inline with a red SVG border and alert banner; highlights active running Blockly blocks or Python lines in real time; `Stop` immediately halts infinite loops and resets actuators to `TẮT` while preserving current environment values.

### Real-Time 4-Channel Oscilloscope & Observable Auto-Grading
- [x] **Multi-Channel Oscilloscope (`Charts` Tab)**: Single-row 3-chip filter bar (`All | PM2.5 & CO₂ | Temp & Actuators`), live threshold guide pills synced from code, program print log (`Nhật ký chương trình`), and dual-axis **Channel 4** separating digital `0/1` step square waves (*Fan*, *LED*, *Buzzer*) from continuous Power (`W`).
- [x] **One-Click `Nộp bài` Auto-Grading (`Grading` Tab)**: Executes the student's current Blockly or Python program against the 60-second environmental profile, grades all 4 Scenario #11 objectives (`0–100`) from observed device behavior, updates all 4 oscilloscope channels, and persists `ScenarioRun` records in PostgreSQL.

---

## 🖼️ Screenshots & Live Demo

<div align="center">

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/images/home-dioramas.png" width="430" alt="Dioramas 3D Station Dashboard" />
      <br />
      <sub><strong>Station Hub (<code>/dioramas</code>)</strong> — Quick-launch workflow cards, live SSE station status, and unified global Light/Dark switcher.</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/images/station-3d-live.png" width="430" alt="3D Weather Station Live Telemetry & MQTT View" />
      <br />
      <sub><strong>3D Digital Twin (<code>/dioramas/:id/view</code>)</strong> — High-contrast 3D station reacting over MQTT/SSE with fan scrubbing, AQI beacon, siren audio &amp; visible PM2.5 particles.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/images/simulation-scratch-blockly.png" width="430" alt="Dark Mode Scratch Blockly Studio & Console Drawer" />
      <br />
      <sub><strong>Global Dark Theme (<code>/simulation</code>)</strong> — Synchronized dark navy 3D sky, Zelos dark Blockly blocks, colored <code>BẬT/TẮT</code> HUD chips, and expanded Console drawer.</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/images/oscilloscope-dual-axis.png" width="430" alt="4-Channel Oscilloscope with Dual-Axis Channel 4" />
      <br />
      <sub><strong>4-Channel Oscilloscope (<code>/simulation</code> Charts)</strong> — Live threshold guides and dual-axis Channel 4 separating digital 0/1 step waves from continuous Power (W).</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/images/sync-bridge.png" width="430" alt="Unified Parent Web to Station Sync Bridge and Channels 1-8" />
      <br />
      <sub><strong>Data Sync &amp; Channels 1–8 (<code>/middleware</code>)</strong> — Collapsible MQTT broker bar (HiveMQ/LAN), grouped Sensor &amp; Output channels with live readings, and dynamic Topic/Key sync.</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/images/learning-topics.png" width="430" alt="THCS Natural Sciences Knowledge Hub & Quick Quiz" />
      <br />
      <sub><strong>THCS Natural Sciences Hub (<code>/learning-topics</code>)</strong> — 4 single-row KHTN science cards with equal expanded heights and a 4-question interactive Quick Quiz.</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>📱 View Mobile Layout Capture (390×844 Responsive Bottom Sheet)</strong></summary>
<br />
<img src="./docs/images/mobile-responsive.png" width="260" alt="Responsive Mobile Layout at 390x844" />
<br />
<sub><strong>Mobile View (<code>390×844</code>)</strong> — Zero horizontal overflow with 3D dust visualization and sticky bottom sheet drawer.</sub>
</details>

</div>

---

## 🏗️ System Architecture & Tech Stack

### Technology Stack

| Layer | Technologies & Key Libraries | Purpose |
| :--- | :--- | :--- |
| **Frontend UI & Graphics** | Vanilla JS (ESM), Vite `^7.3.8`, Three.js `^0.187.0`, Global Light/Dark CSS + 49 SVG Icons, Web Audio API (`/sounds/siren.wav`) | Two-web SPA (`/dioramas` & `/simulation`), high-contrast 3D station & GLB loader, siren synthesis/playback, mobile bottom sheet |
| **Visual Coding & Sandbox** | Blockly `^13.5.0` (`zelos` renderer), Web Workers (`simWorker.js`), HTML5 Canvas | Scratch-style 6-category block editor, Python-to-JS compiler with line tracing & Vietnamese error diagnostics, 60 Hz physics sandbox, 4-channel oscilloscope |
| **Backend & Real-Time IoT** | Node.js `>=20`, Express `^4.21.2`, Aedes `^0.51.3`, MQTT.js `^5.10.4`, Multer `^1.4.5`, Zod `^3.24.2` | REST API, Server-Sent Events (`/api/devices/events`), embedded MQTT broker (`stem/<mac>/...`), virtual ESP32 hardware loop, `.glb` uploads |
| **Database & ORM** | PostgreSQL `18.6` (`@embedded-postgres/windows-x64` / `pg`), Prisma ORM `^6.5.0` | Persistent local DB cluster (`server/data/pgdata/`), schema migrations, idempotent seeding, run history & telemetry storage |
| **Testing & QA** | Vitest `^3.0.0`, Supertest `^7.0.0`, Playwright Core `^1.65.1` | Unit/service/API/MQTT integration suites (`25/25`), headless Chromium WebGL E2E checks, 30-student concurrency benchmark |

### Data-Flow Architecture

```text
+-----------------------------------------------------------------------+
| Browser SPA (Vite / Three.js 3D / Blockly Zelos / Web Worker Python)  |
|   ├── /dioramas ───────► REST API + EventSource (/api/devices/events) |
|   └── /simulation ─────► Closed-Loop Web Worker (env ◄► code ◄► 3D)   |
+-----------------------------+-----------------------------+-----------+
                              | HTTP/JSON + SSE             | MQTT/TCP
                              ▼                             ▼
+---------------------------------------+     +-------------------------+
| Express Server (server/src/app.js)    |     | Embedded Aedes Broker   |
|   ├── Zod Validation & Rule Engine    |◄───►| (topics: stem/<mac>/..) |
|   ├── Port/Calibration Services       |     +------------+------------+
|   └── Prisma Client ──────────────────┼───┐              │
+---------------------------------------+   │              ▼
                                            ▼     +---------------------+
                             +------------------+ | Virtual ESP32 Fleet |
                             | PostgreSQL 18.6  | | (STEM-ENV-01)       |
                             | server/data/pg   | +---------------------+
                             +------------------+
```

### Project Directory Structure

```text
.
├── docs/
│   └── images/                 # 9 up-to-date UI, 3D, Console, oscilloscope, sync & QA captures
├── public/
│   ├── favicon.svg             # Custom Trạm Quan Trắc STEM monitoring-tower tab icon
│   ├── yoolab-logo.svg         # Shared YooLab brand logo (adaptive Light/Dark header)
│   └── sounds/siren.wav        # Preloaded WAV audio asset for buzzer alarm playback
├── server/
│   ├── index.js                # Unified Express + MQTT + Virtual ESP32 + Prisma entrypoint
│   ├── data/                   # Persistent local PostgreSQL cluster & broker config (gitignored)
│   ├── uploads/                # User-uploaded .glb 3D model storage
│   ├── prisma/
│   │   ├── schema.prisma       # 11 PostgreSQL models & enums (Diorama, Gateway, Device, ...)
│   │   ├── seed.js             # Idempotent Scenario #11 & STEM learning-topic seeder
│   │   └── migrations/         # Versioned SQL migrations
│   ├── src/
│   │   ├── api/                # REST endpoints (catalog, devices, dioramas, gateways, middleware)
│   │   ├── db/                 # Managed local PostgreSQL bootstrap & lifecycle utility
│   │   ├── mqtt/               # Aedes embedded broker, MQTT-to-DB/SSE bridge & Web-mẹ adapter
│   │   ├── rules/              # Declarative automation rule evaluator with hysteresis
│   │   ├── services/           # Exclusive-port allocator & ADC voltage calibration
│   │   ├── sse/                # Server-Sent Events hub & heartbeat broadcaster
│   │   └── virtual/            # Stateful VirtualGateway & room environmental physics
│   └── tests/
│       ├── fixtures/
│       │   └── realworld_dummy_data.json  # H1–H10 hypotheses, 24h school-day trace & load profile
│       ├── benchmark.realworld.mjs        # 30-student API/SSE + Chromium real-world benchmark
│       ├── phase1.seed.test.js            # Schema & idempotent seeding tests
│       ├── phase2.services.test.js        # Calibration & rule-engine unit tests
│       ├── phase3.api.test.js             # Express + Supertest API & .glb cascade tests
│       ├── phase45.mqtt.test.js           # Embedded Aedes MQTT soak & ACK timeout tests
│       ├── phase6.sim.test.js             # Transpiler, line-error, Console event & chatter tests
│       ├── phase7.middleware.mqtt.test.js # Merged 1-packet /infor (10s) & dynamic key MQTT tests
│       └── phase6.e2e.mjs                 # Playwright Web 1 + Web 2 + restart persistence E2E
├── src/
│   ├── main.js                 # Client-side SPA router, global theme toggle & shell navigation
│   ├── theme.js                # Persistent Light/Dark theme store & DOM subscriber
│   ├── style.css               # Design tokens, Light/Dark palettes, Console drawer & Scratch CSS
│   ├── icons.js                # Reusable SVG icon registry (49+ icons)
│   ├── api/client.js           # Fetch wrappers & auto-reconnecting SSE client
│   ├── audio/sirenAudio.js     # Web Audio + HTMLAudioElement buzzer loop with fade-out & volume
│   ├── data/
│   │   ├── scenario11.js       # Hardware metadata, AQI formulas, LCD formatting & starter code
│   │   └── stemScienceContent.js # THCS KHTN science topics & 4-question interactive quick quiz
│   ├── dioramas/               # Web 1 views (Station hub, 3D viewer, sync bridge, topics, ports)
│   ├── scene/station3d.js      # Three.js high-contrast weather station, particles & fan easing
│   ├── sim/                    # Python-to-JS compiler, 16-float frame layout & Web Worker
│   └── simulation/             # Web 2 views (Studio shell, Blockly Zelos editor, Console, 4-ch scope)
├── index.html
├── package.json
├── vite.config.js
└── vitest.config.js
```

---

## 🧪 Testing & Quality Assurance

Quality is verified continuously across four automated layers: **Vitest unit/integration suites (`6/6` files, `25/25` tests)**, **Playwright WebGL End-to-End tests**, **PostgreSQL server-restart persistence checks**, and a **30-student Real-World Hypothesis & Performance Benchmark** (`npm run test:bench`).

### Key Test Cases Summary

| Test ID | Suite / Layer | Scenario Verified | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **P1-SEED** | `phase1.seed.test.js` | Repeated seeding runs on PostgreSQL 18.6 | 8 Scenario #11 devices, 5 THCS topics, idempotent without data loss | `PASS` |
| **P2-RULE** | `phase2.services.test.js` | Port conflict guards, ADC calibration & hysteresis rules | Exclusive `AI/DI/DO` conflicts blocked; shared `I2C`/`1-Wire` allowed | `PASS` |
| **P3-API** | `phase3.api.test.js` | REST contract (`/templates`, `.glb` upload/delete cascade) | Zero pricing/CSV leaks; `.glb` cascading cleanup verified via Supertest | `PASS` |
| **P45-MQTT** | `phase45.mqtt.test.js` | Embedded Aedes closed-loop spike & `drop_ack` timeout | `STEM-ENV-01` toggles `DO1/DO2/DO3`, recovers clean, enforces ACK timeouts | `PASS` |
| **P6-SIM** | `phase6.sim.test.js` | Transpiler scoping, Vietnamese line errors, Console events & 10s Fan chatter | Exact `Dòng X` syntax/runtime errors, state-change events, hysteresis scrubbing | `PASS` |
| **P7-MQTT** | `phase7.middleware.mqtt.test.js` | Merged 1-packet `/infor` (10s heartbeat), dynamic `key` via `/config`, `/scan`, `/set`, LWT | 1 merged JSON array on `stem/device/{id}/infor`, custom keys accepted, `0` individual spam | `PASS` |
| **E2E-FULL** | `phase6.e2e.mjs` | Live Chromium Web 1 + Web 2 (3-step Learning Loop, 4-card uniform-height KHTN hub + Quiz, Console jump-to-line, infinite-loop Stop, restart) | Zero `pageerror`s, synced controls, `Nộp bài` `100/100`, DB runs survive restart | `PASS` |
| **BENCH-H1..10** | `benchmark.realworld.mjs` | Hypotheses (`H1–H10`), 24h school trace & 30-student API/SSE/Chromium load | `24/24` trace matches, `0%` API errors, `15/15` SSE fan-out, `0 px` overflow | `PASS` |

<details>
<summary><strong>📊 Measured Benchmark Metrics (<code>npm run test:bench</code> — Latest Run)</strong></summary>

- **Hypotheses & Classroom Trace**:
  - `H1`–`H6` (Clean baseline, crowded CO₂, chalk PM2.5, midday heat, severe pollution, 4 strict `>` boundary checks): **100% pass**
  - `H7` Auto 60s full run & clean recovery: **`100/100`**, `3,606` frames computed in **`44.66 ms`** (Node) / **`858.8 ms`** (Browser `Nộp bài` Web Worker)
  - `H8`–`H10` Custom Scratch thresholds + invalid `danger <= warn` rejection, API HTTP 400 validation (`6/6`), & manual-mode Fan scrubbing + hysteresis recovery (`PM2.5 -> 79.1`, `Fan=0`): **100% pass**
  - `24/24` school-day telemetry trace: **100% match** in `463.9 ms`
- **Backend HTTP & SSE Concurrency (`30` concurrent requests/endpoint, `0` errors)**:
  - `GET /api/dioramas`: `p50 = 63.52 ms` | `p95 = 85.76 ms` | `332.1 req/s`
  - `GET /api/templates`: `p50 = 38.46 ms` | `p95 = 47.71 ms` | `620.0 req/s`
  - `GET /api/learning-topics`: `p50 = 52.15 ms` | `p95 = 58.81 ms` | `475.5 req/s`
  - `POST /api/dioramas/:id/stimuli`: `p50 = 78.88 ms` | `p95 = 81.36 ms` | `339.7 req/s`
  - `POST /api/scenarios/:id/runs`: `p50 = 88.84 ms` | `p95 = 90.08 ms` | `308.7 req/s`
  - `15` concurrent `/api/devices/events` SSE streams: **15/15 delivered in `p95 = 60.29 ms` (`max = 106.54 ms`)**
- **Playwright Chromium Route Load & Layout**:
  - `/simulation` Desktop (`1280×800`): `Load = 2,827.2 ms` | `Interactive = 2,897.9 ms` | `Overflow = 0 px`
  - `/simulation` Mobile (`390×844`): `Load = 1,825.4 ms` | `Interactive = 1,894.0 ms` | `Overflow = 0 px`
  - `/learning-topics`: `Load = 254.0 ms` | `Interactive = 332.7 ms` | `Overflow = 0 px`
  - `/diorama-templates`: `Load = 328.0 ms` | `Interactive = 435.7 ms` | `Overflow = 0 px`

</details>

### Running the Test Suite

```bash
# Run all Vitest unit, integration, API, MQTT & simulation tests (6 files, 25 tests)
npm test

# Run individual phase test files
npm run test:phase1    # Prisma schema & idempotent seeding
npm run test:phase2    # Services, calibration & rule engine
npm run test:phase3    # REST API & SSE contract + .glb cleanup
npm run test:phase45   # Embedded Aedes MQTT broker & Virtual ESP32 soak tests
npm run test:phase6    # Python transpiler, line errors, Console events & chatter

# Build frontend & run full Playwright E2E + server restart verification
npm run build && npm run test:e2e

# Run 30-student real-world hypothesis verification & load benchmark
npm run test:bench
```

<div align="center">
  <img src="./docs/images/test-results.png" width="840" alt="Automated Test & Benchmark Execution Results" />
  <br />
  <sub><em>Verified results across <code>npm run build</code>, <code>npm test</code> (6/6 suites, 25/25 tests), <code>npm run test:e2e</code>, and live HiveMQ Public Broker verification.</em></sub>
</div>

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** `>= 20.0.0` and **npm**
- **Google Chrome** or **Microsoft Edge** installed locally *(required only for running Playwright Chromium tests: `test:e2e` and `test:bench`)*
- *No external PostgreSQL, Redis, or MQTT container is required* — local PostgreSQL (`18.6`) and the Aedes MQTT broker are managed automatically inside the repository.

### Installation & Local Launch

```bash
# 1. Clone the repository
git clone https://github.com/khoiminhvule/yootek_prj.git
cd yootek_prj

# 2. Install dependencies
npm install

# 3. Create environment configuration (.env)
cat << 'EOF' > .env
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/stem_iot?schema=public"
PORT=3001
MQTT_PORT=1883
EOF

# 4. Generate Prisma client, apply migrations, and seed Scenario #11 data
npm run db:generate
npm run db:migrate
npm run db:seed
```

### Running the Application

**Development Mode** *(Express API/MQTT/SSE on port `3001` + Vite HMR on port `5173`)*:

```bash
npm run dev
```
Open **`http://localhost:5173/dioramas`** (Digital Twin Hub) or **`http://localhost:5173/simulation`** (Closed-Loop Coding & 3D Studio).

**Production Mode** *(Single unified Express server serving `dist/`, APIs, SSE & MQTT)*:

```bash
npm run build
npm run server
```
Open **`http://localhost:3001/dioramas`** or **`http://localhost:3001/simulation`**.

---

## 🗺️ Current Limitations & Future Roadmap

- [ ] **Physical ESP32 WebSerial & MicroPython Flashing**: Allow students to flash generated code directly from the Coding Studio onto real USB-connected ESP32 boards.
- [ ] **Instructor Analytics Dashboard**: Aggregate live classroom progress, submission scores, and common debugging pitfalls across active lab sessions.
- [ ] **Multi-Scenario Expansion**: Extend the closed-loop 3D + Blockly/Python sandbox beyond Scenario #11 to additional middle-school STEM kits (Smart Greenhouse, Automated Flood Gate).
