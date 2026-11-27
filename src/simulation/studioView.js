import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  formatTimeAgo,
  showToast
} from "../api/client.js";
import {
  CONTROLLERS,
  DEFAULT_STARTER_BLOCKS,
  DEFAULT_STARTER_PYTHON,
  DEFAULT_WIRING,
  SCENARIO_11_BOM,
  SCENARIO_11_SLUG,
  WIRING_SLOTS,
  aqiBadgeMeta,
  blocksToPython,
  computeAqi,
  formatLcd1602Lines,
  validateWiring
} from "../data/scenario11.js";
import { StationScene3D } from "../scene/station3d.js";
import { F, FRAME_STRIDE } from "../sim/frameLayout.js";
import { LiveMqttRun, WorkerSimRun } from "../sim/simClient.js";
import { mountBlocklyEditor } from "./blocklyEditor.js";
import { OscilloscopePanel } from "./oscilloscope.js";

export function renderSimulationStudio(container) {
  const urlParams = new URLSearchParams(window.location.search);
  let targetDioramaId = urlParams.get("dioramaId") || "";

  let scenario = null;
  let dioramas = [];
  let runsHistory = [];
  let scene3d = null;
  let cleanupBlockly = null;
  let activeTab = "code"; // "wiring" | "code" | "config" | "charts" | "grading"
  let editorSubMode = "python"; // "blockly" | "python"
  let execMode = "worker"; // "worker" | "live"
  let running = false;
  let speed = 1;
  let audioEnabled = false;
  let audioCtx = null;
  let lastBeepMs = 0;
  let lastRenderedObjMask = -1;

  const state = {
    controllerId: CONTROLLERS[0].id,
    wiring: { ...DEFAULT_WIRING },
    lcdGreeting: "Tram Quan Trac",
    envMode: "manual",
    manualSensors: {
      pm25: 38.5,
      co2: 520,
      temp: 27.8,
      humidity: 64
    },
    blocks: { ...DEFAULT_STARTER_BLOCKS },
    pythonCode: DEFAULT_STARTER_PYTHON,
    objectivesMask: 0,
    latestSummary: null,
    serialLines: [],
    latestFrame: {
      t: 0,
      pm25: 38.5,
      co2: 520,
      temp: 27.8,
      humidity: 64,
      aqi: 39,
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      diMask: 0,
      doMask: 0,
      aiVolts: [0.25, 0.09, 1.83],
      lcdLines: ["Tram Quan Trac  ", "PM:38 CO2:520   "]
    }
  };

  const SENSOR_BOUNDS = {
    pm25: [0, 500],
    co2: [400, 5000],
    temp: [0, 50],
    humidity: [20, 100]
  };

  const oscilloscope = new OscilloscopePanel();

  const workerRunner = new WorkerSimRun({
    onFrames: handleRunnerFrames,
    onSerial: handleRunnerSerial,
    onDone: handleRunnerDone,
    onError: (msg) => {
      running = false;
      updatePlaybackControls();
      showToast(msg || "Lỗi chạy mô phỏng.", "error");
    }
  });

  let liveRunner = null;

  function maybePlayBuzzer(buzzerOn) {
    if (!audioEnabled || !buzzerOn) return;
    const now = performance.now();
    if (now - lastBeepMs < 650) return;
    lastBeepMs = now;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "square";
      osc.frequency.value = 1760;
      gain.gain.value = 0.03;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.14);
    } catch {
      // ignore audio context block
    }
  }

  function applyFrameToUi(frame, lcdLines) {
    state.latestFrame = {
      t: frame[F.T],
      pm25: frame[F.PM25],
      co2: frame[F.CO2],
      temp: frame[F.TEMP_C],
      humidity: frame[F.HUM_PCT],
      aqi: frame[F.AQI],
      fanOn: frame[F.FAN_SPEED] > 0.5,
      ledOn: frame[F.LED_ON] > 0.5,
      buzzerOn: frame[F.BUZZER_ON] > 0.5,
      diMask: frame[F.DI_MASK],
      doMask: frame[F.DO_MASK],
      aiVolts: [frame[F.AI1_V], frame[F.AI2_V], frame[F.AI3_V]],
      lcdLines: lcdLines || state.latestFrame.lcdLines
    };
    const nextMask = frame[F.OBJECTIVES_MASK] | state.objectivesMask;
    const maskChanged = nextMask !== lastRenderedObjMask;
    state.objectivesMask = nextMask;

    scene3d?.updateState({
      pm25: state.latestFrame.pm25,
      co2: state.latestFrame.co2,
      temp: state.latestFrame.temp,
      humidity: state.latestFrame.humidity,
      aqi: state.latestFrame.aqi,
      fanOn: state.latestFrame.fanOn,
      ledOn: state.latestFrame.ledOn,
      buzzerOn: state.latestFrame.buzzerOn,
      diMask: state.latestFrame.diMask,
      doMask: state.latestFrame.doMask,
      aiVolts: state.latestFrame.aiVolts,
      lcdLines: state.latestFrame.lcdLines
    });

    maybePlayBuzzer(state.latestFrame.buzzerOn);
    updateHudAndLcd();
    if (maskChanged) {
      lastRenderedObjMask = nextMask;
      updateObjectivesSidebar();
    }
  }

  function handleRunnerFrames(flatView, count, lcdLines) {
    if (count <= 0) return;
    const lastOffset = (count - 1) * FRAME_STRIDE;
    const lastFrame = flatView.subarray(lastOffset, lastOffset + FRAME_STRIDE);
    applyFrameToUi(lastFrame, lcdLines);
    oscilloscope.pushFrames(flatView, count);
    updateScrubberRange();
  }

  function handleRunnerSerial(t, text) {
    const line = `[${Number(t).toFixed(1).padStart(5, " ")}s] ${text}`;
    state.serialLines.push(line);
    if (state.serialLines.length > 250) state.serialLines.shift();
    const consoleEl = document.getElementById("studio-serial");
    if (consoleEl) {
      consoleEl.textContent = state.serialLines.join("\n");
      consoleEl.scrollTop = consoleEl.scrollHeight;
    }
  }

  async function handleRunnerDone(summary) {
    running = false;
    state.latestSummary = summary;
    for (let i = 0; i < (summary?.results?.length || 0); i++) {
      if (summary.results[i].passed) state.objectivesMask |= 1 << i;
    }
    lastRenderedObjMask = state.objectivesMask;
    updatePlaybackControls();
    updateObjectivesSidebar();
    if (activeTab === "grading") renderRightTabBody();

    if (state.envMode === "auto" && scenario?.id && summary) {
      try {
        await catalogApi.createRun(scenario.id, {
          dioramaId: targetDioramaId || null,
          source: execMode === "live" ? "LIVE" : "SIMULATION",
          passed: summary.passed,
          score: summary.score,
          result: { objectives: summary.results, kpis: summary.kpis }
        });
        const runsRes = await catalogApi.listRuns(scenario.id);
        runsHistory = runsRes.data || [];
        if (activeTab === "grading") renderRightTabBody();
      } catch {
        // non-fatal if offline
      }
    }

    if (state.envMode === "auto") {
      showToast(
        summary?.passed
          ? `Hoàn thành xuất sắc! Điểm: ${summary.score}/100 (4/4 mục tiêu đạt)`
          : `Kết thúc mô phỏng — Điểm: ${summary?.score ?? 0}/100`,
        summary?.passed ? "success" : "warn"
      );
    } else {
      showToast("Đã hoàn tất lượt chạy mô phỏng theo thông số cảm biến tự chọn.", "info");
    }
  }

  function renderShell() {
    container.innerHTML = `
      <div class="studio-grid">
        <!-- LEFT PANEL: Mission & Objectives -->
        <aside class="studio-left">
          <div class="row-wrap" style="justify-content:space-between;margin-bottom:0.5rem">
            <span class="badge badge-on">THCS · KHTN 6–9</span>
            <a class="btn btn-sm" href="/dioramas" data-link>🏛 Sa bàn</a>
          </div>
          <h2 style="margin:0 0 0.35rem;font-size:1.05rem" id="studio-mission-title">
            Trạm quan trắc môi trường
          </h2>
          <p style="font-size:0.8rem;color:var(--text-muted);margin:0 0 0.75rem" id="studio-mission-story">
            Đọc bụi mịn PM2.5, CO₂, Nhiệt độ, Độ ẩm; hiển thị lên LCD 1602 và tự động điều khiển Quạt (DO1), Đèn AQI (DO2), Còi (DO3).
          </p>

          <div class="field" style="margin-bottom:0.75rem">
            <label>Chế độ thực thi</label>
            <select class="select" id="studio-exec-mode">
              <option value="worker">⚡ Mô phỏng Offline (60 Hz Worker)</option>
              <option value="live">🌐 Chạy trực tiếp trên Sa bàn MQTT</option>
            </select>
          </div>

          <div class="field" style="margin-bottom:0.85rem" id="studio-diorama-picker-wrap">
            <label>Sa bàn liên kết</label>
            <select class="select" id="studio-diorama-select"></select>
          </div>

          <h3 class="card-title" style="font-size:0.88rem;margin-bottom:0.45rem">🎯 Mục tiêu chấm điểm (4 tiêu chí)</h3>
          <div id="studio-objectives" style="display:flex;flex-direction:column;gap:0.45rem"></div>
        </aside>

        <!-- CENTER PANEL: 3D Station, LCD, Playback & Stimuli -->
        <main class="studio-col">
          <div class="viewport-box studio-viewport" id="studio-3d-stage">
            <div class="viewport-overlay-top">
              <div class="camera-bar">
                <button class="cam-btn" type="button" data-cam="overview">🏠 Toàn cảnh Trạm</button>
                <button class="cam-btn" type="button" data-cam="lcd">🖥 LCD &amp; Cảm biến</button>
                <button class="cam-btn" type="button" data-cam="board">🔌 Bo mạch ESP32</button>
              </div>
              <span id="studio-aqi-pill" class="aqi-pill aqi-good">AQI 39 · Tốt</span>
            </div>
          </div>

          <div class="hud-strip" id="studio-hud">
            <div class="hud-metric"><div class="hud-label">PM2.5 (AI1)</div><div class="hud-val" id="hud-pm25">38.5 µg/m³</div></div>
            <div class="hud-metric"><div class="hud-label">CO₂ (AI2)</div><div class="hud-val" id="hud-co2">520 ppm</div></div>
            <div class="hud-metric"><div class="hud-label">Nhiệt độ / Độ ẩm</div><div class="hud-val" id="hud-th">27.8°C · 64%</div></div>
            <div class="hud-metric"><div class="hud-label">DO1 / DO2 / DO3</div><div class="hud-val" id="hud-do">0 / 0 / 0</div></div>
            <div class="hud-metric"><div class="hud-label">Thời gian</div><div class="hud-val" id="hud-t">0.0 s</div></div>
          </div>

          <div class="card" style="padding:0.65rem 0.85rem">
            <div class="row-wrap" style="justify-content:space-between;align-items:center">
              <div class="lcd-widget" id="studio-lcd">
                <div class="lcd-line">Tram Quan Trac  </div>
                <div class="lcd-line">PM:38 CO2:520   </div>
              </div>
              <div class="row-wrap" id="studio-playback">
                <button class="btn btn-success" type="button" data-action="run" data-testid="run-sim-btn">▶ Nạp chương trình &amp; Chạy</button>
                <button class="btn btn-danger" type="button" data-action="stop" disabled>⏹ Dừng</button>
                <select class="select" style="width:auto" id="studio-speed" title="Tốc độ mô phỏng">
                  <option value="0.5">0.5×</option>
                  <option value="1" selected>1×</option>
                  <option value="2">2×</option>
                  <option value="4">4×</option>
                  <option value="0">Tức thì (Max)</option>
                </select>
                <button class="btn btn-sm" type="button" data-action="toggle-audio" id="btn-audio-toggle">🔇 Còi tắt</button>
              </div>
            </div>
            <div class="row-wrap" style="margin-top:0.55rem">
              <span style="font-size:0.76rem;color:var(--text-muted);font-weight:600">Tua lại khung hình (60 Hz):</span>
              <input type="range" id="studio-scrubber" min="0" max="0" value="0" style="flex:1" disabled />
              <span class="mono" id="studio-scrubber-label" style="font-size:0.76rem">0 / 0</span>
            </div>
          </div>

          <div class="card" style="padding:0.7rem 0.85rem">
            <div class="card-header" style="margin-bottom:0.45rem;gap:0.4rem">
              <h3 class="card-title" style="font-size:0.88rem">🎛 Thông số cảm biến mô phỏng</h3>
              <div class="row-wrap">
                <button class="btn btn-sm ${state.envMode === "manual" ? "btn-primary" : ""}" type="button" data-env-mode="manual" data-testid="env-mode-manual">🎛 Nhập số tự do</button>
                <button class="btn btn-sm ${state.envMode === "auto" ? "btn-primary" : ""}" type="button" data-env-mode="auto" data-testid="env-mode-auto">📈 Kịch bản tự động 60s</button>
                <button class="btn btn-sm" type="button" data-action="randomize-stim" data-testid="randomize-stim-btn">🎲 Ngẫu nhiên</button>
                <button class="btn btn-sm" type="button" data-action="pulse-di1">🔘 Nhấn DI1</button>
              </div>
            </div>
            <div class="stimuli-grid">
              <div class="slider-card">
                <div class="slider-head">
                  <span>PM2.5 (µg/m³)</span>
                  <input class="input mono" type="number" min="0" max="500" step="0.5" value="${state.manualSensors.pm25}" data-sim-stim-num="pm25" data-testid="stim-num-pm25" style="width:82px;padding:0.15rem 0.35rem;font-size:0.78rem" />
                </div>
                <input type="range" min="0" max="500" step="1" value="${state.manualSensors.pm25}" data-sim-stim="pm25" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span>CO₂ (ppm)</span>
                  <input class="input mono" type="number" min="400" max="5000" step="10" value="${state.manualSensors.co2}" data-sim-stim-num="co2" data-testid="stim-num-co2" style="width:82px;padding:0.15rem 0.35rem;font-size:0.78rem" />
                </div>
                <input type="range" min="400" max="5000" step="10" value="${state.manualSensors.co2}" data-sim-stim="co2" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span>Nhiệt độ (°C)</span>
                  <input class="input mono" type="number" min="0" max="50" step="0.5" value="${state.manualSensors.temp}" data-sim-stim-num="temp" data-testid="stim-num-temp" style="width:82px;padding:0.15rem 0.35rem;font-size:0.78rem" />
                </div>
                <input type="range" min="0" max="50" step="0.5" value="${state.manualSensors.temp}" data-sim-stim="temp" />
              </div>
              <div class="slider-card">
                <div class="slider-head">
                  <span>Độ ẩm (%)</span>
                  <input class="input mono" type="number" min="20" max="100" step="1" value="${state.manualSensors.humidity}" data-sim-stim-num="humidity" data-testid="stim-num-humidity" style="width:82px;padding:0.15rem 0.35rem;font-size:0.78rem" />
                </div>
                <input type="range" min="20" max="100" step="1" value="${state.manualSensors.humidity}" data-sim-stim="humidity" />
              </div>
            </div>
          </div>
        </main>

        <!-- RIGHT PANEL: 5 Tabs -->
        <aside class="studio-right">
          <div class="tab-bar" id="studio-tabs">
            <button class="tab-btn" type="button" data-tab="wiring">1. Đấu nối &amp; Thiết bị</button>
            <button class="tab-btn active" type="button" data-tab="code">2. Lập trình</button>
            <button class="tab-btn" type="button" data-tab="config">3. Ngưỡng &amp; LCD</button>
            <button class="tab-btn" type="button" data-tab="charts">4. Đồ thị &amp; Serial</button>
            <button class="tab-btn" type="button" data-tab="grading">5. Kết quả</button>
          </div>
          <div id="studio-tab-body" style="padding-top:0.75rem"></div>
        </aside>
      </div>
    `;
  }

  function updateHudAndLcd() {
    const f = state.latestFrame;
    const aqi = computeAqi(f.pm25, f.co2);
    const meta = aqiBadgeMeta(aqi.score);

    const pill = document.getElementById("studio-aqi-pill");
    if (pill) {
      pill.className = `aqi-pill ${meta.cls}`;
      pill.textContent = `AQI ${aqi.score} · ${meta.label}`;
    }

    const setEl = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setEl("hud-pm25", `${Number(f.pm25).toFixed(1)} µg/m³`);
    setEl("hud-co2", `${Math.round(f.co2)} ppm`);
    setEl("hud-th", `${Number(f.temp).toFixed(1)}°C · ${Math.round(f.humidity)}%`);
    setEl("hud-do", `${f.fanOn ? 1 : 0} / ${f.ledOn ? 1 : 0} / ${f.buzzerOn ? 1 : 0}`);
    setEl("hud-t", `${Number(f.t).toFixed(1)} s`);

    const lcd = document.getElementById("studio-lcd");
    if (lcd) {
      const l1 = String(f.lcdLines[0] ?? "").slice(0, 16).padEnd(16, " ");
      const l2 = String(f.lcdLines[1] ?? "").slice(0, 16).padEnd(16, " ");
      lcd.innerHTML = `<div class="lcd-line">${escapeHtml(l1)}</div><div class="lcd-line">${escapeHtml(l2)}</div>`;
    }
  }

  function updateObjectivesSidebar() {
    const el = document.getElementById("studio-objectives");
    if (!el) return;
    const objectives = scenario?.objectives || [
      { id: "o1", description: "Đọc PM2.5, CO₂, T/H và cập nhật LCD 1602 (I2C 0x27)" },
      { id: "o2", description: "Bật Quạt (DO1) và Đèn AQI (DO2) khi PM2.5 > 100 hoặc CO₂ > 1000" },
      { id: "o3", description: "Bật Còi (DO3) khi PM2.5 > 150 hoặc CO₂ > 1500" },
      { id: "o4", description: "Tắt Quạt, Đèn, Còi an toàn khi không khí sạch trở lại" }
    ];

    el.innerHTML = objectives
      .map((obj, idx) => {
        const passed = Boolean(state.objectivesMask & (1 << idx));
        const resMatch = state.latestSummary?.results?.find((r) => r.id === obj.id);
        const cls = passed ? "passed" : resMatch && !resMatch.passed ? "failed" : "";
        return `
          <div class="obj-item ${cls}" data-obj-id="${escapeHtml(obj.id)}">
            <strong>${passed ? "✅" : "⬜"} ${escapeHtml(obj.id.toUpperCase())}:</strong>
            ${escapeHtml(obj.description)}
          </div>`;
      })
      .join("");
  }

  function updatePlaybackControls() {
    const runBtn = container.querySelector("[data-action='run']");
    const stopBtn = container.querySelector("[data-action='stop']");
    if (runBtn) runBtn.disabled = running;
    if (stopBtn) stopBtn.disabled = !running;
  }

  function updateScrubberRange() {
    const scrub = document.getElementById("studio-scrubber");
    const lbl = document.getElementById("studio-scrubber-label");
    const total = workerRunner.frames.length;
    if (scrub) {
      scrub.max = String(Math.max(0, total - 1));
      scrub.disabled = total === 0 || running;
      if (running || Number(scrub.value) >= total - 5) {
        scrub.value = String(Math.max(0, total - 1));
      }
    }
    if (lbl) {
      lbl.textContent = `${total > 0 ? Number(scrub?.value || 0) + 1 : 0} / ${total}`;
    }
  }

  function renderRightTabBody() {
    if (cleanupBlockly) {
      cleanupBlockly();
      cleanupBlockly = null;
    }

    const tabBtns = container.querySelectorAll("#studio-tabs .tab-btn");
    for (const btn of tabBtns) {
      btn.classList.toggle("active", btn.dataset.tab === activeTab);
    }

    const body = document.getElementById("studio-tab-body");
    if (!body) return;

    if (activeTab === "wiring") {
      const check = validateWiring(state.wiring);
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.75rem">
          <div class="field">
            <label>Bo mạch điều khiển</label>
            <select class="select" id="wiring-controller">
              ${CONTROLLERS.map(
                (c) => `<option value="${escapeHtml(c.id)}" ${c.id === state.controllerId ? "selected" : ""}>${escapeHtml(c.name)}</option>`
              ).join("")}
            </select>
          </div>

          <div class="alert ${check.valid ? "alert-success" : "alert-error"}" data-testid="wiring-status">
            ${
              check.valid
                ? `✅ Đấu nối hợp lệ — Sẵn sàng nạp chương trình Kịch bản #11.`
                : check.issues.map((i) => `<div>❌ ${escapeHtml(i.msg)}</div>`).join("")
            }
          </div>

          <div style="display:flex;flex-direction:column;gap:0.45rem">
            ${WIRING_SLOTS.map(
              (slot) => `
              <div class="row-wrap" style="justify-content:space-between;background:var(--surface-alt);padding:0.4rem 0.55rem;border-radius:7px">
                <span style="font-size:0.82rem;font-weight:600">${escapeHtml(slot.label)}</span>
                <select class="select mono" style="width:auto;padding:0.25rem 0.5rem" data-wire-slot="${escapeHtml(slot.key)}">
                  ${slot.options
                    .map(
                      (opt) =>
                        `<option value="${escapeHtml(opt)}" ${state.wiring[slot.key] === opt ? "selected" : ""}>${escapeHtml(opt)}</option>`
                    )
                    .join("")}
                </select>
              </div>`
            ).join("")}
          </div>

          <div style="border-top:1px solid var(--border);padding-top:0.65rem">
            <strong style="font-size:0.86rem;display:block;margin-bottom:0.4rem">Danh sách thiết bị Kịch bản #11</strong>
            <div style="font-size:0.78rem;color:var(--text-muted);display:flex;flex-direction:column;gap:0.25rem">
              ${SCENARIO_11_BOM.map((b) => `<div>• ${escapeHtml(b.label)} <span class="port-badge">${escapeHtml(b.signal)}</span></div>`).join("")}
            </div>
          </div>
        </div>
      `;
    } else if (activeTab === "code") {
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.65rem">
          <div class="row-wrap" style="justify-content:space-between">
            <div class="row-wrap">
              <button class="btn btn-sm ${editorSubMode === "blockly" ? "btn-primary" : ""}" type="button" data-code-mode="blockly">🧩 Blockly</button>
              <button class="btn btn-sm ${editorSubMode === "python" ? "btn-primary" : ""}" type="button" data-code-mode="python">🐍 Python</button>
            </div>
            <button class="btn btn-sm" type="button" data-action="reset-python">↺ Mã mẫu #11</button>
          </div>

          <div id="code-editor-pane"></div>
        </div>
      `;
      const pane = document.getElementById("code-editor-pane");
      if (editorSubMode === "blockly") {
        cleanupBlockly = mountBlocklyEditor(pane, {
          state,
          onChange: (nextBlocks, generatedPy) => {
            state.blocks = nextBlocks;
            state.pythonCode = generatedPy;
          }
        });
      } else {
        pane.innerHTML = `<textarea class="code-editor" id="python-code-textarea" data-testid="python-editor" spellcheck="false">${escapeHtml(state.pythonCode)}</textarea>`;
      }
    } else if (activeTab === "config") {
      body.innerHTML = `
        <form class="form-grid" data-form="studio-config">
          <div class="field">
            <label>Lời chào LCD 1602 (CONFIG lcdGreeting)</label>
            <input class="input mono" name="lcdGreeting" data-testid="lcd-greeting-input" maxlength="32" value="${escapeHtml(state.lcdGreeting)}" />
          </div>
          <div class="grid-2">
            <div class="field">
              <label>Ngưỡng PM2.5 Cảnh báo (µg/m³)</label>
              <input class="input mono" type="number" name="pmWarn" value="${state.blocks.pmWarn}" />
            </div>
            <div class="field">
              <label>Ngưỡng PM2.5 Nguy hại (µg/m³)</label>
              <input class="input mono" type="number" name="pmDanger" value="${state.blocks.pmDanger}" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label>Ngưỡng CO₂ Cảnh báo (ppm)</label>
              <input class="input mono" type="number" name="co2Warn" value="${state.blocks.co2Warn}" />
            </div>
            <div class="field">
              <label>Ngưỡng CO₂ Nguy hại (ppm)</label>
              <input class="input mono" type="number" name="co2Danger" value="${state.blocks.co2Danger}" />
            </div>
          </div>
          <div class="field">
            <label>Ngưỡng Nhiệt độ bật quạt (°C)</label>
            <input class="input mono" type="number" step="0.5" name="tempWarn" value="${state.blocks.tempWarn}" />
          </div>
          <div class="row-wrap">
            <button class="btn btn-primary btn-sm" type="submit">Áp dụng vào Mô phỏng &amp; Mã Python</button>
            <button class="btn btn-sm" type="button" data-action="save-greeting-db">💾 Lưu LCD lên Sa bàn MQTT</button>
          </div>
        </form>
      `;
    } else if (activeTab === "charts") {
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.65rem">
          <div class="scope-grid">
            <div class="scope-card"><canvas id="scope-ch1" data-testid="scope-ch1"></canvas></div>
            <div class="scope-card"><canvas id="scope-ch2" data-testid="scope-ch2"></canvas></div>
            <div class="scope-card"><canvas id="scope-ch3" data-testid="scope-ch3"></canvas></div>
            <div class="scope-card"><canvas id="scope-ch4" data-testid="scope-ch4"></canvas></div>
          </div>
          <div>
            <div class="row-wrap" style="justify-content:space-between;margin-bottom:0.25rem">
              <strong style="font-size:0.82rem">🖥 Serial Console (print)</strong>
              <button class="btn btn-sm" type="button" data-action="clear-serial">Xoá log</button>
            </div>
            <div class="serial-console" id="studio-serial" data-testid="serial-console">${escapeHtml(state.serialLines.join("\n") || "Sẵn sàng chạy chương trình Python...")}</div>
          </div>
        </div>
      `;
      oscilloscope.setCanvases({
        ch1: document.getElementById("scope-ch1"),
        ch2: document.getElementById("scope-ch2"),
        ch3: document.getElementById("scope-ch3"),
        ch4: document.getElementById("scope-ch4")
      });
    } else if (activeTab === "grading") {
      const s = state.latestSummary;
      body.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:0.75rem">
          ${
            s
              ? `<div class="alert ${s.passed ? "alert-success" : "alert-warn"}" data-testid="grading-summary">
                  <strong>Điểm đạt được: ${s.score}/100</strong> —
                  ${s.passed ? "Đạt tất cả 4/4 mục tiêu Kịch bản #11!" : "Chưa đạt hết các tiêu chí, hãy kiểm tra lại logic ngưỡng cảnh báo."}
                </div>
                <div class="grid-2" style="gap:0.5rem">
                  <div class="hud-metric"><div class="hud-label">PM2.5 cao nhất</div><div class="hud-val">${s.kpis.peakPm25} µg/m³</div></div>
                  <div class="hud-metric"><div class="hud-label">CO₂ cao nhất</div><div class="hud-val">${s.kpis.peakCo2} ppm</div></div>
                  <div class="hud-metric"><div class="hud-label">Tỉ lệ chạy Quạt (DO1)</div><div class="hud-val">${s.kpis.fanDutyPct}%</div></div>
                  <div class="hud-metric"><div class="hud-label">Số lần cập nhật LCD</div><div class="hud-val">${s.kpis.lcdUpdates}</div></div>
                </div>`
              : `<div class="alert alert-info">Chạy mô phỏng bằng nút <strong>▶ Nạp chương trình &amp; Chạy</strong> để chấm điểm tự động 4 tiêu chí.</div>`
          }

          <div>
            <h3 class="card-title" style="font-size:0.88rem;margin-bottom:0.4rem">📜 Lịch sử lượt chạy (${runsHistory.length})</h3>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Thời gian</th><th>Nguồn</th><th>Điểm</th><th>Kết quả</th></tr></thead>
                <tbody>
                  ${
                    runsHistory.length === 0
                      ? `<tr><td colspan="4" style="color:var(--text-light)">Chưa có lượt chạy nào được lưu.</td></tr>`
                      : runsHistory
                          .slice(0, 10)
                          .map(
                            (r) => `
                          <tr>
                            <td class="mono">${formatTimeAgo(r.finishedAt || r.startedAt)}</td>
                            <td><span class="badge">${escapeHtml(r.source)}</span></td>
                            <td class="mono">${r.score ?? "—"}/100</td>
                            <td><span class="badge ${r.passed ? "badge-on" : "badge-danger"}">${r.passed ? "Đạt" : "Chưa đạt"}</span></td>
                          </tr>`
                          )
                          .join("")
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }
  }

  function updateEnvModeButtons() {
    for (const btn of container.querySelectorAll("[data-env-mode]")) {
      btn.classList.toggle("btn-primary", btn.dataset.envMode === state.envMode);
    }
  }

  function syncSensorInputs(key, val) {
    const rangeEl = container.querySelector(`input[data-sim-stim="${key}"]`);
    const numEl = container.querySelector(`input[data-sim-stim-num="${key}"]`);
    if (rangeEl && document.activeElement !== rangeEl) rangeEl.value = String(val);
    if (numEl && document.activeElement !== numEl) numEl.value = String(val);
  }

  function syncIdlePreviewFromManual() {
    const m = state.manualSensors;
    const aqi = computeAqi(m.pm25, m.co2).score;
    state.latestFrame = {
      ...state.latestFrame,
      pm25: m.pm25,
      co2: m.co2,
      temp: m.temp,
      humidity: m.humidity,
      aqi,
      aiVolts: [
        (m.pm25 / 500) * 3.3,
        ((m.co2 - 400) / 4600) * 3.3,
        (m.temp / 50) * 3.3
      ],
      lcdLines: formatLcd1602Lines({
        lcdGreeting: state.lcdGreeting,
        pm25: m.pm25,
        co2: m.co2,
        temp: m.temp,
        humidity: m.humidity
      })
    };
    scene3d?.updateState({
      pm25: state.latestFrame.pm25,
      co2: state.latestFrame.co2,
      temp: state.latestFrame.temp,
      humidity: state.latestFrame.humidity,
      aqi: state.latestFrame.aqi,
      aiVolts: state.latestFrame.aiVolts,
      lcdLines: state.latestFrame.lcdLines
    });
    updateHudAndLcd();
  }

  function applyManualSensorValue(key, rawVal) {
    const bounds = SENSOR_BOUNDS[key];
    if (!bounds || String(rawVal).trim() === "") return;
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed)) return;
    const val = Math.min(bounds[1], Math.max(bounds[0], parsed));
    state.manualSensors[key] = val;
    state.envMode = "manual";
    updateEnvModeButtons();
    syncSensorInputs(key, val);

    if (running) {
      if (execMode === "worker") {
        workerRunner.injectStimuli({ envMode: "manual", [key]: val });
      } else {
        liveRunner?.injectStimuli({ [key]: val });
      }
    } else {
      syncIdlePreviewFromManual();
    }
  }

  async function startExecution() {
    const wiringCheck = validateWiring(state.wiring);
    if (!wiringCheck.valid) {
      activeTab = "wiring";
      renderRightTabBody();
      showToast("Vui lòng xử lý xung đột cổng đấu nối trước khi chạy.", "error");
      return;
    }

    stopExecution();
    state.serialLines = [];
    state.objectivesMask = 0;
    lastRenderedObjMask = -1;
    state.latestSummary = null;
    oscilloscope.clear();
    updateObjectivesSidebar();

    running = true;
    updatePlaybackControls();

    if (execMode === "worker") {
      workerRunner.start({
        source: state.pythonCode,
        cfg: {
          lcdGreeting: state.lcdGreeting,
          wiring: state.wiring,
          envMode: state.envMode,
          initialValues: { ...state.manualSensors }
        },
        speed
      });
    } else {
      liveRunner = new LiveMqttRun({
        dioramaId: targetDioramaId,
        scenarioId: scenario?.id,
        onFrames: handleRunnerFrames,
        onSerial: handleRunnerSerial,
        onError: (msg) => {
          running = false;
          updatePlaybackControls();
          showToast(msg, "error");
        }
      });
      await liveRunner.start({ lcdGreeting: state.lcdGreeting });
    }
  }

  function stopExecution() {
    workerRunner.stop();
    liveRunner?.stop();
    liveRunner = null;
    running = false;
    updatePlaybackControls();
  }

  const onClick = async (e) => {
    const camBtn = e.target.closest("[data-cam]");
    if (camBtn) {
      scene3d?.setPreset(camBtn.dataset.cam);
      return;
    }

    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      renderRightTabBody();
      return;
    }

    const codeModeBtn = e.target.closest("[data-code-mode]");
    if (codeModeBtn) {
      editorSubMode = codeModeBtn.dataset.codeMode;
      renderRightTabBody();
      return;
    }

    const envModeBtn = e.target.closest("[data-env-mode]");
    if (envModeBtn) {
      state.envMode = envModeBtn.dataset.envMode === "auto" ? "auto" : "manual";
      updateEnvModeButtons();
      if (running) {
        if (execMode === "worker") {
          workerRunner.injectStimuli(
            state.envMode === "auto"
              ? { envMode: "auto", clearOverrides: true }
              : { envMode: "manual", ...state.manualSensors }
          );
        } else if (state.envMode === "manual") {
          await liveRunner?.injectStimuli({ ...state.manualSensors });
        }
      }
      showToast(
        state.envMode === "auto"
          ? "Đã chuyển sang Kịch bản biến thiên tự động 60s."
          : "Đã chuyển sang chế độ Nhập số tự do.",
        "info"
      );
      return;
    }

    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "run") {
      await startExecution();
    } else if (action === "stop") {
      stopExecution();
    } else if (action === "toggle-audio") {
      audioEnabled = !audioEnabled;
      btn.textContent = audioEnabled ? "🔊 Còi bật" : "🔇 Còi tắt";
    } else if (action === "reset-python") {
      state.pythonCode = scenario?.starterPython || DEFAULT_STARTER_PYTHON;
      state.blocks = { ...DEFAULT_STARTER_BLOCKS };
      renderRightTabBody();
      showToast("Đã khôi phục mã Python mẫu Kịch bản #11.", "info");
    } else if (action === "clear-serial") {
      state.serialLines = [];
      const consoleEl = document.getElementById("studio-serial");
      if (consoleEl) consoleEl.textContent = "";
    } else if (action === "pulse-di1") {
      scene3d?.updateState({ buttonPressed: true });
      if (execMode === "worker") workerRunner.injectStimuli({ buttonPress: true });
      else await liveRunner?.injectStimuli({ buttonPress: true });
    } else if (action === "randomize-stim") {
      const next = {
        pm25: Math.round(Math.random() * 320 * 2) / 2,
        co2: Math.round(420 + Math.random() * 1980),
        temp: Math.round((18 + Math.random() * 24) * 2) / 2,
        humidity: Math.round(30 + Math.random() * 60)
      };
      state.manualSensors = next;
      state.envMode = "manual";
      updateEnvModeButtons();
      for (const [k, v] of Object.entries(next)) {
        syncSensorInputs(k, v);
      }
      if (running) {
        if (execMode === "worker") {
          workerRunner.injectStimuli({ envMode: "manual", ...next });
        } else {
          await liveRunner?.injectStimuli({ ...next });
        }
      } else {
        syncIdlePreviewFromManual();
      }
    } else if (action === "save-greeting-db") {
      if (!targetDioramaId) {
        showToast("Không có sa bàn gắn để lưu MQTT.", "warn");
        return;
      }
      try {
        await dioramasApi.patch(targetDioramaId, { lcdGreeting: state.lcdGreeting });
        showToast(`Đã gửi lời chào "${state.lcdGreeting}" lên Sa bàn MQTT.`, "success");
      } catch (err) {
        showToast(err.message || "Không lưu được lên sa bàn.", "error");
      }
    }
  };

  const onInput = (e) => {
    const target = e.target;
    if (target.id === "python-code-textarea") {
      state.pythonCode = target.value;
      return;
    }

    if (target.id === "studio-scrubber") {
      const idx = Number(target.value);
      const item = workerRunner.getFrameAt(idx);
      if (item) {
        applyFrameToUi(item.frame, item.lcdLines);
        const lbl = document.getElementById("studio-scrubber-label");
        if (lbl) lbl.textContent = `${idx + 1} / ${workerRunner.frames.length}`;
      }
      return;
    }

    const stimKey = target.dataset?.simStim || target.dataset?.simStimNum;
    if (stimKey) {
      applyManualSensorValue(stimKey, target.value);
      return;
    }

    const configForm = target.closest("[data-form='studio-config']");
    if (configForm) {
      const fd = new FormData(configForm);
      const greeting = String(fd.get("lcdGreeting") ?? "").trim();
      if (greeting) state.lcdGreeting = greeting;
      const pmWarn = Number(fd.get("pmWarn"));
      const pmDanger = Number(fd.get("pmDanger"));
      const co2Warn = Number(fd.get("co2Warn"));
      const co2Danger = Number(fd.get("co2Danger"));
      const tempWarn = Number(fd.get("tempWarn"));
      state.blocks = {
        ...state.blocks,
        ...(Number.isFinite(pmWarn) && pmWarn >= 0 ? { pmWarn } : {}),
        ...(Number.isFinite(pmDanger) && pmDanger >= 0 ? { pmDanger } : {}),
        ...(Number.isFinite(co2Warn) && co2Warn >= 0 ? { co2Warn } : {}),
        ...(Number.isFinite(co2Danger) && co2Danger >= 0 ? { co2Danger } : {}),
        ...(Number.isFinite(tempWarn) ? { tempWarn } : {})
      };
      state.pythonCode = blocksToPython(state.blocks, { lcdGreeting: state.lcdGreeting });
      return;
    }
  };

  const onChange = (e) => {
    const target = e.target;
    const numKey = target.dataset?.simStimNum;
    if (numKey) {
      applyManualSensorValue(numKey, target.value);
      const clamped = state.manualSensors[numKey];
      if (clamped !== undefined && String(target.value) !== String(clamped)) {
        target.value = String(clamped);
      }
      return;
    }
    if (target.id === "studio-speed") {
      speed = Number(target.value);
      workerRunner.setSpeed(speed);
    } else if (target.id === "studio-exec-mode") {
      stopExecution();
      execMode = target.value;
    } else if (target.id === "studio-diorama-select") {
      targetDioramaId = target.value;
    } else if (target.id === "wiring-controller") {
      state.controllerId = target.value;
    } else if (target.dataset?.wireSlot) {
      state.wiring[target.dataset.wireSlot] = target.value;
      renderRightTabBody();
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (e.target.dataset?.form !== "studio-config") return;
    const fd = new FormData(e.target);
    state.lcdGreeting = String(fd.get("lcdGreeting") || "Tram Quan Trac").trim();
    state.blocks = {
      ...state.blocks,
      pmWarn: Number(fd.get("pmWarn")),
      pmDanger: Number(fd.get("pmDanger")),
      co2Warn: Number(fd.get("co2Warn")),
      co2Danger: Number(fd.get("co2Danger")),
      tempWarn: Number(fd.get("tempWarn"))
    };
    state.pythonCode = blocksToPython(state.blocks, { lcdGreeting: state.lcdGreeting });
    scene3d?.updateState({
      lcdLines: formatLcd1602Lines({
        lcdGreeting: state.lcdGreeting,
        pm25: state.latestFrame.pm25,
        co2: state.latestFrame.co2
      })
    });
    updateHudAndLcd();
    showToast("Đã cập nhật cấu hình ngưỡng & LCD vào chương trình Python.", "success");
  };

  async function initData() {
    try {
      const [scen, dioRes] = await Promise.all([
        catalogApi.getScenario(SCENARIO_11_SLUG),
        dioramasApi.list()
      ]);
      scenario = scen;
      dioramas = dioRes.data || [];
      if (!targetDioramaId && dioramas.length > 0) {
        targetDioramaId = dioramas[0].id;
      }

      if (scenario?.starterPython) {
        state.pythonCode = scenario.starterPython;
      }

      const titleEl = document.getElementById("studio-mission-title");
      const storyEl = document.getElementById("studio-mission-story");
      if (titleEl && scenario?.title) titleEl.textContent = scenario.title;
      if (storyEl && scenario?.learningStory) storyEl.textContent = scenario.learningStory;

      const dioSelect = document.getElementById("studio-diorama-select");
      if (dioSelect) {
        dioSelect.innerHTML =
          dioramas.length === 0
            ? `<option value="">-- Chưa có sa bàn --</option>`
            : dioramas
                .map(
                  (d) =>
                    `<option value="${escapeHtml(d.id)}" ${d.id === targetDioramaId ? "selected" : ""}>${escapeHtml(d.name)}</option>`
                )
                .join("");
        const activeDio = dioramas.find((d) => d.id === targetDioramaId);
        if (activeDio?.lcdGreeting) {
          state.lcdGreeting = activeDio.lcdGreeting;
          state.latestFrame.lcdLines = formatLcd1602Lines({
            lcdGreeting: state.lcdGreeting,
            pm25: state.latestFrame.pm25,
            co2: state.latestFrame.co2
          });
        }
      }

      if (scenario?.id) {
        const runsRes = await catalogApi.listRuns(scenario.id);
        runsHistory = runsRes.data || [];
      }

      updateObjectivesSidebar();
      updateHudAndLcd();
      renderRightTabBody();
    } catch (err) {
      showToast(err.message || "Không tải được dữ liệu Kịch bản #11.", "error");
    }
  }

  renderShell();
  const stage = document.getElementById("studio-3d-stage");
  scene3d = new StationScene3D(stage);

  container.addEventListener("click", onClick);
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("submit", onSubmit);

  updateObjectivesSidebar();
  renderRightTabBody();
  initData();

  return () => {
    stopExecution();
    if (cleanupBlockly) cleanupBlockly();
    scene3d?.dispose();
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    container.removeEventListener("click", onClick);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("submit", onSubmit);
  };
}
