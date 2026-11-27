# Bug Audit & Fix Plan

A full audit of the backend (`server/`), frontend (`src/`), simulation engine (`src/sim/`), 3D scene (`src/scene/`), and tooling (`package.json`, `.vscode/launch.json`) identified **18 confirmed bugs** grouped into 4 priority tiers below, followed by an incremental fix and regression-testing plan.

---

## 1. Confirmed Bugs

### Tier 1 — High Severity (Broken Features / Severe UX Disruption)

| ID | Area | Location | Bug & Impact |
| :-: | :--- | :--- | :--- |
| **B1** | Port Occupancy UI | [helpers.js](../../server/src/api/helpers.js#L8-L19), [gatewaysView.js](../../src/dioramas/gatewaysView.js#L309-L316), [devicesView.js](../../src/dioramas/devicesView.js#L453-L458) | `buildUsedPortsMap()` returns `{ deviceId, deviceName, attrKey }`, but both `/gateways/:id` and `/devices/:id` read `info.label` (`undefined`). All occupied port labels render blank in the UI. |
| **B2** | Web 1 SSE Re-render Storm | [dioramaList.js](../../src/dioramas/dioramaList.js#L211-L212), [dioramaDetail.js](../../src/dioramas/dioramaDetail.js#L277-L285), [devicesView.js](../../src/dioramas/devicesView.js#L566-L573), [gatewaysView.js](../../src/dioramas/gatewaysView.js#L225) | Every 2 s Virtual ESP32 telemetry burst emits 4–8 `device.updated` SSE frames. `dioramaList.js` fires 4–8 parallel `GET /api/dioramas` requests per tick and replaces `container.innerHTML`, wiping active Create/Template modals. Likewise, `dioramaDetail.js` and `devicesView.js` replace `container.innerHTML` every 2 s, wiping user input & stealing focus in `lcdGreeting`, `Cấu hình port`, `LCD 1602`, and `Giả lập giá trị` forms. |
| **B3** | Ephemeral Sensor Simulation | [devices.js](../../server/src/api/devices.js#L389-L435) | `POST /api/devices/:id/simulate` writes attributes directly to PostgreSQL without calling `mqttAdapter.sendStimulus(...)` on the Virtual ESP32. Within ≤ 2 s, the next `up/telemetry` tick overwrites the simulated value back to the old environment state. |
| **B4** | Manual LCD Message Immediately Overwritten | [bridge.js](../../server/src/mqtt/bridge.js#L441-L468), [dioramas.js](../../server/src/api/dioramas.js#L356-L380) | `POST /api/devices/:id/lcd` records `"LCD_1602"` in `dState.manualOverrides`, but `handleUpTelemetry()` never checks `!dState.manualOverrides?.has("LCD_1602")` before dispatching `autolcd_*`, erasing manual LCD messages 20 ms after sending. Meanwhile, updating `lcdGreeting` via `PATCH /api/dioramas/:id` should clear `"LCD_1602"` from `manualOverrides` so live metrics continue rendering with the new greeting. |
| **B5** | Cross-Diorama SSE Leakage | [dioramaModelView.js](../../src/dioramas/dioramaModelView.js#L632-L646), [simClient.js](../../src/sim/simClient.js#L125-L148) | SSE `telemetry` handlers in `/dioramas/:id/view` and `LiveMqttRun` (plus `device.updated` in `LiveMqttRun`) do not filter by the active diorama's `gatewayId`s / `deviceId`s. When multiple dioramas exist, telemetry from other gateways corrupts the active 3D view and oscilloscope. |
| **B6** | DI1 Button Pulse Stuck ON Forever | [environment.js](../../server/src/virtual/environment.js#L120-L129), [VirtualGateway.js](../../server/src/virtual/VirtualGateway.js#L194-L206) | Clicking **Nhấn nút kiểm tra (DI1)** sets `state.diBits[0] = 1` on the Virtual ESP32 and never releases it back to `0`. `BUTTON` stays stuck at `"Đang nhấn (1)"` and the 3D button remains depressed indefinitely. |

---

### Tier 2 — Medium Severity (Python Transpiler, Grading Accuracy & Hardware Parity)

| ID | Area | Location | Bug & Impact |
| :-: | :--- | :--- | :--- |
| **B7** | Python Transpiler Edge Cases | [pythonEngine.js](../../src/sim/pythonEngine.js#L155-L170), [L260-L290](../../src/sim/pythonEngine.js#L260-L290), [L315-L445](../../src/sim/pythonEngine.js#L315-L445) | Verified reproductions: (a) floor division `10 // 3` compiles to JS `let x = 10 // 3;` (`// 3;` becomes a JS comment, returning `10` instead of `3`); (b) escaped characters in regular strings (`"a\nb"`) are double-escaped by `JSON.stringify(raw)` into `"a\\nb"`; (c) a trailing block header at EOF (`if True:`) emits an unclosed `{` instead of an `IndentationError`. |
| **B8** | Simulation Wiring & Grading Gaps | [pythonEngine.js](../../src/sim/pythonEngine.js#L502-L570) | (a) `AirMonitorWorld.getAiVolts()` hardcodes `AI1=PM2.5, AI2=CO2, AI3=Temp` instead of respecting remapped channels in `cfg.wiring`; (b) objective `o2` passes even if `buzzerOn === true` during the warning band (`100 < pm25 <= 150`), letting a broken script that leaves the buzzer blaring in warning air score `100/100`. |
| **B9** | Virtual Gateway MAC Rename Desync | [gateways.js](../../server/src/api/gateways.js#L118-L145) | `PATCH /api/gateways/:id` changing `macAddress` on a virtual gateway does not stop the old `VirtualGateway` or spawn one for the new MAC. |
| **B10** | `scenarios/:slugOrId/runs` Consistency | [catalog.js](../../server/src/api/catalog.js#L220-L261) | `GET` and `POST /api/scenarios/:id/runs` only match `id` (not `slug`), unlike `GET /api/scenarios/:slugOrId`, and `GET /:id/runs` returns `200 { data: [] }` for nonexistent scenarios instead of `404`. |
| **B11** | Device Toggle / Type Change / PWM Guards | [devices.js](../../server/src/api/devices.js#L136-L247), [VirtualGateway.js](../../server/src/virtual/VirtualGateway.js#L230-L250) | (a) `POST /api/devices/:id/toggle` accepts `SENSOR` devices (e.g. `BUTTON` on `DI1`), sending an invalid `DI` command; (b) `PATCH /api/devices/:id` changing `deviceType` leaves incompatible `PortAssignment` rows attached; (c) `VirtualGateway` rejects `PWM` commands (`UNSUPPORTED`) even though `DEVICE_TYPE_SPECS` allows `PWM` on `FAN`/`LED`/`BUZZER`/`LIGHT`. |
| **B12** | Shared Bus Conflict & Missing `busAddress` | [ports.js](../../server/src/services/ports.js#L199-L250), [bridge.js](../../server/src/mqtt/bridge.js#L501-L535), [devicesView.js](../../src/dioramas/devicesView.js#L402) | (a) Duplicate non-null `(gatewayId, portKind, portIndex, busAddress)` (e.g. two `I2C` devices on `0x27`) bypasses `assertPortFree` and crashes PostgreSQL with `P2002` (`500`) instead of `409 PORT_CONFLICT`; (b) `assignPort` omits `busAddress` in `down/port`; (c) `/devices/:id` defaults `portIndex` input to `1` even when `I2C`/`ONEWIRE` (which requires `0`) is preselected. |
| **B13** | Diorama Binding 500s & Orphaned `.glb` Files | [dioramas.js](../../server/src/api/dioramas.js#L507-L695), [dioramaModelView.js](../../src/dioramas/dioramaModelView.js#L473-L480) | (a) Replacing a `.glb` upload via `POST /api/dioramas/:id/model` leaves the old `.glb` file orphaned on disk in `server/uploads/`; (b) JSON `{ modelUrl }` does not validate URL scheme (`http://`, `https://`, `/uploads/`) or `.glb` extension; (c) `PUT /bindings`, `/animations`, `/topics` throw unhandled Prisma `P2003` (`500`) on invalid foreign IDs instead of `404`; (d) `unbindObject` / `unbindAnimation` clicks in `/model` lack `try/catch`. |

---

### Tier 3 — Low Severity (3D Polish, Performance & Developer Tooling)

| ID | Area | Location | Bug & Impact |
| :-: | :--- | :--- | :--- |
| **B14** | 3D Highlight, DO LED Mapping & XSS Hardening | [station3d.js](../../src/scene/station3d.js#L128-L133), [L592](../../src/scene/station3d.js#L592), [L614-L618](../../src/scene/station3d.js#L614-L618) | (a) `syncDeviceBindings()` hardcodes `DO1/DO2/DO3` LEDs instead of reading each actuator's `attributeMapping`; (b) `highlightObject()` never calls `#applyGlbBindings()` and does not highlight procedural station groups; (c) `#mountFallbackNotice()` interpolates unescaped `reason` into `innerHTML`. |
| **B15** | Studio Fast-Run DOM & Canvas Thrash | [studioView.js](../../src/simulation/studioView.js#L121-L150) | During max-speed runs (`speed = 0`), `updateObjectivesSidebar()` rewrites `innerHTML` ~600 times in 50 ms even when `objectivesMask` hasn't changed, and `oscilloscope.draw()` redraws even when Tab 4 is not mounted. |
| **B16** | Undeclared `dotenv` Dependency | [package.json](../../package.json), [server/index.js](../../server/index.js#L1), [seed.js](../../server/prisma/seed.js#L1) | `import "dotenv/config"` works only because `dotenv` happens to be hoisted in `node_modules` by a transitive dependency; it is missing from `package.json` `dependencies`. |
| **B17** | Fragile `isMain` & Unsafe `postmaster.pid` Cleanup | [server/index.js](../../server/index.js#L71), [postgresServer.js](../../server/src/db/postgresServer.js#L150-L157) | (a) `server/index.js` checks `process.argv[1]?.endsWith("server/index.js")` instead of canonical `pathToFileURL(resolve(process.argv[1])).href === import.meta.url`; (b) `postgresServer.js` unlinks `postmaster.pid` whenever `isPortOpen` is false without checking whether the PID recorded on line 1 is actually dead. |
| **B18** | Outdated VS Code Launch URL | [.vscode/launch.json](../../.vscode/launch.json#L11) | Launch config points to `http://localhost:8080`, whereas Vite runs on `5173` and Express runs on `3001`. |

---

## 2. Step-by-Step Fix Plan

### Group 1 — Backend API, MQTT & Virtual ESP32 Fixes (`B1`, `B3`, `B4`, `B6`, `B9`–`B13`, `B16`, `B17`)

1. **`package.json` & `.vscode/launch.json`** (`B16`, `B18`):
   - Add `dotenv` to `dependencies` in `package.json`.
   - Update `.vscode/launch.json` with two configurations: Vite Dev (`http://localhost:5173/dioramas`) and Production Server (`http://localhost:3001/dioramas`).
2. **`server/index.js` & `server/src/db/postgresServer.js`** (`B17`):
   - Replace `isMain` in `server/index.js` with `Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href`.
   - In `postgresServer.js`, inspect line 1 of `postmaster.pid` and probe with `process.kill(pid, 0)`; only remove `postmaster.pid` if the PID is dead (`ESRCH`) before calling `pg_ctl start`.
3. **`server/src/api/helpers.js`** (`B1`):
   - Include both `deviceName` and `label: p.device?.name ?? null` in `buildUsedPortsMap()` so existing tests and REST spec stay backwards-compatible.
4. **`server/src/virtual/environment.js` & `server/src/virtual/VirtualGateway.js`** (`B6`, `B11`):
   - In `environment.js`: add `pwmValues` (`[0, 0]`) and auto-release transient `buttonPress` (`diBits[0] = 0`) after 500 ms (or on next `step()` / short timer in `VirtualGateway.js` publishing updated `up/telemetry`).
   - In `VirtualGateway.js`: support `target.kind === "PWM"` (`index` 1..2) alongside `DO` and `I2C`.
5. **`server/src/mqtt/bridge.js`** (`B4`, `B12`):
   - Respect `!dState.manualOverrides?.has("LCD_1602")` before dispatching autonomous `autolcd_*` updates in `handleUpTelemetry()`.
   - Add `clearManualOverride(dioramaId, deviceType)` on the bridge so `PATCH /api/dioramas/:id` (`lcdGreeting` update) clears `"LCD_1602"` manual override while `POST /api/devices/:id/lcd` sets it.
   - Include `busAddress` in `down/port` payload inside `assignPort()`.
6. **`server/src/services/ports.js`** (`B12`):
   - In `assertPortFree()`, also check for duplicate non-null `(gatewayId, portKind, portIndex, busAddress)` (e.g. two `I2C` devices on `0x27`) and throw `409 PORT_CONFLICT` cleanly instead of letting Prisma throw `P2002`.
7. **`server/src/api/devices.js`, `gateways.js`, `dioramas.js`, `catalog.js`** (`B3`, `B4`, `B9`–`B13`):
   - `devices.js`:
     - In `POST /:id/simulate`: when `mqttAdapter?.isLiveMqtt && mqttAdapter?.sendStimulus`, dispatch `down/sim` to the Virtual ESP32 in addition to updating DB/SSE so simulated sensor values persist across ticks.
     - In `POST /:id/toggle`: reject `device.kind !== "ACTUATOR"` with `422 NOT_CONTROLLABLE`.
     - In `PATCH /:id`: if `body.deviceType` changes and existing `PortAssignment` rows violate the new type's `allowedPortKinds`/`allowedAttrs`, clear incompatible ports (or reject with `409` if ports are still bound — clearing incompatible ports and re-syncing `attributeMapping` keeps UX smooth).
   - `gateways.js`:
     - In `PATCH /:id`: when `macAddress` changes on a virtual gateway, call `unregisterVirtualGateway(existing.macAddress)` and `registerVirtualGateway(updated)`.
   - `dioramas.js`:
     - In `PATCH /:id`: call `mqttAdapter.clearManualOverride?.(existing.id, "LCD_1602")` when `lcdGreeting` is updated.
     - In `POST /:id/model`: validate JSON `modelUrl` starts with `/uploads/` or `http(s)://` and ends with `.glb`; delete the previous `/uploads/*.glb` file on disk when replaced.
     - In `PUT /:id/bindings/:objectName`, `PUT /:id/animations/:clipName`, `PUT /:id/topics/:objectName`: verify parent `diorama`, `device`, or `topic` exists (returning `404 NOT_FOUND` instead of Prisma `P2003` `500`).
   - `catalog.js`:
     - Update `POST /:id/runs` and `GET /:id/runs` to resolve scenario by `OR: [{ id }, { slug }]` and return `404 NOT_FOUND` if missing.

---

### Group 2 — Frontend Web 1 UX & SSE Stability Fixes (`B1`, `B2`, `B5`, `B12`, `B13`, `B14`)

1. **Prevent SSE from wiping active forms & modals (`B2`)**:
   - `src/dioramas/dioramaList.js`: debounce `device.updated` reloads (e.g. 500 ms) AND skip `load()`/`render()` while `modalMode !== null` (reload cleanly when modal closes); even better, render the list grid inside a dedicated `#dioramas-grid` container separate from `#modal-root`!
   - `src/dioramas/dioramaDetail.js`: separate static forms (`lcdGreeting`, `attach-gateway`) from the live `#devices-grid` / `#gateways-table` DOM containers so SSE `device.updated` only patches `#devices-grid` without touching the `lcdGreeting` input!
   - `src/dioramas/devicesView.js`: in `renderDeviceDetail`, separate the live status/attributes/control card (`#device-live-panel`) from the static `Cấu hình port` / `LCD` / `Giả lập` forms so SSE `device.updated` updates status & attributes without wiping user form inputs! Also auto-switch `portIndex` to `0` whenever `portKind` is `I2C`/`ONEWIRE`/`SPI` (`B12`), and read `info.deviceName ?? info.label` (`B1`).
   - `src/dioramas/gatewaysView.js`: read `info.deviceName ?? info.label` (`B1`), and mount the `"Thêm Gateway"` modal in a separate `#gw-modal-root` so `gateway.updated` SSE reloads never wipe the open modal (`B2`).
2. **Scope SSE events to active diorama (`B5`)**:
   - `src/dioramas/dioramaModelView.js`: extract `gatewayIds = new Set(viewData.devices.map(d => d.gatewayId))` (and include `gateways` IDs from `/view` if empty) and ignore `telemetry` frames whose `payload.gatewayId` is not in `gatewayIds`. Also wrap `unbindObject`/`unbindAnimation` in `try/catch` with `showToast` (`B13`).
   - `src/sim/simClient.js` (`LiveMqttRun`): store `allowedGatewayIds` and `allowedDeviceIds` from `dioramasApi.getView(this.dioramaId)` and ignore SSE frames from other dioramas.
3. **3D Viewer fixes (`B14`)**:
   - `src/scene/station3d.js`:
     - Escape `reason` in `#mountFallbackNotice()`.
     - Derive `doMask` / `diMask` in `syncDeviceBindings()` from each device's `attributeMapping` (`DO1..DO8`, `DI1..DI8`) with fallback to defaults.
     - Trigger `#applyGlbBindings()` inside `highlightObject()`, and add subtle emissive highlight for selected procedural sub-groups (`Station_*`) in `/model` mode.

---

### Group 3 — Simulation Engine & Web 2 Studio Fixes (`B7`, `B8`, `B15`)

1. **`src/sim/pythonEngine.js`** (`B7`, `B8`):
   - Transpile Python floor division `//` via a clean binary-expression pass (`Math.floor((a) / (b))`) so `10 // 3 === 3` and `(a + b) // 2` work accurately.
   - Fix `maskStrings()` for regular Python strings so Python escape sequences (`\n`, `\t`, `\"`, `\'`, `\\`) are preserved rather than double-escaped by `JSON.stringify()`.
   - At the end of `compileStudentPython()`, if `expectIndent === true`, throw a clear Vietnamese `IndentationError` instead of emitting an unclosed `{`.
   - Respect `cfg.wiring` inside `AirMonitorWorld.getAiVolts()` so `doc_ai(pin)` reflects the student's actual AI channel assignments.
   - Tighten objective `o2` check to require `fanOn && ledOn && !buzzerOn` when `(pm25 > 100 || co2 > 1000) && pm25 <= 150 && co2 <= 1500` so false buzzer alarms fail `o2`.
2. **`src/simulation/studioView.js`** (`B15`):
   - Only call `updateObjectivesSidebar()` when `objectivesMask` actually changes (`nextMask !== prevMask`).
   - Only trigger `oscilloscope.draw()` when canvases are attached (when Tab 4 is active); still record data points in `oscilloscope.points` so switching to Tab 4 renders the full trace instantly.

---

### Group 4 — Automated Regression Tests & Full Verification

1. **Expand Vitest suites** (`server/tests/phase2.services.test.js`, `phase3.api.test.js`, `phase45.mqtt.test.js`, `phase6.sim.test.js`):
   - Add tests for: `usedPorts` having both `deviceName` & `label`; `POST /devices/:id/simulate` persisting across VirtualGateway ticks; `POST /devices/:id/lcd` surviving autonomous ticks; `DI1` button auto-release; `PATCH /gateways/:id` MAC rename; `GET/POST /scenarios/:slug/runs` + 404; `POST /devices/:id/toggle` rejecting `SENSOR`; `PWM` command ACK; duplicate `I2C` `0x27` returning `409 PORT_CONFLICT`; binding invalid IDs returning `404`; replacing `.glb` deleting old file; Python `//`, `\n` string escapes, trailing `if:` error, remapped `AI` wiring, and `o2` rejecting false buzzer alarm.
2. **Run full verification**:
   - `npm run build` (0 errors)
   - `npm test` (all Vitest suites green)
   - `npm run test:e2e` (headless Chrome E2E covering `/dioramas`, `/gateways/:id` port names, `/devices/:id` form survival during SSE ticks, `/simulation`, and PostgreSQL restart persistence)
   - Update `.agents/session_state.md` after completion.
