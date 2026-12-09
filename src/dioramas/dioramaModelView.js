import {
  catalogApi,
  dioramasApi,
  escapeHtml,
  showToast,
  sseClient
} from "../api/client.js";
import { aqiBadgeMeta, computeAqi, formatLcd1602Lines } from "../data/scenario11.js";
import { sirenAudio } from "../audio/sirenAudio.js";
import { icon } from "../icons.js";
import { StationScene3D } from "../scene/station3d.js";
import {
  createToggleController,
  formatDeviceSummary,
  isToggleableActuator
} from "./deviceUiHelper.js";

const DEVICE_ICON_MAP = {
  DUST_PM25: "wind",
  CO2_SENSOR: "cloud",
  TEMP_HUMIDITY: "thermometer",
  BUTTON: "circle-dot",
  LCD_1602: "monitor",
  FAN: "wind",
  LED: "alert-triangle",
  BUZZER: "volume-2",
  LIGHT: "zap",
  SCREEN: "monitor",
  PUMP: "droplets",
  MIST: "droplets",
  SOLAR: "zap",
  WIND: "wind"
};

function renderDeviceIcon(deviceType, size = 16) {
  return icon(DEVICE_ICON_MAP[deviceType] || "plug", { size });
}

export function renderDioramaModelView(container, { params, mode = "view" }) {
  const dioramaId = params.id;
  let viewData = null;
  let allTopics = [];
  let scene3d = null;
  let glbMeta = { objectNames: [], clipNames: [] };
  let selectedObjectName = "";
  let activeTopic = null;
  let lcdPage = 0;
  let stationMode = "autonomous";

  // Unified sensor state read by sliders, readouts, LCD, AQI HUD, and 3D station
  const sensors = { pm25: 38.5, co2: 520, temp: 27.8, humidity: 64 };
  const displaySensors = { ...sensors };
  const decreasing = { pm25: false, co2: false, temp: false, humidity: false };
  const dragHoldUntil = { pm25: 0, co2: 0, temp: 0, humidity: 0 };
  let draggingKey = null;
  let smoothRafId = null;

  const toggleCtrl = createToggleController({ onUpdate: updateDynamicSections });

  function isFanCurrentlyOn() {
    const fan = (viewData?.devices || []).find((d) => d.deviceType === "FAN");
    return Boolean(fan?.attributes?.status);
  }

  function applySensorUpdate(key, rawVal, { initial = false, fanOn = isFanCurrentlyOn() } = {}) {
    const nextVal = Number(rawVal);
    if (!Number.isFinite(nextVal)) return;
    if (!initial && (draggingKey === key || Date.now() < dragHoldUntil[key])) return;
    const delta = nextVal - sensors[key];
    if (key in decreasing) {
      if (!fanOn) decreasing[key] = false;
      else if (delta < -0.15) decreasing[key] = true;
      else if (delta > 0.15) decreasing[key] = false;
    }
    sensors[key] = nextVal;
    if (initial) {
      displaySensors[key] = nextVal;
      decreasing[key] = false;
    }
  }

  function syncStimFromDevices({ initial = false } = {}) {
    const devs = viewData?.devices || [];
    const byType = Object.fromEntries(devs.map((d) => [d.deviceType, d]));
    const fanOn = Boolean(byType.FAN?.attributes?.status);
    if (!fanOn) {
      decreasing.pm25 = false;
      decreasing.co2 = false;
      decreasing.temp = false;
    }
    if (byType.DUST_PM25?.attributes?.value !== undefined) {
      applySensorUpdate("pm25", byType.DUST_PM25.attributes.value, { initial, fanOn });
    }
    if (byType.CO2_SENSOR?.attributes?.value !== undefined) {
      applySensorUpdate("co2", byType.CO2_SENSOR.attributes.value, { initial, fanOn });
    }
    if (byType.TEMP_HUMIDITY?.attributes?.temp !== undefined) {
      applySensorUpdate("temp", byType.TEMP_HUMIDITY.attributes.temp, { initial, fanOn });
    }
    if (byType.TEMP_HUMIDITY?.attributes?.humidity !== undefined) {
      applySensorUpdate("humidity", byType.TEMP_HUMIDITY.attributes.humidity, { initial, fanOn });
    }
    if (!initial) ensureSmoothRaf();
  }

  function renderShell() {
    container.innerHTML = `
      <div class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title" id="dio-title">
              ${mode === "view" ? "Trạm Quan Trắc 3D Trực tiếp" : "Cấu hình Mô hình 3D (.GLB) &amp; Liên kết"}
            </h1>
            <p class="page-subtitle">
              ${
                mode === "view"
                  ? "Quan sát trạm 3D trực tiếp, thử mức độ ô nhiễm và nhấn vào thiết bị trên mô hình để xem bài học."
                  : "Tải tệp .GLB tùy chỉnh và liên kết từng bộ phận 3D với thiết bị hoặc bài học STEM."
              }
            </p>
          </div>
          <div class="row-wrap">
            ${
              mode === "view"
                ? `<div class="seg-group" id="live-mode-group" role="group" aria-label="Chế độ hoạt động">
                    <button type="button" class="seg-btn ${stationMode === "autonomous" ? "active" : ""}" data-action="set-station-mode" data-mode="autonomous" style="min-height:40px;display:inline-flex;align-items:center;gap:0.4rem">
                      ${icon("cpu", { size: 15 })}
                      <span>Tự động theo AQI</span>
                    </button>
                    <button type="button" class="seg-btn ${stationMode === "manual" ? "active" : ""}" data-action="set-station-mode" data-mode="manual" style="min-height:40px;display:inline-flex;align-items:center;gap:0.4rem">
                      ${icon("sliders", { size: 15 })}
                      <span>Tự bật / tắt</span>
                    </button>
                  </div>
                  <details class="action-menu">
                    <summary class="btn btn-sm" style="min-height:40px">
                      ${icon("settings", { size: 15 })}
                      <span>Cài đặt</span>
                      ${icon("chevron-down", { size: 14 })}
                    </summary>
                    <div class="action-menu-panel">
                      <a class="action-menu-item" href="/dioramas/${encodeURIComponent(dioramaId)}" data-link style="min-height:40px">
                        ${icon("monitor", { size: 15 })}
                        <span>Đổi lời chào LCD &amp; Chi tiết</span>
                      </a>
                      <a class="action-menu-item" href="/dioramas/${encodeURIComponent(dioramaId)}/model" data-link style="min-height:40px">
                        ${icon("layers", { size: 15 })}
                        <span>Đổi mô hình 3D (.GLB)</span>
                      </a>
                    </div>
                  </details>`
                : `<a class="btn btn-primary" href="/dioramas/${encodeURIComponent(dioramaId)}/view" data-link style="min-height:40px">
                    ${icon("arrow-left", { size: 16 })}
                    <span>Quay lại Trạm 3D</span>
                  </a>`
            }
          </div>
        </div>

        <div class="diorama-view-layout">
          <div style="display:flex;flex-direction:column;gap:0.9rem;min-width:0">
            <div class="viewport-box" id="diorama-3d-stage">
              <div class="viewport-overlay-top">
                <div class="camera-bar">
                  <button class="cam-btn" type="button" data-cam="overview" style="min-height:40px;display:inline-flex;align-items:center;gap:0.35rem">
                    ${icon("camera", { size: 14 })}
                    <span>Quan sát trạm</span>
                  </button>
                  <button class="cam-btn" type="button" data-cam="lcd" style="min-height:40px;display:inline-flex;align-items:center;gap:0.35rem">
                    ${icon("monitor", { size: 14 })}
                    <span>Xem cảm biến &amp; màn hình</span>
                  </button>
                  <button class="cam-btn" type="button" data-cam="board" style="min-height:40px;display:inline-flex;align-items:center;gap:0.35rem">
                    ${icon("cpu", { size: 14 })}
                    <span>Mạch điều khiển</span>
                  </button>
                </div>
                <div class="row-wrap">
                  <span id="live-aqi-pill" class="aqi-pill aqi-good" title="Trạng thái chất lượng không khí mô phỏng (tính từ PM2.5 và CO₂)">AQI: —</span>
                </div>
              </div>
            </div>

            <div class="card" style="padding:0.85rem 1rem">
              <div class="row-wrap" style="justify-content:space-between;align-items:center">
                <div class="row-wrap" style="gap:0.85rem">
                  <div class="lcd-widget" id="live-lcd">
                    <div class="lcd-line">Tram Quan Trac  </div>
                    <div class="lcd-line">PM:38 CO2:520   </div>
                  </div>
                  <div style="font-size:0.88rem;color:var(--text-muted);line-height:1.45">
                    <div style="color:var(--text)"><strong>Màn hình LCD hiển thị tại trạm</strong></div>
                    <div>Nhấn trực tiếp vào các bộ phận trên mô hình 3D để mở kiến thức STEM.</div>
                  </div>
                </div>
                ${
                  mode === "view"
                    ? `<div class="row-wrap" style="gap:0.5rem">
                        <div class="siren-audio-control">
                          <button
                            class="btn btn-sm"
                            type="button"
                            id="live-siren-toggle"
                            data-action="toggle-siren"
                            aria-pressed="${!sirenAudio.getState().muted}"
                          >
                            ${icon(sirenAudio.getState().muted ? "volume-x" : "volume-2", { size: 15 })}
                            <span>${sirenAudio.getState().muted ? "Âm còi: Tắt" : "Âm còi: Bật"}</span>
                          </button>
                          <input
                            type="range"
                            id="live-siren-volume"
                            data-action="siren-volume"
                            min="0"
                            max="100"
                            step="5"
                            value="${sirenAudio.getState().volumePct}"
                            aria-label="Âm lượng còi hú"
                            title="Âm lượng còi hú"
                            class="siren-volume-range"
                          />
                        </div>
                        <button class="btn btn-sm" type="button" data-action="pulse-button" style="min-height:40px">
                          ${icon("circle-dot", { size: 15 })}
                          <span>Đổi trang màn hình</span>
                        </button>
                      </div>`
                    : ""
                }
              </div>
            </div>

            ${
              mode === "view"
                ? `<div class="card">
                    <div class="card-header">
                      <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
                        ${icon("sliders", { size: 18 })}
                        <span>Thử thay đổi môi trường không khí</span>
                      </h2>
                      <div class="row-wrap">
                        <button class="btn btn-sm" type="button" data-preset="clean" style="min-height:40px">
                          ${icon("wind", { size: 15 })}
                          <span>Không khí sạch</span>
                        </button>
                        <button class="btn btn-sm" type="button" data-preset="warn" style="min-height:40px">
                          ${icon("alert-triangle", { size: 15 })}
                          <span>Bụi &amp; CO₂ tăng</span>
                        </button>
                        <button class="btn btn-sm btn-danger" type="button" data-preset="danger" style="min-height:40px">
                          ${icon("alert-octagon", { size: 15 })}
                          <span>Ô nhiễm nguy hại</span>
                        </button>
                      </div>
                    </div>
                    <div class="stimuli-grid">
                      <div class="slider-card">
                        <div class="slider-head">
                          <label for="stim-range-pm25">Bụi mịn PM2.5</label>
                          <span class="row-wrap" style="gap:0.35rem;flex-wrap:nowrap">
                            <span class="scrub-indicator" data-scrub-badge="pm25" hidden>đang giảm ↓</span>
                            <span class="mono" id="val-pm25">38.5 µg/m³</span>
                          </span>
                        </div>
                        <input id="stim-range-pm25" type="range" min="0" max="500" step="0.5" value="38.5" data-stim="pm25" aria-label="Bụi mịn PM2.5" />
                      </div>
                      <div class="slider-card">
                        <div class="slider-head">
                          <label for="stim-range-co2">Khí CO₂</label>
                          <span class="row-wrap" style="gap:0.35rem;flex-wrap:nowrap">
                            <span class="scrub-indicator" data-scrub-badge="co2" hidden>đang giảm ↓</span>
                            <span class="mono" id="val-co2">520 ppm</span>
                          </span>
                        </div>
                        <input id="stim-range-co2" type="range" min="400" max="5000" step="10" value="520" data-stim="co2" aria-label="Khí CO₂" />
                      </div>
                      <div class="slider-card">
                        <div class="slider-head">
                          <label for="stim-range-temp">Nhiệt độ</label>
                          <span class="row-wrap" style="gap:0.35rem;flex-wrap:nowrap">
                            <span class="scrub-indicator" data-scrub-badge="temp" hidden>đang giảm ↓</span>
                            <span class="mono" id="val-temp">27.8 °C</span>
                          </span>
                        </div>
                        <input id="stim-range-temp" type="range" min="0" max="50" step="0.5" value="27.8" data-stim="temp" aria-label="Nhiệt độ" />
                      </div>
                      <div class="slider-card">
                        <div class="slider-head"><label for="stim-range-humidity">Độ ẩm</label><span class="mono" id="val-humidity">64 %RH</span></div>
                        <input id="stim-range-humidity" type="range" min="20" max="100" step="1" value="64" data-stim="humidity" aria-label="Độ ẩm" />
                      </div>
                    </div>
                  </div>`
                : renderModelUploadBox()
            }
          </div>

          <div style="display:flex;flex-direction:column;gap:0.9rem" id="right-sidebar">
            ${mode === "view" ? `<div class="card" id="live-devices-card">Đang tải...</div><div id="topic-drawer"></div>` : `<div id="model-bindings-panel">Đang tải...</div>`}
          </div>
        </div>
      </div>
    `;
  }

  function renderModelUploadBox() {
    return `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("layers", { size: 18 })}
            <span>Tải lên mô hình 3D (.GLB tối đa 50 MB)</span>
          </h2>
          <button class="btn btn-sm btn-danger" type="button" data-action="reset-model" style="min-height:40px">
            ${icon("refresh", { size: 14 })}
            <span>Khôi phục Trạm mặc định</span>
          </button>
        </div>
        <form class="row-wrap" data-form="upload-glb">
          <input class="input" style="flex:1;min-height:40px" type="file" name="file" accept=".glb" required />
          <button class="btn btn-primary" type="submit" style="min-height:40px">
            ${icon("save", { size: 16 })}
            <span>Tải .GLB lên Sa bàn</span>
          </button>
        </form>
        <p style="font-size:0.86rem;color:var(--text-muted);margin:0.55rem 0 0">
          Mặc định dùng mô hình 3D Trạm quan trắc môi trường. Khi tải tệp <code>.glb</code>, hệ thống tự trích xuất danh sách Mesh &amp; AnimationClip để gắn với thiết bị.
        </p>
      </div>
    `;
  }

  function renderSensorControlsAndHud() {
    if (!viewData) return;
    const fanOn = isFanCurrentlyOn();

    // Update HUD & LCD directly from unified displaySensors state
    const aqi = computeAqi(displaySensors.pm25, displaySensors.co2);
    const meta = aqiBadgeMeta(aqi.score);
    const aqiPill = document.getElementById("live-aqi-pill");
    if (aqiPill) {
      aqiPill.className = `aqi-pill ${meta.cls}`;
      aqiPill.textContent = `AQI ${aqi.score} · ${meta.label} (PM2.5 ${Math.round(displaySensors.pm25)} · CO₂ ${Math.round(displaySensors.co2)})`;
    }

    const lcdDev = (viewData.devices || []).find((d) => d.deviceType === "LCD_1602");
    const lcdLines = lcdDev?.attributes?.line1
      ? [lcdDev.attributes.line1, lcdDev.attributes.line2 ?? ""]
      : formatLcd1602Lines({ lcdGreeting: viewData.lcdGreeting, ...displaySensors, page: lcdPage });

    const lcdEl = document.getElementById("live-lcd");
    if (lcdEl) {
      lcdEl.innerHTML = `
        <div class="lcd-line">${escapeHtml(String(lcdLines[0] ?? "").slice(0, 16).padEnd(16, " "))}</div>
        <div class="lcd-line">${escapeHtml(String(lcdLines[1] ?? "").slice(0, 16).padEnd(16, " "))}</div>
      `;
    }

    const setText = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setText("val-pm25", `${displaySensors.pm25.toFixed(1)} µg/m³`);
    setText("val-co2", `${Math.round(displaySensors.co2)} ppm`);
    setText("val-temp", `${displaySensors.temp.toFixed(1)} °C`);
    setText("val-humidity", `${Math.round(displaySensors.humidity)} %RH`);

    for (const [key, val] of Object.entries(displaySensors)) {
      const input = container.querySelector(`input[data-stim="${key}"]`);
      if (input && draggingKey !== key) {
        input.value = String(key === "pm25" || key === "temp" ? Math.round(val * 10) / 10 : Math.round(val));
      }
      const badge = container.querySelector(`[data-scrub-badge="${key}"]`);
      if (badge) {
        const isScrubbing = fanOn && Boolean(decreasing[key]) && draggingKey !== key;
        badge.hidden = !isScrubbing;
      }
    }

    const buzzerDev = (viewData.devices || []).find((d) => d.deviceType === "BUZZER");
    sirenAudio.setBuzzerActive(Boolean(buzzerDev?.attributes?.status));

    scene3d?.updateState({
      pm25: displaySensors.pm25,
      co2: displaySensors.co2,
      temp: displaySensors.temp,
      humidity: displaySensors.humidity,
      aqi: aqi.score
    });
  }

  function ensureSmoothRaf() {
    if (smoothRafId != null) return;
    const tick = () => {
      smoothRafId = null;
      let moving = false;
      for (const key of Object.keys(sensors)) {
        if (draggingKey === key) {
          displaySensors[key] = sensors[key];
          continue;
        }
        const diff = sensors[key] - displaySensors[key];
        if (Math.abs(diff) > 0.08) {
          displaySensors[key] += diff * 0.24;
          moving = true;
        } else {
          displaySensors[key] = sensors[key];
        }
      }
      renderSensorControlsAndHud();
      if (moving) {
        smoothRafId = requestAnimationFrame(tick);
      }
    };
    smoothRafId = requestAnimationFrame(tick);
  }

  function updateDynamicSections() {
    if (!viewData) return;

    const titleEl = document.getElementById("dio-title");
    const backEl = document.getElementById("dio-back-name");
    if (backEl) backEl.textContent = viewData.name;
    if (titleEl) {
      titleEl.textContent =
        mode === "view" ? `${viewData.name} — 3D Trực tiếp` : `${viewData.name} — Cấu hình Mô hình 3D`;
    }

    renderSensorControlsAndHud();

    scene3d?.syncDeviceBindings({
      devices: viewData.devices || [],
      bindings: viewData.bindings || [],
      animationBindings: viewData.animationBindings || []
    });

    if (mode === "view") {
      renderLiveDevicesCard();
      renderTopicDrawer();
    } else {
      renderModelBindingsPanel();
    }
  }

  function renderLiveDevicesCard() {
    const el = document.getElementById("live-devices-card");
    if (!el || !viewData) return;

    const allDevs = viewData.devices || [];
    const sensors = allDevs.filter((d) => d.kind === "SENSOR");
    const actuators = allDevs.filter((d) => isToggleableActuator(d));
    const displays = allDevs.filter((d) => d.kind !== "SENSOR" && !isToggleableActuator(d));

    el.innerHTML = `
      <div class="card-header" style="margin-bottom:0.6rem">
        <h2 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
          ${icon("cpu", { size: 18 })}
          <span>Trạng thái Thiết bị Trạm</span>
        </h2>
        <span class="badge">${allDevs.length} thiết bị</span>
      </div>

      ${
        sensors.length > 0
          ? `<div class="device-section-label" style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--text-muted)">
               ${icon("activity", { size: 14 })}
               <span>Cảm biến đo môi trường</span>
             </div>
             <div class="sensor-mini-grid" style="margin-bottom:0.85rem">
               ${sensors
                 .map(
                   (dev) => `
                 <div class="sensor-mini-card" data-device-row="${escapeHtml(dev.slug || dev.id)}">
                   <div style="font-size:0.84rem;margin-bottom:0.25rem">
                     <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="display:inline-flex;align-items:center;gap:0.35rem">
                       ${renderDeviceIcon(dev.deviceType, 15)}
                       <span>${escapeHtml(dev.name)}</span>
                     </a>
                   </div>
                   <div class="mono" style="font-size:0.88rem;font-weight:700;color:var(--text)">
                     ${formatDeviceSummary(dev)}
                   </div>
                 </div>`
                 )
                 .join("")}
             </div>`
          : ""
      }

      ${
        actuators.length > 0
          ? `<div class="device-section-label" style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--text-muted)">
               ${icon("sliders", { size: 14 })}
               <span>Thiết bị Cảnh báo &amp; Lọc khí</span>
             </div>
             <div style="display:flex;flex-direction:column;gap:0.5rem;margin-bottom:${displays.length > 0 ? "0.85rem" : "0"}">
               ${actuators
                 .map((dev) => {
                   const ui = toggleCtrl.getUiState(dev);
                   return `
                   <div class="actuator-row" data-device-row="${escapeHtml(dev.slug || dev.id)}">
                     <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="font-size:0.88rem;display:inline-flex;align-items:center;gap:0.35rem">
                       ${renderDeviceIcon(dev.deviceType, 15)}
                       <span>${escapeHtml(dev.name)}</span>
                     </a>
                     <div class="row-wrap" style="gap:0.4rem;flex-wrap:nowrap">
                       <span class="badge ${ui.badgeClass}" data-badge-slug="${escapeHtml(dev.slug || dev.id)}">${ui.badgeText}</span>
                       <button class="btn btn-sm ${ui.btnClass || ""}" type="button" data-action="toggle-device" data-dev-id="${escapeHtml(dev.id)}" ${ui.disabled ? "disabled" : ""} style="min-height:40px">
                         ${ui.btnText}
                       </button>
                     </div>
                   </div>`;
                 })
                 .join("")}
             </div>`
          : ""
      }

      ${
        displays.length > 0
          ? `<div class="device-section-label" style="display:inline-flex;align-items:center;gap:0.35rem;color:var(--text-muted)">
               ${icon("monitor", { size: 14 })}
               <span>Hiển thị tại trạm</span>
             </div>
             <div style="display:flex;flex-direction:column;gap:0.45rem">
               ${displays
                 .map(
                   (dev) => `
                 <div class="sensor-mini-card" data-device-row="${escapeHtml(dev.slug || dev.id)}">
                   <div style="font-size:0.85rem;margin-bottom:0.2rem">
                     <a class="subtle-device-link" href="/devices/${encodeURIComponent(dev.id)}" data-link style="display:inline-flex;align-items:center;gap:0.35rem">
                       ${renderDeviceIcon(dev.deviceType, 15)}
                       <span>${escapeHtml(dev.name)}</span>
                     </a>
                   </div>
                   <div class="mono" style="font-size:0.82rem;color:var(--text-muted)">${formatDeviceSummary(dev)}</div>
                 </div>`
                 )
                 .join("")}
             </div>`
          : ""
      }
    `;
  }

  function renderTopicDrawer() {
    const el = document.getElementById("topic-drawer");
    if (!el) return;
    if (!activeTopic) {
      el.innerHTML = `
        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.4rem;display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("book", { size: 17 })}
            <span>Kiến thức STEM 3D</span>
          </h3>
          <p style="font-size:0.88rem;color:var(--text-muted);margin:0;line-height:1.5">
            Nhấn vào cảm biến bụi mịn, CO₂, cảm biến nhiệt độ - độ ẩm, màn hình LCD 1602 hoặc quạt trên mô hình 3D để xem giới thiệu thiết bị.
          </p>
        </div>`;
      return;
    }

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("book", { size: 17 })}
            <span>${escapeHtml(activeTopic.title)}</span>
          </h3>
          <button class="btn btn-sm" type="button" data-action="close-topic" aria-label="Đóng bài học STEM" style="min-height:40px;min-width:40px">
            ${icon("x", { size: 16 })}
          </button>
        </div>
        <p style="font-size:0.9rem;color:var(--text);margin:0 0 0.7rem;line-height:1.5">${escapeHtml(activeTopic.summary || "")}</p>
        ${
          activeTopic.structure
            ? `<div style="font-size:0.86rem;line-height:1.5;margin-bottom:0.7rem;background:var(--surface-alt);border:1px solid var(--border);border-radius:var(--radius-sm);padding:0.65rem 0.75rem">
                <div style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:700;color:var(--text);margin-bottom:0.25rem">
                  ${icon("layers", { size: 15 })}
                  <span>Cấu tạo và kết nối</span>
                </div>
                <div style="white-space:pre-line;color:var(--text-muted)">${escapeHtml(String(activeTopic.structure).replace(/##\s*/g, ""))}</div>
              </div>`
            : ""
        }
        ${
          activeTopic.principle
            ? `<div class="alert alert-info" style="margin-bottom:0.7rem;font-size:0.86rem;line-height:1.5">
                <div style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:700;margin-bottom:0.2rem">
                  ${icon("info", { size: 15 })}
                  <span>Hãy tưởng tượng!</span>
                </div>
                <div>${escapeHtml(activeTopic.principle)}</div>
              </div>`
            : ""
        }
        ${
          (activeTopic.components || []).length > 0
            ? `<div style="font-size:0.86rem;line-height:1.5">
                <div style="display:inline-flex;align-items:center;gap:0.35rem;font-weight:700;color:var(--text)">
                  ${icon("cpu", { size: 15 })}
                  <span>Các bộ phận cần nhận biết</span>
                </div>
                <ul style="margin:0.35rem 0 0;padding-left:1.15rem">
                  ${activeTopic.components
                    .map((c) => `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.description || "")}</li>`)
                    .join("")}
                </ul>
              </div>`
            : ""
        }
      </div>
    `;
  }

  function renderModelBindingsPanel() {
    const el = document.getElementById("model-bindings-panel");
    if (!el || !viewData) return;

    const knownObjects = [
      ...new Set([
        ...glbMeta.objectNames,
        "Station_DustSensor",
        "Station_CO2Sensor",
        "Station_DHT11",
        "Station_Button",
        "Station_LCD1602",
        "Station_PurifierFan",
        "Station_AlertLED",
        "Station_Buzzer",
        ...(viewData.bindings || []).map((b) => b.objectName)
      ])
    ];

    const knownClips = [
      ...new Set([
        ...glbMeta.clipNames,
        "Fan_Spin",
        "AlertLED_Glow",
        "Buzzer_Ring",
        "LCD_Update",
        ...(viewData.animationBindings || []).map((a) => a.clipName)
      ])
    ];

    const devById = Object.fromEntries(viewData.devices.map((d) => [d.id, d]));
    const topicById = Object.fromEntries(allTopics.map((t) => [t.id, t]));

    el.innerHTML = `
      <div class="card" style="margin-bottom:0.85rem">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("plug", { size: 17 })}
            <span>Gắn Mesh 3D → Thiết bị</span>
          </h3>
        </div>
        <form class="form-grid" data-form="bind-object">
          <div class="field">
            <label style="font-size:0.92rem">Tên Node / Mesh 3D ${selectedObjectName ? `(đang chọn: ${escapeHtml(selectedObjectName)})` : ""}</label>
            <select class="select mono" name="objectName" style="min-height:40px">
              ${knownObjects
                .map(
                  (name) =>
                    `<option value="${escapeHtml(name)}" ${name === selectedObjectName ? "selected" : ""}>${escapeHtml(name)}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="field">
            <label style="font-size:0.92rem">Thiết bị điều khiển / hiển thị</label>
            <select class="select" name="deviceId" style="min-height:40px">
              ${viewData.devices.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join("")}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" type="submit" style="min-height:40px">
            ${icon("save", { size: 15 })}
            <span>Lưu liên kết Mesh</span>
          </button>
        </form>

        <div style="margin-top:0.75rem;display:flex;flex-direction:column;gap:0.4rem">
          ${viewData.bindings
            .map(
              (b) => `
            <div class="row-wrap" style="justify-content:space-between;font-size:0.85rem;border-bottom:1px solid var(--border);padding-bottom:0.35rem">
              <span><code class="mono">${escapeHtml(b.objectName)}</code> → ${escapeHtml(devById[b.deviceId]?.name || b.deviceId)}</span>
              <button class="btn btn-sm btn-danger" type="button" data-action="unbind-obj" data-obj="${escapeHtml(b.objectName)}" style="min-height:40px">
                ${icon("trash", { size: 14 })}
                <span>Gỡ</span>
              </button>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="card" style="margin-bottom:0.85rem">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("play", { size: 17 })}
            <span>Gắn AnimationClip → Thiết bị</span>
          </h3>
        </div>
        <form class="form-grid" data-form="bind-anim">
          <div class="field">
            <label style="font-size:0.92rem">Clip Name</label>
            <select class="select mono" name="clipName" style="min-height:40px">
              ${knownClips.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
            </select>
          </div>
          <div class="grid-2">
            <div class="field">
              <label style="font-size:0.92rem">Thiết bị</label>
              <select class="select" name="deviceId" style="min-height:40px">
                ${viewData.devices.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label style="font-size:0.92rem">Trigger</label>
              <select class="select" name="trigger" style="min-height:40px">
                <option value="WHILE_ON">WHILE_ON</option>
                <option value="ON_TURN_ON">ON_TURN_ON</option>
                <option value="ON_TURN_OFF">ON_TURN_OFF</option>
              </select>
            </div>
          </div>
          <button class="btn btn-primary btn-sm" type="submit" style="min-height:40px">
            ${icon("save", { size: 15 })}
            <span>Lưu Animation</span>
          </button>
        </form>
        <div style="margin-top:0.75rem;display:flex;flex-direction:column;gap:0.4rem">
          ${viewData.animationBindings
            .map(
              (a) => `
            <div class="row-wrap" style="justify-content:space-between;font-size:0.85rem;border-bottom:1px solid var(--border);padding-bottom:0.35rem">
              <span><code class="mono">${escapeHtml(a.clipName)}</code> (${escapeHtml(a.trigger)}) → ${escapeHtml(devById[a.deviceId]?.name || a.deviceId)}</span>
              <button class="btn btn-sm btn-danger" type="button" data-action="unbind-anim" data-clip="${escapeHtml(a.clipName)}" style="min-height:40px">
                ${icon("trash", { size: 14 })}
                <span>Gỡ</span>
              </button>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title" style="display:inline-flex;align-items:center;gap:0.45rem">
            ${icon("book", { size: 17 })}
            <span>Gắn Mesh → Bài học STEM</span>
          </h3>
        </div>
        <form class="form-grid" data-form="bind-topic">
          <div class="field">
            <label style="font-size:0.92rem">Mesh 3D</label>
            <select class="select mono" name="objectName" style="min-height:40px">
              ${knownObjects.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label style="font-size:0.92rem">Chủ đề kiến thức</label>
            <select class="select" name="topicId" style="min-height:40px">
              <option value="">-- Gỡ chủ đề --</option>
              ${allTopics.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`).join("")}
            </select>
          </div>
          <button class="btn btn-primary btn-sm" type="submit" style="min-height:40px">
            ${icon("save", { size: 15 })}
            <span>Lưu Chủ đề</span>
          </button>
        </form>
        <div style="margin-top:0.65rem;display:flex;flex-direction:column;gap:0.3rem;font-size:0.84rem">
          ${(viewData.objectTopics || [])
            .map(
              (ot) => `<div><code class="mono">${escapeHtml(ot.objectName)}</code> → ${escapeHtml(topicById[ot.topicId]?.title || ot.topicId)}</div>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  async function loadView({ loadModelIfGlb = false } = {}) {
    try {
      const wasLoaded = Boolean(viewData);
      const requests = [dioramasApi.getView(dioramaId)];
      if (mode === "model" && allTopics.length === 0) {
        requests.push(catalogApi.listTopics());
      }
      const [v, topicsRes] = await Promise.all(requests);
      viewData = v;
      if (topicsRes?.data) allTopics = topicsRes.data;
      syncStimFromDevices({ initial: !wasLoaded });

      if (loadModelIfGlb && viewData.sceneType === "glb" && viewData.modelUrl && scene3d) {
        try {
          glbMeta = await scene3d.loadGlb(viewData.modelUrl);
        } catch (err) {
          showToast(`Không tải được tệp GLB: ${err.message}`, "warn");
        }
      }
      updateDynamicSections();
    } catch (err) {
      showToast(err.message || "Không tải được giao diện 3D sa bàn.", "error");
    }
  }

  let stimTimer = null;
  function queueStimulus(payload) {
    if (stimTimer) clearTimeout(stimTimer);
    stimTimer = setTimeout(async () => {
      try {
        await dioramasApi.sendStimuli(dioramaId, payload);
      } catch (err) {
        showToast(err.message || "Không gửi được giá trị môi trường.", "error");
      }
    }, 90);
  }

  const onClick = async (e) => {
    const camBtn = e.target.closest("[data-cam]");
    if (camBtn) {
      scene3d?.setPreset(camBtn.dataset.cam);
      return;
    }

    const presetBtn = e.target.closest("[data-preset]");
    if (presetBtn) {
      const p = presetBtn.dataset.preset;
      let nextPreset = null;
      if (p === "clean") nextPreset = { pm25: 38.5, co2: 520, temp: 27.8, humidity: 64 };
      else if (p === "warn") nextPreset = { pm25: 125, co2: 1150, temp: 30, humidity: 68 };
      else if (p === "danger") nextPreset = { pm25: 185, co2: 1650, temp: 33, humidity: 72 };
      if (nextPreset) {
        Object.assign(sensors, nextPreset);
        Object.assign(displaySensors, nextPreset);
        decreasing.pm25 = false;
        decreasing.co2 = false;
        decreasing.temp = false;
        const holdUntil = Date.now() + 700;
        for (const k of Object.keys(dragHoldUntil)) dragHoldUntil[k] = holdUntil;
        if (stimTimer) {
          clearTimeout(stimTimer);
          stimTimer = null;
        }
      }
      updateDynamicSections();
      try {
        await dioramasApi.sendStimuli(dioramaId, { ...sensors, dragging: false });
      } catch (err) {
        showToast(err.message || "Không gửi được preset môi trường.", "error");
      }
      return;
    }

    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "toggle-device") {
      const dev = viewData?.devices?.find((d) => d.id === btn.dataset.devId);
      if (dev) await toggleCtrl.toggle(dev);
    } else if (action === "set-station-mode") {
      const nextMode = btn.dataset.mode === "manual" ? "manual" : "autonomous";
      stationMode = nextMode;
      for (const mBtn of container.querySelectorAll("[data-action='set-station-mode']")) {
        mBtn.classList.toggle("active", mBtn.dataset.mode === stationMode);
      }
      if (viewData?.scenario?.id) {
        try {
          await dioramasApi.activateScenario(dioramaId, viewData.scenario.id, nextMode);
          showToast(
            nextMode === "autonomous"
              ? "Trạm đã chuyển sang chế độ Tự động theo mức độ AQI."
              : "Trạm đã chuyển sang chế độ Tự bật / tắt thiết bị bằng tay.",
            "success"
          );
        } catch (err) {
          showToast(err.message || "Không đổi được chế độ hoạt động.", "error");
        }
      }
    } else if (action === "pulse-button") {
      lcdPage = (lcdPage + 1) % 2;
      scene3d?.updateState({ buttonPressed: true });
      try {
        await dioramasApi.sendStimuli(dioramaId, { buttonPress: true });
        showToast("Đã chuyển trang hiển thị trên màn hình LCD.", "info");
      } catch (err) {
        showToast(err.message || "Không chuyển được trang màn hình.", "error");
      }
    } else if (action === "toggle-siren") {
      sirenAudio.unlock();
      const next = sirenAudio.toggleMuted();
      btn.innerHTML = `${icon(next.muted ? "volume-x" : "volume-2", { size: 15 })} <span>${next.muted ? "Âm còi: Tắt" : "Âm còi: Bật"}</span>`;
      btn.setAttribute("aria-pressed", next.muted ? "false" : "true");
    } else if (action === "close-topic") {
      activeTopic = null;
      renderTopicDrawer();
    } else if (action === "reset-model") {
      try {
        await dioramasApi.deleteModel(dioramaId);
        scene3d?.clearGlb();
        glbMeta = { objectNames: [], clipNames: [] };
        showToast("Đã khôi phục mô hình 3D Trạm quan trắc mặc định.", "success");
        await loadView();
      } catch (err) {
        showToast(err.message || "Không khôi phục được mô hình.", "error");
      }
    } else if (action === "unbind-obj") {
      try {
        await dioramasApi.unbindObject(dioramaId, btn.dataset.obj);
        showToast("Đã gỡ liên kết Mesh 3D.", "success");
        await loadView();
      } catch (err) {
        showToast(err.message || "Không gỡ được liên kết Mesh.", "error");
      }
    } else if (action === "unbind-anim") {
      try {
        await dioramasApi.unbindAnimation(dioramaId, btn.dataset.clip);
        showToast("Đã gỡ liên kết AnimationClip.", "success");
        await loadView();
      } catch (err) {
        showToast(err.message || "Không gỡ được AnimationClip.", "error");
      }
    }
  };

  const onPointerDown = (e) => {
    const key = e.target?.dataset?.stim;
    if (!key) return;
    draggingKey = key;
    decreasing[key] = false;
    dragHoldUntil[key] = Date.now() + 1200;
    dioramasApi.sendStimuli(dioramaId, { dragging: true }).catch(() => {});
  };

  const releaseDrag = () => {
    if (!draggingKey) return;
    const key = draggingKey;
    draggingKey = null;
    dragHoldUntil[key] = Date.now() + 650;
    if (stimTimer) {
      clearTimeout(stimTimer);
      stimTimer = null;
    }
    dioramasApi.sendStimuli(dioramaId, { [key]: sensors[key], dragging: false }).catch(() => {});
  };

  const onInput = (e) => {
    if (e.target?.dataset?.action === "siren-volume") {
      sirenAudio.unlock();
      sirenAudio.setVolume(Number(e.target.value) / 100);
      return;
    }
    const key = e.target?.dataset?.stim;
    if (!key) return;
    const val = Number(e.target.value);
    sensors[key] = val;
    displaySensors[key] = val;
    decreasing[key] = false;
    dragHoldUntil[key] = Date.now() + 650;
    renderSensorControlsAndHud();
    queueStimulus({ [key]: sensors[key], dragging: draggingKey === key });
  };

  const onChange = (e) => {
    const key = e.target?.dataset?.stim;
    if (!key) return;
    const val = Number(e.target.value);
    sensors[key] = val;
    displaySensors[key] = val;
    dragHoldUntil[key] = Date.now() + 650;
    if (draggingKey === key) draggingKey = null;
    if (stimTimer) {
      clearTimeout(stimTimer);
      stimTimer = null;
    }
    renderSensorControlsAndHud();
    dioramasApi.sendStimuli(dioramaId, { [key]: sensors[key], dragging: false }).catch(() => {});
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    try {
      if (form.dataset.form === "upload-glb") {
        const file = fd.get("file");
        if (!file || !file.name) return;
        const res = await dioramasApi.uploadModel(dioramaId, file);
        showToast("Đã tải mô hình .GLB lên thành công.", "success");
        if (res.modelUrl && scene3d) {
          glbMeta = await scene3d.loadGlb(res.modelUrl);
        }
        await loadView();
      } else if (form.dataset.form === "bind-object") {
        await dioramasApi.bindObject(dioramaId, fd.get("objectName"), fd.get("deviceId"));
        showToast("Đã gắn Mesh 3D vào thiết bị.", "success");
        await loadView();
      } else if (form.dataset.form === "bind-anim") {
        await dioramasApi.bindAnimation(dioramaId, fd.get("clipName"), fd.get("deviceId"), fd.get("trigger"));
        showToast("Đã gắn AnimationClip.", "success");
        await loadView();
      } else if (form.dataset.form === "bind-topic") {
        const topicId = fd.get("topicId") || null;
        await dioramasApi.bindTopic(dioramaId, fd.get("objectName"), topicId);
        showToast("Đã cập nhật chủ đề STEM cho Mesh.", "success");
        await loadView();
      }
    } catch (err) {
      showToast(err.message || "Thao tác thất bại.", "error");
    }
  };

  // Mount persistent shell + Three.js scene
  sirenAudio.preload();
  renderShell();
  const stage = document.getElementById("diorama-3d-stage");
  scene3d = new StationScene3D(stage, {
    onObjectClick: (objectName) => {
      selectedObjectName = objectName;
      scene3d?.highlightObject(objectName);
      if (mode === "view" && viewData) {
        const link = (viewData.objectTopics || []).find((ot) => ot.objectName === objectName);
        if (link) {
          activeTopic = (viewData.topics || []).find((t) => t.id === link.topicId) || null;
        } else {
          const objBind = (viewData.bindings || []).find((b) => b.objectName === objectName);
          const dev = objBind ? viewData.devices.find((d) => d.id === objBind.deviceId) : null;
          activeTopic = dev ? (viewData.topics || []).find((t) => t.deviceType === dev.deviceType) || null : null;
        }
        renderTopicDrawer();
      } else if (mode === "model") {
        renderModelBindingsPanel();
      }
    }
  });

  container.addEventListener("click", onClick);
  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("touchstart", onPointerDown, { passive: true });
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("submit", onSubmit);
  window.addEventListener("pointerup", releaseDrag);
  window.addEventListener("pointercancel", releaseDrag);
  window.addEventListener("touchend", releaseDrag);

  const unsubDev = sseClient.on("device.updated", (payload) => {
    if (!viewData) return;
    const dev = viewData.devices.find((d) => d.id === payload?.id);
    if (!dev) return;
    if (payload.attributes) {
      dev.attributes = payload.attributes;
      dev.status = Boolean(payload.attributes.status);
    }
    if (payload.attributeMapping) dev.attributeMapping = payload.attributeMapping;
    syncStimFromDevices();
    toggleCtrl.handleDeviceUpdated(payload);
    updateDynamicSections();
  });

  const unsubTel = sseClient.on("telemetry", (payload) => {
    if (!viewData) return;
    const allowedGateways = new Set([
      ...(viewData.gatewayIds || []),
      ...(viewData.devices || []).map((d) => d.gatewayId).filter(Boolean)
    ]);
    if (payload?.gatewayId && allowedGateways.size > 0 && !allowedGateways.has(payload.gatewayId)) {
      return;
    }
    const fanOn = Array.isArray(payload.do) ? Boolean(payload.do[0]) : isFanCurrentlyOn();
    if (!fanOn) {
      decreasing.pm25 = false;
      decreasing.co2 = false;
      decreasing.temp = false;
    }
    if (typeof payload.pm25 === "number") applySensorUpdate("pm25", payload.pm25, { fanOn });
    if (typeof payload.co2 === "number") applySensorUpdate("co2", payload.co2, { fanOn });
    if (typeof payload.temp === "number") applySensorUpdate("temp", payload.temp, { fanOn });
    if (typeof payload.humidity === "number") applySensorUpdate("humidity", payload.humidity, { fanOn });
    if (Array.isArray(payload.do)) {
      sirenAudio.setBuzzerActive(Boolean(payload.do[2]));
    }
    ensureSmoothRaf();
    updateDynamicSections();
  });

  const unsubCmd = sseClient.on("command.updated", (payload) => toggleCtrl.handleCommandUpdated(payload));
  const unsubDio = sseClient.on("diorama.updated", (payload) => {
    if (payload?.id === dioramaId && !payload.deleted) loadView();
  });

  loadView({ loadModelIfGlb: true });

  return () => {
    sirenAudio.stopImmediate();
    if (stimTimer) clearTimeout(stimTimer);
    if (smoothRafId != null) cancelAnimationFrame(smoothRafId);
    toggleCtrl.dispose();
    scene3d?.dispose();
    container.removeEventListener("click", onClick);
    container.removeEventListener("pointerdown", onPointerDown);
    container.removeEventListener("touchstart", onPointerDown);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("submit", onSubmit);
    window.removeEventListener("pointerup", releaseDrag);
    window.removeEventListener("pointercancel", releaseDrag);
    window.removeEventListener("touchend", releaseDrag);
    unsubDev();
    unsubTel();
    unsubCmd();
    unsubDio();
  };
}
