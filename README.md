<div align="center">

# 🌿 STEM Environmental Monitoring & IoT Platform

**An interactive 3D Digital Twin, Scratch-style visual coding studio, and embedded MQTT IoT simulator tailored for middle-school (Grades 6–9) STEM classrooms.**

Students wire virtual sensors to an ESP32 controller, program real-time air-quality logic with Scratch blocks or Python, visualize live 4-channel oscilloscope waveforms, and control a 3D monitoring station with zero physical hardware required.

<p>
  <img src="https://img.shields.io/badge/version-0.1.0-0284c7?style=flat-square" alt="Version 0.1.0" />
  <img src="https://img.shields.io/badge/tests-18%2F18%20passing-10b981?style=flat-square" alt="Tests Passing" />
  <img src="https://img.shields.io/badge/E2E%20%26%20Benchmark-Verified-10b981?style=flat-square" alt="E2E Verified" />
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-18.6%20%2B%20Prisma-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Three.js-0.187-000000?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/Blockly-13.5%20(Zelos)-FFAB19?style=flat-square" alt="Blockly" />
  <img src="https://img.shields.io/badge/MQTT-Aedes%20Broker-660066?style=flat-square" alt="MQTT" />
</p>

<br />

<img src="./docs/images/banner.png" width="900" alt="STEM Environmental Monitoring & IoT Platform — Hero Banner" />

<br />
<sub><em>Replace <code>./docs/images/banner.png</code> with a full-width capture of the <code>/simulation</code> studio showing the 3D station alongside Scratch blocks.</em></sub>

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

Hands-on IoT education is often blocked by fragile breadboard wiring, missing sensors, and complex embedded toolchains. This platform solves that by pairing a **full-stack PostgreSQL + MQTT digital twin** with a **browser-based Scratch & Python execution sandbox**, enabling an entire 30-student classroom to build, wire, code, debug, and grade an **Environmental Monitoring Station (Scenario #11)** measuring **PM2.5**, **CO₂**, **Temperature**, and **Humidity**.

### 3D Digital Twin & Hardware Management (`/dioramas`)
- [x] **5-Step Student Learning Hub (`/dioramas`)**: Clean start dashboard featuring a guided journey strip (*Explore → Wire → Program → Test → Evaluate*) and 3-card quick-launch workflow.
- [x] **Procedural & Custom `.glb` 3D Stage (`/dioramas/:id/view`, `/model`)**: Real-time Three.js monitoring station with rotating purifier fan, AQI status LED, audio buzzer, dynamic 16×2 I2C LCD canvas texture, camera presets, and `.glb` mesh/animation binding support.
- [x] **Live MQTT + SSE Synchronization**: Changes to virtual sensor presets or manual device toggles (`DO1` Fan, `DO2` LED, `DO3` Buzzer) stream over embedded Aedes MQTT and update connected browsers within milliseconds via Server-Sent Events (`/api/devices/events`).
- [x] **Automated Blank-Kit Template Builder (`/diorama-templates`)**: Displays the standardized 8-device Scenario #11 hardware list and creates ready-to-wire student stations with one click.
- [x] **Student-Friendly STEM Knowledge Library (`/learning-topics`)**: 5 middle-school topic cards rewritten in accessible everyday Vietnamese with expandable *Structure & Connections* and *Imagine It!* cards plus scientific clarifications (e.g., colorless/odorless CO₂, fan vs. filtration role).
- [x] **Port & Pin Conflict Guard (`/gateways`, `/devices`)**: Enforces exclusive pin allocation (`AI1–AI4`, `DI1–DI8`, `DO1–DO8`) while allowing shared buses (`I2C`, `1-Wire`).

### Scratch-Style Blockly & Python Coding Studio (`/simulation`)
- [x] **Consolidated 4-Tab Workspace**: Unified navigation bar (`Wiring | Coding | Charts | Grading`) with green completion badges (`✓`), *Reset Starter* (`Bài mẫu`), and *Fullscreen Expand* (`Mở rộng`) on a single row.
- [x] **Scratch Block Workspace (`Blockly 13.5` · `zelos` Renderer)**: 6-category Scratch palette (*Events*, *Control*, *Sensors*, *Operators*, *Display*, *Sound*) with hat blocks, nested C-blocks, hexagonal boolean reporters, `ON/OFF` dropdowns, and inline editable numeric/text pills.
- [x] **Single Source of Truth Store (`state.thresholds`)**: Editing any threshold (`PM2.5`, `CO₂`, `Temperature`) or LCD greeting directly inside a Scratch block immediately updates the oscilloscope threshold guides, LCD preview, 3D station (`▶` send action), and auto-generated Python code without an "Apply" button.
- [x] **Inline Block Validation & Execution Glow**: Highlights invalid configurations (`Danger <= Warning`) with a red SVG border, block warning badge, and alert banner, while illuminating active blocks live as frames execute.
- [x] **Interactive Python Mode & 60 Hz Web Worker Sandbox**: Dual-mode toggle with an interactive Vietnamese line-by-line Python explainer (`#python-code-explainer`), quick scenario presets, manual sliders/randomizer, and a 60-second time-series simulation mode.

### Real-Time 4-Channel Oscilloscope & Auto-Grading
- [x] **Clean Multi-Channel Scope**: Single-row 3-chip channel filter (`All | PM2.5 & CO₂ | Temp & Actuators`), unified idle prompt banner, and live dashed threshold pills synced from Blockly.
- [x] **Dual-Axis Channel 4**: Plots crisp digital `0/1` step square waves (*Fan*, *LED*, *Buzzer*) on the left Y-axis alongside continuous Power (`W`) on an independent right Y-axis.
- [x] **4-Criteria Automated Rubric (`/simulation` Grading Tab)**: Automatically scores student programs (`0–100`), persists run history (`ScenarioRun`) in PostgreSQL, and surfaces actionable debugging hints.

---

## 🖼️ Screenshots & Live Demo

> Drop matching screenshots into `./docs/images/` using the standardized paths below to activate the full visual gallery on GitHub.

<div align="center">

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/images/home-dioramas.png" width="430" alt="Dioramas 3D Station Dashboard" />
      <br />
      <sub><strong>Station Hub (<code>/dioramas</code>)</strong> — 5-step STEM journey strip, quick-launch cards, and live SSE station overview.</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/images/station-3d-live.png" width="430" alt="3D Weather Station Live Telemetry & MQTT View" />
      <br />
      <sub><strong>3D Digital Twin (<code>/dioramas/:id/view</code>)</strong> — Interactive Three.js station reacting live to MQTT/SSE sensor spikes.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/images/simulation-scratch-blockly.png" width="430" alt="Scratch-Style Blockly Simulation Studio" />
      <br />
      <sub><strong>Coding Studio (<code>/simulation</code>)</strong> — Consolidated 4-tab bar with Scratch C-blocks, hexagonal conditions, and inline LCD controls.</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/images/oscilloscope-dual-axis.png" width="430" alt="4-Channel Oscilloscope with Dual-Axis Channel 4" />
      <br />
      <sub><strong>Oscilloscope Tab</strong> — Real-time PM2.5/CO₂ guides and Channel 4 separating digital 0/1 step waves from Power (W).</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>📸 View Additional UI Captures (Inline Block Validation &amp; Mobile 390×844 Sheet)</strong></summary>
<br />
<table>
  <tr>
    <td align="center" width="55%">
      <img src="./docs/images/simulation-validation-error.png" width="460" alt="Inline Scratch Block Validation Warning" />
      <br />
      <sub><strong>Inline Block Validation</strong> — Red outline and alert banner triggered immediately when <code>Danger &lt;= Warning</code>.</sub>
    </td>
    <td align="center" width="45%">
      <img src="./docs/images/mobile-responsive.png" width="240" alt="Responsive Mobile Bottom Sheet at 390x844" />
      <br />
      <sub><strong>Mobile View (<code>390×844</code>)</strong> — Zero horizontal overflow with bottom-sheet tabs and Blockly canvas.</sub>
    </td>
  </tr>
</table>
</details>

</div>

---

## 🏗️ System Architecture & Tech Stack

### Technology Stack

| Layer | Technologies & Key Libraries | Purpose |
| :--- | :--- | :--- |
| **Frontend UI & Graphics** | Vanilla JS (ESM), Vite `^7.3.8`, Three.js `^0.187.0`, Custom WCAG AA CSS + 47 SVG Icons | Single-page two-web app (`/dioramas` & `/simulation`), 3D station renderer, GLTF/GLB loader, responsive Mobile bottom sheet |
| **Visual Coding & Sandbox** | Blockly `^13.5.0` (`zelos` renderer), Web Workers (`simWorker.js`), HTML5 Canvas | Scratch-style 6-category block editor, custom Python transpiler & line explainer, isolated 60 Hz frame simulation, 4-channel oscilloscope |
| **Backend & Real-Time IoT** | Node.js `>=20`, Express `^4.21.2`, Aedes `^0.51.3`, MQTT.js `^5.10.4`, Multer `^1.4.5`, Zod `^3.24.2` | REST API, Server-Sent Events (`/api/devices/events`), embedded MQTT broker (`stem/<mac>/...`), virtual ESP32 hardware loop, `.glb` uploads |
| **Database & ORM** | PostgreSQL `18.6` (`@embedded-postgres/windows-x64` / `pg`), Prisma ORM `^6.5.0` | Persistent local DB cluster (`server/data/pgdata/`), schema migrations, idempotent seeding, run history & telemetry storage |
| **Testing & QA** | Vitest `^3.0.0`, Supertest `^7.0.0`, Playwright Core `^1.65.1` | Unit/service/API/MQTT integration suites, headless Chromium WebGL E2E checks, 30-student classroom concurrency benchmark |

### Data-Flow Architecture

```text
+-----------------------------------------------------------------------+
| Browser SPA (Vite / Three.js 3D / Blockly Zelos / Web Worker Python)  |
|   ├── /dioramas ───────► REST API + EventSource (/api/devices/events) |
|   └── /simulation ─────► Sandboxed Web Worker (16-float 60Hz frames)  |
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
├── .agents/                    # Workspace automation rules & session state checkpoints
├── docs/                       # Architecture specs, plans, sanitized research & README assets
│   ├── images/                 # Screenshot placeholders referenced in README.md
│   ├── plans/                  # Implementation, architecture & bug-audit documentation
│   ├── research/               # Sanitized hardware/curriculum specifications
│   └── rules/                  # Human-readable rule & session state mirrors
├── server/
│   ├── index.js                # Unified Express + MQTT + Virtual ESP32 + Prisma entrypoint
│   ├── data/                   # Persistent local PostgreSQL cluster (pgdata/, gitignored)
│   ├── uploads/                # User-uploaded .glb 3D model storage
│   ├── prisma/
│   │   ├── schema.prisma       # 11 PostgreSQL models & enums (Diorama, Gateway, Device, ...)
│   │   ├── seed.js             # Idempotent Scenario #11 & STEM learning-topic seeder
│   │   └── migrations/         # Versioned SQL migrations
│   ├── src/
│   │   ├── api/                # REST endpoints (catalog, devices, dioramas, gateways)
│   │   ├── db/                 # Managed local PostgreSQL bootstrap & lifecycle utility
│   │   ├── mqtt/               # Aedes embedded broker, MQTT-to-DB/SSE bridge, topics
│   │   ├── rules/              # Declarative automation rule evaluator with hysteresis
│   │   ├── services/           # Exclusive-port allocator & ADC voltage calibration
│   │   ├── sse/                # Server-Sent Events hub & heartbeat broadcaster
│   │   └── virtual/            # Stateful VirtualGateway & room environmental physics
│   └── tests/
│       ├── fixtures/
│       │   └── realworld_dummy_data.json  # H1–H9 hypotheses, 24h school-day trace & load profile
│       ├── benchmark.realworld.mjs        # 30-student API/SSE + Chromium real-world benchmark
│       ├── phase1.seed.test.js            # Schema & idempotent seeding tests
│       ├── phase2.services.test.js        # Calibration & rule-engine unit tests
│       ├── phase3.api.test.js             # Express + Supertest API & .glb cascade tests
│       ├── phase45.mqtt.test.js           # Embedded Aedes MQTT soak & ACK timeout tests
│       ├── phase6.sim.test.js             # Simulation transpiler & 4-objective grading tests
│       └── phase6.e2e.mjs                 # Playwright Web 1 + Web 2 + restart persistence E2E
├── src/
│   ├── main.js                 # Client-side SPA router & shell navigation
│   ├── style.css               # Design tokens, WCAG AA components & Scratch Blockly styling
│   ├── icons.js                # Reusable SVG icon registry (47 icons)
│   ├── api/client.js           # Fetch wrappers & auto-reconnecting SSE client
│   ├── data/scenario11.js      # Hardware metadata, AQI formulas, LCD formatting & starter code
│   ├── dioramas/               # Web 1 views (Station hub, 3D viewer, templates, topics, ports)
│   ├── scene/station3d.js      # Three.js procedural weather station & GLB animation runtime
│   ├── sim/                    # Python-to-JS compiler, 16-float frame layout & Web Worker
│   └── simulation/             # Web 2 views (Studio shell, Scratch Blockly editor, 4-ch scope)
├── index.html
├── package.json
├── vite.config.js
└── vitest.config.js
```

---

## 🧪 Testing & Quality Assurance

Quality is continuously verified across four layers: **Vitest unit/integration tests (`5/5` files, `18/18` passing)**, **Playwright WebGL End-to-End tests**, **database restart persistence checks**, and an automated **30-student Real-World Hypothesis & Performance Benchmark** (`npm run test:bench`).

### Key Test Cases Summary

| Test ID | Suite / Layer | Scenario Verified | Expected Result | Status |
| :--- | :--- | :--- | :--- | :---: |
| **P1-SEED** | `phase1.seed.test.js` | Repeated seeding runs on PostgreSQL 18.6 | 8 Scenario #11 devices, 5 THCS topics, idempotent without data loss | `PASS` |
| **P2-RULE** | `phase2.services.test.js` | Port conflict guards, ADC calibration & hysteresis rules | Exclusive `AI/DI/DO` conflicts blocked; shared `I2C`/`1-Wire` allowed | `PASS` |
| **P3-API** | `phase3.api.test.js` | REST contract (`/templates`, `.glb` upload/delete cascade) | Zero pricing/CSV leaks; `.glb` cascading cleanup verified via Supertest | `PASS` |
| **P45-MQTT** | `phase45.mqtt.test.js` | Embedded Aedes closed-loop spike & `drop_ack` timeout | `STEM-ENV-01` toggles `DO1/DO2/DO3`, recovers clean, enforces ACK timeouts | `PASS` |
| **P6-SIM** | `phase6.sim.test.js` | Python floor division, port remapping, 60s starter program | `3,600+` 60 Hz frames, `100/100` score, custom LCD line & recovery `0/0/0` | `PASS` |
| **E2E-FULL** | `phase6.e2e.mjs` | Live Chromium Web 1 + Web 2 (`4 tabs`, Blockly errors, restart) | Zero `pageerror`s, inline LCD/validation sync, DB runs survive restart | `PASS` |
| **BENCH-H1..9** | `benchmark.realworld.mjs` | Hypothetical extremes (`H1–H9`), 24h school trace & 30-student load | `24/24` trace matches, `0%` API errors, `15/15` SSE fan-out `<= 71 ms` | `PASS` |

<details>
<summary><strong>📊 Measured Real-World Benchmark Metrics (<code>npm run test:bench</code> — 30 Concurrent Students)</strong></summary>

- **Hypotheses & Classroom Trace**:
  - `H1`–`H6` (Clean air, crowded CO₂, chalk PM2.5, midday heat `34.5 °C`, hazardous spike, 4 strict `>` boundary checks): **100% pass**
  - `H7` Auto 60s full run & clean recovery: **`100/100`**, `3,630` frames computed in **`17.68 ms`** (Node) / **`734.5 ms`** (Browser Web Worker)
  - `H8` Custom Scratch thresholds + invalid `danger <= warn` check & `H9` invalid API sensor rejection (`HTTP 400`): **100% pass**
  - `24/24` school-day telemetry trace (`07:00–16:50` across classroom, lab, schoolyard): **100% match** in `191.6 ms`
- **Backend HTTP & SSE Concurrency (`30` concurrent requests/endpoint, `0` errors)**:
  - `GET /api/dioramas`: `p50 = 35.59 ms` | `p95 = 38.84 ms` | `749.3 req/s`
  - `GET /api/templates`: `p50 = 24.49 ms` | `p95 = 27.38 ms` | `1,047.7 req/s`
  - `GET /api/learning-topics`: `p50 = 29.18 ms` | `p95 = 32.74 ms` | `887.6 req/s`
  - `POST /api/dioramas/:id/stimuli`: `p50 = 57.06 ms` | `p95 = 60.42 ms` | `468.1 req/s`
  - `POST /api/scenarios/:id/runs`: `p50 = 54.10 ms` | `p95 = 55.83 ms` | `504.5 req/s`
  - `15` concurrent `/api/devices/events` SSE streams: **15/15 delivered in `p95 = 42.41 ms` (`max = 70.89 ms`)**
- **Playwright Chromium Route Load & Layout**:
  - `/simulation` Desktop (`1280×800`): `Load = 1,820.7 ms` | `Interactive = 1,856.4 ms` | `Overflow = 0 px`
  - `/simulation` Mobile (`390×844`): `Load = 907.5 ms` | `Interactive = 938.7 ms` | `Overflow = 0 px`
  - `/diorama-templates`: `Load = 302.3 ms` | `Interactive = 424.5 ms` | `Overflow = 0 px`

</details>

### Running the Test Suite

```bash
# Run all Vitest unit, integration, API, MQTT & simulation tests (5 files, 18 tests)
npm test

# Run individual phase test files
npm run test:phase1    # Prisma schema & idempotent seeding
npm run test:phase2    # Services, calibration & rule engine
npm run test:phase3    # REST API & SSE contract + .glb cleanup
npm run test:phase45   # Embedded Aedes MQTT broker & Virtual ESP32 soak tests
npm run test:phase6    # Python transpiler & 4-objective grading

# Build frontend & run full Playwright E2E + server restart verification
npm run build && npm run test:e2e

# Run 30-student real-world hypothesis verification & load benchmark
npm run test:bench
```

<div align="center">
  <img src="./docs/images/test-results.png" width="760" alt="Automated Test & Benchmark Execution Results" />
  <br />
  <sub><em>Placeholder for terminal output of <code>npm test</code> and <code>npm run test:bench</code> (<code>./docs/images/test-results.png</code>).</em></sub>
</div>

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** `>= 20.0.0` (verified on `v24.14.1`) and **npm**
- **Google Chrome** or **Microsoft Edge** installed locally *(required only for running Playwright Chromium tests: `test:e2e` and `test:bench`)*
- *No external PostgreSQL, Redis, or MQTT container is required* — local PostgreSQL (`18.6`) and the Aedes MQTT broker are managed automatically inside the repository.

### Installation & Local Launch

```bash
# 1. Clone the repository
git clone https://github.com/<your-org>/stem-monitoring-iot-platform.git
cd stem-monitoring-iot-platform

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
Open **`http://localhost:5173/dioramas`** (Digital Twin Hub) or **`http://localhost:5173/simulation`** (Coding & 3D Studio).

**Production Mode** *(Single unified Express server serving `dist/`, APIs, SSE & MQTT)*:

```bash
npm run build
npm run server
```
Open **`http://localhost:3001/dioramas`** or **`http://localhost:3001/simulation`**.

---

## 🗺️ Current Limitations & Future Roadmap

### Current Limitations
- **Monolithic Frontend Bundle**: `Three.js` and `Blockly` are currently bundled into one entry chunk (`dist/assets/index-*.js` ~`1.68 MB`), which increases initial parse/paint time on uncached visits (e.g., `/dioramas` cold load `~2.86 s`).
- **External Font Stylesheet Blocking**: `index.html` loads Google Fonts synchronously in `<head>`, which can stall initial `load` / selector readiness (`~8.77 s` observed on `/learning-topics` under cold connection conditions) on offline or restricted school networks.
- **Single Seeded Curriculum Scenario**: Currently includes one complete end-to-end STEM unit (*Scenario #11 — Environmental Monitoring Station*) and executes an educational subset of Python inside the browser Web Worker rather than full CPython.

### Future Roadmap
- [ ] **Route-Level Code Splitting**: Dynamically import `Three.js` and `Blockly` only on `/dioramas/:id/view` and `/simulation` to cut cold JS payload by `>65%`.
- [ ] **Self-Hosted Fonts & Offline PWA Assets**: Bundle `Be Vietnam Pro` and `JetBrains Mono` locally inside `src/assets/fonts/` for zero external network blocking in school computer labs.
- [ ] **Multi-Scenario STEM Curriculum Pack**: Expand templates & virtual environments to cover Smart Greenhouse Irrigation (`PUMP`, `MIST`), Solar Microgrid (`SOLAR`), and Classroom Lighting (`LIGHT`).
- [ ] **Physical ESP32 WebSerial & MicroPython Flashing**: Allow students to flash generated code directly from the Coding Studio onto real USB-connected ESP32 boards.
- [ ] **Instructor Analytics Dashboard**: Aggregate live classroom progress, submission scores, and common debugging pitfalls across active lab sessions.
